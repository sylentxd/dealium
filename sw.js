/* Dealium: sw.js (service worker)
   Keeps the last copy of each page, its CSS and JS, and the deal data (data.json), so Dealium
   still opens without a connection. Online, everything comes from the network as usual
   ("network first"): this only stores what loaded, and steps in when the network fails.

   An answer served from storage carries the header "X-Dealium-Offline: 1"; js/helpers.js sees it
   on data.json and the page says "You're offline · deals as of …".

   Only Dealium's own files are handled. Steam's pictures, fonts, GitHub and the wishlist helper
   go straight to the network. Registered by js/helpers.js. */

const CACHE = "dealium-offline-v1";

self.addEventListener("install", () => self.skipWaiting());

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) if (name !== CACHE) await caches.delete(name);
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  event.respondWith(networkFirst(request, url));
});

/**
 * Stored without the address's ?…, so "css/styles.css?v=123" and "game.html?app=440" are found
 * again whatever the build number or game (game.html reads its game from the address itself).
 */
const storageKey = (url) => url.origin + url.pathname;

async function networkFirst(request, url) {
  const cache = await caches.open(CACHE);
  try {
    const response = await fetch(request);
    if (response.ok && response.type === "basic") cache.put(storageKey(url), response.clone());
    return response;
  } catch (error) {
    const stored = await cache.match(storageKey(url));
    if (!stored) throw error;
    const headers = new Headers(stored.headers);
    headers.set("X-Dealium-Offline", "1");
    return new Response(stored.body, { status: stored.status, statusText: stored.statusText, headers });
  }
}
