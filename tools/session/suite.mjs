import { exportCanvasGuides, importCanvasGuides } from "@open-pencil/fig/node-change";
import { fontManager, getStyleAt } from "@open-pencil/core/text";
import { createEditor } from "@open-pencil/core";
import { SceneGraph } from "@open-pencil/scene-graph";
import { shaderOfEffect } from "@open-pencil/scene-graph/shaders";
import { bindDocument, decorationColor, figureProperties, faceProperties, lengthProperties, sizeBinding, openDocument, replay } from "../../engine/session.mjs";
import { allowOnlineFonts, onlineFontsAllowed } from "../../engine/online-fonts.mjs";
import { receive } from "../../engine/projection.mjs";
import { figTransferDocument } from "../../engine/fig-transfer.mjs";
import { BrowserTransferProvider } from "../../engine/transfer-providers.mjs";
import { WorkspaceTransferController } from "../../engine/transfer-workspace.mjs";

const passed = [];
function test(name, run) {
  try {
    run();
    passed.push(name);
  } catch (error) {
    throw Error(name + ": " + error.message + "\n" + error.stack);
  }
}
function equal(actual, expected) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw Error(JSON.stringify({ actual, expected }));
  }
}
function ids(session = 4242) {
  let next = 0;
  return () => session + ":" + ++next;
}
const create = { kind: "create", name: "Port witness", x: 16, y: 20, width: 80, height: 60 };
const move = (id, x, y = 12) => ({ kind: "move", id, x, y });
const pick = (id, value) => ({ kind: "opacity", id, value, gesture: "picker" });
const select = (...ids) => ({ kind: "select", ids });
const undo = { kind: "undo" },
  redo = { kind: "redo" };
function send(view, intent) {
  const result = view.apply(view.request(intent));
  if (result.reason) throw Error(JSON.stringify({ intent, result }));
  return result;
}
const reject = (view, intent, reason) => equal(view.apply(view.request(intent)).reason, reason);

// Independent source projection and direct editor actions. No session internals.
function compare(view, source) {
  const { rows, selection, undo, redo } = view.snapshot();
  const nodes = source.graph.getChildren(source.state.currentPageId);
  equal(
    rows,
    nodes.map(({ id, parentId, name, x, y, width, height, opacity }) => ({
      id,
      parentId,
      name,
      x,
      y,
      width,
      height,
      opacity,
    })),
  );
  equal(selection, [...source.state.selectedIds]);
  equal([undo, redo], [source.undo.undoLabel, source.undo.redoLabel]);
}

test("page discovery preserves document order and skips internal canvases", () => {
  const graph = new SceneGraph(ids());
  const first = graph.getPages()[0];
  const internal = graph.addPage("Resources");
  graph.updateNode(internal.id, { internalOnly: true });
  const second = graph.addPage(first.name);
  const last = graph.addPage("A");
  const session = bindDocument("pages", graph);
  const view = session.attach("left");
  const before = view.snapshot();
  const ready = session.ready();
  equal(ready.pageIds, [first.id, second.id, last.id]);
  ready.pageIds.reverse();
  equal(session.ready().pageIds, [first.id, second.id, last.id]);
  equal(view.snapshot(), before);
  session.close();
  equal(session.ready().reason, "closed");
});

test("selection can reach a frame child without granting nested edits", () => {
  const graph = new SceneGraph(ids());
  const [page] = graph.getPages();
  const frame = graph.createNode("FRAME", page.id, {});
  const child = graph.createNode("RECTANGLE", frame.id, {});
  const sibling = graph.createNode("RECTANGLE", page.id, {});
  const other = graph.addPage("Elsewhere");
  const foreign = graph.createNode("FRAME", other.id, {});
  const remote = graph.createNode("RECTANGLE", foreign.id, {});
  const session = bindDocument("nested", graph);
  const a = session.attach("canvas"), b = session.attach("split", "read");
  equal(send(b, select(child.id)).selection, [child.id]);
  equal(a.snapshot().selection, []);
  equal(b.snapshot().revision, 0);
  equal(b.snapshot().dirty, false);
  reject(a, select(child.id, remote.id), "unknown-layer");
  reject(a, select(page.id), "unknown-layer");
  reject(a, move(child.id, 6), "unknown-layer");
  reject(a, pick(child.id, 0.5), "unknown-layer");
  reject(a, { kind: "delete", id: child.id }, "unknown-layer");
  equal(a.beginDrag(child.id), null);
  send(a, select(child.id));
  send(a, move(sibling.id, 12));
  equal(a.snapshot().selection, [child.id]);
  equal(b.sync(0).selection, [child.id]);
  send(a, { kind: "delete", id: frame.id });
  equal(b.sync(1).selection, []);
  send(a, undo);
  equal(b.snapshot().selection, []);
  equal(send(b, select(child.id)).selection, [child.id]);
  send(b, { kind: "page", id: other.id });
  equal(b.snapshot().selection, []);
  reject(b, select(child.id), "unknown-layer");
  equal(send(b, select(remote.id)).selection, [remote.id]);
  session.close();
});

test("direct section frames can be selected without gaining edit rights", () => {
  const graph = new SceneGraph(ids());
  const [page] = graph.getPages();
  const section = graph.createNode("SECTION", page.id, {});
  const frame = graph.createNode("FRAME", section.id, {});
  const leaf = graph.createNode("RECTANGLE", frame.id, {});
  const other = graph.addPage("Other");
  const session = bindDocument("section", graph);
  const a = session.attach("canvas"), b = session.attach("split", "read");
  equal(send(b, select(frame.id)).selection, [frame.id]);
  equal(a.snapshot().selection, []);
  equal(send(a, select(leaf.id)).selection, [leaf.id]);
  reject(a, move(leaf.id, 10), "unknown-layer");
  reject(a, { kind: "delete", id: leaf.id }, "unknown-layer");
  equal(a.beginDrag(leaf.id), null);
  reject(a, move(frame.id, 10), "unknown-layer");
  reject(a, { kind: "delete", id: frame.id }, "unknown-layer");
  equal(a.beginDrag(frame.id), null);
  equal(a.snapshot().revision, 0);
  equal(a.snapshot().dirty, false);
  send(b, { kind: "page", id: other.id });
  reject(b, select(frame.id), "unknown-layer");
  reject(b, select(leaf.id), "unknown-layer");
  session.close();
});

test("move a nested frame in its parent without moving its children locally", () => {
  const graph = new SceneGraph(ids());
  const [page] = graph.getPages();
  const parent = graph.createNode("FRAME", page.id, { x: 100, y: 100, width: 300, height: 300 });
  const frame = graph.createNode("FRAME", parent.id, { x: 40, y: 40, width: 80, height: 80 });
  const child = graph.createNode("RECTANGLE", frame.id, { x: 20, y: 20, width: 40, height: 40 });
  const locked = graph.createNode("FRAME", parent.id, { locked: true });
  const doc = bindDocument("nested-move", graph);
  const view = doc.attach("canvas");
  const state = () => [parent.id, frame.id, child.id, locked.id].map(id => {
    const { parentId, childIds, x, y, width, height } = graph.getNode(id);
    return { parentId, childIds: [...childIds], x, y, width, height };
  });
  send(view, select(frame.id));
  const initial = state();
  reject(view, move(locked.id, 10, 20), "unknown-layer");
  equal(view.beginDrag(locked.id), null);
  equal(state(), initial);
  equal(view.snapshot().revision, 0);
  send(view, move(frame.id, 40, 40));
  equal(view.snapshot().revision, 0);
  const draft = view.beginDrag(frame.id);
  equal(draft.sample(100, 70), true);
  draft.cancel();
  equal(state(), initial);
  equal(view.snapshot().revision, 0);
  send(view, move(frame.id, 100, 70));
  const moved = initial.map((node, i) => i === 1 ? { ...node, x: 100, y: 70 } : node);
  equal(state(), moved);
  equal(view.snapshot().selection, [frame.id]);
  equal(view.snapshot().revision, 1);
  send(view, undo);
  equal(state(), initial);
  equal(view.snapshot().undo, null);
  send(view, redo);
  equal(state(), moved);
  doc.close();
});

test("resize a layer with one undo step and replay the journal", () => {
  const doc = openDocument("resize", ids());
  const view = doc.attach("canvas");
  const moveOnly = doc.attach("move-only", "move");
  const [page] = doc.ready().pageIds;
  const initial = { x: 200, y: 150, width: 200, height: 100 };
  const resized = { x: 200, y: 125, width: 300, height: 150 };
  const { created: id } = send(view, { ...create, ...initial });
  const edit = { kind: "resize", id, ...resized };
  const bounds = ({ x, y, width, height }) => ({ x, y, width, height });
  const start = view.snapshot(), originalLog = doc.log();
  equal(bounds(start.rows[0]), initial);
  send(view, { ...edit, ...initial });
  reject(view, { ...edit, id: "missing" }, "unknown-layer");
  reject(view, { ...edit, id: page }, "unknown-layer");
  reject(view, { ...edit, width: 0 }, "invalid");
  reject(view, { ...edit, height: -1 }, "invalid");
  reject(view, { ...edit, x: Infinity }, "invalid");
  reject(moveOnly, edit, "forbidden");
  equal(view.snapshot(), start);
  equal(doc.log(), originalLog);
  send(view, edit);
  const changed = view.snapshot();
  equal(bounds(changed.rows[0]), resized);
  equal(changed.selection, start.selection);
  equal(changed.rows[0].parentId, start.rows[0].parentId);
  equal([changed.revision, changed.undo], [start.revision + 1, "Resize"]);
  send(view, undo);
  equal(bounds(view.snapshot().rows[0]), initial);
  equal(view.snapshot().undo, start.undo);
  send(view, redo);
  equal(bounds(view.snapshot().rows[0]), resized);
  const copy = replay("resize-copy", doc.log(), ids(5252));
  const reopened = copy.views.get("canvas").snapshot();
  equal(bounds(reopened.rows[0]), resized);
  equal(reopened.selection, [reopened.rows[0].id]);
  equal(reopened.revision, view.snapshot().revision);
  copy.session.close();
  doc.close();

  const graph = new SceneGraph(ids());
  const locked = graph.createNode("RECTANGLE", graph.getPages()[0].id, { ...initial, locked: true });
  const imported = bindDocument("locked-resize", graph);
  const other = imported.attach("canvas");
  const lockedStart = other.snapshot(), lockedLog = imported.log();
  reject(other, { ...edit, id: locked.id }, "locked");
  equal(other.snapshot(), lockedStart);
  equal(imported.log(), lockedLog);
  imported.close();
});

test("nudge gestures group adjacent moves of the same layers and replay with the same history", () => {
  const doc = openDocument("nudge", ids());
  const view = doc.attach("canvas", "move"), editor = doc.attach("editor");
  const { created: id } = send(editor, create);
  const { created: sibling } = send(editor, { ...create, x: 100 });
  send(view, select(id));
  const start = view.snapshot(), log = doc.log();
  const nudge = (x, gesture = "first") => ({ ...move(id, x, 20), gesture });
  const group = (items, gesture) => ({ kind: "batch", items, gesture });
  for (const gesture of [null, 1, "", {}, []]) {
    reject(view, nudge(17, gesture), "invalid");
    reject(view, group([move(id, 17, 20)], gesture), "invalid");
  }
  equal(view.snapshot(), start);
  equal(doc.log(), log);
  send(view, nudge(17));
  send(editor, pick(sibling, 1));
  send(view, group([move(id, 18, 20)], "first"));
  send(view, nudge(28));
  const x = v => v.snapshot().rows[0].x;
  equal([x(view), view.snapshot().selection, view.snapshot().revision], [28, [id], start.revision + 3]);
  send(view, undo);
  equal(x(view), 16);
  reject(view, undo, "forbidden");
  send(view, redo);
  equal([x(view), view.snapshot().selection], [28, [id]]);

  send(view, nudge(29, "second"));
  send(editor, pick(sibling, 0.5));
  send(view, nudge(30, "second"));
  send(view, group([move(id, 31, 20), move(sibling, 101, 20)], "second"));
  send(view, group([move(sibling, 102, 20), move(id, 32, 20)], "second"));
  const foreign = doc.attach("foreign", "move");
  send(foreign, group([move(id, 33, 20), move(sibling, 103, 20)], "second"));
  reject(view, undo, "forbidden");
  send(foreign, undo);
  equal(x(view), 32);

  const copy = replay("nudge-copy", doc.log(), ids(5252));
  const reopened = copy.views.get("canvas"), restored = copy.views.get("editor");
  equal([x(reopened), reopened.snapshot().selection, reopened.snapshot().revision],
    [32, [reopened.snapshot().rows[0].id], view.snapshot().revision]);
  for (const [candidate, owner] of [[view, editor], [reopened, restored]]) {
    send(candidate, undo);
    equal(candidate.snapshot().rows.map(row => row.x), [30, 100]);
    send(candidate, undo);
    equal(x(candidate), 29);
    reject(candidate, undo, "forbidden");
    send(owner, undo);
    equal([x(candidate), candidate.snapshot().rows[1].opacity], [29, 1]);
    send(candidate, undo);
    equal(x(candidate), 28);
    send(candidate, undo);
    equal(x(candidate), 16);
    reject(candidate, undo, "forbidden");
  }
  copy.session.close();
  doc.close();
});

test("locked nudge batches do not change the graph and an opposite nudge drops the history step", () => {
  const graph = new SceneGraph(ids());
  const [page] = graph.getPages();
  const layer = graph.createNode("RECTANGLE", page.id, { x: 16, y: 20 });
  const locked = graph.createNode("RECTANGLE", page.id, { locked: true });
  const doc = bindDocument("locked-nudge", graph);
  const view = doc.attach("canvas", "move");
  send(view, select(layer.id, locked.id));
  const before = view.snapshot(), log = doc.log(), gesture = "nudge";
  reject(view, { ...move(locked.id, 17, 20), gesture }, "locked");
  reject(view, { kind: "batch", gesture, items: [move(layer.id, 17, 20), move(locked.id, 17, 20)] }, "locked");
  equal(view.snapshot(), before);
  equal(doc.log(), log);
  send(view, { ...move(layer.id, 17, 20), gesture });
  send(view, { ...move(layer.id, 16, 20), gesture });
  const after = view.snapshot();
  equal([after.rows, after.selection, after.undo, after.dirty, after.revision],
    [before.rows, before.selection, before.undo, before.dirty, before.revision + 2]);
  doc.close();
});

test("duplicate into the source parent with one undo step and remap the journal", () => {
  const doc = openDocument("duplicate", ids());
  const view = doc.attach("canvas");
  const mover = doc.attach("move-only", "move"), reader = doc.attach("reader", "read");
  const [page] = doc.ready().pageIds;
  const { created: parent } = send(view, { ...create, shape: "FRAME", width: 300, height: 300 });
  const { created: id } = send(view, { ...create, parentId: parent });
  send(view, { ...create, parentId: parent, name: "Next" });
  send(view, select(id));
  const intent = { kind: "duplicate", id, x: 116, y: 120 };
  const start = view.snapshot(), log = doc.log();
  reject(view, { ...intent, id: "missing" }, "unknown-layer");
  reject(view, { ...intent, id: page }, "unknown-layer");
  reject(view, { ...intent, y: NaN }, "invalid");
  reject(mover, intent, "forbidden");
  reject(reader, intent, "forbidden");
  equal(view.snapshot(), start);
  equal(doc.log(), log);
  const { created, selection, revision, undo: label } = send(view, intent);
  equal([selection, revision, label], [[created], start.revision + 1, "Duplicate"]);
  equal(doc.log().slice(log.length).map(entry => [entry.intent, entry.created]), [[intent, created]]);

  send(view, undo);
  equal(view.snapshot().selection, [id]);
  equal(view.snapshot().undo, start.undo);
  send(view, redo);
  equal(view.snapshot().selection, [created]);
  // Refer to the created layer in a later replayed edit.
  send(view, select(created));
  const copy = replay("duplicate-copy", doc.log(), ids(5252));
  const reopened = copy.views.get("canvas").snapshot();
  equal(reopened.revision, view.snapshot().revision);
  equal(reopened.selection.length, 1);
  equal(reopened.selection[0].startsWith("5252:"), true);
  copy.session.close();
  doc.close();

  const graph = new SceneGraph(ids());
  const parentNode = graph.createNode("FRAME", graph.getPages()[0].id);
  const source = graph.createNode("FRAME", parentNode.id, { x: 10, y: 15, width: 80, height: 60, opacity: 0.75 });
  const child = graph.createNode("ELLIPSE", source.id, { x: 5, y: 7, width: 20, height: 25 });
  const locked = graph.createNode("RECTANGLE", parentNode.id, { locked: true });
  const imported = bindDocument("imported-duplicate", graph), other = imported.attach("canvas");
  send(other, select(source.id));
  const initial = other.snapshot(), originalLog = imported.log();
  reject(other, { ...intent, id: graph.rootId }, "unknown-layer");
  reject(other, { ...intent, id: locked.id }, "locked");
  equal(other.snapshot(), initial);
  equal(imported.log(), originalLog);
  const { created: duplicate } = send(other, { ...intent, id: source.id });
  const box = ({ type, parentId, x, y, width, height, opacity }) => [type, parentId, x, y, width, height, opacity];
  const order = () => graph.getChildren(parentNode.id).map(node => node.id);
  const checkCopy = () => {
    equal(order(), [source.id, locked.id, duplicate]);
    equal(box(graph.getNode(source.id)), ["FRAME", parentNode.id, 10, 15, 80, 60, 0.75]);
    equal(box(graph.getNode(duplicate)), ["FRAME", parentNode.id, 116, 120, 80, 60, 0.75]);
    const [clonedChild] = graph.getChildren(duplicate);
    equal(box(clonedChild), ["ELLIPSE", duplicate, 5, 7, 20, 25, child.opacity]);
    equal(clonedChild.id === child.id, false);
  };
  checkCopy();
  send(other, undo);
  equal(order(), [source.id, locked.id]);
  equal(graph.getNode(duplicate), undefined);
  send(other, redo);
  checkCopy();
  imported.close();
});

test("reverse parent frames while preserving world bounds, order and cycle rejection", () => {
  const graph = new SceneGraph(ids());
  const [page] = graph.getPages();
  const board = graph.createNode("FRAME", page.id, { name: "Board", x: 100, y: 100, width: 300, height: 300 });
  const grid = graph.createNode("FRAME", board.id, { name: "Grid", x: 20, y: 20, width: 260, height: 260 });
  const cell = graph.createNode("FRAME", grid.id, { name: "Cell", x: 40, y: 40, width: 80, height: 80 });
  const label = graph.createNode("RECTANGLE", cell.id, { name: "Label", x: 20, y: 20, width: 40, height: 40 });
  const locked = graph.createNode("FRAME", board.id, { name: "Locked", x: 10, y: 10, width: 50, height: 50, locked: true });
  const chip = graph.createNode("RECTANGLE", board.id, { name: "Chip", x: 200, y: 10, width: 20, height: 20 });
  const doc = bindDocument("parent-reversal", graph);
  const view = doc.attach("canvas");
  const state = () => ({
    page: [...graph.getNode(page.id).childIds],
    nodes: [board.id, grid.id, cell.id, label.id, locked.id, chip.id].map(id => {
      const { parentId, childIds, x, y, width, height } = graph.getNode(id);
      const abs = graph.getAbsolutePosition(id);
      return { parentId, childIds: [...childIds], x, y, width, height, world: [abs.x, abs.y] };
    }),
  });
  send(view, select(cell.id));
  const initial = state();
  const logBefore = doc.log().length;
  // Reject cycles, locked layers/targets, non-containers and invalid indices with zero delta.
  reject(view, { kind: "reparent", id: grid.id, parentId: cell.id }, "cycle");
  reject(view, { kind: "reparent", id: board.id, parentId: cell.id }, "cycle");
  reject(view, { kind: "reparent", id: grid.id, parentId: grid.id }, "cycle");
  reject(view, { kind: "reparent", id: locked.id, parentId: grid.id }, "locked");
  reject(view, { kind: "reparent", id: cell.id, parentId: locked.id }, "locked");
  reject(view, { kind: "reparent", id: cell.id, parentId: chip.id }, "unknown-layer");
  reject(view, { kind: "reparent", id: cell.id, parentId: board.id, index: -1 }, "invalid");
  reject(view, { kind: "reparent", id: cell.id, parentId: board.id, index: 1.5 }, "invalid");
  equal(state(), initial);
  equal(view.snapshot().revision, 0);
  equal(doc.log().length, logBefore);
  equal(view.snapshot().undo, null);
  // No-op reparent into the current parent and index leaves revision and history untouched.
  send(view, { kind: "reparent", id: cell.id, parentId: grid.id, index: 0 });
  equal(view.snapshot().revision, 0);
  equal(view.snapshot().undo, null);
  // Promote Cell to Board at index 0, preserving world bounds.
  send(view, { kind: "reparent", id: cell.id, parentId: board.id, index: 0 });
  const promoted = state();
  equal(promoted.nodes[0].childIds, [cell.id, grid.id, locked.id, chip.id]);
  equal(promoted.nodes[1].childIds, []);
  equal(promoted.nodes[2].parentId, board.id);
  equal([promoted.nodes[2].x, promoted.nodes[2].y], [60, 60]);
  equal(promoted.nodes[2].world, [160, 160]);
  equal(promoted.nodes[3].world, [180, 180]);
  equal(view.snapshot().selection, [cell.id]);
  equal(view.snapshot().revision, 1);
  // Reverse parent: move Grid into Cell at index 0 (before Label), preserving world bounds.
  send(view, { kind: "reparent", id: grid.id, parentId: cell.id, index: 0 });
  const reversed = state();
  equal(reversed.nodes[0].childIds, [cell.id, locked.id, chip.id]);
  equal(reversed.nodes[2].childIds, [grid.id, label.id]);
  equal(reversed.nodes[1].parentId, cell.id);
  equal([reversed.nodes[1].x, reversed.nodes[1].y], [-40, -40]);
  equal(reversed.nodes[1].world, [120, 120]);
  equal(reversed.nodes[2].world, [160, 160]);
  equal(reversed.nodes[3].world, [180, 180]);
  equal(view.snapshot().revision, 2);
  // After reversal, Cell -> Grid is now a cycle and must be rejected with zero delta.
  reject(view, { kind: "reparent", id: cell.id, parentId: grid.id }, "cycle");
  equal(state(), reversed);
  equal(view.snapshot().revision, 2);
  // Reorder sibling Grid after Label within Cell without moving world bounds.
  send(view, { kind: "reparent", id: grid.id, parentId: cell.id, index: 1 });
  const reordered = state();
  equal(reordered.nodes[2].childIds, [label.id, grid.id]);
  equal(reordered.nodes[1].world, [120, 120]);
  equal(view.snapshot().revision, 3);
  // Undo all three steps cleanly and redo back to the reversed state.
  send(view, undo);
  equal(state(), reversed);
  send(view, undo);
  equal(state(), promoted);
  send(view, undo);
  equal(state(), initial);
  equal(view.snapshot().undo, null);
  send(view, redo);
  equal(state(), promoted);
  send(view, redo);
  equal(state(), reversed);
  send(view, redo);
  equal(state(), reordered);
  doc.close();
  // Replay a fresh openDocument journal containing reparent to frame and back to page.
  const src = openDocument("reparent-replay", ids());
  const sv = src.attach("canvas");
  const outer = send(sv, { kind: "create", shape: "FRAME", name: "Outer", x: 100, y: 100, width: 200, height: 200 }).created;
  const inner = send(sv, { kind: "create", shape: "FRAME", name: "Inner", x: 140, y: 140, width: 80, height: 80 }).created;
  send(sv, { kind: "reparent", id: inner, parentId: outer, index: 0 });
  send(sv, { kind: "reparent", id: inner, parentId: src.ready().pageIds[0], index: 0 });
  const replayed = replay("reparent-replay-copy", src.log(), ids());
  equal(replayed.views.get("canvas").snapshot().rows.map(r => [r.name, r.x, r.y]),
    sv.snapshot().rows.map(r => [r.name, r.x, r.y]));
  replayed.session.close();
  src.close();
});

test("frames in nested sections can be selected for navigation only", () => {
  const graph = new SceneGraph(ids());
  const [page] = graph.getPages();
  const outer = graph.createNode("SECTION", page.id, {});
  const inner = graph.createNode("SECTION", outer.id, {});
  const deep = graph.createNode("FRAME", inner.id, {});
  const part = graph.createNode("COMPONENT", inner.id, {});
  const chip = graph.createNode("RECTANGLE", part.id, {});
  const secret = graph.createNode("SECTION", outer.id, { internalOnly: true });
  const hidden = graph.createNode("FRAME", secret.id, {});
  const other = graph.addPage("Other");
  const session = bindDocument("nested", graph);
  const a = session.attach("canvas");
  for (const id of [deep.id, part.id]) {
    equal(send(a, select(id)).selection, [id]);
    reject(a, move(id, 10), "unknown-layer");
    reject(a, { kind: "delete", id }, "unknown-layer");
    equal(a.beginDrag(id), null);
  }
  for (const id of [inner.id, chip.id, hidden.id]) reject(a, select(id), "unknown-layer");
  equal(a.snapshot().dirty, false);
  send(a, { kind: "page", id: other.id });
  reject(a, select(deep.id), "unknown-layer");
  session.close();
});

test("adjacent typing groups stop at save, a new selection and another writer", () => {
  const graph = new SceneGraph(ids());
  const node = graph.createNode("TEXT", graph.getPages()[0].id, { text: "A", textAutoResize: "NONE" });
  const doc = bindDocument("typing", graph), a = doc.attach("a"), b = doc.attach("b");
  const type = (view, text, start = node.text.length, end = start) => send(view, {
    kind: "replaceText", id: node.id, start, end, text, textSession: "label", typing: "group"
  });
  type(a, "Hi", 0, 1);
  type(a, " ");
  type(a, "😀");
  equal(node.text, "Hi 😀");
  send(a, undo);
  equal(node.text, "A");
  send(a, redo);
  equal(node.text, "Hi 😀");
  type(a, "!");
  doc.beginSave().complete(true);
  type(a, "b");
  type(a, "c");
  send(a, undo);
  equal(node.text, "Hi 😀!");
  equal(a.snapshot().dirty, false);
  type(a, "X");
  type(b, "Y");
  send(a, undo);
  equal(node.text, "Hi 😀!X");
  type(a, "Z");
  type(a, "q", 0, 2);
  send(a, undo);
  equal(node.text, "Hi 😀!XZ");
  doc.close();
});

test("empty-label styles stay within one editing session and view", () => {
  const graph = new SceneGraph(ids());
  const label = graph.createNode("TEXT", graph.getPages()[0].id, {
    text: "AB", textAutoResize: "NONE", styleRuns: [{ start: 0, length: 1, style: { fontWeight: 700 } }]
  });
  const doc = bindDocument("emptied", graph), writer = doc.attach("writer"), other = doc.attach("other");
  const replace = (text, textSession = "same") => ({ kind: "replaceText", id: label.id,
    start: 0, end: label.text.length, text, textSession });
  for (const [view, session, weight] of [[writer, "same", 700], [other, "same", undefined], [writer, "new", undefined]]) {
    send(writer, replace(""));
    const preview = view.previewStyle(label.id, session);
    equal(preview?.fontWeight, weight);
    if (preview) preview.fontWeight = 400;
    send(view, replace("xy", session));
    equal(label.text, "xy");
    equal(getStyleAt(label.styleRuns, 1).fontWeight, weight);
    send(writer, undo);
    equal(label.text, "");
    send(writer, undo);
    equal(label.text, "AB");
    equal(getStyleAt(label.styleRuns, 0).fontWeight, 700);
  }
  send(writer, replace(""));
  send(writer, { kind: "formatText", id: label.id, toggle: "underline", start: 0, end: 0 });
  send(writer, replace("Z"));
  equal(label.styleRuns, []);
  doc.close();
});

test("one text replacement preserves style, list state and history across panes", () => {
  const graph = new SceneGraph(ids());
  const page = graph.getPages()[0].id;
  const props = {
    text: "A\u0301 😀 hello\nworld", textAutoResize: "NONE", width: 300, height: 100,
    styleRuns: [{ start: 6, length: 5, style: { fontWeight: 700 } }],
    textParagraphs: [{ listType: "UNORDERED", indentation: 1 }, { listType: "ORDERED", indentation: 1 }],
  };
  const label = graph.createNode("TEXT", page, structuredClone(props));
  const source = createEditor();
  const original = source.graph.createNode("TEXT", source.state.currentPageId, structuredClone(props));
  source.select([original.id]);
  const other = graph.createNode("RECTANGLE", page, {});
  const frame = graph.createNode("FRAME", page, {});
  const session = bindDocument("text", graph);
  const writer = session.attach("writer"), reader = session.attach("reader", "read"), mover = session.attach("mover", "move");
  const compareLabel = () => {
    const fields = n => [n.text, n.styleRuns, n.textParagraphs, n.x, n.y, n.width, n.height];
    equal(fields(label), fields(original));
    equal(writer.snapshot().undo, source.undo.undoLabel);
    equal(writer.snapshot().redo, source.undo.redoLabel);
    equal(writer.snapshot().selection, [label.id]);
  };
  const replace = { kind: "replaceText", id: label.id, start: 6, end: 11, text: "bye" };
  for (const view of [reader, mover]) reject(view, replace, "forbidden");
  for (const bad of [{ start: 1 }, { end: 4, start: 3 }, { start: 12 }, { start: -1 }, { end: 99 },
                     { start: 6.5 }, { text: 1 }, { text: "\ud800" }, { text: "A\0B" }])
    reject(writer, { ...replace, ...bad }, "invalid");
  for (const id of [other.id, graph.createNode("TEXT", frame.id, {}).id,
    ...[{ locked: true }, { visible: false }, { internalOnly: true }, { isMask: true }, { textAutoResize: "HEIGHT", skew: 90 }]
      .map(props => graph.createNode("TEXT", page, { text: label.text, textAutoResize: "NONE", ...props }).id)])
    reject(writer, { ...replace, id }, "unknown-layer");
  send(writer, select(label.id));
  equal(send(writer, { ...replace, text: "hello" }).revision, 0);
  const request = writer.request(replace);
  source.replaceTextMatches([{ nodeId: original.id, field: "text", text: original.text, start: 6, end: 11 }],
    "bye", { keepCase: false });
  const result = writer.apply(request);
  equal(result.revision, 1);
  compareLabel();
  equal(writer.apply(request), result);
  equal(label.text, "A\u0301 😀 bye\nworld");
  equal(label.styleRuns, [{ start: 6, length: 3, style: { fontWeight: 700 } }]);
  equal(label.textParagraphs.map(p => p.listType), ["UNORDERED", "ORDERED"]);
  equal(writer.snapshot().selection, [label.id]);
  equal(reader.snapshot().selection, []);
  equal(reader.snapshot().dirty, true);
  equal(send(writer, undo).dirty, false);
  equal(label.text, "A\u0301 😀 hello\nworld");
  source.undo.undo();
  compareLabel();
  equal(label.styleRuns[0].length, 5);
  send(writer, redo);
  source.undo.redo();
  compareLabel();
  equal(label.text, "A\u0301 😀 bye\nworld");
  session.beginSave().complete(true);
  send(writer, { ...replace, start: 3, end: 5, text: "" });
  equal(label.text, "A\u0301  bye\nworld");
  equal(send(writer, undo).dirty, false);
  send(writer, { ...replace, start: 0, end: 0, text: "Hi " });
  equal(label.text, "Hi A\u0301 😀 bye\nworld");
  source.dispose();
  session.close();
});

test("ordered text edits keep independent styles and paragraphs in one history step", () => {
  const graph = new SceneGraph(ids()), page = graph.getPages()[0].id;
  const label = graph.createNode("TEXT", page, {
    text: "One\nTwo\nThree", textAutoResize: "NONE", width: 240, height: 140,
    styleRuns: [{ start: 0, length: 3, style: { fontWeight: 700 } },
      { start: 8, length: 5, style: { italic: true } }],
    textParagraphs: ["ORDERED", "UNORDERED", "ORDERED"].map(listType => ({ listType, indentation: 1 })),
  });
  const session = bindDocument("styled", graph);
  const writer = session.attach("writer"), reader = session.attach("reader", "read"), mover = session.attach("move", "move");
  const content = () => structuredClone([label.text, label.styleRuns, label.textParagraphs]);
  const original = content();
  send(writer, select(label.id));
  const first = { start: 0, end: 3, text: "A\u0301" };
  const changes = [first, { start: 7, end: 12, text: "Last" }];
  const edit = { kind: "editText", id: label.id, changes, text: "A\u0301\nTwo\nLast" };
  reject(writer, { ...edit, text: "mismatched draft" }, "invalid");
  reject(writer, { ...edit, text: "A\nTwo\nThree",
    changes: [first, { start: 1, end: 2, text: "" }] }, "invalid");
  equal(send(writer, { ...edit, text: label.text,
    changes: [first, { start: 0, end: 2, text: "One" }] }).revision, 0);
  for (const view of [reader, mover]) reject(view, edit, "forbidden");
  for (const invalid of [null, [], [first, null], [first, { start: 1, end: 2, text: "" }],
    [first, { start: 0, end: 13, text: "" }], [first, { start: 3, end: 4, text: "\ud800" }]])
    reject(writer, { ...edit, changes: invalid }, "invalid");
  equal(content(), original);
  equal(writer.snapshot().revision, 0);
  const request = writer.request(edit);
  const accepted = writer.apply(request);
  equal(accepted.revision, 1);
  equal(writer.apply(request), accepted);
  equal(content(), ["A\u0301\nTwo\nLast", [
    { start: 0, length: 2, style: { fontWeight: 700 } },
    { start: 7, length: 4, style: { italic: true } },
  ], original[2]]);
  const changed = content();
  equal(reader.snapshot().dirty, true);
  equal(send(writer, undo).dirty, false);
  equal(content(), original);
  equal(writer.snapshot().selection, [label.id]);
  send(writer, redo);
  equal(content(), changed);
  session.close();
});

test("retyping remembers emptied styles and records style-only changes", () => {
  const graph = new SceneGraph(ids()), page = graph.getPages()[0].id;
  const style = { fontFamily: "Inter", fontWeight: 700, boundVariables: { fontSize: "VariableID:1:1" } };
  const label = graph.createNode("TEXT", page, { text: "One Two", textAutoResize: "NONE",
    styleRuns: [{ start: 4, length: 3, style }] });
  const session = bindDocument("retype", graph), writer = session.attach("writer");
  const edit = (text, ...changes) => send(writer, { kind: "editText", id: label.id, text, changes });
  edit("A", { start: 0, end: 4, text: "" }, { start: 0, end: 3, text: "" }, { start: 0, end: 0, text: "A" });
  const check = (text, start, length) => equal([label.text, label.styleRuns], [text, [{ start, length, style }]]);
  check("A", 0, 1);
  send(writer, undo);
  check("One Two", 4, 3);
  send(writer, redo);
  check("A", 0, 1);
  send(writer, undo);
  edit("One Two", { start: 4, end: 5, text: "" }, { start: 4, end: 4, text: "T" });
  check("One Two", 5, 2);
  equal(send(writer, undo).dirty, false);
  check("One Two", 4, 3);
  send(writer, redo);
  check("One Two", 5, 2);
  session.close();
});

test("matching font metrics do not erase different bindings or links", () => {
  const graph = new SceneGraph(ids()), page = graph.getPages()[0].id;
  const first = { fontSize: 16, boundVariables: { fontSize: "VariableID:1:1" } };
  for (const second of [{ fontSize: 16, boundVariables: { fontSize: "VariableID:1:2" } },
    { ...first, hyperlink: { type: "URL", value: "https://example.invalid/" } }]) {
    const runs = [first, second].map((style, start) => ({ start, length: 1, style }));
    const label = graph.createNode("TEXT", page, { text: "AB", textAutoResize: "NONE", styleRuns: runs });
    const session = bindDocument("bindings", graph), writer = session.attach("writer");
    const remove = { start: 0, end: 1, text: "" };
    for (const changes of [[remove], [remove, remove, { start: 0, end: 0, text: "C" }]]) {
      const text = changes.length === 1 ? "B" : "C";
      send(writer, { kind: "editText", id: label.id, text, changes });
      const check = () => equal([label.text, label.styleRuns], [text, [{ start: 0, length: 1, style: second }]]);
      check();
      equal(send(writer, undo).dirty, false);
      equal(label.styleRuns, runs);
      send(writer, redo);
      check();
      send(writer, undo);
    }
    session.close();
  }
});

test("decoration solids keep opacity separate and clear independently on a range", () => {
  const graph = new SceneGraph(ids());
  const paint = { type: "SOLID", visible: true, color: { r: 1, g: 0, b: 0, a: 1 }, opacity: 0.4 };
  const node = graph.createNode("TEXT", graph.getPages()[0].id, {
    text: "A😀g", textAutoResize: "NONE", textDecoration: "STRIKETHROUGH",
    fills: [{ ...paint, visible: false, opacity: 1 }, paint],
    styleRuns: [{ start: 1, length: 2, style: { italic: true } }],
  });
  const plain = graph.createNode("TEXT", graph.getPages()[0].id, {
    text: "A", textAutoResize: "NONE", fills: [], textDecoration: "UNDERLINE",
    textDecorationFills: [{ ...paint, blendMode: "MULTIPLY" }],
  });
  const styled = graph.createNode("TEXT", graph.getPages()[0].id, {
    text: "AB", textAutoResize: "NONE", fills: [paint], textDecoration: "UNDERLINE",
    styleRuns: [{ start: 0, length: 1, style: { fills: [
      { ...paint, color: { r: 0, g: 1, b: 0, a: 1 }, opacity: 0.5 },
    ] } }, { start: 1, length: 1, style: { fills: [
      { ...paint, color: { r: 0, g: 0, b: 1, a: 1 }, opacity: 0.75 },
    ] } }],
  });
  const doc = bindDocument("colors", graph), writer = doc.attach("writer");
  const set = (input, start = 1, end = 3, layer) =>
    ({ kind: "formatText", id: node.id, toggle: "decorationColor", input, start, end, layer });
  const blue = { r: 0, g: 0.25, b: 1, a: 0 };
  for (const value of [undefined, "blue", false, [], {}, { ...blue, a: null }, { ...blue, r: -1 },
    { ...blue, g: 1.01 }, { ...blue, b: NaN }]) reject(writer, set(value), "invalid");
  reject(writer, set(blue, 2, 3), "invalid");
  reject(writer, set(blue, 1, 3, true), "invalid");
  const selected = () => getStyleAt(node.styleRuns, 1);
  send(writer, set("TEXT", 0, 0, true));
  equal(decorationColor(node.textDecorationFills), { r: 1, g: 0, b: 0, a: 0.4 });
  send(writer, set({ ...blue, unrelated: "discard" }));
  equal(decorationColor(selected().textDecorationFills), blue);
  equal(selected().textDecorationFills[0].color.a, 1);
  equal(send(writer, set(blue)).revision, 2);
  send(writer, set(null));
  equal(selected().textDecorationFills, []);
  send(writer, set(blue, 3, 3));
  equal(decorationColor(node.textDecorationFills), blue);
  equal(selected().textDecorationFills, []);
  send(writer, set(null, 0, 0, true));
  equal([node.textDecorationFills, selected()], [[], { italic: true }]);
  for (let i = 0; i < 4; i++) send(writer, undo);
  equal(send(writer, undo).dirty, false);
  send(writer, redo);
  equal(decorationColor(node.textDecorationFills).a, 0.4);
  send(writer, { ...set("TEXT", 0, 0, true), id: plain.id });
  equal(decorationColor(plain.textDecorationFills), { r: 0, g: 0, b: 0, a: 1 });
  equal(plain.textDecorationFills[0].blendMode, "MULTIPLY");
  send(writer, { ...set("TEXT", 1, 2), id: styled.id });
  equal(decorationColor(getStyleAt(styled.styleRuns, 1).textDecorationFills), { r: 0, g: 0, b: 1, a: 0.75 });
  equal(styled.textDecorationFills, []);
  send(writer, { ...set("TEXT", 1, 1), id: styled.id });
  equal(decorationColor(styled.textDecorationFills), { r: 0, g: 1, b: 0, a: 0.5 });
  equal(decorationColor(getStyleAt(styled.styleRuns, 1).textDecorationFills).b, 1);
  send(writer, { ...set("TEXT", 0, 0, true), id: styled.id });
  equal(decorationColor(styled.textDecorationFills), { r: 0, g: 1, b: 0, a: 0.5 });
  equal(getStyleAt(styled.styleRuns, 1).textDecorationFills, undefined);
  doc.close();
});

test("fixed and automatic underline lengths keep independent range overrides", () => {
  const graph = new SceneGraph(ids());
  const node = graph.createNode("TEXT", graph.getPages()[0].id, {
    text: "A😀g", textAutoResize: "NONE", textDecoration: "UNDERLINE",
    styleRuns: [{ start: 1, length: 2, style: { italic: true } }],
  });
  const doc = bindDocument("lengths", graph), writer = doc.attach("writer");
  const thickness = "textDecorationThickness", offset = "textUnderlineOffset";
  const command = (toggle, input, start = 1, end = 3, layer) =>
    ({ kind: "formatText", id: node.id, toggle, input, start, end, layer });
  for (const bad of [command(thickness, -0.5), command(offset, -1001), command(thickness, "1"),
    command(offset, Infinity), command(offset, undefined), command(thickness, Number.MAX_VALUE),
    command(offset, false), command(offset, null, 2, 3), command(thickness, 2, 1, 3, true)])
    reject(writer, bad, "invalid");
  const selected = () => getStyleAt(node.styleRuns, 1);
  send(writer, command(thickness, 2.5, 0, 0, true));
  send(writer, command(offset, -1000));
  send(writer, command(thickness, null));
  equal(selected(), { italic: true, textUnderlineOffset: -1000, textDecorationThickness: null });
  equal(send(writer, command(thickness, null)).revision, 3);
  send(writer, command(offset, -0.5, 3, 3));
  equal([node.textUnderlineOffset, selected().textUnderlineOffset], [-0.5, -1000]);
  send(writer, command(thickness, 0, 0, 0, true));
  equal([node.textDecorationThickness, selected()], [0, { italic: true, textUnderlineOffset: -1000 }]);
  send(writer, command(offset, null, 0, 0, true));
  equal([node.textUnderlineOffset, selected()], [null, { italic: true }]);
  for (let i = 0; i < 5; i++) send(writer, undo);
  equal(send(writer, undo).dirty, false);
  equal([node.textDecorationThickness, node.textUnderlineOffset, selected()], [null, null, { italic: true }]);
  send(writer, redo);
  equal(node.textDecorationThickness, 2.5);
  doc.close();
});

test("underline style and skip ink edit independent fields", () => {
  const graph = new SceneGraph(ids());
  const node = graph.createNode("TEXT", graph.getPages()[0].id, {
    text: "A😀g", textAutoResize: "NONE", textDecoration: "UNDERLINE",
    styleRuns: [{ start: 1, length: 2, style: { italic: true } }],
  });
  const doc = bindDocument("underline", graph), writer = doc.attach("writer");
  const style = "decorationStyle", skip = "decorationSkipInk";
  const command = (toggle, input, start = 1, end = 3, layer) =>
    ({ kind: "formatText", id: node.id, toggle, input, start, end, layer });
  for (const bad of [command(style, "DASHED"), command(skip, 0), command(skip, "false"),
    command(style, "SOLID", 2, 3), command(skip, true, 1, 3, true)]) reject(writer, bad, "invalid");
  const selected = () => getStyleAt(node.styleRuns, 1);
  send(writer, command(style, "WAVY"));
  send(writer, command(skip, false));
  equal(send(writer, command(skip, false)).revision, 2);
  equal(selected(), { italic: true, textDecorationStyle: "WAVY", textDecorationSkipInk: false });
  send(writer, command(style, "DOTTED", 3, 3));
  equal([node.textDecorationStyle, selected().textDecorationStyle], ["DOTTED", "WAVY"]);
  send(writer, command(style, "SOLID", 0, 0, true));
  equal(selected(), { italic: true, textDecorationSkipInk: false });
  send(writer, command(skip, false, 0, 0, true));
  equal([node.textDecoration, node.textDecorationSkipInk, selected()], ["UNDERLINE", false, { italic: true }]);
  for (let i = 0; i < 4; i++) send(writer, undo);
  equal(send(writer, undo).dirty, false);
  equal([node.textDecorationStyle, node.textDecorationSkipInk, selected()], ["SOLID", true, { italic: true }]);
  send(writer, redo);
  equal(selected().textDecorationStyle, "WAVY");
  doc.close();
});

test("family changes prefer the same slant, then the lighter equidistant face", () => {
  const family = "Family test";
  fontManager.setHostFontCatalog([{ family, faces: [
    { style: "Medium", weight: 500, italic: false }, { style: "Bold Italic", weight: 700, italic: true },
    { style: "Light Italic", weight: 300, italic: true }
  ] }]);
  const graph = new SceneGraph(ids());
  const node = graph.createNode("TEXT", graph.getPages()[0].id, { text: "ab", fontFamily: "Old",
    fontWeight: 500, italic: true, fontStyle: "Old Italic", opticalSizeFromFontSize: false,
    fontVariations: [{ axis: "opsz", value: 18 }, { axis: "wght", value: 510 }] });
  const doc = bindDocument("families", graph), writer = doc.attach("writer");
  const set = { kind: "formatText", id: node.id, toggle: "fontFamily", input: family, start: 0, end: 1 };
  for (const input of ["", "x\0", 1]) reject(writer, { ...set, input }, "invalid");
  send(writer, set);
  const run = getStyleAt(node.styleRuns, 0);
  equal([run.fontFamily, run.fontWeight, getStyleAt(node.styleRuns, 1).fontFamily], [family, 300, undefined]);
  send(writer, { ...set, end: 0, layer: true });
  equal([node.fontFamily, node.fontWeight, node.italic, node.fontStyle, node.fontVariations, node.styleRuns],
    [family, 300, true, null, [{ axis: "opsz", value: 18 }], []]);
  send(writer, undo);
  equal(send(writer, undo).dirty, false);
  equal(node.fontStyle, "Old Italic");
  doc.close();
  fontManager.setHostFontCatalog([]);
});

test("named faces keep the current slant, hand-set optical size and range scope", () => {
  const family = "Named test family";
  fontManager.setHostFontCatalog([{ family, faces: [
    { style: "Bold", weight: 700, italic: false }, { style: "Book", weight: 400, italic: false },
    { style: "Roman", weight: 400, italic: false }, { style: "Italic", weight: 400, italic: true }
  ] }]);
  const graph = new SceneGraph(ids());
  const node = graph.createNode("TEXT", graph.getPages()[0].id, { text: "ab", fontFamily: family,
    fontWeight: 400, fontStyle: "Book", opticalSizeFromFontSize: false,
    fontVariations: [{ axis: "opsz", value: 18 }, { axis: "wght", value: 450 }] });
  const doc = bindDocument("faces", graph), writer = doc.attach("writer");
  const set = (input, end = 1) => ({ kind: "formatText", id: node.id, toggle: "fontFace", input,
    start: 0, end, ...(end === 0 ? { layer: true } : {}) });
  equal(faceProperties(node), { faceName: "Book", faceNames: ["Book", "Roman", "Bold"] });
  reject(writer, set("Bad\0style"), "invalid");
  equal(send(writer, set("Italic")).revision, 0);
  equal(send(writer, set("Unknown")).revision, 0);
  send(writer, set("Roman"));
  equal(getStyleAt(node.styleRuns, 0).fontStyle, "Roman");
  equal(getStyleAt(node.styleRuns, 1).fontStyle, undefined);
  send(writer, set("Bold", 0));
  equal([node.fontStyle, node.fontWeight, node.fontVariations, node.styleRuns],
    ["Bold", 700, [{ axis: "opsz", value: 18 }], []]);
  send(writer, undo);
  equal(send(writer, undo).dirty, false);
  equal(node.fontStyle, "Book");
  doc.close();
  fontManager.setHostFontCatalog([]);
});

test("axis updates reject invalid inputs and ignore unavailable axes", () => {
  const graph = new SceneGraph(ids());
  const node = graph.createNode("TEXT", graph.getPages()[0].id, { text: "ab", fontFamily: "Absent test family" });
  const doc = bindDocument("axes", graph), writer = doc.attach("writer");
  const axis = (tag, value) => ({ kind: "formatText", id: node.id, toggle: "fontAxis", input: { tag, value }, start: 0, end: 1 });
  for (const bad of [axis("wght", "AUTO"), axis("opsz", "bad"), axis("wght", 1e39), axis("a", 1),
    axis("abcd", null), axis("op\0z", 12), { ...axis("wght", 400), layer: true }]) reject(writer, bad, "invalid");
  equal(send(writer, axis("wght", 850)).revision, 0);
  equal(send(writer, axis("opsz", "FIXED")).dirty, false);
  equal(node.styleRuns, []);
  doc.close();
});

test("line height mode fixes automatic pixels and restores Auto on a range", () => {
  const graph = new SceneGraph(ids());
  const node = graph.createNode("TEXT", graph.getPages()[0].id, { text: "ab", fontSize: 16, textAutoResize: "NONE",
    styleRuns: [{ start: 1, length: 1, style: { fontSize: 24 } }] });
  const doc = bindDocument("mode", graph), writer = doc.attach("writer");
  const mode = (input, start = 0, end = 0) => ({ kind: "formatText", id: node.id, toggle: "lineHeightMode", input, start, end });
  const mixed = graph.createNode("TEXT", graph.getPages()[0].id, { text: "ab", fontSize: 16,
    styleRuns: [{ start: 1, length: 1, style: { boundVariables: { lineHeight: "height" } } }] });
  const display = lengthProperties(graph, mixed, 0, 2, mixed);
  equal([display.lineHeightMode, display.lineHeightBinding], ["AUTO", "mixed"]);
  const fix = { ...mode("FIXED", 0, 2), id: mixed.id };
  send(writer, fix);
  equal(getStyleAt(mixed.styleRuns, 1).boundVariables.lineHeight, "height");
  send(writer, { ...fix, input: "AUTO" });
  equal(getStyleAt(mixed.styleRuns, 1).boundVariables.lineHeight, "height");
  send(writer, undo);
  equal(send(writer, undo).dirty, false);
  equal(getStyleAt(mixed.styleRuns, 1).boundVariables.lineHeight, "height");
  reject(writer, mode("BAD"), "invalid");
  send(writer, mode("FIXED", 1, 2));
  const second = () => getStyleAt(node.styleRuns, 1);
  equal(second().lineHeight, { value: 29, unit: "PIXELS" });
  send(writer, { ...mode("FIXED"), layer: true });
  equal(node.lineHeight, { value: 19, unit: "PIXELS" });
  equal(second().lineHeight.value, 29);
  equal(send(writer, mode("FIXED")).revision, 6);
  send(writer, mode("AUTO", 1, 2));
  equal(second().lineHeight, null);
  equal(node.lineHeight.value, 19);
  send(writer, undo);
  equal(second().lineHeight.value, 29);
  send(writer, undo);
  equal(send(writer, undo).dirty, false);
  doc.close();
});

test("line height and letter spacing retain units on ranges and layers", () => {
  const graph = new SceneGraph(ids());
  const node = graph.createNode("TEXT", graph.getPages()[0].id, { text: "ab", fontSize: 16, textAutoResize: "NONE" });
  const doc = bindDocument("lengths", graph), writer = doc.attach("writer");
  const set = (toggle, value, unit, end = 0) => ({ kind: "formatText", id: node.id, toggle,
    input: { value, unit }, start: 0, end, ...(end ? {} : { layer: true }) });
  for (const bad of [set("letterSpacing", 1, "EM"), set("lineHeight", -1, "PIXELS"), set("letterSpacing", 1e39, "PERCENT"),
    set("lineHeight", null, "PERCENT")]) reject(writer, bad, "invalid");
  send(writer, set("lineHeight", 140, "PERCENT", 1));
  send(writer, set("letterSpacing", -1.25, "PIXELS", 1));
  const first = () => getStyleAt(node.styleRuns, 0);
  equal(first().lineHeight, { value: 140, unit: "PERCENT" });
  equal(first().letterSpacing, { value: -1.25, unit: "PIXELS" });
  send(writer, set("lineHeight", 0, "PIXELS"));
  equal([node.lineHeight, first().lineHeight, first().letterSpacing.value], [{ value: 0, unit: "PIXELS" }, undefined, -1.25]);
  send(writer, set("letterSpacing", 8, "PERCENT"));
  equal([node.styleRuns, node.letterSpacing], [[], { value: 8, unit: "PERCENT" }]);
  for (let i = 0; i < 3; i++) send(writer, undo);
  equal(send(writer, undo).dirty, false);
  equal([node.styleRuns, node.lineHeight], [[], null]);
  doc.close();
});

test("size variables detach only on the edited target and return on Undo", () => {
  const graph = new SceneGraph(ids());
  graph.addCollection({ id: "c", name: "Sizes", modes: [{ modeId: "m", name: "Default" }], defaultModeId: "m", variableIds: [] });
  graph.addVariable({ id: "size", name: "Caption", type: "FLOAT", collectionId: "c", valuesByMode: { m: 16 } });
  const node = graph.createNode("TEXT", graph.getPages()[0].id, { text: "abc", fontSize: 32, textAutoResize: "NONE",
    boundVariables: { fontSize: "size" }, variableBindingScales: { fontSize: 2 },
    styleRuns: [{ start: 1, length: 1, style: { boundVariables: { fontSize: "missing" }, italic: true } }] });
  const doc = bindDocument("bound", graph), writer = doc.attach("writer");
  const binding = (start, end) => sizeBinding(graph, node, start, end);
  const edit = (start, end) => send(writer, { kind: "formatText", id: node.id, toggle: "fontSize", input: 24, start, end });
  equal(binding(0, 0), { sizeBinding: "bound", fontSize: 16 });
  equal(binding(1, 2).sizeBinding, "unresolved");
  equal(edit(1, 2).revision, 0);
  equal(binding(0, 2).sizeBinding, "mixed");
  edit(0, 2);
  equal(binding(0, 2).sizeBinding, "unbound");
  equal(binding(2, 3).sizeBinding, "bound");
  equal(getStyleAt(node.styleRuns, 1).italic, true);
  equal(send(writer, undo).dirty, false);
  equal(binding(0, 2).sizeBinding, "mixed");
  edit(0, 0);
  equal([node.fontSize, node.boundVariables, node.variableBindingScales], [24, {}, {}]);
  equal(send(writer, undo).dirty, false);
  equal([node.fontSize, node.boundVariables, node.variableBindingScales], [32, { fontSize: "size" }, { fontSize: 2 }]);
  const second = graph.createNode("TEXT", graph.getPages()[0].id, { text: "a\nb", fontSize: 16, textAutoResize: "NONE",
    boundVariables: { fontSize: "size" }, styleRuns: [{ start: 2, length: 1, style: { boundVariables: {} } }] });
  const change = { kind: "formatText", id: second.id, toggle: "fontSize", input: 24 };
  const before = send(writer, select(second.id));
  equal(send(writer, { ...change, start: 1, end: 2 }).revision, before.revision);
  send(writer, { ...change, start: 0, end: 0, layer: true });
  equal(second.styleRuns, []);
  doc.close();
});

test("font size follows a range, the caret base and a layer replacement", () => {
  const graph = new SceneGraph(ids());
  const node = graph.createNode("TEXT", graph.getPages()[0].id, { text: "abc", fontSize: 16, textAutoResize: "NONE",
    styleRuns: [{ start: 0, length: 2, style: { italic: true, fontSize: 20 } }] });
  const doc = bindDocument("size", graph), writer = doc.attach("writer");
  const size = (input, start = 0, end = 0, layer = undefined) => ({ kind: "formatText", id: node.id, toggle: "fontSize", input, start, end, layer });
  for (const bad of [null, "12", 0.99, 1000.1, NaN, Infinity]) reject(writer, size(bad), "invalid");
  send(writer, size(22.5, 1, 3));
  const first = () => getStyleAt(node.styleRuns, 0);
  equal([first().fontSize, getStyleAt(node.styleRuns, 1).fontSize, node.fontSize], [20, 22.5, 16]);
  send(writer, size(1, 2, 2));
  equal([node.fontSize, first().fontSize], [1, 20]);
  send(writer, size(1000, 0, 0, true));
  equal([node.fontSize, first()], [1000, { italic: true }]);
  send(writer, undo);
  send(writer, undo);
  equal(send(writer, undo).dirty, false);
  equal([node.fontSize, first()], [16, { italic: true, fontSize: 20 }]);
  doc.close();
});

test("font details group encodable switches and omit automatic and covered tags", () => {
  const graph = new SceneGraph(ids());
  const node = graph.createNode("TEXT", graph.getPages()[0].id, { text: "1/2", textAutoResize: "NONE" });
  const doc = bindDocument("details", graph), writer = doc.attach("writer");
  const set = (toggle, input) => ({ kind: "formatText", id: node.id, toggle, input, start: 0, end: 3 });
  for (const tag of ["CCMP", "DNOM", "SMCP", "FAKE", "ZERO "]) reject(writer, set(tag, true), "invalid");
  reject(writer, set("CASE", 1), "invalid");
  for (const tag of ["FRAC", "CASE", "DLIG", "SINF"]) send(writer, set(tag, true));
  const available = "zero frac case cpsp dlig salt mark sinf clig fake onum".split(" ").map(tag => ({ tag }));
  const details = figureProperties(getStyleAt(node.styleRuns, 0).fontFeatures, available);
  const switches = group => group.map(item => [item.tag, item.enabled]);
  equal(switches(details.letterCase), [["CASE", true], ["CPSP", false]]);
  equal(switches(details.numbers), [["FRAC", true], ["ZERO", false]]);
  equal(switches(details.letterforms), [["DLIG", true], ["SALT", false]]);
  equal(switches(details.other), [["SINF", true], ["CLIG", true], ["ONUM", false]]);
  equal(figureProperties([], [{ tag: "onum" }, { tag: "tnum" }]).other, []);
  for (let i = 0; i < 3; i++) send(writer, undo);
  equal(send(writer, undo).dirty, false);
  doc.close();
});

test("stylistic sets and character variants preserve names, order and FIG limits", () => {
  const graph = new SceneGraph(ids());
  const node = graph.createNode("TEXT", graph.getPages()[0].id, { text: "012", textAutoResize: "NONE" });
  const doc = bindDocument("sets", graph), writer = doc.attach("writer");
  const set = (toggle, input) => ({ kind: "formatText", id: node.id, toggle, input, start: 0, end: 0, layer: true });
  for (const tag of ["SS00", "SS21", "CV00", "CV100", "cv01", "SS1", "SS01\n"]) reject(writer, set(tag, true), "invalid");
  reject(writer, set("SS01", 1), "invalid");
  send(writer, set("SS20", true));
  send(writer, set("CV99", true));
  const available = [{ tag: "ss20", name: "Alternate" }, { tag: "ss01" }, { tag: "ss21" }, { tag: "cv99" }];
  const detail = figureProperties(node.fontFeatures, available);
  equal(detail.stylisticSets, [{ tag: "SS20", name: "Alternate", enabled: true }, { tag: "SS01", name: null, enabled: false }]);
  equal(detail.characterVariants, [{ tag: "CV99", name: null, enabled: true }]);
  send(writer, undo);
  equal(node.fontFeatures, [{ tag: "SS20", enabled: true }]);
  equal(send(writer, undo).dirty, false);
  doc.close();
});

test("number styles and positions reset their own tags in a single edit", () => {
  const graph = new SceneGraph(ids());
  const on = tag => ({ tag, enabled: true });
  const original = ["ZERO", "ONUM", "SUBS"].map(on);
  const node = graph.createNode("TEXT", graph.getPages()[0].id, {
    text: "123", textAutoResize: "NONE", fontFeatures: structuredClone(original),
  });
  const doc = bindDocument("figures", graph), writer = doc.attach("writer");
  const set = (toggle, input) => ({ kind: "formatText", id: node.id, toggle, input, start: 0, end: 0, layer: true });
  const offered = () => figureProperties(node.fontFeatures, [{ tag: "tnum" }]);
  equal(offered().numberStyles, ["DEFAULT", "TNUM_LNUM", "PNUM_ONUM"]);
  equal(offered().numberPositions, ["NORMAL", "SUBS"]);
  reject(writer, set("numberStyle", "TNUM"), "invalid");
  reject(writer, set("numberPosition", "DEFAULT"), "invalid");
  send(writer, set("numberStyle", "TNUM_LNUM"));
  equal(node.fontFeatures, ["ZERO", "SUBS", "TNUM", "LNUM"].map(on));
  send(writer, set("numberPosition", "SUPS"));
  equal(node.fontFeatures, ["ZERO", "TNUM", "LNUM", "SUPS"].map(on));
  send(writer, set("numberPosition", "NORMAL"));
  equal(offered().numberPositions, []);
  send(writer, set("numberStyle", "DEFAULT"));
  equal(node.fontFeatures, [on("ZERO")]);
  for (let i = 0; i < 3; i++) send(writer, undo);
  equal(send(writer, undo).dirty, false);
  equal(node.fontFeatures, original);
  doc.close();
});

test("common features edit the displayed style and retain unrelated tags", () => {
  const graph = new SceneGraph(ids());
  const base = { tag: "ZERO", enabled: true }, custom = { tag: "TNUM", enabled: true };
  const runs = [{ start: 1, length: 2, style: { italic: true, fontFeatures: [custom] } }];
  const node = graph.createNode("TEXT", graph.getPages()[0].id, {
    text: "ABC", textAutoResize: "NONE", fontFeatures: [base], styleRuns: structuredClone(runs),
  });
  const doc = bindDocument("features", graph), writer = doc.attach("writer");
  const set = (toggle, input, start = 0, end = 0) => ({ kind: "formatText", id: node.id, toggle, input, start, end });
  reject(writer, set("kern", true), "invalid");
  reject(writer, set("KERN", 1), "invalid");
  send(writer, set("KERN", false, 1, 3));
  equal(node.styleRuns[0].style.fontFeatures, [custom, { tag: "KERN", enabled: false }]);
  equal(send(writer, set("KERN", false, 1, 3)).revision, 1);
  send(writer, set("CALT", false, 2, 2));
  equal(node.fontFeatures, [base, { tag: "CALT", enabled: false }]);
  equal(node.styleRuns[0].style.fontFeatures.length, 2);
  send(writer, { ...set("LIGA", false), layer: true });
  equal(node.fontFeatures, [base, { tag: "CALT", enabled: false }, { tag: "LIGA", enabled: false }]);
  equal(node.styleRuns, [{ start: 1, length: 2, style: { italic: true } }]);
  send(writer, undo);
  send(writer, undo);
  equal(send(writer, undo).dirty, false);
  equal([node.fontFeatures, node.styleRuns], [[base], runs]);
  doc.close();
});

test("paragraph lengths inherit independently and preserve list metadata", () => {
  const graph = new SceneGraph(ids());
  const item = { listType: "CHECKLIST", indentation: 2, checked: true, listSpacing: 4 };
  const node = graph.createNode("TEXT", graph.getPages()[0].id, {
    text: "A\nB", textAutoResize: "NONE", textParagraphs: [structuredClone(item)],
  });
  const doc = bindDocument("spacing", graph), writer = doc.attach("writer");
  const range = (toggle, input, start = 0, end = 2) => ({ kind: "formatText", id: node.id, toggle, input, start, end });
  const layer = (toggle, input) => ({ ...range(toggle, input, 0, 0), layer: true });
  for (const input of [-1, null, "2", 1e40, Infinity]) reject(writer, range("listSpacing", input), "invalid");
  send(writer, range("paragraphSpacing", 6.5));
  equal(node.textParagraphs, [{ ...item, paragraphSpacing: 6.5 }]);
  send(writer, range("paragraphIndent", 8, 2, 2));
  equal(node.textParagraphs[1].paragraphIndent, 8);
  send(writer, layer("paragraphSpacing", 0));
  equal(node.textParagraphs[0], item);
  equal(send(writer, layer("paragraphSpacing", 0)).revision, 3);
  send(writer, layer("listSpacing", 7));
  equal([node.listSpacing, node.textParagraphs[0].listSpacing, node.textParagraphs[0].checked], [7, undefined, true]);
  send(writer, layer("paragraphIndent", 3));
  equal([node.paragraphIndent, node.textParagraphs.length], [3, 1]);
  for (let i = 0; i < 4; i++) send(writer, undo);
  equal(send(writer, undo).dirty, false);
  equal(node.textParagraphs, [item]);
  doc.close();
});

test("list inspector sets paragraph styles without toggling existing items", () => {
  const graph = new SceneGraph(ids());
  const item = { listType: "CHECKLIST", indentation: 2, checked: true };
  const node = graph.createNode("TEXT", graph.getPages()[0].id, {
    text: "A\nB\nC", textAutoResize: "NONE", textParagraphs: [structuredClone(item)],
  });
  const doc = bindDocument("lists", graph), writer = doc.attach("writer");
  const command = (input, start, end) => ({ kind: "formatText", id: node.id, toggle: "listType", input, start, end });
  reject(writer, command("BULLETS", 0, 2), "invalid");
  reject(writer, { ...command(1, 0, 0), toggle: "hangingList" }, "invalid");
  equal(send(writer, command("CHECKLIST", 0, 2)).revision, 0);
  send(writer, command("ORDERED", 0, 2));
  equal(node.textParagraphs, [{ listType: "ORDERED", indentation: 2 }]);
  send(writer, command("UNORDERED", 2, 2));
  equal(node.textParagraphs[1], { listType: "UNORDERED", indentation: 1 });
  send(writer, { ...command("CHECKLIST", 0, 0), layer: true });
  equal(node.textParagraphs.map(p => p.indentation), [2, 1, 1]);
  send(writer, { ...command(true, 2, 3), toggle: "hangingList" });
  equal(node.hangingList, true);
  send(writer, { ...command("NONE", 0, 0), layer: true });
  equal(node.textParagraphs, []);
  for (let i = 0; i < 4; i++) send(writer, undo);
  equal(send(writer, undo).dirty, false);
  equal([node.textParagraphs, node.hangingList], [[item], false]);
  doc.close();
});

test("truncation keeps the full text, character styles and explicit line limit", () => {
  const graph = new SceneGraph(ids());
  const runs = [{ start: 1, length: 2, style: { italic: true } }];
  const node = graph.createNode("TEXT", graph.getPages()[0].id, {
    text: "A😀B", textAutoResize: "NONE", styleRuns: structuredClone(runs),
  });
  const doc = bindDocument("truncate", graph), writer = doc.attach("writer");
  const command = (toggle, input) => ({ kind: "formatText", id: node.id, toggle, input, start: 1, end: 3 });
  for (const value of [0, 1.5, -1, 0x80000000, null, "2"]) reject(writer, command("maxLines", value), "invalid");
  reject(writer, command("textTruncation", "START"), "invalid");
  send(writer, command("textTruncation", "ENDING"));
  equal(node.maxLines, null);
  send(writer, command("maxLines", 2));
  equal(send(writer, command("maxLines", 2)).revision, 2);
  send(writer, command("textTruncation", "DISABLED"));
  equal([node.text, node.styleRuns, node.maxLines], ["A😀B", runs, 2]);
  send(writer, undo);
  equal([node.textTruncation, node.maxLines], ["ENDING", 2]);
  send(writer, undo);
  equal(node.maxLines, null);
  equal(send(writer, undo).dirty, false);
  doc.close();
});

test("alignment changes the text box and preserves selected character runs", () => {
  const graph = new SceneGraph(ids());
  const runs = [{ start: 1, length: 2, style: { italic: true } }];
  const node = graph.createNode("TEXT", graph.getPages()[0].id, {
    text: "A😀g", textAutoResize: "NONE", styleRuns: structuredClone(runs),
  });
  const doc = bindDocument("alignment", graph), writer = doc.attach("writer");
  const h = "textAlignHorizontal", v = "textAlignVertical";
  const command = (toggle, input, start = 1, end = 3, layer) =>
    ({ kind: "formatText", id: node.id, toggle, input, start, end, layer });
  const check = (x, y) => equal([node[h], node[v], node.styleRuns], [x, y, runs]);
  for (const bad of [command(h, "TOP"), command(v, "LEFT"), command(h, "CENTER", 2, 3),
    command(v, "BOTTOM", 1, 3, true)]) reject(writer, bad, "invalid");
  check("LEFT", "TOP");
  send(writer, command(h, "RIGHT"));
  equal(send(writer, command(h, "RIGHT")).revision, 1);
  send(writer, command(v, "BOTTOM", 0, 0, true));
  check("RIGHT", "BOTTOM");
  send(writer, undo);
  check("RIGHT", "TOP");
  equal(send(writer, undo).dirty, false);
  check("LEFT", "TOP");
  send(writer, redo);
  check("RIGHT", "TOP");
  send(writer, command(h, "JUSTIFIED", 3, 3));
  send(writer, command(v, "CENTER"));
  check("JUSTIFIED", "CENTER");
  reject(writer, command("textDirection", "LEFT"), "invalid");
  reject(writer, command("leadingTrim", "AUTO"), "invalid");
  const direction = send(writer, command("textDirection", "RTL"));
  equal(send(writer, command("textDirection", "RTL")).revision, direction.revision);
  send(writer, command("leadingTrim", "CAP_HEIGHT", 0, 0, true));
  equal([node.textDirection, node.leadingTrim, node.styleRuns], ["RTL", "CAP_HEIGHT", runs]);
  send(writer, undo);
  send(writer, undo);
  equal([node.textDirection, node.leadingTrim, node.styleRuns], ["AUTO", "NONE", runs]);
  doc.close();
});

test("decoration controls follow the first shown character across mixed runs", () => {
  const graph = new SceneGraph(ids());
  const node = graph.createNode("TEXT", graph.getPages()[0].id, {
    text: "Ab😀", textAutoResize: "NONE",
    styleRuns: [{ start: 0, length: 1, style: { textDecoration: "UNDERLINE", italic: true } }],
  });
  const doc = bindDocument("decoration", graph), writer = doc.attach("writer");
  const change = (start, end, input, layer) => ({ kind: "formatText", id: node.id, toggle: "decoration", start, end, input, layer });
  const shown = () => [0, 1, 2].map(i => getStyleAt(node.styleRuns, i).textDecoration ?? node.textDecoration);
  const line = "UNDERLINE", strike = "STRIKETHROUGH", none = "NONE";
  for (const bad of [change(0, 0, none), change(1, 3, line), change(0, 2, strike, true), change(1, 1, line, true)])
    reject(writer, bad, "invalid");
  // A caret displays the first character, so removing its underline
  // from the already plain base leaves both the override and history.
  equal(send(writer, change(2, 2, line)).revision, 0);
  equal(shown(), [line, none, none]);
  send(writer, change(0, 2, line));
  equal(shown(), [none, none, none]);
  send(writer, change(1, 4, strike));
  equal(shown(), [none, strike, strike]);
  send(writer, change(2, 2, line));
  equal(node.textDecoration, line);
  equal(shown(), [line, strike, strike]);
  send(writer, change(1, 4, strike));
  equal(shown(), [line, none, none]);
  send(writer, change(0, 0, strike, true));
  equal(shown(), [strike, strike, strike]);
  equal(node.styleRuns, [{ start: 0, length: 1, style: { italic: true } }]);
  for (let i = 0; i < 4; i++) send(writer, undo);
  equal(send(writer, undo).dirty, false);
  equal(shown(), [line, none, none]);
  send(writer, redo);
  equal(shown(), [none, none, none]);
  equal(node.text, "Ab😀");
  doc.close();
});

test("change displayed case on a range, at a caret and on the whole layer", () => {
  const graph = new SceneGraph(ids());
  const node = graph.createNode("TEXT", graph.getPages()[0].id, {
    text: "Hello world😀", textAutoResize: "NONE",
    styleRuns: [{ start: 0, length: 5, style: { italic: true } }],
  });
  const doc = bindDocument("case", graph), writer = doc.attach("writer");
  const change = (start, end, input, layer) => ({ kind: "formatText", id: node.id, toggle: "case", start, end, input, layer });
  send(writer, select(node.id));
  for (const bad of [change(0, 0, "uppercase"), change(6, 12, "UPPER"), change(6, 11, "LOWER", true),
    change(0, 0, "TITLE", "yes")]) reject(writer, bad, "invalid");
  const original = structuredClone(node.styleRuns);
  equal(send(writer, change(6, 11, "UPPER")).revision, 1);
  const selected = [...original, { start: 6, length: 5, style: { textCase: "UPPER" } }];
  equal(node.styleRuns, selected);
  equal(node.textCase, "ORIGINAL");
  equal(send(writer, change(6, 11, "UPPER")).revision, 1);
  equal(send(writer, change(3, 3, "TITLE")).revision, 2);
  equal(node.textCase, "TITLE");
  equal(node.styleRuns, selected);
  equal(send(writer, change(0, 0, "TITLE", true)).revision, 3);
  equal(node.styleRuns, original);
  equal(send(writer, change(0, 0, "TITLE", true)).revision, 3);
  send(writer, undo);
  equal(node.styleRuns, selected);
  send(writer, undo);
  equal(node.textCase, "ORIGINAL");
  equal(send(writer, undo).dirty, false);
  equal(node.styleRuns, original);
  send(writer, redo);
  equal(node.styleRuns, selected);
  for (const value of ["LOWER", "SMALL_CAPS", "SMALL_CAPS_FORCED", "ORIGINAL"]) {
    send(writer, change(0, 0, value, true));
    equal(node.textCase, value);
    equal(node.styleRuns, original);
  }
  send(writer, change(0, 5, "SMALL_CAPS"));
  equal(getStyleAt(node.styleRuns, 0).italic, true);
  equal(getStyleAt(node.styleRuns, 0).textCase, "SMALL_CAPS");
  equal(node.text, "Hello world😀");
  doc.close();
});

test("add and remove a text link on whole graphemes with independent history", () => {
  const graph = new SceneGraph(ids());
  const node = graph.createNode("TEXT", graph.getPages()[0].id, {
    text: "A😀B\nC", textAutoResize: "NONE", styleRuns: [{ start: 1, length: 2, style: { italic: true } }],
  });
  const doc = bindDocument("links", graph), writer = doc.attach("writer");
  const link = (start, end, input) => ({ kind: "formatText", id: node.id, toggle: "link", start, end, input });
  const urls = () => Array.from({ length: node.text.length }, (_, i) => getStyleAt(node.styleRuns, i)?.hyperlink?.value ?? null);
  const web = "https://example.org/page", mail = "mailto:me@example.org";
  const partial = [null, web, web, web, web, null];
  send(writer, select(node.id));
  for (const bad of [null, 7, "not a link", "javascript:void(0)", "https://example.org/\0x", "tel:1\ud800"])
    reject(writer, link(1, 4, bad), "invalid");
  reject(writer, link(2, 4, web), "invalid");
  equal(send(writer, link(1, 4, " example.org/page ")).revision, 1);
  equal(urls(), partial);
  equal(send(writer, link(1, 4, web)).revision, 1);
  equal(send(writer, link(3, 3, "me@example.org")).revision, 2);
  equal(urls(), Array(6).fill(mail));
  equal(send(writer, link(0, 3, " ")).revision, 3);
  equal(urls(), [null, null, null, mail, mail, mail]);
  equal(getStyleAt(node.styleRuns, 1).italic, true);
  send(writer, undo);
  equal(urls(), Array(6).fill(mail));
  send(writer, undo);
  equal(urls(), partial);
  equal(send(writer, undo).dirty, false);
  equal(node.styleRuns, [{ start: 1, length: 2, style: { italic: true } }]);
  equal(send(writer, redo).selection, [node.id]);
  equal(urls(), partial);
  doc.close();
});

test("tick one checklist paragraph without changing the selection or text", () => {
  const graph = new SceneGraph(ids()), page = graph.getPages()[0].id;
  const first = { listType: "UNORDERED", indentation: 1 };
  const second = { listType: "CHECKLIST", indentation: 2, paragraphSpacing: 6 };
  const node = graph.createNode("TEXT", page, { text: "A\nB", textAutoResize: "NONE", textParagraphs: [first, second] });
  const other = graph.createNode("RECTANGLE", page, {});
  const doc = bindDocument("checks", graph), writer = doc.attach("writer");
  const tick = { kind: "formatText", id: node.id, start: 2, end: 2, toggle: "check" };
  send(writer, select(other.id));
  reject(writer, { ...tick, start: 0 }, "invalid");
  equal(send(writer, { ...tick, start: 0, end: 0 }).revision, 0);
  equal(send(writer, tick).selection, [other.id]);
  equal(node.textParagraphs, [first, { ...second, checked: true }]);
  equal(send(writer, undo).dirty, false);
  equal(node.textParagraphs, [first, second]);
  send(writer, redo);
  send(writer, tick);
  equal(node.textParagraphs, [first, { ...second, checked: false }]);
  equal(node.text, "A\nB");
  doc.close();
});

test("indent only list items and preserve ticks, spacing and history at both limits", () => {
  const graph = new SceneGraph(ids());
  const plain = { listType: "NONE", indentation: 0 };
  const item = { listType: "CHECKLIST", indentation: 1, checked: true, paragraphSpacing: 7 };
  const node = graph.createNode("TEXT", graph.getPages()[0].id, {
    text: "A\nB", textAutoResize: "NONE", textParagraphs: [plain, item]
  });
  const doc = bindDocument("indent", graph), writer = doc.attach("writer");
  const change = (toggle, end = 3) => send(writer, { kind: "formatText", id: node.id, start: 0, end, toggle });
  equal(change("outdent").revision, 0);
  equal(change("indent", 2).revision, 0);
  for (let depth = 2; depth <= 5; depth++) {
    equal(change("indent").revision, depth - 1);
    equal(node.textParagraphs, [plain, { ...item, indentation: depth }]);
  }
  equal(change("indent").revision, 4);
  send(writer, undo);
  equal(node.textParagraphs, [plain, { ...item, indentation: 4 }]);
  change("outdent");
  equal(node.textParagraphs, [plain, { ...item, indentation: 3 }]);
  doc.close();
});

test("list shortcuts toggle only the paragraphs touched by a selection or caret", () => {
  const graph = new SceneGraph(ids());
  const first = { listType: "ORDERED", indentation: 3, paragraphSpacing: 8 };
  const second = { listType: "CHECKLIST", indentation: 1, checked: true };
  const node = graph.createNode("TEXT", graph.getPages()[0].id, {
    text: "A\nB\nC", textAutoResize: "NONE", textParagraphs: [first, second]
  });
  const doc = bindDocument("lists", graph), writer = doc.attach("writer");
  const toggle = (start, end, toggle) => send(writer, { kind: "formatText", id: node.id, start, end, toggle });
  toggle(0, 2, "numbers");
  equal(node.textParagraphs, [{ ...first, listType: "NONE", indentation: 0 }, second]);
  equal(send(writer, undo).dirty, false);
  toggle(2, 2, "bullets");
  equal(node.textParagraphs, [first, { listType: "UNORDERED", indentation: 1 }]);
  toggle(0, 5, "numbers");
  const ordered = { listType: "ORDERED", indentation: 1 };
  equal(node.textParagraphs, [first, ordered, ordered]);
  toggle(0, 5, "numbers");
  equal(node.textParagraphs, [{ ...first, listType: "NONE", indentation: 0 }]);
  send(writer, undo);
  equal(node.textParagraphs, [first, ordered, ordered]);
  send(writer, redo);
  equal(node.text, "A\nB\nC");
  doc.close();
});

test("inspector face toggles follow the first character and keep manual optical size", () => {
  const graph = new SceneGraph(ids());
  const opsz = { axis: "opsz", value: 18 };
  const label = graph.createNode("TEXT", graph.getPages()[0].id, {
    text: "ABC", textAutoResize: "NONE", fontWeight: 400, opticalSizeFromFontSize: false,
    fontVariations: [opsz, { axis: "wght", value: 550 }],
    styleRuns: [{ start: 0, length: 1, style: { fontWeight: 700, fontStyle: "Bold" } }],
  });
  const doc = bindDocument("faces", graph), writer = doc.attach("writer");
  const command = (input, start, end, layer) => ({ kind: "formatText", toggle: "face", id: label.id, input, start, end, layer });
  reject(writer, command("LIGHT", 0, 2), "invalid");
  send(writer, command("BOLD", 0, 2));
  for (const i of [0, 1]) {
    const style = getStyleAt(label.styleRuns, i);
    equal([style.fontWeight ?? label.fontWeight, style.fontStyle, style.fontVariations], [400, undefined, [opsz]]);
  }
  equal(label.fontVariations.length, 2);
  equal(send(writer, undo).dirty, false);
  send(writer, command("ITALIC", 0, 0, true));
  equal([label.italic, label.fontVariations, getStyleAt(label.styleRuns, 0).fontWeight], [true, [opsz], 700]);
  send(writer, command("BOLD", 0, 0, true));
  equal([label.fontWeight, label.styleRuns], [400, []]);
  send(writer, undo);
  equal(getStyleAt(label.styleRuns, 0).fontWeight, 700);
  doc.close();
});

test("text formatting toggles selected graphemes or the label default", () => {
  const graph = new SceneGraph(ids()), page = graph.getPages()[0].id;
  const link = { type: "URL", value: "https://example.invalid/" };
  const label = graph.createNode("TEXT", page, { text: "A😀B", textAutoResize: "NONE", fontWeight: 400,
    styleRuns: [{ start: 0, length: 1, style: { hyperlink: link } }] });
  const doc = bindDocument("format", graph);
  const writer = doc.attach("writer"), mover = doc.attach("mover", "move");
  const bold = { kind: "formatText", id: label.id, start: 0, end: 3, toggle: "bold" };
  reject(mover, bold, "forbidden");
  for (const invalid of [{ start: -1 }, { end: 2 }, { end: 5 }, { start: 4 }, { toggle: "fontFamily" }])
    reject(writer, { ...bold, ...invalid }, "invalid");
  const bullet = { ...bold, toggle: "bullets", start: 2, end: 2 };
  for (const invalid of [{ start: -1 }, { start: 0.5 }, { end: 5 }, { start: 3 }])
    reject(writer, { ...bullet, ...invalid }, "invalid");
  const style = offset => getStyleAt(label.styleRuns, offset);
  equal(send(writer, bold).revision, 1);
  equal([style(0).hyperlink, style(0).fontWeight, style(2).fontWeight, style(3).fontWeight], [link, 700, 700, undefined]);
  equal(send(writer, undo).dirty, false);
  equal(style(0), { hyperlink: link });
  send(writer, redo);
  send(writer, { ...bold, start: 1, end: 4, toggle: "italic" });
  send(writer, { ...bold, start: 1, toggle: "underline" });
  equal([style(1).fontWeight, style(1).italic, style(1).textDecoration, style(3).italic], [700, true, "UNDERLINE", true]);
  send(writer, bold);
  equal([style(0).fontWeight, style(0).hyperlink, style(2).italic], [undefined, link, true]);
  const runs = structuredClone(label.styleRuns);
  for (const [toggle, field, value] of [["bold", "fontWeight", 700], ["italic", "italic", true],
    ["underline", "textDecoration", "UNDERLINE"]]) {
    const original = label[field];
    send(writer, { ...bold, start: 3, toggle });
    equal(label[field], value);
    equal(label.styleRuns, runs);
    send(writer, undo);
    equal(label[field], original);
  }
  equal(label.text, "A😀B");
  send(writer, bullet);
  equal(label.textParagraphs, [{ listType: "UNORDERED", indentation: 1 }]);
  send(writer, { ...bullet, start: 0, toggle: "indent" });
  equal(label.textParagraphs, [{ listType: "UNORDERED", indentation: 2 }]);
  doc.close();
});

{
  const family = "Fixture Regular Only";
  fontManager.setHostFontCatalog([{ family, faces: [{ style: "Regular", weight: 400, italic: false }] }]);
  const graph = new SceneGraph(ids());
  const node = graph.createNode("TEXT", graph.getPages()[0].id, { text: "AB", textAutoResize: "NONE", fontFamily: family });
  const doc = bindDocument("faces", graph), writer = doc.attach("writer");
  const command = { kind: "formatText", id: node.id, start: 0, end: 2, toggle: "underline" };
  const face = { ...command, toggle: "face", input: "ITALIC" };
  const skipped = await writer.applyText(writer.request(face), async () => { throw Error("Measured missing face"); });
  equal([skipped.revision, skipped.dirty], [0, false]);
  for (const toggle of ["bold", "italic"]) for (const end of [0, 2])
    equal(send(writer, { ...command, toggle, end }).revision, 0);
  equal((await writer.applyText(writer.request(command), async () => false)).reason, "text-too-large");
  equal(node.styleRuns, []);
  equal((await writer.applyText(writer.request(command), async () => true)).revision, 1);
  equal(getStyleAt(node.styleRuns, 0).textDecoration, "UNDERLINE");
  doc.close();
  fontManager.setHostFontCatalog([]);
  passed.push("known missing faces skip formatting before measurement");
}

{
  const family = "Noto Naskh Arabic";
  const graph = new SceneGraph(ids());
  const label = graph.createNode("TEXT", graph.getPages()[0].id, { text: "AB", textAutoResize: "NONE", fontFamily: family });
  const doc = bindDocument("catalog reset", graph), writer = doc.attach("writer");
  const edit = { kind: "formatText", id: label.id, start: 0, end: 2, toggle: "face", input: "ITALIC" };
  const resolver = fontManager.webFonts;
  const original = resolver.familyFaces;
  const regular = { style: "Regular", weight: 400, italic: false };
  const italic = { style: "Italic", weight: 400, italic: true };
  const stop = () => self.dispatchEvent(new Event("stoponlinefonts"));
  let held, lookups = 0, measured = 0;
  resolver.familyFaces = name => {
    equal(name, family);
    lookups++;
    return onlineFontsAllowed() ? held : Promise.resolve([]);
  };
  try {
    const first = Promise.withResolvers();
    held = first.promise;
    allowOnlineFonts(true);
    const pending = writer.applyText(writer.request(edit), async () => { measured++; return true; });
    equal(lookups, 1);
    stop();
    equal(onlineFontsAllowed(), false);
    first.resolve([regular]);
    const result = await pending;
    equal([result.revision, result.dirty, label.styleRuns, measured], [0, false, [], 0]);
    equal(lookups, 2);
    equal(fontManager.loadedFamilyFaces(family)?.map(({ style, weight, italic }) => ({ style, weight, italic })), [regular]);

    held = Promise.resolve([regular, italic]);
    allowOnlineFonts(true);
    const duringMeasure = await writer.applyText(writer.request(edit), async () => { measured++; stop(); return true; });
    equal([duringMeasure.revision, duringMeasure.dirty, label.styleRuns, measured, lookups], [0, false, [], 1, 4]);

    const stale = Promise.withResolvers();
    held = stale.promise;
    allowOnlineFonts(true);
    const outdated = writer.applyText(writer.request(edit), async () => { throw Error("Measured a stale request"); });
    send(writer, { kind: "move", id: label.id, x: 20, y: 0 });
    stop();
    stale.resolve([regular]);
    equal([(await outdated).reason, lookups, label.styleRuns], ["stale", 5, []]);

    held = Promise.resolve([regular, italic]);
    allowOnlineFonts(true);
    const offered = await writer.applyText(writer.request(edit), async () => true);
    equal([offered.revision, getStyleAt(label.styleRuns, 0).italic, lookups], [2, true, 6]);
  } finally {
    resolver.familyFaces = original;
    allowOnlineFonts(false);
    doc.close();
  }
  passed.push("a face lookup invalidated by Stop checks the offline catalog before editing");
}

test("card labels can be selected but cannot become top-level edits", () => {
  const graph = new SceneGraph(ids());
  const [page] = graph.getPages();
  const card = graph.createNode("FRAME", page.id, { layoutMode: "VERTICAL" });
  const label = graph.createNode("TEXT", card.id, { name: "Label", width: 200, height: 14 });
  const plain = graph.createNode("FRAME", page.id, { x: 300 });
  const other = graph.createNode("TEXT", plain.id, {});
  const nested = graph.createNode("FRAME", card.id, { x: 400 });
  const deep = graph.createNode("TEXT", nested.id, {});
  const internal = graph.createNode("TEXT", card.id, { internalOnly: true });
  const away = graph.addPage("Other");
  const session = bindDocument("cards", graph);
  const a = session.attach("canvas"), b = session.attach("split", "read");
  equal(send(a, select(label.id)).selection, [label.id]);
  equal(b.snapshot().selection, []);
  equal(send(b, select(label.id)).selection, [label.id]);
  reject(a, select(internal.id), "unknown-layer");
  for (const id of [label.id, other.id, deep.id]) {
    equal(send(a, select(id)).selection, [id]);
    equal(b.snapshot().selection, [label.id]);
    for (const edit of [move(id, 10), pick(id, 0.5), { kind: "delete", id }])
      reject(a, edit, "unknown-layer");
    equal(a.beginDrag(id), null);
  }
  equal(send(a, select(label.id, card.id)).selection, [card.id]);
  equal(a.snapshot().revision, 0);
  send(b, { kind: "page", id: away.id });
  for (const id of [label.id, other.id, deep.id]) reject(b, select(id), "unknown-layer");
  session.close();
});

test("selection reaches swatches through section rows without granting edits", () => {
  const graph = new SceneGraph(ids());
  const [page] = graph.getPages();
  const section = graph.createNode("SECTION", page.id, {});
  const rows = graph.createNode("FRAME", section.id, { layoutMode: "VERTICAL" });
  const row = graph.createNode("FRAME", rows.id, { layoutMode: "HORIZONTAL" });
  const card = graph.createNode("FRAME", row.id, { layoutMode: "VERTICAL" });
  const chip = graph.createNode("RECTANGLE", card.id, {});
  const loose = graph.createNode("RECTANGLE", section.id, {});
  const label = graph.createNode("TEXT", card.id, {});
  const looseLabel = graph.createNode("TEXT", section.id, {});
  const group = graph.createNode("GROUP", row.id, {});
  const grouped = graph.createNode("FRAME", group.id, {});
  const hidden = graph.createNode("FRAME", card.id, { internalOnly: true });
  const privateChip = graph.createNode("RECTANGLE", hidden.id, {});
  const other = graph.addPage("Other");
  const session = bindDocument("swatch", graph);
  const a = session.attach("canvas"), b = session.attach("split", "read");
  equal(send(b, select(card.id)).selection, [card.id]);
  for (const id of [row.id, card.id, chip.id, label.id]) {
    equal(send(a, select(id)).selection, [id]);
    reject(a, move(id, 10), "unknown-layer");
    reject(a, pick(id, 0.5), "unknown-layer");
    reject(a, { kind: "delete", id }, "unknown-layer");
    equal(a.beginDrag(id), null);
  }
  equal(send(a, select(chip.id, row.id)).selection, [row.id]);
  for (const id of [loose.id, looseLabel.id, grouped.id, privateChip.id]) reject(a, select(id), "unknown-layer");
  equal(b.snapshot().selection, [card.id]);
  equal(a.snapshot().revision, 0);
  equal(a.snapshot().dirty, false);
  send(b, { kind: "page", id: other.id });
  reject(b, select(chip.id), "unknown-layer");
  session.close();
});

test("deeper frame selection follows ancestry without granting paint or structural edits", () => {
  const graph = new SceneGraph(ids());
  const [page] = graph.getPages();
  const top = graph.createNode("FRAME", page.id, {});
  const inner = graph.createNode("FRAME", top.id, {});
  const leaf = graph.createNode("RECTANGLE", inner.id, {});
  const hidden = graph.createNode("FRAME", top.id, { internalOnly: true });
  const privateLeaf = graph.createNode("RECTANGLE", hidden.id, {});
  const group = graph.createNode("GROUP", top.id, {});
  const grouped = graph.createNode("RECTANGLE", group.id, {});
  const other = graph.addPage("Other");
  const session = bindDocument("deep", graph);
  const a = session.attach("canvas"), b = session.attach("split", "read");
  equal(send(a, select(inner.id)).selection, [inner.id]);
  equal(send(b, select(leaf.id)).selection, [leaf.id]);
  equal(send(a, select(leaf.id, inner.id)).selection, [inner.id]);
  for (const id of [hidden.id, privateLeaf.id, grouped.id, group.id]) {
    reject(a, select(id), "unknown-layer");
  }
  for (const id of [inner.id, leaf.id]) {
    if (id === leaf.id) reject(a, move(id, 10), "unknown-layer");
    reject(a, pick(id, 0.5), "unknown-layer");
    reject(a, { kind: "delete", id }, "unknown-layer");
    if (id === leaf.id) equal(a.beginDrag(id), null);
  }
  equal(a.snapshot().revision, 0);
  equal(a.snapshot().dirty, false);
  send(a, { kind: "delete", id: top.id });
  equal(b.sync(0).selection, []);
  send(a, undo);
  equal(send(b, select(leaf.id)).selection, [leaf.id]);
  send(b, { kind: "page", id: other.id });
  reject(b, select(leaf.id), "unknown-layer");
  session.close();
});

test("page visits are local, history and saves are shared", () => {
  const graph = new SceneGraph(ids());
  const [first] = graph.getPages();
  const internal = graph.addPage("Resources");
  graph.updateNode(internal.id, { internalOnly: true });
  const second = graph.addPage(first.name);
  const session = bindDocument("visits", graph);
  const a = session.attach("a"), b = session.attach("b"), reader = session.attach("r", "read");
  const page = id => ({ kind: "page", id });
  const firstId = send(a, create).created;
  send(b, select(firstId));
  send(a, { kind: "camera", x: 1, y: 2, zoom: 3 });
  const before = a.snapshot();
  const delayed = a.request(create);
  const drag = a.beginDrag(firstId);
  drag.sample(4, 5);
  reject(a, page(internal.id), "unknown-page");
  reject(a, page(firstId), "unknown-page");
  send(a, page(first.id));
  equal(a.snapshot(), before);
  equal(drag.preview(), move(firstId, 4, 5));
  const ticket = session.beginSave();
  const next = a.request(page(second.id));
  const after = a.apply(next);
  equal(after.page, second.id);
  equal(after.rows, undefined);
  equal(a.snapshot().rows, []);
  equal(after.selection, []);
  equal(after.camera, { x: 0, y: 0, zoom: 1 });
  equal(after.revision, before.revision);
  equal(after.undo, before.undo);
  equal(drag.finish().reason, "no-draft");
  equal(b.snapshot().selection, [firstId]);
  equal(a.apply(delayed).reason, "stale");
  equal(receive(before, after), null);
  equal(receive(before, a.sync(before.revision)), a.snapshot());
  equal(receive(before, a.sync(before.revision, after.visit)), null);
  equal(a.beginDrag(firstId), null);
  reject(a, move(firstId, 0), "unknown-layer");
  send(a, page(first.id));
  equal(a.snapshot().camera, before.camera);
  equal(a.apply(a.request(create, "new", before.revision, before.visit)).reason, "stale");
  equal(a.beginDrag(firstId, before.revision, before.visit), null);
  equal(a.apply({ ...delayed, requestId: "legacy", visit: undefined }).reason, "stale");
  equal(a.apply(next), after);
  equal(a.snapshot().page, first.id);
  send(a, page(second.id));
  ticket.complete(true);
  equal(a.snapshot().dirty, false);
  send(reader, page(second.id));
  reject(reader, create, "forbidden");
  const right = b.snapshot();
  const secondId = send(a, create).created;
  equal(a.snapshot().rows[0].parentId, second.id);
  equal(reader.snapshot().rows[0].id, secondId);
  equal(receive(right, b.sync(right.revision)), b.snapshot());
  equal(b.snapshot().selection, [firstId]);
  const left = a.snapshot();
  send(b, undo);
  equal(a.snapshot().selection, []);
  equal(receive(left, a.sync(left.revision, left.visit)), a.snapshot());
  equal(a.snapshot().rows, []);
  equal(b.snapshot().dirty, false);
  send(b, redo);
  equal(a.snapshot().rows[0].id, secondId);
  equal(b.snapshot().page, first.id);
  equal(b.snapshot().rows[0].id, firstId);
  session.close();
});

test("source parity, two views, independent file, cancel and one commit", () => {
  const source = createEditor({ graph: new SceneGraph(ids()) });
  const doc = openDocument("A", ids()),
    other = openDocument("B", ids());
  const a = doc.attach("left"),
    b = doc.attach("right"),
    c = other.attach("left");
  const id = send(a, create).created;
  const ref = source.createShape(
    "RECTANGLE",
    16,
    20,
    80,
    60,
    source.state.currentPageId,
    "Port witness",
  );
  source.select([ref]);
  equal(ref, id);
  compare(a, source);
  send(c, create); // Deliberately colliding GUIDs.
  const untouched = c.snapshot();
  const camera = { kind: "camera", x: 7, y: 13, zoom: 2 };
  send(b, camera);
  equal(a.snapshot().camera, { x: 0, y: 0, zoom: 1 });
  const initial = a.snapshot();
  const drag = a.beginDrag(id);
  for (let i = 1; i <= 100; i++) equal(drag.sample(16 + (32 * i) / 100, 20 - (8 * i) / 100), true);
  equal(drag.preview(), move(id, 48));
  equal(a.snapshot(), initial);
  equal(b.snapshot().rows, initial.rows);
  const result = drag.finish("drag");
  equal(result.revision, 2);
  equal(drag.finish("again").reason, "no-draft");
  const retry = { ...a.request(move(id, 48), "drag"), baseRevision: 1 };
  equal(a.apply(retry), result);
  source.graph.updateNode(ref, { x: 48, y: 12 });
  source.commitMove(new Map([[ref, { x: 16, y: 20 }]]));
  compare(a, source);
  equal(b.snapshot().rows, a.snapshot().rows);
  equal(b.snapshot().selection, []);
  equal(b.snapshot().camera, { x: 7, y: 13, zoom: 2 });
  send(a, undo);
  source.undo.undo();
  compare(a, source);
  equal(a.snapshot().rows, initial.rows);
  send(a, redo);
  source.undo.redo();
  compare(a, source);
  const cancelled = a.beginDrag(id);
  cancelled.sample(100, 120);
  cancelled.cancel();
  equal(cancelled.finish("cancel").reason, "no-draft");
  equal(a.snapshot().revision, 4);
  compare(a, source);
  equal(c.snapshot(), untouched);
  // Negative control: a one-unit source discrepancy must fail comparison.
  source.graph.updateNode(id, { x: 49 });
  let caught = false;
  try {
    compare(a, source);
  } catch {
    caught = true;
  }
  equal(caught, true);
  source.dispose();
  doc.close();
  other.close();
});

test("paint.shader.effect-undo", () => {
  const graph = new SceneGraph();
  const shadow = { type: "DROP_SHADOW", color: { r: 0, g: 0, b: 0, a: 1 },
    offset: { x: 0, y: 8 }, radius: 0, spread: 0, visible: true };
  const { id } = graph.createNode("RECTANGLE", graph.getPages()[0].id, { effects: [shadow] });
  const doc = bindDocument("effect-undo", graph);
  const view = doc.attach("canvas");
  const read = () => graph.getNode(id);
  const wave = { components: [{ type: "WaveDistortion" }] };
  const twirl = { components: [{ type: "Twirl" }] };
  const intent = { kind: "setShaderEffect", id, index: 0, preset: wave };
  const state = () => {
    const { revision, dirty, undo, redo } = view.snapshot();
    return [revision, dirty, undo, redo];
  };
  const initial = state();
  const step = send(view, intent).undo;
  const [effect] = read().effects;
  equal([effect.type, effect.visible, shaderOfEffect(read(), effect)?.preset], ["SHADER", true, wave]);
  equal(state(), [1, true, "Set shader effect", initial[3]]);
  send(view, { ...intent, preset: twirl });
  const verifyShader = preset => {
    equal(read().effects[0].shader, effect.shader);
    equal(shaderOfEffect(read(), read().effects[0])?.preset, preset);
  };
  verifyShader(twirl);
  equal(state(), [2, true, step, initial[3]]);
  send(view, undo);
  verifyShader(wave);
  equal(state(), [3, true, step, step]);
  send(view, undo);
  equal(read().effects, [shadow]);
  equal(state(), [4, false, initial[2], step]);
  reject(view, undo, "empty-history");
  for (const bad of [{ index: -1 }, { index: 1 }, { preset: { components: [] } },
    { preset: { components: [null] } }, { preset: { components: [{ type: "NotAShader" }] } }]) {
    reject(view, { ...intent, ...bad }, "invalid");
    equal(state(), [4, false, initial[2], step]);
    equal(read().effects, [shadow]);
  }
  doc.close();
});

test("paint.shader.split-effects and remove-effects", () => {
  const graph = new SceneGraph();
  const shadow = { type: "DROP_SHADOW", color: { r: 0, g: 0, b: 0, a: 1 },
    offset: { x: 0, y: 8 }, radius: 0, spread: 0, visible: true };
  const figma = { type: "SHADER", customEffectId: "figma:shader", visible: false };
  const { id } = graph.createNode("RECTANGLE", graph.getPages()[0].id, {
    effects: [shadow, figma],
  });
  const doc = bindDocument("shader-effects", graph);
  const view = doc.attach("canvas");
  const read = () => graph.getNode(id);
  const entry = index => shaderOfEffect(read(), read().effects[index]);
  const wave = { components: [{ type: "WaveDistortion" }] };
  const twirl = { components: [{ type: "Twirl" }] };
  const intent = { kind: "setShaderEffects", id, presets: [wave, twirl] };
  const initial = view.snapshot();
  for (const presets of [undefined, {}, [wave, null], [wave, { components: [] }],
    Array(9).fill(wave), [{ components: Array(8).fill(wave.components[0]) }, twirl]]) {
    reject(view, { ...intent, presets }, "invalid");
    equal(view.snapshot(), initial);
    equal(read().effects, [shadow, figma]);
  }
  equal(send(view, intent).undo, "Set shader effects");
  const split = read().effects;
  equal(split.slice(0, 2), [shadow, figma]);
  equal(split.slice(2).map(effect => [effect.type, effect.visible]), [["SHADER", true], ["SHADER", true]]);
  const [first, second] = [entry(2), entry(3)];
  equal([first.preset, second.preset], [wave, twirl]);
  equal(first.image === second.image, false);
  send(view, undo);
  equal(read().effects, [shadow, figma]);
  equal(view.snapshot().dirty, false);
  send(view, redo);
  equal(read().effects, split);
  equal([entry(2), entry(3)], [first, second]);

  const boundVariables = { "effects/1/radius": "twirl-radius", "effects/2/radius": "shadow-radius" };
  const variableBindingScales = { "effects/1/radius": 3, "effects/2/radius": 2 };
  graph.updateNode(id, { effects: [...split.slice(2), shadow, figma], boundVariables, variableBindingScales });
  send(view, { ...intent, presets: [twirl] });
  equal(read().effects, [split[2], shadow, figma]);
  equal(entry(0), { image: first.image, preset: twirl });
  equal(read().boundVariables, { "effects/1/radius": "shadow-radius" });
  equal(read().variableBindingScales, { "effects/1/radius": 2 });
  send(view, { ...intent, presets: [] });
  equal(read().effects, [shadow, figma]);
  equal(read().boundVariables, { "effects/0/radius": "shadow-radius" });
  equal(read().variableBindingScales, { "effects/0/radius": 2 });
  send(view, undo);
  equal(read().effects, [split[2], shadow, figma]);
  equal(entry(0), { image: first.image, preset: twirl });
  send(view, undo);
  equal(read().effects, [...split.slice(2), shadow, figma]);
  equal([entry(0), entry(1)], [first, second]);
  equal(read().boundVariables, boundVariables);
  equal(read().variableBindingScales, variableBindingScales);
  send(view, { ...intent, presets: [twirl] });
  graph.updateNode(id, { effects: [{ ...read().effects[0], visible: false }, shadow, figma] });
  send(view, intent);
  equal(read().effects.map(effect => effect.visible), [false, true, false, false]);
  doc.close();
});

test("create rectangle with drawn bounds as one history step", () => {
  const doc = openDocument("draw", ids());
  const view = doc.attach("canvas");
  const sibling = send(view, create).created;
  const before = view.snapshot();
  const drawn = { ...create, name: "Rectangle", x: -24.5, y: 91.25, width: 57.5, height: 31.75 };
  for (const dimensions of [{ width: 0 }, { height: -1 }, { width: Infinity }, { height: NaN }]) {
    reject(view, { ...drawn, ...dimensions }, "invalid");
    equal(view.snapshot(), before);
  }
  const id = send(view, drawn).created;
  const after = view.snapshot();
  const { kind, ...geometry } = drawn;
  equal(after.rows, [...before.rows, { id, parentId: before.page, ...geometry, opacity: 1 }]);
  equal(after.selection, [id]);
  equal(after.revision, before.revision + 1);
  send(view, undo);
  equal(view.snapshot().rows.map(row => row.id), [sibling]);
  send(view, redo);
  equal(view.snapshot().rows, after.rows);
  doc.close();
});

test("create and move an ellipse with undo and redo", () => {
  const graph = new SceneGraph(ids());
  const doc = bindDocument("ellipse", graph);
  const view = doc.attach("canvas");
  const sibling = send(view, { ...create, shape: "RECTANGLE" }).created;
  equal(graph.getNode(sibling).type, "RECTANGLE");
  const before = view.snapshot();
  const ellipse = { ...create, shape: "ELLIPSE", name: "Ellipse", x: 180, y: 120, width: 65, height: 46 };
  const id = send(view, ellipse).created;
  const after = view.snapshot();
  equal(graph.getNode(id).type, "ELLIPSE");
  const { kind, shape, ...bounds } = ellipse;
  equal(after.rows, [...before.rows, { id, parentId: before.page, ...bounds, opacity: 1 }]);
  equal([after.selection, after.revision, after.undo], [[id], before.revision + 1, "Create ellipse"]);
  const journal = doc.log();
  for (const shape of ["LINE", "", null]) {
    reject(view, { ...ellipse, shape }, "invalid");
    equal(view.snapshot(), after);
  }
  reject(view, { ...ellipse, width: 0 }, "invalid");
  equal(view.snapshot(), after);
  for (const [width, height] of [[5000, 100], [100, 5000], [5000, 5000]]) {
    reject(view, { ...ellipse, width, height }, "invalid");
    equal(view.snapshot(), after);
  }
  equal(doc.log(), journal);
  send(view, move(id, 204, 120));
  equal(view.snapshot().rows.at(-1).x, 204);
  send(view, undo);
  equal(view.snapshot().rows, after.rows);
  send(view, undo);
  equal(view.snapshot().rows, before.rows);
  send(view, redo);
  equal(graph.getNode(id).type, "ELLIPSE");
  equal(view.snapshot().rows, after.rows);
  send(view, redo);
  equal(view.snapshot().rows.at(-1).x, 204);
  doc.close();
});

test("create a directed line in one edit and reject invalid geometry", () => {
  const graph = new SceneGraph(ids());
  const doc = bindDocument("line", graph);
  const view = doc.attach("canvas");
  const before = view.snapshot();
  const line = { ...create, shape: "LINE", name: "Line", x: 290, y: 240, width: Math.hypot(80, 50),
    height: 0, rotation: -135 };
  const id = send(view, line).created;
  const after = view.snapshot();
  const check = () => {
    const { type, x, y, width, height, rotation, fills, strokes } = graph.getNode(id);
    equal([type, x, y, width, height, rotation], ["LINE", 290, 240, line.width, 0, -135]);
    equal(fills, []);
    equal(strokes.map(({ color, weight }) => [color, weight]), [[{ r: 0, g: 0, b: 0, a: 1 }, 1]]);
  };
  check();
  equal([after.selection, after.revision, after.undo], [[id], before.revision + 1, "Create line"]);
  const journal = doc.log();
  for (const geometry of [{ width: 0 }, { height: 1 }, { rotation: undefined }, { rotation: Infinity }, { width: 4097 }]) {
    reject(view, { ...line, ...geometry }, "invalid");
    equal(view.snapshot(), after);
  }
  equal(doc.log(), journal);
  send(view, undo);
  equal(view.snapshot().rows, before.rows);
  send(view, redo);
  equal(view.snapshot().rows, after.rows);
  check();
  doc.close();
});

test("create a rectangle in a frame and replay its parent through history", () => {
  const graph = new SceneGraph(ids());
  const doc = bindDocument("nested", graph);
  const view = doc.attach("canvas");
  const leaf = send(view, create).created;
  const frame = send(view, { ...create, shape: "FRAME", x: 300, y: 120 }).created;
  const before = view.snapshot();
  const rectangle = { ...create, shape: "RECTANGLE", parentId: frame, x: -6, y: 12 };
  const result = send(view, rectangle);
  const child = result.created;
  const check = () => {
    const { parentId, x, y, width, height } = graph.getNode(child);
    equal([parentId, x, y, width, height], [frame, -6, 12, 80, 60]);
    equal(graph.getNode(frame).childIds, [child]);
    equal(view.snapshot().rows.map(row => row.id), [leaf, frame]);
  };
  check();
  equal([result.selection, result.revision, result.undo],
    [[child], before.revision + 1, "Create rectangle"]);
  send(view, undo);
  equal(graph.getNode(frame).childIds, []);
  equal(view.snapshot().rows, before.rows);
  send(view, redo);
  check();
  const played = replay("nested-copy", doc.log(), ids(6363));
  equal(played.views.get("canvas").snapshot().rows.map(row => row.emptyFrame), [undefined, undefined]);
  played.session.close();

  const hidden = graph.createNode("FRAME", before.page, { visible: false });
  const locked = graph.createNode("FRAME", before.page, { locked: true });
  const hiddenChild = graph.createNode("FRAME", hidden.id, {});
  const other = graph.createNode("FRAME", graph.addPage("Other").id, {});
  const stable = view.snapshot(), journal = doc.log(), count = graph.nodes.size;
  for (const parentId of [undefined, null, "", 1, "missing", leaf, before.page,
    hidden.id, locked.id, hiddenChild.id, other.id]) {
    reject(view, { ...rectangle, parentId }, "invalid");
    equal(view.snapshot(), stable);
  }
  reject(view, { ...rectangle, shape: "ELLIPSE" }, "invalid");
  reject(view, move(child, 1, 2), "unknown-layer");
  equal(graph.nodes.size, count);
  equal(doc.log(), journal);
  doc.close();
});

test("create and move a top-level frame in separate undo steps", () => {
  const graph = new SceneGraph(ids());
  const doc = bindDocument("frame", graph);
  const view = doc.attach("canvas");
  send(view, create);
  const before = view.snapshot();
  const frame = { ...create, shape: "FRAME", name: "Frame", x: 300, y: 120, width: 56, height: 42 };
  const id = send(view, frame).created;
  const created = view.snapshot();
  const check = () => {
    const { type, parentId, clipsContent, layoutMode, fills, strokes, childIds } = graph.getNode(id);
    equal([type, parentId, clipsContent, layoutMode], ["FRAME", before.page, true, "NONE"]);
    equal([fills, strokes, childIds], [[
      { type: "SOLID", color: { r: 1, g: 1, b: 1, a: 1 }, opacity: 1, visible: true },
    ], [], []]);
  };
  check();
  const { kind, shape, ...bounds } = frame;
  equal(created.rows, [...before.rows, { id, parentId: before.page, ...bounds, opacity: 1, emptyFrame: true }]);
  equal([created.selection, created.revision, created.undo], [[id], before.revision + 1, "Create frame"]);
  const journal = doc.log();
  for (const geometry of [{ width: 0 }, { height: 0 }, { height: -1 }, { width: Infinity }, { height: 4097 }]) {
    reject(view, { ...frame, ...geometry }, "invalid");
    equal(view.snapshot(), created);
  }
  equal(doc.log(), journal);
  send(view, move(id, 324, 120));
  equal([view.snapshot().rows.at(-1).x, view.snapshot().undo], [324, "Move"]);
  send(view, undo);
  equal(view.snapshot().rows, created.rows);
  send(view, undo);
  equal(view.snapshot().rows, before.rows);
  send(view, redo);
  check();
  equal(view.snapshot().rows, created.rows);
  send(view, redo);
  equal(view.snapshot().rows.at(-1).x, 324);
  doc.close();
});

test("create and move a top-level section in separate undo steps", () => {
  const graph = new SceneGraph(ids());
  const doc = bindDocument("section", graph);
  const view = doc.attach("canvas");
  send(view, create);
  const before = view.snapshot();
  const section = { ...create, shape: "SECTION", name: "Section", x: 296, y: 276, width: 64, height: 48 };
  const id = send(view, section).created;
  const created = view.snapshot();
  const check = () => {
    const { type, parentId, clipsContent, layoutMode, cornerRadius, fills, strokes, childIds } = graph.getNode(id);
    equal([type, parentId, clipsContent, layoutMode, cornerRadius], ["SECTION", before.page, false, "NONE", 2]);
    equal([fills, strokes, childIds], [[
      { type: "SOLID", color: { r: 1, g: 1, b: 1, a: 1 }, opacity: 1, visible: true },
    ], [
      { type: "SOLID", color: { r: 1, g: 1, b: 1, a: 1 }, weight: 1, opacity: 0.1, visible: true, align: "INSIDE", cap: "NONE", join: "MITER" },
    ], []]);
  };
  check();
  const { kind, shape, ...bounds } = section;
  equal(created.rows, [...before.rows, { id, parentId: before.page, ...bounds, opacity: 1, emptyFrame: true }]);
  equal([created.selection, created.revision, created.undo], [[id], before.revision + 1, "Create section"]);
  const journal = doc.log();
  for (const geometry of [{ width: 0 }, { height: 0 }, { height: -1 }, { width: Infinity }, { height: 4097 }]) {
    reject(view, { ...section, ...geometry }, "invalid");
    equal(view.snapshot(), created);
  }
  equal(doc.log(), journal);
  send(view, move(id, 320, 276));
  equal([view.snapshot().rows.at(-1).x, view.snapshot().undo], [320, "Move"]);
  send(view, undo);
  equal(view.snapshot().rows, created.rows);
  send(view, undo);
  equal(view.snapshot().rows, before.rows);
  send(view, redo);
  check();
  equal(view.snapshot().rows, created.rows);
  send(view, redo);
  equal(view.snapshot().rows.at(-1).x, 320);
  doc.close();
});

test("create and move a top-level polygon in separate undo steps", () => {
  const graph = new SceneGraph(ids());
  const doc = bindDocument("polygon", graph);
  const view = doc.attach("canvas");
  send(view, create);
  const before = view.snapshot();
  const polygon = { ...create, shape: "POLYGON", name: "Polygon", x: 380, y: 220, width: 80, height: 60 };
  const id = send(view, polygon).created;
  const created = view.snapshot();
  const check = () => {
    const node = graph.getNode(id);
    equal([node.type, node.pointCount, node.parentId, node.name, node.strokes, node.childIds],
      ["POLYGON", 3, before.page, "Polygon", [], []]);
    equal(node.fills, [{ type: "SOLID", color: { r: 217 / 255, g: 217 / 255, b: 217 / 255, a: 1 },
      opacity: 1, visible: true }]);
  };
  check();
  const { kind, shape, ...bounds } = polygon;
  equal(created.rows, [...before.rows, { id, parentId: before.page, ...bounds, opacity: 1 }]);
  equal([created.selection, created.revision, created.undo], [[id], before.revision + 1, "Create polygon"]);
  const journal = doc.log();
  for (const geometry of [{ width: 0 }, { height: 0 }, { width: Infinity }, { height: 4097 }]) {
    reject(view, { ...polygon, ...geometry }, "invalid");
    equal(view.snapshot(), created);
  }
  equal(doc.log(), journal);
  send(view, move(id, 404, 220));
  equal([view.snapshot().rows.at(-1).x, view.snapshot().undo], [404, "Move"]);
  send(view, undo);
  equal(view.snapshot().rows, created.rows);
  send(view, undo);
  equal(view.snapshot().rows, before.rows);
  send(view, redo);
  check();
  equal(view.snapshot().rows, created.rows);
  send(view, redo);
  equal(view.snapshot().rows.at(-1).x, 404);
  doc.close();
});

test("create a top-level star with independent move and creation history", () => {
  const graph = new SceneGraph(ids());
  const doc = bindDocument("star", graph);
  const view = doc.attach("canvas");
  send(view, create);
  const before = view.snapshot();
  const star = { ...create, shape: "STAR", name: "Star", x: 380, y: 220, width: 80, height: 60 };
  const id = send(view, star).created;
  const created = view.snapshot();
  const check = () => {
    const node = graph.getNode(id);
    equal([node.type, node.pointCount, node.starInnerRadius, node.parentId, node.name, node.strokes, node.childIds],
      ["STAR", 5, (3 - Math.sqrt(5)) / 2, before.page, "Star", [], []]);
    equal(node.fills, [{ type: "SOLID", color: { r: 217 / 255, g: 217 / 255, b: 217 / 255, a: 1 },
      opacity: 1, visible: true }]);
  };
  check();
  const { kind, shape, ...bounds } = star;
  equal(created.rows, [...before.rows, { id, parentId: before.page, ...bounds, opacity: 1 }]);
  equal([created.selection, created.revision, created.undo], [[id], before.revision + 1, "Create star"]);
  const journal = doc.log();
  for (const geometry of [{ width: 0 }, { height: 0 }, { width: Infinity }, { height: 4097 }]) {
    reject(view, { ...star, ...geometry }, "invalid");
    equal(view.snapshot(), created);
  }
  equal(doc.log(), journal);
  send(view, move(id, 404, 220));
  equal([view.snapshot().rows.at(-1).x, view.snapshot().undo], [404, "Move"]);
  send(view, undo);
  equal(view.snapshot().rows, created.rows);
  send(view, undo);
  equal(view.snapshot().rows, before.rows);
  send(view, redo);
  check();
  equal(view.snapshot().rows, created.rows);
  send(view, redo);
  equal(view.snapshot().rows.at(-1).x, 404);
  doc.close();
});

test("selection restoration, nested batches, redo branch and replay", () => {
  const doc = openDocument("A", ids());
  const a = doc.attach("a"),
    b = doc.attach("b");
  const x = send(a, create).created,
    y = send(a, create).created;
  send(b, select(y));
  send(a, select(x));
  const batch = {
    kind: "batch",
    items: [move(x, 33), { kind: "batch", items: [move(y, 50), move(x, 60)] }],
  };
  const initial = b.snapshot().rows;
  send(a, batch);
  equal(
    b.snapshot().rows.map((r) => r.x),
    [60, 50],
  );
  send(b, undo);
  equal(b.snapshot().rows, initial);
  equal(b.snapshot().selection, [y]);
  send(b, redo);
  const after = a.snapshot();
  reject(
    a,
    { kind: "batch", items: [move(x, 77), { kind: "batch", items: [move("absent", 5)] }] },
    "unknown-layer",
  );
  equal(a.snapshot(), after);
  send(a, { kind: "delete", id: x });
  equal(a.snapshot().selection, []);
  send(a, undo);
  equal(a.snapshot().selection, [x]);
  equal(b.snapshot().selection, [y]);
  equal(a.snapshot().rows, after.rows);
  send(a, move(x, 99));
  reject(a, redo, "empty-history");
  send(b, { kind: "camera", x: 8, y: 1, zoom: 3 });
  const log = JSON.parse(JSON.stringify(doc.log()));
  const copy = replay("copy", log, ids(77));
  for (const view of [a, b]) {
    const actual = copy.views.get(view.snapshot().view).snapshot();
    const expected = view.snapshot();
    for (const field of ["revision", "rows", "selection", "undo", "redo", "camera", "dirty"]) {
      equal(actual[field], JSON.parse(JSON.stringify(expected[field]).replaceAll("4242:", "77:")));
    }
  }
  copy.session.close();
  doc.close();
});

test("picker interrupted by undo, another writer and save", () => {
  const doc = openDocument("A", ids());
  const a = doc.attach("a"),
    b = doc.attach("b");
  const id = send(a, create).created;
  send(a, pick(id, 0.8));
  send(a, pick(id, 0.4));
  send(a, undo);
  equal(a.snapshot().rows[0].opacity, 1);
  send(a, redo);
  equal(a.snapshot().rows[0].opacity, 0.4);
  send(a, pick(id, 0.3));
  send(b, move(id, 75));
  send(a, pick(id, 0.1));
  send(b, undo);
  equal(b.snapshot().rows[0].opacity, 0.3);
  send(b, undo);
  equal(a.snapshot().rows[0].x, 16);
  send(a, pick(id, 0.5));
  const ticket = doc.beginSave();
  send(a, pick(id, 0.6));
  equal(ticket.complete(true), true);
  equal(ticket.complete(true), false);
  equal(a.snapshot().dirty, true);
  send(a, undo);
  equal(a.snapshot().dirty, false);
  equal(a.snapshot().rows[0].opacity, 0.5);
  send(a, move(id, 82));
  doc.beginSave().complete(false);
  equal(a.snapshot().dirty, true);
  doc.close();
});

test("capabilities, invalid coordinates and interrupted drag", () => {
  const doc = openDocument("A", ids());
  const a = doc.attach("editor"),
    b = doc.attach("mover", "move"),
    c = doc.attach("reader", "read");
  const id = send(a, create).created;
  send(c, select(id));
  const before = a.snapshot();
  for (const view of [b, c]) {
    for (const command of [create, undo, redo, { kind: "delete", id }, pick(id, 0.5)]) {
      reject(view, command, "forbidden");
    }
  }
  reject(c, move(id, 44), "forbidden");
  equal(c.beginDrag(id), null);
  reject(b, move(id, Infinity), "invalid");
  equal(a.snapshot(), before);
  const draft = a.beginDrag(id);
  draft.sample(82, 42);
  send(b, move(id, 31));
  equal(draft.sample(100, 120), false);
  equal(draft.finish().reason, "no-draft");
  equal(a.snapshot().rows[0].x, 31);
  equal(c.snapshot().undo, null);
  send(b, undo);
  equal(a.snapshot().rows[0].x, 16);
  reject(b, undo, "forbidden");
  send(b, redo);
  equal(a.snapshot().rows[0].x, 31);
  send(a, pick(id, 0.3));
  reject(b, undo, "forbidden");
  send(a, { kind: "delete", id });
  equal(c.snapshot().selection, []);
  doc.close();
});

test("gap recovery, stale edits, conflicts and old incarnations", () => {
  const doc = openDocument("A", ids());
  const a = doc.attach("a"),
    b = doc.attach("b");
  const initial = b.snapshot();
  const id = send(a, create).created;
  const first = receive(initial, b.sync(0));
  equal(first, b.snapshot());
  const stale = b.request({ kind: "delete", id });
  send(a, move(id, 23)); // Drop this delta.
  send(a, move(id, 42));
  equal(receive(first, b.sync(2)), null);
  const fresh = b.sync(first.revision);
  equal(fresh, b.snapshot());
  equal(receive(first, fresh), fresh);
  const refused = b.apply(stale);
  equal(refused.reason, "stale");
  equal(b.snapshot(), fresh);
  const request = a.request(move(id, 63));
  send(a, move(id, 44));
  equal(b.apply(stale), refused);
  equal(b.apply({ ...stale, intent: create }).reason, "request-conflict");
  equal(a.apply(request).reason, "stale");
  const old = b.snapshot();
  send(b, select(id));
  equal(receive(b.snapshot(), old), b.snapshot());
  const late = b.request({ kind: "delete", id });
  b.detach();
  const next = doc.attach("b");
  equal(next.apply(late).reason, "wrong-session");
  equal(b.apply(late).reason, "detached");
  const save = doc.beginSave();
  const pending = next.request({ kind: "delete", id });
  doc.close();
  const reopened = openDocument("A", ids());
  const replacement = reopened.attach("b");
  equal(send(replacement, create).created, id);
  const now = replacement.snapshot();
  equal(save.complete(true), false);
  equal(replacement.apply(pending).reason, "wrong-session");
  equal(receive(now, old), now);
  equal(replacement.snapshot(), now);
  reopened.close();
});

test("delta replay, detached drafts and checkpoint ordering", () => {
  const doc = openDocument("A", ids()),
    a = doc.attach("a");
  const b = doc.attach("b");
  let state = b.snapshot();
  const sync = () => {
    state = receive(state, b.sync(state.revision));
    equal(state, b.snapshot());
  };
  const x = send(a, create).created;
  sync();
  const y = send(a, create).created;
  sync();
  const draft = a.beginDrag(x);
  draft.sample(82, 10);
  a.detach();
  equal(draft.finish().reason, "no-draft");
  const next = doc.attach("a");
  const ticket = doc.beginSave();
  send(next, { kind: "delete", id: x });
  sync();
  equal(
    state.rows.map((r) => r.id),
    [y],
  );
  send(next, undo);
  sync();
  equal(
    state.rows.map((r) => r.id),
    [x, y],
  );
  const late = b.snapshot();
  ticket.complete(true);
  sync();
  equal(state.dirty, false);
  equal(receive(state, late), state);
  const duplicate = next.request(move(x, 20));
  const reply = next.apply(duplicate);
  reply.selection.push("bogus");
  equal(next.apply(duplicate).selection, [x]);
  equal(next.beginDrag(x, state.revision), null);
  const copy = replay("copy", doc.log(), ids());
  equal(copy.views.get("a").snapshot().rows, next.snapshot().rows);
  send(copy.views.get("a"), undo);
  equal(copy.views.get("a").snapshot().dirty, false);
  copy.session.close();
  doc.close();
});

test("undo beyond the retained history never reports a false clean state", () => {
  const doc = openDocument("A", ids()),
    a = doc.attach("a");
  const id = send(a, create).created;
  for (let x = 100; x < 302; x++) send(a, move(id, x));
  for (let i = 0; i < 200; i++) send(a, undo);
  reject(a, undo, "empty-history");
  equal(a.snapshot().dirty, true);
  equal(a.snapshot().rows[0].x, 101);
  doc.close();
});

test("unchanged opacity preserves redo, saved state and another view's draft", () => {
  const doc = openDocument("A", ids());
  const a = doc.attach("a"),
    b = doc.attach("b");
  const id = send(a, create).created;
  send(a, move(id, 48));
  send(a, undo);
  doc.beginSave().complete(true);
  const draft = b.beginDrag(id);
  draft.sample(25, 30);
  const before = a.snapshot();
  send(a, pick(id, 1));
  const after = a.snapshot();
  equal(
    [after.revision, after.dirty, after.undo, after.redo],
    [before.revision, false, "Create rectangle", "Move"],
  );
  equal(after.rows, before.rows);
  equal(draft.preview(), move(id, 25, 30));
  send(a, redo);
  equal(a.snapshot().rows[0].x, 48);
  doc.close();
});

test("replay abandons a pending save without losing the last checkpoint", () => {
  const doc = openDocument("A", ids()),
    a = doc.attach("a");
  const id = send(a, create).created;
  doc.beginSave().complete(true);
  send(a, move(id, 32));
  const pending = doc.beginSave();
  send(a, move(id, 48));
  const copy = replay("copy", doc.log(), ids(77));
  const b = copy.views.get("a");
  pending.complete(true);
  equal(b.snapshot().rows[0].x, 48);
  equal(b.snapshot().dirty, true);
  send(b, undo);
  equal(b.snapshot().dirty, true);
  send(b, undo);
  equal(b.snapshot().dirty, false);
  send(b, redo);
  send(b, redo);
  equal(copy.session.beginSave().complete(true), true);
  equal(b.snapshot().dirty, false);
  equal(b.snapshot().rows[0].x, 48);
  copy.session.close();
  doc.close();
});

test("in-memory replay remaps repeated move objects independently", () => {
  const doc = openDocument("A", ids()),
    a = doc.attach("a");
  const id = send(a, create).created;
  const shared = move(id, 7);
  send(a, { kind: "batch", items: [shared, { kind: "batch", items: [move(id, 12), shared] }] });
  const log = doc.log();
  for (const journal of [log, JSON.parse(JSON.stringify(log))]) {
    const copy = replay("copy", journal, ids(77));
    const b = copy.views.get("a");
    equal(b.snapshot().rows[0].x, 7);
    send(b, undo);
    equal(b.snapshot().rows[0].x, 16);
    send(b, redo);
    equal(b.snapshot().rows[0].x, 7);
    copy.session.close();
  }
  equal(log, doc.log());
  doc.close();
});

test("page guides respect history, access and pane scope", () => {
  const graph = new SceneGraph(ids());
  const first = graph.getPages()[0];
  const second = graph.addPage("Other");
  const doc = bindDocument("guides", graph);
  const writer = doc.attach("writer");
  const reader = doc.attach("reader", "read");
  const mover = doc.attach("mover", "move");
  const add = { kind: "addPageGuide", axis: "x", position: -12.75 };
  reject(reader, add, "forbidden");
  reject(mover, add, "forbidden");
  reject(writer, { ...add, axis: "z" }, "invalid");
  reject(writer, { ...add, position: Infinity }, "invalid");
  const before = reader.snapshot();
  equal(before.revision, 0);
  send(writer, add);
  const after = reader.snapshot();
  equal(after.guides.map(({ axis, position }) => [axis, position]), [["x", -12.75]]);
  equal([after.revision, after.dirty, writer.snapshot().undo], [1, true, "Add guide"]);
  equal(receive(before, reader.sync(0)), after);
  after.guides[0].position = 100;
  equal(first.guides[0].position, -12.75);
  send(writer, { kind: "page", id: second.id });
  equal(writer.snapshot().guides, []);
  send(writer, { ...add, axis: "y" });
  equal(second.guides[0].axis, "y");
  send(writer, undo);
  equal(second.guides, []);
  send(writer, undo);
  equal(reader.snapshot().guides, []);
  equal(writer.snapshot().dirty, false);
  send(writer, redo);
  equal(reader.snapshot().guides[0].axis, "x");
  equal(writer.snapshot().guides, []);
  doc.close();
});

test("frame guide deltas restore empty lists", () => {
  const graph = new SceneGraph(ids());
  const [page] = graph.getPages();
  const frame = graph.createNode("FRAME", page.id, {});
  const child = graph.createNode("RECTANGLE", frame.id, {});
  const other = graph.addPage("Other");
  const foreign = graph.createNode("FRAME", other.id, {});
  const doc = bindDocument("frame-guides", graph);
  const writer = doc.attach("writer"), reader = doc.attach("reader", "read");
  const add = { kind: "addFrameGuide", id: frame.id, axis: "y", position: 37 };
  reject(reader, add, "forbidden");
  reject(writer, { ...add, id: foreign.id }, "unknown-layer");
  reject(writer, { ...add, id: child.id }, "unknown-layer");
  const initial = reader.snapshot();
  send(writer, add);
  const changed = receive(initial, reader.sync(0));
  equal(changed, reader.snapshot());
  equal(changed.rows[0].guides[0].position, 37);
  changed.rows[0].guides[0].position = 5;
  equal(frame.guides[0].position, 37);
  send(writer, undo);
  equal(receive(changed, reader.sync(1)), reader.snapshot());
  equal(reader.snapshot().rows[0].guides, undefined);
  doc.close();
});

test("guide edits are scoped to an owner, page and revision", () => {
  const graph = new SceneGraph(ids());
  const [page] = graph.getPages();
  const frame = graph.createNode("FRAME", page.id, {});
  const foreign = graph.createNode("FRAME", graph.addPage("Other").id, {});
  const doc = bindDocument("transfers", graph);
  const a = doc.attach("a"), b = doc.attach("b", "move");
  send(a, { kind: "addPageGuide", axis: "x", position: 10 });
  const transfer = { kind: "moveGuide", index: 0, to: frame.id, position: 25 };
  reject(b, transfer, "forbidden");
  reject(a, { ...transfer, to: foreign.id }, "unknown-layer");
  reject(a, { ...transfer, from: foreign.id }, "unknown-layer");
  reject(a, { ...transfer, index: -1 }, "invalid");
  reject(a, { ...transfer, position: NaN }, "invalid");
  const stale = a.request(transfer);
  const id = page.guides[0].id;
  send(a, transfer);
  equal([page.guides.length, frame.guides[0].id, frame.guides[0].position], [0, id, 25]);
  equal(a.apply(stale).reason, "stale");
  send(a, { ...transfer, from: frame.id, position: 30 });
  equal(frame.guides[0].position, 30);
  send(a, { kind: "removeGuide", from: frame.id, index: 0 });
  equal(frame.guides, []);
  send(a, undo);
  equal(frame.guides[0].position, 30);
  send(a, undo);
  send(a, undo);
  equal([page.guides[0].id, page.guides[0].position, frame.guides.length], [id, 10, 0]);
  doc.close();
});

test("replay resolves guides from their creation order", () => {
  const doc = openDocument("replay-guides", ids());
  const a = doc.attach("canvas");
  send(a, { kind: "addPageGuide", axis: "x", position: 10 });
  send(a, { kind: "addPageGuide", axis: "y", position: 20 });
  send(a, { kind: "removeGuide", index: 0 });
  send(a, { kind: "moveGuide", index: 0, position: -5 });
  const copy = replay("replay-guides", doc.log(), ids(555));
  equal(copy.views.get("canvas").snapshot().guides.map(g => [g.axis, g.position]), [["y", -5]]);
  copy.session.close();
  doc.close();
});

// Two collections: a theme with two modes aliasing single-mode primitives.
function variables() {
  const graph = new SceneGraph(ids());
  const [page] = graph.getPages();
  const collection = (id, ...modes) => graph.addCollection({
    id, name: id, variableIds: [], defaultModeId: modes[0],
    modes: modes.map((modeId) => ({ modeId, name: modeId })),
  });
  const variable = (id, type, collectionId, valuesByMode, more) => graph.addVariable({
    id, name: id, type, collectionId, valuesByMode, description: "", hiddenFromPublishing: false, ...more,
  });
  const red = { r: 1, g: 0, b: 0, a: 1 }, blue = { r: 0, g: 0, b: 1, a: 1 };
  collection("primitives", "base");
  collection("theme", "light", "dark");
  variable("red", "COLOR", "primitives", { base: red });
  variable("blue", "COLOR", "primitives", { base: blue });
  variable("space", "FLOAT", "primitives", { base: 8 });
  variable("label", "STRING", "primitives", { base: "Go" });
  variable("flag", "BOOLEAN", "primitives", { base: true });
  variable("curve", "EASING", "primitives", { base: { easing: "LINEAR" } });
  variable("accent", "COLOR", "theme", { light: { aliasId: "red" }, dark: { aliasId: "blue" } });
  variable("size", "FLOAT", "theme", { light: 40, dark: 60 });
  const outer = graph.createNode("FRAME", page.id, { name: "outer", width: 200, height: 200 });
  const inner = graph.createNode("FRAME", outer.id, { name: "inner", width: 100, height: 100 });
  const leaf = graph.createNode("RECTANGLE", inner.id, { name: "leaf" });
  return { graph, page: page.id, outer: outer.id, inner: inner.id, leaf: leaf.id, red, blue, variable };
}
const setMode = (id, modeId, collectionId = "theme") => ({ kind: "variableMode", id, collectionId, modeId });
const setValue = (id, modeId, value) => ({ kind: "variableValue", id, modeId, value });

test("nested modes and aliases resolve as pinned Core does through undo and redo", () => {
  const port = variables(), reference = variables();
  const source = createEditor({ graph: reference.graph });
  const doc = bindDocument("variables", port.graph);
  const view = doc.attach("writer");
  const nodes = ["page", "outer", "inner", "leaf"];
  const shown = () => nodes.map((n) => [view.resolveVariable(port[n], "accent").value, view.resolveVariable(port[n], "size").value]);
  const expected = () => nodes.map((n) => ["accent", "size"].map((id) =>
    reference.graph.resolveVariableForNode(reference[n], id)));
  const check = () => {
    equal(shown(), expected());
    equal([view.snapshot().undo, view.snapshot().redo], [source.undo.undoLabel, source.undo.redoLabel]);
  };
  const mode = (n, modeId) => {
    send(view, setMode(port[n], modeId));
    const node = reference.graph.getNode(reference[n]);
    const { theme, ...others } = node.variableModes;
    const label = modeId ? "Apply variable mode" : "Remove variable mode";
    source.updateNodeWithUndo(node.id, { variableModes: modeId ? { ...others, theme: modeId } : others }, label);
    check();
  };
  const value = (id, modeId, next) => {
    send(view, setValue(id, modeId, next));
    source.updateVariableValue(id, modeId, next);
    check();
  };
  const { red, blue } = port;
  check();
  mode("page", "dark");
  equal(shown()[3], [blue, 60]);
  mode("inner", "light");
  equal(shown(), [[blue, 60], [blue, 60], [red, 40], [red, 40]]);
  value("accent", "light", { aliasId: "blue" });
  value("accent", "light", { expression: "COMPOSE_COLOR", color: { aliasId: "red" }, opacity: 50 });
  equal(shown()[3], [{ ...red, a: 0.5 }, 40]);
  value("size", "light", { expression: "FORMULA", type: "FLOAT",
    value: { operator: "multiply", operands: [{ aliasId: "space" }, 3] } });
  equal(shown()[3], [{ ...red, a: 0.5 }, 24]);
  value("space", "base", 10);
  equal(shown()[3], [{ ...red, a: 0.5 }, 30]);
  mode("inner", null);
  const edited = shown();
  for (let i = 0; i < 7; i++) {
    send(view, undo);
    source.undo.undo();
    check();
  }
  equal(shown(), nodes.map(() => [red, 40]));
  const accent = port.graph.variables.get("accent").valuesByMode;
  equal([accent.light, accent.dark], [{ aliasId: "red" }, { aliasId: "blue" }]);
  equal(view.snapshot().dirty, false);
  for (let i = 0; i < 7; i++) {
    send(view, redo);
    source.undo.redo();
    check();
  }
  equal(shown(), edited);
  doc.close();
});

test("typed variable values are stored and malformed ones refused", () => {
  const { graph, variable } = variables();
  const doc = bindDocument("typed", graph);
  const view = doc.attach("writer");
  const stored = (id, value) => {
    send(view, setValue(id, "base", value));
    equal(graph.variables.get(id).valuesByMode.base, value);
  };
  stored("flag", false);
  stored("label", "Stop");
  stored("space", -2.5);
  stored("curve", { easing: "CUSTOM_CUBIC", bezier: { x1: 0, y1: 0, x2: 1, y2: 1 } });
  stored("label", { expression: "FORMULA", type: "STRING", value: { operator: "text", operands: [{ aliasId: "space" }] } });
  variable("delay", "TIMING", "primitives", { base: 0 });
  stored("delay", 0.25);
  const before = view.snapshot();
  for (const [id, value] of [
    ["delay", "250ms"], ["delay", NaN],
    ["delay", { expression: "FORMULA", type: "FLOAT", value: { operator: "add", operands: [1, 2] } }],
    ["flag", "yes"], ["label", 1], ["label", "a\0b"], ["label", "\ud800"], ["space", NaN], ["space", 1e39],
    ["red", { r: 1, g: 0, b: 0 }], ["curve", { easing: "BOUNCY" }],
    ["space", { expression: "FORMULA", type: "FLOAT", value: { operator: "add", operands: [1] } }],
    ["space", { expression: "COMPOSE_COLOR", color: { aliasId: "red" }, opacity: 1 }],
    ["space", undefined],
    ...["a\0b", "\ud800"].map((text) => ["label", { expression: "FORMULA", type: "STRING",
      value: { operator: "add", operands: ["x", { operator: "text", operands: [text] }] } }]),
  ]) reject(view, setValue(id, "base", value),
    id === "delay" && value?.expression ? "type" : "invalid");
  variable("locked", "FLOAT", "primitives", { base: 1 }, { key: "library-variable" });
  graph.variableCollections.get("primitives").key = "library";
  reject(view, setValue("locked", "base", 2), "read-only");
  delete graph.variableCollections.get("primitives").key;
  variable("gone", "FLOAT", "primitives", { base: 1 }, { deleted: true });
  reject(view, setValue("gone", "base", 2), "unknown-variable");
  reject(view, setValue("nothing", "base", 2), "unknown-variable");
  reject(view, setValue("space", "light", 2), "unknown-mode");
  equal(view.snapshot(), before);
  doc.close();
});

test("cycles and missing targets are refused and imported ones diagnosed", () => {
  const { graph, outer, variable, red } = variables();
  const doc = bindDocument("diagnostics", graph);
  const view = doc.attach("writer");
  const add = (operands) => ({ expression: "FORMULA", type: "FLOAT", value: { operator: "add", operands } });
  send(view, setValue("size", "light", { aliasId: "space" }));
  const before = view.snapshot();
  reject(view, setValue("space", "base", { aliasId: "space" }), "cycle");
  // Only the light mode points back, and it still refuses the edit.
  reject(view, setValue("space", "base", { aliasId: "size" }), "cycle");
  reject(view, setValue("space", "base", add([{ aliasId: "size" }, 1])), "cycle");
  reject(view, setValue("accent", "dark", { aliasId: "gone" }), "missing-variable");
  reject(view, setValue("accent", "dark", { aliasId: "space" }), "type");
  reject(view, setValue("accent", "dark", { expression: "COMPOSE_COLOR", color: { aliasId: "red" }, opacity: { aliasId: "label" } }), "type");
  reject(view, setValue("space", "base", add([{ aliasId: "label" }, 1])), "formula");
  reject(view, setValue("space", "base",
    { expression: "FORMULA", type: "FLOAT", value: { operator: "divide", operands: [1, 0] } }), "formula");
  equal(view.snapshot(), before);
  const unresolved = (id) => view.resolveVariable(outer, id).unresolved;
  variable("a", "FLOAT", "primitives", { base: { aliasId: "b" } });
  variable("b", "FLOAT", "primitives", { base: { aliasId: "a" } });
  variable("dangling", "COLOR", "primitives", { base: { aliasId: "gone" } });
  variable("empty", "FLOAT", "primitives", {});
  equal(unresolved("a"), { code: "cycle", variableId: "a" });
  equal(unresolved("dangling"), { code: "missing-variable", variableId: "gone" });
  equal(unresolved("empty"), { code: "missing-value", variableId: "empty" });
  equal(view.resolveVariable(outer, "accent").value, red);
  // A diagnosed definition keeps its reference until someone replaces it.
  equal(graph.variables.get("dangling").valuesByMode.base, { aliasId: "gone" });
  send(view, setValue("dangling", "base", red));
  equal(view.resolveVariable(outer, "dangling").value, red);
  doc.close();
});

test("mode edits are scoped to the page, access and attachment", () => {
  const { graph, page, leaf } = variables();
  const other = graph.addPage("Other").id;
  const foreign = graph.createNode("FRAME", other, {}).id;
  const doc = bindDocument("scope", graph);
  const view = doc.attach("writer"), mover = doc.attach("mover", "move"), reader = doc.attach("reader", "read");
  reject(mover, setMode(leaf, "dark"), "forbidden");
  reject(reader, setValue("space", "base", 1), "forbidden");
  reject(view, setMode(foreign, "dark"), "unknown-layer");
  reject(view, setMode("nothing", "dark"), "unknown-layer");
  reject(view, setMode(leaf, "dim"), "unknown-mode");
  reject(view, setMode(leaf, "dark", "nothing"), "unknown-collection");
  reject(view, setMode(leaf, undefined), "unknown-mode");
  equal(view.resolveVariable(foreign, "size").reason, "unknown-layer");
  const before = view.snapshot();
  send(view, setMode(leaf, null));
  send(view, setValue("size", "dark", 60));
  equal(view.snapshot(), before);
  const stale = view.request(setMode(page, "dark"));
  send(view, setMode(leaf, "dark"));
  equal(view.apply(stale).reason, "stale");
  equal(view.snapshot().dirty, true);
  // A removed mode stays on the layer, resolves as unset, and can still be cleared.
  graph.getNode(leaf).variableModes = { theme: "removed" };
  equal(view.resolveVariable(leaf, "size").value, 40);
  send(view, setMode(leaf, null));
  equal(graph.getNode(leaf).variableModes, {});
  doc.close();
  equal(view.resolveVariable(leaf, "size").reason, "detached");
});

test("FIG guide identities stay distinct after transfer", () => {
  const graph = new SceneGraph(ids());
  const [page] = graph.getPages();
  const frame = graph.createNode("FRAME", page.id, {});
  const roundTrip = (axis, position) => importCanvasGuides(exportCanvasGuides([{ id: "new", axis, position }]));
  graph.updateNode(page.id, { guides: roundTrip("y", 160) });
  graph.updateNode(frame.id, { guides: roundTrip("x", 55) });
  equal(page.guides[0].id, frame.guides[0].id);
  const doc = bindDocument("collision", graph);
  const a = doc.attach("writer");
  const values = () => page.guides.map(g => [g.axis, g.position]);
  send(a, { kind: "moveGuide", index: 0, from: frame.id, position: 70 });
  equal(values(), [["y", 160], ["x", 70]]);
  send(a, { kind: "moveGuide", index: 1, position: 99 });
  equal(values(), [["y", 160], ["x", 99]]);
  send(a, { kind: "removeGuide", index: 1 });
  equal(values(), [["y", 160]]);
  send(a, undo);
  send(a, undo);
  send(a, undo);
  equal(values(), [["y", 160]]);
  equal(frame.guides[0].position, 55);
  equal(a.snapshot().dirty, false);
  send(a, redo);
  equal(values(), [["y", 160], ["x", 70]]);
  doc.close();
});

{
  const graph = new SceneGraph(ids());
  const label = graph.createNode("TEXT", graph.getPages()[0].id, { text: "A", textAutoResize: "NONE" });
  const doc = bindDocument("measure", graph);
  const a = doc.attach("first"), b = doc.attach("second");
  const edit = { kind: "replaceText", id: label.id, start: 0, end: 1, text: "B" };
  const pending = a.applyText(a.request(edit), async () => true);
  send(b, { ...edit, text: "C" });
  equal((await pending).reason, "stale");
  equal(label.text, "C");
  const request = a.request(edit);
  const refusal = await a.applyText(request, async () => false);
  equal(refusal.reason, "text-too-large");
  const unexpected = () => { throw Error("Unexpected text measurement"); };
  equal(await a.applyText(request, unexpected), refusal);
  equal((await a.applyText(a.request({ ...edit, start: -1 }), unexpected)).reason, "invalid");
  equal((await a.applyText(a.request({ ...edit, text: "C" }), unexpected)).revision, 1);
  equal(label.text, "C");
  const multi = { kind: "editText", id: label.id, text: "BC", changes: [
    { start: 0, end: 1, text: "B" }, { start: 1, end: 1, text: "C" },
  ] };
  const budget = a.request(multi);
  equal((await a.applyText(budget, async () => false)).reason, "text-too-large");
  equal((await a.applyText(budget, unexpected)).reason, "text-too-large");
  equal(label.text, "C");
  const later = a.applyText(a.request(multi), async () => true);
  send(b, { ...edit, text: "D" });
  equal((await later).reason, "stale");
  equal(label.text, "D");
  doc.close();
  passed.push("text measurement cannot overwrite a concurrent edit or repeat on retry");
}

{
  const graph = new SceneGraph(ids());
  const label = graph.createNode("TEXT", graph.getPages()[0].id, { text: "A", width: 84, height: 30, textAutoResize: "HEIGHT" });
  const doc = bindDocument("auto-height", graph), writer = doc.attach("writer");
  const edit = { kind: "replaceText", id: label.id, start: 0, end: 1, text: "A\nB" };
  reject(writer, edit, "unmeasured-text");
  const measure = (node, width) => ({ width, height: node.text === "A" ? 30 : 61 });
  equal((await writer.applyText(writer.request(edit), async () => true, measure)).revision, 1);
  equal([label.width, label.height], [84, 61]);
  send(writer, undo);
  equal([label.text, label.height], ["A", 30]);
  send(writer, redo);
  equal([label.text, label.height], [edit.text, 61]);
  doc.close();
  passed.push("auto height requires a scoped measurer and preserves box history");
}

{
  const graph = new SceneGraph(ids());
  const label = graph.createNode("TEXT", graph.getPages()[0].id, {
    text: "A", width: 30, height: 30, textAutoResize: "WIDTH_AND_HEIGHT",
  });
  const doc = bindDocument("auto-width", graph), writer = doc.attach("writer");
  const edit = { kind: "replaceText", id: label.id, start: 0, end: 1, text: "ABC" };
  reject(writer, edit, "unmeasured-text");
  const measure = node => ({ width: node.text.length * 30, height: 30 });
  equal((await writer.applyText(writer.request(edit), async () => true, measure)).revision, 1);
  equal([label.width, label.height], [90, 30]);
  send(writer, undo);
  equal([label.text, label.width], ["A", 30]);
  send(writer, redo);
  equal([label.text, label.width], ["ABC", 90]);
  doc.close();
  passed.push("auto width requires a scoped measurer and preserves box history");
}

{
  const graph = new SceneGraph(ids());
  const label = graph.createNode("TEXT", graph.getPages()[0].id, {
    text: "ABC", width: 100, height: 80, textAutoResize: "NONE",
  });
  const doc = bindDocument("resize-modes", graph), writer = doc.attach("writer");
  const mode = input => ({ kind: "formatText", id: label.id, start: 1, end: 2, toggle: "textAutoResize", input });
  reject(writer, mode("AUTO_WIDTH"), "invalid");
  reject(writer, mode("HEIGHT"), "unmeasured-text");
  const resize = input => writer.applyText(writer.request(mode(input)), async () => true,
    () => ({ width: 60, height: 36 }));
  const box = () => [label.textAutoResize, label.width, label.height];
  await resize("HEIGHT");
  equal(box(), ["HEIGHT", 100, 36]);
  await resize("WIDTH_AND_HEIGHT");
  equal(box(), ["WIDTH_AND_HEIGHT", 60, 36]);
  await resize("NONE");
  equal(box(), ["NONE", 60, 36]);
  send(writer, undo);
  equal(box(), ["WIDTH_AND_HEIGHT", 60, 36]);
  send(writer, undo);
  equal(box(), ["HEIGHT", 100, 36]);
  send(writer, undo);
  equal(box(), ["NONE", 100, 80]);
  graph.updateNode(label.id, { rotation: 30 });
  await resize("HEIGHT");
  equal(box(), ["HEIGHT", 100, 36]);
  send(writer, undo);
  graph.updateNode(label.id, { flipY: true });
  await resize("WIDTH_AND_HEIGHT");
  equal(box(), ["WIDTH_AND_HEIGHT", 60, 36]);
  send(writer, undo);
  graph.updateNode(label.id, { skew: 15 });
  await resize("HEIGHT");
  equal(box(), ["HEIGHT", 100, 36]);
  send(writer, undo);
  graph.updateNode(label.id, { skew: -90 });
  reject(writer, mode("HEIGHT"), "invalid");
  doc.close();
  passed.push("resizing modes measure the whole layer and undo dimensions");
}

{
  const graph = new SceneGraph(ids());
  const [page] = graph.getPages();
  const frame = graph.createNode("FRAME", page.id, { name: "Frame", x: 12, y: 30 });
  const child = graph.createNode("RECTANGLE", frame.id, { x: 5, y: 8 });
  const session = bindDocument("transfer", graph), canvas = session.attach("canvas");
  const peer = session.attach("peer");
  let clipboard, refuseWrite = false;
  const provider = new BrowserTransferProvider();
  provider.writeTransfer = async data => {
    if (refuseWrite) throw Error("denied");
    clipboard = data;
  };
  const controller = new WorkspaceTransferController({ provider });
  const signal = new AbortController();
  const doc = (decodeImage) => figTransferDocument({ graph, view: canvas, state: canvas.snapshot(),
    handleStore: controller.getHandleStore("transfer"), signal: signal.signal, decodeImage });
  const options = () => ({ doc: doc(), pageId: page.id, selectionIds: canvas.snapshot().selection });
  const data = () => ({ types: ["text/html"], files: [], getData: () => clipboard.figmaHtml });
  const png = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a9xkAAAAASUVORK5CYII="), c => c.charCodeAt(0));
  async function refused(action, expected) {
    const before = canvas.snapshot();
    try {
      await action();
    } catch (error) {
      equal(error.message, expected);
      equal(canvas.snapshot(), before);
      return;
    }
    throw Error("transfer should have failed");
  }
  send(canvas, select(frame.id));
  equal((await controller.copy(options())).copied, [frame.id, child.id]);
  equal(canvas.snapshot().revision, 0);
  const paste = await controller.paste({ ...options(), clipboardData: data() });
  const [copiedFrame, copiedChild] = paste.inserted.map(node => graph.getNode(node.id));
  equal([copiedFrame.x, copiedFrame.y, copiedChild.parentId, copiedChild.x, copiedChild.y],
    [28, 46, copiedFrame.id, 5, 8]);
  equal(receive(peer.snapshot(), peer.sync(0)).rows, canvas.snapshot().rows);
  equal(canvas.snapshot().undo, "Paste");
  send(canvas, undo);
  equal(graph.getChildren(page.id).map(node => node.id), [frame.id]);
  equal(await controller.copy({ ...options(), selectionIds: [] }), { bypassed: false, copied: [], undoGroupId: null });
  refuseWrite = true;
  await refused(() => controller.cut(options()), "denied");
  refuseWrite = false;
  await controller.cut(options());
  equal(graph.getChildren(page.id), []);
  equal(canvas.snapshot().undo, "Cut");
  send(canvas, undo);
  equal(graph.getChildren(frame.id).map(node => node.id), [child.id]);

  const media = { name: "pixel.png", bytes: png, mimeType: "image/png" };
  const designs = [{ name: "copy.fig" }, { name: "sketch.pen" }];
  const dropped = await controller.drop({ ...options(), files: [media, media, ...designs] });
  equal(dropped.deferredDocuments, designs);
  equal(dropped.inserted.length, 1);
  const photo = graph.getNode(dropped.inserted[0].id);
  equal([...graph.images.get(photo.fills[0].imageHash)], [...png]);
  send(canvas, undo);
  equal(graph.getNode(photo.id), undefined);
  send(canvas, redo);
  equal([...graph.images.get(graph.getNode(photo.id).fills[0].imageHash)], [...png]);
  send(canvas, undo);
  await refused(() => controller.drop({ ...options(), files: [media, { ...media, bytes: new Uint8Array(1) }] }),
    "UNSUPPORTED_FLAVOR");
  let start, resume;
  const started = new Promise(resolve => { start = resolve; });
  const decoding = new Promise(resolve => { resume = resolve; });
  const dropping = controller.drop({ ...options(), doc: doc(() => { start(); return decoding; }), files: [media],
    signal: signal.signal });
  const cancelled = dropping.then(() => { throw Error("late insert"); }, error => error.code);
  await started;
  controller.closeTab("transfer");
  resume();
  equal(await cancelled, "CANCELLED");
  equal(graph.getChildren(page.id).map(node => node.id), [frame.id]);
  const leaf = graph.createNode("RECTANGLE", page.id, { name: "Page leaf" });
  const second = graph.createNode("SECTION", page.id, { name: "Section" });
  const order = () => graph.getChildren(page.id).map(node => node.id);
  await controller.copy({ ...options(), selectionIds: [leaf.id] });
  const clipboardBeforeRejectedCut = clipboard;
  send(canvas, select(frame.id));
  await refused(() => controller.cut(options()), "UNSUPPORTED_FLAVOR");
  equal(clipboard.plainText, clipboardBeforeRejectedCut.plainText);
  equal(clipboard.figmaHtml === clipboardBeforeRejectedCut.figmaHtml, true);
  equal(order(), [frame.id, leaf.id, second.id]);
  send(canvas, select(frame.id, second.id));
  await controller.cut(options());
  equal(order(), [leaf.id]);
  const restored = await controller.paste({ ...options(), clipboardData: data() });
  const restoredRoots = restored.inserted.filter(node => node.parentId === page.id).map(node => node.id);
  equal(order(), [restoredRoots[0], leaf.id, restoredRoots[1]]);
  send(canvas, undo);
  equal(order(), [leaf.id]);
  const oversized = png.slice();
  new DataView(oversized.buffer).setUint32(16, 4097);
  graph.images.set("oversized", oversized);
  graph.updateNode(leaf.id, { fills: [{ type: "IMAGE", imageHash: "oversized", imageScaleMode: "FILL",
    color: { r: 0, g: 0, b: 0, a: 0 }, visible: true, opacity: 1 }] });
  send(canvas, select(leaf.id));
  const previousClipboard = clipboard;
  await refused(() => controller.cut(options()), "UNSUPPORTED_FLAVOR");
  equal(clipboard, previousClipboard);
  equal(order(), [leaf.id]);
  session.close();
  passed.push("FIG workspace clipboard graph, guarded writes and one-step history");
}

if (passed.length !== 82) throw Error(`incomplete session suite: ${passed.length} of 82`);
if (typeof WorkerGlobalScope !== "undefined") postMessage({ passed: passed.length });
else console.log("Bun", passed);
