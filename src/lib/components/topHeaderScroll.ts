/** Scroll distance over which the header shrinks from expanded to compact. */
const PROGRESS_SCROLL_RANGE = 24;

/** Threshold at which the header is considered compact (fully scrolled). */
export const COMPACT_THRESHOLD = PROGRESS_SCROLL_RANGE;

/**
 * Continuous header shrink progress: 0 at the top, 1 once scrolled past the
 * range, and a proportional value in between. Reversible by construction —
 * scrolling back up yields the same progress for the same scroll position.
 * Non-finite input is treated as being at the top.
 */
export function headerProgress(scrollY: number): number {
	if (Number.isNaN(scrollY)) return 0;
	return Math.min(1, Math.max(0, scrollY / PROGRESS_SCROLL_RANGE));
}

/**
 * Where a stopped scroll should settle: the top for the lower half of the
 * range, the fully compact position for the upper half. Returns null when the
 * scroll is already at either stable end (or outside the range), so no snap
 * is needed. Pure — depends only on scrollY.
 */
export function snapTarget(scrollY: number): number | null {
	if (Number.isNaN(scrollY) || scrollY <= 0 || scrollY >= PROGRESS_SCROLL_RANGE) {
		return null;
	}
	return scrollY < PROGRESS_SCROLL_RANGE / 2 ? 0 : PROGRESS_SCROLL_RANGE;
}
