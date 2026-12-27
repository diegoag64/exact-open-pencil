import { createAutosaveController } from "./autosave.mjs";
import { localStorage, StorageError } from "./storage.mjs";

const decode = value => Uint8Array.from(atob(value), char => char.charCodeAt(0));
function encode(bytes) {
  let value = "";
  for (let i = 0; i < bytes.length; i += 32768)
    value += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return btoa(value);
}

export function nativeStorage(send, enqueue, currentDocument, delayMs = 1000) {
  let name, recoveredId, draftKey;
  const recordId = id => id === draftKey ? recoveredId ?? id : id;
  const call = async (op, id, extra) => {
    const reply = await send({ op, id, ...extra });
    if (reply.code) throw new StorageError(reply.code);
    if (reply.error) throw Error(reply.error);
    return reply.data == null ? null : decode(reply.data);
  };
  const storage = localStorage({
    read: id => call("read", id),
    get: id => call("get", recordId(id)),
    put: (id, bytes) => call("put", recordId(id), { bytes: encode(bytes), ...(id === draftKey && { name }) }),
    remove: id => call("remove", recordId(id)),
    replace: (id, expected, bytes) => call("replace", id, { expected, bytes: encode(bytes) }),
  }, { validate: bytes => {
    const head = String.fromCharCode(...bytes.subarray(0, 8));
    return head === "fig-kiwi" || head.startsWith("PK\u0003\u0004");
  } });

  let document, doc, controller, timer, seen, captured;
  async function start() {
    if (controller) return;
    document = currentDocument();
    const { session, snapshot, state } = document;
    const id = session.ready().doc;
    draftKey = JSON.stringify(["draft", id]);
    doc = await storage.new(id);
    controller = createAutosaveController({
      storage, doc, session, isDirty: () => state().dirty,
      capture: () => captured ?? snapshot().then(data => new Uint8Array(data)),
    });
  }

  return {
    opened(displayName, draftId) {
      name = displayName;
      recoveredId = draftId;
    },
    async changed({ revision, dirty }) {
      const marker = revision + ":" + dirty;
      if (seen === marker || !currentDocument()) return;
      seen = marker;
      clearTimeout(timer);
      if (dirty && recoveredId && !controller) {
        await start();
        return;
      }
      if (!dirty) {
        if (controller) {
          controller.notifyEdit();
          await controller.flush();
        }
        return;
      }
      timer = setTimeout(() => {
        void enqueue(async () => {
          if (seen !== marker) return;
          await start();
          controller.notifyEdit();
          await controller.flush();
        }).catch(error => console.error(error));
      }, delayMs);
    },
    async save({ id, revision, visit }) {
      await start();
      const { session, state, snapshot, projection } = document;
      const current = state();
      if (current.revision !== revision || current.visit !== visit) throw Error("Document changed");
      captured = new Uint8Array(await snapshot());
      let result;
      try {
        result = await controller.resolveConflict("save-as", { target: id });
      } finally {
        captured = undefined;
      }
      if (!result.ok) {
        if (!current.dirty) await doc.discardDraft(session);
        throw result.error;
      }
      clearTimeout(timer);
      return projection();
    },
    async discard() {
      clearTimeout(timer);
      seen = undefined;
      if (controller) {
        const request = controller.requestClose();
        if (request.action === "prompt") {
          const result = await request.discardAndClose();
          if (!result.closed) throw result.error ?? Error("Draft was not discarded");
        }
      }
      return true;
    },
  };
}
