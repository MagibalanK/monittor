import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { mapWriteError } from '$lib/server/httpErrors';
import { ATTENDANCE_ACTIVITY_TYPES, parseActivity } from '$lib/server/writes/activity';
import { AttendanceWrites } from '$lib/server/writes/attendance';
import type { AttendanceStatus } from '$lib/utils/calculations';

export const PUT: RequestHandler = async ({ locals, request }) => {
	if (!locals.user) throw error(401, 'Unauthorized');

	const body = (await request.json()) as {
		semesterId?: string;
		date?: string;
		scheduleIds?: string[];
		status?: AttendanceStatus;
		isSharedCancellation?: boolean;
		activity?: unknown;
	};

	const activity = parseActivity(body.activity, ATTENDANCE_ACTIVITY_TYPES);
	try {
		const { entries } = await AttendanceWrites.bulkSetForDay(body, {
			userId: locals.user.id,
			activity
		});
		return json({ records: entries });
	} catch (cause) {
		mapWriteError(cause);
	}
};

export const DELETE: RequestHandler = async ({ locals, request }) => {
	if (!locals.user) throw error(401, 'Unauthorized');

	const body = (await request.json()) as {
		semesterId?: string;
		date?: string;
		scheduleIds?: string[];
		activity?: unknown;
	};

	const activity = parseActivity(body.activity, ATTENDANCE_ACTIVITY_TYPES);
	try {
		await AttendanceWrites.bulkClearForDay(body, {
			userId: locals.user.id,
			activity
		});
		return json({ ok: true });
	} catch (cause) {
		mapWriteError(cause);
	}
};
