import assert from "node:assert/strict";
import { createEditor } from "@open-pencil/core";
import { computeAllLayouts, computeLayout } from "@open-pencil/core/layout";
import { SceneGraph } from "@open-pencil/scene-graph";
import { fitEnclosingGroups } from "@open-pencil/scene-graph/group-bounds";
import { axisSizing, axisSizingUpdates, MAX_GRID_TRACKS, MAX_LAYOUT_LENGTH } from "@open-pencil/scene-graph/layout";
import { constrainedChildRect, collectResizeDescendants, computeConstrainedResizeChanges } from "@open-pencil/scene-graph/resize";

function fixture(build, graph = new SceneGraph(), page = graph.getPages()[0]) {
  const nodes = {};
  function add(label, parent, properties, type = "RECTANGLE") {
    return nodes[label] = graph.createNode(type, parent.id, { name: label, ...properties });
  }
  const frame = (label, parent, properties) => add(label, parent, {
    width: 180, height: 110, primaryAxisSizing: "FIXED", counterAxisSizing: "FIXED", ...properties,
  }, "FRAME");
  const root = build(frame, add, page);
  return { graph, page, root, nodes };
}

function nested(frame, add, page) {
  const column = frame("Column", page, {
    layoutMode: "VERTICAL", counterAxisSizing: "HUG", primaryAxisSizing: "HUG",
    paddingLeft: 12, paddingRight: 12, paddingTop: 10, paddingBottom: 10,
    counterAxisAlign: "CENTER", itemSpacing: 8,
  });
  const row = frame("Row", column, {
    layoutMode: "HORIZONTAL", primaryAxisSizing: "HUG", height: 32,
    itemSpacing: 6, counterAxisAlign: "CENTER", paddingLeft: 8, paddingRight: 8,
  });
  add("Icon", row, { width: 16, height: 16 });
  add("Title", row, { width: 70, height: 12 });
  add("Footer", column, { width: 68, height: 14 });
  return column;
}

function wrapped(frame, add, page) {
  const card = frame("Card", page, {
    layoutMode: "HORIZONTAL", layoutWrap: "WRAP", width: 140, counterAxisSizing: "HUG",
    paddingLeft: 10, paddingRight: 10, paddingTop: 8, paddingBottom: 8,
    itemSpacing: 8, counterAxisSpacing: 10,
  });
  for (const name of ["A", "B", "C", "D"]) add(name, card, { width: 52, height: 22 });
  add("Absolute", card, { layoutPositioning: "ABSOLUTE", x: 124, y: 4, width: 12, height: 8 });
  return card;
}

function grid(frame, add, page) {
  const board = frame("Grid", page, {
    layoutMode: "GRID", width: 184, height: 92,
    gridTemplateColumns: [{ sizing: "FIXED", value: 68 }, { sizing: "FR", value: 1 }],
    gridTemplateRows: [{ sizing: "FIXED", value: 34 }, { sizing: "FR", value: 1 }],
    gridColumnGap: 12, gridRowGap: 8, paddingLeft: 8, paddingRight: 8, paddingTop: 8, paddingBottom: 8,
  });
  for (const name of ["Cell 1", "Cell 2", "Cell 3", "Cell 4"])
    add(name, board, { width: 50, height: 22 });
  add("Absolute", board, {
    layoutPositioning: "ABSOLUTE", x: 160, y: 3, width: 12, height: 8,
    horizontalConstraint: "MAX", verticalConstraint: "CENTER",
  });
  return board;
}

function sizing(frame, add, page) {
  const root = frame("Sizing", page, { layoutMode: "HORIZONTAL", width: 200, height: 70 });
  add("Fixed", root, { width: 28, height: 20 });
  add("Bounded fill", root, {
    width: 20, height: 20, layoutGrow: 1, layoutAlignSelf: "STRETCH", maxWidth: 80, maxHeight: 46,
  });
  add("Minimum", root, { width: 12, height: 12, minWidth: 36, minHeight: 30 });
  const hug = frame("Hug", root, {
    layoutMode: "VERTICAL", width: 100, height: 100, primaryAxisSizing: "HUG", counterAxisSizing: "HUG",
  });
  add("Content", hug, { width: 21, height: 19 });
  return root;
}

const axes = ["MIN", "MAX", "CENTER", "STRETCH", "SCALE"];
function constraints(frame, add, page) {
  const root = frame("Frame", page, { width: 146, height: 92 });
  axes.forEach((kind, index) => {
    add(kind, root, {
      x: 8 + index * 24, y: 8 + index * 12, width: 16, height: 12,
      horizontalConstraint: kind, verticalConstraint: kind,
    });
  });
  const group = add("Group", root, { x: 92, y: 12, width: 30, height: 22 }, "GROUP");
  const nested = add("Boolean", group, { x: 2, y: 2, width: 28, height: 20 }, "BOOLEAN_OPERATION");
  add("Grouped max", nested, { x: 0, y: 0, width: 14, height: 12,
    horizontalConstraint: "MAX", verticalConstraint: "MAX" });
  add("Grouped min", nested, { x: 14, y: 7, width: 14, height: 13 });
  return root;
}

function box({ x, y, width, height }) {
  return { x, y, width, height };
}

const initial = fixture(nested);
computeLayout(initial.graph, initial.root.id);
const uncomputed = fixture(nested);
assert.notDeepEqual(box(uncomputed.nodes.Footer), box(initial.nodes.Footer));
console.log("Before layout: uncomputed nested flex diverges from direct OpenPencil");

const { createLayoutEngine, PINNED_TAFFY_TAG } = await import("../../engine/layout.mjs");
assert.equal(PINNED_TAFFY_TAG, "taffy-15f262bc037c8d91ec6b6cebdb1a736e65d68389");
const engine = createLayoutEngine();
const { compareBounds, snapshotBounds } = engine;

function bounds({ graph, nodes }) {
  const actual = snapshotBounds(graph, Object.values(nodes).map(({ id }) => id));
  return Object.fromEntries(Object.entries(nodes).map(([name, { id }]) => [name, actual[id]]));
}

const expected = bounds(initial);
assert.ok(compareBounds(expected, bounds(uncomputed)).length);
const perturb = structuredClone(expected);
perturb.Footer.x += 0.02;
assert.deepEqual(compareBounds(expected, perturb), [{
  id: "Footer", field: "x", expected: expected.Footer.x, actual: perturb.Footer.x,
}]);
perturb.Footer.x = expected.Footer.x + 0.005;
assert.deepEqual(compareBounds(expected, perturb), []);
assert.equal(compareBounds(expected, {}).length, Object.keys(expected).length);
assert.throws(() => compareBounds(expected, expected, -0.01), RangeError);
console.log("Negative controls: missing layout and +0.02 rejected; +0.005 accepted");

const verified = [];
for (const [label, build] of [
  ["Nested flex", nested], ["Wrapped card", wrapped], ["Grid tracks", grid], ["Min/max and sizing", sizing],
]) {
  const reference = fixture(build);
  const target = fixture(build);
  computeLayout(reference.graph, reference.root.id);
  engine.computeFrame(target.graph, target.root.id);
  assert.deepEqual(compareBounds(bounds(reference), bounds(target)), [], label);
  const measured = bounds(target);
  if (build === wrapped) {
    assert.equal(measured.C.y - measured.A.y, 32);
    assert.deepEqual(measured.Absolute, { x: 124, y: 4, width: 12, height: 8 });
  }
  if (build === grid) {
    assert.equal(measured["Cell 2"].x - measured["Cell 1"].x, 80);
    assert.equal(measured["Cell 3"].y - measured["Cell 1"].y, 42);
    assert.deepEqual(measured.Absolute, { x: 160, y: 3, width: 12, height: 8 });
  }
  if (build === sizing) {
    assert.deepEqual(
      Object.values(measured).map(({ width, height }) => [width, height]),
      [[200, 70], [28, 20], [80, 46], [36, 30], [21, 19], [21, 19]],
    );
  } else {
    verified.push([label, target, measured]);
  }
  console.log(`${label}: ${Object.keys(measured).length} boxes matched direct computeLayout`);
}

{
  const makeLabel = (frame, add, page) => {
    const root = frame("Label container", page, { layoutMode: "HORIZONTAL", primaryAxisSizing: "HUG" });
    add("Label", root, { text: "Measured", textAutoResize: "WIDTH_AND_HEIGHT" }, "TEXT");
    return root;
  };
  const target = fixture(makeLabel);
  const reference = fixture(makeLabel);
  const measured = createLayoutEngine({ textMeasurer: () => ({ width: 81, height: 21 }) });
  measured.computeFrame(target.graph, target.root.id);
  assert.equal(bounds(target).Label.width, 81);
  assert.deepEqual(measured.computeDirty(target.graph, [target.nodes.Label.id]).changedIds, []);
  const next = fixture(makeLabel);
  engine.computeFrame(next.graph, next.root.id);
  computeLayout(reference.graph, reference.root.id);
  assert.deepEqual(compareBounds(bounds(reference), bounds(next)), []);
  assert.notEqual(bounds(next).Label.width, 81);
  console.log("Text measurement: scoped override settled and did not leak into the next layout");
}

function document() {
  const graph = new SceneGraph();
  const [page] = graph.getPages();
  return {
    graph, page, affected: fixture(nested, graph, page), sibling: fixture(wrapped, graph, page),
    other: fixture(grid, graph, graph.addPage("Other")),
  };
}

{
  const target = document();
  const reference = document();
  const otherBefore = bounds(target.other);
  computeAllLayouts(reference.graph, reference.page.id);
  engine.computePage(target.graph, target.page.id);
  assert.deepEqual(bounds(target.other), otherBefore);
  for (const branch of ["affected", "sibling"])
    assert.deepEqual(compareBounds(bounds(reference[branch]), bounds(target[branch])), []);
  computeAllLayouts(reference.graph);
  engine.computeAll(target.graph);
  assert.deepEqual(compareBounds(bounds(reference.other), bounds(target.other)), []);
  console.log("Page and document: scope and bounds matched direct computeAllLayouts");

  for (const { graph, affected } of [target, reference])
    graph.updateNode(affected.nodes.Title.id, { width: 112 });
  for (const { graph, sibling } of [target, reference])
    graph.updateNode(sibling.nodes.A.id, { width: 96 });
  const { graph, affected, sibling, other } = target;
  const siblingBefore = bounds(sibling);
  const otherSettled = bounds(other);
  const dirty = [affected.nodes.Title.id, affected.nodes.Row.id, affected.root.id, "missing"];
  const before = bounds(affected);
  const visited = new Set();
  const stop = graph.observeNodeChanges({ before: ({ id }) => visited.add(id), created() {} });
  const impact = engine.computeDirty(graph, dirty);
  stop();
  computeAllLayouts(reference.graph);
  const after = bounds(affected);
  const changed = compareBounds(before, after, 0).map(({ id }) => affected.nodes[id].id);
  assert.ok(changed.length);
  assert.deepEqual(impact.roots, [affected.root.id]);
  assert.deepEqual(new Set(impact.changedIds), new Set(changed));
  assert.equal(impact.changedIds.length, new Set(changed).size);
  assert.deepEqual(compareBounds(bounds(reference.affected), after), []);
  assert.ok(compareBounds(bounds(reference.sibling), siblingBefore).length);
  assert.deepEqual(bounds(sibling), siblingBefore);
  assert.deepEqual(bounds(other), otherSettled);
  assert.ok([...Object.values(sibling.nodes), ...Object.values(other.nodes)].every(({ id }) => !visited.has(id)));
  assert.deepEqual(engine.computeDirty(graph, dirty), { roots: [affected.root.id], changedIds: [] });
  assert.deepEqual(engine.computeDirty(graph, ["missing"]), { roots: [], changedIds: [] });
  assert.deepEqual(engine.computeDirty(graph, []), { roots: [], changedIds: [] });
  console.log("Dirty roots: one outer root, untouched sibling and other page, second pass changed 0 boxes");
}

function resizeReference({ graph, root }, size) {
  const before = box(root);
  const originals = collectResizeDescendants(graph, root.id);
  graph.updateNode(root.id, size);
  for (const [id, patch] of computeConstrainedResizeChanges(graph, root.id, before, size, originals))
    graph.updateNode(id, patch);
  computeAllLayouts(graph);
}

{
  const target = fixture(constraints);
  const reference = fixture(constraints);
  const before = bounds(target);
  const size = { width: 192, height: 122 };
  const { graph, root, nodes } = target;
  const group = engine.inspectConstraints(graph, nodes.Group.id);
  assert.equal(group.constraintFrame.id, root.id);
  assert.equal(group.isConstraintEligible, true);
  assert.deepEqual(group.constraintLayers.map(({ name }) => name), ["Grouped max", "Grouped min"]);
  assert.deepEqual(group.sharedConstraint, { horizontal: null, vertical: null });
  assert.equal(engine.inspectConstraints(graph, nodes.MAX.id).sharedConstraint.vertical, "MAX");
  assert.equal(engine.inspectConstraints(graph, root.id).constraintFrame, null);
  assert.equal(engine.inspectConstraints(graph, "missing"), null);
  assert.deepEqual(engine.resizeWithConstraints(graph, "missing", size), { roots: [], changedIds: [] });
  assert.throws(() => engine.resizeWithConstraints(graph, root.id, { width: -1, height: 1 }), RangeError);
  assert.deepEqual(bounds(target), before);
  resizeReference(reference, size);
  const result = engine.resizeWithConstraints(graph, root.id, size);
  const after = bounds(target);
  assert.deepEqual(compareBounds(bounds(reference), after), []);
  assert.deepEqual(result.roots, []);
  assert.ok(result.changedIds.includes(root.id));
  assert.deepEqual(result.changedIds, [...new Set(result.changedIds)]);
  for (const kind of axes) {
    assert.deepEqual(compareBounds({ [kind]: constrainedChildRect(before[kind], before.Frame, size, kind, kind) },
      { [kind]: after[kind] }), []);
  }
  console.log("Constraints: MIN, MAX, CENTER, STRETCH, SCALE on both axes; nested group/boolean matched");
  verified.push(["Constrained resize · before", target, before], ["Constrained resize · after", target, after]);
}

for (const [label, build, size] of [
  ["Flex", wrapped, { width: 174, height: 68 }], ["Grid", grid, { width: 222, height: 122 }],
]) {
  const target = fixture(build);
  const reference = fixture(build);
  for (const { graph, root, nodes } of [target, reference]) {
    graph.updateNode(root.id, { counterAxisSizing: "FIXED" });
    graph.updateNode(nodes.Absolute.id, { horizontalConstraint: "MAX", verticalConstraint: "CENTER" });
    computeAllLayouts(graph);
  }
  const { graph, root, nodes } = target;
  assert.equal(engine.inspectConstraints(graph, nodes.Absolute.id).constraintFrame.id, root.id);
  const flow = graph.getChildren(root.id)[0];
  assert.equal(engine.inspectConstraints(graph, flow.id).isConstraintEligible, false);
  resizeReference(reference, size);
  assert.deepEqual(engine.resizeWithConstraints(graph, root.id, size).roots, [root.id]);
  assert.deepEqual(compareBounds(bounds(reference), bounds(target)), []);
  console.log(`${label} resize: absolute child constrained and flow re-laid out`);
}

{
  function wrappedWithGroup(frame, add, page) {
    const card = wrapped(frame, add, page);
    const group = add("Overlay", card, {
      layoutPositioning: "ABSOLUTE", x: 114, y: 52, width: 20, height: 12,
    }, "GROUP");
    add("Pinned", group, { width: 20, height: 12, horizontalConstraint: "MAX", verticalConstraint: "MAX" });
    return card;
  }
  const target = fixture(wrappedWithGroup);
  const reference = fixture(wrappedWithGroup);
  engine.computeFrame(target.graph, target.root.id);
  computeLayout(reference.graph, reference.root.id);
  const { height } = target.root;
  const size = { width: 260, height };
  engine.resizeWithConstraints(target.graph, target.root.id, size);
  resizeReference(reference, size);
  assert.deepEqual(compareBounds(bounds(reference), bounds(target)), []);
  assert.equal(target.root.width, size.width);
  assert.equal(target.root.counterAxisSizing, "HUG");
  assert.ok(target.root.height < height);
  assert.deepEqual(box(target.nodes.Overlay), { x: 234, y: 52, width: 20, height: 12 });
  console.log("Width-only resize: absolute group follows the edited width but stays put on the HUG axis");
}

{
  function groupedFrame(frame, add, page) {
    const row = frame("Row", page, { layoutMode: "HORIZONTAL", itemSpacing: 8 });
    const outer = add("Outer", row, { width: 24, height: 20 }, "GROUP");
    const inner = add("Inner", outer, { width: 24, height: 20 }, "GROUP");
    frame("Grouped", inner, { width: 24, height: 20 });
    add("Sibling", row, { width: 12, height: 12 });
    return row;
  }
  const target = fixture(groupedFrame);
  const reference = fixture(groupedFrame);
  for (const { graph } of [target, reference]) computeAllLayouts(graph);
  const size = { width: 60, height: 28 };
  reference.graph.updateNode(reference.nodes.Grouped.id, size);
  fitEnclosingGroups(reference.graph, [reference.nodes.Inner.id]);
  computeAllLayouts(reference.graph);
  const { graph, root, nodes } = target;
  const result = engine.resizeWithConstraints(graph, nodes.Grouped.id, size);
  assert.deepEqual(compareBounds(bounds(reference), bounds(target)), []);
  for (const group of [nodes.Inner, nodes.Outer]) assert.deepEqual(box(group), { x: 0, y: 0, ...size });
  assert.equal(nodes.Sibling.x, 68);
  assert.deepEqual(result.roots, [root.id]);
  assert.deepEqual(new Set(result.changedIds), new Set([nodes.Grouped, nodes.Inner, nodes.Outer, nodes.Sibling].map(({ id }) => id)));
  assert.deepEqual(engine.resizeWithConstraints(graph, nodes.Grouped.id, size), { roots: [root.id], changedIds: [] });
  console.log("Grouped frame resize: both enclosing groups refit and the outer flow sibling moved");
}

const { bindDocument, openDocument, replay } = await import("../../engine/session.mjs");
const { withTextMeasurer } = await import("../../node_modules/@open-pencil/core/dist/layout/text/measurement.js");

function toolbar(frame, add, page) {
  const root = frame("Toolbar", page, { width: 180, height: 90 });
  add("Back", root, { x: 12, y: 14, width: 30, height: 20 });
  add("Name", root, { x: 58, y: 30, width: 56, height: 16 });
  add("Share", root, { x: 130, y: 52, width: 36, height: 24 });
  return root;
}

const layoutFields = ["x", "y", "width", "height", "layoutMode", "primaryAxisSizing", "counterAxisSizing",
  "primaryAxisAlign", "counterAxisAlign", "relativeWidth", "relativeHeight", "minWidth", "maxWidth", "minHeight", "maxHeight",
  "itemSpacing", "gridColumnGap", "gridRowGap", "paddingTop", "paddingRight", "paddingBottom", "paddingLeft",
  "gridTemplateColumns", "gridTemplateRows", "boundVariables"];
const state = ({ graph, nodes }) => Object.fromEntries(Object.entries(nodes).map(([name, { id }]) => {
  const node = graph.getNode(id);
  return [name, structuredClone(Object.fromEntries(layoutFields.map((field) => [field, node[field]])))];
}));

// The session writes one document. The same edits run through Core's editor on another.
function transaction(build, prepare = () => {}) {
  const target = fixture(build), reference = fixture(build);
  for (const document of [target, reference]) {
    prepare(document);
    computeAllLayouts(document.graph);
  }
  const session = bindDocument("layout", target.graph);
  const view = session.attach("main");
  const core = createEditor({ graph: reference.graph });
  const send = (intent) => view.apply(view.request(intent));
  const edit = (field, value, name) => send({ kind: "layout", id: (name ? target.nodes[name] : target.root).id, field, value });
  const settled = (label) => {
    assert.deepEqual(state(target), state(reference), label);
    assert.deepEqual(engine.computeDirty(target.graph, [target.root.id]).changedIds, [], label);
  };
  return { target, reference, session, view, core, send, edit, settled };
}

const step2 = [];
const panel = (label, document) => step2.push([label, document, bounds(document)]);
function settledFixture(build, changes) {
  const document = fixture(build);
  computeAllLayouts(document.graph);
  const editor = createEditor({ graph: document.graph });
  for (const [field, value] of changes ?? [])
    field === "layoutMode" ? editor.setLayoutMode(document.root.id, value)
      : editor.updateNodeWithUndo(document.root.id, { [field]: value });
  return document;
}

{
  const { target, reference, view, core, send, edit, settled, session } = transaction(toolbar);
  const id = reference.root.id;
  const history = [state(target)];
  panel("Loose frame · before", settledFixture(toolbar));
  const steps = [
    ["Add auto layout", "layoutMode", "HORIZONTAL", () => core.setLayoutMode(id, "HORIZONTAL")],
    ["Change itemSpacing", "itemSpacing", 12, () => core.updateNodeWithUndo(id, { itemSpacing: 12 })],
    ["Change paddingLeft", "paddingLeft", 16, () => core.updateNodeWithUndo(id, { paddingLeft: 16 })],
    ["Change paddingTop", "paddingTop", 9, () => core.updateNodeWithUndo(id, { paddingTop: 9 })],
    ["Remove auto layout", "layoutMode", "NONE", () => core.setLayoutMode(id, "NONE")],
  ];
  for (const [title, field, value, direct] of steps) {
    const revision = view.snapshot().revision;
    const reply = edit(field, value);
    direct();
    assert.equal(reply.reason, undefined, title);
    assert.equal(reply.revision, revision + 1, title);
    assert.equal(reply.undo, title);
    assert.equal(reply.dirty, true);
    settled(title);
    history.push(state(target));
  }
  assert.notDeepEqual(history.at(-1).Share, history[0].Share);
  const shown = view.snapshot().rows.find((row) => row.id === target.root.id);
  assert.deepEqual(box(shown), box(target.root));
  panel("Auto layout · gap and padding",
    settledFixture(toolbar, steps.slice(0, -1).map(([, field, value]) => [field, value])));
  for (let index = history.length - 2; index >= 0; index--) {
    assert.equal(send({ kind: "undo" }).reason, undefined);
    core.undo.undo();
    settled("undo " + index);
    assert.deepEqual(state(target), history[index], "undo " + index);
  }
  assert.equal(view.snapshot().undo, null);
  assert.equal(view.snapshot().dirty, false);
  panel("After five undos", target);
  for (let index = 1; index < history.length; index++) {
    assert.equal(send({ kind: "redo" }).reason, undefined);
    assert.deepEqual(state(target), history[index], "redo " + index);
  }
  session.close();
  console.log("Layout transaction: add, gap, padding and remove matched Core; each undo and redo restored every box");
}

{
  const { target, reference, core, send, edit, settled, session } = transaction(nested);
  const before = state(target);
  panel("Hug column · before", settledFixture(nested));
  edit("paddingTop", 30);
  edit("itemSpacing", 24);
  core.updateNodeWithUndo(reference.root.id, { paddingTop: 30 });
  core.updateNodeWithUndo(reference.root.id, { itemSpacing: 24 });
  settled("hug column");
  assert.equal(target.root.height, before.Column.height + 36);
  assert.equal(target.nodes.Footer.y, before.Footer.y + 36);
  panel("Top 30 · gap 24 · hug grows", settledFixture(nested, [["paddingTop", 30], ["itemSpacing", 24]]));
  send({ kind: "undo" });
  send({ kind: "undo" });
  assert.deepEqual(state(target), before);
  panel("After two undos", target);
  session.close();
  console.log("Hug column: padding and gap resized the frame and moved nested layers; undo restored them");
}

{
  const { target, reference, core, send, edit, settled, session } = transaction(grid);
  const before = state(target);
  for (const [field, value] of [["gridColumnGap", 30], ["gridRowGap", 2]]) {
    assert.equal(edit(field, value).reason, undefined);
    core.updateNodeWithUndo(reference.root.id, { [field]: value });
    settled(field);
  }
  assert.equal(target.nodes["Cell 2"].x, before["Cell 2"].x + 18);
  send({ kind: "undo" });
  send({ kind: "undo" });
  assert.deepEqual(state(target), before);
  session.close();
  console.log("Grid gaps: column and row edits matched Core and undid");
}

{
  const columns = "gridTemplateColumns", rows = "gridTemplateRows";
  const { target, reference, core, view, send, edit, settled, session } = transaction(grid);
  const fr = { sizing: "FR", value: 1 }, fixed = { sizing: "FIXED", value: 68 }, auto = { sizing: "AUTO", value: 0 };
  const steps = [
    [columns, { op: "add" }, [fixed, fr, fr], "Add grid track"],
    [columns, { op: "value", index: 1, value: 2.5 }, [fixed, { ...fr, value: 2.5 }, fr], "Change grid track"],
    [columns, { op: "sizing", index: 1, sizing: "FIXED" }, [fixed, { ...fixed, value: 100 }, fr], "Change grid track"],
    [columns, { op: "sizing", index: 1, sizing: "FR" }, [fixed, fr, fr], "Change grid track"],
    [columns, { op: "remove", index: 0 }, [fr, fr], "Remove grid track"],
    [rows, { op: "sizing", index: 0, sizing: "AUTO" }, [auto, fr], "Change grid track"],
    [rows, { op: "remove", index: 1 }, [auto], "Remove grid track"],
  ];
  const before = state(target);
  for (const [field, value, template, title] of steps) {
    const revision = view.snapshot().revision;
    const reply = edit(field, value);
    assert.equal(reply.reason, undefined, title);
    assert.equal(reply.revision, revision + 1, title);
    assert.equal(reply.undo, title);
    core.updateNodeWithUndo(reference.root.id, { [field]: template }, title);
    settled(title);
  }
  assert.notDeepEqual(state(target)["Cell 2"], before["Cell 2"]);
  const after = view.snapshot().revision;
  for (const [field, value] of [
    [rows, { op: "remove", index: 0 }], [rows, { op: "value", index: 0, value: 15 }],
    [columns, { op: "remove", index: -1 }], [columns, { op: "remove", index: { toString: null } }],
    [columns, { op: "sizing", index: 2, sizing: "AUTO" }],
    [columns, { op: "sizing", index: 0, sizing: "HUG" }], [columns, { op: "value", index: 0, value: 0 }],
    [columns, { op: "value", index: 0, value: Infinity }], [columns, { op: "value", index: 0, value: MAX_LAYOUT_LENGTH + 1 }],
    [columns, []],
  ]) assert.equal(edit(field, value).reason, "invalid");
  assert.equal(edit(columns, { op: "add" }, "Cell 1").reason, "unknown-layer");
  assert.equal(edit(columns, { op: "sizing", index: 0, sizing: "FR" }).revision, after);
  assert.equal(edit(columns, { op: "value", index: 0, value: 1 }).revision, after);
  for (const undo of [true, false]) {
    for (let i = 0; i < steps.length; i++) {
      const kind = undo ? "undo" : "redo";
      assert.equal(send({ kind }).reason, undefined);
      core.undo[kind]();
      settled(kind + " " + i);
    }
    assert.equal(view.snapshot().dirty, !undo);
  }
  session.close();
  const empty = transaction(grid, ({ graph, root }) => graph.updateNode(root.id, { [columns]: [] }));
  assert.equal(empty.edit(columns, { op: "remove", index: 0 }).reason, "invalid");
  assert.equal(empty.edit(columns, { op: "add" }).reason, undefined);
  assert.deepEqual(empty.target.root[columns], [fr]);
  empty.session.close();
  const max = transaction(grid, ({ graph, root }) => graph.updateNode(root.id, { [rows]: Array(MAX_GRID_TRACKS).fill(fr) }));
  assert.equal(max.edit(rows, { op: "add" }).reason, "invalid");
  max.session.close();
  for (const changes of [{ locked: true }, { visible: false }]) {
    const unavailable = transaction(grid, ({ graph, root }) => graph.updateNode(root.id, changes));
    assert.equal(unavailable.edit(columns, { op: "add" }).reason, "invalid");
    unavailable.session.close();
  }
  const flex = transaction(wrapped);
  assert.equal(flex.edit(columns, { op: "add" }).reason, "invalid");
  flex.session.close();
  console.log("Grid tracks: add, remove, sizing and numeric edits matched Core through Undo and Redo; empty, unchanged and invalid edits checked");
}

{
  let variable;
  const bind = ({ graph, root }) => {
    const collection = graph.createCollection("Spacing");
    variable = graph.createVariable("gap", "FLOAT", collection.id, 18);
    graph.bindVariable(root.id, "itemSpacing", variable.id);
  };
  const { target, view, edit, send, session } = transaction(nested, bind);
  target.graph.updateNode(target.root.id, { itemSpacing: 18 });
  computeAllLayouts(target.graph);
  const before = state(target);
  assert.ok(before.Column.boundVariables.itemSpacing);
  assert.equal(edit("itemSpacing", 18).revision, 0);
  assert.ok(target.root.boundVariables.itemSpacing);
  assert.equal(edit("itemSpacing", 4).reason, undefined);
  assert.equal(target.root.itemSpacing, 4);
  assert.equal(target.root.boundVariables.itemSpacing, undefined);
  assert.equal(target.nodes.Footer.y, before.Footer.y - 14);
  assert.equal(view.snapshot().undo, "Change itemSpacing");
  send({ kind: "undo" });
  assert.deepEqual(state(target), before);
  assert.equal(view.snapshot().undo, null);
  send({ kind: "redo" });
  assert.equal(target.root.boundVariables.itemSpacing, undefined);
  assert.equal(target.root.itemSpacing, 4);
  session.close();
  console.log("Variable-backed gap: detached and resized in one step; undo restored the binding");
}

{
  const { target, view, edit, send, session } = transaction((frame, add, page) => {
    const root = toolbar(frame, add, page);
    add("Loose", page, { width: 10, height: 10 });
    return root;
  });
  const before = state(target);
  const refused = (reason, field, value, name) => assert.equal(edit(field, value, name).reason, reason, `${name} ${field} ${value}`);
  refused("unknown-layer", "layoutMode", "VERTICAL", "Back");
  refused("invalid", "layoutMode", "VERTICAL", "Loose");
  refused("invalid", "layoutMode", "DIAGONAL");
  refused("invalid", "itemSpacing", 4);
  refused("invalid", "paddingTop", 4);
  for (const field of ["minWidth", "maxWidth", "minHeight", "maxHeight"]) {
    refused("invalid", field, 4);
    refused("invalid", field, null);
  }
  refused("invalid", "width", 4);
  assert.equal(edit("layoutMode", "NONE").revision, 0);
  assert.deepEqual(state(target), before);
  assert.equal(view.snapshot().undo, null);
  assert.equal(view.snapshot().dirty, false);
  edit("layoutMode", "VERTICAL");
  for (const field of ["minWidth", "maxWidth", "minHeight", "maxHeight"]) {
    for (const value of [-1, 1e-50, NaN, Infinity, MAX_LAYOUT_LENGTH + 1, "4", false])
      refused("invalid", field, value);
    assert.equal(edit(field, null).revision, 1);
  }
  refused("invalid", "minWidth", 0);
  refused("invalid", "minHeight", 0);
  for (const value of [-1, NaN, Infinity, 1e39, "4", null]) refused("invalid", "itemSpacing", value);
  refused("invalid", "gridRowGap", 4);
  assert.equal(edit("itemSpacing", 0).revision, 1);
  for (const access of ["move", "read"]) {
    const guest = session.attach(access, access);
    const reply = guest.apply(guest.request({ kind: "layout", id: target.root.id, field: "itemSpacing", value: 4 }));
    assert.equal(reply.reason, "forbidden", access);
  }
  assert.equal(target.root.itemSpacing, 0);
  send({ kind: "undo" });
  assert.deepEqual(state(target), before);
  session.close();
  console.log("Refusals: nested, non-frame, wrong flow, bad values and limited access left no delta or history");
}

{
  const label = (frame, add, page) => {
    const root = frame("Chip", page, { layoutMode: "HORIZONTAL", primaryAxisSizing: "HUG" });
    add("Caption", root, { text: "Measured", textAutoResize: "WIDTH_AND_HEIGHT", width: 40, height: 17 }, "TEXT");
    return root;
  };
  const { target, view, edit, session } = withTextMeasurer(() => ({ width: 81, height: 21 }), () => transaction(label));
  const before = state(target);
  assert.equal(edit("paddingLeft", 8).reason, "unmeasured-text");
  assert.deepEqual(state(target), before);
  assert.equal(view.snapshot().undo, null);
  assert.equal(withTextMeasurer(() => ({ width: 81, height: 21 }), () => edit("paddingLeft", 8)).reason, undefined);
  assert.equal(target.nodes.Caption.x, 8);
  assert.equal(target.root.width, 89);
  session.close();
  console.log("Auto-resizing text: refused without a measurer, laid out with one");
}

const step3 = [];
{
  const column = (frame, add, page) => {
    const root = frame("Column", page, { layoutMode: "VERTICAL", width: 180, height: 110, itemSpacing: 8 });
    add("Icon", root, { width: 30, height: 20 });
    add("Title", root, { width: 56, height: 16 });
    return root;
  };
  const { target, reference, core, view, edit, send, settled, session } = transaction(column);
  const before = state(target);
  const checkpoints = [before];
  step3.push(["Fixed column · before", target, bounds(target)]);
  const changes = [
    ["alignment", { primary: "MAX", counter: "CENTER" }, { primaryAxisAlign: "MAX", counterAxisAlign: "CENTER" }],
    ["alignment", { primary: "SPACE_BETWEEN", counter: "CENTER" }, { primaryAxisAlign: "SPACE_BETWEEN", counterAxisAlign: "CENTER" }],
    ["minWidth", 180, { minWidth: 180 }],
    ["minWidth", null, { minWidth: null }],
    ["widthSizing", "HUG", { counterAxisSizing: "HUG" }],
    ["maxWidth", 42, { maxWidth: 42 }],
    ["maxWidth", 0, { maxWidth: 0 }],
    ["maxWidth", null, { maxWidth: null }],
    ["heightSizing", "HUG", { primaryAxisSizing: "HUG" }],
    ["minHeight", 92, { minHeight: 92 }],
    ["maxHeight", 40, { maxHeight: 40 }],
    ["maxHeight", 0, { maxHeight: 0 }],
    ["minHeight", null, { minHeight: null }],
    ["maxHeight", null, { maxHeight: null }],
  ];
  for (const [field, value, patch] of changes) {
    core.updateNodeWithUndo(reference.root.id, patch);
    assert.equal(edit(field, value).reason, undefined, field);
    settled(field);
    checkpoints.push(state(target));
    assert.equal(edit(field, value).revision, checkpoints.length - 1, field + " no-op");
    if (checkpoints.length === 2) {
      assert.notEqual(target.nodes.Icon.x, before.Icon.x);
      assert.notEqual(target.nodes.Icon.y, before.Icon.y);
      step3.push(["Bottom centre · both axes", target, bounds(target)]);
    }
  }
  assert.ok(target.root.width < before.Column.width && target.root.height < before.Column.height);
  step3.push(["Hug width and height", target, bounds(target)]);
  for (let index = changes.length - 1; index >= 0; index--) {
    assert.equal(send({ kind: "undo" }).reason, undefined);
    core.undo.undo();
    settled("alignment/sizing undo " + index);
    assert.deepEqual(state(target), checkpoints[index]);
  }
  assert.equal(view.snapshot().undo, null);
  assert.equal(view.snapshot().dirty, false);
  for (let index = 1; index < checkpoints.length; index++) {
    assert.equal(send({ kind: "redo" }).reason, undefined);
    core.undo.redo();
    settled("alignment/sizing redo " + index);
    assert.deepEqual(state(target), checkpoints[index]);
  }
  session.close();
  console.log("Flex alignment and sizing: both axes moved in one edit; width and height hugged and each edit undid and redid");
}

{
  const { target, reference, core, view, edit, send, settled, session } = transaction(grid);
  const before = state(target);
  assert.equal(edit("alignment", { primary: "MAX", counter: "MIN" }).reason, "invalid");
  assert.equal(edit("heightSizing", "FILL").reason, "invalid");
  assert.equal(view.snapshot().undo, null);
  assert.deepEqual(state(target), before);
  core.updateNodeWithUndo(reference.root.id, { primaryAxisSizing: "HUG" });
  assert.equal(edit("widthSizing", "HUG").reason, undefined);
  settled("grid hug width");
  core.updateNodeWithUndo(reference.root.id, { primaryAxisSizing: "FIXED" });
  assert.equal(edit("widthSizing", "FIXED").reason, undefined);
  settled("grid fix width");
  send({ kind: "undo" });
  send({ kind: "undo" });
  assert.deepEqual(state(target), before);
  session.close();
  console.log("Grid sizing: hug and fixed matched Core; invalid alignment and fill left no history");
}

for (const mode of ["VERTICAL", "GRID"]) {
  const { target, reference, core, view, edit, send, settled, session } = transaction((frame, add, page) => {
    const root = frame("Container", page, { layoutMode: mode });
    add("Child", root, { width: 30, height: 20 });
    add("Absolute", root, { width: 10, height: 10, layoutPositioning: "ABSOLUTE" });
    add("Locked", root, { width: 10, height: 10, locked: true });
    add("Hidden", root, { width: 10, height: 10, visible: false });
    const auto = frame("Auto", root, { layoutMode: "HORIZONTAL" });
    add("Content", auto, { width: 21, height: 19 });
    const plain = frame("Plain", page);
    add("Freeform child", plain, { width: 22, height: 18 });
    return root;
  });
  const before = state(target);
  assert.equal(edit("widthSizing", "FIXED", "Child").revision, 0, "unchanged child sizing");
  assert.equal(edit("widthSizing", "HUG", "Child").reason, "invalid");
  assert.equal(edit("minWidth", 48, "Child").reason, "unknown-layer");
  assert.equal(edit("maxWidth", 48, "Child").reason, "unknown-layer");
  assert.equal(edit("minHeight", 48, "Child").reason, "unknown-layer");
  assert.equal(edit("maxHeight", 48, "Child").reason, "unknown-layer");
  assert.equal(edit("widthSizing", "FILL").reason, "invalid");
  for (const name of ["Absolute", "Locked", "Hidden", "Freeform child"])
    assert.equal(edit("widthSizing", "FILL", name).reason, "unknown-layer", name);
  assert.deepEqual(state(target), before);
  assert.equal(view.snapshot().undo, null);
  for (const [name, field, axis, value] of [["Child", "widthSizing", "HORIZONTAL", "FILL"],
    ["Child", "heightSizing", "VERTICAL", "FILL"], ["Auto", "widthSizing", "HORIZONTAL", "HUG"]]) {
    const node = reference.graph.getNode(reference.nodes[name].id);
    core.updateNodeWithUndo(node.id, axisSizingUpdates(reference.graph, node, axis, value));
    assert.equal(edit(field, value, name).reason, undefined);
    assert.equal(axisSizing(target.graph, target.graph.getNode(target.nodes[name].id), axis), value);
    settled(mode + " " + name + " " + field);
  }
  for (let i = 0; i < 3; i++) {
    core.undo.undo();
    assert.equal(send({ kind: "undo" }).reason, undefined);
    settled(mode + " child sizing undo " + i);
  }
  assert.deepEqual(state(target), before);
  assert.equal(view.snapshot().undo, null);
  session.close();
  console.log(mode + " child sizing: Fill on both axes, Hug on nested auto layout, and ineligible edits refused");
}

{
  const { target, view, edit, session } = withTextMeasurer(() => ({ width: 81, height: 21 }), () =>
    transaction((frame, add, page) => {
      const root = frame("Row", page, { layoutMode: "HORIZONTAL" });
      add("Child", root, { width: 30, height: 20 });
      add("Caption", root, { text: "Measured", textAutoResize: "WIDTH_AND_HEIGHT", width: 40, height: 17 }, "TEXT");
      return root;
    }));
  const before = state(target);
  assert.equal(edit("widthSizing", "FILL", "Child").reason, "unmeasured-text");
  assert.deepEqual(state(target), before);
  assert.equal(view.snapshot().undo, null);
  session.close();
  console.log("Child sizing: refused without a measurer when a sibling resizes text");
}

{
  const { target, reference, core, view, edit, settled, session } = transaction(wrapped);
  const before = state(target);
  for (const value of [null, ["MAX", "CENTER"], { primary: "MAX" },
    { primary: "MAX", counter: "SPACE_BETWEEN" }, { primary: "SPACE_BETWEEN", counter: "MIN" }])
    assert.equal(edit("alignment", value).reason, "invalid");
  assert.deepEqual(state(target), before);
  assert.equal(view.snapshot().undo, null);
  core.updateNodeWithUndo(reference.root.id, { primaryAxisAlign: "MAX", counterAxisAlign: "MAX" });
  assert.equal(edit("alignment", { primary: "MAX", counter: "MAX" }).reason, undefined);
  settled("wrapped alignment");
  session.close();
}

{
  const { target, reference, core, edit, send, settled, session } = transaction(sizing, ({ root, graph }) => {
    graph.updateNode(root.id, { relativeWidth: { percent: 50, basis: "VIEWPORT" } });
  });
  const before = state(target);
  core.updateNodeWithUndo(reference.root.id, { relativeWidth: null });
  assert.equal(edit("widthSizing", "FIXED").reason, undefined);
  settled("fix relative width");
  assert.equal(target.root.relativeWidth, null);
  send({ kind: "undo" });
  assert.deepEqual(state(target), before);
  session.close();
  console.log("Wrapped alignment accepted without auto gap; fixing relative width cleared and restored the relative value");
}

function reorderFixture(mode, wrap, properties = {}, text = false) {
  return (frame, add, page) => {
    const root = frame("Reorder", page, { layoutMode: mode, layoutWrap: wrap, width: 95, itemSpacing: 8 });
    add("First", root, { width: 45, height: 20, ...properties });
    add("Absolute", root, { layoutPositioning: "ABSOLUTE", x: 80, y: 3, width: 10, height: 10 });
    add("Second", root, { width: 50, height: 30 });
    add("Hidden", root, { visible: false, width: 10, height: 10 });
    const third = frame("Third", root, { width: 30, height: 15 });
    add("Deeper", third, { width: 8, height: 8 });
    if (text) add("Text", root, { text: "Measure me", textAutoResize: "WIDTH_AND_HEIGHT" }, "TEXT");
    return root;
  };
}

for (const [mode, wrap] of [["VERTICAL", "NO_WRAP"], ["HORIZONTAL", "NO_WRAP"], ["HORIZONTAL", "WRAP"]]) {
  const { target, reference, core, view, send, edit, settled, session } = transaction(reorderFixture(mode, wrap));
  const order = ({ graph, root }) => graph.getChildren(root.id).map(node => node.name);
  const compare = stage => {
    settled(stage);
    assert.deepEqual(order(target), order(reference), stage + ": child order");
  };
  const before = state(target);
  const initial = order(target);
  const noop = edit("childOrder", 0, "First");
  assert.equal(noop.reason, undefined, "Existing child index");
  assert.equal(noop.revision, 0);
  assert.equal(view.snapshot().undo, null);
  assert.equal(send({ kind: "layout", id: target.nodes.First.id, field: "childOrder", value: 2,
    parentId: target.page.id }).reason, "invalid", "Cross-parent reorder");
  for (const index of [4, 2]) {
    const revision = view.snapshot().revision;
    const result = edit("childOrder", index, "First");
    assert.equal(result.reason, undefined, mode + " " + wrap + ": reorder");
    assert.equal(result.revision, revision + 1);
    core.reorderChildWithUndo(reference.nodes.First.id, reference.root.id, index);
    compare("Reorder " + index);
  }
  for (const kind of ["undo", "redo"]) {
    for (let i = 0; i < 2; i++) {
      send({ kind });
      core.undo[kind]();
      compare(kind + " " + i);
    }
    if (kind === "undo") {
      assert.deepEqual(order(target), initial);
      assert.deepEqual(state(target), before);
      assert.equal(view.snapshot().undo, null);
    }
  }
  core.dispose();
  session.close();
}

for (const [mode, properties, text, name, index, reason] of [
  ["GRID", {}, false, "First", 2, "invalid"],
  ["NONE", {}, false, "First", 2, "invalid"],
  ["VERTICAL", {}, false, "Absolute", 2, "invalid"],
  ["VERTICAL", {}, false, "Deeper", 0, "invalid"],
  ["VERTICAL", { locked: true }, false, "First", 2, "invalid"],
  ["VERTICAL", { visible: false }, false, "First", 2, "invalid"],
  ["VERTICAL", {}, false, "First", 5, "invalid"],
  ["VERTICAL", {}, false, "First", -1, "invalid"],
  ["VERTICAL", {}, false, "First", 0.5, "invalid"],
  ["VERTICAL", {}, true, "First", 2, "unmeasured-text"],
]) {
  const { target, core, view, edit, settled, session } = transaction(reorderFixture(mode, "NO_WRAP", properties, text));
  const order = [...target.root.childIds];
  assert.equal(edit("childOrder", index, name).reason, reason, name + " at " + index);
  assert.equal(view.snapshot().revision, 0);
  assert.equal(view.snapshot().undo, null);
  assert.deepEqual(target.root.childIds, order);
  settled("Refused reorder");
  core.dispose();
  session.close();
}

{
  const { graph, page, root } = fixture(reorderFixture("VERTICAL", "NO_WRAP"));
  const component = graph.createNode("COMPONENT", page.id, { layoutMode: "VERTICAL" });
  graph.createNode("RECTANGLE", component.id, { width: 20, height: 10 });
  graph.createNode("RECTANGLE", component.id, { width: 20, height: 10 });
  const instance = graph.createInstance(component.id, page.id);
  const session = bindDocument("structural-reorder", graph);
  const view = session.attach("main");
  const reorder = id => view.apply(view.request({ kind: "layout", id, field: "childOrder", value: 1 }));
  assert.equal(reorder(instance.childIds[0]).reason, "invalid", "Inherited instance content");
  for (const [field, value] of [["locked", true], ["visible", false], ["internalOnly", true], ["isMask", true]]) {
    const previous = root[field];
    graph.updateNode(root.id, { [field]: value });
    assert.equal(reorder(root.childIds[0]).reason, "invalid", "Ineligible parent: " + field);
    graph.updateNode(root.id, { [field]: previous });
  }
  assert.equal(view.snapshot().revision, 0);
  assert.equal(view.snapshot().undo, null);
  session.close();
}
console.log("Flex child reorder: vertical, horizontal and wrapped order and boxes matched Core through undo and redo; no-op and refusals kept history unchanged");

function visual(panels, heading = "OpenPencil layout parity", step = 1) {
  const palette = ["#a5d6ff", "#89e6cb", "#c9bcff", "#ffda9d", "#fbb8cf"];
  const elements = panels.map(([title, { root, nodes }, boxes], index) => {
    const origin = [30 + 270 * (index % 3), 83 + 200 * Math.floor(index / 3)];
    const rootBox = boxes[root.name];
    const byId = new Map(Object.values(nodes).map((node) => [node.id, node]));
    const shapes = Object.values(nodes).filter((node) => node !== root).map((node, i) => {
      const { x, y, width, height } = boxes[node.name];
      let left = x, top = y;
      for (let parent = byId.get(node.parentId); parent && parent !== root; parent = byId.get(parent.parentId)) {
        left += boxes[parent.name].x;
        top += boxes[parent.name].y;
      }
      return `<rect x="${left}" y="${top}" width="${width}" height="${height}" rx="2" fill="${node.childIds.length ? "none" : palette[i % palette.length]}" stroke="${node.layoutPositioning === "ABSOLUTE" ? "#b84916" : "#466783"}"><title>${node.name}: x=${x}, y=${y}, w=${width}, h=${height} (parent-local)</title></rect>`;
    });
    return `<g transform="translate(${origin.join(" ")})">
    <text y="-13" class="label">${title}</text>
    <rect width="${rootBox.width}" height="${rootBox.height}" rx="3" fill="#f1f7fc" stroke="#466783"/>
    ${shapes.join("\n    ")}
    <text y="${rootBox.height + 19}" class="meta">${rootBox.width} × ${rootBox.height} document units</text>
  </g>`;
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="820" height="465" viewBox="0 0 820 465" role="img" aria-labelledby="title">
  <title id="title">LLP 0207 Step ${step}: ${heading}</title>
  <style>text{font-family:system-ui,sans-serif;fill:#18324c}.label{font-size:16px;font-weight:600}.meta{font-size:12px;fill:#3a536b}</style>
  <rect width="820" height="465" fill="#fff"/>
  <text x="30" y="35" font-size="24" font-weight="700">LLP 0207 · ${step === 1 ? "Document layout" : heading}</text>
  ${elements.join("\n  ")}
  <text x="30" y="443" class="meta">Verified against pinned OpenPencil · 1 SVG unit = 1 document unit · Hover for exact parent-local bounds</text>
</svg>\n`;
}

if (process.argv[2]) await Bun.write(process.argv[2],
  process.argv[3] === "3" ? visual(step3, "Alignment and sizing transactions", 3)
    : process.argv[3] === "2" ? visual(step2, "Layout transactions and undo", 2) : visual(verified));
console.log("LLP 0207 Step 1 layout parity passed");
console.log("LLP 0207 Step 2 layout transaction and undo passed");
console.log("LLP 0207 alignment and sizing transaction parity passed");
