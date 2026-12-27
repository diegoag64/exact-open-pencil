import { createEditor } from "@open-pencil/core";
import { figFormat } from "@open-pencil/core/io";
import { computeAllLayouts } from "@open-pencil/core/layout";
import { SceneGraph } from "@open-pencil/scene-graph";
import { join } from "node:path";

const [, work] = process.argv;
const graph = new SceneGraph();
const [page] = graph.getPages();
const fill = (r, g, b) => [{ type: "SOLID", color: { r, g, b, a: 1 }, opacity: 1, visible: true }];
const frame = graph.createNode("FRAME", page.id, {
  name: "Column", x: 24, y: 16, width: 100, height: 104,
  layoutMode: "VERTICAL", primaryAxisSizing: "FIXED", counterAxisSizing: "FIXED",
  paddingLeft: 12, paddingTop: 8, paddingBottom: 8, itemSpacing: 4,
  fills: fill(0.2, 0.25, 0.3),
});
graph.createNode("RECTANGLE", frame.id, { name: "Blue", width: 52, height: 20, fills: fill(0, 0.5, 1) });
graph.createNode("RECTANGLE", frame.id, { name: "Orange", width: 68, height: 16, fills: fill(1, 0.5, 0) });
const textFrame = graph.createNode("FRAME", page.id, {
  name: "Ink overflow", x: 160, y: 16, width: 400, height: 400, layoutMode: "VERTICAL",
  fills: fill(0.2, 0.25, 0.3),
});
graph.createNode("RECTANGLE", textFrame.id, { width: 20, height: 20, fills: fill(0, 0.5, 1) });
graph.createNode("TEXT", textFrame.id, {
  width: 350, height: 16, text: "H", textAutoResize: "NONE", fontFamily: "Inter",
  fontSize: 300, fills: fill(0, 0, 0),
});
computeAllLayouts(graph);
const { data } = await figFormat.writeDocument(graph);
await Bun.write(join(work, "layout.fig"), data);

const opened = await figFormat.readDocument({ name: "Layout.fig", data });
const reference = opened.graph;
const [initial] = reference.getChildren(reference.getPages()[0].id);
const id = initial.id;
const editor = createEditor({ graph: reference });
const boxes = () => {
  const root = reference.getNode(id);
  const box = ({ id, name, width, height }, x, y) => ({ id, name, x, y, width, height });
  return [box(root, root.x, root.y), ...reference.getChildren(root.id).map(child =>
    box(child, root.x + child.x, root.y + child.y))];
};
computeAllLayouts(reference);
const trace = [boxes()];
editor.updateNodeWithUndo(id, { itemSpacing: 18 });
trace.push(boxes());
editor.updateNodeWithUndo(id, { primaryAxisSizing: "HUG" });
trace.push(boxes());
editor.undo.undo();
trace.push(boxes());
editor.undo.undo();
trace.push(boxes());
editor.undo.redo();
trace.push(boxes());
editor.undo.redo();
trace.push(boxes());
await Bun.write(join(work, "expected.json"), JSON.stringify(trace));
