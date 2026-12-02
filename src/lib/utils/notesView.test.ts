import { describe, expect, it } from 'vitest';
import type {
	AttendanceRecordDTO,
	CalendarSlotItem,
	ClassNoteDTO,
	DayNoteDTO,
	RawCourseDTO
} from '$lib/types';
import {
	buildAllNoteEntries,
	buildDayNoteEntries,
	buildNoteEntries,
	dayStatusBadge,
	filterNoteEntries,
	groupNotesByCourse,
	groupNotesByDate,
	slotStatusBadge,
	summarizeCoursesWithNotes
} from './notesView';

const COURSES: RawCourseDTO[] = [
	{
		id: 'c-1',
		semesterId: 'sem-1',
		name: 'Operating Systems',
		color: '#BAE6FD',
		iconSvg: 'cpu',
		threshold: 75,
		odIsPresent: true,
		schedules: [
			{
				id: 's-1',
				courseId: 'c-1',
				scheduleType: 'REPEATING',
				day: 'MON',
				specificDate: null,
				startTime: '09:00:00',
				endTime: '10:00:00'
			},
			{
				id: 's-1b',
				courseId: 'c-1',
				scheduleType: 'AD_HOC',
				day: null,
				specificDate: '2026-11-26',
				startTime: '14:00:00',
				endTime: '15:00:00'
			}
		]
	},
	{
		id: 'c-2',
		semesterId: 'sem-1',
		name: 'Databases',
		color: '#BBF7D0',
		iconSvg: 'database',
		threshold: 75,
		odIsPresent: true,
		schedules: [
			{
				id: 's-2',
				courseId: 'c-2',
				scheduleType: 'REPEATING',
				day: 'TUE',
				specificDate: null,
				startTime: '11:00:00',
				endTime: '12:00:00'
			}
		]
	}
];

const RECORDS: AttendanceRecordDTO[] = [
	{
		courseId: 'c-1',
		scheduleId: 's-1',
		date: '2026-11-23',
		status: 'ATTENDED',
		updatedAt: '2026-11-23T09:30:00.000Z'
	},
	{
		courseId: 'c-2',
		scheduleId: 's-2',
		date: '2026-11-24',
		status: 'ABSENT',
		updatedAt: '2026-11-24T11:30:00.000Z'
	}
];

const NOTES: ClassNoteDTO[] = [
	{
		courseId: 'c-1',
		scheduleId: 's-1',
		date: '2026-11-23',
		note: '  Read chapter 4 on deadlocks  ',
		updatedAt: '2026-11-23T10:00:00.000Z'
	},
	{
		courseId: 'c-2',
		scheduleId: 's-2',
		date: '2026-11-24',
		note: 'B+ Tree quiz next week',
		updatedAt: '2026-11-24T12:00:00.000Z'
	},
	{
		courseId: 'c-1',
		scheduleId: 's-1b',
		date: '2026-11-26',
		note: 'Extra lab room CS-204',
		updatedAt: '2026-11-26T08:00:00.000Z'
	},
	{
		courseId: 'c-1',
		scheduleId: 's-1',
		date: '2026-11-30',
		note: '   ',
		updatedAt: '2026-11-30T09:00:00.000Z'
	},
	{
		courseId: 'c-missing',
		scheduleId: 's-missing',
		date: '2026-11-25',
		note: 'Orphaned note should not appear',
		updatedAt: '2026-11-25T09:00:00.000Z'
	}
];

const DAY_NOTES: DayNoteDTO[] = [
	{
		semesterId: 'sem-1',
		date: '2026-11-26',
		note: '  College tech fest — afternoon classes moved  ',
		updatedAt: '2026-11-26T07:30:00.000Z'
	},
	{
		semesterId: 'sem-1',
		date: '2026-11-29',
		note: 'Hackathon prep Sunday',
		updatedAt: '2026-11-29T09:00:00.000Z'
	},
	{
		semesterId: 'sem-1',
		date: '2026-11-27',
		note: '   ',
		updatedAt: '2026-11-27T09:00:00.000Z'
	},
	{
		semesterId: 'sem-other',
		date: '2026-11-28',
		note: 'Other semester day note',
		updatedAt: '2026-11-28T09:00:00.000Z'
	}
];

function makeSlot(status: CalendarSlotItem['status']): CalendarSlotItem {
	return {
		scheduleId: 's-1',
		courseId: 'c-1',
		courseName: 'Operating Systems',
		courseColor: '#BAE6FD',
		courseIcon: 'cpu',
		date: '2026-11-23',
		scheduleType: 'REPEATING',
		startTime: '09:00:00',
		endTime: '10:00:00',
		status,
		note: null,
		recordUpdatedAt: null
	};
}

describe('notesView', () => {
	it('joins class notes with course/schedule/attendance newest-first and computes weekMondayIso', () => {
		const entries = buildNoteEntries(COURSES, RECORDS, NOTES);
		expect(entries).toHaveLength(3);

		expect(entries[0].id).toBe('s-1b:2026-11-26');
		expect(entries[0].slot.scheduleType).toBe('AD_HOC');
		expect(entries[0].slot.status).toBe('NO_DATA');
		expect(entries[0].weekMondayIso).toBe('2026-11-23');

		expect(entries[1].id).toBe('s-2:2026-11-24');
		expect(entries[1].slot.status).toBe('ABSENT');

		expect(entries[2].id).toBe('s-1:2026-11-23');
		expect(entries[2].note).toBe('Read chapter 4 on deadlocks');
		expect(entries[2].slot.status).toBe('ATTENDED');
	});

	it('builds day note entries for the active semester with matching day slots', () => {
		const entries = buildDayNoteEntries({
			semesterId: 'sem-1',
			dayNotes: DAY_NOTES,
			rawCourses: COURSES,
			records: RECORDS,
			notes: NOTES
		});
		expect(entries).toHaveLength(2);

		expect(entries[0]).toMatchObject({
			kind: 'day',
			id: 'day:sem-1:2026-11-29',
			date: '2026-11-29',
			note: 'Hackathon prep Sunday',
			weekMondayIso: '2026-11-23'
		});
		expect(entries[0].slots).toEqual([]);

		expect(entries[1]).toMatchObject({
			kind: 'day',
			id: 'day:sem-1:2026-11-26',
			date: '2026-11-26',
			note: 'College tech fest — afternoon classes moved',
			weekMondayIso: '2026-11-23'
		});
		expect(entries[1].slots.map((s) => s.scheduleId)).toEqual(['s-1b']);
		expect(entries[1].slots[0].note).toBe('Extra lab room CS-204');
	});

	it('merges class and day notes newest-first with day notes first on matching dates', () => {
		const all = buildAllNoteEntries({
			semesterId: 'sem-1',
			rawCourses: COURSES,
			records: RECORDS,
			notes: NOTES,
			dayNotes: DAY_NOTES
		});

		expect(all.map((e) => [e.kind, e.id])).toEqual([
			['day', 'day:sem-1:2026-11-29'],
			['day', 'day:sem-1:2026-11-26'],
			['class', 's-1b:2026-11-26'],
			['class', 's-2:2026-11-24'],
			['class', 's-1:2026-11-23']
		]);
	});

	it('summarizes course counts, filters by DAY/course/search/date/weekday, and groups by course', () => {
		const all = buildAllNoteEntries({
			semesterId: 'sem-1',
			rawCourses: COURSES,
			records: RECORDS,
			notes: NOTES,
			dayNotes: DAY_NOTES
		});

		expect(summarizeCoursesWithNotes(all, COURSES)).toEqual([
			{
				courseId: 'c-1',
				courseName: 'Operating Systems',
				courseColor: '#BAE6FD',
				courseIcon: 'cpu',
				count: 2
			},
			{
				courseId: 'c-2',
				courseName: 'Databases',
				courseColor: '#BBF7D0',
				courseIcon: 'database',
				count: 1
			}
		]);

		expect(filterNoteEntries(all, { filter: 'DAY' }).map((e) => e.id)).toEqual([
			'day:sem-1:2026-11-29',
			'day:sem-1:2026-11-26'
		]);
		expect(filterNoteEntries(all, { courseId: 'c-1' })).toHaveLength(2);
		expect(filterNoteEntries(all, { query: 'deadlock' }).map((e) => e.id)).toEqual([
			's-1:2026-11-23'
		]);
		expect(filterNoteEntries(all, { query: 'tech fest' }).map((e) => e.id)).toEqual([
			'day:sem-1:2026-11-26'
		]);
		expect(filterNoteEntries(all, { query: '24-11-2026' }).map((e) => e.id)).toEqual([
			's-2:2026-11-24'
		]);
		expect(filterNoteEntries(all, { query: 'thursday' }).map((e) => e.id)).toEqual([
			'day:sem-1:2026-11-26',
			's-1b:2026-11-26'
		]);
		expect(filterNoteEntries(all, { query: 'databases' }).map((e) => e.id)).toEqual([
			's-2:2026-11-24'
		]);

		const groups = groupNotesByCourse(all, COURSES);
		expect(groups.map((g) => [g.courseName, g.entries.length])).toEqual([
			['Operating Systems', 2],
			['Databases', 1]
		]);

		const dateGroups = groupNotesByDate(all);
		expect(
			dateGroups.map((g) => [g.date, g.entries.map((e) => e.id)])
		).toEqual([
			['2026-11-29', ['day:sem-1:2026-11-29']],
			['2026-11-26', ['day:sem-1:2026-11-26', 's-1b:2026-11-26']],
			['2026-11-24', ['s-2:2026-11-24']],
			['2026-11-23', ['s-1:2026-11-23']]
		]);
		expect(groupNotesByDate([])).toEqual([]);
	});

	it('maps slot and day display statuses to consistent badges', () => {
		expect(slotStatusBadge('ATTENDED').label).toBe('Present');
		expect(slotStatusBadge('ABSENT').label).toBe('Absent');
		expect(slotStatusBadge('OD').label).toBe('On Duty');
		expect(slotStatusBadge('CANCELLED').classes).toContain('striped-cancelled');
		expect(slotStatusBadge('NO_DATA').label).toBe('No Data');

		expect(dayStatusBadge([]).label).toBe('No classes');
		expect(dayStatusBadge([makeSlot('ATTENDED'), makeSlot('ATTENDED')]).label).toBe(
			'All Present'
		);
		expect(dayStatusBadge([makeSlot('ABSENT')]).label).toBe('All Absent');
		expect(dayStatusBadge([makeSlot('OD')]).label).toBe('All OD');
		expect(dayStatusBadge([makeSlot('CANCELLED')]).classes).toContain('striped-cancelled');
		expect(dayStatusBadge([makeSlot('ATTENDED'), makeSlot('NO_DATA')]).label).toBe('1/2 marked');
		expect(dayStatusBadge([makeSlot('NO_DATA'), makeSlot('NO_DATA')]).label).toBe('0/2 marked');
	});
});
