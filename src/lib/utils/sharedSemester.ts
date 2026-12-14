import type {
	AttendanceRecordDTO,
	RawCourseDTO,
	SemesterDTO,
	SharedCancellationDTO
} from '$lib/types';

export const SHARE_CODE_LENGTH = 6;
export const SHARE_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function normalizeShareCode(raw: string): string {
	return raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function isValidShareCode(raw: string): boolean {
	const code = normalizeShareCode(raw);
	return code.length === SHARE_CODE_LENGTH;
}

export function isSemesterOwner(semester: SemesterDTO | null | undefined): boolean {
	return semester ? semester.isOwner !== false : true;
}

export function canEditCourseShared(
	semester: SemesterDTO | null | undefined,
	course: Pick<RawCourseDTO, 'id' | 'canEditShared'> | null | undefined
): boolean {
	if (!semester || !course) return false;
	if (course.canEditShared !== undefined) return course.canEditShared;
	if (isSemesterOwner(semester)) return true;
	if (!semester.isShared || !semester.isAdmin) return false;
	return (semester.allowedCourseIds ?? []).includes(course.id);
}

export function canManageAnyCourseShared(
	semester: SemesterDTO | null | undefined,
	courses: readonly Pick<RawCourseDTO, 'id' | 'hidden' | 'canEditShared'>[]
): boolean {
	return courses.some((course) => !course.hidden && canEditCourseShared(semester, course));
}

export interface CourseBaseFields {
	name: string;
	color: string;
	iconSvg: string | null | undefined;
	threshold: string | number | null | undefined;
	odIsPresent: boolean;
}

export interface CourseOverrideFields {
	hidden?: boolean | null;
	customName?: string | null;
	customColor?: string | null;
	customIconSvg?: string | null;
	customThreshold?: string | number | null;
	customOdIsPresent?: boolean | null;
}

export interface ProjectedCourseFields {
	name: string;
	color: string;
	iconSvg: string;
	threshold: number;
	odIsPresent: boolean;
	hidden: boolean;
	isCustomized: boolean;
	sharedName: string;
	sharedColor: string;
	sharedIconSvg: string;
	sharedThreshold: number;
	sharedOdIsPresent: boolean;
}

/** Projects a Course's shared base values with a user's personal override preferences. */
export function projectCourseOverrides(
	base: CourseBaseFields,
	pref?: CourseOverrideFields | null
): ProjectedCourseFields {
	const sharedThreshold = Number(base.threshold ?? 75);
	const sharedIconSvg = base.iconSvg ?? 'book-open';
	const customName = pref?.customName ?? null;
	const customColor = pref?.customColor ?? null;
	const customIconSvg = pref?.customIconSvg ?? null;
	const customThreshold = pref?.customThreshold ?? null;
	const customOdIsPresent = pref?.customOdIsPresent ?? null;
	const isCustomized =
		customName !== null ||
		customColor !== null ||
		customIconSvg !== null ||
		customThreshold !== null ||
		customOdIsPresent !== null;

	return {
		name: customName ?? base.name,
		color: customColor ?? base.color,
		iconSvg: customIconSvg ?? sharedIconSvg,
		threshold: customThreshold !== null ? Number(customThreshold) : sharedThreshold,
		odIsPresent: customOdIsPresent !== null ? customOdIsPresent : base.odIsPresent,
		hidden: Boolean(pref?.hidden),
		isCustomized,
		sharedName: base.name,
		sharedColor: base.color,
		sharedIconSvg,
		sharedThreshold,
		sharedOdIsPresent: base.odIsPresent
	};
}

export function visibleCourses(courses: readonly RawCourseDTO[]): RawCourseDTO[] {
	return courses.filter((course) => !course.hidden);
}

export function isSharedCancellationLocked(params: {
	semester: SemesterDTO | null | undefined;
	course: Pick<RawCourseDTO, 'id' | 'canEditShared'> | null | undefined;
	scheduleId: string;
	date: string;
	sharedCancellations?: readonly SharedCancellationDTO[];
}): boolean {
	const { semester, course, scheduleId, date, sharedCancellations = [] } = params;
	if (!semester?.isShared) return false;
	if (canEditCourseShared(semester, course)) return false;
	return sharedCancellations.some(
		(cancel) => cancel.scheduleId === scheduleId && cancel.date === date
	);
}

/**
 * Merges personal Attendance records with Semester-level shared cancellations on live schedules.
 * For non-editors on a shared semester, shared cancellations cannot be overridden by personal marks.
 * Legacy `clearedOverride` markers never suppress a shared cancellation.
 */
export function resolveEffectiveRecords(params: {
	rawCourses: readonly RawCourseDTO[];
	records: readonly AttendanceRecordDTO[];
	sharedCancellations?: readonly SharedCancellationDTO[];
	semester?: SemesterDTO | null;
}): AttendanceRecordDTO[] {
	const { rawCourses, records, sharedCancellations = [], semester = null } = params;
	const courseById = new Map<string, RawCourseDTO>();
	const liveScheduleIds = new Set<string>();
	for (const course of rawCourses) {
		courseById.set(course.id, course);
		for (const sched of course.schedules) {
			liveScheduleIds.add(sched.id);
		}
	}

	const lockedSharedKeys = new Set<string>();
	const sharedKeys = new Set<string>();
	for (const cancel of sharedCancellations) {
		if (!liveScheduleIds.has(cancel.scheduleId)) continue;
		const key = `${cancel.scheduleId}:${cancel.date}`;
		sharedKeys.add(key);
		if (semester?.isShared && !canEditCourseShared(semester, courseById.get(cancel.courseId))) {
			lockedSharedKeys.add(key);
		}
	}

	const personalKeys = new Set<string>();
	const effective: AttendanceRecordDTO[] = [];

	for (const rec of records) {
		if (!liveScheduleIds.has(rec.scheduleId)) continue;
		if (rec.clearedOverride) continue;
		const key = `${rec.scheduleId}:${rec.date}`;
		if (lockedSharedKeys.has(key)) continue;
		personalKeys.add(key);
		effective.push(rec);
	}

	for (const cancel of sharedCancellations) {
		if (!liveScheduleIds.has(cancel.scheduleId)) continue;
		const key = `${cancel.scheduleId}:${cancel.date}`;
		if (personalKeys.has(key) && !lockedSharedKeys.has(key)) continue;
		if (!sharedKeys.has(key)) continue;
		sharedKeys.delete(key);
		effective.push({
			courseId: cancel.courseId,
			scheduleId: cancel.scheduleId,
			date: cancel.date,
			status: 'CANCELLED',
			updatedAt: cancel.updatedAt
		});
	}

	return effective;
}
