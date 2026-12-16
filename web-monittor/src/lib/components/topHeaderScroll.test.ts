import { describe, expect, it } from 'vitest';
import { COMPACT_ENTER_Y, COMPACT_EXIT_Y, nextCompactState } from './topHeaderScroll';

describe('nextCompactState', () => {
	it('starts expanded at top and across initial slow scrolling below enter threshold', () => {
		let compact = false;
		for (const y of [0, 2, 10, 20, 30, COMPACT_ENTER_Y - 1]) {
			compact = nextCompactState(compact, y);
			expect(compact).toBe(false);
		}
	});

	it('enters compact mode once scrolled to or past enter threshold', () => {
		expect(nextCompactState(false, COMPACT_ENTER_Y)).toBe(true);
		expect(nextCompactState(false, COMPACT_ENTER_Y + 40)).toBe(true);
	});

	it('holds compact mode across the hysteresis band during slow upward or jittery scrolling', () => {
		let compact = true;
		for (const y of [100, COMPACT_ENTER_Y, COMPACT_ENTER_Y - 1, 24, 15, COMPACT_EXIT_Y]) {
			compact = nextCompactState(compact, y);
			expect(compact).toBe(true);
		}
		// Slow wobble inside hysteresis band stays compact without toggling
		for (const y of [12, 35, 14, 37, 20]) {
			compact = nextCompactState(compact, y);
			expect(compact).toBe(true);
		}
	});

	it('expands again once scrolled back near the top below exit threshold', () => {
		expect(nextCompactState(true, COMPACT_EXIT_Y - 1)).toBe(false);
		expect(nextCompactState(true, 0)).toBe(false);
	});

	it('treats negative and non-finite scroll values as expanded', () => {
		expect(nextCompactState(true, -1)).toBe(false);
		expect(nextCompactState(true, NaN)).toBe(false);
		expect(nextCompactState(true, Infinity)).toBe(false);
		expect(nextCompactState(false, -Infinity)).toBe(false);
	});
});
