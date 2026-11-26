import type { Handle } from '@sveltejs/kit';
import { isDatabaseConfigured } from '$lib/server/db';
import {
	clearSessionCookie,
	resolveSession,
	SESSION_COOKIE_NAME
} from '$lib/server/auth';

export const handle: Handle = async ({ event, resolve }) => {
	const dbReady = isDatabaseConfigured();
	event.locals.dbConfigured = dbReady;
	event.locals.user = null;
	event.locals.sessionToken = null;

	const token = event.cookies.get(SESSION_COOKIE_NAME);
	if (dbReady && token) {
		try {
			const user = await resolveSession(event.cookies, token, {
				useCache: event.url.pathname.startsWith('/api/'),
				isSecure: event.url.protocol === 'https:'
			});
			if (user) {
				event.locals.user = user;
				event.locals.sessionToken = token;
			} else {
				clearSessionCookie(event.cookies);
			}
		} catch (err) {
			console.error('Session validation failed:', err);
		}
	}

	return resolve(event);
};
