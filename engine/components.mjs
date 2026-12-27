import { getNodeEditCapability } from "@open-pencil/core";
import { FigmaAPI } from "@open-pencil/core/figma-api";
import { populateFigInternalPages } from "../node_modules/@open-pencil/core/dist/kiwi/fig/session/document-state.js";
import {
  deserializeLibraryRevision, libraryDefinitionSource, libraryDependencyRoots, serializeLibraryRevision,
  serializedLibraryRevisionSchema, updateLibraryDefinitions,
} from "@open-pencil/core/library";
import { SceneGraph } from "@open-pencil/scene-graph";
import {
  instanceLayerId, instanceMainComponent, isInstanceLayerId, parseInstanceLayerId,
} from "@open-pencil/scene-graph/instances";
import { layerDependencies } from "@open-pencil/scene-graph/transfer";
import * as v from "valibot";
import { resolveFigComponent } from "./archive.mjs";

export const componentEdits = new Set([
  "componentCreate", "componentSetCreate", "instanceCreate", "instanceDetach", "instanceReset", "instanceSwap",
]);

export const libraryEdits = new Set(["libraryUpdate", "libraryDisconnect"]);

export function libraryIntent(intent) {
  if (!libraryEdits.has(intent?.type ?? intent?.kind)) return intent;
  const { revision } = intent;
  const kind = intent.type ?? intent.kind;
  if (kind !== "libraryUpdate" || !(revision?.graph instanceof SceneGraph)) return { ...intent, kind };
  try {
    return { ...intent, kind, revision: serializeLibraryRevision(revision) };
  } catch {
    return { ...intent, kind, revision: null };
  }
}

function libraryDefinitions(graph, libraryId) {
  return graph.getPages(true).filter(page => page.internalOnly)
    .flatMap(page => graph.getChildren(page.id))
    .filter(node => node.sharedStyleType === null && node.librarySource?.identity.libraryId === libraryId);
}

export function planLibraryEdit(graph, { kind, libraryId, revision, assetKeys, expectedRevisionId }) {
  const binding = graph.enabledLibraries.get(libraryId);
  if (!binding) return { reason: "unknown-library" };
  if (kind === "libraryDisconnect") return { unchanged: binding.enabled === false };
  if (binding.enabled === false) return { reason: "library-disconnected" };
  if (!v.is(serializedLibraryRevisionSchema, revision) || revision.manifest.libraryId !== libraryId ||
      !revision.manifest.revisionId) return { reason: "invalid-library-revision" };
  const { manifest } = revision;
  if ((expectedRevisionId !== undefined && expectedRevisionId !== binding.revisionId) ||
      manifest.revisionId === binding.revisionId) return { reason: "stale-library-update" };
  const assets = new Map(manifest.assets.map(asset => [asset.key, asset]));
  if (!Array.isArray(assetKeys) || !assetKeys.length || Array.from(assetKeys).some(key => !assets.has(key)))
    return { reason: "unknown-library-asset" };
  try {
    populateFigInternalPages(graph);
  } catch {
    return { reason: "page-load" };
  }
  const definitions = libraryDefinitions(graph, libraryId);
  if (assetKeys.some(key => !definitions.some(node =>
    node.librarySource.identity.assetKey === key && node.type === assets.get(key).type)))
    return { reason: "unknown-library-asset" };
  const keys = new Set(assetKeys);
  try {
    const source = deserializeLibraryRevision(revision);
    const held = new Set(definitions.map(node => node.librarySource.identity.assetKey));
    const roots = new Set();
    for (const key of keys) {
      const asset = assets.get(key);
      if (source.graph.getNode(asset.sourceId)?.type !== asset.type)
        return { reason: "invalid-library-revision" };
      for (const root of libraryDependencyRoots(source, asset)) {
        const key = libraryDefinitionSource(source, root.id)?.identity.assetKey;
        if (root.id === asset.sourceId || !held.has(key)) roots.add(root.id);
      }
    }
    if (!definitions.some(node => keys.has(node.librarySource.identity.assetKey) &&
        node.librarySource.identity.revisionId !== manifest.revisionId))
      return { reason: "stale-library-update" };
    const layers = [], pending = [...roots], visited = new Set();
    for (const id of pending) {
      if (visited.has(id)) continue;
      visited.add(id);
      const node = source.graph.getNode(id);
      if (!node) return { reason: "invalid-library-revision" };
      layers.push(node);
      for (const child of node.childIds) pending.push(child);
    }
    // Core also seeds every library resource the consumer already holds. Limit
    // those seeds to dependencies of the selected definitions and new copies.
    const dependencies = layerDependencies(source.graph, layers);
    for (const id of source.graph.variables.keys()) {
      if (!dependencies.variables.has(id)) source.graph.variables.delete(id);
    }
    const styles = new Set(dependencies.styles.map(node => node.id));
    for (const node of source.graph.getAllNodes()) {
      if (node.sharedStyleType !== null && !styles.has(node.id)) source.graph.nodes.delete(node.id);
    }
    return { source, keys };
  } catch {
    return { reason: "invalid-library-revision" };
  }
}

export function editLibrary(editor, { kind, libraryId }, { source, keys }) {
  const disconnect = kind === "libraryDisconnect";
  editor.recordEdit({ label: disconnect ? "Disconnect library" : "Update library assets", selection: "keep" },
    () => editor.updateEnabledLibraries(bindings => {
      if (disconnect) bindings.set(libraryId, { ...bindings.get(libraryId), enabled: false });
      else updateLibraryDefinitions(editor.graph, source, { assetKeys: keys });
    }));
}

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
