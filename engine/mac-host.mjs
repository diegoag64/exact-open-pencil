// One private WebKit context per document. Only the AppKit host initiates requests.
import { setFigCanvasCompressor } from "@open-pencil/core/io/formats/fig";
import { buildFigCanvas } from "../node_modules/@open-pencil/core/dist/io/formats/fig/export/compress.js";
import { estimateTextSize } from "@open-pencil/core/layout";
import { traceSmoothRect } from "@open-pencil/scene-graph/paths";
import { dispatch, nativeDocumentStorage, UnsupportedPage, useInstalledFonts } from "./fig-document.mjs";
import { fontFallbackEntry, fontManager } from "@open-pencil/core/text";
import { allowOnlineFonts, downloadThroughHost } from "./online-fonts.mjs";
import { forgetInstalledFonts, loadInstalledFont } from "./installed-fonts.mjs";
import { nativeStorage } from "./storage-macos.mjs";

// The private WebKit engine has no worker URL. Run Core’s compressor in this context.
setFigCanvasCompressor(buildFigCanvas);
useInstalledFonts(loadInstalledFont, forgetInstalledFonts);
downloadThroughHost();
const cjk = fontFallbackEntry("cjk", navigator.userAgent);
const arabic = fontFallbackEntry("arabic", navigator.userAgent);
self.fallbackFamilies = new Set([...cjk.remoteFamilies, ...arabic.remoteFamilies]);

function encode(data) {
  const bytes = new Uint8Array(data);
  let value = "";
  for (let i = 0; i < bytes.length; i += 32768)
    value += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return btoa(value);
}

// Carry the pinned local outline to AppKit. The first pair moves,
// later pairs are lines, triples are clockwise circular arcs (radius,
// end point) and six coordinates are cubic controls and the end point.
function traceRows(rows) {
  for (const row of rows ?? []) {
    if (row.parts) traceRows(row.parts);
    if (row.contents) traceRows(row.contents);
    const node = row.hoverOutline ?? row.outline;
    if (!(node?.cornerSmoothing > 0)) continue;
    const path = [];
    if (traceSmoothRect({
      moveTo: (x, y) => path.push([x, y]),
      lineTo: (x, y) => path.push([x, y]),
      cubicTo: (...points) => path.push(points),
      arcToRotated: (radius, _ry, _angle, _small, _ccw, x, y) => path.push([radius, x, y]),
      close() {},
    }, node, { left: 0, top: 0, right: row.width, bottom: row.height })) {
      node.smoothPath = path;
    }
  }
}

// Clear invalidates provider lists in open documents too. A late write
// from the previous store cannot repopulate the cleared directory.
let cacheVersion;
// Core returns before the files are stored. Settings owns a short-lived
// engine, so keep it alive until its final writes reach the host.
const writing = new Set();
let writeFailed = false;
function storeWrite(promise) {
  writing.add(promise);
  const done = result => {
    writing.delete(promise);
    if (result !== "stored") writeFailed = true;
  };
  promise.then(done, done);
  return promise;
}
function useFontCache(version) {
  if (cacheVersion === version) return;
  cacheVersion = version;
  const send = (key, value) => window.webkit.messageHandlers.fontStore.postMessage(
    value === undefined ? { key, version } : { key, version, value });
  fontManager.setWebFontStore({
    async getItem(key) {
      try { return JSON.parse(await send(key)); } catch { return null; }
    },
    setItem: (key, value) => storeWrite(send(key, JSON.stringify(value))),
    async getItemRaw(key) {
      const data = await send(key);
      return data ? Uint8Array.from(atob(data), c => c.charCodeAt(0)) : null;
    },
    setItemRaw: (key, bytes) => storeWrite(send(key, encode(bytes))),
  });
}

// A number field can submit while its draft is still rendering. The
// document and headless renderer must finish one operation at a time.
let pending = Promise.resolve();
function enqueue(run) {
  const reply = pending.then(run);
  pending = reply.then(() => {}, () => {});
  return reply;
}
window.exchange = message => enqueue(() => exchange(message));
const storage = nativeStorage(
  request => window.webkit.messageHandlers.scopedFiles.postMessage(request),
  enqueue, nativeDocumentStorage,
);

async function exchange(message) {
  useFontCache(message.fontCacheVersion);
  if (message.op === "fallbacks") {
    if (!message.onlineFonts) return "false";
    allowOnlineFonts(true);
    // This context is created for this one action and hosts no document.
    self.loadingFallbackPack = true;
    const pack = await fontManager.ensureFallbackPack();
    await Promise.allSettled(writing);
    // Core chooses a local face first. With no local CJK face the four
    // remote families serve different scripts. One cannot stand for all.
    const ready = pack.cjk?.some(name => cjk.localFamilies.includes(name)) ||
      cjk.remoteFamilies.every(name => pack.cjk?.includes(name));
    return JSON.stringify(Boolean(!writeFailed && ready && pack.arabic?.length));
  }
  if (message.op === "open") {
    message.data = Uint8Array.from(atob(message.data), (v) => v.charCodeAt(0)).buffer;
  }
  let result;
  try {
    if (message.op === "scopedSave") result = await storage.save(message);
    else if (message.op === "scopedDiscard") return JSON.stringify(await storage.discard());
    else result = await dispatch(message);
  } catch (error) {
    if (error instanceof UnsupportedPage) return { unsupportedPage: true };
    throw error;
  }
  if (typeof result.dirty === "boolean") await storage.changed(result);
  if (FIXED_TEST_IDS && message.op === "open") {
    result.metrics = estimateTextSize({
      text: "Port witness", fontSize: 16, fontFamily: "Inter", fontWeight: 400,
    });
  }
  if (result.pixels instanceof Uint8Array) result.pixels = Array.from(result.pixels);
  traceRows(result.rows);
  for (const page of result.panePages ?? []) if (page.rows !== result.rows) traceRows(page.rows);
  if (result.data) result.data = encode(result.data);
  for (const image of result.images ?? []) image.data = encode(image.data);
  return JSON.stringify(result);
}
