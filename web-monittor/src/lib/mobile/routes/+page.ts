import { redirect } from '@sveltejs/kit';
import { ApiError, fetchMobileBootstrapApi } from '$lib/api/client';
import {
	clearMobileSessionToken,
	getMobileSessionToken,
	readCachedMobileBootstrap,
	readCachedMobileUser,
	saveCachedMobileBootstrap,
	type MobileBootstrapPayload
} from '$lib/mobile/platform';
import type { DashboardPayload } from '$lib/types';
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

	const cachedUser = readCachedMobileUser();
	const cachedBootstrap = readCachedMobileBootstrap();
	const matchingBootstrap =
		weekParam === null &&
		todayParam === null &&
		cachedBootstrap &&
		cachedUser &&
		cachedBootstrap.user.id === cachedUser.id &&
		cachedBootstrap.dashboard.todayIso === initialTodayIso
			? cachedBootstrap
			: null;

	if (cachedUser) {
		return {
			user: matchingBootstrap?.user ?? cachedUser,
			isAdmin: matchingBootstrap?.isAdmin ?? false,
			initialTodayIso: matchingBootstrap?.dashboard.todayIso ?? initialTodayIso,
			initialWeekMondayIso: matchingBootstrap?.dashboard.weekMondayIso ?? initialWeekMondayIso,
			dashboard: (matchingBootstrap?.dashboard ?? null) as
				| DashboardPayload
				| Promise<DashboardPayload>
				| null,
			hasCachedDashboard: Boolean(matchingBootstrap),
			bootstrapPromise: fetchMobileBootstrapApi({ week: weekParam, today: todayParam }) as Promise<MobileBootstrapPayload>
		};
	}

	// Legacy fallback when a token exists without any cached user profile yet.
	try {
		const bootstrap = await fetchMobileBootstrapApi({ week: weekParam, today: todayParam });
		saveCachedMobileBootstrap(bootstrap);
		return {
			user: bootstrap.user,
			isAdmin: bootstrap.isAdmin,
			initialTodayIso: bootstrap.initialTodayIso,
			initialWeekMondayIso: bootstrap.initialWeekMondayIso,
			dashboard: bootstrap.dashboard as DashboardPayload | Promise<DashboardPayload> | null,
			hasCachedDashboard: true,
			bootstrapPromise: undefined as Promise<MobileBootstrapPayload> | undefined
		};
	} catch (err) {
		if (err instanceof ApiError && err.status === 401) {
			clearMobileSessionToken();
			throw redirect(302, '/login');
		}
		throw err;
	}
};
