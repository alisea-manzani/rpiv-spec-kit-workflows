# Feature Specification: Automated Spec-Kit Build Workflow

**Feature Branch**: `001-spec-build-workflow`

**Created**: 2026-12-06

**Status**: Draft

**Input**: User description: "Create an rpiv workflow implementing the usual
spec-kit workflow, automating it. Concept: a single `/wf spec-build` entry point
that checks for a project constitution (creating one if missing), drives the
spec-kit lifecycle (specify → clarify → plan → tasks → implement → converge)
with automated readiness gates and bounded fix loops, asks the developer about
the desired tech stack before planning, and finishes with a structured commit."

## Clarifications

### Session 2026-12-06

- Q: Should the workflow run fully unattended apart from the tech-stack question, or pause for human approval? → A: Configurable via a trigger-time flag (default: fully unattended). When the flag is present, the run pauses after a gate summarizes its results and asks the user for a go-ahead (like rpiv built-ins' confirmation checkpoints). In fully unattended mode, STACKASK infers the tech stack from existing code instead of asking.
- Q: When ALLGATE finds a fault in the spec itself, may the fix stage edit it automatically? → A: Yes — the fix stage may auto-edit spec, plan, or tasks as charted; in non-unattended mode the human go-ahead at the gate already supplies approval and directions for such edits.
- Q: What counts as "converged" for the implement → converge loop? → A: Native spec-kit semantics: converged means the converge pass appended no outstanding tasks to the task list; a pass that adds tasks routes back to implementation within the loop budget.
- Q: Where should the final commit land? → A: On a dedicated feature branch derived from the spec directory name (e.g. `001-spec-build-workflow`), keeping the checked-out branch clean.
- Q: Should the workflow refuse to start a second run while one is active in the same repository? → A: Per-feature guard: refuse a second run for the same feature directory while one is active; runs for different features may proceed in parallel. (Scoping: the non-blocking requirement binds the guard only — a run for feature B is never refused because feature A is active. Whether the host actually runs two runs concurrently remains out of scope per Assumptions; see FR-015.)

### Session 2026-12-06 (requirements review)

- Q: May the workflow ask about the tech stack in unattended mode? → A: Yes — the unattended stack-ask exception is defined canonically in FR-004 (asking is correct when inference is impossible; it is an intentional exception to SC-001's no-interactive-exchanges expectation).
- Q: How should a malformed or unparsable gate verdict be handled? → A: No special handling — crashing is acceptable and consistent with the rpiv runner's built-in behavior; the failure is loud, not silent. The runner's built-in `onInvalid`/maxRetries retry (bounded, then halt — contracts/gate-verdict.schema.md invariant 4) counts as built-in behavior; the workflow builds no custom verdict-handling machinery.
- Q: How should mid-stage crashes with partial artifacts be handled? → A: Each non-gate stage commits its artifact upon completion as a durable checkpoint; resume compares persisted artifacts against the last checkpoint and re-executes only stages whose artifacts are missing or changed (FR-010). _(Superseded on the resume mechanism — see the session 2026-12-06 resume-semantics review: resume is the runner's native mechanism, and no custom checkpoint-diff/replay pass is built. The checkpoint-commit duty stated here still holds per FR-010.)_
- Q: Are checkpoint commits left stacked in the branch history? → A: No — the feature branch is created at run start (from the trigger-time HEAD), checkpoints land on it throughout the run, and the terminal commit stage squashes them into the single structured commit; the run's artifact directory, not git history, is the audit trail (FR-009).
- Q: Which gates pause for go-ahead in confirmation mode? → A: The three judgment gates (clarity, plan, overall readiness); the deterministic convergence check is mechanical and routes without a pause (FR-014).
- Q: What if a constitution file exists but is empty or unreadable? → A: Halt before specification with a clear reason — distinct from a missing constitution, which triggers the creation stage; content-quality judgment of a present constitution is not performed (Edge Cases).

### Session 2026-12-06 (resume-semantics review)

- Q: Should resume implement a custom checkpoint-diff pass over the checkpoint commits? → A: No — checkpoint commits are kept as durable artifacts, but resume is the runner's native mechanism; a custom diff-replay was rejected as redundant machinery. The one gap to cover is a mid-stage crash whose resumed agent re-decides without awareness of the crashed attempt's partial edits (e.g., choosing a different library than one already noted in the plan); prompt stages re-entered after a crash therefore carry a dirty-workspace reconciliation note (FR-010). This entry supersedes the session-2 answer on checkpoint-diff resume.

### Session 2026-12-07 (all-gate analysis)

- Q: Should the ALLGATE readiness judgment run `speckit.analyze` instead of a bespoke review prompt? → A: Yes — `speckit.analyze` is the non-mutating cross-artifact consistency and coverage analysis over spec, plan, and tasks, which is exactly the judgment FR-006 requires; the all-gate dispatch runs it and folds its findings into the structured verdict deterministically. The verdict fold and routing layer stay workflow-owned: `speckit.analyze` emits findings, not a pass/fail verdict (FR-006, FR-012).
- Q: How is the analysis report turned into a pass/fail verdict? → A: A configurable pass threshold — the maximum tolerated finding severity. Default `medium`: the gate fails when any finding carries a severity above the threshold (`high` or `critical`), and passes on `medium`/`low` findings only, mirroring the analysis command's own "LOW/MEDIUM only → may proceed" guidance. The threshold is configurable via the workflow input at trigger time.

### Session 2026-12-07 (converge-lifecycle fix)

- Q: Which convergence-reported spec contradictions block convergence? → A: Only
  OPEN ones. A contradiction RESOLVED within the run — its resolving task checked
  in tasks.md, or the fix mechanically demonstrable in the code — is recorded with
  `status: "resolved"`, never blocks convergence, and is preserved in the verdict
  rationale for audit. Marking resolved PRESERVES the record; deleting a record is
  still forbidden. Legacy bare-string entries normalize to `status: "open"`; any
  non-`"resolved"` status is treated as open (fail-safe). As-built:
  contracts/gate-verdict.schema.md "Contradiction lifecycle" (bug:
  converge-contradiction-deadlock, commit 1c4b21f).

### Session 2026-12-08 (template-copy constitution)

- Q: How should the check treat a constitution file that exists but matches the
  spec-kit constitution template — the un-ratified copy a fresh `specify init`
  leaves in `.specify/memory/constitution.md`? → A: Treat it as
  **un-initialized**: route it to the constitution-creation stage on the same
  arm as a missing constitution (a template copy is not a ratified
  constitution, so the "never edits an existing constitution" invariant does
  not protect it). The empty/unreadable halt stays distinct. This refines the
  session-1 answer ("content-quality judgment … is not performed"): template
  matching is a structural check against the shipped template, not a
  content-quality judgment. The check publishes the distinction as an
  additive `initialized` field on the const-check payload (data-model §4).
  As-built: bug constitution-checks-both-spec-build-spec-bug-check.
- Q: What is the comparison policy? → A: Whitespace-normalized exact equality
  against `.specify/templates/constitution-template.md`, plus two corroborating
  signals: the sha256 recorded in `.specify/memory/.constitution-template.json`
  (spec-kit's marker for the core template it copied) and joint presence of
  the template placeholder tokens (`[PROJECT_NAME]`, `[PRINCIPLE_1_NAME]`,
  `[PRINCIPLE_1_DESCRIPTION]`) as the version-drift fallback. Any firing
  signal marks the constitution un-initialized.
- Q: Is `.specify/templates/constitution-template.md` guaranteed in every
  spec-kit integration? → A: No — the check MUST degrade, never hard-fail:
  when the template file is absent or unreadable, the placeholder-token and
  sha256 signals still apply; when no signal can resolve, the check falls back
  to the previous existence/usability behavior. The deterministic const-check
  does not shell out to spec-kit's `resolve-template.sh`.

## Concept Flow (Authoritative Branching Reference)

The following chart is the feature author's concept for the workflow's branch
topology. It is normative: the user stories and functional requirements below
refine and clarify it, but any conflict between them and this chart is a spec
defect to be resolved in favor of the author's intent (via clarification, not
silent reinterpretation). Node names in the chart map to requirements as
follows.

```mermaid
flowchart TD
    START(["/wf spec-build"]) --> CONSTCHECK{"constitution exists?"}
    CONSTCHECK --> |No| CONST["speckit-constitution"]
    CONSTCHECK --> |Yes| SPEC["speckit-specify"]
    CONST --> SPEC
    SPEC --> CLARITY{"Specification ready?"}
    CLARIFY["speckit-clarify"] --> CLARITY
    CLARITY -->|No| CLARIFY
    CLARITY -->|Yes| STACKASK["ask about the desired tech stack, proposing suggestions"]
    STACKASK --> PLAN["speckit-plan"]
    PLAN --> PLANGATE{"Plan ready?"}
    PLANGATE -->|No| PLANFIX["fix the plan based on suggestions from PLANGATE"] --> PLANGATE
    PLANGATE -->|Yes| TASKS["speckit-tasks"]
    TASKS --> ALLGATE{"All ready?"}
    ALLGATE -->|No| ALLFIX["fix the tasks, plan or spec, based on suggestions from ALLGATE"] --> ALLGATE
    ALLGATE -->|Yes| IMPLEMENT["speckit-implement"]
    IMPLEMENT --> CONVERGE["speckit-converge"]
    CONVERGE -->|Not converged| IMPLEMENT
    CONVERGE -->|Converged with contradictions| ALLFIX
    CONVERGE -->|Converged| COMMIT["rpiv style commit"]
    COMMIT --> END(["Complete"])
```

### Chart Annotations (author's open questions, preserved)

- **CLARITY / PLANGATE / ALLGATE**: the author flagged uncertainty about how
  the "ready?" judgments are implemented — likely custom review steps
  (rpiv-plan-grade / rpiv-slice-grade style checks) rather than the stock
  spec-kit commands. Captured as FR-003, FR-005, FR-006, FR-011, FR-012;
  mechanics are a design-phase decision.
- **CONSTCHECK**: "constitution exists?" — the author's original spelling
  ("constituion") corrected; semantics unchanged (FR-002).
- **CLARIFY loop**: the chart's `CLARITY --> CLARIFY` / `|No| CLARIFY` edges
  denote a fix-and-rejudge loop around clarification (FR-003, FR-007).
- **Bounded loops**: the chart shows unbounded loops; the runner's backward-jump
  budget bounds them (FR-007, Assumptions).
- **STACKASK**: "ask about the desired tech stack, proposing suggestions" —
  in the default unattended mode this node infers the stack from existing code
  and records the inference; it asks the developer only in confirmation mode or
  when inference is impossible (FR-004).
- **Confirmation checkpoints**: absent from the chart because the chart's
  default path is unattended; the optional go-ahead pause at gate summaries is
  additive and does not alter the topology (FR-014).
- **Active-run guard & feature branch**: absent from the chart as discrete
  nodes; the per-feature guard (FR-015) runs first and the dedicated feature
  branch (FR-009) is created at run start from the trigger-time HEAD, with
  checkpoint commits squashed into the terminal commit. Both are design
  refinements that do not alter the chart's topology.

### Node-to-Requirement Map

| Chart node              | Requirement(s)         |
| ----------------------- | ---------------------- |
| START, END              | FR-001                 |
| CONSTCHECK, CONST       | FR-002                 |
| SPEC, CLARITY, CLARIFY  | FR-003, FR-011         |
| STACKASK                | FR-004                 |
| PLAN, PLANGATE, PLANFIX | FR-005, FR-007, FR-011 |
| TASKS, ALLGATE, ALLFIX  | FR-006, FR-007, FR-011 |
| IMPLEMENT, CONVERGE     | FR-008                 |
| COMMIT                  | FR-009                 |
| (whole-run resume)      | FR-010                 |

## User Scenarios & Testing _(mandatory)_

### User Story 1 - One Command Drives the Full Feature Lifecycle (Priority: P1)

A developer has a feature idea described in one sentence or a paragraph. Instead
of manually invoking each stage of the specification lifecycle (constitution →
specify → clarify → plan → tasks → implement → commit), they trigger a single
automated run with their description. The run carries the description through
every stage, producing the intermediate artifacts along the way, and ends with
the implementation committed to the repository.

**Why this priority**: This is the core value of the feature — replacing a
multi-command manual chain with one automated pipeline. Everything else is
supporting this journey.

**Independent Test**: Can be fully tested by triggering the workflow with a
small feature brief in a scratch project and verifying that a specification,
plan, task list, implementation, and a final commit are produced without any
manual stage invocation.

**Acceptance Scenarios**:

1. **Given** a project with a ratified constitution and **When** the developer
   triggers the workflow with a feature description, **Then** the run proceeds
   through specification, planning, task breakdown, implementation, and commit
   without requiring the developer to invoke intermediate stages.
2. **Given** a run in progress, **When** the developer inspects the run,
   **Then** every completed stage's artifact (spec, plan, tasks, verdicts) is
   visible and attributable to that run.

---

### User Story 2 - Quality Gates with Bounded Fix Loops (Priority: P2)

A developer wants assurance that the run does not advance on low-quality
artifacts. Before planning, the plan is judged by an automated quality review;
before implementation, the whole package (spec, plan, tasks) is judged for
cross-artifact alignment; after implementation, a convergence check decides
whether the delivered work satisfies the specification. When a judgment fails,
the run routes the findings to a fix stage and re-checks — but never forever:
each loop is bounded, and an exhausted loop stops the run with a clear report of
which gate failed and why.

**Why this priority**: Gates are what make the automation trustworthy, but the
run already delivers value without them (P1 first). They prevent silent quality
decay across the chain.

**Independent Test**: Can be tested by feeding a deliberately weak or
contradictory feature brief so that a gate fails, and verifying the run enters
the fix loop, re-judges, and either passes or halts at the runner's
backward-jump halt within the configured loop budget.

**Acceptance Scenarios**:

1. **Given** a plan judged not ready, **When** the gate emits its findings,
   **Then** the run routes to a fix stage that revises the plan using those
   findings and returns the revised plan to the same gate.
2. **Given** a gate that has failed repeatedly, **When** the runner's
   backward-jump budget for that gate's destination stage is exhausted,
   **Then** the run stops at the halt record instead of looping again or
   advancing.
3. **Given** an implementation judged not converged, **When** the convergence
   check reports gaps, **Then** the run routes back to implementation with the
   gaps as input and re-checks within the same budget.
4. **Given** the convergence pass appended no tasks but reports the
   specification itself is contradictory, **When** the contradiction is
   recorded as a blocking finding, **Then** the run routes to the
   overall-readiness fix arm and re-judges through the all-readiness gate,
   never silently narrowing the specification.

---

### User Story 3 - Project Onboarding Checkpoints (Priority: P3)

A developer runs the workflow in a project that may not yet have a project
constitution, or in a project where the desired technology stack has not been
settled. The workflow checks for a constitution and creates one first if it is
missing, and before planning it asks the developer which tech stack to use,
proposing ranked suggestions (`TechStackChoice.candidates`: each entry names
the repo-signal evidence behind its ranking; contracts/tech-stack-choice.schema.md). The developer's answers are recorded and used by
the downstream stages.

**Why this priority**: These checkpoints make the workflow safe to run on
uninitialized or heterogeneous projects, but a run on an already-configured
project (the common case for repeat use) does not need them.

**Independent Test**: Can be tested by running the workflow in a project without
a constitution and verifying one is created before specification begins, and by
verifying the run pauses for a tech-stack choice with suggestions before
planning.

**Acceptance Scenarios**:

1. **Given** a project without a constitution, **When** the run starts,
   **Then** a constitution-creation stage executes first and the run proceeds
   to specification afterward.
2. **Given** a project with a constitution, **When** the run starts,
   **Then** the constitution stage is skipped.
3. **Given** the run reaches the pre-planning checkpoint, **When** the
   developer answers the tech-stack question, **Then** the chosen stack is
   recorded and passed to the planning stage.

---

### Edge Cases

- What happens when a fix loop exhausts its budget? The run MUST stop at the
  runner's backward-jump halt without advancing to the next stage or looping
  again. The halt record names the destination stage that could not be
  re-entered; the outstanding findings are read from the failing gate's verdict
  artifact, which the halt does not restate inline.
- How does the run behave after an interruption (session end, crash)? The run
  MUST be resumable, reusing artifacts from stages that already completed
  instead of redoing them.
- What happens when the developer does not answer the tech-stack question? The
  run MUST NOT plan against an unrecorded, unannounced stack — resolution paths
  per FR-004 (infer in unattended mode; wait in confirmation mode; ask only when
  inference is impossible).
- What happens when the convergence check cannot be satisfied (the
  specification itself is contradictory)? Only OPEN contradictions block; the run
  MUST surface them as a blocking finding rather than silently narrowing the
  specification. Contradictions resolved within the run never block and are
  preserved for audit (Session 2026-12-07 converge-lifecycle fix).
- What happens if the constitution-creation stage fails (e.g., no decisions
  available)? The run MUST halt before specification with a clear reason.
- What happens if a constitution file exists but is empty,
  whitespace-only, or unreadable? The run MUST halt before specification with
  a clear reason — distinct from a missing constitution, which runs the
  creation stage. Content-quality judgment of a present constitution is not
  performed.
- What happens if the constitution file exists but is an un-initialized copy
  of the spec-kit constitution template (a fresh `specify init` project)? The
  run MUST treat it as un-initialized and run the constitution-creation stage
  (same arm as missing — the template copy carries no ratified content);
  the empty/unreadable halt above is unchanged (FR-002; Clarifications,
  session 2026-12-08).
- What happens with an empty or unusable feature description? The run MUST
  reject it up front with an actionable message instead of producing an empty
  specification.
- What happens when a run is triggered for a feature that already has an active
  run? The workflow MUST refuse to start the second run for that feature
  directory and report the active run; runs for other feature directories are
  unaffected.
- What happens if `speckit.analyze` errors or its report cannot be parsed into
  findings at the all-gate? The gate MUST NOT pass silently: the bounded
  verdict retry (`onInvalid`) applies, and an unusable report after retries
  halts the run with a clear reason — the same failure behavior as the other
  gates' invalid verdicts. Findings are never inferred from unparsed prose.

## Requirements _(mandatory)_

### Functional Requirements

- **FR-001**: The system MUST expose a single workflow entry point that accepts
  a feature description and drives the full lifecycle — constitution check,
  specification, clarification, planning, task breakdown, implementation,
  convergence, and commit — without manual per-stage invocation.
- **FR-002**: The workflow MUST verify that a project constitution exists and
  is initialized before specification begins; when none exists — or the file
  is an un-initialized copy of the spec-kit constitution template (normalized
  template equality, the recorded core-template sha256 marker, or template
  placeholder tokens; see Clarifications, session 2026-12-08) — it MUST run a
  constitution-creation stage first, and MUST skip that stage when a
  ratified constitution exists. A constitution that exists but is empty or
  unreadable MUST halt (Edge Cases).
- **FR-003**: The workflow MUST produce a feature specification from the
  description, MUST judge whether the specification is ready for planning, and
  when not ready MUST run a clarification stage that resolves the open
  questions and returns the updated specification to the same judgment.
- **FR-004**: Before planning, the workflow MUST record the tech stack for use
  by downstream stages: it asks the developer (with suggestions) in
  confirmation mode, and in the default unattended mode it infers the stack
  from existing project code and records the inference; when neither yields an
  answer it MUST ask. This ask in unattended mode is an intentional exception
  to the single-trigger, no-interactive-exchanges expectation of SC-001: when
  inference is impossible — i.e., no stack can be established from repo
  signals or from the project's conventional stack for this kind of work (an
  empty repository; a novel domain with no established convention) — halting to
  ask the developer is correct behavior; where a strong convention exists,
  inference should succeed rather than ask (e.g., pi extensions are
  conventionally TypeScript). The recorded choice or inference MUST be visible in the
  run's artifacts.
- **FR-005**: The workflow MUST produce an implementation plan and judge its
  readiness through an automated review that emits a structured pass/fail
  verdict with actionable findings; on failure it MUST route the findings to a
  plan-fix stage and return the revised plan to the same gate.
- **FR-006**: After task breakdown, the workflow MUST judge overall readiness —
  cross-artifact consistency of specification, plan, and tasks — by running the
  spec-kit cross-artifact analysis (`speckit.analyze`) over the three artifacts
  and folding its findings into a structured verdict; the gate MUST pass only
  when no finding's severity exceeds the configured pass threshold — the
  maximum tolerated severity, configurable via the workflow input at trigger
  time, default `medium` (findings of `high` or `critical` severity fail the
  gate). On failure it MUST route to a
  fix stage that repairs whichever artifact is at fault and re-judge. The fix
  stage MAY edit the specification, plan, or tasks directly, acting on the
  verdict's findings; in confirmation mode the gate's go-ahead carries the
  developer's approval and directions for such edits.
- **FR-007**: Every fix loop (clarify, plan-fix, all-fix, converge)
  MUST be bounded by the workflow runner's backward-jump budget for its
  destination stage. When the bound is exhausted the run MUST stop without
  advancing or looping again; the stop is reported by the runner's halt record,
  and the outstanding findings remain auditable in the failing gate's verdict
  artifact. The workflow MUST NOT impose an additional iteration bound of its
  own.
- **FR-008**: The workflow MUST implement the approved task list and then run a
  convergence check against the specification; the run counts as converged when
  the convergence pass reports no outstanding (unmet, incomplete, or partial)
  work against the specification, plan, and tasks; otherwise it MUST route the
  reported gaps back for repair and re-check, within the same loop budget:
  gaps against the implementation feed back into implementation, while a
  reported contradiction in the specification itself routes to the
  overall-readiness fix stage (which may repair spec, plan, or tasks) and is
  re-judged through the all-readiness gate before implementation is re-entered
  (Concept Flow chart, "Converged with contradictions" edge). The run MUST NOT
  silently narrow the specification to clear a contradiction. Only OPEN
  contradictions block; a contradiction RESOLVED within the run (resolving task
  checked in tasks.md, or a mechanically demonstrable fix) never blocks
  convergence, and resolved records are preserved, never deleted
  (contracts/gate-verdict.schema.md "Contradiction lifecycle").
- **FR-009**: The workflow MUST create a dedicated feature branch named for
  the guard-allocated feature directory (`<NNN>-<featureSlug>`) at run start,
  from the trigger-time HEAD, and MUST
  perform all of the run's work — including the FR-010 checkpoint commits — on
  that branch; the branch checked out at trigger time MUST NOT receive the
  run's commits directly. When the convergence check passes, the workflow MUST
  produce a structured commit summarizing the delivered changes by squashing
  the checkpoint commits into a single commit rather than leaving them stacked
  in the branch history; the run's artifact directory, not the git history, is
  the audit trail of intermediate states.
- **FR-010**: Every stage MUST persist its artifact in a way that allows the
  run to be inspected and resumed after interruption; a resumed run MUST reuse
  completed stages' artifacts instead of re-executing them. Each non-gate
  stage MUST commit its artifact upon completion on the feature branch as a
  durable checkpoint, except `guard` and `branch`, which complete before or
  as the branch is created and whose state is durable in the JSONL trail
  (contracts/stage-contracts.md rule 5). Resume itself uses the runner's native mechanism — the
  workflow MUST NOT build a custom artifact-diff replay pass. Because a
  mid-stage crash can leave partial edits that a resumed agent might
  unknowingly overwrite or re-decide against (e.g., picking a different
  library than one the crashed attempt already recorded), every prompt stage
  re-entered after a crash MUST carry a note instructing the agent to inspect
  the working tree for the crashed attempt's uncommitted or partial changes
  and reconcile them before deciding anew.
- **FR-011**: Every gate MUST emit a machine-readable outcome (pass/fail plus
  findings) so routing decisions are deterministic and auditable; gates MUST
  NOT encode pass/fail only in prose.
- **FR-012**: Where an existing spec-kit stage command does not provide the
  automated gate behavior a readiness judgment requires, the workflow MUST
  supply the missing judgment as a dedicated review step rather than skipping
  the gate or leaving it manual.
- **FR-013**: Each gate, fix stage, and stage prompt MUST be independently
  testable and reusable outside this workflow (per the project constitution's
  explicit-contract and composability principles). Acceptance criteria: each
  such unit MUST be an exported function with declared input and output types,
  importable and invocable without instantiating the workflow graph, and
  covered by unit tests that exercise its pass/fail and edge behavior in
  isolation.
- **FR-014**: The workflow MUST support a confirmation mode selected by a flag
  at trigger time; the default mode MUST be fully unattended. When confirmation
  mode is enabled, the run MUST pause after each judgment gate (specification
  clarity, plan readiness, and overall readiness), summarize its verdict, and
  MUST require an explicit go-ahead from the developer before advancing; a
  declined go-ahead MUST halt the run with a structured report. The
  deterministic convergence check is mechanical and routes without a pause.
- **FR-015**: The workflow MUST refuse to start a run for a feature directory
  that already has an active (non-completed, non-halted) run, reporting the
  active run's identity; runs for different feature directories MUST NOT block
  each other. The non-blocking requirement binds the active-run guard only: a
  run for feature B MUST NOT be refused because a run for feature A is active;
  whole-run concurrency across features remains out of scope (see Assumptions).

### Key Entities

- **Workflow Run**: One invocation of the entry point, identified by a run id;
  owns the ordered set of completed and pending stages and the loop budgets
  consumed.
- **Stage Artifact**: The durable product of one stage (constitution, feature
  specification, clarification answers, tech-stack choice, plan, task list,
  implementation, validation/convergence verdict, commit); artifacts of one run
  are grouped and attributable to that run.
- **Gate Verdict**: The structured result of a readiness judgment — pass/fail,
  findings, and the stage it gates; consumed by routing and by the loop
  budget.
- **Constitution**: The project governance document the workflow checks for and
  bootstraps; a precondition for specification.
- **Tech-Stack Choice**: The developer's (or default) technology selection
  recorded at the pre-planning checkpoint and consumed by planning.

## Success Criteria _(mandatory)_

### Measurable Outcomes

- **SC-001**: In the default unattended mode, a developer completes a full
  feature build with a single trigger and no interactive exchanges.
- **SC-002**: 100% of gate failures produce a structured verdict that names the
  failing gate and lists actionable findings; no gate failure is discoverable
  only by reading prose logs.
- **SC-003**: No fix loop exceeds the runner's backward-jump budget for its
  destination stage; a budget-exhausted run's halt record identifies the stage
  that stopped it, and the run's verdict artifacts carry the outstanding
  findings.
- **SC-004**: A run resumed after interruption completes without re-executing
  any stage that had already completed in the prior attempt.
- **SC-005**: In a trial of at least 10 representative feature briefs, run in the
  default unattended mode, at least 8 reach a committed, converged state with no
  manual stage invocation beyond the tech-stack answer. "Representative" briefs are selected to span
  small/medium/large scope and multiple domains, drawn from real historical
  feature requests; the selection is recorded with the trial results so the
  trial can be repeated or audited.
- **SC-006**: A run on a project without a constitution produces the
  constitution before any specification artifact exists, verifiable by
  artifact ordering.

## Assumptions

- The target environment provides the rpiv workflow runner and the spec-kit
  command set (specify, clarify, plan, tasks, implement, converge,
  constitution) through the existing integration; this feature builds the
  automation layer on top of those commands, not replacements for them.
- Loop budgets use the workflow runner's backward-iteration budget
  (up to 3 backward jumps per destination stage, with an 8-lap ceiling),
  raisable per run with `--max-jumps` / `--max-laps`; the workflow defines no
  budget of its own.
- "Readiness" judgments are performed by automated review steps that produce
  structured verdicts, because the underlying spec-kit commands are
  human-invoked by default; the exact judging mechanics are a design decision
  for the planning phase.
- The workflow is delivered as a workflow definition in the project's
  TypeScript codebase and registered so it appears under the standard workflow
  trigger (`/wf spec-build`); this placement follows the project constitution's
  TypeScript standards.
- One run handles one feature; running the workflow for multiple features
  concurrently is out of scope.
- The run creates a dedicated feature branch derived from the spec directory
  name at run start (from the trigger-time HEAD); branch creation and checkout
  mechanics are a design-phase detail.
