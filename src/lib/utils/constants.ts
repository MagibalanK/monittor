export interface PastelSwatch {
	name: string;
	hex: string;
	darkHex: string;
	softBg: string;
}

export const PASTEL_SWATCHES: PastelSwatch[] = [
	{ name: 'Mint Paper', hex: '#86EFAC', darkHex: '#3D7A5A', softBg: '#ECFDF5' },
	{ name: 'Sky Ink', hex: '#93C5FD', darkHex: '#3E6E9E', softBg: '#EFF6FF' },
	{ name: 'Butter Cream', hex: '#FDE047', darkHex: '#947B2E', softBg: '#FEFCE8' },
	{ name: 'Peach Coral', hex: '#FDA4AF', darkHex: '#9C4C5B', softBg: '#FFF1F2' },
	{ name: 'Lavender Mist', hex: '#C4B5FD', darkHex: '#6B5A9E', softBg: '#F5F3FF' },
	{ name: 'Apricot Sun', hex: '#FDBA74', darkHex: '#996136', softBg: '#FFF7ED' },
	{ name: 'Aqua Teal', hex: '#5EEAD4', darkHex: '#337B71', softBg: '#F0FDFA' },
	{ name: 'Blush Rose', hex: '#F9A8D4', darkHex: '#944D76', softBg: '#FDF2F8' }
];

const DARK_SWATCH_MAP = new Map<string, string>(
	PASTEL_SWATCHES.map((s) => [s.hex.toLowerCase(), s.darkHex])
);

export function getThemedCourseColor(hex: string, isDark: boolean): string {
	if (!isDark) return hex;
	return DARK_SWATCH_MAP.get(hex.toLowerCase()) ?? hex;
}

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
