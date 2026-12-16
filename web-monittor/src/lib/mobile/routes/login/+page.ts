import { redirect } from '@sveltejs/kit';
import { ApiError, fetchMobileAuthStatusApi } from '$lib/api/client';
import { clearMobileSessionToken, getMobileSessionToken } from '$lib/mobile/platform';

export const ssr = false;
export const prerender = false;

export const load = async ({ url }: { url: URL }) => {
	const token = getMobileSessionToken();
	if (token) {
		try {
			const status = await fetchMobileAuthStatusApi();
			if (status.user) {
				throw redirect(302, '/');
			}
			clearMobileSessionToken();
		} catch (err) {
			if (err instanceof ApiError && err.status === 401) {
				clearMobileSessionToken();
			} else if (err && typeof err === 'object' && 'status' in err && 'location' in err) {
				throw err;
			}
		}
	}

	return {
		dbConfigured: true,
		errorCode: url.searchParams.get('error')
	};
};
