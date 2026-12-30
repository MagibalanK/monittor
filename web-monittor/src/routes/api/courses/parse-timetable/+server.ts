import { error, json } from '@sveltejs/kit';
import { env } from '$env/dynamic/private';
import type { RequestHandler } from './$types';
import { validateTimetableImageUpload } from '$lib/server/timetableImage';
import {
	DEFAULT_GEMINI_MODEL,
	TimetableParseError,
	parseTimetableImageWithGemini
} from '$lib/server/timetableParser';

export const POST: RequestHandler = async ({ locals, request }) => {
	if (!locals.user) throw error(401, 'Unauthorized');

	const apiKey = env.GEMINI_API_KEY?.trim() ?? '';
	if (!apiKey) {
		throw error(503, "Timetable scanning isn't configured yet.");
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
		declaredMime: file.type
	});
	if (!validated.ok) {
		throw error(validated.status, validated.message);
	}

	try {
		const rawText = await parseTimetableImageWithGemini({
			bytes,
			mimeType: validated.mimeType,
			apiKey,
			model: env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL
		});
		return json({ ok: true, rawText });
	} catch (err) {
		if (err instanceof TimetableParseError) {
			throw error(err.status, err.message);
		}
		console.error('Timetable parse failed:', err);
		throw error(502, 'Could not read that timetable photo. Please try again.');
	}
};
