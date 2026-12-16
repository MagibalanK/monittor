import type { PreferencePatch } from '$lib/preferences';
import type { ClientSurfacePayload } from '$lib/pwa/clientSurface';
import type {
	AttendanceRecordDTO,
	ClassNoteDTO,
	DayNoteDTO,
	RawCourseDTO,
	SemesterDTO,
	SemesterSharingDetailsDTO,
	SharedCancellationDTO
} from '$lib/types';
import type { ActivityDirection, UndoableActivity } from '$lib/types/history';
import type { AttendanceStatus, DayOfWeek } from '$lib/utils/calculations';

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
// Browsers share a ~64 KiB keepalive budget across all concurrent in-flight
// requests; keeping individual keepalive payloads <= 16 KiB avoids exhausting it.
const KEEPALIVE_BODY_LIMIT_BYTES = 16 * 1024;

export class ApiError extends Error {
	readonly status: number;

	constructor(message: string, status: number) {
		super(message);
		this.name = 'ApiError';
		this.status = status;
	}
}

async function apiRequest<T>(url: string, init: RequestInit): Promise<T> {
	const method = (init.method ?? 'GET').toUpperCase();
	const bodyBytes = typeof init.body === 'string' ? new TextEncoder().encode(init.body).length : 0;
	// Best effort: a mutating request may survive a tab close, but is not guaranteed.
	// Browsers reject keepalive requests whose body exceeds ~64 KiB.
	const keepalive =
		MUTATING_METHODS.has(method) && bodyBytes <= KEEPALIVE_BODY_LIMIT_BYTES;
	const res = await fetch(url, {
		...init,
		...(keepalive ? { keepalive: true } : {}),
		headers: {
			'Content-Type': 'application/json',
			...(init.headers ?? {})
		}
	});

	if (!res.ok) {
		let message = `Request failed (${res.status})`;
		try {
			const data = (await res.json()) as { message?: string };
			if (data?.message) message = data.message;
		} catch {
			// keep fallback message
		}
		throw new ApiError(message, res.status);
	}

	return (await res.json()) as T;
}

export async function fetchSemesterDataApi(semesterId: string) {
	return apiRequest<{
		rawCourses: RawCourseDTO[];
		records: AttendanceRecordDTO[];
		sharedCancellations?: SharedCancellationDTO[];
		notes?: ClassNoteDTO[];
		dayNotes?: DayNoteDTO[];
		syncVersion?: number;
		semester?: Partial<SemesterDTO>;
	}>(`/api/dashboard?semesterId=${encodeURIComponent(semesterId)}`, {
		method: 'GET',
		cache: 'no-store'
	});
}

export async function fetchSemesterSyncVersionApi(semesterId: string) {
	return apiRequest<{ syncVersion: number }>(
		`/api/semesters/${encodeURIComponent(semesterId)}/sync`,
		{
			method: 'GET',
			cache: 'no-store'
		}
	);
}

export async function updatePreferencesApi(prefs: PreferencePatch) {
	return apiRequest<{ ok: boolean }>('/api/preferences', {
		method: 'PATCH',
		body: JSON.stringify(prefs)
	});
}

export interface SemesterMutationResponse {
	ok: boolean;
	activeSemesterId: string | null;
}

export async function createSemesterApi(payload: {
	id?: string;
	name: string;
	startDate: string;
	endDate: string;
	setActive?: boolean;
	activity?: UndoableActivity;
}) {
	return apiRequest<SemesterMutationResponse>('/api/semesters', {
		method: 'POST',
		body: JSON.stringify(payload)
	});
}

export async function updateSemesterApi(
	id: string,
	payload: {
		name?: string;
		startDate?: string;
		endDate?: string;
		activate?: boolean;
		activity?: UndoableActivity;
	}
) {
	return apiRequest<SemesterMutationResponse>(`/api/semesters/${id}`, {
		method: 'PATCH',
		body: JSON.stringify(payload)
	});
}

export async function deleteSemesterApi(
	id: string,
	activity?: UndoableActivity,
	transferToUserId?: string
) {
	return apiRequest<SemesterMutationResponse>(`/api/semesters/${id}`, {
		method: 'DELETE',
		body: JSON.stringify({
			...(activity ? { activity } : {}),
			...(transferToUserId ? { transferToUserId } : {})
		})
	});
}

export async function joinSemesterApi(code: string) {
	return apiRequest<{
		ok: boolean;
		semester: SemesterDTO;
		activeSemesterId: string | null;
	}>('/api/semesters/join', {
		method: 'POST',
		body: JSON.stringify({ code })
	});
}

export async function duplicateSemesterApi(id: string) {
	return apiRequest<{
		ok: boolean;
		semester: SemesterDTO;
		activeSemesterId: string | null;
	}>(`/api/semesters/${id}/duplicate`, {
		method: 'POST',
		body: JSON.stringify({})
	});
}

export async function fetchSemesterSharingApi(id: string) {
	return apiRequest<SemesterSharingDetailsDTO>(`/api/semesters/${id}/sharing`, {
		method: 'GET'
	});
}

export async function shareSemesterApi(id: string) {
	return apiRequest<{ ok: boolean; shareCode: string }>(`/api/semesters/${id}/share`, {
		method: 'POST',
		body: JSON.stringify({})
	});
}

export async function regenerateShareCodeApi(id: string) {
	return apiRequest<{ ok: boolean; shareCode: string }>(
		`/api/semesters/${id}/regenerate-code`,
		{
			method: 'POST',
			body: JSON.stringify({})
		}
	);
}

export async function addSemesterAdminApi(
	id: string,
	payload: { email: string; courseIds: string[] }
) {
	return apiRequest<SemesterSharingDetailsDTO>(`/api/semesters/${id}/admins`, {
		method: 'POST',
		body: JSON.stringify(payload)
	});
}

export async function updateSemesterAdminCoursesApi(
	id: string,
	userId: string,
	courseIds: string[]
) {
	return apiRequest<SemesterSharingDetailsDTO>(`/api/semesters/${id}/admins/${userId}`, {
		method: 'PATCH',
		body: JSON.stringify({ courseIds })
	});
}

export async function removeSemesterAdminApi(id: string, userId: string) {
	return apiRequest<SemesterSharingDetailsDTO>(`/api/semesters/${id}/admins/${userId}`, {
		method: 'DELETE',
		body: JSON.stringify({})
	});
}

export async function updateCoursePreferencesApi(
	courseId: string,
	payload: {
		hidden?: boolean;
		name?: string | null;
		color?: string | null;
		iconSvg?: string | null;
		threshold?: number | null;
		odIsPresent?: boolean | null;
		resetCustomizations?: boolean;
	}
) {
	return apiRequest<{ ok: boolean; course: RawCourseDTO }>(`/api/courses/${courseId}/preferences`, {
		method: 'PATCH',
		body: JSON.stringify(payload)
	});
}

export async function createCourseApi(payload: {
	id?: string;
	semesterId: string;
	name: string;
	description?: string | null;
	color: string;
	iconSvg: string;
	threshold: number;
	odIsPresent: boolean;
	schedules: { id?: string; day: DayOfWeek; startTime?: string | null; endTime?: string | null }[];
	activity?: UndoableActivity;
}) {
	return apiRequest<{ course: { id: string } }>('/api/courses', {
		method: 'POST',
		body: JSON.stringify(payload)
	});
}

export interface ImportCoursePayload {
	id?: string;
	name: string;
	description?: string | null;
	color: string;
	iconSvg: string;
	threshold: number;
	odIsPresent: boolean;
	schedules: { id?: string; day: DayOfWeek; startTime?: string | null; endTime?: string | null }[];
}

export async function importCoursesApi(payload: {
	semesterId: string;
	courses: ImportCoursePayload[];
	activity?: UndoableActivity;
}) {
	return apiRequest<{ courses: { id: string }[] }>('/api/courses/import', {
		method: 'POST',
		body: JSON.stringify(payload)
	});
}

export async function updateCourseApi(
	id: string,
	payload: {
		name: string;
		description?: string | null;
		color: string;
		iconSvg: string;
		threshold: number;
		odIsPresent: boolean;
		schedules: { id?: string; day: DayOfWeek; startTime?: string | null; endTime?: string | null }[];
		activity?: UndoableActivity;
	}
) {
	return apiRequest<{ ok: boolean }>(`/api/courses/${id}`, {
		method: 'PATCH',
		body: JSON.stringify(payload)
	});
}

export async function deleteCourseApi(id: string, activity?: UndoableActivity) {
	return apiRequest<{ ok: boolean }>(`/api/courses/${id}`, {
		method: 'DELETE',
		body: JSON.stringify({ activity })
	});
}

export async function addCompScheduleApi(payload: {
	id?: string;
	courseId: string;
	specificDate: string;
	startTime?: string | null;
	endTime?: string | null;
	activity?: UndoableActivity;
}) {
	return apiRequest<{ schedule: { id: string } }>('/api/schedules', {
		method: 'POST',
		body: JSON.stringify(payload)
	});
}

export async function deleteCompScheduleApi(scheduleId: string, activity?: UndoableActivity) {
	return apiRequest<{ ok: boolean }>(`/api/schedules/${scheduleId}`, {
		method: 'DELETE',
		body: JSON.stringify({ activity })
	});
}

export async function markAttendanceApi(payload: {
	scheduleId: string;
	date: string;
	status: AttendanceStatus;
	clearedOverride?: boolean;
	isSharedCancellation?: boolean;
	activity?: UndoableActivity;
}) {
	return apiRequest<{ record: unknown }>('/api/attendance', {
		method: 'PUT',
		body: JSON.stringify(payload)
	});
}

export async function unmarkAttendanceApi(payload: {
	scheduleId: string;
	date: string;
	uncancelShared?: boolean;
	activity?: UndoableActivity;
}) {
	return apiRequest<{ ok: boolean }>('/api/attendance', {
		method: 'DELETE',
		body: JSON.stringify(payload)
	});
}

export async function rescheduleClassApi(payload: {
	compScheduleId?: string;
	scheduleId: string;
	sourceDate: string;
	targetDate: string;
	startTime?: string | null;
	endTime?: string | null;
	isSharedCancellation?: boolean;
	activity?: UndoableActivity;
}) {
	return apiRequest<{ cancelledRecord: AttendanceRecordDTO; compSchedule: { id: string } }>(
		'/api/attendance',
		{
			method: 'POST',
			body: JSON.stringify(payload)
		}
	);
}

export async function saveClassNoteApi(payload: {
	scheduleId: string;
	date: string;
	note: string;
	activity?: UndoableActivity;
}) {
	return apiRequest<{ note: ClassNoteDTO }>('/api/notes', {
		method: 'PUT',
		body: JSON.stringify(payload)
	});
}

export async function deleteClassNoteApi(payload: {
	scheduleId: string;
	date: string;
	activity?: UndoableActivity;
}) {
	return apiRequest<{ ok: boolean }>('/api/notes', {
		method: 'DELETE',
		body: JSON.stringify(payload)
	});
}

export async function bulkMarkDayAttendanceApi(payload: {
	semesterId: string;
	date: string;
	scheduleIds: string[];
	status: AttendanceStatus;
	isSharedCancellation?: boolean;
	activity?: UndoableActivity;
}) {
	return apiRequest<{ records: AttendanceRecordDTO[] }>('/api/attendance/bulk', {
		method: 'PUT',
		body: JSON.stringify(payload)
	});
}

export async function bulkUnmarkDayAttendanceApi(payload: {
	semesterId: string;
	date: string;
	scheduleIds: string[];
	activity?: UndoableActivity;
}) {
	return apiRequest<{ ok: boolean }>('/api/attendance/bulk', {
		method: 'DELETE',
		body: JSON.stringify(payload)
	});
}

export async function markHolidaysApi(payload: {
	semesterId: string;
	entries: Array<{ scheduleId: string; date: string }>;
	isSharedCancellation?: boolean;
	activity?: UndoableActivity;
}) {
	return apiRequest<{ records: AttendanceRecordDTO[] }>('/api/attendance/holidays', {
		method: 'PUT',
		body: JSON.stringify(payload)
	});
}

export async function saveDayNoteApi(payload: {
	semesterId: string;
	date: string;
	note: string;
	activity?: UndoableActivity;
}) {
	return apiRequest<{ dayNote: DayNoteDTO }>('/api/day-notes', {
		method: 'PUT',
		body: JSON.stringify(payload)
	});
}

export async function deleteDayNoteApi(payload: {
	semesterId: string;
	date: string;
	activity?: UndoableActivity;
}) {
	return apiRequest<{ ok: boolean }>('/api/day-notes', {
		method: 'DELETE',
		body: JSON.stringify(payload)
	});
}

export async function recordActivityApi(activity: UndoableActivity, dayStartIso: string) {
	return apiRequest<{ ok: boolean }>('/api/history', {
		method: 'POST',
		body: JSON.stringify({ activity, dayStartIso })
	});
}

export async function applyHistoryStepApi(
	activity: UndoableActivity,
	direction: ActivityDirection
) {
	return apiRequest<{ ok: boolean }>('/api/history', {
		method: 'PUT',
		body: JSON.stringify({ activity, direction })
	});
}

export async function undoTodayApi(dayStartIso: string) {
	return apiRequest<{ activities: UndoableActivity[]; activeSemesterId: string | null }>('/api/history', {
		method: 'DELETE',
		body: JSON.stringify({ dayStartIso })
	});
}

export async function deleteAccountApi(confirmation: string) {
	return apiRequest<{ ok: boolean }>('/api/account', {
		method: 'DELETE',
		body: JSON.stringify({ confirmation })
	});
}

export async function reportClientSurfaceApi(payload: ClientSurfacePayload) {
	return apiRequest<{ ok: boolean }>('/api/client-surface', {
		method: 'POST',
		body: JSON.stringify(payload)
	});
}
