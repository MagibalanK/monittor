import { describe, expect, it } from 'vitest';
import { detectTouchScreen } from './inputMode';

function fakeWindow(options: {
	desktopHover?: boolean;
	coarse?: boolean;
	ontouchstart?: boolean;
}) {
	return {
		...(options.ontouchstart ? { ontouchstart: null } : {}),
		matchMedia: (query: string) => {
			if (query === '(hover: hover) and (pointer: fine)') {
				return { matches: Boolean(options.desktopHover) } as MediaQueryList;
			}
			if (query.includes('pointer: coarse')) {
				return { matches: Boolean(options.coarse) } as MediaQueryList;
			}
			return { matches: false } as MediaQueryList;
		}
	};
}

describe('detectTouchScreen', () => {
	it('returns false on desktop mouse/trackpad even if hardware has a touchscreen', () => {
		expect(
			detectTouchScreen(
				fakeWindow({ desktopHover: true, coarse: false, ontouchstart: true }),
				{ maxTouchPoints: 10 }
			)
		).toBe(false);
	});

	it('returns true on phone/tablet or DevTools touch emulation', () => {
		expect(
			detectTouchScreen(
				fakeWindow({ desktopHover: false, coarse: true, ontouchstart: true }),
				{ maxTouchPoints: 5 }
			)
		).toBe(true);
	});

	it('returns true when coarse pointer exists without desktop hover', () => {
		expect(
			detectTouchScreen(fakeWindow({ desktopHover: false, coarse: true }), {
				maxTouchPoints: 0
			})
		).toBe(true);
	});

	it('returns false in non-touch headless environments without hover or touch APIs', () => {
		expect(
			detectTouchScreen(fakeWindow({ desktopHover: false, coarse: false }), {
				maxTouchPoints: 0
			})
		).toBe(false);
	});
});
