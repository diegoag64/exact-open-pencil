// Session variable intents against pinned Core on the reference's own FIG
// fixtures, through undo, save and reopen.
import { readFileSync } from "node:fs";
import { createEditor } from "@open-pencil/core";
import { withTextMeasurer } from "../../node_modules/@open-pencil/core/dist/layout/text/measurement.js";
import { openArchive } from "../../engine/archive.mjs";
import { bindDocument } from "../../engine/session.mjs";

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
}
const reject = (view, intent, reason) =>
  equal(measured(() => view.apply(view.request(intent))).reason, reason, "refusal");
const open = (name) => openArchive(readFileSync(process.env.FIXTURES + "/" + name + ".fig"));
const setValue = (id, modeId, value) => ({ kind: "variableValue", id, modeId, value });

// What the variables decide, and the links that say which variable decides it.
function state(graph) {
  const layers = [...graph.getAllNodes()].map((node) => [node.id, {
    text: node.text, width: node.width, height: node.height,
    paints: [...node.fills, ...node.strokes].map((paint) => paint.color),
    effects: node.effects.map((effect) => effect.color),
    bound: node.boundVariables, modes: node.variableModes, styles: [node.fillStyleId, node.textStyleId],
    computed: Object.values(node.boundVariables).map((id) => graph.resolveVariableForNode(node.id, id)),
  }]).sort(([a], [b]) => (a < b ? -1 : 1));
  const variables = [...graph.variables.values()].map(({ id, valuesByMode }) => [id, valuesByMode])
    .sort(([a], [b]) => (a < b ? -1 : 1));
  return { layers, variables };
}
// Saving can load further layers, so compare the layers the earlier state had.
const among = (before, after) => {
  const now = new Map(after.layers);
  return before.layers.map(([id]) => [id, now.get(id)]);
};
const changed = (before, after) => among(before, after).filter((layer, i) =>
  JSON.stringify(layer) !== JSON.stringify(before.layers[i])).length;

async function run(name, setup, edit) {
  const port = await open(name), reference = await open(name);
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
      const node = reference.graph.getNode(intent.id);
      source.updateNodeWithUndo(intent.id, { variableModes: { ...node.variableModes, [intent.collectionId]: intent.modeId } });
    });
    edits++;
    equal(state(port.graph), state(reference.graph), "edit " + edits);
  };
  const computed = edit({ graph: port.graph, view, both });
  const edited = state(port.graph);
  const reopened = await openArchive((await port.save()).data);
  // Saving can load layers into the graph, so the reference saves too.
  await reference.save();
  equal(state(reopened.graph).variables, edited.variables, "reopened values");
  const kept = new Map(state(reopened.graph).layers);
  for (const [id, layer] of edited.layers) {
    const { bound, modes, styles, computed } = layer;
    const { bound: b, modes: m, styles: s, computed: c } = kept.get(id) ?? {};
    equal([b, m, s, c], [bound, modes, styles, computed], "reopened " + id);
  }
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
  // Core lays bound layers out again on undo, so a layer whose saved geometry
  // its own layout does not reproduce stays reflowed. Count those.
  const links = (state) => among(original, state).map(([id, { paints, effects, bound, modes, styles, computed }]) =>
    [id, paints, effects, bound, modes, styles, computed]);
  equal(links(restored), links(original), "undone links");
  computed.reflowedAfterUndo = changed(original, restored);
  equal(view.snapshot().dirty, false, "dirty");
  const undone = await openArchive((await port.save()).data);
  equal(state(undone.graph).variables, original.variables, "reopened undo");
  equal(links(state(undone.graph)), links(original), "reopened undo links");
  for (const item of [session, port, reference, reopened, undone]) item.close();
  console.log(name, JSON.stringify({ edits, affectedLayers: changed(original, edited), ...computed }));
}

// The file's collections are library copies, so the alias that changes is a
// local token pointing into them. Both documents get the same one.
function addLocal(graph) {
  graph.addCollection({ id: "900:1", name: "Local", defaultModeId: "900:2",
    modes: [{ modeId: "900:2", name: "Mode 1" }], variableIds: [] });
  graph.addVariable({ id: "900:3", name: "accent", type: "COLOR", collectionId: "900:1",
    valuesByMode: { "900:2": { aliasId: "1:14" } }, description: "", hiddenFromPublishing: false });
}

await run("gold-preview", addLocal, ({ graph, view, both }) => {
  const [page] = graph.getPages();
  const frame = graph.getChildren(page.id).find((node) => node.childIds.length);
  const theme = "1:8", primary = "1:14", blue = "1:11", fuchsia = "1:12", amber = "1:13", local = "900:3";
  const seen = () => [page.id, frame.id].map((id) => view.resolveVariable(id, local).value);
  const color = (id) => graph.resolveVariable(id);
  const before = seen();
  const mode = (id, modeId) => both({ kind: "variableMode", id, collectionId: theme, modeId });
  mode(page.id, "291946:0");
  mode(frame.id, "292051:0");
  equal(seen(), [color(fuchsia), color(amber)], "nested modes");
  both(setValue(local, "900:2", { aliasId: blue }));
  equal(seen(), [color(blue), color(blue)], "first alias");
  both(setValue(local, "900:2", { expression: "COMPOSE_COLOR", color: { aliasId: primary }, opacity: 50 }));
  equal(seen(), [fuchsia, amber].map((id) => ({ ...color(id), a: 0.5 })), "second alias");
  reject(view, setValue(primary, "292051:0", { aliasId: blue }), "read-only");
  reject(view, setValue(local, "900:2", { aliasId: local }), "cycle");
  return { before, after: seen() };
});

await run("variable-override-precedence", () => {}, ({ graph, view, both }) => {
  const [label] = graph.variables.keys();
  const [collection] = graph.variableCollections.values();
  const bound = [...graph.getAllNodes()].filter((node) => node.boundVariables.text === label);
  const texts = () => bound.map((node) => graph.getNode(node.id).text);
  const before = texts();
  both(setValue(label, collection.defaultModeId, "Button-md"));
  both(setValue(label, collection.defaultModeId, "Button-lg"));
  reject(view, setValue(label, collection.defaultModeId, { aliasId: label }), "cycle");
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
