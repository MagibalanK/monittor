import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { AttendanceWrites } from '$lib/server/writes/attendance';
import { mapWriteError } from '$lib/server/httpErrors';
import type { AttendanceStatus } from '$lib/utils/calculations';

export const PUT: RequestHandler = async ({ locals, request }) => {
	if (!locals.user) throw error(401, 'Unauthorized');

	const body = (await request.json()) as {
		scheduleId?: string;
		date?: string;
		status?: AttendanceStatus;
	};

	try {
		const { record } = await AttendanceWrites.set(body, { userId: locals.user.id });
		return json({ record });
	} catch (cause) {
		mapWriteError(cause);
	}
};

export const DELETE: RequestHandler = async ({ locals, request }) => {
	if (!locals.user) throw error(401, 'Unauthorized');

	const body = (await request.json()) as { scheduleId?: string; date?: string };

	try {
		await AttendanceWrites.clear(body, { userId: locals.user.id });
		return json({ ok: true });
	} catch (cause) {
		mapWriteError(cause);
	}
};

/** Spec Section 3B: cancel the source slot and create an AD_HOC compensation slot. */
export const POST: RequestHandler = async ({ locals, request }) => {
	if (!locals.user) throw error(401, 'Unauthorized');

	const body = (await request.json()) as {
		compScheduleId?: string;
		scheduleId?: string;
		sourceDate?: string;
		targetDate?: string;
		startTime?: string | null;
		endTime?: string | null;
	};

	try {
		const result = await AttendanceWrites.reschedule(body, { userId: locals.user.id });
		return json(result, { status: 201 });
	} catch (cause) {
		mapWriteError(cause);
	}
};
