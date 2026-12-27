// Run inside the disposable export so both paths use the same CanvasKit.
import assert from "node:assert/strict";
import { getCanvasKit } from "@open-pencil/core/canvaskit";
import { SkiaRenderer } from "@open-pencil/core/canvas";
import { fontManager } from "@open-pencil/core/text";
import { SceneGraph } from "@open-pencil/scene-graph";
import { textVerticalOffset } from "@open-pencil/scene-graph/text";

const { measureInk, alignedInk } = await import(process.env.INK);
const family = "Small Caps Test", width = 480, height = 120;
const ck = await getCanvasKit();
const renderer = new SkiaRenderer(ck, ck.MakeSurface(width, height));
fontManager.setOnlineFontProviders({ google: false, fontsource: false, bunny: false, fontshare: false });

function drawScene(surface, graph, page, setup = () => {}) {
  renderer.pageId = page;
  const canvas = surface.getCanvas();
  canvas.save();
  try {
    canvas.clear(ck.TRANSPARENT);
    setup(canvas);
    renderer.renderSceneToCanvas(canvas, graph, page);
  } finally {
    canvas.restore();
  }
}

function snapshot(surface, check) {
  surface.flush();
  const image = surface.makeImageSnapshot();
  try {
    return check(image);
  } finally {
    image.delete();
  }
}

function inkPixels(image, threshold) {
  const width = image.width(), height = image.height();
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
}

// These glyphs have edges at multiples of five, so at 120% the comparison
// measures clipping rather than a half-covered edge from two rasterizers.
const zoom = 1.2;

function withSurface(width, height, draw) {
  const surface = ck.MakeSurface(width, height);
  assert.ok(surface);
  try {
    return draw(surface);
  } finally {
    surface.delete();
  }
}

function zoomedInk(graph, page, crop, rows, proof) {
  return withSurface(width * zoom, height * zoom, surface => {
    const canvas = surface.getCanvas();
    drawScene(surface, graph, page, canvas => canvas.scale(zoom, zoom));
    const reference = snapshot(surface, image => inkPixels(image, 127));
    assert.equal(reference.rows, rows * zoom);
    return withSurface(crop.maxX - crop.minX, crop.maxY - crop.minY, layer => {
      // The worker paints the aligned crop at 1× and the canvas scales the bitmap.
      drawScene(layer, graph, page, canvas => canvas.translate(-crop.minX, -crop.minY));
      snapshot(layer, bitmap => {
        canvas.clear(ck.TRANSPARENT);
        canvas.save();
        canvas.scale(zoom, zoom);
        canvas.drawImageOptions(bitmap, crop.minX, crop.minY, ck.FilterMode.Linear, ck.MipmapMode.None);
        canvas.restore();
        const composited = snapshot(surface, image => inkPixels(image, 127));
        assert.deepEqual(composited, reference, `Composited ${zoom}× small-cap ink`);
        if (proof) {
          proofPanel(proof, bitmap, crop, 1, 0);
          proofPanel(proof, bitmap, crop, zoom, 116);
        }
      });
      return reference;
    });
  });
}

function proofPanel(surface, bitmap, crop, scale, y) {
  const canvas = surface.getCanvas(), outline = new ck.Paint();
  try {
    outline.setColor(ck.Color(24, 103, 206));
    outline.setStyle(ck.PaintStyle.Stroke);
    outline.setStrokeWidth(1);
    const x = 18 + crop.minX * scale, top = y + crop.minY * scale;
    canvas.save();
    canvas.translate(x, top);
    canvas.scale(scale, scale);
    canvas.drawImageOptions(bitmap, 0, 0, ck.FilterMode.Linear, ck.MipmapMode.None);
    canvas.restore();
    canvas.drawRect([x, top, x + bitmap.width() * scale, top + bitmap.height() * scale], outline);
  } finally {
    outline.delete();
  }
}

const off = tag => [{ tag, enabled: false }];
const middle = style => ({ styleRuns: [{ start: 1, length: 1, style }] });
const proofPath = process.env.TEXT_INK_PNG;
let proofBytes;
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
  for (const [layout, threshold, scaled] of [
    [{ width }, 127],
    [{ width: 479.5, textAlignHorizontal: "CENTER" }, 0],
    [{ width, height: 119.5, textAlignVertical: "CENTER" }, 0, true],
  ]) {
    for (const [text, textCase, rows, options = {}] of cases) {
      const graph = new SceneGraph(), page = graph.getPages()[0].id;
      const node = graph.createNode("TEXT", page, { text, textCase, fontFamily: family, fontSize: 100, height, ...layout, ...options });
      drawScene(renderer.surface, graph, page);
      const reference = snapshot(renderer.surface, image => inkPixels(image, threshold));
      assert.equal(reference.rows, rows);
      const before = structuredClone([node.textCase, node.fontFeatures, node.styleRuns]);
      const crop = alignedInk(measureInk(renderer, node));
      if (scaled) {
        const paragraph = renderer.buildParagraph(node);
        try {
          assert.ok(!Number.isInteger(textVerticalOffset(node, paragraph.getHeight())), "Expected a fractional vertical offset");
        } finally {
          paragraph.delete();
        }
        let measured;
        if (proofPath && text === "abc" && textCase === "SMALL_CAPS" && !Object.keys(options).length) {
          proofBytes = withSurface(230, 245, proof => {
            proof.getCanvas().clear(ck.WHITE);
            measured = zoomedInk(graph, page, crop, rows, proof);
            return snapshot(proof, image => image.encodeToBytes());
          });
        } else {
          measured = zoomedInk(graph, page, crop, rows);
        }
        console.log("vertical", node.height, text, textCase, JSON.stringify(options), rows, JSON.stringify(crop),
          "zoom", zoom, measured.rows, JSON.stringify(measured.bounds));
      } else {
        console.log(layout.width, text, textCase, JSON.stringify(options), rows, JSON.stringify(crop));
      }
      assert.deepEqual(crop, reference.bounds, JSON.stringify({ text, textCase, layout, options, crop, reference }));
      assert.deepEqual([node.textCase, node.fontFeatures, node.styleRuns], before);
    }
  }
  if (proofPath) await Bun.write(proofPath, proofBytes);
} finally {
  renderer.destroy();
}
