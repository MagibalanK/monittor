import type { RawCourseDTO, ScheduleSlotDTO } from '$lib/types';
import type { DayOfWeek } from '$lib/utils/calculations';
import { COURSE_ICON_KEYS, PASTEL_SWATCHES, type CourseIconKey } from '$lib/utils/constants';

/**
 * The prompt a user sends with a photo of their college timetable.
 */
const LEGEND_RULES = `The sheet has two parts: a weekly grid (often single letters like A-F or codes) and a Course Code / Course Title legend. Use the "Slot" column in the legend to decode single letters. Match every grid label to its Course Title. Ignore "LUNCH BREAK", "BREAK", blank cells, faculty names and emails.`;

const NAME_RULES = `The short name must be an acronym of the Course TITLE, never the Course Code. Examples: MAIR12 / "Linear Algebra and Calculus" -> LAC; PHIR11 / "Physics" -> PHY; CSIR11 / "Introduction to Computer Programming" -> ICP; CEIR11 / "Basics of Civil Engineering" -> BCE. Codes like MAIR12, PHIR11 and CSIR11 must NEVER be used as the name. Use UPPERCASE, at most 8 characters, no spaces. If one code appears with separate Theory and Lab titles, create one course per title with distinct short names (e.g. ICP and ICPL).`;

const DESCRIPTION_RULE = `Full official Course Title with its Course Code in parentheses if available. Examples: "Probability and Operations Research (MAIR31)", "Linear Algebra and Calculus (MAIR12)", or "Operating Systems" when no code is shown. Omit or use null if no full title is visible.`;

const COLOR_RULE = `Use exactly one of these colours: ${PASTEL_SWATCHES.map((s) => s.hex).join(', ')}. Pick a different one per course; omit the field if unsure.`;

const ICON_RULE = `Use exactly one of these icon keys: ${COURSE_ICON_KEYS.join(', ')}. Choose by subject (calculator for Maths, atom or flask-conical for Physics, code-2 for Programming, circuit-board for Electronics, pen-tool for Engineering Practice). Omit if unsure.`;

export const TIMETABLE_IMPORT_PROMPT = `I attached a photo of my college timetable. Convert it into the JSON below so I can import it into my attendance tracker.

Rules:
1. Output ONLY the JSON — no introduction, no commentary, no apologies. If you put it in a code block, use exactly one \`json\` fenced block and nothing else.
2. Write raw JSON punctuation and REAL SPACE characters. Never output HTML entities such as &#x20;, &#32;, &nbsp; or &#160;. Never escape brackets or braces — write [ and ], not \\[ and \\]. Do not put backslashes at the ends of lines, and do not escape whitespace in any way.
3. ${LEGEND_RULES}
4. ${NAME_RULES}
5. Exact shape: { "courses": [ { "name": "...", "description": "Full Course Name (CODE)", "color": "#......", "icon": "...", "threshold": 75, "odIsPresent": false, "schedules": [ { "day": "MON", "startTime": "09:00", "endTime": "09:50" } ] } ] }
6. "description": ${DESCRIPTION_RULE}
7. "color": ${COLOR_RULE}
8. "icon": ${ICON_RULE}
9. "schedules" holds the recurring weekly slots visible in the grid. "day" must be one of MON, TUE, WED, THU, FRI, SAT, SUN. "startTime" and "endTime" use 24-hour HH:mm (e.g. "14:30"). Use an empty array when the photo has no time labels. Never invent a course or a time you cannot read.
10. "threshold" defaults to 75 and "odIsPresent" defaults to false. Omit them unless the photo says otherwise.
11. Return at most 50 courses.`;

const MAX_COURSES = 50;
const MAX_SLOTS_PER_COURSE = 20;
const MAX_DESCRIPTION_LENGTH = 160;

const VALID_DAYS = new Set<DayOfWeek>(['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN']);

const DAY_ALIASES: Record<string, DayOfWeek> = {
	MON: 'MON',
	MONDAY: 'MON',
	TUE: 'TUE',
	TUES: 'TUE',
	TUESDAY: 'TUE',
	WED: 'WED',
	WEDNESDAY: 'WED',
	THU: 'THU',
	THURS: 'THU',
	THURSDAY: 'THU',
	FRI: 'FRI',
	FRIDAY: 'FRI',
	SAT: 'SAT',
	SATURDAY: 'SAT',
	SUN: 'SUN',
	SUNDAY: 'SUN'
};

const NAME_STOP_WORDS = new Set([
	'OF',
	'AND',
	'THE',
	'FOR',
	'TO',
	'IN',
	'A',
	'AN',
	'&',
	'INTRODUCTION',
	'FUNDAMENTALS',
	'BASICS'
]);

const ICON_ALIASES: Record<string, CourseIconKey> = {
	book: 'book-open',
	books: 'book-open',
	bookopen: 'book-open',
	code: 'code-2',
	coding: 'code-2',
	programming: 'code-2',
	circuit: 'circuit-board',
	circuitboard: 'circuit-board',
	electronics: 'circuit-board',
	flask: 'flask-conical',
	chemistry: 'flask-conical',
	calc: 'calculator',
	math: 'calculator',
	maths: 'calculator',
	chip: 'cpu',
	processor: 'cpu',
	world: 'globe',
	network: 'globe',
	pen: 'pen-tool',
	design: 'pen-tool',
	stack: 'layers',
	shell: 'terminal',
	db: 'database'
};

// Longest matching keyword wins, so "Digital System Design" resolves to
// circuit-board (digital) rather than pen-tool (design).
const ICON_KEYWORDS: Record<CourseIconKey, string[]> = {
	'book-open': ['literature', 'english', 'history', 'philosophy', 'economics', 'management'],
	cpu: ['microprocessor', 'embedded', 'architecture', 'hardware', 'processor'],
	'code-2': ['programming', 'program', 'algorithm', 'software', 'coding', 'python', 'java', 'compiler'],
	'flask-conical': ['chemistry', 'biology', 'laboratory', 'experiment', 'lab'],
	calculator: ['statistics', 'calculus', 'algebra', 'maths', 'math', 'numeric'],
	atom: ['quantum', 'nuclear', 'physics', 'thermodynamics', 'mechanics'],
	database: ['database', 'dbms', 'sql', 'information'],
	'circuit-board': ['electronics', 'circuit', 'digital', 'vlsi', 'electrical', 'signal'],
	globe: ['network', 'internet', 'web', 'communication', 'geography', 'social'],
	'pen-tool': ['drawing', 'graphics', 'technical', 'design', 'art', 'cad'],
	layers: ['operating', 'system', 'cloud', 'layers'],
	terminal: ['security', 'devops', 'cyber', 'linux', 'unix', 'shell']
};

export interface CourseImportOptions {
	semesterId: string;
	defaultThreshold: number;
	defaultOdIsPresent: boolean;
	/** Injectable so tests do not depend on a browser or Node global crypto. */
	createId?: () => string;
}

export interface CourseImportResult {
	courses: RawCourseDTO[];
	warnings: string[];
}

export interface CourseImportResolution {
	courses: RawCourseDTO[];
	blankCourseIds: string[];
}

function defaultId(): string {
	if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
		return crypto.randomUUID();
	}
	return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
		const r = Math.floor(Math.random() * 16);
		return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
	});
}

function firstString(item: Record<string, unknown>, keys: string[]): string | null {
	for (const key of keys) {
		const value = item[key];
		if (typeof value === 'string' && value.trim()) return value.trim();
	}
	return null;
}

/** "Digital System Design" -> "DSD", "Data Structures and Algorithms" -> "DSA". */
export function toShortName(value: string): string {
	const words = value
		.replace(/[_-]+/g, ' ')
		.split(/\s+/)
		.map((word) => word.replace(/[^A-Za-z0-9]/g, ''))
		.filter(Boolean)
		.filter((word) => !NAME_STOP_WORDS.has(word.toUpperCase()));

	if (words.length === 0) return value.trim().slice(0, 8).toUpperCase();
	const acronym = words.map((word) => word[0]!.toUpperCase()).join('');
	return (acronym.length >= 2 ? acronym : words[0]!.toUpperCase()).slice(0, 8);
}

function normalizeName(raw: string): string {
	const trimmed = raw.trim();
	// A single short token (e.g. "DSD" or "Maths") is already what we want.
	if (trimmed.split(/\s+/).length === 1) return trimmed.slice(0, 40);
	return toShortName(trimmed).slice(0, 40);
}

function parseDay(value: unknown): DayOfWeek | null {
	if (typeof value !== 'string') return null;
	const key = value.trim().toUpperCase().replace(/[^A-Z]/g, '');
	return DAY_ALIASES[key] ?? null;
}

function parseTime(value: unknown): string | null {
	if (typeof value !== 'string') return null;
	let raw = value.trim();
	let meridiem: 'AM' | 'PM' | null = null;
	const match = raw.match(/\b(AM|PM)\b/i);
	if (match) {
		meridiem = match[1]!.toUpperCase() as 'AM' | 'PM';
		raw = raw.replace(match[0], '').trim();
	}
	const parts = raw.split(':');
	if (parts.length === 0 || parts.length > 3) return null;
	let hour = Number(parts[0]);
	const minute = parts.length > 1 ? Number(parts[1]!.replace(/[^\d]/g, '')) : 0;
	if (!Number.isInteger(hour) || !Number.isInteger(minute)) return null;
	if (meridiem) {
		if (hour < 1 || hour > 12) return null;
		if (meridiem === 'PM' && hour !== 12) hour += 12;
		if (meridiem === 'AM' && hour === 12) hour = 0;
	}
	if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
	return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

function normalizeColor(value: unknown): string | null {
	if (typeof value !== 'string') return null;
	const raw = value.trim().toLowerCase();
	const hex = raw.startsWith('#') ? raw : `#${raw}`;
	return (
		PASTEL_SWATCHES.find((s) => s.hex.toLowerCase() === hex)?.hex ??
		PASTEL_SWATCHES.find((s) => s.name.toLowerCase() === raw)?.hex ??
		null
	);
}

function normalizeIcon(value: unknown): CourseIconKey | null {
	if (typeof value !== 'string') return null;
	const key = value.trim().toLowerCase().replace(/[^a-z0-9]/g, '');
	if ((COURSE_ICON_KEYS as readonly string[]).includes(key)) return key as CourseIconKey;
	return ICON_ALIASES[key] ?? null;
}

function autoColor(name: string, index: number, used: Set<string>): string {
	let seed = 0;
	for (let i = 0; i < name.length; i++) seed = (Math.imul(seed, 31) + name.charCodeAt(i)) | 0;
	for (let offset = 0; offset < PASTEL_SWATCHES.length; offset++) {
		const candidate = PASTEL_SWATCHES[(Math.abs(seed) + index + offset) % PASTEL_SWATCHES.length]!.hex;
		if (!used.has(candidate)) return candidate;
	}
	return PASTEL_SWATCHES[Math.abs(seed) % PASTEL_SWATCHES.length]!.hex;
}

function autoIcon(name: string): CourseIconKey {
	const lower = name.toLowerCase();
	let best: CourseIconKey = 'book-open';
	let bestLength = 0;
	for (const key of COURSE_ICON_KEYS) {
		for (const keyword of ICON_KEYWORDS[key]) {
			if (lower.includes(keyword) && keyword.length > bestLength) {
				best = key;
				bestLength = keyword.length;
			}
		}
	}
	if (bestLength > 0) return best;
	let seed = 0;
	for (let i = 0; i < name.length; i++) seed = (Math.imul(seed, 31) + name.charCodeAt(i)) | 0;
	return COURSE_ICON_KEYS[Math.abs(seed) % COURSE_ICON_KEYS.length]!;
}

function parseThreshold(value: unknown, fallback: number): number {
	const number = typeof value === 'number' ? value : typeof value === 'string' ? Number(value.trim()) : NaN;
	if (!Number.isFinite(number)) return fallback;
	return Math.round(Math.min(100, Math.max(1, number)) * 100) / 100;
}

function parseBoolean(value: unknown, fallback: boolean): boolean {
	if (typeof value === 'boolean') return value;
	if (typeof value === 'string') {
		const raw = value.trim().toLowerCase();
		if (raw === 'true' || raw === 'yes' || raw === '1') return true;
		if (raw === 'false' || raw === 'no' || raw === '0') return false;
	}
	return fallback;
}

function parseSchedules(
	value: unknown,
	courseId: string,
	courseIndex: number,
	createId: () => string,
	warnings: string[]
): ScheduleSlotDTO[] {
	if (value === null || value === undefined) return [];
	if (!Array.isArray(value)) {
		warnings.push(`Course ${courseIndex + 1}: "schedules" was not an array, so it was ignored.`);
		return [];
	}

	const slots: ScheduleSlotDTO[] = [];
	const seen = new Set<string>();
	for (const raw of value.slice(0, MAX_SLOTS_PER_COURSE)) {
		if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
		const item = raw as Record<string, unknown>;
		const day = parseDay(item.day ?? item.dayOfWeek ?? item.day_name);
		if (!day) {
			warnings.push(`Course ${courseIndex + 1}: a time slot had an invalid day and was skipped.`);
			continue;
		}
		const startTime = parseTime(item.startTime ?? item.start_time ?? item.start);
		const endTime = parseTime(item.endTime ?? item.end_time ?? item.end);
		if (item.startTime && !startTime) {
			warnings.push(`Course ${courseIndex + 1}: could not read a start time, so it was left blank.`);
		}
		if (item.endTime && !endTime) {
			warnings.push(`Course ${courseIndex + 1}: could not read an end time, so it was left blank.`);
		}
		const key = `${day}|${startTime}|${endTime}`;
		if (seen.has(key)) continue;
		seen.add(key);
		slots.push({
			id: createId(),
			courseId,
			scheduleType: 'REPEATING',
			day,
			specificDate: null,
			startTime,
			endTime
		});
	}
	return slots;
}

function fromCodePoint(code: number): string {
	if (!Number.isFinite(code) || code < 0 || code > 0x10ffff) return '';
	try {
		return String.fromCodePoint(code);
	} catch {
		return '';
	}
}

/**
 * Chat UIs escape brackets and braces as Markdown (\[, \]) and turn spaces
 * into HTML entities (&#x20;). Backslashes outside JSON strings are never
 * valid JSON, so they can be dropped without touching legitimate escapes
 * inside string values (e.g. a quote inside a course name).
 */
function stripMarkdownEscapes(text: string): string {
	let out = '';
	let inString = false;
	let escaped = false;
	for (const char of text) {
		if (inString) {
			out += char;
			if (escaped) escaped = false;
			else if (char === '\\') escaped = true;
			else if (char === '"') inString = false;
			continue;
		}
		if (char === '"') {
			inString = true;
			out += char;
		} else if (char !== '\\') {
			out += char;
		}
	}
	return out;
}

/**
 * Chat UIs often copy *rendered* Markdown instead of raw text: spaces arrive
 * as HTML entities (&#x20;), brackets are escaped (\[) and hard line breaks
 * become trailing backslashes. Normalize those artifacts before JSON.parse.
 */
export function sanitizeImportText(raw: string): string {
	let text = raw.trim();

	// A single fenced code block is fine — the app strips the wrapper.
	const fence = text.match(/^```(?:json)?\s*\n([\s\S]*?)\n?```\s*$/i);
	if (fence) text = fence[1]!.trim();

	text = text
		.replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => fromCodePoint(parseInt(hex, 16)))
		.replace(/&#(\d+);/g, (_, dec: string) => fromCodePoint(Number(dec)))
		.replace(/&nbsp;/gi, ' ')
		.replace(/&quot;/gi, '"')
		.replace(/&apos;/gi, "'")
		.replace(/&lt;/gi, '<')
		.replace(/&gt;/gi, '>')
		.replace(/&amp;/gi, '&');

	// ChatGPT escapes JSON punctuation for Markdown: \[ -> [ and \] -> ].
	text = stripMarkdownEscapes(text);
	// Markdown hard breaks are copied as "\" immediately before the newline.
	text = text.replace(/\\+\r?\n/g, '');

	// Drop any prose around the JSON, e.g. "Here is your JSON:".
	const first = text.search(/[[{]/);
	const last = Math.max(text.lastIndexOf('}'), text.lastIndexOf(']'));
	if (first !== -1 && last > first) text = text.slice(first, last + 1);

	return text.trim();
}

/** Try the careful pass first, then a fully-unescaped pass for chats that escape every quote. */
function parseJsonText(cleaned: string): unknown {
	try {
		return JSON.parse(cleaned);
	} catch {
		const unescaped = cleaned.replace(/\\(["\[\]{}])/g, '$1');
		if (unescaped === cleaned) throw new Error('invalid JSON');
		return JSON.parse(unescaped);
	}
}

function extractList(parsed: unknown): unknown[] | null {
	if (Array.isArray(parsed)) return parsed;
	if (parsed && typeof parsed === 'object') {
		const courses = (parsed as Record<string, unknown>).courses;
		if (Array.isArray(courses)) return courses;
	}
	return null;
}


/**
 * Validates and normalizes AI-generated JSON into courses
 * that can be handed straight to the importer. Throws a user-facing message
 * for structural problems; skips individual bad entries and reports warnings.
 */
export function parseCourseImport(raw: string, options: CourseImportOptions): CourseImportResult {
	const cleaned = sanitizeImportText(raw);
	if (!/^[[{]/.test(cleaned)) {
		throw new Error('Expected JSON ({"courses": [...]}) or a plain array.');
	}

	let parsed: unknown;
	try {
		parsed = parseJsonText(cleaned);
	} catch {
		throw new Error('That is not valid JSON. Paste the JSON block the AI returned.');
	}

	const list = extractList(parsed);
	if (!list) {
		throw new Error('Expected a JSON array of courses, or an object with a "courses" array.');
	}
	if (list.length === 0) throw new Error('No courses found in the JSON.');
	if (list.length > MAX_COURSES) {
		throw new Error(`Too many courses (${list.length}). The limit is ${MAX_COURSES}.`);
	}

	const createId = options.createId ?? defaultId;
	const warnings: string[] = [];
	const courses: RawCourseDTO[] = [];
	const usedColors = new Set<string>();
	const usedIds = new Set<string>();

	for (const [index, entry] of list.entries()) {
		if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
			warnings.push(`Entry ${index + 1} was skipped because it is not a course object.`);
			continue;
		}
		const item = entry as Record<string, unknown>;
		const rawName = firstString(item, [
			'name',
			'shortName',
			'short_name',
			'course',
			'courseName',
			'title',
			'fullName',
			'full_name'
		]);
		if (!rawName) {
			warnings.push(`Course ${index + 1} was skipped because it has no name.`);
			continue;
		}

		const name = normalizeName(rawName);
		const rawDescription = firstString(item, [
			'description',
			'desc',
			'fullName',
			'full_name',
			'title'
		]);
		const descriptionSource = rawDescription ?? (rawName.includes(' ') ? rawName : null);
		const description = descriptionSource
			? descriptionSource.trim().slice(0, MAX_DESCRIPTION_LENGTH).trim() || null
			: null;
		const color = normalizeColor(item.color) ?? autoColor(name, index, usedColors);
		usedColors.add(color);
		// Use the unshortened title/description for keyword matching: "DSD" alone
		// carries no subject hint, while "Digital System Design" resolves to circuit-board.
		const iconSvg =
			normalizeIcon(item.icon ?? item.iconSvg ?? item.icon_key) ??
			autoIcon(description ?? rawName);
		const threshold = parseThreshold(item.threshold, options.defaultThreshold);
		const odIsPresent = parseBoolean(item.odIsPresent, options.defaultOdIsPresent);

		let id = createId();
		while (usedIds.has(id)) id = createId();
		usedIds.add(id);

		courses.push({
			id,
			semesterId: options.semesterId,
			name,
			description,
			color,
			iconSvg,
			threshold,
			odIsPresent,
			schedules: parseSchedules(item.schedules, id, index, createId, warnings)
		});
	}

	if (courses.length === 0) {
		throw new Error('No valid courses were found. Each course needs at least a "name".');
	}
	return { courses, warnings };
}

/**
 * Applies user-edited preview names onto parsed courses, returning trimmed
 * course payloads for import along with any course IDs whose name is blank.
 */
export function applyImportedCourseNames(
	courses: readonly RawCourseDTO[],
	editedNames: Readonly<Record<string, string>>
): CourseImportResolution {
	const blankCourseIds: string[] = [];
	const resolved = courses.map((course) => {
		const rawName = Object.hasOwn(editedNames, course.id) ? editedNames[course.id]! : course.name;
		const trimmed = rawName.trim();
		if (!trimmed) blankCourseIds.push(course.id);
		return trimmed === course.name ? course : { ...course, name: trimmed };
	});
	return { courses: resolved, blankCourseIds };
}

export function isValidDay(value: string): value is DayOfWeek {
	return VALID_DAYS.has(value as DayOfWeek);
}
