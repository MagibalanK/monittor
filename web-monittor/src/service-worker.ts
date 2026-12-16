/// <reference types="@sveltejs/kit" />
/// <reference no-default-lib="true"/>
/// <reference lib="esnext" />
/// <reference lib="webworker" />

import { build, files, version } from '$service-worker';
import {
	OFFLINE_HTML_HEADERS,
	buildOfflineHtml,
	filterPrecacheAssets,
	isNetworkFirstAsset,
	shouldBypassRequest
} from '$lib/pwa/serviceWorkerRouting';

const sw = self as unknown as ServiceWorkerGlobalScope;

const CACHE_NAME = `monittor-cache-${version}`;
const ASSETS = filterPrecacheAssets([...build, ...files]);
const PRECACHED_PATHS = new Set(ASSETS);

sw.addEventListener('install', (event) => {
	async function precacheAssets() {
		const cache = await caches.open(CACHE_NAME);
		await cache.addAll(ASSETS);
	}

	event.waitUntil(precacheAssets());
	void sw.skipWaiting();
});

sw.addEventListener('activate', (event) => {
	async function deleteOldCaches() {
		for (const key of await caches.keys()) {
			if (key !== CACHE_NAME) {
				await caches.delete(key);
			}
		}
		await sw.clients.claim();
	}

	event.waitUntil(deleteOldCaches());
});

sw.addEventListener('fetch', (event) => {
	if (shouldBypassRequest(event.request, sw.location.origin)) {
		return;
	}

	const url = new URL(event.request.url);

	if (isNetworkFirstAsset(url.pathname)) {
		event.respondWith(
			(async () => {
				const cache = await caches.open(CACHE_NAME);
				try {
					const response = await fetch(event.request);
					if (response.ok) {
						await cache.put(url.pathname, response.clone());
					}
					return response;
				} catch {
					const cached = await cache.match(url.pathname);
					if (cached) return cached;
					throw new Error('Manifest unavailable offline');
				}
			})()
		);
		return;
	}

	if (PRECACHED_PATHS.has(url.pathname)) {
		event.respondWith(
			(async () => {
				const cache = await caches.open(CACHE_NAME);
				const cached = await cache.match(url.pathname);
				if (cached) return cached;
				return fetch(event.request);
			})()
		);
		return;
	}

	if (event.request.mode === 'navigate') {
		event.respondWith(
			(async () => {
				try {
					return await fetch(event.request);
				} catch {
					return new Response(buildOfflineHtml(), {
						status: 503,
						statusText: 'Service Unavailable',
						headers: OFFLINE_HTML_HEADERS
					});
				}
			})()
		);
	}
});
