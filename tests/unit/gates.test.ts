/**
 * T064 — Unit tests for the gate route functions in src/steps/gates.ts
 * (supersedes the T027 budget-left/budget-spent split): a failing verdict
 * routes to its fix arm UNCONDITIONALLY on every visit — the route carries no
 * arrival counter and predicts no exhaustion; the runner's native
 * backward-jump cap is the sole budget (contracts/stage-contracts.md rule 1;
 * research R4 Reversal). No route branches on prose fields; each route
 * function is imported directly and invoked without instantiating the
 * workflow graph (FR-007, FR-011, FR-013).
 */
import { describe, expect, it } from "vitest";
import { fs, type Output, type RunView } from "@juicesharp/rpiv-workflow";
import { gateRoute } from "../../src/steps/gates.js";
import type { GateVerdict } from "../../src/schemas/verdict.js";

function verdictOutput(verdict: GateVerdict, path: string): Output {
	return {
		kind: "gate-verdict",
		data: verdict,
		meta: { stage: "test", stageNumber: 1, ts: "2026-12-06T00:00:00.000Z", runId: "run-test" },
		artifacts: [{ handle: fs(path), role: "primary" }],
	};
}

function stateWith(channels: Record<string, Output[]>): RunView {
	return { originalInput: "", output: undefined, named: channels };
}

const failVerdict = (over: Partial<GateVerdict> = {}): GateVerdict => ({
	gate: "clarity",
	pass: false,
	rationale: "the spec contradicts itself",
	findings: [{ severity: "high", artifact: "spec", detail: "resolve the latency contradiction" }],
	attempt: 1,
	...over,
});

const clarityRoute = gateRoute({
	gate: "clarity",
	verdictChannel: "clarity-verdicts",
	passTarget: "stack",
	fixStage: "clarify",
});

describe("gateRoute (T064 — unconditional fail routing)", () => {
	it("routes a pass verdict to the pass target", () => {
		const state = stateWith({
			"clarity-verdicts": [verdictOutput({ ...failVerdict(), pass: true, findings: [] }, "v/1.json")],
		});
		expect(clarityRoute({ output: undefined, state })).toBe("stack");
	});

	it("routes a failing verdict to the fix stage unconditionally on the first visit", () => {
		const state = stateWith({
			"clarity-verdicts": [verdictOutput(failVerdict(), "v/1.json")],
		});
		expect(clarityRoute({ output: undefined, state })).toBe("clarify");
	});

	it("routes a failing verdict to the fix stage even after many fix-arm visits (no app-layer counter — the runner owns the cap)", () => {
		// The route carries no arrival detector: however many fix hops have
		// already happened, a fresh failing verdict routes to the fix arm.
		// Exhaustion is the runner's backward-jump cap to trip (rule 1).
		const prior = Array.from({ length: 10 }, (_, i) =>
			verdictOutput(failVerdict({ attempt: i + 1 }), `v/fix-${i}.json`),
		);
		const state = stateWith({
			"clarity-verdicts": [verdictOutput(failVerdict({ attempt: 11 }), "v/11.json")],
			clarify: prior,
		});
		expect(clarityRoute({ output: undefined, state })).toBe("clarify");
	});

	it("routes identically regardless of gate re-execution history (verdict-channel volume is not a budget signal)", () => {
		const verdicts = Array.from({ length: 5 }, (_, i) => verdictOutput(failVerdict({ attempt: i + 1 }), `v/${i}.json`));
		const state = stateWith({ "clarity-verdicts": verdicts });
		expect(clarityRoute({ output: undefined, state })).toBe("clarify");
	});

	it("does not branch on prose fields — rationale/findings-text differences route identically", () => {
		const stateA = stateWith({
			"clarity-verdicts": [verdictOutput(failVerdict({ rationale: "prose A" }), "v/1.json")],
		});
		const stateB = stateWith({
			"clarity-verdicts": [
				verdictOutput(
					failVerdict({
						rationale: "completely different prose B",
						findings: [{ severity: "low", artifact: "plan", detail: "different detail text" }],
					}),
					"v/1.json",
				),
			],
		});
		expect(clarityRoute({ output: undefined, state: stateA })).toBe(clarityRoute({ output: undefined, state: stateB }));
	});

	it("halts (not fix-loops) when no validated verdict exists — never routes on unvalidated data (FR-011)", () => {
		const state = stateWith({ "clarity-verdicts": [] });
		expect(clarityRoute({ output: undefined, state })).toBe("stop");
	});

	it("a US1-style route without a fix arm halts on fail", () => {
		const haltOnly = gateRoute({
			gate: "plan",
			verdictChannel: "plan-verdicts",
			passTarget: "tasks",
		});
		const state = stateWith({
			"plan-verdicts": [verdictOutput({ ...failVerdict(), gate: "plan" }, "v/1.json")],
		});
		expect(haltOnly({ output: undefined, state })).toBe("stop");
	});
});
