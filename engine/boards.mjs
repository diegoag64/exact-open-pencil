import {
  EDIT_VIEW,
  NO_HOST_RESTRICTIONS,
  figJamToolbarKind,
  getNodeEditCapability,
  resolveEditorProfile,
} from "@open-pencil/core";
import { adjustRunsForDelete } from "@open-pencil/core/text";
import { boundEndpoint, connectorsAffectedBy, createConnector, freeEndpoint, layoutConnector } from "@open-pencil/scene-graph/connectors";
import { SHAPE_WITH_TEXT_SIZE, STICKY_SIZE, generatedFrameOwner } from "@open-pencil/scene-graph/generated";
import { FIGJAM_COLOR_NAMES, FIGJAM_TEXT_SIZES, figJamColor } from "@open-pencil/scene-graph/figjam";
import { isShapeWithTextType } from "@open-pencil/scene-graph/shape-with-text";
import { paragraphIndexAt, paragraphStylesAfterEdit, paragraphStylesInRange, withListType } from "@open-pencil/scene-graph/text";

const colorNames = new Set(FIGJAM_COLOR_NAMES);
const textSizes = new Set(Object.keys(FIGJAM_TEXT_SIZES));
const fillModes = new Set(["fill", "transparent", "none"]);
const lineStyles = new Set(["solid", "dashed", "none"]);
const lineTypes = new Set(["ELBOWED", "STRAIGHT", "CURVED"]);
const magnets = new Set(["AUTO", "TOP", "RIGHT", "BOTTOM", "LEFT", "CENTER", "NONE"]);
const caps = new Set([
  "NONE", "ROUND", "SQUARE", "ARROW_LINES", "ARROW_EQUILATERAL",
  "TRIANGLE_FILLED", "CIRCLE_FILLED", "DIAMOND_FILLED",
]);
const listShorthands = new Map([
  ["- ", "UNORDERED"], ["* ", "UNORDERED"], ["1. ", "ORDERED"],
  ["[] ", "CHECKLIST"], ["[ ] ", "CHECKLIST"], ["[x] ", "CHECKLIST"],
]);

const finite = (...values) => values.every(Number.isFinite);
export function supportedShapeWithTextSize(width, height) {
  return width >= 0 && height >= 0 && (width > 0 || height > 0) &&
    width <= 4096 && height <= 4096;
}

const key = value => typeof value === "string" && value.length > 0;
const validColor = value =>
  value && typeof value === "object" &&
  finite(value.r, value.g, value.b, value.a) &&
  value.r >= 0 && value.r <= 1 && value.g >= 0 && value.g <= 1 &&
  value.b >= 0 && value.b <= 1 && value.a >= 0 && value.a <= 1;

export const boardEdits = new Set([
  "stickyCreate", "stickyColor", "stickyTextSize", "stickyAuthor", "stickyWide",
  "shapeWithTextCreate", "shapeWithTextKind", "shapeWithTextColor",
  "shapeWithTextFillMode", "shapeWithTextLineStyle", "shapeWithTextLineColor",
  "shapeWithTextTextSize",
  "boardColor", "sectionLineStyle", "sectionLineColor",
  "connectorCreate", "connectorStyle",
  "boardListShorthand",
]);

export function boardListShorthand(node, caret) {
  const { text, textParagraphs, styleRuns } = node;
  const start = text.lastIndexOf("\n", caret - 1) + 1;
  const typed = text.slice(start, caret);
  const listType = listShorthands.get(typed);
  const from = textParagraphs[paragraphIndexAt(text, start)]?.listType ?? "NONE";
  if (!listType || (from !== "NONE" && !(from === "UNORDERED" && listType === "CHECKLIST"))) return null;
  const shown = text.slice(0, start) + text.slice(caret);
  const kept = paragraphStylesAfterEdit(textParagraphs, text, start, caret, "");
  return {
    caret: start,
    changes: {
      text: shown,
      styleRuns: adjustRunsForDelete(styleRuns, start, caret - start),
      textParagraphs: paragraphStylesInRange(kept, shown, start, start, style => {
        const next = withListType(style, listType);
        return typed === "[x] " ? { ...next, checked: true } : next;
      }),
    },
  };
}

export function boardProfile(documentKind = "design") {
  const profile = resolveEditorProfile({
    documentKind,
    canvasView: EDIT_VIEW,
    hostRestrictions: NO_HOST_RESTRICTIONS,
  });
  return {
    documentKind,
    tools: profile.tools ? [...profile.tools] : null,
    toolKeys: { ...profile.toolKeys },
    snapGrid: profile.snapGrid,
    dotGrid: profile.dotGrid,
    rulers: profile.rulers,
    minimap: profile.minimap,
    panelsOpen: profile.panelsOpen,
    quickAddHandles: profile.quickAddHandles,
  };
}

export function shortcutTool(documentKind, shortcut) {
  if (!key(shortcut)) return null;
  return boardProfile(documentKind).toolKeys[shortcut] ?? null;
}

export function selectionBoardToolbar(graph, ids) {
  const layers = [];
  for (const id of ids) {
    const node = graph.getNode(id);
    if (node) layers.push(node);
  }
  return figJamToolbarKind(layers);
}

export function trackConnectorRouting(editor) {
  const ids = new Set();
  const parents = new Set();
  let routing = false;

  const record = (id, parentIds = []) => {
    if (routing || editor.graph.isApplyingImportedState) return;
    if (id) ids.add(id);
    for (const parent of parentIds) if (parent) parents.add(parent);
  };

  editor.onEditorEvent("node:updated", (id) => {
    if (routing || editor.graph.isApplyingImportedState) return;
    const node = editor.graph.getNode(id);
    if (!node) return;
    if (node.type === "CONNECTOR") {
      ids.add(id);
      return;
    }
    const owner = generatedFrameOwner(editor.graph, node);
    if (owner?.type === "CONNECTOR") {
      ids.add(owner.id);
      return;
    }
    if (!editor.graph.isApplyingDerivedLayout) ids.add(id);
  });
  editor.onEditorEvent("node:reparented", (id, oldParentId) => record(id, [oldParentId]));
  editor.onEditorEvent("node:reordered", (id, parentId, _index, previousParentId) => {
    if (parentId !== previousParentId) record(id, [previousParentId]);
  });
  editor.onEditorEvent("node:created", (node) => record(null, [node.parentId]));
  editor.onEditorEvent("node:deleted", (_id, parentId) => record(null, [parentId]));

  return function flushConnectors() {
    if (!ids.size && !parents.size) return;
    const batchIds = new Set(ids);
    const batchParents = new Set(parents);
    ids.clear();
    parents.clear();
    const affected = connectorsAffectedBy(editor.graph, batchIds, batchParents);
    if (!affected.length) return;
    routing = true;
    try {
      editor.graph.withLayoutMutations(() => {
        for (const connector of affected) layoutConnector(editor.graph, connector);
      });
    } finally {
      routing = false;
    }
  };
}

function targetIds(intent, selection) {
  const ids = intent.ids === undefined ? selection : intent.ids;
  if (!Array.isArray(ids) || !ids.length || new Set(ids).size !== ids.length) return null;
  for (const id of ids) if (!key(id)) return null;
  return ids;
}

function editableTargets(graph, page, ids, expectedType) {
  for (const id of ids) {
    const node = graph.getNode(id);
    if (!node || node.parentId !== page || node.internalOnly) return "unknown-layer";
    const capability = getNodeEditCapability(graph, id);
    if (!capability.editable) return capability.reason;
    if (expectedType && node.type !== expectedType) return "invalid";
  }
  return null;
}

function validEndpoint(graph, page, endpoint) {
  if (!endpoint || typeof endpoint !== "object") return "invalid";
  const hasNode = endpoint.nodeId !== undefined && endpoint.nodeId !== null;
  const hasPos = endpoint.position !== undefined;
  if (!hasNode && !hasPos) return "invalid";
  if (endpoint.magnet !== undefined && !magnets.has(endpoint.magnet)) return "invalid";
  if (hasPos && (!endpoint.position || !finite(endpoint.position.x, endpoint.position.y))) return "invalid";
  if (hasNode) {
    if (!key(endpoint.nodeId)) return "invalid";
    const node = graph.getNode(endpoint.nodeId);
    if (!node || node.internalOnly || graph.pageOf(node.id) !== page || node.id === page) return "unknown-layer";
    if (node.type === "CONNECTOR") return "invalid";
  }
  return null;
}

export function boardError(graph, page, intent, selection) {
  const { kind } = intent;
  switch (kind) {
    case "stickyCreate": {
      if (!finite(intent.x, intent.y)) return "invalid";
      if (intent.scale !== undefined || intent.position !== undefined) {
        if (!finite(intent.scale) || intent.scale <= 0 ||
            !intent.position || typeof intent.position !== "object" ||
            !finite(intent.position.x, intent.position.y)) return "invalid";
        const side = STICKY_SIZE * intent.scale;
        if (side < 1 || side > 4096) return "invalid";
      }
      return null;
    }
    case "stickyColor": {
      const ids = targetIds(intent, selection);
      if (!ids) return "invalid";
      if (!(colorNames.has(intent.color) || validColor(intent.color))) return "invalid";
      return editableTargets(graph, page, ids, "STICKY");
    }
    case "stickyTextSize": {
      const ids = targetIds(intent, selection);
      if (!ids || !textSizes.has(intent.size)) return "invalid";
      return editableTargets(graph, page, ids, "STICKY");
    }
    case "stickyAuthor": {
      const ids = targetIds(intent, selection);
      if (!ids || typeof intent.visible !== "boolean") return "invalid";
      return editableTargets(graph, page, ids, "STICKY");
    }
    case "stickyWide": {
      if (!key(intent.id) || typeof intent.wide !== "boolean") return "invalid";
      if (intent.anchor !== undefined && intent.anchor !== "left" && intent.anchor !== "right") return "invalid";
      return editableTargets(graph, page, [intent.id], "STICKY");
    }
    case "shapeWithTextCreate": {
      const w = intent.width ?? SHAPE_WITH_TEXT_SIZE;
      const h = intent.height ?? SHAPE_WITH_TEXT_SIZE;
      if (!finite(intent.x, intent.y, w, h) || !supportedShapeWithTextSize(w, h)) return "invalid";
      if (intent.shapeType !== undefined && !isShapeWithTextType(intent.shapeType)) return "invalid";
      if (intent.name !== undefined && !key(intent.name)) return "invalid";
      return null;
    }
    case "shapeWithTextKind": {
      const ids = targetIds(intent, selection);
      if (!ids || !isShapeWithTextType(intent.shapeType)) return "invalid";
      return editableTargets(graph, page, ids, "SHAPE_WITH_TEXT");
    }
    case "shapeWithTextColor":
    case "shapeWithTextLineColor": {
      const ids = targetIds(intent, selection);
      if (!ids || !colorNames.has(intent.color)) return "invalid";
      return editableTargets(graph, page, ids, "SHAPE_WITH_TEXT");
    }
    case "shapeWithTextFillMode": {
      const ids = targetIds(intent, selection);
      if (!ids || !fillModes.has(intent.mode)) return "invalid";
      return editableTargets(graph, page, ids, "SHAPE_WITH_TEXT");
    }
    case "shapeWithTextLineStyle": {
      const ids = targetIds(intent, selection);
      if (!ids || !lineStyles.has(intent.style)) return "invalid";
      return editableTargets(graph, page, ids, "SHAPE_WITH_TEXT");
    }
    case "shapeWithTextTextSize": {
      const ids = targetIds(intent, selection);
      if (!ids || !textSizes.has(intent.size)) return "invalid";
      return editableTargets(graph, page, ids, "SHAPE_WITH_TEXT");
    }
    case "boardColor": {
      const ids = targetIds(intent, selection);
      if (!ids || !colorNames.has(intent.color)) return "invalid";
      return editableTargets(graph, page, ids);
    }
    case "sectionLineStyle": {
      const ids = targetIds(intent, selection);
      if (!ids || !lineStyles.has(intent.style)) return "invalid";
      return editableTargets(graph, page, ids, "SECTION");
    }
    case "sectionLineColor": {
      const ids = targetIds(intent, selection);
      if (!ids || !colorNames.has(intent.color)) return "invalid";
      return editableTargets(graph, page, ids, "SECTION");
    }
    case "connectorCreate": {
      if (intent.clearSelection !== undefined && typeof intent.clearSelection !== "boolean") return "invalid";
      const startError = validEndpoint(graph, page, intent.start);
      if (startError) return startError;
      const endError = validEndpoint(graph, page, intent.end);
      if (endError) return endError;
      if (intent.lineType !== undefined && !lineTypes.has(intent.lineType)) return "invalid";
      if (intent.startCap !== undefined && !caps.has(intent.startCap)) return "invalid";
      if (intent.endCap !== undefined && !caps.has(intent.endCap)) return "invalid";
      if (intent.text !== undefined && typeof intent.text !== "string") return "invalid";
      return null;
    }
    case "connectorStyle": {
      const ids = targetIds(intent, selection);
      if (!ids) return "invalid";
      const hasChange = intent.lineType !== undefined || intent.startCap !== undefined ||
        intent.endCap !== undefined || intent.color !== undefined ||
        intent.thick !== undefined || intent.dashed !== undefined;
      if (!hasChange) return "invalid";
      if (intent.lineType !== undefined && !lineTypes.has(intent.lineType)) return "invalid";
      if (intent.startCap !== undefined && !caps.has(intent.startCap)) return "invalid";
      if (intent.endCap !== undefined && !caps.has(intent.endCap)) return "invalid";
      if (intent.color !== undefined && !colorNames.has(intent.color)) return "invalid";
      if (intent.thick !== undefined && typeof intent.thick !== "boolean") return "invalid";
      if (intent.dashed !== undefined && typeof intent.dashed !== "boolean") return "invalid";
      return editableTargets(graph, page, ids, "CONNECTOR");
    }
    default:
      return "invalid";
  }
}

export function editBoard(editor, page, intent, selection) {
  const ids = intent.ids ?? selection;
  switch (intent.kind) {
    case "stickyCreate": {
      if (intent.scale === undefined) {
        return editor.createStickyNote(page, { x: intent.x, y: intent.y }).id;
      }
      let created;
      editor.undo.runBatch("Create sticky", () => {
        const sticky = editor.createStickyNote(page, { x: intent.x, y: intent.y });
        editor.scaleStickyNote(sticky.id, intent.scale, intent.position);
        created = sticky.id;
      });
      return created;
    }
    case "stickyColor": {
      const color = typeof intent.color === "string" ? figJamColor(intent.color) : intent.color;
      editor.setStickyColor(ids, color);
      return;
    }
    case "stickyTextSize":
      editor.setStickyTextSize(ids, intent.size);
      return;
    case "stickyAuthor":
      editor.setStickyAuthorVisible(ids, intent.visible);
      return;
    case "stickyWide":
      editor.setStickyWide(intent.id, intent.wide, intent.anchor);
      return;
    case "shapeWithTextCreate": {
      if (intent.shapeType) editor.setShapeWithTextKind(intent.shapeType);
      const id = editor.createShape(
        "SHAPE_WITH_TEXT",
        intent.x,
        intent.y,
        intent.width ?? SHAPE_WITH_TEXT_SIZE,
        intent.height ?? SHAPE_WITH_TEXT_SIZE,
        page,
        intent.name,
      );
      editor.runLayoutForNode(id);
      editor.select([id]);
      return id;
    }
    case "shapeWithTextKind":
      editor.changeShapesWithTextKind(ids, intent.shapeType);
      return;
    case "shapeWithTextColor":
      editor.setShapesWithTextColor(ids, intent.color);
      return;
    case "shapeWithTextFillMode":
      editor.setShapesWithTextFillMode(ids, intent.mode);
      return;
    case "shapeWithTextLineStyle":
      editor.setShapesWithTextLineStyle(ids, intent.style);
      return;
    case "shapeWithTextLineColor":
      editor.setShapesWithTextLineColor(ids, intent.color);
      return;
    case "shapeWithTextTextSize":
      editor.setShapesWithTextTextSize(ids, intent.size);
      return;
    case "boardColor":
      editor.setFigJamColor(ids, intent.color);
      return;
    case "sectionLineStyle":
      editor.setSectionLineStyle(ids, intent.style);
      return;
    case "sectionLineColor":
      editor.setSectionLineColor(ids, intent.color);
      return;
    case "connectorCreate": {
      const normalizeEndpoint = end => end.nodeId
        ? { ...boundEndpoint(end.nodeId, end.magnet ?? "AUTO"), ...(end.position && { position: { ...end.position } }) }
        : freeEndpoint(end.position.x, end.position.y);
      const id = editor.recordEdit({ label: "Create connector", selection: "restore" }, () => {
        const connector = createConnector(editor.graph, page, {
          start: normalizeEndpoint(intent.start),
          end: normalizeEndpoint(intent.end),
          ...(intent.lineType && { lineType: intent.lineType }),
          ...(intent.startCap && { startCap: intent.startCap }),
          ...(intent.endCap && { endCap: intent.endCap }),
          ...(intent.text !== undefined && { text: intent.text }),
        });
        editor.runLayoutForNode(connector.id);
        if (intent.clearSelection) editor.clearSelection();
        else editor.select([connector.id]);
        return connector.id;
      });
      return id;
    }
    case "connectorStyle": {
      const apply = () => {
        if (intent.lineType !== undefined) editor.setConnectorLineType(ids, intent.lineType);
        if (intent.startCap !== undefined) editor.setConnectorCap(ids, "start", intent.startCap);
        if (intent.endCap !== undefined) editor.setConnectorCap(ids, "end", intent.endCap);
        if (intent.color !== undefined) editor.setConnectorColor(ids, intent.color);
        if (intent.thick !== undefined) editor.setConnectorThick(ids, intent.thick);
        if (intent.dashed !== undefined) editor.setConnectorDashed(ids, intent.dashed);
      };
      const fields = ["lineType", "startCap", "endCap", "color", "thick", "dashed"]
        .filter(field => intent[field] !== undefined);
      if (fields.length > 1) editor.undo.runBatch("Style connector", apply);
      else apply();
      return;
    }
  }
}

export function remapBoard(intent, ids) {
  const next = { ...intent };
  if (next.id !== undefined && ids.has(next.id)) next.id = ids.get(next.id);
  if (next.ids) next.ids = next.ids.map(id => ids.get(id) ?? id);
  if (next.kind === "connectorCreate") {
    for (const end of ["start", "end"]) {
      if (next[end]?.nodeId && ids.has(next[end].nodeId)) {
        next[end] = { ...next[end], nodeId: ids.get(next[end].nodeId) };
      }
    }
  }
  return next;
}
