import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { markAttendanceApi } from '$lib/api/client';
import type { UndoableActivity } from '$lib/types/history';
import type { ActivitiesState } from './index';
import { createClientActivitiesAdapter } from './client';

const fetchMock = vi.fn(async (_url: string, _init: RequestInit) => ({
	ok: true,
	json: async () => ({ record: {} })
}));

const USER = '11111111-1111-4111-8111-111111111111';
const SEM = '22222222-2222-4222-8222-222222222222';
const COURSE = '44444444-4444-4444-8444-444444444444';
const SCHED = '66666666-6666-4666-8666-666666666666';
const DATE = '2026-11-26';
const ACTIVITY = 'a0000000-0000-4000-8000-000000000001';

const initialState: ActivitiesState = {
	semesters: [{ id: SEM, name: 'Autumn', startDate: '2026-08-01', endDate: '2026-12-31' }],
	activeSemesterId: SEM,
	courses: [],
	records: []
};

describe('one-request forward write', () => {
	beforeEach(() => {
		fetchMock.mockClear();
		vi.stubGlobal('fetch', fetchMock);
	});

	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it('sends a representative attendance mark with its Activity in one request and no log POST', async () => {
		let pending: Promise<unknown> | undefined;
		const recordActivity = vi.fn(async () => ({ ok: true }));
		const adapter = createClientActivitiesAdapter({
			userId: USER,
			initialState,
			enqueueSave: (task) => {
				pending = task();
			},
			recordActivity
		});
		adapter.clearHistory();

		const activity: UndoableActivity = {
			id: ACTIVITY,
			type: 'ATTENDANCE',
			semesterId: SEM,
			courseId: COURSE,
			scheduleId: SCHED,
			date: DATE,
			before: null,
			after: {
				courseId: COURSE,
				scheduleId: SCHED,
				date: DATE,
				status: 'ATTENDED',
				updatedAt: '2026-11-26T09:00:00.000Z'
			}
		};

		adapter.applyForward(
			activity,
			() =>
				markAttendanceApi({
					scheduleId: SCHED,
					date: DATE,
					status: 'ATTENDED',
					activity
				}),
			{ recordedByPersist: true }
		);
		await pending;

		expect(fetchMock).toHaveBeenCalledTimes(1);
		expect(recordActivity).not.toHaveBeenCalled();
		const [url, init] = fetchMock.mock.calls[0];
		expect(url).toBe('/api/attendance');
		expect(init.method).toBe('PUT');
		expect(JSON.parse(init.body as string)).toMatchObject({
			scheduleId: SCHED,
			date: DATE,
			status: 'ATTENDED',
			activity: { id: ACTIVITY, type: 'ATTENDANCE' }
		});
		expect(fetchMock.mock.calls.filter(([u]) => u === '/api/history')).toHaveLength(0);
	});
});
