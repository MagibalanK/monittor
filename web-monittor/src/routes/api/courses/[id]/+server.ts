import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { CourseWrites } from '$lib/server/writes/course';
import { COURSE_ACTIVITY_TYPES, parseActivity } from '$lib/server/writes/activity';
import { mapWriteError } from '$lib/server/httpErrors';
import type { DayOfWeek } from '$lib/utils/calculations';

interface ScheduleInput {
	id?: string;
	day: DayOfWeek;
	startTime?: string | null;
	endTime?: string | null;
}

export const PATCH: RequestHandler = async ({ locals, params, request }) => {
	if (!locals.user) throw error(401, 'Unauthorized');

	const body = (await request.json()) as {
		name?: string;
		description?: string | null;
		color?: string;
		iconSvg?: string;
		threshold?: number;
		odIsPresent?: boolean;
		schedules?: ScheduleInput[];
		activity?: unknown;
	};
	const activity = parseActivity(body.activity, COURSE_ACTIVITY_TYPES);

	try {
		await CourseWrites.update(params.id, body, { userId: locals.user.id, activity });
		return json({ ok: true });
	} catch (cause) {
		mapWriteError(cause);
	}
};

export const DELETE: RequestHandler = async ({ locals, params, request }) => {
	if (!locals.user) throw error(401, 'Unauthorized');

	// Deletes may carry no body when no local Activity exists.
	const body = (await request.json().catch(() => ({}))) as { activity?: unknown };
	const activity = parseActivity(body.activity, COURSE_ACTIVITY_TYPES);

	try {
		await CourseWrites.remove(params.id, { userId: locals.user.id, activity });
		return json({ ok: true });
	} catch (cause) {
		mapWriteError(cause);
	}
};
