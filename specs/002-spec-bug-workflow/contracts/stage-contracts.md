# Contract: Stage Graph & Per-Stage Contracts

**Covers**: FR-001–FR-015; the normative branching topology from spec.md's
Concept Flow chart. This is the authoritative edge list for
`src/workflows/spec-bug.ts`; every stage's logic lives in exported step
functions independently invocable and testable outside the workflow
(FR-015, constitution Principle VI).

## Graph (edges)

```text
guard ──▶ branch ──▶ const-check ──┬─ missing constitution ─▶ constitution ─▶ assess
   │                              ├─ exists but empty/unreadable ─▶ HALT (clear reason, distinct from missing)
   │                              └─ exists ─────────────────────────────▶ assess
   ├─ halt: unusable report (guard)        constitution ◀── speckit.constitution (bootstraps only when missing)
   └─ halt: active run for same slug (FR-012)

assess ──▶ triage ──┬─ unsupported ──────────────────────────▶ FAIL (structured message; no source touched yet)
                    ├─ not-a-bug ────────────────────────────▶ report (terminal: clean report, zero commits — SC-007)
                    └─ bug ─┬─ confirm mode ─▶ assess-confirm ─┬─ go ────▶ fix
                            │              (decline ─▶ HALT)   │
                            └─ unattended ─────────────────────▶ fix

fix ──▶ fix-outcome ──┬─ applied ────────────────────────────▶ test
                      └─ re-assess ──────────────────────────▶ assess   [backward]

test ──▶ verify-verdict ──┬─ verified ─┬─ confirm mode ─▶ verify-confirm ─┬─ go ────▶ commit (terminal: squash)
                          │            │                  (decline ─▶ HALT)
                          │            └─ unattended ─────────────────────▶ commit
                          ├─ partial ──────────────────────▶ fix          [backward]
                          └─ failed ───────────────────────▶ assess       [backward]
```

Every non-terminal verdict routes to its target unconditionally — no edge counts
arrivals or predicts exhaustion. The runner enforces the backward-jump cap on
the destination stage and halts the run when it trips (Budgets, below).

Confirmation mode (FR-013) inserts exactly the two checkpoints shown
(`assess-confirm`, `verify-confirm`); in unattended mode both route through.
Verdict routing between assess/fix/test is mechanical and never pauses.

**Budgets**: the three backward edges are bounded solely by the runner's native
caps (3 backward jumps per destination stage, 8-lap ceiling — the spec's
Assumption), configurable per run via `--max-jumps` / `--max-laps`. Route
functions route every non-terminal verdict to its target unconditionally; no
route counts arrivals or predicts exhaustion. The runner enforces the bound and
emits the halt record naming the destination stage; the outstanding findings
remain in the latest verdict channel's artifact (FR-006, SC-003; research R4).

**Vocabulary**: stage IDs are the kebab-case names above. Chart-node mapping:
CONSTCHECK/CONST → `const-check`/`constitution`; ASSESS → `assess` +
`triage`; FIX → `fix` + `fix-outcome`; TEST → `test` + `verify-verdict`;
COMMIT → `commit`; END (not-a-bug) → `report`; FAIL (unsupported) → halt route
from `triage`.

## Per-stage contracts

Notation: **dispatch** = how the stage runs (script | prompt→skill);
**in** = declared inputs; **out** = published channel + validation;
**fail** = failure behavior.

| Stage            | Dispatch                              | In                                     | Out                                                                                                           | Fail behavior                                                                     | Checkpoint?                                                                                                        |
| ---------------- | ------------------------------------- | -------------------------------------- | ------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `guard`          | script                                | raw `/wf` argument                     | GuardVerdict + parsed `report`, `mode`, `bugSlug`, `bugDirectory` (contracts/workflow-input.md)               | halt: empty/short report, invalid slug, or active run for same slug (names runId) | no                                                                                                                 |
| `branch`         | acts (script)                         | `bugSlug`                              | branch record — `bug/<bugSlug>` created/checked out from trigger-time HEAD (idempotent if exists and matches) | halt on git failure (trigger-time branch never receives commits — FR-009)         | no                                                                                                                 |
| `const-check`    | script (reuses `checkConstitution`)   | repo fs                                | `{ exists: boolean; usable: boolean }`                                                                        | never fails; result routes — exists-but-unusable halts with a clear reason        | no                                                                                                                 |
| `constitution`   | prompt → `speckit.constitution`       | repo context                           | `.specify/memory/constitution.md` (path handle)                                                               | halt before assess with reason                                                    | no (R6: zero-commit invariant on the not-a-bug path; the bootstrap file joins the terminal commit on the fix path) |
| `assess`         | prompt → `speckit.bug.assess`         | report text, explicit slug             | `.specify/bugs/<slug>/assessment.md` (path handle)                                                            | halt on stage failure (no assessment.md is a `triage` input, not a stage error)   | yes                                                                                                                |
| `triage`         | script (verdict extraction)           | assessment.md                          | `triage-verdict` channel — TriageVerdict (contracts/verdicts.schema.md)                                       | unparsable-but-present report ⇒ fail loudly; absent report ⇒ `unsupported`        | no (.rpiv artifact)                                                                                                |
| `assess-confirm` | prompt (parked question)              | triage verdict summary                 | decision JSON `.rpiv/artifacts/checkpoints/<runId>/assess-confirm.json`                                       | decline ⇒ HALT with structured report                                             | no                                                                                                                 |
| `fix`            | prompt → `speckit.bug.fix`            | assessment path, triage findings       | `.specify/bugs/<slug>/fix.md` + changed source paths (checkpointed together)                                  | halt on stage failure; deviation-not-applied routes via `fix-outcome`, not here   | yes (incl. changed source paths)                                                                                   |
| `fix-outcome`    | script (verdict extraction)           | fix.md                                 | `fix-outcome-verdict` channel — FixOutcomeVerdict                                                             | missing/unparsable fix.md ⇒ fail loudly                                           | no                                                                                                                 |
| `test`           | prompt → `speckit.bug.test`           | assessment + fix paths, reproduction   | `.specify/bugs/<slug>/test.md` (path handle); MUST NOT modify source (FR-005 dispatch obligation)             | halt on stage failure                                                             | yes                                                                                                                |
| `verify-verdict` | script (verdict extraction)           | test.md                                | `verify-verdict` channel — VerificationVerdict (incl. reproduction-exercised downgrade rule)                  | missing/unparsable test.md ⇒ fail loudly                                          | no                                                                                                                 |
| `verify-confirm` | prompt (parked question)              | verification verdict + patch summary   | decision JSON `.rpiv/artifacts/checkpoints/<runId>/verify-confirm.json`                                       | decline ⇒ HALT with structured report                                             | no                                                                                                                 |
| `commit`         | terminal prompt → rpiv `commit` skill | bug directory, branch, checkpoint list | one squashed structured commit on `bug/<bugSlug>` (FR-007)                                                    | loud failure — the final audit point                                              | exempt (it is the squash)                                                                                          |
| `report`         | terminal script                       | triage verdict                         | structured completion report (inline artifact + route note); zero source changes, zero commits (SC-007)       | n/a (always succeeds)                                                             | no                                                                                                                 |

## Dispatch obligations (PIPELINE ADDENDA — constitution VII)

Every skill dispatch prompt names the resolvable repo-relative skill path
(`.pi/prompts/speckit.bug.*.md`, `.pi/prompts/speckit.constitution.md`), makes
loading the skill first mandatory, and appends a subordinate addendum that
extends — never rewrites — the skill's contract:

- **assess**: the explicit bug slug (skill slug-resolution prompts must not
  engage); automated-mode semantics; the report text verbatim; the
  reconciliation note when re-entered after a crash.
- **fix**: the assessment path; the skill's native rules stand (stop editing +
  record under Deviations when the assessment was wrong); the fix stage is the
  only source-modifying stage; checkpoint directive stages `fix.md` + changed
  source paths.
- **test**: the assessment + fix paths; **no source modification of any kind**
  (FR-005); record `not-run`/`skipped` honestly rather than fabricating
  results (skill-native rule, restated).
- **constitution/confirm/commit**: reconciliation note; decision-recording
  paths; squash instructions (commit).

Skill files remain vanilla; `tests/unit/bug-prompts.test.ts` guards the
vanilla state of every skill file the workflow dispatches (Principle VII).

## Resume semantics (FR-010, SC-004)

Resume uses the runner's native trail (`/wf @<run-id>`): completed stages
replay from journaled output; the run re-enters at the pending stage. No
custom artifact-diff replay pass. Every prompt stage re-entered after a crash
carries `buildReconciliationNote` instructing the agent to inspect the working
tree for the crashed attempt's partial edits and reconcile them before
deciding anew.
