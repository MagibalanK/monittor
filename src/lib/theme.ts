import type { DarkPaletteId } from '$lib/types';

export type { DarkPaletteId } from '$lib/types';

/**
 * Canonical color palette and CSS custom-property generator for Monittor.
 *
 * Light and dark palettes are cleanly separated in `LIGHT_THEME`,
 * `DARK_THEME` (Graphite), `DARK_THEME_BLUE` (Midnight), and
 * `DARK_THEME_OLED` (Obsidian), organized into modular semantic sections.
 * Changing any token here updates SSR HTML chrome (`theme-color` and pre-paint
 * styles), Tailwind CSS v4 utilities, Svelte `<style>` blocks, SVG
 * charts/illustrations, course swatches, loading bars, and offline fallback UI.
 */

export type ResolvedThemeMode = 'light' | 'dark';

export interface CourseSwatch {
	name: string;
	/** Persisted key and light-mode pastel fill. */
	hex: string;
	/** Rich muted fill used in dark mode. */
	darkHex: string;
	/** Soft light background tint associated with the swatch. */
	softBg: string;
}

export interface ThemeDefinition {
	/** Root viewport canvas and browser chrome tint. */
	canvas: {
		bg: string;
		themeColor: string;
	};
	/** Paper surfaces, modals, form inputs, progress tracks, and backdrops. */
	surface: {
		primary: string;
		primaryHover: string;
		card: string;
		cardSm: string;
		raised: string;
		muted: string;
		mutedHover: string;
		emptyCell: string;
		subtle: string;
		subtleHover: string;
		track: string;
		trackHover: string;
		warmHeader: string;
		divider: string;
		cancelledStripeA: string;
		cancelledStripeB: string;
		backdrop: string;
		backdropRgb: string;
		backdropAlpha: number;
		switchThumb: string;
	};
	/** Typographic hierarchy, placeholders, and focus ring ink. */
	ink: {
		primary: string;
		strong: string;
		body: string;
		hover: string;
		secondary: string;
		muted: string;
		subtle: string;
		faint: string;
		placeholder: string;
		ring: string;
	};
	/** Strokes, hairline dividers, halos, and neo-brutalist shadows. */
	border: {
		strong: string;
		card: string;
		button: string;
		hover: string;
		subtle: string;
		soft: string;
		split: string;
		focusHalo: string;
		shadow: string;
	};
	/** Brand mascot and wordmark fill. */
	brand: {
		primary: string;
	};
	/** Present / positive / mint semantic tokens. */
	present: {
		fill: string;
		hover: string;
		soft: string;
		subtle: string;
		border: string;
		ink: string;
		strong: string;
		text: string;
		accent: string;
	};
	/** Absent / destructive / rose semantic tokens. */
	absent: {
		fill: string;
		hover: string;
		soft: string;
		softHover: string;
		subtle: string;
		subtleHover: string;
		subtleStrongHover: string;
		border: string;
		borderSoft: string;
		ink: string;
		strong: string;
		text: string;
		focusHalo: string;
		svgFill: string;
	};
	/** On-Duty (OD) / warning / paper note semantic tokens. */
	od: {
		fill: string;
		hover: string;
		soft: string;
		subtle: string;
		subtleHover: string;
		highlight: string;
		warningBg: string;
		warningBorder: string;
		warningChip: string;
		ink: string;
		strong: string;
		text: string;
	};
	/** Info / today / primary CTA sky-blue semantic tokens. */
	info: {
		fill: string;
		hover: string;
		highlight: string;
		subtle: string;
		ink: string;
		text: string;
	};
	/** Forecast / profile / simulation lavender-violet semantic tokens. */
	forecast: {
		fill: string;
		hover: string;
		soft: string;
		subtle: string;
		border: string;
		ink: string;
		text: string;
		accent: string;
	};
	/** Controls warm-yellow in light mode and decolored neutral gray in dark mode. */
	neutralChrome: {
		btnBg: string;
		btnHover: string;
		btnBorder: string;
		btnInk: string;
		weekendBg: string;
		notesDeleteInk: string;
		notesDeleteHoverInk: string;
		notesDeleteHoverBg: string;
	};
	/** Top navigation progress indicator. */
	loadingBar: {
		track: string;
		bar: string;
		glow: string;
	};
	/** Attendance Donut & trajectory chart strokes and data points. */
	charts: {
		grid: string;
		actualLine: string;
		forecastLine: string;
		thresholdLine: string;
		thresholdTick: string;
		lockedArcStroke: string;
		pointStroke: string;
		pointAttended: string;
		pointAbsent: string;
		pointOd: string;
		pointForecast: string;
		pointFallback: string;
	};
	/** Empty state paper illustrations. */
	emptyIllustration: {
		backSheetFill: string;
		binderFill: string;
		slotFill: string;
		slotStroke: string;
	};
	/** Touch gesture spotlight guide overlay. */
	guide: {
		spotlightMask: string;
		spotlightBorder: string;
		spotlightHalo: string;
		fingerBorder: string;
		fingerBg: string;
		fingerShadow: string;
		rippleBg: string;
	};
}

export const LIGHT_THEME: ThemeDefinition = {
	canvas: {
		bg: '#fbfbfd',
		themeColor: '#fbfbfd'
	},
	surface: {
		primary: '#ffffff',
		primaryHover: '#faf6ee',
		card: '#ffffff',
		cardSm: '#ffffff',
		raised: '#fffdf8',
		muted: '#faf6ee',
		mutedHover: '#faf6ee',
		emptyCell: '#faf6ee',
		subtle: '#f4f5f8',
		subtleHover: '#f3f4f6',
		track: '#e5e7eb',
		trackHover: '#d1d5db',
		warmHeader: '#f3ede0',
		divider: '#1f2937',
		cancelledStripeA: '#f3f4f6',
		cancelledStripeB: '#e5e7eb',
		backdrop: 'rgba(17, 24, 39, 0.45)',
		backdropRgb: '17, 24, 39',
		backdropAlpha: 0.45,
		switchThumb: '#ffffff'
	},
	ink: {
		primary: '#111827',
		strong: '#1f2937',
		body: '#1f2937',
		hover: '#111827',
		secondary: '#374151',
		muted: '#4b5563',
		subtle: '#6b7280',
		faint: '#9ca3af',
		placeholder: '#9ca3af',
		ring: '#111827'
	},
	border: {
		strong: '#1f2937',
		card: '#1f2937',
		button: '#1f2937',
		hover: '#1f2937',
		subtle: '#d1d5db',
		soft: 'rgba(31, 41, 55, 0.4)',
		split: 'rgba(31, 41, 55, 0.65)',
		focusHalo: 'rgba(31, 41, 55, 0.2)',
		shadow: '#1f2937'
	},
	brand: {
		primary: '#25d366'
	},
	present: {
		fill: '#86efac',
		hover: '#4ade80',
		soft: '#dcfce7',
		subtle: '#ecfdf5',
		border: '#047857',
		ink: '#022c22',
		strong: '#065f46',
		text: '#047857',
		accent: '#059669'
	},
	absent: {
		fill: '#fda4af',
		hover: '#fb7185',
		soft: '#ffe4e6',
		softHover: '#fecdd3',
		subtle: '#fff1f2',
		subtleHover: '#fff1f2',
		subtleStrongHover: '#ffe4e6',
		border: '#be123c',
		borderSoft: '#fda4af',
		ink: '#4c0519',
		strong: '#9f1239',
		text: '#be123c',
		focusHalo: 'rgba(244, 63, 94, 0.2)',
		svgFill: '#e11d48'
	},
	od: {
		fill: '#fde047',
		hover: '#facc15',
		soft: '#fef3c7',
		subtle: '#fefce8',
		subtleHover: '#fefce8',
		highlight: '#fef08a',
		warningBg: '#fffbeb',
		warningBorder: '#92400e',
		warningChip: '#fef3c7',
		ink: '#451a03',
		strong: '#78350f',
		text: '#b45309'
	},
	info: {
		fill: '#93c5fd',
		hover: '#bfdbfe',
		highlight: '#dbeafe',
		subtle: '#eff6ff',
		ink: '#172554',
		text: '#1d4ed8'
	},
	forecast: {
		fill: '#c4b5fd',
		hover: '#a78bfa',
		soft: '#ede9fe',
		subtle: '#f5f3ff',
		border: '#c4b5fd',
		ink: '#2e1065',
		text: '#6d28d9',
		accent: '#7c3aed'
	},
	neutralChrome: {
		btnBg: '#fde047',
		btnHover: '#facc15',
		btnBorder: '#1f2937',
		btnInk: '#111827',
		weekendBg: '#fef3c7',
		notesDeleteInk: '#be123c',
		notesDeleteHoverInk: '#be123c',
		notesDeleteHoverBg: '#fff1f2'
	},
	loadingBar: {
		track: 'rgba(134, 239, 172, 0.25)',
		bar: '#4ade80',
		glow: 'rgba(74, 222, 128, 0.35)'
	},
	charts: {
		grid: '#e5e7eb',
		actualLine: '#1f2937',
		forecastLine: '#7c3aed',
		thresholdLine: '#ef4444',
		thresholdTick: 'rgba(17, 24, 39, 0.7)',
		lockedArcStroke: '#1f2937',
		pointStroke: '#1f2937',
		pointAttended: '#22c55e',
		pointAbsent: '#ef4444',
		pointOd: '#eab308',
		pointForecast: '#8b5cf6',
		pointFallback: '#6b7280'
	},
	emptyIllustration: {
		backSheetFill: '#f3ede0',
		binderFill: '#faf6ee',
		slotFill: '#f8fafc',
		slotStroke: '#cbd5e1'
	},
	guide: {
		spotlightMask: 'rgba(15, 23, 42, 0.56)',
		spotlightBorder: '#fde047',
		spotlightHalo: 'rgba(31, 41, 55, 0.8)',
		fingerBorder: '#1f2937',
		fingerBg: 'rgba(254, 240, 138, 0.92)',
		fingerShadow: 'rgba(0, 0, 0, 0.18)',
		rippleBg: 'rgba(253, 224, 71, 0.6)'
	}
};

/** Legacy cool navy/slate dark palette preserved for reference or quick switching. */
export const DARK_THEME_BLUE: ThemeDefinition = {
	canvas: {
		bg: '#13161f',
		themeColor: '#13161f'
	},
	surface: {
		primary: '#212636',
		primaryHover: '#293044',
		card: '#1b1f2b',
		cardSm: '#202533',
		raised: '#1d2230',
		muted: '#242a3b',
		mutedHover: '#2c3347',
		emptyCell: '#1a1f2c',
		subtle: '#272d40',
		subtleHover: '#2c3348',
		track: '#31384e',
		trackHover: '#3d4661',
		warmHeader: '#2b3246',
		divider: '#3a4258',
		cancelledStripeA: '#232836',
		cancelledStripeB: '#2f3548',
		backdrop: 'rgba(7, 9, 15, 0.72)',
		backdropRgb: '7, 9, 15',
		backdropAlpha: 0.72,
		switchThumb: '#f1f5f9'
	},
	ink: {
		primary: '#edf1f7',
		strong: '#e2e8f0',
		body: '#d7dee9',
		hover: '#f8fafc',
		secondary: '#cbd5e1',
		muted: '#9ba8bd',
		subtle: '#8492a9',
		faint: '#6c7a93',
		placeholder: '#7c8aa3',
		ring: '#d7dee9'
	},
	border: {
		strong: '#47506a',
		card: '#464f69',
		button: '#4a5470',
		hover: '#647194',
		subtle: '#363e54',
		soft: 'rgba(148, 163, 184, 0.35)',
		split: 'rgba(11, 15, 25, 0.75)',
		focusHalo: 'rgba(148, 163, 184, 0.32)',
		shadow: '#4a5470'
	},
	brand: {
		primary: '#1daa64'
	},
	present: {
		fill: '#2b5e47',
		hover: '#367358',
		soft: '#224737',
		subtle: '#1e3a2f',
		border: '#367358',
		ink: '#dcfce7',
		strong: '#a7f3d0',
		text: '#6ee7b7',
		accent: '#6ee7b7'
	},
	absent: {
		fill: '#6d3342',
		hover: '#823d4f',
		soft: '#3d212b',
		softHover: '#542a37',
		subtle: '#331c24',
		subtleHover: '#3f222c',
		subtleStrongHover: '#4d2835',
		border: '#9e4b5f',
		borderSoft: '#7c3b4b',
		ink: '#ffe4e6',
		strong: '#fecdd3',
		text: '#fda4af',
		focusHalo: 'rgba(253, 164, 175, 0.3)',
		svgFill: '#fda4af'
	},
	od: {
		fill: '#64521d',
		hover: '#7a6423',
		soft: '#3c3319',
		subtle: '#242a3b',
		subtleHover: '#2c3347',
		highlight: '#31384e',
		warningBg: '#302817',
		warningBorder: '#8a6e2b',
		warningChip: '#44371e',
		ink: '#fef3c7',
		strong: '#fde68a',
		text: '#fcd34d'
	},
	info: {
		fill: '#2b4c73',
		hover: '#2c496d',
		highlight: '#223854',
		subtle: '#1e2d43',
		ink: '#dbeafe',
		text: '#93c5fd'
	},
	forecast: {
		fill: '#493d75',
		hover: '#5a4c8f',
		soft: '#2f274c',
		subtle: '#241e38',
		border: '#5f4f91',
		ink: '#ede9fe',
		text: '#c4b5fd',
		accent: '#c4b5fd'
	},
	neutralChrome: {
		btnBg: '#353e57',
		btnHover: '#414c69',
		btnBorder: '#5b6787',
		btnInk: '#f8fafc',
		weekendBg: '#323950',
		notesDeleteInk: '#9ba8bd',
		notesDeleteHoverInk: '#f8fafc',
		notesDeleteHoverBg: '#2c3348'
	},
	loadingBar: {
		track: 'rgba(43, 94, 71, 0.35)',
		bar: '#6ee7b7',
		glow: 'rgba(110, 231, 183, 0.3)'
	},
	charts: {
		grid: '#31384e',
		actualLine: '#e2e8f0',
		forecastLine: '#c4b5fd',
		thresholdLine: '#fb7185',
		thresholdTick: 'rgba(241, 245, 249, 0.85)',
		lockedArcStroke: '#ffffff',
		pointStroke: '#1b1f2b',
		pointAttended: '#6ee7b7',
		pointAbsent: '#fda4af',
		pointOd: '#fde047',
		pointForecast: '#c4b5fd',
		pointFallback: '#94a3b8'
	},
	emptyIllustration: {
		backSheetFill: '#1b1f2b',
		binderFill: '#31384e',
		slotFill: '#272d40',
		slotStroke: '#464f69'
	},
	guide: {
		spotlightMask: 'rgba(7, 9, 15, 0.72)',
		spotlightBorder: '#cbd5e1',
		spotlightHalo: 'rgba(11, 15, 25, 0.85)',
		fingerBorder: '#1f2937',
		fingerBg: 'rgba(254, 240, 138, 0.92)',
		fingerShadow: 'rgba(0, 0, 0, 0.18)',
		rippleBg: 'rgba(203, 213, 225, 0.35)'
	}
};

/** Neutral charcoal / near-black active dark palette. */
export const DARK_THEME: ThemeDefinition = {
	canvas: {
		bg: '#151515ff',
		themeColor: '#0d0d0d'
	},
	surface: {
		primary: '#1e1e1e',
		primaryHover: '#262626',
		card: '#161616',
		cardSm: '#1b1b1b',
		raised: '#191919',
		muted: '#202020',
		mutedHover: '#292929',
		emptyCell: '#131313',
		subtle: '#242424',
		subtleHover: '#2c2c2c',
		track: '#2e2e2e',
		trackHover: '#3b3b3b',
		warmHeader: '#252525',
		divider: '#333333',
		cancelledStripeA: '#1c1c1c',
		cancelledStripeB: '#292929',
		backdrop: 'rgba(0, 0, 0, 0.75)',
		backdropRgb: '0, 0, 0',
		backdropAlpha: 0.75,
		switchThumb: '#f5f5f5'
	},
	ink: {
		primary: '#f2f2f2',
		strong: '#e5e5e5',
		body: '#d4d4d4',
		hover: '#fafafa',
		secondary: '#cccccc',
		muted: '#a3a3a3',
		subtle: '#8a8a8a',
		faint: '#6e6e6e',
		placeholder: '#7a7a7a',
		ring: '#d4d4d4'
	},
	border: {
		strong: '#404040',
		card: '#3c3c3c',
		button: '#444444',
		hover: '#636363',
		subtle: '#2c2c2c',
		soft: 'rgba(163, 163, 163, 0.3)',
		split: 'rgba(0, 0, 0, 0.75)',
		focusHalo: 'rgba(163, 163, 163, 0.32)',
		shadow: '#444444'
	},
	brand: {
		primary: '#1daa64'
	},
	present: {
		fill: '#2b5e47',
		hover: '#367358',
		soft: '#224737',
		subtle: '#1e3a2f',
		border: '#367358',
		ink: '#dcfce7',
		strong: '#a7f3d0',
		text: '#6ee7b7',
		accent: '#6ee7b7'
	},
	absent: {
		fill: '#6d3342',
		hover: '#823d4f',
		soft: '#3d212b',
		softHover: '#542a37',
		subtle: '#331c24',
		subtleHover: '#3f222c',
		subtleStrongHover: '#4d2835',
		border: '#9e4b5f',
		borderSoft: '#7c3b4b',
		ink: '#ffe4e6',
		strong: '#fecdd3',
		text: '#fda4af',
		focusHalo: 'rgba(253, 164, 175, 0.3)',
		svgFill: '#fda4af'
	},
	od: {
		fill: '#64521d',
		hover: '#7a6423',
		soft: '#3c3319',
		subtle: '#202020',
		subtleHover: '#292929',
		highlight: '#2e2e2e',
		warningBg: '#302817',
		warningBorder: '#8a6e2b',
		warningChip: '#44371e',
		ink: '#fef3c7',
		strong: '#fde68a',
		text: '#fcd34d'
	},
	info: {
		fill: '#2b4c73',
		hover: '#2c496d',
		highlight: '#223854',
		subtle: '#1e2d43',
		ink: '#dbeafe',
		text: '#93c5fd'
	},
	forecast: {
		fill: '#493d75',
		hover: '#5a4c8f',
		soft: '#2f274c',
		subtle: '#241e38',
		border: '#5f4f91',
		ink: '#ede9fe',
		text: '#c4b5fd',
		accent: '#c4b5fd'
	},
	neutralChrome: {
		btnBg: '#2e2e2e',
		btnHover: '#3a3a3a',
		btnBorder: '#525252',
		btnInk: '#fafafa',
		weekendBg: '#252525',
		notesDeleteInk: '#a3a3a3',
		notesDeleteHoverInk: '#fafafa',
		notesDeleteHoverBg: '#2c2c2c'
	},
	loadingBar: {
		track: 'rgba(43, 94, 71, 0.35)',
		bar: '#6ee7b7',
		glow: 'rgba(110, 231, 183, 0.3)'
	},
	charts: {
		grid: '#2c2c2c',
		actualLine: '#e5e5e5',
		forecastLine: '#c4b5fd',
		thresholdLine: '#fb7185',
		thresholdTick: 'rgba(245, 245, 245, 0.85)',
		lockedArcStroke: '#ffffff',
		pointStroke: '#161616',
		pointAttended: '#6ee7b7',
		pointAbsent: '#fda4af',
		pointOd: '#fde047',
		pointForecast: '#c4b5fd',
		pointFallback: '#a3a3a3'
	},
	emptyIllustration: {
		backSheetFill: '#161616',
		binderFill: '#2e2e2e',
		slotFill: '#242424',
		slotStroke: '#3c3c3c'
	},
	guide: {
		spotlightMask: 'rgba(0, 0, 0, 0.75)',
		spotlightBorder: '#d4d4d4',
		spotlightHalo: 'rgba(0, 0, 0, 0.85)',
		fingerBorder: '#171717',
		fingerBg: 'rgba(254, 240, 138, 0.92)',
		fingerShadow: 'rgba(0, 0, 0, 0.28)',
		rippleBg: 'rgba(212, 212, 212, 0.35)'
	}
};

/** Pitch-black OLED dark palette maximizing true `#000000` pixels. */
export const DARK_THEME_OLED: ThemeDefinition = {
	canvas: {
		bg: '#000000',
		themeColor: '#000000'
	},
	surface: {
		primary: '#121212',
		primaryHover: '#1c1c1c',
		card: '#000000',
		cardSm: '#0b0b0b',
		raised: '#0a0a0a',
		muted: '#141414',
		mutedHover: '#1e1e1e',
		emptyCell: '#000000',
		subtle: '#191919',
		subtleHover: '#222222',
		track: '#262626',
		trackHover: '#333333',
		warmHeader: '#161616',
		divider: '#2b2b2b',
		cancelledStripeA: '#0a0a0a',
		cancelledStripeB: '#191919',
		backdrop: 'rgba(0, 0, 0, 0.84)',
		backdropRgb: '0, 0, 0',
		backdropAlpha: 0.84,
		switchThumb: '#f5f5f5'
	},
	ink: {
		primary: '#f5f5f5',
		strong: '#e5e5e5',
		body: '#d4d4d4',
		hover: '#ffffff',
		secondary: '#cccccc',
		muted: '#9e9e9e',
		subtle: '#808080',
		faint: '#666666',
		placeholder: '#737373',
		ring: '#d4d4d4'
	},
	border: {
		strong: '#383838',
		card: '#2e2e2e',
		button: '#383838',
		hover: '#595959',
		subtle: '#242424',
		soft: 'rgba(163, 163, 163, 0.28)',
		split: 'rgba(0, 0, 0, 0.85)',
		focusHalo: 'rgba(163, 163, 163, 0.3)',
		shadow: '#363636'
	},
	brand: {
		primary: '#1daa64'
	},
	present: {
		fill: '#224e3b',
		hover: '#2c634b',
		soft: '#183629',
		subtle: '#12291f',
		border: '#2e6a50',
		ink: '#dcfce7',
		strong: '#a7f3d0',
		text: '#6ee7b7',
		accent: '#6ee7b7'
	},
	absent: {
		fill: '#5c2635',
		hover: '#702f41',
		soft: '#2e161d',
		softHover: '#421e28',
		subtle: '#241117',
		subtleHover: '#30161f',
		subtleStrongHover: '#3d1c27',
		border: '#8f4053',
		borderSoft: '#692f3d',
		ink: '#ffe4e6',
		strong: '#fecdd3',
		text: '#fda4af',
		focusHalo: 'rgba(253, 164, 175, 0.28)',
		svgFill: '#fda4af'
	},
	od: {
		fill: '#574616',
		hover: '#6b561c',
		soft: '#2e2610',
		subtle: '#141414',
		subtleHover: '#1e1e1e',
		highlight: '#242424',
		warningBg: '#211b0e',
		warningBorder: '#7d6223',
		warningChip: '#362b14',
		ink: '#fef3c7',
		strong: '#fde68a',
		text: '#fcd34d'
	},
	info: {
		fill: '#233f61',
		hover: '#2b4c73',
		highlight: '#192a40',
		subtle: '#131f2e',
		ink: '#dbeafe',
		text: '#93c5fd'
	},
	forecast: {
		fill: '#3d3263',
		hover: '#4d407d',
		soft: '#231d3b',
		subtle: '#181429',
		border: '#544585',
		ink: '#ede9fe',
		text: '#c4b5fd',
		accent: '#c4b5fd'
	},
	neutralChrome: {
		btnBg: '#1f1f1f',
		btnHover: '#2b2b2b',
		btnBorder: '#454545',
		btnInk: '#fafafa',
		weekendBg: '#171717',
		notesDeleteInk: '#9e9e9e',
		notesDeleteHoverInk: '#ffffff',
		notesDeleteHoverBg: '#222222'
	},
	loadingBar: {
		track: 'rgba(34, 78, 59, 0.35)',
		bar: '#6ee7b7',
		glow: 'rgba(110, 231, 183, 0.28)'
	},
	charts: {
		grid: '#242424',
		actualLine: '#e5e5e5',
		forecastLine: '#c4b5fd',
		thresholdLine: '#fb7185',
		thresholdTick: 'rgba(245, 245, 245, 0.85)',
		lockedArcStroke: '#ffffff',
		pointStroke: '#000000',
		pointAttended: '#6ee7b7',
		pointAbsent: '#fda4af',
		pointOd: '#fde047',
		pointForecast: '#c4b5fd',
		pointFallback: '#9e9e9e'
	},
	emptyIllustration: {
		backSheetFill: '#000000',
		binderFill: '#242424',
		slotFill: '#141414',
		slotStroke: '#2e2e2e'
	},
	guide: {
		spotlightMask: 'rgba(0, 0, 0, 0.84)',
		spotlightBorder: '#d4d4d4',
		spotlightHalo: 'rgba(0, 0, 0, 0.9)',
		fingerBorder: '#171717',
		fingerBg: 'rgba(254, 240, 138, 0.92)',
		fingerShadow: 'rgba(0, 0, 0, 0.35)',
		rippleBg: 'rgba(212, 212, 212, 0.3)'
	}
};

export interface DarkPaletteOption {
	id: DarkPaletteId;
	label: string;
	description: string;
	previewColor: string;
	theme: ThemeDefinition;
}

export const DARK_PALETTE_OPTIONS: readonly DarkPaletteOption[] = [
	{
		id: 'midnight',
		label: 'Midnight',
		description: 'Deep navy slate',
		previewColor: '#47689e',
		theme: DARK_THEME_BLUE
	},
	{
		id: 'graphite',
		label: 'Graphite',
		description: 'Neutral charcoal gray',
		previewColor: '#525252',
		theme: DARK_THEME
	},
	{
		id: 'obsidian',
		label: 'Obsidian',
		description: 'Pitch black OLED',
		previewColor: '#000000',
		theme: DARK_THEME_OLED
	}
];

export const DEFAULT_DARK_PALETTE: DarkPaletteId = 'graphite';

export const DARK_PALETTE_IDS: readonly DarkPaletteId[] = DARK_PALETTE_OPTIONS.map((o) => o.id);

export const DARK_PALETTES: Record<DarkPaletteId, ThemeDefinition> = {
	midnight: DARK_THEME_BLUE,
	graphite: DARK_THEME,
	obsidian: DARK_THEME_OLED
};

export const THEMES: Record<ResolvedThemeMode, ThemeDefinition> = {
	light: LIGHT_THEME,
	dark: DARK_THEME
};

export const THEME_CHROME_COLORS: Record<ResolvedThemeMode, string> = {
	light: LIGHT_THEME.canvas.themeColor,
	dark: DARK_THEME.canvas.themeColor
};

export const DARK_THEME_CHROME_COLORS: Record<DarkPaletteId, string> = {
	midnight: DARK_THEME_BLUE.canvas.themeColor,
	graphite: DARK_THEME.canvas.themeColor,
	obsidian: DARK_THEME_OLED.canvas.themeColor
};

export const BRAND_COLORS: Record<ResolvedThemeMode, string> = {
	light: LIGHT_THEME.brand.primary,
	dark: DARK_THEME.brand.primary
};

export const PASTEL_SWATCHES: readonly CourseSwatch[] = [
	{ name: 'Mint Paper', hex: '#86EFAC', darkHex: '#3D7A5A', softBg: '#ECFDF5' },
	{ name: 'Sky Ink', hex: '#93C5FD', darkHex: '#3E6E9E', softBg: '#EFF6FF' },
	{ name: 'Butter Cream', hex: '#FDE047', darkHex: '#947B2E', softBg: '#FEFCE8' },
	{ name: 'Peach Coral', hex: '#FDA4AF', darkHex: '#9C4C5B', softBg: '#FFF1F2' },
	{ name: 'Lavender Mist', hex: '#C4B5FD', darkHex: '#6B5A9E', softBg: '#F5F3FF' },
	{ name: 'Apricot Sun', hex: '#FDBA74', darkHex: '#996136', softBg: '#FFF7ED' },
	{ name: 'Aqua Teal', hex: '#5EEAD4', darkHex: '#337B71', softBg: '#F0FDFA' },
	{ name: 'Blush Rose', hex: '#F9A8D4', darkHex: '#944D76', softBg: '#FDF2F8' }
];

export const DEFAULT_COURSE_COLOR = PASTEL_SWATCHES[0].hex;

const SWATCH_BY_HEX = new Map(PASTEL_SWATCHES.map((s) => [s.hex.toUpperCase(), s]));

/** Returns the active `ThemeDefinition` for light mode or the chosen dark palette. */
export function getThemePalette(
	isDark: boolean,
	darkPalette: DarkPaletteId = DEFAULT_DARK_PALETTE
): ThemeDefinition {
	if (!isDark) return LIGHT_THEME;
	return DARK_PALETTES[darkPalette] ?? DARK_THEME;
}

/** Resolves a persisted course color hex to its light or dark swatch variant. */
export function getThemedCourseColor(color: string, isDark: boolean): string {
	const swatch = SWATCH_BY_HEX.get(color.toUpperCase());
	if (!swatch) return color;
	return isDark ? swatch.darkHex : swatch.hex;
}

type CssVarBinding = readonly [name: `--t-${string}`, read: (theme: ThemeDefinition) => string];

export const THEME_CSS_BINDINGS: readonly CssVarBinding[] = [
	// Canvas
	['--t-canvas-bg', (t) => t.canvas.bg],

	// Surfaces
	['--t-surface-primary', (t) => t.surface.primary],
	['--t-surface-primary-hover', (t) => t.surface.primaryHover],
	['--t-surface-card', (t) => t.surface.card],
	['--t-surface-card-sm', (t) => t.surface.cardSm],
	['--t-surface-raised', (t) => t.surface.raised],
	['--t-surface-muted', (t) => t.surface.muted],
	['--t-surface-muted-hover', (t) => t.surface.mutedHover],
	['--t-surface-empty-cell', (t) => t.surface.emptyCell],
	['--t-surface-subtle', (t) => t.surface.subtle],
	['--t-surface-subtle-hover', (t) => t.surface.subtleHover],
	['--t-surface-track', (t) => t.surface.track],
	['--t-surface-track-hover', (t) => t.surface.trackHover],
	['--t-surface-warm-header', (t) => t.surface.warmHeader],
	['--t-surface-divider', (t) => t.surface.divider],
	['--t-cancelled-stripe-a', (t) => t.surface.cancelledStripeA],
	['--t-cancelled-stripe-b', (t) => t.surface.cancelledStripeB],
	['--t-surface-backdrop', (t) => t.surface.backdrop],
	['--t-backdrop-rgb', (t) => t.surface.backdropRgb],
	['--t-backdrop-alpha', (t) => String(t.surface.backdropAlpha)],
	['--t-switch-thumb', (t) => t.surface.switchThumb],

	// Ink
	['--t-ink-primary', (t) => t.ink.primary],
	['--t-ink-strong', (t) => t.ink.strong],
	['--t-ink-body', (t) => t.ink.body],
	['--t-ink-hover', (t) => t.ink.hover],
	['--t-ink-secondary', (t) => t.ink.secondary],
	['--t-ink-muted', (t) => t.ink.muted],
	['--t-ink-subtle', (t) => t.ink.subtle],
	['--t-ink-faint', (t) => t.ink.faint],
	['--t-ink-placeholder', (t) => t.ink.placeholder],
	['--t-ink-ring', (t) => t.ink.ring],

	// Borders & shadows
	['--t-border-strong', (t) => t.border.strong],
	['--t-border-card', (t) => t.border.card],
	['--t-border-button', (t) => t.border.button],
	['--t-border-hover', (t) => t.border.hover],
	['--t-border-subtle', (t) => t.border.subtle],
	['--t-border-soft', (t) => t.border.soft],
	['--t-border-split', (t) => t.border.split],
	['--t-border-focus-halo', (t) => t.border.focusHalo],
	['--t-border-shadow', (t) => t.border.shadow],

	// Brand
	['--t-brand', (t) => t.brand.primary],

	// Present
	['--t-present-fill', (t) => t.present.fill],
	['--t-present-hover', (t) => t.present.hover],
	['--t-present-soft', (t) => t.present.soft],
	['--t-present-subtle', (t) => t.present.subtle],
	['--t-present-border', (t) => t.present.border],
	['--t-present-ink', (t) => t.present.ink],
	['--t-present-strong', (t) => t.present.strong],
	['--t-present-text', (t) => t.present.text],
	['--t-present-accent', (t) => t.present.accent],

	// Absent
	['--t-absent-fill', (t) => t.absent.fill],
	['--t-absent-hover', (t) => t.absent.hover],
	['--t-absent-soft', (t) => t.absent.soft],
	['--t-absent-soft-hover', (t) => t.absent.softHover],
	['--t-absent-subtle', (t) => t.absent.subtle],
	['--t-absent-subtle-hover', (t) => t.absent.subtleHover],
	['--t-absent-subtle-strong-hover', (t) => t.absent.subtleStrongHover],
	['--t-absent-border', (t) => t.absent.border],
	['--t-absent-border-soft', (t) => t.absent.borderSoft],
	['--t-absent-ink', (t) => t.absent.ink],
	['--t-absent-strong', (t) => t.absent.strong],
	['--t-absent-text', (t) => t.absent.text],
	['--t-absent-focus-halo', (t) => t.absent.focusHalo],
	['--t-absent-svg-fill', (t) => t.absent.svgFill],

	// OD & warnings
	['--t-od-fill', (t) => t.od.fill],
	['--t-od-hover', (t) => t.od.hover],
	['--t-od-soft', (t) => t.od.soft],
	['--t-od-subtle', (t) => t.od.subtle],
	['--t-od-subtle-hover', (t) => t.od.subtleHover],
	['--t-od-highlight', (t) => t.od.highlight],
	['--t-od-warning-bg', (t) => t.od.warningBg],
	['--t-od-warning-border', (t) => t.od.warningBorder],
	['--t-od-warning-chip', (t) => t.od.warningChip],
	['--t-od-ink', (t) => t.od.ink],
	['--t-od-strong', (t) => t.od.strong],
	['--t-od-text', (t) => t.od.text],

	// Info
	['--t-info-fill', (t) => t.info.fill],
	['--t-info-hover', (t) => t.info.hover],
	['--t-info-highlight', (t) => t.info.highlight],
	['--t-info-subtle', (t) => t.info.subtle],
	['--t-info-ink', (t) => t.info.ink],
	['--t-info-text', (t) => t.info.text],

	// Forecast
	['--t-forecast-fill', (t) => t.forecast.fill],
	['--t-forecast-hover', (t) => t.forecast.hover],
	['--t-forecast-soft', (t) => t.forecast.soft],
	['--t-forecast-subtle', (t) => t.forecast.subtle],
	['--t-forecast-border', (t) => t.forecast.border],
	['--t-forecast-ink', (t) => t.forecast.ink],
	['--t-forecast-text', (t) => t.forecast.text],
	['--t-forecast-accent', (t) => t.forecast.accent],

	// Neutralized chrome in dark mode
	['--t-neutral-btn-bg', (t) => t.neutralChrome.btnBg],
	['--t-neutral-btn-hover', (t) => t.neutralChrome.btnHover],
	['--t-neutral-btn-border', (t) => t.neutralChrome.btnBorder],
	['--t-neutral-btn-ink', (t) => t.neutralChrome.btnInk],
	['--t-neutral-weekend-bg', (t) => t.neutralChrome.weekendBg],
	['--t-notes-delete-ink', (t) => t.neutralChrome.notesDeleteInk],
	['--t-notes-delete-hover-ink', (t) => t.neutralChrome.notesDeleteHoverInk],
	['--t-notes-delete-hover-bg', (t) => t.neutralChrome.notesDeleteHoverBg],

	// Loading bar
	['--t-loading-track', (t) => t.loadingBar.track],
	['--t-loading-bar', (t) => t.loadingBar.bar],
	['--t-loading-glow', (t) => t.loadingBar.glow],

	// Charts
	['--t-chart-grid', (t) => t.charts.grid],
	['--t-chart-actual-line', (t) => t.charts.actualLine],
	['--t-chart-forecast-line', (t) => t.charts.forecastLine],
	['--t-chart-threshold-line', (t) => t.charts.thresholdLine],
	['--t-chart-threshold-tick', (t) => t.charts.thresholdTick],
	['--t-chart-locked-arc-stroke', (t) => t.charts.lockedArcStroke],
	['--t-chart-point-stroke', (t) => t.charts.pointStroke],
	['--t-chart-point-attended', (t) => t.charts.pointAttended],
	['--t-chart-point-absent', (t) => t.charts.pointAbsent],
	['--t-chart-point-od', (t) => t.charts.pointOd],
	['--t-chart-point-forecast', (t) => t.charts.pointForecast],
	['--t-chart-point-fallback', (t) => t.charts.pointFallback],

	// Empty state illustrations
	['--t-empty-sheet-back', (t) => t.emptyIllustration.backSheetFill],
	['--t-empty-binder', (t) => t.emptyIllustration.binderFill],
	['--t-empty-slot-fill', (t) => t.emptyIllustration.slotFill],
	['--t-empty-slot-stroke', (t) => t.emptyIllustration.slotStroke],

	// Gesture guide overlay
	['--t-guide-spotlight-mask', (t) => t.guide.spotlightMask],
	['--t-guide-spotlight-border', (t) => t.guide.spotlightBorder],
	['--t-guide-spotlight-halo', (t) => t.guide.spotlightHalo],
	['--t-guide-finger-border', (t) => t.guide.fingerBorder],
	['--t-guide-finger-bg', (t) => t.guide.fingerBg],
	['--t-guide-finger-shadow', (t) => t.guide.fingerShadow],
	['--t-guide-ripple-bg', (t) => t.guide.rippleBg]
];

function serializeCssDeclarations(theme: ThemeDefinition): string {
	return THEME_CSS_BINDINGS.map(([name, read]) => `${name}:${read(theme)};`).join('');
}

/** Generates the `:root`, default `html.dark`, and dark-palette variant stylesheet. */
export function buildThemeCss(): string {
	const darkRules = [
		['html.dark', DARK_THEME],
		['html.dark.dark-midnight', DARK_THEME_BLUE],
		['html.dark.dark-obsidian', DARK_THEME_OLED]
	] as const;

	return (
		`:root{color-scheme:light;${serializeCssDeclarations(LIGHT_THEME)}}` +
		darkRules
			.map(([selector, theme]) => `${selector}{color-scheme:dark;${serializeCssDeclarations(theme)}}`)
			.join('')
	);
}
