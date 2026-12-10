/**
 * RunRecord + GuardVerdict — the per-feature active-run guard (FR-015).
 *
 * Canonical contract: specs/001-spec-build-workflow/contracts/run-guard.schema.md
 * Data model: specs/001-spec-build-workflow/data-model.md §1
 *
 * Status derivation reads ONLY the JSONL trail rows (header / terminal
 * markers); it never consults wall-clock time (contract rule 6,
 * determinism — constitution IV).
 *
 * SCHEMA VERSIONING (constitution Principle V): changes are MAJOR.
 */
import { Type, type Static } from "typebox";
import { issue, isPlainObject, standardSchemaFromCheck, type ParseResult, type SchemaIssue } from "./standard.js";

export const RUN_ID_PATTERN = "^\\d{4}-\\d{2}-\\d{2}_\\d{2}-\\d{2}-\\d{2}-[0-9a-f]{4}$";

export const RunRecordSchema = Type.Object({
	runId: Type.String({ pattern: RUN_ID_PATTERN }),
	workflow: Type.String(), // must equal "spec-build"
	featureDirectory: Type.String(), // guard key, e.g. "specs/001-x"
	featureSlug: Type.String(),
	mode: Type.Union([Type.Literal("unattended"), Type.Literal("confirm")]),
	status: Type.Union([
		Type.Literal("active"), // header exists, no terminal row
		Type.Literal("completed"), // terminal commit row landed
		Type.Literal("halted"), // halt route landed with structured report
	]),
});

export type RunRecord = Static<typeof RunRecordSchema>;

export const GuardVerdictSchema = Type.Object({
	allow: Type.Boolean(),
	reason: Type.Optional(Type.String()), // actionable halt message when denied
	blockingRunId: Type.Optional(Type.String()), // the active run's identity
	// 002 T003 — additive extension (MINOR per constitution V): the spec-bug
	// guard keys the per-bug scan on `bugSlug`; spec-build runs never set it.
	bugSlug: Type.Optional(Type.String()),
});

export type GuardVerdict = Static<typeof GuardVerdictSchema>;

export type RunStatus = "active" | "completed" | "halted";

/**
 * One parsed JSONL trail row — either the header or a stage/routing row.
 * Structural subset of the runner's row shapes (state.ts); extra fields are
 * tolerated and ignored.
 */
export interface TrailRow {
	// Header fields
	runId?: string;
	workflow?: string;
	input?: string;
	ts?: string;
	v?: number;
	// Stage-row fields
	stage?: string;
	stageNumber?: number;
	status?: string;
	errMsg?: string;
	type?: string;
	decision?: string;
	note?: string;
	[key: string]: unknown;
}

const MODES = ["unattended", "confirm"] as const;
const STATUSES = ["active", "completed", "halted"] as const;
const RUN_ID_RE = new RegExp(RUN_ID_PATTERN);

export function parseRunRecord(value: unknown): ParseResult<RunRecord> {
	if (!isPlainObject(value)) {
		return { ok: false, issues: [issue("run record must be a JSON object")] };
	}
	const issues: SchemaIssue[] = [];
	if (typeof value.runId !== "string" || !RUN_ID_RE.test(value.runId)) {
		issues.push(issue(`runId must match ${RUN_ID_PATTERN}`, ["runId"]));
	}
	if (typeof value.workflow !== "string" || value.workflow.length < 1) {
		issues.push(issue("workflow must be a non-empty string", ["workflow"]));
	}
	if (typeof value.featureDirectory !== "string" || value.featureDirectory.length < 1) {
		issues.push(issue("featureDirectory must be a non-empty string", ["featureDirectory"]));
	}
	if (typeof value.featureSlug !== "string" || value.featureSlug.length < 1) {
		issues.push(issue("featureSlug must be a non-empty string", ["featureSlug"]));
	}
	if (typeof value.mode !== "string" || !MODES.includes(value.mode as (typeof MODES)[number])) {
		issues.push(issue(`mode must be one of ${MODES.join(", ")}`, ["mode"]));
	}
	if (typeof value.status !== "string" || !STATUSES.includes(value.status as (typeof STATUSES)[number])) {
		issues.push(issue(`status must be one of ${STATUSES.join(", ")}`, ["status"]));
	}
	if (issues.length > 0) return { ok: false, issues };
	// SAFETY: every RunRecord field was validated above (patterns, enums,
	// non-empty checks); the cast only attaches the static type.
	return { ok: true, value: value as unknown as RunRecord };
}

export function parseGuardVerdict(value: unknown): ParseResult<GuardVerdict> {
	if (!isPlainObject(value)) {
		return { ok: false, issues: [issue("guard verdict must be a JSON object")] };
	}
	const issues: SchemaIssue[] = [];
	if (typeof value.allow !== "boolean") {
		issues.push(issue("allow must be a boolean", ["allow"]));
	}
	if (value.reason !== undefined && typeof value.reason !== "string") {
		issues.push(issue("reason must be a string when present", ["reason"]));
	}
	if (value.blockingRunId !== undefined && typeof value.blockingRunId !== "string") {
		issues.push(issue("blockingRunId must be a string when present", ["blockingRunId"]));
	}
	if (value.bugSlug !== undefined && typeof value.bugSlug !== "string") {
		issues.push(issue("bugSlug must be a string when present", ["bugSlug"]));
	}
	if (issues.length > 0) return { ok: false, issues };
	// SAFETY: allow/reason/blockingRunId/bugSlug were validated above; the cast
	// only attaches the static type.
	return { ok: true, value: value as unknown as GuardVerdict };
}

export const RunRecordStandardSchema = standardSchemaFromCheck<RunRecord>("spec-build/run-record", parseRunRecord);
export const GuardVerdictStandardSchema = standardSchemaFromCheck<GuardVerdict>(
	"spec-build/guard-verdict",
	parseGuardVerdict,
);

/**
 * Derive a run's lifecycle status from its parsed JSONL trail rows —
 * rows only, never wall-clock (contract rule 6).
 *
 * - `completed`: a `commit` stage row with `status: "completed"` landed
 *   (the terminal stage — data-model §1 state transitions); spec-bug's
 *   not-a-bug path lands its terminal row at `report` instead (additive
 *   002 extension — spec-build has no `report` stage).
 * - `halted`: a `failed`/`aborted` stage row, or a routing row with
 *   `decision: "stop"` (a routed halt with its structured report).
 * - `active`: header present, no terminal marker (default).
 */
export function deriveRunStatusFromRows(rows: readonly TrailRow[]): RunStatus {
	for (const row of rows) {
		if ((row.stage === "commit" || row.stage === "report") && row.status === "completed") return "completed";
	}
	for (const row of rows) {
		if (row.status === "failed" || row.status === "aborted") return "halted";
		if (row.type === "routing" && row.decision === "stop") return "halted";
	}
	return "active";
}
