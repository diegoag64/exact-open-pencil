import { createAutosaveController } from "./autosave.mjs";
import { indexedDbStorage } from "./storage-indexeddb.mjs";
import { localStorage } from "./storage.mjs";

const key = (kind, id) => JSON.stringify([kind, id]);

function parseKey(stored) {
  try {
    const parsed = JSON.parse(stored);
    return Array.isArray(parsed) && parsed.length === 2 &&
      typeof parsed[0] === "string" && typeof parsed[1] === "string" ? parsed : null;
  } catch {
    return null;
  }
}

// A FIG file is a ZIP archive or a bare fig-kiwi stream.
function isFig(bytes) {
  const head = new TextDecoder().decode(bytes.subarray(0, 8));
  return head.startsWith("PK\u0003\u0004") || head === "fig-kiwi";
}

// Recovery drafts for the browser workspace. Each open tab owns its draft
// through a lock, so another window neither restores nor overwrites it.
export function documentDrafts({
  provider = indexedDbStorage("pencil-drafts"), locks = globalThis.navigator?.locks,
  validate = isFig, delayMs = 1000, onError,
} = {}) {
  const pendingNames = new Map();
  const storage = localStorage({
    ...provider,
    async put(storedKey, bytes) {
      const parsed = parseKey(storedKey);
      const id = parsed?.[0] === "draft" ? parsed[1] : null;
      const name = id !== null && pendingNames.has(id) ? pendingNames.get(id) : undefined;
      if (id !== null) pendingNames.delete(id);
      await provider.put(storedKey, bytes);
      if (name !== undefined) await provider.put(key("name", id), new TextEncoder().encode(name));
    },
  }, { validate });
  const claims = new Map();

  function claim(id) {
    if (!locks) return Promise.resolve(() => {});
    return new Promise((resolve, reject) => {
      locks.request("pencil-draft:" + id, { ifAvailable: true }, lock => {
        if (!lock) return resolve(null);
        return new Promise(release => resolve(release));
      }).catch(reject);
    });
  }

  function release(id) {
    claims.get(id)?.();
    claims.delete(id);
  }

  return {
    // state() returns the document's {name, revision, dirty}; snapshot() resolves its FIG bytes.
    track(id, { state, snapshot }) {
      let seen, controller, doc, closed = false;
      const session = { ready: () => ({ doc: id, incarnation: id, revision: state().revision }) };
      const current = () => state().revision + ":" + state().dirty;
      const ready = (async () => {
        if (!claims.has(id)) claims.set(id, await claim(id) ?? (() => {}));
        doc = await storage.new(id);
        if (closed) return;
        controller = createAutosaveController({
          storage, doc, session, delayMs,
          isDirty: () => state().dirty,
          capture: async () => {
            const name = state().name;
            const bytes = await snapshot();
            // A discarded tab's late snapshot must not bring its draft back.
            if (closed) throw new Error("Draft discarded");
            pendingNames.set(id, name);
            return bytes;
          },
          onState: next => { if (next.status !== "idle") onError?.(next.error); },
        });
      })();
      ready.catch(error => onError?.(error));
      return {
        changed() {
          const next = current();
          const first = seen === undefined;
          if (next === seen) return;
          seen = next;
          if (!first || state().dirty) return ready.then(async () => {
            if (first && doc.draft !== null) return;
            controller?.notifyEdit();
            if (closed || state().dirty) return;
            // beforeunload flushes only dirty tabs, so a clean one drops its draft now,
            // ahead of any snapshot still being written, and again after it.
            await doc.discardDraft(session);
            const result = await controller.flush();
            return closed || result.ok;
          }).catch(error => {
            if (closed) return;
            onError?.(error);
            return false;
          });
        },
        flush: () => ready.then(() => {
          if (controller && controller.state().status !== "idle") controller.notifyEdit();
          return controller?.flush();
        }),
        async discard() {
          closed = true;
          pendingNames.delete(id);
          controller?.dispose();
          await ready;
          await doc.discardDraft(session);
          doc.close();
          await provider.remove(key("name", id));
          release(id);
        },
      };
    },

    // Claims and returns the drafts that no open tab owns.
    async recover() {
      const draftIds = new Set();
      const orphanNames = [];
      for (const stored of await provider.keys()) {
        const parsed = parseKey(stored);
        if (!parsed) continue;
        const [kind, id] = parsed;
        if (kind === "draft") draftIds.add(id);
        else if (kind === "name") orphanNames.push({ stored, id });
      }
      for (const { stored, id } of orphanNames) {
        if (draftIds.has(id) || claims.has(id)) continue;
        const held = await claim(id);
        if (!held) continue;
        try {
          if (await provider.get(key("draft", id)) === null) await provider.remove(stored);
        } catch {
          // Best-effort cleanup must not block restoring readable drafts.
        } finally {
          held();
        }
      }
      const found = [];
      for (const id of draftIds) {
        if (claims.has(id)) continue;
        const held = await claim(id);
        if (!held) continue;
        claims.set(id, held);
        const bytes = await provider.get(key("draft", id));
        if (bytes === null) {
          release(id);
          continue;
        }
        const name = await provider.get(key("name", id));
        found.push({ id, bytes, name: name ? new TextDecoder().decode(name) : "Untitled.fig" });
      }
      return found;
    },

    release,
    dispose() { for (const id of claims.keys()) release(id); },
  };
}
