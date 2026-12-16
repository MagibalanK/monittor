import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { mapWriteError } from '$lib/server/httpErrors';
import { DAY_NOTE_ACTIVITY_TYPES, parseActivity } from '$lib/server/writes/activity';
import { DayNoteWrites } from '$lib/server/writes/dayNote';

export const PUT: RequestHandler = async ({ locals, request }) => {
	if (!locals.user) throw error(401, 'Unauthorized');

	const body = (await request.json()) as {
		semesterId?: string;
		date?: string;
		note?: string;
		activity?: unknown;
	};

	const activity = parseActivity(body.activity, DAY_NOTE_ACTIVITY_TYPES);
	try {
		const { entry } = await DayNoteWrites.set(
			{
				semesterId: body.semesterId ?? '',
				date: body.date ?? '',
				note: body.note ?? ''
			},
			{ userId: locals.user.id, activity }
		);
		return json({ dayNote: entry });
	} catch (cause) {
		mapWriteError(cause);
	}
};

export const DELETE: RequestHandler = async ({ locals, request }) => {
	if (!locals.user) throw error(401, 'Unauthorized');

	const body = (await request.json()) as {
		semesterId?: string;
		date?: string;
		activity?: unknown;
	};

	const activity = parseActivity(body.activity, DAY_NOTE_ACTIVITY_TYPES);
	try {
		await DayNoteWrites.clear(
			{
				semesterId: body.semesterId ?? '',
				date: body.date ?? ''
			},
			{ userId: locals.user.id, activity }
		);
		return json({ ok: true });
	} catch (cause) {
		mapWriteError(cause);
	}
};
