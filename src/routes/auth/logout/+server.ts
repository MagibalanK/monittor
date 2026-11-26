import { redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { clearSessionCookie, invalidateSessionToken } from '$lib/server/auth';
import { isDatabaseConfigured } from '$lib/server/db';

export const POST: RequestHandler = async ({ locals, cookies }) => {
	if (isDatabaseConfigured() && locals.sessionToken) {
		try {
			await invalidateSessionToken(locals.sessionToken);
		} catch (err) {
			console.error('Failed to delete session during logout:', err);
		}
	}
	clearSessionCookie(cookies);
	throw redirect(303, '/login');
};
