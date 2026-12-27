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
