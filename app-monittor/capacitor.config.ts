import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
	appId: 'com.monittor.app',
	appName: 'Monittor',
	webDir: 'www',
	server: {
		androidScheme: 'https'
	},
	plugins: {
		StatusBar: {
			overlaysWebView: false
		}
	}
};

export default config;
