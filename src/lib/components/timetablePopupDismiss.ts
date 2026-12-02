export interface PopupClickGuard {
	onPointerDown(hadOpenMenu: boolean): void;
	onPointerEnd(): void;
	onKeyDown(key: string): void;
	consumeSuppressedClick(): boolean;
	clear(): void;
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
