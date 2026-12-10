# Bug Verification: spec-build stage dispatches load their spec-kit skill explicitly

- **Slug**: dispatch-bypasses-skills
- **Tested**: 2026-12-07
- **Assessment**: ./assessment.md
- **Fix**: ./fix.md
- **Result**: partial

## Summary

The code-level symptom is deterministically fixed: all seven spec-kit stage prompts now
name a resolvable `.pi/prompts/speckit.<name>.md` path with a mandatory "READ THAT FILE
FIRST" load instruction, the converge `report.json` write is phrased as a subordinate
PIPELINE ADDENDUM matching the collector's parse shape, and the skill files are
byte-for-byte unchanged. The full suite (167 tests), typecheck, and eslint pass. The
verdict is **partial** rather than verified because the assessment's end-to-end
reproduction — dispatching a real spec-build run and inspecting session transcripts for
skill-compliance markers — was not exercised (network/LLM-cost dependent); the fix
removes the ambiguity by construction but agent-side compliance has not been observed.

## Checks Performed

| Check                               | Command / Action                                                                                                                       | Result           | Notes                                                                                                                                                                                        |
| ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- | ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Reproduction (post-fix, code-level) | `grep` inspection of `src/steps/prompts.ts`: `skillPath()`/`skillLoad()` helpers, "READ THAT FILE FIRST" in all 7 `*Prompt()` builders | pass             | specify, clarify, constitution, plan, tasks, implement, converge all prefix `skillLoad(...)` (lines 66/82/96/110/125/140/157); bare-name-only reference no longer present                    |
| Reproduction (post-fix, end-to-end) | Dispatch a spec-build run; grep session transcripts for compliance markers                                                             | skipped          | Requires live LLM agent dispatch (network + cost); not run without explicit consent. Assessment's own reproduction steps 1–3.                                                                |
| New / updated tests                 | `npx vitest run tests/unit/prompts.test.ts tests/unit/converge.test.ts`                                                                | pass             | 44 tests passed, incl. `explicit skill loading (bug: dispatch-bypasses-skills)` block: it.each path resolvability + on-disk existence, addendum phrasing, vanilla-skill guard                |
| Regression suite                    | `npm test`                                                                                                                             | pass             | 19 files, 167 tests passed                                                                                                                                                                   |
| Lint / type-check                   | `npm run typecheck`                                                                                                                    | pass             | exit 0                                                                                                                                                                                       |
| Lint / type-check                   | `npx eslint . --ext .ts`                                                                                                               | pass             | exit 0                                                                                                                                                                                       |
| Lint / type-check                   | `npx prettier --check .`                                                                                                               | fail (unrelated) | 8 flagged files are all untracked `speckit.bug.*` / `.specify/extensions/bug/*` files from the bug extension install, not touched by this fix; no `src/` or `tests/` file flagged            |
| Skill-file immutability             | `git diff .pi/prompts/`                                                                                                                | pass             | empty — skills untouched, per developer constraint                                                                                                                                           |
| Collector alignment                 | grep `src/steps/gates.ts` vs addendum wording                                                                                          | pass             | `convergeOutcome` reads `specContradictions?: readonly string[]` from the dispatcher-provided report path; addendum instructs exactly `{"specContradictions": ["..."]}` at `${i.reportPath}` |
| Skill vanilla-ness                  | grep `.pi/prompts/speckit.converge.md` for `specContradictions`/`PIPELINE ADDENDUM`/`.rpiv`                                            | pass             | no pipeline specifics in the skill                                                                                                                                                           |

## Output Excerpts

```
 ✓ tests/unit/prompts.test.ts (30 tests) 31ms
 ✓ tests/unit/converge.test.ts (14 tests) 4ms
 Test Files  2 passed (2)      Tests  44 passed (44)
```

```
 Test Files  19 passed (19)    Tests  167 passed (167)
```

```
157:		skillLoad("converge") +
162:			`PIPELINE ADDENDUM (extends the skill's append-only contract for this dispatch only; the skill ` +
```

Prettier warnings (all unrelated extension files):

```
[warn] .pi/prompts/speckit.bug.assess.md
[warn] .specify/extensions.yml
[warn] Code style issues found in 8 files.
```

## Residual Risks

- **End-to-end behavior unobserved**: no live spec-build run was dispatched post-fix, so
  transcript-level skill compliance (the assessment's actual observable symptom) is not
  directly confirmed. The fix eliminates the documented root cause (no loadable path in
  the prompt), and the assessment's own open question — whether retry boilerplate
  suppresses skill discovery — remains empirically open.
- The fix is uncommitted working-tree state (`src/steps/prompts.ts`,
  `tests/unit/prompts.test.ts` modified; not yet in a commit on
  `001-spec-build-workflow`).
- Companion bug `converge-contradiction-deadlock` (resolved-vs-open contradiction
  semantics) is still open and interacts with the converge addendum wording.
- Prettier fails repo-wide on untracked bug-extension files; would break a
  `npm run lint` CI gate once those files are committed, independent of this fix.

## Recommendation

Hold — close after one end-to-end confirmation. The deterministic parts of the bug are
verified (every dispatch prompt names and mandates a resolvable skill file; addendum
matches the collector; suite/typecheck/lint green; skills untouched). Run one spec-build
workflow and check the new session transcripts for skill-compliance markers
(`check-prerequisites.sh` invocation, extension-hook output, findings table); if present
in all stage sessions, flip this to verified. Also commit the fix and format the
untracked `.specify/extensions/bug/` files (`npm run format`) so the lint gate stays green.
