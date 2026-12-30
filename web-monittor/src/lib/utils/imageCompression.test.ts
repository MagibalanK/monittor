import { describe, expect, it } from 'vitest';
import {
	DEFAULT_MAX_LONG_EDGE,
	TARGET_TIMETABLE_BYTES,
	fitDimensionsWithinMaxEdge,
	shouldKeepOriginalImage
} from './imageCompression';

describe('timetable image compression helpers', () => {
	it('preserves aspect ratio and never upscales smaller images', () => {
		expect(fitDimensionsWithinMaxEdge(1200, 800, DEFAULT_MAX_LONG_EDGE)).toEqual({
			width: 1200,
			height: 800
		});
		expect(fitDimensionsWithinMaxEdge(3600, 1800, DEFAULT_MAX_LONG_EDGE)).toEqual({
			width: 1800,
			height: 900
		});
		expect(fitDimensionsWithinMaxEdge(1800, 3600, DEFAULT_MAX_LONG_EDGE)).toEqual({
			width: 900,
			height: 1800
		});
	});

	it('keeps already-small supported images only when compression did not shrink them', () => {
		expect(
			shouldKeepOriginalImage({
				originalMime: 'image/png',
				originalSize: 120_000,
				originalWidth: 1200,
				originalHeight: 800,
				bestCompressedSize: 150_000
			})
		).toBe(true);
		expect(
			shouldKeepOriginalImage({
				originalMime: 'image/png',
				originalSize: 200_000,
				originalWidth: 1200,
				originalHeight: 800,
				bestCompressedSize: 110_000
			})
		).toBe(false);
		expect(
			shouldKeepOriginalImage({
				originalMime: 'image/webp',
				originalSize: TARGET_TIMETABLE_BYTES + 1,
				originalWidth: 1200,
				originalHeight: 800,
				bestCompressedSize: TARGET_TIMETABLE_BYTES + 50
			})
		).toBe(false);
		expect(
			shouldKeepOriginalImage({
				originalMime: 'image/svg+xml',
				originalSize: 2000,
				originalWidth: 400,
				originalHeight: 300,
				bestCompressedSize: 5000
			})
		).toBe(false);
	});
});
