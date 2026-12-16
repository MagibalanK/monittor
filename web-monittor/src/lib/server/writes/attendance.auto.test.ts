import { describe, expect, it, vi } from 'vitest';
import { AttendanceWrites } from './attendance';
import type { Executor } from './shared';

const USER = '11111111-1111-4111-8111-111111111111';
const SEM = '22222222-2222-4222-8222-222222222222';
const COURSE = '44444444-4444-4444-8444-444444444444';
const SCHED = '66666666-6666-4666-8666-666666666666';
const DATE = '2026-11-26';

function fakeRowExecutor(row: Record<string, unknown> | null): Executor {
	return {
		execute: vi.fn(async () => (row ? [row] : []))
	} as unknown as Executor;
}

describe('AttendanceWrites.setIfUnmarked', () => {
	it('rejects non-ATTENDED/ABSENT statuses and invalid dates', async () => {
		const executor = fakeRowExecutor(null);
		await expect(
			AttendanceWrites.setIfUnmarked(
				{ scheduleId: SCHED, date: DATE, status: 'OD' },
				{ userId: USER, executor }
			)
		).rejects.toMatchObject({ code: 'invalid' });

		await expect(
			AttendanceWrites.setIfUnmarked(
				{ scheduleId: SCHED, date: '2026-02-30', status: 'ATTENDED' },
				{ userId: USER, executor }
			)
		).rejects.toMatchObject({ code: 'invalid' });
	});

	it('skips cleanly when auto-attendance is off or a manual record already exists', async () => {
		const disabledExec = fakeRowExecutor({
			owner_id: USER,
			has_access: true,
			auto_attendance_enabled: false,
			auto_mark_absent_on_miss: true,
			in_bounds: true,
			course_hidden: false,
			is_shared_cancelled: false,
			existing_status: null,
			applied_course_id: null,
			semester_id: null,
			course_name: null
		});
		expect(
			await AttendanceWrites.setIfUnmarked(
				{ scheduleId: SCHED, date: DATE, status: 'ATTENDED' },
				{ userId: USER, executor: disabledExec }
			)
		).toEqual({ applied: false, reason: 'auto_disabled' });

		const alreadyMarkedExec = fakeRowExecutor({
			owner_id: USER,
			has_access: true,
			auto_attendance_enabled: true,
			auto_mark_absent_on_miss: true,
			in_bounds: true,
			course_hidden: false,
			is_shared_cancelled: false,
			existing_status: 'OD',
			applied_course_id: null,
			semester_id: null,
			course_name: null
		});
		expect(
			await AttendanceWrites.setIfUnmarked(
				{ scheduleId: SCHED, date: DATE, status: 'ABSENT' },
				{ userId: USER, executor: alreadyMarkedExec }
			)
		).toEqual({ applied: false, reason: 'already_marked', existingStatus: 'OD' });
	});

	it('returns applied record and undoable activity when unmarked', async () => {
		const okExec = fakeRowExecutor({
			owner_id: USER,
			has_access: true,
			auto_attendance_enabled: true,
			auto_mark_absent_on_miss: true,
			in_bounds: true,
			course_hidden: false,
			is_shared_cancelled: false,
			existing_status: null,
			applied_course_id: COURSE,
			semester_id: SEM,
			course_name: 'Operating Systems'
		});
		const res = await AttendanceWrites.setIfUnmarked(
			{ scheduleId: SCHED, date: DATE, status: 'ATTENDED' },
			{ userId: USER, executor: okExec }
		);
		expect(res.applied).toBe(true);
		if (res.applied) {
			expect(res.courseName).toBe('Operating Systems');
			expect(res.record).toMatchObject({
				courseId: COURSE,
				scheduleId: SCHED,
				date: DATE,
				status: 'ATTENDED'
			});
			expect(res.activity).toMatchObject({
				type: 'ATTENDANCE',
				semesterId: SEM,
				courseId: COURSE,
				scheduleId: SCHED,
				date: DATE,
				before: null
			});
		}
	});
});
