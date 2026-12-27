import { join } from "node:path";
import { createEditor } from "@open-pencil/core";
import { figFormat } from "@open-pencil/core/io";
import { SceneGraph } from "@open-pencil/scene-graph";

const [, work] = process.argv;
const graph = new SceneGraph();
const [page] = graph.getPages();
const red = { r: 1, g: 0, b: 0, a: 1 }, blue = { r: 0, g: 0, b: 1, a: 1 };
const gray = { r: 0.5, g: 0.5, b: 0.5, a: 1 }, green = { r: 0, g: 1, b: 0, a: 1 };
const day = "910:2", night = "910:3", theme = "910:1";
graph.addCollection({ id: theme, name: "Theme", defaultModeId: day,
  modes: [{ modeId: day, name: "Day" }, { modeId: night, name: "Night" }], variableIds: [] });
const variable = { collectionId: theme, description: "", hiddenFromPublishing: false };
graph.addVariable({ ...variable, id: "910:4", name: "Brand", type: "COLOR",
  valuesByMode: { [day]: red, [night]: blue } });
graph.addVariable({ ...variable, id: "910:5", name: "Accent", type: "COLOR",
  valuesByMode: { [day]: { aliasId: "910:4" }, [night]: { aliasId: "910:4" } } });
graph.addVariable({ ...variable, id: "910:6", name: "CardWidth", type: "FLOAT",
  valuesByMode: { [day]: 56, [night]: 64 } });
const oldTheme = "910:8", oldMode = "910:9";
graph.addCollection({ id: oldTheme, name: "OldTheme", defaultModeId: oldMode,
  modes: [{ modeId: oldMode, name: "Default" }], variableIds: [] });
graph.addVariable({ collectionId: oldTheme, description: "", hiddenFromPublishing: false,
  id: "910:7", name: "Deleted", type: "COLOR", valuesByMode: { [oldMode]: green } });
const frame = graph.createNode("FRAME", page.id, {
  name: "Parent", width: 80, height: 80, variableModes: { [theme]: night },
  fills: [{ type: "SOLID", color: { r: 1, g: 1, b: 1, a: 1 }, opacity: 1, visible: true }],
});
graph.createNode("RECTANGLE", frame.id, {
  name: "Child", x: 10, y: 10, width: 32, height: 40,
  fills: [{ type: "SOLID", color: gray, opacity: 1, visible: true }],
});
const stale = graph.createNode("RECTANGLE", page.id, {
  name: "Stale bound", x: 100, width: 20, height: 20,
  fills: [{ type: "SOLID", color: green, opacity: 1, visible: true }],
});
graph.bindVariable(stale.id, "fills/0/color", "910:7");
const editor = createEditor({ graph });
editor.removeCollection(oldTheme);
editor.dispose();
const { data } = await figFormat.writeDocument(graph);
await Bun.write(join(work, "bindings.fig"), data);
