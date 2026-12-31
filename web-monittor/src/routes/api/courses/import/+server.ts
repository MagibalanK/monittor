import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { NITT_LOCATION_PRESETS } from '$lib/locationPresets';
import { getDb } from '$lib/server/db';
import { mapWriteError } from '$lib/server/httpErrors';
import { COURSES_IMPORT_ACTIVITY_TYPES, parseActivity } from '$lib/server/writes/activity';
import { CourseWrites, type CourseInput } from '$lib/server/writes/course';

const MAX_COURSES = 50;

export const POST: RequestHandler = async ({ locals, request }) => {
	if (!locals.user) throw error(401, 'Unauthorized');

	const body = (await request.json()) as {
		semesterId?: string;
		courses?: CourseInput[];
		activity?: unknown;
	};
	const activity = parseActivity(body.activity, COURSES_IMPORT_ACTIVITY_TYPES);
	if (typeof body.semesterId !== 'string' || !body.semesterId) {
		throw error(400, 'semesterId is required.');
	}
	if (!Array.isArray(body.courses) || body.courses.length === 0) {
		throw error(400, 'At least one course is required.');
	}
	if (body.courses.length > MAX_COURSES) {
		throw error(400, `A maximum of ${MAX_COURSES} courses can be imported at once.`);
	}

	try {
		const userId = locals.user.id;
		const defaults = {
			defaultThreshold: locals.user.defaultThreshold,
			defaultOdIsPresent: locals.user.defaultOdIsPresent,
			defaultLocationPresetKey: locals.user.isDauthUser
				? (NITT_LOCATION_PRESETS[0]?.presetKey ?? null)
				: null
		};
		const created = await CourseWrites.createMany(
			body.courses!.map((course) => ({ ...course, semesterId: body.semesterId })),
			{ userId, executor: getDb(), defaults },
			activity
		);
		return json(created, { status: 201 });
	} catch (cause) {
		mapWriteError(cause);
	}
};
