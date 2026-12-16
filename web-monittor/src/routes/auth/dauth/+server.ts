import { redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import {
	generateRandomToken,
	getDAuthOAuthConfig,
	signPayload
} from '$lib/server/auth';

export const GET: RequestHandler = async ({ url, cookies }) => {
	const isMobile = url.searchParams.get('mobile') === '1';
	const config = getDAuthOAuthConfig(url.origin);
	if (!config.configured) {
		throw redirect(302, '/login?error=dauth_not_configured');
	}

	const state = generateRandomToken(24);
	const nonce = generateRandomToken(16);

	const signedCookie = signPayload({ state, nonce, mobile: isMobile });
	cookies.set('monittor_oauth_dauth', signedCookie, {
		path: '/auth/dauth',
		httpOnly: true,
		sameSite: 'lax',
		secure: url.protocol === 'https:',
		maxAge: 600
	});

	const params = new URLSearchParams({
		client_id: config.clientId,
		redirect_uri: config.redirectUri,
		response_type: 'code',
		grant_type: 'authorization_code',
		scope: 'email openid profile user',
		state,
		nonce
	});

	throw redirect(302, `${config.authorizeUrl}?${params.toString()}`);
};
