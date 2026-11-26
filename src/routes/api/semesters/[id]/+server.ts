import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { mapWriteError } from '$lib/server/httpErrors';
import { SemesterWrites } from '$lib/server/writes/semester';

export const PATCH: RequestHandler = async ({ locals, params, request }) => {
	if (!locals.user) throw error(401, 'Unauthorized');

	const body = (await request.json()) as {
		name?: string;
		startDate?: string;
		endDate?: string;
		activate?: boolean;
	};

	try {
		const { activeSemesterId } = await SemesterWrites.update(params.id, body, {
			userId: locals.user.id
		});
		return json({ ok: true, activeSemesterId });
	} catch (cause) {
		mapWriteError(cause);
	}
};

export const DELETE: RequestHandler = async ({ locals, params }) => {
	if (!locals.user) throw error(401, 'Unauthorized');

	try {
		const { activeSemesterId } = await SemesterWrites.remove(params.id, {
			userId: locals.user.id
		});
		return json({ ok: true, activeSemesterId });
	} catch (cause) {
		mapWriteError(cause);
	}
};
