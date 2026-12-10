/**
 * T016/T055 — Converge-diff contract test. Exercises the converge-diff logic
 * in src/steps/gates.ts (no separate module): pass = (speckit.converge
 * appended zero outstanding tasks to tasks.md) AND (the convergence report
 * recorded zero spec contradictions); appended tasks become `artifact:
 * "tasks"` findings and contradictions become `artifact: "spec"` findings
 * (spec.md FR-008 / Edge Cases; contracts/gate-verdict.schema.md convergence
 * special case). T055 adds the convergeRoute contradiction-arm routing tests
 * (spec chart edge CONVERGE -->|Converged with contradictions| ALLFIX).
 */
import { afterAll, describe, expect, it } from "vitest";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fs, type Output, type RunView } from "@juicesharp/rpiv-workflow";
import { takeRouteNote } from "@juicesharp/rpiv-workflow/internal";
import {
	computeConvergeVerdict,
	contradictionConvergeVerdict,
	convergeOutcome,
	convergeRoute,
} from "../../src/steps/gates.js";
import type { GateVerdict } from "../../src/schemas/verdict.js";

const TASKS_V1 = `# Tasks

- [X] T001 Set up project
- [X] T002 Implement parser
`;

describe("computeConvergeVerdict (T016/T055)", () => {
	it("passes when zero outstanding tasks were appended", () => {
		const v = computeConvergeVerdict({ before: TASKS_V1, after: TASKS_V1 });
		expect(v.gate).toBe("converge");
		expect(v.pass).toBe(true);
		expect(v.findings).toEqual([]);
		expect(v.rationale.length).toBeGreaterThan(0);
	});

	it("passes when tasks were merely checked off (no new tasks appended)", () => {
		const after = TASKS_V1.replace("- [X] T002", "- [ ] T002").replace("- [X] T001", "- [X] T001");
		const v = computeConvergeVerdict({ before: TASKS_V1, after });
		// T002 flipped to unchecked is not an APPENDED task line
		expect(v.pass).toBe(true);
	});

	it("turns appended tasks into findings and fails the gate", () => {
		const after = TASKS_V1 + "- [ ] T003 Fix the export truncation\n- [ ] T004 Add regression tests\n";
		const v = computeConvergeVerdict({ before: TASKS_V1, after });
		expect(v.pass).toBe(false);
		expect(v.findings).toHaveLength(2);
		expect(v.findings[0].artifact).toBe("tasks");
		expect(v.findings[0].detail).toContain("T003");
		expect(v.findings[1].detail).toContain("T004");
	});

	it("surfaces a contradictory-spec report as an artifact: spec finding and fails the gate", () => {
		const v = computeConvergeVerdict({
			before: TASKS_V1,
			after: TASKS_V1,
			specContradictions: ["spec §4 requires real-time sync but §2 allows hours-stale data"],
		});
		// T055 — a contradiction is a blocking condition, not a passive finding:
		// zero appended tasks alone no longer passes the gate (FR-008;
		// gate-verdict.schema.md convergence special case).
		expect(v.pass).toBe(false);
		expect(v.findings).toHaveLength(1);
		expect(v.findings[0].artifact).toBe("spec");
		expect(v.findings[0].detail).toContain("real-time");
		expect(v.rationale).toContain("contradiction");
	});

	it("names the failed condition(s) in the rationale", () => {
		const tasksOnly = computeConvergeVerdict({
			before: TASKS_V1,
			after: TASKS_V1 + "- [ ] T009 Rework sync\n",
		});
		expect(tasksOnly.rationale).toContain("1 outstanding task");
		expect(tasksOnly.rationale).not.toContain("contradiction");

		const specOnly = computeConvergeVerdict({
			before: TASKS_V1,
			after: TASKS_V1,
			specContradictions: ["contradiction X"],
		});
		expect(specOnly.rationale).toContain("contradiction");
		expect(specOnly.rationale).not.toContain("outstanding task appended");

		const both = computeConvergeVerdict({
			before: TASKS_V1,
			after: TASKS_V1 + "- [ ] T010 More work\n",
			specContradictions: ["contradiction X"],
		});
		expect(both.rationale).toContain("outstanding task");
		expect(both.rationale).toContain("contradiction");
	});

	it("combines appended tasks and spec contradictions", () => {
		const v = computeConvergeVerdict({
			before: TASKS_V1,
			after: TASKS_V1 + "- [ ] T009 Rework sync\n",
			specContradictions: ["contradiction X"],
		});
		expect(v.pass).toBe(false);
		expect(v.findings.map((f) => f.artifact).sort()).toEqual(["spec", "tasks"]);
	});

	it("records the attempt number for re-judgment", () => {
		const v = computeConvergeVerdict({ before: TASKS_V1, after: TASKS_V1, attempt: 2 });
		expect(v.attempt).toBe(2);
	});

	it("defaults attempt to 1", () => {
		const v = computeConvergeVerdict({ before: TASKS_V1, after: TASKS_V1 });
		expect(v.attempt).toBe(1);
	});
});

// ---------------------------------------------------------------------------
// Bug: converge-contradiction-deadlock — contradiction lifecycle. A record
// resolved within the run (status: "resolved" + resolving task named) must NOT
// block convergence; only currently-open records route to the contradiction
// arm. Legacy bare strings stay open (backward compatibility); any status
// other than the literal "resolved" is fail-safe open.
// ---------------------------------------------------------------------------

describe("computeConvergeVerdict — contradiction lifecycle (converge-contradiction-deadlock)", () => {
	it("passes when the only contradiction record is resolved within the run", () => {
		const v = computeConvergeVerdict({
			before: TASKS_V1,
			after: TASKS_V1,
			specContradictions: [
				{ detail: "FR-004 vs Assumptions stage discipline", status: "resolved", resolution: "T024" },
			],
		});
		expect(v.pass).toBe(true);
		expect(v.findings).toEqual([]);
		// Audit visibility: the preserved record is named in the rationale.
		expect(v.rationale).toContain("resolved-in-run");
		expect(v.rationale).toContain("1");
	});

	it("fails on open object-form records and keeps resolved records out of findings", () => {
		const v = computeConvergeVerdict({
			before: TASKS_V1,
			after: TASKS_V1,
			specContradictions: [
				{ detail: "contradiction STILL open", status: "open" },
				{ detail: "contradiction already fixed", status: "resolved", resolution: "T024" },
			],
		});
		expect(v.pass).toBe(false);
		expect(v.findings).toHaveLength(1);
		expect(v.findings[0].artifact).toBe("spec");
		expect(v.findings[0].detail).toContain("STILL open");
		expect(v.rationale).toContain("1 open spec contradiction");
	});

	it("treats any status other than the literal 'resolved' as open (fail-safe)", () => {
		const v = computeConvergeVerdict({
			before: TASKS_V1,
			after: TASKS_V1,
			specContradictions: [{ detail: "contradiction Y", status: "maybe-resolved" as never }],
		});
		expect(v.pass).toBe(false);
		expect(v.findings).toHaveLength(1);
	});

	it("still blocks on legacy bare-string entries (normalized to open)", () => {
		const v = computeConvergeVerdict({
			before: TASKS_V1,
			after: TASKS_V1,
			specContradictions: ["legacy string entry"],
		});
		expect(v.pass).toBe(false);
		expect(v.findings).toHaveLength(1);
		expect(v.findings[0].detail).toBe("legacy string entry");
	});

	it("drops empty-detail entries without blocking", () => {
		const v = computeConvergeVerdict({ before: TASKS_V1, after: TASKS_V1, specContradictions: [""] });
		expect(v.pass).toBe(true);
		expect(v.findings).toEqual([]);
	});
});

// ---------------------------------------------------------------------------
// convergeOutcome report parsing — object-shape and legacy string-shape
// reports both flow through the deterministic verdict (collector-level unit).
// ---------------------------------------------------------------------------

const lifecycleScratch: string[] = [];

function scratchRepoWithTasks(tasks: string): {
	cwd: string;
	tasksPath: string;
	reportPath: string;
	verdictPath: string;
} {
	const cwd = mkdtempSync(join(tmpdir(), "converge-lifecycle-"));
	lifecycleScratch.push(cwd);
	const tasksPath = join(cwd, "specs", "feat", "tasks.md");
	mkdirSync(join(cwd, "specs", "feat"), { recursive: true });
	writeFileSync(tasksPath, tasks);
	const reportPath = join(cwd, ".rpiv", "artifacts", "converge", "run-lifecycle", "report.json");
	mkdirSync(join(cwd, ".rpiv", "artifacts", "converge", "run-lifecycle"), { recursive: true });
	return {
		cwd,
		tasksPath,
		reportPath,
		verdictPath: join(cwd, ".rpiv", "artifacts", "verdicts", "run-lifecycle", "converge__2.json"),
	};
}

afterAll(() => {
	for (const d of lifecycleScratch) rmSync(d, { recursive: true, force: true });
});

function lifecycleCtx(scratch: ReturnType<typeof scratchRepoWithTasks>, report: unknown) {
	writeFileSync(scratch.reportPath, `${JSON.stringify(report)}\n`);
	const state: RunView = {
		originalInput: "",
		output: undefined,
		named: {
			guard: [
				{
					kind: "guard",
					data: { featureDirectory: "specs/feat" },
					meta: { stage: "guard", stageNumber: 1, ts: "2026-12-07T00:00:00.000Z", runId: "run-lifecycle" },
					artifacts: [],
				},
			],
		},
	};
	return {
		cwd: scratch.cwd,
		runId: "run-lifecycle",
		stageIndex: 3,
		state,
		branch: [],
		skill: "speckit.converge",
		snapshot: {
			before: TASKS_V1,
			tasksPath: scratch.tasksPath,
			reportPath: scratch.reportPath,
			attempt: 2,
			verdictPath: scratch.verdictPath,
		},
	} as Parameters<typeof convergeOutcome.collector.collect>[0];
}

function readVerdict(path: string): GateVerdict {
	return JSON.parse(readFileSync(path, "utf-8")) as GateVerdict;
}

describe("convergeOutcome report parsing (converge-contradiction-deadlock)", () => {
	it("a resolved-only object report yields a passing deterministic verdict", async () => {
		const scratch = scratchRepoWithTasks(TASKS_V1);
		const res = await convergeOutcome.collector.collect(
			lifecycleCtx(scratch, {
				specContradictions: [{ detail: "FR-004 tension", status: "resolved", resolution: "T024" }],
			}),
		);
		expect(res.kind).toBe("ok");
		const verdict = readVerdict(scratch.verdictPath);
		expect(verdict.pass).toBe(true);
		expect(verdict.findings).toEqual([]);
		expect(verdict.rationale).toContain("resolved-in-run");
		expect(verdict.attempt).toBe(2);
	});

	it("a legacy string-shape report still blocks (open)", async () => {
		const scratch = scratchRepoWithTasks(TASKS_V1);
		await convergeOutcome.collector.collect(lifecycleCtx(scratch, { specContradictions: ["legacy FR-004"] }));
		const verdict = readVerdict(scratch.verdictPath);
		expect(verdict.pass).toBe(false);
		expect(verdict.findings[0].artifact).toBe("spec");
	});

	it("publishes the verdict file as the primary artifact and tasks.md as secondary (bug: workflow-failed-message-error-workflow D1)", async () => {
		const scratch = scratchRepoWithTasks(TASKS_V1);
		const res = await convergeOutcome.collector.collect(lifecycleCtx(scratch, { specContradictions: ["open one"] }));
		expect(res.kind).toBe("ok");
		if (res.kind !== "ok") return;
		// The halt-note consumers (verdictFileRef) read artifacts[0] under the
		// verdictOutcome convention — the converge channel must match it.
		expect(res.artifacts[0].handle).toEqual({
			kind: "fs",
			path: ".rpiv/artifacts/verdicts/run-lifecycle/converge__2.json",
		});
		expect(res.artifacts[0].role).toBe("primary");
		// tasks.md stays available as a secondary labeled artifact (audit trail).
		expect(res.artifacts[1].handle).toEqual({ kind: "fs", path: "specs/feat/tasks.md" });
		expect(res.artifacts[1].role).toBe("tasks");
	});

	it("a mixed report blocks on the open entry only", async () => {
		const scratch = scratchRepoWithTasks(TASKS_V1);
		await convergeOutcome.collector.collect(
			lifecycleCtx(scratch, {
				specContradictions: [
					{ detail: "open one", status: "open" },
					{ detail: "fixed one", status: "resolved", resolution: "T024" },
				],
			}),
		);
		const verdict = readVerdict(scratch.verdictPath);
		expect(verdict.pass).toBe(false);
		expect(verdict.findings).toHaveLength(1);
		expect(verdict.findings[0].detail).toBe("open one");
	});
});

// ---------------------------------------------------------------------------
// T055/T066 — convergeRoute contradiction arm (spec chart: CONVERGE -->|Converged
// with contradictions| ALLFIX; stage-contracts: fail-with-appended-tasks
// keeps the implement re-entry; every fail routes to its arm UNCONDITIONALLY —
// the contradiction arm shares all-fix's budget through the runner's
// per-destination ledger, not an app-layer count, rule 1; routing keys on
// findings' artifact values, never rationale prose — FR-011).
// ---------------------------------------------------------------------------

function verdictOutput(verdict: GateVerdict, path: string): Output {
	return {
		kind: "gate-verdict",
		data: verdict,
		meta: { stage: "test", stageNumber: 1, ts: "2026-12-06T00:00:00.000Z", runId: "run-test" },
		artifacts: [{ handle: fs(path), role: "primary" }],
	};
}

function stateWith(channels: Record<string, Output[]>): RunView {
	return { originalInput: "", output: undefined, named: channels };
}

const convergeVerdict = (over: Partial<GateVerdict> = {}): GateVerdict => ({
	gate: "converge",
	pass: false,
	rationale: "injected converge verdict",
	findings: [],
	attempt: 1,
	...over,
});

const route = convergeRoute({
	failTarget: "implement",
	contradictionTarget: "all-fix",
});

describe("convergeRoute contradiction arm (T055)", () => {
	it("routes a pass verdict to commit", () => {
		const state = stateWith({
			"converge-verdicts": [verdictOutput(convergeVerdict({ pass: true }), "v/c__1.json")],
		});
		expect(route({ output: undefined, state })).toBe("commit");
	});

	it("routes fail-with-spec-contradiction to the all-fix arm even after many fix rounds (no app-layer counter — the runner owns the cap)", () => {
		const prior = Array.from({ length: 10 }, (_, i) =>
			verdictOutput(convergeVerdict({ attempt: i + 1 }), `v/fix-${i}.json`),
		);
		const state = stateWith({
			"converge-verdicts": [
				verdictOutput(
					convergeVerdict({
						findings: [{ severity: "high", artifact: "spec", detail: "spec §4 contradicts §2" }],
					}),
					"v/c__1.json",
				),
			],
			"all-fix": prior, // however many rounds already spent — the route does not count them
		});
		expect(route({ output: undefined, state })).toBe("all-fix");
	});

	it("keeps the implement re-entry for fail-with-appended-tasks only", () => {
		const state = stateWith({
			"converge-verdicts": [
				verdictOutput(
					convergeVerdict({
						findings: [{ severity: "high", artifact: "tasks", detail: "outstanding task appended: T009" }],
					}),
					"v/c__1.json",
				),
			],
			implement: [verdictOutput(convergeVerdict({ pass: true }), "v/impl-1.json")], // initial run only
		});
		expect(route({ output: undefined, state })).toBe("implement");
	});

	it("routes a mixed fail (spec contradiction + appended tasks) to all-fix", () => {
		// The contradiction must be resolved through the readiness arm first;
		// the route keys on the artifact values, not the prose.
		const state = stateWith({
			"converge-verdicts": [
				verdictOutput(
					convergeVerdict({
						findings: [
							{ severity: "high", artifact: "tasks", detail: "outstanding task appended: T009" },
							{ severity: "high", artifact: "spec", detail: "spec §4 contradicts §2" },
						],
					}),
					"v/c__1.json",
				),
			],
			"all-fix": [],
		});
		expect(route({ output: undefined, state })).toBe("all-fix");
	});

	it("a route without fail or contradiction arms halts, and the halt note embeds the verdict JSON path, not tasks.md (bug: workflow-failed-message-error-workflow D1)", () => {
		// Fixture built the way convergeOutcome.collect ACTUALLY builds it:
		// verdict file primary, tasks.md secondary (the old fixtures masked the
		// convention mismatch by putting a verdict-file path in artifacts[0]).
		const haltOnly = convergeRoute();
		const state = stateWith({
			"converge-verdicts": [
				{
					kind: "gate-verdict",
					data: convergeVerdict({
						findings: [{ severity: "high", artifact: "spec", detail: "spec §4 contradicts §2" }],
					}),
					meta: { stage: "converge", stageNumber: 9, ts: "2026-12-06T00:00:00.000Z", runId: "run-test" },
					artifacts: [
						{ handle: fs(".rpiv/artifacts/verdicts/run-test/converge__1.json"), role: "primary" },
						{ handle: fs("specs/feat/tasks.md"), role: "tasks" },
					],
				},
			],
		});
		expect(haltOnly({ output: undefined, state })).toBe("stop");
		const note = takeRouteNote(haltOnly);
		expect(note).toBeDefined();
		expect(note).toContain("verdict: .rpiv/artifacts/verdicts/run-test/converge__1.json");
		expect(note).not.toContain("tasks.md");
		expect(note).toContain("spec §4 contradicts §2");
	});

	it("never branches on prose — rationale-only differences route identically", () => {
		const mk = (rationale: string) =>
			stateWith({
				"converge-verdicts": [
					verdictOutput(
						convergeVerdict({ rationale, findings: [{ severity: "high", artifact: "spec", detail: "d" }] }),
						"v/c__1.json",
					),
				],
				"all-fix": [],
			});
		expect(route({ output: undefined, state: mk("prose A") })).toBe(route({ output: undefined, state: mk("prose B") }));
	});
});

// ---------------------------------------------------------------------------
// bug: workflow-failed-message-error-workflow (D2) — contradiction-edge
// detection for the all-fix dispatch: the repair prompt must point at the
// verdict that TRIGGERED the entry (the converge verdict on the contradiction
// edge, the all verdict in the all-gate fix loop). Recency compares the
// runner's monotonically allocated meta.stageNumber.
// ---------------------------------------------------------------------------

function stagedOutput(verdict: GateVerdict, path: string, stageNumber: number): Output {
	return {
		...verdictOutput(verdict, path),
		meta: { ...verdictOutput(verdict, path).meta, stageNumber },
	};
}

describe("contradictionConvergeVerdict (bug: workflow-failed-message-error-workflow D2)", () => {
	const specFail = convergeVerdict({
		findings: [{ severity: "high", artifact: "spec", detail: "spec §4 contradicts §2" }],
	});

	it("detects the contradiction edge when the failed spec verdict is newer than the all verdict", () => {
		const state = stateWith({
			"all-verdicts": [stagedOutput(convergeVerdict({ pass: true, gate: "all" }), "v/all__1.json", 10)],
			"converge-verdicts": [stagedOutput(specFail, "v/converge__1.json", 12)],
		});
		expect(contradictionConvergeVerdict(state)).toBeDefined();
	});

	it("returns undefined when the all verdict is newer (all-gate fix loop entry)", () => {
		const state = stateWith({
			"all-verdicts": [stagedOutput(convergeVerdict({ gate: "all" }), "v/all__2.json", 20)],
			"converge-verdicts": [stagedOutput(specFail, "v/converge__1.json", 12)],
		});
		expect(contradictionConvergeVerdict(state)).toBeUndefined();
	});

	it("returns undefined for a passing converge verdict", () => {
		const state = stateWith({
			"all-verdicts": [stagedOutput(convergeVerdict({ pass: true, gate: "all" }), "v/all__1.json", 10)],
			"converge-verdicts": [stagedOutput(convergeVerdict({ pass: true }), "v/converge__1.json", 12)],
		});
		expect(contradictionConvergeVerdict(state)).toBeUndefined();
	});

	it("returns undefined when the fail carries no spec findings (tasks-only)", () => {
		const state = stateWith({
			"all-verdicts": [stagedOutput(convergeVerdict({ pass: true, gate: "all" }), "v/all__1.json", 10)],
			"converge-verdicts": [
				stagedOutput(
					convergeVerdict({ findings: [{ severity: "high", artifact: "tasks", detail: "T009 appended" }] }),
					"v/converge__1.json",
					12,
				),
			],
		});
		expect(contradictionConvergeVerdict(state)).toBeUndefined();
	});

	it("returns undefined when no converge verdict exists yet", () => {
		const state = stateWith({
			"all-verdicts": [stagedOutput(convergeVerdict({ gate: "all" }), "v/all__1.json", 10)],
		});
		expect(contradictionConvergeVerdict(state)).toBeUndefined();
	});

	it("detects the edge when no all verdict exists yet (defensive fallback)", () => {
		const state = stateWith({ "converge-verdicts": [stagedOutput(specFail, "v/converge__1.json", 12)] });
		expect(contradictionConvergeVerdict(state)).toBeDefined();
	});
});
