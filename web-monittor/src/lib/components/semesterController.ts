import {
	addSemesterAdminApi,
	fetchSemesterSharingApi,
	regenerateShareCodeApi,
	removeSemesterAdminApi,
	setShareCodeLockedApi,
	shareSemesterApi,
	updateSemesterAdminCoursesApi
} from '$lib/api/client';
import type {
	SemesterAdminDTO,
	SemesterDTO,
	SemesterMemberDTO,
	SemesterOwnerDTO,
	SemesterSharingDetailsDTO
} from '$lib/types';
import { isValidIsoDate } from '$lib/utils/dates';
import { isSemesterOwner } from '$lib/utils/sharedSemester';

export type AdminListEntry =
	| { kind: 'owner'; owner: SemesterOwnerDTO }
	| { kind: 'admin'; admin: SemesterAdminDTO };

export interface SemesterPayload {
	name: string;
	startDate: string;
	endDate: string;
}

export interface SemesterSharingApiAdapter {
	fetchSharing(semesterId: string): Promise<SemesterSharingDetailsDTO>;
	share(semesterId: string): Promise<{ shareCode: string }>;
	regenerateCode(semesterId: string): Promise<{ shareCode: string }>;
	setShareCodeLocked(semesterId: string, locked: boolean): Promise<{ shareCodeLocked: boolean }>;
	addAdmin(
		semesterId: string,
		payload: { email: string; courseIds: string[] }
	): Promise<SemesterSharingDetailsDTO>;
	updateAdminCourses(
		semesterId: string,
		userId: string,
		courseIds: string[]
	): Promise<SemesterSharingDetailsDTO>;
	removeAdmin(semesterId: string, userId: string): Promise<SemesterSharingDetailsDTO>;
}

export interface SemesterControllerCallbacks {
	onShareStateChange: (semesterId: string, patch: Partial<SemesterDTO>) => void;
	onToggleCourseHidden: (semesterId: string, courseId: string, hidden: boolean) => Promise<void>;
}

export interface SemesterControllerOptions extends SemesterControllerCallbacks {
	sharingApi?: SemesterSharingApiAdapter;
	onDetailsChange?: (detailsBySem: Record<string, SemesterSharingDetailsDTO>) => void;
}

const defaultSharingApi: SemesterSharingApiAdapter = {
	fetchSharing: fetchSemesterSharingApi,
	share: shareSemesterApi,
	regenerateCode: regenerateShareCodeApi,
	setShareCodeLocked: setShareCodeLockedApi,
	addAdmin: addSemesterAdminApi,
	updateAdminCourses: updateSemesterAdminCoursesApi,
	removeAdmin: removeSemesterAdminApi
};

export function validateSemesterDates(
	name: string,
	startDate: string,
	endDate: string
): { ok: true; payload: SemesterPayload } | { ok: false; error: string } {
	const trimmed = name.trim();
	if (!trimmed) return { ok: false, error: 'Semester name is required.' };
	if (!isValidIsoDate(startDate) || !isValidIsoDate(endDate)) {
		return { ok: false, error: 'Enter valid dates in dd-mm-yyyy format.' };
	}
	if (endDate < startDate) {
		return { ok: false, error: 'End date must be on or after start date.' };
	}
	return { ok: true, payload: { name: trimmed, startDate, endDate } };
}

export function resolveDeleteTransfer(
	sem: SemesterDTO,
	details: SemesterSharingDetailsDTO | undefined
):
	| { ok: true; needsTransfer: boolean; defaultTransferUserId: string }
	| { ok: false; error: string } {
	const isOwner = isSemesterOwner(sem);
	const memberCount = details?.memberCount ?? sem.memberCount ?? 1;
	if (isOwner && sem.isShared && memberCount > 1) {
		const admins = details?.admins ?? [];
		if (admins.length === 0) {
			return {
				ok: false,
				error: 'Add an admin to transfer ownership before deleting.'
			};
		}
		return {
			ok: true,
			needsTransfer: true,
			defaultTransferUserId: admins[0].userId
		};
	}
	return { ok: true, needsTransfer: false, defaultTransferUserId: '' };
}

export function getOrderedAdminEntries(
	details: SemesterSharingDetailsDTO | undefined,
	semOwner: boolean,
	semAdmin: boolean
): AdminListEntry[] {
	const admins = details?.admins ?? [];
	const selfAdmin =
		!semOwner && semAdmin ? (admins.find((a) => a.isSelf) ?? null) : null;
	const otherAdmins = selfAdmin ? admins.filter((a) => a.userId !== selfAdmin.userId) : admins;
	const entries: AdminListEntry[] = [];
	if (selfAdmin) entries.push({ kind: 'admin', admin: selfAdmin });
	if (details?.owner) entries.push({ kind: 'owner', owner: details.owner });
	for (const admin of otherAdmins) {
		entries.push({ kind: 'admin', admin });
	}
	return entries;
}

export interface MemberListEntry {
	userId: string;
	email: string;
	name: string | null;
	role: 'OWNER' | 'ADMIN' | 'MEMBER';
	allowedCourseIds: string[];
	isSelf?: boolean;
}

export function getOrderedMemberEntries(
	details: SemesterSharingDetailsDTO | undefined,
	semOwner: boolean,
	semAdmin: boolean
): MemberListEntry[] {
	const adminByUserId = new Map((details?.admins ?? []).map((a) => [a.userId, a]));
	const orderedTop = getOrderedAdminEntries(details, semOwner, semAdmin);
	const seen = new Set<string>();
	const entries: MemberListEntry[] = [];

	for (const top of orderedTop) {
		if (top.kind === 'owner') {
			seen.add(top.owner.userId);
			entries.push({
				userId: top.owner.userId,
				email: top.owner.email,
				name: top.owner.name,
				role: 'OWNER',
				allowedCourseIds: [],
				...(semOwner ? { isSelf: true } : {})
			});
		} else {
			seen.add(top.admin.userId);
			entries.push({
				userId: top.admin.userId,
				email: top.admin.email,
				name: top.admin.name,
				role: 'ADMIN',
				allowedCourseIds: top.admin.allowedCourseIds,
				...(top.admin.isSelf ? { isSelf: true } : {})
			});
		}
	}

	const rawMembers: readonly SemesterMemberDTO[] = details?.members ?? [];
	for (const member of rawMembers) {
		if (seen.has(member.userId)) continue;
		seen.add(member.userId);
		const adminMeta = adminByUserId.get(member.userId);
		entries.push({
			userId: member.userId,
			email: member.email,
			name: member.name,
			role: member.role,
			allowedCourseIds: adminMeta?.allowedCourseIds ?? [],
			...(member.isSelf ? { isSelf: true } : {})
		});
	}

	return entries;
}

export function toggleCourseSelection(list: string[], id: string): string[] {
	return list.includes(id) ? list.filter((item) => item !== id) : [...list, id];
}

/**
 * Controller for Semester sharing, delegated-admin updates, and cached sharing details
 * so `SemesterModal.svelte` avoids direct sharing API imports.
 */
export function createSemesterController(options: SemesterControllerOptions) {
	const api = options.sharingApi ?? defaultSharingApi;
	let detailsBySem: Record<string, SemesterSharingDetailsDTO> = {};

	function setDetails(semId: string, details: SemesterSharingDetailsDTO) {
		detailsBySem = { ...detailsBySem, [semId]: details };
		options.onDetailsChange?.(detailsBySem);
	}

	async function loadDetails(semId: string, force = false): Promise<SemesterSharingDetailsDTO> {
		if (!force && detailsBySem[semId]) return detailsBySem[semId];
		const details = await api.fetchSharing(semId);
		setDetails(semId, details);
		if (details.isShared) {
			options.onShareStateChange(semId, {
				isShared: details.isShared,
				isOwner: details.isOwner,
				isAdmin: details.isAdmin,
				shareCode: details.shareCode,
				shareCodeLocked: Boolean(details.shareCodeLocked),
				memberCount: details.memberCount
			});
		}
		return details;
	}

	async function share(semId: string): Promise<string> {
		const { shareCode } = await api.share(semId);
		options.onShareStateChange(semId, {
			isShared: true,
			shareCode,
			isOwner: true,
			memberCount: detailsBySem[semId]?.memberCount ?? 1
		});
		await loadDetails(semId, true);
		return shareCode;
	}

	async function regenerateCode(semId: string): Promise<string> {
		const { shareCode } = await api.regenerateCode(semId);
		options.onShareStateChange(semId, { shareCode });
		if (detailsBySem[semId]) {
			setDetails(semId, { ...detailsBySem[semId], shareCode });
		}
		return shareCode;
	}

	async function setShareCodeLocked(semId: string, locked: boolean): Promise<boolean> {
		const { shareCodeLocked } = await api.setShareCodeLocked(semId, locked);
		options.onShareStateChange(semId, { shareCodeLocked });
		if (detailsBySem[semId]) {
			setDetails(semId, { ...detailsBySem[semId], shareCodeLocked });
		}
		return shareCodeLocked;
	}

	async function addAdmin(
		semId: string,
		email: string,
		courseIds: string[]
	): Promise<SemesterSharingDetailsDTO> {
		const updated = await api.addAdmin(semId, { email: email.trim(), courseIds });
		setDetails(semId, updated);
		return updated;
	}

	async function updateAdminCourses(
		semId: string,
		userId: string,
		courseIds: string[]
	): Promise<SemesterSharingDetailsDTO> {
		const updated = await api.updateAdminCourses(semId, userId, courseIds);
		setDetails(semId, updated);
		return updated;
	}

	async function removeAdmin(semId: string, userId: string): Promise<SemesterSharingDetailsDTO> {
		const updated = await api.removeAdmin(semId, userId);
		setDetails(semId, updated);
		return updated;
	}

	async function toggleCourseHidden(
		semId: string,
		courseId: string,
		nextHidden: boolean
	): Promise<void> {
		await options.onToggleCourseHidden(semId, courseId, nextHidden);
		const existing = detailsBySem[semId];
		if (existing) {
			setDetails(semId, {
				...existing,
				courses: existing.courses.map((c) =>
					c.id === courseId ? { ...c, hidden: nextHidden } : c
				)
			});
		}
	}

	return {
		loadDetails,
		share,
		regenerateCode,
		setShareCodeLocked,
		addAdmin,
		updateAdminCourses,
		removeAdmin,
		toggleCourseHidden
	};
}
