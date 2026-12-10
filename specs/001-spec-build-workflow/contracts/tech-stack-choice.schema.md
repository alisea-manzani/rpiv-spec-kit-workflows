# Contract: Tech-Stack Choice

**Covers**: FR-004, Edge Cases (unanswered stack question), research R5.
**Type**: TypeBox schema, `src/schemas/tech-stack.ts`. JSON artifact at
`specs/<slug>/tech-stack.json`, written before the `plan` stage may run.

```typescript
import { Type } from "typebox";

export const StackCandidate = Type.Object({
	stack: Type.String({ minLength: 1 }), // e.g. "typescript/node-22/vitest"
	evidence: Type.String({ minLength: 1 }), // repo signal justifying the ranking
});

export const TechStackChoice = Type.Object({
	stack: Type.String({ minLength: 1 }),
	source: Type.Union([
		Type.Literal("inferred"), // unattended inference from repo signals
		Type.Literal("developer"), // answered via parked question
		Type.Literal("default"), // workflow-declared fallback: only when the
		// parked question could not be delivered
		// (delivery error). A non-answer in
		// unattended mode halts; it never yields
		// "default" (stage-contracts stack-ask).
	]),
	candidates: Type.Array(StackCandidate, { minItems: 1 }),
	confidence: Type.Union([Type.Literal("high"), Type.Literal("low")]),
	askedAt: Type.Union([Type.String(), Type.Null()]),
});
export type TechStackChoice = Static<typeof TechStackChoice>;
```

## Invariants

1. **No planning without a recorded choice**: the `plan` stage's prompt
   contract requires the choice artifact; the graph edge into `plan` passes
   only after `stack` (or `stack-ask`) has produced a validating artifact.
2. `source: "inferred"` ⇒ `confidence: "high"`; low-confidence inference
   routes to `stack-ask` (the developer is asked with `candidates` as
   suggestions).
3. `candidates` is always non-empty: inference ranks whatever signals exist
   (`package.json`, lockfiles, `tsconfig.json`, framework markers) and, for a
   truly bare repo, offers the workflow's default suggestion(s) so the
   question is never suggestion-less.
4. `askedAt` is non-null iff the developer was actually asked; the answer is
   recorded with `source: "developer"`.
5. The artifact is a run artifact: visible in the run's artifact set
   (FR-004's "visible in the run's artifacts").
6. **Decisive-signal criterion for `confidence: "high"`**: inference is
   `high` only when at least two independent repo signals corroborate the
   same stack selection (e.g., a project manifest declaring the language or
   toolchain together with a matching toolchain configuration file). Weaker
   or isolated signals (a lockfile alone, a framework marker alone) rank
   candidates but yield `confidence: "low"`, routing to `stack-ask` per
   invariant 2. A bare repo yields ≥ 1 default candidate at `low`
   (invariant 3). The criterion is a pure function of repo file state
   (stage-contracts rule 2); the concrete signal set per ecosystem is an
   implementation detail of the inference script, pinned by its unit tests.
