# Contract: Workflow Input (`/wf spec-build`)

**Covers**: FR-001 (single entry point), FR-014 (confirmation-mode flag),
Edge Cases (empty/unusable description), research R6.

## Trigger syntax

```text
/wf spec-build <feature description...> [--confirm] [--name <slug>] [--slug <slug>] [--max-severity <critical|high|medium|low>]
```

- `<feature description>` — required free text (one sentence or a paragraph)
  describing the feature to build. Piped verbatim to the start stage (minus
  trigger and slug-override tokens).
- `--confirm` — optional token; switches the run to confirmation mode
  (go-ahead pause after each quality-gate summary). Its **absence is the
  default: fully unattended** (SC-001). Only leading/trailing position is
  honored; anywhere else it stays description text (mirrors `/wf --name`
  token rules).
- `--name <slug>` — runner-native run alias; passed through untouched.
- `--max-severity <critical|high|medium|low>` — optional token; sets the
  all-gate pass threshold (maximum tolerated finding severity; FR-006).
  **Absence is the default: `medium`** — `high`/`critical` findings fail the
  all-gate. Any other value is rejected loudly (fail-loudly rule below);
  honored like `--confirm` (leading/trailing position only).
- `--slug <slug>` / `--slug=<slug>` / `slug=<slug>` — optional explicit
  feature-slug override, honored **anywhere** in the argument. It wins over
  inference and is stripped from the description. Any leading numeric segment
  is dropped (e.g. `slug=002-csv-export` yields slug `csv-export`; the `NNN`
  prefix is owned by the sequence allocator, so the directory is
  `specs/<NNN>-csv-export`).

## Parsing contract (`guard` stage, script)

| Input               | Output field                      | Rule                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| ------------------- | --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| raw argument string | `description`                     | Trimmed; `--confirm`/`--name`/`--max-severity` tokens removed; `slug=`/`--slug` override token removed                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| —                   | `mode`                            | `"confirm"` iff a `--confirm` token appears in a leading/trailing position (per trigger syntax), else `"unattended"`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| —                   | `maxSeverity`                     | Value of the `--max-severity` token (`"critical" \| "high" \| "medium" \| "low"`), else `"medium"`; consumed by the all-gate verdict fold only (gate-verdict.schema.md All-gate special case)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `description`       | `featureDirectory`, `featureSlug` | Derived spec directory (`specs/<NNN>-<slug>`); an explicit `slug=`/`--slug` token (honored anywhere) wins: normalized (lowercase, non-alphanumeric runs → `-`, hyphens collapsed/trimmed) with any leading numeric segment dropped (the `NNN` prefix belongs to the allocator). Otherwise the slug is derived deterministically in-script: take the first 6 **meaningful** words of the mode-token-stripped description — filler/function words are skipped (articles, prepositions, pronouns, modals, politeness, and desire verbs like _I'd like / we want / please_) — lowercase, replace non-alphanumeric runs with `-`, collapse/trim hyphens, truncate at a word boundary to ≤ 63 chars; MUST match `^[a-z0-9][a-z0-9-]*$` or halt with an actionable message (constitution IV determinism — no LLM noun-phrase extraction); `featureDirectory` MUST resolve inside the repository root (data-model.md §1) — otherwise halt with `"feature directory resolves outside the repository root"` |
| (sequence)          | `NNN`                             | At guard time, scan existing `specs/NNN-*` directories and allocate the next free three-digit sequence for the slug; the allocated pair `(NNN, featureSlug)` fixes both `featureDirectory` and the branch name (`branch` stage derives it only from this pair, data-model.md §7 invariant 2)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |

## Rejection rules (fail loudly, actionable message)

- Empty or whitespace-only description → halt with
  `"feature description is empty; provide a sentence describing the feature"`.
- Description shorter than 12 non-space characters → halt asking for more
  detail (guards against unusable briefs producing empty specs).
- Explicit `slug=`/`--slug` token that does not normalize to a valid slug
  (e.g. `slug=002` — only a numeric segment) → halt naming the offending
  token; inference is not silently substituted.
- `--max-severity` token with a value outside
  `critical|high|medium|low` → halt naming the offending token; the default
  is not silently substituted.
- Slug collision with an existing **completed/halted** feature directory →
  the run may reuse the directory only if that directory's run is terminal;
  otherwise the FR-015 guard applies (see `run-guard.schema.md`).

## Confirmation-mode behavior contract

When `mode = "confirm"`: after each gate stage summarizes its verdict, the run
pauses at that gate's checkpoint with the verdict summary and requires an
explicit go-ahead; **decline halts the run** with a structured report naming
the gate (FR-014). When `mode = "unattended"`: checkpoint stages route
through without pausing; the stack checkpoint infers instead of asking unless
inference confidence is low.
