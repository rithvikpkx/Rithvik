/** Request-body helpers for the API routes (pure, so node:test can load them). */

/** Whether a parsed JSON value is a plain object: `null`, numbers, strings and arrays all parse fine, and reading a
 *  field off `null` would throw a 500 where the caller deserves a 400. */
export function isObject(v: unknown): v is Record<string, unknown> {
	return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** Parses a request body as a JSON object, or null when it is not JSON or not an object (the route answers 400). */
export async function readJsonObject(req: Request): Promise<Record<string, unknown> | null> {
	try {
		const v: unknown = await req.json();
		return isObject(v) ? v : null;
	} catch {
		return null;
	}
}

/** A field as a string, or "" when absent or of another type (a client may send `{"from": 1}`). */
export function str(v: unknown): string {
	return typeof v === "string" ? v : "";
}
