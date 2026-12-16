import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { mapWriteError } from '$lib/server/httpErrors';
import { joinSharedSemester } from '$lib/server/semesters/sharing';

export const POST: RequestHandler = async ({ locals, request }) => {
	if (!locals.user) throw error(401, 'Unauthorized');

	const body = (await request.json().catch(() => ({}))) as { code?: unknown };
	const code = typeof body.code === 'string' ? body.code : '';

	try {
		const result = await joinSharedSemester(code, locals.user.id);
		return json({ ok: true, ...result }, { status: 201 });
	} catch (cause) {
		mapWriteError(cause);
	}
};
