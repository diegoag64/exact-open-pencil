import { createDocumentGraph, createEditor } from "@open-pencil/core";
import { figFormat } from "@open-pencil/core/io";
import { recordInstanceOverride } from "@open-pencil/scene-graph/instances";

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
await Bun.write(process.argv[1], (await figFormat.writeDocument(graph)).data);
editor.dispose();
editor.releaseGraphResources();
