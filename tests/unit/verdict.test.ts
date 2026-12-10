/**
 * T006 — Schema tests for GateVerdict (contracts/gate-verdict.schema.md).
 * Accepts valid verdicts; rejects: findings present with `pass: true`,
 * invalid severity, `attempt` < 1, empty `rationale`.
 */
import { describe, expect, it } from "vitest";
import { parseGateVerdict } from "../../src/schemas/verdict.js";

const valid = (over: Record<string, unknown> = {}) => ({
	gate: "clarity",
	pass: false,
	rationale: "spec contradicts itself on latency expectations",
	findings: [
		{
			severity: "high",
			artifact: "spec",
			detail: "resolve the real-time vs hours-stale contradiction",
		},
	],
	attempt: 1,
	...over,
});

describe("GateVerdict schema (T006)", () => {
	it("accepts a valid failing verdict with findings", () => {
		const r = parseGateVerdict(valid());
		expect(r.ok).toBe(true);
	});

	it("accepts a valid passing verdict with empty findings", () => {
		const r = parseGateVerdict(valid({ pass: true, findings: [] }));
		expect(r.ok).toBe(true);
	});

	it("accepts every gate literal", () => {
		for (const gate of ["clarity", "plan", "all", "converge"]) {
			expect(parseGateVerdict(valid({ gate })).ok).toBe(true);
		}
	});

	it("accepts every severity and artifact enum value", () => {
		for (const severity of ["high", "medium", "low"]) {
			for (const artifact of ["spec", "plan", "tasks", "implementation"]) {
				const v = valid({
					findings: [{ severity, artifact, detail: "something must change" }],
				});
				expect(parseGateVerdict(v).ok).toBe(true);
			}
		}
	});

	it("rejects findings present with pass: true (invariant 1)", () => {
		const r = parseGateVerdict(valid({ pass: true }));
		expect(r.ok).toBe(false);
	});

	it("rejects pass: false with empty findings (refinement is biconditional)", () => {
		const r = parseGateVerdict(valid({ pass: false, findings: [] }));
		expect(r.ok).toBe(false);
	});

	it("rejects an invalid severity", () => {
		const r = parseGateVerdict(valid({ findings: [{ severity: "fatal", artifact: "spec", detail: "x" }] }));
		expect(r.ok).toBe(false);
	});

	it("rejects an invalid artifact enum value", () => {
		const r = parseGateVerdict(valid({ findings: [{ severity: "high", artifact: "code", detail: "x" }] }));
		expect(r.ok).toBe(false);
	});

	it("rejects an empty finding detail", () => {
		const r = parseGateVerdict(valid({ findings: [{ severity: "high", artifact: "spec", detail: "" }] }));
		expect(r.ok).toBe(false);
	});

	it("rejects attempt < 1", () => {
		expect(parseGateVerdict(valid({ attempt: 0 })).ok).toBe(false);
		expect(parseGateVerdict(valid({ attempt: -1 })).ok).toBe(false);
	});

	it("rejects an empty rationale", () => {
		expect(parseGateVerdict(valid({ rationale: "" })).ok).toBe(false);
	});

	it("rejects an unknown gate literal", () => {
		expect(parseGateVerdict(valid({ gate: "readiness" })).ok).toBe(false);
	});

	it("rejects non-object input", () => {
		expect(parseGateVerdict(null).ok).toBe(false);
		expect(parseGateVerdict("pass").ok).toBe(false);
		expect(parseGateVerdict([]).ok).toBe(false);
	});

	it("rejections carry actionable issue messages", () => {
		const r = parseGateVerdict(valid({ pass: true }));
		expect(r.ok).toBe(false);
		if (!r.ok) expect(r.issues.length).toBeGreaterThan(0);
	});
});

/**
 * T056 — amended all-gate contract (contracts/gate-verdict.schema.md
 * "All-gate special case"; spec.md 2026-12-07 clarification; FR-006):
 * `critical` joins the severity union; the optional `maxSeverity` threshold
 * is recorded on the verdict; `pass: true` WITH sub-threshold findings is
 * valid for the `all` gate only and still invalid for clarity/plan/converge.
 */
describe("GateVerdict schema — amended all-gate contract (T056)", () => {
	const finding = (severity: string, over: Record<string, unknown> = {}) => ({
		severity,
		artifact: "spec",
		detail: "something must change",
		...over,
	});

	it("accepts the critical severity (joined the enum in the all-gate amendment)", () => {
		const r = parseGateVerdict(valid({ findings: [finding("critical")] }));
		expect(r.ok).toBe(true);
	});

	it("accepts every severity including critical on a passing-free failing verdict", () => {
		for (const severity of ["critical", "high", "medium", "low"]) {
			expect(parseGateVerdict(valid({ findings: [finding(severity)] })).ok).toBe(true);
		}
	});

	it("accepts the optional maxSeverity threshold field on every value", () => {
		for (const maxSeverity of ["critical", "high", "medium", "low"]) {
			expect(parseGateVerdict(valid({ maxSeverity })).ok).toBe(true);
		}
	});

	it("accepts a verdict without maxSeverity (the field is optional)", () => {
		expect(parseGateVerdict(valid()).ok).toBe(true);
	});

	it("rejects an invalid maxSeverity value", () => {
		expect(parseGateVerdict(valid({ maxSeverity: "fatal" })).ok).toBe(false);
		expect(parseGateVerdict(valid({ maxSeverity: "" })).ok).toBe(false);
		expect(parseGateVerdict(valid({ maxSeverity: 2 })).ok).toBe(false);
	});

	it("gate all: accepts pass: true with sub-threshold findings (default threshold medium)", () => {
		const r = parseGateVerdict(
			valid({ gate: "all", pass: true, maxSeverity: "medium", findings: [finding("medium"), finding("low")] }),
		);
		expect(r.ok).toBe(true);
	});

	it("gate all: accepts pass: true with findings at or below an explicit high threshold", () => {
		const r = parseGateVerdict(
			valid({ gate: "all", pass: true, maxSeverity: "high", findings: [finding("high"), finding("low")] }),
		);
		expect(r.ok).toBe(true);
	});

	it("gate all: rejects pass: true when a finding ranks ABOVE the threshold (default medium)", () => {
		expect(parseGateVerdict(valid({ gate: "all", pass: true, findings: [finding("high")] })).ok).toBe(false);
		expect(parseGateVerdict(valid({ gate: "all", pass: true, findings: [finding("critical")] })).ok).toBe(false);
	});

	it("gate all: rejects pass: true with a critical finding above an explicit high threshold", () => {
		const r = parseGateVerdict(
			valid({ gate: "all", pass: true, maxSeverity: "high", findings: [finding("critical")] }),
		);
		expect(r.ok).toBe(false);
	});

	it("clarity/plan/converge still REJECT pass: true with findings, even sub-threshold ones", () => {
		for (const gate of ["clarity", "plan", "converge"]) {
			const r = parseGateVerdict(valid({ gate, pass: true, maxSeverity: "critical", findings: [finding("low")] }));
			expect(r.ok).toBe(false);
		}
	});

	it("folding a passing verdict with recorded threshold round-trips through the schema", () => {
		const verdict = {
			gate: "all" as const,
			pass: true,
			rationale: "analyze report: 2 finding(s), none above threshold medium",
			findings: [finding("medium"), finding("low")],
			maxSeverity: "medium" as const,
			attempt: 1,
		};
		expect(parseGateVerdict(verdict).ok).toBe(true);
	});
});
