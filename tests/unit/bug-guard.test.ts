/**
 * 002 T024 — per-bug guard tests (data-model §1 Bug Run status rules, §7
 * GuardVerdict; FR-012): same-slug refusal naming the blocking run, cross-slug
 * independence, the `(workflow === "spec-bug", bugSlug)` scan key reusing
 * `scanActiveRuns`, and terminal statuses never blocking.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { checkBugRunGuard } from "../../src/steps/bug-guard.js";
import { scanActiveRuns } from "../../src/steps/guard.js";
import { deriveRunStatusFromRows } from "../../src/schemas/run-guard.js";

const scratchDirs: string[] = [];
function repo(): string {
	const dir = mkdtempSync(join(tmpdir(), "bug-guard-"));
	scratchDirs.push(dir);
	return dir;
}
afterAll(() => {
	for (const d of scratchDirs) rmSync(d, { recursive: true, force: true });
});

/** Seed a spec-bug run trail: header + guard row (+ optional terminal row). */
function seedRun(root: string, runId: string, bugSlug: string, terminal?: "completed" | "halted"): void {
	const runsDir = join(root, ".rpiv", "workflows", "runs");
	mkdirSync(runsDir, { recursive: true });
	const rows: unknown[] = [
		{
			type: "header",
			runId,
			workflow: "spec-bug",
			input: `bug report --slug ${bugSlug}`,
			ts: "2026-12-07T00:00:00.000Z",
		},
		{
			type: "stage",
			stage: "guard",
			status: "completed",
			runId,
			output: { data: { allow: true, bugSlug, bugDirectory: `.specify/bugs/${bugSlug}/` } },
		},
	];
	if (terminal === "completed") {
		rows.push({ type: "stage", stage: "commit", status: "completed", runId });
	} else if (terminal === "halted") {
		rows.push({ type: "stage", stage: "assess", status: "failed", runId, errMsg: "crashed" });
	}
	writeFileSync(join(runsDir, `${runId}.jsonl`), `${rows.map((r) => JSON.stringify(r)).join("\n")}\n`);
}

describe("checkBugRunGuard (T024)", () => {
	it("refuses a second run for a slug with an active run, reporting the blocking run's id", () => {
		const root = repo();
		seedRun(root, "2026-12-07_10-00-00-aaaa", "alpha");
		const verdict = checkBugRunGuard("alpha", root);
		expect(verdict.allow).toBe(false);
		expect(verdict.blockingRunId).toBe("2026-12-07_10-00-00-aaaa");
		expect(verdict.reason).toContain("2026-12-07_10-00-00-aaaa");
		expect(verdict.bugSlug).toBe("alpha");
	});

	it("independence: other slugs are unaffected", () => {
		const root = repo();
		seedRun(root, "2026-12-07_10-00-00-aaaa", "alpha");
		expect(checkBugRunGuard("beta", root).allow).toBe(true);
	});

	it("terminal statuses never block (completed and halted runs)", () => {
		const root = repo();
		seedRun(root, "2026-12-07_10-00-00-bbbb", "alpha", "completed");
		seedRun(root, "2026-12-07_11-00-00-cccc", "alpha", "halted");
		expect(checkBugRunGuard("alpha", root).allow).toBe(true);
	});

	it("allows a fresh slug with no runs at all", () => {
		expect(checkBugRunGuard("fresh", repo()).allow).toBe(true);
	});
});

describe("scanActiveRuns key (T024; data-model §7)", () => {
	it('keys on (workflow === "spec-bug", bugSlug) and projects the slug', () => {
		const root = repo();
		seedRun(root, "2026-12-07_10-00-00-aaaa", "alpha");
		seedRun(root, "2026-12-07_10-00-00-bbbb", "beta", "completed");
		const runs = scanActiveRuns(join(root, ".rpiv", "workflows", "runs"), "spec-bug");
		expect(runs.map((r) => r.bugSlug).sort()).toEqual(["alpha", "beta"]);
		expect(runs.find((r) => r.bugSlug === "alpha")?.status).toBe("active");
		expect(runs.find((r) => r.bugSlug === "beta")?.status).toBe("completed");
	});

	it("ignores spec-build trails under the spec-bug scan key", () => {
		const root = repo();
		const runsDir = join(root, ".rpiv", "workflows", "runs");
		mkdirSync(runsDir, { recursive: true });
		writeFileSync(
			join(runsDir, "2026-12-07_09-00-00-dddd.jsonl"),
			`${JSON.stringify({ type: "header", runId: "2026-12-07_09-00-00-dddd", workflow: "spec-build" })}\n`,
		);
		expect(scanActiveRuns(runsDir, "spec-bug")).toEqual([]);
	});
});

describe("status derivation: the not-a-bug terminal (additive 002 extension)", () => {
	it("derives completed from a completed `report` row (spec-bug's not-a-bug terminal)", () => {
		const rows = [{ stage: "report", status: "completed" }];
		expect(deriveRunStatusFromRows(rows)).toBe("completed");
	});
	it("keeps the sibling behavior: only `commit` completed for spec-build", () => {
		expect(deriveRunStatusFromRows([{ stage: "guard", status: "completed" }])).toBe("active");
	});
});
