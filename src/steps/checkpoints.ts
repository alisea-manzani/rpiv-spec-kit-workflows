/**
 * Checkpoint-commit helper + crash-resume reconciliation note (T048;
 * FR-010; contracts/stage-contracts.md rule 5).
 *
 * - Every non-gate stage except `guard` and `branch` commits its artifact on
 *   the feature branch upon completion as a durable checkpoint (the terminal
 *   `commit` stage squashes the checkpoints — it does not checkpoint itself).
 * - Resume stays runner-native — no custom artifact-diff pass. To cover
 *   mid-stage crash drift, prompt dispatches re-entered after a crash receive
 *   a reconciliation note: the trail scan (`.rpiv/workflows/runs/<runId>.jsonl`
 *   for `failed`/`aborted` rows) fails SOFT — no note, never a halt — when the
 *   trail is missing/unreadable or the run id is unknown.
 */
import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import type { TrailRow } from "../schemas/run-guard.js";

const execFileAsync = promisify(execFile);

export interface TrailFailure {
	stage: string;
	errMsg: string | undefined;
}

/**
 * Commit one stage's artifacts as a durable checkpoint on the current branch.
 * A checkpoint with nothing to commit is a no-op success (an unchanged
 * artifact has nothing new to make durable); real git failures are loud —
 * the caller decides policy; the helper never swallows.
 */
export async function commitCheckpoint(
	cwd: string,
	stage: string,
	paths: readonly string[],
	/** 002 T016 — additive: override the checkpoint message (spec-bug names the slug). */
	message?: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
	try {
		if (paths.length > 0) {
			await execFileAsync("git", ["add", "--", ...paths], { cwd });
		}
		try {
			await execFileAsync("git", ["commit", "-m", message ?? `chore(spec-build): checkpoint ${stage}`], { cwd });
		} catch (commitErr) {
			// "nothing to commit" is a legitimate no-op: the artifact is already
			// durable. Anything else (not a repo, hooks, locks) stays loud.
			const nothingStaged = await execFileAsync("git", ["diff", "--cached", "--quiet"], { cwd }).then(
				() => true, // exit 0 — no staged changes
				() => false,
			);
			if (nothingStaged) return { ok: true };
			return { ok: false, error: commitErr instanceof Error ? commitErr.message : String(commitErr) };
		}
		return { ok: true };
	} catch (err) {
		return { ok: false, error: err instanceof Error ? err.message : String(err) };
	}
}

/**
 * The checkpoint directive appended to every non-gate stage's dispatch prompt
 * (FR-010; contracts/stage-contracts.md rule 5): the dispatched agent commits
 * its artifact on the feature branch upon completion, as a durable checkpoint
 * the terminal commit stage squashes. The command skips the commit when
 * nothing is staged (an unchanged artifact is a no-op, never a failure).
 * The `CHECKPOINT-CMD:` line is the machine-parseable form the deterministic
 * test host executes verbatim.
 */
export function checkpointDirective(stage: string, addSpec: string): string {
	return (
		`CHECKPOINT (FR-010): on completion, commit your artifact(s) as a durable checkpoint on the ` +
		`feature branch — the terminal commit stage squashes the run's checkpoint commits into one ` +
		`structured commit; a checkpoint with no changes is a no-op.\n` +
		`CHECKPOINT-CMD: git add ${addSpec} && (git diff --cached --quiet || git commit -m "chore(spec-build): checkpoint ${stage}")`
	);
}

/**
 * Scan a run trail for `failed`/`aborted` stage rows. Returns `undefined`
 * when the trail is missing or unreadable (fail-soft — the reconciliation
 * note is advisory, never a halt condition).
 */
export function findTrailFailures(trailPath: string): TrailFailure[] | undefined {
	let content: string;
	try {
		content = readFileSync(trailPath, "utf-8");
	} catch {
		return undefined;
	}
	const failures: TrailFailure[] = [];
	for (const line of content.split("\n")) {
		const trimmed = line.trim();
		if (!trimmed) continue;
		let row: TrailRow;
		try {
			row = JSON.parse(trimmed) as TrailRow;
		} catch {
			return undefined; // malformed trail — fail soft, no note
		}
		if (row.status === "failed" || row.status === "aborted") {
			failures.push({ stage: String(row.stage ?? "unknown"), errMsg: row.errMsg });
		}
	}
	return failures;
}

/**
 * Build the crash-resume reconciliation note for a run, or `undefined` when
 * no crash is recorded (clean trail, missing trail, or undefined run id).
 * The note names the crashed stage(s) and errMsg, and directs the re-entered
 * agent to inspect the working tree for the crashed attempt's partial edits
 * before deciding anew.
 */
export function buildReconciliationNote(cwd: string, runId: string | undefined): string | undefined {
	if (!runId) return undefined;
	const trailPath = join(cwd, ".rpiv", "workflows", "runs", `${runId}.jsonl`);
	const failures = findTrailFailures(trailPath);
	if (!failures || failures.length === 0) return undefined;
	const named = failures.map((f) => `${f.stage}${f.errMsg ? ` (${f.errMsg})` : ""}`).join(", ");
	return (
		`CRASH-RECONCILIATION: this run had failed/aborted stage attempts — ${named}. ` +
		`Before deciding anew, inspect the working tree for the crashed attempt's uncommitted or ` +
		`partial changes and reconcile them; consult .rpiv/artifacts/failures/ for failure memos.`
	);
}

/** Resolve the trail path for a run id under a repo root (exported for tests/wiring). */
export function trailPathFor(cwd: string, runId: string): string {
	return join(cwd, ".rpiv", "workflows", "runs", `${runId}.jsonl`);
}
