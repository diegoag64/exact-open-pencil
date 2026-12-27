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

export function normalizeFigmaHtml(html) {
  return html.replace(/(\bdata-(?:metadata|buffer)\s*=\s*)(["'])&lt;!--(\((?:figmeta|figma)\)[^"']*?)--&gt;\2/g,
    (_, attribute, quote, data) => attribute + quote + "<!--" + data + "-->" + quote);
}

export function negotiateClipboardFlavor(availableFlavors, { platform = "macos" } = {}) {
  const available = new Set();
  for (const entry of availableFlavors) {
    const type = typeof entry === "string" ? entry : entry?.type;
    if (typeof type !== "string") continue;
    const normalized = type.trim().toLowerCase();
    if (normalized === "text/html") {
      if (typeof entry.data === "string") {
        const html = normalizeFigmaHtml(entry.data);
        if (metaMarker.test(html) && binaryMarker.test(html)) available.add("figma-html");
      }
    } else {
      available.add(mimeFlavors.get(normalized) ?? normalized);
    }
  }
  return TRANSFER_FLAVORS.find(flavor =>
    available.has(flavor) && (flavor !== "sketch-macos" || platform === "macos")) ?? null;
}

export function checkSize(byteLength, maxBytes) {
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 0) throw new RangeError("Invalid transfer size limit");
  if (byteLength > maxBytes) throw new TransferError("PAYLOAD_TOO_LARGE");
}

export function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function malformed() {
  return new TransferError("MALFORMED_PAYLOAD");
}

export function encodeFigmaHtmlPayload({ meta, binary }) {
  if (!isObject(meta) || !(binary instanceof Uint8Array) || !binary.byteLength) throw malformed();
  let metadata;
  try {
    metadata = encodeBase64(new TextEncoder().encode(JSON.stringify(meta)));
  } catch {
    throw malformed();
  }
  return "<!--(figmeta)" + metadata + "(/figmeta)--><!--(figma)" +
    encodeBase64(binary) + "(/figma)-->";
}

export function wrapFigmaClipboardHtml(payload) {
  return "<meta charset='utf-8'><span data-metadata=\"" +
    encodeFigmaHtmlPayload(payload).replace("--><!--", "-->\"></span><span data-buffer=\"<!--") +
    "\"></span>";
}

export function encodeBase64(bytes) {
  if (bytes.toBase64) return bytes.toBase64();
  let binary = "";
  for (let i = 0; i < bytes.length; i += 32768)
    binary += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return btoa(binary);
}

export function decodeBase64(value, maxBytes) {
  if (typeof value !== "string" || value.length % 4 || /[^A-Za-z0-9+/=]/.test(value)) throw malformed();
  const padding = value.endsWith("==") ? 2 : value.endsWith("=") ? 1 : 0;
  const firstPad = value.indexOf("=");
  if (firstPad !== -1 && firstPad !== value.length - padding) throw malformed();
  checkSize(value.length / 4 * 3 - padding, maxBytes);
  const decoded = Uint8Array.fromBase64 ? Uint8Array.fromBase64(value) : Uint8Array.from(atob(value), c => c.charCodeAt(0));
  if (encodeBase64(decoded) !== value) throw malformed();
  return decoded;
}

export function decodeFigmaHtmlPayload(html, { maxBytes = DEFAULT_MAX_PAYLOAD_BYTES } = {}) {
  if (typeof html !== "string") throw malformed();
  checkSize(new TextEncoder().encode(html).byteLength, maxBytes);
  html = normalizeFigmaHtml(html);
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
  return { meta, binary };
}

const svgMarkup = /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>|<(?:[^<>"']|"[^"]*"|'[^']*')*>/g;
const svgTag = /^<(\/?)([:_\p{L}][:_\p{L}\p{N}.\p{M}-]*)([\s\S]*?)>$/u;

export function validateSafeSvg(svgText, { maxBytes = DEFAULT_MAX_PAYLOAD_BYTES } = {}) {
  if (typeof svgText !== "string") throw malformed();
  checkSize(new TextEncoder().encode(svgText).byteLength, maxBytes);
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
