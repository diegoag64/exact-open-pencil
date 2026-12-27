export const clocks = [0, 0.5, 1];
export const stageSize = { width: 320, height: 266 };
export const easings = [
  ["LINEAR", 35, 70],
  ["IN_CUBIC", 13.085, 44.150],
  ["OUT_CUBIC", 52.939, 95.850],
  ["INOUT_CUBIC", 18.083, 70],
  ["CUSTOM_CUBIC", 85.011, 122.897],
  ["HOLD", 0, 0],
  ["GENTLE_SPRING", 119.262, 143.757],
];

const linear = { easing: "LINEAR" };
const solid = (r, g, b) => ({ type: "SOLID", color: { r, g, b, a: 1 }, opacity: 1, visible: true });
const track = (from, to, easing = linear, type = "FLOAT") => ({
  operation: "SET",
  keyframes: [
    { time: 0, value: { type, value: from }, easing: linear },
    { time: 1, value: { type, value: to }, easing },
  ],
});
const preset = (kind, type, settings = {}) => ({
  kind, offset: 0.25, settings: { type, duration: 0.5, easing: linear, ...settings },
});

export function addMotionVariants(graph, forceLinear = false) {
  const [page] = graph.getPages();
  const frame = graph.createNode("FRAME", page.id, {
    name: "Motion variants", ...stageSize, fills: [solid(1, 1, 1)],
    timeline: { duration: 1, autoplay: true, loop: false, muted: false },
  });
  for (const [index, [name]] of easings.entries()) {
    const easing = name === "CUSTOM_CUBIC"
      ? { easing: name, bezier: { x1: 0.2, y1: 0, x2: 0, y2: 1 } }
      : { easing: name };
    graph.createNode("RECTANGLE", frame.id, {
      name, x: 104, y: 12 + 21 * index, width: 18, height: 10,
      fills: [solid(0, 0.35, 0.85)],
      keyframeTracks: { "motion/translationX": track(0, 140, forceLinear ? linear : easing) },
    });
  }
  graph.createNode("RECTANGLE", frame.id, {
    name: "Preset box", x: 140, y: 166, width: 32, height: 20, fills: [solid(0.8, 0, 0.5)],
    keyframeTracks: {
      opacity: track(0.8, 0.8),
      "motion/translation": track({ x: 10, y: 0 }, { x: 10, y: 0 }, linear, "VECTOR"),
    },
    motionPresets: [
      preset("position", "slide_in", { distance: 80 }),
      preset("opacity", "fadeIn", { amount: 25 }),
      preset("scale", "scaleIn", { amount: 150 }),
      preset("rotation", "rotateIn", { amount: 30 }),
      preset("size", "resize_in", { amount: 16 }),
    ],
  });
  for (const [name, y, motion] of [
    ["Explicit trim", 208, { keyframeTracks: {
      "motion/trimStart": track(0.25, 0),
      "motion/trimEnd": track(0.75, 1),
    } }],
    ["Draw trim", 230, { motionPresets: [preset("path", "draw")] }],
    ["Travel trim", 252, { motionPresets: [preset("path", "travel", { segment: 20 })] }],
  ]) {
    graph.createNode("VECTOR", frame.id, {
      name, x: 104, y, width: 140, height: 0, strokeWeight: 6,
      vectorNetwork: {
        vertices: [{ x: 0, y: 0 }, { x: 140, y: 0 }],
        segments: [{ start: 0, end: 1, tangentStart: { x: 0, y: 0 }, tangentEnd: { x: 0, y: 0 } }],
        regions: [],
      },
      strokes: [{ ...solid(0, 0.55, 0.3), weight: 6, align: "CENTER", cap: "NONE" }],
      ...motion,
    });
  }
  return { page, frame };
}

const rounded = value => Math.round(value * 1000) / 1000;

export function checkEasings(named, equal) {
  for (const [name, quarter, midpoint] of easings) {
    equal([0, 0.25, 0.5, 1].map(time => rounded(named(time, name).transform.x)),
      [0, quarter, midpoint, 140], name + " held easing");
  }
}

export function checkPresets(named, equal) {
  const at = time => {
    const { fields, transform } = named(time, "Preset box");
    return [transform.x, rounded(fields.opacity), transform.scaleX, transform.scaleY,
      transform.rotation + 0, fields.width, fields.height];
  };
  equal([0, 0.25, 0.5, 0.75, 1].map(at), [
    [-70, 0.2, 1.5, 1.5, -30, 48, 36],
    [-70, 0.2, 1.5, 1.5, -30, 48, 36],
    [-30, 0.5, 1.25, 1.25, -15, 40, 28],
    [10, 0.8, 1, 1, 0, 32, 20],
    [10, 0.8, 1, 1, 0, 32, 20],
  ], "offset presets compose after explicit translation and opacity");
}

export function checkTrims(named, equal) {
  for (const [name, expected] of [
    ["Explicit trim", [[0.25, 0.75], [0.125, 0.875], [0, 1]]],
    ["Draw trim", [[0, 0], [0, 0.5], [0, 1]]],
    ["Travel trim", [[0, 0.2], [0.4, 0.6], [0.8, 1]]],
  ]) {
    equal(clocks.map(time => {
      const { start, end } = named(time, name).trim;
      return [rounded(start), rounded(end)];
    }), expected, name + " held endpoints");
  }
}

export function motionLayerReader(graph, frameId, sampleAt) {
  const ids = new Map(graph.flattenTree(frameId).map(({ node }) => [node.name, node.id]));
  return (time, name) => sampleAt(time).layers.find(layer => layer.id === ids.get(name));
}

export function motionPixelChecks(time) {
  const index = clocks.indexOf(time);
  const bars = easings.flatMap(([name, , midpoint], i) => {
    const shift = [0, midpoint, 140][index];
    const y = 17 + 21 * i;
    return [
      [Math.round(113 + shift), y, "blue", name + " sampled position"],
      ...(shift ? [[113, y, "white", name + " leaves the resting position"]] : []),
    ];
  });
  return [
    ...bars,
    [[94, 130, 166][index], [184, 180, 176][index], "purple", "preset box moves and fades"],
    [232, 208, time === 1 ? "green" : "white", "explicit trim far end"],
    [154, 208, "green", "explicit trim middle"],
    [130, 230, time === 0 ? "white" : "green", "draw trim first half"],
    [215, 230, time === 1 ? "green" : "white", "draw trim second half"],
    ...[118, 174, 232].map((x, i) =>
      [x, 252, index === i ? "green" : "white", "travel trim section " + (i + 1)]),
  ];
}

export function motionPixelColor([r, g, b]) {
  if (r >= 250 && g >= 250 && b >= 250) return "white";
  if (b > g + 45 && g > r + 45) return "blue";
  if (g > b + 40 && b > r + 40) return "green";
  if (r > g + 20 && b > g + 10) return "purple";
  return "other";
}
