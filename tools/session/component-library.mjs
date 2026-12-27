import { createDocumentGraph } from "@open-pencil/core";
import { figFormat } from "@open-pencil/core/io";
import { materializeLibraryAsset, publishLibraryInDocument, readPublishedLibraryRevision } from "@open-pencil/core/library";

const [consumerPath, v2Path, plainPath] = process.argv.slice(1);
const fill = (r, g, b) => [{ type: "SOLID", color: { r, g, b, a: 1 }, opacity: 1, visible: true }];

const library = createDocumentGraph("design", "light");
const [libPage] = library.getPages();
const button = library.createNode("COMPONENT", libPage.id, {
  name: "Button", componentKey: "button", width: 80, height: 40, fills: fill(0.18, 0.42, 0.92), cornerRadius: 8,
});
library.createNode("RECTANGLE", button.id, {
  name: "Accent", x: 10, y: 10, width: 20, height: 20, fills: fill(0.95, 0.97, 1),
});
const chip = library.createNode("COMPONENT", libPage.id, {
  name: "Chip", componentKey: "chip", x: 120, y: 0, width: 64, height: 32, fills: fill(0.12, 0.65, 0.42), cornerRadius: 16,
});
const publish = async () => {
  await publishLibraryInDocument(library, { libraryId: "design-kit", name: "Design Kit", assetIds: [button.id, chip.id] });
  const bytes = (await figFormat.writeDocument(library)).data;
  return { bytes, revision: await readPublishedLibraryRevision(library) };
};

const v1 = await publish();
const consumer = createDocumentGraph("design", "light");
const [page] = consumer.getPages();
const buttonId = materializeLibraryAsset(consumer, v1.revision, "button").componentId;
const chipId = materializeLibraryAsset(consumer, v1.revision, "chip").componentId;
consumer.createInstance(buttonId, page.id, { name: "Primary Button", x: 20, y: 20 });
consumer.createInstance(chipId, page.id, { name: "Status Chip", x: 20, y: 88 });
await Bun.write(consumerPath, (await figFormat.writeDocument(consumer)).data);

library.updateNode(button.id, { width: 120, height: 48, fills: fill(0.88, 0.32, 0.24) });
library.updateNode(chip.id, { width: 96, height: 32, fills: fill(0.92, 0.66, 0.14) });
const v2 = await publish();
await Bun.write(v2Path, v2.bytes);

const plain = createDocumentGraph("design", "light");
const [plainPage] = plain.getPages();
plain.createNode("RECTANGLE", plainPage.id, { name: "Plain", width: 48, height: 48, fills: fill(0.5, 0.5, 0.5) });
await Bun.write(plainPath, (await figFormat.writeDocument(plain)).data);
