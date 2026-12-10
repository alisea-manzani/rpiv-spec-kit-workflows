/**
 * T051 — Stack-inference ranking (contracts/tech-stack-choice.schema.md
 * invariants 2–3; data-model.md §5). Ranking from repo signals
 * (package.json, lockfiles, tsconfig.json, framework markers);
 * confidence: "high" only on decisive signals; bare repo yields >= 1 default
 * candidate with confidence: "low".
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import type { Output, RunView } from "@juicesharp/rpiv-workflow";
import { inferTechStack, settleInference } from "../../src/steps/stack.js";

const scratchDirs: string[] = [];
function scratchRepo(files: Record<string, string> = {}): string {
	const dir = mkdtempSync(join(tmpdir(), "spec-build-stack-"));
	scratchDirs.push(dir);
	for (const [rel, content] of Object.entries(files)) {
		const path = join(dir, rel);
		mkdirSync(join(path, ".."), { recursive: true });
		writeFileSync(path, content);
	}
	return dir;
}
afterAll(() => {
	for (const d of scratchDirs) rmSync(d, { recursive: true, force: true });
});

describe("inferTechStack (T051)", () => {
	it("a bare repo yields >= 1 default candidate with confidence: low", () => {
		const repo = scratchRepo();
		const r = inferTechStack(repo);
		expect(r.candidates.length).toBeGreaterThanOrEqual(1);
		expect(r.confidence).toBe("low");
		expect(r.candidates[0].evidence.length).toBeGreaterThan(0);
	});

	it("a TypeScript project with tsconfig + package.json(typescript) is high confidence", () => {
		const repo = scratchRepo({
			"package.json": JSON.stringify({
				name: "app",
				devDependencies: { typescript: "^5.7.0", vitest: "^2.1.0" },
			}),
			"tsconfig.json": JSON.stringify({ compilerOptions: { strict: true } }),
		});
		const r = inferTechStack(repo);
		expect(r.confidence).toBe("high");
		expect(r.candidates[0].stack.toLowerCase()).toContain("typescript");
		expect(r.candidates[0].evidence).toContain("tsconfig.json");
	});

	it("ranks signals: package.json deps inform candidates with evidence", () => {
		const repo = scratchRepo({
			"package.json": JSON.stringify({
				name: "app",
				dependencies: { react: "^19.0.0" },
				devDependencies: { typescript: "^5.7.0" },
			}),
			"tsconfig.json": "{}",
		});
		const r = inferTechStack(repo);
		expect(r.candidates.length).toBeGreaterThanOrEqual(1);
		const all = r.candidates.map((c) => `${c.stack} ${c.evidence}`).join("\n");
		expect(all.toLowerCase()).toContain("react");
	});

	it("lockfiles surface as ranking signals", () => {
		const repo = scratchRepo({
			"package.json": JSON.stringify({ name: "app" }),
			"pnpm-lock.yaml": "lockfileVersion: '9.0'\n",
		});
		const r = inferTechStack(repo);
		const all = r.candidates.map((c) => c.evidence).join("\n");
		expect(all).toContain("pnpm-lock.yaml");
	});

	it("package.json without tsconfig is NOT high confidence (no decisive pair)", () => {
		const repo = scratchRepo({
			"package.json": JSON.stringify({ name: "app", dependencies: { express: "^5.0.0" } }),
		});
		const r = inferTechStack(repo);
		expect(r.confidence).toBe("low");
	});

	it("candidates are always non-empty and each carries evidence (invariant 3)", () => {
		const repo = scratchRepo({ "tsconfig.json": "{}" });
		const r = inferTechStack(repo);
		expect(r.candidates.length).toBeGreaterThanOrEqual(1);
		for (const c of r.candidates) {
			expect(c.stack.length).toBeGreaterThanOrEqual(1);
			expect(c.evidence.length).toBeGreaterThanOrEqual(1);
		}
	});

	it("is deterministic — identical repos yield identical inference", () => {
		const files = {
			"package.json": JSON.stringify({ name: "app", devDependencies: { typescript: "^5.7.0" } }),
			"tsconfig.json": "{}",
		};
		const a = inferTechStack(scratchRepo(files));
		const b = inferTechStack(scratchRepo(files));
		expect(a).toEqual(b);
	});
});

describe("stack-ask resolution (T036/T040 — contracts/tech-stack-choice.schema.md invariants 1, 2, 4)", () => {
	const candidates = [
		{ stack: "node", evidence: "package.json" },
		{ stack: "default-ts", evidence: "workflow default" },
	];

	it("answering records source: developer with a non-null askedAt", async () => {
		const { resolveStackAsk } = await import("../../src/steps/stack.js");
		const choice = resolveStackAsk({
			delivered: true,
			answer: "bun",
			candidates,
			defaultStack: "default-ts",
			askedAt: "2026-12-07T00:00:00.000Z",
		});
		expect(choice).toMatchObject({ stack: "bun", source: "developer", askedAt: "2026-12-07T00:00:00.000Z" });
	});

	it("a delivered-but-unanswered question HALTS — never records default (invariant: unattended non-answer halts)", async () => {
		const { resolveStackAsk } = await import("../../src/steps/stack.js");
		const result = resolveStackAsk({
			delivered: true,
			candidates,
			defaultStack: "default-ts",
			askedAt: "2026-12-07T00:00:00.000Z",
		});
		expect("halt" in result).toBe(true);
	});

	it("a delivery failure records source: default with a null askedAt — distinguishable from the halt path", async () => {
		const { resolveStackAsk } = await import("../../src/steps/stack.js");
		const result = resolveStackAsk({
			delivered: false,
			candidates,
			defaultStack: "default-ts",
		});
		expect(result).toMatchObject({ stack: "default-ts", source: "default", askedAt: null });
		expect("halt" in result).toBe(false);
	});

	it("askedAt is non-null iff the developer was actually asked (invariant 4)", async () => {
		const { resolveStackAsk } = await import("../../src/steps/stack.js");
		const asked = resolveStackAsk({
			delivered: true,
			answer: "deno",
			candidates,
			defaultStack: "default-ts",
			askedAt: "2026-12-07T00:00:00.000Z",
		});
		const undelivered = resolveStackAsk({ delivered: false, candidates, defaultStack: "default-ts" });
		expect("askedAt" in asked && asked.askedAt).not.toBeNull();
		expect("askedAt" in undelivered && undelivered.askedAt).toBeNull();
	});

	it("low-confidence inference parks the ranked candidates as suggestions (never suggestion-less)", () => {
		const inference = inferTechStack(scratchRepo());
		expect(inference.confidence).toBe("low");
		expect(inference.candidates.length).toBeGreaterThanOrEqual(1);
		// settleInference returns null on low confidence — the ask route owns it.
		expect(settleInference(inference)).toBeNull();
	});
});

describe("stack checkpoint routing (T041)", () => {
	function stackState(confidence: "high" | "low", mode: "unattended" | "confirm"): RunView {
		const stackOutput: Output = {
			kind: "stack",
			data: { confidence },
			meta: { stage: "stack", stageNumber: 5, ts: "2026-12-07T00:00:00.000Z", runId: "r" },
			artifacts: [],
		};
		const guardOutput: Output = {
			kind: "guard",
			data: { mode },
			meta: { stage: "guard", stageNumber: 1, ts: "2026-12-07T00:00:00.000Z", runId: "r" },
			artifacts: [],
		};
		return { originalInput: "", output: undefined, named: { stack: [stackOutput], guard: [guardOutput] } };
	}

	it("unattended + high confidence → plan directly", async () => {
		const { stackRoute } = await import("../../src/steps/gates.js");
		const route = stackRoute({ askTarget: "stack-ask" });
		expect(route({ output: undefined, state: stackState("high", "unattended") })).toBe("plan");
	});

	it("confirmation mode always asks — even with high confidence", async () => {
		const { stackRoute } = await import("../../src/steps/gates.js");
		const route = stackRoute({ askTarget: "stack-ask" });
		expect(route({ output: undefined, state: stackState("high", "confirm") })).toBe("stack-ask");
	});

	it("low confidence asks in either mode (never plan unrecorded)", async () => {
		const { stackRoute } = await import("../../src/steps/gates.js");
		const route = stackRoute({ askTarget: "stack-ask" });
		expect(route({ output: undefined, state: stackState("low", "unattended") })).toBe("stack-ask");
		expect(route({ output: undefined, state: stackState("low", "confirm") })).toBe("stack-ask");
	});
});
