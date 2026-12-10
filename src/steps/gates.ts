/**
 * Quality gates: the deterministic converge-diff judgment (T024), the
 * verdict outcomes (T023), and the gate route functions (T023 minimal
 * fail-halt now; US2 extends with bounded fix loops — T030–T034).
 *
 * Contracts:
 * - contracts/gate-verdict.schema.md (verdict shape; convergence special case)
 * - contracts/stage-contracts.md (graph, budget rule 1, determinism rule 2)
 *
 * Routing consumes ONLY schema-validated `pass`/`findings` — never prose
 * (FR-011). Every fail edge routes to its fix arm UNCONDITIONALLY: routes
 * carry no arrival counters and predict no exhaustion — the runner's native
 * backward-jump cap is the sole budget (stage-contracts rule 1; research R4
 * Reversal); findings stay in the failing gate's verdict artifact.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import {
	defineCollector,
	defineParser,
	defineRoute,
	fs,
	setRouteNote,
	type EdgeFn,
	type Output,
	type RunView,
} from "@juicesharp/rpiv-workflow";
import { parseGateVerdict, type GateFinding, type GateSeverity, type GateVerdict } from "../schemas/verdict.js";
import { isPlainObject, type ParseResult } from "../schemas/standard.js";

export type GateName = "clarity" | "plan" | "all" | "converge";

// ---------------------------------------------------------------------------
// Converge diff (T016/T024) — deterministic pass computation
// ---------------------------------------------------------------------------

const TASK_LINE_RE = /^(\s*[-*]\s\[([ xX])]\s*)(T\d+)\b(.*)$/;

interface TaskLine {
	id: string;
	text: string;
}

function parseTaskLines(text: string): TaskLine[] {
	const out: TaskLine[] = [];
	for (const line of text.split("\n")) {
		const m = TASK_LINE_RE.exec(line);
		if (m) out.push({ id: m[3], text: line.trim() });
	}
	return out;
}

/**
 * One convergence-report entry (contracts/gate-verdict.schema.md, convergence
 * special case — bug: converge-contradiction-deadlock). The legacy bare-string
 * form is accepted everywhere and normalized to `status: "open"`; any status
 * other than the literal "resolved" is treated as open (fail-safe).
 */
export interface ConvergeContradictionRecord {
	detail: string;
	status?: "open" | "resolved";
	resolution?: string;
}

interface NormalizedContradiction {
	detail: string;
	resolved: boolean;
	resolution?: string;
}

/** Normalize legacy strings and record objects; empty details are dropped. */
function normalizeContradictions(
	entries: readonly (string | ConvergeContradictionRecord)[],
): NormalizedContradiction[] {
	const out: NormalizedContradiction[] = [];
	for (const e of entries) {
		if (typeof e === "string") {
			if (e.length > 0) out.push({ detail: e, resolved: false });
		} else if (e && typeof e.detail === "string" && e.detail.length > 0) {
			out.push({ detail: e.detail, resolved: e.status === "resolved", resolution: e.resolution });
		}
	}
	return out;
}

/**
 * Read the convergence report at `reportPath`, keeping only usable entries:
 * legacy bare strings (normalized to open downstream) and object records with
 * a non-empty `detail`. A missing/malformed report contributes no spec
 * findings; the tasks diff still decides that condition of `pass`.
 */
function readConvergeReport(reportPath: string): (string | ConvergeContradictionRecord)[] {
	try {
		if (!existsSync(reportPath)) return [];
		const report = JSON.parse(readFileSync(reportPath, "utf-8")) as { specContradictions?: unknown };
		if (!Array.isArray(report.specContradictions)) return [];
		return report.specContradictions.filter((entry): entry is string | ConvergeContradictionRecord =>
			typeof entry === "string"
				? entry.length > 0
				: Boolean(entry) &&
					typeof entry === "object" &&
					typeof (entry as { detail?: unknown }).detail === "string" &&
					(entry as { detail: string }).detail.length > 0,
		);
	} catch {
		return [];
	}
}

/**
 * The converge judgment: `pass = (speckit.converge appended zero outstanding
 * tasks to tasks.md) AND (the convergence report recorded zero OPEN spec
 * contradictions)`. Appended task ids become `artifact: "tasks"` findings and
 * OPEN contradictions surface as `artifact: "spec"` findings; an open
 * contradiction is a blocking condition, not a passive finding (contracts
 * convergence special case — never silently narrow the spec). A contradiction
 * RESOLVED within the run (bug: converge-contradiction-deadlock) is recorded
 * with `status: "resolved"` and its resolving task named: it never blocks,
 * never becomes a finding, and is preserved in the rationale for audit —
 * marking resolved is not narrowing.
 */
export function computeConvergeVerdict(i: {
	before: string;
	after: string;
	specContradictions?: readonly (string | ConvergeContradictionRecord)[];
	attempt?: number;
}): GateVerdict {
	const beforeIds = new Set(parseTaskLines(i.before).map((t) => t.id));
	const appended = parseTaskLines(i.after).filter((t) => !beforeIds.has(t.id));
	const contradictions = normalizeContradictions(i.specContradictions ?? []);
	const open = contradictions.filter((c) => !c.resolved);
	const resolvedCount = contradictions.length - open.length;

	const findings: GateFinding[] = [
		...appended.map((t) => ({
			severity: "high" as const,
			artifact: "tasks" as const,
			detail: `outstanding task appended by converge: ${t.text}`,
		})),
		...open.map((c) => ({
			severity: "high" as const,
			artifact: "spec" as const,
			detail: c.detail,
		})),
	];

	// pass = zero outstanding tasks appended AND zero OPEN spec contradictions
	// (FR-008; gate-verdict.schema.md convergence special case) — the rationale
	// names which condition(s) failed.
	const conditions: string[] = [];
	if (appended.length > 0) conditions.push(`${appended.length} outstanding task(s) appended`);
	if (open.length > 0) conditions.push(`${open.length} open spec contradiction(s) reported`);

	return {
		gate: "converge",
		pass: conditions.length === 0,
		rationale:
			conditions.length === 0
				? `converge appended zero outstanding tasks and reported zero open spec contradictions${
						resolvedCount > 0 ? ` (${resolvedCount} resolved-in-run record(s) preserved)` : ""
					}
 — implementation satisfies the specification`
				: `converge FAILED (${conditions.join("; ")}) — implementation has not converged`,
		findings,
		attempt: i.attempt ?? 1,
	};
}

// ---------------------------------------------------------------------------
// Analyze fold (T059) — deterministic speckit.analyze findings→verdict fold
// (contracts/gate-verdict.schema.md "All-gate special case"; FR-006).
// ---------------------------------------------------------------------------

/** Severity ordering for the threshold comparison: low < medium < high < critical. */
const ANALYZE_SEVERITY_ORDER: readonly GateSeverity[] = ["low", "medium", "high", "critical"];

/** The threshold applied when the run records none (contracts default). */
export const DEFAULT_ANALYZE_MAX_SEVERITY: GateSeverity = "medium";

/** Normalize an analyze-report severity (CRITICAL/HIGH/MEDIUM/LOW → lowercase).
 * Returns undefined for anything outside the analyze vocabulary. */
export function normalizeAnalyzeSeverity(value: unknown): GateSeverity | undefined {
	if (typeof value !== "string") return undefined;
	const lower = value.toLowerCase();
	return ANALYZE_SEVERITY_ORDER.includes(lower as GateSeverity) ? (lower as GateSeverity) : undefined;
}

export type AnalyzeFoldResult = { ok: true; verdict: GateVerdict } | { ok: false; reason: string };

const rank = (s: GateSeverity): number => ANALYZE_SEVERITY_ORDER.indexOf(s);

/**
 * The deterministic all-gate fold: `pass = (no finding's severity ranks above
 * the configured max-severity threshold)` over the ordering
 * low < medium < high < critical; sub-threshold findings are RECORDED on the
 * passing verdict (all-gate special case) and the applied threshold lands in
 * `maxSeverity` for audit. An unparsable report yields `{ ok: false }` — the
 * caller fails the stage into the bounded onInvalid retry → halt path, so an
 * unparsable analysis is NEVER a silent pass (invariant 4).
 */
export function computeAnalyzeVerdict(i: {
	/** The parsed analyze report body (`{ findings: [...] }` shape). */
	report: unknown;
	/** The run's threshold from the guard input (default `medium`). */
	maxSeverity?: GateSeverity;
	attempt?: number;
}): AnalyzeFoldResult {
	const threshold = i.maxSeverity ?? DEFAULT_ANALYZE_MAX_SEVERITY;
	if (!isPlainObject(i.report)) {
		return { ok: false, reason: "analyze report is not a JSON object with a findings array" };
	}
	const rawFindings = (i.report as { findings?: unknown }).findings;
	if (!Array.isArray(rawFindings)) {
		return { ok: false, reason: "analyze report has no findings array" };
	}
	const findings: GateFinding[] = [];
	for (let idx = 0; idx < rawFindings.length; idx += 1) {
		const entry: unknown = (rawFindings as unknown[])[idx];
		if (!isPlainObject(entry)) {
			return { ok: false, reason: `analyze finding #${idx + 1} is not an object` };
		}
		const severity = normalizeAnalyzeSeverity((entry as { severity?: unknown }).severity);
		if (!severity) {
			return {
				ok: false,
				reason: `analyze finding #${idx + 1} has a severity outside CRITICAL|HIGH|MEDIUM|LOW`,
			};
		}
		const artifact = (entry as { artifact?: unknown }).artifact;
		if (typeof artifact !== "string" || !["spec", "plan", "tasks", "implementation"].includes(artifact)) {
			return {
				ok: false,
				reason: `analyze finding #${idx + 1} has an artifact outside spec|plan|tasks|implementation`,
			};
		}
		const detail = (entry as { detail?: unknown }).detail;
		if (typeof detail !== "string" || detail.length < 1) {
			return { ok: false, reason: `analyze finding #${idx + 1} has an empty detail` };
		}
		findings.push({
			severity,
			artifact: artifact as GateFinding["artifact"],
			detail,
		});
	}

	const above = findings.filter((f) => rank(f.severity) > rank(threshold));
	const pass = above.length === 0;
	const rationale = pass
		? `analyze report: ${findings.length} finding(s), none above threshold ${threshold} — spec/plan/tasks are aligned within the run's max-severity policy`
		: `analyze FAILED: ${above.length} finding(s) above threshold ${threshold}: ${above
				.map((f) => `[${f.severity}/${f.artifact}] ${f.detail}`)
				.join("; ")}`;

	return {
		ok: true,
		verdict: {
			gate: "all",
			pass,
			rationale,
			findings,
			maxSeverity: threshold,
			attempt: i.attempt ?? 1,
		},
	};
}

interface AnalyzeSnapshot {
	reportPath: string;
	attempt: number;
	verdictPath: string;
	maxSeverity: GateSeverity;
}

/**
 * Outcome for the all-gate stage (T060): the child session runs
 * `speckit.analyze` and writes the JSON report to the deterministic path;
 * the collector folds it deterministically (threshold from the guard's
 * `maxSeverity` input, default `medium`) and writes the GateVerdict file.
 * An unparsable/missing report emits an INVALID verdict payload on purpose —
 * the stage's GateVerdict outputSchema rejects it and the bounded onInvalid
 * retry → halt path takes over; a silent pass is structurally impossible.
 */
export const analyzeAllOutcome = {
	name: "all-verdicts",
	collector: defineCollector<AnalyzeSnapshot>({
		snapshot: (ctx) => {
			const attempt = nextVerdictAttempt(ctx.cwd, ctx.runId, "all");
			const guardMax = (ctx.state.named["guard"]?.at(-1)?.data as { maxSeverity?: unknown } | undefined)?.maxSeverity;
			const maxSeverity =
				typeof guardMax === "string" && ANALYZE_SEVERITY_ORDER.includes(guardMax as GateSeverity)
					? (guardMax as GateSeverity)
					: DEFAULT_ANALYZE_MAX_SEVERITY;
			return {
				reportPath: join(ctx.cwd, ".rpiv", "artifacts", "analyze", ctx.runId, "report.json"),
				attempt,
				verdictPath: verdictPathFor(ctx.cwd, ctx.runId, "all", attempt),
				maxSeverity,
			};
		},
		collect: (ctx) => {
			const { reportPath, attempt, verdictPath, maxSeverity } = ctx.snapshot;
			let body: unknown;
			try {
				body = JSON.parse(readFileSync(reportPath, "utf-8")) as unknown;
			} catch {
				body = undefined; // missing/unparsable — the parser fails validation
			}
			const folded = computeAnalyzeVerdict({ report: body, maxSeverity, attempt });
			if (folded.ok) {
				writeVerdictFile(ctx.cwd, ctx.runId, folded.verdict);
				return {
					kind: "ok" as const,
					artifacts: [{ handle: fs(relative(ctx.cwd, verdictPath)), role: "primary" as const }],
				};
			}
			// Unparsable report: no verdict file, and the payload the parser
			// emits below cannot validate — bounded retry, then halt (never pass).
			return { kind: "ok" as const, artifacts: [] };
		},
	}),
	parser: defineParser<AnalyzeSnapshot>({
		parse: (ctx) => {
			const { verdictPath, maxSeverity } = ctx.snapshot;
			if (!existsSync(verdictPath)) {
				// No verdict was folded (unparsable/missing report): emit a payload
				// that FAILS the GateVerdict outputSchema so the runner's bounded
				// onInvalid retry re-prompts the child, then halts. Never silent.
				return {
					kind: "ok" as const,
					payload: {
						kind: "gate-verdict",
						data: {
							gate: "all",
							pass: false,
							rationale: `analyze report at ${verdictPath} could not be parsed into findings — no verdict folded`,
							findings: [],
							maxSeverity,
							attempt: 0, // fails the schema's attempt >= 1 on purpose
						},
					},
				};
			}
			try {
				const body = JSON.parse(readFileSync(verdictPath, "utf-8")) as unknown;
				const parsed = parseGateVerdict(body);
				if (!parsed.ok) {
					return { kind: "ok" as const, payload: { kind: "gate-verdict", data: body } };
				}
				return { kind: "ok" as const, payload: { kind: "gate-verdict", data: parsed.value } };
			} catch (err) {
				return { kind: "ok" as const, payload: { kind: "gate-verdict", data: { unreadable: String(err) } } };
			}
		},
	}),
};

// ---------------------------------------------------------------------------
// Verdict artifacts (T023) — deterministic per-run verdict files
// ---------------------------------------------------------------------------

export function verdictsRoot(cwd: string, runId: string): string {
	return join(cwd, ".rpiv", "artifacts", "verdicts", runId);
}

export function verdictPathFor(cwd: string, runId: string, gate: GateName, attempt: number): string {
	return join(verdictsRoot(cwd, runId), `${gate}__${attempt}.json`);
}

/** Next attempt number for a gate: existing verdict files + 1. */
export function nextVerdictAttempt(cwd: string, runId: string, gate: GateName): number {
	const dir = verdictsRoot(cwd, runId);
	if (!existsSync(dir)) return 1;
	let max = 0;
	for (const entry of readdirSync(dir)) {
		const m = new RegExp(`^${gate}__(\\d+)\\.json$`).exec(entry);
		if (m) max = Math.max(max, Number(m[1]));
	}
	return max + 1;
}

export function writeVerdictFile(cwd: string, runId: string, verdict: GateVerdict): string {
	const path = verdictPathFor(cwd, runId, verdict.gate, verdict.attempt);
	mkdirSync(dirname(path), { recursive: true });
	writeFileSync(path, `${JSON.stringify(verdict, null, 2)}\n`);
	return path;
}

interface VerdictSnapshot {
	attempt: number;
	verdictPath: string;
}

/**
 * Outcome for the three judgment gates: the child session writes the
 * GateVerdict JSON to the deterministic path; the collector enumerates that
 * file and the parser interprets it (validated downstream by the stage's
 * GateVerdict `outputSchema`).
 */
export function verdictOutcome(gate: Exclude<GateName, "converge">) {
	return {
		name: `${gate}-verdicts`,
		collector: defineCollector<VerdictSnapshot>({
			snapshot: (ctx) => {
				const attempt = nextVerdictAttempt(ctx.cwd, ctx.runId, gate);
				return { attempt, verdictPath: verdictPathFor(ctx.cwd, ctx.runId, gate, attempt) };
			},
			collect: (ctx) => {
				if (!existsSync(ctx.snapshot.verdictPath)) {
					return {
						kind: "fatal" as const,
						message: `${gate} gate did not emit a verdict at ${ctx.snapshot.verdictPath}`,
					};
				}
				return {
					kind: "ok" as const,
					artifacts: [{ handle: fs(relative(ctx.cwd, ctx.snapshot.verdictPath)), role: "primary" as const }],
				};
			},
		}),
		parser: defineParser<VerdictSnapshot>({
			parse: (ctx) => {
				let body: unknown;
				try {
					const handle = ctx.artifacts[0]?.handle;
					if (handle?.kind !== "fs") return { kind: "fatal" as const, message: "verdict artifact missing" };
					body = JSON.parse(readFileSync(join(ctx.cwd, handle.path), "utf-8"));
				} catch (err) {
					return { kind: "fatal" as const, message: `verdict unreadable: ${String(err)}` };
				}
				const parsed: ParseResult<GateVerdict> = parseGateVerdict(body);
				if (!parsed.ok) {
					// Extraction succeeded but the verdict is invalid: validity is
					// the stage outputSchema's job (GateVerdictStandardSchema wraps
					// parseGateVerdict), so an invalid verdict triggers the bounded
					// onInvalid retry — never a terminal parser fatal, never silent
					// coercion. Pass the raw body through for schema validation.
					return {
						kind: "ok" as const,
						payload: { kind: "gate-verdict", data: body },
					};
				}
				return { kind: "ok" as const, payload: { kind: "gate-verdict", data: parsed.value } };
			},
		}),
	};
}

interface ConvergeSnapshot {
	before: string;
	tasksPath: string;
	reportPath: string;
	attempt: number;
	verdictPath: string;
}

function tasksPathFor(state: RunView, cwd: string): string | undefined {
	const featureDirectory = (state.named["guard"]?.at(-1)?.data as { featureDirectory?: string } | undefined)
		?.featureDirectory;
	return featureDirectory ? join(cwd, featureDirectory, "tasks.md") : undefined;
}

/**
 * Outcome for the converge stage: snapshot tasks.md BEFORE the session,
 * diff AFTER, merge any spec-contradiction report, write the deterministic
 * verdict file, and publish the full GateVerdict (contracts convergence
 * special case — the script owns `pass`, the LLM never judges it).
 */
export const convergeOutcome = {
	name: "converge-verdicts",
	collector: defineCollector<ConvergeSnapshot>({
		snapshot: (ctx) => {
			const tasksPath = tasksPathFor(ctx.state, ctx.cwd);
			const attempt = nextVerdictAttempt(ctx.cwd, ctx.runId, "converge");
			return {
				before: tasksPath && existsSync(tasksPath) ? readFileSync(tasksPath, "utf-8") : "",
				tasksPath: tasksPath ?? "",
				reportPath: join(ctx.cwd, ".rpiv", "artifacts", "converge", ctx.runId, "report.json"),
				attempt,
				verdictPath: verdictPathFor(ctx.cwd, ctx.runId, "converge", attempt),
			};
		},
		collect: (ctx) => {
			const { tasksPath, before, reportPath, attempt } = ctx.snapshot;
			const after = existsSync(tasksPath) ? readFileSync(tasksPath, "utf-8") : before;
			const specContradictions = readConvergeReport(reportPath);
			const verdict = computeConvergeVerdict({ before, after, specContradictions, attempt });
			writeVerdictFile(ctx.cwd, ctx.runId, verdict);
			// bug fix (workflow-failed-message-error-workflow, D1): the verdict
			// file is the channel's PRIMARY artifact — halt-note consumers
			// (`verdictFileRef`) read `artifacts[0]` under the verdictOutcome
			// convention, and gate-verdict invariant 5 requires the halt note to
			// embed the verdict file's path. tasks.md (the stage's mutated file)
			// rides along as a secondary labeled artifact for the audit trail.
			const artifacts: Array<{ handle: ReturnType<typeof fs>; role: string }> = [
				{ handle: fs(relative(ctx.cwd, ctx.snapshot.verdictPath)), role: "primary" },
			];
			if (tasksPath && existsSync(tasksPath)) {
				artifacts.push({ handle: fs(relative(ctx.cwd, tasksPath)), role: "tasks" });
			}
			return { kind: "ok" as const, artifacts };
		},
	}),
	parser: defineParser<ConvergeSnapshot>({
		parse: (ctx) => {
			try {
				const body = JSON.parse(readFileSync(ctx.snapshot.verdictPath, "utf-8")) as unknown;
				const parsed = parseGateVerdict(body);
				if (!parsed.ok) {
					// Same posture as the judgment gates: pass through for the
					// stage outputSchema to reject (bounded retry, never coercion).
					return { kind: "ok" as const, payload: { kind: "gate-verdict", data: body } };
				}
				return { kind: "ok" as const, payload: { kind: "gate-verdict", data: parsed.value } };
			} catch (err) {
				return { kind: "fatal" as const, message: `converge verdict unreadable: ${String(err)}` };
			}
		},
	}),
};

// ---------------------------------------------------------------------------
// Route functions (T023; US2 extends — T030–T034)
// ---------------------------------------------------------------------------

function latestVerdict(state: RunView, channel: string): Output | undefined {
	return state.named[channel]?.at(-1);
}

function verdictData(output: Output | undefined): GateVerdict | undefined {
	const data = output?.data;
	if (!data || typeof data !== "object") return undefined;
	const v = data as Partial<GateVerdict>;
	if (typeof v.pass !== "boolean" || typeof v.gate !== "string") return undefined;
	return data as GateVerdict;
}

function verdictFileRef(output: Output | undefined): string {
	const handle = output?.artifacts?.[0]?.handle;
	return handle?.kind === "fs" ? handle.path : "(verdict file unavailable)";
}

function findingsSummary(verdict: GateVerdict): string {
	if (verdict.findings.length === 0) return "no findings";
	return verdict.findings.map((f) => `[${f.severity}/${f.artifact}] ${f.detail}`).join("; ");
}

export interface GateRouteOptions {
	/** Where a fail routes (undefined ⇒ halt — US1). Every fail routes here unconditionally. */
	fixStage?: string;
	/** Halt-note prefix names the failing gate (SC-002/SC-003). */
	gate: GateName;
	passTarget: string;
	verdictChannel: string;
	/**
	 * T042 — mode-conditional confirmation checkpoint: in `confirm` mode a
	 * PASS routes to this stage instead of `passTarget`; unattended runs skip
	 * it entirely. The mode flag is read from folded state (immutable after
	 * guard; `readsData: false` — data-model §7 invariant 4).
	 */
	confirm?: { stage: string };
}

/** The run's mode from the guard channel (immutable after guard). */
function runMode(state: RunView): "unattended" | "confirm" | undefined {
	return (state.named["guard"]?.at(-1)?.data as { mode?: string } | undefined)?.mode as
		"unattended" | "confirm" | undefined;
}

/**
 * Judgment-gate route: pass → `passTarget`; fail → the fix arm
 * UNCONDITIONALLY on every visit (FR-007; stage-contracts rule 1 — no
 * arrival counter, no exhaustion prediction: the runner's native
 * backward-jump cap is the sole budget and halts the run when it trips).
 * A route without a fix arm (US1 shape) halts with a structured note that
 * names the failing gate and embeds the final verdict's file path and
 * findings verbatim (SC-002/SC-003).
 */
export function gateRoute(opts: GateRouteOptions): EdgeFn {
	const targets = opts.fixStage
		? [opts.passTarget, opts.fixStage, "stop", ...(opts.confirm ? [opts.confirm.stage] : [])]
		: [opts.passTarget, "stop", ...(opts.confirm ? [opts.confirm.stage] : [])];
	const route: EdgeFn = defineRoute(targets, ({ state }) => {
		const verdict = verdictData(latestVerdict(state, opts.verdictChannel));
		if (!verdict) {
			setRouteNote(
				route,
				`${opts.gate} gate produced no validated verdict — halting rather than routing on unvalidated data (FR-011)`,
			);
			return "stop";
		}
		if (verdict.pass) {
			// T042 — confirmation mode pauses at the gate's checkpoint; the
			// checkpoint stage itself enforces the explicit go-ahead.
			if (opts.confirm && runMode(state) === "confirm") return opts.confirm.stage;
			return opts.passTarget;
		}
		if (opts.fixStage) return opts.fixStage;
		setRouteNote(
			route,
			`${opts.gate} gate FAILED — ` +
				`verdict: ${verdictFileRef(latestVerdict(state, opts.verdictChannel))}; findings: ${findingsSummary(verdict)}`,
		);
		return "stop";
	});
	return route;
}

/**
 * T042 — confirmation-checkpoint route: an explicit go-ahead (`approved: true`)
 * continues to `passTarget`; a DECLINE halts with a structured report naming
 * the gate (FR-014). A missing/invalid decision also halts — the checkpoint
 * never assumes a go-ahead. The mode flag was already consumed by the gate's
 * route; this route reads folded state only (`readsData: false`).
 */
export function confirmRoute(opts: { gate: "clarity" | "plan" | "all"; passTarget: string }): EdgeFn {
	const route: EdgeFn = defineRoute(
		[opts.passTarget, "stop"],
		({ state }) => {
			const decision = state.named[`${opts.gate}-confirm`]?.at(-1)?.data as { approved?: boolean } | undefined;
			if (decision?.approved === true) return opts.passTarget;
			setRouteNote(
				route,
				opts.gate === undefined
					? "confirmation checkpoint missing or invalid — halting"
					: `${opts.gate} confirmation ${decision?.approved === false ? "DECLINED" : "missing or invalid"} — halting with a structured report (FR-014; the checkpoint never assumes a go-ahead)`,
			);
			return "stop";
		},
		{ readsData: false },
	);
	return route;
}

/** Guard route: allow → target; deny → structured halt naming the blocking run. */
export function guardRoute(allowTarget: string): EdgeFn {
	const route: EdgeFn = defineRoute([allowTarget, "stop"], ({ state }) => {
		const data = state.named["guard"]?.at(-1)?.data as { allow?: boolean; reason?: string } | undefined;
		if (data?.allow === true) return allowTarget;
		setRouteNote(route, data?.reason ?? "guard rejected the input without a reason");
		return "stop";
	});
	return route;
}

/**
 * Const-check route (T038/T039; bug constitution-checks-…): usable AND
 * initialized constitution → specify; missing OR template-matching (a fresh
 * spec-kit init's un-initialized copy — not a real constitution) → the
 * constitution stage (creates it before ANY specification artifact —
 * SC-006 ordering); exists-but-empty/unreadable → halt with a reason
 * distinct from missing (the workflow never edits a REAL existing
 * constitution; a template copy carries no ratified content to protect).
 * Payloads predating the `initialized` field route as initialized (additive
 * schema change; behavior unchanged for old trail rows).
 */
export const constCheckRoute: EdgeFn = defineRoute(["specify", "constitution", "stop"], ({ state }) => {
	const data = state.named["const-check"]?.at(-1)?.data as
		{ exists?: boolean; usable?: boolean; initialized?: boolean } | undefined;
	const route = constCheckRoute;
	if (data?.exists === true && data?.usable === true) {
		if (data.initialized !== false) return "specify";
		setRouteNote(
			route,
			"constitution matches the spec-kit constitution template — treating it as un-initialized and routing to the constitution bootstrap stage (a template copy is not a ratified constitution)",
		);
		return "constitution";
	}
	if (data?.exists !== true) return "constitution";
	setRouteNote(
		route,
		"constitution exists but is empty or unreadable — halting before any specification artifact (distinct from missing; the workflow never edits an existing constitution)",
	);
	return "stop";
});

/**
 * Stack checkpoint route (T041): unattended + high-confidence inference →
 * plan directly; low confidence OR confirmation mode → the ask target
 * (confirmation mode always asks). The mode flag is read from folded state
 * (immutable after guard; `readsData: false` — data-model §7 invariant 4).
 * The edge into plan passes only after a validating choice artifact exists:
 * the `stack`/`stack-ask` stages' outputSchema enforces that.
 */
export function stackRoute(opts?: { askTarget?: string; lowTarget?: string }): EdgeFn {
	const askTarget = opts?.askTarget;
	const lowTarget = opts?.lowTarget ?? "stop";
	const targets = askTarget
		? ["plan", askTarget, "stop"]
		: lowTarget === "stop"
			? ["plan", "stop"]
			: ["plan", lowTarget];
	const route: EdgeFn = defineRoute(
		targets,
		({ state }) => {
			const data = state.named["stack"]?.at(-1)?.data as { confidence?: string } | undefined;
			const mode = (state.named["guard"]?.at(-1)?.data as { mode?: string } | undefined)?.mode;
			if (data?.confidence === "high" && mode !== "confirm") return "plan";
			if (askTarget) return askTarget;
			if (lowTarget !== "stop") return lowTarget;
			setRouteNote(
				route,
				"tech-stack inference is low confidence and this workflow phase does not ask — halting before plan (never plan unrecorded)",
			);
			return "stop";
		},
		{ readsData: false },
	);
	return route;
}

/** Structured halt note for a failed converge verdict (verdict path + findings verbatim — SC-002/SC-003). */
function convergeHaltNote(route: EdgeFn, state: RunView, verdict: GateVerdict, reason: string): "stop" {
	setRouteNote(
		route,
		`converge FAILED${reason ? ` (${reason})` : ""} — verdict: ` +
			`${verdictFileRef(latestVerdict(state, "converge-verdicts"))}; ` +
			`findings: ${findingsSummary(verdict)}`,
	);
	return "stop";
}

/**
 * Converge route (T034/T054/T066): pass → commit; fail splits by the
 * findings' artifact values (FR-011 — never prose): an `artifact: "spec"`
 * finding routes to the contradiction arm (`contradictionTarget`, e.g.
 * `all-fix`) for re-judgment through all-gate; a fail caused by appended
 * tasks re-enters `failTarget` (implement). Every fail routes to its arm
 * UNCONDITIONALLY — the contradiction arm shares all-fix's budget through
 * the runner's per-destination backward-jump ledger, not an app-layer count
 * (stage-contracts rule 1). The implement stage already re-reads the
 * converge findings as its gaps input.
 */
export function convergeRoute(opts?: {
	failTarget?: string;
	/** Where a fail-with-`artifact: "spec"`-finding routes (spec-chart contradiction edge). */
	contradictionTarget?: string;
}): EdgeFn {
	const failTarget = opts?.failTarget;
	const contradictionTarget = opts?.contradictionTarget;
	const targets = ["commit", failTarget, contradictionTarget, "stop"].filter(
		(t, idx, all) => t !== undefined && all.indexOf(t) === idx,
	) as string[];
	const route: EdgeFn = defineRoute(targets, ({ state }) => {
		const verdict = verdictData(latestVerdict(state, "converge-verdicts"));
		if (!verdict) {
			setRouteNote(route, "converge produced no validated verdict — halting");
			return "stop";
		}
		if (verdict.pass) return "commit";
		if (verdict.findings.some((f) => f.artifact === "spec") && contradictionTarget) {
			return contradictionTarget;
		}
		if (failTarget) return failTarget;
		return convergeHaltNote(route, state, verdict, "");
	});
	return route;
}

/**
 * Latest validated verdict envelope for a named verdict channel — used by
 * the fix-arm dispatch prompts to weave the findings and the verdict file
 * path into the repair instructions (T030/T031).
 */
export function latestVerdictOf(state: RunView, channel: string): Output | undefined {
	return latestVerdict(state, channel);
}

/** The verdict file path (repo-relative) recorded by a verdict channel entry. */
export function verdictPathOf(output: Output | undefined): string {
	const handle = output?.artifacts[0]?.handle;
	return handle?.kind === "fs" ? handle.path : "";
}

/**
 * bug fix (workflow-failed-message-error-workflow, D2): detect that the fix
 * arm was entered from the CONVERGE contradiction edge — the latest converge
 * verdict is a FAILED verdict carrying `artifact: "spec"` findings and is
 * NEWER than the latest verdict on the fix arm's own channel. An all-gate
 * fix-loop entry always follows a fresh failing all verdict, so channel
 * recency separates the two arms. "Newer" compares the runner's
 * monotonically allocated `meta.stageNumber` (the allocator survives resume —
 * `resume.ts` continues it from the trail max), so the rule holds for resumed
 * runs replaying the trail and for confirm-mode paths alike. Returns the
 * triggering converge verdict's envelope when the edge came from the
 * contradiction arm, else `undefined`.
 */
export function contradictionConvergeVerdict(state: RunView, armChannel = "all-verdicts"): Output | undefined {
	const armOut = latestVerdict(state, armChannel);
	const convergeOut = latestVerdict(state, "converge-verdicts");
	if (!convergeOut) return undefined;
	const verdict = verdictData(convergeOut);
	if (!verdict || verdict.pass) return undefined;
	if (!verdict.findings.some((f) => f.artifact === "spec")) return undefined;
	if (armOut && convergeOut.meta.stageNumber <= armOut.meta.stageNumber) return undefined;
	return convergeOut;
}

/** Findings of the latest validated verdict on a channel (empty when none). */
export function findingsOf(state: RunView, channel: string): readonly GateFinding[] {
	return verdictData(latestVerdict(state, channel))?.findings ?? [];
}
