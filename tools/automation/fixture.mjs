import { figFormat } from "@open-pencil/core/io";
import { SceneGraph } from "@open-pencil/scene-graph";

const graph = new SceneGraph();
graph.createNode("TEXT", graph.getPages()[0].id, {
  name: "Draft witness", text: "Before", x: 20, y: 20, width: 160, height: 40,
  fills: [{ type: "SOLID", color: { r: 0, g: 0, b: 0, a: 1 }, opacity: 1, visible: true }],
});
await Bun.write(process.env.AUTOMATION_FIXTURE, (await figFormat.writeDocument(graph)).data);
