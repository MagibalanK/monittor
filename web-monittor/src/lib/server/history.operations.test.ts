import { beforeEach, describe, expect, it, vi } from 'vitest';

const holder = vi.hoisted(() => ({ db: null as unknown }));

vi.mock('$lib/server/db', () => ({ getDb: () => holder.db }));

import { applyHistoryStep } from './history';
import { createFakeExecutor } from './writes/testUtils';

const USER = '11111111-1111-4111-8111-111111111111';
const SEM = '22222222-2222-4222-8222-222222222222';
const COURSE = '44444444-4444-4444-8444-444444444444';
const SCHED = '66666666-6666-4666-8666-666666666666';
const DATE = '2026-11-26';

const activity = {
	id: 'a0000000-0000-4000-8000-000000000001',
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
} as never;

function operationCount(db: ReturnType<typeof createFakeExecutor>): number {
	return (
		db.selectWheres.length +
		db.inserts.length +
		db.updates.length +
		db.deletes.length +
		db.executions.length
	);
}

describe('applyHistoryStep database work', () => {
	let db: ReturnType<typeof createFakeExecutor>;

	beforeEach(() => {
		db = createFakeExecutor({
			rows: {
				users: [{ id: USER, activeSemesterId: SEM }],
				semesters: [
					{
						id: SEM,
						userId: USER,
						name: 'Autumn',
						startDate: '2026-08-01',
						endDate: '2026-12-31',
						createdAt: new Date('2026-01-01'),
						deletedAt: null
					}
				],
				courses: [
					{
						id: COURSE,
						semesterId: SEM,
						name: 'Mathematics',
						color: '#86EFAC',
						iconSvg: 'book-open',
						threshold: '75.00',
						odIsPresent: false,
						deletedAt: null
					}
				],
				classSchedules: [
					{
						id: SCHED,
						courseId: COURSE,
						scheduleType: 'REPEATING',
						day: 'MON',
						specificDate: null,
						startTime: '09:00',
						endTime: '10:00',
						deletedAt: null
					}
				],
				attendanceRecords: []
			},
			joinedRows: {
				semesters: [],
				courses: [],
				classSchedules: [],
				attendanceRecords: []
			}
		});
		holder.db = db.executor;
	});

	it('applies an Attendance mark in a single CTE round trip without loading user state', async () => {
		await applyHistoryStep(USER, activity, 'redo');

		expect(operationCount(db)).toBe(1);
	});
});
