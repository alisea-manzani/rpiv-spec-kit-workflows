/**
 * Deterministic mock host for integration tests (research R9: "the rpiv
 * embedding API (runWorkflow with a host port) makes an in-process
 * integration test feasible without a live pi session").
 *
 * The mock stands in for the pi child-session machinery: every dispatched
 * stage prompt is handed to a scenario callback that materialises the
 * stage's artifacts on disk (exactly what a real child session's tool calls
 * would do), then the runner proceeds as usual. Script stages run for real.
 */
import type { WorkflowHostContext, WorkflowSessionContext } from "@juicesharp/rpiv-workflow";

export interface MockHostOptions {
	cwd: string;
	/** Materialise the stage's artifacts from its dispatch prompt. */
	onPrompt: (prompt: string) => void | Promise<void>;
	/**
	 * Validation-retry follow-up: the runner re-prompts the SAME child via
	 * `sendUserMessage` (extraction.ts `askAgentToFix`); the scenario may
	 * re-materialise artifacts in response.
	 */
	onResend?: (msg: string) => void | Promise<void>;
}

export interface MockHost {
	ctx: WorkflowHostContext;
	/** Every prompt the runner dispatched, in order. */
	prompts: string[];
}

export function createMockHost(opts: MockHostOptions): MockHost {
	const prompts: string[] = [];

	const baseCtx = (): WorkflowHostContext => ({
		cwd: opts.cwd,
		hasUI: false,
		ui: { notify: () => {} },
		sessionManager: {
			getBranch: () => [
				{
					type: "message",
					message: { role: "assistant", content: [{ type: "text", text: "mock session" }], stopReason: "stop" },
				},
			],
			getSessionId: () => "mock-session",
			getSessionFile: () => undefined,
		},
		waitForIdle: async () => {},
		maxConcurrency: 1,
		spawnChild: async <T>(options: {
			prompt: string;
			withSession: (child: WorkflowSessionContext) => Promise<T>;
		}): Promise<T> => {
			prompts.push(options.prompt);
			const child: WorkflowSessionContext = {
				...baseCtx(),
				sendUserMessage: async (msg: string) => {
					prompts.push(msg);
					if (opts.onResend) await opts.onResend(msg);
				},
			};
			// The "agent" acts: materialise artifacts, then settle.
			await opts.onPrompt(options.prompt);
			return options.withSession(child);
		},
	});

	return { ctx: baseCtx(), prompts };
}
