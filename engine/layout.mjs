import { computeAllLayouts, computeLayout } from "@open-pencil/core/layout";
import { withTextMeasurer } from "../node_modules/@open-pencil/core/dist/layout/text/measurement.js";
import {
  CONSTRAINT_PARENT_TYPES, constraintFrame, constraintLayers, isConstraintEligible, sharedConstraint,
} from "@open-pencil/scene-graph/constraints";
import { fitEnclosingGroups, fitPlacedBooleans } from "@open-pencil/scene-graph/group-bounds";
import { layoutSizingUpdates } from "@open-pencil/scene-graph/layout";
import { FITTED_CONTAINER_TYPES } from "@open-pencil/scene-graph/node-defaults";
import { collectResizeDescendants, computeConstrainedResizeChanges } from "@open-pencil/scene-graph/resize";

export const PINNED_TAFFY_TAG = "taffy-15f262bc037c8d91ec6b6cebdb1a736e65d68389";

const fields = ["x", "y", "width", "height"];
const rect = ({ x, y, width, height }) => ({ x, y, width, height });

function snapshotBounds(graph, nodeIds) {
  return Object.fromEntries([...nodeIds].flatMap((id) => {
    const node = graph.getNode(id);
    return node ? [[id, rect(node)]] : [];
  }));
}

function compareBounds(expected, actual, tolerance = 0.01) {
  if (!Number.isFinite(tolerance) || tolerance < 0) throw new RangeError("Invalid bounds tolerance");
  const differences = [];
  for (const id of new Set([...Object.keys(expected), ...Object.keys(actual)])) {
    const before = Object.hasOwn(expected, id) ? expected[id] : undefined;
    const after = Object.hasOwn(actual, id) ? actual[id] : undefined;
    if (!before || !after) {
      differences.push({ id, expected: before, actual: after });
      continue;
    }
    for (const field of fields) {
      const a = before[field], b = after[field];
      if (!Number.isFinite(a) || !Number.isFinite(b) || Math.abs(a - b) > tolerance)
        differences.push({ id, field, expected: a, actual: b });
    }
  }
  return differences;
}

function dirtyRoots(graph, dirtyIds) {
  const roots = new Set();
  for (const id of dirtyIds) {
    let outermost;
    graph.closest(id, (node) => {
      if (node.layoutMode !== "NONE") outermost = node.id;
      return false;
    });
    if (outermost !== undefined) roots.add(outermost);
  }
  return [...roots];
}

function trackLayout(graph, run) {
  const before = new Map();
  const stop = graph.observeNodeChanges({
    before(node) {
      if (!before.has(node.id)) before.set(node.id, rect(node));
    },
    created() {},
  });
  try {
    const roots = run();
    const changedIds = [...before].filter(([id, original]) => {
      const node = graph.getNode(id);
      return node && fields.some((field) => node[field] !== original[field]);
    }).map(([id]) => id);
    return { roots, changedIds };
  } finally {
    stop();
  }
}

function inspectConstraints(graph, nodeId) {
  const node = graph.getNode(nodeId);
  if (!node) return null;
  const layers = constraintLayers(graph, node);
  return {
    constraintFrame: constraintFrame(graph, node),
    isConstraintEligible: isConstraintEligible(graph, node),
    constraintLayers: layers,
    sharedConstraint: {
      horizontal: sharedConstraint(layers, "horizontalConstraint"),
      vertical: sharedConstraint(layers, "verticalConstraint"),
    },
  };
}

export function createLayoutEngine({ textMeasurer } = {}) {
  // Core builds the document layout tree and submits it to the batched Taffy WASM host.
  const layout = (run) => textMeasurer ? withTextMeasurer(textMeasurer, run) : run();
  function runDirty(graph, ids) {
    const roots = dirtyRoots(graph, ids);
    for (const id of roots) computeAllLayouts(graph, id);
    return roots;
  }

  return {
    computeFrame: (graph, frameId) => layout(() => computeLayout(graph, frameId)),
    computePage(graph, pageId) {
      if (graph.getNode(pageId)?.type === "CANVAS")
        layout(() => computeAllLayouts(graph, pageId));
    },
    computeAll: (graph) => layout(() => computeAllLayouts(graph)),
    computeDirty: (graph, dirtyIds) =>
      layout(() => trackLayout(graph, () => runDirty(graph, dirtyIds))),
    resizeWithConstraints(graph, frameId, { width, height }) {
      if (![width, height].every((size) => Number.isFinite(size) && size >= 0))
        throw new RangeError("Invalid frame dimensions");
      const frame = graph.getNode(frameId);
      if (!frame || !CONSTRAINT_PARENT_TYPES.has(frame.type)) return { roots: [], changedIds: [] };
      const before = rect(frame);
      const patch = { width, height };
      if (width !== before.width) Object.assign(patch, layoutSizingUpdates(graph, frame, "HORIZONTAL", "FIXED"));
      if (height !== before.height) Object.assign(patch, layoutSizingUpdates(graph, frame, "VERTICAL", "FIXED"));
      const originals = collectResizeDescendants(graph, frameId);
      return layout(() => trackLayout(graph, () => {
        function placeChildren() {
          if (!originals) return [];
          const moved = [];
          for (const [id, changes] of computeConstrainedResizeChanges(graph, frameId, before, patch, originals)) {
            const node = graph.getNode(id);
            if (fields.some((field) => field in changes && changes[field] !== node[field])) moved.push(id);
            graph.updateNode(id, changes);
          }
          return moved;
        }
        graph.updateNode(frameId, patch);
        const roots = runDirty(graph, [frameId, ...placeChildren()]);
        // Replan for settled flow children, keeping the root resize at its authored size.
        const moved = placeChildren();
        const fitted = originals && fitPlacedBooleans(graph, originals);
        const settled = runDirty(graph, [...moved, ...(fitted?.after.keys() ?? [])]);
        const parent = graph.getNode(frame.parentId);
        const enclosing = parent && FITTED_CONTAINER_TYPES.has(parent.type)
          && (frame.width !== before.width || frame.height !== before.height)
          ? fitEnclosingGroups(graph, [parent.id]) : null;
        const refitted = enclosing ? runDirty(graph, enclosing.after.keys()) : [];
        return [...new Set([...roots, ...settled, ...refitted])];
      }));
    },
    inspectConstraints,
    snapshotBounds,
    compareBounds,
  };
}
