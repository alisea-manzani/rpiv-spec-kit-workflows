# Known issues — `/wf spec-bug` queue

Bug reports staged for the `spec-bug` workflow. Each entry is a ready-to-run
trigger: copy the fenced line verbatim after `/wf spec-bug` (or trigger it as
written). Reports follow the workflow input contract: symptom, evidence,
expected behavior; slug pinned with `--slug` so re-triggers key on the same
bug.

---

## 1. fix-outcome routed to `re-assess` on benign "re-assessment" wording in Deviations

Trigger (single line):

```text
/wf spec-bug In src/steps/bug-verdicts.ts, parseFixOutcomeVerdict routes a successful fix back to assess as an infinite loop. WRONG_ASSESSMENT_RE (/assessment (?:was|is) wrong|root cause is elsewhere|re-?run .*assess|re-?assess/i) matches the word "re-assessment" in ordinary hedging prose. Observed in run 2026-12-09_20-44-33-0ad5: fix.md had Status "applied" with 93/93 tests green, but its "Deviations from Assessment" bullet ended with "...would need re-assessment" (about hypothetical upstream failure branches, not a wrong diagnosis). The regex matched, the verdict flipped to outcome "re-assess", and the workflow ping-ponged assess -> triage -> fix -> fix-outcome seven times over 31 minutes with identical assessments and identical deviation text (the open questions are reporter-environment evidence that cannot be closed from the repo, so re-assessment is a no-op). The run died with "Backward-jump limit exceeded: stage assess re-entered 4 times (max 3)" at stage 20 and the same failure for stage fix at stage 35. Expected behavior: a fix report with Status "applied" and no deviation affirmatively stating the diagnosis was wrong must route to test with outcome "applied". Hypothesized fix: tighten WRONG_ASSESSMENT_RE to affirmative statements only (e.g. drop the re-?assess and re-?run .*assess alternatives), and/or route on the Status field alone while keeping Deviations as advisory findings. Evidence: .rpiv/workflows/runs/2026-12-09_20-44-33-0ad5.jsonl (stages 4-35) and .rpiv/artifacts/verdicts/2026-12-09_20-44-33-0ad5/{triage,fix-outcome}.json in repo rpiv-workflow-telegram-bridge; grader at src/steps/bug-verdicts.ts parseFixOutcomeVerdict / WRONG_ASSESSMENT_RE. --slug fix-outcome-reassess-regex-loop
```

Notes (not part of the trigger):

- Secondary cosmetic defect spotted in the same run: triage findings contain a
  bare `[NEEDS CLARIFICATION]` entry alongside the full-text duplicates,
  suggesting `clarificationItems()` picks up both a heading and its bullet.
  Tracked here so the fix stage can close it in the same pass if desired.
- Run artifacts live in the sibling repo
  `/root/rpiv-workflow-telegram-bridge/.rpiv/` — the assess stage will not find
  them unless it looks there explicitly.
