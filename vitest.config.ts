import { defineConfig } from "vitest/config";

export default defineConfig({
	test: {
		environment: "node",
		// rpiv-workflow publishes raw TypeScript entry points (loaded via jiti
		// inside pi); inline it so vite-node/esbuild compiles it for vitest.
		server: {
			deps: {
				inline: [/@juicesharp\/rpiv-workflow/],
			},
		},
		include: ["tests/**/*.test.ts"],
		// Integration tests spawn real git subprocesses and write scratch
		// fixtures; give them headroom without making unit tests slower.
		testTimeout: 30_000,
	},
});
