// LLP 0208 Verification 3: one vector workflow through the pinned actions and through the port.
import assert from "node:assert/strict";
import { join } from "node:path";
import { computed } from "vue";
import { createEditor } from "@open-pencil/core";
import { SkiaRenderer } from "@open-pencil/core/canvas";
import { getCanvasKit } from "@open-pencil/core/canvaskit";
import { figFormat, pngFormat, svgFormat } from "@open-pencil/core/io";
import { createSVGNodes } from "@open-pencil/core/io/formats/svg";
import { regionAtPoint, svgToVectorPaths } from "@open-pencil/core/vector";
import { setIdSession } from "@open-pencil/scene-graph";
import { createStrokeEndpoints } from "../../packages/vue/src/controls/stroke/endpoints.ts";
import { placeSVG } from "../../engine/authored-import.mjs";
import { exportSVG } from "../../engine/export.mjs";
import { bindDocument } from "../../engine/session.mjs";
import { createVectorController } from "../../engine/vector.mjs";

const option = (name) => process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : null;
const hostFixtures = option("--host-fixtures");
const hostOutputs = option("--host-outputs");
const negativeControl = process.argv.includes("--negative-control");
const visualOut = option("--visual-out");
// Pixels each fixture's SVG exchange may differ from its source, as the pinned exporter does on this backend.
const SVG_DRIFT_LIMITS = { open_path: 1096, closed_path: 870, resumed_path: 1873, nested_subtraction: 175, vectorized_alpha: 0 };
const captures = [];
const hosts = ["chromium", "webkit"];
if (process.argv.includes("--include-macos")) hosts.push("macos");
const hostCaptures = new Map(hosts.map(host => [host, []]));

const ck = await getCanvasKit();
const surface = ck.MakeSurface(800, 600);
assert(surface, "failed to create CanvasKit surface");
const renderer = new SkiaRenderer(ck, surface);

const paint = (r, g, b, a = 1) => ({ type: "SOLID", color: { r, g, b, a }, opacity: 1, visible: true });
const round = (value) => Math.round(value * 1000) / 1000;
const rounded = (value) => JSON.parse(JSON.stringify(value, (_, v) => typeof v === "number" ? round(v) : v));

// Everything a vector layer saves about its shape, without the identifiers the two sides assign.
function describe(graph, id) {
  const node = graph.getNode(id);
  const out = {
    type: node.type,
    booleanOperation: node.type === "BOOLEAN_OPERATION" ? node.booleanOperation : undefined,
    box: [node.x, node.y, node.width, node.height, node.rotation, node.flipX, node.flipY],
    fills: node.fills.map(({ type, color, opacity }) => ({ type, color, opacity })),
    strokes: node.strokes.map(({ color, weight, align, cap }) => ({ color, weight, align, cap })),
    strokeCap: node.strokeCap,
    children: graph.getChildren(id).map((child) => describe(graph, child.id)),
  };
  const network = node.type === "VECTOR" ? node.vectorNetwork : null;
  if (network) {
    // FIG writes the default mirroring out explicitly.
    out.vertices = network.vertices.map((vertex) => ({ handleMirroring: "NONE", ...vertex }));
    out.segments = network.segments;
    out.regions = network.regions.map(({ windingRule, loops }) => ({ windingRule, loops }));
    const hits = [];
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        hits.push(regionAtPoint(network, { x: (x + 0.5) * node.width / 16, y: (y + 0.5) * node.height / 16 }));
      }
    }
    out.hits = hits;
  }
  return rounded(out);
}

async function raster(graph, nodeId) {
  const { data } = await pngFormat.exportContent({ graph, target: { scope: "node", nodeId } }, { scale: 2 });
  const image = ck.MakeImageFromEncoded(data);
  try {
    const width = image.width(), height = image.height();
    const rgba = image.readPixels(0, 0, {
      width, height, alphaType: ck.AlphaType.Unpremul,
      colorType: ck.ColorType.RGBA_8888, colorSpace: ck.ColorSpace.SRGB,
    });
    assert(rgba.some((v, i) => i % 4 === 3 && v > 0), "empty raster");
    return { width, height, rgba };
  } finally {
    image.delete();
  }
}

function changedPixels(a, b) {
  if (a.width !== b.width || a.height !== b.height) return `${a.width}x${a.height} != ${b.width}x${b.height}`;
  let changed = 0;
  for (let i = 0; i < a.rgba.length; i += 4) {
    if (a.rgba[i] !== b.rgba[i] || a.rgba[i + 1] !== b.rgba[i + 1] ||
        a.rgba[i + 2] !== b.rgba[i + 2] || a.rgba[i + 3] !== b.rgba[i + 3]) changed++;
  }
  return changed;
}

const newGraph = () => {
  setIdSession(208);
  return createEditor().graph;
};
const firstPage = (graph) => graph.getPages()[0].id;
const top = (graph) => graph.getChildren(firstPage(graph));
const figRoundTrip = async (graph) => {
  const { data } = await figFormat.writeDocument(graph);
  return (await figFormat.readDocument({ name: "replay.fig", data })).graph;
};

let stages = 0;
async function compare(stage, reference, port, report = !hostFixtures && !hostOutputs) {
  const expected = top(reference), actual = top(port);
  assert.equal(actual.length, expected.length, `${stage}: layer count`);
  for (let i = 0; i < expected.length; i++) {
    assert.deepStrictEqual(describe(port, actual[i].id), describe(reference, expected[i].id), `${stage}: layer ${i}`);
    assert.equal(changedPixels(await raster(reference, expected[i].id), await raster(port, actual[i].id)), 0,
      `${stage}: layer ${i} pixels`);
  }
  if (report) {
    stages++;
    console.log(`MATCH ${stage} layers=${expected.length}`);
  }
}

async function compareHostOutputs(name, reference) {
  const [source] = top(reference);
  const target = { scope: "node", nodeId: source.id };
  const { data } = await svgFormat.exportContent({ graph: reference, target });
  const options = { transparentFrame: true };
  const expectedSVG = newGraph();
  assert(createSVGNodes(expectedSVG, firstPage(expectedSVG), data, options));
  const before = await raster(reference, source.id);
  for (const host of hosts) {
    const folder = join(hostOutputs, host, name);
    const fig = Bun.file(join(folder, "output.fig"));
    let figBytes = new Uint8Array(await fig.arrayBuffer());
    if (negativeControl && host === "chromium" && name === "open_path") {
      const { graph } = await figFormat.readDocument({ name: fig.name, data: figBytes });
      const [path] = top(graph);
      graph.updateNode(path.id, { vectorNetwork: { ...path.vectorNetwork,
        vertices: path.vectorNetwork.vertices.map((vertex, i) => i === 0 ? { ...vertex, strokeCap: "NONE" } : vertex),
      } });
      ({ data: figBytes } = await figFormat.writeDocument(graph));
      console.log("NEGATIVE_CONTROL removed the start cap from captured chromium/open_path FIG");
    }
    const { graph: saved } = await figFormat.readDocument({ name: fig.name, data: figBytes });
    await compare(`${host}.${name}.fig`, reference, saved, true);

    const svg = newGraph();
    const markup = await Bun.file(join(folder, "output.svg")).text();
    assert(await placeSVG(svg, firstPage(svg), markup, options), `${host}.${name}: SVG has no artwork`);
    const after = await raster(svg, top(svg)[0].id);
    const drift = changedPixels(before, after);
    assert(drift <= SVG_DRIFT_LIMITS[name], `${host}.${name}: SVG drift ${drift}`);
    await compare(`${host}.${name}.svg`, expectedSVG, svg, true);
    console.log(`HOST_SVG_DRIFT ${host}.${name} changed=${drift}/${before.width * before.height}`);
    hostCaptures.get(host).push([before, await raster(saved, top(saved)[0].id), after]);
  }
}

// Reference FIG and SVG exchange use Core's adapters; the port uses the hosts' export and placement.
async function exchange(name, reference, port) {
  if (hostFixtures || hostOutputs) {
    assert.equal(top(reference).length, 1, name);
    if (hostFixtures) {
      const { data } = await figFormat.writeDocument(reference);
      await Bun.write(join(hostFixtures, name + ".fig"), data);
    } else {
      await compareHostOutputs(name, reference);
    }
    return;
  }
  const referenceFig = await figRoundTrip(reference), portFig = await figRoundTrip(port);
  await compare(`${name}.fig`, referenceFig, portFig);
  await compare(`${name}.fig_second_save`, await figRoundTrip(referenceFig), await figRoundTrip(portFig));
  await compare(`${name}.fig_against_source`, reference, portFig);

  for (const [i, source] of top(reference).entries()) {
    const target = (graph) => ({ scope: "node", nodeId: top(graph)[i].id });
    const referenceSVG = await svgFormat.exportContent({ graph: reference, target: target(reference) });
    const portSVG = await exportSVG(port, target(port));
    const referenceRead = newGraph(), portRead = newGraph();
    const options = { transparentFrame: true };
    assert(createSVGNodes(referenceRead, firstPage(referenceRead), referenceSVG.data, options));
    assert(await placeSVG(portRead, firstPage(portRead), portSVG.data, options));
    await compare(`${name}.svg_${i}`, referenceRead, portRead);
    const before = await raster(reference, source.id);
    const after = await raster(portRead, top(portRead)[0].id);
    const drift = changedPixels(before, after);
    console.log(`SVG_DRIFT ${name} reference_and_port=${drift} pixels=${before.width * before.height}`);
    assert(drift <= SVG_DRIFT_LIMITS[name], `${name}: SVG drift ${drift}`);
    captures.push([before, await raster(portFig, top(portFig)[i].id), after]);
  }
}

function sides(build = () => {}) {
  const referenceGraph = newGraph();
  build(referenceGraph, firstPage(referenceGraph));
  const reference = createEditor({ graph: referenceGraph });
  reference.setCanvasKit(ck, renderer);
  const portGraph = newGraph();
  build(portGraph, firstPage(portGraph));
  const session = bindDocument("vector replay", portGraph);
  const view = session.attach("canvas");
  const send = (intent) => {
    const result = view.apply(view.request(intent), { renderer, ck });
    assert.equal(result.reason, undefined, `${intent.kind} ${intent.op ?? ""} refused`);
    return result;
  };
  return { reference, portGraph, send };
}

const points = [
  { x: 40, y: 140, tangent: { dx: 30, dy: -50 } },
  { x: 140, y: 60 },
  { x: 240, y: 140, tangent: { dx: 20, dy: 40 } },
];
function draw(editor, graph, list, closed) {
  for (const { x, y, tangent } of list) {
    editor.penAddVertex(x, y, firstPage(graph));
    if (tangent) editor.penSetDragTangent(tangent.dx, tangent.dy);
  }
  editor.penCommit(closed);
}

async function openPath() {
  const { reference, portGraph, send } = sides();

  draw(reference, reference.graph, points, false);
  send({ kind: "vector", op: "penCommit", points, closed: false });
  await compare("open_path.draw", reference.graph, portGraph);
  const id = top(reference.graph)[0].id, portId = top(portGraph)[0].id;
  // The app rebuilds this state when the graph changes; outside Vue's scene tracking it must be remade.
  const endpoints = () => createStrokeEndpoints(reference, computed(() => [reference.graph.getNode(id)]), () => {});

  for (const [side, cap] of [["start", "ARROW_EQUILATERAL"], ["end", "CIRCLE_FILLED"]]) {
    endpoints().set(side, cap);
    send({ kind: "vector", op: "setStrokeEndpoint", ids: [portId], end: side, cap });
  }
  await compare("open_path.unequal_caps", reference.graph, portGraph);
  const caps = () => portGraph.getNode(portId).vectorNetwork.vertices.map((vertex) => vertex.strokeCap ?? "NONE");
  assert.deepStrictEqual(caps(), ["ARROW_EQUILATERAL", "NONE", "CIRCLE_FILLED"]);
  endpoints().swap();
  if (!negativeControl || hostOutputs) send({ kind: "vector", op: "swapStrokeEndpoints", ids: [portId] });
  await compare("open_path.swap", reference.graph, portGraph);
  assert.deepStrictEqual(caps(), ["CIRCLE_FILLED", "NONE", "ARROW_EQUILATERAL"]);
  reference.undoAction();
  send({ kind: "undo" });
  await compare("open_path.swap_undo", reference.graph, portGraph);
  reference.redoAction();
  send({ kind: "redo" });
  await compare("open_path.swap_redo", reference.graph, portGraph);

  // The pinned app has no reverse command, so its layer is the oracle for what must not move.
  const unreversed = await raster(portGraph, portId);
  const [first] = portGraph.getNode(portId).vectorNetwork.segments;
  send({ kind: "vector", op: "reverseOpenPath", id: portId });
  const reversed = portGraph.getNode(portId).vectorNetwork.segments;
  assert.deepStrictEqual([reversed.at(-1).start, reversed.at(-1).end], [first.end, first.start]);
  // Reversal reorders the saved segments, so its exchange is checked against itself and by pixels.
  await compare("reversed_path.fig", portGraph, await figRoundTrip(portGraph));
  const svgRead = async (graph) => {
    const read = newGraph();
    const { data } = await exportSVG(graph, { scope: "node", nodeId: top(graph)[0].id });
    assert(await placeSVG(read, firstPage(read), data, { transparentFrame: true }));
    return raster(read, top(read)[0].id);
  };
  const reversedSVG = await svgRead(portGraph);
  assert.equal(changedPixels(unreversed, await raster(portGraph, portId)), 0, "reverse moved pixels");
  send({ kind: "undo" });
  await compare("open_path.reverse_undo", reference.graph, portGraph);
  const forwardSVG = await svgRead(portGraph);
  let maxDelta = 0;
  forwardSVG.rgba.forEach((value, i) => { maxDelta = Math.max(maxDelta, Math.abs(value - reversedSVG.rgba[i])); });
  const reversedDrift = changedPixels(forwardSVG, reversedSVG);
  console.log(`REVERSED_SVG changed_pixels=${reversedDrift} max_channel_delta=${maxDelta}`);
  // Skia antialiases a contour differently when it is walked the other way.
  assert(reversedDrift <= 453 && maxDelta <= 11, "reversed SVG differs beyond antialiasing");
  await exchange("open_path", reference.graph, portGraph);
}

async function closedPath() {
  const { reference, portGraph, send } = sides();
  draw(reference, reference.graph, points, true);
  send({ kind: "vector", op: "penCommit", points, closed: true });
  await compare("closed_path.draw", reference.graph, portGraph);
  assert.equal(top(portGraph)[0].vectorNetwork.segments.length, points.length);
  assert.equal(top(portGraph)[0].vectorNetwork.regions.length, 1);
  await exchange("closed_path", reference.graph, portGraph);
}

async function resumeAndClose() {
  const referenceGraph = newGraph(), portGraph = newGraph();
  const reference = createEditor({ graph: referenceGraph });
  const portEditor = createEditor({ graph: portGraph });
  const port = createVectorController(portEditor);
  draw(reference, referenceGraph, points, false);
  draw(port, portGraph, points, false);
  for (const [editor, graph] of [[reference, referenceGraph], [port, portGraph]]) {
    editor.penResumeFromEndpoint(top(graph)[0].id, points.length - 1);
    editor.penAddVertex(140, 200, firstPage(graph));
    editor.penSetPendingClose(true);
    editor.penCommit(true);
  }
  await compare("resumed_path.close", referenceGraph, portGraph);
  const closed = () => top(portGraph)[0].vectorNetwork.regions.length;
  assert.equal(closed(), 1, "resumed path closed");
  reference.undoAction();
  portEditor.undoAction();
  await compare("resumed_path.close_undo", referenceGraph, portGraph);
  assert.equal(closed(), 0);
  reference.redoAction();
  portEditor.redoAction();
  await compare("resumed_path.close_redo", referenceGraph, portGraph);

  reference.penAddVertex(300, 40, firstPage(referenceGraph));
  reference.penSetDragTangent(40, 10);
  port.penAddVertex(300, 40, firstPage(portGraph));
  port.penSetDragTangent(40, 10);
  const beforeCancel = describe(portGraph, top(portGraph)[0].id);
  reference.penCancel();
  port.penCancel();
  assert.equal(portEditor.state.penState, null, "cancel leaves no pen state");
  await compare("mid_handle_cancel", referenceGraph, portGraph);
  assert.equal(top(portGraph).length, 1, "cancel leaves no dangling layer");
  assert.deepStrictEqual(describe(portGraph, top(portGraph)[0].id), beforeCancel);
  await exchange("resumed_path", referenceGraph, portGraph);
}

async function nestedSubtraction() {
  // Session vector commands act on page layers, so the operands sit on the page.
  const layers = (graph, pageId) => {
    for (const [name, props] of [
      ["Base", { x: 16, y: 16, width: 200, height: 112, fills: [paint(0, 0, 1)] }],
      ["Hole", { x: 48, y: 35, width: 136, height: 74, fills: [paint(1, 0, 0)] }],
      ["Cutter", { x: 101, y: 36, width: 30, height: 72, rotation: 30, flipX: true, fills: [paint(0, 1, 0)] }],
    ]) graph.createNode("RECTANGLE", pageId, { name, ...props });
  };
  const { reference, portGraph, send } = sides(layers);
  const named = (graph, ...names) => names.map((name) => top(graph).find((node) => node.name === name).id);
  const subtract = (ids) => {
    reference.select(ids(reference.graph));
    const made = reference.booleanOperationSelected("SUBTRACT");
    return [made, send({ kind: "vector", op: "boolean", operation: "SUBTRACT", ids: ids(portGraph) }).created];
  };
  const inner = subtract((graph) => named(graph, "Cutter", "Hole"));
  subtract((graph) => [inner[graph === portGraph ? 1 : 0], ...named(graph, "Base")]);
  await compare("nested_subtraction.apply", reference.graph, portGraph);
  const [outer] = top(portGraph);
  assert.equal(outer.booleanOperation, "SUBTRACT");
  assert.equal(portGraph.getChildren(outer.id).filter((node) => node.type === "BOOLEAN_OPERATION").length, 1);
  for (const step of ["undo", "undo", "redo", "redo"]) {
    reference[`${step}Action`]();
    send({ kind: step });
    await compare(`nested_subtraction.${step}`, reference.graph, portGraph);
  }
  await exchange("nested_subtraction", reference.graph, portGraph);
}

async function vectorizedAlpha() {
  const canvas = ck.MakeSurface(128, 96);
  const fill = new ck.Paint();
  fill.setColor(ck.Color(0, 0, 0, 0.5));
  fill.setAntiAlias(true);
  canvas.getCanvas().drawCircle(64, 48, 32, fill);
  const snapshot = canvas.makeImageSnapshot();
  const png = snapshot.encodeToBytes();
  snapshot.delete();
  fill.delete();
  canvas.delete();
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 96">'
    + '<path d="M32 48C32 30 46 16 64 16S96 30 96 48S82 80 64 80S32 66 32 48Z" fill="#000" fill-opacity="0.5"/></svg>';

  const build = () => {
    const graph = newGraph();
    graph.images.set("replay-alpha", png);
    const board = graph.createNode("FRAME", firstPage(graph), { width: 128, height: 96, fills: [] });
    const image = graph.createNode("RECTANGLE", board.id, {
      name: "Photo", width: 128, height: 96,
      fills: [{ type: "IMAGE", imageHash: "replay-alpha", imageScaleMode: "FILL", color: paint(0, 0, 0, 0).color, opacity: 1, visible: true }],
    });
    const editor = createEditor({ graph });
    editor.setCanvasKit(ck, renderer);
    editor.select([image.id]);
    return { graph, editor, imageId: image.id };
  };
  const reference = build(), port = build();
  assert(reference.editor.replaceNodeWithVectorFrame(reference.imageId, svgToVectorPaths(svg, { width: 128, height: 96 })));
  assert(await createVectorController(port.editor).vectorizeImage(port.imageId, async () => svg));
  await compare("vectorized_alpha.apply", reference.graph, port.graph);
  const [frame] = port.graph.getChildren(top(port.graph)[0].id);
  assert.deepStrictEqual(port.graph.getChildren(frame.id).map((node) => node.type), ["VECTOR"]);
  for (const step of ["undo", "redo"]) {
    reference.editor[`${step}Action`]();
    port.editor[`${step}Action`]();
    await compare(`vectorized_alpha.${step}`, reference.graph, port.graph);
  }
  await exchange("vectorized_alpha", reference.graph, port.graph);
}

// Rows are fixtures; columns are the source, the port's FIG reopen and its SVG reimport.
async function writeCaptures(path, rows) {
  const cell = { width: 480, height: 320 };
  const sheet = ck.MakeSurface(cell.width * 3, cell.height * rows.length);
  const canvas = sheet.getCanvas();
  canvas.clear(ck.WHITE);
  rows.forEach((row, y) => row.forEach(({ width, height, rgba }, x) => {
    const image = ck.MakeImage({
      width, height, alphaType: ck.AlphaType.Unpremul,
      colorType: ck.ColorType.RGBA_8888, colorSpace: ck.ColorSpace.SRGB,
    }, rgba, width * 4);
    canvas.drawImage(image, x * cell.width + 8, y * cell.height + 8);
    image.delete();
  }));
  const snapshot = sheet.makeImageSnapshot();
  await Bun.write(path, snapshot.encodeToBytes());
  snapshot.delete();
  sheet.delete();
}

await openPath();
await closedPath();
await resumeAndClose();
await nestedSubtraction();
await vectorizedAlpha();
if (visualOut) await writeCaptures(visualOut, hostOutputs ? [...hostCaptures.values()].flat() : captures);
if (hostOutputs) {
  assert.equal(stages, hosts.length * Object.keys(SVG_DRIFT_LIMITS).length * 2);
  console.log(`ALL ${stages} HOST OUTPUT COMPARISONS MATCH`);
} else if (!hostFixtures) {
  console.log(`ALL ${stages} REFERENCE COMPARISONS MATCH`);
}
