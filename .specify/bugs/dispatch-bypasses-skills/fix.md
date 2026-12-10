# Bug Fix: spec-build stage dispatches now load their spec-kit skill explicitly

- **Slug**: dispatch-bypasses-skills
- **Fixed**: 2026-12-07
- **Assessment**: ./assessment.md
- **Status**: applied

## Summary

Stage dispatch prompts referenced spec-kit skills by bare name with no loadable path, so
dispatched agents followed the skill contract only when they spontaneously discovered
`.pi/prompts/` (5 of 22 sessions in run `2026-12-07_10-17-30-d3dc`). Every spec-kit
stage prompt now names the skill's repo-relative path and makes reading it first
mandatory. The converge `report.json` obligation stays a dispatch-time PIPELINE
ADDENDUM that explicitly extends — never modifies — the skill's append-only contract.
Spec-kit skill files are treated as end-user-editable upstream artifacts and are NOT
modified by the pipeline (wrapper semantics, per developer constraint).

## Changes

| File                         | Change      | Notes                                                                                                                                                                                                                                                               |
| ---------------------------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/steps/prompts.ts`       | modified    | new `skillPath()`/`skillLoad()` helpers; all seven spec-kit stage prompts (`specify`, `clarify`, `constitution`, `plan`, `tasks`, `implement`, `converge`) prefixed with a mandatory "READ THAT FILE FIRST" load instruction naming `.pi/prompts/speckit.<name>.md` |
| `src/steps/prompts.ts`       | modified    | `convergePrompt` states the `specContradictions` write as a subordinate PIPELINE ADDENDUM ("extends the skill's append-only contract for this dispatch only; the skill file itself is unmodified") — the only extra write beyond the skill's tasks.md append        |
| `tests/unit/prompts.test.ts` | added tests | new describe block pinning skill-path resolvability, the addendum phrasing, AND a vanilla-skill guard (the converge skill must not contain pipeline specifics)                                                                                                      |

`.pi/prompts/speckit.converge.md` is deliberately UNCHANGED: an earlier iteration of
this fix folded the addendum into the skill, reverted per developer constraint —
spec-kit skills must stay compatible with projects that customize them.

`src/steps/gates.ts` was verified for collector alignment and needed **no change**:
`convergeOutcome` reads `specContradictions` from the dispatcher-provided report path,
which is exactly what the PIPELINE ADDENDUM instructs the agent to write.

## Diff Highlights

```ts
function skillLoad(name: string): string {
	return (
		`This stage's governing contract is the spec-kit skill \`${skillPath(name)}\` — ` +
		`READ THAT FILE FIRST and follow it, including its extension-hook checks and ` +
		`pre-execution steps. The dispatch below supplies the stage arguments and any ` +
		`pipeline addendum; neither replaces the skill contract.\n\n`
	);
}
```

```
PIPELINE ADDENDUM (extends the skill's append-only contract for this dispatch only;
the skill file itself is unmodified): additionally record each specification
contradiction in the JSON report at ${i.reportPath} as
{"specContradictions": ["..."]} — this report write is the ONLY extra write
permitted beyond the skill's tasks.md append; do NOT silently narrow the specification.
```

## Tests Added or Updated

- `tests/unit/prompts.test.ts::explicit skill loading (bug: dispatch-bypasses-skills)` —
  - `it.each` over all seven spec-kit stage prompts: each names its
    `.pi/prompts/speckit.<name>.md` path, says "read that file first", and the file
    exists on disk (guards future dangling skill references).
  - `convergePrompt states the report write as a subordinate pipeline addendum` — pins
    the PIPELINE ADDENDUM phrasing and `specContradictions` shape.
  - `the converge skill stays vanilla — pipeline specifics live in the dispatch, not the
skill` — guards the separation: the skill file must NOT contain pipeline specifics
    (`specContradictions`, `PIPELINE ADDENDUM`, `.rpiv`), so a future change cannot
    silently re-couple dispatch to skill content.

## Local Verification

- `npm run typecheck` → pass
- `npx vitest run tests/unit/prompts.test.ts tests/unit/converge.test.ts` → pass
- `npm run lint` (eslint + prettier) → pass
- `npm test` → 19 files, 167 tests passed
- Manual check: `git diff .pi/prompts/` is empty — the skill file is byte-for-byte
  unchanged; the addendum wording in `convergePrompt` matches `convergeOutcome`'s parse
  shape (`specContradictions: string[]` filtered to non-empty strings) in
  `src/steps/gates.ts`.

## Deviations from Assessment

- **Skill-file edit reverted (developer constraint)**: the assessment's preferred option
  folded the report.json contract into `.pi/prompts/speckit.converge.md` for a single
  source of truth. The developer requires spec-kit skills to stay independent of the
  implementation (they are end-user editable; pipeline edits would break compatibility
  with projects that customize them). The addendum therefore lives entirely in the
  dispatch prompt with wrapper semantics, and a regression test now guards the skill's
  vanilla state. Trade-off accepted: the dispatch prompt and the collector are two
  places to keep in sync instead of one — mitigated by the phrasing tests.
- The assessment's open question about amend-style prompts (`fixPrompt`,
  `confirmCheckpointPrompt`, `commitPrompt`) was left unaddressed: they reference no
  spec-kit skill (the commit prompt names the rpiv `commit` skill explicitly and
  resolvably), so no dangling-reference defect applies. Revisit if the
  "no skill applies" clarity question resurfaces.
- The optional transcript-marker integration test was not added (assessment marked it
  optional; the unit-level resolvability + separation tests cover the regression
  surface deterministically).
- The "only UNRESOLVED contradictions" wording deliberately NOT introduced here — that
  is the semantics of the companion bug `converge-contradiction-deadlock`; changing it
  in this fix would conflate the two bugs' verdict logic.

## Follow-ups

- Fix `converge-contradiction-deadlock` (companion bug) — the resolved-vs-open
  contradiction semantics belong with the collector (`computeConvergeVerdict`); the
  dispatch-side wording for it lands in `convergePrompt`'s PIPELINE ADDENDUM, keeping
  the skill file untouched.
- Consider a CI check that every `.pi/prompts/speckit.*.md` referenced anywhere in
  `src/` exists (the new `it.each` covers the prompt builders only).
- ~~Consider extending the vanilla-skill guard to ALL spec-kit skill files~~ — done:
  the guard now enumerates every `.pi/prompts/speckit.*.md` and checks a marker list
  (`specContradictions`, `PIPELINE ADDENDUM`, `.rpiv`, `spec-build`, `GateVerdict`,
  `checkpointDirective`); the rule is codified as Constitution Principle VII
  (v1.1.0, Spec-Kit Skill Independence).
- Re-run a spec-build run end-to-end to confirm dispatched agents now read the skill
  without spontaneous discovery.
