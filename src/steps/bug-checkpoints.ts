/**
 * spec-bug checkpoint lifecycle (002 T016/T038; FR-010; data-model §9).
 *
 * `fix` and `test` checkpoint their bug-directory artifacts on
 * `bug/<slug>` upon completion (`chore(spec-bug): checkpoint <stage> — bug
 * <slug>`); the fix checkpoint additionally stages the source paths it
 * changed, so the repair's edits are durable and attributable from the first
 * cycle (FR-004/R6). The `assess` checkpoint is DEFERRED to the `triage`
 * stage-end: it commits `assessment.md` only when the triage verdict routes
 * the run to `bug`, so not-a-bug and unsupported runs produce zero commits at
 * all (SC-007; data-model §9 — live finding F1). Exempt: `guard`, `branch`,
 * `const-check`, `constitution` (the not-a-bug zero-commit invariant,
 * SC-007), the verdict scripts other than the deferred assess checkpoint,
 * the confirm checkpoints, `report`, and `commit` (the squash). Verdict/
 * decision artifacts live under `.rpiv/`, not feature-branch material — the
 * sibling's exemption rationale. This lifecycle is the SINGLE checkpoint
 * mechanism for spec-bug (T039 — the dispatch prompts carry no
 * CHECKPOINT-CMD directive; the sibling's directive reuse double-committed,
 * live finding F2).
 *
 * Lives in `src/` (not the dot-directory config) so tests can register the
 * same listeners the project config wires; the config module only invokes
 * `registerSpecBugCheckpointLifecycle()`. Listener failures warn — they never
 * halt the run (the final commit stage remains the loud failure point).
 */
import { execFile } from "node:child_process";
import { join } from "node:path";
import { promisify } from "node:util";
import type { LifecycleListeners } from "@juicesharp/rpiv-workflow";
import { registerLifecycle } from "@juicesharp/rpiv-workflow/startup";
import { commitCheckpoint } from "./checkpoints.js";

const execFileAsync = promisify(execFile);

/** The spec-bug stages that checkpoint at their own stage-end (the assess
 * checkpoint is deferred to the triage stage-end — T038). */
export const SPEC_BUG_CHECKPOINT_STAGES = new Set(["fix", "test"]);

/** Working-tree paths (porcelain), used to stage the fix stage's source edits. */
export async function dirtyPaths(cwd: string): Promise<string[]> {
	try {
		const { stdout } = await execFileAsync("git", ["status", "--porcelain"], { cwd });
		return (
			stdout
				.split("\n")
				.filter((l) => l.length > 3)
				// Porcelain: 2 status columns + one space, THEN the path — never trim
				// the line first (the leading status space would be eaten).
				.map((l) => l.slice(3).replace(/->.*$/, "").trim())
				.filter(Boolean)
		);
	} catch {
		return [];
	}
}

/** The run's bug slug from the folded guard channel (checkpoint message). */
function bugSlugFor(state: { named: { readonly [name: string]: readonly { data?: unknown }[] } }): string {
	const data = state.named["guard"]?.at(-1)?.data as { bugSlug?: string } | undefined;
	return data?.bugSlug ?? "unknown";
}

/** The run's bug directory from the folded guard channel (deferred assess path). */
function bugDirectoryFor(state: {
	named: { readonly [name: string]: readonly { data?: unknown }[] };
}): string | undefined {
	return (state.named["guard"]?.at(-1)?.data as { bugDirectory?: string } | undefined)?.bugDirectory;
}

/** The spec-bug checkpoint listeners (the project config registers these). */
export const specBugCheckpointListeners: LifecycleListeners = {
	onStageEnd: async (stage, output, ctx) => {
		if (ctx.workflow !== "spec-bug") return;
		if (stage.name === "triage") {
			// T038: the deferred assess checkpoint — commit assessment.md only
			// once triage has routed the verdict to `bug`, so the not-a-bug and
			// unsupported paths keep their zero-commit invariant (SC-007).
			const verdict = output.data as { outcome?: string } | undefined;
			if (verdict?.outcome !== "bug") return;
			const dir = bugDirectoryFor(ctx.state);
			if (!dir) return;
			const slug = bugSlugFor(ctx.state);
			const message = `chore(spec-bug): checkpoint assess — bug ${slug}`;
			const result = await commitCheckpoint(ctx.cwd, "assess", [join(dir, "assessment.md")], message);
			if (!result.ok) {
				console.error(`spec-bug checkpoint commit failed for stage "assess": ${result.error}`);
			}
			return;
		}
		if (!SPEC_BUG_CHECKPOINT_STAGES.has(stage.name)) return;
		const paths = output.artifacts
			.filter((a) => a.handle.kind === "fs")
			.map((a) => (a.handle as { path: string }).path);
		// The fix checkpoint also stages the source paths it changed (FR-004).
		const staged = stage.name === "fix" ? [...new Set([...paths, ...(await dirtyPaths(ctx.cwd))])] : paths;
		if (staged.length === 0) return;
		const slug = bugSlugFor(ctx.state);
		const message = `chore(spec-bug): checkpoint ${stage.name} — bug ${slug}`;
		const result = await commitCheckpoint(ctx.cwd, stage.name, staged, message);
		if (!result.ok) {
			console.error(`spec-bug checkpoint commit failed for stage "${stage.name}": ${result.error}`);
		}
	},
};

/** Register the lifecycle exactly once per process (jiti re-evaluates config). */
const REGISTRATION_KEY = Symbol.for("spec-bug:checkpoint-lifecycle");
const registry = globalThis as Record<symbol, boolean>;
export function registerSpecBugCheckpointLifecycle(): void {
	if (registry[REGISTRATION_KEY]) return;
	registry[REGISTRATION_KEY] = true;
	registerLifecycle(specBugCheckpointListeners);
}
