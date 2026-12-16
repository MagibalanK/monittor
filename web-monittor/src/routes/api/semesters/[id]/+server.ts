import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { mapWriteError } from '$lib/server/httpErrors';
import { removeOrLeaveSemester } from '$lib/server/semesters/sharing';
import { parseActivity, SEMESTER_ACTIVITY_TYPES } from '$lib/server/writes/activity';
import { SemesterWrites } from '$lib/server/writes/semester';

export const PATCH: RequestHandler = async ({ locals, params, request }) => {
	if (!locals.user) throw error(401, 'Unauthorized');

	const body = (await request.json()) as {
		name?: string;
		startDate?: string;
		endDate?: string;
		activate?: boolean;
		activity?: unknown;
	};
	const activity = parseActivity(body.activity, SEMESTER_ACTIVITY_TYPES);

	try {
		const { activeSemesterId } = await SemesterWrites.update(params.id, body, {
			userId: locals.user.id,
			activity
		});
		return json({ ok: true, activeSemesterId });
	} catch (cause) {
		mapWriteError(cause);
	}
};

export const DELETE: RequestHandler = async ({ locals, params, request }) => {
	if (!locals.user) throw error(401, 'Unauthorized');

	// Deletes may carry no body when no local Activity exists.
	const body = (await request.json().catch(() => ({}))) as {
		activity?: unknown;
		transferToUserId?: string;
	};
	const activity = parseActivity(body.activity, SEMESTER_ACTIVITY_TYPES);

	try {
		const { activeSemesterId } = await removeOrLeaveSemester(params.id, locals.user.id, {
			activity,
			transferToUserId: body.transferToUserId
		});
		return json({ ok: true, activeSemesterId });
	} catch (cause) {
		mapWriteError(cause);
	}
};
