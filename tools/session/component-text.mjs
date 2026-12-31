import { createDocumentGraph, createEditor } from "@open-pencil/core";
import { figFormat } from "@open-pencil/core/io";

const graph = createDocumentGraph("design", "light");
const [page] = graph.getPages();
graph.createNode("RECTANGLE", page.id, {
  name: "Button bg", x: 20, y: 20, width: 120, height: 40,
  fills: [{ type: "SOLID", color: { r: 0.14, g: 0.39, b: 0.92, a: 1 }, opacity: 1, visible: true }],
});
graph.createNode("TEXT", page.id, {
  name: "Label", x: 36, y: 30, width: 88, height: 20,
  text: "Button", fontFamily: "Inter", fontSize: 16, textAutoResize: "NONE",
  fills: [{ type: "SOLID", color: { r: 1, g: 1, b: 1, a: 1 }, opacity: 1, visible: true }],
});
graph.createNode("RECTANGLE", page.id, {
  name: "Icon", x: 24, y: 34, width: 8, height: 8,
  fills: [{ type: "SOLID", color: { r: 0.85, g: 0.92, b: 1, a: 1 }, opacity: 1, visible: true }],
});
if (process.argv[1]) await Bun.write(process.argv[1], (await figFormat.writeDocument(graph)).data);

const component = graph.createNode("COMPONENT", page.id, {
  name: "Bound component", x: 20, y: 80, width: 120, height: 70,
  fills: [{ type: "SOLID", color: { r: 0.14, g: 0.39, b: 0.92, a: 1 }, opacity: 1, visible: true }],
});
const labels = ["Title", "Caption", "Unbound"].map((name, i) => graph.createNode("TEXT", component.id, {
  name, x: 8, y: 4 + 21 * i, width: 104, height: 20,
  text: i === 2 ? "Unbound" : "Buy", fontFamily: "Inter", fontSize: 16, textAutoResize: "NONE",
  fills: [{ type: "SOLID", color: { r: 1, g: 1, b: 1, a: 1 }, opacity: 1, visible: true }],
}));
const editor = createEditor({ graph });
const propertyId = editor.exposeComponentProperty(labels[0].id, "TEXT", "Caption");
if (!propertyId) throw Error("Missing text property");
if (process.argv[3] === "unlinked") {
  graph.updateNode(labels[1].id, { text: "Details" });
  graph.updateNode(labels[2].id, { locked: true });
} else if (!editor.bindComponentProperty(labels[1].id, "TEXT", propertyId)) {
  throw Error("Missing second text binding");
}
for (const [i, name] of ["Inheriting instance", "Overridden instance"].entries()) {
  const instance = graph.createInstance(component.id, page.id);
  graph.updateNode(instance.id, { name, x: 160 + i * 140, y: 80 });
  if (i) editor.setInstanceComponentProperty(instance.id, propertyId, "Upgrade");
}
if (!process.argv[1]) {
  const instance = graph.createInstance(component.id, page.id);
  graph.updateNode(instance.id, { name: "Other inheriting instance", x: 440, y: 80 });
}
editor.flushComponentSync();
await Bun.write(process.argv[2], (await figFormat.writeDocument(graph)).data);
editor.dispose();
editor.releaseGraphResources();
