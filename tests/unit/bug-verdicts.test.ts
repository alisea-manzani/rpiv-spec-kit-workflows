/**
 * 002 T005/T008 — schema + parser tests for the bug verdicts
 * (contracts/verdicts.schema.md; data-model.md §4–§6).
 *
 * Schemas section (T005): each verdict schema accepts the contract's shape
 * and rejects missing `bugSlug`/`outcome`/`findings`, invalid outcome
 * literals, and bad severity values.
 */
import { describe, expect, it } from "vitest";
import {
	FixOutcomeVerdictStandardSchema,
	TriageVerdictStandardSchema,
	VerificationVerdictStandardSchema,
	parseFixOutcomeVerdictValue,
	parseTriageVerdictValue,
	parseVerificationVerdictValue,
	BUG_VERDICT_SCHEMA_VERSION,
} from "../../src/schemas/bug-verdict.js";

const finding = { message: "m", severity: "high" as const, source: "assessment.md" };
const base = { bugSlug: "alpha", findings: [finding] };

const hasIssues = (r: unknown): boolean =>
	Array.isArray((r as { issues?: unknown }).issues) && (r as { issues: unknown[] }).issues.length > 0;

describe("verdict schema versioning (T005; constitution V)", () => {
	it("declares a semver schema-version constant", () => {
		expect(BUG_VERDICT_SCHEMA_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
	});
});

describe("TriageVerdict schema (T005)", () => {
	it("accepts the contract's shape for every outcome literal", () => {
		for (const outcome of ["unsupported", "not-a-bug", "bug"]) {
			const check = TriageVerdictStandardSchema["~standard"].validate({ ...base, outcome });
			expect(hasIssues(check), `outcome ${outcome}`).toBe(false);
		}
		expect(parseTriageVerdictValue({ ...base, outcome: "bug", severity: "critical" }).ok).toBe(true);
	});

	it("rejects a missing bugSlug, outcome, or findings", () => {
		expect(parseTriageVerdictValue({ outcome: "bug", findings: [] }).ok).toBe(false);
		expect(parseTriageVerdictValue({ bugSlug: "a", findings: [] }).ok).toBe(false);
		expect(parseTriageVerdictValue({ bugSlug: "a", outcome: "bug" }).ok).toBe(false);
	});

	it("rejects an invalid outcome literal", () => {
		expect(parseTriageVerdictValue({ ...base, outcome: "maybe" }).ok).toBe(false);
		expect(parseTriageVerdictValue({ ...base, outcome: "valid" }).ok).toBe(false);
	});

	it("rejects bad finding severities and a bad optional severity", () => {
		expect(
			parseTriageVerdictValue({
				bugSlug: "a",
				outcome: "bug",
				findings: [{ message: "m", severity: "critical", source: "s" }],
			}).ok,
		).toBe(false);
		expect(parseTriageVerdictValue({ ...base, outcome: "bug", severity: "fatal" }).ok).toBe(false);
	});
});

describe("FixOutcomeVerdict schema (T005)", () => {
	it("accepts applied and re-assess with changedPaths", () => {
		for (const outcome of ["applied", "re-assess"]) {
			const check = FixOutcomeVerdictStandardSchema["~standard"].validate({
				...base,
				outcome,
				changedPaths: ["src/x.ts"],
			});
			expect(hasIssues(check), `outcome ${outcome}`).toBe(false);
		}
	});

	it("rejects a missing bugSlug/outcome/findings or an invalid outcome literal", () => {
		expect(parseFixOutcomeVerdictValue({ outcome: "applied", findings: [], changedPaths: [] }).ok).toBe(false);
		expect(parseFixOutcomeVerdictValue({ bugSlug: "a", findings: [], changedPaths: [] }).ok).toBe(false);
		expect(parseFixOutcomeVerdictValue({ bugSlug: "a", outcome: "applied" }).ok).toBe(false);
		expect(parseFixOutcomeVerdictValue({ ...base, outcome: "partial", changedPaths: [] }).ok).toBe(false);
	});

	it("rejects a malformed changedPaths array", () => {
		expect(parseFixOutcomeVerdictValue({ ...base, outcome: "applied", changedPaths: "src" }).ok).toBe(false);
		expect(parseFixOutcomeVerdictValue({ ...base, outcome: "applied", changedPaths: [1] }).ok).toBe(false);
	});
});

describe("VerificationVerdict schema (T005)", () => {
	it("accepts the contract's shape incl. checks and reproductionExercised", () => {
		const check = VerificationVerdictStandardSchema["~standard"].validate({
			...base,
			outcome: "verified",
			reproductionExercised: true,
			checks: [{ name: "Reproduction (post-fix)", result: "pass" }],
		});
		expect(hasIssues(check)).toBe(false);
	});

	it("accepts every result literal on checks", () => {
		for (const result of ["pass", "fail", "skipped", "not-run"]) {
			expect(
				parseVerificationVerdictValue({
					...base,
					outcome: "partial",
					reproductionExercised: false,
					checks: [{ name: "suite", result }],
				}).ok,
				`result ${result}`,
			).toBe(true);
		}
	});

	it("rejects a missing bugSlug/outcome/findings/reproductionExercised/checks", () => {
		const good = { ...base, outcome: "verified", reproductionExercised: true, checks: [] };
		const {
			bugSlug: _b,
			outcome: _o,
			findings: _f,
			...rest
		} = good as Record<string, unknown> & {
			bugSlug: string;
			outcome: string;
			findings: unknown[];
		};
		expect(parseVerificationVerdictValue({ ...rest, bugSlug: undefined }).ok).toBe(false);
		expect(parseVerificationVerdictValue({ ...rest, outcome: undefined }).ok).toBe(false);
		expect(parseVerificationVerdictValue({ ...rest, findings: undefined }).ok).toBe(false);
		expect(parseVerificationVerdictValue({ ...good, reproductionExercised: undefined }).ok).toBe(false);
		expect(parseVerificationVerdictValue({ ...good, checks: undefined }).ok).toBe(false);
	});

	it("rejects invalid outcome literals and bad check results", () => {
		expect(parseVerificationVerdictValue({ ...base, outcome: "ok", reproductionExercised: true, checks: [] }).ok).toBe(
			false,
		);
		expect(
			parseVerificationVerdictValue({
				...base,
				outcome: "verified",
				reproductionExercised: true,
				checks: [{ name: "c", result: "maybe" }],
			}).ok,
		).toBe(false);
	});
});
// ---------------------------------------------------------------------------
// Parsers section (T008) — deterministic report-field parsing
// ---------------------------------------------------------------------------
import {
	parseFixOutcomeVerdict,
	parseTriageVerdict,
	parseVerificationVerdict,
	verdictArtifactPath,
} from "../../src/steps/bug-verdicts.js";

const ASSESSMENT_HEADER = `# Bug Assessment: export order

- **Slug**: alpha
- **Created**: 2026-12-07
- **Source**: pasted text
- **Verdict**: valid
- **Severity**: high

## Report (verbatim or summarized)

rows come back reversed

## Symptom

The export returns rows reversed; expected insertion order.
`;

describe("parseTriageVerdict (T008)", () => {
	it("maps 'valid' to bug with severity and clarification findings", () => {
		const body = `${ASSESSMENT_HEADER}\n## Open Questions\n\n- [NEEDS CLARIFICATION: which endpoint?]\n`;
		const v = parseTriageVerdict(body, { bugSlug: "alpha" });
		expect(v.outcome).toBe("bug");
		expect(v.severity).toBe("high");
		expect(v.bugSlug).toBe("alpha");
		expect(v.findings.some((f) => f.message.includes("NEEDS CLARIFICATION"))).toBe(true);
		expect(v.findings.some((f) => f.message.toLowerCase().includes("severity"))).toBe(true);
	});

	it("maps 'likely valid, needs reproduction' to bug with the evidence-gap findings", () => {
		const body = ASSESSMENT_HEADER.replace("**Verdict**: valid", "**Verdict**: likely valid, needs reproduction");
		const v = parseTriageVerdict(body, { bugSlug: "alpha" });
		expect(v.outcome).toBe("bug");
	});

	it("maps 'invalid' to not-a-bug carrying the assessment's stated why", () => {
		const body = ASSESSMENT_HEADER.replace("**Verdict**: valid", "**Verdict**: invalid");
		const v = parseTriageVerdict(body, { bugSlug: "alpha" });
		expect(v.outcome).toBe("not-a-bug");
		expect(v.findings.length).toBeGreaterThan(0);
		expect(v.findings[0]?.message).toContain("reversed");
	});

	it("maps an absent assessment to unsupported with a reason finding", () => {
		const v = parseTriageVerdict(undefined, { bugSlug: "alpha" });
		expect(v.outcome).toBe("unsupported");
		expect(v.findings[0]?.severity).toBe("high");
		expect(v.findings[0]?.message.toLowerCase()).toContain("absent");
	});

	it("fails loudly on a present-but-unparsable assessment", () => {
		expect(() => parseTriageVerdict("# Bug Assessment\n\nno verdict line here\n", { bugSlug: "a" })).toThrow();
		expect(() =>
			parseTriageVerdict(`${ASSESSMENT_HEADER.replace("valid", "mostly fine")}`, { bugSlug: "a" }),
		).toThrow();
	});
});

const FIX_BODY = `# Bug Fix: export order

- **Slug**: alpha
- **Fixed**: 2026-12-07
- **Assessment**: ./assessment.md
- **Status**: applied

## Summary

Reversed the sort key in the exporter.

## Changes

| File | Change | Notes |
| ---- | ------ | ----- |
| \`src/export.ts\` | modified | sort key flipped |
| \`tests/export.test.ts\` | added test | pins order |

## Deviations from Assessment

(empty)
`;

describe("parseFixOutcomeVerdict (T008)", () => {
	it("maps applied (no wrong-assessment deviation) to applied with changed paths", () => {
		const v = parseFixOutcomeVerdict(FIX_BODY, { bugSlug: "alpha" });
		expect(v.outcome).toBe("applied");
		expect(v.changedPaths).toEqual(["src/export.ts", "tests/export.test.ts"]);
		expect(v.findings).toEqual([]);
	});

	it("maps not-applied to re-assess", () => {
		const v = parseFixOutcomeVerdict(FIX_BODY.replace("**Status**: applied", "**Status**: not-applied"), {
			bugSlug: "alpha",
		});
		expect(v.outcome).toBe("re-assess");
		expect(v.findings.length).toBeGreaterThan(0);
	});

	it("maps a wrong-assessment deviation to re-assess with the deviation as a finding", () => {
		const body = FIX_BODY.replace(
			"## Deviations from Assessment\n\n(empty)",
			"## Deviations from Assessment\n\n- The assessment was wrong: root cause is elsewhere (the serializer, not the exporter).",
		);
		const v = parseFixOutcomeVerdict(body, { bugSlug: "alpha" });
		expect(v.outcome).toBe("re-assess");
		expect(v.findings.some((f) => f.message.toLowerCase().includes("serializer"))).toBe(true);
	});

	it("fails loudly on a missing/unparsable fix report", () => {
		expect(() => parseFixOutcomeVerdict("", { bugSlug: "a" })).toThrow();
		expect(() => parseFixOutcomeVerdict("# Bug Fix\n\nno status\n", { bugSlug: "a" })).toThrow();
	});
});

const TEST_BODY = `# Bug Verification: export order

- **Slug**: alpha
- **Result**: verified

## Summary

Reproduction now yields insertion order.

## Checks Performed

| Check | Command / Action | Result | Notes |
| ----- | ---------------- | ------ | ----- |
| Reproduction (post-fix) | \`npm run repro\` | pass | ordered |
| New / updated tests | \`npm test\` | pass | green |
| Regression suite | \`npm test\` | pass | green |
| Lint / type-check | \`npm run lint\` | pass | clean |
`;

describe("parseVerificationVerdict (T008)", () => {
	it("maps verified with the reproduction exercised", () => {
		const v = parseVerificationVerdict(TEST_BODY, { bugSlug: "alpha" });
		expect(v.outcome).toBe("verified");
		expect(v.reproductionExercised).toBe(true);
		expect(v.checks.length).toBe(4);
		expect(v.findings).toEqual([]);
	});

	it("downgrades an over-claim: verified without an exercised reproduction ⇒ partial + high finding", () => {
		const body = TEST_BODY.replace(
			"| Reproduction (post-fix) | `npm run repro` | pass | ordered |",
			"| Reproduction (post-fix) | — | not-run | env missing |",
		);
		const v = parseVerificationVerdict(body, { bugSlug: "alpha" });
		expect(v.outcome).toBe("partial");
		expect(v.reproductionExercised).toBe(false);
		const f = v.findings.find((x) => x.severity === "high");
		expect(f?.message.toLowerCase()).toContain("reproduction");
	});

	it("downgrades when the reproduction row is missing entirely", () => {
		const body = TEST_BODY.replace("| Reproduction (post-fix) | `npm run repro` | pass | ordered |\n", "");
		const v = parseVerificationVerdict(body, { bugSlug: "alpha" });
		expect(v.outcome).toBe("partial");
	});

	it("maps partial and failed outcomes with the failing checks as findings", () => {
		const partial = parseVerificationVerdict(TEST_BODY.replace("**Result**: verified", "**Result**: partial"), {
			bugSlug: "alpha",
		});
		expect(partial.outcome).toBe("partial");
		const failed = parseVerificationVerdict(TEST_BODY.replace("**Result**: verified", "**Result**: failed"), {
			bugSlug: "alpha",
		});
		expect(failed.outcome).toBe("failed");
	});

	it("fails loudly on a missing/unparsable test report", () => {
		expect(() => parseVerificationVerdict("", { bugSlug: "a" })).toThrow();
		expect(() => parseVerificationVerdict("# Report\n\nnothing\n", { bugSlug: "a" })).toThrow();
	});
});

describe("verdict artifact paths (T008; data-model §7)", () => {
	it("writes verdict JSON under .rpiv/artifacts/verdicts/<run-id>/", () => {
		expect(verdictArtifactPath("2026-12-07_22-08-45-9d88", "triage")).toBe(
			".rpiv/artifacts/verdicts/2026-12-07_22-08-45-9d88/triage.json",
		);
	});
});
