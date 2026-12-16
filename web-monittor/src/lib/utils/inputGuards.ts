export interface NumericGuardOptions {
	min: number;
	max: number;
	allowDecimal?: boolean;
	maxDecimals?: number;
	fallback?: number;
}

export function roundToDecimals(value: number, maxDecimals: number): number {
	const factor = 10 ** maxDecimals;
	return Math.round(value * factor) / factor;
}

/**
 * Validates and normalizes an in-progress numeric input string.
 * Returns `null` when the string contains invalid characters, exceeds `max`,
 * exceeds `maxDecimals`, or starts with `0` when `min >= 1`.
 */
export function normalizeNumericDraft(raw: string, options: NumericGuardOptions): string | null {
	if (raw === '') return '';

	const allowDecimal = options.allowDecimal ?? false;
	const pattern = allowDecimal ? /^\d+(?:\.\d*)?$/ : /^\d+$/;
	if (!pattern.test(raw)) return null;

	const normalized = raw.replace(/^0+(?=\d)/, '');

	if (options.min >= 1 && normalized.startsWith('0')) {
		return null;
	}

	const dotIndex = normalized.indexOf('.');
	if (dotIndex !== -1) {
		if (!allowDecimal) return null;
		if (
			options.maxDecimals !== undefined &&
			normalized.length - dotIndex - 1 > options.maxDecimals
		) {
			return null;
		}
	}

	const numeric = Number(normalized);
	if (!Number.isFinite(numeric) || numeric > options.max) return null;
	if (dotIndex !== -1 && numeric >= options.max) return null;

	return normalized;
}

/**
 * Returns true if typing `key` into `el` would keep the draft valid under `options`.
 */
export function canTypeNumericKey(
	el: HTMLInputElement,
	key: string,
	options: NumericGuardOptions
): boolean {
	if (key.length !== 1) return true;
	const start = el.selectionStart ?? el.value.length;
	const end = el.selectionEnd ?? el.value.length;
	const candidate = el.value.slice(0, start) + key + el.value.slice(end);
	return normalizeNumericDraft(candidate, options) !== null;
}

/**
 * Commits a numeric draft on blur/submit, falling back when empty and clamping to `[min, max]`.
 */
export function commitNumericDraft(raw: string, options: NumericGuardOptions): number {
	const allowDecimal = options.allowDecimal ?? false;
	const maxDecimals = options.maxDecimals ?? 2;
	const rawFallback = options.fallback ?? options.min;

	const parsed = raw.trim() === '' ? rawFallback : Number(raw);
	const base = Number.isFinite(parsed) ? parsed : rawFallback;
	const clamped = Math.min(options.max, Math.max(options.min, base));
	return allowDecimal ? roundToDecimals(clamped, maxDecimals) : Math.round(clamped);
}

/**
 * Steps a draft numeric value by `delta` and clamps to `[min, max]`.
 */
export function stepNumericValue(
	currentText: string,
	delta: number,
	options: NumericGuardOptions
): number {
	const current = commitNumericDraft(currentText, options);
	return commitNumericDraft(String(current + delta), options);
}

/**
 * Strips leading whitespace while allowing spaces between words.
 */
export function stripLeadingWhitespace(value: string): string {
	return value.replace(/^\s+/, '');
}

/**
 * Prevents typing invalid keys into a numeric text input and supports ArrowUp/ArrowDown stepping.
 */
export function handleGuardedNumericKeyDown(
	event: KeyboardEvent & { currentTarget: HTMLInputElement },
	options: NumericGuardOptions,
	onStep?: (nextValue: number) => void,
	step = 1
): void {
	if (event.ctrlKey || event.metaKey || event.altKey) return;
	if (onStep && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
		event.preventDefault();
		const delta = event.key === 'ArrowUp' ? step : -step;
		onStep(stepNumericValue(event.currentTarget.value, delta, options));
		return;
	}
	if (!canTypeNumericKey(event.currentTarget, event.key, options)) {
		event.preventDefault();
	}
}

/**
 * Sanitizes a numeric input element on `input` (covering mobile keyboards & paste).
 * Reverts to `prevText` when the new value is invalid.
 */
export function applyGuardedNumericInput(
	el: HTMLInputElement,
	prevText: string,
	options: NumericGuardOptions
): string {
	const next = normalizeNumericDraft(el.value, options);
	if (next === null) {
		el.value = prevText;
		return prevText;
	}
	if (next !== el.value) {
		el.value = next;
	}
	return next;
}
