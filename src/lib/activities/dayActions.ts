import {
	bulkMarkDayAttendanceApi,
	bulkUnmarkDayAttendanceApi,
	deleteDayNoteApi,
	saveDayNoteApi
} from '$lib/api/client';
import type {
	AttendanceRecordDTO,
	CalendarSlotItem,
	DayNoteDTO
} from '$lib/types';
import type { UndoableActivity } from '$lib/types/history';
import type { AttendanceStatus } from '$lib/utils/calculations';
import type { ClientActivitiesAdapter } from './client';

export interface DayActionState {
	semesterId: string | null;
	records: AttendanceRecordDTO[];
	dayNotes: DayNoteDTO[];
}

export function createDayActions(
	activities: ClientActivitiesAdapter,
	getState: () => DayActionState
) {
	function bulkMark(date: string, slots: CalendarSlotItem[], status: AttendanceStatus) {
		const { semesterId, records } = getState();
		if (!semesterId || slots.length === 0) return;

		const targetSlots = slots.filter((slot) => slot.status !== status);
		if (targetSlots.length === 0) return;

		const nowIso = new Date().toISOString();
		const changes = targetSlots.map((slot) => {
			const before =
				records.find((r) => r.scheduleId === slot.scheduleId && r.date === slot.date) ??
				null;
			const after: AttendanceRecordDTO = {
				courseId: slot.courseId,
				scheduleId: slot.scheduleId,
				date: slot.date,
				status,
				updatedAt: nowIso
			};
			return {
				courseId: slot.courseId,
				scheduleId: slot.scheduleId,
				date: slot.date,
				before,
				after
			};
		});

		const activity: UndoableActivity = {
			id: crypto.randomUUID(),
			type: 'DAY_BULK_ATTENDANCE',
			semesterId,
			date,
			changes
		};

		activities.applyForward(
			activity,
			() =>
				bulkMarkDayAttendanceApi({
					semesterId,
					date,
					scheduleIds: targetSlots.map((s) => s.scheduleId),
					status,
					activity
				}),
			{ recordedByPersist: true }
		);
	}

	function bulkUnmark(date: string, slots: CalendarSlotItem[]) {
		const { semesterId, records } = getState();
		if (!semesterId || slots.length === 0) return;

		const changes: Extract<UndoableActivity, { type: 'DAY_BULK_ATTENDANCE' }>['changes'] = [];
		for (const slot of slots) {
			const before =
				records.find((r) => r.scheduleId === slot.scheduleId && r.date === slot.date) ??
				null;
			if (!before) continue;
			changes.push({
				courseId: slot.courseId,
				scheduleId: slot.scheduleId,
				date: slot.date,
				before,
				after: null
			});
		}
		if (changes.length === 0) return;

		const activity: UndoableActivity = {
			id: crypto.randomUUID(),
			type: 'DAY_BULK_ATTENDANCE',
			semesterId,
			date,
			changes
		};

		activities.applyForward(
			activity,
			() =>
				bulkUnmarkDayAttendanceApi({
					semesterId,
					date,
					scheduleIds: changes.map((c) => c.scheduleId),
					activity
				}),
			{ recordedByPersist: true }
		);
	}

	function saveNote(date: string, rawNote: string) {
		const { semesterId, dayNotes } = getState();
		if (!semesterId) return;
		const trimmed = rawNote.trim();
		const prev =
			dayNotes.find((n) => n.semesterId === semesterId && n.date === date) ?? null;
		const prevText = prev?.note.trim() ?? '';
		if (trimmed === prevText) return;

		const nextNote: DayNoteDTO | null = trimmed
			? {
					semesterId,
					date,
					note: trimmed,
					updatedAt: new Date().toISOString()
				}
			: null;

		const activity: UndoableActivity = {
			id: crypto.randomUUID(),
			type: 'DAY_NOTE',
			semesterId,
			date,
			before: prev,
			after: nextNote
		};

		activities.applyForward(
			activity,
			() =>
				nextNote
					? saveDayNoteApi({
							semesterId,
							date,
							note: nextNote.note,
							activity
						})
					: deleteDayNoteApi({
							semesterId,
							date,
							activity
						}),
			{ recordedByPersist: true }
		);
	}

	return {
		bulkMark,
		bulkUnmark,
		saveNote
	};
}
