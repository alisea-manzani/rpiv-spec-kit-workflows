# Phase 1 Data Model: Automated Spec-Kit Bugfix Workflow

**Feature**: `002-spec-bug-workflow` | **Date**: 2026-12-07

Entities per spec.md "Key Entities", grounded in the spec-kit bug-extension
report structures and the sibling workflow's run-state model. All
cross-boundary shapes are TypeBox schemas (Standard Schema v1); runtime
validation rejects malformed input with actionable errors (constitution III).

---

## §1 Bug Run

One invocation of `/wf spec-bug` for one bug slug. Persisted as the runner's
append-only JSONL trail at `.rpiv/workflows/runs/<run-id>.jsonl` (header + one
row per completed stage). The workflow adds no parallel bookkeeping.

| Field          | Type                            | Rules                                                                                                   |
| -------------- | ------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `runId`        | string                          | Runner-assigned; matches `^\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}-[0-9a-f]{4}$` (sibling `RUN_ID_PATTERN`) |
| `workflow`     | `"spec-bug"`                    | Distinguishes bug runs from `spec-build` runs in trail scans (FR-012)                                   |
| `bugSlug`      | string                          | `^[a-z0-9][a-z0-9-]*$`, ≤ 63 chars; explicit `--slug` wins, else deterministic derivation (§2)          |
| `bugDirectory` | string                          | `.specify/bugs/<bugSlug>/`; must resolve inside the repo root                                           |
| `mode`         | `"unattended" \| "confirm"`     | Default `unattended` (FR-013)                                                                           |
| Status         | `active \| completed \| halted` | Derived from trail rows (`deriveRunStatusFromRows` pattern); terminal = `completed`/`halted`            |

**State transitions**: a run is `active` from its guard row until a terminal
stage (`commit`, `report`) or a halt route lands its final row. The guard
refuses to start a second `active` run for the same `bugSlug` (FR-012).

## §2 Bug Report (trigger input)

The developer's argument string — not persisted as its own artifact; captured
verbatim into the guard stage's inline artifact and the assessment's Report
section by the assess skill.

| Part             | Rules                                                                                                                                                                                                                                                                       |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Bug report text  | Required free text: symptom, reproduction steps, expected behavior, or an equivalent evidence source (stack trace, issue URL). Trimmed of trigger/slug/confirm tokens. Empty or < 12 non-space characters → guard rejects up front with an actionable message (Edge Cases). |
| `--slug <slug>`  | Optional; honored anywhere; normalized (lowercase, non-alphanumeric runs → `-`, hyphens collapsed/trimmed). Invalid normalization → halt naming the token.                                                                                                                  |
| — (slug absent)  | Deterministic derivation: first 6 meaningful words of the report (filler words skipped — sibling's token rules), truncated ≤ 63 chars; MUST match the slug pattern or halt. No LLM extraction (constitution IV).                                                            |
| `--confirm`      | Optional leading/trailing token → `mode: "confirm"`; absence is the default (FR-013, SC-001).                                                                                                                                                                               |
| `--name <alias>` | Runner-native run alias; passed through untouched.                                                                                                                                                                                                                          |

## §3 Bug Directory

`.specify/bugs/<bugSlug>/` — the per-slug artifact home and the traceable
audit trail from symptom to evidence (FR-011). Contents: `assessment.md`,
`fix.md`, `test.md` (paths fixed by the skill contracts). Run attribution:
every checkpoint commit message names the stage, slug, and run id, and the
JSONL trails filtered by `workflow: "spec-bug"` + `bugSlug` list the runs that
produced the artifacts.

## §4 Assessment

Written by the assess skill to `.specify/bugs/<bugSlug>/assessment.md` with
the skill's fixed structure. Fields the workflow consumes:

| Field                                          | Values                                                     | Consumed by                                               |
| ---------------------------------------------- | ---------------------------------------------------------- | --------------------------------------------------------- |
| `Verdict`                                      | `valid` \| `likely valid, needs reproduction` \| `invalid` | `triage` script (R5)                                      |
| `Severity`                                     | `critical` \| `high` \| `medium` \| `low`                  | Verdict findings payload (audit only)                     |
| Open Questions / `[NEEDS CLARIFICATION]` items | free text                                                  | Recorded as triage findings; ride to fix as evidence gaps |

**Absence rule**: no `assessment.md` after the assess stage → `triage` emits
`outcome: "unsupported"` (the skill's early-exit on an unintelligible report,
or a stage failure) → workflow FAILs before any source change (FR-003).

## §5 Change Record (fix report)

Written by the fix skill to `.specify/bugs/<bugSlug>/fix.md`; the fix stage is
the **only** stage that modifies source code (FR-004). Consumed fields:

| Field                      | Values                                                     | Consumed by            |
| -------------------------- | ---------------------------------------------------------- | ---------------------- |
| `Status`                   | `applied` \| `partial` \| `not-applied`                    | `fix-outcome` script   |
| Deviations from Assessment | empty, or listed deviations (incl. "assessment was wrong") | `fix-outcome` findings |

**Routing rule** (`fix-outcome`): `applied` + no wrong-assessment deviation →
`outcome: "applied"` → `test`. `not-applied` or `partial`, or a deviation
recording that the assessment was wrong → `outcome: "re-assess"` with the
deviation as findings (a `partial` status carries a high-severity finding
naming the unremediated gap) → backward edge to `assess` (budgeted, R4). The fix stage's checkpoint
directive also stages the source paths it changed, keeping the repair durable
and attributable mid-run (R6).

## §6 Verification Report

Written by the test skill to `.specify/bugs/<bugSlug>/test.md`. The test stage
MUST NOT modify source code (FR-005 — dispatch obligation + audit trail).
Consumed field:

| Field    | Values                              | Consumed by             |
| -------- | ----------------------------------- | ----------------------- |
| `Result` | `verified` \| `partial` \| `failed` | `verify-verdict` script |

`verified` requires the original reproduction to have been exercised; a
passing suite without it is not sufficient (the skill's own over-claim rule,
enforced by the verdict parser recording reproduction-exercised evidence in
the verdict payload).

**Terminal not-a-bug path**: when triage emits `not-a-bug`, the run ends at the
terminal `report` stage with a structured completion report (inline artifact +
route note) and **zero commits**; a constitution bootstrapped earlier in the
same run stays an untracked precondition artifact, named in the report (the
scoped exception documented in plan.md's post-design re-check; SC-007).

## §7 Verdicts (structured routing decisions — FR-008)

Machine-readable JSON under `.rpiv/artifacts/verdicts/`, TypeBox-validated via
each stage's `outputSchema` (schemas in `contracts/verdicts.schema.md`).

| Verdict             | Produced by      | Outcome values                                                              |
| ------------------- | ---------------- | --------------------------------------------------------------------------- |
| TriageVerdict       | `triage`         | `unsupported` \| `not-a-bug` \| `bug`                                       |
| FixOutcomeVerdict   | `fix-outcome`    | `applied` \| `re-assess`                                                    |
| VerificationVerdict | `verify-verdict` | `verified` \| `partial` \| `failed`                                         |
| GuardVerdict        | `guard`          | Reuses the sibling `GuardVerdictSchema` + `bugSlug` field (additive, MINOR) |

Every verdict carries `bugSlug`, `outcome`, and a `findings[]` list
(severity-tagged, actionable) so halt reports and confirm checkpoints can name
outstanding findings without reading prose (SC-002/SC-003). Routing consumes
only these; prose reports are for humans.

## §8 Constitution

`.specify/memory/constitution.md` — checked by the `const-check` script (reuse
`sibling checkConstitution`): `exists` + `usable` (non-empty, readable) +
`initialized` (additive; false when the file is an un-initialized copy of the
spec-kit constitution template — normalized template equality, the
`.constitution-template.json` sha256 marker, or template placeholder tokens).
Missing **or template-matching** → `constitution` stage bootstraps it via
`speckit.constitution` (before any assessment). Exists but empty/unreadable →
halt with a clear reason distinct from missing (Edge Cases). Content quality
is never judged; template matching is a structural check (spec.md FR-002).

## §9 Checkpoint Commit

A durable commit on `bug/<bugSlug>` produced by the checkpoint lifecycle for
stages `assess`, `fix`, `test` (message:
`chore(spec-bug): checkpoint <stage> — bug <slug>`), reusing the sibling
`commitCheckpoint`. The terminal `commit` stage squashes all of the run's
checkpoint commits into **one** structured commit (FR-007); the branch history
after a completed run carries the single repair commit, and intermediate state
lives only in the bug directory (SC-006). Not-a-bug and unsupported runs
produce no commits at all.

## Entity relationships

```text
Bug Report ──(guard parses)──▶ Bug Run ──owns──▶ Bug Directory
                                                     ├── Assessment ──(triage parses)──▶ TriageVerdict
                                                     ├── Change Record ──(fix-outcome parses)──▶ FixOutcomeVerdict
                                                     └── Verification Report ──(verify-verdict parses)──▶ VerificationVerdict
Bug Run ──checkpointed by──▶ Checkpoint Commit(s) ──squashed into──▶ Terminal Commit
Constitution ◀──checked/bootstrapped by── const-check / constitution stages (precedes Assessment)
```
