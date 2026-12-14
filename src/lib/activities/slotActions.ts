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
	ScheduleSlotDTO,
	SemesterDTO,
	SharedCancellationDTO
} from '$lib/types';
import type { UndoableActivity } from '$lib/types/history';
import type { AttendanceStatus } from '$lib/utils/calculations';
import { resolveSlotCancellation, type ActionSink } from './actionShared';
import { attendanceSaveKey, noteSaveKey, scheduleSaveKey } from './key';

export interface SlotActionState {
	semesterId: string | null;
	activeSemester?: SemesterDTO | null;
	rawCourses: RawCourseDTO[];
	records: AttendanceRecordDTO[];
	sharedCancellations?: SharedCancellationDTO[];
	notes: ClassNoteDTO[];
}

export function createSlotActions(
	activities: ActionSink,
	getState: () => SlotActionState
) {
	const includeActivity = activities.includeActivity !== false;
	const withActivity = <T extends object>(payload: T, activity: UndoableActivity) =>
		includeActivity ? { ...payload, activity } : payload;

	function resolve(slot: Pick<CalendarSlotItem, 'courseId' | 'scheduleId' | 'date'>) {
		const { activeSemester = null, rawCourses, records, sharedCancellations = [] } = getState();
		return resolveSlotCancellation({
			semester: activeSemester,
			rawCourses,
			records,
			sharedCancellations,
			courseId: slot.courseId,
			scheduleId: slot.scheduleId,
			date: slot.date
		});
	}

	function mark(slot: CalendarSlotItem, status: AttendanceStatus) {
		const { semesterId } = getState();
		if (!semesterId) return;
		const resolved = resolve(slot);
		const nowIso = new Date().toISOString();

		if (resolved.isSharedSem && status === 'CANCELLED') {
			if (!resolved.canEditShared) return;
			if (resolved.prevShared && !resolved.prevPersonal) return;

			const nextShared: SharedCancellationDTO = {
				courseId: slot.courseId,
				scheduleId: slot.scheduleId,
				date: slot.date,
				updatedAt: nowIso
			};
			const activity: UndoableActivity = {
				id: crypto.randomUUID(),
				type: 'ATTENDANCE',
				semesterId,
				courseId: slot.courseId,
				scheduleId: slot.scheduleId,
				date: slot.date,
				before: resolved.prevPersonal,
				after: null,
				isSharedCancellation: true,
				sharedBefore: resolved.prevShared,
				sharedAfter: nextShared
			};
			activities.applyForward(
				activity,
				() =>
					markAttendanceApi(
						withActivity(
							{
								scheduleId: slot.scheduleId,
								date: slot.date,
								status: 'CANCELLED',
								isSharedCancellation: true
							},
							activity
						)
					),
				{ recordedByPersist: includeActivity }
			);
			return;
		}

		if (resolved.isLocked) return;

		const prevShared = resolved.isSharedSem && resolved.canEditShared ? resolved.prevShared : null;
		const nextRecord: AttendanceRecordDTO = {
			courseId: slot.courseId,
			scheduleId: slot.scheduleId,
			date: slot.date,
			status,
			updatedAt: nowIso
		};

		const activity: UndoableActivity = {
			id: crypto.randomUUID(),
			type: 'ATTENDANCE',
			semesterId,
			courseId: slot.courseId,
			scheduleId: slot.scheduleId,
			date: slot.date,
			before: resolved.prevPersonal,
			after: nextRecord,
			...(prevShared
				? {
						isSharedCancellation: true,
						sharedBefore: prevShared,
						sharedAfter: null
					}
				: {})
		};

		activities.applyForward(
			activity,
			() =>
				markAttendanceApi(
					withActivity(
						{
							scheduleId: slot.scheduleId,
							date: slot.date,
							status
						},
						activity
					)
				),
			{ recordedByPersist: includeActivity }
		);
	}

	function unmark(slot: CalendarSlotItem) {
		const { semesterId } = getState();
		if (!semesterId) return;
		const resolved = resolve(slot);

		if (!resolved.isSharedSem) {
			if (!resolved.prevPersonal) return;
			const activity: UndoableActivity = {
				id: crypto.randomUUID(),
				type: 'ATTENDANCE',
				semesterId,
				courseId: slot.courseId,
				scheduleId: slot.scheduleId,
				date: slot.date,
				before: resolved.prevPersonal,
				after: null
			};

			activities.applyForward(
				activity,
				() =>
					unmarkAttendanceApi(
						withActivity(
							{
								scheduleId: slot.scheduleId,
								date: slot.date
							},
							activity
						)
					),
				{ recordedByPersist: includeActivity }
			);
			return;
		}

		if (resolved.isLocked) return;

		if (resolved.prevPersonal && !resolved.prevPersonal.clearedOverride) {
			const shouldUncancelShared = Boolean(resolved.prevShared && resolved.canEditShared);
			const activity: UndoableActivity = {
				id: crypto.randomUUID(),
				type: 'ATTENDANCE',
				semesterId,
				courseId: slot.courseId,
				scheduleId: slot.scheduleId,
				date: slot.date,
				before: resolved.prevPersonal,
				after: null,
				...(shouldUncancelShared
					? {
							isSharedCancellation: true,
							sharedBefore: resolved.prevShared,
							sharedAfter: null
						}
					: {})
			};
			activities.applyForward(
				activity,
				() =>
					unmarkAttendanceApi(
						withActivity(
							{
								scheduleId: slot.scheduleId,
								date: slot.date,
								...(shouldUncancelShared ? { uncancelShared: true } : {})
							},
							activity
						)
					),
				{ recordedByPersist: includeActivity }
			);
			return;
		}

		if (!resolved.prevShared || !resolved.canEditShared) return;

		const activity: UndoableActivity = {
			id: crypto.randomUUID(),
			type: 'ATTENDANCE',
			semesterId,
			courseId: slot.courseId,
			scheduleId: slot.scheduleId,
			date: slot.date,
			before: resolved.prevPersonal,
			after: null,
			isSharedCancellation: true,
			sharedBefore: resolved.prevShared,
			sharedAfter: null
		};
		activities.applyForward(
			activity,
			() =>
				unmarkAttendanceApi(
					withActivity(
						{
							scheduleId: slot.scheduleId,
							date: slot.date,
							uncancelShared: true
						},
						activity
					)
				),
			{ recordedByPersist: includeActivity }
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
					? saveClassNoteApi(
							withActivity(
								{
									scheduleId: slot.scheduleId,
									date: slot.date,
									note: nextNote.note
								},
								activity
							)
						)
					: deleteClassNoteApi(
							withActivity(
								{
									scheduleId: slot.scheduleId,
									date: slot.date
								},
								activity
							)
						),
			{ recordedByPersist: includeActivity }
		);
	}

	function reschedule(slot: CalendarSlotItem, targetDate: string) {
		const { semesterId } = getState();
		if (!semesterId) return;
		const resolved = resolve(slot);
		if (resolved.isSharedSem && !resolved.canEditShared) return;

		const compScheduleId = crypto.randomUUID();
		const nowIso = new Date().toISOString();
		const cancelledAfter: AttendanceRecordDTO = {
			courseId: slot.courseId,
			scheduleId: slot.scheduleId,
			date: slot.date,
			status: 'CANCELLED',
			updatedAt: nowIso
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
			cancelledBefore: resolved.prevPersonal,
			cancelledAfter,
			...(resolved.isSharedSem
				? {
						isSharedCancellation: true,
						sharedBefore: resolved.prevShared,
						sharedAfter: {
							courseId: slot.courseId,
							scheduleId: slot.scheduleId,
							date: slot.date,
							updatedAt: nowIso
						}
					}
				: {}),
			compSchedule
		};

		activities.applyForward(
			activity,
			() =>
				rescheduleClassApi(
					withActivity(
						{
							compScheduleId,
							scheduleId: slot.scheduleId,
							sourceDate: slot.date,
							targetDate,
							startTime: slot.startTime,
							endTime: slot.endTime,
							...(resolved.isSharedSem ? { isSharedCancellation: true } : {})
						},
						activity
					)
				),
			{ recordedByPersist: includeActivity }
		);
	}

	function deleteComp(scheduleId: string) {
		const { semesterId, rawCourses, records, notes } = getState();
		if (!semesterId) return;
		const foundSchedule =
			rawCourses.flatMap((c) => c.schedules).find((s) => s.id === scheduleId) ?? null;
		if (foundSchedule) {
			const resolved = resolve({
				courseId: foundSchedule.courseId,
				scheduleId: foundSchedule.id,
				date: foundSchedule.specificDate ?? ''
			});
			if (resolved.isSharedSem && !resolved.canEditShared) return;
		}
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
				() => deleteCompScheduleApi(scheduleId, includeActivity ? activity : undefined),
				{ recordedByPersist: includeActivity }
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
