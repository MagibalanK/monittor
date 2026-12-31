import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { mapWriteError } from '$lib/server/httpErrors';
import { invalid } from '$lib/server/writes/errors';
import { setSemesterShareCodeLocked } from '$lib/server/semesters/sharing';

export const PATCH: RequestHandler = async ({ locals, params, request }) => {
	if (!locals.user) throw error(401, 'Unauthorized');

	const body = (await request.json().catch(() => ({}))) as { locked?: unknown };

	try {
		if (typeof body.locked !== 'boolean') {
			throw invalid('locked must be a boolean.');
		}
		const result = await setSemesterShareCodeLocked(params.id, locals.user.id, body.locked);
		return json({ ok: true, ...result });
	} catch (cause) {
		mapWriteError(cause);
	}
};
