import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { mapWriteError } from '$lib/server/httpErrors';
import { duplicateSemester } from '$lib/server/semesters/sharing';

export const POST: RequestHandler = async ({ locals, params }) => {
	if (!locals.user) throw error(401, 'Unauthorized');

	try {
		const result = await duplicateSemester(params.id, locals.user.id);
		return json({ ok: true, ...result }, { status: 201 });
	} catch (cause) {
		mapWriteError(cause);
	}
};
