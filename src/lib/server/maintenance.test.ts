import { afterEach, describe, expect, it, vi } from 'vitest';

const holder = vi.hoisted(() => ({ db: null as unknown }));

vi.mock('$lib/server/db', () => ({ getDb: () => holder.db }));

import { maybePurgeExpiredSoftDeletes } from './maintenance';
import { createFakeExecutor } from './writes/testUtils';

const USER_A = '11111111-1111-4111-8111-111111111111';
const USER_B = '22222222-2222-4222-8222-222222222222';
const SEM = '33333333-3333-4333-8333-333333333333';
const COURSE = '44444444-4444-4444-8444-444444444444';

function operationCount(db: ReturnType<typeof createFakeExecutor>): number {
	return db.selectWheres.length + db.deletes.length;
}

afterEach(() => {
	vi.useRealTimers();
});

describe('maybePurgeExpiredSoftDeletes', () => {
	it('runs cleanup at most once per user per app-local day and uses local midnight', async () => {
		const db = createFakeExecutor({
			rows: {
				semesters: [
					{ id: SEM, userId: USER_A },
					{ id: `${SEM}b`, userId: USER_B }
				],
				courses: [
					{ id: COURSE, semesterId: SEM },
					{ id: `${COURSE}b`, semesterId: `${SEM}b` }
				]
			}
		});
		holder.db = db.executor;
		vi.useFakeTimers();
		vi.setSystemTime(new Date('2026-11-26T12:00:00.000Z'));

		await maybePurgeExpiredSoftDeletes(USER_A);
		expect(operationCount(db)).toBe(9); // 2 selects + 7 deletes (including sharedCancellations)
		expect(db.deletes.map((d) => d.table)).toContain('sharedCancellations');
		// 2026-11-26 in Asia/Kolkata starts at 2026-11-25T18:30:00.000Z.
		expect(db.params(db.deletes[0].where)).toContain('2026-11-25T18:30:00.000Z');

		await maybePurgeExpiredSoftDeletes(USER_A);
		expect(operationCount(db)).toBe(9);

		await maybePurgeExpiredSoftDeletes(USER_B);
		expect(operationCount(db)).toBe(18);

		// 2026-11-26T19:00Z is already 2026-11-27 in Asia/Kolkata.
		vi.setSystemTime(new Date('2026-11-26T19:00:00.000Z'));
		await maybePurgeExpiredSoftDeletes(USER_A);
		expect(operationCount(db)).toBe(27);
	});
});
