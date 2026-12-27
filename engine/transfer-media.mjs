import { DEFAULT_MAX_PAYLOAD_BYTES, TransferError } from "./transfer.mjs";
import { checkSize, isObject, malformed, validateSafeSvg } from "./transfer-format.mjs";

const rasterTypes = new Set(["image/png", "image/jpeg", "image/webp", "image/gif"]);
const svgTypes = new Set(["image/svg+xml"]);
const denied = () => new TransferError("PERMISSION_DENIED");

function ensureActive(signal) {
  if (signal?.aborted) throw new TransferError("CANCELLED");
}

function parseUrl(value) {
  if (typeof value !== "string") throw denied();
  try {
    const url = new URL(value);
    if (!url.username && !url.password) return url;
  } catch {
    // All invalid or unauthorized URLs have the same outcome.
  }
  throw denied();
}

export function assertScopedUrl(value, allowedOrigins = []) {
  const url = parseUrl(value);
  const loopback = url.protocol === "http:" && ["127.0.0.1", "localhost"].includes(url.hostname);
  if ((url.protocol !== "https:" && !loopback) || !new Set(allowedOrigins).has(url.origin)) throw denied();
  return url.href;
}

function editableLinkFor(link, url) {
  if (url == null) return null;
  const parsed = parseUrl(url);
  if (parsed.protocol !== "https:") throw denied();
  return { url: parsed.href, ...Object.fromEntries(["provider", "author", "license"].flatMap(key =>
    typeof link[key] === "string" && link[key].trim() ? [[key, link[key].trim()]] : [])) };
}

function itemLink(item, allowedOrigins) {
  if (!isObject(item)) throw malformed();
  for (const field of ["assetUrl", "previewUrl", "linkUrl"]) {
    if (item[field] != null) assertScopedUrl(item[field], allowedOrigins);
  }
  if (item.linkUrl != null && new URL(item.linkUrl).protocol === "https:") {
    return editableLinkFor(item, item.linkUrl);
  }
  return null;
}

async function interruptible(signal, start) {
  ensureActive(signal);
  if (!signal) return start();
  let abort;
  const cancelled = new Promise((_, reject) => {
    abort = () => reject(new TransferError("CANCELLED"));
    signal.addEventListener("abort", abort, { once: true });
  });
  try {
    return await Promise.race([cancelled, Promise.resolve().then(() => {
      ensureActive(signal);
      return start();
    })]);
  } catch (error) {
    ensureActive(signal);
    throw error;
  } finally {
    signal.removeEventListener("abort", abort);
  }
}

async function fetchBytes(value, { fetchImpl, allowedOrigins, maxBytes, signal, headers, followRedirects = true }, mimeTypes) {
  checkSize(0, maxBytes);
  let url = assertScopedUrl(value, allowedOrigins);
  for (let redirects = 0; ; redirects++) {
    const response = await interruptible(signal, async () => {
      const result = await fetchImpl(url, { signal, headers, redirect: "manual", credentials: "omit", referrerPolicy: "no-referrer" });
      if (signal?.aborted) {
        void result.body?.cancel().catch(() => {});
        ensureActive(signal);
      }
      return result;
    });
    let reader;
    let complete = false;
    try {
      ensureActive(signal);
      if (response.url) url = assertScopedUrl(response.url, allowedOrigins);
      if (response.type === "opaqueredirect") throw denied();
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        const location = response.headers.get("location");
        if (!followRedirects || !location || redirects >= 5) throw denied();
        let next;
        try {
          next = new URL(location, url).href;
        } catch {
          throw denied();
        }
        url = assertScopedUrl(next, allowedOrigins);
        continue;
      }
      if (!response.ok) throw new TransferError("FETCH_FAILED");
      const length = response.headers.get("content-length");
      if (length !== null) {
        if (!/^\d+$/.test(length)) throw malformed();
        checkSize(Number(length), maxBytes);
      }
      const mimeType = response.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
      if (!mimeTypes.has(mimeType)) throw new TransferError("UNSUPPORTED_FLAVOR");
      if (!response.body) throw malformed();
      reader = response.body.getReader();
      let size = 0;
      let bytes = new Uint8Array();
      for (;;) {
        const { done, value } = await interruptible(signal, () => reader.read());
        ensureActive(signal);
        if (done) break;
        if (!(value instanceof Uint8Array)) throw malformed();
        if (!value.byteLength) continue;
        const nextSize = size + value.byteLength;
        checkSize(nextSize, maxBytes);
        if (nextSize > bytes.length) {
          const expanded = new Uint8Array(Math.min(maxBytes, Math.max(nextSize, 4096, bytes.length * 2)));
          expanded.set(bytes);
          bytes = expanded;
        }
        bytes.set(value, size);
        size = nextSize;
      }
      complete = true;
      if (!size) throw malformed();
      return { bytes: bytes.subarray(0, size), mimeType, url };
    } finally {
      if (reader) {
        if (!complete) void reader.cancel().catch(() => {});
        reader.releaseLock();
      } else {
        void response.body?.cancel().catch(() => {});
      }
    }
  }
}

export async function acquireStockPhoto({
  item, fetchImpl = globalThis.fetch, allowedOrigins, handleStore, maxBytes = DEFAULT_MAX_PAYLOAD_BYTES, signal,
}) {
  ensureActive(signal);
  const editableLink = itemLink(item, allowedOrigins);
  const { bytes, mimeType } = await fetchBytes(item.assetUrl, { fetchImpl, allowedOrigins, maxBytes, signal }, rasterTypes);
  const { handleId, digest, byteLength } = await handleStore.acquire(bytes, { mimeType, signal });
  return { handleId, digest, mimeType, byteLength, editableLink };
}

export async function acquireIcon({
  item, fetchImpl = globalThis.fetch, allowedOrigins, maxBytes = DEFAULT_MAX_PAYLOAD_BYTES, signal,
}) {
  ensureActive(signal);
  const editableLink = itemLink(item, allowedOrigins);
  let markup = item.svg;
  if (markup === undefined) {
    const { bytes } = await fetchBytes(item.assetUrl, { fetchImpl, allowedOrigins, maxBytes, signal }, svgTypes);
    try {
      markup = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
      throw malformed();
    }
  }
  ensureActive(signal);
  return { kind: "svg", markup: validateSafeSvg(markup, { maxBytes }), editableLink };
}

const STOCK_PHOTO_PROVIDERS = new Map([
  ["unsplash", {
    api: "https://api.unsplash.com", image: "https://images.unsplash.com",
    links: ["https://unsplash.com", "https://www.unsplash.com"],
    search: "/search/photos", browse: "/photos",
  }],
  ["pexels", {
    api: "https://api.pexels.com", image: "https://images.pexels.com",
    links: ["https://www.pexels.com", "https://pexels.com"],
    search: "/v1/search", browse: "/v1/curated",
  }],
]);
const providerTimeout = 15_000;
const jsonTypes = new Set(["application/json"]);
export const MAX_STOCK_PHOTO_JSON_BYTES = 1024 * 1024;

function providerSignal(signal) {
  const timeout = AbortSignal.timeout(providerTimeout);
  return signal ? AbortSignal.any([signal, timeout]) : timeout;
}

function parseJson(bytes) {
  try {
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    throw malformed();
  }
}

function providerKey(apiKey) {
  const key = typeof apiKey === "string" ? apiKey.trim() : "";
  if (!key || /[^!-~]/.test(key)) throw malformed();
  return key;
}

function providerHeaders(provider, key) {
  return provider === "unsplash"
    ? { Authorization: `Client-ID ${key}`, "Accept-Version": "v1" }
    : { Authorization: key };
}

export async function searchStockPhotos({
  provider, apiKey, query = "", page = 1, perPage = 24, fetchImpl = globalThis.fetch, signal,
}) {
  const service = STOCK_PHOTO_PROVIDERS.get(provider);
  if (!service || typeof query !== "string" ||
      !Number.isSafeInteger(page) || page < 1 || !Number.isSafeInteger(perPage) || perPage < 1)
    throw malformed();
  const key = providerKey(apiKey);
  const unsplash = provider === "unsplash";
  const term = query.trim();
  const url = new URL(term ? service.search : service.browse, service.api);
  url.search = new URLSearchParams({ page, per_page: perPage, ...(term && { query: term }) });
  const { bytes } = await fetchBytes(url.href, {
    fetchImpl, headers: providerHeaders(provider, key), followRedirects: false,
    allowedOrigins: [service.api], maxBytes: MAX_STOCK_PHOTO_JSON_BYTES, signal: providerSignal(signal),
  }, jsonTypes);
  const body = parseJson(bytes);
  const photos = unsplash ? (term ? body?.results : body) : body?.photos;
  if (!Array.isArray(photos)) throw malformed();
  const results = [];
  const ids = new Set();
  for (const photo of photos) {
    if (!isObject(photo)) continue;
    const { id, width, height } = photo;
    if (!(unsplash ? typeof id === "string" && id.trim() : Number.isSafeInteger(id) && id > 0) ||
        !Number.isSafeInteger(width) || width < 1 || !Number.isSafeInteger(height) || height < 1 ||
        ids.has(id)) continue;
    const author = unsplash ? photo.user?.name : photo.photographer;
    const alt = unsplash ? (photo.alt_description || photo.description) : photo.alt;
    if (typeof author !== "string" || !author.trim()) continue;
    try {
      const authorUrl = new URL(assertScopedUrl(unsplash ? photo.user?.links?.html : photo.photographer_url, service.links));
      if (unsplash) {
        authorUrl.searchParams.set("utm_source", "openpencil");
        authorUrl.searchParams.set("utm_medium", "referral");
      }
      results.push({
        id: String(id), provider, width, height,
        previewUrl: assertScopedUrl(unsplash ? photo.urls?.small : photo.src?.medium, [service.image]),
        assetUrl: assertScopedUrl(unsplash ? photo.urls?.regular : photo.src?.large, [service.image]),
        linkUrl: assertScopedUrl(unsplash ? photo.links?.html : photo.url, service.links),
        authorUrl: authorUrl.href, author: author.trim(), alt: typeof alt === "string" ? alt.trim() : "",
        ...(unsplash && { reportUrl: assertScopedUrl(photo.links.download_location, [service.api]) }),
      });
    } catch {
      continue;
    }
    ids.add(id);
    if (results.length === perPage) break;
  }
  return results;
}

export function fetchStockPhotoBytes({
  item, fetchImpl = globalThis.fetch, maxBytes = DEFAULT_MAX_PAYLOAD_BYTES, signal,
}) {
  const service = STOCK_PHOTO_PROVIDERS.get(item?.provider);
  if (!service) return Promise.reject(malformed());
  return fetchBytes(item.assetUrl, {
    fetchImpl, allowedOrigins: [service.image], maxBytes, signal: providerSignal(signal), followRedirects: false,
  }, rasterTypes);
}

// Unsplash's API terms require reporting each photo that is placed.
export async function reportStockPhotoUse({ item, apiKey, fetchImpl = globalThis.fetch, signal }) {
  if (item?.provider !== "unsplash") return;
  const service = STOCK_PHOTO_PROVIDERS.get(item.provider);
  await fetchBytes(item.reportUrl, {
    fetchImpl, headers: providerHeaders(item.provider, providerKey(apiKey)), followRedirects: false,
    allowedOrigins: [service.api], maxBytes: MAX_STOCK_PHOTO_JSON_BYTES, signal: providerSignal(signal),
  }, jsonTypes);
}

export const ICONIFY_ORIGIN = "https://api.iconify.design";
export const MAX_ICON_BYTES = 1024 * 1024;
const iconName = /^([a-z0-9]+(?:-[a-z0-9]+)*):([a-z0-9]+(?:-[a-z0-9]+)*)$/;

function parseIconifyName(name) {
  const match = typeof name === "string" && name.length <= 128 && iconName.exec(name);
  if (!match) throw malformed();
  return { name, prefix: match[1], iconName: match[2] };
}

async function fetchJson(url, { fetchImpl, signal }) {
  const { bytes } = await fetchBytes(url, {
    fetchImpl, allowedOrigins: [ICONIFY_ORIGIN], maxBytes: MAX_ICON_BYTES, signal: providerSignal(signal),
  }, jsonTypes);
  const value = parseJson(bytes);
  if (isObject(value)) return value;
  throw malformed();
}

export async function searchIcons({ query, limit = 32, fetchImpl = globalThis.fetch, signal }) {
  const url = new URL("/search", ICONIFY_ORIGIN);
  url.search = new URLSearchParams({ query, limit });
  const { icons } = await fetchJson(url.href, { fetchImpl, signal });
  if (!Array.isArray(icons)) throw malformed();
  return icons.filter(name => typeof name === "string" && name.length <= 128 && iconName.test(name)).slice(0, limit);
}

export function fetchIconSet({ name, fetchImpl = globalThis.fetch, signal }) {
  const { prefix, iconName } = parseIconifyName(name);
  return fetchJson(`${ICONIFY_ORIGIN}/${prefix}.json?icons=${iconName}`, { fetchImpl, signal });
}

export function iconPreviewUrl(name) {
  const { prefix, iconName } = parseIconifyName(name);
  return `${ICONIFY_ORIGIN}/${prefix}/${iconName}.svg`;
}

export function createPreviewSession({
  fetchImpl = globalThis.fetch, allowedOrigins, maxBytes = DEFAULT_MAX_PAYLOAD_BYTES,
} = {}) {
  let pending;
  let disposed = false;
  return {
    async request(url) {
      if (disposed) return null;
      pending?.abort();
      const controller = pending = new AbortController();
      const { signal } = controller;
      try {
        const result = await fetchBytes(url, { fetchImpl, allowedOrigins, maxBytes, signal }, rasterTypes);
        return signal.aborted ? null : result;
      } catch (error) {
        if (signal.aborted) return null;
        throw error;
      } finally {
        if (pending === controller) pending = undefined;
      }
    },
    dispose() {
      disposed = true;
      pending?.abort();
    },
  };
}

export function normalizeCropRect(crop) {
  if (!isObject(crop)) throw malformed();
  const { x, y, width, height } = crop;
  if (![x, y, width, height].every(value => Number.isFinite(value) && value >= 0 && value <= 1) ||
      Math.fround(width) === 0 || Math.fround(height) === 0 || x + width > 1 || y + height > 1) throw malformed();
  return { x, y, width, height };
}

export function cropRectToImageTransform(crop) {
  const { x, y, width, height } = normalizeCropRect(crop);
  return { m00: width, m01: 0, m02: x, m10: 0, m11: height, m12: y };
}

export function visibleImageFillIndex(fills) {
  return Array.isArray(fills) ? fills.findIndex(fill => fill?.type === "IMAGE" && fill.visible !== false) : -1;
}

function imageTarget(doc, nodeId) {
  const fills = doc.nodes.find(node => node.id === nodeId)?.fills;
  const index = visibleImageFillIndex(fills);
  if (index < 0 || typeof doc.updateNode !== "function") throw malformed();
  return { fills, index };
}

export function applyImageCrop({ doc, nodeId, crop, signal }) {
  ensureActive(signal);
  const { fills, index } = imageTarget(doc, nodeId);
  const cropRect = normalizeCropRect(crop);
  const imageTransform = cropRectToImageTransform(cropRect);
  const next = fills.map((fill, i) => i === index ? { ...fill, imageScaleMode: "CROP", imageTransform, cropRect } : fill);
  return doc.updateNode(nodeId, { fills: next }, "Crop image", { signal });
}

export async function replaceImageAsset({
  doc, nodeId, handleStore, bytes, mimeType, editableLink, maxBytes = DEFAULT_MAX_PAYLOAD_BYTES, signal, resetCrop = false,
}) {
  ensureActive(signal);
  imageTarget(doc, nodeId);
  if (!rasterTypes.has(mimeType)) throw new TransferError("UNSUPPORTED_FLAVOR");
  if (!(bytes instanceof Uint8Array) || !bytes.byteLength) throw malformed();
  checkSize(bytes.byteLength, maxBytes);
  if (editableLink != null && !isObject(editableLink)) throw malformed();
  const link = editableLinkFor(editableLink, editableLink?.url);
  let undoGroupId;
  const { handleId, digest, byteLength } = await handleStore.acquire(bytes, { mimeType, signal }, async asset => {
    const { fills, index } = imageTarget(doc, nodeId);
    const next = fills.slice();
    const fill = { ...fills[index], imageHandleId: asset.handleId, imageDigest: asset.digest, editableLink: link };
    if (resetCrop) {
      fill.imageScaleMode = "FILL";
      delete fill.imageTransform;
      delete fill.cropRect;
    }
    next[index] = fill;
    undoGroupId = await doc.updateNode(nodeId, { fills: next }, "Replace image", { signal, mimeType });
  });
  return { handleId, digest, byteLength, mimeType, editableLink: link, undoGroupId };
}
