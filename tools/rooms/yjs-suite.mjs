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
import { createRoomId } from "../../engine/rooms.mjs";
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
  const exactRoom = host.join({ seed: true,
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
  exactRoom.setCursor({ x: 3, y: 4 }, page);
  peer.collab.awareness.setLocalStateField("user", { name: "Transient Reference Guest" });
  await f.relay.settle();
  const seen = [...peer.collab.awareness.getStates().values()].map(value => value.user?.name);
  assert.ok(seen.includes("Transient Exact Guest"), "live presence must reach the peer");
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
  const stale = guest.view.request({ kind: "move", id: named(source, "Left").id, x: 1, y: 1 });
  owner.editor.updateNodeWithUndo(named(source, "Left").id, { x: 40 }, "Move");
  await f.relay.settle();
  assert.equal(guest.view.apply(stale).reason, "stale");
  assert.equal(guest.view.snapshot().undo, null, "a peer's history reached Exact");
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
