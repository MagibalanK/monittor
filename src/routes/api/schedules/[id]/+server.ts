import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { mapWriteError } from '$lib/server/httpErrors';
import { parseActivity, SCHEDULE_ACTIVITY_TYPES } from '$lib/server/writes/activity';
import { ScheduleWrites } from '$lib/server/writes/schedule';

export const DELETE: RequestHandler = async ({ locals, params, request }) => {
	if (!locals.user) throw error(401, 'Unauthorized');

	// Deletes may carry no body when no local Activity exists.
	const body = (await request.json().catch(() => ({}))) as { activity?: unknown };
	const activity = parseActivity(body.activity, SCHEDULE_ACTIVITY_TYPES);

	try {
		await ScheduleWrites.remove(params.id, { userId: locals.user.id, activity });
		return json({ ok: true });
	} catch (cause) {
		mapWriteError(cause);
	}
};
