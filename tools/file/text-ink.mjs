// Run inside the disposable export so both paths use the same CanvasKit.
import assert from "node:assert/strict";
import { getCanvasKit } from "@open-pencil/core/canvaskit";
import { SkiaRenderer } from "@open-pencil/core/canvas";
import { fontManager } from "@open-pencil/core/text";
import { SceneGraph } from "@open-pencil/scene-graph";

const { measureInk, alignedInk } = await import(process.env.INK);
const family = "Small Caps Test", width = 480, height = 120;
const ck = await getCanvasKit();
const renderer = new SkiaRenderer(ck, ck.MakeSurface(width, height));
fontManager.setOnlineFontProviders({ google: false, fontsource: false, bunny: false, fontshare: false });

function uncropped(graph, page, threshold) {
  renderer.pageId = page;
  const canvas = renderer.surface.getCanvas();
  canvas.clear(ck.TRANSPARENT);
  renderer.renderSceneToCanvas(canvas, graph, page);
  renderer.surface.flush();
  const image = renderer.surface.makeImageSnapshot();
  try {
    const data = image.readPixels(0, 0, {
      width, height, colorType: ck.ColorType.RGBA_8888,
      alphaType: ck.AlphaType.Unpremul, colorSpace: ck.ColorSpace.SRGB,
    });
    let minX = width, minY = height, maxX = 0, maxY = 0, rows = 0;
    for (let y = 0; y < height; y++) {
      let painted = false;
      for (let x = 0; x < width; x++) {
        if (data[(y * width + x) * 4 + 3] <= threshold) continue;
        painted = true;
        minX = Math.min(minX, x);
        maxX = Math.max(maxX, x + 1);
      }
      if (painted) {
        minY = Math.min(minY, y);
        maxY = y + 1;
        rows++;
      }
    }
    return { rows, bounds: { minX, minY, maxX, maxY } };
  } finally {
    image.delete();
  }
}

const off = tag => [{ tag, enabled: false }];
const middle = style => ({ styleRuns: [{ start: 1, length: 1, style }] });
try {
  await fontManager.markLoaded(family, "Regular", await Bun.file(process.env.FONT).arrayBuffer());
  await renderer.loadFonts();
  const cases = [
    ["abc", "ORIGINAL", 50],
    ["abc", "SMALL_CAPS", 60],
    ["ABC", "SMALL_CAPS", 70],
    ["ABC", "SMALL_CAPS_FORCED", 60],
    ["abc", "SMALL_CAPS", 60, { fontFeatures: off("SMCP") }],
    ["ABC", "SMALL_CAPS_FORCED", 60, middle({ fontFeatures: off("C2SC") })],
    ["abc", "ORIGINAL", 60, middle({ textCase: "SMALL_CAPS" })],
    ["abc", "SMALL_CAPS", 60, middle({ textCase: "ORIGINAL" })],
    ["ABC", "SMALL_CAPS_FORCED", 70, middle({ textCase: "ORIGINAL" })],
  ];
  // Keep the pinned row threshold for the original boxes. At fractional
  // origins even the faint edge pixels must fit inside the outward crop.
  for (const [layout, threshold] of [
    [{ width }, 127],
    [{ width: 479.5, textAlignHorizontal: "CENTER" }, 0],
  ]) {
    for (const [text, textCase, rows, options = {}] of cases) {
      const graph = new SceneGraph(), page = graph.getPages()[0].id;
      const node = graph.createNode("TEXT", page, { text, textCase, fontFamily: family, fontSize: 100, ...layout, height, ...options });
      const reference = uncropped(graph, page, threshold);
      assert.equal(reference.rows, rows);
      const before = structuredClone([node.textCase, node.fontFeatures, node.styleRuns]);
      const crop = alignedInk(measureInk(renderer, node));
      assert.deepEqual(crop, reference.bounds, JSON.stringify({ text, textCase, options, crop, reference }));
      assert.deepEqual([node.textCase, node.fontFeatures, node.styleRuns], before);
      console.log(layout.width, text, textCase, JSON.stringify(options), rows, JSON.stringify(crop));
    }
  }
} finally {
  renderer.destroy();
}
