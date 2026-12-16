import { get } from 'svelte/store';
import { describe, expect, it } from 'vitest';
import {
	activeExternalLoads,
	beginTopLoading,
	MAX_TRICKLE_PROGRESS,
	nextLoadingProgress
} from './topLoadingBar';

describe('topLoadingBar helpers', () => {
	it('tracks overlapping external loads and ignores duplicate release calls', () => {
		expect(get(activeExternalLoads)).toBe(0);

		const stopFirst = beginTopLoading();
		const stopSecond = beginTopLoading();
		expect(get(activeExternalLoads)).toBe(2);

		stopFirst();
		stopFirst();
		expect(get(activeExternalLoads)).toBe(1);

		stopSecond();
		expect(get(activeExternalLoads)).toBe(0);
	});

	it('trickles progress monotonically and caps below 100% until completion', () => {
		let value = 18;
		for (let i = 0; i < 40; i++) {
			const next = nextLoadingProgress(value);
			expect(next).toBeGreaterThanOrEqual(value);
			expect(next).toBeLessThanOrEqual(MAX_TRICKLE_PROGRESS);
			value = next;
		}
		expect(value).toBe(MAX_TRICKLE_PROGRESS);
		expect(nextLoadingProgress(-5)).toBe(18);
		expect(nextLoadingProgress(Number.NaN)).toBe(18);
	});
});
