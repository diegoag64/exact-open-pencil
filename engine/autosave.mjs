import { StorageError } from "./storage.mjs";

function failed(error) {
  let status = "error";
  if (error instanceof StorageError) {
    if (error.code === "conflict" || error.code === "revoked-scope") status = error.code;
    if (error.code === "no-destination") status = "needs-destination";
  }
  if (error?.code === "ENOSPC" || error?.name === "QuotaExceededError") status = "out-of-space";
  return { ok: false, status, error };
}

export function createAutosaveController({
  storage, doc, session, capture, isDirty, delayMs = 200, onState,
}) {
  const idle = { status: "idle" };
  const disposed = { ok: false, status: "disposed" };
  const dirty = isDirty ?? (() => true);
  let current = idle, saveFailure, draftFailure, reloadInterrupted = false;
  let boundHandleId = doc.handleId;
  let tail = Promise.resolve(), busy = 0, pending = false, paused = false, timer, closed = false;

  function publish() {
    const next = saveFailure ?? draftFailure ?? idle;
    if (closed || next === current) return;
    current = next;
    onState?.({ ...current });
  }

  function cancelTimer() {
    clearTimeout(timer);
    timer = undefined;
  }

  async function writeDraft() {
    if (!pending) return draftFailure ?? { ok: true };
    pending = false;
    try {
      if (dirty()) await doc.persistDraft(session, capture);
      else await doc.discardDraft(session);
    } catch (error) {
      if (closed) return disposed;
      draftFailure = failed(error);
      publish();
      return draftFailure;
    }
    if (closed) return disposed;
    draftFailure = undefined;
    publish();
    return { ok: true };
  }

  function schedule(wait = delayMs) {
    cancelTimer();
    if (closed || paused || busy || !pending) return;
    timer = setTimeout(() => { void enqueue(writeDraft); }, wait);
  }

  function enqueue(run) {
    cancelTimer();
    busy++;
    const result = tail.then(() => closed ? disposed : run()).finally(() => {
      if (!--busy) schedule(0);
    });
    tail = result.catch(() => {});
    return result;
  }

  function explicit(run, handoff = false) {
    return enqueue(async () => {
      let result;
      try {
        result = await run();
      } catch (error) {
        if (closed) return disposed;
        saveFailure = failed(error);
        publish();
        return saveFailure;
      }
      if (closed) return disposed;
      saveFailure = draftFailure = undefined;
      publish();
      if (handoff) dispose();
      return { ok: true, ...result };
    });
  }

  function save() {
    return explicit(async () => {
      if (reloadInterrupted) throw new StorageError("conflict");
      if (doc.handleId === null && dirty()) await doc.persistDraft(session, capture);
      if (closed) return;
      return acknowledge(await doc.save(session, capture));
    });
  }

  function acknowledge(result) {
    if (!result.acknowledged) throw new StorageError("stale-workspace");
    boundHandleId = doc.handleId;
    if (!closed && session.ready().revision === result.revision) pending = false;
    return result;
  }

  function dispose() {
    closed = true;
    pending = false;
    cancelTimer();
  }

  function close() {
    dispose();
    doc.close();
  }

  function resolveConflict(choice, options = {}) {
    if (choice === "save-as") return explicit(async () => {
      if (reloadInterrupted && options.target === doc.handleId) throw new StorageError("conflict");
      const result = acknowledge(await doc.saveAs(session, options.target, capture, options.expected ?? null));
      reloadInterrupted = false;
      return result;
    });
    return explicit(async () => {
      if (choice !== "reload" && choice !== "overwrite") throw new StorageError("invalid-conflict-choice");
      if (choice === "reload") {
        if (dirty()) pending = true;
        while (pending && !closed) {
          const result = await writeDraft();
          if (!result.ok) throw result.error;
        }
        if (closed) return;
      }
      const { revision } = session.ready();
      const target = choice === "overwrite" ? options.target ?? boundHandleId : boundHandleId;
      let reopened;
      try {
        reopened = await storage.open(doc.docId, target);
      } catch (error) {
        if (choice !== "overwrite" || !(error instanceof StorageError) || error.code !== "missing-file")
          throw error;
        if (closed) return;
        reopened = await storage.new(doc.docId);
      }
      if (closed) {
        reopened.close();
        return;
      }
      doc = reopened;
      if (choice === "reload") {
        if (session.ready().revision !== revision) {
          pending = true;
          reloadInterrupted = true;
          throw new StorageError("conflict");
        }
        // The host must attach a new session before editing the reloaded bytes.
        return { doc, bytes: doc.bytes, draft: doc.draft, recovery: doc.recovery };
      }
      try {
        const result = acknowledge(await (doc.handleId === null
          ? doc.saveAs(session, target, capture, null)
          : doc.save(session, capture)));
        reloadInterrupted = false;
        return result;
      } catch (error) {
        if (doc.handleId !== boundHandleId) reloadInterrupted = true;
        throw error;
      }
    }, choice === "reload");
  }

  function requestClose() {
    if (closed) return { action: "close" };
    if (!dirty() && !pending && !busy && current === idle) {
      close();
      return { action: "close" };
    }
    const { revision } = session.ready();
    return {
      action: "prompt",
      reason: current === idle ? "unsaved-changes" : "save-failed",
      status: current.status,
      error: current.error,
      async saveAndClose() {
        const result = await save();
        if (!result.ok) return { closed: false, status: result.status, error: result.error };
        if (closed || busy || session.ready().revision !== result.revision || isDirty?.())
          return { closed: false };
        close();
        return { closed: true };
      },
      async discardAndClose() {
        if (closed || session.ready().revision !== revision) return { closed: false };
        const result = await explicit(async () => {
          if (session.ready().revision !== revision) return { discarded: false };
          await doc.discardDraft(session);
          return { discarded: true };
        });
        if (!result.ok) return { closed: false, status: result.status, error: result.error };
        if (closed || !result.discarded) return { closed: false };
        if (session.ready().revision !== revision) {
          pending = true;
          schedule(0);
          return { closed: false };
        }
        close();
        return { closed: true };
      },
      cancel: () => ({ closed: false }),
    };
  }

  return {
    notifyEdit() {
      if (closed) return;
      pending = true;
      schedule();
    },
    pause() {
      paused = true;
      cancelTimer();
    },
    resume() {
      if (!paused) return;
      paused = false;
      schedule();
    },
    flush: () => enqueue(async () => {
      let result;
      do { result = await writeDraft(); } while (result.ok && pending && !closed);
      return result;
    }),
    save, resolveConflict, requestClose,
    state: () => ({ ...current }),
    dispose,
  };
}
