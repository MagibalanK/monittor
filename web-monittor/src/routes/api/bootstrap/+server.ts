import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { buildDashboardBootstrap } from '$lib/server/bootstrap';

export const GET: RequestHandler = async ({ locals, url, setHeaders }) => {
	setHeaders({ 'cache-control': 'no-store' });
	if (!locals.user) throw error(401, 'Unauthorized');

	const bootstrap = buildDashboardBootstrap(locals.user, url);
	return json({
		...bootstrap,
		dashboard: await bootstrap.dashboard
	});
};
