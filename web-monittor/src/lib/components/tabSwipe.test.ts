import { describe, expect, it } from 'vitest';
import {
	applyTabEdgeResistance,
	resolveTabSwipeStep,
	TAB_SWIPE_MAX_EDGE_PX
} from './tabSwipe';

describe('tabSwipe helpers', () => {
	it('tracks 1:1 between tabs and rubber-bands past edges', () => {
		expect(applyTabEdgeResistance(-80, false, false)).toBe(-80);
		expect(applyTabEdgeResistance(80, false, false)).toBe(80);
		expect(applyTabEdgeResistance(100, true, false)).toBeCloseTo(28);
		expect(applyTabEdgeResistance(-100, false, true)).toBeCloseTo(-28);
		expect(applyTabEdgeResistance(500, true, false)).toBe(TAB_SWIPE_MAX_EDGE_PX);
		expect(applyTabEdgeResistance(-500, false, true)).toBe(-TAB_SWIPE_MAX_EDGE_PX);
	});

	it('resolves distance and flick swipes within tab bounds', () => {
		expect(
			resolveTabSwipeStep({ dx: -100, velocityX: -0.1, containerWidth: 390, activeIndex: 0, tabCount: 4 })
		).toBe(1);
		expect(
			resolveTabSwipeStep({ dx: 100, velocityX: 0.1, containerWidth: 390, activeIndex: 1, tabCount: 4 })
		).toBe(-1);
		expect(
			resolveTabSwipeStep({ dx: -30, velocityX: -0.6, containerWidth: 390, activeIndex: 1, tabCount: 4 })
		).toBe(1);
		expect(
			resolveTabSwipeStep({ dx: -30, velocityX: -0.1, containerWidth: 390, activeIndex: 1, tabCount: 4 })
		).toBe(0);
		// Clamped at edges
		expect(
			resolveTabSwipeStep({ dx: 120, velocityX: 0.8, containerWidth: 390, activeIndex: 0, tabCount: 4 })
		).toBe(0);
		expect(
			resolveTabSwipeStep({ dx: -120, velocityX: -0.8, containerWidth: 390, activeIndex: 3, tabCount: 4 })
		).toBe(0);
	});
});
