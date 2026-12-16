import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getAdminDashboardData, isAdminUser } from '$lib/server/admin';

export const GET: RequestHandler = async ({ locals, url, setHeaders }) => {
	setHeaders({ 'cache-control': 'no-store' });
	if (!locals.user) throw error(401, 'Unauthorized');
	if (!isAdminUser(locals.user)) throw error(403, 'Forbidden');

	const selectedUserId = url.searchParams.get('user');
	const admin = await getAdminDashboardData(selectedUserId);

	return json({
		user: locals.user,
		admin
	});
};
