import { createDocumentGraph, createEditor } from "@open-pencil/core";
import { figFormat } from "@open-pencil/core/io";
import { createComponentPropertyId } from "@open-pencil/scene-graph/components";

const graph = createDocumentGraph("design", "light");
const [definitions] = graph.getPages();
const occurrences = graph.addPage("Occurrences");
const component = graph.createNode("COMPONENT", definitions.id, {
  name: "Badge", width: 100, height: 64, layoutMode: "HORIZONTAL",
});
graph.createNode("RECTANGLE", component.id, {
  name: "Ink", width: 36, height: 28,
  fills: [{ type: "SOLID", color: { r: 0.36, g: 0.16, b: 0.84, a: 1 }, opacity: 1, visible: true }],
});
graph.createInstance(component.id, occurrences.id, { x: 20, y: 20 });
graph.createNode("COMPONENT", occurrences.id, {
  name: "Unopened asset", width: 48, height: 32, x: 150, y: 20, componentKey: "unopened",
  fills: [{ type: "SOLID", color: { r: 0.18, g: 0.42, b: 0.92, a: 1 }, opacity: 1, visible: true }],
});
const set = graph.createNode("COMPONENT_SET", occurrences.id, {
  name: "Unopened set", width: 128, height: 48, x: 220, y: 20, componentKey: "unopened-set",
});
graph.createNode("COMPONENT", set.id, {
  name: "State=Default", width: 54, height: 38,
  fills: [{ type: "SOLID", color: { r: 0.1, g: 0.6, b: 0.33, a: 1 }, opacity: 1, visible: true }],
});
graph.createNode("COMPONENT", set.id, {
  name: "State=Alt", x: 64, width: 60, height: 40,
});
await Bun.write(process.argv[1], (await figFormat.writeDocument(graph)).data);

// The swap fits the definition but extends an instance's frame past 8192 px.
const swaps = createDocumentGraph("design", "light");
const [page] = swaps.getPages();
const fills = [{ type: "SOLID", color: { r: 1, g: 0, b: 0, a: 1 }, opacity: 1, visible: true }];
const small = swaps.createNode("COMPONENT", page.id, { name: "Small", width: 32, height: 32, fills });
const large = swaps.createNode("COMPONENT", page.id, {
  name: "Large", x: 60, width: 32, height: 32, clipsContent: false, fills,
});
swaps.createNode("RECTANGLE", large.id, { x: 300, width: 32, height: 32, fills });
const medium = swaps.createNode("COMPONENT", page.id, { name: "Medium", x: 500, width: 64, height: 32, fills });
const propertyId = createComponentPropertyId();
const card = swaps.createNode("COMPONENT", page.id, {
  name: "Card", x: 440, width: 32, height: 32, clipsContent: false,
  componentPropertyDefinitions: [{ id: propertyId, name: "Accessory", type: "INSTANCE_SWAP", defaultValue: small.id }],
});
const child = swaps.createInstance(small.id, card.id);
swaps.updateNode(child.id, { componentPropertyReferences: [{ propertyId, field: "INSTANCE_SWAP" }] });
const frame = swaps.createNode("FRAME", swaps.addPage("Instances").id, {
  name: "Strip", width: 32, height: 32, clipsContent: false, fills,
});
const instance = swaps.createInstance(card.id, frame.id, { x: 8000 });
// A different page already exceeds the budget. Its explicit assignment
// keeps the same ink when the default changes.
const fixed = swaps.createNode("FRAME", swaps.addPage("Overrides").id, {
  name: "Unrelated", width: 32, height: 32, clipsContent: false, fills,
});
const overridden = swaps.createInstance(card.id, fixed.id, { x: 8000 });
const editor = createEditor({ graph: swaps });
editor.setInstanceComponentProperty(overridden.id, propertyId, large.id);
editor.flushComponentSync();
if (overridden.componentPropertyAssignments[propertyId] !== large.id) throw Error("Missing swap override");
await Bun.write(process.argv[2], (await figFormat.writeDocument(swaps)).data);
// The assignment fixes the component but its painted box can inherit a new width.
swaps.deleteNode(fixed.id);
swaps.updateNode(large.id, { width: 332 });
editor.setInstanceComponentProperty(instance.id, propertyId, medium.id);
editor.flushComponentSync();
if (instance.componentPropertyAssignments[propertyId] !== medium.id) throw Error("Missing width override");
await Bun.write(process.argv[3], (await figFormat.writeDocument(swaps)).data);
// Linking the second variant applies Large to the previously unbound layer.
swaps.deleteNode(instance.id);
const cards = swaps.createNode("COMPONENT_SET", page.id, {
  name: "Cards", x: 600, width: 400, height: 80, componentPropertyDefinitions: [
    { id: createComponentPropertyId(), name: "State", type: "VARIANT", defaultValue: "One", variantOptions: ["One", "Two"] },
    { id: createComponentPropertyId(), name: "Badge", type: "INSTANCE_SWAP", defaultValue: large.id },
    { id: createComponentPropertyId(), name: "Other", type: "INSTANCE_SWAP", defaultValue: large.id },
  ],
});
for (const State of ["One", "Two"]) {
  const first = State === "One";
  const member = swaps.createNode("COMPONENT", cards.id, {
    name: "State=" + State, componentPropertyValues: { State }, y: first ? 0 : 40,
    width: 32, height: 32, clipsContent: false,
  });
  const badge = swaps.createInstance(first ? large.id : small.id, member.id);
  if (first) swaps.updateNode(badge.id, { componentPropertyReferences: [
    { propertyId: cards.componentPropertyDefinitions[1].id, field: "INSTANCE_SWAP" },
  ] });
  else swaps.createInstance(member.id, frame.id, { x: 8000 });
}
editor.flushComponentSync();
await Bun.write(process.argv[4], (await figFormat.writeDocument(swaps)).data);
editor.dispose();
editor.releaseGraphResources();

// Only the instance has Show badge enabled. Linking the distant rectangle
// would reveal it beyond the raster limit of the containing frame.
const visibility = createDocumentGraph("design", "light");
const button = visibility.createNode("COMPONENT", visibility.getPages()[0].id, {
  name: "Button", width: 32, height: 32, clipsContent: false, fills,
});
const hidden = { width: 32, height: 32, visible: false, fills };
const badge = visibility.createNode("RECTANGLE", button.id, { ...hidden, name: "Badge" });
const far = visibility.createNode("RECTANGLE", button.id, { ...hidden, name: "Far", x: 300 });
const near = visibility.createNode("RECTANGLE", button.id, { ...hidden, name: "Near", x: 32 });
const strip = visibility.createNode("FRAME", visibility.addPage("Instances").id, {
  width: 32, height: 32, clipsContent: false, fills,
});
const copy = visibility.createInstance(button.id, strip.id, { x: 8000 });
const author = createEditor({ graph: visibility });
const show = author.exposeComponentProperty(badge.id, "VISIBLE", "Show badge");
author.setInstanceComponentProperty(copy.id, show, "true");
author.flushComponentSync();
await Bun.write(process.argv[5], (await figFormat.writeDocument(visibility)).data);
// Link Far and Near in the worker, since FIG import records a separate
// visibility override for each layer already driven by an assignment.
author.setInstanceComponentProperty(copy.id, show, "false");
author.flushComponentSync();
await Bun.write(process.argv[6], (await figFormat.writeDocument(visibility)).data);
// Start the move with both layers linked, before the worker loads Instances.
author.bindComponentProperty(far.id, "VISIBLE", show);
author.bindComponentProperty(near.id, "VISIBLE", show);
const mark = author.createComponentProperty(button.id, "Show mark", "BOOLEAN", "false");
author.setInstanceComponentProperty(copy.id, mark, "true");
author.flushComponentSync();
await Bun.write(process.argv[7], (await figFormat.writeDocument(visibility)).data);
author.dispose();
author.releaseGraphResources();

// The small original label fits on Instances. Giving the same text to
// a larger auto-width layer at the far edge would exceed the raster limit.
const text = createDocumentGraph("design", "light");
const cardText = text.createNode("COMPONENT", text.getPages()[0].id, {
  name: "Title", width: 160, height: 64, clipsContent: false, fills,
});
const title = text.createNode("TEXT", cardText.id, {
  name: "Label", text: "Go", fontFamily: "Inter", fontSize: 12, textAutoResize: "NONE",
  width: 100, height: 20, fills,
});
for (const [name, x] of [["Far", 140], ["Near", 0]]) {
  text.createNode("TEXT", cardText.id, {
    name, x, y: 20, text: "I", fontFamily: "Inter", fontSize: 28, textAutoResize: "WIDTH_AND_HEIGHT",
    width: 12, height: 34, fills,
  });
}
const container = text.createNode("FRAME", text.addPage("Instances").id, {
  width: 32, height: 64, clipsContent: false, fills,
});
const occurrence = text.createInstance(cardText.id, container.id, { x: 8000 });
const textEditor = createEditor({ graph: text });
const labelId = textEditor.exposeComponentProperty(title.id, "TEXT", "Label");
textEditor.setInstanceComponentProperty(occurrence.id, labelId, "Upgrade");
textEditor.flushComponentSync();
await Bun.write(process.argv[8], (await figFormat.writeDocument(text)).data);
// Detaching reverses the risk: only the short override fits at the far edge.
textEditor.setInstanceComponentProperty(occurrence.id, labelId, "I");
textEditor.setComponentPropertyDefault(cardText.id, labelId, "Upgrade");
for (const layer of text.getChildren(cardText.id).slice(1))
  textEditor.bindComponentProperty(layer.id, "TEXT", labelId);
textEditor.flushComponentSync();
await Bun.write(process.argv[9], (await figFormat.writeDocument(text)).data);
// Only the destination assignment expands a moved layer on Instances.
const details = textEditor.createComponentProperty(cardText.id, "Details", "TEXT", "I");
textEditor.setInstanceComponentProperty(occurrence.id, details, "Upgrade");
textEditor.flushComponentSync();
await Bun.write(process.argv[10], (await figFormat.writeDocument(text)).data);
textEditor.dispose();
textEditor.releaseGraphResources();
