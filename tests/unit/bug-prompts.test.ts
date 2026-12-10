/**
 * 002 T009 — prompt-builder tests: dispatch obligations from
 * contracts/stage-contracts.md "Dispatch obligations" + the vanilla-state
 * guard for the bug skill files (constitution Principle VII).
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
	assessPrompt,
	bugCommitPrompt,
	bugConfirmCheckpointPrompt,
	bugConstitutionPrompt,
	fixPrompt,
	testPrompt,
} from "../../src/steps/bug-prompts.js";

describe("assessPrompt (T009)", () => {
	const p = assessPrompt({
		report: "the export returns reversed rows",
		bugSlug: "alpha",
		bugDirectory: ".specify/bugs/alpha/",
		mode: "unattended",
	});
	it("names the resolvable skill path and makes loading mandatory", () => {
		expect(p).toContain(".pi/prompts/speckit.bug.assess.md");
		expect(p).toContain("READ THAT FILE FIRST");
	});
	it("appends the assess addendum: slug resolution, automated mode, verbatim report", () => {
		expect(p).toContain("--slug alpha");
		expect(p).toMatch(/must not/i);
		expect(p.toLowerCase()).toContain("unattended");
		expect(p).toContain("the export returns reversed rows");
		// T039: the checkpoint lifecycle owns checkpoint commits — the dispatch
		// prompt must NOT carry a CHECKPOINT-CMD block (double-commit, live F2).
		expect(p).not.toContain("CHECKPOINT-CMD:");
	});
	it("carries the reconciliation-note slot", () => {
		const withNote = assessPrompt({
			report: "the export returns reversed rows",
			bugSlug: "alpha",
			bugDirectory: ".specify/bugs/alpha/",
			mode: "confirm",
			note: "CRASH-RECONCILIATION: inspect the working tree",
		});
		expect(withNote).toContain("CRASH-RECONCILIATION: inspect the working tree");
	});
});

describe("fixPrompt (T009)", () => {
	const p = fixPrompt({
		bugSlug: "alpha",
		assessmentPath: ".specify/bugs/alpha/assessment.md",
		fixPath: ".specify/bugs/alpha/fix.md",
		findings: [{ message: "assessment severity: high", severity: "high", source: "assessment.md Severity" }],
	});
	it("names the skill path and the assessment path", () => {
		expect(p).toContain(".pi/prompts/speckit.bug.fix.md");
		expect(p).toContain(".specify/bugs/alpha/assessment.md");
	});
	it("states the only-source-modifying-stage rule and the deviation obligation", () => {
		expect(p).toMatch(/source-modifying stage/i);
		expect(p).toContain("Deviations");
	});
	it("rides the triage findings and defers checkpointing to the lifecycle (T039)", () => {
		const withFindings = fixPrompt({
			bugSlug: "alpha",
			assessmentPath: ".specify/bugs/alpha/assessment.md",
			fixPath: ".specify/bugs/alpha/fix.md",
			findings: [{ message: "assessment severity: high", severity: "high", source: "assessment.md Severity" }],
		});
		expect(withFindings).toContain("assessment severity: high");
		// T039: the config lifecycle (src/steps/bug-checkpoints.ts) is the single
		// checkpoint mechanism — no in-prompt CHECKPOINT-CMD (double-commit, F2).
		expect(withFindings).not.toContain("CHECKPOINT-CMD:");
		expect(withFindings).toContain("checkpoint lifecycle");
		expect(withFindings).toContain(".specify/bugs/alpha/fix.md");
	});
});

describe("testPrompt (T009)", () => {
	const p = testPrompt({
		bugSlug: "alpha",
		assessmentPath: ".specify/bugs/alpha/assessment.md",
		fixPath: ".specify/bugs/alpha/fix.md",
		testPath: ".specify/bugs/alpha/test.md",
	});
	it("names the skill path, assessment + fix paths", () => {
		expect(p).toContain(".pi/prompts/speckit.bug.test.md");
		expect(p).toContain(".specify/bugs/alpha/assessment.md");
		expect(p).toContain(".specify/bugs/alpha/fix.md");
	});
	it("forbids any source modification (FR-005)", () => {
		expect(p).toMatch(/no source modification|MUST NOT modify source|never modify source/i);
	});
	it("restates the honest not-run/skipped rule and defers checkpointing to the lifecycle (T039)", () => {
		expect(p).toContain("not-run");
		expect(p).toContain("skipped");
		expect(p).not.toContain("CHECKPOINT-CMD:");
		expect(p).toContain(".specify/bugs/alpha/test.md");
	});
});

describe("bug-variant constitution/confirm/commit prompts (T009)", () => {
	it("constitution prompt names the skill path and never checkpoints the bootstrap", () => {
		const p = bugConstitutionPrompt({ description: "bug report text", note: "CRASH-RECONCILIATION note" });
		expect(p).toContain(".pi/prompts/speckit.constitution.md");
		expect(p).toContain("CRASH-RECONCILIATION note");
		// The not-a-bug path's zero-commit invariant: the bootstrap dispatch
		// must NOT instruct a checkpoint commit.
		expect(p).not.toContain("CHECKPOINT-CMD:");
	});
	it("confirm prompt records the decision at the checkpoint path with a reconciliation note", () => {
		const p = bugConfirmCheckpointPrompt({
			checkpoint: "assess-confirm",
			decisionPath: ".rpiv/artifacts/checkpoints/run-x/assess-confirm.json",
			summary: "diagnosis: reversed sort key",
			note: undefined,
		});
		expect(p).toContain("assess-confirm");
		expect(p).toContain(".rpiv/artifacts/checkpoints/run-x/assess-confirm.json");
		expect(p).toContain("diagnosis: reversed sort key");
		expect(p).toContain("go-ahead");
	});
	it("commit prompt carries the squash instructions and the reconciliation note", () => {
		const p = bugCommitPrompt({
			branch: "bug/alpha",
			bugSlug: "alpha",
			bugDirectory: ".specify/bugs/alpha/",
			note: "CRASH-RECONCILIATION note",
		});
		expect(p).toContain("bug/alpha");
		expect(p).toMatch(/squash/i);
		expect(p).toContain("CRASH-RECONCILIATION note");
		expect(p).not.toContain("CHECKPOINT-CMD:");
	});
});

describe("vanilla-state guard (T009; constitution VII)", () => {
	const PIPELINE_MARKERS = [
		"PIPELINE ADDENDUM",
		".rpiv",
		"spec-bug",
		"bugSlug",
		"CHECKPOINT-CMD",
		"GateVerdict",
	] as const;
	it("the dispatched bug skill files stay vanilla", () => {
		for (const skill of [
			"speckit.bug.assess.md",
			"speckit.bug.fix.md",
			"speckit.bug.test.md",
			"speckit.constitution.md",
		]) {
			const body = readFileSync(join(".pi/prompts", skill), "utf-8");
			for (const marker of PIPELINE_MARKERS) {
				expect(body, `${skill} must not contain pipeline marker ${marker}`).not.toContain(marker);
			}
		}
	});
	it("no speckit skill file grew a pipeline marker", () => {
		const skills = readdirSync(".pi/prompts").filter((f) => f.startsWith("speckit.") && f.endsWith(".md"));
		for (const skill of skills) {
			const body = readFileSync(join(".pi/prompts", skill), "utf-8");
			for (const marker of ["PIPELINE ADDENDUM", "CHECKPOINT-CMD"]) {
				expect(body, `${skill} must not contain pipeline marker ${marker}`).not.toContain(marker);
			}
		}
	});
});
