import { getMobileSessionToken, readCachedMobileUser } from '$lib/mobile/platform';

export const ssr = false;
export const prerender = false;

export const load = () => {
	const token = getMobileSessionToken();
	if (!token) {
		return { user: null };
	}
	return { user: readCachedMobileUser() };
};
