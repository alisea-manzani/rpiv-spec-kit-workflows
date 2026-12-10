# Phase 0 Research: Automated Spec-Kit Bugfix Workflow

**Feature**: `002-spec-bug-workflow` | **Date**: 2026-12-07

Sources consulted:

- `specs/002-spec-bug-workflow/spec.md` (authoritative concept chart + FR-001–FR-015) and `tech-stack.json` (recorded stack — mandatory input)
- spec-kit bug-extension prompts: `.pi/prompts/speckit.bug.assess.md`, `.pi/prompts/speckit.bug.fix.md`, `.pi/prompts/speckit.bug.test.md` (fixed report structures)
- spec-kit constitution prompt: `.pi/prompts/speckit.constitution.md`
- Sibling workflow 001: `specs/001-spec-build-workflow/{plan,research,data-model}.md`, `contracts/stage-contracts.md`, `contracts/workflow-input.md`, and its implemented steps (`src/steps/*.ts`, `src/workflows/spec-build.ts`, `.rpiv/workflows/config.ts`)
- `@juicesharp/rpiv-workflow/docs/workflow-basics.md` (config envelope form, run state, budgets)

No Technical Context item required NEEDS CLARIFICATION: the recorded stack
(`typescript`, `node`, `vitest`, npm lockfile — high confidence) fixes every
toolchain unknown, and the sibling workflow's settled decisions fix the
runner-mechanics unknowns. Each decision below names the alternatives
considered and why they were rejected.

---

## R1. Authoring format and registration

- **Decision**: Author `spec-bug` as a TypeScript `defineWorkflow({ name, start, stages, edges })` graph in `src/workflows/spec-bug.ts`, loaded by the rpiv runner via jiti. Register it by converting `.rpiv/workflows/config.ts` to the **envelope form** — `export default { workflows: [specBuild, specBug], default: "spec-build" }` — the shape `workflow-basics.md` "Config files" requires when shipping multiple workflows. `spec-build` keeps the default so existing `/wf <input>` behavior is unchanged; `spec-bug` appears under `/wf spec-bug`.
- **Rationale**: The spec's Assumptions mandate delivery "as a workflow definition in the project's TypeScript codebase" registered so it appears under the standard trigger. The envelope form is the runner's sanctioned multi-workflow registration; it preserves the sibling's lifecycle registration (checkpoint commits) alongside a new spec-bug lifecycle.
- **Alternatives considered**:
  - _Pack file (`.rpiv/workflows/packs/spec-bug.ts`)_: packs accept `Workflow | Workflow[]` but hard-reject envelopes and are meant for installable bundles others drop in; this workflow ships with the project's own source tree like `spec-build`. Rejected.
  - _Second hand-edited config file_: the runner reads one project config per layer; two files would collide. Rejected.
  - _spec-kit YAML workflow_: no backward edges, no budgeted re-judgment, registers under spec-kit's runner not `/wf` (same finding as 001 R1). Rejected.

## R2. Stage dispatch: how the bug-extension commands are invoked

- **Decision**: `constitution`, `assess`, `fix`, and `test` are **prompt stages** whose child-session prompts (a) name the resolvable repo-relative skill path (`.pi/prompts/speckit.bug.assess.md`, `.pi/prompts/speckit.bug.fix.md`, `.pi/prompts/speckit.bug.test.md`, `.pi/prompts/speckit.constitution.md`), (b) make loading the skill first mandatory, and (c) append a PIPELINE ADDENDUM carrying the run's obligations: the explicit bug slug (so the skill's slug-resolution/overwrite prompts never engage), automated-mode semantics, the reconciliation note, and — for `test` only — an explicit no-source-modification obligation (FR-005). The skills are never edited (constitution Principle VII); the sibling's `dispatch-bypasses-skills` fix establishes this wrapper pattern.
- **Rationale**: The pi integration ships spec-kit as prompt templates; the workflow is an automation layer on top of those commands (spec Assumptions). The addendum is exactly the "explicit subordinate addendum that extends — never rewrites" contract Principle VII defines.
- **Alternatives considered**:
  - _Reimplementing assess/fix/test logic in workflow prompts_: duplicates spec-kit behavior and forks the upstream contract. Rejected (Principle VI/VII).
  - _Script stages shelling out to a spec-kit CLI_: no CLI exists in this repo; the prompts are the delivery surface. Rejected (same as 001 R2).

## R3. Machine-readable verdicts — the three verdict-extraction stages (FR-008, FR-014)

- **Decision**: The bug skills write prose-markdown reports with **fixed-structure fields** (`assessment.md` → `- **Verdict**: valid | likely valid, needs reproduction | invalid`; `fix.md` → `- **Status**: applied | partial | not-applied` plus a **Deviations from Assessment** section; `test.md` → `- **Result**: verified | partial | failed`). The workflow adds three dedicated **script stages** immediately after each prompt stage that deterministically parse those fields into schema-validated verdict JSON (TypeBox `outputSchema`, `.rpiv/artifacts/verdicts/`) — `triage` (TriageVerdict), `fix-outcome` (FixOutcomeVerdict), `verify-verdict` (VerificationVerdict). All routing is a pure function of the verdict channel data; no edge ever reads prose. Missing report file is a first-class parse outcome (e.g. `assess` early-exit on an unintelligible report leaves no `assessment.md` → `triage` emits `outcome: "unsupported"`), not an error swallow.
- **Rationale**: FR-008 forbids prose-based routing; FR-014 requires the workflow to supply judgment the existing commands don't provide, as a dedicated step. The skills' report structures are fixed and machine-parseable, so a deterministic parser satisfies both without asking an LLM to re-judge. This is the FR-014 gap the sibling workflow solved with gate-verdict channels; here the extraction source is the skill's own fixed field rather than a grade-skill review.
- **Alternatives considered**:
  - _Addendum instructing the agent to also write a verdict JSON sidecar_: one more artifact to keep in sync with the report, and an LLM-written routing input is not deterministic (constitution IV). Rejected in favor of parsing the skill's native fixed field.
  - _LLM verdict-reader stage (grade-style)_: non-deterministic routing over a field the skill already states exactly. Rejected.
  - _Routing inside the prompt stage's outcome collector_: collectors run in the runner, but parsing belongs in a testable exported function (FR-015); a script stage keeps the parse unit-testable and the graph honest about its channels. Rejected.

## R4. Repair-loop topology and budgets (FR-006, SC-003)

- **Decision**: The chart's cycles are plain backward edges: `verify-verdict → assess` (failed), `verify-verdict → fix` (partial), `fix-outcome → assess` (fix records the assessment was wrong / not applied). The runner's native budgets bound them and nothing else — **3 backward jumps per destination stage, 8-lap ceiling**, exactly the spec's Assumption, raisable per run with `--max-jumps` / `--max-laps`, with zero custom machinery. Each route function sends every non-terminal verdict to its target unconditionally; the runner enforces the cap and emits the halt record naming the destination, while the outstanding findings stay in the latest verdict channel's artifact.
- **Rationale**: The runner's ledgers are the single source of truth for re-entry budget — per-invocation (a resume re-opens them, so a budget-exhausted run resumes into fresh budget against the repaired tree) and configurable at trigger time (Principle I; consistent with 001's R4).
- **Reversal (supersedes the original design)**: this research originally added per-destination arrival counting over folded state (the sibling `MAX_FIX_ROUNDS` pattern) that predicted exhaustion and routed to `setRouteNote` with the stopping stage and inline findings. It is removed: the mirrored count froze the runner's _default_ (3) as a literal, so it always bound before the configured cap and made `--max-jumps` inert, and because folded-trail entries replay on resume it re-halted a resumed run immediately, blocking the recovery the runner's fresh-per-invocation ledgers provide.
- **Alternatives considered**:
  - _Per-route arrival counting + structured `setRouteNote` halt_ (the original decision): rejected per the Reversal above — an inline findings payload is not worth a second, non-configurable, resume-immune budget.
  - _Single shared loop counter across assess↔fix↔test_: the spec binds the budget generically ("every repair cycle MUST be bounded"); per-destination counting matches the runner's native semantics. Rejected as novel complexity without a spec mandate — unchanged by this reversal.
  - _`progress` hook waivers_: waives runner jump counting but not the absolute lap ceiling. Rejected as a budget mechanism; available as a convergence optimization.

## R5. Triage outcome mapping (FR-003)

- **Decision**: `triage` maps the assess skill's outcomes onto the chart's three edges:
  - `assessment.md` **absent** (skill early-exited on an empty/unintelligible report, or the stage failed to produce one) → `outcome: "unsupported"` → **FAIL** the workflow with an appropriate message before any source change (chart: unsupported diagnosis → FAIL; Edge Cases).
  - `Verdict: invalid` (intelligible report judged not-a-bug) → `outcome: "not-a-bug"` → terminal `report` stage: clean completion, zero source changes, **no commit** (SC-007).
  - `Verdict: valid` or `likely valid, needs reproduction` → `outcome: "bug"` → fix stage. `likely valid` rides to the fix with its unresolved `[NEEDS CLARIFICATION]` items recorded as findings; the missing reproduction evidence surfaces at verification, where an unexercised reproduction forces `partial`/`failed` routing rather than a commit (FR-005).
- **Rationale**: The chart is normative; the skill's three verdict values plus its early-exit path are the only outcomes it can produce, and the mapping above is the unique one that preserves all three chart edges.
- **Alternatives considered**:
  - _Treating `likely valid` as insufficient evidence → FAIL_: would fail runs the spec-kit guide intends to proceed (the fix skill supports the value and halts only on unresolved clarifications in automated mode, which the addendum resolves by proceeding with recorded findings). Rejected.

## R6. Branch, checkpoints, and the terminal squash (FR-007, FR-009, FR-010)

- **Decision**: The `branch` stage (acts script, run start, right after `guard`) checks out **`bug/<bug-slug>`** from the trigger-time HEAD via the sibling's `checkoutFeatureBranch` (idempotent when the branch exists and matches); the trigger-time branch never receives run commits. Checkpoint mechanics reuse `commitCheckpoint`/`checkpointDirective` and a second lifecycle registration in the envelope config: `assess`, `fix`, and `test` checkpoint their bug-directory artifacts on completion (commit message `chore(spec-bug): checkpoint <stage> — bug <slug>`); `guard`, `branch`, `const-check`, the verdict scripts, confirm stages, `report`, and `commit` are exempt (verdict/decision artifacts live under `.rpiv/`, not feature-branch material — the sibling's exemption rationale). The terminal `commit` stage dispatches the rpiv `commit` skill prompt (reusing `commitPrompt`) to squash the checkpoints into one structured commit. The `fix` stage's checkpoint directive additionally stages the source paths it changed, so the repair's edits are durable and attributable from the first cycle onward.
- **Rationale**: FR-009/FR-010 are settled sibling behavior ("settled decisions carried over" per the spec's chart annotations); the only new decision is the branch namespace `bug/<slug>` (distinct from `NNN-feature` spec branches so bug runs never collide with spec-build branches) and the fix-stage source staging.
- **Alternatives considered**:
  - _Checkpointing on the checked-out branch (no branch stage)_: violates FR-009. Rejected.
  - _`002-`-style numbered branch_: the number sequence is owned by spec directories, not bugs; `bug/<slug>` is collision-free and self-describing. Rejected.

## R7. Guard, resume, and run identity (FR-010, FR-012, SC-004)

- **Decision**: Resume is native: every stage lands a JSONL row in `.rpiv/workflows/runs/<run-id>.jsonl`; `/wf @<run-id>` folds the trail and re-enters at the pending stage; completed stages replay from journaled output. No custom artifact-diff replay pass (FR-010 explicitly forbids one). Crash drift is covered by appending `buildReconciliationNote` (sibling implementation, fail-soft) to every prompt stage's dispatch. The per-bug guard is the **first stage** (`guard`, script): it parses the trigger argument (`contracts/workflow-input.md`), rejects empty/too-short reports up front (Edge Cases), then scans run headers for workflow `spec-bug` + the same `bugSlug` in a non-terminal state (`active`) and refuses with the blocking run's id; runs for other slugs are unaffected (FR-012). Implementation reuses `scanActiveRuns(runsDir, workflowName)` and extends the run-record scan key additively (a `bugSlug` field alongside the sibling's `featureDirectory`); `checkConstitution` is reused verbatim for the const-check stage.
- **Rationale**: 001 R7 settled this design; the guard is genuinely absent from the runner and the spec requires it per-bug. Additive extension keeps the sibling's published behavior intact (Principle V — MINOR).
- **Alternatives considered**:
  - _Lockfile advisory_: racy, not auditable; the JSONL headers are authoritative. Rejected.
  - _Global single-run lock_: the spec requires per-slug isolation with cross-slug independence. Rejected.

## R8. Confirmation mode — two pause points (FR-013)

- **Decision**: A `--confirm` token in leading/trailing trigger position selects confirmation mode (default: fully unattended, SC-001). Two checkpoint stages reuse the sibling's parked-question pattern (`confirmCheckpointPrompt` + `confirmOutcome`-style collector writing a decision JSON under `.rpiv/artifacts/checkpoints/<run-id>/`): `assess-confirm` pauses after the assessment summary (diagnosis + proposed remediation, before any fix) and `verify-confirm` pauses after verification with the patch summary and evidence, before commit. Decline routes to halt with a structured report. The `triage`/`verify-verdict` edges consult the mode flag (`readsData: false`) and route confirm checkpoints in only when enabled; verdict routing between assess/fix/test itself is mechanical and never pauses.
- **Rationale**: The spec pins exactly two human-review points; the sibling's question-parking confirm mechanism is the runner's sanctioned pause primitive and its go-ahead/decline contract is already implemented and tested.
- **Alternatives considered**:
  - _Pausing at every stage_: violates FR-013's "two human-review points" and the mechanical-routing rule. Rejected.
  - _Silent wait without a question_: runs are detached; question parking is the only sanctioned pause. Rejected (same as 001 R6).

## R9. Fix-stage scope deviation (FR-004)

- **Decision**: The `fix-outcome` script parses `fix.md`'s fixed fields: `Status: applied` with no deviation-driven re-assessment need → `test`; `Status: not-applied` or a **Deviations from Assessment** entry indicating the assessment was wrong → `outcome: "re-assess"` with the deviation text as findings → backward edge to `assess` (budgeted per R4). The fix dispatch addendum restates the skill's own rule (stop editing, document under Deviations, recommend re-assessment) so the recorded deviation is machine-detectable from the report's fixed structure. The fix stage remains the only stage permitted to modify source code; `test`'s addendum forbids source edits and the checkpoint design (R6) makes any surprise edit visible in the bug directory's audit trail.
- **Rationale**: FR-004's obligations map 1:1 onto the fix skill's native report structure; parsing it is deterministic and satisfies "record the deviation rather than silently expanding."
- **Alternatives considered**:
  - _A dedicated deviation-detection LLM step_: the skill already documents deviations in a fixed section; re-judging it adds nondeterminism. Rejected.
  - _Letting `test`'s failed verdict absorb the wrong-assessment case_: loses the fix stage's explicit finding and forces a full verification cycle for a known-bad diagnosis. Rejected (the skill's stop rule exists precisely to avoid this).

## R10. Testing strategy and toolchain baseline

- **Decision**: Vitest (recorded stack), test-first (constitution II). Unit: input-parsing matrix, guard refusal matrix, verdict parsers (well-formed, malformed, missing file), every route branch including budget-exhausted halt, prompt builders (addendum content + vanilla-skill-state guard extended to the bug skill files). Contract: `validateWorkflow()` zero errors. Integration (deterministic mock host, per `tests/integration/helpers/mock-host.ts`): happy path to squashed commit; not-a-bug zero-commit; failed→assess and partial→fix loops; resume-after-assessment skips the assessment; same-slug refusal; confirm-mode decline halt. Toolchain: Node 22 LTS, ESM, `tsc --noEmit`, ESLint + Prettier, TypeBox Standard Schema v1 — the recorded stack verbatim; no new dependency is introduced.
- **Rationale**: Mirrors 001 R9/R10, which the constitution and the recorded stack already bless; SC-005's 10-report trial is a manual validation scenario documented in `quickstart.md`, not a merge gate.
- **Alternatives considered**:
  - _Adding a verdict-parsing library_: report structures are fixed single-field lines; a hand parser with schema validation is smaller (Principle I). Rejected.
  - _Live-pi-session e2e as the merge gate_: non-deterministic; kept as quickstart scenarios. Rejected.
