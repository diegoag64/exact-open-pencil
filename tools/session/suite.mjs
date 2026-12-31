import { exportCanvasGuides, importCanvasGuides } from "@open-pencil/fig/node-change";
import { fontManager, getStyleAt } from "@open-pencil/core/text";
import { createEditor, findOnPage, textSearchPattern } from "@open-pencil/core";
import { figFormat } from "@open-pencil/core/io";
import { parseFigFile } from "@open-pencil/core/io/formats/fig";
import { panelPosition } from "@open-pencil/core/geometry";
import { withTextMeasurer } from "../../node_modules/@open-pencil/core/dist/layout/text/measurement.js";
import { SceneGraph } from "@open-pencil/scene-graph";
import { defaultVariableValue } from "@open-pencil/scene-graph/variables";
import { sharedStyleDetachPatch, sharedStylePatch } from "@open-pencil/scene-graph/shared-styles";
import { FigmaAPI } from "@open-pencil/core/figma-api";
import { createShaderPaint, shaderOfEffect, shaderOfPaint, withShaderPaints } from "@open-pencil/scene-graph/shaders";
import { isEqual } from "es-toolkit/predicate";
import { bindDocument, decorationColor, figureProperties, faceProperties, lengthProperties, sizeBinding, movableNestedRectangle, openDocument, replay, selectionTranslation } from "../../engine/session.mjs";
import { allowOnlineFonts, onlineFontsAllowed } from "../../engine/online-fonts.mjs";
import { receive } from "../../engine/projection.mjs";
import { documentVariableValue, layerVariableValues } from "../../engine/variables.mjs";
import { figTransferDocument } from "../../engine/fig-transfer.mjs";
import { BrowserTransferProvider } from "../../engine/transfer-providers.mjs";
import { WorkspaceTransferController } from "../../engine/transfer-workspace.mjs";
import {
  boundTextCase, componentArchiveCase, componentCases, libraryComponentArchiveCase, nestedComponentArchiveCase, variantArchiveCase,
  linkedVisibilityArchiveCase, moveVisibilityArchiveCase, nestedExposureCase, propertyRenameDeleteArchiveCase, sharedSwapSwitchArchiveCase,
  sharedSwapBindingArchiveCase, linkTextArchiveCase, moveTextArchiveCase, slotArchiveCase, textPropertyArchiveCase, visibilityArchiveCase,
} from "./components.mjs";
import { boardArchiveCase, boardCases } from "./boards.mjs";
import { specArchiveCase, specExchangeCase, specParityCase, specRefusalCase } from "./specs.mjs";
import { behaviourArchiveCase, behaviourTransitionArchiveCase, motionArchiveCase, motionCases, motionVariantsArchiveCase } from "./motion.mjs";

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

test("Find returns ordered Core matches without editing or moving the view", () => {
  const graph = new SceneGraph(ids());
  const [first] = graph.getPages();
  graph.updateNode(first.id, { name: "pencil page" });
  const second = graph.addPage("Other");
  const internal = graph.addPage("Resources");
  graph.updateNode(internal.id, { internalOnly: true });
  const title = graph.createNode("TEXT", first.id, {
    name: "pencil title", text: "😀 Pencil pencil", locked: true,
  });
  const named = graph.createNode("FRAME", first.id, { name: "pencil pencil" });
  const other = graph.createNode("TEXT", second.id, { text: "pencil_box pencil a.c abc" });
  for (const fields of [{ visible: false }, { internalOnly: true }]) {
    const frame = graph.createNode("FRAME", first.id, { name: "pencil", ...fields });
    graph.createNode("TEXT", frame.id, { text: "pencil" });
  }
  graph.createNode("TEXT", internal.id, { text: "pencil" });
  const session = bindDocument("find", graph);
  const editor = session.attach("editor");
  const reader = session.attach("reader", "read");
  send(editor, create);
  send(editor, select(title.id));
  send(reader, { kind: "page", id: second.id });
  send(reader, select(other.id));
  const before = [editor.snapshot(), reader.snapshot(), session.log()];
  const snapshot = reader.snapshot();
  const query = { query: "pencil", scope: "document" };
  const found = reader.find(query);
  equal(found, {
    doc: snapshot.doc, incarnation: snapshot.incarnation, revision: snapshot.revision,
    sequence: snapshot.sequence,
    matches: [first, second].flatMap(page => findOnPage(graph, page.id,
      textSearchPattern(query.query, { matchCase: false, wholeWord: false }), { names: true })),
  });
  const places = result => result.matches.map(({ pageId, nodeId, field, start, end }) =>
    [pageId, nodeId, field, start, end]);
  const expected = [
    [first.id, title.id, "text", 3, 9],
    [first.id, title.id, "text", 10, 16],
    [first.id, named.id, "name", 0, 6],
    [second.id, other.id, "text", 0, 6],
    [second.id, other.id, "text", 11, 17],
  ];
  equal(places(found), expected);
  equal(places(editor.find({ query: "pencil" })), expected.slice(0, 3));
  equal(places(reader.find({ query: "pencil", scope: "page" })), expected.slice(3));
  equal(places(reader.find({ ...query, matchCase: true, wholeWord: true, names: false })),
    [expected[1], expected[4]]);
  equal(places(reader.find({ query: "a.c" })), [[second.id, other.id, "text", 18, 21]]);
  equal(reader.find({ query: "no match", scope: "document" }).matches, []);
  equal(reader.find({ query: "" }).matches, []);
  for (const invalid of [null, { query: 12 }, { ...query, scope: "other" }, { ...query, names: 1 }]) {
    equal(reader.find(invalid).reason, "invalid");
  }
  equal([editor.snapshot(), reader.snapshot(), session.log()], before);
  const { pageId, nodeId } = found.matches[0];
  equal(reader.selectable(nodeId) ?? null, null);
  equal(reader.selectable(nodeId, pageId), nodeId);
  send(reader, { kind: "page", id: pageId });
  send(reader, select(nodeId));
  const camera = { x: 100, y: 50, zoom: 1.25 };
  send(reader, { kind: "camera", ...camera });
  const navigated = reader.snapshot();
  equal([navigated.page, navigated.selection, navigated.camera], [pageId, [nodeId], camera]);
  equal([navigated.revision, navigated.dirty, navigated.undo, navigated.redo],
    [snapshot.revision, snapshot.dirty, snapshot.undo, snapshot.redo]);
  equal(editor.snapshot().selection, before[0].selection);
  reject(reader, create, "forbidden");
  reader.detach();
  equal(reader.find(query).reason, "detached");
  session.close();
  equal(editor.find(query).reason, "detached");
});

test("Find text replacement shares history, matches Core and refuses read-only edits", () => {
  const build = () => {
    const graph = new SceneGraph(ids());
    const [first] = graph.getPages();
    const second = graph.addPage("Other");
    const bold = { fontWeight: 700 };
    const link = { hyperlink: { type: "URL", value: "https://example.com" } };
    const styled = graph.createNode("TEXT", first.id, {
      text: "a pencil b link", textAutoResize: "NONE", width: 200, height: 40,
      styleRuns: [{ start: 2, length: 3, style: bold }, { start: 11, length: 4, style: link }],
    });
    const locked = graph.createNode("TEXT", second.id, {
      text: "Pencil and PENCIL and pEnCil", locked: true, textAutoResize: "NONE", width: 260, height: 40,
    });
    const named = graph.createNode("RECTANGLE", first.id, { name: "pencil card" });
    const component = graph.createNode("COMPONENT", first.id, { name: "Badge" });
    const compLabel = graph.createNode("TEXT", component.id, {
      text: "pencil", textAutoResize: "NONE", width: 120, height: 32,
    });
    const follows = graph.createInstance(component.id, second.id);
    const differs = graph.createInstance(component.id, second.id);
    const [followsLabel] = graph.getChildren(follows.id);
    const [differsLabel] = graph.getChildren(differs.id);
    const collection = graph.createCollection("Copy");
    const variable = graph.createVariable("label", "STRING", collection.id, "pencil");
    const bound = graph.createNode("TEXT", first.id, {
      text: "pencil", textAutoResize: "NONE", width: 120, height: 32,
      boundVariables: { text: { type: "VARIABLE_ALIAS", id: variable.id } },
    });
    const missingPath = graph.createNode("TEXT", first.id, {
      text: "pencil", textAutoResize: "NONE", width: 120, height: 32, fontFamily: "No Such Font",
      textPathData: { network: { vertices: [], segments: [], regions: [] }, normalizedSize: { x: 1, y: 1 }, tValue: 0, forward: true },
    });
    return { graph, first, second, styled, locked, named, compLabel, follows, followsLabel, differsLabel, bound, missingPath };
  };
  const port = build();
  const ref = build();
  const core = createEditor({ graph: ref.graph });
  // Give the second instance its own overridden text before searching.
  core.updateNodeWithUndo(ref.differsLabel.id, { text: "my pencil" });
  const seed = createEditor({ graph: port.graph });
  seed.updateNodeWithUndo(port.differsLabel.id, { text: "my pencil" });
  seed.dispose();
  const session = bindDocument("find-replace", port.graph);
  const writer = session.attach("writer");
  const reader = session.attach("reader", "read");
  const mover = session.attach("mover", "move");
  const sendAs = (view, intent) => send(view, intent);

  const allMatches = writer.find({ query: "pencil", scope: "document" }).matches;
  const replaceAll = { kind: "replaceFindMatches", matches: allMatches, replacement: "pen", keepCase: true };
  reject(reader, replaceAll, "forbidden");
  reject(mover, replaceAll, "forbidden");
  for (const invalid of [
    { kind: "replaceFindMatches", matches: "bad", replacement: "pen", keepCase: true },
    { kind: "replaceFindMatches", matches: allMatches, replacement: "bad\0text", keepCase: true },
    { kind: "replaceFindMatches", matches: allMatches, replacement: "pen", keepCase: "yes" },
    { kind: "replaceFindMatches", matches: [{ pageId: port.first.id, nodeId: port.styled.id, field: "text", start: 4, end: 2, text: port.styled.text }], replacement: "pen", keepCase: true },
    { kind: "replaceFindMatches", matches: [
      { pageId: port.first.id, nodeId: port.styled.id, field: "text", start: 2, end: 6, text: port.styled.text },
      { pageId: port.first.id, nodeId: port.styled.id, field: "text", start: 5, end: 8, text: port.styled.text },
    ], replacement: "pen", keepCase: true },
  ]) reject(writer, invalid, "invalid");

  const refMatches = [ref.first, ref.second].flatMap(page =>
    findOnPage(ref.graph, page.id, textSearchPattern("pencil", { matchCase: false, wholeWord: false }), { names: true }));
  const refReplaced = core.replaceTextMatches(refMatches, "pen", { keepCase: true });
  const applied = sendAs(writer, replaceAll);
  equal(applied.replaced, refReplaced);
  equal(applied.undo, "Replace text");
  equal(applied.dirty, true);
  equal(port.graph.getNode(port.named.id).name, "pencil card");
  const snapshotTexts = (g, s) => [
    g.getNode(s.styled.id).text,
    g.getNode(s.styled.id).styleRuns,
    g.getNode(s.locked.id).text,
    g.getNode(s.compLabel.id).text,
    g.getNode(s.followsLabel.id).text,
    g.getNode(s.follows.id).instanceOverrides.layers.size,
    g.getNode(s.differsLabel.id).text,
    g.getNode(s.bound.id).text,
    g.getNode(s.bound.id).boundVariables,
    g.getNode(s.missingPath.id).text,
  ];
  equal(snapshotTexts(port.graph, port), snapshotTexts(ref.graph, ref));
  equal(port.graph.getNode(port.locked.id).text, "Pen and PEN and pen");
  equal(port.graph.getNode(port.bound.id).boundVariables, {});
  equal(port.graph.getNode(port.missingPath.id).text, "pencil");

  // Stale match text is left alone without advancing revision or history.
  const revBeforeStale = writer.snapshot().revision;
  const staleResult = sendAs(writer, {
    kind: "replaceFindMatches",
    matches: [{ pageId: port.first.id, nodeId: port.styled.id, field: "text", start: 2, end: 8, text: "a pencil b link" }],
    replacement: "chalk", keepCase: true,
  });
  equal(staleResult.replaced, 0);
  equal(staleResult.revision, revBeforeStale);

  // One undo restores every replaced layer across pages and the variable binding.
  sendAs(writer, { kind: "undo" });
  core.undo.undo();
  core.flushComponentSync();
  equal(snapshotTexts(port.graph, port), snapshotTexts(ref.graph, ref));
  equal(writer.snapshot().dirty, false);
  equal(writer.snapshot().undo, null);
  equal(writer.snapshot().redo, "Replace text");

  // keepCase: false inserts replacement literally even on uppercase match.
  const upperMatch = writer.find({ query: "PENCIL", scope: "document", matchCase: true, names: false }).matches;
  const literal = sendAs(writer, { kind: "replaceFindMatches", matches: upperMatch, replacement: "pen", keepCase: false });
  equal(literal.replaced, 1);
  equal(port.graph.getNode(port.locked.id).text, "Pencil and pen and pEnCil");

  // Auto-resizing text refuses unmeasured-text without a measurer, succeeds with one.
  const auto = port.graph.createNode("TEXT", port.first.id, { text: "pencil", textAutoResize: "WIDTH_AND_HEIGHT" });
  const autoMatch = writer.find({ query: "pencil", scope: "page", matchCase: true, names: false }).matches
    .filter(m => m.nodeId === auto.id);
  const autoReplace = { kind: "replaceFindMatches", matches: autoMatch, replacement: "pen", keepCase: false };
  reject(writer, autoReplace, "unmeasured-text");
  const measured = (run) => withTextMeasurer(node => ({ width: node.width, height: node.height }), run);
  equal(measured(() => sendAs(writer, autoReplace)).replaced, 1);
  equal(port.graph.getNode(auto.id).text, "pen");
  reject(writer, { kind: "undo" }, "unmeasured-text");
  measured(() => sendAs(writer, { kind: "undo" }));
  equal(port.graph.getNode(auto.id).text, "pencil");

  core.dispose();
  session.close();

  // Journal replay remaps node and page IDs and reproduces the same replacement and undo.
  const r1 = openDocument("replace-replay", ids(7100));
  const v1 = r1.attach("v");
  const t1 = send(v1, { kind: "create", shape: "TEXT", name: "T", x: 0, y: 0, width: 120, height: 32 }).created;
  measured(() => send(v1, { kind: "replaceText", id: t1, start: 0, end: 0, text: "Pencil" }));
  const m1 = v1.find({ query: "pencil", names: false }).matches;
  measured(() => send(v1, { kind: "replaceFindMatches", matches: m1, replacement: "pen", keepCase: true }));
  measured(() => send(v1, { kind: "undo" }));
  measured(() => send(v1, { kind: "redo" }));
  const replayed = measured(() => replay("replace-replay-copy", r1.log(), ids(8100)));
  const v2 = replayed.session.attach("check", "read");
  equal(v2.find({ query: "Pen", matchCase: true, names: false }).matches.length, 1);
  r1.close();
  replayed.session.close();
});

test("statuses follow Core's placement, workflow moves, access and history", () => {
  const graph = new SceneGraph();
  const [first] = graph.getPages();
  const second = graph.createNode("CANVAS", graph.rootId, { name: "Second" });
  const box = { x: 0, y: 0, width: 100, height: 80 };
  const frame = graph.createNode("FRAME", first.id, { ...box, name: "Frame" });
  const nested = graph.createNode("FRAME", frame.id, { ...box, name: "Nested" });
  const rect = graph.createNode("RECTANGLE", first.id, { ...box, name: "Rect" });
  const section = graph.createNode("SECTION", first.id, { ...box, x: 200, name: "Outer" });
  const inner = graph.createNode("FRAME", section.id, { ...box, name: "Inner" });
  const away = graph.createNode("FRAME", second.id, { ...box, name: "Away" });
  const session = bindDocument("statuses", graph);
  const writer = session.attach("writer");
  const reader = session.attach("reader", "read");
  const mover = session.attach("mover", "move");
  const shown = () => writer.snapshot().statusLabels.map(({ id, state }) => [id, state]);
  equal(writer.snapshot().statusWorkflow.states.map(state => state.id), ["ready-for-dev", "completed"]);

  send(writer, { kind: "select", ids: [frame.id, rect.id] });
  equal(writer.snapshot().statusSelection, { targets: [frame.id], eligible: [frame.id], state: "", mixed: false, hidden: null });
  const set = { kind: "setStatus", ids: [frame.id, rect.id, nested.id], state: "ready-for-dev" };
  reject(reader, set, "forbidden");
  reject(mover, set, "forbidden");
  reject(writer, { ...set, state: "unknown" }, "invalid");
  reject(writer, { ...set, ids: [] }, "invalid");
  reject(writer, { ...set, ids: [frame.id, frame.id] }, "invalid");
  reject(writer, { ...set, ids: [away.id] }, "unknown-layer");
  const stale = writer.request(set);
  send(writer, set);
  equal(writer.apply({ ...stale, requestId: "stale" }).reason, "stale");
  equal([graph.getNode(frame.id).status, graph.getNode(rect.id).status, graph.getNode(nested.id).status],
    ["ready-for-dev", null, null]);
  equal(shown(), [[frame.id, "ready-for-dev"]]);
  equal(writer.snapshot().undo, "Set status");
  const revision = writer.snapshot().revision;
  send(writer, set);
  equal(writer.snapshot().revision, revision);

  // A section with a status hides the ones inside it without losing them.
  send(writer, { kind: "setStatus", ids: [inner.id], state: "completed" });
  send(writer, { kind: "setStatus", ids: [section.id], state: "ready-for-dev" });
  send(writer, { kind: "select", ids: [inner.id] });
  equal(writer.snapshot().statusSelection.hidden, { state: "Completed", inside: "Outer" });
  equal(shown(), [[frame.id, "ready-for-dev"], [section.id, "ready-for-dev"]]);
  send(writer, { kind: "setStatus", ids: [section.id], state: null });
  equal(shown(), [[frame.id, "ready-for-dev"], [inner.id, "completed"]]);
  send(writer, { kind: "page", id: second.id });
  send(writer, { kind: "setStatus", ids: [away.id], state: "completed" });
  send(writer, { kind: "page", id: first.id });

  const color = { r: 0, g: 0, b: 1, a: 1 };
  const next = { states: [{ id: "completed", name: "Done", color }, { id: "s_new", name: "  Blocked ", color }] };
  const edit = { kind: "statusWorkflow", workflow: next, moves: { "ready-for-dev": "s_new" } };
  reject(reader, edit, "forbidden");
  reject(mover, edit, "forbidden");
  reject(writer, { ...edit, moves: {} }, "invalid");
  reject(writer, { ...edit, moves: { completed: null } }, "invalid");
  reject(writer, { ...edit, moves: { "ready-for-dev": "gone" } }, "invalid");
  reject(writer, { ...edit, workflow: { states: [] } }, "invalid");
  reject(writer, { ...edit, workflow: { states: [next.states[0], next.states[0]] } }, "invalid");
  equal(writer.statusReview(next, edit.moves).impact, [
    { from: "Ready for dev", to: "Blocked", count: 1 },
    { from: "Completed", to: "Done", count: 2 },
  ]);
  equal(writer.statusReview(next, {}).usage, { "ready-for-dev": 1, completed: 2 });
  send(writer, edit);
  equal(writer.snapshot().statusWorkflow.states.map(state => state.name), ["Done", "Blocked"]);
  equal([graph.getNode(frame.id).status, graph.getNode(inner.id).status, graph.getNode(away.id).status],
    ["s_new", "completed", "completed"]);
  equal(writer.snapshot().undo, "Edit statuses");
  send(writer, { kind: "undo" });
  equal(writer.snapshot().statusWorkflow.states.map(state => state.id), ["ready-for-dev", "completed"]);
  equal(graph.getNode(frame.id).status, "ready-for-dev");
  send(writer, { kind: "redo" });
  equal(graph.getNode(frame.id).status, "s_new");
  const applied = writer.snapshot().revision;
  send(writer, { ...edit, moves: {}, workflow: writer.snapshot().statusWorkflow });
  equal(writer.snapshot().revision, applied);
  session.close();

  // Journal replay remaps the layers a status was set on.
  const original = openDocument("status-replay", ids(7200));
  const author = original.attach("v");
  const made = send(author, { kind: "create", shape: "FRAME", name: "F", x: 0, y: 0, width: 80, height: 60 }).created;
  send(author, { kind: "setStatus", ids: [made], state: "completed" });
  const replayed = replay("status-replay-copy", original.log(), ids(8200));
  equal(replayed.session.attach("check", "read").snapshot().statusLabels.map(({ state }) => state), ["completed"]);
  original.close();
  replayed.session.close();
});

test("export settings follow the active target and replay as one undoable edit", () => {
  const session = openDocument("exports", ids());
  const view = session.attach("canvas");
  const reader = session.attach("reader", "read");
  const edit = (op, options) => ({
    kind: "exportSetting", target: view.snapshot().exportSettings.target, op, ...options,
  });
  equal(view.snapshot().exportSettings.settings, []);
  const addPage = edit("add");
  reject(reader, addPage, "forbidden");
  equal(send(view, addPage).exportSettings.settings, [{ format: "png", scale: 1 }]);
  const { created } = send(view, create);
  send(view, select(created));
  reject(view, addPage, "stale");
  send(view, edit("add"));
  reject(view, edit("scale", { index: 1, scale: 2 }), "invalid");
  const updated = send(view, edit("format", { index: 0, format: "svg" }));
  equal(updated.exportSettings.settings, [{ format: "svg" }]);
  equal(send(view, undo).exportSettings.settings, [{ format: "png", scale: 1 }]);
  equal(send(view, redo).exportSettings.settings, [{ format: "svg" }]);
  const restored = replay("exports-replay", session.log(), ids(4243));
  equal(restored.views.get("canvas").snapshot().exportSettings.settings, updated.exportSettings.settings);
  restored.session.close();
  session.close();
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

test("absolute selection position is one step and skips locked layers", () => {
  const graph = new SceneGraph(ids());
  const [page] = graph.getPages();
  const a = graph.createNode("RECTANGLE", page.id, { x: 0.004, y: 20 });
  const b = graph.createNode("RECTANGLE", page.id, { x: 31, y: 20 });
  const locked = graph.createNode("RECTANGLE", page.id, { x: 48, y: 20, locked: true });
  const doc = bindDocument("absolute-position", graph);
  const view = doc.attach("inspector", "move");
  const position = (axis, value, ...ids) => ({ kind: "positionSelection", ids, axis, value });
  const check = (origin, delta, points) => {
    const { rows, revision, selection } = view.snapshot();
    equal([revision, selection, rows.map(row => row.id), rows.map(row => [row.x, row.y])],
      [origin.revision + delta, origin.selection, [a.id, b.id, locked.id], points]);
  };
  send(view, select(a.id, b.id));
  const original = view.snapshot();
  const sparse = position("x", 0, a.id, b.id);
  delete sparse.ids[0];
  reject(view, sparse, "invalid");
  equal(view.snapshot(), original);
  send(view, position("x", 0, a.id, b.id));
  check(original, 1, [[0, 20], [0, 20], [48, 20]]);
  let negative;
  try {
    check(original, 1, [[1, 20], [0, 20], [48, 20]]);
  } catch (error) {
    negative = JSON.parse(error.message);
  }
  equal(negative?.actual[3][0][0], 0);
  equal(negative?.expected[3][0][0], 1);
  send(view, undo);
  check(original, 2, [[0.004, 20], [31, 20], [48, 20]]);
  equal(view.snapshot().undo, null);
  send(view, redo);
  check(original, 3, [[0, 20], [0, 20], [48, 20]]);

  send(view, select(locked.id));
  const lockedBefore = view.snapshot(), log = doc.log();
  reject(view, position("x", 8, locked.id), "locked");
  equal(view.snapshot(), lockedBefore);
  equal(doc.log(), log);

  send(view, select(a.id, b.id, locked.id));
  const mixed = view.snapshot();
  reject(view, position("y", 14, a.id), "invalid");
  reject(view, position("y", NaN, ...mixed.selection), "invalid");
  send(view, position("y", 20, ...mixed.selection));
  equal(view.snapshot(), mixed);
  send(view, position("y", 14, ...mixed.selection));
  check(mixed, 1, [[0, 14], [0, 14], [48, 20]]);
  send(view, undo);
  check(mixed, 2, [[0, 20], [0, 20], [48, 20]]);
  send(view, redo);
  check(mixed, 3, [[0, 14], [0, 14], [48, 20]]);
  doc.close();
});

test("canvas translation, keyboard placement and Properties position have equivalent history", () => {
  const placement = (route, nested) => {
    const graph = new SceneGraph(ids());
    const [page] = graph.getPages();
    const ox = nested ? 80 : 0, oy = nested ? 90 : 0;
    const parent = nested ? graph.createNode("FRAME", page.id, { x: ox, y: oy, width: 480, height: 240 }) : page;
    const add = (x, y) => graph.createNode("RECTANGLE", parent.id, { x: x - ox, y: y - oy, width: 50, height: 40 }).id;
    const a = add(120, 150), b = add(260, 150), target = add(430, 170);
    const selected = [a, b];
    const doc = bindDocument("placement", graph);
    const view = doc.attach("canvas");
    const project = () => {
      const { rows, selection, undo, redo } = view.snapshot();
      return { boxes: (nested ? graph.getChildren(parent.id) : rows).map(({ id, parentId, x, y, width, height }) =>
        [id, parentId, x, y, width, height]),
        selection, history: [!!undo, !!redo] };
    };
    const movable = node => node?.type === "RECTANGLE";
    const translate = (dy, gesture) => send(view, selectionTranslation(graph, view.snapshot(),
      { kind: "translateSelection", ids: selected, dx: 0, dy, ...(gesture && { gesture }) },
      node => movable(node) && !node.locked, movable));
    send(view, select(...selected));
    const boxes = y => [[a, parent.id, 120 - ox, y - oy, 50, 40], [b, parent.id, 260 - ox, y - oy, 50, 40],
      [target, parent.id, 430 - ox, 170 - oy, 50, 40]];
    equal(project(), { boxes: boxes(150), selection: selected, history: [false, false] });
    if (route === "canvas") translate(20);
    else if (route === "layers") {
      translate(10, "placement");
      translate(10, "placement");
    } else send(view, { kind: "positionSelection", ids: selected, axis: "y", value: 170 - oy });
    const settled = project();
    equal(settled, { boxes: boxes(170), selection: selected, history: [true, false] });
    send(view, undo);
    const undone = project();
    equal(undone, { boxes: boxes(150), selection: selected, history: [false, true] });
    send(view, redo);
    const redone = project();
    equal(redone, settled);
    doc.close();
    return [settled, undone, redone];
  };
  for (const nested of [false, true]) {
    const canvas = placement("canvas", nested);
    equal(placement("layers", nested), canvas);
    equal(placement("properties", nested), canvas);
  }
});

test("placement under a transformed parent converts page deltas into parent axes", () => {
  const round = value => Math.round(value * 1e6) / 1e6 + 0;
  const movable = node => node?.type === "RECTANGLE" && !node.locked;
  // Each case lists the parent-axis step that moves 20 units down the page.
  const cases = [
    { frame: { rotation: 90 }, spots: [[40, 30], [40, 110]], step: [20, 0] },
    { frame: { rotation: -90 }, spots: [[40, 30], [40, 110]], step: [-20, 0] },
    { frame: { flipX: true }, spots: [[30, 40], [110, 40]], step: [0, 20] },
    { frame: { flipY: true }, spots: [[30, 40], [110, 40]], step: [0, -20] },
    { section: { rotation: 90 }, spots: [[40, 30], [40, 110]], step: [20, 0] },
    { section: { rotation: 15 }, frame: { rotation: 30 }, spots: [[60, 50]] },
  ];
  for (const { section, frame, spots, step } of cases) {
    const placement = route => {
      const graph = new SceneGraph(ids());
      const [page] = graph.getPages();
      const outer = graph.createNode("SECTION", page.id, { x: 40, y: 50, width: 600, height: 500, ...section });
      const parent = graph.createNode("FRAME", outer.id, { x: 200, y: 120, width: 240, height: 200, ...frame });
      const rects = spots.map(([x, y]) => graph.createNode("RECTANGLE", parent.id, { x, y, width: 50, height: 40 }));
      const selected = rects.map(node => node.id);
      equal(rects.map(node => movableNestedRectangle(graph, node, page.id)), rects.map(() => true));
      const doc = bindDocument("transformed-placement", graph);
      const view = doc.attach("canvas");
      send(view, select(...selected));
      const boxes = () => rects.map(node => [round(node.x), round(node.y)]);
      const pageSpots = () => rects.map(node => {
        const { x, y } = panelPosition(node, graph);
        return [round(x), round(y)];
      });
      const start = boxes(), shown = pageSpots();
      const translate = (dx, dy, gesture) => send(view, selectionTranslation(graph, view.snapshot(),
        { kind: "translateSelection", ids: selected, dx, dy, ...(gesture && { gesture }) }, movable, movable));
      if (route === "canvas") translate(0, 20);
      else if (route === "layers") {
        translate(step[0] / 2, step[1] / 2, "placement");
        translate(step[0] / 2, step[1] / 2, "placement");
      } else send(view, { kind: "positionSelection", ids: selected, axis: "y",
        value: panelPosition(rects[0], graph).y + 20 });
      const settled = boxes(), history = () => [!!view.snapshot().undo, !!view.snapshot().redo];
      equal(pageSpots(), shown.map(([x, y]) => [x, round(y + 20)]));
      equal(rects.map(node => node.parentId), rects.map(() => parent.id));
      equal(history(), [true, false]);
      equal(view.snapshot().selection, selected);
      send(view, undo);
      equal([boxes(), history()], [start, [false, true]]);
      send(view, redo);
      equal([boxes(), history()], [settled, [true, false]]);
      doc.close();
      return settled;
    };
    const canvas = placement("canvas");
    equal(placement("properties"), canvas);
    if (step) {
      equal(placement("layers"), canvas);
      equal(canvas, spots.map(([x, y]) => [x + step[0], y + step[1]]));
    }
  }
});

test("rectangles stay fixed under transformed parents outside a supported section", () => {
  const graph = new SceneGraph(ids());
  const [page] = graph.getPages();
  const rect = (parentProps, sectionProps) => {
    const outer = sectionProps ? graph.createNode("SECTION", page.id, sectionProps).id : page.id;
    const frame = graph.createNode("FRAME", outer, parentProps);
    return graph.createNode("RECTANGLE", frame.id, {});
  };
  equal([
    rect({ rotation: 30 }),
    rect({ rotation: 30, locked: true }, {}),
    rect({ rotation: 30 }, { locked: true }),
    rect({ rotation: 30, visible: false }, {}),
    rect({ rotation: 30, layoutMode: "HORIZONTAL" }, {}),
  ].map(node => movableNestedRectangle(graph, node, page.id)), [false, false, false, false, false]);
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
  const edited = layer.source.editedFields.slice();
  reject(view, { ...move(locked.id, 17, 20), gesture }, "locked");
  reject(view, { kind: "batch", gesture, items: [move(layer.id, 17, 20), move(locked.id, 17, 20)] }, "locked");
  equal(view.snapshot(), before);
  equal(doc.log(), log);
  send(view, { ...move(layer.id, 17, 20), gesture });
  send(view, { ...move(layer.id, 16, 20), gesture });
  const after = view.snapshot();
  equal([after.rows, after.selection, after.undo, after.dirty, after.revision],
    [before.rows, before.selection, before.undo, before.dirty, before.revision + 2]);
  equal(layer.source.editedFields, edited);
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

test("duplicate a main component as a linked instance through history and replay", () => {
  const graph = new SceneGraph(ids());
  const doc = bindDocument("duplicate-component", graph), view = doc.attach("canvas");
  const { created: main } = send(view, { ...create, shape: "FRAME", name: "Button" });
  send(view, { kind: "componentCreate", ids: [main] });
  send(view, select(main));
  const intent = { kind: "duplicate", id: main, x: 116, y: 120 };
  const { created: copy, selection, undo: label } = send(view, intent);
  const check = (scene, mainId, copyId, opacity) => {
    const source = scene.getNode(mainId), instance = scene.getNode(copyId);
    equal(source.type, "COMPONENT");
    equal([instance.type, instance.componentId, instance.parentId, instance.x, instance.y, instance.opacity],
      ["INSTANCE", source.id, source.parentId, 116, 120, opacity]);
  };
  check(graph, main, copy, 1);
  equal([selection, label], [[copy], "Duplicate"]);
  send(view, undo);
  equal(graph.getNode(copy), undefined);
  equal(view.snapshot().selection, [main]);
  send(view, redo);
  check(graph, main, copy, 1);
  equal(view.snapshot().selection, [copy]);
  send(view, pick(main, 0.5));
  check(graph, main, copy, 0.5);
  send(view, select(copy));

  const replayIds = ids(5252), replayGraph = new SceneGraph(replayIds);
  const replayed = replay("duplicate-component-replay", doc.log(), replayIds, replayGraph);
  const [replayedCopy] = replayed.views.get("canvas").snapshot().selection;
  const [replayedMain] = replayGraph.getChildren(replayGraph.getPages()[0].id);
  equal(replayedMain.id !== main && replayedCopy !== copy, true);
  check(replayGraph, replayedMain.id, replayedCopy, 0.5);
  replayed.session.close();
  doc.close();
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
  equal(send(a, select(group.id)).selection, [group.id]);
  for (const id of [hidden.id, privateLeaf.id, grouped.id]) {
    reject(a, select(id), "unknown-layer");
  }
  for (const id of [inner.id, leaf.id, group.id]) {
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

function shaderFillTest(run) {
  const graph = new SceneGraph();
  const fill = { type: "SOLID", color: { r: 1, g: 0, b: 0, a: 1 }, opacity: 1, visible: true };
  const { id } = graph.createNode("RECTANGLE", graph.getPages()[0].id, { fills: [fill] });
  const doc = bindDocument("shader-fill", graph);
  try {
    const view = doc.attach("canvas");
    const read = () => graph.getNode(id);
    const aurora = { components: [{ type: "Aurora" }] };
    const intent = { kind: "setShaderPaint", id, list: "fills", index: 0, preset: aurora };
    run({ view, read, intent, aurora });
  } finally {
    doc.close();
  }
}

test("paint.shader.fill-undo", () => shaderFillTest(({ view, read, intent, aurora }) => {
  const before = read().fills;
  const initial = view.snapshot();
  const step = send(view, intent);
  const [paint] = read().fills;
  equal([step.revision, step.undo, paint.type, shaderOfPaint(read(), paint)?.preset],
    [1, "Set shader", "IMAGE", aurora]);
  const restored = send(view, undo);
  equal([read().fills, shaderOfPaint(read(), paint), restored.revision, restored.dirty, restored.undo],
    [before, null, 2, false, initial.undo]);
  reject(view, undo, "empty-history");
  const undone = view.snapshot();
  for (const invalid of [{ list: "strokes" }, { index: 1 }, { index: -1 },
    { preset: { components: [] } }, { preset: { components: [null] } },
    { preset: { components: [{ type: "WaveDistortion" }] } }]) {
    reject(view, { ...intent, ...invalid }, "invalid");
    equal(view.snapshot(), undone);
    equal(read().fills, before);
  }
}));

test("paint.shader.preset-image", () => shaderFillTest(({ view, read, intent, aurora }) => {
  send(view, intent);
  const image = read().fills[0].imageHash;
  if (!image) throw Error("missing Aurora image key");
  const swirl = { components: [{ type: "Swirl" }] };
  const check = preset => {
    const [paint] = read().fills;
    equal([paint.type, paint.imageHash, shaderOfPaint(read(), paint)?.preset], ["IMAGE", image, preset]);
  };
  send(view, { ...intent, preset: swirl });
  check(swirl);
  send(view, undo);
  check(aurora);
}));

test("paint.shader.multi-fill", () => {
  const graph = new SceneGraph(ids());
  const doc = bindDocument("multi-fill", graph);
  try {
    const view = doc.attach("canvas");
    const left = send(view, create).created;
    const right = send(view, { ...create, x: 120 }).created;
    const targets = [left, right];
    const read = () => targets.map(id => graph.getNode(id));
    const before = read().map(node => node.fills);
    const initial = view.snapshot();
    const preset = { components: [{ type: "Aurora" }] };
    const intent = { kind: "setShaderPaint", ids: targets, list: "fills", index: 0, preset };
    const applied = send(view, intent);
    const paints = read().map(node => node.fills[0]);
    const images = paints.map(paint => paint.imageHash);
    equal([applied.revision, applied.undo], [initial.revision + 1, "Set shader"]);
    equal([images.every(Boolean), new Set(images).size], [true, 2]);
    equal(read().map((node, i) => [paints[i].type, shaderOfPaint(node, paints[i])?.preset]),
      [["IMAGE", preset], ["IMAGE", preset]]);
    const restored = send(view, undo);
    equal([restored.revision, restored.undo], [initial.revision + 2, initial.undo]);
    equal(read().map(node => node.fills), before);
    equal(read().map((node, i) => shaderOfPaint(node, paints[i])), [null, null]);
    const undone = view.snapshot();
    for (const [ids, reason] of [[[], "invalid"], [[left, left], "invalid"], [[left, "absent"], "unknown-layer"]]) {
      reject(view, { ...intent, ids }, reason);
      equal(view.snapshot(), undone);
      equal(read().map(node => node.fills), before);
    }
    const log = doc.log();
    const copyGraph = new SceneGraph(ids(77));
    const copy = replay("multi-fill replay", log.slice(0, -1), undefined, copyGraph);
    try {
      const replayed = copyGraph.getChildren(copyGraph.getPages()[0].id);
      equal(replayed.map(node => shaderOfPaint(node, node.fills[0])?.preset), [preset, preset]);
      send(copy.views.get("canvas"), undo);
      equal(copyGraph.getChildren(copyGraph.getPages()[0].id).map(node => node.fills), before);
    } finally {
      copy.session.close();
    }
  } finally {
    doc.close();
  }
});

test("paint.shader.stroke-weight", () => {
  const graph = new SceneGraph();
  const stroke = { type: "SOLID", color: { r: 0, g: 0, b: 0, a: 1 },
    opacity: 1, visible: true, weight: 3, align: "CENTER" };
  const { id } = graph.createNode("RECTANGLE", graph.getPages()[0].id, { strokes: [stroke] });
  const doc = bindDocument("shader-stroke", graph);
  try {
    const view = doc.attach("canvas");
    const read = () => graph.getNode(id);
    const before = read().strokes;
    const fills = read().fills;
    const preset = { components: [{ type: "Aurora" }] };
    const intent = { kind: "setShaderPaint", id, list: "strokes", index: 0, preset };
    const initial = view.snapshot();
    reject(view, { ...intent, index: 1 }, "invalid");
    equal(view.snapshot(), initial);
    equal(read().strokes, before);
    const step = send(view, intent);
    const [paint] = read().strokes;
    equal([step.revision, step.undo, paint.type, paint.weight, paint.align, shaderOfPaint(read(), paint)?.preset],
      [1, "Set shader", "IMAGE", 3, "CENTER", preset]);
    equal(read().fills, fills);
    const restored = send(view, undo);
    equal([read().strokes, shaderOfPaint(read(), paint), restored.revision, restored.dirty, restored.undo],
      [before, null, 2, false, initial.undo]);
    reject(view, undo, "empty-history");
  } finally {
    doc.close();
  }
});

test("paint.shader.previous-paint", () => {
  const graph = new SceneGraph();
  const page = graph.getPages()[0];
  const red = { r: 1, g: 0, b: 0, a: 1 };
  const blue = { r: 0, g: 0, b: 1, a: 1 };
  const green = { r: 0, g: 1, b: 0, a: 1 };
  const solid = { type: "SOLID", color: red, opacity: 1, visible: true };
  const gradient = {
    type: "GRADIENT_LINEAR", color: blue, opacity: 1, visible: true,
    gradientStops: [{ position: 0, color: blue }, { position: 1, color: green }],
    gradientTransform: { m00: 0, m01: 1, m02: 0, m10: -1, m11: 0, m12: 1 },
  };
  const cards = [solid, gradient].map(fill =>
    graph.createNode("RECTANGLE", page.id, { fills: [fill] }).id);
  const doc = bindDocument("shader-previous-paint", graph);
  try {
    const view = doc.attach("canvas");
    const fills = () => cards.map(id => {
      const node = graph.getNode(id);
      const [paint] = node.fills;
      return { paint, preset: shaderOfPaint(node, paint)?.preset ?? null };
    });
    const before = fills();
    const aurora = { components: [{ type: "Aurora" }] };
    const swirl = { components: [{ type: "Swirl" }] };
    const set = preset => send(view, { kind: "setShaderPaint", ids: cards, list: "fills", index: 0, preset });
    set(aurora);
    const applied = fills();
    equal(applied.map(({ paint, preset }) => [paint.type, preset]), [["IMAGE", aurora], ["IMAGE", aurora]]);
    equal(applied.map(({ paint }) => paint.color), [red, blue]);
    equal([applied[1].paint.gradientStops, applied[1].paint.gradientTransform],
      [gradient.gradientStops, gradient.gradientTransform]);
    set(swirl);
    equal(fills(), applied.map(({ paint }) => ({ paint, preset: swirl })));
    send(view, undo);
    equal(fills(), applied);
    send(view, undo);
    equal(fills(), before);
  } finally {
    doc.close();
  }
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
function variables(generateId = ids()) {
  const graph = new SceneGraph(generateId);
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

test("collection and mode edits match Core through undo and redo", () => {
  const port = variables(), reference = variables();
  for (const { graph, leaf } of [port, reference])
    graph.updateNode(leaf, { boundVariables: { width: "size", "fills/0/color": "accent" } });
  const source = createEditor({ graph: reference.graph });
  const doc = bindDocument("collections", port.graph);
  const view = doc.attach("writer");
  const state = (graph) => [[...graph.variableCollections], [...graph.variables],
    graph.getNode(port.leaf).boundVariables, graph.getNode(port.leaf).width,
    graph.getNode(port.leaf).variableModes, graph.resolveVariableForNode(port.leaf, "size")];
  const check = () => {
    const actual = state(port.graph), expected = state(reference.graph);
    if (!isEqual(actual, expected)) equal(actual, expected);
    equal([view.snapshot().undo, view.snapshot().redo], [source.undo.undoLabel, source.undo.redoLabel]);
  };
  let edits = 0;
  const both = (intent, action) => {
    const result = send(view, intent);
    equal(result.created, action());
    check();
    edits++;
    return result.created;
  };
  const collectionId = both({ kind: "variableCollectionAdd" }, () => {
    const id = reference.graph.nextNodeId();
    const modeId = reference.graph.nextNodeId(new Set([id]));
    source.addCollection({ id, name: "New collection", modes: [{ modeId, name: "Mode 1" }],
      defaultModeId: modeId, variableIds: [] });
    return id;
  });
  both({ kind: "variableCollectionRename", collectionId, name: "  Local  " },
    () => source.renameCollection(collectionId, "Local"));
  const mode = (kind, fields = {}) => ({ kind: "variableCollectionMode" + kind, collectionId: "theme", ...fields });
  both(mode("Add"), () => source.addMode("theme"));
  const copy = both(mode("Duplicate", { modeId: "dark" }), () => source.duplicateMode("theme", "dark"));
  both(mode("Rename", { modeId: copy, name: "  Dusk  " }), () => source.renameMode("theme", copy, "Dusk"));
  both(mode("Default", { modeId: copy }), () => source.setDefaultMode("theme", copy));
  equal(view.resolveVariable(port.leaf, "size").value, 60);
  both(mode("Remove", { modeId: copy }), () => source.removeMode("theme", copy));
  equal(view.resolveVariable(port.leaf, "size").value, 40);
  both({ kind: "variableCollectionRemove", collectionId: "primitives" }, () => source.removeCollection("primitives"));
  equal(port.graph.getLiveCollections().some(({ id }) => id === "primitives"), false);
  equal(port.graph.variables.get("red").deleted, true);
  equal(port.graph.getNode(port.leaf).boundVariables, { width: "size", "fills/0/color": "accent" });
  equal(view.resolveVariable(port.leaf, "accent").value, port.red);
  reject(view, { kind: "variableCollectionRemove", collectionId: "primitives" }, "unknown-collection");
  for (let i = 0; i < edits; i++) {
    send(view, undo);
    source.undo.undo();
    check();
  }
  equal(view.snapshot().dirty, false);
  for (let i = 0; i < edits; i++) {
    send(view, redo);
    source.undo.redo();
    check();
  }
  doc.close();
});

test("collection edits refuse invalid or restricted targets and leave no empty steps", () => {
  const { graph } = variables();
  graph.variableCollections.get("theme").key = "library";
  const doc = bindDocument("restricted collections", graph);
  const view = doc.attach("writer"), mover = doc.attach("mover", "move"), reader = doc.attach("reader", "read");
  const edit = (kind, fields = {}) => ({ kind: "variableCollection" + kind, collectionId: "primitives", ...fields });
  const before = view.snapshot();
  for (const access of [reader, mover]) reject(access, edit("Add"), "forbidden");
  for (const [kind, fields] of [
    ["Rename", { name: "Local" }], ["Remove", {}], ["ModeAdd", {}], ["ModeRename", { modeId: "light", name: "Day" }],
    ["ModeDuplicate", { modeId: "light" }], ["ModeDefault", { modeId: "light" }], ["ModeRemove", { modeId: "light" }],
  ]) {
    reject(view, edit(kind, { ...fields, collectionId: "theme" }), "read-only");
    reject(view, edit(kind, { ...fields, collectionId: "missing" }), "unknown-collection");
  }
  for (const kind of ["ModeRename", "ModeDuplicate", "ModeDefault", "ModeRemove"])
    reject(view, edit(kind, { modeId: "missing", name: "Name" }), "unknown-mode");
  for (const kind of ["Add", "Rename", "ModeAdd", "ModeRename"])
    for (const name of ["  ", null, 3, "a\0b"])
      reject(view, edit(kind, { name, modeId: "base" }), "invalid");
  reject(view, edit("ModeRemove", { modeId: "base" }), "last-mode");
  send(view, edit("Rename", { name: " primitives " }));
  send(view, edit("ModeRename", { name: " base ", modeId: "base" }));
  send(view, edit("ModeDefault", { modeId: "base" }));
  equal(view.snapshot(), before);
  const added = send(view, edit("ModeAdd", { name: "  New mode  " })).created;
  equal(graph.variableCollections.get("primitives").modes.at(-1), { modeId: added, name: "New mode" });
  const collectionId = send(view, edit("Add", { name: "  New local  " })).created;
  equal(graph.variableCollections.get(collectionId).name, "New local");
  doc.close();
});

test("collection edits and their history require a text measurer", () => {
  const { graph, page } = variables();
  graph.createNode("TEXT", page, { text: "Sample", textAutoResize: "HEIGHT" });
  const doc = bindDocument("collection measurement", graph);
  const view = doc.attach("writer");
  const edit = { kind: "variableCollectionModeDefault", collectionId: "theme", modeId: "dark" };
  const measured = (intent) => withTextMeasurer(
    node => ({ width: node.width, height: node.height }), () => send(view, intent));
  reject(view, edit, "unmeasured-text");
  equal(measured(edit).revision, 1);
  reject(view, undo, "unmeasured-text");
  equal(measured(undo).revision, 2);
  reject(view, redo, "unmeasured-text");
  equal(measured(redo).revision, 3);
  doc.close();
});

test("collection and mode journal replays with fresh IDs", () => {
  const { graph } = variables();
  const doc = bindDocument("collection journal", graph);
  const view = doc.attach("writer");
  const { created: collectionId, defaultModeId } = send(view, { kind: "variableCollectionAdd" });
  const modeId = send(view, { kind: "variableCollectionModeAdd", collectionId }).created;
  send(view, { kind: "variableCollectionModeDefault", collectionId, modeId });
  send(view, { kind: "variableCollectionModeDefault", collectionId, modeId: defaultModeId });
  const added = send(view, { kind: "variableCollectionModeAdd", collectionId: "theme" }).created;
  send(view, setValue("size", added, 75));
  const copy = variables(ids(4900)).graph;
  const playback = replay("collection journal copy", doc.log(), undefined, copy);
  const copiedMode = copy.variableCollections.get("theme").modes.at(-1).modeId;
  equal(copiedMode === added, false);
  equal(copy.variables.get("size").valuesByMode[copiedMode], 75);
  equal(playback.views.get("writer").snapshot().undo, "Update variable value");
  equal(playback.views.get("writer").snapshot().revision, 6);
  playback.session.close();
  doc.close();
});

test("add variable matches Core defaults, collection order and history", () => {
  const port = variables(), reference = variables();
  const source = createEditor({ graph: reference.graph });
  const doc = bindDocument("add variable", port.graph);
  const view = doc.attach("writer");
  send(view, select(port.leaf));
  const cases = [
    [undefined, "New color"], ["COLOR", "New color"], ["FLOAT", "New number"], ["STRING", "New text"],
    ["BOOLEAN", "New boolean"], ["EASING", "New easing"], ["TIMING", "New timing"],
    ["FLOAT", "Spacing", 12], ["FLOAT", "New number"],
  ];
  const check = () => {
    equal([...port.graph.variables], [...reference.graph.variables]);
    equal(port.graph.variableCollections.get("theme"), reference.graph.variableCollections.get("theme"));
    const { undo, redo, selection } = view.snapshot();
    equal([undo, redo, selection], [source.undo.undoLabel, source.undo.redoLabel, [port.leaf]]);
  };
  for (const [requestedType, name, value] of cases) {
    const type = requestedType ?? "COLOR";
    const intent = { kind: "variableAdd", collectionId: "theme",
      ...(requestedType && { type }), ...(value !== undefined && { name: "  " + name + "  ", value }) };
    const { created } = send(view, intent);
    const id = reference.graph.nextNodeId();
    const valuesByMode = Object.fromEntries(reference.graph.variableCollections.get("theme").modes.map(({ modeId }) =>
      [modeId, defaultVariableValue(type, value)]));
    source.addVariable({ id, name, type, collectionId: "theme", valuesByMode, description: "", hiddenFromPublishing: false });
    equal(created, id);
    check();
  }
  for (const [intent, action] of [[undo, "undo"], [redo, "redo"]])
    for (const _ of cases) {
      send(view, intent);
      source.undo[action]();
      check();
    }
  doc.close();
});

test("add variable refuses restricted targets and invalid definitions without a revision", () => {
  const { graph } = variables();
  graph.variableCollections.get("theme").key = "library";
  graph.addCollection({ id: "deleted", deleted: true, variableIds: [], modes: [], defaultModeId: "" });
  const doc = bindDocument("variable add refusals", graph);
  const view = doc.attach("writer");
  const edit = { kind: "variableAdd", collectionId: "primitives", type: "FLOAT" };
  const original = view.snapshot(), count = graph.variables.size, journal = doc.log();
  for (const access of ["read", "move"]) reject(doc.attach(access, access), edit, "forbidden");
  for (const [collectionId, reason] of [
    ["theme", "read-only"], ["missing", "unknown-collection"], ["deleted", "unknown-collection"],
  ]) reject(view, { ...edit, collectionId }, reason);
  for (const fields of [
    { type: null }, { type: "NUMBER" }, { name: " " }, { name: "a\0b" }, { name: null },
    { value: null }, { value: "12" }, { value: Infinity }, { value: { aliasId: "space" } },
    { type: "EASING", value: { easing: "unknown" } },
  ]) reject(view, { ...edit, ...fields }, "invalid");
  equal(view.snapshot(), original);
  equal(graph.variables.size, count);
  equal(doc.log().filter(entry => entry.intent), journal.filter(entry => entry.intent));
  doc.close();
});

test("rename variable matches Core history without changing bindings or measured text", () => {
  const port = variables(), reference = variables();
  const formula = { expression: "FORMULA", type: "FLOAT",
    value: { operator: "multiply", operands: [{ aliasId: "space" }, 2] } };
  for (const { graph, leaf, page, variable } of [port, reference]) {
    variable("double", "FLOAT", "primitives", { base: structuredClone(formula) });
    graph.variables.get("size").valuesByMode.light = { aliasId: "double" };
    graph.updateNode(leaf, { width: 17, boundVariables: { width: "size" } });
    graph.createNode("TEXT", page, { text: "Autosized", textAutoResize: "WIDTH_AND_HEIGHT" });
  }
  const source = createEditor({ graph: reference.graph });
  const doc = bindDocument("rename variable", port.graph);
  const view = doc.attach("writer");
  send(view, select(port.leaf));
  const intent = { kind: "variableRename", variableId: "space", name: "  Large gap  " };
  const check = (name) => {
    equal([...port.graph.variables], [...reference.graph.variables]);
    equal(port.graph.variableCollections.get("primitives"), reference.graph.variableCollections.get("primitives"));
    const { undo, redo, selection } = view.snapshot();
    equal([undo, redo, selection], [source.undo.undoLabel, source.undo.redoLabel, [port.leaf]]);
    const node = port.graph.getNode(port.leaf);
    equal([node.boundVariables, node.width,
      view.resolveVariable(port.leaf, "size").value], [{ width: "size" }, 17, 16]);
    const values = layerVariableValues(port.graph, node);
    equal(values.find(variable => variable.id === "double").modes[0].formula, `{${name}} * 2`);
  };
  send(view, intent);
  source.renameVariable("space", "Large gap");
  equal(view.snapshot().undo, "Rename variable");
  check("Large gap");
  const history = (intent) => withTextMeasurer(node => ({ width: node.width, height: node.height }), () => {
    send(view, intent);
    source.undo[intent.kind]();
  });
  reject(view, undo, "unmeasured-text");
  history(undo);
  check("space");
  const before = view.snapshot(), journal = doc.log();
  send(view, { ...intent, name: "  space  " });
  equal(view.snapshot(), before);
  equal(doc.log(), journal);
  history(redo);
  check("Large gap");
  doc.close();
});

test("rename variable refuses unavailable targets, restricted views and invalid names", () => {
  const { graph, variable } = variables();
  graph.variableCollections.get("theme").key = "library";
  graph.variables.get("size").key = "library-size";
  variable("deleted", "FLOAT", "primitives", { base: 0 }, { deleted: true });
  graph.addCollection({ id: "removed", deleted: true, variableIds: [], modes: [], defaultModeId: "" });
  variable("hidden", "FLOAT", "removed", {});
  const doc = bindDocument("rename variable refusals", graph);
  const view = doc.attach("writer");
  const intent = { kind: "variableRename", variableId: "space", name: "Gap" };
  for (const access of ["read", "move"]) reject(doc.attach(access, access), intent, "forbidden");
  const original = view.snapshot(), journal = doc.log(), records = structuredClone([...graph.variables]);
  for (const variableId of [undefined, "missing", "deleted", "hidden"])
    reject(view, { ...intent, variableId }, "unknown-variable");
  reject(view, { ...intent, variableId: "size" }, "read-only");
  for (const name of [undefined, null, 1, "", "  ", "a\0b", "\uD800"])
    reject(view, { ...intent, name }, "invalid");
  equal(view.snapshot(), original);
  equal([...graph.variables], records);
  equal(doc.log(), journal);
  send(view, { ...intent, variableId: "accent" });
  equal(graph.variables.get("accent").name, "Gap");
  doc.close();
});

test("variable description matches Core history without text measurement", () => {
  const port = variables(), reference = variables();
  for (const { graph, leaf, page } of [port, reference]) {
    graph.updateNode(leaf, { boundVariables: { width: "space" } });
    graph.createNode("TEXT", page, { text: "Autosized", textAutoResize: "WIDTH_AND_HEIGHT" });
  }
  const source = createEditor({ graph: reference.graph });
  const doc = bindDocument("variable description", port.graph);
  const view = doc.attach("writer");
  send(view, select(port.leaf));
  const edit = { kind: "variableDescription", variableId: "space", description: "  Layout gap\nIn compact mode.  " };
  const check = () => {
    equal([...port.graph.variables], [...reference.graph.variables]);
    const { undo, redo, selection } = view.snapshot();
    equal([undo, redo, selection], [source.undo.undoLabel, source.undo.redoLabel, [port.leaf]]);
    equal(view.resolveVariable(port.leaf, "space").value, 8);
    equal(layerVariableValues(port.graph, port.graph.getNode(port.leaf))[0].description,
      reference.graph.variables.get("space").description);
  };
  const stale = view.request({ ...edit, description: "Stale" });
  send(view, edit);
  source.updateVariableToken("space", { description: edit.description });
  equal(view.snapshot().undo, "Update variable token");
  equal(view.apply(stale).reason, "stale");
  check();
  const before = view.snapshot(), journal = doc.log();
  send(view, edit);
  equal(view.snapshot(), before);
  equal(doc.log(), journal);
  send(view, { ...edit, description: "" });
  source.updateVariableToken("space", { description: "" });
  check();
  for (const action of [undo, undo, redo, redo]) {
    send(view, action);
    source.undo[action.kind]();
    check();
  }
  doc.close();
});

test("a mode CSS edit keeps its literal or replaces it with a formula in one step", () => {
  const { graph } = variables();
  const doc = bindDocument("mode CSS", graph);
  const view = doc.attach("writer");
  const edit = cssSource => setValue("size", "dark", { cssSource });
  const size = () => graph.variables.get("size");
  const before = structuredClone(size());
  const stale = view.request(edit("20vw"));
  send(view, edit(" 50vw "));
  equal(size(), { ...before, expressions: { dark: { css: "50vw", resolved: 60 } } });
  equal(view.apply(stale).reason, "stale");
  const journal = doc.log();
  send(view, edit("50vw"));
  equal(doc.log(), journal);
  send(view, setValue("size", "dark", 72));
  equal(size().expressions.dark, { css: "50vw", resolved: 72 });
  send(view, edit("calc(1rem + 8px)"));
  equal(graph.resolveVariable("size", "dark"), 24);
  equal(size().expressions, undefined);
  equal(size().valuesByMode.light, 40);
  send(view, undo);
  equal(size().expressions.dark, { css: "50vw", resolved: 72 });
  equal(size().valuesByMode.dark, 72);
  send(view, edit(""));
  equal(size().expressions, undefined);
  equal(size().valuesByMode.dark, 72);
  doc.close();
});

test("CSS arithmetic binds the token shown under a colliding name after reorder", () => {
  const { graph, variable } = variables();
  variable("other", "FLOAT", "primitives", { base: 32 }, { name: "space" });
  const doc = bindDocument("CSS order", graph);
  const view = doc.attach("writer");
  send(view, { kind: "variableReorder", collectionId: "primitives", variableId: "other", index: 0 });
  const references = new Map(documentVariableValue(graph, "size").cssReferences);
  equal(references.get("--spacing-space"), "32px");
  equal(references.get("--spacing-space-2"), "8px");
  const edit = cssSource => setValue("size", "dark", { cssSource });
  const responsive = "clamp(2px, 4vw, var(--spacing-space))";
  send(view, edit(responsive));
  equal(graph.variables.get("size").expressions.dark.css, responsive);
  send(view, edit("calc(var(--spacing-space) + 4px)"));
  equal(graph.resolveVariable("size", "dark"), 36);
  equal(graph.variables.get("size").expressions, undefined);
  send(view, undo);
  equal(graph.variables.get("size").expressions.dark.css, responsive);
  send(view, redo);
  send(view, setValue("other", "base", 48));
  equal(graph.resolveVariable("size", "dark"), 52);
  doc.close();
});

test("CSS expressions require a writable FLOAT, live mode and storable text", () => {
  const { graph, variable } = variables();
  graph.variableCollections.get("theme").key = "library";
  graph.variables.get("size").key = "library-size";
  variable("deleted", "FLOAT", "primitives", { base: 0 }, { deleted: true });
  const doc = bindDocument("mode CSS refusals", graph);
  const view = doc.attach("writer");
  const edit = setValue("space", "base", { cssSource: "25vw" });
  for (const access of ["read", "move"]) reject(doc.attach(access, access), edit, "forbidden");
  const before = view.snapshot(), journal = doc.log();
  for (const id of ["missing", "deleted"]) reject(view, { ...edit, id }, "unknown-variable");
  reject(view, { ...edit, modeId: "missing" }, "unknown-mode");
  reject(view, { ...edit, id: "size", modeId: "dark" }, "read-only");
  for (const id of ["label", "flag", "curve", "red"]) reject(view, { ...edit, id }, "invalid");
  for (const cssSource of [false, null, "a\0b", "\ud800"]) reject(view, { ...edit, value: { cssSource } }, "invalid");
  equal(view.snapshot(), before);
  equal(doc.log(), journal);
  doc.close();
});

test("FLOAT units are reversible token metadata and Auto removes the override", () => {
  const { graph } = variables();
  const doc = bindDocument("units", graph);
  const view = doc.attach("writer");
  const edit = { kind: "variableUnit", variableId: "size", unit: "rem" };
  const before = structuredClone(graph.variables.get("size"));
  const stale = view.request(edit);
  send(view, edit);
  equal(graph.variables.get("size"), { ...before, unit: "rem" });
  equal(view.apply(stale).reason, "stale");
  const journal = doc.log();
  send(view, edit);
  equal(doc.log(), journal);
  send(view, { ...edit, unit: null });
  equal(Object.hasOwn(graph.variables.get("size"), "unit"), false);
  equal(graph.variables.get("size"), before);
  send(view, undo);
  equal(graph.variables.get("size"), { ...before, unit: "rem" });
  send(view, redo);
  equal(graph.variables.get("size"), before);
  doc.close();
});

test("unit edits reject unavailable, non-FLOAT and unsupported inputs", () => {
  const { graph, variable } = variables();
  graph.variableCollections.get("theme").key = "library";
  graph.variables.get("size").key = "library-size";
  variable("deleted", "FLOAT", "primitives", { base: 0 }, { deleted: true });
  const doc = bindDocument("unit refusals", graph);
  const view = doc.attach("writer");
  const edit = { kind: "variableUnit", variableId: "space", unit: "px" };
  for (const access of ["read", "move"]) reject(doc.attach(access, access), edit, "forbidden");
  const before = view.snapshot(), journal = doc.log();
  for (const variableId of ["missing", "deleted"]) reject(view, { ...edit, variableId }, "unknown-variable");
  reject(view, { ...edit, variableId: "size" }, "read-only");
  for (const variableId of ["label", "flag", "curve", "red"]) reject(view, { ...edit, variableId }, "invalid");
  for (const unit of [undefined, "auto", "em", "REM", "", 0, ["px"]]) reject(view, { ...edit, unit }, "invalid");
  send(view, { ...edit, unit: null });
  equal(view.snapshot(), before);
  equal(doc.log(), journal);
  doc.close();
});

test("CSS name edits preserve other code syntax and restore the original snippet on undo", () => {
  const { graph } = variables();
  const variable = graph.variables.get("space");
  const other = { IOS: "Spacing.small", ANDROID: "@dimen/small" };
  variable.codeSyntax = { ...other, WEB: "var(--gap, 8px)" };
  const doc = bindDocument("CSS names", graph);
  const view = doc.attach("writer");
  const edit = { kind: "variableCssName", variableId: "space", cssName: "gap" };
  const before = view.snapshot(), journal = doc.log();
  send(view, edit);
  equal(view.snapshot(), before);
  equal(doc.log(), journal);
  const stale = view.request(edit);
  const syntax = () => graph.variables.get("space").codeSyntax;
  send(view, { ...edit, cssName: "2xl_幅" });
  equal(syntax(), { ...other, WEB: "var(--2xl_幅)" });
  equal(view.apply(stale).reason, "stale");
  send(view, { ...edit, cssName: "" });
  equal(syntax(), other);
  send(view, undo);
  equal(syntax(), { ...other, WEB: "var(--2xl_幅)" });
  send(view, undo);
  equal(syntax(), { ...other, WEB: "var(--gap, 8px)" });
  send(view, redo);
  send(view, redo);
  equal(syntax(), other);
  doc.close();
});

test("CSS names reject invalid identifiers and unavailable targets without editing", () => {
  const { graph, variable } = variables();
  graph.variableCollections.get("theme").key = "library";
  graph.variables.get("size").key = "library-size";
  graph.variables.get("space").codeSyntax = { WEB: "text-small" };
  variable("deleted", "FLOAT", "primitives", { base: 0 }, { deleted: true });
  const doc = bindDocument("CSS name refusals", graph);
  const view = doc.attach("writer");
  const edit = { kind: "variableCssName", variableId: "space", cssName: "gap" };
  for (const access of ["read", "move"]) reject(doc.attach(access, access), edit, "forbidden");
  const before = view.snapshot(), journal = doc.log();
  for (const variableId of ["missing", "deleted"]) reject(view, { ...edit, variableId }, "unknown-variable");
  reject(view, { ...edit, variableId: "size" }, "read-only");
  for (const cssName of [undefined, null, 1, [], "--x", "var(--x)", "-x", "a b", "a;b", "a:b", "a}", "a\0b", "a\uD800"])
    reject(view, { ...edit, cssName }, "invalid");
  send(view, { ...edit, cssName: "" });
  equal(graph.variables.get("space").codeSyntax, { WEB: "text-small" });
  equal(view.snapshot(), before);
  equal(doc.log(), journal);
  doc.close();
});

test("variable description refuses invalid edits and unavailable targets", () => {
  const { graph, variable } = variables();
  graph.variableCollections.get("theme").key = "library";
  graph.variables.get("size").key = "library-size";
  variable("deleted", "FLOAT", "primitives", { base: 0 }, { deleted: true });
  const doc = bindDocument("variable description refusals", graph);
  const view = doc.attach("writer");
  const edit = { kind: "variableDescription", variableId: "space", description: "New description" };
  for (const access of ["read", "move"]) reject(doc.attach(access, access), edit, "forbidden");
  const before = view.snapshot(), journal = doc.log();
  for (const variableId of ["missing", "deleted"]) reject(view, { ...edit, variableId }, "unknown-variable");
  reject(view, { ...edit, variableId: "size" }, "read-only");
  for (const description of [undefined, null, 1, "a\0b", "\uD800"])
    reject(view, { ...edit, description }, "invalid");
  equal(view.snapshot(), before);
  equal(doc.log(), journal);
  send(view, { ...edit, variableId: "accent", description: "  " });
  equal(graph.variables.get("accent").description, "  ");
  doc.close();
});

test("variable publishing visibility matches Core history without text measurement", () => {
  const port = variables(), reference = variables();
  for (const { graph, leaf, page } of [port, reference]) {
    graph.updateNode(leaf, { boundVariables: { width: "space" } });
    graph.createNode("TEXT", page, { text: "Autosized", textAutoResize: "WIDTH_AND_HEIGHT" });
  }
  const core = createEditor({ graph: reference.graph });
  const doc = bindDocument("variable publishing visibility", port.graph);
  const view = doc.attach("writer");
  send(view, select(port.leaf));
  const edit = { kind: "variablePublishingVisibility", variableId: "space", hiddenFromPublishing: true };
  const check = () => {
    equal([...port.graph.variables], [...reference.graph.variables]);
    const { undo, redo, selection } = view.snapshot();
    equal([undo, redo, selection], [core.undo.undoLabel, core.undo.redoLabel, [port.leaf]]);
    equal(port.graph.getNode(port.leaf).boundVariables, reference.graph.getNode(reference.leaf).boundVariables);
    equal(view.resolveVariable(port.leaf, "space").value, 8);
    equal(layerVariableValues(port.graph, port.graph.getNode(port.leaf))[0].hiddenFromPublishing,
      reference.graph.variables.get("space").hiddenFromPublishing);
  };
  const stale = view.request({ ...edit, hiddenFromPublishing: false });
  for (const hiddenFromPublishing of [true, false]) {
    send(view, { ...edit, hiddenFromPublishing });
    core.updateVariableToken("space", { hiddenFromPublishing });
    check();
    const before = view.snapshot(), journal = doc.log();
    send(view, { ...edit, hiddenFromPublishing });
    equal(view.snapshot(), before);
    equal(doc.log(), journal);
  }
  equal(view.apply(stale).reason, "stale");
  for (const action of [undo, undo, redo, redo]) {
    send(view, action);
    core.undo[action.kind]();
    check();
  }
  doc.close();
});

test("variable publishing visibility refuses invalid edits and unavailable targets", () => {
  const { graph, variable } = variables();
  graph.variableCollections.get("theme").key = "library";
  graph.variables.get("size").key = "library-size";
  variable("deleted", "FLOAT", "primitives", { base: 0 }, { deleted: true });
  variable("keyed", "FLOAT", "primitives", { base: 0 }, { key: "library-copy" });
  const doc = bindDocument("variable publishing visibility refusals", graph);
  const view = doc.attach("writer");
  const edit = { kind: "variablePublishingVisibility", variableId: "space", hiddenFromPublishing: true };
  for (const access of ["read", "move"]) reject(doc.attach(access, access), edit, "forbidden");
  const before = view.snapshot(), journal = doc.log();
  for (const variableId of ["missing", "deleted"]) reject(view, { ...edit, variableId }, "unknown-variable");
  for (const variableId of ["size", "keyed"]) reject(view, { ...edit, variableId }, "read-only");
  for (const hiddenFromPublishing of [undefined, null, 1, "true", [], {}])
    reject(view, { ...edit, hiddenFromPublishing }, "invalid");
  equal(view.snapshot(), before);
  equal(doc.log(), journal);
  send(view, { ...edit, variableId: "accent" });
  equal(graph.variables.get("accent").hiddenFromPublishing, true);
  doc.close();
});

test("variable scopes match Core history without text measurement", () => {
  const port = variables(), reference = variables();
  for (const { graph, leaf, page } of [port, reference]) {
    graph.variables.get("space").scopes = ["ALL_SCOPES"];
    graph.updateNode(leaf, { boundVariables: { width: "space" } });
    graph.createNode("TEXT", page, { text: "Autosized", textAutoResize: "WIDTH_AND_HEIGHT" });
  }
  const core = createEditor({ graph: reference.graph });
  const doc = bindDocument("variable scopes", port.graph);
  const view = doc.attach("writer");
  send(view, select(port.leaf));
  const intent = { kind: "variableScope", variableId: "space", scope: "GAP", checked: false };
  const stale = view.request(intent);
  const check = () => {
    const expected = reference.graph.variables.get("space");
    const node = port.graph.getNode(port.leaf);
    equal(port.graph.variables.get("space"), expected);
    equal(layerVariableValues(port.graph, node)[0].scopes, expected.scopes ?? []);
    equal(node.boundVariables, { width: "space" });
    equal(view.resolveVariable(port.leaf, "space").value, 8);
    const { undo, redo, selection } = view.snapshot();
    equal([undo, redo, selection], [core.undo.undoLabel, core.undo.redoLabel, [port.leaf]]);
  };
  for (const [scope, checked, scopes] of [
    ["GAP", false, ["ALL_SCOPES"]], ["GAP", true, ["GAP"]], ["WIDTH_HEIGHT", true, ["GAP", "WIDTH_HEIGHT"]],
    ["GAP", false, ["WIDTH_HEIGHT"]], ["WIDTH_HEIGHT", false, undefined],
  ]) {
    const edit = { ...intent, scope, checked };
    send(view, edit);
    if (scopes?.[0] !== "ALL_SCOPES") core.updateVariableToken("space", { scopes });
    check();
    const before = view.snapshot(), journal = doc.log();
    send(view, edit);
    equal(view.snapshot(), before);
    equal(doc.log(), journal);
  }
  equal(view.apply(stale).reason, "stale");
  for (const action of [undo, undo, undo, undo, redo, redo, redo, redo]) {
    send(view, action);
    core.undo[action.kind]();
    check();
  }
  doc.close();
});

test("variable scopes refuse invalid edits and unavailable targets", () => {
  const { graph, variable } = variables();
  graph.variableCollections.get("theme").key = "library";
  graph.variables.get("size").key = "library-size";
  variable("deleted-scope", "FLOAT", "primitives", { base: 0 }, { deleted: true });
  variable("no-scope", "BOOLEAN", "primitives", { base: false });
  const doc = bindDocument("variable scope refusals", graph);
  const view = doc.attach("writer");
  const edit = { kind: "variableScope", variableId: "space", scope: "GAP", checked: true };
  for (const access of ["read", "move"]) reject(doc.attach(access, access), edit, "forbidden");
  const before = view.snapshot(), journal = doc.log();
  for (const variableId of ["missing", "deleted-scope"]) reject(view, { ...edit, variableId }, "unknown-variable");
  reject(view, { ...edit, variableId: "size" }, "read-only");
  for (const scope of [undefined, null, 1, ["GAP"], {}, "ALL_SCOPES", "STROKE", "OTHER"])
    reject(view, { ...edit, scope }, "invalid");
  for (const checked of [undefined, null, 1, "true", [], {}]) reject(view, { ...edit, checked }, "invalid");
  reject(view, { ...edit, variableId: "no-scope" }, "invalid");
  equal(view.snapshot(), before);
  equal(doc.log(), journal);
  send(view, { ...edit, variableId: "accent", scope: "STROKE" });
  equal(graph.variables.get("accent").scopes, ["STROKE"]);
  doc.close();
});

test("variable rename journal remaps a newly added variable ID", () => {
  const { graph } = variables(ids(4800));
  const doc = bindDocument("rename created variable", graph);
  const view = doc.attach("writer");
  const { created: variableId } = send(view, { kind: "variableAdd", collectionId: "primitives", type: "FLOAT" });
  send(view, { kind: "variableRename", variableId, name: "Spacing" });
  const copy = variables(ids(4900)).graph;
  const playback = replay("replay renamed variable", doc.log(), undefined, copy);
  const renamed = copy.variableCollections.get("primitives").variableIds.at(-1);
  equal(renamed === variableId, false);
  equal(copy.variables.get(renamed).name, "Spacing");
  const writer = playback.views.get("writer");
  equal(writer.snapshot().revision, view.snapshot().revision);
  send(writer, undo);
  equal(copy.variables.get(renamed).name, "New number");
  send(writer, redo);
  equal(copy.variables.get(renamed).name, "Spacing");
  playback.session.close();
  doc.close();
});

test("duplicate variable matches Core records and history without measuring or changing layout", () => {
  const port = variables(), reference = variables();
  for (const { graph, leaf, page, red } of [port, reference]) {
    Object.assign(graph.variables.get("accent"), {
      name: "Colors/Accent", description: "Theme accent", hiddenFromPublishing: true,
      codeSyntax: { WEB: "var(--accent)" },
    });
    graph.updateNode(leaf, { width: 17, fills: [{ type: "SOLID", visible: true, opacity: 1, color: red }],
      boundVariables: { width: "size", "fills/0/color": "accent" } });
    graph.createNode("TEXT", page, { text: "Autosized", textAutoResize: "WIDTH_AND_HEIGHT" });
  }
  const source = createEditor({ graph: reference.graph });
  const doc = bindDocument("duplicate variable", port.graph);
  const view = doc.attach("writer");
  send(view, select(port.leaf));
  const original = structuredClone(port.graph.variables.get("accent"));
  const node = port.graph.getNode(port.leaf);
  const bounds = [node.width, node.height, structuredClone(node.boundVariables)];
  const intent = { kind: "variableDuplicate", variableId: original.id, name: "  Colors/Accent copy  " };
  const { created } = send(view, intent);
  equal(created, source.duplicateVariable(original.id, intent.name.trim()));
  equal(typeof created === "string" && created !== original.id, true);
  const check = (copied) => {
    equal([...port.graph.variables], [...reference.graph.variables]);
    equal(port.graph.variables.get(original.id), original);
    equal(port.graph.variableCollections.get("theme").variableIds, copied ? ["accent", created, "size"] : ["accent", "size"]);
    equal(port.graph.variableCollections.get("theme"), reference.graph.variableCollections.get("theme"));
    const { undo, redo, selection } = view.snapshot();
    equal([undo, redo, selection], [source.undo.undoLabel, source.undo.redoLabel, [port.leaf]]);
    const current = port.graph.getNode(port.leaf);
    equal([current.width, current.height, current.boundVariables], bounds);
    equal([current.width, current.height],
      [reference.graph.getNode(reference.leaf).width, reference.graph.getNode(reference.leaf).height]);
    const copy = port.graph.variables.get(created);
    equal(copy, copied ? { ...original, id: created, name: intent.name.trim() } : undefined);
    if (copied) equal(copy.valuesByMode.light === port.graph.variables.get(original.id).valuesByMode.light, false);
  };
  equal(view.snapshot().undo, "Duplicate variable");
  check(true);
  send(view, undo);
  source.undo.undo();
  check(false);
  send(view, redo);
  source.undo.redo();
  check(true);
  doc.close();
});

test("duplicate variable refuses unavailable and library targets, restricted views and invalid names", () => {
  const { graph, variable } = variables();
  graph.variableCollections.get("theme").key = "library";
  graph.variables.get("size").key = "library-size";
  variable("deleted", "FLOAT", "primitives", { base: 0 }, { deleted: true });
  graph.addCollection({ id: "removed", deleted: true, variableIds: [], modes: [], defaultModeId: "" });
  variable("hidden", "FLOAT", "removed", {});
  graph.variables.get("label").collectionId = "missing-collection";
  const doc = bindDocument("duplicate variable refusals", graph);
  const view = doc.attach("writer");
  const restricted = ["read", "move"].map(access => doc.attach(access, access));
  const intent = { kind: "variableDuplicate", variableId: "space", name: "Gap copy" };
  const before = view.snapshot(), journal = doc.log();
  const records = structuredClone([...graph.variables]), collections = structuredClone([...graph.variableCollections]);
  for (const restrictedView of restricted) reject(restrictedView, intent, "forbidden");
  for (const variableId of [undefined, "missing", "deleted", "hidden", "label"])
    reject(view, { ...intent, variableId }, "unknown-variable");
  for (const variableId of ["accent", "size"]) reject(view, { ...intent, variableId }, "read-only");
  for (const name of [undefined, null, 1, "", "  ", "a\0b", "\uD800"])
    reject(view, { ...intent, name }, "invalid");
  equal(view.snapshot(), before);
  equal(doc.log(), journal);
  equal([...graph.variables], records);
  equal([...graph.variableCollections], collections);
  doc.close();
});

test("variable duplication journal remaps both the source and the copy", () => {
  const { graph } = variables(ids(4800));
  const doc = bindDocument("duplicate created variable", graph);
  const view = doc.attach("writer");
  const { created: original } = send(view, { kind: "variableAdd", collectionId: "primitives", type: "FLOAT", value: 24 });
  const { created: duplicate } = send(view, { kind: "variableDuplicate", variableId: original, name: "Copy" });
  send(view, { kind: "variableRename", variableId: duplicate, name: "New copy" });
  const copy = variables(ids(4900)).graph;
  const playback = replay("replay duplicated variable", doc.log(), undefined, copy);
  const [replayedOriginal, replayedDuplicate] = copy.variableCollections.get("primitives").variableIds.slice(-2);
  equal([replayedOriginal === original, replayedDuplicate === duplicate], [false, false]);
  equal([copy.variables.get(replayedOriginal).name, copy.variables.get(replayedDuplicate).name], ["New number", "New copy"]);
  equal(copy.variables.get(replayedDuplicate).valuesByMode, { base: 24 });
  const writer = playback.views.get("writer");
  equal(writer.snapshot().revision, view.snapshot().revision);
  send(writer, undo);
  equal(copy.variables.get(replayedDuplicate).name, "Copy");
  send(writer, undo);
  equal(copy.variables.has(replayedDuplicate), false);
  send(writer, redo);
  equal(copy.variables.get(replayedDuplicate).name, "Copy");
  playback.session.close();
  doc.close();
});

test("reorder variable matches Core order and history without measuring or changing layout", () => {
  const port = variables(), reference = variables();
  for (const { graph, variable, page, leaf, red } of [port, reference]) {
    variable("gap", "FLOAT", "theme", { light: { aliasId: "space" }, dark: 16 });
    graph.updateNode(leaf, { width: 17, variableModes: { theme: "dark" },
      fills: [{ type: "SOLID", visible: true, opacity: 1, color: red }],
      boundVariables: { width: "gap", "fills/0/color": "accent" } });
    graph.createNode("TEXT", page, { text: "Autosized", textAutoResize: "WIDTH_AND_HEIGHT" });
  }
  const source = createEditor({ graph: reference.graph });
  const doc = bindDocument("reorder variable", port.graph);
  const view = doc.attach("writer");
  send(view, select(port.leaf));
  const before = ["accent", "size", "gap"], moved = ["gap", "accent", "size"];
  const layout = ({ graph, leaf }) => {
    const { x, y, width, height, fills, boundVariables, variableModes } = graph.getNode(leaf);
    return [x, y, width, height, fills, boundVariables, variableModes];
  };
  const original = structuredClone(layout(port));
  const records = structuredClone([...port.graph.variables]);
  const intent = { kind: "variableReorder", collectionId: "theme", variableId: "gap", index: 0 };
  const check = order => {
    equal(port.graph.variableCollections.get("theme").variableIds, order);
    equal([...port.graph.variableCollections], [...reference.graph.variableCollections]);
    equal([...port.graph.variables], records);
    equal(layout(port), original);
    equal(layout(port), layout(reference));
    equal(view.resolveVariable(port.leaf, "gap").value, 16);
    equal(view.resolveVariable(port.leaf, "accent").value, port.blue);
    const { undo, redo, selection } = view.snapshot();
    equal([undo, redo, selection], [source.undo.undoLabel, source.undo.redoLabel, [port.leaf]]);
  };
  send(view, intent);
  source.setVariableOrder(intent.collectionId, moved);
  check(moved);
  equal(view.snapshot().undo, "Reorder variables");
  send(view, { ...intent, index: 500 });
  source.setVariableOrder(intent.collectionId, before);
  check(before);
  for (const [command, method, order] of [
    [undo, "undo", moved], [undo, "undo", before], [redo, "redo", moved], [redo, "redo", before],
  ]) {
    send(view, command);
    source.undo[method]();
    check(order);
  }
  doc.close();
});

test("variable reorder refuses unavailable, cross-collection and library targets and ignores unchanged positions", () => {
  const { graph, variable } = variables();
  graph.variableCollections.get("theme").key = "library";
  graph.variables.get("size").key = "library-size";
  variable("deleted", "FLOAT", "primitives", { base: 0 }, { deleted: true });
  graph.addCollection({ id: "removed", name: "Removed", deleted: true, variableIds: [], modes: [], defaultModeId: "" });
  graph.addCollection({ id: "empty", name: "Empty", variableIds: [], modes: [], defaultModeId: "" });
  variable("unlisted", "FLOAT", "primitives", { base: 0 });
  graph.variableCollections.get("primitives").variableIds.pop();
  graph.variables.get("label").collectionId = "missing-collection";
  const doc = bindDocument("reorder variable refusals", graph);
  const view = doc.attach("writer");
  const intent = { kind: "variableReorder", collectionId: "primitives", variableId: "space", index: 0 };
  const restricted = ["read", "move"].map(access => doc.attach(access, access));
  const before = view.snapshot(), journal = doc.log();
  const records = structuredClone([...graph.variables]), collections = structuredClone([...graph.variableCollections]);
  for (const reader of restricted) reject(reader, intent, "forbidden");
  for (const collectionId of [undefined, "missing-collection", "removed"])
    reject(view, { ...intent, collectionId }, "unknown-collection");
  reject(view, { ...intent, collectionId: "empty" }, "unknown-variable");
  for (const variableId of [undefined, "missing", "deleted", "size", "label", "unlisted"])
    reject(view, { ...intent, variableId }, "unknown-variable");
  for (const variableId of ["accent", "size"])
    reject(view, { ...intent, collectionId: "theme", variableId }, "read-only");
  for (const index of [undefined, null, "0", -1, 0.5, Number.MAX_SAFE_INTEGER + 1])
    reject(view, { ...intent, index }, "invalid");
  send(view, { ...intent, index: 2 });
  send(view, { ...intent, variableId: "curve", index: 500 });
  equal(view.snapshot(), before);
  equal(doc.log(), journal);
  equal([...graph.variables], records);
  equal([...graph.variableCollections], collections);
  doc.close();
});

test("variable reorder can swap slots without shifting hidden variables", () => {
  const { graph } = variables();
  const doc = bindDocument("swap variables", graph);
  const view = doc.attach("writer");
  const order = () => graph.variableCollections.get("primitives").variableIds;
  const initial = [...order()];
  const intent = { kind: "variableReorder", collectionId: "primitives", variableId: "flag", index: 1, swap: true };
  for (const invalid of [{ swap: "true" }, { index: initial.length }])
    reject(view, { ...intent, ...invalid }, "invalid");
  send(view, { ...intent, index: 4 });
  equal(view.snapshot().revision, 0);
  send(view, intent);
  const moved = ["red", "flag", "space", "label", "blue", "curve"];
  equal(order(), moved);
  equal(view.snapshot().undo, "Reorder variables");
  send(view, undo);
  equal(order(), initial);
  send(view, redo);
  equal(order(), moved);
  doc.close();
});

test("variable reorder journal remaps newly created collection and variable IDs", () => {
  const { graph } = variables(ids(4800));
  const doc = bindDocument("reorder created variables", graph);
  const view = doc.attach("writer");
  const { created: collectionId } = send(view, { kind: "variableCollectionAdd", name: "New collection" });
  const add = { kind: "variableAdd", collectionId, type: "FLOAT" };
  const { created: first } = send(view, { ...add, name: "First" });
  const { created: second } = send(view, { ...add, name: "Second" });
  send(view, { kind: "variableReorder", collectionId, variableId: second, index: 0 });
  const copy = variables(ids(4900)).graph;
  const playback = replay("replay reordered variables", doc.log(), undefined, copy);
  const collection = [...copy.variableCollections.values()].find(({ name }) => name === "New collection");
  const order = () => copy.variableCollections.get(collection.id).variableIds;
  const [replayedSecond, replayedFirst] = order();
  equal([collection.id === collectionId, replayedFirst === first, replayedSecond === second], [false, false, false]);
  equal(order().map(id => copy.variables.get(id).name), ["Second", "First"]);
  const writer = playback.views.get("writer");
  equal(writer.snapshot().revision, view.snapshot().revision);
  send(writer, undo);
  equal(order(), [replayedFirst, replayedSecond]);
  send(writer, redo);
  equal(order(), [replayedSecond, replayedFirst]);
  playback.session.close();
  doc.close();
});

test("variable group moves validate the whole batch and preserve exact leaf names", () => {
  const { graph, variable } = variables();
  graph.variableCollections.get("theme").key = "library";
  graph.variables.get("size").key = "library-size";
  graph.variables.get("accent").name = "Old/  Accent ";
  variable("trailing", "FLOAT", "primitives", { base: 24 }, { name: "Old/" });
  const doc = bindDocument("variable group refusals", graph);
  const view = doc.attach("writer");
  const intent = { kind: "variableMoveToGroup", variableIds: ["accent", "trailing", "accent"], group: " / Brand // Primary / " };
  const reader = doc.attach("reader", "read");
  const before = view.snapshot(), journal = doc.log();
  const records = structuredClone([...graph.variables]);
  reject(reader, intent, "forbidden");
  for (const variableIds of [undefined, null, "accent", []])
    reject(view, { ...intent, variableIds }, "invalid");
  for (const group of [undefined, null, 1, "A\0B"])
    reject(view, { ...intent, group }, "invalid");
  reject(view, { ...intent, variableIds: ["accent", "missing"] }, "unknown-variable");
  reject(view, { ...intent, variableIds: ["accent", "size"] }, "read-only");
  equal(view.snapshot(), before);
  equal(doc.log(), journal);
  equal([...graph.variables], records);
  send(view, intent);
  const names = () => intent.variableIds.map(id => graph.variables.get(id).name);
  equal(names(), ["Brand/Primary/  Accent ", "Brand/Primary/", "Brand/Primary/  Accent "]);
  equal(view.snapshot().revision, before.revision + 1);
  equal(view.snapshot().undo, "Move variables to group");
  const moved = view.snapshot(), movedJournal = doc.log();
  send(view, { ...intent, group: "Brand/Primary" });
  equal(view.snapshot(), moved);
  equal(doc.log(), movedJournal);
  send(view, { ...intent, group: " / / " });
  equal(names(), ["  Accent ", "", "  Accent "]);
  send(view, undo);
  equal(names(), ["Brand/Primary/  Accent ", "Brand/Primary/", "Brand/Primary/  Accent "]);
  send(view, undo);
  equal([...graph.variables], records);
  send(view, redo);
  equal(names(), ["Brand/Primary/  Accent ", "Brand/Primary/", "Brand/Primary/  Accent "]);
  send(view, redo);
  equal(names(), ["  Accent ", "", "  Accent "]);
  doc.close();
});

test("variable group move journal remaps newly added variable IDs", () => {
  const { graph } = variables(ids(4800));
  const doc = bindDocument("group created variables", graph);
  const view = doc.attach("writer");
  const add = { kind: "variableAdd", collectionId: "primitives", type: "FLOAT" };
  const { created: first } = send(view, { ...add, name: "Old/First" });
  const { created: second } = send(view, { ...add, name: "Second" });
  send(view, { kind: "variableMoveToGroup", variableIds: [first, second], group: "Brand" });
  const copy = variables(ids(4900)).graph;
  const playback = replay("replay grouped variables", doc.log(), undefined, copy);
  const [replayedFirst, replayedSecond] = copy.variableCollections.get("primitives").variableIds.slice(-2);
  equal([replayedFirst === first, replayedSecond === second], [false, false]);
  const names = () => [replayedFirst, replayedSecond].map(id => copy.variables.get(id).name);
  equal(names(), ["Brand/First", "Brand/Second"]);
  const writer = playback.views.get("writer");
  equal(writer.snapshot().revision, view.snapshot().revision);
  send(writer, undo);
  equal(names(), ["Old/First", "Second"]);
  send(writer, redo);
  equal(names(), ["Brand/First", "Brand/Second"]);
  playback.session.close();
  doc.close();
});

test("remove variable matches Core records, layout and history", () => {
  const port = variables(), reference = variables();
  for (const { graph, leaf, page, variable } of [port, reference]) {
    variable("double", "FLOAT", "primitives", { base: { expression: "FORMULA", type: "FLOAT",
      value: { operator: "multiply", operands: [{ aliasId: "space" }, 2] } } });
    graph.variables.get("size").valuesByMode.light = { aliasId: "double" };
    graph.updateNode(leaf, { width: 17, boundVariables: { width: "size" } });
    graph.createNode("TEXT", page, { text: "Autosized", textAutoResize: "WIDTH_AND_HEIGHT" });
  }
  const source = createEditor({ graph: reference.graph });
  const doc = bindDocument("remove variable", port.graph);
  const view = doc.attach("writer");
  send(view, select(port.leaf));
  const intent = { kind: "variableRemove", variableId: "space" };
  const order = [...port.graph.variableCollections.get("primitives").variableIds];
  const check = (deleted) => {
    equal([...port.graph.variables], [...reference.graph.variables]);
    equal(port.graph.variableCollections.get("primitives"), reference.graph.variableCollections.get("primitives"));
    equal(port.graph.variableCollections.get("primitives").variableIds,
      deleted ? order.filter(id => id !== "space") : order);
    equal(!!port.graph.variables.get("space").deleted, deleted);
    const { undo, redo, selection } = view.snapshot();
    equal([undo, redo, selection], [source.undo.undoLabel, source.undo.redoLabel, [port.leaf]]);
    const node = port.graph.getNode(port.leaf);
    equal(node.width, reference.graph.getNode(reference.leaf).width);
    equal([node.boundVariables, view.resolveVariable(port.leaf, "size").value], [{ width: "size" }, 16]);
  };
  const apply = (intent, core) => withTextMeasurer(node => ({ width: node.width, height: node.height }), () => {
    send(view, intent);
    core();
  });
  reject(view, intent, "unmeasured-text");
  apply(intent, () => source.removeVariable("space"));
  equal(view.snapshot().undo, "Remove variable");
  equal(port.graph.getNode(port.leaf).width, 16);
  check(true);
  apply(undo, () => source.undo.undo());
  check(false);
  apply(redo, () => source.undo.redo());
  check(true);
  doc.close();
});

test("remove variable refuses unavailable or locked targets without changing history", () => {
  const { graph, variable } = variables();
  graph.variableCollections.get("theme").key = "library";
  graph.variables.get("size").key = "library-size";
  variable("deleted", "FLOAT", "primitives", { base: 0 }, { deleted: true });
  graph.addCollection({ id: "removed", deleted: true, variableIds: [], modes: [], defaultModeId: "" });
  variable("hidden", "FLOAT", "removed", {});
  const doc = bindDocument("remove variable refusals", graph);
  const view = doc.attach("writer");
  const restricted = ["read", "move"].map(access => doc.attach(access, access));
  const intent = { kind: "variableRemove", variableId: "accent" };
  const before = view.snapshot(), journal = doc.log(), records = structuredClone([...graph.variables]);
  for (const restrictedView of restricted) reject(restrictedView, intent, "forbidden");
  for (const variableId of [undefined, "missing", "deleted", "hidden"])
    reject(view, { ...intent, variableId }, "unknown-variable");
  reject(view, { ...intent, variableId: "size" }, "read-only");
  equal(view.snapshot(), before);
  equal([...graph.variables], records);
  equal(doc.log(), journal);
  send(view, intent);
  equal(graph.variables.get("accent").deleted, true);
  const removed = view.snapshot(), removedLog = doc.log();
  reject(view, intent, "unknown-variable");
  equal(view.snapshot(), removed);
  equal(doc.log(), removedLog);
  doc.close();
});

test("variable remove journal remaps a newly added variable ID", () => {
  const { graph } = variables(ids(4800));
  const doc = bindDocument("remove created variable", graph);
  const view = doc.attach("writer");
  const { created: variableId } = send(view, { kind: "variableAdd", collectionId: "primitives", type: "FLOAT" });
  send(view, { kind: "variableRemove", variableId });
  const copy = variables(ids(4900)).graph;
  const playback = replay("replay removed variable", doc.log(), undefined, copy);
  const removed = [...copy.variables.values()].filter(variable => variable.deleted);
  equal(removed.length, 1);
  equal(removed[0].id === variableId, false);
  equal(copy.variableCollections.get("primitives").variableIds.includes(removed[0].id), false);
  playback.session.close();
  doc.close();
});

const setBinding = (id, field, variableId) => ({ kind: "variableBinding", id, field, variableId });
const bindRange = (id, start, end, field, variableId) => ({ ...setBinding(id, field, variableId), start, end });
const shadow = { type: "DROP_SHADOW", visible: true, color: { r: 0, g: 0, b: 0, a: 0.25 },
  offset: { x: 0, y: 2 }, radius: 4, spread: 0, blendMode: "NORMAL" };
const paint = { type: "SOLID", visible: true, opacity: 1, color: { r: 0, g: 1, b: 0, a: 1 } };
const measured = (run) => withTextMeasurer(node => ({ width: node.width, height: node.height }), run);
function bindable() {
  const fixture = variables();
  const { graph, page, leaf } = fixture;
  graph.updateNode(leaf, { fills: [paint], strokes: [{ ...paint, weight: 1, align: "INSIDE" }],
    effects: [shadow, { type: "LAYER_BLUR", visible: true, radius: 2 }] });
  const label = graph.createNode("TEXT", page, { text: "Sample", textAutoResize: "NONE" }).id;
  return { ...fixture, label };
}

test("variable bindings match Core through undo and redo", () => {
  const port = bindable(), reference = bindable();
  const source = createEditor({ graph: reference.graph });
  const doc = bindDocument("bindings", port.graph);
  const view = doc.attach("writer");
  const state = (graph) => [port.leaf, port.label, port.inner, port.page].map(id => {
    const node = graph.getNode(id);
    return structuredClone(Object.fromEntries(["boundVariables", "variableBindingScales", "width", "height",
      "opacity", "visible", "text", "fontSize", "fills", "strokes", "effects", "cornerRadius",
      "independentCorners", "topLeftRadius", "primaryAxisSizing", "counterAxisSizing"].map(key => [key, node[key]])));
  });
  const check = () => {
    const actual = state(port.graph), expected = state(reference.graph);
    if (!isEqual(actual, expected)) equal(actual, expected);
    equal([view.snapshot().undo, view.snapshot().redo], [source.undo.undoLabel, source.undo.redoLabel]);
  };
  let edits = 0;
  const both = (id, field, variableId) => {
    measured(() => {
      send(view, setBinding(id, field, variableId));
      if (variableId === null) source.unbindVariable(id, field);
      else source.bindVariable(id, field, variableId);
    });
    check();
    edits++;
  };
  const { leaf, label } = port;
  for (const field of ["width", "height", "opacity", "topLeftRadius", "effects/0/radius", "effects/1/radius"])
    both(leaf, field, "size");
  for (const field of ["fills/0/color", "strokes/0/color", "effects/0/color"]) both(leaf, field, "accent");
  both(leaf, "visible", "flag");
  both(leaf, "cornerRadius", "space");
  both(label, "text", "label");
  both(label, "fontSize", "space");
  both(label, "visible", "label");
  both(label, "text", "size");
  both(leaf, "width", "space");
  equal(port.graph.getNode(leaf).width, 8);
  equal(port.graph.getNode(label).text, "40");
  both(leaf, "width", null);
  equal(port.graph.getNode(leaf).width, 8);
  both(leaf, "fills/0/color", null);
  for (let i = 0; i < edits; i++) {
    measured(() => { send(view, undo); source.undo.undo(); });
    check();
  }
  equal(view.snapshot().dirty, false);
  for (let i = 0; i < edits; i++) {
    measured(() => { send(view, redo); source.undo.redo(); });
    check();
  }
  doc.close();
});

test("variable bindings refuse unfit targets and keep detaching possible", () => {
  const { graph, leaf, label, page, variable } = bindable();
  variable("gone", "FLOAT", "primitives", { base: 1 });
  const other = graph.addPage("other").id;
  const elsewhere = graph.createNode("RECTANGLE", other).id;
  const doc = bindDocument("binding refusals", graph);
  const view = doc.attach("writer"), mover = doc.attach("mover", "move"), reader = doc.attach("reader", "read");
  const before = view.snapshot();
  for (const access of [reader, mover]) reject(access, setBinding(leaf, "width", "size"), "forbidden");
  for (const id of ["missing", elsewhere]) reject(view, setBinding(id, "width", "size"), "unknown-layer");
  for (const field of [undefined, "name", "fills", "fills/1/color", "strokes/1/color", "effects/2/radius",
    "effects/1/color", "effects/1/offsetX", "fontStyle"])
    reject(view, setBinding(leaf, field, "size"), "unknown-field");
  reject(view, setBinding(leaf, "name", null), "unknown-field");
  for (const [id, field, variableId] of [[leaf, "width", "accent"], [leaf, "fills/0/color", "size"],
    [leaf, "effects/0/radius", "accent"], [leaf, "effects/0/color", "size"], [leaf, "visible", "size"],
    [label, "text", "flag"], [label, "fontFamily", "size"]])
    reject(view, setBinding(id, field, variableId), "type");
  for (const variableId of ["missing", undefined])
    reject(view, setBinding(leaf, "width", variableId), "unknown-variable");
  graph.variables.get("gone").deleted = true;
  reject(view, setBinding(leaf, "width", "gone"), "unknown-variable");
  send(view, setBinding(leaf, "width", null));
  send(view, setBinding(page, "width", null));
  equal(view.snapshot(), before);
  send(view, setBinding(leaf, "fills/0/color", "accent"));
  send(view, setBinding(leaf, "width", "size"));
  const { revision } = view.snapshot();
  send(view, setBinding(leaf, "width", "size"));
  equal(view.snapshot().revision, revision);
  graph.variables.get("size").deleted = true;
  graph.updateNode(leaf, { fills: [] });
  graph.updateNode(leaf, { boundVariables: { ...graph.getNode(leaf).boundVariables, "fills/0/color": "accent" } });
  send(view, setBinding(leaf, "width", null));
  send(view, setBinding(leaf, "fills/0/color", null));
  equal(graph.getNode(leaf).boundVariables, {});
  doc.close();
});

test("variable bindings refuse to reshape path lettering", () => {
  const { graph, page } = variables();
  const id = graph.createNode("TEXT", page, { text: "Arc", textAutoResize: "NONE" }).id;
  graph.updateNode(id, {
    textPathData: { vectorNetwork: { vertices: [], segments: [], regions: [] }, start: 0, forward: true },
    derivedTextGlyphs: [{ commandsBlob: new Uint8Array(), x: 0, y: 0, fontSize: 14 }],
  });
  const doc = bindDocument("path binding", graph);
  const view = doc.attach("writer");
  const lettering = () => {
    const { text, fontSize, textPathData, derivedTextGlyphs, boundVariables } = graph.getNode(id);
    return structuredClone({ text, fontSize, textPathData, derivedTextGlyphs, boundVariables });
  };
  const before = lettering();
  measured(() => {
    for (const [field, variableId] of [["text", "label"], ["fontSize", "size"], ["fontFamily", "label"],
      ["letterSpacing", "space"], ["lineHeight", "size"]])
      reject(view, setBinding(id, field, variableId), "invalid");
    send(view, setBinding(id, "opacity", "size"));
    send(view, setBinding(id, "opacity", null));
  });
  equal({ ...lettering(), boundVariables: before.boundVariables }, before);
  graph.updateNode(id, { boundVariables: { fontSize: "size" } });
  measured(() => send(view, setBinding(id, "fontSize", null)));
  equal(lettering(), before);
  doc.close();
});

test("variable values and modes cannot erase pre-bound path lettering", () => {
  const results = [];
  for (const kind of ["variableValue", "variableMode"]) {
    const { graph, outer, inner, variable } = variables();
    variable("path-size", "FLOAT", "primitives", { base: { aliasId: "size" } });
    const id = graph.createNode("TEXT", inner, {
      text: "Arc", fontSize: 40, textAutoResize: "NONE", boundVariables: { fontSize: "path-size" },
    }).id;
    graph.updateNode(id, {
      textPathData: { vectorNetwork: { vertices: [], segments: [], regions: [] }, start: 0, forward: true },
      derivedTextGlyphs: [{ commandsBlob: new Uint8Array(), x: 0, y: 0, fontSize: 40 }],
    });
    const doc = bindDocument("path variable", graph);
    const view = doc.attach("writer");
    send(view, create);
    send(view, undo);
    const state = () => {
      const { revision, undo, redo, dirty } = view.snapshot();
      const { fontSize, textPathData, derivedTextGlyphs } = graph.getNode(id);
      return structuredClone({ revision, undo, redo, dirty, fontSize,
        path: !!textPathData, glyphs: derivedTextGlyphs?.length ?? 0,
        value: graph.variables.get("size").valuesByMode.light, modes: graph.getNode(outer).variableModes,
        textPathData, derivedTextGlyphs });
    };
    const before = state();
    const intent = kind === "variableValue" ? setValue("size", "light", 52) : setMode(outer, "dark");
    const reason = measured(() => view.apply(view.request(intent))).reason ?? null;
    results.push({ kind, reason, actual: state(), expected: before });
    doc.close();
  }
  equal(results.map(({ kind, reason, actual }) => ({ kind, reason, ...actual })),
    results.map(({ kind, expected }) => ({ kind, reason: "invalid", ...expected })));
});

test("variable removal refuses a layout refresh that would erase baked path lettering", () => {
  const { graph, page } = variables();
  const id = graph.createNode("TEXT", page, {
    text: "Arc", fontSize: 39, textAutoResize: "NONE", boundVariables: { fontSize: "size" },
  }).id;
  graph.updateNode(id, {
    textPathData: { vectorNetwork: { vertices: [], segments: [], regions: [] }, start: 0, forward: true },
    derivedTextGlyphs: [{ commandsBlob: new Uint8Array(), x: 0, y: 0, fontSize: 39 }],
  });
  const doc = bindDocument("remove variable with baked lettering", graph);
  const view = doc.attach("writer");
  const before = view.snapshot(), node = structuredClone(graph.getNode(id));
  measured(() => reject(view, { kind: "variableRemove", variableId: "size" }, "invalid"));
  equal(view.snapshot(), before);
  equal(graph.getNode(id), node);
  equal(!!graph.variables.get("size").deleted, false);
  doc.close();
});

test("unaffected variable values and modes still apply with path lettering present", () => {
  const { graph, page, outer, leaf } = variables();
  const ordinary = graph.createNode("TEXT", outer, {
    text: "Go", textAutoResize: "NONE", boundVariables: { text: "label" },
  }).id;
  const path = graph.createNode("TEXT", page, {
    text: "Arc", fontSize: 40, textAutoResize: "NONE", boundVariables: { fontSize: "size" },
  }).id;
  graph.updateNode(path, {
    textPathData: { vectorNetwork: { vertices: [], segments: [], regions: [] }, start: 0, forward: true },
    derivedTextGlyphs: [{ commandsBlob: new Uint8Array(), x: 0, y: 0, fontSize: 40 }],
  });
  const { textPathData, derivedTextGlyphs } = graph.getNode(path);
  graph.updateNode(leaf, { boundVariables: { width: "size" } });
  const doc = bindDocument("unaffected path variable", graph);
  const view = doc.attach("writer");
  const initial = view.snapshot();
  measured(() => {
    send(view, setValue("size", "light", 40));
    send(view, setMode(outer, null));
  });
  equal(view.snapshot(), initial);
  measured(() => {
    send(view, setValue("size", "dark", 64));
    send(view, setValue("label", "base", "Stop"));
    send(view, setMode(outer, "dark"));
  });
  equal([view.snapshot().revision, graph.getNode(ordinary).text, graph.getNode(leaf).width,
    graph.getNode(path).textPathData, graph.getNode(path).derivedTextGlyphs],
  [3, "Stop", 64, textPathData, derivedTextGlyphs]);
  doc.close();
});

test("variable bindings and their history require a text measurer", () => {
  const { graph, leaf, label } = bindable();
  graph.updateNode(label, { textAutoResize: "HEIGHT" });
  const doc = bindDocument("binding measurement", graph);
  const view = doc.attach("writer");
  const edit = setBinding(leaf, "width", "size");
  reject(view, edit, "unmeasured-text");
  equal(measured(() => send(view, edit)).revision, 1);
  reject(view, setBinding(leaf, "width", null), "unmeasured-text");
  reject(view, undo, "unmeasured-text");
  equal(measured(() => send(view, undo)).revision, 2);
  reject(view, redo, "unmeasured-text");
  equal(measured(() => send(view, redo)).revision, 3);
  doc.close();
});

const createStyle = (id, styleType, name) => ({ kind: "styleCreate", id, styleType, name });
const applyStyle = (id, styleKind, styleId) => ({ kind: "styleApply", id, styleKind, styleId });
const applyRangeStyle = (id, styleKind, styleId, start, end) =>
  ({ kind: "styleApplyRange", id, styleKind, styleId, start, end });
const updateStyle = (styleId, changes) => ({ kind: "styleUpdate", styleId, ...changes });
const removeStyle = styleId => ({ kind: "styleRemove", styleId });
const bindStyle = (styleId, field, variableId) => ({ kind: "styleBinding", styleId, field, variableId });
const styleNames = { FILL: "createPaintStyle", TEXT: "createTextStyle", EFFECT: "createEffectStyle", GRID: "createGridStyle" };
function styled() {
  const fixture = bindable();
  const { graph, page, leaf, label, outer } = fixture;
  graph.updateNode(leaf, { boundVariables: { "fills/0/color": "accent" } });
  const other = graph.createNode("RECTANGLE", page, { name: "other", strokes: [{ ...paint, weight: 4, align: "OUTSIDE" }] }).id;
  const heading = graph.createNode("TEXT", page, { text: "Title", fontSize: 32, textAutoResize: "NONE" }).id;
  graph.updateNode(outer, { layoutGrids: [{ pattern: "GRID", visible: true, color: { r: 1, g: 0, b: 0, a: 0.1 }, sectionSize: 8 }] });
  return { ...fixture, other, heading, label };
}
// Stands in for Inter being loaded, without font bytes.
function styleTest(name, run) {
  test(name, () => {
    fontManager.isStyleLoaded = family => family === "Inter";
    try {
      run();
    } finally {
      delete fontManager.isStyleLoaded;
    }
  });
}
const styleId = (graph, name) => [...graph.getAllNodes()].find(node => node.sharedStyleType && node.name === name).source.id;
// Everything a style command may touch, with random style IDs replaced by names.
function styleState(graph, fixture) {
  const nodes = [...graph.getAllNodes()];
  const styles = nodes.filter(node => node.sharedStyleType).sort((a, b) => a.name.localeCompare(b.name));
  const state = [...["outer", "leaf", "other", "label", "heading"].map(key => graph.getNode(fixture[key])), ...styles]
    .map(node => Object.fromEntries(["name", "fills", "strokes", "effects", "layoutGrids", "fontSize", "fontFamily",
      "styleRuns", "boundVariables", "fillStyleId", "strokeStyleId", "textStyleId", "effectStyleId", "gridStyleId",
      "sharedStyleType", "internalOnly"].map(key => [key, node[key]])));
  return styles.reduce((json, style) => json.replaceAll(style.source.id, "style:" + style.name), JSON.stringify(state));
}
const layerStyles = [["leaf", "fill", "FILL", "Brand"], ["leaf", "effect", "EFFECT", "Raised"],
  ["outer", "grid", "GRID", "Eight"], ["heading", "text", "TEXT", "Heading"]];
const takers = { fill: "other", effect: "other", grid: "inner", text: "label" };

styleTest("shared styles are created, applied, updated and detached as pinned Core does", () => {
  const port = styled(), reference = styled();
  const source = createEditor({ graph: reference.graph });
  const figma = new FigmaAPI(reference.graph);
  const doc = bindDocument("styles", port.graph);
  const view = doc.attach("writer");
  const same = () => equal(styleState(port.graph, port), styleState(reference.graph, reference));
  const steps = [styleState(port.graph, port)];
  const step = (label) => {
    same();
    equal(view.snapshot().undo, label);
    steps.push(styleState(port.graph, port));
  };
  measured(() => {
    for (const [layer, styleKind, type, name] of layerStyles) {
      const { created } = send(view, createStyle(port[layer], type, ` ${name} `));
      equal(created, styleId(port.graph, name));
      const style = figma[styleNames[type]]();
      style.name = name;
      const from = figma.getNodeById(reference[layer]);
      if (type === "TEXT") Object.assign(style, { fontName: from.fontName, fontSize: from.fontSize });
      else if (type === "FILL") style.paints = from.fills;
      else if (type === "GRID") style.layoutGrids = from.layoutGrids;
      else style.effects = from.effects;
      step(`Create ${{ FILL: "paint", TEXT: "text", EFFECT: "effect", GRID: "grid" }[type]} style`);
      const taker = takers[styleKind];
      for (const target of styleKind === "fill" ? [[taker, "fill"], [taker, "stroke"]] : [[taker, styleKind]]) {
        const [key, kind] = target;
        equal(send(view, applyStyle(port[key], kind, created)).created, undefined);
        const node = reference.graph.getNode(reference[key]);
        source.updateNodeWithUndo(node.id, sharedStylePatch(reference.graph, kind, node, style.id,
          reference.graph.getSharedStyleNode(style.id, type)), `Apply ${kind} style`);
        step(`Apply ${kind} style`);
        equal(port.graph.getNode(port[key])[`${kind}StyleId`], created);
      }
    }
    // Updating a style restyles what uses it, and keeps the variable it takes from the layer.
    port.graph.updateNode(port.leaf, { fills: [{ ...paint, color: port.red }], boundVariables: {} });
    reference.graph.updateNode(reference.leaf, { fills: [{ ...paint, color: reference.red }], boundVariables: {} });
    steps.length = 0;
    steps.push(styleState(port.graph, port));
    send(view, updateStyle(styleId(port.graph, "Brand"), { id: port.leaf, name: "Ink" }));
    const brand = figma.getStyleById(styleId(reference.graph, "Brand"));
    brand.name = "Ink";
    brand.paints = figma.getNodeById(reference.leaf).fills;
    step("Update style");
    for (const key of ["leaf", "other"]) equal(port.graph.getNode(port[key]).fills[0].color, port.red);
    equal(port.graph.getNode(port.other).strokes[0].color, port.red);
    equal(port.graph.getNode(port.other).strokes[0].weight, 4);
    send(view, applyStyle(port.other, "fill", null));
    source.updateNodeWithUndo(reference.other, sharedStyleDetachPatch("fill"), "Detach fill style");
    step("Detach fill style");
    equal(port.graph.getNode(port.other).fills[0].color, port.red);

    const final = styleState(port.graph, port);
    for (let i = steps.length - 2; i >= 0; i--) {
      send(view, undo);
      equal(styleState(port.graph, port), steps[i]);
    }
    while (view.snapshot().redo) send(view, redo);
    equal(styleState(port.graph, port), final);
  });
  doc.close();
});

styleTest("removing shared styles keeps their users' values and is one undo step per style", () => {
  const setup = () => {
    const fixture = styled();
    const { graph, other, label, outer } = fixture;
    const figma = new FigmaAPI(graph);
    const styles = Object.fromEntries(layerStyles.map(([, , type, name]) => {
      const style = figma[styleNames[type]]();
      style.name = name;
      return [type, style];
    }));
    const unused = figma.createPaintStyle();
    unused.name = "Unused";
    graph.updateNode(other, { fillStyleId: styles.FILL.id, strokeStyleId: styles.FILL.id,
      effectStyleId: styles.EFFECT.id, boundVariables: { "fills/0/color": "accent" } });
    graph.updateNode(label, { textStyleId: styles.TEXT.id, styleRuns: [
      { start: 0, length: 1, style: { fontSize: 30, textStyleId: styles.TEXT.id } },
      { start: 1, length: 1, style: { fills: [paint], fillStyleId: styles.FILL.id } },
    ] });
    graph.updateNode(outer, { gridStyleId: styles.GRID.id });
    return { ...fixture, figma, styles: { ...styles, unused } };
  };
  const port = setup(), core = setup();
  const doc = bindDocument("remove styles", port.graph);
  const view = doc.attach("writer");
  const reader = doc.attach("reader", "read"), mover = doc.attach("mover", "move");
  for (const [i, type] of ["FILL", "TEXT", "EFFECT", "GRID", "unused"].entries()) {
    const id = port.styles[type].id, intent = removeStyle(id);
    if (i === 1) send(view, select(port.other));
    const before = styleState(port.graph, port), initial = view.snapshot();
    reject(reader, intent, "forbidden");
    reject(mover, intent, "forbidden");
    reject(view, removeStyle("S:missing,"), "unknown-style");
    equal(view.snapshot(), initial);
    equal(styleState(port.graph, port), before);

    measured(() => send(view, intent));
    measured(() => core.styles[type].remove());
    const after = view.snapshot();
    equal([after.revision, after.undo, after.selection], [initial.revision + 1, "Remove style", initial.selection]);
    equal(port.figma.getStyleById(id), null);
    equal(styleState(port.graph, port), styleState(core.graph, core));
    equal(port.graph.getNode(port.other).boundVariables, { "fills/0/color": "accent" });
    reject(view, intent, "unknown-style");
    equal(view.snapshot(), after);
    measured(() => send(view, undo));
    equal(styleState(port.graph, port), before);
    equal(view.snapshot().selection, initial.selection);
    measured(() => send(view, redo));
    equal(styleState(port.graph, port), styleState(core.graph, core));
  }
  doc.close();
});

styleTest("removing a range style cannot erase baked path lettering", () => {
  for (const [kind, make] of [["text", "createTextStyle"], ["fill", "createPaintStyle"]]) {
    const { graph, label } = styled();
    const style = new FigmaAPI(graph)[make]();
    graph.updateNode(label, { styleRuns: [{ start: 0, length: 1, style: { [kind + "StyleId"]: style.id } }] });
    graph.updateNode(label, {
      textPathData: { vectorNetwork: { vertices: [], segments: [], regions: [] }, start: 0, forward: true },
      derivedTextGlyphs: [{ commandsBlob: new Uint8Array(), x: 0, y: 0, fontSize: 14 }],
    });
    const doc = bindDocument("path style", graph);
    const view = doc.attach("writer");
    const initial = view.snapshot(), before = structuredClone(graph.getNode(label));
    measured(() => reject(view, removeStyle(style.id), "invalid"));
    equal(view.snapshot(), initial);
    equal(graph.getNode(label), before);
    style.remove();
    equal([graph.getNode(label).textPathData, graph.getNode(label).derivedTextGlyphs], [null, null]);
    doc.close();
  }
});

styleTest("shared style commands refuse what they cannot apply and record no no-op", () => {
  const fixture = styled();
  const { graph, page, leaf, other, label, outer } = fixture;
  const doc = bindDocument("style refusals", graph);
  const view = doc.attach("writer");
  measured(() => {
    const fill = send(view, createStyle(leaf, "FILL", "Brand")).created;
    const text = send(view, createStyle(label, "TEXT", "Body")).created;
    const before = styleState(graph, fixture);
    const { revision } = view.snapshot();
    const nodes = [...graph.getAllNodes()].length;
    for (const [intent, reason] of [
      [createStyle("missing", "FILL", "x"), "unknown-layer"],
      [createStyle(leaf, "PAINT", "x"), "invalid"],
      [createStyle(leaf, "FILL", "  "), "invalid"],
      [createStyle(leaf, "FILL", "a\0"), "invalid"],
      [createStyle(leaf, "TEXT", "x"), "unknown-field"],
      [createStyle(leaf, "GRID", "x"), "unknown-field"],
      [updateStyle("S:none,", { name: "x" }), "unknown-style"],
      [updateStyle(fill, {}), "invalid"],
      [updateStyle(fill, { name: "" }), "invalid"],
      [updateStyle(fill, { id: "missing" }), "unknown-layer"],
      [updateStyle(text, { id: leaf }), "unknown-field"],
      [applyStyle("missing", "fill", fill), "unknown-layer"],
      [applyStyle(leaf, "paint", fill), "invalid"],
      [applyStyle(leaf, "fill", "S:none,"), "unknown-style"],
      [applyStyle(leaf, "effect", fill), "type"],
      [applyStyle(leaf, "text", text), "unknown-field"],
    ]) reject(view, intent, reason);
    equal(send(view, applyStyle(other, "fill", null)).revision, revision);
    equal(send(view, updateStyle(fill, { name: "Brand" })).revision, revision);
    equal([styleState(graph, fixture), [...graph.getAllNodes()].length], [before, nodes]);
    send(view, applyStyle(other, "fill", fill));
    equal(send(view, applyStyle(other, "fill", fill)).revision, revision + 1);
  });
  const path = graph.createNode("TEXT", page, { text: "Arc", textAutoResize: "NONE",
    textPathData: { vectorNetwork: { vertices: [], segments: [], regions: [] }, start: 0, forward: true } }).id;
  measured(() => {
    const text = styleId(graph, "Body");
    reject(view, applyStyle(path, "text", text), "invalid");
    graph.updateNode(path, { textStyleId: text });
    reject(view, updateStyle(text, { id: label }), "invalid");
    send(view, updateStyle(text, { name: "Copy" }));
    send(view, applyStyle(path, "text", null));
  });
  doc.close();
});

styleTest("text styles require loaded faces", () => {
  const { graph, label } = styled();
  graph.updateNode(label, { fontFamily: "Unloaded Witness" });
  const doc = bindDocument("style faces", graph);
  const view = doc.attach("writer");
  reject(view, createStyle(label, "TEXT", "Body"), "unloaded-font");
  graph.updateNode(label, { fontFamily: "Inter" });
  const { created } = measured(() => send(view, createStyle(label, "TEXT", "Body")));
  graph.updateNode([...graph.getAllNodes()].find(node => node.source.id === created).id, { fontFamily: "Unloaded Witness" });
  reject(view, updateStyle(created, { id: label }), "unloaded-font");
  measured(() => send(view, updateStyle(created, { name: "Copy" })));
  doc.close();
});

styleTest("text styles take a custom underline into a style without characters", () => {
  const { graph, label } = styled();
  graph.updateNode(label, { textDecoration: "UNDERLINE", textDecorationStyle: "WAVY", textUnderlineOffset: 3,
    textDecorationThickness: 2, textDecorationFills: [paint] });
  const figma = new FigmaAPI(graph);
  const empty = figma.createTextStyle().id;
  const doc = bindDocument("style underline", graph);
  const view = doc.attach("writer");
  const { created } = measured(() => send(view, createStyle(label, "TEXT", "Underlined")));
  measured(() => send(view, updateStyle(empty, { id: label })));
  const underline = id => {
    const style = figma.getStyleById(id);
    return [style.textDecorationStyle, style.textDecorationOffset, style.textDecorationThickness, style.textDecorationColor];
  };
  const layer = figma.getNodeById(label);
  const expected = [layer.textDecorationStyle, layer.textDecorationOffset, layer.textDecorationThickness, layer.textDecorationColor];
  equal(underline(created), expected);
  equal(underline(empty), expected);
  doc.close();
});

const figmaShader = { customEffectAssetRef: { key: "shader", version: "1" } };
const ownShader = () => createShaderPaint({ components: [{ type: "WaveDistortion" }] });
styleTest("paint styles refuse shader paints", () => {
  const { graph, leaf, other } = styled();
  const own = ownShader();
  graph.updateNode(leaf, { fills: [own.paint], pluginData: withShaderPaints(graph.getNode(leaf), [own.paint], [own.shader]) });
  const doc = bindDocument("style shader paints", graph);
  const view = doc.attach("writer");
  const { created } = measured(() => send(view, createStyle(other, "FILL", "Plain")));
  const count = [...graph.getAllNodes()].length, { revision } = view.snapshot();
  for (const fills of [null, [{ type: "CUSTOM", visible: true, opacity: 1, color: paint.color, ...figmaShader }]]) {
    if (fills) graph.updateNode(leaf, { fills });
    reject(view, createStyle(leaf, "FILL", "Shader"), "invalid");
    reject(view, updateStyle(created, { id: leaf }), "invalid");
  }
  equal([[...graph.getAllNodes()].length, view.snapshot().revision], [count, revision]);
  doc.close();
});

styleTest("styles never carry a shader without its preset", () => {
  const { graph, leaf, other } = styled();
  const own = ownShader();
  const effects = [{ type: "SHADER", visible: true, color: paint.color, offset: { x: 0, y: 0 }, radius: 0, spread: 0,
    shader: { image: own.shader.image } }];
  graph.updateNode(leaf, { effects, pluginData: withShaderPaints(graph.getNode(leaf), graph.getNode(leaf).fills, [own.shader], effects) });
  const doc = bindDocument("style shader effects", graph);
  const view = doc.attach("writer");
  const { created } = measured(() => send(view, createStyle(other, "EFFECT", "Plain")));
  reject(view, createStyle(leaf, "EFFECT", "Own"), "invalid");
  reject(view, updateStyle(created, { id: leaf }), "invalid");
  graph.updateNode(leaf, { effects: [{ ...effects[0], shader: undefined, ...figmaShader }] });
  reject(view, createStyle(leaf, "EFFECT", "Figma"), "invalid");
  reject(view, updateStyle(created, { id: leaf }), "invalid");
  // A file or a plugin can already hold such a style.
  const node = [...graph.getAllNodes()].find(node => node.source.id === created);
  graph.updateNode(node.id, { effects, pluginData: withShaderPaints(node, node.fills, [own.shader], effects) });
  reject(view, applyStyle(other, "effect", created), "invalid");
  const fill = measured(() => send(view, createStyle(other, "FILL", "Fill"))).created;
  const fillNode = [...graph.getAllNodes()].find(node => node.source.id === fill);
  graph.updateNode(fillNode.id, { fills: [own.paint], pluginData: withShaderPaints(fillNode, [own.paint], [own.shader]) });
  reject(view, applyStyle(other, "fill", fill), "invalid");
  reject(view, applyStyle(other, "stroke", fill), "invalid");
  doc.close();
});

styleTest("shared style edits and their history require a text measurer", () => {
  const { graph, leaf, label } = styled();
  graph.updateNode(label, { textAutoResize: "HEIGHT" });
  const doc = bindDocument("style measurement", graph);
  const view = doc.attach("writer");
  const edit = createStyle(leaf, "FILL", "Brand");
  reject(view, edit, "unmeasured-text");
  const { created } = measured(() => send(view, edit));
  reject(view, applyStyle(label, "fill", created), "unmeasured-text");
  reject(view, updateStyle(created, { id: leaf }), "unmeasured-text");
  reject(view, undo, "unmeasured-text");
  equal(measured(() => send(view, undo)).revision, 2);
  reject(view, redo, "unmeasured-text");
  equal(measured(() => send(view, redo)).revision, 3);
  doc.close();
});

styleTest("shared style journal replays with fresh style and layer IDs", () => {
  const { graph } = styled();
  const doc = bindDocument("style journal", graph);
  const view = doc.attach("writer");
  const { created: layer } = send(view, create);
  const { created } = measured(() => send(view, createStyle(layer, "FILL", "Brand")));
  const removed = measured(() => send(view, createStyle(layer, "FILL", "Removed"))).created;
  measured(() => {
    send(view, applyStyle(layer, "stroke", created));
    send(view, updateStyle(created, { name: "Ink" }));
    send(view, removeStyle(removed));
  });
  const copy = styled().graph;
  const playback = measured(() => replay("style journal copy", doc.log(), undefined, copy));
  const copied = styleId(copy, "Ink");
  equal([...copy.getAllNodes()].some(node => node.sharedStyleType && node.name === "Removed"), false);
  equal(copied === created, false);
  const [page] = copy.getPages();
  equal(copy.getChildren(page.id).find(node => node.name === create.name).strokeStyleId, copied);
  playback.session.close();
  doc.close();
});

styleTest("shared text and fill styles affect only selected UTF-16 characters", () => {
  const { graph, label, heading, leaf, inner, page, blue } = styled();
  const text = "a😀bc";
  graph.reparentNode(label, inner);
  graph.updateNode(label, { text, fontSize: 16, fills: [paint], paragraphSpacing: 5,
    variableModes: { theme: "dark" } });
  graph.updateNode(heading, { paragraphSpacing: 14 });
  graph.updateNode(leaf, { fills: [{ ...paint, color: blue }], boundVariables: {} });
  const copy = structuredClone(graph.getNode(label));
  const doc = bindDocument("range styles", graph), view = doc.attach("writer");
  const colorsAndSizes = () => {
    const node = graph.getNode(label);
    return [0, 1, 2, 3, 4].map(i => {
      const style = getStyleAt(node.styleRuns, i);
      return [(style.fills ?? node.fills)[0].color, style.fontSize ?? node.fontSize];
    });
  };
  measured(() => {
    const type = send(view, createStyle(heading, "TEXT", "Range type")).created;
    const ink = send(view, createStyle(leaf, "FILL", "Range ink")).created;
    send(view, bindStyle(type, "fontSize", "size"));
    send(view, select(label));
    send(view, applyRangeStyle(label, "text", type, 1, 3));
    send(view, applyRangeStyle(label, "fill", ink, 1, 4));
    const expected = [[paint.color, 16], [blue, 60], [blue, 60], [blue, 16], [paint.color, 16]];
    const actual = colorsAndSizes();
    if (!isEqual([actual[0], actual[4]], [expected[0], expected[4]]))
      throw Error("untouched characters keep their original styles: " + JSON.stringify(actual));
    equal(actual, expected);
    const node = graph.getNode(label);
    equal([node.text, node.fontSize, node.paragraphSpacing, node.textStyleId, node.fillStyleId],
      [text, 16, 5, null, null]);
    equal([getStyleAt(node.styleRuns, 1).textStyleId, getStyleAt(node.styleRuns, 3).fillStyleId], [type, ink]);
    equal(view.snapshot().selection, [label]);
    send(view, undo);
    equal(colorsAndSizes()[3], [paint.color, 16]);
    send(view, undo);
    equal(graph.getNode(label).styleRuns, copy.styleRuns);
    send(view, redo);
    send(view, redo);
    equal(colorsAndSizes(), expected);

    const component = graph.createNode("COMPONENT", page, { librarySource: {
      readOnly: true, sourceNodeId: "source",
      identity: { libraryId: "library", assetKey: "range", revisionId: "v1" },
    } });
    const protectedLabel = graph.createNode("TEXT", component.id, { text: "Protected", textAutoResize: "NONE" });
    const before = view.snapshot();
    for (const [intent, reason] of [
      [applyRangeStyle(label, "text", type, 1, 1), "invalid"],
      [applyRangeStyle(label, "text", type, -1, 3), "invalid"],
      [applyRangeStyle(label, "text", type, 1.5, 3), "invalid"],
      [applyRangeStyle(label, "text", type, 1, text.length + 1), "invalid"],
      [applyRangeStyle(leaf, "fill", ink, 1, 3), "invalid"],
      [applyRangeStyle(label, "stroke", ink, 1, 3), "invalid"],
      [applyRangeStyle(label, "fill", type, 1, 3), "type"],
      [applyRangeStyle("missing", "text", type, 1, 3), "unknown-layer"],
      [applyRangeStyle(label, "text", "missing", 1, 3), "unknown-style"],
      [applyRangeStyle(protectedLabel.id, "text", type, 1, 3), "library-definition"],
    ]) reject(view, intent, reason);
    for (const access of ["read", "move"]) {
      const reader = doc.attach(access, access);
      reject(reader, applyRangeStyle(label, "text", type, 1, 3), "forbidden");
    }
    equal(view.snapshot(), before);
    equal(colorsAndSizes(), expected);

    const path = graph.createNode("TEXT", page, { text: "Arc", textAutoResize: "NONE",
      textPathData: { vectorNetwork: { vertices: [], segments: [], regions: [] }, start: 0, forward: true },
      derivedTextGlyphs: [{ commandsBlob: new Uint8Array(), x: 0, y: 0, fontSize: 14 }] });
    const lettering = structuredClone(path);
    for (const [kind, id] of [["text", type], ["fill", ink]])
      reject(view, applyRangeStyle(path.id, kind, id, 0, 2), "invalid");
    equal(graph.getNode(path.id), lettering);
    send(view, applyRangeStyle(label, "text", null, 1, 3));
    send(view, applyRangeStyle(label, "fill", null, 1, 4));
    const detached = graph.getNode(label).styleRuns;
    equal([getStyleAt(detached, 1).textStyleId, getStyleAt(detached, 3).fillStyleId].map(id => id ?? null), [null, null]);
    equal(colorsAndSizes(), expected);
  });
  doc.close();
});

styleTest("shared range styles replay with a fresh style ID", () => {
  const { graph, label, leaf } = styled();
  const doc = bindDocument("range style journal", graph), view = doc.attach("writer");
  measured(() => {
    const { created } = send(view, createStyle(leaf, "FILL", "Range replay"));
    send(view, applyRangeStyle(label, "fill", created, 1, 3));
    const copy = styled();
    const playback = replay("range style journal copy", doc.log(), undefined, copy.graph);
    const copied = styleId(copy.graph, "Range replay");
    equal(copied === created, false);
    const runs = copy.graph.getNode(copy.label).styleRuns;
    equal([getStyleAt(runs, 0).fillStyleId, getStyleAt(runs, 1).fillStyleId,
      getStyleAt(runs, 3).fillStyleId], [undefined, copied, undefined]);
    playback.session.close();
  });
  doc.close();
});

styleTest("selected characters bind independently, including paragraphs, faces and fills", () => {
  const { graph, label, variable, red } = bindable();
  variable("face", "STRING", "primitives", { base: "Bold" });
  graph.updateNode(label, { text: "ABC\nDEF", fills: [paint] });
  const doc = bindDocument("range bindings", graph);
  const view = doc.attach("writer");
  const text = new FigmaAPI(graph).getNodeById(label);
  const edit = (start, end, field, variableId) => measured(() =>
    send(view, bindRange(label, start, end, field, variableId)));
  const binding = (start, end, field) => text.getRangeBoundVariable(start, end, field)?.id ?? null;
  edit(0, 2, "fontSize", "size");
  edit(1, 3, "fontSize", "space");
  equal([binding(0, 1, "fontSize"), binding(1, 3, "fontSize"), binding(4, 7, "fontSize")], ["size", "space", null]);
  equal(text.getRangeBoundVariable(0, 3, "fontSize"), new FigmaAPI(graph).mixed);
  edit(0, 2, "fontStyle", "face");
  edit(1, 3, "fontWeight", "size");
  equal([binding(0, 1, "fontStyle"), binding(1, 2, "fontStyle"), binding(1, 3, "fontWeight")], ["face", null, "size"]);
  edit(1, 2, "fontStyle", "face");
  equal([binding(1, 2, "fontWeight"), binding(2, 3, "fontWeight")], [null, "size"]);
  edit(4, 5, "paragraphSpacing", "space");
  edit(0, 1, "paragraphIndent", "size");
  equal([text.getRangeParagraphSpacing(4, 5), text.getRangeParagraphIndent(0, 1)], [8, 40]);
  edit(1, 3, "fills/0/color", "accent");
  const colors = () => [0, 1, 4].map(i => text.getRangeFills(i, i + 1)[0].color);
  const solid = ({ r, g, b }) => ({ r, g, b });
  equal(colors(), [solid(paint.color), solid(red), solid(paint.color)]);
  equal(graph.getNode(label).boundVariables, {});
  measured(() => send(view, undo));
  equal(colors(), Array(3).fill(solid(paint.color)));
  measured(() => send(view, redo));
  equal(colors(), [solid(paint.color), solid(red), solid(paint.color)]);
  edit(1, 3, "fills/0/color", null);
  equal(text.getRangeFills(1, 2)[0].boundVariables?.color ?? null, null);
  equal(binding(1, 2, "fontSize"), "space");
  doc.close();
});

test("range fill unbinding keeps the fill style of unbound characters", () => {
  const { graph, label, blue } = bindable();
  const figma = new FigmaAPI(graph);
  const style = figma.createPaintStyle();
  style.paints = [paint];
  const text = figma.getNodeById(label);
  text.setRangeFillStyleId(0, 1, style.id);
  const doc = bindDocument("mixed fill unbinding", graph);
  const view = doc.attach("writer");
  send(view, bindRange(label, 1, 2, "fills/0/color", "accent"));
  equal(text.getRangeFillStyleId(0, 1), style.id);
  equal(text.getRangeFills(1, 2)[0].boundVariables.color.id, "accent");
  send(view, bindRange(label, 0, 2, "fills/0/color", null));
  equal(text.getRangeFills(1, 2)[0].boundVariables?.color ?? null, null);
  equal(text.getRangeFillStyleId(0, 1), style.id);
  style.paints = [{ ...paint, color: blue }];
  equal(text.getRangeFills(0, 1)[0].color, { r: 0, g: 0, b: 1 });
  doc.close();
});

test("range binding refuses bad targets and removes stale bindings without recording no-ops", () => {
  const { graph, page, leaf, label } = bindable();
  const path = { vectorNetwork: { vertices: [], segments: [], regions: [] }, start: 0, forward: true };
  const glyphs = [{ commandsBlob: new Uint8Array(), x: 0, y: 0, fontSize: 14 }];
  const arc = graph.createNode("TEXT", page, { text: "Arc", textAutoResize: "NONE" });
  graph.updateNode(arc.id, { textPathData: path, derivedTextGlyphs: glyphs,
    styleRuns: [{ start: 0, length: 2, style: { boundVariables: { fontSize: "size" } } }] });
  graph.updateNode(label, { textAutoResize: "HEIGHT", fills: [paint], styleRuns: [
    { start: 1, length: 2, style: { fills: [], boundVariables: { "fills/0/color": "accent" } } },
  ] });
  const doc = bindDocument("range refusals", graph);
  const view = doc.attach("writer");
  for (const [intent, reason] of [
    [bindRange("missing", 0, 1, "fontSize", "size"), "unknown-layer"],
    [bindRange(leaf, 0, 1, "fontSize", "size"), "invalid"],
    ...[[-1, 2], [2, 2], [3, 2], [1, 7], [0.5, 2], [0, undefined]].map(([start, end]) =>
      [bindRange(label, start, end, "fontSize", "size"), "invalid"]),
    [bindRange(label, 0, 1, "opacity", "size"), "unknown-field"],
    [bindRange(label, 0, 1, "strokes/0/color", "accent"), "unknown-field"],
    [bindRange(label, 0, 1, "fontSize", "missing"), "unknown-variable"],
    [bindRange(label, 0, 1, "fontSize", "accent"), "type"],
    [bindRange(label, 0, 1, "paragraphSpacing", "size"), "unloaded-font"],
    [bindRange(arc.id, 0, 1, "fontStyle", "label"), "invalid"],
    [bindRange(arc.id, 0, 1, "fills/0/color", "accent"), "invalid"],
  ]) measured(() => reject(view, intent, reason));
  const size = bindRange(label, 0, 1, "fontSize", "size");
  reject(view, size, "unmeasured-text");
  equal(send(view, bindRange(label, 0, 1, "fontSize", null)).revision, 0);
  measured(() => {
    send(view, size);
    send(view, bindRange(label, 0, 3, "fills/0/color", "accent"));
    equal(graph.getNode(label).styleRuns.some(run => run.start === 1 && run.style.fills?.length === 0), true);
    graph.variables.get("size").deleted = true;
    reject(view, size, "unknown-variable");
    send(view, bindRange(label, 0, 1, "fontSize", null));
    send(view, bindRange(label, 1, 3, "fills/0/color", null));
    equal(graph.getNode(label).styleRuns.some(run => run.start === 1 && run.style.boundVariables?.["fills/0/color"]), false);
    send(view, bindRange(arc.id, 0, 2, "fontSize", null));
    const arcAfter = graph.getNode(arc.id);
    equal([arcAfter.styleRuns, arcAfter.textPathData, arcAfter.derivedTextGlyphs], [[], path, glyphs]);
    send(view, undo);
    equal([arcAfter.styleRuns[0].style.boundVariables.fontSize, arcAfter.textPathData, arcAfter.derivedTextGlyphs],
      ["size", path, glyphs]);
    send(view, redo);
    equal([arcAfter.styleRuns, arcAfter.textPathData, arcAfter.derivedTextGlyphs], [[], path, glyphs]);
  });
  doc.close();
});

styleTest("text style bindings follow consumer modes and undo as one edit", () => {
  const { graph, label, heading, leaf, variable } = styled();
  variable("face", "STRING", "primitives", { base: "Bold" });
  variable("family", "STRING", "primitives", { base: "Inter" });
  const otherPage = graph.addPage("Never visited");
  const far = graph.createNode("TEXT", otherPage.id, { text: "Far", textAutoResize: "NONE" });
  const figma = new FigmaAPI(graph);
  const doc = bindDocument("text style bindings", graph);
  const view = doc.attach("writer");
  const { created: style } = measured(() => send(view, createStyle(label, "TEXT", "Body")));
  const { created: paintStyle } = measured(() => send(view, createStyle(leaf, "FILL", "Paint")));
  send(view, applyStyle(label, "text", style));
  figma.getNodeById(heading).setRangeTextStyleId(1, 3, style);
  figma.getNodeById(far.id).textStyleId = style;
  send(view, setMode(label, "dark"));
  const handle = figma.getStyleById(style);
  const sizes = () => [graph.getNode(label).fontSize, figma.getNodeById(heading).getRangeFontSize(1, 3),
    graph.getNode(far.id).fontSize, handle.fontSize];
  const before = sizes();
  const edit = (field, id) => measured(() => send(view, bindStyle(style, field, id)));
  for (const [intent, reason] of [
    [bindStyle("missing", "fontSize", "size"), "unknown-style"],
    [bindStyle(paintStyle, "fontSize", "size"), "type"],
    [bindStyle(style, "opacity", "size"), "unknown-field"],
    [bindStyle(style, "fontSize", "missing"), "unknown-variable"],
    [bindStyle(style, "fontSize", "label"), "type"],
  ]) measured(() => reject(view, intent, reason));
  graph.updateNode(label, { textAutoResize: "HEIGHT" });
  reject(view, bindStyle(style, "fontSize", "size"), "unmeasured-text");
  edit("fontSize", "size");
  equal(sizes(), [60, 40, 40, 40]);
  const { revision } = view.snapshot();
  equal(edit("fontSize", "size").revision, revision);
  reject(view, undo, "unmeasured-text");
  measured(() => send(view, undo));
  equal([sizes(), handle.boundVariables], [before, {}]);
  measured(() => send(view, redo));
  equal(sizes(), [60, 40, 40, 40]);
  for (const [field, id] of [["fontFamily", "family"], ["lineHeight", "size"], ["letterSpacing", "space"],
    ["paragraphSpacing", "space"], ["paragraphIndent", "space"]]) {
    edit(field, id);
    equal(handle.boundVariables[field].id, id);
  }
  edit("fontStyle", "face");
  edit("fontWeight", "size");
  equal([handle.boundVariables.fontStyle, handle.boundVariables.fontWeight.id], [undefined, "size"]);
  edit("fontStyle", "face");
  equal([handle.boundVariables.fontWeight, handle.boundVariables.fontStyle.id], [undefined, "face"]);
  graph.variables.get("size").deleted = true;
  const { revision: detached } = edit("fontSize", null);
  equal(handle.boundVariables.fontSize, undefined);
  equal(send(view, bindStyle(style, "fontSize", null)).revision, detached);
  graph.updateNode(far.id, { textPathData: { vectorNetwork: { vertices: [], segments: [], regions: [] }, start: 0, forward: true } });
  measured(() => {
    reject(view, bindStyle(style, "letterSpacing", "space"), "invalid");
    reject(view, bindStyle(style, "fontStyle", null), "invalid");
  });
  doc.close();
});

styleTest("style binding journal replays a style created in the session", () => {
  const { graph, label } = styled();
  const doc = bindDocument("style binding journal", graph);
  const view = doc.attach("writer");
  const { created } = measured(() => send(view, createStyle(label, "TEXT", "Body")));
  measured(() => send(view, bindStyle(created, "fontSize", "size")));
  const copy = styled().graph;
  const playback = measured(() => replay("style binding journal copy", doc.log(), undefined, copy));
  const copied = styleId(copy, "Body");
  equal(copied === created, false);
  equal(new FigmaAPI(copy).getStyleById(copied).boundVariables.fontSize.id, "size");
  playback.session.close();
  doc.close();
});

styleTest("new variables replay with fresh collection, mode, binding, style and alias IDs", () => {
  const fixture = (session) => {
    const { graph, page } = variables(ids(session));
    const text = graph.createNode("TEXT", page, { text: "Sample", textAutoResize: "NONE" }, "style-source");
    return { graph, text };
  };
  const { graph, text } = fixture(4800);
  const doc = bindDocument("variable add journal", graph);
  const view = doc.attach("writer");
  const { created: collectionId } = send(view, { kind: "variableCollectionAdd" });
  const { created: modeId } = send(view, { kind: "variableCollectionModeAdd", collectionId });
  const { created: size } = send(view, { kind: "variableAdd", collectionId, type: "FLOAT", name: "Dimensions", value: 32 });
  const { created: alias } = send(view, { kind: "variableAdd", collectionId, type: "FLOAT", name: "Alias" });
  const { created: layer } = send(view, create);
  const { created: style } = measured(() => send(view, createStyle(text.id, "TEXT", "Created variable style")));
  send(view, setValue(size, modeId, 64));
  send(view, setValue(alias, modeId, { aliasId: size }));
  send(view, setValue("space", "base", { formulaSource: "{#" + size + "} + 4" }));
  send(view, setBinding(layer, "width", alias));
  send(view, setMode(layer, modeId, collectionId));
  measured(() => send(view, bindStyle(style, "fontSize", size)));
  const copy = fixture(4900).graph;
  const playback = measured(() => replay("variable add journal copy", doc.log(), undefined, copy));
  const copiedCollection = copy.getLiveCollections().find(({ name }) => name === "New collection");
  const copiedMode = copiedCollection.modes.at(-1).modeId;
  const [copiedSize, copiedAlias] = copiedCollection.variableIds;
  equal([copiedCollection.id, copiedMode, copiedSize, copiedAlias].every((id, i) =>
    id !== [collectionId, modeId, size, alias][i]), true);
  equal(copy.variables.get(copiedSize).valuesByMode[copiedMode], 64);
  equal(copy.variables.get(copiedAlias).valuesByMode[copiedMode], { aliasId: copiedSize });
  equal(copy.resolveVariable("space"), 36);
  const copiedLayer = [...copy.getAllNodes()].find(node => node.name === create.name);
  equal([copiedLayer.boundVariables.width, copiedLayer.width], [copiedAlias, 64]);
  const copiedStyle = new FigmaAPI(copy).getStyleById(styleId(copy, "Created variable style"));
  equal(copiedStyle.boundVariables.fontSize.id, copiedSize);
  equal(playback.views.get("writer").snapshot().revision, view.snapshot().revision);
  playback.session.close();
  doc.close();
});

test("binding journal replays onto layers created in the session", () => {
  const { graph } = variables();
  const doc = bindDocument("binding journal", graph);
  const view = doc.attach("writer");
  const { created } = send(view, create);
  send(view, setBinding(created, "width", "size"));
  equal(view.snapshot().rows.find(row => row.id === created).width, 40);
  const copy = variables(ids(4900)).graph;
  const playback = replay("binding journal copy", doc.log(), undefined, copy);
  const [page] = copy.getPages();
  const layer = copy.getChildren(page.id).find(node => node.name === create.name);
  equal(layer.id === created, false);
  equal([layer.boundVariables, layer.width], [{ width: "size" }, 40]);
  playback.session.close();
  doc.close();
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
  equal([copiedFrame.parentId, copiedFrame.x, copiedFrame.y, copiedChild.parentId, copiedChild.x, copiedChild.y],
    [frame.id, 0, 0, copiedFrame.id, 5, 8]);
  equal(receive(peer.snapshot(), peer.sync(0)).rows, canvas.snapshot().rows);
  equal(canvas.snapshot().undo, "Paste");
  send(canvas, undo);
  equal(graph.getChildren(frame.id).map(node => node.id), [child.id]);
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

  const mixed = graph.createNode("FRAME", page.id, { name: "Mixed vector frame" });
  const vector = graph.createNode("VECTOR", mixed.id, { name: "Curve", width: 30, height: 24 });
  send(canvas, select(vector.id));
  equal(canvas.snapshot().selection, [vector.id]);
  const background = graph.createNode("RECTANGLE", mixed.id, { width: 24, height: 24 });
  const inset = graph.createNode("FRAME", mixed.id, { width: 16, height: 16 });
  const children = () => graph.getChildren(mixed.id).map(node => node.id);
  send(canvas, select());
  send(canvas, select(vector.id));
  equal(canvas.snapshot().selection, [vector.id]);
  graph.updateNode(mixed.id, { locked: true });
  await refused(() => controller.cut(options()), "UNSUPPORTED_FLAVOR");
  equal(clipboard, previousClipboard);
  equal(children(), [vector.id, background.id, inset.id]);
  graph.updateNode(mixed.id, { locked: false });
  await controller.cut(options());
  equal(canvas.snapshot().undo, "Cut");
  equal(children(), [background.id, inset.id]);
  send(canvas, undo);
  equal(children(), [vector.id, background.id, inset.id]);
  equal(canvas.snapshot().selection, [vector.id]);
  send(canvas, redo);
  equal(children(), [background.id, inset.id]);
  equal((await controller.cut(options())).copied, []);
  session.close();
  passed.push("FIG workspace clipboard graph, guarded writes and one-step history");
}

{
  const { graph, page } = variables();
  const component = graph.createNode("COMPONENT", page);
  const source = graph.createNode("TEXT", component.id, {
    text: "Arc", fontSize: 40, textAutoResize: "NONE", boundVariables: { fontSize: "size" },
  });
  const instance = graph.createInstance(component.id, page);
  const copy = graph.getNode(instance.childIds[0]);
  graph.updateNode(copy.id, {
    textPathData: { vectorNetwork: { vertices: [], segments: [], regions: [] }, start: 0, forward: true },
    derivedTextGlyphs: [{ commandsBlob: new Uint8Array(), x: 0, y: 0, fontSize: 40 }],
  });
  const doc = bindDocument("instance path variable", graph);
  const view = doc.attach("writer");
  const state = () => structuredClone({
    snapshot: view.snapshot(), modes: source.variableModes, size: source.fontSize,
    copySize: copy.fontSize, path: copy.textPathData, glyphs: copy.derivedTextGlyphs,
  });
  const before = state();
  const { reason } = measured(() => view.apply(view.request(setMode(source.id, "dark"))));
  await Promise.resolve();
  test("a variable mode cannot erase path lettering during component sync", () =>
    equal([reason, state()], ["invalid", before]));
  doc.close();
}

const tokenFiles = (...documents) => documents.map((content, index) => ({
  path: `Theme/${["Light", "Dark"][index]}.tokens.json`, text: JSON.stringify(content),
}));
const tokenColor = (r, g, b) => ({ $type: "color", $value: { colorSpace: "srgb", components: [r, g, b] } });
const aliasToken = { $type: "color", $value: "{brand.primary}" };
const tokenImport = { kind: "designTokensImport", files: tokenFiles(
  { brand: { primary: tokenColor(1, 0, 0) }, semantic: { accent: aliasToken } },
  { brand: { primary: tokenColor(0, 0, 1) }, semantic: { accent: aliasToken } },
) };

test("design tokens preserve two modes and aliases through one import step, export and replay", () => {
  const graph = new SceneGraph(ids());
  const doc = bindDocument("tokens", graph);
  const view = doc.attach("writer"), reader = doc.attach("reader", "read");
  const result = send(view, tokenImport);
  const { collectionIds: [collection], variableIds: [primary, accent], counts, skipped, issues } = result;
  const [light, dark] = graph.variableCollections.get(collection).modes;
  equal([light.name, dark.name, counts, skipped, issues], ["Light", "Dark", { added: 2, updated: 0, skipped: 0 }, [], []]);
  equal(graph.variables.get(accent).valuesByMode, { [light.modeId]: { aliasId: primary }, [dark.modeId]: { aliasId: primary } });
  equal([reader.snapshot().revision, reader.snapshot().undo], [1, null]);
  equal(view.snapshot().undo, "Import design tokens");
  const output = reader.exportDesignTokens();
  equal(output.files.length, 3);
  equal(output.issues, []);
  equal([...output.variables.values()], [primary, accent, primary, accent]);
  const exported = { kind: "designTokensImport", files: output.files.map(({ path, content }) => ({ path, text: JSON.stringify(content) })) };
  const other = bindDocument("round trip", new SceneGraph(ids(94)));
  const copy = other.attach("writer");
  send(copy, exported);
  equal(copy.exportDesignTokens().files, output.files);
  other.close();
  send(view, undo);
  equal([view.snapshot().undo, view.snapshot().redo, reader.exportDesignTokens().files],
    [null, "Import design tokens", []]);
  send(view, redo);
  equal(reader.exportDesignTokens().files, output.files);
  const before = view.snapshot();
  send(view, tokenImport);
  equal(view.snapshot().revision, before.revision);
  send(view, { kind: "variableValue", id: primary, modeId: dark.modeId, value: { r: 0, g: 1, b: 0, a: 1 } });
  const replayed = replay("tokens", doc.log(), ids(95));
  equal(replayed.views.get("writer").exportDesignTokens().files, reader.exportDesignTokens().files);
  replayed.session.close();
  reader.detach();
  equal(reader.exportDesignTokens().reason, "detached");
  doc.close();
});

test("token import reports missing targets and rejects restricted or malformed requests", () => {
  const graph = new SceneGraph(ids());
  const doc = bindDocument("token refusals", graph);
  const view = doc.attach("writer");
  const broken = { kind: "designTokensImport", files: tokenFiles({ ghost: { ...aliasToken, $value: "{missing}" } }) };
  const { skipped } = send(view, broken);
  equal(skipped, [{ name: "ghost", collection: "Theme", reason: "missing-alias" }]);
  const before = view.snapshot();
  const bad = send(view, { kind: "designTokensImport", files: [{ path: "invalid.json", text: "{" }] });
  equal([bad.counts, bad.issues, view.snapshot().revision], [
    { added: 0, updated: 0, skipped: 0 }, [{ kind: "invalid-file", file: "invalid.json" }], before.revision,
  ]);
  for (const files of [undefined, {}, [], [null], [undefined], new Array(1), [{ path: 4, text: "" }], [{ path: "x", text: false }]])
    reject(view, { kind: "designTokensImport", files }, "invalid");
  for (const access of ["read", "move"]) reject(doc.attach(access, access), tokenImport, "forbidden");
  const page = graph.getPages()[0];
  graph.createNode("TEXT", page.id, { text: "No measurer", textAutoResize: "HEIGHT" });
  reject(view, tokenImport, "unmeasured-text");
  reject(view, undo, "unmeasured-text");
  doc.close();
});

test("token import cannot erase baked path lettering", () => {
  const graph = new SceneGraph(ids());
  const collection = graph.createCollection("Theme");
  graph.renameMode(collection.id, collection.defaultModeId, "Light");
  const size = graph.createVariable("size", "FLOAT", collection.id, 40);
  const path = graph.createNode("TEXT", graph.getPages()[0].id, {
    text: "Arc", fontSize: 40, textAutoResize: "NONE", boundVariables: { fontSize: size.id },
    textPathData: { vectorNetwork: { vertices: [], segments: [], regions: [] }, start: 0, forward: true },
    derivedTextGlyphs: [{ commandsBlob: new Uint8Array(), x: 0, y: 0, fontSize: 40 }],
  });
  const doc = bindDocument("token path", graph), view = doc.attach("writer");
  const before = structuredClone([path.textPathData, path.derivedTextGlyphs, view.snapshot()]);
  reject(view, { kind: "designTokensImport", files: tokenFiles({ size: { $type: "number", $value: 80 } }) }, "invalid");
  equal([path.textPathData, path.derivedTextGlyphs, view.snapshot()], before);
  equal(graph.variables.get(size.id).valuesByMode[collection.defaultModeId], 40);
  doc.close();
});

{
  const doc = bindDocument("token stylesheet", new SceneGraph(ids()));
  const view = doc.attach("writer"), reader = doc.attach("reader", "read");
  equal(await reader.exportTokenStylesheet(), { css: "", issues: [] });
  send(view, tokenImport);
  const { css, issues } = await reader.exportTokenStylesheet();
  equal(issues, []);
  equal(css.startsWith(":root {"), true);
  equal(css.split("--color-semantic-accent: var(--color-brand-primary);").length, 3);
  equal(css.includes('[data-theme="dark"]'), true);
  equal((await reader.exportTokenStylesheet({ format: "tailwind" })).css.startsWith("@theme {"), true);
  reader.detach();
  equal((await reader.exportTokenStylesheet()).reason, "detached");
  doc.close();
  passed.push("read-only token stylesheet exports CSS and Tailwind without changing history");
}

if (typeof WorkerGlobalScope === "undefined") {
  const session = openDocument("pdf", ids());
  const view = session.attach("canvas");
  const page = view.snapshot().exportSettings.target;
  const { created } = send(view, create);
  send(view, select());
  send(view, { kind: "exportSetting", target: page, op: "add" });
  send(view, { kind: "exportSetting", target: page, op: "format", index: 0, format: "pdf" });
  const before = view.snapshot();
  equal(before.exportSettings.exportable, true);
  const file = await view.exportCurrent(page);
  const raw = new TextDecoder().decode(file.data);
  equal(file.mimeType, "application/pdf");
  equal(raw.slice(0, 5), "%PDF-");
  equal(raw.match(/\/Count\s+(\d+)/)?.[1], "1");
  equal(raw.match(/\/MediaBox\s*\[([^\]]+)\]/)?.[1].trim().split(/\s+/).map(Number), [0, 0, 80, 60]);
  equal(view.snapshot(), before);
  send(view, select(created));
  for (const [target, message] of [[page, "stale"], [undefined, "No supported export setting"]]) {
    await view.exportCurrent(target).then(
      () => { throw Error("export should have refused"); },
      error => equal(error.message, message),
    );
  }
  send(view, select());
  send(view, { kind: "exportSetting", target: page, op: "format", index: 0, format: "pptx" });
  const beforePPTX = view.snapshot();
  equal(beforePPTX.exportSettings.settings, [{ format: "pptx" }]);
  equal(beforePPTX.exportSettings.exportable, true);
  const pptx = await view.exportCurrent(page);
  equal(pptx.mimeType, "application/vnd.openxmlformats-officedocument.presentationml.presentation");
  equal(pptx.fileName.endsWith(".pptx"), true);
  equal([...pptx.data.slice(0, 4)], [80, 75, 3, 4]);
  equal(view.snapshot(), beforePPTX);
  session.close();
  passed.push("session exports fixed-size PDF and PPTX without editing and refuses stale or empty targets");
}

const sessionExpected = typeof WorkerGlobalScope === "undefined" ? 162 : 161;
if (passed.length !== sessionExpected) throw Error(`incomplete session suite: ${passed.length} of ${sessionExpected}`);
componentCases(test, equal, ids, send);
boardCases(test, equal, ids, send, reject);
motionCases(test, equal, ids, send);
await specParityCase(equal, ids, send);
passed.push("spec placement and source rebuild match Core through undo, redo, and async replay");
await specRefusalCase(equal, ids, send);
passed.push("spec transactions refuse invalid requests and isolate competing document access");
await specExchangeCase(equal, ids, send);
passed.push("specs preserve Markdown, token tables, and safe links through DESIGN.md and Comark");
const expected = typeof WorkerGlobalScope === "undefined" ? 256 : 227;
if (typeof WorkerGlobalScope === "undefined") {
  const graph = new SceneGraph(ids());
  const second = graph.addPage("Unopened");
  graph.createNode("TEXT", second.id, { text: "Find me on the unopened page" });
  const { data } = await figFormat.writeDocument(graph);
  const reopened = await parseFigFile(data, { populate: "first-page" });
  const [, unopened] = reopened.getPages();
  equal(reopened.getChildren(unopened.id).length, 0);
  const session = bindDocument("find-unopened-page", reopened);
  const view = session.attach("reader", "read");
  const before = view.snapshot();
  equal(view.find({ query: "Find me", scope: "page" }).matches, []);
  equal(reopened.getChildren(unopened.id).length, 0);
  const found = view.find({ query: "Find me", scope: "document" }).matches;
  equal(found.map(({ pageId, field, start, end }) => [pageId, field, start, end]),
    [[unopened.id, "text", 0, 7]]);
  equal(view.snapshot(), before);
  session.close();
  passed.push("Document Find includes an unopened FIG page without visiting it");

  const reopenedEdit = await parseFigFile(data, { populate: "first-page" });
  const [, unopenedEdit] = reopenedEdit.getPages();
  equal(reopenedEdit.getChildren(unopenedEdit.id).length, 0);
  const editSession = bindDocument("find-replace-unopened-page", reopenedEdit);
  const editView = editSession.attach("editor");
  const readView = editSession.attach("reader", "read");
  const unopenedFound = editView.find({ query: "Find me", scope: "document", names: false }).matches;
  equal(unopenedFound.length, 1);
  const replaceUnopened = { kind: "replaceFindMatches", matches: unopenedFound, replacement: "Found you", keepCase: false };
  reject(readView, replaceUnopened, "forbidden");
  const replacedUnopened = withTextMeasurer(node => ({ width: node.width, height: node.height }),
    () => send(editView, replaceUnopened));
  equal(replacedUnopened.replaced, 1);
  equal(editView.find({ query: "Found you", scope: "document", names: false }).matches.length, 1);
  withTextMeasurer(node => ({ width: node.width, height: node.height }), () => send(editView, { kind: "undo" }));
  equal(editView.find({ query: "Find me", scope: "document", names: false }).matches.length, 1);
  editSession.close();
  passed.push("Document Find replacement edits an unopened FIG page in one undo step");
  await componentArchiveCase(equal, ids, send);
  passed.push("component swaps and overrides survive FIG save and reopen");
  await nestedComponentArchiveCase(equal, ids, send);
  passed.push("nested swaps and resets match Core with text, variable and slot overrides");
  await libraryComponentArchiveCase(equal, ids, send);
  passed.push("local library updates and protected provenance survive FIG reopen");
  await boardArchiveCase(equal, ids, send);
  passed.push("board JAM save and reopen preserves document kind, board nodes, and connector bindings");
  await specArchiveCase(equal, ids, send);
  passed.push("spec rebuild preserves imported FIG provenance and exports Markdown, DESIGN.md, and bundles");
  await behaviourArchiveCase(equal, ids);
  passed.push("behaviour playback does not save a transient Switch value to FIG");
  await behaviourTransitionArchiveCase(equal, ids);
  passed.push("held behaviour transition does not change authored FIG metadata or opacity");
  await motionArchiveCase(equal, ids);
  passed.push("motion samples survive FIG save and reopen");
  await motionVariantsArchiveCase(equal, ids);
  passed.push("held presets and stroke trims survive FIG save and reopen");
  await visibilityArchiveCase(equal, ids, send);
  passed.push("Boolean visibility definitions, bindings and overrides survive FIG reopen");
  await linkedVisibilityArchiveCase(equal, ids, send);
  passed.push("Linking and detaching shared visibility match Core through Undo, Redo and FIG reopen");
  await moveVisibilityArchiveCase(equal, ids, send);
  passed.push("Moving visibility between Booleans matches Core through Undo, Redo and FIG reopen");
  await textPropertyArchiveCase(equal, ids, send);
  passed.push("Text property definitions, bindings and overrides survive FIG reopen");
  await linkTextArchiveCase(equal, ids, send);
  passed.push("Linking and detaching a second text layer match Core through Undo, Redo and FIG reopen");
  await moveTextArchiveCase(equal, ids, send);
  passed.push("Moving a linked text layer matches Core before and after FIG import through Undo and Redo");
  await variantArchiveCase(equal, ids, send);
  passed.push("variant axes, values and compatible overrides survive FIG reopen");
  await sharedSwapBindingArchiveCase(equal, ids, send, "detach");
  passed.push("Detaching a shared swap matches Core for both assignment orders through history and FIG reopen");
  for (const destination of ["inherited", "explicit"]) {
    await sharedSwapBindingArchiveCase(equal, ids, send, destination);
    passed.push("Move, switch, reset and change the default with " + destination + " Other match Core through history and FIG reopen");
    await sharedSwapBindingArchiveCase(equal, ids, send, destination, true);
    passed.push("Named Badge and Second match Core through reset, default changes, history and FIG reopen with " + destination + " Other");
  }
  await sharedSwapSwitchArchiveCase(equal, ids, send);
  passed.push("page and exposed nested swaps stay local through variant switches, history and FIG reopen against Core");
  await slotArchiveCase(equal, ids, send);
  passed.push("slot definitions and removal on unopened pages survive FIG reopen");
  await boundTextCase(equal, ids, send, true);
  passed.push("Direct bound-text edits survive FIG reopen");
  await propertyRenameDeleteArchiveCase(equal, ids, send);
  passed.push("Component property rename and delete survive FIG reopen");
  await nestedExposureCase(equal, ids, send, true);
  passed.push("Exposed nested instances and their assignments survive FIG reopen");
}
if (passed.length !== expected) throw Error(`incomplete session suite: ${passed.length} of ${expected}`);
if (typeof WorkerGlobalScope !== "undefined") postMessage({ passed: passed.length });
else console.log("Bun", { passed: passed.length }, passed);
