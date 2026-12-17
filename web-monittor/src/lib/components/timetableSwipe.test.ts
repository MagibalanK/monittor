import { afterEach, describe, expect, it, vi } from 'vitest';
import {
	canStartHorizontalSwipeAtEdge,
	clampTimetableDragOffset,
	computeDragOpacity,
	resolveWeekSwipeOffset,
	timetableSwipe
} from './timetableSwipe';

function createFakeSwipeNode(width = 360) {
	const listeners = new Map<string, Set<(e: unknown) => void>>();
	return {
		clientWidth: width,
		scrollWidth: width,
		scrollLeft: 0,
		style: {
			transition: '',
			transform: '',
			opacity: ''
		},
		addEventListener(type: string, fn: (e: unknown) => void) {
			const set = listeners.get(type) ?? new Set();
			set.add(fn);
			listeners.set(type, set);
		},
		removeEventListener(type: string, fn: (e: unknown) => void) {
			listeners.get(type)?.delete(fn);
		},
		dispatch(type: string, event: Record<string, unknown>) {
			for (const fn of [...(listeners.get(type) ?? [])]) {
				fn(event);
			}
		}
	};
}

function performSwipeLeft(node: ReturnType<typeof createFakeSwipeNode>) {
	node.dispatch('touchstart', { touches: [{ clientX: 280, clientY: 120 }] });
	node.dispatch('touchmove', {
		touches: [{ clientX: 240, clientY: 121 }],
		cancelable: true,
		preventDefault: vi.fn()
	});
	node.dispatch('touchmove', {
		touches: [{ clientX: 120, clientY: 122 }],
		cancelable: true,
		preventDefault: vi.fn()
	});
	node.dispatch('touchend', { touches: [] });
}

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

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

describe('timetableSwipe action', () => {
	it('re-enables week swipe after enabled toggles false then true', () => {
		vi.useFakeTimers();
		vi.stubGlobal('window', { matchMedia: () => ({ matches: false }) });
		const node = createFakeSwipeNode();
		const onNavigateWeek = vi.fn();

		const action = timetableSwipe(node as unknown as HTMLElement, {
			enabled: true,
			onNavigateWeek
		});

		action.update({ enabled: false, onNavigateWeek });
		performSwipeLeft(node);
		vi.advanceTimersByTime(150);
		expect(onNavigateWeek).not.toHaveBeenCalled();

		action.update({ enabled: true, onNavigateWeek });
		performSwipeLeft(node);
		vi.advanceTimersByTime(150);
		expect(onNavigateWeek).toHaveBeenCalledTimes(1);
		expect(onNavigateWeek).toHaveBeenCalledWith(1);

		action.destroy();
	});

	it('respects canStart on touchstart without blocking subsequent touches', () => {
		vi.useFakeTimers();
		vi.stubGlobal('window', { matchMedia: () => ({ matches: false }) });
		const node = createFakeSwipeNode();
		const onNavigateWeek = vi.fn();
		let allowStart = false;

		const action = timetableSwipe(node as unknown as HTMLElement, {
			enabled: true,
			canStart: () => allowStart,
			onNavigateWeek
		});

		performSwipeLeft(node);
		vi.advanceTimersByTime(150);
		expect(onNavigateWeek).not.toHaveBeenCalled();

		allowStart = true;
		performSwipeLeft(node);
		vi.advanceTimersByTime(150);
		expect(onNavigateWeek).toHaveBeenCalledTimes(1);
		expect(onNavigateWeek).toHaveBeenCalledWith(1);

		action.destroy();
	});
});
