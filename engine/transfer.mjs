import {
  DEFAULT_MAX_PAYLOAD_BYTES, TransferError, checkSize, decodeFigmaHtmlPayload, isObject,
  malformed, negotiateClipboardFlavor, validateSafeSvg,
} from "./transfer-format.mjs";

export {
  DEFAULT_MAX_PAYLOAD_BYTES, TRANSFER_FLAVORS, TransferError, decodeFigmaHtmlPayload,
  encodeFigmaHtmlPayload, negotiateClipboardFlavor, validateSafeSvg,
} from "./transfer-format.mjs";

export function shouldBypassCanvasTransfer(target) {
  return Boolean(target && (target.isNativeField || target.isContentEditable ||
    ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName?.toUpperCase())));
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

  async acquire(bytes, { mimeType = "application/octet-stream", name = "", signal } = {}, commit) {
    const ensureActive = () => {
      if (signal?.aborted) throw new TransferError("CANCELLED");
      if (this.#disposed) throw new TransferError("HANDLE_RELEASED");
    };
    ensureActive();
    checkBytes(bytes, this.#maxBytes);
    const snapshot = Uint8Array.from(bytes);
    const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", snapshot));
    const digest = Array.from(hash, byte => byte.toString(16).padStart(2, "0")).join("");
    ensureActive();
    const existingId = this.#byDigest.get(digest);
    const deduplicated = existingId !== undefined;
    const handleId = existingId ?? "handle:" + (this.#next + 1);
    const asset = { handleId, digest, byteLength: snapshot.byteLength, mimeType, deduplicated };
    let record;
    if (deduplicated) {
      record = this.#handles.get(handleId);
      record.refCount++;
    } else {
      this.#next++;
      this.#byDigest.set(digest, handleId);
      record = { bytes: snapshot, digest, name, refCount: 1, published: false };
      this.#handles.set(handleId, record);
    }
    try {
      if (commit) await commit(asset);
      record.published = true;
    } catch (error) {
      if (this.#handles.get(handleId) === record && --record.refCount === 0) {
        this.#retire(handleId, record);
        if (!record.published) this.#handles.delete(handleId);
      }
      throw error;
    }
    return asset;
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

function checkNode(node) {
  if (!isObject(node) || typeof node.id !== "string" || !node.id ||
      !Number.isFinite(node.x) || !Number.isFinite(node.y)) throw malformed();
  for (const key of ["childIds", "dependencyIds", "dependencies"]) {
    if (node[key] !== undefined && (!Array.isArray(node[key]) ||
        node[key].some(id => typeof id !== "string"))) throw malformed();
  }
}

function occupiedPagePositions(nodes, pageId) {
  const byId = new Map(nodes.filter(node => node.id !== pageId).map(node => [node.id, node]));
  const occupied = new Set();
  for (const node of byId.values()) {
    let { x, y, pageId: ownerPage } = node;
    const seen = new Set([node.id]);
    let root = node;
    let parent = byId.get(root.parentId);
    while (parent && !seen.has(parent.id)) {
      seen.add(parent.id);
      x += parent.x;
      y += parent.y;
      ownerPage ??= parent.pageId;
      root = parent;
      parent = byId.get(root.parentId);
    }
    if (ownerPage != null ? ownerPage !== pageId :
      pageId != null && root.parentId != null && root.parentId !== pageId) continue;
    if (!parent && Number.isFinite(x) && Number.isFinite(y)) occupied.add(JSON.stringify([x, y]));
  }
  return occupied;
}

export function planPastePlacement({
  nodes, sourcePageId, targetPageId, sourceDocId, targetDocId, existingNodes = [], pasteInPlace = false,
  offset = { x: 16, y: 16 }, nextId, deriveId,
}) {
  if (!Array.isArray(nodes)) throw malformed();
  const samePage = sourcePageId === targetPageId &&
    (sourceDocId == null || targetDocId == null || sourceDocId === targetDocId);
  const occupied = !pasteInPlace && samePage ? occupiedPagePositions(existingNodes, targetPageId) : new Set();
  const ids = new Map();
  const reserved = new Set(existingNodes.map(node => node.id));
  for (const node of nodes) {
    checkNode(node);
    if (ids.has(node.id)) throw malformed();
    const id = nextId();
    if (typeof id !== "string" || !id || reserved.has(id)) throw malformed();
    ids.set(node.id, id);
    reserved.add(id);
  }
  const allocated = id => ids.get(id);
  if (deriveId) {
    const derived = nodes.map(node => deriveId(node.id, allocated));
    for (let i = 0; i < nodes.length; i++) {
      const id = derived[i];
      if (id === undefined) continue;
      if (typeof id !== "string" || !id || reserved.has(id)) throw malformed();
      ids.set(nodes[i].id, id);
      reserved.add(id);
    }
  }
  const movableRoot = node => !node.dependencyOnly && !ids.has(node.parentId);
  const move = nodes.some(node =>
    movableRoot(node) && occupied.has(JSON.stringify([node.x, node.y])));
  const remap = id => ids.get(id) ?? id;
  return nodes.map(node => {
    const moveRoot = move && movableRoot(node);
    const placed = {
      ...node, id: remap(node.id), pageId: targetPageId,
      x: moveRoot ? node.x + offset.x : node.x, y: moveRoot ? node.y + offset.y : node.y,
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

// A format-specific decoder can finish placement before ID remapping.
export const placementApplied = Symbol("placementApplied");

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

  async #asset(file, owned) {
    if (!isObject(file)) throw malformed();
    checkBytes(file.bytes, this.maxBytes);
    const asset = await this.handleStore.acquire(file.bytes, file);
    owned.push(asset.handleId);
    return asset;
  }

  #place(targetDoc, targetPageId, { sourcePageId, sourceDocId, nodes }, pasteInPlace) {
    return planPastePlacement({
      nodes, sourcePageId, targetPageId, sourceDocId, targetDocId: targetDoc.id, pasteInPlace,
      existingNodes: targetDoc.nodes, nextId: () => targetDoc.nextId(), deriveId: targetDoc.deriveId,
    });
  }

  async #payload(flavor, offers, signal, targetDoc, pasteInPlace) {
    // The host returns raw HTML/SVG/text, image {bytes, mimeType, name}, file arrays,
    // or a normalized {sourcePageId, nodes} batch (binary assets live on each node).
    const data = await this.provider.readFlavor(flavor, { offers, signal });
    this.#ensureLive();
    switch (flavor) {
      case "figma-html": {
        const envelope = decodeFigmaHtmlPayload(data, this);
        if (typeof this.provider.decodeFigma !== "function") throw new TransferError("UNSUPPORTED_FLAVOR");
        return this.provider.decodeFigma(envelope, {
          signal, maxBytes: this.maxBytes, pasteInPlace, decodeForeignFigma: targetDoc.decodeClipboard,
        });
      }
      case "svg": return { nodes: [{ id: "svg", x: 0, y: 0, kind: "svg", svg: validateSafeSvg(data, this) }] };
      case "text":
        if (typeof data !== "string") throw malformed();
        checkSize(new TextEncoder().encode(data).byteLength, this.maxBytes);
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

  async paste({ targetDoc, targetPageId, pasteInPlace = false, focusTarget = null, signal }) {
    if (shouldBypassCanvasTransfer(focusTarget)) return { bypassed: true, inserted: [] };
    const ensureActive = () => {
      if (signal?.aborted) throw new TransferError("CANCELLED");
      this.#ensureLive();
    };
    ensureActive();
    if (!await this.provider.requestPermission("read", { signal })) throw new TransferError("PERMISSION_DENIED");
    ensureActive();
    const offers = await this.provider.readFlavors({ signal });
    ensureActive();
    const platform = { platform: this.provider.platform };
    let flavor = negotiateClipboardFlavor(offers, platform);
    if (!flavor) throw new TransferError("UNSUPPORTED_FLAVOR");
    let payload;
    try {
      payload = await this.#payload(flavor, offers, signal, targetDoc, pasteInPlace);
    } catch (error) {
      if (flavor !== "figma-html" || !(error instanceof TransferError) || error.code !== "UNSUPPORTED_FLAVOR") throw error;
      ensureActive();
      const otherOffers = offers.filter(offer => negotiateClipboardFlavor([offer], platform) !== "figma-html");
      flavor = negotiateClipboardFlavor(otherOffers, platform);
      if (!flavor) throw error;
      payload = await this.#payload(flavor, otherOffers, signal, targetDoc, pasteInPlace);
    }
    ensureActive();
    if (flavor === "files") {
      return { bypassed: false, flavor, ...await this.dropFiles({ targetDoc, targetPageId, files: payload, signal }) };
    }
    if (!isObject(payload) || !Array.isArray(payload.nodes)) throw malformed();
    pasteInPlace ||= payload[placementApplied] === true;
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
          const handles = [];
          for (const file of assets) {
            const handle = await this.#asset(file, owned);
            handles.push({ ...handle, name: file.name ?? "" });
            ensureActive();
          }
          deduplicatedAssets += handles.filter(asset => asset.deduplicated).length;
          nodes.push({ ...fields, assets: handles });
        }
      }
    } catch (error) {
      this.#release(owned);
      ensureActive();
      if (this.allowPartialOnError && nodes.length) {
        const partial = nodes.map(({ assets, ...node }) => node);
        await targetDoc.commitBatch("Paste", this.#place(targetDoc, targetPageId, { ...payload, nodes: partial }, pasteInPlace), payload);
      }
      throw error;
    }
    try {
      const inserted = this.#place(targetDoc, targetPageId, { ...payload, nodes }, pasteInPlace);
      const undoGroupId = inserted.length ? await targetDoc.commitBatch("Paste", inserted, payload) : null;
      return { bypassed: false, flavor, inserted, undoGroupId, deduplicatedAssets };
    } catch (error) {
      this.#release(owned);
      throw error;
    }
  }

  async dropFiles({ targetDoc, targetPageId, files, signal, point = { x: 0, y: 0 } }) {
    const ensureActive = () => {
      if (signal?.aborted) throw new TransferError("CANCELLED");
      this.#ensureLive();
    };
    ensureActive();
    if (!Array.isArray(files) || !Number.isFinite(point?.x) || !Number.isFinite(point?.y)) throw malformed();
    const owned = [], nodes = [], seen = new Set();
    let deduplicatedAssets = 0;
    try {
      for (const file of files) {
        if (file?.mimeType === "image/svg+xml" || /\.svgz?$/i.test(file?.name)) {
          checkBytes(file.bytes, this.maxBytes);
          validateSafeSvg(new TextDecoder().decode(file.bytes), this);
        }
        const asset = await this.#asset(file, owned);
        ensureActive();
        if (seen.has(asset.digest)) {
          this.handleStore.release(owned.pop());
          deduplicatedAssets++;
          continue;
        }
        if (asset.deduplicated) deduplicatedAssets++;
        seen.add(asset.digest);
        nodes.push({
          id: asset.handleId, kind: "file", name: file.name ?? "", x: point.x, y: point.y, assets: [asset],
        });
      }
      const inserted = this.#place(targetDoc, targetPageId, { nodes }, true);
      const undoGroupId = inserted.length ? await targetDoc.commitBatch("Drop files", inserted) : null;
      return { inserted, undoGroupId, deduplicatedAssets };
    } catch (error) {
      this.#release(owned);
      ensureActive();
      throw error;
    }
  }
}
