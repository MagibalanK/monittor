import { json, redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { clearSessionCookie, extractBearerToken, invalidateSessionToken } from '$lib/server/auth';
import { isDatabaseConfigured } from '$lib/server/db';

export const POST: RequestHandler = async ({ locals, cookies, request }) => {
	const bearerToken = extractBearerToken(request);
	const tokenToRevoke = bearerToken ?? locals.sessionToken;
	if (isDatabaseConfigured() && tokenToRevoke) {
		try {
			await invalidateSessionToken(tokenToRevoke);
		} catch (err) {
			console.error('Failed to delete session during logout:', err);
		}
	}
	if (!bearerToken) {
		clearSessionCookie(cookies);
	}
	if (bearerToken || request.headers.get('accept')?.includes('application/json')) {
		return json({ ok: true });
	}
	throw redirect(303, '/login');
};
