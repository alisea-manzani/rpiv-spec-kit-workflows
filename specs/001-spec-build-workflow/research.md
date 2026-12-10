# Phase 0 Research: Automated Spec-Kit Build Workflow

**Feature**: `001-spec-build-workflow` | **Date**: 2026-12-06

Sources consulted:

- `@juicesharp/rpiv-workflow/docs/workflow-basics.md`, `docs/workflow-authoring.md`, `docs/embedding.md` (local copies of https://rpiv-pi.com/docs/explanation/how-a-workflow-works/ and the authoring reference)
- rpiv-pi built-in workflows: `extensions/rpiv-core/workflows/{build,shared,ship,vet}.ts`
- Bundled speckit workflow: `.specify/workflows/speckit/workflow.yml` (registry v1.0.2)
- spec-kit pi integration v1.4.8 prompts: `.pi/prompts/speckit.*.md`
- spec-kit quickstart: https://github.github.io/spec-kit/quickstart.html

All NEEDS CLARIFICATION items from the Technical Context were resolved by
direct inspection of the installed tooling; each decision below names the
alternatives considered and why they were rejected.

---

## R1. Workflow authoring format

- **Decision**: Author the workflow as a TypeScript `defineWorkflow({ name, start, stages, edges })` graph, loaded by the rpiv runner via jiti, registered in the project config `.rpiv/workflows/config.ts` (default-export). The workflow's `name` is `spec-build`, which makes it appear under `/wf spec-build`.
- **Rationale**: The spec's Assumptions mandate delivery "as a workflow definition in the project's TypeScript codebase" under the standard trigger (`/wf spec-build`). The rpiv DSL is the only authoring surface that produces `/wf` entries from project code (basics.md "File structure", "Layer merging").
- **Alternatives considered**:
  - _spec-kit YAML workflow (`.specify/workflows/`)_: the bundled `speckit` workflow shows this format supports steps + human `gate` verdict steps, but its gates are approve/reject-with-abort only — no backward edges, no fix loops, no budgeted re-judgment, and it registers under spec-kit's workflow runner, not `/wf`. Rejected: cannot express FR-003/005/006/007/008.
  - _pi extension with custom slash command_: would not appear under the standard `/wf` trigger the spec requires. Rejected.

## R2. Stage dispatch: how spec-kit commands are invoked

- **Decision**: spec-kit stages are **prompt stages** (or skill-dispatch stages) whose child-session prompt instructs the agent to execute the corresponding spec-kit prompt command (`speckit.constitution`, `speckit.specify`, `speckit.clarify`, `speckit.plan`, `speckit.tasks`, `speckit.implement`, `speckit.converge`) with the run's artifacts as arguments. The workflow passes upstream artifact handles/paths via `reads:` so each stage receives the spec, plan, or verdict files it needs. This follows the rpiv pattern of prompt builders embedding a command plus artifact paths (build.ts `RESEARCH_BRIEF_PROMPT`, shared.ts `RECONCILE_FIX_PROMPT`: `"/skill:amend --plans <path> ..."`).
- **Rationale**: The pi integration ships spec-kit as prompt templates under `.pi/prompts/` (manifest v1.4.8). The workflow is an automation layer _on top of_ those commands (spec Assumptions), never a replacement (FR-001..FR-008 stage semantics stay spec-kit's).
- **Alternatives considered**:
  - _Reimplementing stage logic inside workflow prompts_: duplicates spec-kit behavior, violates Principle VI (compose existing units first). Rejected.
  - _Script stages shelling out to a spec-kit CLI_: the pi integration exposes prompts, not a CLI in this repo; shell-outs would bypass the child-session artifact conventions. Rejected.

## R3. Gate (readiness judgment) mechanics — CLARITY / PLANGATE / ALLGATE / CONVERGE

- **Decision**: Each gate is a dedicated review stage that dispatches the rpiv `grade` skill (or a purpose-built review prompt where the graded dimension is spec-kit-specific) and publishes a **Gate Verdict** JSON artifact, collected by a `verdictOutcome`-style collector and validated with a TypeBox `outputSchema` (`{ pass: boolean, gate: string, findings: Finding[], ... }`). Routing uses `defineRoute`/`match` reading the verdict channel with `readsData: true`, so pass/fail is only ever decided from schema-validated data (FR-011). The convergence gate reads spec-kit's native semantics: converged ⇔ the `speckit.converge` pass appended no outstanding tasks to `tasks.md` (resolved spec clarification), implemented as a script stage that diffs the tasks artifact — deterministic, no LLM judgment for the converged/not-converged edge.
- **Rationale**: The spec's chart annotations explicitly delegate "how ready is it?" to a design-phase decision, suggesting rpiv-plan-grade/slice-grade-style checks. rpiv's grade-skill + verdict-channel + `defineRoute` pattern is the proven in-repo instance of exactly that (build.ts `plan-grade`, `slice-grade`), and it satisfies FR-012 (supply missing judgment as a dedicated review step) and SC-002 (machine-readable verdicts).
- **Alternatives considered**:
  - _spec-kit YAML `type: gate` steps with `verdict_input`_: requires an external human/CLI to supply the verdict string; not automated. Rejected (same reason as R1).
  - _Free-form LLM routing (route on prose)_: FR-011 forbids prose-only pass/fail. Rejected.

## R4. Bounded fix loops (runner-enforced)

- **Decision**: Fix loops are plain **backward string edges** (clarify→clarity-gate, plan-fix→plan-gate, all-fix→all-gate, implement→converge, converge→implement). The runner's built-in budgets bound them and nothing else: **3 backward jumps per destination stage** (at most 4 executions) and an 8-lap ceiling, matching the spec's Assumption with zero custom machinery, and raisable per run with `--max-jumps` / `--max-laps`. Route functions send every gate failure to its fix arm unconditionally; the runner enforces the cap, emits the halt record naming the destination stage, and the outstanding findings stay auditable in the failing gate's verdict artifact (FR-007, SC-003, Edge Cases).
- **Rationale**: The runner's ledgers are the single source of truth for re-entry budget: they are per-invocation (a resume re-opens them, so a budget-exhausted run resumes into fresh budget against a repaired tree) and configurable at trigger time. Principle I — prefer composing existing behavior.
- **Reversal (supersedes the original design)**: this research originally added an app-layer arrival counter per fix channel (rpiv's `maxFixRounds` pattern from `workflows/shared.ts`) that predicted exhaustion and routed to `setRouteNote` with the gate name, verdict path, and inline findings. It is removed. The mirrored counter froze the runner's _default_ (3) as a literal, so it always bound before the configured cap — making `--max-jumps` inert — and because folded-trail channel entries replay on resume, a budget-exhausted run re-halted immediately, blocking the hand-repair-then-resume recovery the runner's fresh-per-invocation ledgers were meant to provide. An inline findings note did not justify a second, non-configurable, resume-immune budget.
- **Alternatives considered**:
  - _App-layer arrival counter + structured `setRouteNote` halt_ (the original decision): rejected per the Reversal above — the halt note's payload is worth less than a budget that composes with the runner's flags and with resume.
  - _`progress` hook waivers (`"improved"` waives a counted re-entry)_: waives runner jump counting but not the absolute lap ceiling, and it changes _when_ the budget is spent rather than removing the mirror. Rejected as a budget mechanism; still available as a convergence optimization on a fix stage.
  - _Per-stage `loop.max` caps inside `iterate`/`assess` loops_: these model unit loops, not re-dispatch of a whole stage after an external fix; they don't fit the chart's fix-and-rejudge topology. Rejected.

## R5. Tech-stack checkpoint (STACKASK)

- **Decision**: A **script stage** (`produces.script`, deterministic) implements inference: read `package.json`, lockfiles, `tsconfig.json`, framework/manifest markers in the repo and emit a ranked `TechStackChoice` artifact (`{ stack, source: "inferred"|"developer"|"default", candidates: [...] }`) with a TypeBox `outputSchema`. In default unattended mode, a confident inference (>threshold from manifest evidence) is recorded and the run proceeds; when inference is impossible **or** confirmation mode is active, a following checkpoint stage dispatches a skill that asks the developer with the ranked candidates via `ask_user_question` (rpiv's question-parking mechanism; ≤1 parked question per unit), recording the answer into the same artifact shape (FR-004). Planning prompt stages `reads:` the choice artifact, so the run never plans against an unrecorded stack.
- **Rationale**: The resolved clarification says unattended mode infers from existing code and asks only when inference fails; rpiv has no built-in confirm-stage factory, and question parking is its sanctioned interaction pattern (question-lifecycle). A script stage keeps inference deterministic (Principle IV) and unit-testable (FR-013).
- **Alternatives considered**:
  - _Always ask_: violates SC-001 (no interactive exchanges in default mode). Rejected.
  - _Never ask, default silently when inference fails_: violates FR-004's "when neither yields an answer it MUST ask". Rejected.

## R6. Confirmation mode (FR-014) and trigger-time input

- **Decision**: The `/wf spec-build` argument string is parsed by a leading **script stage** (`input-parse`): it extracts the feature description and a `--confirm` token (default: fully unattended). A `confirm` flag in the folded state gates a per-gate checkpoint stage: after each quality gate summarizes its verdict, a checkpoint stage (skill that calls `ask_user_question` with the verdict summary) requires an explicit go-ahead; decline routes to halt with a structured report. In unattended mode the checkpoint stages route through (edge function checks `state` flag with `readsData: false`).
- **Rationale**: `/wf` passes the whole argument as the start stage's prompt and only special-cases `--name`/`@ref`; a leading-token flag parsed by a deterministic script matches how rpiv handles trigger-time options (cf. `--max-jumps`) while keeping the description as free text. The go-ahead pause reuses question parking rather than inventing an interaction channel.
- **Alternatives considered**:
  - _Environment/config toggle instead of trigger flag_: spec says "selected by a flag at trigger time". Rejected.
  - _Pausing the run without a question (silent wait)_: rpiv runs are detached; the only sanctioned pause primitive is question parking. Rejected.

## R7. Resume, run identity, and per-feature active-run guard

- **Decision**: Resume (FR-010, SC-004) is provided natively: every stage lands a JSONL row in `.rpiv/workflows/runs/<run-id>.jsonl`, and `/wf @<run-id>` folds the trail and re-enters at the pending step; completed units replay from journaled output. The workflow honors the determinism contract: all script-stage logic (stack inference, guard, branch, converge-diff) is a pure function of folded state and filesystem artifacts, with no clock/randomness. FR-015's per-feature guard is the **first stage** (`guard`, `produces.script`): it scans run headers (workflow name + feature directory) for a run in an active (non-completed, non-halted) state for the _same_ feature directory and halts with the active run's id, or passes; runs for other feature directories are unaffected. Feature-directory identity derives from the parsed feature description/spec slug.
- **Rationale**: Rebuilding resume bookkeeping would duplicate the runner (Principle I/VI violation); the guard is genuinely absent from the runner (it has no per-feature notion), so a small script stage is justified. Run state reads go through schema-validated records (Principle III).
- **Alternatives considered**:
  - _Advisory lockfile only_: racy and not auditable; the runner's JSONL headers are the authoritative record. Rejected.
  - _Global single-run lock_: spec explicitly requires per-feature isolation. Rejected.

## R8. Commit stage and feature branch (FR-009)

- **Decision**: Two stages: a `branch` script stage (`acts.script`) that runs **at run start, immediately after `guard`** — it derives the branch name from the spec directory name (e.g. `001-spec-build-workflow`), creates/checks it out deterministically from the trigger-time HEAD (idempotent if it exists and matches), and records it, so every FR-010 checkpoint commit lands on the feature branch for the run's whole duration; then a terminal `commit` stage dispatching the rpiv **`commit` skill** (structured, convention-based commit messages — Principle VI reuse), which squashes the checkpoint commits into one structured commit summarizing the delivered work. The trigger-time checked-out branch never receives commits directly (the run switches to the new branch at start, before any commit).
- **Rationale**: The spec's clarification mandates a dedicated feature branch derived from the spec directory name; rpiv ships a `commit` skill for structured commits, so the workflow composes it instead of hand-rolling git logic beyond branch mechanics (which the spec leaves as a design detail).
- **Alternatives considered**:
  - _Let the commit skill decide the branch_: the resolved clarification pins branch derivation to the spec directory name; leaving it to the skill risks committing on the user's checked-out branch. Rejected.
  - _`gitCommitCollector`-only verification without a branch stage_: no mechanism to guarantee the dedicated branch. Rejected.
  - _Branch stage late (after `converge`)_: incompatible with FR-010's checkpoint commits, which need the feature branch to exist from the first stage onward. Rejected in favor of run-start creation.

## R9. Testing strategy (constitution Principle II)

- **Decision**: Vitest, test-first. Unit tests cover: every route function (pass/fail/budget-exhausted branches), every script stage (stack inference against fixture repos, guard matrix, branch derivation, converge-diff), and schema accept/reject at runtime boundaries. Contract tests validate the workflow itself with `validateWorkflow()` (zero errors) — treated as a test, run in CI. One integration test composes the full graph against a deterministic mock host with a fixed input and asserts stage order, artifact production, and halt-report content for an injected failing verdict (SC-002/SC-003 behavior).
- **Rationale**: Constitution II requires unit tests per step contract and ≥1 composed end-to-end test; the rpiv embedding API (`runWorkflow` with a host port) makes an in-process integration test feasible without a live pi session.
- **Alternatives considered**:
  - _Jest_: heavier ESM/TS friction; vitest is the ecosystem default for this stack. Rejected.
  - _Only live e2e against a real pi session_: non-deterministic and slow; kept out of the merge gate, used manually via quickstart.md scenarios. Rejected as the primary gate.

## R10. Toolchain baseline

- **Decision**: Node.js 22 LTS, ESM (`"type": "module"`), TypeScript `strict: true` (no selective disables, no `any`, no `@ts-ignore`), ESLint + Prettier, `tsc --noEmit` type-check gate. Schemas are TypeBox (the loader provides `typebox` to workflow files; Standard Schema v1 is what rpiv accepts).
- **Rationale**: Constitution TypeScript standards; Node 22 is the active LTS line; TypeBox avoids adding a second schema library since rpiv natively maps the pi-supplied `typebox` import.
- **Alternatives considered**:
  - _Zod_: would require bundling an extra dependency into every overlay import path; rpiv already supplies typebox. Rejected.
  - _CommonJS_: ESM chosen once, consistently (constitution). Rejected.
