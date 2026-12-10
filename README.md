# rpiv-spec-kit-workflows

A pi package that registers the two rpiv workflows **`spec-build`** (v2.0.0)
and **`spec-bug`** (v1.0.0) as **built-in workflows**, so a single `/wf`
trigger drives the full spec-kit lifecycle — specify → plan → tasks →
implement → converge — with quality gates, bounded fix loops, and onboarding
checkpoints.

- [`spec-build`](docs/spec-build.md) — automated spec-kit build workflow (declared version **2.0.0**)
- [`spec-bug`](docs/spec-bug.md) — automated spec-kit bug repair workflow (declared version **1.0.0**)

The package ships a thin extension entry (`src/extension.ts`, wired via the
`pi.extensions` manifest) that contributes both workflows to the
`@juicesharp/rpiv-workflow` runtime's built-in registry. Zero configuration:
install the package, and both workflows are discoverable and triggerable.

> **⚠️ Early development (v0.1.0, pre-release).** This package is extremely
> early in its lifecycle and its surface may change without notice between versions; use at
> your own risk in production Pi setups. Bug reports and feedback are very
> welcome — the spec docs under [`specs/`](./specs) describe intended
> behavior.

## Requirements

- Node.js >= 22
- The rpiv-workflow runtime at **>= 2.16.0** — either standalone
  (`@juicesharp/rpiv-workflow`) or as a sibling of `@juicesharp/rpiv-pi`
  (installed via `/rpiv-setup`). If the runtime is absent or older than
  2.16.0, the extension degrades gracefully: the session starts normally and
  a `[rpiv-spec-kit-workflows]` warning names the problem with install guidance.

## Install

Publishing to the public npm registry is out of scope; install from a local
path, a git URL, or a private registry:

```bash
# local path (directory or packed tarball)
pi install /path/to/rpiv-spec-kit-workflows
pi install ./rpiv-spec-kit-workflows-0.1.0.tgz

# git URL
pi install git:github.com/<org>/rpiv-spec-kit-workflows

# private registry
pi install npm:@your-org/rpiv-spec-kit-workflows
```

Use `-l` to install project-locally (`.pi/settings.json`) instead of globally.

## Registered workflows

After install, both workflows appear as built-ins:

| Workflow     | Declared version | Trigger                                   |
| ------------ | ---------------- | ----------------------------------------- |
| `spec-build` | 2.0.0            | `/wf spec-build <feature description...>` |
| `spec-bug`   | 1.0.0            | `/wf spec-bug <bug report...>`            |

Usage details for each workflow live in [`docs/`](docs/).

### Lazy behavior

Nothing is built at session start. Workflow definitions are constructed on
demand — at the first `/wf` use — via a lazy provider the runtime flushes
once and memoizes for the session. A registration-time failure (absent or
incompatible runtime, unexpected error) surfaces as a prefixed warning while
the session and all other extensions load normally; provider failures surface
as load issues on the first `/wf`.

### Overriding a built-in

Built-ins land in the **lowest merge layer**. A user-level or project-level
workflow definition with the same name (`spec-build` or `spec-bug`) **shadows
the built-in** — local customization always wins, and removing the overlay
restores the built-in.

## Development

```bash
npm ci
npm run typecheck   # strict TS, noEmit
npm run lint        # eslint + prettier
npm test            # vitest — unit + integration (real runtime registry)
```

See [CONTRIBUTING.md](./CONTRIBUTING.md) — dev setup, spec-driven workflow,
and our spec persistence convention (Spec Kit **flow-back**: discoveries flow
back into `spec.md`/`plan.md`/`tasks.md`; recorded in the
[constitution](./.specify/memory/constitution.md)).
