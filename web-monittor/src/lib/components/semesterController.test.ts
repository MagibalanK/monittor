import { describe, expect, it, vi } from 'vitest';
import type { SemesterDTO, SemesterSharingDetailsDTO } from '$lib/types';
import {
	createSemesterController,
	getOrderedAdminEntries,
	getOrderedMemberEntries,
	resolveDeleteTransfer,
	toggleCourseSelection,
	validateSemesterDates
} from './semesterController';

const SEM = '22222222-2222-4222-8222-222222222222';
const OWNER = '11111111-1111-4111-8111-111111111111';
const ADMIN_1 = '33333333-3333-4333-8333-333333333333';
const ADMIN_2 = '44444444-4444-4444-8444-444444444444';

function makeSem(overrides: Partial<SemesterDTO> = {}): SemesterDTO {
	return {
		id: SEM,
		name: 'Odd 2026',
		startDate: '2026-08-01',
		endDate: '2026-12-15',
		...overrides
	};
}

function makeDetails(
	overrides: Partial<SemesterSharingDetailsDTO> = {}
): SemesterSharingDetailsDTO {
	return {
		semesterId: SEM,
		isShared: true,
		isOwner: true,
		isAdmin: false,
		shareCode: 'ABC234',
		memberCount: 3,
		owner: { userId: OWNER, email: 'owner@nitt.edu', name: 'Owner' },
		admins: [
			{ userId: ADMIN_1, email: 'a1@nitt.edu', name: 'Alpha', allowedCourseIds: ['c1'] },
			{
				userId: ADMIN_2,
				email: 'a2@nitt.edu',
				name: 'Zeta',
				allowedCourseIds: ['c2'],
				isSelf: true
			}
		],
		courses: [{ id: 'c1', name: 'Math', color: '#22c55e', iconSvg: 'book-open', hidden: false }],
		...overrides
	};
}

describe('semesterController pure helpers', () => {
	it('validates semester names and calendar date ordering', () => {
		expect(validateSemesterDates('  Odd 2026  ', '2026-08-01', '2026-12-15')).toEqual({
			ok: true,
			payload: { name: 'Odd 2026', startDate: '2026-08-01', endDate: '2026-12-15' }
		});
		expect(validateSemesterDates('   ', '2026-08-01', '2026-12-15').ok).toBe(false);
		expect(validateSemesterDates('Odd', '2026-02-30', '2026-12-15').ok).toBe(false);
		expect(validateSemesterDates('Odd', '2026-12-15', '2026-08-01').ok).toBe(false);
	});

	it('resolves ownership transfer requirement before deleting a shared semester', () => {
		expect(
			resolveDeleteTransfer(
				makeSem({ isShared: true, isOwner: true, memberCount: 3 }),
				makeDetails({ admins: [] })
			)
		).toMatchObject({ ok: false });

		expect(
			resolveDeleteTransfer(
				makeSem({ isShared: true, isOwner: true, memberCount: 3 }),
				makeDetails()
			)
		).toEqual({
			ok: true,
			needsTransfer: true,
			defaultTransferUserId: ADMIN_1
		});

		expect(
			resolveDeleteTransfer(
				makeSem({ isShared: true, isOwner: false, memberCount: 3 }),
				makeDetails({ isOwner: false })
			)
		).toEqual({
			ok: true,
			needsTransfer: false,
			defaultTransferUserId: ''
		});
	});

	it('orders self admin first, then owner, then remaining admins and toggles course selection', () => {
		const entries = getOrderedAdminEntries(makeDetails(), false, true);
		expect(entries.map((e) => (e.kind === 'owner' ? 'owner' : e.admin.userId))).toEqual([
			ADMIN_2,
			'owner',
			ADMIN_1
		]);
		const members = getOrderedMemberEntries(
			makeDetails({
				members: [
					{ userId: 'm1', email: 'm1@nitt.edu', name: 'Member One', role: 'MEMBER' },
					{ userId: OWNER, email: 'owner@nitt.edu', name: 'Owner', role: 'OWNER' },
					{ userId: ADMIN_1, email: 'a1@nitt.edu', name: 'Alpha', role: 'ADMIN' },
					{
						userId: ADMIN_2,
						email: 'a2@nitt.edu',
						name: 'Zeta',
						role: 'ADMIN',
						isSelf: true
					}
				]
			}),
			false,
			true
		);
		expect(members.map((m) => m.userId)).toEqual([ADMIN_2, OWNER, ADMIN_1, 'm1']);
		expect(members[2].allowedCourseIds).toEqual(['c1']);
		expect(toggleCourseSelection(['c1'], 'c2')).toEqual(['c1', 'c2']);
		expect(toggleCourseSelection(['c1', 'c2'], 'c1')).toEqual(['c2']);
	});
});

describe('createSemesterController', () => {
	it('keeps cached sharing details and parent share state aligned across mutations', async () => {
		const initial = makeDetails();
		const regenerated = { shareCode: 'NEW789' };
		const afterAdmin = makeDetails({ memberCount: 4 });
		let cache: Record<string, SemesterSharingDetailsDTO> = {};
		const onShareStateChange = vi.fn();
		const onToggleCourseHidden = vi.fn(async () => {});

		const sharingApi = {
			fetchSharing: vi.fn(async () => initial),
			share: vi.fn(async () => ({ shareCode: 'ABC234' })),
			regenerateCode: vi.fn(async () => regenerated),
			setShareCodeLocked: vi.fn(async (_id: string, locked: boolean) => ({
				shareCodeLocked: locked
			})),
			addAdmin: vi.fn(async () => afterAdmin),
			updateAdminCourses: vi.fn(async () => afterAdmin),
			removeAdmin: vi.fn(async () => initial)
		};

		const controller = createSemesterController({
			sharingApi,
			onShareStateChange,
			onToggleCourseHidden,
			onDetailsChange: (next) => {
				cache = next;
			}
		});

		await controller.loadDetails(SEM);
		await controller.loadDetails(SEM);
		expect(sharingApi.fetchSharing).toHaveBeenCalledTimes(1);
		expect(onShareStateChange).toHaveBeenCalledWith(SEM, {
			isShared: true,
			isOwner: true,
			isAdmin: false,
			shareCode: 'ABC234',
			shareCodeLocked: false,
			memberCount: 3
		});

		await controller.regenerateCode(SEM);
		expect(cache[SEM].shareCode).toBe('NEW789');
		expect(onShareStateChange).toHaveBeenCalledWith(SEM, { shareCode: 'NEW789' });

		await controller.setShareCodeLocked(SEM, true);
		expect(cache[SEM].shareCodeLocked).toBe(true);
		expect(onShareStateChange).toHaveBeenCalledWith(SEM, { shareCodeLocked: true });

		await controller.addAdmin(SEM, ' new@nitt.edu ', ['c1']);
		expect(sharingApi.addAdmin).toHaveBeenCalledWith(SEM, {
			email: 'new@nitt.edu',
			courseIds: ['c1']
		});
		expect(cache[SEM].memberCount).toBe(4);

		await controller.toggleCourseHidden(SEM, 'c1', true);
		expect(onToggleCourseHidden).toHaveBeenCalledWith(SEM, 'c1', true);
		expect(cache[SEM].courses[0].hidden).toBe(true);
	});
});
