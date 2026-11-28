import { error, redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { getAdminDashboardData, isAdminUser } from '$lib/server/admin';

export const load: PageServerLoad = async ({ locals, url, setHeaders }) => {
	setHeaders({ 'cache-control': 'no-store' });

	if (!locals.user) {
		throw redirect(302, '/login');
	}

	if (!isAdminUser(locals.user)) {
		throw error(403, 'Forbidden');
	}

	const selectedUserId = url.searchParams.get('user');
	const admin = await getAdminDashboardData(selectedUserId);

	return {
		user: locals.user,
		admin
	};
};
