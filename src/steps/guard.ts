/**
 * Guard step (T018/T021/T039): `/wf spec-build` input parsing, the
 * per-feature active-run guard (FR-015), and the constitution check.
 *
 * Contracts:
 * - specs/001-spec-build-workflow/contracts/workflow-input.md (parsing,
 *   rejection rules, slug derivation, NNN allocation)
 * - specs/001-spec-build-workflow/contracts/run-guard.schema.md (guard rules)
 * - data-model.md §1/§4 (Run.featureDirectory, Constitution)
 *
 * Determinism: pure functions of the raw argument + filesystem — no clock,
 * no randomness (contracts/stage-contracts.md rule 2).
 */
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, resolve, sep } from "node:path";
import { promisify } from "node:util";
import { deriveRunStatusFromRows, type RunStatus, type TrailRow } from "../schemas/run-guard.js";
import type { GuardVerdict } from "../schemas/run-guard.js";
import { DEFAULT_MAX_SEVERITY, type GateSeverity } from "../schemas/verdict.js";

const execFileAsync = promisify(execFile);

export const WORKFLOW_NAME = "spec-build";
export const MIN_DESCRIPTION_CHARS = 12;
export const SLUG_MAX_WORDS = 6;
export const SLUG_MAX_CHARS = 63;
/** Slug shape (shared with the spec-bug guard's bugSlug rule, 002 §1). */
export const SLUG_RE = /^[a-z0-9][a-z0-9-]*$/;
const FEATURE_DIR_RE = /^(\d{3})-(.+)$/;

/**
 * Explicit slug override, honored anywhere in the raw argument: `slug=<value>`
 * or `--slug <value>` / `--slug=<value>`. The token wins over inference, is
 * stripped from the description (which is piped to the start stage clean),
 * and any leading numeric segment is dropped because the `NNN` prefix belongs
 * to the sequence allocator.
 */
const SLUG_TOKEN_RE = /(?:^|\s)--slug(?:=|\s+)(\S+)|(?:^|\s)slug=(\S+)/g;

/**
 * Function words and filler a brief opens with ("I'd like you to…", "please
 * …", "we want …"). Inference skips them so the slug names the feature, not
 * the politeness. Conservative set: meaningful verbs (add/build/implement/…)
 * and nouns are never filtered.
 */
const SLUG_STOPWORDS = new Set([
	"a",
	"an",
	"the",
	"and",
	"or",
	"but",
	"to",
	"for",
	"of",
	"in",
	"on",
	"at",
	"by",
	"from",
	"with",
	"into",
	"please",
	"kindly",
	"can",
	"could",
	"would",
	"should",
	"will",
	"shall",
	"may",
	"might",
	"i",
	"id",
	"ill",
	"im",
	"ive",
	"we",
	"wed",
	"weve",
	"you",
	"youre",
	"it",
	"its",
	"this",
	"that",
	"these",
	"those",
	"there",
	"their",
	"me",
	"my",
	"mine",
	"our",
	"ours",
	"us",
	"lets",
	"want",
	"wants",
	"wanted",
	"like",
	"liked",
	"need",
	"needs",
	"needed",
	"just",
	"really",
	"very",
	"actually",
	"basically",
	"do",
	"does",
	"did",
	"have",
	"has",
	"had",
	"be",
	"am",
	"is",
	"are",
	"was",
	"were",
	"being",
	"been",
]);

export type RunMode = "unattended" | "confirm";

/** All-gate pass threshold values (contracts/workflow-input.md; FR-006). */
export const MAX_SEVERITY_VALUES = ["critical", "high", "medium", "low"] as const;
/** The threshold type — shared with the verdict schema (`GateSeverity`). */
export type MaxSeverity = GateSeverity;

export interface GuardParseSuccess {
	ok: true;
	description: string;
	mode: RunMode;
	/** The all-gate pass threshold (default `medium`; consumed by the verdict fold). */
	maxSeverity: MaxSeverity;
	featureSlug: string;
	featureDirectory: string;
	sequence: number;
}

export interface GuardParseFailure {
	ok: false;
	reason: string;
}

export type GuardParseResult = GuardParseSuccess | GuardParseFailure;

export interface ParseOptions {
	repoRoot: string;
	/** Test seam: override the specs root (must resolve inside repoRoot). */
	specsDir?: string;
}

/** Split leading/trailing mode + alias tokens per the trigger syntax. */
function stripTriggerTokens(tokens: string[]): {
	tokens: string[];
	mode: RunMode;
	maxSeverity: MaxSeverity;
	/** Set when a `--max-severity` token carries an invalid/missing value. */
	error?: string;
} {
	let mode: RunMode = "unattended";
	let maxSeverity: MaxSeverity = DEFAULT_MAX_SEVERITY;
	let error: string | undefined;
	const out = [...tokens];
	const isSeverity = (v: string | undefined): v is MaxSeverity =>
		v !== undefined && (MAX_SEVERITY_VALUES as readonly string[]).includes(v);
	/** Consume a `--max-severity <level>` pair; anything else halts loudly. */
	const takeMaxSeverity = (value: string | undefined): MaxSeverity | undefined => {
		if (isSeverity(value)) return value;
		error =
			value === undefined
				? "--max-severity token is missing its value; expected one of critical|high|medium|low"
				: `--max-severity "${value}" is not a valid threshold (expected one of critical|high|medium|low); the default (medium) is NOT silently substituted`;
		return undefined;
	};
	// Leading positions first, then trailing (each honored at most once).
	if (out[0] === "--confirm") {
		mode = "confirm";
		out.shift();
	}
	if (out[0] === "--name" && out.length > 1) {
		out.shift();
		out.shift();
	}
	if (out[0] === "--max-severity") {
		const value = out[1];
		const v = takeMaxSeverity(value);
		if (v !== undefined) maxSeverity = v;
		out.shift(); // the token itself is always stripped from the description
		if (value !== undefined) out.shift(); // and its value, valid or not
	}
	if (out[out.length - 1] === "--confirm") {
		mode = "confirm";
		out.pop();
	}
	if (out.length >= 2 && out[out.length - 2] === "--name") {
		out.pop();
		out.pop();
	}
	if (out[out.length - 1] === "--max-severity") {
		// Trailing token with NO value — halts loudly (never a silent default).
		error = error ?? "--max-severity token is missing its value; expected one of critical|high|medium|low";
		out.pop();
	} else if (out.length >= 2 && out[out.length - 2] === "--max-severity") {
		const v = takeMaxSeverity(out[out.length - 1]);
		if (v !== undefined) maxSeverity = v;
		out.pop();
		out.pop();
	}
	return { tokens: out, mode, maxSeverity, error };
}

/** One word → kebab segment (lowercase, alphanumerics only, hyphens trimmed). */
export function kebabify(word: string): string {
	return word
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/-+/g, "-")
		.replace(/^-|-$/g, "");
}

/** True for filler words (apostrophes/punctuation ignored: "I'd" → "id"). */
function isStopword(word: string): boolean {
	return SLUG_STOPWORDS.has(word.toLowerCase().replace(/[^a-z0-9]/g, ""));
}

/**
 * Deterministic slug: the first 6 MEANINGFUL words (stopwords skipped),
 * lowercase, kebab, ≤ 63 chars at a word boundary.
 */
export function deriveSlug(description: string): string {
	const words = description
		.trim()
		.split(/\s+/)
		.filter(Boolean)
		.filter((w) => !isStopword(w))
		.slice(0, SLUG_MAX_WORDS);
	let slug = "";
	for (const word of words) {
		const kebab = kebabify(word);
		if (!kebab) continue;
		const candidate = slug ? `${slug}-${kebab}` : kebab;
		if (candidate.length > SLUG_MAX_CHARS) break; // truncate at a word boundary
		slug = candidate;
	}
	return slug;
}

/** Scan existing `specs/NNN-*` directories. */
function listFeatureDirs(specsDir: string): Array<{ sequence: number; slug: string; dir: string }> {
	if (!existsSync(specsDir)) return [];
	const out: Array<{ sequence: number; slug: string; dir: string }> = [];
	for (const entry of readdirSync(specsDir)) {
		const m = FEATURE_DIR_RE.exec(entry);
		if (!m) continue;
		try {
			if (!statSync(join(specsDir, entry)).isDirectory()) continue;
		} catch {
			continue;
		}
		out.push({ sequence: Number(m[1]), slug: m[2], dir: entry });
	}
	return out;
}

export interface ActiveRunInfo {
	runId: string;
	featureDirectory?: string;
	/** 002 §7 — the spec-bug scan key (`workflow === "spec-bug"`, bugSlug). */
	bugSlug?: string;
	status: RunStatus;
}

/**
 * Scan every run trail for runs of `workflowName`, projecting
 * `{ runId, featureDirectory | bugSlug, status }`. The identity fields come
 * from the run's guard row output (spec-build projects `featureDirectory`,
 * spec-bug projects `bugSlug` — additive 002 §7 extension); status is
 * derived from rows only (contract rule 6). A missing runs directory yields
 * `[]`.
 */
export function scanActiveRuns(runsDir: string, workflowName = WORKFLOW_NAME): ActiveRunInfo[] {
	let entries: string[];
	try {
		entries = readdirSync(runsDir);
	} catch {
		return [];
	}
	const runs: ActiveRunInfo[] = [];
	for (const entry of entries) {
		if (!entry.endsWith(".jsonl")) continue;
		let content: string;
		try {
			content = readFileSync(join(runsDir, entry), "utf-8");
		} catch {
			continue;
		}
		const rows: TrailRow[] = [];
		let malformed = false;
		for (const line of content.split("\n")) {
			const trimmed = line.trim();
			if (!trimmed) continue;
			try {
				rows.push(JSON.parse(trimmed) as TrailRow);
			} catch {
				malformed = true;
				break;
			}
		}
		if (malformed || rows.length === 0) continue;
		const header = rows[0];
		if (header.workflow !== workflowName || !header.runId) continue;
		const guardRow = rows.find((r) => r.stage === "guard" && r.status === "completed");
		const guardData = (guardRow?.output as { data?: { featureDirectory?: string; bugSlug?: string } } | undefined)
			?.data;
		const featureDirectory = guardData?.featureDirectory;
		const bugSlug = guardData?.bugSlug;
		if (!featureDirectory && !bugSlug) continue;
		const info: ActiveRunInfo = { runId: header.runId, status: deriveRunStatusFromRows(rows) };
		if (featureDirectory) info.featureDirectory = featureDirectory;
		if (bugSlug) info.bugSlug = bugSlug;
		runs.push(info);
	}
	return runs;
}

/**
 * Placeholder markers every spec-kit constitution template carries. Their
 * joint presence is the version-drift fallback for template detection: it
 * works even when the repo's template copy is absent or has drifted from the
 * spec-kit core template that `specify init` copied into memory.
 */
const TEMPLATE_PLACEHOLDER_MARKERS = ["[PROJECT_NAME]", "[PRINCIPLE_1_NAME]", "[PRINCIPLE_1_DESCRIPTION]"] as const;

/** Whitespace-collapsed comparison body (spec-kit core copies drift cosmetically). */
function normalizeConstContent(content: string): string {
	return content.replace(/\s+/g, " ").trim();
}

/** True when the content carries every template placeholder marker. */
function matchesTemplateMarkers(content: string): boolean {
	return TEMPLATE_PLACEHOLDER_MARKERS.every((marker) => content.includes(marker));
}

/**
 * Constitution check (data-model §4; T039 `usable`, bug constitution-checks-…).
 *
 * `initialized` distinguishes a real constitution from a fresh spec-kit init:
 * `specify init` copies the constitution TEMPLATE into
 * `.specify/memory/constitution.md`, so a template copy is non-empty and
 * readable (`usable: true`) but was never ratified. A constitution counts as
 * un-initialized when ANY of these signals fires:
 * 1. placeholder markers (`[PROJECT_NAME]`, `[PRINCIPLE_1_NAME]`,
 *    `[PRINCIPLE_1_DESCRIPTION]`) all present — works with or without the
 *    template file;
 * 2. whitespace-normalized equality against `.specify/templates/constitution-template.md`;
 * 3. sha256 of the content equals the `.specify/memory/.constitution-template.json`
 *    core-template marker (corroborates the copy spec-kit actually shipped,
 *    immune to repo-side template drift).
 * An unknown template location degrades to the remaining signals — never a
 * hard failure (current behavior preserved when detection cannot run).
 */
export interface ConstitutionCheckResult {
	exists: boolean;
	usable: boolean;
	/**
	 * False when missing, empty/unreadable, or template-matching (the
	 * un-initialized spec-kit init copy). Routes: `false` + `exists` +
	 * `usable` → the constitution bootstrap stage; `false` + `!usable` →
	 * the distinct empty/unreadable halt.
	 */
	initialized: boolean;
}

function matchesUninitializedTemplate(repoRoot: string, content: string): boolean {
	if (matchesTemplateMarkers(content)) return true;
	try {
		const template = readFileSync(join(repoRoot, ".specify", "templates", "constitution-template.md"), "utf-8");
		if (normalizeConstContent(template) === normalizeConstContent(content)) return true;
	} catch {
		// Template absent or unreadable — fall through to the marker/sha signals.
	}
	try {
		const marker = JSON.parse(
			readFileSync(join(repoRoot, ".specify", "memory", ".constitution-template.json"), "utf-8"),
		) as { sha256?: unknown };
		if (typeof marker.sha256 === "string") {
			const actual = createHash("sha256").update(content).digest("hex");
			if (actual === marker.sha256) return true;
		}
	} catch {
		// Marker absent or malformed — corroborating signal only, never fatal.
	}
	return false;
}

export function checkConstitution(repoRoot: string): ConstitutionCheckResult {
	const path = join(repoRoot, ".specify", "memory", "constitution.md");
	let exists = false;
	try {
		exists = statSync(path).isFile();
	} catch {
		return { exists: false, usable: false, initialized: false };
	}
	if (!exists) return { exists: false, usable: false, initialized: false };
	let content: string;
	try {
		content = readFileSync(path, "utf-8");
	} catch {
		// Exists but unreadable — distinct from missing (spec.md Edge Cases).
		return { exists: true, usable: false, initialized: false };
	}
	if (content.trim().length === 0) return { exists: true, usable: false, initialized: false };
	return { exists: true, usable: true, initialized: !matchesUninitializedTemplate(repoRoot, content) };
}

/**
 * Slug resolution: the explicit override wins (normalized; leading numeric
 * segments belong to the allocator — "002-foo" → "foo", pure-numeric "002"
 * → "" so the caller rejects it), else stopword-skipping inference.
 */
function resolveFeatureSlug(explicitSlug: string, description: string): string {
	if (!explicitSlug) return deriveSlug(description);
	const kebab = kebabify(explicitSlug);
	if (/^\d+$/.test(kebab)) return "";
	return kebab.replace(/^\d+(?:-\d+)*-/, "");
}

/**
 * Parse the raw `/wf spec-build` argument per contracts/workflow-input.md:
 * mode-token stripping, explicit `slug=`/`--slug` override extraction, description
 * trim, deterministic slug (stopword-skipping inference when no explicit slug),
 * NNN sequence allocation, and the rejection rules (empty / < 12 non-space
 * chars / slug shape / featureDirectory containment).
 */
export function parseWorkflowInput(raw: string, opts: ParseOptions): GuardParseResult {
	const rawTokens = raw.trim().split(/\s+/).filter(Boolean);
	const { tokens, mode, maxSeverity, error } = stripTriggerTokens(rawTokens);
	// An invalid `--max-severity` halts loudly naming the offending token —
	// the default is not silently substituted (workflow-input rejection rules).
	if (error) return { ok: false, reason: error };
	// Explicit slug override first: `slug=<v>` / `--slug <v>` anywhere in the
	// argument. It wins over inference and is stripped from the description;
	// leading numeric segments are dropped (the NNN prefix belongs to the
	// sequence allocator, so `slug=002-foo` yields slug `foo` in `specs/NNN-foo`).
	let explicitSlug = "";
	const description = tokens
		.join(" ")
		.replace(SLUG_TOKEN_RE, (_match, equalsForm: string | undefined, bareForm: string | undefined) => {
			explicitSlug = equalsForm ?? bareForm ?? "";
			return " ";
		})
		.trim();

	if (description.length === 0) {
		return { ok: false, reason: "feature description is empty; provide a sentence describing the feature" };
	}
	const nonSpace = description.replace(/\s/g, "").length;
	if (nonSpace < MIN_DESCRIPTION_CHARS) {
		return {
			ok: false,
			reason: `feature description is too short (${nonSpace} of the required ${MIN_DESCRIPTION_CHARS} non-space characters); provide more detail`,
		};
	}

	const slug = resolveFeatureSlug(explicitSlug, description);
	if (!slug || !SLUG_RE.test(slug)) {
		return {
			ok: false,
			reason: explicitSlug
				? `explicit slug "${explicitSlug}" is not usable as a feature slug (must match ^[a-z0-9][a-z0-9-]*$ after normalization); rephrase the slug= token or drop it and let inference derive one`
				: `could not derive a feature slug from the description (got "${slug}"; must match ^[a-z0-9][a-z0-9-]*$); rephrase with plain words`,
		};
	}

	const repoRoot = resolve(opts.repoRoot);
	const specsRoot = resolve(repoRoot, opts.specsDir ?? "specs");
	if (!specsRoot.startsWith(repoRoot + sep) && specsRoot !== repoRoot) {
		return { ok: false, reason: "feature directory resolves outside the repository root" };
	}

	const featureDirs = listFeatureDirs(specsRoot);
	const sameSlug = featureDirs.find((d) => d.slug === slug);
	let sequence: number;
	if (sameSlug) {
		sequence = sameSlug.sequence; // terminal-run reuse (workflow-input rejection rules)
	} else {
		const max = featureDirs.reduce((acc, d) => Math.max(acc, d.sequence), 0);
		sequence = max + 1;
	}
	const featureDirectory = `specs/${String(sequence).padStart(3, "0")}-${slug}`;

	const resolved = resolve(repoRoot, featureDirectory);
	if (!resolved.startsWith(repoRoot + sep)) {
		return { ok: false, reason: "feature directory resolves outside the repository root" };
	}

	return { ok: true, description, mode, maxSeverity, featureSlug: slug, featureDirectory, sequence };
}

/**
 * FR-015 per-feature active-run guard: deny iff an ACTIVE run owns the same
 * feature directory, naming the blocking run. Different feature directories
 * never block each other. No side effects on denial.
 */
export function checkFeatureRunGuard(featureDirectory: string, repoRoot: string): GuardVerdict {
	const runs = scanActiveRuns(join(repoRoot, ".rpiv", "workflows", "runs"));
	const blocking = runs.find((r) => r.featureDirectory === featureDirectory && r.status === "active");
	if (blocking) {
		return {
			allow: false,
			reason: `an active spec-build run already owns ${featureDirectory}: ${blocking.runId} — resume it with /wf @${blocking.runId} or wait for it to finish`,
			blockingRunId: blocking.runId,
		};
	}
	return { allow: true };
}

/** Current git branch (used by the checkpoint lifecycle wiring). */
export async function currentBranch(cwd: string): Promise<string | undefined> {
	try {
		const { stdout } = await execFileAsync("git", ["branch", "--show-current"], { cwd });
		const branch = stdout.trim();
		return branch.length > 0 ? branch : undefined;
	} catch {
		return undefined;
	}
}
