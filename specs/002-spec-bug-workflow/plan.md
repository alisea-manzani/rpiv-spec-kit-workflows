# Implementation Plan: Automated Spec-Kit Bugfix Workflow

**Branch**: `002-spec-bug-workflow` | **Date**: 2026-12-07 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `specs/002-spec-bug-workflow/spec.md`; recorded stack choice from `specs/002-spec-bug-workflow/tech-stack.json` (mandatory input — tech-stack-choice invariant 1)

## Summary

Build an rpiv workflow (`spec-bug`) that automates the spec-kit bugfix lifecycle
behind a single `/wf spec-bug` trigger, following the author's concept chart:
constitution check (bootstrap when missing) → evidence-based assessment →
triage routing → fix → verification → verdict-driven routing → squashed
structured commit. The run creates a dedicated `bug/<slug>` feature branch at
start; the assessment/fix/test stages dispatch the spec-kit bug-extension
commands (`.pi/prompts/speckit.bug.{assess,fix,test}.md`) as prompt stages whose
reports land in `.specify/bugs/<slug>/` (the traceable audit trail, FR-011).
Because the skills do not publish machine-readable outcomes, the workflow
supplies three dedicated **verdict-extraction script stages** — `triage`,
`fix-outcome`, `verify-verdict` — that deterministically parse the skills'
fixed-structure report fields into schema-validated verdict JSON and drive all
routing (FR-008, FR-014). Triage routes an unsupported diagnosis to a loud
fail, a not-a-bug report to a clean terminal report with zero commits, and a
confirmed bug to the fix stage — the only stage that modifies source code
(FR-004). Verification verdicts route `verified` → commit, `partial` → fix,
`failed` → assessment-with-evidence; all repair cycles are backward edges
bounded by the runner's native budgets (3 backward jumps per destination,
8-lap ceiling, raisable per run with `--max-jumps` / `--max-laps`). The
application layer adds no budget and no spent-detector: the runner enforces the
cap and reports the halt (FR-006, SC-003). Every non-gate stage checkpoints
its artifacts on the feature branch (reusing the sibling `spec-build`
checkpoint machinery); the terminal commit squashes the checkpoints into one
structured commit (FR-007, FR-010). Resume uses the runner's native JSONL run
trail, and prompt stages re-entered after a crash carry the reconciliation
note. A per-bug active-run guard refuses same-slug overlaps (FR-012).
Confirmation mode (FR-013) pauses at exactly two points — after assessment and
after verification, before commit — via parked go-ahead questions; decline
halts with a structured report.

The plan is authored strictly against the **recorded stack** in
`tech-stack.json` (`typescript` / `node` / `vitest` / npm lockfile, high
confidence): a TypeScript `defineWorkflow` graph in `src/workflows/spec-bug.ts`
composed of small exported step modules under `src/steps/` (each independently
importable and unit-testable without instantiating the graph — FR-015),
TypeBox/Standard-Schema validation at every boundary, Vitest test-first per
constitution Principle II, and registration through the project config
`.rpiv/workflows/config.ts` converted to the multi-workflow envelope form so
`spec-build` and `spec-bug` coexist under `/wf` (default stays `spec-build`).

## Technical Context

**Language/Version**: TypeScript (strict mode per constitution) on Node.js 22 LTS, ESM — the recorded `typescript` stack choice (evidence: `tsconfig.json`, `package.json`). Workflow files load via the rpiv runner's jiti loader (no build step); the project itself gates on `tsc --noEmit`.

**Primary Dependencies** (recorded stack — no substitutions):

- `@juicesharp/rpiv-workflow` — authoring DSL (`defineWorkflow`, `produces`, `acts`, `terminal`, `defineRoute`, lifecycle registration, `validateWorkflow`); already a devDependency.
- pi coding agent + `rpiv-pi` extension — the `/wf` trigger, execution host, child-session dispatch, parked questions (`ask_user_question`), and the rpiv `commit` skill.
- spec-kit pi integration — bug-extension stage commands delivered as `.pi/prompts/speckit.bug.{assess,fix,test}.md` plus `.pi/prompts/speckit.constitution.md`; invoked by prompt stages, never reimplemented or edited (constitution Principle VII).
- `typebox` — supplied by the pi loader; all schemas are TypeBox Standard Schema v1.

**Storage**: File-based only. Bug artifacts under `.specify/bugs/<bug-slug>/` (`assessment.md`, `fix.md`, `test.md` — the skill contracts' fixed paths); run state as append-only JSONL at `.rpiv/workflows/runs/<run-id>.jsonl`; verdict JSON under `.rpiv/artifacts/verdicts/`; confirmation decisions under `.rpiv/artifacts/checkpoints/`.

**Testing**: Vitest (recorded stack) — unit tests per step contract + schema accept/reject tests + `validateWorkflow()` contract test + composed integration tests against the deterministic mock host (`tests/integration/helpers/mock-host.ts`), test-first per constitution Principle II.

**Target Platform**: pi coding agent runtime on Node.js 22 LTS; workflows execute as detached child sessions.

**Project Type**: Workflow-definition package for the pi/rpiv extension ecosystem (orchestration code).

**Performance Goals**: N/A for throughput; binding goals are determinism (identical inputs → identical routing, constitution IV) and SC-005 (≥8/10 representative bug reports reach a verified, committed state unattended).

**Constraints**: `validateWorkflow()` must pass with zero errors before registration; runner budgets default to 3 backward jumps per destination and an 8-lap ceiling; no `any`, no `@ts-ignore` (constitution TypeScript standards); `.pi/prompts/` skill files MUST remain vanilla (Principle VII) — all pipeline obligations ride dispatch addenda; the trigger-time branch never receives run commits (FR-009).

**Scale/Scope**: One workflow, 14 stages (guard, branch, const-check, constitution, assess, triage, assess-confirm, fix, fix-outcome, test, verify-verdict, verify-confirm, commit, report); 4 schema-validated channels (triage verdict, fix-outcome verdict, verification verdict, guard verdict); single repository; one active run per bug slug.

## Constitution Check

_GATE: Must pass before Phase 0 research. Re-checked after Phase 1 design (below)._

Constitution v1.1.0 (ratified 2026-12-06, last amended 2026-12-07). Assessment per principle:

| Principle                                 | Assessment                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| I. Simplicity First (YAGNI)               | **PASS.** The design composes the spec-kit bug-extension skills and the sibling `spec-build` steps (`branch.ts`, `checkpoints.ts`, guard scanning, confirm outcomes, commit prompt) rather than reimplementing them. New code is limited to what is genuinely absent: bug-input parsing, three verdict-extraction scripts, bug routing, bug prompt builders, and the `spec-bug` graph. No generic verdict framework is introduced — three concrete verdict types for three concrete routing decisions.                                           |
| II. Test-First (NON-NEGOTIABLE)           | **PASS (binding on implementation).** Tests are written before implementation: unit tests per step contract (parsers, routes, guard, prompt builders) plus composed integration tests (happy path, not-a-bug, insufficient-fix loop, resume, guard refusal, confirm-mode decline). No skipped/flaky tests may merge on this branch.                                                                                                                                                                                                              |
| III. Explicit Contracts at Every Boundary | **PASS.** Every verdict-extraction stage declares a TypeBox `outputSchema`; routing branches are pure functions of schema-validated folded state — never of prose (FR-008). Skill reports are consumed only through their fixed-structure fields, parsed by deterministic scripts. Side effects are confined to declared stages (`branch`, checkpoint lifecycle, prompt dispatches) and listed in the workflow definition.                                                                                                                       |
| IV. Observability and Determinism         | **PASS.** Every stage lands an audited JSONL trail row automatically; verdicts are machine-readable JSON with findings; halt reports carry `setRouteNote` reasons naming the stopping stage (SC-002/SC-003); all script stages are pure functions of folded state and filesystem artifacts — no clock/randomness. The reconciliation-note lookup's fail-soft path (missing/unreadable trail → no note) carries over the written waiver recorded for the sibling workflow in 001's plan (advisory lookup only; stage failures still fail loudly). |
| V. Versioning and Backward Compatibility  | **PASS.** `spec-bug` declares its own semver `SPEC_BUG_WORKFLOW_VERSION` and pins the spec-kit integration it composes. Sibling steps are extended only additively (optional parameters with unchanged defaults) — a MINOR change per the policy; no published interface changes shape. Verdict-schema changes are declared MAJOR.                                                                                                                                                                                                               |
| VI. Composability and Reuse               | **PASS.** Every routing step, gate-like script, and prompt builder is an exported function with declared input/output types, importable and invocable without the graph (FR-015's acceptance criteria). Reuse decisions are recorded in `research.md` (R7, R8): the workflow reuses `scanActiveRuns`, `checkoutFeatureBranch`, `commitCheckpoint`, `buildReconciliationNote`, `confirmOutcome`/`confirmRoute`-style gating, and the `commit` skill prompt; the config file adopts the envelope form so both workflows register.                  |
| VII. Spec-Kit Skill Independence          | **PASS.** `.pi/prompts/speckit.bug.*.md` and `speckit.constitution.md` are consumed as vanilla upstream files. Dispatch prompts name the resolvable repo-relative skill path, make loading mandatory, and append pipeline obligations (bug slug, automated-mode semantics, no-source-edit rule for `test`, reconciliation note) as an explicit subordinate addendum. The vanilla-state guard test (`tests/unit/prompts.test.ts` pattern) is extended to cover the bug dispatch builders so the separation cannot regress.                        |
| TypeScript Standards                      | **PASS.** strict tsconfig, no `any`, TypeBox runtime validation at every external boundary (report parsing, run-record reads, guard input), ESLint + Prettier, Node 22 ESM chosen once.                                                                                                                                                                                                                                                                                                                                                          |
| Development Workflow & Quality Gates      | **PASS.** type-check → lint → unit → integration must pass in order; new steps ship with tests and contract/schema updates in the same change.                                                                                                                                                                                                                                                                                                                                                                                                   |

**Gate result**: PASS — no violations; proceed to Phase 0.

## Project Structure

### Documentation (this feature)

```text
specs/002-spec-bug-workflow/
├── plan.md              # This file
├── research.md          # Phase 0 output
├── data-model.md        # Phase 1 output
├── quickstart.md        # Phase 1 output
├── tech-stack.json      # Recorded stack choice (mandatory plan input)
├── contracts/           # Phase 1 output
│   ├── workflow-input.md        # /wf spec-bug trigger + parsing contract (FR-001, FR-013)
│   ├── verdicts.schema.md       # Triage/FixOutcome/Verification verdict schemas (FR-008)
│   └── stage-contracts.md       # Authoritative graph + per-stage contracts (FR-002–FR-015)
└── tasks.md             # Phase 2 output (NOT created by /speckit.plan)
```

### Source Code (repository root)

```text
src/
├── workflows/
│   └── spec-bug.ts           # defineWorkflow graph: stages + edges + verdict routes
├── steps/
│   ├── bug-input.ts          # /wf spec-bug argument parsing + slug normalization (FR-001)
│   ├── bug-guard.ts          # Per-bug active-run guard (FR-012), reuses scanActiveRuns
│   ├── bug-verdicts.ts       # Deterministic report-field parsers → verdict JSON (FR-008, FR-014)
│   ├── bug-routes.ts         # triage/fix-outcome/verify-verdict/confirm edge functions
│   └── bug-prompts.ts        # Dispatch prompt builders for assess/fix/test/constitution/confirm/commit
└── schemas/
    └── bug-verdict.ts        # TriageVerdict, FixOutcomeVerdict, VerificationVerdict (TypeBox)

# Reused unchanged or additively extended (no forks):
src/steps/branch.ts           # checkoutFeatureBranch (bug/<slug> naming lives in spec-bug.ts)
src/steps/checkpoints.ts      # commitCheckpoint, checkpointDirective, buildReconciliationNote
src/steps/guard.ts            # checkConstitution, scanActiveRuns (workflow-name parameterized)
src/steps/prompts.ts          # constitutionPrompt, confirmCheckpointPrompt, commitPrompt builders
src/schemas/run-guard.ts      # RunRecord/GuardVerdict (workflow name + bug slug fields)

.rpiv/workflows/
└── config.ts                 # Envelope form: { workflows: [specBuild, specBug], default: "spec-build" }
                              # + per-workflow checkpoint lifecycle registrations

tests/
├── unit/
│   ├── bug-input.test.ts     # Parsing/rejection matrix
│   ├── bug-guard.test.ts     # Same-slug refusal, cross-slug independence
│   ├── bug-verdicts.test.ts  # Report-field parsing incl. malformed/missing reports
│   ├── bug-routes.test.ts    # Every routing branch + budget-exhausted halt
│   └── bug-prompts.test.ts   # Addendum content + vanilla-skill-state guard
└── integration/
    └── spec-bug.*.test.ts    # Composed graph runs: happy path, not-a-bug, failed→assess,
                              # partial→fix, resume, guard refusal, confirm-mode decline

docs/
└── spec-bug.md               # /wf spec-bug usage + reuse decisions
```

**Structure Decision**: Single-project layout, mirroring the sibling
`spec-build` structure (001's plan, "Structure Decision"). The graph lives in
`src/workflows/` per the spec's Assumptions; steps are small modules because
FR-015 and constitution Principle VI require every routing step and prompt to
be independently invocable and testable outside the workflow. Shared logic
(constitution check, run scanning, branch checkout, checkpoint commits,
reconciliation notes, confirm gating) is reused from the sibling's `src/steps/`
modules with additive, backward-compatible extensions where a bug-workflow
parameter is needed (constitution Principle VI — reuse over copy).
`.rpiv/workflows/config.ts` adopts the runner's envelope form (required when
shipping multiple workflows; `workflow-basics.md` "Config files") so both
workflows appear under `/wf` with `spec-build` retaining the default.

## Complexity Tracking

No constitution violations — the table is intentionally empty.

| Violation | Why Needed | Simpler Alternative Rejected Because |
| --------- | ---------- | ------------------------------------ |
| —         | —          | —                                    |

## Post-Design Constitution Re-Check

Re-evaluated after Phase 1 (research.md, data-model.md, contracts/,
quickstart.md): **PASS, unchanged.** The design added no new abstraction
beyond the three verdict types and four step modules planned above; the
not-a-bug zero-commit path (data-model.md §6) required no principle waiver —
the checkpoint exemptions are declared in the workflow definition (Principle
III) and the constitution-bootstrap edge case is documented as a scoped
exception to SC-007's repo-state comparison rather than a swallowed failure
(Principle IV). All Phase 0 research decisions cite recorded-stack choices
only — no technology outside `tech-stack.json` was introduced.
