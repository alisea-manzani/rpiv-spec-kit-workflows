# Bug Assessment: spec-build stage dispatch references skills by name only — agents follow them at random

- **Slug**: dispatch-bypasses-skills
- **Created**: 2026-12-07
- **Source**: pasted text (user report + transcript analysis of run `2026-12-07_10-17-30-d3dc`)
- **Verdict**: valid
- **Severity**: high

## Report (verbatim or summarized)

The spec-build workflow dispatches its stages with prompts that say "Run the spec-kit
stage prompt `speckit.<name>`" (e.g. `src/steps/prompts.ts` `convergePrompt`), but the
dispatched agent has no instruction on where or how to load that skill. The skills do
exist at `.pi/prompts/speckit.*.md` (specify, clarify, constitution, plan, tasks,
implement, converge, analyze, checklist), each with mandatory steps (extension-hook
checks via `.specify/extensions.yml`, `check-prerequisites.sh`, findings tables,
append-only write contracts). In run `2026-12-07_10-17-30-d3dc` the dispatched agents
followed the skills only when they happened to discover them on their own; the
converge stage additionally carries an out-of-skill `report.json`/`specContradictions`
addendum in the dispatch prompt that competes with the skill's append-only contract.

## Symptom

Stage dispatch prompts reference spec-kit skills by bare name without a loadable path,
and the pipeline harness does not inject the skill content — so whether a stage follows
its skill contract is left to the dispatched agent's initiative. Observed in run
`2026-12-07_10-17-30-d3dc`: 5 of 22 dispatched sessions show skill-compliance markers;
the rest improvise. The final converge attempts (which produced the terminal verdict)
did NOT follow the skill, so the run's convergence judgment was made by an agent
working from a conflicting improvised contract. Expected: every dispatched stage agent
loads and follows `.pi/prompts/speckit.<name>.md` deterministically.

## Reproduction

1. Start a spec-build run; the workflow dispatches stage agents with prompts from
   `src/steps/prompts.ts` ("Run the spec-kit stage prompt `speckit.X` ...").
2. Inspect the session transcripts under
   `.rpiv/workflows/runs/<runId>/sessions/*.jsonl` for skill-compliance markers
   (`check-prerequisites.sh` invocation, `Extension Hooks` output, findings table).
3. Run `2026-12-07_10-17-30-d3dc` shows the split: sessions at 10-17 (specify),
   10-20 (plan attempt 1), 12-05 (tasks), 12-09 (implement attempt 1), and 12-50
   (converge attempt 1) contain the markers — the 12-50 agent's thinking reads "There's
   a `.pi/prompts/speckit.converge.md`. Let me read that — it's the actual stage prompt
   contract!" (i.e. it discovered the skill by filesystem exploration, not by
   instruction). Sessions at 11-41 (plan retry), 13-09 (implement re-entry), 13-36,
   16-47, 16-53 (converge attempts 2–4) contain none: the agents improvised (git
   inspection, npm gates, an out-of-skill report.json contract).
4. [NEEDS CLARIFICATION: whether the extra CRASH-RECONCILIATION/CHECKPOINT boilerplate
   present on retry dispatches suppresses skill discovery, or whether it is plain
   nondeterminism — all marker-free sessions except the plan retry are retries.]

## Suspected Code Paths

- `src/steps/prompts.ts:42-230` — every stage prompt (`specifyPrompt`, `clarifyPrompt`,
  `constitutionPrompt`, `planPrompt`, `tasksPrompt`, `implementPrompt`,
  `convergePrompt`, `fixPrompt`, `commitPrompt`) uses the bare-name reference
  "Run the spec-kit stage prompt `speckit.X`" with no path, no load instruction, and no
  mention of `.pi/prompts/`. No function in the file references extensions or hooks.
- `src/steps/prompts.ts:127-136` (`convergePrompt`) — additionally injects a
  `report.json`/`specContradictions` write obligation that is not part of
  `.pi/prompts/speckit.converge.md`, whose Operating Constraints say the ONLY write is
  appending to `tasks.md` ("no git, no branch comparison"). Two conflicting contracts.
- `.pi/prompts/speckit.converge.md` (and siblings) — the mandated contract: extension
  hook checks (`before_converge`/`after_converge`), `check-prerequisites.sh`, intent
  inventory, findings table, append-only writes.
- `src/steps/gates.ts` (`convergeOutcome`, `computeConvergeVerdict`) — the deterministic
  collector consumes `report.json`, an artifact the skill knows nothing about; it only
  agrees with skill-following agents by accident of the addendum.

## Root Cause Hypothesis

The dispatch prompts name skills but never make them loadable: the rpiv-workflow
harness passes the prompt text verbatim as the agent's first user message and does not
inject `.pi/prompts/speckit.*.md` content (confirmed: the first appearance of the skill
path in compliant transcripts is the agent's own `find`/`ls` tool result, and the
compliant converge agent explicitly "discovered" the file). Compliance therefore
depends on each dispatched agent independently deciding to explore the filesystem for
the referenced prompt — observed in a minority of sessions and absent from all retry
dispatches. Confidence: high (22/22 transcripts examined; the mechanism is directly
visible in the thinking text of a compliant and a non-compliant session).

## Proposed Remediation

**Preferred**: make skill loading explicit and mandatory in every stage prompt in
`src/steps/prompts.ts`. Each `*Prompt()` should (1) give the repo-relative path
(`Read `.pi/prompts/speckit.<name>.md` first and follow it as the governing stage
contract`), (2) keep the `$ARGUMENTS`-style invocation line, and (3) restate any
pipeline-specific obligation (converge's `report.json`) explicitly as an ADDENDUM that
extends — and states precedence over — the skill contract, so the agent never has to
reconcile two competing contracts. For converge specifically, prefer folding the
`report.json` write into `.pi/prompts/speckit.converge.md` itself (guarded by an
"if the dispatcher provided a report path" clause) so there is a single source of
truth, and confirm `convergeOutcome`/`computeConvergeVerdict` in `src/steps/gates.ts`
consume exactly what the skill emits.

**Alternatives**:

- Harness-side injection: have the workflow dispatcher inline the skill file content
  into the dispatch message. Deterministic, but requires changes in the
  rpiv-workflow dispatch layer and loses the skill's `$ARGUMENTS`/hook semantics;
  heavier and couples the pipeline to prompt-file layout.
- Status quo + validation gate: keep prompts as-is and add a post-stage transcript
  check for skill markers. Catches violations but cannot repair them and is brittle
  (marker text can drift).

**Files likely to change**:

- `src/steps/prompts.ts` — all `*Prompt()` functions get explicit skill-path loading
  instructions; `convergePrompt` addendum reworded as subordinate addendum (or removed
  if folded into the skill).
- `.pi/prompts/speckit.converge.md` — optionally absorb the report.json contract.
- `src/steps/gates.ts` — verify collector alignment with the skill's actual output
  (likely no change if the skill already emits what it expects).

**Tests to add or update**:

- Unit: every `*Prompt()` output contains a resolvable `.pi/prompts/speckit.<name>.md`
  path, and each referenced file exists on disk (guards future dangling references —
  also covers the plan-stage family of failures).
- Unit: `convergePrompt`'s report.json obligation is phrased as an addendum to the
  skill contract, and matches the shapes `convergeOutcome` consumes.
- Optional integration: dispatch a stage in a fixture repo and assert the session
  transcript contains a skill-compliance marker (prerequisites-script invocation or
  the skill's findings-table header).

## Risks & Considerations

- Longer dispatch prompts (skill text is referenced, not inlined, so token growth is
  modest); agents may still deviate — the marker test is the backstop.
- Folding the report.json contract into the skill reduces spec-kit portability of
  `.pi/prompts/speckit.converge.md` unless guarded by a dispatcher-provided-path clause.
- Changing prompt wording may shift agent behavior in ways existing snapshot-style tests
  could catch; run the full suite after the change.
- This bug interacts with `converge-contradiction-deadlock` (separate concern: the
  deterministic verdict logic blocks on resolved contradictions regardless of skill
  compliance) — the wording fix for "only unresolved contradictions" belongs wherever
  the contradiction contract lands after this fix.

## Open Questions

- [NEEDS CLARIFICATION: do retry dispatches deterministically suppress skill discovery
  (boilerplate crowding), or is compliance simply stochastic? Affects whether the fix
  needs retry-specific handling in addition to the explicit path.]
- [NEEDS CLARIFICATION: should `fixPrompt`/`confirmCheckpointPrompt`/`commitPrompt`
  (amend-style pipeline stages without spec-kit skill equivalents) also get an
  explicit "no skill applies" statement to avoid the agent hunting for one?]
