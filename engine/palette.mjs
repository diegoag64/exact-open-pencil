// Bundled from the pinned OpenPencil checkout by tools/file.py.
import { fuzzySearch } from "./packages/vue/src/shared/search/fuzzy.ts";

export function rank(query, entries) {
  const items = entries.split("\n").map(entry => {
    const [id, label] = entry.split("|");
    // Keep the port's existing Help alias alongside the source keywords.
    const keywords = id === "help-shortcuts" ? ["help", "hotkeys", "keys", "shortcuts"] : undefined;
    return { id, label, keywords };
  });
  return fuzzySearch(items, ["label", "description", "keywords"], query.trim())
    .map(item => item.id).join("|");
}
