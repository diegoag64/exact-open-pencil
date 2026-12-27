import { getRelaySockets, joinRoom as joinTrysteroRoom } from "@trystero-p2p/mqtt";
export { createPortRoomTransport } from "./room-port.mjs";

export function createBroadcastRoomTransport(roomId) {
  const channel = new BroadcastChannel("open-pencil:room:" + roomId);
  const peerId = crypto.randomUUID();
  const peers = new Set(), actions = new Map();
  let joined, left, connection, online = true;
  const post = (kind, target, fields) => {
    if (online) channel.postMessage({ kind, peerId, target, ...fields });
  };
  channel.onmessage = ({ data }) => {
    if (!online || typeof data?.peerId !== "string" || data.peerId === peerId ||
        (data.target !== undefined && data.target !== peerId)) return;
    const id = data.peerId;
    if (data.kind === "hello") post("hello-reply", id);
    if (data.kind === "hello" || data.kind === "hello-reply") {
      if (!peers.has(id)) {
        peers.add(id);
        joined?.(id);
      }
    } else if (data.kind === "leave") {
      if (peers.delete(id)) left?.(id);
    } else if (data.kind === "action" && peers.has(id) && data.bytes instanceof Uint8Array) {
      actions.get(data.name)?.(data.bytes, id);
    }
  };
  post("hello");
  return {
    makeAction(name) {
      return [
        (bytes, target) => post("action", target, { name, bytes }),
        receive => actions.set(name, receive),
      ];
    },
    onPeerJoin: handler => { joined = handler; },
    onPeerLeave: handler => { left = handler; },
    onConnectionChange(handler) {
      connection = handler;
      return () => { connection = undefined; };
    },
    signalingConnected: () => online,
    discoveryMs: 0,
    media: null,
    async leave() {
      if (!online) return;
      post("leave");
      online = false;
      channel.close();
      peers.clear();
      actions.clear();
      connection?.(false);
    },
  };
}

export function createTrysteroRoomTransport(roomId, options = {}) {
  const { relayUrls, rtcConfig = { iceServers: [
    { urls: "stun:stun.l.google.com:19302" },
    { urls: "stun:stun.cloudflare.com:3478" },
    {
      urls: ["turn:openrelay.metered.ca:443", "turn:openrelay.metered.ca:443?transport=tcp"],
      username: "openrelayproject", credential: "openrelayproject",
    },
  ] } } = options;
  const room = joinTrysteroRoom({
    appId: "openpencil/13",
    rtcConfig,
    ...(relayUrls !== undefined && { relayConfig: { urls: relayUrls } }),
  }, roomId);
  return {
    makeAction(name) {
      const action = room.makeAction(name);
      return [
        (bytes, peerId) => { void action.send(bytes, peerId ? { target: peerId } : {}).catch(console.error); },
        receive => { action.onMessage = (bytes, { peerId }) => receive(new Uint8Array(bytes), peerId); },
      ];
    },
    onPeerJoin: handler => { room.onPeerJoin = handler; },
    onPeerLeave: handler => { room.onPeerLeave = handler; },
    signalingConnected: () => Object.values(getRelaySockets() ?? {}).some(socket => socket?.readyState === WebSocket.OPEN),
    discoveryMs: 12000,
    media: {
      addTrack(track, stream, peerId) { void Promise.allSettled(room.addTrack(track, stream, { target: peerId })); },
      removeTrack(track, peerId) { room.removeTrack(track, { target: peerId }); },
      replaceTrack(previous, next, peerId) { void Promise.allSettled(room.replaceTrack(previous, next, { target: peerId })); },
      onPeerTrack(handler) { room.onPeerTrack = (track, _stream, peerId) => handler(track, peerId); },
      connection: peerId => room.getPeers()[peerId],
    },
    leave: () => room.leave(),
  };
}

export function attachWindowRoomTransport(port, joinRoom, roomId) {
  let wire, actions, unsubscribe, poll, lastStatus, closing, transfer;
  let disposed = false, epoch = 0;
  const post = message => { if (!disposed) port.postMessage({ ...message, transfer }); };
  function stop() {
    epoch++;
    if (!wire) return;
    clearInterval(poll);
    unsubscribe?.();
    unsubscribe = undefined;
    const leaving = wire;
    wire = undefined;
    actions = undefined;
    closing = leaving.leave().catch(console.error);
  }
  port.onmessage = async ({ data }) => {
    if (data.kind === "stop") return stop();
    if (data.kind === "start") {
      const starting = ++epoch;
      await closing;
      if (disposed || wire || starting !== epoch) return;
      transfer = data.transfer;
      try {
        const current = wire = joinRoom(roomId);
        actions = new Map();
        const status = () => {
          if (wire !== current) return;
          const online = current.signalingConnected();
          if (online === lastStatus) return;
          lastStatus = online;
          post({ kind: "status", online, discoveryMs: current.discoveryMs });
        };
        lastStatus = undefined;
        unsubscribe = current.onConnectionChange?.(online => {
          if (wire !== current) return;
          post({ kind: "connection", online });
          status();
        });
        for (const name of data.names ?? []) {
          const [send, receive] = current.makeAction(name);
          actions.set(name, send);
          receive((bytes, peerId) => {
            if (wire === current) post({ kind: "action", name, bytes, peerId });
          });
        }
        for (const kind of ["join", "leave"]) {
          current[kind === "join" ? "onPeerJoin" : "onPeerLeave"](peerId => {
            if (wire === current) post({ kind, peerId });
          });
        }
        status();
        if (!current.onConnectionChange) poll = setInterval(status, 1000);
      } catch {
        stop();
        post({ kind: "connection", online: false });
      }
      return;
    }
    if (data.kind === "action" && data.transfer === transfer) actions?.get(data.name)?.(data.bytes, data.peerId);
  };
  return () => {
    disposed = true;
    stop();
    port.close();
  };
}
