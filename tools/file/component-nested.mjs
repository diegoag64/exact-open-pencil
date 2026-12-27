import { createDocumentGraph, createEditor } from "@open-pencil/core";
import { figFormat } from "@open-pencil/core/io";

const graph = createDocumentGraph("design", "light");
const [page] = graph.getPages();
const library = graph.addPage("Components");
const fill = (r, g, b) => [{ type: "SOLID", color: { r, g, b, a: 1 }, opacity: 1, visible: true }];
const caption = (parentId, text) => graph.createNode("TEXT", parentId, {
  name: "Caption", x: 16, y: 10, width: 88, height: 20,
  text, fontFamily: "Inter", fontSize: 16, textAutoResize: "NONE", fills: fill(1, 1, 1),
});
const button = graph.createNode("COMPONENT", library.id, { name: "Button", x: 20, y: 40, width: 120, height: 40 });
const background = graph.createNode("RECTANGLE", button.id, {
  name: "Background", width: 120, height: 40, fills: fill(0.14, 0.39, 0.92),
});
const label = caption(button.id, "Continue");
const editor = createEditor({ graph });
editor.exposeComponentProperty(label.id, "TEXT", "Caption");
editor.exposeComponentProperty(background.id, "VISIBLE", "Show background");
const icon = graph.createNode("COMPONENT", library.id, {
  name: "Icon", x: 160, y: 40, width: 16, height: 16, fills: fill(0.9, 0.5, 0.2),
});
const card = graph.createNode("COMPONENT", page.id, {
  name: "Card", x: 20, y: 110, width: 140, height: 100, fills: fill(0.16, 0.24, 0.4),
});
for (const [component, name, y] of [[button, "Action", 10], [icon, "Glyph", 56], [button, "Pinned", 56]]) {
  const nested = graph.createInstance(component.id, card.id);
  graph.updateNode(nested.id, { name, x: name === "Pinned" ? 40 : 10, y, locked: name === "Pinned" });
}
for (const [i, name] of ["Inheriting card", "Overridden card"].entries()) {
  const instance = graph.createInstance(card.id, page.id);
  graph.updateNode(instance.id, { name, x: 180 + 160 * i, y: 110 });
}
const wrapper = graph.createNode("COMPONENT", library.id, { name: "Wrapper", x: 20, y: 120, width: 120, height: 40 });
const action = graph.createInstance(button.id, wrapper.id);
graph.updateNode(action.id, { name: "Action", isExposedInstance: true });
const panel = graph.createNode("COMPONENT", page.id, { name: "Panel", x: 20, y: 280, width: 140, height: 60 });
graph.updateNode(graph.createInstance(wrapper.id, panel.id).id, { name: "Wrap", x: 10, y: 10 });
graph.updateNode(graph.createInstance(panel.id, page.id).id, { name: "Panel instance", x: 180, y: 280 });
graph.createNode("RECTANGLE", page.id, { name: "Unrelated layer", x: 20, y: 240, width: 20, height: 20 });
await Bun.write(process.argv[1], (await figFormat.writeDocument(graph)).data);
editor.dispose();
editor.releaseGraphResources();
