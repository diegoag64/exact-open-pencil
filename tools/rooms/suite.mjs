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

function replay(relay, host, guest) {
  relay.setBuffered(true);
  guest.reconnect();
  host.reconnect();
  assert.ok(relay.flush({ reverse: true, duplicate: true }) >= 4);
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
  assert.deepEqual(rows(a).filter(row => [left, middle, right].includes(row.id)).map(row => row.id), [right, middle, left]);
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

test("converting a frame propagates its new type and keeps its children in place", () => using(f => {
  const { a, b, graphB } = f;
  const frame = edit(a, { ...shape, shape: "FRAME", name: "Badge" }).created;
  const child = edit(a, { ...shape, name: "Badge child", parentId: frame }).created;
  const host = f.host(), guest = f.guest();
  assert.equal(graphB.getNode(frame).type, "FRAME");
  assert.equal(edit(a, { kind: "componentCreate", ids: [frame] }).created, frame);
  assert.equal(graphB.getNode(frame).type, "COMPONENT");
  assert.equal(graphB.getNode(child).parentId, frame);
  assert.equal(b.snapshot().undo, null);
  compareDocuments(host, guest, a, b);
}));

test("offline append stays after siblings whose order keys outlasted earlier deletions", () => using(f => {
  const { a, b, relay, graphA, graphB } = f;
  const page = a.snapshot().page;
  const first = edit(a, { ...shape, name: "First" }).created;
  const second = edit(a, { ...shape, name: "Second" }).created;
  const third = edit(a, { ...shape, name: "Third" }).created;
  const last = edit(a, { ...shape, name: "Last" }).created;
  const host = f.host(), guest = f.guest();
  host.disconnect();
  guest.disconnect();
  edit(a, { kind: "delete", id: first });
  edit(a, { kind: "delete", id: second });
  edit(b, move(third, 32));
  edit(b, move(third, 64));
  edit(b, { kind: "reparent", id: last, parentId: page, index: 0 });
  replay(relay, host, guest);
  assert.deepEqual(graphA.getNode(page).childIds, [last, third]);
  host.disconnect();
  const appended = edit(a, { ...shape, name: "Appended" }).created;
  replay(relay, host, guest);
  assert.deepEqual(graphB.getNode(page).childIds, [last, third, appended]);
  compareDocuments(host, guest, a, b);
}));

test("a sibling deletion does not override a concurrent move to another frame", () => using(f => {
  const { a, b, relay, graphA, graphB } = f;
  const removed = edit(a, { ...shape, name: "Removed" }).created;
  const moved = edit(a, { ...shape, name: "Moved" }).created;
  const frame = edit(a, { ...shape, shape: "FRAME", name: "Destination" }).created;
  const host = f.host(), guest = f.guest();
  host.disconnect();
  guest.disconnect();
  edit(a, { kind: "delete", id: removed });
  edit(b, { kind: "reparent", id: moved, parentId: frame });
  replay(relay, host, guest);
  assert.equal(graphA.getNode(moved).parentId, frame);
  assert.equal(graphB.getNode(moved).parentId, frame);
  assert.equal(graphA.getNode(removed), undefined);
  compareDocuments(host, guest, a, b);
}));

test("a newer adjacent reorder wins over an older reparent of the moved sibling", () => using(f => {
  const { a, b, relay, graphA, graphB } = f;
  const page = a.snapshot().page;
  const moved = edit(a, { ...shape, name: "Moved" }).created;
  const stationary = edit(a, { ...shape, name: "Stationary" }).created;
  const frame = edit(a, { ...shape, shape: "FRAME", name: "Destination" }).created;
  const host = f.host(), guest = f.guest();
  const stationaryKey = host.snapshot().nodes.find(node => node.id === stationary).orderKey;
  host.disconnect();
  guest.disconnect();
  edit(a, { kind: "reparent", id: moved, parentId: frame });
  edit(b, move(stationary, 72));
  edit(b, { kind: "reparent", id: moved, parentId: page, index: 1 });
  assert.deepEqual(graphB.getNode(page).childIds, [stationary, moved, frame]);
  replay(relay, host, guest);
  assert.deepEqual(graphA.getNode(page).childIds, [stationary, moved, frame]);
  assert.deepEqual(graphA.getNode(frame).childIds, []);
  assert.equal(host.snapshot().nodes.find(node => node.id === stationary).orderKey, stationaryKey);
  compareDocuments(host, guest, a, b);
}));

test("rekeying tied siblings does not override a concurrent move to another frame", () => using(f => {
  const { a, b, relay, graphA, graphB } = f;
  const page = a.snapshot().page;
  const frame = edit(a, { ...shape, shape: "FRAME", name: "Destination" }).created;
  const child = edit(a, { ...shape, parentId: frame, name: "Existing child" }).created;
  const dragged = edit(a, { ...shape, name: "Dragged" }).created;
  const host = f.host(), guest = f.guest();
  const key = (room, id) => room.snapshot().nodes.find(node => node.id === id).orderKey;
  host.disconnect();
  guest.disconnect();
  const left = edit(a, { ...shape, name: "Left anchor" }).created;
  const right = edit(b, { ...shape, name: "Right anchor" }).created;
  replay(relay, host, guest);
  assert.equal(key(host, left), key(host, right));
  assert.deepEqual(graphA.getNode(page).childIds, [frame, dragged, left, right]);
  compareDocuments(host, guest, a, b);

  host.disconnect();
  guest.disconnect();
  edit(b, { kind: "reparent", id: right, parentId: frame, index: 0 });
  const frameKey = key(guest, right);
  edit(a, move(left, 72));
  const oldKey = key(host, right);
  edit(a, { kind: "reparent", id: dragged, parentId: page, index: 2 });
  assert.deepEqual(graphA.getNode(page).childIds, [frame, left, dragged, right]);
  assert.notEqual(key(host, right), oldKey);
  replay(relay, host, guest);

  for (const graph of [graphA, graphB]) {
    assert.deepEqual(graph.getNode(page).childIds, [frame, left, dragged]);
    assert.deepEqual(graph.getNode(frame).childIds, [right, child]);
  }
  assert.equal(key(host, right), frameKey);
  compareDocuments(host, guest, a, b);
}));

test("concurrent frame moves break only the losing edge within the cycle", () => using(f => {
  const { a, b, relay, graphA, graphB } = f;
  const page = a.snapshot().page;
  const child = edit(a, { ...shape, name: "Earlier child" }).created;
  const frameA = edit(a, { ...shape, shape: "FRAME", name: "Frame A" }).created;
  const frameB = edit(a, { ...shape, shape: "FRAME", name: "Frame B" }).created;
  edit(a, { kind: "reparent", id: child, parentId: frameA });
  assert.ok(child < frameA && child < frameB);
  const host = f.host(), guest = f.guest();
  host.disconnect();
  guest.disconnect();
  edit(a, { kind: "reparent", id: frameA, parentId: frameB });
  edit(b, move(frameB, 64));
  edit(b, { kind: "reparent", id: frameB, parentId: frameA });
  replay(relay, host, guest);
  for (const graph of [graphA, graphB]) {
    assert.equal(graph.getNode(child).parentId, frameA);
    assert.equal(graph.getNode(frameA).parentId, page);
    assert.equal(graph.getNode(frameB).parentId, frameA);
  }
  compareDocuments(host, guest, a, b);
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
