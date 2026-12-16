import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { getSharedSemesterStats } from '$lib/server/semesters/stats';
import { mapWriteError } from '$lib/server/httpErrors';

export const load: PageServerLoad = async ({ locals, url, setHeaders }) => {
	setHeaders({ 'cache-control': 'no-store' });

	if (!locals.user) {
		throw redirect(302, '/login');
	}

	const requestedSemesterId = url.searchParams.get('semester');

	try {
		const payload = await getSharedSemesterStats({
			userId: locals.user.id,
			requestedSemesterId
		});

		return {
			user: locals.user,
			...payload
		};
	} catch (cause) {
		mapWriteError(cause);
	}
};
