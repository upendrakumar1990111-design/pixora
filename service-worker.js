/**
 * PIXORA – Service Worker (Offline Engine & Asset Cache - Phase 3)
 */

const CACHE_NAME = 'pixora-core-v3';

const CORE_ASSETS = [
    '/',
    '/manifest.json',
    '/static/css/style.css',
    '/static/js/storage.js',
    '/static/js/app.js',
    '/static/js/gallery.js',
    '/static/icons/icon-192.png',
    '/static/icons/icon-512.png',
    '/static/icons/icon.svg'
];

self.addEventListener('install', (event) => {
    event.waitUntil(
        caches.open(CACHE_NAME).then((cache) => {
            return cache.addAll(CORE_ASSETS);
        })
    );
    self.skipWaiting();
});

self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys().then((keyList) => {
            return Promise.all(
                keyList.map((key) => {
                    if (key !== CACHE_NAME) {
                        return caches.delete(key);
                    }
                })
            );
        })
    );
    self.clients.claim();
});

self.addEventListener('fetch', (event) => {
    const req = event.request;
    if (req.method !== 'GET' || !req.url.startsWith('http')) return;

    if (req.mode === 'navigate') {
        event.respondWith(
            fetch(req)
                .then((networkRes) => {
                    const copy = networkRes.clone();
                    caches.open(CACHE_NAME).then((cache) => cache.put('/', copy));
                    return networkRes;
                })
                .catch(() => caches.match('/'))
        );
        return;
    }

    event.respondWith(
        caches.match(req).then((cachedResponse) => {
            const networkFetch = fetch(req)
                .then((networkRes) => {
                    if (networkRes && networkRes.status === 200) {
                        const resClone = networkRes.clone();
                        caches.open(CACHE_NAME).then((cache) => cache.put(req, resClone));
                    }
                    return networkRes;
                })
                .catch(() => cachedResponse);

            return cachedResponse || networkFetch;
        })
    );
});