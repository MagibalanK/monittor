import { describe, expect, it } from 'vitest';
import { headerProgress, snapTarget } from './topHeaderScroll';

describe('headerProgress', () => {
	it('is fully expanded at the top', () => {
		expect(headerProgress(0)).toBe(0);
	});

	it('follows the scroll position proportionally', () => {
		expect(headerProgress(6)).toBe(0.25);
		expect(headerProgress(12)).toBe(0.5);
		expect(headerProgress(18)).toBe(0.75);
		expect(headerProgress(24)).toBe(1);
	});

	it('clamps beyond the end of the range', () => {
		expect(headerProgress(25)).toBe(1);
		expect(headerProgress(120)).toBe(1);
		expect(headerProgress(Infinity)).toBe(1);
	});

	it('clamps negative scroll to expanded', () => {
		expect(headerProgress(-1)).toBe(0);
		expect(headerProgress(-100)).toBe(0);
		expect(headerProgress(-Infinity)).toBe(0);
	});

	it('handles NaN safely', () => {
		expect(headerProgress(NaN)).toBe(0);
	});

	it('changes continuously rather than in discrete steps', () => {
		for (let y = 0; y < 24; y += 0.5) {
			expect(headerProgress(y + 0.5) - headerProgress(y)).toBeCloseTo(0.5 / 24, 10);
		}
	});

	it('depends only on scroll position, not scroll direction', () => {
		const down = [0, 4, 9, 13, 20, 24];
		const up = [...down].reverse();
		expect(up.map(headerProgress)).toEqual(down.map(headerProgress).reverse());
	});
});

describe('snapTarget', () => {
	it.each([
		{ scrollY: 0, expected: null },
		{ scrollY: 1, expected: 0 },
		{ scrollY: 11, expected: 0 },
		{ scrollY: 12, expected: 24 },
		{ scrollY: 13, expected: 24 },
		{ scrollY: 23, expected: 24 },
		{ scrollY: 24, expected: null },
		{ scrollY: 100, expected: null },
	])('snaps scrollY=$scrollY to $expected', ({ scrollY, expected }) => {
		expect(snapTarget(scrollY)).toBe(expected);
	});

	it('ignores positions outside the range and non-finite input', () => {
		expect(snapTarget(-1)).toBe(null);
		expect(snapTarget(-Infinity)).toBe(null);
		expect(snapTarget(Infinity)).toBe(null);
		expect(snapTarget(NaN)).toBe(null);
	});
});
