import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { mapWriteError } from '$lib/server/httpErrors';
import { getSemesterSyncVersion } from '$lib/server/semesters/sharing';

export const GET: RequestHandler = async ({ locals, params }) => {
	if (!locals.user) throw error(401, 'Unauthorized');

	try {
		const syncVersion = await getSemesterSyncVersion(params.id, locals.user.id);
		return json(
			{ syncVersion },
			{
				headers: {
					'Cache-Control': 'no-store'
				}
			}
		);
	} catch (cause) {
		mapWriteError(cause);
	}
};
