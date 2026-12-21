import { extractPresetKey, isPresetZoneId } from '$lib/locationPresets';
import type {
	AttendanceRecordDTO,
	ClassNoteDTO,
	DayNoteDTO,
	GeoPointDTO,
	LocationZoneDTO,
	RawCourseDTO,
	ScheduleSlotDTO,
	SemesterDTO,
	SharedCancellationDTO
} from '$lib/types';
import type { ActivityDirection, UndoableActivity } from '$lib/types/history';

/**
 * The normalized state an Activity is applied to. It holds only live rows;
 * removal from a collection means a soft-deletion at the persistence seam.
 */
export interface ActivitiesState {
	semesters: SemesterDTO[];
	activeSemesterId: string | null;
	courses: RawCourseDTO[];
	records: AttendanceRecordDTO[];
	sharedCancellations?: SharedCancellationDTO[];
	notes?: ClassNoteDTO[];
	dayNotes?: DayNoteDTO[];
	locationZones?: LocationZoneDTO[];
	courseZoneMap?: Record<string, string[]>;
}

/** Minimal persistence delta produced by either planning an Activity or diffing two states. */
export interface ActivitiesPlan {
	semesters: { upserts: SemesterDTO[]; softDeletes: string[] };
	courses: { upserts: RawCourseDTO[]; softDeletes: string[] };
	schedules: { upserts: ScheduleSlotDTO[]; softDeletes: string[] };
	records: {
		upserts: AttendanceRecordDTO[];
		softDeletes: { scheduleId: string; date: string }[];
	};
	sharedCancellations?: {
		upserts: SharedCancellationDTO[];
		softDeletes: { scheduleId: string; date: string }[];
	};
	notes?: {
		upserts: ClassNoteDTO[];
		softDeletes: { scheduleId: string; date: string }[];
	};
	dayNotes?: {
		upserts: DayNoteDTO[];
		softDeletes: { semesterId: string; date: string }[];
	};
	locationZones?: {
		upserts: LocationZoneDTO[];
		softDeletes: string[];
	};
	courseLocationZones?: {
		inserts: Array<{ courseId: string; targetId: string }>;
		deletes: Array<{ courseId: string; targetId: string }>;
		clearZoneIds: string[];
	};
	/** Undefined means the active Semester must not be written. */
	activeSemesterId: string | null | undefined;
}

export interface ActivityScope {
	semesterIds: Set<string>;
	courseIds: Set<string>;
	scheduleIds: Set<string>;
	locationZoneIds?: Set<string>;
}

export interface PlannedActivityStep {
	plan: ActivitiesPlan;
	scope: ActivityScope;
	touchesSharedCancellations: boolean;
	touchesNotes: boolean;
	touchesDayNotes: boolean;
	touchesLocationZones: boolean;
	touchesCourseLocationZones: boolean;
	cascadeCourseDelete: boolean;
	clearRecordKeys: { scheduleId: string; date: string }[];
	clearSharedCancelKeys: { scheduleId: string; date: string }[];
	clearSharedCancelScheduleIds: string[];
	clearNoteKeys: { scheduleId: string; date: string }[];
	clearDayNoteKeys: { semesterId: string; date: string }[];
	/** Always populated for SEMESTER_* so in-memory apply preserves its exact active-id semantics. */
	nextActiveSemesterId: string | null | undefined;
}

export interface Activities {
	apply(
		state: ActivitiesState,
		activity: UndoableActivity,
		direction: ActivityDirection,
		userId: string
	): ActivitiesState;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function datedEntryKey(entry: { scheduleId: string; date: string }): string {
	return `${entry.scheduleId}|${entry.date}`;
}

export function dayNoteKey(entry: { semesterId: string; date: string }): string {
	return `${entry.semesterId}|${entry.date}`;
}

const sameSemester = (a: SemesterDTO, b: SemesterDTO) =>
	a.name === b.name && a.startDate === b.startDate && a.endDate === b.endDate;

const sameCourse = (a: RawCourseDTO, b: RawCourseDTO) =>
	a.semesterId === b.semesterId &&
	a.name === b.name &&
	(a.description ?? null) === (b.description ?? null) &&
	a.color === b.color &&
	a.iconSvg === b.iconSvg &&
	Number(a.threshold) === Number(b.threshold) &&
	a.odIsPresent === b.odIsPresent;

const sameSchedule = (a: ScheduleSlotDTO, b: ScheduleSlotDTO) =>
	a.courseId === b.courseId &&
	a.scheduleType === b.scheduleType &&
	a.day === b.day &&
	a.specificDate === b.specificDate &&
	a.startTime === b.startTime &&
	a.endTime === b.endTime;

const sameRecord = (a: AttendanceRecordDTO, b: AttendanceRecordDTO) =>
	a.courseId === b.courseId &&
	a.status === b.status &&
	Boolean(a.clearedOverride) === Boolean(b.clearedOverride) &&
	a.updatedAt === b.updatedAt;

const sameSharedCancel = (a: SharedCancellationDTO, b: SharedCancellationDTO) =>
	a.courseId === b.courseId && a.updatedAt === b.updatedAt;

const sameNote = (a: ClassNoteDTO, b: ClassNoteDTO) =>
	a.courseId === b.courseId && a.note === b.note && a.updatedAt === b.updatedAt;

const sameDayNote = (a: DayNoteDTO, b: DayNoteDTO) =>
	a.note === b.note && a.updatedAt === b.updatedAt;

const samePolygon = (a: GeoPointDTO[] | null, b: GeoPointDTO[] | null): boolean => {
	if (!a && !b) return true;
	if (!a || !b || a.length !== b.length) return false;
	return a.every((pt, i) => pt.latitude === b[i].latitude && pt.longitude === b[i].longitude);
};

const sameLocationZone = (a: LocationZoneDTO, b: LocationZoneDTO): boolean =>
	a.name === b.name &&
	a.latitude === b.latitude &&
	a.longitude === b.longitude &&
	a.radiusMeters === b.radiusMeters &&
	samePolygon(a.polygon, b.polygon);

export function copyLocationZone(zone: LocationZoneDTO): LocationZoneDTO {
	return {
		...zone,
		polygon: zone.polygon ? zone.polygon.map((p) => ({ ...p })) : null
	};
}

export function copyCourseZoneMap(map: Record<string, string[]>): Record<string, string[]> {
	const out: Record<string, string[]> = {};
	for (const [courseId, ids] of Object.entries(map)) {
		out[courseId] = [...ids];
	}
	return out;
}

export function copyActivitiesState(state: ActivitiesState): ActivitiesState {
	return {
		semesters: state.semesters.map((s) => ({ ...s })),
		activeSemesterId: state.activeSemesterId,
		courses: state.courses.map((c) => ({ ...c, schedules: c.schedules.map((s) => ({ ...s })) })),
		records: state.records.map((r) => ({ ...r })),
		...(state.sharedCancellations !== undefined
			? { sharedCancellations: state.sharedCancellations.map((sc) => ({ ...sc })) }
			: {}),
		...(state.notes !== undefined ? { notes: state.notes.map((n) => ({ ...n })) } : {}),
		...(state.dayNotes !== undefined
			? { dayNotes: state.dayNotes.map((n) => ({ ...n })) }
			: {}),
		...(state.locationZones !== undefined
			? { locationZones: state.locationZones.map(copyLocationZone) }
			: {}),
		...(state.courseZoneMap !== undefined
			? { courseZoneMap: copyCourseZoneMap(state.courseZoneMap) }
			: {})
	};
}

function assertId(value: unknown, label: string): asserts value is string {
	if (typeof value !== 'string' || !UUID.test(value)) {
		throw new Error(`Invalid ${label}: ${String(value)}`);
	}
}

function assertActivity(activity: UndoableActivity): void {
	assertId(activity.id, 'Activity id');
	if ('semesterId' in activity) assertId(activity.semesterId, 'semesterId');
	if ('prevActiveSemesterId' in activity) {
		if (activity.prevActiveSemesterId !== null) {
			assertId(activity.prevActiveSemesterId, 'prevActiveSemesterId');
		}
		if (activity.nextActiveSemesterId !== null) {
			assertId(activity.nextActiveSemesterId, 'nextActiveSemesterId');
		}
	}
}

interface DatedScheduleEntry {
	courseId: string;
	scheduleId: string;
	date: string;
}

function replaceDatedEntry<T extends { scheduleId: string; date: string }>(
	entries: T[],
	scheduleId: string,
	date: string,
	target: T | null
): T[] {
	return [
		...entries.filter((r) => !(r.scheduleId === scheduleId && r.date === date)),
		...(target ? [target] : [])
	];
}

function replaceDayNote(
	entries: DayNoteDTO[],
	semesterId: string,
	date: string,
	target: DayNoteDTO | null
): DayNoteDTO[] {
	return [
		...entries.filter((n) => !(n.semesterId === semesterId && n.date === date)),
		...(target ? [target] : [])
	];
}

function assertSchedule(slot: ScheduleSlotDTO): void {
	assertId(slot.id, 'schedule id');
	assertId(slot.courseId, 'schedule courseId');
}

function assertDatedEntry(entry: DatedScheduleEntry, label: string): void {
	assertId(entry.scheduleId, `${label} scheduleId`);
	assertId(entry.courseId, `${label} courseId`);
}

function assertCourse(course: RawCourseDTO): void {
	assertId(course.id, 'course id');
	assertId(course.semesterId, 'course semesterId');
	for (const slot of course.schedules) assertSchedule(slot);
}

function assertSemester(entry: SemesterDTO): void {
	assertId(entry.id, 'semester id');
}

function assertLocationZone(zone: LocationZoneDTO): void {
	assertId(zone.id, 'locationZone id');
}

function assertLocationTargetId(targetId: string): void {
	if (isPresetZoneId(targetId)) {
		if (!extractPresetKey(targetId)) {
			throw new Error(`Invalid preset locationZone id: ${targetId}`);
		}
		return;
	}
	assertId(targetId, 'locationZone id');
}

function allSchedules(state: ActivitiesState): ScheduleSlotDTO[] {
	return state.courses.flatMap((c) => c.schedules);
}

function putSchedule(courses: RawCourseDTO[], slot: ScheduleSlotDTO): RawCourseDTO[] {
	return courses.map((c) =>
		c.id === slot.courseId
			? {
					...c,
					schedules: [...c.schedules.filter((s) => s.id !== slot.id), slot]
				}
			: c
	);
}

function dropSchedule(courses: RawCourseDTO[], scheduleId: string): RawCourseDTO[] {
	return courses.map((c) => ({
		...c,
		schedules: c.schedules.filter((s) => s.id !== scheduleId)
	}));
}

function putCourse(courses: RawCourseDTO[], target: RawCourseDTO): RawCourseDTO[] {
	return [...courses.filter((c) => c.id !== target.id), target];
}

/**
 * Single canonical Activity transition planner. Both in-memory `Activities.apply`
 * and the Postgres single-CTE compiler in `activityStep.ts` consume this output.
 */
export function planActivityStep(
	activity: UndoableActivity,
	direction: ActivityDirection,
	userId?: string,
	existingScope?: ActivityScope
): PlannedActivityStep {
	if (userId !== undefined) assertId(userId, 'userId');
	if (direction !== 'undo' && direction !== 'redo') {
		throw new Error(`Invalid Activity direction: ${String(direction)}`);
	}
	assertActivity(activity);

	const scope: ActivityScope = existingScope ?? {
		semesterIds: new Set<string>(),
		courseIds: new Set<string>(),
		scheduleIds: new Set<string>(),
		locationZoneIds: new Set<string>()
	};
	scope.locationZoneIds ??= new Set<string>();
	const sharedCancellationsPlan: NonNullable<ActivitiesPlan['sharedCancellations']> = {
		upserts: [],
		softDeletes: []
	};
	const notesPlan: NonNullable<ActivitiesPlan['notes']> = {
		upserts: [],
		softDeletes: []
	};
	const dayNotesPlan: NonNullable<ActivitiesPlan['dayNotes']> = {
		upserts: [],
		softDeletes: []
	};
	const locationZonesPlan: NonNullable<ActivitiesPlan['locationZones']> = {
		upserts: [],
		softDeletes: []
	};
	const courseLocationZonesPlan: NonNullable<ActivitiesPlan['courseLocationZones']> = {
		inserts: [],
		deletes: [],
		clearZoneIds: []
	};
	const plan: ActivitiesPlan = {
		semesters: { upserts: [], softDeletes: [] },
		courses: { upserts: [], softDeletes: [] },
		schedules: { upserts: [], softDeletes: [] },
		records: { upserts: [], softDeletes: [] },
		sharedCancellations: sharedCancellationsPlan,
		notes: notesPlan,
		dayNotes: dayNotesPlan,
		locationZones: locationZonesPlan,
		courseLocationZones: courseLocationZonesPlan,
		activeSemesterId: undefined
	};
	const step: PlannedActivityStep = {
		plan,
		scope,
		touchesSharedCancellations: false,
		touchesNotes: false,
		touchesDayNotes: false,
		touchesLocationZones: false,
		touchesCourseLocationZones: false,
		cascadeCourseDelete: false,
		clearRecordKeys: [],
		clearSharedCancelKeys: [],
		clearSharedCancelScheduleIds: [],
		clearNoteKeys: [],
		clearDayNoteKeys: [],
		nextActiveSemesterId: undefined
	};
	const isUndo = direction === 'undo';

	const addCourseScope = (course: RawCourseDTO | null) => {
		if (!course) return;
		scope.semesterIds.add(course.semesterId);
		scope.courseIds.add(course.id);
		for (const slot of course.schedules) {
			scope.courseIds.add(slot.courseId);
			scope.scheduleIds.add(slot.id);
		}
	};
	const addDatedScope = (entry: { courseId: string; scheduleId: string } | null) => {
		if (!entry) return;
		scope.courseIds.add(entry.courseId);
		scope.scheduleIds.add(entry.scheduleId);
	};

	const changeRecord = (from: AttendanceRecordDTO | null, to: AttendanceRecordDTO | null) => {
		if (from) assertDatedEntry(from, 'record');
		if (to) assertDatedEntry(to, 'record');
		addDatedScope(from);
		addDatedScope(to);
		const sameKey = from && to && datedEntryKey(from) === datedEntryKey(to);
		if (from && !sameKey) {
			plan.records.softDeletes.push({ scheduleId: from.scheduleId, date: from.date });
		}
		if (to && (!sameKey || !sameRecord(from!, to))) plan.records.upserts.push(to);
	};

	const changeSharedCancel = (
		from: SharedCancellationDTO | null,
		to: SharedCancellationDTO | null
	) => {
		if (from) assertDatedEntry(from, 'sharedCancellation');
		if (to) assertDatedEntry(to, 'sharedCancellation');
		addDatedScope(from);
		addDatedScope(to);
		const sameKey = from && to && datedEntryKey(from) === datedEntryKey(to);
		if (from && !sameKey) {
			sharedCancellationsPlan.softDeletes.push({ scheduleId: from.scheduleId, date: from.date });
		}
		if (to && (!sameKey || !sameSharedCancel(from!, to))) {
			sharedCancellationsPlan.upserts.push(to);
		}
	};

	const changeNote = (from: ClassNoteDTO | null, to: ClassNoteDTO | null) => {
		if (from) assertDatedEntry(from, 'note');
		if (to) assertDatedEntry(to, 'note');
		addDatedScope(from);
		addDatedScope(to);
		const sameKey = from && to && datedEntryKey(from) === datedEntryKey(to);
		if (from && !sameKey) {
			notesPlan.softDeletes.push({ scheduleId: from.scheduleId, date: from.date });
		}
		if (to && (!sameKey || !sameNote(from!, to))) notesPlan.upserts.push(to);
	};

	const changeDayNote = (from: DayNoteDTO | null, to: DayNoteDTO | null) => {
		if (from) assertId(from.semesterId, 'dayNote semesterId');
		if (to) assertId(to.semesterId, 'dayNote semesterId');
		if (from) scope.semesterIds.add(from.semesterId);
		if (to) scope.semesterIds.add(to.semesterId);
		const sameKey = from && to && dayNoteKey(from) === dayNoteKey(to);
		if (from && !sameKey) {
			dayNotesPlan.softDeletes.push({ semesterId: from.semesterId, date: from.date });
		}
		if (to && (!sameKey || !sameDayNote(from!, to))) dayNotesPlan.upserts.push(to);
	};

	const changeSchedule = (from: ScheduleSlotDTO | null, to: ScheduleSlotDTO | null) => {
		if (from) assertSchedule(from);
		if (to) assertSchedule(to);
		if (to) {
			scope.courseIds.add(to.courseId);
			scope.scheduleIds.add(to.id);
		}
		if (from && (!to || from.id !== to.id)) plan.schedules.softDeletes.push(from.id);
		if (to && (!from || from.id !== to.id || !sameSchedule(from, to))) {
			plan.schedules.upserts.push(to);
		}
	};

	const changeSchedules = (from: ScheduleSlotDTO[], to: ScheduleSlotDTO[]) => {
		const before = new Map(from.map((slot) => [slot.id, slot]));
		const after = new Map(to.map((slot) => [slot.id, slot]));
		for (const [id, slot] of before) if (!after.has(id)) plan.schedules.softDeletes.push(id);
		for (const [id, slot] of after) {
			const old = before.get(id);
			if (!old || !sameSchedule(old, slot)) plan.schedules.upserts.push(slot);
		}
		for (const slot of [...from, ...to]) {
			scope.courseIds.add(slot.courseId);
			scope.scheduleIds.add(slot.id);
		}
	};

	const changeCourse = (from: RawCourseDTO | null, to: RawCourseDTO | null) => {
		if (from) assertCourse(from);
		if (to) assertCourse(to);
		addCourseScope(from);
		addCourseScope(to);
		if (from && (!to || from.id !== to.id)) plan.courses.softDeletes.push(from.id);
		if (to && (!from || from.id !== to.id || !sameCourse(from, to))) {
			plan.courses.upserts.push(to);
		}
		changeSchedules(from?.schedules ?? [], to?.schedules ?? []);
	};

	const changeSemester = (from: SemesterDTO | null, to: SemesterDTO | null) => {
		if (from) assertSemester(from);
		if (to) assertSemester(to);
		if (from) scope.semesterIds.add(from.id);
		if (to) scope.semesterIds.add(to.id);
		if (from && (!to || from.id !== to.id)) plan.semesters.softDeletes.push(from.id);
		if (to && (!from || from.id !== to.id || !sameSemester(from, to))) {
			plan.semesters.upserts.push(to);
		}
	};

	switch (activity.type) {
		case 'ATTENDANCE': {
			assertId(activity.courseId, 'courseId');
			assertId(activity.scheduleId, 'scheduleId');
			scope.semesterIds.add(activity.semesterId);
			scope.courseIds.add(activity.courseId);
			scope.scheduleIds.add(activity.scheduleId);
			const fromRec = isUndo ? activity.after : activity.before;
			const toRec = isUndo ? activity.before : activity.after;
			changeRecord(fromRec, toRec);
			if (!toRec) step.clearRecordKeys.push({ scheduleId: activity.scheduleId, date: activity.date });
			if (activity.isSharedCancellation) {
				step.touchesSharedCancellations = true;
				const fromShared = isUndo
					? (activity.sharedAfter ?? null)
					: (activity.sharedBefore ?? null);
				const toShared = isUndo
					? (activity.sharedBefore ?? null)
					: (activity.sharedAfter ?? null);
				changeSharedCancel(fromShared, toShared);
				if (!toShared) {
					step.clearSharedCancelKeys.push({
						scheduleId: activity.scheduleId,
						date: activity.date
					});
				}
			}
			break;
		}
		case 'DAY_BULK_ATTENDANCE': {
			scope.semesterIds.add(activity.semesterId);
			if (activity.isSharedCancellation) step.touchesSharedCancellations = true;
			for (const change of activity.changes) {
				assertId(change.courseId, 'courseId');
				assertId(change.scheduleId, 'scheduleId');
				scope.courseIds.add(change.courseId);
				scope.scheduleIds.add(change.scheduleId);
				const fromRec = isUndo ? change.after : change.before;
				const toRec = isUndo ? change.before : change.after;
				changeRecord(fromRec, toRec);
				if (!toRec) step.clearRecordKeys.push({ scheduleId: change.scheduleId, date: change.date });
				if (activity.isSharedCancellation) {
					const fromShared = isUndo
						? (change.sharedAfter ?? null)
						: (change.sharedBefore ?? null);
					const toShared = isUndo
						? (change.sharedBefore ?? null)
						: (change.sharedAfter ?? null);
					changeSharedCancel(fromShared, toShared);
					if (!toShared) {
						step.clearSharedCancelKeys.push({
							scheduleId: change.scheduleId,
							date: change.date
						});
					}
				}
			}
			break;
		}
		case 'HOLIDAYS': {
			scope.semesterIds.add(activity.semesterId);
			if (activity.isSharedCancellation) step.touchesSharedCancellations = true;
			for (const change of activity.changes) {
				assertId(change.courseId, 'courseId');
				assertId(change.scheduleId, 'scheduleId');
				scope.courseIds.add(change.courseId);
				scope.scheduleIds.add(change.scheduleId);
				if (activity.isSharedCancellation) {
					const fromRec = isUndo ? null : change.before;
					const toRec = isUndo ? change.before : null;
					changeRecord(fromRec, toRec);
					if (!toRec) step.clearRecordKeys.push({ scheduleId: change.scheduleId, date: change.date });
					if (isUndo) {
						if (!change.alreadySharedCancelled) {
							sharedCancellationsPlan.softDeletes.push({
								scheduleId: change.scheduleId,
								date: change.date
							});
						}
					} else {
						sharedCancellationsPlan.upserts.push({
							courseId: change.courseId,
							scheduleId: change.scheduleId,
							date: change.date,
							updatedAt: change.after.updatedAt
						});
					}
				} else {
					const fromRec = isUndo ? change.after : change.before;
					const toRec = isUndo ? change.before : change.after;
					changeRecord(fromRec, toRec);
					if (!toRec) step.clearRecordKeys.push({ scheduleId: change.scheduleId, date: change.date });
				}
			}
			break;
		}
		case 'CLASS_NOTE': {
			assertId(activity.courseId, 'courseId');
			assertId(activity.scheduleId, 'scheduleId');
			scope.semesterIds.add(activity.semesterId);
			scope.courseIds.add(activity.courseId);
			scope.scheduleIds.add(activity.scheduleId);
			step.touchesNotes = true;
			const fromNote = isUndo ? activity.after : activity.before;
			const toNote = isUndo ? activity.before : activity.after;
			changeNote(fromNote, toNote);
			if (!toNote) step.clearNoteKeys.push({ scheduleId: activity.scheduleId, date: activity.date });
			break;
		}
		case 'DAY_NOTE': {
			scope.semesterIds.add(activity.semesterId);
			step.touchesDayNotes = true;
			const fromDayNote = isUndo ? activity.after : activity.before;
			const toDayNote = isUndo ? activity.before : activity.after;
			changeDayNote(fromDayNote, toDayNote);
			if (!toDayNote) {
				step.clearDayNoteKeys.push({ semesterId: activity.semesterId, date: activity.date });
			}
			break;
		}
		case 'RESCHEDULE': {
			assertId(activity.cancelledAfter.scheduleId, 'cancelledAfter scheduleId');
			scope.semesterIds.add(activity.semesterId);
			if (activity.isSharedCancellation) {
				step.touchesSharedCancellations = true;
				const sharedAfter: SharedCancellationDTO = activity.sharedAfter ?? {
					courseId: activity.cancelledAfter.courseId,
					scheduleId: activity.cancelledAfter.scheduleId,
					date: activity.cancelledAfter.date,
					updatedAt: activity.cancelledAfter.updatedAt
				};
				const fromRec = isUndo ? null : activity.cancelledBefore;
				const toRec = isUndo ? activity.cancelledBefore : null;
				changeRecord(fromRec, toRec);
				if (!toRec) {
					step.clearRecordKeys.push({
						scheduleId: activity.cancelledAfter.scheduleId,
						date: activity.cancelledAfter.date
					});
				}
				const fromShared = isUndo ? sharedAfter : (activity.sharedBefore ?? null);
				const toShared = isUndo ? (activity.sharedBefore ?? null) : sharedAfter;
				changeSharedCancel(fromShared, toShared);
				if (!toShared) {
					step.clearSharedCancelKeys.push({
						scheduleId: activity.cancelledAfter.scheduleId,
						date: activity.cancelledAfter.date
					});
				}
			} else {
				const fromRec = isUndo ? activity.cancelledAfter : activity.cancelledBefore;
				const toRec = isUndo ? activity.cancelledBefore : activity.cancelledAfter;
				changeRecord(fromRec, toRec);
				if (!toRec) {
					step.clearRecordKeys.push({
						scheduleId: activity.cancelledAfter.scheduleId,
						date: activity.cancelledAfter.date
					});
				}
			}
			changeSchedule(isUndo ? activity.compSchedule : null, isUndo ? null : activity.compSchedule);
			break;
		}
		case 'COMP_ADD':
		case 'COMP_DELETE': {
			scope.semesterIds.add(activity.semesterId);
			const shouldExist = activity.type === 'COMP_ADD' ? !isUndo : isUndo;
			changeSchedule(
				shouldExist ? null : activity.schedule,
				shouldExist ? activity.schedule : null
			);
			if (!shouldExist) step.clearSharedCancelScheduleIds.push(activity.schedule.id);
			for (const entry of activity.records) {
				changeRecord(shouldExist ? null : entry, shouldExist ? entry : null);
			}
			const notes = activity.notes ?? [];
			if (notes.length > 0) step.touchesNotes = true;
			for (const entry of notes) {
				changeNote(shouldExist ? null : entry, shouldExist ? entry : null);
			}
			break;
		}
		case 'COURSE_CREATE':
		case 'COURSE_UPDATE':
		case 'COURSE_DELETE': {
			scope.semesterIds.add(activity.semesterId);
			const from = isUndo ? activity.afterCourse : activity.beforeCourse;
			const to = isUndo ? activity.beforeCourse : activity.afterCourse;
			changeCourse(from, to);
			if (from && !to) step.cascadeCourseDelete = true;
			for (const entry of activity.droppedRecords) {
				if (from && !to) changeRecord(entry, null);
				else if (!from && to) changeRecord(null, entry);
				else changeRecord(isUndo ? null : entry, isUndo ? entry : null);
			}
			const droppedNotes = activity.droppedNotes ?? [];
			if (droppedNotes.length > 0) step.touchesNotes = true;
			for (const entry of droppedNotes) {
				if (from && !to) changeNote(entry, null);
				else if (!from && to) changeNote(null, entry);
				else changeNote(isUndo ? null : entry, isUndo ? entry : null);
			}
			break;
		}
		case 'COURSES_IMPORT': {
			scope.semesterIds.add(activity.semesterId);
			if (isUndo) step.cascadeCourseDelete = true;
			for (const course of activity.courses) {
				changeCourse(isUndo ? course : null, isUndo ? null : course);
			}
			break;
		}
		case 'SEMESTER_CREATE':
		case 'SEMESTER_UPDATE':
		case 'SEMESTER_ACTIVATE':
		case 'SEMESTER_DELETE': {
			const from = isUndo ? activity.afterSemester : activity.beforeSemester;
			const to = isUndo ? activity.beforeSemester : activity.afterSemester;
			changeSemester(from, to);
			const targetActive = isUndo
				? activity.prevActiveSemesterId
				: activity.nextActiveSemesterId;
			step.nextActiveSemesterId = targetActive ?? null;
			if (activity.prevActiveSemesterId !== activity.nextActiveSemesterId) {
				plan.activeSemesterId = targetActive ?? null;
				if (plan.activeSemesterId !== null) scope.semesterIds.add(plan.activeSemesterId);
			}
			break;
		}
		case 'LOCATION_ZONE_CREATE':
		case 'LOCATION_ZONE_UPDATE':
		case 'LOCATION_ZONE_DELETE': {
			step.touchesLocationZones = true;
			const from = isUndo ? activity.afterZone : activity.beforeZone;
			const to = isUndo ? activity.beforeZone : activity.afterZone;
			if (from) {
				assertLocationZone(from);
				scope.locationZoneIds!.add(from.id);
			}
			if (to) {
				assertLocationZone(to);
				scope.locationZoneIds!.add(to.id);
			}
			if (from && (!to || from.id !== to.id)) {
				locationZonesPlan.softDeletes.push(from.id);
				step.touchesCourseLocationZones = true;
				courseLocationZonesPlan.clearZoneIds.push(from.id);
			}
			if (to && (!from || from.id !== to.id || !sameLocationZone(from, to))) {
				locationZonesPlan.upserts.push(copyLocationZone(to));
			}
			if (
				activity.type === 'LOCATION_ZONE_DELETE' &&
				isUndo &&
				to &&
				(activity.droppedCourseIds?.length ?? 0) > 0
			) {
				step.touchesCourseLocationZones = true;
				for (const courseId of activity.droppedCourseIds ?? []) {
					assertId(courseId, 'droppedCourseId');
					scope.courseIds.add(courseId);
					courseLocationZonesPlan.inserts.push({ courseId, targetId: to.id });
				}
			}
			break;
		}
		case 'COURSE_LOCATION_ZONES_UPDATE': {
			assertId(activity.courseId, 'courseId');
			scope.semesterIds.add(activity.semesterId);
			scope.courseIds.add(activity.courseId);
			step.touchesCourseLocationZones = true;
			const fromIds = isUndo ? activity.afterZoneIds : activity.beforeZoneIds;
			const toIds = isUndo ? activity.beforeZoneIds : activity.afterZoneIds;
			for (const targetId of [...fromIds, ...toIds]) {
				assertLocationTargetId(targetId);
				if (!isPresetZoneId(targetId)) {
					scope.locationZoneIds!.add(targetId);
				}
			}
			const fromSet = new Set(fromIds);
			const toSet = new Set(toIds);
			for (const targetId of fromSet) {
				if (!toSet.has(targetId)) {
					courseLocationZonesPlan.deletes.push({ courseId: activity.courseId, targetId });
				}
			}
			for (const targetId of toSet) {
				if (!fromSet.has(targetId)) {
					courseLocationZonesPlan.inserts.push({ courseId: activity.courseId, targetId });
				}
			}
			break;
		}
		default:
			throw new Error(`Unknown Activity type: ${String((activity as { type: unknown }).type)}`);
	}

	return step;
}

/**
 * Pure diff between two normalized `ActivitiesState` snapshots sharing the same
 * equality comparators as `planActivityStep`.
 */
export function diffActivitiesStates(
	before: ActivitiesState,
	after: ActivitiesState
): ActivitiesPlan {
	const beforeSemesters = new Map(before.semesters.map((s) => [s.id, s]));
	const beforeCourses = new Map(before.courses.map((c) => [c.id, c]));
	const beforeSchedules = new Map(allSchedules(before).map((s) => [s.id, s]));
	const beforeRecords = new Map(before.records.map((r) => [datedEntryKey(r), r]));
	const beforeSharedCancelList = before.sharedCancellations ?? [];
	const afterSharedCancelList = after.sharedCancellations ?? [];
	const beforeSharedCancels = new Map(beforeSharedCancelList.map((sc) => [datedEntryKey(sc), sc]));
	const beforeNoteList = before.notes ?? [];
	const afterNoteList = after.notes ?? [];
	const beforeNotes = new Map(beforeNoteList.map((n) => [datedEntryKey(n), n]));
	const beforeDayNoteList = before.dayNotes ?? [];
	const afterDayNoteList = after.dayNotes ?? [];
	const beforeDayNotes = new Map(beforeDayNoteList.map((n) => [dayNoteKey(n), n]));
	const beforeZonesList = before.locationZones ?? [];
	const afterZonesList = after.locationZones ?? [];
	const beforeZones = new Map(beforeZonesList.map((z) => [z.id, z]));
	const softDeletedZoneIds = beforeZonesList
		.filter((z) => !afterZonesList.some((n) => n.id === z.id))
		.map((z) => z.id);
	const softDeletedZoneIdSet = new Set(softDeletedZoneIds);
	const beforeCourseZones = before.courseZoneMap ?? {};
	const afterCourseZones = after.courseZoneMap ?? {};
	const allMappedCourseIds = new Set([
		...Object.keys(beforeCourseZones),
		...Object.keys(afterCourseZones)
	]);
	const clzInserts: Array<{ courseId: string; targetId: string }> = [];
	const clzDeletes: Array<{ courseId: string; targetId: string }> = [];
	for (const courseId of [...allMappedCourseIds].sort()) {
		const prevSet = new Set(beforeCourseZones[courseId] ?? []);
		const nextSet = new Set(afterCourseZones[courseId] ?? []);
		for (const targetId of prevSet) {
			if (!nextSet.has(targetId) && !softDeletedZoneIdSet.has(targetId)) {
				clzDeletes.push({ courseId, targetId });
			}
		}
		for (const targetId of nextSet) {
			if (!prevSet.has(targetId)) {
				clzInserts.push({ courseId, targetId });
			}
		}
	}

	return {
		semesters: {
			upserts: after.semesters.filter((s) => {
				const old = beforeSemesters.get(s.id);
				return !old || !sameSemester(old, s);
			}),
			softDeletes: before.semesters
				.filter((s) => !after.semesters.some((n) => n.id === s.id))
				.map((s) => s.id)
		},
		courses: {
			upserts: after.courses.filter((c) => {
				const old = beforeCourses.get(c.id);
				return !old || !sameCourse(old, c);
			}),
			softDeletes: before.courses
				.filter((c) => !after.courses.some((n) => n.id === c.id))
				.map((c) => c.id)
		},
		schedules: {
			upserts: allSchedules(after).filter((s) => {
				const old = beforeSchedules.get(s.id);
				return !old || !sameSchedule(old, s);
			}),
			softDeletes: allSchedules(before)
				.filter((s) => !allSchedules(after).some((n) => n.id === s.id))
				.map((s) => s.id)
		},
		records: {
			upserts: after.records.filter((r) => {
				const old = beforeRecords.get(datedEntryKey(r));
				return !old || !sameRecord(old, r);
			}),
			softDeletes: before.records
				.filter((r) => !after.records.some((n) => datedEntryKey(n) === datedEntryKey(r)))
				.map((r) => ({ scheduleId: r.scheduleId, date: r.date }))
		},
		sharedCancellations: {
			upserts: afterSharedCancelList.filter((sc) => {
				const old = beforeSharedCancels.get(datedEntryKey(sc));
				return !old || !sameSharedCancel(old, sc);
			}),
			softDeletes: beforeSharedCancelList
				.filter(
					(sc) => !afterSharedCancelList.some((next) => datedEntryKey(next) === datedEntryKey(sc))
				)
				.map((sc) => ({ scheduleId: sc.scheduleId, date: sc.date }))
		},
		notes: {
			upserts: afterNoteList.filter((n) => {
				const old = beforeNotes.get(datedEntryKey(n));
				return !old || !sameNote(old, n);
			}),
			softDeletes: beforeNoteList
				.filter((n) => !afterNoteList.some((next) => datedEntryKey(next) === datedEntryKey(n)))
				.map((n) => ({ scheduleId: n.scheduleId, date: n.date }))
		},
		dayNotes: {
			upserts: afterDayNoteList.filter((n) => {
				const old = beforeDayNotes.get(dayNoteKey(n));
				return !old || !sameDayNote(old, n);
			}),
			softDeletes: beforeDayNoteList
				.filter((n) => !afterDayNoteList.some((next) => dayNoteKey(next) === dayNoteKey(n)))
				.map((n) => ({ semesterId: n.semesterId, date: n.date }))
		},
		locationZones: {
			upserts: afterZonesList.filter((z) => {
				const old = beforeZones.get(z.id);
				return !old || !sameLocationZone(old, z);
			}),
			softDeletes: softDeletedZoneIds
		},
		courseLocationZones: {
			inserts: clzInserts,
			deletes: clzDeletes,
			clearZoneIds: softDeletedZoneIds
		},
		activeSemesterId:
			before.activeSemesterId === after.activeSemesterId ? undefined : after.activeSemesterId
	};
}

function applyPlannedStep(state: ActivitiesState, step: PlannedActivityStep): ActivitiesState {
	const { plan } = step;

	let semesters = state.semesters;
	if (plan.semesters.softDeletes.length > 0) {
		const deleted = new Set(plan.semesters.softDeletes);
		semesters = semesters.filter((s) => !deleted.has(s.id));
	}
	for (const target of plan.semesters.upserts) {
		const exists = semesters.some((s) => s.id === target.id);
		semesters = exists
			? semesters.map((s) => (s.id === target.id ? target : s))
			: [target, ...semesters];
	}

	let courses = state.courses;
	const deletedCourseIds = new Set(plan.courses.softDeletes);
	if (deletedCourseIds.size > 0) {
		courses = courses.filter((c) => !deletedCourseIds.has(c.id));
	}
	const replacedCourseIds = new Set<string>();
	for (const target of plan.courses.upserts) {
		replacedCourseIds.add(target.id);
		courses = putCourse(courses, target);
	}
	for (const schedId of plan.schedules.softDeletes) {
		courses = dropSchedule(courses, schedId);
	}
	for (const slot of plan.schedules.upserts) {
		if (!replacedCourseIds.has(slot.courseId)) {
			courses = putSchedule(courses, slot);
		}
	}

	let records = state.records;
	if (step.cascadeCourseDelete && deletedCourseIds.size > 0) {
		records = records.filter((r) => !deletedCourseIds.has(r.courseId));
	}
	for (const target of plan.records.softDeletes) {
		records = replaceDatedEntry(records, target.scheduleId, target.date, null);
	}
	for (const target of step.clearRecordKeys) {
		records = replaceDatedEntry(records, target.scheduleId, target.date, null);
	}
	for (const target of plan.records.upserts) {
		records = replaceDatedEntry(records, target.scheduleId, target.date, target);
	}

	const next: ActivitiesState = {
		...state,
		semesters,
		activeSemesterId:
			step.nextActiveSemesterId !== undefined ? step.nextActiveSemesterId : state.activeSemesterId,
		courses,
		records
	};

	const scPlan = plan.sharedCancellations;
	if (
		step.touchesSharedCancellations ||
		(state.sharedCancellations !== undefined && step.clearSharedCancelScheduleIds.length > 0)
	) {
		let sharedCancellations = state.sharedCancellations ?? [];
		if (step.clearSharedCancelScheduleIds.length > 0) {
			const dropped = new Set(step.clearSharedCancelScheduleIds);
			sharedCancellations = sharedCancellations.filter((sc) => !dropped.has(sc.scheduleId));
		}
		if (scPlan) {
			for (const target of scPlan.softDeletes) {
				sharedCancellations = replaceDatedEntry(
					sharedCancellations,
					target.scheduleId,
					target.date,
					null
				);
			}
			for (const target of step.clearSharedCancelKeys) {
				sharedCancellations = replaceDatedEntry(
					sharedCancellations,
					target.scheduleId,
					target.date,
					null
				);
			}
			for (const target of scPlan.upserts) {
				sharedCancellations = replaceDatedEntry(
					sharedCancellations,
					target.scheduleId,
					target.date,
					target
				);
			}
		}
		next.sharedCancellations = sharedCancellations;
	}

	const notesPlan = plan.notes;
	if (
		step.touchesNotes ||
		(state.notes !== undefined && step.cascadeCourseDelete && deletedCourseIds.size > 0)
	) {
		let notes = state.notes ?? [];
		if (step.cascadeCourseDelete && deletedCourseIds.size > 0) {
			notes = notes.filter((n) => !deletedCourseIds.has(n.courseId));
		}
		if (notesPlan) {
			for (const target of notesPlan.softDeletes) {
				notes = replaceDatedEntry(notes, target.scheduleId, target.date, null);
			}
			for (const target of step.clearNoteKeys) {
				notes = replaceDatedEntry(notes, target.scheduleId, target.date, null);
			}
			for (const target of notesPlan.upserts) {
				notes = replaceDatedEntry(notes, target.scheduleId, target.date, target);
			}
		}
		next.notes = notes;
	}

	const dayNotesPlan = plan.dayNotes;
	if (step.touchesDayNotes && dayNotesPlan) {
		let dayNotes = state.dayNotes ?? [];
		for (const target of dayNotesPlan.softDeletes) {
			dayNotes = replaceDayNote(dayNotes, target.semesterId, target.date, null);
		}
		for (const target of step.clearDayNoteKeys) {
			dayNotes = replaceDayNote(dayNotes, target.semesterId, target.date, null);
		}
		for (const target of dayNotesPlan.upserts) {
			dayNotes = replaceDayNote(dayNotes, target.semesterId, target.date, target);
		}
		next.dayNotes = dayNotes;
	}

	const locZonesPlan = plan.locationZones;
	if (step.touchesLocationZones && locZonesPlan) {
		let locationZones = (state.locationZones ?? []).map(copyLocationZone);
		if (locZonesPlan.softDeletes.length > 0) {
			const deletedZoneIds = new Set(locZonesPlan.softDeletes);
			locationZones = locationZones.filter((z) => !deletedZoneIds.has(z.id));
		}
		for (const target of locZonesPlan.upserts) {
			const copy = copyLocationZone(target);
			const exists = locationZones.some((z) => z.id === copy.id);
			locationZones = exists
				? locationZones.map((z) => (z.id === copy.id ? copy : z))
				: [...locationZones, copy];
		}
		next.locationZones = locationZones;
	}

	const clzPlan = plan.courseLocationZones;
	if (step.touchesCourseLocationZones && clzPlan) {
		const courseZoneMap = copyCourseZoneMap(state.courseZoneMap ?? {});
		if (clzPlan.clearZoneIds.length > 0) {
			const clearedSet = new Set(clzPlan.clearZoneIds);
			for (const courseId of Object.keys(courseZoneMap)) {
				courseZoneMap[courseId] = courseZoneMap[courseId].filter(
					(id) => !clearedSet.has(id)
				);
			}
		}
		for (const del of clzPlan.deletes) {
			const current = courseZoneMap[del.courseId];
			if (current) {
				courseZoneMap[del.courseId] = current.filter((id) => id !== del.targetId);
			}
		}
		for (const ins of clzPlan.inserts) {
			const current = courseZoneMap[ins.courseId] ?? [];
			if (!current.includes(ins.targetId)) {
				courseZoneMap[ins.courseId] = [...current, ins.targetId];
			}
		}
		next.courseZoneMap = courseZoneMap;
	}

	return next;
}

export const Activities: Activities = {
	apply(state, activity, direction, userId) {
		const step = planActivityStep(activity, direction, userId);
		return applyPlannedStep(state, step);
	}
};
