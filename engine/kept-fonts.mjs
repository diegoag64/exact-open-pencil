import { createIndexedDBFontStore, fontManager } from "@open-pencil/core/text";

// Downloaded fonts stay in this browser between visits. Core reads them before
// it asks a provider, also while online fonts are off. Settings counts them.
export function keepFonts() {
  let store;
  try { store = createIndexedDBFontStore(); } catch { return false; }
  const changes = new BroadcastChannel("pencil.fonts");
  const kept = {
    ...store,
    async setItemRaw(key, bytes) {
      await store.setItemRaw(key, bytes);
      changes.postMessage("kept");
    },
  };
  fontManager.setWebFontStore(kept);
  // Clearing them also removes the provider's list, which Core remembers and
  // would not store again. Set the store again so the next download does.
  changes.onmessage = ({ data }) => {
    if (data === "cleared") fontManager.setWebFontStore(kept);
  };
  return true;
}
