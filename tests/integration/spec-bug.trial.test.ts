/**
 * 002 T032 — SC-005 trial (quickstart.md Scenario 9): ≥10 representative
 * historical-style bug reports run UNATTENDED against scratch copies; the
 * selection is recorded with results so the trial is repeatable. Expected:
 * ≥ 8 reach a verified, committed state with no manual stage invocation;
 * "not a bug" outcomes count as successes per the spec's Assumptions.
 *
 * This is the deterministic (mock-host) rehearsal of the trial. Its record is
 * TEST OUTPUT, so it is written to .rpiv/artifacts/trials/ (never docs/),
 * one timestamped file per run carrying the workflow version — it must not
 * clobber the hand-edited live-trial record in docs/spec-bug-trial.md
 * (T040). The live scratch-project run remains the manual validation step
 * recorded in docs/spec-bug-trial.md.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { runWorkflow } from "@juicesharp/rpiv-workflow";
import { SPEC_BUG_WORKFLOW_VERSION, default as specBugWorkflow } from "../../src/workflows/spec-bug.js";
import { createMockHost } from "./helpers/mock-host.js";

const scratchDirs: string[] = [];
function git(cwd: string, args: string[]): string {
	return execFileSync("git", args, { cwd, encoding: "utf-8" }).trim();
}
function scratchRepo(): string {
	const dir = mkdtempSync(join(tmpdir(), "spec-bug-trial-"));
	scratchDirs.push(dir);
	git(dir, ["init", "-b", "main"]);
	git(dir, ["config", "user.email", "test@localhost"]);
	git(dir, ["config", "user.name", "Test"]);
	writeFileSync(join(dir, "README.md"), "# scratch\n");
	mkdirSync(join(dir, "src"), { recursive: true });
	writeFileSync(join(dir, "src", "app.ts"), "export const run = (x: number) => x;\n");
	mkdirSync(join(dir, ".specify", "memory"), { recursive: true });
	writeFileSync(join(dir, ".specify", "memory", "constitution.md"), "# Constitution\n\nRatified.\n");
	git(dir, ["add", "."]);
	git(dir, ["commit", "-m", "init"]);
	return dir;
}
afterAll(() => {
	for (const d of scratchDirs) rmSync(d, { recursive: true, force: true });
});

interface Brief {
	id: string;
	input: string;
	/** What the mock agents do for this brief. */
	verdict: "valid" | "invalid";
	/** Rounds of verification before the fix holds (1 = clean). */
	rounds?: number;
	/** When true, the assess skill early-exits (no assessment.md). */
	unsupported?: boolean;
}

/** The recorded selection (docs/spec-bug-trial.md mirrors this list). */
const SELECTION: Brief[] = [
	{
		id: "B01",
		input: "the csv exporter emits rows in reverse order after the pagination patch landed",
		verdict: "valid",
	},
	{
		id: "B02",
		input: "login form submits twice when the enter key is held down on the sign-in page",
		verdict: "valid",
	},
	{ id: "B03", input: "the /health endpoint reports unhealthy although every dependency is up", verdict: "valid" },
	{
		id: "B04",
		input: "date filter drops the end date from inclusive range queries in the report view",
		verdict: "valid",
	},
	{
		id: "B05",
		input: "retry helper swallows the original error and reports a generic failure instead",
		verdict: "valid",
	},
	{ id: "B06", input: "the sitemap generator omits locale-prefixed routes from the published index", verdict: "valid" },
	{
		id: "B07",
		input: "the export endpoint returns rows in reverse order — it is documented that way",
		verdict: "invalid",
	},
	{
		id: "B08",
		input: "dark mode toggle resets on reload — this is the documented session behavior",
		verdict: "invalid",
	},
	{
		id: "B09",
		input: "the importer double-counts rows when a file is re-uploaded after a failure",
		verdict: "valid",
		rounds: 2,
	},
	{ id: "B10", input: "asdf qwerty zxcv ping pong nonsense bytes 42", verdict: "valid", unsupported: true },
];

function briefScenario(repo: string, brief: Brief) {
	let round = 0;
	return (prompt: string) => {
		const slug = prompt.match(/--slug ([a-z0-9-]+)/)?.[1] ?? brief.id.toLowerCase();
		const bugDir = join(repo, ".specify", "bugs", slug);
		const write = (abs: string, content: string) => {
			mkdirSync(dirname(abs), { recursive: true });
			writeFileSync(abs, content);
		};
		if (brief.unsupported && prompt.includes("speckit.bug.assess")) return; // early exit
		if (prompt.includes("speckit.bug.assess")) {
			write(
				join(bugDir, "assessment.md"),
				`# Assessment\n\n- **Slug**: ${slug}\n- **Verdict**: ${brief.verdict}\n- **Severity**: high\n\n## Symptom\n\nObserved behavior diverges from the documented one.\n`,
			);
			return;
		}
		if (prompt.includes("speckit.bug.fix")) {
			write(join(repo, "src", "app.ts"), "// repaired\n");
			write(
				join(bugDir, "fix.md"),
				`# Fix\n\n- **Slug**: ${slug}\n- **Status**: applied\n\n## Deviations from Assessment\n\n(empty)\n`,
			);
			return;
		}
		if (prompt.includes("speckit.bug.test")) {
			round++;
			const hold = round >= (brief.rounds ?? 1);
			write(
				join(bugDir, "test.md"),
				`# Verification\n\n- **Slug**: ${slug}\n- **Result**: ${hold ? "verified" : "partial"}\n\n## Checks Performed\n\n| Check | Command | Result | Notes |\n| --- | --- | --- | --- |\n| Reproduction (post-fix) | npm run repro | pass | n |\n`,
			);
			return;
		}
		if (prompt.includes("/skill:commit")) {
			git(repo, ["add", "-A"]);
			git(repo, ["commit", "-m", `fix(${slug}): restore documented behavior`]);
		}
	};
}

describe("SC-005 trial (T032): ≥8 of 10 representative briefs reach a committed state", () => {
	it("runs the recorded selection unattended and meets the bar", async () => {
		const results: Array<{ id: string; outcome: string; success: boolean }> = [];
		for (const brief of SELECTION) {
			const repo = scratchRepo();
			const host = createMockHost({ cwd: repo, onPrompt: briefScenario(repo, brief) });
			const result = await runWorkflow(host.ctx, {
				workflow: specBugWorkflow,
				input: `${brief.input} --slug ${brief.id.toLowerCase()}`,
			});
			// Success = verified commit OR the not-a-bug terminal report; an
			// unsupported loud fail is NOT a success (the spec's Assumptions
			// count not-a-bug outcomes only).
			let outcome = "halted";
			if (result.success) {
				const verdictDir = join(repo, ".rpiv", "artifacts", "verdicts", result.runId!);
				const triage = JSON.parse(readFileSync(join(verdictDir, "triage.json"), "utf-8")) as { outcome: string };
				outcome = triage.outcome === "not-a-bug" ? "not-a-bug (report)" : "committed";
			} else {
				outcome = brief.unsupported ? "unsupported (loud fail)" : "halted";
			}
			results.push({ id: brief.id, outcome, success: result.success || outcome.startsWith("not-a-bug") });
		}
		const successes = results.filter((r) => r.outcome === "committed" || r.outcome.startsWith("not-a-bug")).length;
		expect(successes).toBeGreaterThanOrEqual(8);
		// Record the selection with its results for repeatability. This is test
		// output: it goes to .rpiv/artifacts/trials/ under a per-run timestamped
		// filename (T040) — docs/spec-bug-trial.md is the hand-edited live record
		// and MUST NOT be touched by the gate suite.
		const stamp = new Date().toISOString().replace(/[:]/g, "-").slice(0, 19);
		const trialsDir = new URL("../../.rpiv/artifacts/trials/", import.meta.url);
		mkdirSync(trialsDir, { recursive: true });
		const recordPath = new URL(`spec-bug-rehearsal-${stamp}.md`, trialsDir);
		const record = [
			"# SC-005 Mock-Host Rehearsal Record — spec-bug (T032)",
			"",
			`Generated by tests/integration/spec-bug.trial.test.ts on ${stamp}Z`,
			`against spec-bug workflow v${SPEC_BUG_WORKFLOW_VERSION}.`,
			"",
			`Deterministic mock-host rehearsal of quickstart Scenario 9 (${SELECTION.length} briefs, unattended).`,
			`Successes: ${successes}/${SELECTION.length} (bar: ≥ 8; not-a-bug outcomes count per the spec's Assumptions).`,
			"",
			"| Brief | Report | Expected path | Outcome |",
			"| ----- | ------ | ------------- | ------- |",
			...SELECTION.map(
				(b, i) =>
					`| ${b.id} | ${b.input.slice(0, 60)}… | ${b.unsupported ? "unsupported" : b.verdict === "invalid" ? "not-a-bug" : "verified commit"} | ${results[i]?.outcome} |`,
			),
			"",
			"The LIVE scratch-project run of this selection (and the quickstart Scenarios 1–8 manual pass)",
			"remains scheduled post-implementation validation, recorded in docs/spec-bug-trial.md;",
			"this artifact makes the mock selection repeatable.",
			"",
		].join("\n");
		writeFileSync(recordPath, record);
	}, 300_000);
});
