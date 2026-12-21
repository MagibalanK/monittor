import type { RequestHandler } from './$types';
import { getGoogleOAuthConfig } from '$lib/server/auth';
import { handleOAuthCallback } from '$lib/server/oauthCallback';

interface GoogleOAuthCookie {
	state: string;
	codeVerifier: string;
	mobile?: boolean;
}

export const GET: RequestHandler = ({ url, cookies }) =>
	handleOAuthCallback<GoogleOAuthCookie>({
		url,
		cookies,
		cookieName: 'monittor_oauth_google',
		cookiePath: '/auth/google',
		async exchange({ url: reqUrl, code, parsedCookie }) {
			const config = getGoogleOAuthConfig(reqUrl.origin);
			if (!config.configured) {
				return { ok: false, errorCode: 'google_not_configured' };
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
				return { ok: false, errorCode: 'google_token_failed' };
			}

			const tokenData = (await tokenRes.json()) as { access_token?: string };
			if (!tokenData.access_token) {
				return { ok: false, errorCode: 'google_token_failed' };
			}

			const userRes = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
				headers: { Authorization: `Bearer ${tokenData.access_token}` }
			});

			if (!userRes.ok) {
				console.error('Google userinfo failed:', await userRes.text());
				return { ok: false, errorCode: 'google_userinfo_failed' };
			}

			const profile = (await userRes.json()) as {
				sub?: string;
				email?: string;
				email_verified?: boolean;
				name?: string;
				picture?: string;
			};

			if (!profile.sub || !profile.email || profile.email_verified === false) {
				return { ok: false, errorCode: 'google_unverified_email' };
			}

			return {
				ok: true,
				profile: {
					provider: 'google',
					providerId: profile.sub,
					email: profile.email,
					name: profile.name ?? null,
					avatarUrl: profile.picture ?? null
				}
			};
		}
	});
