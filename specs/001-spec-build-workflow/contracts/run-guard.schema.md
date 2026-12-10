# Contract: Active-Run Guard Record (FR-015)

**Covers**: FR-015 (per-feature active-run refusal), FR-010 (resume),
research R7. **Type**: TypeBox schema, `src/schemas/run-guard.ts`. Read-only
view over the runner's JSONL trails in `.rpiv/workflows/runs/`.

```typescript
import { Type } from "typebox";

export const RunRecord = Type.Object({
	runId: Type.String({ pattern: "^\\d{4}-\\d{2}-\\d{2}_\\d{2}-\\d{2}-\\d{2}-[0-9a-f]{4}$" }),
	workflow: Type.String(), // must equal "spec-build"
	featureDirectory: Type.String(), // guard key, e.g. "specs/001-x"
	featureSlug: Type.String(),
	mode: Type.Union([Type.Literal("unattended"), Type.Literal("confirm")]),
	status: Type.Union([
		Type.Literal("active"), // header exists, no terminal row
		Type.Literal("completed"), // terminal commit row landed
		Type.Literal("halted"), // halt route landed with structured report
	]),
});

export const GuardVerdict = Type.Object({
	allow: Type.Boolean(),
	reason: Type.Optional(Type.String()), // actionable halt message when denied
	blockingRunId: Type.Optional(Type.String()), // the active run's identity
});
export type GuardVerdict = Static<typeof GuardVerdict>;
```

## Guard rules (deterministic script)

1. Scan all run trails whose header `workflow === "spec-build"`; group by
   `featureDirectory` (recorded in the header by the guard stage of that run).
2. **Deny** iff a record for the _same_ `featureDirectory` has
   `status === "active"`; the halt report names that `runId` (FR-015).
3. Runs for **different** feature directories never block each other.
4. `completed`/`halted` runs never block; resuming a prior run
   (`/wf @<run-id>`) bypasses the guard by definition — the resumed run _is_
   the active record and re-entry lands on its pending step.
5. A denied run writes no artifacts and performs no side effects (guard is the
   first stage; constitution IV "fail loudly", Principle III purity).
6. Status derivation reads only JSONL rows (header / terminal markers); it
   never consults wall-clock time (determinism contract).
