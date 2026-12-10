# Bug Verification: Converge halt-note verdict reference + contradiction-repair arm wiring

- **Slug**: workflow-failed-message-error-workflow
- **Tested**: 2026-12-09T17:06:44Z
- **Assessment**: ./assessment.md
- **Fix**: ./fix.md
- **Result**: partial

> This report supersedes the 2026-12-08T19:16:32Z report (committed at `f12453d`), re-issued after the pipeline's `verify-verdict` lane aborted twice and this stage was re-dispatched. All checks below were re-exercised fresh against HEAD `bd919da` on branch `003-package-as-rpiv-pi-extension`.

## Summary

Both defects (D1 halt-note verdict reference, D2 mis-wired contradiction-repair arm) are fixed in the checkout and pinned by passing tests: 71 targeted tests across the 3 changed test files, 388 tests across the full 35-file regression suite, type-check, and eslint on all changed files. The result remains **partial** rather than verified because the original symptom — the halt in run `2026-12-08_17-09-41-b5f8` — occurred against the target repo `rpiv-workflow-telegram-reactive`, whose run trail is not in this checkout, so the end-to-end reproduction was not actually exercised here (per this stage's guardrail against verified-on-tests-alone).

## Crash Reconciliation

- **Uncommitted change found and reconciled**: the crashed `verify-verdict` attempts left one uncommitted change — a whitespace-only reformat (tabs → spaces) of the checkpoint artifact `.rpiv/artifacts/verdicts/2026-12-08_18-56-25-77c4/fix-outcome.json`. Semantically identical JSON; stashed as `crash-leftover: whitespace reformat of fix-outcome.json (verify-verdict lane)` to keep the tree clean. No source code was touched.
- **No failure memos**: `.rpiv/artifacts/failures/` does not exist.
- **Fix intact at HEAD**: `fix.md`'s crash-reconciliation appendix (2026-12-09) confirms the D1/D2 work was fully committed and merged; re-confirmed statically below. This dispatch made **no source edits**.

## Checks Performed

| Check                        | Command / Action                                                                                                                   | Result  | Notes                                                                                                                                                                                                                                                                                         |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- | ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Reproduction (post-fix)      | N/A — original repro requires the target repo's run trail                                                                          | not-run | Run `.rpiv/workflows/runs/2026-12-08_17-09-41-b5f8.jsonl` lives in `rpiv-workflow-telegram-reactive`, not this checkout; the assessment itself marks both defects as statically provable. Automated equivalents below stand in.                                                               |
| Static fix verification (D1) | `grep` on `src/steps/gates.ts`                                                                                                     | pass    | `convergeOutcome.collect` (lines 496–499) publishes the verdict file as `role: "primary"` and `tasks.md` as secondary `role: "tasks"` — verdict-file-primary convention restored.                                                                                                             |
| Static fix verification (D2) | `grep` on `src/steps/gates.ts`, `src/workflows/spec-build.ts`, `src/steps/prompts.ts`                                              | pass    | `contradictionConvergeVerdict` exported (gates.ts:788) and consumed by the `all-fix` stage (spec-build.ts:550); `fixPrompt` carries the optional `convergence` context (prompts.ts:257–270) naming the converge verdict + convergence report with FR-008 lifecycle wording.                   |
| New / updated tests          | `npx vitest run tests/unit/converge.test.ts tests/unit/prompts.test.ts tests/integration/converge-contradiction-lifecycle.test.ts` | pass    | 71 passed (3 files) — includes the D1 collector-shape and halt-note fixtures, the `contradictionConvergeVerdict` edge-detection tests, the `fixPrompt` convergence tests, and both integration scenarios asserting the contradiction-edge all-fix dispatch names the converge verdict/report. |
| Regression suite             | `npm test`                                                                                                                         | pass    | 35 files, 388 tests passed — all existing route-behavior tests stayed green; no routing semantics change. (Count grew from the superseded report's 373 due to merged commits `5389ee5`/`9de4f1c` and later work; all green.)                                                                  |
| Lint / type-check            | `npm run typecheck` (`tsc --noEmit`); `npx eslint` on the 6 changed files                                                          | pass    | `tsc --noEmit` exit 0; eslint exit 0 with no findings.                                                                                                                                                                                                                                        |

## Output Excerpts

Targeted tests:

```
 ✓ tests/unit/prompts.test.ts (40 tests) 26ms
 ✓ tests/unit/converge.test.ts (29 tests) 10ms
 ✓ tests/integration/converge-contradiction-lifecycle.test.ts (2 tests) 261ms
 Test Files  3 passed (3)
      Tests  71 passed (71)
```

Full regression suite:

```
 Test Files  35 passed (35)
      Tests  388 passed (388)
```

Type-check: `tsc --noEmit` → exit 0. ESLint on changed files → exit 0.

Static D1 confirmation (`src/steps/gates.ts`):

```ts
{ handle: fs(relative(ctx.cwd, ctx.snapshot.verdictPath)), role: "primary" },
...
artifacts.push({ handle: fs(relative(ctx.cwd, tasksPath)), role: "tasks" });
```

## Residual Risks

- **End-to-end reproduction not exercised**: the original halt occurred in a run against `rpiv-workflow-telegram-reactive`; that repo's trail, tasks (T031–T037), and 5 recorded spec contradictions are not present in this checkout. The defects were proven statically and the fixes are pinned by tests built on the collector's real artifact shape, but no full spec-build run against a failing converge state was executed here.
- **Target-repo work product untouched**: the 7 appended tasks and 5 open spec contradictions remain the target project's to resolve by repairing that repo and resuming its run (`/wf @2026-12-08_17-09-41-b5f8`).
- **Upstream engine phrasing**: the "routing gate matched no branch" toast for a deliberate `stop` route originates in `@juicesharp/rpiv-workflow` (`messages.ts:201-210`) and is explicitly out of scope for this repo — the halt message vocabulary will still read that way.
- **Unresolved clarifications carried forward**: whether the reported run's `all-fix` budget was spent pre- or post-implement, and whether the target's 5 contradictions are genuinely open, remain unverifiable from this checkout (per both assessment and fix).

## Recommendation

Hold — the fix is fully verified in-repo (both defects corrected at their sources; 71 targeted tests, the full 388-test regression suite, type-check, and eslint all green at `bd919da`), but the original symptom reproduced only in the target repo's run, which this checkout cannot exercise. Close the bug once the target repo is repaired and its run resumed (`/wf @2026-12-08_17-09-41-b5f8`) confirms the corrected halt-note verdict reference and contradiction-edge dispatch in practice; if the target-repo leg is accepted as out of scope, the in-repo evidence is strong enough to close as verified-by-test with the residual risk above noted.
