import { redirect } from '@sveltejs/kit';
import { fetchMobileAdminApi } from '$lib/api/client';
import { getMobileSessionToken, readCachedMobileUser } from '$lib/mobile/platform';
import type { AdminDashboardPayload } from '$lib/server/admin';

export const ssr = false;
export const prerender = false;

export const load = ({ url }: { url: URL }) => {
	if (!getMobileSessionToken()) {
		throw redirect(302, '/login');
	}

	const selectedUserId = url.searchParams.get('user');
	return {
		user: readCachedMobileUser(),
		admin: null as AdminDashboardPayload | null,
		selectedUserId,
		adminPromise: fetchMobileAdminApi(selectedUserId)
	};
};
