import { createDocumentGraph } from "@open-pencil/core";
import { figFormat } from "@open-pencil/core/io";

const graph = createDocumentGraph("design", "light");
const [definitions] = graph.getPages();
const occurrences = graph.addPage("Occurrences");
const component = graph.createNode("COMPONENT", definitions.id, {
  name: "Badge", width: 100, height: 64, layoutMode: "HORIZONTAL",
});
graph.createNode("RECTANGLE", component.id, {
  name: "Ink", width: 36, height: 28,
  fills: [{ type: "SOLID", color: { r: 0.36, g: 0.16, b: 0.84, a: 1 }, opacity: 1, visible: true }],
});
graph.createInstance(component.id, occurrences.id, { x: 20, y: 20 });
graph.createNode("COMPONENT", occurrences.id, {
  name: "Unopened asset", width: 48, height: 32, x: 150, y: 20, componentKey: "unopened",
  fills: [{ type: "SOLID", color: { r: 0.18, g: 0.42, b: 0.92, a: 1 }, opacity: 1, visible: true }],
});
const set = graph.createNode("COMPONENT_SET", occurrences.id, {
  name: "Unopened set", width: 128, height: 48, x: 220, y: 20, componentKey: "unopened-set",
});
graph.createNode("COMPONENT", set.id, {
  name: "State=Default", width: 54, height: 38,
  fills: [{ type: "SOLID", color: { r: 0.1, g: 0.6, b: 0.33, a: 1 }, opacity: 1, visible: true }],
});
graph.createNode("COMPONENT", set.id, {
  name: "State=Alt", x: 64, width: 60, height: 40,
});
await Bun.write(process.argv[1], (await figFormat.writeDocument(graph)).data);
