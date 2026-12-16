import { describe, expect, it } from 'vitest';
import type { UndoableActivity } from '$lib/types/history';
import { applyActivityStep } from './activityStep';
import { createFakeExecutor } from './writes/testUtils';

const USER = '11111111-1111-4111-8111-111111111111';
const SEM = '22222222-2222-4222-8222-222222222222';
const COURSE = '44444444-4444-4444-8444-444444444444';
const SCHED = '66666666-6666-4666-8666-666666666666';
const FOREIGN = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const DATE = '2026-11-26';

const attendance: UndoableActivity = {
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
};

function db(joinedRows: Record<string, Record<string, unknown>[]> = {}) {
	return createFakeExecutor({ joinedRows });
}

describe('targeted Activity step ownership and single-CTE execution', () => {
	it('writes the Activity and the undone flag in one CTE', async () => {
		const fake = db();
		await applyActivityStep(USER, attendance, 'undo', fake.executor);

		expect(fake.transactions).toBe(0);
		expect(fake.executions).toHaveLength(1);
		const [{ sql, params }] = fake.executions;
		expect(sql).toContain('mark_log AS');
		expect(sql).toContain('SET undone =');
		expect(params).toContain(true);
		expect(params).toContain(attendance.id);
	});

	it('rejects a foreign Course and gates writes on NOT EXISTS (foreign_hit)', async () => {
		const fake = db({ courses: [{ id: FOREIGN }] });
		await expect(
			applyActivityStep(USER, attendance, 'redo', fake.executor)
		).rejects.toThrow(/foreign Course/);
		expect(fake.executions).toHaveLength(1);
		expect(fake.executions[0].sql).toContain('ok AS (SELECT 1 WHERE NOT EXISTS (SELECT 1 FROM foreign_hit))');
	});

	it('rejects a foreign Schedule and gates writes on NOT EXISTS (foreign_hit)', async () => {
		const fake = db({ classSchedules: [{ id: FOREIGN }] });
		await expect(
			applyActivityStep(USER, attendance, 'redo', fake.executor)
		).rejects.toThrow(/foreign Schedule/);
		expect(fake.executions).toHaveLength(1);
		expect(fake.executions[0].sql).toContain('ok AS (SELECT 1 WHERE NOT EXISTS (SELECT 1 FROM foreign_hit))');
	});

	it('excludes already-deleted records from import-undo compensation in one CTE', async () => {
		const fake = db();
		const imported: UndoableActivity = {
			id: 'a0000000-0000-4000-8000-000000000002',
			type: 'COURSES_IMPORT',
			semesterId: SEM,
			courses: [
				{
					id: COURSE,
					semesterId: SEM,
					name: 'Imported',
					color: '#ffffff',
					iconSvg: 'book-open',
					threshold: 75,
					odIsPresent: true,
					schedules: []
				}
			]
		};

		await applyActivityStep(USER, imported, 'undo', fake.executor);

		expect(fake.executions).toHaveLength(1);
		expect(fake.executions[0].sql).toContain('rec_import_deletes AS');
		expect(fake.executions[0].sql).toContain('attendance_records');
		expect(fake.executions[0].sql).toContain('deleted_at IS NULL');
	});

	it('rejects a foreign Attendance target and gates writes on NOT EXISTS (foreign_hit)', async () => {
		const fake = db({ attendanceRecords: [{ scheduleId: SCHED, date: DATE }] });
		await expect(
			applyActivityStep(USER, attendance, 'redo', fake.executor)
		).rejects.toThrow(/foreign Attendance/);
		expect(fake.executions).toHaveLength(1);
		expect(fake.executions[0].sql).toContain('ok AS (SELECT 1 WHERE NOT EXISTS (SELECT 1 FROM foreign_hit))');
	});

	it('rejects a foreign LocationZone and gates writes on NOT EXISTS (foreign_hit)', async () => {
		const fake = db({ userLocationZones: [{ id: FOREIGN }] });
		const zoneActivity: UndoableActivity = {
			id: 'a0000000-0000-4000-8000-000000000003',
			type: 'LOCATION_ZONE_CREATE',
			beforeZone: null,
			afterZone: {
				id: FOREIGN,
				name: 'Foreign Lab',
				latitude: 10.76,
				longitude: 78.81,
				radiusMeters: 90,
				polygon: null,
				isPreset: false,
				editable: true,
				deletable: true
			}
		};
		await expect(
			applyActivityStep(USER, zoneActivity, 'redo', fake.executor)
		).rejects.toThrow(/foreign LocationZone/);
		expect(fake.executions).toHaveLength(1);
		expect(fake.executions[0].sql).toContain('ok AS (SELECT 1 WHERE NOT EXISTS (SELECT 1 FROM foreign_hit))');
	});
});
