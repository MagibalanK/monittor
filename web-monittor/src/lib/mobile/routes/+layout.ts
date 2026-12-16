import { ApiError, fetchMobileAuthStatusApi } from '$lib/api/client';
import { clearMobileSessionToken, getMobileSessionToken } from '$lib/mobile/platform';

export const ssr = false;
export const prerender = false;

export const load = async () => {
	const token = getMobileSessionToken();
	if (!token) {
		return { user: null };
	}
	try {
		const status = await fetchMobileAuthStatusApi();
		if (!status.user) {
			clearMobileSessionToken();
		}
		return { user: status.user };
	} catch (err) {
		if (err instanceof ApiError && err.status === 401) {
			clearMobileSessionToken();
		}
		return { user: null };
	}
};
