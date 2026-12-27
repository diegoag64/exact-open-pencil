import { COLLAB_ACTIONS } from "@open-pencil/collab";

// Keep the pinned connection bound to one Y.Doc while its wire comes and goes.
export function bindRoomTransport(joinRoom, roomId, { awaiting, disconnected, peerJoined }) {
  const actions = new Map(), peers = new Set();
  let current, closing, onJoin, onLeave;

  const connected = () => current?.online === true;
  function forgetPeers() {
    disconnected();
    for (const peer of peers) onLeave?.(peer);
    peers.clear();
  }

  function connect() {
    if (current) return;
    const wire = joinRoom(roomId);
    const link = current = { wire, online: true, sends: new Map() };
    const active = () => current === link && link.online;
    for (const [name, receive] of actions) {
      const [send, listen] = wire.makeAction(name);
      link.sends.set(name, send);
      listen((data, peer) => {
        // An in-flight edit may outlive a peer, but its cursor must not.
        if (active() && (name !== COLLAB_ACTIONS.awareness || peers.has(peer))) receive(data, peer);
      });
    }
    wire.onPeerJoin(peer => {
      if (!active()) return;
      const joined = !peers.has(peer);
      peers.add(peer);
      if (joined) peerJoined();
      onJoin?.(peer);
    });
    wire.onPeerLeave(peer => {
      if (active() && peers.delete(peer)) onLeave?.(peer);
    });
    // Transports with explicit disconnect events can report loss of the local link.
    link.stop = wire.onConnectionChange?.(online => {
      if (current !== link || link.online === online) return;
      link.online = online;
      if (!online) forgetPeers();
    });
  }

  function suspend() {
    if (!current) return closing;
    const { wire, stop } = current;
    current = undefined;
    try {
      forgetPeers();
    } finally {
      stop?.();
      closing = wire.leave();
    }
    return closing;
  }

  return {
    connect, suspend, connected,
    get closed() { return closing; },
    transport: {
      makeAction(name) {
        return [
          (...message) => {
            // The pinned variable observer can publish even from a read-only guest.
            if (connected() && (name !== COLLAB_ACTIONS.yjsUpdate || !awaiting()))
              current.sends.get(name)?.(...message);
          },
          receive => actions.set(name, receive),
        ];
      },
      onPeerJoin: handler => { onJoin = handler; },
      onPeerLeave: handler => { onLeave = handler; },
      signalingConnected: () => connected() && current.wire.signalingConnected(),
      get discoveryMs() { return current?.wire.discoveryMs ?? 0; },
      get media() { return current?.wire.media ?? null; },
      async leave() {
        try {
          await suspend();
        } catch (error) {
          console.error("[Collab] Failed to leave room:", error);
        }
      },
    },
  };
}
