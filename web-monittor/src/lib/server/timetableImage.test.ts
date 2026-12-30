import { describe, expect, it } from 'vitest';
import {
	MAX_TIMETABLE_IMAGE_BYTES,
	sniffImageMimeType,
	validateTimetableImageUpload
} from './timetableImage';

const PNG_HEADER = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const JPEG_HEADER = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1]);
const WEBP_HEADER = new Uint8Array([
	0x52, 0x49, 0x46, 0x46, 0x12, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50
]);

describe('timetable image server validation', () => {
	it('sniffs PNG, JPEG, and WebP magic bytes and rejects non-images', () => {
		expect(sniffImageMimeType(PNG_HEADER)).toBe('image/png');
		expect(sniffImageMimeType(JPEG_HEADER)).toBe('image/jpeg');
		expect(sniffImageMimeType(WEBP_HEADER)).toBe('image/webp');
		expect(sniffImageMimeType(new TextEncoder().encode('<svg onload=alert(1)>'))).toBeNull();
		expect(sniffImageMimeType(new Uint8Array([1, 2, 3]))).toBeNull();
	});

	it('validates uploads, computes deterministic version hashes, and enforces size/type rules', () => {
		const valid = validateTimetableImageUpload({
			bytes: WEBP_HEADER,
			declaredMime: 'image/webp',
			width: '1280',
			height: '720'
		});
		expect(valid.ok).toBe(true);
		if (valid.ok) {
			expect(valid.mimeType).toBe('image/webp');
			expect(valid.width).toBe(1280);
			expect(valid.height).toBe(720);
			expect(valid.version).toMatch(/^[a-f0-9]{16}$/);
		}

		const mismatch = validateTimetableImageUpload({
			bytes: PNG_HEADER,
			declaredMime: 'image/webp'
		});
		expect(mismatch.ok).toBe(false);

		const oversized = new Uint8Array(MAX_TIMETABLE_IMAGE_BYTES + 1);
		oversized.set(WEBP_HEADER);
		expect(validateTimetableImageUpload({ bytes: oversized })).toMatchObject({
			ok: false,
			status: 413
		});

		expect(validateTimetableImageUpload({ bytes: new Uint8Array() })).toMatchObject({
			ok: false,
			status: 400
		});
	});
});
