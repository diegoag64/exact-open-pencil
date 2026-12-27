// Framework-neutral vector network and path editing controller (LLP 0208).
// Wraps @open-pencil/core editor vector/pen/pencil/line-end actions and ports
// the stroke endpoint inspection, editing and swapping rules out of Vue.
import { getNodeEditCapability } from "@open-pencil/core";
import { canMakeBooleanSourceNode, flattenNodesToVectorProps } from "@open-pencil/core/canvas";
import { FigmaAPI } from "@open-pencil/core/figma-api";
import { extractExportGraph, svgFormat } from "@open-pencil/core/io";
import {
  createSVGNodesFromImport,
  geometryBlobToSVGPath,
  prepareSVGImport,
} from "@open-pencil/core/io/formats/svg";
import {
  deleteVectorParts,
  preprocessForVectorize,
  regenerateFillGeometry,
  svgToVectorPaths,
} from "@open-pencil/core/vector";
import {
  arrowEndpointAngle,
  isArrowCap,
  openPathEnds,
  vertexCap,
} from "@open-pencil/scene-graph/arrow-caps";
import { getNodeLocalMatrix, getWorldMatrix, isTransformed } from "@open-pencil/scene-graph/coordinate";
import { cloneVectorNetwork } from "@open-pencil/scene-graph/copy";
import { findInstanceAncestor } from "@open-pencil/scene-graph/instances";
import Matrix from "@open-pencil/scene-graph/matrix";
import { strokeRuns } from "@open-pencil/scene-graph/paths";
import {
  looseSegments,
  regionSVGPaths,
  straightNetwork,
  transformVectorNetwork,
} from "@open-pencil/scene-graph/vector-network";

const CHANGE_ENDPOINTS = "Change stroke endpoints";
const VALID_SIDES = new Set(["start", "end"]);
const BOOLEAN_OPERATIONS = new Set(["UNION", "SUBTRACT", "INTERSECT", "EXCLUDE"]);
const VALID_CAPS = new Set([
  "NONE",
  "ROUND",
  "SQUARE",
  "ARROW_LINES",
  "ARROW_EQUILATERAL",
  "TRIANGLE_FILLED",
  "CIRCLE_FILLED",
  "DIAMOND_FILLED",
]);

const vectorizing = new WeakSet();

// Core's SVG importer rounds path data to hundredths, so paths are parsed this much larger.
const SVG_IMPORT_SCALE = 10_000;

export function vectorArtworkChildren(graph, node) {
  if (!node || !["FRAME", "GROUP"].includes(node.type) || node.internalOnly || node.isMask ||
      node.layoutMode !== "NONE") return null;
  const children = graph.getChildren(node.id);
  if (isTransformed(node) && (node.type !== "FRAME" || !children.every(child => child.type === "VECTOR"))) return null;
  return children.length && children.every(child => ["GROUP", "VECTOR", "TEXT", "BOOLEAN_OPERATION"].includes(child.type))
    ? children : null;
}

function exactBooleanOutlines(renderer, graph, node) {
  const flat = flattenNodesToVectorProps(renderer, graph, [node]);
  if (!flat) return [];
  const toNode = Matrix.invert(getNodeLocalMatrix(node));
  if (!toNode) return [];
  const network = transformVectorNetwork(
    Matrix.multiply(toNode, [1, 0, flat.x, 0, 1, flat.y, 0, 0, 1]),
    flat.vectorNetwork,
  );
  // The network forgets where one open contour ends and the next starts at the same point.
  const [outline] = new FigmaAPI(graph, { renderer: () => renderer }).getNodeById(node.id).fillGeometry;
  const loose = looseSegments(network).map((segment) => network.segments.indexOf(segment));
  // SVG fills open contours with the closed ones, so a region and its loose runs share one path.
  const runs = (outline?.data.split(/(?=M)/) ?? [])
    .filter((contour) => !contour.includes("Z"))
    .map((contour) => loose.splice(0, contour.match(/[LQC]/g)?.length ?? 0));
  const loops = [...network.regions.flatMap((region) => region.loops), ...runs];
  const windingRule = network.regions[0]?.windingRule ?? "NONZERO";
  return regionSVGPaths({ ...network, regions: [{ windingRule, loops }] }, null).map((d) => ({ d, windingRule }));
}

// Wide enough to number every vector outline in an export.
const OUTLINE_TAG_BITS = 20;

// Numbers an outline with points in its node's corner, so no two share Core's rounded data.
function tagPoints(number) {
  return [...number.toString(2).padStart(OUTLINE_TAG_BITS, "0")].map((bit) => ({ x: bit / 100, y: 0 }));
}

function tagBlob(blob, number) {
  const points = tagPoints(number);
  const tagged = new Uint8Array(blob.length + points.length * 9);
  tagged.set(blob);
  const view = new DataView(tagged.buffer);
  points.forEach((point, index) => {
    const at = blob.length + index * 9;
    view.setUint8(at, 1);
    view.setFloat32(at + 1, point.x, true);
    view.setFloat32(at + 5, point.y, true);
  });
  return tagged;
}

function tagNetwork(network, first) {
  const { vertices, segments } = network;
  const flat = { x: 0, y: 0 };
  return {
    ...network,
    vertices: [...vertices, { x: 0, y: 0 }, { x: 0.01, y: 0 }],
    segments: [
      ...segments,
      ...[0, 1].map((bit) => ({ start: vertices.length + bit, end: vertices.length + bit, tangentStart: flat, tangentEnd: flat })),
    ],
    regions: network.regions.map((region, index) => ({
      ...region,
      loops: [...region.loops, ...tagPoints(first + index).map((point) => [segments.length + (point.x ? 1 : 0)])],
    })),
  };
}

// Tags the vectors of an export copy, returning the full-precision data for each tagged outline.
function tagVectorPaths(graph, nodeId) {
  const paths = new Map();
  let count = 0;
  for (const node of [graph.getNode(nodeId), ...graph.flattenTree(nodeId).map((entry) => entry.node)]) {
    if (node.type !== "VECTOR") continue;
    node.fillGeometry = node.fillGeometry.map((geometry) => {
      const commandsBlob = tagBlob(geometry.commandsBlob, ++count);
      paths.set(geometryBlobToSVGPath(commandsBlob), geometryBlobToSVGPath(geometry.commandsBlob, null));
      return { ...geometry, commandsBlob };
    });
    if (!node.vectorNetwork?.regions.length) continue;
    const exact = regionSVGPaths(node.vectorNetwork, null);
    node.vectorNetwork = tagNetwork(node.vectorNetwork, count + 1);
    count += exact.length;
    regionSVGPaths(node.vectorNetwork).forEach((d, index) => paths.set(d, exact[index]));
  }
  return paths;
}

// SVG of a node whose Boolean outlines and vector fills keep full path precision.
export async function exportVectorSVG(graph, nodeId, renderer, options = {}) {
  const copy = extractExportGraph(graph, { scope: "node", nodeId }).graph;
  const paths = tagVectorPaths(copy, nodeId);
  let { data } = await svgFormat.exportContent(
    { graph: copy, target: { scope: "node", nodeId } },
    { ...options, booleanOutlines: (node) => exactBooleanOutlines(renderer, graph, graph.getNode(node.id)) },
  );
  for (const [tagged, exact] of paths) data = data.replaceAll(tagged, exact);
  return data;
}

// Core applies the root's transform after scaling to `fit`, so its translation has to scale too.
function scaleRootTransform(source, scale) {
  let rooted = false;
  return source.replace(/<!--[\s\S]*?-->|<svg(?=[\s/>])(?:"[^"]*"|'[^']*'|[^>"'])*>/g, (tag) => {
    if (rooted || tag.startsWith("<!--")) return tag;
    rooted = true;
    return tag.replace(
      /(\stransform\s*=\s*)(["'])((?:(?!\2)[\s\S])*)\2/,
      (_, name, quote, value) => value.trim() && value.trim() !== "none"
        ? `${name}${quote}scale(${scale}) ${value} scale(${1 / scale})${quote}`
        : `${name}${quote}${value}${quote}`,
    );
  });
}

export function importVectorSVG(graph, parentId, source, options = {}) {
  const own = prepareSVGImport(source, options);
  if (!own) return null;
  const scaled = prepareSVGImport(scaleRootTransform(source, SVG_IMPORT_SCALE), {
    ...options,
    fit: { width: own.width * SVG_IMPORT_SCALE, height: own.height * SVG_IMPORT_SCALE },
  });
  const shrink = 1 / SVG_IMPORT_SCALE;
  const matrix = [shrink, 0, 0, 0, shrink, 0, 0, 0, 1];
  const clips = (list) => list?.map((clip) => ({
    ...clip,
    shapes: clip.shapes.map((shape) => ({ ...shape, network: transformVectorNetwork(matrix, shape.network) })),
  }));
  return createSVGNodesFromImport(graph, parentId, {
    ...own,
    paths: scaled.paths.map((path) => ({
      ...path,
      vectorNetwork: transformVectorNetwork(matrix, path.vectorNetwork),
      strokes: path.strokes.map((stroke) => ({ ...stroke, weight: stroke.weight * shrink })),
      clips: clips(path.clips),
    })),
    texts: scaled.texts.map((text) => ({
      ...text,
      matrix: Matrix.multiply(matrix, text.matrix),
      clips: clips(text.clips),
    })),
  }, options);
}

function imageFill(node) {
  if (node?.type !== "RECTANGLE" || node.childIds.length > 0 || node.fills.length !== 1) return null;
  const [fill] = node.fills;
  return fill.type === "IMAGE" && fill.imageHash ? fill : null;
}

function strokedPath(node) {
  if (!node || !Array.isArray(node.strokes) || node.strokes.length === 0) return null;
  if (node.strokes.some((stroke) => (stroke.cap ?? node.strokeCap) !== node.strokeCap)) return null;
  if (node.type === "VECTOR") return node.vectorNetwork;
  if (node.type !== "LINE") return null;
  return straightNetwork({ x: 0, y: 0 }, { x: node.width, y: node.height });
}

function pathEnds(graph, node) {
  const network = strokedPath(node);
  if (!network || network.regions.length) return null;
  if (node.type === "LINE" && findInstanceAncestor(graph, node.id)) return null;
  const runs = strokeRuns(network.segments);
  if (runs.length !== 1 || runs[0].closed) return null;
  const [run] = runs;

  const order = [run.start];
  for (const index of run.segments) {
    const segment = network.segments[index];
    if (segment.start === segment.end) return null;
    const current = order[order.length - 1];
    order.push(segment.start === current ? segment.end : segment.start);
  }

  const endpoint = (side) => {
    const step = side === "start" ? 1 : -1;
    let i = side === "start" ? 0 : order.length - 1;
    const index = order[i];
    const hidden = [];
    while (i + step >= 0 && i + step < order.length) {
      const edge = run.segments[Math.min(i, i + step)];
      const at = network.segments[edge].start === order[i] ? "start" : "end";
      if (arrowEndpointAngle(network, edge, at) !== null) break;
      hidden.push(order[i]);
      i += step;
    }
    const own = vertexCap(network.vertices[index], node.strokeCap);
    const cap = hidden.length > 0 && isArrowCap(own) ? "NONE" : own;
    return { index, anchor: order[i], hidden, cap };
  };

  const start = endpoint("start");
  if (start.hidden.length === run.segments.length) return null;
  return { node, network, start, end: endpoint("end") };
}

function openCaps(node) {
  const network = strokedPath(node);
  if (!network) return null;
  const caps = openPathEnds(network, node.strokeCap)
    .filter(({ segment, side }) => arrowEndpointAngle(network, segment, side) !== null)
    .map(({ cap }) => cap);
  return caps.length > 0 ? caps : null;
}

function sharedValue(values) {
  if (values.length === 0) return undefined;
  return values.every((value) => value === values[0]) ? values[0] : undefined;
}

function pruneEnds(network, remove, start) {
  const pruned = deleteVectorParts(network, [], remove);
  const newStart = start - remove.filter((index) => index < start).length;
  if (strokeRuns(pruned.segments)[0].start !== newStart) {
    const first = pruned.segments[0];
    pruned.segments[0] = {
      start: first.end,
      end: first.start,
      tangentStart: first.tangentEnd,
      tangentEnd: first.tangentStart,
    };
  }
  return pruned;
}

function layerCap(node, start, end) {
  if (start === end) return start;
  return isArrowCap(node.strokeCap) ? "NONE" : node.strokeCap;
}

function asVector(line) {
  const before = getNodeLocalMatrix(line);
  const after = getNodeLocalMatrix({ ...line, type: "VECTOR" });
  return {
    type: "VECTOR",
    x: line.x + before[2] - after[2],
    y: line.y + before[5] - after[5],
  };
}

function applyPathCaps(editor, path, start, end) {
  if (start === path.start.cap && end === path.end.cap) return false;
  const { node } = path;
  const network = cloneVectorNetwork(path.network);
  const strokeCap = layerCap(node, start, end);
  const remove = [];
  for (const side of ["start", "end"]) {
    const point = path[side];
    const cap = side === "start" ? start : end;
    if (isArrowCap(cap)) remove.push(...point.hidden);
    const vertex = network.vertices[isArrowCap(cap) ? point.anchor : point.index];
    if (cap === strokeCap) delete vertex.strokeCap;
    else vertex.strokeCap = cap;
  }
  const startIndex = isArrowCap(start) ? path.start.anchor : path.start.index;
  const vectorNetwork = remove.length ? pruneEnds(network, remove, startIndex) : network;
  const changes = { vectorNetwork };
  if (node.type === "LINE") Object.assign(changes, asVector(node));
  if (strokeCap !== node.strokeCap) changes.strokeCap = strokeCap;
  if (node.strokeGeometry.length) changes.strokeGeometry = [];
  editor.updateNodeWithUndo(node.id, changes, CHANGE_ENDPOINTS);
  return true;
}

function resolveNodes(graph, nodeIds) {
  if (!Array.isArray(nodeIds) || nodeIds.length === 0) return [];
  const resolved = [];
  for (const id of nodeIds) {
    const node = graph.getNode(id);
    if (!node) return [];
    resolved.push(node);
  }
  return resolved;
}

function assertValidCap(cap) {
  if (!VALID_CAPS.has(cap)) throw new TypeError(`Invalid stroke cap: ${cap}`);
}

function regionLoopsKey(region) {
  return region.loops.map((loop) => loop.join(",")).join("|");
}

function hasSavedRegionPaints(regions) {
  return Array.isArray(regions) && regions.some(
    (r) => r.fills !== undefined || r.fillStyleId !== undefined,
  );
}

function geometryDiffers(es) {
  const orig = es.origAbsNetwork;
  if (!orig) return true;
  if (es.vertices.length !== orig.vertices.length || es.segments.length !== orig.segments.length) {
    return true;
  }
  for (let i = 0; i < es.vertices.length; i++) {
    const a = es.vertices[i];
    const b = orig.vertices[i];
    if (
      a.x !== b.x ||
      a.y !== b.y ||
      a.cornerRadius !== b.cornerRadius ||
      a.handleMirroring !== b.handleMirroring ||
      a.strokeCap !== b.strokeCap
    ) {
      return true;
    }
  }
  for (let i = 0; i < es.segments.length; i++) {
    const a = es.segments[i];
    const b = orig.segments[i];
    if (
      a.start !== b.start ||
      a.end !== b.end ||
      a.tangentStart.x !== b.tangentStart.x ||
      a.tangentStart.y !== b.tangentStart.y ||
      a.tangentEnd.x !== b.tangentEnd.x ||
      a.tangentEnd.y !== b.tangentEnd.y
    ) {
      return true;
    }
  }
  if (es.regions.length !== orig.regions.length) return true;
  for (let i = 0; i < es.regions.length; i++) {
    if (
      es.regions[i].windingRule !== orig.regions[i].windingRule ||
      regionLoopsKey(es.regions[i]) !== regionLoopsKey(orig.regions[i])
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Create a framework-neutral vector and path editing controller bound to an
 * OpenPencil Core editor instance.
 */
export function createVectorController(editor) {
  if (!editor || !editor.graph) throw new TypeError("editor required");

  function restoreRegionPaints(nodeId, savedRegions) {
    if (!hasSavedRegionPaints(savedRegions)) return false;
    const node = editor.graph.getNode(nodeId);
    if (!node || node.type !== "VECTOR" || !node.vectorNetwork) return false;
    const currentRegions = node.vectorNetwork.regions;
    if (currentRegions.length !== savedRegions.length) return false;
    let needsRestore = false;
    const network = cloneVectorNetwork(node.vectorNetwork);
    for (let i = 0; i < savedRegions.length; i++) {
      const saved = savedRegions[i];
      const cur = network.regions[i];
      if (regionLoopsKey(saved) !== regionLoopsKey(cur)) continue;
      if (saved.fills !== undefined && cur.fills === undefined) {
        cur.fills = structuredClone(saved.fills);
        needsRestore = true;
      }
      if (saved.fillStyleId !== undefined && cur.fillStyleId === undefined) {
        cur.fillStyleId = saved.fillStyleId;
        needsRestore = true;
      }
    }
    if (!needsRestore) return false;
    const fillGeometry = regenerateFillGeometry(network, node.fillGeometry);
    editor.updateNodeWithUndo(nodeId, { vectorNetwork: network, fillGeometry }, "Edit vector");
    return true;
  }

  function syncNodeEditFromGraph(es, { clearSelection = false } = {}) {
    const updated = editor.graph.getNode(es.nodeId);
    if (!updated || updated.type !== "VECTOR" || !updated.vectorNetwork) return;
    const topologyChanged =
      es.vertices.length !== updated.vectorNetwork.vertices.length ||
      es.segments.length !== updated.vectorNetwork.segments.length ||
      es.regions.length !== updated.vectorNetwork.regions.length;
    const abs = transformVectorNetwork(
      getWorldMatrix(updated, editor.graph),
      updated.vectorNetwork,
    );
    const liveBaseline = {
      vertices: abs.vertices.map((v) => ({ ...v })),
      segments: abs.segments.map((s) => ({
        ...s,
        tangentStart: { ...s.tangentStart },
        tangentEnd: { ...s.tangentEnd },
      })),
      regions: abs.regions.map((r) => ({
        windingRule: r.windingRule,
        loops: r.loops.map((l) => [...l]),
      })),
    };
    es.origNetwork = cloneVectorNetwork(updated.vectorNetwork);
    es.origBounds = {
      x: updated.x,
      y: updated.y,
      width: updated.width,
      height: updated.height,
    };
    es.origAbsNetwork = liveBaseline;
    editor.setNodeEditNetwork(es, liveBaseline);
    if (clearSelection || topologyChanged) {
      es.selectedVertexIndices = new Set();
      es.selectedSegmentIndices = new Set();
      es.selectedRegions = new Set();
      es.selectedHandles = new Set();
      es.hoveredHandleInfo = null;
    }
  }

  function commitNodeEditPreservingPaints(es) {
    const node = editor.graph.getNode(es.nodeId);
    const savedRegions = node?.vectorNetwork ? structuredClone(node.vectorNetwork.regions) : [];
    if (!geometryDiffers(es)) {
      es.changeStart = null;
      syncNodeEditFromGraph(es);
      return;
    }
    if (hasSavedRegionPaints(savedRegions)) {
      editor.undo.runBatch("Edit vector", () => {
        editor.commitNodeEditChanges();
        restoreRegionPaints(es.nodeId, savedRegions);
      });
    } else {
      editor.commitNodeEditChanges();
    }
    syncNodeEditFromGraph(es);
  }

  function inspectStrokeEndpoints(nodeIds) {
    const nodes = resolveNodes(editor.graph, nodeIds);
    if (nodes.length === 0) return null;
    const paths = nodes.map((node) => pathEnds(editor.graph, node));
    if (paths.every((path) => path !== null)) {
      return {
        kind: "pair",
        start: sharedValue(paths.map((path) => path.start.cap)),
        end: sharedValue(paths.map((path) => path.end.cap)),
        canSwap: paths.some((path) => path.start.cap !== path.end.cap),
      };
    }
    const caps = nodes.map(openCaps);
    if (!caps.every((ends) => ends !== null)) return null;
    return { kind: "all", cap: sharedValue(caps.flat()) };
  }

  function editEndpoints(nodeIds, action) {
    const es = editor.getNodeEditState();
    if (es && Array.isArray(nodeIds) && nodeIds.includes(es.nodeId)) {
      commitNodeEditPreservingPaints(es);
    }
    const nodes = resolveNodes(editor.graph, nodeIds);
    if (nodes.length === 0) return false;
    const paths = nodes.map((node) => pathEnds(editor.graph, node));
    if (!paths.every((path) => path !== null)) return false;
    let changed = false;
    const run = () => {
      for (const path of paths) {
        if (action(path)) {
          changed = true;
          const active = editor.getNodeEditState();
          if (active && active.nodeId === path.node.id) syncNodeEditFromGraph(active);
        }
      }
    };
    if (paths.length > 1) editor.undo.runBatch(CHANGE_ENDPOINTS, run);
    else run();
    return changed;
  }

  function setStrokeEndpoint(nodeIds, side, cap) {
    if (!VALID_SIDES.has(side)) throw new TypeError(`Invalid endpoint side: ${side}`);
    assertValidCap(cap);
    return editEndpoints(nodeIds, (path) =>
      applyPathCaps(
        editor,
        path,
        side === "start" ? cap : path.start.cap,
        side === "end" ? cap : path.end.cap,
      ),
    );
  }

  function swapStrokeEndpoints(nodeIds) {
    return editEndpoints(nodeIds, (path) =>
      applyPathCaps(editor, path, path.end.cap, path.start.cap),
    );
  }

  function setAllStrokeEndpoints(nodeIds, cap) {
    assertValidCap(cap);
    const es = editor.getNodeEditState();
    if (es && Array.isArray(nodeIds) && nodeIds.includes(es.nodeId)) {
      commitNodeEditPreservingPaints(es);
    }
    const state = inspectStrokeEndpoints(nodeIds);
    if (!state || state.kind !== "all") return false;
    const nodes = resolveNodes(editor.graph, nodeIds);
    const run = () => {
      for (const node of nodes) {
        const changes = { strokeCap: cap };
        if (node.type === "LINE" && cap !== node.strokeCap) {
          Object.assign(changes, asVector(node), { vectorNetwork: strokedPath(node) });
        } else if (node.type === "VECTOR" && node.vectorNetwork) {
          const network = cloneVectorNetwork(node.vectorNetwork);
          for (const vertex of network.vertices) delete vertex.strokeCap;
          changes.vectorNetwork = network;
        }
        if (node.strokeGeometry.length) changes.strokeGeometry = [];
        editor.updateNodeWithUndo(node.id, changes, CHANGE_ENDPOINTS);
        const active = editor.getNodeEditState();
        if (active && active.nodeId === node.id) syncNodeEditFromGraph(active);
      }
    };
    if (nodes.length > 1) editor.undo.runBatch(CHANGE_ENDPOINTS, run);
    else run();
    return true;
  }

  function setVertexCornerRadius(nodeId, vertexIndex, cornerRadius) {
    if (!Number.isFinite(cornerRadius) || cornerRadius < 0) {
      throw new TypeError("cornerRadius must be a finite non-negative number");
    }
    const es = editor.getNodeEditState();
    if (es && es.nodeId === nodeId) {
      if (!Number.isInteger(vertexIndex) || vertexIndex < 0 || vertexIndex >= es.vertices.length) {
        return false;
      }
      commitNodeEditPreservingPaints(es);
      const next = { ...es.vertices[vertexIndex] };
      if (cornerRadius === 0) delete next.cornerRadius;
      else next.cornerRadius = cornerRadius;
      es.vertices[vertexIndex] = next;
      commitNodeEditPreservingPaints(es);
      return true;
    }
    const node = editor.graph.getNode(nodeId);
    if (!node || node.type !== "VECTOR" || !node.vectorNetwork) return false;
    if (!Number.isInteger(vertexIndex) || vertexIndex < 0 || vertexIndex >= node.vectorNetwork.vertices.length) {
      return false;
    }
    const network = cloneVectorNetwork(node.vectorNetwork);
    if (cornerRadius === 0) delete network.vertices[vertexIndex].cornerRadius;
    else network.vertices[vertexIndex].cornerRadius = cornerRadius;
    const fillGeometry = regenerateFillGeometry(network, node.fillGeometry);
    editor.updateNodeWithUndo(
      node.id,
      { vectorNetwork: network, fillGeometry, strokeGeometry: [] },
      "Edit vertex corner radius",
    );
    return true;
  }

  function setRegionFills(nodeId, regionIndex, fills) {
    const es = editor.getNodeEditState();
    if (es && es.nodeId === nodeId) commitNodeEditPreservingPaints(es);
    const node = editor.graph.getNode(nodeId);
    if (!node || node.type !== "VECTOR" || !node.vectorNetwork) return false;
    const network = cloneVectorNetwork(node.vectorNetwork);
    if (!Number.isInteger(regionIndex) || regionIndex < 0 || regionIndex >= network.regions.length) {
      return false;
    }
    if (fills === undefined) delete network.regions[regionIndex].fills;
    else network.regions[regionIndex].fills = structuredClone(fills);
    const fillGeometry = regenerateFillGeometry(network, node.fillGeometry);
    editor.updateNodeWithUndo(
      node.id,
      { vectorNetwork: network, fillGeometry },
      "Edit region fill",
    );
    if (es && es.nodeId === nodeId) syncNodeEditFromGraph(es);
    return true;
  }

  function setRegions(nodeId, regions) {
    const es = editor.getNodeEditState();
    if (es && es.nodeId === nodeId) commitNodeEditPreservingPaints(es);
    const node = editor.graph.getNode(nodeId);
    if (!node || node.type !== "VECTOR" || !node.vectorNetwork) return false;
    const network = cloneVectorNetwork(node.vectorNetwork);
    network.regions = regions.map((region) => ({
      windingRule: region.windingRule ?? "EVENODD",
      loops: region.loops.map((loop) => [...loop]),
      ...(region.fills !== undefined ? { fills: structuredClone(region.fills) } : {}),
      ...(region.fillStyleId !== undefined ? { fillStyleId: region.fillStyleId } : {}),
    }));
    const fillGeometry = regenerateFillGeometry(network, node.fillGeometry);
    editor.updateNodeWithUndo(
      node.id,
      { vectorNetwork: network, fillGeometry },
      "Edit vector regions",
    );
    if (es && es.nodeId === nodeId) syncNodeEditFromGraph(es);
    return true;
  }

  function inspectOpenPath(id) {
    const node = editor.graph.getNode(id);
    const network = node?.type === "VECTOR" && node.vectorNetwork;
    if (!network?.segments.length || network.regions.length || !getNodeEditCapability(editor.graph, id).editable)
      return null;
    const runs = strokeRuns(network.segments);
    if (runs.length !== 1 || runs[0].closed || network.segments.length !== network.vertices.length - 1)
      return null;
    const world = getWorldMatrix(node, editor.graph);
    if (!Matrix.invert(world)) return null;
    const { vertices, segments } = transformVectorNetwork(world, network);
    const ends = openPathEnds(network, node.strokeCap);
    if (ends.length !== 2) return null;
    const endpoints = ends.map(({ segment, side }) => {
      const index = segments[segment][side];
      const { x, y } = vertices[index];
      return { index, x, y };
    });
    return { id, endpoints, vertices: vertices.map(({ x, y }) => ({ x, y })), segments };
  }

  function closeOpenPath(id, endpoint, tangent) {
    const path = inspectOpenPath(id);
    if (!path?.endpoints.some(end => end.index === endpoint)) return false;
    editor.penResumeFromEndpoint(id, endpoint);
    if (editor.state.penState?.resumingNodeId !== id) return false;
    editor.penPushHistory();
    editor.penSetPendingClose(true);
    if (tangent) editor.penSetDragTangent(tangent.dx, tangent.dy);
    editor.penCommit(true);
    return true;
  }

  function reverseOpenPath(nodeId) {
    const es = editor.getNodeEditState();
    if (es && es.nodeId === nodeId) commitNodeEditPreservingPaints(es);
    const node = editor.graph.getNode(nodeId);
    if (!node || node.type !== "VECTOR" || !node.vectorNetwork) return false;
    if (node.vectorNetwork.regions.length > 0) return false;
    const runs = strokeRuns(node.vectorNetwork.segments);
    if (runs.length !== 1 || runs[0].closed) return false;
    const [run] = runs;
    const order = [run.start];
    for (const segIndex of run.segments) {
      const seg = node.vectorNetwork.segments[segIndex];
      if (seg.start === seg.end) return false;
      const current = order[order.length - 1];
      order.push(seg.start === current ? seg.end : seg.start);
    }
    const network = cloneVectorNetwork(node.vectorNetwork);
    const reversedSegments = [];
    for (let k = run.segments.length - 1; k >= 0; k--) {
      const seg = network.segments[run.segments[k]];
      const from = order[k];
      const to = order[k + 1];
      if (seg.start === to && seg.end === from) {
        reversedSegments.push({
          start: to,
          end: from,
          tangentStart: { ...seg.tangentStart },
          tangentEnd: { ...seg.tangentEnd },
        });
      } else {
        reversedSegments.push({
          start: to,
          end: from,
          tangentStart: { ...seg.tangentEnd },
          tangentEnd: { ...seg.tangentStart },
        });
      }
    }
    network.segments = reversedSegments;
    const changes = { vectorNetwork: network };
    if (node.strokeGeometry.length) changes.strokeGeometry = [];
    editor.updateNodeWithUndo(node.id, changes, "Reverse path");
    if (es && es.nodeId === nodeId) syncNodeEditFromGraph(es, { clearSelection: true });
    return true;
  }

  function cancelNodeEditChange() {
    const es = editor.getNodeEditState();
    if (!es || !es.changeStart) return false;
    const restored = cloneVectorNetwork(es.changeStart);
    es.changeStart = null;
    editor.setNodeEditNetwork(es, restored);
    es.draggedHandleInfo = null;
    return true;
  }

  function outlineStroke(nodeIds) {
    const nodes = resolveNodes(editor.graph, nodeIds);
    if (nodes.length === 0) return null;
    const previousSelection = [...editor.state.selectedIds];
    editor.select(nodes.map((n) => n.id));
    const result = editor.outlineStrokeSelected();
    if (!result) editor.select(previousSelection);
    return result;
  }

  function booleanOperationSelected(operation) {
    if (!BOOLEAN_OPERATIONS.has(operation)) throw new TypeError("Invalid Boolean operation");
    return editor.booleanOperationSelected(operation);
  }

  // Mirrors Core's Flatten refusals, so a refused call leaves a pending node edit cancelable.
  function canFlattenSelection() {
    const nodes = editor.getSelectedNodes();
    const topLevel = nodes.filter((node) => !editor.state.selectedIds.has(node.parentId));
    return Boolean(editor.renderer) && topLevel.length > 0 && topLevel.every((node) =>
      !node.locked &&
      node.parentId === topLevel[0].parentId &&
      canMakeBooleanSourceNode(node, editor.graph),
    );
  }

  function flattenSelected() {
    const es = editor.getNodeEditState();
    if (es && editor.state.selectedIds.has(es.nodeId) && canFlattenSelection()) {
      commitNodeEditPreservingPaints(es);
    }
    return editor.flattenSelected();
  }

  function canVectorizeImage(nodeId) {
    if (vectorizing.has(editor)) return false;
    if (nodeId === undefined) {
      if (editor.state.selectedIds.size !== 1) return false;
      [nodeId] = editor.state.selectedIds;
    }
    return Boolean(imageFill(editor.graph.getNode(nodeId)));
  }

  // Core exports a vector without fill geometry with no fill-rule, which fills its even-odd holes.
  function keepWindingRule(node) {
    const network = node.vectorNetwork;
    if (!network.regions.some((region) => region.windingRule === "EVENODD")) return;
    // Fill geometry holds only regions, so SVG export would drop an open stroke beside them.
    const inRegions = new Set(network.regions.flatMap((region) => region.loops.flat()));
    if (inRegions.size !== network.segments.length) return;
    const fillGeometry = regenerateFillGeometry(network, [{ windingRule: "NONZERO" }]);
    editor.updateNodeWithUndo(node.id, { fillGeometry }, "Vectorize image");
  }

  // Core places a tightened frame from the unflipped side, which moves a flipped layer's artwork.
  function keepFlippedPlacement(source, frame) {
    const changes = {};
    if (source.flipX) changes.x = 2 * source.x + source.width - frame.width - frame.x;
    if (source.flipY) changes.y = 2 * source.y + source.height - frame.height - frame.y;
    if (source.flipX || source.flipY) editor.updateNodeWithUndo(frame.id, changes, "Vectorize image");
  }

  function replaceImageWithVectorFrame(node, vectorized) {
    const { x, y, width, height, flipX, flipY } = node;
    return editor.undo.runBatch("Vectorize image", () => {
      const frameId = editor.replaceNodeWithVectorFrame(node.id, vectorized);
      if (!frameId) return null;
      keepFlippedPlacement({ x, y, width, height, flipX, flipY }, editor.graph.getNode(frameId));
      for (const child of editor.graph.getChildren(frameId)) keepWindingRule(child);
      return frameId;
    });
  }

  function prepareImageVectorization(nodeId) {
    if (!canVectorizeImage(nodeId)) return null;
    const node = editor.graph.getNode(nodeId);
    const { imageHash } = imageFill(node);
    const imageBytes = editor.graph.images.get(imageHash);
    if (!imageBytes) throw new Error("The image data is missing");
    const prepared = preprocessForVectorize(imageBytes, () => editor.renderer?.ck ?? null);
    if (!prepared) throw new Error("Could not prepare this image for vectorization");
    return { id: nodeId, imageHash, pngBytes: prepared.pngBytes, width: node.width, height: node.height };
  }

  function applyVectorizedSvg(nodeId, imageHash, svg) {
    const node = editor.graph.getNode(nodeId);
    const fill = imageFill(node);
    if (!fill || fill.imageHash !== imageHash || typeof svg !== "string") return null;
    let vectorized;
    try {
      vectorized = svgToVectorPaths(svg, { width: node.width, height: node.height });
    } catch {
      return null;
    }
    // A path of bare moves has vertices but draws nothing, so it must not replace the image.
    const paths = vectorized?.paths.filter((path) =>
      path.vectorNetwork.segments.length > 0 && path.elements.every(element => element.visible));
    return paths?.length ? replaceImageWithVectorFrame(node, { ...vectorized, paths }) : null;
  }

  // `vectorize` turns the prepared PNG into SVG; the caller owns the provider and its credentials.
  async function vectorizeImage(nodeId, vectorize) {
    if (typeof vectorize !== "function") throw new TypeError("vectorize function required");
    const prepared = prepareImageVectorization(nodeId);
    if (!prepared) return null;
    vectorizing.add(editor);
    try {
      const svg = await vectorize(prepared.pngBytes);
      if (imageFill(editor.graph.getNode(nodeId))?.imageHash !== prepared.imageHash) {
        throw new Error("The image changed before vectorization finished");
      }
      const frameId = applyVectorizedSvg(nodeId, prepared.imageHash, svg);
      if (!frameId) throw new Error("The vectorizer returned no editable paths");
      return frameId;
    } finally {
      vectorizing.delete(editor);
    }
  }

  return {
    // Pen state transitions
    penState: () => {
      const ps = editor.state.penState;
      if (!ps) return null;
      return {
        vertexCount: ps.vertices.length,
        segmentCount: ps.segments.length,
        pendingClose: Boolean(ps.pendingClose),
        closingToFirst: Boolean(ps.closingToFirst),
        hasDragTangent: ps.dragTangent !== null,
        resumed: Boolean(ps.resumingNodeId),
      };
    },
    penAddVertex: (x, y, parentId) => editor.penAddVertex(x, y, parentId),
    penSetDragTangent: (dx, dy, options) => editor.penSetDragTangent(dx, dy, options),
    penSetPendingClose: (pending) => editor.penSetPendingClose(pending),
    penSetClosingToFirst: (closing) => editor.penSetClosingToFirst(closing),
    penResumeFromEndpoint: (nodeId, vertexIndex) => {
      editor.penResumeFromEndpoint(nodeId, vertexIndex);
      return Boolean(editor.state.penState?.resumingNodeId);
    },
    penResumeOnPath: (nodeId, x, y) => {
      editor.penResumeOnPath(nodeId, x, y);
      return Boolean(editor.state.penState?.resumingNodeId);
    },
    penCommit: (closed) => editor.penCommit(closed),
    penCancel: () => editor.penCancel(),

    // Pencil freehand drawing
    pencilBegin: (x, y) => editor.pencilBegin(x, y),
    pencilAddPoint: (x, y, straight = false) => editor.pencilAddPoint(x, y, straight),
    pencilCommit: (parentId) => editor.pencilCommit(parentId),
    pencilCancel: () => editor.pencilCancel(),

    // Vector network node editing
    enterNodeEdit: (nodeId, options) => editor.enterNodeEditMode(nodeId, options),
    exitNodeEdit: (commit = true, options) => {
      const es = editor.getNodeEditState();
      if (!commit || !es) return editor.exitNodeEditMode(commit, options);
      commitNodeEditPreservingPaints(es);
      return editor.exitNodeEditMode(true, options);
    },
    nodeEditState: () => editor.getNodeEditState(),
    selectVertex: (index, addToSelection = false) =>
      editor.nodeEditSelectVertex(index, addToSelection),
    splitSegmentAtPoint: (x, y) => editor.nodeEditAddVertex(x, y),
    removeVertex: (index) => editor.nodeEditRemoveVertex(index),
    connectEndpoints: (a, b) => editor.nodeEditConnectEndpoints(a, b),
    breakAtVertex: () => editor.nodeEditBreakAtVertex(),
    alignVertices: (axis, align) => editor.nodeEditAlignVertices(axis, align),
    deleteSelected: () => editor.nodeEditDeleteSelected(),
    pushNodeEditHistory: () => editor.nodeEditPushHistory(),
    commitNodeEditChanges: () => editor.commitNodeEditChanges(),
    cancelNodeEditChange,
    setHandle: (segmentIndex, tangentField, tangent, options) =>
      editor.nodeEditSetHandle(segmentIndex, tangentField, tangent, options),
    bendHandle: (vertexIndex, dx, dy, independent, segIdx, tangentField) =>
      editor.nodeEditBendHandle(vertexIndex, dx, dy, independent, segIdx, tangentField),
    bendClick: (vertexIndex) => editor.nodeEditBendClick(vertexIndex),

    // Per-vertex corners, regions/holes, and path direction
    setVertexCornerRadius,
    setRegionFills,
    setRegions,
    inspectOpenPath,
    closeOpenPath,
    reverseOpenPath,

    // Stroke endpoints & swapping
    inspectStrokeEndpoints,
    setStrokeEndpoint,
    swapStrokeEndpoints,
    setAllStrokeEndpoints,

    // Line endpoint dragging
    lineEndBegin: (nodeId, end, x, y) => editor.lineEndBegin(nodeId, end, x, y),
    lineEndDrag: (x, y, modifiers) => editor.lineEndDrag(x, y, modifiers),
    lineEndCommit: () => editor.lineEndCommit(),
    lineEndCancel: () => editor.lineEndCancel(),

    // Stroke expansion
    outlineStroke,

    booleanOperationSelected,
    flattenSelected,

    canVectorizeImage,
    prepareImageVectorization,
    applyVectorizedSvg,
    vectorizeImage,
  };
}
