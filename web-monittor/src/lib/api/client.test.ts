import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
	addCompScheduleApi,
	createCourseApi,
	createSemesterApi,
	deleteClassNoteApi,
	deleteCompScheduleApi,
	deleteCourseApi,
	deleteSemesterApi,
	fetchSemesterDataApi,
	importCoursesApi,
	markAttendanceApi,
	markHolidaysApi,
	reportClientSurfaceApi,
	rescheduleClassApi,
	saveClassNoteApi,
	unmarkAttendanceApi,
	updateCourseApi,
	updatePreferencesApi,
	updateSemesterApi
} from './client';
import type { UndoableActivity } from '$lib/types/history';

const fetchMock = vi.fn(async (_url: string, _init: RequestInit) => ({
	ok: true,
	json: async () => ({ ok: true, rawCourses: [], records: [] })
}));

beforeEach(() => {
	fetchMock.mockClear();
	vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
	vi.unstubAllGlobals();
});

describe('apiRequest transport hints', () => {
	it('sets keepalive on mutating requests and leaves reads untouched', async () => {
		await updatePreferencesApi({ themeMode: 'dark' });

		const [mutatingUrl, mutatingInit] = fetchMock.mock.calls[0];
		expect(mutatingUrl).toBe('/api/preferences');
		expect(mutatingInit.method).toBe('PATCH');
		expect(mutatingInit.keepalive).toBe(true);
		expect(mutatingInit.headers).toEqual({ 'Content-Type': 'application/json' });

		await fetchSemesterDataApi('22222222-2222-4222-8222-222222222222');

		const [readUrl, readInit] = fetchMock.mock.calls[1];
		expect(readUrl).toContain('/api/dashboard?semesterId=');
		expect(readInit.method).toBe('GET');
		expect(readInit).not.toHaveProperty('keepalive');
	});

	it('omits keepalive for bodies above the browser limit', async () => {
		await importCoursesApi({
			semesterId: '22222222-2222-4222-8222-222222222222',
			courses: [
				{
					name: 'x'.repeat(70000),
					color: '#ffffff',
					iconSvg: 'book-open',
					threshold: 75,
					odIsPresent: true,
					schedules: []
				}
			]
		});

		const [, init] = fetchMock.mock.calls[0];
		expect(init.method).toBe('POST');
		expect(init).not.toHaveProperty('keepalive');
	});

	it('sends the Activity with the import in one request', async () => {
		const semesterId = '22222222-2222-4222-8222-222222222222';
		const activity = {
			id: 'a0000000-0000-4000-8000-000000000001',
			type: 'COURSES_IMPORT',
			semesterId,
			courses: []
		} as UndoableActivity;

		await importCoursesApi({ semesterId, courses: [], activity });

		expect(fetchMock).toHaveBeenCalledTimes(1);
		const [url, init] = fetchMock.mock.calls[0];
		expect(url).toBe('/api/courses/import');
		expect(JSON.parse(init.body as string)).toEqual({ semesterId, courses: [], activity });
	});

	it('sends the Activity with every forward write in a single request', async () => {
		const semesterId = '22222222-2222-4222-8222-222222222222';
		const courseId = '44444444-4444-4444-8444-444444444444';
		const scheduleId = '66666666-6666-4666-8666-666666666666';
		const activity = {
			id: 'a0000000-0000-4000-8000-000000000001',
			type: 'ATTENDANCE',
			semesterId,
			courseId,
			scheduleId,
			date: '2026-11-26',
			before: null,
			after: null
		} as UndoableActivity;
		const coursePayload = {
			name: 'Math',
			color: '#ffffff',
			iconSvg: 'book-open',
			threshold: 75,
			odIsPresent: false,
			schedules: []
		};
		const cases: {
			name: string;
			url: string;
			method: string;
			call: () => Promise<unknown>;
		}[] = [
			{
				name: 'createSemesterApi',
				url: '/api/semesters',
				method: 'POST',
				call: () => createSemesterApi({ name: 'Spring', startDate: '2027-01-01', endDate: '2027-05-31', activity })
			},
			{
				name: 'updateSemesterApi',
				url: `/api/semesters/${semesterId}`,
				method: 'PATCH',
				call: () => updateSemesterApi(semesterId, { name: 'Spring', activity })
			},
			{
				name: 'deleteSemesterApi',
				url: `/api/semesters/${semesterId}`,
				method: 'DELETE',
				call: () => deleteSemesterApi(semesterId, activity)
			},
			{
				name: 'createCourseApi',
				url: '/api/courses',
				method: 'POST',
				call: () => createCourseApi({ semesterId, ...coursePayload, activity })
			},
			{
				name: 'updateCourseApi',
				url: `/api/courses/${courseId}`,
				method: 'PATCH',
				call: () => updateCourseApi(courseId, { ...coursePayload, activity })
			},
			{
				name: 'deleteCourseApi',
				url: `/api/courses/${courseId}`,
				method: 'DELETE',
				call: () => deleteCourseApi(courseId, activity)
			},
			{
				name: 'addCompScheduleApi',
				url: '/api/schedules',
				method: 'POST',
				call: () => addCompScheduleApi({ courseId, specificDate: '2026-11-26', activity })
			},
			{
				name: 'deleteCompScheduleApi',
				url: `/api/schedules/${scheduleId}`,
				method: 'DELETE',
				call: () => deleteCompScheduleApi(scheduleId, activity)
			},
			{
				name: 'markAttendanceApi',
				url: '/api/attendance',
				method: 'PUT',
				call: () => markAttendanceApi({ scheduleId, date: '2026-11-26', status: 'ATTENDED', activity })
			},
			{
				name: 'unmarkAttendanceApi',
				url: '/api/attendance',
				method: 'DELETE',
				call: () => unmarkAttendanceApi({ scheduleId, date: '2026-11-26', activity })
			},
			{
				name: 'rescheduleClassApi',
				url: '/api/attendance',
				method: 'POST',
				call: () => rescheduleClassApi({ scheduleId, sourceDate: '2026-11-26', targetDate: '2026-11-28', activity })
			},
			{
				name: 'saveClassNoteApi',
				url: '/api/notes',
				method: 'PUT',
				call: () => saveClassNoteApi({ scheduleId, date: '2026-11-26', note: 'Quiz prep', activity })
			},
			{
				name: 'deleteClassNoteApi',
				url: '/api/notes',
				method: 'DELETE',
				call: () => deleteClassNoteApi({ scheduleId, date: '2026-11-26', activity })
			},
			{
				name: 'markHolidaysApi',
				url: '/api/attendance/holidays',
				method: 'PUT',
				call: () =>
					markHolidaysApi({
						semesterId,
						entries: [{ scheduleId, date: '2026-11-26' }],
						activity
					})
			}
		];

		for (const testCase of cases) {
			fetchMock.mockClear();
			await testCase.call();
			expect(fetchMock, testCase.name).toHaveBeenCalledTimes(1);
			const [url, init] = fetchMock.mock.calls[0];
			expect({ name: testCase.name, url, method: init.method }).toEqual({
				name: testCase.name,
				url: testCase.url,
				method: testCase.method
			});
			expect(JSON.parse(init.body as string).activity, testCase.name).toEqual(activity);
		}
	});

	it('posts client surface telemetry via reportClientSurfaceApi', async () => {
		await reportClientSurfaceApi({ surface: 'standalone', installed: true });
		expect(fetchMock).toHaveBeenCalledTimes(1);
		const [url, init] = fetchMock.mock.calls[0];
		expect(url).toBe('/api/client-surface');
		expect(init.method).toBe('POST');
		expect(init.keepalive).toBe(true);
		expect(JSON.parse(init.body as string)).toEqual({ surface: 'standalone', installed: true });
	});
});
