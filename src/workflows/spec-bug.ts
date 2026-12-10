/**
 * spec-bug — the automated spec-kit bug-repair workflow (002).
 *
 * One `/wf spec-bug <bug report...>` trigger drives one bug from report to
 * verified squashed commit:
 * guard → branch → const-check → (constitution) → assess → triage →
 * (assess-confirm) → fix → fix-outcome → test → verify-verdict →
 * (verify-confirm) → commit, with the not-a-bug terminal `report` stage and
 * the budgeted backward edges (fix-outcome→assess, verify-verdict→fix/assess).
 *
 * Authoritative graph: specs/002-spec-bug-workflow/contracts/stage-contracts.md
 *
 * VERSIONING (constitution Principle V):
 * - semver `SPEC_BUG_WORKFLOW_VERSION` below; the verdict schemas it
 *   publishes (`src/schemas/bug-verdict.ts`) declare their own version.
 * - Channel-schema changes are MAJOR.
 */
import {
	defineWorkflow,
	produces,
	acts,
	terminal,
	fs,
	inline,
	gitCommitOutcome,
	type RunView,
	type ScriptContext,
} from "@juicesharp/rpiv-workflow";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
	FixedPathOutcomeStandardSchema,
	bugReportOutcome,
	checkpointDecisionOutcome,
	constitutionOutcome,
} from "../steps/artifacts.js";
import { checkoutFeatureBranch } from "../steps/branch.js";
import { buildReconciliationNote } from "../steps/checkpoints.js";
import {
	assessPrompt,
	bugCommitPrompt,
	bugConfirmCheckpointPrompt,
	bugConstitutionPrompt,
	fixPrompt,
	testPrompt,
} from "../steps/bug-prompts.js";
import { parseBugInput } from "../steps/bug-input.js";
import { checkBugRunGuard } from "../steps/bug-guard.js";
import {
	bugConstCheckRoute,
	bugConfirmRoute,
	bugGuardRoute,
	fixOutcomeRoute,
	triageRoute,
	verifyRoute,
} from "../steps/bug-routes.js";
import {
	parseFixOutcomeVerdict,
	parseTriageVerdict,
	parseVerificationVerdict,
	writeVerdictArtifact,
} from "../steps/bug-verdicts.js";
import { checkConstitution } from "../steps/guard.js";
import type { VerdictFinding } from "../schemas/bug-verdict.js";
import {
	FixOutcomeVerdictStandardSchema,
	TriageVerdictStandardSchema,
	VerificationVerdictStandardSchema,
	type TriageVerdict,
	type VerificationVerdict,
} from "../schemas/bug-verdict.js";
import { GuardVerdictStandardSchema, type GuardVerdict } from "../schemas/run-guard.js";
import { standardSchemaFromCheck } from "../schemas/standard.js";

/** Workflow name (the `/wf` trigger token). */
export const SPEC_BUG_WORKFLOW_NAME = "spec-bug";
/** Semver version of this workflow's published contract. */
// 1.1.0 (bug constitution-checks-…, additive MINOR): the const-check channel
// gained the optional `initialized` boolean (template-copy constitutions are
// treated as un-initialized); pre-1.1.0 payloads omit it and route as
// initialized (unchanged behavior).
export const SPEC_BUG_WORKFLOW_VERSION = "1.1.0";

// ---------------------------------------------------------------------------
// Stage output shapes
// ---------------------------------------------------------------------------

/** Guard output: the GuardVerdict + the parsed bug identity downstream reads. */
export interface SpecBugGuardOutput extends GuardVerdict {
	report?: string;
	mode?: "unattended" | "confirm";
	bugSlug?: string;
	bugDirectory?: string;
}
const SpecBugGuardOutputSchema = standardSchemaFromCheck<SpecBugGuardOutput>("spec-bug/guard-output", (value) => {
	const base = GuardVerdictStandardSchema["~standard"].validate(value);
	if ("issues" in base) return { ok: false as const, issues: base.issues };
	return { ok: true as const, value: value as SpecBugGuardOutput };
});

interface ConstCheckOutput {
	exists: boolean;
	usable: boolean;
	/**
	 * Additive (1.1.0): false when missing, empty/unreadable, or template-
	 * matching. Absent in pre-1.1.0 payloads — routes treat absence as
	 * initialized (data-model §8).
	 */
	initialized?: boolean;
}
const ConstCheckOutputSchema = standardSchemaFromCheck<ConstCheckOutput>("spec-bug/const-check", (value) => {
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

const encoder = new TextEncoder();
function inlineJson(value: unknown) {
	return inline(encoder.encode(JSON.stringify(value)), "application/json");
}

/** The reconciliation note for a prompt dispatch, from the run trail (FR-010). */
function noteFor(ctx: ScriptContext): string | undefined {
	return buildReconciliationNote(ctx.cwd, ctx.input?.meta?.runId);
}
function guardDataOf(ctx: ScriptContext): SpecBugGuardOutput | undefined {
	return ctx.state.named["guard"]?.at(-1)?.data as SpecBugGuardOutput | undefined;
}
function bugSlugOf(ctx: ScriptContext): string {
	const slug = guardDataOf(ctx)?.bugSlug;
	if (!slug) throw new Error("spec-bug: no guard-allocated bugSlug in folded state");
	return slug;
}
function bugDirectoryOf(ctx: ScriptContext): string {
	const dir = guardDataOf(ctx)?.bugDirectory;
	if (!dir) throw new Error("spec-bug: no guard-allocated bugDirectory in folded state");
	return dir;
}
function latestData<T>(state: RunView, channel: string): T | undefined {
	return state.named[channel]?.at(-1)?.data as T | undefined;
}
function triageFindingsOf(ctx: ScriptContext): readonly VerdictFinding[] {
	return latestData<TriageVerdict>(ctx.state, "triage")?.findings ?? [];
}

/** The assess report path for the folded state (`.specify/bugs/<slug>/assessment.md`). */
function assessPathOf(state: RunView): string | undefined {
	const dir = latestData<{ bugDirectory?: string }>(state, "guard")?.bugDirectory;
	return dir ? join(dir, "assessment.md") : undefined;
}
function fixPathOf(state: RunView): string | undefined {
	const dir = latestData<{ bugDirectory?: string }>(state, "guard")?.bugDirectory;
	return dir ? join(dir, "fix.md") : undefined;
}
function testPathOf(state: RunView): string | undefined {
	const dir = latestData<{ bugDirectory?: string }>(state, "guard")?.bugDirectory;
	return dir ? join(dir, "test.md") : undefined;
}

/**
 * Confirm-checkpoint dispatch (FR-013): pause with the verdict summary and
 * require an explicit go-ahead; the decision JSON lands at the deterministic
 * checkpoint path the collector reads.
 */
function confirmStagePrompt(ctx: ScriptContext, checkpoint: "assess-confirm" | "verify-confirm"): string {
	const runId = ctx.input?.meta?.runId ?? "";
	const decisionPath = join(".rpiv", "artifacts", "checkpoints", runId, `${checkpoint}.json`);
	let summary: string;
	if (checkpoint === "assess-confirm") {
		const verdict = latestData<TriageVerdict>(ctx.state, "triage");
		const findings = (verdict?.findings ?? []).map((f) => `- [${f.severity}] ${f.message}`).join("\n");
		summary =
			`Diagnosis assessment for bug ${bugSlugOf(ctx)} (before any source change):\n` +
			(verdict
				? `triage outcome: ${verdict.outcome}${verdict.severity ? `, severity: ${verdict.severity}` : ""}\n`
				: "") +
			(findings || "- (no outstanding findings)") +
			`\nAssessment artifact: ${assessPathOf(ctx.state) ?? "(missing)"}`;
	} else {
		const verdict = latestData<VerificationVerdict>(ctx.state, "verify-verdict");
		const findings = (verdict?.findings ?? []).map((f) => `- [${f.severity}] ${f.message}`).join("\n");
		summary =
			`Verification evidence for bug ${bugSlugOf(ctx)} (before the commit):\n` +
			(verdict
				? `verification outcome: ${verdict.outcome}, reproduction exercised: ${verdict.reproductionExercised}\n`
				: "") +
			(findings || "- (no outstanding findings)") +
			`\nFix report: ${fixPathOf(ctx.state) ?? "(missing)"}\nVerification report: ${testPathOf(ctx.state) ?? "(missing)"}`;
	}
	return bugConfirmCheckpointPrompt({ checkpoint, decisionPath, summary, note: noteFor(ctx) });
}

// ---------------------------------------------------------------------------
// The workflow
// ---------------------------------------------------------------------------

export const specBugWorkflow = defineWorkflow({
	name: SPEC_BUG_WORKFLOW_NAME,
	description: `Automated spec-kit bug repair (${SPEC_BUG_WORKFLOW_VERSION})`,
	start: "guard",
	stages: {
		/** Input parse (contracts/workflow-input.md) + per-bug active-run guard (FR-012). */
		guard: produces.script({
			outputSchema: SpecBugGuardOutputSchema,
			run: (ctx) => {
				const parsed = parseBugInput(ctx.state.originalInput, { repoRoot: ctx.cwd });
				if (!parsed.ok) {
					return {
						kind: "guard",
						artifacts: [{ handle: inlineJson({ allow: false, reason: parsed.reason }) }],
						data: { allow: false, reason: parsed.reason },
					};
				}
				// FR-012: refuse a second run for a slug with an active run.
				const runGuard = checkBugRunGuard(parsed.bugSlug, ctx.cwd);
				if (!runGuard.allow) {
					return {
						kind: "guard",
						artifacts: [{ handle: inlineJson(runGuard) }],
						data: { ...runGuard, bugSlug: parsed.bugSlug, bugDirectory: parsed.bugDirectory },
					};
				}
				return {
					kind: "guard",
					artifacts: [
						{
							handle: inlineJson({
								allow: true,
								bugSlug: parsed.bugSlug,
								bugDirectory: parsed.bugDirectory,
								mode: parsed.mode,
							}),
						},
					],
					data: {
						allow: true,
						report: parsed.report,
						mode: parsed.mode,
						bugSlug: parsed.bugSlug,
						bugDirectory: parsed.bugDirectory,
					},
				};
			},
		}),
		/** `bug/<bugSlug>` from the trigger-time HEAD (FR-009; idempotent). */
		branch: acts.script({
			run: async (ctx) => {
				const branchName = `bug/${bugSlugOf(ctx)}`;
				const result = await checkoutFeatureBranch(ctx.cwd, branchName);
				if (!result.ok) {
					throw new Error(
						`branch stage: git failure — ${result.error} (the trigger-time branch must never receive run commits)`,
					);
				}
			},
		}),
		/** Constitution existence/usability (reuses the sibling check; FR-002). */
		"const-check": produces.script({
			outputSchema: ConstCheckOutputSchema,
			run: (ctx) => {
				const result = checkConstitution(ctx.cwd);
				return { kind: "const-check", artifacts: [{ handle: inlineJson(result) }], data: result };
			},
		}),
		/** Constitution bootstrap — ONLY when missing; never checkpoints (SC-007). */
		constitution: produces.prompt({
			outcome: constitutionOutcome,
			outputSchema: FixedPathOutcomeStandardSchema,
			prompt: (ctx) =>
				bugConstitutionPrompt({ description: guardDataOf(ctx)?.report ?? ctx.state.originalInput, note: noteFor(ctx) }),
		}),
		/** speckit.bug.assess dispatch — the report verbatim in, assessment.md out. */
		assess: produces.prompt({
			outcome: bugReportOutcome("assess", assessPathOf),
			outputSchema: FixedPathOutcomeStandardSchema,
			prompt: (ctx) => {
				const guard = guardDataOf(ctx);
				return assessPrompt({
					report: guard?.report ?? ctx.state.originalInput,
					bugSlug: bugSlugOf(ctx),
					bugDirectory: bugDirectoryOf(ctx),
					mode: guard?.mode === "confirm" ? "confirm" : "unattended",
					note: noteFor(ctx),
				});
			},
		}),
		/** Deterministic verdict extraction from assessment.md (FR-008). */
		triage: produces.script({
			outputSchema: TriageVerdictStandardSchema,
			run: (ctx) => {
				const path = assessPathOf(ctx.state);
				if (!path) throw new Error("triage: cannot resolve the assessment path");
				const content = existsSync(join(ctx.cwd, path)) ? readFileSync(join(ctx.cwd, path), "utf-8") : undefined;
				const verdict = parseTriageVerdict(content, { bugSlug: bugSlugOf(ctx) });
				const rel = writeVerdictArtifact(ctx.cwd, ctx.input?.meta?.runId ?? "unknown", "triage", verdict);
				return { kind: "triage", artifacts: [{ handle: fs(rel) }], data: verdict };
			},
		}),
		/** Confirmation checkpoint after the assessment (FR-013; confirm mode only). */
		"assess-confirm": produces.prompt({
			outcome: checkpointDecisionOutcome("assess-confirm"),
			prompt: (ctx) => confirmStagePrompt(ctx, "assess-confirm"),
		}),
		/** speckit.bug.fix dispatch — the ONLY source-modifying stage (FR-004). */
		fix: produces.prompt({
			outcome: bugReportOutcome("fix", fixPathOf),
			outputSchema: FixedPathOutcomeStandardSchema,
			prompt: (ctx) => {
				const dir = bugDirectoryOf(ctx);
				return fixPrompt({
					bugSlug: bugSlugOf(ctx),
					assessmentPath: join(dir, "assessment.md"),
					fixPath: join(dir, "fix.md"),
					findings: triageFindingsOf(ctx),
					note: noteFor(ctx),
				});
			},
		}),
		/** Deterministic verdict extraction from fix.md (missing ⇒ loud fail). */
		"fix-outcome": produces.script({
			outputSchema: FixOutcomeVerdictStandardSchema,
			run: (ctx) => {
				const path = fixPathOf(ctx.state);
				if (!path || !existsSync(join(ctx.cwd, path))) {
					throw new Error(
						`fix-outcome: expected artifact ${path ?? "fix.md"} was not produced — failing loudly (constitution IV)`,
					);
				}
				const verdict = parseFixOutcomeVerdict(readFileSync(join(ctx.cwd, path), "utf-8"), { bugSlug: bugSlugOf(ctx) });
				const rel = writeVerdictArtifact(ctx.cwd, ctx.input?.meta?.runId ?? "unknown", "fix-outcome", verdict);
				return { kind: "fix-outcome", artifacts: [{ handle: fs(rel) }], data: verdict };
			},
		}),
		/** speckit.bug.test dispatch — MUST NOT modify source (FR-005). */
		test: produces.prompt({
			outcome: bugReportOutcome("test", testPathOf),
			outputSchema: FixedPathOutcomeStandardSchema,
			prompt: (ctx) => {
				const dir = bugDirectoryOf(ctx);
				return testPrompt({
					bugSlug: bugSlugOf(ctx),
					assessmentPath: join(dir, "assessment.md"),
					fixPath: join(dir, "fix.md"),
					testPath: join(dir, "test.md"),
					note: noteFor(ctx),
				});
			},
		}),
		/** Deterministic verdict extraction from test.md (incl. the FR-005 downgrade). */
		"verify-verdict": produces.script({
			outputSchema: VerificationVerdictStandardSchema,
			run: (ctx) => {
				const path = testPathOf(ctx.state);
				if (!path || !existsSync(join(ctx.cwd, path))) {
					throw new Error(
						`verify-verdict: expected artifact ${path ?? "test.md"} was not produced — failing loudly (constitution IV)`,
					);
				}
				const verdict = parseVerificationVerdict(readFileSync(join(ctx.cwd, path), "utf-8"), {
					bugSlug: bugSlugOf(ctx),
				});
				const rel = writeVerdictArtifact(ctx.cwd, ctx.input?.meta?.runId ?? "unknown", "verify-verdict", verdict);
				return { kind: "verify-verdict", artifacts: [{ handle: fs(rel) }], data: verdict };
			},
		}),
		/** Confirmation checkpoint before the commit (FR-013; confirm mode only). */
		"verify-confirm": produces.prompt({
			outcome: checkpointDecisionOutcome("verify-confirm"),
			prompt: (ctx) => confirmStagePrompt(ctx, "verify-confirm"),
		}),
		/** Terminal commit: squash the run's checkpoints into one structured commit (FR-007). */
		commit: terminal({
			outcome: gitCommitOutcome,
			prompt: (ctx) =>
				bugCommitPrompt({
					branch: `bug/${bugSlugOf(ctx)}`,
					bugSlug: bugSlugOf(ctx),
					bugDirectory: bugDirectoryOf(ctx),
					note: noteFor(ctx),
				}),
		}),
		/** Terminal not-a-bug report: inline artifact + route note, zero commits (SC-007). */
		report: produces.script({
			run: (ctx) => {
				const verdict = latestData<TriageVerdict>(ctx.state, "triage");
				// SC-007 wording keys off the run trail, not file existence: the
				// constitution stage ran only when const-check found the file
				// missing OR template-matching (un-initialized) — a constitution
				// that merely existed before the run was never touched by it.
				const bootstrapped = (ctx.state.named["constitution"]?.length ?? 0) > 0;
				const lines = [
					`Bug run for ${bugSlugOf(ctx)} concluded: NOT A BUG.`,
					`Triage findings: ${(verdict?.findings ?? []).map((f) => `[${f.severity}] ${f.message}`).join("; ") || "(none recorded)"}`,
					"Zero source changes and zero commits were produced by this run.",
				];
				if (bootstrapped) {
					lines.push(
						"A constitution was bootstrapped during this run and stays an untracked precondition artifact (.specify/memory/constitution.md) — the scoped exception to the zero-commit comparison (SC-007).",
					);
				}
				return {
					kind: "report",
					artifacts: [
						{ handle: inlineJson({ outcome: "not-a-bug", bugSlug: bugSlugOf(ctx), report: lines.join("\n") }) },
					],
					data: { outcome: "not-a-bug", bugSlug: bugSlugOf(ctx) },
				};
			},
		}),
	},
	edges: {
		guard: bugGuardRoute("branch"),
		branch: "const-check",
		"const-check": bugConstCheckRoute("assess", "constitution"),
		constitution: "assess",
		assess: "triage",
		triage: triageRoute({ fixTarget: "fix", confirmTarget: "assess-confirm", reportTarget: "report" }),
		"assess-confirm": bugConfirmRoute({ checkpoint: "assess-confirm", passTarget: "fix" }),
		fix: "fix-outcome",
		"fix-outcome": fixOutcomeRoute({ testTarget: "test", reAssessTarget: "assess" }),
		test: "verify-verdict",
		"verify-verdict": verifyRoute({
			commitTarget: "commit",
			confirmTarget: "verify-confirm",
			partialTarget: "fix",
			failedTarget: "assess",
		}),
		"verify-confirm": bugConfirmRoute({ checkpoint: "verify-confirm", passTarget: "commit" }),
		commit: "stop",
		report: "stop",
	},
});

export default specBugWorkflow;
