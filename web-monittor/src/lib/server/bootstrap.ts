import { error } from '@sveltejs/kit';
import { isAdminUser } from '$lib/server/admin';
import { getDashboardData } from '$lib/server/attendance';
import type { AuthUser, DashboardPayload } from '$lib/types';
import { getTodayIso, getWeekStartMonday, isValidIsoDate } from '$lib/utils/dates';

export interface DashboardBootstrap {
	user: AuthUser;
	isAdmin: boolean;
	initialTodayIso: string;
	initialWeekMondayIso: string;
	dashboard: Promise<DashboardPayload>;
}

/** Shared query validation and initial Dashboard bootstrap builder for SSR and mobile JSON routes. */
export function buildDashboardBootstrap(user: AuthUser, url: URL): DashboardBootstrap {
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
		user,
		isAdmin: isAdminUser(user),
		initialTodayIso,
		initialWeekMondayIso: getWeekStartMonday(initialWeekAnchorIso),
		dashboard: getDashboardData(user, weekParam, todayParam)
	};
}
