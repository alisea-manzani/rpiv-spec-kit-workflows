# `/wf spec-build` — Usage & Reuse Decisions

The spec-build workflow is a registered rpiv workflow that drives the
spec-kit lifecycle (specify → plan → tasks → implement → converge) as one
unattended command, with quality gates, bounded fix loops, and onboarding
checkpoints.

## Trigger usage

```text
/wf spec-build <feature description...> [--confirm] [--name <slug>]
```

- `<feature description...>` — the feature brief. The guard derives a
  deterministic slug from the **first 6 words** (lowercased, hyphenated,
  ≤ 63 chars) and allocates `specs/<NNN>-<slug>` plus the matching feature
  branch. Descriptions shorter than the slug contract halt with an actionable
  message.
- `--confirm` — confirmation mode: each judgment gate pauses at a checkpoint
  (`clarity-confirm` / `plan-confirm` / `all-confirm`) for an explicit
  go-ahead, and the stack checkpoint always asks. Decline halts with a
  structured report naming the gate. Omitted ⇒ unattended mode.
- `--name <slug>` — human-readable run name (resume reference).

Resume an interrupted run with `/wf @<run-id>` (or `/wf @<name>`); completed
stages replay from the run's JSONL journal, never re-execute.

Per-feature guard: a second run for a feature directory owned by an **active**
run is refused with the blocking run's id; different features run in parallel.

## Graph (unattended happy path)

```text
guard → branch → const-check → [constitution →] specify → clarity-gate
  → stack → [stack-ask →] plan → plan-gate → tasks → all-gate
  → implement → converge → commit
```

Fix loops (each budget-bound at 3 rounds, counted on the fix arm's OWN
outcome channel): `clarify → clarity-gate`, `plan-fix → plan-gate`,
`all-fix → all-gate`, `converge → implement`.

## Reuse decisions (constitution Principle VI; research R1–R8)

| Concern       | Decision                                                               | Rationale                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| ------------- | ---------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Gate judging  | **grade-style verdict protocol, not the rpiv `grade` skill**           | The rpiv `grade` skill ships multi-unit panels with its own budget/verdict plumbing; spec-build needs ONE verdict per gate on a deterministic file path (`.rpiv/artifacts/verdicts/<runId>/<gate>__<attempt>.json`) consumed by route functions. The GateVerdict contract (biconditional findings⇔pass invariant) is stricter than the grade skill's output, and routes must never branch on prose. The grade _pattern_ (independent reviewer session writes a structured verdict) is reused; the skill itself is not. |
| Fix arms      | **amend-style repair stages, not the rpiv `amend` skill**              | Repair authority is scoped per arm (clarify = spec only; plan-fix = plan only; all-fix = spec+plan+tasks). The `amend` skill's generic amend loop carries no per-arm authority scoping; the three prompt builders (`clarifyPrompt`, `fixPrompt`) encode the scoping directly. Re-entry budget is the runner's per-destination backward-jump cap, not an application-layer counter.                                                                                                                                     |
| Final commit  | **rpiv `commit` skill, reused as-is**                                  | The terminal `commit` stage dispatches `/skill:commit` — squash-merging the run's checkpoint commits onto the feature branch. This is exactly the skill's purpose; no reimplementation.                                                                                                                                                                                                                                                                                                                                |
| Stage prompts | **spec-kit stage prompts verbatim as dispatch payloads**               | `speckit.specify/plan/tasks/implement/converge/clarify/constitution` prompts are the spec-kit contract; the workflow dispatches them with structured arguments (`--feature-directory`, `--spec`, `--stack-choice`) instead of restating them. Pinned integration: `>=1.4.8` (contract test T049).                                                                                                                                                                                                                      |
| Convergence   | **deterministic tasks-diff verdict, script-owned `pass`**              | `speckit.converge` runs, then the collector diffs `tasks.md` before/after and merges any `specContradictions` report; the LLM never judges convergence (the script computes `pass` strictly).                                                                                                                                                                                                                                                                                                                          |
| Workflow host | **embedded `runWorkflow` with a host port**                            | research R9: the embedding API makes in-process integration tests feasible without a live pi session; the mock host materialises stage artifacts deterministically.                                                                                                                                                                                                                                                                                                                                                    |
| Registration  | **project config layer (`.rpiv/workflows/config.ts`, default-export)** | research R1; the workflow appears under the standard `/wf` trigger with zero registry code.                                                                                                                                                                                                                                                                                                                                                                                                                            |

## Contracts

Authoritative shapes live in `specs/001-spec-build-workflow/contracts/`:
`gate-verdict.schema.md`, `run-guard.schema.md`, `tech-stack-choice.schema.md`,
`stage-contracts.md`, `workflow-input.md`. The `validateWorkflow()` zero-errors
check runs as a unit test (T013/T049), so contract drift fails CI.
