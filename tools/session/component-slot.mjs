import { createDocumentGraph, createEditor } from "@open-pencil/core";
import { figFormat } from "@open-pencil/core/io";
import { instanceSlotFrames } from "@open-pencil/scene-graph/slots";

const graph = createDocumentGraph("design", "light");
const [page] = graph.getPages();
const other = graph.addPage("Unopened occurrences");
const fills = (r, g, b) => [{ type: "SOLID", color: { r, g, b, a: 1 }, opacity: 1, visible: true }];
const card = graph.createNode("COMPONENT", page.id, {
  name: "Card", width: 180, height: 100, fills: fills(0.12, 0.16, 0.28),
});
const frame = (name, x) => graph.createNode("FRAME", card.id, { name, x, y: 12, width: 68, height: 40, fills: [] });
const body = frame("Body", 12);
const accent = frame("Accent", 100);
graph.createNode("RECTANGLE", body.id, {
  name: "Body default", width: 68, height: 40, cornerRadius: 8, fills: fills(0.28, 0.54, 0.96),
});
graph.createNode("RECTANGLE", accent.id, {
  name: "Accent default", width: 68, height: 40, cornerRadius: 8, fills: fills(0.32, 0.82, 0.62),
});
for (const [name, x, color] of [["A", 12, [0.95, 0.65, 0.28]], ["B", 60, [0.92, 0.43, 0.54]]])
  graph.createNode("RECTANGLE", card.id, { name, x, y: 64, width: 24, height: 24, cornerRadius: 5, fills: fills(...color) });
const editor = createEditor({ graph });
editor.convertToSlot(accent.id);
for (const p of [page, other]) {
  const instance = graph.createInstance(card.id, p.id);
  graph.updateNode(instance.id, { name: "Card occurrence", x: 205 });
  const [slot] = instanceSlotFrames(graph, instance);
  editor.clearSlot(slot.id);
  if (p === page) graph.createNode("RECTANGLE", slot.id, {
    name: "Owned accent", width: 68, height: 40, cornerRadius: 8, fills: fills(0.83, 0.41, 0.90),
  });
}
if (!process.argv[2]) {
  const locked = graph.createNode("COMPONENT", page.id, {
    name: "Locked", x: 0, y: 130, width: 180, height: 60, fills: fills(0.12, 0.16, 0.28),
  });
  const footer = graph.createNode("FRAME", locked.id, { name: "Footer", width: 180, height: 60 });
  editor.convertToSlot(footer.id);
  graph.updateNode(locked.id, { locked: true });
  const lockedInstance = graph.createInstance(card.id, page.id);
  graph.updateNode(lockedInstance.id, { name: "Locked occurrence", x: 410, locked: true });
  graph.createNode("COMPONENT", page.id, {
    name: "Badge", componentKey: "preferred-badge", x: 205, y: 130, width: 92, height: 36,
    cornerRadius: 18, fills: fills(0.28, 0.54, 0.96),
  });
}
const { data } = await figFormat.writeDocument(graph);
await Bun.write(process.argv[1], data);
if (process.argv[2]) {
  const { graph: reopened } = await figFormat.readDocument({ data });
  const savedCard = reopened.getChildren(reopened.getPages()[0].id).find(node => node.name === "Card");
  const ids = Object.fromEntries(reopened.getChildren(savedCard.id).map(({ id, name }) => [name, id]));
  await Bun.write(process.argv[2], JSON.stringify(ids));
}
editor.dispose();
editor.releaseGraphResources();
