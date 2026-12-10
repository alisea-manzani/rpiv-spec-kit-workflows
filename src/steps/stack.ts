/**
 * Deterministic tech-stack inference (T022; FR-004; research R5/R6;
 * contracts/tech-stack-choice.schema.md invariants 2–3).
 *
 * Ranks candidates from repo signals (`package.json`, lockfiles,
 * `tsconfig.json`, framework markers). `confidence: "high"` ONLY on decisive
 * signals (a `package.json` declaring TypeScript together with a
 * `tsconfig.json`); a bare repo yields ≥ 1 default candidate with
 * `confidence: "low"` so the stack-ask question is never suggestion-less.
 *
 * The recorded `TechStackChoice` artifact (`source: "inferred"`) is written
 * only on the high-confidence path — invariant 2 forbids `inferred` + `low`,
 * and low-confidence inference routes to stack-ask instead.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { defineCollector, defineParser, fs } from "@juicesharp/rpiv-workflow";
import type { StackCandidateValue, TechStackChoice } from "../schemas/tech-stack.js";

export interface StackInference {
	/** Ranked suggestions — always ≥ 1 (invariant 3). */
	candidates: StackCandidateValue[];
	confidence: "high" | "low";
}

const DEFAULT_CANDIDATE: StackCandidateValue = {
	stack: "node-22/typescript/vitest",
	evidence: "workflow default suggestion — no repo signals found",
};

function readJson(path: string): Record<string, unknown> | undefined {
	try {
		const parsed: unknown = JSON.parse(readFileSync(path, "utf-8"));
		return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)
			? (parsed as Record<string, unknown>)
			: undefined;
	} catch {
		return undefined;
	}
}

function dependencyNames(pkg: Record<string, unknown> | undefined): string[] {
	if (!pkg) return [];
	const names: string[] = [];
	for (const key of ["dependencies", "devDependencies", "peerDependencies"]) {
		const deps = pkg[key];
		if (typeof deps === "object" && deps !== null) names.push(...Object.keys(deps));
	}
	return names;
}

const FRAMEWORK_MARKERS: ReadonlyArray<readonly [string, string]> = [
	["react", "react"],
	["next", "next.js"],
	["vue", "vue"],
	["svelte", "svelte"],
	["express", "express"],
	["fastify", "fastify"],
	["hono", "hono"],
];

const TEST_RUNNERS: ReadonlyArray<readonly [string, string]> = [
	["vitest", "vitest"],
	["jest", "jest"],
	["mocha", "mocha"],
];

/**
 * Pure inference from repo signals — deterministic, no clock/randomness
 * (constitution IV; stage-contracts rule 2).
 */
export function inferTechStack(cwd: string): StackInference {
	const pkg = readJson(join(cwd, "package.json"));
	const deps = dependencyNames(pkg);
	const depSet = new Set(deps.map((d) => d.toLowerCase()));
	const candidates: StackCandidateValue[] = [];

	const hasTsConfig = existsSync(join(cwd, "tsconfig.json"));
	const declaresTypescript = depSet.has("typescript");

	if (hasTsConfig || declaresTypescript) {
		const evidence: string[] = [];
		if (hasTsConfig) evidence.push("tsconfig.json present");
		if (declaresTypescript) evidence.push("package.json declares typescript");
		candidates.push({ stack: "typescript", evidence: evidence.join("; ") });
	}

	// Runtime signal: package.json implies Node.
	if (pkg) {
		candidates.push({ stack: "node", evidence: "package.json present (Node project)" });
	}

	// Test-runner markers.
	for (const [dep, label] of TEST_RUNNERS) {
		if (depSet.has(dep)) {
			candidates.push({ stack: label, evidence: `package.json declares ${dep}` });
		}
	}

	// Framework markers.
	for (const [dep, label] of FRAMEWORK_MARKERS) {
		if (depSet.has(dep)) {
			candidates.push({ stack: label, evidence: `package.json declares ${dep}` });
		}
	}

	// Lockfile signals (package-manager ranking evidence).
	for (const lock of ["pnpm-lock.yaml", "yarn.lock", "package-lock.json", "bun.lockb"]) {
		if (existsSync(join(cwd, lock))) {
			candidates.push({ stack: `package-manager:${lock.split(".")[0]}`, evidence: `${lock} present` });
		}
	}

	if (candidates.length === 0) {
		// Bare repo: ≥ 1 default candidate, low confidence (invariant 3).
		return { candidates: [DEFAULT_CANDIDATE], confidence: "low" };
	}

	// High confidence ONLY on the decisive pair: typescript declared AND
	// tsconfig.json present.
	const confidence: "high" | "low" = hasTsConfig && declaresTypescript ? "high" : "low";
	return { candidates, confidence };
}

/**
 * Record a settled high-confidence inference as a validating TechStackChoice
 * (`source: "inferred"`, invariant 2/3 satisfied by construction). Returns
 * `null` for low-confidence inference — that path routes to stack-ask and
 * must never record an `inferred` artifact (invariant 2).
 */
export function settleInference(inference: StackInference): TechStackChoice | null {
	if (inference.confidence !== "high") return null;
	return {
		stack: inference.candidates[0].stack,
		source: "inferred",
		candidates: inference.candidates,
		confidence: "high",
		askedAt: null,
	};
}

/**
 * T040 — resolve the parked stack-ask question into a validating
 * TechStackChoice (contracts/tech-stack-choice.schema.md invariants 1, 2, 4):
 *
 * - answered            → `source: "developer"`, `askedAt` non-null
 * - delivered but NOT   → HALT — a non-answer in unattended mode never
 *   answered              records `"default"` (never plan unrecorded)
 * - delivery failure    → `source: "default"`, `askedAt` null — the ONLY
 *   path that may record `"default"`; structurally distinguishable from
 *   the halt path
 *
 * The parked question carries the ranked `candidates` as suggestions
 * (invariant 3 — inference offers workflow defaults for a bare repo, so the
 * question is never suggestion-less).
 */
export function resolveStackAsk(i: {
	delivered: boolean;
	answer?: string;
	candidates: readonly StackCandidateValue[];
	defaultStack: string;
	askedAt?: string | null;
}): TechStackChoice | { halt: string } {
	if (!i.delivered) {
		// Delivery error is the only path that records the workflow-declared
		// fallback; the developer was NOT asked, so askedAt stays null.
		return {
			stack: i.defaultStack,
			source: "default",
			candidates: [...i.candidates],
			confidence: "high",
			askedAt: null,
		};
	}
	if (typeof i.answer !== "string" || i.answer.length === 0) {
		return {
			halt: "stack-ask: the parked question was delivered but unanswered — halting rather than planning unrecorded (never records a default)",
		};
	}
	return {
		stack: i.answer,
		source: "developer",
		candidates: [...i.candidates],
		confidence: "high",
		askedAt: i.askedAt ?? new Date().toISOString(),
	};
}

// ---------------------------------------------------------------------------
// T040 — the stack-ask stage: park ONE ask_user_question with the ranked
// candidates as suggestions; record the answer deterministically.
// ---------------------------------------------------------------------------

/** Deterministic raw-answer record path for the parked question. */
export function stackAskAnswerPath(runId: string): string {
	return join(".rpiv", "artifacts", "stack-ask", runId, "answer.json");
}

/**
 * Outcome for the stack-ask stage: the child session parks the question and
 * records the RAW answer (`{ delivered, answer?, askedAt? }`) at the
 * deterministic path; THIS collector applies `resolveStackAsk` so the
 * `source`/`askedAt` rules live in code, not in model compliance. A missing
 * record (non-answer) is a fatal halt — never a silent default.
 */
export function stackAskOutcome() {
	return {
		name: "stack-ask",
		collector: defineCollector({
			collect: (ctx) => {
				const rel = stackAskAnswerPath(ctx.runId);
				if (!existsSync(join(ctx.cwd, rel))) {
					return {
						kind: "fatal" as const,
						message: `stack-ask: no answer record at ${rel} — the parked question was not answered; halting rather than planning unrecorded`,
					};
				}
				return { kind: "ok" as const, artifacts: [{ handle: fs(rel), role: "primary" as const }] };
			},
		}),
		parser: defineParser({
			parse: (ctx) => {
				const rel = stackAskAnswerPath(ctx.runId);
				let raw: { delivered?: unknown; answer?: unknown; askedAt?: unknown };
				try {
					raw = JSON.parse(readFileSync(join(ctx.cwd, rel), "utf-8")) as typeof raw;
				} catch (err) {
					return { kind: "fatal" as const, message: `stack-ask answer unreadable: ${String(err)}` };
				}
				// Deterministic re-inference supplies the ranked candidates
				// (invariant 3 — the question is never suggestion-less).
				const inference = inferTechStack(ctx.cwd);
				const resolved = resolveStackAsk({
					delivered: raw.delivered === true,
					answer: typeof raw.answer === "string" ? raw.answer : undefined,
					candidates: inference.candidates,
					defaultStack: inference.candidates[0]?.stack ?? "default",
					askedAt: typeof raw.askedAt === "string" ? raw.askedAt : null,
				});
				if ("halt" in resolved) return { kind: "fatal" as const, message: resolved.halt };
				return { kind: "ok" as const, payload: { kind: "stack-choice", data: resolved } };
			},
		}),
	};
}

/**
 * The parked-question dispatch: ONE ask_user_question carrying the ranked
 * candidates as suggestions, with the raw-answer record contract spelled out
 * (the collector — not the model — owns the source/askedAt rules).
 */
export function stackAskPrompt(i: {
	candidates: readonly StackCandidateValue[];
	answerPath: string;
	note?: string;
}): string {
	const suggestions = i.candidates.map((c, n) => `  ${n + 1}. ${c.stack} (${c.evidence})`).join("\n");
	return (
		`Stack checkpoint (parked question — ask exactly ONE ask_user_question with the ranked candidates ` +
		`as suggestions):\n${suggestions}\n` +
		`Ask the developer which tech stack to use for this feature. Then record the RAW answer as JSON ` +
		`at ${i.answerPath}:\n` +
		`  - answered:        { "delivered": true, "answer": "<chosen stack>", "askedAt": "<ISO timestamp>" }\n` +
		`  - delivery error:  { "delivered": false }\n` +
		`Write ONLY that record. A non-answer halts the run — never invent an answer and never record a ` +
		`default yourself (the workflow code owns the source/askedAt rules).` +
		(i.note ? `\n${i.note}` : "")
	);
}
