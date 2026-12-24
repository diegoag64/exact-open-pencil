import { LABEL_FONT_SIZE, SIZE_FONT_SIZE } from "@open-pencil/core/constants";
// Run inside the pinned checkout. The reference draws both layers together,
// independently of the port's per-layer worker images.
import { DEFAULT_ACCENT, accentBaseColor, deriveAccentPalette } from "./src/app/shell/accent/palette.ts";
import { SkiaRenderer } from "@open-pencil/core/canvas";
import { getCanvasKit } from "@open-pencil/core/canvaskit";
import { figFormat } from "@open-pencil/core/io";
import { SceneGraph } from "@open-pencil/scene-graph";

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
      if (layer === "hover") renderer.render(graph, new Set(), { hoveredNodeId: back.id }, 1, "full");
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
      } finally {
        image.delete();
      }
    }
  } finally {
    renderer.destroy();
  }
}
await Bun.write(path + ".json", JSON.stringify(expected));
