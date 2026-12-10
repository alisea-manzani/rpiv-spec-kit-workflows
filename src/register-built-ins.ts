/**
 * Guarded lazy registration of this package's built-in workflows into the
 * `@juicesharp/rpiv-workflow` runtime registry.
 *
 * Contract: specs/003-package-as-rpiv-pi-extension/contracts/extension-entry.md
 * (C2, C3, C5). Mirrors the reference sibling implementation shipped by
 * `@juicesharp/rpiv-pi` (`register-built-in-workflows.ts`):
 *
 * - The runtime is a SIBLING package: a top-level static import would make the
 *   whole extension fail to load when it is absent (or incompatible), so the
 *   only runtime edge is a dynamic `import("@juicesharp/rpiv-workflow/startup")`
 *   — the runner-free registrar entry (~9 ms, no DSL/runner graph). Nothing
 *   runtime-facing is statically imported anywhere in the load graph (FR-005,
 *   SC-003).
 * - Absent runtime (module-not-found) resolves to a documented no-op WITH an
 *   install-guidance warning (C3-a). Any other import error re-throws so
 *   genuine bugs surface (C2 step 2).
 * - The registrar surface is feature-checked at load: both `registerBuiltInsProvider`
 *   and `registerBuiltIns` must be functions; otherwise a loud Error names the
 *   required range `^2.16.0` (C3-b, FR-008). The runtime exposes no version
 *   constant from `/startup`, so feature detection is the load-time mechanism.
 * - Definitions are built inside the provider thunk on first flush (first
 *   `/wf`), never at session start (FR-005), and registered BY REFERENCE —
 *   no cloning, wrapping, or mutation of the existing definitions (FR-007).
 *   Names/versions are read from the definitions' own exports; the bundle
 *   hardcodes no second copy (C5).
 * - This module imports NOTHING from pi host packages, so a non-pi embedder of
 *   the same runtime can load the package's workflows without pi pieces.
 */

const WARNING_PREFIX = "[rpiv-spec-kit-workflows]";
const REQUIRED_RANGE = "^2.16.0";
const MODULE_NOT_FOUND_CODES = new Set(["MODULE_NOT_FOUND", "ERR_MODULE_NOT_FOUND"]);

/** Minimal structural view of the `/startup` registrar surface (C2 step 3). */
interface StartupRegistrars {
	registerBuiltInsProvider: (provider: () => void | Promise<void>) => void;
	registerBuiltIns: (workflows: readonly { readonly name: string }[]) => void;
}

/** True when `err` (or its cause chain) is a module-not-found failure. */
function isModuleNotFoundError(err: unknown): boolean {
	for (
		let cur: unknown = err, depth = 0;
		cur != null && depth < 16;
		cur = (cur as { cause?: unknown }).cause, depth++
	) {
		if (typeof cur === "object" && MODULE_NOT_FOUND_CODES.has(String((cur as { code?: unknown }).code))) {
			return true;
		}
	}
	return false;
}

/**
 * Register the package's built-in workflows (`spec-build`, `spec-bug`) with
 * the rpiv-workflow runtime, if that sibling is installed at a compatible
 * version. A missing sibling resolves to a warned no-op; an incompatible
 * registrar surface throws naming the required range; any other failure
 * re-throws so genuine bugs surface.
 */
export async function registerBuiltInWorkflows(): Promise<void> {
	let startup: Partial<StartupRegistrars>;
	try {
		// Thin `/startup` entry (~9 ms, no DSL/runner) — dynamic so the entry's
		// static load graph never touches the runtime (SC-003).
		// SAFETY: the namespace is feature-checked (both registrars typeof-validated)
		// immediately below before any member is used; the cast only shapes it.
		startup = (await import("@juicesharp/rpiv-workflow/startup")) as unknown as Partial<StartupRegistrars>;
	} catch (err) {
		if (isModuleNotFoundError(err)) {
			// Runtime absent — built-ins are consumed only by `/wf`, which lives in
			// the runtime itself, so there is nothing to lose; warn with guidance.
			console.error(
				`${WARNING_PREFIX} rpiv-workflow runtime not found — \`spec-build\` and \`spec-bug\` are unavailable. Install \`@juicesharp/rpiv-workflow\` (>=2.16.0).`,
			);
			return;
		}
		throw err;
	}

	const { registerBuiltInsProvider, registerBuiltIns } = startup;
	if (typeof registerBuiltInsProvider !== "function" || typeof registerBuiltIns !== "function") {
		throw new Error(
			`${WARNING_PREFIX} incompatible rpiv-workflow runtime — requires ${REQUIRED_RANGE} (registrar API missing: registerBuiltInsProvider/registerBuiltIns not functions). Update or reinstall @juicesharp/rpiv-workflow at ${REQUIRED_RANGE}.`,
		);
	}

	// Lazy provider: the definitions build on first flush (first `/wf`), not at
	// session start. Provider-thunk failures are recorded by the runtime and
	// surfaced as load issues — NOT double-reported here (C3 note).
	registerBuiltInsProvider(async () => {
		// STRICTLY sequential: both definition modules transitively import the
		// runtime barrel; firing them concurrently makes jiti (pi's dev loader)
		// hand the second caller a half-initialized barrel namespace (the race
		// documented in rpiv-core's index.ts). Chaining lets the second import
		// resolve from the module cache after the first fully evaluated.
		const specBuild = await import("./workflows/spec-build.js");
		const specBug = await import("./workflows/spec-bug.js");
		registerBuiltIns([specBuild.specBuildWorkflow, specBug.specBugWorkflow]);
	});
}
