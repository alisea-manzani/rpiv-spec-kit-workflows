/**
 * T050 — Spec-kit prompt builders (contracts/stage-contracts.md; research R2:
 * compose existing prompts, never reimplement). Each builder emits a dispatch
 * prompt with its upstream artifact paths embedded via `reads:` labels;
 * builders are pure exported functions invocable without instantiating the
 * workflow graph (FR-013).
 */
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
	clarifyPrompt,
	commitPrompt,
	confirmCheckpointPrompt,
	convergePrompt,
	constitutionPrompt,
	fixPrompt,
	gateReviewPrompt,
	analyzePrompt,
	implementPrompt,
	planPrompt,
	specifyPrompt,
	tasksPrompt,
} from "../../src/steps/prompts.js";

describe("spec-kit stage dispatch builders (T050)", () => {
	it("specifyPrompt dispatches speckit.specify with the description", () => {
		const p = specifyPrompt({ description: "add a CSV export endpoint", featureDirectory: "specs/001-csv" });
		expect(p).toContain("speckit.specify");
		expect(p).toContain("add a CSV export endpoint");
		expect(p).toContain("specs/001-csv");
	});

	it("planPrompt embeds the spec and stack-choice paths with reads: labels", () => {
		const p = planPrompt({
			specPath: "specs/001-csv/spec.md",
			stackChoicePath: "specs/001-csv/tech-stack.json",
		});
		expect(p).toContain("speckit.plan");
		expect(p).toContain("--spec specs/001-csv/spec.md");
		expect(p).toContain("--stack-choice specs/001-csv/tech-stack.json");
	});

	it("tasksPrompt embeds spec and plan paths", () => {
		const p = tasksPrompt({ specPath: "specs/001-csv/spec.md", planPath: "specs/001-csv/plan.md" });
		expect(p).toContain("speckit.tasks");
		expect(p).toContain("--spec specs/001-csv/spec.md");
		expect(p).toContain("--plan specs/001-csv/plan.md");
	});

	it("implementPrompt embeds the tasks path and converge gaps on re-entry", () => {
		const p = implementPrompt({
			tasksPath: "specs/001-csv/tasks.md",
			gaps: [{ severity: "high", artifact: "tasks", detail: "T009 Rework sync" }],
		});
		expect(p).toContain("speckit.implement");
		expect(p).toContain("--tasks specs/001-csv/tasks.md");
		expect(p).toContain("T009 Rework sync");
	});

	it("implementPrompt without gaps is the first-pass form", () => {
		const p = implementPrompt({ tasksPath: "specs/001-csv/tasks.md" });
		expect(p).toContain("speckit.implement");
		expect(p).not.toContain("--gaps");
	});

	it("clarifyPrompt embeds the spec and the gate findings", () => {
		const p = clarifyPrompt({
			specPath: "specs/001-csv/spec.md",
			findings: [{ severity: "high", artifact: "spec", detail: "resolve the latency contradiction" }],
		});
		expect(p).toContain("speckit.clarify");
		expect(p).toContain("--spec specs/001-csv/spec.md");
		expect(p).toContain("resolve the latency contradiction");
	});

	it("constitutionPrompt dispatches speckit.constitution", () => {
		const p = constitutionPrompt({ description: "add a CSV export endpoint" });
		expect(p).toContain("speckit.constitution");
		expect(p).toContain("add a CSV export endpoint");
	});

	it("convergePrompt dispatches speckit.converge with the verdict write target", () => {
		const p = convergePrompt({
			tasksPath: "specs/001-csv/tasks.md",
			reportPath: ".rpiv/artifacts/converge/run-1/report.json",
		});
		expect(p).toContain("speckit.converge");
		expect(p).toContain("--tasks specs/001-csv/tasks.md");
		expect(p).toContain(".rpiv/artifacts/converge/run-1/report.json");
	});

	it("convergePrompt carries the contradiction lifecycle (bug: converge-contradiction-deadlock)", () => {
		const p = convergePrompt({
			tasksPath: "specs/001-csv/tasks.md",
			reportPath: ".rpiv/artifacts/converge/run-1/report.json",
		});
		// Only currently-UNRESOLVED contradictions are recorded as "open" ...
		expect(p).toContain("UNRESOLVED");
		expect(p).toContain('"status": "open"');
		// ... resolved-in-run entries are KEPT with status "resolved" + the
		// resolving task named — marking resolved is explicitly NOT narrowing,
		// and deleting records stays forbidden.
		expect(p).toContain('"status": "resolved"');
		expect(p).toContain("resolution");
		expect(p).toContain("NOT narrowing");
		expect(p).toContain("never delete");
		// The never-narrow-the-spec rule and the single-extra-write bound stay.
		expect(p).toContain("do NOT silently narrow the specification");
		expect(p).toContain("ONLY extra write");
	});
});

describe("gate review builders (T050)", () => {
	it("gateReviewPrompt embeds the graded artifacts and the verdict write target", () => {
		const p = gateReviewPrompt({
			gate: "clarity",
			verdictPath: ".rpiv/artifacts/verdicts/run-1/clarity__1.json",
			artifacts: { spec: "specs/001-csv/spec.md" },
		});
		expect(p).toContain("--spec specs/001-csv/spec.md");
		expect(p).toContain(".rpiv/artifacts/verdicts/run-1/clarity__1.json");
		expect(p.toLowerCase()).toContain("gateverdict");
	});

	it("gateReviewPrompt covers the clarity and plan gates (the all-gate moved to analyzePrompt — T060)", () => {
		for (const gate of ["clarity", "plan"] as const) {
			const p = gateReviewPrompt({
				gate,
				verdictPath: `.rpiv/artifacts/verdicts/run-1/${gate}__1.json`,
				artifacts: { spec: "specs/001-csv/spec.md" },
			});
			expect(p).toContain("readiness judge");
		}
	});
});

// ---------------------------------------------------------------------------
// T056/T060 — the amended all-gate dispatch (contracts/gate-verdict.schema.md
// All-gate special case; FR-006): speckit.analyze over spec+plan+tasks with
// the deterministic verdict fold consuming a JSON report at the deterministic
// path against the run's max-severity threshold.
// ---------------------------------------------------------------------------

describe("analyzePrompt (T060)", () => {
	const base = {
		specPath: "specs/001-csv/spec.md",
		planPath: "specs/001-csv/plan.md",
		tasksPath: "specs/001-csv/tasks.md",
		reportPath: ".rpiv/artifacts/analyze/run-1/report.json",
		maxSeverity: "medium",
	};

	it("dispatches speckit.analyze over spec + plan + tasks", () => {
		const p = analyzePrompt(base);
		expect(p).toContain("speckit.analyze");
		expect(p).toContain("--spec specs/001-csv/spec.md");
		expect(p).toContain("--plan specs/001-csv/plan.md");
		expect(p).toContain("--tasks specs/001-csv/tasks.md");
	});

	it("names the skill's resolvable path with mandatory load-first wording", () => {
		const p = analyzePrompt(base);
		expect(p).toContain(".pi/prompts/speckit.analyze.md");
		expect(p).toContain("READ THAT FILE FIRST");
	});

	it("embeds the deterministic report write target and the findings shape", () => {
		const p = analyzePrompt(base);
		expect(p).toContain(".rpiv/artifacts/analyze/run-1/report.json");
		expect(p).toContain("CRITICAL");
		expect(p).toContain("HIGH");
		expect(p).toContain("MEDIUM");
		expect(p).toContain("LOW");
		expect(p).toContain("findings");
	});

	it("states the fold is deterministic and names the run's max-severity threshold", () => {
		const p = analyzePrompt(base);
		expect(p.toLowerCase()).toContain("deterministic");
		expect(p).toContain("medium");
		const high = analyzePrompt({ ...base, maxSeverity: "high" });
		expect(high).toContain("high");
	});

	it("forbids modifying the analyzed artifacts (read-only skill contract preserved)", () => {
		const p = analyzePrompt(base);
		expect(p).toContain("do NOT modify the analyzed artifacts");
	});

	it("carries NO checkpoint directive (gate dispatches never checkpoint)", () => {
		const p = analyzePrompt(base);
		expect(p).not.toContain("CHECKPOINT-CMD");
		expect(p).not.toContain("chore(spec-build): checkpoint");
	});

	it("appends the crash-resume reconciliation note when provided", () => {
		const p = analyzePrompt({ ...base, note: "RECONCILE: stage X already ran" });
		expect(p).toContain("RECONCILE: stage X already ran");
	});
});

describe("crash-resume reconciliation note (T050/T048)", () => {
	it("appends the note verbatim when provided (the trail scan decides)", () => {
		const p = planPrompt({
			specPath: "specs/001-csv/spec.md",
			stackChoicePath: "specs/001-csv/tech-stack.json",
			note: "CRASH-RECONCILIATION: previous attempt at stage implement failed (tool timeout).",
		});
		expect(p).toContain("CRASH-RECONCILIATION");
	});

	it("emits no note section when none is provided", () => {
		const p = tasksPrompt({ specPath: "s.md", planPath: "p.md" });
		expect(p).not.toContain("CRASH-RECONCILIATION");
	});
});

describe("checkpoint directives on non-gate builders (T052; FR-010; stage-contracts rule 5)", () => {
	const CMD_RE =
		/CHECKPOINT-CMD: git add (.+) && \(git diff --cached --quiet \|\| git commit -m "chore\(spec-build\): checkpoint ([\w-]+)"\)/;

	it("specifyPrompt checkpoints spec.md", () => {
		const p = specifyPrompt({ description: "add a CSV export endpoint", featureDirectory: "specs/001-csv" });
		const m = p.match(CMD_RE);
		expect(m).not.toBeNull();
		expect(m?.[1]).toBe("specs/001-csv/spec.md");
		expect(m?.[2]).toBe("specify");
	});

	it("clarifyPrompt checkpoints the updated spec", () => {
		const p = clarifyPrompt({
			specPath: "specs/001-csv/spec.md",
			findings: [{ severity: "high", artifact: "spec", detail: "x" }],
		});
		const m = p.match(CMD_RE);
		expect(m?.[1]).toBe("specs/001-csv/spec.md");
		expect(m?.[2]).toBe("clarify");
	});

	it("constitutionPrompt checkpoints the constitution file", () => {
		const p = constitutionPrompt({ description: "bootstrap" });
		const m = p.match(CMD_RE);
		expect(m?.[1]).toBe(".specify/memory/constitution.md");
		expect(m?.[2]).toBe("constitution");
	});

	it("planPrompt checkpoints plan.md", () => {
		const p = planPrompt({ specPath: "specs/001-csv/spec.md", stackChoicePath: "specs/001-csv/tech-stack.json" });
		const m = p.match(CMD_RE);
		expect(m?.[1]).toBe("specs/001-csv/plan.md");
		expect(m?.[2]).toBe("plan");
	});

	it("tasksPrompt checkpoints tasks.md", () => {
		const p = tasksPrompt({ specPath: "s.md", planPath: "specs/001-csv/plan.md" });
		const m = p.match(CMD_RE);
		expect(m?.[1]).toBe("specs/001-csv/tasks.md");
		expect(m?.[2]).toBe("tasks");
	});

	it("implementPrompt checkpoints the whole working tree (code + task progress)", () => {
		const p = implementPrompt({ tasksPath: "specs/001-csv/tasks.md" });
		const m = p.match(CMD_RE);
		expect(m?.[1]).toBe("-A");
		expect(m?.[2]).toBe("implement");
	});

	it("convergePrompt checkpoints tasks.md (appended outstanding tasks)", () => {
		const p = convergePrompt({
			tasksPath: "specs/001-csv/tasks.md",
			reportPath: ".rpiv/artifacts/converge/r/report.json",
		});
		const m = p.match(CMD_RE);
		expect(m?.[1]).toBe("specs/001-csv/tasks.md");
		expect(m?.[2]).toBe("converge");
	});

	it("fixPrompt checkpoints every artifact of its arm", () => {
		const planFix = fixPrompt({
			arm: "plan-fix",
			verdictPath: "v.json",
			artifacts: { plan: "specs/001-csv/plan.md" },
		});
		expect(planFix).toContain(`checkpoint plan-fix`);
		expect(planFix).toContain("git add specs/001-csv/plan.md");

		const allFix = fixPrompt({
			arm: "all-fix",
			verdictPath: "v.json",
			artifacts: {
				spec: "specs/001-csv/spec.md",
				plan: "specs/001-csv/plan.md",
				tasks: "specs/001-csv/tasks.md",
			},
		});
		expect(allFix).toContain("git add specs/001-csv/spec.md specs/001-csv/plan.md specs/001-csv/tasks.md");
		expect(allFix).toContain("checkpoint all-fix");

		const clarifyFix = fixPrompt({
			arm: "clarify",
			verdictPath: "v.json",
			artifacts: { spec: "specs/001-csv/spec.md" },
		});
		expect(clarifyFix).toContain("checkpoint clarify");
	});

	it("fixPrompt adds convergence context on the contradiction edge (bug: workflow-failed-message-error-workflow D2)", () => {
		const p = fixPrompt({
			arm: "all-fix",
			verdictPath: ".rpiv/artifacts/verdicts/r1/all__1.json",
			convergence: {
				verdictPath: ".rpiv/artifacts/verdicts/r1/converge__1.json",
				reportPath: ".rpiv/artifacts/converge/r1/report.json",
			},
			artifacts: {
				spec: "specs/001-csv/spec.md",
				plan: "specs/001-csv/plan.md",
				tasks: "specs/001-csv/tasks.md",
			},
		});
		// Names the verdict that triggered the entry + the convergence report…
		expect(p).toContain(".rpiv/artifacts/verdicts/r1/converge__1.json");
		expect(p).toContain(".rpiv/artifacts/converge/r1/report.json");
		// …states the all verdict is passing/no-findings…
		expect(p).toContain("CONVERGE contradiction edge");
		expect(p).toContain("necessarily passing");
		// …and carries the contradiction-lifecycle repair wording.
		expect(p).toContain('status "resolved"');
		expect(p).toContain("FR-008");
		// The all-verdict reference stays FIRST so generic verdict-path readers
		// keep resolving the arm's own channel entry.
		expect(p.indexOf("all__1.json")).toBeLessThan(p.indexOf("converge__1.json"));
	});

	it("fixPrompt without convergence context is unchanged (all-gate fix loop)", () => {
		const p = fixPrompt({
			arm: "all-fix",
			verdictPath: "v.json",
			artifacts: { spec: "specs/001-csv/spec.md" },
		});
		expect(p).not.toContain("contradiction edge");
		expect(p).not.toContain("Convergence report");
	});

	it("gate, confirmation-checkpoint, and terminal-commit builders carry NO checkpoint directive", () => {
		const gate = gateReviewPrompt({ gate: "clarity", verdictPath: "v.json", artifacts: { spec: "s.md" } });
		const confirm = confirmCheckpointPrompt({
			gate: "plan",
			verdictPath: "v.json",
			decisionPath: "d.json",
			rationale: "ready",
		});
		const commit = commitPrompt({ branch: "001-x", featureDirectory: "specs/001-x" });
		for (const p of [gate, confirm, commit]) {
			expect(p).not.toContain("CHECKPOINT-CMD");
			expect(p).not.toContain("chore(spec-build): checkpoint");
		}
	});
});

/**
 * Bug dispatch-bypasses-skills — stage dispatches must make the spec-kit skill
 * loadable and mandatory: every spec-kit-referencing prompt names the skill's
 * resolvable repo-relative path, and pipeline-specific obligations (the
 * converge report) are stated as an addendum of the skill contract, with the
 * guarded clause living in the skill itself (single source of truth).
 */
describe("explicit skill loading (bug: dispatch-bypasses-skills)", () => {
	const stagePrompts: ReadonlyArray<[string, string]> = [
		["specify", specifyPrompt({ description: "d", featureDirectory: "specs/001-x" })],
		["clarify", clarifyPrompt({ specPath: "specs/001-x/spec.md", findings: [] })],
		["constitution", constitutionPrompt({ description: "d" })],
		["plan", planPrompt({ specPath: "specs/001-x/spec.md", stackChoicePath: "specs/001-x/tech-stack.json" })],
		["tasks", tasksPrompt({ specPath: "specs/001-x/spec.md", planPath: "specs/001-x/plan.md" })],
		["implement", implementPrompt({ tasksPath: "specs/001-x/tasks.md" })],
		[
			"converge",
			convergePrompt({ tasksPath: "specs/001-x/tasks.md", reportPath: ".rpiv/artifacts/converge/r/report.json" }),
		],
	];

	it.each(stagePrompts)("%s prompt names its resolvable .pi/prompts skill path", (name, p) => {
		const skillPath = `.pi/prompts/speckit.${name}.md`;
		expect(p).toContain(skillPath);
		expect(p.toLowerCase()).toContain("read that file first");
		expect(existsSync(skillPath)).toBe(true);
	});

	it("convergePrompt states the report write as a subordinate pipeline addendum", () => {
		const p = convergePrompt({
			tasksPath: "specs/001-x/tasks.md",
			reportPath: ".rpiv/artifacts/converge/r/report.json",
		});
		expect(p).toContain("PIPELINE ADDENDUM");
		expect(p).toContain(".rpiv/artifacts/converge/r/report.json");
		expect(p).toContain("specContradictions");
		expect(p).toContain("ONLY");
		expect(p).toContain("extra write");
	});

	it("every spec-kit skill file stays vanilla — pipeline specifics live in the dispatch, not the skills", () => {
		// Constitution VII (spec-kit skill independence): spec-kit skills are
		// end-user editable and must stay independent of this pipeline; project-
		// specific contracts are wrapped at dispatch time. A skill file that
		// grows a pipeline marker would break projects that customize skills.
		const PIPELINE_MARKERS = [
			"specContradictions",
			"PIPELINE ADDENDUM",
			".rpiv",
			"spec-build",
			"GateVerdict",
			"checkpointDirective",
		] as const;
		const skillDir = ".pi/prompts";
		const skills = readdirSync(skillDir).filter((f) => f.startsWith("speckit.") && f.endsWith(".md"));
		expect(skills.length).toBeGreaterThan(0);
		for (const skill of skills) {
			const body = readFileSync(join(skillDir, skill), "utf-8");
			for (const marker of PIPELINE_MARKERS) {
				expect(body, `${skill} must not contain pipeline marker ${marker}`).not.toContain(marker);
			}
		}
	});
});
