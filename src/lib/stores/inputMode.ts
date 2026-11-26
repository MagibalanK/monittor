import { readable } from 'svelte/store';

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
