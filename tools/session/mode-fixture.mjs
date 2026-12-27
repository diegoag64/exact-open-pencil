import { join } from "node:path";
import { figFormat } from "@open-pencil/core/io";
import { SceneGraph } from "@open-pencil/scene-graph";

const [, work] = process.argv;
const graph = new SceneGraph();
const [page] = graph.getPages();
const red = { r: 1, g: 0, b: 0, a: 1 }, blue = { r: 0, g: 0, b: 1, a: 1 };
const day = "900:2", night = "900:3", theme = "900:1";
graph.addCollection({ id: theme, name: "Theme", defaultModeId: day,
  modes: [{ modeId: day, name: "Day" }, { modeId: night, name: "Night" }], variableIds: [] });
const variable = { collectionId: theme, type: "COLOR", description: "", hiddenFromPublishing: false };
graph.addVariable({ ...variable, id: "900:4", name: "Base", valuesByMode: { [day]: red, [night]: blue } });
graph.addVariable({ ...variable, id: "900:5", name: "Accent",
  valuesByMode: { [day]: { aliasId: "900:4" }, [night]: { aliasId: "900:4" } } });
const frame = graph.createNode("FRAME", page.id, {
  name: "Parent", width: 80, height: 80, variableModes: { [theme]: night },
  fills: [{ type: "SOLID", color: { r: 1, g: 1, b: 1, a: 1 }, opacity: 1, visible: true }],
});
const child = graph.createNode("RECTANGLE", frame.id, {
  name: "Child", x: 10, y: 10, width: 40, height: 40,
  fills: [{ type: "SOLID", color: red, opacity: 1, visible: true }],
});
graph.bindVariable(child.id, "fills/0/color", "900:5");
const removed = "900:6";
graph.addMode(theme, removed, "Removed");
graph.createNode("RECTANGLE", page.id, {
  name: "Removed override", x: 100, width: 20, height: 20, variableModes: { [theme]: removed },
});
graph.removeMode(theme, removed);
const { data } = await figFormat.writeDocument(graph);
await Bun.write(join(work, "modes.fig"), data);
