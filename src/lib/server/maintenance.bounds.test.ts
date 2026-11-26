import { beforeEach, describe, expect, it, vi } from 'vitest';

const selectResults: unknown[][] = [];
let selectIndex = 0;

function emptySelectChain() {
	const rows = selectResults[selectIndex] ?? [];
	selectIndex += 1;
	return {
		from: () => ({
			where: async () => rows
		})
	};
}

vi.mock('./db', () => ({
	getDb: () => ({
		select: () => emptySelectChain(),
		delete: () => ({
			where: async () => []
		})
	})
}));

import { maybePurgeExpiredSoftDeletes } from './maintenance';

describe('maybePurgeExpiredSoftDeletes map cap', () => {
	beforeEach(() => {
		selectResults.length = 0;
		selectIndex = 0;
	});

	it('evicts oldest tracking entries past 2000 distinct users instead of growing unboundedly', async () => {
		for (let i = 0; i < 2005; i += 1) {
			await maybePurgeExpiredSoftDeletes(`00000000-0000-4000-8000-${String(i).padStart(12, '0')}`);
		}
		const before = selectIndex;
		// Repeat user 2004: should still be cached on the same IST day (0 new queries)
		await maybePurgeExpiredSoftDeletes(`00000000-0000-4000-8000-${String(2004).padStart(12, '0')}`);
		expect(selectIndex).toBe(before);

		// Repeat user 0: map cleared once size reached 2000, so user 0 is evicted and re-runs cleanly
		await maybePurgeExpiredSoftDeletes(`00000000-0000-4000-8000-${String(0).padStart(12, '0')}`);
		expect(selectIndex).toBeGreaterThan(before);
	});
});
