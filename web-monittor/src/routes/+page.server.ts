import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { buildDashboardBootstrap } from '$lib/server/bootstrap';

export const load: PageServerLoad = async ({ locals, url }) => {
	if (!locals.user) {
		throw redirect(302, '/login');
	}
	return buildDashboardBootstrap(locals.user, url);
};
