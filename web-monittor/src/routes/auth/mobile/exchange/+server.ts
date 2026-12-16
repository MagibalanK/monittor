import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { consumeMobileAuthTicket, validateSessionToken } from '$lib/server/auth';
import { isDatabaseConfigured } from '$lib/server/db';

export const POST: RequestHandler = async ({ request }) => {
	if (!isDatabaseConfigured()) {
		throw error(503, 'Database not configured.');
	}

	const body = (await request.json().catch(() => null)) as { ticket?: string } | null;
	const sessionToken = consumeMobileAuthTicket(body?.ticket);
	if (!sessionToken) {
		throw error(400, 'Invalid or expired mobile sign-in ticket.');
	}

	const user = await validateSessionToken(sessionToken);
	if (!user) {
		throw error(401, 'Session expired.');
	}

	return json({ token: sessionToken, user });
};
