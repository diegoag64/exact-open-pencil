import assert from "node:assert/strict";
import { SkiaRenderer } from "@open-pencil/core/canvas";
import { getCanvasKit } from "@open-pencil/core/canvaskit";
import { figFormat } from "@open-pencil/core/io";
import { SceneGraph } from "@open-pencil/scene-graph";
import { BLACK } from "@open-pencil/scene-graph/constants";

const solidBase = { type: "SOLID", color: { r: 1, g: 0, b: 0, a: 1 }, visible: true, opacity: 1 };
const green = { r: 0, g: 1, b: 0, a: 1 };
const blue = { r: 0, g: 0, b: 1, a: 1 };
const initialLinear = {
  type: "GRADIENT_LINEAR", color: BLACK, visible: true, opacity: 0.25, blendMode: "NORMAL",
  gradientStops: [
    { position: 0, color: green },
    { position: 0.25, color: green },
    { position: 0.5, color: { ...blue, a: 0.5 } },
    { position: 0.75, color: blue },
    { position: 1, color: blue },
  ],
  gradientTransform: { m00: 2, m01: 0.125, m02: -0.25, m10: -0.25, m11: 1, m12: 0.125 },
};
const editedLinear = {
  ...initialLinear,
  gradientStops: initialLinear.gradientStops.map((stop, index) => index === 2
    ? { position: 0.625, color: { ...green, a: 0.25 } } : stop),
  gradientTransform: { ...initialLinear.gradientTransform, m01: -0.125, m02: -0.5 },
};

const initialRadial = {
  ...initialLinear, type: "GRADIENT_RADIAL",
  gradientTransform: { m00: 2, m01: 0.25, m02: -0.5, m10: -0.125, m11: 1.5, m12: -0.25 },
};
const editedRadial = {
  ...initialRadial, gradientStops: editedLinear.gradientStops,
  gradientTransform: { m00: 1.5, m01: -0.25, m02: -0.25, m10: 0.125, m11: 2, m12: -0.625 },
};
export const layeredGradients = {
  linear: { initial: initialLinear, edited: editedLinear,
    points: [[8, 20], [24, 20], [42, 20], [56, 20], [82, 20], [42, 78]] },
  radial: { initial: initialRadial, edited: editedRadial,
    points: [[43, 53], [56, 53], [60, 53], [65, 53], [43, 69], [56, 69], [43, 82], [80, 86]] },
};

export function layeredGradientScene(top) {
  const graph = new SceneGraph();
  const [page] = graph.getPages();
  const fills = [solidBase, top];
  const style = graph.createNode("RECTANGLE", page.id, {
    name: "Brand", symbolDescription: "Card color", sharedStyleType: "FILL", internalOnly: true, fills,
  });
  style.source.id = "1:520";
  const cards = ["Card", "Peer"].map((name, index) => graph.createNode("RECTANGLE", page.id, {
    name, x: 140 * index, width: 100, height: 100, fills, fillStyleId: style.source.id,
  }));
  return { graph, cards };
}

export async function gradientSampler(points) {
  const ck = await getCanvasKit();
  return (graph, node) => sampleGradient(ck, graph, node, points);
}

function sampleGradient(ck, graph, node, points) {
  const surface = ck.MakeSurface(node.width, node.height);
  assert.ok(surface);
  const renderer = new SkiaRenderer(ck, surface);
  try {
    const canvas = surface.getCanvas();
    canvas.clear(ck.TRANSPARENT);
    renderer.renderShape(canvas, node, graph);
    surface.flush();
    const image = surface.makeImageSnapshot();
    try {
      return points.map(([x, y]) => [...image.readPixels(x, y, {
        width: 1, height: 1, colorType: ck.ColorType.RGBA_8888,
        alphaType: ck.AlphaType.Unpremul, colorSpace: ck.ColorSpace.SRGB,
      })]);
    } finally {
      image.delete();
    }
  } finally {
    renderer.destroy();
  }
}

if (import.meta.main) {
  const { initial, edited, points } = layeredGradients[process.argv[2]];
  const sample = await gradientSampler(points);
  const replays = [];
  for (const [index, top] of [initial, edited].entries()) {
    const { graph, cards } = layeredGradientScene(top);
    const pixels = cards.flatMap(node => sample(graph, node));
    await Bun.write(process.argv[index + 3], (await figFormat.writeDocument(graph)).data);
    replays.push(pixels);
  }
  console.log(JSON.stringify({ points: [0, 140].flatMap(offset => points.map(([x, y]) => [x + offset, y])),
    replays }));
}
