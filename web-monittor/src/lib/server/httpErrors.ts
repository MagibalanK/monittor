import { error } from '@sveltejs/kit';
import { isWriteError, writeErrorStatus } from './writes/errors';

function extractPgErrorCode(cause: unknown): string | null {
	let current: unknown = cause;
	for (let depth = 0; depth < 5 && typeof current === 'object' && current !== null; depth += 1) {
		const candidate = current as { code?: unknown; cause?: unknown };
		if (typeof candidate.code === 'string' && candidate.code.length > 0) {
			return candidate.code;
		}
		current = candidate.cause;
	}
	return null;
}

/** The only seam where a typed write failure or DB constraint becomes an HTTP error. */
export function mapWriteError(cause: unknown): never {
	if (isWriteError(cause)) throw error(writeErrorStatus(cause.code), cause.message);
	const pgCode = extractPgErrorCode(cause);
	if (pgCode === '23505') throw error(409, 'Conflict: duplicate record already exists.');
	if (pgCode === '23503') throw error(404, 'Referenced record was not found.');
	if (pgCode === '22P02') throw error(400, 'Invalid identifier or field format.');
	throw cause;
}
