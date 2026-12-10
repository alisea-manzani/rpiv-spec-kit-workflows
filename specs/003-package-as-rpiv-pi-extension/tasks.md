---
description: "Task list for Package Workflows as an rpiv-pi Extension"
---

# Tasks: Package Workflows as an rpiv-pi Extension

**Input**: Design documents from `/specs/003-package-as-rpiv-pi-extension/`

**Prerequisites**: plan.md (required), spec.md (required for user stories), research.md, data-model.md, contracts/, quickstart.md

**Tests**: INCLUDED — Constitution II (Test-First) is non-negotiable per spec Assumptions: "the registration behavior ships with unit/integration tests". New tests MUST be written and failing before their implementation; no existing test is modified (FR-007).

**Organization**: Tasks are grouped by user story to enable independent implementation and testing of each story.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: Which user story this task belongs to (US1, US2, US3)
- Exact file paths included in descriptions

## Path Conventions

Single-project repository root: `src/`, `tests/unit/`, `tests/integration/`, `package.json`, `README.md` (per plan.md Project Structure).

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Green baseline and validation environment, so the "unchanged tests" and manual-scenario gates have a reference point.

- [x] T001 Establish a green baseline on branch `003-package-as-rpiv-pi-extension` using the `scripts` in package.json: run `npm ci`, `npm run typecheck`, `npm run lint`, `npm test` and confirm all pass before any feature work (FR-007 anchor for "existing tests pass unchanged")
- [x] T002 [P] Prepare the scratch pi environment required by the Prerequisites section of specs/003-package-as-rpiv-pi-extension/quickstart.md: a second pi environment (or fresh scratch profile) **without** this package installed, plus `pi` on PATH for manual scenarios A–F

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Package-manifest changes (contracts/package-manifest.md) that every user story depends on. No user story code can ship installably until the manifest is correct.

- [x] T003 Update `package.json` dependency placement per contracts/package-manifest.md M3 (FR-008): promote `@juicesharp/rpiv-workflow` from `devDependencies` to `dependencies` at `^2.16.0` (remove the dev copy); add `peerDependencies` `typebox: "*"` and `@earendil-works/pi-coding-agent: "*"` (host-supplied, mirroring rpiv-workflow practice); leave all other devDependencies unchanged
- [x] T004 Update `package.json` identity and packaging metadata per contracts/package-manifest.md M1/M2 (keywords)/M4/M5 (FR-001): remove `private`, bump `version` 1.0.0 → 1.1.0, update `description` to state it registers `spec-build` + `spec-bug` as pi built-ins, add keywords `pi-package` and `pi-extension` (plus existing intent per contract), add `files: ["src/", "docs/", "README.md"]`; keep `type: "module"`, `engines.node: ">=22"`, and all `scripts` unchanged

**Checkpoint**: Manifest declares installability, runtime range, and shipped surface — user story work can now begin.

---

## Phase 3: User Story 1 — Install the package and get both workflows (Priority: P1) 🎯 MVP

**Goal**: A pi user installs the package and both `spec-build` (v2.0.0) and `spec-bug` (v1.0.0) appear as built-in workflows, discoverable and triggerable with zero configuration (FR-002, FR-003, FR-004, FR-010).

**Independent Test**: Install the packaged project into the scratch pi environment (T002), start a session, list workflows — both appear; without the package neither appears (quickstart.md Scenario A).

### Tests for User Story 1 (write FIRST, must FAIL) ⚠️

- [x] T005 [P] [US1] Write failing unit tests for the extension entry in tests/unit/extension.test.ts: default export exists with signature `(pi: ExtensionAPI) => void`, returns synchronously without awaiting, triggers guarded registration, and never throws — every failure path resolves to a `[rpiv-spec-kit-workflows]`-prefixed warning per contracts/extension-entry.md C1/C3-c and data-model.md "Extension Entry" failure modes (FR-006)
- [x] T006 [P] [US1] Write failing unit tests for the registration helper in tests/unit/register-built-ins.test.ts per contracts/extension-entry.md C2/C3 and data-model.md "Validation & Error taxonomy": (a) happy path calls `registerBuiltInsProvider` with a thunk after dynamic-importing `@juicesharp/rpiv-workflow/startup`; (b) module-not-found → resolve as no-op with warning naming install guidance (C3-a); (c) registrar feature-check missing (`registerBuiltInsProvider`/`registerBuiltIns` not functions) → throw naming required range `^2.16.0` (C3-b, FR-008); (d) other import errors re-throw; (e) double registration is idempotent — one entry per name, no duplicate error (FR-010, data-model.md "Built-in Registry Slot")
- [x] T007 [P] [US1] Write failing integration test in tests/integration/extension-built-ins.test.ts against the real runtime registry (reset via `__resetBuiltIns`): invoke the entry, flush providers, and assert `spec-build` and `spec-bug` both appear as built-ins with their existing definition objects by reference and names/versions exactly per data-model.md `Workflow Bundle` — `Workflow Bundle.workflows[0].name` = `"spec-build"` (sourced from `WORKFLOW_NAME`, version `2.0.0` from `SPEC_BUILD_WORKFLOW_VERSION`) and `Workflow Bundle.workflows[1].name` = `"spec-bug"` (sourced from `SPEC_BUG_WORKFLOW_NAME`, version `1.0.0` from `SPEC_BUG_WORKFLOW_VERSION`); a second entry load adds no duplicates (FR-010)

### Implementation for User Story 1

- [x] T008 [US1] Create src/register-built-ins.ts implementing `registerBuiltInWorkflows(): Promise<void>` per contracts/extension-entry.md C2: dynamic `import("@juicesharp/rpiv-workflow/startup")` in try/catch (no static runtime import anywhere in the load graph), module-not-found guard → warning no-op (C3-a), feature-check both registrars → throw naming `^2.16.0` (C3-b), then `registerBuiltInsProvider(thunk)` whose thunk dynamically imports `./workflows/spec-build.js` and `./workflows/spec-bug.js` and calls `registerBuiltIns([specBuildWorkflow, specBugWorkflow])`. The bundle registers the existing definition objects by reference — no cloning/wrapping/mutation — and its contents satisfy data-model.md `Workflow Bundle` validation rules (length exactly 2; each entry's name non-empty and unique within the bundle; `Workflow Bundle.workflows[0].name`/`workflows[1].name` and their versions read from the existing `WORKFLOW_NAME`/`SPEC_BUG_WORKFLOW_NAME`/`*_VERSION` exports — no second hardcoded copy, per contracts/extension-entry.md C5). Module imports nothing from pi host packages (non-pi embedder edge case). Make T006 pass
- [x] T009 [US1] Create src/extension.ts per contracts/extension-entry.md C1: default export `registerSpecBuildExtensions(_pi: ExtensionAPI): void` with type-only import of `ExtensionAPI` from `@earendil-works/pi-coding-agent`; invoke `registerBuiltInWorkflows()` fire-and-forget with a `.catch` logging a `[rpiv-spec-kit-workflows]`-prefixed warning (C3-c, mirroring rpiv-core's `logRegistrationFailure` posture); register no pi commands/tools/events; never throw out of the entry per data-model.md "Extension Entry" failure modes. Make T005 pass (depends on T008)
- [x] T010 [US1] Add the pi manifest entry to `package.json`: `"pi": { "extensions": ["./src/extension.ts"] }` per contracts/package-manifest.md M2 (FR-002) — path is package-root-relative; jiti loads TS directly, no build step
- [x] T011 [US1] Run the quality gates: `npm run typecheck`, `npm run lint`, `npm test` — all green including T005–T007; verify every pre-existing test file is byte-identical to the branch point (FR-007, SC-002)

**Checkpoint**: US1 complete — install the tarball (quickstart Scenario A) and both workflows are listed and triggerable; MVP is demonstrable.

---

## Phase 4: User Story 2 — Local overlay still wins over built-ins (Priority: P2)

**Goal**: Built-ins land in the lowest merge layer so user/project definitions of the same name shadow them; with no overlay, built-ins appear under their own names with declared versions (FR-004, SC-004).

**Independent Test**: Install the package, add a local workflow named `spec-build` with a marker, trigger it — the local version runs; with no overlay the built-in lists with its declared version (quickstart.md Scenario C).

### Tests for User Story 2 (write FIRST, must FAIL) ⚠️

- [x] T012 [P] [US2] Extend tests/integration/extension-built-ins.test.ts (after T007's cases pass): assert that after the provider flush the built-ins are surface-visible under their own names with their declared versions — `Workflow Bundle.workflows[0].version` = `"2.0.0"` and `Workflow Bundle.workflows[1].version` = `"1.0.0"` per data-model.md `Workflow Bundle` (versions declared in the definitions' descriptions) — and that a same-name registration by a higher merge layer replaces (not duplicates) the built-in entry, exercising the runtime's replace-by-name semantics via `__resetBuiltIns` + re-register (FR-004, SC-004)

### Validation for User Story 2

- [x] T013 [US2] Manually validate quickstart.md Scenario C in the scratch pi environment: with the package installed, add a user- or project-level workflow definition named `spec-build` carrying a trivial marker; trigger `spec-build` and confirm the local definition runs and the built-in is shadowed; remove the overlay and confirm the built-in appears with its declared version (depends on T012)

**Checkpoint**: US2 complete — override path preserved; no packaged behavior can lock users out of local customization.

---

## Phase 5: User Story 3 — Session startup stays fast and failures never brick the session (Priority: P3)

**Goal**: No workflow definition is built at session start; definitions are built at most once per session; registration-time failures surface as prefixed warnings while the session and other extensions load normally (FR-005, FR-006, SC-003, SC-005).

**Independent Test**: Time session startup with/without the package; simulate a registration-time failure and confirm the session starts with a visible warning (quickstart.md Scenario D).

### Tests for User Story 3 (write FIRST, must FAIL) ⚠️

- [x] T014 [P] [US3] Add integration cases to tests/integration/extension-built-ins.test.ts: (a) build-once-per-session — a second provider flush does not rebuild definitions (definition object identity is stable across flushes, FR-005, US3 acceptance 3); (b) failure containment — register a throwing provider thunk against the real registrar (with `__resetBuiltIns`), flush, and assert the error is recorded (`drainBuiltInProviderErrors` / load issue surfaced by `loadWorkflows`), the registry degrades without throwing, and other built-ins are unaffected where possible (FR-006, SC-005, data-model.md "Built-in Registry Slot" failure containment)

### Validation for User Story 3

- [x] T015 [US3] Audit the entry's static import graph in src/extension.ts and src/register-built-ins.ts: confirm no static import of the runtime barrel, DSL, or runner exists (only type-only pi import and dynamic `import("@juicesharp/rpiv-workflow/startup")`); fix the sources if the audit finds a violation (SC-003; quickstart Scenario D inspection step)
- [x] T016 [US3] Manually validate quickstart.md Scenario D: open sessions with and without the package and confirm no perceptible startup delay and no definitions built at start; simulate a registration-time failure (incompatible stub or test-harness throw) and confirm the session starts 100% of the time, a `[rpiv-spec-kit-workflows]` warning names the failure, other extensions load, and first `/wf` surfaces provider failures as load issues (depends on T014, T015)

**Checkpoint**: All user stories independently functional.

---

## Phase 6: Polish & Cross-Cutting Concerns

- [x] T017 [P] Update README.md per contracts/package-manifest.md M6 (FR-009, SC-006): install methods (local path / git URL / private registry — public npm publishing out of scope), the two registered workflows with names and declared versions (2.0.0 / 1.0.0), the lazy first-`/wf` build behavior, the override behavior (user/project definitions of the same name shadow the built-ins), and the runtime requirement (`@juicesharp/rpiv-workflow >=2.16.0` via rpiv-pi or standalone); docs/spec-build.md and docs/spec-bug.md remain unchanged
- [x] T018 [P] Run every automated gate one final time: `npm run typecheck`, `npm run lint`, `npm test` all green with the final manifest and sources (contracts/package-manifest.md M7 invariant)
- [x] T019 Validate packaging end-to-end: `npm pack` → install the tarball into the scratch pi environment (T002) and run quickstart.md Scenarios A–F to completion, including the two-scope idempotency check (Scenario E) and docs-only onboarding check (Scenario F); confirm the `files` allowlist excludes `specs/`, `tests/`, `.pi/`, `.specify/`, `.rpiv/` from the install surface (M4/M7)

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: No dependencies — T001 and T002 run in parallel
- **Foundational (Phase 2)**: Depends on Setup; T003 → T004 (same file `package.json`, sequential); BLOCKS all user stories
- **User Stories (Phase 3–5)**: All depend on Phase 2 completion
  - US1 (Phase 3) has no dependency on other stories
  - US2 (Phase 4) reuses US1's integration test file (T012 after T007) — start after US1's tests land
  - US3 (Phase 5) reuses US1's integration test file (T014 after T007) — start after US1's tests land
  - Practically: US1 first (it owns the new modules), then US2 and US3 in parallel
- **Polish (Phase 6)**: T017 can start once US1 lands; T018/T019 depend on all stories being complete

### User Story Dependencies

- **US1 (P1)**: After Foundational — no story dependencies
- **US2 (P2)**: After Foundational + US1's integration harness (T007); independently testable via Scenario C
- **US3 (P3)**: After Foundational + US1's integration harness (T007); independently testable via Scenario D

### Within Each User Story

- Tests (T005–T007, T012, T014) MUST be written and FAIL before implementation
- Implementation order in US1: registration helper (T008) → entry (T009, imports T008) → manifest wiring (T010) → gates (T011)
- Story complete before moving to the next priority where file overlap exists

### Parallel Opportunities

- T001 ∥ T002 (baseline vs. environment prep)
- T005 ∥ T006 ∥ T007 (three distinct test files)
- T012 ∥ T014 (both extend the same integration file only after T007 — sequence them or split cases carefully; they touch one file, so treat as sequential in practice)
- T017 ∥ T018 (README edit vs. gate run)
- US2 and US3 validation tasks can run concurrently once US1's tests land

---

## Parallel Example: User Story 1

```bash
# Launch all failing tests for US1 together (distinct files):
Task: "Write failing unit tests for the extension entry in tests/unit/extension.test.ts"        # T005
Task: "Write failing unit tests for the registration helper in tests/unit/register-built-ins.test.ts"  # T006
Task: "Write failing integration test in tests/integration/extension-built-ins.test.ts"         # T007
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Complete Phase 1: Setup (baseline + scratch environment)
2. Complete Phase 2: Foundational (manifest — blocks installability)
3. Complete Phase 3: User Story 1 (tests first, then entry + helper + wiring)
4. **STOP and VALIDATE**: quickstart Scenario A — install tarball, both workflows listed
5. This alone delivers the feature's core value (SC-001)

### Incremental Delivery

1. Setup + Foundational → package is installable in principle
2. - US1 → both workflows register as built-ins (MVP — demo)
3. - US2 → override behavior verified (team-adoption safety)
4. - US3 → startup-cost and failure-containment guarantees verified (production robustness)
5. - Polish → documented, packed, quickstart-validated release candidate (v1.1.0)

---

## Notes

- [P] tasks = different files, no incomplete dependencies
- FR-007 is a hard invariant: zero changes to existing tests, workflows, schemas, or steps — verify at T011, T018
- Test-first (Constitution II): every implementation task lists the failing tests it must make pass
- Constraint citations reference data-model.md as canonical; tasks narrow rather than restate rules
- Commit after each task or logical group; stop at any checkpoint to validate independently
