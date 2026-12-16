import { and, desc, eq, inArray, isNull, or } from 'drizzle-orm';
import { getDb } from '$lib/server/db';
import {
	attendanceRecords,
	classNotes,
	classSchedules,
	courses,
	dayNotes,
	semesters,
	sharedCancellations,
	users
} from '$lib/server/db/schema';
import { AttendanceWrites } from '$lib/server/writes/attendance';
import { CourseWrites } from '$lib/server/writes/course';
import { DayNoteWrites } from '$lib/server/writes/dayNote';
import { NoteWrites } from '$lib/server/writes/note';
import { isSemesterMemberSql } from '$lib/server/writes/ownership';
import { ScheduleWrites } from '$lib/server/writes/schedule';
import { SemesterWrites } from '$lib/server/writes/semester';
import type { Executor } from '$lib/server/writes/shared';
import type { ActivitiesPlan, ActivitiesState } from './index';
import { diffActivitiesStates } from './index';

export type { ActivitiesPlan };
export { diffActivitiesStates as diffStates };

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
		records: state.records.map((r) => ({ ...r })),
		...(state.sharedCancellations !== undefined
			? { sharedCancellations: state.sharedCancellations.map((sc) => ({ ...sc })) }
			: {}),
		...(state.notes !== undefined ? { notes: state.notes.map((n) => ({ ...n })) } : {}),
		...(state.dayNotes !== undefined
			? { dayNotes: state.dayNotes.map((n) => ({ ...n })) }
			: {})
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
		.where(
			and(
				or(eq(semesters.userId, userId), isSemesterMemberSql(semesters.id, userId)),
				isNull(semesters.deletedAt)
			)
		)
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
			records: [],
			notes: [],
			dayNotes: []
		};
	}

	const courseRows = await executor
		.select()
		.from(courses)
		.where(and(inArray(courses.semesterId, semesterIds), isNull(courses.deletedAt)));
	const courseIds = courseRows.map((c) => c.id);
	const sharedSemIds = semesterRows.filter((s) => s.isShared).map((s) => s.id);

	const [scheduleRows, recordRows, sharedCancelRows, noteRows, dayNoteRows] = await Promise.all([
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
						and(
							eq(attendanceRecords.userId, userId),
							inArray(attendanceRecords.courseId, courseIds),
							isNull(attendanceRecords.deletedAt)
						)
					)
			: Promise.resolve([]),
		sharedSemIds.length
			? executor
					.select()
					.from(sharedCancellations)
					.where(
						and(
							inArray(sharedCancellations.semesterId, sharedSemIds),
							isNull(sharedCancellations.deletedAt)
						)
					)
			: Promise.resolve([]),
		courseIds.length
			? executor
					.select()
					.from(classNotes)
					.where(
						and(
							eq(classNotes.userId, userId),
							inArray(classNotes.courseId, courseIds),
							isNull(classNotes.deletedAt)
						)
					)
			: Promise.resolve([]),
		executor
			.select()
			.from(dayNotes)
			.where(
				and(
					eq(dayNotes.userId, userId),
					inArray(dayNotes.semesterId, semesterIds),
					isNull(dayNotes.deletedAt)
				)
			)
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
			description: c.description ?? null,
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
			...(r.clearedOverride ? { clearedOverride: true } : {}),
			updatedAt: r.updatedAt.toISOString()
		})),
		...(sharedCancelRows.length > 0
			? {
					sharedCancellations: sharedCancelRows.map((sc) => ({
						courseId: sc.courseId,
						scheduleId: sc.scheduleId,
						date: sc.date,
						updatedAt: sc.updatedAt.toISOString()
					}))
				}
			: {}),
		notes: noteRows.map((n) => ({
			courseId: n.courseId,
			scheduleId: n.scheduleId,
			date: n.date,
			note: n.note,
			updatedAt: n.updatedAt.toISOString()
		})),
		dayNotes: dayNoteRows.map((n) => ({
			semesterId: n.semesterId,
			date: n.date,
			note: n.note,
			updatedAt: n.updatedAt.toISOString()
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
	const noteUpserts = plan.notes?.upserts ?? [];
	const dayNoteUpserts = plan.dayNotes?.upserts ?? [];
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
	await ScheduleWrites.rejectForeignEditIds(
		executor,
		userId,
		plan.schedules.upserts.map((target) => target.id)
	);
	await ScheduleWrites.rejectForeignIds(executor, userId, [
		...new Set([
			...plan.records.upserts.map((target) => target.scheduleId),
			...noteUpserts.map((target) => target.scheduleId)
		])
	]);
	await AttendanceWrites.rejectForeignIds(executor, userId, plan.records.upserts);
	await NoteWrites.rejectForeignIds(executor, userId, noteUpserts);
	await DayNoteWrites.rejectForeignIds(executor, userId, dayNoteUpserts);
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

	const sharedCancelUpserts = plan.sharedCancellations?.upserts ?? [];
	const sharedCancelDeletes = plan.sharedCancellations?.softDeletes ?? [];
	if (sharedCancelUpserts.length > 0 || sharedCancelDeletes.length > 0) {
		const courseSemMap = new Map(baseline.courses.map((c) => [c.id, c.semesterId]));
		for (const c of plan.courses.upserts) courseSemMap.set(c.id, c.semesterId);
		const now = new Date();
		for (const target of sharedCancelUpserts) {
			if (!courseIds.has(target.courseId)) continue;
			const semesterId = courseSemMap.get(target.courseId);
			if (!semesterId) continue;
			await executor
				.insert(sharedCancellations)
				.values({
					semesterId,
					courseId: target.courseId,
					scheduleId: target.scheduleId,
					date: target.date,
					deletedAt: null,
					updatedAt: now
				})
				.onConflictDoUpdate({
					target: [sharedCancellations.scheduleId, sharedCancellations.date],
					set: {
						semesterId,
						courseId: target.courseId,
						deletedAt: null,
						updatedAt: now
					},
					where: inArray(sharedCancellations.courseId, [...courseIds])
				});
			await executor
				.update(attendanceRecords)
				.set({ deletedAt: now, clearedOverride: false, updatedAt: now })
				.where(
					and(
						inArray(attendanceRecords.courseId, [...courseIds]),
						eq(attendanceRecords.scheduleId, target.scheduleId),
						eq(attendanceRecords.date, target.date),
						isNull(attendanceRecords.deletedAt)
					)
				);
		}
		for (const target of sharedCancelDeletes) {
			await executor
				.update(sharedCancellations)
				.set({ deletedAt: now, updatedAt: now })
				.where(
					and(
						inArray(sharedCancellations.courseId, [...courseIds]),
						eq(sharedCancellations.scheduleId, target.scheduleId),
						eq(sharedCancellations.date, target.date)
					)
				);
		}
	}

	for (const target of plan.notes?.upserts ?? []) {
		if (!courseIds.has(target.courseId)) continue;
		await NoteWrites.upsert(executor, target, courseScope);
	}
	await NoteWrites.softDelete(executor, plan.notes?.softDeletes ?? [], courseScope);

	for (const target of plan.dayNotes?.upserts ?? []) {
		if (!semesterIds.has(target.semesterId)) continue;
		await DayNoteWrites.upsert(executor, target, semesterScope);
	}
	await DayNoteWrites.softDelete(executor, plan.dayNotes?.softDeletes ?? [], semesterScope);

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
			const plan = diffActivitiesStates(from, nextState);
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
