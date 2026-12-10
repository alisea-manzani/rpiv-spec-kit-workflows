# Contract: Package Manifest (`package.json`) and Packaging

Contract for making the project installable as a pi package (FR-001, FR-008, FR-009).
All changes are additive or metadata-level; no script or existing dependency changes.

## M1 — Identity

| Field         | Before                    | After       | Notes                                                                   |
| ------------- | ------------------------- | ----------- | ----------------------------------------------------------------------- |
| `name`        | `rpiv-spec-kit-workflows` | unchanged   | Stable identity; README explains it registers `spec-build` + `spec-bug` |
| `version`     | `1.0.0`                   | `1.1.0`     | MINOR per Constitution V (additive packaging capability)                |
| `private`     | `true`                    | **removed** | Required for installability (FR-001)                                    |
| `description` | (existing)                | updated     | Must state it registers both workflows as pi built-ins                  |

## M2 — pi manifest

```json
{
	"keywords": ["pi-package", "pi-extension", "workflow", "spec-kit"],
	"pi": {
		"extensions": ["./src/extension.ts"]
	}
}
```

- `pi-package` keyword: gallery/discovery eligibility (pi docs `packages.md`).
- `pi.extensions` points at the TypeScript entry; pi loads it via jiti — **no build
  step** (same shipping model as `@juicesharp/rpiv-workflow` and `@juicesharp/rpiv-pi`).
- Paths are package-root-relative.

## M3 — Dependencies

| Placement          | Package                           | Range     | Rationale                                                                                                                                                                      |
| ------------------ | --------------------------------- | --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `dependencies`     | `@juicesharp/rpiv-workflow`       | `^2.16.0` | FR-008: declared compatible range; pi installs package deps on install; `/startup` registrar surface exists in 2.16.0 (tested-against version). Remove from `devDependencies`. |
| `peerDependencies` | `typebox`                         | `*`       | Host-supplied by pi; `src/schemas/*` import it at runtime; mirrors rpiv-workflow's own peers. Add to `dependencies` only if install-graph testing shows it unresolved.         |
| `peerDependencies` | `@earendil-works/pi-coding-agent` | `*`       | Type-only import in `extension.ts`; host supplies it (pi docs).                                                                                                                |
| `devDependencies`  | (all existing)                    | unchanged | vitest/eslint/prettier/typescript stay dev-only.                                                                                                                               |

## M4 — `files` allowlist

```json
{ "files": ["src/", "docs/", "README.md"] }
```

Ship runtime source + user docs; exclude `specs/`, `tests/`, `.pi/`, `.specify/`,
`.rpiv/` from the install surface.

## M5 — Unchanged fields

`type: "module"`, `engines.node: ">=22"`, all `scripts` (`typecheck`, `lint`,
`format`, `test`) — quality gates are unchanged and must keep passing (FR-007).

## M6 — User-facing documentation (FR-009, SC-006)

README MUST state: install methods (local path / git URL / private registry —
publishing to npm public registry is out of scope), the two registered workflows
with names and declared versions, the lazy/first-`/wf` behavior, the override
behavior (user/project definitions of the same name shadow the built-ins), and the
runtime requirement (`@juicesharp/rpiv-workflow >=2.16.0` via rpiv-pi or standalone).

## M7 — Invariants

- No existing test, workflow, schema, or step file is modified (FR-007).
- `npm test`, `npm run typecheck`, `npm run lint` pass on the feature branch with the
  new manifest and sources.
- A pack-and-install dry run (`npm pack` → install into a scratch pi environment)
  surfaces both workflows — validated by `quickstart.md`.
