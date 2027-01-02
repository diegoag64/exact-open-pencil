import { createDocumentGraph, createEditor } from "@open-pencil/core";
import { figFormat } from "@open-pencil/core/io";
import { parseFigFile } from "@open-pencil/core/io/formats/fig";
import { materializeLibraryAsset, publishLibraryInDocument } from "@open-pencil/core/library";

export async function librarySwapFixture({
  framed = false, transparent = false, horizontal = false, wide = false, newIcon = false, recreate = false,
  publishWorkspace,
} = {}) {
  let library = createDocumentGraph("design", "light");
  const [page] = library.getPages();
  const fill = (r, g, b) => [{ type: "SOLID", color: { r, g, b, a: 1 }, opacity: 1, visible: true }];
  const mark = { width: 32, height: 32, cornerRadius: 16 };
  const icon = library.createNode("COMPONENT", page.id, {
    ...mark, name: "Original", componentKey: "original", fills: fill(0.12, 0.32, 0.86),
  });
  const button = library.createNode("COMPONENT", page.id, {
    name: "Button", componentKey: publishWorkspace ? null : "button", width: 100, height: 56, cornerRadius: 10,
    fills: fill(1, 1, 1),
  });
  const layer = library.createInstance(icon.id, button.id, { x: 34, y: 12 });
  const editor = createEditor({ graph: library });
  editor.exposeComponentProperty(layer.id, "INSTANCE_SWAP", "Icon");
  editor.flushComponentSync();
  editor.dispose();
  const card = library.createNode("COMPONENT", page.id, {
    name: "Card", componentKey: "card", width: 144, height: 100, cornerRadius: 16,
    fills: transparent ? [] : fill(0.7, 0.8, 1),
  });
  if (framed) library.updateNode(card.id, {
    layoutMode: "HORIZONTAL", paddingLeft: 22, paddingTop: 22, primaryAxisSizing: "FIXED", counterAxisSizing: "FIXED",
  });
  const action = library.createInstance(button.id, card.id, { x: 22, y: 22 });
  library.updateNode(action.id, { name: "Action", isExposedInstance: true });
  if (transparent) {
    const inset = library.createNode("FRAME", card.id, {
      name: "Inset", layoutPositioning: "ABSOLUTE", x: 2, y: 24, width: 14, height: 32, fills: [],
    });
    library.createNode("RECTANGLE", inset.id, {
      name: "Locked shape", width: 14, height: 18, locked: true, fills: fill(0, 0, 0),
    });
    library.createNode("ELLIPSE", card.id, {
      name: "Border", layoutPositioning: "ABSOLUTE", x: 6, y: 62, width: 10, height: 24, fills: [],
      strokes: [{ ...fill(0, 0, 0)[0], weight: 6, align: "OUTSIDE" }],
    });
  }
  const publish = async () => {
    if (publishWorkspace) return publishWorkspace(library);
    // Model earlier workspace publications whose replacement already has its own FIG GUID.
    if (recreate) library = await parseFigFile((await figFormat.writeDocument(library)).data);
    return publishLibraryInDocument(library, { libraryId: "cards", name: "Cards" });
  };
  const v1 = await publish();
  const consumer = createDocumentGraph("design", "light");
  const [target] = consumer.getPages();
  const { componentId } = materializeLibraryAsset(consumer, v1, "card");
  const place = (parent, name, y, control = false, placementLocked = false) => {
    const locked = control && !transparent;
    if (!framed) return consumer.createInstance(componentId, parent.id, { name, x: 0, y, locked });
    const frame = consumer.createNode("FRAME", parent.id, {
      name: locked ? "Locked frame" : "Editable frame", x: 0, y, width: 208, height: 124, locked,
      fills: fill(1, 1, 1),
    });
    if (horizontal) {
      consumer.updateNode(frame.id, {
        layoutMode: "HORIZONTAL", primaryAxisSizing: control ? "FIXED" : "HUG", counterAxisSizing: "HUG",
        paddingLeft: 12, paddingRight: 12, paddingTop: 12, paddingBottom: 12, itemSpacing: 12,
        width: control ? 256 : 200,
      });
      consumer.createInstance(componentId, frame.id, { name, x: 12, y: 12, locked: placementLocked });
      consumer.createNode(control ? "RECTANGLE" : "ELLIPSE", frame.id, {
        name: control ? "Fixed marker" : "Marker", x: 168, y: 12, width: 20, height: 100, fills: fill(0.43, 0.23, 0.83),
      });
      return;
    }
    if (name === "Edited card" || (transparent && control)) consumer.createNode("RECTANGLE", frame.id, {
      name: control ? "Backing" : "Behind", x: 2, y: 32, width: 68, height: 70, fills: fill(1, 0, 0),
    });
    if (transparent && name === "Edited card") {
      consumer.updateNode(frame.id, { clipsContent: true });
      consumer.createNode("FRAME", frame.id, {
        name: "Empty", x: 105, y: 50, width: 30, height: 22, fills: [], clipsContent: true,
      });
    }
    consumer.createInstance(componentId, frame.id, { name, x: 12, y: 12 });
    if (control) consumer.createNode("FRAME", frame.id, {
      name: "Spacer", x: 32, y: 32, width: 50, height: 50, fills: [],
    });
  };
  place(target, "Edited card", 0);
  place(target, "Inherited card", framed ? 156 : 120, true);
  const local = consumer.createNode("COMPONENT", target.id, {
    ...mark, name: "Local", x: horizontal ? 280 : 240, y: 34, fills: fill(0.92, 0.26, 0.06),
  });
  const later = consumer.addPage("Later");
  const container = framed ? consumer.createNode("FRAME", later.id, { name: "Outer", width: 240, height: 160 }) : later;
  place(container, "Later card", 0);
  if (horizontal) {
    place(later, "Later editable", 180);
    if (wide) {
      // Fits at 8180, but a 40-unit Card update would exceed the raster budget.
      const row = consumer.getChildren(later.id)[1];
      consumer.updateNode(row.id, { paddingRight: 7992, width: 8180 });
    }
    place(later, "Later locked", 336, false, true);
    const other = consumer.addPage("Unrelated");
    consumer.createNode("RECTANGLE", other.id, { name: "Untouched", width: 24, height: 16 });
  }
  if (publishWorkspace) library.createCollection("Theme");
  library.updateNode(card.id, { width: 184, fills: fill(0.4, 0.84, 0.66) });
  library.updateNode(button.id, { width: 120 });
  if (newIcon) {
    const [property] = library.getNode(button.id).componentPropertyDefinitions;
    const [row] = consumer.getChildren(container.id);
    const [placed] = consumer.getChildren(row.id);
    const [nested] = consumer.getChildren(placed.id);
    const reader = createEditor({ graph: consumer });
    reader.setInstanceComponentProperty(nested.id, property.id, local.id);
    reader.flushComponentSync();
    reader.dispose();
    const fresh = library.createNode("COMPONENT", page.id, {
      ...mark, name: "Fresh", componentKey: "fresh", fills: fill(0.18, 0.76, 0.28),
    });
    const author = createEditor({ graph: library });
    let propertyId = property.id;
    if (recreate) {
      if (!author.deleteComponentProperty(button.id, propertyId)) throw Error("Delete original Icon");
      propertyId = author.exposeComponentProperty(layer.id, "INSTANCE_SWAP", "Icon");
    }
    author.setComponentPropertyDefault(button.id, propertyId, fresh.id);
    author.flushComponentSync();
    author.dispose();
  }
  const v2 = await publish();
  return {
    consumer: (await figFormat.writeDocument(consumer)).data,
    publication: publishWorkspace ? v2.data : (await figFormat.writeDocument(library)).data,
  };
}

if (import.meta.main) {
  const wide = process.argv[3] === "wide";
  const newIcon = process.argv[3] === "button";
  const horizontal = wide || newIcon || process.argv[3] === "horizontal";
  const { consumer, publication } = await librarySwapFixture({
    framed: horizontal || process.argv[3] === "framed", horizontal, wide, newIcon,
  });
  await Bun.write(process.argv[1], consumer);
  await Bun.write(process.argv[2], publication);
  if (process.argv[4]) {
    const clear = await librarySwapFixture({ framed: true, transparent: true });
    await Bun.write(process.argv[4], clear.consumer);
  }
}
