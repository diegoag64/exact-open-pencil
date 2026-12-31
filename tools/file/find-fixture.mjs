import { figFormat } from "@open-pencil/core/io";
import { SceneGraph } from "@open-pencil/scene-graph";

const graph = new SceneGraph();
const [first] = graph.getPages();
graph.updateNode(first.id, { name: "Find Source" });
const second = graph.createNode("CANVAS", graph.rootId, { name: "Find Destination" });
const solid = (r, g, b) => [{ type: "SOLID", color: { r, g, b, a: 1 }, opacity: 1, visible: true }];
for (const [page, name, text] of [[first, "Repeats", "Pencil and pencil"], [second, "Locked label", "A PENCIL"]]) {
  graph.createNode("TEXT", page.id, { name, text, x: 1600, y: 900, width: 360, height: 64,
    fontFamily: process.argv[2] ?? "Inter", fontSize: 36, fills: solid(0, 0, 0), locked: page === second });
  graph.createNode("RECTANGLE", page.id, { name: "Anchor", x: 20, y: 20, width: 100, height: 100,
    fills: solid(0.5, 0.5, 0.5) });
}
graph.createNode("FRAME", second.id, { name: "Pencil card", x: 1680, y: 1000, width: 150, height: 80,
  fills: solid(0.3, 0.5, 0.8) });
const unsupported = graph.addPage("Unsupported");
graph.createNode("RECTANGLE", unsupported.id, { name: "Blocked layer", width: 5000, height: 80 });
await Bun.write(process.argv[1], (await figFormat.writeDocument(graph)).data);
if (process.argv[3]) {
  // Valid frame dimensions, but the visible overflow exceeds the ink budget.
  const frame = graph.createNode("FRAME", first.id, { width: 100, height: 100, clipsContent: false,
    fills: solid(1, 1, 1) });
  graph.createNode("RECTANGLE", frame.id, { x: 9000, width: 100, height: 100, fills: solid(0, 0, 0) });
  await Bun.write(process.argv[3], (await figFormat.writeDocument(graph)).data);
  graph.createNode("RECTANGLE", first.id, { width: 5000, height: 80 });
  await Bun.write(process.argv[4], (await figFormat.writeDocument(graph)).data);
}
