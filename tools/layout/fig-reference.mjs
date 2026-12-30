import { createEditor } from "@open-pencil/core";
import { figFormat } from "@open-pencil/core/io";
import { headlessRenderNodes } from "@open-pencil/core/io/formats/raster";
import { computeAllLayouts } from "@open-pencil/core/layout";
import { flowGaps, paddingTick } from "./packages/core/src/layout/spacing-marks.ts";
import { SceneGraph } from "@open-pencil/scene-graph";
import { getNodeWorldBounds } from "@open-pencil/scene-graph/coordinate";
import { axisSizingUpdates } from "@open-pencil/scene-graph/layout";
import { stillContentKey } from "@open-pencil/scene-graph/paints";
import { createShaderEffect, withShaderPaints } from "@open-pencil/scene-graph/shaders";
import { getCanvasKit } from "@open-pencil/core/canvaskit";
import { encodeImage } from "./packages/core/tests/helpers/images.ts";
import { join } from "node:path";

const [, work, step, canvasMode] = process.argv;
const gridReopen = step === "13";
const gridGaps = step === "12" || gridReopen;
const gridTracks = step === "17";
const gridMode = step === "14";
const flexWrap = step === "15";
const fillSizing = step === "16";
const reorder = step === "18" || step === "19";
const crossGap = step === "21";
const navigation = step === "33";
const panSpacing = step === "34";
const sizeLimit = { 35: "minWidth", 36: "maxWidth", 37: "minHeight", 38: "maxHeight", 39: "current",
  40: "previewMinHeight", 41: "previewMaxHeight", 42: "previewMinWidth", 43: "previewMaxWidth" }[step];
const unpaddedWidth = sizeLimit === "maxWidth" || sizeLimit === "previewMaxWidth";
const cancelSpacing = step === "32" || navigation;
const gapEditor = step === "30" || step === "31" || ((cancelSpacing || panSpacing) && canvasMode === "column");
const canvasGap = step === "20" || crossGap || gapEditor;
const canvasPadding = (cancelSpacing || panSpacing) && !gapEditor ? canvasMode : {
  "22": "top", "23": "right", "24": "bottom", "25": "left",
  "26": "top", "27": "right", "28": "bottom", "29": "left",
}[step];
const paddingField = { top: "paddingTop", right: "paddingRight", bottom: "paddingBottom", left: "paddingLeft" }[canvasPadding];
const overlapSide = { right: "top", bottom: "bottom" }[canvasPadding];
const leftOverlapCases = [
  ["Top over left priority", 212, 36, { paddingTop: 52, paddingLeft: 20 }, "left"],
  ["Bottom over left priority", 268, 36, { paddingBottom: 52, paddingLeft: 20 }, "left"],
  ["Left under top band priority", 328, 40, { paddingTop: 52, paddingLeft: 20 }, "left"],
  ["Left over right priority", 388, 32, { paddingLeft: 24, paddingRight: 24 }, "right"],
  ["Clamped left handle", 448, 36, { paddingLeft: 100, paddingRight: 24 }],
];
function overlapMark(frame) {
  // Step 25 places the oversized padding's visible tick at the frame center.
  if (frame.name === "Clamped left handle")
    return { x: frame.x + frame.width / 2, y: frame.y + frame.height / 2 };
  const side = canvasPadding === "left" ? leftOverlapCases.find(([name]) => name === frame.name)[4]
    : frame.name === "Top over bottom priority" ? "bottom" : "right";
  const tick = paddingTick(frame, side);
  return { x: frame.x + tick.x, y: frame.y + tick.y };
}

const graph = new SceneGraph();
const [page] = graph.getPages();
const fill = (r, g, b) => [{ type: "SOLID", color: { r, g, b, a: 1 }, opacity: 1, visible: true }];
const frame = graph.createNode("FRAME", page.id, {
  name: "Column", x: 24, y: 16, width: 100, height: 104,
  layoutMode: "VERTICAL", primaryAxisSizing: "FIXED", counterAxisSizing: "FIXED",
  paddingLeft: 12, paddingTop: 8, paddingBottom: 8, itemSpacing: 4,
  ...(["8", "9"].includes(step) || canvasPadding ? { primaryAxisSizing: "HUG", counterAxisSizing: "HUG" } : {}),
  ...(step === "9" ? { paddingRight: 12 } : {}),
  ...(sizeLimit ? { counterAxisSizing: "HUG", counterAxisAlign: "CENTER", paddingRight: 8.75 } : {}),
  ...(unpaddedWidth ? { paddingLeft: 0, paddingRight: 0 } : {}),
  ...(sizeLimit && Number(step) >= 37 ? {
    primaryAxisSizing: "HUG", primaryAxisAlign: "CENTER", paddingBottom: 8.75, minWidth: 100, maxWidth: 126,
  } : {}),
  ...(sizeLimit && Number(step) >= 38 ? { itemSpacing: 4.75, clipsContent: false } : {}),
  ...(["38", "39", "40", "41", "42"].includes(step) ? { paddingTop: 0, paddingBottom: 0 } : {}),
  ...(sizeLimit && Number(step) >= 39 ? { minWidth: unpaddedWidth ? 16 : 64, minHeight: 16, maxHeight: 80 } : {}),
  ...(canvasPadding === "right" ? { paddingRight: 8 } : {}),
  ...(gridGaps || gridTracks ? { name: "Grid", width: 144, height: 124 } : {}),
  ...(gridMode ? { layoutMode: "NONE", width: 144, height: 124 } : {}),
  ...(["rtl-row", "mixed-row"].includes(canvasMode) ? { layoutMode: "HORIZONTAL", layoutDirection: "RTL", width: 170 } : {}),
  ...(canvasMode === "wrapped-row" ? { layoutMode: "HORIZONTAL", layoutWrap: "WRAP", counterAxisSpacing: 8 } : {}),
  ...(canvasGap && canvasMode === "wrapped-row" ? { width: 170 } : {}),
  ...(crossGap && canvasMode === "wrapped-column" ? {
    width: 170, height: 52, layoutWrap: "WRAP", counterAxisSpacing: 8,
  } : {}),
  ...(flexWrap ? {
    name: "Row", width: 120, height: 112, layoutMode: "HORIZONTAL", layoutWrap: "NO_WRAP",
    primaryAxisAlign: "SPACE_BETWEEN", counterAxisAlign: "MIN",
    paddingLeft: 10, paddingRight: 10, paddingTop: 8, paddingBottom: 8, itemSpacing: 8, counterAxisSpacing: 6,
  } : {}),
  fills: fill(0.2, 0.25, 0.3),
});
if (reorder || canvasGap) graph.createNode("RECTANGLE", frame.id, {
  name: "Hidden", visible: false, width: 8, height: 8,
});
if (!gridGaps && !gridTracks) graph.createNode("RECTANGLE", frame.id, {
  name: "Blue", width: flexWrap ? 56 : 52, height: flexWrap ? 22 : 20, fills: fill(0, 0.5, 1),
  ...(gridMode ? { x: 24, y: 28 } : {}),
});
if (reorder || canvasGap) graph.createNode(canvasMode === "mixed-row" ? "ELLIPSE" : "RECTANGLE", frame.id, {
  name: "Absolute", layoutPositioning: "ABSOLUTE", x: ["rtl-row", "mixed-row"].includes(canvasMode) ? 5 : 86, y: 14, width: 8, height: 8,
  fills: fill(0.65, 0.35, 0.65),
});
graph.createNode("RECTANGLE", frame.id, {
  name: "Orange", width: flexWrap ? 56 : crossGap && canvasMode === "wrapped-row" ? 116 : 68,
  ...(unpaddedWidth ? { width: 88.75 } : {}),
  height: flexWrap ? 22 : crossGap ? 20 : 16, fills: fill(1, 0.5, 0),
  ...(gridMode ? { x: 38, y: 76 } : {}),
});
if (gridGaps || gridTracks) {
  for (let i = 0; i < (gridReopen ? 0 : 2); i++)
    graph.createNode("RECTANGLE", frame.id, { width: 32, height: 18, fills: fill(0.75, 0.5, 0.75) });
  graph.createNode("RECTANGLE", frame.id, { name: "Blue", width: 52, height: 20, fills: fill(0, 0.5, 1) });
  graph.createNode("FRAME", page.id, { name: "Flex", x: 224, y: 16, width: 40, height: 44, layoutMode: "HORIZONTAL" });
}
if (canvasGap && !crossGap && canvasMode === "wrapped-row") {
  graph.createNode("RECTANGLE", frame.id, {
    name: "Second line", width: 52, height: 20, fills: fill(0.65, 0.35, 0.65),
  });
  if (gapEditor) graph.createNode("RECTANGLE", frame.id, {
    name: "Last", width: 68, height: 16, fills: fill(0.5, 0.6, 0.7),
  });
}
if (gapEditor && canvasMode === "column") {
  // Both the top padding tick and the second gap tick fall in the first gap's hit region.
  const compact = graph.createNode("FRAME", page.id, {
    name: "Compact", x: 212, y: 16, width: 80, height: 80, layoutMode: "VERTICAL",
    paddingTop: 16, itemSpacing: step === "31" ? Math.fround(3.9) : 4, fills: fill(0.4, 0.35, 0.5),
  });
  if (step === "31") {
    const collection = graph.createCollection("Spacing");
    const variable = graph.createVariable("gap", "FLOAT", collection.id, compact.itemSpacing);
    graph.bindVariable(compact.id, "itemSpacing", variable.id);
  }
  for (const height of [2, 6, 12])
    graph.createNode("RECTANGLE", compact.id, { width: 40, height, fills: fill(0.7, 0.6, 0.8) });
}
if (sizeLimit || canvasPadding || canvasGap || ["5", "7", "8", "9", "10", "11", "12", "13", "14", "15", "16", "17", "18", "19"].includes(step)) {
  graph.createNode("RECTANGLE", page.id, {
    name: "Sibling", x: step === "42" ? 288 : gridGaps || gridMode || gridTracks ? 180 : flexWrap || ["rtl-row", "mixed-row"].includes(canvasMode) ||
      crossGap || (canvasGap && canvasMode === "wrapped-row") ? 256 : 148,
    y: 16, width: 40, height: 40, fills: fill(0, 1, 0),
  });
} else await addWorkerFrames();
if (overlapSide) {
  for (const [name, x, width, padding, paddingRight] of [
    [overlapSide === "top" ? "Top priority" : "Bottom priority", 212, 36, 52, 20],
    ["Right priority", 268, 40, 52, 20],
    ["Clamped " + overlapSide + " handle", 328, 36, 100, 24],
  ]) {
    const overlap = graph.createNode("FRAME", page.id, {
      name, x, y: 16, width, height: 60, layoutMode: "VERTICAL",
      primaryAxisSizing: "FIXED", counterAxisSizing: "FIXED",
      [overlapSide === "top" ? "paddingTop" : "paddingBottom"]: padding,
      paddingRight, fills: fill(0.4, 0.35, 0.5),
    });
    graph.createNode("RECTANGLE", overlap.id, { width: 8, height: 4, fills: fill(0.7, 0.6, 0.8) });
  }
}
if (canvasPadding === "bottom") {
  const overlap = graph.createNode("FRAME", page.id, {
    name: "Top over bottom priority", x: 388, y: 16, width: 36, height: 24, layoutMode: "VERTICAL",
    primaryAxisSizing: "FIXED", counterAxisSizing: "FIXED",
    paddingTop: 20, paddingBottom: 20, fills: fill(0.4, 0.35, 0.5),
  });
  graph.createNode("RECTANGLE", overlap.id, { width: 8, height: 4, fills: fill(0.7, 0.6, 0.8) });
}
if (canvasPadding === "left") {
  for (const [name, x, width, padding] of leftOverlapCases) {
    const overlap = graph.createNode("FRAME", page.id, {
      name, x, y: 16, width, height: 60, layoutMode: "VERTICAL",
      primaryAxisSizing: "FIXED", counterAxisSizing: "FIXED",
      ...padding, fills: fill(0.4, 0.35, 0.5),
    });
    graph.createNode("RECTANGLE", overlap.id, { width: 8, height: 4, fills: fill(0.7, 0.6, 0.8) });
  }
}
if (crossGap) {
  for (const [index, name] of ["Unwrapped", "Single line"].entries()) {
    const other = graph.createNode("FRAME", page.id, {
      name, x: 224, y: 80 + 56 * index, width: 112, height: 48, layoutMode: "HORIZONTAL",
      layoutWrap: index ? "WRAP" : "NO_WRAP", itemSpacing: 4, counterAxisSpacing: 8,
      fills: fill(0.25, 0.3, 0.35),
    });
    for (let child = 0; child < 2; child++)
      graph.createNode("RECTANGLE", other.id, { width: 32, height: 16, fills: fill(0.5, 0.5, 0.5) });
  }
  if (canvasMode === "wrapped-row") {
    const rotated = graph.createNode("FRAME", page.id, {
      name: "Rotated child", x: 224, y: 192, width: 170, height: 72, layoutMode: "HORIZONTAL",
      layoutWrap: "WRAP", paddingLeft: 12, itemSpacing: 4, counterAxisSpacing: 8, fills: fill(0.25, 0.3, 0.35),
    });
    graph.createNode("RECTANGLE", rotated.id, { width: 52, height: 20, fills: fill(0.5, 0.5, 0.5) });
    graph.createNode("RECTANGLE", rotated.id, { width: 20, height: 116, rotation: 90, fills: fill(0.5, 0.5, 0.5) });
    const overflow = graph.createNode("FRAME", page.id, {
      name: "Overflowing lines", x: 224, y: 280, width: 48, height: 16, layoutMode: "HORIZONTAL",
      layoutWrap: "WRAP", itemSpacing: 4, counterAxisSpacing: 8, fills: fill(0.25, 0.3, 0.35),
    });
    for (let child = 0; child < 2; child++)
      graph.createNode("RECTANGLE", overflow.id, { width: 32, height: 16, fills: fill(0.5, 0.5, 0.5) });
  }
}
if (flexWrap) {
  graph.createNode("FRAME", page.id, { name: "Grid", x: 168, y: 16, width: 64, height: 48, layoutMode: "GRID" });
  graph.createNode("FRAME", page.id, { name: "Plain", x: 168, y: 80, width: 64, height: 48, layoutMode: "NONE" });
}
if (fillSizing) {
  const plain = graph.createNode("FRAME", page.id, { name: "Plain", x: 148, y: 80, width: 80, height: 60,
    fills: fill(0.9, 0.6, 0.5) });
  graph.createNode("RECTANGLE", plain.id, { name: "Freeform child", x: 12, y: 12, width: 24, height: 20,
    fills: fill(1, 0, 1) });
  const parent = graph.createNode("FRAME", page.id, { name: "Nested layout parent", x: 252, y: 80,
    width: 90, height: 64, layoutMode: "HORIZONTAL", fills: fill(0.4, 0.2, 0.7) });
  const nested = graph.createNode("FRAME", parent.id, { name: "Nested layout child",
    width: 52, height: 40, layoutMode: "VERTICAL", fills: fill(0.6, 0.4, 0.2) });
  graph.createNode("RECTANGLE", nested.id, { width: 16, height: 12 });
}
if (step === "10" || step === "11") {
  if (step === "10") {
    graph.createNode("FRAME", page.id, { name: "Grid", x: 212, y: 16, width: 88, height: 80, layoutMode: "GRID" });
  }
  const row = graph.createNode("FRAME", page.id, { name: "Row", x: 324, y: 16, width: 100, height: 80,
    layoutMode: "HORIZONTAL", layoutWrap: "WRAP", primaryAxisSizing: "FIXED", counterAxisSizing: "FIXED",
    ...(step === "11" ? { primaryAxisSizing: "HUG", fills: fill(0.68, 0.38, 0.6) } : {}) });
  graph.createNode("RECTANGLE", row.id, { width: 24, height: 20, fills: fill(0, 0, 1) });
}
if (step === "4") {
  graph.createNode("VECTOR", page.id, { name: "Hidden vector", width: 30, height: 30, visible: false });
  graph.createNode("BOOLEAN_OPERATION", page.id, { name: "Hidden Boolean", width: 30, height: 30, visible: false });
}
if (step === "11") {
  graph.createNode("FRAME", page.id, { name: "Plain frame", x: 148, y: 80, width: 48, height: 40, fills: fill(0.9, 0.6, 0.5) });
  graph.createNode("FRAME", page.id, { name: "Relative frame", x: 212, y: 120, width: 88, height: 40,
    layoutMode: "HORIZONTAL", primaryAxisSizing: "FIXED", counterAxisSizing: "FIXED",
    relativeWidth: { percent: 50, basis: "VIEWPORT" }, fills: fill(0.55, 0.72, 0.28) });
}
computeAllLayouts(graph);
if (canvasMode === "shader-column") {
  const poster = await headlessRenderNodes(graph, page.id, [frame.id]);
  if (!poster) throw Error("Missing shader fixture poster");
  const { shader, effect } = createShaderEffect({ components: [{ type: "WaveDistortion" }] });
  shader.frame = { width: frame.width, height: frame.height, preset: stillContentKey(shader.preset) };
  graph.images.set(shader.image, poster);
  graph.updateNode(frame.id, { effects: [effect],
    pluginData: withShaderPaints(frame, frame.fills, [shader], [effect]) });
}
if (navigation) {
  const other = graph.addPage("Other page");
  graph.createNode("RECTANGLE", other.id, { name: "Destination", width: 80, height: 80 });
}
const { data } = await figFormat.writeDocument(graph);
await Bun.write(join(work, "layout.fig"), data);

async function addWorkerFrames() {
  const textFrame = graph.createNode("FRAME", page.id, {
    name: "Ink overflow", x: 160, y: 16, width: 400, height: 400, layoutMode: "VERTICAL",
    fills: fill(0.2, 0.25, 0.3),
  });
  graph.createNode("RECTANGLE", textFrame.id, { width: 20, height: 20, fills: fill(0, 0.5, 1) });
  graph.createNode("TEXT", textFrame.id, {
    width: 350, height: 16, text: "H", textAutoResize: "NONE", fontFamily: "Inter",
    fontSize: 300, fills: fill(0, 0, 0),
  });
  const shaderFrame = graph.createNode("FRAME", page.id, {
    name: "Shader column", x: 600, y: 16, width: 100, height: 104, layoutMode: "VERTICAL",
    itemSpacing: 4, fills: fill(0.2, 0.25, 0.3),
  });
  graph.createNode("RECTANGLE", shaderFrame.id, { width: 52, height: 20, fills: fill(0, 0.5, 1) });
  graph.createNode("RECTANGLE", shaderFrame.id, { width: 68, height: 16, fills: fill(1, 0.5, 0) });
  const { shader, effect } = createShaderEffect({ components: [{ type: "WaveDistortion" }] });
  shader.frame = { width: 100, height: 104, preset: stillContentKey(shader.preset) };
  const pixels = new Uint8Array(100 * 104 * 4);
  for (let y = 0; y < 104; y++) {
    for (let x = 0; x < 100; x++) {
      const color = y < 20 && x < 52 ? [0, 128, 255, 255]
        : y >= 24 && y < 40 && x < 68 ? [255, 128, 0, 255] : [51, 64, 77, 255];
      pixels.set(color, (y * 100 + x) * 4);
    }
  }
  graph.images.set(shader.image, encodeImage(await getCanvasKit(), { width: 100, height: 104, pixels }));
  graph.updateNode(shaderFrame.id, { effects: [effect],
    pluginData: withShaderPaints(shaderFrame, shaderFrame.fills, [shader], [effect]) });
}

const opened = await figFormat.readDocument({ name: "Layout.fig", data });
const reference = opened.graph;
const [initial] = reference.getChildren(reference.getPages()[0].id);
const id = initial.id;
const editor = createEditor({ graph: reference });
const boxes = () => {
  const root = reference.getNode(id);
  const box = ({ id, name, width, height }, x, y) => ({ id, name, x, y, width, height });
  return [box(root, root.x, root.y), ...reference.getChildren(root.id).map(child =>
    box(child, root.x + child.x, root.y + child.y))];
};
computeAllLayouts(reference);
if (gridGaps || gridTracks) editor.setLayoutMode(id, "GRID");
const trace = [boxes()];
if (sizeLimit) {
  const { createLayoutActions } = await import("./packages/vue/src/controls/layout/helpers.ts");
  const node = { get value() { return reference.getNode(id); } };
  const actions = createLayoutActions({ editor, node });
  const readLimits = () => {
    const { minWidth, maxWidth, minHeight, maxHeight } = node.value;
    return { minWidth, maxWidth, minHeight, maxHeight };
  };
  const maximum = sizeLimit.startsWith("max");
  const minimum = step === "38" ? "minHeight" : "minWidth";
  const cap = step === "38" ? 28 : 76;
  const limits = [readLimits()];
  const record = () => {
    trace.push(boxes());
    limits.push(readLimits());
  };
  const edit = (key, value) => {
    const previous = node.value[key];
    actions.updateSizeLimit(key, value);
    actions.commitSizeLimit(key, value, previous);
    record();
  };
  if (sizeLimit.startsWith("preview")) {
    const [key, first, last] = {
      previewMinHeight: ["minHeight", 68, 116],
      previewMaxHeight: ["maxHeight", 28, 0],
      previewMinWidth: ["minWidth", 112, 236],
      previewMaxWidth: ["maxWidth", 76, 0],
    }[sizeLimit];
    const previews = [];
    const preview = value => {
      actions.updateSizeLimit(key, value);
      previews.push(boxes());
    };
    const commit = value => {
      const previous = node.value[key];
      preview(value);
      actions.commitSizeLimit(key, value, previous);
      record();
    };
    preview(first);
    preview(last);
    actions.cancelPreview();
    if (node.value[key] !== limits[0][key] || JSON.stringify(boxes()) !== JSON.stringify(trace[0]))
      throw Error("Vue did not restore " + key + " on cancel");
    preview(first);
    commit(last);
    if (key.startsWith("max")) {
      const width = key === "maxWidth";
      if (width) edit("minHeight", 68);
      else edit("maxWidth", 76);
      commit(width ? 72 : 32);
      actions.removeSizeLimit(width ? "minWidth" : "minHeight");
      record();
      commit(0);
    } else if (key === "minWidth") {
      edit("minHeight", 68);
      commit(104);
      edit("maxWidth", 76);
      commit(48);
    } else {
      edit("minWidth", 112);
      commit(52);
      edit("maxHeight", 28);
      commit(12);
    }
    await Bun.write(join(work, "previews.json"), JSON.stringify(previews));
  } else if (sizeLimit === "current") {
    const current = key => {
      actions.setSizeLimitToCurrent(key);
      record();
    };
    actions.updateSizeLimit("maxHeight", 24);
    actions.cancelPreview();
    if (node.value.maxHeight !== limits[0].maxHeight || JSON.stringify(boxes()) !== JSON.stringify(trace[0]))
      throw Error("Vue did not restore the imported maximum on cancel");
    current("minHeight");
    edit("maxHeight", 28);
    current("maxHeight");
    current("maxWidth");
    current("minWidth");
    edit("minHeight", 0.25);
    edit("maxHeight", 0.25);
    current("maxHeight");
    actions.removeSizeLimit("minHeight");
    record();
  } else {
    actions.addSizeLimit(sizeLimit);
    record();
    actions.updateSizeLimit(sizeLimit, maximum ? cap - 4 : 104);
    actions.cancelPreview();
    if (node.value[sizeLimit] !== limits[1][sizeLimit] || JSON.stringify(boxes()) !== JSON.stringify(trace[1]))
      throw Error("Vue did not restore the added limit on cancel");
    edit(sizeLimit, maximum ? cap : 116);
    if (maximum) edit(sizeLimit, 0);
    if (step === "37") edit("minWidth", 112);
    actions.removeSizeLimit(sizeLimit);
    record();
    if (maximum) {
      actions.addSizeLimit(minimum);
      record();
      edit(minimum, step === "38" ? 48 : 80);
      actions.addSizeLimit(sizeLimit);
      record();
      edit(sizeLimit, cap);
      if (step === "38") edit("maxWidth", 120);
      edit(sizeLimit, 0);
      actions.removeSizeLimit(sizeLimit);
      record();
    }
  }
  const edits = trace.length - 1;
  for (const action of ["undo", "redo"]) {
    for (let i = 0; i < edits; i++) {
      editor.undo[action]();
      record();
    }
  }
  if (step === "37") {
    // An imported zero maximum takes effect only when the minimum is removed.
    reference.updateNode(id, { minHeight: 116, maxHeight: 0, paddingTop: 0, paddingBottom: 0, clipsContent: false });
    computeAllLayouts(reference);
    await Bun.write(join(work, "capped.fig"), (await figFormat.writeDocument(reference)).data);
    record();
    actions.removeSizeLimit("minHeight");
    record();
    if (node.value.height !== 0) throw Error("Expected a collapsed Hug frame");
  }
  await Bun.write(join(work, "limits.json"), JSON.stringify(limits));
} else if (gridReopen) {
  const [orange, blue] = reference.getChildren(id);
  const columns = [{ sizing: "FIXED", value: 72 }, { sizing: "FR", value: 1 }];
  const rows = [{ sizing: "AUTO", value: 0 }, { sizing: "FIXED", value: 38 }];
  const edits = [
    [id, { gridTemplateColumns: columns, gridTemplateRows: rows }],
    [orange.id, { gridPosition: { column: 1, row: 1, columnSpan: 2, rowSpan: 1 } }],
    [blue.id, { gridPosition: { column: 2, row: 2, columnSpan: 1, rowSpan: 1 } }],
  ];
  for (const [node, changes] of edits) editor.updateNodeWithUndo(node, changes);
  editor.updateNodeWithUndo(id, { gridColumnGap: 18, gridRowGap: 24 });
  await Bun.write(join(work, "grid-expected.json"), JSON.stringify({ edits, boxes: boxes() }));
} else if (gapEditor || cancelSpacing || panSpacing || ["26", "27", "28", "29"].includes(step)) {
  const { autoLayoutValueAnchor } = await import("./packages/vue/src/shared/input/auto-layout/hover.ts");
  const field = gapEditor ? "itemSpacing" : paddingField;
  const start = reference.getNode(id)[field];
  // The pinned gap test drags the column's number field 40 CSS pixels to the right.
  const value = step === "31" && canvasMode === "column" ? start + 40 : gapEditor ? 20 : 24;
  const gap = gapEditor && canvasMode === "wrapped-row" ? 2 : 0;
  const tick = () => autoLayoutValueAnchor(editor, id, field, gap);
  const marks = [tick()];
  const { createAutoLayoutValueEdit } = await import("./packages/vue/src/canvas/auto-layout/value-edit.ts");
  editor.select([id]);
  const edit = createAutoLayoutValueEdit(editor);
  const open = point => {
    if (!edit.start(point.x, point.y) || edit.edit.value?.field !== field || edit.edit.value.gap !== gap)
      throw Error("Pinned editor did not open on " + field + " at index " + gap);
  };
  open(marks[0]);
  let split;
  if (gapEditor && canvasMode === "wrapped-row") {
    edit.update(40);
    split = { anchor: tick(), boxes: boxes() };
  }
  edit.update(value);
  const preview = boxes();
  marks.push(tick());
  if (panSpacing) {
    const { worldToScreen } = await import("@open-pencil/core/geometry");
    const screen = () => worldToScreen(editor.state, tick());
    const before = screen();
    editor.pan(40, 36);
    const after = screen();
    if (after.x !== before.x + 40 || after.y !== before.y + 36 || edit.edit.value?.value !== value ||
        JSON.stringify(boxes()) !== JSON.stringify(preview) || editor.undo.canUndo)
      throw Error("Pinned pan lost the " + field + " preview or anchor");
    edit.cancel();
    if (edit.edit.value || editor.undo.canUndo || JSON.stringify(boxes()) !== JSON.stringify(trace[0]))
      throw Error("Pinned cancellation after pan failed");
    console.log("Pinned " + field + " followed pan (40, 36) and cancelled cleanly");
  } else if (navigation) {
    const [first, other] = reference.getPages();
    await editor.switchPage(other.id);
    if (editor.state.currentPageId !== other.id || edit.edit.value) throw Error("Pinned page change failed");
    await editor.switchPage(first.id);
    edit.update(value + 1);
    edit.commit(value + 1);
    if (reference.getNode(id)[field] !== start || editor.undo.canUndo ||
        JSON.stringify(boxes()) !== JSON.stringify(trace[0])) throw Error("Pinned page cancellation failed");
    editor.select([id]);
  } else if (cancelSpacing) {
    editor.clearSelection();
    if (edit.edit.value) throw Error("Pinned editor stayed open after deselection");
    edit.update(value + 1);
    edit.commit(value + 1);
    if (reference.getNode(id)[field] !== start || editor.undo.canUndo ||
        JSON.stringify(boxes()) !== JSON.stringify(trace[0])) throw Error("Pinned selection cancellation failed");
    editor.select([id]);
  } else edit.cancel();
  for (const [point, next] of [[marks[0], value], [marks[1], -9]]) {
    open(point);
    if (panSpacing && next === value) {
      edit.update(value);
      editor.pan(40, 36);
    }
    edit.commit(next);
    trace.push(boxes());
  }
  if (gapEditor) marks.push(tick());
  for (const action of ["undo", "undo", "redo", "redo"]) {
    editor.undo[action]();
    trace.push(boxes());
  }
  const overlaps = [];
  if (navigation) {
    editor.undo.undo();
    editor.select([id]);
    open(marks[1]);
    edit.update(value + 1);
    const replacement = await figFormat.readDocument({ name: "Layout.fig", data });
    editor.replaceGraph(replacement.graph);
    if (edit.edit.value) throw Error("Pinned editor stayed open after graph replacement");
    edit.update(value + 2);
    edit.commit(value + 2);
    if (reference.getNode(id)[field] !== value || JSON.stringify(boxes()) !== JSON.stringify(trace[1]) ||
        editor.graph.getNode(id)[field] !== start || editor.undo.canUndo || editor.undo.canRedo)
      throw Error("Pinned graph cancellation failed");
    console.log("Pinned " + field + " cancelled on page change and graph replacement");
  } else if (cancelSpacing) {
    editor.undo.undo();
    editor.select([id]);
    open(marks[1]);
    edit.update(value + 1);
    reference.deleteNode(id);
    if (edit.edit.value) throw Error("Pinned editor stayed open after deletion");
    edit.commit(value + 2);
    if (reference.getNode(id)) throw Error("Pinned editor restored deleted frame");
    console.log("Pinned " + field + " cancelled on selection change and deletion");
  } else if (gapEditor && canvasMode === "column") {
    const compact = reference.getChildren(initial.parentId).find(node => node.name === "Compact");
    if (step === "31" && !compact.boundVariables.itemSpacing) throw Error("Lost fractional gap binding");
    editor.select([compact.id]);
    const second = flowGaps(compact, reference)[1].tick;
    for (const local of [paddingTick(compact, "top"), second]) {
      const mark = { x: compact.x + local.x, y: compact.y + local.y };
      if (!edit.start(mark.x, mark.y) || edit.edit.value.field !== "itemSpacing" || edit.edit.value.gap !== 0)
        throw Error("Expected first gap priority in pinned Vue");
      overlaps.push({ mark, start: compact.itemSpacing, anchor: autoLayoutValueAnchor(editor, compact.id, "itemSpacing", edit.edit.value.gap) });
      edit.cancel();
    }
  }
  if (overlapSide || canvasPadding === "left") {
    for (const frame of reference.getChildren(reference.getPages()[0].id)) {
      const { id, name } = frame;
      if (!name.endsWith(" priority") && name !== "Clamped left handle") continue;
      const mark = overlapMark(frame);
      editor.select([id]);
      if (!edit.start(mark.x, mark.y) || edit.edit.value?.nodeId !== id)
        throw Error("Pinned padding editor did not open for " + name);
      const { value: start, field } = edit.edit.value;
      edit.commit(start + 6);
      const updated = reference.getNode(id);
      overlaps.push({ id, name, mark, start, field, committed: updated[field] });
    }
  }
  await Bun.write(join(work, gapEditor ? "canvas-gap.json" : "canvas-padding.json"),
    JSON.stringify({ start, value, marks, preview, overlaps, split }));
} else if (canvasPadding) {
  const start = reference.getNode(id)[paddingField];
  const value = 24;
  const tick = () => {
    const root = reference.getNode(id);
    const mark = paddingTick(root, canvasPadding);
    return { x: root.x + mark.x, y: root.y + mark.y };
  };
  const marks = [tick()];
  const draft = editor.beginNodePreview("Update padding");
  draft.update(id, { [paddingField]: value });
  const preview = boxes();
  marks.push(tick());
  draft.cancel();
  for (const padding of [value, 0]) {
    const edit = editor.beginNodePreview("Update padding");
    edit.update(id, { [paddingField]: padding });
    edit.commit();
    trace.push(boxes());
  }
  for (const action of ["undo", "undo", "redo", "redo"]) {
    editor.undo[action]();
    trace.push(boxes());
  }
  const overlaps = [];
  if (overlapSide || canvasPadding === "left") {
    const { autoLayoutValueField, resolveAutoLayoutHover } =
      await import("./packages/vue/src/shared/input/auto-layout/hover.ts");
    for (const frame of reference.getChildren(reference.getPages()[0].id)) {
      if (!frame.name.endsWith(" priority")) continue;
      const mark = overlapMark(frame);
      editor.select([frame.id]);
      const hover = resolveAutoLayoutHover(mark.x, mark.y, editor);
      const field = hover && autoLayoutValueField(hover);
      overlaps.push({ id: frame.id, name: frame.name, mark, start: frame[field], field });
    }
  }
  await Bun.write(join(work, "canvas-padding.json"), JSON.stringify({ start, value, marks, preview, overlaps }));
} else if (canvasGap) {
  const field = crossGap ? "counterAxisSpacing" : "itemSpacing";
  const start = reference.getNode(id)[field];
  const tick = () => {
    const root = reference.getNode(id);
    if (crossGap) {
      const [, , blue, , orange] = boxes();
      return canvasMode === "wrapped-row"
        ? { x: root.x + (root.paddingLeft + root.width - root.paddingRight) / 2, y: (blue.y + blue.height + orange.y) / 2 }
        : { x: (blue.x + blue.width + orange.x) / 2, y: root.y + (root.paddingTop + root.height - root.paddingBottom) / 2 };
    }
    const mark = flowGaps(root, reference)[0]?.tick;
    if (!mark) throw Error("Missing reference gap tick");
    return { x: root.x + mark.x, y: root.y + mark.y };
  };
  const marks = [tick()];
  const value = 20;
  const draft = editor.beginNodePreview("Update gap");
  draft.update(id, { [field]: value });
  const preview = boxes();
  marks.push(tick());
  draft.cancel();
  const commit = editor.beginNodePreview("Update gap");
  commit.update(id, { [field]: value });
  commit.commit();
  trace.push(boxes());
  const zero = editor.beginNodePreview("Update gap");
  zero.update(id, { [field]: 0 });
  trace.push(boxes());
  zero.commit();
  for (const action of ["undo", "undo", "redo", "redo"]) {
    editor.undo[action]();
    trace.push(boxes());
  }
  const rotated = reference.getChildren(initial.parentId).find(node => node.name === "Rotated child");
  let rotatedTick;
  if (rotated) {
    const [first, second] = reference.getChildren(rotated.id).map(getNodeWorldBounds);
    rotatedTick = { x: rotated.x + (rotated.paddingLeft + rotated.width) / 2,
      y: rotated.y + (first.y + first.height + second.y) / 2 };
  }
  const overflow = reference.getChildren(initial.parentId).find(node => node.name === "Overflowing lines");
  let overflowTick;
  if (overflow) {
    const [first, second] = reference.getChildren(overflow.id);
    const middle = (first.y + first.height + second.y) / 2;
    if (middle <= overflow.height) throw Error("Expected a counter-axis tick outside the frame");
    overflowTick = { x: overflow.x + overflow.width / 2, y: overflow.y + middle };
  }
  await Bun.write(join(work, "canvas-gap.json"), JSON.stringify({ start, value, marks, preview, rotatedTick, overflowTick }));
} else if (reorder) {
  const [, , blue] = trace[0];
  if (canvasMode) {
    const { collectFlowDrags, flowOrder, flowSlot } = await import("./packages/vue/src/shared/input/flow-reorder.ts");
    const { computeAutoLayoutIndicatorForFrame, computeIndicatorPosition } =
      await import("./packages/vue/src/shared/input/auto-layout/insertion.ts");
    const drops = [];
    for (const direction of [1, -1]) {
      const root = reference.getNode(id), child = reference.getNode(blue.id);
      const [blueBox, orange] = ["Blue", "Orange"].map(name => trace.at(-1).find(box => box.name === name));
      const grab = { x: blueBox.x + blueBox.width / 2, y: blueBox.y + blueBox.height / 2 };
      const horizontal = root.layoutMode === "HORIZONTAL", rtl = canvasMode === "rtl-row";
      let dx = horizontal ? (root.itemSpacing + orange.width / 2 + 5) * direction * (rtl ? -1 : 1) : 0;
      let dy = horizontal ? 0 : (root.itemSpacing + orange.height / 2 + 5) * direction;
      let value, marker;
      if (canvasMode === "wrapped-row") {
        dx = orange.x + orange.width / 2 + 10 * direction - grab.x;
        dy = orange.y + orange.height / 2 - grab.y;
        computeAutoLayoutIndicatorForFrame(root, grab.x + dx, grab.y + dy, editor, new Set([blue.id]));
        const indicator = editor.state.layoutInsertIndicator;
        if (!indicator) throw Error("Reference wrapped drag has no insertion indicator");
        value = indicator.index;
        marker = { x: indicator.x, y: indicator.y + indicator.length / 2 };
        editor.reorderInAutoLayout(blue.id, id, value);
      } else {
        const [flow] = collectFlowDrags(new Map([[blue.id, { parentId: id, x: child.x, y: child.y }]]), editor);
        const slot = flowSlot(flow, dx, dy, editor);
        const order = flowOrder(flow, slot, editor);
        value = order.indexOf(blue.id);
        const position = computeIndicatorPosition(flow.others.map(id => reference.getNode(id)),
          slot, root, reference.getAbsolutePosition(id), horizontal, editor);
        marker = horizontal
          ? { x: position, y: root.y + root.height - root.paddingBottom - 4 }
          : { x: root.x + root.width - root.paddingRight - 4, y: position };
        editor.setChildOrder(id, order);
      }
      if (value !== (direction === 1 ? 3 : 2)) throw Error("Unexpected reference insertion " + value);
      drops.push({ grab, dx, dy, value, marker });
      trace.push(boxes());
    }
    await Bun.write(join(work, "canvas-drops.json"), JSON.stringify(drops));
  } else {
    for (const index of [3, 2]) {
      editor.reorderChildWithUndo(blue.id, id, index);
      trace.push(boxes());
    }
  }
  for (const action of ["undo", "redo"]) {
    for (let i = 0; i < 2; i++) {
      editor.undo[action]();
      trace.push(boxes());
    }
  }
} else if (gridTracks) {
  const columns = "gridTemplateColumns", rows = "gridTemplateRows";
  const fr = { sizing: "FR", value: 1 }, auto = { sizing: "AUTO", value: 0 };
  const fixed = value => ({ sizing: "FIXED", value });
  const edits = [[columns, [fixed(100), fr]], [columns, [fixed(77.5), fr]], [columns, [fixed(77.5), fr, fr]],
    [rows, [fr, fr, fr]], [rows, [auto, fr, fr]], [rows, [auto, fr]], [columns, [fixed(77.5), fr]]];
  const templates = () => [columns, rows].map(field => reference.getNode(id)[field]);
  const tracks = [templates()];
  for (const [field, template] of edits) {
    editor.updateNodeWithUndo(id, { [field]: template });
    trace.push(boxes());
    tracks.push(templates());
  }
  for (const undo of [true, false]) {
    for (let i = 0; i < edits.length; i++) {
      if (undo) editor.undo.undo();
      else editor.undo.redo();
      trace.push(boxes());
      tracks.push(templates());
    }
  }
  await Bun.write(join(work, "grid-tracks.json"), JSON.stringify(tracks));
} else if (gridMode) {
  editor.setLayoutMode(id, "GRID");
  trace.push(boxes());
  editor.undo.undo();
  trace.push(boxes());
  editor.undo.redo();
  trace.push(boxes());
  for (const mode of ["VERTICAL", "HORIZONTAL", "NONE"]) {
    editor.setLayoutMode(id, mode);
    trace.push(boxes());
  }
} else if (fillSizing) {
  const [blue] = reference.getChildren(id);
  for (const [axis, sizing] of [["HORIZONTAL", "FILL"], ["VERTICAL", "FILL"],
    ["HORIZONTAL", "FIXED"], ["VERTICAL", "FIXED"]]) {
    editor.updateNodeWithUndo(blue.id, axisSizingUpdates(reference, blue, axis, sizing));
    trace.push(boxes());
  }
  for (let i = 0; i < 4; i++) {
    editor.undo.undo();
    trace.push(boxes());
  }
  for (let i = 0; i < 4; i++) {
    editor.undo.redo();
    trace.push(boxes());
  }
} else if (flexWrap) {
  editor.updateNodeWithUndo(id, { layoutWrap: "WRAP", primaryAxisAlign: "MIN" }, "Toggle layout wrap");
  trace.push(boxes());
  editor.updateNodeWithUndo(id, { counterAxisSpacing: 20 }, "Change counterAxisSpacing");
  trace.push(boxes());
  editor.undo.undo();
  trace.push(boxes());
  editor.undo.undo();
  trace.push(boxes());
  editor.undo.redo();
  trace.push(boxes());
  editor.undo.redo();
  trace.push(boxes());
  editor.updateNodeWithUndo(id, { layoutWrap: "NO_WRAP" }, "Toggle layout wrap");
  trace.push(boxes());
} else if (["8", "9", "10", "11", "12"].includes(step)) {
  const changes = gridGaps
    ? [{ gridColumnGap: 18 }, { gridRowGap: 24 }]
    : step === "11"
    ? [{ counterAxisSizing: "HUG" }, { primaryAxisSizing: "HUG" },
       { counterAxisSizing: "FIXED" }, { primaryAxisSizing: "FIXED" }]
    : step === "10"
    ? [{ primaryAxisAlign: "MAX", counterAxisAlign: "CENTER" },
       { primaryAxisAlign: "SPACE_BETWEEN", counterAxisAlign: "CENTER" },
       { primaryAxisAlign: "SPACE_BETWEEN", counterAxisAlign: "MAX" }]
    : step === "9"
    ? [{ paddingLeft: 24, paddingRight: 24 }, { paddingTop: 16, paddingBottom: 16 }]
    : [{ paddingRight: 19 }, { paddingBottom: 21 }, { paddingLeft: 27 }];
  for (const update of changes) {
    editor.updateNodeWithUndo(id, update);
    trace.push(boxes());
  }
  for (let i = 0; i < changes.length; i++) {
    editor.undo.undo();
    trace.push(boxes());
  }
  for (let i = 0; i < changes.length; i++) {
    editor.undo.redo();
    trace.push(boxes());
  }
  if (step === "10") {
    editor.updateNodeWithUndo(id, { primaryAxisAlign: "MIN", counterAxisAlign: "MAX" });
    trace.push(boxes());
  }
} else if (step === "7") {
  editor.updateNodeWithUndo(id, { paddingTop: 24 });
  trace.push(boxes());
  editor.undo.undo();
  trace.push(boxes());
  editor.undo.redo();
  trace.push(boxes());
} else {
  editor.updateNodeWithUndo(id, { itemSpacing: 18 });
  trace.push(boxes());
  editor.updateNodeWithUndo(id, { primaryAxisSizing: "HUG" });
  trace.push(boxes());
  editor.undo.undo();
  trace.push(boxes());
  editor.undo.undo();
  trace.push(boxes());
  editor.undo.redo();
  trace.push(boxes());
  editor.undo.redo();
  trace.push(boxes());
}
await Bun.write(join(work, "expected.json"), JSON.stringify(step === "12"
  ? trace.map(([frame, orange, , , blue]) => [frame, blue, orange]) : trace));
