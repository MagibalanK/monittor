import { describe, expect, it } from 'vitest';
import { SemesterWrites } from './semester';
import { createFakeExecutor } from './testUtils';

const USER = '11111111-1111-4111-8111-111111111111';
const SEM = '22222222-2222-4222-8222-222222222222';
const OTHER = '33333333-3333-4333-8333-333333333333';
const LATE = '44444444-4444-4444-8444-444444444444';

function semesterRow(id: string, startDate: string, createdAt: string) {
	return {
		id,
		userId: USER,
		name: id,
		startDate,
		endDate: '2026-12-31',
		deletedAt: null,
		createdAt: new Date(createdAt)
	};
}

describe('Semester writes', () => {
	it('rejects a calendar-invalid date without writing', async () => {
		const db = createFakeExecutor();
		await expect(
			SemesterWrites.create(
				{ name: 'Autumn', startDate: '2026-02-30', endDate: '2026-12-31' },
				{ userId: USER, executor: db.executor }
			)
		).rejects.toMatchObject({ code: 'invalid' });
		expect(db.executions).toHaveLength(0);
	});

	it('creates a Semester in one CTE, makes it active and reports the resolved id', async () => {
		const db = createFakeExecutor({ rows: { users: [{ id: USER, activeSemesterId: null }] } });
		const { semester, activeSemesterId } = await SemesterWrites.create(
			{ id: SEM, name: ' Autumn ', startDate: '2026-08-01', endDate: '2026-12-31' },
			{ userId: USER, executor: db.executor }
		);

		expect(semester.id).toBe(SEM);
		expect(semester.name).toBe('Autumn');
		expect(activeSemesterId).toBe(SEM);
		expect(db.transactions).toBe(0);
		expect(db.executions).toHaveLength(1);
		expect(db.executions[0].sql).toContain('INSERT INTO semesters');
		expect(db.executions[0].sql).toContain('UPDATE users');
		expect(db.executions[0].params).toContain(USER);
	});

	it('does not change the active Semester when setActive is false and reports it', async () => {
		const db = createFakeExecutor({
			rows: { users: [{ id: USER, activeSemesterId: SEM }] },
			joinedRows: { semesters: [semesterRow(SEM, '2026-08-01', '2026-01-01')] }
		});
		const { activeSemesterId } = await SemesterWrites.create(
			{ name: 'Spring', startDate: '2027-01-01', endDate: '2027-05-31', setActive: false },
			{ userId: USER, executor: db.executor }
		);
		expect(activeSemesterId).toBe(SEM);
		expect(db.executions).toHaveLength(1);
		expect(db.executions[0].sql).toContain('IS DISTINCT FROM');
	});

	it('rejects a Semester that belongs to another user before writing', async () => {
		const db = createFakeExecutor({
			rows: { semesters: [{ ...semesterRow(SEM, '2026-08-01', '2026-01-01'), userId: 'someone-else' }] }
		});
		await expect(
			SemesterWrites.update(
				SEM,
				{ name: 'Hijacked' },
				{ userId: USER, executor: db.executor }
			)
		).rejects.toMatchObject({ code: 'forbidden' });
		expect(db.executions).toHaveLength(1);
		expect(db.executions[0].sql).toContain('WHERE owner_id =');
	});

	it('soft-deletes and persists the canonical fallback Semester in one CTE', async () => {
		const db = createFakeExecutor({
			rows: {
				users: [{ id: USER, activeSemesterId: SEM }],
				semesters: [semesterRow(SEM, '2026-01-01', '2026-01-01')]
			},
			joinedRows: {
				semesters: [
					semesterRow(OTHER, '2026-08-01', '2026-02-01'),
					semesterRow(LATE, '2026-08-01', '2026-03-01')
				]
			}
		});

		const { activeSemesterId } = await SemesterWrites.remove(SEM, {
			userId: USER,
			executor: db.executor
		});

		expect(activeSemesterId).toBe(LATE);
		expect(db.transactions).toBe(0);
		expect(db.executions).toHaveLength(1);
		expect(db.executions[0].sql).toContain('UPDATE semesters');
		expect(db.executions[0].sql).toContain('UPDATE users');
		expect(db.executions[0].params).toEqual(expect.arrayContaining([SEM, USER]));
	});

	it('keeps a still-valid active Semester and does not persist when the rule is unchanged', async () => {
		const db = createFakeExecutor({
			rows: { users: [{ id: USER, activeSemesterId: SEM }] },
			joinedRows: {
				semesters: [
					semesterRow(OTHER, '2026-08-01', '2026-02-01'),
					semesterRow(SEM, '2026-01-01', '2026-01-01')
				]
			}
		});

		const resolved = await SemesterWrites.ensureActive(USER, db.executor);

		expect(resolved.activeSemesterId).toBe(SEM);
		expect(resolved.semesters.map((s) => s.id)).toEqual([OTHER, SEM]);
		expect(db.updates).toHaveLength(0);
	});

	it('falls back to the most recent Semester when the active one was deleted', async () => {
		const db = createFakeExecutor({
			rows: { users: [{ id: USER, activeSemesterId: SEM }] },
			joinedRows: {
				semesters: [
					semesterRow(OTHER, '2026-01-01', '2026-01-01'),
					semesterRow(LATE, '2026-08-01', '2026-02-01')
				]
			}
		});

		expect((await SemesterWrites.ensureActive(USER, db.executor)).activeSemesterId).toBe(LATE);
		expect(db.updates.find((u) => u.table === 'users')?.values.activeSemesterId).toBe(LATE);
	});
});

describe('active Semester resolution', () => {
	const candidates = () => [
		{ id: OTHER, startDate: '2026-08-01', createdAt: new Date('2026-02-01') },
		{ id: LATE, startDate: '2026-08-01', createdAt: new Date('2026-03-01') },
		{ id: SEM, startDate: '2026-01-01', createdAt: new Date('2026-01-01') }
	];

	it('keeps the persisted id when it is still a candidate', () => {
		expect(SemesterWrites.resolve(candidates(), SEM)).toBe(SEM);
	});

	it('orders desc(startDate), desc(createdAt) regardless of input order', () => {
		expect(SemesterWrites.resolve(candidates(), null)).toBe(LATE);
		expect(SemesterWrites.resolve([...candidates()].reverse(), null)).toBe(LATE);
	});

	it('resolves to null when no candidate remains', () => {
		expect(SemesterWrites.resolve([], SEM)).toBeNull();
	});
});
