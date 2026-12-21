import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createClientActivitiesAdapter } from './client';
import { Activities } from './index';
import type { ActionSink } from './actionShared';
import { createDayActions } from './dayActions';
import { createSlotActions } from './slotActions';
import type {
	AttendanceRecordDTO,
	CalendarSlotItem,
	ClassNoteDTO,
	DayNoteDTO,
	RawCourseDTO,
	SemesterDTO,
	SharedCancellationDTO
} from '$lib/types';

vi.mock('$lib/api/client', () => ({
	addCompScheduleApi: vi.fn(async () => ({ ok: true })),
	applyHistoryStepApi: vi.fn(async () => ({ ok: true })),
	bulkMarkDayAttendanceApi: vi.fn(async () => ({ ok: true })),
	bulkUnmarkDayAttendanceApi: vi.fn(async () => ({ ok: true })),
	deleteClassNoteApi: vi.fn(async () => ({ ok: true })),
	deleteCompScheduleApi: vi.fn(async () => ({ ok: true })),
	deleteDayNoteApi: vi.fn(async () => ({ ok: true })),
	fetchSemesterDataApi: vi.fn(),
	markAttendanceApi: vi.fn(async () => ({ ok: true })),
	markHolidaysApi: vi.fn(async () => ({ ok: true })),
	recordActivityApi: vi.fn(async () => ({ ok: true })),
	rescheduleClassApi: vi.fn(async () => ({ ok: true })),
	saveClassNoteApi: vi.fn(async () => ({ ok: true })),
	saveDayNoteApi: vi.fn(async () => ({ ok: true })),
	unmarkAttendanceApi: vi.fn(async () => ({ ok: true }))
}));

import {
	bulkMarkDayAttendanceApi,
	markAttendanceApi,
	unmarkAttendanceApi
} from '$lib/api/client';

const USER = '11111111-1111-4111-8111-111111111111';
const SEM = '22222222-2222-4222-8222-222222222222';
const C_1 = '44444444-4444-4444-8444-444444444444';
const C_2 = '55555555-5555-4555-8555-555555555555';
const S_1 = '66666666-6666-4666-8666-666666666666';
const S_2 = '77777777-7777-4777-8777-777777777777';
const DATE = '2026-11-23';

function makeCourse(id: string, schedId: string, canEditShared: boolean): RawCourseDTO {
	return {
		id,
		semesterId: SEM,
		name: id === C_1 ? 'Math' : 'Physics',
		color: '#86EFAC',
		iconSvg: 'book-open',
		threshold: 75,
		odIsPresent: false,
		canEditShared,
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
		]
	};
}

function makeSlot(courseId: string, scheduleId: string, status: CalendarSlotItem['status'] = 'NO_DATA'): CalendarSlotItem {
	return {
		courseId,
		scheduleId,
		courseName: courseId === C_1 ? 'Math' : 'Physics',
		courseColor: '#86EFAC',
		courseIcon: 'book-open',
		date: DATE,
		scheduleType: 'REPEATING',
		startTime: '09:00',
		endTime: '10:00',
		status,
		note: null,
		recordUpdatedAt: null
	};
}

function createHarness(options: {
	semester: SemesterDTO;
	courses: RawCourseDTO[];
	records?: AttendanceRecordDTO[];
	sharedCancellations?: SharedCancellationDTO[];
}) {
	let semesters = [options.semester];
	let activeSemesterId: string | null = options.semester.id;
	let courses = options.courses;
	let records = options.records ?? [];
	let sharedCancellations = options.sharedCancellations ?? [];

	const adapter = createClientActivitiesAdapter({
		userId: USER,
		initialState: {
			semesters,
			activeSemesterId,
			courses,
			records,
			sharedCancellations,
			notes: [],
			dayNotes: []
		},
		onCommit: (next) => {
			semesters = next.semesters;
			activeSemesterId = next.activeSemesterId;
			courses = next.courses;
			records = next.records;
			sharedCancellations = next.sharedCancellations ?? [];
		},
		enqueueSave: (task) => {
			void task();
		}
	});
	adapter.clearAllHistory();

	const slotActions = createSlotActions(adapter, () => ({
		semesterId: activeSemesterId,
		activeSemester: semesters[0] ?? null,
		rawCourses: courses,
		records,
		sharedCancellations,
		notes: []
	}));

	const dayActions = createDayActions(adapter, () => ({
		semesterId: activeSemesterId,
		activeSemester: semesters[0] ?? null,
		rawCourses: courses,
		records,
		sharedCancellations,
		dayNotes: []
	}));

	return {
		adapter,
		slotActions,
		dayActions,
		getState: () => ({ records, sharedCancellations })
	};
}

describe('shared semester slot & day actions', () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	it('owner cancel writes a shared cancellation and restores previous personal record on undo', () => {
		const sem: SemesterDTO = {
			id: SEM,
			name: 'Shared Sem',
			startDate: '2026-08-01',
			endDate: '2026-12-15',
			isShared: true,
			isOwner: true
		};
		const prevRec: AttendanceRecordDTO = {
			courseId: C_1,
			scheduleId: S_1,
			date: DATE,
			status: 'ATTENDED',
			updatedAt: '2026-11-23T08:00:00.000Z'
		};
		const h = createHarness({
			semester: sem,
			courses: [makeCourse(C_1, S_1, true)],
			records: [prevRec]
		});

		h.slotActions.mark(makeSlot(C_1, S_1, 'ATTENDED'), 'CANCELLED');
		expect(h.getState().sharedCancellations).toHaveLength(1);
		expect(h.getState().records).toEqual([]);
		expect(markAttendanceApi).toHaveBeenCalledWith(
			expect.objectContaining({
				scheduleId: S_1,
				date: DATE,
				status: 'CANCELLED',
				isSharedCancellation: true
			})
		);

		h.adapter.stepFromStack('undo');
		expect(h.getState().sharedCancellations).toEqual([]);
		expect(h.getState().records).toEqual([prevRec]);
	});

	it('non-admin member cannot shared-cancel, override, or unmark a shared-cancelled slot, and bulkMark skips it', () => {
		const sem: SemesterDTO = {
			id: SEM,
			name: 'Shared Sem',
			startDate: '2026-08-01',
			endDate: '2026-12-15',
			isShared: true,
			isOwner: false,
			isAdmin: false
		};
		const shared: SharedCancellationDTO = {
			courseId: C_1,
			scheduleId: S_1,
			date: DATE,
			updatedAt: '2026-11-23T08:00:00.000Z'
		};
		const h = createHarness({
			semester: sem,
			courses: [makeCourse(C_1, S_1, false), makeCourse(C_2, S_2, false)],
			sharedCancellations: [shared]
		});

		// Shared cancellation is blocked for non-admin
		h.slotActions.mark(makeSlot(C_1, S_1, 'NO_DATA'), 'CANCELLED');
		// Overriding a shared cancellation with Present/Absent/OD or unmarking it is blocked
		h.slotActions.mark(makeSlot(C_1, S_1, 'CANCELLED'), 'ATTENDED');
		h.slotActions.mark(makeSlot(C_1, S_1, 'CANCELLED'), 'ABSENT');
		h.slotActions.mark(makeSlot(C_1, S_1, 'CANCELLED'), 'OD');
		h.slotActions.unmark(makeSlot(C_1, S_1, 'CANCELLED'));
		expect(markAttendanceApi).not.toHaveBeenCalled();
		expect(unmarkAttendanceApi).not.toHaveBeenCalled();
		expect(h.getState().records).toEqual([]);
		expect(h.getState().sharedCancellations).toEqual([shared]);

		// Day bulk mark skips locked shared-cancelled slot and marks only the other slot
		h.dayActions.bulkMark(DATE, [makeSlot(C_1, S_1, 'CANCELLED'), makeSlot(C_2, S_2, 'NO_DATA')], 'ATTENDED');
		expect(h.getState().records.map((r) => `${r.scheduleId}:${r.status}`)).toEqual([`${S_2}:ATTENDED`]);
		expect(bulkMarkDayAttendanceApi).toHaveBeenCalledWith(
			expect.objectContaining({
				scheduleIds: [S_2],
				status: 'ATTENDED'
			})
		);
	});

	it('owner unmark of a shared cancellation removes it for everyone', () => {
		const sem: SemesterDTO = {
			id: SEM,
			name: 'Shared Sem',
			startDate: '2026-08-01',
			endDate: '2026-12-15',
			isShared: true,
			isOwner: true
		};
		const h = createHarness({
			semester: sem,
			courses: [makeCourse(C_1, S_1, true)],
			sharedCancellations: [
				{
					courseId: C_1,
					scheduleId: S_1,
					date: DATE,
					updatedAt: '2026-11-23T08:00:00.000Z'
				}
			]
		});

		h.slotActions.unmark(makeSlot(C_1, S_1, 'CANCELLED'));
		expect(h.getState().sharedCancellations).toEqual([]);
		expect(unmarkAttendanceApi).toHaveBeenCalledWith(
			expect.objectContaining({ scheduleId: S_1, date: DATE, uncancelShared: true })
		);
	});

	it('admin day All Cancelled only targets allowed courses', () => {
		const sem: SemesterDTO = {
			id: SEM,
			name: 'Shared Sem',
			startDate: '2026-08-01',
			endDate: '2026-12-15',
			isShared: true,
			isOwner: false,
			isAdmin: true,
			allowedCourseIds: [C_1]
		};
		const h = createHarness({
			semester: sem,
			courses: [makeCourse(C_1, S_1, true), makeCourse(C_2, S_2, false)]
		});

		h.dayActions.bulkMark(DATE, [makeSlot(C_1, S_1), makeSlot(C_2, S_2)], 'CANCELLED');
		expect(h.getState().sharedCancellations.map((sc) => sc.scheduleId)).toEqual([S_1]);
		expect(bulkMarkDayAttendanceApi).toHaveBeenCalledWith(
			expect.objectContaining({
				scheduleIds: [S_1],
				status: 'CANCELLED',
				isSharedCancellation: true
			})
		);
	});

	it('admin marking Present on a shared-cancelled slot automatically uncancels it for everyone and restores on undo', () => {
		const sem: SemesterDTO = {
			id: SEM,
			name: 'Shared Sem',
			startDate: '2026-08-01',
			endDate: '2026-12-15',
			isShared: true,
			isOwner: false,
			isAdmin: true,
			allowedCourseIds: [C_1]
		};
		const shared: SharedCancellationDTO = {
			courseId: C_1,
			scheduleId: S_1,
			date: DATE,
			updatedAt: '2026-11-23T08:00:00.000Z'
		};
		const h = createHarness({
			semester: sem,
			courses: [makeCourse(C_1, S_1, true), makeCourse(C_2, S_2, false)],
			sharedCancellations: [shared]
		});

		h.slotActions.mark(makeSlot(C_1, S_1, 'CANCELLED'), 'ATTENDED');
		expect(h.getState().sharedCancellations).toEqual([]);
		expect(h.getState().records.map((r) => `${r.scheduleId}:${r.status}`)).toEqual([
			`${S_1}:ATTENDED`
		]);

		// Unmarking once clears to NO_DATA (does not fall back to CANCELLED)
		h.slotActions.unmark(makeSlot(C_1, S_1, 'ATTENDED'));
		expect(h.getState().records).toEqual([]);
		expect(h.getState().sharedCancellations).toEqual([]);

		// Undo unmark -> ATTENDED; undo mark -> restores shared cancellation
		h.adapter.stepFromStack('undo');
		expect(h.getState().records.map((r) => `${r.scheduleId}:${r.status}`)).toEqual([
			`${S_1}:ATTENDED`
		]);
		h.adapter.stepFromStack('undo');
		expect(h.getState().records).toEqual([]);
		expect(h.getState().sharedCancellations).toEqual([shared]);

		// Admin day bulk All Present also automatically uncancels shared-cancelled allowed slots
		h.dayActions.bulkMark(DATE, [makeSlot(C_1, S_1, 'CANCELLED')], 'ATTENDED');
		expect(h.getState().sharedCancellations).toEqual([]);
		expect(h.getState().records.map((r) => `${r.scheduleId}:${r.status}`)).toEqual([
			`${S_1}:ATTENDED`
		]);
		h.adapter.stepFromStack('undo');
		expect(h.getState().sharedCancellations).toEqual([shared]);
		expect(h.getState().records).toEqual([]);
	});

	it('inactive snapshot sink reuses slot/day shared-cancellation guards and omits activity payloads', () => {
		const sem: SemesterDTO = {
			id: SEM,
			name: 'Shared Inactive',
			startDate: '2026-08-01',
			endDate: '2026-12-15',
			isShared: true,
			isOwner: true
		};
		const prevRec: AttendanceRecordDTO = {
			courseId: C_1,
			scheduleId: S_1,
			date: DATE,
			status: 'ATTENDED',
			updatedAt: '2026-11-23T08:00:00.000Z'
		};
		let snapshot: {
			rawCourses: RawCourseDTO[];
			records: AttendanceRecordDTO[];
			sharedCancellations: SharedCancellationDTO[];
			notes: ClassNoteDTO[];
			dayNotes: DayNoteDTO[];
		} = {
			rawCourses: [makeCourse(C_1, S_1, true), makeCourse(C_2, S_2, false)],
			records: [prevRec],
			sharedCancellations: [],
			notes: [],
			dayNotes: []
		};
		const sink: ActionSink = {
			includeActivity: false,
			applyForward(activity, persist) {
				const next = Activities.apply(
					{
						semesters: [sem],
						activeSemesterId: SEM,
						courses: snapshot.rawCourses,
						records: snapshot.records,
						sharedCancellations: snapshot.sharedCancellations,
						notes: snapshot.notes,
						dayNotes: snapshot.dayNotes
					},
					activity,
					'redo',
					'00000000-0000-4000-8000-000000000001'
				);
				snapshot = {
					rawCourses: next.courses,
					records: next.records,
					sharedCancellations: next.sharedCancellations ?? [],
					notes: next.notes ?? [],
					dayNotes: next.dayNotes ?? []
				};
				void persist();
			}
		};
		const slotActions = createSlotActions(sink, () => ({
			semesterId: SEM,
			activeSemester: sem,
			rawCourses: snapshot.rawCourses,
			records: snapshot.records,
			sharedCancellations: snapshot.sharedCancellations ?? [],
			notes: snapshot.notes
		}));
		const dayActions = createDayActions(sink, () => ({
			semesterId: SEM,
			activeSemester: sem,
			rawCourses: snapshot.rawCourses,
			records: snapshot.records,
			sharedCancellations: snapshot.sharedCancellations ?? [],
			dayNotes: snapshot.dayNotes
		}));

		slotActions.mark(makeSlot(C_1, S_1, 'ATTENDED'), 'CANCELLED');
		expect(snapshot.sharedCancellations).toHaveLength(1);
		expect(snapshot.records).toEqual([]);
		expect(markAttendanceApi).toHaveBeenCalledWith({
			scheduleId: S_1,
			date: DATE,
			status: 'CANCELLED',
			isSharedCancellation: true
		});

		// Owner unmark clears the shared cancellation without sending an activity payload
		slotActions.unmark(makeSlot(C_1, S_1, 'CANCELLED'));
		expect(snapshot.sharedCancellations).toEqual([]);
		expect(unmarkAttendanceApi).toHaveBeenCalledWith({
			scheduleId: S_1,
			date: DATE,
			uncancelShared: true
		});

		// Day bulk cancel skips courses where canEditShared is false
		dayActions.bulkMark(DATE, [makeSlot(C_1, S_1), makeSlot(C_2, S_2)], 'CANCELLED');
		expect(snapshot.sharedCancellations?.map((sc) => sc.scheduleId)).toEqual([S_1]);
		expect(bulkMarkDayAttendanceApi).toHaveBeenCalledWith({
			semesterId: SEM,
			date: DATE,
			scheduleIds: [S_1],
			status: 'CANCELLED',
			isSharedCancellation: true
		});
	});
});
