# Contract: Workflow Input (`/wf spec-bug`)

**Covers**: FR-001 (single entry point), FR-013 (confirmation-mode flag),
Edge Cases (empty/unusable report), research R5/R7/R8.

## Trigger syntax

```text
/wf spec-bug <bug report...> [--slug <bug-slug>] [--confirm] [--name <alias>]
```

- `<bug report>` — required free text: the symptom, reproduction steps, and
  expected behavior, or an equivalent evidence source (pasted stack trace,
  issue URL). Piped verbatim to the start stage (minus trigger, slug, and
  confirm tokens) and carried into the assess dispatch.
- `--slug <bug-slug>` — the bug name. Optional; honored **anywhere** in the
  argument and stripped from the report text. Normalized: lowercase,
  non-alphanumeric runs → `-`, hyphens collapsed/trimmed, ≤ 63 chars, MUST
  match `^[a-z0-9][a-z0-9-]*$`; a token that fails normalization halts naming
  the offending token (inference is never silently substituted).
- No `--slug` → the slug is derived deterministically in-script: first 6
  **meaningful** words of the stripped report (filler/function words skipped —
  the sibling guard's token rules), lowercase, non-alphanumeric runs → `-`,
  collapse/trim hyphens, truncate at a word boundary to ≤ 63 chars. No LLM
  extraction (constitution IV determinism).
- `--confirm` — optional token in **leading/trailing position only** (mirrors
  the `/wf --name` token rules); switches the run to confirmation mode. Its
  absence is the default: fully unattended (SC-001).
- `--name <alias>` — runner-native run alias; passed through untouched.

## Parsing contract (`guard` stage, script)

| Input        | Output field     | Rule                                                                                                                                               |
| ------------ | ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| raw argument | `report`         | Trimmed; `--slug`/`--confirm`/`--name` tokens removed                                                                                              |
| —            | `mode`           | `"confirm"` iff a `--confirm` token appears leading/trailing, else `"unattended"`                                                                  |
| —            | `bugSlug`        | Explicit `--slug` wins; else deterministic derivation (above); must resolve inside repo root as `.specify/bugs/<bugSlug>/`                         |
| `report`     | (rejection gate) | See rejection rules; a report that passes here may still be judged unintelligible by the assess skill (its own early-exit → `triage: unsupported`) |

## Rejection rules (fail loudly, actionable message)

- Empty or whitespace-only report → halt:
  `"bug report is empty; provide the symptom, reproduction steps, and expected behavior"`.
- Report shorter than 12 non-space characters → halt asking for more detail
  (guards against unusable reports producing unsupported assessments or empty
  repairs — Edge Cases).
- `--slug` token that does not normalize to a valid slug → halt naming the
  token.
- A run already `active` for the same `bugSlug` → refuse with the blocking
  run's id (FR-012; see stage-contracts `guard`). Runs for other slugs are
  unaffected.

## Confirmation-mode behavior contract

When `mode = "confirm"`, the run pauses at exactly two points, each a
parked-question checkpoint requiring an explicit go-ahead; **decline halts the
run** with a structured report naming the checkpoint (FR-013):

1. `assess-confirm` — after the assessment: diagnosis summary, proposed
   remediation, and severity, before any source change.
2. `verify-confirm` — after verification, before the commit: patch summary
   and verification evidence.

All other routing (triage, fix-outcome, verification verdicts) is mechanical
and never pauses. In `unattended` mode both checkpoints route through without
pausing (the edge function reads the mode flag, `readsData: false`).
