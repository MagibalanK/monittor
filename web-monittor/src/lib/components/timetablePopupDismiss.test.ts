import { afterEach, describe, expect, it, vi } from 'vitest';
import {
	createPopupClickGuard,
	hasOpenTimetablePopup,
	isReclickingOpenCompCell,
	shouldSuppressPopupClickOnPointerDown
} from './timetablePopupDismiss';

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

describe('isReclickingOpenCompCell', () => {
	it('returns true only when clicking the currently open single-slot, empty, or multi-cell key', () => {
		expect(
			isReclickingOpenCompCell('c1:2026-12-07', {
				singleSlotKey: 'c1:2026-12-07',
				emptyCellKey: null,
				multiCellKey: null
			})
		).toBe(true);

		expect(
			isReclickingOpenCompCell('c1:2026-12-07', {
				singleSlotKey: null,
				emptyCellKey: 'c1:2026-12-07',
				multiCellKey: null
			})
		).toBe(true);

		expect(
			isReclickingOpenCompCell('c1:2026-12-07', {
				singleSlotKey: null,
				emptyCellKey: null,
				multiCellKey: 'c1:2026-12-07'
			})
		).toBe(true);

		expect(
			isReclickingOpenCompCell('c1:2026-12-07', {
				singleSlotKey: 'multi:s1:2026-12-07',
				emptyCellKey: null,
				multiCellKey: 'c1:2026-12-07'
			})
		).toBe(true);

		expect(
			isReclickingOpenCompCell('c2:2026-12-07', {
				singleSlotKey: 'c1:2026-12-07',
				emptyCellKey: null,
				multiCellKey: null
			})
		).toBe(false);

		expect(
			isReclickingOpenCompCell(null, {
				singleSlotKey: 'c1:2026-12-07',
				emptyCellKey: null,
				multiCellKey: null
			})
		).toBe(false);
	});
});

describe('shouldSuppressPopupClickOnPointerDown', () => {
	it('does not suppress click when re-clicking an open single, empty, or multi cell for Add Comp', () => {
		expect(
			shouldSuppressPopupClickOnPointerDown({
				targetCellKey: 'c1:2026-12-07',
				popups: {
					singleSlotKey: 'c1:2026-12-07',
					emptyCellKey: null,
					multiCellKey: null,
					dayDate: null,
					hasDomActionMenu: true
				}
			})
		).toBe(false);

		expect(
			shouldSuppressPopupClickOnPointerDown({
				targetCellKey: 'c1:2026-12-07',
				popups: {
					singleSlotKey: null,
					emptyCellKey: 'c1:2026-12-07',
					multiCellKey: null,
					dayDate: null,
					hasDomActionMenu: false
				}
			})
		).toBe(false);

		expect(
			shouldSuppressPopupClickOnPointerDown({
				targetCellKey: 'c1:2026-12-07',
				popups: {
					singleSlotKey: 'multi:s1:2026-12-07',
					emptyCellKey: null,
					multiCellKey: 'c1:2026-12-07',
					dayDate: null,
					hasDomActionMenu: true
				}
			})
		).toBe(false);
	});

	it('suppresses click when clicking another cell while an empty cell highlight is active', () => {
		expect(
			shouldSuppressPopupClickOnPointerDown({
				targetCellKey: 'c2:2026-12-07',
				popups: {
					singleSlotKey: null,
					emptyCellKey: 'c1:2026-12-07',
					multiCellKey: null,
					dayDate: null,
					hasDomActionMenu: false
				}
			})
		).toBe(true);
	});

	it('suppresses click when clicking a different cell while any popup is open', () => {
		expect(
			shouldSuppressPopupClickOnPointerDown({
				targetCellKey: 'c2:2026-12-07',
				popups: {
					singleSlotKey: 'c1:2026-12-07',
					emptyCellKey: null,
					multiCellKey: null,
					dayDate: null
				}
			})
		).toBe(true);
	});

	it('allows clicking slots inside an open multi-cell popup when no slot action menu is open', () => {
		expect(
			shouldSuppressPopupClickOnPointerDown({
				insideMultiChooser: true,
				popups: {
					singleSlotKey: null,
					emptyCellKey: null,
					multiCellKey: 'c1:2026-12-07',
					dayDate: null
				}
			})
		).toBe(false);
	});
});

describe('hasOpenTimetablePopup', () => {
	it('reports true only when reactive timetable popup state is active', () => {
		expect(
			hasOpenTimetablePopup({
				singleSlotKey: null,
				emptyCellKey: null,
				multiCellKey: null,
				dayDate: null
			})
		).toBe(false);

		expect(
			hasOpenTimetablePopup({
				singleSlotKey: 'c1:2026-12-07',
				emptyCellKey: null,
				multiCellKey: null,
				dayDate: null
			})
		).toBe(true);

		expect(
			hasOpenTimetablePopup({
				singleSlotKey: null,
				emptyCellKey: 'c1:2026-12-07',
				multiCellKey: null,
				dayDate: null
			})
		).toBe(true);

		expect(
			hasOpenTimetablePopup({
				singleSlotKey: null,
				emptyCellKey: null,
				multiCellKey: 'c1:2026-12-07',
				dayDate: null
			})
		).toBe(true);

		expect(
			hasOpenTimetablePopup(
				{
					singleSlotKey: null,
					emptyCellKey: null,
					multiCellKey: 'c1:2026-12-07',
					dayDate: null
				},
				true
			)
		).toBe(false);

		expect(
			hasOpenTimetablePopup({
				singleSlotKey: null,
				emptyCellKey: null,
				multiCellKey: null,
				dayDate: '2026-12-07'
			})
		).toBe(true);
	});
});
