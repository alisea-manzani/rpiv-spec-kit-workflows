# Phase 0 Research: Package Workflows as an rpiv-pi Extension

All Technical Context unknowns resolved — no NEEDS CLARIFICATION items remained
(recorded stack in `tech-stack.json` is high-confidence and fully observable from the
repo). Findings below are grounded in the installed runtime
(`@juicesharp/rpiv-workflow@2.16.0`), the runtime's own docs, and the reference
sibling implementation shipped by `@juicesharp/rpiv-pi@2.16.0`.

## R1 — How sibling packages contribute built-in workflows

- **Decision**: Use `registerBuiltInsProvider` + `registerBuiltIns` from
  `@juicesharp/rpiv-workflow/startup`.
- **Rationale**: `built-ins.ts` documents this as the programmatic built-in registry
  for sibling packages ("Packages like `@juicesharp/rpiv-pi` opt in by calling
  `registerBuiltIns(...)` from their extension entry point"). The registry lands in
  the **lowest merge layer** — user/project overlays override by name (FR-004) — and
  `registerBuiltIns` is idempotent on `Workflow.name` (FR-010). The registry is
  anchored on `Symbol.for` global slots, so duplicate module loads (pi loads
  rpiv-workflow both for itself and via cross-package resolution) share one
  process-wide registry.
- **Alternatives considered**:
  - Custom registration path / own registry — rejected: spec Assumptions mandate the
    runtime's mechanism; a parallel registry would bypass merge-layer rules.
  - Static `registerBuiltIns([...])` at load — rejected: builds definitions at
    session start, violating FR-005/SC-003.

## R2 — Keep session startup fast (FR-005, SC-003)

- **Decision**: Two-level laziness, exactly as the runtime documents
  (`docs/embedding.md`): (a) the extension entry's only load-time runtime edge is a
  **dynamic** `import("@juicesharp/rpiv-workflow/startup")` (registrars only, ~9 ms,
  no DSL/runner); (b) definitions are built inside a `registerBuiltInsProvider` thunk
  that the runtime flushes once on first `loadWorkflows` (first `/wf`) and memoizes.
- **Rationale**: `startup.ts` exports only registrars; the barrel `index.ts` and
  runner (~530 ms) stay off the startup path. Build-once-per-session is provided by
  the provider flush latch — no project-side cache needed.
- **Alternatives considered**: eager build at extension load (violates SC-003);
  project-side memoization (duplicates runtime behavior — Constitution VI).

## R3 — Failure reporting without bricking the session (FR-006)

- **Decision**: The entry runs registration fire-and-forget with a `.catch` that logs
  a `[rpiv-spec-kit-workflows]`-prefixed warning; thunk-time throws are handled by the
  runtime's provider registry `onError` (recorded, drained by `loadWorkflows` into
  load issues). The entry adds no second error channel for thunk failures.
- **Rationale**: `built-ins.ts` guarantees `loadWorkflows` never throws on a bad
  provider — it degrades to a partial registry and surfaces the failure as a
  `LoadIssue`. The rpiv-pi reference uses the same posture (`logRegistrationFailure`,
  swallow per-step so other registrars still run).
- **Alternatives considered**: re-throwing from the extension default export —
  rejected: risks taking down session startup (US3 acceptance 2 forbids).

## R4 — Incompatible/absent runtime must fail loudly (FR-008, edge cases)

- **Decision**: Declare `@juicesharp/rpiv-workflow: ^2.16.0` in `dependencies`. At
  load, dynamic-import the `/startup` entry inside try/catch and **feature-check**
  `registerBuiltInsProvider` and `registerBuiltIns`; on absence, warn with an
  actionable message naming the required range. Module-not-found → warn that the
  runtime is absent. Any other throw re-thrown into the entry's warning surface.
- **Rationale**: The runtime does not export a version constant from `/startup`, so
  feature detection of the registrar surface is the load-time mechanism; the declared
  semver range covers install-time resolution. This mirrors rpiv-pi's
  `isModuleNotFound` guard (absent sibling = no-op with guidance; genuine bugs
  re-thrown).
- **Alternatives considered**: importing the runtime's package.json for a version
  compare — rejected: not exposed via the exports map; fragile. Pinning an exact
  version — rejected: FR-008 asks for a compatible range.

## R5 — Package identity and pi manifest (FR-001, FR-009)

- **Decision**: Keep name `rpiv-spec-kit-workflows`; remove `private`; add
  `"pi": { "extensions": ["./src/extension.ts"] }`; add `pi-package` /
  `pi-extension` keywords; add a `files` allowlist (`src/`, `docs/`, README); bump
  version 1.0.0 → 1.1.0 (MINOR — additive). Document install + override behavior in
  README.
- **Rationale**: pi discovers packages via the `pi-package` keyword and the
  `pi.extensions` manifest field (pi docs `packages.md`); rpiv-workflow and rpiv-pi
  ship `.ts` entries the same way (jiti loads TS at runtime — no build step).
- **Alternatives considered**: compiled `dist/` entry — rejected: both reference
  packages ship TypeScript directly; a build step would add complexity with no
  present need (Constitution I).

## R6 — Dependency placement (typebox, pi host)

- **Decision**: `@juicesharp/rpiv-workflow` → `dependencies` (pi installs package
  deps on install; FR-008 requires the declaration). `typebox` and
  `@earendil-works/pi-coding-agent` → `peerDependencies: "*"` (host-supplied to
  extensions; matches rpiv-workflow's own peer declarations).
- **Rationale**: `src/schemas/*` import typebox at runtime; pi supplies typebox, but
  declaring the peer makes the requirement explicit (Constitution III) without
  duplicating a host copy.
- **Alternatives considered**: bundling/vendoring the runtime — rejected by spec
  Assumptions ("does not bundle or vendor the host").

## R7 — Testing strategy under test-first (Constitution II)

- **Decision**: Unit tests for `register-built-ins.ts` (mock the `/startup` import:
  happy path registers a provider; absent module warns; missing registrars warn with
  the range; unexpected throw propagates; double registration is idempotent) and for
  `extension.ts` (default export triggers guarded registration, warns without
  crashing). One integration test loads the entry against the **real** registry
  (reset via `__resetBuiltIns`), asserts both workflows (`spec-build`, `spec-bug`)
  appear after flush with unchanged names/versions, and that a second load adds no
  duplicates. All existing suites run unchanged.
- **Rationale**: FR-007 demands zero behavioral change to existing tests; the new
  surface is small enough that contract-level mocks plus one real-registry integration
  test give full coverage of FR-002/004/005/006/010.
- **Alternatives considered**: e2e through a real pi session — deferred to the
  quickstart manual scenario; too heavy/non-deterministic for the unit gate.
