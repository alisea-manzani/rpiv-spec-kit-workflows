/**
 * Per-bug active-run guard (002 T027; FR-012; data-model §1/§7).
 *
 * Reuses the sibling's `scanActiveRuns` (already workflow-name-parameterized,
 * extended additively to project `bugSlug`): the scan key is
 * `(workflow === "spec-bug", bugSlug)`. A run already `active` for the same
 * slug is refused with the blocking run's id; runs for other slugs are
 * unaffected; terminal statuses (`completed`/`halted`) never block.
 * Determinism: rows only, never wall-clock (contract rule 6).
 */
import { join } from "node:path";
import type { GuardVerdict } from "../schemas/run-guard.js";
import { scanActiveRuns } from "./guard.js";

/** The spec-bug workflow name (the scan key's workflow component). */
export const SPEC_BUG_WORKFLOW = "spec-bug";

/**
 * FR-012 per-bug guard: deny iff an ACTIVE spec-bug run owns the same
 * `bugSlug`, naming the blocking run. Other slugs never block each other.
 * No side effects on denial.
 */
export function checkBugRunGuard(bugSlug: string, repoRoot: string): GuardVerdict {
	const runs = scanActiveRuns(join(repoRoot, ".rpiv", "workflows", "runs"), SPEC_BUG_WORKFLOW);
	const blocking = runs.find((r) => r.bugSlug === bugSlug && r.status === "active");
	if (blocking) {
		return {
			allow: false,
			reason: `an active spec-bug run already owns bug ${bugSlug}: ${blocking.runId} — resume it with /wf @${blocking.runId} or wait for it to finish`,
			blockingRunId: blocking.runId,
			bugSlug,
		};
	}
	return { allow: true, bugSlug };
}
