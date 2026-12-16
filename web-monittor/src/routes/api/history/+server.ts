import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import {
	applyHistoryStep,
	recordActivityLog,
	undoAllTodayChanges
} from '$lib/server/history';
import type { ActivityDirection, UndoableActivity } from '$lib/types/history';
import { mapWriteError } from '$lib/server/httpErrors';

function parseDayStart(raw?: string): Date {
	if (raw) {
		const parsed = new Date(raw);
		if (!Number.isNaN(parsed.getTime())) return parsed;
	}
	const fallback = new Date();
	fallback.setHours(0, 0, 0, 0);
	return fallback;
}

export const POST: RequestHandler = async ({ locals, request }) => {
	if (!locals.user) throw error(401, 'Unauthorized');

	const body = (await request.json()) as {
		activity?: UndoableActivity;
		dayStartIso?: string;
	};

	if (!body.activity || !body.activity.type) {
		throw error(400, 'Activity payload is required.');
	}

	try {
		await recordActivityLog(
			locals.user.id,
			body.activity,
			body.dayStartIso ? parseDayStart(body.dayStartIso) : undefined
		);
	} catch (cause) {
		mapWriteError(cause);
	}

	return json({ ok: true }, { status: 201 });
};

export const PUT: RequestHandler = async ({ locals, request }) => {
	if (!locals.user) throw error(401, 'Unauthorized');

	const body = (await request.json()) as {
		activity?: UndoableActivity;
		direction?: ActivityDirection;
	};

	if (
		!body.activity ||
		!body.activity.type ||
		(body.direction !== 'undo' && body.direction !== 'redo')
	) {
		throw error(400, 'Activity payload and valid direction ("undo" | "redo") are required.');
	}

	try {
		await applyHistoryStep(locals.user.id, body.activity, body.direction);
	} catch (cause) {
		mapWriteError(cause);
	}
	return json({ ok: true });
};

export const DELETE: RequestHandler = async ({ locals, request }) => {
	if (!locals.user) throw error(401, 'Unauthorized');

	const body = (await request.json().catch(() => ({}))) as {
		dayStartIso?: string;
	};

	const dayStart = parseDayStart(body.dayStartIso);
	let restoredState;
	try {
		restoredState = await undoAllTodayChanges(locals.user.id, dayStart);
	} catch (cause) {
		mapWriteError(cause);
	}
	return json(restoredState);
};
