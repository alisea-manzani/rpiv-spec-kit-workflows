/**
 * spec-build — the automated spec-kit build workflow.
 *
 * One `/wf spec-build <brief>` trigger drives the full spec-kit lifecycle:
 * guard → branch → const-check → specify → clarity-gate → stack → plan →
 * plan-gate → tasks → all-gate → implement → converge → commit.
 *
 * Authoritative graph: specs/001-spec-build-workflow/contracts/stage-contracts.md
 *
 * VERSIONING (constitution Principle V, T049):
 * - This workflow declares semver `SPEC_BUILD_WORKFLOW_VERSION` below.
 * - The spec-kit integration command set it composes is pinned to
 *   `PINNED_SPECKIT_INTEGRATION` (the `.pi/prompts/speckit.*` prompts);
 *   a lower integration is a hard incompatibility, not a soft drift.
 * - Channel-schema changes (verdict / tech-stack / guard) are MAJOR.
 */
import {
	defineWorkflow,
	produces,
	acts,
	terminal,
	fs,
	inline,
	gitCommitOutcome,
	type ScriptContext,
} from "@juicesharp/rpiv-workflow";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
	allFixOutcome,
	clarifyOutcome,
	confirmOutcome,
	constitutionOutcome,
	FixedPathOutcomeStandardSchema,
	planFixOutcome,
	planOutcome,
	specOutcome,
	tasksOutcome,
} from "../steps/artifacts.js";
import { checkoutFeatureBranch, deriveBranchName } from "../steps/branch.js";
import { buildReconciliationNote, checkpointDirective, commitCheckpoint } from "../steps/checkpoints.js";
import {
	analyzeAllOutcome,
	convergeOutcome,
	convergeRoute,
	constCheckRoute,
	confirmRoute,
	contradictionConvergeVerdict,
	findingsOf,
	gateRoute,
	guardRoute,
	latestVerdictOf,
	nextVerdictAttempt,
	stackRoute,
	verdictOutcome,
	verdictPathFor,
	verdictPathOf,
} from "../steps/gates.js";
import { checkConstitution, checkFeatureRunGuard, parseWorkflowInput, WORKFLOW_NAME } from "../steps/guard.js";
import {
	clarifyPrompt,
	commitPrompt,
	confirmCheckpointPrompt,
	convergePrompt,
	constitutionPrompt,
	fixPrompt,
	analyzePrompt,
	gateReviewPrompt,
	implementPrompt,
	planPrompt,
	specifyPrompt,
	tasksPrompt,
} from "../steps/prompts.js";
import {
	inferTechStack,
	settleInference,
	stackAskAnswerPath,
	stackAskOutcome,
	stackAskPrompt,
} from "../steps/stack.js";
import { GateVerdictStandardSchema, type GateVerdict } from "../schemas/verdict.js";
import { GuardVerdictStandardSchema, type GuardVerdict } from "../schemas/run-guard.js";
import { TechStackChoiceStandardSchema, type TechStackChoice } from "../schemas/tech-stack.js";
import { standardSchemaFromCheck } from "../schemas/standard.js";

/** Semver version of this workflow's published contract. */
// 2.0.0 (2026-12-07 amendment, constitution Principle V — MAJOR): the all-gate
// stage changed behavior (speckit.analyze dispatch + deterministic verdict
// fold replacing the generic gate review), the verdict schema gained the
// `critical` severity and the optional `maxSeverity` field, and the guard
// input gained the `--max-severity` token. Migration note: consumers reading
// `findings[].severity` must handle `critical`; verdict files on the `all`
// gate may now carry sub-threshold findings with `pass: true`.
// 2.1.0 (bug constitution-checks-…, additive MINOR): the const-check channel
// gained the optional `initialized` boolean — false when the constitution is
// missing, empty/unreadable, or matches the spec-kit constitution template
// (a fresh init's un-initialized copy). Pre-2.1.0 payloads omit the field and
// route as initialized (unchanged behavior).
export const SPEC_BUILD_WORKFLOW_VERSION = "2.1.0";

/** Pinned spec-kit pi integration minimum (manifest v1.4.8 prompts). */
export const PINNED_SPECKIT_INTEGRATION = ">=1.4.8";

/** Bounded verdict-retry policy (gate-verdict invariant 4: retry then halt). */
const VERDICT_MAX_RETRIES = 2;

// ---------------------------------------------------------------------------
// Stage output schemas
// ---------------------------------------------------------------------------

/** Guard output: the GuardVerdict + the parsed run identity downstream reads. */
export interface SpecBuildGuardOutput extends GuardVerdict {
	description?: string;
	mode?: "unattended" | "confirm";
	/** All-gate pass threshold from the `--max-severity` token (default medium). */
	maxSeverity?: "critical" | "high" | "medium" | "low";
	featureSlug?: string;
	featureDirectory?: string;
	sequence?: number;
}

const SpecBuildGuardOutputSchema = standardSchemaFromCheck<SpecBuildGuardOutput>("spec-build/guard-output", (value) => {
	const base = GuardVerdictStandardSchema["~standard"].validate(value);
	if ("issues" in base) return { ok: false as const, issues: base.issues };
	return { ok: true as const, value: value as SpecBuildGuardOutput };
});

interface ConstCheckOutput {
	exists: boolean;
	usable: boolean;
	/**
	 * Additive (2.1.0): false when missing, empty/unreadable, or template-
	 * matching. Absent in pre-2.1.0 payloads — routes treat absence as
	 * initialized (data-model §4).
	 */
	initialized?: boolean;
}

const ConstCheckOutputSchema = standardSchemaFromCheck<ConstCheckOutput>("spec-build/const-check", (value) => {
	if (
		typeof value === "object" &&
		value !== null &&
		typeof (value as ConstCheckOutput).exists === "boolean" &&
		typeof (value as ConstCheckOutput).usable === "boolean" &&
		((value as ConstCheckOutput).initialized === undefined ||
			typeof (value as ConstCheckOutput).initialized === "boolean")
	) {
		return { ok: true as const, value: value as ConstCheckOutput };
	}
	return {
		ok: false as const,
		issues: [{ message: "const-check output must be { exists: boolean; usable: boolean; initialized?: boolean }" }],
	};
});

interface StackStageOutput {
	confidence: "high" | "low";
	choice?: TechStackChoice;
}

const StackStageOutputSchema = standardSchemaFromCheck<StackStageOutput>("spec-build/stack-output", (value) => {
	if (typeof value !== "object" || value === null) {
		return { ok: false as const, issues: [{ message: "stack output must be an object" }] };
	}
	const o = value as StackStageOutput;
	if (o.confidence !== "high" && o.confidence !== "low") {
		return { ok: false as const, issues: [{ message: 'stack output confidence must be "high" or "low"' }] };
	}
	if (o.choice !== undefined) {
		const check = TechStackChoiceStandardSchema["~standard"].validate(o.choice);
		if ("issues" in check) return { ok: false as const, issues: check.issues };
	}
	return { ok: true as const, value: o };
});

const encoder = new TextEncoder();

function inlineJson(value: unknown) {
	return inline(encoder.encode(JSON.stringify(value)), "application/json");
}

/** The reconciliation note for a prompt dispatch, from the run trail (T048). */
function noteFor(ctx: ScriptContext): string | undefined {
	return buildReconciliationNote(ctx.cwd, ctx.input?.meta?.runId);
}

function guardDataOf(ctx: ScriptContext): SpecBuildGuardOutput | undefined {
	return ctx.state.named["guard"]?.at(-1)?.data as SpecBuildGuardOutput | undefined;
}

/**
 * T042 — confirmation-checkpoint dispatch: pause with the verdict summary and
 * require an explicit go-ahead; the decision JSON lands at the deterministic
 * checkpoint path the `confirmOutcome` collector reads. The child never
 * decides — it presents and records.
 */
function confirmStagePrompt(ctx: ScriptContext, gate: "clarity" | "plan" | "all", verdictChannel: string): string {
	const runId = ctx.input?.meta?.runId ?? "";
	const verdictOutput = latestVerdictOf(ctx.state, verdictChannel);
	const rationale = (verdictOutput?.data as { rationale?: string } | undefined)?.rationale ?? "(no rationale recorded)";
	return confirmCheckpointPrompt({
		gate,
		verdictPath: verdictPathOf(verdictOutput),
		decisionPath: join(".rpiv", "artifacts", "checkpoints", runId, `${gate}-confirm.json`),
		rationale,
		note: noteFor(ctx),
	});
}

// ---------------------------------------------------------------------------
// The workflow
// ---------------------------------------------------------------------------

export const specBuildWorkflow = defineWorkflow({
	name: WORKFLOW_NAME,
	description: `Automated spec-kit lifecycle (${SPEC_BUILD_WORKFLOW_VERSION}; spec-kit integration ${PINNED_SPECKIT_INTEGRATION})`,
	start: "guard",
	stages: {
		/** T018 — input parse + per-feature active-run guard (FR-001, FR-015). */
		guard: produces.script({
			outputSchema: SpecBuildGuardOutputSchema,
			run: (ctx) => {
				const parsed = parseWorkflowInput(ctx.state.originalInput, { repoRoot: ctx.cwd });
				if (!parsed.ok) {
					return {
						kind: "guard",
						artifacts: [{ handle: inlineJson({ allow: false, reason: parsed.reason }) }],
						data: { allow: false, reason: parsed.reason },
					};
				}
				const guard = checkFeatureRunGuard(parsed.featureDirectory, ctx.cwd);
				if (!guard.allow) {
					return {
						kind: "guard",
						artifacts: [{ handle: inlineJson(guard) }],
						data: { ...guard },
					};
				}
				return {
					kind: "guard",
					artifacts: [
						{
							handle: inlineJson({
								allow: true,
								featureDirectory: parsed.featureDirectory,
								maxSeverity: parsed.maxSeverity,
							}),
						},
					],
					data: {
						allow: true,
						description: parsed.description,
						mode: parsed.mode,
						maxSeverity: parsed.maxSeverity,
						featureSlug: parsed.featureSlug,
						featureDirectory: parsed.featureDirectory,
						sequence: parsed.sequence,
					},
				};
			},
		}),

		/** T019 — feature branch from the guard-allocated pair (FR-009). */
		branch: acts.script({
			run: async (ctx) => {
				const guard = guardDataOf(ctx);
				if (!guard?.featureDirectory) {
					throw new Error("branch stage: no guard-allocated feature directory in folded state");
				}
				const branchName = deriveBranchName(guard.featureDirectory);
				const result = await checkoutFeatureBranch(ctx.cwd, branchName);
				if (!result.ok) {
					throw new Error(
						`branch stage: git failure — ${result.error} (the trigger-time branch must never receive run commits)`,
					);
				}
			},
		}),

		/** T021 — constitution existence/usability check (FR-002; US3 adds routes). */
		"const-check": produces.script({
			outputSchema: ConstCheckOutputSchema,
			run: (ctx) => {
				const result = checkConstitution(ctx.cwd);
				return {
					kind: "const-check",
					artifacts: [{ handle: inlineJson(result) }],
					data: result,
				};
			},
		}),

		/**
		 * T038 — constitution creation stage (FR-002): runs ONLY when
		 * const-check reports a missing constitution; the workflow never edits
		 * an existing one. SC-006: its trail row precedes every specification
		 * artifact row (the graph edge constitution → specify enforces ordering).
		 */
		constitution: produces.prompt({
			outcome: constitutionOutcome,
			// Explicit schema — blocks skill-contract fallback (see
			// FixedPathOutcomeStandardSchema; bug workflow-plan-stage-failure).
			outputSchema: FixedPathOutcomeStandardSchema,
			prompt: (ctx) =>
				constitutionPrompt({
					description: guardDataOf(ctx)?.description ?? ctx.state.originalInput,
					note: noteFor(ctx),
				}),
		}),

		/** T020/T021 — speckit.specify dispatch. */
		specify: produces.prompt({
			outcome: specOutcome,
			outputSchema: FixedPathOutcomeStandardSchema,
			prompt: (ctx) => {
				const guard = guardDataOf(ctx);
				return specifyPrompt({
					description: guard?.description ?? ctx.state.originalInput,
					featureDirectory: guard?.featureDirectory ?? "specs/unknown",
					note: noteFor(ctx),
				});
			},
		}),

		/** T023 — clarity gate: grade-style review, GateVerdict channel. */
		"clarity-gate": produces.prompt({
			outcome: verdictOutcome("clarity"),
			outputSchema: GateVerdictStandardSchema,
			onInvalid: "retry",
			maxRetries: VERDICT_MAX_RETRIES,
			prompt: (ctx) => {
				const runId = ctx.input?.meta?.runId ?? "";
				const featureDirectory = guardDataOf(ctx)?.featureDirectory ?? "specs/unknown";
				return gateReviewPrompt({
					gate: "clarity",
					verdictPath: verdictPathFor(ctx.cwd, runId, "clarity", nextVerdictAttempt(ctx.cwd, runId, "clarity")),
					artifacts: { spec: join(featureDirectory, "spec.md") },
					note: noteFor(ctx),
				});
			},
		}),

		/** T042 — clarity confirmation checkpoint (confirmation mode only). */
		"clarity-confirm": produces.prompt({
			outcome: confirmOutcome("clarity"),
			prompt: (ctx) => confirmStagePrompt(ctx, "clarity", "clarity-verdicts"),
		}),

		/**
		 * T030 — clarify fix arm: resolves the clarity findings and re-publishes
		 * spec.md on its OWN channel (`clarify`) — the budget detector counts
		 * that channel (stage-contracts rule 1).
		 */
		clarify: produces.prompt({
			outcome: clarifyOutcome,
			outputSchema: FixedPathOutcomeStandardSchema,
			prompt: (ctx) => {
				const guard = guardDataOf(ctx);
				const featureDirectory = guard?.featureDirectory ?? "specs/unknown";
				return clarifyPrompt({
					specPath: join(featureDirectory, "spec.md"),
					findings: findingsOf(ctx.state, "clarity-verdicts"),
					note: noteFor(ctx),
				});
			},
		}),

		/** T022 — deterministic stack inference (FR-004; US3 adds the ask route). */
		stack: produces.script({
			outputSchema: StackStageOutputSchema,
			run: async (ctx) => {
				const inference = inferTechStack(ctx.cwd);
				const featureDirectory = guardDataOf(ctx)?.featureDirectory;
				const choice = settleInference(inference);
				if (choice && featureDirectory) {
					// The recorded choice artifact is written before plan may run
					// (tech-stack-choice invariant 1). The workflow's script stage
					// performs the deterministic write itself.
					const path = join(featureDirectory, "tech-stack.json");
					writeJsonArtifact(ctx.cwd, path, choice);
					// T052 — durable checkpoint on the feature branch (FR-010;
					// stage-contracts rule 5). The declared script step owns this
					// side effect; routing stays a pure function of folded state.
					const cp = await commitCheckpoint(ctx.cwd, "stack", [path]);
					if (!cp.ok) {
						throw new Error(`stack: checkpoint commit failed — ${cp.error}`);
					}
					return {
						kind: "stack",
						artifacts: [{ handle: fs(path), role: "primary" as const }],
						data: { confidence: "high" as const, choice },
					};
				}
				return {
					kind: "stack",
					artifacts: [{ handle: inlineJson(inference) }],
					data: { confidence: inference.confidence },
				};
			},
		}),

		/** speckit.plan dispatch — requires the recorded stack choice (invariant 1). */
		/**
		 * T040/T041 — the parked stack question: one ask_user_question with the
		 * ranked candidates as suggestions. The raw answer record is resolved by
		 * the collector's `resolveStackAsk` (code owns source/askedAt rules);
		 * the stage's TechStackChoice outputSchema is the validating artifact the
		 * edge into plan requires (invariant 1). A non-answer halts — never a
		 * silent default.
		 */
		"stack-ask": produces.prompt({
			outcome: stackAskOutcome(),
			outputSchema: TechStackChoiceStandardSchema,
			prompt: (ctx) => {
				const runId = ctx.input?.meta?.runId ?? "";
				const inference = inferTechStack(ctx.cwd);
				const answerPath = stackAskAnswerPath(runId);
				// T052 — the answer record is this stage's durable artifact;
				// checkpoint it on the feature branch (FR-010).
				return (
					`${stackAskPrompt({ candidates: inference.candidates, answerPath, note: noteFor(ctx) })}\n\n` +
					checkpointDirective("stack-ask", answerPath)
				);
			},
		}),

		plan: produces.prompt({
			outcome: planOutcome,
			// FIX (workflow-plan-stage-failure): the explicit schema is load-bearing
			// here — the stage record key `plan` collides with rpiv-pi's registered
			// `plan` skill, whose contract requires `phases`/`phase_count`
			// frontmatter. Without this outputSchema the runtime's
			// effectiveOutputSchemaOf fallback validated the stage's `{ path }`
			// payload against that unrelated contract, failing every spec-kit
			// plan.md and killing the stage on the retry settle timeout.
			outputSchema: FixedPathOutcomeStandardSchema,
			prompt: (ctx) => {
				const featureDirectory = guardDataOf(ctx)?.featureDirectory ?? "specs/unknown";
				return planPrompt({
					specPath: join(featureDirectory, "spec.md"),
					stackChoicePath: join(featureDirectory, "tech-stack.json"),
					note: noteFor(ctx),
				});
			},
		}),

		"plan-gate": produces.prompt({
			outcome: verdictOutcome("plan"),
			outputSchema: GateVerdictStandardSchema,
			onInvalid: "retry",
			maxRetries: VERDICT_MAX_RETRIES,
			prompt: (ctx) => {
				const runId = ctx.input?.meta?.runId ?? "";
				const featureDirectory = guardDataOf(ctx)?.featureDirectory ?? "specs/unknown";
				return gateReviewPrompt({
					gate: "plan",
					verdictPath: verdictPathFor(ctx.cwd, runId, "plan", nextVerdictAttempt(ctx.cwd, runId, "plan")),
					artifacts: { plan: join(featureDirectory, "plan.md") },
					note: noteFor(ctx),
				});
			},
		}),

		/** speckit.tasks dispatch. */
		/** T042 — plan confirmation checkpoint (confirmation mode only). */
		"plan-confirm": produces.prompt({
			outcome: confirmOutcome("plan"),
			prompt: (ctx) => confirmStagePrompt(ctx, "plan", "plan-verdicts"),
		}),

		/** T031 — plan-fix arm: repairs ONLY the plan per the plan verdict. */
		"plan-fix": produces.prompt({
			outcome: planFixOutcome,
			outputSchema: FixedPathOutcomeStandardSchema,
			prompt: (ctx) => {
				const guard = guardDataOf(ctx);
				const featureDirectory = guard?.featureDirectory ?? "specs/unknown";
				return fixPrompt({
					arm: "plan-fix",
					verdictPath: verdictPathOf(latestVerdictOf(ctx.state, "plan-verdicts")),
					artifacts: { plan: join(featureDirectory, "plan.md") },
					note: noteFor(ctx),
				});
			},
		}),

		tasks: produces.prompt({
			outcome: tasksOutcome,
			outputSchema: FixedPathOutcomeStandardSchema,
			prompt: (ctx) => {
				const featureDirectory = guardDataOf(ctx)?.featureDirectory ?? "specs/unknown";
				return tasksPrompt({
					specPath: join(featureDirectory, "spec.md"),
					planPath: join(featureDirectory, "plan.md"),
					note: noteFor(ctx),
				});
			},
		}),

		/**
		 * T060 — the all-gate (FR-006, amended 2026-12-07): dispatch
		 * `speckit.analyze` over spec + plan + tasks; the child writes the
		 * analysis report to the deterministic path and the deterministic fold
		 * (analyzeAllOutcome → computeAnalyzeVerdict) computes `pass` against
		 * the guard's `maxSeverity` threshold (default `medium`). An unparsable
		 * report fails schema validation into the bounded onInvalid retry →
		 * halt path — never a silent pass.
		 */
		"all-gate": produces.prompt({
			outcome: analyzeAllOutcome,
			outputSchema: GateVerdictStandardSchema,
			onInvalid: "retry",
			maxRetries: VERDICT_MAX_RETRIES,
			prompt: (ctx) => {
				const runId = ctx.input?.meta?.runId ?? "";
				const featureDirectory = guardDataOf(ctx)?.featureDirectory ?? "specs/unknown";
				const maxSeverity = guardDataOf(ctx)?.maxSeverity ?? "medium";
				return analyzePrompt({
					specPath: join(featureDirectory, "spec.md"),
					planPath: join(featureDirectory, "plan.md"),
					tasksPath: join(featureDirectory, "tasks.md"),
					reportPath: join(".rpiv", "artifacts", "analyze", runId, "report.json"),
					maxSeverity,
					note: noteFor(ctx),
				});
			},
		}),

		/** speckit.implement dispatch — converge gaps ride the re-entry prompt. */
		/** T042 — all confirmation checkpoint (confirmation mode only). */
		"all-confirm": produces.prompt({
			outcome: confirmOutcome("all"),
			prompt: (ctx) => confirmStagePrompt(ctx, "all", "all-verdicts"),
		}),

		/** T031 — all-fix arm: repairs spec/plan/tasks per the all verdict. */
		"all-fix": produces.prompt({
			outcome: allFixOutcome,
			outputSchema: FixedPathOutcomeStandardSchema,
			prompt: (ctx) => {
				const guard = guardDataOf(ctx);
				const featureDirectory = guard?.featureDirectory ?? "specs/unknown";
				const runId = ctx.input?.meta?.runId ?? "";
				// bug fix (workflow-failed-message-error-workflow, D2): on the
				// converge contradiction edge the findings to repair live in the
				// latest converge verdict + the deterministic convergence report —
				// the latest all verdict is necessarily passing (a failing all-gate
				// never lets the run reach implement/converge). All-gate fix-loop
				// entries keep the plain all-verdict reference.
				const convergeOut = contradictionConvergeVerdict(ctx.state);
				return fixPrompt({
					arm: "all-fix",
					verdictPath: verdictPathOf(latestVerdictOf(ctx.state, "all-verdicts")),
					...(convergeOut
						? {
								convergence: {
									verdictPath: verdictPathOf(convergeOut),
									reportPath: join(".rpiv", "artifacts", "converge", runId, "report.json"),
								},
							}
						: {}),
					artifacts: {
						spec: join(featureDirectory, "spec.md"),
						plan: join(featureDirectory, "plan.md"),
						tasks: join(featureDirectory, "tasks.md"),
					},
					note: noteFor(ctx),
				});
			},
		}),

		implement: produces.prompt({
			// T052 — the implement stage's artifact is the commit it lands. The
			// FR-010 checkpoint directive commits the stage's changes DURING the
			// session, so a porcelain workspace-diff collector would see an empty
			// tree and halt the run; gitCommitOutcome diffs HEAD before/after the
			// stage and always emits a sentinel (honest no-op when nothing landed).
			outcome: gitCommitOutcome,
			prompt: (ctx) => {
				const featureDirectory = guardDataOf(ctx)?.featureDirectory ?? "specs/unknown";
				const gaps = (ctx.state.named["converge-verdicts"]?.at(-1)?.data as GateVerdict | undefined)?.findings;
				return implementPrompt({
					tasksPath: join(featureDirectory, "tasks.md"),
					gaps,
					note: noteFor(ctx),
				});
			},
		}),

		/** T024/T053 — speckit.converge + deterministic tasks-diff AND spec-contradiction verdict. */
		converge: produces.prompt({
			outcome: convergeOutcome,
			outputSchema: GateVerdictStandardSchema,
			onInvalid: "retry",
			maxRetries: VERDICT_MAX_RETRIES,
			prompt: (ctx) => {
				const runId = ctx.input?.meta?.runId ?? "";
				const featureDirectory = guardDataOf(ctx)?.featureDirectory ?? "specs/unknown";
				return convergePrompt({
					tasksPath: join(featureDirectory, "tasks.md"),
					reportPath: join(".rpiv", "artifacts", "converge", runId, "report.json"),
					note: noteFor(ctx),
				});
			},
		}),

		/** T025 — terminal commit: squash the checkpoints (FR-009; research R8). */
		commit: terminal({
			outcome: gitCommitOutcome,
			prompt: (ctx) => {
				const guard = guardDataOf(ctx);
				const branch = guard?.featureDirectory ? deriveBranchName(guard.featureDirectory) : "(unknown)";
				return commitPrompt({
					branch,
					featureDirectory: guard?.featureDirectory ?? "specs/unknown",
					note: noteFor(ctx),
				});
			},
		}),
	},
	edges: {
		guard: guardRoute("branch"),
		branch: "const-check",
		"const-check": constCheckRoute,
		constitution: "specify",
		specify: "clarity-gate",
		"clarity-gate": gateRoute({
			gate: "clarity",
			verdictChannel: "clarity-verdicts",
			passTarget: "stack",
			fixStage: "clarify",
			confirm: { stage: "clarity-confirm" },
		}),
		clarify: "clarity-gate",
		"clarity-confirm": confirmRoute({ gate: "clarity", passTarget: "stack" }),
		// T041 — confirmation mode always asks; unattended+high goes straight to plan.
		stack: stackRoute({ askTarget: "stack-ask" }),
		"stack-ask": "plan",
		plan: "plan-gate",
		"plan-gate": gateRoute({
			gate: "plan",
			verdictChannel: "plan-verdicts",
			passTarget: "tasks",
			fixStage: "plan-fix",
			confirm: { stage: "plan-confirm" },
		}),
		"plan-fix": "plan-gate",
		"plan-confirm": confirmRoute({ gate: "plan", passTarget: "tasks" }),
		tasks: "all-gate",
		"all-gate": gateRoute({
			gate: "all",
			verdictChannel: "all-verdicts",
			passTarget: "implement",
			fixStage: "all-fix",
			confirm: { stage: "all-confirm" },
		}),
		"all-fix": "all-gate",
		"all-confirm": confirmRoute({ gate: "all", passTarget: "implement" }),
		implement: "converge",
		// T034/T054/T066 — converge fail splits by the findings' artifact values:
		// appended tasks re-enter implement (which already reads the converge
		// findings as gaps); a spec contradiction routes to the all-fix arm for
		// re-judgment through all-gate before implement is re-entered (spec
		// chart contradiction edge; FR-008). Fail edges carry no arrival
		// counter — the runner's backward-jump cap is the sole budget (rule 1).
		converge: convergeRoute({
			failTarget: "implement",
			contradictionTarget: "all-fix",
		}),
		commit: "stop",
	},
});

export default specBuildWorkflow;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function writeJsonArtifact(cwd: string, relPath: string, value: unknown): void {
	mkdirSync(join(cwd, relPath, ".."), { recursive: true });
	writeFileSync(join(cwd, relPath), `${JSON.stringify(value, null, 2)}\n`);
}
