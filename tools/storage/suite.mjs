import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmod, mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { fileStorage } from "../../engine/storage-file.mjs";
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
  const { session, capture } = editedSession(openDocument, doc.docId);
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
