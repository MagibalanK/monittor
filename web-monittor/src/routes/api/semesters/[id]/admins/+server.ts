import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { mapWriteError } from '$lib/server/httpErrors';
import { addSemesterAdmin } from '$lib/server/semesters/sharing';

export const POST: RequestHandler = async ({ locals, params, request }) => {
	if (!locals.user) throw error(401, 'Unauthorized');

	const body = (await request.json().catch(() => ({}))) as {
		email?: unknown;
		courseIds?: unknown;
	};

	try {
		const details = await addSemesterAdmin(
			params.id,
			locals.user.id,
			body.email,
			body.courseIds ?? []
		);
		return json(details, { status: 201 });
	} catch (cause) {
		mapWriteError(cause);
	}
};
