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
  const cache = await caches.open(current);
  try {
    await cache.addAll(Object.keys(assets).map(resource));
  } catch (error) {
    await caches.delete(current);
    throw error;
  }
}

async function retire() {
  for (const name of await caches.keys()) {
    if (name !== current && name.startsWith(prefix) && /^[a-f0-9]{64}$/.test(name.slice(prefix.length))) {
      await caches.delete(name);
    }
  }
}

// Let the browser wait for open editors to close before retiring their files.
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
