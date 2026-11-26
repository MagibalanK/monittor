import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getOwnedSemester, getSemesterRawState } from '$lib/server/attendance';

export const GET: RequestHandler = async ({ locals, url }) => {
	if (!locals.user) throw error(401, 'Unauthorized');

	const semesterId = url.searchParams.get('semesterId');
	if (!semesterId) throw error(400, 'semesterId is required.');

	const owned = await getOwnedSemester(locals.user.id, semesterId);
	if (!owned) throw error(404, 'Semester not found');

	const rawState = await getSemesterRawState(owned.id);
	return json(rawState);
};
