# Phase 1 Data Model: Automated Spec-Kit Build Workflow

**Feature**: `001-spec-build-workflow` | **Date**: 2026-12-06 | **Input**: [spec.md](./spec.md)

All entities map to the spec's Key Entities section. Persistence is
file-based; schemas live in `src/schemas/` as TypeBox definitions
(Standard Schema v1) and are mirrored as contract documents in
[contracts/](./contracts/).

---

## 1. Workflow Run

One invocation of the `/wf spec-build` entry point. Schema names: `RunRecord`
and `GuardVerdict` (contracts/run-guard.schema.md; implemented in
`src/schemas/run-guard.ts`).

| Field              | Type                                         | Notes                                                                                                                                                                                                                                                                                                                            |
| ------------------ | -------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `runId`            | string                                       | Runner-assigned, `YYYY-MM-DD_HH-MM-SS-<4hex>`; the run's identity                                                                                                                                                                                                                                                                |
| `workflow`         | string                                       | Always `"spec-build"`; recorded in the JSONL header — **runner-owned**: the runner writes it, the workflow never mints or validates it (no implementing-task citation required)                                                                                                                                                  |
| `featureDirectory` | string                                       | e.g. `specs/001-example`; the per-feature guard key                                                                                                                                                                                                                                                                              |
| `featureSlug`      | string                                       | Bare kebab slug from the description's first meaningful words, or from an explicit `slug=`/`--slug` override token (contracts/workflow-input.md); the spec directory is `specs/<NNN>-<featureSlug>` and the commit branch is `<NNN>-<featureSlug>`, where `NNN` is the next free three-digit sequence for the slug at guard time |
| `description`      | string                                       | The parsed feature brief (input contract)                                                                                                                                                                                                                                                                                        |
| `mode`             | `"unattended"` \| `"confirm"`                | Trigger-time flag; default `unattended`                                                                                                                                                                                                                                                                                          |
| `status`           | `"active"` \| `"completed"` \| `"halted"`    | Lifecycle state (see transitions below)                                                                                                                                                                                                                                                                                          |
| `stageStates`      | ordered map stage → `pending` \| `completed` | Derived from the JSONL trail on resume — **runner-owned derivation**: the workflow reads it, never mints it (no implementing-task citation required)                                                                                                                                                                             |
| `loopBudgets`      | map destination-stage → jumps used           | Bounded: ≤3 backward jumps, ≤8 laps per destination                                                                                                                                                                                                                                                                              |

**Persistence**: `.rpiv/workflows/runs/<runId>.jsonl` (runner-owned append-only
trail) plus the runner's `names.json` alias index. The workflow does not keep a
second copy of run state; `status` is derived (active = header exists and no
terminal row), which is what the guard stage reads.

**Validation rules**:

- `runId` matches the runner's format; the workflow never mints one.
- `featureDirectory` MUST resolve inside the repository root.
- A run transitions `active → completed` only via the terminal `commit` stage;
  `active → halted` either via a route-to-halt carrying a `setRouteNote` reason
  or via the runner's own backward-jump halt (contracts/stage-contracts.md
  rule 1).
- `halted`/`completed` runs are terminal; resuming them is refused by the
  runner's own state machine.

**State transitions**:

```text
        trigger (/wf spec-build <desc> [--confirm])
                 │
                 ▼
             ┌─────────┐   all stages pass    ┌───────────┐
             │ ACTIVE  │ ───────────────────▶ │ COMPLETED │ (after commit)
             └─────────┘                     └───────────┘
                 │ runner backward-jump cap exhausted, decline at confirm
                 │ checkpoint, unusable input, guard refusal, script throw
                 ▼
             ┌─────────┐
             │ HALTED  │  (structured report names gate + findings)
             └─────────┘
```

## 2. Stage Artifact

The durable product of one stage.

| Field       | Type                                     | Notes                                                                                                                                                                                                             |
| ----------- | ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `stage`     | StageId                                  | One of the 18 stage ids in §6                                                                                                                                                                                     |
| `runId`     | string                                   | Attribution to the owning run                                                                                                                                                                                     |
| `kind`      | `"produces"` \| `"acts"` \| `"terminal"` | Mirrors the rpiv stage kind (`branch` is `acts`; §6) — **runner-owned**: the runner derives it from the graph declaration; no implementing-task citation required (same convention as `RunRecord.workflow` in §1) |
| `payload`   | file handle or inline JSON               | e.g. `specs/001-x/spec.md`, verdict JSON, branch name — **runner-owned** handle shape; consumers access it only via `reads:` labels in contracts/stage-contracts.md, so no implementing-task citation required    |
| `createdAt` | string (ISO)                             | Written by the stage; never used in routing logic                                                                                                                                                                 |

**Relationships**: 1 run → N stage artifacts; every produces-stage Output is
appended to the runner's named channel `state.named[<outcome>]`, which is the
in-memory index used by routing (`reads`/`fanin`). Artifacts of one run are
grouped by the runner under `.rpiv/artifacts/<bucket>/` and the run's
`runs/<runId>/sessions/` directory; attribution is via the JSONL trail.

Failure artifacts (crashed-stage evidence consulted by the crash-resume
reconciliation note, tasks T047/T048) are grouped by the runner under
`.rpiv/artifacts/failures/<runId>/`; the note builder treats the directory as
advisory — fail-soft when absent (contracts/stage-contracts.md rule 5).

**Validation rules**: routing consumes only artifacts whose producing stage
declared an `outputSchema` that validated at write time (Principle III);
artifact handles are opaque to downstream prompts except through the
`reads:` labels documented in `contracts/stage-contracts.md`.

## 3. Gate Verdict

The structured result of one readiness judgment (CLARITY, PLANGATE, ALLGATE,
CONVERGE). Full schema: [contracts/gate-verdict.schema.md](./contracts/gate-verdict.schema.md).

| Field                 | Type                                                         | Notes                                                                                                                                                                                                              |
| --------------------- | ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `gate`                | `"clarity"` \| `"plan"` \| `"all"` \| `"converge"`           | Which gate judged                                                                                                                                                                                                  |
| `pass`                | boolean                                                      | The single routing discriminator                                                                                                                                                                                   |
| `findings`            | Finding[]                                                    | Actionable items; empty iff `pass: true` for `clarity`/`plan`/`converge`; the `all` gate MAY record `pass: true` with sub-threshold findings (contracts/gate-verdict.schema.md invariant 1, All-gate special case) |
| `findings[].severity` | `"critical"` \| `"high"` \| `"medium"` \| `"low"`            | `critical` added by the 2026-12-07 all-gate amendment (T057); analysis-report severities normalize to lowercase                                                                                                    |
| `maxSeverity`         | `"critical"` \| `"high"` \| `"medium"` \| `"low"` (optional) | The all-gate pass threshold applied, recorded for audit (contracts/gate-verdict.schema.md; T056/T057)                                                                                                              |
| `findings[].artifact` | `"spec"` \| `"plan"` \| `"tasks"` \| `"implementation"`      | Closed enum; which artifact is at fault (contracts/gate-verdict.schema.md)                                                                                                                                         |
| `findings[].detail`   | string                                                       | What must change (minLength 1 per contracts/gate-verdict.schema.md)                                                                                                                                                |
| `attempt`             | integer ≥ 1                                                  | Re-judgment number for this gate within the run                                                                                                                                                                    |
| `rationale`           | string                                                       | Short machine-auditable summary (SC-002); minLength 1 per contracts/gate-verdict.schema.md                                                                                                                         |

**Validation rules**: JSON at `.rpiv/artifacts/verdicts/<runId>/<gate>__<attempt>.json`
(per-run subdirectory, satisfying §7 invariant 1 — collision-free across runs),
TypeBox-validated on collection; invalid payloads trigger the stage's
`onInvalid` retry (bounded), then halt. Routes read **only** validated
`pass`/`findings` data — never prose (FR-011).

**State transitions**: `judging → pass | fail`; a `fail` verdict routes to the
gate's fix stage, and the runner halts the run once that stage's backward-jump
budget is spent (the findings stay in this verdict file).

## 4. Constitution

The project governance document (spec-kit semantics, unchanged by this
feature).

| Field         | Type    | Notes                                                                                                                                                                                                                                                                                                                                                                                             |
| ------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `path`        | string  | `.specify/memory/constitution.md`                                                                                                                                                                                                                                                                                                                                                                 |
| `exists`      | boolean | Checked by the `guard`/`const-check` stage before `specify`                                                                                                                                                                                                                                                                                                                                       |
| `usable`      | boolean | Non-empty and readable; exists-but-unusable halts before specification (added by T039)                                                                                                                                                                                                                                                                                                            |
| `initialized` | boolean | False when the file is missing, empty/unreadable, or matches the spec-kit constitution template (normalized template equality, the `.specify/memory/.constitution-template.json` sha256 marker, or template placeholder tokens); a template-matching copy routes to the `constitution` stage like a missing constitution (additive; bug constitution-checks-…, spec.md Clarifications 2026-12-08) |

**Validation rules**: existence is a filesystem check; when absent — or when
the file is an un-initialized template copy (`initialized: false` with
`usable: true`) — the `constitution` stage must run **before** any
specification artifact is written (SC-006, artifact-ordering guarantee); a
constitution-stage failure halts the run before specification with a
structured reason (Edge Cases). Exists-but-`usable: false` (empty,
whitespace-only, or unreadable) halts before any specification artifact —
distinct from missing (spec.md Edge Cases). Template detection degrades
gracefully: an absent/unreadable template file falls back to the placeholder
and sha256 signals, and an unresolvable check preserves the previous
existence/usability behavior. The workflow never edits an existing (real)
constitution; a template copy carries no ratified content to protect.

## 5. Tech-Stack Choice

Recorded at the pre-planning checkpoint; consumed by planning. Full schema:
[contracts/tech-stack-choice.schema.md](./contracts/tech-stack-choice.schema.md).

| Field        | Type                                         | Notes                                                                                                                                                                            |
| ------------ | -------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `stack`      | string                                       | e.g. `"typescript/node-22/vitest"`; the settled selection (minLength 1 per contracts/tech-stack-choice.schema.md)                                                                |
| `source`     | `"inferred"` \| `"developer"` \| `"default"` | How it was settled (FR-004)                                                                                                                                                      |
| `candidates` | `{ stack, evidence }[]`                      | Ranked suggestions; ≥1 entry always; `evidence` names the repo signal(s) behind each ranking entry — validated as part of the `TechStackChoice.candidates` citation in T009/T040 |
| `confidence` | `"high"` \| `"low"`                          | `high` ⇒ unattended inference may proceed without asking; decisive-signal criterion: contracts/tech-stack-choice.schema.md invariant 6                                           |
| `askedAt`    | string \| null                               | Set only when the developer was actually asked                                                                                                                                   |

**Validation rules**: the artifact MUST exist and validate before the `plan`
stage may run ("never plan against an unrecorded, unannounced stack");
`source: "inferred"` requires `confidence: "high"`; every value is visible in
the run's artifacts (FR-004).

**State transitions**: `unset → inferred | asked → recorded (terminal)`.

## 6. Stage Catalog (graph nodes)

| #   | Stage id       | Kind                     | Dispatch                                                 | Channel / output                  |
| --- | -------------- | ------------------------ | -------------------------------------------------------- | --------------------------------- |
| 1   | `guard`        | produces (script)        | feature-run guard + input parse                          | `GuardVerdict` (start/halt)       |
| 2   | `const-check`  | produces (script)        | constitution existence + usability + template-init check | `{ exists; usable; initialized }` |
| 3   | `constitution` | produces                 | `speckit.constitution` prompt                            | constitution artifact             |
| 4   | `specify`      | produces                 | `speckit.specify` prompt                                 | `specs/<slug>/spec.md`            |
| 5   | `clarity-gate` | produces                 | spec-readiness review (grade-style)                      | `clarity-verdicts` channel        |
| 6   | `clarify`      | produces                 | `speckit.clarify` prompt                                 | updated spec + answers            |
| 7   | `stack`        | produces (script)        | stack inference                                          | `TechStackChoice`                 |
| 8   | `stack-ask`    | produces                 | developer question (parked)                              | `TechStackChoice` (developer)     |
| 9   | `plan`         | produces                 | `speckit.plan` prompt (+ stack choice)                   | `plan.md`                         |
| 10  | `plan-gate`    | produces                 | plan-readiness review                                    | `plan-verdicts` channel           |
| 11  | `plan-fix`     | produces                 | `amend`-style plan repair from findings                  | revised `plan.md`                 |
| 12  | `tasks`        | produces                 | `speckit.tasks` prompt                                   | `tasks.md`                        |
| 13  | `all-gate`     | produces                 | cross-artifact readiness review                          | `all-verdicts` channel            |
| 14  | `all-fix`      | produces                 | repair of spec/plan/tasks per findings                   | revised artifact(s)               |
| 15  | `implement`    | produces                 | `speckit.implement` prompt                               | code + task progress              |
| 16  | `converge`     | produces (script+prompt) | `speckit.converge` prompt, then tasks-diff               | `converge-verdicts` channel       |
| 17  | `branch`       | acts (script)            | derive/checkout feature branch                           | branch record                     |
| 18  | `commit`       | terminal                 | rpiv `commit` skill                                      | commit + final report             |

(Stage numbering is documentation order; the graph edges in
`contracts/stage-contracts.md` are authoritative. In confirmation mode the
graph additionally instantiates three mode-conditional checkpoint stages —
`clarity-confirm`, `plan-confirm`, `all-confirm` — after the three judgment
gates; they are not part of the 18-stage unattended catalog and never exist
in unattended runs.)

**Loop topology (backward edges, each budget-bound)**:
`clarify → clarity-gate` · `plan-fix → plan-gate` · `all-fix → all-gate` ·
`converge → implement` (not-converged arm) · `converge → all-fix`
(converged-with-contradictions arm — counted on the runner's all-fix
destination ledger per contracts/stage-contracts.md rule 1) — per FR-007 and
research R4.

## 7. Cross-Entity Invariants

1. Every Gate Verdict belongs to exactly one run and one gate; verdict files
   are named to be collision-free per run channel.
2. The `branch` stage's branch name is derived **only** from the
   guard-allocated `<NNN>-<featureSlug>` pair (run entity), never from free
   text (determinism, FR-009).
3. Artifact ordering invariant (SC-006): if `const-check.exists = false`, the
   constitution artifact's trail row precedes every specification artifact row
   of the same run.
4. The run's `mode` is immutable after `guard`; confirmation checkpoints read
   it from folded state (`readsData: false` routes).
5. A halted run's verdict files remain on disk at their per-run paths, so
   SC-002's "not discoverable only in prose" holds structurally; the runner's
   budget-exhausted halt record names the destination stage but does not restate
   the findings.
