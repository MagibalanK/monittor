import {
	addSemesterAdminApi,
	fetchSemesterSharingApi,
	regenerateShareCodeApi,
	removeSemesterAdminApi,
	shareSemesterApi,
	updateSemesterAdminCoursesApi
} from '$lib/api/client';
import type {
	SemesterAdminDTO,
	SemesterDTO,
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
	onCreate: (payload: SemesterPayload) => void;
	onJoin: (code: string) => Promise<void>;
	onUpdate: (id: string, payload: SemesterPayload) => void;
	onActivate: (id: string) => void;
	onDelete: (id: string, transferToUserId?: string) => Promise<void> | void;
	onDuplicate: (id: string) => Promise<void>;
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

export function toggleCourseSelection(list: string[], id: string): string[] {
	return list.includes(id) ? list.filter((item) => item !== id) : [...list, id];
}

/**
 * Single controller seam for Semester CRUD, sharing, delegated-admin updates,
 * and cached sharing details so `SemesterModal.svelte` avoids direct API imports.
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
		create: options.onCreate,
		join: options.onJoin,
		update: options.onUpdate,
		activate: options.onActivate,
		remove: options.onDelete,
		duplicate: options.onDuplicate,
		loadDetails,
		share,
		regenerateCode,
		addAdmin,
		updateAdminCourses,
		removeAdmin,
		toggleCourseHidden
	};
}
