/**
 * Bug: converge-contradiction-deadlock — end-to-end reproduction and proof of
 * fix (assessment .specify/bugs/converge-contradiction-deadlock/assessment.md).
 *
 * Two scenarios over the same stateful mock:
 *  - CONTROL (legacy behaviour): the converge agent keeps the resolved
 *    contradiction as an OPEN record on every attempt → the deterministic
 *    verdict fails forever, the shared all-fix budget is spent, and the run
 *    halts WITHOUT committing (the deadlock reproduced on run
 *    2026-12-07_10-17-30-d3dc).
 *  - FIXED: attempt 1 records the contradiction OPEN and appends the
 *    resolving task (T024); the run fixes it in-run; attempt 2 keeps the
 *    record but marks it status "resolved" with resolution "T024" → converge
 *    passes → the run reaches commit.
 */
import { execFileSync } from "node:child_process";
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { runWorkflow, type LifecycleListeners } from "@juicesharp/rpiv-workflow";
import specBuildWorkflow from "../../src/workflows/spec-build.js";
import type { GateVerdict } from "../../src/schemas/verdict.js";
import { createMockHost } from "./helpers/mock-host.js";

const scratchDirs: string[] = [];

function git(cwd: string, args: string[]): string {
	return execFileSync("git", args, { cwd, encoding: "utf-8" }).trim();
}

function scratchRepo(): string {
	const dir = mkdtempSync(join(tmpdir(), "converge-lifecycle-"));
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
// fold consumes its JSON report (the contradiction arm re-enters all-gate).
const ANALYZE_REPORT_RE = /\.rpiv\/artifacts\/analyze\/[^\s"'`]+\/report\.json/;
const CONVERGE_REPORT_RE = /\.rpiv\/artifacts\/converge\/[^\s"'`]+\/report\.json/;
const FEATURE_RE = /specs\/[A-Za-z0-9._-]+/;

const CONTRADICTION = "FR-004 demands mechanical stage discipline but the Assumptions delegate to prose-only commands";

/**
 * Stateful mock: converge attempt 1 appends the resolving task T024 and
 * records the contradiction OPEN; later attempts re-write the report — either
 * still OPEN (control: deadlock) or status "resolved" (fixed behaviour).
 */
function lifecycleScenario(cwd: string, opts: { markResolvedFromAttempt2: boolean }) {
	let convergeCalls = 0;
	return (prompt: string) => {
		const write = (abs: string, content: string) => {
			mkdirSync(dirname(abs), { recursive: true });
			writeFileSync(abs, content);
		};
		const fm = prompt.match(FEATURE_RE);
		const featureDir = fm ? join(cwd, fm[0]) : undefined;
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
		if (prompt.includes("speckit.constitution")) {
			write(join(cwd, ".specify", "memory", "constitution.md"), "# Constitution\n\nBootstrapped.\n");
			return;
		}
		if (prompt.includes("speckit.specify") && featureDir) {
			write(join(featureDir, "spec.md"), "# Spec\n\nFeature brief.\n");
			return;
		}
		if (prompt.includes("speckit.plan") && featureDir) {
			write(join(featureDir, "plan.md"), "# Plan\n\nPlan.\n");
			return;
		}
		if (prompt.includes("speckit.tasks") && featureDir) {
			write(join(featureDir, "tasks.md"), "# Tasks\n\n- [ ] T001 Implement\n");
			return;
		}
		if (prompt.includes("speckit.implement")) {
			write(join(cwd, "src", "feature.ts"), "export const f = () => [];\n");
			if (featureDir) {
				// Close every outstanding task, including the in-run-resolved T024.
				const tasksPath = join(featureDir, "tasks.md");
				const tasks = readFileSync(tasksPath, "utf-8").replace(/- \[ \]/g, "- [X] ");
				writeFileSync(tasksPath, tasks);
			}
			return;
		}
		if (prompt.includes("speckit.converge")) {
			convergeCalls += 1;
			const rm = prompt.match(CONVERGE_REPORT_RE);
			if (rm && convergeCalls === 1 && featureDir) {
				// Attempt 1: converge appends the resolving task (the real run's
				// T024) and records the contradiction as open.
				appendFileSync(join(featureDir, "tasks.md"), "- [ ] T024 Enforce worktree discipline\n");
				write(
					join(cwd, rm[0]),
					JSON.stringify({ specContradictions: [{ detail: CONTRADICTION, status: "open" }] }) + "\n",
				);
				return;
			}
			if (rm) {
				const resolved = opts.markResolvedFromAttempt2;
				write(
					join(cwd, rm[0]),
					JSON.stringify({
						specContradictions: [
							{
								detail: CONTRADICTION,
								status: resolved ? "resolved" : "open",
								...(resolved ? { resolution: "T024" } : {}),
							},
						],
					}) + "\n",
				);
			}
			return;
		}
		if (prompt.includes("/skill:commit")) {
			git(cwd, ["add", "-A"]);
			git(cwd, ["commit", "-m", "feat: lifecycle brief"]);
		}
	};
}

async function runLifecycle(opts: { markResolvedFromAttempt2: boolean }) {
	const repo = scratchRepo();
	const mock = createMockHost({ cwd: repo, onPrompt: lifecycleScenario(repo, opts) });
	let committed = false;
	const lifecycle: LifecycleListeners = {
		onStageEnd: (stage, output) => {
			if (stage.name === "commit" && output.meta.stage === "commit") committed = true;
		},
	};
	const result = await runWorkflow(mock.ctx, { workflow: specBuildWorkflow, input: "lifecycle brief", lifecycle });
	// Latest converge verdict written by the deterministic script.
	const verdictDirs = readdirSync(join(repo, ".rpiv", "artifacts", "verdicts"));
	const runDir = verdictDirs[verdictDirs.length - 1];
	const verdictFiles = readdirSync(join(repo, ".rpiv", "artifacts", "verdicts", runDir))
		.filter((f) => f.startsWith("converge__"))
		.sort();
	const lastVerdict = JSON.parse(
		readFileSync(join(repo, ".rpiv", "artifacts", "verdicts", runDir, verdictFiles[verdictFiles.length - 1]), "utf-8"),
	) as GateVerdict;
	const allFixPrompts = mock.prompts.filter((p) => p.includes("Amend-style repair stage (all-fix)"));
	return {
		result,
		committed,
		convergeDispatches: mock.prompts.filter((p) => p.includes("speckit.converge")).length,
		allFixPrompts,
		lastVerdict,
	};
}

describe("converge contradiction lifecycle (bug: converge-contradiction-deadlock)", () => {
	it("CONTROL: an open record kept on every attempt deadlocks the run (no commit)", async () => {
		const { result, committed, lastVerdict, allFixPrompts } = await runLifecycle({
			markResolvedFromAttempt2: false,
		});
		expect(committed).toBe(false);
		expect(lastVerdict.pass).toBe(false);
		expect(lastVerdict.findings.some((f) => f.artifact === "spec")).toBe(true);
		// The deadlock burns the contradiction arm's shared budget: the route
		// re-entered all-fix repeatedly before halting (>= 2 converge rounds).
		expect(result.success).toBe(false);
		// bug: workflow-failed-message-error-workflow (D2) — every all-fix
		// round here came from the converge contradiction edge, so each dispatch
		// names the converge verdict and the convergence report carrying the
		// spec findings (not just the passing all verdict).
		expect(allFixPrompts.length).toBeGreaterThanOrEqual(2);
		for (const p of allFixPrompts) {
			expect(p).toContain("CONVERGE contradiction edge");
			expect(p).toMatch(CONVERGE_REPORT_RE);
			expect(p).toMatch(/converge__\d+\.json/);
		}
	}, 120_000);

	it("FIXED: marking the in-run-resolved contradiction resolved reaches commit", async () => {
		const { committed, convergeDispatches, lastVerdict, allFixPrompts } = await runLifecycle({
			markResolvedFromAttempt2: true,
		});
		expect(committed).toBe(true);
		expect(lastVerdict.pass).toBe(true);
		expect(lastVerdict.findings).toEqual([]);
		expect(lastVerdict.rationale).toContain("resolved-in-run");
		// Exactly two converge dispatches: record-then-resolve, no deadlock loop.
		expect(convergeDispatches).toBe(2);
		// bug: workflow-failed-message-error-workflow (D2) — the single
		// contradiction-edge all-fix dispatch is wired to the converge verdict
		// and the convergence report, so the repair agent has a dispatch-level
		// pointer to the contradictions it must resolve.
		expect(allFixPrompts).toHaveLength(1);
		expect(allFixPrompts[0]).toContain("CONVERGE contradiction edge");
		expect(allFixPrompts[0]).toMatch(CONVERGE_REPORT_RE);
		expect(allFixPrompts[0]).toMatch(/converge__1\.json/);
	}, 120_000);
});
