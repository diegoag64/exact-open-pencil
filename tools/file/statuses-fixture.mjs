import { figFormat } from "@open-pencil/core/io";
import { SceneGraph } from "@open-pencil/scene-graph";

const graph = new SceneGraph();
const [first] = graph.getPages();
graph.updateNode(first.id, { name: "Handoff" });
const solid = (r, g, b) => [{ type: "SOLID", color: { r, g, b, a: 1 }, opacity: 1, visible: true }];
const layer = (type, parent, name, x, y, extra) => graph.createNode(type, parent, { name, x, y,
  width: 240, height: 160, fills: solid(0.8, 0.85, 0.9), ...extra });
layer("FRAME", first.id, "Card", 0, 0);
layer("RECTANGLE", first.id, "Plain", 320, 0);
const group = layer("SECTION", first.id, "Group", 0, 260, { width: 320, height: 240 });
layer("FRAME", group.id, "Inner", 40, 40, { status: "completed" });
layer("SECTION", first.id, "Shipped", 380, 260, { status: "ready-for-dev" });
const second = graph.createNode("CANVAS", graph.rootId, { name: "Later" });
layer("FRAME", second.id, "Away", 0, 0, { status: "ready-for-dev" });
await Bun.write(process.argv[1], (await figFormat.writeDocument(graph)).data);
