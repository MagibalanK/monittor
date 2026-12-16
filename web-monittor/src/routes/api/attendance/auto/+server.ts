import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { mapWriteError } from '$lib/server/httpErrors';
import { AttendanceWrites } from '$lib/server/writes/attendance';

export const POST: RequestHandler = async ({ locals, request }) => {
	if (!locals.user) throw error(401, 'Unauthorized');

	const body = (await request.json().catch(() => null)) as {
		scheduleId?: unknown;
		date?: unknown;
		status?: unknown;
	} | null;

	try {
		const result = await AttendanceWrites.setIfUnmarked(body ?? {}, {
			userId: locals.user.id
		});
		return json(result);
	} catch (cause) {
		mapWriteError(cause);
	}
};
