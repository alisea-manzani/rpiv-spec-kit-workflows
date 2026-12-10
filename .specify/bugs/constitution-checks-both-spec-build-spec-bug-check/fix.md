# Bug Fix: Const-check treats an un-initialized template constitution as usable

- **Slug**: constitution-checks-both-spec-build-spec-bug-check
- **Fixed**: 2026-12-08
- **Assessment**: ./assessment.md
- **Status**: applied

## Summary

`checkConstitution()` now distinguishes a ratified constitution from a fresh
spec-kit init's un-ratified template copy and publishes the distinction as an
additive `initialized` field; both `const-check` routes send a template-matching
constitution to the `constitution` bootstrap stage (same arm as missing) while
keeping the empty/unreadable halt distinct. The spec documents now carry the
template comparison in the governing contract, as the reporter requested.

## Changes

| File                                          | Change     | Notes                                                                                                                                                                                                                         |
| --------------------------------------------- | ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/steps/guard.ts`                          | modified   | `checkConstitution()` returns `{ exists, usable, initialized }`; template detection = placeholder markers ∪ normalized template equality ∪ `.constitution-template.json` sha256 marker; degrades gracefully, never hard-fails |
| `src/steps/gates.ts`                          | modified   | `constCheckRoute`: `initialized: false` + usable → `constitution` (with route note); legacy payloads without the field route as before                                                                                        |
| `src/steps/bug-routes.ts`                     | modified   | `bugConstCheckRoute`: same three-way routing with the bug-shaped halt note                                                                                                                                                    |
| `src/workflows/spec-build.ts`                 | modified   | Additive optional `initialized` in `ConstCheckOutputSchema`; version 2.0.0 → 2.1.0 (MINOR, Principle V)                                                                                                                       |
| `src/workflows/spec-bug.ts`                   | modified   | Same schema change; version 1.0.0 → 1.1.0; not-a-bug `report` stage keys the SC-007 bootstrapped-constitution line off the run trail (`constitution` stage actually ran) instead of file existence                            |
| `specs/001-spec-build-workflow/spec.md`       | modified   | FR-002 rewritten (exists **and initialized**); new Clarifications session 2026-12-08 recording the three resolved policy decisions; new Edge Case bullet                                                                      |
| `specs/001-spec-build-workflow/data-model.md` | modified   | §4 field table gains `initialized`; validation rules cover template routing + graceful degradation                                                                                                                            |
| `specs/002-spec-bug-workflow/spec.md`         | modified   | FR-002 rewritten; Edge Cases gain the template-copy bullet                                                                                                                                                                    |
| `specs/002-spec-bug-workflow/data-model.md`   | modified   | §8 describes `exists` + `usable` + `initialized` and the missing-or-template-matching bootstrap arm                                                                                                                           |
| `tests/unit/const-check.test.ts`              | modified   | +13 tests: template-identical, whitespace-drift, marker fallback (absent/drifted template), sha256 marker (+stale/malformed), real constitution with template headings, both routes incl. legacy payloads                     |
| `tests/integration/spec-bug.routing.test.ts`  | added test | Template-copy fixture run: `constitution` stage runs between `const-check` and `assess`, ratified content lands, run completes not-a-bug                                                                                      |

## Diff Highlights

```ts
// src/steps/guard.ts — new signal set; any firing signal ⇒ un-initialized
function matchesUninitializedTemplate(repoRoot: string, content: string): boolean {
	if (matchesTemplateMarkers(content)) return true; // [PROJECT_NAME] + [PRINCIPLE_1_NAME] + [PRINCIPLE_1_DESCRIPTION]
	// … normalized equality against .specify/templates/constitution-template.md …
	// … sha256(content) === .specify/memory/.constitution-template.json .sha256 …
}
```

```ts
// src/steps/gates.ts / bug-routes.ts — template match joins the missing arm
if (data?.exists === true && data?.usable === true) {
	if (data.initialized !== false) return "specify"; // legacy payloads: unchanged
	setRouteNote(route, "constitution matches the spec-kit constitution template — …");
	return "constitution";
}
```

## Tests Added or Updated

- `tests/unit/const-check.test.ts` — byte-identical template copy → `{ exists: true, usable: true, initialized: false }` (mirrors the `/workspace` example); whitespace-drifted copy via normalized comparison; placeholder markers with the template file absent or drifted; sha256 marker with a drifted repo template; stale/malformed markers ignored; a ratified constitution sharing the template's headings is never flagged; missing/empty states carry `initialized: false`; `constCheckRoute` and `bugConstCheckRoute` route template-match → bootstrap and keep the empty/unreadable halt structurally distinct; legacy two-field payloads route as initialized (backward compatibility).
- `tests/integration/spec-bug.routing.test.ts::template-copy constitution bootstraps before assessment` — end-to-end: a fresh-init template copy triggers the `constitution` stage before `assess` (stage-order assertions), the ratified content replaces the copy, and the run completes not-a-bug.

## Local Verification

- Commands run: `npm run typecheck` → pass; `npx eslint . --ext .ts` → pass; `npx vitest run` → 32 files / 363 tests passed (includes the 21 const-check unit tests and 6 routing integration tests); `npx prettier --check` on all touched files → pass after `--write`.
- Manual checks: verified `/workspace/.specify/memory/constitution.md` is byte-identical to `/workspace/.specify/templates/constitution-template.md` and its sha256 (`ce7549…`) matches the `.constitution-template.json` marker — the detection signals fire on the reporter's exact example. `npm run lint` reports prettier warnings only in pre-existing generated files under `.rpiv/artifacts/verdicts/` (not touched by this fix; left alone to keep the change minimal).

## Deviations from Assessment

None in substance. Two logged items:

1. **Scope expansion (minor)**: `specs/002-spec-bug-workflow/data-model.md` §8 was not in the assessment's "Files likely to change" list, but it documents the same two-field const-check contract; leaving it would have left the spec suite self-inconsistent. Updated in the same spirit as the listed 002 spec.md change.
2. **Open-question resolutions** (evidence-backed, recorded in the specs' Clarifications and here):
   - _Routing_: template-match routes to the `constitution` bootstrap stage (the report's preferred reading) — the "never edits an existing constitution" invariant does not protect a placeholder copy; the empty/unreadable halt stays distinct.
   - _Comparison policy_: normalized (whitespace-collapsed) exact equality first, with the `.constitution-template.json` sha256 and joint placeholder-token presence as corroborating/fallback signals — any signal firing marks un-initialized (the assessment's risk note prefers exact-first; markers alone would false-positive only on a constitution quoting all three tokens verbatim).
   - _Template resolution_: `.specify/templates/constitution-template.md` is read directly; spec-kit's `resolve-template.sh` exists in both observed layouts but shelling out from the deterministic check would add a bash/layout dependency, so an absent/unreadable template degrades to the marker/sha signals and finally to the previous existence/usability behavior — never a hard failure.

## Follow-ups

- If a future spec-kit release changes the placeholder vocabulary, extend `TEMPLATE_PLACEHOLDER_MARKERS` in `src/steps/guard.ts` (single source; the unit tests pin each signal).
- The spec-build side has unit + route coverage but no new integration scenario (the spec-bug integration test pins the shared route behavior); a spec-build.e2e template-copy scenario can be added if bootstrap-over-template ever gains spec-build-specific semantics.
- The `checkConstitution` doc comment and data-model §4/§8 now carry the contract; any external consumer reading the const-check payload should treat a missing `initialized` as `true` (legacy payloads).
