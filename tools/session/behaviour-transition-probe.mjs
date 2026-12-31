import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { chromium } from "@playwright/test";
import { resolvePlayState } from "@open-pencil/core";
import { getCanvasKit } from "@open-pencil/core/canvaskit";
import { SkiaRenderer } from "@open-pencil/core/canvas";
import { figFormat } from "@open-pencil/core/io";
import { behaviourControls, transitionCSS } from "@open-pencil/dom-css/export";
import { findLayerByPath, layerPath, readBehaviour, resolveTransition } from "@open-pencil/scene-graph/behaviours";
import { easingPosition } from "@open-pencil/scene-graph/variables";
import { openArchive } from "../../engine/archive.mjs";
import { createBehaviourSession } from "../../engine/behaviours.mjs";
import { behaviourTransitionDocument } from "./behaviour-transition-fixture.mjs";

const fixture = behaviourTransitionDocument();
const input = (await figFormat.writeDocument(fixture.graph)).data;
const source = await openArchive(input);
const graph = source.graph;
const named = (scene, name) => [...scene.getAllNodes()].find(node => node.name === name);
const root = named(graph, fixture.root.name);
const owner = named(graph, fixture.set.name);
const pageId = root.parentId;
const controls = behaviourControls(graph, root.id);
const [path] = controls.keys();
const instance = findLayerByPath(graph, root.id, path);
const css = transitionCSS(resolveTransition(graph, readBehaviour(owner), instance.id));
const clocks = [0, 0.2, 0.4];
const browser = await chromium.launch({ headless: true });
let oracle, reverse;
try {
  const page = await browser.newPage();
  ({ oracle, reverse } = await page.evaluate(async ({ css, clocks }) => {
    const thumb = document.body.appendChild(document.createElement("div"));
    Object.assign(thumb.style, {
      opacity: "0.25", transitionProperty: "all",
      transitionDuration: css.duration, transitionTimingFunction: css.easing,
    });
    getComputedStyle(thumb).opacity;
    thumb.style.opacity = "1";
    getComputedStyle(thumb).opacity;
    const [animation] = thumb.getAnimations();
    if (!(animation instanceof CSSTransition) || animation.transitionProperty !== "opacity")
      throw Error("missing reference opacity transition");
    animation.pause();
    await animation.ready;
    const oracle = clocks.map(time => {
      animation.currentTime = time * 1000;
      return Number(getComputedStyle(thumb).opacity);
    });
    animation.currentTime = 200;
    getComputedStyle(thumb).opacity;
    thumb.style.opacity = "0.25";
    getComputedStyle(thumb).opacity;
    const [reversal] = thumb.getAnimations();
    if (!(reversal instanceof CSSTransition) || reversal === animation)
      throw Error("missing reference reversal");
    reversal.pause();
    await reversal.ready;
    const duration = reversal.effect.getTiming().duration / 1000;
    const opacities = [0, 0.1, duration].map(time => {
      reversal.currentTime = time * 1000;
      return Number(getComputedStyle(thumb).opacity);
    });
    return { oracle, reverse: { duration, opacities } };
  }, { css, clocks }));
} finally {
  await browser.close();
}
assert.deepEqual([oracle[0], oracle[2]], [0.25, 1]);
assert.ok(oracle[1] > 0.625 && oracle[1] < 1, "reference midpoint must be eased, not linear or settled");

const playback = createBehaviourSession(graph, root.id, {
  behaviourControls, resolvePlayState, resolveTransition, easingPosition, findLayerByPath, layerPath,
});
const project = (scene, id, overrides) => {
  const prefix = layerPath(scene, pageId, id);
  return resolvePlayState(scene, pageId, new Map([...overrides].map(([path, value]) =>
    [path ? prefix + "/" + path : prefix, value])));
};
const ck = await getCanvasKit();
const { width, height } = root;
const surface = ck.MakeSurface(width, height);
const gap = 4;
const strip = ck.MakeSurface(width * clocks.length + gap * (clocks.length - 1), height);
assert.ok(surface && strip, "Skia surfaces");
const renderer = new SkiaRenderer(ck, surface);
const canvas = surface.getCanvas();
strip.getCanvas().clear(ck.Color4f(0.85, 0.85, 0.85, 1));
function savedDesign(scene) {
  return scene.getPages().map(page => scene.flattenTree(page.id).map(({ node }) => {
    const { id, parentId, childIds, componentId, name, opacity, pluginData } = node;
    return { id, parentId, childIds, componentId, name, opacity, pluginData };
  }));
}

try {
  const before = savedDesign(graph);
  assert.equal(playback.trigger(path, "click").checked, true);
  for (const [index, time] of clocks.entries()) {
    const sample = playback.sampleGraph(project, time);
    assert.equal(sample.time, time);
    assert.equal(sample.duration, 0.4);
    const thumb = findLayerByPath(sample.preview, root.id, path + "/Thumb");
    assert.ok(Math.abs(thumb.opacity - oracle[index]) < 1e-5,
      `CSS vs scene opacity at ${time}s: ${oracle[index]} vs ${thumb.opacity}`);
    assert.ok(Math.abs(sample.progress - (oracle[index] - 0.25) / 0.75) < 1e-5,
      `CSS vs sample progress at ${time}s`);
    canvas.clear(ck.WHITE);
    canvas.save();
    canvas.translate(-root.x, -root.y);
    renderer.renderSceneToCanvas(canvas, sample.preview, pageId);
    canvas.restore();
    surface.flush();
    const image = surface.makeImageSnapshot();
    try {
      const pixel = image.readPixels(instance.x + thumb.x + thumb.width / 2, instance.y + thumb.y + thumb.height / 2, {
        width: 1, height: 1, colorType: ck.ColorType.RGBA_8888,
        alphaType: ck.AlphaType.Unpremul, colorSpace: ck.ColorSpace.SRGB,
      });
      const grey = Math.round(255 * (1 - oracle[index]));
      assert.ok(pixel && pixel[3] === 255 && [0, 1, 2].every(channel => Math.abs(pixel[channel] - grey) <= 1),
        `expected ${grey},${grey},${grey},255 at ${time}s; got ${pixel}`);
      strip.getCanvas().drawImage(image, index * (width + gap), 0);
      console.log(`PASS ${time}s: CSS opacity ${oracle[index]}, Skia RGBA ${pixel}`);
    } finally {
      image.delete();
    }
  }
  assert.equal(playback.trigger(path, "Enter", 0.2, project).checked, false);
  assert.ok(reverse.duration > 0.1 && reverse.duration < 0.4, "CSS shortens the reverse transition");
  for (const [index, time] of [0, 0.1, reverse.duration + 1e-5].entries()) {
    const sample = playback.sampleGraph(project, time);
    assert.ok(Math.abs(sample.duration - reverse.duration) < 1e-5, "CSS vs reverse duration");
    const thumb = findLayerByPath(sample.preview, root.id, path + "/Thumb");
    assert.ok(Math.abs(thumb.opacity - reverse.opacities[index]) < 1e-5,
      `CSS vs reverse opacity at ${time}s: ${reverse.opacities[index]} vs ${thumb.opacity}`);
    console.log(`PASS reverse ${time}s: CSS opacity ${reverse.opacities[index]}, duration ${reverse.duration}s`);
  }
  assert.deepEqual(savedDesign(graph), before);
  const saved = await openArchive((await source.save()).data);
  try {
    assert.deepEqual(savedDesign(saved.graph), before);
    console.log("PASS saved and reopened FIG retains authored layers, opacity and behaviour metadata");
  } finally {
    saved.close();
  }
  if (process.env.BEHAVIOUR_TRANSITION_SCREENSHOT) {
    strip.flush();
    const image = strip.makeImageSnapshot();
    try {
      await writeFile(process.env.BEHAVIOUR_TRANSITION_SCREENSHOT, image.encodeToBytes(ck.ImageFormat.PNG, 100));
    } finally {
      image.delete();
    }
  }
} finally {
  playback.close();
  source.close();
  renderer.destroy();
  strip.delete();
}
