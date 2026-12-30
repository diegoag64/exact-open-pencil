// The publisher supplies assets and version. One complete publication per
// cache keeps unversioned engine URLs paired with their workspace module.
const prefix = "exact-open-pencil:" + self.registration.scope + ":";
const current = prefix + version;

function resource(path) {
  return new Request(path, {
    credentials: "omit", cache: "no-store", redirect: "error", integrity: assets[path],
  });
}

async function install() {
  // A rollback while another version waits can target the active cache.
  // addAll is atomic. On failure remove only a cache we created.
  const existing = await caches.has(current);
  const cache = await caches.open(current);
  try {
    await cache.addAll(Object.keys(assets).map(resource));
  } catch (error) {
    if (!existing) await caches.delete(current);
    throw error;
  }
}

async function retire() {
  const names = await caches.keys();
  // Closing the last editor can activate us while another install is
  // filling its cache. Let that worker clean up on its own activation.
  if (self.registration.installing || self.registration.waiting) return;
  for (const name of names) {
    if (name !== current && name.startsWith(prefix) && /^[a-f0-9]{64}$/.test(name.slice(prefix.length))) {
      await caches.delete(name);
    }
  }
}

// The engine URL isn't fingerprinted. Switching a second open editor to a
// new cache could load a mismatched worker on its next File > Open.
self.addEventListener("message", event => {
  if (event.data?.type !== "SKIP_WAITING" || event.source?.type !== "window") return;
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    if (windows.some(client => client.id !== event.source.id)) {
      event.source.postMessage({ type: "OTHER_EDITORS" });
      return;
    }
    await self.skipWaiting();
  })());
});

self.addEventListener("install", event => event.waitUntil(install()));
self.addEventListener("activate", event => event.waitUntil(retire()));
self.addEventListener("fetch", event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin ||
      request.headers.has("range") || request.headers.has("authorization")) return;
  let path = url.pathname;
  if (request.mode === "navigate") {
    if (!path.endsWith("/index.html")) path = path.replace(/\/?$/, "/index.html");
  } else if (url.search) return;
  if (!Object.hasOwn(assets, path)) return;
  event.respondWith(caches.match(path, { cacheName: current }).then(hit => hit || fetch(resource(path))));
});
