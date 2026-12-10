# Implementation Plan: Package Workflows as an rpiv-pi Extension

**Branch**: `003-package-as-rpiv-pi-extension` | **Date**: 2026-12-08 | **Spec**: [spec.md](specs/003-package-as-rpiv-pi-extension/spec.md)

**Input**: Feature specification from `specs/003-package-as-rpiv-pi-extension/spec.md`; recorded stack from `specs/003-package-as-rpiv-pi-extension/tech-stack.json` (typescript / node / vitest / package-lock — mandatory input, plan is written against this stack only).

## Summary

Turn the existing `rpiv-spec-kit-workflows` project into an installable pi package whose
extension entry point contributes the two existing workflows — `spec-build` (v2.0.0)
and `spec-bug` (v1.0.0) — as **built-in workflows** into the
`@juicesharp/rpiv-workflow` runtime registry.

Technical approach (validated against the runtime's own reference implementation in
`@juicesharp/rpiv-pi/extensions/rpiv-core/`):

1. Add a `pi.extensions` manifest entry in `package.json` pointing at a new thin
   extension entry `src/extension.ts` (default export, `(pi: ExtensionAPI) => void`).
2. The entry performs a **guarded, fire-and-forget dynamic import** of
   `@juicesharp/rpiv-workflow/startup` (the runner-free registrar entry, ~9 ms) and
   calls `registerBuiltInsProvider(thunk)` — so **no workflow definition is built at
   session start** (FR-005).
3. The lazy thunk dynamically imports the existing `specBuildWorkflow` /
   `specBugWorkflow` definitions and calls `registerBuiltIns([...])`, which lands them
   in the **lowest merge layer** (user/project overlays override by name, FR-004) and
   is **idempotent by name** (FR-010).
4. Failures are surfaced, never swallowed: registration-time errors log a prefixed
   warning; provider-thunk throws are recorded by the runtime and surfaced as load
   issues on first `/wf` (FR-006). A missing or API-incompatible runtime fails loudly
   with an actionable message naming the required range (FR-008).
5. Package metadata is completed: `private` removed, `pi-package`/`pi-extension`
   keywords, `@juicesharp/rpiv-workflow: ^2.16.0` declared as a runtime dependency,
   `files` limited to shipped source (FR-001, FR-009).

No workflow behavior, contract, version, stage graph, or existing test changes
(FR-007).

## Technical Context

**Language/Version**: TypeScript 5.7 (strict, `noEmit`, NodeNext ESM), Node.js >= 22 (LTS declared in `engines`)

**Primary Dependencies**: `@juicesharp/rpiv-workflow@^2.16.0` (workflow runtime — provides `defineWorkflow` DSL, `registerBuiltIns` / `registerBuiltInsProvider` on the `/startup` sub-entry, and the built-in registry); `typebox` (schema validation, host-supplied by pi); dev-only: vitest, eslint, prettier, typescript

**Storage**: N/A (runtime state lives in the pi environment's workflow registry; this feature adds no persistence)

**Testing**: vitest (`vitest run`) — unit tests for the registration module and extension entry, integration test against the real runtime registry via `__resetBuiltIns`; all existing suites must pass unchanged

**Target Platform**: pi coding-agent host (Node.js extension host, TS loaded via jiti); the entry must also work in a non-pi embedder of the same runtime that loads the package's workflows (spec edge case — the registration module itself must not require pi host pieces)

**Project Type**: library / pi extension package (module-based, ESM, single project)

**Performance Goals**: zero measurable session-startup cost — the extension entry's static import graph must not pull the runtime barrel or runner (SC-003); everything runtime-facing is behind dynamic imports

**Constraints**: registration must be idempotent and merge-layer-correct (built-ins are the lowest layer); build-once-per-session memoization is provided by the runtime's provider flush latch; failure paths must warn, never crash startup

**Scale/Scope**: 2 workflows registered, 1 new source module pair (`extension.ts` + registration helper), package manifest changes, docs; no restructuring of `src/schemas|steps|workflows`

## Constitution Check

_GATE: Must pass before Phase 0 research. Re-check after Phase 1 design._

Constitution v1.1.0 (`.specify/memory/constitution.md`):

- **I. Simplicity First** — PASS. Two new files (entry + guarded registration helper); no new abstractions. The plan composes the runtime's existing `registerBuiltInsProvider`/`registerBuiltIns` APIs rather than inventing a registration path (spec Assumptions mandate this).
- **II. Test-First (NON-NEGOTIABLE)** — PASS (ordered in tasks). Tests for the registration contract (happy path, missing runtime, incompatible runtime, double registration, lazy-build-once) are written and failing before implementation; one integration test exercises entry → registry end-to-end. No existing test is modified.
- **III. Explicit Contracts** — PASS. The bundle contract (which workflows, names, versions) and the extension-entry contract are documented in `contracts/`; the entry's failure inputs (absent registrar, thunk throw) are declared and tested. No ambient state: the entry reads only the runtime registry API.
- **IV. Observability & Determinism** — PASS. Warnings are prefixed `[rpiv-spec-kit-workflows]` and machine-findable; provider-thunk failures are recorded by the runtime (`drainBuiltInProviderErrors` → load issues), never silently swallowed. Tests use the runtime's `__resetBuiltIns` for deterministic state.
- **V. Versioning & Backward Compatibility** — PASS. Package gains a MINOR bump (1.0.0 → 1.1.0: additive capability, no interface change). Runtime dependency declared as `^2.16.0` (the version whose `/startup` registrar surface this feature was built and tested against); workflow versions `2.0.0` / `1.0.0` unchanged. Incompatible runtime → loud actionable failure, not silent drift.
- **VI. Composability & Reuse** — PASS. Reuses the runtime's built-in contribution mechanism (documented precedent: `@juicesharp/rpiv-pi`'s `register-built-in-workflows.ts`); no copy of registration logic.
- **VII. Spec-Kit Skill Independence** — PASS. `.pi/prompts/` is untouched by this feature.
- **TypeScript Standards** — PASS. `strict` already on; new code uses `ExtensionAPI` type from the peer dep, no `any`, `unknown` + narrowing for error paths; ESM consistent with existing layout.

**Post-Phase-1 re-check**: PASS — see Complexity Tracking (no violations recorded; design adds no unjustified abstraction).

## Project Structure

### Documentation (this feature)

```text
specs/003-package-as-rpiv-pi-extension/
├── plan.md              # This file
├── research.md          # Phase 0 output
├── data-model.md        # Phase 1 output
├── quickstart.md        # Phase 1 output
├── contracts/           # Phase 1 output
│   ├── extension-entry.md
│   └── package-manifest.md
├── spec.md
├── tech-stack.json
└── tasks.md             # Phase 2 output (/speckit.tasks — NOT created here)
```

### Source Code (repository root)

```text
src/
├── extension.ts             # NEW — pi extension entry (default export); wires
│                            #   guarded lazy registration, owns warning surface
├── register-built-ins.ts    # NEW — guarded lazy registration of the bundle:
│                            #   dynamic import of rpiv-workflow/startup,
│                            #   registrar feature-check, registerBuiltInsProvider
├── schemas/                 # UNCHANGED (bug-verdict, run-guard, standard,
│                            #   tech-stack, verdict)
├── steps/                   # UNCHANGED (13 modules)
└── workflows/
    ├── spec-build.ts        # UNCHANGED — exports specBuildWorkflow (2.0.0)
    └── spec-bug.ts          # UNCHANGED — exports specBugWorkflow (1.0.0)

tests/
├── unit/
│   ├── register-built-ins.test.ts   # NEW — contract + failure + idempotency
│   └── extension.test.ts            # NEW — entry default-export behavior
├── integration/
│   └── extension-built-ins.test.ts  # NEW — entry → real registry, both
│                                    #   workflows discoverable, build-once
└── (all existing tests)             # UNCHANGED — must pass (FR-007)

package.json                 # CHANGED — identity/manifest (see
                             #   contracts/package-manifest.md)
README.md                    # CHANGED — install, registered workflows,
                             #   override behavior (FR-009; docs/spec-build.md
                             #   and docs/spec-bug.md unchanged)
tsconfig.json                # UNCHANGED (src/** already covered)
```

**Structure Decision**: Single-project layout retained (Option 1 of the template,
realized). New files sit beside the existing `src/` module graph; no build step is
introduced — pi loads TypeScript directly (jiti), matching how
`@juicesharp/rpiv-workflow` and `@juicesharp/rpiv-pi` ship `.ts` extension entries.

## Key Design Decisions

1. **Registrar entry, not barrel.** The entry imports only
   `@juicesharp/rpiv-workflow/startup` (registrars, ~9 ms, no DSL/runner) at load
   time; the workflow definitions (which import the full barrel DSL) are built inside
   the lazy provider thunk. This is the runtime-documented startup-safe pattern
   (`docs/embedding.md`) and is what makes SC-003 hold.
2. **Dynamic import + guard, mirroring rpiv-pi's reference implementation.** A static
   import of the runtime in the entry would make the whole extension fail to load when
   the runtime is absent/incompatible. The helper therefore does
   `await import("@juicesharp/rpiv-workflow/startup")` inside try/catch:
   - module absent → warn: runtime not installed, workflows unavailable;
   - `registerBuiltInsProvider`/`registerBuiltIns` missing from the namespace → warn
     with the required range `^2.16.0` (loud, actionable — FR-008 edge case);
   - any other throw → re-throw into the entry's warning surface (genuine bugs
     surface, per the reference implementation's posture).
3. **Lazy build-once via `registerBuiltInsProvider`.** The runtime flushes providers on
   first `loadWorkflows` (first `/wf`) and memoizes; the thunk builds both definitions
   once and calls `registerBuiltIns([specBuildWorkflow, specBugWorkflow])`. Satisfies
   FR-005 and US3 scenario 3 without any project-side caching code.
4. **Failure isolation (FR-006).** The entry runs registration fire-and-forget with a
   `.catch` that logs `[rpiv-spec-kit-workflows] ...` — session startup and other
   extensions are unaffected. Thunk-time throws are recorded by the runtime's provider
   registry and surfaced as load issues by `loadWorkflows`; the entry does not add its
   own second channel.
5. **Idempotency (FR-010) is inherited, and tested.** `registerBuiltIns` replaces by
   name and the registry is anchored on `Symbol.for` global slots, so multi-scope
   loads and duplicate module copies converge to one entry per name. A unit test
   registers twice and asserts one entry per name; no project-side dedup logic.
6. **Non-pi embedder friendliness (spec edge case).** `register-built-ins.ts` imports
   nothing from pi host packages; only `extension.ts` touches `ExtensionAPI` (type-only
   import). The registration helper is independently testable and embeddable.
7. **Package manifest** (details in `contracts/package-manifest.md`): drop
   `private`, add `pi.extensions: ["./src/extension.ts"]`, add `pi-package` /
   `pi-extension` keywords, promote `@juicesharp/rpiv-workflow` from devDependency to
   `dependencies: ^2.16.0`, declare `typebox` and `@earendil-works/pi-coding-agent` as
   `peerDependencies` (host-supplied, mirroring rpiv-workflow/rpiv-pi practice), add a
   `files` allowlist, bump version to 1.1.0.

## Complexity Tracking

> No Constitution Check violations — section intentionally left without entries.

| Violation | Why Needed | Simpler Alternative Rejected Because |
| --------- | ---------- | ------------------------------------ |
| (none)    | —          | —                                    |
