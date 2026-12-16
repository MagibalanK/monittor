import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { mapWriteError } from '$lib/server/httpErrors';
import { setCourseLocationZones } from '$lib/server/locations';
import { LOCATION_ACTIVITY_TYPES, parseActivity } from '$lib/server/writes/activity';

export const PUT: RequestHandler = async ({ locals, request }) => {
	if (!locals.user) throw error(401, 'Unauthorized');

	const body = (await request.json().catch(() => null)) as {
		courseId?: unknown;
		zoneIds?: unknown;
		activity?: unknown;
	} | null;

	const activity = parseActivity(body?.activity, LOCATION_ACTIVITY_TYPES);

	if (typeof body?.courseId !== 'string') {
		throw error(400, 'courseId is required.');
	}

	try {
		const zoneIds = await setCourseLocationZones(
			locals.user,
			body.courseId,
			body.zoneIds,
			activity
		);
		return json({ courseId: body.courseId, zoneIds });
	} catch (cause) {
		mapWriteError(cause);
	}
};
