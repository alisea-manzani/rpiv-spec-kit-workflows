# Contract: Verdict Schemas (FR-008, SC-002)

**Covers**: FR-003, FR-006, FR-008, FR-014 — the machine-readable routing
decisions. All three verdicts are TypeBox schemas (Standard Schema v1) in
`src/schemas/bug-verdict.ts`, published as script-stage `outputSchema`s,
validated at runtime, and written as JSON under
`.rpiv/artifacts/verdicts/<run-id>/`. Routing is a pure function of these
values; no edge reads prose (research R3).

## Shared shapes

```typescript
const VerdictFinding = Type.Object({
	message: Type.String(), // actionable statement of the finding
	severity: Type.Union([Type.Literal("high"), Type.Literal("medium"), Type.Literal("low")]),
	source: Type.String(), // report field or path the finding came from
});

const VerdictBase = {
	bugSlug: Type.String(), // the run's bug slug
	findings: Type.Array(VerdictFinding), // outstanding findings; empty when none
};
```

Findings ride with the verdict so halt reports and confirm checkpoints can
name outstanding findings without reading prose reports (SC-002/SC-003), and
so a `failed` verification carries its evidence into the re-assessment
(FR-006).

## TriageVerdict (`triage` stage output)

Parsed deterministically from `.specify/bugs/<slug>/assessment.md`:

| Source condition                                  | `outcome`       | Findings                                                                          |
| ------------------------------------------------- | --------------- | --------------------------------------------------------------------------------- |
| `assessment.md` absent after the assess stage     | `"unsupported"` | Reason the assessment is unsupported (stage exit note)                            |
| `- **Verdict**: invalid`                          | `"not-a-bug"`   | The assessment's stated why                                                       |
| `- **Verdict**: valid`                            | `"bug"`         | Severity + open `[NEEDS CLARIFICATION]` items                                     |
| `- **Verdict**: likely valid, needs reproduction` | `"bug"`         | Severity + unresolved clarification items (evidence gaps the fix/test must close) |

```typescript
const TriageVerdictSchema = Type.Object({
	...VerdictBase,
	outcome: Type.Union([Type.Literal("unsupported"), Type.Literal("not-a-bug"), Type.Literal("bug")]),
	severity: Type.Optional(
		Type.Union([Type.Literal("critical"), Type.Literal("high"), Type.Literal("medium"), Type.Literal("low")]),
	),
});
```

Routing (stage-contracts): `unsupported` → FAIL halt; `not-a-bug` → terminal
`report` (zero commits); `bug` → `assess-confirm` (confirm mode) or `fix`.

## FixOutcomeVerdict (`fix-outcome` stage output)

Parsed from `.specify/bugs/<slug>/fix.md`:

| Source condition                                                                                   | `outcome`     |
| -------------------------------------------------------------------------------------------------- | ------------- |
| `- **Status**: applied` and Deviations section records no wrong-assessment finding                 | `"applied"`   |
| `- **Status**: not-applied` or `partial`, or a Deviations entry recording the assessment was wrong | `"re-assess"` |

```typescript
const FixOutcomeVerdictSchema = Type.Object({
	...VerdictBase,
	outcome: Type.Union([Type.Literal("applied"), Type.Literal("re-assess")]),
	changedPaths: Type.Array(Type.String()), // source paths the fix checkpointed (FR-004 attribution)
});
```

Routing: `applied` → `test`; `re-assess` → backward edge to `assess` with the
deviation findings attached (budgeted per R4). A missing/unparsable `fix.md`
is a stage failure, not a silent route (constitution IV — fail loudly).

## VerificationVerdict (`verify-verdict` stage output)

Parsed from `.specify/bugs/<slug>/test.md`:

| Source condition         | `outcome`    |
| ------------------------ | ------------ |
| `- **Result**: verified` | `"verified"` |
| `- **Result**: partial`  | `"partial"`  |
| `- **Result**: failed`   | `"failed"`   |

```typescript
const VerificationVerdictSchema = Type.Object({
	...VerdictBase,
	outcome: Type.Union([Type.Literal("verified"), Type.Literal("partial"), Type.Literal("failed")]),
	reproductionExercised: Type.Boolean(), // false ⇒ "verified" is over-claim: downgraded to partial with a finding (FR-005)
	checks: Type.Array(
		Type.Object({
			name: Type.String(),
			result: Type.Union([
				Type.Literal("pass"),
				Type.Literal("fail"),
				Type.Literal("skipped"),
				Type.Literal("not-run"),
			]),
		}),
	),
});
```

**Downgrade rule (FR-005)**: the parser records whether the original
reproduction was exercised (the report's Checks Performed table); a `verified`
verdict whose reproduction row is missing/`not-run`/`skipped` is downgraded to
`partial` with a high-severity finding naming the unexercised reproduction —
a passing suite alone never reaches the commit stage.

Routing: `verified` → `verify-confirm` (confirm mode) or terminal `commit`;
`partial` → backward edge to `fix` (close the gaps); `failed` → backward edge
to `assess` (revisit the diagnosis with the verdict's findings as evidence).
Every backward edge is bounded by the runner's per-destination backward-jump
cap; the workflow detects no budget of its own, and exhaustion halts at the
runner's halt record naming the destination stage, with the findings in the
latest verdict artifact (FR-006, SC-003).

## GuardVerdict (reuse, additive extension)

The `guard` stage reuses the sibling `GuardVerdictSchema`
(`src/schemas/run-guard.ts`) with an additive `bugSlug?: string` field
(MINOR per constitution V — existing `spec-build` consumers are unaffected).
The run-record scan key for the per-bug guard is
`(workflow === "spec-bug", bugSlug)` (FR-012).

## Versioning

All three verdict schemas ship as exported types with a declared schema
version constant; any field change is a MAJOR contract change per the
constitution's versioning policy (plan.md, Principle V row).
