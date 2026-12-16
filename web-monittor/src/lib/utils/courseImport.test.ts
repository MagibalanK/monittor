import { describe, expect, it } from 'vitest';
import { COURSE_ICON_KEYS, PASTEL_SWATCHES } from './constants';
import {
	TIMETABLE_IMPORT_PROMPT,
	applyImportedCourseNames,
	parseCourseImport,
	toShortName,
	type CourseImportOptions
} from './courseImport';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

let counter = 0;
function options(): CourseImportOptions {
	return {
		semesterId: '11111111-1111-4111-8111-111111111111',
		defaultThreshold: 75,
		defaultOdIsPresent: false,
		createId: () => {
			counter += 1;
			return `00000000-0000-4000-8000-${String(counter).padStart(12, '0')}`;
		}
	};
}

describe('course import parsing', () => {
	it('shortens full course titles to acronyms', () => {
		expect(toShortName('Digital System Design')).toBe('DSD');
		expect(toShortName('Data Structures and Algorithms')).toBe('DSA');
		expect(toShortName('Operating Systems')).toBe('OS');
	});

	it('accepts either a bare array or an object with a courses array', () => {
		const body = JSON.stringify([{ name: 'DSD' }]);
		const wrapped = JSON.stringify({ courses: [{ name: 'DSD' }] });
		expect(parseCourseImport(body, options()).courses).toHaveLength(1);
		expect(parseCourseImport(wrapped, options()).courses).toHaveLength(1);
	});

	it('auto-assigns a valid color, icon, threshold and UUIDs when fields are missing', () => {
		const { courses, warnings } = parseCourseImport(
			JSON.stringify({ courses: [{ name: 'Digital System Design' }] }),
			options()
		);
		expect(warnings).toEqual([]);
		const course = courses[0]!;
		expect(course.name).toBe('DSD');
		expect(course.description).toBe('Digital System Design');
		expect(PASTEL_SWATCHES.map((s) => s.hex)).toContain(course.color);
		expect(COURSE_ICON_KEYS).toContain(course.iconSvg as (typeof COURSE_ICON_KEYS)[number]);
		expect(course.iconSvg).toBe('circuit-board');
		expect(course.threshold).toBe(75);
		expect(course.odIsPresent).toBe(false);
		expect(course.id).toMatch(UUID);
		expect(course.semesterId).toBe('11111111-1111-4111-8111-111111111111');
	});

	it('normalizes AI provided colors, icons, times and days', () => {
		const { courses } = parseCourseImport(
			JSON.stringify({
				courses: [
					{
						name: 'Digital System Design',
						color: 'Sky Ink',
						icon: 'CircuitBoard',
						threshold: 82.5,
						odIsPresent: 'yes',
						schedules: [
							{ day: 'Monday', startTime: '9:00 AM', endTime: '9:50 AM' },
							{ day: 'THU', startTime: '14:00:00', endTime: '15:30:00' },
							{ day: 'NOTADAY', startTime: '10:00', endTime: '11:00' }
						]
					}
				]
			}),
			options()
		);
		const course = courses[0]!;
		expect(course.color).toBe('#93C5FD');
		expect(course.iconSvg).toBe('circuit-board');
		expect(course.threshold).toBe(82.5);
		expect(course.odIsPresent).toBe(true);
		expect(course.schedules).toHaveLength(2);
		expect(course.schedules[0]).toMatchObject({ day: 'MON', startTime: '09:00', endTime: '09:50' });
		expect(course.schedules[1]).toMatchObject({ day: 'THU', startTime: '14:00', endTime: '15:30' });
		expect(course.schedules.every((s) => UUID.test(s.id))).toBe(true);
	});

	it('skips nameless entries and reports them as warnings', () => {
		const { courses, warnings } = parseCourseImport(
			JSON.stringify({ courses: [{ name: 'OS' }, { color: '#FDE047' }, null] }),
			options()
		);
		expect(courses).toHaveLength(1);
		expect(warnings).toHaveLength(2);
	});

	it('rejects invalid JSON and unsupported shapes with friendly errors', () => {
		expect(() => parseCourseImport('{ nope', options())).toThrow(/not valid JSON/);
		expect(() => parseCourseImport('{"foo": 1}', options())).toThrow(/courses/);
		expect(() => parseCourseImport('[]', options())).toThrow(/No courses/);
	});

	it('gives distinct colors to different courses', () => {
		const { courses } = parseCourseImport(
			JSON.stringify({ courses: Array.from({ length: 6 }, (_, i) => ({ name: `C${i}` })) }),
			options()
		);
		expect(new Set(courses.map((c) => c.color)).size).toBe(6);
	});

	it('ships a prompt that teaches short names and the allowed color/icon values', () => {
		expect(TIMETABLE_IMPORT_PROMPT).toContain('Linear Algebra and Calculus" -> LAC');
		expect(TIMETABLE_IMPORT_PROMPT).toContain('#86EFAC');
		expect(TIMETABLE_IMPORT_PROMPT).toContain('circuit-board');
		expect(TIMETABLE_IMPORT_PROMPT).toContain('24-hour HH:mm');
	});

	it('tells the AI not to emit HTML entities or escaped line breaks', () => {
		expect(TIMETABLE_IMPORT_PROMPT).toContain('REAL SPACE characters');
		expect(TIMETABLE_IMPORT_PROMPT).toContain('&#x20;');
		expect(TIMETABLE_IMPORT_PROMPT).toContain('Do not put backslashes at the ends of lines');
	});

	it('accepts the HTML-entity-and-backslash paste ChatGPT produces', () => {
		const chatgptPaste = String.raw`{\
&#x20; "courses": [\
&#x20;   {\
&#x20;     "name": "MAIR12",\
&#x20;     "color": "#93C5FD",\
&#x20;     "icon": "calculator",\
&#x20;     "schedules": [\
&#x20;       { "day": "TUE", "startTime": "09:20", "endTime": "10:10" }\
&#x20;     ]\
&#x20;   },\
&#x20;   {\
&#x20;     "name": "PHIR11",\
&#x20;     "color": "#FDE047",\
&#x20;     "icon": "atom",\
&#x20;     "schedules": []\
&#x20;   }\
&#x20; ]\
}`;
		const { courses } = parseCourseImport(chatgptPaste, options());
		expect(courses).toHaveLength(2);
		expect(courses[0]).toMatchObject({
			name: 'MAIR12',
			color: '#93C5FD',
			iconSvg: 'calculator',
			threshold: 75
		});
		expect(courses[0]!.schedules).toHaveLength(1);
		expect(courses[0]!.schedules[0]).toMatchObject({
			day: 'TUE',
			startTime: '09:20',
			endTime: '10:10'
		});
		expect(courses[1]!.schedules).toEqual([]);
	});

	it('accepts a fenced JSON block with prose around it', () => {
		const pasted = 'Here is your JSON:\n```json\n{"courses":[{"name":"OS"}]}\n```\nHope that helps!';
		expect(parseCourseImport(pasted, options()).courses[0]!.name).toBe('OS');
	});

	it('accepts Markdown-escaped brackets and braces', () => {
		const pasted =
			'{ "courses": \\[ { "name": "MAIR12", "schedules": \\[ { "day": "TUE", "startTime": "09:20", "endTime": "10:10" } \\] } \\] }';
		const { courses } = parseCourseImport(pasted, options());
		expect(courses).toHaveLength(1);
		expect(courses[0]!.name).toBe('MAIR12');
		expect(courses[0]!.schedules).toHaveLength(1);
	});

	it('accepts Markdown-escaped quotes around keys', () => {
		const pasted = '\\{ \\"courses\\": \\[ \\{ \\"name\\": \\"OS\\" \\} \\] \\}';
		expect(parseCourseImport(pasted, options()).courses[0]!.name).toBe('OS');
	});

	it('keeps legitimate escaped quotes inside string values intact', () => {
		const pasted = '{"courses":[{"name":"A\\"B"}]}';
		expect(parseCourseImport(pasted, options()).courses[0]!.name).toBe('A"B');
	});

	it('tells the AI not to escape brackets', () => {
		expect(TIMETABLE_IMPORT_PROMPT).toContain('Never escape brackets or braces');
		expect(TIMETABLE_IMPORT_PROMPT).toContain('not \\[ and \\]');
	});

	it('applies preview name edits with trimming and preserves multi-word custom names', () => {
		const { courses } = parseCourseImport(
			JSON.stringify({ courses: [{ name: 'MAIR12' }, { name: 'PHIR11' }] }),
			options()
		);
		const first = courses[0]!;
		const second = courses[1]!;

		const resolved = applyImportedCourseNames(courses, {
			[first.id]: '  LAC Lab  '
		});

		expect(resolved.blankCourseIds).toEqual([]);
		expect(resolved.courses[0]!.name).toBe('LAC Lab');
		expect(resolved.courses[1]).toBe(second);
	});

	it('flags courses whose preview name was cleared or whitespace-only', () => {
		const { courses } = parseCourseImport(
			JSON.stringify({ courses: [{ name: 'MAIR12' }, { name: 'PHIR11' }] }),
			options()
		);
		const [first, second] = courses;

		const resolved = applyImportedCourseNames(courses, {
			[first!.id]: '   ',
			[second!.id]: 'PHY'
		});

		expect(resolved.blankCourseIds).toEqual([first!.id]);
		expect(resolved.courses[0]!.name).toBe('');
		expect(resolved.courses[1]!.name).toBe('PHY');
	});

	it('parses course descriptions and includes the format example in the import prompt', () => {
		expect(TIMETABLE_IMPORT_PROMPT).toContain('"description"');
		expect(TIMETABLE_IMPORT_PROMPT).toContain('Probability and Operations Research (MAIR31)');

		const { courses } = parseCourseImport(
			JSON.stringify({
				courses: [
					{
						name: 'POR',
						description: '  Probability and Operations Research (MAIR31)  '
					},
					{
						name: 'LAC',
						description: 'Linear Algebra and Calculus (MAIR12)'
					},
					{
						name: 'OS'
					}
				]
			}),
			options()
		);

		expect(courses[0]!.name).toBe('POR');
		expect(courses[0]!.description).toBe('Probability and Operations Research (MAIR31)');
		expect(courses[1]!.name).toBe('LAC');
		expect(courses[1]!.description).toBe('Linear Algebra and Calculus (MAIR12)');
		expect(courses[1]!.iconSvg).toBe('calculator');
		expect(courses[2]!.description).toBeNull();
	});
});
