import { describe, expect, it } from 'vitest';
import {
	applyGuardedNumericInput,
	canTypeNumericKey,
	commitNumericDraft,
	handleGuardedNumericKeyDown,
	normalizeNumericDraft,
	stepNumericValue,
	stripLeadingWhitespace,
	type NumericGuardOptions
} from './inputGuards';

const FORECAST_OPTS: NumericGuardOptions = {
	min: 10,
	max: 500,
	allowDecimal: false
};

const THRESHOLD_OPTS: NumericGuardOptions = {
	min: 1,
	max: 100,
	allowDecimal: true,
	maxDecimals: 2,
	fallback: 75
};

describe('normalizeNumericDraft', () => {
	it('allows empty string and valid digits within forecast bounds', () => {
		expect(normalizeNumericDraft('', FORECAST_OPTS)).toBe('');
		expect(normalizeNumericDraft('5', FORECAST_OPTS)).toBe('5');
		expect(normalizeNumericDraft('50', FORECAST_OPTS)).toBe('50');
		expect(normalizeNumericDraft('500', FORECAST_OPTS)).toBe('500');
	});

	it('rejects negative signs, exponents, decimals, letters, and values over 500 in integer mode', () => {
		expect(normalizeNumericDraft('-5', FORECAST_OPTS)).toBeNull();
		expect(normalizeNumericDraft('+5', FORECAST_OPTS)).toBeNull();
		expect(normalizeNumericDraft('1e3', FORECAST_OPTS)).toBeNull();
		expect(normalizeNumericDraft('12.5', FORECAST_OPTS)).toBeNull();
		expect(normalizeNumericDraft('abc', FORECAST_OPTS)).toBeNull();
		expect(normalizeNumericDraft('501', FORECAST_OPTS)).toBeNull();
		expect(normalizeNumericDraft('9999', FORECAST_OPTS)).toBeNull();
		expect(normalizeNumericDraft('0', FORECAST_OPTS)).toBeNull();
	});

	it('allows zero when min is 0 and strips redundant leading zeros', () => {
		const zeroMin: NumericGuardOptions = { min: 0, max: 500, allowDecimal: false };
		expect(normalizeNumericDraft('0', zeroMin)).toBe('0');
		expect(normalizeNumericDraft('00', zeroMin)).toBe('0');
		expect(normalizeNumericDraft('05', zeroMin)).toBe('5');
	});

	it('enforces threshold decimal rules and 1..100 ceiling', () => {
		expect(normalizeNumericDraft('75', THRESHOLD_OPTS)).toBe('75');
		expect(normalizeNumericDraft('75.', THRESHOLD_OPTS)).toBe('75.');
		expect(normalizeNumericDraft('75.5', THRESHOLD_OPTS)).toBe('75.5');
		expect(normalizeNumericDraft('75.25', THRESHOLD_OPTS)).toBe('75.25');
		expect(normalizeNumericDraft('100', THRESHOLD_OPTS)).toBe('100');

		expect(normalizeNumericDraft('0', THRESHOLD_OPTS)).toBeNull();
		expect(normalizeNumericDraft('0.5', THRESHOLD_OPTS)).toBeNull();
		expect(normalizeNumericDraft('.5', THRESHOLD_OPTS)).toBeNull();
		expect(normalizeNumericDraft('75.255', THRESHOLD_OPTS)).toBeNull();
		expect(normalizeNumericDraft('100.', THRESHOLD_OPTS)).toBeNull();
		expect(normalizeNumericDraft('100.5', THRESHOLD_OPTS)).toBeNull();
		expect(normalizeNumericDraft('101', THRESHOLD_OPTS)).toBeNull();
		expect(normalizeNumericDraft('-75', THRESHOLD_OPTS)).toBeNull();
	});
});

describe('canTypeNumericKey', () => {
	function fakeInput(value: string, selectionStart: number, selectionEnd = selectionStart) {
		return { value, selectionStart, selectionEnd } as unknown as HTMLInputElement;
	}

	it('blocks invalid characters and numbers exceeding max while allowing replacement edits', () => {
		expect(canTypeNumericKey(fakeInput('50', 2), '0', FORECAST_OPTS)).toBe(true);
		expect(canTypeNumericKey(fakeInput('50', 2), '1', FORECAST_OPTS)).toBe(false);
		expect(canTypeNumericKey(fakeInput('10', 0), '-', FORECAST_OPTS)).toBe(false);
		expect(canTypeNumericKey(fakeInput('10', 2), 'e', FORECAST_OPTS)).toBe(false);
		expect(canTypeNumericKey(fakeInput('75', 0, 2), '8', THRESHOLD_OPTS)).toBe(true);
		expect(canTypeNumericKey(fakeInput('100', 3), '.', THRESHOLD_OPTS)).toBe(false);
		expect(canTypeNumericKey(fakeInput('10', 2), 'Backspace', FORECAST_OPTS)).toBe(true);
	});
});

describe('commitNumericDraft and stepNumericValue', () => {
	it('clamps empty or below-min drafts on commit', () => {
		expect(commitNumericDraft('', FORECAST_OPTS)).toBe(10);
		expect(commitNumericDraft('4', FORECAST_OPTS)).toBe(10);
		expect(commitNumericDraft('250', FORECAST_OPTS)).toBe(250);
		expect(commitNumericDraft('', THRESHOLD_OPTS)).toBe(75);
		expect(commitNumericDraft('75.', THRESHOLD_OPTS)).toBe(75);
		expect(commitNumericDraft('75.5', THRESHOLD_OPTS)).toBe(75.5);
	});

	it('steps within bounds', () => {
		expect(stepNumericValue('500', 1, FORECAST_OPTS)).toBe(500);
		expect(stepNumericValue('10', -1, FORECAST_OPTS)).toBe(10);
		expect(stepNumericValue('75', 0.5, THRESHOLD_OPTS)).toBe(75.5);
		expect(stepNumericValue('100', 0.5, THRESHOLD_OPTS)).toBe(100);
	});

	it('strips only leading whitespace on text values', () => {
		expect(stripLeadingWhitespace('   OS Lab')).toBe('OS Lab');
		expect(stripLeadingWhitespace('OS Lab ')).toBe('OS Lab ');
	});
});

describe('event helpers', () => {
	it('reverts invalid pasted or typed input and normalizes leading zeros', () => {
		const el = { value: '-42' } as unknown as HTMLInputElement;
		expect(applyGuardedNumericInput(el, '10', FORECAST_OPTS)).toBe('10');
		expect(el.value).toBe('10');

		el.value = '501';
		expect(applyGuardedNumericInput(el, '50', FORECAST_OPTS)).toBe('50');
		expect(el.value).toBe('50');

		el.value = '050';
		expect(applyGuardedNumericInput(el, '5', FORECAST_OPTS)).toBe('50');
		expect(el.value).toBe('50');
	});

	it('prevents invalid keys and steps on ArrowUp/ArrowDown', () => {
		let prevented = false;
		let stepped: number | null = null;
		const event = (key: string, value: string, extra: Partial<KeyboardEvent> = {}) => {
			prevented = false;
			return {
				key,
				ctrlKey: false,
				metaKey: false,
				altKey: false,
				...extra,
				currentTarget: {
					value,
					selectionStart: value.length,
					selectionEnd: value.length
				} as unknown as HTMLInputElement,
				preventDefault: () => {
					prevented = true;
				}
			} as unknown as KeyboardEvent & { currentTarget: HTMLInputElement };
		};

		handleGuardedNumericKeyDown(event('-', '10'), FORECAST_OPTS);
		expect(prevented).toBe(true);

		handleGuardedNumericKeyDown(event('v', '10', { ctrlKey: true }), FORECAST_OPTS);
		expect(prevented).toBe(false);

		handleGuardedNumericKeyDown(event('ArrowUp', '10'), FORECAST_OPTS, (next) => {
			stepped = next;
		});
		expect(prevented).toBe(true);
		expect(stepped).toBe(11);
	});
});
