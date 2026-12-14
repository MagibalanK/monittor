import { describe, expect, it } from 'vitest';
import type {
	AttendanceRecordDTO,
	RawCourseDTO,
	SemesterDTO,
	SharedCancellationDTO
} from '$lib/types';
import {
	canEditCourseShared,
	canManageAnyCourseShared,
	isSemesterOwner,
	isSharedCancellationLocked,
	isValidShareCode,
	normalizeShareCode,
	resolveEffectiveRecords,
	visibleCourses
} from './sharedSemester';

const SEM_ID = '22222222-2222-4222-8222-222222222222';
const C_1 = '44444444-4444-4444-8444-444444444444';
const C_2 = '55555555-5555-4555-8555-555555555555';
const S_1 = '66666666-6666-4666-8666-666666666666';
const S_2 = '77777777-7777-4777-8777-777777777777';

function makeCourse(id: string, schedId: string, extras: Partial<RawCourseDTO> = {}): RawCourseDTO {
	return {
		id,
		semesterId: SEM_ID,
		name: `Course ${id.slice(0, 4)}`,
		color: '#86EFAC',
		iconSvg: 'book-open',
		threshold: 75,
		odIsPresent: false,
		schedules: [
			{
				id: schedId,
				courseId: id,
				scheduleType: 'REPEATING',
				day: 'MON',
				specificDate: null,
				startTime: '09:00',
				endTime: '10:00'
			}
		],
		...extras
	};
}

describe('share code normalization & validation', () => {
	it('normalizes whitespace/hyphens and validates 6-character codes', () => {
		expect(normalizeShareCode('  ab-3x 9q ')).toBe('AB3X9Q');
		expect(isValidShareCode('ab-3x-9q')).toBe(true);
		expect(isValidShareCode('AB3X9')).toBe(false);
		expect(isValidShareCode('AB3X9QZ')).toBe(false);
	});
});

describe('shared semester permissions', () => {
	it('grants owner full edit access and limits admins to allowedCourseIds', () => {
		const ownerSem: SemesterDTO = {
			id: SEM_ID,
			name: 'Sem',
			startDate: '2026-08-01',
			endDate: '2026-12-15',
			isShared: true,
			isOwner: true,
			isAdmin: false
		};
		const adminSem: SemesterDTO = {
			...ownerSem,
			isOwner: false,
			isAdmin: true,
			allowedCourseIds: [C_1]
		};
		const memberSem: SemesterDTO = {
			...ownerSem,
			isOwner: false,
			isAdmin: false,
			allowedCourseIds: []
		};

		const c1 = makeCourse(C_1, S_1);
		const c2 = makeCourse(C_2, S_2);
		const cHiddenAllowed = makeCourse(C_1, S_1, { hidden: true });

		expect(isSemesterOwner(ownerSem)).toBe(true);
		expect(isSemesterOwner(adminSem)).toBe(false);
		expect(canEditCourseShared(ownerSem, c2)).toBe(true);
		expect(canEditCourseShared(adminSem, c1)).toBe(true);
		expect(canEditCourseShared(adminSem, c2)).toBe(false);
		expect(canEditCourseShared(memberSem, c1)).toBe(false);

		expect(canManageAnyCourseShared(adminSem, [c1, c2])).toBe(true);
		expect(canManageAnyCourseShared(adminSem, [cHiddenAllowed, c2])).toBe(false);
		expect(canManageAnyCourseShared(memberSem, [c1, c2])).toBe(false);
	});

	it('respects explicit course.canEditShared and filters hidden courses', () => {
		const memberSem: SemesterDTO = {
			id: SEM_ID,
			name: 'Sem',
			startDate: '2026-08-01',
			endDate: '2026-12-15',
			isShared: true,
			isOwner: false,
			isAdmin: true
		};
		const c1 = makeCourse(C_1, S_1, { canEditShared: true, hidden: false });
		const c2 = makeCourse(C_2, S_2, { canEditShared: false, hidden: true });

		expect(canEditCourseShared(memberSem, c1)).toBe(true);
		expect(canEditCourseShared(memberSem, c2)).toBe(false);
		expect(visibleCourses([c1, c2]).map((c) => c.id)).toEqual([C_1]);
	});
});

describe('resolveEffectiveRecords & shared cancellation locks', () => {
	it('locks shared cancellations for non-editors and ignores legacy clearedOverride markers', () => {
		const memberSem: SemesterDTO = {
			id: SEM_ID,
			name: 'Shared Sem',
			startDate: '2026-08-01',
			endDate: '2026-12-15',
			isShared: true,
			isOwner: false,
			isAdmin: false
		};
		const ownerSem: SemesterDTO = {
			...memberSem,
			isOwner: true
		};
		const rawCourses = [makeCourse(C_1, S_1), makeCourse(C_2, S_2)];
		const sharedCancellations: SharedCancellationDTO[] = [
			{ courseId: C_1, scheduleId: S_1, date: '2026-11-23', updatedAt: '2026-11-23T08:00:00.000Z' },
			{ courseId: C_1, scheduleId: S_1, date: '2026-11-30', updatedAt: '2026-11-30T08:00:00.000Z' },
			{ courseId: C_2, scheduleId: S_2, date: '2026-11-23', updatedAt: '2026-11-23T08:00:00.000Z' },
			// Orphaned schedule should be ignored
			{ courseId: C_2, scheduleId: '99999999-9999-4999-8999-999999999999', date: '2026-11-23', updatedAt: '2026-11-23T08:00:00.000Z' }
		];
		const records: AttendanceRecordDTO[] = [
			// Personal record on a shared-cancelled slot is overridden for non-editors
			{ courseId: C_1, scheduleId: S_1, date: '2026-11-23', status: 'ATTENDED', updatedAt: '2026-11-23T09:00:00.000Z' },
			// Legacy clearedOverride marker never suppresses shared cancellation
			{ courseId: C_1, scheduleId: S_1, date: '2026-11-30', status: 'CANCELLED', clearedOverride: true, updatedAt: '2026-11-30T09:00:00.000Z' }
		];

		expect(
			isSharedCancellationLocked({
				semester: memberSem,
				course: rawCourses[0],
				scheduleId: S_1,
				date: '2026-11-23',
				sharedCancellations
			})
		).toBe(true);
		expect(
			isSharedCancellationLocked({
				semester: ownerSem,
				course: rawCourses[0],
				scheduleId: S_1,
				date: '2026-11-23',
				sharedCancellations
			})
		).toBe(false);

		const memberEffective = resolveEffectiveRecords({
			rawCourses,
			records,
			sharedCancellations,
			semester: memberSem
		});
		expect(memberEffective).toEqual([
			{ courseId: C_1, scheduleId: S_1, date: '2026-11-23', status: 'CANCELLED', updatedAt: '2026-11-23T08:00:00.000Z' },
			{ courseId: C_1, scheduleId: S_1, date: '2026-11-30', status: 'CANCELLED', updatedAt: '2026-11-30T08:00:00.000Z' },
			{ courseId: C_2, scheduleId: S_2, date: '2026-11-23', status: 'CANCELLED', updatedAt: '2026-11-23T08:00:00.000Z' }
		]);

		const ownerEffective = resolveEffectiveRecords({
			rawCourses,
			records,
			sharedCancellations,
			semester: ownerSem
		});
		expect(ownerEffective).toEqual([
			{ courseId: C_1, scheduleId: S_1, date: '2026-11-23', status: 'ATTENDED', updatedAt: '2026-11-23T09:00:00.000Z' },
			{ courseId: C_1, scheduleId: S_1, date: '2026-11-30', status: 'CANCELLED', updatedAt: '2026-11-30T08:00:00.000Z' },
			{ courseId: C_2, scheduleId: S_2, date: '2026-11-23', status: 'CANCELLED', updatedAt: '2026-11-23T08:00:00.000Z' }
		]);
	});
});
