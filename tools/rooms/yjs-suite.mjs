import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { openCollabRoom } from "@open-pencil/collab";
import { createEditor } from "@open-pencil/core";
import { figFormat } from "@open-pencil/core/io";
import { populateFigPage } from "@open-pencil/core/io/formats/fig";
import { SceneGraph } from "@open-pencil/scene-graph";
import { readComments, writeComments } from "@open-pencil/scene-graph/comments";
import * as Y from "yjs";
import { openArchive } from "../../engine/archive.mjs";
import { createRoomId, createRoomLink, isRoomId, parseRoomLink, ROOM_LINK_DISCLOSURE } from "../../engine/room-info.mjs";
import { bindDocument } from "../../engine/session.mjs";
import { openYjsRoom } from "../../engine/yjs-room.mjs";
import { createCollabRelay } from "./yjs-relay.mjs";

let networkRequests = 0;
const refuseNetwork = function () {
  networkRequests++;
  throw new Error("room checks make no network requests");
};
globalThis.fetch = refuseNetwork;
globalThis.WebSocket = refuseNetwork;

const tests = [];
const test = (name, run) => tests.push({ name, run });
const hash = bytes => createHash("sha256").update(bytes).digest("hex");
const PIXEL = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3, 4]);
const PIXEL_HASH = createHash("sha1").update(PIXEL).digest("hex");
const PHOTO = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 9, 8, 7, 6]);
const PHOTO_HASH = createHash("sha1").update(PHOTO).digest("hex");
const imageFill = imageHash => [{ type: "IMAGE", imageHash, imageScaleMode: "FILL",
  color: { r: 0, g: 0, b: 0, a: 1 }, opacity: 1, visible: true }];

// The reference peer: pinned Core and the pinned room, with none of Exact's engine.
function referencePeer(graph = new SceneGraph()) {
  const editor = createEditor({ graph });
  return {
    editor,
    graph,
    room: {
      get graph() { return editor.graph; },
      isReadOnly: () => false,
      onEditorEvent: editor.onEditorEvent,
      requestRender: editor.requestRender,
      refreshVariables: scope => editor.refreshVariables(scope),
      refreshDocumentSettings: () => editor.refreshDocumentSettings(),
      adoptChanges: apply => apply(),
      get currentPageId() { return editor.state.currentPageId; },
      switchPage: async id => { editor.state.currentPageId = id; },
      documentName: "Shared design",
      setDocumentName() {},
      onDocumentRenamed: () => () => {},
    },
  };
}

function tree(graph, id = graph.rootId) {
  const node = graph.getNode(id);
  return {
    id, type: node.type, name: id === graph.rootId ? "" : node.name,
    ...(node.type !== "DOCUMENT" && node.type !== "CANVAS" && {
      x: node.x, y: node.y, width: node.width, height: node.height,
      fills: node.fills.map(fill => fill.imageHash ?? fill.color),
    }),
    ...(node.componentId && { componentId: node.componentId }),
    children: node.childIds.map(child => tree(graph, child)),
  };
}
// FIG round trips assign their own ids.
const shape = node => ({ type: node.type, name: node.name, x: node.x, y: node.y, width: node.width,
  height: node.height, fills: node.fills, children: node.children.map(shape) });
const resources = graph => ({
  images: Object.fromEntries([...graph.images].map(([name, bytes]) => [name, hash(bytes)]).sort()),
  variables: structuredClone([...graph.variables.values()].sort((a, b) => a.id.localeCompare(b.id))),
});
const state = graph => ({ tree: tree(graph), comments: readComments(graph), ...resources(graph) });
const named = (graph, name) => [...graph.getAllNodes()].find(node => node.name === name &&
  graph.closest(node.id, parent => parent.id === graph.rootId));
const reply = (id, text, day) => ({ id, author: text, text, createdAt: `2026-01-0${day}T00:00:00Z` });
const withReply = (graph, entry) => {
  const [thread] = readComments(graph);
  return { ...thread, replies: [...thread.replies, entry] };
};

function sourceGraph() {
  const graph = new SceneGraph();
  const page = graph.getPages()[0].id;
  for (const [index, name] of ["Left", "Middle", "Right"].entries())
    graph.createNode("RECTANGLE", page, { name, x: index * 100, width: 80, height: 60 });
  const parent = graph.createNode("FRAME", page, { name: "Delete me", y: 100, width: 200, height: 200 });
  graph.createNode("RECTANGLE", parent.id, { name: "Under deletion", width: 20, height: 20 });
  graph.createNode("RECTANGLE", parent.id, { name: "Moved out", width: 20, height: 20 });
  const component = graph.createNode("COMPONENT", page, { name: "Card", y: 400, width: 100, height: 100 });
  graph.createNode("RECTANGLE", component.id, { name: "Card art", width: 40, height: 40, fills: imageFill(PIXEL_HASH) });
  graph.images.set(PIXEL_HASH, PIXEL);
  graph.createInstance(component.id, page, { name: "Card instance", x: 200, y: 400 });
  const collection = graph.createCollection("Theme");
  graph.createVariable("Spacing", "FLOAT", collection.id, 8);
  return graph;
}

async function converge(run) {
  const relay = createCollabRelay(), roomId = createRoomId();
  const sessions = [], rooms = [];
  const exact = (peer, graph = new SceneGraph()) => {
    const session = bindDocument(peer, graph);
    sessions.push(session);
    return { session, graph, view: session.attach("view"),
      join: options => {
        const room = openYjsRoom({ roomId, session, joinRoom: relay.join(peer), ...options });
        rooms.push(room);
        return room;
      } };
  };
  const reference = (graph, { share = false } = {}) => {
    const peer = referencePeer(graph);
    peer.collab = openCollabRoom({ roomId, editor: peer.room, joinRoom: relay.join("reference") });
    rooms.push(peer.collab);
    if (share) peer.collab.shareDocument();
    return peer;
  };
  try {
    await run({ relay, exact, reference });
  } finally {
    for (const room of rooms) (room.leave ?? room.dispose)();
    for (const session of sessions) session.close();
  }
}

const apply = (view, intent) => {
  const result = view.apply(view.request(intent));
  assert.equal(result.reason, undefined, JSON.stringify(result));
  return result;
};

test("Exact and reference peers converge after concurrent offline edits and replay", () => converge(async f => {
  const source = sourceGraph();
  const host = f.exact("exact", source);
  const comment = { id: "thread", pageId: source.getPages()[0].id, text: "Visible comment", x: 1, y: 2,
    author: "Exact", createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-01T00:00:00Z",
    resolved: false, replies: [] };
  const deletedIds = [];
  const expectedDeleted = ["Delete me", "Under deletion"].map(name => named(source, name).id);
  const exactRoom = host.join({ seed: true,
    onDocumentChange: ids => deletedIds.push(...ids),
    requestMicrophone: async () => { throw Object.assign(new Error("denied"), { name: "NotAllowedError" }); } });
  exactRoom.setComment(comment);
  const peer = f.reference();
  await f.relay.settle();
  assert.equal(peer.collab.hasDocument(), true, "reference peer received no document");
  assert.deepEqual(state(peer.graph), state(source), "seeded documents diverged");

  f.relay.disconnect("exact");
  const page = source.getPages()[0].id;
  apply(host.view, { kind: "reparent", id: named(source, "Right").id, parentId: page, index: 0 });
  apply(host.view, { kind: "move", id: named(source, "Left").id, x: 12, y: 34 });
  exactRoom.setComment(withReply(source, reply("exact-reply", "Exact", 2)));

  const remote = peer.graph;
  remote.insertChildAt(named(remote, "Middle").id, page, remote.getNode(page).childIds.length);
  const art = remote.getChildren(named(remote, "Card instance").id)[0];
  peer.editor.updateNodeWithUndo(art.id, { x: 7, y: 9 }, "Edit instance");
  remote.reparentNode(named(remote, "Moved out").id, page);
  peer.editor.select([named(remote, "Delete me").id]);
  peer.editor.deleteSelected();
  remote.images.set(PHOTO_HASH, PHOTO);
  peer.editor.createShape("RECTANGLE", 500, 0, 50, 50, page);
  const added = remote.getChildren(page).at(-1);
  peer.editor.updateNodeWithUndo(added.id, { name: "Photo", fills: imageFill(PHOTO_HASH) }, "Place photo");
  const [spacing] = remote.variables.values();
  peer.editor.updateVariableValue(spacing.id, Object.keys(spacing.valuesByMode)[0], 16);
  writeComments(remote, [withReply(remote, reply("reference-reply", "Reference", 3))]);
  await f.relay.settle();
  assert.notDeepEqual(tree(source), tree(remote), "offline peers must not exchange edits");

  f.relay.reconnect("exact");
  assert.ok(await f.relay.settle({ reverse: true, duplicate: true }) >= 8);
  assert.deepEqual(state(remote), state(source), "peers diverged after reconnection");
  const order = source.getChildren(page).map(node => node.name);
  assert.equal(order[0], "Right");
  assert.ok(order.indexOf("Middle") > order.indexOf("Left"));
  assert.equal(named(source, "Delete me"), undefined);
  assert.equal(named(source, "Under deletion"), undefined);
  assert.equal(named(source, "Moved out").parentId, page);
  assert.deepEqual(deletedIds.sort(), expectedDeleted.sort(), "only the lost subtree should cancel moves");
  assert.equal(named(source, "Left").x, 12);
  const synced = source.getChildren(named(source, "Card instance").id)[0];
  assert.deepEqual([synced.x, synced.y], [7, 9]);
  assert.equal(source.images.size, 2);
  assert.equal(hash(source.images.get(PHOTO_HASH)), hash(PHOTO));
  assert.equal([...source.variables.values()][0].valuesByMode[Object.keys(spacing.valuesByMode)[0]], 16);
  assert.deepEqual(readComments(source)[0].replies.map(entry => entry.id).sort(), ["exact-reply", "reference-reply"]);

  console.log("Yjs converged: " + JSON.stringify({ order,
    replies: readComments(source)[0].replies.map(entry => entry.id),
    images: Object.values(resources(source).images).map(digest => digest.slice(0, 12)) }));

  // Undo stays with the peer that made the edit.
  apply(host.view, { kind: "undo" });
  apply(host.view, { kind: "undo" });
  await f.relay.settle();
  assert.equal(host.view.snapshot().undo, null);
  assert.equal(named(remote, "Left").x, 0);
  assert.equal(named(remote, "Photo").x, 500);
  assert.deepEqual(state(remote), state(source), "undo diverged the peers");

  exactRoom.setGuestName("Transient Exact Guest");
  const selection = [named(source, "Left").id, named(source, "Photo").id];
  exactRoom.setViewport({ x: 0, y: 0, zoom: 1 }, page, { selection });
  exactRoom.setCursor({ x: 3, y: 4 }, page);
  peer.collab.awareness.setLocalStateField("user", { name: "Transient Reference Guest" });
  peer.collab.awareness.setLocalStateField("cursor", { x: 17, y: 27, pageId: page });
  peer.collab.awareness.setLocalStateField("selection", selection);
  await f.relay.settle();
  const seen = [...peer.collab.awareness.getStates().values()].find(value => value.user?.name === "Transient Exact Guest");
  assert.deepEqual(seen?.selection, selection);
  assert.deepEqual(exactRoom.getPeers()[0].presence.selection, selection);
  for (const invalid of ["all", [selection[0], 42], ["x".repeat(65)], Array(257).fill(selection[0])]) {
    peer.collab.awareness.setLocalStateField("selection", invalid);
    await f.relay.settle();
    const { presence } = exactRoom.getPeers()[0];
    assert.equal(presence.selection, undefined);
    assert.deepEqual(presence.cursor, { x: 17, y: 27 });
  }
  assert.equal(await exactRoom.joinVoice(), false);
  assert.equal(exactRoom.getVoiceState().status, "denied");
  const persisted = Buffer.from(Y.encodeStateAsUpdate(peer.collab.ydoc)).toString("latin1");
  assert.equal(persisted.includes("Transient"), false, "presence entered the room document");

  const before = state(source);
  exactRoom.leave();
  const copy = new Uint8Array((await figFormat.writeDocument(source)).data);
  assert.equal(Buffer.from(copy).toString("latin1").includes("Transient"), false);
  peer.editor.updateNodeWithUndo(named(remote, "Left").id, { x: 999 }, "Later edit");
  await f.relay.settle();
  assert.deepEqual(state(source), before, "a later peer edit changed the detached document");
  const reopened = await openArchive(copy);
  for (const candidate of reopened.graph.getPages()) reopened.load(candidate.id);
  assert.deepEqual(shape(tree(reopened.graph)).children[0], shape(before.tree).children[0],
    "the saved local copy differs from the detached document");
  assert.deepEqual(resources(reopened.graph).images, before.images);
  assert.deepEqual([...reopened.graph.variables.values()].map(v => [v.name, Object.values(v.valuesByMode)]),
    [["Spacing", [16]]]);
  assert.deepEqual(readComments(reopened.graph).map(entry => entry.replies.map(r => r.id).sort()),
    [["exact-reply", "reference-reply"]]);
  apply(host.view, { kind: "move", id: named(source, "Left").id, x: 5, y: 5 });
}));

test("a fresh Exact guest takes a reference document and edits it both ways", () => converge(async f => {
  const source = sourceGraph();
  const owner = f.reference(source, { share: true });
  const guest = f.exact("exact");
  const room = guest.join();
  await f.relay.settle();
  assert.equal(room.hasDocument(), true, "Exact guest received no document");
  assert.deepEqual(state(guest.graph), state(source));
  const page = source.getPages()[0].id;
  assert.equal(guest.view.snapshot().page, page);
  assert.deepEqual(guest.view.snapshot().rows.map(row => row.name), source.getChildren(page).map(node => node.name));
  assert.equal(guest.view.snapshot().undo, null);
  assert.equal(guest.view.snapshot().dirty, false);
  const saving = guest.session.beginSave();
  const stale = guest.view.request({ kind: "move", id: named(source, "Left").id, x: 1, y: 1 });
  owner.editor.updateNodeWithUndo(named(source, "Left").id, { x: 40 }, "Move");
  await f.relay.settle();
  assert.equal(guest.view.apply(stale).reason, "stale");
  assert.equal(guest.view.snapshot().undo, null, "a peer's history reached Exact");
  saving.complete(true);
  assert.equal(guest.view.snapshot().dirty, true, "a remote layer edit escaped the save checkpoint");
  guest.session.beginSave().complete(true);
  assert.equal(guest.view.snapshot().dirty, false);
  const made = apply(guest.view, { kind: "create", x: 1, y: 2, width: 30, height: 30, name: "From Exact" }).created;
  await f.relay.settle();
  assert.equal(source.getNode(made)?.name, "From Exact");
  assert.equal(owner.editor.undo.undoLabel, "Move", "Exact's history reached the reference peer");
  assert.deepEqual(state(guest.graph), state(source));
  const copy = (await figFormat.writeDocument(guest.graph)).data;
  const reopened = await openArchive(copy);
  assert.deepEqual(reopened.graph.getPages().map(entry => entry.name), source.getPages().map(entry => entry.name));
}));

test("sharing an opened file sends the pages it had not loaded", () => converge(async f => {
  const source = new SceneGraph();
  const second = source.addPage("Second");
  source.createNode("RECTANGLE", second.id, { name: "Unloaded layer", width: 10, height: 10 });
  const opened = await openArchive((await figFormat.writeDocument(source)).data);
  const later = opened.graph.getPages()[1].id;
  assert.equal(opened.pending(later), true);
  f.exact("exact", opened.graph).join({ seed: true });
  const peer = f.reference();
  await f.relay.settle();
  assert.equal(opened.pending(later), false);
  assert.ok(named(peer.graph, "Unloaded layer"), "a pending page did not reach the peer");
}));

test("sharing an opened file sends its unloaded internal canvas", () => converge(async f => {
  const source = new SceneGraph();
  const internal = source.addPage("Internal Only Canvas");
  source.updateNode(internal.id, { internalOnly: true });
  source.createNode("COMPONENT", internal.id, { name: "Library part", width: 10, height: 10 });
  const opened = await openArchive((await figFormat.writeDocument(source)).data);
  const hidden = opened.graph.getPages(true).find(page => page.internalOnly);
  assert.equal(opened.pending(hidden.id), true);
  f.exact("exact", opened.graph).join({ seed: true });
  const guest = f.exact("guest");
  guest.join();
  await f.relay.settle();
  const copy = await openArchive((await figFormat.writeDocument(guest.graph)).data);
  for (const page of copy.graph.getPages(true)) populateFigPage(copy.graph, page.id);
  assert.ok([...copy.graph.getAllNodes()].some(node => node.name === "Library part"),
    "the guest's saved copy lost an internal layer");
}));

test("a granted microphone stays out of the document and stops on leave", () => converge(async f => {
  const host = f.exact("exact", sourceGraph());
  const track = { id: "Transient-track", enabled: true, stopped: false, stop() { this.stopped = true; } };
  const room = host.join({ seed: true, requestMicrophone: async () => ({ getTracks: () => [track] }) });
  const peer = f.reference();
  await f.relay.settle();
  assert.equal(await room.joinVoice(), true);
  room.setMuted(true);
  await f.relay.settle();
  assert.equal(track.enabled, false);
  assert.equal(Buffer.from(Y.encodeStateAsUpdate(peer.collab.ydoc)).includes("Transient"), false);
  assert.equal(JSON.stringify([...peer.collab.awareness.getStates().values()]).includes("Transient"), false);
  room.leave();
  assert.equal(track.stopped, true);
  assert.equal(await room.joinVoice(), false);
}));

test("an edit before the room's document arrives stays local and leaves the room", () => converge(async f => {
  const guest = f.exact("exact");
  const room = guest.join();
  apply(guest.view, { kind: "create", x: 1, y: 2, width: 30, height: 30, name: "Local draft" });
  const source = sourceGraph();
  const owner = f.reference(source, { share: true });
  await f.relay.settle();
  assert.equal(room.hasDocument(), false);
  assert.deepEqual(guest.view.snapshot().rows.map(row => row.name), ["Local draft"]);
  assert.equal(named(owner.graph, "Local draft"), undefined);
  assert.throws(() => guest.join(), /fresh document/);
}));

test("variables drafted before the room's document arrives never leave the guest", () => converge(async f => {
  const owner = f.reference(sourceGraph(), { share: true });
  const before = resources(owner.graph).variables;
  const collections = structuredClone([...owner.graph.variableCollections.keys()]);
  const guest = f.exact("exact");
  const room = guest.join();
  apply(guest.view, { kind: "variableCollectionAdd", name: "Draft collection" });
  await f.relay.settle();
  assert.equal(room.hasDocument(), false);
  assert.deepEqual([...owner.graph.variableCollections.keys()], collections, "a draft collection reached the room");
  assert.deepEqual(resources(owner.graph).variables, before);
  assert.equal([...guest.graph.variableCollections.values()][0].name, "Draft collection");
}));

test("account-free links round-trip and disclose edit access", () => {
  const id = createRoomId();
  assert.ok(isRoomId(id));
  assert.notEqual(id, createRoomId());
  const link = new URL(createRoomLink("https://design.example/editor?lang=fr#tab", id));
  assert.equal(link.searchParams.get("lang"), "fr");
  assert.equal(link.hash, "#tab");
  for (const value of [id, link.href, "?room=" + id, "#room=" + id,
    "https://app.openpencil.dev/rooms/" + id, "https://app.openpencil.dev/rooms/" + id + "/",
    "https://design.example/rooms/list?room=" + id,
    "openpencil://join?room=" + id])
    assert.equal(parseRoomLink(value), id);
  for (const value of ["", "short", "file:///editor?room=" + id, "https://user@design.example/?room=" + id,
    "https://design.example/?room=" + id + "#room=" + id,
    "https://app.openpencil.dev/rooms/" + id + "?room=" + id,
    "https://app.openpencil.dev/rooms/" + id + "#room=" + id,
    "https://user@app.openpencil.dev/rooms/" + id,
    "openpencil://other?room=" + id, "openpencil://join/extra?room=" + id])
    assert.equal(parseRoomLink(value), null);
  assert.throws(() => createRoomLink("https://design.example/", "bad id"), /invalid room id/);
  assert.match(ROOM_LINK_DISCLOSURE, /Anyone holding this link can edit/);
});

test("guest presence and following are transient and stop on navigation or departure", () => converge(async f => {
  const source = sourceGraph(), pageId = source.getPages()[0].id, other = source.addPage("Other").id;
  const host = f.exact("host", source), guest = f.exact("guest");
  const follows = [], room = host.join({ seed: true, onFollowViewport: update => follows.push(update) });
  const remote = guest.join();
  await f.relay.settle();
  const before = state(source), view = host.view.snapshot();
  const cursor = { x: 10, y: 20 }, viewport = { x: 12, y: -3, zoom: 2 };
  assert.equal(room.getLocalPresence(), null);
  assert.equal(room.followPeer("missing"), false);
  remote.setGuestName("  Zoë\u0000  ");
  remote.setCursor(cursor, pageId);
  remote.setViewport(viewport, pageId);
  await f.relay.settle({ reverse: true, duplicate: true });
  const [{ peerId, presence }] = room.getPeers();
  assert.deepEqual(presence, { name: "Zoë", pageId, cursor, viewport });
  assert.deepEqual(remote.getLocalPresence(), presence);
  assert.equal(room.followPeer(peerId), true);
  assert.deepEqual(follows, [{ peerId, pageId, viewport }]);
  const selection = [named(source, "Left").id];
  remote.setViewport(viewport, pageId, { selection });
  remote.setCursor({ x: 1, y: 2 }, pageId);
  await f.relay.settle();
  assert.deepEqual(room.getPeers()[0].presence.selection, selection);
  assert.equal(follows.length, 1);
  remote.setViewport(viewport, other);
  await f.relay.settle();
  assert.deepEqual(follows.at(-1), { peerId, pageId: other, viewport });
  assert.equal(remote.getLocalPresence().cursor, null);
  assert.equal(room.getPeers()[0].presence.selection, undefined);
  assert.equal(remote.setViewport({ ...viewport, zoom: 0 }, other), false);
  room.setViewport(viewport, other, { localInteraction: false });
  assert.equal(room.getFollowingPeerId(), peerId);
  room.setViewport(viewport, other);
  assert.equal(room.getFollowingPeerId(), null);
  room.followPeer(peerId);
  f.relay.disconnect("host");
  assert.equal(room.getFollowingPeerId(), null);
  assert.deepEqual(room.getPeers(), []);
  assert.equal(room.getLocalPresence(), null);
  f.relay.reconnect("host");
  await f.relay.settle();
  assert.equal(room.followPeer(peerId), true);
  f.relay.disconnect("guest");
  assert.equal(room.getFollowingPeerId(), null);
  assert.deepEqual(room.getPeers(), []);
  f.relay.reconnect("guest");
  await f.relay.settle();
  remote.setGuestName(" ");
  await f.relay.settle();
  assert.equal(room.getPeers()[0].presence.name, "Guest");
  room.followPeer(peerId);
  remote.setViewport({ ...viewport, x: 50 }, pageId);
  remote.leave();
  await f.relay.settle();
  assert.equal(room.getFollowingPeerId(), null);
  assert.deepEqual(room.getPeers(), []);
  assert.equal(remote.getLocalPresence(), null);
  assert.deepEqual(state(source), before);
  assert.deepEqual(host.view.snapshot(), view);
  console.log("Presence proof:", JSON.stringify({ pageChanges: follows.length, stored: false }));
}));

test("received comments after initial sync stay dirty across an older save", () => converge(async f => {
  const source = sourceGraph(), pageId = source.getPages()[0].id;
  const host = f.exact("host", source), guest = f.exact("guest");
  const room = host.join({ seed: true });
  room.addComment({ pageId, text: "Already saved" });
  host.session.beginSave().complete(true);
  const remote = guest.join();
  await f.relay.settle();
  assert.equal(remote.getComments().length, 1);
  assert.equal(guest.view.snapshot().dirty, false, "initial sync must be clean");
  assert.equal(host.view.snapshot().dirty, false);
  const saving = host.session.beginSave();
  remote.addComment({ pageId, text: "During save" });
  await f.relay.settle();
  assert.equal(room.getComments().length, 2);
  saving.complete(true);
  assert.equal(host.view.snapshot().dirty, true, "a received comment escaped the save prompt");
  assert.equal(host.view.snapshot().undo, null);
  host.session.beginSave().complete(true);
  assert.equal(host.view.snapshot().dirty, false);
}));

test("guest comment actions sync, survive replay, and persist in a copy", () => converge(async f => {
  const source = sourceGraph(), pageId = source.getPages()[0].id;
  const host = f.exact("host", source), guest = f.exact("guest");
  const room = host.join({ seed: true }), remote = guest.join();
  assert.throws(() => remote.addComment({ pageId, text: "Not ready" }), /room document unavailable/);
  await f.relay.settle();
  assert.deepEqual(room.getComments(), []);
  assert.throws(() => room.addComment({ pageId, text: " " }), /comment text/);
  assert.throws(() => room.addComment({ pageId: "missing", text: "Draft" }), /comment/);
  assert.throws(() => room.replyToComment("missing", "Reply"), /unknown comment/);
  room.setGuestName("Reviewer");
  const id = room.addComment({ pageId, x: 6, y: 8, text: "  Check spacing  " });
  await f.relay.settle();
  const [{ author, text, x, y }] = remote.getComments({ pageId });
  assert.deepEqual({ author, text, x, y }, { author: "Reviewer", text: "Check spacing", x: 6, y: 8 });
  room.resolveComment(id);
  await f.relay.settle();
  assert.deepEqual(remote.getComments(), []);
  assert.equal(remote.getComments({ includeResolved: true })[0].resolved, true);
  remote.reopenComment(id);
  await f.relay.settle();
  assert.equal(room.getComments()[0].resolved, false);
  room.resolveComment(id);
  await f.relay.settle();
  remote.setGuestName("Guest reviewer");
  remote.replyToComment(id, "  Fixed  ");
  await f.relay.settle();
  assert.deepEqual(room.getComments()[0].replies.map(({ author, text }) => ({ author, text })),
    [{ author: "Guest reviewer", text: "Fixed" }]);
  f.relay.disconnect("host");
  room.setComment({ ...room.getComments()[0], text: "Edited offline" });
  room.replyToComment(id, "Host reply");
  remote.replyToComment(id, "Guest reply");
  remote.resolveComment(id);
  f.relay.reconnect("host");
  await f.relay.settle({ reverse: true, duplicate: true });
  const visible = { includeResolved: true };
  assert.throws(() => room.moveComment(id, { x: NaN, y: 2 }), /comment position/);
  remote.moveComment(id, { x: -4.5, y: 27 });
  await f.relay.settle();
  const replies = room.getComments(visible)[0].replies.map(reply => reply.text).sort();
  assert.deepEqual(replies, ["Fixed", "Guest reply", "Host reply"]);
  assert.deepEqual(remote.getComments(visible)[0].replies.map(reply => reply.text).sort(), replies);
  for (const peer of [room, remote]) {
    const [thread] = peer.getComments(visible);
    assert.equal(thread.text, "Edited offline");
    assert.deepEqual(peer.commentPosition(thread), { x: -4.5, y: 27 });
    assert.equal(thread.resolved, true);
  }
  assert.equal(host.view.snapshot().dirty, true);
  assert.equal(host.session.beginSave().complete(true), true);
  assert.equal(host.view.snapshot().dirty, false);
  const copy = await openArchive((await figFormat.writeDocument(guest.graph)).data);
  try {
    assert.deepEqual(readComments(copy.graph)[0].replies.map(reply => reply.text).sort(), replies);
  } finally {
    copy.close();
  }
  room.deleteComment(id);
  await f.relay.settle();
  assert.throws(() => remote.moveComment(id, { x: 1, y: 2 }), /unknown comment/);
  assert.deepEqual(remote.getComments({ includeResolved: true }), []);
  assert.equal(readComments(guest.graph)[0].deleted, true);
  const next = remote.addComment({ pageId, text: "After deletion" });
  await f.relay.settle();
  for (const peer of [room, remote]) {
    const numbered = peer.getComments({ numbered: true });
    assert.deepEqual(numbered.map(({ id, number }) => [id, number]), [[next, 2]]);
    assert.equal("number" in peer.getComments()[0], false);
  }
  remote.leave();
  assert.throws(() => remote.reopenComment(id), /room document unavailable/);
  console.log("Comment proof:", JSON.stringify({ replies, deleted: true }));
}));

test("reply deletion survives concurrent replies and duplicate replay", () => converge(async f => {
  const source = sourceGraph(), pageId = source.getPages()[0].id;
  const host = f.exact("host", source), guest = f.exact("guest");
  const room = host.join({ seed: true }), remote = guest.join();
  await f.relay.settle();
  const id = room.addComment({ pageId, text: "Keep the thread" });
  assert.throws(() => room.deleteReply(id, "missing"), /Reply changed/);
  const removed = room.replyToComment(id, "Remove just this reply");
  await f.relay.settle();

  f.relay.disconnect("host");
  remote.deleteReply(id, removed);
  const revision = guest.view.snapshot().revision;
  assert.throws(() => remote.deleteReply(id, removed), /Reply changed/);
  assert.equal(guest.view.snapshot().revision, revision);
  const added = room.replyToComment(id, "Concurrent reply");
  room.resolveComment(id);
  f.relay.reconnect("host");
  await f.relay.settle({ reverse: true, duplicate: true });

  for (const peer of [room, remote]) {
    const [thread] = peer.getComments({ includeResolved: true });
    assert.equal(thread.id, id);
    assert.equal(thread.resolved, true);
    assert.ok(!thread.deleted);
    assert.deepEqual(new Map(thread.replies.map(reply => [reply.id, !!reply.deleted])),
      new Map([[removed, true], [added, false]]));
  }
}));

const deferred = () => {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
};

test("active and late microphone tracks stop without reacquiring on foreground resume", async () => {
  for (const action of ["leaveVoice", "disconnect", "background", "leave"]) {
    for (const pending of [false, true]) await converge(async f => {
      const source = sourceGraph(), host = f.exact("host", source), guest = f.exact("guest");
      const permission = deferred();
      let requests = 0, stops = 0;
      const track = { enabled: true, stop() { stops++; } }, stream = { getTracks: () => [track] };
      const room = host.join({ seed: true, requestMicrophone() {
        requests++;
        return pending ? permission.promise : Promise.resolve(stream);
      } });
      guest.join();
      await f.relay.settle();
      const joining = room.joinVoice();
      if (pending) {
        await Promise.resolve();
        assert.equal(room.getVoiceState().status, "requesting");
      } else {
        assert.equal(await joining, true);
        assert.equal(room.setMuted(true), true);
        assert.equal(track.enabled, false);
      }
      if (action === "disconnect") f.relay.disconnect("host");
      else if (action === "background") room.setBackgrounded(true);
      else room[action]();
      if (pending) {
        permission.resolve(stream);
        assert.equal(await joining, false, action);
      }
      assert.equal(stops, 1, action);
      assert.deepEqual(room.getVoiceState(), { status: "idle", muted: false });
      if (action !== "leaveVoice") assert.equal(await room.joinVoice(), false);
      if (action === "background") {
        const id = named(source, "Left").id;
        apply(host.view, { kind: "move", id, x: 72, y: 0 });
        await f.relay.settle();
        assert.equal(guest.graph.getNode(id).x, 0);
        await room.setBackgrounded(false);
        await f.relay.settle({ reverse: true, duplicate: true });
        assert.equal(guest.graph.getNode(id).x, 72);
        assert.equal(requests, 1);
        assert.equal(room.getVoiceState().status, "idle");
      }
    });
  }
  console.log("Voice proof:", JSON.stringify({ tracksStoppedOn: ["leaveVoice", "disconnect", "background", "leave"], resumedWithoutMic: true }));
});

test("deferred FIG page loads cannot commit after a newer load, peer edit, or detach", () => converge(async f => {
  const source = sourceGraph(), later = source.addPage("Later"), last = source.addPage("Last");
  source.createNode("RECTANGLE", later.id, { name: "Loaded layer" });
  const archive = await openArchive((await figFormat.writeDocument(source)).data);
  try {
    assert.equal(archive.pending(later.id), true);
    const host = f.exact("host", archive.graph), guest = f.exact("guest");
    // Sharing eagerly loads every page. Observe whether a deferred operation
    // reaches the real binding even when population would be a no-op.
    const bind = host.session.bindCollabEditor;
    const loaded = [];
    host.session.bindCollabEditor = options => {
      const document = bind(options), load = document.loadPage;
      document.loadPage = id => { loaded.push(id); return load(id); };
      return document;
    };
    const room = host.join({ seed: true });
    guest.join();
    await f.relay.settle();
    assert.equal(archive.pending(later.id), false);
    assert.equal(await room.loadPage("missing"), false);
    await assert.rejects(room.loadPage(later.id, () => Promise.reject(Error("reader unavailable"))), /reader unavailable/);
    const slow = () => {
      const ready = deferred();
      const pending = room.loadPage(later.id, () => ready.promise);
      return async () => { ready.resolve(); assert.equal(await pending, false); };
    };
    const superseded = slow();
    await room.loadPage(last.id);
    await superseded();
    const edited = slow(), id = named(guest.graph, "Left").id;
    apply(guest.view, { kind: "move", id, x: 120, y: 0 });
    await f.relay.settle();
    await edited();
    const detached = slow();
    room.leave();
    await detached();
    assert.deepEqual(loaded, [last.id]);
    assert.equal(archive.graph.getNode(id).x, 120);
    console.log("File-load proof:", JSON.stringify({ superseded: false, peerEdited: false, detached: false }));
  } finally {
    archive.close();
  }
}));

test("negative control: a lost reconnection leaves a difference the comparator reports", () => converge(async f => {
  const source = sourceGraph();
  const host = f.exact("exact", source);
  host.join({ seed: true });
  const peer = f.reference();
  await f.relay.settle();
  apply(host.view, { kind: "move", id: named(source, "Left").id, x: 64, y: 0 });
  await f.relay.settle({ drop: () => true });
  assert.throws(() => assert.deepEqual(state(peer.graph), state(source)), assert.AssertionError);
}));

const negative = process.argv.includes("--negative-control");
const selected = negative ? [{ name: "dropped Yjs update is detected", run: () => converge(async f => {
  const source = sourceGraph();
  const host = f.exact("exact", source);
  host.join({ seed: true });
  const peer = f.reference();
  await f.relay.settle();
  apply(host.view, { kind: "move", id: named(source, "Left").id, x: 64, y: 0 });
  await f.relay.settle({ drop: () => true });
  assert.deepEqual(state(peer.graph), state(source), "reference peer and Exact peer diverged");
}) }] : tests;

let passed = 0, failed = 0;
for (const { name, run } of selected) {
  try {
    await run();
    passed++;
    console.log("PASS " + name);
  } catch (error) {
    failed++;
    console.log("FAIL " + name);
    console.error(error.message.slice(0, 1500));
  }
}
console.log(JSON.stringify({ passed, failed, networkRequests, negativeControl: negative }));
process.exit(failed || networkRequests ? 1 : 0);
