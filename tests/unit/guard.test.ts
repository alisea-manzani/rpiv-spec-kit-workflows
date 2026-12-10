/**
 * T014 — Guard input parsing and rejection rules (contracts/workflow-input.md;
 * data-model.md §1 Run.featureDirectory validation rule).
 */
import { mkdirSync, mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { parseWorkflowInput, scanActiveRuns } from "../../src/steps/guard.js";
import { deriveRunStatusFromRows, type TrailRow } from "../../src/schemas/run-guard.js";

const scratchDirs: string[] = [];
function scratchRepo(): string {
	const dir = mkdtempSync(join(tmpdir(), "spec-build-guard-"));
	scratchDirs.push(dir);
	mkdirSync(join(dir, "specs"), { recursive: true });
	return dir;
}
afterAll(() => {
	for (const d of scratchDirs) rmSync(d, { recursive: true, force: true });
});

const BRIEF = "add a CSV export endpoint to the reports service";

describe("parseWorkflowInput (T014)", () => {
	it("parses a plain description in the default unattended mode", () => {
		const repo = scratchRepo();
		const r = parseWorkflowInput(BRIEF, { repoRoot: repo });
		expect(r.ok).toBe(true);
		if (!r.ok) return;
		expect(r.description).toBe(BRIEF);
		expect(r.mode).toBe("unattended");
		expect(r.featureSlug).toBe("add-csv-export-endpoint-reports-service"); // meaningful words only (stopwords skipped)
		expect(r.featureDirectory).toBe("specs/001-add-csv-export-endpoint-reports-service");
		expect(r.sequence).toBe(1);
	});

	it("honors a trailing --confirm token as confirmation mode", () => {
		const repo = scratchRepo();
		const r = parseWorkflowInput(`${BRIEF} --confirm`, { repoRoot: repo });
		expect(r.ok).toBe(true);
		if (!r.ok) return;
		expect(r.mode).toBe("confirm");
		expect(r.description).toBe(BRIEF); // token removed from description
	});

	it("honors a leading --confirm token", () => {
		const repo = scratchRepo();
		const r = parseWorkflowInput(`--confirm ${BRIEF}`, { repoRoot: repo });
		expect(r.ok).toBe(true);
		if (!r.ok) return;
		expect(r.mode).toBe("confirm");
	});

	it("does NOT treat a mid-description --confirm as a mode switch", () => {
		const repo = scratchRepo();
		const r = parseWorkflowInput(`build a --confirm dialog for the export button`, {
			repoRoot: repo,
		});
		expect(r.ok).toBe(true);
		if (!r.ok) return;
		expect(r.mode).toBe("unattended");
		expect(r.description).toContain("--confirm");
	});

	it("removes a trailing --name <slug> token pair and keeps it out of the description", () => {
		const repo = scratchRepo();
		const r = parseWorkflowInput(`${BRIEF} --name my-run`, { repoRoot: repo });
		expect(r.ok).toBe(true);
		if (!r.ok) return;
		expect(r.description).toBe(BRIEF);
		expect(r.mode).toBe("unattended");
	});

	it("slug: lowercases, kebab-cases, collapses and trims hyphens", () => {
		const repo = scratchRepo();
		const r = parseWorkflowInput("Fix   the  USER__Login  Flow!!", { repoRoot: repo });
		expect(r.ok).toBe(true);
		if (!r.ok) return;
		expect(r.featureSlug).toBe("fix-user-login-flow"); // "the" is a stopword
		expect(r.featureSlug).toMatch(/^[a-z0-9][a-z0-9-]*$/);
	});

	it("slug: truncates at a word boundary to <= 63 chars", () => {
		const repo = scratchRepo();
		const r = parseWorkflowInput("alpha beta gamma delta epsilon zeta eta theta iota kappa", {
			repoRoot: repo,
		});
		expect(r.ok).toBe(true);
		if (!r.ok) return;
		expect(r.featureSlug.length).toBeLessThanOrEqual(63);
		expect(r.featureSlug).toMatch(/^[a-z0-9][a-z0-9-]*$/);
		// first 6 words only: alpha beta gamma delta epsilon zeta
		expect(r.featureSlug).toBe("alpha-beta-gamma-delta-epsilon-zeta");
	});

	it("halts on an empty description with an actionable message", () => {
		const repo = scratchRepo();
		const r = parseWorkflowInput("   ", { repoRoot: repo });
		expect(r.ok).toBe(false);
		if (r.ok) return;
		expect(r.reason).toContain("feature description is empty");
	});

	it("halts on a description shorter than 12 non-space characters", () => {
		const repo = scratchRepo();
		const r = parseWorkflowInput("x", { repoRoot: repo });
		expect(r.ok).toBe(false);
		if (r.ok) return;
		expect(r.reason).toMatch(/12 non-space/);
	});

	it("allocates the next free three-digit sequence", () => {
		const repo = scratchRepo();
		mkdirSync(join(repo, "specs", "001-csv-export"), { recursive: true });
		mkdirSync(join(repo, "specs", "002-dark-mode"), { recursive: true });
		const r = parseWorkflowInput(BRIEF, { repoRoot: repo });
		expect(r.ok).toBe(true);
		if (!r.ok) return;
		expect(r.sequence).toBe(3);
		expect(r.featureDirectory).toBe("specs/003-add-csv-export-endpoint-reports-service");
	});

	it("reuses the sequence of a terminal run for the same slug", () => {
		const repo = scratchRepo();
		mkdirSync(join(repo, "specs", "004-add-csv-export-endpoint-reports-service"), { recursive: true });
		const r = parseWorkflowInput(BRIEF, { repoRoot: repo });
		expect(r.ok).toBe(true);
		if (!r.ok) return;
		expect(r.sequence).toBe(4);
		expect(r.featureDirectory).toBe("specs/004-add-csv-export-endpoint-reports-service");
	});

	it("halts when the feature directory resolves outside the repository root", () => {
		const repo = scratchRepo();
		const outside = mkdtempSync(join(tmpdir(), "spec-build-outside-"));
		scratchDirs.push(outside);
		const r = parseWorkflowInput(BRIEF, { repoRoot: repo, specsDir: join(outside, "specs") });
		expect(r.ok).toBe(false);
		if (r.ok) return;
		expect(r.reason).toContain("outside the repository root");
	});
});

// ---------------------------------------------------------------------------
// Explicit slug override + stopword-skipping inference (contracts/
// workflow-input.md — trigger syntax `[--slug <slug>]` and the meaningful-
// words rule).
// ---------------------------------------------------------------------------

describe("parseWorkflowInput — slug override and inference", () => {
	it("an explicit slug= token wins and is stripped from the description", () => {
		const repo = scratchRepo();
		const r = parseWorkflowInput("slug=spec-bug-workflow I'd like you to build a bug-fix workflow", {
			repoRoot: repo,
		});
		expect(r.ok).toBe(true);
		if (!r.ok) return;
		expect(r.featureSlug).toBe("spec-bug-workflow");
		expect(r.featureDirectory).toBe("specs/001-spec-bug-workflow");
		// The token never leaks into the description piped to the start stage.
		expect(r.description).toBe("I'd like you to build a bug-fix workflow");
		expect(r.description).not.toContain("slug=");
	});

	it("honors the --slug <value> and --slug=<value> forms anywhere in the argument", () => {
		const repo = scratchRepo();
		for (const raw of [
			"add user avatars --slug user-avatars",
			"add user avatars --slug=user-avatars please",
			"--slug user-avatars add user avatars",
		]) {
			const r = parseWorkflowInput(raw, { repoRoot: repo });
			expect(r.ok).toBe(true);
			if (!r.ok) return;
			expect(r.featureSlug).toBe("user-avatars");
			expect(r.description).not.toContain("--slug");
			expect(r.description).not.toContain("user-avatars");
		}
	});

	it("drops a leading numeric segment from the explicit slug (NNN belongs to the allocator)", () => {
		const repo = scratchRepo();
		const r = parseWorkflowInput("slug=002-spec-bug-workflow build the bug-fix workflow", { repoRoot: repo });
		expect(r.ok).toBe(true);
		if (!r.ok) return;
		expect(r.featureSlug).toBe("spec-bug-workflow");
		// Never double-numbering the user's embedded prefix.
		expect(r.featureDirectory).toBe("specs/001-spec-bug-workflow");
	});

	it("halts with an actionable message on a slug-only numeric override", () => {
		const repo = scratchRepo();
		const r = parseWorkflowInput("slug=002 build the bug-fix workflow", { repoRoot: repo });
		expect(r.ok).toBe(false);
		if (r.ok) return;
		expect(r.reason).toContain("002");
		expect(r.reason).toContain("slug=");
	});

	it("inference skips filler words: polite openers never reach the slug", () => {
		const repo = scratchRepo();
		const r = parseWorkflowInput("I'd like you to build a bug-fix workflow", { repoRoot: repo });
		expect(r.ok).toBe(true);
		if (!r.ok) return;
		expect(r.featureSlug).toBe("build-bug-fix-workflow");

		const r2 = parseWorkflowInput("please add CSV export to the reports service", { repoRoot: repo });
		expect(r2.ok).toBe(true);
		if (!r2.ok) return;
		expect(r2.featureSlug).toBe("add-csv-export-reports-service");
	});

	it("halts when every description word is filler (no meaningful slug derivable)", () => {
		const repo = scratchRepo();
		const r = parseWorkflowInput("I'd like you to want it please", { repoRoot: repo });
		expect(r.ok).toBe(false);
		if (r.ok) return;
		expect(r.reason).toContain("could not derive a feature slug");
	});
});

// ---------------------------------------------------------------------------
// T056 — `--max-severity` trigger token (contracts/workflow-input.md;
// FR-006; gate-verdict.schema.md All-gate special case): leading/trailing
// positions only (mirrors `--confirm`), value stripped from the description,
// default `medium`, invalid value halts loudly naming the offending token.
// ---------------------------------------------------------------------------

describe("parseWorkflowInput — --max-severity token (T056)", () => {
	it("defaults maxSeverity to medium when the token is absent", () => {
		const repo = scratchRepo();
		const r = parseWorkflowInput(BRIEF, { repoRoot: repo });
		expect(r.ok).toBe(true);
		if (!r.ok) return;
		expect(r.maxSeverity).toBe("medium");
	});

	it("honors a trailing --max-severity <level> and strips it from the description", () => {
		const repo = scratchRepo();
		const r = parseWorkflowInput(`${BRIEF} --max-severity high`, { repoRoot: repo });
		expect(r.ok).toBe(true);
		if (!r.ok) return;
		expect(r.maxSeverity).toBe("high");
		expect(r.description).toBe(BRIEF);
		expect(r.description).not.toContain("--max-severity");
		expect(r.description).not.toContain("high");
	});

	it("honors a leading --max-severity <level> token", () => {
		const repo = scratchRepo();
		const r = parseWorkflowInput(`--max-severity critical ${BRIEF}`, { repoRoot: repo });
		expect(r.ok).toBe(true);
		if (!r.ok) return;
		expect(r.maxSeverity).toBe("critical");
		expect(r.description).toBe(BRIEF);
	});

	it("accepts every threshold value critical|high|medium|low", () => {
		for (const level of ["critical", "high", "medium", "low"]) {
			const repo = scratchRepo();
			const r = parseWorkflowInput(`${BRIEF} --max-severity ${level}`, { repoRoot: repo });
			expect(r.ok).toBe(true);
			if (!r.ok) return;
			expect(r.maxSeverity).toBe(level);
		}
	});

	it("does NOT treat a mid-description --max-severity as the threshold token", () => {
		const repo = scratchRepo();
		const r = parseWorkflowInput(`build a --max-severity dialog for the export button`, { repoRoot: repo });
		expect(r.ok).toBe(true);
		if (!r.ok) return;
		expect(r.maxSeverity).toBe("medium");
		expect(r.description).toContain("--max-severity");
	});

	it("halts loudly naming the offending token on an invalid value", () => {
		const repo = scratchRepo();
		const r = parseWorkflowInput(`${BRIEF} --max-severity severe`, { repoRoot: repo });
		expect(r.ok).toBe(false);
		if (r.ok) return;
		expect(r.reason).toContain("--max-severity");
		expect(r.reason).toContain("severe");
		// The default is NOT silently substituted.
		expect(r.reason).not.toMatch(/default.*medium.*applied/i);
	});

	it("halts on a trailing --max-severity with no value", () => {
		const repo = scratchRepo();
		const r = parseWorkflowInput(`${BRIEF} --max-severity`, { repoRoot: repo });
		expect(r.ok).toBe(false);
		if (r.ok) return;
		expect(r.reason).toContain("--max-severity");
	});

	it("combines with --confirm and the slug override without interference", () => {
		const repo = scratchRepo();
		// slug= is honored anywhere; --max-severity keeps its trailing position.
		const r = parseWorkflowInput(`--confirm ${BRIEF} slug=csv-threshold --max-severity low`, { repoRoot: repo });
		expect(r.ok).toBe(true);
		if (!r.ok) return;
		expect(r.mode).toBe("confirm");
		expect(r.maxSeverity).toBe("low");
		expect(r.featureSlug).toBe("csv-threshold");
		expect(r.description).toBe(BRIEF);
	});
});

describe("scanActiveRuns (FR-015 guard data source)", () => {
	it("returns nothing for a missing runs directory", () => {
		expect(scanActiveRuns("/nonexistent/runs/dir")).toEqual([]);
	});

	it("reads featureDirectory from the guard row and derives status from rows only", () => {
		const repo = scratchRepo();
		const runsDir = join(repo, ".rpiv", "workflows", "runs");
		mkdirSync(runsDir, { recursive: true });
		const header: TrailRow = {
			runId: "2026-12-06_21-30-00-ab12",
			workflow: "spec-build",
			input: BRIEF,
			ts: "2026-12-06T21:30:00.000Z",
			v: 3,
		};
		const guardRow: TrailRow = {
			stageNumber: 1,
			stage: "guard",
			status: "completed",
			ts: "2026-12-06T21:30:01.000Z",
			output: {
				kind: "guard",
				data: { allow: true, featureDirectory: "specs/001-csv-export", featureSlug: "csv-export" },
			},
		};
		writeFileSync(
			join(runsDir, "2026-12-06_21-30-00-ab12.jsonl"),
			[header, guardRow].map((r) => JSON.stringify(r)).join("\n") + "\n",
		);
		const runs = scanActiveRuns(runsDir);
		expect(runs).toHaveLength(1);
		expect(runs[0].runId).toBe("2026-12-06_21-30-00-ab12");
		expect(runs[0].featureDirectory).toBe("specs/001-csv-export");
		expect(runs[0].status).toBe("active");
		expect(deriveRunStatusFromRows([header, guardRow])).toBe("active");
	});

	it("ignores trails of other workflows", () => {
		const repo = scratchRepo();
		const runsDir = join(repo, ".rpiv", "workflows", "runs");
		mkdirSync(runsDir, { recursive: true });
		writeFileSync(
			join(runsDir, "2026-12-06_21-30-00-cd34.jsonl"),
			JSON.stringify({ runId: "2026-12-06_21-30-00-cd34", workflow: "other-flow", input: "x", ts: "t", v: 3 }) + "\n",
		);
		expect(scanActiveRuns(runsDir)).toEqual([]);
	});
});
