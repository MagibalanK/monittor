import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthUser } from '$lib/types';
import type { UndoableActivity } from '$lib/types/history';

const holder = vi.hoisted(() => ({ db: null as unknown }));

vi.mock('$lib/server/db', () => ({ getDb: () => holder.db }));

import { createFakeExecutor, type FakeExecutor } from '$lib/server/writes/testUtils';
import {
	createCustomLocationZone,
	deleteCustomLocationZone,
	setCourseLocationZones,
	updateCustomLocationZone
} from './locations';
import { PUT as courseZonesPut } from '../../routes/api/locations/course-zones/+server';
import { POST as zonesPost } from '../../routes/api/locations/zones/+server';
import { DELETE as zoneDelete, PATCH as zonePatch } from '../../routes/api/locations/zones/[id]/+server';

const USER = '11111111-1111-4111-8111-111111111111';
const OTHER_USER = '99999999-9999-4999-8999-999999999999';
const SEM = '22222222-2222-4222-8222-222222222222';
const COURSE = '44444444-4444-4444-8444-444444444444';
const ZONE = '55555555-5555-4555-8555-555555555555';
const ACTIVITY = 'a0000000-0000-4000-8000-000000000001';

const dauthUser = {
	id: USER,
	isDauthUser: true
} as AuthUser;

function fakeDb(options: Parameters<typeof createFakeExecutor>[0] = {}): FakeExecutor {
	const db = createFakeExecutor(options);
	holder.db = db.executor;
	return db;
}

describe('locations server writes (race safety & activity folding)', () => {
	beforeEach(() => {
		fakeDb();
	});

	it('serializes setCourseLocationZones with pg_advisory_xact_lock and folds activityLogs', async () => {
		const db = fakeDb({
			rows: {
				courses: [{ id: COURSE, semesterId: SEM, deletedAt: null }],
				userLocationZones: [{ id: ZONE, userId: USER, deletedAt: null }]
			}
		});

		const activity: UndoableActivity = {
			id: ACTIVITY,
			type: 'COURSE_LOCATION_ZONES_UPDATE',
			semesterId: SEM,
			courseId: COURSE,
			beforeZoneIds: ['preset:nitt_orion'],
			afterZoneIds: ['preset:nitt_orion', ZONE]
		};

		const result = await setCourseLocationZones(
			dauthUser,
			COURSE,
			['preset:nitt_orion', ZONE],
			activity
		);

		expect(result).toEqual(['preset:nitt_orion', ZONE]);
		expect(db.transactions).toBe(1);
		expect(db.executions.some((e) => e.sql.includes('pg_advisory_xact_lock'))).toBe(true);
		expect(db.deletes.some((d) => d.table === 'courseLocationZones')).toBe(true);
		const clzInsert = db.inserts.find((i) => i.table === 'courseLocationZones');
		expect(clzInsert).toBeDefined();
		expect(clzInsert?.viaTx).toBe(true);
		const logInsert = db.inserts.find((i) => i.table === 'activityLogs');
		expect(logInsert).toBeDefined();
		expect(logInsert?.viaTx).toBe(true);
	});

	it('creates a custom location zone with a client-supplied UUID and folds activityLogs', async () => {
		const db = fakeDb({ rows: { userLocationZones: [] } });
		const activity: UndoableActivity = {
			id: ACTIVITY,
			type: 'LOCATION_ZONE_CREATE',
			beforeZone: null,
			afterZone: {
				id: ZONE,
				name: 'CSE Lab',
				latitude: 10.76,
				longitude: 78.81,
				radiusMeters: 90,
				polygon: null,
				isPreset: false,
				editable: true,
				deletable: true
			}
		};

		const created = await createCustomLocationZone(
			USER,
			{
				id: ZONE,
				name: 'CSE Lab',
				latitude: 10.76,
				longitude: 78.81,
				radiusMeters: 90,
				polygon: null
			},
			activity
		);

		expect(created.id).toBe(ZONE);
		expect(db.transactions).toBe(1);
		const zoneInsert = db.inserts.find((i) => i.table === 'userLocationZones');
		expect(zoneInsert?.conflict?.where).toBeDefined();
		expect(db.params(zoneInsert?.conflict?.where)).toEqual([USER]);
		expect(db.inserts.some((i) => i.table === 'activityLogs' && i.viaTx)).toBe(true);
	});

	it('rejects creating a custom location zone whose client UUID belongs to another user', async () => {
		const db = fakeDb({
			rows: { userLocationZones: [{ id: ZONE, userId: OTHER_USER }] }
		});

		await expect(
			createCustomLocationZone(USER, {
				id: ZONE,
				name: 'Hijack',
				latitude: 10.76,
				longitude: 78.81,
				radiusMeters: 90
			})
		).rejects.toThrow(/another user/);
		expect(db.inserts).toHaveLength(0);
	});

	it('updates and soft-deletes a custom location zone with folded activityLogs', async () => {
		const db = fakeDb({
			rows: {
				userLocationZones: [
					{
						id: ZONE,
						userId: USER,
						name: 'Old Lab',
						latitude: 10.76,
						longitude: 78.81,
						radiusMeters: 90,
						polygon: null,
						deletedAt: null
					}
				]
			}
		});

		const updateAct: UndoableActivity = {
			id: ACTIVITY,
			type: 'LOCATION_ZONE_UPDATE',
			beforeZone: {
				id: ZONE,
				name: 'Old Lab',
				latitude: 10.76,
				longitude: 78.81,
				radiusMeters: 90,
				polygon: null,
				isPreset: false,
				editable: true,
				deletable: true
			},
			afterZone: {
				id: ZONE,
				name: 'New Lab',
				latitude: 10.76,
				longitude: 78.81,
				radiusMeters: 110,
				polygon: null,
				isPreset: false,
				editable: true,
				deletable: true
			}
		};

		const updated = await updateCustomLocationZone(
			USER,
			ZONE,
			{ name: 'New Lab', radiusMeters: 110 },
			updateAct
		);
		expect(updated.name).toBe('New Lab');
		expect(db.inserts.some((i) => i.table === 'activityLogs' && i.viaTx)).toBe(true);

		await deleteCustomLocationZone(USER, ZONE, {
			id: 'a0000000-0000-4000-8000-000000000002',
			type: 'LOCATION_ZONE_DELETE',
			beforeZone: updated,
			afterZone: null,
			droppedCourseIds: []
		});
		expect(db.deletes.some((d) => d.table === 'courseLocationZones')).toBe(true);
		expect(db.updates.some((u) => u.table === 'userLocationZones')).toBe(true);
	});

	it('rejects mismatched Activity types on location routes with 400 before touching DB', async () => {
		const wrongActivity = { id: ACTIVITY, type: 'ATTENDANCE' };
		const db = fakeDb();
		const call = (handler: (args: never) => Promise<Response>, body: unknown) =>
			handler({
				locals: { user: dauthUser },
				params: { id: ZONE },
				request: { json: async () => body } as Request
			} as never);

		for (const [handler, body] of [
			[zonesPost, { name: 'A', latitude: 10, longitude: 78, activity: wrongActivity }],
			[zonePatch, { name: 'B', activity: wrongActivity }],
			[zoneDelete, { activity: wrongActivity }],
			[courseZonesPut, { courseId: COURSE, zoneIds: [], activity: wrongActivity }]
		] as const) {
			await expect(call(handler as (args: never) => Promise<Response>, body)).rejects.toMatchObject({
				status: 400
			});
		}

		expect(db.transactions).toBe(0);
		expect(db.selectWheres).toHaveLength(0);
		expect(db.inserts).toHaveLength(0);
	});
});
