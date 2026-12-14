import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getOwnedSemesterRawState } from '$lib/server/attendance';
import { mapWriteError } from '$lib/server/httpErrors';

export const GET: RequestHandler = async ({ locals, url }) => {
	if (!locals.user) throw error(401, 'Unauthorized');

	const semesterId = url.searchParams.get('semesterId');
	if (!semesterId) throw error(400, 'semesterId is required.');

	try {
		const rawState = await getOwnedSemesterRawState(locals.user.id, semesterId);
		if (!rawState) throw error(404, 'Semester not found');
		return json(rawState);
	} catch (cause) {
		mapWriteError(cause);
	}
};
