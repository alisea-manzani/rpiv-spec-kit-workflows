# Contract: Stage Graph & Per-Stage Contracts

**Covers**: FR-001–FR-015; the normative branching topology from
spec.md's Concept Flow chart. This is the authoritative edge list for
`src/workflows/spec-build.ts`; every stage is independently invocable and
testable outside the workflow (FR-013, constitution Principle VI).

## Graph (edges)

```text
guard ──▶ branch ──▶ const-check ──▶ specify ──▶ clarity-gate ──┬─ pass ─────────────▶ stack
   │            │                                     │                      │
   │            ├─ no constitution ─▶ constitution ──▶ specify path above    ├─ high-confidence inference ─▶ plan
   │            ├─ exists but empty/unreadable ─▶ HALT (clear reason)          └─ else ─▶ stack-ask ─▶ plan
   │            └─ exists ──────────▶ specify                             (unattended+low-conf or confirm)
   ├─ halt: unusable input            clarity-gate ─ fail ─▶ clarify ─▶ clarity-gate   [backward]
   └─ halt: active run (FR-015)       (re-entry bounded by the runner's cap — rule 1)

plan ──▶ plan-gate ──┬─ pass ─▶ tasks
                     └─ fail ─▶ plan-fix ─▶ plan-gate            [backward]

tasks ──▶ all-gate ──┬─ pass ─▶ implement
                     └─ fail ─▶ all-fix ─▶ all-gate              [backward]

implement ─▶ converge ──┬─ pass (zero tasks appended, zero spec contradictions) ─▶ commit (terminal)
                        ├─ fail (appended tasks) ─▶ implement (gaps as input)   [backward]
                        └─ fail (converged with contradictions) ─▶ all-fix ─▶ all-gate  [backward]
```

Every `fail` edge routes to its fix arm unconditionally — no edge counts
arrivals or predicts exhaustion. The runner enforces the backward-jump cap on
the destination stage and halts the run when it trips (rule 1); the halt record
names the destination, and the findings stay in the failing gate's verdict
artifact.

Confirmation mode (FR-014) inserts, after **each** of `clarity-gate`,
`plan-gate`, `all-gate`: a checkpoint stage (`clarity-confirm`,
`plan-confirm`, `all-confirm`) that pauses with the verdict summary and
requires a go-ahead; decline ⇒ HALT. In unattended mode those checkpoints route
through (edge fn reads the `mode` flag with `readsData: false`).

**Vocabulary**: the canonical stage IDs are the kebab-case names used in the
graph above and in the GateVerdict `gate` literals. Descriptive synonyms used
in spec.md/plan.md map as: "overall readiness" / "readiness gate" = `all-gate`;
"readiness-fix" = `all-fix`; "convergence check" = `converge`;
"clarification stage" = `clarify`.

## Per-stage contracts

Notation: **dispatch** = how the stage runs (script | prompt→spec-kit command |
skill); **in** = declared inputs (`reads:` labels); **out** = published channel
and validation; **fail** = failure behavior.

| Stage          | Dispatch                                                                                                                                                                                            | In                                                                                                                               | Out                                                                                                                                                                                                                | Fail behavior                                                                                                           |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------- |
| `guard`        | script                                                                                                                                                                                              | raw `/wf` argument                                                                                                               | `guard-verdict` (GuardVerdict schema); parses `description`, `mode`, `featureSlug`, `featureDirectory`                                                                                                             | halt: empty/short description, or active run for same feature dir (names blocking runId)                                |
| `branch`       | acts (script)                                                                                                                                                                                       | `featureSlug`                                                                                                                    | branch record — feature branch derived from the slug, created/checked out from the trigger-time HEAD at run start (idempotent if it exists and matches); all FR-010 checkpoint commits land on it                  | halt on git failure (never commits on the trigger-time branch)                                                          |
| `const-check`  | script                                                                                                                                                                                              | repo fs                                                                                                                          | `const-check` → `{ exists: boolean; usable: boolean }` (usable = non-empty and readable)                                                                                                                           | never fails; result routes — exists-but-unusable halts with a clear reason (Edge Cases)                                 |
| `constitution` | prompt → `speckit.constitution`                                                                                                                                                                     | repo context                                                                                                                     | constitution artifact (`.specify/memory/constitution.md`)                                                                                                                                                          | halt before specify with reason (Edge Cases)                                                                            |
| `specify`      | prompt → `speckit.specify`                                                                                                                                                                          | `description`                                                                                                                    | `specs/<slug>/spec.md` (path handle)                                                                                                                                                                               | halt on invalid/missing spec artifact                                                                                   |
| `clarity-gate` | review prompt (grade-style), `outputSchema: GateVerdict`                                                                                                                                            | spec artifact                                                                                                                    | channel `clarity-verdicts`                                                                                                                                                                                         | invalid verdict ⇒ bounded retry ⇒ halt                                                                                  |
| `clarify`      | prompt → `speckit.clarify`                                                                                                                                                                          | spec + gate findings                                                                                                             | updated spec + clarification answers                                                                                                                                                                               | backward edge re-enters `clarity-gate`                                                                                  |
| `stack`        | script                                                                                                                                                                                              | repo signals                                                                                                                     | `stack-choice` (TechStackChoice schema)                                                                                                                                                                            | low confidence ⇒ routes to `stack-ask`                                                                                  |
| `stack-ask`    | skill (parked `ask_user_question`, candidates as suggestions)                                                                                                                                       | `stack-choice` candidates                                                                                                        | `stack-choice` (source: developer/default)                                                                                                                                                                         | unanswered in unattended mode ⇒ halt (never plan unrecorded)                                                            |
| `plan`         | prompt → `speckit.plan`                                                                                                                                                                             | spec + `stack-choice`                                                                                                            | `specs/<slug>/plan.md`                                                                                                                                                                                             | halt on missing artifact                                                                                                |
| `plan-gate`    | review prompt, `outputSchema: GateVerdict` (gate: `plan`)                                                                                                                                           | plan                                                                                                                             | channel `plan-verdicts`                                                                                                                                                                                            | as clarity-gate                                                                                                         |
| `plan-fix`     | skill (`amend`-style repair)                                                                                                                                                                        | plan + findings                                                                                                                  | revised plan                                                                                                                                                                                                       | backward edge re-enters `plan-gate`                                                                                     |
| `tasks`        | prompt → `speckit.tasks`                                                                                                                                                                            | spec + plan                                                                                                                      | `specs/<slug>/tasks.md`                                                                                                                                                                                            | halt on missing artifact                                                                                                |
| `all-gate`     | prompt → `speckit.analyze` (non-mutating cross-artifact analysis), then deterministic verdict fold (max-severity threshold from input, default `medium`), `outputSchema: GateVerdict` (gate: `all`) | spec + plan + tasks + `max-severity`                                                                                             | channel `all-verdicts` (findings normalized from the analysis report: CRITICAL/HIGH/MEDIUM/LOW → lowercase; `pass` = no finding severity above the threshold — see gate-verdict.schema.md "All-gate special case") | as clarity-gate (unparsable analysis report ⇒ bounded retry ⇒ halt, never a silent pass)                                |
| `all-fix`      | skill (repair; may edit spec/plan/tasks per findings)                                                                                                                                               | verdict findings + artifacts — on the converge contradiction edge, the converge verdict's spec findings + the convergence report | revised artifact(s)                                                                                                                                                                                                | backward edge re-enters `all-gate`; also re-entered by `converge` on spec contradictions                                |
| `implement`    | prompt → `speckit.implement`                                                                                                                                                                        | tasks + (on re-entry) converge gaps                                                                                              | code changes, task progress                                                                                                                                                                                        | re-entered by converge with gaps                                                                                        |
| `converge`     | prompt → `speckit.converge`, then script diff of tasks.md                                                                                                                                           | tasks before/after                                                                                                               | `converge-verdicts` (GateVerdict, gate: `converge`; `pass` = zero tasks appended AND zero spec contradictions)                                                                                                     | fail (appended tasks) ⇒ backward edge to `implement` with gaps; fail (spec contradictions) ⇒ backward edge to `all-fix` |
| `commit`       | terminal → rpiv `commit` skill                                                                                                                                                                      | all run artifacts + branch record                                                                                                | squashes the checkpoint commits into one structured commit on the feature branch + final structured report                                                                                                         | halt loudly on git failure                                                                                              |

## Cross-cutting contract rules

1. **Budgets**: backward edges are bounded solely by the runner's native caps —
   3 backward jumps per destination stage, 8-lap ceiling (FR-007; research R4).
   The application layer MUST NOT add a second budget, mirror a budget
   constant, or count channel arrivals to predict exhaustion: the runner's
   ledgers are the single source of truth, they are per-invocation (a resume
   re-opens them), and they are configurable per run (`--max-jumps`,
   `--max-laps`). Route functions therefore route every gate failure to its
   fix arm unconditionally; exhaustion is enforced and reported by the runner.
   The outstanding findings stay auditable in the failing gate's verdict
   artifact (SC-002/SC-003).
2. **Determinism**: script stages (`guard`, `const-check`, `stack`,
   `converge`-diff, `branch`) are pure functions of folded state + filesystem;
   no clock, no randomness (constitution IV; runner resume contract).
3. **Machine-readable routing**: no edge function reads prose; all branches
   consume schema-validated fields (`pass`, `mode`, `exists`, `allow`) —
   FR-011.
4. **Independence**: every stage's prompt builder, route function, and script
   is an exported, unit-testable function in `src/steps/` with declared
   input/output types (FR-013).
5. **Resume & checkpoints**: stages persist through the runner's JSONL trail;
   each non-gate stage except `guard` and `branch` (which complete before or
   as the branch is created; their state is durable in the JSONL trail and
   verdict files) additionally commits its artifact on the feature branch
   as a durable checkpoint (FR-010). Resume is runner-native —
   `/wf @<run-id>` reuses completed stages (SC-004) and re-opens the runner's
   re-entry budgets, so a run halted on budget exhaustion resumes into fresh
   budget against the repaired tree; the workflow adds no custom artifact-diff
   pass and no arrival counters of its own (rule 1).
   To cover mid-stage crash drift, a prompt dispatch re-entered after a crash
   appends a reconciliation note to its prompt: inspect the working tree for
   the crashed attempt's uncommitted or partial changes and reconcile them
   before deciding anew (FR-010). Detection is trail-based: the dispatch scans
   the run's JSONL trail for `failed`/`aborted` rows (the runner exposes no
   resume signal to workflow code); it fails soft — no note, never a halt —
   when the trail is unreadable or the stage is the run's entry.
