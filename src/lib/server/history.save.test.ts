import { beforeEach, describe, expect, it, vi } from 'vitest';

const holder = vi.hoisted(() => ({ db: null as unknown }));

vi.mock('$lib/server/db', () => ({ getDb: () => holder.db }));

import { recordActivityLog } from './history';
import { createFakeExecutor } from './writes/testUtils';

const USER = '11111111-1111-4111-8111-111111111111';
const SEM = '22222222-2222-4222-8222-222222222222';
const DAY_START = new Date('2026-11-26T00:00:00.000Z');

const activity = {
	id: 'a0000000-0000-4000-8000-000000000001',
	type: 'ATTENDANCE',
	semesterId: SEM
} as never;

function operationCount(db: ReturnType<typeof createFakeExecutor>): number {
	return db.selectWheres.length + db.inserts.length + db.updates.length + db.deletes.length;
}

describe('forward activity save database work', () => {
	let db: ReturnType<typeof createFakeExecutor>;

	beforeEach(() => {
		db = createFakeExecutor({
			rows: {
				semesters: [{ id: SEM, userId: USER }],
				courses: [{ id: '44444444-4444-4444-8444-444444444444', semesterId: SEM }]
			}
		});
		holder.db = db.executor;
	});

	it('writes only the Activity log when a forward save carries a day start', async () => {
		await recordActivityLog(USER, activity, DAY_START);

		expect(operationCount(db)).toBe(1);
		expect(db.inserts.map((entry) => entry.table)).toEqual(['activityLogs']);
		expect(db.selectWheres).toEqual([]);
		expect(db.deletes).toEqual([]);
	});

	it('scopes the conflict update to the owning user', async () => {
		await recordActivityLog(USER, activity);

		const log = db.inserts[0];
		expect(log.conflict).toBeDefined();
		expect(db.params(log.conflict!.where)).toEqual([USER]);
	});

	it('uses an explicitly supplied executor instead of the default database', async () => {
		const tx = createFakeExecutor();
		await recordActivityLog(USER, activity, undefined, tx.executor);

		expect(operationCount(db)).toBe(0);
		expect(tx.inserts.map((entry) => entry.table)).toEqual(['activityLogs']);
		expect(tx.inserts[0].values).toMatchObject({
			id: 'a0000000-0000-4000-8000-000000000001',
			userId: USER,
			undone: false
		});
		expect(tx.params(tx.inserts[0].conflict!.where)).toEqual([USER]);
	});
});
