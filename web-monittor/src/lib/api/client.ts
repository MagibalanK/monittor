import {
	clearMobileSessionToken,
	getMobileSessionToken,
	isNativeAndroid,
	resolveApiUrl
} from '$lib/mobile/platform';
import type { PreferencePatch } from '$lib/preferences';
import type { ClientSurfacePayload } from '$lib/pwa/clientSurface';
import type {
	AttendanceRecordDTO,
	AutoAttendancePlanDTO,
	ClassNoteDTO,
	DayNoteDTO,
	GeoPointDTO,
	LocationZoneDTO,
	LocationsStateDTO,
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

	const native = isNativeAndroid();
	const bearerToken = native ? getMobileSessionToken() : null;
	const targetUrl = resolveApiUrl(url);

	const res = await fetch(targetUrl, {
		...init,
		...(keepalive ? { keepalive: true } : {}),
		headers: {
			'Content-Type': 'application/json',
			...(bearerToken ? { Authorization: `Bearer ${bearerToken}` } : {}),
			...(init.headers ?? {})
		}
	});

	if (!res.ok) {
		if (res.status === 401 && native) {
			clearMobileSessionToken();
		}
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

export async function setShareCodeLockedApi(id: string, locked: boolean) {
	return apiRequest<{ ok: boolean; shareCodeLocked: boolean }>(
		`/api/semesters/${id}/share-lock`,
		{
			method: 'PATCH',
			body: JSON.stringify({ locked })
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

export async function logoutMobileApi() {
	return apiRequest<{ ok: boolean }>('/auth/logout', {
		method: 'POST',
		headers: { Accept: 'application/json' }
	});
}

export async function fetchLocationsApi() {
	return apiRequest<LocationsStateDTO>('/api/locations', {
		method: 'GET',
		cache: 'no-store'
	});
}

export async function createLocationZoneApi(payload: {
	id?: string;
	name: string;
	latitude: number;
	longitude: number;
	radiusMeters: number;
	polygon?: GeoPointDTO[] | null;
	activity?: UndoableActivity;
}) {
	return apiRequest<{ zone: LocationZoneDTO }>('/api/locations/zones', {
		method: 'POST',
		body: JSON.stringify(payload)
	});
}

export async function updateLocationZoneApi(
	id: string,
	payload: {
		name?: string;
		latitude?: number;
		longitude?: number;
		radiusMeters?: number;
		polygon?: GeoPointDTO[] | null;
		activity?: UndoableActivity;
	}
) {
	return apiRequest<{ zone: LocationZoneDTO }>(`/api/locations/zones/${encodeURIComponent(id)}`, {
		method: 'PATCH',
		body: JSON.stringify(payload)
	});
}

export async function deleteLocationZoneApi(id: string, activity?: UndoableActivity) {
	return apiRequest<{ ok: boolean }>(`/api/locations/zones/${encodeURIComponent(id)}`, {
		method: 'DELETE',
		...(activity ? { body: JSON.stringify({ activity }) } : {})
	});
}

export async function setCourseLocationZonesApi(
	courseId: string,
	zoneIds: string[],
	activity?: UndoableActivity
) {
	return apiRequest<{ courseId: string; zoneIds: string[] }>('/api/locations/course-zones', {
		method: 'PUT',
		body: JSON.stringify({ courseId, zoneIds, ...(activity ? { activity } : {}) })
	});
}

export async function fetchMobileAutoAttendancePlanApi(todayIso?: string) {
	const qs = todayIso ? `?today=${encodeURIComponent(todayIso)}` : '';
	return apiRequest<AutoAttendancePlanDTO>(`/api/mobile/auto-attendance-plan${qs}`, {
		method: 'GET',
		cache: 'no-store'
	});
}

export async function fetchMobileBootstrapApi(params?: { week?: string | null; today?: string | null }) {
	const qs = new URLSearchParams();
	if (params?.week) qs.set('week', params.week);
	if (params?.today) qs.set('today', params.today);
	const suffix = qs.toString() ? `?${qs.toString()}` : '';
	return apiRequest<{
		user: import('$lib/types').AuthUser;
		isAdmin: boolean;
		initialTodayIso: string;
		initialWeekMondayIso: string;
		dashboard: import('$lib/types').DashboardPayload;
	}>(`/api/bootstrap${suffix}`, {
		method: 'GET',
		cache: 'no-store'
	});
}

export async function fetchMobileAuthStatusApi() {
	return apiRequest<{
		dbConfigured: boolean;
		user: import('$lib/types').AuthUser | null;
	}>('/api/auth/status', {
		method: 'GET',
		cache: 'no-store'
	});
}

export async function fetchMobileStatsApi(semesterId?: string | null) {
	const suffix = semesterId ? `?semester=${encodeURIComponent(semesterId)}` : '';
	return apiRequest<{
		user: import('$lib/types').AuthUser;
		sharedSemesters: import('$lib/utils/sharedStats').SharedSemesterSummaryOption[];
		selectedSemesterId: string | null;
		stats: import('$lib/utils/sharedStats').SharedSemesterStatsDTO | null;
	}>(`/api/stats${suffix}`, {
		method: 'GET',
		cache: 'no-store'
	});
}

export async function fetchMobileAdminApi(selectedUserId?: string | null) {
	const suffix = selectedUserId ? `?user=${encodeURIComponent(selectedUserId)}` : '';
	return apiRequest<{
		user: import('$lib/types').AuthUser;
		admin: import('$lib/server/admin').AdminDashboardPayload;
	}>(`/api/admin${suffix}`, {
		method: 'GET',
		cache: 'no-store'
	});
}

export async function fetchTimetableImageBlobApi(
	semesterId: string,
	version: string
): Promise<Blob | null> {
	const native = isNativeAndroid();
	const bearerToken = native ? getMobileSessionToken() : null;
	const targetUrl = resolveApiUrl(
		`/api/semesters/${encodeURIComponent(semesterId)}/timetable-image?v=${encodeURIComponent(version)}`
	);
	const res = await fetch(targetUrl, {
		method: 'GET',
		headers: bearerToken ? { Authorization: `Bearer ${bearerToken}` } : undefined
	});
	if (res.status === 404) return null;
	if (!res.ok) {
		if (res.status === 401 && native) {
			clearMobileSessionToken();
		}
		throw new ApiError(`Failed to load timetable image (${res.status})`, res.status);
	}
	return res.blob();
}

export async function uploadTimetableImageApi(
	semesterId: string,
	payload: { blob: Blob; mimeType: string; width: number; height: number }
): Promise<{ ok: boolean; version: string; mimeType: string; sizeBytes: number }> {
	const native = isNativeAndroid();
	const bearerToken = native ? getMobileSessionToken() : null;
	const targetUrl = resolveApiUrl(
		`/api/semesters/${encodeURIComponent(semesterId)}/timetable-image`
	);
	const ext =
		payload.mimeType === 'image/png'
			? 'png'
			: payload.mimeType === 'image/jpeg'
				? 'jpg'
				: 'webp';
	const formData = new FormData();
	formData.append(
		'image',
		new File([payload.blob], `timetable.${ext}`, { type: payload.mimeType })
	);
	formData.append('width', String(payload.width));
	formData.append('height', String(payload.height));

	const res = await fetch(targetUrl, {
		method: 'PUT',
		body: formData,
		headers: bearerToken ? { Authorization: `Bearer ${bearerToken}` } : undefined
	});
	if (!res.ok) {
		if (res.status === 401 && native) {
			clearMobileSessionToken();
		}
		let message = `Upload failed (${res.status})`;
		try {
			const data = (await res.json()) as { message?: string };
			if (data?.message) message = data.message;
		} catch {
			// keep fallback message
		}
		throw new ApiError(message, res.status);
	}
	return (await res.json()) as {
		ok: boolean;
		version: string;
		mimeType: string;
		sizeBytes: number;
	};
}

export async function deleteTimetableImageApi(semesterId: string): Promise<{ ok: boolean }> {
	return apiRequest<{ ok: boolean }>(
		`/api/semesters/${encodeURIComponent(semesterId)}/timetable-image`,
		{
			method: 'DELETE'
		}
	);
}

export async function parseTimetableImageApi(payload: {
	blob: Blob;
	mimeType: string;
}): Promise<{ ok: boolean; rawText: string }> {
	const native = isNativeAndroid();
	const bearerToken = native ? getMobileSessionToken() : null;
	const targetUrl = resolveApiUrl('/api/courses/parse-timetable');
	const ext =
		payload.mimeType === 'image/png'
			? 'png'
			: payload.mimeType === 'image/jpeg'
				? 'jpg'
				: 'webp';
	const formData = new FormData();
	formData.append(
		'image',
		new File([payload.blob], `timetable.${ext}`, { type: payload.mimeType })
	);

	const res = await fetch(targetUrl, {
		method: 'POST',
		body: formData,
		headers: bearerToken ? { Authorization: `Bearer ${bearerToken}` } : undefined
	});
	if (!res.ok) {
		if (res.status === 401 && native) {
			clearMobileSessionToken();
		}
		let message = `Could not read timetable (${res.status})`;
		try {
			const data = (await res.json()) as { message?: string };
			if (data?.message) message = data.message;
		} catch {
			// keep fallback message
		}
		throw new ApiError(message, res.status);
	}
	return (await res.json()) as { ok: boolean; rawText: string };
}
