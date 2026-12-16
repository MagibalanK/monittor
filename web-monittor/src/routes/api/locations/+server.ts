import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { mapWriteError } from '$lib/server/httpErrors';
import { getUserLocationsState } from '$lib/server/locations';

export const GET: RequestHandler = async ({ locals, setHeaders }) => {
	setHeaders({ 'cache-control': 'no-store' });
	if (!locals.user) throw error(401, 'Unauthorized');

	try {
		const state = await getUserLocationsState(locals.user);
		return json(state);
	} catch (cause) {
		mapWriteError(cause);
	}
};
