import { describe, expect, it } from 'vitest';
import {
	clamp01,
	interpolateBoxMetric,
	interpolateTextMetric,
	lerp,
	lerpRect
} from './donutMorph';

describe('donutMorph helpers', () => {
	it('clamps progress and interpolates scalar and rect geometry', () => {
		expect(clamp01(-0.5)).toBe(0);
		expect(clamp01(0.4)).toBe(0.4);
		expect(clamp01(1.8)).toBe(1);
		expect(lerp(10, 30, 0.25)).toBe(15);
		expect(
			lerpRect(
				{ x: 0, y: 10, w: 100, h: 40 },
				{ x: 50, y: 30, w: 200, h: 80 },
				0.5
			)
		).toEqual({ x: 25, y: 20, w: 150, h: 60 });
	});

	it('interpolates text and box metrics accurately across endpoints', () => {
		const fromText = {
			rect: { x: 10, y: 20, w: 60, h: 24 },
			fontSize: 20,
			fontWeight: 700,
			lineHeight: 24
		};
		const toText = {
			rect: { x: 110, y: 40, w: 80, h: 32 },
			fontSize: 28,
			fontWeight: 800,
			lineHeight: 32
		};
		expect(interpolateTextMetric(fromText, toText, 0)).toEqual(fromText);
		expect(interpolateTextMetric(fromText, toText, 1)).toEqual(toText);
		expect(interpolateTextMetric(fromText, toText, 0.5)).toMatchObject({
			fontSize: 24,
			fontWeight: 750,
			lineHeight: 28
		});

		const fromBox = {
			rect: { x: 0, y: 0, w: 100, h: 36 },
			padTop: 8,
			padRight: 12,
			padBottom: 10,
			padLeft: 12,
			gap: 0,
			borderRadius: 6,
			borderWidth: 1
		};
		const toBox = {
			rect: { x: 0, y: 40, w: 200, h: 92 },
			padTop: 16,
			padRight: 16,
			padBottom: 16,
			padLeft: 16,
			gap: 8,
			borderRadius: 8,
			borderWidth: 1.5
		};
		expect(interpolateBoxMetric(fromBox, toBox, 0.5)).toMatchObject({
			padTop: 12,
			padLeft: 14,
			gap: 4,
			borderRadius: 7,
			borderWidth: 1.25
		});
	});
});
