import { describe, expect, it } from 'vitest';
import { forbidden, invalid, isWriteError, notFound, writeErrorStatus } from './errors';

describe('write error transport mapping', () => {
	it('maps typed failures to the HTTP status the route adapters return', () => {
		expect(writeErrorStatus(invalid('bad date').code)).toBe(400);
		expect(writeErrorStatus(forbidden('foreign id').code)).toBe(403);
		expect(writeErrorStatus(notFound('missing').code)).toBe(404);
		expect(isWriteError(invalid('bad date'))).toBe(true);
		expect(isWriteError(new Error('other'))).toBe(false);
	});
});
