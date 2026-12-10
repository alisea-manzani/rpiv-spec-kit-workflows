<!--
SYNC IMPACT REPORT (amendment 2026-12-10, v1.2.0)
- Version change: 1.1.0 → 1.2.0 (MINOR: materially expanded section —
  Development Workflow & Quality Gates adopts a spec persistence convention)
- Modified sections: Development Workflow & Quality Gates
- Justification: the project follows the Spec Kit "flow-back spec"
  persistence model
  (https://github.github.io/spec-kit/how-to/persisting-specs.html#flow-back-spec):
  spec.md, plan.md, tasks.md, and the implementation inform each other, and
  post-delivery discoveries are reflected in maintenance edits to any
  artifact. The convention was already practiced in substance (spec-build and
  spec-bug checkpoint commits reconciling specs with fixes, bug verdicts
  recorded under .specify/bugs/) but never recorded; the spec-kit guidance
  directs teams to document their chosen model in the constitution or
  onboarding notes so contributors know how to handle changes. No principle is
  removed or redefined and no gate is weakened; the silent-divergence risk
  flow-back warns about is addressed by the explicit reconciliation duty added
  below. Contributor-facing guidance lives in CONTRIBUTING.md.
- Added sections: none (paragraph added within Development Workflow & Quality Gates)
- Removed sections: none
- Follow-up TODOs: none
-->

# RPIV Workflow Constitution

## Core Principles

### I. Simplicity First (YAGNI)

Every workflow, step, and script MUST start as simple as its purpose allows.

- New abstractions MUST justify themselves against a concrete, present need —
  speculative generality is rejected in review.
- A workflow step MUST do one thing well; complexity that cannot be removed
  MUST be explicitly justified in the plan or review notes.
- Prefer composing existing steps and scripts over writing new ones when
  existing behavior already covers the need.

Rationale: workflow systems decay through accretion; the cheapest defect to
prevent is an unnecessary module.

### II. Test-First (NON-NEGOTIABLE)

Tests MUST be written before implementation for all workflow and step logic.

- Order is fixed: tests written and reviewed → tests fail for the right
  reason → implement until green → refactor.
- Each workflow step MUST have unit tests covering its input/output contract,
  including failure and edge-case paths.
- Every workflow MUST have at least one end-to-end or integration test that
  exercises the composed steps in sequence with a fixed input.
- Flaky or skipped tests MUST be fixed or removed within the same feature
  branch; they MUST NOT be merged as a temporary state.

Rationale: workflows are orchestration code where silent misbehavior is the
primary risk; deterministic tests are the only reliable guard.

### III. Explicit Contracts at Every Boundary

All data crossing a workflow-step or workflow boundary MUST have a declared,
versioned schema, and MUST NOT rely on ambient or implicit state.

- Inputs and outputs of every step MUST be declared (typed schema); runtime
  validation MUST reject malformed input with an actionable error.
- Steps MUST be pure with respect to their inputs: no hidden global state,
  no implicit ordering dependencies beyond those the workflow declares.
- Side effects (file writes, network calls, shell commands) MUST be confined
  to explicitly declared steps and listed in the workflow definition.

Rationale: composability is only possible when interfaces are explicit;
implicit coupling makes workflows untestable and un-reusable.

### IV. Observability and Determinism

Every workflow execution MUST be debuggable after the fact.

- Every step MUST emit structured, machine-parseable logs with the workflow
  run id, step name, and outcome; free-text-only reporting is not acceptable.
- Given identical inputs, a workflow run MUST produce identical outputs and
  side effects; nondeterminism (time, randomness, network) MUST be injected
  explicitly and be controllable in tests.
- Failures MUST fail loudly: a step MUST NOT swallow errors or continue in a
  partially-applied state without reporting it.

Rationale: multi-step orchestration is opaque by default; observability is
the only way operators can trust it.

### V. Versioning and Backward Compatibility

Workflow and step interfaces MUST be versioned, and changes MUST respect
semver rules.

- Changing the input/output schema or behavior of a published step is a
  breaking change and MUST be treated as MAJOR (new version, migration note).
- Adding an optional input or a new step is MINOR; fixes and clarifications
  are PATCH.
- Workflows that depend on steps MUST pin or declare compatible version
  ranges; silent drift onto incompatible behavior is forbidden.

Rationale: workflows are reused by other workflows (Principle VI);
unversioned interfaces make reuse unsafe.

### VI. Composability and Reuse of Workflows and Steps

Workflows and their steps MUST be built as reusable, composable units.

- A step MUST be independently invocable and testable outside its original
  workflow; anything that cannot run standalone MUST be split.
- Workflows MUST compose existing steps first; when a new step is created,
  its author MUST evaluate whether an existing step can be parameterized
  instead.
- Shared logic between steps MUST be extracted into shared libraries or
  scripts, not copy-pasted; duplication of more than two occurrences MUST be
  refactored before merge.
- A workflow MUST be usable as a step of another workflow: it MUST expose the
  same contract shape (declared inputs, declared outputs, structured
  reporting) as a plain step.
- Reuse decisions MUST be recorded: new abstractions MUST state which existing
  workflows or steps they reuse and why a copy was not acceptable.

Rationale: the value of a workflow library compounds only if steps are
designed for reuse from the start; retrofitting composability is a MAJOR
rewrite.

### VII. Spec-Kit Skill Independence

The spec-kit skill files under `.pi/prompts/` are end-user-editable upstream
artifacts and MUST remain vanilla: the pipeline MUST NOT modify them, and they
MUST NOT carry pipeline-specific content.

- The pipeline MUST NOT edit spec-kit skill files. Project-specific
  obligations MUST be wrapped at dispatch time: the dispatch prompt states the
  skill's resolvable repo-relative path, makes loading the skill mandatory, and
  appends any pipeline obligations as an explicit subordinate addendum that
  extends — never rewrites — the skill's contract.
- Every stage dispatch prompt that references a spec-kit skill MUST name the
  skill by a path that resolves in the repository; bare-name references MUST
  NOT be used (dispatched agents otherwise follow the skill only when they
  happen to discover it).
- Spec-kit skill files MUST NOT contain pipeline-specific markers (workflow
  names, `.rpiv/` artifact paths, verdict schemas, checkpoint directives). A
  test MUST guard the vanilla state of every skill file so the separation
  cannot regress silently.
- Upstream spec-kit updates to skill files MUST remain compatible: because the
  pipeline wraps rather than patches skills, a customized or updated skill MUST
  not break dispatch (the addendum contract is additive).

Rationale: spec-kit skills are shared with projects that customize, pin, or
upgrade them independently; a pipeline that requires its own edits inside
skill files breaks that compatibility and forks the upstream contract. Wrapper
semantics keep one vanilla skill source of truth and localize all pipeline
coupling to the dispatch layer, where it is versioned and tested.

Sync impact of this amendment (1.0.0 → 1.1.0): the `dispatch-bypasses-skills`
fix already implements this principle — dispatch prompts reference resolvable
skill paths with mandatory load-first wording, the converge report obligation
lives in `convergePrompt`'s PIPELINE ADDENDUM, `.pi/prompts/` is unmodified,
and `tests/unit/prompts.test.ts` guards the vanilla state of all skill files.
No existing behavior changes; no steps or interfaces are affected.

## TypeScript Project Standards

The project is implemented in TypeScript, and the following rules apply to
all source:

- `strict: true` MUST be enabled in `tsconfig.json`; `noImplicitAny`,
  `strictNullChecks`, and friends MUST NOT be selectively disabled.
- `any` MUST NOT appear in committed code; use `unknown` with narrowing or a
  precise type. `@ts-ignore` MUST NOT be used; prefer fixing the type, or a
  narrowly scoped `@ts-expect-error` with a written justification.
- Public interfaces (workflow definitions, step contracts, schemas) MUST be
  expressed as exported types or runtime-validated schemas; internal inference
  is acceptable for private helpers.
- Runtime boundaries (user input, files, network) MUST be validated with a
  schema validator before entering typed code; casts MUST NOT substitute for
  validation.
- Node.js runtime features MUST target the LTS version declared in the
  project; module format (ESM vs CJS) MUST be chosen once and applied
  consistently.
- Linting and formatting MUST be automated (ESLint + Prettier or equivalent);
  hand-formatting debates MUST NOT block review.

## Development Workflow & Quality Gates

- Every change MUST pass, in order: type-check → lint → unit tests →
  integration tests. A gate that fails MUST block the merge.
- New or changed workflow steps MUST ship with their tests and an updated
  contract/schema in the same change.
- Amendments to this constitution MUST go through the Governance procedure
  below and bump the version accordingly.
- All review and planning artifacts MUST reference this constitution; where
  this document and local practice disagree, this document wins unless it is
  amended.
- **Spec persistence model — flow-back**: this project follows the Spec Kit
  flow-back spec persistence convention
  (https://github.github.io/spec-kit/how-to/persisting-specs.html#flow-back-spec).
  `spec.md`, `plan.md`, `tasks.md`, and the implementation inform each other:
  accepted post-delivery discoveries (bug fixes, upstream changes, design
  corrections) MUST be reflected in maintenance edits to the affected
  artifacts, and the implementation is evidence for that reconciliation, not
  a replacement source of intent. To mitigate flow-back's silent-divergence
  risk: corrections are annotated inline (e.g. "(corrected post-…)") rather
  than silently rewritten, and a spec-vs-code alignment pass is expected
  whenever behavior changes materially. Contributor-facing guidance lives in
  CONTRIBUTING.md.

## Governance

This constitution supersedes ad-hoc practice for all workflow and script
development in this repository.

- **Amendment procedure**: amendments MUST be proposed as a change to this
  file with a Sync Impact Report, a rationale, and a semantic version bump;
  the amendment is effective only once the file is committed.
- **Versioning policy**: MAJOR for removed or redefined principles and for
  backward-incompatible governance rules; MINOR for new principles or
  materially expanded sections; PATCH for clarifications and wording.
- **Compliance review**: every plan and code review MUST check the change
  against the applicable principles; violations MUST either be fixed or
  explicitly waived in writing with a justification recorded in the review.
- **Complexity budget**: any new abstraction, dependency, or workflow step
  that increases system complexity MUST cite the principle that justifies it.

**Version**: 1.2.0 | **Ratified**: 2026-12-06 | **Last Amended**: 2026-12-10
