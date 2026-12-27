import { createShaderEffect } from "@open-pencil/scene-graph/shaders";
import assert from "node:assert/strict";
import { deflateSync } from "fflate";
import { figFormat } from "@open-pencil/core/io";
import { getStyleAt } from "@open-pencil/core/text";
import { parseFigBuffer, writeFigArchive } from "@open-pencil/fig";
import { encodeVectorNetworkBlob } from "@open-pencil/fig/node-change";
import { initCodec, getSchemaBytes } from "@open-pencil/kiwi/fig/codec";
import { compileSchema, decodeBinarySchema, encodeBinarySchema } from "@open-pencil/kiwi/schema-runtime";
import { libraryResourcesPastedTwice } from "@open-pencil/test-support/library";
import { SceneGraph } from "@open-pencil/scene-graph";
import { recordInstanceOverride } from "@open-pencil/scene-graph/instances";
const { openArchive } = await import(process.env.ADAPTER);
const { bindDocument } = await import(new URL("./session.mjs", import.meta.resolve(process.env.ADAPTER)).href);
await initCodec();

// Extend an actual document with a field the editor has never modeled.
const graph = new SceneGraph();
const first = graph.getPages()[0];
const frame = graph.createNode("FRAME", first.id, { name: "Export me" });
const second = graph.addPage("Later");
graph.createNode("RECTANGLE", second.id, { name: "Unopened" });
graph.createNode("RECTANGLE", second.id, { name: "Second creation" });
const source = await figFormat.writeDocument(graph);
const parsed = parseFigBuffer(source.data.slice().buffer);
const schema = decodeBinarySchema(getSchemaBytes());
const fields = schema.definitions.find(d => d.name === "NodeChange").fields;
fields.push({ name: "futureValue", type: "string", value: 1 + Math.max(...fields.map(f => f.value)),
  isArray: false, isDeprecated: false, line: 0, column: 0 });
const codec = compileSchema(schema);
for (const record of parsed.nodeChanges) record.futureValue = "keep:" + record.name;
const meta = JSON.parse(parsed.metaJSON);
meta.file_name = "Design";
meta.developer_related_links = [{ url: "https://example.invalid/design" }];
meta.extension = { value: [42] };
meta.client_meta.extension = "preserve";
meta.client_meta.render_coordinates.unit = "px";
const bytes = writeFigArchive({
  schemaDeflated: deflateSync(encodeBinarySchema(schema)),
  kiwiData: codec.encodeMessage({ type: "NODE_CHANGES", sessionID: 0, ackID: 0, nodeChanges: parsed.nodeChanges }),
  thumbnailPNG: parsed.thumbnailPNG, metaJSON: JSON.stringify(meta),
  compress: deflateSync,
});
{
  const nodeChanges = structuredClone(parsed.nodeChanges);
  const grid = nodeChanges.find(record => record.name === frame.name);
  const child = nodeChanges.find(record => record.name === "Unopened");
  const track = { sessionID: 0, localID: 1000 };
  grid.stackMode = "GRID";
  grid.gridColumns = { entries: [{ id: track, position: "!" }] };
  child.parentIndex.guid = grid.guid;
  child.gridColumnAnchor = track;
  child.gridColumnSpan = 2;
  const input = writeFigArchive({
    schemaDeflated: deflateSync(encodeBinarySchema(schema)),
    kiwiData: codec.encodeMessage({ type: "NODE_CHANGES", sessionID: 0, ackID: 0, nodeChanges }),
    thumbnailPNG: parsed.thumbnailPNG, metaJSON: JSON.stringify(meta),
    compress: deflateSync,
  });
  const opened = await openArchive(input);
  try {
    assert.deepEqual((await opened.save()).data, input, "Unchanged native grid preserves the archive bytes");
    opened.graph.updateNode(frame.id, { gridColumnGap: 18 });
    const result = parseFigBuffer((await opened.save()).data.slice().buffer).nodeChanges;
    const savedGrid = result.find(record => record.name === frame.name);
    const savedChild = result.find(record => record.name === "Unopened");
    assert.equal(savedGrid.gridColumnGap, 18);
    assert.equal(savedGrid.gridRows, undefined);
    assert.deepEqual(savedChild.gridColumnAnchor, track);
    assert.equal(savedChild.gridColumnSpan, 2);
    assert.equal(savedChild.futureValue, child.futureValue);
    console.log("Passed native grid gap edit with implicit rows, a column-only anchor and an opaque field");
  } finally {
    opened.close();
  }
}
const indexed = await openArchive(bytes);
const pages = bindDocument("pages", indexed.graph);
assert(indexed.pending(second.id));
assert.deepEqual(pages.ready().pageIds, [first.id, second.id]);
assert(indexed.pending(second.id));
const pane = pages.attach("pane");
const original = pane.snapshot();
const visit = { kind: "page", id: second.id };
const createLayer = indexed.graph.createNodeWithId;
indexed.graph.createNodeWithId = () => { throw Error("Page unavailable"); };
try {
  assert.equal(pane.apply(pane.request(visit)).reason, "page-load");
  assert.deepEqual(pane.snapshot(), original);
  assert(indexed.pending(second.id));
} finally {
  indexed.graph.createNodeWithId = createLayer;
}
const loaded = pane.apply(pane.request(visit));
assert.deepEqual(pane.snapshot().rows.map(row => row.name), ["Unopened", "Second creation"]);
assert(!indexed.pending(second.id));
assert.equal(loaded.dirty, false);
assert.equal(loaded.revision, 0);
const layer = pane.snapshot().rows[0];
assert.equal(pane.apply(pane.request({ kind: "move", id: layer.id, x: 72, y: 11 })).revision, 1);
const reopened = await openArchive((await indexed.save()).data);
assert(reopened.pending(second.id));
reopened.load(second.id);
assert.equal(reopened.graph.getNode(layer.id).x, 72);
assert.equal(reopened.graph.getNode(frame.id).x, frame.x);
reopened.close();
pages.close();
indexed.close();

const archive = await openArchive(bytes);
assert(archive.pending(second.id));
archive.graph.updateNode(first.id, { name: "Changed" });
const saved = (await archive.save()).data;
const output = parseFigBuffer(saved.slice().buffer);
assert.deepEqual(JSON.parse(output.metaJSON), meta);
const records = output.nodeChanges;
assert.deepEqual(records.map(r => r.futureValue), parsed.nodeChanges.map(r => r.futureValue));
assert(archive.pending(second.id));
const partial = await figFormat.exportContent({
  graph: archive.graph, target: { scope: "node", nodeId: frame.id },
});
const subset = parseFigBuffer(partial.data.slice().buffer).nodeChanges;
assert(subset.some(r => r.name === "Export me"));
assert(!subset.some(r => r.name === "Unopened"));
assert(records.some(r => r.name === "Unopened"));
// Inject a failure after one layer was actually created, then retry the same page.
const ids = [...archive.graph.nodes.keys()];
const create = archive.graph.createNodeWithId;
let calls = 0;
archive.graph.createNodeWithId = function (...args) {
  if (++calls === 2) throw Error("Population interrupted");
  return create.apply(this, args);
};
try {
  assert.throws(() => archive.load(second.id), /Population interrupted/);
} finally {
  archive.graph.createNodeWithId = create;
}
assert(archive.pending(second.id));
assert.deepEqual([...archive.graph.nodes.keys()], ids);
assert.equal(archive.graph.getNode(first.id).name, "Changed");
assert(archive.load(second.id));
assert.equal(archive.graph.getChildren(second.id).length, 2);
archive.close();

const duplicate = await figFormat.writeDocument(libraryResourcesPastedTwice());
const repair = await openArchive(duplicate.data);
assert(repair.repaired);
const session = bindDocument("repair", repair.graph, undefined, repair.repaired);
const view = session.attach("test");
assert(view.snapshot().dirty);
session.beginSave().complete(false);
assert(view.snapshot().dirty);
const ticket = session.beginSave();
const fixed = await openArchive((await repair.save()).data);
assert(!fixed.repaired);
ticket.complete(true);
assert(!view.snapshot().dirty);
session.close();
fixed.close();
console.log("Passed future fields, deflate, scoped export, failed population retry and duplicate repair checkpoint");

// A late instance derives its state from the edited component, unlike a kept master.
const cards = new SceneGraph();
const component = cards.createNode("COMPONENT", cards.getPages()[0].id, { name: "Card" });
const label = cards.createNode("TEXT", component.id, { name: "Label", text: "Before" });
const uses = cards.addPage("Uses");
assert(cards.createInstance(component.id, uses.id));
const opened = await openArchive((await figFormat.writeDocument(cards)).data);
opened.graph.updateNode(label.id, { text: "After" });
function checkInstance(doc, name) {
  assert(doc.load(uses.id));
  const [instance] = doc.graph.getChildren(uses.id);
  assert.equal(doc.graph.getChildren(instance.id)[0].text, "After");
  if (name) assert.equal(instance.name, name);
  return instance;
}
const instance = checkInstance(opened);
const customName = "Card on Uses";
opened.graph.updateNode(instance.id, { name: customName });
const firstSave = (await opened.save()).data;
assert.deepEqual((await opened.save()).data, firstSave);
const copy = await openArchive(firstSave);
checkInstance(copy, customName);
copy.close();
opened.close();
console.log("Passed metadata extensions and edited component through lazy load, save and reopen");

// Imported layer links are expanded onto characters. The old layer field
// must not supply the link again on characters where it was removed.
{
  const source = new SceneGraph();
  const labels = ["Entire", "Partial", "Untouched"].map(name => source.createNode("TEXT", source.getPages()[0].id, {
    name, text: "AB test", textAutoResize: "NONE", fontFamily: "Inter",
  }));
  const empty = source.createNode("TEXT", source.getPages()[0].id, {
    name: "Empty", text: "", textAutoResize: "NONE", fontFamily: "Inter",
  });
  const original = parseFigBuffer((await figFormat.writeDocument(source)).data.slice().buffer);
  const url = "https://example.invalid/old";
  for (const record of original.nodeChanges.filter(r => r.type === "TEXT")) {
    record.hyperlink = { url };
    record.futureValue = "retained";
  }
  const before = writeFigArchive({
    schemaDeflated: deflateSync(encodeBinarySchema(schema)),
    kiwiData: codec.encodeMessage({ type: "NODE_CHANGES", sessionID: 0, ackID: 0, nodeChanges: original.nodeChanges }),
    thumbnailPNG: original.thumbnailPNG, metaJSON: original.metaJSON, compress: deflateSync,
  });
  const opened = await openArchive(before);
  const doc = bindDocument("layer-links", opened.graph);
  const view = doc.attach("writer");
  const links = archive => labels.map(({ id }) => archive.graph.getNode(id).styleRuns
    .filter(r => r.style.hyperlink).map(r => [r.start, r.length, r.style.hyperlink.value]));
  const full = [[0, 7, url]];
  assert.deepEqual(links(opened), [full, full, full]);
  for (const [i, end] of [0, 3].entries()) {
    const intent = { kind: "formatText", toggle: "link", id: labels[i].id, start: 0, end, input: "" };
    assert.equal(view.apply(view.request(intent)).revision, i + 1);
  }
  const expected = [[], [[3, 4, url]], full];
  assert.deepEqual(links(opened), expected);
  const typed = archive => archive.graph.getNode(empty.id);
  assert.equal(typed(opened).text, "");
  assert.deepEqual(typed(opened).styleRuns, []);
  const intent = { kind: "editText", id: empty.id, text: "hey", changes: [{ start: 0, end: 0, text: "hey" }] };
  assert.equal(view.apply(view.request(intent)).revision, 3);
  assert.equal(typed(opened).text, "hey");
  assert.ok(!typed(opened).styleRuns.some(run => run.style.hyperlink));
  const saved = (await opened.save()).data;
  const restored = await openArchive(saved);
  assert.deepEqual(links(restored), expected);
  assert.equal(typed(restored).text, "hey");
  assert.deepEqual(typed(restored).styleRuns.filter(run => run.style.hyperlink), [],
    "typing into an empty label must not restore the original layer link");
  const raw = parseFigBuffer(saved.slice().buffer).nodeChanges.filter(r => r.type === "TEXT");
  assert.deepEqual(raw.map(r => r.futureValue), ["retained", "retained", "retained", "retained"]);
  assert.deepEqual(raw.map(r => r.hyperlink?.url), [undefined, undefined, url, undefined]);
  restored.close();
  doc.close();
  opened.close();
  console.log("whole and partial layer link removal and empty label typing passed");
}

{
  const source = new SceneGraph();
  const collectionId = "VariableCollectionId:71:1", variableId = "VariableID:71:2", modeId = "71:3";
  source.addCollection({ id: collectionId, name: "Sizes", modes: [{ modeId, name: "Default" }],
    defaultModeId: modeId, variableIds: [] });
  source.addVariable({ id: variableId, name: "Display", type: "FLOAT", collectionId,
    valuesByMode: { [modeId]: 32 }, description: "", hiddenFromPublishing: false });
  const { id } = source.createNode("TEXT", source.getPages()[0].id, {
    text: "Sample", fontFamily: "Inter", fontSize: 32, width: 460, height: 140, textAutoResize: "NONE",
    boundVariables: { fontSize: variableId },
    styleRuns: [{ start: 5, length: 1, style: { boundVariables: { fontSize: variableId, lineHeight: variableId } } }],
  });
  const opened = await openArchive((await figFormat.writeDocument(source)).data);
  const doc = bindDocument("mixed-size", opened.graph);
  const view = doc.attach("writer");
  const send = intent => view.apply(view.request(intent));
  const metrics = archive => {
    const node = archive.graph.getNode(id);
    const last = getStyleAt(node.styleRuns, 5);
    return {
      fontSize: node.fontSize, layerBinding: node.boundVariables.fontSize,
      firstSize: getStyleAt(node.styleRuns, 0).fontSize ?? node.fontSize,
      lastSize: last.fontSize ?? node.fontSize, lineHeight: last.lineHeight,
      runBindings: last.boundVariables,
    };
  };
  const before = metrics(opened);
  assert.deepEqual([before.fontSize, before.firstSize, before.lastSize, before.lineHeight],
    [32, 32, 32, { value: 32, unit: "PIXELS" }]);
  assert.ok(before.layerBinding);
  assert.deepEqual(before.runBindings, { fontSize: before.layerBinding, lineHeight: before.layerBinding });
  assert.equal(send({ kind: "formatText", id, toggle: "fontSize", layer: true, start: 0, end: 0, input: 24 }).revision, 1);
  const detached = metrics(opened);
  assert.equal(send({ kind: "undo" }).revision, 2);
  assert.deepEqual(metrics(opened), before);
  assert.equal(send({ kind: "redo" }).revision, 3);
  const live = metrics(opened);
  assert.deepEqual(live, { ...before, fontSize: 24, layerBinding: undefined, firstSize: 24 });
  const restored = await openArchive((await opened.save()).data);
  assert.deepEqual(metrics(restored), detached, "mixed bound run metrics must match the initial detach on FIG reopen");
  assert.deepEqual(live, detached, "mixed bound run metrics must not change on Redo");
  restored.close();
  doc.close();
  opened.close();
  console.log("Mixed size and line-height run bindings survived layer detach, Undo, Redo and FIG reopen");
}

{
  const source = new SceneGraph(), page = source.getPages()[0].id;
  const sibling = source.createNode("RECTANGLE", page, { name: "Sibling" });
  const commandsBlob = new Uint8Array(37), coords = new DataView(commandsBlob.buffer);
  for (const [i, [x, y]] of [[0, 0], [1, 0], [1, 1], [0, 1]].entries()) {
    coords.setUint8(i * 9, i ? 2 : 1);
    coords.setFloat32(i * 9 + 1, x, true);
    coords.setFloat32(i * 9 + 5, y, true);
  }
  const { id } = source.createNode("TEXT", page, {
    name: "Truncated", text: "A long label", fontFamily: "Unavailable fixture face",
    width: 32, height: 24, textAutoResize: "NONE", textTruncation: "ENDING", maxLines: 1,
    derivedTextGlyphs: [{ commandsBlob, x: 0, y: 16, fontSize: 16, advance: 16, firstCharacter: 0, rotation: 0 }],
  });
  const opened = await openArchive((await figFormat.writeDocument(source)).data);
  const doc = bindDocument("truncation", opened.graph);
  const view = doc.attach("writer");
  const send = intent => view.apply(view.request(intent));
  const label = opened.graph.getNode(id);
  const outlines = label.derivedTextGlyphs;
  const raw = label.source.fig.rawNodeFields.derivedTextData;
  assert.equal(outlines.length, 1);
  assert.ok(raw);
  const toggle = { kind: "formatText", id, toggle: "textTruncation", layer: true, start: 0, end: 0 };
  assert.equal(send({ ...toggle, input: "ENDING" }).revision, 0);
  assert.deepEqual(label.derivedTextGlyphs, outlines);
  assert.equal(send({ ...toggle, input: "DISABLED" }).revision, 1);
  assert.equal(label.maxLines, 1);
  assert.equal(label.derivedTextGlyphs, null, "changing truncation alone retires the old live outlines");
  assert.equal(send({ kind: "undo" }).revision, 2);
  assert.equal(label.textTruncation, "ENDING");
  assert.deepEqual(label.derivedTextGlyphs, outlines);
  assert.deepEqual(label.source.fig.rawNodeFields.derivedTextData, raw);
  assert.equal(send({ kind: "redo" }).revision, 3);
  assert.equal(label.derivedTextGlyphs, null);
  for (const full of [false, true]) {
    if (full) {
      const { effect } = createShaderEffect({ components: [{ type: "WaveDistortion" }] });
      opened.graph.updateNode(sibling.id, { effects: [effect] });
    }
    const saved = await openArchive((await opened.save()).data);
    const restored = saved.graph.getNode(id);
    assert.equal(restored.textTruncation, "DISABLED");
    assert.equal(restored.maxLines, 1);
    assert.ok(!restored.derivedTextGlyphs?.length, "reopen must not resurrect the unavailable font's old outlines");
    saved.close();
    console.log("Truncation-only edit retired old outlines", full ? "full write" : "incremental write");
  }
  doc.close();
  opened.close();
}

// A late-loaded record and a shader-forced full write bypass field patches.
for (const late of [true, false]) {
  const graph = new SceneGraph();
  const first = graph.getPages()[0];
  graph.createNode("RECTANGLE", first.id, { name: "Sibling" });
  const page = late ? graph.addPage("Later") : first;
  graph.createNode("TEXT", page.id, { name: "Rotated", text: "One", textAutoResize: "HEIGHT",
    x: 180, y: 130, width: 160, height: 32, rotation: 30 });
  const opened = await openArchive((await figFormat.writeDocument(graph)).data);
  const doc = opened.graph;
  const sibling = doc.getChildren(doc.getPages()[0].id)[0];
  if (late) {
    doc.updateNode(sibling.id, { x: 12 });
    const later = doc.getPages()[1].id;
    assert(opened.pending(later));
    await opened.load(later);
  } else {
    const { effect } = createShaderEffect({ components: [{ type: "WaveDistortion" }] });
    doc.updateNode(sibling.id, { effects: [effect] });
  }
  const target = g => g.getChildren(g.getPages().at(-1).id).find(n => n.name === "Rotated");
  const label = target(doc);
  for (const height of [96, 32]) {
    doc.updateNode(label.id, { height, text: height === 96 ? "One\nTwo\nThree" : "One" });
    const saved = await openArchive((await opened.save()).data);
    if (late) await saved.load(saved.graph.getPages()[1].id);
    const restored = target(saved.graph);
    assert.equal(restored.height, height);
    assert(Math.abs(restored.x - 180) < 0.001 && Math.abs(restored.y - 130) < 0.001,
      JSON.stringify({ late, height, x: restored.x, y: restored.y }));
    saved.close();
  }
  opened.close();
  console.log("Rotated text resize and restore", late ? "late page" : "full write");
}

// Layers loaded after the first edit still keep fields the port does not model.
{
  const source = new SceneGraph();
  const first = source.getPages()[0];
  source.createNode("RECTANGLE", first.id, { name: "Early" });
  const later = source.addPage("Later");
  source.createNode("TEXT", later.id, { name: "Linked", text: "AB test", textAutoResize: "NONE", fontFamily: "Inter" });
  source.createNode("RECTANGLE", later.id, { name: "Resized", width: 40, height: 20 });
  source.createNode("RECTANGLE", later.id, { name: "Moved" });
  source.createNode("RECTANGLE", later.id, { name: "Deleted" });
  source.createNode("RECTANGLE", later.id, { name: "Untouched" });
  source.createNode("FRAME", later.id, { name: "Folder", width: 200, height: 200 });
  const pile = source.createNode("FRAME", later.id, { name: "Pile", width: 200, height: 200 });
  source.createNode("RECTANGLE", pile.id, { name: "Bottom" });
  source.createNode("RECTANGLE", pile.id, { name: "Top" });
  const card = source.createNode("COMPONENT", later.id, { name: "Card" });
  source.createNode("TEXT", card.id, { name: "Label", text: "Before" });
  source.updateNode(source.createInstance(card.id, later.id).id, { name: "Use" });
  const original = parseFigBuffer((await figFormat.writeDocument(source)).data.slice().buffer);
  const url = "https://example.invalid/old";
  for (const record of original.nodeChanges) {
    record.futureValue = "keep:" + record.name;
    if (record.name === "Linked") record.hyperlink = { url };
  }
  const input = writeFigArchive({
    schemaDeflated: deflateSync(encodeBinarySchema(schema)),
    kiwiData: codec.encodeMessage({ type: "NODE_CHANGES", sessionID: 0, ackID: 0, nodeChanges: original.nodeChanges }),
    thumbnailPNG: original.thumbnailPNG, metaJSON: original.metaJSON, compress: deflateSync,
  });
  const values = data => Object.fromEntries(parseFigBuffer(data.slice().buffer).nodeChanges
    .map(r => [r.name, r.futureValue]));
  const expected = values(input);
  delete expected.Deleted;
  // Loading the page before the edit is the control.
  for (const late of [false, true]) {
    const opened = await openArchive(input);
    const { graph } = opened;
    const [one, two] = graph.getPages();
    const named = name => graph.getChildren(two.id).find(n => n.name === name);
    if (!late) opened.load(two.id);
    graph.updateNode(graph.getChildren(one.id)[0].id, { x: 5 });
    assert.equal(opened.pending(two.id), late);
    opened.load(two.id);
    const use = named("Use"), moved = named("Moved"), folder = named("Folder");
    const doc = bindDocument("late", graph);
    const view = doc.attach("writer");
    view.apply(view.request({ kind: "page", id: two.id }));
    view.apply(view.request({ kind: "formatText", toggle: "link", id: named("Linked").id, start: 0, end: 3, input: "" }));
    graph.updateNode(named("Resized").id, { width: 64 });
    graph.reparentNode(moved.id, folder.id);
    graph.deleteNode(named("Deleted").id);
    // Core gives the untouched sibling a new position too.
    const pile = named("Pile");
    graph.insertChildAt(graph.getChildren(pile.id)[1].id, pile.id, 0);
    graph.updateNode(use.id, { x: 33 });
    const own = graph.getChildren(use.id)[0].id;
    graph.updateNode(own, { text: "Own" });
    recordInstanceOverride(graph, own, ["text"]);
    let data;
    for (const round of [1, 2]) {
      // The second save follows another edit to a layer already saved once.
      if (round === 2) graph.updateNode(named("Resized").id, { width: 80 });
      data = (await opened.save()).data;
      assert.deepEqual(values(data), expected, late ? "late" : "early");
    }
    const copy = await openArchive(data);
    copy.load(copy.graph.getPages()[1].id);
    const nodes = [...copy.graph.nodes.values()];
    const read = name => nodes.find(n => n.name === name);
    assert.equal(read("Resized").width, 80);
    assert.equal(read("Moved").parentId, read("Folder").id);
    assert.equal(read("Deleted"), undefined);
    assert.deepEqual(copy.graph.getChildren(read("Pile").id).map(n => n.name), ["Top", "Bottom"]);
    assert.equal(read("Use").x, 33);
    assert.equal(copy.graph.getChildren(read("Use").id)[0].text, "Own");
    assert.deepEqual(read("Linked").styleRuns.filter(r => r.style.hyperlink).map(r => [r.start, r.length]), [[3, 4]]);
    copy.close();
    doc.close();
    opened.close();
  }
  console.log("Passed unknown fields on layers edited after a late page load");
}

{
  // A redone move carries its edited-field marks, so a save writes the position the canvas shows.
  const source = new SceneGraph(), page = source.getPages()[0].id;
  const box = { width: 40, height: 24 };
  const ids = [
    source.createNode("RECTANGLE", page, { ...box, name: "Box", x: 10, y: 10 }),
    source.createNode("TEXT", page, { ...box, name: "Label", text: "Hi", textAutoResize: "NONE", x: 100, y: 10 }),
  ].map(node => node.id);
  const data = (await figFormat.writeDocument(source)).data;
  const fade = id => ({ kind: "opacity", id, value: 0.5, gesture: "picker" });
  const move = (id, step) => ({ kind: "move", id, x: 200 + step, y: 150 + step });
  const both = step => ({ kind: "batch", items: ids.map(id => move(id, step)) });
  const resize = { kind: "formatText", id: ids[1], toggle: "fontSize", layer: true, start: 0, end: 0, input: 24 };
  const orders = {
    "move alone": ids.map(id => move(id, 0)),
    "fade, then moves": [...ids.map(fade), ...ids.map(id => move(id, 0))],
    "move, fade, move": [move(ids[0], 0), fade(ids[0]), move(ids[0], 7), move(ids[1], 0), fade(ids[1]), move(ids[1], 7)],
    "fades, then two layers together": [...ids.map(fade), both(0)],
    "font size, then a move": [resize, move(ids[1], 0)],
  };
  const state = archive => ids.map(id => {
    const { x, y, opacity } = archive.graph.getNode(id);
    return [x, y, Math.round(opacity * 100)];
  });
  for (const [order, steps] of Object.entries(orders)) for (const early of [false, true]) {
    const opened = await openArchive(data);
    const doc = bindDocument(order, opened.graph);
    const view = doc.attach("writer");
    const send = intent => assert.equal(view.apply(view.request(intent)).reason, undefined, order);
    const reopened = async () => {
      const copy = await openArchive((await opened.save()).data);
      const values = state(copy);
      copy.close();
      return values;
    };
    const first = state(opened);
    steps.forEach(send);
    const edited = state(opened);
    if (early) assert.deepEqual(await reopened(), edited, order);
    for (const round of [1, 2]) {
      steps.forEach(() => send({ kind: "undo" }));
      assert.deepEqual(await reopened(), first, `${order}: undone, round ${round}`);
      steps.forEach(() => send({ kind: "redo" }));
      assert.deepEqual(state(opened), edited, order);
      assert.deepEqual(await reopened(), edited, `${order}: redone, round ${round}${early ? ", saved before Undo" : ""}`);
    }
    doc.close();
    opened.close();
  }
  console.log("Passed redone moves, text and opacity in saved FIGs");
}

{
  // Redoing an older edit alone leaves a still-undone move unmarked, so saved path text keeps its decorations.
  const source = new SceneGraph(), page = source.getPages()[0].id;
  const commandsBlob = new Uint8Array(37), coords = new DataView(commandsBlob.buffer);
  for (const [i, [x, y]] of [[0, 0], [1, 0], [1, 1], [0, 1]].entries()) {
    coords.setUint8(i * 9, i ? 2 : 1);
    coords.setFloat32(i * 9 + 1, x, true);
    coords.setFloat32(i * 9 + 5, y, true);
  }
  const zero = { x: 0, y: 0 };
  const network = { vertices: [{ x: 0, y: 20 }, { x: 60, y: 20 }],
    segments: [{ start: 0, end: 1, tangentStart: zero, tangentEnd: zero }], regions: [] };
  const label = source.createNode("TEXT", page, {
    name: "Along path", text: "I", width: 100, height: 40, textAutoResize: "NONE",
    textPathData: { network, normalizedSize: { x: 100, y: 40 }, tValue: 0, forward: true },
    derivedTextGlyphs: [{ commandsBlob, x: 10, y: 20, fontSize: 20, firstCharacter: 0, advance: 10, rotation: 0 }],
  });
  label.source.fig.rawNodeFields = {
    vectorData: { vectorNetworkBlob: { __openPencilFigmaBlob: encodeVectorNetworkBlob(network) },
      normalizedSize: { x: 100, y: 40 } },
    textPathStart: { tValue: 0, forward: true },
  };
  const id = label.id;
  const imported = await openArchive((await figFormat.writeDocument(source)).data);
  const { fig } = imported.graph.getNode(id).source;
  const decorations = [{ rects: [{ x: 10, y: 22, w: 10, h: 1 }] }];
  fig.rawNodeFields = { ...fig.rawNodeFields,
    derivedTextData: { ...fig.rawNodeFields.derivedTextData, decorations } };
  const data = (await figFormat.writeDocument(imported.graph)).data;
  imported.close();

  {
    const opened = await openArchive(data);
    const doc = bindDocument("path text move", opened.graph);
    const view = doc.attach("writer");
    const send = intent => assert.equal(view.apply(view.request(intent)).reason, undefined);
    const saved = async () => {
      const copy = await openArchive((await opened.save()).data);
      try {
        const { x, y, source } = copy.graph.getNode(id);
        return [x, y, source.fig.rawNodeFields.derivedTextData?.decorations];
      } finally {
        copy.close();
      }
    };
    try {
      const { x, y } = opened.graph.getNode(id);
      send({ kind: "move", id, x: x + 30, y: y + 20 });
      for (const round of [1, 2]) {
        send({ kind: "undo" });
        assert.deepEqual(await saved(), [x, y, decorations], `undone path text move, round ${round}`);
        send({ kind: "redo" });
        assert.deepEqual((await saved()).slice(0, 2), [x + 30, y + 20], `redone path text move, round ${round}`);
      }
      send({ kind: "move", id, x: x + 60, y: y + 40 });
      send({ kind: "undo" });
      assert.deepEqual((await saved()).slice(0, 2), [x + 30, y + 20], "undone second path text move");
      send({ kind: "undo" });
      send({ kind: "batch", items: [
        { kind: "move", id, x: x + 9, y },
        { kind: "batch", items: [{ kind: "move", id, x: x + 9, y: y + 5 }] },
      ] });
      assert.equal(view.apply(view.request({ kind: "redo" })).reason, "empty-history");
      assert.deepEqual((await saved()).slice(0, 2), [x + 9, y + 5], "new move after redo history was cleared");
      send({ kind: "undo" });
      assert.deepEqual(await saved(), [x, y, decorations], "undone nested path text move batch");
    } finally {
      doc.close();
      opened.close();
    }
    console.log("Passed path text decorations and position through move Undo and Redo");
  }

  const opened = await openArchive(data);
  const doc = bindDocument("path text", opened.graph);
  const view = doc.attach("writer");
  const send = intent => assert.equal(view.apply(view.request(intent)).reason, undefined);
  const saved = async () => {
    const copy = await openArchive((await opened.save()).data);
    const node = copy.graph.getNode(id);
    const values = [node.x, node.y, node.opacity, node.source.fig.rawNodeFields.derivedTextData?.decorations];
    copy.close();
    return values;
  };
  assert.ok(opened.graph.getNode(id).textPathData);
  const [x, y] = await saved();
  assert.deepEqual(await saved(), [x, y, 1, decorations]);
  send({ kind: "opacity", id, value: 0.5, gesture: "picker" });
  send({ kind: "move", id, x: x + 30, y: y + 20 });
  send({ kind: "undo" });
  send({ kind: "undo" });
  send({ kind: "redo" });
  assert.deepEqual(await saved(), [x, y, 0.5, decorations], "redone fade beside an undone move");
  doc.close();
  opened.close();
  console.log("Passed saved path text decorations beside an undone move");

  const stroke = { type: "SOLID", color: { r: 0.1, g: 0.2, b: 0.7, a: 1 }, weight: 2,
    opacity: 1, visible: true, align: "CENTER" };
  label.x = 190;
  label.y = 140;
  label.pluginData = [{ pluginId: "archive-control", key: "sentinel", value: "original" }];
  label.derivedTextGlyphs = [{ ...label.derivedTextGlyphs[0], x: -20, y: -10 }];
  for (const test of ["unstroked move", "stroked opacity", "stroked move"]) {
    label.strokes = test === "unstroked move" ? [] : [stroke];
    let bytes = (await figFormat.writeDocument(source)).data;
    const shape = ({ x, y, width, height, derivedTextGlyphs, textPathBox }) => ({
      origin: [x, y], size: [width, height], pathBox: textPathBox,
      localGlyphs: derivedTextGlyphs.map(glyph => [glyph.x, glyph.y]),
      pageGlyphs: derivedTextGlyphs.map(glyph => [x + glyph.x, y + glyph.y]),
    });
    let x = 164, y = 109, opacity = 1;
    for (const round of [1, 2]) {
      const opened = await openArchive(bytes);
      const doc = bindDocument(test, opened.graph);
      const view = doc.attach("writer");
      const send = intent => assert.equal(view.apply(view.request({ id, ...intent })).reason, undefined);
      const layer = opened.graph.getNode(id);
      const expected = () => ({
        origin: [x, y], size: [126, 71], pathBox: { x: 26, y: 31, width: 100, height: 40 },
        localGlyphs: [[6, 21]], pageGlyphs: [[x + 6, y + 21]],
      });
      try {
        assert.equal(layer.strokes.length, label.strokes.length);
        assert.equal(layer.strokeGeometry.length, 0);
        assert.deepEqual(shape(layer), expected(), `${test} round ${round}: before edit`);
        if (test.endsWith("move")) {
          x += 30;
          y += 20;
          send({ kind: "move", x, y });
        }
        if (test === "stroked opacity" || round === 2) {
          opacity -= 0.25;
          send({ kind: "opacity", value: opacity, gesture: "picker" });
        }
        if (test === "stroked move" && round === 2)
          opened.graph.updateNode(id, { pluginData: [{ ...layer.pluginData[0], value: "updated" }] });
        assert.deepEqual(shape(layer), expected(), `${test} round ${round}: live`);
        bytes = (await opened.save()).data;
        const reopened = await openArchive(bytes);
        try {
          const saved = reopened.graph.getNode(id);
          assert.deepEqual(shape(saved), expected(), `${test} round ${round}: reopened`);
          assert.equal(saved.opacity, opacity);
          assert.deepEqual(saved.pluginData.find(entry => entry.pluginId === "archive-control"), {
            pluginId: "archive-control", key: "sentinel",
            value: test === "stroked move" && round === 2 ? "updated" : "original",
          });
        } finally {
          reopened.close();
        }
      } finally {
        doc.close();
        opened.close();
      }
    }
    console.log(`Passed ${test}: two FIG round trips with fixed page and local glyph coordinates`);
  }
}
