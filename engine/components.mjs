import { getNodeEditCapability } from "@open-pencil/core";
import { FigmaAPI } from "@open-pencil/core/figma-api";
import {
  instanceLayerId, instanceMainComponent, isInstanceLayerId, parseInstanceLayerId,
} from "@open-pencil/scene-graph/instances";
import { resolveFigComponent } from "./archive.mjs";

export const componentEdits = new Set([
  "componentCreate", "componentSetCreate", "instanceCreate", "instanceDetach", "instanceReset", "instanceSwap",
]);

export function componentError(graph, page, intent, selection) {
  const { kind, id, componentId, x, y } = intent;
  if (kind === "instanceCreate") {
    if (!((x === undefined && y === undefined) || (Number.isFinite(x) && Number.isFinite(y)))) return "invalid";
    return resolveFigComponent(graph, componentId)?.type === "COMPONENT" ? null : "unknown-component";
  }
  if (kind === "componentCreate" || kind === "componentSetCreate") {
    const ids = intent.ids === undefined ? selection : intent.ids;
    if (!Array.isArray(ids) || !ids.length || new Set(ids).size !== ids.length) return "invalid";
    for (const id of ids) {
      const node = graph.getNode(id);
      if (!node || node.parentId !== page || node.internalOnly) return "unknown-layer";
      const capability = getNodeEditCapability(graph, id);
      if (!capability.editable) return capability.reason;
      if (kind === "componentSetCreate" && node.type !== "COMPONENT") return "invalid";
    }
    return kind === "componentSetCreate" && ids.length < 2 ? "invalid" : null;
  }
  const node = graph.getNode(id);
  const nested = (kind === "instanceSwap" || kind === "instanceReset") &&
    node?.type === "INSTANCE" && isInstanceLayerId(id) && graph.pageOf(id) === page;
  if (!node || (!nested && node.parentId !== page) || node.internalOnly) return "unknown-layer";
  const capability = getNodeEditCapability(graph, id);
  if (!capability.editable) return capability.reason;
  if (node.type !== "INSTANCE") return "invalid";
  if (kind === "instanceSwap" && resolveFigComponent(graph, componentId)?.type !== "COMPONENT") return "unknown-component";
  if (kind === "instanceReset" && !instanceMainComponent(graph, node) &&
      resolveFigComponent(graph, node.componentId)?.type !== "COMPONENT") return "unknown-component";
  return null;
}

export function unchangedComponent(graph, intent, selection) {
  if (intent.kind === "componentCreate") {
    const ids = intent.ids ?? selection;
    return ids.length === 1 && graph.getNode(ids[0]).type === "COMPONENT";
  }
  return intent.kind === "instanceSwap" && graph.getNode(intent.id).componentId === intent.componentId;
}

export function editComponent(editor, page, intent) {
  const { kind, id, componentId, x, y } = intent;
  switch (kind) {
    case "componentCreate":
    case "componentSetCreate": {
      const create = kind === "componentCreate";
      return editor.recordEdit({ label: create ? "Create component" : "Create component set", selection: "restore" }, () => {
        if (intent.ids) editor.select(intent.ids);
        if (create) editor.createComponentFromSelection();
        else editor.createComponentSetFromComponents();
        return [...editor.state.selectedIds][0];
      });
    }
    case "instanceCreate":
      return editor.createInstanceFromComponent(componentId, x, y, page);
    case "instanceDetach":
      editor.recordEdit({ label: "Detach instance", selection: "restore" }, () => {
        editor.select([id]);
        editor.detachInstance();
      });
      break;
    case "instanceReset":
    case "instanceSwap": {
      const reset = kind === "instanceReset";
      const figma = new FigmaAPI(editor.graph, { flushComponentSync: editor.flushComponentSync });
      editor.recordEdit({ label: reset ? "Reset instance" : "Swap instance", selection: "keep" }, () => {
        const node = figma.getNodeById(id);
        if (reset) node.removeOverrides();
        else node.swapComponent(figma.getNodeById(componentId));
        editor.runLayoutForNode(id);
      });
      break;
    }
  }
}

export function remapComponent(intent, ids) {
  const next = { ...intent };
  for (const field of ["id", "componentId"]) {
    const id = next[field];
    if (ids.has(id)) next[field] = ids.get(id);
    else if (field === "id" && typeof id === "string") {
      const address = parseInstanceLayerId(id);
      if (address) next.id = instanceLayerId(ids.get(address.owner) ?? address.owner,
        address.path.map(layer => ids.get(layer) ?? layer));
    }
  }
  if (next.ids) next.ids = next.ids.map(id => ids.get(id) ?? id);
  return next;
}
