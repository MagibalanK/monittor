import { describe, expect, it } from 'vitest';
import {
	canStartHorizontalSwipeAtEdge,
	clampTimetableDragOffset,
	computeDragOpacity,
	resolveWeekSwipeOffset
} from './timetableSwipe';

describe('timetableSwipe helpers', () => {
	it('allows swiping whenever there is no horizontal scroll overflow', () => {
		expect(
			canStartHorizontalSwipeAtEdge({
				dx: 12,
				scrollLeft: 0,
				scrollWidth: 340,
				clientWidth: 340
			})
		).toBe(true);
		expect(
			canStartHorizontalSwipeAtEdge({
				dx: -12,
				scrollLeft: 0,
				scrollWidth: 340,
				clientWidth: 340
			})
		).toBe(true);
	});

	it('defers to native horizontal scrolling unless already at the corresponding scroll edge', () => {
		// Scrolled into the middle of an expanded timetable -> do not intercept either direction
		expect(
			canStartHorizontalSwipeAtEdge({
				dx: 15,
				scrollLeft: 100,
				scrollWidth: 640,
				clientWidth: 360
			})
		).toBe(false);
		expect(
			canStartHorizontalSwipeAtEdge({
				dx: -15,
				scrollLeft: 100,
				scrollWidth: 640,
				clientWidth: 360
			})
		).toBe(false);

		// At left edge -> swiping right (prev week) is allowed, swiping left scrolls right first
		expect(
			canStartHorizontalSwipeAtEdge({
				dx: 15,
				scrollLeft: 1,
				scrollWidth: 640,
				clientWidth: 360
			})
		).toBe(true);
		expect(
			canStartHorizontalSwipeAtEdge({
				dx: -15,
				scrollLeft: 0,
				scrollWidth: 640,
				clientWidth: 360
			})
		).toBe(false);

		// At right edge -> swiping left (next week) is allowed
		expect(
			canStartHorizontalSwipeAtEdge({
				dx: -15,
				scrollLeft: 279,
				scrollWidth: 640,
				clientWidth: 360
			})
		).toBe(true);
	});

	it('resolves distance and flick gestures to -1 (right), +1 (left), or 0 (snap back)', () => {
		expect(
			resolveWeekSwipeOffset({ offsetX: 68, velocityX: 0.1, containerWidth: 360 })
		).toBe(-1);
		expect(
			resolveWeekSwipeOffset({ offsetX: -68, velocityX: -0.1, containerWidth: 360 })
		).toBe(1);
		expect(
			resolveWeekSwipeOffset({ offsetX: -30, velocityX: -0.65, containerWidth: 600 })
		).toBe(1);
		// Velocity in opposite direction cancels short flick
		expect(
			resolveWeekSwipeOffset({ offsetX: -30, velocityX: 0.5, containerWidth: 600 })
		).toBe(0);
		expect(
			resolveWeekSwipeOffset({ offsetX: 20, velocityX: 0.1, containerWidth: 360 })
		).toBe(0);
	});

	it('clamps drag offsets and computes monotonic drag opacity', () => {
		expect(clampTimetableDragOffset(500, 360)).toBeLessThanOrEqual(96);
		expect(clampTimetableDragOffset(-500, 360)).toBeGreaterThanOrEqual(-96);
		expect(computeDragOpacity(0, 360)).toBe(1);
		expect(computeDragOpacity(300, 360)).toBe(0.55);
	});
});
