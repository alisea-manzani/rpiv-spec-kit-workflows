/**
 * T047 — Checkpoint-commit helper and crash-resume prompt note (FR-010;
 * contracts/stage-contracts.md rule 5).
 *
 * - Each non-gate stage's completion commits its artifact on the feature
 *   branch (checkpoint-commit helper).
 * - The prompt builder appends the reconciliation note ONLY when the run
 *   trail for the run id contains failed/aborted rows; the note names the
 *   crashed stage and errMsg, directs dirty-workspace inspection and
 *   .rpiv/artifacts/failures/ consultation.
 * - The note helper fails soft — no note, never halt — when the trail is
 *   missing/unreadable or the run id is undefined.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import {
	buildReconciliationNote,
	checkpointDirective,
	commitCheckpoint,
	findTrailFailures,
} from "../../src/steps/checkpoints.js";

const scratchDirs: string[] = [];
function scratch(): string {
	const dir = mkdtempSync(join(tmpdir(), "spec-build-checkpoints-"));
	scratchDirs.push(dir);
	return dir;
}
afterAll(() => {
	for (const d of scratchDirs) rmSync(d, { recursive: true, force: true });
});

function git(cwd: string, args: string[]): string {
	return execFileSync("git", args, { cwd, encoding: "utf-8" }).trim();
}

function gitRepoWithBranch(): string {
	const dir = scratch();
	git(dir, ["init", "-b", "main"]);
	git(dir, ["config", "user.email", "test@localhost"]);
	git(dir, ["config", "user.name", "Test"]);
	writeFileSync(join(dir, "README.md"), "# x\n");
	git(dir, ["add", "."]);
	git(dir, ["commit", "-m", "init"]);
	git(dir, ["checkout", "-b", "001-feature"]);
	return dir;
}

function writeTrail(repo: string, runId: string, rows: unknown[]): void {
	const dir = join(repo, ".rpiv", "workflows", "runs");
	mkdirSync(dir, { recursive: true });
	writeFileSync(join(dir, `${runId}.jsonl`), rows.map((r) => JSON.stringify(r)).join("\n") + "\n");
}

describe("commitCheckpoint (T047)", () => {
	it("commits the stage's artifact on the feature branch", async () => {
		const repo = gitRepoWithBranch();
		mkdirSync(join(repo, "specs", "001-feature"), { recursive: true });
		writeFileSync(join(repo, "specs", "001-feature", "spec.md"), "# Spec\n");
		const r = await commitCheckpoint(repo, "specify", ["specs/001-feature/spec.md"]);
		expect(r.ok).toBe(true);
		const log = git(repo, ["log", "--oneline"]);
		expect(log).toContain("specify");
		expect(git(repo, ["branch", "--show-current"])).toBe("001-feature");
	});

	it("reports failure when git fails (loud, never silent)", async () => {
		const dir = scratch(); // not a git repo
		const r = await commitCheckpoint(dir, "specify", ["specs/x/spec.md"]);
		expect(r.ok).toBe(false);
		if (r.ok) return;
		expect(r.error.length).toBeGreaterThan(0);
	});

	it("treats an unchanged artifact as a no-op success (nothing to commit is not a failure)", async () => {
		const repo = gitRepoWithBranch();
		// Commit spec.md first; checkpointing the unchanged file again is a no-op.
		mkdirSync(join(repo, "specs", "001-feature"), { recursive: true });
		writeFileSync(join(repo, "specs", "001-feature", "spec.md"), "# Spec\n");
		git(repo, ["add", "."]);
		git(repo, ["commit", "-m", "spec"]);
		// spec.md is already committed by init; checkpointing it again stages nothing.
		const r = await commitCheckpoint(repo, "specify", ["specs/001-feature/spec.md"]);
		expect(r.ok).toBe(true);
	});
});

describe("checkpointDirective (T052)", () => {
	it("emits a parseable CHECKPOINT-CMD line naming the stage and the add spec", () => {
		const d = checkpointDirective("specify", "specs/001-feature/spec.md");
		expect(d).toContain("CHECKPOINT-CMD: git add specs/001-feature/spec.md");
		expect(d).toContain("chore(spec-build): checkpoint specify");
		expect(d).toMatch(/CHECKPOINT-CMD: (.+)/);
	});

	it("skips the commit when nothing is staged (no-op checkpoint, never a failure)", () => {
		const d = checkpointDirective("implement", "-A");
		expect(d).toContain("git diff --cached --quiet ||");
		expect(d).toContain("git add -A");
	});

	it("states that the terminal commit squashes the checkpoints", () => {
		const d = checkpointDirective("tasks", "specs/001-feature/tasks.md");
		expect(d.toLowerCase()).toContain("squash");
	});
});

describe("findTrailFailures (T047)", () => {
	it("returns failed/aborted rows with stage and errMsg", () => {
		const repo = scratch();
		writeTrail(repo, "2026-12-06_21-30-00-ab12", [
			{ runId: "2026-12-06_21-30-00-ab12", workflow: "spec-build", input: "x", ts: "t", v: 3 },
			{ stageNumber: 1, stage: "guard", status: "completed", ts: "t" },
			{ stageNumber: 2, stage: "implement", status: "failed", ts: "t", errMsg: "tool timeout" },
			{ stageNumber: 3, stage: "converge", status: "aborted", ts: "t" },
		]);
		const failures = findTrailFailures(join(repo, ".rpiv", "workflows", "runs", "2026-12-06_21-30-00-ab12.jsonl"));
		expect(failures).toEqual([
			{ stage: "implement", errMsg: "tool timeout" },
			{ stage: "converge", errMsg: undefined },
		]);
	});

	it("fails soft — undefined — when the trail is missing or unreadable", () => {
		const repo = scratch();
		expect(findTrailFailures(join(repo, ".rpiv", "workflows", "runs", "nope.jsonl"))).toBeUndefined();
		writeTrail(repo, "2026-12-06_21-30-00-ab12", [{ stageNumber: 1, stage: "guard", status: "completed" }]);
		expect(findTrailFailures(join(repo, ".rpiv", "workflows", "runs", "2026-12-06_21-30-00-ab12.jsonl"))).toEqual([]);
	});
});

describe("buildReconciliationNote (T047)", () => {
	it("names the crashed stage and errMsg when failed/aborted rows exist", () => {
		const repo = scratch();
		writeTrail(repo, "2026-12-06_21-30-00-ab12", [
			{ stageNumber: 1, stage: "implement", status: "failed", ts: "t", errMsg: "tool timeout" },
		]);
		const note = buildReconciliationNote(repo, "2026-12-06_21-30-00-ab12");
		expect(note).toBeDefined();
		if (!note) return;
		expect(note).toContain("implement");
		expect(note).toContain("tool timeout");
		expect(note).toContain(".rpiv/artifacts/failures/");
		expect(note.toLowerCase()).toContain("working tree");
	});

	it("adds no note when the trail has no failed/aborted rows", () => {
		const repo = scratch();
		writeTrail(repo, "2026-12-06_21-30-00-ab12", [{ stageNumber: 1, stage: "guard", status: "completed", ts: "t" }]);
		expect(buildReconciliationNote(repo, "2026-12-06_21-30-00-ab12")).toBeUndefined();
	});

	it("fails soft — no note, never a throw — on a missing trail or undefined run id", () => {
		const repo = scratch();
		expect(buildReconciliationNote(repo, "2026-12-06_21-30-00-missing")).toBeUndefined();
		expect(buildReconciliationNote(repo, undefined)).toBeUndefined();
	});
});
