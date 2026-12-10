# Contract: Gate Verdict (machine-readable readiness judgment)

**Covers**: FR-005, FR-006, FR-008, FR-011, FR-012, SC-002, SC-003.
**Type**: TypeBox schema (Standard Schema v1), exported from
`src/schemas/verdict.ts`; runtime-validated by the verdict collector before
any route reads it. JSON files at
`.rpiv/artifacts/verdicts/<runId>/<gate>__<attempt>.json`.

```typescript
import { Type } from "typebox";

export const Finding = Type.Object({
	severity: Type.Union([Type.Literal("critical"), Type.Literal("high"), Type.Literal("medium"), Type.Literal("low")]),
	artifact: Type.Union([
		Type.Literal("spec"),
		Type.Literal("plan"),
		Type.Literal("tasks"),
		Type.Literal("implementation"),
	]),
	detail: Type.String({ minLength: 1 }), // actionable: what must change
});

export const GateVerdict = Type.Object({
	gate: Type.Union([
		Type.Literal("clarity"), // specification ready for planning?
		Type.Literal("plan"), // plan ready?
		Type.Literal("all"), // spec+plan+tasks cross-artifact alignment?
		Type.Literal("converge"), // implementation satisfies spec?
	]),
	pass: Type.Boolean(), // the only routing discriminator
	rationale: Type.String({ minLength: 1 }), // machine-auditable summary
	findings: Type.Array(Finding), // empty iff pass === true (except the `all` gate — see invariant 1)
	maxSeverity: Type.Optional(
		Type.Union([Type.Literal("critical"), Type.Literal("high"), Type.Literal("medium"), Type.Literal("low")]),
	), // the pass threshold applied; recorded on the `all` gate for audit
	attempt: Type.Integer({ minimum: 1 }), // re-judgment # for this gate
});
export type GateVerdict = Static<typeof GateVerdict>;
```

## Invariants

1. `pass === false` ⇒ `findings.length ≥ 1` (enforced by schema refinement; a
   failing verdict with zero findings is invalid and triggers `onInvalid`
   retry). For the `clarity`, `plan`, and `converge` gates the stricter
   `findings.length === 0` ⇔ `pass === true` still holds; the `all` gate MAY
   record `pass: true` with sub-threshold findings present (see All-gate
   special case).
2. Routing consumes **only** `pass` (and `findings` for fix-stage input and
   halt reports). No route may branch on `rationale` prose (FR-011).
3. Every verdict file is attributable to one run (written into the run's
   verdict directory `.rpiv/artifacts/verdicts/<runId>/`) and one gate; `<attempt>` monotonically increases per
   gate within a run.
4. A verdict that fails schema validation is retried per the stage's
   `onInvalid`/`maxRetries` policy and then halts — it is never silently
   coerced (Principle III; constitution IV "fail loudly").
5. A budget-exhausted run halts at the runner's backward-jump halt record,
   which names the destination stage that could not be re-entered. The
   outstanding findings are not restated inline; they stay in the failing
   gate's verdict file (invariant 3's path), which is the audit surface for
   them (FR-007, SC-003; contracts/stage-contracts.md rule 1).

## All-gate special case

The `all` gate's findings are derived from the `speckit.analyze`
cross-artifact analysis report (spec.md clarification 2026-12-07; FR-006):
the report's CRITICAL/HIGH/MEDIUM/LOW severities are normalized to lowercase
and mapped onto `Finding` (`critical` joins the severity union for this
purpose). A deterministic fold — not an LLM judgment — computes
`pass = (no finding's severity ranks above the configured max-severity
threshold)` over the ordering `low < medium < high < critical`; the threshold
comes from the workflow input and defaults to `"medium"` (`high`/`critical`
findings fail the gate; `medium`/`low` findings alone pass). The applied
threshold is recorded in the verdict's `maxSeverity` field for audit; routing
still consumes only `pass` (invariant 2). An analysis report that cannot be
parsed into findings follows the standard invalid-verdict path: bounded retry,
then halt — never a silent pass.

## Convergence special case

The `converge` gate's `pass` is computed **deterministically** by a script:
`pass = (speckit.converge appended zero outstanding tasks to tasks.md) AND
(the convergence report records zero OPEN spec contradictions)` — the resolved
clarification's native spec-kit semantics, extended so an OPEN contradiction
is a blocking condition rather than a passive finding. The script still emits
a full `GateVerdict` (with appended tasks and open spec contradictions as
findings) so the halt-report and audit contracts are uniform across all four
gates.

**Contradiction lifecycle** (bug: `converge-contradiction-deadlock`). The
convergence report's entries are objects:
`{"detail": "...", "status": "open" | "resolved", "resolution": "<resolving
task id or mechanical proof>"}`. The legacy bare-string form is still accepted
and normalized to `status: "open"`; any status other than the literal
`"resolved"` is treated as open (fail-safe). A contradiction RESOLVED within
the run — its resolving task checked in tasks.md, or the fix mechanically
demonstrable in the code — is recorded with `status: "resolved"` and never
blocks convergence, never becomes a finding, and is preserved in the verdict
rationale for audit. Marking an entry resolved PRESERVES the record; deleting
a record is still forbidden (never silently narrow the specification).

When `speckit.converge` reports that the specification itself is contradictory
and the contradiction is still OPEN (spec.md Edge Cases), its findings carry
`artifact: "spec"`, `pass` is
`false`, and the run's route sends it to the **`all-fix`** arm — re-judged
through `all-gate` before `implement` is re-entered (the spec chart's
"Converged with contradictions" edge). A fail caused by **appended tasks**
rather than contradictions keeps the existing behavior: backward edge to
`implement` with the findings as gaps. The route distinguishes the two by the
findings' `artifact` values (invariant 2's fix-stage-input allowance); it
never branches on `rationale` prose. Either way the run surfaces the
contradiction for explicit resolution — it MUST NOT silently narrow the
specification. The contradiction route re-enters the **`all-fix`** stage, so
the runner counts it against `all-fix`'s own backward-jump ledger — the same
ledger as `all-gate`'s fix rounds — and repeated contradiction loops exhaust
that one budget and halt at the runner's halt record (rule 1).
