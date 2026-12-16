import { get } from 'svelte/store';
import { describe, expect, it } from 'vitest';
import { enqueueDbSave, MAX_CONCURRENT_SAVES, resetSaveError, saveStatus } from './saveStatus';

/** One macrotask turn drains all microtasks the queue can schedule. */
function flush(): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, 0));
}

async function waitForIdle(): Promise<void> {
	for (let i = 0; i < 50; i += 1) {
		if (get(saveStatus).pendingCount === 0) return;
		await flush();
	}
	throw new Error('save queue did not drain');
}

describe('saveStatus save queue', () => {
	it('runs saves with the same key in FIFO order and returns to saved', async () => {
		resetSaveError();
		const order: number[] = [];

		let resolveFirst!: () => void;
		const firstGate = new Promise<void>((res) => {
			resolveFirst = res;
		});

		enqueueDbSave(async () => {
			await firstGate;
			order.push(1);
		}, 'record-1');
		enqueueDbSave(async () => {
			order.push(2);
		}, 'record-1');

		expect(get(saveStatus).status).toBe('saving');
		expect(get(saveStatus).pendingCount).toBe(2);
		await flush();
		expect(order).toEqual([]);

		resolveFirst();
		await waitForIdle();

		expect(order).toEqual([1, 2]);
		expect(get(saveStatus).status).toBe('saved');
		expect(get(saveStatus).pendingCount).toBe(0);
	});

	it('captures error state and preserves error message until reset', async () => {
		resetSaveError();

		enqueueDbSave(async () => {
			throw new Error('Neon timeout');
		});

		await waitForIdle();

		expect(get(saveStatus).status).toBe('error');
		expect(get(saveStatus).errorMessage).toBe('Neon timeout');

		// Subsequent task should not clear existing error state
		enqueueDbSave(async () => {});
		await waitForIdle();
		expect(get(saveStatus).status).toBe('error');

		resetSaveError();
		expect(get(saveStatus).status).toBe('saved');
	});

	it('starts five independent saves before any of them finishes', async () => {
		resetSaveError();
		let release!: () => void;
		const gate = new Promise<void>((resolve) => {
			release = resolve;
		});
		let started = 0;

		for (let i = 0; i < 5; i += 1) {
			enqueueDbSave(async () => {
				started += 1;
				await gate;
			});
		}

		try {
			expect(get(saveStatus).status).toBe('saving');
			expect(get(saveStatus).pendingCount).toBe(5);
			await flush();
			expect(started).toBe(5);
		} finally {
			release();
			await waitForIdle();
		}

		expect(get(saveStatus).status).toBe('saved');
	});

	it('does not start a second save with the same key until the first finishes', async () => {
		resetSaveError();
		const order: string[] = [];
		let releaseFirst!: () => void;
		const firstGate = new Promise<void>((resolve) => {
			releaseFirst = resolve;
		});

		enqueueDbSave(async () => {
			order.push('first:start');
			await firstGate;
			order.push('first:end');
		}, 'attendance:sched-1:2026-11-26');
		enqueueDbSave(async () => {
			order.push('second:start');
		}, 'attendance:sched-1:2026-11-26');

		await flush();
		expect(order).toEqual(['first:start']);

		releaseFirst();
		await waitForIdle();
		expect(order).toEqual(['first:start', 'first:end', 'second:start']);
	});

	it('starts a later unkeyed job while an earlier keyed job is blocked', async () => {
		resetSaveError();
		const order: string[] = [];
		let releaseFirst!: () => void;
		const firstGate = new Promise<void>((resolve) => {
			releaseFirst = resolve;
		});

		enqueueDbSave(async () => {
			order.push('first:start');
			await firstGate;
			order.push('first:end');
		}, 'record-1');
		enqueueDbSave(async () => {
			order.push('second');
		}, 'record-1');
		enqueueDbSave(async () => {
			order.push('unkeyed');
		});

		await flush();
		expect(order).toEqual(['first:start', 'unkeyed']);

		releaseFirst();
		await waitForIdle();
		expect(order).toEqual(['first:start', 'unkeyed', 'first:end', 'second']);
	});

	it('waits for every key of a multi-key job and releases all of them on completion', async () => {
		resetSaveError();
		const order: string[] = [];
		let releaseA!: () => void;
		let releaseBHolder!: () => void;
		let releaseBoth!: () => void;
		const gateA = new Promise<void>((resolve) => {
			releaseA = resolve;
		});
		const gateBHolder = new Promise<void>((resolve) => {
			releaseBHolder = resolve;
		});
		const gateBoth = new Promise<void>((resolve) => {
			releaseBoth = resolve;
		});

		enqueueDbSave(async () => {
			order.push('a:start');
			await gateA;
			order.push('a:end');
		}, 'a');
		enqueueDbSave(async () => {
			order.push('b-holder:start');
			await gateBHolder;
			order.push('b-holder:end');
		}, 'b');
		enqueueDbSave(async () => {
			order.push('both:start');
			await gateBoth;
			order.push('both:end');
		}, ['a', 'b']);
		enqueueDbSave(async () => {
			order.push('c');
		}, 'c');

		await flush();
		expect(order).toEqual(['a:start', 'b-holder:start', 'c']);

		// Freeing only 'a' is not enough: 'both' also needs 'b'.
		releaseA();
		await flush();
		expect(order).toEqual(['a:start', 'b-holder:start', 'c', 'a:end']);

		releaseBHolder();
		await flush();
		expect(order).toEqual([
			'a:start',
			'b-holder:start',
			'c',
			'a:end',
			'b-holder:end',
			'both:start'
		]);

		// While 'both' holds 'a' and 'b', neither key is available to a new job,
		// but an unrelated key still runs in parallel.
		enqueueDbSave(async () => {
			order.push('later-a');
		}, 'a');
		enqueueDbSave(async () => {
			order.push('unrelated');
		}, 'unrelated');
		await flush();
		expect(order.at(-1)).toBe('unrelated');

		releaseBoth();
		await waitForIdle();
		expect(order.at(-2)).toBe('both:end');
		expect(order.at(-1)).toBe('later-a');
	});

	it('runs an exclusive save only after active saves drain and blocks other jobs while it runs', async () => {
		resetSaveError();
		const order: string[] = [];
		let releaseActive!: () => void;
		let releaseExclusive!: () => void;
		const gateActive = new Promise<void>((resolve) => {
			releaseActive = resolve;
		});
		const gateExclusive = new Promise<void>((resolve) => {
			releaseExclusive = resolve;
		});

		enqueueDbSave(async () => {
			order.push('active:start');
			await gateActive;
			order.push('active:end');
		}, 'a');
		enqueueDbSave(
			async () => {
				order.push('exclusive:start');
				await gateExclusive;
				order.push('exclusive:end');
			},
			undefined,
			true
		);
		enqueueDbSave(async () => {
			order.push('after-keyed');
		}, 'b');
		enqueueDbSave(async () => {
			order.push('after-unkeyed');
		});

		await flush();
		expect(order).toEqual(['active:start']);

		releaseActive();
		await flush();
		expect(order).toEqual(['active:start', 'active:end', 'exclusive:start']);

		releaseExclusive();
		await waitForIdle();
		expect(order).toEqual([
			'active:start',
			'active:end',
			'exclusive:start',
			'exclusive:end',
			'after-keyed',
			'after-unkeyed'
		]);
	});

	it('keeps the first error message when saves fail consecutively', async () => {
		resetSaveError();

		enqueueDbSave(async () => {
			throw new Error('first failure');
		});
		enqueueDbSave(async () => {
			throw new Error('second failure');
		});

		await waitForIdle();
		expect(get(saveStatus).status).toBe('error');
		expect(get(saveStatus).errorMessage).toBe('first failure');
	});

	it('reports an error status even when the error message is empty', async () => {
		resetSaveError();

		enqueueDbSave(async () => {
			throw new Error('');
		});

		await waitForIdle();
		expect(get(saveStatus).status).toBe('error');
		expect(get(saveStatus).errorMessage).toBe('');
	});

	it('caps concurrent saves at MAX_CONCURRENT_SAVES', async () => {
		resetSaveError();
		let release!: () => void;
		const gate = new Promise<void>((resolve) => {
			release = resolve;
		});
		let started = 0;

		for (let i = 0; i < MAX_CONCURRENT_SAVES + 2; i += 1) {
			enqueueDbSave(async () => {
				started += 1;
				await gate;
			});
		}

		try {
			await flush();
			expect(started).toBe(MAX_CONCURRENT_SAVES);
			release();
			await waitForIdle();
			expect(started).toBe(MAX_CONCURRENT_SAVES + 2);
		} finally {
			release();
			await waitForIdle();
		}
	});
});
