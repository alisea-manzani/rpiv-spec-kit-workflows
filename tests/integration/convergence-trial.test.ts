/**
 * T046 — SC-005 convergence trial: 10 representative feature briefs spanning
 * small/medium/large scope. Each brief drives the full graph through the
 * deterministic mock host; a brief "reaches a committed, converged state"
 * when the run succeeds with the terminal commit stage completed and no
 * manual stage invocation beyond the (auto-answered) tech-stack question.
 *
 * The trial is repeatable: brief selection + results are recorded in
 * specs/001-spec-build-workflow/convergence-trial.md. Acceptance: >= 8 of 10
 * briefs reach the committed, converged state (SC-005).
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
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
	const dir = mkdtempSync(join(tmpdir(), "spec-build-trial-"));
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
const STACK_ASK_RE = /\.rpiv\/artifacts\/stack-ask\/[^\s"'`]+\.json/;
const CONVERGE_REPORT_RE = /\.rpiv\/artifacts\/converge\/[^\s"'`]+\/report\.json/;
// T060 — the amended all-gate dispatches speckit.analyze; the deterministic
// fold consumes its JSON report (no mock verdict file for the all gate).
const ANALYZE_REPORT_RE = /\.rpiv\/artifacts\/analyze\/[^\s"'`]+\/report\.json/;
const FEATURE_RE = /specs\/[A-Za-z0-9._-]+/;

function scenario(cwd: string, bare: boolean) {
	return (prompt: string) => {
		const write = (abs: string, content: string) => {
			mkdirSync(dirname(abs), { recursive: true });
			writeFileSync(abs, content);
		};
		const fm = prompt.match(FEATURE_RE);
		const featureDir = fm ? join(cwd, fm[0]) : undefined;
		if (STACK_ASK_RE.test(prompt)) {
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
			if (featureDir) write(join(featureDir, "tasks.md"), "# Tasks\n\n- [X] T001 Implement\n");
			return;
		}
		if (prompt.includes("speckit.converge")) {
			const rm = prompt.match(CONVERGE_REPORT_RE);
			if (rm) write(join(cwd, rm[0]), JSON.stringify({ specContradictions: [] }) + "\n");
			return;
		}
		if (prompt.includes("/skill:commit")) {
			git(cwd, ["add", "-A"]);
			git(cwd, ["commit", "-m", "feat: trial brief"]);
		}
		void bare;
	};
}

/**
 * The trial's brief selection — 10 representative briefs spanning
 * small/medium/large scope (recorded for repeatability in
 * convergence-trial.md). `bare: true` briefs carry no repo manifests, so the
 * stack checkpoint parks its question (the trial's ONLY permitted manual
 * interaction: the tech-stack answer).
 */
export const TRIAL_BRIEFS: ReadonlyArray<{
	id: string;
	scope: "small" | "medium" | "large";
	brief: string;
	bare?: boolean;
}> = [
	{ id: "B1", scope: "small", brief: "add a health-check endpoint" },
	{ id: "B2", scope: "small", brief: "fix the login redirect bug" },
	{ id: "B3", scope: "small", bare: true, brief: "add a CSV export endpoint to the reports service" },
	{ id: "B4", scope: "medium", brief: "build a user profile page with avatar upload and bio editing" },
	{ id: "B5", scope: "medium", brief: "add rate limiting to the public API with per-key budgets" },
	{ id: "B6", scope: "medium", bare: true, brief: "introduce a typed event bus for cross-module notifications" },
	{ id: "B7", scope: "large", brief: "migrate the billing system to usage-based pricing with invoice generation" },
	{
		id: "B8",
		scope: "large",
		brief: "design and implement a multi-tenant workspace model with role-based access control",
	},
	{
		id: "B9",
		scope: "large",
		bare: true,
		brief: "build a real-time analytics dashboard with streaming metrics and alerting",
	},
	{
		id: "B10",
		scope: "large",
		brief: "replatform the notification service onto a queue-backed delivery pipeline with retries",
	},
];

interface TrialResult {
	id: string;
	scope: string;
	bare: boolean;
	success: boolean;
	committed: boolean;
	stackAsked: boolean;
	error?: string;
}

async function runTrial(host?: { ctx: ReturnType<typeof createMockHost>["ctx"] }): Promise<TrialResult[]> {
	void host;
	const results: TrialResult[] = [];
	for (const b of TRIAL_BRIEFS) {
		const repo = scratchRepo();
		if (b.bare) {
			// Bare brief: strip manifests so inference is low-confidence.
			rmSync(join(repo, "package.json"));
			rmSync(join(repo, "tsconfig.json"));
			git(repo, ["add", "-A"]);
			git(repo, ["commit", "-m", "bare"]);
		}
		const mock = createMockHost({ cwd: repo, onPrompt: scenario(repo, b.bare === true) });
		let committed = false;
		let stackAsked = false;
		const lifecycle: LifecycleListeners = {
			onStageEnd: (stage, output) => {
				if (stage.name === "commit" && output.meta.stage === "commit") committed = true;
				if (stage.name === "stack-ask") stackAsked = true;
			},
		};
		const result = await runWorkflow(mock.ctx, {
			workflow: specBuildWorkflow,
			input: b.brief,
			lifecycle,
		});
		results.push({
			id: b.id,
			scope: b.scope,
			bare: b.bare === true,
			success: result.success,
			committed: result.success && committed,
			stackAsked,
			error: result.error ?? undefined,
		});
	}
	return results;
}

describe("SC-005 convergence trial (T046)", () => {
	it(">= 8 of 10 representative briefs reach a committed, converged state", async () => {
		const results = await runTrial();
		// Print the trial record so the run output doubles as the (repeatable)
		// evidence; convergence-trial.md carries the same table.
		console.log("TRIAL-RESULTS:", JSON.stringify(results, null, 1));
		const converged = results.filter((r) => r.committed);
		expect(converged.length).toBeGreaterThanOrEqual(8);
		for (const r of results) {
			if (!r.committed) console.error(`trial failure ${r.id}:`, r.error);
		}
	}, 300_000);

	it("the tech-stack answer is the only manual interaction (bare briefs park the question)", async () => {
		const results = await runTrial();
		const bareResults = results.filter((r) => r.bare);
		expect(bareResults.length).toBeGreaterThanOrEqual(3);
		for (const r of bareResults) {
			expect(r.stackAsked).toBe(true);
		}
		const manifested = results.filter((r) => !r.bare);
		for (const r of manifested) {
			expect(r.stackAsked).toBe(false);
		}
	}, 300_000);
});
