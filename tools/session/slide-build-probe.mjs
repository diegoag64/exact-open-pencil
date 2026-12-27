import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { getCanvasKit } from "@open-pencil/core/canvaskit";
import { SkiaRenderer } from "@open-pencil/core/canvas";
import { bindDocument } from "../../engine/session.mjs";
import { slideBuildDocument } from "./motion.mjs";

const { graph, page, slide } = slideBuildDocument();
const view = bindDocument("slide build pixels", graph).attach("reader", "read");
const ck = await getCanvasKit();
const { width, height } = slide;
const surface = ck.MakeSurface(width, height);
assert.ok(surface, "slide build surface");
const renderer = new SkiaRenderer(ck, surface);
const canvas = surface.getCanvas();
const frames = [
  [0, 0, [[41, 55, [255, 255, 255]], [161, 55, [255, 255, 255]], [221, 55, [0, 0, 0]]]],
  [0, 0.5, [[41, 55, [255, 127, 127]], [161, 55, [255, 255, 255]]]],
  [1, 0.9, [[41, 55, [255, 0, 0]], [101, 15, [25, 140, 25]], [101, 65, [255, 255, 255]],
    [161, 55, [255, 255, 255]]]],
  [1, 1.5, [[101, 55, [0, 128, 0]], [161, 55, [127, 127, 255]]]],
  [2, 1, [[161, 55, [0, 0, 255]], [221, 55, [255, 255, 255]]]],
];
const gap = 4;
const strip = ck.MakeSurface(width, height * frames.length + gap * (frames.length - 1));
assert.ok(strip, "slide build strip surface");
strip.getCanvas().clear(ck.Color4f(0.85, 0.85, 0.85, 1));
const negative = process.argv.includes("--negative-control");
try {
  for (const [i, [clicks, time, checks]] of frames.entries()) {
    const { build } = view.samplePresentation(0, 0, { clicks, time: negative ? 0 : time });
    assert.ok(build, "held presentation build sample");
    const layerMotion = new Map(build.layers.map(({ id, ...layer }) => [id, layer]));
    canvas.clear(ck.WHITE);
    renderer.renderSceneToCanvas(canvas, graph, page.id, { layerMotion, playing: true });
    surface.flush();
    const image = surface.makeImageSnapshot();
    try {
      for (const [x, y, rgb] of checks) {
        const pixel = image.readPixels(x, y, {
          width: 1, height: 1, colorType: ck.ColorType.RGBA_8888,
          alphaType: ck.AlphaType.Unpremul, colorSpace: ck.ColorSpace.SRGB,
        });
        assert.ok(pixel, "read slide build pixel");
        assert.equal(pixel[3], 255);
        assert.ok(rgb.every((channel, i) => Math.abs(pixel[i] - channel) <= 1),
          `build pixel at (${x}, ${y}), ${clicks} clicks + ${time} s: ${pixel} versus ${rgb}`);
      }
      strip.getCanvas().drawImage(image, 0, i * (height + gap));
    } finally {
      image.delete();
    }
    console.log(`PASS slide build pixels at ${clicks} clicks + ${time} s`);
  }
  if (process.env.SLIDE_BUILD_SCREENSHOT) {
    strip.flush();
    const image = strip.makeImageSnapshot();
    try {
      await writeFile(process.env.SLIDE_BUILD_SCREENSHOT, image.encodeToBytes(ck.ImageFormat.PNG, 100));
    } finally {
      image.delete();
    }
  }
} finally {
  strip.delete();
  renderer.destroy();
}
