import { createIndexedDBFontStore, fontManager } from "@open-pencil/core/text";

// Downloaded fonts stay in this browser between visits. Core reads them before
// it asks a provider, also while online fonts are off. Settings counts them.
export function keepFonts() {
  let store;
  try { store = createIndexedDBFontStore(); } catch { return false; }
  const changes = new BroadcastChannel("pencil.fonts");
  fontManager.setWebFontStore({
    ...store,
    async setItemRaw(key, bytes) {
      await store.setItemRaw(key, bytes);
      changes.postMessage("kept");
    },
  });
  return true;
}
