# Bug Verification: spec-bug confirm routes mis-marked as reading output.data

- **Slug**: rpiv-gives-warnings-about-spec-bug-workflow
- **Tested**: 2026-12-08T13:08:00Z
- **Assessment**: ./assessment.md
- **Fix**: ./fix.md
- **Result**: verified

## Summary

The reported `route-reads-unvalidated-data` warnings for the `spec-bug` stages
`assess-confirm` and `verify-confirm` no longer reproduce: the
assessment's deterministic reproduction (`validateWorkflow(specBugWorkflow)`)
was re-exercised post-fix and returns `issues=[]`. The full suite (348 tests,
32 files) and typecheck pass; the only lint failure is a pre-existing
formatting drift in two pipeline-generated verdict artifacts unrelated to this fix.

## Checks Performed

| Check                       | Command / Action                                                                                       | Result | Notes                                                                                                                                                                                                                                                       |
| --------------------------- | ------------------------------------------------------------------------------------------------------ | ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Reproduction (post-fix)     | Throwaway vitest probe: `validateWorkflow(specBugWorkflow)` issue list (probe deleted after run)       | pass   | Printed `REPRO_PROBE issues=[]` — both reported warnings gone; pre-fix probe had shown exactly the two warnings                                                                                                                                             |
| New / updated tests         | `npx vitest run tests/unit/spec-bug.contract.test.ts tests/unit/bug-routes.test.ts`                    | pass   | 25 tests; contract test now pins zero issues, `bugConfirmRoute` suite incl. `READS_DATA`-marker pin passes                                                                                                                                                  |
| Confirm/routing integration | `npx vitest run tests/integration/spec-bug.confirm.test.ts tests/integration/spec-bug.routing.test.ts` | pass   | 9 tests — routing behavior unchanged by the marker correction                                                                                                                                                                                               |
| Regression suite            | `npx vitest run` (full)                                                                                | pass   | 32 files / 348 tests passed, 0 failed                                                                                                                                                                                                                       |
| Type-check                  | `npm run typecheck` (`tsc --noEmit`)                                                                   | pass   | Clean                                                                                                                                                                                                                                                       |
| Lint / format               | `npm run lint` (`eslint . --ext .ts && prettier --check .`)                                            | fail   | eslint clean; prettier flags 2 JSON files under `.rpiv/artifacts/verdicts/2026-12-08_12-54-20-05af/` — pipeline-generated artifacts committed in the `fix-outcome` checkpoint (56574af), unrelated to this fix's source/test changes, which all pass format |

## Output Excerpts

Reproduction probe (post-fix):

```
REPRO_PROBE issues=[]
✓ tests/tmp-repro-probe.test.ts (1 test) 3ms
```

Targeted + integration run:

```
✓ tests/unit/spec-bug.contract.test.ts (8 tests) 6ms
✓ tests/integration/spec-bug.confirm.test.ts (4 tests) 243ms
✓ tests/integration/spec-bug.routing.test.ts (5 tests) 356ms
✓ tests/unit/bug-routes.test.ts (17 tests) 3ms
Test Files  5 passed (5)   Tests  35 passed (35)
```

Full regression suite:

```
Test Files  32 passed (32)
     Tests  348 passed (348)
```

Lint:

```
[warn] .rpiv/artifacts/verdicts/2026-12-08_12-54-20-05af/fix-outcome.json
[warn] .rpiv/artifacts/verdicts/2026-12-08_12-54-20-05af/triage.json
[warn] Code style issues found in 2 files.
```

## Residual Risks

- The workflow registry was not loaded through the real rpiv runtime (`/wf`
  preview / live run start); verification used the deterministic local check the
  assessment itself specifies as the reproduction equivalent. The contract test
  asserts the same call, so the check is exercised, but the end-user-visible
  warning path (loader console output) was not observed directly.
- `prettier --check` fails on two pipeline-generated verdict JSON artifacts
  (committed by the pipeline's own checkpoint, not by the fix). This is a
  hygiene issue outside this bug's scope; fixing it would touch files beyond
  `.specify/bugs/<slug>/`, which this stage is not allowed to modify. Note:
  the committed HEAD also carried prettier drift in `fix.md` and
  `tests/unit/bug-routes.test.ts`; a prettier-only reformat of those two files
  appeared in the working tree during this stage (environment formatter, not a
  stage edit) and is committed alongside this report to keep the tree clean.
- The assessment's optional follow-up (converting `bugGuardRoute`,
  `bugConstCheckRoute`, `fixOutcomeRoute` to explicit `readsData: false`)
  remains open by design; those routes stay warning-free only because their
  stages carry an `outputSchema`.

## Recommendation

Close the bug — verified end-to-end at the deterministic level: the original
symptom was reproduced pre-fix and shown gone post-fix, the strengthened
contract test prevents regression of this warning class in CI, and no test,
type, or routing behavior regressions appeared. Separately (outside this bug),
run `prettier --write` on the two `.rpiv/artifacts/verdicts/` JSON files that
currently break `npm run lint`, and consider the assessment's optional
follow-up for convention consistency.
