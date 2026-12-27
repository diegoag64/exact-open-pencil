export const EMBED_PROTOCOL_VERSION = 1;
export const EMBED_MODES = Object.freeze(["edit", "view"]);
export const EMBED_MESSAGE_TYPES = Object.freeze([
  "connect", "ready", "init", "open", "edit", "save", "export", "set-mode", "result", "error", "teardown",
]);

export function isEmbedOrigin(origin) {
  if (typeof origin !== "string" || !/^https?:\/\//.test(origin)) return false;
  try {
    return new URL(origin).origin === origin;
  } catch {
    return false;
  }
}

export function isTrustedFrameEvent(event, expectedOrigin, expectedSource) {
  return isEmbedOrigin(expectedOrigin) && expectedSource != null &&
    event?.origin === expectedOrigin && event.source === expectedSource;
}

const plainObject = value => value != null && typeof value === "object" &&
  [Object.prototype, null].includes(Object.getPrototypeOf(value));
const nonempty = value => typeof value === "string" && value.trim().length > 0;
const keys = (value, ...required) => plainObject(value) &&
  Reflect.ownKeys(value).length === required.length &&
  required.every(key => Object.hasOwn(value, key));
const binary = value => value instanceof Uint8Array && value.buffer instanceof ArrayBuffer;
const fileData = value =>
  (keys(value, "name", "type", "bytes") || keys(value, "name", "type", "bytes", "lastModified")) &&
  nonempty(value.name) && typeof value.type === "string" && binary(value.bytes) &&
  (!Object.hasOwn(value, "lastModified") || Number.isSafeInteger(value.lastModified));

function jsonValue(value, parents = new Set()) {
  if (value === null || typeof value === "string" || typeof value === "boolean" || Number.isFinite(value))
    return true;
  if (!(Array.isArray(value) || plainObject(value)) || parents.has(value)) return false;
  parents.add(value);
  const valid = Object.entries(value).every(([key, entry]) =>
    !/^(?:cloud|remote|s3|url|href|endpoint)/i.test(key) && jsonValue(entry, parents));
  parents.delete(value);
  return valid;
}

const requests = Object.freeze({
  init: payload => keys(payload, "mode") && EMBED_MODES.includes(payload.mode),
  open: payload => keys(payload, "file") && fileData(payload.file),
  edit: payload => keys(payload, "intent") && plainObject(payload.intent) &&
    Object.hasOwn(payload.intent, "kind") && nonempty(payload.intent.kind) && jsonValue(payload.intent),
  save: payload => keys(payload),
  export: payload => keys(payload, "format") && typeof payload.format === "string" &&
    /^[a-z0-9][a-z0-9.+-]*$/i.test(payload.format),
  "set-mode": payload => keys(payload, "mode") && EMBED_MODES.includes(payload.mode),
});

const requestType = method => typeof method === "string" && Object.hasOwn(requests, method);

function result(payload) {
  if (!plainObject(payload) || !requestType(payload.method)) return false;
  if (payload.method === "save") return keys(payload, "method", "file") && fileData(payload.file);
  if (payload.method === "export") return keys(payload, "method", "bytes") && binary(payload.bytes);
  return keys(payload, "method");
}

export function validateEmbedMessage(raw) {
  const reject = reason => ({ ok: false, reason });
  try {
    if (!plainObject(raw)) return reject("Invalid envelope");
    if (raw.version !== EMBED_PROTOCOL_VERSION) return reject("Unsupported protocol version");
    if (!EMBED_MESSAGE_TYPES.includes(raw.type)) return reject("Unknown message type");
    const { type, payload } = raw;
    const signal = type === "connect" || type === "ready" || type === "teardown";
    if (signal ? !keys(raw, "version", "type", "payload") :
      !keys(raw, "version", "type", "id", "payload") || !nonempty(raw.id))
      return reject("Invalid envelope");
    let valid;
    switch (type) {
      case "ready":
        valid = keys(payload, "version", "cloudEnabled") &&
          payload.version === EMBED_PROTOCOL_VERSION && payload.cloudEnabled === false;
        break;
      case "connect":
      case "teardown":
        valid = keys(payload);
        break;
      case "result":
        valid = result(payload);
        break;
      case "error":
        valid = keys(payload, "method", "code", "message") && requestType(payload.method) &&
          nonempty(payload.code) && nonempty(payload.message);
        break;
      default:
        valid = requests[type](payload);
    }
    return valid ? { ok: true, message: raw } : reject("Invalid payload");
  } catch {
    return reject("Invalid payload");
  }
}
