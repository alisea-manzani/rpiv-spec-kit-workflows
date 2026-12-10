/**
 * pi extension entry for the `rpiv-spec-kit-workflows` package.
 *
 * Contract: specs/003-package-as-rpiv-pi-extension/contracts/extension-entry.md
 * (C1, C3-c). Synchronous default export — the host load path never awaits
 * runtime imports. Registration proceeds as a fire-and-forget async task that
 * delegates laziness to the runtime's provider mechanism; the entry registers
 * no pi commands, tools, flags, or event handlers, and NEVER throws: every
 * failure path resolves to a `[rpiv-spec-kit-workflows]`-prefixed warning, so a
 * broken registration can never brick session startup (FR-006, SC-005) —
 * mirroring rpiv-core's `logRegistrationFailure` posture.
 */
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

import { registerBuiltInWorkflows } from "./register-built-ins.js";

export default function registerSpecBuildExtensions(_pi: ExtensionAPI): void {
	// Fire-and-forget: the workflow registry is read lazily at `/wf` time, long
	// after this settles. The `.catch` is the entry's only error channel;
	// provider-thunk failures have their own runtime channel (load issues).
	void registerBuiltInWorkflows().catch((err: unknown) => {
		console.error("[rpiv-spec-kit-workflows] failed to register built-in workflows:", err);
	});
}
