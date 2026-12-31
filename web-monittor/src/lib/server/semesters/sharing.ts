import crypto from 'node:crypto';
import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { getDb } from '$lib/server/db';
import {
	attendanceRecords,
	classNotes,
	classSchedules,
	courses,
	dayNotes,
	semesterAdminCourses,
	semesterMembers,
	semesterTimetableImages,
	semesters,
	sharedCancellations,
	userCoursePreferences,
	users
} from '$lib/server/db/schema';
import type { SemesterDTO, SemesterMemberDTO, SemesterSharingDetailsDTO } from '$lib/types';
import type { UndoableActivity } from '$lib/types/history';
import { isValidUuid } from '$lib/utils/ids';
import {
	isValidShareCode,
	normalizeShareCode,
	SHARE_CODE_ALPHABET,
	SHARE_CODE_LENGTH
} from '$lib/utils/sharedSemester';
import { projectCourseOverrides } from '$lib/utils/sharedSemester';
import { invalid, notFound } from '$lib/server/writes/errors';
import {
	hasSemesterAccessSql,
	requireAccessibleSemester,
	requireOwnedSemester
} from '$lib/server/writes/ownership';
import { ensureActive, SemesterWrites, toSemesterDTO } from '$lib/server/writes/semester';
import { executeCte, transact, type Executor } from '$lib/server/writes/shared';

export type OwnershipTransferPolicy =
	| { mode: 'explicit-admin'; targetUserId?: string }
	| { mode: 'admin-then-member' };

/**
 * Replaces a delegated admin's allowed course list inside an active transaction.
 */
async function replaceAdminCourses(
	tx: Executor,
	semesterId: string,
	targetUserId: string,
	courseIds: readonly string[]
): Promise<void> {
	await tx
		.delete(semesterAdminCourses)
		.where(
			and(
				eq(semesterAdminCourses.semesterId, semesterId),
				eq(semesterAdminCourses.userId, targetUserId)
			)
		);
	if (courseIds.length > 0) {
		await tx.insert(semesterAdminCourses).values(
			courseIds.map((courseId) => ({
				semesterId,
				userId: targetUserId,
				courseId
			}))
		);
	}
}

/**
 * Clears one user's personal preferences and soft-deletes their attendance and notes
 * for a Semester when they leave or transfer ownership out.
 */
async function clearUserSemesterData(
	tx: Executor,
	semesterId: string,
	userId: string,
	now = new Date()
): Promise<void> {
	const semCourses = await tx
		.select({ id: courses.id })
		.from(courses)
		.where(eq(courses.semesterId, semesterId));
	const semCourseIds = semCourses.map((c) => c.id);

	if (semCourseIds.length > 0) {
		await tx
			.delete(userCoursePreferences)
			.where(
				and(
					eq(userCoursePreferences.userId, userId),
					inArray(userCoursePreferences.courseId, semCourseIds)
				)
			);
		await tx
			.update(attendanceRecords)
			.set({ deletedAt: now, updatedAt: now })
			.where(
				and(
					eq(attendanceRecords.userId, userId),
					inArray(attendanceRecords.courseId, semCourseIds),
					isNull(attendanceRecords.deletedAt)
				)
			);
		await tx
			.update(classNotes)
			.set({ deletedAt: now, updatedAt: now })
			.where(
				and(
					eq(classNotes.userId, userId),
					inArray(classNotes.courseId, semCourseIds),
					isNull(classNotes.deletedAt)
				)
			);
	}
	await tx
		.update(dayNotes)
		.set({ deletedAt: now, updatedAt: now })
		.where(
			and(
				eq(dayNotes.userId, userId),
				eq(dayNotes.semesterId, semesterId),
				isNull(dayNotes.deletedAt)
			)
		);
}

/**
 * Transfers ownership of a shared Semester to a successor selected by `policy`,
 * removing the successor's member/admin rows. Returns the new owner's id, or
 * `null` in `admin-then-member` mode when no members remain.
 */
export async function transferSemesterOwnership(
	tx: Executor,
	semesterId: string,
	fromUserId: string,
	policy: OwnershipTransferPolicy
): Promise<string | null> {
	const memberRows = await tx
		.select({ userId: semesterMembers.userId, role: semesterMembers.role })
		.from(semesterMembers)
		.where(eq(semesterMembers.semesterId, semesterId))
		.orderBy(asc(semesterMembers.createdAt));

	if (memberRows.length === 0) {
		if (policy.mode === 'explicit-admin') {
			throw invalid('Assign an admin to transfer ownership before deleting this shared semester.');
		}
		return null;
	}

	let successorUserId: string;
	if (policy.mode === 'explicit-admin') {
		const admins = memberRows.filter((m) => m.role === 'ADMIN');
		if (admins.length === 0) {
			throw invalid('Assign an admin to transfer ownership before deleting this shared semester.');
		}
		const target = policy.targetUserId;
		if (!target || !isValidUuid(target)) {
			throw invalid('Select an admin to transfer ownership to.');
		}
		if (!admins.some((a) => a.userId === target)) {
			throw invalid('Ownership can only be transferred to an admin of this semester.');
		}
		successorUserId = target;
	} else {
		successorUserId = (memberRows.find((m) => m.role === 'ADMIN') ?? memberRows[0]).userId;
	}

	await tx
		.update(semesters)
		.set({ userId: successorUserId })
		.where(and(eq(semesters.id, semesterId), eq(semesters.userId, fromUserId)));

	await tx
		.delete(semesterAdminCourses)
		.where(
			and(
				eq(semesterAdminCourses.semesterId, semesterId),
				eq(semesterAdminCourses.userId, successorUserId)
			)
		);
	await tx
		.delete(semesterMembers)
		.where(
			and(
				eq(semesterMembers.semesterId, semesterId),
				eq(semesterMembers.userId, successorUserId)
			)
		);

	return successorUserId;
}

/** Reads the sync version for a Semester accessible to `userId`. */
export async function getSemesterSyncVersion(
	semesterId: string,
	userId: string,
	executor: Executor = getDb()
): Promise<number> {
	if (!isValidUuid(semesterId)) throw notFound('Semester not found');
	const [row] = await executeCte<{ sync_version: number }>(
		executor,
		sql`
			SELECT sync_version
			FROM semesters
			WHERE id = ${semesterId}::uuid
				AND ${hasSemesterAccessSql(sql`semesters.user_id`, sql`semesters.id`, userId)}
				AND deleted_at IS NULL
			LIMIT 1
		`
	);
	if (!row) throw notFound('Semester not found');
	return Number(row.sync_version);
}

function randomShareCode(): string {
	let out = '';
	for (let i = 0; i < SHARE_CODE_LENGTH; i++) {
		out += SHARE_CODE_ALPHABET[crypto.randomInt(0, SHARE_CODE_ALPHABET.length)];
	}
	return out;
}

async function generateUniqueShareCode(executor: Executor): Promise<string> {
	for (let attempt = 0; attempt < 20; attempt++) {
		const code = randomShareCode();
		const existing = await executor
			.select({ id: semesters.id })
			.from(semesters)
			.where(eq(semesters.shareCode, code))
			.limit(1);
		if (existing.length === 0) return code;
	}
	throw new Error('Failed to generate unique share code.');
}

async function loadSharingDetailsForSemester(
	executor: Executor,
	semester: typeof semesters.$inferSelect,
	userId: string,
	isOwner: boolean,
	isAdmin: boolean
): Promise<SemesterSharingDetailsDTO> {
	const canSeeAdminDetails = isOwner || isAdmin;
	const [ownerRows, memberRows, adminCourseRows, courseRows, prefRows] = await Promise.all([
		executor
			.select({
				userId: users.id,
				email: users.email,
				name: users.name
			})
			.from(users)
			.where(eq(users.id, semester.userId))
			.limit(1),
		executor
			.select({
				userId: users.id,
				email: users.email,
				name: users.name,
				role: semesterMembers.role
			})
			.from(semesterMembers)
			.innerJoin(users, eq(semesterMembers.userId, users.id))
			.where(eq(semesterMembers.semesterId, semester.id)),
		canSeeAdminDetails
			? executor
					.select({
						userId: semesterAdminCourses.userId,
						courseId: semesterAdminCourses.courseId
					})
					.from(semesterAdminCourses)
					.where(eq(semesterAdminCourses.semesterId, semester.id))
			: Promise.resolve([]),
		executor
			.select()
			.from(courses)
			.where(and(eq(courses.semesterId, semester.id), isNull(courses.deletedAt)))
			.orderBy(asc(courses.createdAt), asc(courses.name)),
		executor
			.select()
			.from(userCoursePreferences)
			.where(eq(userCoursePreferences.userId, userId))
	]);

	const allowedByUser = new Map<string, string[]>();
	for (const row of adminCourseRows) {
		const list = allowedByUser.get(row.userId) ?? [];
		list.push(row.courseId);
		allowedByUser.set(row.userId, list);
	}

	const prefByCourse = new Map(prefRows.map((p) => [p.courseId, p]));

	const admins = memberRows
		.filter((m) => m.role === 'ADMIN')
		.map((m) => ({
			userId: m.userId,
			email: m.email,
			name: m.name,
			allowedCourseIds: canSeeAdminDetails ? (allowedByUser.get(m.userId) ?? []) : [],
			...(m.userId === userId ? { isSelf: true } : {})
		}))
		.sort((a, b) => {
			const aSelf = a.userId === userId ? 0 : 1;
			const bSelf = b.userId === userId ? 0 : 1;
			if (aSelf !== bSelf) return aSelf - bSelf;
			return (a.name ?? a.email).localeCompare(b.name ?? b.email);
		});

	const owner = ownerRows[0] ?? null;
	const members: SemesterMemberDTO[] = [
		...(owner
			? [
					{
						userId: owner.userId,
						email: owner.email,
						name: owner.name,
						role: 'OWNER' as const,
						...(owner.userId === userId ? { isSelf: true } : {})
					}
				]
			: []),
		...memberRows
			.filter((m) => m.userId !== owner?.userId)
			.map((m) => ({
				userId: m.userId,
				email: m.email,
				name: m.name,
				role: (m.role === 'ADMIN' ? 'ADMIN' : 'MEMBER') as 'ADMIN' | 'MEMBER',
				...(m.userId === userId ? { isSelf: true } : {})
			}))
	].sort((a, b) => {
		const aRank = a.role === 'MEMBER' ? 1 : 0;
		const bRank = b.role === 'MEMBER' ? 1 : 0;
		if (aRank !== bRank) return aRank - bRank;
		const aSelf = a.userId === userId ? 0 : 1;
		const bSelf = b.userId === userId ? 0 : 1;
		if (aSelf !== bSelf) return aSelf - bSelf;
		return (a.name ?? a.email).localeCompare(b.name ?? b.email);
	});

	return {
		semesterId: semester.id,
		isShared: semester.isShared,
		isOwner,
		isAdmin,
		shareCode: semester.isShared ? semester.shareCode : null,
		shareCodeLocked: semester.isShared ? Boolean(semester.shareCodeLocked) : false,
		memberCount: 1 + memberRows.length,
		owner,
		admins,
		members,
		courses: courseRows.map((c) => {
			const projected = projectCourseOverrides(c, prefByCourse.get(c.id));
			return {
				id: c.id,
				name: projected.name,
				color: projected.color,
				iconSvg: projected.iconSvg,
				hidden: projected.hidden
			};
		})
	};
}

export async function getSemesterSharingDetails(
	semesterId: string,
	userId: string,
	executor: Executor = getDb()
): Promise<SemesterSharingDetailsDTO> {
	if (!isValidUuid(semesterId)) throw notFound('Semester not found');
	const { semester, isOwner, isAdmin } = await requireAccessibleSemester(userId, semesterId, executor);
	return loadSharingDetailsForSemester(executor, semester, userId, isOwner, isAdmin);
}

export async function shareSemester(
	semesterId: string,
	userId: string,
	executor: Executor = getDb()
): Promise<{ shareCode: string }> {
	if (!isValidUuid(semesterId)) throw notFound('Semester not found');
	const sem = await requireOwnedSemester(userId, semesterId, executor);
	if (sem.isShared && sem.shareCode) {
		return { shareCode: sem.shareCode };
	}
	const shareCode = await generateUniqueShareCode(executor);
	await executor
		.update(semesters)
		.set({ isShared: true, shareCode })
		.where(and(eq(semesters.id, semesterId), eq(semesters.userId, userId)));
	return { shareCode };
}

export async function regenerateSemesterShareCode(
	semesterId: string,
	userId: string,
	executor: Executor = getDb()
): Promise<{ shareCode: string }> {
	if (!isValidUuid(semesterId)) throw notFound('Semester not found');
	const sem = await requireOwnedSemester(userId, semesterId, executor);
	if (!sem.isShared) throw invalid('Semester is not shared yet.');
	const shareCode = await generateUniqueShareCode(executor);
	await executor
		.update(semesters)
		.set({ shareCode })
		.where(and(eq(semesters.id, semesterId), eq(semesters.userId, userId)));
	return { shareCode };
}

export async function setSemesterShareCodeLocked(
	semesterId: string,
	userId: string,
	locked: boolean,
	executor: Executor = getDb()
): Promise<{ shareCodeLocked: boolean }> {
	if (!isValidUuid(semesterId)) throw notFound('Semester not found');
	const sem = await requireOwnedSemester(userId, semesterId, executor);
	if (!sem.isShared) throw invalid('Semester is not shared yet.');
	await executor
		.update(semesters)
		.set({ shareCodeLocked: locked })
		.where(and(eq(semesters.id, semesterId), eq(semesters.userId, userId)));
	return { shareCodeLocked: locked };
}

export async function joinSharedSemester(
	rawCode: string,
	userId: string,
	executor: Executor = getDb()
): Promise<{ semester: SemesterDTO; activeSemesterId: string | null }> {
	const code = normalizeShareCode(rawCode);
	if (!isValidShareCode(code)) {
		throw invalid('Enter a valid 6-character share code.');
	}

	const [sem] = await executor
		.select()
		.from(semesters)
		.where(
			and(
				eq(semesters.shareCode, code),
				eq(semesters.isShared, true),
				isNull(semesters.deletedAt)
			)
		)
		.limit(1);

	if (!sem) throw notFound('No shared semester found for that code.');
	if (sem.userId === userId) {
		throw invalid('You already own this semester.');
	}

	const [existingMember] = await executor
		.select({ id: semesterMembers.id })
		.from(semesterMembers)
		.where(and(eq(semesterMembers.semesterId, sem.id), eq(semesterMembers.userId, userId)))
		.limit(1);

	if (existingMember) {
		throw invalid('You are already using this semester.');
	}
	if (sem.shareCodeLocked) {
		throw invalid('This semester is currently locked and not accepting new members.');
	}

	await transact(executor, async (tx) => {
		await tx.insert(semesterMembers).values({
			semesterId: sem.id,
			userId,
			role: 'MEMBER'
		});
		await tx.update(users).set({ activeSemesterId: sem.id }).where(eq(users.id, userId));
	});

	const { semesters: list, activeSemesterId } = await ensureActive(userId, executor);
	const joined =
		list.find((s) => s.id === sem.id) ??
		toSemesterDTO({
			...sem,
			isShared: true,
			isOwner: false,
			isAdmin: false,
			shareCode: sem.shareCode
		});
	return { semester: joined, activeSemesterId };
}

async function validateCourseIdsForSemester(
	executor: Executor,
	semesterId: string,
	rawCourseIds: unknown
): Promise<string[]> {
	if (!Array.isArray(rawCourseIds)) {
		throw invalid('courseIds must be an array.');
	}
	const unique = [...new Set(rawCourseIds.filter((id): id is string => typeof id === 'string'))];
	for (const id of unique) {
		if (!isValidUuid(id)) throw invalid('Invalid courseId.');
	}
	if (unique.length === 0) return [];
	const rows = await executor
		.select({ id: courses.id })
		.from(courses)
		.where(
			and(
				eq(courses.semesterId, semesterId),
				inArray(courses.id, unique),
				isNull(courses.deletedAt)
			)
		);
	if (rows.length !== unique.length) {
		throw invalid('All allowed courses must belong to this semester.');
	}
	return unique;
}

export async function addSemesterAdmin(
	semesterId: string,
	ownerId: string,
	rawEmail: unknown,
	rawCourseIds: unknown,
	executor: Executor = getDb()
): Promise<SemesterSharingDetailsDTO> {
	if (!isValidUuid(semesterId)) throw notFound('Semester not found');
	if (typeof rawEmail !== 'string' || !rawEmail.trim()) {
		throw invalid('Email is required.');
	}
	const email = rawEmail.trim().toLowerCase();
	const sem = await requireOwnedSemester(ownerId, semesterId, executor);
	if (!sem.isShared) throw invalid('Share this semester first before adding admins.');

	const [targetUser] = await executor
		.select({ id: users.id, email: users.email })
		.from(users)
		.where(sql`lower(${users.email}) = ${email}`)
		.limit(1);

	if (!targetUser) {
		throw invalid('User must be using this shared semester first.');
	}
	if (targetUser.id === ownerId) {
		throw invalid('Owner already has full access.');
	}

	const [member] = await executor
		.select()
		.from(semesterMembers)
		.where(
			and(eq(semesterMembers.semesterId, semesterId), eq(semesterMembers.userId, targetUser.id))
		)
		.limit(1);

	if (!member) {
		throw invalid('User must be using this shared semester first.');
	}

	const courseIds = await validateCourseIdsForSemester(executor, semesterId, rawCourseIds);

	await transact(executor, async (tx) => {
		if (member.role !== 'ADMIN') {
			await tx
				.update(semesterMembers)
				.set({ role: 'ADMIN' })
				.where(eq(semesterMembers.id, member.id));
		}
		await replaceAdminCourses(tx, semesterId, targetUser.id, courseIds);
	});

	return loadSharingDetailsForSemester(executor, sem, ownerId, true, false);
}

export async function updateSemesterAdminCourses(
	semesterId: string,
	ownerId: string,
	targetUserId: string,
	rawCourseIds: unknown,
	executor: Executor = getDb()
): Promise<SemesterSharingDetailsDTO> {
	if (!isValidUuid(semesterId)) throw notFound('Semester not found');
	if (!isValidUuid(targetUserId)) throw notFound('Admin not found');
	const sem = await requireOwnedSemester(ownerId, semesterId, executor);
	if (!sem.isShared) throw invalid('Semester is not shared.');

	const [member] = await executor
		.select()
		.from(semesterMembers)
		.where(
			and(
				eq(semesterMembers.semesterId, semesterId),
				eq(semesterMembers.userId, targetUserId),
				eq(semesterMembers.role, 'ADMIN')
			)
		)
		.limit(1);
	if (!member) throw notFound('Admin not found');

	const courseIds = await validateCourseIdsForSemester(executor, semesterId, rawCourseIds);

	await transact(executor, (tx) => replaceAdminCourses(tx, semesterId, targetUserId, courseIds));

	return loadSharingDetailsForSemester(executor, sem, ownerId, true, false);
}

export async function removeSemesterAdmin(
	semesterId: string,
	ownerId: string,
	targetUserId: string,
	executor: Executor = getDb()
): Promise<SemesterSharingDetailsDTO> {
	if (!isValidUuid(semesterId)) throw notFound('Semester not found');
	if (!isValidUuid(targetUserId)) throw notFound('Admin not found');
	const sem = await requireOwnedSemester(ownerId, semesterId, executor);

	await transact(executor, async (tx) => {
		await tx
			.update(semesterMembers)
			.set({ role: 'MEMBER' })
			.where(
				and(
					eq(semesterMembers.semesterId, semesterId),
					eq(semesterMembers.userId, targetUserId)
				)
			);
		await replaceAdminCourses(tx, semesterId, targetUserId, []);
	});

	return loadSharingDetailsForSemester(executor, sem, ownerId, true, false);
}

export async function duplicateSemester(
	semesterId: string,
	userId: string,
	executor: Executor = getDb()
): Promise<{ semester: SemesterDTO; activeSemesterId: string | null }> {
	if (!isValidUuid(semesterId)) throw notFound('Semester not found');
	const { semester: sourceSem } = await requireAccessibleSemester(userId, semesterId, executor);

	const newSemId = crypto.randomUUID();
	const newSemName = `${sourceSem.name} copy`;
	let copiedImageVersion: string | null = null;

	await transact(executor, async (tx) => {
		const [sourceCourses, sourceDayNotes, sourceTimetableImages] = await Promise.all([
			tx
				.select()
				.from(courses)
				.where(and(eq(courses.semesterId, semesterId), isNull(courses.deletedAt)))
				.orderBy(asc(courses.createdAt), asc(courses.name)),
			tx
				.select()
				.from(dayNotes)
				.where(
					and(
						eq(dayNotes.userId, userId),
						eq(dayNotes.semesterId, semesterId),
						isNull(dayNotes.deletedAt)
					)
				),
			tx
				.select()
				.from(semesterTimetableImages)
				.where(eq(semesterTimetableImages.semesterId, semesterId))
				.limit(1)
		]);

		const sourceCourseIds = sourceCourses.map((c) => c.id);
		const [prefRows, schedRows, recRows, cancelRows, noteRows] = sourceCourseIds.length
			? await Promise.all([
					tx
						.select()
						.from(userCoursePreferences)
						.where(
							and(
								eq(userCoursePreferences.userId, userId),
								inArray(userCoursePreferences.courseId, sourceCourseIds)
							)
						),
					tx
						.select()
						.from(classSchedules)
						.where(
							and(
								inArray(classSchedules.courseId, sourceCourseIds),
								isNull(classSchedules.deletedAt)
							)
						),
					tx
						.select()
						.from(attendanceRecords)
						.where(
							and(
								eq(attendanceRecords.userId, userId),
								inArray(attendanceRecords.courseId, sourceCourseIds),
								isNull(attendanceRecords.deletedAt)
							)
						),
					tx
						.select()
						.from(sharedCancellations)
						.where(
							and(
								eq(sharedCancellations.semesterId, semesterId),
								isNull(sharedCancellations.deletedAt)
							)
						),
					tx
						.select()
						.from(classNotes)
						.where(
							and(
								eq(classNotes.userId, userId),
								inArray(classNotes.courseId, sourceCourseIds),
								isNull(classNotes.deletedAt)
							)
						)
				])
			: [[], [], [], [], []];

		await tx.insert(semesters).values({
			id: newSemId,
			userId,
			name: newSemName,
			startDate: sourceSem.startDate,
			endDate: sourceSem.endDate,
			isShared: false,
			shareCode: null,
			shareCodeLocked: false
		});

		const prefByCourse = new Map(prefRows.map((p) => [p.courseId, p]));
		const courseIdMap = new Map<string, string>();
		const newCourses: (typeof courses.$inferInsert)[] = [];
		const newHiddenPrefs: (typeof userCoursePreferences.$inferInsert)[] = [];

		for (const c of sourceCourses) {
			const newCourseId = crypto.randomUUID();
			courseIdMap.set(c.id, newCourseId);
			const projected = projectCourseOverrides(c, prefByCourse.get(c.id));
			newCourses.push({
				id: newCourseId,
				semesterId: newSemId,
				name: projected.name,
				description: c.description ?? null,
				color: projected.color,
				iconSvg: projected.iconSvg,
				threshold: projected.threshold.toFixed(2),
				odIsPresent: projected.odIsPresent
			});
			if (projected.hidden) {
				newHiddenPrefs.push({
					userId,
					courseId: newCourseId,
					hidden: true
				});
			}
		}

		if (newCourses.length > 0) {
			await tx.insert(courses).values(newCourses);
		}
		if (newHiddenPrefs.length > 0) {
			await tx.insert(userCoursePreferences).values(newHiddenPrefs);
		}

		const scheduleIdMap = new Map<string, string>();
		const newSchedules: (typeof classSchedules.$inferInsert)[] = [];
		for (const s of schedRows) {
			const newCourseId = courseIdMap.get(s.courseId);
			if (!newCourseId) continue;
			const newSchedId = crypto.randomUUID();
			scheduleIdMap.set(s.id, newSchedId);
			newSchedules.push({
				id: newSchedId,
				courseId: newCourseId,
				scheduleType: s.scheduleType,
				day: s.day,
				specificDate: s.specificDate,
				startTime: s.startTime,
				endTime: s.endTime
			});
		}

		if (newSchedules.length > 0) {
			await tx.insert(classSchedules).values(newSchedules);
		}

		const personalKeys = new Set<string>();
		const newRecords: (typeof attendanceRecords.$inferInsert)[] = [];
		for (const r of recRows) {
			const newCourseId = courseIdMap.get(r.courseId);
			const newSchedId = scheduleIdMap.get(r.scheduleId);
			if (!newCourseId || !newSchedId) continue;
			personalKeys.add(`${r.scheduleId}:${r.date}`);
			if (r.clearedOverride) continue;
			newRecords.push({
				userId,
				courseId: newCourseId,
				scheduleId: newSchedId,
				date: r.date,
				status: r.status,
				clearedOverride: false
			});
		}

		for (const sc of cancelRows) {
			if (personalKeys.has(`${sc.scheduleId}:${sc.date}`)) continue;
			const newCourseId = courseIdMap.get(sc.courseId);
			const newSchedId = scheduleIdMap.get(sc.scheduleId);
			if (!newCourseId || !newSchedId) continue;
			newRecords.push({
				userId,
				courseId: newCourseId,
				scheduleId: newSchedId,
				date: sc.date,
				status: 'CANCELLED',
				clearedOverride: false
			});
		}

		if (newRecords.length > 0) {
			await tx.insert(attendanceRecords).values(newRecords);
		}

		const newNotes: (typeof classNotes.$inferInsert)[] = [];
		for (const n of noteRows) {
			const newCourseId = courseIdMap.get(n.courseId);
			const newSchedId = scheduleIdMap.get(n.scheduleId);
			if (!newCourseId || !newSchedId) continue;
			newNotes.push({
				userId,
				courseId: newCourseId,
				scheduleId: newSchedId,
				date: n.date,
				note: n.note
			});
		}
		if (newNotes.length > 0) {
			await tx.insert(classNotes).values(newNotes);
		}

		if (sourceDayNotes.length > 0) {
			await tx.insert(dayNotes).values(
				sourceDayNotes.map((dn) => ({
					userId,
					semesterId: newSemId,
					date: dn.date,
					note: dn.note
				}))
			);
		}

		const sourceImage = sourceTimetableImages[0];
		if (sourceImage) {
			copiedImageVersion = sourceImage.version;
			await tx.insert(semesterTimetableImages).values({
				semesterId: newSemId,
				mimeType: sourceImage.mimeType,
				width: sourceImage.width,
				height: sourceImage.height,
				sizeBytes: sourceImage.sizeBytes,
				version: sourceImage.version,
				data: sourceImage.data,
				updatedBy: userId
			});
		}

		await tx.update(users).set({ activeSemesterId: newSemId }).where(eq(users.id, userId));
	});

	return {
		semester: toSemesterDTO({
			id: newSemId,
			name: newSemName,
			startDate: sourceSem.startDate,
			endDate: sourceSem.endDate,
			isShared: false,
			isOwner: true,
			isAdmin: false,
			shareCode: null,
			timetableImageVersion: copiedImageVersion
		}),
		activeSemesterId: newSemId
	};
}

export async function removeOrLeaveSemester(
	semesterId: string,
	userId: string,
	options: { activity?: UndoableActivity; transferToUserId?: string } = {},
	executor: Executor = getDb()
): Promise<{ activeSemesterId: string | null }> {
	if (!isValidUuid(semesterId)) throw notFound('Semester not found');
	const { semester: sem, isOwner } = await requireAccessibleSemester(userId, semesterId, executor);

	if (!isOwner) {
		const activeSemesterId = await transact(executor, async (tx) => {
			await clearUserSemesterData(tx, semesterId, userId);
			await tx
				.delete(semesterAdminCourses)
				.where(
					and(
						eq(semesterAdminCourses.semesterId, semesterId),
						eq(semesterAdminCourses.userId, userId)
					)
				);
			await tx
				.delete(semesterMembers)
				.where(
					and(
						eq(semesterMembers.semesterId, semesterId),
						eq(semesterMembers.userId, userId)
					)
				);

			const resolved = await ensureActive(userId, tx);
			return resolved.activeSemesterId;
		});
		return { activeSemesterId };
	}

	const memberRows = await executor
		.select({ userId: semesterMembers.userId, role: semesterMembers.role })
		.from(semesterMembers)
		.where(eq(semesterMembers.semesterId, semesterId));

	if (!sem.isShared || memberRows.length === 0) {
		return SemesterWrites.remove(semesterId, {
			userId,
			executor,
			activity: options.activity
		});
	}

	const admins = memberRows.filter((m) => m.role === 'ADMIN');
	if (admins.length === 0) {
		throw invalid('Assign an admin to transfer ownership before deleting this shared semester.');
	}

	const transferToUserId = options.transferToUserId;
	if (!transferToUserId || !isValidUuid(transferToUserId)) {
		throw invalid('Select an admin to transfer ownership to.');
	}
	if (!admins.some((a) => a.userId === transferToUserId)) {
		throw invalid('Ownership can only be transferred to an admin of this semester.');
	}

	const activeSemesterId = await transact(executor, async (tx) => {
		await transferSemesterOwnership(tx, semesterId, userId, {
			mode: 'explicit-admin',
			targetUserId: transferToUserId
		});
		await clearUserSemesterData(tx, semesterId, userId);
		const resolved = await ensureActive(userId, tx);
		return resolved.activeSemesterId;
	});

	return { activeSemesterId };
}
