import { redirect } from '@sveltejs/kit';
import { ApiError, fetchMobileStatsApi } from '$lib/api/client';
import { clearMobileSessionToken, getMobileSessionToken } from '$lib/mobile/platform';

export const ssr = false;
export const prerender = false;

export const load = async ({ url }: { url: URL }) => {
	if (!getMobileSessionToken()) {
		throw redirect(302, '/login');
	}

	const requestedSemesterId = url.searchParams.get('semester');
	try {
		return await fetchMobileStatsApi(requestedSemesterId);
	} catch (err) {
		if (err instanceof ApiError && err.status === 401) {
			clearMobileSessionToken();
			throw redirect(302, '/login');
		}
		throw err;
	}
};
