import { createDocumentGraph, createEditor } from "@open-pencil/core";
import { figFormat } from "@open-pencil/core/io";

const graph = createDocumentGraph("design", "light");
const [page] = graph.getPages();
const button = graph.createNode("COMPONENT", page.id, { name: "Button", width: 120, height: 40 });
graph.createNode("RECTANGLE", button.id, {
  name: "Background", width: 120, height: 40,
  fills: [{ type: "SOLID", color: { r: 0.14, g: 0.39, b: 0.92, a: 1 }, opacity: 1, visible: true }],
});
const caption = graph.createNode("TEXT", button.id, {
  name: "Caption", x: 16, y: 10, width: 88, height: 20,
  text: "Continue", fontFamily: "Inter", fontSize: 16, textAutoResize: "NONE",
  fills: [{ type: "SOLID", color: { r: 1, g: 1, b: 1, a: 1 }, opacity: 1, visible: true }],
});
const editor = createEditor({ graph });
editor.exposeComponentProperty(caption.id, "TEXT", "Caption");
const card = graph.createNode("COMPONENT", page.id, { name: "Card", x: 140, width: 120, height: 40 });
const action = graph.createInstance(button.id, card.id);
graph.updateNode(action.id, { name: "Action" });
await Bun.write(process.argv[1], (await figFormat.writeDocument(graph)).data);
editor.dispose();
editor.releaseGraphResources();
