# SC-005 Convergence Trial Record (T046)

Repeatable trial: `tests/integration/convergence-trial.test.ts` executes the
brief selection below end-to-end through the deterministic mock host in fresh
scratch repos. A brief reaches a **committed, converged state** when the run
succeeds with the terminal `commit` stage completed. The only permitted manual
interaction is the tech-stack answer (parked question on bare repos).

## Brief selection (fixed for repeatability)

| ID  | Scope  | Manifests | Brief                                                                                  |
| --- | ------ | --------- | -------------------------------------------------------------------------------------- |
| B1  | small  | yes       | add a health-check endpoint                                                            |
| B2  | small  | yes       | fix the login redirect bug                                                             |
| B3  | small  | no (bare) | add a CSV export endpoint to the reports service                                       |
| B4  | medium | yes       | build a user profile page with avatar upload and bio editing                           |
| B5  | medium | yes       | add rate limiting to the public API with per-key budgets                               |
| B6  | medium | no (bare) | introduce a typed event bus for cross-module notifications                             |
| B7  | large  | yes       | migrate the billing system to usage-based pricing with invoice generation              |
| B8  | large  | yes       | design and implement a multi-tenant workspace model with role-based access control     |
| B9  | large  | no (bare) | build a real-time analytics dashboard with streaming metrics and alerting              |
| B10 | large  | yes       | replatform the notification service onto a queue-backed delivery pipeline with retries |

## Results

**10/10 briefs reached a committed, converged state** (acceptance: ≥ 8).

| ID  | Scope  | Bare | Committed | Stack question parked                      |
| --- | ------ | ---- | --------- | ------------------------------------------ |
| B1  | small  | no   | ✅        | no (high-confidence inference)             |
| B2  | small  | no   | ✅        | no                                         |
| B3  | small  | yes  | ✅        | yes — answered `typescript/node-22/vitest` |
| B4  | medium | no   | ✅        | no                                         |
| B5  | medium | no   | ✅        | no                                         |
| B6  | medium | yes  | ✅        | yes                                        |
| B7  | large  | no   | ✅        | no                                         |
| B8  | large  | no   | ✅        | no                                         |
| B9  | large  | yes  | ✅        | yes                                        |
| B10 | large  | no   | ✅        | no                                         |

No brief required a manual stage invocation beyond the tech-stack answer; no
gate fix loop or budget halt triggered (all verdicts pass on the happy-path
scenario — the failure paths are covered separately by T029).

## Reproduction

```bash
npx vitest run tests/integration/convergence-trial.test.ts
```

The test prints `TRIAL-RESULTS:` JSON (per-brief `success`/`committed`/
`stackAsked`/`error`) and asserts ≥ 8 committed plus the bare/manifested
stack-question invariants.

## Re-validation after the all-gate `speckit.analyze` amendment (T062, 2026-12-07)

The SC-005 trial was re-run against the amended all-gate (T060: `speckit.analyze`
dispatch over spec + plan + tasks with the deterministic verdict fold replacing
the generic gate review; workflow contract 2.0.0). The full recorded brief
selection B1–B10 was re-executed unchanged — every brief exercises the all-gate,
so the whole selection is the affected subset.

**Result: 10/10 briefs reached a committed, converged state** (acceptance: ≥ 8)
— identical to the original T046 evidence above, now covering the amended
contract. Per-brief `success`/`committed`/`stackAsked` matched the original
record exactly (B3/B6/B9 parked and answered the tech-stack question; no brief
required any other manual interaction; no gate fix loop or budget halt
triggered — the folded all-gate verdict passed on every happy-path brief with
the default `medium` threshold recorded in each verdict's `maxSeverity` field).

Reproduction (same command as the original trial):

```bash
npx vitest run tests/integration/convergence-trial.test.ts
```
