export const LOCAL_ORIGIN = Symbol("room local edit");
export const REMOTE_ORIGIN = Symbol("room remote edit");
export const FILE_LOAD_ORIGIN = Symbol("room file load");
export const ROOM_LINK_DISCLOSURE = "Anyone holding this link can edit this document.";

const token = value => typeof value === "string" && /^[\w-]{1,128}$/.test(value);
const compare = (a, b) => a < b ? -1 : a > b ? 1 : 0;
const validId = id => typeof id === "string" && id.length > 0;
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
    .map(([, entry]) => entry.value).filter(Boolean) };
}

const byOrder = (a, b) => a.orderKey - b.orderKey || compare(a.id, b.id);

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

export function openRoom({ roomId, peerId = createRoomId(), session, joinRoom, seed = false }) {
  if (!isRoomId(roomId) || !token(peerId) || typeof joinRoom !== "function") throw new TypeError("invalid room");
  const nodes = new Map(), comments = new Map(), peers = new Map();
  let clock = 0, localEdits = 0, connected = false, left = false, ready = seed;
  let presence = null, presenceVersion = 0, transport;
  const document = session.bindRoomDocument({ onEdit: capture, onClose: leave, seed });
  let previous = { nodes: [], comments: [] };

  const wire = () => ({ kind: "document", nodes: [...nodes].map(([id, node]) =>
    [id, { ...node, orders: [...node.orders], fields: [...node.fields] }]), comments: [...comments] });
  const announce = target => {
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
      if (!equal(oldComments.get(comment.id), comment)) comments.set(comment.id, stamp(comment));
      oldComments.delete(comment.id);
    }
    for (const id of oldComments.keys()) comments.set(id, stamp(null));
    previous = next;
    if (changed) {
      clock++;
      if (origin === LOCAL_ORIGIN) localEdits++;
      if (connected) transport.send(wire());
    }
  }

  function receive(peer, message) {
    if (!connected || left) return;
    if (message.kind === "presence") {
      if (peers.has(peer) && peers.get(peer).version >= message.version) return;
      peers.set(peer, { version: message.version, value: message.value });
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
    for (const [id, entry] of message.comments) comments.set(id, merge(comments.get(id), entry));
    if (!changed) return;
    const snapshot = project(nodes, comments);
    if (!snapshot) return;
    document.apply(snapshot, ready ? REMOTE_ORIGIN : FILE_LOAD_ORIGIN);
    previous = document.read();
    ready = true;
  }

  function disconnected() {
    connected = false;
    peers.clear();
    presence = null;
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
      onConnect: () => { connected = true; },
      onDisconnect: disconnected,
      onPeerJoin: announce,
      onPeerLeave: peer => peers.delete(peer),
      onMessage: receive,
    });
    transport.reconnect();
  } catch (error) {
    leave();
    throw error;
  }

  return {
    roomId, peerId,
    disconnect: () => { if (!left) transport.disconnect(); },
    reconnect: () => { if (!left) transport.reconnect(); },
    leave,
    snapshot: () => structuredClone(project(nodes, comments)),
    localSaveEditCount: () => localEdits,
    setComment(thread) {
      if (left || !ready) throw new Error("room document unavailable");
      if (!validId(thread?.id) || !previous.nodes.some(node => node.id === thread.pageId && node.type === "CANVAS"))
        throw new TypeError("invalid room comment");
      document.setComment(thread);
    },
    setPresence(value) {
      if (!connected || left) return false;
      presence = structuredClone(value ?? null);
      transport.send({ kind: "presence", version: ++presenceVersion, value: presence });
      return true;
    },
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
