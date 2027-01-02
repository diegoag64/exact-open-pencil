// An account-free room on the pinned OpenPencil Yjs protocol and shared tree.
import { openCollabRoom } from "@open-pencil/collab";
import {
  byCreatedAt, commentAnchor, commentPosition, commentThreadNumbers, commentTimestamp, createCommentReply,
  createCommentThread, deleteCommentReply, deleteCommentThread, findLiveCommentThread, replyToCommentThread, resolveCommentThread,
} from "@open-pencil/scene-graph/comments";
import { isEqual } from "es-toolkit/predicate";
import { isRoomId, LOCAL_ORIGIN, nameForGuest } from "./room-info.mjs";
import { bindRoomTransport } from "./room-transport.mjs";
import { createRoomVoice } from "./room-voice.mjs";

const validId = id => typeof id === "string" && id.length > 0;
// Match the reference presence schema. Discard an invalid selection as a unit.
const selectionIds = ids => Array.isArray(ids) && ids.length <= 256 &&
  ids.every(id => validId(id) && id.length <= 64) ? ids : [];
const point = value => Number.isFinite(value?.x) && Number.isFinite(value?.y) ? { x: value.x, y: value.y } : null;
const camera = value => {
  const at = point(value);
  return at && Number.isFinite(value.zoom) && value.zoom > 0 ? { ...at, zoom: value.zoom } : null;
};
const color = value => value && ["r", "g", "b", "a"].every(key =>
  Number.isFinite(value[key]) && value[key] >= 0 && value[key] <= 1) ?
  { r: value.r, g: value.g, b: value.b, a: value.a } : null;
const commentText = text => {
  if (typeof text !== "string" || !text.trim()) throw new TypeError("invalid comment text");
  return text.trim();
};

function readPresence(state) {
  const { user, cursor, viewport, pageId = cursor?.pageId ?? null } = state ?? {};
  if (!user && !cursor && !viewport && !pageId) return null;
  const tint = color(user?.color);
  const selection = selectionIds(state.selection);
  return { name: nameForGuest(user?.name), pageId: validId(pageId) ? pageId : null,
    cursor: point(cursor), viewport: camera(viewport), ...(tint && { color: tint }),
    ...(selection.length && { selection: [...selection] }) };
}

export function openYjsRoom({ roomId, session, joinRoom, seed = false, requestMicrophone, guestColor,
  onFollowViewport, onDocumentChange, onLocalEdit, onPresenceChange, onLeave }) {
  if (!isRoomId(roomId) || typeof joinRoom !== "function") throw new TypeError("invalid room");
  let room, left = false, backgrounded = false, loadGeneration = 0;
  let guestName = "Guest", following = null, followedView = null;
  const awaiting = () => !seed && !room?.hasDocument();
  const available = () => !left && room?.hasDocument();
  const connection = bindRoomTransport(joinRoom, roomId, { awaiting, disconnected, peerJoined });
  const connected = () => !left && !backgrounded && connection.connected();
  const voice = createRoomVoice(requestMicrophone, connected);
  const document = session.bindCollabEditor({
    seed,
    isReadOnly: awaiting,
    // Editing before the room's document arrives keeps the draft and gives up the room.
    onEdit(origin) {
      if (origin === LOCAL_ORIGIN && awaiting()) leave();
      else if (origin === LOCAL_ORIGIN) onLocalEdit?.();
    },
    onClose: leave,
  });

  function localPresence() {
    return connected() ? readPresence(room.awareness.getLocalState()) : null;
  }

  function peerJoined() {
    // A rejoining peer remembers the last awareness clock even after removing our state.
    const state = room.awareness.getLocalState();
    if (state) room.awareness.setLocalState(state);
  }

  function publish(presence) {
    if (!connected()) return false;
    const { name, pageId, cursor, viewport, selection = [] } = presence;
    room.awareness.setLocalState({ ...room.awareness.getLocalState(),
      user: { name, ...(guestColor && { color: guestColor }) }, pageId, viewport, selection,
      cursor: cursor && { ...cursor, pageId, ...(viewport && { zoom: viewport.zoom }) } });
    return true;
  }

  function getPeers() {
    if (!connected()) return [];
    const peers = [];
    for (const [clientId, state] of room.awareness.getStates()) {
      if (clientId === room.awareness.clientID) continue;
      const peerId = room.connection.peerForClient(clientId), presence = readPresence(state);
      if (peerId !== undefined && presence) peers.push({ peerId, presence });
    }
    return peers.sort((a, b) => a.peerId < b.peerId ? -1 : a.peerId > b.peerId ? 1 : 0);
  }

  function unfollow() {
    following = followedView = null;
  }

  function followViewport() {
    if (following === null) return;
    const peer = getPeers().find(({ peerId }) => peerId === following);
    if (!peer) return unfollow();
    const { pageId, viewport } = peer.presence;
    if ((pageId === null && viewport === null) ||
        (pageId === followedView?.pageId && isEqual(viewport, followedView.viewport))) return;
    followedView = { pageId, viewport };
    onFollowViewport?.(structuredClone({ peerId: following, ...followedView }));
  }

  function setPagePresence(fields, pageId) {
    const prior = localPresence();
    return publish({ name: guestName, pageId, cursor: null, viewport: null,
      ...(prior?.pageId === pageId && prior), ...fields });
  }

  function disconnected() {
    loadGeneration++;
    unfollow();
    voice.leave();
    if (!left && room) {
      const { user, cursor, viewport, pageId, selection, ...internal } = room.awareness.getLocalState() ?? {};
      room.awareness.setLocalState(internal);
    }
  }

  function requireDocument() {
    if (!available()) throw new Error("room document unavailable");
  }

  const isPage = id => validId(id) && document.editor.graph.getNode(id)?.type === "CANVAS";

  function setComment(thread) {
    requireDocument();
    if (!validId(thread?.id) || !isPage(thread.pageId)) throw new TypeError("invalid room comment");
    document.setComment(thread);
  }

  function findComment(id) {
    requireDocument();
    const thread = findLiveCommentThread(document.getComments(), id);
    if (!thread) throw new Error("unknown comment");
    return thread;
  }

  function setCommentResolved(id, resolved) {
    const thread = findComment(id);
    if (thread.resolved === resolved) return;
    const now = commentTimestamp();
    setComment({ ...resolveCommentThread(thread, resolved, now), updatedAt: now });
  }

  function leave() {
    if (left) return;
    left = true;
    disconnected();
    try {
      room?.dispose();
    } finally {
      document.close();
      onLeave?.();
    }
  }

  try {
    if (seed) document.loadPages();
    room = openCollabRoom({ roomId, editor: document.editor, joinRoom: () => connection.transport });
    room.onPresenceChange(() => {
      followViewport();
      onPresenceChange?.();
    });
    room.ydoc.on("beforeTransaction", transaction => {
      // The initial guest document is its clean baseline.
      if (!transaction.local && available()) {
        // Hosts normally defer snapshots while dragging. Report lost targets
        // with the notification so a move can release capture immediately.
        const deleted = new Set();
        const stop = document.editor.onEditorEvent("node:deleted", id => deleted.add(id));
        transaction.meta.set(document, { deleted, stop });
      }
    });
    room.ydoc.on("afterTransaction", transaction => {
      const changes = transaction.meta.get(document);
      changes?.stop();
      if (!left && !transaction.local && transaction.changed.size) {
        loadGeneration++;
        document.adopt({ changed: transaction.meta.has(document) });
        const deletedIds = changes ? [...changes.deleted].filter(id => !document.editor.graph.getNode(id)) : [];
        onDocumentChange?.(deletedIds);
      }
    });
    connection.connect();
    if (seed) room.shareDocument();
  } catch (error) {
    leave();
    throw error;
  }

  return {
    roomId,
    leave,
    async setBackgrounded(value) {
      const next = Boolean(value);
      if (left || backgrounded === next) return;
      backgrounded = next;
      if (backgrounded) await connection.suspend();
      else {
        await connection.closed;
        if (!left && !backgrounded) connection.connect();
      }
    },
    async loadPage(pageId, waitForPage) {
      if (backgrounded || !available() || !isPage(pageId)) return false;
      const generation = ++loadGeneration;
      await waitForPage?.(pageId);
      return generation === loadGeneration && document.loadPage(pageId);
    },
    hasDocument: available,
    setComment,
    addComment({ pageId, x = 0, y = 0, text }) {
      requireDocument();
      if (!isPage(pageId) || !point({ x, y })) throw new TypeError("invalid room comment position");
      const thread = createCommentThread(document.editor.graph, { pageId, at: { x, y },
        author: { name: guestName }, text: commentText(text), now: commentTimestamp() });
      setComment(thread);
      return thread.id;
    },
    moveComment(id, at) {
      if (!point(at)) throw new TypeError("invalid room comment position");
      const thread = findComment(id);
      const anchor = commentAnchor(document.editor.graph, thread.pageId, at);
      setComment({ ...thread, ...anchor, updatedAt: commentTimestamp() });
    },
    replyToComment(id, text) {
      const thread = findComment(id), now = commentTimestamp();
      const reply = createCommentReply({ name: guestName }, commentText(text), now);
      // A reply to an open thread must not undo a concurrent resolution.
      const replied = thread.resolved ? replyToCommentThread(thread, reply) :
        { ...thread, replies: [...thread.replies, reply] };
      setComment({ ...replied, updatedAt: now });
      return reply.id;
    },
    resolveComment: id => setCommentResolved(id, true),
    reopenComment: id => setCommentResolved(id, false),
    deleteComment(id) {
      setComment({ ...deleteCommentThread(findComment(id)), updatedAt: commentTimestamp() });
    },
    deleteReply(id, replyId) {
      const thread = findComment(id);
      if (!thread.replies.some(reply => reply.id === replyId && !reply.deleted)) throw new Error("Reply changed");
      setComment({ ...deleteCommentReply(thread, replyId), updatedAt: commentTimestamp() });
    },
    commentPosition: thread => commentPosition(document.editor.graph, thread),
    getComments({ pageId, includeResolved = false, numbered = false } = {}) {
      if (!available()) return [];
      const all = document.getComments();
      const threads = structuredClone(all.filter(thread => !thread.deleted &&
        (pageId === undefined || thread.pageId === pageId) && (includeResolved || !thread.resolved))
        .sort(byCreatedAt));
      if (numbered) {
        // Deleted threads reserve their numbers. Only annotate the live copies sent to Share.
        const numbers = commentThreadNumbers(all);
        for (const thread of threads) {
          thread.number = numbers.get(thread.id);
          // listCommentThreads searches the original pageName stored in the FIG.
          thread.displayPageName = document.editor.graph.getNode(thread.pageId)?.name ?? thread.pageName;
        }
      }
      return threads;
    },
    setGuestName(name) {
      if (left) return false;
      guestName = nameForGuest(name);
      publish({ pageId: null, cursor: null, viewport: null, ...localPresence(), name: guestName });
      return guestName;
    },
    setCursor(cursor, pageId = localPresence()?.pageId ?? null) {
      const value = point(cursor);
      if ((cursor !== null && !value) || (pageId !== null && !validId(pageId))) return false;
      return setPagePresence({ cursor: value }, pageId);
    },
    setViewport(viewport, pageId = localPresence()?.pageId ?? null, { localInteraction = true, selection } = {}) {
      const value = camera(viewport);
      if ((viewport !== null && !value) || (pageId !== null && !validId(pageId))) return false;
      if (localInteraction) unfollow();
      return setPagePresence({ viewport: value,
        ...(selection !== undefined && { selection: [...selectionIds(selection)] }) }, pageId);
    },
    getLocalPresence: localPresence,
    getPeers,
    followPeer(peerId) {
      if (!getPeers().some(peer => peer.peerId === peerId)) return false;
      if (following !== peerId) {
        following = peerId;
        followedView = null;
        followViewport();
      }
      return true;
    },
    unfollow,
    getFollowingPeerId: () => following,
    joinVoice: voice.join,
    leaveVoice: voice.leave,
    setMuted: voice.setMuted,
    getVoiceState: voice.state,
  };
}
