// A manually delivered CollabRoomTransport: messages wait until settle(). Going
// offline loses what is in flight; leaving still delivers what was already sent.
export function createCollabRelay() {
  const peers = new Map();
  let queue = [];
  const others = self => [...peers.values()].filter(peer => peer !== self && peer.online);
  const meet = self => {
    for (const peer of others(self)) {
      queue.push({ from: self, to: peer, run: () => peer.join?.(self.id) });
      queue.push({ from: peer, to: self, run: () => self.join?.(peer.id) });
    }
  };
  const part = (self, leaving = false) => {
    self.online = false;
    queue = queue.filter(message => message.to !== self && (message.from !== self || (leaving && message.data)));
    self.connectionChange?.(false);
    for (const peer of others(self)) {
      peer.leave?.(self.id);
      self.leave?.(peer.id);
    }
  };
  return {
    disconnect(id) {
      const peer = peers.get(id);
      if (peer?.online) part(peer);
    },
    reconnect(id) {
      const peer = peers.get(id);
      if (peer && !peer.online) {
        peer.online = true;
        peer.connectionChange?.(true);
        meet(peer);
      }
    },
    join(id) {
      return () => {
        const self = { id, online: true, receivers: new Map() };
        peers.set(id, self);
        meet(self);
        return {
          makeAction: namespace => [
            (data, target) => {
              if (!self.online) return;
              for (const peer of others(self)) {
                if (target && peer.id !== target) continue;
                const copy = data.slice();
                queue.push({ from: self, to: peer, data: true, run: () => peer.receivers.get(namespace)?.(copy, self.id) });
              }
            },
            receive => self.receivers.set(namespace, receive),
          ],
          onPeerJoin: handler => { self.join = handler; },
          onPeerLeave: handler => { self.leave = handler; },
          onConnectionChange(handler) {
            self.connectionChange = handler;
            return () => { self.connectionChange = undefined; };
          },
          signalingConnected: () => self.online,
          discoveryMs: 0,
          media: null,
          async leave() {
            if (self.online) part(self, true);
            peers.delete(id);
          },
        };
      };
    },
    async settle({ reverse = false, duplicate = false, drop = () => false } = {}) {
      let delivered = 0;
      for (let round = 0; round < 50; round++) {
        await new Promise(resolve => setTimeout(resolve, 0));
        if (!queue.length) return delivered;
        let batch = queue;
        queue = [];
        if (reverse) batch = batch.reverse();
        for (const message of batch) {
          if (!message.to.online || drop(message.from.id, message.to.id)) continue;
          for (let copy = 0; copy < (duplicate ? 2 : 1); copy++) {
            message.run();
            delivered++;
          }
        }
      }
      throw new Error("room relay did not settle");
    },
  };
}
