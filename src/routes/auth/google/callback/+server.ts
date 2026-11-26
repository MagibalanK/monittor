import { redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import {
	createSession,
	getGoogleOAuthConfig,
	setSessionCookie,
	upsertOAuthUser,
	verifySignedPayload
} from '$lib/server/auth';
import { isDatabaseConfigured } from '$lib/server/db';

interface GoogleOAuthCookie {
	state: string;
	codeVerifier: string;
}

export const GET: RequestHandler = async ({ url, cookies }) => {
	if (!isDatabaseConfigured()) {
		throw redirect(302, '/login?error=db_not_configured');
	}

	const errorParam = url.searchParams.get('error');
	if (errorParam) {
		throw redirect(302, `/login?error=${encodeURIComponent(errorParam)}`);
	}

	const code = url.searchParams.get('code');
	const state = url.searchParams.get('state');
	const rawStateCookie = cookies.get('monittor_oauth_google');
	cookies.delete('monittor_oauth_google', { path: '/auth/google' });

	const parsedCookie = verifySignedPayload<GoogleOAuthCookie>(rawStateCookie);
	if (!code || !state || !parsedCookie || parsedCookie.state !== state) {
		throw redirect(302, '/login?error=invalid_oauth_state');
	}

	const config = getGoogleOAuthConfig(url.origin);
	if (!config.configured) {
		throw redirect(302, '/login?error=google_not_configured');
	}

	const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
		method: 'POST',
		headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
		body: new URLSearchParams({
			client_id: config.clientId,
			client_secret: config.clientSecret,
			code,
			code_verifier: parsedCookie.codeVerifier,
			grant_type: 'authorization_code',
			redirect_uri: config.redirectUri
		})
	});

	if (!tokenRes.ok) {
		console.error('Google token exchange failed:', await tokenRes.text());
		throw redirect(302, '/login?error=google_token_failed');
	}

	const tokenData = (await tokenRes.json()) as { access_token?: string };
	if (!tokenData.access_token) {
		throw redirect(302, '/login?error=google_token_failed');
	}

	const userRes = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
		headers: { Authorization: `Bearer ${tokenData.access_token}` }
	});

	if (!userRes.ok) {
		console.error('Google userinfo failed:', await userRes.text());
		throw redirect(302, '/login?error=google_userinfo_failed');
	}

	const profile = (await userRes.json()) as {
		sub?: string;
		email?: string;
		email_verified?: boolean;
		name?: string;
		picture?: string;
	};

	if (!profile.sub || !profile.email || profile.email_verified === false) {
		throw redirect(302, '/login?error=google_unverified_email');
	}

	const user = await upsertOAuthUser({
		provider: 'google',
		providerId: profile.sub,
		email: profile.email,
		name: profile.name ?? null,
		avatarUrl: profile.picture ?? null
	});

	const sessionToken = await createSession(user.id);
	setSessionCookie(cookies, sessionToken, url.protocol === 'https:');

	throw redirect(302, '/');
};
