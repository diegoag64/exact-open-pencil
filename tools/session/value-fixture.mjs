import assert from "node:assert/strict";
import { join } from "node:path";
import { createEditor } from "@open-pencil/core";
import { figFormat } from "@open-pencil/core/io";
import { SceneGraph } from "@open-pencil/scene-graph";
import { createShaderEffect, withShaderPaints } from "@open-pencil/scene-graph/shaders";

const [, work] = process.argv;
const graph = new SceneGraph();
const [page] = graph.getPages();
const red = { r: 1, g: 0, b: 0, a: 1 }, blue = { r: 0, g: 0, b: 1, a: 1 };
const gray = { r: 0.5, g: 0.5, b: 0.5, a: 1 }, white = { r: 1, g: 1, b: 1, a: 1 };
const day = "910:2", night = "910:3", theme = "910:1";
graph.addCollection({ id: theme, name: "Theme", defaultModeId: day,
  modes: [{ modeId: day, name: "Day" }, { modeId: night, name: "Night" }], variableIds: [] });
const add = (id, name, type, dayValue, nightValue = dayValue, collectionId = theme, extra = {}) =>
  graph.addVariable({ id, name, type, collectionId, description: "", hiddenFromPublishing: false,
    valuesByMode: collectionId === theme ? { [day]: dayValue, [night]: nightValue } : { "920:2": dayValue }, ...extra });
add("910:4", "Brand", "COLOR", red, blue);
add("910:5", "Accent", "COLOR", { aliasId: "910:4" });
add("910:6", "CardWidth", "FLOAT", 24, 32);
add("910:7", "Shown", "BOOLEAN", true);
add("910:8", "Title", "STRING", "Hi", "Go");
add("910:9", "Radius", "FLOAT", 0);
add("910:10", "Alternate", "COLOR", { r: 1, g: 0, b: 1, a: 1 }, { r: 0, g: 1, b: 1, a: 1 });
add("910:11", "Dependent", "COLOR", { aliasId: "910:5" }, red);
add("910:12", "Broken", "COLOR", { aliasId: "910:13" });
add("910:13", "Broken target", "COLOR", { aliasId: "910:12" });
add("910:14", "Computed width", "FLOAT",
  { expression: "FORMULA", type: "FLOAT", value: { operator: "subtract", operands: [{ aliasId: "910:6" }, 8] } }, 20);
add("910:15", "Duration", "TIMING", 0.15, 0);
add("910:16", "Transition", "EASING", { easing: "INOUT_CUBIC" }, {
  easing: "CUSTOM_SPRING", spring: { stiffness: 120, damping: 12, mass: 1, type: "PHYSICAL", platform: "ANDROID" },
});
add("910:17", "Linked transition", "EASING", { aliasId: "910:16" });
add("910:18", "Delay", "TIMING", 0.5, undefined, theme, { valuesByMode: { [day]: 0.5 } });
add("910:19", "Light spring", "EASING", {
  easing: "CUSTOM_SPRING", spring: { stiffness: 0.5, damping: 2, mass: 0.0625, type: "PHYSICAL", platform: "IOS_WEB" },
});
graph.addCollection({ id: "920:1", name: "Library", key: "library-collection", defaultModeId: "920:2",
  modes: [{ modeId: "920:2", name: "Default" }], variableIds: [] });
add("920:3", "Locked", "COLOR", gray, gray, "920:1", { key: "library-variable" });
add("920:4", "Locked alias", "COLOR", { aliasId: "920:3" }, gray, "920:1", { key: "library-alias" });
add("920:5", "Locked width", "FLOAT",
  { expression: "FORMULA", type: "FLOAT", value: { operator: "add", operands: [16, 4] } }, 20, "920:1", { key: "library-width" });
add("920:6", "Locked curve", "EASING", { easing: "LINEAR" }, null, "920:1", { key: "library-curve" });

const solid = color => [{ type: "SOLID", color, opacity: 1, visible: true }];
const frame = graph.createNode("FRAME", page.id, { name: "Parent", width: 120, height: 120,
  variableModes: { [theme]: night }, fills: solid(white) });
const shape = (name, y, variableId, x = 10) => {
  const node = graph.createNode("RECTANGLE", frame.id, { name, x, y, width: 32, height: 20, fills: solid(gray) });
  graph.bindVariable(node.id, "fills/0/color", variableId);
  return node;
};
const child = shape("Child", 10, "910:5");
graph.bindVariable(child.id, "width", "910:6");
graph.bindVariable(child.id, "visible", "910:7");
const sibling = shape("Sibling", 40, "910:4");
graph.bindVariable(sibling.id, "topLeftRadius", "910:9");
shape("Fixed", 70, "920:3");
graph.bindVariable(shape("Library alias", 70, "920:4", 50).id, "width", "920:5");
shape("Unresolved", 95, "910:12");
graph.bindVariable(shape("Formula", 40, "910:4", 72).id, "width", "910:14");
const text = graph.createNode("TEXT", page.id, { name: "Label", x: 0, y: 140, text: "Go",
  textAutoResize: "WIDTH_AND_HEIGHT", width: 20, height: 16, fills: solid({ r: 0, g: 0, b: 0, a: 1 }) });
graph.bindVariable(text.id, "text", "910:8");
const { data } = await figFormat.writeDocument(graph);
await Bun.write(join(work, "values.fig"), data);

// Pin Parent to the old default so Child must still inherit Day after the switch.
const { graph: defaults } = await figFormat.readDocument({ name: "Values.fig", data });
defaults.addMode("920:1", "920:7", "Alternate");
defaults.updateNode(text.id, { text: "Hi" });
const defaultEditor = createEditor({ graph: defaults });
defaultEditor.updateNodeWithUndo(frame.id, { variableModes: { [theme]: day } }, "Set mode");
await Bun.write(join(work, "defaults.fig"), (await figFormat.writeDocument(defaults)).data);
const originalValues = structuredClone(defaults.variables);
function checkDefault(scene, first) {
  const collection = scene.variableCollections.get(theme);
  assert.equal(collection.defaultModeId, first);
  assert.deepEqual(collection.modes.map(mode => mode.modeId), first === day ? [day, night] : [night, day]);
  assert.equal(scene.getNode(frame.id).variableModes[theme], day);
  assert.equal(scene.getNode(child.id).variableModes[theme], undefined);
  assert.equal(scene.getNodeVariableModeId(child.id, theme), day);
  assert.equal(scene.resolveVariableForNode(child.id, "910:6"), 24);
  assert.deepEqual(scene.resolveVariableForNode(child.id, "910:5"), red);
  assert.equal(scene.getNodeVariableModeId(text.id, theme), first);
  assert.equal(scene.resolveVariableForNode(text.id, "910:8"), first === day ? "Hi" : "Go");
  if (scene === defaults) assert.deepEqual(scene.variables, originalValues);
}
checkDefault(defaults, day);
defaultEditor.setDefaultMode(theme, night);
checkDefault(defaults, night);
defaultEditor.undo.undo();
checkDefault(defaults, day);
defaultEditor.undo.redo();
checkDefault(defaults, night);
const saved = await figFormat.writeDocument(defaults);
checkDefault((await figFormat.readDocument({ name: "Defaults.fig", data: saved.data })).graph, night);
console.log("Core Set as default reordered modes, switched Label and kept explicit and inherited Day through history and FIG reopen");

// Compare the complete collection and variable map through Core history.
const editor = createEditor({ graph });
const original = structuredClone(graph.variableCollections.get(theme));
const variables = structuredClone(graph.variables);
const bindings = structuredClone(child.boundVariables);
function checkCollection(name, nightName = "Night", addedId, source = day) {
  const modes = original.modes.map(mode => mode.modeId === night ? { ...mode, name: nightName } : mode);
  const expected = structuredClone(variables);
  if (addedId) {
    modes.push({ modeId: addedId, name: source === day ? "Mode 3" : `${nightName} copy` });
    for (const variable of expected.values()) {
      if (variable.collectionId !== theme) continue;
      const values = variable.valuesByMode;
      values[addedId] = values[source] ?? Object.values(values)[0];
    }
  }
  assert.deepEqual(graph.variableCollections.get(theme), { ...original, name, modes });
  assert.deepEqual(graph.variables, expected);
  assert.deepEqual(graph.getNode(child.id).boundVariables, bindings);
  assert.equal(graph.getNode(frame.id).variableModes[theme], night);
  assert.equal(graph.getNodeVariableModeId(child.id, theme), night);
}
editor.renameCollection(theme, "Product colors");
checkCollection("Product colors");
editor.undo.undo();
checkCollection("Theme");
editor.undo.redo();
checkCollection("Product colors");
console.log("Core collection rename, undo and redo preserved variables, bindings and inherited Night");
editor.renameMode(theme, night, "Midnight");
checkCollection("Product colors", "Midnight");
editor.undo.undo();
checkCollection("Product colors");
editor.undo.redo();
checkCollection("Product colors", "Midnight");
console.log("Core mode rename, undo and redo preserved variables, bindings and mode IDs");
const addedId = editor.addMode(theme);
assert.ok(addedId && addedId !== day && addedId !== night);
checkCollection("Product colors", "Midnight", addedId);
editor.undo.undo();
checkCollection("Product colors", "Midnight");
editor.undo.redo();
checkCollection("Product colors", "Midnight", addedId);
console.log("Core Add mode copied Day values and aliases and preserved inherited Midnight through history");
editor.undo.undo();
const copyId = editor.duplicateMode(theme, night);
assert.ok(copyId && copyId !== day && copyId !== night);
checkCollection("Product colors", "Midnight", copyId, night);
editor.undo.undo();
checkCollection("Product colors", "Midnight");
editor.undo.redo();
checkCollection("Product colors", "Midnight", copyId, night);
console.log("Core Duplicate mode copied Midnight values and aliases and preserved inherited Midnight through history");

// A shader effect over a layer whose corner radius and visibility are bound.
const effects = new SceneGraph();
effects.addCollection({ id: theme, name: "Theme", defaultModeId: day,
  modes: [{ modeId: day, name: "Day" }, { modeId: night, name: "Night" }], variableIds: [] });
for (const [id, name, type, value] of [["910:9", "Radius", "FLOAT", 0], ["910:7", "Shown", "BOOLEAN", true]])
  effects.addVariable({ id, name, type, collectionId: theme, description: "", hiddenFromPublishing: false,
    valuesByMode: { [day]: value, [night]: value } });
const shaded = effects.createNode("FRAME", effects.getPages()[0].id, { name: "Shaded", width: 100, height: 100,
  fills: solid(white) });
const corner = effects.createNode("RECTANGLE", shaded.id, { name: "Corner", width: 40, height: 40, fills: solid(gray) });
effects.bindVariable(corner.id, "topLeftRadius", "910:9");
effects.bindVariable(corner.id, "visible", "910:7");
const { shader, effect } = createShaderEffect({ components: [{ type: "WaveDistortion" }] });
effects.updateNode(shaded.id, { effects: [effect],
  pluginData: withShaderPaints(shaded, shaded.fills, [shader], [effect]) });
await Bun.write(join(work, "effects.fig"), (await figFormat.writeDocument(effects)).data);
