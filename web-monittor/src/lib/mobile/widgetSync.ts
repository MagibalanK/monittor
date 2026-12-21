import { syncNativeTodayWidget } from '$lib/mobile/autoAttendance';
import { isNativeAndroid } from '$lib/mobile/platform';
import { DEFAULT_COURSE_COLOR } from '$lib/theme';
import type {
	CalendarSlotItem,
	RawCourseDTO,
	SemesterDTO,
	SharedCancellationDTO
} from '$lib/types';
import {
	canEditCourseShared,
	isSharedCancellationLocked
} from '$lib/utils/sharedSemester';

export type TodayWidgetStatus = 'ATTENDED' | 'ABSENT' | 'OD' | 'CANCELLED' | 'UNMARKED';

export interface TodayWidgetSlot {
	scheduleId: string;
	date: string;
	courseName: string;
	courseIcon: string;
	courseColor: string;
	startTime: string | null;
	endTime: string | null;
	status: TodayWidgetStatus;
	locked: boolean;
}

export interface TodayWidgetSnapshot {
	todayIso: string;
	semesterName: string | null;
	updatedAtMs: number;
	slots: TodayWidgetSlot[];
}

function toWidgetStatus(status: CalendarSlotItem['status']): TodayWidgetStatus {
	if (status === 'ATTENDED' || status === 'ABSENT' || status === 'OD' || status === 'CANCELLED') {
		return status;
	}
	return 'UNMARKED';
}

export function buildTodayWidgetSnapshot(params: {
	todayIso: string;
	activeSemester: SemesterDTO | null;
	todayClasses: readonly CalendarSlotItem[];
	rawCourses: readonly RawCourseDTO[];
	sharedCancellations: readonly SharedCancellationDTO[];
	nowMs?: number;
}): TodayWidgetSnapshot {
	const {
		todayIso,
		activeSemester,
		todayClasses,
		rawCourses,
		sharedCancellations,
		nowMs = Date.now()
	} = params;

	if (!activeSemester) {
		return {
			todayIso,
			semesterName: null,
			updatedAtMs: nowMs,
			slots: []
		};
	}

	const coursesById = new Map(rawCourses.map((c) => [c.id, c]));
	const slots: TodayWidgetSlot[] = todayClasses.map((slot) => {
		const courseMeta = coursesById.get(slot.courseId) ?? { id: slot.courseId };
		const canEditSlot =
			!activeSemester.isShared || canEditCourseShared(activeSemester, courseMeta);
		const locked = isSharedCancellationLocked({
			semester: activeSemester,
			course: courseMeta,
			scheduleId: slot.scheduleId,
			date: slot.date,
			sharedCancellations
		});
		return {
			scheduleId: slot.scheduleId,
			date: slot.date,
			courseName: slot.courseName,
			courseIcon: slot.courseIcon || 'book-open',
			courseColor: slot.courseColor || DEFAULT_COURSE_COLOR,
			startTime: slot.startTime ? slot.startTime.slice(0, 5) : null,
			endTime: slot.endTime ? slot.endTime.slice(0, 5) : null,
			status: toWidgetStatus(slot.status),
			locked: locked && !canEditSlot
		};
	});

	return {
		todayIso,
		semesterName: activeSemester.name,
		updatedAtMs: nowMs,
		slots
	};
}

let widgetSyncTimer: ReturnType<typeof setTimeout> | null = null;
let lastSyncedKey: string | null = null;

export function scheduleNativeTodayWidgetSync(
	snapshot: TodayWidgetSnapshot,
	delayMs = 150
): void {
	if (!isNativeAndroid()) return;
	const dedupeKey = JSON.stringify({
		todayIso: snapshot.todayIso,
		semesterName: snapshot.semesterName,
		slots: snapshot.slots
	});
	if (dedupeKey === lastSyncedKey) return;
	if (widgetSyncTimer) clearTimeout(widgetSyncTimer);
	widgetSyncTimer = setTimeout(() => {
		widgetSyncTimer = null;
		lastSyncedKey = dedupeKey;
		void syncNativeTodayWidget(JSON.stringify(snapshot));
	}, delayMs);
}
