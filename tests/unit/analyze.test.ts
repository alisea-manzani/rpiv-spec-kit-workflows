/**
 * T056 — analyze findings→verdict fold suite (contracts/gate-verdict.schema.md
 * "All-gate special case"; FR-006): the deterministic fold over a
 * `speckit.analyze` report — CRITICAL/HIGH/MEDIUM/LOW → lowercase
 * normalization, `pass` = no finding above the run's max-severity threshold
 * (ordering low < medium < high < critical), `maxSeverity` recorded on the
 * verdict, and an unparsable report NEVER producing a silent pass (it must
 * fail so the stage's bounded onInvalid retry → halt path takes over).
 */
import { describe, expect, it } from "vitest";
import { computeAnalyzeVerdict, normalizeAnalyzeSeverity } from "../../src/steps/gates.js";
import { parseGateVerdict } from "../../src/schemas/verdict.js";

const report = (findings: unknown[]) => ({ findings });
const f = (severity: string, over: Record<string, unknown> = {}) => ({
	severity,
	artifact: "spec",
	detail: "resolve the cross-artifact inconsistency",
	...over,
});

describe("normalizeAnalyzeSeverity (T056)", () => {
	it("normalizes the analyze report's CRITICAL/HIGH/MEDIUM/LOW to lowercase", () => {
		expect(normalizeAnalyzeSeverity("CRITICAL")).toBe("critical");
		expect(normalizeAnalyzeSeverity("HIGH")).toBe("high");
		expect(normalizeAnalyzeSeverity("MEDIUM")).toBe("medium");
		expect(normalizeAnalyzeSeverity("LOW")).toBe("low");
	});

	it("accepts already-lowercase and mixed-case spellings", () => {
		expect(normalizeAnalyzeSeverity("critical")).toBe("critical");
		expect(normalizeAnalyzeSeverity("High")).toBe("high");
	});

	it("rejects anything outside the analyze severity vocabulary", () => {
		expect(normalizeAnalyzeSeverity("severe")).toBeUndefined();
		expect(normalizeAnalyzeSeverity("")).toBeUndefined();
		expect(normalizeAnalyzeSeverity(undefined)).toBeUndefined();
		expect(normalizeAnalyzeSeverity(3)).toBeUndefined();
	});
});

describe("computeAnalyzeVerdict (T056)", () => {
	it("passes with only sub-threshold findings (default threshold medium)", () => {
		const r = computeAnalyzeVerdict({ report: report([f("MEDIUM"), f("LOW")]) });
		expect(r.ok).toBe(true);
		if (!r.ok) return;
		expect(r.verdict.gate).toBe("all");
		expect(r.verdict.pass).toBe(true);
		expect(r.verdict.findings).toHaveLength(2);
	});

	it("normalizes finding severities to lowercase in the emitted verdict", () => {
		const r = computeAnalyzeVerdict({ report: report([f("CRITICAL"), f("High"), f("medium"), f("Low")]) });
		expect(r.ok).toBe(true);
		if (!r.ok) return;
		expect(r.verdict.findings.map((x) => x.severity)).toEqual(["critical", "high", "medium", "low"]);
	});

	it("fails on a HIGH finding over the default medium threshold", () => {
		const r = computeAnalyzeVerdict({ report: report([f("LOW"), f("HIGH")]) });
		expect(r.ok).toBe(true);
		if (!r.ok) return;
		expect(r.verdict.pass).toBe(false);
	});

	it("fails on a CRITICAL finding over the default medium threshold", () => {
		const r = computeAnalyzeVerdict({ report: report([f("CRITICAL")]) });
		expect(r.ok).toBe(true);
		if (!r.ok) return;
		expect(r.verdict.pass).toBe(false);
	});

	it("passes an empty-findings report (clean analysis)", () => {
		const r = computeAnalyzeVerdict({ report: report([]) });
		expect(r.ok).toBe(true);
		if (!r.ok) return;
		expect(r.verdict.pass).toBe(true);
		expect(r.verdict.findings).toEqual([]);
	});

	it("honors an explicit high threshold: high passes, critical fails", () => {
		const high = computeAnalyzeVerdict({ report: report([f("HIGH"), f("LOW")]), maxSeverity: "high" });
		expect(high.ok).toBe(true);
		if (high.ok) expect(high.verdict.pass).toBe(true);
		const critical = computeAnalyzeVerdict({ report: report([f("HIGH"), f("CRITICAL")]), maxSeverity: "high" });
		expect(critical.ok).toBe(true);
		if (critical.ok) expect(critical.verdict.pass).toBe(false);
	});

	it("honors a low threshold: medium findings fail", () => {
		const r = computeAnalyzeVerdict({ report: report([f("MEDIUM")]), maxSeverity: "low" });
		expect(r.ok).toBe(true);
		if (r.ok) expect(r.verdict.pass).toBe(false);
	});

	it("honors a critical threshold: every finding passes", () => {
		const r = computeAnalyzeVerdict({ report: report([f("CRITICAL"), f("HIGH")]), maxSeverity: "critical" });
		expect(r.ok).toBe(true);
		if (r.ok) expect(r.verdict.pass).toBe(true);
	});

	it("records the applied threshold in the verdict's maxSeverity field", () => {
		for (const maxSeverity of ["critical", "high", "medium", "low"] as const) {
			const r = computeAnalyzeVerdict({ report: report([]), maxSeverity });
			expect(r.ok).toBe(true);
			if (r.ok) expect(r.verdict.maxSeverity).toBe(maxSeverity);
		}
	});

	it("defaults the recorded threshold to medium when none is given", () => {
		const r = computeAnalyzeVerdict({ report: report([]) });
		expect(r.ok).toBe(true);
		if (r.ok) expect(r.verdict.maxSeverity).toBe("medium");
	});

	it("keeps sub-threshold findings on a passing verdict (all-gate special case)", () => {
		const r = computeAnalyzeVerdict({ report: report([f("MEDIUM"), f("LOW")]) });
		expect(r.ok).toBe(true);
		if (!r.ok) return;
		expect(r.verdict.pass).toBe(true);
		expect(r.verdict.findings.every((x) => x.severity === "medium" || x.severity === "low")).toBe(true);
	});

	it("defaults attempt to 1 and honors an explicit attempt", () => {
		const r = computeAnalyzeVerdict({ report: report([]) });
		expect(r.ok).toBe(true);
		if (r.ok) expect(r.verdict.attempt).toBe(1);
		const r2 = computeAnalyzeVerdict({ report: report([]), attempt: 3 });
		expect(r2.ok).toBe(true);
		if (r2.ok) expect(r2.verdict.attempt).toBe(3);
	});

	it("emits verdicts that round-trip through parseGateVerdict (schema-valid)", () => {
		for (const [rep, threshold] of [
			[report([f("MEDIUM"), f("LOW")]), undefined],
			[report([f("HIGH")]), undefined],
			[report([f("CRITICAL"), f("HIGH")]), "high" as const],
			[report([]), "low" as const],
		] as const) {
			const r = computeAnalyzeVerdict({ report: rep, maxSeverity: threshold });
			expect(r.ok).toBe(true);
			if (!r.ok) continue;
			expect(parseGateVerdict(r.verdict).ok).toBe(true);
		}
	});

	it("names the failing findings in the rationale of a failing verdict", () => {
		const r = computeAnalyzeVerdict({ report: report([f("HIGH", { detail: "duplicate requirement A7" })]) });
		expect(r.ok).toBe(true);
		if (!r.ok) return;
		expect(r.verdict.rationale).toContain("duplicate requirement A7");
	});
});

describe("computeAnalyzeVerdict — unparsable reports never pass silently (T056)", () => {
	const bad: Array<[string, unknown]> = [
		["not an object", "CRITICAL: spec conflicts with plan"],
		["null report", null],
		["array report", [f("HIGH")]],
		["missing findings array", { analysis: "clean" }],
		["findings not an array", { findings: "HIGH findings exist" }],
		["finding not an object", { findings: ["HIGH at spec.md:L12"] }],
		["unknown severity", { findings: [f("SEVERE")] }],
		["missing severity", { findings: [{ artifact: "spec", detail: "x" }] }],
		["unknown artifact", { findings: [f("HIGH", { artifact: "code" })] }],
		["empty detail", { findings: [f("HIGH", { detail: "" })] }],
	];

	it.each(bad)("rejects unparsable input: %s", (_label, value) => {
		const r = computeAnalyzeVerdict({ report: value });
		expect(r.ok).toBe(false);
		if (r.ok) return;
		// The reason is actionable — it names what could not be parsed.
		expect(r.reason.length).toBeGreaterThan(0);
	});

	it("an unparsable report yields NO verdict object at all (retry-then-halt, never a silent pass)", () => {
		const r = computeAnalyzeVerdict({ report: "garbage markdown table" });
		expect(r.ok).toBe(false);
		// There is no `verdict` to route on: the caller must fail the stage
		// into the bounded onInvalid retry → halt path, never emit pass.
		if (!r.ok) expect("verdict" in r).toBe(false);
	});
});
