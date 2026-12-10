# Bug Verification: Const-check treats an un-initialized template constitution as usable

- **Slug**: constitution-checks-both-spec-build-spec-bug-check
- **Tested**: 2026-12-08T16:36:47Z
- **Assessment**: ./assessment.md
- **Fix**: ./fix.md
- **Result**: verified

## Summary

The original symptom no longer reproduces: the reporter's exact `/workspace` fixture (a byte-identical copy of the spec-kit constitution template, plus the `.constitution-template.json` sha256 marker) is now detected as `{ exists: true, usable: true, initialized: false }` and both the spec-build and spec-bug `const-check` routes send it to the `constitution` bootstrap stage instead of silently accepting it. The fix's new unit + integration tests, the full 363-test regression suite, type-check, and lint all pass; no regressions found.

## Checks Performed

| Check                   | Command / Action                                                                                                                    | Result | Notes                                                                                                                                        |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | ------ | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Reproduction (post-fix) | `checkConstitution("/workspace")` + both routes, exercised via a throwaway vitest harness in `/tmp/repro-bug-test` (repo untouched) | pass   | Returned `initialized: false`; `constCheckRoute` and `bugConstCheckRoute("assess","constitution")` both route to `constitution`              |
| Fixture precondition    | `diff -q /workspace/.specify/memory/constitution.md /workspace/.specify/templates/constitution-template.md`                         | pass   | Byte-identical; file begins `# [PROJECT_NAME] Constitution`; `.constitution-template.json` marker present — the reporter's example is intact |
| New / updated tests     | `npx vitest run tests/unit/const-check.test.ts tests/integration/spec-bug.routing.test.ts`                                          | pass   | 2 files / 27 tests passed, incl. the end-to-end template-copy bootstrap scenario                                                             |
| Regression suite        | `npx vitest run`                                                                                                                    | pass   | 32 files / 363 tests passed (matches the fix report's claimed totals)                                                                        |
| Lint / type-check       | `npm run typecheck` (`tsc --noEmit`); `npx eslint . --ext .ts`; `npx prettier --check` on the 11 fix-touched files                  | pass   | All exit 0                                                                                                                                   |

## Output Excerpts

```
checkConstitution(/workspace) => {"exists":true,"usable":true,"initialized":false}
constCheckRoute    => constitution
bugConstCheckRoute => constitution
```

```
 Test Files  2 passed (2)      # new/updated tests
      Tests  27 passed (27)
 Test Files  32 passed (32)    # full regression
      Tests  363 passed (363)
```

## Residual Risks

- The reproduction ran against `/workspace` (the reporter's reference example) with the fix's compiled source in a throwaway copy of the repo; the two production workflow runs (`spec-build`, `spec-bug`) were not executed end-to-end against a live spec-kit project — the integration test pins the equivalent stage-order behavior with a fixture.
- Template-detection depends on placeholder vocabulary and template location conventions that a future spec-kit release could change (tracked as a follow-up in `fix.md`); unknown template locations degrade to prior behavior rather than hard-failing, per the fix's design.
- Only the template-copy → bootstrap path was exercised at the reproduction level; the empty/unreadable halt path is covered by the fix's unit tests but was not re-reproduced manually.

## Recommendation

Close the bug — verified end-to-end at the check and routing level: the reporter's exact example is now detected as un-initialized and routed to the `constitution` bootstrap stage in both workflows, the added tests cover the policy decisions (normalized equality, marker/sha fallbacks, legacy payload compatibility), and no regressions appeared anywhere in the suite.

## Verification Notes

- Slug resolved via explicit `--slug` argument (explicit path per skill's Slug Resolution rule 1).
- Pre/post hooks: `.specify/extensions.yml` exists with `hooks: {}` — no hooks registered, nothing to execute.
- No source code was modified by this stage; the reproduction harness lived entirely in `/tmp/repro-bug-test`.
