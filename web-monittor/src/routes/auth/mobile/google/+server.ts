import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import {
	consumeMobileGoogleNonce,
	createMobileGoogleNonce,
	createSession,
	generateRandomToken,
	getGoogleOAuthConfig,
	toAuthUser,
	upsertOAuthUser
} from '$lib/server/auth';
import { isDatabaseConfigured } from '$lib/server/db';
import { GoogleIdTokenError, verifyGoogleIdToken } from '$lib/server/googleIdToken';

export const GET: RequestHandler = async ({ url }) => {
	if (!isDatabaseConfigured()) {
		return json({ error: 'db_not_configured' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
	}
	const config = getGoogleOAuthConfig(url.origin);
	if (!config.configured) {
		return json(
			{ error: 'google_not_configured' },
			{ status: 503, headers: { 'Cache-Control': 'no-store' } }
		);
	}

	const nonce = generateRandomToken(24);
	const nonceToken = createMobileGoogleNonce(nonce);
	return json(
		{ clientId: config.clientId, nonce, nonceToken },
		{ headers: { 'Cache-Control': 'no-store' } }
	);
};

export const POST: RequestHandler = async ({ request, url }) => {
	if (!isDatabaseConfigured()) {
		return json({ error: 'db_not_configured' }, { status: 503 });
	}
	const config = getGoogleOAuthConfig(url.origin);
	if (!config.configured) {
		return json({ error: 'google_not_configured' }, { status: 503 });
	}

	const body = (await request.json().catch(() => null)) as {
		idToken?: unknown;
		nonceToken?: unknown;
	} | null;

	const idToken = typeof body?.idToken === 'string' ? body.idToken.trim() : '';
	const nonceToken = typeof body?.nonceToken === 'string' ? body.nonceToken.trim() : '';
	const expectedNonce = consumeMobileGoogleNonce(nonceToken);
	if (!expectedNonce || !idToken) {
		return json({ error: 'invalid_oauth_state' }, { status: 400 });
	}

	let profile;
	try {
		profile = await verifyGoogleIdToken(idToken, {
			expectedClientId: config.clientId,
			expectedNonce
		});
	} catch (err) {
		if (err instanceof GoogleIdTokenError) {
			console.error('Native Google ID token verification failed:', err.code, err.message);
			if (err.code === 'unverified_email') {
				return json({ error: 'google_unverified_email' }, { status: 403 });
			}
			const status = err.code === 'jwks_unavailable' ? 502 : 401;
			return json({ error: 'google_token_failed' }, { status });
		}
		throw err;
	}

	const user = await upsertOAuthUser({
		provider: 'google',
		providerId: profile.sub,
		email: profile.email,
		name: profile.name,
		avatarUrl: profile.picture
	});
	const sessionToken = await createSession(user.id);

	return json({ token: sessionToken, user: toAuthUser(user) });
};
