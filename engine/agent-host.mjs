import { createAgentEdits } from "./agent-edits.mjs";

// Binds scoped-edit replay to one document. The provider, and the credential it
// resolves, sit on the far side of a MessagePort. `enqueue` serializes session
// access with the document's other requests and `ready` is false during a save.
export function createAgentHost({ view, visible, enqueue, ready, publish, changed, toolCompleted }) {
  const streams = new Map();
  let port, turn = 0, closed = false;

  function post(message) {
    port?.postMessage(message);
  }

  function disconnect() {
    for (const stream of streams.values()) stream.fail();
    port?.close();
    port = undefined;
  }

  function receive({ data }) {
    const stream = streams.get(data?.id);
    if (!stream) return;
    if (data.type === "credential") stream.credential(data.credential);
    else if (data.type === "event") stream.push({ value: data.event, done: false });
    else if (data.type === "done") stream.push({ done: true });
    else if (data.type === "error") stream.fail();
  }

  // One provider request per turn: a credential, then its events.
  function request(signal) {
    const id = ++turn;
    const queued = [];
    let waiting, credential, failed = false;
    const settle = () => {
      if (!waiting) return;
      if (queued.length) waiting.resolve(queued.shift());
      else if (failed) waiting.reject(Error("Agent provider disconnected"));
      else return;
      waiting = undefined;
    };
    const release = () => {
      signal.removeEventListener("abort", abort);
      streams.delete(id);
    };
    const abort = () => {
      post({ id, type: "abort" });
      release();
    };
    const stream = {
      id,
      credential: value => credential?.resolve(value),
      push(result) { queued.push(result); settle(); },
      fail() {
        // The provider has ended this request, so there is nothing left to abort.
        release();
        failed = true;
        credential?.reject(Error("Agent provider disconnected"));
        settle();
      },
      resolveCredential: () => new Promise((resolve, reject) => {
        credential = { resolve, reject };
        post({ id, type: "credential" });
      }),
      [Symbol.asyncIterator]: () => ({
        async next() {
          const result = await new Promise((resolve, reject) => {
            waiting = { resolve, reject };
            settle();
          });
          if (result.done) release();
          return result;
        },
        async return() {
          if (streams.has(id)) abort();
          return { done: true };
        },
      }),
    };
    if (!port) throw Error("Agent provider disconnected");
    streams.set(id, stream);
    signal.addEventListener("abort", abort, { once: true });
    return stream;
  }

  let pending;
  const owner = createAgentEdits({
    historyLimit: 8,
    toolCompleted,
    view: {
      ...view,
      apply: message => ready() ? view.apply(message) : { reason: "busy" },
    },
    resolveCredential({ signal }) {
      pending = request(signal);
      return pending.resolveCredential();
    },
    openStream({ credential, credentialRevision, prompt }) {
      if (!streams.has(pending.id)) throw Error("Agent provider disconnected");
      post({ id: pending.id, type: "open", prompt, credential, credentialRevision });
      return pending;
    },
    schedule: work => act(work),
  });

  function report() {
    if (!closed) publish(owner.snapshot(visible()));
  }

  function act(work) {
    return enqueue(async () => {
      if (closed) return;
      const { revision } = view.sync(-1);
      try {
        await work();
      } finally {
        if (view.sync(-1).revision !== revision) changed();
        report();
      }
    });
  }

  function follow(turn) {
    turn.then(() => act(() => {}));
  }

  const actions = {
    send(prompt) {
      // An agent starts on the page in view and stays there for its turn.
      const { page } = visible().sync(-1);
      if (owner.snapshot().conversation.at(-1)?.state !== "streaming" && view.sync(-1).page !== page)
        view.apply(view.request({ kind: "page", id: page }));
      follow(owner.send(prompt));
    },
    regenerate() {
      if (ready()) follow(owner.regenerate());
    },
    resend(prompt, replyId) {
      if (ready() && port) follow(owner.resend(prompt, replyId, visible()));
    },
    undo(_, replyId) {
      if (ready()) owner.undo(visible(), replyId);
    },
    restore(_, replyId) {
      if (ready()) owner.restore(visible(), replyId);
    },
    stop: () => owner.stop(),
    revoke: () => owner.revoke(),
    rotateCredential: () => owner.rotateCredential(),
    snapshot() {},
  };

  return {
    connect(next) {
      if (closed) return next.close();
      owner.stop();
      disconnect();
      port = next;
      port.addEventListener("message", receive);
      port.addEventListener("close", () => { if (port === next) disconnect(); });
      port.start();
      return act(() => {});
    },
    control(action, prompt, replyId) {
      if (closed || !Object.hasOwn(actions, action)) return Promise.resolve();
      // Ending a turn cannot wait behind other work. It runs again in order
      // to end a turn that an earlier queued request starts.
      if (action === "stop" || action === "revoke") actions[action]();
      return act(() => actions[action](prompt, replyId));
    },
    close() {
      if (closed) return;
      closed = true;
      owner.revoke();
      disconnect();
    },
  };
}
