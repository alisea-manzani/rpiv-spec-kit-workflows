/**
 * T037 — Integration test for confirmation mode
 * (tests/integration/spec-build.confirm.test.ts): go-ahead pause after each
 * of clarity-gate, plan-gate, all-gate; decline halts with a structured
 * report; the converge check never pauses; unattended mode routes checkpoints
 * through (FR-014; contracts/workflow-input.md confirmation-mode behavior).
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { runWorkflow, type LifecycleListeners } from "@juicesharp/rpiv-workflow";
import specBuildWorkflow from "../../src/workflows/spec-build.js";
import { createMockHost } from "./helpers/mock-host.js";

const scratchDirs: string[] = [];

function git(cwd: string, args: string[]): string {
	return execFileSync("git", args, { cwd, encoding: "utf-8" }).trim();
}

function scratchRepo(): string {
	const dir = mkdtempSync(join(tmpdir(), "spec-build-confirm-"));
	scratchDirs.push(dir);
	git(dir, ["init", "-b", "main"]);
	git(dir, ["config", "user.email", "test@localhost"]);
	git(dir, ["config", "user.name", "Test"]);
	writeFileSync(join(dir, "README.md"), "# scratch\n");
	writeFileSync(join(dir, "package.json"), JSON.stringify({ name: "app", devDependencies: { typescript: "^5.7.0" } }));
	writeFileSync(join(dir, "tsconfig.json"), "{}");
	mkdirSync(join(dir, ".specify", "memory"), { recursive: true });
	writeFileSync(join(dir, ".specify", "memory", "constitution.md"), "# Constitution\n\nRatified.\n");
	git(dir, ["add", "."]);
	git(dir, ["commit", "-m", "init"]);
	return dir;
}
afterAll(() => {
	for (const d of scratchDirs) rmSync(d, { recursive: true, force: true });
});

const VERDICT_RE = /\.rpiv\/artifacts\/verdicts\/[^\s"'`]+\.json/;
// T060 — the amended all-gate dispatches speckit.analyze; the deterministic
// fold consumes its JSON report (no mock verdict file for the all gate).
const ANALYZE_REPORT_RE = /\.rpiv\/artifacts\/analyze\/[^\s"'`]+\/report\.json/;
const DECISION_RE = /\.rpiv\/artifacts\/checkpoints\/[^\s"'`]+\.json/;
const STACK_ASK_RE = /\.rpiv\/artifacts\/stack-ask\/[^\s"'`]+\.json/;
const CONVERGE_REPORT_RE = /\.rpiv\/artifacts\/converge\/[^\s"'`]+\/report\.json/;
const FEATURE_RE = /specs\/[A-Za-z0-9._-]+/;

interface ScenarioOptions {
	/** Gate whose confirmation checkpoint is declined (default: none). */
	declineGate?: "clarity" | "plan" | "all";
	/** When true, run WITHOUT --confirm (checkpoints route through). */
	unattended?: boolean;
}

function scenario(cwd: string, opts: ScenarioOptions = {}) {
	return (prompt: string) => {
		const write = (abs: string, content: string) => {
			mkdirSync(dirname(abs), { recursive: true });
			writeFileSync(abs, content);
		};
		const fm = prompt.match(FEATURE_RE);
		const featureDir = fm ? join(cwd, fm[0]) : undefined;

		if (DECISION_RE.test(prompt)) {
			const dm = prompt.match(DECISION_RE)!;
			const file = dm[0].split("/").pop()!; // <gate>-confirm.json
			const gate = file.split("-")[0] as "clarity" | "plan" | "all";
			const approved = opts.declineGate !== gate;
			write(join(cwd, dm[0]), JSON.stringify({ gate, approved, decidedAt: "2026-12-07T00:00:00.000Z" }) + "\n");
			return;
		}
		if (STACK_ASK_RE.test(prompt)) {
			// Confirmation mode always asks — answer the parked question with a
			// ranked candidate so the recorded choice validates.
			const am = prompt.match(STACK_ASK_RE)!;
			write(
				join(cwd, am[0]),
				JSON.stringify({
					delivered: true,
					answer: "typescript/node-22/vitest",
					askedAt: "2026-12-07T00:00:00.000Z",
				}) + "\n",
			);
			return;
		}
		if (prompt.includes("speckit.analyze")) {
			const rm = prompt.match(ANALYZE_REPORT_RE);
			if (rm) write(join(cwd, rm[0]), JSON.stringify({ findings: [] }) + "\n");
			return;
		}
		if (VERDICT_RE.test(prompt)) {
			const vm = prompt.match(VERDICT_RE)!;
			const file = vm[0].split("/").pop()!;
			const gate = file.split("__")[0];
			write(
				join(cwd, vm[0]),
				JSON.stringify({ gate, pass: true, rationale: "ready", findings: [], attempt: 1 }) + "\n",
			);
			return;
		}
		if (prompt.includes("speckit.specify") && featureDir) {
			write(join(featureDir, "spec.md"), "# Spec\n\nA CSV export endpoint.\n");
			return;
		}
		if (prompt.includes("speckit.plan") && featureDir) {
			write(join(featureDir, "plan.md"), "# Plan\n\nAdd the endpoint.\n");
			return;
		}
		if (prompt.includes("speckit.tasks") && featureDir) {
			write(join(featureDir, "tasks.md"), "# Tasks\n\n- [ ] T001 Implement the endpoint\n");
			return;
		}
		if (prompt.includes("speckit.implement")) {
			write(join(cwd, "src", "export.ts"), "export const exportCsv = () => [];\n");
			if (featureDir) write(join(featureDir, "tasks.md"), "# Tasks\n\n- [X] T001 Implement the endpoint\n");
			return;
		}
		if (prompt.includes("speckit.converge")) {
			const rm = prompt.match(CONVERGE_REPORT_RE);
			if (rm) write(join(cwd, rm[0]), JSON.stringify({ specContradictions: [] }) + "\n");
			return;
		}
		if (prompt.includes("/skill:commit")) {
			git(cwd, ["add", "-A"]);
			git(cwd, ["commit", "-m", "feat: confirmation scenario"]);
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

describe("confirmation mode (T037)", () => {
	it("pauses at each of clarity/plan/all confirm checkpoints and completes on go-aheads", async () => {
		const repo = scratchRepo();
		const host = createMockHost({ cwd: repo, onPrompt: scenario(repo) });
		const stages: string[] = [];
		const lifecycle: LifecycleListeners = { onStageStart: (s) => void stages.push(s.name) };
		const result = await runWorkflow(host.ctx, {
			workflow: specBuildWorkflow,
			input: "add a CSV export endpoint to the reports service --confirm",
			lifecycle,
		});
		expect(result.success).toBe(true);
		// All three checkpoints ran, each AFTER its gate and BEFORE the next stage.
		expect(stages).toContain("clarity-confirm");
		expect(stages).toContain("plan-confirm");
		expect(stages).toContain("all-confirm");
		expect(stages.indexOf("clarity-gate")).toBeLessThan(stages.indexOf("clarity-confirm"));
		expect(stages.indexOf("clarity-confirm")).toBeLessThan(stages.indexOf("stack"));
		expect(stages.indexOf("plan-gate")).toBeLessThan(stages.indexOf("plan-confirm"));
		expect(stages.indexOf("plan-confirm")).toBeLessThan(stages.indexOf("tasks"));
		expect(stages.indexOf("all-gate")).toBeLessThan(stages.indexOf("all-confirm"));
		expect(stages.indexOf("all-confirm")).toBeLessThan(stages.indexOf("implement"));
		// The converge check NEVER pauses (no checkpoint stage after converge).
		expect(stages.some((s) => s.includes("converge-confirm"))).toBe(false);
	}, 60_000);

	it("decline at a checkpoint halts with a structured report naming the gate", async () => {
		const repo = scratchRepo();
		const host = createMockHost({ cwd: repo, onPrompt: scenario(repo, { declineGate: "all" }) });
		const result = await runWorkflow(host.ctx, {
			workflow: specBuildWorkflow,
			input: "add a CSV export endpoint to the reports service --confirm",
		});
		expect(result.success).toBe(false);
		const stops = readRoutingStops(repo, result.runId!);
		expect(stops.length).toBeGreaterThan(0);
		const note = stops.at(-1)?.note ?? "";
		expect(note).toContain("all");
	}, 60_000);

	it("unattended mode routes checkpoints through — no confirm stages run", async () => {
		const repo = scratchRepo();
		const host = createMockHost({ cwd: repo, onPrompt: scenario(repo, { unattended: true }) });
		const stages: string[] = [];
		const lifecycle: LifecycleListeners = { onStageStart: (s) => void stages.push(s.name) };
		const result = await runWorkflow(host.ctx, {
			workflow: specBuildWorkflow,
			input: "add a CSV export endpoint to the reports service",
			lifecycle,
		});
		expect(result.success).toBe(true);
		expect(stages.some((s) => s.endsWith("-confirm"))).toBe(false);
	}, 60_000);
});
