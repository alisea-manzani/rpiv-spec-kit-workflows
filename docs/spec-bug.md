# `/wf spec-bug` — Automated Spec-Kit Bug Repair

One trigger drives one bug from report to verified, squashed commit on its own
branch. Contract: `specs/002-spec-bug-workflow/` (spec, plan, research,
contracts/). Workflow: `src/workflows/spec-bug.ts` (registered in
`.rpiv/workflows/config.ts` alongside `spec-build`, which remains the default).

## Usage

```text
/wf spec-bug <bug report...> [--slug <bug-slug>] [--confirm] [--name <alias>]
```

- `<bug report>` — required free text: symptom, reproduction steps, expected
  behavior, or an equivalent evidence source (pasted stack trace, issue URL).
  Piped verbatim to the assess dispatch (minus trigger tokens). Rejected up
  front when empty or under 12 non-space characters.
- `--slug <bug-slug>` — optional; honored anywhere, stripped from the report.
  Normalized (lowercase, kebab, ≤ 63 chars, `^[a-z0-9][a-z0-9-]*$`); an
  invalid token halts naming it. Without it, the slug is derived
  deterministically from the first 6 meaningful words of the report — never
  by LLM extraction.
- `--confirm` — optional leading/trailing token; switches the run to
  confirmation mode (exactly two parked questions — see below). Default is
  fully unattended.
- `--name <alias>` — runner-native run alias; passed through untouched.

A second run for a slug with an **active** run is refused, naming the blocking
run id (`/wf @<run-id>` resumes it); other slugs are unaffected. Terminal runs
(`completed`/`halted`) never block.

## Stage graph at a glance

```text
guard → branch → const-check ─┬─ constitution (only when missing) ─┐
                              ├─ halt (empty/unreadable)           ├─▶ assess → triage
                              └────────────────────────────────────┘        │
        triage: unsupported → FAIL (no source touched)                     │
                not-a-bug  → report (terminal: zero commits)               │
                bug        → [assess-confirm in --confirm mode] ─▶ fix     │
fix → fix-outcome ─ applied → test; re-assess → assess [budgeted]         │
test → verify-verdict ─ verified → [verify-confirm] → commit (squash)     │
                      partial → fix [budgeted]; failed → assess [budgeted]│
```

- The `fix` stage is the **only** source-modifying stage; `test` never
  modifies source and records `not-run`/`skipped` honestly — a `verified`
  verdict without an exercised reproduction is downgraded to `partial`.
- Backward edges are bounded solely by the runner's caps: 3 backward jumps per
  destination (8-lap ceiling), raisable per run with `--max-jumps` / `--max-laps`.
  The workflow counts no arrivals of its own; exhaustion halts at the runner's
  halt record naming the destination stage, and the outstanding findings stay in
  the latest verdict artifact.
- Checkpoints: `fix`/`test` commit durably on `bug/<slug>` upon stage
  completion (`chore(spec-bug): checkpoint <stage> — bug <slug>`; fix also
  stages its changed source paths). The `assess` checkpoint is deferred to the
  `triage` stage-end — it commits `assessment.md` only when the verdict routes
  to `bug`, so not-a-bug and unsupported runs produce no commits (SC-007).
  The lifecycle in `src/steps/bug-checkpoints.ts` is the single checkpoint
  mechanism (no in-prompt CHECKPOINT-CMD directive). The terminal `commit`
  squashes them into ONE structured commit.
- Confirmation mode pauses at exactly `assess-confirm` (diagnosis + proposed
  remediation, before any source change) and `verify-confirm` (patch +
  evidence, before the commit). Decline halts with a structured report.
- Resume is runner-native (`/wf @<run-id>`): completed stages replay from the
  JSONL trail; prompt stages re-entered after a crash carry a
  crash-reconciliation note.

## Reuse decisions (research.md R7/R8)

- **Guard scanning** — reuses the sibling's `scanActiveRuns`
  (`src/steps/guard.ts`), additively extended to project `bugSlug`
  alongside `featureDirectory`; the per-bug guard (`src/steps/bug-guard.ts`)
  keys on `(workflow === "spec-bug", bugSlug)`.
- **Branch checkout** — reuses `checkoutFeatureBranch`
  (`src/steps/branch.ts`) for the new `bug/<slug>` namespace; the trigger-time
  branch never receives run commits.
- **Checkpoint machinery** — reuses `commitCheckpoint`
  (`src/steps/checkpoints.ts`) with an additive message override; the
  spec-bug lifecycle lives in `src/steps/bug-checkpoints.ts` and is wired by
  the project config as the single checkpoint mechanism (the sibling's
  in-prompt `checkpointDirective` is deliberately NOT reused for spec-bug —
  directive + lifecycle double-committed every checkpointed stage).
- **Reconciliation notes** — reuses `buildReconciliationNote`; every prompt
  dispatch re-entered after a crash instructs the agent to reconcile partial
  edits before deciding anew.
- **Confirm gating** — reuses the parked-question pattern
  (`checkpointDecisionOutcome` in `src/steps/artifacts.ts`, generalized from
  the sibling's `confirmOutcome`); decisions land as JSON under
  `.rpiv/artifacts/checkpoints/<run-id>/`.
- **Commit skill** — the terminal stage dispatches the rpiv `commit` skill to
  squash the checkpoints (bug-variant prompt in `src/steps/bug-prompts.ts`).

The spec-kit skill files (`.pi/prompts/speckit.bug.*.md`,
`.pi/prompts/speckit.constitution.md`) stay vanilla; every pipeline obligation
rides the dispatch prompts as an addendum (constitution Principle VII, guarded
by `tests/unit/bug-prompts.test.ts`).
