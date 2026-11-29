import { error, json } from '@sveltejs/kit';
import { eq, sql } from 'drizzle-orm';
import type { RequestHandler } from './$types';
import { parseClientSurfacePayload } from '$lib/pwa/clientSurface';
import { sha256Hex } from '$lib/server/auth';
import { getDb } from '$lib/server/db';
import { sessions, users } from '$lib/server/db/schema';

export const POST: RequestHandler = async ({ locals, request }) => {
	if (!locals.user) throw error(401, 'Unauthorized');

	const parsed = parseClientSurfacePayload(await request.json().catch(() => null));
	if (!parsed.ok) throw error(400, parsed.message);

	const { surface, installed } = parsed.payload;
	const now = new Date();
	const db = getDb();

	await db
		.update(users)
		.set({
			lastClientSurface: surface,
			lastSeenAt: now,
			...(installed ? { pwaInstalledAt: sql`COALESCE(${users.pwaInstalledAt}, NOW())` } : {})
		})
		.where(eq(users.id, locals.user.id));

	if (locals.sessionToken) {
		await db
			.update(sessions)
			.set({
				clientSurface: surface,
				lastSeenAt: now
			})
			.where(eq(sessions.id, sha256Hex(locals.sessionToken)));
	}

	return json({ ok: true });
};
