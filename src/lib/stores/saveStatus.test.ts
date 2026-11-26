import { get } from 'svelte/store';
import { describe, expect, it } from 'vitest';
import { enqueueDbSave, resetSaveError, saveStatus } from './saveStatus';

describe('saveStatus FIFO queue', () => {
	it('transitions immediately to saving, runs tasks in order, and returns to saved', async () => {
		resetSaveError();
		const order: number[] = [];

		let resolveFirst!: () => void;
		const firstGate = new Promise<void>((res) => {
			resolveFirst = res;
		});

		enqueueDbSave(async () => {
			await firstGate;
			order.push(1);
		});
		enqueueDbSave(async () => {
			order.push(2);
		});

		expect(get(saveStatus).status).toBe('saving');
		expect(get(saveStatus).pendingCount).toBe(2);

		resolveFirst();
		await new Promise((r) => setTimeout(r, 20));

		expect(order).toEqual([1, 2]);
		expect(get(saveStatus).status).toBe('saved');
		expect(get(saveStatus).pendingCount).toBe(0);
	});

	it('captures error state and preserves error message until reset', async () => {
		resetSaveError();

		enqueueDbSave(async () => {
			throw new Error('Neon timeout');
		});

		await new Promise((r) => setTimeout(r, 20));

		expect(get(saveStatus).status).toBe('error');
		expect(get(saveStatus).errorMessage).toBe('Neon timeout');

		// Subsequent task should not clear existing error state
		enqueueDbSave(async () => {});
		await new Promise((r) => setTimeout(r, 20));
		expect(get(saveStatus).status).toBe('error');

		resetSaveError();
		expect(get(saveStatus).status).toBe('saved');
	});
});
