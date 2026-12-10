# Quickstart: Validating the spec-bug Workflow

**Feature**: `002-spec-bug-workflow` | Validation/run guide — implementation
details live in `tasks.md`; contracts referenced here, not duplicated:
[stage-contracts.md](./contracts/stage-contracts.md),
[verdicts.schema.md](./contracts/verdicts.schema.md),
[workflow-input.md](./contracts/workflow-input.md).

## Prerequisites

- Node.js 22 LTS; repo dependencies installed (`npm ci`).
- A pi session with the `rpiv-pi` extension and the spec-kit integration
  (`.pi/prompts/speckit.bug.{assess,fix,test}.md` + `speckit.constitution.md`
  present and vanilla).
- Both workflows registered: `.rpiv/workflows/config.ts` in envelope form
  exporting `spec-build` and `spec-bug` (default remains `spec-build`).

## Automated gates (run first, in order)

```bash
npm run typecheck   # tsc --noEmit
npm run lint        # eslint + prettier --check
npm test            # vitest run — unit + contract + integration
```

Expected: all green. The unit suite covers input parsing, the per-bug guard,
the three verdict parsers (including malformed/missing reports), every route
branch, and prompt addenda; the integration suite
runs the composed graph against the deterministic mock host (scenarios 1–6
below, mocked); `validateWorkflow()` reports zero errors.

## Scenario 1 — Happy path: one trigger, verified squashed commit (US1, SC-001)

1. In a scratch project with a ratified constitution, seed a small real bug
   (e.g. an off-by-one in a pure function) with a written reproduction.
2. Trigger: `/wf spec-bug <symptom + repro steps + expected behavior> --slug seeded-off-by-one`
3. Expected: the run creates `bug/seeded-off-by-one` from the trigger-time
   HEAD; `.specify/bugs/seeded-off-by-one/` gains `assessment.md` → `fix.md`
   → `test.md` with checkpoint commits after each; the final state is exactly
   **one** structured commit on the branch squashing the checkpoints; the
   reproduction no longer fails; no interactive exchanges occurred.

## Scenario 2 — Not a bug: clean terminal report, zero commits (US2, SC-007)

1. Trigger with a report describing intended behavior (e.g. "function returns
   reversed order — it's documented that way"): `/wf spec-bug ... --slug not-a-really-bug`
2. Expected: `triage` emits `not-a-bug`; the run completes at the `report`
   stage with a clear structured report; `git status` shows no source changes
   and the branch history gained **no commits** from the run.

## Scenario 3 — Unsupported diagnosis: loud fail before any edit (US2)

1. Trigger with an empty-when-stripped, unrelated, or spam report that passes
   the guard's length gate but is unintelligible: `/wf spec-bug "asdf qwerty
zxcv" --slug gibberish-report`
2. Expected: the assess skill early-exits without `assessment.md`; `triage`
   emits `unsupported`; the workflow FAILs with an appropriate message; no
   source file was touched (verify with `git status`).

## Scenario 4 — Verdict routing with bounded loops (US2, SC-003)

1. Seed a bug whose first fix is deliberately insufficient (e.g. fix one call
   site of a multi-site defect). Trigger unattended.
2. Expected: the first verification returns `partial` or `failed`; the run
   routes to `fix` (partial) or `assess` (failed — the re-assessment prompt
   carries the verification findings as evidence) without asking anything;
   re-verification happens within budget. If the defect stays unfixable, the
   run halts at the runner's backward-jump halt record naming the destination
   stage, with the outstanding findings in the latest verdict artifact — it
   never loops past the budget and never advances to commit with an unverified
   fix.

## Scenario 5 — Resume after interruption (US3, SC-004)

1. Trigger a run; interrupt it (end the session) after the assessment stage
   completed (checkpoint commit present, no `fix.md` yet).
2. Resume: `/wf @<run-id>` (run id from the refusal/halt message or
   `.rpiv/workflows/runs/`).
3. Expected: the run re-enters at the fix stage; the assessment is **not**
   re-executed (trail replay); if the crash left partial edits, the fix
   dispatch carries the reconciliation note.

## Scenario 6 — Per-bug active-run guard (US3, FR-012)

1. With a run active for slug `alpha`, trigger `/wf spec-bug ... --slug alpha`
   again, and separately `--slug beta`.
2. Expected: the `alpha` trigger is refused, reporting the active run's id;
   the `beta` trigger starts normally (per-slug isolation).

## Scenario 7 — Constitution bootstrap (US3, FR-002)

1. In a scratch project **without** `.specify/memory/constitution.md`, trigger
   any valid run. Expected: the `constitution` stage runs first (creating the
   file) and assessment follows. With a constitution present, the stage is
   skipped. With an empty/unreadable constitution, the run halts before
   assessment with a reason distinct from "missing".

## Scenario 8 — Confirmation mode (FR-013)

1. Trigger with `--confirm`. Expected pauses: after the assessment (diagnosis
   - proposed remediation) and after verification (patch + evidence), each
     requiring an explicit go-ahead; decline at either point halts with a
     structured report. Without `--confirm`, the same run is fully unattended.

## Scenario 9 — SC-005 trial (manual, post-implementation)

Run at least 10 representative historical bug reports (small/medium scope,
multiple defect classes) unattended against a scratch copy of the project;
record the report selection with the results so the trial is repeatable.
Expected: ≥ 8 reach a verified, committed state with no manual stage
invocation; "not a bug" outcomes count as successes per the spec's
Assumptions.
