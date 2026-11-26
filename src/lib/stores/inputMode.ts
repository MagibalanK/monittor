import { readable } from 'svelte/store';

type TouchProbeWindow = Pick<Window, 'matchMedia'> & { ontouchstart?: unknown };
type TouchProbeNavigator = Pick<Navigator, 'maxTouchPoints'>;

/**
 * Pure check for whether the current environment uses a touch-primary interface
 * where swipe gestures are active (not desktop mouse/trackpad hover).
 */
export function detectTouchScreen(
	win: TouchProbeWindow | undefined = typeof window !== 'undefined' ? window : undefined,
	nav: TouchProbeNavigator | undefined = typeof navigator !== 'undefined' ? navigator : undefined
): boolean {
	if (!win) return false;

	const supportsDesktopHover =
		typeof win.matchMedia === 'function' &&
		win.matchMedia('(hover: hover) and (pointer: fine)').matches;
	if (supportsDesktopHover) return false;

	const hasCoarsePointer =
		typeof win.matchMedia === 'function' &&
		win.matchMedia('(pointer: coarse), (any-pointer: coarse), (hover: none)').matches;
	const hasTouchApi = 'ontouchstart' in win || (nav?.maxTouchPoints ?? 0) > 0;

	return hasTouchApi || hasCoarsePointer;
}

/**
 * Reactive store that is true when the primary input supports true hover with a fine pointer
 * (mouse / trackpad), and false on touch-primary devices or touch emulation.
 */
export const isDesktopHover = readable(false, (set) => {
	if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
		return;
	}

	const mq = window.matchMedia('(hover: hover) and (pointer: fine)');
	set(mq.matches);

	const onChange = (event: MediaQueryListEvent) => {
		set(event.matches);
	};

	mq.addEventListener('change', onChange);
	return () => {
		mq.removeEventListener('change', onChange);
	};
});

/**
 * Reactive store that is true only when running in a browser on a touch-primary screen.
 */
export const isTouchScreen = readable(false, (set) => {
	if (typeof window === 'undefined') {
		return;
	}

	const update = () => set(detectTouchScreen(window, navigator));
	update();

	if (typeof window.matchMedia !== 'function') {
		return;
	}

	const hoverMq = window.matchMedia('(hover: hover) and (pointer: fine)');
	const coarseMq = window.matchMedia('(pointer: coarse)');
	hoverMq.addEventListener('change', update);
	coarseMq.addEventListener('change', update);
	window.addEventListener('resize', update);

	return () => {
		hoverMq.removeEventListener('change', update);
		coarseMq.removeEventListener('change', update);
		window.removeEventListener('resize', update);
	};
});
