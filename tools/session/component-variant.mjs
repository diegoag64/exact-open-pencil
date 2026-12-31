import { createDocumentGraph, createEditor } from "@open-pencil/core";
import { figFormat } from "@open-pencil/core/io";
import { buildFigKiwi, decompressFigKiwiData, parseFigKiwiChunks } from "@open-pencil/kiwi/fig/container";
import { compileSchema, decodeBinarySchema } from "@open-pencil/kiwi/schema-runtime";
import { recordInstanceOverride } from "@open-pencil/scene-graph/instances";
import { inflateSync, unzipSync, zipSync } from "fflate";

const graph = createDocumentGraph("design", "light");
const [page] = graph.getPages();
const components = graph.addPage("Components");
const set = graph.createNode("COMPONENT_SET", components.id, {
  name: "Button", x: 0, y: 0, width: 280, height: 40, componentPropertyDefinitions: [
    { id: "prop:state", name: "State", type: "VARIANT", defaultValue: "Default", variantOptions: ["Default", "Hover"] },
  ],
});
const white = { type: "SOLID", color: { r: 1, g: 1, b: 1, a: 1 }, opacity: 1, visible: true };
const [normal] = [["Default", "Button", 0.92], ["Hover", "Hovered", 0.45]].map(([value, text, blue], i) => {
  const variant = graph.createNode("COMPONENT", set.id, {
    name: `State=${value}`, x: i * 140, width: 120, height: 40, componentPropertyValues: { State: value },
    fills: [{ type: "SOLID", color: { r: 0.14, g: 0.39, b: blue, a: 1 }, opacity: 1, visible: true }],
  });
  graph.createNode("TEXT", variant.id, {
    name: "Label", x: 16, y: 10, width: 88, height: 20, text, fontFamily: "Inter", fontSize: 16,
    textAutoResize: "NONE", fills: [white],
  });
  return variant;
});
for (const [i, name] of ["Inheriting instance", "Overridden instance"].entries()) {
  const instance = graph.createInstance(normal.id, page.id);
  graph.updateNode(instance.id, { name, x: i * 140, y: 0 });
  if (i) {
    const [label] = graph.getChildren(instance.id);
    graph.updateNode(label.id, { text: "Custom" });
    recordInstanceOverride(graph, label.id, ["text"]);
  }
}
const editor = createEditor({ graph });
const saved = (await figFormat.writeDocument(graph)).data;
await Bun.write(process.argv[1], saved);

// A set saved without its value lists keeps them only on its variants.
const files = unzipSync(saved);
const [schema, data] = parseFigKiwiChunks(files["canvas.fig"]);
const codec = compileSchema(decodeBinarySchema(inflateSync(schema)));
const message = codec.decodeMessage(decompressFigKiwiData(data));
for (const change of message.nodeChanges) {
  delete change.stateGroupPropertyValueOrders;
  for (const def of change.componentPropDefs ?? []) delete def.preferredValues;
}
files["canvas.fig"] = buildFigKiwi(schema, codec.encodeMessage(message));
await Bun.write(process.argv[2], zipSync(files, { level: 0 }));
if (process.argv[3]) {
  const partial = graph.createNode("COMPONENT_SET", components.id, {
    name: "Locked member", y: 100, componentPropertyDefinitions: [
      { id: "prop:mixed", name: "State", type: "VARIANT", defaultValue: "Default",
        variantOptions: ["Default", "Hover", "Pressed"] },
    ],
  });
  graph.createNode("COMPONENT", partial.id, {
    name: "State=Default", componentPropertyValues: { State: "Default" }, locked: true,
  });
  graph.createNode("COMPONENT", partial.id, {
    name: "State=Hover", componentPropertyValues: { State: "Hover" }, x: 140,
  });
  graph.updateNode(set.id, { locked: true });
  await Bun.write(process.argv[3], (await figFormat.writeDocument(graph)).data);
}
if (process.argv[4]) {
  graph.updateNode(set.id, {
    locked: false, width: 560,
    componentPropertyDefinitions: [
      { ...set.componentPropertyDefinitions[0], variantOptions: ["Default", "Hover", "Pressed", "Loop"] },
      { id: "prop:size", name: "Size", type: "VARIANT", defaultValue: "Small", variantOptions: ["Small", "Large"] },
    ],
  });
  for (const member of graph.getChildren(set.id))
    graph.updateNode(member.id, { componentPropertyValues: { ...member.componentPropertyValues, Size: "Small" } });
  graph.createNode("COMPONENT", set.id, {
    name: "State=Pressed, Size=Large", x: 280, width: 120, height: 40,
    componentPropertyValues: { State: "Pressed", Size: "Large" },
  });
  const card = graph.createNode("COMPONENT", page.id, {
    name: "Card", x: 0, y: 72, width: 152, height: 128, fills: [white],
  });
  for (const [index, name] of ["Action", "Secondary"].entries()) {
    const nested = graph.createInstance(normal.id, card.id);
    graph.updateNode(nested.id, { name, x: 16, y: 16 + 56 * index, isExposedInstance: true });
  }
  // Valid at the page root, but swapping Action to this member would nest Card inside itself.
  const loop = graph.createNode("COMPONENT", set.id, {
    name: "State=Loop, Size=Small", x: 420, width: 152, height: 128,
    componentPropertyValues: { State: "Loop", Size: "Small" },
  });
  graph.createInstance(card.id, loop.id);
  for (const [index, name] of ["Locked card", "Editable card"].entries()) {
    const instance = graph.createInstance(card.id, page.id);
    graph.updateNode(instance.id, { name, x: (index + 1) * 172, y: 72, locked: index === 0 });
  }
  await Bun.write(process.argv[4], (await figFormat.writeDocument(graph)).data);
}
editor.dispose();
editor.releaseGraphResources();
