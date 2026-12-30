// Produce a real archive in the prepared source with two distinct kinds of overflow.
import { setPageBackgrounds } from "@open-pencil/core/figma-api";
import { computeAllLayouts } from "@open-pencil/core/layout";
import { figFormat } from "@open-pencil/core/io";
import { getAxisAlignedWorldBounds } from "@open-pencil/scene-graph/coordinate";
import { SceneGraph } from "@open-pencil/scene-graph";
import { createMarqueeScene } from "./tests/helpers/canvas/marquee/scene.ts";

const smallZoom = new SceneGraph();
const { layer } = createMarqueeScene(smallZoom, smallZoom.getPages()[0].id);
// Keep the reference origin and color, reducing only the far edges to fit
// the single-layer raster limit. The drag still catches the layer.
smallZoom.updateNode(layer, { width: 3000, height: 2000 });
await Bun.write(process.env.GEOMETRY + ".low-zoom.fig", (await figFormat.writeDocument(smallZoom)).data);

const graph = new SceneGraph();
const page = graph.getPages()[0];
const solid = (r, g, b) => ({
  type: "SOLID", color: { r, g, b, a: 1 }, opacity: 1, visible: true,
});
// tests/e2e/viewport/zoom-pan.spec.ts
const grid = new SceneGraph();
const gridPage = grid.getPages()[0];
for (let i = 0; i < 200; i++) {
  grid.createNode("RECTANGLE", gridPage.id, {
    x: (i % 15) * 60, y: Math.floor(i / 15) * 60, width: 50, height: 50,
    fills: [solid(0.5, 0.5, 0.8)],
  });
}
await Bun.write(process.env.GEOMETRY + ".viewport-first.txt", grid.getNode(gridPage.id).childIds[0]);
await Bun.write(process.env.GEOMETRY + ".viewport.fig", (await figFormat.writeDocument(grid)).data);
// Same tile keys as the first grid, different artwork on every tile.
const alternateGrid = grid.addPage("Alternate");
for (const row of grid.getChildren(gridPage.id)) {
  grid.createNode("RECTANGLE", alternateGrid.id, {
    x: row.x, y: row.y, width: row.width, height: row.height, fills: [solid(0, 1, 0)],
  });
}
await Bun.write(process.env.GEOMETRY + ".grid-pages.fig", (await figFormat.writeDocument(grid)).data);


const frame = graph.createNode("FRAME", page.id, {
  width: 400, height: 300, clipsContent: false, fills: [solid(1, 0, 0)],
});
graph.createNode("RECTANGLE", frame.id, {
  x: 100, y: 20, width: 700, height: 40, fills: [solid(0, 1, 0)],
});
graph.createNode("RECTANGLE", page.id, {
  x: 200, y: 100, width: 100, height: 100, fills: [solid(0, 0, 1)],
  strokes: [{ ...solid(0, 0, 0), weight: 20, align: "OUTSIDE" }],
});
const { data } = await figFormat.writeDocument(graph);
await Bun.write(process.env.GEOMETRY, data);

// Navigation exercises a distinct archive so existing geometry checks stay single-page.
const second = graph.addPage("Details");
setPageBackgrounds(graph, page, [solid(1, 1, 0)]);
setPageBackgrounds(graph, second, [{ ...solid(0, 1, 1), opacity: 0.5 }]);
graph.createNode("RECTANGLE", second.id, {
  name: "Detail", width: 80, height: 60, fills: [solid(0, 1, 0)],
});
const unsupported = graph.addPage("Unsupported");
// Exceed the 4096-point leaf limit so navigation must reject this page.
graph.createNode("RECTANGLE", unsupported.id, { width: 4097, height: 40 });
await Bun.write(process.env.GEOMETRY + ".pages.fig", (await figFormat.writeDocument(graph)).data);

function leftInk(graph, parent, width = 240) {
  graph.createNode("TEXT", parent.id, {
    x: -width, y: 120, width, height: 60, text: "H", textAutoResize: "NONE",
    fontFamily: "Inter", fontSize: 24, textAlignHorizontal: "CENTER", textAlignVertical: "CENTER",
    fills: [solid(1, 0, 0)],
  });
}

const clickScene = new SceneGraph();
const { createSectionClickScene } = await import("./tests/helpers/canvas/section-clicks/scene.ts");
createSectionClickScene(clickScene, clickScene.getPages()[0].id);
await Bun.write(process.env.GEOMETRY + ".section-clicks.fig", (await figFormat.writeDocument(clickScene)).data);

const swatch = [...clickScene.nodes.values()].find(node => node.name === "Child");
clickScene.updateNode(swatch.id, { fills: [solid(0.1, 0.4, 0.8)] });
await Bun.write(process.env.GEOMETRY + ".section-painted.fig", (await figFormat.writeDocument(clickScene)).data);

const emptyFrameInSection = [...clickScene.nodes.values()].find(node => node.name === "Empty");
clickScene.updateNode(emptyFrameInSection.id, { fills: [] });
const sectionPage = clickScene.getPages()[0].id;
for (const painted of [true, false]) {
  if (!painted) clickScene.updateNode(emptyFrameInSection.parentId, { fills: [] });
  if (clickScene.hitTestDeep(150, 155, sectionPage, 3.5)?.name !== (painted ? "Section" : undefined) ||
      clickScene.hitTestSelectable(150, 155, sectionPage, new Set(), { pad: 3.5 })?.name !==
        (painted ? "Empty" : undefined)) throw Error("Reference clear frame hit changed");
  await Bun.write(process.env.GEOMETRY + (painted ? ".empty-clear.fig" : ".both-clear.fig"),
    (await figFormat.writeDocument(clickScene)).data);
}

const pairs = new SceneGraph();
const pairsPage = pairs.getPages()[0].id;
for (const [name, y] of [["Light", 0], ["Dark", 300]]) {
  const parent = pairs.createNode("SECTION", pairsPage, {
    name, y, width: 760, height: 260, fills: [solid(0.85, 0.85, 0.85)],
  });
  for (const x of [40, 380]) {
    const label = name + (x === 40 ? " A" : " B");
    const frame = pairs.createNode("FRAME", parent.id, {
      name: label, x, y: 40, width: 300, height: 180, fills: [solid(1, 1, 1)],
    });
    pairs.createNode("RECTANGLE", frame.id, {
      name: label + " chip", x: 40, y: 40, width: 120, height: 60,
      fills: [y ? solid(0.2, 0.3, 0.6) : solid(0.5, 0.7, 1)],
    });
    if (pairs.hitTestSelectable(x + 80, y + 100, pairsPage, new Set(), { pad: 3.5 })?.name !== label + " chip")
      throw Error("Reference sibling section changed");
  }
}
await Bun.write(process.env.GEOMETRY + ".section-pair.fig", (await figFormat.writeDocument(pairs)).data);

const upper = pairs.getChildren(pairsPage)[1];
pairs.updateNode(upper.id, { x: 80, y: 80 });
// An unlocked top-level rectangle behind painted padding must never start a move.
const behind = pairs.createNode("RECTANGLE", pairsPage, {
  name: "Covered", x: 90, y: 95, width: 80, height: 50, fills: [solid(1, 0.5, 0.2)],
});
pairs.insertChildAt(behind.id, pairsPage, 1);
for (const transparent of [false, true]) {
  if (transparent) {
    pairs.deleteNode(behind.id);
    pairs.updateNode(upper.id, { fills: [] });
  }
  for (const [x, y, name] of [[100, 110, transparent ? "Light A chip" : "Dark"], [150, 130, "Dark A"]]) {
    const target = pairs.hitTestSelectable(x, y, pairsPage, new Set(), { pad: 3.5 }) ??
      pairs.hitTestOpenContainer(x, y, pairsPage);
    if (target?.name !== name) throw Error("Reference section overlap changed " + target?.name);
  }
  await Bun.write(process.env.GEOMETRY + (transparent ? ".over-glass.fig" : ".over-solid.fig"),
    (await figFormat.writeDocument(pairs)).data);
}

const swatches = new SceneGraph();
const { createSwatchRows } = await import("./tests/helpers/canvas/section-clicks/scene.ts");
const swatchPage = swatches.getPages()[0].id;
const sample = createSwatchRows(swatches, swatchPage);
for (const [id, name] of [[sample.lightSwatch, "Light Row 1"], [sample.lightRowTwoSwatch, "Light Row 2"],
    [sample.darkSwatch, "Dark Row 2"]]) {
  const { x, y } = swatches.getAbsolutePosition(id);
  const row = swatches.hitTestSelectable(x + 60, y + 30, swatchPage, new Set(), { pad: 3.5 });
  if (row?.name !== name) throw Error("Unexpected swatch target " + row?.name);
}
for (const [x, y, target] of [[170, 70, "Light Row 1"], [240, 130, "Rows"], [240, 104, "Light Row 1"]]) {
  if (swatches.hitTestSelectable(x, y, swatchPage, new Set(), { pad: 3.5 })?.name !== target ||
      swatches.hitTestDeep(x, y, swatchPage, 3.5)?.name !== "Rows" ||
      swatches.hitTestOpenContainer(x, y, swatchPage)) throw Error("Reference auto-layout gap changed");
}
await Bun.write(process.env.GEOMETRY + ".section-swatches.fig", (await figFormat.writeDocument(swatches)).data);

const mixed = new SceneGraph(), mixedPage = mixed.getPages()[0].id;
const samples = createSwatchRows(mixed, mixedPage);
mixed.updateNode(mixed.getNode(samples.lightSwatch).parentId, { visible: false, clipsContent: false });
mixed.updateNode(mixed.getNode(samples.darkSwatch).parentId, { locked: true });
for (const [x, y, expected] of [[240, 70, "Light Row 1"], [100, 470, "Dark Row 2"]]) {
  for (const locked of [true, false])
    if (mixed.hitTestSelectable(x, y, mixedPage, new Set(), { pad: 3.5, locked })?.name !== expected)
      throw Error("Reference inaccessible swatch changed");
  if (mixed.hitTestDeep(x, y, mixedPage, 3.5)?.name !== "Rows") throw Error("Reference deep row changed");
}
await Bun.write(process.env.GEOMETRY + ".mixed-row.fig", (await figFormat.writeDocument(mixed)).data);

const rowOne = swatches.getNode(swatches.getNode(sample.lightSwatch).parentId).parentId;
const rowParent = swatches.getNode(rowOne).parentId;
const white = [solid(1, 1, 1)];
swatches.updateNode(rowParent, { layoutMode: "NONE", fills: white });
for (const locked of [false, true])
  if (swatches.hitTestSelectable(170, 70, swatchPage, new Set(), { pad: 3.5, locked })?.id !== rowOne)
    throw Error("Reference painted parent gap changed");
await Bun.write(process.env.GEOMETRY + ".painted-parent.fig", (await figFormat.writeDocument(swatches)).data);
swatches.updateNode(rowOne, { fills: white });
const cards = swatches.getChildren(rowOne);
if (swatches.hitTestSelectable(240, 104, swatchPage, new Set([cards[0].id]), { pad: 3.5 })?.id !== cards[1].id)
  throw Error("Reference open row gap changed");
await Bun.write(process.env.GEOMETRY + ".painted-row.fig", (await figFormat.writeDocument(swatches)).data);

const labels = new SceneGraph(), labelPage = labels.getPages()[0].id;
const panel = labels.createNode("SECTION", labelPage, { width: 600, height: 400 });
const boardFrame = labels.createNode("FRAME", panel.id, {
  name: "Board", width: 500, height: 300, fills: white,
});
const stackFrame = labels.createNode("FRAME", boardFrame.id, {
  name: "Stack", x: 50, y: 50, width: 300, height: 160, fills: [],
});
for (const [y, text] of [[0, "Title"], [100, "Copy"]])
  labels.createNode("TEXT", stackFrame.id, { name: text, text, y, width: 200, height: 30, fills: [solid(0, 0, 0)] });
for (const selected of [new Set(), new Set([stackFrame.id]), new Set([labels.getChildren(stackFrame.id)[0].id])])
  if (labels.hitTestSelectable(100, 110, labelPage, selected, { pad: 3.5 })?.id !== stackFrame.id)
    throw Error("Reference text stack gap changed");
if (labels.hitTestSelectable(100, 60, labelPage, new Set([stackFrame.id]), { pad: 3.5, locked: true })?.name !== "Title")
  throw Error("Reference secondary press inside selected Stack changed");
await Bun.write(process.env.GEOMETRY + ".text-stack.fig", (await figFormat.writeDocument(labels)).data);

for (const [x, name] of [[365, "Hidden"], [430, "Locked"]])
  labels.createNode("FRAME", boardFrame.id, {
    name, x, y: 50, width: 50, height: 160, fills: white, visible: name !== "Hidden", locked: name === "Locked",
  });
for (const x of [20, 360])
  if (labels.hitTestOpenContainer(x, 20, labelPage)?.id !== boardFrame.id)
    throw Error("Reference mixed marquee scope changed");
await Bun.write(process.env.GEOMETRY + ".mixed-marquee.fig", (await figFormat.writeDocument(labels)).data);

labels.updateNode(stackFrame.id, { clipsContent: true });
labels.updateNode(labels.getChildren(stackFrame.id)[0].id, { rotation: 90, textAutoResize: "NONE" });
for (const [x, y, name] of [[150, 110, "Title"], [168, 110, "Title"], [169, 110, "Board"],
                            [100, 60, "Board"], [150, 40, "Board"]])
  if (labels.hitTestDeep(x, y, labelPage, 3.5)?.name !== name)
    throw Error("Reference rotated text changed at " + x + "," + y);
for (const [x, expected] of [[166, "Title"], [167, "Board"]])
  if (labels.hitTestDeep(x, 110, labelPage, 3.5 / 2)?.name !== expected)
    throw Error("Reference zoomed text changed");
await Bun.write(process.env.GEOMETRY + ".turned-title.fig", (await figFormat.writeDocument(labels)).data);

const captionGraph = new SceneGraph(), tiltPage = captionGraph.getPages()[0].id;
const sheet = captionGraph.createNode("SECTION", tiltPage, { width: 600, height: 400 });
const paper = captionGraph.createNode("FRAME", sheet.id, {
  name: "Paper", width: 500, height: 300, fills: white,
});
const caption = captionGraph.createNode("TEXT", paper.id, {
  name: "Caption", x: 100, y: 100, width: 200, height: 40, rotation: 45, text: "Diagonal",
  textAutoResize: "NONE", fontFamily: "Inter", fontSize: 24, fills: [solid(0, 0, 0)],
});
const bounds = getAxisAlignedWorldBounds(caption, captionGraph);
if (captionGraph.hitTestOpenContainer(20, 20, tiltPage)?.id !== paper.id ||
    bounds.x <= 110 || bounds.x >= 140 || bounds.y >= 60 ||
    captionGraph.hitTestSelectable(140, 60, tiltPage, new Set(), { locked: true, pad: 3.5 })?.id !== caption.id ||
    captionGraph.hitTestSelectable(140, 180, tiltPage, new Set(), { locked: true, pad: 3.5 }))
  throw Error("Reference diagonal caption changed");
await Bun.write(process.env.GEOMETRY + ".diagonal-caption.fig", (await figFormat.writeDocument(captionGraph)).data);

// Negative spacing overlaps adjacent cards. FIG preserves both first-on-top
// and the section clipping flag, which Core ignores on sections.
const layers = new SceneGraph(), layerPage = layers.getPages()[0].id;
const band = layers.createNode("SECTION", layerPage, { width: 600, height: 200, clipsContent: true });
const strip = layers.createNode("FRAME", band.id, {
  name: "Strip", x: 40, y: 50, width: 320, height: 180,
  layoutMode: "HORIZONTAL", itemReverseZIndex: true, itemSpacing: -40,
});
for (const [i, name] of ["First", "Second", "Third"].entries())
  layers.createNode("RECTANGLE", strip.id, {
    name, x: i * 80, width: 120, height: 180, fills: [solid(i / 2, 0.4, 1 - i / 2)],
  });
for (const [x, y, name] of [[135, 100, "First"], [135, 220, "First"], [220, 100, "Second"]])
  if (layers.hitTestSelectable(x, y, layerPage, new Set(), { pad: 3.5 })?.name !== name)
    throw Error("Reference first-on-top hit changed");
await Bun.write(process.env.GEOMETRY + ".section-order.fig", (await figFormat.writeDocument(layers)).data);

const cover = new SceneGraph();
const section = cover.createNode("SECTION", cover.getPages()[0].id, {
  name: "Cover", clipsContent: false, width: 320, height: 5576, fills: [solid(0.2, 0.3, 0.9)],
});
leftInk(cover, section);
cover.createNode("RECTANGLE", section.id, {
  name: "Sample", x: 10, y: 10, width: 300, height: 5556, fills: [solid(0.1, 0.9, 0.4)],
});
await Bun.write(process.env.GEOMETRY + ".section.fig", (await figFormat.writeDocument(cover)).data);

const tall = new SceneGraph();
const tallCover = tall.createNode("FRAME", tall.getPages()[0].id, {
  name: "Tall", clipsContent: false, width: 320, height: 5230, fills: [solid(0.1, 0.4, 0.7)],
});
// The full box would cost 3320 × 5230 pixels. Centered ink fits.
leftInk(tall, tallCover, 3000);
const overflowPage = tall.addPage("Oversized raster");
const overflowFrame = tall.createNode("FRAME", overflowPage.id, {
  width: 320, height: 5230, clipsContent: false, fills: [solid(0.1, 0.4, 0.7)],
});
tall.createNode("RECTANGLE", overflowFrame.id, {
  x: 3600, y: 0, width: 100, height: 50, fills: [solid(1, 0, 0)],
});
await Bun.write(process.env.GEOMETRY + ".tall.fig", (await figFormat.writeDocument(tall)).data);

// A small frame can have a very wide raster. The rightmost child
// reaches the edge limit on the first page and crosses it on the next.
const narrow = new SceneGraph();
for (const extent of [8192, 8193]) {
  const page = extent === 8192 ? narrow.getPages()[0] : narrow.addPage("Beyond limit");
  const frame = narrow.createNode("FRAME", page.id, {
    width: 160, height: 80, clipsContent: false, fills: [solid(0, 1, 0)],
  });
  narrow.createNode("RECTANGLE", frame.id, {
    x: extent - 50, y: 10, width: 50, height: 40, fills: [solid(0, 0, 1)],
  });
}
await Bun.write(process.env.GEOMETRY + ".narrow.fig", (await figFormat.writeDocument(narrow)).data);

// Identical page bounds make a partial marquee comparable with and without children.
const selection = new SceneGraph();
const root = selection.getPages()[0];
const parent = selection.createNode("FRAME", root.id, {
  width: 200, height: 160, fills: [solid(1, 0, 0)],
});
selection.createNode("RECTANGLE", root.id, {
  x: 220, width: 80, height: 60, locked: true, fills: [solid(0, 0, 1)],
});
await Bun.write(process.env.GEOMETRY + ".empty.fig", (await figFormat.writeDocument(selection)).data);
selection.createNode("RECTANGLE", parent.id, {
  width: 20, height: 20, fills: [solid(0, 1, 0)],
});
await Bun.write(process.env.GEOMETRY + ".parent.fig", (await figFormat.writeDocument(selection)).data);

const stack = new SceneGraph();
const stackPage = stack.getPages()[0];
for (const [x, locked] of [[0, false], [40, false], [80, true]]) {
  stack.createNode("RECTANGLE", stackPage.id, {
    x, y: 0, width: 160, height: 100, locked, fills: [solid(0, x / 100, 1)],
  });
}
await Bun.write(process.env.GEOMETRY + ".stack.fig", (await figFormat.writeDocument(stack)).data);

const shapes = new SceneGraph();
const shapesPage = shapes.getPages()[0];
shapes.createNode("RECTANGLE", shapesPage.id, {
  x: 0, y: 0, width: 100, height: 100, cornerRadius: 40, fills: [solid(0, 1, 0)],
});
shapes.createNode("RECTANGLE", shapesPage.id, {
  x: 160, y: 0, width: 100, height: 100, fills: [],
  strokes: [{ ...solid(0, 0, 1), weight: 12, align: "OUTSIDE" }],
});
await Bun.write(process.env.GEOMETRY + ".shapes.fig", (await figFormat.writeDocument(shapes)).data);

const smooth = new SceneGraph();
smooth.createNode("RECTANGLE", smooth.getPages()[0].id, {
  width: 400, height: 400, cornerRadius: 96, cornerSmoothing: 1, fills: [solid(0, 1, 0)],
});
await Bun.write(process.env.GEOMETRY + ".smooth.fig", (await figFormat.writeDocument(smooth)).data);

const hidden = new SceneGraph();
const hiddenPage = hidden.getPages()[0];
for (const [x, visible] of [[0, true], [0, false], [8000, false]]) {
  hidden.createNode("RECTANGLE", hiddenPage.id, {
    x, y: 0, width: 100, height: 100, visible, fills: [visible ? solid(0, 1, 0) : solid(1, 0, 0)],
  });
}
await Bun.write(process.env.GEOMETRY + ".hidden.fig", (await figFormat.writeDocument(hidden)).data);

// Turn the hidden square around its center, close enough for the
// combined size label to appear in the viewport.
hidden.updateNode(hidden.getNode(hiddenPage.id).childIds[2], { x: 200, rotation: 45 });
await Bun.write(process.env.GEOMETRY + ".hidden-turned.fig", (await figFormat.writeDocument(hidden)).data);

const clear = new SceneGraph();
const clearPage = clear.getPages()[0];
for (const [x, alpha] of [[0, 1], [50, 0]]) {
  clear.createNode("RECTANGLE", clearPage.id, {
    x, y: 0, width: 100, height: 100,
    fills: [{ ...solid(1, 0, 0), color: { r: 1, g: 0, b: 0, a: alpha } }],
  });
}
await Bun.write(process.env.GEOMETRY + ".clear.fig", (await figFormat.writeDocument(clear)).data);

const turned = new SceneGraph();
turned.createNode("RECTANGLE", turned.getPages()[0].id, {
  x: 0, y: 0, width: 160, height: 40, rotation: 90, fills: [solid(0, 1, 0)],
});
await Bun.write(process.env.GEOMETRY + ".turned.fig", (await figFormat.writeDocument(turned)).data);

const diagonal = new SceneGraph();
diagonal.createNode("RECTANGLE", diagonal.getPages()[0].id, {
  x: 40, y: 60, width: 160, height: 40, rotation: 45, fills: [solid(1, 0, 0)],
});
await Bun.write(process.env.GEOMETRY + ".diagonal.fig", (await figFormat.writeDocument(diagonal)).data);

for (const clipsContent of [true, false]) {
  const nested = new SceneGraph();
  const frame = nested.createNode("FRAME", nested.getPages()[0].id, {
    x: 50, y: 30, width: 200, height: 160, clipsContent, fills: [solid(1, 0, 0)],
  });
  const inner = nested.createNode("RECTANGLE", frame.id, {
    name: "Inner", x: 150, y: 60, width: 120, height: 40, fills: [solid(0, 1, 0)],
  });
  await Bun.write(process.env.GEOMETRY + (clipsContent ? ".clip.fig" : ".overflow.fig"),
    (await figFormat.writeDocument(nested)).data);
  nested.updateNode(inner.id, { rotation: 90 });
  await Bun.write(process.env.GEOMETRY + (clipsContent ? ".turnclip.fig" : ".turnoverflow.fig"),
    (await figFormat.writeDocument(nested)).data);
}

const depth = new SceneGraph();
const outer = depth.createNode("FRAME", depth.getPages()[0].id, {
  name: "Outer", x: 50, y: 30, width: 300, height: 200, clipsContent: true, fills: [solid(0.93, 0.94, 0.98)],
});
const inset = depth.createNode("FRAME", outer.id, {
  name: "Inset", x: 40, y: 30, width: 160, height: 120, clipsContent: true, fills: [solid(0.15, 0.25, 0.55)],
});
depth.createNode("RECTANGLE", inset.id, {
  name: "Leaf", x: 30, y: 40, width: 80, height: 40, fills: [solid(0.25, 0.9, 0.7)],
});
depth.createNode("RECTANGLE", outer.id, {
  name: "Top", x: 180, y: 110, width: 80, height: 60, fills: [solid(1, 0.55, 0.2)],
});
const clearFrame = depth.createNode("FRAME", outer.id, {
  name: "Clear", x: 220, y: 80, width: 60, height: 70, clipsContent: true, fills: [],
});
await Bun.write(process.env.GEOMETRY + ".depth.fig", (await figFormat.writeDocument(depth)).data);
// The clear frame stays atomic even with mixed painted children.
depth.createNode("ELLIPSE", clearFrame.id, {
  arcData: { startingAngle: 0, endingAngle: Math.PI * 2, innerRadius: 0 },
  name: "Dot", x: 5, y: 35, width: 20, height: 20, fills: [solid(0.5, 0.25, 0.8)],
});
depth.createNode("ELLIPSE", clearFrame.id, {
  name: "Hidden dot", x: 22, y: 53, width: 16, height: 16, visible: false, fills: [solid(1, 0, 0)],
});
depth.createNode("RECTANGLE", clearFrame.id, {
  name: "Tile", x: 6, y: 57, width: 10, height: 10, fills: [solid(0.2, 0.55, 0.9)],
});
// A full ellipse can carry its own cubic path in an imported FIG.
import { scaleGeometryPaths } from "@open-pencil/scene-graph/copy";
const { graph: gold } = await figFormat.readDocument({ name: "gold-preview.fig",
  data: new Uint8Array(await Bun.file("tests/fixtures/gold-preview.fig").arrayBuffer()) });
const dot = [...gold.nodes.values()].find(n => n.type === "ELLIPSE" &&
  n.name === "background" && n.width === 32 && n.height === 32 && n.fillGeometry.length);
if (!dot) throw Error("Missing gold circle outline");
depth.createNode("ELLIPSE", clearFrame.id, {
  name: "Saved dot", x: 28.25, y: 43.25, width: 10, height: 10, fills: [solid(0.9, 0.35, 0.6)],
  fillGeometry: scaleGeometryPaths(dot.fillGeometry, 10 / dot.width, 10 / dot.height),
});
for (const [x, y, expected] of [[235, 125, "Clear"], [231, 142, "Clear"],
  [223, 119, "Top"], [247, 119, "Clear"], [254, 119, "Top"], [250, 141, "Top"], [224, 114, "Top"]]) {
  const hit = depth.hitTestSelectable(50 + x, 30 + y, depth.getPages()[0].id, new Set(), { pad: 3.5 });
  if (hit?.name !== expected) throw Error("Reference overlap " + [x, y, hit?.name, expected]);
}
// Rotate around the centre on Inset's right edge. Half the painted leaf is clipped.
depth.createNode("RECTANGLE", inset.id, {
  name: "Turn", x: 120, y: 30, width: 80, height: 40, rotation: 90, fills: [solid(1, 0.75, 0.25)],
});
const turnedData = (await figFormat.writeDocument(depth)).data;
await Bun.write(process.env.GEOMETRY + ".depth-turn.fig", turnedData);
const { graph: reopened } = await figFormat.readDocument({ name: "turned.fig", data: turnedData });
if (![...reopened.nodes.values()].some(n => n.name === "Saved dot" && n.fillGeometry.length))
  throw Error("Missing saved circle geometry");
for (const [x, y, expected] of [[253, 128, "Clear"], [249, 121, "Clear"], [250, 136, "Top"], [254, 119, "Top"], [250, 141, "Top"]]) {
  const hit = reopened.hitTestSelectable(50 + x, 30 + y, reopened.getPages()[0].id, new Set(), { pad: 3.5 });
  if (hit?.name !== expected) throw Error("Saved circle " + [x, y, hit?.name, expected]);
}

const scope = new SceneGraph();
const canvasPage = scope.getPages()[0];
const holder = scope.createNode("FRAME", canvasPage.id, {
  x: 50, y: 30, width: 300, height: 200, clipsContent: true, fills: [solid(1, 0, 0)],
});
for (const [x, name] of [[30, "First"], [100, "Second"], [170, "Locked"], [240, "Hidden"]]) {
  scope.createNode("RECTANGLE", holder.id, {
    name, x, y: 30, width: 50, height: 50, visible: name !== "Hidden", locked: name === "Locked",
    fills: [solid(0, 1, 0)],
  });
}
scope.createNode("RECTANGLE", canvasPage.id, {
  x: 150, y: 140, width: 50, height: 50, fills: [solid(0, 0, 1)],
});
await Bun.write(process.env.GEOMETRY + ".scope.fig", (await figFormat.writeDocument(scope)).data);
scope.updateNode(holder.id, { fills: [] });
await Bun.write(process.env.GEOMETRY + ".clearscope.fig", (await figFormat.writeDocument(scope)).data);
scope.updateNode(holder.id, { locked: true });
await Bun.write(process.env.GEOMETRY + ".lockedclear.fig", (await figFormat.writeDocument(scope)).data);

scope.updateNode(holder.id, { locked: false });
const card = scope.createNode("FRAME", canvasPage.id, {
  x: 380, y: 30, width: 150, height: 200, fills: [solid(1, 0, 0)],
});
// Keep this guide fixture atomic with an unsupported child shape.
scope.createNode("ELLIPSE", card.id, { width: 100, height: 100, fills: [solid(0, 1, 0)] });
await Bun.write(process.env.GEOMETRY + ".cards.fig", (await figFormat.writeDocument(scope)).data);

// Run the pinned scene builder against a disposable graph before FIG export.
const { seedLargeDocument } = await import("./tests/helpers/large-document.ts");
for (const count of [500, 2000]) {
  const cards = new SceneGraph();
  const store = { graph: cards, state: { currentPageId: cards.getPages()[0].id }, requestRender() {} };
  const profile = await seedLargeDocument({
    evaluate(fn, size) {
      globalThis.window = { openPencil: { getStore: () => store } };
      try { return fn(size); } finally { delete globalThis.window; }
    },
  }, count);
  if (profile.nodeCount !== count) throw Error("Unexpected navigation scene size");
  const data = (await figFormat.writeDocument(cards)).data;
  const { graph: saved } = await figFormat.readDocument({ name: "cards.fig", data });
  const pageId = saved.getPages()[0].id;
  // prepareForExport lays out the whole page. The raw FIG stacks every
  // child at (0,0), which is not where the renderer draws those layers.
  saved.applyDerivedLayoutDuring(() => computeAllLayouts(saved, pageId));
  const label = saved.hitTestSelectable(392, 217, pageId, new Set(), { pad: 3.5 });
  const gap = saved.hitTestSelectable(507, 118, pageId, new Set(), { pad: 3.5 });
  if (label?.name !== "Label 1-9" || gap?.name !== "Card 1" || label.parentId !== gap.id)
    throw Error("Unexpected saved card targets");
  await Bun.write(process.env.GEOMETRY + "." + count + ".label", label.id);
  await Bun.write(process.env.GEOMETRY + "." + count + ".fig", data);
}

const sides = new SceneGraph();
sides.createNode("RECTANGLE", sides.getPages()[0].id, {
  width: 100, height: 100, cornerRadius: 20, fills: [],
  independentStrokeWeights: true, borderTopWeight: 12, borderRightWeight: 0,
  borderBottomWeight: 4, borderLeftWeight: 8,
  strokes: [{ ...solid(0, 0, 1), weight: 1, align: "OUTSIDE" }],
});
await Bun.write(process.env.GEOMETRY + ".sides.fig", (await figFormat.writeDocument(sides)).data);

function sectionStack(clip) {
  const graph = new SceneGraph();
  const parent = graph.createNode("SECTION", graph.getPages()[0].id, {
    name: "Stack", width: 700, height: 420, fills: [solid(1, 1, 1)],
  });
  const bottom = graph.createNode("FRAME", parent.id, {
    name: "Base", x: 60, y: 80, width: 420, height: 220, fills: [solid(0.9, 0.9, 0.9)],
  });
  graph.createNode("RECTANGLE", bottom.id, {
    name: "Back", x: 60, y: 30, width: 300, height: 140, fills: [solid(0.2, 0.6, 1)],
  });
  const top = graph.createNode("FRAME", parent.id, {
    name: "Clear", x: 160, y: 90, width: 140, height: 220, clipsContent: clip, fills: [],
  });
  graph.createNode("RECTANGLE", top.id, {
    name: "Front", x: 80, y: 60, width: 120, height: 60, fills: [solid(1, 0.4, 0.2)],
  });
  return graph;
}
for (const clip of [true, false]) {
  const stack = sectionStack(clip);
  const scope = stack.getPages()[0].id;
  for (const [x, expected] of [[190, "Back"], [260, "Front"], [300, "Front"], [335, clip ? "Back" : "Front"]]) {
    for (const locked of [true, false]) {
      if (stack.hitTestSelectable(x, 180, scope, new Set(), { pad: 3.5, locked })?.name !== expected)
        throw Error("Reference section hit changed");
    }
  }
  await Bun.write(process.env.GEOMETRY + (clip ? ".stack-clip.fig" : ".stack-open.fig"),
    (await figFormat.writeDocument(stack)).data);
}

const lockedStack = sectionStack(false);
const lockedClearFrame = [...lockedStack.nodes.values()].find(node => node.name === "Clear");
lockedStack.updateNode(lockedClearFrame.id, { locked: true });
for (const locked of [false, true]) {
  for (const x of [190, 260, 300, 335]) {
    const expected = locked && x !== 190 ? "Clear" : "Back";
    const id = lockedStack.getPages()[0].id;
    if (lockedStack.hitTestSelectable(x, 180, id, new Set(), { pad: 3.5, locked })?.name !== expected)
      throw Error("Reference locked section hit changed");
  }
}
await Bun.write(process.env.GEOMETRY + ".stack-locked.fig", (await figFormat.writeDocument(lockedStack)).data);

const hug = new SceneGraph();
const hugFrame = hug.createNode("FRAME", hug.getPages()[0].id, {
  name: "Hug", layoutMode: "VERTICAL", primaryAxisSizing: "HUG", counterAxisSizing: "HUG",
  width: 60, height: 40, paddingTop: 12, paddingBottom: 12, paddingLeft: 12, paddingRight: 12,
  clipsContent: true,
});
hug.createNode("RECTANGLE", hugFrame.id, { name: "Wide", width: 200, height: 100,
  fills: [{ type: "SOLID", color: { r: 0.1, g: 0.5, b: 0.9, a: 1 }, opacity: 1, visible: true }] });
const hugData = (await figFormat.writeDocument(hug)).data;
const { graph: reflow } = await figFormat.readDocument({ name: "hug.fig", data: hugData });
const hugPage = reflow.getPages()[0].id;
reflow.applyDerivedLayoutDuring(() => computeAllLayouts(reflow, hugPage));
const [sized] = reflow.getChildren(hugPage);
if (sized.width !== 224 || sized.height !== 124 ||
    reflow.hitTestSelectable(175, 80, hugPage, new Set())?.name !== "Wide")
  throw Error("Unexpected hug layout");
await Bun.write(process.env.GEOMETRY + ".hug.fig", hugData);

const stacked = new SceneGraph();
const stackedPage = stacked.getPages()[0].id;
for (const [index, clip] of [false, true].entries()) {
  const card = stacked.createNode("FRAME", stackedPage, {
    name: clip ? "Clipped" : "Open", x: index * 300, width: 180, height: 140,
    layoutMode: "HORIZONTAL", itemSpacing: -40, itemReverseZIndex: true, clipsContent: clip,
  });
  for (const [i, name] of ["First", "Second"].entries())
    stacked.createNode("RECTANGLE", card.id, {
      name: card.name + " " + name, x: i * 80, width: 120, height: 100,
      fills: [solid(i, 0.4, 1 - i)],
    });
}
const stackData = (await figFormat.writeDocument(stacked)).data;
const { graph: stackReader } = await figFormat.readDocument({ name: "stacked.fig", data: stackData });
const reopenedStackPage = stackReader.getPages()[0].id;
stackReader.applyDerivedLayoutDuring(() => computeAllLayouts(stackReader, reopenedStackPage));
const stackPoints = [[100, 60, "Open First"], [195, 60, "Open Second"], [100, 120, "Open"],
  [400, 60, "Clipped First"], [495, 60, ""], [400, 120, "Clipped"]];
for (const [x, y, name] of stackPoints) {
  const node = stackReader.hitTestSelectable(x, y, reopenedStackPage, new Set(), { pad: 3.5 });
  if ((node?.name ?? "") !== name) throw Error("Unexpected card hit " + x + " " + node?.name);
}
await Bun.write(process.env.GEOMETRY + ".stacked.fig", stackData);
await Bun.write(process.env.GEOMETRY + ".stacked.json", JSON.stringify(stackPoints));

import { frameLabelPlacement } from "./packages/core/src/canvas/labels/transform.ts";
import { nestedGeometryData, applyFixtureTransform } from "./packages/test-support/src/geometry.ts";
for (const fx of [false, true]) for (const fy of [false, true]) {
  const scene = new SceneGraph(), data = nestedGeometryData(fx, fy);
  const parent = scene.createNode("SECTION", scene.getPages()[0].id, { ...data.section, fills: [solid(0.9, 0.9, 0.9)] });
  const frame = scene.createNode("FRAME", parent.id, { ...data.frame, fills: [solid(1, 1, 1)] });
  scene.createNode("RECTANGLE", frame.id, {
    x: 15, y: 14, width: 70, height: 30, name: "Ink", cornerRadius: 6, fills: [solid(0.85, 0.25, 0.3)],
  });
  scene.createNode("FRAME", parent.id, {
    x: 400, y: 250, width: 80, height: 80, name: "Clear", fills: [],
  });
  const archive = (await figFormat.writeDocument(scene)).data;
  const { graph } = await figFormat.readDocument({ name: "turn.fig", data: archive });
  const page = graph.getPages()[0].id;
  const points = [[50, 29], [18, 29], [82, 29], [50, 61]].map(([x, y]) => {
    const at = applyFixtureTransform(data.section, applyFixtureTransform(data.frame, { x, y }));
    const hit = graph.hitTestSelectable(at.x, at.y, page, new Set(), { pad: 3.5 });
    if (y === 61 ? hit != null : hit?.name !== "Ink") throw Error("Reference section transform");
    return [at.x, at.y, hit?.id ?? ""];
  });
  const clear = applyFixtureTransform(data.section, { x: 440, y: 290 });
  const empty = graph.hitTestSelectable(clear.x, clear.y, page, new Set(), { pad: 3.5 });
  if (empty?.name !== "Clear") throw Error("Reference empty frame");
  points.push([clear.x, clear.y, empty.id]);
  const path = process.env.GEOMETRY + ".reflect-" + Number(fx) + Number(fy);
  await Bun.write(path + ".fig", archive);
  await Bun.write(path + ".json", JSON.stringify(points));
  const leaf = graph.getNode(points[0][2]);
  const labels = [leaf, graph.getNode(leaf.parentId)].map(node =>
    frameLabelPlacement(node, graph, null, { x: 0.5, y: 1 }));
  await Bun.write(path + ".labels", JSON.stringify(labels));
}

import { createClickDepthCards, createNestedBoard } from "./tests/helpers/canvas/click-depth/scene.ts";
const depthCards = new SceneGraph();
const { auto: roundCard } = createClickDepthCards(depthCards, depthCards.getPages()[0].id);
await Bun.write(process.env.GEOMETRY + ".click-cards.fig", (await figFormat.writeDocument(depthCards)).data);

const deepBoard = new SceneGraph();
createNestedBoard(deepBoard, deepBoard.getPages()[0].id);
await Bun.write(process.env.GEOMETRY + ".nested-board.fig", (await figFormat.writeDocument(deepBoard)).data);
deepBoard.createNode("FRAME", deepBoard.getPages()[0].id, {
  name: "Empty", x: 420, y: 100, width: 300, height: 300,
});
await Bun.write(process.env.GEOMETRY + ".second-board.fig", (await figFormat.writeDocument(deepBoard)).data);

// A vector group is a container in Layers but does not consume a frame level.
import { straightNetwork } from "@open-pencil/scene-graph/vector-network";
const partialBoard = new SceneGraph(), partialPage = partialBoard.getPages()[0];
createNestedBoard(partialBoard, partialPage.id);
const [partialRoot] = partialBoard.getChildren(partialPage.id);
const unsupportedInset = partialBoard.createNode("FRAME", partialRoot.id, {
  name: "Unprojected inset", x: 270, y: 270, width: 24, height: 24, fills: [],
});
partialBoard.createNode("RECTANGLE", unsupportedInset.id, { width: 12, height: 12, fills: [solid(0, 0, 1)] });
partialBoard.createNode("VECTOR", partialRoot.id, {
  name: "Line", width: 16, height: 16, strokes: [solid(1, 0, 0)], strokeWeight: 2,
  vectorNetwork: straightNetwork({ x: 0, y: 0 }, { x: 16, y: 16 }),
});
await Bun.write(process.env.GEOMETRY + ".partial-board.fig", (await figFormat.writeDocument(partialBoard)).data);

for (const clipsContent of [false, true]) {
  const scene = new SceneGraph();
  const root = scene.createNode("FRAME", scene.getPages()[0].id, {
    name: "Board", width: 300, height: 300, fills: [solid(1, 1, 1)],
  });
  const box = { x: 20, y: 20, width: 200, height: 200, clipsContent, fills: [solid(1, 1, 1)] };
  scene.createNode("FRAME", root.id, { ...box, name: "Plain" });
  const art = scene.createNode("FRAME", root.id, { ...box, name: "Art", width: 100, height: 100 });
  const group = scene.createNode("GROUP", art.id, { name: "Group", width: 40, height: 40 });
  scene.createNode("VECTOR", group.id, {
    name: "Line", width: 40, height: 40, strokes: [solid(1, 0, 0)], strokeWeight: 4,
    vectorNetwork: straightNetwork({ x: 0, y: 0 }, { x: 40, y: 40 }),
  });
  await Bun.write(process.env.GEOMETRY + ".art-" + Number(clipsContent) + ".fig",
    (await figFormat.writeDocument(scene)).data);
}

depthCards.updateNode(roundCard, { cornerRadius: 24 });
await Bun.write(process.env.GEOMETRY + ".round-card.fig", (await figFormat.writeDocument(depthCards)).data);

// Let the pinned editor walk every frame, including those in sections that
// stay closed here: a section after a leading frame, a mixed or a nested one.
import { createEditor } from "@open-pencil/core";
// The reference keeps 50 px clear for its bottom toolbar. Ours sits above the canvas.
const tourSize = { width: 1056, height: 700 };
const tourFrame = (graph, parent, name, x, y, width, height, more) => graph.createNode("FRAME", parent, {
  name, x, y, width, height, fills: [solid(0.9, 0.9, 0.9)], ...more,
});
const tourSection = (graph, parent, name, x, y, width, height) =>
  graph.createNode("SECTION", parent, { name, x, y, width, height, fills: [solid(1, 1, 1)] }).id;
async function writeTour(file, graph, order, chip) {
  const editor = createEditor({ graph, getViewportSize: () => ({ ...tourSize, height: tourSize.height + 50 }) });
  const steps = [];
  const go = (op, run) => {
    run();
    const { selectedIds, zoom, panX, panY } = editor.state;
    const node = graph.getNode([...selectedIds][0]);
    steps.push({ op, name: node.name, zoom, panX, panY, box: getAxisAlignedWorldBounds(node, graph) });
  };
  for (let i = 0; i <= order.length; i++) go("nextFrame", editor.zoomToNextFrame);
  for (let i = 0; i <= order.length; i++) go("previousFrame", editor.zoomToPreviousFrame);
  const back = [...order].reverse();
  if (steps.map(step => step.name).join() !== [...order, order[0], ...back, back[0]].join())
    throw Error("Reference frame order changed " + steps.map(step => step.name));
  if (chip) {
    editor.select([chip]);
    go("zoomSelection", editor.zoomToSelection);
    go("nextFrame", editor.zoomToNextFrame);
  }
  await Bun.write(process.env.GEOMETRY + "." + file + ".json", JSON.stringify({ size: tourSize, steps }));
  await Bun.write(process.env.GEOMETRY + "." + file + ".fig", (await figFormat.writeDocument(graph)).data);
}

const tour = new SceneGraph(), tourPage = tour.getPages()[0].id;
const group = tourSection(tour, tourPage, "Group", 300, 50, 500, 400);
const lower = tourFrame(tour, group, "Lower", 20, 250, 100, 100);
tourFrame(tour, group, "Upper", 20, 40, 100, 50);
tourFrame(tour, group, "Hidden", 200, 40, 100, 50, { visible: false });
tourFrame(tour, tourPage, "Right", 900, 0, 200, 100);
const mixedGroup = tourSection(tour, tourPage, "Mixed", 1200, 0, 400, 200);
tour.createNode("COMPONENT", mixedGroup, { name: "Part", x: 20, y: 40, width: 80, height: 80 });
tourFrame(tour, mixedGroup, "Beside", 200, 40, 80, 80);
const chip = tour.createNode("RECTANGLE", lower.id, { name: "Chip", x: 10, y: 10, width: 20, height: 20,
  fills: [solid(0.2, 0.3, 0.6)] });
tourFrame(tour, tourPage, "Left", 0, 100, 100, 300);
await writeTour("frame-tour", tour, ["Left", "Upper", "Lower", "Right", "Part", "Beside"], chip.id);

const coverTour = new SceneGraph(), coverPage = coverTour.getPages()[0].id;
tourFrame(coverTour, coverPage, "Cover", 0, 0, 200, 200);
const screens = tourSection(coverTour, coverPage, "Screens", 300, 0, 500, 300);
tourFrame(coverTour, screens, "One", 20, 40, 200, 200);
tourFrame(coverTour, screens, "Two", 260, 40, 200, 200);
const outerTour = tourSection(coverTour, coverPage, "Outer", 900, 0, 500, 400);
const innerTour = tourSection(coverTour, outerTour, "Inner", 40, 40, 400, 300);
tourFrame(coverTour, innerTour, "Deep", 30, 50, 120, 90);
await writeTour("frame-cover", coverTour, ["Cover", "One", "Two", "Deep"]);

// Hidden and locked layers count as page layers for Select All and Select Inverse.
const picks = new SceneGraph(), pickPage = picks.getPages()[0].id;
const pickCard = tourFrame(picks, pickPage, "Card", 0, 0, 200, 200).id;
const pickBox = (parent, name, x, y, more) => picks.createNode("RECTANGLE", parent,
  { name, x, y, width: 80, height: 80, fills: [solid(0.2, 0.3, 0.6)], ...more }).id;
const pickInside = pickBox(pickCard, "Inside", 60, 60);
pickBox(pickPage, "Hidden", 240, 0, { visible: false });
pickBox(pickPage, "Locked", 360, 0, { locked: true });
pickBox(pickPage, "Plain", 480, 0);
{
  const editor = createEditor({ graph: picks, getViewportSize: () => tourSize });
  const pick = (from, op) => {
    editor.select(from);
    editor[op]();
    return [...editor.state.selectedIds].map(id => picks.getNode(id).name).sort();
  };
  const all = pick([], "selectAll");
  const expected = { all, card: pick([pickCard], "selectInverse"), nested: pick([pickInside], "selectInverse"),
    none: pick(picks.getChildren(pickPage).map(node => node.id), "selectInverse") };
  if (all.length !== 4 || expected.none.length) throw Error("Reference selection changed");
  await Bun.write(process.env.GEOMETRY + ".select-all.json", JSON.stringify(expected));
  await Bun.write(process.env.GEOMETRY + ".select-all.fig", (await figFormat.writeDocument(picks)).data);
}
