import { describe, expect, it } from 'vitest';
import {
	detectClientSurface,
	formatLocalDayIso,
	getManualInstallHint,
	parseClientSurfacePayload,
	shouldReportClientSurface,
	shouldShowDailyInstallReminder
} from './clientSurface';

describe('clientSurface helpers', () => {
	it('validates client surface payloads and normalizes installed for standalone', () => {
		expect(parseClientSurfacePayload({ surface: 'browser' })).toEqual({
			ok: true,
			payload: { surface: 'browser', installed: false }
		});
		expect(parseClientSurfacePayload({ surface: 'browser', installed: true })).toEqual({
			ok: true,
			payload: { surface: 'browser', installed: true }
		});
		expect(parseClientSurfacePayload({ surface: 'standalone', installed: false })).toEqual({
			ok: true,
			payload: { surface: 'standalone', installed: true }
		});
		expect(parseClientSurfacePayload({ surface: 'desktop' }).ok).toBe(false);
		expect(parseClientSurfacePayload({ surface: 'browser', installed: 'yes' }).ok).toBe(false);
		expect(parseClientSurfacePayload(null).ok).toBe(false);
	});

	it('detects standalone mode from matchMedia or iOS navigator.standalone', () => {
		expect(detectClientSurface(undefined)).toBe('browser');
		expect(
			detectClientSurface({
				matchMedia: (q) => ({ matches: q === '(display-mode: standalone)' }),
				navigator: {}
			})
		).toBe('standalone');
		expect(
			detectClientSurface({
				matchMedia: () => ({ matches: false }),
				navigator: { standalone: true }
			})
		).toBe('standalone');
		expect(
			detectClientSurface({
				matchMedia: () => ({ matches: false }),
				navigator: { standalone: false }
			})
		).toBe('browser');
	});

	it('throttles duplicate surface reports within the session interval', () => {
		const prev = { surface: 'browser' as const, installed: false, at: 1_000_000 };
		expect(shouldReportClientSurface(null, { surface: 'browser', installed: false }, 1_000_000)).toBe(true);
		expect(shouldReportClientSurface(prev, { surface: 'browser', installed: false }, 1_050_000)).toBe(false);
		expect(shouldReportClientSurface(prev, { surface: 'browser', installed: true }, 1_050_000)).toBe(true);
		expect(shouldReportClientSurface(prev, { surface: 'standalone', installed: true }, 1_050_000)).toBe(true);
		expect(
			shouldReportClientSurface(prev, { surface: 'browser', installed: false }, 1_000_000 + 30 * 60 * 1000)
		).toBe(true);
	});

	it('enforces once-per-day browser install reminder only when not standalone or installed', () => {
		const today = formatLocalDayIso(new Date(2026, 10, 29, 9, 30));
		expect(today).toBe('2026-11-29');

		expect(
			shouldShowDailyInstallReminder({
				surface: 'browser',
				installed: false,
				lastShownDay: null,
				todayDay: today
			})
		).toBe(true);

		expect(
			shouldShowDailyInstallReminder({
				surface: 'browser',
				installed: false,
				lastShownDay: '2026-11-28',
				todayDay: today
			})
		).toBe(true);

		expect(
			shouldShowDailyInstallReminder({
				surface: 'browser',
				installed: false,
				lastShownDay: today,
				todayDay: today
			})
		).toBe(false);

		expect(
			shouldShowDailyInstallReminder({
				surface: 'standalone',
				installed: true,
				lastShownDay: null,
				todayDay: today
			})
		).toBe(false);

		expect(
			shouldShowDailyInstallReminder({
				surface: 'browser',
				installed: true,
				lastShownDay: null,
				todayDay: today
			})
		).toBe(false);
	});

	it('picks appropriate manual install hints by platform', () => {
		expect(getManualInstallHint('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)')).toContain(
			'Add to Home Screen'
		);
		expect(getManualInstallHint('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 5)).toContain(
			'Add to Home Screen'
		);
		expect(getManualInstallHint('Mozilla/5.0 (Linux; Android 15; Pixel 8) Chrome/130.0')).toContain(
			'Add to Home screen'
		);
		expect(
			getManualInstallHint('Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15')
		).toContain('Add to Dock');
		expect(getManualInstallHint('Mozilla/5.0 (X11; Linux x86_64) Chrome/130.0.0.0')).toContain(
			'Install icon'
		);
	});
});
