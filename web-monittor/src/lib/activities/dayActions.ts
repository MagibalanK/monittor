import {
	bulkMarkDayAttendanceApi,
	bulkUnmarkDayAttendanceApi,
	deleteDayNoteApi,
	markHolidaysApi,
	saveDayNoteApi
} from '$lib/api/client';
import type {
	AttendanceRecordDTO,
	CalendarSlotItem,
	DayNoteDTO,
	RawCourseDTO,
	SemesterDTO,
	SharedCancellationDTO
} from '$lib/types';
import type { UndoableActivity } from '$lib/types/history';
import type { AttendanceStatus } from '$lib/utils/calculations';
import type { HolidayTarget } from '$lib/utils/holidays';
import { resolveSlotCancellation, type ActionSink } from './actionShared';

export interface DayActionState {
	semesterId: string | null;
	activeSemester?: SemesterDTO | null;
	rawCourses?: RawCourseDTO[];
	records: AttendanceRecordDTO[];
	sharedCancellations?: SharedCancellationDTO[];
	dayNotes: DayNoteDTO[];
}

export function createDayActions(
	activities: ActionSink,
	getState: () => DayActionState
) {
	const includeActivity = activities.includeActivity !== false;
	const withActivity = <T extends object>(payload: T, activity: UndoableActivity) =>
		includeActivity ? { ...payload, activity } : payload;

	function resolve(slot: Pick<CalendarSlotItem, 'courseId' | 'scheduleId' | 'date'>) {
		const {
			activeSemester = null,
			rawCourses = [],
			records,
			sharedCancellations = []
		} = getState();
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

	function bulkMark(date: string, slots: CalendarSlotItem[], status: AttendanceStatus) {
		const { semesterId, activeSemester = null } = getState();
		if (!semesterId || slots.length === 0) return;

		const isSharedCancel = Boolean(activeSemester?.isShared && status === 'CANCELLED');
		const nowIso = new Date().toISOString();

		if (isSharedCancel) {
			const targets = slots
				.map((slot) => ({ slot, resolved: resolve(slot) }))
				.filter(
					({ resolved }) =>
						resolved.canEditShared && !(resolved.prevShared && !resolved.prevPersonal)
				);
			if (targets.length === 0) return;

			const changes = targets.map(({ slot, resolved }) => ({
				courseId: slot.courseId,
				scheduleId: slot.scheduleId,
				date: slot.date,
				before: resolved.prevPersonal,
				after: null,
				sharedBefore: resolved.prevShared,
				sharedAfter: {
					courseId: slot.courseId,
					scheduleId: slot.scheduleId,
					date: slot.date,
					updatedAt: nowIso
				}
			}));

			const activity: UndoableActivity = {
				id: crypto.randomUUID(),
				type: 'DAY_BULK_ATTENDANCE',
				semesterId,
				date,
				isSharedCancellation: true,
				changes
			};

			activities.applyForward(
				activity,
				() =>
					bulkMarkDayAttendanceApi(
						withActivity(
							{
								semesterId,
								date,
								scheduleIds: targets.map(({ slot }) => slot.scheduleId),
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

		const targets = slots
			.filter((slot) => slot.status !== status)
			.map((slot) => ({ slot, resolved: resolve(slot) }))
			.filter(({ resolved }) => !resolved.isLocked);
		if (targets.length === 0) return;

		let hasSharedUncancel = false;
		const changes = targets.map(({ slot, resolved }) => {
			const after: AttendanceRecordDTO = {
				courseId: slot.courseId,
				scheduleId: slot.scheduleId,
				date: slot.date,
				status,
				updatedAt: nowIso
			};
			const prevShared =
				resolved.isSharedSem && resolved.canEditShared ? resolved.prevShared : null;
			if (prevShared) hasSharedUncancel = true;
			return {
				courseId: slot.courseId,
				scheduleId: slot.scheduleId,
				date: slot.date,
				before: resolved.prevPersonal,
				after,
				...(prevShared ? { sharedBefore: prevShared, sharedAfter: null } : {})
			};
		});

		const activity: UndoableActivity = {
			id: crypto.randomUUID(),
			type: 'DAY_BULK_ATTENDANCE',
			semesterId,
			date,
			...(hasSharedUncancel ? { isSharedCancellation: true } : {}),
			changes
		};

		activities.applyForward(
			activity,
			() =>
				bulkMarkDayAttendanceApi(
					withActivity(
						{
							semesterId,
							date,
							scheduleIds: targets.map(({ slot }) => slot.scheduleId),
							status
						},
						activity
					)
				),
			{ recordedByPersist: includeActivity }
		);
	}

	function bulkUnmark(date: string, slots: CalendarSlotItem[]) {
		const { semesterId } = getState();
		if (!semesterId || slots.length === 0) return;

		const changes: Extract<UndoableActivity, { type: 'DAY_BULK_ATTENDANCE' }>['changes'] = [];
		for (const slot of slots) {
			const resolved = resolve(slot);
			if (resolved.isLocked) continue;
			if (!resolved.prevPersonal || resolved.prevPersonal.clearedOverride) continue;
			changes.push({
				courseId: slot.courseId,
				scheduleId: slot.scheduleId,
				date: slot.date,
				before: resolved.prevPersonal,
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
				bulkUnmarkDayAttendanceApi(
					withActivity(
						{
							semesterId,
							date,
							scheduleIds: changes.map((c) => c.scheduleId)
						},
						activity
					)
				),
			{ recordedByPersist: includeActivity }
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
					? saveDayNoteApi(
							withActivity(
								{
									semesterId,
									date,
									note: nextNote.note
								},
								activity
							)
						)
					: deleteDayNoteApi(
							withActivity(
								{
									semesterId,
									date
								},
								activity
							)
						),
			{ recordedByPersist: includeActivity }
		);
	}

	function markHolidays(payload: {
		startDate: string;
		endDate: string;
		targets: readonly HolidayTarget[];
	}): number {
		const {
			semesterId,
			activeSemester = null,
			records,
			sharedCancellations = []
		} = getState();
		if (!semesterId || payload.targets.length === 0) return 0;

		const isSharedSem = Boolean(activeSemester?.isShared);
		const nowIso = new Date().toISOString();
		const recordByKey = new Map(records.map((r) => [`${r.scheduleId}:${r.date}`, r]));
		const sharedKeys = new Set(sharedCancellations.map((sc) => `${sc.scheduleId}:${sc.date}`));
		const changes: Extract<UndoableActivity, { type: 'HOLIDAYS' }>['changes'] = [];

		for (const target of payload.targets) {
			const key = `${target.scheduleId}:${target.date}`;
			const before = recordByKey.get(key) ?? null;
			const alreadySharedCancelled = isSharedSem
				? Boolean(target.alreadySharedCancelled || sharedKeys.has(key))
				: false;
			if (isSharedSem) {
				if (alreadySharedCancelled && !before) continue;
			} else if (before?.status === 'CANCELLED' && !before.clearedOverride) {
				continue;
			}
			changes.push({
				courseId: target.courseId,
				scheduleId: target.scheduleId,
				date: target.date,
				before,
				...(isSharedSem ? { alreadySharedCancelled } : {}),
				after: {
					courseId: target.courseId,
					scheduleId: target.scheduleId,
					date: target.date,
					status: 'CANCELLED',
					updatedAt: nowIso
				}
			});
		}
		if (changes.length === 0) return 0;

		const activity: UndoableActivity = {
			id: crypto.randomUUID(),
			type: 'HOLIDAYS',
			semesterId,
			startDate: payload.startDate,
			endDate: payload.endDate,
			...(isSharedSem ? { isSharedCancellation: true } : {}),
			changes
		};

		activities.applyForward(
			activity,
			() =>
				markHolidaysApi(
					withActivity(
						{
							semesterId,
							entries: changes.map((c) => ({ scheduleId: c.scheduleId, date: c.date })),
							...(isSharedSem ? { isSharedCancellation: true } : {})
						},
						activity
					)
				),
			{ recordedByPersist: includeActivity }
		);
		return changes.length;
	}

	return {
		bulkMark,
		bulkUnmark,
		markHolidays,
		saveNote
	};
}
