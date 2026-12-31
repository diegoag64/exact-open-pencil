import { createDocumentGraph, createEditor } from "@open-pencil/core";
import { FigmaAPI } from "@open-pencil/core/figma-api";
import { figFormat } from "@open-pencil/core/io";
import { createComponentPropertyId } from "@open-pencil/scene-graph/components";
import { recordInstanceOverride } from "@open-pencil/scene-graph/instances";

const graph = createDocumentGraph("design", "light");
const [page] = graph.getPages();
const api = new FigmaAPI(graph);
const theme = api.variables.createVariableCollection("Theme");
const dark = theme.addMode("Dark");
const fill = (r, g, b) => [{ type: "SOLID", color: { r, g, b, a: 1 }, opacity: 1, visible: true }];
const white = fill(1, 1, 1);
const slot = createComponentPropertyId();
const [basic, premium] = ["Basic", "Premium"].map((name, index) => {
  const parent = index ? graph.addPage("Choices") : page;
  const badge = graph.createNode("COMPONENT", parent.id, {
    name, width: 156, height: 44, cornerRadius: 10,
    fills: index ? fill(0.08, 0.52, 0.42) : fill(0.15, 0.32, 0.82),
    componentKey: String(index + 1).repeat(40),
    componentPropertyDefinitions: [{ id: slot, name: "Body", type: "SLOT", defaultValue: "" }],
  });
  graph.createNode("TEXT", badge.id, {
    name: "Label", autoRename: false, x: 38, y: 11, width: 108, height: 22,
    text: name, fontFamily: "Inter", fontSize: 17, textAutoResize: "NONE", fills: white,
  });
  const body = graph.createNode("FRAME", badge.id, {
    name: "Body", x: 14, y: 14, width: 16, height: 16,
    componentPropertyReferences: [{ propertyId: slot, field: "SLOT_CONTENT" }],
  });
  graph.createNode("RECTANGLE", body.id, { name: "Mark", width: 16, height: 16, cornerRadius: 8, fills: white });
  return badge;
});
const button = graph.createNode("COMPONENT", page.id, {
  name: "Button", x: 210, width: 156, height: 44,
});
const badge = graph.createInstance(basic.id, button.id);
const editor = createEditor({ graph });
const property = editor.exposeComponentProperty(badge.id, "INSTANCE_SWAP", "Badge");
if (!property) throw Error("Missing swap property");
graph.updateNode(button.id, {
  componentPropertyDefinitions: button.componentPropertyDefinitions.map(def =>
    ({ ...def, preferredValues: [premium.componentKey] })),
});
const card = graph.createNode("COMPONENT", page.id, {
  name: "Card", y: 90, width: 188, height: 136, cornerRadius: 16, fills: white,
});
for (const [index, name] of ["Action", "Secondary"].entries()) {
  const action = graph.createInstance(button.id, card.id);
  graph.updateNode(action.id, { name, x: 16, y: 16 + index * 60, isExposedInstance: true });
}
const locked = graph.createInstance(card.id, page.id);
graph.updateNode(locked.id, { name: "Locked card", x: 210, y: 90, locked: true });
const editable = graph.createInstance(card.id, page.id);
graph.updateNode(editable.id, { name: "Editable card", x: 420, y: 90 });
editor.flushComponentSync();
const [action] = graph.getChildren(editable.id);
const [custom] = graph.getChildren(action.id);
const [label, body] = graph.getChildren(custom.id);
graph.updateNode(label.id, { text: "Custom" });
recordInstanceOverride(graph, label.id, ["text"]);
api.getNodeById(custom.id).setExplicitVariableModeForCollection(theme, dark);
const [mark] = graph.getChildren(body.id);
graph.updateNode(mark.id, { opacity: 0.5 });
recordInstanceOverride(graph, mark.id, ["opacity"]);
await Bun.write(process.argv[1], (await figFormat.writeDocument(graph)).data);
editor.dispose();
editor.releaseGraphResources();
