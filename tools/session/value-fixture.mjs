import assert from "node:assert/strict";
import { join } from "node:path";
import { CompletionContext } from "@codemirror/autocomplete";
import { EditorState } from "@codemirror/state";
import { cssValueDialect } from "./src/components/variables/formula-field/dialects/css.ts";
import { createEditor } from "@open-pencil/core";
import { figFormat } from "@open-pencil/core/io";
import { publishLibraryInDocument } from "@open-pencil/core/library";
import { SceneGraph, TOKEN_UNITS } from "@open-pencil/scene-graph";
import { createShaderEffect, withShaderPaints } from "@open-pencil/scene-graph/shaders";
import { defaultVariableValue, formatVariableFormula } from "@open-pencil/scene-graph/variables";
import { cssReferenceCandidates, parseTokenValueText, reorderedVariableIds, tokenValueText } from "./src/app/editor/tokens/model.ts";
import { SCOPES_BY_TYPE, scopeLabel } from "./src/app/editor/tokens/scopes.ts";
import { variablesMessageDefaults } from "./packages/vue/src/i18n/messages/variables/panel.ts";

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
add("920:3", "Locked", "COLOR", gray, gray, "920:1", { key: "library-variable", description: "Managed by the library." });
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

const renameGraph = (await figFormat.readDocument({ name: "Rename.fig", data })).graph;
renameGraph.addVariable({ id: "920:7", name: "File-owned", type: "FLOAT", collectionId: "920:1",
  description: "", hiddenFromPublishing: false, valuesByMode: { "920:2": 12 } });
await Bun.write(join(work, "rename-variables.fig"), (await figFormat.writeDocument(renameGraph)).data);
const renamedId = "910:6", renamedName = "Layout/Card width";
createEditor({ graph: renameGraph }).renameVariable(renamedId, renamedName);
const renamedVariable = renameGraph.variables.get(renamedId);
assert.equal(renamedVariable.name, renamedName);
await Bun.write(join(work, "rename-variables.json"), JSON.stringify(renamedVariable));

const { graph: unitGraph } = await figFormat.readDocument({ name: "Units.fig", data });
const unitEditor = createEditor({ graph: unitGraph });
const unitState = () => {
  const variable = unitGraph.variables.get(renamedId);
  const values = [day, night].map(mode => variable.valuesByMode[mode]);
  return { unit: variable.unit ?? "auto", values, text: values.map(value => tokenValueText(variable, value)) };
};
const auto = unitState();
unitEditor.updateVariableToken(renamedId, { unit: "rem" });
const rem = unitState();
assert.deepEqual(rem.text, ["1.5", "2"]);
unitEditor.updateVariableValue(renamedId, night, parseTokenValueText(unitGraph.variables.get(renamedId), "3.25"));
const wide = unitState();
assert.deepEqual(wide.values, [24, 52]);
await Bun.write(join(work, "variable-units.json"), JSON.stringify({ options: TOKEN_UNITS, auto, rem, wide }));

const { graph: cssGraph } = await figFormat.readDocument({ name: "Expressions.fig", data });
const cssEditor = createEditor({ graph: cssGraph });
const card = () => cssGraph.variables.get(renamedId);
const radius = cssReferenceCandidates(cssGraph, card()).find(candidate => candidate.name === "Radius");
const responsive = "clamp(16px, 4vw, 64px)";
const arithmetic = `calc(var(--${radius.cssName}) + 3rem)`;
assert.equal(cssEditor.setVariableCSS(renamedId, day, responsive), "expression");
assert.equal(cssEditor.setVariableCSS(renamedId, night, "50vw"), "expression");
assert.deepEqual(card().expressions[night], { css: "50vw", resolved: 32 });
assert.equal(cssEditor.setVariableCSS(renamedId, night, arithmetic), "formula");
assert.deepEqual(card().expressions, { [day]: { css: responsive, resolved: 24 } });
const cssWidth = cssGraph.resolveVariable(renamedId, night);
assert.equal(cssWidth, 48);
const formulaText = formatVariableFormula(cssGraph, card().valuesByMode[night]);
const candidates = cssReferenceCandidates(renameGraph, renamedVariable);
const complete = cssValueDialect.complete(() => candidates.map(({ cssName, collection, text }) => ({
  label: "--" + cssName, section: collection, detail: text, insert: `var(--${cssName})`
})));
function cssChoices(doc) {
  const state = EditorState.create({ doc, extensions: [cssValueDialect.language] });
  const result = complete(new CompletionContext(state, doc.length, false));
  return result.options.map(({ label, detail }) => label + " " + detail);
}
const pillDraft = "calc(var(--radius) + var(--computed-width))";
const pills = cssValueDialect.references(pillDraft).map(range => {
  const token = candidates.find(candidate => "--" + candidate.cssName === range.source);
  return { ...range, tooltip: [token.collection, token.name, token.text].join(" · ") };
});
await Bun.write(join(work, "variable-css.json"), JSON.stringify({
  pillDraft, pills,
  responsive, arithmetic, width: cssWidth, formulaText, candidates,
  operands: cssChoices("clamp("), properties: cssChoices("clamp(1rem, var(")
}));
cssEditor.dispose();

const { graph: descriptionGraph } = await figFormat.readDocument({ name: "Description.fig", data });
const descriptionEditor = createEditor({ graph: descriptionGraph });
descriptionEditor.updateVariableToken(renamedId, { description: "  Card width\nUsed in compact layouts.  " });
assert.equal(descriptionEditor.undo.undoLabel, "Update variable token");
await Bun.write(join(work, "variable-description.json"), JSON.stringify(descriptionGraph.variables.get(renamedId)));

const { graph: publishingGraph } = await figFormat.readDocument({ name: "Publishing visibility.fig", data });
const publishingEditor = createEditor({ graph: publishingGraph });
const publishingStates = [];
for (const hiddenFromPublishing of [true, false]) {
  publishingEditor.updateVariableToken(renamedId, { hiddenFromPublishing });
  const { data } = await figFormat.writeDocument(publishingGraph);
  const { graph } = await figFormat.readDocument({ name: "Publishing visibility.fig", data });
  const variable = graph.variables.get(renamedId);
  assert.equal(variable.hiddenFromPublishing, hiddenFromPublishing);
  const { graph: publication } = await publishLibraryInDocument(graph, { libraryId: "visibility-test", name: "Theme" });
  const published = publication.variables.get(renamedId);
  assert.equal(published?.hiddenFromPublishing, hiddenFromPublishing,
    "pinned local publication retains the variable and preserves its flag");
  publishingStates.push({ hiddenFromPublishing: variable.hiddenFromPublishing, published: published.hiddenFromPublishing });
}
await Bun.write(join(work, "variable-publishing-visibility.json"), JSON.stringify({
  id: renamedId, step: publishingEditor.undo.undoLabel, states: publishingStates,
}));

const { graph: scopeGraph } = await figFormat.readDocument({ name: "Scopes.fig", data });
const scopeEditor = createEditor({ graph: scopeGraph });
const scoped = scopeGraph.variables.get(renamedId);
const initialScopes = [...scoped.scopes];
const scopeStates = [];
for (const [scope, checked] of [["WIDTH_HEIGHT", true], ["GAP", true], ["WIDTH_HEIGHT", false], ["GAP", false]]) {
  const current = scoped.scopes?.filter(item => item !== "ALL_SCOPES") ?? [];
  const next = checked ? [...current, scope] : current.filter(item => item !== scope);
  scopeEditor.updateVariableToken(renamedId, { scopes: next.length ? next : undefined });
  const { data } = await figFormat.writeDocument(scopeGraph);
  const { graph } = await figFormat.readDocument({ name: "Scopes.fig", data });
  scopeStates.push({ scope, checked, scopes: scoped.scopes ?? [], reopened: graph.variables.get(renamedId).scopes });
}
await Bun.write(join(work, "variable-scopes.json"), JSON.stringify({
  id: renamedId, step: scopeEditor.undo.undoLabel, initialScopes, states: scopeStates,
  options: Object.fromEntries(Object.entries(SCOPES_BY_TYPE).map(([type, scopes]) =>
    [type, scopes.map(scope => [scope, scopeLabel(scope, variablesMessageDefaults)])])),
}));

const { graph: duplicateGraph } = await figFormat.readDocument({ name: "Duplicate.fig", data });
const duplicateId = createEditor({ graph: duplicateGraph }).duplicateVariable("910:6", "CardWidth copy");
assert.ok(duplicateId);
const { name: copiedName, type: copiedType, valuesByMode: copiedValues } = duplicateGraph.variables.get(duplicateId);
await Bun.write(join(work, "duplicate-variable.json"), JSON.stringify({ name: copiedName, type: copiedType, valuesByMode: copiedValues }));

const { graph: reorderGraph } = await figFormat.readDocument({ name: "Reorder.fig", data });
reorderGraph.addCollection({ id: "960:1", name: "Single", defaultModeId: "960:2",
  modes: [{ modeId: "960:2", name: "Default" }], variableIds: [] });
reorderGraph.addVariable({ id: "960:3", name: "Only", type: "FLOAT", collectionId: "960:1",
  description: "", hiddenFromPublishing: false, valuesByMode: { "960:2": 12 } });
await Bun.write(join(work, "reorder-variables.fig"), (await figFormat.writeDocument(reorderGraph)).data);
const reorderRows = g => g.variableCollections.get(theme).variableIds.map(id => [id, g.variables.get(id).name]);
const initialOrder = reorderRows(reorderGraph);
const [brand, accent, width, ...remaining] = initialOrder.map(([id]) => id);
const reorderEditor = createEditor({ graph: reorderGraph });
reorderEditor.setVariableOrder(theme, [brand, width, accent, ...remaining]);
const movedOrder = reorderRows(reorderGraph);
reorderEditor.setVariableOrder(theme, initialOrder.map(([id]) => id));
reorderEditor.undo.runBatch("Move variables to group", () => {
  for (const id of [accent, width]) {
    const name = reorderGraph.variables.get(id).name;
    reorderEditor.renameVariable(id, `Brand/Primary/${name.slice(name.lastIndexOf("/") + 1)}`);
  }
});
const groupedOrder = reorderRows(reorderGraph);
await Bun.write(join(work, "reorder-variables.json"), JSON.stringify({ initialOrder, movedOrder, groupedOrder }));

reorderGraph.addVariable({ id: "920:7", name: "Brand/File-owned", type: "FLOAT", collectionId: "920:1",
  description: "", hiddenFromPublishing: false, valuesByMode: { "920:2": 18 } });
for (const [id, name] of [["910:4", "Brand/Base"], ["910:5", "Brand/Primary/Accent"],
  ["910:6", "Brand/Primary/Spacing/CardWidth"], ["910:7", "Brand/Secondary/Shown"],
  ["910:9", "Branding/Radius"]]) reorderEditor.renameVariable(id, name);
await Bun.write(join(work, "filter-variable-groups.fig"), (await figFormat.writeDocument(reorderGraph)).data);

const base = brand, shown = "910:10";
reorderEditor.renameVariable("910:7", "Shown");
reorderEditor.renameVariable(shown, "Brand/Secondary/Shown");
const filteredOrder = reorderGraph.variableCollections.get(theme).variableIds;
await Bun.write(join(work, "reorder-filtered-variables.fig"), (await figFormat.writeDocument(reorderGraph)).data);
const beforeFilteredReorder = reorderRows(reorderGraph);
reorderEditor.setVariableOrder(theme, reorderedVariableIds(filteredOrder, [base, accent, width, shown], shown, 2));
const afterGroupReorder = reorderRows(reorderGraph);
reorderEditor.setVariableOrder(theme, reorderedVariableIds(afterGroupReorder.map(([id]) => id), [accent, width], width, 0));
await Bun.write(join(work, "reorder-filtered-variables.json"),
  JSON.stringify([beforeFilteredReorder, afterGroupReorder, reorderRows(reorderGraph)]));

reorderEditor.setVariableOrder(theme, filteredOrder);
const numberIds = filteredOrder.filter(id => reorderGraph.variables.get(id).type === "FLOAT");
reorderEditor.setVariableOrder(theme, reorderedVariableIds(filteredOrder, numberIds, width, 1));
const afterNumberReorder = reorderRows(reorderGraph);
reorderEditor.setVariableOrder(theme,
  reorderedVariableIds(afterNumberReorder.map(([id]) => id), [accent, width], width, 0));
await Bun.write(join(work, "type-filter-reorder.json"), JSON.stringify({
  numbers: numberIds.map(id => [id, reorderGraph.variables.get(id).name]),
  afterNumberReorder, afterCombinedReorder: reorderRows(reorderGraph),
}));

const { graph: removalGraph } = await figFormat.readDocument({ name: "Remove.fig", data });
const removalEditor = createEditor({ graph: removalGraph });
const removeId = "910:6";
const removalState = graph => {
  const node = [...graph.nodes.values()].find(node => node.name === "Child");
  return {
    ids: [...graph.variableCollections.get(theme).variableIds],
    variable: graph.variables.get(removeId),
    boundId: node.boundVariables.width,
    width: node.width,
  };
};
const live = removalState(removalGraph);
removalEditor.removeVariable(removeId);
const removed = removalState(removalGraph);
assert.equal(removed.variable.deleted, true);
assert.equal(removed.boundId, removeId);
removalEditor.undo.undo();
assert.deepEqual(removalState(removalGraph), live);
removalEditor.undo.redo();
assert.deepEqual(removalState(removalGraph), removed);
let copyGraph = removalGraph;
for (let i = 0; i < 2; i++) {
  const { data } = await figFormat.writeDocument(copyGraph);
  ({ graph: copyGraph } = await figFormat.readDocument({ name: "Removed.fig", data }));
  assert.deepEqual(removalState(copyGraph), removed);
}
await Bun.write(join(work, "remove-variable.json"), JSON.stringify({ live, removed }));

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

const { graph: removal } = await figFormat.readDocument({ name: "Values.fig", data });
const contrast = "910:20";
const green = { r: 0, g: 1, b: 0, a: 1 };
removal.addMode(theme, contrast, "Contrast");
removal.variables.get("910:4").valuesByMode[contrast] = green;
removal.variables.get("910:6").valuesByMode[contrast] = 40;
removal.variables.get("910:8").valuesByMode[contrast] = "On";
removal.updateNode(frame.id, { variableModes: { [theme]: contrast } });
removal.updateNode(child.id, { variableModes: { [theme]: night } });
const override = removal.createNode("RECTANGLE", removal.getPages()[0].id, {
  name: "Override", x: 130, y: 20, width: 20, height: 20, variableModes: { [theme]: night }, fills: solid(gray),
});
removal.bindVariable(override.id, "fills/0/color", "910:4");
removal.addMode("920:1", "920:7", "Alternate");
removal.addCollection({ id: "930:1", name: "Sparse", defaultModeId: "930:2",
  modes: [{ modeId: "930:2", name: "Populated" }, { modeId: "930:3", name: "Empty" }], variableIds: [] });
removal.addVariable({ id: "930:4", name: "Sparse width", type: "FLOAT", collectionId: "930:1",
  valuesByMode: { "930:2": 17 } });
const removeData = (await figFormat.writeDocument(removal)).data;
await Bun.write(join(work, "remove-modes.fig"), removeData);
const { graph: removeGraph } = await figFormat.readDocument({ name: "Removal.fig", data: removeData });
const removeEditor = createEditor({ graph: removeGraph });
const modeSnapshot = (scene, id) => [
  scene.getNode(id).variableModes[theme] ?? null, scene.getNodeVariableModeId(id, theme),
];
function removalSnapshot(scene) {
  const collection = scene.variableCollections.get(theme);
  const tint = scene.resolveVariableForNode(child.id, "910:5");
  return {
    modes: collection.modes.map(({ modeId, name }) => ({ id: modeId, name })),
    defaultModeId: collection.defaultModeId,
    layers: Object.fromEntries([["Parent", frame.id], ["Child", child.id], ["Sibling", sibling.id],
      ["Override", override.id], ["Label", text.id]].map(([name, id]) => [name, modeSnapshot(scene, id)])),
    label: scene.resolveVariableForNode(text.id, "910:8"),
    childColor: [tint.r, tint.g, tint.b].map(channel => Math.round(channel * 255)).join(","),
    childWidth: scene.resolveVariableForNode(child.id, "910:6"),
    bindings: scene.getNode(child.id).boundVariables,
    aliases: collection.modes.map(({ modeId }) => [modeId, scene.variables.get("910:5").valuesByMode[modeId]?.aliasId]),
  };
}
const removalStates = { initial: removalSnapshot(removeGraph) };
const allValues = structuredClone(removeGraph.variables);
function checkRemovedValues(...removed) {
  const expected = structuredClone(allValues);
  for (const variable of expected.values()) {
    if (variable.collectionId === theme)
      for (const id of removed) delete variable.valuesByMode[id];
  }
  assert.deepEqual(removeGraph.variables, expected);
}
removeEditor.removeMode(theme, night);
checkRemovedValues(night);
removalStates.nonDefault = removalSnapshot(removeGraph);
assert.deepEqual(removalStates.nonDefault.layers.Child, [night, contrast]);
assert.deepEqual(removalStates.nonDefault.layers.Override, [night, day]);
removeEditor.undo.undo();
checkRemovedValues();
assert.deepEqual(removalSnapshot(removeGraph), removalStates.initial);
removeEditor.undo.redo();
checkRemovedValues(night);
assert.deepEqual(removalSnapshot(removeGraph), removalStates.nonDefault);
removeEditor.undo.undo();
removeEditor.removeMode(theme, day);
checkRemovedValues(day);
removalStates.defaultOnly = removalSnapshot(removeGraph);
assert.equal(removalStates.defaultOnly.defaultModeId, night);
assert.equal(removalStates.defaultOnly.label, "Go");
assert.deepEqual(removalStates.defaultOnly.layers.Parent, [contrast, contrast]);
assert.deepEqual(removalStates.defaultOnly.layers.Sibling, [null, contrast]);
removeEditor.removeMode(theme, night);
checkRemovedValues(night, day);
removalStates.removedDefault = removalSnapshot(removeGraph);
assert.equal(removalStates.removedDefault.defaultModeId, contrast);
assert.equal(removalStates.removedDefault.label, "On");
removeEditor.removeMode(theme, contrast);
assert.deepEqual(removalSnapshot(removeGraph), removalStates.removedDefault);
for (const [action, expected, removed] of [
  ["undo", "defaultOnly", [day]], ["undo", "initial", []],
  ["redo", "defaultOnly", [day]], ["redo", "removedDefault", [night, day]],
]) {
  removeEditor.undo[action]();
  checkRemovedValues(...removed);
  assert.deepEqual(removalSnapshot(removeGraph), removalStates[expected]);
}
let reopenedRemoval = removeGraph;
for (let i = 0; i < 2; i++) {
  const saved = await figFormat.writeDocument(reopenedRemoval);
  reopenedRemoval = (await figFormat.readDocument({ name: "Removal.fig", data: saved.data })).graph;
  assert.deepEqual(removalSnapshot(reopenedRemoval), removalStates.removedDefault);
}
await Bun.write(join(work, "remove-modes.json"), JSON.stringify(removalStates));
console.log("Core Remove mode kept stale overrides, resolved distinct ancestor and default fallbacks, and matched undo, redo and two FIG reopens");
assert.deepEqual(removeGraph.variables.get("930:4").valuesByMode, { "930:2": 17 });
removeEditor.removeMode("930:1", "930:2");
assert.deepEqual(removeGraph.variables.get("930:4").valuesByMode, {});
const sparseWithoutValue = (await figFormat.writeDocument(removeGraph)).data;
await assert.rejects(figFormat.readDocument({ name: "Empty variable.fig", data: sparseWithoutValue }),
  /Unsupported document resource VARIABLE: Missing mode values/);
console.log("Core saves a variable emptied by mode removal, but its FIG reader rejects the copy");

const { graph: collections } = await figFormat.readDocument({ name: "Collections.fig", data: removeData });
const survivor = "940:1", survivorMode = "940:2", crossAlias = "940:3", opacity = "940:4";
collections.addCollection({ id: survivor, name: "Survivor", defaultModeId: survivorMode,
  modes: [{ modeId: survivorMode, name: "Default" }], variableIds: [] });
collections.addVariable({ id: crossAlias, name: "Linked color", type: "COLOR", collectionId: survivor,
  valuesByMode: { [survivorMode]: { aliasId: "910:4" } } });
collections.addVariable({ id: opacity, name: "Opacity", type: "FLOAT", collectionId: survivor,
  valuesByMode: { [survivorMode]: 1 } });
collections.bindVariable(sibling.id, "fills/0/color", crossAlias);
collections.bindVariable(child.id, "opacity", opacity);
const collectionData = (await figFormat.writeDocument(collections)).data;
await Bun.write(join(work, "remove-collections.fig"), collectionData);
const { graph: collectionGraph } = await figFormat.readDocument({ name: "Collections.fig", data: collectionData });
const collectionEditor = createEditor({ graph: collectionGraph });
function collectionRemovalSnapshot(scene) {
  const collection = scene.variableCollections.get(theme);
  const tint = scene.resolveVariableForNode(child.id, "910:5");
  const linked = scene.resolveVariableForNode(sibling.id, crossAlias);
  const rgb = color => [color.r, color.g, color.b].map(channel => Math.round(channel * 255)).join(",");
  return {
    deleted: !!collection.deleted,
    collections: scene.getLiveCollections().map(({ name }) => name).sort(),
    variables: [...scene.variables.values()].filter(variable => variable.collectionId === theme)
      .map(({ id, deleted, valuesByMode }) => [id, !!deleted, valuesByMode]),
    layers: Object.fromEntries([["Parent", frame.id], ["Child", child.id], ["Sibling", sibling.id]]
      .map(([name, id]) => [name, modeSnapshot(scene, id)])),
    bindings: scene.getNode(child.id).boundVariables,
    target: scene.variables.get(crossAlias).valuesByMode[survivorMode].aliasId,
    childColor: rgb(tint),
    childWidth: scene.resolveVariableForNode(child.id, "910:6"),
    siblingColor: rgb(linked),
  };
}
const initialCollection = collectionRemovalSnapshot(collectionGraph);
collectionEditor.removeCollection(theme);
const removedCollection = collectionRemovalSnapshot(collectionGraph);
assert.deepEqual(removedCollection, {
  ...initialCollection, deleted: true,
  collections: initialCollection.collections.filter(name => name !== "Theme"),
  variables: initialCollection.variables.map(([id, , values]) => [id, true, values]),
});
assert.deepEqual(collectionGraph.variableCollections.get(theme).variableIds, []);
for (const [action, expected] of [["undo", initialCollection], ["redo", removedCollection]]) {
  collectionEditor.undo[action]();
  assert.deepEqual(collectionRemovalSnapshot(collectionGraph), expected);
}
let reopenedCollection = collectionGraph;
for (let i = 0; i < 2; i++) {
  const saved = await figFormat.writeDocument(reopenedCollection);
  reopenedCollection = (await figFormat.readDocument({ name: "Collections.fig", data: saved.data })).graph;
  assert.deepEqual(collectionRemovalSnapshot(reopenedCollection), removedCollection);
}
await Bun.write(join(work, "remove-collections.json"),
  JSON.stringify({ initial: initialCollection, removed: removedCollection }));
console.log("Core collection removal soft-deleted its records but kept values, alias resolution, bindings and overrides through history and two FIG reopens");

const libraryOnly = new SceneGraph();
const library = graph.variableCollections.get("920:1");
libraryOnly.addCollection({ ...structuredClone(library), variableIds: [] });
for (const id of library.variableIds) libraryOnly.addVariable(structuredClone(graph.variables.get(id)));
await Bun.write(join(work, "library-collections.fig"), (await figFormat.writeDocument(libraryOnly)).data);

const { graph: addGraph } = await figFormat.readDocument({ name: "Values.fig", data });
const addEditor = createEditor({ graph: addGraph });
const newCollection = { id: "950:1", name: "New collection", defaultModeId: "950:2",
  modes: [{ modeId: "950:2", name: "Mode 1" }], variableIds: [] };
const beforeAdd = structuredClone([...addGraph.getLiveCollections()]);
addEditor.addCollection(newCollection);
const afterAdd = () => {
  assert.deepEqual(addGraph.getLiveCollections(), [...beforeAdd, newCollection]);
  return { name: newCollection.name, mode: newCollection.modes[0].name, variables: newCollection.variableIds };
};
const expectedAdd = afterAdd();
addEditor.undo.undo();
assert.deepEqual(addGraph.getLiveCollections(), beforeAdd);
addEditor.undo.redo();
afterAdd();
let reopenedAdd = addGraph;
for (let i = 0; i < 2; i++) {
  const saved = await figFormat.writeDocument(reopenedAdd);
  reopenedAdd = (await figFormat.readDocument({ name: "Added collection.fig", data: saved.data })).graph;
  const created = reopenedAdd.variableCollections.get(newCollection.id);
  assert.deepEqual({ name: created.name, modes: created.modes.map(({ modeId, name }) => ({ modeId, name })),
    defaultModeId: created.defaultModeId,
    variableIds: created.variableIds }, { name: expectedAdd.name, modes: newCollection.modes,
    defaultModeId: newCollection.defaultModeId, variableIds: expectedAdd.variables });
}
await Bun.write(join(work, "add-collections.json"), JSON.stringify(expectedAdd));
console.log("Core added an empty local collection with one default mode through history and two FIG reopens");

const { graph: tokenGraph } = await figFormat.readDocument({ name: "Values.fig", data });
const tokenEditor = createEditor({ graph: tokenGraph });
const tokenCollection = { id: "951:1", name: "New tokens", defaultModeId: "951:2", variableIds: [],
  modes: [{ modeId: "951:2", name: "Light" }, { modeId: "951:3", name: "Dark" }] };
tokenGraph.addCollection(tokenCollection);
await Bun.write(join(work, "add-variables.fig"), (await figFormat.writeDocument(tokenGraph)).data);
const tokenTypes = [["COLOR", "Color", "New color"], ["FLOAT", "Number", "New number"],
  ["STRING", "Text", "New text"], ["BOOLEAN", "Boolean", "New boolean"],
  ["EASING", "Easing", "New easing"], ["TIMING", "Timing", "New timing"]];
const tokenSnapshot = scene => scene.variableCollections.get(tokenCollection.id).variableIds.map(id => {
  const { name, type, valuesByMode } = scene.variables.get(id);
  return { name, type, valuesByMode };
});
for (const [type, , name] of tokenTypes) {
  const valuesByMode = Object.fromEntries(tokenCollection.modes.map(({ modeId }) => [modeId, defaultVariableValue(type)]));
  tokenEditor.addVariable({ id: tokenGraph.nextNodeId(), collectionId: tokenCollection.id, name, type, valuesByMode,
    description: "", hiddenFromPublishing: false });
}
const expectedTokens = tokenSnapshot(tokenGraph);
tokenEditor.undo.undo();
assert.deepEqual(tokenSnapshot(tokenGraph), expectedTokens.slice(0, -1));
tokenEditor.undo.redo();
assert.deepEqual(tokenSnapshot(tokenGraph), expectedTokens);
let reopenedTokens = tokenGraph;
for (let i = 0; i < 2; i++) {
  const saved = await figFormat.writeDocument(reopenedTokens);
  reopenedTokens = (await figFormat.readDocument({ name: "Tokens.fig", data: saved.data })).graph;
  assert.deepEqual(tokenSnapshot(reopenedTokens), expectedTokens);
}
await Bun.write(join(work, "add-variables.json"),
  JSON.stringify({ collection: tokenCollection.name, types: tokenTypes.map(([type, label]) => [type, label]),
    tokens: expectedTokens }));
console.log("Core added all six types to an empty two-mode collection through history and two FIG reopens");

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
const effectEditor = createEditor({ graph: effects });
effectEditor.updateVariableValue("910:7", day, false);
assert.equal(effects.resolveVariableForNode(corner.id, "910:7"), false);
effectEditor.removeMode(theme, day);
assert.equal(effects.resolveVariableForNode(corner.id, "910:7"), true);
effectEditor.removeCollection(theme);
assert.equal(effects.resolveVariableForNode(corner.id, "910:7"), true);
