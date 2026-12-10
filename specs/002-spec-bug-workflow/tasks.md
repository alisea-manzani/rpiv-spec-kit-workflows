---
description: "Task list for the Automated Spec-Kit Bugfix Workflow (spec-bug)"
---

# Tasks: Automated Spec-Kit Bugfix Workflow (`spec-bug`)

**Input**: Design documents from `/specs/002-spec-bug-workflow/`

**Prerequisites**: plan.md (required), spec.md (required for user stories), research.md, data-model.md, contracts/, quickstart.md

**Tests**: INCLUDED — the constitution's Principle II (Test-First) is binding on
this feature (plan.md, Constitution Check row II): unit tests per step contract
and schema accept/reject tests, plus composed integration tests against the
deterministic mock host (`tests/integration/helpers/mock-host.ts`). Tests are
written and failing before their implementation task.

**Organization**: Tasks are grouped by user story (US1 P1, US2 P2, US3 P3 from
spec.md) to enable independent implementation and testing of each story.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: Which user story this task belongs to (US1, US2, US3)
- Exact file paths included in every task description

## Path Conventions

Single-project layout (plan.md, "Structure Decision"): workflow graph in
`src/workflows/`, step modules in `src/steps/`, schemas in `src/schemas/`,
tests under `tests/unit/` and `tests/integration/`, workflow config at
`.rpiv/workflows/config.ts`.

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Baseline verification before feature work (the project itself already exists — this is a workflow-definition package, not a greenfield init).

- [x] T001 Verify baseline gates are green on branch `002-spec-bug-workflow`: run `npm ci`, `npm run typecheck`, `npm run lint`, `npm test`; all must pass before any feature task (no file changes)

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Shared schemas and the registration-envelope form that every user story builds on.

**⚠️ CRITICAL**: No user story work can begin until this phase is complete

- [x] T002 [P] Write additive GuardVerdict extension tests in tests/unit/run-guard.test.ts: optional `bugSlug` field accepted and defaulted; existing `spec-build` guard behavior and consumers unchanged (schema-versioned per contracts/verdicts.schema.md "GuardVerdict")
- [x] T003 [P] Extend GuardVerdictSchema in src/schemas/run-guard.ts with an optional `bugSlug?: string` field — additive MINOR change (constitution Principle V); the run-record scan key becomes `(workflow === "spec-bug", bugSlug)` per data-model.md §7 GuardVerdict (reuse + extension) and §1 Bug Run `workflow`/`bugSlug` fields; sibling consumers keep passing untouched
- [x] T004 [P] Create src/schemas/bug-verdict.ts with TypeBox `TriageVerdictSchema`, `FixOutcomeVerdictSchema`, `VerificationVerdictSchema`, shared `VerdictFinding`/`VerdictBase` shapes, and a declared schema-version constant — exactly per contracts/verdicts.schema.md; every verdict carries `bugSlug`, `outcome`, and severity-tagged `findings[]` per data-model.md §7 Verdicts (FR-008)
- [x] T005 [P] Write schema accept/reject tests in tests/unit/bug-verdicts.test.ts (schemas section): each verdict schema accepts the contract's shape and rejects missing `bugSlug`/`outcome`/`findings`, invalid outcome literals, and bad severity values (contracts/verdicts.schema.md tables)
- [x] T006 [P] Convert .rpiv/workflows/config.ts to the runner's envelope form (`{ workflows: [...], default: "spec-build" }`, rpiv-workflow docs "Config files") preserving the existing spec-build registration and its checkpoint lifecycle registrations; `npm test` stays green after conversion

**Checkpoint**: Foundation ready — shared verdict schemas and multi-workflow registration in place; user story implementation can now begin in parallel

---

## Phase 3: User Story 1 — One Command Drives the Full Bug Repair (Priority: P1) 🎯 MVP

**Goal**: A single `/wf spec-bug <report> [--slug <slug>]` trigger carries a reproducible bug through constitution check → assessment → fix → verification → commit, ending in exactly one structured commit on a dedicated `bug/<slug>` branch with the bug directory as the audit trail (FR-001–FR-011 happy path).

**Independent Test**: quickstart.md Scenario 1 — trigger with a seeded reproducible bug in a scratch project; an `assessment.md`, `fix.md`, and `test.md` (with exercised reproduction evidence) appear under `.specify/bugs/<slug>/` with checkpoint commits, and the branch ends with exactly one squashed structured commit — no manual stage invocation.

### Tests for User Story 1 (test-first, Principle II) ⚠️ Write first — must fail

- [x] T007 [P] [US1] Write input-parsing accept/reject matrix tests in tests/unit/bug-input.test.ts: explicit `--slug` honored anywhere and stripped from the report; deterministic slug derivation (first 6 meaningful words, filler skipped, ≤63-char word-boundary truncation); `--confirm` recognized only in leading/trailing position; `--name <alias>` passed through untouched; empty/whitespace-only and <12-non-space-char reports rejected with actionable messages; invalid `--slug` normalization halts naming the token (contracts/workflow-input.md "Parsing contract" + "Rejection rules")
- [x] T008 [P] [US1] Write verdict-parser tests in tests/unit/bug-verdicts.test.ts (parsers section): triage parsing of `- **Verdict**: valid` / `likely valid, needs reproduction` / `invalid` and absent-report ⇒ `unsupported` (data-model.md §4 Assessment `Verdict`/`Severity`, Absence rule); fix-outcome parsing of `- **Status**: applied` / `partial` / `not-applied` plus wrong-assessment Deviations entries (data-model.md §5 Change Record `Status`/Deviations); verify parsing of `- **Result**: verified` / `partial` / `failed` with the reproductionExercised downgrade rule (data-model.md §6 Verification Report `Result`, contracts/verdicts.schema.md downgrade rule); malformed/unparsable reports fail loudly
- [x] T009 [P] [US1] Write prompt-builder tests in tests/unit/bug-prompts.test.ts: each dispatch prompt names the resolvable repo-relative skill path, makes skill loading mandatory, and appends the subordinate addenda from contracts/stage-contracts.md "Dispatch obligations" (slug/automated-mode for assess; assessment path + only-source-modifying-stage for fix; no-source-modification for test; reconciliation-note slot; squash instructions for commit); vanilla-state guard asserts `.pi/prompts/speckit.bug.{assess,fix,test}.md` and `.pi/prompts/speckit.constitution.md` are unmodified (constitution Principle VII)
- [x] T010 [P] [US1] Write routing tests in tests/unit/bug-routes.test.ts (happy-path branches): triage `bug` → `fix` (unattended) or `assess-confirm` (confirm mode); fix-outcome `applied` → `test`; verification `verified` → `commit` (unattended) or `verify-confirm` (confirm mode); edge functions are pure functions of folded state + verdict JSON (contracts/stage-contracts.md graph)

### Implementation for User Story 1

- [x] T011 [US1] Implement exported `parseBugInput(raw, opts)` in src/steps/bug-input.ts (FR-001, FR-015): strip/trim trigger, `--slug`, `--confirm`, `--name` tokens; deterministic slug derivation; rejection gates. Constrained fields per data-model.md: §2 Bug Report (report text ≥ 12 non-space characters, actionable halt messages), §1 Bug Run `bugSlug` (`^[a-z0-9][a-z0-9-]*$`, ≤ 63 chars, explicit `--slug` wins), §1 Bug Run `mode` (`"unattended" | "confirm"`, default unattended), §1 Bug Run `bugDirectory` (`.specify/bugs/<bugSlug>/`, resolves inside repo root)
- [x] T012 [US1] Implement exported deterministic parsers `parseTriageVerdict`, `parseFixOutcomeVerdict`, `parseVerificationVerdict` in src/steps/bug-verdicts.ts (FR-008, FR-014): assess report absent after the assess stage ⇒ `outcome: "unsupported"` per data-model.md §4 Assessment Absence rule; triage outcome mapping + severity/clarification findings per data-model.md §4 Assessment `Verdict`/`Severity`; fix-outcome mapping (`applied` → `"applied"`; `not-applied`/`partial` or wrong-assessment deviation → `"re-assess"` with deviation findings) per data-model.md §5 Change Record; verification mapping with `reproductionExercised` from the Checks Performed table and the over-claim downgrade (`verified` without exercised reproduction ⇒ `partial` + high-severity finding) per data-model.md §6 Verification Report; verdict JSON validated against src/schemas/bug-verdict.ts and written under `.rpiv/artifacts/verdicts/<run-id>/` (data-model.md §7)
- [x] T013 [US1] Implement exported edge functions `triageRoute`, `fixOutcomeRoute`, `verifyRoute` in src/steps/bug-routes.ts (happy-path branches only; backward edges/budget handled in US2): mode-aware routing so unattended runs route straight through `assess-confirm`/`verify-confirm` (`readsData: false` per contracts/workflow-input.md); verdicts read from folded state channels only — never prose (FR-008)
- [x] T014 [US1] Implement exported dispatch prompt builders in src/steps/bug-prompts.ts: `assessPrompt`, `fixPrompt`, `testPrompt`, bug-variant `constitutionPrompt`, bug-variant `confirmCheckpointPrompt`, and squash-instructing `commitPrompt` — each names the skill path, mandates loading, appends the pipeline addendum (bug slug, automated-mode semantics, reconciliation-note slot), and reuses sibling builders from src/steps/prompts.ts where shapes match (constitution Principle VI); skill files under `.pi/prompts/` remain vanilla
- [x] T015 [US1] Author the `defineWorkflow` graph in src/workflows/spec-bug.ts with all 14 stages (`guard`, `branch`, `const-check`, `constitution`, `assess`, `triage`, `assess-confirm`, `fix`, `fix-outcome`, `test`, `verify-verdict`, `verify-confirm`, `commit`, `report`) wiring the happy-path edges of contracts/stage-contracts.md: guard parses via parseBugInput; branch creates/checks out `bug/<bugSlug>` from trigger-time HEAD via `checkoutFeatureBranch` (src/steps/branch.ts, additive bug-name usage only — FR-009); const-check reuses `checkConstitution` (src/steps/guard.ts); verdict script stages declare their `outputSchema`s; terminal `commit` invokes the rpiv `commit` skill prompt; terminal `report` stub lands the not-a-bug completion (full behavior in US2)
- [x] T016 [US1] Register `spec-bug` in the .rpiv/workflows/config.ts envelope (default remains `spec-build`) and register the checkpoint lifecycle for the `assess`, `fix`, `test` stages — exempt: `guard`, `branch`, `const-check`, `constitution`, verdict/confirm stages, and `commit` (the squash); checkpoint commit messages follow `chore(spec-bug): checkpoint <stage> — bug <slug>` and the fix checkpoint also stages changed source paths, reusing `commitCheckpoint`/`checkpointDirective` from src/steps/checkpoints.ts per data-model.md §9 Checkpoint Commit
- [x] T017 [US1] Write the `validateWorkflow()` contract test in tests/unit/spec-bug.contract.test.ts (mirroring tests/unit/spec-build.contract.test.ts): zero errors; stage IDs, channels, and edges match contracts/stage-contracts.md's authoritative graph
- [x] T018 [US1] Write the happy-path integration test in tests/integration/spec-bug.happy.test.ts against tests/integration/helpers/mock-host.ts (quickstart.md Scenario 1): guard → branch → const-check → assess → triage(bug) → fix → test → verify(verified) → commit; checkpoint commits after assess/fix/test; exactly one squashed structured commit on `bug/<slug>`; no interactive exchanges

**Checkpoint**: At this point, User Story 1 (MVP) should be fully functional and testable independently — one trigger produces a verified, committed repair

---

## Phase 4: User Story 2 — Verdict-Driven Routing with Bounded Repair Loops (Priority: P2)

**Goal**: Every non-happy routing decision is deterministic and auditable: `unsupported` fails loudly before any source change; `not-a-bug` completes with a clean report and zero commits; `partial` returns to fix; `failed` returns to assessment carrying the verification evidence; exhausted loop budgets halt with a structured report (FR-003, FR-006, FR-008).

**Independent Test**: quickstart.md Scenarios 2–4 — a not-a-bug report ends at `report` with zero commits and no source changes; an unintelligible report fails before any edit; a deliberately insufficient first fix routes through `partial`→fix / `failed`→assess loops and halts with a structured report when the budget is spent — never advancing to commit with an unverified fix.

### Tests for User Story 2 (test-first) ⚠️ Write first — must fail

- [x] T019 [P] [US2] Extend tests/unit/bug-routes.test.ts with the remaining branches: triage `unsupported` → FAIL halt with structured message; triage `not-a-bug` → terminal `report`; fix-outcome `re-assess` → backward edge to `assess` with deviation findings (budget left) and budget-spent → HALT; verification `partial` → backward edge to `fix`; verification `failed` → backward edge to `assess` with verdict findings as evidence; budget exhaustion routes to halt with `setRouteNote` naming the stopping stage + outstanding findings (contracts/stage-contracts.md graph + budgets paragraph, FR-006/SC-003) — **superseded by T033/T034 (Phase 7)**: the budget-spent branches are removed; the runner enforces the cap

### Implementation for User Story 2

- [x] T020 [US2] Implement backward-edge budget accounting and spent-route detection in src/steps/bug-routes.ts: per-destination arrival counting under the runner's native caps (3 backward jumps per destination, 8-lap ceiling — spec Assumptions, research R4); when spent, route to halt with a structured report (`setRouteNote`) naming the stopping stage and the latest verdict channel's findings (FR-006, SC-002/SC-003) — **superseded by T034 (Phase 7)**: the arrival counter is removed; see research R4 Reversal
- [x] T021 [US2] Implement the terminal `report` stage behavior in src/workflows/spec-bug.ts: the not-a-bug completion report as inline artifact + route note with zero source changes and zero commits, and the constitution-bootstrap scoped exception (bootstrapped file stays untracked, named in the report) per data-model.md §6 terminal not-a-bug path (SC-007); plus the `unsupported` FAIL message path (FR-003 — fails before any source code is touched)
- [x] T022 [US2] Wire the remaining backward edges and halt routes into the src/workflows/spec-bug.ts graph: `fix-outcome` re-assess → `assess`; `verify-verdict` partial → `fix`, failed → `assess`; each budget-spent variant → halt (contracts/stage-contracts.md graph) — **partly superseded by T034 (Phase 7)**: the budget-spent variants no longer exist as edges
- [x] T023 [US2] Write routing integration tests in tests/integration/spec-bug.routing.test.ts (quickstart.md Scenarios 2–4 against tests/integration/helpers/mock-host.ts): not-a-bug zero-commit completion; unsupported loud fail with untouched working tree; partial→fix and failed→assess loops re-verifying within budget; budget-exhausted halt reporting the stopping stage and findings — **budget-exhausted case superseded by T033 (Phase 7)**

**Checkpoint**: User Stories 1 and 2 both work independently — routing is trustworthy and bounded

---

## Phase 5: User Story 3 — Safe Operation: Onboarding, Isolation, and Recoverability (Priority: P3)

**Goal**: The workflow is safe on uninitialized projects (constitution bootstrap), isolated per bug (same-slug active-run guard), recoverable after interruption (native resume + reconciliation note), and supports confirmation mode with exactly two parked review points (FR-002, FR-010, FR-012, FR-013).

**Independent Test**: quickstart.md Scenarios 5–8 — resume after interruption re-enters at the pending stage without re-executing completed ones; a same-slug trigger is refused while another slug runs normally; a missing constitution is bootstrapped before assessment while an empty/unreadable one halts with a distinct reason; `--confirm` pauses exactly twice and decline halts with a structured report.

### Tests for User Story 3 (test-first) ⚠️ Write first — must fail

- [x] T024 [P] [US3] Write per-bug guard tests in tests/unit/bug-guard.test.ts: refusal of a second run for a slug with an `active` run (reports the blocking run's id); independence across slugs; scan keyed on `(workflow === "spec-bug", bugSlug)` reusing `scanActiveRuns` (src/steps/guard.ts, already workflow-name-parameterized); terminal statuses (`completed`/`halted`) never block (data-model.md §1 Bug Run status rules, §7 GuardVerdict)
- [x] T025 [P] [US3] Write safety integration tests in tests/integration/spec-bug.safety.test.ts (quickstart.md Scenarios 5–7 against tests/integration/helpers/mock-host.ts): constitution missing → bootstrap stage runs before assessment, constitution present → skipped, constitution empty/unreadable → halt with a reason distinct from "missing" (data-model.md §8 Constitution `exists`/`usable`); interrupted run resumes without re-executing completed stages (SC-004); same-slug trigger refused, other slug unaffected
- [x] T026 [P] [US3] Write confirmation-mode integration tests in tests/integration/spec-bug.confirm.test.ts (quickstart.md Scenario 8): `--confirm` pauses at exactly two parked questions (`assess-confirm` after assessment, `verify-confirm` before commit); explicit go-ahead advances; decline at either point halts with a structured report naming the checkpoint; unattended mode runs the same graph with zero pauses (contracts/workflow-input.md confirmation-mode behavior contract)

### Implementation for User Story 3

- [x] T027 [US3] Implement exported `checkBugRunGuard` in src/steps/bug-guard.ts using `scanActiveRuns` (src/steps/guard.ts) keyed on `(workflow === "spec-bug", bugSlug)` per data-model.md §1 Bug Run `workflow`/`bugSlug`/status rules and §7 GuardVerdict (additive `bugSlug` from T003); wire into the `guard` stage of src/workflows/spec-bug.ts so same-slug overlap is refused with the active run's id (FR-012)
- [x] T028 [US3] Wire constitution routing and crash reconciliation into src/workflows/spec-bug.ts + src/steps/bug-prompts.ts: const-check routes missing → `constitution` bootstrap stage, exists-but-unusable → halt with a distinct reason (data-model.md §8 Constitution); every prompt stage re-entered after a crash carries `buildReconciliationNote` (src/steps/checkpoints.ts) instructing the agent to inspect the working tree for partial edits and reconcile before deciding anew (FR-010, SC-004)
- [x] T029 [US3] Wire confirmation-mode checkpoints into src/workflows/spec-bug.ts: `assess-confirm` and `verify-confirm` as parked go-ahead questions reading the mode flag from guard parse output (data-model.md §1 Bug Run `mode`); decision JSON recorded at `.rpiv/artifacts/checkpoints/<runId>/<checkpoint>.json`; decline halts with a structured report naming the checkpoint (FR-013)

**Checkpoint**: All user stories should now be independently functional

---

## Phase 6: Polish & Cross-Cutting Concerns

- [x] T030 [P] Write docs/spec-bug.md: `/wf spec-bug` usage (trigger syntax, `--slug`/`--confirm`/`--name`), the stage graph at a glance, and the reuse decisions recorded in research.md R7/R8 (guard scanning, branch checkout, checkpoint machinery, reconciliation notes, confirm gating, commit skill)
- [x] T031 Run the full automated gate suite in order and confirm all green: `npm run typecheck` → `npm run lint` → `npm test` (quickstart.md "Automated gates"; quality-gate constitution row)
- [x] T032 Validate quickstart.md Scenarios 1–8 manually against a scratch project and record results; schedule the SC-005 trial (Scenario 9: ≥10 representative historical bug reports unattended, selection recorded with results so the trial is repeatable — spec SC-005)

---

## Phase 7: Budget consolidation — remove the app-layer side counter (spec revision)

**Purpose**: The spec revision (contracts/stage-contracts.md "Budgets"; research R4 Reversal) makes the runner's native backward-jump caps the sole budget. The application-layer arrival counter and the structured budget-exhaustion halt note it existed to produce are removed; T019/T020/T022 above describe the superseded design.

- [x] T033 Test-first: rewrite tests/unit/bug-routes.test.ts and tests/integration/spec-bug.routing.test.ts so a failing/partial verdict routes to its target unconditionally on every visit, and delete the budget-spent halt cases (the T019/T020 assertions of `backwardBudgetSpent` and the "halts with a structured report when the repair budget is spent" case) — blocked by nothing, per contracts/stage-contracts.md "Budgets" (FR-006, SC-003) (contradicts T020)
- [x] T034 Remove the side counter from src/steps/bug-routes.ts: delete `MAX_BACKWARD_JUMPS`, `backwardBudgetSpent()`, `findingsInline()`, and the spent-branch `setRouteNote` halts in the fix-outcome and verify-verdict routes; each route keeps its verdict-driven target selection and halts only on the terminal verdict-less cases — blocked by T033 (contracts/stage-contracts.md "Budgets") (contradicts T020)
- [x] T035 Re-run the full gate suite (`npm run typecheck` → `npm run lint` → `npm test`) and confirm green after the removal — blocked by T034 (quickstart.md "Automated gates")
- [x] T036 Update docs/spec-bug.md's budget paragraph to the runner-only budget (per-run `--max-jumps` / `--max-laps`; exhaustion reported by the runner's halt record; findings read from the latest verdict artifact) — blocked by T034 (FR-006, SC-003)

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: No dependencies — start immediately
- **Foundational (Phase 2)**: Depends on Setup — BLOCKS all user stories (shared verdict schemas + envelope config)
- **User Stories (Phases 3–5)**: All depend on Foundational completion; US2 and US3 may proceed in parallel with US1's later tasks if staffed, but note US2 extends files US1 creates (`src/steps/bug-routes.ts`, `src/workflows/spec-bug.ts`) — sequential P1 → P2 → P3 is the safe order
- **Polish (Phase 6)**: Depends on all user stories being complete
- **Budget consolidation (Phase 7)**: supersedes the budget-exhaustion behavior described in T019/T020/T022/T023; must complete before merge so the app layer imposes no iteration bound of its own (FR-006). Order: T033 → T034 → T035 ∥ T036

### User Story Dependencies

- **US1 (P1)**: After Foundational — no dependencies on other stories (MVP)
- **US2 (P2)**: After Foundational; integrates with US1's graph and route file (extends, does not fork)
- **US3 (P3)**: After Foundational; integrates with US1's graph and prompt builders; guard work (T024/T027) is independently testable as soon as Foundational lands

### Within Each User Story

- Tests MUST be written and FAIL before the corresponding implementation
- Schemas/parsers before routes before graph wiring before integration tests
- Story complete before moving to the next priority

### Parallel Opportunities

- Phase 2: T002–T006 all touch different files — fully parallel
- Phase 3: T007–T010 (tests) are four different files — fully parallel; T013/T014 can follow in parallel once T012 lands
- Phase 4: T019 parallel with nothing (extends US1's test file — after T010); T020/T021 are different files — parallel after T019
- Phase 5: T024–T026 (three different test files) — fully parallel
- Phase 6: T030 parallel with T031

---

## Parallel Example: User Story 1

```bash
# Launch all US1 tests together (different files, all must fail first):
Task: "Input-parsing matrix in tests/unit/bug-input.test.ts"
Task: "Verdict-parser tests in tests/unit/bug-verdicts.test.ts"
Task: "Prompt-builder + vanilla-guard tests in tests/unit/bug-prompts.test.ts"
Task: "Happy-path route tests in tests/unit/bug-routes.test.ts"

# Then implementation (sequential dependencies):
parseBugInput → parsers → routes + prompt builders (parallel) → graph → config/lifecycle → contract test → integration test
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Complete Phase 1: Setup (baseline gates green)
2. Complete Phase 2: Foundational (CRITICAL — blocks all stories)
3. Complete Phase 3: User Story 1
4. **STOP and VALIDATE**: run quickstart Scenario 1 independently
5. Demo: one `/wf spec-bug` trigger → verified squashed commit

### Incremental Delivery

1. Setup + Foundational → schemas and registration ready
2. - US1 → automated happy path (MVP!)
3. - US2 → trustworthy bounded routing (not-a-bug, unsupported, loops)
4. - US3 → safe operation (bootstrap, guard, resume, confirmation mode)
5. Polish → docs, full gates, quickstart validation, SC-005 trial

### Notes

- Every step module, route, and prompt builder is an exported function with declared input/output types, invocable without instantiating the graph (FR-015)
- `.pi/prompts/speckit.*.md` skill files MUST remain vanilla — all pipeline obligations ride dispatch addenda (constitution Principle VII; guarded by T009)
- Commit after each task or logical group; every non-gate stage checkpoints on the feature branch and the trigger-time branch never receives run commits (FR-009/FR-010)
- Routing consumes only schema-validated verdict JSON — never prose reports (FR-008, SC-002)

## Phase 8: Convergence

- [ ] T037 Execute the live validation T032 left scheduled per docs/spec-bug-trial.md: run quickstart.md Scenarios 1–8 manually against a scratch project, and the live SC-005 trial (Scenario 9) — ≥10 representative bug reports drawn from real historical reports (not mock-host briefs), unattended, with the selection recorded alongside the results so the trial is repeatable/auditable; record outcomes in docs/spec-bug-trial.md — SC-005, T032 evidence gap (partial)

## Phase 9: Convergence

- [x] T038 Enforce the not-a-bug zero-commit invariant: `assess` is in `SPEC_BUG_CHECKPOINT_STAGES` and its lifecycle listener commits the assess artifact before triage can route `not-a-bug`, so not-a-bug runs produce checkpoint commits (observed live in runs `2026-12-09_13-44-58-f79a` and `2026-12-09_14-52-23-eaad`, docs/spec-bug-trial.md F1) — defer or withhold the assess checkpoint until triage has routed to `bug` (or equivalent fix) in src/steps/bug-checkpoints.ts / src/workflows/spec-bug.ts, and extend tests/integration/spec-bug.routing.test.ts (or a new spec-bug test) to register the checkpoint lifecycle so the zero-commit path is covered; re-run the full gate suite (SC-007, data-model.md §6 terminal not-a-bug path) (contradicts)
- [x] T039 Remove the duplicated checkpoint mechanism: every checkpointed stage commits twice — the dispatch prompt's CHECKPOINT-CMD directive (src/steps/bug-prompts.ts `checkpointDirective` reuse) AND the config lifecycle registration (src/steps/bug-checkpoints.ts), e.g. `3e065f6` + `61fb631` on `bug/workflow-failed-message-error-workflow`; keep the single lifecycle mechanism designed in T016 and drop/neutralize the in-prompt directive for spec-bug stages (Principle VI: reuse must not double-apply); update tests/unit/bug-prompts.test.ts accordingly and re-run the full gate suite (plan: T016 checkpoint lifecycle, data-model.md §9) (partial)

## Phase 10: Convergence

- [x] T040 Stop the SC-005 rehearsal test from clobbering the live trial record: tests/integration/spec-bug.trial.test.ts unconditionally overwrites docs/spec-bug-trial.md on every `npm test` run, which destroyed the accumulated LIVE validation log (2026-12-08/09 passes — run ids 2026-12-09_13-44-58-f79a, 2026-12-09_14-52-23-eaad, 2026-12-09_13-48-46-f177; findings F1/F2/F3; the T037 resume runbook; and the T038/T039 remediation note — observed during the 2026-12-09 converge gate run; the log was uncommitted and is not recoverable from git). Redirect the rehearsal record to a non-destructive path (e.g. docs/spec-bug-trial-mock.md or a run-scoped .rpiv/artifacts/ location, updating the test's header comment), then restore the live-validation log content into docs/spec-bug-trial.md so T037 can record Scenarios 1–8 and the SC-005 live trial there without the next gate run erasing it — re-run the full gate suite (typecheck → lint → test) and confirm docs/spec-bug-trial.md survives `npm test` unchanged (SC-005 audit-trail requirement, T037 recording obligation) (contradicts) — DONE: the rehearsal record is now written to `.rpiv/artifacts/trials/spec-bug-rehearsal-<UTC-timestamp>.md` with the workflow version embedded (tests/integration/spec-bug.trial.test.ts); docs/spec-bug-trial.md is hand-edited again (live-trial record with the loss disclosure and reconstructed run-id/findings summary); full gate suite green and `md5sum -c` confirms docs/spec-bug-trial.md unchanged across `npm test`
