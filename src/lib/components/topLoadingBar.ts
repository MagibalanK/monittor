import { writable, type Readable } from 'svelte/store';

export const MAX_TRICKLE_PROGRESS = 92;

const externalLoadsStore = writable(0);

export const activeExternalLoads: Readable<number> = {
	subscribe: externalLoadsStore.subscribe
};

/**
 * Registers an in-flight async page/data load (e.g., streamed dashboard payload)
 * and returns an idempotent cleanup callback to release it when settled.
 */
export function beginTopLoading(): () => void {
	externalLoadsStore.update((n) => n + 1);
	let released = false;
	return () => {
		if (released) return;
		released = true;
		externalLoadsStore.update((n) => Math.max(0, n - 1));
	};
}

/**
 * Advances the simulated top loading bar asymptotically without reaching 100%
 * before routing and streamed page data finish loading.
 */
export function nextLoadingProgress(current: number): number {
	if (!Number.isFinite(current) || current < 0) return 18;
	if (current >= MAX_TRICKLE_PROGRESS) return MAX_TRICKLE_PROGRESS;

	let step = 0.7;
	if (current < 35) step = 12;
	else if (current < 65) step = 6;
	else if (current < 82) step = 2.5;

	return Math.min(MAX_TRICKLE_PROGRESS, Number((current + step).toFixed(2)));
}
