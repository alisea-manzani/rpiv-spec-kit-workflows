/**
 * 002 T026 — confirmation-mode integration tests (quickstart.md Scenario 8;
 * FR-013; contracts/workflow-input.md confirmation-mode behavior contract):
 * `--confirm` pauses at exactly two parked questions (assess-confirm after
 * the assessment, verify-confirm before the commit); explicit go-ahead
 * advances; decline at either point halts with a structured report naming the
 * checkpoint; unattended mode runs the same graph with zero pauses.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { runWorkflow, type LifecycleListeners } from "@juicesharp/rpiv-workflow";
import specBugWorkflow from "../../src/workflows/spec-bug.js";
import { createMockHost } from "./helpers/mock-host.js";

const scratchDirs: string[] = [];
function git(cwd: string, args: string[]): string {
	return execFileSync("git", args, { cwd, encoding: "utf-8" }).trim();
}
function scratchRepo(): string {
	const dir = mkdtempSync(join(tmpdir(), "spec-bug-confirm-"));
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
const DECISION_RE = /\.rpiv\/artifacts\/checkpoints\/[^\s"'`]+\.json/;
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

interface ScenarioOptions {
	/** The checkpoint whose question is declined (default: none). */
	declineCheckpoint?: "assess-confirm" | "verify-confirm";
	unattended?: boolean;
}
function scenario(repo: string, opts: ScenarioOptions = {}) {
	return (prompt: string) => {
		const write = (abs: string, content: string) => {
			mkdirSync(dirname(abs), { recursive: true });
			writeFileSync(abs, content);
		};
		const slug = prompt.match(SLUG_RE)?.[1] ?? "alpha";
		const bugDir = join(repo, ".specify", "bugs", slug);
		if (DECISION_RE.test(prompt)) {
			const dm = prompt.match(DECISION_RE)!;
			const checkpoint = dm[0].split("/").pop()!.replace(".json", "") as "assess-confirm" | "verify-confirm";
			const approved = opts.declineCheckpoint !== checkpoint;
			write(join(repo, dm[0]), JSON.stringify({ checkpoint, approved }) + "\n");
			return;
		}
		if (prompt.includes("speckit.bug.assess")) write(join(bugDir, "assessment.md"), ASSESSMENT);
		else if (prompt.includes("speckit.bug.fix")) write(join(bugDir, "fix.md"), FIX);
		else if (prompt.includes("speckit.bug.test")) write(join(bugDir, "test.md"), TEST);
		else if (prompt.includes("/skill:commit")) {
			git(repo, ["add", "-A"]);
			git(repo, ["commit", "-m", "fix: alpha repair"]);
		}
	};
}
function readRoutingStops(cwd: string, runId: string): Array<{ note?: string }> {
	const trail = join(cwd, ".rpiv", "workflows", "runs", `${runId}.jsonl`);
	return readFileSync(trail, "utf-8")
		.split("\n")
		.filter(Boolean)
		.map((l) => JSON.parse(l) as Record<string, unknown>)
		.filter((r) => r.type === "routing" && r.decision === "stop");
}

describe("confirmation mode (T026, Scenario 8; FR-013)", () => {
	it("pauses at exactly the two checkpoints; go-aheads advance to the commit", async () => {
		const repo = scratchRepo();
		const host = createMockHost({ cwd: repo, onPrompt: scenario(repo) });
		const stages: string[] = [];
		const lifecycle: LifecycleListeners = { onStageStart: (s) => void stages.push(s.name) };
		const result = await runWorkflow(host.ctx, {
			workflow: specBugWorkflow,
			input: "the export endpoint returns rows in reverse order since the patch --slug alpha --confirm",
			lifecycle,
		});
		expect(result.success).toBe(true);
		// Exactly two parked questions, each after its gate and before the next stage.
		expect(stages).toContain("assess-confirm");
		expect(stages).toContain("verify-confirm");
		expect(stages.filter((s) => s.endsWith("-confirm")).length).toBe(2);
		expect(stages.indexOf("assess")).toBeLessThan(stages.indexOf("assess-confirm"));
		expect(stages.indexOf("assess-confirm")).toBeLessThan(stages.indexOf("fix"));
		expect(stages.indexOf("verify-verdict")).toBeLessThan(stages.indexOf("verify-confirm"));
		expect(stages.indexOf("verify-confirm")).toBeLessThan(stages.indexOf("commit"));
		// Decision JSONs recorded at the deterministic checkpoint paths.
		expect(
			readFileSync(join(repo, ".rpiv", "artifacts", "checkpoints", result.runId!, "assess-confirm.json"), "utf-8"),
		).toContain("true");
	}, 60_000);

	it("decline at assess-confirm halts with a structured report naming the checkpoint", async () => {
		const repo = scratchRepo();
		const host = createMockHost({ cwd: repo, onPrompt: scenario(repo, { declineCheckpoint: "assess-confirm" }) });
		const stages: string[] = [];
		const lifecycle: LifecycleListeners = { onStageStart: (s) => void stages.push(s.name) };
		const result = await runWorkflow(host.ctx, {
			workflow: specBugWorkflow,
			input: "the export endpoint returns rows in reverse order since the patch --slug alpha --confirm",
			lifecycle,
		});
		expect(result.success).toBe(false);
		expect(stages).not.toContain("fix");
		const stops = readRoutingStops(repo, result.runId!);
		expect(String(stops.at(-1)?.note)).toContain("assess-confirm");
	}, 60_000);

	it("decline at verify-confirm halts before the commit", async () => {
		const repo = scratchRepo();
		const host = createMockHost({ cwd: repo, onPrompt: scenario(repo, { declineCheckpoint: "verify-confirm" }) });
		const stages: string[] = [];
		const lifecycle: LifecycleListeners = { onStageStart: (s) => void stages.push(s.name) };
		const result = await runWorkflow(host.ctx, {
			workflow: specBugWorkflow,
			input: "the export endpoint returns rows in reverse order since the patch --slug alpha --confirm",
			lifecycle,
		});
		expect(result.success).toBe(false);
		expect(stages).not.toContain("commit");
		const stops = readRoutingStops(repo, result.runId!);
		expect(String(stops.at(-1)?.note)).toContain("verify-confirm");
	}, 60_000);

	it("unattended mode runs the same graph with zero pauses", async () => {
		const repo = scratchRepo();
		const host = createMockHost({ cwd: repo, onPrompt: scenario(repo, { unattended: true }) });
		const stages: string[] = [];
		const lifecycle: LifecycleListeners = { onStageStart: (s) => void stages.push(s.name) };
		const result = await runWorkflow(host.ctx, {
			workflow: specBugWorkflow,
			input: "the export endpoint returns rows in reverse order since the patch --slug alpha",
			lifecycle,
		});
		expect(result.success).toBe(true);
		expect(stages.some((s) => s.endsWith("-confirm"))).toBe(false);
	}, 60_000);
});
