# Tasks: Automated Spec-Kit Build Workflow

**Input**: Design documents from `/specs/001-spec-build-workflow/`

**Prerequisites**: plan.md (required), spec.md (required), research.md, data-model.md, contracts/

**Tests**: INCLUDED — the project constitution (Principle II, NON-NEGOTIABLE) mandates test-first development: tests are written and must fail before implementation in every phase.

**Organization**: Tasks are grouped by user story to enable independent implementation and testing of each story.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: Which user story this task belongs to (US1, US2, US3)
- Exact file paths included in every task description

## Path Conventions

Single-project TypeScript layout per plan.md: `src/workflows/`, `src/steps/`, `src/schemas/`, `tests/unit/`, `tests/integration/`, registration at `.rpiv/workflows/config.ts`.

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Project initialization and toolchain per plan.md Technical Context and research R10 (Node 22 LTS, ESM, TypeScript strict).

- [x] T001 Initialize Node 22 ESM package.json (`"type": "module"`) with scripts `typecheck`, `lint`, `test`, and create directory structure `src/workflows/`, `src/steps/`, `src/schemas/`, `tests/unit/`, `tests/integration/`, `.rpiv/workflows/` per plan.md Project Structure
- [x] T002 [P] Create tsconfig.json with `strict: true`, `noImplicitAny`, `strictNullChecks` enabled and no selective disables, per constitution TypeScript Project Standards
- [x] T003 [P] Create vitest.config.ts for ESM unit and integration suites per plan.md Testing section
- [x] T004 [P] Create ESLint and Prettier configuration (.eslintrc.json, .prettierrc) per research R10
- [x] T005 [P] Install dependencies: `@juicesharp/rpiv-workflow`, `typescript`, `vitest`, `eslint`, `prettier`, and `@sinclair/typebox` as a devDependency (unit/schema tests and `tsc --noEmit` run outside the pi loader, so TypeBox must resolve from the project's own node_modules even though the loader also supplies it to workflow files at runtime)

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Schema-validated channel contracts and the registered workflow skeleton that every user story builds on. Constitution Principle II binds: write the schema tests first, ensure they fail, then implement.

**⚠️ CRITICAL**: No user story work can begin until this phase is complete.

- [x] T006 [P] Write schema tests for GateVerdict (accept valid verdicts; reject: findings present with `pass: true`, invalid severity, `attempt` < 1, empty `rationale`) in tests/unit/verdict.test.ts
- [x] T007 Implement GateVerdict TypeBox schema and parser in src/schemas/verdict.ts per contracts/gate-verdict.schema.md, citing data-model.md §3: `GateVerdict.gate` enum (`"clarity" | "plan" | "all" | "converge"`), `GateVerdict.pass` boolean as the sole routing discriminator, `GateVerdict.findings[].severity` enum (`"high" | "medium" | "low"`) (superseded by T057: `critical` joined the enum in the 2026-12-07 all-gate amendment; retained here as the as-built record), `GateVerdict.findings[].artifact` enum (`"spec" | "plan" | "tasks" | "implementation"`), `GateVerdict.findings[].detail` minLength 1, `GateVerdict.attempt` integer ≥ 1, `GateVerdict.rationale` minLength 1; plus the schema refinement `findings.length === 0 ⇔ pass === true` (contracts/gate-verdict.schema.md invariant 1)
- [x] T008 [P] Write schema tests for TechStackChoice (accept valid; reject: empty `candidates`, `source: "inferred"` with `confidence: "low"`, unknown source) in tests/unit/tech-stack.test.ts
- [x] T009 Implement TechStackChoice TypeBox schema in src/schemas/tech-stack.ts per contracts/tech-stack-choice.schema.md, citing data-model.md §5: `TechStackChoice.stack` minLength 1, `TechStackChoice.source` enum (`"inferred" | "developer" | "default"`), `TechStackChoice.candidates` minItems 1, `TechStackChoice.confidence` enum (`"high" | "low"`), `TechStackChoice.askedAt` string or null; narrowing beyond the base schema: a refinement rejecting `source: "inferred"` unless `confidence: "high"` (data-model.md §5 validation rules)
- [x] T010 [P] Write schema tests for RunRecord and GuardVerdict (runId pattern accept/reject, status derivation from JSONL header/terminal rows only, no wall-clock consultation) in tests/unit/run-guard.test.ts
- [x] T011 Implement RunRecord and GuardVerdict TypeBox schemas in src/schemas/run-guard.ts per contracts/run-guard.schema.md, citing data-model.md §1: `RunRecord.runId` pattern `^\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}-[0-9a-f]{4}$`, `RunRecord.mode` enum (`"unattended" | "confirm"`), `RunRecord.status` enum (`"active" | "completed" | "halted"`); GuardVerdict as `{ allow: boolean; reason?: string; blockingRunId?: string }`
- [x] T012 Create workflow skeleton `defineWorkflow({ name: "spec-build", ... })` in src/workflows/spec-build.ts with a minimal start stage, and register it by default-export in .rpiv/workflows/config.ts per research R1
- [x] T013 Write the `validateWorkflow()` contract test in tests/unit/spec-build.contract.test.ts asserting zero errors on the skeleton (CI gate per research R9; constitution quality gates)
- [x] T049 Declare the workflow's semver version in the `defineWorkflow` metadata and pin the spec-kit integration command set (>= pi integration v1.4.8 prompts) per plan.md Constitution Check Principle V; record the schema-versioning policy (verdict/stack/guard schema changes = MAJOR) in a header comment of each src/schemas/*.ts module (constitution Principle V; plan.md "Versioning and Backward Compatibility")

**Checkpoint**: Foundation ready — schemas validated at runtime, workflow registered under `/wf spec-build`. User story work can now proceed.

---

## Phase 3: User Story 1 - One Command Drives the Full Feature Lifecycle (Priority: P1) 🎯 MVP

**Goal**: A single `/wf spec-build <brief>` trigger drives guard → branch → const-check → specify → clarity-gate → stack → plan → plan-gate → tasks → all-gate → implement → converge → commit without manual per-stage invocation (FR-001, FR-008 pass path, FR-009, FR-010, FR-013).

**Independent Test**: quickstart.md Scenario 1 — trigger the workflow with a small feature brief in a scratch project with a ratified constitution and verify spec, plan, tasks, `tech-stack.json` (source `inferred`), implementation, and a final squashed commit on branch `001-<slug>` are produced with no interactive exchanges.

### Tests for User Story 1 (write first, ensure they fail)

- [x] T014 [P] [US1] Unit tests for guard input parsing and rejection rules in tests/unit/guard.test.ts: `--confirm`/`--name` token removal, mode default `unattended`, slug derivation, NNN sequence allocation (next free `specs/NNN-<slug>` number), empty-description halt, <12-non-space halt, `--confirm` embedded mid-description is NOT treated as a mode switch, `--slug`/`slug=`/`--slug=<slug>` override tokens honored anywhere in the argument (win over inference, stripped from description, leading numeric segment dropped — `slug=002-csv-export` → `csv-export`; numeric-only or invalid override halts naming the offending token, no silent inference fallback), `featureDirectory` outside the repository root halts (contracts/workflow-input.md rejection rules; data-model.md §1 Run.featureDirectory validation rule)
- [x] T015 [P] [US1] Unit tests for feature-branch derivation in tests/unit/branch.test.ts: branch name derived only from the guard-allocated `<NNN>-<featureSlug>` pair (data-model.md §7 invariant 2), idempotent checkout, halt on git failure
- [x] T016 [P] [US1] Unit tests for the converge-diff script in tests/unit/converge.test.ts (contract test — exercises the converge-diff script implemented in gates.ts per T024; no separate module): `pass = true` iff `speckit.converge` appended zero outstanding tasks to tasks.md; appended tasks become findings; a contradictory-spec report yields a finding with `artifact: "spec"` (spec.md Edge Cases; contracts/gate-verdict.schema.md convergence special case) (superseded by T053/T055: pass additionally requires zero reported spec contradictions — retained here as the as-built record of the original contract)
- [x] T017 [P] [US1] Integration test composing the full happy-path graph against a deterministic mock host with a fixed input in tests/integration/spec-build.e2e.test.ts: assert stage order guard → branch → const-check → specify → clarity-gate → stack → plan → plan-gate → tasks → all-gate → implement → converge → commit (research R9)
- [x] T047 [P] [US1] Unit tests for the checkpoint-commit helper and the crash-resume prompt note in tests/unit/checkpoints.test.ts: each non-gate stage's completion commits its artifact on the feature branch; the prompt builder appends the reconciliation note only when the run trail for `ctx.input.meta.runId` contains `failed`/`aborted` rows (note names the crashed stage and errMsg, directs dirty-workspace inspection and `.rpiv/artifacts/failures/` consultation), and fails soft — no note, never halt — when the trail is missing/unreadable or `ctx.input` is undefined (FR-010)
- [x] T050 [P] [US1] Unit tests for the spec-kit prompt builders in tests/unit/prompts.test.ts: each builder emits a dispatch prompt with its upstream artifact paths embedded via `reads:` labels per contracts/stage-contracts.md; builders are pure exported functions invocable without instantiating the workflow graph (FR-013; constitution Principle II — must fail before T020). Additionally guards constitution Principle VII: every spec-kit dispatch prompt names its skill by resolvable repo-relative `.pi/prompts/` path with mandatory load-first wording, and every `.pi/prompts/speckit.*.md` skill file stays vanilla (no pipeline markers) — pipeline obligations live in dispatch addenda only (as-built: tests/unit/prompts.test.ts, bug dispatch-bypasses-skills)
- [x] T051 [P] [US1] Unit tests for stack-inference ranking in tests/unit/stack.test.ts: ranking from repo signals (`package.json`, lockfiles, `tsconfig.json`, framework markers); `confidence: "high"` only on decisive signals; bare repo yields ≥ 1 default candidate with `confidence: "low"` and does NOT produce a validating `source: "inferred"` artifact (contract invariant 2) (contracts/tech-stack-choice.schema.md invariants 2–3; data-model.md §5; must fail before T022). T036 later extends this same file for ask paths — sequential phases, no [P] conflict

### Implementation for User Story 1

- [x] T018 [US1] Implement guard script stage in src/steps/guard.ts: parse raw `/wf` argument into `description`, `mode`, `featureSlug`, `featureDirectory` and emit GuardVerdict per contracts/workflow-input.md parsing contract, citing its constraints — `description` trimmed with ≥ 12 non-space characters, slug kebab-cased, ≤ 63 chars, matching `^[a-z0-9][a-z0-9-]*$`; `--slug`/`slug=` override tokens applied before inference (anywhere position, leading numeric segment dropped, invalid override halts naming the offending token per contracts/workflow-input.md rejection rules), `mode` `"confirm"` iff a `--confirm` token appears in a leading/trailing position (embedded `--confirm` stays description text); plus per-feature active-run refusal per contracts/run-guard.schema.md guard rules (deny only same-`featureDirectory` runs with `status: "active"`, naming the blocking runId; never block other feature directories; no side effects on denial; reject a `featureDirectory` that does not resolve inside the repository root with an actionable halt message (data-model.md §1 Run.featureDirectory))
- [x] T019 [US1] Implement branch acts-script stage in src/steps/branch.ts: derive branch name from the guard-allocated `<NNN>-<featureSlug>` pair only (data-model.md §7 invariant 2), create/checkout from the trigger-time HEAD at run start, idempotent when the branch exists and matches, halt on git failure so the trigger-time branch never receives run commits (FR-009)
- [x] T020 [P] [US1] Implement prompt builders for the spec-kit stage dispatches in src/steps/prompts.ts: `speckit.specify`, `speckit.plan`, `speckit.tasks`, `speckit.implement`, embedding upstream artifact paths via `reads:` labels per contracts/stage-contracts.md and research R2 (compose existing prompts, never reimplement). Prompt bodies are plain builders; the crash-resume reconciliation note is appended by the trail-scan helper implemented in T048 (src/steps/checkpoints.ts) — no note logic in this task (FR-010)
- [x] T021 [US1] Implement const-check script stage emitting `{ exists }` per contracts/stage-contracts.md in src/steps/guard.ts, and wire the specify/plan/tasks/implement prompt stages plus their forward edges in src/workflows/spec-build.ts (happy path only; in this phase a missing constitution halts with a clear reason — US3 adds the creation route and the `usable` field/halt route in T039)
- [x] T022 [US1] Implement stack inference script stage in src/steps/stack.ts: rank candidates from repo signals (`package.json`, lockfiles, `tsconfig.json`, framework markers); a high-confidence result is emitted as a validating TechStackChoice with `source: "inferred"` (contract invariant 2: inferred ⇒ `confidence: "high"`); a low-confidence result (e.g. a bare repo, which yields ≥ 1 default candidate per invariant 3) is NOT emitted as an `inferred` artifact — it routes to halt in this phase (US3's stack-ask records the choice) — FR-004, research R5
- [x] T023 [US1] Implement clarity-gate, plan-gate, and all-gate review stages in src/steps/gates.ts dispatching grade-style review prompts with `outputSchema: GateVerdict` and a verdict collector writing `.rpiv/artifacts/verdicts/<runId>/<gate>__<attempt>.json`; pass routes follow the Concept Flow chart; fail routes halt minimally in this phase (US2 adds fix loops); edge functions read only validated `pass`/`findings` fields, never prose (FR-005, FR-006, FR-011, FR-012)
- [x] T024 [US1] Implement the converge stage in src/steps/gates.ts: dispatch the `speckit.converge` prompt, then deterministically diff tasks.md before/after and emit a full GateVerdict with `gate: "converge"` (pass = zero tasks appended, findings = appended tasks) per contracts/gate-verdict.schema.md convergence special case; contradictory-spec converge reports surface as `artifact: "spec"` findings in the halt report, never as spec narrowing (spec.md Edge Cases) (FR-008)
- [x] T025 [US1] Implement the terminal commit stage in src/workflows/spec-build.ts dispatching the rpiv `commit` skill: squash the run's checkpoint commits into one structured commit on the feature branch and emit the final structured report; halt loudly on git failure (FR-009, research R8)
- [x] T026 [US1] Wire all happy-path edges in src/workflows/spec-build.ts exactly per the authoritative graph in contracts/stage-contracts.md and verify `validateWorkflow()` passes with zero errors (T013 test green)
- [x] T048 [US1] Implement the checkpoint-commit helper in src/steps/checkpoints.ts: every non-gate stage except `guard` and `branch` commits its artifact on the feature branch upon completion as a durable checkpoint (guard/branch complete before or as the branch is created; their state is durable in the JSONL trail); no custom resume-diff pass — resume stays runner-native. Also implement the trail-scan note helper (read `.rpiv/workflows/runs/<runId>.jsonl` via `ctx.input.meta.runId`, detect `failed`/`aborted` rows, render the reconciliation note; fail-soft — never throw, never halt on a missing/unreadable trail or entry-stage `ctx.input`) and wire it into the prompt builders per T047's tests (FR-010; contracts/stage-contracts.md rule 5)

**Checkpoint**: MVP — a one-command unattended run produces spec, plan, tasks, implementation, and a squashed commit. Independently testable via quickstart.md Scenario 1.

---

## Phase 4: User Story 2 - Quality Gates with Bounded Fix Loops (Priority: P2)

**Goal**: Failed gate verdicts route to fix stages and re-judge within bounded budgets; exhausted budgets halt with a structured report naming the failing gate and embedding its final verdict path and findings (FR-003, FR-005–FR-008, FR-011, SC-002, SC-003).

**Independent Test**: quickstart.md Scenario 3 — feed a deliberately contradictory brief and verify the run enters the fix loop, re-judges, and either passes or halts with a structured report within the loop budget (3 backward jumps per destination, 8-lap ceiling), never looping again or advancing.

### Tests for User Story 2 (write first, ensure they fail)

- [x] T027 [P] [US2] Unit tests for the gate route functions in tests/unit/gates.test.ts: fail-with-budget-left routes to the fix stage; fail-with-budget-spent routes to halt; no route branches on prose fields; each route function is imported directly from src/steps/gates.ts and invoked without instantiating the workflow graph (FR-011, FR-013) — **budget split superseded by T064 (Phase 11)**
- [x] T028 [P] [US2] Unit tests for invalid-verdict handling in tests/unit/verdict-retry.test.ts: schema-invalid verdict triggers bounded `onInvalid` retry then halt, never silent coercion (contracts/gate-verdict.schema.md invariant 4)
- [x] T029 [P] [US2] Integration test in tests/integration/spec-build.gates.test.ts: injected failing verdict → fix loop → re-judgment → pass; and a second case exhausting the budget → halt report names the gate and embeds the final verdict file path and findings verbatim (SC-002/SC-003) — **budget-exhaustion case superseded by T064 (Phase 11)**

### Implementation for User Story 2

- [x] T030 [US2] Implement clarify stage (spec + gate findings → updated spec + answers) in src/steps/prompts.ts and add the bounded backward edge clarify → clarity-gate in src/workflows/spec-build.ts, relying on the runner's budgets (3 backward jumps per destination, 8-lap ceiling per contracts/stage-contracts.md rule 1 and data-model.md §1 `Run.loopBudgets`) (FR-003, FR-007)
- [x] T031 [US2] Implement plan-fix stage (amend-style repair from verdict findings) in src/steps/gates.ts and add the bounded backward edge plan-fix → plan-gate in src/workflows/spec-build.ts (FR-005)
- [x] T032 [US2] Implement all-fix stage (may edit spec, plan, or tasks per findings) in src/steps/gates.ts and add the bounded backward edge all-fix → all-gate in src/workflows/spec-build.ts (FR-006)
- [x] T033 [US2] Implement budget-exhausted halt routes in src/steps/gates.ts: budget-spent detected by counting the fix arm's own outcome-channel entries only — not the verdict channel, since gate re-executions spend no fix hop and a resumed run replays trail entries (contracts/stage-contracts.md rule 1; shared.ts `maxFixRounds` pattern) — then at `maxJumps` spent route to halt via `setRouteNote` naming the failing gate and embedding the final verdict's file path and findings verbatim, so halted runs' reports reference the verdict file by path (FR-007, SC-002/SC-003; contracts/gate-verdict.schema.md invariant 5; data-model.md §7 invariant 5) — **superseded by T065 (Phase 11)**: the detector is removed; see research R4 Reversal
- [x] T034 [US2] Implement the converge-fail backward edge converge → implement (gaps passed as implementation input) with its own budget halt in src/workflows/spec-build.ts; the convergence check itself stays mechanical — it never pauses for confirmation (FR-008, FR-014)

**Checkpoint**: Quality gates make the automation trustworthy; loops are bounded and halts are structured. Testable independently via quickstart.md Scenario 3.

---

## Phase 5: User Story 3 - Project Onboarding Checkpoints (Priority: P3)

**Goal**: Constitution bootstrap when missing (with empty/unreadable halt distinct from missing), tech-stack question with suggestions when inference fails or confirmation mode is active, and go-ahead pauses after judgment gates in confirmation mode (FR-002, FR-004, FR-014, SC-001, SC-006).

**Independent Test**: quickstart.md Scenarios 2 and 4 — run in a project without a constitution and verify the constitution artifact precedes every specification artifact in the JSONL trail; run in a bare repo unattended and with `--confirm` and verify the tech-stack question path and gate go-ahead pauses behave per contract.

### Tests for User Story 3 (write first, ensure they fail)

- [x] T035 [P] [US3] Unit tests for constitution routing in tests/unit/const-check.test.ts: missing → constitution stage then specify; exists+usable → specify; exists but empty/unreadable → halt with a clear reason distinct from missing (spec.md Edge Cases; data-model.md §4 validation rules)
- [x] T036 [P] [US3] Unit tests for the stack-ask paths in tests/unit/stack.test.ts: low-confidence inference parks one question with ranked candidates; answering records `source: "developer"` with non-null `askedAt`; unanswered in unattended mode halts (never plan unrecorded); confirmation mode always asks; delivery failure of the parked question records `source: "default"` while a non-answer halts — the two paths are distinguishable in tests (contracts/tech-stack-choice.schema.md invariants 1, 2, 4)
- [x] T037 [P] [US3] Integration test for confirmation mode in tests/integration/spec-build.confirm.test.ts: go-ahead pause after each of clarity-gate, plan-gate, all-gate; decline halts with a structured report; the converge check never pauses; unattended mode routes checkpoints through (FR-014)

### Implementation for User Story 3

- [x] T038 [US3] Implement constitution prompt stage (`speckit.constitution`) in src/steps/prompts.ts and wire the route const-check(exists=false) → constitution → specify in src/workflows/spec-build.ts; constitution-stage failure halts before specification with a structured reason; the workflow never edits an existing constitution (FR-002; data-model.md §4; SC-006 ordering per data-model.md §7 invariant 3)
- [x] T039 [US3] Implement the `usable` field logic in the const-check script in src/steps/guard.ts and its halt route: constitution exists but empty/whitespace-only/unreadable → halt with a clear reason before any specification artifact, per data-model.md §4 `Constitution.usable` (non-empty and readable; exists-but-unusable halts before specification) (spec.md Edge Cases, requirements-review clarification; data-model.md §7 invariant 3)
- [x] T040 [US3] Implement stack-ask stage in src/steps/stack.ts: park a single `ask_user_question` with the ranked candidates as suggestions; record the answer as TechStackChoice with `source: "developer"` (or `"default"` only when the parked question fails to deliver — a non-answer in unattended mode halts instead, never records `default`) and `askedAt` non-null iff the developer was actually asked, per contracts/tech-stack-choice.schema.md invariant 4 (FR-004, research R5/R6)
- [x] T041 [US3] Wire the stack checkpoint routing in src/workflows/spec-build.ts: unattended + `confidence: "high"` → plan directly; unattended + low confidence or confirmation mode → stack-ask → plan; the edge into plan passes only after a validating choice artifact exists (contracts/tech-stack-choice.schema.md invariants 1–2)
- [x] T042 [US3] Implement the three mode-conditional confirmation-checkpoint stages (`clarity-confirm`, `plan-confirm`, `all-confirm` — data-model.md §6) after clarity-gate, plan-gate, and all-gate in src/workflows/spec-build.ts: pause with the verdict summary and require explicit go-ahead; decline routes to halt with a structured report naming the gate; the mode flag is read from folded state with `readsData: false` and is immutable after guard (FR-014; data-model.md §7 invariant 4)

**Checkpoint**: All user stories independently functional — full lifecycle, bounded gates, onboarding checkpoints.

---

## Phase 6: Polish & Cross-Cutting Concerns

**Purpose**: Quality gates and acceptance validation across all stories (constitution Development Workflow & Quality Gates).

- [x] T043 [P] Run the full gate chain in order — `tsc --noEmit` → eslint → vitest (unit + integration) — and fix any violation; no `any`, no `@ts-ignore`, no skipped/flaky tests may remain (constitution TypeScript standards and Principle II)
- [x] T044 [P] Documentation: record reuse decisions (rpiv `grade`/`amend`/`commit` skills, spec-kit prompts) and the `/wf spec-build` trigger usage in docs/ per constitution Principle VI and research R1–R8
- [x] T045 Execute quickstart.md Scenarios 0–7 end-to-end in scratch repos (unattended lifecycle, constitution bootstrap ordering, gate-failure halt, stack question paths, resume via `/wf @<run-id>`, per-feature guard refusal, unusable-input rejection) and record results
- [x] T046 Run the SC-005 convergence trial: at least 10 representative feature briefs spanning small/medium/large scope, recording the brief selection with results so the trial is repeatable; ≥ 8 must reach a committed, converged state with no manual stage invocation beyond the tech-stack answer (as-built result predates the Phase 9 all-gate amendment — see T062 for the post-amendment validation)
- [x] T068 [P] [US3] Retroactive constrained-field traceability anchor: the template-copy constitution amendment (spec.md Clarifications 2026-12-08) landed via the bug workflow (`bug constitution-checks-both-spec-build-spec-bug-check`); record its implementing-task citation here — `data-model.md §4 Constitution.initialized` (false when missing, empty/unreadable, or matching the spec-kit template via normalized equality, `.constitution-template.json` sha256, or placeholder tokens) — implemented in `src/steps/guard.ts` (`initialized` field + `matchesUninitializedTemplate()`), tested in tests/unit/guard.test.ts; degrades gracefully per data-model §4 (FR-002)

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: No dependencies — can start immediately
- **Foundational (Phase 2)**: Depends on Setup — BLOCKS all user stories (schemas are the shared channel contracts)
- **User Stories (Phases 3–5)**: All depend on Foundational completion
  - US1 (P1) is the MVP core; US2 (P2) extends US1's gate stages with fix loops and should follow it
  - US3 (P3) touches constitution/stack/confirm routes around US1's stages; can proceed in parallel with US2 once US1's gate and stack stages exist, but its routes replace US1's temporary halt arms, so schedule US3 after US1
- **Polish (Phase 6)**: Depends on all desired user stories being complete
- **Convergence Phases 7–9**: appended after the fact. Phase 7 (T052) is standalone and complete. Phase 8 ordering was fixed by constitution Principle II: T055 (tests, failing) → T053 (verdict logic) → T054 (graph arm, depends on T053's verdict shape) — all complete. Phase 9 (all-gate `speckit.analyze` amendment) ordering is likewise fixed: T056 (tests, failing) → T057/T058 (verdict schema + guard token, parallel) → T059 (analyze fold) → T060 (graph switch) → T062 (SC-005 re-validation)

### User Story Dependencies

- **US1 (P1)**: After Foundational — no dependencies on other stories
- **US2 (P2)**: After US1 — replaces the temporary fail-halt arms of the three judgment gates with fix loops
- **US3 (P3)**: After US1 — replaces the temporary missing-constitution halt and low-confidence-stack halt with the constitution and ask routes, and adds confirmation checkpoints

### Within Each User Story

- Tests MUST be written and FAIL before implementation (constitution Principle II)
- Schemas before stages; script stages before graph wiring; wiring before integration tests pass
- Story complete before moving to the next priority

### Parallel Opportunities

- All Setup tasks marked [P] can run in parallel
- Schema implementation and its test can proceed in parallel pairs (T006/T007, T008/T009, T010/T011) after the pair's test is authored
- All tests marked [P] within a story can run in parallel
- T050/T051 must complete before their implementation tasks T020/T022 (test-first per constitution Principle II)
- US2 and US3 test suites are in different files and can be authored in parallel once US1 is merged

---

## Parallel Example: User Story 2

```bash
# Launch all test authors for User Story 2 together (write first, must fail):
Task: "Unit tests for gate route functions in tests/unit/gates.test.ts"
Task: "Unit tests for invalid-verdict handling in tests/unit/verdict-retry.test.ts"
Task: "Integration test for fix loops and budget halt in tests/integration/spec-build.gates.test.ts"
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Complete Phase 1: Setup
2. Complete Phase 2: Foundational (CRITICAL — blocks all stories)
3. Complete Phase 3: User Story 1
4. **STOP and VALIDATE**: run quickstart.md Scenario 1 independently
5. Demo the one-command lifecycle if ready

### Incremental Delivery

1. Setup + Foundational → schemas and registered skeleton ready
2. US1 → one-command unattended lifecycle (MVP!) → demo
3. US2 → trustworthy gates with bounded fix loops → demo
4. US3 → onboarding checkpoints and confirmation mode → demo
5. Polish → quality gates, quickstart validation, SC-005 trial
6. **Phase 8 (converge contradiction arm) — COMPLETE**: T055 → T053 →
   T054 landed in the fixed Principle II order; `tests/unit/converge.test.ts`
   now pins the amended semantics (contradiction with zero appended tasks ⇒
   `pass: false` + `artifact: "spec"` finding).
7. **Phase 9 (all-gate `speckit.analyze` amendment) — COMPLETE**: landed in
   fixed order T056 (amended-contract tests, failing) → T057 (verdict schema:
   `critical` + `maxSeverity`, all-gate invariant relaxation) / T058 (guard
   `--max-severity` token) → T059 (deterministic analyze fold) → T060 (graph
   switch to `speckit.analyze` dispatch) → T062 (SC-005 re-validation). The
   all-gate now dispatches `speckit.analyze` with the deterministic verdict
   fold; the suite is evidence for FR-006's amended contract (verification
   recorded in Phase 10, T063).

---

## Notes

- [P] tasks = different files, no dependencies
- T049 was inserted after T013 during Phase 9 planning (ordering immaterial — no dependency on T013); it sits in Phase 2 only because it extends the schema/skeleton units authored there
- SC-004 (resume skips completed stages) is runner-native per the resume-semantics clarification — there is deliberately no custom resume task; it is verified end-to-end by T045 (quickstart.md Scenario 5)
- tests/integration/plan-contract-collision.test.ts guards the plan/contract collision surface (Phase 1 design artifacts vs contracts/); it has no dedicated task ID — traceability anchored here (cross-cutting, all phases)
- [Story] label maps task to user story for traceability
- Tests-first is mandatory in every phase (constitution Principle II)
- Commit after each task or logical group
- Stop at any checkpoint to validate a story independently
- The template-copy constitution amendment's task-level citation is anchored at T068 (landed via the bug workflow, not a Phase-task pipeline).
- Authoritative graph edges: contracts/stage-contracts.md; canonical field constraints: contracts/*.schema.md where stricter than data-model.md (e.g., `minLength 1` on `GateVerdict.findings[].detail`/`.rationale` and `TechStackChoice.stack`), otherwise data-model.md

---

## Phase 7: Convergence Remediation (2026-12-06)

**Purpose**: Remaining work identified by the convergence assessment (2026-12-06) — gaps between the spec/plan/tasks intent and the current codebase. Test-first per constitution Principle II.

- [x] T052 [US1] Wire the `commitCheckpoint` helper (src/steps/checkpoints.ts) into the spec-build workflow graph so every non-gate stage except `guard` and `branch` commits its artifact on the feature branch upon completion: extend src/workflows/spec-build.ts (prompt-stage completions for constitution, specify, clarify, plan, plan-fix, tasks, all-fix, implement, converge, stack, stack-ask and the artifact collectors) to invoke the checkpoint commit per contracts/stage-contracts.md rule 5, extend tests/unit/checkpoints.test.ts and tests/integration/spec-build.e2e.test.ts to assert per-stage checkpoint commits land on the feature branch and that the terminal commit squashes them (FR-010; T048; complete — wiring realized via the `withCheckpoint` wrapper in src/steps/prompts.ts applied to every non-gate prompt builder, plus direct commits in the stack/stack-ask script stages, rather than per-stage completions in spec-build.ts; asserted by tests/unit/checkpoints.test.ts and tests/integration/spec-build.e2e.test.ts)

## Phase 8: Convergence — converge contradiction arm (2026-12-07)

**Purpose**: Remaining work identified by the convergence assessment (2026-12-07) — gaps between the updated spec chart ("Converged with contradictions" edge), plan, and contracts, and the current converge implementation. Test-first per constitution Principle II: T055 is written and failing BEFORE T053/T054 are implemented (fixed order per Principle II).

- [x] T055 Test-first: rewrite the pinned assertions in tests/unit/converge.test.ts to the new contract (contradiction with zero appended tasks ⇒ `pass: false` + `artifact: "spec"` finding), add a convergeRoute contradiction-arm routing test, and refresh the stale doc comments in src/steps/gates.ts and src/workflows/spec-build.ts that describe the superseded "pass stays strictly zero-appended-tasks" semantics, per plan Principle II and contracts/gate-verdict.schema.md (contradicts)
- [x] T053 Update `computeConvergeVerdict` (src/steps/gates.ts) so `pass = (zero outstanding tasks appended) AND (zero OPEN spec contradictions reported)`, with the rationale naming which condition(s) failed, per FR-008 and contracts/gate-verdict.schema.md § Convergence special case — blocked by T055 (contradicts)
- [x] T054 Add the converge contradiction arm to the graph: extend `convergeRoute` (src/steps/gates.ts) to route fail-with-`artifact: "spec"`-findings to `all-fix` (budget-counted on the shared all-fix channel per stage-contracts rule 1) while fail-with-appended-tasks keeps the `implement` re-entry, and wire it at the `converge` edge in src/workflows/spec-build.ts, per the spec chart edge `CONVERGE -->|Converged with contradictions| ALLFIX` and contracts/stage-contracts.md — blocked by T055; depends on T053's verdict shape (missing)
- [x] T061 [US1] Contradiction-lifecycle remediation (bug: converge-contradiction-deadlock, commit 1c4b21f — landed via the bug workflow): converge verdict honors resolved/open lifecycle (`pass` requires zero OPEN contradictions; resolved entries preserved in rationale, never deleted; legacy bare strings normalize to open) per contracts/gate-verdict.schema.md "Contradiction lifecycle"; pinned by tests/integration/converge-contradiction-lifecycle.test.ts and the refreshed tests/unit/converge.test.ts assertions (FR-008)

## Phase 9: Convergence — all-gate `speckit.analyze` amendment (2026-12-07)

**Purpose**: Remaining work identified by the convergence assessment (2026-12-07) — gaps between the amended spec ("all-gate analysis" clarification, FR-006 `speckit.analyze` + configurable severity threshold), plan, and contracts, and the current all-gate implementation. Test-first per constitution Principle II: T056 is written and failing BEFORE T057–T060 are implemented (fixed order per Principle II).

- [x] T056 Test-first: pin the amended-contract assertions in failing tests before implementation — src/schemas/verdict tests (accepts `critical` severity and optional `maxSeverity`; `pass: true` WITH sub-threshold findings is valid for gate `all` only, still invalid for clarity/plan/converge), src/steps/guard tests (`--max-severity` leading/trailing positions honored, value stripped from description, invalid value halts loudly, absent ⇒ `medium`), a new analyze-fold test suite (CRITICAL/HIGH/MEDIUM/LOW → lowercase normalization, `pass` = no finding above threshold over low < medium < high < critical, `maxSeverity` recorded, unparsable report ⇒ retry-then-halt never a silent pass), per plan Principle II and contracts/gate-verdict.schema.md (All-gate special case) (missing)
- [x] T057 Extend `src/schemas/verdict.ts`: add `critical` to `FindingSeverity`/`SEVERITIES`, add the optional `maxSeverity` threshold field to the `GateVerdict` schema and `parseGateVerdict` validation, and relax the invariant-1 refinement so `pass: true` with findings is rejected for `clarity`/`plan`/`converge` but accepted for `all` when every finding is at or below the verdict's `maxSeverity` — blocked by T056, per FR-006, data-model.md §3 `GateVerdict.maxSeverity`, and contracts/gate-verdict.schema.md invariant 1 (All-gate special case) (contradicts)
- [x] T058 Extend `src/steps/guard.ts`: parse the `--max-severity <critical|high|medium|low>` trigger token (leading/trailing positions only, mirroring `--confirm`), strip it from `description`, emit the `maxSeverity` output field (default `"medium"`), and halt with an actionable message naming the offending token on any other value — blocked by T056, per FR-006 and contracts/workflow-input.md (missing)
- [x] T059 Add the deterministic analyze findings→verdict fold to `src/steps/gates.ts`: normalize `speckit.analyze` severities (CRITICAL/HIGH/MEDIUM/LOW → lowercase), compute `pass` = no finding ranks above the run's `maxSeverity` threshold (default `medium`), record `maxSeverity` in the emitted `GateVerdict`, and fail soft into the standard bounded `onInvalid` retry → halt path when the report cannot be parsed — blocked by T056, T057, per FR-006 and contracts/gate-verdict.schema.md (All-gate special case) (missing)
- [x] T060 Switch the `all-gate` stage to the amended dispatch: in src/workflows/spec-build.ts + src/steps/prompts.ts, dispatch `speckit.analyze` over spec + plan + tasks (report as the stage artifact) and produce the verdict via the T059 fold against the guard's `maxSeverity` instead of the generic `gateReviewPrompt`; keep `gateReviewPrompt` (and its "findings empty iff pass" invariant text) for the clarity/plan gates; refresh the e2e stage-order assertions in tests/integration — blocked by T057, T059; depends on T058's `maxSeverity` input, per FR-006, plan Summary (all-readiness gate), and contracts/stage-contracts.md (`all-gate` row) (contradicts)
- [x] T062 Re-validate the SC-005 convergence trial after T060 lands: re-run the recorded brief selection (or the affected subset whose briefs exercise the all-gate) against the amended `speckit.analyze` all-gate and record results alongside the original T046 evidence, so the ≥8/10 claim covers the amended contract (SC-005, FR-006) — blocked by T060

## Phase 10: Convergence — lint-gate restoration (2026-12-07)

**Purpose**: Remaining work identified by the convergence assessment (2026-12-07, post Phase 9) — gaps between the quality-gate intent (T043; plan TypeScript standards) and the current state of the repository. All substantive Phase 9 remediation (T056–T062) is verified complete in code and tests (238/238 passing; `tsc --noEmit` and ESLint clean); the sole red item is the Prettier leg of the lint chain.

- [x] T063 Restore the full lint gate chain to green: `npm run lint` currently fails because Prettier flags `specs/001-spec-build-workflow/tasks.md` (uppercase `[X]` checkboxes on the T056–T060 lines; the rest of the repository is format-clean) — run `npx prettier --write specs/001-spec-build-workflow/tasks.md`, then re-run the T043 gate chain in order (`tsc --noEmit` → eslint → prettier → vitest) and confirm every leg passes (T043; plan TypeScript standards) (partial) — complete: checkbox case normalized and the full chain re-verified green (tsc 0 errors, eslint clean, prettier all-clean, vitest 238/238)

## Phase 11: Budget consolidation — remove the app-layer side counter (spec revision)

**Purpose**: The spec revision (contracts/stage-contracts.md rule 1; research R4 Reversal) makes the runner's native backward-jump caps the sole budget. The application-layer arrival counter, its constants, and the structured budget-exhaustion halt note it existed to produce are removed; T027/T029/T033 above describe the superseded design.

- [x] T064 [P] Test-first: rewrite the gate-route tests in tests/unit/gates.test.ts and tests/integration/spec-build.gates.test.ts so a failing verdict routes to its fix arm unconditionally on every visit, and delete the budget-left/budget-spent split and the halt-report-embeds-verdict-path-and-findings case — blocked by nothing, per contracts/stage-contracts.md rule 1 (FR-007, SC-003) (contradicts T027/T029)
- [x] T065 Remove the side counter: delete `MAX_FIX_ROUNDS` from src/steps/gates.ts, the `maxFixRounds` field of `GateRouteOptions`, and the `spent` branch of `gateRoute` (no `setRouteNote` budget-exhaustion halt; findings stay in the verdict artifact) — blocked by T064 (rule 1) (contradicts T033)
- [x] T066 Remove the same detector from the converge route: the contradiction arm shares `all-fix`'s budget through the runner's per-destination ledger rather than an app-layer count — blocked by T065 (rule 1; FR-008)
- [x] T067 Re-run the full gate suite (`npm run typecheck` → `npm run lint` → `npm test`) and quickstart.md Scenario 3 (budget-exhaustion halt) to confirm green after the removal and that the runner-native halt record still names the destination stage with findings in the verdict artifact (SC-003); record the result — blocked by T066 (quickstart.md "Automated gates"; SC-003)

## Phase 12: Convergence (2026-12-08)

- [x] T069 Restore `npm run lint` to green: prettier currently fails on runtime-generated files outside `.prettierignore` coverage (`.rpiv/artifacts/verdicts/**/verify-verdict.json`, `.specify/feature.json`) — extend `.prettierignore` to cover the generated artifact paths (preferred over formatting runtime output), then re-run the full gate chain (`npm run typecheck` → `npm run lint` → `npm test`) and confirm every leg passes (plan: TypeScript standards; T043/T063 precedent) (partial)
