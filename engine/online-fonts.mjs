import { fontManager } from "@open-pencil/core/text";

// Fontsource is the provider OpenPencil's web app can reach from a browser.
const hosts = ["api.fontsource.org", "cdn.jsdelivr.net"];
const largest = 8 * 1024 * 1024;
// Core replaces the global one with this module's while it asks a provider.
const request = self.fetch.bind(self);
let allowed = false, deadline = 0;

// The provider repeats a request that fails, but not one that is refused.
const refused = () => new Response(null, { status: 403 });

async function download(url, init) {
  const { protocol, hostname } = new URL(url);
  // Text waits for its font, so a slow network must not hold up a page.
  const left = deadline - performance.now();
  if (!allowed || protocol !== "https:" || !hosts.includes(hostname) || left <= 0) return refused();
  const limit = AbortSignal.timeout(left);
  try {
    const response = await request(url, { ...init, credentials: "omit", referrerPolicy: "no-referrer",
      signal: init?.signal ? AbortSignal.any([init.signal, limit]) : limit });
    if (Number(response.headers.get("content-length")) > largest) return refused();
    const bytes = await response.arrayBuffer();
    if (bytes.byteLength > largest) return refused();
    return new Response(bytes, { status: response.status, headers: response.headers });
  } catch {
    // Without a network, give up on the rest of this page's fonts at once.
    if (!init?.signal?.aborted) deadline = 0;
    return refused();
  }
}

export function startOnlineFonts() {
  fontManager.setWebFontFetch(download);
  fontManager.setOnlineFontProviders({ google: false, fontsource: false, bunny: false, fontshare: false });
}

// Each request states the setting. Returns whether it changed.
export function allowOnlineFonts(value) {
  deadline = performance.now() + 15000;
  if (value === allowed) return false;
  allowed = value;
  fontManager.setOnlineFontProviders({ google: false, fontsource: value, bunny: false, fontshare: false });
  return true;
}
