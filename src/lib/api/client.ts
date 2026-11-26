import type { PreferencePatch } from '$lib/preferences';
import type { AttendanceRecordDTO, RawCourseDTO } from '$lib/types';
import type { ActivityDirection, UndoableActivity } from '$lib/types/history';
import type { AttendanceStatus, DayOfWeek } from '$lib/utils/calculations';

async function apiRequest<T>(url: string, init: RequestInit): Promise<T> {
	const res = await fetch(url, {
		...init,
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
		throw new Error(message);
	}

	return (await res.json()) as T;
}

export async function fetchSemesterDataApi(semesterId: string) {
	return apiRequest<{ rawCourses: RawCourseDTO[]; records: AttendanceRecordDTO[] }>(
		`/api/dashboard?semesterId=${encodeURIComponent(semesterId)}`,
		{ method: 'GET' }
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
	}
) {
	return apiRequest<SemesterMutationResponse>(`/api/semesters/${id}`, {
		method: 'PATCH',
		body: JSON.stringify(payload)
	});
}

export async function deleteSemesterApi(id: string) {
	return apiRequest<SemesterMutationResponse>(`/api/semesters/${id}`, {
		method: 'DELETE'
	});
}

export async function createCourseApi(payload: {
	id?: string;
	semesterId: string;
	name: string;
	color: string;
	iconSvg: string;
	threshold: number;
	odIsPresent: boolean;
	schedules: { id?: string; day: DayOfWeek; startTime?: string | null; endTime?: string | null }[];
}) {
	return apiRequest<{ course: { id: string } }>('/api/courses', {
		method: 'POST',
		body: JSON.stringify(payload)
	});
}

export async function updateCourseApi(
	id: string,
	payload: {
		name: string;
		color: string;
		iconSvg: string;
		threshold: number;
		odIsPresent: boolean;
		schedules: { id?: string; day: DayOfWeek; startTime?: string | null; endTime?: string | null }[];
	}
) {
	return apiRequest<{ ok: boolean }>(`/api/courses/${id}`, {
		method: 'PATCH',
		body: JSON.stringify(payload)
	});
}

export async function deleteCourseApi(id: string) {
	return apiRequest<{ ok: boolean }>(`/api/courses/${id}`, {
		method: 'DELETE'
	});
}

export async function addCompScheduleApi(payload: {
	id?: string;
	courseId: string;
	specificDate: string;
	startTime?: string | null;
	endTime?: string | null;
}) {
	return apiRequest<{ schedule: { id: string } }>('/api/schedules', {
		method: 'POST',
		body: JSON.stringify(payload)
	});
}

export async function deleteCompScheduleApi(scheduleId: string) {
	return apiRequest<{ ok: boolean }>(`/api/schedules/${scheduleId}`, {
		method: 'DELETE'
	});
}

export async function markAttendanceApi(payload: {
	scheduleId: string;
	date: string;
	status: AttendanceStatus;
}) {
	return apiRequest<{ record: unknown }>('/api/attendance', {
		method: 'PUT',
		body: JSON.stringify(payload)
	});
}

export async function unmarkAttendanceApi(payload: { scheduleId: string; date: string }) {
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
}) {
	return apiRequest<{ cancelledRecord: AttendanceRecordDTO; compSchedule: { id: string } }>(
		'/api/attendance',
		{
			method: 'POST',
			body: JSON.stringify(payload)
		}
	);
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
