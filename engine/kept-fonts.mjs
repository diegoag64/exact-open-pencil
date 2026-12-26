import { fontManager } from "@open-pencil/core/text";
import { createFontCache } from "./font-cache.mjs";

// Downloaded fonts stay in this browser between visits. Core reads them before
// it asks a provider, also while online fonts are off. Settings counts them.
export function keepFonts() {
  if (typeof indexedDB === "undefined") return null;
  const store = createFontCache();
  const changes = new BroadcastChannel("pencil.fonts");
  let version;
  // A request keeps its generation even if Clear runs during a download.
  // At the next request, replacing the store also resets Core's provider lists.
  return async () => {
    const current = await store.version().catch(() => undefined);
    if (current === version) return;
    version = current;
    fontManager.setWebFontStore(current === undefined ? null : {
      getItem: store.get,
      getItemRaw: store.get,
      setItem: (key, value) => store.write(current, key, value),
      async setItemRaw(key, bytes) {
        if (await store.write(current, key, bytes)) changes.postMessage("kept");
      },
    });
  };
}
