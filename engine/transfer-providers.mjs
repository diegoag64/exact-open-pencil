import {
  DEFAULT_MAX_PAYLOAD_BYTES, TransferError, checkSize, decodeBase64, encodeBase64,
  isObject, malformed, negotiateClipboardFlavor, normalizeFigmaHtml, validateSafeSvg, wrapFigmaClipboardHtml,
} from "./transfer-format.mjs";

const htmlType = "text/html", textType = "text/plain", svgType = "image/svg+xml";
const styleType = "application/x-openpencil-style";
const images = ["png", "jpeg", "webp", "gif", "avif"].map(ext => "image/" + ext);
const webTypes = new Set([htmlType, textType, svgType, styleType, ...images]);
const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder("utf-8", { fatal: true });
const marker = { format: "exact-open-pencil-transfer", version: 1 };
const denied = error => ["NotAllowedError", "SecurityError"].includes(error?.name);

function parseDocument(data) {
  try { return JSON.parse(typeof data === "string" ? data : textDecoder.decode(data)); }
  catch { throw malformed(); }
}

function checkedText(data, maxBytes) {
  if (typeof data === "string") {
    checkSize(textEncoder.encode(data).byteLength, maxBytes);
    return data;
  }
  if (!(data instanceof Uint8Array)) throw malformed();
  checkSize(data.byteLength, maxBytes);
  try { return textDecoder.decode(data); }
  catch { throw malformed(); }
}

function mapDocument(document, mapAsset) {
  if (!isObject(document) || !Array.isArray(document.nodes) ||
      (document.sourcePageId !== undefined && typeof document.sourcePageId !== "string") ||
      (document.sourceDocId != null && typeof document.sourceDocId !== "string")) throw malformed();
  const nodes = document.nodes.map(node => {
    if (!isObject(node) || (node.assets !== undefined && !Array.isArray(node.assets))) throw malformed();
    return node.assets === undefined ? node : { ...node, assets: node.assets.map(mapAsset) };
  });
  const result = { sourcePageId: document.sourcePageId, nodes };
  if (document.sourceDocId != null) result.sourceDocId = document.sourceDocId;
  return result;
}

export function encodeTransferDocument(document, { handleStore, maxBytes = DEFAULT_MAX_PAYLOAD_BYTES } = {}) {
  let total = 0;
  const payload = mapDocument(document, asset => {
    if (!isObject(asset)) throw malformed();
    const bytes = asset.bytes ?? handleStore?.read(asset.handleId);
    if (!(bytes instanceof Uint8Array)) throw malformed();
    checkSize(total += bytes.byteLength, maxBytes);
    return { name: asset.name, mimeType: asset.mimeType, data: encodeBase64(bytes) };
  });
  const binary = textEncoder.encode(JSON.stringify(payload));
  checkSize(binary.byteLength, maxBytes);
  return checkedText(wrapFigmaClipboardHtml({ meta: marker, binary }), maxBytes);
}

export function decodeTransferDocument({ meta, binary }, { maxBytes = DEFAULT_MAX_PAYLOAD_BYTES } = {}) {
  if (meta?.format !== marker.format || meta.version !== marker.version) throw new TransferError("UNSUPPORTED_FLAVOR");
  if (!(binary instanceof Uint8Array)) throw malformed();
  checkSize(binary.byteLength, maxBytes);
  let remaining = maxBytes;
  const document = mapDocument(parseDocument(binary), asset => {
    if (!isObject(asset) || (asset.name !== undefined && typeof asset.name !== "string") ||
        (asset.mimeType !== undefined && typeof asset.mimeType !== "string")) throw malformed();
    const bytes = decodeBase64(asset.data, remaining);
    remaining -= bytes.byteLength;
    if (asset.mimeType === svgType) validateSafeSvg(checkedText(bytes, maxBytes), { maxBytes });
    return { name: asset.name, mimeType: asset.mimeType, bytes };
  });
  for (const node of document.nodes) {
    if (node.svg !== undefined) validateSafeSvg(node.svg, { maxBytes });
  }
  return document;
}

function ensureActive(signal) {
  if (signal?.aborted) throw new TransferError("CANCELLED");
}

async function interruptible(signal, read) {
  ensureActive(signal);
  let cancel;
  const aborted = signal && new Promise((_, reject) => {
    cancel = () => reject(new TransferError("CANCELLED"));
    signal.addEventListener("abort", cancel, { once: true });
  });
  try {
    const result = await (aborted ? Promise.race([aborted, new Promise(resolve => resolve(read()))]) : read());
    ensureActive(signal);
    return result;
  } catch (error) {
    if (denied(error)) throw new TransferError("PERMISSION_DENIED");
    throw error;
  } finally {
    if (cancel) signal.removeEventListener("abort", cancel);
  }
}

function blobBytes(blob, maxBytes, signal) {
  checkSize(blob.size, maxBytes);
  return interruptible(signal, async () => {
    const bytes = new Uint8Array(await blob.arrayBuffer());
    checkSize(bytes.byteLength, maxBytes);
    return bytes;
  });
}

export function eventFiles(dataTransfer) {
  const files = Array.from(dataTransfer.files ?? []);
  return files.length ? files : Array.from(dataTransfer.items ?? [])
    .filter(item => item.kind === "file").map(item => item.getAsFile()).filter(Boolean);
}

export function captureWebTransfer(dataTransfer) {
  if (!dataTransfer) return;
  return {
    text: Object.fromEntries(Array.from(dataTransfer.types ?? [])
      .filter(type => webTypes.has(type)).map(type => [type, dataTransfer.getData(type)])),
    files: eventFiles(dataTransfer),
  };
}

export function restoreWebTransfer({ text, files }) {
  return { types: Object.keys(text), getData: type => text[type], files };
}

export async function readWebTransfer(clipboard = navigator.clipboard) {
  if (!clipboard?.read && !clipboard?.readText) throw new TransferError("PERMISSION_DENIED");
  if (!clipboard.read) {
    const value = await interruptible(undefined, () => clipboard.readText());
    return { text: { [textType]: checkedText(value, DEFAULT_MAX_PAYLOAD_BYTES) }, files: [] };
  }
  const text = {}, files = [];
  let remaining = DEFAULT_MAX_PAYLOAD_BYTES;
  await interruptible(undefined, async () => {
    const items = await clipboard.read({ unsanitized: [htmlType] });
    for (const item of items) {
      for (const rawType of item.types) {
        const type = rawType === "web " + styleType ? styleType : rawType;
        if (!webTypes.has(type) || Object.hasOwn(text, type)) continue;
        const blob = await item.getType(rawType);
        checkSize(blob.size, remaining);
        remaining -= blob.size;
        if (images.includes(type)) files.push(new File([blob], "", { type }));
        else text[type] = await blob.text();
      }
    }
  });
  return { text, files };
}

export function writeWebSelection(representations, clipboard = navigator.clipboard) {
  if (!clipboard?.write || !globalThis.ClipboardItem) throw new TransferError("PERMISSION_DENIED");
  const contents = Object.fromEntries([[htmlType, "figmaHtml"], [textType, "plainText"]].map(([type, key]) => {
    const blob = representations.then(data => new Blob([checkedText(data[key], DEFAULT_MAX_PAYLOAD_BYTES)], { type }));
    blob.catch(() => {});
    return [type, blob];
  }));
  return clipboard.write([new ClipboardItem(contents)]);
}

function eventContents(dataTransfer) {
  const entries = [];
  for (const type of dataTransfer.types ?? []) {
    if (webTypes.has(type)) {
      const text = dataTransfer.getData(type);
      entries.push({ type, read: () => text });
    }
  }
  const files = eventFiles(dataTransfer);
  if (files.length === 1 && [svgType, ...images].includes(files[0].type)) {
    const [blob] = files;
    entries.push({ type: blob.type, blob });
  }
  if (files.length) entries.push({ type: "files", files });
  return entries;
}

async function makeOffers(entries, maxBytes, signal) {
  return Promise.all(entries.map(async entry => {
    if (entry.type !== htmlType) return entry;
    const data = checkedText(await interruptible(signal, () => entry.read(maxBytes, signal)), maxBytes);
    const type = /<!--\((figmeta|figma)\)/.test(normalizeFigmaHtml(data)) ? "figma-html" : htmlType;
    return { ...entry, type, data };
  }));
}

async function readFiles(files, maxBytes, signal) {
  ensureActive(signal);
  let remaining = maxBytes;
  const payload = [];
  for (const file of files) {
    const bytes = await blobBytes(file, remaining, signal);
    remaining -= bytes.byteLength;
    const mimeType = file.type || "application/octet-stream", name = file.name ?? "";
    if (mimeType === svgType || /\.svgz?$/i.test(name)) validateSafeSvg(checkedText(bytes, maxBytes), { maxBytes });
    payload.push({ name, mimeType, bytes });
  }
  return payload;
}

class HostTransferProvider {
  constructor({ maxBytes = DEFAULT_MAX_PAYLOAD_BYTES, decodeFigma } = {}) {
    checkSize(0, maxBytes);
    this.maxBytes = maxBytes;
    this.decodeForeignFigma = decodeFigma;
  }

  decodeFigma(envelope, { signal, maxBytes = this.maxBytes, pasteInPlace = false,
      decodeForeignFigma = this.decodeForeignFigma } = {}) {
    ensureActive(signal);
    maxBytes = Math.min(this.maxBytes, maxBytes);
    if (envelope.meta?.format !== marker.format && decodeForeignFigma) {
      return interruptible(signal, () => decodeForeignFigma(envelope, { signal, maxBytes, pasteInPlace }));
    }
    return decodeTransferDocument(envelope, { maxBytes });
  }

  async readFlavor(flavor, { offers, signal } = {}) {
    ensureActive(signal);
    const entry = (offers ?? await this.readFlavors({ signal }))
      .find(offer => negotiateClipboardFlavor([offer], this) === flavor);
    if (!entry) throw new TransferError("UNSUPPORTED_FLAVOR");
    if (flavor === "figma-html") return entry.data;
    if (entry.files) return readFiles(entry.files, this.maxBytes, signal);
    const data = entry.blob ? await blobBytes(entry.blob, this.maxBytes, signal) :
      await interruptible(signal, () => entry.read(this.maxBytes, signal));
    if (flavor === "image") {
      if (!(data instanceof Uint8Array)) throw malformed();
      checkSize(data.byteLength, this.maxBytes);
      return { bytes: data, mimeType: entry.type, name: entry.blob?.name ?? "" };
    }
    if (flavor === "styles") return parseDocument(checkedText(data, this.maxBytes));
    if (flavor === "svg" || flavor === "text") return checkedText(data, this.maxBytes);
    return data;
  }
}

export class BrowserTransferProvider extends HostTransferProvider {
  platform = "web";

  constructor({ clipboard = globalThis.navigator?.clipboard, dataTransfer, clipboardData, ...options } = {}) {
    super(options);
    this.clipboard = clipboard;
    const eventTransfer = clipboardData ?? dataTransfer;
    this.eventEntries = eventTransfer ? eventContents(eventTransfer) : null;
  }

  requestPermission(kind) {
    return kind === "read" ? Boolean(this.eventEntries || this.clipboard?.read || this.clipboard?.readText) :
      kind === "write" && Boolean(this.clipboard?.write);
  }

  withClipboardData(clipboardData) {
    return new BrowserTransferProvider({
      clipboardData, clipboard: this.clipboard, maxBytes: this.maxBytes, decodeFigma: this.decodeForeignFigma,
    });
  }

  async readFlavors({ signal } = {}) {
    ensureActive(signal);
    if (this.eventEntries) return makeOffers(this.eventEntries, this.maxBytes, signal);
    if (!this.requestPermission("read")) throw new TransferError("PERMISSION_DENIED");
    if (!this.clipboard.read) {
      const data = checkedText(await interruptible(signal, () => this.clipboard.readText()), this.maxBytes);
      return [{ type: textType, read: () => data }];
    }
    const items = await interruptible(signal, () => this.clipboard.read({ unsanitized: [htmlType] }));
    const entries = items.flatMap(item => item.types.flatMap(rawType => {
      const type = rawType === "web " + styleType ? styleType : rawType;
      if (!webTypes.has(type)) return [];
      return [{ type, read: async (maxBytes, signal) => blobBytes(await item.getType(rawType), maxBytes, signal) }];
    }));
    return makeOffers(entries, this.maxBytes, signal);
  }

  async writeTransfer({ figmaHtml, plainText }, { signal } = {}) {
    if (!this.requestPermission("write")) throw new TransferError("PERMISSION_DENIED");
    const representations = transferRepresentations(figmaHtml, plainText, this.maxBytes);
    if (!representations.length) return;
    const contents = Object.fromEntries(representations.map(([type, value]) => [type, new Blob([value], { type })]));
    await interruptible(signal, () => this.clipboard.write([new ClipboardItem(contents)]));
  }

  extractDropFiles(dataTransfer, { signal } = {}) {
    return readFiles(eventFiles(dataTransfer), this.maxBytes, signal);
  }
}

const macTypes = new Map([
  ["public.html", htmlType], ["com.bohemiancoding.sketch.v3", "sketch-macos"],
  ["com.bohemiancoding.sketch.v2", "sketch-macos"], ["public.svg-image", svgType],
  ...images.map(type => ["public." + type.split("/")[1], type]),
  ["com.compuserve.gif", "image/gif"], ["org.webmproject.webp", "image/webp"],
  ["public.file-url", "files"], ["public.utf8-plain-text", textType],
  [styleType, styleType],
]);

function transferRepresentations(figmaHtml, plainText, maxBytes) {
  return [[htmlType, figmaHtml], [textType, plainText]].filter(([, value]) => value !== undefined)
    .map(([type, value]) => [type, checkedText(value, maxBytes)]);
}

export class MacOSTransferProvider extends HostTransferProvider {
  platform = "macos";

  constructor({ pasteboard, decodeSketch, ...options } = {}) {
    super(options);
    this.pasteboard = pasteboard;
    this.decodeSketch = decodeSketch;
  }

  async requestPermission(kind, { signal } = {}) {
    if (kind !== "read" && kind !== "write") return false;
    if (!this.pasteboard?.[kind === "read" ? "readTypes" : "write"]) return false;
    return this.pasteboard.requestPermission ?
      interruptible(signal, () => this.pasteboard.requestPermission(kind)) : true;
  }

  async readFlavors({ signal } = {}) {
    const { types, changeCount } = await interruptible(signal, () => this.pasteboard.readTypes({ signal }));
    const entries = types.flatMap(uti => {
      const type = macTypes.get(uti);
      if (!type || (type === "files" && !this.pasteboard.readFiles)) return [];
      if (type === "sketch-macos" && typeof this.decodeSketch !== "function") return [];
      const read = (maxBytes, signal) => {
        const options = { maxBytes, signal, changeCount };
        return type === "files" ? this.pasteboard.readFiles(options) : this.pasteboard.read(uti, options);
      };
      return [{ type, read }];
    });
    return makeOffers(entries, this.maxBytes, signal);
  }

  async readFlavor(flavor, options) {
    const data = await super.readFlavor(flavor, options);
    if (flavor === "sketch-macos") {
      if (!(data instanceof Uint8Array)) throw malformed();
      checkSize(data.byteLength, this.maxBytes);
      if (!this.decodeSketch) throw new TransferError("UNSUPPORTED_FLAVOR");
      const { signal } = options ?? {};
      return interruptible(signal, () => this.decodeSketch(data, { signal }));
    }
    if (flavor === "files") {
      if (!Array.isArray(data)) throw malformed();
      let total = 0;
      for (const file of data) {
        if (!isObject(file) || !(file.bytes instanceof Uint8Array)) throw malformed();
        const { name, mimeType, bytes } = file;
        checkSize(total += bytes.byteLength, this.maxBytes);
        if (mimeType === svgType || /\.svgz?$/i.test(name)) validateSafeSvg(checkedText(bytes, this.maxBytes), this);
      }
    }
    return data;
  }

  async writeTransfer({ figmaHtml, plainText }, { signal } = {}) {
    if (!await this.requestPermission("write", { signal })) throw new TransferError("PERMISSION_DENIED");
    const entries = transferRepresentations(figmaHtml, plainText, this.maxBytes);
    if (!entries.length) return;
    const types = { [htmlType]: "public.html", [textType]: "public.utf8-plain-text" };
    await interruptible(signal, () => this.pasteboard.write(
      Object.fromEntries(entries.map(([type, value]) => [types[type], textEncoder.encode(value)])),
      { signal, maxBytes: this.maxBytes },
    ));
  }
}
