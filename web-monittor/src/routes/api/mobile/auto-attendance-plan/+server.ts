import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { mapWriteError } from '$lib/server/httpErrors';
import { getMobileAutoAttendancePlan } from '$lib/server/locations';

export const GET: RequestHandler = async ({ locals, url, setHeaders }) => {
	setHeaders({ 'cache-control': 'no-store' });
	if (!locals.user) throw error(401, 'Unauthorized');

	const today = url.searchParams.get('today');
	try {
		const plan = await getMobileAutoAttendancePlan(locals.user, today);
		return json(plan);
	} catch (cause) {
		mapWriteError(cause);
	}
};
