import { App } from '@capacitor/app';
import { StatusBar, Style } from '@capacitor/status-bar';
import { DARK_THEME_CHROME_COLORS, THEME_CHROME_COLORS } from '$lib/theme';
import type { DarkPaletteId, ThemeMode } from '$lib/types';
import { syncNativeTheme } from './autoAttendance';
import { isNativeAndroid } from './platform';

export async function syncNativeStatusBar(
	resolvedTheme: 'light' | 'dark',
	darkPalette: DarkPaletteId,
	themeMode: ThemeMode = resolvedTheme
): Promise<void> {
	if (!isNativeAndroid()) return;
	const color =
		resolvedTheme === 'dark'
			? DARK_THEME_CHROME_COLORS[darkPalette]
			: THEME_CHROME_COLORS.light;

	await syncNativeTheme({ themeMode, resolvedTheme, darkPalette });

	try {
		await StatusBar.setOverlaysWebView({ overlay: false });
		await StatusBar.setBackgroundColor({ color });
		await StatusBar.setStyle({
			style: resolvedTheme === 'dark' ? Style.Dark : Style.Light
		});
	} catch {
		// Ignore when running outside supported Android versions
	}
}

export function initNativeBackButton(): () => void {
	if (!isNativeAndroid()) return () => {};
	let removed = false;
	const listenerPromise = App.addListener('backButton', ({ canGoBack }) => {
		if (removed) return;
		const openDialog = document.querySelector('[role="dialog"][aria-modal="true"]');
		if (openDialog) {
			window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
			return;
		}
		const backEvent = new CustomEvent('monittor:back', { cancelable: true });
		window.dispatchEvent(backEvent);
		if (backEvent.defaultPrevented) {
			return;
		}
		if (canGoBack && window.location.pathname !== '/') {
			window.history.back();
		} else {
			void App.exitApp();
		}
	});

	return () => {
		removed = true;
		void listenerPromise.then((h) => h.remove());
	};
}

export function listenAppResume(callback: () => void): () => void {
	if (!isNativeAndroid()) return () => {};
	let removed = false;
	const listenerPromise = App.addListener('appStateChange', ({ isActive }) => {
		if (!removed && isActive) {
			callback();
		}
	});
	return () => {
		removed = true;
		void listenerPromise.then((h) => h.remove());
	};
}
