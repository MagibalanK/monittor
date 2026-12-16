import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { mapWriteError } from '$lib/server/httpErrors';
import {
	removeSemesterAdmin,
	updateSemesterAdminCourses
} from '$lib/server/semesters/sharing';

export const PATCH: RequestHandler = async ({ locals, params, request }) => {
	if (!locals.user) throw error(401, 'Unauthorized');

	const body = (await request.json().catch(() => ({}))) as { courseIds?: unknown };

	try {
		const details = await updateSemesterAdminCourses(
			params.id,
			locals.user.id,
			params.userId,
			body.courseIds ?? []
		);
		return json(details);
	} catch (cause) {
		mapWriteError(cause);
	}
};

export const DELETE: RequestHandler = async ({ locals, params }) => {
	if (!locals.user) throw error(401, 'Unauthorized');

	try {
		const details = await removeSemesterAdmin(params.id, locals.user.id, params.userId);
		return json(details);
	} catch (cause) {
		mapWriteError(cause);
	}
};
