/**
 * T006 — unit tests for the guarded lazy registration helper
 * (`src/register-built-ins.ts`).
 *
 * Contract: contracts/extension-entry.md C2/C3; data-model.md "Validation &
 * Error taxonomy" and "Built-in Registry Slot". The `/startup` module is
 * mocked per-case with `vi.doMock` + `vi.resetModules`; the idempotency case
 * exercises the REAL runtime registrar (reset via `__resetBuiltIns`).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const STARTUP_SPEC = "@juicesharp/rpiv-workflow/startup";

function moduleNotFoundError(): Error {
	const err = new Error(`Cannot find module '${STARTUP_SPEC}'`);
	(err as NodeJS.ErrnoException & { code?: string }).code = "ERR_MODULE_NOT_FOUND";
	return err;
}

describe("registerBuiltInWorkflows (T006)", () => {
	let consoleError: ReturnType<typeof vi.spyOn>;

	beforeEach(() => {
		vi.resetModules();
		vi.doUnmock(STARTUP_SPEC);
		consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
	});

	afterEach(() => {
		vi.restoreAllMocks();
		vi.doUnmock(STARTUP_SPEC);
	});

	it("(a) happy path: dynamic-imports /startup and registers a lazy provider whose thunk registers the bundle", async () => {
		const registerBuiltIns = vi.fn<(workflows: readonly { name: string; description?: string }[]) => void>();
		const registerBuiltInsProvider = vi.fn<(provider: () => void | Promise<void>) => void>();
		vi.doMock(STARTUP_SPEC, () => ({ registerBuiltIns, registerBuiltInsProvider }));

		const { registerBuiltInWorkflows } = await import("../../src/register-built-ins.js");
		await expect(registerBuiltInWorkflows()).resolves.toBeUndefined();

		// Provider registered — definitions are NOT built here (FR-005).
		expect(registerBuiltInsProvider).toHaveBeenCalledTimes(1);
		expect(registerBuiltIns).not.toHaveBeenCalled();

		const thunk = registerBuiltInsProvider.mock.calls[0]?.[0];
		expect(typeof thunk).toBe("function");
		await thunk?.();

		expect(registerBuiltIns).toHaveBeenCalledTimes(1);
		const bundle = registerBuiltIns.mock.calls[0]?.[0];
		expect(bundle).toHaveLength(2);
		expect(bundle[0]?.name).toBe("spec-build");
		expect(bundle[1]?.name).toBe("spec-bug");

		// Bundle contents match the existing definition objects BY REFERENCE and
		// read versions from the definitions' own exports (contracts C5).
		const { specBuildWorkflow, SPEC_BUILD_WORKFLOW_VERSION } = await import("../../src/workflows/spec-build.js");
		const { specBugWorkflow, SPEC_BUG_WORKFLOW_NAME, SPEC_BUG_WORKFLOW_VERSION } =
			await import("../../src/workflows/spec-bug.js");
		expect(bundle[0]).toBe(specBuildWorkflow);
		expect(bundle[1]).toBe(specBugWorkflow);
		expect(bundle[0]?.description).toContain(SPEC_BUILD_WORKFLOW_VERSION);
		expect(SPEC_BUG_WORKFLOW_NAME).toBe("spec-bug");
		expect(bundle[1]?.description).toContain(SPEC_BUG_WORKFLOW_VERSION);
	});

	it("(b) runtime absent (module-not-found): resolves as a no-op with an install-guidance warning (C3-a)", async () => {
		vi.doMock(STARTUP_SPEC, () => {
			throw moduleNotFoundError();
		});

		const { registerBuiltInWorkflows } = await import("../../src/register-built-ins.js");
		await expect(registerBuiltInWorkflows()).resolves.toBeUndefined();

		const logged = consoleError.mock.calls.flat().join(" ");
		expect(logged).toContain("[rpiv-spec-kit-workflows]");
		expect(logged).toContain("@juicesharp/rpiv-workflow");
		expect(logged).toMatch(/install/i);
	});

	it("(c) registrar feature-check missing: throws naming the required range ^2.16.0 (C3-b, FR-008)", async () => {
		// Present but incompatible: the registrar keys exist but are not functions.
		// (vitest's mock namespace throws on ABSENT-key access, so the incompatible
		// surface is modeled with explicitly non-function values.)
		vi.doMock(STARTUP_SPEC, () => ({ registerBuiltInsProvider: "nope", registerBuiltIns: 42 }));

		const { registerBuiltInWorkflows } = await import("../../src/register-built-ins.js");
		await expect(registerBuiltInWorkflows()).rejects.toThrow(/\^2\.16\.0/);
	});

	it("(c') partial registrar surface also fails the feature check", async () => {
		vi.doMock(STARTUP_SPEC, () => ({ registerBuiltInsProvider: undefined, registerBuiltIns: () => {} }));

		const { registerBuiltInWorkflows } = await import("../../src/register-built-ins.js");
		await expect(registerBuiltInWorkflows()).rejects.toThrow(/\^2\.16\.0/);
	});

	it("(d) any other import error re-throws — genuine bugs surface (C2 step 2)", async () => {
		vi.doMock(STARTUP_SPEC, () => {
			throw new Error("kaboom");
		});

		const { registerBuiltInWorkflows } = await import("../../src/register-built-ins.js");
		const err = await registerBuiltInWorkflows().catch((e: unknown) => e);
		// vitest wraps factory throws; the genuine error survives in the cause chain.
		const messages: string[] = [];
		for (let cur: unknown = err, depth = 0; cur != null && depth < 16; cur = (cur as Error).cause, depth++) {
			messages.push(cur instanceof Error ? cur.message : "non-error rejection");
		}
		expect(messages.join(" | ")).toContain("kaboom");
		// Not the absent-runtime path: no install-guidance warning was logged.
		expect(consoleError).not.toHaveBeenCalled();
	});

	it("(e) double registration is idempotent against the REAL registry — one entry per name, no duplicate error (FR-010)", async () => {
		const { __resetBuiltIns, flushBuiltInProviders, getBuiltIns } = await import("@juicesharp/rpiv-workflow/internal");
		__resetBuiltIns();

		const { registerBuiltInWorkflows } = await import("../../src/register-built-ins.js");
		// Both registrations land BEFORE the first flush: two pending providers.
		await registerBuiltInWorkflows();
		await registerBuiltInWorkflows();
		await flushBuiltInProviders();

		const names = getBuiltIns().map((w) => w.name);
		expect(names).toHaveLength(2);
		expect(new Set(names).size).toBe(2); // replace-by-name, no duplicates
		expect(names.sort()).toEqual(["spec-bug", "spec-build"]);
	});
});
