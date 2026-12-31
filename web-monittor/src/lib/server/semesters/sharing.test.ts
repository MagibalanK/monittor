import { describe, expect, it } from 'vitest';
import { SHARE_CODE_ALPHABET, SHARE_CODE_LENGTH } from '$lib/utils/sharedSemester';
import type { Executor } from '$lib/server/writes/shared';
import {
	duplicateSemester,
	getSemesterSharingDetails,
	joinSharedSemester,
	regenerateSemesterShareCode,
	removeOrLeaveSemester,
	setSemesterShareCodeLocked,
	shareSemester,
	transferSemesterOwnership
} from './sharing';

const OWNER = '11111111-1111-4111-8111-111111111111';
const OTHER = '33333333-3333-4333-8333-333333333333';
const ADMIN_U = '44444444-4444-4444-8444-444444444444';
const SEM = '22222222-2222-4222-8222-222222222222';

function semRow(overrides: Record<string, unknown> = {}) {
	return {
		id: SEM,
		userId: OWNER,
		name: 'Odd 2026',
		startDate: '2026-08-01',
		endDate: '2026-12-15',
		isShared: false,
		shareCode: null,
		shareCodeLocked: false,
		deletedAt: null,
		createdAt: new Date('2026-08-01T00:00:00.000Z'),
		...overrides
	};
}

function createSequencedDb(selectResults: unknown[][]) {
	let idx = 0;
	const inserts: unknown[] = [];
	const updates: { values: Record<string, unknown> }[] = [];
	let deletes = 0;

	function nextRows(): unknown[] {
		return selectResults[idx++] ?? [];
	}

	function makeSelectBuilder() {
		const resolve = () => Promise.resolve(nextRows());
		const builder: Record<string, unknown> = {
			from: () => builder,
			innerJoin: () => builder,
			leftJoin: () => builder,
			where: () => builder,
			orderBy: () => builder,
			limit: () => builder,
			then: (onFulfilled: (v: unknown) => unknown, onRejected?: (e: unknown) => unknown) =>
				resolve().then(onFulfilled, onRejected)
		};
		return builder;
	}

	const executor = {
		select: () => makeSelectBuilder(),
		update: () => ({
			set: (values: Record<string, unknown>) => ({
				where: () => {
					updates.push({ values });
					return Promise.resolve([]);
				}
			})
		}),
		insert: () => ({
			values: (values: unknown) => {
				inserts.push(values);
				return Promise.resolve([]);
			}
		}),
		delete: () => ({
			where: () => {
				deletes += 1;
				return Promise.resolve([]);
			}
		}),
		execute: () => Promise.resolve([]),
		transaction: async (fn: (tx: Executor) => Promise<unknown>) => fn(executor)
	} as unknown as Executor;

	return {
		executor,
		inserts,
		updates,
		get deletes() {
			return deletes;
		}
	};
}

describe('semester sharing server actions', () => {
	it('shareSemester generates a 6-character code, updates semester, and stays idempotent', async () => {
		const firstDb = createSequencedDb([[semRow()], []]);

		const first = await shareSemester(SEM, OWNER, firstDb.executor);
		expect(first.shareCode).toHaveLength(SHARE_CODE_LENGTH);
		for (const ch of first.shareCode) {
			expect(SHARE_CODE_ALPHABET).toContain(ch);
		}
		expect(firstDb.updates).toHaveLength(1);
		expect(firstDb.updates[0].values).toMatchObject({ isShared: true, shareCode: first.shareCode });

		const alreadySharedDb = createSequencedDb([[semRow({ isShared: true, shareCode: 'ABC234' })]]);
		const second = await shareSemester(SEM, OWNER, alreadySharedDb.executor);
		expect(second).toEqual({ shareCode: 'ABC234' });
		expect(alreadySharedDb.updates).toHaveLength(0);
	});

	it('regenerateSemesterShareCode rejects unshared semesters and issues a new code for shared ones', async () => {
		const unshared = createSequencedDb([[semRow({ isShared: false })]]);
		await expect(regenerateSemesterShareCode(SEM, OWNER, unshared.executor)).rejects.toMatchObject({
			code: 'invalid'
		});

		const shared = createSequencedDb([[semRow({ isShared: true, shareCode: 'OLD234' })], []]);
		const { shareCode } = await regenerateSemesterShareCode(SEM, OWNER, shared.executor);
		expect(shareCode).toHaveLength(SHARE_CODE_LENGTH);
		expect(shared.updates).toHaveLength(1);
		expect(shared.updates[0].values).toMatchObject({ shareCode });
	});

	it('setSemesterShareCodeLocked rejects unshared semesters and toggles lock state for shared ones', async () => {
		const unshared = createSequencedDb([[semRow({ isShared: false })]]);
		await expect(
			setSemesterShareCodeLocked(SEM, OWNER, true, unshared.executor)
		).rejects.toMatchObject({ code: 'invalid' });

		const lockDb = createSequencedDb([[semRow({ isShared: true, shareCode: 'ABC234', shareCodeLocked: false })]]);
		await expect(setSemesterShareCodeLocked(SEM, OWNER, true, lockDb.executor)).resolves.toEqual({
			shareCodeLocked: true
		});
		expect(lockDb.updates[0].values).toMatchObject({ shareCodeLocked: true });
	});

	it('joinSharedSemester rejects joining while share code is locked', async () => {
		const db = createSequencedDb([
			[semRow({ isShared: true, shareCode: 'ABC234', shareCodeLocked: true })],
			[]
		]);
		await expect(joinSharedSemester('ABC234', OTHER, db.executor)).rejects.toMatchObject({
			code: 'invalid'
		});
		expect(db.inserts).toHaveLength(0);
	});

	it('joinSharedSemester validates share code, rejects missing codes, owner, and duplicate joins', async () => {
		await expect(joinSharedSemester('bad', OTHER, createSequencedDb([]).executor)).rejects.toMatchObject({
			code: 'invalid'
		});

		await expect(
			joinSharedSemester('ABC234', OTHER, createSequencedDb([[]]).executor)
		).rejects.toMatchObject({ code: 'not-found' });

		await expect(
			joinSharedSemester(
				'abc-234',
				OWNER,
				createSequencedDb([[semRow({ isShared: true, shareCode: 'ABC234' })]]).executor
			)
		).rejects.toMatchObject({ code: 'invalid' });

		await expect(
			joinSharedSemester(
				'ABC234',
				OTHER,
				createSequencedDb([
					[semRow({ isShared: true, shareCode: 'ABC234' })],
					[{ id: 'mem-1' }]
				]).executor
			)
		).rejects.toMatchObject({ code: 'invalid' });
	});

	it('removeOrLeaveSemester requires selecting an admin when owner deletes a shared semester with members', async () => {
		await expect(
			removeOrLeaveSemester(
				SEM,
				OWNER,
				{},
				createSequencedDb([
					[semRow({ isShared: true, shareCode: 'ABC234' })],
					[{ userId: OTHER, role: 'MEMBER' }]
				]).executor
			)
		).rejects.toMatchObject({
			code: 'invalid'
		});

		await expect(
			removeOrLeaveSemester(
				SEM,
				OWNER,
				{},
				createSequencedDb([
					[semRow({ isShared: true, shareCode: 'ABC234' })],
					[{ userId: ADMIN_U, role: 'ADMIN' }]
				]).executor
			)
		).rejects.toMatchObject({
			code: 'invalid'
		});

		await expect(
			removeOrLeaveSemester(
				SEM,
				OWNER,
				{ transferToUserId: OTHER },
				createSequencedDb([
					[semRow({ isShared: true, shareCode: 'ABC234' })],
					[{ userId: ADMIN_U, role: 'ADMIN' }]
				]).executor
			)
		).rejects.toMatchObject({
			code: 'invalid'
		});
	});

	it('transferSemesterOwnership honors admin-then-member fallback policy for account deletion', async () => {
		const emptyDb = createSequencedDb([[]]);
		expect(
			await transferSemesterOwnership(emptyDb.executor, SEM, OWNER, { mode: 'admin-then-member' })
		).toBeNull();
		expect(emptyDb.updates).toHaveLength(0);

		const memberOnlyDb = createSequencedDb([
			[
				{ userId: OTHER, role: 'MEMBER' },
				{ userId: ADMIN_U, role: 'MEMBER' }
			]
		]);
		expect(
			await transferSemesterOwnership(memberOnlyDb.executor, SEM, OWNER, {
				mode: 'admin-then-member'
			})
		).toBe(OTHER);
		expect(memberOnlyDb.updates[0].values).toEqual({ userId: OTHER });
		expect(memberOnlyDb.deletes).toBe(2);

		const adminPreferredDb = createSequencedDb([
			[
				{ userId: OTHER, role: 'MEMBER' },
				{ userId: ADMIN_U, role: 'ADMIN' }
			]
		]);
		expect(
			await transferSemesterOwnership(adminPreferredDb.executor, SEM, OWNER, {
				mode: 'admin-then-member'
			})
		).toBe(ADMIN_U);
		expect(adminPreferredDb.updates[0].values).toEqual({ userId: ADMIN_U });
	});

	it('duplicateSemester projects personal course overrides into the copied semester', async () => {
		const db = createSequencedDb([
			// requireAccessibleSemester -> sem
			[semRow({ isShared: true, shareCode: 'ABC234' })],
			// sourceCourses
			[
				{
					id: 'c1',
					name: 'Shared Math',
					color: '#22c55e',
					iconSvg: 'book-open',
					threshold: '75.00',
					odIsPresent: false
				}
			],
			// sourceDayNotes
			[],
			// sourceTimetableImages
			[
				{
					semesterId: SEM,
					mimeType: 'image/webp',
					width: 1200,
					height: 800,
					sizeBytes: 1234,
					version: 'abc123def4567890',
					data: Buffer.from('img')
				}
			],
			// prefRows
			[
				{
					courseId: 'c1',
					hidden: true,
					customName: 'My Math',
					customColor: null,
					customIconSvg: null,
					customThreshold: '80.00',
					customOdIsPresent: true
				}
			],
			// schedRows, recRows, cancelRows, noteRows
			[],
			[],
			[],
			[]
		]);

		const res = await duplicateSemester(SEM, OWNER, db.executor);
		expect(res.semester.name).toBe('Odd 2026 copy');
		expect(res.semester.timetableImageVersion).toBe('abc123def4567890');
		expect(db.inserts[1]).toEqual([
			expect.objectContaining({
				name: 'My Math',
				color: '#22c55e',
				threshold: '80.00',
				odIsPresent: true
			})
		]);
		expect(db.inserts[2]).toEqual([expect.objectContaining({ hidden: true, userId: OWNER })]);
		expect(db.inserts[3]).toEqual(
			expect.objectContaining({
				semesterId: res.semester.id,
				mimeType: 'image/webp',
				version: 'abc123def4567890',
				updatedBy: OWNER
			})
		);
	});

	it('getSemesterSharingDetails includes owner separately from delegated admins', async () => {
		const ownerProfile = { userId: OWNER, email: 'owner@nitt.edu', name: 'Owner User' };
		const db = createSequencedDb([
			[semRow({ isShared: true, shareCode: 'ABC234' })],
			[ownerProfile],
			[
				{ userId: ADMIN_U, email: 'admin@nitt.edu', name: 'Admin User', role: 'ADMIN' },
				{ userId: OTHER, email: 'member@nitt.edu', name: 'Member User', role: 'MEMBER' }
			],
			[{ userId: ADMIN_U, courseId: 'c1' }],
			[{ id: 'c1', name: 'Math', color: '#22c55e', iconSvg: 'book-open' }],
			[]
		]);

		const details = await getSemesterSharingDetails(SEM, OWNER, db.executor);
		expect(details.owner).toEqual(ownerProfile);
		expect(details.admins).toEqual([
			{
				userId: ADMIN_U,
				email: 'admin@nitt.edu',
				name: 'Admin User',
				allowedCourseIds: ['c1']
			}
		]);
		expect(details.memberCount).toBe(3);
	});

	it('getSemesterSharingDetails lists current admin first and hides course IDs from non-admins', async () => {
		const ownerProfile = { userId: OWNER, email: 'owner@nitt.edu', name: 'Owner User' };
		const otherAdmin = '55555555-5555-4555-8555-555555555555';

		const adminDb = createSequencedDb([
			[semRow({ isShared: true, shareCode: 'ABC234' })],
			[{ userId: ADMIN_U, role: 'ADMIN' }],
			[ownerProfile],
			[
				{ userId: otherAdmin, email: 'alpha@nitt.edu', name: 'Alpha Admin', role: 'ADMIN' },
				{ userId: ADMIN_U, email: 'zeta@nitt.edu', name: 'Zeta Admin', role: 'ADMIN' }
			],
			[
				{ userId: ADMIN_U, courseId: 'c1' },
				{ userId: otherAdmin, courseId: 'c2' }
			],
			[
				{ id: 'c1', name: 'Math', color: '#22c55e', iconSvg: 'book-open' },
				{ id: 'c2', name: 'Physics', color: '#3b82f6', iconSvg: 'book-open' }
			],
			[]
		]);

		const adminView = await getSemesterSharingDetails(SEM, ADMIN_U, adminDb.executor);
		expect(adminView.admins).toEqual([
			{
				userId: ADMIN_U,
				email: 'zeta@nitt.edu',
				name: 'Zeta Admin',
				allowedCourseIds: ['c1'],
				isSelf: true
			},
			{
				userId: otherAdmin,
				email: 'alpha@nitt.edu',
				name: 'Alpha Admin',
				allowedCourseIds: ['c2']
			}
		]);

		const memberDb = createSequencedDb([
			[semRow({ isShared: true, shareCode: 'ABC234' })],
			[{ userId: OTHER, role: 'MEMBER' }],
			[ownerProfile],
			[
				{ userId: ADMIN_U, email: 'admin@nitt.edu', name: 'Admin User', role: 'ADMIN' },
				{ userId: OTHER, email: 'member@nitt.edu', name: 'Member User', role: 'MEMBER' }
			],
			[{ id: 'c1', name: 'Math', color: '#22c55e', iconSvg: 'book-open' }],
			[]
		]);

		const memberView = await getSemesterSharingDetails(SEM, OTHER, memberDb.executor);
		expect(memberView.admins).toEqual([
			{
				userId: ADMIN_U,
				email: 'admin@nitt.edu',
				name: 'Admin User',
				allowedCourseIds: []
			}
		]);
		expect(memberView.members).toEqual([
			{
				userId: ADMIN_U,
				email: 'admin@nitt.edu',
				name: 'Admin User',
				role: 'ADMIN'
			},
			{
				userId: OWNER,
				email: 'owner@nitt.edu',
				name: 'Owner User',
				role: 'OWNER'
			},
			{
				userId: OTHER,
				email: 'member@nitt.edu',
				name: 'Member User',
				role: 'MEMBER',
				isSelf: true
			}
		]);
		expect(memberView.courses).toHaveLength(1);
	});
});
