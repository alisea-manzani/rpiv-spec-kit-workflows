/**
 * 002 T017 — validateWorkflow() contract test for spec-bug, mirroring
 * tests/unit/spec-build.contract.test.ts: zero errors is the merge
 * condition; stage IDs, channels, and edges match
 * contracts/stage-contracts.md's authoritative graph.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { validateWorkflow } from "@juicesharp/rpiv-workflow";
import specBugWorkflow, { SPEC_BUG_WORKFLOW_NAME, SPEC_BUG_WORKFLOW_VERSION } from "../../src/workflows/spec-bug.js";

/** The authoritative stage list (contracts/stage-contracts.md "Graph"). */
const EXPECTED_STAGES = [
	"guard",
	"branch",
	"const-check",
	"constitution",
	"assess",
	"triage",
	"assess-confirm",
	"fix",
	"fix-outcome",
	"test",
	"verify-verdict",
	"verify-confirm",
	"commit",
	"report",
] as const;

describe("spec-bug workflow contract (T017)", () => {
	it("validateWorkflow reports zero issues on the definition", () => {
		// Assert ZERO issues (not just zero errors): the
		// route-reads-unvalidated-data warning class ships silently otherwise
		// (bug rpiv-gives-warnings-about-spec-bug-workflow).
		const issues = validateWorkflow(specBugWorkflow);
		expect(issues).toEqual([]);
	});

	it("declares exactly the contract's 14 stage IDs", () => {
		expect(Object.keys(specBugWorkflow.stages).sort()).toEqual([...EXPECTED_STAGES].sort());
	});

	it("starts at guard and terminates commit/report at stop", () => {
		expect(specBugWorkflow.start).toBe("guard");
		expect(specBugWorkflow.edges.commit).toBe("stop");
		expect(specBugWorkflow.edges.report).toBe("stop");
	});

	it("wires the mechanical spine edges straight through", () => {
		expect(specBugWorkflow.edges.branch).toBe("const-check");
		expect(specBugWorkflow.edges.constitution).toBe("assess");
		expect(specBugWorkflow.edges.assess).toBe("triage");
		expect(specBugWorkflow.edges.fix).toBe("fix-outcome");
		expect(specBugWorkflow.edges.test).toBe("verify-verdict");
	});

	it("verdict-script stages publish their contract schemas", () => {
		const stages = specBugWorkflow.stages as Record<string, { outputSchema?: unknown }>;
		expect(stages.triage?.outputSchema).toBeDefined();
		expect(stages["fix-outcome"]?.outputSchema).toBeDefined();
		expect(stages["verify-verdict"]?.outputSchema).toBeDefined();
		expect(stages.guard?.outputSchema).toBeDefined();
	});

	it("the confirm checkpoints are prompt stages with decision collectors", () => {
		const stages = specBugWorkflow.stages as Record<string, { outcome?: { name?: string } }>;
		expect(stages["assess-confirm"]?.outcome?.name).toBe("assess-confirm");
		expect(stages["verify-confirm"]?.outcome?.name).toBe("verify-confirm");
	});

	it("is registered in the config envelope alongside spec-build (default unchanged)", () => {
		const configPath = fileURLToPath(new URL("../../.rpiv/workflows/config.ts", import.meta.url));
		const source = readFileSync(configPath, "utf-8");
		expect(source).toMatch(/workflows:\s*\[\s*specBuild,\s*specBug/);
		expect(source).toMatch(/default:\s*"spec-build"/);
		expect(specBugWorkflow.name).toBe(SPEC_BUG_WORKFLOW_NAME);
	});

	it("declares a semver version in its description", () => {
		expect(SPEC_BUG_WORKFLOW_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
		expect(specBugWorkflow.description).toContain(SPEC_BUG_WORKFLOW_VERSION);
	});
});
