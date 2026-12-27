// Bundled from the pinned OpenPencil checkout by tools/file.py.
import { fuzzySearch } from "./packages/vue/src/shared/search/fuzzy.ts";

// The source Help keywords, with the port's Help alias for the shortcut guide.
const keywords = {
  "help-docs": ["docs", "guide", "manual", "help"],
  "help-shortcuts": ["help", "hotkeys", "keys", "shortcuts"],
  "help-whats-new": ["release notes", "changelog", "version", "updates"],
  "report-problem": ["bug", "issue", "feedback", "crash", "support"],
  "help-community": ["discord", "chat", "community", "ask"],
  "help-github": ["github", "source", "code", "repository"],
  "support-openpencil": ["donate", "donation", "sponsor", "fund", "tip"],
};

export function rank(query, entries) {
  const items = entries.split("\n").map(entry => {
    const [id, label] = entry.split("|");
    return { id, label, keywords: keywords[id] };
  });
  return fuzzySearch(items, ["label", "description", "keywords"], query.trim())
    .map(item => item.id).join("|");
}
