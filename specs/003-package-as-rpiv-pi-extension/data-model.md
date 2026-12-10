# Phase 1 Data Model: Package Workflows as an rpiv-pi Extension

Entities from the spec's Key Entities section, grounded in the runtime's actual
surfaces (`@juicesharp/rpiv-workflow@2.16.0`). This feature introduces **no persisted
state** — all "storage" is in-process runtime registry state.

## Entity: Workflow Bundle

The set of workflows the package contributes. A plain exported constant — the only
new data structure in the feature.

| Field                                            | Type                      | Value               | Source of truth               |
| ------------------------------------------------ | ------------------------- | ------------------- | ----------------------------- |
| `workflows[0]`                                   | `Workflow` (runtime type) | `specBuildWorkflow` | `src/workflows/spec-build.ts` |
| `workflows[0].name`                              | `string`                  | `"spec-build"`      | `WORKFLOW_NAME` (guard.ts)    |
| `workflows[0].version` (declared in description) | semver string             | `"2.0.0"`           | `SPEC_BUILD_WORKFLOW_VERSION` |
| `workflows[1]`                                   | `Workflow`                | `specBugWorkflow`   | `src/workflows/spec-bug.ts`   |
| `workflows[1].name`                              | `string`                  | `"spec-bug"`        | `SPEC_BUG_WORKFLOW_NAME`      |
| `workflows[1].version` (declared in description) | semver string             | `"1.0.0"`           | `SPEC_BUG_WORKFLOW_VERSION`   |

**Validation rules**: bundle length is exactly 2; each entry's `name` is non-empty and
unique within the bundle. The bundle registers _existing definition objects_ — it MUST
NOT clone, wrap, or mutate them (FR-007).

**Relationships**: the bundle is consumed once by the lazy provider thunk and handed
whole to `registerBuiltIns(...)`.

## Entity: Extension Entry

The package's load-time surface into a pi session (`src/extension.ts`).

| Aspect        | Contract                                                                                                                                                 |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Shape         | default export `(pi: ExtensionAPI) => void` — synchronous return, no awaited work on the load path                                                       |
| Owns          | registration timing (delegates laziness to the provider), failure reporting (prefixed warning log)                                                       |
| Owns NOT      | any workflow behavior; any pi command/tool registration                                                                                                  |
| Input         | pi `ExtensionAPI` (accepted, currently unused beyond signature — registration is runtime-registry-based, not pi-API-based)                               |
| Failure modes | runtime absent → warn; registrar surface missing → warn naming `^2.16.0`; unexpected registration throw → warn; none of these may throw out of the entry |

**State transitions**: none (stateless entry; the fire-and-forget registration task
completes asynchronously and is memoized by the runtime).

## Entity: Built-in Registry Slot

The runtime's process-wide built-in registry — **not owned by this project**; the
bundle lands in it via the runtime API.

| Property            | Behavior (runtime-guaranteed, tested here)                                                                                                                         |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Merge layer         | Lowest layer; user-level and project-level definitions of the same name override (FR-004, SC-004)                                                                  |
| Idempotency         | `registerBuiltIns` replaces by `Workflow.name` — re-registration (multi-scope install, `/reload`) yields one entry per name, no duplicate error (FR-010)           |
| Cross-copy safety   | Registry anchored on `Symbol.for` global slot — duplicate module loads share one registry                                                                          |
| Laziness            | `registerBuiltInsProvider` thunk runs once on first flush (`loadWorkflows` / first `/wf`), then memoized (FR-005, US3-3)                                           |
| Failure containment | Throwing provider is recorded (`drainBuiltInProviderErrors`) and surfaced by `loadWorkflows` as a load issue; registry degrades, session survives (FR-006, SC-005) |

## Validation & Error taxonomy (entry-level)

| Condition                                                  | Detection                                                                                                   | Outcome                                                                                                                                      |
| ---------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Runtime module absent                                      | `import("@juicesharp/rpiv-workflow/startup")` rejects with module-not-found                                 | Warning: runtime not installed; workflows unavailable. No crash.                                                                             |
| Runtime present but registrar surface missing/incompatible | Feature check: `typeof registerBuiltInsProvider !== "function" \|\| typeof registerBuiltIns !== "function"` | Warning naming required range `^2.16.0` — loud + actionable (FR-008). No crash.                                                              |
| Any other registration-time error                          | catch-all in the entry's `.catch`                                                                           | Warning with `[rpiv-spec-kit-workflows]` prefix + error. Session and other extensions unaffected.                                            |
| Provider thunk throws at first `/wf`                       | Runtime provider registry records the error                                                                 | Surfaced by `loadWorkflows` as a load issue; other built-ins from the package unaffected where possible (runtime partial-registry behavior). |
