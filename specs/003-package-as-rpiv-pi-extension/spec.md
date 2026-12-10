# Feature Specification: Package Workflows as an rpiv-pi Extension

**Feature Branch**: `003-package-as-rpiv-pi-extension`

**Created**: 2026-12-08

**Status**: Draft

**Input**: User description: "I'd like you to turn the project into a npm package whose pi extension entry point registers our workflows as rpiv-pi BuiltIns"

## User Scenarios & Testing _(mandatory)_

### User Story 1 - Install the package and get both workflows (Priority: P1)

A pi user installs this project as a package into their pi environment. As soon as
the environment loads it, the two workflows the project defines — `spec-build`
(the full spec-kit lifecycle from brief to converged artifacts) and `spec-bug`
(the spec-kit bug lifecycle) — appear as built-in workflows the user can trigger
through the standard workflow trigger surface, exactly as they can any other
built-in. No per-workflow setup, no manual wiring, no separate skill files to
install.

**Why this priority**: This is the entire point of the feature. Without a
single-install path that makes both workflows available as built-ins, the
packaging has no user value.

**Independent Test**: Install the packaged project into a pi environment that
did not previously have it, start a session, and confirm both workflows are
discoverable and triggerable. Can be fully tested by inspecting the available
workflow list after installation — it delivers immediate value (usable
workflows) on its own.

**Acceptance Scenarios**:

1. **Given** a pi environment with the package installed, **When** the session
   loads, **Then** both `spec-build` and `spec-bug` are listed among the
   available built-in workflows.
2. **Given** both workflows registered, **When** the user triggers
   `spec-build` with a brief, **Then** the run behaves identically to how the
   same workflow behaves today when loaded from source.
3. **Given** both workflows registered, **When** the user triggers `spec-bug`
   with a bug report, **Then** the run behaves identically to today's behavior.
4. **Given** the package is not installed, **When** the user looks for the
   workflows, **Then** they are absent — the package contributes nothing to an
   environment that does not include it.

---

### User Story 2 - Local overlay still wins over built-ins (Priority: P2)

A team adopts the packaged workflows but needs to customize one of them (for
example, a stricter gate). They provide a user-level or project-level workflow
definition with the same name. Their definition takes effect; the packaged
built-in is shadowed rather than fighting it.

**Why this priority**: Built-ins are the lowest merge layer. Preserving the
override path is what makes the package safe to adopt in teams with local
customizations; without it, packaging would lock users into shipped behavior.

**Independent Test**: Install the package, add a local workflow named `spec-build`
that is trivially distinguishable (e.g., a marker artifact), trigger it, and
confirm the local version ran instead of the built-in.

**Acceptance Scenarios**:

1. **Given** the package installed and a user-level workflow named `spec-build`
   present, **When** the user triggers `spec-build`, **Then** the user-level
   definition runs and the built-in is shadowed.
2. **Given** the package installed and no local overrides, **When** the user
   lists workflows, **Then** the built-in definitions appear under their own
   names with their declared versions.

---

### User Story 3 - Session startup stays fast and failures never brick the session (Priority: P3)

A pi user loads the package among many other extensions. Opening a session feels
as fast as before: the extension does not build the workflow definitions until
they are first needed. If anything goes wrong while constructing the workflow
definitions (for example, a broken install), the session still starts, the rest
of the extensions still load, and the problem is surfaced as a visible load
warning instead of a crash.

**Why this priority**: A polish-and-robustness story. The feature is valuable
without it (US1), but shipping an extension that slows every session or takes
the session down on a load error would be unacceptable in practice.

**Independent Test**: Time session startup with and without the package
installed; separately, simulate a registration-time failure and confirm the
session starts and a warning is reported.

**Acceptance Scenarios**:

1. **Given** the package installed, **When** a session starts and no workflow
   is triggered, **Then** the workflow definitions are not built during startup
   and startup duration is indistinguishable from a session without the package
   (within normal noise).
2. **Given** the workflow definitions fail to build when first needed, **When**
   the session or workflow list is loaded, **Then** a load warning describes
   the failure and the session remains fully usable.
3. **Given** a healthy install, **When** the user triggers either workflow for
   the first time in a session, **Then** the definitions are built once and
   reused for subsequent triggers in that session.

---

### Edge Cases

- Two extensions (or a user overlay and the built-in) register a workflow with
  the same name: the documented merge-layer rules apply — user and project
  overlays override the built-in; the built-in never overrides anything above
  it.
- The package is installed at multiple scopes at once (e.g., global and
  project): registration is idempotent per session — the workflow appears once,
  no duplicate-registration error.
- The environment lacks a compatible workflow runtime (version too old or too
  new): loading must fail loudly with an actionable warning naming the
  incompatibility, not a stack trace or a silent no-op.
- A workflow definition throws while being built on first use: the failure is
  reported as a load warning, the workflow is simply unavailable, and other
  built-ins from the same package are unaffected where possible.
- The package is loaded in a non-pi embedder of the same runtime: the extension
  entry contributes the built-ins without requiring any pi-specific host pieces
  it does not need.

## Requirements _(mandatory)_

### Functional Requirements

- **FR-001**: The project MUST be packageable as an installable package: it MUST
  carry a proper package identity (name, version, description), entry-point
  metadata, and dependency declarations sufficient for a pi environment to
  install and load it.
- **FR-002**: The package MUST expose a pi extension entry point whose
  registration behavior contributes this project's workflows — `spec-build`
  and `spec-bug` — as built-in workflows into the rpiv-pi workflow runtime.
- **FR-003**: Once registered, both workflows MUST be discoverable and
  triggerable through the standard workflow trigger surface, with the same
  names, inputs, and behavior they have today.
- **FR-004**: Built-in registration MUST place the workflows in the lowest
  merge layer so that user-level and project-level workflow definitions of the
  same name override them, per the runtime's documented merge rules.
- **FR-005**: Loading the extension MUST NOT build the workflow definitions at
  session start; definitions MUST be constructed lazily (at first need) and
  built at most once per session.
- **FR-006**: A failure during lazy construction of the workflow definitions
  MUST be reported as a visible load warning identifying the failure; it MUST
  NOT crash session startup or prevent other extensions from loading.
- **FR-007**: The extension MUST NOT change the behavior of the existing
  workflows: their contracts, versions, stage graphs, and test suites remain
  as they are; all existing tests MUST pass unchanged.
- **FR-008**: The package MUST declare its dependency on the workflow runtime
  it registers into, with a version range compatible with what the workflows
  require (per the project's constitution Principle V), and MUST fail loudly
  with an actionable message if the runtime it finds is incompatible.
- **FR-009**: The package MUST include user-facing documentation stating how to
  install it, which workflows it registers, and the override behavior.
- **FR-010**: Registration MUST be idempotent: loading the extension in a
  session where the workflows are already registered (e.g., installed at
  multiple scopes) MUST NOT produce duplicate-workflow errors.

### Key Entities

- **Workflow bundle**: the set of workflows the package contributes
  (`spec-build`, `spec-bug`), including each workflow's name and declared
  version. The bundle is what the extension entry registers.
- **Extension entry**: the package's load-time surface into a pi session. It
  owns registration timing (lazy) and failure reporting; it owns no workflow
  behavior.
- **Built-in registry slot**: the lowest merge layer of the runtime's workflow
  registry where the bundle lands, and against which user/project overlays are
  matched by name.

## Success Criteria _(mandatory)_

### Measurable Outcomes

- **SC-001**: After installation into a pi environment, 100% of the package's
  workflows (2 of 2) are discoverable and triggerable with zero additional
  configuration steps by the user.
- **SC-002**: A user triggering either workflow after installation observes
  behavior identical to triggering the same workflow from source today — 0
  behavioral regressions across the existing test suites, which must pass
  unchanged.
- **SC-003**: Session startup with the package installed adds no perceptible
  delay compared to the same session without it (workflow definitions are not
  built at startup).
- **SC-004**: When a local definition of the same name exists, the user's
  definition runs 100% of the time and the built-in is shadowed.
- **SC-005**: When registration-time construction fails, the session starts
  successfully 100% of the time and a warning naming the failure is visible to
  the user.
- **SC-006**: A new user following only the package documentation can install
  the package and successfully trigger `spec-build` end-to-end on the first
  attempt.

## Assumptions

- "rpiv-pi BuiltIns" refers to the runtime's built-in contribution mechanism
  (the registrar surface the runtime exposes for sibling packages to wire at
  extension load), which rpiv-pi hosts; the extension entry uses that mechanism
  rather than any custom registration path.
- Packaging means making the project installable with correct metadata and
  entry points. Publishing to the public npm registry is out of scope;
  installation via a local path, git URL, or private registry is acceptable for
  this feature.
- The pi host environment (the coding agent) supplies the runtime and extension
  host; the package declares compatibility ranges but does not bundle or
  vendor the host.
- Both existing workflows (`spec-build`, `spec-bug`) are in scope as-is; no new
  workflows are added and no workflow stages are changed by this feature.
- The project constitution applies unchanged: test-first is non-negotiable, so
  the registration behavior ships with unit/integration tests even though the
  change is small.
- The package remains a module-based package consistent with the existing
  project setup; no restructuring of the existing source layout is implied
  beyond what packaging requires.
