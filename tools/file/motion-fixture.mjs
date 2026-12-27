import assert from "node:assert/strict";
import { figFormat } from "@open-pencil/core/io";
import { computeAllLayouts } from "@open-pencil/core/layout";
import { SceneGraph } from "@open-pencil/scene-graph";
import { defaultLayerAnimation } from "@open-pencil/scene-graph/slides";

const folder = process.env.MOTION_CAPTURE;
const fig = name => Bun.file(folder + "/" + name + ".fig");

if (process.argv.includes("compare")) {
  async function savedLayers(name) {
    const { graph } = await figFormat.readDocument({ name: name + ".fig", data: await fig(name).arrayBuffer() });
    const [page] = graph.getPages();
    return graph.flattenTree(page.id).map(({ node: { id, parentId, name, x, y, width, height,
      opacity, text, textAutoResize, keyframeTracks, motionPresets, timeline, animation } }) =>
      ({ id, parentId, name, x, y, width, height, opacity, text, textAutoResize, keyframeTracks, motionPresets, timeline, animation }));
  }
  assert.deepEqual(await savedLayers("after"), await savedLayers("before"));
  assert.deepEqual(await savedLayers("presentation-after"), await savedLayers("presentation-before"));
  assert.deepEqual(await savedLayers("builds-after"), await savedLayers("builds-before"));
  assert.deepEqual(await savedLayers("variants-after"), await savedLayers("variants-before"));
  console.log("PASS saved FIG layer geometry, text, opacity and motion are unchanged");
} else {
  const solid = (r, g, b) => ({ type: "SOLID", color: { r, g, b, a: 1 }, opacity: 1, visible: true });
  const track = (from, to) => ({
    operation: "SET",
    keyframes: [from, to].map((value, time) => ({
      time, value: { type: "FLOAT", value }, easing: { easing: "LINEAR" },
    })),
  });
  const graph = new SceneGraph();
  const [page] = graph.getPages();
  const frame = graph.createNode("FRAME", page.id, {
    name: "Motion stage", width: 480, height: 120, layoutMode: "HORIZONTAL",
    primaryAxisSizing: "FIXED", counterAxisSizing: "FIXED", fills: [solid(1, 1, 1)],
    timeline: { duration: 1, autoplay: false, loop: false, muted: false },
  });
  graph.createNode("RECTANGLE", frame.id, {
    name: "Animated", width: 100, height: 40, fills: [solid(0, 0, 1)],
    keyframeTracks: { width: track(100, 200), opacity: track(0, 1), "motion/translationY": track(0, 40) },
  });
  graph.createNode("RECTANGLE", frame.id, { name: "Pushed", width: 50, height: 40, fills: [solid(1, 0, 0)] });
  graph.createNode("TEXT", frame.id, {
    name: "Wrapping label", text: "One two three", fontFamily: "Inter", fontSize: 20,
    width: 55, height: 72, textAutoResize: "HEIGHT", fills: [solid(0, 0, 0)],
    keyframeTracks: { width: track(55, 165) },
  });
  graph.addPage("Another page");
  computeAllLayouts(graph);
  await Bun.write(fig("motion"), (await figFormat.writeDocument(graph)).data);
  graph.updateNode(frame.id, {
    name: "Loop stage", timeline: { ...frame.timeline, autoplay: true, loop: true },
  });
  await Bun.write(fig("motion-loop"), (await figFormat.writeDocument(graph)).data);
  graph.updateNode(frame.id, {
    name: "Motion stage", timeline: { ...frame.timeline, autoplay: false, loop: false },
  });
  graph.createNode("FRAME", page.id, {
    name: "Distant slide", x: 6000, width: 160, height: 80, fills: [solid(0, 1, 0)],
  });
  await Bun.write(fig("presentation"), (await figFormat.writeDocument(graph)).data);
  const builds = new SceneGraph();
  const [buildPage] = builds.getPages();
  const slide = builds.createNode("SLIDE", buildPage.id, { width: 260, height: 110, fills: [solid(1, 1, 1)] });
  for (const [order, x, color, trigger] of [
    [0, 20, solid(1, 0, 0), "AFTER_PREVIOUS"],
    [1, 80, solid(0, 0, 1), "ON_CLICK"],
    [2, 140, solid(0, 0, 0), "ON_CLICK"],
  ]) builds.createNode("RECTANGLE", slide.id, {
    x, y: 25, width: 42, height: 60, fills: [color],
    animation: { ...defaultLayerAnimation(order), trigger, style: "FADE", duration: 1, easing: { easing: "LINEAR" } },
  });
  builds.createNode("FRAME", buildPage.id, { x: 6000, width: 160, height: 80, fills: [solid(0, 1, 0)] });
  await Bun.write(fig("builds"), (await figFormat.writeDocument(builds)).data);
  const { addMotionVariants } = await import(process.env.MOTION_VARIANTS_FIXTURE);
  const variants = new SceneGraph();
  const { frame: variantsFrame } = addMotionVariants(variants);
  variants.updateNode(variantsFrame.id, { timeline: { ...variantsFrame.timeline, autoplay: false } });
  await Bun.write(fig("variants"), (await figFormat.writeDocument(variants)).data);
}
