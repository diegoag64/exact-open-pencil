import { getNodeEditCapability } from "@open-pencil/core";
import { FigmaAPI } from "@open-pencil/core/figma-api";
import {
  componentAuthoringContext, componentBindingNodes, componentPropertyNameExists, componentPropertySources,
} from "../node_modules/@open-pencil/core/dist/editor/components/authoring/context.js";
import {
  findExactVariant, getComponentSetVariants, getVariantDefinitions, variantValues,
} from "../node_modules/@open-pencil/core/dist/editor/components/variants/model.js";
import {
  buildSavedVariants, findOrBuildVariant, savedVariantValues, unbuiltVariantWith, variantPropertyValues,
} from "../node_modules/@open-pencil/core/dist/editor/components/variants/saved.js";
import { populateFigInternalPages } from "../node_modules/@open-pencil/core/dist/kiwi/fig/session/document-state.js";
import {
  deserializeLibraryRevision, heldAssetHashes, isLibraryComponentAsset, libraryDefinitionSource, libraryDependencyRoots,
  libraryIdentityForComponent, materializeLibraryAsset, serializeLibraryRevision, serializedLibraryRevisionSchema,
  updateLibraryDefinitions,
} from "@open-pencil/core/library";
import { SceneGraph } from "@open-pencil/scene-graph";
import {
  componentPropertyDefinitions, exposableInstances, exposedInstances, findComponentPropertyTargets,
  instanceExposureIssue, recordAssignmentOverride, resolveComponentPropertyValue,
} from "@open-pencil/scene-graph/components";
import {
  canCreateInstance, deleteLayerOverride, instanceLayerId, instanceLayerSource, instanceMainComponent,
  isInstanceLayerId, parseInstanceLayerId,
} from "@open-pencil/scene-graph/instances";
import { assignmentOverrideField } from "@open-pencil/scene-graph/instances/overrides";
import {
  canCreateSlot, instanceSlotFrames, isPreferredComponent, ownsSlotContent, slotLimitViolations,
  slotOwner, slotPropertyId, slotScope,
} from "@open-pencil/scene-graph/slots";
import { generatedFrameOwner } from "@open-pencil/scene-graph/generated";
import { publishedSwapIds } from "./library-publication.mjs";
import { layerDependencies } from "@open-pencil/scene-graph/transfer";
import * as v from "valibot";
import { pendingComponentPages, pendingSwapChoices, resolveFigComponent } from "./archive.mjs";

const variantEdits = new Set([
  "variantPropertyAdd", "variantPropertyRename", "variantPropertyRemove",
  "variantValueAdd", "variantValueRename", "variantValueRemove", "variantValueSet",
]);
const slotContentEdits = new Set(["slotAddInstance", "slotClear", "slotReset"]);
const slotEdits = new Set(["slotCreate", "slotUpdate", "slotRemove", ...slotContentEdits]);

const propertyEdits = new Set([
  ...variantEdits, "componentPropertyExpose", "componentSwapBind", "componentSwapUnbind",
  "componentTextBind", "componentTextUnbind",
  "componentVisibilityBind", "componentVisibilityUnbind",
  "componentPropertyDefault", "componentPropertyRename", "componentPropertyDelete", "instancePropertySet", "instanceExposureSet",
]);

export const componentEdits = new Set([
  ...propertyEdits, ...slotEdits,
  "componentCreate", "componentSetCreate", "instanceCreate", "instanceDetach", "instanceReset", "instanceSwap",
]);
const propertyTypes = new Set(["BOOLEAN", "TEXT"]);

export const libraryEdits = new Set(["libraryUpdate", "libraryDisconnect", "libraryInsert"]);

export function libraryIntent(intent) {
  if (!libraryEdits.has(intent?.type ?? intent?.kind)) return intent;
  const { revision } = intent;
  const kind = intent.type ?? intent.kind;
  if (kind === "libraryDisconnect" || !(revision?.graph instanceof SceneGraph)) return { ...intent, kind };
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

function libraryInstanceStats(graph, libraryId) {
  const counts = new Map();
  const previewIds = new Map();
  const insideComponent = id => !!graph.closest(id, node => node.type === "COMPONENT" || node.type === "COMPONENT_SET");
  for (const node of graph.getAllNodes()) {
    if (node.type !== "INSTANCE" || !node.componentId || node.internalOnly) continue;
    const page = graph.getNode(graph.pageOf(node.id));
    if (!page || page.internalOnly) continue;
    const identity = libraryIdentityForComponent(graph, node.componentId);
    if (!identity || (libraryId !== undefined && identity.libraryId !== libraryId)) continue;
    const key = libraryId !== undefined ? identity.assetKey : `${identity.libraryId}\0${identity.assetKey}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
    const current = previewIds.get(key);
    if (!current || (insideComponent(current) && !insideComponent(node.id))) previewIds.set(key, node.id);
  }
  return { counts, previewIds };
}

export function projectLibraries(graph) {
  if (!graph.enabledLibraries.size) return [];
  try {
    populateFigInternalPages(graph);
  } catch {
    // Keep bindings visible even when an internal page cannot be hydrated.
  }
  const { counts } = libraryInstanceStats(graph);
  return [...graph.enabledLibraries.values()].map(binding => {
    const definitions = libraryDefinitions(graph, binding.libraryId);
    return {
      libraryId: binding.libraryId,
      name: binding.name ?? binding.libraryId,
      revisionId: binding.revisionId,
      enabled: binding.enabled !== false,
      assets: definitions.map(node => {
        const { assetKey, revisionId } = node.librarySource.identity;
        return {
          key: assetKey,
          name: node.name,
          type: node.type,
          revisionId,
          contentHash: node.librarySource.contentHash ?? null,
          instanceCount: counts.get(`${binding.libraryId}\0${assetKey}`) ?? 0,
        };
      }),
    };
  });
}

function libraryInsertBlocked(binding, revisionId) {
  if (binding?.enabled === false) return "library-disconnected";
  if (binding && binding.revisionId !== revisionId) return "stale-library-update";
  return null;
}

export function inspectLibraryRevision(graph, revision) {
  const { libraryId, name, revisionId, assets: publishedAssets } = revision.manifest;
  const binding = graph.enabledLibraries.get(libraryId);
  const blocked = libraryInsertBlocked(binding, revisionId);
  const assets = publishedAssets.filter(isLibraryComponentAsset).map(({ key, name, type }) => ({
    assetKey: key, name, kind: type, insertable: !blocked, blocked,
  }));
  if (binding) {
    try {
      populateFigInternalPages(graph);
    } catch {
      return {
        libraryId, name, revisionId, bound: true, enabled: binding.enabled !== false,
        currentRevisionId: binding.revisionId, expectedRevisionId: binding.revisionId, stale: true, assets, changes: [],
      };
    }
  }
  const definitions = binding ? libraryDefinitions(graph, libraryId) : [];
  const heldHash = binding ? heldAssetHashes(graph, libraryId) : () => undefined;
  const latestByKey = new Map(publishedAssets.map(asset => [asset.key, asset]));
  const { counts, previewIds } = binding ? libraryInstanceStats(graph, libraryId) : { counts: new Map(), previewIds: new Map() };
  const changes = definitions.map(node => {
    const { assetKey, revisionId: currentRevisionId } = node.librarySource.identity;
    const latest = latestByKey.get(assetKey);
    const instanceCount = counts.get(assetKey) ?? 0;
    const previewInstanceId = previewIds.get(assetKey) ?? null;
    if (!latest) {
      return {
        key: assetKey, name: node.name, type: node.type, kind: "removed",
        currentRevisionId, latestRevisionId: revisionId, instanceCount, previewInstanceId, updatable: false,
      };
    }
    if (latest.type !== node.type) {
      return {
        key: assetKey, name: latest.name, type: latest.type, kind: "incompatible",
        currentRevisionId, latestRevisionId: revisionId, instanceCount, previewInstanceId, updatable: false,
      };
    }
    const previousHash = heldHash(currentRevisionId, assetKey) ?? node.librarySource.contentHash;
    const sameRevision = currentRevisionId === revisionId;
    const kind = sameRevision
      ? "unchanged"
      : previousHash !== latest.contentHash
        ? "modified"
        : node.name !== latest.name
          ? "renamed"
          : "unchanged";
    const updatable = binding.enabled !== false && revisionId !== binding.revisionId && !sameRevision && kind !== "unchanged";
    return {
      key: assetKey, name: latest.name, type: latest.type, kind,
      currentRevisionId, latestRevisionId: revisionId, instanceCount, previewInstanceId, updatable,
    };
  });
  const stale = !!binding && (revisionId === binding.revisionId || !changes.some(change => change.updatable));
  return {
    libraryId,
    name,
    revisionId,
    bound: !!binding,
    enabled: binding ? binding.enabled !== false : false,
    currentRevisionId: binding?.revisionId ?? null,
    expectedRevisionId: binding?.revisionId ?? null,
    stale,
    assets,
    changes,
  };
}

function planLibraryInsert(graph, { libraryId, revision, assetKey, x, y }) {
  if (!((x === undefined && y === undefined) || (Number.isFinite(x) && Number.isFinite(y))))
    return { reason: "invalid" };
  if (!v.is(serializedLibraryRevisionSchema, revision) || revision.manifest.libraryId !== libraryId)
    return { reason: "invalid-library-revision" };
  const { manifest } = revision;
  const blocked = libraryInsertBlocked(graph.enabledLibraries.get(manifest.libraryId), manifest.revisionId);
  if (blocked) return { reason: blocked };
  const asset = manifest.assets.find(asset => asset.key === assetKey);
  if (!asset || !isLibraryComponentAsset(asset)) return { reason: "unknown-library-asset" };
  let source;
  try {
    source = deserializeLibraryRevision(revision);
    const root = source.graph.getNode(asset.sourceId);
    if (root?.type !== asset.type || (root.type === "COMPONENT_SET" &&
        !source.graph.getChildren(root.id).some(node => node.type === "COMPONENT")))
      return { reason: "invalid-library-revision" };
  } catch {
    return { reason: "invalid-library-revision" };
  }
  try {
    populateFigInternalPages(graph);
  } catch {
    return { reason: "page-load" };
  }
  return { source };
}

export function planLibraryEdit(graph, intent, loadPage) {
  const { kind, libraryId, revision, assetKeys, expectedRevisionId } = intent;
  if (kind === "libraryInsert") return planLibraryInsert(graph, intent);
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
  let source;
  try {
    source = deserializeLibraryRevision(revision);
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
  } catch {
    return { reason: "invalid-library-revision" };
  }
  try {
    const selected = definitions.filter(node => keys.has(node.librarySource.identity.assetKey));
    // A page first loaded at export misses component sync and parent reflow.
    // Import its placements before the raster trial and outside the undo entry.
    for (const page of pendingComponentPages(graph, selected)) loadPage(page.id);
    return { source, keys, definitions, selected };
  } catch {
    return { reason: "page-load" };
  }
}

// FIG assigns GUIDs to OpenPencil's prop: IDs. Updating a saved consumer
// restores the publication IDs on definitions but leaves assignments keyed
// by the old GUIDs. Match only a unique swap on the same bound layer.
// Distinct FIG GUIDs can also mean the author deleted and recreated the swap.
function librarySwaps(graph, owner) {
  const properties = owner.componentPropertyDefinitions;
  const swaps = new Map();
  for (const def of properties) {
    if (def.type !== "INSTANCE_SWAP" || properties.some(other => other !== def && other.name === def.name)) continue;
    const layers = componentPropertySources(graph, owner.id, def.id).map(({ node }) => node.id);
    swaps.set(def.name, { id: def.id, layers });
  }
  return { ids: new Set(properties.map(def => def.id)), swaps, published: publishedSwapIds(owner) };
}

function moveSwapAssignment(graph, instance, from, to) {
  const assignments = instance.componentPropertyAssignments;
  if (!Object.hasOwn(assignments, from) || Object.hasOwn(assignments, to)) return;
  const { [from]: value, ...rest } = assignments;
  graph.updateNode(instance.id, { componentPropertyAssignments: { ...rest, [to]: value } });
  if (deleteLayerOverride(graph, instance, assignmentOverrideField(from)))
    recordAssignmentOverride(graph, instance.id, to);
}

function updateDefinitions(graph, source, keys, selected) {
  const previous = selected.map(owner => [owner, librarySwaps(graph, owner)]);
  updateLibraryDefinitions(graph, source, { assetKeys: keys });
  for (const [owner, before] of previous) {
    if (!before.swaps.size) continue;
    const current = librarySwaps(graph, owner);
    const components = owner.type === "COMPONENT_SET" ? getComponentSetVariants(graph, owner.id) : [owner];
    for (const [name, old] of before.swaps) {
      const next = current.swaps.get(name);
      if (!next || current.ids.has(old.id) || before.ids.has(next.id)) continue;
      if (!/^0:\d+$/.test(old.id)) continue;
      const authored = before.published?.[name];
      const continues = authored && authored === current.published?.[name];
      const legacyBridge = next.id.startsWith("prop:") &&
        (!(before.published || current.published) || authored === next.id);
      if (!continues && !legacyBridge) continue;
      if (!next.layers.some(id => old.layers.includes(id))) continue;
      for (const component of components) {
        for (const instance of graph.getInstances(component.id))
          moveSwapAssignment(graph, instance, old.id, next.id);
      }
    }
  }
}

export function editLibrary(editor, page, { kind, libraryId, assetKey, x, y }, { source, keys, selected }) {
  if (kind === "libraryInsert") {
    return editor.recordEdit({ label: "Insert library asset", selection: "restore" }, () => {
      const { componentId } = editor.updateEnabledLibraries(() => materializeLibraryAsset(editor.graph, source, assetKey));
      const id = editor.createInstanceFromComponent(componentId, x, y, page);
      if (!id) throw Error("Cannot insert library asset");
      return id;
    });
  }
  const disconnect = kind === "libraryDisconnect";
  editor.recordEdit({ label: disconnect ? "Disconnect library" : "Update library assets", selection: "keep" },
    () => editor.updateEnabledLibraries(bindings => {
      if (disconnect) bindings.set(libraryId, { ...bindings.get(libraryId), enabled: false });
      else updateDefinitions(editor.graph, source, keys, selected);
    }));
}

// Kiwi strings terminate at NUL, so a FIG cannot save one.
const figString = value => typeof value === "string" && value.isWellFormed() && !value.includes("\0");
const trimmed = value => figString(value) ? value.trim() : "";

function slotTargets({ id, ids }, selection) {
  return ids !== undefined ? ids : id !== undefined ? [id] : selection;
}

function slotLayerError(graph, page, node) {
  if (!node || node.id === page || node.internalOnly || graph.pageOf(node.id) !== page) return "unknown-layer";
  const capability = getNodeEditCapability(graph, node.id);
  if (!capability.editable) return capability.reason;
  return graph.closest(node.id, layer => layer.locked || layer.internalOnly) ? "invalid" : null;
}

// Core restores parked instance content by slot name when swapping components.
function slotNames(graph, owner) {
  // A variant can use both its own definitions and the shared set definitions.
  const scopes = owner.type === "COMPONENT_SET"
    ? [owner, ...getComponentSetVariants(graph, owner.id)]
    : componentAuthoringContext(graph, owner.id).owners;
  return scopes.flatMap(scope => scope.componentPropertyDefinitions
    .filter(def => def.type === "SLOT").map(def => def.name));
}

function validSlotPatch(graph, owner, current, patch) {
  if (!patch || typeof patch !== "object" || Array.isArray(patch)) return false;
  for (const [key, value] of Object.entries(patch)) {
    if (key === "name") {
      const name = trimmed(value);
      if (!name || (name !== current.name && slotNames(graph, owner).includes(name))) return false;
      continue;
    }
    if (key === "description" ? !figString(value)
        : key === "preferredValues" ? !Array.isArray(value) || !Array.from(value).every(figString)
          : key !== "slotSettings") return false;
  }
  if (!Object.hasOwn(patch, "slotSettings")) return true;
  const settings = patch.slotSettings;
  if (!settings || typeof settings !== "object" || Array.isArray(settings)) return false;
  for (const [key, value] of Object.entries(settings)) {
    if (key === "minChildren" || key === "maxChildren") {
      // A blank limit travels as null because the session journal is JSON.
      if (value !== null && (!Number.isInteger(value) || value < 0 || value > 0xffffffff)) return false;
    } else if (!["allowPreferredValuesOnly", "displayEmptyByDefault", "stretchChildOnInsert"].includes(key) ||
      typeof value !== "boolean") return false;
  }
  const { minChildren, maxChildren } = { ...current.slotSettings, ...settings };
  return minChildren == null || maxChildren == null || minChildren <= maxChildren;
}

function slotPatch(patch) {
  if (!patch.slotSettings) return patch;
  const slotSettings = { ...patch.slotSettings };
  for (const key of ["minChildren", "maxChildren"])
    if (slotSettings[key] === null) slotSettings[key] = undefined;
  return { ...patch, slotSettings };
}

function instanceSlotFrame(graph, instance, propertyId) {
  return instanceSlotFrames(graph, instance).find(frame => slotPropertyId(frame) === propertyId);
}

function instanceSlotError(graph, page, instance, frame) {
  const source = frame && instanceLayerSource(graph, frame);
  if (!source || frame.internalOnly) return "invalid";
  // Materializing a library locks every definition layer. Copies inherit that
  // lock, but the slot assignment belongs to the editable occurrence.
  const target = getNodeEditCapability(graph, source.id).editable ? frame : instance;
  return slotLayerError(graph, page, target);
}

function slotContentError(graph, page, instance, { kind, propertyId, componentId }) {
  if (instance.type !== "INSTANCE" || instance.parentId !== page) return "invalid";
  const definition = componentPropertyDefinitions(graph, instance)
    .find(def => def.type === "SLOT" && def.id === propertyId);
  const frame = definition && instanceSlotFrame(graph, instance, propertyId);
  const reason = instanceSlotError(graph, page, instance, frame);
  if (reason) return reason;
  if (kind === "slotClear") return frame.childIds.length ? null : "invalid";
  if (kind === "slotReset") return ownsSlotContent(graph, frame) ? null : "invalid";
  const component = typeof componentId === "string" && graph.getNode(componentId);
  if (component?.type !== "COMPONENT" || component.internalOnly) return "unknown-component";
  if (definition.slotSettings?.allowPreferredValuesOnly &&
      !isPreferredComponent(component, definition.preferredValues)) return "invalid";
  // Core claims the slot before attempting insertion. Reject cycles before that claim.
  return canCreateInstance(graph, componentId, frame.id) ? null : "invalid";
}

function slotError(graph, page, intent, selection) {
  const { kind, id, ids, propertyId, patch } = intent;
  if (kind === "slotCreate") {
    const targets = slotTargets(intent, selection);
    if ((id !== undefined && ids !== undefined) || !Array.isArray(targets) || !targets.length ||
      new Set(targets).size !== targets.length || !Array.from(targets).every(id => typeof id === "string")) return "invalid";
    const nodes = targets.map(id => graph.getNode(id));
    for (const node of nodes) {
      const reason = slotLayerError(graph, page, node);
      if (reason) return reason;
      if (graph.closest(node.parentId, layer => layer.type === "INSTANCE")) return "invalid";
    }
    const [first] = nodes;
    const owner = slotOwner(graph, first);
    if (!owner) return "invalid";
    const reason = slotLayerError(graph, page, owner);
    if (reason) return reason;
    if (nodes.length === 1 && canCreateSlot(graph, first)) return figString(first.name) ? null : "invalid";
    return nodes.every(node => node.parentId === first.parentId && !generatedFrameOwner(graph, node)) &&
      slotScope(graph, first.parentId).kind === "free" ? null : "invalid";
  }
  const owner = typeof id === "string" && graph.getNode(id);
  const reason = slotLayerError(graph, page, owner);
  if (reason) return reason;
  if (slotContentEdits.has(kind)) return slotContentError(graph, page, owner, intent);
  if (owner.type !== "COMPONENT" && owner.type !== "COMPONENT_SET") return "invalid";
  const current = owner.componentPropertyDefinitions.find(def => def.id === propertyId && def.type === "SLOT");
  if (!current || (kind === "slotUpdate" && !validSlotPatch(graph, owner, current, patch))) return "invalid";
  if (kind === "slotRemove" && owner.type === "COMPONENT_SET" && !buildSavedVariants(graph, owner.id)) return "invalid";
  return null;
}

function lockedVariant(variant) {
  return variant.locked || variant.internalOnly;
}

function variantError(graph, node, { kind, propertyId, name, value, previousValue, replacement }) {
  const editsVariant = kind === "variantValueSet";
  if (node.type !== (editsVariant ? "COMPONENT" : "COMPONENT_SET")) return "invalid";
  const set = editsVariant ? graph.getNode(node.parentId) : node;
  if (set?.type !== "COMPONENT_SET") return "invalid";
  const owned = getNodeEditCapability(graph, set.id);
  if (!owned.editable) return owned.reason;
  // Set edits reach every saved variant, including ones this file has not built yet.
  if (!editsVariant && !buildSavedVariants(graph, set.id)) return "invalid";
  for (const variant of getComponentSetVariants(graph, set.id)) {
    const capability = getNodeEditCapability(graph, variant.id);
    if (!capability.editable) return capability.reason;
    // propertyTargetError already checks the target of a single-member edit.
    if (!editsVariant && lockedVariant(variant)) return "invalid";
  }
  if (kind === "variantPropertyAdd")
    return trimmed(name) && trimmed(value) && !componentPropertyNameExists(graph, set, trimmed(name)) ? null : "invalid";
  const def = getVariantDefinitions(graph, set.id).find(item => item.id === propertyId);
  if (!def) return "invalid";
  if (kind === "variantPropertyRemove") return null;
  if (kind === "variantPropertyRename")
    return trimmed(name) && !componentPropertyNameExists(graph, set, trimmed(name), propertyId) ? null : "invalid";
  const next = trimmed(value);
  if (editsVariant) {
    if (!next) return "invalid";
    if (node.componentPropertyValues[def.name] === next) return null;
    const requested = { ...variantValues(graph, set.id, node), [def.name]: next };
    return findExactVariant(graph, set.id, requested) || unbuiltVariantWith(graph, set.id, requested) ? "invalid" : null;
  }
  const known = variantPropertyValues(graph, set.id, propertyId);
  if (kind === "variantValueAdd") return next && !known.includes(next) ? null : "invalid";
  if (kind === "variantValueRename")
    return known.includes(previousValue) && next && (next === previousValue || !known.includes(next)) ? null : "invalid";
  if (!known.includes(value)) return "invalid";
  const variants = getComponentSetVariants(graph, set.id);
  const affected = new Set(variants.filter(variant => variant.componentPropertyValues[def.name] === value));
  if (!affected.size) return null;
  if (replacement === value || !known.includes(replacement)) return "invalid";
  const combinations = variants.map(variant => {
    const values = variantValues(graph, set.id, variant);
    if (affected.has(variant)) values[def.name] = replacement;
    return { variant, key: JSON.stringify(values) };
  });
  return combinations.some(({ variant, key }) => affected.has(variant) &&
    combinations.some(other => other.variant !== variant && other.key === key)) ? "invalid" : null;
}

function variantProperty(graph, instance, propertyId) {
  return componentPropertyDefinitions(graph, instance)
    .find(item => item.id === propertyId && item.type === "VARIANT");
}

/** The variant an instance would switch to, built from the opened file if needed. */
export function switchedVariant(graph, { kind, id, propertyId, value }) {
  if (kind !== "instancePropertySet") return;
  const instance = graph.getNode(id);
  const def = instance?.type === "INSTANCE" && variantProperty(graph, instance, propertyId);
  if (!def) return;
  const main = instanceMainComponent(graph, instance);
  const target = findOrBuildVariant(graph, main.parentId,
    { ...variantValues(graph, main.parentId, main), [def.name]: value });
  if (target && canCreateInstance(graph, target.id, instance.parentId)) return target;
}

// Only swap values are component IDs. Text can literally contain the same string.
export function propertySwapId(graph, { kind, id, propertyId, value }) {
  if (kind !== "instancePropertySet" && kind !== "componentPropertyDefault" && kind !== "componentSwapBind") return;
  const node = graph.getNode(id);
  if (!node) return;
  const definitions = kind === "instancePropertySet"
    ? componentPropertyDefinitions(graph, node) : node.componentPropertyDefinitions;
  const def = definitions.find(item => item.id === propertyId && item.type === "INSTANCE_SWAP");
  if (!def) return;
  return kind === "componentSwapBind" ? resolveComponentPropertyValue(graph, def.defaultValue)?.id : value;
}

// A variant switch copies the layers below the member, including local locks.
// Read-only library locks belong to the definition, as in propertyTargetError.
function blockedSwapSource(graph, { node, field }) {
  if (field !== "INSTANCE_SWAP" || node.type !== "INSTANCE") return true;
  const boundary = graph.closest(node.id, layer => layer.type === "COMPONENT" || layer.internalOnly ||
    (layer.locked && getNodeEditCapability(graph, layer.id).editable));
  return boundary?.type !== "COMPONENT";
}

// Core can record the assignment even if one of the linked layers refuses the swap.
// Check every destination before offering a component or accepting the edit.
function swapParents(graph, page, owner, propertyId) {
  const instance = owner.type === "INSTANCE";
  const targets = instance ? findComponentPropertyTargets(graph, owner, propertyId)
    : componentPropertySources(graph, owner.id, propertyId);
  if (targets.some(({ field, node }) => field !== "INSTANCE_SWAP" || node.type !== "INSTANCE" ||
      propertyTargetError(graph, page, node, instance))) return [];
  const parents = new Set(targets.map(({ node }) => node.parentId));
  // A set assignment can be dormant until a variant switch. Check the enclosing
  // occurrence now and every loaded member that could later receive the swap.
  let set = owner;
  if (instance && !targets.length) {
    const main = instanceMainComponent(graph, owner);
    set = main?.parentId && graph.getNode(main.parentId);
    if (set?.type !== "COMPONENT_SET" || !set.componentPropertyDefinitions.some(def => def.id === propertyId) ||
        propertyTargetError(graph, page, owner, true)) return [];
    const sources = componentPropertySources(graph, set.id, propertyId);
    if (sources.some(source => blockedSwapSource(graph, source))) return [];
    parents.add(owner.id);
  }
  // An unbound default must still fit every component that can use it.
  if (owner.type === "COMPONENT") parents.add(owner.id);
  if (set.type === "COMPONENT_SET")
    for (const variant of getComponentSetVariants(graph, set.id)) parents.add(variant.id);
  return [...parents];
}

function allowedSwap(graph, parents, component) {
  return component?.type === "COMPONENT" && !component.internalOnly && parents.length > 0 &&
    parents.every(parent => canCreateInstance(graph, component.id, parent));
}

function propertyError(graph, page, intent) {
  const { kind, id, field = "VISIBLE", name, propertyId, value, exposed } = intent;
  const node = typeof id === "string" && graph.getNode(id);
  const targetError = propertyTargetError(graph, page, node,
    kind === "instancePropertySet" && propertySwapId(graph, intent) !== undefined);
  if (targetError) return targetError;
  if (kind === "componentPropertyExpose") {
    const owner = propertyExposureOwner(graph, node, field);
    if (!owner || typeof name !== "string" || !name.trim()) return "invalid";
    const capability = getNodeEditCapability(graph, owner.id);
    if (!capability.editable) return capability.reason;
    return componentPropertyNameExists(graph, owner, name.trim()) ? "invalid" : null;
  }
  if (kind === "instanceExposureSet") {
    if (node.type !== "INSTANCE" || typeof exposed !== "boolean") return "invalid";
    resolveFigComponent(graph, node.componentId);
    const issue = instanceExposureIssue(graph, node);
    return issue && (exposed || issue !== "nothing-to-expose") ? "invalid" : null;
  }
  if (variantEdits.has(kind)) return variantError(graph, node, intent);
  if (typeof propertyId !== "string") return "invalid";
  const visibility = kind === "componentVisibilityBind" || kind === "componentVisibilityUnbind";
  const text = kind === "componentTextBind" || kind === "componentTextUnbind";
  if (visibility || text || kind === "componentSwapBind" || kind === "componentSwapUnbind") {
    const binding = visibility ? "VISIBLE" : text ? "TEXT" : "INSTANCE_SWAP";
    const layer = typeof intent.layerId === "string" && graph.getNode(intent.layerId);
    if (!layer || propertyTargetError(graph, page, layer)) return "invalid";
    const context = componentAuthoringContext(graph, layer.id);
    if (context?.owner.id !== id || !context.fields.includes(binding)) return "invalid";
    const references = layer.componentPropertyReferences.filter(ref => ref.field === binding);
    const current = references.length === 1 && references[0].propertyId;
    if (text || visibility) {
      if (text && !canLinkText(layer)) return "invalid";
      const validProperty = id => {
        const def = node.componentPropertyDefinitions.find(item => item.id === id);
        if (text) return def?.type === "TEXT" && typeof def.defaultValue === "string";
        return def?.type === "BOOLEAN" && (def.defaultValue === "true" || def.defaultValue === "false");
      };
      if (!validProperty(propertyId)) return "invalid";
      if (kind === "componentTextUnbind" || kind === "componentVisibilityUnbind")
        return current === propertyId ? null : "invalid";
      const { fromPropertyId } = intent;
      if (fromPropertyId === undefined) return references.length ? "invalid" : null;
      return typeof fromPropertyId === "string" && current === fromPropertyId &&
        fromPropertyId !== propertyId && validProperty(fromPropertyId) ? null : "invalid";
    }
    if (node.type !== "COMPONENT_SET") return "invalid";
    if (kind === "componentSwapUnbind") {
      const def = node.componentPropertyDefinitions.find(item => item.id === propertyId);
      return current === propertyId && def?.type === "INSTANCE_SWAP" ? null : "invalid";
    }
    const { fromPropertyId } = intent;
    if (fromPropertyId === undefined) {
      if (!canExposeField(graph, layer, binding)) return "invalid";
    } else if (typeof fromPropertyId !== "string" || current !== fromPropertyId || propertyId === fromPropertyId ||
        !node.componentPropertyDefinitions.some(def => def.id === fromPropertyId && def.type === "INSTANCE_SWAP")) {
      return "invalid";
    }
    const target = propertySwapId(graph, intent);
    return target && allowedSwap(graph, [layer.parentId], graph.getNode(target)) ? null : "invalid";
  }
  if (kind === "componentPropertyDefault" || kind === "componentPropertyRename" || kind === "componentPropertyDelete") {
    if (node.type !== "COMPONENT" && node.type !== "COMPONENT_SET") return "invalid";
    const def = node.componentPropertyDefinitions.find(item => item.id === propertyId);
    if (!def) return "invalid";
    if (kind !== "componentPropertyDefault") {
      if (!propertyTypes.has(def.type) && def.type !== "INSTANCE_SWAP") return "invalid";
      if (kind === "componentPropertyDelete") return null;
      return typeof name === "string" && name.trim() &&
        !componentPropertyNameExists(graph, node, name.trim(), propertyId) ? null : "invalid";
    }
    if (def.type === "INSTANCE_SWAP")
      return typeof value === "string" && allowedSwap(graph, swapParents(graph, page, node, propertyId),
        graph.getNode(value)) ? null : "invalid";
    if (!propertyTypes.has(def.type) || typeof value !== "string" ||
        (def.type === "BOOLEAN" && value !== "true" && value !== "false")) return "invalid";
    for (const { node: source, field: sourceField } of componentPropertySources(graph, id, propertyId)) {
      if (sourceField === "TEXT" && source.type !== "TEXT") return "invalid";
      const capability = getNodeEditCapability(graph, source.id);
      if (!capability.editable) return capability.reason;
    }
    return null;
  }
  if (node.type !== "INSTANCE" || typeof value !== "string") return "invalid";
  if (node.parentId !== page) {
    const owner = graph.closest(node.parentId, layer => layer.type === "INSTANCE");
    if (!owner) return "invalid";
    resolveFigComponent(graph, owner.componentId);
    if (!exposedInstances(graph, owner).includes(node)) return "invalid";
  }
  resolveFigComponent(graph, node.componentId);
  if (variantProperty(graph, node, propertyId))
    return switchedVariant(graph, intent) ? null : "invalid";
  const def = componentPropertyDefinitions(graph, node).find(item => item.id === propertyId);
  if (def?.type === "INSTANCE_SWAP") {
    const parents = swapParents(graph, page, node, propertyId);
    return parents.length && allowedSwap(graph, parents, resolveFigComponent(graph, value, parents)) ? null : "invalid";
  }
  return def && propertyTypes.has(def.type) && (def.type !== "BOOLEAN" || value === "true" || value === "false") ? null : "invalid";
}

function propertyTargetError(graph, page, node, swap = false) {
  if (!node || node.id === page || node.internalOnly || graph.pageOf(node.id) !== page) return "unknown-layer";
  const capability = getNodeEditCapability(graph, node.id);
  if (!capability.editable) return capability.reason;
  const blocked = graph.closest(node.id, layer => {
    if (layer.internalOnly) return true;
    if (!swap || !layer.locked) return layer.locked;
    // Library copies inherit definition locks. The swap belongs to the occurrence.
    const source = instanceLayerSource(graph, layer);
    return !source?.locked || getNodeEditCapability(graph, source.id).editable;
  });
  return blocked ? "invalid" : null;
}

// A default or override without replacement glyphs can erase an imported text path.
function canLinkText(layer) {
  return !layer.textPathData;
}

function canExposeField(graph, node, field) {
  if (field !== "INSTANCE_SWAP") return field === "VISIBLE" || field === "TEXT";
  return !node.componentPropertyReferences.some(ref => ref.field === field) &&
    allowedSwap(graph, [node.parentId], graph.getNode(node.componentId));
}

function propertyExposureOwner(graph, node, field) {
  const context = componentAuthoringContext(graph, node.id);
  if (context?.fields.includes(field) && canExposeField(graph, node, field)) return context.owner;
}

function layerPath(graph, layer, ownerId) {
  const path = [];
  graph.closest(layer.id, node => {
    if (node.id === ownerId) return true;
    path.unshift(node.name);
    return false;
  });
  return path.join(" / ");
}

function propertyValues(graph, page, kind, id, projected, definition, components) {
  const assignments = projected.componentPropertyAssignments;
  return (projected.componentPropertyDefinitions ?? [])
    .filter(def => propertyTypes.has(def.type) || (definition && def.type === "INSTANCE_SWAP"))
    .map(({ id: propertyId, name, defaultValue, type }) => {
      const manageable = definition &&
        !propertyError(graph, page, { kind: "componentPropertyDelete", id, propertyId });
      const management = definition && { canRename: manageable, canDelete: manageable };
      if (type === "INSTANCE_SWAP") {
        const owner = graph.getNode(id);
        const def = owner.componentPropertyDefinitions.find(item => item.id === propertyId);
        return { type, management, ...swapControl(graph, page, owner, def, manageable && projected.access === "edit", components) };
      }
      const assignment = assignments?.[propertyId];
      const value = assignment ?? defaultValue;
      const candidate = type === "BOOLEAN" ? String(value !== "true") : value;
      return { id: propertyId, name, type, value, overridden: assignment !== undefined,
        disabled: !!propertyError(graph, page, { kind, id, propertyId, value: candidate }),
        ...(definition && { management }) };
    });
}

function variantControls(graph, page, node, definitions, access) {
  const set = node.type === "COMPONENT_SET";
  if (!set && node.type !== "INSTANCE") return;
  const axes = definitions.filter(def => def.type === "VARIANT");
  const disabled = access !== "edit" || !!propertyTargetError(graph, page, node);
  if (set) {
    const members = getComponentSetVariants(graph, node.id);
    const protectedSet = members.some(member => !getNodeEditCapability(graph, member.id).editable);
    return { axes, disabled: disabled || protectedSet, lockedMembers: members.filter(lockedVariant).map(member => member.id) };
  }
  if (!axes.length) return;
  const main = instanceMainComponent(graph, node);
  if (!main?.parentId) return;
  // Use saved values to rule out sparse combinations before resolving any nested targets.
  const current = variantValues(graph, main.parentId, main);
  const candidates = [
    ...getComponentSetVariants(graph, main.parentId).map(child => child.componentPropertyValues),
    ...savedVariantValues(graph, main.parentId).filter(item => !item.built).map(item => item.values),
  ];
  return { disabled, axes: axes.map(axis => {
    const others = axes.filter(other => other.id !== axis.id);
    const available = new Set(candidates.filter(values =>
      others.every(({ name }) => values[name] === current[name])).map(values => values[axis.name]));
    // A matching variant can itself contain an enclosing component. Core rejects that swap.
    if (node.parentId !== page && !disabled) {
      for (const value of available) {
        const intent = { kind: "instancePropertySet", id: node.id, propertyId: axis.id, value };
        if (!switchedVariant(graph, intent)) available.delete(value);
      }
    }
    return { ...axis, value: current[axis.name], available: [...available] };
  }) };
}

function swapControl(graph, page, owner, def, editable, components) {
  const assigned = owner.type === "INSTANCE" ? owner.componentPropertyAssignments[def.id] : undefined;
  const raw = assigned ?? def.defaultValue;
  const current = resolveComponentPropertyValue(graph, raw);
  const value = current?.id ?? raw;
  const parents = swapParents(graph, page, owner, def.id);
  const options = components().filter(component => allowedSwap(graph, parents, component)).map(component => {
    const parent = graph.getNode(component.parentId);
    const label = parent?.type === "COMPONENT_SET" ? parent.name + " / " + component.name : component.name;
    return { id: component.id, label, preferred: isPreferredComponent(component, def.preferredValues) };
  });
  if (owner.type === "INSTANCE" && parents.length) {
    for (const choice of pendingSwapChoices(graph, parents))
      options.push({ id: choice.id, label: choice.name || choice.id, preferred: isPreferredComponent(choice, def.preferredValues) });
  }
  if (!options.some(option => option.id === value))
    options.push({ id: value, label: current?.name ?? value, disabled: true });
  return { id: def.id, name: def.name, value, options, overridden: assigned !== undefined,
    disabled: !editable || !options.some(option => option.id !== value) };
}

function swapControls(graph, page, instance, access, components) {
  return componentPropertyDefinitions(graph, instance).filter(def => def.type === "INSTANCE_SWAP")
    .map(def => swapControl(graph, page, instance, def, access === "edit", components));
}

function slotOptions(graph, instance) {
  // Only offer loaded components. Unresolved preferred keys stay on the definition.
  return [...graph.getAllNodes()].filter(item => item.type === "COMPONENT" && !item.internalOnly &&
    (!instance || canCreateInstance(graph, item.id, instance.id)))
    .map(({ id, name, componentKey, sourceLibraryKey }) => ({
      id, name, value: componentKey || id, keys: [id, componentKey, sourceLibraryKey].filter(Boolean),
    }));
}

function instanceSlotControls(graph, page, node, projected) {
  if (node.parentId !== page) return;
  const slots = projected.componentPropertyDefinitions.filter(def => def.type === "SLOT");
  if (!slots.length) return;
  const frames = instanceSlotFrames(graph, node);
  const definitions = slots.flatMap(def => {
    const frame = frames.find(layer => slotPropertyId(layer) === def.id);
    if (!frame) return [];
    const content = graph.getChildren(frame.id);
    return [{
      ...def, modified: ownsSlotContent(graph, frame), count: content.length,
      violations: slotLimitViolations(graph, def, content),
      disabled: !!instanceSlotError(graph, page, node, frame),
    }];
  });
  if (definitions.length) return {
    owner: node.id, instance: true, disabled: projected.access !== "edit", definitions, options: slotOptions(graph, node),
  };
}

function slotControls(graph, page, node, projected, layers) {
  // Wrapping siblings selects the new frame. Keep its slot editable there.
  const frame = node.type === "FRAME";
  const owner = frame ? slotOwner(graph, node) : node;
  if (!owner) return;
  const definitions = frame ? owner.componentPropertyDefinitions
    .filter(def => def.type === "SLOT" && def.id === slotPropertyId(node))
    .map(({ id, name, description, preferredValues, slotSettings }) =>
      ({ id, name, description, preferredValues: preferredValues ?? [], slotSettings })) :
    projected.componentPropertyDefinitions.filter(def => def.type === "SLOT");
  const sources = layers.flatMap(layer => {
    if (slotPropertyId(layer) || slotOwner(graph, layer)?.id !== owner.id ||
        slotError(graph, page, { kind: "slotCreate", id: layer.id })) return [];
    return [{ id: layer.id, parentId: layer.parentId, name: layerPath(graph, layer, owner.id) }];
  });
  if (!sources.length && !definitions.length) return;
  const disabled = projected.access !== "edit" || !!slotLayerError(graph, page, node);
  const options = definitions.length ? slotOptions(graph) : [];
  return { owner: owner.id, disabled, definitions, names: slotNames(graph, owner), sources, options };
}

// Multiple layers can take the same name when linked to a property.
function distinctLayerNames(linked = []) {
  const distinct = new Set(linked.map(layer => layer.name));
  return distinct.size === linked.length ? linked :
    linked.map(({ id, name }, index) => ({ id, name: `${index + 1}. ${name}` }));
}

export function projectPropertyControls(graph, page, node, projected) {
  if (!node) return;
  const { id, type } = node;
  const instance = type === "INSTANCE";
  const definition = type === "COMPONENT" || type === "COMPONENT_SET";
  const kind = instance ? "instancePropertySet" : "componentPropertyDefault";
  let components;
  const loadedComponents = () => components ??= [...graph.getAllNodes()].filter(node => node.type === "COMPONENT");
  const properties = propertyValues(graph, page, kind, id, projected, definition, loadedComponents);
  const variants = variantControls(graph, page, node, projected.componentPropertyDefinitions, projected.access);
  const nestedInstances = (definition ? exposableInstances(graph, id) : []).map(nested => {
    const exposed = nested.isExposedInstance;
    const disabled = !!propertyError(graph, page, { kind: "instanceExposureSet", id: nested.id, exposed: !exposed });
    return { id: nested.id, name: layerPath(graph, nested, id), exposed, disabled,
      empty: disabled && !exposed && instanceExposureIssue(graph, nested) === "nothing-to-expose" };
  });
  const swaps = instance && node.parentId === page ? swapControls(graph, page, node, projected.access, loadedComponents) : [];
  const exposedGroups = (instance ? projected.exposedInstances ?? [] : []).map(nested => {
    const occurrence = graph.getNode(nested.id);
    return {
      id: nested.id, name: layerPath(graph, occurrence, id),
      properties: propertyValues(graph, page, kind, nested.id, nested),
      swaps: swapControls(graph, page, occurrence, projected.access, loadedComponents),
      variants: variantControls(graph, page, occurrence, nested.componentPropertyDefinitions, projected.access),
    };
  }).filter(group => group.properties.length || group.swaps.length || group.variants);
  const layers = definition ? componentBindingNodes(graph, id) : [node];
  const slots = instance ? instanceSlotControls(graph, page, node, projected) :
    (definition || type === "FRAME") && slotControls(graph, page, node, projected, layers);
  const detachable = { VISIBLE: new Map(), TEXT: new Map(), INSTANCE_SWAP: new Map() };
  const sources = layers.flatMap(source => {
    const context = componentAuthoringContext(graph, source.id);
    const owner = context?.owner;
    if (!owner || (definition && owner.id !== id) || propertyTargetError(graph, page, source) ||
        !getNodeEditCapability(graph, owner.id).editable) return [];
    if (definition && projected.access === "edit") {
      for (const field of context.fields) {
        if (!detachable[field] || (field === "TEXT" && !canLinkText(source))) continue;
        const references = source.componentPropertyReferences.filter(ref => ref.field === field);
        if (references.length !== 1) continue;
        const { propertyId } = references[0];
        const bindings = detachable[field];
        if (!bindings.has(propertyId)) bindings.set(propertyId, []);
        bindings.get(propertyId).push({ id: source.id, name: layerPath(graph, source, id) });
      }
    }
    const fields = context.fields.filter(field => canExposeField(graph, source, field) &&
      !source.componentPropertyReferences.some(ref => ref.field === field));
    if (!fields.length) return [];
    return [{ id: source.id, name: layerPath(graph, source, owner.id), fields }];
  });
  if (definition && projected.access === "edit") {
    const visibilitySources = sources.filter(source => source.fields.includes("VISIBLE"));
    const textSources = sources.filter(source => source.fields.includes("TEXT") && canLinkText(graph.getNode(source.id)));
    for (const property of properties) {
      if (property.type === "TEXT" && typeof property.value === "string") {
        property.linkable = textSources;
        property.detachable = distinctLayerNames(detachable.TEXT.get(property.id));
      }
      if (property.type === "BOOLEAN" && (property.value === "true" || property.value === "false")) {
        property.linkable = visibilitySources;
        property.detachable = detachable.VISIBLE.get(property.id) ?? [];
      }
      if (type !== "COMPONENT_SET" || property.type !== "INSTANCE_SWAP") continue;
      property.detachable = distinctLayerNames(detachable.INSTANCE_SWAP.get(property.id));
      for (const layer of property.detachable) {
        // A default can be safe in one variant and circular in another.
        const options = properties.filter(option => option.type === "INSTANCE_SWAP" &&
          (option.id === property.id || !propertyError(graph, page, {
            kind: "componentSwapBind", id, layerId: layer.id, fromPropertyId: property.id, propertyId: option.id,
          })));
        if (options.length > 1) layer.bindingOptions = options.map(({ id, name }) => ({ id, name }));
      }
      property.linkable = sources.filter(source => source.fields.includes("INSTANCE_SWAP") &&
        !propertyError(graph, page, { kind: "componentSwapBind", id, propertyId: property.id, layerId: source.id }));
    }
  }
  if (slots || variants || swaps.length || properties.length || sources.length || nestedInstances.length || exposedGroups.length)
    return { id, kind, properties, sources, nestedInstances, exposedGroups, variants, slots, swaps };
}

export function componentError(graph, page, intent, selection) {
  const { kind, id, componentId, x, y } = intent;
  if (slotEdits.has(kind)) return slotError(graph, page, intent, selection);
  if (propertyEdits.has(kind)) return propertyError(graph, page, intent);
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
  if (intent.kind === "componentPropertyDefault")
    return graph.getNode(intent.id).componentPropertyDefinitions.find(def => def.id === intent.propertyId)?.defaultValue === intent.value;
  if (intent.kind === "componentPropertyRename")
    return graph.getNode(intent.id).componentPropertyDefinitions.find(def => def.id === intent.propertyId)?.name === intent.name.trim();
  if (intent.kind === "instancePropertySet") {
    const node = graph.getNode(intent.id);
    return variantProperty(graph, node, intent.propertyId)
      ? switchedVariant(graph, intent)?.id === node.componentId
      : node.componentPropertyAssignments[intent.propertyId] === intent.value;
  }
  if (intent.kind === "variantPropertyRename")
    return getVariantDefinitions(graph, intent.id).find(def => def.id === intent.propertyId).name === intent.name.trim();
  if (intent.kind === "variantValueRename") return intent.previousValue === intent.value.trim();
  if (intent.kind === "variantValueSet") {
    const node = graph.getNode(intent.id);
    const def = getVariantDefinitions(graph, node.parentId).find(def => def.id === intent.propertyId);
    return node.componentPropertyValues[def.name] === intent.value.trim();
  }
  if (intent.kind === "instanceExposureSet")
    return graph.getNode(intent.id).isExposedInstance === intent.exposed;
  return intent.kind === "instanceSwap" && graph.getNode(intent.id).componentId === intent.componentId;
}

function bindSwapLayer(editor, { layerId, propertyId, fromPropertyId }) {
  // Moving an existing binding preserves Core's per-path swaps, including
  // when the destination already has a dormant assignment.
  if (fromPropertyId !== undefined) {
    editor.bindComponentProperty(layerId, "INSTANCE_SWAP", propertyId);
    return;
  }
  const { graph } = editor;
  const { component } = componentAuthoringContext(graph, layerId);
  editor.recordEdit({ label: "Link component property", selection: "keep" }, () => {
    editor.bindComponentProperty(layerId, "INSTANCE_SWAP", propertyId);
    // Sync keeps swaps by layer path. An earlier assignment has no entry for this new path.
    for (const instance of graph.getInstances(component.id)) {
      const value = instance.componentPropertyAssignments[propertyId];
      if (value === undefined) continue;
      const target = resolveComponentPropertyValue(graph, value);
      const copy = findComponentPropertyTargets(graph, instance, propertyId)
        .find(item => item.source.id === layerId)?.node;
      if (target && copy) graph.swapInstanceComponent(copy.id, target.id);
    }
  });
}

export function editComponent(editor, page, intent) {
  const { kind, id, componentId, x, y } = intent;
  if (slotContentEdits.has(kind)) {
    const frame = instanceSlotFrame(editor.graph, editor.graph.getNode(id), intent.propertyId);
    if (kind === "slotAddInstance") return editor.addInstanceToSlot(frame.id, componentId);
    if (kind === "slotClear") editor.clearSlot(frame.id);
    else editor.resetSlot(frame.id);
    return;
  }
  switch (kind) {
    case "slotCreate": {
      const targets = slotTargets(intent, [...editor.state.selectedIds]);
      if (targets.length === 1 && canCreateSlot(editor.graph, editor.graph.getNode(targets[0])))
        return { propertyId: editor.convertToSlot(targets[0]) };
      editor.select(targets);
      const propertyId = editor.createSlot();
      return { propertyId, created: [...editor.state.selectedIds][0] };
    }
    case "slotUpdate":
      editor.updateSlot(id, intent.propertyId, slotPatch(intent.patch));
      break;
    case "slotRemove":
      editor.removeSlot(id, intent.propertyId);
      break;
    case "componentPropertyExpose":
      return editor.exposeComponentProperty(id, intent.field ?? "VISIBLE", intent.name);
    case "componentSwapBind":
      bindSwapLayer(editor, intent);
      break;
    case "componentSwapUnbind":
      editor.bindComponentProperty(intent.layerId, "INSTANCE_SWAP", null);
      break;
    case "componentTextBind":
      editor.bindComponentProperty(intent.layerId, "TEXT", intent.propertyId);
      break;
    case "componentTextUnbind":
      editor.bindComponentProperty(intent.layerId, "TEXT", null);
      break;
    case "componentVisibilityBind":
      editor.bindComponentProperty(intent.layerId, "VISIBLE", intent.propertyId);
      break;
    case "componentVisibilityUnbind":
      editor.bindComponentProperty(intent.layerId, "VISIBLE", null);
      break;
    case "componentPropertyDefault":
      editor.setComponentPropertyDefault(id, intent.propertyId, intent.value);
      break;
    case "componentPropertyRename":
      editor.renameComponentProperty(id, intent.propertyId, intent.name);
      break;
    case "componentPropertyDelete":
      editor.deleteComponentProperty(id, intent.propertyId);
      break;
    case "instancePropertySet":
      editor.setInstanceComponentProperty(id, intent.propertyId, intent.value);
      break;
    case "variantPropertyAdd":
      return editor.addPropertyDefinition(id, intent.name, "VARIANT", intent.value.trim());
    case "variantPropertyRename":
      editor.renamePropertyDefinition(id, intent.propertyId, intent.name);
      break;
    case "variantPropertyRemove":
      editor.removePropertyDefinition(id, intent.propertyId);
      break;
    case "variantValueAdd":
      editor.addVariantValue(id, intent.propertyId, intent.value);
      break;
    case "variantValueRename":
      editor.renameVariantValue(id, intent.propertyId, intent.previousValue, intent.value);
      break;
    case "variantValueRemove":
      editor.removeVariantValue(id, intent.propertyId, intent.value, intent.replacement);
      break;
    case "variantValueSet":
      editor.setVariantPropertyValue(id, intent.propertyId, intent.value);
      break;
    case "instanceExposureSet":
      editor.setInstanceExposed(id, intent.exposed);
      break;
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

export function remapComponent(intent, ids, graph) {
  const next = { ...intent };
  for (const field of ["id", "componentId", "propertyId", "fromPropertyId", "layerId"]) {
    const id = next[field];
    if (ids.has(id)) next[field] = ids.get(id);
    else if (field === "id" && typeof id === "string") {
      const address = parseInstanceLayerId(id);
      if (address) next.id = instanceLayerId(ids.get(address.owner) ?? address.owner,
        address.path.map(layer => ids.get(layer) ?? layer));
    }
  }
  if (next.ids) next.ids = next.ids.map(id => ids.get(id) ?? id);
  if (ids.has(next.value) && propertySwapId(graph, next))
    next.value = ids.get(next.value);
  if (next.kind === "slotUpdate" && next.patch.preferredValues)
    next.patch = { ...next.patch, preferredValues: next.patch.preferredValues.map(id => ids.get(id) ?? id) };
  return next;
}
