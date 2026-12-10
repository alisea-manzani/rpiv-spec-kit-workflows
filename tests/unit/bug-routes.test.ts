/**
 * 002 T010/T019/T033 — routing tests (contracts/stage-contracts.md graph +
 * "Budgets"; FR-006/SC-002/SC-003). Edge functions are pure functions of
 * folded state + verdict JSON — never prose (FR-008). Backward edges are
 * bounded SOLELY by the runner's native caps (3 backward jumps per
 * destination, 8-lap ceiling): every non-terminal verdict routes to its
 * target unconditionally on every visit; no route counts arrivals or
 * predicts exhaustion (research R4 Reversal).
 */
import { describe, expect, it } from "vitest";
import { marksReadsData } from "@juicesharp/rpiv-workflow";
import type { Output, RunView } from "@juicesharp/rpiv-workflow";
import { bugConfirmRoute, fixOutcomeRoute, triageRoute, verifyRoute } from "../../src/steps/bug-routes.js";
import type { FixOutcomeVerdict, TriageVerdict, VerificationVerdict } from "../../src/schemas/bug-verdict.js";

function output(data: unknown): Output {
	return {
		kind: "verdict",
		data,
		meta: { stage: "test", stageNumber: 1, ts: "2026-12-07T00:00:00.000Z", runId: "run-test" },
		artifacts: [],
	};
}
function stateWith(channels: Record<string, Output[]>): RunView {
	return { originalInput: "", output: undefined, named: channels };
}
const triage = (outcome: TriageVerdict["outcome"]): TriageVerdict => ({
	bugSlug: "alpha",
	outcome,
	findings:
		outcome === "unsupported" ? [{ message: "assessment absent", severity: "high", source: "assessment.md" }] : [],
});
const fixOutcome = (outcome: FixOutcomeVerdict["outcome"]): FixOutcomeVerdict => ({
	bugSlug: "alpha",
	outcome,
	findings: [],
	changedPaths: [],
});
const verify = (outcome: VerificationVerdict["outcome"]): VerificationVerdict => ({
	bugSlug: "alpha",
	outcome,
	reproductionExercised: true,
	checks: [],
	findings: [],
});
const guard = (mode: "unattended" | "confirm") => output({ allow: true, mode, bugSlug: "alpha" });

describe("triageRoute happy path (T010)", () => {
	const route = triageRoute({ fixTarget: "fix", confirmTarget: "assess-confirm", reportTarget: "report" });
	it("routes bug (unattended) straight to fix", () => {
		const state = stateWith({ guard: [guard("unattended")], triage: [output(triage("bug"))] });
		expect(route({ output: undefined, state })).toBe("fix");
	});
	it("routes bug (confirm) through assess-confirm", () => {
		const state = stateWith({ guard: [guard("confirm")], triage: [output(triage("bug"))] });
		expect(route({ output: undefined, state })).toBe("assess-confirm");
	});
	it("routes not-a-bug to the terminal report stage", () => {
		const state = stateWith({ guard: [guard("unattended")], triage: [output(triage("not-a-bug"))] });
		expect(route({ output: undefined, state })).toBe("report");
	});
});

describe("triageRoute unsupported (T019; FR-003)", () => {
	it("FAIL-halts with a structured message and touches no source", () => {
		const route = triageRoute({ fixTarget: "fix", confirmTarget: "assess-confirm", reportTarget: "report" });
		const state = stateWith({ guard: [guard("unattended")], triage: [output(triage("unsupported"))] });
		expect(route({ output: undefined, state })).toBe("stop");
	});
});

describe("fixOutcomeRoute (T010/T019)", () => {
	const route = fixOutcomeRoute({ testTarget: "test", reAssessTarget: "assess" });
	it("routes applied to test", () => {
		const state = stateWith({ "fix-outcome": [output(fixOutcome("applied"))] });
		expect(route({ output: undefined, state })).toBe("test");
	});
	it("routes re-assess to assess on the first visit", () => {
		const state = stateWith({
			triage: [output(triage("bug"))], // one assess entry so far
			"fix-outcome": [output(fixOutcome("re-assess"))],
		});
		expect(route({ output: undefined, state })).toBe("assess");
	});
	it("routes re-assess to assess unconditionally on every visit (T033; the runner enforces the cap)", () => {
		// Even past the runner's default backward-jump budget the route still
		// returns its target — no app-layer arrival counting, no spent-halt
		// (research R4 Reversal; contracts "Budgets").
		const state = stateWith({
			triage: [
				output(triage("bug")),
				output(triage("bug")),
				output(triage("bug")),
				output(triage("bug")),
				output(triage("bug")),
			],
			"fix-outcome": [
				output(fixOutcome("re-assess")),
				output(fixOutcome("re-assess")),
				output(fixOutcome("re-assess")),
				output(fixOutcome("re-assess")),
				output({
					...fixOutcome("re-assess"),
					findings: [{ message: "deviation still open", severity: "high", source: "fix.md" }],
				}),
			],
		});
		expect(route({ output: undefined, state })).toBe("assess");
	});
});

describe("verifyRoute (T010/T019)", () => {
	const route = verifyRoute({
		commitTarget: "commit",
		confirmTarget: "verify-confirm",
		partialTarget: "fix",
		failedTarget: "assess",
	});
	it("routes verified (unattended) to commit; (confirm) to verify-confirm", () => {
		expect(
			route({
				output: undefined,
				state: stateWith({ guard: [guard("unattended")], "verify-verdict": [output(verify("verified"))] }),
			}),
		).toBe("commit");
		expect(
			route({
				output: undefined,
				state: stateWith({ guard: [guard("confirm")], "verify-verdict": [output(verify("verified"))] }),
			}),
		).toBe("verify-confirm");
	});
	it("routes partial back to fix", () => {
		const state = stateWith({
			"fix-outcome": [output(fixOutcome("applied"))],
			"verify-verdict": [output(verify("partial"))],
		});
		expect(route({ output: undefined, state })).toBe("fix");
	});
	it("routes failed back to assess", () => {
		const state = stateWith({
			triage: [output(triage("bug"))],
			"fix-outcome": [output(fixOutcome("applied"))],
			"verify-verdict": [output(verify("failed"))],
		});
		expect(route({ output: undefined, state })).toBe("assess");
	});
	it("routes partial back to fix unconditionally on every visit (T033)", () => {
		// Past the runner's default budget the route still returns its target;
		// exhaustion is the runner's halt record, not a route decision.
		const state = stateWith({
			"fix-outcome": [
				output(fixOutcome("applied")),
				output(fixOutcome("applied")),
				output(fixOutcome("applied")),
				output(fixOutcome("applied")),
				output(fixOutcome("applied")),
			],
			"verify-verdict": [output(verify("partial"))],
		});
		expect(route({ output: undefined, state })).toBe("fix");
	});
	it("routes failed back to assess unconditionally on every visit (T033)", () => {
		const state = stateWith({
			triage: [
				output(triage("bug")),
				output(triage("bug")),
				output(triage("bug")),
				output(triage("bug")),
				output(triage("bug")),
			],
			"fix-outcome": [
				output(fixOutcome("applied")),
				output(fixOutcome("applied")),
				output(fixOutcome("applied")),
				output(fixOutcome("applied")),
				output(fixOutcome("applied")),
			],
			"verify-verdict": [output(verify("failed"))],
		});
		expect(route({ output: undefined, state })).toBe("assess");
	});
});

describe("bugConfirmRoute (bug rpiv-gives-warnings-about-spec-bug-workflow)", () => {
	it("routes an approved decision to the pass target", () => {
		const route = bugConfirmRoute({ checkpoint: "assess-confirm", passTarget: "fix" });
		const state = stateWith({ "assess-confirm": [output({ approved: true })] });
		expect(route({ output: undefined, state })).toBe("fix");
	});
	it("halts with a structured note on decline (no go-ahead recorded)", () => {
		const route = bugConfirmRoute({ checkpoint: "verify-confirm", passTarget: "commit" });
		const state = stateWith({ "verify-confirm": [output({ approved: false })] });
		expect(route({ output: undefined, state })).toBe("stop");
	});
	it("does not carry the READS_DATA marker (reads folded state only)", () => {
		// Regression pin: the default readsData: true marker made the validator
		// emit spurious route-reads-unvalidated-data warnings on the confirm
		// stages, which deliberately carry no outputSchema.
		const route = bugConfirmRoute({ checkpoint: "assess-confirm", passTarget: "fix" });
		expect(marksReadsData(route)).toBe(false);
	});
});
