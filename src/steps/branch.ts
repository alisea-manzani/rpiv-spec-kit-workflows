/**
 * Feature-branch derivation/checkout (T019; FR-009; research R8).
 *
 * The branch name derives ONLY from the guard-allocated `<NNN>-<featureSlug>`
 * pair (data-model.md §7 invariant 2) — never from free text. Created /
 * checked out from the trigger-time HEAD at run start; idempotent when the
 * branch exists and matches; halts on git failure so the trigger-time branch
 * never receives run commits.
 */
import { execFile } from "node:child_process";
import { basename } from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

/** Derive the feature branch name from the guard-allocated directory pair. */
export function deriveBranchName(featureDirectory: string): string {
	return basename(featureDirectory);
}

export type CheckoutResult = { ok: true } | { ok: false; error: string };

/**
 * Create/checkout the feature branch from the current HEAD. Idempotent when
 * the branch already exists (checked out or not). Throws-free: git failure
 * comes back as `{ ok: false, error }` — the caller (script stage) turns a
 * failure into a loud halt.
 */
export async function checkoutFeatureBranch(cwd: string, branchName: string): Promise<CheckoutResult> {
	try {
		const { stdout } = await execFileAsync("git", ["branch", "--show-current"], { cwd });
		if (stdout.trim() === branchName) return { ok: true }; // already on it
	} catch (err) {
		return { ok: false, error: err instanceof Error ? err.message : String(err) };
	}
	try {
		// `git checkout <branch>` succeeds when the branch exists; fall back
		// to creating it from the trigger-time HEAD when it does not.
		await execFileAsync("git", ["checkout", branchName], { cwd });
		return { ok: true };
	} catch {
		try {
			await execFileAsync("git", ["checkout", "-b", branchName], { cwd });
			return { ok: true };
		} catch (err) {
			return { ok: false, error: err instanceof Error ? err.message : String(err) };
		}
	}
}
