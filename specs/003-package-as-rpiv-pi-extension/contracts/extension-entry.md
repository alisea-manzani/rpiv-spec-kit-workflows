# Contract: Extension Entry (`src/extension.ts` + `src/register-built-ins.ts`)

Public contract of the feature's only new code surface. Consumers: the pi host
(extension loader) and, transitively, the `@juicesharp/rpiv-workflow` runtime registry.

## C1 — Extension entry default export

```ts
// src/extension.ts
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent"; // type-only

export default function registerSpecBuildExtensions(_pi: ExtensionAPI): void;
```

- **Synchronous**: returns `void` immediately; registration proceeds as a
  fire-and-forget async task. The host load path never awaits runtime imports.
- **Never throws**: every failure path resolves to a warning log (C3), per FR-006 /
  SC-005.
- **No side effects beyond registration**: the entry registers no pi commands,
  tools, flags, or event handlers.

## C2 — Guarded lazy registration (`src/register-built-ins.ts`)

```ts
export async function registerBuiltInWorkflows(): Promise<void>;
```

Behavior, in order:

1. `await import("@juicesharp/rpiv-workflow/startup")` — the runner-free registrar
   entry. **No static import** of the runtime anywhere in the entry's load graph
   (startup-cost and absent-runtime requirements).
2. Module-not-found → resolve as a documented no-op **with warning** (C3-a). Any
   other import error → re-throw (genuine bugs surface).
3. Feature-check the namespace: both `registerBuiltInsProvider` and `registerBuiltIns`
   must be functions. Missing → throw an `Error` whose message names the required
   range (`@juicesharp/rpiv-workflow ^2.16.0`) and the incompatibility (C3-b) —
   loud, actionable, per FR-008.
4. `registerBuiltInsProvider(thunk)` where the thunk:
   - dynamically imports `./workflows/spec-build.js` and `./workflows/spec-bug.js`
     (definitions built here, first-need only — FR-005),
   - calls `registerBuiltIns([specBuildWorkflow, specBugWorkflow])`.
5. The module imports **nothing** from pi host packages (non-pi embedder edge case).

## C3 — Warning surface

All warnings are `console.error`-style logs prefixed `[rpiv-spec-kit-workflows]`:

- **(a) Runtime absent**: "…rpiv-workflow runtime not found — `spec-build` and
  `spec-bug` are unavailable. Install `@juicesharp/rpiv-workflow` (>=2.16.0)."
- **(b) Incompatible runtime**: "…incompatible rpiv-workflow runtime — requires
  ^2.16.0 (registrar API missing). …" + detected detail.
- **(c) Unexpected failure**: label + error, mirroring rpiv-core's
  `logRegistrationFailure` posture.

Provider-thunk failures are **not** double-reported here: the runtime records and
surfaces them as load issues (runtime contract, `built-ins.ts`).

## C4 — Inherited runtime guarantees (verified, not reimplemented)

| Guarantee                                                                          | FR             | Verified by                                                                                        |
| ---------------------------------------------------------------------------------- | -------------- | -------------------------------------------------------------------------------------------------- |
| Built-ins are the lowest merge layer; overlays win by name                         | FR-004, SC-004 | runtime `loadWorkflows` layering (documented); integration test asserts bundle present after flush |
| Idempotent registration by name; multi-scope safe                                  | FR-010         | unit test: register twice → one entry per name                                                     |
| Build-once-per-session (flush memoization)                                         | FR-005, US3-3  | integration test: second flush does not rebuild (definition identity stable)                       |
| Throwing provider degrades registry, surfaces load issue, never crashes `/wf` load | FR-006, SC-005 | unit test with throwing thunk against real registrar + reset                                       |

## C5 — Bundle invariants

- Exactly two workflows: `spec-build` (definition unchanged, v2.0.0 declared) and
  `spec-bug` (unchanged, v1.0.0 declared).
- Definitions are registered **by reference** — no cloning, wrapping, mutation, or
  re-declaration (FR-007, SC-002).
- Names/versions are read from the existing exports (`WORKFLOW_NAME`,
  `SPEC_BUG_WORKFLOW_NAME`, `*_VERSION` constants) — the bundle hardcodes no second
  copy of either string.
