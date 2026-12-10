/**
 * Shared artifact collectors for the fixed-path spec-kit stages (T020/T021
 * wiring; constitution VI — shared logic extracted, not copy-pasted).
 *
 * The spec-kit stages write to deterministic paths (`specs/<dir>/spec.md`,
 * `plan.md`, `tasks.md`, `.specify/memory/constitution.md`,
 * `specs/<dir>/tech-stack.json`, checkpoint decisions). A fixed-path
 * collector enumerates exactly that file — disk-first, no transcript
 * scraping — and a tiny parser publishes `{ path }` as the typed channel.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { defineCollector, defineParser, fs, inline, type RunView } from "@juicesharp/rpiv-workflow";
import { isPlainObject, standardSchemaFromCheck } from "../schemas/standard.js";

export interface FixedPathOutcomeData {
	path: string;
}

/** Resolve the run's feature directory from the guard channel. */
export function featureDirectoryOf(state: RunView): string | undefined {
	return (state.named["guard"]?.at(-1)?.data as { featureDirectory?: string } | undefined)?.featureDirectory;
}

/**
 * Build a fixed-path outcome: the stage must write `file` under
 * `resolvePath(state, cwd)` (or the absolute `path` form).
 */
export function fixedPathOutcome(name: string, resolvePath: (state: RunView, cwd: string) => string | undefined) {
	return {
		name,
		// Marker: stages wired to this outcome MUST declare an explicit
		// `outputSchema` (see FixedPathOutcomeStandardSchema) — without one the
		// runtime falls back to the skill-contract registry keyed by the stage's
		// record name, and a record key colliding with a registered skill (the
		// `plan` bug: workflow-plan-stage-failure) validates the artifact
		// against an unrelated contract.
		fixedPath: true as const,
		collector: defineCollector({
			collect: (ctx) => {
				const path = resolvePath(ctx.state, ctx.cwd);
				if (!path) {
					return { kind: "fatal" as const, message: `${name}: cannot resolve the expected artifact path` };
				}
				const abs = join(ctx.cwd, path);
				if (!existsSync(abs)) {
					return {
						kind: "fatal" as const,
						message: `${name}: expected artifact ${path} was not produced by the stage`,
					};
				}
				return { kind: "ok" as const, artifacts: [{ handle: fs(path), role: "primary" as const }] };
			},
		}),
		parser: defineParser<FixedPathOutcomeData>({
			parse: (ctx) => {
				const path = resolvePath(ctx.state, ctx.cwd);
				if (!path) return { kind: "fatal" as const, message: `${name}: path unresolved` };
				return { kind: "ok" as const, payload: { kind: "artifact", data: { path } } };
			},
		}),
	};
}

/**
 * The `{ path }` payload every fixed-path outcome's parser emits, as a
 * Standard Schema v1 validator for stage `outputSchema` wiring. The parser
 * constructs the payload, so this validation always passes for well-formed
 * stages — its job is to OCCUPY the outputSchema slot so the skill-contract
 * fallback in `effectiveOutputSchemaOf` can never fire by record-key accident
 * (bug `workflow-plan-stage-failure`: the `plan` stage inherited rpiv's
 * `plan` skill contract requiring `phases`/`phase_count` frontmatter that
 * spec-kit plan.md never carries).
 */
export const FixedPathOutcomeStandardSchema = standardSchemaFromCheck<{ path: string }>(
	"spec-build/fixed-path-artifact",
	(value) => {
		if (!isPlainObject(value) || typeof value.path !== "string") {
			return { ok: false as const, issues: [{ message: "fixed-path artifact output must be { path: string }" }] };
		}
		return { ok: true as const, value: value as { path: string } };
	},
);

/** `specs/<featureDirectory>/spec.md` */
export const specOutcome = fixedPathOutcome("specify", (state, _cwd) => {
	const dir = featureDirectoryOf(state);
	return dir ? join(dir, "spec.md") : undefined;
});

/**
 * Fix-arm outcomes (T030/T031): each repair stage publishes on its OWN named
 * channel — the budget detector counts these channels (stage-contracts rule
 * 1). The repaired artifact stays at its deterministic feature-directory path.
 */
export const clarifyOutcome = fixedPathOutcome("clarify", (state, _cwd) => {
	const dir = featureDirectoryOf(state);
	return dir ? join(dir, "spec.md") : undefined;
});

export const planFixOutcome = fixedPathOutcome("plan-fix", (state, _cwd) => {
	const dir = featureDirectoryOf(state);
	return dir ? join(dir, "plan.md") : undefined;
});

/** all-fix repairs any of spec/plan/tasks — collect whichever exist. */
export const allFixOutcome = {
	name: "all-fix",
	// Same fixed-path marker + explicit-schema obligation as fixedPathOutcome
	// (the parser emits the same `{ path }` payload — the repaired directory).
	fixedPath: true as const,
	collector: defineCollector({
		collect: (ctx) => {
			const dir = featureDirectoryOf(ctx.state);
			if (!dir) {
				return { kind: "fatal" as const, message: "all-fix: cannot resolve the feature directory" };
			}
			const artifacts = ["spec.md", "plan.md", "tasks.md"]
				.map((f) => join(dir, f))
				.filter((rel) => existsSync(join(ctx.cwd, rel)))
				.map((rel) => ({ handle: fs(rel), role: "primary" as const }));
			if (artifacts.length === 0) {
				return {
					kind: "fatal" as const,
					message: "all-fix: no graded artifact was repaired by the stage",
				};
			}
			return { kind: "ok" as const, artifacts };
		},
	}),
	parser: defineParser<FixedPathOutcomeData>({
		parse: (ctx) => {
			const dir = featureDirectoryOf(ctx.state);
			if (!dir) return { kind: "fatal" as const, message: "all-fix: path unresolved" };
			return { kind: "ok" as const, payload: { kind: "artifact", data: { path: dir } } };
		},
	}),
};

/** `specs/<featureDirectory>/plan.md` */
export const planOutcome = fixedPathOutcome("plan", (state, _cwd) => {
	const dir = featureDirectoryOf(state);
	return dir ? join(dir, "plan.md") : undefined;
});

/** `specs/<featureDirectory>/tasks.md` */
export const tasksOutcome = fixedPathOutcome("tasks", (state, _cwd) => {
	const dir = featureDirectoryOf(state);
	return dir ? join(dir, "tasks.md") : undefined;
});

/** `.specify/memory/constitution.md` */
export const constitutionOutcome = fixedPathOutcome("constitution", (_state, _cwd) =>
	join(".specify", "memory", "constitution.md"),
);

/**
 * `specs/<featureDirectory>/tech-stack.json` — the stack-ask answer record
 * (contracts/tech-stack-choice.schema.md). Body-validated by the stage's
 * TechStackChoice `outputSchema`.
 */
export const stackChoiceOutcome = fixedPathOutcome("stack-choice", (state, _cwd) => {
	const dir = featureDirectoryOf(state);
	return dir ? join(dir, "tech-stack.json") : undefined;
});

/**
 * Confirmation-checkpoint decision JSON
 * (`.rpiv/artifacts/checkpoints/<runId>/<gate>-confirm.json`).
 */
export function checkpointDecisionOutcome(name: string) {
	return {
		name,
		collector: defineCollector({
			collect: (ctx) => {
				const path = join(".rpiv", "artifacts", "checkpoints", ctx.runId, `${name}.json`);
				if (!existsSync(join(ctx.cwd, path))) {
					return {
						kind: "fatal" as const,
						message: `${name} checkpoint did not record a decision at ${path}`,
					};
				}
				return { kind: "ok" as const, artifacts: [{ handle: fs(path), role: "primary" as const }] };
			},
		}),
		parser: defineParser({
			parse: (ctx) => {
				const path = join(".rpiv", "artifacts", "checkpoints", ctx.runId, `${name}.json`);
				try {
					const body = JSON.parse(readFileSync(join(ctx.cwd, path), "utf-8")) as { approved?: unknown };
					if (typeof body.approved !== "boolean") {
						return { kind: "fatal" as const, message: `${name} checkpoint decision lacks a boolean approved field` };
					}
					return { kind: "ok" as const, payload: { kind: "confirm", data: { approved: body.approved } } };
				} catch (err) {
					return { kind: "fatal" as const, message: `${name} checkpoint decision unreadable: ${String(err)}` };
				}
			},
		}),
	};
}
/**
 * Confirmation-checkpoint decision JSON
 * (`.rpiv/artifacts/checkpoints/<runId>/<gate>-confirm.json`).
 */
export function confirmOutcome(gate: "clarity" | "plan" | "all") {
	return checkpointDecisionOutcome(`${gate}-confirm`);
}

/**
 * 002 — lenient fixed-path outcome for the bug report stages (`assess`,
 * `fix`, `test`): the stage publishes `{ path }` regardless, and the file
 * is collected as an artifact only when it was produced. A MISSING report is
 * not a stage error here — it is the verdict script's input (`triage` maps
 * absence to `unsupported`; `fix-outcome`/`verify-verdict` fail loudly per
 * contracts/stage-contracts.md).
 */
export function bugReportOutcome(name: string, resolvePath: (state: RunView, cwd: string) => string | undefined) {
	const encoder = new TextEncoder();
	return {
		name,
		fixedPath: true as const,
		collector: defineCollector({
			collect: (ctx) => {
				const path = resolvePath(ctx.state, ctx.cwd);
				if (!path || !existsSync(join(ctx.cwd, path))) {
					// Absence is legitimate here (the verdict script decides what it
					// means) — but the runner rejects an empty artifact list, so the
					// stage publishes an inline absence marker instead.
					return {
						kind: "ok" as const,
						artifacts: [
							{
								handle: inline(encoder.encode(`${name}: no artifact produced`), "application/json"),
								role: "primary" as const,
							},
						],
					};
				}
				return { kind: "ok" as const, artifacts: [{ handle: fs(path), role: "primary" as const }] };
			},
		}),
		parser: defineParser<FixedPathOutcomeData>({
			parse: (ctx) => {
				const path = resolvePath(ctx.state, ctx.cwd);
				if (!path) return { kind: "fatal" as const, message: `${name}: path unresolved` };
				return { kind: "ok" as const, payload: { kind: "artifact", data: { path } } };
			},
		}),
	};
}
