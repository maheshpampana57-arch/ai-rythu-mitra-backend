/**
 * AI Rythu Mitra — Online-Only Service Worker Cleanup (Milestone 13)
 * Purges legacy offline caches so the redesigned online-only app always
 * loads fresh UI and communicates directly with the production backend.
 */
self.addEventListener('install', (event) => {
    event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys().then((keys) => Promise.all(keys.map((k) => caches.delete(k))))
            .then(() => self.clients.claim())
    );
});
