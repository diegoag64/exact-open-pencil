import assert from "node:assert/strict";
import { SceneGraph } from "@open-pencil/scene-graph";
import { readComments } from "@open-pencil/scene-graph/comments";
import { bindDocument, openDocument } from "../../engine/session.mjs";
import {
  createLocalRoomRelay, createRoomId, createRoomLink, isRoomId, openRoom, parseRoomLink, ROOM_LINK_DISCLOSURE,
} from "../../engine/rooms.mjs";

const tests = [];
const test = (name, run) => tests.push({ name, run });
const shape = { kind: "create", x: 16, y: 20, width: 80, height: 60 };
const move = (id, x) => ({ kind: "move", id, x, y: 20 });
const edit = (view, intent) => {
  const result = view.apply(view.request(intent));
  assert.equal(result.reason, undefined, JSON.stringify(result));
  return result;
};
const rows = view => view.snapshot().rows;
const fixtureSession = (peer, id) => {
  let guid = 0;
  return openDocument(peer, () => id + ":" + ++guid);
};
const comment = (id, pageId, text) => ({
  id, pageId, text, x: 3, y: 4, author: "Guest", createdAt: "2026-01-01T00:00:00Z",
  updatedAt: "2026-01-01T00:00:00Z", resolved: false, replies: [],
});

function using(run) {
  const relay = createLocalRoomRelay(), roomId = createRoomId();
  let hostGuid = 0, guestGuid = 0;
  const graphA = new SceneGraph(() => "4242:" + ++hostGuid);
  const graphB = new SceneGraph(() => "4243:" + ++guestGuid);
  const first = bindDocument("host", graphA), second = bindDocument("guest", graphB);
  const a = first.attach("view"), b = second.attach("view");
  const join = (session, peerId, seed) => openRoom({ session, roomId, peerId, seed, joinRoom: relay.joinRoom });
  try {
    run({ relay, a, b, first, second, graphA, graphB,
      host: () => join(first, "host", true), guest: () => join(second, "guest") });
  } finally {
    first.close();
    second.close();
  }
}

function compareDocuments(host, guest, a, b) {
  assert.deepEqual(rows(b), rows(a), "real DocumentSession projections diverged");
  assert.deepEqual(guest.snapshot(), host.snapshot(), "normalized room documents diverged");
}

test("account-free link round-trip, disclosure and offline local editing", () => {
  const id = createRoomId();
  assert.ok(isRoomId(id));
  assert.notEqual(id, createRoomId());
  assert.equal(parseRoomLink(id), id);
  assert.equal(parseRoomLink(createRoomLink("https://design.example/editor?lang=fr#tab", id)), id);
  assert.equal(parseRoomLink("https://design.example/editor#room=" + id), id);
  assert.equal(parseRoomLink("?room=" + id), id);
  assert.equal(parseRoomLink("#room=" + id), id);
  assert.match(ROOM_LINK_DISCLOSURE, /Anyone holding this link can edit/);
  for (const bad of ["", "short", "file:///editor?room=" + id, "https://user@design.example/?room=" + id,
    "https://design.example/?room=" + id + "#room=" + id])
    assert.equal(parseRoomLink(bad), null);
  assert.throws(() => createRoomLink("https://design.example/", "bad id"), /invalid room id/);
  const first = fixtureSession("offline", 4244);
  const a = first.attach("local");
  try {
    edit(a, { ...shape, name: "Local only" });
    assert.equal(rows(a)[0].name, "Local only");
    assert.equal(first.beginSave().complete(true), true);
    assert.equal(a.snapshot().dirty, false);
    edit(a, { kind: "undo" });
    assert.deepEqual(rows(a), []);
  } finally {
    first.close();
  }
});

test("initial seed and live edit change the guest graph, not guest undo or save-edit count", () => using(f => {
  const { a, b, first, second } = f;
  const id = edit(a, { ...shape, name: "Seeded rectangle" }).created;
  const host = f.host(), guest = f.guest();
  assert.equal(a.snapshot().page, b.snapshot().page);
  assert.equal(host.localSaveEditCount(), 0);
  assert.equal(guest.localSaveEditCount(), 0);
  assert.equal(b.snapshot().dirty, false);
  compareDocuments(host, guest, a, b);
  const stale = b.request(move(id, 100));
  edit(a, move(id, 72));
  assert.equal(b.apply(stale).reason, "stale");
  assert.equal(host.localSaveEditCount(), 1);
  assert.equal(guest.localSaveEditCount(), 0);
  assert.equal(b.snapshot().undo, null);
  assert.equal(b.apply(b.request({ kind: "undo" })).reason, "empty-history");
  assert.equal(b.snapshot().dirty, false);
  const pageId = a.snapshot().page;
  host.setComment(comment("first", pageId, "Visible document comment"));
  assert.equal(host.localSaveEditCount(), 2);
  assert.equal(guest.localSaveEditCount(), 0);
  assert.equal(first.beginSave().complete(true), true);
  assert.equal(second.beginSave().complete(true), true);
  compareDocuments(host, guest, a, b);
}));

test("empty join and pending local edits preserve the local session", () => using(f => {
  const waiting = f.guest();
  assert.equal(waiting.snapshot(), null);
  assert.deepEqual(waiting.getPeers(), []);
  edit(f.b, { ...shape, name: "Keep this draft" });
  f.host();
  assert.equal(rows(f.b)[0].name, "Keep this draft");
  assert.equal(waiting.setPresence({}), false);
  assert.throws(() => f.guest(), /fresh document/);
}));

test("presence stays in memory and stale cursor messages do not survive disconnect", () => using(f => {
  const host = f.host(), guest = f.guest();
  const saved = JSON.stringify(host.snapshot()), view = f.a.snapshot();
  f.relay.setBuffered(true);
  guest.setPresence({ name: "Private cursor", cursor: { x: 1, y: 2 } });
  guest.setPresence({ name: "Private cursor", cursor: { x: 5, y: 6 } });
  assert.equal(f.relay.flush({ reverse: true, duplicate: true }), 4);
  assert.deepEqual(host.getPeers(), [{ peerId: "guest", presence: { name: "Private cursor", cursor: { x: 5, y: 6 } } }]);
  assert.equal(JSON.stringify(host.snapshot()), saved);
  assert.deepEqual(f.a.snapshot(), view);
  guest.setPresence({ name: "Old packet" });
  guest.disconnect();
  assert.deepEqual(host.getPeers(), []);
  assert.deepEqual(guest.getPeers(), []);
  guest.reconnect();
  f.relay.flush({ reverse: true, duplicate: true });
  assert.deepEqual(host.getPeers(), []);
  guest.setPresence({ name: "Present before leave" });
  f.relay.flush();
  assert.equal(host.getPeers().length, 1);
  guest.leave();
  assert.deepEqual(host.getPeers(), []);
  assert.deepEqual(guest.getPeers(), []);
}));

test("disconnected reorder, field edits, delete-parent and comments converge under replay", () => using(f => {
  const { a, b, relay } = f;
  const pageId = a.snapshot().page;
  const left = edit(a, { ...shape, name: "Left" }).created;
  const middle = edit(a, { ...shape, name: "Middle" }).created;
  const right = edit(a, { ...shape, name: "Right" }).created;
  const parent = edit(a, { ...shape, shape: "FRAME", name: "Delete me" }).created;
  const nested = edit(a, { ...shape, parentId: parent, name: "Under deletion" }).created;
  const host = f.host(), guest = f.guest();
  host.disconnect();
  guest.disconnect();
  edit(a, { kind: "reparent", id: right, parentId: pageId, index: 0 });
  edit(b, { kind: "reparent", id: left, parentId: pageId, index: 2 });
  edit(a, move(middle, 90));
  edit(b, { kind: "opacity", id: middle, value: 0.5, gesture: "room" });
  const orphan = edit(b, { ...shape, name: "Concurrent child", parentId: parent }).created;
  edit(a, { kind: "delete", id: parent });
  host.setComment(comment("host-comment", pageId, "Keep the host's comment"));
  guest.setComment(comment("guest-comment", pageId, "Keep the guest's comment"));
  assert.notDeepEqual(rows(a), rows(b));
  relay.setBuffered(true);
  guest.reconnect();
  host.reconnect();
  edit(a, move(middle, 100));
  edit(a, move(middle, 120));
  assert.ok(relay.flush({ reverse: true, duplicate: true }) >= 8);
  compareDocuments(host, guest, a, b);
  const converged = host.snapshot();
  assert.deepEqual(rows(a).filter(row => [left, middle, right].includes(row.id)).map(row => row.id), [right, left, middle]);
  assert.equal(rows(b).find(row => row.id === middle).x, 120);
  assert.equal(rows(b).find(row => row.id === middle).opacity, 0.5);
  assert.equal(converged.nodes.some(node => node.id === parent || node.id === nested), false);
  assert.equal(converged.nodes.find(node => node.id === orphan).parentId, pageId);
  assert.deepEqual(converged.comments.map(thread => thread.id), ["guest-comment", "host-comment"]);
  assert.deepEqual(readComments(f.graphA), converged.comments);
  assert.deepEqual(readComments(f.graphB), converged.comments);
  console.log("Converged:", JSON.stringify({ order: rows(b).map(row => row.name),
    middle: { x: 120, opacity: 0.5 }, comments: converged.comments.map(thread => thread.id) }));
}));

test("leave removes the peer and prevents subsequent room edits changing its local copy", () => using(f => {
  const { a, b, second, relay } = f;
  const id = edit(a, { ...shape, name: "Keep after leave" }).created;
  const host = f.host(), guest = f.guest();
  relay.setBuffered(true);
  edit(a, move(id, 29));
  guest.leave();
  guest.reconnect();
  relay.flush({ duplicate: true, reverse: true });
  const detached = b.snapshot(), roomCopy = guest.snapshot();
  edit(a, move(id, 86));
  relay.flush();
  assert.deepEqual(b.snapshot(), detached);
  assert.deepEqual(guest.snapshot(), roomCopy);
  assert.notDeepEqual(host.snapshot(), roomCopy);
  assert.equal(second.beginSave().complete(true), true);
  edit(b, move(id, 55));
  assert.equal(rows(b)[0].x, 55);
  assert.equal(rows(a)[0].x, 86);
}));

const negative = () => using(f => {
  const id = edit(f.a, { ...shape, name: "Negative control" }).created;
  const host = f.host(), guest = f.guest();
  compareDocuments(host, guest, f.a, f.b);
  f.relay.setBuffered(true);
  edit(f.a, move(id, 120));
  assert.equal(f.relay.flush({ drop: ({ from, to, kind }) =>
    from === "host" && to === "guest" && kind === "document" }), 0);
  console.log("Injected dropped document update:", JSON.stringify({ hostX: rows(f.a)[0].x, guestX: rows(f.b)[0].x }));
  compareDocuments(host, guest, f.a, f.b);
});

const control = process.argv[2] === "--negative-control";
let passed = 0, failed = 0, requests = 0;
globalThis.fetch = () => {
  requests++;
  throw new Error("network request must not be made by room probes");
};
console.log("Session: real engine/session.mjs");
for (const { name, run } of control ? [{ name: "dropped update is detected", run: negative }] : tests) {
  try {
    run();
    console.log("PASS", name);
    passed++;
  } catch (error) {
    console.error("FAIL", name, error.message);
    failed++;
  }
}
console.log(JSON.stringify({ passed, failed, networkRequests: requests, negativeControl: control }));
if (failed || requests) process.exitCode = 1;
