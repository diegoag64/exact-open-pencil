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
await Bun.write(process.argv[1], (await figFormat.writeDocument(graph)).data);
