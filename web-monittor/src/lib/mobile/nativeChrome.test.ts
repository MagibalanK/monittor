import { beforeEach, describe, expect, it, vi } from 'vitest';

const statusBarMock = vi.hoisted(() => ({
	setOverlaysWebView: vi.fn().mockResolvedValue(undefined),
	setBackgroundColor: vi.fn().mockResolvedValue(undefined),
	setStyle: vi.fn().mockResolvedValue(undefined)
}));

const autoAttendanceMock = vi.hoisted(() => ({
	syncNativeTheme: vi.fn().mockResolvedValue(undefined),
	notifyNativeAppReady: vi.fn().mockResolvedValue(undefined)
}));

const platformMock = vi.hoisted(() => ({
	isNativeAndroid: vi.fn(() => true)
}));

vi.mock('@capacitor/app', () => ({
	App: {
		addListener: vi.fn(),
		exitApp: vi.fn()
	}
}));

vi.mock('@capacitor/status-bar', () => ({
	StatusBar: statusBarMock,
	Style: { Dark: 'DARK', Light: 'LIGHT' }
}));

vi.mock('./autoAttendance', () => autoAttendanceMock);
vi.mock('./platform', () => platformMock);

import { syncNativeStatusBar } from './nativeChrome';

describe('syncNativeStatusBar', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		platformMock.isNativeAndroid.mockReturnValue(true);
	});

	it('forwards themeMode, resolvedTheme, darkPalette, and chrome colors to native plugins', async () => {
		await syncNativeStatusBar('light', 'graphite', 'system');
		expect(autoAttendanceMock.syncNativeTheme).toHaveBeenCalledWith({
			themeMode: 'system',
			resolvedTheme: 'light',
			darkPalette: 'graphite'
		});
		expect(statusBarMock.setBackgroundColor).toHaveBeenCalledWith({ color: '#fbfbfd' });
		expect(statusBarMock.setStyle).toHaveBeenCalledWith({ style: 'LIGHT' });

		vi.clearAllMocks();
		await syncNativeStatusBar('dark', 'midnight', 'dark');
		expect(autoAttendanceMock.syncNativeTheme).toHaveBeenCalledWith({
			themeMode: 'dark',
			resolvedTheme: 'dark',
			darkPalette: 'midnight'
		});
		expect(statusBarMock.setBackgroundColor).toHaveBeenCalledWith({ color: '#13161f' });
		expect(statusBarMock.setStyle).toHaveBeenCalledWith({ style: 'DARK' });

		vi.clearAllMocks();
		await syncNativeStatusBar('dark', 'obsidian', 'dark');
		expect(autoAttendanceMock.syncNativeTheme).toHaveBeenCalledWith({
			themeMode: 'dark',
			resolvedTheme: 'dark',
			darkPalette: 'obsidian'
		});
		expect(statusBarMock.setBackgroundColor).toHaveBeenCalledWith({ color: '#000000' });
		expect(statusBarMock.setStyle).toHaveBeenCalledWith({ style: 'DARK' });
	});

	it('is a no-op outside native Android', async () => {
		platformMock.isNativeAndroid.mockReturnValue(false);
		await syncNativeStatusBar('dark', 'graphite', 'dark');
		expect(autoAttendanceMock.syncNativeTheme).not.toHaveBeenCalled();
		expect(statusBarMock.setBackgroundColor).not.toHaveBeenCalled();
	});
});
