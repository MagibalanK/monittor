import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { NITT_LOCATION_PRESETS } from '$lib/locationPresets';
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

export const POST: RequestHandler = async ({ locals, request }) => {
	if (!locals.user) throw error(401, 'Unauthorized');

	const body = (await request.json()) as {
		id?: string;
		semesterId?: string;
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
		const { course } = await CourseWrites.create(body, {
			userId: locals.user.id,
			defaults: {
				defaultThreshold: locals.user.defaultThreshold,
				defaultOdIsPresent: locals.user.defaultOdIsPresent,
				defaultLocationPresetKey: locals.user.isDauthUser
					? (NITT_LOCATION_PRESETS[0]?.presetKey ?? null)
					: null
			},
			activity
		});
		return json({ course }, { status: 201 });
	} catch (cause) {
		mapWriteError(cause);
	}
};
