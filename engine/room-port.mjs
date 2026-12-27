export function createPortRoomTransport(port, schedule = receive => receive()) {
  const actions = new Map(), names = new Set(), pending = [];
  const transfer = crypto.randomUUID();
  let started = false;
  let joined, left, connection, online = false, discoveryMs = 0, closed = false;
  port.onmessage = ({ data }) => schedule(() => {
    if (closed || data.transfer !== transfer) return;
    switch (data.kind) {
      case "action": actions.get(data.name)?.(data.bytes, data.peerId); break;
      case "join": joined?.(data.peerId); break;
      case "leave": left?.(data.peerId); break;
      case "status":
        online = data.online;
        discoveryMs = data.discoveryMs;
        break;
      case "connection": connection?.(data.online); break;
    }
  });
  const post = data => port.postMessage({ ...data, transfer });
  queueMicrotask(() => {
    if (closed) return;
    post({ kind: "start", names: [...names] });
    started = true;
    for (const message of pending.splice(0)) post(message);
  });
  return {
    makeAction(name) {
      names.add(name);
      return [
        (bytes, peerId) => {
          if (closed) return;
          const message = { kind: "action", name, bytes, peerId };
          if (started) post(message);
          else pending.push(message);
        },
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
    get discoveryMs() { return discoveryMs; },
    media: null,
    async leave() {
      closed = true;
      port.onmessage = null;
      if (started) post({ kind: "stop" });
    },
  };
}
