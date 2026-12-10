/**
 * T064 — Integration test: injected failing verdict → fix loop →
 * re-judgment → pass. The route carries no app-layer budget detector (the
 * runner's native backward-jump cap is the sole budget — stage-contracts
 * rule 1; research R4 Reversal), so the T029 budget-exhaustion case is
 * superseded: fail edges route to their fix arm unconditionally.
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
	const dir = mkdtempSync(join(tmpdir(), "spec-build-gates-"));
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
const CONVERGE_REPORT_RE = /\.rpiv\/artifacts\/converge\/[^\s"'`]+\/report\.json/;
// T060 — the amended all-gate dispatches speckit.analyze; its JSON report
// feeds the deterministic verdict fold instead of a mock verdict file.
const ANALYZE_REPORT_RE = /\.rpiv\/artifacts\/analyze\/[^\s"'`]+\/report\.json/;
const FEATURE_RE = /specs\/[A-Za-z0-9._-]+/;

interface ScenarioOptions {
	/** clarity verdict failures to inject before passing (default 0). */
	clarityFailures?: number;
}

function scenario(cwd: string, opts: ScenarioOptions = {}) {
	const clarityFailures = opts.clarityFailures ?? 0;
	return (prompt: string) => {
		const write = (abs: string, content: string) => {
			mkdirSync(dirname(abs), { recursive: true });
			writeFileSync(abs, content);
		};
		const fm = prompt.match(FEATURE_RE);
		const featureDir = fm ? join(cwd, fm[0]) : undefined;

		if (prompt.includes("speckit.analyze")) {
			const rm = prompt.match(ANALYZE_REPORT_RE);
			if (rm) {
				write(join(cwd, rm[0]), JSON.stringify({ findings: [] }) + "\n");
			}
			return;
		}

		if (VERDICT_RE.test(prompt)) {
			const vm = prompt.match(VERDICT_RE)!;
			const file = vm[0].split("/").pop()!;
			const gate = file.split("__")[0];
			const attempt = Number(file.split("__")[1].replace(".json", ""));
			const failing = gate === "clarity" && attempt <= clarityFailures;
			write(
				join(cwd, vm[0]),
				JSON.stringify(
					failing
						? {
								gate,
								pass: false,
								rationale: "injected failing verdict",
								findings: [
									{
										severity: "high",
										artifact: "spec",
										detail: "resolve the latency contradiction VERBATIM-42",
									},
								],
								attempt,
							}
						: { gate, pass: true, rationale: "ready", findings: [], attempt },
				) + "\n",
			);
			return;
		}
		if (prompt.includes("speckit.clarify") && featureDir) {
			write(join(featureDir, "spec.md"), "# Spec\n\nClarified: latency expectations resolved.\n");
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
			git(cwd, ["commit", "-m", "feat: gates scenario"]);
		}
	};
}

describe("gate fix loop re-judgment (T064)", () => {
	it("fail → clarify fix loop → re-judgment → pass completes the run", async () => {
		const repo = scratchRepo();
		const host = createMockHost({ cwd: repo, onPrompt: scenario(repo, { clarityFailures: 1 }) });
		const stages: string[] = [];
		const lifecycle: LifecycleListeners = { onStageStart: (s) => void stages.push(s.name) };
		const result = await runWorkflow(host.ctx, {
			workflow: specBuildWorkflow,
			input: "add a CSV export endpoint to the reports service",
			lifecycle,
		});
		expect(result.success).toBe(true);
		// The fix loop actually ran: clarify executed and clarity-gate re-judged.
		expect(stages.filter((s) => s === "clarify")).toHaveLength(1);
		expect(stages.filter((s) => s === "clarity-gate")).toHaveLength(2);
	}, 60_000);
});
