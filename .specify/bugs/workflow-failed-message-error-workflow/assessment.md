# Bug Assessment: Converge budget-exhaustion halt — mis-wired contradiction-repair arm and wrong verdict reference in the halt note

- **Slug**: workflow-failed-message-error-workflow
- **Created**: 2026-12-08
- **Source**: pasted text (no URL supplied — URL Trust Policy not engaged)
- **Verdict**: valid
- **Severity**: high

## Report (verbatim or summarized)

Pasted workflow-failure message from a spec-build run (`2026-12-08_17-09-41-b5f8`, executed against the **target project** `rpiv-workflow-telegram-reactive`, feature directory `specs/001-rpiv-workflow-telegram-reactive`). Error skeleton, verbatim:

> Error: ✗ workflow stopped at "converge" — its routing gate matched no branch (converge FAILED (spec contradictions, fix budget spent) — verdict: specs/001-rpiv-workflow-telegram-reactive/tasks.md; findings: [...]); see the stage's verdict for findings, then fix and resume with /wf @2026-12-08_17-09-41-b5f8

The embedded findings summary (condensed; task bodies abridged here, full text in the dispatch) is 12 findings:

- 7 × `[high/tasks]` "outstanding task appended by converge" — **T031–T037**, real implementation gaps the converge agent found in the target repo (bridge-spawn `claimSpawn` wiring not connected in `src/index.ts`; `FailureRecord` diagnostic context never populated; `targetProfile` config field dead; two callbacks outside containment; resume `continuationOf` never assigned / stale `spawnSignal` reused; dedup fallback `-1` bucket bug; missing `tests/unit/config.test.ts`).
- 5 × `[high/spec]` open spec contradictions recorded by the converge agent in the target repo (FR-013/US2-AC1 cancellability defeated by production wiring; resume transition `continuationOf` never assigned; dead `targetProfile` field vs. data-model invariant I3; FR-006 diagnostics partial; plan-enumerated test layout not met).

The run halted at `converge` with reason "spec contradictions, fix budget spent".

## Symptom

The reported run halted at the converge stage instead of completing: the deterministic converge verdict failed (7 outstanding tasks appended + 5 OPEN spec contradictions), the contradiction arm's shared `all-fix` budget was spent, and the engine rendered the deliberate `stop` route with its "routing gate matched no branch" toast. The halt itself is the designed structured-halt behavior (FR-007/SC-003) — but the failure message exposes **two genuine defects in this package**: (1) the halt note names `tasks.md` as the "verdict" instead of the verdict JSON file, violating contract invariant 5; (2) the contradiction-repair arm (`all-fix` entered from the converge contradiction edge) is dispatched against the stale, passing all-gate verdict instead of the converge verdict/report carrying the `artifact: "spec"` findings — so the repair loop that should have resolved the contradictions was wired to the wrong input and could only succeed if the agent happened to self-discover them.

## Reproduction

The halt is deterministic given the run state; the two defects are provable statically and from the reported message itself (the run's trail lives in the target repo, not this checkout):

1. **Wrong verdict reference (defect D1)** — any converge halt note produced by `convergeRoute` embeds `verdictFileRef(latestVerdict(state, "converge-verdicts"))`, which reads `artifacts[0]` of the channel entry. The `convergeOutcome` collector publishes `tasks.md` as that entry's primary artifact (`src/steps/gates.ts:490-493`), so the note always says `verdict: <featureDir>/tasks.md` instead of `.rpiv/artifacts/verdicts/<runId>/converge__<attempt>.json`. The reported message is direct evidence: it reads `verdict: specs/001-rpiv-workflow-telegram-reactive/tasks.md`.
2. **Mis-wired repair arm (defect D2)** — whenever a converge verdict fails with an `artifact: "spec"` finding and the `all-fix` channel has budget left, `convergeRoute` returns `all-fix` (`src/steps/gates.ts:756-763`). The `all-fix` stage's dispatch prompt always references `verdictPathOf(latestVerdictOf(ctx.state, "all-verdicts"))` (`src/workflows/spec-build.ts:544`) — the latest **all-gate** verdict. To have reached `implement` (and thus `converge`), the all-gate must have passed, so that referenced verdict is a passing verdict with no findings; the converge verdict carrying the contradictions (`converge__<N>.json`) and the convergence report (`.rpiv/artifacts/converge/<runId>/report.json`) are never named in the dispatch. The `all-fix` agent is told "Repair the spec, plan, or tasks artifacts per the verdict findings" (`src/steps/prompts.ts:245-265`) against a verdict with zero findings.
3. Existing tests mask both defects: the route fixtures in `tests/unit/converge.test.ts:299-305` build channel outputs whose `artifacts[0]` is a verdict-file path (not the collector's real `tasks.md` shape), and the spend-halt test (`tests/unit/converge.test.ts:385-400`) asserts only the route's return value, never the note; the lifecycle integration mock (`tests/integration/converge-contradiction-lifecycle.test.ts`) handles verdict prompts generically and never inspects which verdict the `all-fix` prompt references.

[NEEDS CLARIFICATION: whether the reported run's `all-fix` budget was spent by the pre-implement all-gate fix loop or by post-implement contradiction-loop rounds — the run trail `.rpiv/workflows/runs/2026-12-08_17-09-41-b5f8.jsonl` is in the target repo, not this checkout. If it was spent entirely pre-implement, the contradiction arm was born spent and D2 was latent (never fired) in this run; if contradiction rounds occurred, D2 directly explains the failed self-repair. Either way both defects exist in the code.]

## Suspected Code Paths

- `src/steps/gates.ts:470-505` — `convergeOutcome`: collector publishes `tasks.md` as the `converge-verdicts` channel's primary artifact (lines 490-493); the verdict JSON is written to disk (`writeVerdictFile`, line 381-386) but never published as the channel artifact.
- `src/steps/gates.ts:531-534` — `verdictFileRef`: assumes `artifacts[0]` is the verdict file — true for the judgment-gate channels (`verdictOutcome`, lines ~415-440, publish the verdict file as primary) but false for the converge channel.
- `src/steps/gates.ts:712-719` — `convergeHaltNote`: builds the halt note `converge FAILED (<reason>) — verdict: <verdictFileRef>; findings: <summary>`; D1 surfaces here.
- `src/steps/gates.ts:735-771` — `convergeRoute`: spec-finding → contradiction arm (`all-fix`) while budget left, else halt with "spec contradictions, fix budget spent" (line 763); the reported halt.
- `src/workflows/spec-build.ts:535-556` — `all-fix` stage: prompt always references the latest `all-verdicts` entry (line 544); D2 surfaces here.
- `src/workflows/spec-build.ts:558-571` — `implement` stage: correctly reads the latest converge verdict's findings as gaps (line 564) — the tasks-findings leg of the same split is wired right, which is why only the spec-findings leg is defective.
- `src/workflows/spec-build.ts:644-657` — edges: `implement → converge`; `converge → convergeRoute({failTarget: "implement", contradictionTarget: "all-fix", contradictionChannel: "all-fix"})`.
- `src/steps/prompts.ts:245-265` — `fixPrompt`: "Verdict to repair against: <path>" — single verdict reference, no convergence-report pointer.
- `specs/001-spec-build-workflow/contracts/gate-verdict.schema.md:57-59` — invariant 5: "Budget-exhausted halt reports embed the **final verdict's file path** and findings verbatim" — D1 violates it.
- `specs/001-spec-build-workflow/contracts/stage-contracts.md:67` — `all-fix` input is "verdict findings + artifacts"; on the contradiction edge the findings that trigger it live in the converge verdict.
- `specs/001-spec-build-workflow/spec.md` — FR-007 (bounded loops, lines 349-352), FR-008 (contradictions route to the readiness-fix stage for repair, lines 353-367), SC-002/SC-003 (lines 443-447).
- `node_modules/@juicesharp/rpiv-workflow/messages.ts:201-210` — `FAIL_GATE_STOP`: the engine's "matched no branch" toast for a `stop` route; its own comment (lines 196-199) concedes the phrase is "wrong for a halt that DID route (to `stop`) deliberately", but the corrected vocabulary only applies to exhaustion-halt notes matching `EXHAUSTION_HALT_NOTE` (`FATAL —|rounds spent|...`), which this package deliberately avoids so the valid "fix and resume" guidance is kept. Upstream dependency — not fixable in this repo.
- `node_modules/@juicesharp/rpiv-workflow/routing-dsl.ts:18-21` — `EdgeContext` is `{output, state}` only (no `cwd`/`runId`), so a route cannot recompute the verdict path from disk; the path must come from the channel output.

## Root Cause Hypothesis

Confidence: high (static code proof plus the reported message as direct evidence). The reported halt is the designed bounded-budget outcome (FR-007): the verdict failed on 7 appended tasks + 5 OPEN contradictions and the shared `all-fix` channel showed ≥ `MAX_FIX_ROUNDS` entries, so `convergeRoute` emitted the structured halt and the engine rendered its standard stop toast. Behind that correct halt sit two compounding defects: (1) a convention mismatch — the converge channel publishes `tasks.md` as its primary artifact (the stage's mutated file, an audit convenience carried over from the original US1 implementation), while every halt-note consumer (`verdictFileRef`) assumes the `verdictOutcome` convention of publishing the verdict file as primary; the mismatch went uncaught because no test builds the channel fixture the way the collector actually does. (2) A missing re-entry wiring — when the contradiction edge fires, the `all-fix` dispatch is pointed at the latest all-gate verdict (necessarily passing, since a failing all-gate never lets the run reach `implement`), not at the converge verdict/report that carries the `artifact: "spec"` findings; the implement re-entry was explicitly wired to read converge findings as gaps, but the `all-fix` leg has no equivalent, so the repair agent has no dispatch-level pointer to the contradictions it must fix — the loop can only succeed by agent self-discovery, which is consistent with the reported run exhausting its budget and halting.

## Proposed Remediation

**Preferred**: fix both defects in the workflow package.

- **D1 (halt-note verdict reference)**: make the converge channel conform to the verdict-file-primary convention. In `convergeOutcome.collect`, publish the verdict file as the primary artifact (`ctx.snapshot.verdictPath`, relative to cwd) and keep `tasks.md` as a secondary labeled artifact (the engine treats `role` as free-form metadata — `handle.ts:25-36`), preserving the audit trail of the mutated file. `verdictFileRef`/`convergeHaltNote` then resolve correctly with no change, and the channel matches `verdictOutcome`'s shape so the two halt-note builders stay uniform. No contract change is needed — invariant 5 already mandates the verdict file path; the code was deviating. (Deriving the path inside the route is not viable: `EdgeContext` carries no `cwd`/`runId`.)
- **D2 (contradiction-repair wiring)**: give the `all-fix` dispatch a pointer to the verdict that triggered it. When the latest `converge-verdicts` entry is a failed verdict carrying `artifact: "spec"` findings and is newer than the latest `all-verdicts` entry (i.e., the edge came from the contradiction arm rather than the all-gate fix loop), the `all-fix` prompt must reference the latest converge verdict path (`.rpiv/artifacts/verdicts/<runId>/converge__<N>.json`) and the deterministic convergence report (`.rpiv/artifacts/converge/<runId>/report.json`, resolvable from `ctx.input?.meta?.runId` as the converge prompt already does), with wording that the spec/plan/tasks repair must resolve those recorded contradictions (recording status `resolved` with the resolving task named, per the contradiction lifecycle). The all-gate-fix-loop entry keeps the current all-verdict reference. Extend `fixPrompt` with an optional convergence-context parameter rather than overloading the single `verdictPath`.

**Alternatives**:

- D1 alternative: leave the collector's artifact shape alone and have `convergeHaltNote` read a verdict-path field the parser could stamp into the payload — more moving parts, and it leaves the channel shape inconsistent with the judgment gates. The artifact-shape fix is smaller and removes the convention mismatch at its source.
- D2 alternative: have the converge contradiction route write a small "repair brief" artifact (findings + report path) for the `all-fix` agent — decoupled, but adds a new artifact type for what is already two deterministic paths; the prompt-wiring fix is preferred.

**Files likely to change**:

- `src/steps/gates.ts` — `convergeOutcome.collect` artifact shape (D1)
- `src/workflows/spec-build.ts` — `all-fix` stage prompt wiring (D2)
- `src/steps/prompts.ts` — `fixPrompt` convergence-context support (D2)
- `tests/unit/converge.test.ts`, `tests/unit/prompts.test.ts`, `tests/integration/converge-contradiction-lifecycle.test.ts` — tests (below)
- Optionally `specs/001-spec-build-workflow/contracts/stage-contracts.md:67` — clarify that on the contradiction edge `all-fix`'s "verdict findings" are the converge verdict's spec findings (documentation alignment; the contract already implies it).

**Tests to add or update**:

- Unit (D1): `convergeOutcome.collector.collect` returns the verdict file as the primary artifact (and `tasks.md` as secondary); a route test whose channel fixture is built the way the collector actually builds it asserts the halt note embeds the verdict JSON path (`.rpiv/artifacts/verdicts/<runId>/converge__<N>.json`) and NOT the tasks.md path.
- Unit (D2): the `all-fix` prompt, when the latest converge verdict is a failed spec-findings verdict newer than the latest all-gate verdict, references the converge verdict path and the convergence report path; when entered from the all-gate fix loop it keeps referencing the all verdict.
- Integration: extend the lifecycle mock to assert the contradiction-edge `all-fix` dispatch prompt names the converge verdict/report (the current generic `VERDICT_RE` mock handling masks the wiring); keep the CONTROL/FIXED deadlock scenarios passing.
- Regression: existing route-behavior tests (pass→commit, spec→all-fix, tasks-only→implement, mixed→all-fix, spent→stop) must stay green — no routing semantics change.

## Risks & Considerations

- **Scope boundary**: the 7 appended tasks (T031–T037) and 5 spec contradictions are the TARGET project's (`rpiv-workflow-telegram-reactive`) real work product — those files do not exist in this repo. They are resolved by repairing that repo and resuming its run (`/wf @2026-12-08_17-09-41-b5f8`, per the message's own guidance), NOT by changes here. This assessment's fixes concern only the workflow package's halt report and repair wiring.
- **The halt itself is correct behavior** (FR-007/SC-003): bounded budget → structured halt naming the gate with findings verbatim. The fixes must not change routing outcomes, budget accounting, or the halt trigger — only the note's file reference and the repair dispatch's inputs.
- **Artifact-shape change (D1)**: the trail's recorded artifact for the converge stage changes from `tasks.md`-primary to verdict-file-primary. No in-repo consumer depends on the old shape (the route reads `.data`; the parser reads the filesystem; the implement prompt reads `.data.findings`); `tasks.md` stays available as a secondary artifact. Engine treats `role` as metadata only.
- **D2 edge detection**: distinguishing contradiction-edge `all-fix` entries from all-gate-loop entries via channel recency must be robust to confirm-mode paths and to a resumed run replaying the trail; the fix stage should pin the rule with tests. Over-referencing (always naming the converge verdict too) would be a harmless fallback if recency detection proves fragile.
- **Engine phrasing (out of scope)**: "matched no branch" for a deliberate `stop` route originates in the `@juicesharp/rpiv-workflow` dependency (`messages.ts:201-210`); this package deliberately keeps the non-exhaustion vocabulary so the "fix and resume" guidance survives — and that guidance IS valid here, since resume re-runs the halted gate against the repaired tree. Any phrasing fix belongs upstream, not in this repo.
- **Shared-budget policy (unchanged)**: the contradiction arm deliberately shares the `all-fix` channel budget (contract "Convergence special case"); an all-gate fix loop can therefore leave the contradiction arm born spent. That is documented design, not a defect, and this fix does not alter it.

## Open Questions

- [NEEDS CLARIFICATION: was the reported run's `all-fix` budget spent pre-implement (all-gate loop) or by post-implement contradiction rounds? Determines whether D2 fired in run `2026-12-08_17-09-41-b5f8` or was latent; the trail is in the target repo, not this checkout. Does not block the fix — both defects are real regardless.]
- [NEEDS CLARIFICATION: are the target repo's 5 recorded spec contradictions genuinely open? They cannot be verified from this checkout (the target's `report.json`/spec artifacts are not present); the workflow's job was to route them for repair, which it did — the repair leg is what D2 degrades.]
- [NEEDS CLARIFICATION: should the halt note distinguish "contradiction arm spent" from the presence of still-outstanding tasks findings when both are present (the note currently attributes the halt solely to spec contradictions, though it embeds all findings verbatim)? Optional wording improvement for the fix stage; no information is lost today.]
