/**
 * 002 T007 — input-parsing accept/reject matrix
 * (contracts/workflow-input.md "Parsing contract" + "Rejection rules";
 * data-model.md §1/§2).
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { parseBugInput } from "../../src/steps/bug-input.js";

const scratchDirs: string[] = [];
function repo(): string {
	const dir = mkdtempSync(join(tmpdir(), "bug-input-"));
	scratchDirs.push(dir);
	return dir;
}
afterAll(() => {
	for (const d of scratchDirs) rmSync(d, { recursive: true, force: true });
});

const REPORT = "the export endpoint returns rows in reverse order since the pagination patch";

describe("explicit --slug handling (T007)", () => {
	it("honors --slug anywhere in the argument and strips it from the report", () => {
		const r = parseBugInput(
			`the export endpoint returns rows in reverse order --slug export-reversal since the patch`,
			{ repoRoot: repo() },
		);
		expect(r.ok).toBe(true);
		if (!r.ok) return;
		expect(r.bugSlug).toBe("export-reversal");
		expect(r.report).toBe("the export endpoint returns rows in reverse order since the patch");
		expect(r.report).not.toContain("--slug");
	});

	it("accepts the --slug=<value> form and normalizes the token", () => {
		const r = parseBugInput(`${REPORT} --slug=My-Bug!!`, { repoRoot: repo() });
		expect(r.ok).toBe(true);
		if (!r.ok) return;
		expect(r.bugSlug).toBe("my-bug");
	});

	it("halts naming the offending token when the slug fails normalization", () => {
		const r = parseBugInput(`${REPORT} --slug ###`, { repoRoot: repo() });
		expect(r.ok).toBe(false);
		if (r.ok) return;
		expect(r.reason).toContain("--slug");
		expect(r.reason).toContain("###");
	});

	it("enforces the ≤63-char limit on explicit slugs", () => {
		const r = parseBugInput(`${REPORT} --slug ${"a".repeat(64)}`, { repoRoot: repo() });
		expect(r.ok).toBe(false);
	});
});

describe("deterministic slug derivation (T007)", () => {
	it("derives from the first 6 meaningful words, skipping fillers", () => {
		const r = parseBugInput("please fix the login form that crashes the app when clicking", { repoRoot: repo() });
		expect(r.ok).toBe(true);
		if (!r.ok) return;
		expect(r.bugSlug).toBe("fix-login-form-crashes-app-when");
	});

	it("truncates at a word boundary to ≤63 chars", () => {
		const r = parseBugInput("authentication authorization the dashboard widget rendering pipeline issue", {
			repoRoot: repo(),
		});
		expect(r.ok).toBe(true);
		if (!r.ok) return;
		expect(r.bugSlug.length).toBeLessThanOrEqual(63);
		expect(r.bugSlug).toBe("authentication-authorization-dashboard-widget-rendering");
	});

	it("never silently substitutes when derivation fails", () => {
		const r = parseBugInput("the a an the a an the a an the a an", { repoRoot: repo() });
		expect(r.ok).toBe(false);
	});
});

describe("--confirm recognition (T007)", () => {
	it("recognizes --confirm in leading position only as a mode switch", () => {
		const r = parseBugInput(`--confirm ${REPORT}`, { repoRoot: repo() });
		expect(r.ok && r.mode).toBe("confirm");
		expect(r.ok && r.report).toBe(REPORT);
	});

	it("recognizes --confirm in trailing position only", () => {
		const r = parseBugInput(`${REPORT} --confirm`, { repoRoot: repo() });
		expect(r.ok && r.mode).toBe("confirm");
	});

	it("treats a mid-report --confirm as report text (unattended mode)", () => {
		const r = parseBugInput(`the export endpoint --confirm returns reversed rows after the patch`, {
			repoRoot: repo(),
		});
		expect(r.ok && r.mode).toBe("unattended");
		expect(r.ok && r.report).toContain("--confirm");
	});

	it("defaults to unattended", () => {
		const r = parseBugInput(REPORT, { repoRoot: repo() });
		expect(r.ok && r.mode).toBe("unattended");
	});
});

describe("--name passthrough (T007)", () => {
	it("strips the leading/trailing --name alias and passes the run through", () => {
		const r = parseBugInput(`--name nightly-check ${REPORT} --name nightly-check`, { repoRoot: repo() });
		expect(r.ok).toBe(true);
		if (!r.ok) return;
		expect(r.report).toBe(REPORT);
		expect(r.report).not.toContain("--name");
	});
});

describe("rejection rules (T007)", () => {
	it("rejects an empty or whitespace-only report with the actionable message", () => {
		const r = parseBugInput("   ", { repoRoot: repo() });
		expect(r.ok).toBe(false);
		if (!r.ok)
			expect(r.reason).toBe("bug report is empty; provide the symptom, reproduction steps, and expected behavior");
	});

	it("rejects reports shorter than 12 non-space characters", () => {
		const r = parseBugInput("asdf qwerty", { repoRoot: repo() });
		expect(r.ok).toBe(false);
		if (!r.ok) {
			expect(r.reason).toMatch(/12/);
			expect(r.reason.length).toBeGreaterThan(0);
		}
	});

	it("resolves the bug directory inside the repo root", () => {
		const r = parseBugInput(`${REPORT} --slug alpha`, { repoRoot: repo() });
		expect(r.ok).toBe(true);
		if (!r.ok) return;
		expect(r.bugDirectory).toBe(".specify/bugs/alpha/");
		expect(r.bugSlug).toMatch(/^[a-z0-9][a-z0-9-]*$/);
		expect(r.bugSlug.length).toBeLessThanOrEqual(63);
	});
});
