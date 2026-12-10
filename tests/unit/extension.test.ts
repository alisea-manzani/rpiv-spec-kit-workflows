/**
 * T005 — unit tests for the pi extension entry (`src/extension.ts`).
 *
 * Contract: contracts/extension-entry.md C1/C3-c; data-model.md "Extension
 * Entry" failure modes. The entry is a synchronous, never-throwing default
 * export that triggers guarded lazy registration fire-and-forget; every
 * failure path resolves to a `[rpiv-spec-kit-workflows]`-prefixed warning.
 */
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../src/register-built-ins.js", () => ({
	registerBuiltInWorkflows: vi.fn(() => Promise.resolve()),
}));

import registerSpecBuildExtensions from "../../src/extension.js";
import { registerBuiltInWorkflows } from "../../src/register-built-ins.js";

const mockedRegister = vi.mocked(registerBuiltInWorkflows);

// The entry accepts the pi ExtensionAPI but performs registration through the
// runtime registry, not the pi API — a bare cast is the honest double here.
const fakePi = {} as ExtensionAPI;

describe("extension entry (T005)", () => {
	let consoleError: ReturnType<typeof vi.spyOn>;

	beforeEach(() => {
		vi.clearAllMocks();
		consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
	});

	afterEach(() => {
		vi.restoreAllMocks();
	});

	it("default export exists with signature (pi: ExtensionAPI) => void", () => {
		expect(typeof registerSpecBuildExtensions).toBe("function");
		expect(registerSpecBuildExtensions.length).toBeLessThanOrEqual(1);
	});

	it("returns synchronously without awaiting registration", () => {
		const result = registerSpecBuildExtensions(fakePi);
		// Synchronous void return — the host load path never awaits runtime imports.
		expect(result).toBeUndefined();
	});

	it("triggers guarded registration exactly once per invocation", () => {
		registerSpecBuildExtensions(fakePi);
		expect(mockedRegister).toHaveBeenCalledTimes(1);
	});

	it("registration failure surfaces as a [rpiv-spec-kit-workflows] warning, never a throw", async () => {
		mockedRegister.mockRejectedValueOnce(new Error("boom"));
		expect(() => registerSpecBuildExtensions(fakePi)).not.toThrow();
		await vi.waitFor(() => {
			expect(consoleError).toHaveBeenCalled();
		});
		const [first, ...rest] = consoleError.mock.calls.map((call) => call[0]);
		expect(String(first)).toContain("[rpiv-spec-kit-workflows]");
		expect(consoleError.mock.calls.flat().join(" ")).toContain("boom");
		expect(rest).toEqual([]);
	});

	it("success path logs nothing and never throws", async () => {
		expect(() => registerSpecBuildExtensions(fakePi)).not.toThrow();
		// Let the fire-and-forget task settle before asserting silence.
		await new Promise((resolve) => setTimeout(resolve, 0));
		expect(consoleError).not.toHaveBeenCalled();
	});
});
