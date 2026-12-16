import { describe, expect, it } from 'vitest';
import { MAX_CLASS_NOTE_LENGTH } from '$lib/utils/constants';
import { NoteWrites } from './note';
import { createFakeExecutor } from './testUtils';

const USER = '11111111-1111-4111-8111-111111111111';
const SEM = '22222222-2222-4222-8222-222222222222';
const COURSE = '44444444-4444-4444-8444-444444444444';
const SCHED = '66666666-6666-4666-8666-666666666666';
const DATE = '2026-11-26';

function joinedSchedule(userId = USER) {
	return {
		schedule: {
			id: SCHED,
			courseId: COURSE,
			scheduleType: 'REPEATING',
			startTime: '09:00',
			endTime: '10:00',
			deletedAt: null
		},
		course: { id: COURSE, semesterId: SEM, deletedAt: null },
		semester: {
			id: SEM,
			userId,
			startDate: '2026-08-01',
			endDate: '2026-12-31',
			deletedAt: null
		}
	};
}

function ctx(executor: ReturnType<typeof createFakeExecutor>['executor']) {
	return { userId: USER, executor };
}

describe('Class note writes', () => {
	it('rejects empty, overly long (>100 chars), or invalid-date note payloads without writing', async () => {
		expect(MAX_CLASS_NOTE_LENGTH).toBe(100);
		const db = createFakeExecutor({ joinedRows: { classSchedules: [joinedSchedule()] } });

		await expect(
			NoteWrites.set({ scheduleId: SCHED, date: DATE, note: '   ' }, ctx(db.executor))
		).rejects.toMatchObject({ code: 'invalid' });
		await expect(
			NoteWrites.set(
				{ scheduleId: SCHED, date: DATE, note: 'a'.repeat(101) },
				ctx(db.executor)
			)
		).rejects.toMatchObject({ code: 'invalid' });
		await expect(
			NoteWrites.set({ scheduleId: SCHED, date: '2026-02-30', note: 'Quiz' }, ctx(db.executor))
		).rejects.toMatchObject({ code: 'invalid' });
		expect(db.executions).toHaveLength(0);

		const maxNote = 'a'.repeat(100);
		const { entry } = await NoteWrites.set(
			{ scheduleId: SCHED, date: DATE, note: `  ${maxNote}  ` },
			ctx(db.executor)
		);
		expect(entry.note).toBe(maxNote);
		expect(db.executions).toHaveLength(1);
	});

	it('rejects a Schedule that belongs to another user', async () => {
		const db = createFakeExecutor({
			joinedRows: { classSchedules: [joinedSchedule('someone-else')] }
		});
		await expect(
			NoteWrites.set({ scheduleId: SCHED, date: DATE, note: 'Bring calculator' }, ctx(db.executor))
		).rejects.toMatchObject({ code: 'forbidden' });
		expect(db.executions).toHaveLength(1);
		expect(db.executions[0].sql).toContain('WHERE owner_id =');
		expect(db.executions[0].sql).toContain('FROM authorized');
	});

	it('trims and upserts a note in class_notes in one CTE', async () => {
		const db = createFakeExecutor({ joinedRows: { classSchedules: [joinedSchedule()] } });
		const { entry } = await NoteWrites.set(
			{ scheduleId: SCHED, date: DATE, note: '  Submit lab report  ' },
			ctx(db.executor)
		);

		expect(entry.date).toBe(DATE);
		expect(entry.courseId).toBe(COURSE);
		expect(entry.note).toBe('Submit lab report');
		expect(db.transactions).toBe(0);
		expect(db.executions).toHaveLength(1);
		const [{ sql, params }] = db.executions;
		expect(sql).toContain('INSERT INTO class_notes');
		expect(sql).toContain('deleted_at = NULL');
		expect(sql).toContain('WHERE class_notes.course_id IN (SELECT course_id FROM authorized)');
		expect(params).toEqual(expect.arrayContaining([SCHED, USER, DATE, 'Submit lab report']));
	});

	it('soft-deletes a note in one CTE', async () => {
		const db = createFakeExecutor({ joinedRows: { classSchedules: [joinedSchedule()] } });
		await NoteWrites.clear({ scheduleId: SCHED, date: DATE }, ctx(db.executor));

		expect(db.transactions).toBe(0);
		expect(db.executions).toHaveLength(1);
		const [{ sql, params }] = db.executions;
		expect(sql).toContain('UPDATE class_notes');
		expect(sql).toContain('deleted_at =');
		expect(sql).toContain('updated_at =');
		expect(params).toEqual(expect.arrayContaining([SCHED, USER, DATE]));
	});

	it('scopes conflict updates in the Activities plan primitive to owned Courses', async () => {
		const db = createFakeExecutor();
		await NoteWrites.upsert(
			db.executor,
			{
				courseId: COURSE,
				scheduleId: SCHED,
				date: DATE,
				note: 'Lab viva',
				updatedAt: '2026-11-26T09:00:00.000Z'
			},
			{ userId: USER, ownedCourseIds: new Set([COURSE]) }
		);

		expect(db.inserts).toHaveLength(1);
		expect(db.inserts[0].table).toBe('classNotes');
		expect(db.inserts[0].conflict?.where).toBeDefined();
	});
});
