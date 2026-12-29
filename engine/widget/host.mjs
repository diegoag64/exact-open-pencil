import { connectOpenPencil } from "./embed.mjs";

// The page owns this iframe. Close the port even when its container is
// removed without calling close(), or the frame navigates to a new document.
export async function mountWidget(target, url, { signal } = {}) {
  const element = typeof target === "string" ? document.querySelector(target) : target;
  if (!(element instanceof Element) || element.getRootNode() !== document) throw Error("Missing widget target");
  const address = new URL(url, location.href);
  if (!url || !/^https?:$/.test(address.protocol) || address.username || address.password ||
      !/^https?:$/.test(location.protocol) || window.origin === "null") {
    throw Error("A widget requires HTTP(S) origins");
  }
  signal?.throwIfAborted();
  address.searchParams.set("embedder", location.origin);
  const iframe = document.createElement("iframe");
  iframe.title = "OpenPencil";
  iframe.referrerPolicy = "no-referrer";
  iframe.id = element.id;
  iframe.src = address.href;
  const lifetime = new AbortController();
  let editor, loaded = false;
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
  iframe.addEventListener("load", () => {
    if (loaded) close();
    loaded = true;
  }, options);
  window.addEventListener("pagehide", event => {
    if (!event.persisted) close();
  }, options);
  signal?.addEventListener("abort", close, options);
  try {
    editor = await connectOpenPencil(iframe, options);
    lifetime.signal.throwIfAborted();
    return { ...editor, iframe, close };
  } catch (error) {
    close();
    throw error;
  }
}
