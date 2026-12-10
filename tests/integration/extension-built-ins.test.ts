/**
 * T007 — integration test: the extension entry against the REAL rpiv-workflow
 * built-in registry (reset via `__resetBuiltIns` from the `/internal` entry).
 *
 * Contract: contracts/extension-entry.md C4/C5; data-model.md "Workflow
 * Bundle" and "Built-in Registry Slot". Invoking the entry must surface BOTH
 * workflows as built-ins — by reference, with names/versions read from the
 * existing definition exports — and a second entry load must add no duplicates
 * (FR-010).
 */
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { defineWorkflow, produces } from "@juicesharp/rpiv-workflow";
import { registerBuiltIns, registerBuiltInsProvider } from "@juicesharp/rpiv-workflow/startup";
import { beforeEach, describe, expect, it, vi } from "vitest";
// Test-surface internals not re-exported through `/internal` (drain + the
// loader); deep relative imports keep the test honest about the runtime
// surfaces T014 names (drainBuiltInProviderErrors / load-issue recording).
import { drainBuiltInProviderErrors } from "../../node_modules/@juicesharp/rpiv-workflow/built-ins.ts";
import { flushBuiltInProviders, getBuiltIns, __resetBuiltIns } from "@juicesharp/rpiv-workflow/internal";
import { registerBuiltInWorkflows } from "../../src/register-built-ins.js";
import registerSpecBuildExtensions from "../../src/extension.js";
import { specBuildWorkflow, SPEC_BUILD_WORKFLOW_VERSION } from "../../src/workflows/spec-build.js";
import { specBugWorkflow, SPEC_BUG_WORKFLOW_VERSION } from "../../src/workflows/spec-bug.js";

const fakePi = {} as ExtensionAPI;

const EXPECTED_NAMES = ["spec-bug", "spec-build"];

/**
 * The entry's registration is fire-and-forget, and providers registered after
 * a flush run on the NEXT flush (runtime `/reload` semantics) — so poll:
 * invoke, flush, retry until the bundle is visible.
 */
async function flushUntilSettled(): Promise<void> {
	await vi.waitFor(
		async () => {
			await flushBuiltInProviders();
			expect(
				getBuiltIns()
					.map((w) => w.name)
					.sort(),
			).toEqual(EXPECTED_NAMES);
		},
		{ timeout: 10_000, interval: 25 },
	);
}

describe("extension → real built-in registry (T007)", () => {
	beforeEach(() => {
		__resetBuiltIns();
	});

	it("invoking the entry surfaces both workflows as built-ins, by reference", async () => {
		registerSpecBuildExtensions(fakePi);
		await flushUntilSettled();

		const builtIns = getBuiltIns();
		expect(builtIns).toHaveLength(2);
		// Registered by REFERENCE — no cloning, wrapping, or mutation (FR-007).
		expect(builtIns).toContain(specBuildWorkflow);
		expect(builtIns).toContain(specBugWorkflow);
	});

	it("bundle names and declared versions come from the existing definition exports", async () => {
		registerSpecBuildExtensions(fakePi);
		await flushUntilSettled();

		const builtIns = getBuiltIns();
		const specBuild = builtIns.find((w) => w.name === "spec-build");
		const specBug = builtIns.find((w) => w.name === "spec-bug");
		expect(specBuild).toBeDefined();
		expect(specBug).toBeDefined();
		expect(specBuild?.description).toContain(SPEC_BUILD_WORKFLOW_VERSION);
		expect(specBug?.description).toContain(SPEC_BUG_WORKFLOW_VERSION);
		// Semver shape only — the literal pins drifted when main bumped the
		// workflow versions (rebase of 003 onto main); the export constants
		// above are the source of truth (T049/T-versioning principle).
		expect(SPEC_BUILD_WORKFLOW_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
		expect(SPEC_BUG_WORKFLOW_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
	});

	it("a second entry load adds no duplicates (FR-010)", async () => {
		registerSpecBuildExtensions(fakePi);
		await flushUntilSettled();

		registerSpecBuildExtensions(fakePi);
		await flushBuiltInProviders();
		// Give the second (post-flush) provider its chained flush opportunity.
		await flushUntilSettled();
		await flushBuiltInProviders();

		const names = getBuiltIns().map((w) => w.name);
		expect(names).toHaveLength(2);
		expect(new Set(names).size).toBe(2);
		expect(names.sort()).toEqual(EXPECTED_NAMES);
	});
});

/**
 * T012 — US2: built-ins are surface-visible under their own names with their
 * declared versions, and a same-name registration from a higher merge layer
 * REPLACES (not duplicates) the built-in entry — the runtime's replace-by-name
 * semantics that make user/project overlays win (FR-004, SC-004).
 */
describe("built-in visibility and overlay replace-by-name (T012)", () => {
	beforeEach(() => {
		__resetBuiltIns();
	});

	it("after the provider flush both built-ins are visible with their declared versions", async () => {
		registerSpecBuildExtensions(fakePi);
		await flushUntilSettled();

		const byName = new Map(getBuiltIns().map((w) => [w.name, w]));
		expect(byName.get("spec-build")?.description).toContain(SPEC_BUILD_WORKFLOW_VERSION);
		expect(byName.get("spec-bug")?.description).toContain(SPEC_BUG_WORKFLOW_VERSION);
	});

	it("a same-name registration replaces the built-in entry instead of duplicating it (FR-004)", async () => {
		registerSpecBuildExtensions(fakePi);
		await flushUntilSettled();

		// Simulate a higher merge layer contributing a same-name definition
		// (carrying a marker) — the runtime replaces by Workflow.name.
		const overlay = defineWorkflow({
			name: "spec-build",
			description: "local overlay marker",
			start: "noop",
			stages: { noop: produces.script({ run: () => ({ kind: "seed", artifacts: [], data: { marker: true } }) }) },
			edges: { noop: "stop" },
		});
		registerBuiltIns([overlay]);

		const builtIns = getBuiltIns();
		expect(builtIns).toHaveLength(2); // still one entry per name — no duplicate
		const specBuild = builtIns.find((w) => w.name === "spec-build");
		expect(specBuild).toBe(overlay); // the overlay replaced the built-in
		expect(getBuiltIns().filter((w) => w.name === "spec-bug")).toHaveLength(1); // sibling untouched
	});
});

/**
 * T014 — US3: startup-cost and failure-containment guarantees.
 * (a) build-once-per-session: definition identity is stable across flushes
 * (the runtime memoizes the provider thunk — FR-005, US3 acceptance 3);
 * (b) failure containment: a throwing provider thunk is RECORDED (drained by
 * `drainBuiltInProviderErrors`), the registry degrades without throwing, and
 * sibling built-ins are unaffected (FR-006, SC-005).
 */
describe("build-once and failure containment (T014)", () => {
	beforeEach(() => {
		__resetBuiltIns();
	});

	it("(a) a second provider flush does not rebuild definitions — identity stable (FR-005)", async () => {
		await registerBuiltInWorkflows();
		await flushBuiltInProviders();

		const first = [...getBuiltIns()];
		expect(first).toHaveLength(2);

		// Second flush: memoized no-op — no rebuild, identical objects.
		await flushBuiltInProviders();
		await flushBuiltInProviders();
		const second = [...getBuiltIns()];
		expect(second).toHaveLength(2);
		expect(second[0]).toBe(first[0]);
		expect(second[1]).toBe(first[1]);
	});

	it("(b) a throwing provider is recorded, the registry degrades without throwing, siblings unaffected (FR-006, SC-005)", async () => {
		// The package's own provider registers first; a sibling-style throwing
		// provider follows. The flush must never throw.
		await registerBuiltInWorkflows();
		registerBuiltInsProvider(() => {
			throw new Error("provider thunk exploded");
		});

		await expect(flushBuiltInProviders()).resolves.toBeUndefined();

		// The failure is RECORDED, not swallowed and not propagated.
		const errors = drainBuiltInProviderErrors();
		expect(errors).toHaveLength(1);
		expect((errors[0] as Error).message).toContain("provider thunk exploded");

		// The registry degraded gracefully: the healthy provider still landed.
		const names = getBuiltIns()
			.map((w) => w.name)
			.sort();
		expect(names).toEqual(["spec-bug", "spec-build"]);

		// A second drain is empty (drain = return + clear).
		expect(drainBuiltInProviderErrors()).toHaveLength(0);
	});
});
