# Feature Specification: Automated Spec-Kit Bugfix Workflow

**Feature Branch**: `002-spec-bug-workflow`

**Created**: 2026-12-07

**Status**: Draft

**Input**: User description: "Build an rpiv workflow implementing the usual
spec-kit bugfixing workflow
(https://github.github.io/spec-kit/guides/bugfix.html). It follows the author's
mermaid concept chart: a single `/wf spec-bug` entry point that checks for a
project constitution (creating one if missing), drives the spec-kit bug
extension lifecycle (assess → fix → test) with verdict-based routing — failed
verification revisits the assessment, partial verification returns to the fix,
verified reaches an rpiv-style commit — and fails or completes cleanly on
unsupported-diagnosis and not-a-bug outcomes."

## Concept Flow (Authoritative Branching Reference)

The following chart is the feature author's concept for the workflow's branch
topology (adapted only for the "constitution" spelling; semantics unchanged).
It is normative: the user stories and functional requirements below refine and
clarify it, but any conflict between them and this chart is a spec defect to be
resolved in favor of the author's intent (via clarification, not silent
reinterpretation). Node names in the chart map to requirements as follows.

```mermaid
flowchart TD
    START(["/wf spec-bug"]) --> CONSTCHECK{"constitution exists?"}
    CONSTCHECK --> |No| CONST["speckit-constitution"]
    CONSTCHECK --> |Yes| ASSESS["speckit-bug-assess"]
    CONST --> ASSESS
    ASSESS --> |unsupported diagnosis| FAIL(["Fail workflow with appropriate message"])
    ASSESS --> |not a bug| END
    ASSESS --> |is bug| FIX["speckit-bug-fix"]
    FIX --> TEST["speckit-bug-test"]
    TEST --> |Failed| ASSESS
    TEST --> |Partial| FIX
    TEST --> |Verified| COMMIT["rpiv style commit"]
    COMMIT --> END(["Complete"])
```

### Chart Annotations (design refinements and open questions, preserved)

- **CONSTCHECK**: "constitution exists?" — the author's original spelling
  ("constituion") corrected; semantics unchanged (FR-002). A constitution that
  exists but is empty or unreadable halts the run with a clear reason, distinct
  from a missing constitution (Edge Cases).
- **ASSESS outcomes**: the chart's three outgoing edges
  (`unsupported diagnosis` → FAIL, `not a bug` → END, `is bug` → FIX) are the
  triage routing of the assessment stage (FR-003). "Not a bug" is a terminal
  success state: the run completes with a clear report and produces no source
  changes and no commit.
- **TEST verdict edges**: `Failed` routes back to assessment (revisit the
  diagnosis using the verification evidence), `Partial` routes back to the fix
  (supply the missing evidence or address the gaps), `Verified` routes to the
  commit (FR-006). A `failed` verification is evidence for re-diagnosis, not a
  reason to re-run the same fix blindly.
- **Bounded loops**: the chart shows unbounded assess↔fix↔test cycles; the
  runner's backward-jump budget bounds them, and an exhausted budget halts the
  run at the runner's halt record (FR-006, Assumptions).
- **Feature branch, active-run guard, checkpoint commits, and confirmation
  mode**: absent from the chart as discrete nodes; they are additive design
  refinements carried over from the sibling `spec-build` workflow's settled
  decisions (dedicated feature branch, per-bug active-run guard, durable
  checkpoint commits squashed into the terminal commit, optional confirmation
  pauses). None alters the chart's topology (FR-009, FR-010, FR-011, FR-012,
  FR-013).

### Node-to-Requirement Map

| Chart node             | Requirement(s)         |
| ---------------------- | ---------------------- |
| START, END, FAIL       | FR-001, FR-003         |
| CONSTCHECK, CONST      | FR-002                 |
| ASSESS                 | FR-003, FR-008         |
| FIX                    | FR-004, FR-008         |
| TEST                   | FR-005, FR-008         |
| TEST verdict edges     | FR-006                 |
| COMMIT                 | FR-007                 |
| (whole-run durability) | FR-010                 |
| (branch, guard, mode)  | FR-009, FR-012, FR-013 |

## User Scenarios & Testing _(mandatory)_

### User Story 1 - One Command Drives the Full Bug Repair (Priority: P1)

A developer reports a bug — symptom, reproduction steps, and expected behavior,
or a pasted stack trace or issue reference — together with a short reusable
name for the bug. Instead of manually invoking each stage of the bug lifecycle
(assess → fix → test → commit), they trigger a single automated run. The run
carries the report through an evidence-based diagnosis, applies the assessed
remediation, verifies the fix against the original reproduction, and ends with
the repair committed to the repository.

**Why this priority**: This is the core value of the feature — replacing the
three-command manual chain (plus commit) with one automated pipeline that ends
in a verified, committed repair. Everything else supports this journey.

**Independent Test**: Can be fully tested by triggering the workflow with a
real reproducible bug in a scratch project and verifying that an assessment,
a fix record, a test report with exercised evidence, and a final commit are
produced without any manual stage invocation.

**Acceptance Scenarios**:

1. **Given** a project with a ratified constitution and a reproducible bug,
   **When** the developer triggers the workflow with the bug report and a slug,
   **Then** the run proceeds through assessment, fix, verification, and commit
   without requiring the developer to invoke intermediate stages.
2. **Given** a run in progress, **When** the developer inspects the bug
   directory, **Then** the assessment, fix record, and test report are all
   present and traceable from symptom to evidence.

---

### User Story 2 - Verdict-Driven Routing with Bounded Repair Loops (Priority: P2)

A developer wants assurance that the run does not commit an unverified fix and
does not loop forever. The verification stage emits a structured verdict:
`verified` reaches the commit; `partial` returns to the fix to supply the
missing evidence or address the gaps; `failed` returns to the assessment so the
diagnosis is revisited using the verification evidence — not the same fix
retried blindly. Assessment can also terminate the run early: an unsupported
diagnosis fails the workflow with an appropriate message, and a report that is
not a bug completes the run with a clear report and no source changes. Every
repair cycle is bounded; when the budget is exhausted the run stops at the
runner's halt record naming the destination stage.

**Why this priority**: Routing is what makes the automation trustworthy — a
committed-but-unverified fix is worse than a halted run — but the happy-path
run already delivers value on its own (P1 first).

**Independent Test**: Can be tested by feeding a bug whose first fix is
deliberately insufficient, so verification fails or only partially verifies,
and confirming the run routes to assessment or fix respectively, re-verifies,
and either commits or halts at the runner's backward-jump halt within the
configured loop budget.

**Acceptance Scenarios**:

1. **Given** a verification verdict of `failed`, **When** the run receives the
   verdict, **Then** it routes back to assessment with the verification
   evidence as input and produces an updated diagnosis before any further fix.
2. **Given** a verification verdict of `partial`, **When** the run receives the
   verdict, **Then** it routes back to the fix stage to close the reported
   gaps and returns to verification within the same budget.
3. **Given** a repair loop that has failed repeatedly, **When** the runner's
   backward-jump budget for the destination stage is exhausted, **Then** the run
   stops at the halt record instead of looping again or advancing.
4. **Given** a report that turns out not to be a bug, **When** the assessment
   reaches that verdict, **Then** the run completes with a clear report and the
   working tree has no source changes.
5. **Given** an assessment that cannot support a diagnosis, **When** the run
   receives it, **Then** the workflow fails with an appropriate message before
   any source code is touched.

---

### User Story 3 - Safe Operation: Onboarding, Isolation, and Recoverability (Priority: P3)

A developer runs the workflow in a project that may not yet have a project
constitution, on a branch that is not meant to receive the run's commits, and
across interruptions. The workflow checks for a constitution and creates one
first if it is missing; it refuses to start a second run for the same bug while
one is active; it does all of its work on a dedicated feature branch and
finishes with a single structured commit rather than a stack of intermediate
commits; and after an interruption it resumes without redoing completed stages.

**Why this priority**: These safeguards make the workflow safe to run on
uninitialized projects and to interrupt/restart, but a run on an already
configured project that completes in one sitting does not exercise them.

**Independent Test**: Can be tested by (a) running in a project without a
constitution and verifying one is created before assessment begins, (b)
interrupting a run mid-flight and resuming it, verifying completed stages are
not re-executed, and (c) triggering a second run for the same bug while the
first is active and verifying it is refused.

**Acceptance Scenarios**:

1. **Given** a project without a constitution, **When** the run starts,
   **Then** a constitution-creation stage executes first and the run proceeds
   to assessment afterward.
2. **Given** a project with a constitution, **When** the run starts, **Then**
   the constitution stage is skipped.
3. **Given** a run that was interrupted after the assessment completed,
   **When** the developer triggers the workflow again for the same bug,
   **Then** the run resumes from the fix stage without re-running the
   assessment.
4. **Given** a completed verified repair, **When** the run finishes,
   **Then** the feature branch carries exactly one structured commit for the
   repair, not the intermediate checkpoint commits.

---

### Edge Cases

- What happens when a repair loop exhausts its budget? The run MUST stop at the
  runner's backward-jump halt without advancing to the commit stage or looping
  again. The halt record names the destination stage that could not be
  re-entered; the outstanding findings are read from the latest verdict
  channel's artifact, which the halt does not restate inline.
- How does the run behave after an interruption (session end, crash)? The run
  MUST be resumable, reusing artifacts from stages that already completed
  instead of redoing them; a prompt stage re-entered after a crash MUST be told
  to reconcile any partial edits left by the crashed attempt before deciding
  anew.
- What happens with an empty, unintelligible, or unusable bug report? The run
  MUST reject it up front with an actionable message instead of producing an
  unsupported assessment or an empty repair.
- What happens if the constitution file exists but is empty, whitespace-only,
  or unreadable? The run MUST halt before assessment with a clear reason —
  distinct from a missing constitution, which runs the creation stage.
  Content-quality judgment of a present constitution is not performed.
- What happens if the constitution file exists but is an un-initialized copy
  of the spec-kit constitution template (a fresh `specify init` project)? The
  run MUST treat it as un-initialized and run the constitution-creation stage
  (same arm as missing — the template copy carries no ratified content);
  the empty/unreadable halt above is unchanged (FR-002). Detection: normalized
  template equality, the `.specify/memory/.constitution-template.json` sha256
  marker, or template placeholder tokens; the check degrades gracefully when
  the template file is absent.
- What happens when the assessment cannot support a diagnosis? The workflow
  MUST fail with an appropriate message and MUST NOT proceed to the fix stage
  (chart: `unsupported diagnosis` → FAIL).
- What happens when the report turns out not to be a bug? The run MUST
  complete with a clear report, zero source changes, and no commit — a terminal
  success state, not a failure.
- What happens when the fix stage discovers the assessment was wrong or needs
  to work outside the assessed scope? The stage MUST record the deviation in
  the fix record rather than silently expanding the repair, and the run MUST
  route back to assessment with the new findings.
- What happens when verification can only be partially completed (missing
  environment or reproduction evidence)? The run MUST route back to the fix
  stage to close the gaps, within the loop budget; it MUST NOT treat a passing
  test suite as sufficient when the original reproduction was never exercised.
- What happens when a run is triggered for a bug that already has an active
  run? The workflow MUST refuse to start the second run for that bug slug and
  report the active run; runs for other bug slugs are unaffected.
- What happens in confirmation mode when the developer declines a go-ahead
  (after the assessment summary, or before the final commit)? The run MUST halt
  with a structured report instead of advancing.

## Requirements _(mandatory)_

### Functional Requirements

- **FR-001**: The system MUST expose a single workflow entry point
  (`/wf spec-bug`) that accepts a bug report and a bug name (slug) and drives
  the full bugfix lifecycle — constitution check, assessment, fix,
  verification, and commit — without manual per-stage invocation.
- **FR-002**: The workflow MUST verify that a project constitution exists and
  is initialized before assessment begins; when none exists — or the file is
  an un-initialized copy of the spec-kit constitution template (normalized
  template equality, the recorded core-template sha256 marker, or template
  placeholder tokens; the check degrades gracefully when the template file is
  absent) — it MUST run a constitution-creation stage first, and MUST skip
  that stage when a ratified constitution exists. A constitution that exists
  but is empty or unreadable MUST halt (Edge Cases).
- **FR-003**: The workflow MUST produce an evidence-based assessment of the bug
  report and MUST route on its triage outcome: an unsupported diagnosis MUST
  fail the workflow with an appropriate message; a report that is not a bug
  MUST complete the run with a clear report and no source changes; a confirmed
  bug MUST route to the fix stage.
- **FR-004**: The fix stage MUST be the only stage that modifies source code.
  It MUST apply the assessed remediation, record what changed in a change
  record, and record — not silently expand — any deviation from the assessed
  scope. If the fix discovers the assessment was wrong, it MUST stop editing,
  document the new finding, and route the run back to assessment with that
  evidence.
- **FR-005**: The verification stage MUST re-run the original reproduction and
  the relevant tests, record the results as evidence in a verification report,
  and MUST NOT modify source code to make a failing check pass. A passing test
  suite alone is not sufficient when the original reproduction was not
  exercised.
- **FR-006**: The workflow MUST route on the verification verdict: `verified`
  MUST advance to the commit stage; `partial` MUST return to the fix stage to
  close the reported gaps; `failed` MUST return to the assessment stage to
  revisit the diagnosis using the verification evidence. Every repair cycle
  (assess↔fix↔test) MUST be bounded by the workflow runner's backward-jump
  budget for its destination stage; when the budget is exhausted the run MUST
  stop at the runner's halt record without advancing. The workflow MUST NOT
  impose an additional iteration bound of its own.
- **FR-007**: The commit stage MUST run only after a `verified` verdict and
  MUST produce a structured commit summarizing the delivered repair by
  squashing the run's checkpoint commits into a single commit rather than
  leaving them stacked in the branch history; the bug directory, not the git
  history, is the audit trail of intermediate states.
- **FR-008**: Every triage outcome and verification verdict MUST be a
  machine-readable, structured result (outcome plus findings/evidence) so
  routing decisions are deterministic and auditable; routing MUST NOT depend on
  reading prose reports.
- **FR-009**: The workflow MUST create a dedicated feature branch at run start,
  from the trigger-time HEAD, and MUST perform all of the run's work —
  including the FR-010 checkpoint commits — on that branch; the branch checked
  out at trigger time MUST NOT receive the run's commits directly. Branch
  naming and checkout mechanics are a design-phase detail.
- **FR-010**: Every stage MUST persist its artifact in a way that allows the
  run to be inspected and resumed after interruption; a resumed run MUST reuse
  completed stages' artifacts instead of re-executing them. Each non-gate stage
  MUST commit its artifact upon completion on the feature branch as a durable
  checkpoint, except stages that complete before or as the branch is created
  (guard, branch), whose state is durable in the run trail, and except the
  `constitution` bootstrap stage — its artifact intentionally stays an
  untracked precondition so the not-a-bug zero-commit path (SC-007) holds.
  Resume itself uses
  the runner's native mechanism — the workflow MUST NOT build a custom
  artifact-diff replay pass. Because a mid-stage crash can leave partial edits
  that a resumed agent might unknowingly overwrite or re-decide against, every
  prompt stage re-entered after a crash MUST carry a note instructing the agent
  to inspect the working tree for the crashed attempt's uncommitted or partial
  changes and reconcile them before deciding anew.
- **FR-011**: All bug artifacts (assessment, change record, verification
  report) MUST be kept together in the bug's directory so a reviewer can trace
  the repair from symptom to evidence, and MUST be attributable to the run that
  produced them.
- **FR-012**: The workflow MUST refuse to start a run for a bug slug that
  already has an active (non-completed, non-failed, non-halted) run, reporting
  the active run's identity; runs for different bug slugs MUST NOT block each
  other. Whole-run concurrency across bugs remains out of scope (see
  Assumptions).
- **FR-013**: The workflow MUST support a confirmation mode selected by a flag
  at trigger time; the default mode MUST be fully unattended. When confirmation
  mode is enabled, the run MUST pause at the two human-review points of the
  bugfixing process — after the assessment (review of diagnosis and proposed
  remediation before any fix) and after verification but before the commit
  (review of patch and evidence before merge) — and MUST require an explicit
  go-ahead to advance; a declined go-ahead MUST halt the run with a structured
  report. The verdict routing between assessment, fix, and verification is
  mechanical and routes without a pause.
- **FR-014**: Where an existing spec-kit bug command does not provide the
  automated routing behavior a verdict decision requires, the workflow MUST
  supply the missing judgment or routing as a dedicated step rather than
  skipping the decision or leaving it manual.
- **FR-015**: Each routing step, gate, and stage prompt MUST be independently
  testable and reusable outside this workflow (per the project constitution's
  explicit-contract and composability principles). Acceptance criteria: each
  such unit MUST be an exported function with declared input and output types,
  importable and invocable without instantiating the workflow graph, and
  covered by unit tests that exercise its pass/fail and edge behavior in
  isolation.

### Key Entities

- **Bug Run**: One invocation of the entry point for one bug slug, identified
  by a run id; owns the ordered set of completed and pending stages and the
  repair-loop budget consumed.
- **Bug Report**: The developer's input — symptom, reproduction steps, expected
  behavior (or an equivalent evidence source such as a stack trace) — plus the
  chosen bug slug.
- **Bug Directory**: The per-slug directory holding the run's artifacts; the
  traceable audit trail from symptom to evidence.
- **Assessment**: The evidence-based diagnosis of the bug report, including
  triage outcome, suspected cause, and proposed remediation; the contract the
  fix stage works against.
- **Change Record**: The fix stage's report of what was changed, including any
  deviations from the assessed scope.
- **Verification Report**: The test stage's evidence — checks exercised,
  outcomes, and the verdict — from re-running the reproduction and relevant
  tests.
- **Verdict**: The structured outcome of a routing decision (triage outcome or
  verification verdict) — outcome plus findings/evidence — consumed by routing
  and by the loop budget.
- **Constitution**: The project governance document the workflow checks for and
  bootstraps; a precondition for assessment.
- **Checkpoint Commit**: A durable commit of a stage's artifact on the feature
  branch, squashed into the terminal commit when the run completes.

## Success Criteria _(mandatory)_

### Measurable Outcomes

- **SC-001**: In the default unattended mode, a developer repairs a reproducible
  bug with a single trigger and no interactive exchanges.
- **SC-002**: 100% of routing decisions (triage outcome, verification verdict)
  are made from structured verdicts that name the outcome and list actionable
  findings; no routing decision is discoverable only by reading prose logs.
- **SC-003**: No repair cycle exceeds the runner's backward-jump budget for its
  destination stage; a budget-exhausted run's halt record identifies the stage
  that stopped it, and the run's verdict artifacts carry the outstanding
  findings.
- **SC-004**: A run resumed after interruption completes without re-executing
  any stage that had already completed in the prior attempt.
- **SC-005**: In a trial of at least 10 representative bug reports spanning
  small/medium scope and multiple defect classes, drawn from real historical
  reports, at least 8 reach a verified, committed state with no manual stage
  invocation; the selection is recorded with the trial results so the trial can
  be repeated or audited.
- **SC-006**: For 100% of committed repairs, a reviewer can trace symptom →
  diagnosis → change → verification evidence end-to-end within the bug
  directory without reading the git history.
- **SC-007**: A run whose assessment concludes the report is not a bug leaves
  zero source-code changes and produces no commit, verifiable by comparing the
  repository state before and after the run.

## Assumptions

- The target environment provides the rpiv workflow runner and the spec-kit
  bug extension command set (assess, fix, test) plus the constitution command
  through the existing integration; this feature builds the automation layer on
  top of those commands, not replacements for them.
- The author's chart is the authoritative concept flow, refined by this spec's
  clarifications; the spec-kit bugfixing guide (assess → fix → test, verdict
  semantics, evidence-first verification) supplies the stage contracts the
  chart's edges connect.
- Repair-loop budgets use the workflow runner's backward-iteration budget
  (up to 3 backward jumps per destination stage, with an 8-lap ceiling),
  raisable per run with `--max-jumps` / `--max-laps`; the workflow defines no
  budget of its own.
- The workflow is delivered as a workflow definition in the project's
  TypeScript codebase and registered so it appears under the standard workflow
  trigger (`/wf spec-bug`); this placement follows the project constitution's
  TypeScript standards.
- One run handles one bug; running the workflow for multiple bugs concurrently
  is out of scope (the per-bug active-run guard binds only same-slug refusal).
- "Not a bug" is a terminal success state: the run completes with a report and
  no commit; it is not counted as a failure in the SC-005 trial.
- The constitution precondition and its bootstrap mirror the sibling
  `spec-build` workflow's settled behavior; no new constitution semantics are
  introduced here.
- Branch naming, checkpoint mechanics, and the reconciliation note's exact
  wording are design-phase details; the requirements bind only their observable
  outcomes (FR-009, FR-010).
