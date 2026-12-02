import {
	deleteClassNoteApi,
	deleteCompScheduleApi,
	markAttendanceApi,
	rescheduleClassApi,
	saveClassNoteApi,
	unmarkAttendanceApi
} from '$lib/api/client';
import { enqueueDbSave } from '$lib/stores/saveStatus';
import type {
	AttendanceRecordDTO,
	CalendarSlotItem,
	ClassNoteDTO,
	RawCourseDTO,
	ScheduleSlotDTO
} from '$lib/types';
import type { UndoableActivity } from '$lib/types/history';
import type { AttendanceStatus } from '$lib/utils/calculations';
import type { ClientActivitiesAdapter } from './client';
import { attendanceSaveKey, noteSaveKey, scheduleSaveKey } from './key';

export interface SlotActionState {
	semesterId: string | null;
	rawCourses: RawCourseDTO[];
	records: AttendanceRecordDTO[];
	notes: ClassNoteDTO[];
}

export function createSlotActions(
	activities: ClientActivitiesAdapter,
	getState: () => SlotActionState
) {
	function mark(slot: CalendarSlotItem, status: AttendanceStatus) {
		const { semesterId, records } = getState();
		if (!semesterId) return;
		const prev =
			records.find((r) => r.scheduleId === slot.scheduleId && r.date === slot.date) ?? null;
		const nextRecord: AttendanceRecordDTO = {
			courseId: slot.courseId,
			scheduleId: slot.scheduleId,
			date: slot.date,
			status,
			updatedAt: new Date().toISOString()
		};

		const activity: UndoableActivity = {
			id: crypto.randomUUID(),
			type: 'ATTENDANCE',
			semesterId,
			courseId: slot.courseId,
			scheduleId: slot.scheduleId,
			date: slot.date,
			before: prev,
			after: nextRecord
		};

		activities.applyForward(
			activity,
			() =>
				markAttendanceApi({
					scheduleId: slot.scheduleId,
					date: slot.date,
					status,
					activity
				}),
			{ recordedByPersist: true }
		);
	}

	function unmark(slot: CalendarSlotItem) {
		const { semesterId, records } = getState();
		if (!semesterId) return;
		const prev =
			records.find((r) => r.scheduleId === slot.scheduleId && r.date === slot.date) ?? null;
		if (!prev) return;

		const activity: UndoableActivity = {
			id: crypto.randomUUID(),
			type: 'ATTENDANCE',
			semesterId,
			courseId: slot.courseId,
			scheduleId: slot.scheduleId,
			date: slot.date,
			before: prev,
			after: null
		};

		activities.applyForward(
			activity,
			() =>
				unmarkAttendanceApi({
					scheduleId: slot.scheduleId,
					date: slot.date,
					activity
				}),
			{ recordedByPersist: true }
		);
	}

	function saveNote(slot: CalendarSlotItem, rawNote: string) {
		const { semesterId, notes } = getState();
		if (!semesterId) return;
		const trimmed = rawNote.trim();
		const prev =
			notes.find((n) => n.scheduleId === slot.scheduleId && n.date === slot.date) ?? null;
		const prevText = prev?.note.trim() ?? '';
		if (trimmed === prevText) return;

		const nextNote: ClassNoteDTO | null = trimmed
			? {
					courseId: slot.courseId,
					scheduleId: slot.scheduleId,
					date: slot.date,
					note: trimmed,
					updatedAt: new Date().toISOString()
				}
			: null;

		const activity: UndoableActivity = {
			id: crypto.randomUUID(),
			type: 'CLASS_NOTE',
			semesterId,
			courseId: slot.courseId,
			scheduleId: slot.scheduleId,
			date: slot.date,
			before: prev,
			after: nextNote
		};

		activities.applyForward(
			activity,
			() =>
				nextNote
					? saveClassNoteApi({
							scheduleId: slot.scheduleId,
							date: slot.date,
							note: nextNote.note,
							activity
						})
					: deleteClassNoteApi({
							scheduleId: slot.scheduleId,
							date: slot.date,
							activity
						}),
			{ recordedByPersist: true }
		);
	}

	function reschedule(slot: CalendarSlotItem, targetDate: string) {
		const { semesterId, records } = getState();
		if (!semesterId) return;
		const compScheduleId = crypto.randomUUID();
		const prev =
			records.find((r) => r.scheduleId === slot.scheduleId && r.date === slot.date) ?? null;
		const cancelledAfter: AttendanceRecordDTO = {
			courseId: slot.courseId,
			scheduleId: slot.scheduleId,
			date: slot.date,
			status: 'CANCELLED',
			updatedAt: new Date().toISOString()
		};
		const compSchedule: ScheduleSlotDTO = {
			id: compScheduleId,
			courseId: slot.courseId,
			scheduleType: 'AD_HOC',
			day: null,
			specificDate: targetDate,
			startTime: slot.startTime,
			endTime: slot.endTime
		};

		const activity: UndoableActivity = {
			id: crypto.randomUUID(),
			type: 'RESCHEDULE',
			semesterId,
			cancelledBefore: prev,
			cancelledAfter,
			compSchedule
		};

		activities.applyForward(
			activity,
			() =>
				rescheduleClassApi({
					compScheduleId,
					scheduleId: slot.scheduleId,
					sourceDate: slot.date,
					targetDate,
					startTime: slot.startTime,
					endTime: slot.endTime,
					activity
				}),
			{ recordedByPersist: true }
		);
	}

	function deleteComp(scheduleId: string) {
		const { semesterId, rawCourses, records, notes } = getState();
		if (!semesterId) return;
		const foundSchedule =
			rawCourses.flatMap((c) => c.schedules).find((s) => s.id === scheduleId) ?? null;
		const droppedRecords = records.filter((r) => r.scheduleId === scheduleId);
		const droppedNotes = notes.filter((n) => n.scheduleId === scheduleId);

		if (foundSchedule) {
			const activity: UndoableActivity = {
				id: crypto.randomUUID(),
				type: 'COMP_DELETE',
				semesterId,
				schedule: foundSchedule,
				records: droppedRecords,
				notes: droppedNotes
			};
			activities.applyForward(
				activity,
				() => deleteCompScheduleApi(scheduleId, activity),
				{ recordedByPersist: true }
			);
		} else {
			enqueueDbSave(
				() => deleteCompScheduleApi(scheduleId),
				[
					scheduleSaveKey(scheduleId),
					...droppedRecords.map((r) => attendanceSaveKey(r.scheduleId, r.date)),
					...droppedNotes.map((n) => noteSaveKey(n.scheduleId, n.date))
				]
			);
		}
	}

	return {
		mark,
		unmark,
		saveNote,
		reschedule,
		deleteComp
	};
}
