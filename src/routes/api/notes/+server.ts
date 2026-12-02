import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { mapWriteError } from '$lib/server/httpErrors';
import { NOTE_ACTIVITY_TYPES, parseActivity } from '$lib/server/writes/activity';
import { NoteWrites } from '$lib/server/writes/note';

export const PUT: RequestHandler = async ({ locals, request }) => {
	if (!locals.user) throw error(401, 'Unauthorized');

	const body = (await request.json()) as {
		scheduleId?: string;
		date?: string;
		note?: string;
		activity?: unknown;
	};
	const activity = parseActivity(body.activity, NOTE_ACTIVITY_TYPES);

	try {
		const { entry } = await NoteWrites.set(body, {
			userId: locals.user.id,
			activity
		});
		return json({ note: entry });
	} catch (cause) {
		mapWriteError(cause);
	}
};

export const DELETE: RequestHandler = async ({ locals, request }) => {
	if (!locals.user) throw error(401, 'Unauthorized');

	const body = (await request.json()) as {
		scheduleId?: string;
		date?: string;
		activity?: unknown;
	};
	const activity = parseActivity(body.activity, NOTE_ACTIVITY_TYPES);

	try {
		await NoteWrites.clear(body, { userId: locals.user.id, activity });
		return json({ ok: true });
	} catch (cause) {
		mapWriteError(cause);
	}
};
