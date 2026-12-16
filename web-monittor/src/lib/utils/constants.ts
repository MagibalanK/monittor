import {
	PASTEL_SWATCHES as THEME_PASTEL_SWATCHES,
	getThemedCourseColor,
	type CourseSwatch
} from '$lib/theme';

export type PastelSwatch = CourseSwatch;

export const PASTEL_SWATCHES: PastelSwatch[] = [...THEME_PASTEL_SWATCHES];

export { getThemedCourseColor };

export const COURSE_ICON_KEYS = [
	'book-open',
	'cpu',
	'code-2',
	'flask-conical',
	'calculator',
	'atom',
	'database',
	'circuit-board',
	'globe',
	'pen-tool',
	'layers',
	'terminal'
] as const;

export type CourseIconKey = (typeof COURSE_ICON_KEYS)[number];

export const MAX_CLASS_NOTE_LENGTH = 100;
