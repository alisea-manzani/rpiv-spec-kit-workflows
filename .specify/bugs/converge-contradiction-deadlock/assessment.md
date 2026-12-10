# Bug Assessment: Converge stage deadlocks on an already-resolved spec contradiction

- **Slug**: converge-contradiction-deadlock
- **Created**: 2026-12-07
- **Source**: pasted text
- **Verdict**: valid
- **Severity**: high

## Report (verbatim or summarized)

The spec-build workflow's converge stage deadlocks and halts the run even after
the implementation has fully converged. Run `2026-12-07_10-17-30-d3dc` halted
(stage #32) with:

> Routing gate after converge matched no branch: converge FAILED (spec
> contradictions, fix budget spent).

Attempt 2 appended zero outstanding tasks (tasks.md fully checked T001–T034;
typecheck/lint/245 tests green) yet the verdict was `pass:false`. The single
blocking finding is the FR-004 spec-contradiction record in
`.rpiv/artifacts/converge/2026-12-07_10-17-30-d3dc/report.json` — a
contradiction that was already resolved within the same run (recorded at
attempt 1, fixed by appended task T024 implementing mechanical worktree-drift
enforcement in `src/steps/worktree.ts`, wired into the assess/test collectors
in `src/workflows/bug-fix.ts`, committed). The dispatched agent visibly doubted
whether to keep the resolved record; the prompt's wording ("record each
contradiction", "do NOT silently narrow the specification") pushes it to keep
it — and keeping it guarantees `pass:false` forever.

## Symptom

A spec contradiction that is resolved within the run (fix committed, resolving
task checked) still blocks convergence permanently: `computeConvergeVerdict`
fails on ANY non-empty `specContradictions` array, `convergeRoute` sends the
`artifact: "spec"` finding to the all-fix arm, the shared fix budget is burned
on the already-resolved issue, and the run halts instead of advancing to
commit. Expected: only currently-UNRESOLVED contradictions block; a resolved
one must not.

## Reproduction

1. Run the spec-build workflow on a brief whose implementation initially
   violates a spec requirement (real instance: run `2026-12-07_10-17-30-d3dc`
   on branch `002-i-d-like-you-to-implement-a`; the run state log is present
   at `.rpiv/workflows/runs/2026-12-07_10-17-30-d3dc.jsonl` in the current
   checkout, and the run's artifacts are committed on branch
   `002-i-d-like-you-to-implement-a`).
2. Converge attempt 1 records a contradiction in
   `.rpiv/artifacts/converge/<runId>/report.json` as a bare string.
3. The run fixes the contradiction in-run (appended task T024, implemented,
   committed, checked in tasks.md).
4. Converge attempt 2 appends zero tasks, but the stale record is still in
   report.json → verdict `pass:false` with one `high/spec` finding → route to
   all-fix → budget exhausted → halt with "spec contradictions, fix budget
   spent".

Verified against the actual run: the report.json entry (branch 002) even
describes its own resolution — "This run did not narrow the specification:
T024 restores mechanical enforcement" — while still occupying the array, and
the verdicts (`converge__3.json`, `pass:false`, same single finding) and the
halt note in the run-state jsonl match the report exactly.

## Suspected Code Paths

- `src/steps/gates.ts:62` — `computeConvergeVerdict`: `pass = appended.length
=== 0 && contradictions.length === 0`; blocks on ANY non-empty
  `specContradictions`, no resolved/status semantics.
- `src/steps/gates.ts:215` — `convergeOutcome` collector: parses report.json
  expecting `{specContradictions?: string[]}` — bare strings only; no way to
  mark an entry resolved, no freshness/re-derivation between attempts.
- `src/steps/gates.ts:480` — `convergeRoute`: `artifact: "spec"` finding +
  `contradictionTarget` set → routes to `all-fix` on the shared channel; when
  spent, halts with the observed note `"spec contradictions, fix budget spent"`.
- `src/steps/prompts.ts:155` — `convergePrompt` (line 164 on branch 001; line
  134 on branch 002): "record each specification contradiction … do NOT
  silently narrow the specification" — never says only currently-UNRESOLVED
  contradictions, and offers no resolved-marking escape hatch.
- `src/workflows/spec-build.ts:611` — wiring: `convergeRoute({failTarget:
"implement", contradictionTarget: "all-fix", contradictionChannel:
"all-fix"})`.
- `specs/001-spec-build-workflow/contracts/gate-verdict.schema.md` —
  "Convergence special case": the contract text itself says `pass = … AND
(the convergence report records zero spec contradictions)`, encoding the
  no-lifecycle semantics; invariant 1 (`findings ⇄ pass`) plus the
  never-narrow rule create the verdict-schema squeeze on the dispatch agent.

Note on branch context: the run's feature files (`src/steps/worktree.ts`,
`src/workflows/bug-fix.ts`, T024) and its artifacts live on branch
`002-i-d-like-you-to-implement-a`; `src/steps/gates.ts` is byte-identical on
both branches and `src/steps/prompts.ts` carries the same squeeze wording
there, so the defect is present in the current checkout.

## Root Cause Hypothesis

Confidence: high (directly evidenced by run artifacts). Two compounding
causes: (1) no contradiction lifecycle — report.json entries are bare strings
and `computeConvergeVerdict` treats any non-empty array as blocking, so a
contradiction resolved in-run still fails the gate on every subsequent
attempt; (2) a prompt/schema squeeze — the dispatch prompt mandates recording
each contradiction and forbids narrowing, while the verdict contract offers no
resolved status, leaving the agent no legal action: keeping the record is a
permanent fail, dropping it reads as narrowing. The route then faithfully
spends the bounded fix budget on the unfixable and halts — a deterministic
deadlock, not a flaky failure.

## Proposed Remediation

**Preferred**: give report entries a resolution lifecycle and make the
verdict honor it. Extend the converge report contract to
`{"specContradictions": [{"detail": "...", "status": "open" | "resolved",
"resolution"?: "<task id or mechanical proof>"}]}` (accepting the legacy
bare-string form as `status: "open"` for backward compatibility).
`convergeOutcome.collect` parses both shapes; `computeConvergeVerdict` fails
only on entries whose status is not `resolved`. Update `convergePrompt` to
say explicitly: record only currently-UNRESOLVED contradictions; if a
previously recorded contradiction has been fixed within the run (its resolving
task is checked in tasks.md, or the fix is mechanically demonstrable in the
code), record it with `status: "resolved"` and name the resolving task —
marking resolved is not narrowing the spec; the record is preserved for audit.
Update the convergence special case in
`specs/001-spec-build-workflow/contracts/gate-verdict.schema.md` to "records
zero OPEN spec contradictions".

**Alternatives**:

- Mechanically re-derive and verify each entry per attempt in the collector
  (check the cited resolving task's checkbox / diff the code) instead of
  trusting the agent's status field. Stronger guarantee, but the verification
  heuristics are fuzzy (contradictions are prose) and it still needs the
  prompt fix so the agent doesn't re-add stale entries as fresh `open` ones.
  Reasonable as a hardening follow-up on top of the preferred fix.
- Separate `resolvedContradictions` array subtracted from `specContradictions`
  (string-level subset match). Smallest diff, but subset-matching free prose
  is brittle; the per-entry status field is cleaner.

**Files likely to change**:

- `src/steps/gates.ts` — `computeConvergeVerdict` (honor status),
  `convergeOutcome` collector (parse both report shapes)
- `src/steps/prompts.ts` — `convergePrompt` (unresolved-only + resolved-marking
  instruction)
- `specs/001-spec-build-workflow/contracts/gate-verdict.schema.md` —
  convergence special case wording
- `tests/unit/converge.test.ts`, `tests/integration/convergence-trial.test.ts`

**Tests to add or update**:

- Unit: `computeConvergeVerdict` with (a) one `open` entry → `pass:false`
  with `high/spec` finding; (b) one `resolved` entry + zero appended tasks →
  `pass:true`; (c) legacy bare-string entry still treated as `open`.
- Unit/integration: `convergeOutcome` parsing of the new object-shape report
  and of the legacy string-shape report.
- Integration/e2e trial: record-contradiction-attempt-1 → fix-in-run (task
  checked) → converge-attempt-2 with the entry marked resolved → expect route
  to `commit`, not halt. Optionally a replay fixture built from the real
  halted run's report.json.
- Route test: an `open` contradiction still reaches `all-fix`; a resolved one
  never does.

**Risks & Considerations**:

- Backward compatibility: old-format reports (bare strings) must keep working
  as `open` — an in-flight run mid-fix should not silently pass.
- The never-narrow invariant must remain: resolved-marking preserves the
  record and its text; it must not become an excuse to delete findings.
- Invariant 1 (`findings ⇔ pass`) is untouched — the converge verdict is
  script-computed, so the schema refinement still holds.
- Trust: an agent could mark a contradiction `resolved` without actually
  fixing it; the mechanical re-derivation alternative (or a follow-up) is the
  mitigation. The halt report still names any remaining open findings.
- `convergeRoute` behavior for genuinely open contradictions is unchanged.

## Open Questions

- [NEEDS CLARIFICATION: should `convergeOutcome` mechanically verify a
  `resolved` entry (e.g. check that the named resolving task is `[x]` in
  tasks.md) in this fix, or is the agent-reported status acceptable for v1
  with mechanical verification deferred?]
- [NEEDS CLARIFICATION: does the contract amendment (zero OPEN contradictions)
  require a spec change/revision through the design flow, or can it proceed as
  a contract-text fix under the existing FR-008?]
