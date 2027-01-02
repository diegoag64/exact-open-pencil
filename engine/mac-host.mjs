// One private WebKit context per document. Only the AppKit host initiates requests.
import { setFigCanvasCompressor } from "@open-pencil/core/io/formats/fig";
import { buildFigCanvas } from "../node_modules/@open-pencil/core/dist/io/formats/fig/export/compress.js";
import { estimateTextSize } from "@open-pencil/core/layout";
import { traceSmoothRect } from "@open-pencil/scene-graph/paths";
import { liveReplies } from "@open-pencil/scene-graph/comments";
import { darkenForContrast } from "@open-pencil/scene-graph/color";
import { agentViews, automationSession, canRunAutomation, dispatch, editRoomComment, nativeDocumentStorage,
  UnsupportedPage, useInstalledFonts } from "./fig-document.mjs";
import { createAutomationHost } from "./automation.mjs";
import { createAgentHost } from "./agent-host.mjs";
import { editDiagnostic } from "./diagnostics-tool.mjs";
import { fontFallbackEntry, fontManager } from "@open-pencil/core/text";
import { allowOnlineFonts, downloadThroughHost } from "./online-fonts.mjs";
import { forgetInstalledFonts, loadInstalledFont } from "./installed-fonts.mjs";
import { nativeStorage } from "./storage-macos.mjs";
import { MacOSTransferProvider } from "./transfer-providers.mjs";
import { imageHeader } from "@open-pencil/scene-graph/images";
import { acquireIcon, fetchStockPhotoBytes, ICONIFY_ORIGIN, iconPreviewUrl, MAX_ICON_BYTES,
  reportStockPhotoUse, searchIcons, searchStockPhotos } from "./transfer-media.mjs";
import { decodeBase64, DEFAULT_MAX_PAYLOAD_BYTES } from "./transfer-format.mjs";
import { attachWindowRoomTransport, createPortRoomTransport, createTrysteroRoomTransport } from "./room-browser-transport.mjs";
import { createRoomId, nameForGuest, parseRoomLink } from "./room-info.mjs";
import { generateGuestName } from "guest-name";
import { openYjsRoom } from "./yjs-room.mjs";
import { recordRuntimeError } from "./runtime/events/runtime.ts";
import { observeRuntime } from "./runtime/recorder.js";

observeRuntime(recordRuntimeError);

// The private WebKit engine has no worker URL. Run Core’s compressor in this context.
setFigCanvasCompressor(buildFigCanvas);
useInstalledFonts(loadInstalledFont, forgetInstalledFonts);
downloadThroughHost();
const cjk = fontFallbackEntry("cjk", navigator.userAgent);
const arabic = fontFallbackEntry("arabic", navigator.userAgent);
self.fallbackFamilies = new Set([...cjk.remoteFamilies, ...arabic.remoteFamilies]);

function encode(data) {
  const bytes = typeof data === "string" ? new TextEncoder().encode(data) : new Uint8Array(data);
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
let room;
let roomGuestName;
let defaultGuestName;
let roomDocumentChanged;
let closingRoom = false;
window.closeRoom = () => {
  closingRoom = true;
  return enqueue(() => room?.leave());
};

const nativeShareLink = id => `https://app.openpencil.dev/rooms/${id}`;
const peerColors = [0x1764c0, 0x8338a6, 0x007a65, 0xb13755, 0x975209];

function roomComments() {
  return room?.getComments({ includeResolved: true, numbered: true });
}

function roomStatus(threads) {
  if (!room) return null;
  const id = room.roomId;
  const status = { id, link: nativeShareLink(id), hasDocument: room.hasDocument(), guestName: roomGuestName,
    peers: room.getPeers(), followedPeerId: room.getFollowingPeerId() };
  if (threads && status.hasDocument) {
    status.comments = { threads: threads.map(thread => ({ id: thread.id, pageId: thread.pageId, author: thread.author,
        text: thread.text, createdAt: thread.createdAt, resolved: thread.resolved,
        number: thread.number, displayPageName: thread.displayPageName,
        pageName: thread.pageName, nodeName: thread.nodeName,
        ...room.commentPosition(thread), fill: pinFill(thread.authorColor),
        replies: liveReplies(thread).map(({ id, author, text }) => ({ id, author, text })) })) };
  }
  return status;
}

function pinFill(color = { r: 0.96, g: 0.26, b: 0.21 }) {
  return darkenForContrast({ ...color, a: 1 });
}

function attachRoom({ roomId, seed, defaultGuestName: workspaceName }) {
  const session = automationSession();
  if (!session || room || closingRoom) throw Error("Cannot attach room to this document");
  const id = seed ? createRoomId() : parseRoomLink(roomId);
  if (!id) throw Error("Invalid room link or ID");
  const { port1, port2 } = new MessageChannel();
  const dispose = attachWindowRoomTransport(port1, createTrysteroRoomTransport, id);
  const post = message => {
    if (!closingRoom) window.webkit.messageHandlers.roomChanged.postMessage(message);
  };
  let scheduled = false;
  let includeComments = true;
  let hasAnchors = false;
  const statusWithComments = () => {
    const threads = roomComments();
    hasAnchors = threads.some(thread => thread.nodeId);
    return roomStatus(threads);
  };
  const publish = () => {
    if (scheduled) return;
    scheduled = true;
    queueMicrotask(() => {
      scheduled = false;
      if (room !== attached) return;
      const status = includeComments ? statusWithComments() : roomStatus();
      includeComments = false;
      post(status);
    });
  };
  const commentsChanged = () => {
    includeComments = true;
    publish();
  };
  const documentChanged = () => {
    post({ id, documentChanged: true });
    commentsChanged();
  };
  let attached;
  try {
    const tint = peerColors[crypto.getRandomValues(new Uint8Array(1))[0] % peerColors.length];
    const guestColor = { r: (tint >> 16) / 255, g: ((tint >> 8) & 255) / 255, b: (tint & 255) / 255, a: 1 };
    attached = openYjsRoom({
      roomId: id, seed, session, guestColor, joinRoom: () => createPortRoomTransport(port2, enqueue),
      onPresenceChange: publish,
      onDocumentChange: documentChanged,
      onLocalEdit() { if (hasAnchors) commentsChanged(); },
      onLeave() {
        dispose();
        port2.close();
        if (room === attached) {
          room = undefined;
          roomGuestName = undefined;
          roomDocumentChanged = undefined;
          post({ id, left: true });
        }
      },
    });
    room = attached;
    roomDocumentChanged = documentChanged;
    defaultGuestName = workspaceName || generateGuestName();
    roomGuestName = attached.setGuestName(defaultGuestName);
    return statusWithComments();
  } catch (error) {
    dispose();
    port2.close();
    throw error;
  }
}
const transfers = new Map();
window.cancelTransfer = id => transfers.get(id)?.abort();
// Search and previews must not hold the document queue while the network is slow.
let photoSearch;
window.cancelPhotoSearch = () => photoSearch?.abort();
async function previewPhoto(item, signal) {
  const { bytes, mimeType } = await fetchStockPhotoBytes({ item, signal, maxBytes: 2 * 1024 * 1024 });
  const header = imageHeader(bytes);
  if (!header || header.type !== mimeType || header.width > 2048 || header.height > 2048)
    throw Error("Invalid thumbnail");
  return JSON.stringify(encode(bytes));
}

let iconSearch;
window.cancelIconSearch = () => iconSearch?.abort();
async function previewIcon(name, signal) {
  const { markup } = await acquireIcon({
    item: { assetUrl: iconPreviewUrl(name) }, allowedOrigins: [ICONIFY_ORIGIN], maxBytes: MAX_ICON_BYTES,
    signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
  });
  // Keep untrusted SVG in an image context. Only a fixed-size PNG crosses to AppKit.
  const image = new Image();
  image.src = URL.createObjectURL(new Blob([markup], { type: "image/svg+xml" }));
  try {
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 48;
    const context = canvas.getContext("2d");
    context.drawImage(image, 0, 0, 48, 48);
    // Only tint black masks. Template rendering would erase a flag's colors.
    const pixels = context.getImageData(0, 0, 48, 48).data;
    const template = pixels.every((value, index) => index % 4 === 3 || value === 0);
    return { png: canvas.toDataURL().split(",")[1], template };
  } finally {
    URL.revokeObjectURL(image.src);
  }
}
window.exchange = message => {
  if (message.op === "photoSearch") {
    window.cancelPhotoSearch();
    photoSearch = new AbortController();
    const { provider, apiKey, query } = message;
    return searchStockPhotos({ provider, apiKey, query, signal: photoSearch.signal })
      .then(items => JSON.stringify(items));
  }
  if (message.op === "photoPreview") return previewPhoto(message.item, photoSearch.signal);
  if (message.op === "photoReport") {
    return reportStockPhotoUse({ item: message.item, apiKey: message.apiKey }).then(() => "true");
  }
  if (message.op === "iconSearch") {
    window.cancelIconSearch();
    iconSearch = new AbortController();
    return searchIcons({ query: message.query, signal: iconSearch.signal }).then(names => JSON.stringify(names));
  }
  if (message.op === "iconPreview") {
    return previewIcon(message.name, iconSearch.signal).then(data => JSON.stringify(data));
  }
  const id = message.op === "transfer" ? message.transferId : null;
  const controller = id == null ? null : new AbortController();
  if (controller) transfers.set(id, controller);
  const reply = enqueue(() => exchange(message, controller?.signal));
  return id == null ? reply : reply.finally(() => transfers.delete(id));
};
const storage = nativeStorage(
  request => window.webkit.messageHandlers.scopedFiles.postMessage(request),
  enqueue, nativeDocumentStorage,
);

// One private port per engine. Only the native document owner can connect or
// issue controls. Companion replies go straight to the scoped replay protocol.
let agentHost, companionPort;
window.attachAgent = async () => {
  if (agentHost || !automationSession()) return false;
  const handlers = window.webkit.messageHandlers;
  const { port1, port2 } = new MessageChannel();
  companionPort = port2;
  port2.onmessage = ({ data }) => handlers.agentRequest.postMessage(data);
  let allowed = false;
  agentHost = createAgentHost({
    ...agentViews(),
    // A tab cannot be discarded between a commit and its refresh notification.
    // Conversely, an existing close prompt must keep its revision.
    enqueue: work => enqueue(async () => {
      allowed = await handlers.agentBegin.postMessage({}) === true;
      try {
        await work();
      } finally {
        allowed = false;
        handlers.agentEnd.postMessage({});
      }
    }),
    ready: () => allowed && canRunAutomation(),
    toolCompleted: outcome => handlers.agentTool.postMessage(editDiagnostic(outcome)),
    publish: state => handlers.agentState.postMessage(state),
    changed: () => handlers.automationChanged.postMessage({}),
  });
  await agentHost.connect(port1);
  return true;
};
window.agentControl = (action, prompt, replyId) => agentHost?.control(action, prompt, replyId);
window.agentReply = (id, reply) => companionPort?.postMessage({ ...reply, id });
window.closeAgent = () => {
  agentHost?.close();
  companionPort?.close();
  companionPort = undefined;
};

const automationHosts = new Map();
const automationAdapter = "browser-bridge";
let automationClosed = false;
let automationTab;
const automationRefusal = code => ({ ok: false, error: { code } });
window.automationExchange = async message => {
  const { op, origin, tabId, allowedOrigins, credential, request, tool, input, candidate } = message;
  if (op === "automationClose") {
    automationClosed = true;
    for (const { unregister } of automationHosts.values()) unregister?.();
    automationHosts.clear();
    return { ok: true };
  }
  if (automationClosed) return automationRefusal("transport_error");
  const session = automationSession();
  if (!session || typeof tabId !== "string" || !tabId || (automationTab && automationTab !== tabId))
    return automationRefusal("wrong_session");
  if (typeof origin !== "string" || !Array.isArray(allowedOrigins)) return automationRefusal("wrong_origin");
  automationTab = tabId;
  const allowed = allowedOrigins.includes(origin) ? origin : null;
  if (!automationHosts.has(allowed)) {
    const host = createAutomationHost({
      allowedOrigins: allowed === null ? [] : [allowed],
      requestConsent: ({ clientName, origin, target, access }) =>
        window.webkit.messageHandlers.automationConsent.postMessage({
          id: crypto.randomUUID(), clientName, origin, ...target, access,
        }),
    });
    automationHosts.set(allowed, { host, unregister: allowed === null ? null : host.registerSession(session) });
  }
  const { host } = automationHosts.get(allowed);
  const { doc: docId, incarnation } = session.ready();
  const boundTarget = { docId, incarnation, tabId };
  const context = { origin, tabId, credential };
  switch (op) {
    case "automationDiscover": return host.discover(automationAdapter, context);
    case "automationConsent": return host.requestGrant(automationAdapter, context, request, { boundTarget });
    case "automationListRoots": return host.listRoots(automationAdapter, context, boundTarget);
    case "automationResolvePath": return host.resolvePath(automationAdapter, context, boundTarget, candidate);
    case "automationCall": return enqueue(async () => {
      if (automationClosed) return automationRefusal("transport_error");
      if (!canRunAutomation()) return automationRefusal("busy");
      const revision = session.ready().revision;
      const result = await host.route(automationAdapter, context, boundTarget, tool, input ?? {});
      if (session.ready().revision !== revision) window.webkit.messageHandlers.automationChanged.postMessage({});
      return result.error?.code === "forbidden" ? automationRefusal("insufficient_access") : result;
    });
    default: return automationRefusal("invalid_usage");
  }
};

function bindPasteboard(message, signal) {
  const { transferId: id, entries = {}, files = [] } = message;
  const decodedFiles = files.map(({ data, ...file }) => ({
    ...file, ...(data !== undefined && { bytes: decodeBase64(data, DEFAULT_MAX_PAYLOAD_BYTES) }),
  }));
  const provider = new MacOSTransferProvider({ pasteboard: {
    readTypes: () => ({ types: [...Object.keys(entries), ...(files.length ? ["public.file-url"] : [])] }),
    read: (type, { maxBytes }) => decodeBase64(entries[type], maxBytes),
    readFiles: () => decodedFiles,
    write: async entries => {
      const data = Object.fromEntries(Object.entries(entries).map(([type, bytes]) => [type, encode(bytes)]));
      const written = await window.webkit.messageHandlers.transferClipboard.postMessage({ id, data });
      if (written !== true) throw Error("Clipboard write was denied");
    },
  } });
  return { provider, files: decodedFiles, signal, pasteInPlace: message.pasteInPlace === true };
}

async function exchange(message, signal) {
  if (message.op === "roomParse") return JSON.stringify(parseRoomLink(message.value));
  if (message.op === "roomAttach") return JSON.stringify(attachRoom(message));
  if (message.op === "roomStatus") return JSON.stringify(roomStatus(roomComments()));
  if (["addRoomComment", "roomMoveComment", "roomResolveComment", "roomReopenComment",
    "roomDeleteComment", "roomDeleteReply"].includes(message.op)) {
    if (!room?.hasDocument() || room.roomId !== message.roomId) throw Error("Room changed");
    const op = message.op === "addRoomComment" ? "roomAddComment" : message.op;
    editRoomComment(room, { op, pageId: message.pageId, visit: message.visit,
      pane: message.pane, revision: message.revision, activatePane: message.pane !== undefined,
      x: message.x, y: message.y, text: message.text, threadId: message.threadId,
      replyId: message.replyId, replyToResolved: message.replyToResolved });
    roomDocumentChanged();
    return "true";
  }
  if (message.op === "roomLeave") {
    room?.leave();
    return "true";
  }
  if (["roomSetGuestName", "roomPresence", "roomFollow"].includes(message.op)) {
    if (!room || room.roomId !== message.roomId) return "null";
    if (message.op === "roomSetGuestName") {
      roomGuestName = room.setGuestName(nameForGuest(message.name, defaultGuestName));
    } else if (message.op === "roomPresence") {
      if (message.viewport !== undefined)
        room.setViewport(message.viewport, message.pageId, { localInteraction: false });
      if (message.cursor !== undefined) room.setCursor(message.cursor, message.pageId);
      return "true";
    } else if (message.peerId === null) {
      room.unfollow();
    } else {
      room.followPeer(message.peerId);
    }
    window.webkit.messageHandlers.roomChanged.postMessage(roomStatus());
    return "true";
  }
  if (message.op === "roomViewport" && message.threadId !== undefined) {
    if (!room?.hasDocument() || room.roomId !== message.roomId) throw Error("Room changed");
    const thread = room.getComments({ includeResolved: true }).find(item => item.id === message.threadId);
    if (!thread || thread.pageId !== message.pageId) throw Error("Thread changed");
  } else if (message.op === "roomViewport") {
    if (!room?.hasDocument() || room.roomId !== message.roomId ||
        room.getFollowingPeerId() !== message.peerId) return "null";
    const presence = room.getPeers().find(peer => peer.peerId === message.peerId)?.presence;
    if (!presence) return "null";
    const { revision, visit } = nativeDocumentStorage().state();
    const { pageId, viewport } = presence;
    message = { ...message, revision, visit, pageId,
      viewport: viewport && { ...viewport, zoom: Math.min(256, Math.max(0.02, viewport.zoom)) } };
  }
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
    if (message.op === "scopedSave") {
      if (room && !room.hasDocument()) throw Error("Room document unavailable");
      if (message.roomId !== undefined) {
        if (room?.roomId !== message.roomId) throw Error("Document changed");
        const { revision, visit } = nativeDocumentStorage().state();
        message = { ...message, revision, visit };
      }
      result = await storage.save(message);
    } else if (message.op === "scopedDiscard") return JSON.stringify(await storage.discard());
    else {
      const nativeTransfer = signal && bindPasteboard(message, signal);
      if (nativeTransfer && message.action === "replaceImage") {
        const [file] = nativeTransfer.files;
        message.bytes = file?.bytes;
        message.mimeType = file?.mimeType;
      }
      if (nativeTransfer && message.action === "insertPhoto") {
        const { bytes, mimeType } = await fetchStockPhotoBytes({ item: message.photo, signal });
        delete message.photo;
        Object.assign(message, { bytes, mimeType, name: "Stock photo" });
      }
      const progress = message.op === "open" && message.preparationProgress
        ? ({ phase }) => window.webkit.messageHandlers.figPreparationPhase.postMessage(phase)
        : undefined;
      result = await dispatch(message, undefined, progress, nativeTransfer);
      if (message.op === "open" || message.op === "new")
        storage.opened(message.name, message.recovered ? message.draftId : undefined);
    }
  } catch (error) {
    if (error instanceof UnsupportedPage) return { unsupportedPage: true };
    throw error;
  }
  if (FIXED_TEST_IDS && message.op === "open") {
    result.metrics = estimateTextSize({
      text: "Port witness", fontSize: 16, fontFamily: "Inter", fontWeight: 400,
    });
  }
  const snapshot = message.op === "transfer" ? result.state : result;
  if (snapshot) {
    if (typeof snapshot.dirty === "boolean") await storage.changed(snapshot);
    if (snapshot.pixels instanceof Uint8Array) snapshot.pixels = Array.from(snapshot.pixels);
    if (snapshot.pngBytes instanceof Uint8Array) snapshot.pngBytes = encode(snapshot.pngBytes);
    traceRows(snapshot.rows);
    for (const page of snapshot.panePages ?? []) if (page.rows !== snapshot.rows) traceRows(page.rows);
    if (snapshot.data) snapshot.data = encode(snapshot.data);
    for (const image of snapshot.images ?? []) image.data = encode(image.data);
  }
  return JSON.stringify(result);
}
