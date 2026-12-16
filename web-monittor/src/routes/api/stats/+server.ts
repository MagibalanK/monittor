import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { mapWriteError } from '$lib/server/httpErrors';
import { getSharedSemesterStats } from '$lib/server/semesters/stats';

export const GET: RequestHandler = async ({ locals, url, setHeaders }) => {
	setHeaders({ 'cache-control': 'no-store' });
	if (!locals.user) throw error(401, 'Unauthorized');

	const requestedSemesterId = url.searchParams.get('semester');
	try {
		const payload = await getSharedSemesterStats({
			userId: locals.user.id,
			requestedSemesterId
		});
		return json({
			user: locals.user,
			...payload
		});
	} catch (cause) {
		mapWriteError(cause);
	}
};
