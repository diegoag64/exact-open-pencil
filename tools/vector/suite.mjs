// LLP 0208 vector and path editing verification suite.
import assert from "node:assert/strict";
import { createEditor } from "@open-pencil/core";
import { SkiaRenderer } from "@open-pencil/core/canvas";
import { getCanvasKit } from "@open-pencil/core/canvaskit";
import { figFormat, pngFormat, svgFormat } from "@open-pencil/core/io";
import { createSVGNodes } from "@open-pencil/core/io/formats/svg";
import { setIdSession } from "@open-pencil/scene-graph";
import { getNodeLocalMatrix, getWorldMatrix } from "@open-pencil/scene-graph/coordinate";
import { strokeRuns } from "@open-pencil/scene-graph/paths";
import { regionAtPoint } from "@open-pencil/core/vector";
import {
  hasRegionFills,
  vectorNetworksEqual,
} from "@open-pencil/scene-graph/vector-network";
import { createVectorController } from "../../engine/vector.mjs";

const args = process.argv.slice(2);
const negativeControl = args.includes("--negative-control");
const booleanNegativeControl = process.env.EXACT_VECTOR_BOOLEAN_NEGATIVE_CONTROL === "1";
const flattenNegativeControl = process.env.EXACT_VECTOR_FLATTEN_NEGATIVE_CONTROL === "1";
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

const results = [];
async function runCase(name, fn) {
  await fn();
  results.push(name);
  console.log(`PASS ${name}`);
}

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

  // SVG export sanity check.
  const svgOut = await svgFormat.exportContent(
    { graph: editor.graph, target: { scope: "node", nodeId: frame.id } },
    {},
  );
  const svgText =
    typeof svgOut.data === "string" ? svgOut.data : new TextDecoder().decode(svgOut.data);
  assert(svgText.includes("<svg") && svgText.includes("<path"), "SVG export must contain vector paths");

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

  const svg = await svgFormat.exportContent({ graph, target: { scope: "node", nodeId: frame.id } });
  assert.match(svg.data, /<path\b/);
  const { editor: svgEditor, pageId: svgPageId } = makeEditor();
  const svgGraph = svgEditor.graph;
  const imported = createSVGNodes(svgGraph, svgPageId, svg.data, { transparentFrame: true });
  assert(imported, "SVG result did not import");
  const compound = svgGraph.flattenTree(imported.id).map(({ node }) => node).find((node) =>
    node.type === "VECTOR" && node.vectorNetwork?.regions.some((region) => region.loops.length === 3));
  assert(compound, "SVG must import the outer outline and two holes as an editable path");
  assertRenderedResult(await renderNodeRgba(svgGraph, imported.id));

  if (visualOut) {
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
  const pixel = (x, y) => source.rgba.subarray(4 * (x + source.width * y), 4 * (x + source.width * y) + 4).join();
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

  const svg = await svgFormat.exportContent({ graph, target: { scope: "node", nodeId: frame.id } });
  const { editor: svgEditor, pageId: svgPageId } = makeEditor();
  const imported = createSVGNodes(svgEditor.graph, svgPageId, svg.data, { transparentFrame: true });
  assert(imported, "SVG result did not import");
  const svgRender = await renderNodeRgba(svgEditor.graph, imported.id);
  assertSamples(svgRender, "SVG");
  assertEdgeDrift(after, svgRender, 125, 4, "FLATTEN_SVG_PIXELS");

  if (visualOut) {
    const path = visualOut.replace(/(?:\.png)?$/, "-flatten.png");
    await Bun.write(path, after.png);
    console.log(`VISUAL ${path} (${after.width}x${after.height})`);
  }
});

renderer.destroy();
console.log(`ALL ${results.length} VECTOR CHECKS PASSED`);
