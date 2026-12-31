// Keeps the app's files on the device, so it opens in a store with no signal.
const CACHE = "moonlight-financas";
// Their addresses carry a version, so a kept copy never goes stale.
const LIBRARIES = /^https:\/\/([\w-]+\.)*(jsdelivr\.net|gstatic\.com)\/|\/models\/v\d+\//;
const PATIENCE = 3000;

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const { origin } = new URL(request.url);
  const isLibrary = LIBRARIES.test(request.url);
  if (request.method === "GET" && (isLibrary || origin === location.origin)) event.respondWith(answer(event, isLibrary));
});

async function answer(event, isLibrary) {
  const cache = await caches.open(CACHE);
  const kept = await cache.match(event.request);
  if (kept && isLibrary) return kept;
  const fresh = fetch(event.request).then(async (response) => {
    if (response.ok || response.type === "opaque") await cache.put(event.request, response.clone());
    return response;
  });
  if (!kept) return fresh;
  event.waitUntil(fresh.catch(() => {}));
  // A weak signal can hold a request for a minute.
  return Promise.race([fresh.catch(() => kept), new Promise((done) => setTimeout(done, PATIENCE, kept))]);
}
