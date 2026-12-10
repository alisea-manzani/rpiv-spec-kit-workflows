# Bug Fix: spec-bug confirm routes mis-marked as reading output.data

- **Slug**: rpiv-gives-warnings-about-spec-bug-workflow
- **Fixed**: 2026-12-08T13:06:09Z
- **Assessment**: ./assessment.md
- **Status**: applied

## Summary

`bugConfirmRoute()` used the framework's default `defineRoute(targets, fn)`, which marks
the edge as reading `output.data` (`readsData: true`) even though the route body reads
only folded state. Because the `assess-confirm` / `verify-confirm` stages intentionally
carry no `outputSchema`, the validator's `route-reads-unvalidated-data` lint fired two
spurious warnings on load. The fix passes `{ readsData: false }` (mirroring
`confirmRoute` in `src/steps/gates.ts` and `triageRoute` in the same file), removing the
warnings without changing routing behavior.

## Changes

| File                                   | Change      | Notes                                                                                                                                                                                     |
| -------------------------------------- | ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/steps/bug-routes.ts`              | modified    | `bugConfirmRoute()` now passes `{ readsData: false }` to `defineRoute`; doc comment extended to record the exemption rationale (parser-validated decision, sibling `gates.ts` convention) |
| `tests/unit/spec-bug.contract.test.ts` | modified    | "zero errors" assertion strengthened to **zero issues** from `validateWorkflow(specBugWorkflow)` — the errors-only filter is exactly why the warning shipped                              |
| `tests/unit/bug-routes.test.ts`        | added tests | new `bugConfirmRoute` suite: approve → pass target, decline → stop, and a `READS_DATA`-marker regression pin via the framework's `marksReadsData`                                         |

## Diff Highlights

```diff
-	const route: EdgeFn = defineRoute([opts.passTarget, "stop"], ({ state }) => {
+	const route: EdgeFn = defineRoute(
+		[opts.passTarget, "stop"],
+		({ state }) => {
 			...
-	});
+		},
+		{ readsData: false },
+	);
```

```diff
-	it("validateWorkflow reports zero errors on the definition", () => {
-		const errors = issues.filter((i) => i.severity === "error");
-		expect(errors).toEqual([]);
-	});
+	it("validateWorkflow reports zero issues on the definition", () => {
+		expect(issues).toEqual([]);
+	});
```

## Tests Added or Updated

- `tests/unit/spec-bug.contract.test.ts::validateWorkflow reports zero issues on the definition` — pins that the whole spec-bug definition is warning-free (would have caught this bug class in CI).
- `tests/unit/bug-routes.test.ts::bugConfirmRoute → does not carry the READS_DATA marker (reads folded state only)` — pins the marker correction directly.
- `tests/unit/bug-routes.test.ts::bugConfirmRoute → routes an approved decision to the pass target` / `halts with a structured note on decline` — behavior regression coverage for the touched route.

## Local Verification

- Reproduction (pre-fix): a throwaway vitest probe of `validateWorkflow(specBugWorkflow)` returned exactly the two reported `route-reads-unvalidated-data` warnings (stages `assess-confirm`, `verify-confirm`) — matching the report verbatim.
- Post-fix: `npm run typecheck` → clean; `npx vitest run` → **32 files / 348 tests passed**, including `tests/integration/spec-bug.confirm.test.ts`, `tests/integration/spec-bug.routing.test.ts`, and the strengthened contract test (zero issues).
- Manual check: the pre-fix probe re-run post-fix is covered by the contract test asserting `validateWorkflow` returns `[]`.

## Deviations from Assessment

None — the fix follows the assessment's **Preferred** remediation exactly. Scope stayed
within the assessment's listed files (`src/steps/bug-routes.ts`,
`tests/unit/spec-bug.contract.test.ts`, `tests/unit/bug-routes.test.ts`).

On the Open Question (whether to also convert `bugGuardRoute`, `bugConstCheckRoute`, and
`fixOutcomeRoute` to explicit `readsData: false`): kept **minimal** per the assessment's
framing — those routes are currently warning-free and converting them would enlarge the
diff without closing this bug. Recorded as a follow-up instead.

## Follow-ups

- Optional (from assessment Open Questions): convert the other state-only bug routes (`bugGuardRoute`, `bugConstCheckRoute`, `fixOutcomeRoute`) to explicit `{ readsData: false }` for convention consistency — currently warning-free only because their stages carry `outputSchema`.
- Consider the same zero-issues assertion sweep for any other workflow contract tests that filter to errors only (spec-build's contract test was checked: its definition is warning-free as the assessment notes).
