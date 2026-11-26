import { error } from '@sveltejs/kit';
import { isWriteError, writeErrorStatus } from './writes/errors';

/** The only seam where a typed write failure becomes an HTTP error. */
export function mapWriteError(cause: unknown): never {
	if (isWriteError(cause)) throw error(writeErrorStatus(cause.code), cause.message);
	throw cause;
}
