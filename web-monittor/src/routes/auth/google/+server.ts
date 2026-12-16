import { redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import {
	generateRandomToken,
	getGoogleOAuthConfig,
	sha256Base64Url,
	signPayload
} from '$lib/server/auth';

export const GET: RequestHandler = async ({ url, cookies }) => {
	const isMobile = url.searchParams.get('mobile') === '1';
	const config = getGoogleOAuthConfig(url.origin);
	if (!config.configured) {
		throw redirect(302, '/login?error=google_not_configured');
	}

	const state = generateRandomToken(24);
	const codeVerifier = generateRandomToken(32);
	const codeChallenge = sha256Base64Url(codeVerifier);

	const signedCookie = signPayload({ state, codeVerifier, mobile: isMobile });
	cookies.set('monittor_oauth_google', signedCookie, {
		path: '/auth/google',
		httpOnly: true,
		sameSite: 'lax',
		secure: url.protocol === 'https:',
		maxAge: 600
	});

	const params = new URLSearchParams({
		client_id: config.clientId,
		redirect_uri: config.redirectUri,
		response_type: 'code',
		scope: 'openid email profile',
		state,
		code_challenge: codeChallenge,
		code_challenge_method: 'S256',
		prompt: 'select_account'
	});

	throw redirect(302, `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`);
};
