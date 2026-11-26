import { and, desc, eq, inArray, isNull } from 'drizzle-orm';
import { getDb } from '$lib/server/db';
import {
	attendanceRecords,
	classSchedules,
	courses,
	semesters,
	users
} from '$lib/server/db/schema';
import { AttendanceWrites } from '$lib/server/writes/attendance';
import { CourseWrites } from '$lib/server/writes/course';
import { ScheduleWrites } from '$lib/server/writes/schedule';
import { SemesterWrites } from '$lib/server/writes/semester';
import type { Executor } from '$lib/server/writes/shared';
import type {
	AttendanceRecordDTO,
	RawCourseDTO,
	ScheduleSlotDTO,
	SemesterDTO
} from '$lib/types';
import type { ActivitiesState } from './index';

export interface ActivitiesPlan {
	semesters: { upserts: SemesterDTO[]; softDeletes: string[] };
	courses: { upserts: RawCourseDTO[]; softDeletes: string[] };
	schedules: { upserts: ScheduleSlotDTO[]; softDeletes: string[] };
	records: {
		upserts: AttendanceRecordDTO[];
		softDeletes: { scheduleId: string; date: string }[];
	};
	/** Undefined means the active Semester must not be written. */
	activeSemesterId: string | null | undefined;
}

export interface ServerActivitiesOptions {
	userId: string;
	/** An existing Drizzle database or transaction; defaults to getDb(). */
	executor?: Executor;
	read?: (userId: string) => Promise<ActivitiesState>;
	write?: (userId: string, plan: ActivitiesPlan, baseline: ActivitiesState) => Promise<void>;
}

export interface ServerActivitiesAdapter {
	load(): Promise<ActivitiesState>;
	commit(nextState: ActivitiesState): Promise<void>;
}

function copyState(state: ActivitiesState): ActivitiesState {
	return {
		semesters: state.semesters.map((s) => ({ ...s })),
		activeSemesterId: state.activeSemesterId,
		courses: state.courses.map((c) => ({ ...c, schedules: c.schedules.map((s) => ({ ...s })) })),
		records: state.records.map((r) => ({ ...r }))
	};
}

function allSchedules(state: ActivitiesState): ScheduleSlotDTO[] {
	return state.courses.flatMap((c) => c.schedules);
}

function recordKey(entry: AttendanceRecordDTO): string {
	return `${entry.scheduleId}|${entry.date}`;
}

export function diffStates(before: ActivitiesState, after: ActivitiesState): ActivitiesPlan {
	const beforeSemesters = new Map(before.semesters.map((s) => [s.id, s]));
	const beforeCourses = new Map(before.courses.map((c) => [c.id, c]));
	const beforeSchedules = new Map(allSchedules(before).map((s) => [s.id, s]));
	const beforeRecords = new Map(before.records.map((r) => [recordKey(r), r]));

	return {
		semesters: {
			upserts: after.semesters.filter((s) => {
				const old = beforeSemesters.get(s.id);
				return (
					!old ||
					old.name !== s.name ||
					old.startDate !== s.startDate ||
					old.endDate !== s.endDate
				);
			}),
			softDeletes: before.semesters.filter((s) => !after.semesters.some((n) => n.id === s.id)).map((s) => s.id)
		},
		courses: {
			upserts: after.courses.filter((c) => {
				const old = beforeCourses.get(c.id);
				return (
					!old ||
					old.semesterId !== c.semesterId ||
					old.name !== c.name ||
					old.color !== c.color ||
					old.iconSvg !== c.iconSvg ||
					Number(old.threshold) !== Number(c.threshold) ||
					old.odIsPresent !== c.odIsPresent
				);
			}),
			softDeletes: before.courses.filter((c) => !after.courses.some((n) => n.id === c.id)).map((c) => c.id)
		},
		schedules: {
			upserts: allSchedules(after).filter((s) => {
				const old = beforeSchedules.get(s.id);
				return (
					!old ||
					old.courseId !== s.courseId ||
					old.scheduleType !== s.scheduleType ||
					old.day !== s.day ||
					old.specificDate !== s.specificDate ||
					old.startTime !== s.startTime ||
					old.endTime !== s.endTime
				);
			}),
			softDeletes: allSchedules(before)
				.filter((s) => !allSchedules(after).some((n) => n.id === s.id))
				.map((s) => s.id)
		},
		records: {
			upserts: after.records.filter((r) => {
				const old = beforeRecords.get(recordKey(r));
				return (
					!old ||
					old.courseId !== r.courseId ||
					old.status !== r.status ||
					old.updatedAt !== r.updatedAt
				);
			}),
			softDeletes: before.records
				.filter((r) => !after.records.some((n) => recordKey(n) === recordKey(r)))
				.map((r) => ({ scheduleId: r.scheduleId, date: r.date }))
		},
		activeSemesterId:
			before.activeSemesterId === after.activeSemesterId ? undefined : after.activeSemesterId
	};
}

async function loadFromExecutor(executor: Executor, userId: string): Promise<ActivitiesState> {
	const [userRow] = await executor
		.select({ activeSemesterId: users.activeSemesterId })
		.from(users)
		.where(eq(users.id, userId))
		.limit(1);

	const semesterRows = await executor
		.select()
		.from(semesters)
		.where(and(eq(semesters.userId, userId), isNull(semesters.deletedAt)))
		.orderBy(desc(semesters.startDate), desc(semesters.createdAt));
	const semesterIds = semesterRows.map((s) => s.id);
	// Reads resolve the active Semester but never persist it; undo/redo starts
	// from a valid choice without a read path writing to the database.
	const activeSemesterId = SemesterWrites.resolve(semesterRows, userRow?.activeSemesterId);

	if (semesterIds.length === 0) {
		return {
			semesters: [],
			activeSemesterId,
			courses: [],
			records: []
		};
	}

	const courseRows = await executor
		.select()
		.from(courses)
		.where(and(inArray(courses.semesterId, semesterIds), isNull(courses.deletedAt)));
	const courseIds = courseRows.map((c) => c.id);

	const [scheduleRows, recordRows] = await Promise.all([
		courseIds.length
			? executor
					.select()
					.from(classSchedules)
					.where(and(inArray(classSchedules.courseId, courseIds), isNull(classSchedules.deletedAt)))
			: Promise.resolve([]),
		courseIds.length
			? executor
					.select()
					.from(attendanceRecords)
					.where(
						and(inArray(attendanceRecords.courseId, courseIds), isNull(attendanceRecords.deletedAt))
					)
			: Promise.resolve([])
	]);

	const schedulesByCourse = new Map<string, typeof scheduleRows>();
	for (const slot of scheduleRows) {
		const list = schedulesByCourse.get(slot.courseId) ?? [];
		list.push(slot);
		schedulesByCourse.set(slot.courseId, list);
	}

	return {
		semesters: semesterRows.map((s) => ({
			id: s.id,
			name: s.name,
			startDate: s.startDate,
			endDate: s.endDate
		})),
		activeSemesterId,
		courses: courseRows.map((c) => ({
			id: c.id,
			semesterId: c.semesterId,
			name: c.name,
			color: c.color,
			iconSvg: c.iconSvg ?? 'book-open',
			threshold: Number(c.threshold ?? 75),
			odIsPresent: c.odIsPresent,
			schedules: (schedulesByCourse.get(c.id) ?? []).map((s) => ({
				id: s.id,
				courseId: s.courseId,
				scheduleType: s.scheduleType,
				day: s.day,
				specificDate: s.specificDate,
				startTime: s.startTime,
				endTime: s.endTime
			}))
		})),
		records: recordRows.map((r) => ({
			courseId: r.courseId,
			scheduleId: r.scheduleId,
			date: r.date,
			status: r.status,
			updatedAt: r.updatedAt.toISOString()
		}))
	};
}

/**
 * An id that already exists but is owned by another user must never be reused as
 * an upsert target. New ids (not present in the database) are always safe.
 * Ownership is derived through Course -> Semester -> user and Schedule -> Course -> Semester -> user.
 */
async function rejectForeignTargets(executor: Executor, userId: string, plan: ActivitiesPlan) {
	// Validation order stays in the Activities module; the queries themselves live
	// with the modules that own each table.
	await SemesterWrites.rejectForeignIds(
		executor,
		userId,
		plan.semesters.upserts.map((target) => target.id)
	);
	await CourseWrites.rejectForeignIds(
		executor,
		userId,
		plan.courses.upserts.map((target) => target.id)
	);
	await ScheduleWrites.rejectForeignIds(executor, userId, [
		...new Set([
			...plan.schedules.upserts.map((target) => target.id),
			...plan.records.upserts.map((target) => target.scheduleId)
		])
	]);
	await AttendanceWrites.rejectForeignIds(executor, userId, plan.records.upserts);
}

async function writePlan(
	executor: Executor,
	userId: string,
	plan: ActivitiesPlan,
	baseline: ActivitiesState
) {
	await rejectForeignTargets(executor, userId, plan);

	const semesterIds = new Set(baseline.semesters.map((s) => s.id));
	const courseIds = new Set(baseline.courses.map((c) => c.id));
	// Ownership sets are complete before any write, so conflict clauses cannot
	// accidentally admit an id that is introduced later in the plan.
	for (const target of plan.semesters.upserts) semesterIds.add(target.id);
	for (const target of plan.courses.upserts) {
		if (semesterIds.has(target.semesterId)) courseIds.add(target.id);
	}
	const semesterScope = { userId, ownedSemesterIds: semesterIds };
	const courseScope = { userId, ownedCourseIds: courseIds };

	for (const target of plan.semesters.upserts) {
		await SemesterWrites.upsert(executor, userId, target);
	}
	await SemesterWrites.softDelete(executor, userId, plan.semesters.softDeletes);

	for (const target of plan.courses.upserts) {
		if (!semesterIds.has(target.semesterId)) continue;
		await CourseWrites.upsert(executor, target, semesterScope);
		courseIds.add(target.id);
	}
	await CourseWrites.softDelete(executor, plan.courses.softDeletes, semesterScope);

	for (const target of plan.schedules.upserts) {
		if (!courseIds.has(target.courseId)) continue;
		await ScheduleWrites.upsert(executor, target, courseScope);
	}
	await ScheduleWrites.softDelete(executor, plan.schedules.softDeletes, courseScope);

	for (const target of plan.records.upserts) {
		if (!courseIds.has(target.courseId)) continue;
		await AttendanceWrites.upsert(executor, target, courseScope);
	}
	await AttendanceWrites.softDelete(executor, plan.records.softDeletes, courseScope);

	if (plan.activeSemesterId !== undefined) {
		await SemesterWrites.setActive(executor, userId, plan.activeSemesterId);
	}
}

export function createServerActivitiesAdapter({
	userId,
	executor,
	read,
	write
}: ServerActivitiesOptions): ServerActivitiesAdapter {
	let baseline: ActivitiesState | null = null;

	async function loadState() {
		const loaded = read ? await read(userId) : await loadFromExecutor(executor ?? getDb(), userId);
		baseline = copyState(loaded);
		return copyState(loaded);
	}

	return {
		load: loadState,

		async commit(nextState) {
			const from = baseline ?? (await loadState());
			const plan = diffStates(from, nextState);
			if (write) {
				await write(userId, plan, copyState(from));
			} else if (executor) {
				await writePlan(executor, userId, plan, from);
			} else {
				await getDb().transaction((tx) => writePlan(tx, userId, plan, from));
			}
			baseline = copyState(nextState);
		}
	};
}
