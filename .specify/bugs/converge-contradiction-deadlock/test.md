# Bug Verification: Converge deadlock on already-resolved spec contradiction

- **Slug**: converge-contradiction-deadlock
- **Tested**: 2026-12-07
- **Assessment**: ./assessment.md
- **Fix**: ./fix.md
- **Result**: verified

## Summary

The bug is fixed and verified end-to-end: the automated reproduction of the
halted-run scenario (record contradiction → fix in-run → re-converge) reaches
`commit` instead of deadlocking, while the CONTROL arm still reproduces the
original deadlock exactly as the assessment described (proving the scenario is
a faithful reproduction, not a vacuous pass). The full test suite (178
tests), type-check, and lint (eslint + prettier) are all green. The fix's
earlier lint debt was repaired in the hygiene pass recorded in fix.md, and
every check below was re-run fresh after that pass.

## Checks Performed

| Check                   | Command / Action                                                            | Result | Notes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| ----------------------- | --------------------------------------------------------------------------- | ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Reproduction (post-fix) | `npx vitest run tests/integration/converge-contradiction-lifecycle.test.ts` | pass   | CONTROL arm reproduces the assessment's symptom (contradiction recorded open, kept open across attempts → shared all-fix budget spent → halt, no commit); FIXED arm (recorded open at attempt 1, marked `resolved` with `resolution: "T024"` at attempt 2) reaches commit in exactly 2 converge dispatches. Automated equivalent of the assessment's reproduction steps — the live halt (run `2026-12-07_10-17-30-d3dc`, branch 002) was not re-driven with real child sessions (see Residual Risks) |
| New / updated tests     | `npx vitest run tests/unit/converge.test.ts tests/unit/prompts.test.ts`     | pass   | 53/53 — contradiction-lifecycle verdict tests (resolved-only passes; mixed blocks on open only; non-`"resolved"` statuses fail-safe open; legacy bare strings still block), collector report-parsing tests (object-shape, legacy, mixed), prompt-wording pins, plus all pre-existing converge/route tests                                                                                                                                                                                            |
| Regression suite        | `npm test`                                                                  | pass   | 20 files, 178/178 — includes the SC-005 convergence trial and all gate/e2e suites; legacy string-shape reports remain accepted, so existing mocks are unaffected                                                                                                                                                                                                                                                                                                                                     |
| Type-check              | `npm run typecheck` (`tsc --noEmit`)                                        | pass   | clean                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Lint                    | `npm run lint` (`eslint . --ext .ts && prettier --check .`)                 | pass   | eslint 0 errors; prettier: "All matched files use Prettier code style!". (An earlier verification run found 11 fix-introduced eslint errors + 1 prettier violation; repaired in the hygiene pass recorded in fix.md — `prefer-const`, typed `JSON.parse` results, `readConvergeReport` extraction, formatting — baseline at HEAD had been verified lint-clean in a detached worktree.)                                                                                                               |

## Output Excerpts

```
✓ tests/integration/converge-contradiction-lifecycle.test.ts (2 tests) 248ms
  Test Files  1 passed (1)       Tests  2 passed (2)
```

```
      Tests  53 passed (53)        (unit: converge + prompts)
      Tests  178 passed (178)      (full suite)
TYPECHECK_PASS
All matched files use Prettier code style!
```

## Residual Risks

- The live halted run (`2026-12-07_10-17-30-d3dc`, branch
  `002-i-d-like-you-to-implement-a`) was NOT re-driven with real child
  sessions; verification is via the deterministic mock-host integration
  equivalent plus unit-level replay of its report shape. The fix also has not
  landed on branch 002 yet (this checkout is branch 001).
- v1 trusts the agent-reported `status: "resolved"`; mechanical verification of
  resolved entries (checklist check / diff-visible fix) is an explicit
  follow-up in fix.md. An agent could mis-mark a contradiction resolved; the
  never-delete rule and the rationale audit trail are the current guardrails.

## Recommendation

Close the bug — verified end-to-end. The symptom reproduces only in the
CONTROL arm (by design), the resolved path commits, and the regression suite,
type-check, and lint are all green. The remaining follow-ups (mechanical
verification of `resolved` entries; re-driving the halted 002-branch run once
this fix lands there) are recorded in fix.md and do not block closing.
