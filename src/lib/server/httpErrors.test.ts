import { describe, expect, it } from 'vitest';
import { mapWriteError } from './httpErrors';
import { WriteError } from './writes/errors';

function catchThrown(fn: () => never): unknown {
	try {
		fn();
	} catch (err) {
		return err;
	}
}

describe('mapWriteError', () => {
	it('maps typed WriteError to its HTTP status and message', () => {
		const err = catchThrown(() => mapWriteError(new WriteError('not-found', 'Course not found'))) as {
			status: number;
			body: { message: string };
		};
		expect(err.status).toBe(404);
		expect(err.body.message).toBe('Course not found');
	});

	it('maps Postgres 23505 unique_violation to 409', () => {
		const pgErr = Object.assign(new Error('duplicate key'), { code: '23505' });
		const err = catchThrown(() => mapWriteError(pgErr)) as {
			status: number;
			body: { message: string };
		};
		expect(err.status).toBe(409);
		expect(err.body.message).toContain('Conflict');
	});

	it('maps nested Postgres 23503 foreign_key_violation to 404', () => {
		const pgErr = Object.assign(new Error('fk violation'), { code: '23503' });
		const wrapped = new Error('query failed', { cause: pgErr });
		const err = catchThrown(() => mapWriteError(wrapped)) as {
			status: number;
			body: { message: string };
		};
		expect(err.status).toBe(404);
		expect(err.body.message).toContain('Referenced record');
	});

	it('maps Postgres 22P02 invalid_text_representation to 400', () => {
		const pgErr = Object.assign(new Error('invalid input syntax for type uuid'), { code: '22P02' });
		const err = catchThrown(() => mapWriteError(pgErr)) as {
			status: number;
			body: { message: string };
		};
		expect(err.status).toBe(400);
	});

	it('rethrows unrelated errors untouched', () => {
		const unknown = new Error('boom');
		const caught = catchThrown(() => mapWriteError(unknown));
		expect(caught).toBe(unknown);
	});
});
