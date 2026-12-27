import { createDocumentGraph } from "@open-pencil/core";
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
await Bun.write(process.argv[1], (await figFormat.writeDocument(graph)).data);
