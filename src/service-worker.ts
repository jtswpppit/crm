/// <reference types="@sveltejs/kit/types/internal" />
/// <reference lib="webworker" />
import { build, files, version } from '$service-worker';

declare const self: ServiceWorkerGlobalScope;

const CACHE = `fieldops-${version}`;

// App shell files to cache on install
const ASSETS = [
	...build, // SvelteKit compiled output
	...files  // static/ files (manifest, icon, fonts, etc.)
];

self.addEventListener('install', (event) => {
	event.waitUntil(
		caches.open(CACHE).then((cache) => cache.addAll(ASSETS))
	);
	self.skipWaiting();
});

self.addEventListener('activate', (event) => {
	event.waitUntil(
		caches.keys().then(async (keys) => {
			for (const key of keys) {
				if (key !== CACHE) await caches.delete(key);
			}
		})
	);
	self.clients.claim();
});

self.addEventListener('fetch', (event) => {
	// Only handle GET requests
	if (event.request.method !== 'GET') return;

	const url = new URL(event.request.url);

	// Skip cross-origin requests
	if (url.origin !== self.location.origin) return;

	// Skip API calls — always hit the network (so data is never stale)
	if (url.pathname.startsWith('/api/')) return;

	event.respondWith(
		(async () => {
			const cached = await caches.match(event.request);

			// Try network first for navigation requests (HTML pages)
			if (event.request.mode === 'navigate') {
				try {
					const response = await fetch(event.request);
					// Update cache with fresh response
					const cache = await caches.open(CACHE);
					cache.put(event.request, response.clone());
					return response;
				} catch {
					// Offline — serve from cache or app shell
					return cached ?? (await caches.match('/')) ?? new Response('Offline', { status: 503 });
				}
			}

			// For static assets — cache first, network fallback
			if (cached) return cached;

			try {
				const response = await fetch(event.request);
				if (response.ok && ASSETS.includes(url.pathname)) {
					const cache = await caches.open(CACHE);
					cache.put(event.request, response.clone());
				}
				return response;
			} catch {
				return new Response('Offline', { status: 503 });
			}
		})()
	);
});
