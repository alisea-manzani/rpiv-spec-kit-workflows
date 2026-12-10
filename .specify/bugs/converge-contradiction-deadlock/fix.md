# Bug Fix: Converge deadlock on already-resolved spec contradiction

- **Slug**: converge-contradiction-deadlock
- **Fixed**: 2026-12-07
- **Assessment**: ./assessment.md
- **Status**: applied

## Summary

Gave convergence-report entries a resolution lifecycle: entries may carry
`status: "open" | "resolved"` (legacy bare strings normalize to open, any other
status is fail-safe open), and `computeConvergeVerdict` now blocks only on
**open** contradictions. The converge dispatch prompt instructs the agent to
record only currently-UNRESOLVED contradictions as `open` and to mark
in-run-resolved entries `resolved` with the resolving task named — marking
resolved preserves the record for audit and is explicitly not narrowing the
spec, which resolves the verdict-schema squeeze.

## Changes

| File                                                             | Change      | Notes                                                                                                                                                                                                                                                                                     |
| ---------------------------------------------------------------- | ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/steps/gates.ts`                                             | modified    | New exported `ConvergeContradictionRecord`; `normalizeContradictions` helper; `computeConvergeVerdict` fails only on open records and notes preserved resolved records in the pass rationale; `convergeOutcome` collector parses both object-shape and legacy string-shape report entries |
| `src/steps/prompts.ts`                                           | modified    | `convergePrompt` PIPELINE ADDENDUM: unresolved-only recording as `"open"`, resolved-in-run entries kept with `"status": "resolved"` + `resolution`, "never delete a record", never-narrow rule and single-extra-write bound kept                                                          |
| `specs/001-spec-build-workflow/contracts/gate-verdict.schema.md` | modified    | Convergence special case now says zero **open** contradictions; added a Contradiction lifecycle paragraph (entry shape, legacy compatibility, fail-safe status, resolved-records never block and are preserved in the rationale)                                                          |
| `tests/unit/converge.test.ts`                                    | added tests | Lifecycle unit tests for `computeConvergeVerdict` (5) and collector-level report parsing (3)                                                                                                                                                                                              |
| `tests/unit/prompts.test.ts`                                     | added test  | Pins the new prompt wording (UNRESOLVED/open/resolved/resolution/NOT narrowing/never delete)                                                                                                                                                                                              |
| `tests/integration/converge-contradiction-lifecycle.test.ts`     | added       | End-to-end CONTROL (open record kept every attempt → budget spent → halt, no commit) and FIXED (record open at attempt 1, resolved at attempt 2 → commit in exactly 2 converge dispatches)                                                                                                |

## Diff Highlights

```ts
// src/steps/gates.ts — only OPEN contradictions block
const contradictions = normalizeContradictions(i.specContradictions ?? []);
const open = contradictions.filter((c) => !c.resolved);
...
if (open.length > 0) conditions.push(`${open.length} open spec contradiction(s) reported`);
```

```
// src/steps/prompts.ts — the squeeze is relieved without weakening never-narrow
Record ONLY currently-UNRESOLVED contradictions with "status": "open". ... keep the
record and set "status": "resolved" with the resolving task named in "resolution" —
marking an entry resolved PRESERVES it for audit and is NOT narrowing the
specification; never delete a record.
```

Invariant 1 (`findings ⇔ pass`) is untouched: resolved records produce no
findings, so a passing verdict still has an empty findings array; resolved
records surface only in the rationale (audit, not routing). `convergeRoute`
needed no change — it keys on findings, and resolved records no longer
generate them.

## Tests Added or Updated

- `tests/unit/converge.test.ts::computeConvergeVerdict — contradiction lifecycle` —
  resolved-only passes (findings empty, rationale names the preserved record);
  mixed open+resolved fails on the open one only; non-`"resolved"` statuses are
  fail-safe open; legacy bare strings still block; empty details dropped.
- `tests/unit/converge.test.ts::convergeOutcome report parsing` — collector-level:
  resolved-only report → passing verdict file; legacy string report → blocking;
  mixed → blocks on the open entry only.
- `tests/unit/prompts.test.ts::convergePrompt carries the contradiction lifecycle` —
  prompt wording pinned.
- `tests/integration/converge-contradiction-lifecycle.test.ts` — full-workflow
  proof: CONTROL halts without commit (deadlock reproduced); FIXED reaches
  commit via exactly two converge dispatches.

## Local Verification

- `npx tsc --noEmit` → clean.
- `npx vitest run tests/unit/converge.test.ts tests/unit/prompts.test.ts` → 53 passed.
- `npx vitest run tests/integration/converge-contradiction-lifecycle.test.ts` → 2 passed.
- `npx vitest run` (full suite) → 20 files, 178 tests, all passed (no regressions;
  the trial and gate/e2e suites that mock empty reports are unaffected — legacy
  shape still accepted).

## Deviations from Assessment

- The assessment left open whether the collector should mechanically verify a
  `resolved` entry (e.g. check the named resolving task's checkbox). Per the
  assessment's preferred remediation, v1 trusts the agent-reported status;
  mechanical verification is recorded as a follow-up below. No other deviation.
- Scope note: no files outside the assessment's list were changed.

## Post-Fix Lint-Hygiene Pass (same session, at user request)

The first verification (`./test.md`, initial run) found 11 fix-introduced
eslint errors and one prettier violation; all were repaired:

- `src/steps/gates.ts` — `let specContradictions` → `const`; the inline
  report-entry parsing was extracted into a `readConvergeReport(reportPath)`
  helper (the lens had flagged `collect` complexity cc 8→16; extraction
  restores the original shape, and status normalization now lives solely in
  `normalizeContradictions`/`computeConvergeVerdict`).
- `tests/integration/converge-contradiction-lifecycle.test.ts` — `JSON.parse`
  verdict typed as `GateVerdict` (kills the unsafe-`any` family); prettier
  formatting applied.
- Re-verified after the pass: `npm run lint` clean (eslint 0 errors +
  prettier), `npm run typecheck` clean, `npm test` 20 files / 178 tests all
  passing; `./test.md` updated to `verified`.

## Follow-ups

- Mechanical verification of `resolved` entries (check that the cited resolving
  task is `[X]` in tasks.md, or that the fix is diff-visible) as hardening —
  an agent could otherwise mark a contradiction resolved without fixing it.
  Mitigation today: the never-delete rule preserves the record, and the
  halt/audit trail names every resolved record in the rationale.
- The halted run `2026-12-07_10-17-30-d3dc` (branch
  `002-i-d-like-you-to-implement-a`) can be re-driven once this fix lands on
  that branch: its stale report entry should be migrated to
  `{"detail": ..., "status": "resolved", "resolution": "T024"}` (or simply
  re-dispatched, since the new prompt rewrites the report each attempt).
- Consider the same lifecycle treatment if other gates ever gain
  report-shaped inputs (none today).
