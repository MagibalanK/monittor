import { describe, expect, it } from 'vitest';
import { COMPACT_NAV_MEDIA_QUERY, resolveVisibleMobileNavTab } from './layoutMode';

describe('layoutMode', () => {
	it('covers phones and portrait/landscape touch tablets', () => {
		expect(COMPACT_NAV_MEDIA_QUERY).toContain('max-width: 1024px');
		expect(COMPACT_NAV_MEDIA_QUERY).toContain('(pointer: coarse) and (max-width: 1366px)');
	});

	it('falls back from stats tab when active semester is not shared', () => {
		expect(resolveVisibleMobileNavTab('stats', true)).toBe('stats');
		expect(resolveVisibleMobileNavTab('stats', false)).toBe('home');
		expect(resolveVisibleMobileNavTab('home', false)).toBe('home');
		expect(resolveVisibleMobileNavTab('timetable', false)).toBe('timetable');
		expect(resolveVisibleMobileNavTab('settings', false)).toBe('settings');
		expect(resolveVisibleMobileNavTab('semesters', false)).toBe('semesters');
	});
});
