/**
 * T035 — Unit tests for constitution routing (spec.md Edge Cases;
 * data-model.md §4 validation rules): missing → constitution stage then
 * specify; exists+usable+initialized → specify; template-matching
 * (un-initialized spec-kit init copy) → constitution stage; exists but
 * empty/unreadable → halt with a clear reason distinct from missing.
 *
 * Template-detection cases added by the constitution-checks bug fix:
 * byte-identical copy, whitespace-drifted copy, placeholder-marker fallback
 * (absent or drifted template file), and the `.constitution-template.json`
 * sha256 corroborating marker.
 */
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import type { Output, RunView } from "@juicesharp/rpiv-workflow";
import { checkConstitution } from "../../src/steps/guard.js";
import { constCheckRoute } from "../../src/steps/gates.js";
import { bugConstCheckRoute } from "../../src/steps/bug-routes.js";

const scratchDirs: string[] = [];
function scratchRepo(constitution?: string, template?: string): string {
	const dir = mkdtempSync(join(tmpdir(), "spec-build-const-"));
	scratchDirs.push(dir);
	mkdirSync(join(dir, ".specify", "memory"), { recursive: true });
	if (constitution !== undefined) {
		writeFileSync(join(dir, ".specify", "memory", "constitution.md"), constitution);
	}
	if (template !== undefined) {
		mkdirSync(join(dir, ".specify", "templates"), { recursive: true });
		writeFileSync(join(dir, ".specify", "templates", "constitution-template.md"), template);
	}
	return dir;
}
afterAll(() => {
	for (const d of scratchDirs) rmSync(d, { recursive: true, force: true });
});

/** Minimal spec-kit-shaped template carrying every placeholder marker. */
const TEMPLATE = [
	"# [PROJECT_NAME] Constitution",
	"",
	"## Core Principles",
	"",
	"### [PRINCIPLE_1_NAME]",
	"",
	"[PRINCIPLE_1_DESCRIPTION]",
	"",
	"## Governance",
	"",
	"**Version**: [CONSTITUTION_VERSION]",
	"",
].join("\n");

const RATIFIED = "# Constitution\n\n## Core Principles\n\n### I. Simplicity First\n\nRules.\n";

describe("checkConstitution (data-model §4)", () => {
	it("reports missing as { exists: false, initialized: false }", () => {
		expect(checkConstitution(scratchRepo())).toEqual({ exists: false, usable: false, initialized: false });
	});

	it("reports a readable ratified constitution as usable and initialized", () => {
		expect(checkConstitution(scratchRepo(RATIFIED))).toEqual({
			exists: true,
			usable: true,
			initialized: true,
		});
	});

	it("reports empty and whitespace-only constitutions as exists-but-unusable", () => {
		expect(checkConstitution(scratchRepo(""))).toEqual({ exists: true, usable: false, initialized: false });
		expect(checkConstitution(scratchRepo("   \n\t\n"))).toEqual({ exists: true, usable: false, initialized: false });
	});
});

describe("checkConstitution template detection (bug constitution-checks-…)", () => {
	it("flags a byte-identical template copy as un-initialized (fresh spec-kit init)", () => {
		const repo = scratchRepo(TEMPLATE, TEMPLATE);
		expect(checkConstitution(repo)).toEqual({ exists: true, usable: true, initialized: false });
	});

	it("flags a whitespace-drifted template copy via normalized comparison", () => {
		const drifted = TEMPLATE.replace(/\n/g, "\n\n").replace("### [PRINCIPLE_1_NAME]", "  ###  [PRINCIPLE_1_NAME] ");
		expect(checkConstitution(scratchRepo(drifted, TEMPLATE))).toEqual({
			exists: true,
			usable: true,
			initialized: false,
		});
	});

	it("falls back to placeholder markers when the template file is absent", () => {
		expect(checkConstitution(scratchRepo(TEMPLATE))).toEqual({ exists: true, usable: true, initialized: false });
	});

	it("falls back to placeholder markers when the repo template has drifted", () => {
		expect(checkConstitution(scratchRepo(TEMPLATE, "# Some other upstream template\n"))).toEqual({
			exists: true,
			usable: true,
			initialized: false,
		});
	});

	it("uses the .constitution-template.json sha256 marker when the template copy drifted", () => {
		const repo = scratchRepo(TEMPLATE, "# drifted repo-side template\n");
		const sha256 = createHash("sha256").update(TEMPLATE).digest("hex");
		writeFileSync(
			join(repo, ".specify", "memory", ".constitution-template.json"),
			JSON.stringify({ sha256, source: "core" }),
		);
		expect(checkConstitution(repo)).toEqual({ exists: true, usable: true, initialized: false });
	});

	it("ignores a stale sha256 marker that does not match the content", () => {
		const repo = scratchRepo(RATIFIED, TEMPLATE);
		writeFileSync(
			join(repo, ".specify", "memory", ".constitution-template.json"),
			JSON.stringify({ sha256: "0".repeat(64), source: "core" }),
		);
		expect(checkConstitution(repo)).toEqual({ exists: true, usable: true, initialized: true });
	});

	it("never flags a ratified constitution that shares the template's headings", () => {
		// Same section skeleton as the template, every placeholder replaced.
		const ratified = [
			"# Acme Constitution",
			"",
			"## Core Principles",
			"",
			"### I. Library First",
			"",
			"Every feature starts as a standalone library.",
			"",
			"## Governance",
			"",
			"**Version**: 1.0.0",
			"",
		].join("\n");
		expect(checkConstitution(scratchRepo(ratified, TEMPLATE))).toEqual({
			exists: true,
			usable: true,
			initialized: true,
		});
	});

	it("tolerates a malformed sha256 marker without failing", () => {
		const repo = scratchRepo(RATIFIED, TEMPLATE);
		writeFileSync(join(repo, ".specify", "memory", ".constitution-template.json"), "{ not json");
		expect(checkConstitution(repo).initialized).toBe(true);
	});
});

function stateWithConstCheck(exists: boolean, usable: boolean, initialized?: boolean): RunView {
	const data: { exists: boolean; usable: boolean; initialized?: boolean } = { exists, usable };
	if (initialized !== undefined) data.initialized = initialized;
	const output: Output = {
		kind: "const-check",
		data,
		meta: { stage: "const-check", stageNumber: 2, ts: "2026-12-07T00:00:00.000Z", runId: "r" },
		artifacts: [],
	};
	return { originalInput: "", output: undefined, named: { "const-check": [output] } };
}

describe("const-check routing (T035)", () => {
	it("routes missing constitution to the constitution stage (T038)", () => {
		// US3: a missing constitution no longer halts — the constitution stage
		// creates it before any specification artifact (SC-006 ordering).
		expect(constCheckRoute({ output: undefined, state: stateWithConstCheck(false, false) })).toBe("constitution");
	});

	it("routes exists+usable+initialized straight to specify", () => {
		expect(constCheckRoute({ output: undefined, state: stateWithConstCheck(true, true, true) })).toBe("specify");
	});

	it("routes a template-matching constitution to the constitution stage", () => {
		expect(constCheckRoute({ output: undefined, state: stateWithConstCheck(true, true, false) })).toBe("constitution");
	});

	it("treats a legacy payload without `initialized` as initialized (additive schema)", () => {
		expect(constCheckRoute({ output: undefined, state: stateWithConstCheck(true, true) })).toBe("specify");
	});

	it("halts on exists-but-empty with a reason distinct from missing", () => {
		const state = stateWithConstCheck(true, false);
		expect(constCheckRoute({ output: undefined, state })).toBe("stop");
	});

	it("missing and empty route to structurally different outcomes", () => {
		// missing → constitution stage; empty → halt (distinct reasons, T039).
		expect(constCheckRoute({ output: undefined, state: stateWithConstCheck(false, false) })).not.toBe(
			constCheckRoute({ output: undefined, state: stateWithConstCheck(true, false) }),
		);
	});
});

describe("bugConstCheckRoute (data-model §8)", () => {
	it("routes usable+initialized to assess and missing to bootstrap", () => {
		const route = bugConstCheckRoute("assess", "constitution");
		expect(route({ output: undefined, state: stateWithConstCheck(true, true, true) })).toBe("assess");
		expect(route({ output: undefined, state: stateWithConstCheck(false, false) })).toBe("constitution");
	});

	it("routes a template-matching constitution to the bootstrap stage", () => {
		const route = bugConstCheckRoute("assess", "constitution");
		expect(route({ output: undefined, state: stateWithConstCheck(true, true, false) })).toBe("constitution");
	});

	it("treats a legacy payload without `initialized` as initialized", () => {
		const route = bugConstCheckRoute("assess", "constitution");
		expect(route({ output: undefined, state: stateWithConstCheck(true, true) })).toBe("assess");
	});

	it("still halts on exists-but-empty, distinct from the bootstrap route", () => {
		const route = bugConstCheckRoute("assess", "constitution");
		const halted = route({ output: undefined, state: stateWithConstCheck(true, false) });
		const bootstrapped = route({ output: undefined, state: stateWithConstCheck(true, true, false) });
		expect(halted).toBe("stop");
		expect(bootstrapped).not.toBe(halted);
	});
});
