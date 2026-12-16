import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { mapWriteError } from '$lib/server/httpErrors';
import { createCustomLocationZone } from '$lib/server/locations';
import { LOCATION_ACTIVITY_TYPES, parseActivity } from '$lib/server/writes/activity';

export const POST: RequestHandler = async ({ locals, request }) => {
	if (!locals.user) throw error(401, 'Unauthorized');

	const body = (await request.json().catch(() => null)) as {
		id?: unknown;
		name?: unknown;
		latitude?: unknown;
		longitude?: unknown;
		radiusMeters?: unknown;
		polygon?: unknown;
		activity?: unknown;
	} | null;

	const activity = parseActivity(body?.activity, LOCATION_ACTIVITY_TYPES);

	try {
		const zone = await createCustomLocationZone(locals.user.id, body ?? {}, activity);
		return json({ zone }, { status: 201 });
	} catch (cause) {
		mapWriteError(cause);
	}
};
