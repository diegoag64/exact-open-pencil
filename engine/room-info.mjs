export const LOCAL_ORIGIN = Symbol("room local edit");
export const FILE_LOAD_ORIGIN = Symbol("room file load");
export const ROOM_LINK_DISCLOSURE = "Anyone holding this link can edit this document.";

const peerColors = [0x1764c0, 0x8338a6, 0x007a65, 0xb13755, 0x975209];
export function randomGuestColor() {
  const tint = peerColors[crypto.getRandomValues(new Uint8Array(1))[0] % peerColors.length];
  return { r: (tint >> 16) / 255, g: ((tint >> 8) & 255) / 255, b: (tint & 255) / 255, a: 1 };
}

// The Share filter and the worker must agree on the name stored on a comment.
export const nameForGuest = (value, fallback = "Guest") => (typeof value === "string" &&
  Array.from(value.replace(/\p{Cc}/gu, "").trim()).slice(0, 40).join("").trimEnd()) || fallback;

const webUrl = value => {
  const url = new URL(value);
  if (!["https:", "http:"].includes(url.protocol) || url.username || url.password)
    throw new TypeError("room link must be an HTTP(S) URL without credentials");
  return url;
};

export const createRoomId = () => crypto.randomUUID();
export const isRoomId = id => typeof id === "string" && /^[\w-]{16,128}$/.test(id);

export function createRoomLink(base, roomId = createRoomId()) {
  if (!isRoomId(roomId)) throw new TypeError("invalid room id");
  const url = webUrl(base);
  url.searchParams.set("room", roomId);
  const fragment = new URLSearchParams(url.hash.slice(1));
  if (fragment.has("room")) {
    fragment.delete("room");
    url.hash = fragment.toString();
  }
  return url.href;
}

export function parseRoomLink(value) {
  if (isRoomId(value)) return value;
  if (typeof value !== "string") return null;
  try {
    const url = new URL(/^[?#]/.test(value) ? "https://room.invalid/" + value : value);
    if (url.username || url.password) return null;
    const query = url.searchParams.getAll("room");
    const hash = new URLSearchParams(url.hash.slice(1)).getAll("room");
    if (url.protocol === "openpencil:") {
      return url.host === "join" && !url.pathname && query.length === 1 && !hash.length && isRoomId(query[0]) ?
        query[0] : null;
    }
    if (!["https:", "http:"].includes(url.protocol)) return null;
    const path = /^\/rooms\/([^/]+)\/?$/.exec(url.pathname);
    const pathId = path && isRoomId(path[1]) ? path[1] : null;
    const ids = [...(pathId ? [pathId] : []), ...query, ...hash];
    return ids.length === 1 && isRoomId(ids[0]) ? ids[0] : null;
  } catch {
    return null;
  }
}
