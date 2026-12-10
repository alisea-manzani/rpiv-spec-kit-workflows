/**
 * T045 — quickstart.md Scenarios 2, 4a, 5, 6 executed end-to-end in scratch
 * repos through the deterministic mock host (Scenarios 0, 1, 3, 4b, 7 are
 * covered by the contract/e2e/gates/confirm/guard suites; this file closes
 * the remaining gaps and the results are recorded in quickstart-results.md).
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { runWorkflow, type LifecycleListeners } from "@juicesharp/rpiv-workflow";
import { resumeWorkflow } from "@juicesharp/rpiv-workflow/runner";
import specBuildWorkflow from "../../src/workflows/spec-build.js";
import { createMockHost } from "./helpers/mock-host.js";

const scratchDirs: string[] = [];

function git(cwd: string, args: string[]): string {
	return execFileSync("git", args, { cwd, encoding: "utf-8" }).trim();
}

function scratchRepo(files: { constitution?: string | null; manifests?: boolean } = {}): string {
	const dir = mkdtempSync(join(tmpdir(), "spec-build-qs-"));
	scratchDirs.push(dir);
	git(dir, ["init", "-b", "main"]);
	git(dir, ["config", "user.email", "test@localhost"]);
	git(dir, ["config", "user.name", "Test"]);
	if (files.manifests !== false) {
		writeFileSync(
			join(dir, "package.json"),
			JSON.stringify({ name: "app", devDependencies: { typescript: "^5.7.0" } }),
		);
		writeFileSync(join(dir, "tsconfig.json"), "{}");
	}
	// Default: a usable constitution. `null` opts out (Scenario 2 bootstrap).
	const constitution = files.constitution === null ? null : (files.constitution ?? "# Constitution\n\nRatified.\n");
	if (constitution !== null) {
		mkdirSync(join(dir, ".specify", "memory"), { recursive: true });
		writeFileSync(join(dir, ".specify", "memory", "constitution.md"), constitution);
	}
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
const STACK_ASK_RE = /\.rpiv\/artifacts\/stack-ask\/[^\s"'`]+\.json/;
const CONVERGE_REPORT_RE = /\.rpiv\/artifacts\/converge\/[^\s"'`]+\/report\.json/;
const FEATURE_RE = /specs\/[A-Za-z0-9._-]+/;

interface ScenarioHooks {
	/**
	 * Omit the artifact for a prompt containing this marker — the collector's
	 * fatal is TERMINAL (no dispatch retry), producing a failed run that the
	 * resume path can reconstruct (Scenario 5).
	 */
	omitArtifactOn?: string;
	/** Omit only the FIRST artifact for a prompt containing the marker. */
	omitOnce?: boolean;
	/** Answer the parked stack-ask question. */
	answerStackAsk?: boolean;
	/** Create the constitution when the constitution stage runs. */
	writeConstitution?: boolean;
}

function scenario(cwd: string, hooks: ScenarioHooks = {}) {
	let omittedOnce = false;
	return (prompt: string) => {
		const write = (abs: string, content: string) => {
			mkdirSync(dirname(abs), { recursive: true });
			writeFileSync(abs, content);
		};
		if (hooks.omitArtifactOn && prompt.includes(hooks.omitArtifactOn) && !(hooks.omitOnce && omittedOnce)) {
			omittedOnce = true;
			// Write nothing: the stage's collector fatals → terminal failure.
			return;
		}
		const fm = prompt.match(FEATURE_RE);
		const featureDir = fm ? join(cwd, fm[0]) : undefined;

		if (STACK_ASK_RE.test(prompt)) {
			if (hooks.answerStackAsk !== false) {
				const am = prompt.match(STACK_ASK_RE)!;
				write(
					join(cwd, am[0]),
					JSON.stringify({
						delivered: true,
						answer: "typescript/node-22/vitest",
						askedAt: "2026-12-07T00:00:00.000Z",
					}) + "\n",
				);
			}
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
		if (prompt.includes("speckit.constitution") && hooks.writeConstitution) {
			write(join(cwd, ".specify", "memory", "constitution.md"), "# Constitution\n\nRatified by bootstrap.\n");
			return;
		}
		if (prompt.includes("speckit.specify") && featureDir) {
			write(join(featureDir, "spec.md"), "# Spec\n\nA health-check endpoint.\n");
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
			write(join(cwd, "src", "health.ts"), "export const health = () => [];\n");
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
			git(cwd, ["commit", "-m", "feat: quickstart scenario"]);
		}
	};
}

function trailRows(cwd: string, runId: string): Array<Record<string, unknown>> {
	return readFileSync(join(cwd, ".rpiv", "workflows", "runs", `${runId}.jsonl`), "utf-8")
		.split("\n")
		.filter(Boolean)
		.map((l) => JSON.parse(l) as Record<string, unknown>);
}

describe("quickstart Scenario 2 — constitution bootstrap ordering (SC-006)", () => {
	it("creates the constitution BEFORE any specification artifact (trail ordering)", async () => {
		const repo = scratchRepo({ constitution: null });
		const host = createMockHost({
			cwd: repo,
			onPrompt: scenario(repo, { writeConstitution: true }),
		});
		const result = await runWorkflow(host.ctx, {
			workflow: specBuildWorkflow,
			input: "add a health-check endpoint",
		});
		expect(result.success).toBe(true);
		const rows = trailRows(repo, result.runId!);
		const constitutionRow = rows.findIndex((r) => r.stage === "constitution" && r.status === "completed");
		const specifyRow = rows.findIndex((r) => r.stage === "specify" && r.status === "completed");
		expect(constitutionRow).toBeGreaterThanOrEqual(0);
		expect(specifyRow).toBeGreaterThanOrEqual(0);
		// SC-006 / data-model §7 invariant 3: constitution precedes specification.
		expect(constitutionRow).toBeLessThan(specifyRow);
	}, 60_000);
});

describe("quickstart Scenario 4a — bare-repo stack question path (FR-004)", () => {
	it("low confidence parks the question; answering records source: developer before planning", async () => {
		const repo = scratchRepo({ manifests: false });
		const host = createMockHost({
			cwd: repo,
			onPrompt: scenario(repo, { answerStackAsk: true }),
		});
		const stackAskData: Array<Record<string, unknown>> = [];
		const lifecycle: LifecycleListeners = {
			onStageEnd: (stage, output) => {
				if (stage.name === "stack-ask") stackAskData.push(output.data as Record<string, unknown>);
			},
		};
		const result = await runWorkflow(host.ctx, {
			workflow: specBuildWorkflow,
			input: "add a health-check endpoint",
			lifecycle,
		});
		expect(result.success).toBe(true);
		expect(stackAskData).toHaveLength(1);
		expect(stackAskData[0]).toMatchObject({ source: "developer", stack: "typescript/node-22/vitest" });
		expect(stackAskData[0]?.askedAt).toBeTruthy();
	}, 60_000);

	it("an unanswered parked question halts — never plan unrecorded", async () => {
		const repo = scratchRepo({ manifests: false });
		const host = createMockHost({
			cwd: repo,
			onPrompt: scenario(repo, { answerStackAsk: false }),
		});
		const result = await runWorkflow(host.ctx, {
			workflow: specBuildWorkflow,
			input: "add a health-check endpoint",
		});
		expect(result.success).toBe(false);
		expect(result.error ?? "").toMatch(/unanswered|not answered|halt/i);
	}, 60_000);
});

describe("quickstart Scenario 5 — resume after interruption (SC-004)", () => {
	it("resumes at the failed stage; completed stages replay from the journal, not re-execute", async () => {
		const repo = scratchRepo();
		// First attempt: the plan stage's artifact is omitted — the collector's
		// fatal is terminal, so the run fails at `plan`.
		const failHost = createMockHost({
			cwd: repo,
			onPrompt: scenario(repo, { omitArtifactOn: "speckit.plan", omitOnce: true }),
		});
		const first = await runWorkflow(failHost.ctx, {
			workflow: specBuildWorkflow,
			input: "add a CSV export endpoint to the reports service",
		});
		expect(first.success).toBe(false);
		expect(first.runId).toBeTruthy();

		// The run header (first trail row) feeds the runner-native resume.
		const header = trailRows(repo, first.runId!)[0] as unknown as {
			runId: string;
			workflow: string;
			input: string;
			ts: string;
		};
		// Second attempt: the same scenario WITHOUT the injected failure.
		const resumeHost = createMockHost({ cwd: repo, onPrompt: scenario(repo) });
		const resumed = await resumeWorkflow(resumeHost.ctx, {
			workflow: specBuildWorkflow,
			header,
			ref: first.runId!,
		});
		expect(resumed.success).toBe(true);

		// Completed stages before `plan` did NOT re-dispatch on resume; only the
		// failed stage onward ran (journal replay — stage-contracts rule 5).
		const resumedPrompts = resumeHost.prompts;
		expect(resumedPrompts.some((p) => p.includes("speckit.specify"))).toBe(false);
		expect(resumedPrompts.some((p) => p.includes("speckit.plan"))).toBe(true);
	}, 120_000);
});

describe("quickstart Scenario 6 — per-feature active-run guard (FR-015)", () => {
	it("refuses a second run for the same feature, naming the blocking run id; a different feature proceeds", async () => {
		const repo = scratchRepo();
		// Simulate an interrupted (active) run for specs/001-... via its trail:
		// header + completed guard row, no terminal row ⇒ status "active".
		const runsDir = join(repo, ".rpiv", "workflows", "runs");
		mkdirSync(runsDir, { recursive: true });
		const blockingRunId = "2026-12-06_12-00-00-block1";
		const featureDirectory = "specs/001-add-csv-export-endpoint-reports-service";
		const rows = [
			{
				type: "header",
				runId: blockingRunId,
				workflow: "spec-build",
				input: "add a CSV export endpoint to the reports service",
				ts: "2026-12-06T12:00:00.000Z",
			},
			{
				type: "stage",
				stage: "guard",
				status: "completed",
				runId: blockingRunId,
				output: { data: { featureDirectory } },
				ts: "2026-12-06T12:00:01.000Z",
			},
		];
		writeFileSync(join(runsDir, `${blockingRunId}.jsonl`), rows.map((r) => JSON.stringify(r)).join("\n") + "\n");

		// Same feature again → refused, naming the blocking run.
		const sameHost = createMockHost({ cwd: repo, onPrompt: scenario(repo) });
		const same = await runWorkflow(sameHost.ctx, {
			workflow: specBuildWorkflow,
			input: "add a CSV export endpoint to the reports service",
		});
		expect(same.success).toBe(false);
		expect(same.error ?? "").toContain(blockingRunId);

		// A DIFFERENT feature → proceeds (parallel runs unaffected).
		const otherHost = createMockHost({ cwd: repo, onPrompt: scenario(repo) });
		const other = await runWorkflow(otherHost.ctx, {
			workflow: specBuildWorkflow,
			input: "add a metrics dashboard to the admin console",
		});
		expect(other.success).toBe(true);
	}, 120_000);
});
