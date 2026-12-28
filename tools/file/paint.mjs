import { toExtendedSRGB } from "@open-pencil/scene-graph/color";
import { getPageColor, setPageBackgrounds } from "@open-pencil/core/figma-api";
import { encodeImage, imageFill, stripesImage, twoColourImage } from "./packages/core/tests/helpers/images.ts";
import { LABEL_FONT_SIZE, SIZE_FONT_SIZE } from "@open-pencil/core/constants";
import { deflateSync } from "fflate";
// Run inside the pinned checkout. The reference draws both layers together,
// independently of the port's per-layer worker images.
import { DEFAULT_ACCENT, accentBaseColor, deriveAccentPalette } from "./src/app/shell/accent/palette.ts";
import { SkiaRenderer } from "@open-pencil/core/canvas";
import { getCanvasKit } from "@open-pencil/core/canvaskit";
import { loadShaderCatalog } from "@open-pencil/core/shaders";
import { encodeVectorNetworkBlob } from "@open-pencil/fig/node-change";
import { parseFigBuffer, writeFigArchive } from "@open-pencil/fig";
import { figFormat } from "@open-pencil/core/io";
import { getCompiledSchema, initCodec } from "@open-pencil/kiwi/fig/codec";
import { SceneGraph } from "@open-pencil/scene-graph";
import { createSticky } from "@open-pencil/scene-graph/generated";
import { percentLength, pixelLength } from "@open-pencil/scene-graph/text";

const ck = await getCanvasKit();
const graph = new SceneGraph();
const page = graph.getPages()[0];
const rect = (x, y, r, b) => graph.createNode("RECTANGLE", page.id, {
  x, y, width: 80, height: 60,
  fills: [{ type: "SOLID", color: { r, g: 0, b, a: 1 }, opacity: 1, visible: true }],
});
const back = rect(40, 40, 1, 0);
rect(80, 60, 0, 1);
const path = process.env.PAINT;
if (!path) throw Error("Missing paint fixture path");
await Bun.write(path + ".fig", (await figFormat.writeDocument(graph)).data);

const effectUndo = new SceneGraph();
const undoCard = effectUndo.createNode("RECTANGLE", effectUndo.getPages()[0].id, {
  name: "Shadow card", x: 80, y: 80, width: 120, height: 80,
  fills: [{ type: "SOLID", color: { r: 1, g: 0, b: 0, a: 1 }, opacity: 1, visible: true }],
  effects: [{ type: "DROP_SHADOW", color: { r: 0, g: 0, b: 0, a: 1 },
    offset: { x: 0, y: 16 }, radius: 0, spread: 0, visible: true }],
});
await Bun.write(path + "-effect-undo.fig", (await figFormat.writeDocument(effectUndo)).data);

const fillUndo = new SceneGraph();
fillUndo.createNode("RECTANGLE", fillUndo.getPages()[0].id, {
  name: "Fill card", x: 80, y: 80, width: 120, height: 80,
  fills: [{ type: "SOLID", color: { r: 1, g: 0, b: 0, a: 1 }, opacity: 1, visible: true }],
});
await Bun.write(path + "-fill-undo.fig", (await figFormat.writeDocument(fillUndo)).data);

const presetRedraw = new SceneGraph();
const redrawCard = presetRedraw.createNode("FRAME", presetRedraw.getPages()[0].id, {
  name: "Redraw card", x: 80, y: 80, width: 120, height: 80,
  layoutMode: "VERTICAL", primaryAxisSizing: "HUG", counterAxisSizing: "FIXED",
  paddingTop: 20, paddingBottom: 20,
  fills: [{ type: "SOLID", color: { r: 1, g: 0, b: 0, a: 1 }, opacity: 1, visible: true }],
});
presetRedraw.createNode("RECTANGLE", redrawCard.id, { width: 40, height: 40, fills: [] });
await Bun.write(path + "-preset-redraw.fig", (await figFormat.writeDocument(presetRedraw)).data);

const multiFill = new SceneGraph();
for (const [x, width, height, r, b] of [[80, 120, 80, 1, 0], [224, 96, 64, 0, 1]]) {
  multiFill.createNode("RECTANGLE", multiFill.getPages()[0].id, {
    x, y: 80, width, height,
    fills: [{ type: "SOLID", color: { r, g: 0, b, a: 1 }, opacity: 1, visible: true }],
  });
}
await Bun.write(path + "-multi-fill.fig", (await figFormat.writeDocument(multiFill)).data);

const strokeWeight = new SceneGraph();
strokeWeight.createNode("RECTANGLE", strokeWeight.getPages()[0].id, {
  name: "Stroke card", x: 80, y: 80, width: 120, height: 80,
  fills: [{ type: "SOLID", color: { r: 1, g: 0, b: 0, a: 1 }, opacity: 1, visible: true }],
  strokes: [{ type: "SOLID", color: { r: 0, g: 0, b: 0, a: 1 },
    opacity: 1, visible: true, weight: 3, align: "CENTER" }],
});
await Bun.write(path + "-stroke-weight.fig", (await figFormat.writeDocument(strokeWeight)).data);

const previousPaint = new SceneGraph();
const priorRed = { r: 1, g: 0, b: 0, a: 1 };
const priorBlue = { r: 0, g: 0, b: 1, a: 1 };
const priorGreen = { r: 0, g: 1, b: 0, a: 1 };
const priorFills = [
  { type: "SOLID", color: priorRed, opacity: 1, visible: true },
  { type: "GRADIENT_LINEAR", color: priorBlue, opacity: 1, visible: true,
    gradientStops: [{ position: 0, color: priorBlue }, { position: 1, color: priorGreen }],
    gradientTransform: { m00: 0, m01: 1, m02: 0, m10: -1, m11: 0, m12: 1 } },
];
for (const [index, fill] of priorFills.entries()) {
  previousPaint.createNode("RECTANGLE", previousPaint.getPages()[0].id, {
    x: 80 + index * 144, y: 80, width: 120, height: 80, fills: [fill],
  });
}
await Bun.write(path + "-previous-paint.fig", (await figFormat.writeDocument(previousPaint)).data);

// Sample the red layer, overlap, selected right edge and blue layer.
// Stay clear of selection handles and text.
const points = [[60, 60], [100, 75], [120, 75], [140, 75], [121, 75], [118, 75], [90, 108]];
const expected = { points, id: back.id };
for (const dpr of [1, 2]) {
  const renderer = new SkiaRenderer(ck, ck.MakeSurface(240 * dpr, 180 * dpr));
  try {
    // Use only the bundled face. Sample the pill above the glyphs.
    const face = ck.Typeface.MakeFreeTypeFaceFromData(
      await Bun.file("packages/core/assets/InterVariable.ttf").arrayBuffer());
    if (!face) throw Error("Missing Inter");
    try {
      renderer.chromeFonts.label = new ck.Font(face, LABEL_FONT_SIZE);
      renderer.chromeFonts.size = new ck.Font(face, SIZE_FONT_SIZE);
    } finally {
      face.delete();
    }
    renderer.setSelectionTheme(deriveAccentPalette(accentBaseColor(DEFAULT_ACCENT), "light").selection);
    Object.assign(renderer, { viewportWidth: 240, viewportHeight: 180, dpr, pageId: page.id, showRulers: false });
    const frames = expected[dpr] = {};
    for (const layer of ["scene", "overlays", "full", "hover", "marquee"]) {
      if (layer === "scene") {
        // Match Core's bounded tile drain before reading the reference.
        for (let frame = 1; frame <= 30; frame++) {
          renderer.render(graph, new Set([back.id]), {}, 1, layer);
          if (!renderer.tiledScenePending && !renderer.tiledSceneBackgroundPending) break;
          if (frame === 30) throw Error("Overlap tiles never settled at " + dpr + "x");
        }
      } else if (layer === "hover") renderer.render(graph, new Set(), { hoveredNodeId: back.id }, 1, "full");
      else if (layer === "marquee") renderer.render(graph, new Set(), {
        marquee: { x: 118, y: 70, width: 62, height: 70 }
      }, 1, "full");
      else renderer.render(graph, new Set([back.id]), {}, 1, layer);
      const image = renderer.surface.makeImageSnapshot();
      try {
        frames[layer] = points.map(([x, y]) => Array.from(image.readPixels(x * dpr, y * dpr, {
          width: 1, height: 1, colorType: ck.ColorType.RGBA_8888,
          alphaType: ck.AlphaType.Unpremul, colorSpace: ck.ColorSpace.SRGB,
        })));
        if (layer === "scene" && (frames.scene[0][0] !== 255 || frames.scene[1][2] !== 255))
          throw Error("Missing overlap artwork at " + dpr + "x");
      } finally {
        image.delete();
      }
    }
  } finally {
    renderer.destroy();
  }
}
await Bun.write(path + ".json", JSON.stringify(expected));

// Keep the six Figma 126 sample rows in the pinned test. Read the
// numeric arrays as data, without running the test module.
const source = await Bun.file("packages/core/tests/canvas/strokes/outlined-dashes.test.ts").text();
const dashes = new SceneGraph();
const rows = [];
function dashed(name, props, y, x0, x1, align = "CENTER") {
  const match = source.match(new RegExp(name + ": (\\[[\\d,\\s]+\\])"));
  if (!match) throw Error("Missing Figma row " + name);
  const alpha = JSON.parse(match[1]);
  if (alpha.length !== (x1 - x0) / 2 + 1) throw Error("Wrong sample count for " + name);
  const left = (rows.length % 3) * 400, top = Math.floor(rows.length / 3) * 300;
  const host = dashes.createNode("FRAME", dashes.getPages()[0].id, {
    name, x: left, y: top, width: 400, height: 300, fills: [], clipsContent: true,
  });
  dashes.createNode("RECTANGLE", host.id, {
    x: 120, y: 70, width: 150, height: 90, fills: [], strokeWeight: 8, strokeAlign: align,
    strokes: [{ type: "SOLID", color: { r: 0, g: 0, b: 1, a: 1 }, opacity: 1,
      visible: true, weight: 8, align, dashPattern: [20, 10] }],
    ...props,
  });
  rows.push({ name, x: left + x0, y: top + y, alpha });
}
dashed("roundCaps", { strokeCap: "ROUND" }, 70, 112, 280);
dashed("squareCaps", { strokeCap: "SQUARE" }, 70, 112, 280);
dashed("insideRoundCaps", { strokeCap: "ROUND" }, 76, 112, 280, "INSIDE");
dashed("roundJoin", { strokeJoin: "ROUND" }, 67, 110, 160);
dashed("bevelJoin", { strokeJoin: "BEVEL" }, 67, 110, 160);
dashed("smoothed", { width: 170, height: 100, cornerRadius: 25, cornerSmoothing: 0.6 }, 66, 112, 170);
await Bun.write(path + "-dashes.fig", (await figFormat.writeDocument(dashes)).data);
await Bun.write(path + "-dashes.json", JSON.stringify(rows));

const images = new SceneGraph();
const picture = (source, x, width) => {
  const bytes = encodeImage(ck, source);
  const hash = new Bun.CryptoHasher("sha1").update(bytes).digest("hex");
  images.images.set(hash, bytes);
  images.createNode("RECTANGLE", images.getPages()[0].id, {
    x, y: 40, width, height: width, fills: [imageFill(hash)],
  });
};
picture(twoColourImage(32), 40, 32);
picture(twoColourImage(32), 100, 128);
// Repeat light, dark, dark, light. A center-only linear sample
// would hit two dark pixels instead of the mean of the four.
const stripes = stripesImage(128);
for (let i = 0; i < stripes.pixels.length; i += 16) {
  stripes.pixels.copyWithin(i + 8, i + 4, i + 8);
  stripes.pixels.copyWithin(i + 12, i, i + 4);
}
picture(stripes, 260, 32);
await Bun.write(path + "-images.fig", (await figFormat.writeDocument(images)).data);

// Draw a nested layer against an opaque red frame using Core's scene pass.
const blends = new SceneGraph();
const blendPage = blends.getPages()[0];
const blendFrame = blends.createNode("FRAME", blendPage.id, {
  x: 0, y: 0, width: 160, height: 100, fills: back.fills,
});
const foreground = blends.createNode("RECTANGLE", blendFrame.id, {
  x: 40, y: 20, width: 80, height: 60, blendMode: "NORMAL",
  fills: [{ type: "SOLID", color: { r: 0, g: 0, b: 1, a: 1 }, opacity: 1, visible: true }],
});
await Bun.write(path + "-blend.fig", (await figFormat.writeDocument(blends)).data);
const samples = {};
for (const mode of ["NORMAL", "MULTIPLY", "SCREEN"]) {
  blends.updateNode(foreground.id, { blendMode: mode });
  const view = new SkiaRenderer(ck, ck.MakeSurface(160, 100));
  try {
    Object.assign(view, { viewportWidth: 160, viewportHeight: 100, dpr: 1, pageId: blendPage.id, showRulers: false });
    view.render(blends, new Set(), {}, 1, "scene");
    const image = view.surface.makeImageSnapshot();
    try {
      samples[mode] = Array.from(image.readPixels(80, 50, {
        width: 1, height: 1, colorType: ck.ColorType.RGBA_8888,
        alphaType: ck.AlphaType.Unpremul, colorSpace: ck.ColorSpace.SRGB,
      }));
    } finally {
      image.delete();
    }
  } finally {
    view.destroy();
  }
}
await Bun.write(path + "-blend.json", JSON.stringify(samples));

// Repeat across independent top-level images and the page itself.
const roots = new SceneGraph();
const rootPage = roots.getPages()[0];
const green = { r: 0, g: 1, b: 0, a: 1 };
setPageBackgrounds(roots, rootPage, [{ type: "SOLID", color: green, opacity: 1, visible: true }]);
roots.createNode("RECTANGLE", rootPage.id, {
  x: 0, y: 0, width: 100, height: 100, fills: back.fills,
});
const front = roots.createNode("RECTANGLE", rootPage.id, {
  x: 50, y: 0, width: 100, height: 100, fills: foreground.fills, blendMode: "MULTIPLY",
});
await Bun.write(path + "-roots.fig", (await figFormat.writeDocument(roots)).data);
const reference = {};
for (const mode of ["MULTIPLY", "SCREEN"]) {
  roots.updateNode(front.id, { blendMode: mode });
  if (mode === "SCREEN") await Bun.write(path + "-screen.fig", (await figFormat.writeDocument(roots)).data);
  const view = new SkiaRenderer(ck, ck.MakeSurface(160, 100));
  try {
    Object.assign(view, { viewportWidth: 160, viewportHeight: 100, dpr: 1, pageId: rootPage.id,
      pageColor: green, showRulers: false });
    view.render(roots, new Set(), {}, 1, "scene");
    const image = view.surface.makeImageSnapshot();
    try {
      reference[mode] = [25, 75, 125].map(x => Array.from(image.readPixels(x, 50, {
        width: 1, height: 1, colorType: ck.ColorType.RGBA_8888,
        alphaType: ck.AlphaType.Unpremul, colorSpace: ck.ColorSpace.SRGB,
      })));
    } finally {
      image.delete();
    }
  } finally {
    view.destroy();
  }
}
await Bun.write(path + "-roots.json", JSON.stringify(reference));

roots.documentColorSpace = "display-p3";
// Saturated green clips to the same bytes in both profiles. Use a page
// color that distinguishes a Display P3 conversion from an sRGB reinterpretation.
setPageBackgrounds(roots, rootPage, [{ type: "SOLID", color: { r: 0.7, g: 0.3, b: 0.4, a: 1 },
  opacity: 1, visible: true }]);
const p3Bytes = (await figFormat.writeDocument(roots)).data;
await Bun.write(path + "-p3-roots.fig", p3Bytes);
const { graph: pageGraph } = await figFormat.readDocument({ name: "p3-roots.fig", data: p3Bytes });
const pageRGB = toExtendedSRGB(getPageColor(pageGraph.getPages()[0]), pageGraph.documentColorSpace);
await Bun.write(path + "-p3-page.json", JSON.stringify(
  [pageRGB.r, pageRGB.g, pageRGB.b].map(channel => Math.round(channel * 255))));

// Cross a colored sibling and the page with one translucent strip per mode.
const modes = ["DARKEN", "MULTIPLY", "LIGHTEN", "SCREEN",
  "COLOR_DODGE", "OVERLAY", "HARD_LIGHT", "DIFFERENCE",
  "EXCLUSION", "HUE", "SATURATION", "COLOR", "LUMINOSITY", "LINEAR_DODGE", "LINEAR_BURN", "COLOR_BURN", "SOFT_LIGHT"];
const strips = new SceneGraph();
const stripPage = strips.getPages()[0];
const ink = (r, g, b) => ({ type: "SOLID", color: { r, g, b, a: 1 }, opacity: 1, visible: true });
const ground = ink(0.24, 0.48, 0.72);
setPageBackgrounds(strips, stripPage, [ground]);
// Two colors in a single layer expose an upside-down image inside a correctly placed box.
for (const [x, blendMode] of [[640, "COLOR_BURN"], [740, "NORMAL"]]) {
  const band = strips.createNode("FRAME", stripPage.id, {
    x, y: 240, width: 80, height: 96, blendMode, fills: [ink(1, 0, 0)],
  });
  strips.createNode("RECTANGLE", band.id, {
    x: 0, y: 48, width: 80, height: 48, fills: [ink(0, 0, 1)],
  });
}
strips.createNode("RECTANGLE", stripPage.id, {
  x: 0, y: 0, width: 850, height: 100, fills: [ink(0.87, 0.43, 0.19)],
});
for (const [index, blendMode] of modes.entries()) {
  strips.createNode("RECTANGLE", stripPage.id, {
    name: blendMode, x: index * 50 + 4, y: 20, width: 42, height: 160,
    opacity: 0.7, blendMode, fills: [ink(0.33, 0.21, 0.92)],
  });
}
// Cross a 512px scratch boundary and leave the last pixels unpainted.
strips.createNode("RECTANGLE", stripPage.id, {
  x: 0, y: 200, width: 610, height: 32, opacity: 0.7, blendMode: "LINEAR_BURN",
  fills: [ink(0.33, 0.21, 0.92)],
});
// Exercise the dark curve, neutral pivot, white backdrop and zero divisor.
const swatches = [];
for (const [index, [back, source]] of [
  [16, 0], [16, 112], [32, 96], [48, 96], [64, 0], [128, 0], [128, 64],
  [192, 32], [4, 255], [64, 255], [128, 255], [192, 208], [224, 160],
  [12, 176], [40, 240], [8, 144], [255, 0], [128, 128], [0, 255],
].entries()) {
  const grey = v => ink(v / 255, v / 255, v / 255);
  const x = index * 32;
  strips.createNode("RECTANGLE", stripPage.id, {
    x, y: 240, width: 32, height: 96, fills: [grey(back)],
  });
  for (const [j, blendMode] of ["SOFT_LIGHT", "SOFT_LIGHT", "COLOR_BURN"].entries()) {
    const y = 240 + j * 32;
    strips.createNode("RECTANGLE", stripPage.id, {
      x, y, width: 32, height: 32, opacity: j === 1 ? 0.2 : 1, blendMode, fills: [grey(source)],
    });
    swatches.push({ x: x + 16, y: y + 16, blendMode });
  }
}
for (const x of [680, 780]) swatches.push({ x, y: 256 }, { x, y: 320 });
await Bun.write(path + "-modes.fig", (await figFormat.writeDocument(strips)).data);
const modeView = new SkiaRenderer(ck, ck.MakeSurface(850, 340));
try {
  Object.assign(modeView, { viewportWidth: 850, viewportHeight: 340, dpr: 1,
    pageId: stripPage.id, pageColor: ground.color, showRulers: false });
  // The tiled renderer can return a background-only first frame.
  const sceneCanvas = modeView.surface.getCanvas();
  sceneCanvas.clear(ck.Color4f(ground.color.r, ground.color.g, ground.color.b, 1));
  modeView.renderSceneToCanvas(sceneCanvas, strips, stripPage.id);
  modeView.surface.flush();
  const image = modeView.surface.makeImageSnapshot();
  try {
    for (const point of swatches) {
      point.rgba = Array.from(image.readPixels(point.x, point.y, {
        width: 1, height: 1, colorType: ck.ColorType.RGBA_8888,
        alphaType: ck.AlphaType.Unpremul, colorSpace: ck.ColorSpace.SRGB,
      }));
    }
    await Bun.write(path + "-swatches.json", JSON.stringify(swatches));
    const rows = modes.map((mode, i) => ({
      mode, x: i * 50 + 25, pixels: [60, 140].map(y =>
        Array.from(image.readPixels(i * 50 + 25, y, {
          width: 1, height: 1, colorType: ck.ColorType.RGBA_8888,
          alphaType: ck.AlphaType.Unpremul, colorSpace: ck.ColorSpace.SRGB,
        }))),
    }));
    const seam = [511, 512, 609, 610, 620].map(x =>
      Array.from(image.readPixels(x, 215, {
        width: 1, height: 1, colorType: ck.ColorType.RGBA_8888,
        alphaType: ck.AlphaType.Unpremul, colorSpace: ck.ColorSpace.SRGB,
      })));
    await Bun.write(path + "-seam.json", JSON.stringify(seam));
    await Bun.write(path + "-modes.json", JSON.stringify(rows));
  } finally {
    image.delete();
  }
} finally {
  modeView.destroy();
}

// Mask changes affect the raster owned by the parent frame.
const masks = new SceneGraph();
const maskPage = masks.getPages()[0];
const maskFrame = masks.createNode("FRAME", maskPage.id, {
  x: 0, y: 0, width: 160, height: 100, fills: [ink(1, 0, 0)],
});
const bar = masks.createNode("RECTANGLE", maskFrame.id, {
  x: 20, y: 10, width: 60, height: 80, fills: [ink(0, 0, 0)], isMask: true, maskType: "ALPHA",
});
masks.createNode("RECTANGLE", maskFrame.id, {
  x: 0, y: 0, width: 160, height: 100, fills: [ink(0, 0, 1)],
});
await Bun.write(path + "-mask.fig", (await figFormat.writeDocument(masks)).data);
const stages = [];
for (const changes of [{}, { maskType: "LUMINANCE" }, { isMask: false },
                       { isMask: true }, { maskType: "ALPHA" }]) {
  masks.updateNode(bar.id, changes);
  const view = new SkiaRenderer(ck, ck.MakeSurface(160, 100));
  try {
    view.renderSceneToCanvas(view.surface.getCanvas(), masks, maskPage.id);
    view.surface.flush();
    const image = view.surface.makeImageSnapshot();
    try {
      stages.push({ changes, pixels: [40, 120].map(x => Array.from(image.readPixels(x, 50, {
        width: 1, height: 1, colorType: ck.ColorType.RGBA_8888,
        alphaType: ck.AlphaType.Unpremul, colorSpace: ck.ColorSpace.SRGB,
      }))) });
    } finally {
      image.delete();
    }
  } finally {
    view.destroy();
  }
}
await Bun.write(path + "-mask.json", JSON.stringify(stages));

// The child extends beyond both sides of its frame. Check the same
// transformed gradient before and after switching clipping off and on.
import { renderNodesToPixels, exportBounds, withHeadlessExport } from "@open-pencil/core/io/formats/raster";
import { renderToBytes } from "./packages/core/dist/io/formats/raster/surface.js";
import { createSceneGeometry } from "@open-pencil/core/geometry";
import { TextEditor, documentFontStatus, fontManager, prepareGraphFonts } from "@open-pencil/core/text";
const gradients = new SceneGraph();
const gradientPage = gradients.getPages()[0];
const gradientFrame = gradients.createNode("FRAME", gradientPage.id, {
  x: 20, y: 0, width: 160, height: 120, clipsContent: true, fills: [],
});
const gradient = (type, [m00, m01, m02, m10, m11, m12]) => ({
  type, color: ink(1, 0.2, 0.1).color, opacity: 1, visible: true,
  gradientTransform: { m00, m01, m02, m10, m11, m12 },
  gradientStops: [
    { position: 0, color: ink(1, 0.2, 0.1).color },
    { position: 0.5, color: ink(1, 0.9, 0.2).color },
    { position: 1, color: ink(0.1, 0.3, 1).color },
  ],
});
const horizontal = gradient("GRADIENT_LINEAR", [1, 0, 0, 0, 1, 0]);
const vertical = gradient("GRADIENT_LINEAR", [0, 1, 0, -1, 0, 1]);
const offset = [2, 0, -0.2, 0, 1.5, -0.1];
gradients.createNode("RECTANGLE", gradientFrame.id, {
  x: -20, y: 0, width: 200, height: 120, fills: [horizontal],
});
const gradientData = (await figFormat.writeDocument(gradients)).data;
await Bun.write(path + "-gradient.fig", gradientData);
const { graph: reopenedGradients } = await figFormat.readDocument({ name: "gradient.fig", data: gradientData });
const reopenedPage = reopenedGradients.getPages()[0];
const reopenedFrame = reopenedGradients.getChildren(reopenedPage.id)[0];
const reopenedChild = reopenedGradients.getChildren(reopenedFrame.id)[0];
const probes = [[5, 60], [30, 60], [70, 48], [100, 3], [100, 60], [100, 117],
                [150, 60], [180, 66], [180, 54], [195, 60], [195, 115]];
const steps = [];
for (const patch of [{}, { clipsContent: false }, { fills: [vertical] },
                     { fills: [gradient("GRADIENT_RADIAL", offset)] },
                     { fills: [gradient("GRADIENT_ANGULAR", [1, 0, 0, 0, 1, 0])] },
                     { fills: [gradient("GRADIENT_DIAMOND", offset)] },
                     { fills: [horizontal] }, { clipsContent: true }]) {
  reopenedGradients.updateNode(patch.fills ? reopenedChild.id : reopenedFrame.id, patch);
  const view = new SkiaRenderer(ck, ck.MakeSurface(200, 120));
  try {
    const canvas = view.surface.getCanvas();
    canvas.clear(ck.TRANSPARENT);
    view.renderSceneToCanvas(canvas, reopenedGradients, reopenedPage.id);
    view.surface.flush();
    const image = view.surface.makeImageSnapshot();
    try {
      const ids = [reopenedFrame.id];
      const { minX, minY } = exportBounds(reopenedGradients, ids);
      const layer = renderNodesToPixels(ck, view, reopenedGradients, reopenedPage.id, ids,
        { scale: 1, trimTransparent: false });
      const raster = probes.map(([x, y]) => {
        if (x < minX || x >= minX + layer.width || y < minY || y >= minY + layer.height)
          return [0, 0, 0, 0];
        const offset = 4 * ((y - minY) * layer.width + x - minX);
        return Array.from(layer.data.slice(offset, offset + 4));
      });
      steps.push({ patch, raster, pixels: probes.map(([x, y]) => Array.from(image.readPixels(x, y, {
        width: 1, height: 1, colorType: ck.ColorType.RGBA_8888,
        alphaType: ck.AlphaType.Unpremul, colorSpace: ck.ColorSpace.SRGB,
      }))) });
    } finally {
      image.delete();
    }
  } finally {
    view.destroy();
  }
}
await Bun.write(path + "-gradient.json", JSON.stringify({ probes, steps }));

// Match Core's overlappingRow with a negative 20px gap.
const stack = new SceneGraph();
const stackPage = stack.getPages()[0];
const stackRow = stack.createNode("FRAME", stackPage.id, {
  width: 60, height: 40, layoutMode: "HORIZONTAL", itemSpacing: -20,
  itemReverseZIndex: false, fills: [],
});
for (const [x, fill] of [[0, ink(1, 0, 0)], [20, ink(0, 0, 1)]])
  stack.createNode("RECTANGLE", stackRow.id, { x, width: 40, height: 40, fills: [fill] });
await Bun.write(path + "-stack.fig", (await figFormat.writeDocument(stack)).data);

// Lay out the five unclipped fills next to each other for AppKit.
const ramp = new SceneGraph();
const rampPage = ramp.getPages()[0];
for (const [index, fill] of [horizontal, vertical, gradient("GRADIENT_RADIAL", offset),
  gradient("GRADIENT_ANGULAR", [1, 0, 0, 0, 1, 0]), gradient("GRADIENT_DIAMOND", offset)].entries()) {
  ramp.createNode("RECTANGLE", rampPage.id, {
    x: index * 200, y: 0, width: 200, height: 120, fills: [fill],
  });
}
await Bun.write(path + "-ramps.fig", (await figFormat.writeDocument(ramp)).data);

import { createMeshPaint, meshOfPaint, uniformMesh, withMeshPaints } from "@open-pencil/scene-graph/mesh";
const meshes = new SceneGraph();
const meshNode = meshes.createNode("RECTANGLE", meshes.getPages()[0].id, { width: 200, height: 200 });
const meshRamp = flip => uniformMesh(2, 2, column =>
  Boolean(column) !== flip ? ink(1, 1, 1).color : ink(0, 0, 0).color);
const { paint, mesh } = createMeshPaint(meshRamp(false));
meshes.updateNode(meshNode.id, { fills: [paint], pluginData: withMeshPaints(meshNode, [paint], [mesh]) });
const meshData = (await figFormat.writeDocument(meshes)).data;
await Bun.write(path + "-mesh.fig", meshData);
const { graph: savedMesh } = await figFormat.readDocument({ name: "mesh.fig", data: meshData });
const savedNode = savedMesh.getChildren(savedMesh.getPages()[0].id)[0];
const savedPaint = meshOfPaint(savedNode, savedNode.fills[0]);
if (!savedPaint) throw Error("Mesh did not round trip");
const reversedMesh = withMeshPaints(savedNode, savedNode.fills, [{ ...savedPaint, mesh: meshRamp(true) }]);
await Bun.write(path + "-mesh.json", JSON.stringify([reversedMesh, savedNode.pluginData]));

import { patternOf } from "./packages/core/tests/helpers/patterns.ts";
const tiled = new SceneGraph();
const tiledPage = tiled.getPages()[0].id;
const tile = tiled.createNode("FRAME", tiledPage, { x: 160, width: 40, height: 40, fills: [ink(1, 1, 1)] });
tiled.createNode("RECTANGLE", tile.id, { width: 20, height: 40, fills: [ink(1, 0, 0)] });
tiled.createNode("RECTANGLE", tiledPage, { width: 120, height: 80, fills: [patternOf(tile.id)] });
const tiledGroup = tiled.createNode("FRAME", tiledPage, { y: 100, width: 120, height: 80 });
tiled.createNode("RECTANGLE", tiledGroup.id, { width: 120, height: 80, fills: [patternOf(tile.id)] });
await Bun.write(path + "-pattern.fig", (await figFormat.writeDocument(tiled)).data);

import { noise, texture } from "@open-pencil/design-jsx";
for (const profile of ["srgb", "display-p3"]) {
  const grains = new SceneGraph();
  grains.documentColorSpace = profile;
  grains.createNode("RECTANGLE", grains.getPages()[0].id, {
    width: 128, height: 128, fills: [ink(1, 1, 1)],
    effects: [noise({ color: "#000000", noiseSize: 1, density: 0.5 })],
  });
  await Bun.write(path + "-noise-" + profile + ".fig", (await figFormat.writeDocument(grains)).data);
}

// Extract the pinned input colors and Figma measurements without executing test code.
const adjustments = await Bun.file("packages/core/tests/canvas/images/adjustments.test.ts").text();
function adjustmentRows(name) {
  const start = adjustments.indexOf("const " + name + ":");
  if (start < 0) throw Error("Missing adjustment table " + name);
  const table = adjustments.slice(start).match(/= (\[[\s\S]*?\n\])/);
  return JSON.parse(table[1].replace(/([a-z]+):/g, '"$1":'));
}
const photos = new SceneGraph();
const filtered = [];
for (const [palette, cases, count] of [["COLORS", "FIGMA", 15], ["SATURATED", "FIGMA_SATURATED", 4]]) {
  const colors = adjustmentRows(palette);
  const rows = adjustmentRows(cases);
  if (rows.length !== count) throw Error("Missing filters");
  const pixels = Uint8Array.from(colors.flatMap(rgb => [...rgb, 255]));
  const data = encodeImage(ck, { width: colors.length, height: 1, pixels });
  const hash = new Bun.CryptoHasher("sha1").update(data).digest("hex");
  photos.images.set(hash, data);
  for (const [filters, expected] of rows) {
    if (expected.length !== colors.length) throw Error("Incomplete filter reference");
    const y = filtered.length * 4;
    photos.createNode("RECTANGLE", photos.getPages()[0].id, {
      y, width: colors.length, height: 1, fills: [imageFill(hash, { filters })],
    });
    filtered.push({ y, filters, expected });
  }
}
await Bun.write(path + "-filters.fig", (await figFormat.writeDocument(photos)).data);
await Bun.write(path + "-filters.json", JSON.stringify(filtered));

const glassTest = await Bun.file("packages/core/tests/canvas/glass.test.ts").text();
const glassGraph = new SceneGraph();
const glassRows = [];
for (const name of ["refraction", "'light 0°'", "'light 45°'"]) {
  const expected = JSON.parse(glassTest.match(new RegExp(name + ": (\\[[\\d,\\s]+\\])"))[1]);
  const stripes = name === "refraction";
  if (expected.length !== (stripes ? 77 : 45)) throw Error("Incomplete glass reference");
  const left = glassRows.length * 280;
  const frame = glassGraph.createNode("FRAME", glassGraph.getPages()[0].id, {
    x: left, width: 256, height: 256, fills: [],
  });
  const width = stripes ? 16 : 256;
  for (let x = 0; x < 256; x += width) {
    const value = stripes ? Number(x % 32 !== 0) : 128 / 255;
    glassGraph.createNode("RECTANGLE", frame.id, { x, width, height: 256, fills: [ink(value, value, value)] });
  }
  glassGraph.createNode("RECTANGLE", frame.id, {
    x: 28, y: 28, width: 200, height: 200, fills: [],
    effects: [{
      type: "GLASS", radius: 0, spread: 0, offset: { x: 0, y: 0 },
      color: ink(0, 0, 0).color, visible: true, blendMode: "NORMAL", showShadowBehindNode: false,
      glass: { refraction: stripes ? 1 : 0, depth: stripes ? 40 : 30,
        lightAngle: name.includes("45") ? 45 : 0, lightIntensity: stripes ? 0 : 1, dispersion: 0 },
    }],
  });
  glassRows.push({ name, x: left + (stripes ? 24 : 128), y: stripes ? 128 : 26,
    row: stripes, expected, limit: stripes ? 6 : 5, rms: 2 });
}
import { FigmaAPI } from "@open-pencil/core/figma-api";
const blurTest = await Bun.file("packages/core/tests/canvas/blur/progressive.test.ts").text();
const api = new FigmaAPI(glassGraph);
for (const vertical of [true, false]) {
  const frame = api.createFrame();
  frame.resize(256, 256);
  frame.fills = [{ type: "SOLID", color: { r: 1, g: 1, b: 1 } }];
  frame.clipsContent = true;
  const black = api.createRectangle();
  frame.appendChild(black);
  black.resize(vertical ? 128 : 256, vertical ? 256 : 128);
  black.fills = [{ type: "SOLID", color: { r: 0, g: 0, b: 0 } }];
  const pane = api.createRectangle();
  frame.appendChild(pane);
  pane.resize(200, 200);
  pane.x = pane.y = 28;
  pane.fills = [{ type: "SOLID", color: { r: 0.5, g: 0.5, b: 0.5 }, opacity: 0.004 }];
  pane.effects = [{
    type: "BACKGROUND_BLUR", visible: true, blurType: "PROGRESSIVE", radius: 32, startRadius: 0,
    startOffset: vertical ? { x: 0.5, y: 0 } : { x: 0.45, y: 0.5 },
    endOffset: vertical ? { x: 0.5, y: 1 } : { x: 0.55, y: 0.5 },
  }];
  frame.x = vertical ? 0 : 280;
  frame.y = 280;
  for (const at of vertical ? [31, 78, 128, 208] : [120, 128, 136, 160]) {
    const name = (vertical ? "vertical row " : "horizontal column ") + at;
    const expected = JSON.parse(blurTest.match(new RegExp("'" + name + "': (\\[[\\d,\\s]+\\])"))[1]);
    if (expected.length !== 81) throw Error("Incomplete blur reference");
    glassRows.push({ name, x: frame.x + (vertical ? 88 : at), y: frame.y + (vertical ? at : 88),
      row: vertical, expected, limit: 6 });
  }
}
await Bun.write(path + "-glass.fig", (await figFormat.writeDocument(glassGraph)).data);
await Bun.write(path + "-glass.json", JSON.stringify(glassRows));

for (const profile of ["srgb", "display-p3"]) {
  const rough = new SceneGraph();
  rough.documentColorSpace = profile;
  const host = rough.createNode("FRAME", rough.getPages()[0].id, {
    width: 160, height: 160, fills: [ink(1, 1, 1)],
  });
  rough.createNode("RECTANGLE", host.id, {
    x: 20, y: 20, width: 120, height: 120, fills: [ink(0, 0, 1)],
    effects: [texture({ noiseSize: 2, radius: 4, clipToShape: false })],
  });
  await Bun.write(path + "-texture-" + profile + ".fig", (await figFormat.writeDocument(rough)).data);
}

// Core's poster-only video cases. No playable clip or network resource.
const posters = new SceneGraph();
const posterPixels = new Uint8Array(40 * 20 * 4);
for (let i = 0; i < 40 * 20; i++)
  posterPixels.set(i % 40 < 25 ? [0, 255, 0, 255] : [0, 0, 255, 255], 4 * i);
const posterBytes = encodeImage(ck, { width: 40, height: 20, pixels: posterPixels });
const posterHash = new Bun.CryptoHasher("sha1").update(posterBytes).digest("hex");
posters.images.set(posterHash, posterBytes);

// Keep the PNG out of the input ZIP. Otherwise a patched save can
// reuse its existing member without writing either in-memory copy.
const legacyPhotos = new SceneGraph();
for (const index of [0, 1]) {
  legacyPhotos.createNode("RECTANGLE", legacyPhotos.getPages()[0].id, {
    name: "Photo " + index, x: index * 40, width: 40, height: 40, fills: [ink(0, 0, 0)],
  });
}
await Bun.write(path + "-photos.png", posterBytes);
await Bun.write(path + "-photos.fig", (await figFormat.writeDocument(legacyPhotos)).data);

const video = { ...imageFill(posterHash), type: "VIDEO", videoHash: "a".repeat(40) };
const rightHalf = { m00: 0.5, m01: 0, m02: 0.5, m10: 0, m11: 1, m12: 0 };
for (const [index, paint] of [
  { fills: [video] },
  { fills: [{ ...video, imageScaleMode: "FIT" }] },
  { fills: [{ ...video, imageScaleMode: "CROP", imageTransform: rightHalf }] },
  { strokes: [{ ...video, weight: 4, align: "INSIDE" }], strokeWeight: 4, strokeAlign: "INSIDE" },
].entries()) {
  const frame = posters.createNode("FRAME", posters.getPages()[0].id, {
    x: index * 40, width: 20, height: 20, fills: [],
  });
  posters.createNode("RECTANGLE", frame.id, { width: 20, height: 20, fills: [ink(1, 0, 0)] });
  posters.createNode("RECTANGLE", frame.id, { width: 20, height: 20, fills: [], ...paint });
}
await Bun.write(path + "-posters.fig", (await figFormat.writeDocument(posters)).data);

// Figma stores the shader program separately. Keep the reference without drawing a substitute.
const customGraph = new SceneGraph();
const customPage = customGraph.getPages()[0].id;
const shader = { ...ink(0, 0, 0), type: "CUSTOM", opacity: 0.5,
  customEffectAssetRef: { key: "abc", version: "v1" } };
customGraph.createNode("RECTANGLE", customPage, { width: 20, height: 4, fills: [ink(1, 0, 0)] });
for (const [index, paint] of [
  { fills: [ink(0.2, 0.6, 0.4), shader] },
  { fills: [shader] },
  { strokes: [{ ...shader, opacity: 1, weight: 4, align: "INSIDE" }], strokeWeight: 4, strokeAlign: "INSIDE" },
].entries()) {
  customGraph.createNode("RECTANGLE", customPage, { x: index * 8, width: 4, height: 4, fills: [], ...paint });
}
await Bun.write(path + "-custom.fig", (await figFormat.writeDocument(customGraph)).data);

// The CPU export path should not bake screen grain into a reusable layer.
const glowGraph = new SceneGraph();
const glowGround = 30 / 255;
const glowFrame = glowGraph.createNode("FRAME", glowGraph.getPages()[0].id, {
  width: 400, height: 400, fills: [ink(glowGround, glowGround, glowGround)],
});
const glowEffect = (radius, a) => ({
  type: "DROP_SHADOW", radius, spread: 0, offset: { x: 0, y: 0 },
  color: { r: 1, g: 0.75, b: 0.56, a }, visible: true, blendMode: "NORMAL", showShadowBehindNode: true,
});
async function writeTextShadows() {
  const sentence = "A longer sentence that wraps many times in a narrow box";
  const cases = [
    ["drop-wrap", "DROP_SHADOW", sentence],
    ["inner-wrap", "INNER_SHADOW", sentence],
    ["large-lines", "DROP_SHADOW", "Hi\nTwo\nThree\nFour", 36],
    ["short-lines", "DROP_SHADOW", "One\nTwo\nThree\nFour"],
  ];
  const width = 104, height = 400;
  const specs = [];
  for (const [name, type, text, firstSize] of cases) {
    const graph = new SceneGraph();
    const page = graph.getPages()[0].id;
    const styleRuns = firstSize ? [{ start: 0, length: 1, style: { fontSize: firstSize } }] : [];
    const label = graph.createNode("TEXT", page, { name, text: "Hi", x: 20, y: 20, width: 60, height: 24,
      textAutoResize: "NONE", fontFamily: "Inter", fontSize: 16, styleRuns, fills: [ink(0, 0, 0)],
      effects: [{ ...glowEffect(4, 1), type, offset: { x: 1, y: 3 } }] });
    const file = (await figFormat.writeDocument(graph)).data;
    await Bun.write(path + "-" + name + ".fig", file);
    const { graph: saved } = await figFormat.readDocument({ name: name + ".fig", data: file });
    const pageId = saved.getPages()[0].id, node = saved.getChildren(pageId)[0];
    const render = () => withHeadlessExport(async (renderer, ck) => {
      await renderer.prepareForExport(saved, pageId, [node.id]);
      const size = renderer.measureTextNode(node, node.width);
      if (!size || size.height + node.y + 20 >= height) throw Error("Shadow reference measurement: " + name);
      saved.updateNode(node.id, { derivedTextHeight: size.height });
      return renderToBytes(ck, renderer, { graph: saved, pageId, width, height,
        setup: canvas => canvas.clear(ck.TRANSPARENT) }, { format: "PNG", quality: 100, trimTransparent: false });
    });
    await Bun.write(path + "-" + name + "-original.png", await render());
    saved.updateNode(node.id, { text, styleRuns, derivedTextGlyphs: null });
    await Bun.write(path + "-" + name + "-edited.png", await render());
    specs.push({ name, text, change: { start: firstSize ? 2 : 0, end: label.text.length, text: firstSize ? text.slice(2) : text },
      width, height, x: label.x, y: label.y });
  }
  await Bun.write(path + "-text-shadows.json", JSON.stringify(specs));
}
glowGraph.createNode("RECTANGLE", glowFrame.id, {
  x: 100, y: 30, width: 200, height: 20, fills: [ink(1, 1, 1)],
  effects: [glowEffect(16, 0.16), glowEffect(8, 0.1), glowEffect(4, 0.08)],
});
glowGraph.createNode("RECTANGLE", glowFrame.id, {
  x: 50, y: 140, width: 300, height: 40, fills: [{
    ...ink(1, 1, 1), type: "GRADIENT_LINEAR", gradientTransform: horizontal.gradientTransform,
    gradientStops: [0.1, 0].map((a, position) => ({ position, color: { r: 1, g: 1, b: 1, a } })),
  }],
});
glowGraph.createNode("ELLIPSE", glowFrame.id, {
  x: 100, y: 180, width: 200, height: 200,
  arcData: { startingAngle: 0, endingAngle: Math.PI, innerRadius: 0 },
  fills: [ink(1, 1, 1)], effects: [glowEffect(16, 0.16)],
});
await Bun.write(path + "-grain.fig", (await figFormat.writeDocument(glowGraph)).data);

import { createWideGamutScene, createP3RenderingScene } from "./tests/helpers/canvas/color-space/scene.ts";

async function p3Frame(name, build, points) {
  const graph = new SceneGraph();
  graph.documentColorSpace = "display-p3";
  const { frameId } = build(graph, graph.getPages()[0].id);
  // The paint comparison is font-independent. Text coverage belongs to LLP 0206.
  for (const child of graph.getChildren(frameId))
    if (child.type === "TEXT") graph.deleteNode(child.id);
  const { width, height } = graph.getNode(frameId);
  const data = (await figFormat.writeDocument(graph)).data;
  await Bun.write(path + "-" + name + ".fig", data);
  const { graph: saved } = await figFormat.readDocument({ name: name + ".fig", data });
  if (saved.documentColorSpace !== "display-p3") throw Error("Lost P3 profile");
  // Blend in the document profile before reading back to the sRGB preview.
  const buffer = ck.Malloc(Uint8Array, width * height * 4);
  try {
    const view = new SkiaRenderer(ck, ck.MakeRasterDirectSurface({
      width, height, colorType: ck.ColorType.RGBA_8888,
      alphaType: ck.AlphaType.Premul, colorSpace: ck.ColorSpace.DISPLAY_P3,
    }, buffer, width * 4));
    try {
      view.renderSceneToCanvas(view.surface.getCanvas(), saved, saved.getPages()[0].id);
      view.surface.flush();
      const image = view.surface.makeImageSnapshot();
      try {
        const samples = points.map(([x, y]) => ({ x, y, rgba: Array.from(image.readPixels(x, y, {
          width: 1, height: 1, colorType: ck.ColorType.RGBA_8888,
          alphaType: ck.AlphaType.Unpremul, colorSpace: ck.ColorSpace.SRGB,
        })) }));
        await Bun.write(path + "-" + name + ".json", JSON.stringify(samples));
        return samples;
      } finally {
        image.delete();
      }
    } finally {
      view.destroy();
    }
  } finally {
    ck.Free(buffer);
  }
}

// Multiply leaves pure red unchanged. Sample its sliver over green.
await p3Frame("wide", createWideGamutScene, [
  [146, 66], [100, 250], [200, 100], [200, 250], [300, 100],
  [300, 250], [435, 100], [435, 250], [505, 100], [505, 250],
]);
await p3Frame("muted", createP3RenderingScene, [
  ...Array.from({ length: 6 }, (_, i) => [60 + 80 * i, 250]),
  ...[50, 120, 190].flatMap(x => [[x, 140], [x, 103], [x, 185]]),
]);

const outlined = new SceneGraph();
outlined.createNode("RECTANGLE", outlined.getPages()[0].id, {
  x: -200, y: 50, width: 100, height: 80, fills: [ink(1, 0, 0)],
  strokeWeight: 10, strokeAlign: "OUTSIDE",
  strokes: [{ ...ink(0, 0, 1), weight: 10, align: "OUTSIDE" }],
});
await Bun.write(path + "-outlined.fig", (await figFormat.writeDocument(outlined)).data);

// Recreate the six muted swatches as separate page roots.
const separate = new SceneGraph();
separate.documentColorSpace = "display-p3";
const sheet = separate.getPages()[0].id;
separate.createNode("RECTANGLE", sheet, {
  width: 1440, height: 240, fills: [ink(0.3, 0.6, 0.7)],
});
for (const [i, blendMode] of ["MULTIPLY", "SCREEN", "OVERLAY", "COLOR_DODGE", "HUE", "LUMINOSITY"].entries()) {
  separate.createNode("RECTANGLE", sheet, {
    x: 60 + 240 * i, y: 60, width: 120, height: 120, blendMode, fills: [ink(0.8, 0.4, 0.3)],
  });
}
await Bun.write(path + "-separate.fig", (await figFormat.writeDocument(separate)).data);

const roundedPage = new SceneGraph();
roundedPage.documentColorSpace = "display-p3";
const roundedSheet = roundedPage.getPages()[0];
setPageBackgrounds(roundedPage, roundedSheet, [ink(0.7, 0.3, 0.4)]);
roundedPage.createNode("RECTANGLE", roundedSheet.id, {
  width: 640, height: 640, cornerRadius: 320, blendMode: "SCREEN",
  fills: [{ ...ink(0, 0, 1), opacity: 0.5 }],
});
await Bun.write(path + "-rounded-page.fig", (await figFormat.writeDocument(roundedPage)).data);
// Blue at half coverage screens 0.4 to 0.7 in P3.
const screened = toExtendedSRGB({ r: 0.7, g: 0.3, b: 0.7, a: 1 }, "display-p3");
await Bun.write(path + "-rounded-page.json", JSON.stringify(
  [screened.r, screened.g, screened.b].map(v => Math.round(255 * v))));

// Use the same saved profile and layer opacity inside a single Core group
// and across separate page roots in the host.
function createBlendStrips(scene, id) {
  const frame = scene.createNode("FRAME", id, {
    width: 850, height: 180, fills: [],
  });
  scene.createNode("RECTANGLE", frame.id, {
    width: 850, height: 180, fills: [ink(0.87, 0.43, 0.19)],
  });
  for (const [i, blendMode] of modes.entries()) {
    scene.createNode("RECTANGLE", frame.id, {
      x: i * 50 + 4, y: 20, width: 42, height: 140,
      opacity: 0.7, blendMode,
      fills: [blendMode === "HUE" || blendMode === "COLOR" ? ink(0.48, 0.42, 0.59) : ink(0.33, 0.21, 0.92)],
    });
  }
  return { frameId: frame.id };
}
const stripSamples = await p3Frame("p3-strips", createBlendStrips, modes.map((_, i) => [i * 50 + 25, 80]));
// Saturated violet clips both modes to the same blue. Keep the comparison discriminating.
const hue = stripSamples[modes.indexOf("HUE")].rgba;
const color = stripSamples[modes.indexOf("COLOR")].rgba;
if (!hue.slice(0, 3).some((v, i) => Math.abs(v - color[i]) >= 20))
  throw Error("P3 Hue and Color samples are too close");
async function writePageLayers(name, build) {
  const scene = new SceneGraph();
  scene.documentColorSpace = "display-p3";
  const page = scene.getPages()[0].id;
  const { frameId } = build(scene, page);
  for (const child of [...scene.getChildren(frameId)]) scene.reparentNode(child.id, page);
  scene.deleteNode(frameId);
  await Bun.write(path + "-" + name + ".fig", (await figFormat.writeDocument(scene)).data);
}
await writePageLayers("p3-layers", createBlendStrips);

// With only Normal layers no other blend mode can select the wide-gamut path.
function normalPair(scene, id) {
  setPageBackgrounds(scene, scene.getNode(id), [{ type: "SOLID", color: { r: 1, g: 0, b: 0, a: 1 },
    opacity: 1, visible: true }]);
  const frame = scene.createNode("FRAME", id, { width: 850, height: 180, fills: [] });
  scene.createNode("RECTANGLE", frame.id, {
    width: 550, height: 180, fills: [ink(1, 0, 0)],
  });
  scene.createNode("RECTANGLE", frame.id, {
    x: 200, y: 20, width: 650, height: 140, opacity: 0.5, blendMode: "NORMAL", fills: [ink(0.2, 0.7, 0.7)],
  });
  return { frameId: frame.id };
}
await p3Frame("p3-pair", normalPair, [[100, 80], [425, 80]]);
await writePageLayers("p3-normal", normalPair);

// Exactly enough visible layers to enter the tile cache at unit scale.
const cycles = new SceneGraph();
const cyclePage = cycles.getPages()[0].id;
for (let i = 0; i < 64; i++) cycles.createNode("RECTANGLE", cyclePage, {
  x: (i % 8) * 80, y: Math.floor(i / 8) * 80, width: 64, height: 64,
  fills: [ink(1, 0, 0)],
});
await Bun.write(path + "-cycles.fig", (await figFormat.writeDocument(cycles)).data);

// The stored frame replaces the original red layer. Its twin has no frame.
import { createShaderEffect, createShaderPaint, withShaderPaints } from "@open-pencil/scene-graph/shaders";
const importedStack = ["WaveDistortion", "Twirl"].map(type => createShaderEffect({ components: [{ type }] }));
const importedEffects = [...undoCard.effects, ...importedStack.map(({ effect }) => effect)];
effectUndo.images.set(importedStack[1].shader.image, posterBytes);
effectUndo.updateNode(undoCard.id, { effects: importedEffects,
  pluginData: withShaderPaints(undoCard, undoCard.fills, importedStack.map(({ shader }) => shader), importedEffects) });
await Bun.write(path + "-effect-poster-undo.fig", (await figFormat.writeDocument(effectUndo)).data);

const hiddenShader = createShaderEffect({ components: [{ type: "WaveDistortion" }, { type: "Twirl" }] });
const hiddenEffects = [undoCard.effects[0], { ...hiddenShader.effect, visible: false }];
effectUndo.images.set(hiddenShader.shader.image, posterBytes);
effectUndo.updateNode(undoCard.id, { effects: hiddenEffects,
  pluginData: withShaderPaints(undoCard, undoCard.fills, [hiddenShader.shader], hiddenEffects) });
await Bun.write(path + "-effect-hidden-split.fig", (await figFormat.writeDocument(effectUndo)).data);

const shaders = new SceneGraph();
const shaderFrame = shaders.createNode("FRAME", shaders.getPages()[0].id, {
  width: 100, height: 20, fills: [],
});
for (const x of [0, 60]) {
  const { effect, shader } = createShaderEffect({ components: [{ type: "WaveDistortion" }] });
  if (!x) shaders.images.set(shader.image, posterBytes);
  const node = shaders.createNode("RECTANGLE", shaderFrame.id, {
    name: "Card", x, width: 40, height: 20, fills: [ink(1, 0, 0)], effects: [effect],
  });
  shaders.updateNode(node.id, { pluginData: withShaderPaints(node, [], [shader], [effect]) });
}
await Bun.write(path + "-shader.fig", (await figFormat.writeDocument(shaders)).data);

const wave = new SceneGraph();
wave.images.set(posterHash, posterBytes);
const distortion = createShaderEffect({ components: [{ type: "WaveDistortion" }] });
const waveCard = wave.createNode("RECTANGLE", wave.getPages()[0].id, {
  name: "Wave", width: 400, height: 200, fills: [imageFill(posterHash)], effects: [distortion.effect],
});
wave.updateNode(waveCard.id, { pluginData: withShaderPaints(waveCard, waveCard.fills, [distortion.shader], waveCard.effects) });
await Bun.write(path + "-wave.fig", (await figFormat.writeDocument(wave)).data);

const waves = new SceneGraph();
waves.createNode("RECTANGLE", waves.getPages()[0].id, {
  width: 40, height: 20, fills: [ink(1, 1, 1)],
});
for (const mixed of [false, true]) {
  const page = waves.addPage(mixed ? "Mixed" : "Wave");
  for (const [index, type] of (mixed ? ["WaveDistortion", "Ascii"] : ["WaveDistortion"]).entries()) {
    const { effect, shader } = createShaderEffect({ components: [{ type }] });
    waves.images.set(shader.image, posterBytes);
    const node = waves.createNode("RECTANGLE", page.id, {
      name: type, x: 60 * index, width: 40, height: 20, fills: [ink(1, 0, 0)], effects: [effect],
    });
    waves.updateNode(node.id, { pluginData: withShaderPaints(node, [], [shader], [effect]) });
  }
}
await Bun.write(path + "-wave-pages.fig", (await figFormat.writeDocument(waves)).data);

const replacement = posterPixels.slice();
for (let i = 0; i < replacement.length; i += 4) replacement[i] = 255;
await Bun.write(path + "-next.png", encodeImage(ck, { width: 40, height: 20, pixels: replacement }));

const aurora = new SceneGraph();
const white = aurora.createNode("FRAME", aurora.getPages()[0].id, {
  width: 40, height: 20, fills: [ink(1, 1, 1)],
});
const glow = createShaderPaint({ components: [{ type: "Aurora" }] });
aurora.images.set(glow.shader.image, posterBytes);
const sky = aurora.createNode("RECTANGLE", white.id, {
  width: 40, height: 20, fills: [glow.paint],
});
aurora.updateNode(sky.id, { pluginData: withShaderPaints(sky, sky.fills, [glow.shader]) });
await Bun.write(path + "-stale.fig", (await figFormat.writeDocument(aurora)).data);
import { stillContentKey } from "@open-pencil/scene-graph/paints";
glow.shader.frame = { width: 40, height: 20, preset: stillContentKey(glow.shader.preset) };
aurora.updateNode(sky.id, { pluginData: withShaderPaints(sky, sky.fills, [glow.shader]) });
await Bun.write(path + "-aurora.fig", (await figFormat.writeDocument(aurora)).data);

const secondSky = aurora.addPage("Aurora");
const secondWhite = aurora.createNode("FRAME", secondSky.id, {
  width: 40, height: 20, fills: [ink(1, 1, 1)],
});
const stale = createShaderPaint(glow.shader.preset);
aurora.images.set(stale.shader.image, posterBytes);
const nextSky = aurora.createNode("RECTANGLE", secondWhite.id, {
  width: 40, height: 20, fills: [stale.paint],
});
aurora.updateNode(nextSky.id, { pluginData: withShaderPaints(nextSky, nextSky.fills, [stale.shader]) });
await Bun.write(path + "-aurora-pages.fig", (await figFormat.writeDocument(aurora)).data);

const shared = new SceneGraph();
const activeAurora = createShaderPaint(glow.shader.preset);
shared.images.set(activeAurora.shader.image, posterBytes);
const activeCard = shared.createNode("RECTANGLE", shared.getPages()[0].id, {
  width: 40, height: 20, fills: [activeAurora.paint],
});
shared.updateNode(activeCard.id, { pluginData: withShaderPaints(activeCard, activeCard.fills, [activeAurora.shader]) });
shared.images.set(posterHash, posterBytes);
shared.createNode("RECTANGLE", shared.addPage("Photo").id, {
  width: 40, height: 20, fills: [imageFill(posterHash)],
});
const twin = createShaderPaint(glow.shader.preset);
shared.images.set(twin.shader.image, posterBytes);
const twinCard = shared.createNode("RECTANGLE", shared.addPage("Twin").id, {
  width: 40, height: 20, fills: [twin.paint],
});
shared.updateNode(twinCard.id, { pluginData: withShaderPaints(twinCard, twinCard.fills, [twin.shader]) });
await Bun.write(path + "-shared.fig", (await figFormat.writeDocument(shared)).data);

// One page draws shaders between two plain photos. In "mix" the saved frame of
// each shader is the photo's own bytes, so the FIG stores one image. In "apart"
// each has its own. Both must look alike. The bent photo has no saved frame.
for (const name of ["mix", "apart"]) {
  const scene = new SceneGraph(), scenePage = scene.getPages()[0].id;
  scene.images.set(posterHash, posterBytes);
  let place = 0;
  const add = (label, fills, effects = []) => scene.createNode("RECTANGLE", scenePage,
    { name: label, x: 60 * place++, width: 40, height: 20, fills, effects });
  const poster = image => {
    const pixels = posterPixels.slice();
    if (name === "apart") pixels[0] = place;
    scene.images.set(image, encodeImage(ck, { width: 40, height: 20, pixels }));
  };
  add("Photo", [imageFill(posterHash)]);
  for (const type of ["Aurora", "Swirl", "Aurora"]) {
    const { paint, shader } = createShaderPaint({ components: [{ type }] });
    poster(shader.image);
    const card = add(type, [paint]);
    scene.updateNode(card.id, { pluginData: withShaderPaints(card, [paint], [shader]) });
  }
  for (const [label, fill] of [["Wave", ink(1, 0, 0)], ["Bent photo", imageFill(posterHash)]]) {
    const { effect, shader } = createShaderEffect({ components: [{ type: "WaveDistortion" }] });
    const card = add(label, [fill], [effect]);
    if (label === "Wave") poster(shader.image);
    scene.updateNode(card.id, { pluginData: withShaderPaints(card, card.fills, [shader], [effect]) });
  }
  add("Last photo", [imageFill(posterHash)]);
  await Bun.write(path + "-" + name + ".fig", (await figFormat.writeDocument(scene)).data);
}

// Equal distorted layers draw equal frames. The first page has no saved frames.
// Those on the second share bytes, so reading it already leaves an extra layer.
const twins = new SceneGraph();
for (const saved of [false, true]) {
  const page = saved ? twins.addPage("Saved") : twins.getPages()[0];
  for (const [i, opacity] of [1, 0.5, 0.25].entries()) {
    const { effect, shader } = createShaderEffect({ components: [{ type: "WaveDistortion" }] });
    if (saved) twins.images.set(shader.image, posterBytes);
    const card = twins.createNode("RECTANGLE", page.id, { name: "Twin " + i, x: 60 * i, width: 40, height: 20,
      opacity, fills: [ink(1, 0, 0)], effects: [effect] });
    twins.updateNode(card.id, { pluginData: withShaderPaints(card, [], [shader], [effect]) });
  }
}
// Saving must leave a component and its instance alone.
const parts = twins.createNode("FRAME", twins.addPage("Parts").id, {
  name: "Parts", width: 160, height: 20, fills: [ink(1, 1, 1)] });
const { effect: partEffect, shader: partShader } = createShaderEffect({ components: [{ type: "WaveDistortion" }] });
twins.images.set(partShader.image, posterBytes);
const part = twins.createNode("COMPONENT", parts.id, { name: "Part", width: 40, height: 20,
  fills: [ink(1, 0, 0)], effects: [partEffect] });
twins.updateNode(part.id, { pluginData: withShaderPaints(part, [], [partShader], [partEffect]) });
twins.createInstance(part.id, parts.id, { x: 60 });
await Bun.write(path + "-twins.fig", (await figFormat.writeDocument(twins)).data);

// Start without an instance: writing one with Core would already lose its effect.
const symbolGraph = new SceneGraph();
symbolGraph.images.set(partShader.image, posterBytes);
symbolGraph.createNode("COMPONENT", symbolGraph.getPages()[0].id, {
  name: "Wave component", width: 40, height: 20, fills: part.fills,
  effects: part.effects, pluginData: part.pluginData,
});
await Bun.write(path + "-symbol.fig", (await figFormat.writeDocument(symbolGraph)).data);

// A distorted Aurora, the same Aurora alone, and a distorted white layer.
// The first saved frame is the poster, for hosts that cannot draw it.
const layered = new SceneGraph(), layeredPage = layered.getPages()[0].id;
for (const [i, [type, bend]] of [["Aurora", true], ["Aurora", false], [null, true]].entries()) {
  const fill = type ? createShaderPaint({ components: [{ type }] }) : { paint: ink(1, 1, 1) };
  const wave = bend ? createShaderEffect({ components: [{ type: "WaveDistortion" }] }) : {};
  const entries = [fill.shader, wave.shader].filter(Boolean), effects = wave.effect ? [wave.effect] : [];
  if (fill.shader) layered.images.set(fill.shader.image, posterBytes);
  const card = layered.createNode("RECTANGLE", layeredPage, { name: (type ?? "White") + (bend ? " bent" : ""),
    x: 60 * i, width: 40, height: 20, fills: [fill.paint], effects });
  layered.updateNode(card.id, { pluginData: withShaderPaints(card, card.fills, entries, effects) });
}
// This Aurora has custom settings the port cannot draw and no picture. The wave
// frame saved for another size must stay instead of a distorted blank.
const custom = createShaderPaint({ components: [{ type: "Aurora", props: { opacity: 0.5 } }] });
const kept = createShaderEffect({ components: [{ type: "WaveDistortion" }] });
kept.shader.frame = { width: 30, height: 20, preset: stillContentKey(kept.shader.preset) };
layered.images.set(kept.shader.image, posterBytes);
const keptCard = layered.createNode("RECTANGLE", layered.addPage("Kept").id, { name: "Kept",
  width: 40, height: 20, fills: [custom.paint], effects: [kept.effect] });
layered.updateNode(keptCard.id, { pluginData: withShaderPaints(keptCard, [custom.paint], [custom.shader, kept.shader], [kept.effect]) });

// After import this photo and its effect's saved frame share one image.
const vague = createShaderEffect({ components: [{ type: "WaveDistortion" }] });
const vaguePage = layered.addPage("Photo");
layered.images.set(posterHash, posterBytes);
layered.images.set(vague.shader.image, posterBytes);
const vagueCard = layered.createNode("RECTANGLE", vaguePage.id, { name: "Photo",
  width: 40, height: 20, fills: [imageFill(posterHash)], effects: [vague.effect] });
layered.updateNode(vagueCard.id, { pluginData: withShaderPaints(vagueCard, vagueCard.fills, [vague.shader], [vague.effect]) });
await Bun.write(path + "-layered.fig", (await figFormat.writeDocument(layered)).data);

// The reader expands a component's frame into its instance before restoring effects.
const nestedWave = new SceneGraph(), wavePage = nestedWave.getPages()[0];
nestedWave.images.set(partShader.image, posterBytes);
const waveComponent = nestedWave.createNode("COMPONENT", wavePage.id, { width: 40, height: 20 });
nestedWave.createNode("RECTANGLE", waveComponent.id, {
  name: "Wave", width: 40, height: 20, fills: part.fills, opacity: 0.5,
  effects: part.effects, pluginData: part.pluginData,
});
nestedWave.createInstance(waveComponent.id, wavePage.id, { x: 60 });
nestedWave.createInstance(waveComponent.id, nestedWave.addPage("Other").id, { x: 60 });
await Bun.write(path + "-nested-wave.fig", (await figFormat.writeDocument(nestedWave)).data);

// The same photo through one wave, two waves, and one of two waves.
const stacked = new SceneGraph(), waveOnly = { components: [{ type: "WaveDistortion" }] };
stacked.images.set(posterHash, posterBytes);
const stackCard = (page, name, x, effects, more = {}) => {
  const card = stacked.createNode("RECTANGLE", page, { name, x, width: 40, height: 20,
    fills: [imageFill(posterHash)], effects: effects.map(item => item.effect), ...more });
  stacked.updateNode(card.id, { pluginData: withShaderPaints(card, card.fills,
    effects.map(item => item.shader), card.effects) });
};
const waveOf = (preset = waveOnly) => createShaderEffect(preset);
const hidden = waveOf();
hidden.effect.visible = false;
const stackedPage = stacked.getPages()[0].id;
stackCard(stackedPage, "Once", 0, [waveOf()]);
stackCard(stackedPage, "Twice", 60, [waveOf(), waveOf()]);
stackCard(stackedPage, "One hidden", 120, [waveOf(), hidden]);
// The port cannot draw the first effect here, so the saved frame must stay.
const twirl = waveOf({ components: [{ type: "Ascii" }] }), over = waveOf();
stacked.images.set(over.shader.image, posterBytes);
stackCard(stacked.addPage("Kept").id, "Kept", 0, [twirl, over], { fills: [ink(1, 0, 0)] });
// These two effects share a picture, so after import both read as waves.
const pair = [waveOf({ components: [{ type: "Ascii" }] }), waveOf()];
for (const { shader } of pair) stacked.images.set(shader.image, posterBytes);
stackCard(stacked.addPage("Shared").id, "Shared", 0, pair, { fills: [ink(1, 0, 0)] });
// The first effect of one layer has the same picture as another layer's frame.
// Core draws saved frames again on every page but the first, so use that one.
const older = waveOf(), other = waveOf();
other.shader.frame = { width: 40, height: 20, preset: stillContentKey(waveOnly) };
const olderBytes = encodeImage(ck, twoColourImage(32));
for (const { shader } of [older, other]) stacked.images.set(shader.image, olderBytes);
stackCard(stackedPage, "Two waves", 180, [older, waveOf()], { fills: [ink(1, 0, 0)] });
stackCard(stackedPage, "Copy", 240, [other], { fills: [ink(1, 0, 0)], opacity: 0.5 });
// Reading two equal frames leaves one stand-in behind as a layer. The first
// effects of the stacked copies have its picture too.
const leftPage = stacked.addPage("Left over").id, leftBytes = encodeImage(ck, twoColourImage(16));
for (const [i, opacity] of [0.8, 1, 0.6, 0.4].entries()) {
  const base = waveOf();
  stacked.images.set(base.shader.image, leftBytes);
  stackCard(leftPage, "Copy " + i, 60 * i, i < 2 ? [base] : [base, waveOf()], { fills: [ink(1, 0, 0)], opacity });
}
await Bun.write(path + "-stacked.fig", (await figFormat.writeDocument(stacked)).data);

// Waves on layers with strokes, shadows and more than one fill. Each plain copy
// beside a distorted layer shows what stays outside the shader.
const around = new SceneGraph(), aroundPage = around.getPages()[0].id;
const soft = (type, y) => ({ type, radius: 4, spread: 0, offset: { x: 0, y },
  color: { r: 0, g: 0, b: 0, a: 1 }, visible: true });
const borderAurora = createShaderPaint({ components: [{ type: "Aurora" }] });
around.images.set(posterHash, posterBytes);
const border = paint => ({ ...paint, weight: 6, align: "INSIDE", cap: "NONE", join: "MITER", dashPattern: [] });
for (const [i, [name, fills, strokes, effects, shaders]] of [
  ["Stroke", [ink(1, 1, 1)], [border(ink(1, 0, 0))], [], []],
  ["Shadow", [imageFill(posterHash)], [], [soft("DROP_SHADOW", 6), soft("INNER_SHADOW", 3)], []],
  ["Tinted", [imageFill(posterHash), { ...ink(1, 0, 0), opacity: 0.5 }], [], [], []],
  ["Shader stroke", [ink(1, 1, 1)], [border(borderAurora.paint)], [], [borderAurora.shader]],
].entries()) {
  for (const bent of [true, false]) {
    const { effect, shader } = waveOf();
    const card = around.createNode("RECTANGLE", aroundPage, { name: name + (bent ? " bent" : ""),
      x: 60 * i, y: bent ? 0 : 50, width: 40, height: 20, fills, strokes,
      effects: bent ? [effects, effect].flat() : effects });
    around.updateNode(card.id, { pluginData: withShaderPaints(card, [...card.fills, ...card.strokes],
      bent ? [...shaders, shader] : shaders, card.effects) });
  }
}
await Bun.write(path + "-around.fig", (await figFormat.writeDocument(around)).data);

{
  const doc = new SceneGraph(), { effect, shader } = waveOf();
  const sticky = createSticky(doc, doc.getPages()[0].id, { text: "Note" });
  await Bun.write(path + "-plain-sticky.fig", (await figFormat.writeDocument(doc)).data);
  const effects = [...sticky.effects, effect];
  doc.images.set(shader.image, posterBytes);
  doc.updateNode(sticky.id, { effects, pluginData: withShaderPaints(sticky, [], [shader], effects) });
  await Bun.write(path + "-standin-sticky.fig", (await figFormat.writeDocument(doc)).data);
}

for (const kind of ["hidden", "tall", "rotated", "unfilled"]) {
  const doc = new SceneGraph(), page = doc.getPages()[0].id;
  if (kind === "hidden") doc.createNode("RECTANGLE", page, { width: 240, height: 240, fills: [ink(1, 0, 0)] });
  const sticky = createSticky(doc, page, { text: kind === "tall" ? "Line\n".repeat(25) : "Note" },
    { visible: kind !== "hidden", rotation: kind === "rotated" ? 45 : 0 });
  if (kind === "unfilled") doc.updateNode(sticky.id, { fills: [] });
  await Bun.write(path + "-" + kind + "-sticky.fig", (await figFormat.writeDocument(doc)).data);
}

{
  const doc = new SceneGraph(), page = doc.getPages()[0].id;
  doc.createNode("RECTANGLE", page, { name: "Behind", width: 320, height: 300, fills: [ink(1, 0, 0)] });
  createSticky(doc, page, { text: "Note" }, { x: 35, y: 30 });
  const saved = await figFormat.writeDocument(doc);
  const parsed = parseFigBuffer(saved.data.slice().buffer);
  const note = parsed.nodeChanges.find(record => record.type === "STICKY");
  Object.assign(note, { strokeWeight: 24, strokeAlign: "OUTSIDE", strokePaints: [ink(0, 0, 1)] });
  await initCodec();
  const data = writeFigArchive({
    schemaDeflated: parsed.figSchemaDeflated, thumbnailPNG: parsed.thumbnailPNG, metaJSON: parsed.metaJSON,
    figKiwiVersion: parsed.figKiwiVersion, kind: parsed.kind, compress: deflateSync,
    kiwiData: getCompiledSchema().encodeMessage({
      type: "NODE_CHANGES", sessionID: 0, ackID: 0, nodeChanges: parsed.nodeChanges,
      blobs: parsed.blobs.map(bytes => ({ bytes })),
    }),
  });
  const name = "stroked-sticky.fig";
  const { graph } = await figFormat.readDocument({ name, data });
  if (!graph.getChildren(graph.getPages()[0].id).some(n => n.type === "STICKY" &&
    n.strokes.some(s => s.align === "OUTSIDE" && s.weight === 24))) throw Error("Missing saved sticky stroke");
  for (const [x, target] of [[22, "Behind"], [32, "Sticky"], [40, "Sticky"]]) {
    const hit = graph.hitTestSelectable(x, 100, graph.getPages()[0].id, new Set(), { pad: 3.5 });
    if (hit?.name !== target) throw Error("Reference sticky hit at " + x + ": " + hit?.name);
  }
  await Bun.write(path + "-" + name, data);
}

// Compare a plain alias with expressions in the default and Dim modes.
{
  const doc = new SceneGraph(), tokens = doc.createCollection("Opacity");
  const dim = doc.createMode(tokens.id, "Dim");
  const fade = doc.createVariable("Fade", "FLOAT", tokens.id, 80);
  fade.valuesByMode[dim] = 50;
  for (const [index, [name, opacity]] of [
    ["Percent", 0.01], ["Half", 0.005], ["Default", 0.005], ["High", 1], ["Low", -0.01],
  ].entries()) {
    const card = doc.createNode("RECTANGLE", doc.getPages()[0].id, {
      name, x: index * 50, width: 40, height: 40, fills: [ink(1, 0, 0)],
      variableModes: name === "Default" ? {} : { [tokens.id]: dim },
    });
    doc.bindVariable(card.id, "opacity", fade.id);
    doc.updateNode(card.id, { variableBindingScales: { opacity } });
  }
  await Bun.write(path + "-opacity-scale.fig", (await figFormat.writeDocument(doc)).data);
}

// A Figma reader sees the saved image in a locked rectangle just
// above the original layer. OpenPencil restores the effect on import.
for (const kind of ["plain", "glass", "bound", "scaled", "mixed", "fade"]) {
  const doc = new SceneGraph(), { effect, shader } = waveOf();
  doc.images.set(shader.image, posterBytes);
  const parent = doc.createNode("FRAME", doc.getPages()[0].id, {
    name: "Stack", width: 200, height: 200, layoutMode: "VERTICAL",
  });
  const shadow = { ...soft("DROP_SHADOW", 4), color: { r: 0, g: 0, b: 0, a: 0.25 } };
  const effects = [shadow, effect, { ...shadow, type: "INNER_SHADOW" }];
  if (kind === "mixed") {
    effects[0] = { ...shadow, type: "SHADER", customEffectAssetRef: { key: "abc", version: "v1" } };
    // Without a later effect a wrong index can miss the array entirely
    // and the preserved raw record still has the correct alias.
    effects.push({ ...shadow, type: "LAYER_BLUR", radius: 7 });
  }
  if (kind === "glass") effects.push({ ...shadow, type: "GLASS" });
  const card = doc.createNode("RECTANGLE", parent.id, {
    name: "Card", width: 120, height: 80, opacity: 0.8, effects,
  });
  doc.updateNode(card.id, { pluginData: withShaderPaints(card, [], [shader], effects) });
  doc.createNode("RECTANGLE", parent.id, { name: "Below", width: 10, height: 10 });
  if (["bound", "scaled", "mixed", "fade"].includes(kind)) {
    const tokens = doc.createCollection("Tokens");
    const fade = doc.createVariable("Fade", "FLOAT", tokens.id, kind === "fade" ? 80 : 50);
    doc.bindVariable(card.id, "opacity", fade.id);
    doc.bindVariable(card.id, "effects/2/radius", doc.createVariable("Blur", "FLOAT", tokens.id, 4).id);
    if (kind === "fade") doc.updateNode(card.id, { variableBindingScales: { opacity: 0.005 } });
    if (kind === "scaled") doc.updateNode(card.id, { variableBindingScales: { opacity: 0.01, "effects/2/radius": 2 } });
    const dim = doc.createMode(tokens.id, "Dim");
    if (kind === "fade") fade.valuesByMode[dim] = 50;
    doc.updateNode(card.id, { variableModes: { [tokens.id]: dim } });
  }
  await Bun.write(path + "-standin-" + kind + ".fig", (await figFormat.writeDocument(doc)).data);
}

// In the unfilled card the child's shadow would land inside the input.
for (const filled of [true, false]) {
  const cards = new SceneGraph(), { effect, shader } = waveOf();
  const board = cards.createNode("FRAME", cards.getPages()[0].id, { width: 100, height: 60, fills: [] });
  const card = cards.createNode("FRAME", board.id, {
    name: "Card", x: 30, y: 10, rotation: 30, width: 40, height: 20, opacity: 0.5,
    fills: filled ? [ink(1, 0, 0)] : [],
    effects: filled ? [effect] : [{ ...soft("DROP_SHADOW", 8), radius: 0 }, effect],
  });
  cards.createNode("RECTANGLE", card.id, { width: 10, height: 10, fills: [ink(1, 0, 0)] });
  cards.updateNode(card.id, { pluginData: withShaderPaints(card, card.fills, [shader], card.effects) });
  await Bun.write(path + (filled ? "-upright.fig" : "-inside-shadow.fig"), (await figFormat.writeDocument(cards)).data);
  if (filled) {
    cards.createNode("RECTANGLE", cards.addPage("Away").id, { width: 40, height: 20, fills: [ink(1, 1, 1)] });
    await Bun.write(path + "-redraw.fig", (await figFormat.writeDocument(cards)).data);
  }
}

const copyImage = new SceneGraph(), sourceWave = waveOf();
const copyBoard = copyImage.createNode("FRAME", copyImage.getPages()[0].id, {
  width: 120, height: 60, fills: [],
});
const sourceCard = copyImage.createNode("FRAME", copyBoard.id, {
  name: "Original", x: 10, y: 20, width: 40, height: 20, fills: [ink(1, 0, 0)], effects: [sourceWave.effect],
});
copyImage.updateNode(sourceCard.id, {
  pluginData: withShaderPaints(sourceCard, sourceCard.fills, [sourceWave.shader], sourceCard.effects),
});
await Bun.write(path + "-copy-image.fig", (await figFormat.writeDocument(copyImage)).data);

// After import this hidden photo and its effect's saved frame share one image.
const veiled = new SceneGraph(), veil = waveOf();
for (const image of [posterHash, veil.shader.image]) veiled.images.set(image, posterBytes);
const veiledCard = veiled.createNode("RECTANGLE", veiled.getPages()[0].id, { name: "Hidden photo",
  width: 40, height: 20, fills: [{ ...imageFill(posterHash), visible: false }, ink(1, 0, 0)], effects: [veil.effect] });
veiled.updateNode(veiledCard.id, { pluginData: withShaderPaints(veiledCard, veiledCard.fills, [veil.shader], [veil.effect]) });
await Bun.write(path + "-veiled.fig", (await figFormat.writeDocument(veiled)).data);

const auroraPhoto = new SceneGraph(), auroraEffect = createShaderEffect(glow.shader.preset);
for (const image of [posterHash, auroraEffect.shader.image]) auroraPhoto.images.set(image, posterBytes);
const photoCard = auroraPhoto.createNode("RECTANGLE", auroraPhoto.getPages()[0].id, { name: "Aurora photo",
  width: 40, height: 20, fills: [imageFill(posterHash)], effects: [auroraEffect.effect] });
auroraPhoto.updateNode(photoCard.id, {
  pluginData: withShaderPaints(photoCard, photoCard.fills, [auroraEffect.shader], photoCard.effects),
});
await Bun.write(path + "-aurora-photo.fig", (await figFormat.writeDocument(auroraPhoto)).data);

// Each distorted shape sits above a plain copy. The photo's edge shows the wave.
const outlines = new SceneGraph();
outlines.images.set(posterHash, posterBytes);
const outlineFrame = outlines.createNode("FRAME", outlines.getPages()[0].id, {
  name: "Shapes", width: 240, height: 100, fills: [ink(1, 1, 1)] });
const bow = [[0, 0], [40, 40], [40, 0], [0, 40]];
for (const [i, [type, more]] of [
  ["ELLIPSE", {}], ["POLYGON", { pointCount: 3 }], ["STAR", { pointCount: 5, starInnerRadius: 0.4 }],
  ["VECTOR", { vectorNetwork: {
    vertices: bow.map(([x, y]) => ({ x, y })),
    segments: bow.map((_, start) => ({ start, end: (start + 1) % 4, tangentStart: { x: 0, y: 0 }, tangentEnd: { x: 0, y: 0 } })),
    regions: [{ windingRule: "NONZERO", loops: [[0, 1, 2, 3]] }],
  } }],
].entries()) for (const bent of [true, false]) {
  const { effect, shader } = waveOf();
  const card = outlines.createNode(type, outlineFrame.id, { name: type + (bent ? " bent" : ""), ...more,
    x: 60 * i + 10, y: bent ? 5 : 55, width: 40, height: 40, fills: [imageFill(posterHash)], effects: bent ? [effect] : [] });
  if (bent) outlines.updateNode(card.id, { pluginData: withShaderPaints(card, card.fills, [shader], card.effects) });
}
// One region's image is missing, so the saved frame must stay.
const torn = waveOf(), square = [[0, 0], [20, 0], [20, 20], [0, 20], [20, 0], [40, 0], [40, 20], [20, 20]];
outlines.images.set(torn.shader.image, posterBytes);
const tornCard = outlines.createNode("VECTOR", outlines.createNode("FRAME", outlines.addPage("Torn").id, {
  name: "Torn", width: 40, height: 20, fills: [] }).id, {
  name: "Torn", width: 40, height: 20, fills: [ink(1, 0, 0)], effects: [torn.effect], vectorNetwork: {
    vertices: square.map(([x, y]) => ({ x, y })),
    segments: square.map((_, i) => ({ start: i, end: i % 4 === 3 ? i - 3 : i + 1, tangentStart: { x: 0, y: 0 }, tangentEnd: { x: 0, y: 0 } })),
    regions: [{ windingRule: "NONZERO", loops: [[0, 1, 2, 3]], fills: [imageFill("f".repeat(40))] },
      { windingRule: "NONZERO", loops: [[4, 5, 6, 7]] }],
  } });
outlines.updateNode(tornCard.id, { pluginData: withShaderPaints(tornCard, tornCard.fills, [torn.shader], tornCard.effects) });
await Bun.write(path + "-outlines.fig", (await figFormat.writeDocument(outlines)).data);

// Each distorted frame or group sits above a plain copy.
const boxes = new SceneGraph(), boxesPage = boxes.getPages()[0].id;
boxes.images.set(posterHash, posterBytes);
const boxBoard = boxes.createNode("FRAME", boxesPage, { name: "Boxes", width: 240, height: 140, fills: [ink(1, 1, 1)] });
function box(parent, type, name, place, fill, inside = () => {}) {
  const { effect, shader } = waveOf();
  const node = boxes.createNode(type, parent, { name, width: 60, height: 40, ...place,
    ...(type === "FRAME" ? { fills: fill ? [fill] : [], clipsContent: true } : {}), effects: place.bent === false ? [] : [effect] });
  inside(node.id);
  if (place.bent !== false) boxes.updateNode(node.id, { pluginData: withShaderPaints(node, node.fills, [shader], node.effects) });
  return { node, shader };
}
const photoBar = id => {
  boxes.createNode("RECTANGLE", id, { name: "Photo", x: 10, y: 5, width: 40, height: 20, fills: [imageFill(posterHash)] });
  boxes.createNode("ELLIPSE", id, { name: "Dot", x: 40, y: 20, width: 20, height: 20, fills: [ink(1, 0, 0)] });
};
for (const bent of [true, false]) {
  const y = bent ? 10 : 80, tail = bent ? " bent" : "";
  box(boxBoard.id, "FRAME", "Card" + tail, { x: 10, y, bent, cornerRadius: 12, topLeftRadius: 12, topRightRadius: 12,
    bottomLeftRadius: 12, bottomRightRadius: 12 }, ink(1, 1, 0), photoBar);
  box(boxBoard.id, "GROUP", "Group" + tail, { x: 90, y, bent }, null, photoBar);
  box(boxBoard.id, "FRAME", "Deep" + tail, { x: 170, y, bent }, null, id =>
    photoBar(boxes.createNode("FRAME", id, { name: "Inner", width: 60, height: 40, fills: [ink(0, 1, 1)] }).id));
}
// Each of these pages has something inside that cannot be drawn.
for (const [name, fill] of [["Missing", imageFill("f".repeat(40))], ["Nested", ink(1, 0, 0)], ["Masked", ink(1, 1, 1)]]) {
  const board = boxes.createNode("FRAME", boxes.addPage(name).id, { name, width: 40, height: 20, fills: [] });
  const { shader } = box(board.id, name === "Masked" ? "GROUP" : "FRAME", name, { width: 40, height: 20 }, ink(1, 0, 0), id => {
    if (name === "Nested") box(id, "FRAME", "Inside", { width: 20, height: 20 }, fill);
    else boxes.createNode("RECTANGLE", id, { name: "Inside", width: 40, height: 20, fills: [fill],
      ...(name === "Masked" ? { isMask: true, maskType: "LUMINANCE" } : {}) });
    if (name === "Masked") boxes.createNode("RECTANGLE", id, { name: "Shown", width: 40, height: 20, fills: [ink(1, 0, 0)] });
  });
  boxes.images.set(shader.image, posterBytes);
}
await Bun.write(path + "-boxes.fig", (await figFormat.writeDocument(boxes)).data);

// The first auto layout column has distorted layers and the second has plain copies.
const wording = new SceneGraph();
wording.images.set(posterHash, posterBytes);
const wordLabel = (parent, text, more = {}) => wording.createNode("TEXT", parent, { name: text, text, fontFamily: "Inter", fontWeight: 400,
  fontSize: 28, textAutoResize: "WIDTH_AND_HEIGHT", width: 80, height: 34, fills: [ink(0, 0, 0)], ...more });
const waveOver = (node, saved) => {
  const { effect, shader } = waveOf();
  if (saved) wording.images.set(shader.image, posterBytes);
  wording.updateNode(node.id, { effects: [effect], pluginData: withShaderPaints(node, node.fills, [shader], [effect]) });
};
const liveWave = new SceneGraph(), liveEffect = waveOf();
const liveLabel = liveWave.createNode("TEXT", liveWave.getPages()[0].id, {
  name: "Live wave", text: "MMMM", fontFamily: "Inter", fontWeight: 400, fontSize: 32,
  textAutoResize: "NONE", width: 160, height: 50, fills: [ink(0, 0, 0)], effects: [liveEffect.effect],
});
liveWave.updateNode(liveLabel.id, { pluginData: withShaderPaints(liveLabel, liveLabel.fills, [liveEffect.shader], liveLabel.effects) });
await Bun.write(path + "-live-wave.fig", (await figFormat.writeDocument(liveWave)).data);

const wordSheet = wording.createNode("FRAME", wording.getPages()[0].id, { name: "Sheet", width: 260, height: 160, fills: [ink(1, 1, 1)] });
for (const bent of [true, false]) {
  const column = wording.createNode("FRAME", wordSheet.id, { name: bent ? "Bent" : "Plain", x: bent ? 0 : 130, width: 130, height: 160, fills: [],
    layoutMode: "VERTICAL", itemSpacing: 10, paddingLeft: 10, paddingTop: 10, primaryAxisSizing: "FIXED", counterAxisSizing: "FIXED" });
  const title = wordLabel(column.id, "Wavy", { x: 10, y: 10 });
  const card = wording.createNode("FRAME", column.id, { name: "Card", x: 10, y: 54, width: 100, height: 60, fills: [ink(1, 1, 0)],
    layoutMode: "HORIZONTAL", itemSpacing: 8, paddingLeft: 8, paddingTop: 8, primaryAxisSizing: "FIXED", counterAxisSizing: "FIXED" });
  wordLabel(card.id, "Hi", { x: 8, y: 8, width: 30 });
  wording.createNode("RECTANGLE", card.id, { name: "Photo", x: 46, y: 8, width: 40, height: 30, fills: [imageFill(posterHash)] });
  if (bent) for (const node of [title, card]) waveOver(node);
}
// The port has neither this font nor this character, so the saved frames must stay.
for (const [name, text, more] of [["Font", "Hi", { fontFamily: "No Such Font" }], ["Symbol", "\u20b0", {}]]) {
  const board = wording.createNode("FRAME", wording.addPage(name).id, { name, width: 40, height: 20, fills: [] });
  waveOver(wordLabel(board.id, text, { ...more, width: 40, height: 20, fontSize: 12, textAutoResize: "NONE" }), true);
}
// Emoji under a wave, beside a plain copy.
const smiles = wording.createNode("FRAME", wording.addPage("Emoji").id, { name: "Emoji", width: 120, height: 50, fills: [ink(1, 1, 1)] });
for (const x of [5, 65]) {
  const smile = wordLabel(smiles.id, "\u{1f600}", { x, y: 0, width: 50, height: 48, fontSize: 36, textAutoResize: "NONE" });
  if (x === 5) waveOver(smile, true);
}
// Text taller than the port would lay it out pushes a photo down. A wave on the
// same page must not move it.
for (const [name, text] of [["Snow", "\u2603"], ["Chinese", "\u4f60\u597d\u4e16\u754c".repeat(2)]]) {
  // Arabic or Chinese on a loaded page stops the wave, so Snow comes first.
  if (name === "Chinese") waveOver(wordLabel(wording.createNode("FRAME", wording.addPage("Arabic").id, { name: "Arabic", width: 40, height: 20, fills: [] }).id,
      "\u0633\u0644\u0627\u0645", { width: 40, height: 20, fontSize: 12, textAutoResize: "NONE" }), true);
  const board = wording.createNode("FRAME", wording.addPage(name).id, { name, width: 240, height: 100, fills: [ink(1, 1, 1)] });
  const column = wording.createNode("FRAME", board.id, { name: "Column", width: 155, height: 100, fills: [],
    layoutMode: "VERTICAL", itemSpacing: 0, primaryAxisSizing: "FIXED", counterAxisSizing: "FIXED" });
  wordLabel(column.id, text, { width: 155, height: 60, fontSize: 20, textAutoResize: "HEIGHT", fills: [ink(1, 1, 1)] });
  wording.createNode("RECTANGLE", column.id, { name: "Photo", y: 60, width: 40, height: 20, fills: [imageFill(posterHash)] });
  waveOver(wording.createNode("RECTANGLE", board.id, { name: "Wave", x: 180, y: 10, width: 40, height: 40, fills: [imageFill(posterHash)] }));
}
await Bun.write(path + "-wording.fig", (await figFormat.writeDocument(wording)).data);

// The first page's text lacks a character. Core lays such text out again when the
// second page loads a new weight.
const retry = new SceneGraph();
retry.images.set(posterHash, posterBytes);
const retryBoard = retry.createNode("FRAME", retry.getPages()[0].id, { name: "Board", width: 240, height: 100, fills: [ink(1, 1, 1)] });
const retryColumn = retry.createNode("FRAME", retryBoard.id, { name: "Column", width: 155, height: 100, fills: [],
  layoutMode: "VERTICAL", itemSpacing: 0, primaryAxisSizing: "FIXED", counterAxisSizing: "FIXED" });
retry.createNode("TEXT", retryColumn.id, { name: "Price", text: "5 \u20b0", fontFamily: "Inter", fontWeight: 400, fontSize: 20,
  width: 155, height: 60, textAutoResize: "HEIGHT", fills: [ink(1, 1, 1)] });
retry.createNode("RECTANGLE", retryColumn.id, { name: "Photo", y: 60, width: 40, height: 20, fills: [imageFill(posterHash)] });
const retryWave = waveOf();
const retryCard = retry.createNode("RECTANGLE", retryBoard.id, { name: "Wave", x: 180, y: 10, width: 40, height: 40,
  fills: [imageFill(posterHash)], effects: [retryWave.effect] });
retry.updateNode(retryCard.id, { pluginData: withShaderPaints(retryCard, retryCard.fills, [retryWave.shader], retryCard.effects) });
retry.createNode("TEXT", retry.createNode("FRAME", retry.addPage("Bold").id, { name: "Bold", width: 100, height: 40, fills: [ink(1, 1, 1)] }).id, {
  name: "Bold", text: "Bold", fontFamily: "Inter", fontWeight: 700, fontSize: 20, width: 60, height: 24, fills: [ink(0, 0, 0)] });
await Bun.write(path + "-retry.fig", (await figFormat.writeDocument(retry)).data);

{
  const graph = new SceneGraph();
  const board = graph.createNode("FRAME", graph.getPages()[0].id, { name: "Board", width: 250, height: 130, fills: [ink(1, 1, 1)] });
  const left = Math.fround(4.207), right = Math.fround(4.751), width = Math.fround(176.09);
  const column = graph.createNode("FRAME", board.id, { width, height: 74, paddingLeft: left, paddingRight: right,
    layoutMode: "VERTICAL", counterAxisAlign: "STRETCH", primaryAxisSizing: "FIXED", counterAxisSizing: "FIXED" });
  const outline = new Uint8Array(37), coordinates = new DataView(outline.buffer);
  for (const [i, [x, y]] of [[0, 0], [.28, 0], [.28, 1], [0, 1]].entries()) {
    coordinates.setUint8(i * 9, i ? 2 : 1);
    coordinates.setFloat32(i * 9 + 1, x, true);
    coordinates.setFloat32(i * 9 + 5, y, true);
  }
  graph.createNode("TEXT", column.id, { name: "Outlined price", text: "5 ₰", fontFamily: "Inter", fontSize: 16,
    x: left, width: Math.fround(width - left - right), height: 57, textAutoResize: "HEIGHT", fills: [ink(0, 0, 0)],
    derivedTextGlyphs: [0, 2].map((firstCharacter, i) => ({ commandsBlob: outline, x: i * 14, y: 19, fontSize: 16,
      firstCharacter, advance: 9, rotation: 0 })),
  });
  graph.images.set(posterHash, posterBytes);
  const { effect, shader } = waveOf();
  const wave = graph.createNode("RECTANGLE", board.id, { name: "Wave", x: 190, width: 40, height: 40,
    fills: [imageFill(posterHash)], effects: [effect] });
  graph.updateNode(wave.id, { pluginData: withShaderPaints(wave, wave.fills, [shader], wave.effects) });
  graph.createNode("TEXT", graph.addPage("Bold").id, { name: "Bold", text: "Bold", fontFamily: "Inter",
    fontWeight: 700, fontSize: 20, width: 60, height: 24, textAutoResize: "NONE", fills: [ink(0, 0, 0)] });
  await Bun.write(path + "-retry-outlined.fig", (await figFormat.writeDocument(graph)).data);
}

// Text in the other bundled faces: Inter's italics, also in place of a missing
// font, and the stand-in for Figma Hand. Core's own render is the reference.
fontManager.setOnlineFontProviders({ google: false, fontsource: false, bunny: false, fontshare: false });
// The pinned small-caps font substitutes boxes of three known heights.
{
  const doc = new SceneGraph();
  for (const [i, [text, textCase]] of [
    ["abc", "ORIGINAL"], ["abc", "SMALL_CAPS"], ["ABC", "SMALL_CAPS"], ["ABC", "SMALL_CAPS_FORCED"],
  ].entries()) {
    doc.createNode("TEXT", doc.getPages()[0].id, {
      text, textCase, fontFamily: "Small Caps Test", fontSize: 100, x: 160, y: i * 120,
      width: 480, height: 120, fills: [ink(0, 0, 0)],
    });
  }
  doc.createNode("TEXT", doc.getPages()[0].id, {
    text: "abc", textCase: "ORIGINAL", fontFamily: "Small Caps Test", fontSize: 100, x: 160, y: 480,
    width: 480, height: 120, fills: [ink(0, 0, 0)],
    styleRuns: [{ start: 0, length: 1, style: { textCase: "SMALL_CAPS" } }],
  });
  await Bun.write(path + "-small-caps.fig", (await figFormat.writeDocument(doc)).data);
  // Fit all five labels in the Mac witness's 850 by 340 patch.
  for (const [i, node] of doc.getChildren(doc.getPages()[0].id).entries())
    doc.updateNode(node.id, { x: 20 + (i % 3) * 260, y: 30 + Math.floor(i / 3) * 150, width: 240 });
  await Bun.write(path + "-mac-small-caps.fig", (await figFormat.writeDocument(doc)).data);
  const [, lowercase, uppercase] = doc.getChildren(doc.getPages()[0].id);
  doc.updateNode(lowercase.id, { width: 340 });
  doc.updateNode(uppercase.id, { x: 640 });
  await Bun.write(path + "-mac-small-caps-edit.fig", (await figFormat.writeDocument(doc)).data);
}
async function facesPage(upright) {
  const graph = new SceneGraph(), page = graph.getPages()[0].id;
  const board = graph.createNode("FRAME", page, { name: "Faces", width: 850, height: 340, fills: [ink(1, 1, 1)] });
  for (const [i, [name, fontFamily, fontWeight, italic]] of [["Regular", "Inter", 400, false], ["Bold", "Inter", 700, false],
    ["Italic", "Inter", 400, true], ["Bold Italic", "Inter", 700, true], ["Hand", "Figma Hand", 400, false],
    ["Missing", "Nope Sans", 400, true], ["Mixed", "Inter", 400, false]].entries())
    graph.createNode("TEXT", board.id, { name, text: "Quick " + name, x: 10, y: 48 * i, width: 600, height: 48,
      fontFamily: upright ? "Inter" : fontFamily, fontWeight, italic: !upright && italic, fontSize: 36, fills: [ink(0, 0, 0)],
      ...(name === "Mixed" ? { styleRuns: [{ start: 0, length: 5, style: { italic: !upright, fontWeight: 700 } }] } : {}) });
  // Reopen it, since saved outlines of a missing font draw with other edges.
  const file = (await figFormat.writeDocument(graph)).data;
  const { graph: saved } = await figFormat.readDocument({ name: "faces.fig", data: file });
  const savedPage = saved.getPages()[0].id, ids = [saved.getChildren(savedPage)[0].id];
  const pixels = await withHeadlessExport(async (renderer, ck) => {
    await renderer.prepareForExport(saved, savedPage, ids);
    return renderNodesToPixels(ck, renderer, saved, savedPage, ids, { scale: 1, trimTransparent: false });
  });
  if (pixels.width !== 850 || pixels.height !== 340) throw Error("Unexpected size of the faces reference");
  return { file, data: pixels.data };
}
const faces = await facesPage(false), upright = await facesPage(true);
await Bun.write(path + "-faces.fig", faces.file);
await Bun.write(path + "-faces.rgba", faces.data);
// Two solid points on each line that upright Inter would draw in the other color.
const solid = (data, x, y, dark) => [-1, 0].every(dy => [-1, 0].every(dx =>
  dark ? data[((y + dy) * 850 + x + dx) * 4] < 5 : data[((y + dy) * 850 + x + dx) * 4] > 250));
const facesPoints = [2, 3, 4, 5, 6].flatMap(line => [true, false].map(dark => {
  for (let y = line * 48 + 1; y < line * 48 + 47; y++) for (let x = 1; x < 600; x++)
    if (solid(faces.data, x, y, dark) && solid(upright.data, x, y, !dark))
      return { x, y, rgba: dark ? [0, 0, 0, 255] : [255, 255, 255, 255] };
  throw Error("No sample on faces line " + line);
}));
await Bun.write(path + "-faces.json", JSON.stringify(facesPoints));

// Compare attached and detached optical size, numeric weight and a styled range.
const axis = (axis, value) => ({ fontVariations: [{ axis, value }] });
const small = { ...axis("opsz", 14), opticalSizeFromFontSize: false };
const axisStyles = [{}, axis("opsz", 14), small, { ...axis("opsz", 32), opticalSizeFromFontSize: false },
  axis("wght", 850), { styleRuns: [{ start: 0, length: 5, style: small }] },
  { styleRuns: [{ start: 6, length: 6, style: axis("wght", 850) }] }];
const feature = (tag, enabled = true) => ({ fontFeatures: [{ tag, enabled }] });
const featureStyles = [{}, feature("CALT", false), feature("TNUM"), feature("ZERO"), feature("FRAC"),
  { styleRuns: [{ start: 5, length: 4, style: feature("CALT", false) }] },
  { styleRuns: [{ start: 10, length: 9, style: feature("TNUM") }] }];

// Ask Core at known local positions and map both ends of its caret to the
// page. The host worker must recover that offset from the page point alone.
async function caretPoints(graph, page, labels, name, positions) {
  const geometry = createSceneGeometry(graph);
  const points = [];
  await withHeadlessExport(async (renderer, kit) => {
    await renderer.prepareForExport(graph, page, labels.map(node => node.id));
    for (const label of labels) {
      const editor = new TextEditor(kit);
      editor.setRenderer(renderer);
      try {
        editor.start(label);
        if (label.fontFamily === "Noto Naskh Arabic") {
          const runs = editor.state.paragraph.getShapedLines().flatMap(line => line.runs);
          if (!runs.length || runs.some(run => run.glyphs.includes(0))) throw Error("Missing Arabic glyph");
        }
        for (const [x, y] of positions) {
          editor.setCursorAt(x, y);
          const caret = editor.getCaretRect();
          points.push({ id: label.id, ...geometry.toWorld(label, { x, y }), offset: editor.caretIndex,
            top: caret && geometry.toWorld(label, { x: caret.x, y: caret.y0 }),
            bottom: caret && geometry.toWorld(label, { x: caret.x, y: caret.y1 }) });
        }
      } finally { editor.stop(); }
    }
  });
  if (new Set(points.map(p => p.offset)).size < 3) throw Error("Expected distinct caret offsets");
  await Bun.write(path + "-" + name + "-carets.json", JSON.stringify(points));
  return points;
}

// Sweep the same local line across combining marks, emoji and RTL digits.
{
  const graph = new SceneGraph(), page = graph.getPages()[0].id;
  graph.createNode("RECTANGLE", page, { name: "Paper", width: 500, height: 310, fills: [ink(1, 1, 1)] });
  const samples = ["A\u0301 test", "A😀B", "مرحبا 123", "مرحبا 123"];
  for (const [i, text] of samples.entries()) graph.createNode("TEXT", page, {
    name: "Sample " + i, text, x: 10, y: 10 + i * 70, width: 460, height: 60, textAutoResize: "NONE",
    fontFamily: i === 3 ? "Noto Naskh Arabic" : "Inter", fontSize: 32, fontWeight: 400, textDirection: "AUTO", fills: [ink(0, 0, 0)] });
  const file = (await figFormat.writeDocument(graph)).data;
  const { graph: saved } = await figFormat.readDocument({ name: "mixed-text.fig", data: file });
  const p = saved.getPages()[0].id, labels = saved.getChildren(p).slice(1);
  await Bun.write(path + "-mixed-text.fig", file);
  const points = await caretPoints(saved, p, labels, "mixed-text", Array.from({ length: 116 }, (_, i) => [i * 4, 20]));
  // A combining sequence and a surrogate pair each have no interior stop.
  // Digits advance left to right before the surrounding Arabic runs back.
  const expected = [[0, 2, 3, 4, 5, 6, 7], [0, 1, 3, 4], [6, 7, 8, 9, 6, 5, 4, 3, 2, 1, 0]];
  expected.push(expected[2]);
  // Inter lacks Arabic without a fallback. A second run explicitly uses
  // the bundled Arabic face and must have different glyph advances.
  const rightEdge = label => points.find(point => point.id === label.id && point.offset === 0).top.x;
  if (Math.abs(rightEdge(labels[2]) - rightEdge(labels[3])) < 10)
    throw Error("Expected shaped Arabic to differ from missing glyphs");
  for (const [i, label] of labels.entries()) {
    const offsets = points.filter(point => point.id === label.id).map(point => point.offset);
    const stops = offsets.filter((offset, index) => offset !== offsets[index - 1]);
    if (label.text !== samples[i] || JSON.stringify(stops) !== JSON.stringify(expected[i]))
      throw Error("Unexpected Core caret stops for " + label.name + ": " + stops);
  }
}

// Two saved I outlines follow a right-angle path. The second is rotated.
{
  const graph = new SceneGraph();
  const commandsBlob = new Uint8Array(37);
  const bytes = new DataView(commandsBlob.buffer);
  for (const [i, [x, y]] of [[0, 0], [0.25, 0], [0.25, 1], [0, 1]].entries()) {
    bytes.setUint8(i * 9, i ? 2 : 1);
    bytes.setFloat32(i * 9 + 1, x, true);
    bytes.setFloat32(i * 9 + 5, y, true);
  }
  const zero = { x: 0, y: 0 };
  const network = {
    vertices: [{ x: 0, y: 20 }, { x: 60, y: 20 }, { x: 60, y: 80 }],
    segments: [0, 1].map(start => ({ start, end: start + 1, tangentStart: zero, tangentEnd: zero })),
    regions: [],
  };
  const label = graph.createNode("TEXT", graph.getPages()[0].id, { name: "Along path", text: "II",
    fontFamily: "Inter", fontSize: 20, textAutoResize: "NONE", width: 100, height: 80,
    textPathData: { network, normalizedSize: { x: 100, y: 80 }, tValue: 0, forward: true },
    derivedTextGlyphs: [
      { commandsBlob, x: 10, y: 20, fontSize: 20, firstCharacter: 0, advance: 10, rotation: 0 },
      { commandsBlob, x: 60, y: 50, fontSize: 20, firstCharacter: 1, advance: 10, rotation: -Math.PI / 2 },
    ], fills: [ink(0, 0, 0)] });
  // The FIG writer preserves the original path payload independently
  // of the measured glyph positions.
  label.source.fig.rawNodeFields = {
    vectorData: { vectorNetworkBlob: { __openPencilFigmaBlob: encodeVectorNetworkBlob(network) },
      normalizedSize: { x: 100, y: 80 } },
    textPathStart: { tValue: 0, forward: true },
  };
  await Bun.write(path + "-path-label.fig", (await figFormat.writeDocument(graph)).data);
  graph.updateNode(label.id, { flipX: true });
  await Bun.write(path + "-path-mirror.fig", (await figFormat.writeDocument(graph)).data);
  // Preserve the saved outlines while naming an unavailable face.
  label.fontFamily = "Absent Path Face";
  await Bun.write(path + "-path-absent.fig", (await figFormat.writeDocument(graph)).data);
}

// A page label that grows vertically or in both directions.
for (const [suffix, textAutoResize, rotation = 0] of [
  ["grow", "HEIGHT"], ["grow-width", "WIDTH_AND_HEIGHT"], ["grow-turned", "HEIGHT", 30],
  ["grow-mirror", "HEIGHT"], ["wide-mirror", "WIDTH_AND_HEIGHT"], ["grow-skew", "HEIGHT"],
]) {
  const graph = new SceneGraph();
  graph.createNode("TEXT", graph.getPages()[0].id, { name: "Grow", text: "One",
    fontFamily: "Inter", fontSize: 24, lineHeight: { value: 32, unit: "PIXELS" },
    x: rotation ? 180 : 0, y: rotation ? 130 : 0, rotation, flipX: suffix.endsWith("-mirror"), skew: suffix === "grow-skew" ? 30 : 0,
    width: 160, height: 32, textAutoResize, fills: [ink(0, 0, 0)] });
  await Bun.write(path + "-" + suffix + ".fig", (await figFormat.writeDocument(graph)).data);
}

// A size binding on an editable text layer.
{
  const graph = new SceneGraph(), page = graph.getPages()[0].id;
  const collectionId = "VariableCollectionId:71:1", id = "VariableID:71:2", modeId = "71:3";
  graph.addCollection({ id: collectionId, name: "Sizes", modes: [{ modeId, name: "Default" }],
    defaultModeId: modeId, variableIds: [] });
  graph.addVariable({ id, name: "Display", type: "FLOAT", collectionId, valuesByMode: { [modeId]: 32 },
    description: "", hiddenFromPublishing: false });
  const bound = graph.createNode("TEXT", page, { name: "Bound", text: "Sample", x: 20, y: 10, width: 460, height: 140,
    textAutoResize: "NONE", fontFamily: "Inter", fontSize: 32, fontWeight: 400, fills: [ink(0, 0, 0)],
    boundVariables: { fontSize: id } });
  await Bun.write(path + "-bound-size.fig", (await figFormat.writeDocument(graph)).data);
  graph.updateNode(bound.id, { styleRuns: [{ start: 5, length: 1, style: { boundVariables: { fontSize: id, lineHeight: id } } }] });
  await Bun.write(path + "-mixed-height.fig", (await figFormat.writeDocument(graph)).data);
}

// A checklist with both box states and a plain line.
for (const [hangingList, covered] of [[false, false], [true, false], [false, true]]) {
  const graph = new SceneGraph(), page = graph.getPages()[0].id;
  graph.createNode(covered ? "FRAME" : "RECTANGLE", page, { width: 500, height: 160, fills: [ink(1, 1, 1)] });
  const box = { listType: "CHECKLIST", indentation: 1 };
  const tasks = graph.createNode("TEXT", page, { name: "Tasks", text: "Pay\nShip\nNotes", hangingList, x: hangingList ? 80 : 20, y: 10,
    width: hangingList ? 400 : 460, height: 140, textAutoResize: "NONE", fontFamily: "Inter", fontSize: 32,
    fontWeight: 400, fills: [ink(0, 0, 0)], textParagraphs: [box, { ...box, checked: true }] });
  if (!covered) await Bun.write(path + (hangingList ? "-hanging-tasks.fig" : "-tasks.fig"), (await figFormat.writeDocument(graph)).data);
  graph.updateNode(tasks.id, { width: 200 });
  graph.createNode("TEXT", page, { name: "Other", text: "Other", x: 300, y: 10, width: 180, height: 60,
    textAutoResize: "NONE", fontFamily: "Inter", fontSize: 32, fontWeight: 400, fills: [ink(0, 0, 0)] });
  if (covered) {
    const clear = graph.createNode("FRAME", page, { width: 200, height: 120, fills: [] });
    graph.createNode("RECTANGLE", clear.id, { x: 170, y: 5, width: 10, height: 10, fills: [ink(0, 0, 0)] });
  }
  const suffix = covered ? "-covered-tasks" : hangingList ? "-other-hanging-tasks" : "-other-tasks";
  await Bun.write(path + suffix + ".fig", (await figFormat.writeDocument(graph)).data);
  if (!covered) {
    const other = graph.addPage("Other page");
    graph.createNode("RECTANGLE", other.id, { width: 500, height: 160, fills: [ink(0.9, 0.9, 0.9)] });
    graph.createNode("TEXT", other.id, { name: "Draft", text: "Draft", x: 20, y: 10, width: 200, height: 60,
      textAutoResize: "NONE", fontFamily: "Inter", fontSize: 32, fontWeight: 400, fills: [ink(0, 0, 0)] });
    await Bun.write(path + (hangingList ? "-split-hanging-tasks.fig" : "-split-tasks.fig"),
      (await figFormat.writeDocument(graph)).data);
  }
}

// A layer destination is read-only in the Link field, even before layout.
{
  const graph = new SceneGraph(), page = graph.getPages()[0].id;
  const target = graph.createNode("RECTANGLE", page, { name: "Destination", width: 500, height: 160, fills: [ink(1, 1, 1)] });
  graph.createNode("TEXT", page, { name: "Linked", text: "AB test", x: 10, y: 10,
    width: 460, height: 80, textAutoResize: "NONE", fontFamily: "Inter", fontSize: 32,
    fontWeight: 400, fills: [ink(0, 0, 0)], styleRuns: [
      { start: 1, length: 2, style: { hyperlink: { type: "NODE", value: target.id } } },
    ] });
  await Bun.write(path + "-node-link.fig", (await figFormat.writeDocument(graph)).data);
}

// A fixed text box narrower than a single glyph must not clip sampled ink.
{
  const graph = new SceneGraph(), page = graph.getPages()[0].id;
  graph.createNode("TEXT", page, { name: "Narrow", text: "W", x: 0, y: 0, width: 10, height: 60,
    textAutoResize: "NONE", fontFamily: "Inter", fontSize: 40, fontWeight: 700, fills: [ink(0, 0, 0)] });
  await Bun.write(path + "-sample-ink.fig", (await figFormat.writeDocument(graph)).data);
}

// A decoration field must preserve imported paint that cannot round-trip through hex.
{
  const graph = new SceneGraph(), page = graph.getPages()[0].id;
  graph.createNode("TEXT", page, { name: "Decoration", text: "AB", x: 10, y: 10,
    width: 200, height: 80, textAutoResize: "NONE", fontFamily: "Inter", fontSize: 32,
    fills: [ink(0, 0, 0)], textDecoration: "UNDERLINE",
    textDecorationFills: [{ ...ink(0.125, 0.375, 0.625), opacity: 0.375 }],
    styleRuns: [{ start: 1, length: 1, style: {
      textDecorationFills: [{ ...ink(0.625, 0.125, 0.375), opacity: 0.5 }],
    } }],
  });
  await Bun.write(path + "-decoration.fig", (await figFormat.writeDocument(graph)).data);
}

// A replacement can keep the first letter while changing its neighbours.
{
  const graph = new SceneGraph(), page = graph.getPages()[0].id;
  graph.createNode("RECTANGLE", page, { width: 500, height: 160, fills: [ink(1, 1, 1)] });
  graph.createNode("TEXT", page, { name: "Runs", text: "AB test", x: 10, y: 10,
    width: 460, height: 80, textAutoResize: "NONE", fontFamily: "Inter", fontSize: 32,
    fontWeight: 400, fills: [ink(0, 0, 0)], styleRuns: [
      { start: 0, length: 1, style: { fontWeight: 700 } },
      { start: 3, length: 4, style: { italic: true } },
    ] });
  graph.createNode("TEXT", page, { name: "Keycap", text: "1️⃣ Step", x: 10, y: 100,
    width: 460, height: 50, textAutoResize: "NONE", fontFamily: "Inter", fontSize: 32,
    fontWeight: 400, fills: [ink(0, 0, 0)], styleRuns: [{ start: 0, length: 3, style: { fontWeight: 700 } }] });
  await Bun.write(path + "-runs.fig", (await figFormat.writeDocument(graph)).data);
  graph.documentColorSpace = "display-p3";
  await Bun.write(path + "-runs-p3.fig", (await figFormat.writeDocument(graph)).data);
  // Distinguish document-space sampling from the sRGB canvas preview.
  graph.updateNode(graph.getChildren(page)[0].id, { fills: [ink(128 / 255, 64 / 255, 64 / 255)] });
  await Bun.write(path + "-sample-p3.fig", (await figFormat.writeDocument(graph)).data);
  const { saturationBrightnessPixels, sliderTrackBackground } = await import("./src/components/color-picker-panel/backgrounds.ts");
  const spaces = { stored: "display-p3", shown: "srgb" };
  await Bun.write(path + "-picker-p3.rgba", saturationBrightnessPixels(180, spaces));
  const muted = { space: "rgb", r: 128, g: 64, b: 64, alpha: 1 };
  await Bun.write(path + "-picker-p3.json", JSON.stringify([
    sliderTrackBackground(muted, "hue", "hsl", spaces), sliderTrackBackground(muted, "alpha", "rgb", spaces),
    sliderTrackBackground(muted, "saturation", "hsb", spaces), sliderTrackBackground(muted, "brightness", "hsb", spaces),
    sliderTrackBackground(muted, "saturation", "hsl", spaces), sliderTrackBackground(muted, "lightness", "hsl", spaces),
    sliderTrackBackground({ ...muted, r: 255, g: 255, b: 255 }, "lightness", "hsl", spaces),
  ]));
}

{
  const graph = new SceneGraph(), page = graph.getPages()[0].id;
  graph.createNode("TEXT", page, { name: "Fixed underline", text: "AB test", x: 10, y: 10,
    width: 460, height: 80, textAutoResize: "NONE", fontFamily: "Inter", fontSize: 32,
    fills: [ink(0, 0, 0)], textDecoration: "UNDERLINE", textDecorationThickness: 2.19,
    styleRuns: [{ start: 3, length: 4, style: { textDecorationThickness: 8 } }] });
  await Bun.write(path + "-fixed-underline.fig", (await figFormat.writeDocument(graph)).data);
}

// The ellipsis can resolve to a text boundary without a visible caret.
{
  const graph = new SceneGraph(), page = graph.getPages()[0].id;
  graph.createNode("RECTANGLE", page, { width: 200, height: 160, fills: [ink(1, 1, 1)] });
  for (const maxLines of [1, 2]) graph.createNode("TEXT", page, {
    name: "Truncated " + maxLines, text: "The quick brown fox jumps over the lazy dog",
    x: 10, y: 10 + (maxLines - 1) * 70, width: 120, height: 60, textAutoResize: "NONE",
    fontFamily: "Inter", fontSize: 16, textTruncation: "ENDING", maxLines, fills: [ink(0, 0, 0)] });
  const file = (await figFormat.writeDocument(graph)).data;
  const { graph: saved } = await figFormat.readDocument({ name: "truncated.fig", data: file });
  const p = saved.getPages()[0].id, labels = saved.getChildren(p).slice(1);
  await Bun.write(path + "-truncated.fig", file);
  const points = await caretPoints(saved, p, labels, "truncated", [[1, 8], [45, 8], [118, 8], [118, 28]]);
  for (const label of labels)
    if (!points.some(point => point.id === label.id && point.offset > 0 && !point.top))
      throw Error("Expected a hidden caret on " + label.name);
}

// Identical text in all seven rows. The first row is the control. On Mac
// sample only solid pixels where ignoring a style draws the opposite color.
async function styledLines(name, text, styles, expectedDifferences, sampleControls = {}) {
  const graph = new SceneGraph();
  const loose = name === "loose";
  const frame = graph.createNode(loose ? "RECTANGLE" : "FRAME", graph.getPages()[0].id, {
    name, width: 850, height: 340, fills: [ink(1, 1, 1)] });
  for (const [i, style] of styles.entries()) graph.createNode("TEXT", loose ? frame.parentId : frame.id, {
    name: name + " " + i, text, fontFamily: "Inter", fontSize: 36,
    x: 10, y: i * 48, width: 600, height: 48, fills: [ink(0, 0, 0)],
    ...(typeof style === "function" ? style(frame) : style) });
  const file = (await figFormat.writeDocument(graph)).data;
  const { graph: saved } = await figFormat.readDocument({ name: name + ".fig", data: file });
  const page = saved.getPages()[0].id, ids = saved.getChildren(page).map(node => node.id);
  if (loose) await caretPoints(saved, page, saved.getChildren(page).slice(1), name, [[0, 8], [52, 8], [90, 30]]);
  if (loose && saved.hitTestSelectable(550, 70, page, new Set(), { pad: 3.5 })?.name !== "loose 1")
    throw Error("Expected a text box hit beyond the last glyph");
  const { data } = await withHeadlessExport(async (renderer, kit) => {
    await renderer.prepareForExport(saved, page, ids);
    return renderNodesToPixels(kit, renderer, saved, page, ids, { scale: 1, trimTransparent: false });
  });
  const lineSize = 850 * 48 * 4, points = [];
  for (const [line, minimum] of expectedDifferences.entries()) {
    let differences = 0;
    for (let x = 0; x < lineSize; x += 4)
      if (Math.abs(data[x] - data[line * lineSize + x]) > 8) differences++;
    if (minimum ? differences < minimum : differences !== 0)
      throw Error(name + " line " + line + " differs from the control at " + differences + " pixels");
    if (!minimum) continue;
    // Use the closest control so samples distinguish markers and second-line changes.
    const control = (sampleControls[line] ?? 0) * 48;
    // Slashed zero and decorations only add ink.
    const addsInk = name === "decorations" || (name === "features" && line === 3);
    for (const dark of addsInk ? [true] : [true, false]) {
      let point;
      for (let y = 1; y < 47 && !point; y++) for (let x = 1; x < 600; x++)
        if (solid(data, x, y + line * 48, dark) && solid(data, x, y + control, !dark)) {
          point = { x, y: y + line * 48, rgba: dark ? [0, 0, 0, 255] : [255, 255, 255, 255] };
          break;
        }
      if (!point) throw Error("No sample on " + name + " line " + line);
      points.push(point);
    }
  }
  await Bun.write(path + "-" + name + ".fig", file);
  await Bun.write(path + "-" + name + ".rgba", data);
  await Bun.write(path + "-" + name + ".json", JSON.stringify(points));
}
await styledLines("axes", "Quick pencil 0123456789", axisStyles, [0, 0, 1000, 0, 1000, 1000, 1000]);
await styledLines("features", "a->b a->b 101010101 1/2", featureStyles, [0, 1000, 1000, 300, 500, 1000, 1000]);

const trim = { leadingTrim: "CAP_HEIGHT" };
const lineStyles = [{}, trim, { ...trim, textAlignVertical: "CENTER" }, { ...trim, textAlignVertical: "BOTTOM" },
  { ...trim, lineHeight: pixelLength(25.3) }, { ...trim, paragraphSpacing: 8 }, { lineHeight: percentLength(140) }]
  .map(style => ({ fontSize: 16, fontWeight: 900, textAutoResize: "NONE", lineHeight: percentLength(110), ...style }));
await styledLines("leading", "HELLO 75\nHELLO 50", lineStyles, [0, 1000, 1000, 1000, 1000, 1000, 1000], { 4: 1, 5: 1 });

const underline = { textDecoration: "UNDERLINE", textDecorationThickness: 5 };
const strike = { textDecoration: "STRIKETHROUGH", textDecorationThickness: 5 };
const decorations = [{}, underline, strike, { ...underline, textDecorationStyle: "DOTTED" },
  { ...underline, textDecorationStyle: "WAVY" }, { ...underline, textDecorationSkipInk: false, textUnderlineOffset: 5 }].map(style => ({ fontSize: 34, ...style }));
// Keep the link destinations separate from the visual decoration check.
decorations.push(frame => ({ fontSize: 34, styleRuns: [
  { start: 0, length: 5, style: { ...underline, hyperlink: { type: "URL", value: "https://example.invalid/guide?q=1#links" } } },
  { start: 6, length: 6, style: { ...strike, hyperlink: { type: "NODE", value: frame.id } } },
] }));
await styledLines("decorations", "Happy glyphs again", decorations, [0, 900, 700, 400, 900, 900, 500]);

const bullet = { listType: "UNORDERED", indentation: 1 };
const ordered = { listType: "ORDERED", indentation: 1 };
const listStyles = [{}, { textParagraphs: [bullet, bullet] }, { textParagraphs: [ordered, ordered] },
  { textParagraphs: [bullet, { ...bullet, indentation: 2 }] },
  { textParagraphs: [ordered, { ...ordered, indentation: 2 }] },
  { textParagraphs: [bullet, bullet], listSpacing: 6 },
  { textParagraphs: [ordered, bullet] }].map(style => ({ fontWeight: 900, fontSize: 16, textAutoResize: "NONE", ...style }));
await styledLines("lists", "Happy glyphs\nHappy again", listStyles, [0, 2000, 2000, 2000, 2000, 2000, 2000],
  { 2: 1, 3: 1, 4: 2, 5: 1, 6: 2 });

// The same layout without a frame. Each label now owns a separate raster.
await styledLines("loose", "Happy glyphs\nHappy again", listStyles, [0, 2000, 2000, 2000, 2000, 2000, 2000],
  { 2: 1, 3: 1, 4: 2, 5: 1, 6: 2 });

// Snapping a drag from half a pixel changes the glyph raster's origin.
{
  const graph = new SceneGraph(), page = graph.getPages()[0].id;
  graph.createNode("RECTANGLE", page, { name: "Paper", width: 850, height: 340, fills: [ink(1, 1, 1)] });
  for (const [x, y, rotation] of [[220.5, 20.5, 0], [550.5, 120.5, 90]])
    graph.createNode("TEXT", page, { name: "Angle " + rotation, text: "Snap", x, y, rotation,
      fontFamily: "Inter", fontWeight: 900, fontSize: 34, width: 160, height: 60, textAutoResize: "NONE", fills: [ink(0, 0, 0)] });
  const file = (await figFormat.writeDocument(graph)).data;
  await Bun.write(path + "-snapped.fig", file);
  const { graph: saved } = await figFormat.readDocument({ name: "snapped.fig", data: file });
  const p = saved.getPages()[0].id, ids = saved.getChildren(p).map(n => n.id);
  saved.updateNode(ids[1], { x: 251, y: 43 });
  saved.updateNode(ids[2], { x: 581, y: 140 });
  const { data } = await withHeadlessExport(async (renderer, kit) => {
    await renderer.prepareForExport(saved, p, ids);
    return renderNodesToPixels(kit, renderer, saved, p, ids, { scale: 1, trimTransparent: false });
  });
  await Bun.write(path + "-snapped.rgba", data);
}

// Separate text rasters must put angled glyphs on the same pixel grid as
// a single Core render of the page.
{
  const graph = new SceneGraph(), page = graph.getPages()[0].id;
  graph.createNode("RECTANGLE", page, { name: "Paper", width: 850, height: 340, fills: [ink(1, 1, 1)] });
  const angles = [90, -90, 180, 30, -25];
  for (const [i, rotation] of angles.entries()) graph.createNode("TEXT", page, {
    name: "Turn " + i, text: "Turn " + i, x: 10 + i * 166, y: 140, width: 160, height: 60,
    fontFamily: "Inter", fontSize: 34, fontWeight: 900, textAutoResize: "NONE", rotation, fills: [ink(0, 0, 0)] });
  const file = (await figFormat.writeDocument(graph)).data;
  const { graph: saved } = await figFormat.readDocument({ name: "turned.fig", data: file });
  const p = saved.getPages()[0].id, ids = saved.getChildren(p).map(n => n.id);
  const { data } = await withHeadlessExport(async (renderer, kit) => {
    await renderer.prepareForExport(saved, p, ids);
    return renderNodesToPixels(kit, renderer, saved, p, ids, { scale: 1, trimTransparent: false });
  });
  await caretPoints(saved, p, saved.getChildren(p).slice(1), "turned", [[0, 15], [48, 15], [150, 15]]);
  // The right edge of the first rotated box is x = 120.
  for (const [x, zoom, name] of [[123, 1, "Turn 0"], [124, 1, "Paper"], [121, 2, "Turn 0"], [122, 2, "Paper"]])
    if (saved.hitTestSelectable(x, 170, p, new Set(), { pad: 3.5 / zoom })?.name !== name)
      throw Error("Unexpected rotated text hit at " + x);
  const points = angles.map((angle, i) => {
    for (let y = 1; y < 340; y++) for (let x = i * 166 + 1; x < (i + 1) * 166; x++)
      if (solid(data, x, y, true)) return { x, y, rgba: [0, 0, 0, 255] };
    throw Error("Missing text at " + angle);
  });
  await Bun.write(path + "-turned.fig", file);
  const overflow = graph.createNode("TEXT", page, { name: "Shadow", text: "Hi", x: 350, y: 240,
    width: 60, height: 24, textAutoResize: "NONE", fontFamily: "Inter", fontSize: 16,
    opacity: 0.5, effects: [glowEffect(4, 0.75)], fills: [ink(0, 0, 0)] });
  await Bun.write(path + "-draft.fig", (await figFormat.writeDocument(graph)).data);
  graph.deleteNode(overflow.id);
  await Bun.write(path + "-turned.rgba", data);
  await Bun.write(path + "-turned.json", JSON.stringify(points));
  graph.updateNode(graph.getChildren(page)[1].id, { rotation: 0, flipX: true, text: "Hi" });
  await Bun.write(path + "-mirrored-label.fig", (await figFormat.writeDocument(graph)).data);
}

// Emoji in text, first laid out and then drawn from saved glyphs. Core draws each
// from a canvas, which here gives a flat color to show where it lands.
const emojiGraph = new SceneGraph(), emojiBoard = emojiGraph.createNode("FRAME", emojiGraph.getPages()[0].id,
  { name: "Emoji", width: 850, height: 340, fills: [ink(1, 1, 1)] });
for (const [i, [text, more]] of [["Hi 😀🎉 there", {}], ["👨‍👩‍👧‍👦 👍🏽 🇯🇵 1️⃣ ❤️", {}], ["Red 🍎 apple", { fills: [ink(1, 0, 0)] }], ["Faint 🌍", { opacity: 0.5 }],
  ["Bold 🚀", { fontWeight: 700 }], ["Missing 🐢", { fontFamily: "Nope Sans" }], ["Tall 🌲", { fontSize: 24 }]].entries())
  emojiGraph.createNode("TEXT", emojiBoard.id, { name: "Emoji " + i, text, x: 10, y: 48 * i, width: 600, height: 48,
    fontFamily: "Inter", fontWeight: 400, fontSize: 36, fills: [ink(0, 0, 0)], ...more });
const emojiFile = (await figFormat.writeDocument(emojiGraph)).data;
await Bun.write(path + "-emoji.fig", emojiFile);
const emojiDrawn = [];
globalThis.OffscreenCanvas = class {
  constructor(width, height) { Object.assign(this, { width, height }); }
  getContext() {
    const { width, height } = this;
    let mark = 0;
    return { fillText(text) { if (!emojiDrawn.includes(text)) emojiDrawn.push(text); mark = emojiDrawn.indexOf(text) + 1; },
      getImageData: () => ({ data: new Uint8ClampedArray(width * height * 4).map((_, i) => [255, 0, 255 - mark * 10, 255][i % 4]) }) };
  }
};
try {
  const { graph } = await figFormat.readDocument({ name: "emoji.fig", data: emojiFile });
  const page = graph.getPages()[0].id, ids = [graph.getChildren(page)[0].id];
  await withHeadlessExport(async (renderer, ck) => {
    await renderer.prepareForExport(graph, page, ids);
    const { width, height, data } = renderNodesToPixels(ck, renderer, graph, page, ids, { scale: 1, trimTransparent: false });
    if (width !== 850 || height !== 340) throw Error("Unexpected size of the emoji reference");
    await Bun.write(path + "-emoji.rgba", data);
  });
} finally {
  delete globalThis.OffscreenCanvas;
}
await Bun.write(path + "-emoji.json", JSON.stringify(emojiDrawn));

// Missing fonts in nested, plain and hidden text, and a hidden text whose font
// the app does have. Core lists what the reopened page lacks.
{
  const graph = new SceneGraph(), page = graph.getPages()[0].id;
  const board = graph.createNode("FRAME", page, { name: "Board", width: 400, height: 200, fills: [ink(1, 1, 1)] });
  const card = graph.createNode("FRAME", board.id, { name: "Card", x: 10, y: 60, width: 300, height: 120, fills: [] });
  graph.createNode("TEXT", card.id, { name: "Mono", text: "Mono", x: 10, y: 5, width: 130, height: 24,
    fontFamily: "Roboto Mono", fontWeight: 400, fontSize: 16, fills: [ink(0, 0, 0)] });
  await Bun.write(path + "-font-parent.fig", (await figFormat.writeDocument(graph)).data);
}
const issueGraph = new SceneGraph(), issuePage = issueGraph.getPages()[0].id;
const issueBoard = issueGraph.createNode("FRAME", issuePage, { name: "Board", width: 400, height: 200, fills: [ink(1, 1, 1)] });
const issueOther = issueGraph.createNode("FRAME", issuePage, { name: "Other", x: 450, width: 200, height: 100, fills: [ink(1, 1, 1)] });
const issueCard = issueGraph.createNode("FRAME", issueBoard.id, { name: "Card", x: 10, y: 60, width: 300, height: 120, fills: [] });
for (const [name, parent, fontFamily, fontWeight, visible] of [["Inter", issueBoard.id, "Inter", 400, true], ["Hand", issueBoard.id, "Figma Hand", 400, true],
  ["Mono", issueCard.id, "Roboto Mono", 400, true], ["Mono too", issueOther.id, "Roboto Mono", 400, true],
  ["Gone", issueBoard.id, "Zeta Gone", 700, false], ["Black", issueBoard.id, "Inter", 900, false]])
  issueGraph.createNode("TEXT", parent, { name, text: name, x: 10, y: name === "Hand" ? 30 : 5, width: 130, height: 24,
    fontFamily, fontWeight, fontSize: 16, fills: [ink(0, 0, 0)], visible });
issueGraph.createNode("TEXT", issueGraph.createNode("FRAME", issueGraph.addPage("Fine").id, { name: "Fine", width: 100, height: 40,
  fills: [ink(1, 1, 1)] }).id, { name: "Fine", text: "Fine", fontFamily: "Inter", fontWeight: 400, fontSize: 20, width: 60, height: 24, fills: [ink(0, 0, 0)] });
// The same missing font on two pages.
const pairGraph = new SceneGraph();
for (const [i, page] of [pairGraph.getPages()[0], pairGraph.addPage("Two")].entries())
  pairGraph.createNode("TEXT", pairGraph.createNode("FRAME", page.id, { name: "Pair " + i, width: 200, height: 60, fills: [ink(1, 1, 1)] }).id,
    { name: "Quick", text: "Quick", fontFamily: "Roboto Mono", fontWeight: 400, fontSize: 36, width: 200, height: 60, fills: [ink(0, 0, 0)] });
const newGraph = new SceneGraph(), newBoard = newGraph.createNode("FRAME", newGraph.getPages()[0].id, { name: "New", width: 200, height: 60, fills: [ink(1, 1, 1)] });
newGraph.createNode("TEXT", newBoard.id, { name: "Quick", text: "Quick", fontFamily: "Noto Sans SC", fontWeight: 400, fontSize: 36, width: 200, height: 60, fills: [ink(0, 0, 0)] });
await Bun.write(path + "-font-new.fig", (await figFormat.writeDocument(newGraph)).data);
// Two fonts that are online.
const twoGraph = new SceneGraph(), twoBoard = twoGraph.createNode("FRAME", twoGraph.getPages()[0].id, { name: "Two", width: 200, height: 120, fills: [ink(1, 1, 1)] });
for (const [i, fontFamily] of ["Roboto Mono", "Noto Sans SC"].entries())
  twoGraph.createNode("TEXT", twoBoard.id, { name: fontFamily, text: i ? "世" : "Quick", y: 60 * i, fontFamily, fontWeight: 400, fontSize: 36, width: 200, height: 60, fills: [ink(0, 0, 0)] });
await Bun.write(path + "-font-two.fig", (await figFormat.writeDocument(twoGraph)).data);
// One of them on each page.
const laterGraph = new SceneGraph();
for (const [page, fontFamily, text] of [[laterGraph.getPages()[0], "Roboto Mono", "Quick"], [laterGraph.addPage("Later"), "Noto Sans SC", "世"]])
  laterGraph.createNode("TEXT", laterGraph.createNode("FRAME", page.id, { name: page.name, width: 200, height: 60, fills: [ink(1, 1, 1)] }).id,
    { name: fontFamily, text, fontFamily, fontWeight: 400, fontSize: 36, width: 200, height: 60, fills: [ink(0, 0, 0)] });
await Bun.write(path + "-font-later.fig", (await figFormat.writeDocument(laterGraph)).data);
await Bun.write(path + "-font-pair.fig", (await figFormat.writeDocument(pairGraph)).data);
const issueFile = (await figFormat.writeDocument(issueGraph)).data;
await Bun.write(path + "-font-issues.fig", issueFile);
async function listIssues(data) {
  const { graph } = await figFormat.readDocument({ name: "issues.fig", data });
  const page = graph.getPages()[0].id;
  await prepareGraphFonts(graph, [page]);
  return documentFontStatus(graph, page).issues.map(({ family, name, status, substituteFamily, nodeNames }) =>
    ({ family, name, status, substitute: substituteFamily, layers: nodeNames }));
}
await Bun.write(path + "-font-issues.json", JSON.stringify(await listIssues(issueFile)));
await Bun.write(path + "-faces-issues.json", JSON.stringify(await listIssues(faces.file)));

// A selectable text layer whose provider offers fewer than nine weights.
{
  const graph = new SceneGraph();
  graph.createNode("TEXT", graph.getPages()[0].id, { name: "Quick Mono", text: "Quick Mono",
    fontFamily: "Roboto Mono", fontWeight: 400, fontSize: 36, textAutoResize: "NONE",
    width: 600, height: 48, fills: [ink(0, 0, 0)] });
  await Bun.write(path + "-font-menu.fig", (await figFormat.writeDocument(graph)).data);
}

// Two lines that need a downloaded font, drawn by Core without and with one.
const { fontsource, split } = await import(process.env.EFFECTS.replace("engine/layer-effects.mjs", "tools/file/fontsource.mjs"));
const onlineGraph = new SceneGraph(), onlineBoard = onlineGraph.createNode("FRAME", onlineGraph.getPages()[0].id,
  { name: "Online", width: 850, height: 340, fills: [ink(1, 1, 1)] });
for (const [i, [text, fontFamily]] of [["Quick Mono", "Roboto Mono"], ["Hi 你好世界", "Inter"], ["Quick Inter", "Inter"]].entries())
  onlineGraph.createNode("TEXT", onlineBoard.id, { name: text, text, x: 10, y: 48 * i, width: 600, height: 48,
    fontFamily, fontWeight: 400, fontSize: 36, fills: [ink(0, 0, 0)] });
const onlineFile = (await figFormat.writeDocument(onlineGraph)).data;
await Bun.write(path + "-online.fig", onlineFile);
// Each layer brings characters from another file. The last one names a font
// that is not online either.
const manyGraph = new SceneGraph();
for (const [i, character] of [...split, "好世"].entries())
  manyGraph.createNode("TEXT", manyGraph.createNode("FRAME", manyGraph.getPages()[0].id, { name: "Many " + i, x: 100 * i,
    width: 90, height: 60, fills: [ink(1, 1, 1)] }).id, { name: character, text: character, width: 90, height: 60, fontSize: 36,
    fontFamily: i === split.length ? "Nope Sans" : "Inter", fontWeight: 400, fills: [ink(0, 0, 0)] });
await Bun.write(path + "-many-fonts.fig", (await figFormat.writeDocument(manyGraph)).data);
async function onlinePixels() {
  const { graph } = await figFormat.readDocument({ name: "online.fig", data: onlineFile });
  const page = graph.getPages()[0].id, ids = [graph.getChildren(page)[0].id];
  return withHeadlessExport(async (renderer, ck) => {
    await renderer.prepareForExport(graph, page, ids);
    return renderNodesToPixels(ck, renderer, graph, page, ids, { scale: 1, trimTransparent: false }).data;
  });
}
await Bun.write(path + "-online-off.rgba", await onlinePixels());
fontManager.setWebFontFetch(async url => {
  const file = await fontsource(url, "tests/fixtures/fonts");
  return file ? new Response(file.body, { headers: { "Content-Type": file.type } }) : new Response(null, { status: 404 });
});
fontManager.setOnlineFontProviders({ google: false, fontsource: true, bunny: false, fontshare: false });
await Bun.write(path + "-online.rgba", await onlinePixels());
fontManager.setOnlineFontProviders({ google: false, fontsource: false, bunny: false, fontshare: false });
fontManager.setWebFontFetch(null);

// Effects with known results, two effects in both orders, changed settings, a
// setting the port must not draw, then one small card for every effect it draws.
const everyGraph = new SceneGraph();
everyGraph.images.set(posterHash, posterBytes);
function filterCard(page, x, y, components, saved) {
  const effects = components.map(component => waveOf({ components: [component] }));
  const name = components.map(({ type }) => type).join(" ") || "Plain";
  const card = everyGraph.createNode("RECTANGLE", page, { name, x, y, width: 40, height: 20,
    fills: [saved ? ink(1, 0, 0) : imageFill(posterHash)], effects: effects.map(item => item.effect) });
  if (saved) everyGraph.images.set(effects.at(-1).shader.image, posterBytes);
  everyGraph.updateNode(card.id, { pluginData: withShaderPaints(card, card.fills, effects.map(item => item.shader), card.effects) });
}
const red = { color: "#ff0000", amount: 1, preserveLuminosity: false };
for (const [i, components] of [[], [{ type: "Invert" }], [{ type: "Grayscale" }], [{ type: "Twirl" }],
  [{ type: "Invert" }, { type: "Duotone" }], [{ type: "Duotone" }, { type: "Invert" }],
  [{ type: "Flip", props: { flipX: true } }], [{ type: "Tint", props: red }],
  [{ type: "BrightnessContrast", props: { brightness: -1 } }],
  [{ type: "Twirl", props: { center: { x: 0.2, y: 0.9 } } }]].entries())
  filterCard(everyGraph.getPages()[0].id, 60 * i, 0, components);
filterCard(everyGraph.addPage("Settings").id, 0, 0, [{ type: "Grayscale", props: { opacity: 0.5 } }], true);
const { layerEffects, drawableEffects } = await import(process.env.EFFECTS);
const { shaderFills, drawableFill } = await import(process.env.EFFECTS.replace("layer-effects", "shader-fills"));
const every = Object.keys(layerEffects);
// The settings tables must match the pinned library. They leave out fonts,
// custom shapes, layer references and lists of lights.
const { getAllShaders } = await import(process.cwd() + "/packages/core/node_modules/shaders/dist/registry.js");
const followsPointer = new Set(getAllShaders().filter(({ definition }) => definition.usesPointer).map(({ name }) => name));
if (!followsPointer.has("Particles")) throw Error("The library no longer marks pointer shaders");
const effectCatalog = new Map((await loadShaderCatalog()).map(item => [item.name, item]));
for (const [type, settings] of Object.entries({ ...layerEffects, ...shaderFills })) {
  const known = effectCatalog.get(type);
  if (known.filter !== type in layerEffects) throw Error(type + " is in the wrong table");
  if (followsPointer.has(type)) throw Error(type + " follows the pointer");
  const rules = known.props.filter(({ kind }) => !["other", "list"].includes(kind))
    .map(prop => [prop.key, type + "." + prop.key === "ObjectTracker.labelMode" ? ["none"] :
      prop.kind === "range" ? [prop.min, prop.max] : prop.kind === "select" ? prop.options.map(({ value }) => value) :
      { checkbox: "switch", color: "color", position: "point", stops: "stops" }[prop.kind]]);
  if (!Bun.deepEquals(Object.fromEntries(rules), settings, true)) throw Error("Settings of " + type + " differ from the library");
}
for (const [allowed, component] of [
  [true, { type: "Flip", props: {} }], [true, { type: "Tint", props: red }],
  [true, { type: "Tint", props: { color: "#12c45680" } }], [true, { type: "Twirl", props: { center: { x: -1, y: 2 } } }],
  [false, { type: "Ascii" }], [false, { type: "constructor" }], [false, { type: "Invert", id: "a" }],
  [false, { type: "Invert", children: [] }], [false, { type: "Invert", props: { maskSource: "a" } }],
  [false, { type: "Invert", props: { toString: 1 } }], [false, { type: "Tint", props: { color: "url(https://example.com)" } }],
  [false, { type: "Tint", props: { color: "red" } }], [false, { type: "Tint", props: { amount: "1" } }],
  [false, { type: "Tint", props: { amount: 1.1 } }], [false, { type: "Tint", props: { amount: null } }],
  [false, { type: "Twirl", props: { center: { x: 0 } } }], [false, { type: "Twirl", props: { center: { x: 0, y: 99 } } }],
  [false, { type: "Twirl", props: { center: { x: 0, y: 0, url: "a" } } }], [false, { type: "Twirl", props: { edges: "other" } }],
  [false, { type: "DisplacementMap", props: { source: "https://example.com/a.png" } }],
  [false, { type: "ObjectTracker", props: { labelMode: "dimensions" } }],
]) if (drawableEffects({ components: [component] }) !== allowed) throw Error("Wrong answer for " + JSON.stringify(component));
const blackWhite = [{ color: "#000000", position: 0 }, { color: "#ffffff", position: 1 }];
const gradientOf = stops => [{ type: "LinearGradient", props: { stops } }];
for (const [allowed, components] of [
  [true, [{ type: "Aurora" }]], [true, gradientOf(blackWhite)], [true, [{ type: "SolidColor" }, { type: "Invert" }, { type: "Circle" }]],
  [true, Array(8).fill({ type: "Circle" })], [false, Array(9).fill({ type: "Circle" })], [false, []],
  [false, [{ type: "Invert" }, { type: "SolidColor" }]], [false, [{ type: "SolidColor" }, { type: "Ascii" }]],
  [false, [{ type: "ImageTexture", props: { url: "https://example.com/a.png" } }]], [false, [{ type: "WebcamTexture" }]],
  [false, [{ type: "Text" }]], [false, [{ type: "SolidColor" }, { type: "Particles" }]], [false, [{ type: "Chrome", props: { shape: "{}" } }]], [false, gradientOf(null)],
  [false, gradientOf(blackWhite.slice(1))], [false, gradientOf(Array(9).fill(blackWhite[0]))],
  [false, gradientOf([blackWhite[0], { color: "red", position: 1 }])], [false, gradientOf([blackWhite[0], { ...blackWhite[1], position: 2 }])],
  [false, gradientOf([blackWhite[0], { ...blackWhite[1], url: "a" }])],
]) if (drawableFill({ components }) !== allowed) throw Error("Wrong answer for fill " + JSON.stringify(components));
for (let i = 0; i < every.length; i += 16) {
  const page = everyGraph.addPage("Every " + (i / 16 + 1)).id;
  every.slice(i, i + 16).forEach((type, n) => filterCard(page, 60 * (n % 4), 30 * Math.floor(n / 4), [{ type }]));
}
await Bun.write(path + "-every.fig", (await figFormat.writeDocument(everyGraph)).data);

// Shader fills with known colors, one the port must not draw, then every kind.
const fillsGraph = new SceneGraph();
function shaderCard(page, x, y, components, saved, width = 40, height = 20) {
  const { paint, shader } = createShaderPaint({ components });
  if (saved) fillsGraph.images.set(shader.image, posterBytes);
  const card = fillsGraph.createNode("RECTANGLE", page, { name: components.map(({ type }) => type).join(" "),
    x, y, width, height, fills: [paint] });
  fillsGraph.updateNode(card.id, { pluginData: withShaderPaints(card, card.fills, [shader]) });
}
for (const [i, components] of [
  [{ type: "SolidColor", props: { color: "#ff0000" } }],
  [{ type: "SolidColor", props: { color: "#ffffff" } }, { type: "Invert" }],
  gradientOf(blackWhite),
  [{ type: "SolidColor", props: { color: "#ffffff" } }, { type: "ImageTexture", props: { url: "https://example.com/a.png" } }],
].entries()) shaderCard(fillsGraph.getPages()[0].id, 60 * i, 0, components, true);
const fillTypes = Object.keys(shaderFills);
// Smaller cards show no DotGrid.
for (let i = 0; i < fillTypes.length; i += 22) {
  const page = fillsGraph.addPage("Fills " + (i / 22 + 1)).id;
  fillTypes.slice(i, i + 22).forEach((type, n) => shaderCard(page, 100 * (n % 6), 70 * Math.floor(n / 6), [{ type }], false, 80, 50));
}
await Bun.write(path + "-fills.fig", (await figFormat.writeDocument(fillsGraph)).data);

const atlas = new SceneGraph();
const field = atlas.createNode("FRAME", atlas.getPages()[0].id, {
  width: 848, height: 460, fills: [ink(0.06, 0.08, 0.12)],
});
for (const [i, type] of [
  "Aurora", "Swirl", "Marble", "Plasma", "Voronoi", "Stripes", "Checkerboard", "ColorWheel",
  "Aurora", "ImageTexture",
].entries()) {
  const component = i === 8 ? { type, props: { opacity: 0.5 } } : { type };
  const { paint, shader } = createShaderPaint({ components: [component] });
  atlas.images.set(shader.image, posterBytes);
  const card = atlas.createNode("RECTANGLE", field.id, {
    name: type, x: 12 + i % 4 * 208, y: 12 + Math.floor(i / 4) * 148,
    width: 200, height: 140, fills: [paint],
  });
  atlas.updateNode(card.id, { pluginData: withShaderPaints(card, [paint], [shader]) });
}
await Bun.write(path + "-procedural.fig", (await figFormat.writeDocument(atlas)).data);
await writeTextShadows();
