import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { mapWriteError } from '$lib/server/httpErrors';
import { parseActivity, SCHEDULE_ACTIVITY_TYPES } from '$lib/server/writes/activity';
import { ScheduleWrites } from '$lib/server/writes/schedule';

export const POST: RequestHandler = async ({ locals, request }) => {
	if (!locals.user) throw error(401, 'Unauthorized');

	const body = (await request.json()) as {
		id?: string;
		courseId?: string;
		specificDate?: string;
		startTime?: string | null;
		endTime?: string | null;
		activity?: unknown;
	};
	const activity = parseActivity(body.activity, SCHEDULE_ACTIVITY_TYPES);

	try {
		const { schedule } = await ScheduleWrites.createAdHoc(body, {
			userId: locals.user.id,
			activity
		});
		return json({ schedule }, { status: 201 });
	} catch (cause) {
		mapWriteError(cause);
	}
};
