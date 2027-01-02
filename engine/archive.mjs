// Core owns the original archive, page checkpoints, occurrence IDs and patch journal.
// Keep that graph alive through saves and lazy loads. Never rebuild it from view rows.
import { faceStyleKey } from "@open-pencil/scene-graph/font-style";
import { shapedAdvancesSync } from "../node_modules/@open-pencil/core/dist/text/font/glyphs.js";
import { isTransformed } from "@open-pencil/scene-graph/coordinate";
import { canCreateInstance } from "@open-pencil/scene-graph/instances";
import { getPageColor } from "@open-pencil/core/figma-api";
import { libraryIdentityForComponent } from "@open-pencil/core/library";
import { figFormat } from "@open-pencil/core/io";
import {
  documentThumbnailSubject, isFigPagePending, madeDuplicateResourcesLocal, parseFigFile,
  pendingFigPageOfNode, populateFigPage, stopFigReaderWorker,
} from "@open-pencil/core/io/formats/fig";
// Pin-specific access until Fig exposes directory completeness and Core distinguishes
// imported kept masters from instances derived from an edited component.
import { readZipCentralDirectory, isZipEntryInPlace } from "../node_modules/@open-pencil/fig/src/zip/directory.ts";
import { scanMessage } from "../node_modules/@open-pencil/fig/src/record-patch/scan.ts";
import { normalizeComponentPropertyRecords } from "../node_modules/@open-pencil/fig/src/document/property-records.ts";
import { assignmentValue } from "../node_modules/@open-pencil/fig/src/instance-overrides/bindings/properties.ts";
import { createOccurrenceInterpreter } from "../node_modules/@open-pencil/fig/src/instance-overrides/interpret.ts";
import { readOverrideKey } from "../node_modules/@open-pencil/fig/src/instance-overrides/source-index.ts";
import { forEachOverrideRecord } from "../node_modules/@open-pencil/fig/src/instance-overrides/types.ts";
import { recordOwner } from "../node_modules/@open-pencil/core/dist/io/formats/fig/export/patch/owner.js";
import { archiveRecords } from "../node_modules/@open-pencil/core/dist/io/formats/fig/export/patch/archived.js";
import { guidToString } from "@open-pencil/kiwi/fig/guid";
import { figArchive, registerFigArchive } from "../node_modules/@open-pencil/core/dist/kiwi/fig/session/archive/access.js";
import { archiveBaseline, archiveChanges } from "../node_modules/@open-pencil/core/dist/kiwi/fig/session/archive/changes.js";
import { loadReaderVariant } from "../node_modules/@open-pencil/core/dist/kiwi/fig/session/document-state.js";
import { readerSessionOptions } from "../node_modules/@open-pencil/core/dist/kiwi/fig/session/options.js";
import { figArchiveComponentUsePages, figWriteSchema, parseFigBuffer, patchFigArchive, readStreamBytes, zipStream, readZipDirectory, zipEntryContents } from "@open-pencil/fig";
import { loadFigDataCompressor, parseFigKiwiChunks } from "@open-pencil/kiwi/fig/container";
import { ByteBuffer, compileSchema } from "@open-pencil/kiwi/schema-runtime";
import { OPEN_PENCIL_PLUGIN_DATA, OPEN_PENCIL_PLUGIN_ID, withPluginData } from "@open-pencil/scene-graph/plugin-data";
import { isEqual } from "es-toolkit/predicate";
import { restoreFigGrids, saveFigGrids } from "./fig-grid.mjs";

const MiB = 1024 * 1024;
const componentReaders = new WeakMap();

export function resolveFigComponent(graph, id, swapParents) {
  return graph.getNode(id) ?? componentReaders.get(graph)?.resolve(id, swapParents);
}

export function pendingSwapChoices(graph, parents) {
  return componentReaders.get(graph)?.choices(parents) ?? [];
}

// Use the same dependency closure as FIG export, while the original definitions
// still own the saved placements. A raw Core reader may have no archive adapter.
export function pendingComponentPages(graph, definitions) {
  const pending = graph.getPages().filter(page => isFigPagePending(graph, page.id));
  if (!pending.length) return [];
  const reader = componentReaders.get(graph);
  if (!reader) return pending;
  const records = archiveRecords(graph);
  if (!records) return pending;
  const components = [];
  const layers = new Set(definitions);
  for (const node of layers) {
    if (node.type === "COMPONENT") {
      const guid = records.byNode.get(node.id);
      if (guid) components.push(guid);
    }
    for (const child of graph.getChildren(node.id)) layers.add(child);
  }
  const pages = new Set(reader.componentPages(components));
  return pending.filter(page => pages.has(records.byNode.get(page.id)));
}

// Core copies the protected definition's lock onto placed library instances
// when reading FIG. Only an instance's own lock should block local edits.
function placementLocks(bytes) {
  const { nodeChanges } = parseFigBuffer(bytes.buffer, undefined, {
    NodeChange: ["guid", "type", "phase", "locked", "symbolData", "guidPath", "overrideKey"],
    SymbolData: ["symbolID", "symbolOverrides"], Message: ["nodeChanges"],
  });
  const keys = new Map();
  for (const record of nodeChanges) {
    if (record.type !== "SYMBOL" || !record.guid || record.phase === "REMOVED") continue;
    const key = readOverrideKey(record.overrideKey);
    if (key) keys.set(guidToString(record.guid), guidToString(key));
  }
  const noLocks = [];
  const placements = new Map();
  for (const record of nodeChanges) {
    if (record.type !== "INSTANCE" || !record.guid || record.locked || record.phase === "REMOVED") continue;
    // Deferred creation precedes Core's recordPropertyClaims. A root lock
    // can address the original or swapped component by GUID or override key.
    const source = record.symbolData?.symbolID;
    const sourceId = source && guidToString(source);
    let targets;
    for (const entry of record.symbolData?.symbolOverrides ?? []) {
      const path = entry.guidPath?.guids;
      if (!entry.locked || path?.length !== 1) continue;
      targets ??= [];
      targets.push(guidToString(path[0]));
    }
    if (targets?.includes(sourceId) || targets?.includes(keys.get(sourceId))) continue;
    placements.set(guidToString(record.guid), targets ?? noLocks);
  }
  return placements;
}

function restoreImportedFields(graph, bytes) {
  const stopGrids = restoreFigGrids(graph, bytes);
  let placements;
  function restore(node) {
    if (node.type !== "INSTANCE" || !node.locked || node.instanceOverrides.self.has("locked")) return;
    // Frame locks restrict edits through the ancestor chain. Keep them
    // separate from the placement's own lock and stop at definition boundaries.
    const page = graph.closest(node.parentId, parent => parent.type !== "FRAME" || parent.internalOnly);
    const component = graph.getNode(node.componentId);
    if (page?.type !== "CANVAS" || page.internalOnly || !component?.locked ||
        !libraryIdentityForComponent(graph, node.componentId)) return;
    placements ??= placementLocks(bytes);
    const targets = placements.get(node.source.id || node.id);
    if (targets && !targets.includes(component.source.id || component.id) && !targets.includes(component.overrideKey))
      node.locked = false;
  }
  for (const node of graph.getAllNodes()) restore(node);
  const stopLocks = graph.observeNodeChanges({
    before() {},
    created(node) {
      if (graph.isApplyingImportedState) restore(node);
    },
  });
  return () => {
    stopLocks();
    stopGrids();
  };
}

// Keep only symbol dependencies after scanning. The picker must not import
// the page or materialize every candidate just to check for cycles.
function componentIndex(bytes) {
  const { nodeChanges } = parseFigBuffer(bytes.buffer, undefined, {
    NodeChange: ["type", "guid", "phase", "parentIndex", "name", "internalOnly", "componentKey", "sourceLibraryKey",
      "symbolData", "overriddenSymbolID", "overrideKey", "guidPath", "componentPropAssignments",
      "parameterConsumptionMap", "componentPropDefs"],
    SymbolData: ["symbolID", "symbolOverrides"],
    ComponentPropAssignment: ["defID", "value", "varValue"],
    ComponentPropValue: ["guidValue", "slotContentIdValue"],
  });
  const parents = new Map();
  const definitions = new Map();
  let interpreter;
  const choices = [];
  for (const record of nodeChanges) {
    if (record.phase === "REMOVED" || !record.guid) continue;
    const id = guidToString(record.guid);
    const parentId = record.parentIndex?.guid && guidToString(record.parentIndex.guid);
    if (parentId) parents.set(id, parentId);
    if (record.type !== "SYMBOL") continue;
    definitions.set(id, []);
    if (!record.internalOnly && parentId) {
      const { name, componentKey, sourceLibraryKey } = record;
      choices.push({ id, parentId, name, componentKey, sourceLibraryKey });
    }
  }
  for (const record of nodeChanges) {
    if (record.phase === "REMOVED" || !record.guid || !["INSTANCE", "SYMBOL"].includes(record.type)) continue;
    let parent = parents.get(guidToString(record.guid));
    const seen = new Set();
    while (parent && !definitions.has(parent) && !seen.has(parent)) {
      seen.add(parent);
      parent = parents.get(parent);
    }
    const dependencies = definitions.get(parent);
    if (!dependencies) continue;
    if (record.type === "SYMBOL") {
      dependencies.push({ mainComponentId: guidToString(record.guid) });
    } else if (!record.symbolData?.symbolID) {
      // A missing main component leaves the cycle check unresolved.
      definitions.set(parent, null);
    } else if (!hasSwapOrSlot(record)) {
      dependencies.push({ mainComponentId: guidToString(record.symbolData.symbolID) });
    } else {
      // A saved assignment may be dormant on this variant. Follow only the
      // instances FIG actually expands, including content on its internal canvas.
      if (!interpreter) {
        for (const source of nodeChanges) forEachOverrideRecord(source, normalizeComponentPropertyRecords);
        interpreter = createOccurrenceInterpreter(nodeChanges);
      }
      try {
        // Match Core's handling of overrides whose target layer has been deleted.
        const occurrence = interpreter.instance(guidToString(record.guid), readerSessionOptions([]));
        dependencies.push(instanceLinks(occurrence));
      } catch {
        // Ambiguous paths are still fatal in the reader.
        definitions.set(parent, null);
      }
    }
  }
  return { definitions, choices };
}

function hasSwapOrSlot(record) {
  let assigned = false;
  forEachOverrideRecord(record, source => {
    if (source.overriddenSymbolID) assigned = true;
    for (const assignment of source.componentPropAssignments ?? []) {
      const value = assignmentValue(assignment);
      if (value?.guidValue || value?.slotContentIdValue) assigned = true;
    }
  });
  return assigned;
}

// Retain paths to nested instances, without retaining the decoded FIG records.
function instanceLinks({ sourceId, mainComponentId, slotContentId, children }) {
  const links = children.map(instanceLinks).filter(child => child.mainComponentId || child.children.length);
  return { sourceId, mainComponentId, slotContentId, children: links };
}

// Match FIG's reconcileOccurrenceStructure. A loaded main may have lost the
// layer that held an override. Assigned slot children belong to the instance.
function addInstanceLinks(graph, pending, link, liveParent) {
  if (liveParent && graph.getNode(link.sourceId)?.parentId !== liveParent) return;
  if (link.mainComponentId) pending.add(link.mainComponentId);
  if (!link.children?.length) return;
  let parent = liveParent && link.sourceId;
  if (link.mainComponentId) parent = graph.getNode(link.mainComponentId)?.id;
  if (link.slotContentId) parent = undefined;
  for (const child of link.children) addInstanceLinks(graph, pending, child, parent);
}

// Follow saved links only as far as the loaded graph. Core checks the live
// definition (including edits) against every enclosing instance and variant.
function canPlacePending(graph, { definitions }, id, parents) {
  const pending = new Set([id]);
  for (const target of pending) {
    if (graph.getNode(target)) {
      if (!parents.every(parent => canCreateInstance(graph, target, parent))) return false;
      continue;
    }
    const dependencies = definitions.get(target);
    if (!dependencies) return false;
    for (const dependency of dependencies) addInstanceLinks(graph, pending, dependency);
  }
  return true;
}

async function inflatedSize(bytes, limit, signal) {
  const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
  let total = 0;
  try {
    for (;;) {
      signal?.throwIfAborted();
      const { done, value } = await reader.read();
      if (done) return total;
      total += value.length;
      if (total > limit) throw Error("FIG expansion budget exceeded");
    }
  } finally {
    await reader.cancel();
  }
}

// Read the Zstandard frame content size without asking the decoder to allocate it.
// The pinned writer emits a single frame with a known size.
function frameSize(chunk) {
  const view = new DataView(chunk.buffer, chunk.byteOffset, chunk.byteLength);
  if (view.getUint32(0, true) !== 0xfd2fb528) return null;
  const flags = view.getUint8(4);
  const single = Boolean(flags & 32);
  const offset = 5 + (single ? 0 : 1) + [0, 1, 2, 4][flags & 3];
  if (!single && flags < 64) throw Error("Missing FIG frame size");
  const width = [1, 2, 4, 8][flags >> 6];
  const size = width === 1 ? view.getUint8(offset)
    : width === 2 ? view.getUint16(offset, true) + 256
    : width === 4 ? view.getUint32(offset, true) : Number(view.getBigUint64(offset, true));
  // Some decoders also expand concatenated frames. Walk the block headers to
  // prove that the size above covers the entire chunk, including any checksum.
  let pos = offset + width;
  for (;;) {
    const header = view.getUint16(pos, true) | (view.getUint8(pos + 2) << 16);
    const type = (header >> 1) & 3;
    if (type === 3) throw Error("Invalid FIG frame block");
    pos += 3 + (type === 1 ? 1 : header >>> 3);
    if (header & 1) break;
  }
  if (pos + (flags & 4) !== chunk.length) throw Error("Invalid FIG frame boundary");
  return size;
}

// Bound declared ZIP and Kiwi expansion separately from graph/materialization costs.
export async function preflight(bytes, budget, signal) {
  const spend = (size) => {
    budget -= size;
    if (budget < 0) throw Error("FIG expansion budget exceeded");
  };
  let metadata;
  let canvas = bytes;
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
    const directory = readZipCentralDirectory(bytes);
    const entries = directory?.entries;
    if (!entries?.length) throw Error("Incomplete FIG directory");
    if (!directory.complete || entries.some(entry => !isZipEntryInPlace(bytes, entry)))
      throw Error("Inconsistent FIG directory");
    const names = new Set();
    let fallback;
    for (const entry of entries) {
      if (names.has(entry.name)) throw Error("Duplicate FIG archive entry");
      names.add(entry.name);
      // Match Core's legacy fallback when neither canonical canvas name exists.
      if (!/\.(png|jpg|json)$/i.test(entry.name) && (!fallback || entry.size > fallback.size))
        fallback = entry;
      if (entry.method === 0 && entry.size !== entry.compressedSize) throw Error("Invalid stored size");
      spend(entry.size);
    }
    const entry = entries.find(e => e.name === "canvas.fig") ?? entries.find(e => e.name === "canvas") ?? fallback;
    if (!entry) throw Error("Missing FIG canvas");
    canvas = zipEntryContents(bytes, entry);
    const meta = entries.find(e => e.name === "meta.json");
    if (meta) metadata = JSON.parse(new TextDecoder().decode(zipEntryContents(bytes, meta)));
  }
  const chunks = parseFigKiwiChunks(canvas);
  if (!chunks || chunks.reduce((n, part) => n + 4 + part.length, 12) !== canvas.length)
    throw Error("Invalid FIG chunks");
  const [schema, data] = chunks;
  spend(await inflatedSize(schema, Math.min(budget, 8 * MiB), signal));
  spend(frameSize(data) ?? await inflatedSize(data, budget, signal));
  return { metadata, schema };
}

// Records an edit rewrites on pages loaded after the first edit. Follow
// Core's addComponentInstances through nested uses. Only the outer owner
// has a record, even when a nested instance is the direct user.
function lateOwners(graph, late) {
  const pending = [...archiveChanges(graph).touched];
  const visited = new Set();
  const owners = new Set(pending.map(id => recordOwner(graph, id)).filter(id => late.has(id)));
  while (pending.length) {
    const id = pending.pop();
    const component = graph.closest(id, node => node.type === "COMPONENT");
    if (!component || visited.has(component.id)) continue;
    visited.add(component.id);
    for (const user of graph.instanceIndex.get(component.id) ?? []) {
      const owner = recordOwner(graph, user);
      if (!owner) continue;
      if (late.has(owner)) owners.add(owner);
      pending.push(owner);
    }
  }
  return owners;
}

// Core replaces the whole record of an edited late layer and drops the
// fields it does not model. Late instances also reflect component edits
// already. Read the original layers with a temporary reader so Core can
// diff fields and overrides without hiding legitimate derived changes.
// Core can also rewrite untouched layers, such as siblings that need new
// positions. `written` holds the whole records of its last draft.
async function restoreBaselines(graph, original, written = []) {
  const baseline = archiveBaseline(graph);
  const late = baseline?.loadedAfterEdits;
  if (!late?.size) return false;
  const count = late.size;
  // Imported kept masters are their own baseline.
  for (const page of graph.getPages(true)) {
    if (!page.internalOnly) continue;
    for (const node of graph.getChildren(page.id)) {
      if (node.deletedFrom.length && (node.type === "COMPONENT" || node.type === "COMPONENT_SET"))
        late.delete(node.id);
    }
  }
  const owners = lateOwners(graph, late);
  for (const id of written) if (late.has(id)) owners.add(id);
  if (owners.size) {
    const source = await parseFigFile(original, { populate: "first-page" });
    const stopRestore = restoreImportedFields(source, original);
    try {
      const snapshots = new Map();
      for (const id of owners) {
        if (!source.getNode(id)) {
          // The user may have moved the instance since it was loaded.
          const page = await pendingFigPageOfNode(source, id);
          if (page) populateFigPage(source, page);
        }
        if (!source.getNode(id)) {
          // Slot content has its record on the internal canvas, but only
          // the page that shows it builds the layer.
          const shown = graph.closest(id, node => node.type === "CANVAS");
          if (shown) populateFigPage(source, shown.id);
        }
        if (!source.getNode(id)) {
          // Core can still save the whole record.
          owners.delete(id);
          continue;
        }
        const instance = source.getNode(id).type === "INSTANCE";
        const pending = [id];
        while (pending.length) {
          const key = pending.pop();
          const node = source.getNode(key);
          if (!node) throw Error("Missing original FIG layer " + key);
          snapshots.set(key, structuredClone(node));
          // Ordinary children have records and baselines of their own.
          for (const child of node.childIds)
            if (instance || recordOwner(source, child) === id) pending.push(child);
        }
      }
      for (const [id, node] of snapshots) baseline.before.set(id, node);
      for (const id of owners) late.delete(id);
    } finally {
      stopRestore();
      stopFigReaderWorker(source);
    }
  }
  return late.size !== count;
}

function previewBackground(graph) {
  const id = documentThumbnailSubject(graph)?.pageId;
  return getPageColor(id ? graph.getNode(id) : undefined);
}

export async function writeExportSettingsFig(graph, write = () => figFormat.writeDocument(graph)) {
  const result = await write();
  const pages = graph.getPages();
  const edited = page => page.source.editedFields.includes("exportSettings");
  if (!pages.some(page => page.exportSettings.length || edited(page))) return result;
  const bytes = result.data;
  const buffer = bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength
    ? bytes.buffer : bytes.slice().buffer;
  let manifest = [];
  const { nodeChanges, thumbnailPNG, metaJSON } = parseFigBuffer(buffer, value => { manifest = value; },
    { NodeChange: ["guid", "type", "exportSettings", "pluginData"], Message: ["nodeChanges"] });
  const saved = manifest.filter(page => !page.internalOnly);
  const records = new Map(nodeChanges.filter(record => record.type === "CANVAS" && record.guid)
    .map(record => [guidToString(record.guid), record]));
  const fields = pages.flatMap((page, index) => {
    if (!page.exportSettings.length && !edited(page)) return [];
    const entry = page.source.id ? saved.find(value => value.sourceId === page.source.id) : saved[index];
    const record = records.get(entry?.sourceId);
    if (!record || (!page.source.id && (saved.length !== pages.length || entry.name !== page.name)))
      throw Error("Could not locate the page's FIG export settings");
    // The pinned writer omits export settings on CANVAS records. Patch only
    // these fields, keeping the rest of the record and unrelated plugin keys.
    const imported = !edited(page) && page.source.fig.rawNodeFields.exportSettings;
    const prior = record.pluginData ?? [];
    const pluginData = withPluginData(prior.map(({ pluginID, key, value }) => ({ pluginId: pluginID, key, value })),
      OPEN_PENCIL_PLUGIN_DATA.exportSettings, !imported && page.exportSettings.length ? page.exportSettings : undefined)
      .map(({ pluginId, key, value }) => ({ pluginID: pluginId, key, value }));
    const patch = { guid: record.guid, set: {}, unset: [] };
    if (!isEqual(prior, pluginData)) {
      if (pluginData.length) patch.set.pluginData = pluginData;
      else patch.unset.push("pluginData");
    }
    if (imported && !isEqual(imported, record.exportSettings)) patch.set.exportSettings = imported;
    if (!imported && record.exportSettings) patch.unset.push("exportSettings");
    return Object.keys(patch.set).length || patch.unset.length ? [patch] : [];
  });
  if (!fields.length) return result;
  const patched = await readStreamBytes(patchFigArchive(buffer,
    { fields, records: [], blobs: [], removed: [], replaceVariables: false },
    { thumbnailPNG, metaJSON, images: [] }, await loadFigDataCompressor()));
  const canvas = readZipDirectory(patched).find(entry => entry.name === "canvas.fig");
  const files = readZipDirectory(bytes).map(entry => ({
    name: entry.name,
    data: entry.name === "canvas.fig" ? zipEntryContents(patched, canvas) : zipEntryContents(bytes, entry),
    deflate: entry.method === 8,
  }));
  return { ...result, data: await readStreamBytes(zipStream(files)) };
}

// Core regenerates the preview and supplies default document metadata on edits.
// Keep the opened document's values, including extension keys inside preview fields.
async function saveDocument(graph, original, metadata, background, written) {
  await restoreBaselines(graph, original);
  // Export itself can populate pages that use an edited component, or write
  // whole records for late layers. Discard that draft and serialize again.
  let result;
  do {
    written.clear();
    result = await figFormat.writeDocument(graph);
  } while (await restoreBaselines(graph, original, written));
  result = await saveFigGrids(graph, result, original);
  const bytes = result.data;
  if (!metadata || (bytes.length === original.length && bytes.every((b, i) => b === original[i])))
    return result;
  const entries = readZipDirectory(bytes);
  const files = entries.map(entry => ({
    name: entry.name, data: zipEntryContents(bytes, entry), deflate: entry.method === 8,
  }));
  const meta = files.find(file => file.name === "meta.json");
  const generated = JSON.parse(new TextDecoder().decode(meta.data));
  const client = { ...metadata.client_meta };
  const fields = ["thumbnail_size", "render_coordinates"];
  const current = previewBackground(graph);
  if (["r", "g", "b", "a"].some(channel => current[channel] !== background[channel]))
    fields.push("background_color");
  for (const key of fields)
    client[key] = { ...client[key], ...generated.client_meta[key] };
  meta.data = new TextEncoder().encode(JSON.stringify({
    ...metadata, client_meta: client, exported_at: generated.exported_at,
  }));
  return { ...result, data: await readStreamBytes(zipStream(files)) };
}

function preserveTranslatedPathText(field, original, node) {
  if (original?.type !== "TEXT" || node?.type !== "TEXT" || !field.set.transform ||
      !original.textPathData || !original.derivedTextGlyphs?.length ||
      !original.strokes.length || original.strokeGeometry.length ||
      !(original.textPathBox?.x || original.textPathBox?.y)) return;
  const { rawTransform, rawSize, rawNodeFields } = original.source?.fig ?? {};
  if (!rawTransform || !rawSize || !rawNodeFields?.derivedTextData) return;
  const dx = node.x - original.x, dy = node.y - original.y;
  if ((!dx && !dy) || ["parentId", "width", "height", "rotation", "skew", "flipX", "flipY", "text",
    "textPathData", "textPathBox", "derivedTextGlyphs", "fillGeometry", "strokeGeometry", "strokes"]
    .some(key => !isEqual(original[key], node[key]))) return;
  if (["derivedTextData", "strokeGeometry", "fillGeometry", "vectorData", "textPathStart", "textData", "fontSize"]
    .some(key => key in field.set || field.unset.includes(key))) return;

  // The narrowed patch omitted glyph data equal to Core's regenerated baseline,
  // but the archive still has the glyphs in its original, unexpanded box.
  field.set.transform = { ...rawTransform, m02: rawTransform.m02 + dx, m12: rawTransform.m12 + dy };
  delete field.set.size;
  const isPathBox = (plugin, key) =>
    plugin === OPEN_PENCIL_PLUGIN_ID && key === OPEN_PENCIL_PLUGIN_DATA.textPathBox.key;
  if (field.set.pluginData || field.unset.includes("pluginData")) {
    const entries = (field.set.pluginData ?? []).filter(entry => !isPathBox(entry.pluginID, entry.key));
    const originalEntries = original.pluginData ?? [];
    const saved = originalEntries.find(entry => isPathBox(entry.pluginId, entry.key));
    if (saved) entries.push({ pluginID: saved.pluginId, key: saved.key, value: saved.value });
    field.unset = field.unset.filter(key => key !== "pluginData");
    if (entries.length) field.set.pluginData = entries;
    else {
      delete field.set.pluginData;
      if (originalEntries.length) field.unset.push("pluginData");
    }
  }
}

function reorderedVariables(graph, baseline) {
  const reordered = [];
  for (const [id, { variableIds }] of baseline?.collections ?? []) {
    const collection = graph.variableCollections.get(id);
    if (!collection || collection.key || collection.deleted || collection.variableIds.length < 2) continue;
    const order = collection.variableIds;
    const saved = new Set(variableIds), live = new Set(order);
    const merged = [...variableIds.filter(variable => live.has(variable)), ...order.filter(variable => !saved.has(variable))];
    if (!isEqual(order, merged)) reordered.push([...order]);
  }
  return reordered;
}

// Core merges replacements by GUID into the old slots. Put the changed collection's live
// records in its new order before compression; other records and blobs stay encoded as-is.
function orderVariableRecords(codec, data, orders) {
  const { records, parts } = scanMessage(codec, data);
  const byId = new Map(records.filter(record => record.type === "VARIABLE").map(record => [record.id, record]));
  const definition = codec.schema.definition(parts.find(part => part.kind === "records").type);
  const replacements = new Map();
  for (const order of orders) {
    const desired = order.map(id => byId.get(id));
    if (desired.some(record => !record)) throw Error("Missing reordered FIG variable");
    const slots = desired.toSorted((a, b) => a.value.byteOffset - b.value.byteOffset);
    const positions = new Map();
    for (const { parent, parentIndex } of slots) {
      if (!parent || typeof parentIndex.position !== "string") continue;
      if (!positions.has(parent)) positions.set(parent, []);
      positions.get(parent).push(parentIndex.position);
    }
    for (const keys of positions.values()) keys.sort().reverse();
    for (const [index, record] of desired.entries()) {
      const position = typeof record.parentIndex?.position === "string" ? positions.get(record.parent)?.pop() : undefined;
      let value = record.value;
      if (position !== undefined && position !== record.parentIndex.position) {
        const decoded = codec.schema.decode(definition, new ByteBuffer(value));
        decoded.parentIndex.position = position;
        const buffer = new ByteBuffer();
        codec.schema.encode(definition, decoded, buffer);
        value = buffer.toUint8Array();
      }
      if (value !== slots[index].value) replacements.set(slots[index].value, value);
    }
  }
  if (!replacements.size) return data;
  const output = new Uint8Array(data.length + [...replacements].reduce((n, [slot, value]) => n + value.length - slot.length, 0));
  let read = 0, written = 0;
  for (const { value: slot } of records) {
    const value = replacements.get(slot);
    if (!value) continue;
    const offset = slot.byteOffset - data.byteOffset;
    output.set(data.subarray(read, offset), written);
    written += offset - read;
    output.set(value, written);
    written += value.length;
    read = offset + slot.length;
  }
  output.set(data.subarray(read), written);
  return output;
}

function interceptPatches(graph, written, bytes, schema) {
  const archive = figArchive(graph);
  if (!archive) return;
  registerFigArchive(graph, {
    ...archive,
    async patch(patch, input) {
      for (const record of patch.records) if (record.guid) written.add(guidToString(record.guid));
      const baseline = archiveBaseline(graph);
      const before = baseline?.before;
      for (const field of patch.fields ?? []) {
        const id = guidToString(field.guid);
        const original = before?.get(id);
        // A rewritten run must not fall back to the old layer hyperlink.
        if (field.set.textData && original?.type === "TEXT") field.unset.push("hyperlink");
        preserveTranslatedPathText(field, original, graph.getNode(id));
      }
      const orders = patch.replaceVariables ? reorderedVariables(graph, baseline) : [];
      if (orders.length) {
        const codec = compileSchema(figWriteSchema(schema).schema);
        const compress = await loadFigDataCompressor(input.compressionLevel);
        return patchFigArchive(bytes.buffer, patch, input, data => compress(orderVariableRecords(codec, data, orders)));
      }
      return archive.patch(patch, input);
    },
  });
}

// Core's path reflow keeps a prefix of the shaped run, but drops its
// UTF-16 offsets. Without them the editor and FIG writer count glyphs.
// Keep shared cluster starts in the file. Leave imported indices and
// descending runs untouched.
export function indexedPathGlyphs(node, text, glyphs) {
  if (glyphs.some(g => g.firstCharacter != null)) return glyphs;
  const run = shapedAdvancesSync(node.fontFamily, faceStyleKey(node), text, node.fontSize);
  if (!run || run.length < glyphs.length || run.some((g, i) => i && g.cluster < run[i - 1].cluster) ||
      glyphs.every((_, i) => run[i].cluster === i)) return glyphs;
  return glyphs.map((g, i) => ({ ...g, firstCharacter: run[i].cluster }));
}

export async function openArchive(data, { signal, budget = 384 * MiB } = {}) {
  signal?.throwIfAborted();
  if (!Number.isSafeInteger(budget) || budget <= 0) throw RangeError("Invalid FIG budget");
  if (data.byteLength > budget) throw Error("FIG expansion budget exceeded");
  // Snapshot before the first await so the inspected input cannot change under the reader.
  const bytes = new Uint8Array(data instanceof ArrayBuffer ? data.slice(0) : data);
  const { metadata, schema } = await preflight(bytes, budget, signal);
  let manifest;
  const graph = await parseFigFile(bytes, {
    populate: "first-page", signal, onPages: pages => { manifest = pages; },
  });
  const stopRestore = restoreImportedFields(graph, bytes);
  let index;
  componentReaders.set(graph, {
    componentPages: ids => figArchiveComponentUsePages(bytes.buffer, ids),
    resolve(id, swapParents) {
      if (typeof id !== "string" || !graph.getPages(true).some(page => isFigPagePending(graph, page.id))) return;
      index ??= componentIndex(bytes);
      if (swapParents && !canPlacePending(graph, index, id, swapParents)) return;
      if (index.definitions.has(id)) return graph.getNode(loadReaderVariant(graph, id));
    },
    choices(parents) {
      const pages = new Set(graph.getPages().filter(page => isFigPagePending(graph, page.id))
        .map(page => page.source.id || page.id));
      if (!pages.size) return [];
      index ??= componentIndex(bytes);
      return index.choices.filter(item => pages.has(item.parentId) && !graph.getNode(item.id) &&
        canPlacePending(graph, index, item.id, parents));
    },
  });
  const written = new Set();
  interceptPatches(graph, written, bytes, schema);
  graph.emitter.on("node:updated", (id, changes) => {
    if ("textTruncation" in changes && changes.derivedTextGlyphs === null && !("source" in changes)) {
      const node = graph.getNode(id);
      if (node?.type === "TEXT" && "derivedTextData" in node.source.fig.rawNodeFields) {
        const fields = { ...node.source.fig.rawNodeFields };
        delete fields.derivedTextData;
        node.source.fig.rawNodeFields = fields;
      }
    }
    // Like Core's resize tool, retire the original FIG box when its
    // center changes. All writers must compute the new transform pivot,
    // including whole records for pages loaded after the first edit.
    if (!("width" in changes || "height" in changes || "strokeGeometry" in changes)) return;
    const node = graph.getNode(id);
    if (node?.type !== "TEXT" || graph.getNode(node.parentId)?.type !== "CANVAS") return;
    // Reflow writes an empty strokeGeometry even on fill-only lettering.
    // Core otherwise drops vectorData, which stores the baseline path.
    if (node.textPathData && !node.strokes.length && !node.strokeGeometry.length &&
        "strokeGeometry" in changes && "text" in changes && node.derivedTextGlyphs?.length) {
      node.derivedTextGlyphs = indexedPathGlyphs(node, node.text, node.derivedTextGlyphs);
      node.source.editedFields = node.source.editedFields.filter(key => key !== "strokeGeometry");
      // The reflowed glyphs are relative to the expanded import box.
      node.source.fig.rawTransform = null;
      node.source.fig.rawSize = null;
    }
    if (!("width" in changes || "height" in changes)) return;
    if (isTransformed(node) && !node.textPathData) {
      node.source.fig.rawSize = null;
      node.source.fig.rawTransform = null;
    }
  });
  const background = previewBackground(graph);
  return {
    graph,
    manifest,
    repaired: madeDuplicateResourcesLocal(graph),
    pending: id => isFigPagePending(graph, id),
    load(id, signal) {
      signal?.throwIfAborted();
      if (!graph.getPages().some(page => page.id === id)) throw Error("Unknown FIG page");
      return populateFigPage(graph, id);
    },
    save: () => saveDocument(graph, bytes, metadata, background, written),
    close() {
      stopRestore();
      componentReaders.delete(graph);
      stopFigReaderWorker(graph);
    },
  };
}
