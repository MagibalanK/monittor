import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { mapWriteError } from '$lib/server/httpErrors';
import { ScheduleWrites } from '$lib/server/writes/schedule';

export const DELETE: RequestHandler = async ({ locals, params }) => {
	if (!locals.user) throw error(401, 'Unauthorized');

	try {
		await ScheduleWrites.remove(params.id, { userId: locals.user.id });
		return json({ ok: true });
	} catch (cause) {
		mapWriteError(cause);
	}
};
