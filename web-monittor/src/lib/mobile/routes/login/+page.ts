import { getMobileSessionToken } from '$lib/mobile/platform';

export const ssr = false;
export const prerender = false;

export const load = ({ url }: { url: URL }) => {
	return {
		dbConfigured: true,
		errorCode: url.searchParams.get('error'),
		shouldCheckMobileSession: Boolean(getMobileSessionToken())
	};
};
