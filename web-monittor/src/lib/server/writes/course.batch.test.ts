import { describe, expect, it } from 'vitest';
import type { RawCourseDTO } from '$lib/types';
import type { UndoableActivity } from '$lib/types/history';
import { CourseWrites, type CourseInput } from './course';
import { createFakeExecutor, type FakeExecutor } from './testUtils';

const USER = '11111111-1111-4111-8111-111111111111';
const SEM = '22222222-2222-4222-8222-222222222222';
const DAYS = ['MON', 'TUE', 'WED', 'THU', 'FRI'] as const;
const SLOTS = DAYS.length;
const DEFAULTS = { defaultThreshold: 60, defaultOdIsPresent: true };

function semesterRow() {
	return { id: SEM, userId: USER, name: 'Autumn', startDate: '2026-08-01', endDate: '2026-12-31' };
}

function courseId(index: number): string {
	return `c0000000-0000-4000-8000-${String(index).padStart(12, '0')}`;
}

function scheduleId(index: number, slot: number): string {
	return `a0000000-0000-4000-8000-${String(index * SLOTS + slot).padStart(12, '0')}`;
}

function courseInputs(): CourseInput[] {
	return Array.from({ length: 8 }, (_, index) => ({
		id: courseId(index),
		semesterId: SEM,
		name: `Course ${index}`,
		schedules: DAYS.map((day, slot) => ({
			id: scheduleId(index, slot),
			day,
			startTime: '09:00',
			endTime: '10:00'
		}))
	}));
}

async function importCourses(db: FakeExecutor, inputs: CourseInput[]): Promise<string[]> {
	const result = await CourseWrites.createMany(inputs, {
		userId: USER,
		executor: db.executor,
		defaults: DEFAULTS
	});
	return result.courses.map((course) => course.id);
}

function parseBatchJson(db: FakeExecutor) {
	const [{ sql, params }] = db.executions;
	const jsonStrings = params.filter((p): p is string => typeof p === 'string' && p.startsWith('['));
	const courses = JSON.parse(jsonStrings[0] ?? '[]') as {
		id: string;
		name: string;
		color: string;
		icon_svg: string;
		threshold: string;
		od_is_present: boolean;
	}[];
	const schedules = JSON.parse(jsonStrings[1] ?? '[]') as {
		id: string;
		course_id: string;
		day: string;
		start_time: string | null;
		end_time: string | null;
	}[];
	return { sql, params, courses, schedules };
}

describe('Course batch import', () => {
	it('imports 8 Courses × 5 Schedules in one atomic CTE statement', async () => {
		const db = createFakeExecutor({ rows: { semesters: [semesterRow()] } });
		const ids = await importCourses(db, courseInputs());
		const { sql, courses, schedules } = parseBatchJson(db);

		expect({
			executions: db.executions.length,
			transactions: db.transactions,
			selects: db.selectWheres.length,
			hasCourseInsert: sql.includes('INSERT INTO courses'),
			hasScheduleInsert: sql.includes('INSERT INTO class_schedules'),
			courseRows: courses.length,
			scheduleRows: schedules.length,
			ids
		}).toEqual({
			executions: 1,
			transactions: 0,
			selects: 0,
			hasCourseInsert: true,
			hasScheduleInsert: true,
			courseRows: 8,
			scheduleRows: 40,
			ids: Array.from({ length: 8 }, (_, index) => courseId(index))
		});
	});

	it('preserves client-generated ids and defaults in the inserted rows', async () => {
		const db = createFakeExecutor({ rows: { semesters: [semesterRow()] } });
		const ids = await importCourses(db, courseInputs());
		const { courses: courseRows, schedules: scheduleRows } = parseBatchJson(db);

		expect(ids).toEqual(Array.from({ length: 8 }, (_, index) => courseId(index)));
		expect(courseRows.map((row) => row.id)).toEqual(ids);
		expect(courseRows[0]).toMatchObject({
			id: courseId(0),
			name: 'Course 0',
			color: '#86EFAC',
			icon_svg: 'book-open',
			threshold: '60.00',
			od_is_present: true
		});
		expect(scheduleRows.map((row) => row.id)).toEqual(
			Array.from({ length: 8 }, (_, index) =>
				DAYS.map((_, slot) => scheduleId(index, slot))
			).flat()
		);
		expect(scheduleRows[0]).toMatchObject({
			id: scheduleId(0, 0),
			course_id: courseId(0),
			day: 'MON',
			start_time: '09:00',
			end_time: '10:00'
		});
	});

	it('rejects invalid ids before any read or write, including on later inputs', async () => {
		const [first, second, ...rest] = courseInputs();
		const cases: { inputs: CourseInput[]; message: RegExp }[] = [
			{ inputs: [{ ...first, id: undefined }], message: /Course 1 must have a valid UUID id/ },
			{ inputs: [{ ...first, id: 'not-a-uuid' }], message: /Course 1 must have a valid UUID id/ },
			{
				inputs: [first, { ...second, schedules: [{ id: 'bad-id', day: 'MON' }] }, ...rest],
				message: /Schedule 1 of Course 2 must have a valid UUID id/
			},
			{ inputs: [first, { ...second, name: '  ' }, ...rest], message: /Course name is required/ }
		];

		for (const { inputs, message } of cases) {
			const db = createFakeExecutor({ rows: { semesters: [semesterRow()] } });
			await expect(
				CourseWrites.createMany(inputs, {
					userId: USER,
					executor: db.executor,
					defaults: DEFAULTS
				})
			).rejects.toMatchObject({ code: 'invalid', message: expect.stringMatching(message) });
			expect({
				executions: db.executions.length,
				transactions: db.transactions,
				selects: db.selectWheres.length
			}).toEqual({ executions: 0, transactions: 0, selects: 0 });
		}
	});

	it('writes every Course and every valid Schedule, silently filtering invalid weekdays', async () => {
		const db = createFakeExecutor({ rows: { semesters: [semesterRow()] } });
		const inputs = courseInputs();
		inputs[3].schedules = [
			...(inputs[3].schedules as object[]),
			{ id: scheduleId(3, 99), day: 'NOT_A_DAY', startTime: '11:00' }
		];
		await importCourses(db, inputs);

		const { courses: courseRows, schedules: scheduleRows } = parseBatchJson(db);

		expect(new Set(courseRows.map((row) => row.id))).toEqual(
			new Set(Array.from({ length: 8 }, (_, index) => courseId(index)))
		);
		expect(scheduleRows).toHaveLength(40);
		expect(new Set(scheduleRows.map((row) => row.id))).toEqual(
			new Set(
				Array.from({ length: 8 }, (_, index) =>
					DAYS.map((_, slot) => scheduleId(index, slot))
				).flat()
			)
		);
		for (const row of scheduleRows) {
			expect(courseRows.some((course) => course.id === row.course_id)).toBe(true);
			expect(DAYS).toContain(row.day);
		}
	});

	it('inserts the same ids the COURSES_IMPORT Activity records for undo/redo', async () => {
		// The page keeps this RawCourseDTO shape in the Activity and sends only repeating
		// slots with a day in the import payload (+page.svelte handleImportCourses).
		const activityCourses: RawCourseDTO[] = Array.from({ length: 8 }, (_, index) => ({
			id: courseId(index),
			semesterId: SEM,
			name: `Course ${index}`,
			color: '#86EFAC',
			iconSvg: 'book-open',
			threshold: 60,
			odIsPresent: true,
			schedules: [
				...DAYS.map((day, slot) => ({
					id: scheduleId(index, slot),
					courseId: courseId(index),
					scheduleType: 'REPEATING' as const,
					day,
					specificDate: null,
					startTime: '09:00',
					endTime: '10:00'
				})),
				{
					id: `b0000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
					courseId: courseId(index),
					scheduleType: 'AD_HOC' as const,
					day: null,
					specificDate: '2026-09-01',
					startTime: null,
					endTime: null
				}
			]
		}));
		const payload: CourseInput[] = activityCourses.map((course) => ({
			id: course.id,
			semesterId: SEM,
			name: course.name,
			color: course.color,
			iconSvg: course.iconSvg,
			threshold: course.threshold,
			odIsPresent: course.odIsPresent,
			schedules: course.schedules
				.filter((slot) => slot.scheduleType === 'REPEATING' && slot.day)
				.map((slot) => ({
					id: slot.id,
					day: slot.day,
					startTime: slot.startTime,
					endTime: slot.endTime
				}))
		}));
		const db = createFakeExecutor({ rows: { semesters: [semesterRow()] } });
		await importCourses(db, payload);

		const activityCourseIds = new Set(activityCourses.map((course) => course.id));
		const activityScheduleIds = new Set(activityCourses.flatMap((course) => course.schedules.map((slot) => slot.id)));
		const { courses: courseRows, schedules: scheduleRows } = parseBatchJson(db);

		expect(courseRows).toHaveLength(8);
		expect(scheduleRows).toHaveLength(40);
		for (const row of courseRows) expect(activityCourseIds.has(row.id)).toBe(true);
		for (const row of scheduleRows) expect(activityScheduleIds.has(row.id)).toBe(true);
	});

	it('records the Activity log inside the same CTE with undone false', async () => {
		const inputs = courseInputs();
		const activity: UndoableActivity = {
			id: 'a0000000-0000-4000-8000-000000000001',
			type: 'COURSES_IMPORT',
			semesterId: SEM,
			courses: inputs.map((course) => ({
				id: course.id as string,
				semesterId: SEM,
				name: 'Course',
				color: '#86EFAC',
				iconSvg: 'book-open',
				threshold: 60,
				odIsPresent: true,
				schedules: []
			}))
		};
		const db = createFakeExecutor({ rows: { semesters: [semesterRow()] } });

		await CourseWrites.createMany(
			inputs,
			{ userId: USER, executor: db.executor, defaults: DEFAULTS },
			activity
		);

		expect(db.transactions).toBe(0);
		expect(db.executions).toHaveLength(1);
		const [{ sql, params }] = db.executions;
		expect(sql).toContain('INSERT INTO activity_logs');
		expect(sql).toContain('INSERT INTO course_location_zones');
		expect(sql).toContain('WHERE activity_logs.user_id =');
		expect(params).toEqual(
			expect.arrayContaining([
				activity.id,
				USER,
				'COURSES_IMPORT',
				SEM,
				JSON.stringify(activity)
			])
		);
	});

	it('assigns the configured default preset location inside the same import CTE', async () => {
		const db = createFakeExecutor({ rows: { semesters: [semesterRow()] } });
		await CourseWrites.createMany(courseInputs(), {
			userId: USER,
			executor: db.executor,
			defaults: { ...DEFAULTS, defaultLocationPresetKey: 'nitt_orion' }
		});
		const [{ sql, params }] = db.executions;
		expect(db.executions).toHaveLength(1);
		expect(sql).toContain('INSERT INTO course_location_zones');
		expect(sql).toContain('FROM user_location_zones z');
		expect(params).toContain('nitt_orion');
	});

	it('rejects a mismatched Activity before any read or write', async () => {
		const inputs = courseInputs();
		const ids = inputs.map((course) => course.id as string);
		const valid = {
			id: 'a0000000-0000-4000-8000-000000000001',
			type: 'COURSES_IMPORT',
			semesterId: SEM,
			courses: ids.map((id) => ({ id, semesterId: SEM }))
		};
		const asActivity = (value: unknown) => value as UndoableActivity;
		const cases: { activity: UndoableActivity; message: RegExp }[] = [
			{ activity: asActivity({ ...valid, type: 'COURSE_CREATE' }), message: /COURSES_IMPORT/ },
			{ activity: asActivity({ ...valid, id: 'not-a-uuid' }), message: /valid UUID id/ },
			{
				activity: asActivity({
					...valid,
					semesterId: '99999999-9999-4999-8999-999999999999'
				}),
				message: /semesterId/
			},
			{
				activity: asActivity({
					...valid,
					courses: [...valid.courses, { id: 'd0000000-0000-4000-8000-000000000001' }]
				}),
				message: /Course ids/
			},
			{
				activity: asActivity({ ...valid, courses: valid.courses.slice(1) }),
				message: /Course ids/
			}
		];

		for (const { activity, message } of cases) {
			const db = createFakeExecutor({ rows: { semesters: [semesterRow()] } });
			await expect(
				CourseWrites.createMany(
					inputs,
					{ userId: USER, executor: db.executor, defaults: DEFAULTS },
					activity
				)
			).rejects.toMatchObject({ code: 'invalid', message: expect.stringMatching(message) });
			expect({
				executions: db.executions.length,
				transactions: db.transactions,
				selects: db.selectWheres.length
			}).toEqual({ executions: 0, transactions: 0, selects: 0 });
		}
	});
});
