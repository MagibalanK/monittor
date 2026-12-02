import { describe, expect, it } from 'vitest';
import { MAX_CLASS_NOTE_LENGTH } from '$lib/utils/constants';
import { DayNoteWrites } from './dayNote';
import { createFakeExecutor } from './testUtils';

const USER = '11111111-1111-4111-8111-111111111111';
const SEM = '22222222-2222-4222-8222-222222222222';
const DATE = '2026-11-26';

function semesterRow(userId = USER) {
	return {
		id: SEM,
		userId,
		startDate: '2026-08-01',
		endDate: '2026-12-31',
		deletedAt: null
	};
}

function ctx(executor: ReturnType<typeof createFakeExecutor>['executor']) {
	return { userId: USER, executor };
}

describe('Day note writes', () => {
	it('rejects empty, overly long (>100 chars), or invalid-date note payloads without writing', async () => {
		expect(MAX_CLASS_NOTE_LENGTH).toBe(100);
		const db = createFakeExecutor({ rows: { semesters: [semesterRow()] } });

		await expect(
			DayNoteWrites.set({ semesterId: SEM, date: DATE, note: '   ' }, ctx(db.executor))
		).rejects.toMatchObject({ code: 'invalid' });
		await expect(
			DayNoteWrites.set(
				{ semesterId: SEM, date: DATE, note: 'a'.repeat(101) },
				ctx(db.executor)
			)
		).rejects.toMatchObject({ code: 'invalid' });
		await expect(
			DayNoteWrites.set(
				{ semesterId: SEM, date: '2026-02-30', note: 'Holiday' },
				ctx(db.executor)
			)
		).rejects.toMatchObject({ code: 'invalid' });
		expect(db.executions).toHaveLength(0);

		const maxNote = 'a'.repeat(100);
		const { entry } = await DayNoteWrites.set(
			{ semesterId: SEM, date: DATE, note: `  ${maxNote}  ` },
			ctx(db.executor)
		);
		expect(entry.note).toBe(maxNote);
		expect(db.executions).toHaveLength(1);
	});

	it('rejects a Semester that belongs to another user', async () => {
		const db = createFakeExecutor({
			rows: { semesters: [semesterRow('someone-else')] }
		});

		await expect(
			DayNoteWrites.set({ semesterId: SEM, date: DATE, note: 'Guest talk' }, ctx(db.executor))
		).rejects.toMatchObject({ code: 'forbidden' });
		expect(db.executions).toHaveLength(1);
		expect(db.executions[0].sql).toContain('WHERE owner_id =');
		expect(db.executions[0].sql).toContain('FROM authorized');
	});

	it('trims and upserts a note in day_notes in one CTE', async () => {
		const db = createFakeExecutor({ rows: { semesters: [semesterRow()] } });
		const { entry } = await DayNoteWrites.set(
			{ semesterId: SEM, date: DATE, note: '  Dept symposium  ' },
			ctx(db.executor)
		);

		expect(entry.semesterId).toBe(SEM);
		expect(entry.date).toBe(DATE);
		expect(entry.note).toBe('Dept symposium');
		expect(db.transactions).toBe(0);
		expect(db.executions).toHaveLength(1);
		const [{ sql, params }] = db.executions;
		expect(sql).toContain('INSERT INTO day_notes');
		expect(sql).toContain('deleted_at = NULL');
		expect(sql).toContain('WHERE day_notes.semester_id IN (SELECT semester_id FROM authorized)');
		expect(params).toEqual(expect.arrayContaining([SEM, USER, DATE, 'Dept symposium']));
	});

	it('soft-deletes a day note in one CTE', async () => {
		const db = createFakeExecutor({ rows: { semesters: [semesterRow()] } });
		await DayNoteWrites.clear({ semesterId: SEM, date: DATE }, ctx(db.executor));

		expect(db.transactions).toBe(0);
		expect(db.executions).toHaveLength(1);
		const [{ sql, params }] = db.executions;
		expect(sql).toContain('UPDATE day_notes');
		expect(sql).toContain('deleted_at =');
		expect(sql).toContain('updated_at =');
		expect(params).toEqual(expect.arrayContaining([SEM, USER, DATE]));
	});

	it('scopes conflict updates in the Activities plan primitive to owned Semesters', async () => {
		const db = createFakeExecutor();
		await DayNoteWrites.upsert(
			db.executor,
			{
				semesterId: SEM,
				date: DATE,
				note: 'Fest day',
				updatedAt: '2026-11-26T09:00:00.000Z'
			},
			{ userId: USER, ownedSemesterIds: new Set([SEM]) }
		);

		expect(db.inserts).toHaveLength(1);
		expect(db.inserts[0].table).toBe('dayNotes');
		expect(db.inserts[0].conflict?.where).toBeDefined();
	});

	it('rejects foreign Semester ownership on Activities upsert', async () => {
		const db = createFakeExecutor();
		await expect(
			DayNoteWrites.upsert(
				db.executor,
				{
					semesterId: SEM,
					date: DATE,
					note: 'Fest day',
					updatedAt: '2026-11-26T09:00:00.000Z'
				},
				{ userId: USER, ownedSemesterIds: new Set(['33333333-3333-4333-8333-333333333333']) }
			)
		).rejects.toMatchObject({ code: 'forbidden' });
	});
});
