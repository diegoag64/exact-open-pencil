import { createDocumentGraph, createEditor } from "@open-pencil/core";
import { FigmaAPI } from "@open-pencil/core/figma-api";
import { figFormat } from "@open-pencil/core/io";
import { createComponentPropertyId } from "@open-pencil/scene-graph/components";
import { recordInstanceOverride } from "@open-pencil/scene-graph/instances";
import { instanceSlotFrames } from "@open-pencil/scene-graph/slots";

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

if (process.argv[2]) {
  const design = createDocumentGraph("design", "light");
  const [sheet] = design.getPages();
  const createBadge = (page, name, x, fills) => {
    const badge = design.createNode("COMPONENT", page.id, {
      name, x, y: 0, width: 154, height: 44, cornerRadius: 10, fills,
    });
    design.createNode("TEXT", badge.id, {
      name: "Label", x: 12, y: 10, width: 130, height: 24, text: name, textAlignHorizontal: "CENTER",
      fontFamily: "Inter", fontSize: 18, textAutoResize: "NONE", fills: white,
    });
    return badge;
  };
  const basic = createBadge(sheet, "Basic", 16, fill(0.15, 0.32, 0.82));
  createBadge(sheet, "Premium", 222, fill(0.08, 0.52, 0.42));
  const custom = createBadge(sheet, "Custom", 428, fill(0.69, 0.26, 0.1));
  const variants = [
    { state: "Light", y: 0, height: 172 },
    { state: "Dark", y: 198, height: 116 },
    { state: "Plain", y: 338, height: 52 },
  ];
  const cards = design.createNode("COMPONENT_SET", sheet.id, {
    name: "Cards", y: 84, width: 186, height: 390, componentPropertyDefinitions: [
      { id: "prop:state", name: "State", type: "VARIANT", defaultValue: "Light",
        variantOptions: variants.map(item => item.state) },
    ],
  });
  const author = createEditor({ graph: design });
  for (const { state, y, height } of variants) {
    const dark = state === "Dark";
    const variant = design.createNode("COMPONENT", cards.id, {
      name: "State=" + state, y, width: 186, height, cornerRadius: 16,
      componentPropertyValues: { State: state }, fills: dark ? fill(0.13, 0.16, 0.25) : white,
    });
    design.createNode("TEXT", variant.id, {
      name: "State", x: 16, y: 14, width: 154, height: 24, text: state, fontFamily: "Inter",
      fontSize: 18, textAutoResize: "NONE", fills: dark ? white : fill(0.13, 0.16, 0.25),
    });
    if (state === "Plain") continue;
    const layer = design.createInstance(dark ? custom.id : basic.id, variant.id);
    design.updateNode(layer.id, { name: "Badge", x: 16, y: 54 });
    if (!dark) {
      author.exposeComponentProperty(layer.id, "INSTANCE_SWAP", "Badge");
      const extra = design.createInstance(basic.id, variant.id);
      design.updateNode(extra.id, { name: "Second", x: 16, y: 110 });
    }
    for (const [column, role] of ["inherited", "explicit"].entries()) {
      const instance = design.createInstance(variant.id, sheet.id);
      design.updateNode(instance.id, { name: state + " " + role, x: 206 * (column + 1), y: cards.y + y });
    }
  }
  const pairs = design.addPage("Pairs");
  const [, dark] = design.getChildren(cards.id);
  const pair = design.createNode("COMPONENT", pairs.id, {
    name: "Pair", width: 218, height: 340, cornerRadius: 20, fills: fill(0.88, 0.9, 0.95),
  });
  for (const [index, name] of ["Action", "Secondary"].entries())
    design.createInstance(dark.id, pair.id, { name, x: 16, y: 16 + index * 192, isExposedInstance: true });
  design.createInstance(pair.id, pairs.id, { name: "Peer", x: 240 });
  design.createInstance(pair.id, pairs.id, { name: "Editable pair", x: 480 });
  const parts = design.addPage("Parts");
  const choices = design.addPage("Choices");
  const violet = createBadge(choices, "Violet", 16, fill(0.43, 0.19, 0.78));
  const star = design.createNode("COMPONENT", parts.id, {
    name: "Star", x: 16, width: 24, height: 24, fills: [],
  });
  design.createNode("STAR", star.id, { name: "Mark", width: 24, height: 24, fills: fill(1, 0.8, 0.22) });
  const orbit = createBadge(choices, "Orbit", 222, fill(0.14, 0.24, 0.6));
  design.createInstance(star.id, orbit.id, { x: 12, y: 10 });
  // This copy first appears when Choices loads, even when Orbit is already in use.
  const icon = design.createNode("FRAME", violet.id, {
    name: "Icon", x: 12, y: 10, width: 24, height: 24, fills: [],
  });
  author.convertToSlot(icon.id);
  const slotted = design.createInstance(violet.id, choices.id, { name: "Slotted", x: 16, y: 76 });
  const [body] = instanceSlotFrames(design, slotted);
  author.addInstanceToSlot(body.id, star.id);
  const cyclic = design.createNode("COMPONENT", parts.id, { name: "Contains Pair", x: 90 });
  design.createInstance(pair.id, cyclic.id);
  const indirect = design.createNode("COMPONENT", choices.id, { name: "Indirect", x: 426 });
  design.createInstance(cyclic.id, indirect.id);
  for (const page of [choices, parts]) design.createNode("RECTANGLE", page.id, { name: "Unrelated", x: 730 });
  author.flushComponentSync();
  await Bun.write(process.argv[2], (await figFormat.writeDocument(design)).data);
  author.dispose();
  author.releaseGraphResources();
}
