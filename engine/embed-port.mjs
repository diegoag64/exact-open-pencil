import {
  EMBED_PROTOCOL_VERSION, isEmbedOrigin, isTrustedFrameEvent, validateEmbedMessage,
} from "./embed-protocol.mjs";

const envelope = (type, payload, id) => ({
  version: EMBED_PROTOCOL_VERSION, type, payload, ...(id === undefined ? {} : { id }),
});
const failure = (code, message) => Object.assign(new Error(message), { code });
const closedError = () => failure("TEARDOWN", "The embed port is closed");

function checkPeer(origin, peer) {
  if (!isEmbedOrigin(origin) || typeof peer?.postMessage !== "function")
    throw new TypeError("An embed port requires a concrete HTTP(S) origin and peer window");
}

function listen(window, origin, peer, receive, onRejected) {
  const listener = event => {
    if (!isTrustedFrameEvent(event, origin, peer)) {
      onRejected?.("Untrusted frame event", event);
      return;
    }
    const parsed = validateEmbedMessage(event.data);
    if (parsed.ok) receive(parsed.message, event);
    else onRejected?.(parsed.reason, event);
  };
  window.addEventListener("message", listener);
  return () => window.removeEventListener("message", listener);
}

async function fileData(file) {
  if (!(file instanceof File)) return file;
  const { name, type, lastModified } = file;
  return { name, type, lastModified, bytes: new Uint8Array(await file.arrayBuffer()) };
}

const asFile = ({ name, type, lastModified, bytes }) => new File([bytes], name, { type, lastModified });

export function createEmbedHost({ hostWindow, targetWindow, targetOrigin, onRejected }) {
  checkPeer(targetOrigin, targetWindow);
  const pending = new Map(), readyWaiters = [];
  const prefix = crypto.getRandomValues(new Uint32Array(4)).join("-");
  let ready, sequence = 0, closed = false;
  const post = message => targetWindow.postMessage(message, targetOrigin);
  const unlisten = listen(hostWindow, targetOrigin, targetWindow, ({ type, id, payload }, event) => {
    if (type === "ready") {
      ready ??= payload;
      for (const { resolve } of readyWaiters.splice(0)) resolve(ready);
      return;
    }
    if (type !== "result" && type !== "error") {
      onRejected?.("Unexpected frame message", event);
      return;
    }
    const request = pending.get(id);
    if (!request) return;
    if (request.method !== payload.method) {
      onRejected?.("Reply method does not match request", event);
      return;
    }
    pending.delete(id);
    if (type === "error") request.reject(failure(payload.code, payload.message));
    else if (request.method === "save") request.resolve(asFile(payload.file));
    else if (request.method === "export") request.resolve(payload.bytes);
    else request.resolve();
  }, onRejected);

  function request(method, payload) {
    if (closed) return Promise.reject(closedError());
    const id = `${prefix}-${++sequence}`;
    const message = envelope(method, payload, id);
    const parsed = validateEmbedMessage(message);
    if (!parsed.ok) return Promise.reject(failure("INVALID_MESSAGE", parsed.reason));
    return new Promise((resolve, reject) => {
      pending.set(id, { method, resolve, reject });
      try {
        post(message);
      } catch (error) {
        pending.delete(id);
        reject(error);
      }
    });
  }

  function waitForReady() {
    if (closed) return Promise.reject(closedError());
    if (ready) return Promise.resolve(ready);
    return new Promise((resolve, reject) => readyWaiters.push({ resolve, reject }));
  }

  try {
    post(envelope("connect", {}));
  } catch (error) {
    unlisten();
    throw error;
  }
  return {
    waitForReady,
    async init({ mode = "edit" } = {}) {
      await waitForReady();
      return request("init", { mode });
    },
    async open(file) {
      if (closed) throw closedError();
      return request("open", { file: await fileData(file) });
    },
    edit: intent => request("edit", { intent }),
    save: () => request("save", {}),
    exportDocument: format => request("export", { format }),
    setMode: mode => request("set-mode", { mode }),
    teardown() {
      if (closed) return;
      closed = true;
      unlisten();
      for (const { reject } of readyWaiters.splice(0)) reject(closedError());
      for (const { reject } of pending.values()) reject(closedError());
      pending.clear();
      post(envelope("teardown", {}));
    },
  };
}

export function createEmbedFrame({ frameWindow, hostWindow, hostOrigin, handler, onRejected }) {
  checkPeer(hostOrigin, hostWindow);
  const ready = envelope("ready", { version: EMBED_PROTOCOL_VERSION, cloudEnabled: false });
  let mode, closed = false, tail = Promise.resolve();
  const post = message => {
    if (!closed) hostWindow.postMessage(message, hostOrigin);
  };

  async function run(type, payload) {
    if (type === "init") {
      if (mode !== undefined) throw failure("ALREADY_INITIALIZED", "The embed frame is already initialized");
      await handler.init?.(payload);
      mode = payload.mode;
      return {};
    }
    if (mode === undefined) throw failure("NOT_INITIALIZED", "Initialize the embed frame first");
    switch (type) {
      case "open":
        await handler.open(asFile(payload.file));
        return {};
      case "edit":
        if (mode === "view") throw failure("PERMISSION_DENIED", "The embed frame is read-only");
        await handler.edit(payload.intent);
        return {};
      case "save":
        return { file: await fileData(await handler.save()) };
      case "export":
        return { bytes: await handler.export(payload.format) };
      case "set-mode":
        await handler.setMode?.(payload.mode);
        mode = payload.mode;
        return {};
    }
  }

  async function answer({ type, id, payload }, event) {
    if (closed) return;
    let reply;
    try {
      reply = envelope("result", { method: type, ...await run(type, payload) }, id);
      if (!validateEmbedMessage(reply).ok) throw failure("INVALID_RESULT", "Invalid handler result");
    } catch (error) {
      reply = envelope("error", {
        method: type,
        code: typeof error?.code === "string" && error.code.trim() ? error.code : "REQUEST_FAILED",
        message: typeof error?.message === "string" && error.message.trim() ? error.message : "Embed request failed",
      }, id);
    }
    try {
      post(reply);
    } catch {
      onRejected?.("Could not send frame reply", event);
    }
  }

  const unlisten = listen(frameWindow, hostOrigin, hostWindow, (message, event) => {
    switch (message.type) {
      case "connect":
        post(ready);
        break;
      case "teardown":
        teardown();
        break;
      case "ready":
      case "result":
      case "error":
        onRejected?.("Unexpected host message", event);
        break;
      default:
        tail = tail.then(() => answer(message, event));
    }
  }, onRejected);

  function teardown() {
    if (closed) return;
    closed = true;
    unlisten();
    handler.onTeardown?.();
  }

  try {
    post(ready);
  } catch (error) {
    unlisten();
    throw error;
  }
  return { teardown };
}
