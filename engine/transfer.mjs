import { Buffer } from "node:buffer";
import { createHash } from "node:crypto";

export const TRANSFER_FLAVORS = Object.freeze([
  "figma-html", "sketch-macos", "svg", "image", "files", "styles", "text",
]);
export const DEFAULT_MAX_PAYLOAD_BYTES = 50 * 1024 * 1024;

export class TransferError extends Error {
  constructor(code, message = code) {
    super(message);
    this.name = "TransferError";
    this.code = code;
  }
}

export function shouldBypassCanvasTransfer(target) {
  return Boolean(target && (target.isNativeField || target.isContentEditable ||
    ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName?.toUpperCase())));
}

const mimeFlavors = new Map([
  ["com.bohemiancoding.sketch.v3", "sketch-macos"],
  ["com.bohemiancoding.sketch.v2", "sketch-macos"],
  ["image/svg+xml", "svg"],
  ...["png", "jpeg", "webp", "gif", "avif"].map(type => ["image/" + type, "image"]),
  ["application/x-openpencil-style", "styles"],
  ["text/plain", "text"],
]);
const metaMarker = /<!--\(figmeta\)(.*?)\(\/figmeta\)-->/s;
const binaryMarker = /<!--\(figma\)(.*?)\(\/figma\)-->/s;

export function negotiateClipboardFlavor(availableFlavors, { platform = "macos" } = {}) {
  const available = new Set();
  for (const entry of availableFlavors) {
    const type = typeof entry === "string" ? entry : entry?.type;
    if (typeof type !== "string") continue;
    const normalized = type.trim().toLowerCase();
    if (normalized === "text/html") {
      if (typeof entry.data === "string" && metaMarker.test(entry.data) && binaryMarker.test(entry.data)) {
        available.add("figma-html");
      }
    } else {
      available.add(mimeFlavors.get(normalized) ?? normalized);
    }
  }
  return TRANSFER_FLAVORS.find(flavor =>
    available.has(flavor) && (flavor !== "sketch-macos" || platform === "macos")) ?? null;
}

function checkSize(byteLength, maxBytes) {
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 0) throw new RangeError("Invalid transfer size limit");
  if (byteLength > maxBytes) throw new TransferError("PAYLOAD_TOO_LARGE");
}

function checkBytes(bytes, maxBytes) {
  if (!(bytes instanceof Uint8Array)) throw new TransferError("MALFORMED_PAYLOAD");
  checkSize(bytes.byteLength, maxBytes);
}

export class BinaryHandleStore {
  #maxBytes;
  #next = 0;
  #handles = new Map();
  #byDigest = new Map();
  #disposed = false;

  constructor({ maxBytes = DEFAULT_MAX_PAYLOAD_BYTES } = {}) {
    this.#maxBytes = maxBytes;
  }

  get disposed() { return this.#disposed; }

  acquire(bytes, { mimeType = "application/octet-stream", name = "" } = {}) {
    if (this.#disposed) throw new TransferError("HANDLE_RELEASED");
    checkBytes(bytes, this.#maxBytes);
    const snapshot = Uint8Array.from(bytes);
    const digest = createHash("sha256").update(snapshot).digest("hex");
    let handleId = this.#byDigest.get(digest);
    const deduplicated = handleId !== undefined;
    if (deduplicated) {
      this.#handles.get(handleId).refCount++;
    } else {
      handleId = "handle:" + ++this.#next;
      this.#byDigest.set(digest, handleId);
      this.#handles.set(handleId, { bytes: snapshot, digest, name, refCount: 1 });
    }
    return { handleId, digest, byteLength: snapshot.byteLength, mimeType, deduplicated };
  }

  #live(handleId) {
    if (!this.#handles.has(handleId)) throw new TransferError("UNKNOWN_HANDLE");
    const record = this.#handles.get(handleId);
    if (!record) throw new TransferError("HANDLE_RELEASED");
    return record;
  }

  read(handleId) {
    return this.#live(handleId).bytes.slice();
  }

  #retire(handleId, record) {
    record.bytes.fill(0);
    this.#handles.set(handleId, null);
    this.#byDigest.delete(record.digest);
  }

  release(handleId) {
    const record = this.#live(handleId);
    if (--record.refCount === 0) this.#retire(handleId, record);
  }

  dispose() {
    this.#disposed = true;
    for (const [handleId, record] of this.#handles) {
      if (record) this.#retire(handleId, record);
    }
  }

  stats() {
    let totalBytes = 0;
    for (const record of this.#handles.values()) totalBytes += record?.bytes.byteLength ?? 0;
    return { liveCount: this.#byDigest.size, releasedCount: this.#handles.size - this.#byDigest.size, totalBytes };
  }
}

function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function malformed() {
  return new TransferError("MALFORMED_PAYLOAD");
}

export function encodeFigmaHtmlPayload({ meta, binary }) {
  if (!isObject(meta) || !(binary instanceof Uint8Array) || !binary.byteLength) throw malformed();
  let metadata;
  try {
    metadata = Buffer.from(JSON.stringify(meta)).toString("base64");
  } catch {
    throw malformed();
  }
  return "<!--(figmeta)" + metadata + "(/figmeta)--><!--(figma)" +
    Buffer.from(binary).toString("base64") + "(/figma)-->";
}

function decodeBase64(value, maxBytes) {
  if (!value || value.length % 4 || /[^A-Za-z0-9+/=]/.test(value)) throw malformed();
  const padding = value.endsWith("==") ? 2 : value.endsWith("=") ? 1 : 0;
  const firstPad = value.indexOf("=");
  if (firstPad !== -1 && firstPad !== value.length - padding) throw malformed();
  checkSize(value.length / 4 * 3 - padding, maxBytes);
  const decoded = Buffer.from(value, "base64");
  if (decoded.toString("base64") !== value) throw malformed();
  return decoded;
}

export function decodeFigmaHtmlPayload(html, { maxBytes = DEFAULT_MAX_PAYLOAD_BYTES } = {}) {
  if (typeof html !== "string") throw malformed();
  checkSize(Buffer.byteLength(html), maxBytes);
  const meta64 = metaMarker.exec(html)?.[1];
  const binary64 = binaryMarker.exec(html)?.[1];
  if (!meta64 || !binary64) throw malformed();
  const binary = decodeBase64(binary64, maxBytes);
  const metadata = decodeBase64(meta64, maxBytes - binary.byteLength);
  let meta;
  try {
    meta = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(metadata));
  } catch {
    throw malformed();
  }
  if (!isObject(meta)) throw malformed();
  return { meta, binary: Uint8Array.from(binary) };
}

const svgMarkup = /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>|<(?:[^<>"']|"[^"]*"|'[^']*')*>/g;
const svgTag = /^<(\/?)([:_\p{L}][:_\p{L}\p{N}.\p{M}-]*)([\s\S]*?)>$/u;

export function validateSafeSvg(svgText, { maxBytes = DEFAULT_MAX_PAYLOAD_BYTES } = {}) {
  if (typeof svgText !== "string") throw malformed();
  checkSize(Buffer.byteLength(svgText), maxBytes);
  const open = [];
  let cursor = 0;
  let hasRoot = false;
  const checkText = text => {
    if (text.includes("<") || (!open.length && text.trim())) throw malformed();
  };
  for (const match of svgText.matchAll(svgMarkup)) {
    const [tag] = match;
    checkText(svgText.slice(cursor, match.index));
    cursor = match.index + tag.length;
    if (tag.startsWith("<!--") && tag.endsWith("-->")) continue;
    if (tag.startsWith("<![CDATA[") && tag.endsWith("]]>")) {
      if (!open.length) throw malformed();
      continue;
    }
    const expanded = tag.replace(/&#(x[\da-f]+|\d+);|&colon;/gi, (_, body) => {
      if (!body) return ":";
      const code = body[0].toLowerCase() === "x" ? parseInt(body.slice(1), 16) : Number(body);
      return code <= 0x10ffff ? String.fromCodePoint(code) : "";
    });
    if (/<(?:[\w.-]+:)?(?:script|foreignObject)\b|<!DOCTYPE\b|<!ENTITY\b|\s(?:[\w.-]+:)?on[a-z]+\s*=/i.test(expanded) ||
        /javascript\s*:/i.test(expanded.replace(/[\t\r\n]/g, ""))) {
      throw new TransferError("UNSAFE_MARKUP");
    }
    if (tag.startsWith("<?") && tag.endsWith("?>")) continue;
    const element = svgTag.exec(tag);
    if (!element) throw malformed();
    const [, closing, name, rest] = element;
    if (closing) {
      if (rest.trim() || open.pop() !== name) throw malformed();
    } else {
      if (!open.length) {
        if (hasRoot || name !== "svg") throw malformed();
        hasRoot = true;
      }
      if (!tag.endsWith("/>")) open.push(name);
    }
  }
  checkText(svgText.slice(cursor));
  if (!hasRoot || open.length) throw malformed();
  return svgText;
}

function checkNode(node) {
  if (!isObject(node) || typeof node.id !== "string" || !node.id ||
      !Number.isFinite(node.x) || !Number.isFinite(node.y)) throw malformed();
  for (const key of ["childIds", "dependencyIds", "dependencies"]) {
    if (node[key] !== undefined && (!Array.isArray(node[key]) ||
        node[key].some(id => typeof id !== "string"))) throw malformed();
  }
}

export function planPastePlacement({
  nodes, sourcePageId, targetPageId, existingNodes = [], pasteInPlace = false,
  offset = { x: 16, y: 16 }, nextId,
}) {
  if (!Array.isArray(nodes)) throw malformed();
  const samePage = sourcePageId === targetPageId;
  const occupied = new Set(existingNodes.filter(node => node.pageId == null || node.pageId === targetPageId)
    .map(({ x, y }) => JSON.stringify([x, y])));
  let move = false;
  const ids = new Map();
  const reserved = new Set(existingNodes.map(node => node.id));
  for (const node of nodes) {
    checkNode(node);
    if (ids.has(node.id)) throw malformed();
    if (!pasteInPlace && samePage && occupied.has(JSON.stringify([node.x, node.y]))) move = true;
    const id = nextId();
    if (typeof id !== "string" || !id || reserved.has(id)) throw malformed();
    ids.set(node.id, id);
    reserved.add(id);
  }
  const remap = id => ids.get(id) ?? id;
  return nodes.map(node => {
    const placed = {
      ...node, id: remap(node.id), pageId: targetPageId,
      x: move ? node.x + offset.x : node.x, y: move ? node.y + offset.y : node.y,
    };
    if (!Number.isFinite(placed.x) || !Number.isFinite(placed.y)) throw malformed();
    if ("parentId" in node) {
      placed.parentId = sourcePageId != null && targetPageId != null && node.parentId === sourcePageId
        ? targetPageId : remap(node.parentId);
    }
    for (const key of ["childIds", "dependencyIds", "dependencies"]) {
      if (node[key] !== undefined) placed[key] = node[key].map(remap);
    }
    return placed;
  });
}

export class TransferSession {
  constructor({ provider, handleStore, maxBytes = DEFAULT_MAX_PAYLOAD_BYTES, allowPartialOnError = false }) {
    this.provider = provider;
    this.handleStore = handleStore ?? new BinaryHandleStore({ maxBytes });
    this.maxBytes = maxBytes;
    this.allowPartialOnError = allowPartialOnError;
  }

  #ensureLive() {
    if (this.handleStore.disposed) throw new TransferError("HANDLE_RELEASED");
  }

  #asset(file, owned) {
    if (!isObject(file)) throw malformed();
    checkBytes(file.bytes, this.maxBytes);
    const asset = this.handleStore.acquire(file.bytes, file);
    owned.push(asset.handleId);
    return asset;
  }

  #place(targetDoc, targetPageId, sourcePageId, nodes, pasteInPlace) {
    return planPastePlacement({
      nodes, sourcePageId, targetPageId, pasteInPlace,
      existingNodes: targetDoc.nodes, nextId: () => targetDoc.nextId(),
    });
  }

  async #payload(flavor) {
    // The host returns raw HTML/SVG/text, image {bytes, mimeType, name}, file arrays,
    // or a normalized {sourcePageId, nodes} batch (binary assets live on each node).
    const data = await this.provider.readFlavor(flavor);
    this.#ensureLive();
    switch (flavor) {
      case "figma-html": {
        const envelope = decodeFigmaHtmlPayload(data, this);
        if (typeof this.provider.decodeFigma !== "function") throw new TransferError("UNSUPPORTED_FLAVOR");
        return this.provider.decodeFigma(envelope);
      }
      case "svg": return { nodes: [{ id: "svg", x: 0, y: 0, kind: "svg", svg: validateSafeSvg(data, this) }] };
      case "text":
        if (typeof data !== "string") throw malformed();
        checkSize(Buffer.byteLength(data), this.maxBytes);
        return { nodes: data ? [{ id: "text", x: 0, y: 0, kind: "text", text: data }] : [] };
      case "image": return { nodes: [{ id: "image", x: 0, y: 0, kind: "image", assets: [data] }] };
      default: return data;
    }
  }

  #release(owned) {
    if (!this.handleStore.disposed) {
      for (const id of owned) this.handleStore.release(id);
    }
  }

  async paste({ targetDoc, targetPageId, pasteInPlace = false, focusTarget = null }) {
    if (shouldBypassCanvasTransfer(focusTarget)) return { bypassed: true, inserted: [] };
    this.#ensureLive();
    if (!await this.provider.requestPermission("read")) throw new TransferError("PERMISSION_DENIED");
    this.#ensureLive();
    const offers = await this.provider.readFlavors();
    this.#ensureLive();
    const flavor = negotiateClipboardFlavor(offers, { platform: this.provider.platform });
    if (!flavor) throw new TransferError("UNSUPPORTED_FLAVOR");
    const payload = await this.#payload(flavor);
    this.#ensureLive();
    if (flavor === "files") {
      return { bypassed: false, flavor, ...this.dropFiles({ targetDoc, targetPageId, files: payload }) };
    }
    if (!isObject(payload) || !Array.isArray(payload.nodes)) throw malformed();
    const owned = [], nodes = [], ids = new Set();
    let deduplicatedAssets = 0;
    try {
      for (const node of payload.nodes) {
        checkNode(node);
        if (ids.has(node.id)) throw malformed();
        ids.add(node.id);
        const { assets, ...fields } = node;
        if (assets === undefined) {
          nodes.push(fields);
        } else {
          if (!Array.isArray(assets)) throw malformed();
          const handles = assets.map(file => this.#asset(file, owned));
          deduplicatedAssets += handles.filter(asset => asset.deduplicated).length;
          nodes.push({ ...fields, assets: handles });
        }
      }
    } catch (error) {
      this.#release(owned);
      if (this.allowPartialOnError && nodes.length) {
        const partial = nodes.map(({ assets, ...node }) => node);
        targetDoc.commitBatch("Paste", this.#place(targetDoc, targetPageId, payload.sourcePageId, partial, pasteInPlace));
      }
      throw error;
    }
    try {
      const inserted = this.#place(targetDoc, targetPageId, payload.sourcePageId, nodes, pasteInPlace);
      const undoGroupId = inserted.length ? targetDoc.commitBatch("Paste", inserted) : null;
      return { bypassed: false, flavor, inserted, undoGroupId, deduplicatedAssets };
    } catch (error) {
      this.#release(owned);
      throw error;
    }
  }

  dropFiles({ targetDoc, targetPageId, files }) {
    this.#ensureLive();
    if (!Array.isArray(files)) throw malformed();
    const owned = [], nodes = [], seen = new Set();
    let deduplicatedAssets = 0;
    try {
      for (const file of files) {
        const asset = this.#asset(file, owned);
        if (seen.has(asset.digest)) {
          this.handleStore.release(owned.pop());
          deduplicatedAssets++;
          continue;
        }
        if (asset.deduplicated) deduplicatedAssets++;
        seen.add(asset.digest);
        nodes.push({
          id: asset.handleId, kind: "file", name: file.name ?? "", x: 0, y: 0, assets: [asset],
        });
      }
      const inserted = this.#place(targetDoc, targetPageId, undefined, nodes, true);
      const undoGroupId = inserted.length ? targetDoc.commitBatch("Drop files", inserted) : null;
      return { inserted, undoGroupId, deduplicatedAssets };
    } catch (error) {
      this.#release(owned);
      throw error;
    }
  }
}
