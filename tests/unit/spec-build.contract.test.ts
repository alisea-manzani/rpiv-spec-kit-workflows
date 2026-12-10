/**
 * T013 — validateWorkflow() contract test (research R9 CI gate;
 * constitution quality gates). Zero errors is the merge condition for the
 * workflow definition at every stage of growth — this test grows with the
 * graph (skeleton T012 → full wiring T026).
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { validateWorkflow } from "@juicesharp/rpiv-workflow";
import {
	specBuildWorkflow,
	SPEC_BUILD_WORKFLOW_VERSION,
	PINNED_SPECKIT_INTEGRATION,
} from "../../src/workflows/spec-build.js";

describe("spec-build workflow contract (T013)", () => {
	it("validateWorkflow reports zero errors on the definition", () => {
		const issues = validateWorkflow(specBuildWorkflow);
		const errors = issues.filter((i) => i.severity === "error");
		expect(errors).toEqual([]);
	});

	it("is registered in the .rpiv/workflows/config.ts envelope (T012; T006-002)", () => {
		// Vite does not transform modules under dot-directories, so the
		// registration is verified as wiring: the project config ships in the
		// runner's envelope form ({ workflows, default }) carrying the
		// spec-build workflow (rpiv-workflow docs: "Config files").
		const configPath = fileURLToPath(new URL("../../.rpiv/workflows/config.ts", import.meta.url));
		const source = readFileSync(configPath, "utf-8");
		expect(source).toMatch(/workflows:\s*\[\s*specBuild/);
		expect(source).toMatch(/default:\s*"spec-build"/);
		expect(source).toMatch(/from\s+"\.\.\/\.\.\/src\/workflows\/spec-build(\.js)?"/);
		expect(specBuildWorkflow.name).toBe("spec-build");
	});

	it("declares a semver version and pins the spec-kit integration (T049)", () => {
		expect(SPEC_BUILD_WORKFLOW_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
		expect(PINNED_SPECKIT_INTEGRATION).toBe(">=1.4.8");
		expect(specBuildWorkflow.description).toContain(SPEC_BUILD_WORKFLOW_VERSION);
	});

	it("every fixed-path artifact stage declares an explicit outputSchema (workflow-plan-stage-failure)", () => {
		// The runtime resolves a stage's output schema as: own outputSchema, else
		// the skill-contract registry keyed by the stage's record name. A record
		// key that collides with a registered skill (e.g. rpiv-pi's `plan`, whose
		// contract requires `phases`/`phase_count` frontmatter) would validate
		// spec-kit artifacts against an unrelated contract — the exact failure
		// that killed run 2026-12-07_10-17-30-d3dc at the plan stage. Every stage
		// wired to a fixed-path outcome must therefore pin its own schema.
		const stages = Object.entries(specBuildWorkflow.stages) as Array<
			[string, { outcome?: { fixedPath?: boolean }; outputSchema?: unknown }]
		>;
		const fixedPath = stages.filter(([, def]) => def.outcome?.fixedPath === true);
		// Detection sanity: the marker set must match the wired fixed-path stages.
		expect(fixedPath.map(([name]) => name).sort()).toEqual([
			"all-fix",
			"clarify",
			"constitution",
			"plan",
			"plan-fix",
			"specify",
			"tasks",
		]);
		for (const [name, def] of fixedPath) {
			expect(def.outputSchema, `stage "${name}" must declare an explicit outputSchema`).toBeDefined();
		}
	});
});
