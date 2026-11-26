import { describe, expect, it, vi } from 'vitest';
import type { AuthUser } from '$lib/types';

// The database is the system boundary: no semesters means the loader reads no further state.
const emptySelect = {
	from: () => emptySelect,
	where: () => emptySelect,
	orderBy: () => emptySelect,
	then: (resolve: (rows: unknown[]) => unknown) => Promise.resolve([]).then(resolve)
};

vi.mock('$lib/server/db', () => ({
	getDb: () => ({ select: () => emptySelect })
}));

import { getDashboardData } from './attendance';

const user = { id: 'user-1' } as AuthUser;

describe('getDashboardData', () => {
	it('falls back to today when the requested week is not a calendar date', async () => {
		const data = await getDashboardData(user, '2026-02-30', '2026-11-26');

		expect(data.todayIso).toBe('2026-11-26');
		expect(data.weekMondayIso).toBe('2026-11-23');
	});

	it('falls back to the current day when today is not a calendar date', async () => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date('2026-11-26T12:00:00.000Z'));
		try {
			const data = await getDashboardData(user, null, '2026-13-45');

			expect(data.todayIso).toBe('2026-11-26');
			expect(data.weekMondayIso).toBe('2026-11-23');
		} finally {
			vi.useRealTimers();
		}
	});
});
