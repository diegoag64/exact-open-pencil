import { connectOpenPencil } from "./embed.mjs";

// The page owns this iframe. Close the port even when its container is
// removed without calling close(), or the frame navigates to a new document.
export async function mountWidget(target, url, { signal, mode = "view", save } = {}) {
  const element = typeof target === "string" ? document.querySelector(target) : target;
  if (!(element instanceof Element) || element.getRootNode() !== document) throw Error("Missing widget target");
  const address = new URL(url, location.href);
  if (!url || !/^https?:$/.test(address.protocol) || address.username || address.password ||
      !/^https?:$/.test(location.protocol) || window.origin === "null") {
    throw Error("A widget requires HTTP(S) origins");
  }
  signal?.throwIfAborted();
  if (mode !== "view" && mode !== "edit") throw Error("Invalid widget mode");
  address.searchParams.set("embedder", location.origin);
  address.searchParams.set("mode", mode);
  const iframe = document.createElement("iframe");
  iframe.title = "OpenPencil";
  iframe.referrerPolicy = "no-referrer";
  iframe.id = element.id;
  iframe.src = address.href;
  const lifetime = new AbortController();
  let editor, loaded = false, canSave = false, access = mode;
  const observer = new MutationObserver(() => {
    if (!iframe.isConnected || iframe.contentWindow !== peer || iframe.src !== address.href ||
        iframe.hasAttribute("srcdoc")) close();
  });
  function close() {
    observer.disconnect();
    lifetime.abort();
    editor?.close();
    iframe.remove();
  }
  element.replaceWith(iframe);
  const peer = iframe.contentWindow;
  observer.observe(document, { childList: true, subtree: true });
  observer.observe(iframe, { attributes: true, attributeFilter: ["src", "srcdoc"] });
  const options = { signal: lifetime.signal };
  // Mode changes are local to editable widgets. Keep the public embed
  // protocol intact and bind each acknowledgement to its own reply port.
  async function setMode(next) {
    if (mode !== "edit") throw Error("The widget is read-only");
    if (next !== "view" && next !== "edit") throw Error("Invalid widget mode");
    if (lifetime.signal.aborted) throw Error("The connection is closed");
    const { port1, port2 } = new MessageChannel();
    const reply = Promise.withResolvers();
    const abort = () => reply.reject(Error("The connection is closed"));
    lifetime.signal.addEventListener("abort", abort);
    port1.onmessage = ({ data }) => {
      if (data === next) reply.resolve();
      else reply.reject(Error("Cannot change widget mode"));
    };
    try {
      peer.postMessage({ pencilWidget: 1, mode: next }, address.origin, [port2]);
      await reply.promise;
      access = next;
    } finally {
      lifetime.signal.removeEventListener("abort", abort);
      port1.close();
    }
  }
  iframe.addEventListener("load", () => {
    if (loaded) close();
    loaded = true;
  }, options);
  window.addEventListener("pagehide", event => {
    if (!event.persisted) close();
  }, options);
  signal?.addEventListener("abort", close, options);
  // A failed replacement leaves the original document and its grant intact.
  async function open(file, options) {
    const keep = options?.save === true;
    const result = await editor.open(file, options);
    canSave = keep;
    return result;
  }
  try {
    editor = await connectOpenPencil(iframe, {
      ...options,
      save(params) {
        if (access !== "edit" || !canSave || !save) throw Error("Host save unavailable");
        return save(params);
      },
    });
    lifetime.signal.throwIfAborted();
    return { ...editor, iframe, open, close, setMode };
  } catch (error) {
    close();
    throw error;
  }
}
