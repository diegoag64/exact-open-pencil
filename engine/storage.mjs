const providerState = new WeakMap();
const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });
const encode = value => encoder.encode(JSON.stringify(value));
const decode = bytes => JSON.parse(decoder.decode(bytes));
const key = (kind, id) => JSON.stringify([kind, id]);
const metadataKey = key("metadata", "");

export class StorageError extends Error {
  constructor(code) {
    super(code);
    this.code = code;
  }
}

function requireId(id) {
  if (typeof id !== "string" || !id) throw new StorageError("invalid-id");
}

function copyBytes(bytes) {
  if (!(bytes instanceof Uint8Array)) throw new StorageError("invalid-bytes");
  return new Uint8Array(bytes);
}

export async function versionOf(bytes) {
  return bytes === null ? null : Array.from(
    new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
    byte => byte.toString(16).padStart(2, "0"),
  ).join("");
}

const validVersion = version => version === null ||
  (typeof version === "string" && /^[0-9a-f]{64}$/.test(version));

function enqueue(pending, id, run) {
  const result = (pending.get(id) ?? Promise.resolve()).then(run);
  const done = result.catch(() => {});
  pending.set(id, done);
  void done.then(() => {
    if (pending.get(id) === done) pending.delete(id);
  });
  return result;
}

// Providers return byte snapshots (null for missing), keep private records atomically,
// and check the expected destination version at the replacement boundary.
export function memoryStorage() {
  const files = new Map(), records = new Map();
  return {
    read: id => files.get(id)?.slice() ?? null,
    get: id => records.get(id)?.slice() ?? null,
    put: (id, bytes) => { records.set(id, copyBytes(bytes)); },
    remove: id => { records.delete(id); },
    async replace(id, expected, bytes) {
      const previous = files.get(id);
      if (await versionOf(previous ?? null) !== expected || files.get(id) !== previous)
        throw new StorageError("conflict");
      files.set(id, copyBytes(bytes));
    },
  };
}

export function localStorage(provider, { validate } = {}) {
  if (typeof validate !== "function") throw new StorageError("missing-validator");
  if (!providerState.has(provider))
    providerState.set(provider, { pending: new Map(), workspaces: new Map() });
  const { pending, workspaces } = providerState.get(provider);
  const destination = (id, run) => enqueue(pending, key("destination", id), run);
  const drafts = (id, run) => enqueue(pending, key("draft", id), run);

  function metadata(update) {
    return enqueue(pending, metadataKey, async () => {
      const bytes = await provider.get(metadataKey);
      const stored = bytes === null ? { version: 2, recent: [] } : decode(bytes);
      const legacy = stored?.version === 1;
      if ((!legacy && stored?.version !== 2) || !Array.isArray(stored.recent))
        throw new StorageError("unsupported-storage-metadata");
      let recent = stored.recent.map(row => {
        const { docId, handleId } = legacy ? { docId: row.document, handleId: row.handle } : row;
        requireId(docId);
        requireId(handleId);
        return { docId, handleId };
      });
      if (update) {
        recent = [update, ...recent.filter(row => row.handleId !== update.handleId && row.docId !== update.docId)];
      }
      if (legacy || update) await provider.put(metadataKey, encode({ version: 2, recent }));
      return recent;
    });
  }

  async function inspect(handleId) {
    const bytes = await provider.read(handleId);
    const version = await versionOf(bytes);
    const journalKey = key("journal", handleId), stageKey = key("stage", handleId);
    const stored = await provider.get(journalKey);
    let recovery = null;
    if (stored !== null) {
      const journal = decode(stored);
      if (journal?.version !== 1 || !validVersion(journal.expected) ||
          !validVersion(journal.next) || journal.next === null)
        throw new StorageError("invalid-save-journal");
      recovery = version === journal.next ? "written" : version === journal.expected ? "previous" : "changed";
    }
    await provider.remove(stageKey);
    if (stored !== null) await provider.remove(journalKey);
    return { bytes, version, recovery };
  }

  async function write(handleId, expected, bytes, active) {
    const stageKey = key("stage", handleId), journalKey = key("journal", handleId);
    if ((await inspect(handleId)).version !== expected) throw new StorageError("conflict");
    const next = await versionOf(bytes);
    await provider.put(stageKey, bytes);
    const staged = await provider.get(stageKey);
    if (await versionOf(staged) !== next || await validate(staged.slice()) !== true)
      throw new StorageError("invalid-staged-bytes");
    await provider.put(journalKey, encode({ version: 1, expected, next }));
    active();
    await provider.replace(handleId, expected, staged);
    return next;
  }

  function acquire(docId, load) {
    requireId(docId);
    const opening = workspaces.get(docId) ?? {};
    workspaces.set(docId, opening);
    const request = {};
    opening.request = request;
    return (async () => {
      try {
        const file = await load();
        const draftKey = key("draft", docId);
        const draft = await drafts(docId, () => provider.get(draftKey));
        if (opening.request !== request) throw new StorageError("stale-workspace");
        let maintenanceError;
        if (file.handleId !== null) {
          try {
            await metadata({ docId, handleId: file.handleId });
          } catch (error) {
            maintenanceError = error;
          }
        }
        if (opening.request !== request) throw new StorageError("stale-workspace");
        opening.close?.();

        let handleId = file.handleId, version = file.version, incarnation, ticket, closed = false;
        const active = () => {
          if (closed) throw new StorageError("stale-workspace");
        };
        const close = () => {
          closed = true;
          ticket?.complete(false);
          if (opening.close !== close) return;
          opening.close = null;
          if (!opening.request && workspaces.get(docId) === opening) workspaces.delete(docId);
        };
        opening.close = close;

        function requireSession(session) {
          active();
          const ready = session.ready();
          if (ready.doc !== docId || ready.reason || (incarnation && ready.incarnation !== incarnation))
            throw new StorageError("wrong-session");
          incarnation = ready.incarnation;
          return ready;
        }

        function storeDraft(bytes) {
          return drafts(docId, async () => {
            if (await validate(bytes.slice()) !== true) throw new StorageError("invalid-draft-bytes");
            await provider.put(draftKey, bytes);
          });
        }

        async function save(session, capture, target, expected, bind) {
          const ready = requireSession(session);
          if (target === null) throw new StorageError("no-destination");
          requireId(target);
          if (!validVersion(expected)) throw new StorageError("invalid-version");
          if (target === handleId && !bind) throw new StorageError("copy-is-original");
          if (bind && ticket) throw new StorageError("save-unavailable");
          const current = bind ? (ticket = session.beginSave()) : ready;
          try {
            // Capture an owned snapshot before yielding to edits or I/O.
            const bytes = copyBytes(capture(current.revision));
            const kept = bind ? storeDraft(bytes) : null;
            void kept?.catch(() => {});
            return await destination(target, async () => {
              await kept;
              active();
              const next = await write(target, expected, bytes, active);
              const acknowledged = !bind || (!closed && current.complete(true));
              if (bind && acknowledged) {
                handleId = target;
                version = next;
              }
              const result = { revision: current.revision, version: next, acknowledged };
              try {
                await provider.remove(key("stage", target));
                await provider.remove(key("journal", target));
                if (bind && acknowledged) {
                  await drafts(docId, async () => {
                    if (!closed && await versionOf(await provider.get(draftKey)) === next && !closed)
                      await provider.remove(draftKey);
                  });
                  if (!closed) await metadata({ docId, handleId });
                }
              } catch (error) {
                result.maintenanceError = error;
              }
              return result;
            });
          } catch (error) {
            if (bind) current.complete(false);
            throw error;
          } finally {
            if (bind) ticket = null;
          }
        }

        return {
          docId, bytes: file.bytes, draft, recovery: file.recovery,
          ...(maintenanceError !== undefined && { maintenanceError }),
          get handleId() { return handleId; },
          get version() { return version; },
          save: (session, capture) => save(session, capture, handleId, version, true),
          saveAs: (session, target, capture, expected = null) =>
            save(session, capture, target, target === handleId ? version : expected, true),
          saveCopy: (session, target, capture, expected = null) =>
            save(session, capture, target, expected, false),
          async persistDraft(session, capture) {
            const { revision } = requireSession(session);
            let bytes = capture(revision);
            // An asynchronous writer resolves an owned snapshot, possibly after this handle closed.
            if (typeof bytes?.then === "function") {
              bytes = await bytes;
              active();
            }
            await storeDraft(copyBytes(bytes));
          },
          discardDraft(session) {
            requireSession(session);
            return drafts(docId, () => {
              active();
              return provider.remove(draftKey);
            });
          },
          close,
        };
      } finally {
        if (opening.request === request) opening.request = null;
        if (!opening.request && !opening.close && workspaces.get(docId) === opening)
          workspaces.delete(docId);
      }
    })();
  }

  return {
    new: docId => acquire(docId, () => ({ handleId: null, version: null, bytes: null, recovery: null })),
    open(docId, handleId) {
      requireId(handleId);
      return acquire(docId, () => destination(handleId, async () => {
        const file = await inspect(handleId);
        if (file.bytes === null) throw new StorageError("missing-file");
        return { ...file, handleId };
      }));
    },
    recent: () => metadata(),
  };
}
