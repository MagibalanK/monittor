import { describe, expect, it } from 'vitest';
import {
	addDaysIso,
	formatDateDDMM,
	formatShortDate,
	getDayOfWeekFromIso,
	getWeekDays,
	getWeekStartMonday,
	isWeekendIso
} from './dates';

describe('date utilities', () => {
	it('finds Monday of any week accurately without timezone shift', () => {
		expect(getWeekStartMonday('2026-11-25')).toBe('2026-11-23'); // Wed -> Mon
		expect(getWeekStartMonday('2026-11-29')).toBe('2026-11-23'); // Sun -> Mon
		expect(getWeekStartMonday('2026-11-23')).toBe('2026-11-23'); // Mon -> Mon
	});

	it('maps ISO dates to day enums and weekend flags', () => {
		expect(getDayOfWeekFromIso('2026-11-23')).toBe('MON');
		expect(getDayOfWeekFromIso('2026-11-28')).toBe('SAT');
		expect(isWeekendIso('2026-11-28')).toBe(true);
		expect(isWeekendIso('2026-11-25')).toBe(false);
	});

	it('generates 7 ordered week days and adds days safely across month boundaries', () => {
		const week = getWeekDays('2026-11-30');
		expect(week).toHaveLength(7);
		expect(week[0]).toEqual({ day: 'MON', date: '2026-11-30' });
		expect(week[6]).toEqual({ day: 'SUN', date: '2026-12-06' });
		expect(addDaysIso('2026-11-30', 1)).toBe('2026-12-01');
	});

	it('formats DD-MM and DD-MM-YYYY deterministically in UTC', () => {
		expect(formatDateDDMM('2026-11-28')).toBe('28-11');
		expect(formatDateDDMM('2026-01-05')).toBe('05-01');
		expect(formatShortDate('2026-11-28')).toBe('28-11-2026');
	});
});
