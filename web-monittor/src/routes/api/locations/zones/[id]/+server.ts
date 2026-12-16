import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { mapWriteError } from '$lib/server/httpErrors';
import { deleteCustomLocationZone, updateCustomLocationZone } from '$lib/server/locations';
import { LOCATION_ACTIVITY_TYPES, parseActivity } from '$lib/server/writes/activity';

export const PATCH: RequestHandler = async ({ locals, params, request }) => {
	if (!locals.user) throw error(401, 'Unauthorized');

	const body = (await request.json().catch(() => null)) as {
		name?: unknown;
		latitude?: unknown;
		longitude?: unknown;
		radiusMeters?: unknown;
		polygon?: unknown;
		activity?: unknown;
	} | null;

	const activity = parseActivity(body?.activity, LOCATION_ACTIVITY_TYPES);

	try {
		const zone = await updateCustomLocationZone(locals.user.id, params.id, body ?? {}, activity);
		return json({ zone });
	} catch (cause) {
		mapWriteError(cause);
	}
};

export const DELETE: RequestHandler = async ({ locals, params, request }) => {
	if (!locals.user) throw error(401, 'Unauthorized');

	const body = (await request.json().catch(() => null)) as { activity?: unknown } | null;
	const activity = parseActivity(body?.activity, LOCATION_ACTIVITY_TYPES);

	try {
		await deleteCustomLocationZone(locals.user.id, params.id, activity);
		return json({ ok: true });
	} catch (cause) {
		mapWriteError(cause);
	}
};
