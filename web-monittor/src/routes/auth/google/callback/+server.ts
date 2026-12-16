import { redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import {
	buildMobileCallbackResponse,
	createMobileAuthTicket,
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
	mobile?: boolean;
}

function failGoogleAuth(isMobile: boolean, errorCode: string): never | Response {
	if (isMobile) {
		return buildMobileCallbackResponse({ error: errorCode });
	}
	throw redirect(302, `/login?error=${encodeURIComponent(errorCode)}`);
}

export const GET: RequestHandler = async ({ url, cookies }) => {
	const rawStateCookie = cookies.get('monittor_oauth_google');
	cookies.delete('monittor_oauth_google', { path: '/auth/google' });
	const parsedCookie = verifySignedPayload<GoogleOAuthCookie>(rawStateCookie);
	const isMobile = Boolean(parsedCookie?.mobile);

	if (!isDatabaseConfigured()) {
		return failGoogleAuth(isMobile, 'db_not_configured');
	}

	const errorParam = url.searchParams.get('error');
	if (errorParam) {
		return failGoogleAuth(isMobile, errorParam);
	}

	const code = url.searchParams.get('code');
	const state = url.searchParams.get('state');

	if (!code || !state || !parsedCookie || parsedCookie.state !== state) {
		return failGoogleAuth(isMobile, 'invalid_oauth_state');
	}

	const config = getGoogleOAuthConfig(url.origin);
	if (!config.configured) {
		return failGoogleAuth(isMobile, 'google_not_configured');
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
		return failGoogleAuth(isMobile, 'google_token_failed');
	}

	const tokenData = (await tokenRes.json()) as { access_token?: string };
	if (!tokenData.access_token) {
		return failGoogleAuth(isMobile, 'google_token_failed');
	}

	const userRes = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
		headers: { Authorization: `Bearer ${tokenData.access_token}` }
	});

	if (!userRes.ok) {
		console.error('Google userinfo failed:', await userRes.text());
		return failGoogleAuth(isMobile, 'google_userinfo_failed');
	}

	const profile = (await userRes.json()) as {
		sub?: string;
		email?: string;
		email_verified?: boolean;
		name?: string;
		picture?: string;
	};

	if (!profile.sub || !profile.email || profile.email_verified === false) {
		return failGoogleAuth(isMobile, 'google_unverified_email');
	}

	const user = await upsertOAuthUser({
		provider: 'google',
		providerId: profile.sub,
		email: profile.email,
		name: profile.name ?? null,
		avatarUrl: profile.picture ?? null
	});

	const sessionToken = await createSession(user.id);
	if (isMobile) {
		return buildMobileCallbackResponse({ ticket: createMobileAuthTicket(sessionToken) });
	}
	setSessionCookie(cookies, sessionToken, url.protocol === 'https:');

	throw redirect(302, '/');
};
