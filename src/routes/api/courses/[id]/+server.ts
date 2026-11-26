import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { CourseWrites } from '$lib/server/writes/course';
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
		color?: string;
		iconSvg?: string;
		threshold?: number;
		odIsPresent?: boolean;
		schedules?: ScheduleInput[];
	};

	try {
		await CourseWrites.update(params.id, body, { userId: locals.user.id });
		return json({ ok: true });
	} catch (cause) {
		mapWriteError(cause);
	}
};

export const DELETE: RequestHandler = async ({ locals, params }) => {
	if (!locals.user) throw error(401, 'Unauthorized');

	try {
		await CourseWrites.remove(params.id, { userId: locals.user.id });
		return json({ ok: true });
	} catch (cause) {
		mapWriteError(cause);
	}
};
