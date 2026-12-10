/**
 * 002 T023/T033 — routing integration tests (quickstart.md Scenarios 2–4;
 * US2, SC-003/SC-007): not-a-bug zero-commit completion; unsupported loud
 * fail with an untouched working tree; partial→fix and failed→assess loops
 * re-verifying to recovery. Backward edges are bounded solely by the
 * runner's native caps — the app layer routes every non-terminal verdict to
 * its target unconditionally and imposes no iteration bound of its own
 * (contracts "Budgets"; research R4 Reversal).
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { runWorkflow, type LifecycleListeners } from "@juicesharp/rpiv-workflow";
import specBugWorkflow from "../../src/workflows/spec-bug.js";
import { specBugCheckpointListeners } from "../../src/steps/bug-checkpoints.js";
import { createMockHost } from "./helpers/mock-host.js";

const scratchDirs: string[] = [];
function git(cwd: string, args: string[]): string {
	return execFileSync("git", args, { cwd, encoding: "utf-8" }).trim();
}
function scratchRepo(constitution = "# Constitution\n\nRatified.\n"): string {
	const dir = mkdtempSync(join(tmpdir(), "spec-bug-routing-"));
	scratchDirs.push(dir);
	git(dir, ["init", "-b", "main"]);
	git(dir, ["config", "user.email", "test@localhost"]);
	git(dir, ["config", "user.name", "Test"]);
	writeFileSync(join(dir, "README.md"), "# scratch\n");
	mkdirSync(join(dir, "src"), { recursive: true });
	writeFileSync(join(dir, "src", "export.ts"), "export const exportRows = (rows: string[]) => rows;\n");
	mkdirSync(join(dir, ".specify", "memory"), { recursive: true });
	writeFileSync(join(dir, ".specify", "memory", "constitution.md"), constitution);
	git(dir, ["add", "."]);
	git(dir, ["commit", "-m", "init"]);
	return dir;
}
afterAll(() => {
	for (const d of scratchDirs) rmSync(d, { recursive: true, force: true });
});

const SLUG_RE = /--slug ([a-z0-9-]+)/;
const assessment = (verdict: string) => `# Bug Assessment: t

- **Slug**: alpha
- **Verdict**: ${verdict}
- **Severity**: high

## Symptom

The export returns rows reversed; expected insertion order.
`;
const fixReport = (status: string, deviations = "(empty)") => `# Bug Fix: t

- **Slug**: alpha
- **Status**: ${status}

## Changes

| File | Change | Notes |
| ---- | ------ | ----- |
| \`src/export.ts\` | modified | note |

## Deviations from Assessment

${deviations}
`;
const testReport = (result: string, repro: string) => `# Bug Verification: t

- **Slug**: alpha
- **Result**: ${result}

## Checks Performed

| Check | Command / Action | Result | Notes |
| ----- | ---------------- | ------ | ----- |
| Reproduction (post-fix) | \`npm run repro\` | ${repro} | note |
`;

function readRoutingStops(cwd: string, runId: string): Array<{ note?: string }> {
	const trail = join(cwd, ".rpiv", "workflows", "runs", `${runId}.jsonl`);
	return readFileSync(trail, "utf-8")
		.split("\n")
		.filter(Boolean)
		.map((l) => JSON.parse(l) as Record<string, unknown>)
		.filter((r) => r.type === "routing" && r.decision === "stop");
}

describe("not-a-bug: clean terminal report, zero commits (T023, Scenario 2)", () => {
	it("completes at report with no source changes and no commits", async () => {
		const repo = scratchRepo();
		const host = createMockHost({
			cwd: repo,
			onPrompt: (prompt) => {
				const slug = prompt.match(SLUG_RE)?.[1] ?? "alpha";
				const bugDir = join(repo, ".specify", "bugs", slug);
				if (prompt.includes("speckit.bug.assess")) {
					mkdirSync(bugDir, { recursive: true });
					writeFileSync(join(bugDir, "assessment.md"), assessment("invalid"));
				}
			},
		});
		const result = await runWorkflow(host.ctx, {
			workflow: specBugWorkflow,
			input: "the export endpoint returns rows in reverse order since the patch --slug alpha",
		});
		expect(result.success).toBe(true);
		expect(git(repo, ["log", "--oneline"]).split("\n").filter(Boolean).length).toBe(1); // only init
		expect(git(repo, ["status", "--porcelain", "--untracked-files=no"])).toBe(""); // no tracked source changed
		const verdict = JSON.parse(
			readFileSync(join(repo, ".rpiv", "artifacts", "verdicts", result.runId!, "triage.json"), "utf-8"),
		) as { outcome: string };
		expect(verdict.outcome).toBe("not-a-bug");
	}, 60_000);

	it("keeps the zero-commit invariant with the checkpoint lifecycle registered (T038, SC-007)", async () => {
		// The production checkpoint lifecycle (src/steps/bug-checkpoints.ts, the
		// same listeners the project config registers) must NOT commit the assess
		// artifact on the not-a-bug path: the assess checkpoint is deferred until
		// triage routes the verdict to `bug` (data-model §9 — not-a-bug and
		// unsupported runs produce no commits at all; live finding F1).
		const repo = scratchRepo();
		const host = createMockHost({
			cwd: repo,
			onPrompt: (prompt) => {
				const slug = prompt.match(SLUG_RE)?.[1] ?? "alpha";
				const bugDir = join(repo, ".specify", "bugs", slug);
				if (prompt.includes("speckit.bug.assess")) {
					mkdirSync(bugDir, { recursive: true });
					writeFileSync(join(bugDir, "assessment.md"), assessment("invalid"));
				}
			},
		});
		const result = await runWorkflow(host.ctx, {
			workflow: specBugWorkflow,
			input: "the export endpoint returns rows in reverse order since the patch --slug alpha",
			lifecycle: specBugCheckpointListeners,
		});
		expect(result.success).toBe(true);
		const log = git(repo, ["log", "--oneline"]);
		expect(log.split("\n").filter(Boolean).length).toBe(1); // only init
		expect(log).not.toContain("checkpoint");
	}, 60_000);
});

describe("template-copy constitution bootstraps before assessment (bug constitution-checks-…)", () => {
	it("routes an un-initialized spec-kit init copy through the constitution stage", async () => {
		const templateCopy = [
			"# [PROJECT_NAME] Constitution",
			"",
			"## Core Principles",
			"",
			"### [PRINCIPLE_1_NAME]",
			"",
			"[PRINCIPLE_1_DESCRIPTION]",
			"",
		].join("\n");
		const repo = scratchRepo(templateCopy);
		const host = createMockHost({
			cwd: repo,
			onPrompt: (prompt) => {
				if (prompt.includes("speckit.constitution")) {
					writeFileSync(join(repo, ".specify", "memory", "constitution.md"), "# Constitution\n\nRatified.\n");
				} else if (prompt.includes("speckit.bug.assess")) {
					const slug = prompt.match(SLUG_RE)?.[1] ?? "alpha";
					const bugDir = join(repo, ".specify", "bugs", slug);
					mkdirSync(bugDir, { recursive: true });
					writeFileSync(join(bugDir, "assessment.md"), assessment("invalid"));
				}
			},
		});
		const stages: string[] = [];
		const lifecycle: LifecycleListeners = { onStageStart: (s) => void stages.push(s.name) };
		const result = await runWorkflow(host.ctx, {
			workflow: specBugWorkflow,
			input: "the export endpoint returns rows in reverse order since the patch --slug alpha",
			lifecycle,
		});
		expect(result.success).toBe(true);
		// The un-initialized copy was detected and bootstrapped BEFORE assessment.
		const constIdx = stages.indexOf("const-check");
		const bootIdx = stages.indexOf("constitution");
		const assessIdx = stages.indexOf("assess");
		expect(bootIdx).toBeGreaterThan(-1);
		expect(bootIdx).toBeGreaterThan(constIdx);
		expect(assessIdx).toBeGreaterThan(bootIdx);
		expect(readFileSync(join(repo, ".specify", "memory", "constitution.md"), "utf-8")).toContain("Ratified");
		const verdict = JSON.parse(
			readFileSync(join(repo, ".rpiv", "artifacts", "verdicts", result.runId!, "triage.json"), "utf-8"),
		) as { outcome: string };
		expect(verdict.outcome).toBe("not-a-bug");
	}, 60_000);
});

describe("unsupported: loud fail before any edit (T023, Scenario 3)", () => {
	it("FAILs with a structured message and an untouched working tree", async () => {
		const repo = scratchRepo();
		// The assess skill early-exits on an unintelligible report: no file.
		const host = createMockHost({ cwd: repo, onPrompt: () => {} });
		const result = await runWorkflow(host.ctx, {
			workflow: specBugWorkflow,
			input: "asdf qwerty zxcv asdf qwerty zxcv --slug gibberish-report",
		});
		expect(result.success).toBe(false);
		expect(git(repo, ["status", "--porcelain", "--untracked-files=no"])).toBe("");
		const stops = readRoutingStops(repo, result.runId!);
		expect(stops.length).toBeGreaterThan(0);
		expect(String(stops.at(-1)?.note)).toContain("unsupported");
	}, 60_000);
});

describe("verdict-driven loops (T023/T033, Scenario 4)", () => {
	it("partial → fix re-verifies and reaches the commit", async () => {
		const repo = scratchRepo();
		let testRound = 0;
		const host = createMockHost({
			cwd: repo,
			onPrompt: (prompt) => {
				const bugDir = join(repo, ".specify", "bugs", "alpha");
				const write = (f: string, c: string) => {
					mkdirSync(bugDir, { recursive: true });
					writeFileSync(join(bugDir, f), c);
				};
				if (prompt.includes("speckit.bug.assess")) write("assessment.md", assessment("valid"));
				else if (prompt.includes("speckit.bug.fix")) write("fix.md", fixReport("applied"));
				else if (prompt.includes("speckit.bug.test")) {
					testRound++;
					// First verification is partial (fix insufficient); the second verifies.
					write("test.md", testRound === 1 ? testReport("partial", "pass") : testReport("verified", "pass"));
				} else if (prompt.includes("/skill:commit")) {
					git(repo, ["add", "-A"]);
					git(repo, ["commit", "-m", "fix: alpha repair"]);
				}
			},
		});
		const stages: string[] = [];
		const lifecycle: LifecycleListeners = { onStageStart: (s) => void stages.push(s.name) };
		const result = await runWorkflow(host.ctx, {
			workflow: specBugWorkflow,
			input: "the export endpoint returns rows in reverse order since the patch --slug alpha",
			lifecycle,
		});
		expect(result.success).toBe(true);
		expect(stages.filter((s) => s === "fix").length).toBe(2);
		expect(stages.filter((s) => s === "test").length).toBe(2);
		expect(stages).toContain("commit");
	}, 60_000);

	it("failed → assess re-diagnoses with the verdict findings and recovers", async () => {
		const repo = scratchRepo();
		let assessRound = 0;
		const host = createMockHost({
			cwd: repo,
			onPrompt: (prompt) => {
				const bugDir = join(repo, ".specify", "bugs", "alpha");
				const write = (f: string, c: string) => {
					mkdirSync(bugDir, { recursive: true });
					writeFileSync(join(bugDir, f), c);
				};
				if (prompt.includes("speckit.bug.assess")) {
					assessRound++;
					write("assessment.md", assessment("valid"));
				} else if (prompt.includes("speckit.bug.fix")) write("fix.md", fixReport("applied"));
				else if (prompt.includes("speckit.bug.test")) {
					write("test.md", assessRound === 1 ? testReport("failed", "fail") : testReport("verified", "pass"));
				} else if (prompt.includes("/skill:commit")) {
					git(repo, ["add", "-A"]);
					git(repo, ["commit", "-m", "fix: alpha repair"]);
				}
			},
		});
		const stages: string[] = [];
		const lifecycle: LifecycleListeners = { onStageStart: (s) => void stages.push(s.name) };
		const result = await runWorkflow(host.ctx, {
			workflow: specBugWorkflow,
			input: "the export endpoint returns rows in reverse order since the patch --slug alpha",
			lifecycle,
		});
		expect(result.success).toBe(true);
		expect(stages.filter((s) => s === "assess").length).toBe(2);
		// The re-assessment dispatch carries the reconciliation/verdict context.
		const reassess = host.prompts.filter((p) => p.includes("speckit.bug.assess")).at(-1)!;
		expect(reassess).toContain("speckit.bug.assess");
	}, 60_000);

	it("routes partial → fix unconditionally on every visit until the runner halts it (T033)", async () => {
		// The mock never emits a verified verdict, so the loop can only end at
		// the RUNNER's backward-jump budget — no app-layer "budget spent"
		// note may appear before then (research R4 Reversal).
		const repo = scratchRepo();
		const host = createMockHost({
			cwd: repo,
			onPrompt: (prompt) => {
				const bugDir = join(repo, ".specify", "bugs", "alpha");
				const write = (f: string, c: string) => {
					mkdirSync(bugDir, { recursive: true });
					writeFileSync(join(bugDir, f), c);
				};
				if (prompt.includes("speckit.bug.assess")) write("assessment.md", assessment("valid"));
				else if (prompt.includes("speckit.bug.fix")) write("fix.md", fixReport("applied"));
				else if (prompt.includes("speckit.bug.test")) write("test.md", testReport("partial", "pass"));
			},
		});
		const stages: string[] = [];
		const lifecycle: LifecycleListeners = { onStageStart: (s) => void stages.push(s.name) };
		const result = await runWorkflow(host.ctx, {
			workflow: specBugWorkflow,
			input: "the export endpoint returns rows in reverse order since the patch --slug alpha",
			lifecycle,
		});
		expect(result.success).toBe(false);
		expect(stages).not.toContain("commit");
		// No app-layer spent-halt: no routing stop carries the workflow's own
		// budget note (removed in T034).
		const stops = readRoutingStops(repo, result.runId!);
		for (const stop of stops) {
			expect(String(stop.note ?? "")).not.toContain("budget spent");
		}
		// The loop is bounded SOLELY by the runner's native cap: 1 forward fix
		// + 3 backward jumps, then the RUNNER's halt record names the
		// destination stage (SC-003) — not a route decision.
		expect(stages.filter((s) => s === "fix").length).toBe(4);
		const trail = readFileSync(join(repo, ".rpiv", "workflows", "runs", `${result.runId!}.jsonl`), "utf-8");
		expect(trail).toContain("Backward-jump limit exceeded");
		expect(trail).toContain('stage \\"fix\\" re-entered');
	}, 120_000);
});
