# Quickstart Validation Guide

Runnable scenarios that prove the feature end-to-end. Contract references:
[contracts/extension-entry.md](contracts/extension-entry.md),
[contracts/package-manifest.md](contracts/package-manifest.md). Entity details:
[data-model.md](data-model.md).

## Prerequisites

- Node.js >= 22, this repo checked out on branch `003-package-as-rpiv-pi-extension`
- `npm ci` completed
- A pi coding-agent install (`pi` on PATH) for the manual scenarios
- A second pi environment (or a fresh `PI_HOME`-style scratch profile) **without**
  this package installed

## Automated gates (run first)

```bash
npm run typecheck   # strict TS passes with new entry + registration module
npm run lint        # eslint + prettier clean
npm test            # ALL suites: existing (unchanged) + new registration/extension tests
```

Expected: every suite green; existing test files byte-identical to the branch point
(FR-007).

## Scenario A — Package installs and both workflows appear (US1, SC-001)

1. `npm pack` in the repo root → tarball produced.
2. In the scratch pi environment, install the tarball (or `pi install <local path>`)
   so the package is discovered via its `pi.extensions` manifest.
3. Start a session; list workflows via the `/wf` surface.

**Expected**: `spec-build` and `spec-bug` are listed as built-ins (2 of 2, zero config
— SC-001). Without the package installed, neither appears (US1 acceptance 4).

## Scenario B — Behavioral parity (US1 acceptance 2–3, SC-002)

Trigger `spec-build <brief>` and `spec-bug <report>` from the installed package and
compare the run's stage sequence and artifact outputs against a run of the same
input from source.

**Expected**: identical stage graphs, inputs, and behavior; existing test suites
passing unchanged is the automated half of this check.

## Scenario C — Local overlay wins (US2, SC-004)

1. With the package installed, add a user- or project-level workflow definition named
   `spec-build` containing a trivial marker (e.g., a distinct artifact write).
2. Trigger `spec-build`.

**Expected**: the local definition runs; the built-in is shadowed. With no overlay,
the built-in appears under its own name with its declared version (US2 acceptance 2).

## Scenario D — Startup cost and failure containment (US3, SC-003/SC-005)

1. **Startup**: open sessions with and without the package; confirm no perceptible
   delay and that workflow definitions are not constructed at start (the entry's
   load graph contains no static runtime import — verifiable by inspection of
   `src/extension.ts` / `src/register-built-ins.ts`).
2. **Failure**: simulate a registration-time failure (e.g., temporarily shadow the
   runtime with an incompatible stub, or throw inside the provider thunk in a test
   harness).

**Expected**: session starts 100% of the time; a `[rpiv-spec-kit-workflows]` warning
names the failure; other extensions load; on first `/wf` the runtime surfaces the
provider failure as a load issue and the failed workflow is simply unavailable.

## Scenario E — Idempotency across scopes (FR-010)

Install the package at two scopes (e.g., global + project) in one environment, start
a session, list workflows.

**Expected**: each workflow appears exactly once; no duplicate-registration error.

## Scenario F — Docs-only onboarding (SC-006)

Following **only** the README's install section, a new user installs the package and
successfully triggers `spec-build` end-to-end on the first attempt.

**Expected**: first-attempt success; no undocumented step required.
