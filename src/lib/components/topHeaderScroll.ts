/** Scroll offset (px) to switch from expanded to compact header. */
export const COMPACT_ENTER_Y = 36;

/** Scroll offset (px) to return from compact to expanded header near top. */
export const COMPACT_EXIT_Y = 10;

/**
 * Pure scroll-state transition with hysteresis: enters compact mode once
 * scrolled to or past COMPACT_ENTER_Y and only expands again once scrolled
 * back above COMPACT_EXIT_Y, preventing slow-scroll flicker around a single
 * pixel boundary.
 */
export function nextCompactState(currentlyCompact: boolean, scrollY: number): boolean {
	if (!Number.isFinite(scrollY) || scrollY < 0) return false;
	if (currentlyCompact) {
		return scrollY >= COMPACT_EXIT_Y;
	}
	return scrollY >= COMPACT_ENTER_Y;
}
