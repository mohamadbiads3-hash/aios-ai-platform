/* Pass-through service worker.
 *
 * Deliberately installs NO fetch handler and caches nothing: every request
 * goes straight to the network, so a stale bundle can never be served.
 * The worker exists only so the app can be installed as a PWA
 * (manifest.json + a registered service worker). */
self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting())
})

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim())
})
