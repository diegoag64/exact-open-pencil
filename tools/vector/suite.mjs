// LLP 0208 vector and path editing verification suite.
import assert from "node:assert/strict";
import { createEditor } from "@open-pencil/core";
import { SkiaRenderer } from "@open-pencil/core/canvas";
import { getCanvasKit } from "@open-pencil/core/canvaskit";
import { figFormat, pngFormat, svgFormat } from "@open-pencil/core/io";
import { createSVGNodes } from "@open-pencil/core/io/formats/svg";
import { setIdSession } from "@open-pencil/scene-graph";
import { getNodeLocalMatrix, getWorldMatrix } from "@open-pencil/scene-graph/coordinate";
import Matrix from "@open-pencil/scene-graph/matrix";
import { strokeRuns } from "@open-pencil/scene-graph/paths";
import { regionAtPoint } from "@open-pencil/core/vector";
import {
  hasRegionFills,
  transformVectorNetwork,
  vectorNetworksEqual,
} from "@open-pencil/scene-graph/vector-network";
import { createVectorController, exportVectorSVG, importVectorSVG } from "../../engine/vector.mjs";
import { bindDocument, replay } from "../../engine/session.mjs";
import { figTransferDocument } from "../../engine/fig-transfer.mjs";
import { BrowserTransferProvider } from "../../engine/transfer-providers.mjs";
import { WorkspaceTransferController } from "../../engine/transfer-workspace.mjs";

const args = process.argv.slice(2);
const negativeControl = args.includes("--negative-control");
const step1SVGNegativeControl = process.env.EXACT_VECTOR_STEP1_SVG_NEGATIVE_CONTROL === "1";
const booleanNegativeControl = process.env.EXACT_VECTOR_BOOLEAN_NEGATIVE_CONTROL === "1";
const curvedBooleanNegativeControl = process.env.EXACT_VECTOR_CURVED_BOOLEAN_NEGATIVE_CONTROL === "1";
const flattenNegativeControl = process.env.EXACT_VECTOR_FLATTEN_NEGATIVE_CONTROL === "1";
const flattenSVGNegativeControl = process.env.EXACT_VECTOR_FLATTEN_SVG_NEGATIVE_CONTROL === "1";
// "export" or "import" puts that half of the SVG exchange back on Core's rounding path.
const svgPrecisionNegativeControl = process.env.EXACT_VECTOR_SVG_PRECISION_NEGATIVE_CONTROL;
const imageNegativeControl = process.env.EXACT_VECTOR_IMAGE_NEGATIVE_CONTROL === "1";
const workspaceNegativeControl = process.env.EXACT_VECTOR_WORKSPACE_NEGATIVE_CONTROL === "1";
const svgTransferNegativeControl = process.env.EXACT_VECTOR_SVG_TRANSFER_NEGATIVE_CONTROL === "1";
const nestedFrameBooleanNegativeControl = process.env.EXACT_VECTOR_NESTED_FRAME_BOOLEAN_NEGATIVE_CONTROL === "1";
const closePathNegativeControl = process.env.EXACT_VECTOR_CLOSE_PATH_NEGATIVE_CONTROL === "1";
const hostImageNegativeControl = process.env.EXACT_VECTOR_HOST_IMAGE_NEGATIVE_CONTROL === "1";
const visualFlagIndex = args.indexOf("--visual-out");
const visualOut = visualFlagIndex >= 0 ? args[visualFlagIndex + 1] : null;

const ck = await getCanvasKit();
const surface = ck.MakeSurface(200, 200);
assert(surface, "failed to create CanvasKit surface");
const renderer = new SkiaRenderer(ck, surface);

function makeEditor() {
  setIdSession(208);
  const editor = createEditor();
  editor.setCanvasKit(ck, renderer);
  const pageId = editor.graph.getPages()[0].id;
  const vec = createVectorController(editor);
  return { editor, pageId, vec };
}

function solidPaint(r, g, b, a = 1) {
  return { type: "SOLID", color: { r, g, b, a }, opacity: 1, visible: true };
}

function solidStroke(r, g, b, weight = 4, align = "CENTER") {
  return {
    type: "SOLID",
    color: { r, g, b, a: 1 },
    weight,
    opacity: 1,
    visible: true,
    align,
  };
}

async function renderNodeRgba(graph, nodeId, scale = 1) {
  const png = await pngFormat.exportContent(
    { graph, target: { scope: "node", nodeId } },
    { scale },
  );
  const image = ck.MakeImageFromEncoded(png.data);
  try {
    const width = image.width();
    const height = image.height();
    const rgba = image.readPixels(0, 0, {
      width,
      height,
      alphaType: ck.AlphaType.Unpremul,
      colorType: ck.ColorType.RGBA_8888,
      colorSpace: ck.ColorSpace.SRGB,
    });
    assert(rgba && rgba.some((v, i) => i % 4 === 3 && v > 0), "empty raster");
    return { png: png.data, width, height, rgba };
  } finally {
    image.delete();
  }
}

function diffPixels(a, b) {
  assert.equal(a.width, b.width, "width mismatch");
  assert.equal(a.height, b.height, "height mismatch");
  assert.equal(a.rgba.length, b.rgba.length, "rgba length mismatch");
  let changed = 0;
  let maxChannelDiff = 0;
  for (let i = 0; i < a.rgba.length; i += 4) {
    const dr = Math.abs(a.rgba[i] - b.rgba[i]);
    const dg = Math.abs(a.rgba[i + 1] - b.rgba[i + 1]);
    const db = Math.abs(a.rgba[i + 2] - b.rgba[i + 2]);
    const da = Math.abs(a.rgba[i + 3] - b.rgba[i + 3]);
    const m = Math.max(dr, dg, db, da);
    if (m > 0) changed++;
    if (m > maxChannelDiff) maxChannelDiff = m;
  }
  return { changed, maxChannelDiff, total: a.width * a.height };
}

async function exchangeSVG(graph, nodeId, options) {
  const data = svgPrecisionNegativeControl === "export"
    ? (await svgFormat.exportContent({ graph, target: { scope: "node", nodeId } }, options)).data
    : await exportVectorSVG(graph, nodeId, renderer, options);
  assert.match(data, /<path\b/);
  const { editor, pageId } = makeEditor();
  const read = svgPrecisionNegativeControl === "import" ? createSVGNodes : importVectorSVG;
  const imported = read(editor.graph, pageId, data, { transparentFrame: true });
  assert(imported, "SVG result did not import");
  return { graph: editor.graph, imported };
}

function svgLayerVectors(graph, root, name) {
  const group = graph.flattenTree(root.id).find(({ node }) => node.type === "GROUP" && node.name === name)?.node;
  assert(group, `SVG layer missing: ${name}`);
  const vectors = graph.getChildren(group.id);
  assert(vectors.every((node) => node.type === "VECTOR" && node.vectorNetwork), `SVG layer contains non-vector children: ${name}`);
  return vectors;
}

function segmentAdjacency({ segments }) {
  return segments.map(({ start, end }) => [start, end]);
}

function fillRGBA(fill) {
  const { r, g, b, a } = fill.color;
  return [r, g, b, a * fill.opacity].map((channel) => Math.round(channel * 255));
}

function assertPointNear(actual, expected, label) {
  assert(Math.abs(actual.x - expected.x) < 0.011 && Math.abs(actual.y - expected.y) < 0.011,
    `${label}: (${actual.x},${actual.y}) != (${expected.x},${expected.y})`);
}

function assertStep1SVG(graph, root, arrow, holeShape) {
  const holePaths = svgLayerVectors(graph, root, holeShape.name);
  assert.equal(holePaths.length, 1, "SVG hole path count");
  const [hole] = holePaths;
  if (step1SVGNegativeControl) {
    const network = structuredClone(hole.vectorNetwork);
    network.regions[0].loops.pop();
    graph.updateNode(hole.id, { vectorNetwork: network });
  }
  const network = graph.getNode(hole.id).vectorNetwork;
  const source = holeShape.vectorNetwork;
  const fillHit = regionAtPoint(network, { x: 20, y: 20 });
  assert.equal(fillHit, 0, "SVG outer fill hit");
  assert.deepEqual(fillRGBA(hole.fills[0]), fillRGBA(source.regions[0].fills[0]), "SVG hole path paint");
  assert.equal(regionAtPoint(network, { x: 55, y: 55 }), null, "SVG hole must not hit");
  assert.equal(regionAtPoint(network, { x: 120, y: 55 }), null, "SVG exterior must not hit");
  assert.deepEqual(network.vertices.map(({ x, y }) => [x, y]), source.vertices.map(({ x, y }) => [x, y]), "SVG hole path vertices");
  assert.deepEqual(segmentAdjacency(network), segmentAdjacency(source), "SVG hole path adjacency");
  assert.deepEqual(network.regions.map(({ windingRule, loops }) => ({ windingRule, loops })),
    source.regions.map(({ windingRule, loops }) => ({ windingRule, loops })), "SVG even-odd loops");

  const arrowPaths = svgLayerVectors(graph, root, arrow.name);
  assert.equal(arrowPaths.length, 3, "SVG must emit the curve and two separate caps");
  const [curve, circle, triangle] = arrowPaths;
  assert.deepEqual(segmentAdjacency(curve.vectorNetwork), [[0, 1], [1, 2]], "SVG open curve adjacency");
  assert.equal(curve.vectorNetwork.vertices.length, 3, "SVG curve vertex count");
  assert.equal(curve.vectorNetwork.regions.length, 0, "SVG curve must remain open");
  assert.equal(curve.strokes[0]?.weight, arrow.strokes[0].weight, "SVG curve stroke weight");
  const worldPoint = (node, point) => Matrix.mapPoint(getWorldMatrix(node, graph), point);
  const [start, middle, trimmed] = curve.vectorNetwork.vertices.map((vertex) => worldPoint(curve, vertex));
  assertPointNear(middle, { x: start.x + 95, y: start.y - 63 }, "SVG curve middle vertex");
  assertPointNear(trimmed, { x: start.x + 169.76, y: start.y - 24.14 }, "SVG curve shortened before arrow tip");
  assert.deepEqual(segmentAdjacency(circle.vectorNetwork), [[0, 1], [1, 2], [2, 3], [3, 0]], "SVG circle cap contour");
  assert.equal(circle.vectorNetwork.vertices.length, 4, "SVG circle cap vertex count");
  assertPointNear({ x: circle.width, y: circle.height }, { x: 37.34, y: 37.34 }, "SVG circle cap diameter");
  assertPointNear(worldPoint(circle, { x: circle.width / 2, y: circle.height / 2 }), start, "SVG circle cap at curve start");
  assert.deepEqual(segmentAdjacency(triangle.vectorNetwork), [[0, 1], [1, 2], [2, 0]], "SVG triangle cap contour");
  assert.equal(triangle.vectorNetwork.vertices.length, 3, "SVG triangle cap vertex count");
  assertPointNear(worldPoint(triangle, triangle.vectorNetwork.vertices[0]), { x: start.x + 190, y: start.y }, "SVG triangle cap at original curve end");
  for (const cap of [circle, triangle]) {
    assert.equal(cap.vectorNetwork.regions.length, 1, "SVG cap must have a fill region");
    assert.deepEqual(fillRGBA(cap.fills[0]), fillRGBA(arrow.strokes[0]), "SVG cap paint");
  }
}

const results = [];
async function runCase(name, fn) {
  await fn();
  results.push(name);
  console.log(`PASS ${name}`);
}

await runCase("svg_transfer_places_editable_layers_in_one_history_entry", async () => {
  const markup = '<svg id="Badge" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 60 40">' +
    '<g id="Mark"><path id="Triangle" fill="#1279b0" d="M4 30L30 4L56 30Z"/></g></svg>';
  const { editor: { graph }, pageId } = makeEditor();
  const session = bindDocument("svg transfer", graph);
  const view = session.attach("canvas");
  const provider = new BrowserTransferProvider();
  const controller = new WorkspaceTransferController({ provider });
  const store = controller.getHandleStore(view.snapshot().doc);
  const target = () => ({
    doc: figTransferDocument({ graph, view, state: view.snapshot(), handleStore: store }), pageId,
  });
  const event = (value, type = "image/svg+xml") => ({ types: [type], files: [], getData: () => value });
  const paste = value => controller.paste({
    ...target(), clipboardData: event(value, svgTransferNegativeControl ? "text/plain" : undefined),
  });
  const file = (value, name, mimeType = "") => ({ bytes: new TextEncoder().encode(value), name, mimeType });
  const drop = (files, point = { x: 84, y: 46 }) => controller.drop({ ...target(), point, files });
  function history(kind) {
    assert.equal(view.apply(view.request({ kind })).reason, undefined);
  }
  function expectArtwork(result, { name, x, y }, undo, previous) {
    assert.ok(result.undoGroupId);
    const [root] = result.inserted;
    assert.deepEqual(view.snapshot().selection, [root.id]);
    const [layer] = graph.getChildren(pageId).slice(-1);
    assert.deepEqual([layer.id, layer.type, layer.name, layer.x, layer.y], [root.id, "FRAME", name, x, y],
      "SVG_TRANSFER_EDITABLE_FRAME");
    const [group] = graph.getChildren(root.id);
    assert.deepEqual([group.type, group.name], ["GROUP", "Mark"]);
    const [path] = graph.getChildren(group.id);
    assert.deepEqual([path.type, path.name, path.vectorNetwork.vertices.length, path.vectorNetwork.segments.length,
      path.vectorNetwork.regions.length], ["VECTOR", "Triangle", 3, 3, 1]);
    assert.equal(graph.images.size, 0);
    assert.equal(store.stats().totalBytes, 0);
    assert.equal(view.snapshot().undo, undo);
    assert.equal(view.snapshot().revision, previous.revision + 1);
    history("undo");
    assert.equal(graph.getNode(root.id), undefined);
    assert.deepEqual(view.snapshot().selection, previous.selection);
    assert.equal(view.snapshot().undo, previous.undo);
    history("redo");
    assert.deepEqual(view.snapshot().selection, [root.id]);
    assert.deepEqual(graph.getNode(path.id).vectorNetwork, path.vectorNetwork);
  }
  try {
    const before = view.snapshot();
    const observe = promise => promise.then(value => ({ value }), error => ({ code: error.code ?? error.message }));
    const pasted = await observe(paste(markup));
    if (pasted.value) expectArtwork(pasted.value, { name: "Badge", x: 0, y: 0 }, "Paste", before);
    const previous = view.snapshot();
    const dropped = await observe(drop([file(markup, "Placed badge.svg")]));
    if (dropped.value) expectArtwork(dropped.value, { name: "Placed badge", x: 84, y: 46 }, "Drop files", previous);
    assert.deepEqual([pasted.code, dropped.code], [undefined, undefined], "SVG_TRANSFER_PASTE_AND_DROP");
    const unchanged = view.snapshot(), layers = graph.getChildren(pageId).map(node => node.id);
    await assert.rejects(paste("<svg/>"), { code: "MALFORMED_PAYLOAD" });
    await assert.rejects(paste("<svg><g></svg>"), { code: "MALFORMED_PAYLOAD" });
    await assert.rejects(drop([file(markup, "first.svg"), file("<svg/>", "empty.svg")]), { code: "MALFORMED_PAYLOAD" });
    assert.deepEqual(view.snapshot(), unchanged);
    assert.deepEqual(graph.getChildren(pageId).map(node => node.id), layers);
    assert.equal(store.stats().totalBytes, 0);
  } finally {
    controller.dispose();
    session.close();
  }
});

await runCase("workspace_frame_sibling_booleans_match_reference_and_history", async () => {
  function fixture() {
    const { editor, pageId } = makeEditor();
    const { graph } = editor;
    const make = (parent, name, x, y, width, height, fills = []) =>
      graph.createNode("RECTANGLE", parent, { name, x, y, width, height, fills }).id;
    const frame = graph.createNode("FRAME", pageId, { name: "Artwork", x: 173, y: 109,
      width: 240, height: 160, fills: [solidPaint(1, 1, 1)] }).id;
    const low = make(frame, "Low", 4, 4, 8, 8);
    const base = make(frame, "Base", 22, 20, 96, 65, [solidPaint(0.12, 0.4, 0.82)]);
    const middle = make(frame, "Middle", 176, 12, 20, 20);
    const cutter = make(frame, "Cutter", 71, 41, 94, 66, [solidPaint(0.88, 0.22, 0.35)]);
    const high = make(frame, "High", 194, 111, 20, 20);
    const otherFrame = graph.createNode("FRAME", pageId, { x: 450, y: 109, width: 80, height: 80 }).id;
    const cousin = make(otherFrame, "Cousin", 0, 0, 40, 40);
    const outside = make(pageId, "Outside", 30, 20, 40, 40);
    return { editor, graph, pageId, frame, base, cutter, outside, cousin, low, middle, high };
  }
  const box = node => [node.x, node.y, node.width, node.height];
  const operations = ["UNION", "SUBTRACT", "INTERSECT", "EXCLUDE"];
  const reference = new Map();
  for (const operation of operations) {
    const { editor, graph, frame, base, cutter } = fixture();
    editor.select([cutter, base]);
    const id = editor.booleanOperationSelected(operation);
    assert(id, `Pinned Core refused ${operation} on frame siblings`);
    const node = graph.getNode(id);
    assert.equal(node.parentId, frame);
    assert.deepEqual(node.childIds, [base, cutter]);
    reference.set(operation, { box: box(node), fills: node.fills, pixels: await renderNodeRgba(graph, frame) });
  }
  console.log("REFERENCE frame siblings accepted UNION SUBTRACT INTERSECT EXCLUDE");

  for (const operation of operations) {
    const { graph, frame, base, cutter, outside, cousin, low, middle, high } = fixture();
    const original = [low, base, middle, cutter, high];
    const matrices = [base, cutter].map(id => getWorldMatrix(graph.getNode(id), graph));
    const originalPixels = await renderNodeRgba(graph, frame);
    const session = bindDocument("Frame sibling Booleans", graph);
    const view = session.attach("canvas");
    const apply = intent => view.apply(view.request(intent), { renderer, ck });
    const edit = ids => apply({ kind: "vector", op: "boolean", operation, ids });
    try {
      const before = view.snapshot();
      assert.equal(edit([]).reason, "invalid");
      assert.deepEqual(apply({ kind: "select", ids: [cutter, base] }).selection, [cutter, base]);
      const reply = edit([cutter, base]);
      assert.equal(reply.reason, undefined, `Workspace refused ${operation} on frame siblings: ${reply.reason}`);
      const id = reply.created, node = graph.getNode(id);
      assert.equal(node.parentId, frame);
      assert.equal(node.booleanOperation, operation);
      assert.deepEqual(graph.getNode(frame).childIds, [low, middle, id, high]);
      if (nestedFrameBooleanNegativeControl) {
        graph.insertChildAt(cutter, id, 0);
        console.log("NEGATIVE_CONTROL reversed nested Boolean operand order");
      }
      assert.deepEqual(node.childIds, [base, cutter], "Frame Boolean keeps bottom-to-top operand order");
      assert.deepEqual(box(node), reference.get(operation).box);
      assert.deepEqual(node.fills, reference.get(operation).fills);
      assert.deepEqual([base, cutter].map(id => getWorldMatrix(graph.getNode(id), graph)), matrices);
      assert.deepEqual(reply.selection, [id]);
      assert.equal(reply.revision, before.revision + 1);
      const resultPixels = await renderNodeRgba(graph, frame);
      assert.equal(diffPixels(resultPixels, reference.get(operation).pixels).changed, 0);

      const undo = apply({ kind: "undo" });
      assert.deepEqual(undo.selection, [cutter, base]);
      assert(!undo.dirty && !undo.undo && undo.redo, "Wrapping is one undo step");
      assert.deepEqual(graph.getNode(frame).childIds, original);
      assert.deepEqual([base, cutter].map(id => graph.getNode(id).parentId), [frame, frame]);
      assert.equal(diffPixels(originalPixels, await renderNodeRgba(graph, frame)).changed, 0);
      const undone = view.snapshot(), journal = session.log();
      for (const other of [outside, cousin]) {
        assert.equal(edit([base, other]).reason, "vector-refused", "Mixed parents must be refused");
        assert.deepEqual(view.snapshot(), undone);
        assert.deepEqual(session.log(), journal);
        assert.deepEqual(graph.getNode(frame).childIds, original);
      }
      assert.deepEqual(apply({ kind: "redo" }).selection, [id]);
      assert.deepEqual(graph.getNode(frame).childIds, [low, middle, id, high]);
      assert.equal(diffPixels(resultPixels, await renderNodeRgba(graph, frame)).changed, 0);
      if (visualOut && operation === "SUBTRACT") {
        const path = visualOut.replace(/(?:\.png)?$/, "-frame-boolean.png");
        await Bun.write(path, resultPixels.png);
        console.log(`VISUAL ${path} (${resultPixels.width}x${resultPixels.height})`);
      }
    } finally {
      session.close();
    }
  }
  console.log("REFUSED mixed frame/page and separate-frame operands without edits");
});

await runCase("workspace_closes_existing_path_in_place", async () => {
  const fixture = () => {
    const { editor, pageId } = makeEditor();
    const { graph } = editor;
    const frame = graph.createNode("FRAME", pageId, { x: 32, y: 24, width: 220, height: 180 });
    const node = graph.createNode("VECTOR", frame.id, {
      name: "Curved artwork", x: 40, y: 30, width: 80, height: 70, rotation: 30, flipX: true,
      fills: [solidPaint(0.75, 0.2, 0.45)], strokes: [solidStroke(0.1, 0.2, 0.7)], opacity: 0.8,
      vectorNetwork: {
        vertices: [{ x: 0, y: 50 }, { x: 40, y: 0 }, { x: 80, y: 70 }],
        segments: [
          { start: 0, end: 1, tangentStart: { x: 8, y: -6 }, tangentEnd: { x: -12, y: 0 } },
          { start: 1, end: 2, tangentStart: { x: 10, y: 6 }, tangentEnd: { x: -4, y: -14 } },
        ],
        regions: [],
      },
    });
    return { editor, graph, frame, node };
  };
  const { graph, frame, node } = fixture();
  const id = node.id;
  const reference = fixture();
  const world = (graph, nodeId) => {
    const node = graph.getNode(nodeId);
    return transformVectorNetwork(getWorldMatrix(node, graph), node.vectorNetwork);
  };
  const original = structuredClone(node.vectorNetwork), originalWorld = world(graph, id);
  const style = ({ name, fills, strokes, opacity }) => ({ name, fills, strokes, opacity });
  const originalStyle = structuredClone(style(node));
  const tangent = { dx: 14, dy: -19 };
  const intent = { kind: "vector", op: "closeOpenPath", id, endpoint: 2, tangent };
  const pen = reference.editor;
  pen.penResumeFromEndpoint(reference.node.id, 2);
  pen.penSetPendingClose(true);
  pen.penSetDragTangent(tangent.dx, tangent.dy);
  pen.penCommit(true);
  const expected = reference.graph.getNode(reference.node.id).vectorNetwork;
  const session = bindDocument("Close existing path", graph);
  const view = session.attach("canvas");
  const apply = intent => view.apply(view.request(intent));
  try {
    apply({ kind: "select", ids: [id] });
    const before = view.snapshot(), journal = session.log();
    for (const [bad, reason] of [
      [{ id: "missing" }, "unknown-layer"],
      [{ endpoint: 1 }, "vector-refused"],
      [{ endpoint: 3 }, "vector-refused"],
      [{ endpoint: -1 }, "invalid"],
      [{ tangent: { dx: Infinity, dy: 0 } }, "invalid"],
    ]) {
      const refusal = apply({ ...intent, ...bad });
      assert.equal(refusal.reason, reason, `closeOpenPath refusal for ${JSON.stringify(bad)}`);
    }
    assert.equal(view.apply(view.request(intent, undefined, before.revision + 1)).reason, "stale");
    assert.deepEqual(view.snapshot(), before);
    assert.deepEqual(session.log(), journal);
    assert.deepEqual(graph.getNode(id).vectorNetwork, original);
    assert.deepEqual(before.openVectorPath, {
      id,
      endpoints: [0, 2].map(index => ({ index, ...originalWorld.vertices[index] })),
      vertices: originalWorld.vertices,
      segments: originalWorld.segments,
    });
    const result = apply(intent);
    assert.equal(result.reason, undefined, "Workspace refused closeOpenPath");
    assert.equal(result.created, undefined);
    assert.equal(result.revision, before.revision + 1);
    assert.deepEqual(result.selection, [id]);
    assert.deepEqual(graph.getNode(frame.id).childIds, [id]);
    const closed = graph.getNode(id), network = structuredClone(closed.vectorNetwork);
    assert.equal(closed.parentId, frame.id);
    assert.deepEqual(style(closed), originalStyle);
    if (closePathNegativeControl) {
      network.segments.pop();
      console.log("NEGATIVE_CONTROL omitted closing segment");
    }
    assert.deepEqual(network, expected, "Closed network must match pinned Core");
    assert.equal(network.vertices.length, original.vertices.length);
    assert.equal(network.segments.length, original.segments.length + 1);
    assert.equal(network.regions.length, 1);
    world(graph, id).segments.slice(0, original.segments.length).forEach((segment, i) => {
      assertPointNear(segment.tangentStart, originalWorld.segments[i].tangentStart, "existing outgoing handle");
      assertPointNear(segment.tangentEnd, originalWorld.segments[i].tangentEnd, "existing incoming handle");
    });
    assert.equal(view.snapshot().openVectorPath, undefined);
    assert.equal(apply(intent).reason, "vector-refused", "A closed vector cannot be closed twice");
    const undo = apply({ kind: "undo" });
    assert(!undo.dirty && !undo.undo && undo.redo, "Closure is one undo step");
    assert.deepEqual(undo.selection, [id]);
    assert.deepEqual(graph.getNode(id).vectorNetwork, original);
    assert.deepEqual(apply({ kind: "redo" }).selection, [id]);
    assert.deepEqual(graph.getNode(id).vectorNetwork, expected);
  } finally {
    session.close();
  }

  const { editor, pageId } = makeEditor();
  const source = bindDocument("Journal closure", editor.graph);
  try {
    const view = source.attach("canvas");
    const apply = intent => view.apply(view.request(intent));
    const points = [{ x: 30, y: 25, tangent: { dx: 18, dy: -20 } }, { x: 95, y: 80 }];
    const { created } = apply({ kind: "vector", op: "penCommit", points });
    assert.equal(apply({ kind: "vector", op: "closeOpenPath", id: created, endpoint: 0 }).reason, undefined);
    const rebuilt = makeEditor().editor.graph;
    setIdSession(209);
    const copy = replay("Rebuilt closure", source.log(), undefined, rebuilt);
    try {
      const [replayed] = copy.views.get("canvas").snapshot().selection;
      assert.notEqual(replayed, created, "Replay must remap the original path ID");
      const expected = editor.graph.getNode(created).vectorNetwork;
      assert.equal(expected.vertices.length, 2);
      assert.deepEqual(rebuilt.getNode(replayed).vectorNetwork, expected);
      assert.deepEqual(editor.graph.getNode(pageId).childIds, [created]);
    } finally {
      copy.session.close();
    }
  } finally {
    source.close();
  }
});

await runCase("workspace_vector_intents_history_and_fig", async () => {
  const { editor, pageId, vec } = makeEditor();
  const { graph } = editor;
  const session = bindDocument("workspace vectors", graph);
  const view = session.attach("canvas");
  const send = (op, args) => view.apply(view.request({ kind: "vector", op, ...args }), { renderer, ck });
  const edit = (op, args) => {
    const before = view.snapshot();
    const result = send(op, args);
    assert.equal(result.reason, undefined, `workspace vector ${op} refused`);
    assert.equal(result.revision, before.revision + 1);
    assert.equal(result.sequence, before.sequence + 1);
    assert(result.dirty && result.undo && !result.redo);
    return result;
  };
  const refuse = (op, args, reason) => {
    const before = view.snapshot();
    const journal = session.log();
    assert.equal(send(op, args).reason, reason);
    assert.deepEqual(view.snapshot(), before);
    assert.deepEqual(session.log(), journal);
  };
  const history = (kind, selection, children) => {
    const before = view.snapshot();
    const result = view.apply(view.request({ kind }));
    assert.equal(result.reason, undefined);
    assert.equal(result.revision, before.revision + 1);
    assert.equal(result.sequence, before.sequence + 1);
    assert.deepEqual(result.selection, selection);
    assert.deepEqual(view.snapshot().rows.map(row => row.id), children);
    return result;
  };
  const open = { points: [{ x: 16, y: 42, tangent: { dx: 12, dy: -18 } }, { x: 76, y: 34 }] };
  const { created: path } = edit("penCommit", open);
  assert.deepEqual(view.snapshot().selection, [path]);
  assert.deepEqual(graph.getNode(path).vectorNetwork.segments[0].tangentStart, { x: 12, y: -18 });
  const pathPixels = await renderNodeRgba(graph, path);
  const undone = history("undo", [], []);
  assert(!undone.dirty && !undone.undo && undone.redo, "one undo removes the entire committed pen gesture");
  history("redo", [path], [path]);
  assert.equal(diffPixels(pathPixels, await renderNodeRgba(graph, path)).changed, 0);
  edit("setStrokeEndpoint", { ids: [path], end: "start", cap: "ARROW_EQUILATERAL" });
  edit("swapStrokeEndpoints", { ids: [path] });
  assert.equal(vec.inspectStrokeEndpoints([path]).end, "ARROW_EQUILATERAL");
  edit("reverseOpenPath", { id: path });
  assert.equal(vec.inspectStrokeEndpoints([path]).start, "ARROW_EQUILATERAL");

  const { created: closed } = edit("penCommit", { closed: true,
    points: [{ x: 110, y: 20 }, { x: 150, y: 32 }, { x: 110, y: 68 }] });
  assert.deepEqual(graph.getNode(closed).vectorNetwork.regions[0].loops, [[0, 1, 2]]);
  edit("setVertexCornerRadius", { id: closed, vertexIndex: 1, radius: 8 });
  assert.equal(graph.getNode(closed).vectorNetwork.vertices[1].cornerRadius, 8);
  const { created: pencil } = edit("pencilCommit", { straight: true,
    points: [{ x: 16, y: 85 }, { x: 44, y: 96 }, { x: 82, y: 85 }] });
  assert(graph.getNode(pencil).vectorNetwork.segments.length);

  const make = (name, x, y, width, height) => view.apply(view.request({
    kind: "create", shape: "RECTANGLE", name, x, y, width, height,
  })).created;
  const base = make("Workspace base", 8, 110, 144, 90);
  const cutter = make("Workspace cutter", 66, 128, 34, 54);
  const targets = { operation: "SUBTRACT", ids: [cutter, base] };
  refuse("penCommit", { points: [] }, "invalid");
  refuse("penCommit", { points: [open.points[0], { x: Infinity, y: 10 }] }, "invalid");
  refuse("pencilCommit", { points: [{ x: 0, y: 0 }, { x: 0, y: 0 }] }, "vector-refused");
  refuse("boolean", { operation: "SUBTRACT", ids: [base] }, "vector-refused");
  refuse("setStrokeEndpoint", { ids: [path], end: "start", cap: "unknown" }, "invalid");
  refuse("reverseOpenPath", { id: closed }, "vector-refused");
  graph.updateNode(base, { locked: true });
  refuse("boolean", targets, "unknown-layer");
  graph.updateNode(base, { locked: false });
  for (const access of ["read", "move"]) {
    const other = session.attach(access, access);
    assert.equal(other.apply(other.request({ kind: "vector", op: "penCommit", ...open })).reason, "forbidden");
  }
  assert.equal(view.apply(view.request({ kind: "vector", op: "penCommit", ...open }, undefined, 0)).reason, "stale");

  const { created: boolean } = edit("boolean", targets);
  assert.deepEqual(graph.getNode(boolean).childIds, [base, cutter]);
  assert.deepEqual(view.snapshot().selection, [boolean]);
  const booleanPixels = await renderNodeRgba(graph, boolean);
  const { created: flat } = edit("flatten", { ids: [boolean] });
  assert.deepEqual(view.snapshot().selection, [flat]);
  assert.equal(graph.getNode(flat).type, "VECTOR");
  const flatPixels = await renderNodeRgba(graph, flat);
  assert.equal(diffPixels(booleanPixels, flatPixels).changed, 0);
  history("undo", [boolean], [path, closed, pencil, boolean]);
  assert.deepEqual(graph.getNode(boolean).childIds, [base, cutter]);
  assert.equal(diffPixels(booleanPixels, await renderNodeRgba(graph, boolean)).changed, 0);
  history("redo", [flat], [path, closed, pencil, flat]);
  assert.equal(diffPixels(flatPixels, await renderNodeRgba(graph, flat)).changed, 0);

  const copy = replay("workspace replay", session.log(), undefined, undefined, { renderer, ck });
  const replayed = copy.views.get("canvas").snapshot();
  assert.equal(replayed.revision, view.snapshot().revision);
  assert.equal(replayed.sequence, view.snapshot().sequence);
  assert.equal(replayed.selection[0], replayed.rows.at(-1).id);
  copy.session.close();

  const ticket = session.beginSave();
  const saved = await figFormat.writeDocument(graph);
  ticket.complete(true);
  assert(!view.snapshot().dirty);
  const { graph: reopened } = await figFormat.readDocument({ name: "workspace.fig", data: saved.data });
  const reopenedPage = reopened.getPages()[0];
  assert.equal(reopenedPage.childIds.length, 4);
  const figNetwork = network => ({
    ...network,
    vertices: network.vertices.map(vertex => ({
      ...vertex, x: Math.fround(vertex.x), y: Math.fround(vertex.y),
      ...(vertex.strokeCap ? { handleMirroring: vertex.handleMirroring ?? "NONE" } : {}),
    })),
  });
  assert.deepEqual(figNetwork(reopened.getNode(path).vectorNetwork), figNetwork(graph.getNode(path).vectorNetwork));
  assert.equal(reopened.getNode(closed).vectorNetwork.vertices[1].cornerRadius, 8);
  if (workspaceNegativeControl) {
    const fills = [solidPaint(1, 0, 0)];
    const network = structuredClone(reopened.getNode(flat).vectorNetwork);
    for (const region of network.regions) region.fills = fills;
    reopened.updateNode(flat, { fills, vectorNetwork: network });
  }
  const reopenedPixels = await renderNodeRgba(reopened, flat);
  const diff = diffPixels(flatPixels, reopenedPixels);
  console.log(`WORKSPACE_FIG_PIXELS changed=${diff.changed}/${diff.total} maxChannelDiff=${diff.maxChannelDiff}`);
  assert.equal(diff.changed, 0, "workspace FIG changed flattened pixels");
  if (visualOut) {
    const output = visualOut.replace(/(?:\.png)?$/, "-workspace.png");
    await Bun.write(output, reopenedPixels.png);
    console.log(`VISUAL ${output} (${reopenedPixels.width}x${reopenedPixels.height})`);
  }
  session.close();
});

// 1. Pen mid-handle cancel leaves no dangling point or layer.
await runCase("pen_cancel_mid_handle_no_dangling_point", async () => {
  const { editor, pageId, vec } = makeEditor();
  const beforeChildren = [...editor.graph.getNode(pageId).childIds];
  vec.penAddVertex(20, 20, pageId);
  vec.penAddVertex(100, 40, pageId);
  vec.penSetDragTangent(30, -25);
  assert.equal(vec.penState().vertexCount, 2);
  assert.equal(vec.penState().hasDragTangent, true);

  vec.penCancel();
  assert.equal(vec.penState(), null, "penState must clear on cancel");
  assert.deepEqual(
    editor.graph.getNode(pageId).childIds,
    beforeChildren,
    "cancelling mid-handle must not leave a dangling node",
  );
});

// 2. Pen draw, resume from endpoint, close path, and undo/redo.
await runCase("pen_draw_resume_close_and_undo", async () => {
  const { editor, pageId, vec } = makeEditor();
  vec.penAddVertex(20, 80, pageId);
  vec.penSetDragTangent(25, -35);
  vec.penAddVertex(120, 30, pageId);
  vec.penAddVertex(200, 90, pageId);
  vec.penCommit(false);

  const page = editor.graph.getNode(pageId);
  assert.equal(page.childIds.length, 1);
  const openId = page.childIds[0];
  const openNode = editor.graph.getNode(openId);
  assert.equal(openNode.type, "VECTOR");
  assert.equal(openNode.vectorNetwork.vertices.length, 3);
  assert.equal(openNode.vectorNetwork.segments.length, 2);
  assert.equal(openNode.vectorNetwork.regions.length, 0);

  // Resume from endpoint 2 and extend by one vertex.
  assert.equal(vec.penResumeFromEndpoint(openId, 2), true);
  assert.equal(vec.penState().resumed, true);
  vec.penAddVertex(280, 50, pageId);
  vec.penCommit(false);
  const extended = editor.graph.getNode(openId);
  assert.equal(extended.vectorNetwork.vertices.length, 4);
  assert.equal(extended.vectorNetwork.segments.length, 3);

  // Undo restores 3-vertex path; redo restores 4-vertex path.
  editor.undoAction();
  assert.equal(editor.graph.getNode(openId).vectorNetwork.vertices.length, 3);
  editor.redoAction();
  assert.equal(editor.graph.getNode(openId).vectorNetwork.vertices.length, 4);

  // Draw a closed triangle with penCommit(true).
  vec.penAddVertex(320, 20, pageId);
  vec.penAddVertex(400, 20, pageId);
  vec.penAddVertex(360, 100, pageId);
  vec.penSetPendingClose(true);
  vec.penCommit(true);
  const closedId = editor.graph.getNode(pageId).childIds[1];
  const closedNode = editor.graph.getNode(closedId);
  assert.equal(closedNode.vectorNetwork.vertices.length, 3);
  assert.equal(closedNode.vectorNetwork.segments.length, 3);
  assert.equal(closedNode.vectorNetwork.regions.length, 1);
  assert.equal(strokeRuns(closedNode.vectorNetwork.segments)[0].closed, true);
});

// 3. Pencil freehand drawing, straight constraint, cancel, and undo.
await runCase("pencil_freehand_straight_and_cancel", async () => {
  const { editor, pageId, vec } = makeEditor();
  vec.pencilBegin(10, 10);
  vec.pencilAddPoint(40, 25);
  vec.pencilCancel();
  assert.equal(editor.graph.getNode(pageId).childIds.length, 0);

  vec.pencilBegin(10, 20);
  for (let i = 1; i <= 8; i++) {
    vec.pencilAddPoint(10 + i * 18, 20 + Math.sin(i * 0.7) * 14, false);
  }
  vec.pencilAddPoint(200, 24, true);
  vec.pencilCommit(pageId);

  const ids = editor.graph.getNode(pageId).childIds;
  assert.equal(ids.length, 1);
  const pencilNode = editor.graph.getNode(ids[0]);
  assert.equal(pencilNode.type, "VECTOR");
  assert(pencilNode.vectorNetwork.vertices.length >= 2);
  assert(pencilNode.strokes.length >= 1);

  editor.undoAction();
  assert.equal(editor.graph.getNode(pageId).childIds.length, 0);
  editor.redoAction();
  assert.equal(editor.graph.getNode(pageId).childIds.length, 1);
});

// 4. Node-edit topology, point selection, handles, tangent constraints, mid-handle cancel, corners.
await runCase("node_edit_topology_handles_constraints_corners", async () => {
  const { editor, pageId, vec } = makeEditor();
  const node = editor.graph.createNode("VECTOR", pageId, {
    name: "EditablePath",
    x: 40,
    y: 40,
    width: 160,
    height: 80,
    strokes: [solidStroke(0.1, 0.2, 0.8, 3)],
    vectorNetwork: {
      vertices: [
        { x: 0, y: 80, handleMirroring: "NONE" },
        { x: 80, y: 0, handleMirroring: "ANGLE_AND_LENGTH" },
        { x: 160, y: 80, handleMirroring: "NONE" },
      ],
      segments: [
        { start: 0, end: 1, tangentStart: { x: 0, y: 0 }, tangentEnd: { x: -25, y: 0 } },
        { start: 1, end: 2, tangentStart: { x: 25, y: 0 }, tangentEnd: { x: 0, y: 0 } },
      ],
      regions: [],
    },
  });
  const origNetwork = structuredClone(node.vectorNetwork);

  vec.enterNodeEdit(node.id);
  assert.equal(vec.nodeEditState().nodeId, node.id);

  // Select vertices and split segment 0 at page-absolute midpoint near (80, 80).
  vec.selectVertex(0, false);
  vec.selectVertex(2, true);
  assert.equal(vec.nodeEditState().selectedVertexIndices.size, 2);

  // Mid-handle cancel restores changeStart without leaving a dangling point.
  const es = vec.nodeEditState();
  es.changeStart = structuredClone({
    vertices: es.vertices,
    segments: es.segments,
    regions: es.regions,
  });
  vec.setHandle(0, "tangentEnd", { x: -55, y: -30 }, { breakMirroring: true });
  assert.equal(vec.cancelNodeEditChange(), true);
  assert.equal(vec.nodeEditState().segments[0].tangentEnd.x, -25);
  assert.equal(vec.nodeEditState().segments[0].tangentEnd.y, 0);

  // Tangent constraint: mirrored handle edit updates opposite tangent; continuous constrains collinearity.
  vec.setHandle(0, "tangentEnd", { x: -40, y: -10 });
  assert.equal(vec.nodeEditState().segments[0].tangentEnd.x, -40);
  assert(
    Math.abs(vec.nodeEditState().segments[1].tangentStart.x - 40) < 1e-6 &&
      Math.abs(vec.nodeEditState().segments[1].tangentStart.y - 10) < 1e-6,
    "mirrored opposite tangent must track",
  );
  vec.setHandle(0, "tangentEnd", { x: -50, y: -12 }, { continuous: true });
  assert(
    Math.hypot(
      vec.nodeEditState().segments[0].tangentEnd.x,
      vec.nodeEditState().segments[0].tangentEnd.y,
    ) > 40,
    "continuous tangent edit preserves length",
  );

  // Smooth <-> corner toggle via bendClick on vertex 1.
  vec.bendClick(1);
  assert.equal(vec.nodeEditState().segments[0].tangentEnd.x, 0);
  assert.equal(vec.nodeEditState().segments[1].tangentStart.x, 0);
  vec.bendClick(1);
  assert(
    Math.hypot(
      vec.nodeEditState().segments[0].tangentEnd.x,
      vec.nodeEditState().segments[0].tangentEnd.y,
    ) > 1,
    "second bendClick restores smooth handles",
  );

  // Split segment 1 at its exact cubic midpoint (t = 0.5).
  const beforeSplitCount = vec.nodeEditState().vertices.length;
  const s1 = vec.nodeEditState().segments[1];
  const p0 = vec.nodeEditState().vertices[s1.start];
  const p3 = vec.nodeEditState().vertices[s1.end];
  const midX = 0.125 * p0.x + 0.375 * (p0.x + s1.tangentStart.x) + 0.375 * (p3.x + s1.tangentEnd.x) + 0.125 * p3.x;
  const midY = 0.125 * p0.y + 0.375 * (p0.y + s1.tangentStart.y) + 0.375 * (p3.y + s1.tangentEnd.y) + 0.125 * p3.y;
  const splitAdded = vec.splitSegmentAtPoint(midX, midY);
  assert.equal(splitAdded, true);
  assert.equal(vec.nodeEditState().vertices.length, beforeSplitCount + 1);

  // Remove the newly added vertex cleanly.
  vec.removeVertex(vec.nodeEditState().vertices.length - 1);
  assert.equal(vec.nodeEditState().vertices.length, beforeSplitCount);

  // Break at vertex 1 (splits into 2 open chains), then join endpoints back together.
  vec.selectVertex(1, false);
  vec.breakAtVertex();
  assert.equal(vec.nodeEditState().vertices.length, 4);
  vec.connectEndpoints(1, 3);
  assert.equal(vec.nodeEditState().vertices.length, 3);
  assert.equal(vec.nodeEditState().segments.length, 2);

  // Align selected vertices horizontally.
  vec.selectVertex(0, false);
  vec.selectVertex(2, true);
  vec.alignVertices("y", "min");
  assert.equal(vec.nodeEditState().vertices[0].y, vec.nodeEditState().vertices[2].y);

  // Per-vertex corner radius inside node-edit mode.
  assert.equal(vec.setVertexCornerRadius(node.id, 1, 14), true);
  assert.equal(vec.nodeEditState().vertices[1].cornerRadius, 14);

  vec.exitNodeEdit(true);
  assert.equal(vec.nodeEditState(), null);
  assert.equal(editor.graph.getNode(node.id).vectorNetwork.vertices[1].cornerRadius, 14);

  // Walking document undo steps back restores the pre-edit network completely.
  let undone = 0;
  while (editor.undo.canUndo && undone < 20) {
    editor.undoAction();
    undone++;
  }
  assert(undone >= 1, "node-edit changes must record document undo steps");
  assert.equal(
    vectorNetworksEqual(editor.graph.getNode(node.id).vectorNetwork, origNetwork),
    true,
    "undo must restore original vectorNetwork",
  );

  // Direct per-vertex corner radius outside node-edit mode + clear with 0.
  assert.equal(vec.setVertexCornerRadius(node.id, 1, 12), true);
  assert.equal(editor.graph.getNode(node.id).vectorNetwork.vertices[1].cornerRadius, 12);
  assert.equal(vec.setVertexCornerRadius(node.id, 1, 0), true);
  assert.equal(editor.graph.getNode(node.id).vectorNetwork.vertices[1].cornerRadius, undefined);
});

// 5. Holes and per-region fills.
await runCase("holes_and_region_fills", async () => {
  const { editor, pageId, vec } = makeEditor();
  const donut = editor.graph.createNode("VECTOR", pageId, {
    name: "DonutWithHole",
    x: 20,
    y: 20,
    width: 120,
    height: 120,
    fills: [solidPaint(0.9, 0.9, 0.9)],
    vectorNetwork: {
      vertices: [
        { x: 0, y: 0 }, { x: 120, y: 0 }, { x: 120, y: 120 }, { x: 0, y: 120 },
        { x: 35, y: 35 }, { x: 85, y: 35 }, { x: 85, y: 85 }, { x: 35, y: 85 },
      ],
      segments: [
        { start: 0, end: 1, tangentStart: { x: 0, y: 0 }, tangentEnd: { x: 0, y: 0 } },
        { start: 1, end: 2, tangentStart: { x: 0, y: 0 }, tangentEnd: { x: 0, y: 0 } },
        { start: 2, end: 3, tangentStart: { x: 0, y: 0 }, tangentEnd: { x: 0, y: 0 } },
        { start: 3, end: 0, tangentStart: { x: 0, y: 0 }, tangentEnd: { x: 0, y: 0 } },
        { start: 4, end: 5, tangentStart: { x: 0, y: 0 }, tangentEnd: { x: 0, y: 0 } },
        { start: 5, end: 6, tangentStart: { x: 0, y: 0 }, tangentEnd: { x: 0, y: 0 } },
        { start: 6, end: 7, tangentStart: { x: 0, y: 0 }, tangentEnd: { x: 0, y: 0 } },
        { start: 7, end: 4, tangentStart: { x: 0, y: 0 }, tangentEnd: { x: 0, y: 0 } },
      ],
      regions: [],
    },
  });

  assert.equal(
    vec.setRegions(donut.id, [
      {
        windingRule: "EVENODD",
        loops: [[0, 1, 2, 3], [4, 5, 6, 7]],
        fills: [solidPaint(0.18, 0.52, 0.92)],
      },
    ]),
    true,
  );
  const updated = editor.graph.getNode(donut.id);
  assert.equal(updated.vectorNetwork.regions.length, 1);
  assert.equal(updated.vectorNetwork.regions[0].loops.length, 2);
  assert.equal(updated.vectorNetwork.regions[0].windingRule, "EVENODD");
  assert.equal(hasRegionFills(updated.vectorNetwork), true);

  assert.equal(vec.setRegionFills(donut.id, 0, [solidPaint(0.92, 0.34, 0.24)]), true);
  assert.equal(editor.graph.getNode(donut.id).vectorNetwork.regions[0].fills[0].color.r, 0.92);

  editor.undoAction();
  assert.equal(editor.graph.getNode(donut.id).vectorNetwork.regions[0].fills[0].color.r, 0.18);

  // Regression: corner edits in node-edit mode preserve region fills/fillStyleId and record undo immediately.
  assert.equal(
    vec.setRegions(donut.id, [
      {
        windingRule: "EVENODD",
        loops: [[0, 1, 2, 3], [4, 5, 6, 7]],
        fills: [solidPaint(0.18, 0.52, 0.92)],
        fillStyleId: "style:region-primary",
      },
    ]),
    true,
  );
  vec.enterNodeEdit(donut.id);
  assert.equal(vec.setVertexCornerRadius(donut.id, 0, 10), true);
  // Undo while still in node-edit mode reverts only the corner radius (does not close path mode).
  editor.undoAction();
  assert.notEqual(vec.nodeEditState(), null, "undo must keep node-edit mode open");
  assert.equal(editor.graph.getNode(donut.id).vectorNetwork.vertices[0].cornerRadius, undefined);
  editor.redoAction();
  assert.equal(editor.graph.getNode(donut.id).vectorNetwork.vertices[0].cornerRadius, 10);
  vec.exitNodeEdit(true);
  const afterCorner = editor.graph.getNode(donut.id).vectorNetwork;
  assert.equal(afterCorner.vertices[0].cornerRadius, 10);
  assert.equal(afterCorner.regions[0].fills[0].color.r, 0.18);
  assert.equal(afterCorner.regions[0].fillStyleId, "style:region-primary");

  // Regression: undoing exitNodeEdit on a painted path reopens node-edit without reverting geometry.
  editor.undoAction();
  assert.notEqual(vec.nodeEditState(), null, "first undo after exit reopens node-edit mode");
  assert.equal(editor.graph.getNode(donut.id).vectorNetwork.vertices[0].cornerRadius, 10);
  vec.exitNodeEdit(true);

  // Regression: fill-only edit during node-edit preserves imported strokeGeometry on exit.
  const importedStrokeGeom = [{ path: "M0 0L10 0", windingRule: "NONZERO" }];
  editor.graph.updateNode(donut.id, { strokeGeometry: importedStrokeGeom });
  vec.enterNodeEdit(donut.id);
  assert.equal(vec.setRegionFills(donut.id, 0, [solidPaint(0.4, 0.6, 0.8)]), true);
  vec.exitNodeEdit(true);
  assert.deepEqual(editor.graph.getNode(donut.id).strokeGeometry, importedStrokeGeom);

  // Regression: setRegionFills & setRegions during active node-edit preserve both handle and region edits on exit.
  vec.enterNodeEdit(donut.id);
  vec.setHandle(0, "tangentStart", { x: 12, y: -6 });
  assert.equal(vec.setRegionFills(donut.id, 0, [solidPaint(0.75, 0.25, 0.55)]), true);
  vec.exitNodeEdit(true);
  const afterLiveRegion = editor.graph.getNode(donut.id).vectorNetwork;
  assert.equal(afterLiveRegion.regions[0].fills[0].color.r, 0.75);
  assert(
    Math.hypot(afterLiveRegion.segments[0].tangentStart.x, afterLiveRegion.segments[0].tangentStart.y) > 5,
    "uncommitted handle edit must survive region edit + exitNodeEdit",
  );
  // Regression: corner edit on a rotated path produces no extra rounding undo step on exit.
  const rotated = editor.graph.createNode("VECTOR", pageId, {
    name: "RotatedCornerVector",
    x: 160,
    y: 40,
    width: 80,
    height: 80,
    rotation: 30,
    vectorNetwork: {
      vertices: [{ x: 0, y: 0 }, { x: 80, y: 0 }, { x: 80, y: 80 }, { x: 0, y: 80 }],
      segments: [
        { start: 0, end: 1, tangentStart: { x: 0, y: 0 }, tangentEnd: { x: 0, y: 0 } },
        { start: 1, end: 2, tangentStart: { x: 0, y: 0 }, tangentEnd: { x: 0, y: 0 } },
        { start: 2, end: 3, tangentStart: { x: 0, y: 0 }, tangentEnd: { x: 0, y: 0 } },
        { start: 3, end: 0, tangentStart: { x: 0, y: 0 }, tangentEnd: { x: 0, y: 0 } },
      ],
      regions: [{ windingRule: "NONZERO", loops: [[0, 1, 2, 3]], fills: [solidPaint(0.2, 0.4, 0.8)] }],
    },
  });
  vec.enterNodeEdit(rotated.id);
  assert.equal(vec.setVertexCornerRadius(rotated.id, 1, 12), true);
  vec.exitNodeEdit(true);
  // First undo reopens node-edit mode; second undo immediately reverts cornerRadius (no extra rounding step).
  editor.undoAction();
  assert.notEqual(vec.nodeEditState(), null);
  assert.equal(editor.graph.getNode(rotated.id).vectorNetwork.vertices[1].cornerRadius, 12);
  editor.undoAction();
  assert.equal(editor.graph.getNode(rotated.id).vectorNetwork.vertices[1].cornerRadius, undefined);
  vec.exitNodeEdit(false);

  // Regression: endpoint cap edit during node-edit preserves pending handle edits and clears stale selection when pruning.
  const openCapCurve = editor.graph.createNode("VECTOR", pageId, {
    name: "CapDuringNodeEdit",
    x: 20,
    y: 260,
    width: 100,
    height: 40,
    strokes: [solidStroke(0.1, 0.1, 0.1, 4)],
    vectorNetwork: {
      vertices: [{ x: 0, y: 20 }, { x: 0, y: 20 }, { x: 100, y: 20 }],
      segments: [
        { start: 0, end: 1, tangentStart: { x: 0, y: 0 }, tangentEnd: { x: 0, y: 0 } },
        { start: 1, end: 2, tangentStart: { x: 0, y: 0 }, tangentEnd: { x: 0, y: 0 } },
      ],
      regions: [],
    },
  });
  vec.enterNodeEdit(openCapCurve.id);
  vec.setHandle(1, "tangentStart", { x: 24, y: -16 });
  vec.selectVertex(2, false);
  assert.equal(vec.setStrokeEndpoint([openCapCurve.id], "start", "ARROW_EQUILATERAL"), true);
  assert.equal(
    vec.nodeEditState().selectedVertexIndices.size,
    0,
    "pruning duplicate start anchor must clear stale vertex selection",
  );
  vec.exitNodeEdit(true);
  assert.deepEqual(vec.inspectStrokeEndpoints([openCapCurve.id]), {
    kind: "pair",
    start: "ARROW_EQUILATERAL",
    end: "NONE",
    canSwap: true,
  });
  const capCurveSeg = editor.graph.getNode(openCapCurve.id).vectorNetwork.segments[0];
  assert(
    Math.hypot(capCurveSeg.tangentStart.x, capCurveSeg.tangentStart.y) > 10,
    "pending handle edit must survive endpoint cap edit + exitNodeEdit",
  );
});

// 6. Editable line/path end caps, swapping, reverse open path, line->vector promotion, line-end drag.
await runCase("stroke_endpoints_swap_line_promotion_reverse_and_branch", async () => {
  const { editor, pageId, vec } = makeEditor();
  const curve = editor.graph.createNode("VECTOR", pageId, {
    name: "OpenArrowCurve",
    x: 20,
    y: 20,
    width: 180,
    height: 80,
    strokes: [solidStroke(0.12, 0.14, 0.18, 6)],
    vectorNetwork: {
      vertices: [
        { x: 0, y: 60 },
        { x: 90, y: 10 },
        { x: 180, y: 60 },
      ],
      segments: [
        { start: 0, end: 1, tangentStart: { x: 30, y: -35 }, tangentEnd: { x: -30, y: 0 } },
        { start: 1, end: 2, tangentStart: { x: 30, y: 0 }, tangentEnd: { x: -30, y: -35 } },
      ],
      regions: [],
    },
  });

  assert.deepEqual(vec.inspectStrokeEndpoints([curve.id]), {
    kind: "pair",
    start: "NONE",
    end: "NONE",
    canSwap: false,
  });

  assert.equal(vec.setStrokeEndpoint([curve.id], "start", "ARROW_EQUILATERAL"), true);
  assert.equal(vec.setStrokeEndpoint([curve.id], "end", "CIRCLE_FILLED"), true);
  assert.deepEqual(vec.inspectStrokeEndpoints([curve.id]), {
    kind: "pair",
    start: "ARROW_EQUILATERAL",
    end: "CIRCLE_FILLED",
    canSwap: true,
  });

  assert.equal(vec.swapStrokeEndpoints([curve.id]), true);
  assert.deepEqual(vec.inspectStrokeEndpoints([curve.id]), {
    kind: "pair",
    start: "CIRCLE_FILLED",
    end: "ARROW_EQUILATERAL",
    canSwap: true,
  });

  // Single undo reverts swap cleanly; redo re-applies swap.
  editor.undoAction();
  assert.deepEqual(vec.inspectStrokeEndpoints([curve.id]), {
    kind: "pair",
    start: "ARROW_EQUILATERAL",
    end: "CIRCLE_FILLED",
    canSwap: true,
  });
  editor.redoAction();
  assert.deepEqual(vec.inspectStrokeEndpoints([curve.id]), {
    kind: "pair",
    start: "CIRCLE_FILLED",
    end: "ARROW_EQUILATERAL",
    canSwap: true,
  });

  // Reverse open path flips segment order and tangents while keeping physical endpoint caps.
  const seg0Before = structuredClone(editor.graph.getNode(curve.id).vectorNetwork.segments[0]);
  assert.equal(vec.reverseOpenPath(curve.id), true);
  const seg0After = editor.graph.getNode(curve.id).vectorNetwork.segments[0];
  assert.equal(seg0After.start, 2);
  assert.equal(seg0After.end, 1);
  assert.deepEqual(vec.inspectStrokeEndpoints([curve.id]), {
    kind: "pair",
    start: "ARROW_EQUILATERAL",
    end: "CIRCLE_FILLED",
    canSwap: true,
  });
  editor.undoAction();
  assert.deepEqual(editor.graph.getNode(curve.id).vectorNetwork.segments[0], seg0Before);

  // Mixed-direction stored segments (0->1, 2->1) still reverse start/end cleanly.
  const mixed = editor.graph.createNode("VECTOR", pageId, {
    name: "MixedDirectionOpenPath",
    x: 20,
    y: 120,
    width: 120,
    height: 40,
    strokes: [solidStroke(0.2, 0.2, 0.6, 4)],
    vectorNetwork: {
      vertices: [
        { x: 0, y: 20, strokeCap: "CIRCLE_FILLED" },
        { x: 60, y: 0 },
        { x: 120, y: 20, strokeCap: "ARROW_EQUILATERAL" },
      ],
      segments: [
        { start: 0, end: 1, tangentStart: { x: 15, y: -10 }, tangentEnd: { x: -15, y: 0 } },
        { start: 2, end: 1, tangentStart: { x: -15, y: -10 }, tangentEnd: { x: 15, y: 0 } },
      ],
      regions: [],
    },
  });
  assert.deepEqual(vec.inspectStrokeEndpoints([mixed.id]), {
    kind: "pair",
    start: "CIRCLE_FILLED",
    end: "ARROW_EQUILATERAL",
    canSwap: true,
  });
  assert.equal(vec.reverseOpenPath(mixed.id), true);
  assert.deepEqual(vec.inspectStrokeEndpoints([mixed.id]), {
    kind: "pair",
    start: "ARROW_EQUILATERAL",
    end: "CIRCLE_FILLED",
    canSwap: true,
  });
  const mixedSegs = editor.graph.getNode(mixed.id).vectorNetwork.segments;
  assert.equal(mixedSegs[0].start, 2);
  assert.equal(mixedSegs[0].end, 1);
  assert.equal(mixedSegs[1].start, 1);
  assert.equal(mixedSegs[1].end, 0);

  // Rotated LINE promoted to VECTOR in place when given unequal caps; undo reverts to LINE.
  const line = editor.graph.createNode("LINE", pageId, {
    name: "RotatedLine",
    x: 100,
    y: 120,
    width: 140,
    height: 0,
    rotation: 30,
    strokes: [solidStroke(0.1, 0.5, 0.3, 4)],
  });
  const lineMatrixBefore = getNodeLocalMatrix(line);
  assert.equal(vec.setStrokeEndpoint([line.id], "end", "TRIANGLE_FILLED"), true);
  const promoted = editor.graph.getNode(line.id);
  assert.equal(promoted.type, "VECTOR");
  const promotedMatrix = getNodeLocalMatrix(promoted);
  for (let i = 0; i < 6; i++) {
    assert(Math.abs(lineMatrixBefore[i] - promotedMatrix[i]) < 1e-6, "local matrix must match");
  }
  editor.undoAction();
  assert.equal(editor.graph.getNode(line.id).type, "LINE");

  // Line-end drag with Shift 45° constraint and cancel.
  const dragLine = editor.graph.createNode("LINE", pageId, {
    name: "DragLine",
    x: 50,
    y: 50,
    width: 100,
    height: 0,
    strokes: [solidStroke(0.2, 0.2, 0.2, 3)],
  });
  vec.lineEndBegin(dragLine.id, "end", 150, 50);
  vec.lineEndDrag(220, 55, { shift: true });
  vec.lineEndCommit();
  assert(editor.graph.getNode(dragLine.id).width > 140);
  editor.undoAction();
  assert.equal(editor.graph.getNode(dragLine.id).width, 100);

  // Branched path exposes kind: "all" and updates all open ends in one undo step.
  const branch = editor.graph.createNode("VECTOR", pageId, {
    name: "BranchedPath",
    x: 20,
    y: 200,
    width: 100,
    height: 100,
    strokes: [solidStroke(0.3, 0.3, 0.3, 4)],
    vectorNetwork: {
      vertices: [{ x: 0, y: 50 }, { x: 50, y: 50 }, { x: 100, y: 0 }, { x: 100, y: 100 }],
      segments: [
        { start: 0, end: 1, tangentStart: { x: 0, y: 0 }, tangentEnd: { x: 0, y: 0 } },
        { start: 1, end: 2, tangentStart: { x: 0, y: 0 }, tangentEnd: { x: 0, y: 0 } },
        { start: 1, end: 3, tangentStart: { x: 0, y: 0 }, tangentEnd: { x: 0, y: 0 } },
      ],
      regions: [],
    },
  });
  assert.deepEqual(vec.inspectStrokeEndpoints([branch.id]), { kind: "all", cap: "NONE" });
  assert.equal(vec.setAllStrokeEndpoints([branch.id], "DIAMOND_FILLED"), true);
  assert.deepEqual(vec.inspectStrokeEndpoints([branch.id]), { kind: "all", cap: "DIAMOND_FILLED" });

  const session = bindDocument("vector inspector", editor.graph);
  const view = session.attach("inspector");
  const apply = intent => view.apply(view.request(intent));
  assert.equal(view.snapshot().vectorEndpoints, undefined);
  assert.equal(view.snapshot().vectorVertices, undefined);
  apply({ kind: "select", ids: [branch.id] });
  assert.deepEqual(view.snapshot().vectorEndpoints, { kind: "all", cap: "DIAMOND_FILLED" },
    "the inspector must project branched endpoints");
  assert.deepEqual(view.snapshot().vectorVertices,
    [0, 1, 2, 3].map(index => ({ index, cornerRadius: 0 })));
  const setCap = (end, cap) =>
    apply({ kind: "vector", op: "setStrokeEndpoint", ids: [branch.id], end, cap });
  const before = view.snapshot();
  assert.equal(setCap("left", "ROUND").reason, "invalid");
  assert.equal(setCap("all", "MIXED").reason, "invalid");
  assert.equal(setCap("start", "ROUND").reason, "vector-refused");
  assert.deepEqual(view.snapshot(), before);
  assert.equal(setCap("all", "ROUND").reason, undefined);
  assert.deepEqual(view.snapshot().vectorEndpoints, { kind: "all", cap: "ROUND" });
  apply({ kind: "undo" });
  assert.deepEqual(view.snapshot().vectorEndpoints, before.vectorEndpoints);
  apply({ kind: "redo" });
  assert.deepEqual(view.snapshot().vectorEndpoints, { kind: "all", cap: "ROUND" });
  apply({ kind: "select", ids: [branch.id, curve.id] });
  assert.deepEqual(view.snapshot().vectorEndpoints, { kind: "all", cap: "MIXED" });
  assert.equal(view.snapshot().vectorVertices, undefined);
  apply({ kind: "select", ids: [branch.id, line.id] });
  const setSharedCap = cap => apply({
    kind: "vector", op: "setStrokeEndpoint", ids: [branch.id, line.id], end: "all", cap,
  });
  assert.deepEqual(view.snapshot().vectorEndpoints, { kind: "all", cap: "MIXED" });
  assert.equal(setSharedCap("SQUARE").reason, undefined);
  assert.deepEqual(view.snapshot().vectorEndpoints, { kind: "all", cap: "SQUARE" });
  const sharedLine = editor.graph.getNode(line.id);
  assert.equal(sharedLine.type, "VECTOR");
  assert.deepEqual(getNodeLocalMatrix(sharedLine), lineMatrixBefore);
  apply({ kind: "undo" });
  assert.equal(editor.graph.getNode(line.id).type, "LINE");
  assert.deepEqual(view.snapshot().vectorEndpoints, { kind: "all", cap: "MIXED" });
  apply({ kind: "redo" });
  assert.equal(editor.graph.getNode(line.id).type, "VECTOR");
  assert.deepEqual(view.snapshot().vectorEndpoints, { kind: "all", cap: "SQUARE" });
  apply({ kind: "select", ids: [curve.id, mixed.id] });
  assert.deepEqual(view.snapshot().vectorEndpoints,
    { kind: "pair", start: "MIXED", end: "MIXED", canSwap: true });
  const read = session.attach("reader", "read");
  read.apply(read.request({ kind: "select", ids: [branch.id] }));
  assert.equal(read.snapshot().vectorEndpoints, undefined);
  assert.equal(read.snapshot().vectorVertices, undefined);
});

// 7. Stroke expansion (outlineStroke) + undo restoration.
await runCase("outline_stroke_expansion", async () => {
  const { editor, pageId, vec } = makeEditor();
  const stroked = editor.graph.createNode("VECTOR", pageId, {
    name: "StrokeToExpand",
    x: 30,
    y: 30,
    width: 140,
    height: 60,
    strokes: [solidStroke(0.15, 0.35, 0.75, 12)],
    vectorNetwork: {
      vertices: [{ x: 0, y: 30 }, { x: 70, y: 0 }, { x: 140, y: 30 }],
      segments: [
        { start: 0, end: 1, tangentStart: { x: 25, y: -20 }, tangentEnd: { x: -20, y: 0 } },
        { start: 1, end: 2, tangentStart: { x: 20, y: 0 }, tangentEnd: { x: -25, y: -20 } },
      ],
      regions: [],
    },
  });

  const made = vec.outlineStroke([stroked.id]);
  assert(Array.isArray(made) && made.length >= 1, "outlineStroke must produce vector node(s)");
  assert.equal(editor.graph.getNode(stroked.id), undefined, "original layer replaced");
  const outlinedNode = editor.graph.getNode(made[0]);
  assert.equal(outlinedNode.type, "VECTOR");
  assert(outlinedNode.fills.length >= 1, "outlined stroke becomes filled vector");

  editor.undoAction();
  assert.notEqual(editor.graph.getNode(stroked.id), undefined, "undo restores original stroked layer");

  // Refused outlineStroke on an unstroked node preserves prior selection.
  const unstroked = editor.graph.createNode("VECTOR", pageId, {
    name: "NoStroke",
    x: 0,
    y: 0,
    width: 20,
    height: 20,
  });
  editor.select([stroked.id]);
  assert.equal(vec.outlineStroke([unstroked.id]), null);
  assert.deepEqual([...editor.state.selectedIds], [stroked.id]);
});

// 8. FIG & SVG round-trip + CanvasKit pixel parity + negative control + visual capture.
await runCase("fig_svg_roundtrip_and_pixel_parity", async () => {
  const { editor, pageId, vec } = makeEditor();
  const frame = editor.graph.createNode("FRAME", pageId, {
    name: "LLP 0208 Step 1 Showcase",
    x: 0,
    y: 0,
    width: 560,
    height: 280,
    fills: [solidPaint(0.97, 0.98, 0.99)],
  });

  // (a) Open curved arrow path with swapped unequal caps.
  const arrow = editor.graph.createNode("VECTOR", frame.id, {
    name: "SwappedArrowCurve",
    x: 32,
    y: 36,
    width: 210,
    height: 90,
    strokes: [solidStroke(0.11, 0.24, 0.54, 7)],
    vectorNetwork: {
      vertices: [{ x: 10, y: 75 }, { x: 105, y: 12 }, { x: 200, y: 75 }],
      segments: [
        { start: 0, end: 1, tangentStart: { x: 35, y: -45 }, tangentEnd: { x: -35, y: 0 } },
        { start: 1, end: 2, tangentStart: { x: 35, y: 0 }, tangentEnd: { x: -35, y: -45 } },
      ],
      regions: [],
    },
  });
  vec.setStrokeEndpoint([arrow.id], "start", "ARROW_EQUILATERAL");
  vec.setStrokeEndpoint([arrow.id], "end", "CIRCLE_FILLED");
  vec.swapStrokeEndpoints([arrow.id]);

  // (b) Closed curved shape with hole + per-region fill.
  const holeShape = editor.graph.createNode("VECTOR", frame.id, {
    name: "RegionHoleShape",
    x: 290,
    y: 28,
    width: 110,
    height: 110,
    strokes: [solidStroke(0.12, 0.42, 0.34, 3)],
    vectorNetwork: {
      vertices: [
        { x: 0, y: 0, cornerRadius: 16 },
        { x: 110, y: 0, cornerRadius: 16 },
        { x: 110, y: 110, cornerRadius: 16 },
        { x: 0, y: 110, cornerRadius: 16 },
        { x: 32, y: 32 },
        { x: 78, y: 32 },
        { x: 78, y: 78 },
        { x: 32, y: 78 },
      ],
      segments: [
        { start: 0, end: 1, tangentStart: { x: 0, y: 0 }, tangentEnd: { x: 0, y: 0 } },
        { start: 1, end: 2, tangentStart: { x: 0, y: 0 }, tangentEnd: { x: 0, y: 0 } },
        { start: 2, end: 3, tangentStart: { x: 0, y: 0 }, tangentEnd: { x: 0, y: 0 } },
        { start: 3, end: 0, tangentStart: { x: 0, y: 0 }, tangentEnd: { x: 0, y: 0 } },
        { start: 4, end: 5, tangentStart: { x: 0, y: 0 }, tangentEnd: { x: 0, y: 0 } },
        { start: 5, end: 6, tangentStart: { x: 0, y: 0 }, tangentEnd: { x: 0, y: 0 } },
        { start: 6, end: 7, tangentStart: { x: 0, y: 0 }, tangentEnd: { x: 0, y: 0 } },
        { start: 7, end: 4, tangentStart: { x: 0, y: 0 }, tangentEnd: { x: 0, y: 0 } },
      ],
      regions: [],
    },
  });
  vec.setRegions(holeShape.id, [
    {
      windingRule: "EVENODD",
      loops: [[0, 1, 2, 3], [4, 5, 6, 7]],
      fills: [solidPaint(0.18, 0.68, 0.56)],
    },
  ]);

  // (c) Pencil freehand stroke inside frame.
  vec.pencilBegin(40, 195);
  for (let i = 1; i <= 10; i++) {
    vec.pencilAddPoint(40 + i * 20, 195 + Math.sin(i * 0.85) * 22, false);
  }
  vec.pencilCommit(frame.id);

  // (d) Outlined stroke inside frame.
  const toOutline = editor.graph.createNode("VECTOR", frame.id, {
    name: "OutlinedWave",
    x: 290,
    y: 175,
    width: 220,
    height: 60,
    strokes: [solidStroke(0.84, 0.34, 0.22, 14)],
    vectorNetwork: {
      vertices: [{ x: 0, y: 30 }, { x: 110, y: 5 }, { x: 220, y: 55 }],
      segments: [
        { start: 0, end: 1, tangentStart: { x: 35, y: -25 }, tangentEnd: { x: -35, y: 0 } },
        { start: 1, end: 2, tangentStart: { x: 35, y: 0 }, tangentEnd: { x: -35, y: 25 } },
      ],
      regions: [],
    },
  });
  const outlinedIds = vec.outlineStroke([toOutline.id]);
  assert(outlinedIds && outlinedIds.length >= 1);

  const beforeRender = await renderNodeRgba(editor.graph, frame.id, 1);
  if (visualOut) {
    await Bun.write(visualOut, beforeRender.png);
    console.log(`VISUAL ${visualOut} (${beforeRender.width}x${beforeRender.height})`);
  }

  // SVG keeps drawable outlines, not the FIG-specific editing fields.
  const svgOut = await svgFormat.exportContent(
    { graph: editor.graph, target: { scope: "node", nodeId: frame.id } },
    { layerIds: true },
  );
  const svgText =
    typeof svgOut.data === "string" ? svgOut.data : new TextDecoder().decode(svgOut.data);
  assert(svgText.includes("<svg") && svgText.includes("<path"), "SVG export must contain vector paths");
  assert.match(svgText, /<circle\b/, "SVG export must contain the round cap");
  const { editor: svgEditor, pageId: svgPageId } = makeEditor();
  const svgGraph = svgEditor.graph;
  const svgRoot = createSVGNodes(svgGraph, svgPageId, svgText, { transparentFrame: true });
  assert(svgRoot, "Step 1 SVG result did not import");
  assertStep1SVG(svgGraph, svgRoot, arrow, editor.graph.getNode(holeShape.id));
  const svgRender = await renderNodeRgba(svgGraph, svgRoot.id);
  assertEdgeDrift(beforeRender, svgRender, 3450, 54, "STEP1_SVG_PIXELS");
  if (visualOut) {
    const path = visualOut.replace(/(?:\.png)?$/, "-svg.png");
    await Bun.write(path, svgRender.png);
    console.log(`VISUAL ${path} (${svgRender.width}x${svgRender.height})`);
  }

  // FIG round-trip write -> read.
  const saved = await figFormat.writeDocument(editor.graph);
  const { graph: reloaded } = await figFormat.readDocument({
    name: "llp-0208-step1.fig",
    data: saved.data,
  });

  const reloadedPage = reloaded.getPages()[0];
  const reloadedFrame = reloaded.getNode(reloadedPage.childIds[0]);
  assert.equal(reloadedFrame.name, frame.name);
  assert.equal(reloadedFrame.childIds.length, frame.childIds.length);

  const reloadedArrow = reloadedFrame.childIds
    .map((id) => reloaded.getNode(id))
    .find((n) => n.name === "SwappedArrowCurve");
  assert(reloadedArrow, "reloaded arrow node missing");

  // Negative control: corrupt the swapped cap on the reloaded graph so both semantic
  // and pixel checks MUST catch the regression and fail!
  if (negativeControl) {
    const mutated = structuredClone(reloadedArrow.vectorNetwork);
    mutated.vertices[0].strokeCap = "ARROW_EQUILATERAL";
    mutated.vertices[2].strokeCap = "CIRCLE_FILLED";
    reloaded.updateNode(reloadedArrow.id, { vectorNetwork: mutated, strokeGeometry: [] });
  }

  // Semantic + pixel parity after FIG round-trip.
  const afterRender = await renderNodeRgba(reloaded, reloadedFrame.id, 1);
  const diff = diffPixels(beforeRender, afterRender);
  const startCap = reloadedArrow.vectorNetwork.vertices[0].strokeCap;
  const endCap = reloadedArrow.vectorNetwork.vertices[2].strokeCap;
  if (negativeControl) {
    assert(diff.changed > 0, "negative control must produce measurable pixel drift");
    console.log(
      `NEGATIVE_CONTROL_CAUGHT semantic=(${startCap},${endCap}) pixels=${diff.changed}/${diff.total} maxChannelDiff=${diff.maxChannelDiff}`,
    );
  }
  assert.equal(
    startCap,
    "CIRCLE_FILLED",
    "start cap must remain CIRCLE_FILLED after FIG round-trip",
  );
  assert.equal(
    endCap,
    "ARROW_EQUILATERAL",
    "end cap must remain ARROW_EQUILATERAL after FIG round-trip",
  );
  assert.equal(
    diff.changed,
    0,
    `FIG round-trip pixel drift detected: ${diff.changed}/${diff.total} pixels (max diff ${diff.maxChannelDiff})`,
  );
});

await runCase("boolean_operations_keep_operands_and_attribute_paint", () => {
  for (const operation of ["UNION", "SUBTRACT", "INTERSECT", "EXCLUDE"]) {
    const { editor, pageId, vec } = makeEditor();
    const base = editor.graph.createNode("RECTANGLE", pageId, {
      width: 80, height: 80, fills: [solidPaint(0, 0, 1)],
    });
    const top = editor.graph.createNode("RECTANGLE", pageId, {
      x: 40, width: 80, height: 80, fills: [solidPaint(1, 0, 0)],
      strokes: [solidStroke(0, 0, 0)],
    });
    editor.select([top.id, base.id]);
    assert.equal(typeof vec.booleanOperationSelected, "function", "vector controller must expose Boolean operations");
    const resultId = vec.booleanOperationSelected(operation);
    assert.equal(typeof resultId, "string");
    const result = editor.graph.getNode(resultId);
    assert.equal(result.type, "BOOLEAN_OPERATION");
    assert.equal(result.booleanOperation, operation);
    assert.deepEqual(result.childIds, [base.id, top.id]);
    assert.deepEqual(result.fills, (operation === "SUBTRACT" ? base : top).fills);
    assert.deepEqual(result.strokes, []);
    assert.deepEqual([...editor.state.selectedIds], [resultId]);
    for (const operand of [base, top]) {
      const child = editor.graph.getNode(operand.id);
      assert.equal(child.parentId, resultId);
      assert.equal(child.type, "RECTANGLE");
    }
  }
});

await runCase("boolean_operation_refusals_leave_selection_and_history_unchanged", () => {
  const { editor, pageId, vec } = makeEditor();
  const base = editor.graph.createNode("RECTANGLE", pageId);
  const locked = editor.graph.createNode("RECTANGLE", pageId, { locked: true });
  for (const selected of [[], [base.id], [locked.id, base.id]]) {
    editor.select(selected);
    assert.equal(vec.booleanOperationSelected("UNION"), null);
    assert.deepEqual([...editor.state.selectedIds], selected);
  }
  assert.throws(() => vec.booleanOperationSelected("DIFFERENCE"), { name: "TypeError" });
  assert.deepEqual([...editor.state.selectedIds], [locked.id, base.id]);
  assert.deepEqual(editor.graph.getNode(pageId).childIds, [base.id, locked.id]);
  assert.equal(editor.undo.canUndo, false);
});

await runCase("nested_boolean_undo_and_fig_svg_roundtrip", async () => {
  const { editor, pageId, vec } = makeEditor();
  const { graph } = editor;
  const frame = graph.createNode("FRAME", pageId, {
    name: "LLP 0208 Nested Subtraction", width: 232, height: 144, fills: [solidPaint(1, 1, 1)],
  });
  const base = graph.createNode("RECTANGLE", frame.id, {
    name: "Base", x: 16, y: 16, width: 200, height: 112, fills: [solidPaint(0, 0, 1)],
  });
  const hole = graph.createNode("RECTANGLE", frame.id, {
    name: "Hole", x: 48, y: 35, width: 136, height: 74, fills: [solidPaint(1, 0, 0)],
  });
  const cutter = graph.createNode("RECTANGLE", frame.id, {
    name: "Rotated cutter", x: 101, y: 36, width: 30, height: 72,
    rotation: 30, flipX: true, fills: [solidPaint(0, 1, 0)],
  });
  const originalMatrix = getWorldMatrix(cutter, graph);
  const assertCutterTransform = (g, node) => {
    getWorldMatrix(node, g).forEach((value, i) => {
      assert(Math.abs(value - originalMatrix[i]) < 0.01, `cutter world matrix differs at ${i}`);
    });
  };
  editor.select([cutter.id, hole.id]);
  const innerId = vec.booleanOperationSelected("SUBTRACT");
  editor.select([innerId, base.id]);
  const outerId = vec.booleanOperationSelected("SUBTRACT");
  assert.deepEqual(graph.getNode(outerId).childIds, [base.id, innerId]);
  assert.deepEqual(graph.getNode(innerId).childIds, [hole.id, cutter.id]);
  assertCutterTransform(graph, graph.getNode(cutter.id));

  editor.undoAction();
  assert.deepEqual([...editor.state.selectedIds], [innerId, base.id]);
  assert.deepEqual(graph.getNode(frame.id).childIds, [base.id, innerId]);
  assert.equal(graph.getNode(outerId), undefined);
  editor.undoAction();
  assert.deepEqual([...editor.state.selectedIds], [cutter.id, hole.id]);
  assert.deepEqual(graph.getNode(frame.id).childIds, [base.id, hole.id, cutter.id]);
  assertCutterTransform(graph, graph.getNode(cutter.id));
  editor.redoAction();
  assert.deepEqual([...editor.state.selectedIds], [innerId]);
  editor.redoAction();
  assert.deepEqual([...editor.state.selectedIds], [outerId]);
  assert.deepEqual(graph.getNode(frame.id).childIds, [outerId]);

  const before = await renderNodeRgba(graph, frame.id);
  const assertRenderedResult = (raster) => {
    const blue = [0, 0, 255, 255];
    const white = [255, 255, 255, 255];
    for (const [x, y, expected] of [
      [12, 72, white], [30, 72, blue], [55, 72, white],
      [116, 72, blue], [170, 72, white],
    ]) {
      const offset = 4 * (x + raster.width * y);
      assert.deepEqual([...raster.rgba.subarray(offset, offset + 4)], expected, `Boolean pixel at ${x},${y}`);
    }
  };
  assertRenderedResult(before);

  const saved = await figFormat.writeDocument(graph);
  const { graph: figGraph } = await figFormat.readDocument({ name: "nested-boolean.fig", data: saved.data });
  const [figFrame] = figGraph.getChildren(figGraph.getPages()[0].id);
  const [figOuter] = figGraph.getChildren(figFrame.id);
  const [figBase, figInner] = figGraph.getChildren(figOuter.id);
  const [figHole, figCutter] = figGraph.getChildren(figInner.id);
  assert.deepEqual([figOuter.type, figInner.type], ["BOOLEAN_OPERATION", "BOOLEAN_OPERATION"]);
  assert.deepEqual([figBase.name, figHole.name, figCutter.name], ["Base", "Hole", "Rotated cutter"]);
  assert.equal(figInner.booleanOperation, "SUBTRACT");
  assertCutterTransform(figGraph, figCutter);
  if (booleanNegativeControl) figGraph.updateNode(figOuter.id, { booleanOperation: "UNION" });
  const figDiff = diffPixels(before, await renderNodeRgba(figGraph, figFrame.id));
  if (booleanNegativeControl) {
    assert(figDiff.changed > 0, "wrong Boolean operation must produce measurable pixel drift");
    console.log(`BOOLEAN_NEGATIVE_CONTROL_CAUGHT pixels=${figDiff.changed}/${figDiff.total} maxChannelDiff=${figDiff.maxChannelDiff}`);
  }
  assert.equal(figGraph.getNode(figOuter.id).booleanOperation, "SUBTRACT", "FIG must preserve outer Boolean operation");
  assert.equal(figDiff.changed, 0, `Boolean FIG pixel drift: ${figDiff.changed}/${figDiff.total}`);

  const { graph: svgGraph, imported } = await exchangeSVG(graph, frame.id);
  const compound = svgGraph.flattenTree(imported.id).map(({ node }) => node).find((node) =>
    node.type === "VECTOR" && node.vectorNetwork?.regions.some((region) => region.loops.length === 3));
  assert(compound, "SVG must import the outer outline and two holes as an editable path");
  const svgRender = await renderNodeRgba(svgGraph, imported.id);
  assertRenderedResult(svgRender);
  assertEdgeDrift(before, svgRender, 0, 0, "BOOLEAN_SVG_PIXELS");

  if (visualOut) {
    await Bun.write(visualOut.replace(/(?:\.png)?$/, "-boolean-svg.png"), svgRender.png);
    const path = visualOut.replace(/(?:\.png)?$/, "-boolean.png");
    await Bun.write(path, before.png);
    console.log(`VISUAL ${path} (${before.width}x${before.height})`);
  }
});

function flattenFixture() {
  const made = makeEditor();
  const { editor, pageId, vec } = made;
  const { graph } = editor;
  const frame = graph.createNode("FRAME", pageId, {
    name: "LLP 0208 Flatten", width: 232, height: 144, fills: [solidPaint(1, 1, 1)],
  });
  const under = graph.createNode("RECTANGLE", frame.id, {
    name: "Under", x: 2, y: 2, width: 8, height: 8, fills: [solidPaint(0, 0, 0)],
  });
  const base = graph.createNode("RECTANGLE", frame.id, {
    name: "Base", x: 16, y: 16, width: 168, height: 112, fills: [solidPaint(0, 0, 1)],
  });
  const hole = graph.createNode("RECTANGLE", frame.id, {
    name: "Hole", x: 40, y: 35, width: 120, height: 74, fills: [solidPaint(1, 0, 0)],
  });
  const cutter = graph.createNode("RECTANGLE", frame.id, {
    name: "Rotated cutter", x: 85, y: 36, width: 30, height: 72,
    rotation: 30, flipX: true, fills: [solidPaint(0, 1, 0)],
  });
  editor.select([cutter.id, hole.id]);
  const innerId = vec.booleanOperationSelected("SUBTRACT");
  editor.select([innerId, base.id]);
  const outerId = vec.booleanOperationSelected("SUBTRACT");
  const badge = graph.createNode("ELLIPSE", frame.id, {
    name: "Badge", x: 160, y: 76, width: 60, height: 48, rotation: 20, fills: [solidPaint(1, 0, 0)],
  });
  const over = graph.createNode("RECTANGLE", frame.id, {
    name: "Over", x: 220, y: 2, width: 8, height: 8, fills: [solidPaint(0, 0, 0)],
  });
  return { ...made, graph, frame, under, outerId, badge, over };
}

const FLATTEN_SAMPLES = [
  [12, 72, null], [28, 72, "blue"], [48, 72, null], [100, 72, "blue"],
  [150, 72, null], [172, 40, "blue"], [200, 100, "red"],
  [83, 42, "blue"], [117, 42, null],
];
const SAMPLE_RGBA = { blue: [0, 0, 255, 255], red: [255, 0, 0, 255], [null]: [255, 255, 255, 255] };

function assertSamples(raster, label) {
  for (const [x, y, color] of FLATTEN_SAMPLES) {
    const offset = 4 * (x + raster.width * y);
    assert.deepEqual([...raster.rgba.subarray(offset, offset + 4)], SAMPLE_RGBA[color], `${label} pixel at ${x},${y}`);
  }
}

// Flattening and SVG exchange may move antialiased edge coverage, never fills.
function assertEdgeDrift(source, other, maxChanged, maxChannel, label) {
  const drift = diffPixels(source, other);
  console.log(`${label} changed=${drift.changed}/${drift.total} maxChannelDiff=${drift.maxChannelDiff}`);
  assert(drift.changed <= maxChanged, `${label} changed ${drift.changed} pixels`);
  assert(drift.maxChannelDiff <= maxChannel, `${label} channel drift ${drift.maxChannelDiff}`);
  const pixel = (x, y) => x < 0 || x >= source.width || y < 0 || y >= source.height
    ? "0,0,0,0"
    : source.rgba.subarray(4 * (x + source.width * y), 4 * (x + source.width * y) + 4).join();
  for (let y = 0; y < source.height; y++) {
    for (let x = 0; x < source.width; x++) {
      const at = 4 * (x + source.width * y);
      if (source.rgba.subarray(at, at + 4).every((v, i) => v === other.rgba[at + i])) continue;
      const onEdge = [[-1, 0], [1, 0], [0, -1], [0, 1]].some(([dx, dy]) => pixel(x + dx, y + dy) !== pixel(x, y));
      assert(onEdge, `${label} drift away from an edge at ${x},${y}`);
    }
  }
}

function assertRegionHits(graph, vector) {
  for (const [x, y, color] of FLATTEN_SAMPLES) {
    const index = regionAtPoint(vector.vectorNetwork, { x: x - vector.x, y: y - vector.y });
    if (color === null) {
      assert.equal(index, null, `no region expected at ${x},${y}`);
      continue;
    }
    assert.notEqual(index, null, `region expected at ${x},${y}`);
    const [fill] = vector.vectorNetwork.regions[index].fills ?? vector.fills;
    assert.deepEqual([fill.color.r, fill.color.g, fill.color.b], SAMPLE_RGBA[color].slice(0, 3).map((v) => v / 255), `region paint at ${x},${y}`);
  }
}

function assertFlattenSVGRegionHits(graph, root, name) {
  const vectors = svgLayerVectors(graph, root, name);
  assert.equal(vectors.length, 2, "Flatten SVG must import two painted paths");
  if (flattenSVGNegativeControl) {
    graph.updateNode(vectors[1].id, { fills: [solidPaint(0, 1, 0)] });
  }
  const paths = vectors.map(({ id }) => {
    const node = graph.getNode(id);
    const toLocal = Matrix.invert(getWorldMatrix(node, graph));
    assert(toLocal, "Flatten SVG path must have an invertible transform");
    return { node, toLocal };
  });
  const samples = [
    ...FLATTEN_SAMPLES.map(([x, y, color]) => [x, y, color === null ? [] : [SAMPLE_RGBA[color]]]),
    [172, 100, [SAMPLE_RGBA.blue, SAMPLE_RGBA.red]],
  ];
  for (const [x, y, expected] of samples) {
    const actual = paths.flatMap(({ node, toLocal }) => {
      const point = Matrix.mapPoint(toLocal, { x, y });
      const index = regionAtPoint(node.vectorNetwork, point);
      if (index === null) return [];
      const [fill] = node.vectorNetwork.regions[index].fills ?? node.fills;
      return [fillRGBA(fill)];
    });
    assert.deepEqual(actual, expected, `Flatten SVG region hits at ${x},${y}`);
  }
}

await runCase("precise_svg_exchange_handles_rotated_booleans_strokes_and_clips", async () => {
  const source = makeEditor();
  const graph = source.editor.graph;
  const frame = graph.createNode("FRAME", source.pageId, { width: 160, height: 120, fills: [] });
  const fills = [solidPaint(1, 0, 0)];
  const base = graph.createNode("RECTANGLE", frame.id, { x: 20, y: 20, width: 70, height: 60, fills });
  const cutter = graph.createNode("RECTANGLE", frame.id, { x: 55, y: 35, width: 60, height: 50, fills });
  source.editor.select([base.id, cutter.id]);
  const booleanId = source.vec.booleanOperationSelected("SUBTRACT");
  graph.updateNode(booleanId, { rotation: 30 });
  const exchanged = await exchangeSVG(graph, frame.id);
  assertEdgeDrift(
    await renderNodeRgba(graph, frame.id),
    await renderNodeRgba(exchanged.graph, exchanged.imported.id),
    0, 0, "ROTATED_BOOLEAN_SVG_PIXELS",
  );

  source.editor.select([booleanId]);
  const vectorId = source.vec.flattenSelected();
  assert.match(await exportVectorSVG(graph, vectorId, renderer), /\sd="[^"]*\.\d{3}/, "a vector exported alone keeps full precision");

  const open = makeEditor();
  const openGraph = open.editor.graph;
  const operand = openGraph.createNode("VECTOR", open.pageId, {
    x: 10, y: 10, width: 60, height: 50, fills,
    vectorNetwork: {
      vertices: [{ x: 0, y: 0 }, { x: 60, y: 0 }, { x: 30, y: 50 }],
      segments: [0, 1].map((start) => ({ start, end: start + 1, tangentStart: { x: 0, y: 0 }, tangentEnd: { x: 0, y: 0 } })),
      regions: [],
    },
  });
  const lone = openGraph.createNode("BOOLEAN_OPERATION", open.pageId, { width: 100, height: 100, booleanOperation: "UNION", fills }).id;
  openGraph.reparentNode(operand.id, lone);
  const outline = /\sd="[^"]*"/;
  const core = await svgFormat.exportContent({ graph: openGraph, target: { scope: "node", nodeId: lone } });
  assert.equal(
    (await exportVectorSVG(openGraph, lone, renderer)).match(outline)?.[0],
    core.data.match(outline)[0],
    "a Boolean of one open path keeps its outline",
  );

  const holed = makeEditor();
  const holedGraph = holed.editor.graph;
  const holedFrame = holedGraph.createNode("FRAME", holed.pageId, { width: 100, height: 100, fills: [] });
  const straight = (start, end) => ({ start, end, tangentStart: { x: 0, y: 0 }, tangentEnd: { x: 0, y: 0 } });
  // A closed square and, wound the other way, an open one inside it.
  const ring = holedGraph.createNode("VECTOR", holedFrame.id, {
    x: 10, y: 10, width: 80, height: 80, fills,
    vectorNetwork: {
      vertices: [[0, 0], [80, 0], [80, 80], [0, 80], [20, 20], [20, 60], [60, 60], [60, 20]].map(([x, y]) => ({ x, y })),
      segments: [straight(0, 1), straight(1, 2), straight(2, 3), straight(3, 0), straight(4, 5), straight(5, 6), straight(6, 7)],
      regions: [],
    },
  });
  const union = holedGraph.createNode("BOOLEAN_OPERATION", holedFrame.id, { width: 100, height: 100, booleanOperation: "UNION", fills }).id;
  holedGraph.reparentNode(ring.id, union);
  const reread = await exchangeSVG(holedGraph, holedFrame.id);
  const holedPixels = await renderNodeRgba(holedGraph, holedFrame.id);
  assertEdgeDrift(holedPixels, await renderNodeRgba(reread.graph, reread.imported.id), 0, 0, "OPEN_HOLE_SVG_PIXELS");

  const forked = makeEditor();
  const forkedGraph = forked.editor.graph;
  const forkedFrame = forkedGraph.createNode("FRAME", forked.pageId, { width: 100, height: 100, fills: [] });
  // A region of two open loops, the second starting where the first ends, as a filled SVG path can hold.
  const fork = forkedGraph.createNode("VECTOR", forkedFrame.id, {
    x: 10, y: 10, width: 80, height: 80, fills,
    vectorNetwork: {
      vertices: [[0, 0], [80, 0], [40, 40], [80, 80], [0, 80]].map(([x, y]) => ({ x, y })),
      segments: [straight(0, 1), straight(1, 2), straight(2, 3), straight(3, 4)],
      regions: [{ windingRule: "NONZERO", loops: [[0, 1], [2, 3]] }],
    },
  });
  const joined = forkedGraph.createNode("BOOLEAN_OPERATION", forkedFrame.id, { width: 100, height: 100, booleanOperation: "UNION", fills }).id;
  forkedGraph.reparentNode(fork.id, joined);
  const forkedSVG = await exportVectorSVG(forkedGraph, forkedFrame.id, renderer);
  const coreSVG = (await svgFormat.exportContent({ graph: forkedGraph, target: { scope: "node", nodeId: forkedFrame.id } })).data;
  const moves = (svg) => [...svg.match(/\sd="([^"]*)"/)[1].matchAll(/M([^LCZ]*)/g)].map((match) => match[1].trim()).sort();
  assert(moves(coreSVG).length > 1, "fixture must draw more than one contour");
  const reforked = await exchangeSVG(forkedGraph, forkedFrame.id);
  assertEdgeDrift(await renderNodeRgba(forkedGraph, forkedFrame.id), await renderNodeRgba(reforked.graph, reforked.imported.id), 0, 0, "FORKED_CONTOUR_SVG_PIXELS");
  assert.deepEqual(moves(forkedSVG), moves(coreSVG), "each open contour keeps its own start");

  const twins = makeEditor();
  const twinGraph = twins.editor.graph;
  const twinFrame = twinGraph.createNode("FRAME", twins.pageId, { width: 200, height: 100, fills: [] });
  // Two layers of each kind whose path data differs only past the hundredths.
  for (const [index, x] of [30.001, 30.004].entries()) {
    const vertices = [{ x: 0, y: 0 }, { x, y: 0 }, { x: 0, y: 30 }];
    twinGraph.createNode("VECTOR", twinFrame.id, {
      x: index * 40, width: 31, height: 30, fills,
      vectorNetwork: {
        vertices,
        segments: [straight(0, 1), straight(1, 2), straight(2, 0)],
        regions: [{ windingRule: "NONZERO", loops: [[0, 1, 2]] }],
      },
    });
    // Move to (0, 0), line to (x + 10, 0), line to (0, 30), close.
    const blob = new DataView(new ArrayBuffer(28));
    [[0, 1, 0, 0], [9, 2, x + 10, 0], [18, 2, 0, 30]].forEach(([at, command, px, py]) => {
      blob.setUint8(at, command);
      blob.setFloat32(at + 1, px, true);
      blob.setFloat32(at + 5, py, true);
    });
    blob.setUint8(27, 0);
    twinGraph.createNode("VECTOR", twinFrame.id, {
      x: 80 + index * 50, width: 41, height: 30, fills,
      fillGeometry: [{ windingRule: "NONZERO", commandsBlob: new Uint8Array(blob.buffer) }],
    });
  }
  const twinSVG = await exportVectorSVG(twinGraph, twinFrame.id, renderer);
  const outlines = [...twinSVG.matchAll(/\sd="([^"]*)"/g)].map((match) => match[1]);
  assert.deepEqual(
    outlines.map((d) => Number(d.match(/L([\d.]+)/)[1]).toFixed(3)),
    ["30.001", "40.001", "30.004", "40.004"],
    "outlines alike to the hundredth keep their own coordinates",
  );
  assert(outlines.every((d) => d.match(/M/g).length === 1), "export adds nothing to an outline");

  const markup = '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="60" viewBox="0 0 40 30">'
    + '<defs><linearGradient id="g"><stop offset="0" stop-color="red"/><stop offset="1" stop-color="blue"/></linearGradient>'
    + '<clipPath id="c"><rect x="2" y="2" width="30" height="24"/></clipPath></defs>'
    + '<g clip-path="url(#c)"><path d="M4 4H36V26H4Z" fill="url(#g)" stroke="black" stroke-width="3"/></g></svg>';
  const [expected, actual] = [createSVGNodes, importVectorSVG].map((read) => {
    const target = makeEditor();
    return { graph: target.editor.graph, root: read(target.editor.graph, target.pageId, markup) };
  });
  const weights = ({ graph: imported, root }) =>
    imported.flattenTree(root.id).flatMap(({ node }) => node.strokes.map((stroke) => stroke.weight));
  assert.deepEqual(weights(actual), weights(expected));
  assert.deepEqual(weights(actual), [6]);
  assertEdgeDrift(
    await renderNodeRgba(expected.graph, expected.root.id),
    await renderNodeRgba(actual.graph, actual.root.id),
    0, 0, "IMPORTED_STROKE_CLIP_SVG_PIXELS",
  );
  // Core applies the root's transform after the viewBox scale, so its translation is in viewport units.
  const moved = markup.replace("<svg ", '<!-- <svg> --><svg transform="translate(7 5) rotate(10)" ');
  const [placed, replaced] = [createSVGNodes, importVectorSVG].map((read) => {
    const target = makeEditor();
    const root = read(target.editor.graph, target.pageId, moved);
    return target.editor.graph.flattenTree(root.id).filter(({ node }) => node.type === "VECTOR")
      .map(({ node }) => getWorldMatrix(node, target.editor.graph));
  });
  assert.equal(replaced.length, placed.length);
  placed.forEach((matrix, index) => matrix.forEach((value, at) => {
    assert(Math.abs(value - replaced[index][at]) < 0.02, `root transform placement ${value} became ${replaced[index][at]}`);
  }));
  assert.equal(importVectorSVG(graph, source.pageId, "not svg"), null);
});

await runCase("curved_boolean_svg_roundtrip", async () => {
  // Skia's weighted conics become cubics at Flatten, before SVG exchange.
  // At 30°, Core also rounds the Boolean's fractional rotation pivot on export.
  for (const { rotation, flattenPixels, roundtripPixels, exchangePixels, exchangeChannel } of [
    { rotation: 0, flattenPixels: 215, roundtripPixels: 215, exchangePixels: 0, exchangeChannel: 0 },
    { rotation: 30, flattenPixels: 244, roundtripPixels: 241, exchangePixels: 11, exchangeChannel: 2 },
  ]) {
    const { editor, pageId, vec } = makeEditor();
    const { graph } = editor;
    const frame = graph.createNode("FRAME", pageId, { width: 160, height: 120, fills: [] });
    const fills = [solidPaint(1, 0, 0)];
    const base = graph.createNode("ELLIPSE", frame.id, { x: 20, y: 20, width: 70, height: 60, fills });
    const cutter = graph.createNode("ELLIPSE", frame.id, { x: 55, y: 35, width: 60, height: 50, fills });
    editor.select([base.id, cutter.id]);
    const booleanId = vec.booleanOperationSelected("SUBTRACT");
    assert(booleanId, "ellipse subtraction must create a Boolean");
    graph.updateNode(booleanId, { rotation });
    const source = await renderNodeRgba(graph, frame.id);

    editor.select([booleanId]);
    assert(vec.flattenSelected(), "ellipse subtraction must flatten to an editable vector");
    const flat = await renderNodeRgba(graph, frame.id);
    editor.undoAction();

    if (curvedBooleanNegativeControl) {
      graph.updateNode(cutter.id, { x: graph.getNode(cutter.id).x + 5 });
    }
    const exchanged = await exchangeSVG(graph, frame.id);
    const svg = await renderNodeRgba(exchanged.graph, exchanged.imported.id);
    const label = `CURVED_BOOLEAN_${rotation}`;
    assertEdgeDrift(source, flat, flattenPixels, 255, `${label}_PRE_SVG`);
    assertEdgeDrift(source, svg, roundtripPixels, 255, `${label}_POST_SVG`);
    assertEdgeDrift(flat, svg, exchangePixels, exchangeChannel, `${label}_EXCHANGE_ONLY`);
    if (visualOut && rotation === 30) {
      const path = visualOut.replace(/(?:\.png)?$/, "-curved-boolean.png");
      await Bun.write(path, svg.png);
      console.log(`VISUAL ${path} (${svg.width}x${svg.height})`);
    }
  }
});

await runCase("flatten_refusals_leave_selection_and_history_unchanged", () => {
  const { editor, pageId, vec } = makeEditor();
  const base = editor.graph.createNode("RECTANGLE", pageId);
  const locked = editor.graph.createNode("RECTANGLE", pageId, { locked: true });
  const frame = editor.graph.createNode("FRAME", pageId);
  const child = editor.graph.createNode("RECTANGLE", frame.id);
  for (const selected of [[], [locked.id, base.id], [base.id, child.id]]) {
    editor.select(selected);
    assert.equal(vec.flattenSelected(), null);
    assert.deepEqual([...editor.state.selectedIds], selected);
  }
  assert.deepEqual(editor.graph.getNode(pageId).childIds, [base.id, locked.id, frame.id]);
  assert.equal(editor.undo.canUndo, false);
});

await runCase("flatten_keeps_pending_node_edit", () => {
  const { editor, pageId, vec } = makeEditor();
  vec.penAddVertex(0, 0, pageId);
  vec.penAddVertex(100, 0, pageId);
  vec.penAddVertex(100, 100, pageId);
  vec.penCommit(true);
  const [sourceId] = editor.graph.getNode(pageId).childIds;
  vec.enterNodeEdit(sourceId);
  const edit = vec.nodeEditState();
  edit.vertices[1] = { ...edit.vertices[1], x: 160 };
  const vectorId = vec.flattenSelected();
  assert.equal(typeof vectorId, "string");
  assert.equal(vec.nodeEditState(), null);
  assert.equal(editor.graph.getNode(vectorId).width, 160, "Flatten must keep the pending vertex move");
  editor.undoAction();
  assert.equal(editor.graph.getNode(sourceId).width, 160);
  editor.undoAction();
  assert.equal(editor.graph.getNode(sourceId).width, 100);
});

await runCase("flatten_refusal_leaves_pending_node_edit_cancelable", () => {
  for (const [type, props, nested] of [
    ["RECTANGLE", {}, true],
    ["RECTANGLE", { locked: true }, false],
    ["SECTION", {}, false],
  ]) {
    const { editor, pageId, vec } = makeEditor();
    vec.penAddVertex(0, 0, pageId);
    vec.penAddVertex(100, 0, pageId);
    vec.penAddVertex(100, 100, pageId);
    vec.penCommit(true);
    const [sourceId] = editor.graph.getNode(pageId).childIds;
    const parentId = nested ? editor.graph.createNode("FRAME", pageId).id : pageId;
    const other = editor.graph.createNode(type, parentId, props);
    vec.enterNodeEdit(sourceId);
    const edit = vec.nodeEditState();
    edit.vertices[1] = { ...edit.vertices[1], x: 160 };
    editor.select([sourceId, other.id]);
    const steps = editor.undo.undoStack.length;
    assert.equal(vec.flattenSelected(), null);
    assert.equal(editor.undo.undoStack.length, steps, `${type} refusal must not record the pending edit`);
    assert.equal(editor.graph.getNode(sourceId).width, 100);
    assert.equal(vec.nodeEditState().vertices[1].x, 160);
    vec.exitNodeEdit(false);
    assert.equal(editor.graph.getNode(sourceId).width, 100, "the refused edit must still cancel");
  }
});

await runCase("flatten_nested_boolean_paint_attribution_undo_and_hits", async () => {
  const { editor, graph, vec, frame, under, outerId, badge, over } = flattenFixture();
  const before = await renderNodeRgba(graph, frame.id);
  assertSamples(before, "source");
  editor.select([badge.id, outerId]);
  assert.equal(typeof vec.flattenSelected, "function", "vector controller must expose Flatten");
  const vectorId = vec.flattenSelected();
  assert.equal(typeof vectorId, "string");
  assert.deepEqual(graph.getNode(frame.id).childIds, [under.id, vectorId, over.id]);
  assert.deepEqual([...editor.state.selectedIds], [vectorId]);
  const vector = graph.getNode(vectorId);
  assert.equal(vector.type, "VECTOR");
  assert.equal(vector.name, "Vector");
  assert.equal(vector.rotation, 0);
  assert.equal(graph.getNode(outerId), undefined);
  assert.equal(graph.getNode(badge.id), undefined);
  assertRegionHits(graph, vector);
  const after = await renderNodeRgba(graph, frame.id);
  assertSamples(after, "flattened");
  assertEdgeDrift(before, after, 200, 32, "FLATTEN_PIXELS");

  editor.undoAction();
  assert.deepEqual([...editor.state.selectedIds], [badge.id, outerId]);
  assert.deepEqual(graph.getNode(frame.id).childIds, [under.id, outerId, badge.id, over.id]);
  assert.equal(graph.getNode(vectorId), undefined);
  assert.equal(diffPixels(before, await renderNodeRgba(graph, frame.id)).changed, 0);
  editor.redoAction();
  assert.deepEqual([...editor.state.selectedIds], [vectorId]);
  assert.deepEqual(graph.getNode(frame.id).childIds, [under.id, vectorId, over.id]);
  assert.equal(diffPixels(after, await renderNodeRgba(graph, frame.id)).changed, 0);

  const saved = await figFormat.writeDocument(graph);
  const { graph: figGraph } = await figFormat.readDocument({ name: "flatten.fig", data: saved.data });
  const [figFrame] = figGraph.getChildren(figGraph.getPages()[0].id);
  const figVector = figGraph.getChildren(figFrame.id)[1];
  assert.equal(figVector.type, "VECTOR");
  if (flattenNegativeControl) {
    const network = structuredClone(figVector.vectorNetwork);
    for (const region of network.regions) delete region.fills;
    figGraph.updateNode(figVector.id, { vectorNetwork: network, fillGeometry: [] });
  }
  const figRender = await renderNodeRgba(figGraph, figFrame.id);
  const figDiff = diffPixels(after, figRender);
  if (flattenNegativeControl) {
    assert(figDiff.changed > 0, "lost region paints must produce measurable pixel drift");
    console.log(`FLATTEN_NEGATIVE_CONTROL_CAUGHT pixels=${figDiff.changed}/${figDiff.total} maxChannelDiff=${figDiff.maxChannelDiff}`);
  }
  assertRegionHits(figGraph, figGraph.getNode(figVector.id));
  assert.equal(figDiff.changed, 0, `Flatten FIG pixel drift: ${figDiff.changed}/${figDiff.total}`);

  const { graph: svgGraph, imported } = await exchangeSVG(graph, frame.id, { layerIds: true });
  assertFlattenSVGRegionHits(svgGraph, imported, vector.name);
  const svgRender = await renderNodeRgba(svgGraph, imported.id);
  assertSamples(svgRender, "SVG");
  assertEdgeDrift(after, svgRender, 0, 0, "FLATTEN_SVG_PIXELS");

  if (visualOut) {
    await Bun.write(visualOut.replace(/(?:\.png)?$/, "-flatten-svg.png"), svgRender.png);
    const path = visualOut.replace(/(?:\.png)?$/, "-flatten.png");
    await Bun.write(path, after.png);
    console.log(`VISUAL ${path} (${after.width}x${after.height})`);
  }
});

// Image vectorization with a fixed SVG result standing in for a provider.
// Shapes are in the 64x48 source image; the image layer draws it at 2x.
const IMAGE_SHAPES = [
  { d: "M4 20A14 14 0 1 0 32 20A14 14 0 1 0 4 20ZM12 20A6 6 0 1 0 24 20A6 6 0 1 0 12 20Z", rule: "evenodd", rgb: [0, 0, 255], alpha: 1 },
  { d: "M36 6H56V26H36ZM42 12V20H50V12Z", rule: "nonzero", rgb: [0, 255, 0], alpha: 1, turn: [20, 46, 16] },
  { d: "M30 32H58L30 44Z", rule: "nonzero", rgb: [255, 0, 0], alpha: 0.5 },
];
const IMAGE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 48" width="341" height="256">${IMAGE_SHAPES.map(
  ({ d, rule, rgb, alpha, turn }) =>
    `<path d="${d}" fill="rgb(${rgb})" fill-rule="${rule}" fill-opacity="${alpha}"${turn ? ` transform="rotate(${turn})"` : ""}/>`,
).join("")}</svg>`;
// Board coordinates of the unflipped layer: [x, y, paint index or null].
const IMAGE_SAMPLES = [
  [16, 40, 0], [36, 40, null], [56, 40, 0], [76, 32, 1], [92, 32, null], [108, 32, 1],
  [68, 70, 2], [112, 84, null], [4, 4, null], [124, 92, null],
];

// The shapes rasterized by CanvasKit alone, at `scale` pixels per image pixel.
function drawShapes(width, height, scale) {
  const target = ck.MakeSurface(width, height);
  const canvas = target.getCanvas();
  canvas.clear(ck.TRANSPARENT);
  canvas.scale(scale, scale);
  for (const { d, rule, rgb, alpha, turn } of IMAGE_SHAPES) {
    const path = ck.Path.MakeFromSVGString(d);
    path.setFillType(rule === "evenodd" ? ck.FillType.EvenOdd : ck.FillType.Winding);
    const paint = new ck.Paint();
    paint.setAntiAlias(true);
    paint.setColor(ck.Color(...rgb, alpha));
    canvas.save();
    if (turn) canvas.rotate(...turn);
    canvas.drawPath(path, paint);
    canvas.restore();
    paint.delete();
    path.delete();
  }
  const image = target.makeImageSnapshot();
  const png = image.encodeToBytes();
  const rgba = image.readPixels(0, 0, {
    width, height, alphaType: ck.AlphaType.Unpremul,
    colorType: ck.ColorType.RGBA_8888, colorSpace: ck.ColorSpace.SRGB,
  });
  image.delete();
  target.delete();
  return { png, rgba, width, height };
}

function imageFixture(props = {}) {
  const made = makeEditor();
  const { editor, pageId } = made;
  const { graph } = editor;
  const hash = "llp0208-image";
  graph.images.set(hash, drawShapes(64, 48, 1).png);
  const board = graph.createNode("FRAME", pageId, { name: "LLP 0208 Vectorize", width: 128, height: 96, fills: [] });
  const fill = { type: "IMAGE", color: { r: 0, g: 0, b: 0, a: 1 }, opacity: 1, visible: true, imageHash: hash, imageScaleMode: "FILL" };
  const image = graph.createNode("RECTANGLE", board.id, { name: "Photo", width: 128, height: 96, fills: [fill], ...props });
  editor.select([image.id]);
  return { ...made, graph, board, image, fill, hash };
}

// Differences may sit only within two pixels of an edge in `reference`.
function assertNearEdges(reference, other, maxChanged, maxAlpha, label, noise = 0) {
  const drift = diffPixels(reference, other);
  console.log(`${label} changed=${drift.changed}/${drift.total} maxChannelDiff=${drift.maxChannelDiff}`);
  assert(drift.changed <= maxChanged, `${label} changed ${drift.changed} pixels`);
  const { width, height } = reference;
  const pixel = (raster, x, y) => raster.rgba.subarray(4 * (x + width * y), 4 * (x + width * y) + 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const a = pixel(reference, x, y);
      const b = pixel(other, x, y);
      if (a.every((v, i) => Math.abs(v - b[i]) <= noise)) continue;
      let onEdge = false;
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          const [nx, ny] = [x + dx, y + dy];
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
          if (pixel(reference, nx, ny).some((v, i) => v !== a[i])) onEdge = true;
        }
      }
      assert(onEdge, `${label} drift away from an edge at ${x},${y}: ${a} != ${b}`);
      assert(Math.abs(a[3] - b[3]) <= maxAlpha, `${label} alpha drift at ${x},${y}: ${a[3]} != ${b[3]}`);
    }
  }
}

function assertImageHits(graph, boardId, label) {
  const vectors = [...graph.flattenTree(boardId)].map(({ node }) => node).filter((node) => node.type === "VECTOR");
  assert.equal(vectors.length, 3, `${label} vector count`);
  const origin = (node) => {
    const at = { x: 0, y: 0 };
    for (let n = node; n.id !== boardId; n = graph.getNode(n.parentId)) {
      at.x += n.x;
      at.y += n.y;
    }
    return at;
  };
  for (const [x, y, expected] of IMAGE_SAMPLES) {
    const hits = [];
    for (const vector of vectors) {
      const at = origin(vector);
      const index = regionAtPoint(vector.vectorNetwork, { x: x - at.x, y: y - at.y });
      if (index === null) continue;
      const [fill] = vector.vectorNetwork.regions[index].fills ?? vector.fills;
      hits.push([fill.color.r, fill.color.g, fill.color.b].map((v) => Math.round(v * 255)).join() + `@${fill.opacity}`);
    }
    const want = expected === null ? [] : [`${IMAGE_SHAPES[expected].rgb}@${IMAGE_SHAPES[expected].alpha}`];
    assert.deepEqual(hits, want, `${label} hit at ${x},${y}`);
  }
}

async function writeComparison(path, before, after) {
  const scale = 3;
  const gap = 24;
  const width = before.width * scale * 2 + gap;
  const height = before.height * scale;
  const target = ck.MakeSurface(width, height);
  const canvas = target.getCanvas();
  canvas.clear(ck.WHITE);
  const gray = new ck.Paint();
  gray.setColor(ck.Color(210, 210, 210, 1));
  [before, after].forEach((raster, side) => {
    const left = side * (before.width * scale + gap);
    for (let y = 0; y < height; y += 12) {
      for (let x = ((y / 12) % 2) * 12; x < before.width * scale; x += 24) {
        canvas.drawRect(ck.XYWHRect(left + x, y, 12, 12), gray);
      }
    }
    const image = ck.MakeImageFromEncoded(raster.png);
    canvas.drawImageRect(image, ck.XYWHRect(0, 0, raster.width, raster.height), ck.XYWHRect(left, 0, raster.width * scale, height), new ck.Paint());
    image.delete();
  });
  const snapshot = target.makeImageSnapshot();
  await Bun.write(path, snapshot.encodeToBytes());
  console.log(`VISUAL ${path} (${width}x${height}: image layer, vectorized)`);
  snapshot.delete();
  target.delete();
  gray.delete();
}

await runCase("vectorize_refusals_leave_document_unchanged", async () => {
  const { editor, graph, vec, board, image, fill, hash } = imageFixture();
  assert.equal(typeof vec.vectorizeImage, "function", "vector controller must expose image vectorization");
  const never = () => assert.fail("vectorizer must not be called");
  const unchanged = (label) => {
    assert.deepEqual(graph.getNode(board.id).childIds, [image.id], label);
    assert.equal(editor.undo.canUndo, false, label);
  };

  assert.equal(vec.canVectorizeImage(), true);
  editor.select([image.id, board.id]);
  assert.equal(vec.canVectorizeImage(), false);
  editor.select([board.id]);
  assert.equal(vec.canVectorizeImage(), false);
  editor.select([image.id]);
  for (const fills of [[solidPaint(1, 0, 0)], [fill, solidPaint(1, 0, 0)], []]) {
    graph.updateNode(image.id, { fills });
    assert.equal(vec.canVectorizeImage(), false);
    assert.equal(await vec.vectorizeImage(image.id, never), null);
  }
  graph.updateNode(image.id, { fills: [fill] });
  assert.equal(await vec.vectorizeImage(board.id, never), null);
  await assert.rejects(vec.vectorizeImage(image.id), TypeError);

  const bytes = graph.images.get(hash);
  graph.images.delete(hash);
  await assert.rejects(vec.vectorizeImage(image.id, never), /image data is missing/);
  graph.images.set(hash, new Uint8Array([1, 2, 3]));
  await assert.rejects(vec.vectorizeImage(image.id, never), /Could not prepare/);
  graph.images.set(hash, bytes);

  await assert.rejects(vec.vectorizeImage(image.id, async () => { throw new Error("provider down"); }), /provider down/);
  await assert.rejects(vec.vectorizeImage(image.id, async () => "<svg xmlns=\"http://www.w3.org/2000/svg\"/>"), /no editable paths/);
  const hidden = IMAGE_SVG.replaceAll("<path ", '<path display="none" ');
  await assert.rejects(vec.vectorizeImage(image.id, async () => hidden), /no editable paths|Could not replace/);
  const moves = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 48"><path d="M4 4M60 44" fill="#000"/></svg>';
  await assert.rejects(vec.vectorizeImage(image.id, async () => moves), /no editable paths/);
  unchanged("move-only paths");
  unchanged("refusals");

  let release;
  const pending = vec.vectorizeImage(image.id, () => new Promise((resolve) => { release = resolve; }));
  assert.equal(vec.canVectorizeImage(), false, "one vectorization at a time");
  assert.equal(await vec.vectorizeImage(image.id, never), null);
  graph.updateNode(image.id, { fills: [{ ...fill, imageHash: "replaced" }] });
  release(IMAGE_SVG);
  await assert.rejects(pending, /image changed/);
  graph.updateNode(image.id, { fills: [fill] });
  assert.equal(vec.canVectorizeImage(), true, "a failed run must release the guard");
  unchanged("stale result");
});

await runCase("vectorize_alpha_edge_undo_hits_and_fig_svg_roundtrip", async () => {
  const { editor, graph, vec, board, image } = imageFixture();
  const source = await renderNodeRgba(graph, board.id);
  let sent;
  const frameId = await vec.vectorizeImage(image.id, async (png) => {
    const decoded = ck.MakeImageFromEncoded(png);
    sent = [decoded.width(), decoded.height()];
    decoded.delete();
    return IMAGE_SVG.replace("</svg>", '<path d="M8 8" fill="#000"/></svg>');
  });
  assert.deepEqual(sent, [341, 256], "the provider receives the prepared PNG");
  assert.deepEqual(graph.getNode(board.id).childIds, [frameId]);
  assert.deepEqual([...editor.state.selectedIds], [frameId]);
  assert.equal(graph.getNode(image.id), undefined);
  const frame = graph.getNode(frameId);
  assert.equal(frame.type, "FRAME");
  assert.equal(frame.name, "Photo");
  assert.deepEqual(frame.fills, []);
  assert.deepEqual(graph.getChildren(frameId).map((node) => node.type), ["VECTOR", "VECTOR", "VECTOR"]);
  assertImageHits(graph, board.id, "vectorized");

  const after = await renderNodeRgba(graph, board.id);
  const ideal = drawShapes(128, 96, 2);
  assertNearEdges(ideal, after, 700, 96, "VECTORIZE_ALPHA_PIXELS");
  const partial = after.rgba.filter((v, i) => i % 4 === 3 && v > 0 && v < 255 && v !== 128).length;
  assert(partial > 100, `expected an antialiased alpha edge, got ${partial} partial pixels`);

  editor.undoAction();
  assert.deepEqual(graph.getNode(board.id).childIds, [image.id]);
  assert.deepEqual([...editor.state.selectedIds], [image.id]);
  assert.equal(editor.undo.canUndo, false, "vectorization is one undo step");
  assert.equal(diffPixels(source, await renderNodeRgba(graph, board.id)).changed, 0);
  editor.redoAction();
  assert.deepEqual([...editor.state.selectedIds], [frameId]);
  assert.equal(diffPixels(after, await renderNodeRgba(graph, board.id)).changed, 0);

  const saved = await figFormat.writeDocument(graph);
  const { graph: figGraph } = await figFormat.readDocument({ name: "vectorize.fig", data: saved.data });
  const [figBoard] = figGraph.getChildren(figGraph.getPages()[0].id);
  if (imageNegativeControl) {
    const faded = [...figGraph.flattenTree(figBoard.id)].map(({ node }) => node).find((node) =>
      node.type === "VECTOR" && node.fills[0]?.opacity === 0.5);
    figGraph.updateNode(faded.id, { fills: [{ ...faded.fills[0], opacity: 1 }] });
  }
  const figRender = await renderNodeRgba(figGraph, figBoard.id);
  const figDiff = diffPixels(after, figRender);
  if (imageNegativeControl) {
    assert(figDiff.changed > 0, "lost fill opacity must produce measurable pixel drift");
    console.log(`IMAGE_NEGATIVE_CONTROL_CAUGHT pixels=${figDiff.changed}/${figDiff.total} maxChannelDiff=${figDiff.maxChannelDiff}`);
  }
  assertImageHits(figGraph, figBoard.id, "FIG");
  assert.equal(figDiff.changed, 0, `vectorize FIG pixel drift: ${figDiff.changed}/${figDiff.total}`);

  const svg = await svgFormat.exportContent({ graph, target: { scope: "node", nodeId: board.id } });
  const { editor: svgEditor, pageId: svgPageId } = makeEditor();
  const imported = createSVGNodes(svgEditor.graph, svgPageId, svg.data, { transparentFrame: true });
  assert(imported, "SVG result did not import");
  assertImageHits(svgEditor.graph, imported.id, "SVG");
  assertNearEdges(after, await renderNodeRgba(svgEditor.graph, imported.id), 0, 0, "VECTORIZE_SVG_PIXELS");

  if (visualOut) await writeComparison(visualOut.replace(/(?:\.png)?$/, "-vectorize.png"), source, after);
});

await runCase("vectorize_keeps_flipped_and_rotated_placement", async () => {
  for (const props of [{ flipX: true }, { flipY: true }, { flipX: true, flipY: true }, { rotation: 30 }, { rotation: 30, flipX: true }]) {
    const label = `VECTORIZE_${JSON.stringify(props)}`;
    const { editor, graph, vec, board, image } = imageFixture();
    // Room for the rotated layer, so the board's raster bounds stay fixed.
    graph.updateNode(board.id, { width: 192, height: 160 });
    graph.updateNode(image.id, { x: 32, y: 32, ...props });
    const source = await renderNodeRgba(graph, board.id);
    graph.updateNode(image.id, { flipX: false, flipY: false, rotation: 0 });
    const upright = await renderNodeRgba(graph, board.id);
    graph.updateNode(image.id, props);
    assert(diffPixels(source, upright).changed > 1000, `${label} fixture must be asymmetric`);
    const frameId = await vec.vectorizeImage(image.id, async () => IMAGE_SVG);
    const frame = graph.getNode(frameId);
    assert.deepEqual(
      [frame.rotation, frame.flipX, frame.flipY],
      [props.rotation ?? 0, props.flipX ?? false, props.flipY ?? false],
    );
    // Image resampling blurs edges the vectors draw crisply, so compare coverage away from them.
    const after = await renderNodeRgba(graph, board.id);
    assertNearEdges(after, source, 2200, 255, label, 12);
    editor.undoAction();
    assert.deepEqual(graph.getNode(board.id).childIds, [image.id]);
    assert.equal(editor.undo.canUndo, false, `${label} is one undo step`);
    assert.equal(diffPixels(source, await renderNodeRgba(graph, board.id)).changed, 0);
    editor.redoAction();
    assert.equal(diffPixels(after, await renderNodeRgba(graph, board.id)).changed, 0);
  }
});

await runCase("workspace_vectorizes_image_in_place", async () => {
  const props = { x: 32, y: 32, rotation: 30, flipX: true };
  const reference = imageFixture(props);
  reference.graph.updateNode(reference.board.id, { width: 192, height: 160 });
  const expectedFrame = await reference.vec.vectorizeImage(reference.image.id, async () => IMAGE_SVG);
  assert(expectedFrame);
  const expected = await renderNodeRgba(reference.graph, reference.board.id);

  const { graph, board, image, hash } = imageFixture(props);
  graph.updateNode(board.id, { width: 192, height: 160 });
  const locked = graph.createNode("RECTANGLE", board.id, { locked: true, visible: false, fills: image.fills });
  const original = await renderNodeRgba(graph, board.id);
  const session = bindDocument("Workspace image vectorization", graph);
  try {
    const view = session.attach("canvas");
    const apply = intent => view.apply(view.request(intent));
    assert.equal(view.snapshot().canVectorizeImage, false);
    apply({ kind: "select", ids: [image.id, locked.id] });
    assert.equal(view.snapshot().canVectorizeImage, false);
    apply({ kind: "select", ids: [locked.id] });
    assert.equal(view.snapshot().canVectorizeImage, false);
    apply({ kind: "select", ids: [image.id] });
    const before = view.snapshot(), journal = session.log();
    assert.equal(before.canVectorizeImage, true, "Workspace must offer vectorization for the selected image");
    assert.equal(view.prepareVectorizeImage(locked.id, { ck, renderer }), null);
    const prepared = view.prepareVectorizeImage(image.id, { ck, renderer });
    assert.equal(prepared.id, image.id);
    assert.equal(prepared.imageHash, hash);
    assert(prepared.pngBytes instanceof Uint8Array);
    assert.deepEqual([...prepared.pngBytes.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
    const intent = { kind: "vector", op: "vectorizeImage", id: prepared.id, imageHash: prepared.imageHash, svg: IMAGE_SVG };
    assert.equal(view.apply(view.request(intent, undefined, before.revision + 1)).reason, "stale");
    for (const [fields, reason] of [
      [{ id: "missing" }, "unknown-layer"],
      [{ id: locked.id }, "unknown-layer"],
      [{ imageHash: "" }, "invalid"],
      [{ imageHash: "changed" }, "vector-refused"],
      [{ svg: "" }, "invalid"],
      [{ svg: "not svg" }, "vector-refused"],
      [{ svg: '<svg xmlns="http://www.w3.org/2000/svg"/>' }, "vector-refused"],
      [{ svg: '<svg viewBox="0 0 64 48"><path d="M4 4M60 44" /></svg>' }, "vector-refused"],
      [{ svg: '<svg viewBox="0 0 64 48"><g display="none"><path d="M4 4H60V44Z"/></g></svg>' }, "vector-refused"],
    ]) {
      assert.equal(apply({ ...intent, ...fields }).reason, reason, JSON.stringify(fields));
      assert.deepEqual(view.snapshot(), before);
      assert.deepEqual(session.log(), journal);
    }
    assert.deepEqual(graph.getNode(board.id).childIds, [image.id, locked.id]);
    assert.equal(diffPixels(original, await renderNodeRgba(graph, board.id)).changed, 0);
    if (hostImageNegativeControl) {
      intent.svg = intent.svg.replace('fill-opacity="0.5"', 'fill-opacity="1"');
      console.log("NEGATIVE_CONTROL changed vectorized path opacity");
    }
    const result = apply(intent);
    assert.equal(result.reason, undefined);
    const { created } = result;
    assert.deepEqual(result.selection, [created]);
    assert.equal(result.canVectorizeImage, false);
    assert.equal(result.revision, before.revision + 1);
    assert.deepEqual(graph.getNode(board.id).childIds, [created, locked.id]);
    assert.equal(graph.getNode(image.id), undefined);
    const frame = graph.getNode(created);
    assert.equal(frame.type, "FRAME");
    assert.equal(frame.rotation, props.rotation);
    assert.equal(frame.flipX, true);
    const children = graph.getChildren(created);
    assert.equal(children.length, 3);
    assert(children.every(node => node.type === "VECTOR" && node.vectorNetwork.segments.length > 0));
    assert(children.some(node => node.fillGeometry?.length), "Even-odd fill geometry must survive replacement");
    assert.equal(session.log().at(-1).created, created);
    const replacement = await renderNodeRgba(graph, board.id);
    assert.equal(diffPixels(expected, replacement).changed, 0, "Vectorized pixels must match the controller");
    const undo = apply({ kind: "undo" });
    assert(!undo.dirty && !undo.undo && undo.redo, "Vectorization is one undo step");
    assert.deepEqual(undo.selection, [image.id]);
    assert.equal(undo.canVectorizeImage, true);
    assert.equal(diffPixels(original, await renderNodeRgba(graph, board.id)).changed, 0);
    const redo = apply({ kind: "redo" });
    assert.deepEqual(redo.selection, [created]);
    assert.equal(redo.canVectorizeImage, false);
    assert.equal(diffPixels(replacement, await renderNodeRgba(graph, board.id)).changed, 0);
  } finally {
    session.close();
  }

  function replayFixture() {
    const { editor, pageId } = makeEditor();
    const { graph } = editor;
    graph.images.set(hash, drawShapes(64, 48, 1).png);
    const off = graph.emitter.on("node:created", node => {
      if (node.type === "RECTANGLE") graph.updateNode(node.id, { fills: image.fills });
    });
    return { graph, off };
  }
  const source = replayFixture();
  const recording = bindDocument("Journal vectorization", source.graph);
  try {
    const view = recording.attach("canvas");
    const apply = intent => view.apply(view.request(intent));
    const { created: id } = apply({ kind: "create", name: "Photo", ...props, width: 128, height: 96 });
    const { created } = apply({ kind: "vector", op: "vectorizeImage", id, imageHash: hash, svg: IMAGE_SVG });
    assert(created);
    const child = source.graph.getChildren(created)[0].id;
    assert.deepEqual(apply({ kind: "select", ids: [child] }).selection, [child]);
    const rebuilt = replayFixture();
    setIdSession(209);
    try {
      const copy = replay("Rebuilt vectorization", recording.log(), undefined, rebuilt.graph);
      try {
        const replayed = copy.views.get("canvas");
        const [childId] = replayed.snapshot().selection;
        assert.notEqual(childId, child, "Replay must remap the child vector ID");
        const frame = rebuilt.graph.getNode(rebuilt.graph.getNode(childId).parentId);
        assert.notEqual(frame.id, created);
        assert.equal(frame.type, "FRAME");
        const undo = replayed.apply(replayed.request({ kind: "undo" }));
        const [imageId] = undo.selection;
        assert.notEqual(imageId, id, "Replay must remap the image ID");
        assert.equal(undo.canVectorizeImage, true);
      } finally {
        copy.session.close();
      }
    } finally {
      rebuilt.off();
    }
  } finally {
    source.off();
    recording.close();
  }
});

renderer.destroy();
console.log(`ALL ${results.length} VECTOR CHECKS PASSED`);
