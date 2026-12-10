/**
 * GateVerdict — the machine-readable readiness judgment shared by all four
 * gates (clarity, plan, all, converge).
 *
 * Canonical contract: specs/001-spec-build-workflow/contracts/gate-verdict.schema.md
 * Data model: specs/001-spec-build-workflow/data-model.md §3
 *
 * Invariant 1 (schema refinement): `findings.length === 0 ⇔ pass === true` —
 * with the amended all-gate special case (contracts
 * gate-verdict.schema.md, 2026-12-07; FR-006): the `all` gate MAY record
 * `pass: true` WITH sub-threshold findings present, valid only when every
 * finding ranks at or below the verdict's `maxSeverity` threshold (default
 * `medium` when absent). For `clarity`/`plan`/`converge` the strict
 * biconditional still holds.
 *
 * SCHEMA VERSIONING (constitution Principle V): changes to this schema are
 * MAJOR. 2.0.0 (2026-12-07 amendment): `critical` joined the severity enum
 * and the optional `maxSeverity` threshold field landed (all-gate
 * `speckit.analyze` fold); consumers reading `findings[].severity` must
 * handle `critical`.
 */
import { Type, type Static } from "typebox";
import { issue, isPlainObject, standardSchemaFromCheck, type ParseResult, type SchemaIssue } from "./standard.js";

export const FindingSeverity = Type.Union([
	Type.Literal("critical"),
	Type.Literal("high"),
	Type.Literal("medium"),
	Type.Literal("low"),
]);

export const FindingArtifact = Type.Union([
	Type.Literal("spec"),
	Type.Literal("plan"),
	Type.Literal("tasks"),
	Type.Literal("implementation"),
]);

export const Finding = Type.Object({
	severity: FindingSeverity,
	artifact: FindingArtifact,
	detail: Type.String({ minLength: 1 }), // actionable: what must change
});

export const GateName = Type.Union([
	Type.Literal("clarity"), // specification ready for planning?
	Type.Literal("plan"), // plan ready?
	Type.Literal("all"), // spec+plan+tasks cross-artifact alignment?
	Type.Literal("converge"), // implementation satisfies spec?
]);

export const GateVerdictSchema = Type.Object({
	gate: GateName,
	pass: Type.Boolean(), // the only routing discriminator
	rationale: Type.String({ minLength: 1 }), // machine-auditable summary
	findings: Type.Array(Finding), // empty iff pass === true (all-gate special case: sub-threshold findings allowed)
	maxSeverity: Type.Optional(FindingSeverity), // the pass threshold applied; recorded on the `all` gate for audit
	attempt: Type.Integer({ minimum: 1 }), // re-judgment # for this gate
});

export type GateVerdict = Static<typeof GateVerdictSchema>;
export type GateFinding = Static<typeof Finding>;
export type GateSeverity = Static<typeof FindingSeverity>;

const GATES = ["clarity", "plan", "all", "converge"] as const;
const SEVERITIES = ["critical", "high", "medium", "low"] as const;
const ARTIFACTS = ["spec", "plan", "tasks", "implementation"] as const;

/** Severity ordering for the all-gate threshold comparison (low < medium < high < critical). */
export const SEVERITY_RANK: Readonly<Record<GateSeverity, number>> = { low: 0, medium: 1, high: 2, critical: 3 };

/** The all-gate threshold applied when a verdict does not record one (contracts default). */
export const DEFAULT_MAX_SEVERITY: GateSeverity = "medium";

function checkFinding(value: unknown, at: ReadonlyArray<string | number>): SchemaIssue[] {
	if (!isPlainObject(value)) return [issue("finding must be an object", at)];
	const issues: SchemaIssue[] = [];
	if (typeof value.severity !== "string" || !SEVERITIES.includes(value.severity as (typeof SEVERITIES)[number])) {
		issues.push(issue(`finding.severity must be one of ${SEVERITIES.join(", ")}`, [...at, "severity"]));
	}
	if (typeof value.artifact !== "string" || !ARTIFACTS.includes(value.artifact as (typeof ARTIFACTS)[number])) {
		issues.push(issue(`finding.artifact must be one of ${ARTIFACTS.join(", ")}`, [...at, "artifact"]));
	}
	if (typeof value.detail !== "string" || value.detail.length < 1) {
		issues.push(issue("finding.detail must be a non-empty string (what must change)", [...at, "detail"]));
	}
	return issues;
}

/**
 * Validate an unknown value as a GateVerdict, enforcing the base contract
 * plus the invariant-1 refinement (`findings.length === 0 ⇔ pass === true`).
 */
export function parseGateVerdict(value: unknown): ParseResult<GateVerdict> {
	if (!isPlainObject(value)) {
		return { ok: false, issues: [issue("verdict must be a JSON object")] };
	}
	const issues: SchemaIssue[] = [];

	if (typeof value.gate !== "string" || !GATES.includes(value.gate as (typeof GATES)[number])) {
		issues.push(issue(`gate must be one of ${GATES.join(", ")}`, ["gate"]));
	}
	if (typeof value.pass !== "boolean") {
		issues.push(issue("pass must be a boolean (the sole routing discriminator)", ["pass"]));
	}
	if (typeof value.rationale !== "string" || value.rationale.length < 1) {
		issues.push(issue("rationale must be a non-empty string", ["rationale"]));
	}
	if (typeof value.attempt !== "number" || !Number.isInteger(value.attempt) || value.attempt < 1) {
		issues.push(issue("attempt must be an integer >= 1", ["attempt"]));
	}
	if (value.maxSeverity !== undefined) {
		if (typeof value.maxSeverity !== "string" || !SEVERITIES.includes(value.maxSeverity as GateSeverity)) {
			issues.push(issue(`maxSeverity must be one of ${SEVERITIES.join(", ")}`, ["maxSeverity"]));
		}
	}
	if (!Array.isArray(value.findings)) {
		issues.push(issue("findings must be an array (empty iff pass === true)", ["findings"]));
	} else {
		value.findings.forEach((f, i) => issues.push(...checkFinding(f, ["findings", i])));
		// Invariant 1 — refinement (contracts invariant 1, amended 2026-12-07).
		// clarity/plan/converge: strict `findings.length === 0 ⇔ pass === true`.
		// all: `pass: true` MAY carry findings, but every one must rank at or
		// below the verdict's maxSeverity threshold (default medium when absent).
		if (value.pass === true && value.findings.length > 0) {
			if (value.gate === "all") {
				const threshold =
					typeof value.maxSeverity === "string" && SEVERITIES.includes(value.maxSeverity as GateSeverity)
						? (value.maxSeverity as GateSeverity)
						: DEFAULT_MAX_SEVERITY;
				const above = value.findings.filter(
					(f) =>
						isPlainObject(f) &&
						typeof f.severity === "string" &&
						SEVERITIES.includes(f.severity as GateSeverity) &&
						SEVERITY_RANK[f.severity as GateSeverity] > SEVERITY_RANK[threshold],
				);
				if (above.length > 0) {
					issues.push(
						issue(
							`pass: true on the all gate requires every finding at or below maxSeverity "${threshold}" (got ${above.length} finding(s) above it) — all-gate special case`,
							["pass"],
						),
					);
				}
			} else {
				issues.push(
					issue(`pass: true requires findings to be empty (got ${value.findings.length}) — invariant 1`, ["pass"]),
				);
			}
		}
		if (value.pass === false && value.findings.length === 0) {
			issues.push(
				issue("pass: false requires at least one finding describing what must change — invariant 1", ["pass"]),
			);
		}
	}

	if (issues.length > 0) return { ok: false, issues };
	// SAFETY: gate/pass/findings/attempt/rationale were validated above
	// (including the findings⇔pass refinement); the cast only attaches the
	// static type.
	return { ok: true, value: value as unknown as GateVerdict };
}

/** Standard Schema v1 wrapper — the runner-facing `outputSchema` for gates. */
export const GateVerdictStandardSchema = standardSchemaFromCheck<GateVerdict>(
	"spec-build/gate-verdict",
	parseGateVerdict,
);
