import { afterEach, describe, expect, it, vi } from 'vitest';
import { createPopupClickGuard } from './timetablePopupDismiss';

afterEach(() => {
	vi.useRealTimers();
});

describe('createPopupClickGuard', () => {
	it('suppresses opening a new menu on click when a menu was open on pointerdown', () => {
		const guard = createPopupClickGuard();

		// Clicking cell B while cell A menu is open: dismisses A, suppresses B
		guard.onPointerDown(true);
		guard.onPointerEnd();
		expect(guard.consumeSuppressedClick()).toBe(true);

		// Second click on cell B with no menu open: opens B
		guard.onPointerDown(false);
		guard.onPointerEnd();
		expect(guard.consumeSuppressedClick()).toBe(false);
	});

	it('allows immediate opening when no action menu was open on pointerdown', () => {
		const guard = createPopupClickGuard();

		guard.onPointerDown(false);
		guard.onPointerEnd();
		expect(guard.consumeSuppressedClick()).toBe(false);
	});

	it('resets suppression after aborted drags (no click) and on keyboard activation', () => {
		vi.useFakeTimers();
		const guard = createPopupClickGuard(350);

		// Aborted drag: pointerdown while menu open, pointerup off-target, no click
		guard.onPointerDown(true);
		guard.onPointerEnd();
		vi.advanceTimersByTime(350);
		expect(guard.consumeSuppressedClick()).toBe(false);

		// Aborted drag followed immediately by keyboard Enter/Space
		guard.onPointerDown(true);
		guard.onPointerEnd();
		guard.onKeyDown('Enter');
		expect(guard.consumeSuppressedClick()).toBe(false);

		guard.onPointerDown(true);
		guard.onPointerEnd();
		guard.onKeyDown(' ');
		expect(guard.consumeSuppressedClick()).toBe(false);
	});
});
