import type { DarkPaletteId } from '$lib/types';

export type { DarkPaletteId } from '$lib/types';

/**
 * Canonical color palette and CSS custom-property generator for Monittor.
 *
 * Every palette is generated from a compact set of base HSL colors defined
 * below (`LIGHT_BASE_PALETTE`, `DARK_SEMANTIC_BASES`, and
 * `DARK_PALETTE_BASES`). Modifying a single base color automatically derives
 * all fills, hovers, soft/subtle washes, borders, inks, charts, and chrome
 * tokens for that color family.
 *
 * Changing any token here updates SSR HTML chrome (`theme-color` and pre-paint
 * styles), Tailwind CSS v4 utilities, Svelte `<style>` blocks, SVG
 * charts/illustrations, course swatches, loading bars, and offline fallback UI.
 */

export type ResolvedThemeMode = 'light' | 'dark';

export interface HslColor {
	/** Hue in degrees (`0..360`). */
	readonly h: number;
	/** Saturation percentage (`0..100`). */
	readonly s: number;
	/** Lightness percentage (`0..100`). */
	readonly l: number;
}

export interface HslAdjustment {
	/** Additive hue offset in degrees. */
	dh?: number;
	/** Additive saturation offset in percentage points (clamped `0..100`). */
	ds?: number;
	/** Additive lightness offset in percentage points (clamped `0..100`). */
	dl?: number;
	/** Multiplicative saturation factor applied before `ds` (preserves `s === 0` grays). */
	ms?: number;
	/** Multiplicative lightness factor applied before `dl`. */
	ml?: number;
	/** Explicit hue override in degrees. */
	h?: number;
	/** Explicit saturation override (`0..100`). */
	s?: number;
	/** Explicit lightness override (`0..100`). */
	l?: number;
}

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
	/** Controls warm-yellow in light mode and decolored neutral chrome in dark mode. */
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
	/** App update prompt rocket illustration. */
	updatePrompt: {
		skyBg: string;
		rocketTip: string;
		rocketFin: string;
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

// ============================================================================
// HSL Color Primitives
// ============================================================================

function clamp(value: number, min: number, max: number): number {
	return Math.min(max, Math.max(min, value));
}

function wrapHue(hue: number): number {
	return ((hue % 360) + 360) % 360;
}

/** Creates a normalized HSL color value (`h`: 0..360, `s`: 0..100, `l`: 0..100). */
export function hsl(h: number, s: number, l: number): HslColor {
	return { h: wrapHue(h), s: clamp(s, 0, 100), l: clamp(l, 0, 100) };
}

/**
 * Derives a variant from an HSL base color by shifting hue/saturation/lightness.
 * Multiplicative factors (`ms`, `ml`) preserve neutral grays when `base.s === 0`.
 */
export function adjustHsl(base: HslColor, adj: HslAdjustment = {}): HslColor {
	const h = adj.h !== undefined ? wrapHue(adj.h) : wrapHue(base.h + (adj.dh ?? 0));
	const s =
		adj.s !== undefined
			? clamp(adj.s, 0, 100)
			: clamp(base.s * (adj.ms ?? 1) + (adj.ds ?? 0), 0, 100);
	const l =
		adj.l !== undefined
			? clamp(adj.l, 0, 100)
			: clamp(base.l * (adj.ml ?? 1) + (adj.dl ?? 0), 0, 100);
	return { h, s, l };
}

function hslToRgb(color: HslColor): readonly [number, number, number] {
	const s = clamp(color.s, 0, 100) / 100;
	const l = clamp(color.l, 0, 100) / 100;

	// Short-circuit achromatic colors so neutral grays guarantee exact R === G === B.
	if (s === 0) {
		const channel = Math.round(l * 255);
		return [channel, channel, channel];
	}

	const h = wrapHue(color.h) / 360;
	const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
	const p = 2 * l - q;
	const hueToChannel = (t: number): number => {
		let u = t;
		if (u < 0) u += 1;
		if (u > 1) u -= 1;
		if (u < 1 / 6) return p + (q - p) * 6 * u;
		if (u < 1 / 2) return q;
		if (u < 2 / 3) return p + (q - p) * (2 / 3 - u) * 6;
		return p;
	};

	return [
		Math.round(hueToChannel(h + 1 / 3) * 255),
		Math.round(hueToChannel(h) * 255),
		Math.round(hueToChannel(h - 1 / 3) * 255)
	];
}

function rgbToHsl(r: number, g: number, b: number): HslColor {
	const rn = r / 255;
	const gn = g / 255;
	const bn = b / 255;
	const max = Math.max(rn, gn, bn);
	const min = Math.min(rn, gn, bn);
	const l = (max + min) / 2;
	if (max === min) return hsl(0, 0, l * 100);

	const d = max - min;
	const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
	let h = 0;
	switch (max) {
		case rn:
			h = (gn - bn) / d + (gn < bn ? 6 : 0);
			break;
		case gn:
			h = (bn - rn) / d + 2;
			break;
		case bn:
			h = (rn - gn) / d + 4;
			break;
	}
	return hsl(h * 60, s * 100, l * 100);
}

function hexToHsl(hex: string): HslColor {
	const clean = hex.replace('#', '');
	return rgbToHsl(
		parseInt(clean.slice(0, 2), 16),
		parseInt(clean.slice(2, 4), 16),
		parseInt(clean.slice(4, 6), 16)
	);
}

/** Formats an HSL color as a lowercase 6-digit `#rrggbb` hex string. */
export function hslToHex(color: HslColor): string {
	const [r, g, b] = hslToRgb(color);
	return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b
		.toString(16)
		.padStart(2, '0')}`;
}

/** Formats an HSL color with opacity as `rgba(r, g, b, alpha)`. */
export function hslToRgba(color: HslColor, alpha: number): string {
	const [r, g, b] = hslToRgb(color);
	return `rgba(${r}, ${g}, ${b}, ${clamp(alpha, 0, 1)})`;
}

/** Formats an HSL color as an `"r, g, b"` CSS triplet for rgba composition. */
export function hslToRgbTriplet(color: HslColor): string {
	const [r, g, b] = hslToRgb(color);
	return `${r}, ${g}, ${b}`;
}

// ============================================================================
// Base Color Foundations (Single Source of Truth)
// ============================================================================

interface SemanticBasePalette {
	readonly brand: HslColor;
	readonly present: HslColor;
	readonly absent: HslColor;
	readonly od: HslColor;
	readonly info: HslColor;
	readonly forecast: HslColor;
}

interface LightBasePalette extends SemanticBasePalette {
	readonly canvas: HslColor;
	readonly paper: HslColor;
	readonly neutral: HslColor;
}

interface DarkPaletteSpec {
	readonly id: DarkPaletteId;
	readonly label: string;
	readonly description: string;
	/** Primary neutral/tinted surface base — edit this one color to shift the whole palette. */
	readonly neutral: HslColor;
	readonly previewColor: string;
	readonly canvasOffset?: number;
	readonly themeColorOffset?: number;
	readonly cardOffset: number;
	readonly emptyCellOffset?: number;
	readonly surfaceStep: number;
	readonly borderScale: number;
	readonly elevatedLift?: number;
	readonly warmLift?: number;
	readonly stripeLift?: number;
	readonly inkHueOffset?: number;
	readonly inkL: {
		readonly primary: number;
		readonly strong: number;
		readonly body: number;
		readonly hover: number;
		readonly secondary: number;
		readonly muted: number;
		readonly subtle: number;
		readonly faint: number;
		readonly placeholder: number;
	};
	readonly softBorderAlpha: number;
	readonly splitBorderAlpha?: number;
	readonly focusHaloAlpha: number;
	readonly backdropOffset: number;
	readonly backdropAlpha: number;
	readonly haloAlpha?: number;
	readonly fingerBorderL: number;
	readonly fingerShadowAlpha: number;
	readonly rippleAlpha?: number;
	/** Shifts dark semantic fill/soft/subtle lightness for pure black OLED backgrounds. */
	readonly semanticFillOffset: number;
}

/** Base colors for Light Mode — adjust any entry to update every derived shade. */
export const LIGHT_BASE_PALETTE: LightBasePalette = {
	canvas: hsl(240, 33.3, 98.8), // #fbfbfd
	paper: hsl(40, 54.5, 95.7), // #faf6ee warm paper cells/hovers
	neutral: hsl(215, 27.9, 16.9), // #1f2937 ink, borders & cool gray scale
	brand: hsl(142.4, 70.2, 48.6), // #25d366
	present: hsl(141.7, 76.6, 73.1), // #86efac
	absent: hsl(352.6, 95.7, 81.8), // #fda4af
	od: hsl(50.4, 97.8, 63.5), // #fde047
	info: hsl(211.7, 96.4, 78.4), // #93c5fd
	forecast: hsl(252.5, 94.7, 85.1) // #c4b5fd
};

/** Shared dark-mode semantic bases across Midnight, Graphite, and Obsidian. */
export const DARK_SEMANTIC_BASES: SemanticBasePalette = {
	brand: hsl(150.2, 70.9, 39),
	present: hsl(153, 37, 26.9),
	absent: hsl(344.5, 36.2, 31.4),
	od: hsl(44.8, 55, 25.3),
	info: hsl(212.5, 45.6, 31),
	forecast: hsl(252.9, 31.5, 34.9)
};

const MIDNIGHT_NEUTRAL = hsl(225, 24, 9.8); // #13161f
const GRAPHITE_NEUTRAL = hsl(0, 0, 8.6); // #161616 card (#151515 canvas)
const OBSIDIAN_NEUTRAL = hsl(0, 0, 0); // #000000 OLED

/** Dark palette definitions — changing a palette's `neutral` base shifts the entire theme. */
export const DARK_PALETTE_SPECS: Record<DarkPaletteId, DarkPaletteSpec> = {
	midnight: {
		id: 'midnight',
		label: 'Midnight',
		description: 'Deep navy slate',
		neutral: MIDNIGHT_NEUTRAL,
		previewColor: hslToHex(adjustHsl(MIDNIGHT_NEUTRAL, { dh: -8, ds: 14, l: 45 })),
		cardOffset: 3.9,
		surfaceStep: 1.0,
		borderScale: 1.0,
		inkHueOffset: -9,
		inkL: {
			primary: 94.9,
			strong: 91.4,
			body: 87.8,
			hover: 98,
			secondary: 83.9,
			muted: 67.5,
			subtle: 59,
			faint: 50,
			placeholder: 56.3
		},
		softBorderAlpha: 0.35,
		focusHaloAlpha: 0.32,
		backdropOffset: -5.5,
		backdropAlpha: 0.72,
		fingerBorderL: 16.9,
		fingerShadowAlpha: 0.18,
		semanticFillOffset: 0
	},
	graphite: {
		id: 'graphite',
		label: 'Graphite',
		description: 'Neutral charcoal gray',
		neutral: GRAPHITE_NEUTRAL,
		previewColor: hslToHex(adjustHsl(GRAPHITE_NEUTRAL, { l: 32.2 })),
		canvasOffset: -0.4,
		themeColorOffset: -3.5,
		cardOffset: 0,
		emptyCellOffset: -1.1,
		surfaceStep: 0.85,
		borderScale: 0.82,
		inkL: {
			primary: 94.9,
			strong: 89.8,
			body: 83.1,
			hover: 98,
			secondary: 80,
			muted: 63.9,
			subtle: 54.1,
			faint: 43.1,
			placeholder: 47.8
		},
		softBorderAlpha: 0.3,
		focusHaloAlpha: 0.32,
		backdropOffset: -8.6,
		backdropAlpha: 0.75,
		fingerBorderL: 9,
		fingerShadowAlpha: 0.28,
		semanticFillOffset: 0
	},
	obsidian: {
		id: 'obsidian',
		label: 'Obsidian',
		description: 'Pitch black OLED',
		neutral: OBSIDIAN_NEUTRAL,
		previewColor: hslToHex(OBSIDIAN_NEUTRAL),
		cardOffset: 0,
		elevatedLift: 2.5,
		warmLift: 0,
		stripeLift: 0,
		surfaceStep: 1.05,
		borderScale: 0.98,
		inkL: {
			primary: 96.1,
			strong: 89.8,
			body: 83.1,
			hover: 100,
			secondary: 80,
			muted: 62,
			subtle: 50.2,
			faint: 40,
			placeholder: 45.1
		},
		softBorderAlpha: 0.28,
		splitBorderAlpha: 0.85,
		focusHaloAlpha: 0.3,
		backdropOffset: 0,
		backdropAlpha: 0.84,
		haloAlpha: 0.9,
		fingerBorderL: 9,
		fingerShadowAlpha: 0.35,
		rippleAlpha: 0.3,
		semanticFillOffset: -5.5
	}
};

// ============================================================================
// Theme Derivation Builders
// ============================================================================

/** Builds the complete Light Mode theme from `LIGHT_BASE_PALETTE`. */
export function buildLightTheme(b: LightBasePalette): ThemeDefinition {
	const white = adjustHsl(b.neutral, { s: 0, l: 100 });
	const warmMuted = b.paper;
	const warmRaised = adjustHsl(b.paper, { dh: 2.9, s: 100, l: 98.6 });
	const warmHeader = adjustHsl(b.paper, { dh: 1.1, ms: 0.81, dl: -4.1 });

	const coolSubtle = adjustHsl(b.neutral, { dh: 10, ms: 0.8, l: 96.5 });
	const coolSubtleHover = adjustHsl(b.neutral, { dh: 5, ms: 0.51, l: 95.9 });
	const coolTrack = adjustHsl(b.neutral, { dh: 5, ms: 0.47, l: 91 });
	const coolBorder = adjustHsl(b.neutral, { dh: 1, ms: 0.44, l: 83.9 });

	const inkDark = adjustHsl(b.neutral, { dh: 5.9, ms: 1.41, l: 11 });
	const inkBase = b.neutral;
	const inkSecondary = adjustHsl(b.neutral, { dh: 1.9, ms: 0.68, l: 26.7 });
	const inkMuted = adjustHsl(b.neutral, { ms: 0.49, l: 34.1 });
	const inkSubtle = adjustHsl(b.neutral, { dh: 5, ms: 0.32, l: 46.1 });
	const inkFaint = adjustHsl(b.neutral, { dh: 2.9, ms: 0.38, l: 64.9 });

	const presentHover = adjustHsl(b.present, { ds: -7.4, dl: -15.1 });
	const absentSubtle = adjustHsl(b.absent, { dh: 3.1, ds: 4.3, l: 97.3 });
	const absentSoft = adjustHsl(b.absent, { dh: 3, ds: 4.3, l: 94.7 });
	const absentText = adjustHsl(b.absent, { dh: -7.3, ds: -13, l: 40.8 });
	const absentThreshold = adjustHsl(b.absent, { dh: 7.4, ds: -11.5, l: 60.2 });
	const odHover = adjustHsl(b.od, { dh: -2.5, ds: -2, dl: -10.4 });
	const odSoft = adjustHsl(b.od, { dh: -2.4, dl: 25.3 });
	const odSubtle = adjustHsl(b.od, { dh: 4.1, ds: -6.1, dl: 31.8 });
	const odHighlight = adjustHsl(b.od, { dh: 2.4, l: 76.9 });
	const forecastAccent = adjustHsl(b.forecast, { dh: 9.6, ds: -11.4, l: 57.8 });

	return {
		canvas: {
			bg: hslToHex(b.canvas),
			themeColor: hslToHex(b.canvas)
		},
		surface: {
			primary: hslToHex(white),
			primaryHover: hslToHex(warmMuted),
			card: hslToHex(white),
			cardSm: hslToHex(white),
			raised: hslToHex(warmRaised),
			muted: hslToHex(warmMuted),
			mutedHover: hslToHex(warmMuted),
			emptyCell: hslToHex(warmMuted),
			subtle: hslToHex(coolSubtle),
			subtleHover: hslToHex(coolSubtleHover),
			track: hslToHex(coolTrack),
			trackHover: hslToHex(coolBorder),
			warmHeader: hslToHex(warmHeader),
			divider: hslToHex(inkBase),
			cancelledStripeA: hslToHex(coolSubtleHover),
			cancelledStripeB: hslToHex(coolTrack),
			backdrop: hslToRgba(inkDark, 0.45),
			backdropRgb: hslToRgbTriplet(inkDark),
			backdropAlpha: 0.45,
			switchThumb: hslToHex(white)
		},
		ink: {
			primary: hslToHex(inkDark),
			strong: hslToHex(inkBase),
			body: hslToHex(inkBase),
			hover: hslToHex(inkDark),
			secondary: hslToHex(inkSecondary),
			muted: hslToHex(inkMuted),
			subtle: hslToHex(inkSubtle),
			faint: hslToHex(inkFaint),
			placeholder: hslToHex(inkFaint),
			ring: hslToHex(inkDark)
		},
		border: {
			strong: hslToHex(inkBase),
			card: hslToHex(inkBase),
			button: hslToHex(inkBase),
			hover: hslToHex(inkBase),
			subtle: hslToHex(coolBorder),
			soft: hslToRgba(inkBase, 0.4),
			split: hslToRgba(inkBase, 0.65),
			focusHalo: hslToRgba(inkBase, 0.2),
			shadow: hslToHex(inkBase)
		},
		brand: {
			primary: hslToHex(b.brand)
		},
		present: {
			fill: hslToHex(b.present),
			hover: hslToHex(presentHover),
			soft: hslToHex(adjustHsl(b.present, { ds: 7.6, l: 92.5 })),
			subtle: hslToHex(adjustHsl(b.present, { dh: 10.1, ds: 4.4, l: 95.9 })),
			border: hslToHex(adjustHsl(b.present, { dh: 21.2, ds: 16.9, l: 24.3 })),
			ink: hslToHex(adjustHsl(b.present, { dh: 24, ds: 14.7, l: 9 })),
			strong: hslToHex(adjustHsl(b.present, { dh: 21.4, ds: 11.5, l: 19.8 })),
			text: hslToHex(adjustHsl(b.present, { dh: 21.2, ds: 16.9, l: 24.3 })),
			accent: hslToHex(adjustHsl(b.present, { dh: 19.7, ds: 16.9, l: 30.4 }))
		},
		absent: {
			fill: hslToHex(b.absent),
			hover: hslToHex(adjustHsl(b.absent, { dh: -1.3, ds: -1.2, dl: -10.4 })),
			soft: hslToHex(absentSoft),
			softHover: hslToHex(adjustHsl(b.absent, { l: 90 })),
			subtle: hslToHex(absentSubtle),
			subtleHover: hslToHex(absentSubtle),
			subtleStrongHover: hslToHex(absentSoft),
			border: hslToHex(absentText),
			borderSoft: hslToHex(b.absent),
			ink: hslToHex(adjustHsl(b.absent, { dh: -9.5, ds: -8, l: 15.9 })),
			strong: hslToHex(adjustHsl(b.absent, { dh: -9.2, ds: -16, l: 34.7 })),
			text: hslToHex(absentText),
			focusHalo: hslToRgba(adjustHsl(b.absent, { dh: -2.9, ds: -6.5, l: 60.2 }), 0.2),
			svgFill: hslToHex(adjustHsl(b.absent, { dh: -5.8, ds: -18.5, l: 49.8 }))
		},
		od: {
			fill: hslToHex(b.od),
			hover: hslToHex(odHover),
			soft: hslToHex(odSoft),
			subtle: hslToHex(odSubtle),
			subtleHover: hslToHex(odSubtle),
			highlight: hslToHex(odHighlight),
			warningBg: hslToHex(adjustHsl(b.od, { dh: -2.4, ds: 2.2, l: 96.1 })),
			warningBorder: hslToHex(adjustHsl(b.od, { dh: -27.7, ds: -15.3, l: 31.4 })),
			warningChip: hslToHex(odSoft),
			ink: hslToHex(adjustHsl(b.od, { dh: -29.5, ds: -6.1, l: 14.1 })),
			strong: hslToHex(adjustHsl(b.od, { dh: -28.7, ds: -20, l: 26.5 })),
			text: hslToHex(adjustHsl(b.od, { dh: -24.4, ds: -7.3, l: 37.1 }))
		},
		info: {
			fill: hslToHex(b.info),
			hover: hslToHex(adjustHsl(b.info, { dh: 1.6, l: 87.3 })),
			highlight: hslToHex(adjustHsl(b.info, { dh: 2.6, ds: -1.8, l: 92.7 })),
			subtle: hslToHex(adjustHsl(b.info, { dh: 2.1, ds: 3.6, l: 96.9 })),
			ink: hslToHex(adjustHsl(b.info, { dh: 14.5, ds: -39.4, l: 21 })),
			text: hslToHex(adjustHsl(b.info, { dh: 12.6, ds: -20.1, l: 48 }))
		},
		forecast: {
			fill: hslToHex(b.forecast),
			hover: hslToHex(adjustHsl(b.forecast, { dh: 2.6, ds: -3, dl: -8.8 })),
			soft: hslToHex(adjustHsl(b.forecast, { dh: -1.1, ds: -3.4, l: 95.5 })),
			subtle: hslToHex(adjustHsl(b.forecast, { dh: -2.5, ds: 5.3, l: 97.6 })),
			border: hslToHex(b.forecast),
			ink: hslToHex(adjustHsl(b.forecast, { dh: 8.7, ds: -22.1, l: 22.9 })),
			text: hslToHex(adjustHsl(b.forecast, { dh: 10.9, ds: -24.7, l: 50.4 })),
			accent: hslToHex(forecastAccent)
		},
		neutralChrome: {
			btnBg: hslToHex(b.od),
			btnHover: hslToHex(odHover),
			btnBorder: hslToHex(inkBase),
			btnInk: hslToHex(inkDark),
			weekendBg: hslToHex(odSoft),
			notesDeleteInk: hslToHex(absentText),
			notesDeleteHoverInk: hslToHex(absentText),
			notesDeleteHoverBg: hslToHex(absentSubtle)
		},
		loadingBar: {
			track: hslToRgba(b.present, 0.25),
			bar: hslToHex(presentHover),
			glow: hslToRgba(presentHover, 0.35)
		},
		charts: {
			grid: hslToHex(coolTrack),
			actualLine: hslToHex(inkBase),
			forecastLine: hslToHex(forecastAccent),
			thresholdLine: hslToHex(absentThreshold),
			thresholdTick: hslToRgba(inkDark, 0.7),
			lockedArcStroke: hslToHex(inkBase),
			pointStroke: hslToHex(inkBase),
			pointAttended: hslToHex(adjustHsl(b.present, { ds: -6, l: 45.3 })),
			pointAbsent: hslToHex(absentThreshold),
			pointOd: hslToHex(adjustHsl(b.od, { dh: -5, ds: -4.4, l: 47.5 })),
			pointForecast: hslToHex(adjustHsl(b.forecast, { dh: 5.8, ds: -5.2, l: 66.3 })),
			pointFallback: hslToHex(inkSubtle)
		},
		emptyIllustration: {
			backSheetFill: hslToHex(warmHeader),
			binderFill: hslToHex(warmMuted),
			slotFill: hslToHex(adjustHsl(b.neutral, { dh: -5, ms: 1.43, l: 98 })),
			slotStroke: hslToHex(coolBorder)
		},
		updatePrompt: {
			skyBg: hslToHex(adjustHsl(b.present, { dh: 10.1, ds: 4.4, l: 95.9 })),
			rocketTip: hslToHex(b.absent),
			rocketFin: hslToHex(b.present)
		},
		guide: {
			spotlightMask: hslToRgba(adjustHsl(inkDark, { dh: 1.3, ms: 1.2 }), 0.56),
			spotlightBorder: hslToHex(b.od),
			spotlightHalo: hslToRgba(inkBase, 0.8),
			fingerBorder: hslToHex(inkBase),
			fingerBg: hslToRgba(odHighlight, 0.92),
			fingerShadow: 'rgba(0, 0, 0, 0.18)',
			rippleBg: hslToRgba(b.od, 0.6)
		}
	};
}

/**
 * Builds any dark palette from one neutral/slate `DarkPaletteSpec` and the
 * shared `SemanticBasePalette`. All chromaticity on surfaces/borders/inks scales
 * proportionally via `ms` so neutral palettes (`s = 0`) stay strictly gray.
 */
export function buildDarkTheme(
	spec: DarkPaletteSpec,
	semantics: SemanticBasePalette = DARK_SEMANTIC_BASES,
	guideFingerYellow: HslColor = adjustHsl(LIGHT_BASE_PALETTE.od, { dh: 2.4, l: 76.9 })
): ThemeDefinition {
	const base = spec.neutral;
	const card = adjustHsl(base, { dl: spec.cardOffset });
	const surface = (delta: number, satScale = 1, lift = spec.elevatedLift ?? 0): HslColor =>
		adjustHsl(card, { ms: satScale, dl: delta * spec.surfaceStep + lift });

	const canvasBg = adjustHsl(base, { dl: spec.canvasOffset ?? 0 });
	const themeColor = adjustHsl(base, { dl: spec.themeColorOffset ?? 0 });
	const backdropColor = adjustHsl(base, {
		ms: 1.5,
		l: Math.max(0, base.l + spec.backdropOffset)
	});

	const primary = surface(3.5);
	const primaryHover = surface(7.7);
	const cardSm = surface(2.6);
	const raised = surface(1.4);
	const muted = surface(4.9);
	const mutedHover = surface(8.8);
	const subtle = surface(6.5);
	const subtleHover = surface(9.0);
	const track = surface(11.2);
	const trackHover = surface(17.3);
	const warmHeader = surface(8.0, 1, spec.warmLift ?? spec.elevatedLift ?? 0);
	const divider = surface(14.5);
	const cancelledStripeA = surface(3.5, 0.9, spec.stripeLift ?? spec.elevatedLift ?? 0);
	const cancelledStripeB = surface(9.5, 0.9, spec.stripeLift ?? 0);
	const emptyCell = adjustHsl(card, { dl: spec.emptyCellOffset ?? 0 });

	const border = (delta: number, satScale = 0.83): HslColor =>
		adjustHsl(card, { ms: satScale, dl: delta * spec.borderScale });

	const inkHue = base.h + (spec.inkHueOffset ?? 0);
	const ink = (lightness: number, satScale = 1.2): HslColor =>
		hsl(inkHue, base.s * satScale, lightness);

	const inkPrimary = ink(spec.inkL.primary, 1.6);
	const inkStrong = ink(spec.inkL.strong, 1.32);
	const inkBody = ink(spec.inkL.body, 1.2);
	const inkHover = ink(spec.inkL.hover, 1.66);
	const inkSecondary = ink(spec.inkL.secondary, 1.12);
	const inkMuted = ink(spec.inkL.muted, 0.85);
	const inkSubtle = ink(spec.inkL.subtle, 0.74);
	const inkFaint = ink(spec.inkL.faint, 0.64);
	const inkPlaceholder = ink(spec.inkL.placeholder, 0.73);
	const inkSoftAlpha = ink(64.5, 0.84);

	const btnBg = surface(12.5, 1, 0);
	const btnHover = surface(17.5, 1, 0);
	const btnBorder = border(28.5, 0.82);
	const weekendBg = warmHeader;
	const spotlightColor = ink(83.5, 1.12);
	const haloColor = backdropColor.l === 0 ? backdropColor : adjustHsl(backdropColor, { l: 7.1 });

	// Dark semantic derivations from shared `SemanticBasePalette`
	const fillShift = spec.semanticFillOffset;
	const presentFill = adjustHsl(semantics.present, { dl: fillShift });
	const presentText = adjustHsl(semantics.present, { dh: 3, ds: 34, l: 66.9 });

	const absentFill = adjustHsl(semantics.absent, { dl: fillShift });
	const absentText = adjustHsl(semantics.absent, { dh: 8, ds: 59, l: 81.8 });

	const odFill = adjustHsl(semantics.od, { dl: fillShift * 0.7 });
	const odSoft = adjustHsl(semantics.od, { dl: -8.6 + fillShift * 0.8, ds: -14 });

	const infoFill = adjustHsl(semantics.info, { dl: fillShift });
	const infoText = adjustHsl(semantics.info, { dh: -1, ds: 51, l: 78.4 });

	const forecastFill = adjustHsl(semantics.forecast, { dl: fillShift });
	const forecastText = adjustHsl(semantics.forecast, { ds: 63, l: 85.1 });

	return {
		canvas: {
			bg: hslToHex(canvasBg),
			themeColor: hslToHex(themeColor)
		},
		surface: {
			primary: hslToHex(primary),
			primaryHover: hslToHex(primaryHover),
			card: hslToHex(card),
			cardSm: hslToHex(cardSm),
			raised: hslToHex(raised),
			muted: hslToHex(muted),
			mutedHover: hslToHex(mutedHover),
			emptyCell: hslToHex(emptyCell),
			subtle: hslToHex(subtle),
			subtleHover: hslToHex(subtleHover),
			track: hslToHex(track),
			trackHover: hslToHex(trackHover),
			warmHeader: hslToHex(warmHeader),
			divider: hslToHex(divider),
			cancelledStripeA: hslToHex(cancelledStripeA),
			cancelledStripeB: hslToHex(cancelledStripeB),
			backdrop: hslToRgba(backdropColor, spec.backdropAlpha),
			backdropRgb: hslToRgbTriplet(backdropColor),
			backdropAlpha: spec.backdropAlpha,
			switchThumb: hslToHex(ink(96.1, 1.66))
		},
		ink: {
			primary: hslToHex(inkPrimary),
			strong: hslToHex(inkStrong),
			body: hslToHex(inkBody),
			hover: hslToHex(inkHover),
			secondary: hslToHex(inkSecondary),
			muted: hslToHex(inkMuted),
			subtle: hslToHex(inkSubtle),
			faint: hslToHex(inkFaint),
			placeholder: hslToHex(inkPlaceholder),
			ring: hslToHex(inkBody)
		},
		border: {
			strong: hslToHex(border(21.0)),
			card: hslToHex(border(19.5)),
			button: hslToHex(border(22.5)),
			hover: hslToHex(border(35.0, 0.8)),
			subtle: hslToHex(border(13.0, 0.9)),
			soft: hslToRgba(inkSoftAlpha, spec.softBorderAlpha),
			split: hslToRgba(haloColor, spec.splitBorderAlpha ?? 0.75),
			focusHalo: hslToRgba(inkSoftAlpha, spec.focusHaloAlpha),
			shadow: hslToHex(border(22.0))
		},
		brand: {
			primary: hslToHex(semantics.brand)
		},
		present: {
			fill: hslToHex(presentFill),
			hover: hslToHex(adjustHsl(presentFill, { dl: 6 })),
			soft: hslToHex(adjustHsl(presentFill, { ds: -2, dl: -6.3 })),
			subtle: hslToHex(adjustHsl(presentFill, { dh: 3, ds: -5, dl: -9.8 })),
			border: hslToHex(adjustHsl(presentFill, { dl: 7 })),
			ink: hslToHex(adjustHsl(semantics.present, { dh: -12, ds: 47, l: 92.5 })),
			strong: hslToHex(adjustHsl(semantics.present, { ds: 39, l: 80.4 })),
			text: hslToHex(presentText),
			accent: hslToHex(presentText)
		},
		absent: {
			fill: hslToHex(absentFill),
			hover: hslToHex(adjustHsl(absentFill, { dl: 6 })),
			soft: hslToHex(adjustHsl(absentFill, { dh: -5, ds: -6, dl: -12.8 })),
			softHover: hslToHex(adjustHsl(absentFill, { dh: -3, ds: -3, dl: -6.7 })),
			subtle: hslToHex(adjustHsl(absentFill, { dh: -5, ds: -6, dl: -15.6 })),
			subtleHover: hslToHex(adjustHsl(absentFill, { dh: -5, ds: -6, dl: -12.2 })),
			subtleStrongHover: hslToHex(adjustHsl(absentFill, { dh: -5, ds: -4, dl: -8.3 })),
			border: hslToHex(adjustHsl(absentFill, { dh: 1, ds: -1, dl: 14.5 })),
			borderSoft: hslToHex(adjustHsl(absentFill, { dh: 1, ds: -1, dl: 4.5 })),
			ink: hslToHex(adjustHsl(semantics.absent, { dh: 11, ds: 64, l: 94.7 })),
			strong: hslToHex(adjustHsl(semantics.absent, { dh: 8, ds: 60, l: 90 })),
			text: hslToHex(absentText),
			focusHalo: hslToRgba(absentText, fillShift < 0 ? 0.28 : 0.3),
			svgFill: hslToHex(absentText)
		},
		od: {
			fill: hslToHex(odFill),
			hover: hslToHex(adjustHsl(odFill, { dl: 5.3 })),
			soft: hslToHex(odSoft),
			subtle: hslToHex(muted),
			subtleHover: hslToHex(mutedHover),
			highlight: hslToHex(track),
			warningBg: hslToHex(adjustHsl(odSoft, { dh: -4, ds: -6, dl: -2.8 })),
			warningBorder: hslToHex(adjustHsl(odFill, { dh: -2.5, ds: -2, dl: 10 })),
			warningChip: hslToHex(adjustHsl(odSoft, { dh: -5, ds: -2, dl: 2.5 })),
			ink: hslToHex(adjustHsl(semantics.od, { dh: 3, ds: 41.5, l: 88.8 })),
			strong: hslToHex(adjustHsl(semantics.od, { dh: 3, ds: 41.5, l: 76.7 })),
			text: hslToHex(adjustHsl(semantics.od, { dh: 1, ds: 41.5, l: 64.5 }))
		},
		info: {
			fill: hslToHex(infoFill),
			hover: hslToHex(adjustHsl(infoFill, fillShift < 0 ? { dl: 5.1 } : { ds: -3, dl: -1 })),
			highlight: hslToHex(adjustHsl(infoFill, { dh: 1, ds: -3, dl: -8 })),
			subtle: hslToHex(adjustHsl(infoFill, { dh: 2, ds: -7, dl: -12.5 })),
			ink: hslToHex(adjustHsl(semantics.info, { dh: 2, ds: 49, l: 92.7 })),
			text: hslToHex(infoText)
		},
		forecast: {
			fill: hslToHex(forecastFill),
			hover: hslToHex(adjustHsl(forecastFill, { ds: -1, dl: 8 })),
			soft: hslToHex(adjustHsl(forecastFill, { ds: 1, dl: -12.2 })),
			subtle: hslToHex(adjustHsl(forecastFill, { ds: -1, dl: -17.7 })),
			border: hslToHex(adjustHsl(forecastFill, { dh: 1.5, ds: -2, dl: 9.5 })),
			ink: hslToHex(adjustHsl(semantics.forecast, { dh: -1.5, ds: 60, l: 95.5 })),
			text: hslToHex(forecastText),
			accent: hslToHex(forecastText)
		},
		neutralChrome: {
			btnBg: hslToHex(btnBg),
			btnHover: hslToHex(btnHover),
			btnBorder: hslToHex(btnBorder),
			btnInk: hslToHex(ink(98, 1.66)),
			weekendBg: hslToHex(weekendBg),
			notesDeleteInk: hslToHex(inkMuted),
			notesDeleteHoverInk: hslToHex(inkHover),
			notesDeleteHoverBg: hslToHex(subtleHover)
		},
		loadingBar: {
			track: hslToRgba(presentFill, 0.35),
			bar: hslToHex(presentText),
			glow: hslToRgba(presentText, fillShift < 0 ? 0.28 : 0.3)
		},
		charts: {
			grid: hslToHex(surface(11.5)),
			actualLine: hslToHex(inkStrong),
			forecastLine: hslToHex(forecastText),
			thresholdLine: hslToHex(adjustHsl(semantics.absent, { dh: 7, ds: 58, l: 71.4 })),
			thresholdTick: hslToRgba(ink(96.1, 1.66), 0.85),
			lockedArcStroke: hslToHex(hsl(0, 0, 100)),
			pointStroke: hslToHex(card),
			pointAttended: hslToHex(presentText),
			pointAbsent: hslToHex(absentText),
			pointOd: hslToHex(adjustHsl(semantics.od, { dh: 5.6, ds: 42.8, l: 63.5 })),
			pointForecast: hslToHex(forecastText),
			pointFallback: hslToHex(inkMuted)
		},
		emptyIllustration: {
			backSheetFill: hslToHex(card),
			binderFill: hslToHex(track),
			slotFill: hslToHex(subtle),
			slotStroke: hslToHex(border(19.5))
		},
		updatePrompt: {
			skyBg: '#1d3128',
			rocketTip: '#6b2737',
			rocketFin: '#294311'
		},
		guide: {
			spotlightMask: hslToRgba(backdropColor, spec.backdropAlpha),
			spotlightBorder: hslToHex(spotlightColor),
			spotlightHalo: hslToRgba(haloColor, spec.haloAlpha ?? 0.85),
			fingerBorder: hslToHex(
				adjustHsl(base, { h: inkHue - 1, ms: 1.15, l: spec.fingerBorderL })
			),
			fingerBg: hslToRgba(guideFingerYellow, 0.92),
			fingerShadow: `rgba(0, 0, 0, ${spec.fingerShadowAlpha})`,
			rippleBg: hslToRgba(spotlightColor, spec.rippleAlpha ?? 0.35)
		}
	};
}

// ============================================================================
// Resolved Themes & Palettes
// ============================================================================

export const LIGHT_THEME: ThemeDefinition = buildLightTheme(LIGHT_BASE_PALETTE);
export const DARK_THEME_BLUE: ThemeDefinition = buildDarkTheme(DARK_PALETTE_SPECS.midnight);
export const DARK_THEME: ThemeDefinition = buildDarkTheme(DARK_PALETTE_SPECS.graphite);
export const DARK_THEME_OLED: ThemeDefinition = buildDarkTheme(DARK_PALETTE_SPECS.obsidian);

export interface DarkPaletteOption {
	id: DarkPaletteId;
	label: string;
	description: string;
	previewColor: string;
	theme: ThemeDefinition;
}

export const DARK_PALETTE_OPTIONS: readonly DarkPaletteOption[] = [
	{
		id: DARK_PALETTE_SPECS.midnight.id,
		label: DARK_PALETTE_SPECS.midnight.label,
		description: DARK_PALETTE_SPECS.midnight.description,
		previewColor: DARK_PALETTE_SPECS.midnight.previewColor,
		theme: DARK_THEME_BLUE
	},
	{
		id: DARK_PALETTE_SPECS.graphite.id,
		label: DARK_PALETTE_SPECS.graphite.label,
		description: DARK_PALETTE_SPECS.graphite.description,
		previewColor: DARK_PALETTE_SPECS.graphite.previewColor,
		theme: DARK_THEME
	},
	{
		id: DARK_PALETTE_SPECS.obsidian.id,
		label: DARK_PALETTE_SPECS.obsidian.label,
		description: DARK_PALETTE_SPECS.obsidian.description,
		previewColor: DARK_PALETTE_SPECS.obsidian.previewColor,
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

function createCourseSwatch(
	name: string,
	persistedHex: string,
	darkAdjust: HslAdjustment = {}
): CourseSwatch {
	const base = hexToHsl(persistedHex);
	return {
		name,
		hex: persistedHex,
		darkHex: hslToHex(adjustHsl(base, { ms: 0.45, ml: 0.54, ...darkAdjust })).toUpperCase(),
		softBg: hslToHex(adjustHsl(base, { l: 96.2 })).toUpperCase()
	};
}

export const PASTEL_SWATCHES: readonly CourseSwatch[] = [
	createCourseSwatch('Mint Paper', '#86EFAC', { dh: 7, l: 35.9 }),
	createCourseSwatch('Sky Ink', '#93C5FD', { dh: -2, l: 43.1 }),
	createCourseSwatch('Butter Cream', '#FDE047', { dh: -5, ms: 0.54, l: 38 }),
	createCourseSwatch('Peach Coral', '#FDA4AF', { dh: -4, ms: 0.36, l: 45.5 }),
	createCourseSwatch('Lavender Mist', '#C4B5FD', { dh: 2, ms: 0.29, l: 48.6 }),
	createCourseSwatch('Apricot Sun', '#FDBA74', { dh: -1, ms: 0.49, l: 40.6 }),
	createCourseSwatch('Aqua Teal', '#5EEAD4', { ms: 0.54, l: 34.1 }),
	createCourseSwatch('Blush Rose', '#F9A8D4', { dh: -2, ms: 0.36, l: 44.1 })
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

	// App update prompt illustration
	['--t-update-sky-bg', (t) => t.updatePrompt.skyBg],
	['--t-update-rocket-tip', (t) => t.updatePrompt.rocketTip],
	['--t-update-rocket-fin', (t) => t.updatePrompt.rocketFin],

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
