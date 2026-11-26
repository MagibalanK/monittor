import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { UndoableActivity } from '$lib/types/history';

const loadMock = vi.fn();
const commitMock = vi.fn();
const purgeMock = vi.fn();
const ensureActiveMock = vi.fn();

let logRows: { id: string; payload: UndoableActivity }[] = [];
const updateCalls: unknown[] = [];

const fakeTx = {
	select: () => ({
		from: () => ({
			where: () => ({
				orderBy: async () => logRows
			})
		})
	}),
	update: () => ({
		set: () => ({
			where: async (whereClause: unknown) => {
				updateCalls.push(whereClause);
			}
		})
	})
};

vi.mock('./db', () => ({
	getDb: () => ({
		transaction: async (cb: (tx: typeof fakeTx) => Promise<void>) => cb(fakeTx)
	})
}));

vi.mock('$lib/activities/server', () => ({
	createServerActivitiesAdapter: () => ({
		load: loadMock,
		commit: commitMock
	})
}));

vi.mock('./maintenance', () => ({
	purgeExpiredSoftDeletes: (...args: unknown[]) => purgeMock(...args)
}));

vi.mock('./writes/semester', () => ({
	SemesterWrites: {
		ensureActive: (...args: unknown[]) => ensureActiveMock(...args)
	}
}));

import { undoAllTodayChanges } from './history';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const SEM_1 = '22222222-2222-4222-8222-222222222222';
const COURSE_1 = '44444444-4444-4444-8444-444444444444';
const SCHED_1 = '66666666-6666-4666-8666-666666666666';

function sampleActivity(id: string, date: string): UndoableActivity {
	return {
		id,
		type: 'ATTENDANCE',
		semesterId: SEM_1,
		courseId: COURSE_1,
		scheduleId: SCHED_1,
		date,
		before: null,
		after: {
			courseId: COURSE_1,
			scheduleId: SCHED_1,
			date,
			status: 'ATTENDED',
			updatedAt: '2026-11-26T10:00:00.000Z'
		}
	};
}

describe('undoAllTodayChanges batching and short-circuiting', () => {
	beforeEach(() => {
		logRows = [];
		updateCalls.length = 0;
		loadMock.mockReset();
		commitMock.mockReset();
		purgeMock.mockReset();
		ensureActiveMock.mockReset();
		loadMock.mockImplementation(async () => ({
			semesters: [{ id: SEM_1, name: 'Fall', startDate: '2026-08-01', endDate: '2026-12-31' }],
			activeSemesterId: SEM_1,
			courses: [
				{
					id: COURSE_1,
					semesterId: SEM_1,
					name: 'Math',
					color: '#86EFAC',
					iconSvg: 'book-open',
					threshold: 75,
					odIsPresent: false,
					schedules: []
				}
			],
			records: []
		}));
		commitMock.mockResolvedValue(undefined);
		purgeMock.mockResolvedValue(undefined);
		ensureActiveMock.mockResolvedValue({ activeSemesterId: SEM_1 });
	});

	it('skips adapter load/commit and log updates when no activities exist today', async () => {
		const res = await undoAllTodayChanges(USER_ID, new Date('2026-11-26T00:00:00+05:30'));
		expect(res).toEqual({ activities: [], activeSemesterId: SEM_1 });
		expect(loadMock).not.toHaveBeenCalled();
		expect(commitMock).not.toHaveBeenCalled();
		expect(updateCalls).toHaveLength(0);
		expect(ensureActiveMock).toHaveBeenCalledWith(USER_ID, fakeTx);
	});

	it('batches activity_logs undone updates into a single statement and runs ensureActive inside tx', async () => {
		logRows = [
			{ id: 'log-1', payload: sampleActivity('a0000000-0000-4000-8000-000000000001', '2026-11-26') },
			{ id: 'log-2', payload: sampleActivity('a0000000-0000-4000-8000-000000000002', '2026-11-27') },
			{ id: 'log-3', payload: sampleActivity('a0000000-0000-4000-8000-000000000003', '2026-11-28') }
		];

		const res = await undoAllTodayChanges(USER_ID, new Date('2026-11-26T00:00:00+05:30'));
		expect(res.activities).toHaveLength(3);
		expect(res.activeSemesterId).toBe(SEM_1);
		expect(loadMock).toHaveBeenCalledTimes(1);
		expect(commitMock).toHaveBeenCalledTimes(1);
		expect(updateCalls).toHaveLength(1);
		expect(ensureActiveMock).toHaveBeenCalledWith(USER_ID, fakeTx);
	});
});
