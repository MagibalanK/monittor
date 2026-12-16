import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { mapWriteError } from '$lib/server/httpErrors';
import { getSemesterSharingDetails } from '$lib/server/semesters/sharing';

export const GET: RequestHandler = async ({ locals, params }) => {
	if (!locals.user) throw error(401, 'Unauthorized');

	try {
		const details = await getSemesterSharingDetails(params.id, locals.user.id);
		return json(details);
	} catch (cause) {
		mapWriteError(cause);
	}
};
