# Bug Assessment: spec-bug confirm checkpoints emit "route reads output.data without outputSchema" warnings

- **Slug**: rpiv-gives-warnings-about-spec-bug-workflow
- **Created**: 2026-12-08
- **Source**: pasted text
- **Verdict**: valid
- **Severity**: low

## Report (verbatim or summarized)

> Rpiv gives warnings about the spec-bug workflow: Warning: [project config (/workspace/.rpiv/workflows/config.ts)] workflow "spec-bug" — stage "assess-confirm": a route edge reads output.data but the stage has no outputSchema — routing may fire on un-validated data Warning: [project config (/workspace/.rpiv/workflows/config.ts)] workflow "spec-bug" — stage "verify-confirm": a route edge reads output.data but the stage has no outputSchema — routing may fire on un-validated data

No URL supplied; pasted text only. The report was reproduced exactly against the
local checkout (`validateWorkflow(specBugWorkflow)` emits precisely these two
issues, code `route-reads-unvalidated-data`, stages `assess-confirm` and
`verify-confirm`).

## Symptom

Loading `.rpiv/workflows/config.ts` makes the rpiv workflow loader print two
warnings for the `spec-bug` workflow (`assess-confirm`, `verify-confirm`)
claiming the route edges read `output.data` while the stages declare no
`outputSchema`, implying routing may fire on un-validated data. The warning is
spurious in substance: both routes read folded **state** (`state.named[...]`),
not `output.data`, and the decision payload is already validated by the
checkpoint outcome parser. Expected behavior: a clean load with zero warnings,
as the sibling `spec-build` workflow produces.

## Reproduction

1. In `/workspace` (which registers `specBuild` and `specBug` via
   `.rpiv/workflows/config.ts`), run any rpiv command that loads the workflow
   registry (e.g. `/wf` preview or a `spec-bug` run start).
2. Observe the two `Warning: [project config ...] ... route edge reads
output.data but the stage has no outputSchema` lines for `assess-confirm`
   and `verify-confirm`.
3. Deterministic local check (used during this assessment, no source changes):
   load `src/workflows/spec-bug.ts` and call
   `validateWorkflow(specBugWorkflow)` — it returns exactly the two reported
   `warning` issues, code `route-reads-unvalidated-data`.

## Suspected Code Paths

- `src/steps/bug-routes.ts:168` — `bugConfirmRoute()`: builds
  `defineRoute([opts.passTarget, "stop"], ({ state }) => …)` **without** the
  third `{ readsData: false }` argument. `defineRoute` defaults to
  `readsData: true`, which attaches the framework's `READS_DATA` marker. The
  route body only reads folded state via `latestData(state, opts.checkpoint)`
  (`src/steps/bug-routes.ts:34` → `state.named[channel]?.at(-1)?.data`), so the
  marker is factually wrong.
- `src/workflows/spec-bug.ts:299` and `:366` — the `assess-confirm` and
  `verify-confirm` stages are `produces.prompt({ outcome:
checkpointDecisionOutcome(...) })` with **no `outputSchema`**, so the
  validator's edge-local check has nothing to skip on.
- `@juicesharp/rpiv-workflow/validate/contract-compat.ts:50-60` —
  `checkEdgeSchemaCompat`: for each edge whose route carries the `READS_DATA`
  marker, `if (!stage || stage.outputSchema) continue;` — otherwise emits
  `route-reads-unvalidated-data` (warning) on the from-stage. Every other
  spec-bug routed stage (`guard`, `const-check`, `triage`, `fix-outcome`,
  `verify-verdict`) declares an `outputSchema`, so only the two confirm
  stages warn — matching the report exactly.
- `src/steps/gates.ts:615-631` — the sibling `confirmRoute()` used by
  `spec-build` for its equivalent confirm checkpoints reads folded state the
  same way but passes `{ readsData: false }` (comment: "this route reads
  folded state only"). This is why `spec-build`'s confirm stages produce no
  warning.
- `src/steps/artifacts.ts:171` — `checkpointDecisionOutcome()` parser already
  enforces the decision shape (`approved` must be a boolean, else the outcome
  is `fatal`), so the routed data is validated even without a stage
  `outputSchema`.

## Root Cause Hypothesis

Confidence: **high**. When the `spec-bug` workflow (feature 002) was
authored, `bugConfirmRoute` was written with the framework's default
`defineRoute(targets, fn)` — which marks the route as reading `output.data`
(`readsData: true`) — even though the route only consults folded state, and
even though the framework documents `{ readsData: false }` as the exemption
for state-only routes. The confirm stages deliberately carry no `outputSchema`
(the decision JSON is parser-validated instead), mirroring `spec-build`. The
validator therefore correctly applies its rule to the wrongly-marked edge and
warns on both confirm checkpoints. The fix is a marker correction, not a
schema addition: the route's actual data access (folded state, parser-validated)
is already safe, so this is a false-positive warning caused by a missing
`readsData: false`, a convention the same file already follows elsewhere
(`triageRoute`, `src/steps/bug-routes.ts:64-82`, explicitly documents
`readsData: false`).

## Proposed Remediation

**Preferred**: In `src/steps/bug-routes.ts`, pass `{ readsData: false }` as the
third argument to `defineRoute` inside `bugConfirmRoute()` (mirroring
`gates.ts:629` and `bug-routes.ts:82` in the same codebase), and extend the
function's doc comment to note the exemption. This is a one-line behavioral
change plus comment: the warning disappears, routing semantics are untouched
(the route function body reads only `state`), and the project returns to the
zero-warning contract `spec-build` already meets. No schema is added because
the parser in `checkpointDecisionOutcome` already hard-fails a malformed
decision, and adding an `outputSchema` would diverge from the sibling
`spec-build` confirm stages that intentionally omit it.

**Alternatives**:

- Add an `outputSchema` (e.g. `{ approved: boolean }`) to the two confirm
  stages instead. Satisfies the validator too, but duplicates parser
  validation, diverges from `spec-build`'s confirm stages, and adds schema
  plumbing for data the route never reads from `output.data` — more churn for
  the same outcome.
- Also switch `bugGuardRoute`, `bugConstCheckRoute`, and `fixOutcomeRoute`
  (state-only readers with default marker, currently warning-free only because
  their stages carry `outputSchema`) to `readsData: false` for consistency.
  Trade-off: larger diff touching working routes; defensible as a follow-up,
  but not required to close this bug.

**Files likely to change**:

- `src/steps/bug-routes.ts` (the `bugConfirmRoute` `defineRoute` call + comment)
- `tests/unit/spec-bug.contract.test.ts` (assert zero warnings, not just zero errors)
- possibly `tests/unit/bug-routes.test.ts` (route-behavior regression check)

**Tests to add or update**:

- Strengthen `tests/unit/spec-bug.contract.test.ts`: the current
  "validateWorkflow reports zero errors" test filters to `severity ===
"error"` only, which is exactly why this shipped. Assert **zero issues**
  (or at least zero `warning`s) from `validateWorkflow(specBugWorkflow)` so
  this class of drift fails CI.
- Unit test that the `bugConfirmRoute` edge does not carry the `READS_DATA`
  marker (the framework exports `marksReadsData`), or equivalently that
  validateWorkflow is warning-free for both confirm edges.

## Risks & Considerations

- Behavior risk is minimal: `readsData: false` changes only the static
  validator marker; the route function still executes identically. Confirm the
  existing integration tests (`tests/integration/spec-bug.confirm.test.ts`,
  `spec-bug.routing.test.ts`) still pass — they exercise the confirm routing.
- Broadening the contract test to zero-warnings may surface _other_ latent
  warnings at the same time; if any appear beyond these two, triage separately
  rather than weakening the assertion.
- No API breakage, migrations, performance, security, or observability impact.
  The change removes warning noise that currently masks genuine un-validated-
  routing warnings in mixed-workflow loads.

## Open Questions

- [NEEDS CLARIFICATION: none blocking. Optional follow-up decision: whether to
  also convert the other state-only bug routes (`bugGuardRoute`,
  `bugConstCheckRoute`, `fixOutcomeRoute`) to explicit `readsData: false` for
  convention consistency, or keep this fix minimal.]
