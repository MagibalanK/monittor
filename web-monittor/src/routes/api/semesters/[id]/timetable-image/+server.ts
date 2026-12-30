import { error, json } from '@sveltejs/kit';
import { eq, sql } from 'drizzle-orm';
import type { RequestHandler } from './$types';
import { getDb } from '$lib/server/db';
import { semesterTimetableImages, semesters } from '$lib/server/db/schema';
import { mapWriteError } from '$lib/server/httpErrors';
import { validateTimetableImageUpload } from '$lib/server/timetableImage';
import { requireAccessibleSemester, requireOwnedSemester } from '$lib/server/writes/ownership';
import { isValidUuid } from '$lib/utils/ids';

export const GET: RequestHandler = async ({ locals, params, request, url }) => {
	if (!locals.user) throw error(401, 'Unauthorized');
	if (!isValidUuid(params.id)) throw error(404, 'Timetable image not found');

	const db = getDb();
	try {
		await requireAccessibleSemester(locals.user.id, params.id, db);
	} catch (cause) {
		mapWriteError(cause);
	}

	const [row] = await db
		.select({
			mimeType: semesterTimetableImages.mimeType,
			version: semesterTimetableImages.version,
			data: semesterTimetableImages.data
		})
		.from(semesterTimetableImages)
		.where(eq(semesterTimetableImages.semesterId, params.id))
		.limit(1);

	if (!row) throw error(404, 'Timetable image not found');

	const etag = `"${row.version}"`;
	const cacheControl =
		url.searchParams.get('v') === row.version
			? 'private, max-age=31536000, immutable'
			: 'private, max-age=0, must-revalidate';

	if (request.headers.get('if-none-match') === etag) {
		return new Response(null, {
			status: 304,
			headers: {
				ETag: etag,
				'Cache-Control': cacheControl
			}
		});
	}

	const body = new Uint8Array(row.data);
	return new Response(body, {
		status: 200,
		headers: {
			'Content-Type': row.mimeType,
			'Content-Length': String(body.byteLength),
			ETag: etag,
			'Cache-Control': cacheControl,
			'X-Content-Type-Options': 'nosniff'
		}
	});
};

export const PUT: RequestHandler = async ({ locals, params, request }) => {
	if (!locals.user) throw error(401, 'Unauthorized');
	if (!isValidUuid(params.id)) throw error(404, 'Semester not found');

	const db = getDb();
	try {
		await requireOwnedSemester(locals.user.id, params.id, db);
	} catch (cause) {
		mapWriteError(cause);
	}

	let formData: FormData;
	try {
		formData = await request.formData();
	} catch {
		throw error(400, 'Expected multipart/form-data upload.');
	}

	const file = formData.get('image');
	if (!(file instanceof File)) {
		throw error(400, 'Missing image file.');
	}

	const bytes = new Uint8Array(await file.arrayBuffer());
	const validated = validateTimetableImageUpload({
		bytes,
		declaredMime: file.type,
		width: formData.get('width'),
		height: formData.get('height')
	});
	if (!validated.ok) {
		throw error(validated.status, validated.message);
	}

	const now = new Date();
	const buffer = Buffer.from(bytes);

	await db.transaction(async (tx) => {
		await tx
			.insert(semesterTimetableImages)
			.values({
				semesterId: params.id,
				mimeType: validated.mimeType,
				width: validated.width,
				height: validated.height,
				sizeBytes: buffer.byteLength,
				version: validated.version,
				data: buffer,
				updatedBy: locals.user!.id,
				updatedAt: now
			})
			.onConflictDoUpdate({
				target: semesterTimetableImages.semesterId,
				set: {
					mimeType: validated.mimeType,
					width: validated.width,
					height: validated.height,
					sizeBytes: buffer.byteLength,
					version: validated.version,
					data: buffer,
					updatedBy: locals.user!.id,
					updatedAt: now
				}
			});
		await tx
			.update(semesters)
			.set({ syncVersion: sql`${semesters.syncVersion} + 1` })
			.where(eq(semesters.id, params.id));
	});

	return json({
		ok: true,
		version: validated.version,
		mimeType: validated.mimeType,
		sizeBytes: buffer.byteLength
	});
};

export const DELETE: RequestHandler = async ({ locals, params }) => {
	if (!locals.user) throw error(401, 'Unauthorized');
	if (!isValidUuid(params.id)) throw error(404, 'Semester not found');

	const db = getDb();
	try {
		await requireOwnedSemester(locals.user.id, params.id, db);
	} catch (cause) {
		mapWriteError(cause);
	}

	await db.transaction(async (tx) => {
		const deleted = await tx
			.delete(semesterTimetableImages)
			.where(eq(semesterTimetableImages.semesterId, params.id))
			.returning({ semesterId: semesterTimetableImages.semesterId });
		if (deleted.length > 0) {
			await tx
				.update(semesters)
				.set({ syncVersion: sql`${semesters.syncVersion} + 1` })
				.where(eq(semesters.id, params.id));
		}
	});

	return json({ ok: true });
};
