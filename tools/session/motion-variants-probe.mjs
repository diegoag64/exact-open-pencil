import assert from "node:assert/strict";
import { copyFile, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { addMotionVariants, checkEasings, checkPresets, checkTrims, clocks, easings,
  motionLayerReader, motionPixelChecks, motionPixelColor, stageSize } from "./motion-variants-fixture.mjs";

const args = process.argv.slice(2);
const negative = args.find(arg => arg.startsWith("--negative-control="))?.split("=")[1];
assert.ok(negative === undefined || ["easing", "trim"].includes(negative), "unknown negative control");
const screenshot = args.find(arg => arg === "--screenshot" || arg.startsWith("--screenshot="));
const source = resolve(".parity/source");
const work = await mkdtemp(resolve(".parity", "motion-variants-"));
const load = spec => import(Bun.resolveSync(spec, source));

try {
  await mkdir(work + "/engine");
  await copyFile("engine/motion.mjs", work + "/engine/motion.mjs");
  await symlink(source + "/node_modules", work + "/node_modules", "dir");
  const { sampleMotion } = await import(work + "/engine/motion.mjs");
  const { SceneGraph } = await load("@open-pencil/scene-graph");
  const { createSlidePlayer } = await load("@open-pencil/core/present");
  const { getCanvasKit } = await load("@open-pencil/core/canvaskit");
  const { SkiaRenderer } = await load("@open-pencil/core/canvas");
  const graph = new SceneGraph();
  const { page, frame } = addMotionVariants(graph, negative === "easing");
  const before = JSON.stringify([...graph.getAllNodes()]);
  const player = createSlidePlayer(graph, [frame.id]);
  player.start(10);
  const samples = new Map();
  for (const time of [0, 0.25, 0.5, 0.75, 1]) {
    const sample = sampleMotion(graph, page.id, frame.id, time, () => false);
    assert.equal(sample.time, time);
    assert.deepEqual(sample.layers, [...player.sceneAt(10 + time).motion].map(([id, layer]) => ({ id, ...layer })),
      "held sample matches the Core slide player at " + time);
    samples.set(time, sample);
  }
  const named = motionLayerReader(graph, frame.id, time => samples.get(time));
  checkEasings(named, assert.deepEqual);
  checkPresets(named, assert.deepEqual);
  checkTrims(named, assert.deepEqual);
  console.log("PASS held easing, ordered preset and stroke trim values match the Core slide player");

  const ck = await getCanvasKit();
  const { width, height } = stageSize;
  const surface = ck.MakeSurface(width, height);
  assert.ok(surface, "Core motion surface");
  const renderer = new SkiaRenderer(ck, surface);
  const snapshots = [];
  try {
    const canvas = surface.getCanvas();
    for (const time of clocks) {
      const motion = new Map(samples.get(time).layers.map(({ id, ...layer }) => [id, layer]));
      if (negative === "trim" && time === 0.5) {
        const line = graph.flattenTree(frame.id).map(({ node }) => node).find(node => node.name === "Draw trim");
        delete motion.get(line.id).trim;
      }
      canvas.clear(ck.WHITE);
      renderer.renderSceneToCanvas(canvas, graph, page.id, { motion });
      surface.flush();
      const image = surface.makeImageSnapshot();
      snapshots.push(image);
      for (const [x, y, expected, label] of motionPixelChecks(time)) {
        const rgba = image.readPixels(x, y, {
          width: 1, height: 1, colorType: ck.ColorType.RGBA_8888,
          alphaType: ck.AlphaType.Unpremul, colorSpace: ck.ColorSpace.SRGB,
        });
        assert.ok(rgba, "read Core pixel");
        assert.equal(motionPixelColor(rgba), expected, label + " at " + time + " s, RGBA " + [...rgba]);
      }
      console.log("PASS Core pixels at " + time + " s");
    }
    assert.equal(JSON.stringify([...graph.getAllNodes()]), before, "sampling and drawing leave stored layers unchanged");
    if (screenshot) {
      const path = resolve(process.env.PORT_ROOT ?? ".", screenshot.split("=")[1] ?? "evidence/0303-motion-variants.png");
      await writeStrip(ck, snapshots, path);
      console.log("Wrote " + path);
    }
  } finally {
    for (const image of snapshots) image.delete();
    renderer.destroy();
  }
} finally {
  await rm(work, { recursive: true, force: true });
}

async function writeStrip(ck, snapshots, destination) {
  const { width, height } = stageSize;
  const gap = 12, header = 38;
  const strip = ck.MakeSurface(width * clocks.length + gap * (clocks.length + 1), height + header + gap);
  assert.ok(strip, "proof strip surface");
  const typeface = ck.Typeface.MakeFreeTypeFaceFromData(await readFile(source + "/packages/core/assets/InterVariable.ttf"));
  assert.ok(typeface, "proof strip typeface");
  const font = new ck.Font(typeface, 10);
  const heading = new ck.Font(typeface, 16);
  const paint = new ck.Paint();
  try {
    const canvas = strip.getCanvas();
    canvas.clear(ck.Color4f(0.91, 0.94, 0.97, 1));
    paint.setAntiAlias(true);
    paint.setColor(ck.Color4f(0.13, 0.2, 0.29, 1));
    for (const [i, image] of snapshots.entries()) {
      const x = gap + i * (width + gap);
      canvas.drawImage(image, x, header);
      canvas.drawText(clocks[i] + " s", x + 9, 25, paint, heading);
      const labels = ["Linear", "Ease in", "Ease out", "Ease in-out", "Custom cubic", "Hold", "Gentle spring"];
      for (const [row, label] of labels.entries())
        canvas.drawText(label, x + 9, header + 21 + row * 21, paint, font);
      for (const [label, y] of [["Preset box", 191], ["Explicit trim", 212], ["Draw trim", 234], ["Travel trim", 256]])
        canvas.drawText(label, x + 9, header + y, paint, font);
    }
    strip.flush();
    const image = strip.makeImageSnapshot();
    try {
      const png = image.encodeToBytes(ck.ImageFormat.PNG, 100);
      assert.ok(png, "encoded proof strip");
      await writeFile(destination, png);
    } finally {
      image.delete();
    }
  } finally {
    paint.delete();
    heading.delete();
    font.delete();
    typeface.delete();
    strip.delete();
  }
}
