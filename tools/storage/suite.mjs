import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmod, mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { createAutosaveController } from "../../engine/autosave.mjs";
import { documentDrafts } from "../../engine/drafts.mjs";
import { indexedDbStorage } from "../../engine/storage-indexeddb.mjs";
import { fileStorage } from "../../engine/storage-file.mjs";
import { nativeStorage } from "../../engine/storage-macos.mjs";
import { localStorage, memoryStorage, StorageError, versionOf } from "../../engine/storage.mjs";

const bytes = value => new TextEncoder().encode(value);
const text = value => value === null ? null : new TextDecoder().decode(value);
const fixture = value => bytes("fixture:" + value);
const validate = value => /^fixture:[0-9]+$/.test(text(value));
const storageFor = provider => localStorage(provider, { validate });
const record = (kind, id) => JSON.stringify([kind, id]);
const json = value => bytes(JSON.stringify(value));
const old = fixture(0);
const edit = fixture(16);
const newer = fixture(32);
const external = fixture(98);
const mode = process.argv[2];
const tests = [];
const test = (name, run, session = false) => tests.push({ name, run, session });
const sessionTest = (name, run) => test(name, run, true);

function filesystem(directory) {
  return fileStorage(join(directory, "records"), new Map([
    ["original", join(directory, "original.fig")],
    ["copy", join(directory, "copy.fig")],
  ]));
}

// The child exits without running any finally blocks or sending a save acknowledgement.
if (mode === "--crash-child") {
  const [boundary, directory] = process.argv.slice(3);
  const provider = filesystem(directory);
  const storage = storageFor({
    ...provider,
    replace(id, expected, value) {
      if (boundary === "after") provider.replace(id, expected, value);
      process.kill(process.pid, "SIGKILL");
    },
  });
  const doc = await storage.open("workspace", "original");
  const { openDocument } = await import("../../engine/session.mjs");
  const { session, capture, dirty } = editedSession(openDocument, doc.docId);
  if (boundary === "draft") {
    const controller = createAutosaveController({ storage, doc, session, capture, isDirty: dirty });
    controller.notifyEdit();
    assert.deepEqual(await controller.flush(), { ok: true });
    assert.equal(dirty(), true);
    process.kill(process.pid, "SIGKILL");
  }
  await doc.save(session, capture);
  throw Error("the crash child returned");
}

function editedSession(openDocument, id = "workspace") {
  let guid = 0;
  const session = openDocument(id, () => "4242:" + ++guid);
  const view = session.attach("writer");
  const dispatch = intent => {
    const result = view.apply(view.request(intent));
    assert.equal(result.reason, undefined);
    return result;
  };
  const { created } = dispatch({ kind: "create", name: "Witness", x: 16, y: 20, width: 80, height: 60 });
  return {
    session,
    capture: () => fixture(view.snapshot().rows[0].x),
    dirty: () => view.snapshot().dirty,
    move: x => dispatch({ kind: "move", id: created, x, y: 20 }),
    undo: () => dispatch({ kind: "undo" }),
  };
}

async function seed(provider, id = "original", value = old) {
  await provider.replace(id, await versionOf(await provider.read(id)), value);
}

function gate() {
  const { promise: reached, resolve: signal } = Promise.withResolvers();
  const { promise: resume, resolve: release } = Promise.withResolvers();
  return { reached, release, pause: () => { signal(); return resume; } };
}

function checkBytes(actual, expected) {
  assert.equal(text(actual), text(expected));
}

test("empty workspace, missing file and absent grant have distinct outcomes", async () => {
  const storage = storageFor(memoryStorage());
  const doc = await storage.new("workspace");
  assert.deepEqual([doc.handleId, doc.version, doc.bytes, doc.draft, doc.recovery], Array(5).fill(null));
  assert.deepEqual(await storage.recent(), []);
  await assert.rejects(storage.open("workspace", "missing"), { code: "missing-file" });
  await assert.rejects(storageFor(fileStorage(".", new Map())).open("workspace", "missing"), {
    code: "revoked-scope",
  });
});

test("v1 recents migrate once without confusing workspace and file IDs", async () => {
  const provider = memoryStorage(), metadata = record("metadata", "");
  await provider.put(metadata, json({ version: 1, recent: [{ document: "workspace", handle: "original" }] }));
  const expected = [{ docId: "workspace", handleId: "original" }];
  assert.deepEqual(await storageFor(provider).recent(), expected);
  assert.deepEqual(JSON.parse(text(await provider.get(metadata))), { version: 2, recent: expected });
  assert.deepEqual(await storageFor(provider).recent(), expected);
  await provider.put(metadata, json({ version: 3, recent: [] }));
  await assert.rejects(storageFor(provider).recent(), { code: "unsupported-storage-metadata" });
  assert.equal(JSON.parse(text(await provider.get(metadata))).version, 3);
});

test("opening a file recovers its draft even if recents cannot be updated", async () => {
  const backing = memoryStorage();
  await seed(backing);
  await backing.put(record("draft", "workspace"), edit);
  const failure = new StorageError("ENOSPC");
  const provider = {
    ...backing,
    put(id, value) {
      if (id === record("metadata", "")) throw failure;
      return backing.put(id, value);
    },
  };
  const storage = storageFor(provider);
  const reopened = await storage.open("workspace", "original");
  checkBytes(reopened.bytes, old);
  checkBytes(reopened.draft, edit);
  assert.equal(reopened.handleId, "original");
  assert.equal(reopened.maintenanceError, failure);
  assert.deepEqual(await storage.recent(), []);
});

sessionTest("Save As binds the destination; Save Copy neither rebinds nor cleans", async open => {
  const provider = memoryStorage(), storage = storageFor(provider);
  const doc = await storage.new("workspace");
  const { session, dirty, capture, move } = editedSession(open);
  await assert.rejects(doc.save(session, capture), { code: "no-destination" });
  await doc.saveAs(session, "original", capture);
  assert.equal(doc.docId, "workspace");
  assert.equal(doc.handleId, "original");
  assert.equal(dirty(), false);
  move(32);
  await doc.saveCopy(session, "copy", capture);
  assert.equal(doc.handleId, "original");
  assert.equal(dirty(), true);
  checkBytes(await provider.read("original"), edit);
  checkBytes(await provider.read("copy"), newer);
  await assert.rejects(doc.saveCopy(session, "original", capture), { code: "copy-is-original" });
  await doc.save(session, capture);
  assert.equal(dirty(), false);
  checkBytes(await provider.read("original"), newer);
  assert.deepEqual(await storageFor(provider).recent(), [{ docId: "workspace", handleId: "original" }]);
  assert.equal((await storageFor(provider).open("workspace", "original")).draft, null);
});

sessionTest("Save As replaces that workspace's recent handle without dropping other entries", async open => {
  const provider = memoryStorage(), storage = storageFor(provider);
  await seed(provider);
  await seed(provider, "unrelated");
  await storage.open("other", "unrelated");
  const doc = await storage.open("workspace", "original");
  const { session, capture } = editedSession(open);
  await doc.saveAs(session, "copy", capture);
  assert.deepEqual(await storage.recent(), [
    { docId: "workspace", handleId: "copy" },
    { docId: "other", handleId: "unrelated" },
  ]);
  await storage.open("reopened", "copy");
  assert.deepEqual(await storage.recent(), [
    { docId: "reopened", handleId: "copy" },
    { docId: "other", handleId: "unrelated" },
  ]);
});

for (const code of ["failed-write", "ENOSPC", "revoked-scope"]) {
  sessionTest(code + " keeps the durable file and a recoverable draft", async open => {
    const backing = memoryStorage();
    await seed(backing);
    const provider = {
      ...backing,
      replace() { throw new StorageError(code); },
    };
    const storage = storageFor(provider);
    const doc = await storage.open("workspace", "original");
    const { session, dirty, capture } = editedSession(open);
    await assert.rejects(doc.save(session, capture), { code });
    assert.equal(dirty(), true);
    checkBytes(await backing.read("original"), old);
    const reopened = await storage.open("workspace", "original");
    checkBytes(reopened.draft, edit);
    assert.equal(reopened.recovery, "previous");
  });
}

sessionTest("an out-of-space draft write preserves the last recoverable draft", async open => {
  const backing = memoryStorage();
  await seed(backing);
  let full = false;
  const provider = {
    ...backing,
    put(id, value) {
      if (full) throw new StorageError("ENOSPC");
      return backing.put(id, value);
    },
  };
  const storage = storageFor(provider);
  const doc = await storage.open("workspace", "original");
  const { session, dirty, capture, move } = editedSession(open);
  await doc.persistDraft(session, capture);
  move(32);
  full = true;
  await assert.rejects(doc.save(session, capture), { code: "ENOSPC" });
  assert.equal(dirty(), true);
  checkBytes(await provider.read("original"), old);
  checkBytes((await storage.new("workspace")).draft, edit);
});

sessionTest("staging corruption and invalid draft bytes cannot replace a complete version", async open => {
  const backing = memoryStorage();
  await seed(backing);
  const provider = {
    ...backing,
    put(id, value) {
      return backing.put(id, id === record("stage", "original") ? bytes("truncated") : value);
    },
  };
  const storage = storageFor(provider);
  const doc = await storage.open("workspace", "original");
  const { session, dirty, capture } = editedSession(open);
  await assert.rejects(doc.save(session, capture), { code: "invalid-staged-bytes" });
  await assert.rejects(doc.persistDraft(session, () => bytes("invalid")), { code: "invalid-draft-bytes" });
  assert.equal(dirty(), true);
  checkBytes(await provider.read("original"), old);
  assert.equal(await provider.get(record("journal", "original")), null);
  checkBytes((await storage.open("workspace", "original")).draft, edit);
  assert.equal(await provider.get(record("stage", "original")), null);
});

sessionTest("a second edit and its draft stay dirty through an earlier acknowledgement", async open => {
  const backing = memoryStorage(), delayed = gate();
  await seed(backing);
  const provider = {
    ...backing,
    async replace(...args) {
      await backing.replace(...args);
      await delayed.pause();
    },
  };
  const storage = storageFor(provider);
  const doc = await storage.open("workspace", "original");
  const { session, dirty, capture, move } = editedSession(open);
  const pending = doc.save(session, capture);
  await delayed.reached;
  try {
    checkBytes(await backing.read("original"), edit);
    move(32);
    await doc.persistDraft(session, capture);
    await assert.rejects(doc.save(session, capture), { code: "save-unavailable" });
  } finally {
    delayed.release();
  }
  assert.equal((await pending).acknowledged, true);
  assert.equal(dirty(), true);
  checkBytes(await backing.get(record("draft", "workspace")), newer);
  await doc.save(session, capture);
  assert.equal(dirty(), false);
  assert.equal(await backing.get(record("draft", "workspace")), null);
});

sessionTest("close and reopen ignore a late Save As reply from the old incarnation", async open => {
  const backing = memoryStorage(), delayed = gate();
  await seed(backing);
  const provider = {
    ...backing,
    async replace(id, ...args) {
      await backing.replace(id, ...args);
      if (id === "copy") await delayed.pause();
    },
  };
  const storage = storageFor(provider);
  const doc = await storage.open("workspace", "original");
  const first = editedSession(open);
  const pending = doc.saveAs(first.session, "copy", first.capture);
  await delayed.reached;
  let reopened, next;
  try {
    doc.close();
    first.session.close();
    reopened = await storage.open("workspace", "original");
    next = editedSession(open);
    next.move(32);
    await reopened.save(next.session, next.capture);
    assert.equal(next.dirty(), false);
    next.move(16);
    await reopened.persistDraft(next.session, next.capture);
  } finally {
    delayed.release();
  }
  assert.equal((await pending).acknowledged, false);
  assert.equal(reopened.handleId, "original");
  assert.equal(next.dirty(), true);
  checkBytes(await backing.read("copy"), edit);
  checkBytes(await backing.read("original"), newer);
  checkBytes(await backing.get(record("draft", "workspace")), edit);
  assert.deepEqual(await storage.recent(), [{ docId: "workspace", handleId: "original" }]);
});

sessionTest("destination queue is FIFO across workspaces and independent across destinations", async open => {
  const backing = memoryStorage(), delayed = gate();
  const writes = [];
  const provider = {
    ...backing,
    async replace(id, expected, value) {
      writes.push([id, text(value)]);
      if (id === "original" && text(value) === text(edit)) await delayed.pause();
      await backing.replace(id, expected, value);
    },
  };
  const first = await storageFor(provider).new("first");
  const second = await storageFor(provider).new("second");
  const a = editedSession(open, "first"), b = editedSession(open, "second");
  const p = first.saveAs(a.session, "original", a.capture);
  await delayed.reached;
  let q;
  try {
    b.move(32);
    q = second.saveAs(b.session, "original", b.capture, await versionOf(edit));
    await second.saveCopy(b.session, "independent", b.capture);
    assert.deepEqual(writes, [["original", text(edit)], ["independent", text(newer)]]);
  } finally {
    delayed.release();
  }
  await Promise.all([p, q]);
  assert.deepEqual(writes.map(([id]) => id), ["original", "independent", "original"]);
  checkBytes(await backing.read("original"), newer);
});

sessionTest("reopening through another controller prevents an obsolete draft write", async open => {
  const provider = memoryStorage();
  await seed(provider);
  const first = await storageFor(provider).open("workspace", "original");
  const obsolete = editedSession(open);
  await first.persistDraft(obsolete.session, obsolete.capture);
  const reopened = await storageFor(provider).open("workspace", "original");
  checkBytes(reopened.draft, edit);
  const current = editedSession(open);
  current.move(32);
  await reopened.persistDraft(current.session, current.capture);
  await assert.rejects(first.persistDraft(obsolete.session, obsolete.capture), { code: "stale-workspace" });
  checkBytes(await provider.get(record("draft", "workspace")), newer);
});

sessionTest("external modification during validation refuses overwrite and keeps the draft", async open => {
  const backing = memoryStorage();
  await seed(backing);
  let staged = false;
  const provider = {
    ...backing,
    put(id, value) {
      if (id === record("stage", "original")) staged = true;
      return backing.put(id, value);
    },
    async replace(id, expected, value) {
      if (mode === "--negative-control") expected = await versionOf(await backing.read(id));
      await backing.replace(id, expected, value);
    },
  };
  const storage = localStorage(provider, { async validate(value) {
    if (staged) {
      staged = false;
      await seed(backing, "original", external);
    }
    return validate(value);
  } });
  const doc = await storage.open("workspace", "original");
  const { session, dirty, capture } = editedSession(open);
  const result = await doc.save(session, capture).then(() => "written", error => error.code);
  checkBytes(await backing.read("original"), external);
  assert.equal(result, "conflict");
  assert.equal(dirty(), true);
  const reopened = await storage.open("workspace", "original");
  checkBytes(reopened.draft, edit);
  assert.equal(reopened.recovery, "changed");
});

async function autosave(open, provider, options = {}, handle = "original") {
  const storage = storageFor(provider);
  const doc = handle === null ? await storage.new("workspace") : await storage.open("workspace", handle);
  const { session, capture, dirty, move, undo } = editedSession(open);
  const states = [];
  const controller = createAutosaveController({
    storage, doc, session, capture, isDirty: dirty, onState: state => states.push(state), ...options,
  });
  return { controller, doc, storage, session, capture, dirty, move, undo, states };
}

sessionTest("autosave debounces edits and writes one latest draft after a slow draft", async open => {
  const backing = memoryStorage(), first = gate(), latest = Promise.withResolvers(), writes = [];
  await seed(backing);
  const provider = {
    ...backing,
    async put(id, value) {
      await backing.put(id, value);
      if (id !== record("draft", "workspace")) return;
      writes.push(text(value));
      if (writes.length === 1) await first.pause();
      if (writes.length === 2) latest.resolve();
    },
  };
  const { controller, dirty, move } = await autosave(open, provider, { delayMs: 10 });
  controller.notifyEdit();
  move(24);
  controller.notifyEdit();
  assert.deepEqual(writes, []);
  await first.reached;
  try {
    move(30);
    controller.notifyEdit();
    move(32);
    controller.notifyEdit();
    assert.deepEqual(writes, [text(fixture(24))]);
  } finally {
    first.release();
  }
  await latest.promise;
  assert.deepEqual(await controller.flush(), { ok: true });
  assert.deepEqual(writes, [text(fixture(24)), text(newer)]);
  assert.equal(dirty(), true);
  checkBytes(await backing.read("original"), old);
  controller.dispose();
});

sessionTest("pausing cancels the timer and resuming writes the gesture's latest edit", async open => {
  const backing = memoryStorage(), written = Promise.withResolvers(), draftKey = record("draft", "workspace");
  await seed(backing);
  const provider = {
    ...backing,
    async put(id, value) {
      await backing.put(id, value);
      if (id === draftKey) written.resolve();
    },
  };
  const { controller, move } = await autosave(open, provider, { delayMs: 5 });
  controller.notifyEdit();
  controller.pause();
  move(32);
  controller.notifyEdit();
  await wait(20);
  assert.equal(await backing.get(draftKey), null);
  controller.resume();
  await written.promise;
  await controller.flush();
  checkBytes(await backing.get(draftKey), newer);
  controller.dispose();
});

sessionTest("clean close needs no prompt; cancel keeps the draft and discard removes it", async open => {
  const backing = memoryStorage(), draftKey = record("draft", "workspace");
  await seed(backing);
  const a = await autosave(open, backing);
  assert.deepEqual(await a.controller.flush(), { ok: true });
  assert.equal(await backing.get(draftKey), null);
  a.controller.notifyEdit();
  await a.controller.flush();
  const prompt = a.controller.requestClose();
  assert.deepEqual([prompt.action, prompt.reason, prompt.status, prompt.error],
    ["prompt", "unsaved-changes", "idle", undefined]);
  assert.deepEqual(prompt.cancel(), { closed: false });
  assert.equal(a.dirty(), true);
  checkBytes(await backing.get(draftKey), edit);
  assert.deepEqual(await prompt.discardAndClose(), { closed: true });
  assert.equal(await backing.get(draftKey), null);
  checkBytes(await backing.read("original"), old);
  await assert.rejects(a.doc.persistDraft(a.session, a.capture), { code: "stale-workspace" });
  const b = await autosave(open, backing);
  assert.equal((await b.controller.save()).ok, true);
  b.move(32);
  b.controller.notifyEdit();
  await b.controller.flush();
  checkBytes(await backing.get(draftKey), newer);
  b.undo();
  b.controller.notifyEdit();
  await b.controller.flush();
  assert.equal(await backing.get(draftKey), null);
  assert.equal(b.dirty(), false);
  assert.deepEqual(b.controller.requestClose(), { action: "close" });
  await assert.rejects(b.doc.persistDraft(b.session, b.capture), { code: "stale-workspace" });
});

sessionTest("save and close acknowledges only the saved revision, writing a later draft", async open => {
  const backing = memoryStorage(), write = gate(), draft = gate();
  await seed(backing);
  const provider = {
    ...backing,
    async put(id, value) {
      if (id === record("draft", "workspace") && text(value) === text(edit)) await draft.pause();
      await backing.put(id, value);
    },
    async replace(...args) {
      await backing.replace(...args);
      if (text(args[2]) === text(edit)) await write.pause();
    },
  };
  const { controller, dirty, move } = await autosave(open, provider);
  controller.notifyEdit();
  const flushing = controller.flush();
  await draft.reached;
  const closing = controller.requestClose().saveAndClose();
  try {
    checkBytes(await backing.read("original"), old);
    assert.equal(dirty(), true);
  } finally {
    draft.release();
  }
  await flushing;
  await write.reached;
  move(32);
  controller.notifyEdit();
  write.release();
  assert.deepEqual(await closing, { closed: false });
  assert.equal(dirty(), true);
  await controller.flush();
  checkBytes(await backing.get(record("draft", "workspace")), newer);
  assert.deepEqual(await controller.requestClose().saveAndClose(), { closed: true });
  assert.equal(dirty(), false);
  checkBytes(await backing.read("original"), newer);
});

for (const [status, error] of [
  ["revoked-scope", new StorageError("revoked-scope")],
  ["out-of-space", Object.assign(new Error("disk full"), { code: "ENOSPC" })],
  ["out-of-space", new DOMException("storage full", "QuotaExceededError")],
  ["error", new Error("write failed")],
]) {
  sessionTest("autosave close keeps the window and draft after " + error.message, async open => {
    const backing = memoryStorage();
    await seed(backing);
    const a = await autosave(open, { ...backing, replace() { throw error; } });
    assert.deepEqual(await a.controller.requestClose().saveAndClose(), { closed: false, status, error });
    assert.deepEqual(a.states, [{ ok: false, status, error }]);
    assert.deepEqual(a.controller.state(), { ok: false, status, error });
    a.move(32);
    a.controller.notifyEdit();
    await a.controller.flush();
    const prompt = a.controller.requestClose();
    assert.deepEqual([prompt.action, prompt.reason, prompt.status, prompt.error],
      ["prompt", "save-failed", status, error]);
    assert.equal(a.dirty(), true);
    checkBytes(await backing.read("original"), old);
    checkBytes(await backing.get(record("draft", "workspace")), newer);
    a.controller.dispose();
  });
}

sessionTest("save without a destination stores recovery and requests Save As", async open => {
  const backing = memoryStorage();
  const a = await autosave(open, backing, {}, null);
  const result = await a.controller.save();
  assert.equal(result.ok, false);
  assert.equal(result.status, "needs-destination");
  assert.equal(result.error.code, "no-destination");
  assert.equal(a.dirty(), true);
  checkBytes(await backing.get(record("draft", "workspace")), edit);
  assert.equal((await a.controller.resolveConflict("save-as", { target: "copy" })).ok, true);
  assert.equal(a.dirty(), false);
  assert.deepEqual(a.controller.state(), { status: "idle" });
  checkBytes(await backing.read("copy"), edit);
});

for (const choice of ["save-as", "reload", "overwrite"]) {
  sessionTest("autosave conflict can " + choice + " without silently replacing external bytes", async open => {
    const provider = memoryStorage();
    await seed(provider);
    const a = await autosave(open, provider);
    await seed(provider, "original", external);
    const failure = await a.controller.requestClose().saveAndClose();
    assert.deepEqual([failure.closed, failure.status, failure.error.code], [false, "conflict", "conflict"]);
    checkBytes(await provider.read("original"), external);
    checkBytes(await provider.get(record("draft", "workspace")), edit);
    assert.equal(a.dirty(), true);
    a.move(32);
    a.controller.notifyEdit();
    const result = await a.controller.resolveConflict(choice, choice === "save-as" ? { target: "copy" } : {});
    assert.equal(result.ok, true);
    assert.deepEqual(a.controller.state(), { status: "idle" });
    if (choice === "reload") {
      checkBytes(result.bytes, external);
      checkBytes(result.draft, newer);
      assert.equal(result.recovery, null);
      assert.notEqual(result.doc, a.doc);
      assert.equal(a.dirty(), true);
      assert.deepEqual(await a.controller.save(), { ok: false, status: "disposed" });
      result.doc.close();
    } else {
      assert.equal(a.dirty(), false);
      assert.equal(await provider.get(record("draft", "workspace")), null);
    }
    checkBytes(await provider.read("original"), choice === "overwrite" ? newer : external);
    checkBytes(await provider.read("copy"), choice === "save-as" ? newer : null);
    a.controller.dispose();
  });
}

sessionTest("explicit overwrite of a conflicted Save As targets the copy, not the original", async open => {
  const provider = memoryStorage();
  await seed(provider);
  await seed(provider, "copy", external);
  const a = await autosave(open, provider);
  assert.equal((await a.controller.resolveConflict("save-as", { target: "copy" })).status, "conflict");
  assert.equal((await a.controller.resolveConflict("overwrite", { target: "copy" })).ok, true);
  checkBytes(await provider.read("original"), old);
  checkBytes(await provider.read("copy"), edit);
  a.move(32);
  assert.equal((await a.controller.save()).ok, true);
  checkBytes(await provider.read("copy"), newer);
});

sessionTest("explicit overwrite recreates a deleted bound file", open =>
  withFiles(async directory => {
    const provider = filesystem(directory);
    await seed(provider);
    const a = await autosave(open, provider);
    await rm(join(directory, "original.fig"));
    assert.equal((await a.controller.save()).status, "conflict");
    checkBytes(await provider.get(record("draft", "workspace")), edit);
    assert.equal((await a.controller.resolveConflict("overwrite")).ok, true);
    assert.equal(a.dirty(), false);
    checkBytes(await provider.read("original"), edit);
    a.move(32);
    assert.equal((await a.controller.save()).ok, true);
    checkBytes(await provider.read("original"), newer);
  }));

sessionTest("undo to clean after a save conflict removes the abandoned recovery draft", async open => {
  const provider = memoryStorage(), draftKey = record("draft", "workspace");
  await seed(provider);
  const a = await autosave(open, provider);
  assert.equal((await a.controller.save()).ok, true);
  a.move(32);
  await seed(provider, "original", external);
  assert.equal((await a.controller.save()).status, "conflict");
  checkBytes(await provider.get(draftKey), newer);
  a.undo();
  assert.equal(a.dirty(), false);
  a.controller.notifyEdit();
  assert.deepEqual(await a.controller.flush(), { ok: true });
  assert.equal(await provider.get(draftKey), null);
  assert.equal(a.controller.state().status, "conflict");
  const result = await a.controller.resolveConflict("reload");
  assert.equal(result.ok, true);
  checkBytes(result.bytes, external);
  assert.equal(result.draft, null);
  result.doc.close();
});

sessionTest("reload refuses to abandon the latest edit when its draft cannot be written", async open => {
  const backing = memoryStorage(), draftKey = record("draft", "workspace");
  await seed(backing);
  let full = false;
  const error = new DOMException("storage full", "QuotaExceededError");
  const a = await autosave(open, { ...backing, put(id, value) {
    if (full && id === draftKey) throw error;
    return backing.put(id, value);
  } });
  await seed(backing, "original", external);
  assert.equal((await a.controller.save()).status, "conflict");
  a.move(32);
  full = true;
  a.controller.notifyEdit();
  assert.equal((await a.controller.flush()).status, "out-of-space");
  assert.deepEqual(await a.controller.resolveConflict("reload"), { ok: false, status: "out-of-space", error });
  assert.equal(a.dirty(), true);
  checkBytes(await backing.get(draftKey), edit);
  full = false;
  const result = await a.controller.resolveConflict("reload");
  assert.equal(result.ok, true);
  checkBytes(result.bytes, external);
  checkBytes(result.draft, newer);
  result.doc.close();
});

sessionTest("a newer edit interrupts reload without authorizing overwrite", async open => {
  const backing = memoryStorage(), reading = gate();
  await seed(backing);
  let hold = false;
  const a = await autosave(open, { ...backing, async read(id) {
    if (hold) await reading.pause();
    return backing.read(id);
  } });
  await seed(backing, "original", external);
  assert.equal((await a.controller.save()).status, "conflict");
  hold = true;
  const reload = a.controller.resolveConflict("reload");
  await reading.reached;
  a.move(32);
  a.controller.notifyEdit();
  hold = false;
  reading.release();
  assert.equal((await reload).status, "conflict");
  assert.equal((await a.controller.save()).status, "conflict");
  await a.controller.flush();
  assert.equal(a.dirty(), true);
  checkBytes(await backing.read("original"), external);
  checkBytes(await backing.get(record("draft", "workspace")), newer);
  a.controller.dispose();
});

sessionTest("a failed in-flight draft stays recoverable and a disposed controller ignores the reply", async open => {
  const backing = memoryStorage(), draftKey = record("draft", "workspace"), blocked = gate();
  await seed(backing);
  const error = new DOMException("storage full", "QuotaExceededError");
  let attempts = 0;
  const a = await autosave(open, { ...backing, async put(id, value) {
    if (id === draftKey) {
      attempts++;
      if (attempts === 2) throw error;
      if (attempts === 3) {
        await blocked.pause();
        throw error;
      }
    }
    await backing.put(id, value);
  } });
  a.controller.notifyEdit();
  await a.controller.flush();
  a.move(32);
  a.controller.notifyEdit();
  assert.deepEqual(await a.controller.flush(), { ok: false, status: "out-of-space", error });
  assert.equal(a.dirty(), true);
  checkBytes(await backing.get(draftKey), edit);
  a.controller.notifyEdit();
  const flushing = a.controller.flush();
  await blocked.reached;
  a.controller.notifyEdit();
  a.controller.dispose();
  blocked.release();
  assert.deepEqual(await flushing, { ok: false, status: "disposed" });
  assert.equal(a.states.length, 1);
  assert.equal(attempts, 3);
  checkBytes(await backing.get(draftKey), edit);
});

async function withFiles(run) {
  // Keep synthetic files inside the disposable checkout, never the host's documents.
  const directory = await mkdtemp(".storage-probe-");
  try {
    await mkdir(join(directory, "records"));
    await run(directory);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

test("filesystem provider creates exclusively, refuses stale bytes and replaces complete files", () =>
  withFiles(async directory => {
    const provider = filesystem(directory);
    await seed(provider);
    assert.throws(() => provider.replace("original", null, edit), { code: "conflict" });
    await writeFile(join(directory, "original.fig"), external);
    const stale = await versionOf(old);
    assert.throws(() => provider.replace("original", stale, edit), { code: "conflict" });
    checkBytes(await provider.read("original"), external);
    await seed(provider, "original", edit);
    checkBytes(await readFile(join(directory, "original.fig")), edit);
  }));

test("filesystem replacement preserves existing permissions and keeps new files and records private", () =>
  withFiles(async directory => {
    const provider = filesystem(directory);
    const original = join(directory, "original.fig");
    const records = join(directory, "records");
    const permissions = async path => (await stat(path)).mode & 0o777;
    await seed(provider);
    assert.equal(await permissions(original), 0o600);
    await chmod(original, 0o640);
    await seed(provider, "original", edit);
    checkBytes(await readFile(original), edit);
    assert.equal(await permissions(original), 0o640);
    await provider.put(record("draft", "workspace"), edit);
    const [draft] = await readdir(records);
    assert.equal(await permissions(join(records, draft)), 0o600);
  }));

for (const boundary of ["before", "after"]) {
  sessionTest("SIGKILL " + boundary + " durable replacement preserves a consistent file and draft", () =>
    withFiles(async directory => {
      const provider = filesystem(directory);
      await seed(provider);
      const child = spawnSync(process.execPath, [
        fileURLToPath(import.meta.url), "--crash-child", boundary, directory,
      ], { encoding: "utf-8", timeout: 15000 });
      assert.equal(child.signal, "SIGKILL", child.stderr || String(child.error));
      const wanted = boundary === "after" ? edit : old;
      checkBytes(await readFile(join(directory, "original.fig")), wanted);
      const reopened = await storageFor(filesystem(directory)).open("workspace", "original");
      checkBytes(reopened.bytes, wanted);
      checkBytes(reopened.draft, edit);
      assert.equal(reopened.recovery, boundary === "after" ? "written" : "previous");
      assert.equal(await provider.get(record("journal", "original")), null);
      assert.equal(await provider.get(record("stage", "original")), null);
      assert.deepEqual(await storageFor(filesystem(directory)).recent(), [
        { docId: "workspace", handleId: "original" },
      ]);
    }));
}

sessionTest("SIGKILL after controller autosave recovers the draft without replacing the file", () =>
  withFiles(async directory => {
    const provider = filesystem(directory);
    await seed(provider);
    const child = spawnSync(process.execPath, [
      fileURLToPath(import.meta.url), "--crash-child", "draft", directory,
    ], { encoding: "utf-8", timeout: 15000 });
    assert.equal(child.signal, "SIGKILL", child.stderr || String(child.error));
    checkBytes(await readFile(join(directory, "original.fig")), old);
    const reopened = await storageFor(filesystem(directory)).open("workspace", "original");
    checkBytes(reopened.bytes, old);
    checkBytes(reopened.draft, edit);
    assert.equal(reopened.recovery, null);
  }));

// fake-indexeddb comes with the reference checkout, so these need its node_modules.
async function browserRecords() {
  const { IDBFactory } = await import("fake-indexeddb");
  const factory = new IDBFactory();
  return () => indexedDbStorage("drafts", factory);
}

function lockManager() {
  const held = new Set();
  return {
    held,
    async request(name, _, run) {
      if (held.has(name)) return run(null);
      held.add(name);
      try { return await run({ name }); } finally { held.delete(name); }
    },
  };
}

const fig = value => bytes("fig-kiwi" + value);

function draftTab(drafts, snapshot) {
  const state = { name: "Drawing.fig", revision: 0, dirty: false };
  const tab = drafts.track("tab", { state: () => state, snapshot: snapshot ?? (async () => fig(state.revision)) });
  tab.changed();
  return {
    tab,
    edit(dirty = true) {
      state.revision++;
      state.dirty = dirty;
      tab.changed();
    },
  };
}

sessionTest("IndexedDB keeps committed records across connections and rejects stale replacements", async () => {
  const connect = await browserRecords();
  const provider = connect();
  assert.equal(await provider.get("a"), null);
  await provider.replace("a", null, old);
  checkBytes(await connect().read("a"), old);
  await assert.rejects(provider.replace("a", null, edit), { code: "conflict" });
  const expected = await versionOf(old);
  const raced = await Promise.allSettled([
    provider.replace("a", expected, edit), connect().replace("a", expected, newer),
  ]);
  assert.deepEqual(raced.map(row => row.status).sort(), ["fulfilled", "rejected"]);
  assert.equal(raced.find(row => row.status === "rejected").reason.code, "conflict");
  assert.deepEqual(await provider.keys(), ["a"]);
  await provider.remove("a");
  assert.equal(await connect().get("a"), null);
});

sessionTest("macOS Save Copy keeps a conflicting draft until a new destination acknowledges", async openDocument => {
  const { session, capture, dirty } = editedSession(openDocument);
  const files = new Map([["occupied", btoa("fig-kiwi independent")]]);
  const records = new Map();
  const draft = record("draft", "workspace");
  const state = () => ({ revision: session.ready().revision, visit: 1, dirty: dirty() });
  const adapter = nativeStorage(async ({ op, id, bytes, name }) => {
    switch (op) {
      case "read": return { data: files.get(id) };
      case "get": return { data: records.get(id) };
      case "put":
        assert.equal(name, id === draft ? "Drawing.fig" : undefined);
        records.set(id, bytes);
        break;
      case "remove": records.delete(id); break;
      case "replace":
        assert.equal(files.has(id), false);
        files.set(id, bytes);
        break;
      default: assert.fail(op);
    }
    return {};
  }, run => run(), () => ({
    session, state, projection: state,
    snapshot: async () => bytes("fig-kiwi " + text(capture())),
  }));
  adapter.opened("Drawing.fig");
  const edited = state();
  await assert.rejects(adapter.save({ ...edited, id: "occupied" }), { code: "conflict" });
  assert.deepEqual(state(), edited);
  assert.equal(atob(records.get(draft)), "fig-kiwi fixture:16");
  assert.equal(atob(files.get("occupied")), "fig-kiwi independent");
  const saved = await adapter.save({ ...edited, id: "copy" });
  assert.equal(saved.revision, edited.revision);
  assert.equal(saved.dirty, false);
  assert.equal(atob(files.get("copy")), "fig-kiwi fixture:16");
  assert.equal(records.has(draft), false);

  await assert.rejects(adapter.save({ ...saved, id: "occupied" }), { code: "conflict" });
  assert.deepEqual(state(), saved);
  assert.equal(atob(files.get("occupied")), "fig-kiwi independent");
  assert.equal(records.has(draft), false, "failed Save Copy on a clean tab left a recoverable draft");
});

for (const cleanup of ["discard", "clean", "save"]) {
  sessionTest(`macOS ${cleanup} removes the recovered draft under its original storage ID`, async openDocument => {
    const { session, dirty, undo } = editedSession(openDocument);
    const draft = record("draft", "previous-session");
    const records = new Map([[draft, btoa("fig-kiwi recovered")]]);
    const files = new Map();
    const state = () => ({ revision: session.ready().revision, visit: 1, dirty: dirty() });
    const adapter = nativeStorage(async ({ op, id, bytes, name }) => {
      switch (op) {
        case "read": return { data: files.get(id) };
        case "get": return { data: records.get(id) };
        case "put":
          if (name !== undefined) assert.deepEqual([id, name], [draft, "Drawing.fig"]);
          records.set(id, bytes);
          break;
        case "remove": records.delete(id); break;
        case "replace": files.set(id, bytes); break;
        default: assert.fail(op);
      }
      return {};
    }, run => run(), () => ({
      session, state, projection: state,
      snapshot: async () => bytes("fig-kiwi recovered"),
    }));
    adapter.opened("Drawing.fig", draft);
    await adapter.changed(state());
    assert.equal(records.get(draft), btoa("fig-kiwi recovered"));
    if (cleanup === "discard") await adapter.discard();
    if (cleanup === "clean") {
      undo();
      await adapter.changed(state());
    }
    if (cleanup === "save") {
      const saved = await adapter.save({ ...state(), id: "copy" });
      assert.equal(saved.dirty, false);
      assert.equal(atob(files.get("copy")), "fig-kiwi recovered");
    }
    assert.equal(records.has(draft), false);
    assert.equal(records.has(record("draft", "workspace")), false);
  });
}

for (const closing of [false, true]) {
  sessionTest(`an asynchronous draft snapshot ${closing ? "after close stores nothing" : "is stored"}`, async () => {
    const provider = memoryStorage();
    const doc = await storageFor(provider).new("workspace");
    const session = { ready: () => ({ doc: "workspace", incarnation: "one", revision: 1 }) };
    const snapshot = Promise.withResolvers();
    const persisted = doc.persistDraft(session, () => snapshot.promise);
    if (closing) doc.close();
    snapshot.resolve(edit);
    if (closing) await assert.rejects(persisted, { code: "stale-workspace" });
    else await persisted;
    assert.equal(text(await provider.get(record("draft", "workspace"))), closing ? null : text(edit));
  });
}

sessionTest("a browser draft follows edits and only an unowned one is recovered", async () => {
  const connect = await browserRecords(), locks = lockManager(), errors = [];
  const window = () => documentDrafts({ provider: connect(), locks, delayMs: 0, onError: e => errors.push(e) });
  const first = window(), second = window();
  const { tab, edit: change } = draftTab(first);
  await tab.flush();
  assert.equal(await connect().get(record("draft", "tab")), null);
  change();
  change();
  await tab.flush();
  assert.deepEqual(await second.recover(), []);
  first.dispose();
  await wait(0);
  const [found, ...rest] = await second.recover();
  assert.deepEqual(rest, []);
  assert.equal(found.id, "tab");
  assert.equal(found.name, "Drawing.fig");
  checkBytes(found.bytes, fig(2));
  assert.deepEqual(await second.recover(), []);
  assert.deepEqual(errors, []);
});

for (const writing of [false, true]) {
  sessionTest(`a clean browser tab drops its draft without the debounce${writing ? " while a snapshot is being written" : ""}`, async () => {
    const connect = await browserRecords(), held = gate();
    let slow = false;
    const drafts = documentDrafts({ provider: connect(), locks: lockManager(), delayMs: 60_000 });
    const { tab, edit: change } = draftTab(drafts, async () => {
      if (slow) await held.pause();
      return fig(1);
    });
    change();
    await tab.flush();
    let flushing;
    if (writing) {
      slow = true;
      change();
      flushing = tab.flush();
      await held.reached;
    }
    change(false);
    await wait(20);
    assert.equal(await connect().get(record("draft", "tab")), null);
    held.release();
    await flushing;
    await tab.flush();
    assert.equal(await connect().get(record("draft", "tab")), null);
    drafts.dispose();
  });
}

sessionTest("a saved or discarded browser tab removes its draft", async () => {
  const connect = await browserRecords(), locks = lockManager();
  const drafts = documentDrafts({ provider: connect(), locks, delayMs: 0 });
  const { tab, edit: change } = draftTab(drafts);
  change();
  await tab.flush();
  change(false);
  await tab.flush();
  assert.equal(await connect().get(record("draft", "tab")), null);
  change();
  await tab.flush();
  await tab.discard();
  assert.deepEqual(await connect().keys(), []);
  await wait(0);
  assert.equal(locks.held.size, 0);
});

sessionTest("a snapshot that arrives after discard does not restore the draft", async () => {
  const connect = await browserRecords(), snapshot = Promise.withResolvers(), errors = [];
  const drafts = documentDrafts({ provider: connect(), locks: lockManager(), delayMs: 0, onError: e => errors.push(e) });
  const started = Promise.withResolvers();
  const { tab, edit: change } = draftTab(drafts, () => { started.resolve(); return snapshot.promise; });
  change();
  await started.promise;
  const discarded = tab.discard();
  snapshot.resolve(fig(1));
  await discarded;
  await wait(10);
  assert.deepEqual(await connect().keys(), []);
  assert.deepEqual(errors, []);
});

sessionTest("an invalid or out-of-space draft snapshot leaves no orphan name and keeps the previous draft", async () => {
  const connect = await browserRecords(), locks = lockManager(), errors = [];
  let failQuota = false;
  const base = connect();
  const provider = {
    ...base,
    async put(id, data) {
      if (failQuota && id === record("draft", "tab"))
        throw Object.assign(new Error("Quota exceeded"), { name: "QuotaExceededError" });
      return base.put(id, data);
    },
  };
  const drafts = documentDrafts({ provider, locks, delayMs: 0, onError: e => errors.push(e) });
  const state = { name: "Drawing.fig", revision: 0, dirty: false };
  let payload = bytes("not-a-fig");
  const tab = drafts.track("tab", { state: () => state, snapshot: async () => payload });
  tab.changed();
  state.revision = 1; state.dirty = true;
  tab.changed();
  await tab.flush();
  assert.deepEqual(await connect().keys(), []);
  assert.equal(errors.length, 1);

  payload = fig(1);
  state.revision = 2;
  tab.changed();
  await tab.flush();
  state.name = "Renamed.fig";
  payload = fig(2);
  failQuota = true;
  state.revision = 3;
  tab.changed();
  await tab.flush();
  drafts.dispose();
  await wait(0);
  const [found] = await documentDrafts({ provider: connect(), locks }).recover();
  assert.equal(found.name, "Drawing.fig");
  checkBytes(found.bytes, fig(1));
});

sessionTest("an explicit browser draft flush saves an initially dirty revision", async () => {
  const connect = await browserRecords(), locks = lockManager();
  const drafts = documentDrafts({ provider: connect(), locks, delayMs: 60_000 });
  const state = { name: "Repaired.fig", revision: 0, dirty: true };
  const tab = drafts.track("tab", { state: () => state, snapshot: async () => fig(7) });
  tab.changed();
  assert.equal(await connect().get(record("draft", "tab")), null);
  assert.deepEqual(await tab.flush(), { ok: true });
  drafts.dispose();
  await wait(0);
  const [found] = await documentDrafts({ provider: connect(), locks }).recover();
  assert.equal(found?.name, "Repaired.fig");
  checkBytes(found.bytes, fig(7));
  assert.equal(state.dirty, true);
});

sessionTest("an explicit browser draft flush reports failure and retries the same revision", async () => {
  const connect = await browserRecords(), base = connect();
  let writes = 0;
  const provider = {
    ...base,
    put(id, value) {
      if (id === record("draft", "tab") && ++writes === 1)
        throw Object.assign(new Error("Quota exceeded"), { name: "QuotaExceededError" });
      return base.put(id, value);
    },
  };
  const drafts = documentDrafts({ provider, locks: lockManager(), delayMs: 60_000 });
  const state = { name: "Drawing.fig", revision: 0, dirty: false };
  const tab = drafts.track("tab", { state: () => state, snapshot: async () => fig(state.revision) });
  tab.changed();
  assert.deepEqual(await tab.flush(), { ok: true });
  assert.equal(writes, 0);
  Object.assign(state, { revision: 1, dirty: true });
  tab.changed();
  assert.equal((await tab.flush()).status, "out-of-space");
  assert.equal(await base.get(record("draft", "tab")), null);
  assert.deepEqual(await tab.flush(), { ok: true });
  checkBytes(await base.get(record("draft", "tab")), fig(1));
  assert.deepEqual(await tab.flush(), { ok: true });
  assert.equal(writes, 2);
  assert.equal(state.dirty, true);
  await tab.discard();
});

sessionTest("recover ignores malformed keys and prunes unowned orphan names", async () => {
  const connect = await browserRecords(), locks = lockManager();
  const provider = connect();
  await provider.put("not-json", bytes("ignored"));
  await provider.put(record("name", "ghost"), bytes("Ghost.fig"));
  await provider.put(record("draft", "real"), fig(7));
  await provider.put(record("name", "real"), bytes("Real.fig"));
  const first = documentDrafts({ provider: connect(), locks });
  const found = await first.recover();
  assert.equal(found.length, 1);
  assert.equal(found[0].id, "real");
  assert.equal(found[0].name, "Real.fig");
  checkBytes(found[0].bytes, fig(7));
  assert.equal(await connect().get(record("name", "ghost")), null);
  first.dispose();
  await wait(0);

  await provider.put(record("name", "stuck"), bytes("Stuck.fig"));
  const base = connect();
  const blocked = {
    ...base,
    async remove(id) {
      if (id === record("name", "stuck")) throw new Error("remove blocked");
      return base.remove(id);
    },
  };
  const recovered = await documentDrafts({ provider: blocked, locks }).recover();
  assert.equal(recovered.length, 1);
  assert.equal(recovered[0].id, "real");
  checkBytes(recovered[0].bytes, fig(7));
});

const cases = tests.filter(({ name, session }) => mode === "--negative-control"
  ? name.startsWith("external modification") : mode !== "--provider-only" || !session);
const { openDocument } = cases.some(({ session }) => session) ? await import("../../engine/session.mjs") : {};
assert.ok(cases.length);
for (const { name, run } of cases) {
  try {
    await run(openDocument);
    console.log("PASS", name);
  } catch (error) {
    console.error("FAIL", name);
    throw error;
  }
}
console.log("Storage:", cases.length, "passed,", tests.length - cases.length, "not selected");
