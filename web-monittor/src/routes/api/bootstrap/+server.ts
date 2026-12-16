import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { isAdminUser } from '$lib/server/admin';
import { getDashboardData } from '$lib/server/attendance';
import { getTodayIso, getWeekStartMonday, isValidIsoDate } from '$lib/utils/dates';

export const GET: RequestHandler = async ({ locals, url, setHeaders }) => {
	setHeaders({ 'cache-control': 'no-store' });
	if (!locals.user) throw error(401, 'Unauthorized');

	const weekParam = url.searchParams.get('week');
	const todayParam = url.searchParams.get('today');
	if (weekParam !== null && !isValidIsoDate(weekParam)) {
		throw error(400, 'Invalid week date. Expected a calendar-valid YYYY-MM-DD.');
	}
	if (todayParam !== null && !isValidIsoDate(todayParam)) {
		throw error(400, 'Invalid today date. Expected a calendar-valid YYYY-MM-DD.');
	}

	const initialTodayIso = todayParam ?? getTodayIso();
	const initialWeekAnchorIso = weekParam ?? initialTodayIso;
	const dashboard = await getDashboardData(locals.user, weekParam, todayParam);

	return json({
		user: locals.user,
		isAdmin: isAdminUser(locals.user),
		initialTodayIso,
		initialWeekMondayIso: getWeekStartMonday(initialWeekAnchorIso),
		dashboard
	});
};
