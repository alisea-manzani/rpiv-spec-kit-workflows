# Quickstart: Validating the Automated Spec-Kit Build Workflow

**Feature**: `001-spec-build-workflow` | **Date**: 2026-12-06

Runnable validation scenarios proving the feature works end-to-end. Each
scenario links to the contracts and data model instead of duplicating them.
Implementation details belong in `tasks.md` / the implement phase.

## Prerequisites

- Node.js 22 LTS, pnpm/npm available.
- A pi coding-agent session (interactive) with the `rpiv-pi` sibling installed
  (provides `/wf` and the bundled rpiv skills) — see
  [contracts/stage-contracts.md](./contracts/stage-contracts.md) for the
  stages each scenario exercises.
- The spec-kit pi integration initialized in the target project
  (`.pi/prompts/speckit.*.md` present; `.specify/` scaffolded).
- Repo dependencies installed: `npm install`.

## Setup

```bash
npm install
npm run typecheck   # tsc --noEmit (strict)
npm run lint        # eslint + prettier check
npm test            # vitest: unit + contract + integration (see below)
```

The workflow registers automatically: `.rpiv/workflows/config.ts`
default-exports it, so `/wf` lists `spec-build` (project-config layer).

## Scenario 0 — Contract & unit tests (fast gate)

```bash
npm test
```

**Expected**: `validateWorkflow()` reports zero errors for `spec-build`;
every route/script unit suite passes; the integration test composes the graph
with a fixed input against a deterministic host and asserts stage order,
artifact production, and halt-report content (constitution Principle II).

**Contracts**: [gate-verdict.schema.md](./contracts/gate-verdict.schema.md),
[run-guard.schema.md](./contracts/run-guard.schema.md),
[tech-stack-choice.schema.md](./contracts/tech-stack-choice.schema.md).

## Scenario 1 — Full unattended lifecycle (SC-001, US1)

In a scratch repo with a ratified constitution:

```text
/wf spec-build add a CSV export endpoint to the reports service
```

**Expected**: no interactive exchanges; run proceeds
guard → branch (feature branch created at run start) → const-check → specify →
clarity-gate → stack (inferred, recorded) → plan → plan-gate → tasks →
all-gate → implement → converge → commit; final commit lands on branch
`001-<slug>` (checkpoints squashed), **not** the trigger-time branch;
`specs/<slug>/` contains spec, plan, tasks, and `tech-stack.json`
(source: `inferred`); every stage's artifact is attributable to the run id
([data-model.md](./data-model.md) §2, §6).

## Scenario 2 — Constitution bootstrap ordering (SC-006, US3)

In a scratch repo **without** `.specify/memory/constitution.md`:

```text
/wf spec-build add a health-check endpoint
```

**Expected**: the constitution artifact's trail row precedes every
specification artifact row in `.rpiv/workflows/runs/<run-id>.jsonl`
([data-model.md](./data-model.md) §7 invariant 3). If constitution creation
fails, the run halts before specification with a structured reason.

## Scenario 3 — Gate failure, fix loop, and budget halt (SC-002/SC-003, US2)

Feed a deliberately contradictory brief (e.g. "real-time sync, but data may be
hours stale, no conflicts allowed"):

```text
/wf spec-build <contradictory brief>
```

**Expected**: a gate emits a failing `GateVerdict` JSON under
`.rpiv/artifacts/verdicts/` naming the gate and findings; the run enters the
fix loop and re-judges; if the runner's backward-jump budget (3 per destination
stage) is exhausted, the run halts at the runner's halt record naming the
destination stage — it neither loops again nor advances. The findings stay in
the failing verdict file.

## Scenario 4 — Tech-stack question paths (FR-004, US3)

a. **Bare repo (no manifests), unattended**: run Scenario 1's command in an
empty repo → `stack` yields low confidence → `stack-ask` parks one question
with ranked candidate suggestions → answering records
`source: "developer"` before planning starts.
b. **Confirmation mode**: same command with `--confirm` → the stack checkpoint
asks regardless, and each gate summary pauses for a go-ahead; declining
halts with a structured report (FR-014).

## Scenario 5 — Resume after interruption (SC-004, FR-010)

Start a run, interrupt the session mid-run, then:

```text
/wf                       # find the run id
/wf @<run-id>             # or: /wf @<name-slug>
```

**Expected**: the run re-enters at the pending step; stages that had completed
replay from their journaled output — no re-execution
([contracts/stage-contracts.md](./contracts/stage-contracts.md) rule 5).

## Scenario 6 — Per-feature active-run guard (FR-015)

With a run active for `specs/001-x`, trigger:

```text
/wf spec-build <brief for specs/001-x again>   # refused, names active run id
/wf spec-build <brief for a different feature> # proceeds in parallel
```

**Expected**: same-feature refusal carries the blocking run's identity;
different-feature runs are unaffected
([run-guard.schema.md](./contracts/run-guard.schema.md)).

## Scenario 7 — Unusable input rejection (Edge Cases)

```text
/wf spec-build
/wf spec-build x
```

**Expected**: immediate halt with an actionable message
([workflow-input.md](./contracts/workflow-input.md) rejection rules); no
artifacts written.

## Acceptance mapping

| Scenario | Spec references                            |
| -------- | ------------------------------------------ |
| 0        | Constitution II, III; FR-011/FR-013        |
| 1        | FR-001, FR-009; SC-001; US1                |
| 2        | FR-002; SC-006; US3                        |
| 3        | FR-005–FR-008, FR-011; SC-002, SC-003; US2 |
| 4        | FR-004, FR-014; US3                        |
| 5        | FR-010; SC-004                             |
| 6        | FR-015                                     |
| 7        | Edge Cases; workflow-input contract        |
