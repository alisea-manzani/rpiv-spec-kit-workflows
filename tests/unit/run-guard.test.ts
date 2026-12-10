/**
 * T010 — Schema tests for RunRecord and GuardVerdict
 * (contracts/run-guard.schema.md). runId pattern accept/reject; status
 * derivation from JSONL header/terminal rows only, with no wall-clock
 * consultation.
 */
import { describe, expect, it } from "vitest";
import {
	deriveRunStatusFromRows,
	GuardVerdictStandardSchema,
	parseGuardVerdict,
	parseRunRecord,
	type TrailRow,
} from "../../src/schemas/run-guard.js";

const header = (over: Record<string, unknown> = {}): TrailRow => ({
	runId: "2026-12-06_21-30-00-ab12",
	workflow: "spec-build",
	input: "add a CSV export endpoint",
	ts: "2026-12-06T21:30:00.000Z",
	v: 3,
	featureDirectory: "specs/001-csv-export",
	featureSlug: "csv-export",
	mode: "unattended",
	status: "active",
	...over,
});

const stageRow = (stage: string, status: string, over: Record<string, unknown> = {}): TrailRow => ({
	stageNumber: 1,
	stage,
	status,
	ts: "2026-12-06T21:31:00.000Z",
	...over,
});

describe("RunRecord schema (T010)", () => {
	it("accepts a runId matching the runner format", () => {
		expect(parseRunRecord(header()).ok).toBe(true);
	});

	it("rejects a malformed runId", () => {
		expect(parseRunRecord(header({ runId: "not-a-run-id" })).ok).toBe(false);
		expect(parseRunRecord(header({ runId: "2026-12-06_21-30-00-AB12" })).ok).toBe(false);
		expect(parseRunRecord(header({ runId: "2026-12-6_2-30-00-ab12" })).ok).toBe(false);
	});

	it("accepts both mode literals and rejects unknown ones", () => {
		expect(parseRunRecord(header({ mode: "unattended" })).ok).toBe(true);
		expect(parseRunRecord(header({ mode: "confirm" })).ok).toBe(true);
		expect(parseRunRecord(header({ mode: "interactive" })).ok).toBe(false);
	});

	it("accepts all three status literals", () => {
		for (const status of ["active", "completed", "halted"]) {
			expect(parseRunRecord(header({ status })).ok).toBe(true);
		}
	});
});

describe("GuardVerdict schema (T010)", () => {
	it("accepts an allow verdict", () => {
		expect(parseGuardVerdict({ allow: true }).ok).toBe(true);
	});

	it("accepts a deny verdict with reason and blockingRunId", () => {
		const r = parseGuardVerdict({
			allow: false,
			reason: "active run 2026-12-06_21-30-00-ab12 already owns this feature directory",
			blockingRunId: "2026-12-06_21-30-00-ab12",
		});
		expect(r.ok).toBe(true);
	});

	it("rejects a missing allow field", () => {
		expect(parseGuardVerdict({ reason: "x" }).ok).toBe(false);
	});

	it("rejects a non-boolean allow", () => {
		expect(parseGuardVerdict({ allow: "yes" }).ok).toBe(false);
	});
});

describe("GuardVerdict additive bugSlug extension (002 T002/T003)", () => {
	it("accepts an optional bugSlug field alongside the existing fields", () => {
		const result = parseGuardVerdict({ allow: false, reason: "active run", blockingRunId: "r1", bugSlug: "alpha" });
		expect(result.ok).toBe(true);
		if (result.ok) expect(result.value.bugSlug).toBe("alpha");
	});

	it("defaults bugSlug to absent — sibling spec-build verdicts parse unchanged", () => {
		const result = parseGuardVerdict({ allow: true });
		expect(result.ok).toBe(true);
		if (result.ok) expect(result.value.bugSlug).toBeUndefined();
	});

	it("rejects a non-string bugSlug", () => {
		expect(parseGuardVerdict({ allow: true, bugSlug: 42 }).ok).toBe(false);
		expect(parseGuardVerdict({ allow: true, bugSlug: {} }).ok).toBe(false);
	});

	it("the TypeBox schema accepts both shapes (additive MINOR per constitution V)", () => {
		const check = GuardVerdictStandardSchema["~standard"].validate({ allow: true, bugSlug: "slug-one" });
		expect((check as { issues?: unknown }).issues).toBeUndefined();
		const sibling = GuardVerdictStandardSchema["~standard"].validate({ allow: true });
		expect((sibling as { issues?: unknown }).issues).toBeUndefined();
	});
});

describe("run status derivation from JSONL rows (T010, contract rule 6)", () => {
	it("derives active from a header with no terminal rows", () => {
		expect(deriveRunStatusFromRows([header()])).toBe("active");
		expect(deriveRunStatusFromRows([header(), stageRow("guard", "completed")])).toBe("active");
	});

	it("derives completed when the terminal commit row landed", () => {
		const rows = [
			header(),
			stageRow("guard", "completed"),
			stageRow("commit", "completed", { output: { kind: "side-effect" } }),
		];
		expect(deriveRunStatusFromRows(rows)).toBe("completed");
	});

	it("derives halted from a failed terminal row", () => {
		const rows = [header(), stageRow("clarity-gate", "failed", { errMsg: "verdict invalid" })];
		expect(deriveRunStatusFromRows(rows)).toBe("halted");
	});

	it("derives halted from an aborted row", () => {
		const rows = [header(), stageRow("implement", "aborted")];
		expect(deriveRunStatusFromRows(rows)).toBe("halted");
	});

	it("derives halted from a routed stop decision row", () => {
		const rows = [header(), { type: "routing", decision: "stop", note: "budget spent" } as TrailRow];
		expect(deriveRunStatusFromRows(rows)).toBe("halted");
	});

	it("is a pure function of the rows — no wall-clock consultation", () => {
		// Identical rows in, identical status out; the function takes no clock
		// and its signature admits none. Determinism contract (constitution IV).
		const rows = [header(), stageRow("guard", "completed")];
		expect(deriveRunStatusFromRows(rows)).toBe(deriveRunStatusFromRows(rows));
	});

	it("derives active for rows without a recognized terminal marker", () => {
		const rows = [header(), stageRow("specify", "completed"), stageRow("clarity-gate", "completed")];
		expect(deriveRunStatusFromRows(rows)).toBe("active");
	});
});
