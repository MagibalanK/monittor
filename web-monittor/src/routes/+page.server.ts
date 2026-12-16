import { error, redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { isAdminUser } from '$lib/server/admin';
import { getDashboardData } from '$lib/server/attendance';
import { getTodayIso, getWeekStartMonday, isValidIsoDate } from '$lib/utils/dates';

export const load: PageServerLoad = async ({ locals, url }) => {
	if (!locals.user) {
		throw redirect(302, '/login');
	}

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

	return {
		user: locals.user,
		isAdmin: isAdminUser(locals.user),
		initialTodayIso,
		initialWeekMondayIso: getWeekStartMonday(initialWeekAnchorIso),
		dashboard: getDashboardData(locals.user, weekParam, todayParam)
	};
};
