/**
 * workflow-plan-stage-failure — the spec-build `plan` stage's record key
 * collides with rpiv-pi's registered `plan` skill contract (required
 * `phases`/`phase_count` frontmatter). This test installs a stand-in contract
 * with the SAME shape into the global skill-contract registry and pins both
 * halves of the fix:
 *
 *   1. A prompt stage wired like `plan` but WITHOUT an explicit outputSchema
 *      dies under validation — the collision is real, not theoretical.
 *   2. The REAL `plan` stage definition survives the same collision, because
 *      its explicit `FixedPathOutcomeStandardSchema` occupies the schema slot
 *      ahead of the registry fallback.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { defineWorkflow, produces, runWorkflow } from "@juicesharp/rpiv-workflow";
import { registerSkillContracts, type SkillContract } from "@juicesharp/rpiv-workflow/registration";
import { planOutcome } from "../../src/steps/artifacts.js";
import specBuildWorkflow from "../../src/workflows/spec-build.js";
import { createMockHost } from "./helpers/mock-host.js";

const OWNER = "test-plan-collision";

/**
 * Mirrors @juicesharp/rpiv-pi skills/plan/SKILL.md `contract.produces.data`:
 * an object requiring `phases` + `phase_count`. Registered under an owner so
 * the afterAll cleanup prunes exactly this test's entry.
 */
const PLAN_SKILL_CONTRACT: SkillContract = {
	source: "declared",
	produces: {
		kind: "produces" as const,
		meta: { artifactKind: "plan" },
		data: {
			type: "object",
			required: ["phases", "phase_count"],
			properties: {
				phase_count: { type: "integer", minimum: 1, maximum: 32 },
				phases: { type: "array", minItems: 1, maxItems: 32 },
			},
		},
	},
};

const scratchDirs: string[] = [];
function scratchRepo(): string {
	const dir = mkdtempSync(join(tmpdir(), "spec-build-collision-"));
	scratchDirs.push(dir);
	mkdirSync(join(dir, "specs", "001-x"), { recursive: true });
	writeFileSync(join(dir, "specs", "001-x", "spec.md"), "# Spec\n");
	return dir;
}
afterAll(() => {
	registerSkillContracts([], OWNER); // owner-scoped prune
	for (const d of scratchDirs) rmSync(d, { recursive: true, force: true });
});

/** Minimal guard seed so the plan stage resolves its feature directory. */
const guardSeed = produces.script({
	run: () => ({ kind: "seed", artifacts: [], data: { featureDirectory: "specs/001-x" } }),
});

/** A spec-kit-format plan.md: no frontmatter, no `phases`/`phase_count`. */
const SPECKIT_PLAN_MD =
	"# Implementation Plan: X\n\n**Branch**: `001-x` | **Date**: 2026-12-07\n\n## Summary\n\nBuild it.\n";

/** Mock "agent": materialise the spec-kit plan.md wherever the prompt points. */
function planMaterialiser(cwd: string) {
	return (prompt: string) => {
		const m = prompt.match(/(specs\/[A-Za-z0-9._-]+\/plan\.md)/);
		if (m) writeFileSync(join(cwd, m[1]), SPECKIT_PLAN_MD);
	};
}

describe("plan-stage skill-contract collision (workflow-plan-stage-failure)", () => {
	it("a schema-less prompt stage under the `plan` record key dies on the collision", async () => {
		registerSkillContracts([["plan", PLAN_SKILL_CONTRACT]], OWNER);
		const repo = scratchRepo();
		const stage = produces.prompt({
			outcome: planOutcome,
			onInvalid: "retry",
			maxRetries: 1,
			prompt: () => "Run the spec-kit stage prompt `speckit.plan`. Write the plan to specs/001-x/plan.md.",
		});
		const wf = defineWorkflow({
			name: "plan-collision-probe",
			start: "guard",
			stages: { guard: guardSeed, plan: stage },
			edges: { guard: "plan", plan: "stop" },
		});
		const host = createMockHost({
			cwd: repo,
			onPrompt: planMaterialiser(repo),
			// The retry re-materialises the SAME spec-kit artifact — the collision
			// is deterministic, exactly as in run 2026-12-07_10-17-30-d3dc.
			onResend: planMaterialiser(repo),
		});

		const result = await runWorkflow(host.ctx, { workflow: wf, input: "probe" });
		expect(result.success).toBe(false);
		expect(result.error ?? "").toMatch(/phases/);
		expect(result.error ?? "").toMatch(/phase_count/);
	});

	it("the REAL plan stage definition survives the same registered collision", async () => {
		registerSkillContracts([["plan", PLAN_SKILL_CONTRACT]], OWNER);
		const repo = scratchRepo();
		const wf = defineWorkflow({
			name: "plan-collision-real-stage",
			start: "guard",
			stages: { guard: guardSeed, plan: specBuildWorkflow.stages.plan },
			edges: { guard: "plan", plan: "stop" },
		});
		const host = createMockHost({ cwd: repo, onPrompt: planMaterialiser(repo) });

		const result = await runWorkflow(host.ctx, { workflow: wf, input: "probe" });
		expect(result.success).toBe(true);
		expect(result.error ?? "").toBe("");
	});
});
