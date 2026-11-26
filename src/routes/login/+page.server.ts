import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { getDAuthOAuthConfig, getGoogleOAuthConfig } from '$lib/server/auth';

export const load: PageServerLoad = async ({ locals, url }) => {
	if (locals.user) {
		throw redirect(302, '/');
	}

	const google = getGoogleOAuthConfig(url.origin);
	const dauth = getDAuthOAuthConfig(url.origin);

	return {
		dbConfigured: locals.dbConfigured,
		googleConfigured: google.configured,
		dauthConfigured: dauth.configured,
		googleRedirectUri: google.redirectUri,
		dauthRedirectUri: dauth.redirectUri,
		errorCode: url.searchParams.get('error')
	};
};
