import assert from "node:assert/strict";
import { figFormat } from "@open-pencil/core/io";
import { SceneGraph } from "@open-pencil/scene-graph";
import { readComments } from "@open-pencil/scene-graph/comments";
import { openArchive } from "../../engine/archive.mjs";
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

async function using(run) {
  const relay = createLocalRoomRelay(), roomId = createRoomId();
  let hostGuid = 0, guestGuid = 0;
  const graphA = new SceneGraph(() => "4242:" + ++hostGuid);
  const graphB = new SceneGraph(() => "4243:" + ++guestGuid);
  const first = bindDocument("host", graphA), second = bindDocument("guest", graphB);
  const a = first.attach("view"), b = second.attach("view");
  const join = (session, peerId, seed, options) => openRoom({ session, roomId, peerId, seed, joinRoom: relay.joinRoom, ...options });
  try {
    await run({ relay, a, b, first, second, graphA, graphB,
      host: options => join(first, "host", true, options), guest: options => join(second, "guest", false, options) });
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

test("guest cursor, camera and following stay outside the document and end on local navigation or peer exit", () => using(f => {
  const pageId = f.a.snapshot().page, other = f.graphA.addPage("Other page").id;
  const follows = [];
  const host = f.host({ onFollowViewport: update => follows.push(update) }), guest = f.guest();
  const before = host.snapshot(), view = f.a.snapshot();
  const viewport = { x: 12, y: -3, zoom: 2 }, cursor = { x: 10, y: 20 };
  assert.equal(host.getLocalPresence(), null);
  assert.equal(host.followPeer("missing"), false);
  assert.equal(host.getFollowingPeerId(), null);
  guest.setGuestName("  Zoë\u0000  ");
  assert.equal(guest.getLocalPresence().name, "Zoë");
  assert.equal(host.getPeers()[0].presence.name, "Zoë");
  guest.setGuestName(" \t ");
  assert.equal(guest.getLocalPresence().name, "Guest");
  guest.setCursor(cursor, pageId);
  guest.setViewport(viewport, pageId);
  assert.deepEqual(guest.getLocalPresence(), { name: "Guest", pageId, cursor, viewport });
  assert.equal(host.followPeer("guest"), true);
  assert.deepEqual(follows, [{ peerId: "guest", pageId, viewport }]);
  guest.setCursor({ x: 1, y: 2 }, pageId);
  assert.equal(follows.length, 1);
  guest.setViewport(viewport, other);
  assert.deepEqual(follows.at(-1), { peerId: "guest", pageId: other, viewport });
  assert.equal(guest.getLocalPresence().cursor, null);
  host.setViewport(viewport, other, { localInteraction: false });
  assert.equal(host.getFollowingPeerId(), "guest");
  host.setViewport(viewport, other);
  assert.equal(host.getFollowingPeerId(), null);
  assert.equal(guest.setViewport({ ...viewport, zoom: 0 }, other), false);
  host.followPeer("guest");
  host.unfollow();
  assert.equal(host.getFollowingPeerId(), null);
  host.followPeer("guest");
  guest.disconnect();
  assert.equal(host.getFollowingPeerId(), null);
  assert.deepEqual(host.getPeers(), []);
  assert.equal(guest.getLocalPresence(), null);
  guest.reconnect();
  assert.deepEqual(host.getPeers(), []);
  guest.setViewport(viewport, pageId);
  host.followPeer("guest");
  assert.equal(guest.followPeer("host"), true);
  guest.leave();
  assert.equal(host.getFollowingPeerId(), null);
  assert.equal(guest.getFollowingPeerId(), null);
  assert.equal(guest.getLocalPresence(), null);
  assert.deepEqual(host.snapshot(), before);
  assert.deepEqual(f.a.snapshot(), view);
  assert.equal(host.localSaveEditCount(), 0);
  console.log("Presence proof:", JSON.stringify({ pageChanges: follows.length, stored: false, followingAfterLeave: host.getFollowingPeerId() }));
}));

test("local comments, replies and resolution use saveable document threads, not room presence", () => using(f => {
  const pageId = f.a.snapshot().page, other = f.graphA.addPage("Other page").id;
  const layer = edit(f.a, { ...shape, name: "Comment target" }).created;
  const host = f.host(), guest = f.guest();
  assert.deepEqual(host.getComments(), []);
  assert.throws(() => host.addComment({ pageId, text: "  " }), /comment text/);
  assert.throws(() => host.addComment({ pageId: "missing", text: "Draft" }), /comment/);
  assert.throws(() => host.replyToComment("missing", "Reply"), /unknown comment/);
  host.setGuestName("Reviewer");
  const id = host.addComment({ pageId, x: 6, y: 8, text: "  Check spacing  " });
  const [thread] = guest.getComments({ pageId });
  assert.deepEqual({ id: thread.id, x: thread.x, y: thread.y, author: thread.author, text: thread.text },
    { id, x: 6, y: 8, author: "Reviewer", text: "Check spacing" });
  assert.deepEqual(guest.getComments({ pageId: other }), []);
  host.resolveComment(id);
  assert.deepEqual(guest.getComments({ pageId }), []);
  assert.equal(guest.getComments({ pageId, includeResolved: true })[0].resolved, true);
  guest.setGuestName("Guest reviewer");
  guest.replyToComment(id, "  Fixed  ");
  const [replied] = host.getComments();
  assert.equal(replied.resolved, false);
  assert.deepEqual(replied.replies.map(({ author, text }) => ({ author, text })), [{ author: "Guest reviewer", text: "Fixed" }]);
  host.resolveComment(id);
  guest.reopenComment(id);
  assert.equal(host.getComments()[0].resolvedAt, null);
  edit(f.a, { kind: "undo" });
  assert.equal(f.graphA.getNode(layer), undefined);
  assert.deepEqual(readComments(f.graphA), readComments(f.graphB));
  assert.deepEqual(host.getComments(), readComments(f.graphA));
  assert.equal(f.a.snapshot().dirty, true);
  assert.equal(f.first.beginSave().complete(true), true);
  assert.equal(f.a.snapshot().dirty, false);
  guest.leave();
  assert.deepEqual(readComments(f.graphB), host.getComments());
  assert.throws(() => guest.reopenComment(id), /room document unavailable/);
}));

test("concurrent offline replies to one document thread survive reconnection", () => using(f => {
  const host = f.host(), guest = f.guest();
  const id = host.addComment({ pageId: f.a.snapshot().page, text: "Thread" });
  host.disconnect();
  guest.disconnect();
  host.replyToComment(id, "Host reply");
  guest.replyToComment(id, "Guest reply");
  replay(f.relay, host, guest);
  assert.deepEqual(guest.getComments(), host.getComments());
  const replies = host.getComments()[0].replies.map(reply => reply.text).sort();
  assert.deepEqual(replies, ["Guest reply", "Host reply"]);
  guest.disconnect();
  const [thread] = host.getComments();
  host.setComment({ ...thread, replies: thread.replies.filter(reply => reply.text === "Host reply") });
  guest.reconnect();
  f.relay.flush({ reverse: true, duplicate: true });
  assert.deepEqual(guest.getComments(), host.getComments());
  assert.deepEqual(guest.getComments()[0].replies.map(reply => reply.text), ["Host reply"]);
  console.log("Comment proof:", JSON.stringify({ replies }));
}));

test("offline replies preserve concurrent comment text and resolution edits", async () => {
  for (const initiallyResolved of [false, true]) await using(f => {
    const host = f.host(), guest = f.guest();
    const [editing, replying] = initiallyResolved ? [guest, host] : [host, guest];
    const pageId = f.a.snapshot().page;
    const id = host.addComment({ pageId, text: "Old text" });
    if (initiallyResolved) host.resolveComment(id);
    host.disconnect();
    guest.disconnect();
    const [thread] = editing.getComments({ includeResolved: true });
    editing.setComment({ ...thread, text: "Edited offline" });
    if (!initiallyResolved) editing.resolveComment(id);
    const other = replying.addComment({ pageId, text: "Advance the replying peer's clock" });
    replying.resolveComment(other);
    replying.replyToComment(id, "Offline reply");
    replay(f.relay, host, guest);
    const options = { includeResolved: true };
    assert.deepEqual(guest.getComments(options), host.getComments(options));
    const merged = host.getComments(options).find(comment => comment.id === id);
    assert.equal(merged.text, "Edited offline");
    assert.equal(merged.resolved, !initiallyResolved);
    assert.equal(merged.replies[0].text, "Offline reply");
  });
});

const deferred = () => {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
};

function microphone() {
  let stops = 0;
  const track = { enabled: true, stop() { stops++; } };
  return { track, stream: { getTracks: () => [track] }, stops: () => stops };
}

test("microphone denial and missing provider do not interrupt editing, and mute affects only local tracks", () => using(async f => {
  const mic = microphone();
  let attempts = 0;
  const host = f.host({ requestMicrophone() {
    if (++attempts === 1) return Promise.reject(new DOMException("No microphone permission", "NotAllowedError"));
    return Promise.resolve(mic.stream);
  } }), guest = f.guest();
  const before = host.snapshot();
  assert.equal(await guest.joinVoice(), false);
  assert.equal(guest.getVoiceState().status, "unavailable");
  assert.equal(await host.joinVoice(), false);
  assert.deepEqual(host.getVoiceState(), { status: "denied", muted: false });
  assert.deepEqual(host.snapshot(), before);
  edit(f.a, { ...shape, name: "Edit after denial" });
  compareDocuments(host, guest, f.a, f.b);
  assert.equal(await host.joinVoice(), true);
  assert.deepEqual(host.getVoiceState(), { status: "active", muted: false });
  host.setMuted(true);
  assert.equal(mic.track.enabled, false);
  assert.deepEqual(host.getVoiceState(), { status: "active", muted: true });
  host.setMuted(false);
  assert.equal(mic.track.enabled, true);
  assert.deepEqual(guest.getPeers(), []);
  compareDocuments(host, guest, f.a, f.b);
  host.leaveVoice();
  assert.equal(mic.stops(), 1);
  assert.deepEqual(host.getVoiceState(), { status: "idle", muted: false });
  console.log("Voice proof:", JSON.stringify({ denied: true, roomSync: true, stoppedTracks: mic.stops() }));
}));

test("voice teardown stops active and late tracks, and foreground reconnect publishes offline edits", async () => {
  const teardown = {
    leaveVoice: room => room.leaveVoice(),
    disconnect: room => room.disconnect(),
    background: room => room.setBackgrounded(true),
    leave: room => room.leave(),
  };
  for (const [action, stop] of Object.entries(teardown)) {
    for (const pending of [false, true]) await using(async f => {
      const mic = microphone(), permission = deferred();
      let requests = 0;
      const host = f.host({ requestMicrophone() {
        requests++;
        return pending ? permission.promise : Promise.resolve(mic.stream);
      } }), guest = f.guest();
      const id = edit(f.a, { ...shape, name: "Reconnect edit" }).created;
      host.setGuestName("Present");
      const joining = host.joinVoice();
      if (pending) {
        const alsoJoining = host.joinVoice();
        await Promise.resolve();
        assert.equal(requests, 1);
        assert.equal(host.getVoiceState().status, "requesting");
        stop(host);
        permission.resolve(mic.stream);
        assert.equal(await joining, false, action);
        assert.equal(await alsoJoining, false, action);
      } else {
        assert.equal(await joining, true, action);
        stop(host);
      }
      assert.equal(mic.stops(), 1, action);
      assert.deepEqual(host.getVoiceState(), { status: "idle", muted: false }, action);
      if (action === "leaveVoice") {
        assert.equal(guest.getPeers().length, 1);
        return;
      }
      assert.equal(host.getLocalPresence(), null);
      assert.deepEqual(guest.getPeers(), []);
      assert.equal(await host.joinVoice(), false);
      if (action === "background") {
        host.reconnect();
        guest.setGuestName("Remote");
        assert.deepEqual(host.getPeers(), []);
        edit(f.a, move(id, 72));
        assert.equal(rows(f.b)[0].x, 16);
        host.setBackgrounded(false);
        compareDocuments(host, guest, f.a, f.b);
        assert.equal(rows(f.b)[0].x, 72);
        assert.equal(requests, 1);
        assert.equal(host.getVoiceState().status, "idle");
      }
    });
  }
});

test("a stale FIG page load cannot touch a newer room snapshot or a detached local copy", async () => {
  const source = new SceneGraph();
  const first = source.createNode("RECTANGLE", source.getPages()[0].id, { x: 16 });
  const later = source.addPage("Later"), last = source.addPage("Last");
  const layer = source.createNode("RECTANGLE", later.id, { name: "Loaded only on demand" });
  source.createNode("RECTANGLE", last.id, { name: "Still detached" });
  const archive = await openArchive((await figFormat.writeDocument(source)).data);
  const session = bindDocument("archive host", archive.graph), guestSession = fixtureSession("archive guest", 4244);
  const a = session.attach("view"), b = guestSession.attach("view");
  const { joinRoom } = createLocalRoomRelay(), roomId = createRoomId();
  try {
    const host = openRoom({ session, roomId, peerId: "host", seed: true, joinRoom });
    const guest = openRoom({ session: guestSession, roomId, peerId: "guest", joinRoom });
    const delayed = deferred();
    const stale = host.loadPage(later.id, () => delayed.promise);
    edit(b, move(first.id, 120));
    const newer = host.snapshot();
    delayed.resolve();
    assert.equal(await stale, false);
    assert.equal(archive.pending(later.id), true);
    assert.deepEqual(host.snapshot(), newer);
    assert.equal(archive.graph.getNode(layer.id), undefined);
    assert.equal(await host.loadPage("missing"), false);
    await assert.rejects(host.loadPage(later.id, () => Promise.reject(Error("reader unavailable"))), /reader unavailable/);
    assert.equal(await host.loadPage(later.id), true);
    assert.equal(archive.pending(later.id), false);
    assert.equal(archive.graph.getNode(layer.id).name, "Loaded only on demand");
    assert.equal(host.localSaveEditCount(), 0);
    assert.equal(rows(a)[0].x, 120);
    compareDocuments(host, guest, a, b);
    const detached = deferred();
    const late = host.loadPage(last.id, () => detached.promise);
    host.leave();
    detached.resolve();
    assert.equal(await late, false);
    assert.equal(archive.pending(last.id), true);
    assert.equal(archive.load(last.id), true);
    console.log("File-load proof:", JSON.stringify({ newerX: rows(a)[0].x, currentApplied: true, detachedApplied: false }));
  } finally {
    session.close();
    guestSession.close();
    archive.close();
  }
});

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
    await run();
    console.log("PASS", name);
    passed++;
  } catch (error) {
    console.error("FAIL", name, error.message);
    failed++;
  }
}
console.log(JSON.stringify({ passed, failed, networkRequests: requests, negativeControl: control }));
if (failed || requests) process.exitCode = 1;
