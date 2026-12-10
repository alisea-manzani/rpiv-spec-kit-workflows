/**
 * Bug trigger parsing (002 T011; FR-001, FR-015).
 *
 * Canonical contract: specs/002-spec-bug-workflow/contracts/workflow-input.md
 * Data model: specs/002-spec-bug-workflow/data-model.md §1/§2
 *
 * Pure function of the raw argument — no clock, no randomness, no LLM
 * extraction (constitution IV determinism). The sibling guard's token rules
 * (stopword set, kebab normalization, word-boundary truncation) are reused
 * via the additive exports from `guard.ts` (Principle VI).
 */
import { resolve, sep } from "node:path";
import { SLUG_MAX_CHARS, SLUG_RE, deriveSlug, kebabify } from "./guard.js";
import type { RunMode } from "./guard.js";

/** Minimum report substance: 12 non-space characters (Edge Cases gate). */
export const MIN_REPORT_CHARS = 12;

export interface BugParseSuccess {
	ok: true;
	/** Trimmed report text; trigger/slug/confirm/name tokens removed. */
	report: string;
	mode: RunMode;
	bugSlug: string;
	/** `.specify/bugs/<bugSlug>/` — resolves inside the repo root. */
	bugDirectory: string;
	/** Runner-native alias from `--name` (leading/trailing), if given. */
	name?: string;
}
export interface BugParseFailure {
	ok: false;
	reason: string;
}
export type BugParseResult = BugParseSuccess | BugParseFailure;

export interface BugParseOptions {
	repoRoot: string;
}

/** Explicit slug override, honored anywhere: `--slug <v>` or `--slug=<v>`. */
const SLUG_TOKEN_RE = /(?:^|\s)--slug(?:=|\s+)(\S+)/g;

/**
 * Strip leading/trailing mode + alias tokens (mirrors the sibling guard's
 * token rules — `--confirm` and `--name` are honored in leading/trailing
 * position only; a mid-report `--confirm` stays report text).
 */
function stripTriggerTokens(tokens: string[]): { tokens: string[]; mode: RunMode; name?: string } {
	let mode: RunMode = "unattended";
	let name: string | undefined;
	const out = [...tokens];
	if (out[0] === "--confirm") {
		mode = "confirm";
		out.shift();
	}
	if (out[0] === "--name" && out.length > 1) {
		name = out[1];
		out.shift();
		out.shift();
	}
	if (out[out.length - 1] === "--confirm") {
		mode = "confirm";
		out.pop();
	}
	if (out.length >= 2 && out[out.length - 2] === "--name") {
		name = name ?? out[out.length - 1];
		out.pop();
		out.pop();
	}
	return { tokens: out, mode, name };
}

/**
 * Parse the raw `/wf spec-bug` argument per contracts/workflow-input.md:
 * token stripping, explicit `--slug` (honored anywhere, wins over inference),
 * deterministic slug derivation, and the rejection rules (empty / < 12
 * non-space chars / slug normalization). Failures are actionable halts —
 * nothing is silently substituted.
 */
export function parseBugInput(raw: string, opts: BugParseOptions): BugParseResult {
	const rawTokens = raw.trim().split(/\s+/).filter(Boolean);
	const { tokens, mode, name } = stripTriggerTokens(rawTokens);
	// Explicit slug first: it wins over inference and is stripped from the
	// report (which is piped verbatim to the assess dispatch).
	let explicitSlug: string | undefined;
	const report = tokens
		.join(" ")
		.replace(SLUG_TOKEN_RE, (_match, value: string) => {
			explicitSlug = value;
			return " ";
		})
		.replace(/\s+/g, " ")
		.trim();

	if (report.length === 0) {
		return {
			ok: false,
			reason: "bug report is empty; provide the symptom, reproduction steps, and expected behavior",
		};
	}
	const nonSpace = report.replace(/\s/g, "").length;
	if (nonSpace < MIN_REPORT_CHARS) {
		return {
			ok: false,
			reason: `bug report is too short (${nonSpace} of the required ${MIN_REPORT_CHARS} non-space characters); provide the symptom, reproduction steps, and expected behavior`,
		};
	}

	let bugSlug: string;
	if (explicitSlug !== undefined) {
		const normalized = kebabify(explicitSlug);
		if (!normalized || !SLUG_RE.test(normalized) || normalized.length > SLUG_MAX_CHARS) {
			return {
				ok: false,
				reason: `--slug "${explicitSlug}" does not normalize to a valid bug slug (must match ^[a-z0-9][a-z0-9-]*$ and stay ≤ ${SLUG_MAX_CHARS} chars); fix the token or drop it and let derivation name the bug`,
			};
		}
		bugSlug = normalized;
	} else {
		bugSlug = deriveSlug(report);
		if (!bugSlug || !SLUG_RE.test(bugSlug) || bugSlug.length > SLUG_MAX_CHARS) {
			return {
				ok: false,
				reason: `could not derive a bug slug from the report (got "${bugSlug}"; must match ^[a-z0-9][a-z0-9-]*$); provide an explicit --slug <bug-slug> token`,
			};
		}
	}

	const bugDirectory = `.specify/bugs/${bugSlug}/`;
	const repoRoot = resolve(opts.repoRoot);
	const resolved = resolve(repoRoot, bugDirectory);
	if (!resolved.startsWith(repoRoot + sep)) {
		return { ok: false, reason: "bug directory resolves outside the repository root" };
	}
	const result: BugParseSuccess = { ok: true, report, mode, bugSlug, bugDirectory };
	if (name !== undefined) result.name = name;
	return result;
}
