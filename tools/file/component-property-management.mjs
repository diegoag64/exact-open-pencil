import { createDocumentGraph, createEditor } from "@open-pencil/core";
import { figFormat } from "@open-pencil/core/io";

const graph = createDocumentGraph("design", "light");
const [page] = graph.getPages();
const fill = (r, g, b) => [{ type: "SOLID", color: { r, g, b, a: 1 }, opacity: 1, visible: true }];
const icon = graph.createNode("COMPONENT", page.id, {
  name: "Icon source", x: 60, y: 260, width: 24, height: 24, fills: fill(0.22, 0.8, 0.62),
});
const alternate = graph.createNode("COMPONENT", page.id, {
  name: "Alternate icon", x: 96, y: 260, width: 24, height: 24, fills: fill(0.95, 0.64, 0.35),
});
const set = graph.createNode("COMPONENT_SET", page.id, {
  name: "Button variants", x: 60, y: 100, width: 170, height: 90,
});
const button = graph.createNode("COMPONENT", set.id, {
  name: "Default", x: 8, y: 8, width: 154, height: 62, fills: fill(0.14, 0.39, 0.92),
});
const label = graph.createNode("TEXT", button.id, {
  name: "Label", x: 40, y: 19, width: 110, height: 24, text: "Continue",
  fontFamily: "Inter", fontSize: 16, textAutoResize: "NONE", fills: fill(1, 1, 1),
});
const nested = graph.createInstance(icon.id, button.id);
graph.updateNode(nested.id, { name: "Icon", x: 8, y: 19 });
const editor = createEditor({ graph });
const caption = editor.exposeComponentProperty(label.id, "TEXT", "Caption");
const symbol = editor.exposeComponentProperty(nested.id, "INSTANCE_SWAP", "Leading icon");
if (!caption || !symbol) throw Error("Missing property fixture bindings");
const occurrence = graph.createInstance(button.id, page.id);
graph.updateNode(occurrence.id, { name: "Button instance", x: 260, y: 108 });
editor.setInstanceComponentProperty(occurrence.id, caption, "Upgrade");
editor.setInstanceComponentProperty(occurrence.id, symbol, alternate.id);
const locked = graph.createNode("COMPONENT", page.id, {
  name: "Locked component", x: 144, y: 260, width: 80, height: 24,
});
if (!editor.createComponentProperty(locked.id, "Locked visibility", "BOOLEAN", "true"))
  throw Error("Missing locked definition fixture property");
graph.updateNode(locked.id, { locked: true });
editor.flushComponentSync();
await Bun.write(process.argv[1], (await figFormat.writeDocument(graph)).data);
editor.dispose();
editor.releaseGraphResources();
