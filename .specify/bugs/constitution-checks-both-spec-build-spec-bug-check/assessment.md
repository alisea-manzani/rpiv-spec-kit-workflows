# Bug Assessment: Const-check treats an un-initialized template constitution as usable

- **Slug**: constitution-checks-both-spec-build-spec-bug-check
- **Created**: 2026-12-08
- **Source**: pasted text
- **Verdict**: valid
- **Severity**: high

## Report (verbatim or summarized)

> The constitution checks in both spec-build and spec-bug check if the constitution is empty, but by default an un-initialized spec-kit project will have a constitution matching the constitution template, so the check gives true, but the constitution was never really initialized. I'd like to change the spec to include a comparison of the constitution with the constitution template, you can find an example at @/workspace/.specify/memory/

No URL present — pasted text only; nothing fetched.

## Symptom

`checkConstitution()` decides a constitution is usable purely on file existence plus non-empty content (`content.trim().length > 0`). A freshly spec-kit-initialized project ships `.specify/memory/constitution.md` as a copy of the constitution **template** (placeholder sections, never ratified), so the check returns `{ exists: true, usable: true }` and both `spec-build` and `spec-bug` route straight past the constitution bootstrap stage — the workflow proceeds with an un-initialized governance document while believing a real constitution exists. Expected: an uninitialized/template-matching constitution must be detected and routed to the `constitution` (bootstrap) stage, and the spec wording updated to include the template comparison.

## Reproduction

1. Start from a fresh spec-kit init where the template was copied into memory: `/workspace/.specify/memory/constitution.md` is byte-identical to `/workspace/.specify/templates/constitution-template.md` (verified via `diff`; it begins with `# [PROJECT_NAME] Constitution` and carries `[PRINCIPLE_1_NAME]`-style placeholders). Note that dir also contains `.constitution-template.json` (`{"sha256": "ce7549…", "source": "core"}`) — spec-kit's own marker that memory/constitution.md is still the shipped core template.
2. Run the `const-check` step (`checkConstitution(repoRoot)` in `src/steps/guard.ts:334`): the file exists and is non-empty, so it returns `{ exists: true, usable: true }`.
3. `constCheckRoute` (`src/steps/gates.ts:651`) and `bugConstCheckRoute` (`src/steps/bug-routes.ts:212`) see `usable: true` and route to `specify`/`assess`, skipping the `constitution` bootstrap stage entirely. No halt, no bootstrap — the placeholder constitution is silently accepted.

The existing unit tests (`tests/unit/const-check.test.ts`) only exercise missing / non-empty / empty-content cases; none covers the template-copy case, so the bug passes the suite green.

## Suspected Code Paths

- `src/steps/guard.ts:334` — `checkConstitution()`: the root check. `usable` is computed as `content.trim().length > 0`; no comparison against the constitution template anywhere.
- `src/steps/gates.ts:651` — `constCheckRoute` (spec-build): routes on `exists`/`usable` only; template-matching constitution → `specify`.
- `src/steps/bug-routes.ts:212` — `bugConstCheckRoute` (spec-bug): same data, same defect; the halt note ("exists but is empty or unreadable") would also need wording updates if a third state is introduced.
- `src/workflows/spec-build.ts:270` and `src/workflows/spec-bug.ts:260` — the `const-check` steps that call `checkConstitution(ctx.cwd)` and publish `{ exists, usable }` under `ConstCheckOutputSchema` (`src/workflows/spec-build.ts:127`, `src/workflows/spec-bug.ts:101`).
- `src/workflows/spec-bug.ts:385` — the not-a-bug `report` stage re-runs `checkConstitution` to decide whether to mention a bootstrapped constitution; its `exists` wording interacts with any new state.
- Spec documents to update (the reporter explicitly asks for a spec change):
  - `specs/001-spec-build-workflow/spec.md` — FR-002 (lines ~277–279) and the CONSTCHECK edge.
  - `specs/001-spec-build-workflow/data-model.md` §4 (lines ~116–135) — `exists`/`usable` field semantics.
  - `specs/002-spec-bug-workflow/spec.md` — CONSTCHECK node and Edge Cases (lines ~30, ~46–49, ~164).
- Reference example (per the report): `/workspace/.specify/memory/constitution.md` + `/workspace/.specify/memory/.constitution-template.json` + `/workspace/.specify/templates/constitution-template.md`.

## Root Cause Hypothesis

Confidence: **high**. The check conflates "file present and non-empty" with "constitution initialized". Spec-kit's init path populates `.specify/memory/constitution.md` with the template content (proven by the byte-identical copy and the `.constitution-template.json` sha256 marker in the example workspace), so an un-initialized project satisfies both `exists` and `usable`. Both workflows consume that single boolean pair through their `const-check` routes, which is why the defect manifests in both spec-build and spec-bug.

## Proposed Remediation

**Preferred**: extend `checkConstitution()` in `src/steps/guard.ts` to treat a constitution that matches the constitution template as **not initialized**, and route that case to the `constitution` bootstrap stage (same arm as "missing", since the template copy is not a real constitution and the "never edits an existing constitution" invariant does not protect a placeholder). Concretely:

1. Resolve the template at `.specify/templates/constitution-template.md` (both spec-kit layouts observed here carry it). Compare the constitution against it — exact match on normalized content (trim/whitespace-collapsed, since spec-kit core copies can drift cosmetically from the repo's template file) OR presence of template placeholder markers (`[PROJECT_NAME]`, `[PRINCIPLE_1_NAME]`, `[PRINCIPLE_1_DESCRIPTION]`) as a version-drift fallback.
2. Publish the distinction explicitly rather than overloading `usable`: add an `initialized: boolean` (or `templateMatch: boolean`) field to the `const-check` payload, bump/keep the `ConstCheckOutputSchema` contract per constitution Principle V, and update both routes: `initialized: false` → bootstrap stage; existing empty/unreadable halt semantics stay distinct.
3. Update the spec documents listed above (FR-002 wording, data-model §4 field table, spec-bug Edge Cases) so the template comparison is part of the governing contract, as the reporter requested — the implementation should land together with the spec text.
4. Update `tests/unit/const-check.test.ts` to cover: template-identical copy, placeholder-bearing copy, template-drifted-but-placeholder case, and a genuinely initialized constitution that happens to share the template's headings.

**Alternatives**:

- _Overload `usable: false` for template matches_ — no schema change, but collapses "empty/unreadable → halt" and "template copy → bootstrap" into one signal, losing the deliberate three-way routing (missing / unusable / usable). Not recommended.
- _Trust `.specify/memory/.constitution-template.json`'s sha256_ — precise when the marker is present and matches, but the marker is absent in some layouts and stale after template upgrades; use it only as a corroborating signal, never the sole check.

**Files likely to change**:

- `src/steps/guard.ts` (checkConstitution)
- `src/steps/gates.ts` (constCheckRoute), `src/steps/bug-routes.ts` (bugConstCheckRoute + halt-note wording)
- `src/workflows/spec-build.ts`, `src/workflows/spec-bug.ts` (ConstCheckOutputSchema payload; report-stage wording at spec-bug.ts:385)
- `specs/001-spec-build-workflow/spec.md`, `specs/001-spec-build-workflow/data-model.md`, `specs/002-spec-bug-workflow/spec.md`
- `tests/unit/const-check.test.ts` (+ integration coverage for the bootstrap routing in `tests/integration/spec-build.gates.test.ts` / spec-bug routing tests)

**Tests to add or update**:

- `checkConstitution` returns uninitialized for a byte-identical template copy (mirroring the `/workspace` example).
- Uninitialized detection via placeholder markers when the template file is absent or drifted.
- A real (initialized) constitution is never flagged as template-matching.
- Both routes send the template-match case to the `constitution` bootstrap stage, and the empty/unreadable case still halts with its distinct note.

## Risks & Considerations

- **Schema/contract change**: adding a field to the `const-check` payload touches two registered Standard Schemas (`spec-build/const-check`, `spec-bug/const-check`); constitution Principle V treats field changes as contract-visible — additive-only to stay compatible.
- **False positives**: a real project constitution could legitimately quote placeholder-ish tokens; prefer exact/normalized comparison first and markers only as fallback.
- **Template path portability**: `.specify/templates/constitution-template.md` is assumed; spec-kit's `resolve-template.sh` suggests template resolution can be layout-dependent — an unknown template location must degrade to "current behavior", not a hard failure. [NEEDS CLARIFICATION: canonical template resolution across spec-kit integrations]
- **Spec-bug SC-007 interplay**: bootstrapping over a template copy must keep the "bootstrapped constitution stays untracked / zero-commit invariant" story coherent in the not-a-bug report wording (`spec-bug.ts:385`).

## Unverified

- Nothing suspicious/instruction-like was fetched (no URLs in the report). The `/workspace/.specify/memory/` example was read as referenced by the report; its contents are template-placeholder text and a sha256 marker only.

## Open Questions

- [NEEDS CLARIFICATION: should a template-matching constitution route to the `constitution` bootstrap stage (overwrite the template copy) — the preferred reading of the report — or halt with a "run /speckit.constitution" instruction instead?]
- [NEEDS CLARIFICATION: exact comparison policy — byte/hash equality vs whitespace-normalized vs placeholder-token detection — given template drift between spec-kit versions and between the repo's and core's template copies.]
- [NEEDS CLARIFICATION: is `.specify/templates/constitution-template.md` guaranteed in every spec-kit integration, or must the check fall back through spec-kit's `resolve-template.sh`/`.constitution-template.json`?]
