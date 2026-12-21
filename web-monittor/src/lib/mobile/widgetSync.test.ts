import { describe, expect, it } from 'vitest';
import type { CalendarSlotItem, RawCourseDTO, SemesterDTO } from '$lib/types';
import { buildTodayWidgetSnapshot } from './widgetSync';

const sem: SemesterDTO = {
	id: 'sem-1',
	name: 'Winter 26-27',
	startDate: '2026-12-01',
	endDate: '2027-04-30',
	isShared: true,
	isOwner: false,
	isAdmin: false
};

const course: RawCourseDTO = {
	id: 'c-1',
	semesterId: 'sem-1',
	name: 'Mathematics',
	color: '#93C5FD',
	iconSvg: 'calculator',
	threshold: 75,
	odIsPresent: false,
	canEditShared: false,
	schedules: []
};

function makeSlot(overrides: Partial<CalendarSlotItem> = {}): CalendarSlotItem {
	return {
		scheduleId: 'sch-1',
		courseId: 'c-1',
		courseName: 'Mathematics',
		courseColor: '#93C5FD',
		courseIcon: 'calculator',
		scheduleType: 'REPEATING',
		date: '2026-12-21',
		startTime: '09:00:00',
		endTime: '09:50:00',
		status: 'NO_DATA',
		note: null,
		recordUpdatedAt: null,
		...overrides
	};
}

describe('buildTodayWidgetSnapshot', () => {
	it('returns empty snapshot when no semester is active', () => {
		const snap = buildTodayWidgetSnapshot({
			todayIso: '2026-12-21',
			activeSemester: null,
			todayClasses: [],
			rawCourses: [],
			sharedCancellations: [],
			nowMs: 100
		});
		expect(snap).toEqual({
			todayIso: '2026-12-21',
			semesterName: null,
			updatedAtMs: 100,
			slots: []
		});
	});

	it('maps statuses, trims times, and locks shared cancellations for non-editors', () => {
		const snap = buildTodayWidgetSnapshot({
			todayIso: '2026-12-21',
			activeSemester: sem,
			todayClasses: [
				makeSlot({ scheduleId: 'sch-1', status: 'NO_DATA' }),
				makeSlot({ scheduleId: 'sch-2', status: 'ATTENDED' }),
				makeSlot({ scheduleId: 'sch-3', status: 'CANCELLED' })
			],
			rawCourses: [course],
			sharedCancellations: [
				{
					scheduleId: 'sch-3',
					courseId: 'c-1',
					date: '2026-12-21',
					updatedAt: '2026-12-21T00:00:00.000Z'
				}
			],
			nowMs: 200
		});

		expect(snap.semesterName).toBe('Winter 26-27');
		expect(snap.slots[0]).toMatchObject({
			scheduleId: 'sch-1',
			startTime: '09:00',
			endTime: '09:50',
			status: 'UNMARKED',
			locked: false
		});
		expect(snap.slots[1]).toMatchObject({
			scheduleId: 'sch-2',
			status: 'ATTENDED',
			locked: false
		});
		expect(snap.slots[2]).toMatchObject({
			scheduleId: 'sch-3',
			status: 'CANCELLED',
			locked: true
		});
	});
});
