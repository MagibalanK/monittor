import { createHash } from 'node:crypto';

export const MAX_TIMETABLE_IMAGE_BYTES = 1024 * 1024; // 1 MiB server cap
export const MAX_TIMETABLE_IMAGE_DIMENSION = 4096;

export type AllowedTimetableImageMime = 'image/webp' | 'image/jpeg' | 'image/png';

const ALLOWED_MIMES = new Set<AllowedTimetableImageMime>([
	'image/webp',
	'image/jpeg',
	'image/png'
]);

/** Sniffs image MIME type from magic bytes so non-image payloads cannot spoof Content-Type. */
export function sniffImageMimeType(bytes: Uint8Array): AllowedTimetableImageMime | null {
	if (bytes.byteLength < 12) return null;

	// PNG: 89 50 4E 47 0D 0A 1A 0A
	if (
		bytes[0] === 0x89 &&
		bytes[1] === 0x50 &&
		bytes[2] === 0x4e &&
		bytes[3] === 0x47 &&
		bytes[4] === 0x0d &&
		bytes[5] === 0x0a &&
		bytes[6] === 0x1a &&
		bytes[7] === 0x0a
	) {
		return 'image/png';
	}

	// JPEG: FF D8 FF
	if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
		return 'image/jpeg';
	}

	// WebP: "RIFF" .... "WEBP"
	if (
		bytes[0] === 0x52 &&
		bytes[1] === 0x49 &&
		bytes[2] === 0x46 &&
		bytes[3] === 0x46 &&
		bytes[8] === 0x57 &&
		bytes[9] === 0x45 &&
		bytes[10] === 0x42 &&
		bytes[11] === 0x50
	) {
		return 'image/webp';
	}

	return null;
}

export function validateTimetableImageUpload(params: {
	bytes: Uint8Array;
	declaredMime?: string | null;
	width?: unknown;
	height?: unknown;
}):
	| {
			ok: true;
			mimeType: AllowedTimetableImageMime;
			width: number;
			height: number;
			version: string;
	  }
	| { ok: false; message: string; status: number } {
	const { bytes, declaredMime, width, height } = params;
	if (bytes.byteLength === 0) {
		return { ok: false, status: 400, message: 'Image file is empty.' };
	}
	if (bytes.byteLength > MAX_TIMETABLE_IMAGE_BYTES) {
		return {
			ok: false,
			status: 413,
			message: 'Compressed timetable image exceeds the 1 MB limit.'
		};
	}

	const sniffed = sniffImageMimeType(bytes);
	if (!sniffed) {
		return {
			ok: false,
			status: 400,
			message: 'Only valid WebP, JPEG, or PNG images are supported.'
		};
	}

	if (declaredMime && ALLOWED_MIMES.has(declaredMime as AllowedTimetableImageMime)) {
		if (declaredMime !== sniffed) {
			return {
				ok: false,
				status: 400,
				message: 'Image content does not match its declared file type.'
			};
		}
	}

	const parsedWidth = parseDimension(width);
	const parsedHeight = parseDimension(height);
	const version = createHash('sha256').update(bytes).digest('hex').slice(0, 16);

	return {
		ok: true,
		mimeType: sniffed,
		width: parsedWidth,
		height: parsedHeight,
		version
	};
}

function parseDimension(raw: unknown): number {
	const num = typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : Number(raw ?? 0);
	if (!Number.isFinite(num) || num <= 0) return 0;
	return Math.min(MAX_TIMETABLE_IMAGE_DIMENSION, Math.round(num));
}
