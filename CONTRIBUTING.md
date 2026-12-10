# Contributing

Thanks for your interest! This project is in **early development** (v0.1.0,
pre-release) — see the banner in the [README](./README.md). APIs and formats
may change; bug reports and feedback are very welcome.

## Project layout

Single package: a pi extension (`src/extension.ts`) that registers the
`spec-build` and `spec-bug` rpiv workflows as built-ins on the
`@juicesharp/rpiv-workflow` runtime. Workflow definitions live in
`src/workflows/`; tests in `tests/` (unit + integration against the real
runtime registry).

## Spec-driven development

This project uses a [Spec Kit](https://github.github.io/spec-kit)-style
workflow:

- **Constitution**: [`.specify/memory/constitution.md`](./.specify/memory/constitution.md)
  — the project's overarching principles and quality gates. Read it before
  changing behavior; every specification, plan, and implementation slice is
  expected to cite the principles it satisfies.
- **Feature specs**: `specs/<nnn-slug>/` — `spec.md` (requirements),
  `plan.md`, `research.md`, `data-model.md`, `tasks.md`, `quickstart.md`, and
  `contracts/`.
- **Bug artifacts**: `.specify/bugs/<slug>/` — assessments and verdicts for
  bug-fix runs.

## Spec persistence: flow-back

This project uses the **flow-back spec** persistence model
([Spec Kit docs](https://github.github.io/spec-kit/how-to/persisting-specs.html#flow-back-spec)):
`spec.md`, `plan.md`, `tasks.md`, and the implementation are allowed to inform
each other.

In practice:

- **Reflect discoveries back.** When a bug fix, upstream change, or design
  correction alters behavior, update the affected spec artifacts as part of (or
  immediately after) the change — don't leave the docs describing pre-fix
  behavior.
- **The implementation is evidence, not intent.** When spec and code disagree,
  decide whether the code was wrong (fix the code) or the spec was stale
  (reconcile the spec), and record the decision.
- **Annotate corrections.** Superseded claims get an inline marker (e.g.
  "**(corrected post-…)**") rather than being silently rewritten, so history
  stays readable.
- **Audit after material changes.** Behavior-shaping changes should be followed
  by a spec-vs-code alignment pass; drift audits have been run this way
  (verdict journals in `.rpiv/artifacts/`).

Flow-back's known risk is **silent divergence** — lower-level artifacts
changing without the decision flowing back into `spec.md`. The conventions
above exist to prevent it; if you spot drift, please file it.

## Development setup

Requires Node ≥ 22.

```sh
npm ci
npm test             # vitest — unit + integration (real runtime registry)
npm run typecheck    # tsc --noEmit (strict)
npm run lint         # eslint + prettier
```

Integration tests exercise the extension against the **real** rpiv-workflow
registry — keep them meaningful: registration must be idempotent, graceful
under an absent or incompatible runtime, and user-level workflow definitions
must keep shadowing the built-ins.

## Commit conventions

- Conventional Commits: `feat:`, `fix:`, `docs:`, `chore:`, `refactor:` —
  scope by workflow or feature where useful (e.g. `fix(spec-bug): …`).
- Describe _why_, not just what; bug-fix commits may name the bug slug.
- Keep run/audit-trail artifacts (`.rpiv/`, `.specify/`) committed as-is — they
  are the project's audit history.

## Reporting bugs

Open an issue with: what you ran, the Pi/runtime setup, the observed behavior,
and relevant log lines (extension warnings are prefixed
`[rpiv-spec-kit-workflows]`). The package stores no credentials.
