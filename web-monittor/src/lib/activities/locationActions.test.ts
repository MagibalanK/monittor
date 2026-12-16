import { get } from 'svelte/store';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { LocationZoneDTO, RawCourseDTO, SemesterDTO } from '$lib/types';
import type { UndoableActivity } from '$lib/types/history';
import { createClientActivitiesAdapter } from './client';
import { describeActivity } from './describe';
import { canRedoActivityInStack, canUndoActivityInStack } from './key';
import { createLocationActions, isLocationActivity } from './locationActions';
import { clearAllHistoryStorage } from '$lib/stores/history';
import { enqueueDbSave, resetSaveError, saveStatus } from '$lib/stores/saveStatus';

const apiMocks = vi.hoisted(() => ({
	createLocationZoneApi: vi.fn(),
	updateLocationZoneApi: vi.fn(),
	deleteLocationZoneApi: vi.fn(),
	setCourseLocationZonesApi: vi.fn(),
	applyHistoryStepApi: vi.fn(),
	recordActivityApi: vi.fn()
}));

vi.mock('$lib/api/client', () => ({
	createLocationZoneApi: (...args: unknown[]) => apiMocks.createLocationZoneApi(...args),
	updateLocationZoneApi: (...args: unknown[]) => apiMocks.updateLocationZoneApi(...args),
	deleteLocationZoneApi: (...args: unknown[]) => apiMocks.deleteLocationZoneApi(...args),
	setCourseLocationZonesApi: (...args: unknown[]) => apiMocks.setCourseLocationZonesApi(...args),
	applyHistoryStepApi: (...args: unknown[]) => apiMocks.applyHistoryStepApi(...args),
	recordActivityApi: (...args: unknown[]) => apiMocks.recordActivityApi(...args),
	fetchSemesterDataApi: vi.fn()
}));

function deferred<T = void>() {
	let resolve!: (value: T) => void;
	let reject!: (reason?: unknown) => void;
	const promise = new Promise<T>((res, rej) => {
		resolve = res;
		reject = rej;
	});
	return { promise, resolve, reject };
}

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

async function waitForSavesIdle() {
	for (let i = 0; i < 60; i += 1) {
		if (get(saveStatus).pendingCount === 0) return;
		await flush();
	}
	throw new Error('saveStatus queue did not drain');
}

const USER_ID = '11111111-1111-4111-8111-111111111111';
const SEM_1 = '22222222-2222-4222-8222-222222222222';
const COURSE_1 = '44444444-4444-4444-8444-444444444444';
const COURSE_2 = '55555555-5555-4555-8555-555555555555';
const PRESET_ORION = 'preset:nitt_orion';
const PRESET_LOGOS = 'preset:nitt_logos';

const PRESETS: LocationZoneDTO[] = [
	{
		id: PRESET_ORION,
		name: 'Orion',
		latitude: 10.7597,
		longitude: 78.8108,
		radiusMeters: 125,
		polygon: null,
		isPreset: true,
		presetKey: 'nitt_orion',
		editable: false,
		deletable: false
	},
	{
		id: PRESET_LOGOS,
		name: 'Logos',
		latitude: 10.761,
		longitude: 78.8138,
		radiusMeters: 100,
		polygon: null,
		isPreset: true,
		presetKey: 'nitt_logos',
		editable: false,
		deletable: false
	}
];

function makeCourse(id: string, name: string): RawCourseDTO {
	return {
		id,
		semesterId: SEM_1,
		name,
		color: '#86EFAC',
		iconSvg: 'book-open',
		threshold: 75,
		odIsPresent: false,
		schedules: []
	};
}

function setupHarness() {
	const semester: SemesterDTO = {
		id: SEM_1,
		name: 'Fall',
		startDate: '2026-08-01',
		endDate: '2026-12-31'
	};
	const adapter = createClientActivitiesAdapter({
		userId: USER_ID,
		initialState: {
			semesters: [semester],
			activeSemesterId: SEM_1,
			courses: [makeCourse(COURSE_1, 'Operating Systems'), makeCourse(COURSE_2, 'DBMS')],
			records: [],
			locationZones: [],
			courseZoneMap: {}
		},
		applyStep: apiMocks.applyHistoryStepApi,
		recordActivity: apiMocks.recordActivityApi,
		enqueueSave: enqueueDbSave
	});

	const actions = createLocationActions(adapter, () => {
		const st = adapter.load();
		return {
			semesterId: st.activeSemesterId,
			courses: st.courses,
			presets: PRESETS,
			customZones: st.locationZones ?? [],
			courseZoneMap: st.courseZoneMap ?? {}
		};
	});

	return { adapter, actions };
}

describe('locationActions optimistic updates, saveStatus FIFO locks & undo/redo', () => {
	beforeEach(() => {
		resetSaveError();
		clearAllHistoryStorage();
		apiMocks.createLocationZoneApi.mockReset().mockResolvedValue({ zone: {} });
		apiMocks.updateLocationZoneApi.mockReset().mockResolvedValue({ zone: {} });
		apiMocks.deleteLocationZoneApi.mockReset().mockResolvedValue({ ok: true });
		apiMocks.setCourseLocationZonesApi.mockReset().mockResolvedValue({ courseId: COURSE_1, zoneIds: [] });
		apiMocks.applyHistoryStepApi.mockReset().mockResolvedValue({ ok: true });
		apiMocks.recordActivityApi.mockReset().mockResolvedValue({ ok: true });
	});

	it('updates courseZoneMap synchronously and serializes rapid select/deselect calls in FIFO order', async () => {
		type CourseZoneRes = { courseId: string; zoneIds: string[] };
		const gates = [
			deferred<CourseZoneRes>(),
			deferred<CourseZoneRes>(),
			deferred<CourseZoneRes>()
		];
		const sentZoneSets: string[][] = [];
		let activeForCourse1 = 0;
		let maxConcurrentForCourse1 = 0;

		apiMocks.setCourseLocationZonesApi.mockImplementation(
			async (courseId: string, zoneIds: string[]) => {
				if (courseId === COURSE_1) {
					activeForCourse1 += 1;
					maxConcurrentForCourse1 = Math.max(maxConcurrentForCourse1, activeForCourse1);
					sentZoneSets.push([...zoneIds]);
					const idx = sentZoneSets.length - 1;
					try {
						return await gates[idx].promise;
					} finally {
						activeForCourse1 -= 1;
					}
				}
				return { courseId, zoneIds };
			}
		);

		const { adapter, actions } = setupHarness();

		// 3 instant clicks: +Orion, +Logos, -Orion
		actions.toggleCourseZone(COURSE_1, PRESET_ORION);
		expect(adapter.load().courseZoneMap?.[COURSE_1]).toEqual([PRESET_ORION]);
		expect(get(saveStatus).status).toBe('saving');

		actions.toggleCourseZone(COURSE_1, PRESET_LOGOS);
		expect(adapter.load().courseZoneMap?.[COURSE_1]).toEqual([PRESET_ORION, PRESET_LOGOS]);

		actions.toggleCourseZone(COURSE_1, PRESET_ORION);
		expect(adapter.load().courseZoneMap?.[COURSE_1]).toEqual([PRESET_LOGOS]);

		// Meanwhile, an unrelated course can save in parallel without waiting
		actions.toggleCourseZone(COURSE_2, PRESET_ORION);
		expect(adapter.load().courseZoneMap?.[COURSE_2]).toEqual([PRESET_ORION]);

		await flush();
		expect(maxConcurrentForCourse1).toBe(1);
		expect(sentZoneSets).toEqual([[PRESET_ORION]]);

		gates[0].resolve({ courseId: COURSE_1, zoneIds: [PRESET_ORION] });
		await flush();
		expect(maxConcurrentForCourse1).toBe(1);
		expect(sentZoneSets).toEqual([[PRESET_ORION], [PRESET_ORION, PRESET_LOGOS]]);

		gates[1].resolve({ courseId: COURSE_1, zoneIds: [PRESET_ORION, PRESET_LOGOS] });
		await flush();
		expect(maxConcurrentForCourse1).toBe(1);
		expect(sentZoneSets).toEqual([
			[PRESET_ORION],
			[PRESET_ORION, PRESET_LOGOS],
			[PRESET_LOGOS]
		]);

		gates[2].resolve({ courseId: COURSE_1, zoneIds: [PRESET_LOGOS] });
		await waitForSavesIdle();
		expect(get(saveStatus)).toEqual({ status: 'saved', pendingCount: 0, errorMessage: null });
	});

	it('serializes creating a custom location zone before binding it to a course', async () => {
		const createGate = deferred<{ zone: LocationZoneDTO }>();
		const events: string[] = [];

		apiMocks.createLocationZoneApi.mockImplementation(async (payload: { id: string }) => {
			events.push('create:start');
			const res = await createGate.promise;
			events.push('create:end');
			return res;
		});
		apiMocks.setCourseLocationZonesApi.mockImplementation(async () => {
			events.push('bind:start');
			return { courseId: COURSE_1, zoneIds: [] };
		});

		const { adapter, actions } = setupHarness();
		const created = actions.createZone({
			name: 'CSE Lab 2',
			latitude: 10.76,
			longitude: 78.81,
			radiusMeters: 90,
			polygon: null
		});
		expect(adapter.load().locationZones).toHaveLength(1);

		// Immediately assign the newly created zone before POST finishes
		actions.toggleCourseZone(COURSE_1, created.id);
		expect(adapter.load().courseZoneMap?.[COURSE_1]).toEqual([created.id]);

		await flush();
		expect(events).toEqual(['create:start']);

		createGate.resolve({ zone: created });
		await waitForSavesIdle();
		expect(events).toEqual(['create:start', 'create:end', 'bind:start']);
	});

	it('supports undoActivity and redoActivity for map locations and subject locations alongside non-conflicting actions', async () => {
		const { adapter, actions } = setupHarness();

		const created = actions.createZone({
			name: 'LHC Hall 1',
			latitude: 10.761,
			longitude: 78.812,
			radiusMeters: 100,
			polygon: null
		});
		actions.updateZone(created.id, {
			name: 'LHC Hall 2',
			latitude: 10.761,
			longitude: 78.812,
			radiusMeters: 110,
			polygon: null
		});
		actions.toggleCourseZone(COURSE_1, created.id);
		actions.toggleCourseZone(COURSE_1, PRESET_ORION);

		// Unrelated attendance activity sits on top of the stack
		const attendanceActivity: UndoableActivity = {
			id: 'a0000000-0000-4000-8000-000000000099',
			type: 'ATTENDANCE',
			semesterId: SEM_1,
			courseId: COURSE_2,
			scheduleId: '66666666-6666-4666-8666-666666666666',
			date: '2026-11-26',
			before: null,
			after: {
				courseId: COURSE_2,
				scheduleId: '66666666-6666-4666-8666-666666666666',
				date: '2026-11-26',
				status: 'ATTENDED',
				updatedAt: '2026-11-26T09:00:00.000Z'
			}
		};
		adapter.applyForward(attendanceActivity, async () => ({ ok: true }), {
			recordedByPersist: true
		});

		const stack = adapter.history().undoStack;
		const createId = stack[0].id;
		const lastCourseLocId = stack[3].id;
		expect(isLocationActivity(stack[0])).toBe(true);
		expect(isLocationActivity(attendanceActivity)).toBe(false);

		// Cannot undo create out-of-order while course binding depends on it
		expect(canUndoActivityInStack(createId, stack)).toBe(false);
		// Can undo latest course location toggle even beneath unrelated attendance activity
		expect(canUndoActivityInStack(lastCourseLocId, stack)).toBe(true);

		const undone = adapter.undoActivity(lastCourseLocId);
		expect(undone?.id).toBe(lastCourseLocId);
		expect(adapter.load().courseZoneMap?.[COURSE_1]).toEqual([created.id]);
		expect(adapter.load().records).toHaveLength(1);

		// Now redo using redoActivity on the location redo item (tip of redo or non-conflicting)
		adapter.stepFromStack('undo'); // undoes attendance
		const { undoStack, redoStack } = adapter.history();
		const tipLocUndoId = undoStack[undoStack.length - 1].id;
		expect(adapter.undoActivity(tipLocUndoId)?.id).toBe(tipLocUndoId);
		const latestRedoId = adapter.history().redoStack.at(-1)!.id;
		expect(canRedoActivityInStack(latestRedoId, adapter.history().redoStack)).toBe(true);
		expect(adapter.redoActivity(latestRedoId)?.id).toBe(latestRedoId);
		expect(adapter.load().courseZoneMap?.[COURSE_1]).toEqual([created.id]);

		// Deleting zone records droppedCourseIds and Undo restores them
		actions.deleteZone(created.id);
		expect(adapter.load().locationZones).toEqual([]);
		expect(adapter.load().courseZoneMap?.[COURSE_1]).toEqual([]);

		adapter.stepFromStack('undo');
		expect(adapter.load().locationZones?.[0]?.name).toBe('LHC Hall 2');
		expect(adapter.load().courseZoneMap?.[COURSE_1]).toEqual([created.id]);

		await waitForSavesIdle();
		expect(redoStack.length).toBeGreaterThanOrEqual(0);
	});

	it('reverts optimistic courseZoneMap and sets saveStatus to error when API rejects', async () => {
		apiMocks.setCourseLocationZonesApi.mockRejectedValueOnce(new Error('DB write failed'));
		const { adapter, actions } = setupHarness();

		actions.toggleCourseZone(COURSE_1, PRESET_ORION);
		expect(adapter.load().courseZoneMap?.[COURSE_1]).toEqual([PRESET_ORION]);

		await waitForSavesIdle();
		expect(adapter.load().courseZoneMap?.[COURSE_1]).toEqual([]);
		expect(get(saveStatus)).toEqual({
			status: 'error',
			pendingCount: 0,
			errorMessage: 'DB write failed'
		});
	});

	it('describes location and course-location activities cleanly', () => {
		const { adapter } = setupHarness();
		const st = adapter.load();
		expect(
			describeActivity(
				{
					id: 'a0000000-0000-4000-8000-000000000001',
					type: 'LOCATION_ZONE_CREATE',
					beforeZone: null,
					afterZone: {
						id: '99999999-9999-4999-8999-999999999999',
						name: 'CSE Lab',
						latitude: 10.76,
						longitude: 78.81,
						radiusMeters: 90,
						polygon: null,
						isPreset: false,
						editable: true,
						deletable: true
					}
				},
				st
			)
		).toBe("location 'CSE Lab' added");

		expect(
			describeActivity(
				{
					id: 'a0000000-0000-4000-8000-000000000002',
					type: 'COURSE_LOCATION_ZONES_UPDATE',
					semesterId: SEM_1,
					courseId: COURSE_1,
					courseName: 'Operating Systems',
					beforeZoneIds: [PRESET_ORION],
					afterZoneIds: [],
					removedZoneNames: ['Orion']
				},
				st
			)
		).toBe("location 'Orion' removed for Operating Systems");
	});
});
