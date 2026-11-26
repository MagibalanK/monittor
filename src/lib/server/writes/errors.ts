/** Typed failures from the write modules; the transport seam maps them to HTTP. */
export type WriteErrorCode = 'not-found' | 'forbidden' | 'invalid';

export class WriteError extends Error {
	readonly code: WriteErrorCode;

	constructor(code: WriteErrorCode, message: string) {
		super(message);
		this.name = 'WriteError';
		this.code = code;
	}
}

export function notFound(message: string): WriteError {
	return new WriteError('not-found', message);
}

export function forbidden(message: string): WriteError {
	return new WriteError('forbidden', message);
}

export function invalid(message: string): WriteError {
	return new WriteError('invalid', message);
}

export function isWriteError(value: unknown): value is WriteError {
	return value instanceof WriteError;
}

export function writeErrorStatus(code: WriteErrorCode): 400 | 403 | 404 {
	return code === 'invalid' ? 400 : code === 'forbidden' ? 403 : 404;
}
