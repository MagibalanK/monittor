import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AttendanceRecordDTO } from '$lib/types';
import { createClientActivitiesAdapter } from './client';
import { createDayActions } from './dayActions';
import type { ActivitiesState } from './index';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const SEM_1 = '22222222-2222-4222-8222-222222222222';
const COURSE_1 = '44444444-4444-4444-8444-444444444444';
const SCHED_1 = '66666666-6666-4666-8666-666666666666';
const SCHED_2 = '77777777-7777-4777-8777-777777777777';

const fetchMock = vi.fn(async () => ({
	ok: true,
	json: async () => ({ records: [] })
}));

beforeEach(() => {
	fetchMock.mockClear();
	vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
	vi.unstubAllGlobals();
});

describe('createDayActions.markHolidays', () => {
	it('cancels scheduled targets across a range, persists once, and restores prior records on undo', async () => {
		const existing: AttendanceRecordDTO = {
			courseId: COURSE_1,
			scheduleId: SCHED_1,
			date: '2026-12-14',
			status: 'ATTENDED',
			updatedAt: '2026-12-10T09:00:00.000Z'
		};
		const alreadyCancelled: AttendanceRecordDTO = {
			courseId: COURSE_1,
			scheduleId: SCHED_2,
			date: '2026-12-16',
			status: 'CANCELLED',
			updatedAt: '2026-12-10T09:00:00.000Z'
		};

		let current: ActivitiesState = {
			semesters: [{ id: SEM_1, name: 'Autumn', startDate: '2026-08-01', endDate: '2026-12-31' }],
			activeSemesterId: SEM_1,
			courses: [],
			records: [existing, alreadyCancelled],
			dayNotes: []
		};

		const applyStep = vi.fn(async () => ({ ok: true }));
		const adapter = createClientActivitiesAdapter({
			userId: USER_ID,
			initialState: current,
			onCommit: (next) => {
				current = next;
			},
			applyStep,
			enqueueSave: (task) => {
				void task();
			}
		});
		adapter.clearHistory();

		const actions = createDayActions(adapter, () => ({
			semesterId: current.activeSemesterId,
			records: current.records,
			dayNotes: current.dayNotes ?? []
		}));

		const updated = actions.markHolidays({
			startDate: '2026-12-14',
			endDate: '2026-12-16',
			targets: [
				{ courseId: COURSE_1, scheduleId: SCHED_1, date: '2026-12-14', before: existing },
				{ courseId: COURSE_1, scheduleId: SCHED_2, date: '2026-12-15', before: null },
				{
					courseId: COURSE_1,
					scheduleId: SCHED_2,
					date: '2026-12-16',
					before: alreadyCancelled
				}
			]
		});

		expect(updated).toBe(2);
		expect(current.records.map((r) => `${r.scheduleId}:${r.date}:${r.status}`).sort()).toEqual([
			`${SCHED_1}:2026-12-14:CANCELLED`,
			`${SCHED_2}:2026-12-15:CANCELLED`,
			`${SCHED_2}:2026-12-16:CANCELLED`
		]);

		expect(fetchMock).toHaveBeenCalledTimes(1);
		const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
		expect(url).toBe('/api/attendance/holidays');
		expect(init.method).toBe('PUT');
		const parsedBody = JSON.parse(init.body as string);
		expect(parsedBody.semesterId).toBe(SEM_1);
		expect(parsedBody.entries).toEqual([
			{ scheduleId: SCHED_1, date: '2026-12-14' },
			{ scheduleId: SCHED_2, date: '2026-12-15' }
		]);
		expect(parsedBody.activity.type).toBe('HOLIDAYS');

		adapter.stepFromStack('undo');
		expect(current.records.map((r) => `${r.scheduleId}:${r.date}:${r.status}`).sort()).toEqual([
			`${SCHED_1}:2026-12-14:ATTENDED`,
			`${SCHED_2}:2026-12-16:CANCELLED`
		]);
	});
});
