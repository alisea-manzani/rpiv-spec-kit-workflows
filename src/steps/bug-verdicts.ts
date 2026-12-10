/**
 * Deterministic verdict parsers (002 T012; FR-008, FR-014).
 *
 * Canonical contract: specs/002-spec-bug-workflow/contracts/verdicts.schema.md
 * Data model: specs/002-spec-bug-workflow/data-model.md §4–§7
 *
 * The assess/fix/test skills write fixed-structure markdown reports; these
 * parsers read the single fixed fields (no LLM judgment — constitution IV)
 * and produce the TypeBox-validated verdicts the edges route on. A report
 * that is PRESENT but unparsable is a loud failure (constitution IV — fail
 * loudly); an ABSENT assessment is the skill's early-exit signal and maps
 * to `unsupported` (data-model §4 Absence rule).
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type {
	AssessmentSeverity,
	FixOutcomeVerdict,
	TriageVerdict,
	VerificationCheck,
	VerificationVerdict,
	VerdictFinding,
} from "../schemas/bug-verdict.js";
import {
	parseFixOutcomeVerdictValue,
	parseTriageVerdictValue,
	parseVerificationVerdictValue,
} from "../schemas/bug-verdict.js";

export interface VerdictParseOptions {
	bugSlug: string;
}

/** The assessment's own severity scale mapped onto finding severities. */
function findingSeverityFor(assessment: AssessmentSeverity): VerdictFinding["severity"] {
	return assessment === "low" ? "low" : assessment === "medium" ? "medium" : "high";
}

/** Extract a `- **Field**: value` line from a fixed-structure report. */
function fieldLine(body: string, field: string): string | undefined {
	const m = new RegExp(`^[ \\t]*-[ \\t]*\\*\\*${field}\\*\\*:[ \\t]*(.+?)[ \\t]*$`, "m").exec(body);
	return m ? m[1]?.trim() : undefined;
}

/** Extract a markdown section's body (heading `## <name>` to the next `## `). */
function sectionText(body: string, name: string): string {
	const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
	const heading = new RegExp(`^##[ \\t]+${escaped}[ \\t]*$`, "i");
	const anyHeading = /^##[ \t]/;
	const lines = body.split("\n");
	const start = lines.findIndex((l) => heading.test(l.trimEnd()));
	if (start === -1) return "";
	let end = lines.length;
	for (let i = start + 1; i < lines.length; i++) {
		if (anyHeading.test(lines[i])) {
			end = i;
			break;
		}
	}
	return lines
		.slice(start + 1, end)
		.join("\n")
		.trim();
}

/** Every `[NEEDS CLARIFICATION: …]` marker in a report, verbatim. */
function clarificationItems(body: string): string[] {
	return [...body.matchAll(/\[NEEDS CLARIFICATION[^\]]*\]/g)].map((m) => m[0]);
}

/**
 * Triage verdict (data-model §4): absent assessment ⇒ `unsupported`;
 * `invalid` ⇒ `not-a-bug` (the assessment's stated why rides as a finding);
 * `valid` / `likely valid, needs reproduction` ⇒ `bug` with severity and
 * open clarification items as findings.
 */
export function parseTriageVerdict(assessment: string | undefined, opts: VerdictParseOptions): TriageVerdict {
	if (assessment === undefined) {
		const verdict: TriageVerdict = {
			bugSlug: opts.bugSlug,
			outcome: "unsupported",
			findings: [
				{
					message:
						"assessment report absent after the assess stage (skill early-exit on an unintelligible report, or a stage failure) — the diagnosis is unsupported",
					severity: "high",
					source: "assessment.md",
				},
			],
		};
		const checked = parseTriageVerdictValue(verdict);
		if (!checked.ok) throw new Error(`triage: internal verdict failed validation: ${checked.issues[0]?.message}`);
		return checked.value;
	}
	const raw = fieldLine(assessment, "Verdict");
	if (raw === undefined) {
		throw new Error("triage: assessment.md is present but carries no `- **Verdict**:` field — unparsable report");
	}
	const verdict = raw.toLowerCase();
	if (verdict === "invalid") {
		const why = sectionText(assessment, "Symptom") || sectionText(assessment, "Root Cause Hypothesis") || raw;
		const v: TriageVerdict = {
			bugSlug: opts.bugSlug,
			outcome: "not-a-bug",
			findings: [{ message: why.split("\n")[0]?.trim() ?? why, severity: "medium", source: "assessment.md Symptom" }],
		};
		const checked = parseTriageVerdictValue(v);
		if (!checked.ok) throw new Error(`triage: internal verdict failed validation: ${checked.issues[0]?.message}`);
		return checked.value;
	}
	if (verdict !== "valid" && verdict !== "likely valid, needs reproduction") {
		throw new Error(
			`triage: assessment verdict "${raw}" is not one of valid | likely valid, needs reproduction | invalid — unparsable report`,
		);
	}
	const severityRaw = fieldLine(assessment, "Severity");
	const severity =
		severityRaw && ["critical", "high", "medium", "low"].includes(severityRaw.toLowerCase())
			? (severityRaw.toLowerCase() as AssessmentSeverity)
			: undefined;
	const findings: VerdictFinding[] = [];
	if (severity) {
		findings.push({
			message: `assessment severity: ${severity}${verdict === "likely valid, needs reproduction" ? " — likely valid, needs reproduction (evidence gaps the fix/test must close)" : ""}`,
			severity: findingSeverityFor(severity),
			source: "assessment.md Severity",
		});
	}
	for (const item of clarificationItems(assessment)) {
		findings.push({ message: item, severity: "medium", source: "assessment.md Open Questions" });
	}
	const v: TriageVerdict = { bugSlug: opts.bugSlug, outcome: "bug", findings };
	if (severity) v.severity = severity;
	const checked = parseTriageVerdictValue(v);
	if (!checked.ok) throw new Error(`triage: internal verdict failed validation: ${checked.issues[0]?.message}`);
	return checked.value;
}

/** A Deviations entry (or whole-section text) that records a wrong assessment. */
const WRONG_ASSESSMENT_RE = /assessment (?:was|is) wrong|root cause is elsewhere|re-?run .*assess|re-?assess/i;

/** Source paths from the fix report's Changes table (`| \`path\` | ... |` rows). */
function changedPathsFrom(body: string): string[] {
	const changes = sectionText(body, "Changes");
	const paths: string[] = [];
	for (const line of changes.split("\n")) {
		const m = /^\|\s*`([^`]+)`\s*\|/.exec(line.trim());
		if (m && m[1] && !paths.includes(m[1])) paths.push(m[1]);
	}
	return paths;
}

/**
 * Fix-outcome verdict (data-model §5): `applied` with no wrong-assessment
 * deviation ⇒ `applied`; `not-applied`/`partial`, or a Deviations entry
 * recording the assessment was wrong ⇒ `re-assess` with the deviation as
 * findings. Missing/unparsable ⇒ loud throw (fix-outcome stage failure).
 */
export function parseFixOutcomeVerdict(fix: string, opts: VerdictParseOptions): FixOutcomeVerdict {
	const status = fieldLine(fix, "Status");
	if (status === undefined) {
		throw new Error("fix-outcome: fix.md is present but carries no `- **Status**:` field — unparsable report");
	}
	const normalized = status.toLowerCase().trim();
	if (normalized !== "applied" && normalized !== "partial" && normalized !== "not-applied") {
		throw new Error(`fix-outcome: fix report status "${status}" is not one of applied | partial | not-applied`);
	}
	const deviations = sectionText(fix, "Deviations from Assessment");
	const deviationLines = deviations
		.split("\n")
		.map((l) => l.trim())
		.filter((l) => l.startsWith("- ") && !/^-\s*\(empty\)$/i.test(l) && l !== "-");
	const wrongAssessment = deviationLines.find((l) => WRONG_ASSESSMENT_RE.test(l));
	const changedPaths = changedPathsFrom(fix);
	const findings: VerdictFinding[] = [];
	if (wrongAssessment) {
		findings.push({
			message: wrongAssessment.replace(/^-\s*/, ""),
			severity: "high",
			source: "fix.md Deviations from Assessment",
		});
	} else if (normalized !== "applied") {
		findings.push({
			message: `fix report status is "${normalized}" — the assessment was not fully remediated; re-assess before testing`,
			severity: "high",
			source: "fix.md Status",
		});
	}
	const outcome = normalized === "applied" && !wrongAssessment ? "applied" : "re-assess";
	const v: FixOutcomeVerdict = { bugSlug: opts.bugSlug, outcome, findings, changedPaths };
	const checked = parseFixOutcomeVerdictValue(v);
	if (!checked.ok) throw new Error(`fix-outcome: internal verdict failed validation: ${checked.issues[0]?.message}`);
	return checked.value;
}

/**
 * Verification verdict (data-model §6): `Result` line maps directly;
 * `reproductionExercised` comes from the Checks Performed table, and a
 * `verified` verdict whose reproduction row is missing/`not-run`/`skipped`
 * is downgraded to `partial` with a high-severity finding (FR-005 — a
 * passing suite alone never reaches the commit stage).
 */
export function parseVerificationVerdict(test: string, opts: VerdictParseOptions): VerificationVerdict {
	const result = fieldLine(test, "Result");
	if (result === undefined) {
		throw new Error("verify-verdict: test.md is present but carries no `- **Result**:` field — unparsable report");
	}
	const normalized = result.toLowerCase().trim();
	if (normalized !== "verified" && normalized !== "partial" && normalized !== "failed") {
		throw new Error(`verify-verdict: test report result "${result}" is not one of verified | partial | failed`);
	}
	// Checks Performed table: | Check | Command / Action | Result | Notes |
	const checksSection = sectionText(test, "Checks Performed");
	const checks: VerificationCheck[] = [];
	for (const line of checksSection.split("\n")) {
		const trimmed = line.trim();
		if (!trimmed.startsWith("|")) continue;
		const cells = trimmed
			.split("|")
			.map((c) => c.trim())
			.filter((_, i, arr) => i > 0 && i < arr.length - 1);
		if (cells.length < 3) continue;
		const [name, , resultCell] = cells as [string, string, string];
		if (!name || (name.toLowerCase().includes("check") && (resultCell ?? "").toLowerCase() === "result")) continue;
		const r = resultCell.toLowerCase();
		if (r !== "pass" && r !== "fail" && r !== "skipped" && r !== "not-run") continue;
		checks.push({ name, result: r });
	}
	const repro = checks.find((c) => /reproduction/i.test(c.name));
	const reproductionExercised = repro?.result === "pass";
	const findings: VerdictFinding[] = [];
	for (const check of checks) {
		if (check.result === "fail") {
			findings.push({
				message: `verification check failed: ${check.name}`,
				severity: "high",
				source: "test.md Checks Performed",
			});
		} else if (check.result !== "pass" && !/reproduction/i.test(check.name)) {
			findings.push({
				message: `verification check ${check.result}: ${check.name}`,
				severity: "medium",
				source: "test.md Checks Performed",
			});
		}
	}
	let outcome: VerificationVerdict["outcome"] = normalized;
	if (outcome === "verified" && !reproductionExercised) {
		// FR-005 downgrade rule: over-claimed verification.
		outcome = "partial";
		findings.unshift({
			message:
				"the original reproduction was not exercised (missing, not-run, or skipped) — a `verified` result without it is an over-claim; downgraded to partial",
			severity: "high",
			source: "test.md Checks Performed (Reproduction)",
		});
	}
	const v: VerificationVerdict = { bugSlug: opts.bugSlug, outcome, reproductionExercised, checks, findings };
	const checked = parseVerificationVerdictValue(v);
	if (!checked.ok) throw new Error(`verify-verdict: internal verdict failed validation: ${checked.issues[0]?.message}`);
	return checked.value;
}

/** Deterministic verdict artifact path: `.rpiv/artifacts/verdicts/<run-id>/<name>.json`. */
export function verdictArtifactPath(runId: string, name: string): string {
	return join(".rpiv", "artifacts", "verdicts", runId, `${name}.json`);
}

/** Write a verdict JSON under the run's verdict directory; returns the repo-relative path. */
export function writeVerdictArtifact(cwd: string, runId: string, name: string, verdict: unknown): string {
	const rel = verdictArtifactPath(runId, name);
	mkdirSync(join(cwd, rel, ".."), { recursive: true });
	writeFileSync(join(cwd, rel), `${JSON.stringify(verdict, null, 2)}\n`);
	return rel;
}
