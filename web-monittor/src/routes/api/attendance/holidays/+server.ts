import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { mapWriteError } from '$lib/server/httpErrors';
import { ATTENDANCE_ACTIVITY_TYPES, parseActivity } from '$lib/server/writes/activity';
import { AttendanceWrites } from '$lib/server/writes/attendance';

export const PUT: RequestHandler = async ({ locals, request }) => {
	if (!locals.user) throw error(401, 'Unauthorized');

	const body = (await request.json()) as {
		semesterId?: string;
		entries?: Array<{ scheduleId?: string; date?: string }>;
		isSharedCancellation?: boolean;
		activity?: unknown;
	};

	const activity = parseActivity(body.activity, ATTENDANCE_ACTIVITY_TYPES);
	try {
		const { entries } = await AttendanceWrites.bulkSetHolidays(body, {
			userId: locals.user.id,
			activity
		});
		return json({ records: entries });
	} catch (cause) {
		mapWriteError(cause);
	}
};
