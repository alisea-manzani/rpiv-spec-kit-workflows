/**
 * Bug routing edge functions (002 T013/T034; FR-006, FR-008, SC-002/SC-003).
 *
 * Canonical contract: specs/002-spec-bug-workflow/contracts/stage-contracts.md
 * ("Graph" + "Budgets"); research R4/R8.
 *
 * Every route is a PURE function of the folded state's verdict channels —
 * never prose (FR-008). The three backward edges are bounded SOLELY by the
 * runner's native caps (3 backward jumps per destination, 8-lap ceiling, raisable
 * per run with `--max-jumps` / `--max-laps`): route functions send every
 * non-terminal verdict to its target unconditionally — no route counts
 * arrivals or predicts exhaustion. The runner enforces the bound and emits
 * the halt record naming the destination stage; outstanding findings stay
 * in the latest verdict channel's artifact (research R4 Reversal).
 */
import { defineRoute, setRouteNote, type EdgeFn, type RunView } from "@juicesharp/rpiv-workflow";
import type { FixOutcomeVerdict, TriageVerdict, VerificationVerdict } from "../schemas/bug-verdict.js";

function latestData<T>(state: RunView, channel: string): T | undefined {
	return state.named[channel]?.at(-1)?.data as T | undefined;
}

function modeOf(state: RunView): "unattended" | "confirm" {
	const mode = latestData<{ mode?: string }>(state, "guard")?.mode;
	return mode === "confirm" ? "confirm" : "unattended";
}

export interface TriageRouteOptions {
	fixTarget: string;
	confirmTarget: string;
	reportTarget: string;
}

/**
 * `triage` routing: unsupported → FAIL halt (no source touched yet, FR-003);
 * not-a-bug → terminal report (zero commits, SC-007); bug → assess-confirm
 * (confirm mode) or fix (unattended). The confirm checkpoints route through
 * in unattended mode because the edge never selects them (readsData: false —
 * the mode flag is immutable after guard).
 */
export function triageRoute(opts: TriageRouteOptions): EdgeFn {
	const route: EdgeFn = defineRoute(
		[opts.fixTarget, opts.confirmTarget, opts.reportTarget, "stop"],
		({ state }) => {
			const verdict = latestData<TriageVerdict>(state, "triage");
			if (!verdict) {
				setRouteNote(route, "triage: no triage verdict in folded state — halting");
				return "stop";
			}
			if (verdict.outcome === "unsupported") {
				// Terminal FAIL: the halt record names the outcome; the
				// outstanding findings stay in the triage verdict artifact
				// (the halt note does not restate them inline).
				setRouteNote(
					route,
					"triage: diagnosis unsupported — the workflow FAILs before any source change; outstanding findings are in the latest triage verdict artifact",
				);
				return "stop";
			}
			if (verdict.outcome === "not-a-bug") return opts.reportTarget;
			return modeOf(state) === "confirm" ? opts.confirmTarget : opts.fixTarget;
		},
		{ readsData: false },
	);
	return route;
}

export interface FixOutcomeRouteOptions {
	testTarget: string;
	reAssessTarget: string;
}

/**
 * `fix-outcome` routing: applied → test; re-assess → backward edge to assess,
 * unconditionally on every visit (the runner's backward-jump budget bounds
 * the edge; research R4 Reversal).
 */
export function fixOutcomeRoute(opts: FixOutcomeRouteOptions): EdgeFn {
	const route: EdgeFn = defineRoute([opts.testTarget, opts.reAssessTarget, "stop"], ({ state }) => {
		const verdict = latestData<FixOutcomeVerdict>(state, "fix-outcome");
		if (!verdict) {
			setRouteNote(route, "fix-outcome: no fix-outcome verdict in folded state — halting");
			return "stop";
		}
		if (verdict.outcome === "applied") return opts.testTarget;
		return opts.reAssessTarget;
	});
	return route;
}

export interface VerifyRouteOptions {
	commitTarget: string;
	confirmTarget: string;
	partialTarget: string;
	failedTarget: string;
}

/**
 * `verify-verdict` routing: verified → verify-confirm (confirm mode) or the
 * terminal commit; partial → backward edge to fix; failed → backward edge to
 * assess (the verdict's findings ride as re-assessment evidence). Every
 * backward edge routes unconditionally — the runner's budget bounds the loops
 * and its halt record names the destination (research R4 Reversal).
 */
export function verifyRoute(opts: VerifyRouteOptions): EdgeFn {
	const route: EdgeFn = defineRoute(
		[opts.commitTarget, opts.confirmTarget, opts.partialTarget, opts.failedTarget, "stop"],
		({ state }) => {
			const verdict = latestData<VerificationVerdict>(state, "verify-verdict");
			if (!verdict) {
				setRouteNote(route, "verify-verdict: no verification verdict in folded state — halting");
				return "stop";
			}
			if (verdict.outcome === "verified") {
				return modeOf(state) === "confirm" ? opts.confirmTarget : opts.commitTarget;
			}
			return verdict.outcome === "partial" ? opts.partialTarget : opts.failedTarget;
		},
		{ readsData: false },
	);
	return route;
}

export interface BugConfirmRouteOptions {
	checkpoint: "assess-confirm" | "verify-confirm";
	passTarget: string;
}

/**
 * Confirmation-checkpoint routing (FR-013): an explicit go-ahead advances; a
 * decline halts with a structured report naming the checkpoint.
 *
 * This route reads folded state only (`readsData: false` — mirroring
 * `confirmRoute` in gates.ts and `triageRoute` above): the confirm stages
 * deliberately carry no `outputSchema` because the decision JSON is validated
 * by the checkpoint outcome parser (`checkpointDecisionOutcome`), and the
 * default `readsData: true` marker misleads the validator's
 * `route-reads-unvalidated-data` lint into a spurious warning.
 */
export function bugConfirmRoute(opts: BugConfirmRouteOptions): EdgeFn {
	const route: EdgeFn = defineRoute(
		[opts.passTarget, "stop"],
		({ state }) => {
			const decision = latestData<{ approved?: boolean }>(state, opts.checkpoint);
			if (decision?.approved === true) return opts.passTarget;
			setRouteNote(
				route,
				`confirmation declined at the ${opts.checkpoint} checkpoint — halting with a structured report (no go-ahead recorded)`,
			);
			return "stop";
		},
		{ readsData: false },
	);
	return route;
}

/**
 * `guard` routing: allow → the branch stage; deny (empty/short report,
 * invalid slug, or an active run for the same slug) → halt with the
 * actionable reason (the sibling `guardRoute` pattern, bug-shaped).
 */
export function bugGuardRoute(allowTarget: string): EdgeFn {
	const route: EdgeFn = defineRoute([allowTarget, "stop"], ({ state }) => {
		const data = latestData<{ allow?: boolean; reason?: string }>(state, "guard");
		if (data?.allow === true) return allowTarget;
		setRouteNote(route, data?.reason ?? "guard rejected the input without a reason");
		return "stop";
	});
	return route;
}

/**
 * `const-check` routing (data-model §8; bug constitution-checks-…): usable
 * AND initialized constitution → assess; missing OR template-matching (a
 * fresh spec-kit init's un-initialized copy — not a real constitution) → the
 * constitution bootstrap stage; exists-but-empty/unreadable → halt with a
 * reason DISTINCT from missing (the workflow never edits a REAL existing
 * constitution). Payloads predating `initialized` route as initialized.
 */
export function bugConstCheckRoute(assessTarget: string, bootstrapTarget: string): EdgeFn {
	const route: EdgeFn = defineRoute([assessTarget, bootstrapTarget, "stop"], ({ state }) => {
		const data = latestData<{ exists?: boolean; usable?: boolean; initialized?: boolean }>(state, "const-check");
		if (data?.exists === true && data?.usable === true) {
			if (data.initialized !== false) return assessTarget;
			setRouteNote(
				route,
				"constitution matches the spec-kit constitution template — treating it as un-initialized and routing to the constitution bootstrap stage (a template copy is not a ratified constitution)",
			);
			return bootstrapTarget;
		}
		if (data?.exists !== true) return bootstrapTarget;
		setRouteNote(
			route,
			"constitution exists but is empty or unreadable — halting before any assessment (distinct from missing; the workflow never edits an existing constitution)",
		);
		return "stop";
	});
	return route;
}
