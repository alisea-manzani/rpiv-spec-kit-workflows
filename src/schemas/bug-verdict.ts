/**
 * Bug verdict schemas (002 T004; FR-008, FR-014).
 *
 * Canonical contract: specs/002-spec-bug-workflow/contracts/verdicts.schema.md
 * Data model: specs/002-spec-bug-workflow/data-model.md §7
 *
 * The three machine-readable routing decisions (triage, fix-outcome,
 * verification) ship as TypeBox schemas (Standard Schema v1) published as
 * script-stage `outputSchema`s, validated at runtime, and written as JSON
 * under `.rpiv/artifacts/verdicts/<run-id>/`. Routing is a pure function of
 * these values; no edge reads prose (research R3).
 *
 * SCHEMA VERSIONING (constitution Principle V): any field change is a MAJOR
 * contract change — the declared `BUG_VERDICT_SCHEMA_VERSION` below is the
 * audit anchor.
 */
import { Type, type Static } from "typebox";
import { issue, isPlainObject, standardSchemaFromCheck, type ParseResult, type SchemaIssue } from "./standard.js";

/** Declared contract version — a field change is MAJOR per constitution V. */
export const BUG_VERDICT_SCHEMA_VERSION = "1.0.0";

/** Findings severity (report-derived); narrower than the assessment's own scale. */
export const VerdictFindingSeverity = Type.Union([Type.Literal("high"), Type.Literal("medium"), Type.Literal("low")]);
export type VerdictFindingSeverity = Static<typeof VerdictFindingSeverity>;

/**
 * A severity-tagged, actionable finding. Findings ride with the verdict so
 * halt reports and confirm checkpoints can name outstanding findings without
 * reading prose reports (SC-002/SC-003), and a `failed` verification carries
 * its evidence into the re-assessment (FR-006).
 */
export const VerdictFindingSchema = Type.Object({
	message: Type.String(), // actionable statement of the finding
	severity: VerdictFindingSeverity,
	source: Type.String(), // report field or path the finding came from
});
export type VerdictFinding = Static<typeof VerdictFindingSchema>;

/** Shared verdict spine: every verdict carries the slug and its findings. */
export const VerdictBaseSchema = Type.Object({
	bugSlug: Type.String(), // the run's bug slug
	findings: Type.Array(VerdictFindingSchema), // outstanding findings; empty when none
});

/** Triage outcome — the `triage` stage's routing discriminator. */
export const TriageOutcome = Type.Union([Type.Literal("unsupported"), Type.Literal("not-a-bug"), Type.Literal("bug")]);
export type TriageOutcome = Static<typeof TriageOutcome>;

/** Assessment severity scale (data-model §4); rides as an optional field. */
export const AssessmentSeverity = Type.Union([
	Type.Literal("critical"),
	Type.Literal("high"),
	Type.Literal("medium"),
	Type.Literal("low"),
]);
export type AssessmentSeverity = Static<typeof AssessmentSeverity>;

/** `triage` stage output (contracts/verdicts.schema.md). */
export const TriageVerdictSchema = Type.Object({
	...VerdictBaseSchema.properties,
	outcome: TriageOutcome,
	severity: Type.Optional(AssessmentSeverity),
});
export type TriageVerdict = Static<typeof TriageVerdictSchema>;

/** Fix-outcome routing discriminator (contracts/verdicts.schema.md). */
export const FixOutcome = Type.Union([Type.Literal("applied"), Type.Literal("re-assess")]);
export type FixOutcome = Static<typeof FixOutcome>;

/** `fix-outcome` stage output (contracts/verdicts.schema.md). */
export const FixOutcomeVerdictSchema = Type.Object({
	...VerdictBaseSchema.properties,
	outcome: FixOutcome,
	changedPaths: Type.Array(Type.String()), // source paths the fix checkpointed (FR-004 attribution)
});
export type FixOutcomeVerdict = Static<typeof FixOutcomeVerdictSchema>;

/** Verification routing discriminator (contracts/verdicts.schema.md). */
export const VerificationOutcome = Type.Union([
	Type.Literal("verified"),
	Type.Literal("partial"),
	Type.Literal("failed"),
]);
export type VerificationOutcome = Static<typeof VerificationOutcome>;

/** One Checks Performed row (data-model §6). */
export const VerificationCheckSchema = Type.Object({
	name: Type.String(),
	result: Type.Union([Type.Literal("pass"), Type.Literal("fail"), Type.Literal("skipped"), Type.Literal("not-run")]),
});
export type VerificationCheck = Static<typeof VerificationCheckSchema>;

/** `verify-verdict` stage output — incl. the reproduction-exercised evidence. */
export const VerificationVerdictSchema = Type.Object({
	...VerdictBaseSchema.properties,
	outcome: VerificationOutcome,
	// false ⇒ a "verified" verdict is an over-claim: the parser downgrades it
	// to "partial" with a high-severity finding (FR-005).
	reproductionExercised: Type.Boolean(),
	checks: Type.Array(VerificationCheckSchema),
});
export type VerificationVerdict = Static<typeof VerificationVerdictSchema>;

// ---------------------------------------------------------------------------
// Runtime parsers (Standard Schema validation entry points)
// ---------------------------------------------------------------------------

const FINDING_SEVERITIES = ["high", "medium", "low"] as const;
const ASSESSMENT_SEVERITIES = ["critical", "high", "medium", "low"] as const;
const TRIAGE_OUTCOMES = ["unsupported", "not-a-bug", "bug"] as const;
const FIX_OUTCOMES = ["applied", "re-assess"] as const;
const VERIFICATION_OUTCOMES = ["verified", "partial", "failed"] as const;
const CHECK_RESULTS = ["pass", "fail", "skipped", "not-run"] as const;

function parseFinding(value: unknown, at: string, issues: SchemaIssue[]): VerdictFinding | undefined {
	if (!isPlainObject(value)) {
		issues.push(issue("finding must be a JSON object", [at]));
		return undefined;
	}
	let bad = false;
	if (typeof value.message !== "string" || value.message.length < 1) {
		issues.push(issue("finding.message must be a non-empty string", [at, "message"]));
		bad = true;
	}
	if (typeof value.severity !== "string" || !(FINDING_SEVERITIES as readonly string[]).includes(value.severity)) {
		issues.push(issue(`finding.severity must be one of ${FINDING_SEVERITIES.join(", ")}`, [at, "severity"]));
		bad = true;
	}
	if (typeof value.source !== "string") {
		issues.push(issue("finding.source must be a string", [at, "source"]));
		bad = true;
	}
	if (bad) return undefined;
	// SAFETY: message/severity/source validated above; cast attaches the type.
	return value as unknown as VerdictFinding;
}

function parseFindings(value: unknown, issues: SchemaIssue[]): VerdictFinding[] | undefined {
	if (!Array.isArray(value)) {
		issues.push(issue("findings must be an array", ["findings"]));
		return undefined;
	}
	const out: VerdictFinding[] = [];
	value.forEach((entry, index) => {
		const finding = parseFinding(entry, `findings[${index}]`, issues);
		if (finding) out.push(finding);
	});
	return issues.length > 0 ? undefined : out;
}

function parseVerdictBase(
	value: Record<string, unknown>,
	issues: SchemaIssue[],
): {
	bugSlug: string;
	findings: VerdictFinding[];
} | null {
	if (typeof value.bugSlug !== "string" || value.bugSlug.length < 1) {
		issues.push(issue("bugSlug must be a non-empty string", ["bugSlug"]));
	}
	const findings = parseFindings(value.findings, issues);
	if (!findings) return null;
	return { bugSlug: value.bugSlug as string, findings };
}

export function parseTriageVerdictValue(value: unknown): ParseResult<TriageVerdict> {
	if (!isPlainObject(value)) {
		return { ok: false, issues: [issue("triage verdict must be a JSON object")] };
	}
	const issues: SchemaIssue[] = [];
	const base = parseVerdictBase(value, issues);
	if (typeof value.outcome !== "string" || !(TRIAGE_OUTCOMES as readonly string[]).includes(value.outcome)) {
		issues.push(issue(`outcome must be one of ${TRIAGE_OUTCOMES.join(", ")}`, ["outcome"]));
	}
	if (
		value.severity !== undefined &&
		(!(ASSESSMENT_SEVERITIES as readonly string[]).includes(value.severity as string) ||
			typeof value.severity !== "string")
	) {
		issues.push(issue(`severity must be one of ${ASSESSMENT_SEVERITIES.join(", ")} when present`, ["severity"]));
	}
	if (issues.length > 0 || !base) return { ok: false, issues };
	// SAFETY: every field validated above; the cast only attaches the type.
	return { ok: true, value: value as unknown as TriageVerdict };
}

export function parseFixOutcomeVerdictValue(value: unknown): ParseResult<FixOutcomeVerdict> {
	if (!isPlainObject(value)) {
		return { ok: false, issues: [issue("fix-outcome verdict must be a JSON object")] };
	}
	const issues: SchemaIssue[] = [];
	const base = parseVerdictBase(value, issues);
	if (typeof value.outcome !== "string" || !(FIX_OUTCOMES as readonly string[]).includes(value.outcome)) {
		issues.push(issue(`outcome must be one of ${FIX_OUTCOMES.join(", ")}`, ["outcome"]));
	}
	if (!Array.isArray(value.changedPaths) || value.changedPaths.some((p) => typeof p !== "string")) {
		issues.push(issue("changedPaths must be an array of strings", ["changedPaths"]));
	}
	if (issues.length > 0 || !base) return { ok: false, issues };
	// SAFETY: every field validated above; the cast only attaches the type.
	return { ok: true, value: value as unknown as FixOutcomeVerdict };
}

export function parseVerificationVerdictValue(value: unknown): ParseResult<VerificationVerdict> {
	if (!isPlainObject(value)) {
		return { ok: false, issues: [issue("verification verdict must be a JSON object")] };
	}
	const issues: SchemaIssue[] = [];
	const base = parseVerdictBase(value, issues);
	if (typeof value.outcome !== "string" || !(VERIFICATION_OUTCOMES as readonly string[]).includes(value.outcome)) {
		issues.push(issue(`outcome must be one of ${VERIFICATION_OUTCOMES.join(", ")}`, ["outcome"]));
	}
	if (typeof value.reproductionExercised !== "boolean") {
		issues.push(issue("reproductionExercised must be a boolean", ["reproductionExercised"]));
	}
	if (!Array.isArray(value.checks) || value.checks.some((c) => !isPlainObject(c))) {
		issues.push(issue("checks must be an array of { name, result } objects", ["checks"]));
	} else {
		value.checks.forEach((entry: unknown, index: number) => {
			const check = entry as { name?: unknown; result?: unknown };
			if (typeof check.name !== "string") {
				issues.push(issue("check.name must be a string", ["checks", index, "name"]));
			}
			if (typeof check.result !== "string" || !(CHECK_RESULTS as readonly string[]).includes(check.result)) {
				issues.push(
					issue(`checks[${index}].result must be one of ${CHECK_RESULTS.join(", ")}`, ["checks", index, "result"]),
				);
			}
		});
	}
	if (issues.length > 0 || !base) return { ok: false, issues };
	// SAFETY: every field validated above; the cast only attaches the type.
	return { ok: true, value: value as unknown as VerificationVerdict };
}

export const TriageVerdictStandardSchema = standardSchemaFromCheck<TriageVerdict>(
	"spec-bug/triage-verdict",
	parseTriageVerdictValue,
);
export const FixOutcomeVerdictStandardSchema = standardSchemaFromCheck<FixOutcomeVerdict>(
	"spec-bug/fix-outcome-verdict",
	parseFixOutcomeVerdictValue,
);
export const VerificationVerdictStandardSchema = standardSchemaFromCheck<VerificationVerdict>(
	"spec-bug/verification-verdict",
	parseVerificationVerdictValue,
);
