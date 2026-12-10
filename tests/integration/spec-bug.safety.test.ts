/**
 * 002 T025 — safety integration tests (quickstart.md Scenarios 5–7; US3,
 * SC-004/FR-002/FR-012): constitution bootstrap routing (missing → bootstrap
 * before assessment; present → skipped; empty/unreadable → halt with a reason
 * distinct from missing); interrupted run resumes without re-executing
 * completed stages (with the crash reconciliation note on the re-entered
 * dispatch — T028); same-slug trigger refused, other slug unaffected.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { runWorkflow, resumeWorkflow, type LifecycleListeners } from "@juicesharp/rpiv-workflow";
import specBugWorkflow from "../../src/workflows/spec-bug.js";
import { createMockHost } from "./helpers/mock-host.js";

const scratchDirs: string[] = [];
function git(cwd: string, args: string[]): string {
	return execFileSync("git", args, { cwd, encoding: "utf-8" }).trim();
}
function scratchRepo(opts: { constitution?: "present" | "missing" | "empty" } = {}): string {
	const dir = mkdtempSync(join(tmpdir(), "spec-bug-safety-"));
	scratchDirs.push(dir);
	git(dir, ["init", "-b", "main"]);
	git(dir, ["config", "user.email", "test@localhost"]);
	git(dir, ["config", "user.name", "Test"]);
	writeFileSync(join(dir, "README.md"), "# scratch\n");
	mkdirSync(join(dir, "src"), { recursive: true });
	writeFileSync(join(dir, "src", "export.ts"), "export const exportRows = (rows: string[]) => rows;\n");
	if (opts.constitution !== "missing") {
		mkdirSync(join(dir, ".specify", "memory"), { recursive: true });
		writeFileSync(
			join(dir, ".specify", "memory", "constitution.md"),
			opts.constitution === "empty" ? "   \n" : "# Constitution\n\nRatified.\n",
		);
	}
	git(dir, ["add", "."]);
	git(dir, ["commit", "-m", "init"]);
	return dir;
}
afterAll(() => {
	for (const d of scratchDirs) rmSync(d, { recursive: true, force: true });
});

const SLUG_RE = /--slug ([a-z0-9-]+)/;
const ASSESSMENT = `# Bug Assessment: t

- **Slug**: alpha
- **Verdict**: valid
- **Severity**: high

## Symptom

The export returns rows reversed; expected insertion order.
`;
const FIX = `# Bug Fix: t

- **Slug**: alpha
- **Status**: applied

## Deviations from Assessment

(empty)
`;
const TEST = `# Bug Verification: t

- **Slug**: alpha
- **Result**: verified

## Checks Performed

| Check | Command | Result | Notes |
| ----- | ------- | ------ | ----- |
| Reproduction (post-fix) | npm run repro | pass | n |
`;
const INPUT = "the export endpoint returns rows in reverse order since the patch --slug alpha";

function bugScenario(repo: string) {
	return (prompt: string) => {
		const slug = prompt.match(SLUG_RE)?.[1] ?? "alpha";
		const bugDir = join(repo, ".specify", "bugs", slug);
		const write = (abs: string, content: string) => {
			mkdirSync(dirname(abs), { recursive: true });
			writeFileSync(abs, content);
		};
		if (prompt.includes("speckit.constitution")) {
			write(join(repo, ".specify", "memory", "constitution.md"), "# Constitution\n\nBootstrapped.\n");
			return;
		}
		if (prompt.includes("speckit.bug.assess")) write(join(bugDir, "assessment.md"), ASSESSMENT);
		else if (prompt.includes("speckit.bug.fix")) {
			write(join(repo, "src", "export.ts"), "// fixed\n");
			write(join(bugDir, "fix.md"), FIX);
		} else if (prompt.includes("speckit.bug.test")) write(join(bugDir, "test.md"), TEST);
		else if (prompt.includes("/skill:commit")) {
			git(repo, ["add", "-A"]);
			git(repo, ["commit", "-m", "fix: alpha repair"]);
		}
	};
}

function trailRows(cwd: string, runId: string): Array<Record<string, unknown>> {
	return readFileSync(join(cwd, ".rpiv", "workflows", "runs", `${runId}.jsonl`), "utf-8")
		.split("\n")
		.filter(Boolean)
		.map((l) => JSON.parse(l) as Record<string, unknown>);
}

describe("constitution routing (T025, Scenario 7; FR-002)", () => {
	it("missing constitution → the bootstrap stage runs before assessment", async () => {
		const repo = scratchRepo({ constitution: "missing" });
		const host = createMockHost({ cwd: repo, onPrompt: bugScenario(repo) });
		const stages: string[] = [];
		const lifecycle: LifecycleListeners = { onStageStart: (s) => void stages.push(s.name) };
		const result = await runWorkflow(host.ctx, { workflow: specBugWorkflow, input: INPUT, lifecycle });
		expect(result.success).toBe(true);
		expect(stages).toContain("constitution");
		expect(stages.indexOf("constitution")).toBeLessThan(stages.indexOf("assess"));
	}, 60_000);

	it("present constitution → the bootstrap stage is skipped", async () => {
		const repo = scratchRepo();
		const host = createMockHost({ cwd: repo, onPrompt: bugScenario(repo) });
		const stages: string[] = [];
		const lifecycle: LifecycleListeners = { onStageStart: (s) => void stages.push(s.name) };
		const result = await runWorkflow(host.ctx, { workflow: specBugWorkflow, input: INPUT, lifecycle });
		expect(result.success).toBe(true);
		expect(stages).not.toContain("constitution");
	}, 60_000);

	it("empty/unreadable constitution → halt with a reason distinct from missing", async () => {
		const repo = scratchRepo({ constitution: "empty" });
		const host = createMockHost({ cwd: repo, onPrompt: bugScenario(repo) });
		const result = await runWorkflow(host.ctx, { workflow: specBugWorkflow, input: INPUT });
		expect(result.success).toBe(false);
		const stops = trailRows(repo, result.runId!).filter((r) => r.type === "routing" && r.decision === "stop");
		expect(String(stops.at(-1)?.note)).toMatch(/empty or unreadable/);
		expect(host.prompts.some((p) => p.includes("speckit.bug.assess"))).toBe(false);
	}, 60_000);
});

describe("resume after interruption (T025/T028, Scenario 5; SC-004, FR-010)", () => {
	it("re-enters at the crashed stage without re-executing completed ones, carrying the reconciliation note", async () => {
		const repo = scratchRepo();
		// First attempt: the fix dispatch crashes (the agent session dies).
		const failHost = createMockHost({
			cwd: repo,
			onPrompt: (prompt) => {
				if (prompt.includes("speckit.bug.fix")) throw new Error("simulated crash");
				bugScenario(repo)(prompt);
			},
		});
		const first = await runWorkflow(failHost.ctx, { workflow: specBugWorkflow, input: INPUT });
		expect(first.success).toBe(false);
		expect(first.runId).toBeTruthy();

		const header = trailRows(repo, first.runId!)[0] as unknown as {
			runId: string;
			workflow: string;
			input: string;
			ts: string;
		};
		// Second attempt: the same scenario WITHOUT the injected failure.
		const resumeHost = createMockHost({ cwd: repo, onPrompt: bugScenario(repo) });
		const resumed = await resumeWorkflow(resumeHost.ctx, {
			workflow: specBugWorkflow,
			header,
			ref: first.runId!,
		});
		expect(resumed.success).toBe(true);
		// Completed stages did NOT re-dispatch; the crashed one did — with the
		// crash reconciliation note (buildReconciliationNote over the trail).
		expect(resumeHost.prompts.some((p) => p.includes("speckit.bug.assess"))).toBe(false);
		const fixPrompts = resumeHost.prompts.filter((p) => p.includes("speckit.bug.fix"));
		expect(fixPrompts.length).toBeGreaterThan(0);
		expect(fixPrompts[0]).toContain("CRASH-RECONCILIATION");
	}, 120_000);
});

describe("per-bug active-run guard in the workflow (T025, Scenario 6; FR-012)", () => {
	it("refuses the same-slug trigger naming the run; another slug proceeds", async () => {
		const repo = scratchRepo();
		// Seed an ACTIVE spec-bug run for `alpha` via its trail (header + guard
		// row, no terminal row ⇒ status "active").
		const runsDir = join(repo, ".rpiv", "workflows", "runs");
		mkdirSync(runsDir, { recursive: true });
		const blockingRunId = "2026-12-07_12-00-00-block1";
		writeFileSync(
			join(runsDir, `${blockingRunId}.jsonl`),
			[
				JSON.stringify({
					type: "header",
					runId: blockingRunId,
					workflow: "spec-bug",
					input: "alpha report",
					ts: "2026-12-07T12:00:00.000Z",
				}),
				JSON.stringify({
					type: "stage",
					stage: "guard",
					status: "completed",
					runId: blockingRunId,
					output: { data: { allow: true, bugSlug: "alpha", bugDirectory: ".specify/bugs/alpha/" } },
				}),
			].join("\n") + "\n",
		);

		const blocked = await runWorkflow(createMockHost({ cwd: repo, onPrompt: () => {} }).ctx, {
			workflow: specBugWorkflow,
			input: "the export endpoint returns rows in reverse order since the patch --slug alpha",
		});
		expect(blocked.success).toBe(false);
		const stops = trailRows(repo, blocked.runId!).filter((r) => r.type === "routing" && r.decision === "stop");
		expect(String(stops.at(-1)?.note)).toContain(blockingRunId);

		const other = await runWorkflow(createMockHost({ cwd: repo, onPrompt: bugScenario(repo) }).ctx, {
			workflow: specBugWorkflow,
			input: "the export endpoint returns rows in reverse order since the patch --slug beta",
		});
		expect(other.success).toBe(true);
	}, 120_000);
});
