/**
 * Bug dispatch prompt builders (002 T014; contracts/stage-contracts.md
 * "Dispatch obligations").
 *
 * Every dispatch prompt names the resolvable repo-relative skill path, makes
 * loading the skill first mandatory, and appends a subordinate ADDENDUM that
 * extends — never rewrites — the skill's contract. The skill files themselves
 * stay vanilla (constitution Principle VII; guarded by
 * tests/unit/bug-prompts.test.ts). Sibling shapes are reused from
 * `prompts.ts` where they match (Principle VI); the reconciliation-note helper
 * comes from `checkpoints.ts`. Checkpoint commits are owned SOLELY by the
 * config-registered lifecycle (`src/steps/bug-checkpoints.ts`) — the dispatch
 * prompts carry no CHECKPOINT-CMD directive (T039; the directive reuse from
 * the sibling double-committed every checkpointed stage, live finding F2).
 */
import type { VerdictFinding } from "../schemas/bug-verdict.js";
import type { RunMode } from "./guard.js";

function withNote(prompt: string, note: string | undefined): string {
	return note ? `${prompt}\n\n${note}` : prompt;
}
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

/**
 * speckit.bug.assess dispatch — the report verbatim in, the fixed-structure
 * assessment out. Addendum: the slug is already resolved (the skill's
 * slug-resolution prompts must not engage), automated-mode semantics, and the
 * reconciliation note when re-entered after a crash.
 */
export function assessPrompt(i: {
	report: string;
	bugSlug: string;
	bugDirectory: string;
	mode: RunMode;
	note?: string;
}): string {
	const modeLine =
		i.mode === "confirm"
			? "The run is in CONFIRMATION mode: a human checkpoint follows this assessment; still produce the full assessment now."
			: "The run is UNATTENDED (automated mode): no human is watching — resolve every open question from the evidence and record what stays unknown as [NEEDS CLARIFICATION] findings rather than halting to ask.";
	return withNote(
		skillLoad("bug.assess") +
			`Run the spec-kit stage prompt \`speckit.bug.assess\` with the following arguments:\n` +
			`--slug ${i.bugSlug}\n` +
			`BUG_SLUG is already resolved to \`${i.bugSlug}\` and BUG_DIR to \`${i.bugDirectory}\` — the skill's ` +
			`slug-resolution prompts must NOT engage; use the resolved values as-is.\n` +
			`${modeLine}\n` +
			`The bug report (verbatim; pass to the skill as the report text):\n---\n${i.report}\n---`,
		i.note,
	);
}

/**
 * speckit.bug.fix dispatch — the assessment in, the change + fix.md out.
 * The fix stage is the ONLY source-modifying stage (FR-004); the skill's
 * native deviation rule (stop editing, record under Deviations, recommend
 * re-assessment) is restated so the deviation is machine-detectable.
 */
export function fixPrompt(i: {
	bugSlug: string;
	assessmentPath: string;
	fixPath: string;
	findings: readonly VerdictFinding[];
	note?: string;
}): string {
	const findings =
		i.findings.length > 0
			? `\nTriage findings riding from the assessment (close the evidence gaps they name):\n${i.findings
					.map((f) => `- [${f.severity}] ${f.message} (${f.source})`)
					.join("\n")}\n`
			: "";
	return withNote(
		skillLoad("bug.fix") +
			`Run the spec-kit stage prompt \`speckit.bug.fix\` with the following arguments:\n` +
			`--slug ${i.bugSlug}\n` +
			`BUG_SLUG is resolved to \`${i.bugSlug}\`; BUG_DIR is \`${i.assessmentPath.replace(/\/[^/]*$/, "/")}\`.\n` +
			`Assessment to repair against: ${i.assessmentPath}\n` +
			`Write the fix report to ${i.fixPath}.\n` +
			`PIPELINE ADDENDUM (extends the skill's contract for this dispatch only; the skill file ` +
			`itself is unmodified): this is the ONLY source-modifying stage of the run — every source ` +
			`edit belongs to this stage, and the pipeline's checkpoint lifecycle commits your fix report ` +
			`together with your changed source paths upon stage completion (do not commit yourself). ` +
			`The skill's native rules stand: if the assessment was wrong, STOP ` +
			`editing, record the finding under **Deviations from Assessment**, and recommend re-assessment.${findings}`,
		i.note,
	);
}

/**
 * speckit.bug.test dispatch — assessment + fix in, the verification report
 * out. The test stage MUST NOT modify source code (FR-005); honest
 * `not-run`/`skipped` records over fabricated results.
 */
export function testPrompt(i: {
	bugSlug: string;
	assessmentPath: string;
	fixPath: string;
	testPath: string;
	note?: string;
}): string {
	return withNote(
		skillLoad("bug.test") +
			`Run the spec-kit stage prompt \`speckit.bug.test\` with the following arguments:\n` +
			`--slug ${i.bugSlug}\n` +
			`BUG_SLUG is resolved to \`${i.bugSlug}\`.\n` +
			`Assessment: ${i.assessmentPath}\nFix report: ${i.fixPath}\n` +
			`Write the verification report to ${i.testPath}.\n` +
			`PIPELINE ADDENDUM (extends the skill's contract for this dispatch only; the skill file ` +
			`itself is unmodified): this stage MUST NOT modify source code of any kind — no fixes, no ` +
			`refactors, no test-code edits beyond what the skill's own structure calls for. Record ` +
			`\`not-run\` or \`skipped\` honestly in the Checks Performed table rather than fabricating ` +
			`results: an over-claimed \`verified\` without an exercised reproduction is downgraded to ` +
			`\`partial\` by the deterministic verdict parser before routing. The pipeline's checkpoint ` +
			`lifecycle commits your verification report upon stage completion (do not commit yourself).`,
		i.note,
	);
}

/**
 * Bug-variant constitution dispatch — same skill as the sibling, but WITHOUT
 * a checkpoint directive: on the not-a-bug path the run produces zero commits
 * (SC-007) and the bootstrapped constitution stays untracked, named in the
 * terminal report; on the fix path it joins the terminal squash.
 */
export function bugConstitutionPrompt(i: { description: string; note?: string }): string {
	return withNote(
		skillLoad("constitution") +
			`Run the spec-kit stage prompt \`speckit.constitution\` with the following arguments:\n` +
			`--description "${i.description}"\n` +
			`Write the constitution to .specify/memory/constitution.md. ` +
			`Never edit an existing constitution — this stage only runs when one is missing. ` +
			`Do NOT commit the file: this run's checkpoint policy is stage-scoped, and a not-a-bug ` +
			`outcome must leave the repository with zero commits (the terminal commit stage on the ` +
			`fix path carries it from there).`,
		i.note,
	);
}

/**
 * Bug-variant confirmation checkpoint (FR-013) — pause with the verdict
 * summary and require an explicit go-ahead; the decision lands as JSON at
 * the checkpoint path. Decline halts the run with a structured report.
 */
export function bugConfirmCheckpointPrompt(i: {
	checkpoint: "assess-confirm" | "verify-confirm";
	decisionPath: string;
	summary: string;
	note?: string;
}): string {
	return withNote(
		`Confirmation checkpoint \`${i.checkpoint}\` (FR-013). Present the summary below to the developer ` +
			`and ask for an explicit go-ahead using ask_user_question:\n` +
			`  ${i.summary}\n` +
			`Record the decision as JSON at ${i.decisionPath}: {"approved": true} or {"approved": false}. ` +
			`A decline halts the run with a structured report naming the ${i.checkpoint} checkpoint — ` +
			`record false honestly; never fabricate approval.`,
		i.note,
	);
}

/**
 * Bug-variant terminal commit — squash the run's checkpoint commits into one
 * structured commit on `bug/<bugSlug>` (FR-007); rpiv `commit` skill.
 */
export function bugCommitPrompt(i: { branch: string; bugSlug: string; bugDirectory: string; note?: string }): string {
	return withNote(
		`/skill:commit — terminal commit for spec-bug run \`${i.bugSlug}\` on branch ${i.branch}. ` +
			`Squash the run's checkpoint commits on ${i.branch} into ONE structured, convention-based ` +
			`commit summarizing the repair delivered under ${i.bugDirectory} (the bug-report artifacts ` +
			`stay part of the audit trail). The trigger-time branch must never receive run commits. ` +
			`Fail loudly on git failure — this is the final audit point of the run.`,
		i.note,
	);
}
