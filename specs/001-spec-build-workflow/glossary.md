# Glossary: Automated Spec-Kit Build Workflow

**Feature**: `001-spec-build-workflow` | **Purpose**: single source of truth for
domain terms across spec.md, plan.md, tasks.md, data-model.md, and contracts/.
Each entry lists the canonical term (used in new writing) and known synonyms or
aliases found in existing artifacts. Canonical names follow the stage-id and
schema field names in data-model.md §6 and contracts/*.schema.md.

## Workflow & topology

| Canonical term        | Synonyms / aliases seen                      | Definition                                                                                                                                   |
| --------------------- | -------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `spec-build` workflow | the workflow, `/wf spec-build`               | The rpiv workflow definition this feature delivers; one run = one feature lifecycle.                                                         |
| run                   | workflow run, invocation                     | One execution of the entry point for one feature directory; identity is the runner-assigned `runId` (data-model §1).                         |
| feature directory     | spec directory                               | `specs/<NNN>-<featureSlug>`; the per-feature guard key and artifact home.                                                                    |
| feature branch        | dedicated feature branch                     | Branch `<NNN>-<featureSlug>` created at run start from the trigger-time HEAD; carries all run commits, squashed at the end (FR-009).         |
| concept flow chart    | the chart, authoritative branching reference | The author's normative mermaid topology in spec.md; node names (CONSTCHECK, CLARITY, …) map to requirements via the Node-to-Requirement Map. |

## Stages & gates

| Canonical term          | Synonyms / aliases seen                                                                | Definition                                                                                                                                                             |
| ----------------------- | -------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `guard`                 | active-run guard, guard stage                                                          | Start script stage: parses the trigger input, allocates NNN/slug, refuses a second active run for the same feature directory (FR-015).                                 |
| `branch`                | branch stage                                                                           | Run-start acts stage deriving/checkouting the feature branch (data-model §6 #17).                                                                                      |
| `const-check`           | constitution check, CONSTCHECK                                                         | Script stage emitting `{ exists; usable }` (FR-002).                                                                                                                   |
| `clarity-gate`          | CLARITY, specification clarity gate, spec-readiness gate                               | Judgment gate over the specification (FR-003). Chart node: CLARITY.                                                                                                    |
| `plan-gate`             | PLANGATE, plan-readiness gate                                                          | Judgment gate over the plan (FR-005). Chart node: PLANGATE.                                                                                                            |
| `all-gate`              | **all-readiness gate**, ALLGATE, overall-readiness gate, cross-artifact readiness gate | Judgment gate over spec + plan + tasks via `speckit.analyze` + deterministic verdict fold (FR-006). Chart node: ALLGATE. _Canonical term for new writing: `all-gate`._ |
| `converge` (gate)       | convergence check, CONVERGE                                                            | Mechanical check after implement: pass = zero outstanding tasks appended AND zero OPEN spec contradictions (FR-008). Never pauses for confirmation.                    |
| `clarify`               | clarification stage                                                                    | Fix stage around the clarity gate (FR-003). Chart node: CLARIFY.                                                                                                       |
| `plan-fix`              | PLANFIX                                                                                | Fix stage repairing the plan from plan-gate findings (FR-005). Chart node: PLANFIX.                                                                                    |
| `all-fix`               | ALLFIX, overall-readiness fix arm                                                      | Fix stage repairing spec/plan/tasks from all-gate findings; also the target of the converge contradiction arm (FR-006, FR-008). Chart node: ALLFIX.                    |
| `stack`                 | stack-inference stage                                                                  | Script stage ranking tech-stack candidates from repo signals (FR-004).                                                                                                 |
| `stack-ask`             | STACKASK, tech-stack checkpoint, tech-stack question                                   | Parked developer question recording a `source: "developer"` choice (FR-004). Chart node: STACKASK.                                                                     |
| `commit`                | terminal commit stage, rpiv style commit                                               | Terminal stage squashing checkpoint commits into one structured commit (FR-009). Chart node: COMMIT.                                                                   |
| confirmation checkpoint | go-ahead pause, `clarity-confirm`/`plan-confirm`/`all-confirm`                         | Mode-conditional pause after a judgment gate in confirmation mode; never wraps the converge gate (FR-014).                                                             |

## Verdicts, findings & budgets

| Canonical term     | Synonyms / aliases seen                                        | Definition                                                                                                                                                                                                                                     |
| ------------------ | -------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GateVerdict        | gate verdict, structured verdict, machine-readable outcome     | Schema-validated pass/fail + findings + rationale for one gate (data-model §3, contracts/gate-verdict.schema.md; FR-011).                                                                                                                      |
| finding            | actionable finding                                             | One problem item in a verdict, carrying `severity` and `artifact` (data-model §3).                                                                                                                                                             |
| severity           | finding severity                                               | `low < medium < high < critical`; analysis-report severities (CRITICAL/…/LOW) normalize to lowercase (T057/T059).                                                                                                                              |
| `maxSeverity`      | pass threshold, maximum tolerated severity, severity threshold | All-gate pass threshold from the trigger input (`--max-severity` token); default `medium` (FR-006, T058).                                                                                                                                      |
| loop budget        | backward-iteration budget, fix-loop budget                     | Runner-native bounds: ≤3 backward jumps per destination stage, 8-lap ceiling, raisable per run with `--max-jumps` / `--max-laps`; the workflow defines none of its own (contracts/stage-contracts.md rule 1; data-model §1 `Run.loopBudgets`). |
| budget-spent       | exhausted budget, backward-jump cap reached                    | Condition in which the runner refuses a destination stage's re-entry and halts the run; no workflow code detects or reports it (FR-007, SC-003).                                                                                               |
| halt report        | structured halt report, runner halt record                     | Record of a halted run. A route-to-halt carries `setRouteNote` reasons; a budget-exhausted halt carries the runner's record naming the destination stage, with findings read from the verdict artifact (data-model §7 invariant 5).            |
| outstanding tasks  | unmet/incomplete/partial work                                  | Tasks the convergence pass appended or left unmet; their presence fails the converge gate (FR-008).                                                                                                                                            |
| spec contradiction | contradictory specification, OPEN contradiction                | A convergence-reported inconsistency in the spec itself; while OPEN it blocks convergence and routes to `all-fix` (contracts/gate-verdict.schema.md convergence special case).                                                                 |

## Resumability & checkpoints

| Canonical term      | Synonyms / aliases seen                                | Definition                                                                                                                                                                  |
| ------------------- | ------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| run trail           | JSONL trail, append-only trail                         | Runner-owned `.rpiv/workflows/runs/<runId>.jsonl`; the audit and resume source of truth (FR-010).                                                                           |
| checkpoint commit   | checkpoint, durable checkpoint                         | Per-stage artifact commit on the feature branch, squashed by the terminal commit (FR-009, FR-010; T048/T052).                                                               |
| reconciliation note | dirty-workspace reconciliation note, crash-resume note | Advisory note appended to prompt stages re-entered after a crash, directing the agent to inspect partial edits; fail-soft when the trail is unreadable (FR-010; T047/T048). |

## Modes & inputs

| Canonical term    | Synonyms / aliases seen                  | Definition                                                                                                                                       |
| ----------------- | ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| unattended mode   | default mode                             | Default run mode: no interactive exchanges except the FR-004 stack-ask exception (SC-001, FR-014).                                               |
| confirmation mode | `--confirm` mode                         | Mode pausing after each judgment gate for an explicit go-ahead (FR-014).                                                                         |
| TechStackChoice   | tech-stack choice, stack choice artifact | Recorded stack selection with `source` (`inferred`/`developer`/`default`), ranked `candidates`, `confidence`, `askedAt` (data-model §5; FR-004). |
| stack inference   | repo-signal ranking                      | Deterministic ranking of candidates from `package.json`, lockfiles, `tsconfig.json`, framework markers (T022/T051).                              |
| GuardVerdict      | guard verdict                            | `{ allow; reason?; blockingRunId? }` emitted by the guard stage (data-model §1, contracts/run-guard.schema.md).                                  |

## Constitution & dispatch

| Canonical term    | Synonyms / aliases seen                | Definition                                                                                                                       |
| ----------------- | -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| vanilla skill     | unmodified spec-kit skill              | A `.pi/prompts/speckit.*.md` file carrying no pipeline-specific content (constitution Principle VII).                            |
| dispatch addendum | pipeline addendum, additive obligation | Pipeline-specific instructions appended at dispatch time, extending (never rewriting) a skill's contract (Principle VII; T050).  |
| resolvable path   | repo-relative skill path               | The `.pi/prompts/speckit.<name>.md` form every dispatch prompt must name skills by (Principle VII; `skillPath()` in prompts.ts). |
