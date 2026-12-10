# Implementation Plan: Automated Spec-Kit Build Workflow

**Branch**: `001-spec-build-workflow` | **Date**: 2026-12-06 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `specs/001-spec-build-workflow/spec.md`

## Summary

Build an rpiv workflow (`spec-build`) that automates the full spec-kit lifecycle —
guard → run-start feature branch → constitution check → specify → clarify gate →
tech-stack checkpoint → plan → plan gate → tasks → all-readiness gate → implement →
converge loop → squashed structured commit — behind a single `/wf spec-build`
trigger. The dedicated feature branch is created at run start from the
trigger-time HEAD; every non-gate stage commits its artifact as a checkpoint on
that branch, and the terminal commit squashes the checkpoints into one structured
commit (FR-009, FR-010). The workflow is authored as a
TypeScript `defineWorkflow` graph in the project's TypeScript codebase,
registered through the project workflow config so it appears under the standard
`/wf` trigger. Automated readiness gates emit machine-readable verdicts
(Standard-Schema-validated JSON) that drive deterministic routing; every fix
loop is a backward edge bounded solely by the runner's built-in budgets
(3 backward jumps per destination, 8-lap ceiling, raisable per run with
`--max-jumps` / `--max-laps`). The application layer adds no second budget and
no budget-spent detector: every gate failure routes to its fix arm
unconditionally and the runner enforces the cap (FR-007, SC-003; research R4). The
all-readiness gate runs `speckit.analyze` over spec + plan + tasks and folds
its findings into a `GateVerdict` deterministically against a trigger-time
configurable maximum-severity threshold (default `medium`: `high`/`critical`
findings fail the gate, `medium`/`low` pass) (FR-006; spec clarification
2026-12-07). The converge
loop is three-way per the spec chart: appended outstanding tasks re-enter
implement; a converged run whose report records spec contradictions routes to
the all-fix arm (rejudged through the all-readiness gate, never silently
narrowing the spec) instead of committing; only a contradiction-free
convergence proceeds to the squashed commit. Resume after
interruption uses the runner's native append-only JSONL run trail
(`​/wf @<run-id>`) — no custom artifact-diff replay pass; to cover mid-stage crash drift,
prompt stages re-entered after a crash receive a dirty-workspace reconciliation
note instructing the agent to check for the crashed attempt's partial edits
before deciding anew (FR-010). A script stage enforces the per-feature
active-run guard (FR-015). The tech-stack checkpoint infers the stack from repo signals in the
default unattended mode and asks (with suggestions) via a parked question only
when inference fails or confirmation mode is active (FR-004, FR-014).

## Technical Context

**Language/Version**: TypeScript (strict mode per constitution) on Node.js 22 LTS, ESM. Workflow files are loaded by the rpiv runner via `jiti` (no build step); the project itself ships typed sources compiled with `tsc --noEmit` type-check plus vitest.

**Primary Dependencies**:

- `@juicesharp/rpiv-workflow` — authoring DSL (`defineWorkflow`, `produces`, `acts`, `gate`, `match`, `defineRoute`, loops, collectors/parsers, `validateWorkflow`), provided by the rpiv-workflow loader wherever the file lives.
- pi coding agent + `rpiv-pi` extension — the `/wf` trigger, workflow execution host, child-session dispatch, and bundled rpiv skills (`grade`, `amend`, `remediate`, `commit`, `design-review`-style checkpoints).
- spec-kit pi integration v1.4.8 — stage commands delivered as `.pi/prompts/speckit.{constitution,specify,clarify,plan,tasks,analyze,implement,converge}.md`; invoked by the workflow's child sessions (prompt stages), not reimplemented. The all-gate dispatch composes `speckit.analyze` (non-mutating cross-artifact analysis; findings carry CRITICAL/HIGH/MEDIUM/LOW severities) plus the workflow-owned verdict fold.
- `typebox` — supplied by the pi loader to workflow files; used for all `inputSchema`/`outputSchema` (Standard Schema v1).

**Storage**: File-based only. spec-kit artifacts under `specs/<NNN>-<featureSlug>/` (data-model.md §1); rpiv run state as append-only JSONL at `.rpiv/workflows/runs/<run-id>.jsonl`; gate verdicts as JSON under `.rpiv/artifacts/verdicts/`; tech-stack choice recorded as a JSON artifact in the feature directory.

**Testing**: Vitest (unit per step contract + contract/schema tests + one composed end-to-end integration test), test-first per constitution Principle II.

**Target Platform**: pi coding agent runtime on Node.js 22 LTS (Linux/macOS developer workstations); workflows execute as detached child sessions inside an interactive pi session.

**Project Type**: Workflow-definition package for the pi/rpiv extension ecosystem (orchestration code, not a service or UI).

**Performance Goals**: N/A for throughput; the binding quality goals are determinism (identical inputs → identical routing, per constitution IV) and the spec's SC-005 convergence rate (≥8/10 briefs).

**Constraints**: `validateWorkflow()` must pass with zero errors before the workflow is registered; runner budgets default to 3 backward jumps per destination stage and an 8-lap ceiling; workflow-script determinism contract (no wall-clock/randomness in unit generators or judge predicates); `any` and `@ts-ignore` forbidden (constitution, TypeScript standards).

**Scale/Scope**: One workflow, 18 stages (plus up to 3 confirmation checkpoints
in confirmation mode), 6 schema-validated channels (4 gate verdicts, tech-stack
choice, guard verdict); single repository; one active run per feature directory.

## Constitution Check

_GATE: Must pass before Phase 0 research. Re-check after Phase 1 design._

Constitution v1.1.0 (ratified 2026-12-06; amended 2026-12-07 — Principle VII,
Spec-Kit Skill Independence, added). Assessment per principle:

| Principle                                 | Assessment                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| I. Simplicity First (YAGNI)               | **PASS.** The design composes existing rpiv skills (`grade`, `amend`, `remediate`, `commit`) and spec-kit stage prompts rather than reimplementing them. New abstractions are limited to what the runner does not provide: verdict schemas, gate routes, the stack-inference script, the feature-run guard script, and the feature-branch script. Each is a concrete present need (FR-004, FR-007, FR-009, FR-011, FR-015). No speculative generality: no plugin system, no generic gate framework beyond the four concrete gates the chart requires.                                                                                                                                                                 |
| II. Test-First (NON-NEGOTIABLE)           | **PASS (binding on implementation).** Tasks must be written test-first: unit tests per stage contract (routes, script stages, schema validation) before implementation, plus one integration test composing the graph with a fixed input. No skipped/flaky tests may merge on this branch.                                                                                                                                                                                                                                                                                                                                                                                                                            |
| III. Explicit Contracts at Every Boundary | **PASS.** Every gate route reads a Typed `outputSchema` (TypeBox, Standard Schema v1) validated at runtime; `match`/`defineRoute` branches are driven only by schema-valid verdict data; side-effecting stages are `acts`/`terminal` kinds, declared in the graph; script stages are pure functions of folded state (deterministic).                                                                                                                                                                                                                                                                                                                                                                                  |
| IV. Observability and Determinism         | **PASS.** Every stage lands an audited JSONL row automatically; route decisions carry `setRouteNote` reasons (halt reports name the failing gate — SC-002/SC-003); stack inference and guard logic are deterministic scripts; no time/randomness in graph logic. The crash-resume reconciliation note's fail-soft path (T047/T048: missing or unreadable run trail → no note, never a halt) is an explicit written waiver of Principle IV's "MUST NOT swallow errors" clause: the swallow is confined to an optional advisory lookup and never masks a stage failure; the stage's own errors still fail loudly. Justification recorded in spec.md's resume-semantics clarification (2026-12-06) and data-model.md §2. |
| V. Versioning and Backward Compatibility  | **PASS.** The workflow declares a semver version; verdict schemas are exported, versioned types; the workflow pins the spec-kit integration command set it depends on (>= the pi integration's current prompts) and treats schema changes to verdicts as MAJOR.                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| VI. Composability and Reuse               | **PASS.** Every stage is a prompt/skill/act stage dispatching an independently invocable skill or prompt (FR-013); the workflow exposes the standard workflow contract shape so it can be composed as a step of another workflow; reuse decisions recorded in `research.md`.                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| VII. Spec-Kit Skill Independence          | **PASS.** The pipeline never edits `.pi/prompts/` skill files: dispatch prompts name each skill by its resolvable repo-relative path with mandatory load-first wording (src/steps/prompts.ts `skillPath()`), and pipeline obligations (converge report, all-gate fold) ride in dispatch addenda. `tests/unit/prompts.test.ts` guards the vanilla state of every skill file and the resolvable-path wording (bug: dispatch-bypasses-skills).                                                                                                                                                                                                                                                                           |
| TypeScript Standards                      | **PASS.** strict tsconfig, no `any`, TypeBox runtime validation at all external boundaries (verdict files, run-state reads), ESLint + Prettier, Node 22 LTS ESM chosen once.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |

**Gate result: PASS — no violations; Complexity Tracking left empty.**

**Post-Phase-1 re-check (2026-12-06)**: Re-evaluated after generating
`research.md`, `data-model.md`, `contracts/`, and `quickstart.md`.

- **I. Simplicity**: the design adds exactly five new script/prompt units
  beyond composed rpiv skills and spec-kit prompts (input/guard parse, stack
  inference, branch, converge diff, checkpoint prompts) — each traced to a
  requirement in `contracts/stage-contracts.md`. No generic gate framework was
  introduced; the four gates share one schema instead of four.
- **III. Explicit Contracts**: all four gate verdicts, the stack choice, and
  the guard verdict now have published TypeBox schemas with runtime
  validation; every edge consumes only validated fields.
- **IV. Determinism**: `data-model.md` §7 and stage-contracts rule 2 bind all
  script stages to folded-state purity; no clock/randomness in graph logic.
- **VI. Composability**: stage contracts declare each stage as independently
  invocable; reuse of `grade`/`amend`/`commit` skills is recorded in
  `research.md` R3/R4/R8.
- **TypeScript standards / quality gates**: toolchain pinned in research R10
  (strict, no `any`, vitest, eslint+prettier, `validateWorkflow()` as a CI
  test).

**Post-design gate result: PASS — no new violations; no Complexity Tracking
entries required.**

**Post-review re-check (2026-12-06)**: The requirements-review clarifications
(spec.md, session 2) changed no principle assessment: the branch stage moved to
run start (graph-order change only, no new abstraction), checkpoint commits
reuse the runner's commit mechanics, and the empty-constitution halt reuses the
existing const-check route. Still PASS; Complexity Tracking remains empty.

**Post-amendment re-check (2026-12-07)**: The all-gate amendment (spec.md,
session "all-gate analysis") replaces the bespoke all-gate review prompt with
composition of the existing `speckit.analyze` command plus a deterministic
findings→verdict fold against a configurable severity threshold. This strengthens
Principle I (compose the existing command rather than reimplement the judgment)
and Principle VI (the analysis step is independently invocable); the fold is one
small exported script unit in `src/steps/gates.ts`, traced to FR-006/FR-012. No
new abstractions, no graph-topology change (the all-gate stage count is
unchanged).

- **VII. Spec-Kit Skill Independence**: the 2026-12-07 amendment added
  Principle VII; dispatch composes vanilla `.pi/prompts/speckit.*.md` skills
  by resolvable path with pipeline obligations as additive dispatch addenda
  (no skill edits), guarded by `tests/unit/prompts.test.ts`.

Still PASS; Complexity Tracking remains empty.

**Post-amendment re-check (2026-12-08)**: The template-copy constitution amendment (spec.md Clarifications, session 2026-12-08) refines FR-002: const-check treats a spec-kit template copy as un-initialized and routes it to the constitution-creation stage. Assessment: Principle I — no new abstraction class; the check is a deterministic signal evaluation (normalized template equality, `.constitution-template.json` sha256, placeholder tokens) inside the existing `src/steps/guard.ts` const-check unit, and it degrades rather than hard-fails when the template file is absent. Principle III — the distinction is published as an additive `initialized` field on the const-check payload (data-model.md §4). Principle IV — all three signals are pure functions of file state; no clock/randomness. As-built via the bug workflow (`bug constitution-checks-both-spec-build-spec-bug-check`); no graph-topology change. Still PASS; Complexity Tracking remains empty.

## Project Structure

### Documentation (this feature)

```text
specs/001-spec-build-workflow/
├── plan.md              # This file
├── research.md          # Phase 0 output
├── data-model.md        # Phase 1 output
├── quickstart.md        # Phase 1 output
├── convergence-trial.md     # SC-005 trial evidence (T046; re-validated by T062)
├── quickstart-results.md    # T045 scenario execution results
├── glossary.md          # Domain terms + canonical naming (synonym map across artifacts)
├── checklists/          # Requirements-quality review checklists
├── contracts/           # Phase 1 output
│   ├── workflow-input.md          # /wf spec-build input contract (FR-001, FR-014)
│   ├── gate-verdict.schema.md     # Gate Verdict TypeBox schema (FR-011, SC-002)
│   ├── tech-stack-choice.schema.md# Tech-Stack Choice schema (FR-004)
│   ├── run-guard.schema.md        # Active-run record schema (FR-015)
│   └── stage-contracts.md         # Per-stage input/output contracts (FR-013)
└── tasks.md             # Phase 2 output (NOT created by /speckit.plan)
```

### Source Code (repository root)

```text
src/
├── workflows/
│   └── spec-build.ts        # defineWorkflow graph: stages + edges + routes
├── steps/
│   ├── prompts.ts           # Prompt builders for spec-kit stage dispatches
│   ├── gates.ts             # Route functions (clarity/plan/all gates) + verdict folds
│   ├── stack.ts             # Deterministic stack-inference script + choice artifact
│   ├── guard.ts             # Per-feature active-run guard script (start stage)
│   ├── branch.ts            # Feature-branch derivation/checkout script (run-start stage, after guard)
│   ├── checkpoints.ts       # Checkpoint-commit helper + crash-resume reconciliation note (T048)
│   ├── artifacts.ts         # As-built: artifact handling shared across stages (bug workflows)
│   └── bug-*.ts             # As-built: bug-workflow units (guard, input, prompts, routes,
│                            #   verdicts, checkpoints) — landed via the bug pipeline, not
│                            #   Phase tasks; dispatched independently of spec-build
└── schemas/
    ├── verdict.ts           # GateVerdict TypeBox schema + parser
    ├── tech-stack.ts        # TechStackChoice TypeBox schema
    └── run-guard.ts         # RunRecord TypeBox schema

.rpiv/workflows/
└── config.ts                # Registration: default-export the spec-build workflow

tests/
├── unit/                    # One test file per src/ module, plus contract tests
│                            # (converge diff, verdict-retry) without a 1:1 module
└── integration/             # Composed graph run with fixed input (deterministic host)

docs/
└── spec-build.md            # Reuse decisions + /wf spec-build usage (T044)

package.json                 # vitest, typescript, eslint, prettier; type: module
tsconfig.json                # strict: true, noImplicitAny, strictNullChecks
vitest.config.ts
.eslintrc / prettier config
```

**Structure Decision**: Single-project layout (Option 1 in the template). The
workflow graph lives in `src/workflows/` per the spec's Assumptions
("delivered as a workflow definition in the project's TypeScript codebase");
`.rpiv/workflows/config.ts` is the runner's project-config layer that makes it
appear under `/wf spec-build`. Steps are split into small modules because the
constitution requires each gate/fix/prompt to be independently testable and
reusable outside the workflow (FR-013, Principle VI); the jiti loader resolves
`@juicesharp/rpiv-workflow` and `typebox` for any file location, while the
project's own `node_modules` resolves the relative imports from
`src/`.

## Complexity Tracking

> No Constitution Check violations — section intentionally empty.
