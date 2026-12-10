/**
 * T008 — Schema tests for TechStackChoice
 * (contracts/tech-stack-choice.schema.md). Accepts valid choices; rejects:
 * empty `candidates`, `source: "inferred"` with `confidence: "low"`,
 * unknown source.
 */
import { describe, expect, it } from "vitest";
import { parseTechStackChoice } from "../../src/schemas/tech-stack.js";

const valid = (over: Record<string, unknown> = {}) => ({
	stack: "typescript/node-22/vitest",
	source: "inferred",
	candidates: [{ stack: "typescript/node-22/vitest", evidence: "package.json declares typescript" }],
	confidence: "high",
	askedAt: null,
	...over,
});

describe("TechStackChoice schema (T008)", () => {
	it("accepts a valid inferred high-confidence choice", () => {
		expect(parseTechStackChoice(valid()).ok).toBe(true);
	});

	it("accepts a developer-sourced answer with askedAt set", () => {
		const r = parseTechStackChoice(
			valid({ source: "developer", confidence: "low", askedAt: "2026-12-06T22:00:00.000Z" }),
		);
		expect(r.ok).toBe(true);
	});

	it("accepts a default-sourced fallback with askedAt null", () => {
		expect(parseTechStackChoice(valid({ source: "default" })).ok).toBe(true);
	});

	it("accepts multiple ranked candidates", () => {
		const r = parseTechStackChoice(
			valid({
				source: "developer",
				confidence: "low",
				askedAt: "2026-12-06T22:00:00.000Z",
				candidates: [
					{ stack: "typescript/node-22/vitest", evidence: "tsconfig.json present" },
					{ stack: "python/3.12/pytest", evidence: "pyproject.toml present" },
				],
			}),
		);
		expect(r.ok).toBe(true);
	});

	it("rejects empty candidates (invariant 3: never suggestion-less)", () => {
		expect(parseTechStackChoice(valid({ candidates: [] })).ok).toBe(false);
	});

	it("rejects source: inferred with confidence: low (invariant 2 refinement)", () => {
		expect(parseTechStackChoice(valid({ source: "inferred", confidence: "low" })).ok).toBe(false);
	});

	it("rejects an unknown source", () => {
		expect(parseTechStackChoice(valid({ source: "guessed" })).ok).toBe(false);
	});

	it("rejects an unknown confidence", () => {
		expect(parseTechStackChoice(valid({ confidence: "medium" })).ok).toBe(false);
	});

	it("rejects an empty stack string", () => {
		expect(parseTechStackChoice(valid({ stack: "" })).ok).toBe(false);
	});

	it("rejects candidates missing evidence", () => {
		const r = parseTechStackChoice(valid({ candidates: [{ stack: "x" }] }));
		expect(r.ok).toBe(false);
	});

	it("rejects non-object input", () => {
		expect(parseTechStackChoice(undefined).ok).toBe(false);
		expect(parseTechStackChoice(42).ok).toBe(false);
	});
});
