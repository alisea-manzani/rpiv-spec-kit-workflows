/**
 * TechStackChoice — the recorded tech-stack decision at the pre-planning
 * checkpoint ("never plan against an unrecorded, unannounced stack").
 *
 * Canonical contract: specs/001-spec-build-workflow/contracts/tech-stack-choice.schema.md
 * Data model: specs/001-spec-build-workflow/data-model.md §5
 *
 * Invariant 2 (refinement beyond the base schema): `source: "inferred"`
 * requires `confidence: "high"` — low-confidence inference routes to
 * stack-ask, never straight to plan.
 *
 * SCHEMA VERSIONING (constitution Principle V): changes are MAJOR.
 */
import { Type, type Static } from "typebox";
import { issue, isPlainObject, standardSchemaFromCheck, type ParseResult, type SchemaIssue } from "./standard.js";

export const StackCandidate = Type.Object({
	stack: Type.String({ minLength: 1 }), // e.g. "typescript/node-22/vitest"
	evidence: Type.String({ minLength: 1 }), // repo signal justifying the ranking
});

export const TechStackChoiceSchema = Type.Object({
	stack: Type.String({ minLength: 1 }),
	source: Type.Union([
		Type.Literal("inferred"), // unattended inference from repo signals
		Type.Literal("developer"), // answered via parked question
		Type.Literal("default"), // only when the parked question could not be
		// delivered; a non-answer halts, never defaults
	]),
	candidates: Type.Array(StackCandidate, { minItems: 1 }),
	confidence: Type.Union([Type.Literal("high"), Type.Literal("low")]),
	askedAt: Type.Union([Type.String(), Type.Null()]),
});

export type TechStackChoice = Static<typeof TechStackChoiceSchema>;
export type StackCandidateValue = Static<typeof StackCandidate>;

const SOURCES = ["inferred", "developer", "default"] as const;

/**
 * Validate an unknown value as a TechStackChoice, enforcing the base schema
 * plus the invariant-2 refinement (`source: "inferred"` ⇒ `confidence: "high"`).
 */
export function parseTechStackChoice(value: unknown): ParseResult<TechStackChoice> {
	if (!isPlainObject(value)) {
		return { ok: false, issues: [issue("tech-stack choice must be a JSON object")] };
	}
	const issues: SchemaIssue[] = [];

	if (typeof value.stack !== "string" || value.stack.length < 1) {
		issues.push(issue("stack must be a non-empty string", ["stack"]));
	}
	if (typeof value.source !== "string" || !SOURCES.includes(value.source as (typeof SOURCES)[number])) {
		issues.push(issue(`source must be one of ${SOURCES.join(", ")}`, ["source"]));
	}
	if (!Array.isArray(value.candidates) || value.candidates.length < 1) {
		issues.push(issue("candidates must be a non-empty array (invariant 3: never suggestion-less)", ["candidates"]));
	} else {
		value.candidates.forEach((c, i) => {
			if (!isPlainObject(c)) {
				issues.push(issue("candidate must be an object", ["candidates", i]));
				return;
			}
			if (typeof c.stack !== "string" || c.stack.length < 1) {
				issues.push(issue("candidate.stack must be a non-empty string", ["candidates", i, "stack"]));
			}
			if (typeof c.evidence !== "string" || c.evidence.length < 1) {
				issues.push(issue("candidate.evidence must be a non-empty string", ["candidates", i, "evidence"]));
			}
		});
	}
	if (value.confidence !== "high" && value.confidence !== "low") {
		issues.push(issue('confidence must be "high" or "low"', ["confidence"]));
	}
	if (!(value.askedAt === null || typeof value.askedAt === "string")) {
		issues.push(issue("askedAt must be an ISO string or null", ["askedAt"]));
	}
	// Invariant 2 refinement (data-model §5 validation rules).
	if (value.source === "inferred" && value.confidence !== "high") {
		issues.push(
			issue(
				'source "inferred" requires confidence "high" — low-confidence inference routes to stack-ask (invariant 2)',
				["source"],
			),
		);
	}

	if (issues.length > 0) return { ok: false, issues };
	// SAFETY: stack/source/candidates/confidence/askedAt were validated and
	// narrowed above (including the inferred⇒high-confidence refinement);
	// the cast only attaches the static type.
	return { ok: true, value: value as unknown as TechStackChoice };
}

/** Standard Schema v1 wrapper — the runner-facing `outputSchema`. */
export const TechStackChoiceStandardSchema = standardSchemaFromCheck<TechStackChoice>(
	"spec-build/tech-stack-choice",
	parseTechStackChoice,
);
