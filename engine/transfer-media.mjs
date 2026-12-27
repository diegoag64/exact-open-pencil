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

async function fetchBytes(value, { fetchImpl, allowedOrigins, maxBytes, signal }, mimeTypes) {
  checkSize(0, maxBytes);
  let url = assertScopedUrl(value, allowedOrigins);
  for (let redirects = 0; ; redirects++) {
    const response = await interruptible(signal, async () => {
      const result = await fetchImpl(url, { signal, redirect: "manual", credentials: "omit", referrerPolicy: "no-referrer" });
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
        if (!location || redirects >= 5) throw denied();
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

export const ICONIFY_ORIGIN = "https://api.iconify.design";
export const MAX_ICON_BYTES = 1024 * 1024;
const iconTimeout = 15_000;
const iconName = /^([a-z0-9]+(?:-[a-z0-9]+)*):([a-z0-9]+(?:-[a-z0-9]+)*)$/;

function parseIconifyName(name) {
  const match = typeof name === "string" && name.length <= 128 && iconName.exec(name);
  if (!match) throw malformed();
  return { name, prefix: match[1], iconName: match[2] };
}

async function fetchJson(url, { fetchImpl, signal }) {
  const timeout = AbortSignal.timeout(iconTimeout);
  const { bytes } = await fetchBytes(url, {
    fetchImpl, allowedOrigins: [ICONIFY_ORIGIN], maxBytes: MAX_ICON_BYTES,
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  }, new Set(["application/json"]));
  try {
    const value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    if (isObject(value)) return value;
  } catch {
    // Any unreadable body has the same outcome.
  }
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
