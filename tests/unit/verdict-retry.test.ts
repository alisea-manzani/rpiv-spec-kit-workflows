/**
 * T028 — Unit tests for invalid-verdict handling: a schema-invalid verdict
 * triggers a bounded `onInvalid` retry then halt — never silent coercion
 * (contracts/gate-verdict.schema.md invariant 4).
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { defineWorkflow, produces, runWorkflow } from "@juicesharp/rpiv-workflow";
import { GateVerdictStandardSchema } from "../../src/schemas/verdict.js";
import { nextVerdictAttempt, verdictOutcome, verdictPathFor } from "../../src/steps/gates.js";
import { createMockHost } from "../integration/helpers/mock-host.js";

/** Dynamic prompt carrying the deterministic verdict write target (as the real gates do). */
const verdictPrompt = (ctx: { cwd: string; input?: { meta?: { runId?: string } } }) => {
	const runId = ctx.input?.meta?.runId ?? "";
	const attempt = nextVerdictAttempt(ctx.cwd, runId, "clarity");
	return `write a GateVerdict JSON to ${verdictPathFor(ctx.cwd, runId, "clarity", attempt)}`;
};

const scratchDirs: string[] = [];
function scratchRepo(): string {
	const dir = mkdtempSync(join(tmpdir(), "spec-build-retry-"));
	scratchDirs.push(dir);
	mkdirSync(join(dir, "specs", "001-x"), { recursive: true });
	writeFileSync(join(dir, "specs", "001-x", "spec.md"), "# Spec\n");
	return dir;
}
afterAll(() => {
	for (const d of scratchDirs) rmSync(d, { recursive: true, force: true });
});

/** A minimal entry seed so the gate stage's prompt sees input.meta.runId
 * (mirrors the real graph, where `guard` precedes every judgment gate). */
const seed = produces.script({
	run: () => ({ kind: "seed", artifacts: [], data: null }),
});

/**
 * A minimal gate stage wired exactly like the workflow's judgment gates:
 * verdict outcome + GateVerdict outputSchema + bounded onInvalid retry.
 */
const INVALID = { pass: true, findings: [{ severity: "high", artifact: "spec", detail: "x" }] };

function gateWorkflow(maxRetries: number) {
	const stage = produces.prompt({
		outcome: verdictOutcome("clarity"),
		outputSchema: GateVerdictStandardSchema,
		onInvalid: "retry",
		maxRetries,
		prompt: verdictPrompt,
	});
	return defineWorkflow({
		name: "retry-probe",
		start: "seed",
		stages: { seed, gate: stage },
		edges: { seed: "gate", gate: "stop" },
	});
}

describe("invalid-verdict bounded retry (T028)", () => {
	it("retries a schema-invalid verdict up to the bound, then halts — never coerces", async () => {
		const repo = scratchRepo();
		let productions = 0;
		let lastPath = "";
		const writeInvalid = () => {
			productions += 1;
			mkdirSync(join(lastPath, ".."), { recursive: true });
			// Deterministically invalid: pass: true WITH findings (invariant 1).
			writeFileSync(lastPath, JSON.stringify({ gate: "clarity", ...INVALID }));
		};
		const host = createMockHost({
			cwd: repo,
			onPrompt: (prompt) => {
				const m = prompt.match(/(\.rpiv\/artifacts\/verdicts\/[^\s"']+)/);
				lastPath = m ? join(repo, m[1]) : join(repo, ".rpiv", "artifacts", "verdicts", "probe", "clarity__1.json");
				writeInvalid();
			},
			// Validation retries re-prompt the same child; the scenario rewrites
			// the same invalid artifact (the bound must still stop the loop).
			onResend: () => writeInvalid(),
		});

		const result = await runWorkflow(host.ctx, { workflow: gateWorkflow(2), input: "probe" });
		expect(result.success).toBe(false);
		// 1 initial dispatch + 2 bounded retries = 3 productions; the run halts
		// rather than accepting the invalid verdict.
		expect(productions).toBe(3);
		// The halt report carries the schema violations verbatim — the invalid
		// verdict was never coerced into a pass.
		expect(result.error ?? "").toMatch(/validation failed after retries/);
		expect(result.error ?? "").toMatch(/invariant 1/);
	});

	it("an onInvalid: halt stage rejects the first invalid verdict immediately", async () => {
		const repo = scratchRepo();
		let dispatches = 0;
		const stage = produces.prompt({
			outcome: verdictOutcome("clarity"),
			outputSchema: GateVerdictStandardSchema,
			onInvalid: "halt",
			prompt: verdictPrompt,
		});
		const wf = defineWorkflow({
			name: "retry-probe-halt",
			start: "seed",
			stages: { seed, gate: stage },
			edges: { seed: "gate", gate: "stop" },
		});
		const host = createMockHost({
			cwd: repo,
			onPrompt: (prompt) => {
				dispatches += 1;
				const m = prompt.match(/(\.rpiv\/artifacts\/verdicts\/[^\s"']+)/);
				const path = m ? join(repo, m[1]) : join(repo, "v.json");
				mkdirSync(join(path, ".."), { recursive: true });
				writeFileSync(path, JSON.stringify({ gate: "clarity", ...INVALID }));
			},
		});
		const result = await runWorkflow(host.ctx, { workflow: wf, input: "probe" });
		expect(result.success).toBe(false);
		expect(dispatches).toBe(1);
	});

	it("a VALID verdict passes validation (no coercion path exists)", async () => {
		const repo = scratchRepo();
		const stage = produces.prompt({
			outcome: verdictOutcome("clarity"),
			outputSchema: GateVerdictStandardSchema,
			onInvalid: "retry",
			maxRetries: 1,
			prompt: verdictPrompt,
		});
		const wf = defineWorkflow({
			name: "retry-probe-valid",
			start: "seed",
			stages: { seed, gate: stage },
			edges: { seed: "gate", gate: "stop" },
		});
		const host = createMockHost({
			cwd: repo,
			onPrompt: (prompt) => {
				const m = prompt.match(/(\.rpiv\/artifacts\/verdicts\/[^\s"']+)/);
				const path = m ? join(repo, m[1]) : join(repo, "v.json");
				mkdirSync(join(path, ".."), { recursive: true });
				writeFileSync(
					path,
					JSON.stringify({ gate: "clarity", pass: true, rationale: "ready", findings: [], attempt: 1 }),
				);
			},
		});
		const result = await runWorkflow(host.ctx, { workflow: wf, input: "probe" });
		expect(result.success).toBe(true);
	});
});
