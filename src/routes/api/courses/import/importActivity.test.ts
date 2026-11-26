import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthUser } from '$lib/types';
import type { UndoableActivity } from '$lib/types/history';

const holder = vi.hoisted(() => ({ db: null as unknown }));

vi.mock('$lib/server/db', () => ({ getDb: () => holder.db }));

import { createFakeExecutor, type FakeExecutor } from '$lib/server/writes/testUtils';
import { POST } from './+server';

const USER = '11111111-1111-4111-8111-111111111111';
const SEM = '22222222-2222-4222-8222-222222222222';
const OTHER_SEM = '33333333-3333-4333-8333-333333333333';
const ACTIVITY_ID = 'a0000000-0000-4000-8000-000000000001';
const user = { id: USER, defaultThreshold: 60, defaultOdIsPresent: true } as AuthUser;

const request = (body: unknown) =>
	({ json: async () => body }) as Parameters<typeof POST>[0]['request'];
const post = (body: unknown) =>
	POST({ locals: { user }, request: request(body) } as never);

function courseId(index: number): string {
	return `c0000000-0000-4000-8000-${String(index).padStart(12, '0')}`;
}

function inputs() {
	return Array.from({ length: 8 }, (_, index) => ({
		id: courseId(index),
		semesterId: SEM,
		name: `Course ${index}`,
		color: '#86EFAC',
		iconSvg: 'book-open',
		threshold: 60,
		odIsPresent: true,
		schedules: []
	}));
}

function activity(ids: string[], overrides: Record<string, unknown> = {}): UndoableActivity {
	return {
		id: ACTIVITY_ID,
		type: 'COURSES_IMPORT',
		semesterId: SEM,
		courses: ids.map((id) => ({ id })),
		...overrides
	} as UndoableActivity;
}

function fakeDb(): FakeExecutor {
	const db = createFakeExecutor({
		rows: { semesters: [{ id: SEM, userId: USER, name: 'Autumn', startDate: '2026-08-01', endDate: '2026-12-31' }] }
	});
	holder.db = db.executor;
	return db;
}

function operationCount(db: FakeExecutor): number {
	return (
		db.transactions +
		db.selectWheres.length +
		db.inserts.length +
		db.updates.length +
		db.deletes.length +
		db.executions.length
	);
}

describe('courses import Activity folding', () => {
	let db: FakeExecutor;

	beforeEach(() => {
		db = fakeDb();
	});

	it('writes Courses, Schedules and the Activity log in one CTE execution', async () => {
		const courses = inputs();
		const importActivity = activity(courses.map((course) => course.id));

		const response = await post({ semesterId: SEM, courses, activity: importActivity });

		expect(response.status).toBe(201);
		expect(db.transactions).toBe(0);
		expect(db.executions).toHaveLength(1);
		const [{ sql, params }] = db.executions;
		expect(sql).toContain('INSERT INTO courses');
		expect(sql).toContain('INSERT INTO activity_logs');
		expect(sql).toContain('WHERE activity_logs.user_id =');
		expect(params).toEqual(
			expect.arrayContaining([
				ACTIVITY_ID,
				USER,
				'COURSES_IMPORT',
				SEM,
				JSON.stringify(importActivity)
			])
		);
	});

	it('rejects a mismatched Activity with a typed 400 before any write', async () => {
		const courses = inputs();
		const ids = courses.map((course) => course.id);
		const cases: { name: string; activity: UndoableActivity }[] = [
			{ name: 'wrong type', activity: activity(ids, { type: 'COURSE_CREATE' }) },
			{ name: 'invalid id', activity: activity(ids, { id: 'not-a-uuid' }) },
			{ name: 'wrong Semester', activity: activity(ids, { semesterId: OTHER_SEM }) },
			{
				name: 'extra Course id',
				activity: activity([...ids, 'd0000000-0000-4000-8000-000000000001'])
			},
			{ name: 'missing Course id', activity: activity(ids.slice(1)) }
		];

		for (const { name, activity: bad } of cases) {
			const fresh = fakeDb();
			await expect(
				post({ semesterId: SEM, courses, activity: bad })
			).rejects.toMatchObject({
				status: 400,
				body: { message: expect.stringContaining('Activity') }
			});
			expect({ name, operations: operationCount(fresh) }).toEqual({ name, operations: 0 });
		}
	});
});
