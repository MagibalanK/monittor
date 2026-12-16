import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { mapWriteError } from '$lib/server/httpErrors';
import { parseActivity, SEMESTER_ACTIVITY_TYPES } from '$lib/server/writes/activity';
import { SemesterWrites } from '$lib/server/writes/semester';

export const POST: RequestHandler = async ({ locals, request }) => {
	if (!locals.user) throw error(401, 'Unauthorized');

	const body = (await request.json()) as {
		id?: string;
		name?: string;
		startDate?: string;
		endDate?: string;
		setActive?: boolean;
		activity?: unknown;
	};
	const activity = parseActivity(body.activity, SEMESTER_ACTIVITY_TYPES);

	try {
		const { activeSemesterId } = await SemesterWrites.create(body, {
			userId: locals.user.id,
			activity
		});
		return json({ ok: true, activeSemesterId }, { status: 201 });
	} catch (cause) {
		mapWriteError(cause);
	}
};
