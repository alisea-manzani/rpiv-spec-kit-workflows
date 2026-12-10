/**
 * T017 — Integration test composing the full happy-path graph against a
 * deterministic mock host with a fixed input (research R9): asserts stage
 * order guard → branch → const-check → specify → clarity-gate → stack →
 * plan → plan-gate → tasks → all-gate → implement → converge → commit.
 */
import { execFileSync, execSync } from "node:child_process";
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

/** A scratch repo with a ratified constitution and a decisive TS stack. */
function scratchRepo(): string {
	const dir = mkdtempSync(join(tmpdir(), "spec-build-e2e-"));
	scratchDirs.push(dir);
	git(dir, ["init", "-b", "main"]);
	git(dir, ["config", "user.email", "test@localhost"]);
	git(dir, ["config", "user.name", "Test"]);
	writeFileSync(join(dir, "README.md"), "# scratch\n");
	writeFileSync(join(dir, "package.json"), JSON.stringify({ name: "app", devDependencies: { typescript: "^5.7.0" } }));
	writeFileSync(join(dir, "tsconfig.json"), "{}");
	mkdirSync(join(dir, ".specify", "memory"), { recursive: true });
	writeFileSync(join(dir, ".specify", "memory", "constitution.md"), "# Constitution\n\nRatified principles.\n");
	git(dir, ["add", "."]);
	git(dir, ["commit", "-m", "init"]);
	return dir;
}

const VERDICT_RE = /\.rpiv\/artifacts\/verdicts\/[^\s"'`]+\.json/;
const CONVERGE_REPORT_RE = /\.rpiv\/artifacts\/converge\/[^\s"'`]+\/report\.json/;
// T060 — the amended all-gate writes its speckit.analyze report here; the
// deterministic fold (not a mock verdict file) produces the verdict.
const ANALYZE_REPORT_RE = /\.rpiv\/artifacts\/analyze\/[^\s"'`]+\/report\.json/;

/** The happy-path scenario: every gate passes, converge appends nothing. */
function happyPathScenario(cwd: string): (prompt: string) => void {
	return (prompt: string) => {
		// Derive the guard-allocated feature directory from the prompt itself
		// (single kebab segment — never a full artifact path like spec.md).
		const m = prompt.match(/specs\/[A-Za-z0-9._-]+/);
		const featureDir = m ? join(cwd, m[0]) : undefined;
		const write = (abs: string, content: string) => {
			mkdirSync(dirname(abs), { recursive: true });
			writeFileSync(abs, content);
		};

		if (prompt.includes("speckit.specify") && featureDir) {
			write(join(featureDir, "spec.md"), "# Spec\n\nA CSV export endpoint.\n");
		} else if (prompt.includes("speckit.plan") && featureDir) {
			write(join(featureDir, "plan.md"), "# Plan\n\nAdd the endpoint.\n");
		} else if (prompt.includes("speckit.tasks") && featureDir) {
			write(join(featureDir, "tasks.md"), "# Tasks\n\n- [ ] T001 Implement the endpoint\n");
		} else if (prompt.includes("speckit.implement")) {
			write(join(cwd, "src", "export.ts"), "export const exportCsv = () => [];\n");
			if (featureDir) {
				write(join(featureDir, "tasks.md"), "# Tasks\n\n- [X] T001 Implement the endpoint\n");
			}
		} else if (prompt.includes("speckit.analyze") && featureDir) {
			// T060 — the all-gate dispatch: a clean cross-artifact analysis.
			const rm = prompt.match(ANALYZE_REPORT_RE);
			if (rm) write(join(cwd, rm[0]), JSON.stringify({ findings: [] }) + "\n");
		} else if (prompt.includes("speckit.converge")) {
			const rm = prompt.match(CONVERGE_REPORT_RE);
			if (rm) write(join(cwd, rm[0]), JSON.stringify({ specContradictions: [] }) + "\n");
		} else if (VERDICT_RE.test(prompt)) {
			const vm = prompt.match(VERDICT_RE)!;
			const gate = vm[0].split("/").pop()!.split("__")[0];
			write(
				join(cwd, vm[0]),
				JSON.stringify({
					gate,
					pass: true,
					rationale: "mock verdict: artifact is ready",
					findings: [],
					attempt: 1,
				}) + "\n",
			);
		} else if (prompt.includes("/skill:commit")) {
			// T052 — the terminal commit squashes the run's checkpoint commits
			// into ONE structured commit (FR-009): reset softly to the run's
			// baseline (the branch point off main), then re-commit the delivered
			// work as a single commit. A plain `git commit` on the now-clean tree
			// would fail with "nothing to commit".
			const base = git(cwd, ["rev-parse", "main"]);
			git(cwd, ["reset", "--soft", base]);
			git(cwd, ["add", "-A"]);
			git(cwd, ["commit", "-m", "feat: 001-add-csv-export-endpoint-reports-service — full spec-kit lifecycle"]);
		}

		// T052 — the mock child obeys the checkpoint directive exactly as a real
		// child session's tool calls would (FR-010; stage-contracts rule 5):
		// stage the artifact and commit it as a durable checkpoint.
		const cm = prompt.match(/CHECKPOINT-CMD: (.+)/);
		if (cm) execSync(cm[1], { cwd });
	};
}

afterAll(() => {
	for (const d of scratchDirs) rmSync(d, { recursive: true, force: true });
});

describe("spec-build full happy path (T017)", () => {
	it("drives guard → … → commit with no interactive exchanges", async () => {
		const repo = scratchRepo();
		const host = createMockHost({ cwd: repo, onPrompt: happyPathScenario(repo) });

		const stageOrder: string[] = [];
		// T052 — the checkpoints are squashed away by the terminal commit, so the
		// pre-squash history is captured the moment the commit stage starts.
		let logAtCommitStage = "";
		const lifecycle: LifecycleListeners = {
			onStageStart: (stage) => {
				stageOrder.push(stage.name);
				if (stage.name === "commit") {
					logAtCommitStage = git(repo, ["log", "--oneline"]);
				}
			},
		};

		const result = await runWorkflow(host.ctx, {
			workflow: specBuildWorkflow,
			input: "add a CSV export endpoint to the reports service",
			lifecycle,
		});

		expect(result.success).toBe(true);
		expect(result.error ?? "").toBe("");

		const expected = [
			"guard",
			"branch",
			"const-check",
			"specify",
			"clarity-gate",
			"stack",
			"plan",
			"plan-gate",
			"tasks",
			"all-gate",
			"implement",
			"converge",
			"commit",
		];
		// Every expected stage ran, in order (subsequence check tolerates the
		// mode-conditional confirm checkpoints, which never exist unattended).
		let i = 0;
		for (const name of stageOrder) {
			if (name === expected[i]) i += 1;
		}
		expect(i).toBe(expected.length);
		expect(stageOrder.filter((s) => s.endsWith("-confirm"))).toEqual([]);

		// T060 — the all-gate rides the amended dispatch (FR-006):
		// speckit.analyze over spec+plan+tasks, verdict folded deterministically
		// from the analysis report against the default `medium` threshold.
		const analyzeDispatch = host.prompts.find((p) => p.includes("speckit.analyze"));
		expect(analyzeDispatch).toBeDefined();
		expect(analyzeDispatch).toContain("--spec ");
		expect(analyzeDispatch).toContain("--plan ");
		expect(analyzeDispatch).toContain("--tasks ");
		const allVerdictPath = join(repo, ".rpiv", "artifacts", "verdicts", result.runId!, "all__1.json");
		expect(exists(allVerdictPath)).toBe(true);
		const allVerdict = JSON.parse(readFileSync(allVerdictPath, "utf-8")) as Record<string, unknown>;
		expect(allVerdict.gate).toBe("all");
		expect(allVerdict.pass).toBe(true);
		expect(allVerdict.maxSeverity).toBe("medium"); // the run's default threshold, recorded for audit
		expect(allVerdict.findings).toEqual([]);

		// Artifacts landed where the contracts put them.
		const specDir = join(repo, "specs", "001-add-csv-export-endpoint-reports-service");
		expect(exists(join(specDir, "spec.md"))).toBe(true);
		expect(exists(join(specDir, "plan.md"))).toBe(true);
		expect(exists(join(specDir, "tasks.md"))).toBe(true);
		expect(exists(join(specDir, "tech-stack.json"))).toBe(true);

		// The terminal commit landed on the feature branch.
		expect(git(repo, ["branch", "--show-current"])).toBe("001-add-csv-export-endpoint-reports-service");

		// T052 — every non-gate stage except guard/branch checkpointed its
		// artifact on the feature branch during the run (FR-010; stage-contracts
		// rule 5). Captured at commit-stage start, before the squash.
		for (const stage of ["specify", "stack", "plan", "tasks", "implement"]) {
			expect(logAtCommitStage).toContain(`chore(spec-build): checkpoint ${stage}`);
		}
		// constitution existed, so the constitution stage (and its checkpoint) never ran
		expect(logAtCommitStage).not.toContain("checkpoint constitution");
		// guard/branch/const-check and the gates never checkpointed
		for (const stage of ["guard", "branch", "const-check", "clarity-gate", "plan-gate", "all-gate"]) {
			expect(logAtCommitStage).not.toContain(`checkpoint ${stage}`);
		}

		// FR-009 — the terminal commit SQUASHED the checkpoints: the feature
		// branch carries exactly one run commit above the trigger-time baseline,
		// and the trigger-time branch received no run commits.
		const runCommits = git(repo, ["log", "--oneline", "main..HEAD"]);
		expect(runCommits.split("\n")).toHaveLength(1);
		expect(runCommits).toContain("feat: 001-add-csv-export-endpoint-reports-service");
		expect(git(repo, ["log", "--oneline"])).not.toContain("chore(spec-build): checkpoint");
		expect(git(repo, ["log", "--oneline", "main"])).not.toContain("chore(spec-build)");
	}, 60_000);
});

function exists(p: string): boolean {
	try {
		execFileSync("test", ["-f", p]);
		return true;
	} catch {
		return false;
	}
}
