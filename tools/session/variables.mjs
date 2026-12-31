// Session variable intents against pinned Core on the reference's own FIG
// fixtures, through undo, save and reopen.
import { readFileSync } from "node:fs";
import { createEditor, executeAtomicTool } from "@open-pencil/core";
import { FigmaAPI } from "@open-pencil/core/figma-api";
import { figFormat } from "@open-pencil/core/io";
import { parseFigFile, populateAllFigPages, stopFigReaderWorker } from "@open-pencil/core/io/formats/fig";
import { fontManager } from "@open-pencil/core/text";
import { SceneGraph } from "@open-pencil/scene-graph";
import { defaultVariableValue, resolveVariableInModes } from "@open-pencil/scene-graph/variables";
import { characterStyles } from "../../node_modules/@open-pencil/core/dist/text/character/style.js";
import { releaseFigArchive } from "../../node_modules/@open-pencil/core/dist/kiwi/fig/session/archive/access.js";
import { withTextMeasurer } from "../../node_modules/@open-pencil/core/dist/layout/text/measurement.js";
import { openArchive } from "../../engine/archive.mjs";
import { bindDocument } from "../../engine/session.mjs";
import { layerVariableValues } from "../../engine/variables.mjs";

function equal(actual, expected, label = "") {
  const [a, b] = [actual, expected].map((value) => JSON.stringify(value, (_, v) =>
    v && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort(([x], [y]) => (x < y ? -1 : 1))) : v));
  if (a !== b) throw Error(label + " " + JSON.stringify({ actual, expected }).slice(0, 600));
}
// Text keeps its saved box, so layout differs only by what the variables change.
const measured = (run) => withTextMeasurer((node) => ({ width: node.width, height: node.height }), run);
function send(view, intent) {
  const result = measured(() => view.apply(view.request(intent)));
  if (result.reason) throw Error(JSON.stringify({ intent, result }));
  return result;
}
const reject = (view, intent, reason) =>
  equal(measured(() => view.apply(view.request(intent))).reason, reason, "refusal");
const open = (name) => openArchive(readFileSync(process.env.FIXTURES + "/" + name + ".fig"));
const setValue = (id, modeId, value) => ({ kind: "variableValue", id, modeId, value });
const fieldValue = (node, field) => field.split("/").reduce((value, key) => value?.[key], node);

// What the variables decide, and the links that say which variable decides it.
function state(graph) {
  const layers = [...graph.getAllNodes()].map((node) => [node.id, {
    text: node.text, width: node.width, height: node.height,
    paints: [...node.fills, ...node.strokes].map((paint) => paint.color),
    effects: node.effects.map((effect) => effect.color),
    bound: node.boundVariables, modes: node.variableModes,
    styles: [node.fillStyleId, node.strokeStyleId, node.textStyleId, node.effectStyleId, node.gridStyleId],
    fields: Object.fromEntries(Object.keys(node.boundVariables).map(field => [field, fieldValue(node, field)])),
    computed: Object.fromEntries(Object.entries(node.boundVariables).map(([field, id]) =>
      [field, graph.resolveVariableForNode(node.id, id) ?? null])),
  }]).sort(([a], [b]) => (a < b ? -1 : 1));
  const variables = [...graph.variables.values()].map(({ id, valuesByMode, deleted }) => [id, valuesByMode, !!deleted])
    .sort(([a], [b]) => (a < b ? -1 : 1));
  const collections = [...graph.variableCollections.values()].map(({ id, deleted }) => [id, !!deleted])
    .sort(([a], [b]) => (a < b ? -1 : 1));
  return { layers, variables, collections };
}
// Saving can load further layers, so compare the layers the earlier state had.
const among = (before, after) => {
  const now = new Map(after.layers);
  return before.layers.map(([id]) => [id, now.get(id)]);
};
const changed = (before, after) => among(before, after).filter((layer, i) =>
  JSON.stringify(layer) !== JSON.stringify(before.layers[i]));

async function compareExports(port, reference, name, label) {
  const exact = await openArchive((await port.save()).data);
  try {
    const core = await parseFigFile((await figFormat.writeDocument(reference.graph)).data, { populate: "first-page" });
    try {
      for (const page of exact.graph.getPages()) await exact.load(page.id);
      populateAllFigPages(core);
      const { layers, ...resources } = state(exact.graph);
      const { layers: expected, ...coreResources } = state(core);
      equal(resources, coreResources, name + " " + label + " resources");
      equal(layers.map(([id]) => id), expected.map(([id]) => id), name + " " + label + " layer IDs");
      for (const [i, [id, { styles, ...layer }]] of layers.entries()) {
        const { styles: coreStyles, ...coreLayer } = expected[i][1];
        equal(styles, coreStyles, name + " " + label + " style links " + id);
        equal(layer, coreLayer, name + " " + label + " layer " + id);
      }
      return { layers, ...resources };
    } finally {
      stopFigReaderWorker(core);
    }
  } finally {
    exact.close();
  }
}

async function run(name, setup, edit) {
  const port = await open(name), reference = await open(name);
  for (const archive of [port, reference])
    for (const page of archive.graph.getPages()) await archive.load(page.id);
  setup(port.graph);
  setup(reference.graph);
  const source = createEditor({ graph: reference.graph });
  const session = bindDocument(name, port.graph);
  const view = session.attach("writer");
  const original = state(port.graph);
  equal(original, state(reference.graph), "opened");
  let edits = 0;
  const both = (intent) => {
    // Without a measurer the session refuses rather than estimate text.
    equal(view.apply(view.request(intent)).reason, "unmeasured-text", "unmeasured");
    send(view, intent);
    measured(() => {
      if (intent.kind === "variableValue") return source.updateVariableValue(intent.id, intent.modeId, intent.value);
      if (intent.kind === "variableCollectionRemove") return source.removeCollection(intent.collectionId);
      const node = reference.graph.getNode(intent.id);
      source.updateNodeWithUndo(intent.id, { variableModes: { ...node.variableModes, [intent.collectionId]: intent.modeId } });
    });
    edits++;
    equal(state(port.graph), state(reference.graph), "edit " + edits);
  };
  const cycle = (nodeId, id, modeId) => {
    const before = state(port.graph), history = view.snapshot();
    const value = { aliasId: id };
    reject(view, setValue(id, modeId, value), "cycle");
    equal(view.snapshot(), history, "cycle leaves history unchanged");
    equal(state(port.graph), before, "cycle leaves the graph unchanged");
    const graph = reference.graph;
    let diagnostic;
    try {
      resolveVariableInModes(graph, id, collection => graph.getNodeVariableModeId(nodeId, collection),
        new Set(), undefined, new Map([[id, value]]));
    } catch (error) {
      diagnostic = error.code;
    }
    equal(diagnostic, "cycle", "Core cycle");
  };
  const checkpoint = async label => {
    const edited = state(port.graph);
    const reopened = await compareExports(port, reference, name, label);
    equal(reopened.variables, edited.variables, "reopened values");
    equal(reopened.collections, edited.collections, "reopened collections");
    const kept = new Map(reopened.layers);
    for (const [id, layer] of edited.layers) {
      const { bound, modes, styles, computed } = layer;
      const { bound: b, modes: m, styles: s, computed: c } = kept.get(id) ?? {};
      equal([b, m, s, c], [bound, modes, styles, computed], "reopened " + id);
    }
    return edited;
  };
  const computed = await edit({ graph: port.graph, view, both, cycle, checkpoint });
  const edited = await checkpoint("reopened edits");
  equal(view.apply(view.request({ kind: "undo" })).reason, "unmeasured-text", "unmeasured undo");
  for (let i = 0; i < edits; i++) {
    send(view, { kind: "undo" });
    measured(() => source.undo.undo());
    const theirs = new Map(state(reference.graph).layers);
    for (const [id, layer] of state(port.graph).layers) equal(layer, theirs.get(id), "undo " + i + " " + id);
    equal(state(port.graph), state(reference.graph), "undo " + i);
  }
  const restored = state(port.graph);
  equal(restored.variables, original.variables, "undone values");
  equal(restored.collections, original.collections, "undone collections");
  // Core lays bound layers out again on undo, so a layer whose saved geometry
  // its own layout does not reproduce stays reflowed. Count those.
  const links = (state) => among(original, state).map(([id, { paints, effects, bound, modes, styles, computed }]) =>
    [id, paints, effects, bound, modes, styles, computed]);
  equal(links(restored), links(original), "undone links");
  computed.reflowedAfterUndo = changed(original, restored).length;
  equal(view.snapshot().dirty, false, "dirty");
  const undone = await compareExports(port, reference, name, "reopened undo");
  equal(undone.variables, original.variables, "reopened undo");
  equal(undone.collections, original.collections, "reopened undo collections");
  equal(links(undone), links(original), "reopened undo links");
  const affected = changed(original, edited);
  const affectedStyled = affected.filter(([, layer]) => layer.styles.some(Boolean)).length;
  if (name === "gold-preview" && !affectedStyled) throw Error("No affected layers linked to a style");
  for (const item of [session, port, reference]) item.close();
  console.log(name, JSON.stringify({ edits, affectedLayers: affected.length, affectedStyled, ...computed }));
}

// The file's collections are library copies, so the alias that changes is a
// local token pointing into them. Both documents get the same one.
function addLocal(graph) {
  graph.addCollection({ id: "900:1", name: "Local", defaultModeId: "900:2",
    modes: [{ modeId: "900:2", name: "Mode 1" }], variableIds: [] });
  graph.addVariable({ id: "900:3", name: "accent", type: "COLOR", collectionId: "900:1",
    valuesByMode: { "900:2": { aliasId: "1:14" } }, description: "", hiddenFromPublishing: false });
}

await run("gold-preview", graph => {
  addLocal(graph);
  const [page] = graph.getPages();
  const frame = graph.getChildren(page.id).find(node => node.childIds.length);
  const fill = graph.createNode("RECTANGLE", frame.id, {
    fills: [{ type: "SOLID", color: graph.resolveVariable("1:11"), opacity: 1, visible: true }] }, "900:4");
  graph.bindVariable(fill.id, "fills/0/color", "900:3");
}, async ({ graph, view, both, cycle, checkpoint }) => {
  const [page] = graph.getPages();
  const frame = graph.getChildren(page.id).find((node) => node.childIds.length);
  const theme = "1:8", primary = "1:14", blue = "1:11", fuchsia = "1:12", amber = "1:13", local = "900:3";
  const fill = graph.getChildren(frame.id).find(node => node.boundVariables["fills/0/color"] === local);
  const alias = () => layerVariableValues(graph, fill).find(variable => variable.id === local).modes[0].alias;
  const seen = () => [page.id, frame.id].map((id) => view.resolveVariable(id, local).value);
  const color = (id) => graph.resolveVariable(id);
  const before = seen();
  const mode = (id, modeId) => both({ kind: "variableMode", id, collectionId: theme, modeId });
  mode(page.id, "291946:0");
  mode(frame.id, "292051:0");
  equal(seen(), [color(fuchsia), color(amber)], "nested modes");
  both(setValue(local, "900:2", { aliasId: fuchsia }));
  equal(seen(), [color(fuchsia), color(fuchsia)], "retargeted alias");
  both(setValue(local, "900:2", { aliasId: blue }));
  equal(seen(), [color(blue), color(blue)], "first alias");
  equal(alias()?.id, blue, "projected retarget");
  const { detachValue } = alias();
  equal(detachValue, color(blue), "resolved detach value");
  both(setValue(local, "900:2", detachValue));
  equal(seen(), [color(blue), color(blue)], "detached alias keeps its resolved value");
  equal(alias(), undefined, "detached mode no longer projects an alias");
  both(setValue(local, "900:2", { expression: "COMPOSE_COLOR", color: { aliasId: primary }, opacity: 50 }));
  equal(seen(), [fuchsia, amber].map((id) => ({ ...color(id), a: 0.5 })), "second alias");
  reject(view, setValue(primary, "292051:0", { aliasId: blue }), "read-only");
  cycle(fill.id, local, "900:2");
  const after = seen();
  await checkpoint("reopened mode and alias edits");
  both({ kind: "variableCollectionRemove", collectionId: "900:1" });
  equal(graph.variableCollections.get("900:1")?.deleted, true, "collection marked deleted");
  equal(graph.variables.get(local)?.deleted, true, "alias marked deleted");
  equal(seen(), after, "deleted collection keeps resolution");
  reject(view, setValue(local, "900:2", { aliasId: blue }), "unknown-variable");
  return { before, after, cycle: "refused", deletedCollection: "retained" };
});

await run("variable-override-precedence", () => {}, ({ graph, both, cycle }) => {
  const [label] = graph.variables.keys();
  const [collection] = graph.variableCollections.values();
  const bound = [...graph.getAllNodes()].filter((node) => node.boundVariables.text === label);
  const texts = () => bound.map((node) => graph.getNode(node.id).text);
  const before = texts();
  both(setValue(label, collection.defaultModeId, "Button-md"));
  both(setValue(label, collection.defaultModeId, "Button-lg"));
  cycle(bound[0].id, label, collection.defaultModeId);
  return { before, after: texts() };
});

// Each bindable field kind, on layers added to a fixture, survives save and reopen.
{
  const port = await open("variable-override-precedence"), reference = await open("variable-override-precedence");
  const paint = { type: "SOLID", visible: true, opacity: 1, color: { r: 0, g: 1, b: 0, a: 1 } };
  const setup = (graph) => {
    const [page] = graph.getPages();
    graph.addCollection({ id: "900:1", name: "Local", defaultModeId: "900:2",
      modes: [{ modeId: "900:2", name: "Mode 1" }], variableIds: [] });
    for (const [id, type, value] of [["900:3", "FLOAT", 24], ["900:4", "COLOR", { r: 1, g: 0, b: 0, a: 1 }],
      ["900:5", "STRING", "Bound"], ["900:6", "BOOLEAN", true], ["900:7", "STRING", "Inter"]])
      graph.addVariable({ id, name: id, type, collectionId: "900:1", valuesByMode: { "900:2": value },
        description: "", hiddenFromPublishing: false });
    const frame = graph.createNode("FRAME", page.id, { id: "900:10", name: "bound frame", width: 100, height: 100,
      layoutMode: "HORIZONTAL", fills: [paint], strokes: [{ ...paint, weight: 1, align: "INSIDE" }],
      effects: [{ type: "DROP_SHADOW", visible: true, color: { r: 0, g: 0, b: 0, a: 0.25 },
        offset: { x: 0, y: 2 }, radius: 4, spread: 0, blendMode: "NORMAL" }] });
    const label = graph.createNode("TEXT", frame.id, { id: "900:11", name: "bound label", text: "Sample",
      textAutoResize: "NONE", width: 80, height: 20 });
    const component = graph.createNode("COMPONENT", page.id, { id: "900:12", name: "bound component",
      width: 40, height: 40 });
    graph.createNode("RECTANGLE", component.id, { id: "900:13", name: "bound child", width: 20, height: 20,
      fills: [paint] });
    const instance = graph.createInstance(component.id, page.id, { id: "900:14" });
    return [frame.id, label.id, graph.getChildren(instance.id)[0].id];
  };
  const [frame, label, copy] = setup(port.graph);
  equal(setup(reference.graph), [frame, label, copy], "ids");
  const source = createEditor({ graph: reference.graph });
  const session = bindDocument("bindings", port.graph);
  const view = session.attach("writer");
  const fields = {
    [frame]: {
      "900:3": ["width", "height", "minWidth", "maxWidth", "minHeight", "maxHeight", "opacity",
        "topLeftRadius", "topRightRadius", "bottomLeftRadius", "bottomRightRadius", "borderTopWeight",
        "borderBottomWeight", "borderLeftWeight", "borderRightWeight", "paddingLeft", "paddingRight",
        "paddingTop", "paddingBottom", "itemSpacing", "counterAxisSpacing", "gridRowGap", "gridColumnGap",
        "strokeWeight", "cornerRadius", "x", "y", "rotation", "effects/0/radius", "effects/0/spread",
        "effects/0/offsetX", "effects/0/offsetY"],
      "900:4": ["fills/0/color", "strokes/0/color", "effects/0/color"],
      "900:6": ["visible"],
    },
    [label]: { "900:3": ["fontSize", "letterSpacing", "lineHeight"], "900:5": ["text"], "900:7": ["fontFamily"] },
    [copy]: { "900:3": ["width"], "900:4": ["fills/0/color"] },
  };
  const bound = (graph) => [frame, label, copy].map((id) => graph.getNode(id).boundVariables);
  let edits = 0;
  for (const [id, byVariable] of Object.entries(fields))
    for (const [variableId, names] of Object.entries(byVariable))
      for (const field of names) {
        send(view, { kind: "variableBinding", id, field, variableId });
        measured(() => source.bindVariable(id, field, variableId));
        equal(state(port.graph), state(reference.graph), "bind " + field);
        edits++;
      }
  const expected = structuredClone(bound(port.graph));
  const reopened = await openArchive((await port.save()).data);
  equal(bound(reopened.graph), expected, "reopened bindings");
  for (let i = 0; i < edits; i++) send(view, { kind: "undo" });
  equal(bound(port.graph), [{}, {}, {}], "undone bindings");
  const undone = await openArchive((await port.save()).data);
  equal(bound(undone.graph), [{}, {}, {}], "reopened undone bindings");
  for (const item of [session, port, reference, reopened, undone]) item.close();
  console.log("bindings", JSON.stringify({ edits }));
}

// Shared styles made by the session stay linked through save and reopen, and an
// update reaches a user on a page that has not been opened.
{
  const paint = (r) => [{ type: "SOLID", visible: true, opacity: 1, color: { r, g: 0, b: 0, a: 1 } }];
  const loadAll = async (port) => {
    for (const page of port.graph.getPages()) await port.load(page.id);
    const layer = (name) => [...port.graph.getAllNodes()].find((node) => node.name === name);
    const style = port.graph.getAllNodes().filter((node) => node.name === "Brand").toArray();
    return { near: layer("near"), far: layer("far"), styles: style };
  };
  const linked = ({ near, far, styles }, red) => {
    equal(styles.length, 1, "style kept");
    for (const node of [near, far]) {
      equal(node.fillStyleId, styles[0].source.id, "linked " + node.name);
      equal(node.fills[0].color.r, red, "painted " + node.name);
    }
  };
  const port = await open("gold-preview");
  const [near, far] = ["near", "far"].map((name) => {
    const page = port.graph.addPage(name + " page");
    return [page.id, port.graph.createNode("RECTANGLE", page.id, { name, fills: paint(1) }).id];
  });
  let session = bindDocument("styles", port.graph);
  let view = session.attach("writer");
  send(view, { kind: "page", id: near[0] });
  const made = measured(() => view.apply(view.request(
    { kind: "styleCreate", id: near[1], styleType: "FILL", name: "Brand" }))).created;
  for (const [page, id] of [near, far]) {
    send(view, { kind: "page", id: page });
    send(view, { kind: "styleApply", id, styleKind: "fill", styleId: made });
  }
  const saved = (await port.save()).data;
  session.close();
  const reopened = await openArchive(saved);
  const page = reopened.graph.getPages().find((page) => page.name === "near page").id;
  await reopened.load(page);
  equal(reopened.pending(reopened.graph.getPages().find((page) => page.name === "far page").id), true, "unopened");
  const [source] = reopened.graph.getChildren(page);
  const styleId = source.fillStyleId;
  reopened.graph.updateNode(source.id, { fills: paint(0.25) });
  session = bindDocument("styles", reopened.graph);
  view = session.attach("writer");
  send(view, { kind: "page", id: page });
  send(view, { kind: "styleUpdate", styleId, id: source.id });
  const updated = await openArchive((await reopened.save()).data);
  linked(await loadAll(updated), 0.25);
  send(view, { kind: "undo" });
  const undone = await openArchive((await reopened.save()).data);
  linked(await loadAll(undone), 1);
  for (const item of [session, port, reopened, updated, undone]) item.close();
  console.log("styles", JSON.stringify({ updatedOnUnopenedPage: true }));

  const exact = await openArchive(saved);
  const core = await parseFigFile(saved, { populate: "first-page" });
  const project = (graph, keepsStyle, label) => {
    const nodes = [...graph.getAllNodes()];
    const brand = nodes.filter(node => node.sharedStyleType === "FILL" && node.name === "Brand");
    equal(brand.length, Number(keepsStyle), label + " style catalog");
    return ["near", "far"].map(name => {
      const node = nodes.find(node => node.name === name);
      equal(node.fillStyleId, brand[0]?.source.id ?? null, label + " " + name + " link");
      equal(node.fills[0].color.r, 1, label + " " + name + " paint");
      return [node.fills, node.boundVariables];
    });
  };
  session = bindDocument("remove style", exact.graph);
  try {
    view = session.attach("writer");
    await exact.load(page);
    const farPage = exact.graph.getPages().find(page => page.name === "far page").id;
    equal(exact.pending(farPage), true, "removal starts with far page unopened");
    const exactId = exact.graph.getChildren(page)[0].fillStyleId;
    populateAllFigPages(core);
    const editor = createEditor({ graph: core });
    const figma = new FigmaAPI(core);
    const coreStyle = figma.getStyleById(core.getChildren(page)[0].fillStyleId);
    send(view, { kind: "styleRemove", styleId: exactId });
    measured(() => editor.recordEdit({ label: "Remove style", pageId: page }, () => coreStyle.remove()));
    for (const keepsStyle of [false, true]) {
      if (keepsStyle) {
        send(view, { kind: "undo" });
        measured(() => editor.undo.undo());
      }
      const portCopy = await openArchive((await exact.save()).data);
      const coreCopy = await parseFigFile((await figFormat.writeDocument(core)).data, { populate: "first-page" });
      try {
        populateAllFigPages(portCopy.graph);
        populateAllFigPages(coreCopy);
        const label = keepsStyle ? "reopened undo" : "reopened removal";
        equal(project(portCopy.graph, keepsStyle, label), project(coreCopy, keepsStyle, "Core " + label), label);
      } finally {
        portCopy.close();
        stopFigReaderWorker(coreCopy);
      }
    }
    console.log("styles: removal and undo match Core after independent FIG reopen on two pages");
  } finally {
    session.close();
    exact.close();
    stopFigReaderWorker(core);
  }
}

// Independent plugin edits and archive round trips for a range and its shared style.
{
  const name = "Text binding witness";
  const seed = await open("gold-preview");
  let port, reference;
  function setup(graph) {
    const [page] = graph.getPages();
    const figma = new FigmaAPI(graph);
    figma.currentPage = figma.getNodeById(page.id);
    graph.addCollection({ id: "900:1", name, defaultModeId: "900:2",
      modes: [{ modeId: "900:2", name: "Day" }, { modeId: "900:3", name: "Night" }], variableIds: [] });
    graph.addVariable({ id: "900:4", name: "Type size", type: "FLOAT", collectionId: "900:1",
      valuesByMode: { "900:2": 24, "900:3": 32 }, description: "", hiddenFromPublishing: false });
    const make = (suffix, extra) => graph.createNode("TEXT", page.id, {
      name: name + suffix, text: "abc def", fontFamily: "Inter", fontSize: 14, textAutoResize: "NONE", ...extra,
    });
    const layer = make(" layer", { variableModes: { "900:1": "900:3" } }), range = make(" range");
    const later = graph.addPage(name + " page");
    const far = graph.createNode("TEXT", later.id, {
      name: name + " far", text: "far", fontFamily: "Inter", fontSize: 14, textAutoResize: "NONE",
    });
    const style = figma.createTextStyle();
    style.name = name;
    style.fontSize = 14;
    const fill = figma.createPaintStyle();
    fill.name = name + " paint";
    fill.paints = [{ type: "SOLID", color: { r: 1, g: 0, b: 0 } }];
    figma.getNodeById(layer.id).textStyleId = style.id;
    figma.getNodeById(range.id).setRangeTextStyleId(0, 3, style.id);
    figma.getNodeById(far.id).textStyleId = style.id;
  }
  const named = (graph, suffix) => [...graph.getAllNodes()].find(node => node.name === name + suffix);
  function target(graph) {
    const figma = new FigmaAPI(graph);
    figma.currentPage = figma.getNodeById(graph.getPages()[0].id);
    const range = named(graph, " range");
    return { range, style: figma.getStyleById(named(graph, "").source.id), figma };
  }
  const isLoaded = fontManager.isStyleLoaded;
  fontManager.isStyleLoaded = family => family === "Inter";
  try {
    setup(seed.graph);
    const { data } = await seed.save();
    port = await openArchive(data);
    reference = await openArchive(data);
    const late = port.graph.getPages().find(page => page.name === name + " page").id;
    equal(port.pending(late), true, "text style user initially unopened");
    for (const page of reference.graph.getPages()) await reference.load(page.id);
    const exact = target(port.graph), source = target(reference.graph);
    const editor = createEditor({ graph: reference.graph });
    const session = bindDocument(name, port.graph), view = session.attach("writer");
    const state = (graph) => {
      const [style, layer, range, far] = ["", " layer", " range", " far"].map(suffix => named(graph, suffix));
      return {
        style: [style.fontSize, style.boundVariables.fontSize ?? null],
        layer: [layer.fontSize, layer.textStyleId === style.source.id],
        far: far && [far.fontSize, far.textStyleId === style.source.id],
        range: [0, 4, 6].map(i => {
          const [current] = characterStyles(range, i, i + 1);
          return [current.fontSize, current.textStyleId === style.source.id, current.boundVariables?.fontSize ?? null];
        }),
      };
    };
    const both = (intent, execute) => {
      send(view, intent);
      measured(() => executeAtomicTool(editor, source.figma, {
        name, execution: { kind: "sync", mutation: "properties" }, execute,
      }, {}));
      const actual = state(port.graph), expected = state(reference.graph);
      equal(actual.far ? actual : { ...actual, far: undefined },
        actual.far ? expected : { ...expected, far: undefined }, intent.kind);
    };
    const original = state(reference.graph);
    const variable = { id: "900:4" };
    both({ kind: "variableBinding", id: exact.range.id, start: 4, end: 6, field: "fontSize", variableId: variable.id },
      () => source.figma.getNodeById(source.range.id).setRangeBoundVariable(4, 6, "fontSize", variable));
    both({ kind: "styleBinding", styleId: exact.style.id, field: "fontSize", variableId: variable.id },
      () => source.style.setBoundVariable("fontSize", variable));
    const bound = state(port.graph);
    equal(bound, {
      style: [24, "900:4"], layer: [32, true],
      far: [24, true],
      range: [[24, true, null], [24, false, "900:4"], [14, false, null]],
    }, "edited witnesses");
    const roundTrip = async expected => {
      const saved = [];
      for (const archive of [port, reference]) {
        const reopened = await openArchive((await archive.save()).data);
        await reopened.load(late);
        saved.push(state(reopened.graph));
        reopened.close();
      }
      equal(saved, [expected, expected], "reopened like Core");
    };
    await roundTrip(bound);
    for (let i = 0; i < 2; i++) {
      send(view, { kind: "undo" });
      measured(() => editor.undo.undo());
      equal(state(port.graph), state(reference.graph), "undo like Core");
    }
    await roundTrip(original);
    both({ kind: "styleBinding", styleId: exact.style.id, field: "fontSize", variableId: variable.id },
      () => source.style.setBoundVariable("fontSize", variable));
    const rangeState = graph => {
      const node = named(graph, " range");
      const styles = new Map([...graph.getAllNodes()].filter(node => node.sharedStyleType)
        .map(node => [node.source.id, node.name]));
      return characterStyles(node, 0, node.text.length).map(style => [
        style.fontSize, style.fills[0]?.color, styles.get(style.textStyleId), styles.get(style.fillStyleId),
      ]);
    };
    const sourceRange = source.figma.getNodeById(source.range.id);
    const originalRange = rangeState(port.graph);
    both({ kind: "styleApplyRange", id: exact.range.id, styleKind: "text", styleId: exact.style.id, start: 4, end: 6 },
      () => sourceRange.setRangeTextStyleId(4, 6, source.style.id));
    both({ kind: "styleApplyRange", id: exact.range.id, styleKind: "fill",
      styleId: named(port.graph, " paint").source.id, start: 4, end: 6 },
    () => sourceRange.setRangeFillStyleId(4, 6, named(reference.graph, " paint").source.id));
    const appliedRange = rangeState(port.graph);
    equal(appliedRange, rangeState(reference.graph), "range styles match Core");
    equal(appliedRange.slice(4, 6), Array(2).fill([24, { r: 1, g: 0, b: 0, a: 1 }, name, name + " paint"]));
    equal([appliedRange.slice(0, 4), appliedRange[6]], [originalRange.slice(0, 4), originalRange[6]],
      "untouched characters keep their original styles");
    for (const [label, expected] of [["apply", appliedRange], ["undo", originalRange]]) {
      if (label === "undo") {
        for (let i = 0; i < 2; i++) {
          send(view, { kind: "undo" });
          measured(() => editor.undo.undo());
        }
      }
      const reopened = await openArchive((await port.save()).data);
      const core = await parseFigFile((await figFormat.writeDocument(reference.graph)).data, { populate: "first-page" });
      try {
        equal(rangeState(reopened.graph), rangeState(core), label + " matches independently reopened Core FIG");
        equal(rangeState(reopened.graph), expected, label + " survives FIG reopen");
      } finally {
        reopened.close();
        stopFigReaderWorker(core);
      }
    }
    console.log("range styles: text and fill application and undo match Core after independent FIG reopen");
    session.close();
    console.log("text bindings", JSON.stringify({ bound, undoEdits: 2, reopenedLikeCore: true }));
  } finally {
    fontManager.isStyleLoaded = isLoaded;
    seed.close();
    port?.close();
    reference?.close();
  }
}

// Variable and style edits can reach baked path lettering on an unopened page.
{
  const seed = await open("circle-text");
  let port;
  try {
    const path = [...seed.graph.getAllNodes()].find(node => node.textPathData && node.derivedTextGlyphs?.length);
    const late = seed.graph.addPage("Unopened lettering").id;
    seed.graph.reparentNode(path.id, late);
    seed.graph.addCollection({
      id: "900:1", name: "Lettering", defaultModeId: "900:2", variableIds: [],
      modes: [{ modeId: "900:2", name: "Default" }],
    });
    seed.graph.addVariable({
      id: "900:3", collectionId: "900:1", name: "Size", type: "FLOAT",
      valuesByMode: { "900:2": path.fontSize }, description: "", hiddenFromPublishing: false,
    });
    const style = new FigmaAPI(seed.graph).createTextStyle();
    style.name = "Path lettering witness";
    seed.graph.updateNode(path.id, {
      boundVariables: { ...path.boundVariables, fontSize: "900:3" },
      styleRuns: [{ start: 0, length: path.text.length, style: { textStyleId: style.id } }],
      derivedTextGlyphs: path.derivedTextGlyphs,
    });
    const { data } = await seed.save();
    port = await openArchive(data);
    equal(port.pending(late), true, "path lettering page initially unopened");
    const doc = bindDocument("unopened lettering", port.graph);
    try {
      const view = doc.attach("writer");
      const before = view.snapshot();
      const intent = setValue("900:3", "900:2", path.fontSize + 8);
      reject(view, intent, "invalid");
      equal(view.snapshot(), before, "refusal leaves the current view and history unchanged");
      const lettering = graph => {
        const { fontSize, textPathData, derivedTextGlyphs, boundVariables } = graph.getNode(path.id);
        return { fontSize, textPathData, derivedTextGlyphs, boundVariables };
      };
      const original = await openArchive(data);
      try {
        await original.load(late);
        await port.load(late);
        const expected = lettering(original.graph);
        equal(!!expected.textPathData && !!expected.derivedTextGlyphs?.length, true, "FIG holds baked lettering");
        equal(expected.boundVariables.fontSize, "900:3", "FIG holds the shaping binding");
        equal(lettering(port.graph), expected, "untouched lettering after the refusal");
        equal(port.graph.variables.get("900:3").valuesByMode["900:2"], expected.fontSize, "unchanged value");
        console.log("Unopened FIG page: variableValue refused; path and", expected.derivedTextGlyphs.length,
          "baked glyphs preserved with value, revision and history unchanged");
      } finally {
        original.close();
      }
    } finally {
      doc.close();
    }
    const tokens = await openArchive(data);
    const tokenDoc = bindDocument("unopened lettering tokens", tokens.graph);
    try {
      const view = tokenDoc.attach("writer");
      const before = view.snapshot();
      equal(tokens.pending(late), true, "token import begins before the path page loads");
      reject(view, { kind: "designTokensImport", files: [{
        path: "Lettering/Default.tokens.json",
        text: JSON.stringify({ Size: { $type: "number", $value: path.fontSize + 8 } }),
      }] }, "invalid");
      equal(tokens.pending(late), false, "token import inspected the unopened path page");
      const lettering = tokens.graph.getNode(path.id), expected = port.graph.getNode(path.id);
      equal([lettering.textPathData, lettering.derivedTextGlyphs], [expected.textPathData, expected.derivedTextGlyphs]);
      equal(tokens.graph.variables.get("900:3").valuesByMode["900:2"], expected.fontSize, "unchanged value");
      equal(view.snapshot(), before, "token refusal leaves the current view and history unchanged");
      console.log("Unopened FIG page: designTokensImport refused; baked glyphs, value, revision and history preserved");
    } finally {
      tokenDoc.close();
      tokens.close();
    }
    const removal = await openArchive(data);
    const styleDoc = bindDocument("unopened lettering style", removal.graph);
    try {
      const view = styleDoc.attach("writer"), before = view.snapshot();
      const styleId = [...removal.graph.getAllNodes()].find(node =>
        node.sharedStyleType === "TEXT" && node.name === "Path lettering witness").source.id;
      equal(removal.pending(late), true, "removal begins before the path page loads");
      reject(view, { kind: "styleRemove", styleId }, "invalid");
      const lettering = removal.graph.getNode(path.id), expected = port.graph.getNode(path.id);
      equal(lettering.styleRuns.some(run => run.style.textStyleId === styleId), true, "FIG holds the range style");
      equal([lettering.textPathData, lettering.derivedTextGlyphs], [expected.textPathData, expected.derivedTextGlyphs]);
      equal(new FigmaAPI(removal.graph).getStyleById(styleId)?.name, "Path lettering witness");
      equal(view.snapshot(), before, "removal refusal leaves the current view and history unchanged");
      console.log("Unopened FIG page: styleRemove refused; range link and baked lettering preserved");
    } finally {
      styleDoc.close();
      removal.close();
    }
  } finally {
    port?.close();
    seed.close();
  }
}

{
  let next = 0;
  const seed = new SceneGraph(() => "910:" + ++next);
  const collection = seed.createCollection("Local");
  const first = collection.defaultModeId, second = seed.createMode(collection.id, "Night");
  const [page] = seed.getPages();
  const layer = seed.createNode("RECTANGLE", page.id, { name: "Width witness", width: 16, height: 24 });
  const bytes = (await figFormat.writeDocument(seed)).data;
  const port = await openArchive(bytes), core = await parseFigFile(bytes, { populate: "first-page" });
  const source = createEditor({ graph: core });
  const session = bindDocument("new variables in FIG", port.graph);
  const view = session.attach("writer");
  const project = (graph, idFor = id => id) => {
    const { variableIds, modes } = graph.variableCollections.get(collection.id);
    const node = graph.getNode(layer.id);
    return { modes, variableIds: variableIds.map(idFor), variables: [...graph.variables.values()].map(
      ({ id, name, type, collectionId, deleted, valuesByMode, description, hiddenFromPublishing }) =>
        ({ id: idFor(id), name, type, collectionId, deleted: !!deleted, valuesByMode, description, hiddenFromPublishing }))
      .sort(({ id: a }, { id: b }) => (a < b ? -1 : 1)),
      layer: [node.width, node.variableModes, node.boundVariables] };
  };
  const before = project(port.graph);
  const compare = (label, coreId) => {
    equal(project(port.graph), project(core, coreId), label);
    const { undo, redo } = view.snapshot();
    equal([undo, redo], [source.undo.undoLabel, source.undo.redoLabel], label + " history");
  };
  const reopenTwice = async (label, coreId, archive = port, sourceGraph = core, writeCore = graph => figFormat.writeDocument(graph)) => {
    let exact = (await archive.save()).data, reference = (await writeCore(sourceGraph)).data;
    const expected = project(sourceGraph, coreId);
    for (let i = 1; i <= 2; i++) {
      const portCopy = await openArchive(exact);
      const coreCopy = await parseFigFile(reference, { populate: "first-page" });
      try {
        equal(project(portCopy.graph), expected, label + " port reopen " + i);
        equal(project(coreCopy, coreId), expected, label + " Core reopen " + i);
        if (i === 1) {
          exact = (await portCopy.save()).data;
          reference = (await writeCore(coreCopy)).data;
        }
      } finally {
        portCopy.close();
        stopFigReaderWorker(coreCopy);
      }
    }
  };
  try {
    const created = [];
    for (const [type, name] of [
      ["COLOR", "New color"], ["FLOAT", "New number"], ["STRING", "New text"],
      ["BOOLEAN", "New boolean"], ["EASING", "New easing"], ["TIMING", "New timing"],
    ]) {
      const { created: id } = send(view, { kind: "variableAdd", type, collectionId: collection.id });
      source.addVariable({ id, name, type, collectionId: collection.id,
        valuesByMode: { [first]: defaultVariableValue(type), [second]: defaultVariableValue(type) },
        description: "", hiddenFromPublishing: false });
      created.push(id);
      compare("added " + type);
    }
    const width = created[1];
    send(view, setValue(width, second, 48));
    source.updateVariableValue(width, second, 48);
    send(view, { kind: "variableMode", id: layer.id, collectionId: collection.id, modeId: second });
    source.updateNodeWithUndo(layer.id, { variableModes: { [collection.id]: second } }, "Apply variable mode");
    send(view, { kind: "variableBinding", id: layer.id, field: "width", variableId: width });
    source.bindVariable(layer.id, "width", width);
    compare("bound a new variable");
    equal(port.graph.getNode(layer.id).width, 48, "the selected mode drives the layer");
    const total = created.length + 3;
    for (let i = 0; i < total; i++) {
      send(view, { kind: "undo" });
      source.undo.undo();
      compare("undo " + i);
    }
    equal(project(port.graph), before, "undo removes the variables rather than leaving tombstones");
    await reopenTwice("undone");
    for (let i = 0; i < total; i++) {
      send(view, { kind: "redo" });
      source.undo.redo();
      compare("redo " + i);
    }
    await reopenTwice("redone and bound");
    console.log("Variable creation FIG: six types, bound edit, nine undo/redo steps and two reopens of each state match Core");
    send(view, { kind: "variableRename", variableId: width, name: "  Layout/Wide  " });
    source.renameVariable(width, "Layout/Wide");
    compare("renamed bound variable");
    await reopenTwice("renamed");
    send(view, { kind: "undo" });
    source.undo.undo();
    compare("undo rename");
    await reopenTwice("rename undone");
    send(view, { kind: "redo" });
    source.undo.redo();
    compare("redo rename");
    await reopenTwice("rename redone");
    console.log("Variable rename FIG: name, IDs, values and bound width match Core through undo, redo and two reopens per state");
    send(view, { kind: "variableRemove", variableId: width });
    source.removeVariable(width);
    equal(port.graph.variables.get(width)?.deleted, true, "retained deleted record");
    compare("removed bound variable");
    equal(port.graph.variableCollections.get(collection.id).variableIds, created.filter(id => id !== width),
      "removed only from the live order");
    equal(port.graph.getNode(layer.id).boundVariables, { width }, "retained width binding");
    await reopenTwice("removed");
    send(view, { kind: "undo" });
    source.undo.undo();
    compare("undo removal");
    await reopenTwice("removal undone");
    send(view, { kind: "redo" });
    source.undo.redo();
    compare("redo removal");
    await reopenTwice("removal redone");
    console.log("Variable removal FIG: tombstone, live order, mode and binding match Core through undo, redo and two reopens per state");
    send(view, { kind: "undo" });
    source.undo.undo();
    const intent = { kind: "variableDuplicate", variableId: width, name: "Layout/Wide copy" };
    const { created: duplicate } = send(view, intent);
    const referenceDuplicate = source.duplicateVariable(width, intent.name);
    const coreId = id => id === referenceDuplicate ? duplicate : id;
    equal(port.graph.variableCollections.get(collection.id).variableIds,
      [...created.slice(0, 2), duplicate, ...created.slice(2)], "copy next to the original");
    equal(port.graph.getNode(layer.id).boundVariables, { width }, "copy leaves the source binding in place");
    compare("duplicated bound variable", coreId);
    await reopenTwice("duplicated", coreId);
    send(view, { kind: "undo" });
    source.undo.undo();
    compare("undo duplication", coreId);
    await reopenTwice("duplication undone", coreId);
    send(view, { kind: "redo" });
    source.undo.redo();
    compare("redo duplication", coreId);
    await reopenTwice("duplication redone", coreId);
    console.log("Variable duplication FIG: independent IDs, live order, mode values and original binding match Core through undo, redo and two reopens per state");
    send(view, { kind: "undo" });
    source.undo.undo();
    const { created: primitive } = send(view, { kind: "variableAdd", collectionId: collection.id, type: "FLOAT", value: 48 });
    const alias = { aliasId: primitive };
    send(view, setValue(width, second, alias));
    const beforeOrder = [...created, primitive], afterOrder = [width, ...beforeOrder.filter(id => id !== width)];
    const saved = (await port.save()).data;
    const orderPort = await openArchive(saved), orderCore = await parseFigFile(saved, { populate: "first-page" });
    const reorderSession = bindDocument("reorder existing FIG variables", orderPort.graph);
    const writer = reorderSession.attach("writer"), editor = createEditor({ graph: orderCore });
    try {
      const original = project(orderPort.graph);
      equal(original.variableIds, beforeOrder, "initial live order for reorder");
      equal(original.layer, [48, { [collection.id]: second }, { width }], "bound mode for reorder");
      equal(original.variables.find(({ id }) => id === width).valuesByMode[second], alias, "bound alias for reorder");
      send(writer, { kind: "variableReorder", collectionId: collection.id, variableId: width, index: 0 });
      editor.setVariableOrder(collection.id, afterOrder);
      const retained = await parseFigFile((await figFormat.writeDocument(orderCore)).data, { populate: "first-page" });
      try {
        equal(project(retained), original, "pinned Core retained patch keeps the old order");
        console.log("Pinned Core retained FIG patch keeps the old variable order");
      } finally {
        stopFigReaderWorker(retained);
      }
      const writeFull = graph => {
        populateAllFigPages(graph);
        releaseFigArchive(graph);
        return figFormat.writeDocument(graph);
      };
      const checkOrder = async (label, variableIds) => {
        const actual = project(orderPort.graph);
        equal(actual, { ...original, variableIds }, label + " changes only order");
        equal(actual, project(orderCore), label + " matches Core");
        await reopenTwice(label, undefined, orderPort, orderCore, writeFull);
      };
      await checkOrder("reordered", afterOrder);
      send(writer, { kind: "undo" });
      editor.undo.undo();
      await checkOrder("reorder undone", beforeOrder);
      send(writer, { kind: "redo" });
      editor.undo.redo();
      await checkOrder("reorder redone", afterOrder);
      console.log("Variable reorder FIG: order, alias, values and bound width match Core through undo, redo and two reopens per state");
    } finally {
      reorderSession.close();
      orderPort.close();
      stopFigReaderWorker(orderCore);
    }
    const groupPort = await openArchive(saved), groupCore = await parseFigFile(saved, { populate: "first-page" });
    const groupSession = bindDocument("move existing FIG variables to a group", groupPort.graph);
    const groupWriter = groupSession.attach("writer"), groupEditor = createEditor({ graph: groupCore });
    const variableIds = [width, primitive];
    const groupIntent = { kind: "variableMoveToGroup", variableIds, group: " Brand / Primary " };
    const label = "Move variables to group";
    try {
      const original = project(groupPort.graph);
      const move = (intent, path) => {
        send(groupWriter, intent);
        groupEditor.undo.runBatch(label, () => {
          for (const id of variableIds) {
            const name = groupCore.variables.get(id).name;
            const leaf = name.slice(name.lastIndexOf("/") + 1);
            const next = path ? `${path}/${leaf}` : leaf;
            if (name !== next) groupEditor.renameVariable(id, next);
          }
        });
      };
      const checkGroup = async (state, names, revision, undo, redo) => {
        const expected = { ...original, variables: original.variables.map(variable => {
          const index = variableIds.indexOf(variable.id);
          return index < 0 ? variable : { ...variable, name: names[index] };
        }) };
        equal(project(groupPort.graph), expected, state + " changes only names");
        equal(project(groupCore), expected, state + " matches Core");
        const current = groupWriter.snapshot();
        equal([current.revision, current.undo, current.redo], [revision, undo, redo], state + " history");
        equal([current.undo, current.redo], [groupEditor.undo.undoLabel, groupEditor.undo.redoLabel], state + " Core history");
        await reopenTwice(state, undefined, groupPort, groupCore);
      };
      move(groupIntent, "Brand/Primary");
      const grouped = ["Brand/Primary/Wide", "Brand/Primary/New number"];
      await checkGroup("moved to nested group", grouped, 1, label, null);
      move({ ...groupIntent, group: "" }, "");
      const ungrouped = ["Wide", "New number"];
      await checkGroup("moved to no group", ungrouped, 2, label, null);
      send(groupWriter, { kind: "undo" });
      groupEditor.undo.undo();
      await checkGroup("group move undone", grouped, 3, label, label);
      send(groupWriter, { kind: "undo" });
      groupEditor.undo.undo();
      await checkGroup("original names restored", ["Layout/Wide", "New number"], 4, null, label);
      send(groupWriter, { kind: "redo" });
      groupEditor.undo.redo();
      await checkGroup("nested move redone", grouped, 5, label, label);
      send(groupWriter, { kind: "redo" });
      groupEditor.undo.redo();
      await checkGroup("no-group move redone", ungrouped, 6, label, null);
      console.log("Variable group move FIG: names, order, alias, values and bound width match Core through undo, redo and two reopens per state");
    } finally {
      groupSession.close();
      groupPort.close();
      stopFigReaderWorker(groupCore);
    }
  } finally {
    session.close();
    port.close();
    stopFigReaderWorker(core);
  }
}

// A deleted collection keeps its variables and aliases; nothing flattens them.
{
  const port = await open("gold-preview");
  addLocal(port.graph);
  createEditor({ graph: port.graph }).removeCollection("1:8");
  const session = bindDocument("deleted", port.graph);
  const view = session.attach("writer");
  const [page] = port.graph.getPages();
  const value = view.resolveVariable(page.id, "900:3");
  reject(view, setValue("1:14", "38463:3", { aliasId: "1:11" }), "unknown-variable");
  reject(view, setValue("900:3", "900:2", { aliasId: "1:14" }), "missing-variable");
  const reopened = await openArchive((await port.save()).data);
  equal(reopened.graph.variables.get("900:3").valuesByMode, { "900:2": { aliasId: "1:14" } }, "alias");
  console.log("deleted collection", JSON.stringify({ resolved: value.value ?? value.unresolved }));
  session.close();
  reopened.close();
  port.close();
}
