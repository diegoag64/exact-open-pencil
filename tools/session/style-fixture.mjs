import { join } from "node:path";
import { figFormat } from "@open-pencil/core/io";
import { SceneGraph } from "@open-pencil/scene-graph";
import { internalCanvas } from "@open-pencil/scene-graph/shared-styles";

const [, work] = process.argv;
const graph = new SceneGraph();
const [page] = graph.getPages();
const color = (r, g, b) => ({ r, g, b, a: 1 });
const solid = value => [{ type: "SOLID", color: value, opacity: 1, visible: true }];
const blue = solid(color(0, 0, 1)), green = solid(color(0, 1, 0)), red = solid(color(1, 0, 0));
const frame = graph.createNode("FRAME", page.id, { name: "Swatches", width: 260, height: 156,
  fills: solid(color(1, 1, 1)) });
const swatch = (name, x, fills, fillStyleId = null, y = 24, height = 70) =>
  graph.createNode("RECTANGLE", frame.id, { name, x, y, width: 54, height, fills, fillStyleId });
const internal = internalCanvas(graph).id;
function style(type, name, fields) {
  const node = graph.createNode(type === "TEXT" ? "TEXT" : "RECTANGLE", internal,
    { name, sharedStyleType: type, internalOnly: true, ...fields });
  graph.updateNode(node.id, { source: { ...node.source, id: node.id } });
  return node.id;
}
const accent = style("FILL", "Ocean", { fills: blue });
style("TEXT", "Large label", { text: "Ag", fontFamily: "Inter", fontSize: 32 });
swatch("Target", 20, green);
swatch("Source", 104, blue, accent);
swatch("Peer", 188, blue, accent);
swatch("Stale", 20, red, "910:99", 106, 26);
graph.createNode("TEXT", page.id, { name: "Label", autoRename: false, x: 104, y: 160, text: "Swatches",
  width: 64, height: 16, fontFamily: "Inter", fontSize: 12, textAutoResize: "WIDTH_AND_HEIGHT",
  fills: solid(color(0, 0, 0)) });
graph.createNode("TEXT", page.id, { name: "Range label", autoRename: false, x: 12, y: 240, text: "Selected Untouched",
  width: 320, height: 70, fontFamily: "Inter", fontSize: 18, textAutoResize: "NONE",
  fills: solid(color(0, 0, 0)) });
graph.addCollection({ id: "910:1", name: "Palette", defaultModeId: "910:2",
  modes: [{ modeId: "910:2", name: "Default" }], variableIds: [] });
graph.addVariable({ id: "910:3", collectionId: "910:1", name: "Coral", type: "COLOR", description: "",
  hiddenFromPublishing: false, valuesByMode: { "910:2": color(1, 0, 0) } });
graph.addVariable({ id: "910:4", collectionId: "910:1", name: "Display size", type: "FLOAT", description: "",
  hiddenFromPublishing: false, valuesByMode: { "910:2": 32 } });
await Bun.write(join(work, "styles.fig"), (await figFormat.writeDocument(graph)).data);

const heading = style("TEXT", "Heading", { text: "Ag", fontFamily: "Inter", fontSize: 14 });
graph.addCollection({ id: "920:1", name: "Type scale", defaultModeId: "920:2",
  modes: [{ modeId: "920:2", name: "Compact" }, { modeId: "920:3", name: "Roomy" }], variableIds: [] });
graph.addVariable({ id: "920:4", collectionId: "920:1", name: "Title", type: "FLOAT", description: "",
  hiddenFromPublishing: false, valuesByMode: { "920:2": 18, "920:3": 30 } });
graph.addVariable({ id: "920:5", collectionId: "920:1", name: "Family", type: "STRING", description: "",
  hiddenFromPublishing: false, valuesByMode: { "920:2": "Inter", "920:3": "Inter" } });
function title(parent, name, y, variableModes = {}) {
  graph.createNode("TEXT", parent.id, { name, autoRename: false, text: name, x: 12, y, width: 220, height: 42,
    fontFamily: "Inter", fontSize: 14, textAutoResize: "NONE", textStyleId: heading, variableModes,
    fills: solid(color(0, 0, 0)) });
}
title(page, "Compact", 320);
title(page, "Roomy", 370, { "920:1": "920:3" });
title(graph.addPage("Later"), "Later title", 20, { "920:1": "920:3" });
await Bun.write(join(work, "headings.fig"), (await figFormat.writeDocument(graph)).data);
