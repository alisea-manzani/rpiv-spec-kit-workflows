/**
 * Prompt builders for the spec-kit stage dispatches (T020; research R2:
 * compose existing prompts, never reimplement).
 *
 * Each builder is a PURE exported function (FR-013 — invocable without
 * instantiating the workflow graph) emitting a dispatch prompt for the
 * corresponding spec-kit prompt command with its upstream artifact paths
 * embedded via `reads:`-style labelled flags per contracts/stage-contracts.md.
 *
 * The crash-resume reconciliation note (T048) is appended by the trail-scan
 * helper in checkpoints.ts — builders receive it as an optional `note` and
 * contain no note logic of their own.
 */
import type { GateFinding } from "../schemas/verdict.js";
import { checkpointDirective } from "./checkpoints.js";

/** `reads:`-style labelled artifact references (label → repo-relative path). */
export type ArtifactRefs = Readonly<Record<string, string>>;

function refsFlag(refs: ArtifactRefs): string {
	return Object.entries(refs)
		.map(([label, path]) => `--${label} ${path}`)
		.join(" ");
}

function withNote(prompt: string, note: string | undefined): string {
	return note ? `${prompt}\n\n${note}` : prompt;
}

/**
 * Append the durable-checkpoint directive (T052; FR-010; stage-contracts
 * rule 5) to a non-gate stage's dispatch prompt. Gate, confirmation-
 * checkpoint, and terminal-commit prompts never carry it — gates persist
 * verdict files, confirmations persist decisions, and the terminal commit
 * SQUASHES the checkpoints instead of adding one.
 */
function withCheckpoint(prompt: string, note: string | undefined, stage: string, addSpec: string): string {
	return `${withNote(prompt, note)}\n\n${checkpointDirective(stage, addSpec)}`;
}

/**
 * Bug dispatch-bypasses-skills: stage dispatches referenced spec-kit skills by
 * bare name ("Run the spec-kit stage prompt `speckit.X`") with no loadable
 * path, so dispatched agents followed the skill contract only when they
 * happened to discover `.pi/prompts/` on their own. Every spec-kit stage
 * prompt now names the skill's repo-relative path and makes reading it first
 * mandatory; pipeline-specific obligations are stated as an ADDENDUM that
 * extends the skill contract instead of competing with it.
 */
function skillPath(name: string): string {
	return `.pi/prompts/speckit.${name}.md`;
}

function skillLoad(name: string): string {
	return (
		`This stage's governing contract is the spec-kit skill \`${skillPath(name)}\` — ` +
		`READ THAT FILE FIRST and follow it, including its extension-hook checks and ` +
		`pre-execution steps. The dispatch below supplies the stage arguments and any ` +
		`pipeline addendum; neither replaces the skill contract.\n\n`
	);
}

/** speckit.specify — the feature brief in, `specs/<slug>/spec.md` out. */
export function specifyPrompt(i: { description: string; featureDirectory: string; note?: string }): string {
	return withCheckpoint(
		skillLoad("specify") +
			`Run the spec-kit stage prompt \`speckit.specify\` with the following arguments:\n` +
			`--description "${i.description}"\n` +
			`--feature-directory ${i.featureDirectory}\n` +
			`Write the specification to ${i.featureDirectory}/spec.md. ` +
			`Compose the existing speckit.specify prompt — do not reimplement its behavior.`,
		i.note,
		"specify",
		`${i.featureDirectory}/spec.md`,
	);
}

/** speckit.clarify — spec + gate findings in, updated spec + answers out. */
export function clarifyPrompt(i: { specPath: string; findings: readonly GateFinding[]; note?: string }): string {
	const findings = i.findings.map((f) => `- [${f.severity}] (${f.artifact}) ${f.detail}`).join("\n");
	return withCheckpoint(
		skillLoad("clarify") +
			`Run the spec-kit stage prompt \`speckit.clarify\` with the following arguments:\n` +
			`--spec ${i.specPath}\n` +
			`Resolve the clarity-gate findings below, updating the specification and recording the clarification answers:\n` +
			`${findings}`,
		i.note,
		"clarify",
		i.specPath,
	);
}

/** speckit.constitution — bootstrap the project constitution when missing. */
export function constitutionPrompt(i: { description: string; note?: string }): string {
	return withCheckpoint(
		skillLoad("constitution") +
			`Run the spec-kit stage prompt \`speckit.constitution\` with the following arguments:\n` +
			`--description "${i.description}"\n` +
			`Write the constitution to .specify/memory/constitution.md. ` +
			`Never edit an existing constitution — this stage only runs when one is missing.`,
		i.note,
		"constitution",
		".specify/memory/constitution.md",
	);
}

/** speckit.plan — spec + recorded stack choice in, `plan.md` out. */
export function planPrompt(i: { specPath: string; stackChoicePath: string; note?: string }): string {
	return withCheckpoint(
		skillLoad("plan") +
			`Run the spec-kit stage prompt \`speckit.plan\` with the following arguments:\n` +
			`--spec ${i.specPath}\n` +
			`--stack-choice ${i.stackChoicePath}\n` +
			`The recorded tech-stack choice is mandatory input (contracts/tech-stack-choice.schema.md invariant 1) — ` +
			`plan only against the recorded stack. Write the plan to ${i.specPath.replace(/spec\.md$/, "plan.md")}.`,
		i.note,
		"plan",
		i.specPath.replace(/spec\.md$/, "plan.md"),
	);
}

/** speckit.tasks — spec + plan in, `tasks.md` out. */
export function tasksPrompt(i: { specPath: string; planPath: string; note?: string }): string {
	return withCheckpoint(
		skillLoad("tasks") +
			`Run the spec-kit stage prompt \`speckit.tasks\` with the following arguments:\n` +
			`--spec ${i.specPath}\n` +
			`--plan ${i.planPath}\n` +
			`Write the task breakdown to ${i.planPath.replace(/plan\.md$/, "tasks.md")}.`,
		i.note,
		"tasks",
		i.planPath.replace(/plan\.md$/, "tasks.md"),
	);
}

/** speckit.implement — tasks in, code + task progress out; converge gaps on re-entry. */
export function implementPrompt(i: { tasksPath: string; gaps?: readonly GateFinding[]; note?: string }): string {
	const gaps = i.gaps && i.gaps.length > 0 ? `\n--gaps "${i.gaps.map((g) => g.detail).join("; ")}"` : "";
	return withCheckpoint(
		skillLoad("implement") +
			`Run the spec-kit stage prompt \`speckit.implement\` with the following arguments:\n` +
			`--tasks ${i.tasksPath}${gaps}\n` +
			(i.gaps && i.gaps.length > 0
				? `This is a converge re-entry: close the outstanding gaps above, then update task progress in ${i.tasksPath}.\n`
				: ""),
		i.note,
		"implement",
		// The stage's product is the code changes plus task progress — the whole
		// working tree belongs in the checkpoint.
		"-A",
	);
}

/** speckit.converge — deterministic tasks-diff judgment; report write target embedded. */
export function convergePrompt(i: { tasksPath: string; reportPath: string; note?: string }): string {
	return withCheckpoint(
		skillLoad("converge") +
			`Run the spec-kit stage prompt \`speckit.converge\` with the following arguments:\n` +
			`--tasks ${i.tasksPath}\n` +
			`Converge the implementation against the specification per the skill: append any outstanding ` +
			`tasks to ${i.tasksPath} (zero appended tasks means converged). ` +
			`PIPELINE ADDENDUM (extends the skill's append-only contract for this dispatch only; the skill ` +
			`file itself is unmodified): additionally record the specification contradictions in the JSON ` +
			`report at ${i.reportPath} as {"specContradictions": [{"detail": "...", "status": "open" | ` +
			`"resolved", "resolution": "<resolving task id or mechanical proof>"}]}. Record ONLY ` +
			`currently-UNRESOLVED contradictions with "status": "open". If a contradiction recorded in ` +
			`an earlier attempt of this run has since been resolved (its resolving task is checked in ` +
			`${i.tasksPath}, or the fix is mechanically demonstrable in the code), keep the record and ` +
			`set "status": "resolved" with the resolving task named in "resolution" — marking an entry ` +
			`resolved PRESERVES it for audit and is NOT narrowing the specification; never delete a ` +
			`record. This report write is the ONLY extra write permitted beyond the skill's tasks.md ` +
			`append; do NOT silently narrow the specification.`,
		i.note,
		"converge",
		i.tasksPath,
	);
}

/**
 * Grade-style readiness review dispatch — writes a GateVerdict JSON to the
 * deterministic verdict path (contracts/gate-verdict.schema.md). Used for the
 * clarity/plan gates; the all-gate rides the deterministic `speckit.analyze`
 * fold instead (T060 — `analyzePrompt` + gates.ts `analyzeAllOutcome`).
 */
export function gateReviewPrompt(i: {
	gate: "clarity" | "plan";
	verdictPath: string;
	artifacts: ArtifactRefs;
	note?: string;
}): string {
	return withNote(
		`You are a readiness judge for the spec-build workflow. Review the graded artifacts and write a GateVerdict ` +
			`JSON file to ${i.verdictPath} with EXACTLY these fields:\n` +
			`{"gate": "${i.gate}", "pass": <boolean — the only routing discriminator>, ` +
			`"rationale": "<non-empty machine-auditable summary>", ` +
			`"findings": [{"severity": "high"|"medium"|"low", "artifact": "spec"|"plan"|"tasks"|"implementation", ` +
			`"detail": "<what must change>"}], "attempt": <integer >= 1>}\n` +
			`Invariant: findings must be EMPTY if and only if pass is true. Do not route on prose — the verdict ` +
			`fields are the contract.\n` +
			`Graded artifacts:\n${refsFlag(i.artifacts)}`,
		i.note,
	);
}

/**
 * T060 — all-gate dispatch (FR-006): `speckit.analyze` over spec + plan +
 * tasks (non-mutating cross-artifact analysis). The verdict is NOT an LLM
 * judgment: the deterministic fold in gates.ts (`analyzeAllOutcome` /
 * `computeAnalyzeVerdict`) consumes the JSON report the child writes to the
 * deterministic path and computes `pass` against the run's max-severity
 * threshold — the addendum extends the skill's read-only contract for this
 * dispatch only, exactly like the converge report write.
 */
export function analyzePrompt(i: {
	specPath: string;
	planPath: string;
	tasksPath: string;
	reportPath: string;
	maxSeverity: string;
	note?: string;
}): string {
	return withNote(
		skillLoad("analyze") +
			`Run the spec-kit stage prompt \`speckit.analyze\` with the following arguments:\n` +
			`--spec ${i.specPath}\n` +
			`--plan ${i.planPath}\n` +
			`--tasks ${i.tasksPath}\n` +
			`Analyze cross-artifact consistency, duplication, ambiguity, and coverage across the three artifacts per the skill. ` +
			`PIPELINE ADDENDUM (extends the skill's read-only contract for this dispatch only; the skill ` +
			`file itself is unmodified): additionally write the analysis findings as JSON to ${i.reportPath} ` +
			`in the shape {"findings": [{"severity": "CRITICAL"|"HIGH"|"MEDIUM"|"LOW", "artifact": ` +
			`"spec"|"plan"|"tasks"|"implementation", "detail": "<actionable finding>"}]} — an empty ` +
			`findings array when the analysis is clean. This report write is the ONLY extra write permitted ` +
			`beyond the skill's analysis; do NOT modify the analyzed artifacts. A deterministic fold (not an ` +
			`LLM judgment) consumes this report against the run's max-severity threshold (${i.maxSeverity}): ` +
			`findings ranked above it fail the gate; sub-threshold findings are recorded for audit.`,
		i.note,
	);
}

/**
 * Fix-stage dispatch (amend-style repair) — plan-fix / all-fix / clarify arms
 * consume the verdict findings and repair the artifacts per their authority.
 */
export function fixPrompt(i: {
	arm: "clarify" | "plan-fix" | "all-fix";
	verdictPath: string;
	artifacts: ArtifactRefs;
	/**
	 * bug fix (workflow-failed-message-error-workflow, D2): convergence context
	 * for the `all-fix` arm when the run entered it from the converge
	 * contradiction edge — the findings to repair live in the converge verdict
	 * and the convergence report, NOT in the (necessarily passing) latest
	 * all-gate verdict. Absent for all-gate fix-loop entries, where the
	 * referenced verdict findings ARE the arm's input.
	 */
	convergence?: { verdictPath: string; reportPath: string };
	note?: string;
}): string {
	const scope =
		i.arm === "plan-fix"
			? "Repair ONLY the plan artifact per the verdict findings (plan-fix authority)."
			: i.arm === "all-fix"
				? "Repair the spec, plan, or tasks artifacts per the verdict findings (all-fix authority)."
				: "Update the specification and record clarification answers (clarify authority).";
	const convergenceSection = i.convergence
		? `This round was entered from the CONVERGE contradiction edge: the verdict referenced above is the last all-gate verdict (necessarily passing, no findings). The findings to repair live in the converge verdict, and the contradictions are recorded in the convergence report:\n` +
			`  Converge verdict (carries the spec findings): ${i.convergence.verdictPath}\n` +
			`  Convergence report: ${i.convergence.reportPath}\n` +
			`The spec/plan/tasks repair must resolve the contradictions recorded in the convergence report — a resolved record is re-written with status "resolved" and the resolving task named (contradiction lifecycle, FR-008).\n`
		: "";
	return withCheckpoint(
		`Amend-style repair stage (${i.arm}). ${scope}\n` +
			`Verdict to repair against: ${i.verdictPath}\n` +
			convergenceSection +
			`Artifacts:\n${refsFlag(i.artifacts)}`,
		i.note,
		i.arm,
		Object.values(i.artifacts).join(" "),
	);
}

/**
 * Confirmation-checkpoint dispatch (FR-014) — pause with the verdict summary
 * and require an explicit go-ahead; the decision lands as JSON.
 */
export function confirmCheckpointPrompt(i: {
	gate: "clarity" | "plan" | "all";
	verdictPath: string;
	decisionPath: string;
	rationale: string;
	note?: string;
}): string {
	return withNote(
		`Confirmation checkpoint after the ${i.gate} gate (FR-014). Present the verdict summary to the developer ` +
			`and ask for an explicit go-ahead using ask_user_question:\n` +
			`  ${i.gate} gate: ${i.rationale}\n` +
			`Record the decision as JSON at ${i.decisionPath}: {"approved": true} or {"approved": false}. ` +
			`A decline halts the run with a structured report naming the ${i.gate} gate — record false honestly; ` +
			`never fabricate approval.`,
		i.note,
	);
}

/** Terminal commit dispatch — squash the run's checkpoint commits (rpiv `commit` skill). */
export function commitPrompt(i: { branch: string; featureDirectory: string; note?: string }): string {
	return withNote(
		`/skill:commit — terminal commit for spec-build run on branch ${i.branch}. ` +
			`Squash the run's checkpoint commits on ${i.branch} into ONE structured, convention-based commit ` +
			`summarizing the delivered work under ${i.featureDirectory}. ` +
			`The trigger-time branch must never receive run commits. Fail loudly on git failure.`,
		i.note,
	);
}
