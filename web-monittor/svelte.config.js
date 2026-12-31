import adapterVercel from '@sveltejs/adapter-vercel';
import adapterStatic from '@sveltejs/adapter-static';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';

const isMobileBuild = process.env.BUILD_TARGET === 'mobile';

/** @type {import('@sveltejs/kit').Config} */
const config = {
	preprocess: vitePreprocess(),
	kit: {
		csrf: {
			trustedOrigins: ['https://localhost', 'http://localhost', 'capacitor://localhost']
		},
		adapter: isMobileBuild
			? adapterStatic({
					pages: 'build-mobile',
					assets: 'build-mobile',
					fallback: 'index.html',
					strict: false
				})
			: adapterVercel(),
		...(isMobileBuild
			? {
					files: {
						routes: 'src/.mobile-routes'
					},
					serviceWorker: {
						register: false
					}
				}
			: {})
	}
};

export default config;
