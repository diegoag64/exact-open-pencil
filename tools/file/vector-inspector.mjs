import { figFormat } from "@open-pencil/core/io";
import { SceneGraph } from "@open-pencil/scene-graph";

const graph = new SceneGraph();
const page = graph.getPages()[0];
const strokes = [{
  type: "SOLID", color: { r: 0.18, g: 0.35, b: 0.65, a: 1 },
  weight: 8, align: "CENTER", opacity: 1, visible: true,
}];
const segment = (start, end) => ({
  start, end, tangentStart: { x: 0, y: 0 }, tangentEnd: { x: 0, y: 0 },
});
graph.createNode("VECTOR", page.id, {
  name: "Branched path", x: 60, y: 80, width: 160, height: 120, fills: [], strokes,
  vectorNetwork: {
    vertices: [{ x: 0, y: 60 }, { x: 80, y: 60 }, { x: 160, y: 0 }, { x: 160, y: 120 }],
    segments: [segment(0, 1), segment(1, 2), segment(1, 3)],
    regions: [],
  },
});
graph.createNode("LINE", page.id, {
  name: "Simple line", x: 60, y: 240, width: 160, height: 0, fills: [],
  strokes: strokes.map(stroke => ({ ...stroke, weight: 1 })),
});

await Bun.write(process.argv[1], (await figFormat.writeDocument(graph)).data);
