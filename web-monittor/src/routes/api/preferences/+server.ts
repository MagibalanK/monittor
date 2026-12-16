import { json, error } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import type { RequestHandler } from './$types';
import { fromUserRow, parsePatch } from '$lib/preferences';
import { updateCachedSessionUser } from '$lib/server/auth';
import { getDb } from '$lib/server/db';
import { users } from '$lib/server/db/schema';

export const PATCH: RequestHandler = async ({ locals, request, cookies, url }) => {
	if (!locals.user) throw error(401, 'Unauthorized');

	const parsed = parsePatch(await request.json().catch(() => null));
	if (!parsed.ok) throw error(400, parsed.message);

	const updates: Record<string, unknown> = { ...parsed.patch };
	if (typeof parsed.patch.defaultThreshold === 'number') {
		updates.defaultThreshold = parsed.patch.defaultThreshold.toFixed(2);
	}

	if (Object.keys(updates).length === 0) {
		return json({ ok: true });
	}

	const db = getDb();
	await db
		.update(users)
		.set(updates as Partial<typeof users.$inferInsert>)
		.where(eq(users.id, locals.user.id));

	updateCachedSessionUser(
		locals.sessionToken,
		cookies,
		url?.protocol === 'https:',
		{ ...locals.user, ...fromUserRow({ ...locals.user, ...parsed.patch }) }
	);

	return json({ ok: true });
};
