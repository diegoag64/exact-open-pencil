import { fontManager } from "@open-pencil/core/text";

// Fontsource is the provider OpenPencil's web app can reach from a browser.
const hosts = ["api.fontsource.org", "cdn.jsdelivr.net"];
const largest = 8 * 1024 * 1024;
// Core replaces the global one with this module's while it asks a provider.
const fetchHere = self.fetch.bind(self);
let request = fetchHere;
// The Mac page may not open connections. Its app downloads for it, and checks
// the setting and the address again.
export function downloadThroughHost() {
  request = (url, { signal }) => fetchHere("online?url=" + encodeURIComponent(url), { signal });
}
let allowed = false, deadline = 0;
const active = new Set();

// The provider repeats a request that fails, but not one that is refused.
const refused = () => new Response(null, { status: 403 });

async function download(url, init) {
  const { protocol, hostname } = new URL(url);
  // Text waits for its font, so a slow network must not hold up a page.
  const left = deadline - performance.now();
  if (!allowed || protocol !== "https:" || !hosts.includes(hostname) || left <= 0) return refused();
  // WebKit never fires a timeout signal that is combined with another.
  const stop = new AbortController(), abort = () => stop.abort();
  const timer = setTimeout(abort, left);
  init?.signal?.addEventListener("abort", abort);
  if (init?.signal?.aborted) abort();
  active.add(stop);
  try {
    const response = await request(url, { ...init, credentials: "omit", referrerPolicy: "no-referrer", signal: stop.signal });
    if (Number(response.headers.get("content-length")) > largest) return refused();
    const bytes = await response.arrayBuffer();
    if (bytes.byteLength > largest) return refused();
    return new Response(bytes, { status: response.status, headers: response.headers });
  } catch {
    // Without a network, give up on the rest of this page's fonts at once.
    if (!init?.signal?.aborted) deadline = 0;
    return refused();
  } finally {
    clearTimeout(timer);
    init?.signal?.removeEventListener("abort", abort);
    active.delete(stop);
  }
}

function configureProviders() {
  fontManager.setOnlineFontProviders({ google: false, fontsource: allowed, bunny: false, fontshare: false });
}

export function startOnlineFonts() {
  fontManager.setWebFontFetch(download);
  configureProviders();
}

export const onlineFontsAllowed = () => allowed;

// Each request states the setting. Returns whether it changed.
export function allowOnlineFonts(value) {
  deadline = performance.now() + 15000;
  if (value === allowed) return false;
  allowed = value;
  if (!value) for (const stop of active) stop.abort();
  // Core keeps a provider whose list it could not read. Setting the download
  // again makes it start over.
  else fontManager.setWebFontFetch(download);
  configureProviders();
  return true;
}

// Forget what failed, including a provider's list.
export function retryOnlineFonts() {
  if (!allowed) return;
  fontManager.setWebFontFetch(download);
  // Core also caches a negative family lookup separately from the provider.
  configureProviders();
}

// Turning the setting off also ends the downloads of a request under way.
self.addEventListener("stoponlinefonts", () => allowOnlineFonts(false));
