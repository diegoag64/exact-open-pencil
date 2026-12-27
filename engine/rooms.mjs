export const LOCAL_ORIGIN = Symbol("room local edit");
export const REMOTE_ORIGIN = Symbol("room remote edit");
export const FILE_LOAD_ORIGIN = Symbol("room file load");
export const ROOM_LINK_DISCLOSURE = "Anyone holding this link can edit this document.";

const token = value => typeof value === "string" && /^[\w-]{1,128}$/.test(value);
const compare = (a, b) => a < b ? -1 : a > b ? 1 : 0;
const validId = id => typeof id === "string" && id.length > 0;
const point = value => Number.isFinite(value?.x) && Number.isFinite(value?.y) ? { x: value.x, y: value.y } : null;
const camera = value => {
  const at = point(value);
  return at && Number.isFinite(value.zoom) && value.zoom > 0 ? { ...at, zoom: value.zoom } : null;
};
const nameForGuest = value => (typeof value === "string" &&
  Array.from(value.replace(/\p{Cc}/gu, "").trim()).slice(0, 40).join("").trimEnd()) || "Guest";
const commentText = text => {
  if (typeof text !== "string" || !text.trim()) throw new TypeError("invalid comment text");
  return text.trim();
};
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
    const url = webUrl(/^[?#]/.test(value) ? "https://room.invalid/" + value : value);
    const ids = [...url.searchParams.getAll("room"), ...new URLSearchParams(url.hash.slice(1)).getAll("room")];
    return ids.length === 1 && isRoomId(ids[0]) ? ids[0] : null;
  } catch {
    return null;
  }
}

function equal(a, b) {
  if (Object.is(a, b)) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object" || a.constructor !== b.constructor) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every(key => Object.hasOwn(b, key) && equal(a[key], b[key]));
}

function newer(previous, next) {
  return !previous || next.clock > previous.clock ||
    (next.clock === previous.clock && compare(next.peer, previous.peer) > 0);
}

const orderOf = node => node.orders.get(node.placement.value.parentId).value;

function project(nodes, comments) {
  const live = new Map([...nodes].filter(([, node]) => node.exists?.value && node.placement));
  const ordered = [...live].sort(([a], [b]) => compare(a, b));
  const pages = ordered.filter(([, node]) => node.exists.value === "CANVAS")
    .sort(([a, x], [b, y]) => orderOf(x) - orderOf(y) || compare(a, b));
  if (!pages.length) return null;
  const parents = new Map();
  const fallback = node => {
    const { pageId } = node.placement.value;
    return live.get(pageId)?.exists.value === "CANVAS" ? pageId : pages[0][0];
  };
  for (const [id, node] of ordered) {
    const { parentId } = node.placement.value;
    parents.set(id, node.exists.value === "CANVAS" ? null : live.has(parentId) ? parentId : fallback(node));
  }
  const visited = new Set();
  for (const [id] of ordered) {
    const path = new Map();
    let current = id;
    while (current !== null && !visited.has(current) && !path.has(current)) {
      path.set(current, path.size);
      current = parents.get(current);
    }
    if (path.has(current)) {
      const start = path.get(current);
      let loser = current;
      for (const [member, index] of path) {
        if (index < start) continue;
        const a = live.get(loser).placement, b = live.get(member).placement;
        if (newer(b, a) || (!newer(a, b) && compare(member, loser) < 0)) loser = member;
      }
      parents.set(loser, fallback(live.get(loser)));
    }
    for (const member of path.keys()) visited.add(member);
  }
  const children = new Map();
  for (const [id, node] of ordered) {
    const parentId = parents.get(id);
    const siblings = children.get(parentId) ?? [];
    siblings.push({ id, type: node.exists.value, parentId, orderKey: orderOf(node),
      fields: Object.fromEntries([...node.fields].sort(([a], [b]) => compare(a, b))
        .map(([key, field]) => [key, field.value])) });
    children.set(parentId, siblings);
  }
  const output = [], stack = [...children.get(null)].sort(byOrder).reverse();
  while (stack.length) {
    const node = stack.pop();
    output.push(node);
    for (const child of (children.get(node.id) ?? []).sort(byOrder).reverse()) stack.push(child);
  }
  return { nodes: output, comments: [...comments].sort(([a], [b]) => compare(a, b))
    .flatMap(([, entry]) => entry.exists.value ? [{
      ...Object.fromEntries([...entry.fields].filter(([, field]) => field.value !== undefined)
        .map(([key, field]) => [key, field.value])),
      replies: [...entry.replies.values()].map(reply => reply.value).filter(Boolean).sort(byCommentTime),
    }] : []) };
}

const byOrder = (a, b) => a.orderKey - b.orderKey || compare(a.id, b.id);
const byCommentTime = (a, b) => compare(a.createdAt, b.createdAt) || compare(a.id, b.id);

function captureComment(thread, prior, entry, stamp) {
  const { replies, ...value } = thread;
  const { replies: oldReplies = [], ...oldValue } = prior ?? {};
  const fields = new Map(entry?.fields);
  for (const key of new Set([...fields.keys(), ...Object.keys(value)])) {
    if (!prior || !equal(oldValue[key], value[key])) fields.set(key, stamp(value[key]));
  }
  const remaining = new Map(oldReplies.map(reply => [reply.id, reply]));
  const nextReplies = new Map(entry?.replies);
  for (const reply of replies) {
    if (!equal(remaining.get(reply.id), reply)) nextReplies.set(reply.id, stamp(reply));
    remaining.delete(reply.id);
  }
  for (const id of remaining.keys()) nextReplies.set(id, stamp(null));
  return { exists: prior ? entry.exists : stamp(true), fields, replies: nextReplies };
}

function captureOrder(next, old, entries, reordered) {
  const groups = new Map(), keys = new Map();
  for (const node of next) {
    const siblings = groups.get(node.parentId) ?? [];
    siblings.push(node);
    groups.set(node.parentId, siblings);
  }
  for (const siblings of groups.values()) {
    siblings.sort(byOrder);
    const tails = [], links = [];
    for (const node of siblings) {
      const prior = old.get(node.id);
      if (!prior || prior.parentId !== node.parentId || reordered.has(node.id)) {
        links.push(-1);
        continue;
      }
      let low = 0, high = tails.length;
      while (low < high) {
        const mid = (low + high) >>> 1;
        if (old.get(siblings[tails[mid]].id).orderKey < prior.orderKey) low = mid + 1;
        else high = mid;
      }
      tails[low] = links.length;
      links.push(tails[low - 1] ?? -1);
    }
    const anchors = [];
    for (let index = tails.at(-1); index >= 0; index = links[index]) anchors.push(index);
    let start = 0, left;
    for (const end of [...anchors.reverse(), siblings.length]) {
      const anchor = siblings[end];
      const right = anchor && orderOf(entries.get(anchor.id));
      let key = left;
      for (let i = start; i < end; i++) {
        const offset = i - start + 1;
        const nextKey = left === undefined ? (right ?? end) - (end - i)
          : right === undefined ? left + offset : left + (right - left) * (offset / (end - start + 1));
        if ((key !== undefined && nextKey <= key) || (right !== undefined && nextKey >= right)) {
          start = -1;
          break;
        }
        keys.set(siblings[i].id, nextKey);
        key = nextKey;
      }
      if (start === -1) {
        for (const node of siblings) keys.set(node.id, node.orderKey);
        break;
      }
      if (anchor) keys.set(anchor.id, right);
      left = right;
      start = end + 1;
    }
  }
  return keys;
}

export function openRoom({
  roomId, peerId = createRoomId(), session, joinRoom, seed = false, onFollowViewport, requestMicrophone,
}) {
  if (!isRoomId(roomId) || !token(peerId) || typeof joinRoom !== "function") throw new TypeError("invalid room");
  const nodes = new Map(), comments = new Map(), peers = new Map();
  let clock = 0, localEdits = 0, connected = false, left = false, ready = seed;
  let presence = null, presenceVersion = 0, guestName = "Guest", following = null, transport;
  let backgrounded = false, loadGeneration = 0;
  let voiceStatus = "idle", muted = false, tracks = [], voiceRequest, voiceGeneration = 0;
  const document = session.bindRoomDocument({ onEdit: capture, onClose: leave, seed });
  let previous = { nodes: [], comments: [] };

  const wire = () => ({ kind: "document", nodes: [...nodes].map(([id, node]) =>
    [id, { ...node, orders: [...node.orders], fields: [...node.fields] }]),
    comments: [...comments].map(([id, entry]) => [id, { ...entry, fields: [...entry.fields], replies: [...entry.replies] }]) });
  const announce = target => {
    if (!connected) return;
    if (ready) transport.send(wire(), target);
    if (presence !== null) transport.send({ kind: "presence", version: presenceVersion, value: presence }, target);
  };

  function capture(origin, reordered = new Set()) {
    if (left) return;
    if (!ready) {
      if (origin === LOCAL_ORIGIN) leave();
      return;
    }
    const next = document.read(), old = new Map(previous.nodes.map(node => [node.id, node]));
    const keys = captureOrder(next.nodes, old, nodes, reordered);
    const oldComments = new Map(previous.comments.map(comment => [comment.id, comment]));
    let changed = false;
    const stamp = value => {
      changed = true;
      return { value, clock: clock + 1, peer: peerId };
    };
    for (const node of next.nodes) {
      const prior = old.get(node.id);
      old.delete(node.id);
      const entry = nodes.get(node.id) ?? { orders: new Map(), fields: new Map() };
      const orderKey = keys.get(node.id);
      if (equal(prior, node) && orderKey === orderOf(entry)) continue;
      if (prior?.type !== node.type) entry.exists = stamp(node.type);
      const { pageId, parentId } = node;
      const moved = !prior || prior.parentId !== parentId || (reordered.has(node.id) && prior.orderKey !== node.orderKey);
      const orderParent = moved ? parentId : entry.placement.value.parentId;
      if (moved || prior.pageId !== pageId) entry.placement = stamp({ pageId, parentId: orderParent });
      if (moved || orderKey !== orderOf(entry)) entry.orders.set(orderParent, stamp(orderKey));
      for (const key of new Set([...Object.keys(prior?.fields ?? {}), ...Object.keys(node.fields)])) {
        if (!prior || !equal(prior.fields[key], node.fields[key])) entry.fields.set(key, stamp(node.fields[key]));
      }
      nodes.set(node.id, entry);
    }
    for (const id of old.keys()) nodes.get(id).exists = stamp(null);
    for (const comment of next.comments) {
      const prior = oldComments.get(comment.id);
      if (!equal(prior, comment)) comments.set(comment.id, captureComment(comment, prior, comments.get(comment.id), stamp));
      oldComments.delete(comment.id);
    }
    for (const id of oldComments.keys()) comments.get(id).exists = stamp(false);
    previous = next;
    if (changed) {
      loadGeneration++;
      clock++;
      if (origin === LOCAL_ORIGIN) localEdits++;
      if (connected) transport.send(wire());
    }
  }

  function receive(peer, message) {
    if (!connected || left) return;
    if (message.kind === "presence") {
      const prior = peers.get(peer);
      if (prior && prior.version >= message.version) return;
      peers.set(peer, { version: message.version, value: message.value });
      if (peer === following) followViewport(peer, message.value, prior?.value);
      return;
    }
    if (message.kind !== "document") return;
    let changed = false;
    const merge = (prior, entry) => {
      if (!entry || !newer(prior, entry)) return prior;
      clock = Math.max(clock, entry.clock);
      changed = true;
      return entry;
    };
    for (const [id, remote] of message.nodes) {
      const node = nodes.get(id) ?? { orders: new Map(), fields: new Map() };
      node.exists = merge(node.exists, remote.exists);
      node.placement = merge(node.placement, remote.placement);
      for (const [parent, order] of remote.orders) node.orders.set(parent, merge(node.orders.get(parent), order));
      for (const [key, field] of remote.fields) node.fields.set(key, merge(node.fields.get(key), field));
      nodes.set(id, node);
    }
    for (const [id, remote] of message.comments) {
      const entry = comments.get(id) ?? { fields: new Map(), replies: new Map() };
      entry.exists = merge(entry.exists, remote.exists);
      for (const [key, field] of remote.fields) entry.fields.set(key, merge(entry.fields.get(key), field));
      for (const [replyId, reply] of remote.replies) entry.replies.set(replyId, merge(entry.replies.get(replyId), reply));
      comments.set(id, entry);
    }
    if (!changed) return;
    const snapshot = project(nodes, comments);
    if (!snapshot) return;
    loadGeneration++;
    document.apply(snapshot, ready ? REMOTE_ORIGIN : FILE_LOAD_ORIGIN);
    previous = document.read();
    ready = true;
  }

  function setPresence(value) {
    if (!connected) return false;
    presence = structuredClone(value ?? null);
    transport.send({ kind: "presence", version: ++presenceVersion, value: presence });
    return true;
  }

  function followViewport(peerId, value, prior) {
    const pageId = validId(value?.pageId) ? value.pageId : null, viewport = camera(value?.viewport);
    if ((pageId !== null || viewport !== null) && (pageId !== (prior?.pageId ?? null) ||
      !equal(viewport, camera(prior?.viewport)))) onFollowViewport?.({ peerId, pageId, viewport });
  }

  function unfollow() {
    following = null;
  }

  function setPagePresence(kind, value, pageId) {
    const samePage = presence?.pageId === pageId;
    return setPresence({ name: guestName, pageId, cursor: samePage ? presence.cursor ?? null : null,
      viewport: samePage ? presence.viewport ?? null : null, [kind]: value });
  }

  function requireDocument() {
    if (left || !ready) throw new Error("room document unavailable");
  }

  function setComment(thread) {
    requireDocument();
    if (!validId(thread?.id) || !previous.nodes.some(node => node.id === thread.pageId && node.type === "CANVAS"))
      throw new TypeError("invalid room comment");
    document.setComment(thread);
  }

  function findComment(id) {
    requireDocument();
    const thread = previous.comments.find(comment => comment.id === id && !comment.deleted);
    if (!thread) throw new Error("unknown comment");
    return thread;
  }

  function setCommentResolved(id, resolved) {
    const thread = findComment(id);
    if (thread.resolved === resolved) return;
    const now = new Date().toISOString();
    setComment({ ...thread, resolved, resolvedAt: resolved ? now : null, updatedAt: now });
  }

  async function joinVoice() {
    if (!connected) return false;
    if (voiceStatus === "active") return true;
    if (voiceRequest) return voiceRequest;
    if (typeof requestMicrophone !== "function") {
      voiceStatus = "unavailable";
      return false;
    }
    const generation = ++voiceGeneration;
    voiceStatus = "requesting";
    voiceRequest = Promise.resolve().then(async () => {
      if (generation !== voiceGeneration) return false;
      try {
        const acquired = (await requestMicrophone()).getTracks();
        if (generation !== voiceGeneration) {
          for (const track of acquired) track.stop();
          return false;
        }
        tracks = acquired;
        voiceStatus = tracks.length ? "active" : "unavailable";
        return tracks.length > 0;
      } catch (error) {
        if (generation === voiceGeneration) voiceStatus = error?.name === "NotAllowedError" ? "denied" : "unavailable";
        return false;
      } finally {
        if (generation === voiceGeneration) voiceRequest = undefined;
      }
    });
    return voiceRequest;
  }

  function leaveVoice() {
    voiceGeneration++;
    voiceRequest = undefined;
    voiceStatus = "idle";
    muted = false;
    const acquired = tracks;
    tracks = [];
    for (const track of acquired) track.stop();
  }

  function disconnected() {
    connected = false;
    loadGeneration++;
    peers.clear();
    presence = null;
    unfollow();
    leaveVoice();
  }

  function disconnect() {
    if (left) return;
    disconnected();
    transport.disconnect();
  }

  function reconnect() {
    if (!left && !backgrounded) transport.reconnect();
  }

  function leave() {
    if (left) return;
    left = true;
    disconnected();
    try {
      transport?.leave();
    } finally {
      document.close();
    }
  }

  try {
    if (seed) capture(FILE_LOAD_ORIGIN);
    transport = joinRoom(roomId, peerId, {
      onConnect: () => { connected = !left && !backgrounded; },
      onDisconnect: disconnected,
      onPeerJoin: announce,
      onPeerLeave(peer) {
        peers.delete(peer);
        if (peer === following) unfollow();
      },
      onMessage: receive,
    });
    reconnect();
  } catch (error) {
    leave();
    throw error;
  }

  return {
    roomId, peerId,
    disconnect, reconnect, leave,
    setBackgrounded(flag) {
      if (left || backgrounded === Boolean(flag)) return;
      backgrounded = Boolean(flag);
      if (backgrounded) disconnect();
      else reconnect();
    },
    async loadPage(pageId, waitForPage) {
      if (left || backgrounded || !ready || !validId(pageId)) return false;
      const generation = ++loadGeneration;
      await waitForPage?.(pageId);
      return generation === loadGeneration && document.loadPage(pageId);
    },
    snapshot: () => structuredClone(project(nodes, comments)),
    localSaveEditCount: () => localEdits,
    setComment,
    addComment({ pageId, x = 0, y = 0, text }) {
      if (!Number.isFinite(x) || !Number.isFinite(y)) throw new TypeError("invalid comment position");
      const id = crypto.randomUUID(), now = new Date().toISOString();
      setComment({ id, pageId, x, y, author: guestName, text: commentText(text), createdAt: now, updatedAt: now,
        resolved: false, replies: [] });
      return id;
    },
    replyToComment(id, text) {
      const thread = findComment(id), now = new Date().toISOString();
      const reply = { id: crypto.randomUUID(), author: guestName, text: commentText(text), createdAt: now };
      setComment({ ...thread, updatedAt: now, ...(thread.resolved ? { resolved: false, resolvedAt: null } : {}),
        replies: [...thread.replies, reply].sort(byCommentTime) });
      return reply.id;
    },
    resolveComment: id => setCommentResolved(id, true),
    reopenComment: id => setCommentResolved(id, false),
    getComments({ pageId, includeResolved = false } = {}) {
      return structuredClone(previous.comments.filter(thread => !thread.deleted &&
        (pageId === undefined || thread.pageId === pageId) && (includeResolved || !thread.resolved))
        .sort(byCommentTime));
    },
    setPresence,
    setGuestName(name) {
      if (left) return false;
      guestName = nameForGuest(name);
      setPresence({ ...presence, name: guestName });
      return guestName;
    },
    setCursor(cursor, pageId = presence?.pageId ?? null) {
      const value = point(cursor);
      if ((cursor !== null && !value) || (pageId !== null && !validId(pageId))) return false;
      return setPagePresence("cursor", value, pageId);
    },
    setViewport(viewport, pageId = presence?.pageId ?? null, { localInteraction = true } = {}) {
      const value = camera(viewport);
      if ((viewport !== null && !value) || (pageId !== null && !validId(pageId))) return false;
      if (localInteraction) unfollow();
      return setPagePresence("viewport", value, pageId);
    },
    getLocalPresence: () => structuredClone(presence),
    followPeer(peerId) {
      const value = peers.get(peerId)?.value;
      if (!value) return false;
      if (peerId === following) return true;
      following = peerId;
      followViewport(peerId, value);
      return true;
    },
    unfollow,
    getFollowingPeerId: () => following,
    joinVoice, leaveVoice,
    setMuted(value) {
      if (voiceStatus !== "active") return false;
      muted = Boolean(value);
      for (const track of tracks) track.enabled = !muted;
      return true;
    },
    getVoiceState: () => ({ status: voiceStatus, muted }),
    getPeers: () => [...peers].sort(([a], [b]) => compare(a, b))
      .filter(([, { value }]) => value !== null)
      .map(([peerId, { value }]) => ({ peerId, presence: structuredClone(value) })),
  };
}

export function createLocalRoomRelay({ buffered = false } = {}) {
  const rooms = new Map(), pending = [];
  let flushing = false;

  function flush({ reverse = false, duplicate = false, drop = () => false } = {}) {
    if (flushing) return 0;
    flushing = true;
    let delivered = 0;
    try {
      while (pending.length) {
        const batch = pending.splice(0);
        if (reverse) batch.reverse();
        for (const { from, to, generation, targetGeneration, message } of batch) {
          if (!from.connected || !to.connected || from.generation !== generation ||
              to.generation !== targetGeneration ||
              drop({ from: from.id, to: to.id, kind: message.kind })) continue;
          to.handlers.onMessage(from.id, structuredClone(message));
          delivered++;
          if (duplicate && from.connected && to.connected && from.generation === generation &&
              to.generation === targetGeneration) {
            to.handlers.onMessage(from.id, structuredClone(message));
            delivered++;
          }
        }
      }
    } finally {
      flushing = false;
    }
    return delivered;
  }

  return {
    flush,
    setBuffered(value) {
      buffered = Boolean(value);
      if (!buffered) flush();
    },
    joinRoom(roomId, peerId, handlers) {
      if (!isRoomId(roomId) || !token(peerId)) throw new TypeError("invalid room peer");
      const room = rooms.get(roomId) ?? new Map();
      if (room.has(peerId)) throw new Error("room peer already joined");
      const peer = { id: peerId, handlers, generation: 0, connected: false };
      room.set(peerId, peer);
      rooms.set(roomId, room);
      let left = false;
      function disconnect() {
        if (!peer.connected) return;
        peer.connected = false;
        for (let i = pending.length - 1; i >= 0; i--) {
          if (pending[i].from === peer || pending[i].to === peer) pending.splice(i, 1);
        }
        handlers.onDisconnect();
        for (const other of room.values()) if (other.connected) other.handlers.onPeerLeave(peerId);
      }
      return {
        send(message, target) {
          if (!peer.connected) return;
          for (const other of room.values()) {
            if (other !== peer && other.connected && (target === undefined || other.id === target))
              pending.push({ from: peer, to: other, generation: peer.generation,
                targetGeneration: other.generation, message: structuredClone(message) });
          }
          if (!buffered) flush();
        },
        reconnect() {
          if (left || peer.connected) return;
          peer.connected = true;
          peer.generation++;
          handlers.onConnect();
          for (const other of room.values()) {
            if (other === peer || !other.connected) continue;
            other.handlers.onPeerJoin(peerId);
            handlers.onPeerJoin(other.id);
          }
        },
        disconnect,
        leave() {
          if (left) return;
          left = true;
          disconnect();
          room.delete(peerId);
          if (!room.size) rooms.delete(roomId);
        },
      };
    },
  };
}
