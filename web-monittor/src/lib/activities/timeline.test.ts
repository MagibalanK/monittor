import { describe, expect, it } from 'vitest';
import type { UndoableActivity } from '$lib/types/history';
import type { ActivitiesState } from './index';
import { buildHistoryTimeline, getJumpSteps } from './timeline';

const SEM = '00000000-0000-4000-8000-000000000010';
const COURSE = '00000000-0000-4000-8000-000000000100';
const DELETED_COURSE = '00000000-0000-4000-8000-000000000101';
const SCHED = '00000000-0000-4000-8000-000000001000';

const baseState: ActivitiesState = {
	semesters: [
		{
			id: SEM,
			name: 'Odd Sem',
			startDate: '2026-08-01',
			endDate: '2026-12-15'
		}
	],
	activeSemesterId: SEM,
	courses: [
		{
			id: COURSE,
			semesterId: SEM,
			name: 'Operating Systems',
			color: '#BFDBFE',
			iconSvg: 'cpu',
			threshold: 75,
			odIsPresent: false,
			schedules: []
		}
	],
	records: []
};

function attendanceActivity(
	id: string,
	date: string,
	attended: boolean,
	courseId = COURSE
): UndoableActivity {
	return {
		id,
		type: 'ATTENDANCE',
		semesterId: SEM,
		courseId,
		scheduleId: SCHED,
		date,
		before: null,
		after: attended
			? {
					courseId,
					scheduleId: SCHED,
					date,
					status: 'ATTENDED',
					updatedAt: '2026-11-28T00:00:00Z'
				}
			: null
	};
}

describe('buildHistoryTimeline', () => {
	it('returns empty array when both stacks are empty', () => {
		expect(buildHistoryTimeline({ undoStack: [], redoStack: [] }, baseState)).toEqual([]);
	});

	it('orders oldest at top and latest at bottom with redoable entries after current state', () => {
		const a1 = attendanceActivity('00000000-0000-4000-8000-000000000201', '2026-11-25', true);
		const a2 = attendanceActivity('00000000-0000-4000-8000-000000000202', '2026-11-26', true);
		const a3 = attendanceActivity('00000000-0000-4000-8000-000000000203', '2026-11-27', true);
		const a4 = attendanceActivity('00000000-0000-4000-8000-000000000204', '2026-11-28', false);

		// Undone a4 then a3 => redoStack has [a4, a3]
		const timeline = buildHistoryTimeline(
			{ undoStack: [a1, a2], redoStack: [a4, a3] },
			baseState
		);

		expect(timeline.map((e) => e.activity.id)).toEqual([a1.id, a2.id, a3.id, a4.id]);
		expect(timeline.map((e) => e.status)).toEqual(['applied', 'current', 'redoable', 'redoable']);
		expect(timeline[0].label).toBe('Attendance marked for Operating Systems on 25-11-2026');
		expect(timeline[3].label).toBe('Attendance removed for Operating Systems on 28-11-2026');
	});

	it('marks all entries redoable when undoStack is empty', () => {
		const a1 = attendanceActivity('00000000-0000-4000-8000-000000000201', '2026-11-25', true);
		const a2 = attendanceActivity('00000000-0000-4000-8000-000000000202', '2026-11-26', true);

		const timeline = buildHistoryTimeline({ undoStack: [], redoStack: [a2, a1] }, baseState);
		expect(timeline.map((e) => e.activity.id)).toEqual([a1.id, a2.id]);
		expect(timeline.every((e) => e.status === 'redoable')).toBe(true);
	});

	it('recovers deleted course names from earlier or later course payloads in history', () => {
		const markDeleted = attendanceActivity(
			'00000000-0000-4000-8000-000000000205',
			'2026-11-27',
			true,
			DELETED_COURSE
		);
		const delCourse: UndoableActivity = {
			id: '00000000-0000-4000-8000-000000000206',
			type: 'COURSE_DELETE',
			semesterId: SEM,
			beforeCourse: {
				id: DELETED_COURSE,
				semesterId: SEM,
				name: 'Discrete Math',
				color: '#86EFAC',
				iconSvg: 'calculator',
				threshold: 75,
				odIsPresent: false,
				schedules: []
			},
			afterCourse: null,
			droppedRecords: []
		};

		const timeline = buildHistoryTimeline(
			{ undoStack: [markDeleted, delCourse], redoStack: [] },
			baseState
		);
		expect(timeline[0].label).toBe('Attendance marked for Discrete Math on 27-11-2026');
		expect(timeline[1].label).toBe("Course 'Discrete Math' deleted");
	});
});

describe('getJumpSteps', () => {
	it('computes undo and redo step counts relative to current index', () => {
		expect(getJumpSteps(3, 2)).toBeNull();
		expect(getJumpSteps(3, 0)).toEqual({ direction: 'undo', count: 2 });
		expect(getJumpSteps(3, 4)).toEqual({ direction: 'redo', count: 2 });
		expect(getJumpSteps(0, 0)).toEqual({ direction: 'redo', count: 1 });
	});
});
