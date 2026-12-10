/**
 * Shared Standard-Schema-v1 plumbing for the spec-build channel schemas.
 *
 * The schemas in `src/schemas/` are authored as TypeBox definitions (the
 * canonical contract shape, per contracts/*.schema.md) and validated by
 * hand-written parsers that return actionable issue messages (constitution
 * III: "runtime validation MUST reject malformed input with an actionable
 * error"). `standardSchemaFromCheck` wraps a parser as a Standard Schema v1
 * value so the rpiv runner can use the same validation as a stage
 * `outputSchema` — one validation path, two consumers (unit tests + runner).
 *
 * Schema-versioning policy (constitution Principle V; tasks T049): changing
 * any field, enum, or refinement in these modules is a MAJOR version change.
 */

export interface SchemaIssue {
	message: string;
	path?: ReadonlyArray<string | number>;
}

export type ParseResult<T> = { ok: true; value: T } | { ok: false; issues: readonly SchemaIssue[] };

/** Minimal structural shape of Standard Schema v1 (no external dep needed). */
export interface StandardSchemaLike<out T = unknown> {
	"~standard": {
		version: 1;
		vendor: string;
		validate: (value: unknown) => { value: T } | { issues: readonly Readonly<SchemaIssue>[] };
	};
}

/** Wrap a pure check function as a Standard Schema v1 validator. */
export function standardSchemaFromCheck<T>(
	vendor: string,
	check: (value: unknown) => ParseResult<T>,
): StandardSchemaLike<T> {
	return {
		"~standard": {
			version: 1,
			vendor,
			validate: (value: unknown) => {
				const result = check(value);
				return result.ok ? { value: result.value } : { issues: result.issues };
			},
		},
	};
}

export function isPlainObject(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function issue(message: string, path?: ReadonlyArray<string | number>): SchemaIssue {
	return path && path.length > 0 ? { message, path } : { message };
}
