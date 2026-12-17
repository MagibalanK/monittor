export interface PopupClickGuard {
	onPointerDown(hadOpenMenu: boolean): void;
	onPointerEnd(): void;
	onKeyDown(key: string): void;
	consumeSuppressedClick(): boolean;
	clear(): void;
}

export interface TimetablePopupKeys {
	singleSlotKey: string | null;
	emptyCellKey: string | null;
	multiCellKey: string | null;
	dayDate: string | null;
	hasDomActionMenu?: boolean;
}

/**
 * Returns true when clicking a cell whose selection/action menu is currently
 * open (single-slot, empty-cell, or multi-slot), meaning the second click
 * should open the Add Comp modal instead of dismissing/reopening the cell.
 */
export function isReclickingOpenCompCell(
	cellKey: string | null | undefined,
	popups: Pick<TimetablePopupKeys, 'singleSlotKey' | 'emptyCellKey' | 'multiCellKey'>
): boolean {
	if (!cellKey) return false;
	return (
		popups.singleSlotKey === cellKey ||
		popups.emptyCellKey === cellKey ||
		popups.multiCellKey === cellKey
	);
}

/**
 * Returns true when any timetable-owned popup/overlay is currently open,
 * computed strictly from reactive popup keys (without DOM queries).
 */
export function hasOpenTimetablePopup(
	popups: Pick<TimetablePopupKeys, 'singleSlotKey' | 'emptyCellKey' | 'multiCellKey' | 'dayDate'>,
	insideMultiChooser = false
): boolean {
	if (popups.singleSlotKey || popups.emptyCellKey || popups.dayDate) {
		return true;
	}
	if (!insideMultiChooser && popups.multiCellKey) {
		return true;
	}
	return false;
}

/**
 * Determines whether a pointerdown on a timetable control should suppress the
 * trailing click so outside dismissal does not immediately open another menu.
 */
export function shouldSuppressPopupClickOnPointerDown(params: {
	insideMultiChooser?: boolean;
	targetCellKey?: string | null;
	popups: TimetablePopupKeys;
}): boolean {
	const { insideMultiChooser = false, targetCellKey = null, popups } = params;
	if (!insideMultiChooser && isReclickingOpenCompCell(targetCellKey, popups)) {
		return false;
	}
	if (hasOpenTimetablePopup(popups, insideMultiChooser)) {
		return true;
	}
	return Boolean(popups.hasDomActionMenu);
}

/**
 * Coordinates pointerdown outside-dismissal with subsequent click events on
 * timetable cells/headers so a click while an action menu is open only closes
 * the open menu instead of immediately opening a new one on the clicked cell.
 */
export function createPopupClickGuard(resetDelayMs = 350): PopupClickGuard {
	let suppressNextClick = false;
	let resetTimer: ReturnType<typeof setTimeout> | null = null;

	function clearTimer() {
		if (resetTimer !== null) {
			clearTimeout(resetTimer);
			resetTimer = null;
		}
	}

	return {
		onPointerDown(hadOpenMenu: boolean) {
			clearTimer();
			suppressNextClick = hadOpenMenu;
		},
		onPointerEnd() {
			if (!suppressNextClick) return;
			clearTimer();
			resetTimer = setTimeout(() => {
				suppressNextClick = false;
				resetTimer = null;
			}, resetDelayMs);
		},
		onKeyDown(key: string) {
			if (key === 'Enter' || key === ' ') {
				clearTimer();
				suppressNextClick = false;
			}
		},
		consumeSuppressedClick() {
			clearTimer();
			if (!suppressNextClick) return false;
			suppressNextClick = false;
			return true;
		},
		clear() {
			clearTimer();
			suppressNextClick = false;
		}
	};
}
