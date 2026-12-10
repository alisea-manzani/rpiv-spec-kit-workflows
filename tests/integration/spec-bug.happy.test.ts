/**
 * 002 T018 — happy-path integration test (quickstart.md Scenario 1; US1,
 * SC-001): guard → branch → const-check → assess → triage(bug) → fix →
 * test → verify(verified) → commit; checkpoint commits after assess/fix/test;
 * exactly one squashed structured commit on `bug/<slug>`; no interactive
 * exchanges (unattended mode never pauses).
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { runWorkflow, type LifecycleListeners } from "@juicesharp/rpiv-workflow";
import specBugWorkflow from "../../src/workflows/spec-bug.js";
import { specBugCheckpointListeners } from "../../src/steps/bug-checkpoints.js";
import { createMockHost } from "./helpers/mock-host.js";

const scratchDirs: string[] = [];
function git(cwd: string, args: string[]): string {
	return execFileSync("git", args, { cwd, encoding: "utf-8" }).trim();
}
function scratchRepo(): string {
	const dir = mkdtempSync(join(tmpdir(), "spec-bug-happy-"));
	scratchDirs.push(dir);
	git(dir, ["init", "-b", "main"]);
	git(dir, ["config", "user.email", "test@localhost"]);
	git(dir, ["config", "user.name", "Test"]);
	writeFileSync(join(dir, "README.md"), "# scratch\n");
	mkdirSync(join(dir, "src"), { recursive: true });
	writeFileSync(join(dir, "src", "export.ts"), "export const exportRows = (rows: string[]) => rows;\n");
	mkdirSync(join(dir, ".specify", "memory"), { recursive: true });
	writeFileSync(join(dir, ".specify", "memory", "constitution.md"), "# Constitution\n\nRatified.\n");
	git(dir, ["add", "."]);
	git(dir, ["commit", "-m", "init"]);
	return dir;
}
afterAll(() => {
	for (const d of scratchDirs) rmSync(d, { recursive: true, force: true });
});

const SLUG_RE = /--slug ([a-z0-9-]+)/;
const ASSESSMENT = `# Bug Assessment: export order

- **Slug**: alpha
- **Created**: 2026-12-07
- **Source**: pasted text
- **Verdict**: valid
- **Severity**: high

## Report (verbatim or summarized)

rows come back reversed

## Symptom

The export returns rows reversed; expected insertion order.
`;
const FIX = `# Bug Fix: export order

- **Slug**: alpha
- **Fixed**: 2026-12-07
- **Assessment**: ./assessment.md
- **Status**: applied

## Summary

Reversed the export mapping.

## Changes

| File | Change | Notes |
| ---- | ------ | ----- |
| \`src/export.ts\` | modified | mapping flipped |

## Deviations from Assessment

(empty)
`;
const TEST = `# Bug Verification: export order

- **Slug**: alpha
- **Result**: verified

## Summary

Reproduction now yields insertion order.

## Checks Performed

| Check | Command / Action | Result | Notes |
| ----- | ---------------- | ------ | ----- |
| Reproduction (post-fix) | \`npm run repro\` | pass | ordered |
| New / updated tests | \`npm test\` | pass | green |
| Lint / type-check | \`npm run lint\` | pass | clean |
`;

function scenario(cwd: string, baseSha: string) {
	return (prompt: string) => {
		const write = (abs: string, content: string) => {
			mkdirSync(dirname(abs), { recursive: true });
			writeFileSync(abs, content);
		};
		const slug = prompt.match(SLUG_RE)?.[1] ?? "alpha";
		const bugDir = join(cwd, ".specify", "bugs", slug);
		if (prompt.includes("speckit.bug.assess")) {
			write(join(bugDir, "assessment.md"), ASSESSMENT);
			return;
		}
		if (prompt.includes("speckit.bug.fix")) {
			write(join(cwd, "src", "export.ts"), "export const exportRows = (rows: string[]) => [...rows].reverse();\n");
			write(join(bugDir, "fix.md"), FIX);
			return;
		}
		if (prompt.includes("speckit.bug.test")) {
			write(join(bugDir, "test.md"), TEST);
			return;
		}
		if (prompt.includes("/skill:commit")) {
			// Simulate the squash: soft-reset to the trigger-time HEAD, then one
			// structured commit (what the rpiv commit skill does for real).
			git(cwd, ["reset", "--soft", baseSha]);
			git(cwd, ["add", "-A"]);
			git(cwd, ["commit", "-m", "fix(export): restore insertion order in exported rows"]);
		}
	};
}

describe("spec-bug happy path (T018, quickstart Scenario 1)", () => {
	it("drives one trigger to a verified squashed commit on bug/<slug>", async () => {
		const repo = scratchRepo();
		const baseSha = git(repo, ["rev-parse", "HEAD"]);
		const host = createMockHost({ cwd: repo, onPrompt: scenario(repo, baseSha) });
		const stages: string[] = [];
		const lifecycle: LifecycleListeners = { onStageStart: (s) => void stages.push(s.name) };
		const result = await runWorkflow(host.ctx, {
			workflow: specBugWorkflow,
			input: "the export endpoint returns rows in reverse order since the pagination patch --slug alpha",
			lifecycle,
		});
		expect(result.success).toBe(true);

		// The full spine ran, unattended — no confirm checkpoint ever paused.
		for (const stage of [
			"guard",
			"branch",
			"const-check",
			"assess",
			"triage",
			"fix",
			"fix-outcome",
			"test",
			"verify-verdict",
			"commit",
		]) {
			expect(stages, `stage ${stage}`).toContain(stage);
		}
		expect(stages.some((s) => s.endsWith("-confirm"))).toBe(false);
		expect(stages.indexOf("assess")).toBeLessThan(stages.indexOf("fix"));
		expect(stages.indexOf("fix")).toBeLessThan(stages.indexOf("test"));

		// The run happened on bug/alpha and landed exactly ONE commit past the
		// trigger-time HEAD (the checkpoints were squashed).
		expect(git(repo, ["branch", "--show-current"])).toBe("bug/alpha");
		const history = git(repo, ["log", "--oneline", `${baseSha}..HEAD`])
			.split("\n")
			.filter(Boolean);
		expect(history.length).toBe(1);
		expect(history[0]).toMatch(/fix\(export\)/);

		// The verdict artifacts are the machine-readable routing record.
		const verdictDir = join(repo, ".rpiv", "artifacts", "verdicts", result.runId!);
		const triage = JSON.parse(readFileSync(join(verdictDir, "triage.json"), "utf-8")) as { outcome: string };
		expect(triage.outcome).toBe("bug");
		const fixOutcome = JSON.parse(readFileSync(join(verdictDir, "fix-outcome.json"), "utf-8")) as { outcome: string };
		expect(fixOutcome.outcome).toBe("applied");
		const verify = JSON.parse(readFileSync(join(verdictDir, "verify-verdict.json"), "utf-8")) as { outcome: string };
		expect(verify.outcome).toBe("verified");
	}, 60_000);

	it("checkpoint commits named the stage and slug during the run", async () => {
		// Re-run with the squash disabled to observe the intermediate checkpoints.
		const repo = scratchRepo();
		const host = createMockHost({
			cwd: repo,
			onPrompt: (prompt) => {
				const slug = prompt.match(SLUG_RE)?.[1] ?? "alpha";
				const bugDir = join(repo, ".specify", "bugs", slug);
				const write = (abs: string, content: string) => {
					mkdirSync(dirname(abs), { recursive: true });
					writeFileSync(abs, content);
				};
				if (prompt.includes("speckit.bug.assess")) write(join(bugDir, "assessment.md"), ASSESSMENT);
				else if (prompt.includes("speckit.bug.fix")) {
					write(join(repo, "src", "export.ts"), "// fixed\n");
					write(join(bugDir, "fix.md"), FIX);
				} else if (prompt.includes("speckit.bug.test")) write(join(bugDir, "test.md"), TEST);
			},
		});
		const result = await runWorkflow(host.ctx, {
			workflow: specBugWorkflow,
			input: "the export endpoint returns rows in reverse order since the pagination patch --slug alpha",
			// The same listeners the project config registers (src module by design).
			lifecycle: specBugCheckpointListeners,
		});
		expect(result.success).toBe(true);
		const log = git(repo, ["log", "--oneline"]);
		expect(log).toContain("chore(spec-bug): checkpoint assess — bug alpha");
		expect(log).toContain("chore(spec-bug): checkpoint fix — bug alpha");
		expect(log).toContain("chore(spec-bug): checkpoint test — bug alpha");
	}, 60_000);
});
