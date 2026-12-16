import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { mapWriteError } from '$lib/server/httpErrors';
import { regenerateSemesterShareCode } from '$lib/server/semesters/sharing';

export const POST: RequestHandler = async ({ locals, params }) => {
	if (!locals.user) throw error(401, 'Unauthorized');

	try {
		const result = await regenerateSemesterShareCode(params.id, locals.user.id);
		return json({ ok: true, ...result });
	} catch (cause) {
		mapWriteError(cause);
	}
};
