import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { mapWriteError } from '$lib/server/httpErrors';
import { CourseWrites } from '$lib/server/writes/course';

export const PATCH: RequestHandler = async ({ locals, params, request }) => {
	if (!locals.user) throw error(401, 'Unauthorized');

	const body = (await request.json().catch(() => ({}))) as {
		hidden?: unknown;
		name?: unknown;
		color?: unknown;
		iconSvg?: unknown;
		threshold?: unknown;
		odIsPresent?: unknown;
		resetCustomizations?: unknown;
	};

	try {
		const { course } = await CourseWrites.updateUserPreferences(
			params.id,
			locals.user.id,
			body
		);
		return json({ ok: true, course });
	} catch (cause) {
		mapWriteError(cause);
	}
};
