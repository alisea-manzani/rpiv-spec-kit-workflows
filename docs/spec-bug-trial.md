# SC-005 Trial Record — spec-bug (T037)

Hand-edited record of the spec-bug live validation (quickstart Scenarios 1–8)
and the SC-005 live trial (Scenario 9). Test output does NOT land here — the
mock-host rehearsal writes timestamped artifacts under
`.rpiv/artifacts/trials/` (T040).

## Mock-Host Rehearsal (T032)

Deterministic 10-brief rehearsal of Scenario 9: **9/10 successes** (bar ≥ 8;
not-a-bug outcomes count per the spec's Assumptions). Latest artifact: see the
newest `spec-bug-rehearsal-*.md` under `.rpiv/artifacts/trials/`. The recorded
selection (B01–B10: 6 bug, 2 not-a-bug, 1 not-a-bug-via-documented-behavior,
1 unsupported) makes the trial repeatable.

## LIVE Validation — status

⚠️ **Record loss (2026-12-09 converge gate run)**: the accumulated live
validation log from the 2026-12-08/09 passes was overwritten by
`tests/integration/spec-bug.trial.test.ts` (it rewrote this file on every
`npm test` run) and was uncommitted — it is not recoverable from git. Root
cause fixed by T040 (rehearsal record relocated out of `docs/`).

What the lost log recorded (reconstructed from session notes; run trails and
verdict artifacts under `.rpiv/workflows/runs/` and `.rpiv/artifacts/verdicts/`
remain as primary evidence):

- **2026-12-08/09 live passes**: Scenarios 2 (not-a-bug), 6, 7 (constitution),
  and parts of 1 were exercised live against a scratch project.
- **Run ids**: `2026-12-09_13-44-58-f79a` (Scenario 2), `2026-12-09_14-52-23-eaad`
  (Scenario 7b, missing-constitution bootstrap), `2026-12-09_13-48-46-f177`
  (Scenario 1 happy path, incl. resume re-entering at `commit` — SC-004 ✓).
- **Findings**: F1 (assess checkpoint committed on the not-a-bug path —
  remediated by T038), F2 (duplicated checkpoint mechanism — remediated by
  T039), F3 (environmental blocker: headless child sessions cannot answer
  parked go-ahead questions, so the terminal squash/commit could not complete
  headlessly).
- **Remediation note (T038/T039 complete)**: both findings verified fixed in
  code and covered by tests (`tests/integration/spec-bug.routing.test.ts`,
  `tests/unit/bug-prompts.test.ts`); full gate suite green afterwards.

## Remaining T037 work

1. **Re-verify live after T038/T039**: Scenario 1 (happy path to the single
   squashed structured commit) and Scenarios 2/7b (not-a-bug zero-commit) on
   a clean tree with fresh slugs — the prior passes predate the fixes.
2. **Scenario 8 (confirmation mode)**: requires a human at the keyboard (TUI
   or RPC client answering parked questions); not achievable headless (F3).
3. **SC-005 live trial**: ≥10 representative bug reports drawn from real
   historical reports (not the mock briefs), unattended, with the selection
   recorded here alongside results so the trial is repeatable/auditable;
   blocked by F3 for the parked-question paths — run interactively.

Record live outcomes below as they are executed:

| Date | Scenario(s) | Run id | Outcome | Notes |
| ---- | ----------- | ------ | ------- | ----- |
| —    | —           | —      | —       | pending |