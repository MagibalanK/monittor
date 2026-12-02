import { describe, expect, it, vi } from 'vitest';
import type { AuthUser } from '$lib/types';

// The database is the system boundary: no semesters means the loader reads no further state.
const emptySelect = {
	from: () => emptySelect,
	where: () => emptySelect,
	orderBy: () => emptySelect,
	limit: () => emptySelect,
	then: (resolve: (rows: unknown[]) => unknown) => Promise.resolve([]).then(resolve)
};

vi.mock('$lib/server/db', () => ({
	getDb: () => ({ select: () => emptySelect })
}));

import { load } from './+page.server';

const user = { id: 'user-1' } as AuthUser;

function loadWith(query: string) {
	return load({
		locals: { user },
		url: new URL(`https://monittor.test/${query}`)
	} as Parameters<typeof load>[0]);
}

describe('dashboard load seam', () => {
	it('streams raw Dashboard state and rejects calendar-invalid date parameters', async () => {
		const loaded = await loadWith('?week=2026-11-25&today=2026-11-26');
		if (!loaded) throw new Error('load returned no data');

		expect(loaded.initialTodayIso).toBe('2026-11-26');
		expect(loaded.initialWeekMondayIso).toBe('2026-11-23');
		expect(loaded.dashboard).toBeInstanceOf(Promise);
		expect(await loaded.dashboard).toEqual({
			todayIso: '2026-11-26',
			weekMondayIso: '2026-11-23',
			semesters: [],
			activeSemesterId: null,
			rawCourses: [],
			records: [],
			notes: [],
			dayNotes: []
		});

		await expect(loadWith('?week=2026-02-30')).rejects.toMatchObject({ status: 400 });
		await expect(loadWith('?today=2026-13-01')).rejects.toMatchObject({ status: 400 });
	});
});
