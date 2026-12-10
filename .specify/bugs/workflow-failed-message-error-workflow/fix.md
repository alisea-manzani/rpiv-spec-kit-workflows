# Bug Fix: Converge halt-note verdict reference + contradiction-repair arm wiring

- **Slug**: workflow-failed-message-error-workflow
- **Fixed**: 2026-12-08T19:14:04Z
- **Assessment**: ./assessment.md
- **Status**: applied

## Summary

Both defects from the assessment were fixed at their sources: the converge channel now publishes the verdict JSON as its primary artifact (so the halt note embeds the verdict file path per gate-verdict invariant 5 — D1), and the `all-fix` dispatch entered from the converge contradiction edge now references the triggering converge verdict and the deterministic convergence report with contradiction-lifecycle repair wording (D2). Routing outcomes, budget accounting, and the halt trigger are unchanged.

## Changes

| File                                                         | Change      | Notes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ------------------------------------------------------------ | ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/steps/gates.ts`                                         | modified    | **D1**: `convergeOutcome.collect` publishes the verdict file as the channel's primary artifact; `tasks.md` rides along as a secondary artifact labeled `tasks`. **D2**: new exported `contradictionConvergeVerdict(state, armChannel?)` — detects the contradiction edge (latest converge verdict is failed with `artifact: "spec"` findings AND newer than the latest all-gate verdict, compared via the runner's monotonically allocated `meta.stageNumber`, which survives resumed runs replaying the trail). |
| `src/steps/prompts.ts`                                       | modified    | **D2**: `fixPrompt` gains an optional `convergence: { verdictPath, reportPath }` parameter (not overloading `verdictPath`); when present, the prompt names the converge verdict + convergence report and carries the lifecycle wording (resolved records re-written with status `"resolved"` and the resolving task named, FR-008). All-gate fix-loop entries keep the unchanged all-verdict reference.                                                                                                          |
| `src/workflows/spec-build.ts`                                | modified    | **D2**: the `all-fix` stage prompt computes the convergence context via `contradictionConvergeVerdict` and the runId (`ctx.input?.meta?.runId`, same source as the converge prompt) for the report path `.rpiv/artifacts/converge/<runId>/report.json`.                                                                                                                                                                                                                                                          |
| `tests/unit/converge.test.ts`                                | added tests | D1: collector artifact-shape test (verdict primary / tasks secondary); route test whose fixture is built the way the collector actually builds it, asserting the halt note (via `takeRouteNote`) embeds the verdict JSON path and NOT `tasks.md`. D2: six edge-detection tests for `contradictionConvergeVerdict` (newer-failed-spec → detected; all-verdict-newer → undefined; passing verdict → undefined; tasks-only fail → undefined; no converge verdict → undefined; no all verdict → defensive detect).   |
| `tests/unit/prompts.test.ts`                                 | added tests | `fixPrompt` with convergence context names both paths, states the all verdict is passing/no-findings, carries the `"resolved"`/FR-008 wording, and keeps the all-verdict reference FIRST; without context the text is unchanged.                                                                                                                                                                                                                                                                                 |
| `tests/integration/converge-contradiction-lifecycle.test.ts` | updated     | Both scenarios now capture all-fix dispatches: CONTROL asserts every all-fix round (contradiction-edge entries) names the converge verdict + convergence report; FIXED asserts its single contradiction-edge all-fix dispatch does the same. CONTROL/FIXED deadlock semantics unchanged and passing.                                                                                                                                                                                                             |
| `specs/001-spec-build-workflow/contracts/stage-contracts.md` | modified    | Optional documentation alignment from the assessment: the `all-fix` "In" cell clarifies that on the contradiction edge the findings are the converge verdict's spec findings + the convergence report. Prettier reflowed the table (column-width change from the longer cell).                                                                                                                                                                                                                                   |

## Diff Highlights

D1 — `src/steps/gates.ts` (`convergeOutcome.collect`):

```ts
// The verdict file is the channel's PRIMARY artifact — halt-note consumers
// (`verdictFileRef`) read `artifacts[0]` under the verdictOutcome convention…
const artifacts = [{ handle: fs(relative(ctx.cwd, ctx.snapshot.verdictPath)), role: "primary" }];
if (tasksPath && existsSync(tasksPath)) {
	artifacts.push({ handle: fs(relative(ctx.cwd, tasksPath)), role: "tasks" });
}
```

D2 — `src/workflows/spec-build.ts` (`all-fix` stage prompt):

```ts
const convergeOut = contradictionConvergeVerdict(ctx.state);
return fixPrompt({
    arm: "all-fix",
    verdictPath: verdictPathOf(latestVerdictOf(ctx.state, "all-verdicts")),
    ...(convergeOut ? { convergence: {
        verdictPath: verdictPathOf(convergeOut),
        reportPath: join(".rpiv", "artifacts", "converge", runId, "report.json"),
    } } : {}),
    ...
});
```

## Tests Added or Updated

- `tests/unit/converge.test.ts` — "publishes the verdict file as the primary artifact and tasks.md as secondary" — pins the D1 collector shape.
- `tests/unit/converge.test.ts` — "the halt note embeds the verdict JSON path, not tasks.md" — pins D1 end-to-end at the route with a collector-shaped fixture (the old fixtures masked this).
- `tests/unit/converge.test.ts::contradictionConvergeVerdict` (6 tests) — pins the D2 recency rule against the all-gate fix loop, passing verdicts, tasks-only fails, and resume-replayed trails (stageNumber ordering).
- `tests/unit/prompts.test.ts` — 2 tests pinning the convergence-context prompt section and its absence on all-gate-loop entries.
- `tests/integration/converge-contradiction-lifecycle.test.ts` — both scenarios assert the contradiction-edge `all-fix` dispatch prompt names the converge verdict/report (previously masked by the generic `VERDICT_RE` mock handling).

## Local Verification

- `npm run typecheck` → clean.
- `npx vitest run tests/unit/converge.test.ts tests/unit/prompts.test.ts tests/integration/converge-contradiction-lifecycle.test.ts` → 72 passed.
- `npm test` (full suite) → 32 files, 373 tests passed (all existing route-behavior tests — pass→commit, spec→all-fix, tasks-only→implement, mixed→all-fix, spent→stop — stayed green; no routing semantics change).
- `npx eslint` on all changed TS files → clean; `prettier --check` → clean after `--write` (the three reformatted files were prettier-clean at HEAD; the reflow is deterministic table-width noise from the doc edit).

## Deviations from Assessment

None. The fix followed the preferred remediation exactly: artifact-shape fix for D1 (alternative rejected), optional `convergence` parameter on `fixPrompt` for D2 (repair-brief artifact alternative rejected), and the optional `stage-contracts.md` clarification was applied. The all-verdict reference is kept (first) in the contradiction-edge prompt alongside the converge references — the assessment required the prompt to _reference_ the converge verdict/report and only mandated _keeping_ the all-verdict reference for all-gate-loop entries; keeping both is a superset and additionally pins the generic verdict-path readers to the arm's own channel entry first.

The dispatch's triaged `[NEEDS CLARIFICATION]` items were **not** resolvable from this checkout and did not block the fix, per the assessment's own note:

- Whether the reported run's `all-fix` budget was spent pre- or post-implement: the trail `.rpiv/workflows/runs/2026-12-08_17-09-41-b5f8.jsonl` lives in the target repo (`rpiv-workflow-telegram-reactive`), not here. Both defects are real regardless; the fix addresses both.
- Whether the target repo's 5 recorded spec contradictions are genuinely open: the target's `report.json`/spec artifacts are not in this checkout. The workflow's routing job is unchanged; D2's fix repairs the dispatch that resolves them.

## Follow-ups

- **Target repo repair**: the 7 appended tasks (T031–T037) and 5 spec contradictions are the target project's work product — resolved by repairing that repo and resuming its run (`/wf @2026-12-08_17-09-41-b5f8`), not by changes here.
- **Halt-note wording (optional, from Open Questions)**: the halt note could distinguish "contradiction arm spent" from still-outstanding tasks findings when both are present (it embeds all findings verbatim, so nothing is lost today). Left unimplemented as the assessment marked it optional; no information is lost.
- **Upstream engine phrasing**: "matched no branch" for a deliberate `stop` route originates in `@juicesharp/rpiv-workflow` (`messages.ts:201-210`) — a phrasing fix belongs upstream, not in this repo (per the assessment).

## Crash Reconciliation & Re-verification (appended 2026-12-09)

This stage was re-dispatched after the run's `verify-verdict` lane aborted twice with the engine routing-gate abort ("Routing gate after \"verify-verdict\" matched no branch: repair budget spent — halting after verify-verdict (partial) (3 backward jumps to fix used); outstanding findings: no outstanding findings recorded"). Reconciliation findings:

- **No partial source changes to reconcile**: the working tree is clean (`git status` empty); the D1/D2 fix, its tests, and this report were fully committed on `bug/workflow-failed-message-error-workflow` and merged at `cf5858f`. The crashed attempts were routing-gate aborts in the verify lane, not interrupted edits — no failure memos exist under `.rpiv/artifacts/failures/` (directory absent).
- **Fix present at HEAD**: D1 (`convergeOutcome` publishes the verdict JSON as primary artifact, `tasks.md` secondary) and D2 (`all-fix` contradiction-edge dispatch references the converge verdict + convergence report via `fixPrompt`'s `convergence` parameter) were re-confirmed in `src/steps/gates.ts`, `src/workflows/spec-build.ts`, and `src/steps/prompts.ts`.
- **Re-verification against the current tree** (post-merge, including the later `5389ee5` / `9de4f1c` budget and converge-remediation commits):
  - `npx vitest run tests/unit/converge.test.ts tests/unit/prompts.test.ts tests/integration/converge-contradiction-lifecycle.test.ts` → 3 files, 71 tests passed.
  - `npm test` (full suite) → 35 files, 388 tests passed, no regressions.
  - `npm run typecheck` (`tsc --noEmit`) → exit 0.
- **No new source edits were made by this dispatch** — the assessment's remediation was already fully applied; status remains `applied`.

The `verify-verdict` abort text ("repair budget spent … no outstanding findings recorded") describes the engine's bounded backward-jump routing on this checkout's own trial runs, not a defect in the D1/D2 fix; the earlier `test.md` result (`partial` → Hold pending target-repo resume) is unchanged.
