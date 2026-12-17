import { readable } from 'svelte/store';

export type MobileNavTab = 'home' | 'timetable' | 'stats' | 'settings' | 'semesters';

/**
 * Matches phones and tablets (both portrait and landscape):
 * - Any viewport up to 1024px wide (phones & portrait/small tablets)
 * - Touch-primary devices up to 1366px wide (landscape tablets like iPad/Android tablets)
 */
export const COMPACT_NAV_MEDIA_QUERY =
	'(max-width: 1024px), (pointer: coarse) and (max-width: 1366px)';

/** Ensures the active tab falls back to `home` when `stats` is unavailable. */
export function resolveVisibleMobileNavTab(
	tab: MobileNavTab,
	isActiveSemesterShared: boolean
): MobileNavTab {
	if (tab === 'stats' && !isActiveSemesterShared) return 'home';
	return tab;
}

/** Reactive store indicating whether compact bottom navigation should be shown. */
export const isCompactNav = readable(false, (set) => {
	if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
		return;
	}

	const mq = window.matchMedia(COMPACT_NAV_MEDIA_QUERY);
	const update = () => set(mq.matches);
	update();

	mq.addEventListener('change', update);
	window.addEventListener('resize', update);

	return () => {
		mq.removeEventListener('change', update);
		window.removeEventListener('resize', update);
	};
});
