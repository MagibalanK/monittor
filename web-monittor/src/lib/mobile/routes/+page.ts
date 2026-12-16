import { redirect } from '@sveltejs/kit';
import { ApiError, fetchMobileBootstrapApi } from '$lib/api/client';
import {
	MOBILE_BOOTSTRAP_CACHE_KEY,
	clearMobileSessionToken,
	getMobileSessionToken
} from '$lib/mobile/platform';
import type { AuthUser, DashboardPayload } from '$lib/types';
import { getTodayIso, getWeekStartMonday, isValidIsoDate } from '$lib/utils/dates';

export const ssr = false;
export const prerender = false;

export const load = async ({ url }: { url: URL }) => {
	const token = getMobileSessionToken();
	if (!token) {
		throw redirect(302, '/login');
	}

	const weekParam = url.searchParams.get('week');
	const todayParam = url.searchParams.get('today');
	const initialTodayIso =
		todayParam && isValidIsoDate(todayParam) ? todayParam : getTodayIso();
	const initialWeekMondayIso = getWeekStartMonday(
		weekParam && isValidIsoDate(weekParam) ? weekParam : initialTodayIso
	);

	try {
		const bootstrap = await fetchMobileBootstrapApi({ week: weekParam, today: todayParam });
		try {
			window.localStorage.setItem(MOBILE_BOOTSTRAP_CACHE_KEY, JSON.stringify(bootstrap));
		} catch {
			// ignore storage quota errors
		}
		return {
			user: bootstrap.user,
			isAdmin: bootstrap.isAdmin,
			initialTodayIso: bootstrap.initialTodayIso,
			initialWeekMondayIso: bootstrap.initialWeekMondayIso,
			dashboard: Promise.resolve(bootstrap.dashboard)
		};
	} catch (err) {
		if (err instanceof ApiError && err.status === 401) {
			clearMobileSessionToken();
			throw redirect(302, '/login');
		}
		try {
			const cachedRaw = window.localStorage.getItem(MOBILE_BOOTSTRAP_CACHE_KEY);
			if (cachedRaw) {
				const cached = JSON.parse(cachedRaw) as {
					user?: AuthUser;
					isAdmin?: boolean;
					dashboard?: DashboardPayload;
				};
				if (cached?.user?.id && cached?.dashboard) {
					return {
						user: cached.user,
						isAdmin: Boolean(cached.isAdmin),
						initialTodayIso,
						initialWeekMondayIso,
						dashboard: Promise.resolve(cached.dashboard)
					};
				}
			}
		} catch {
			// ignore malformed cache
		}
		throw err;
	}
};
