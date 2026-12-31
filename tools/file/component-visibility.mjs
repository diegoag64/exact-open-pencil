import { createDocumentGraph } from "@open-pencil/core";
import { figFormat } from "@open-pencil/core/io";

const graph = createDocumentGraph("design", "light");
const [page] = graph.getPages();
const fill = (r, g, b) => [{ type: "SOLID", color: { r, g, b, a: 1 }, opacity: 1, visible: true }];
const set = graph.createNode("COMPONENT_SET", page.id, { name: "Badge variants", x: 20, y: 50, width: 132, height: 120 });
const component = graph.createNode("COMPONENT", set.id, {
  name: "Default", x: 10, y: 10, width: 112, height: 100, fills: fill(0.16, 0.24, 0.4),
});
graph.createNode("RECTANGLE", component.id, {
  name: "Badge", x: 20, y: 20, width: 72, height: 60, cornerRadius: 10, fills: fill(0.28, 0.75, 0.58),
});
graph.createNode("RECTANGLE", component.id, {
  name: "Accent", x: 20, y: 86, width: 72, height: 4, locked: true, fills: fill(0.45, 0.55, 0.72),
});
graph.createNode("RECTANGLE", component.id, {
  name: "Border", x: 20, y: 10, width: 72, height: 4, fills: fill(0.45, 0.55, 0.72),
});
graph.createNode("ELLIPSE", component.id, {
  name: "Mark", x: 44, y: 38, width: 24, height: 24, visible: false, fills: fill(1, 0.75, 0.28),
});
for (const [i, name] of ["Inheriting instance", "Overridden instance"].entries()) {
  const instance = graph.createInstance(component.id, page.id);
  graph.updateNode(instance.id, { name, x: 172 + 142 * i, y: 60 });
}
graph.createNode("RECTANGLE", page.id, { name: "Unrelated layer", x: 20, y: 200, width: 20, height: 20 });
await Bun.write(process.argv[1], (await figFormat.writeDocument(graph)).data);
