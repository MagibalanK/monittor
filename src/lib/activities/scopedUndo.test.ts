import { beforeEach, describe, expect, it, vi } from 'vitest';
import { get } from 'svelte/store';
import { activityHistory, clearAllHistoryStorage, pushActivity } from '$lib/stores/history';
import type { UndoableActivity } from '$lib/types/history';
import { activitiesConflict, canUndoActivityInStack } from './key';
import {
	recordScopedPush,
	resolveActiveScopedUndoIds,
	undoLatestScopedActivity
} from './scopedUndo';

const SEM_1 = '22222222-2222-4222-8222-222222222222';
const SEM_2 = '33333333-3333-4333-8333-333333333333';
const COURSE_1 = '44444444-4444-4444-8444-444444444444';
const COURSE_2 = '55555555-5555-4555-8555-555555555555';
const SCHED_1 = '66666666-6666-4666-8666-666666666666';
const SCHED_2 = '77777777-7777-4777-8777-777777777777';
const COMP_SCHED = '88888888-8888-4888-8888-888888888888';
const DATE_1 = '2026-11-26';
const DATE_2 = '2026-11-27';
const NOW = '2026-11-26T09:00:00.000Z';

function attendance(
	id: string,
	courseId = COURSE_1,
	scheduleId = SCHED_1,
	date = DATE_1,
	semesterId = SEM_1
): UndoableActivity {
	return {
		id,
		type: 'ATTENDANCE',
		semesterId,
		courseId,
		scheduleId,
		date,
		before: null,
		after: { courseId, scheduleId, date, status: 'ATTENDED', updatedAt: NOW }
	};
}

function compAdd(id: string): UndoableActivity {
	return {
		id,
		type: 'COMP_ADD',
		semesterId: SEM_1,
		schedule: {
			id: COMP_SCHED,
			courseId: COURSE_1,
			scheduleType: 'AD_HOC',
			day: null,
			specificDate: DATE_2,
			startTime: '10:00',
			endTime: '11:00'
		},
		records: []
	};
}

function deleteCourse(id: string): UndoableActivity {
	return {
		id,
		type: 'COURSE_DELETE',
		semesterId: SEM_1,
		beforeCourse: {
			id: COURSE_1,
			semesterId: SEM_1,
			name: 'Math',
			color: '#86EFAC',
			iconSvg: 'book-open',
			threshold: 75,
			odIsPresent: false,
			schedules: [
				{
					id: SCHED_1,
					courseId: COURSE_1,
					scheduleType: 'REPEATING',
					day: 'THU',
					specificDate: null,
					startTime: '09:00',
					endTime: '10:00'
				}
			]
		},
		afterCourse: null,
		droppedRecords: []
	};
}

describe('scoped undo history synchronization', () => {
	beforeEach(() => {
		clearAllHistoryStorage();
	});

	it('allows non-conflicting out-of-order undo while blocking superseded actions', () => {
		const ttMark = attendance('a0000000-0000-4000-8000-000000000001', COURSE_1, SCHED_1, DATE_1);
		const todayOther = attendance(
			'a0000000-0000-4000-8000-000000000002',
			COURSE_2,
			SCHED_2,
			DATE_2
		);
		const sameSlot = attendance('a0000000-0000-4000-8000-000000000003', COURSE_1, SCHED_1, DATE_1);

		expect(activitiesConflict(ttMark, todayOther)).toBe(false);
		expect(activitiesConflict(ttMark, sameSlot)).toBe(true);
		expect(canUndoActivityInStack(ttMark.id, [ttMark, todayOther])).toBe(true);
		expect(canUndoActivityInStack(ttMark.id, [ttMark, sameSlot])).toBe(false);
		expect(canUndoActivityInStack(ttMark.id, [ttMark, deleteCourse('c1')])).toBe(false);
	});

	it('unlocks parent COMP_ADD after child ATTENDANCE is undone and filters by active semester', () => {
		const addComp = compAdd('a0000000-0000-4000-8000-000000000010');
		const markComp = attendance(
			'a0000000-0000-4000-8000-000000000011',
			COURSE_1,
			COMP_SCHED,
			DATE_2
		);
		const sem2Action = attendance(
			'a0000000-0000-4000-8000-000000000012',
			COURSE_2,
			SCHED_2,
			DATE_1,
			SEM_2
		);

		const stack = [addComp, markComp, sem2Action];
		const tracked = [addComp.id, markComp.id, sem2Action.id];

		// While markComp is still active, addComp waits behind it; sem2 is hidden on sem1.
		expect(resolveActiveScopedUndoIds(tracked, stack, SEM_1)).toEqual([markComp.id]);

		// Once markComp is undone cleanly, addComp becomes undoable on sem1.
		expect(resolveActiveScopedUndoIds(tracked, [addComp, sem2Action], SEM_1)).toEqual([
			addComp.id
		]);
	});

	it('captures newly pushed Activity IDs and pops cleanly without leaving redo entries', () => {
		let tracked: string[] = [];
		const a1 = attendance('a0000000-0000-4000-8000-000000000021');
		const a2 = attendance('a0000000-0000-4000-8000-000000000022', COURSE_2, SCHED_2, DATE_2);

		// No push when work is a no-op
		tracked = recordScopedPush(tracked, () => {});
		expect(tracked).toEqual([]);

		tracked = recordScopedPush(tracked, () => pushActivity(a1));
		tracked = recordScopedPush(tracked, () => pushActivity(a2));
		expect(tracked).toEqual([a1.id, a2.id]);

		const undoSpy = vi.fn(() => true);
		const active1 = resolveActiveScopedUndoIds(tracked, get(activityHistory).undoStack, SEM_1);
		tracked = undoLatestScopedActivity(tracked, active1, undoSpy);

		expect(undoSpy).toHaveBeenCalledWith(a2.id);
		expect(tracked).toEqual([a1.id]);
	});
});
