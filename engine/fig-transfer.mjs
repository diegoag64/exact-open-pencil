import { isEqual } from "es-toolkit/predicate";
import { buildFigmaClipboardHTML } from "@open-pencil/core/clipboard";
import { materializeFigFragment } from "@open-pencil/fig";
import { convertFontFeatures, FONT_FEATURE_DEFAULTS, forEachImageReference } from "@open-pencil/fig/node-change";
import { initCodec } from "@open-pencil/kiwi/fig/codec";
import { figFileKind, decompressFigKiwiDataAsync } from "@open-pencil/kiwi/fig/container";
import { ByteBuffer, compileSchema, decodeBinarySchema } from "@open-pencil/kiwi/schema-runtime";
import { SceneGraph } from "@open-pencil/scene-graph";
import { collectionAssetKey, variableAssetKey } from "@open-pencil/scene-graph/asset-keys";
import { convertColor } from "@open-pencil/scene-graph/color";
import { computeImageHash, imageHeader } from "@open-pencil/scene-graph/images";
import { createDefaultNode } from "@open-pencil/scene-graph/node-defaults";
import { OPEN_PENCIL_PLUGIN_DATA, OPEN_PENCIL_PLUGIN_ID } from "@open-pencil/scene-graph/plugin-data";
import { copyVariableTables, layerDependencies, libraryModeOf, matchLibraryResources,
  withoutLibraryKey } from "@open-pencil/scene-graph/transfer";
import { mapVariableValueReferences, variableValueReferences } from "@open-pencil/scene-graph/variables";
import { bytesToHex } from "@noble/hashes/utils.js";
import { inflateSync } from "fflate";
import { preflight } from "./archive.mjs";
import { checkSize, decodeFigmaHtmlPayload, wrapFigmaClipboardHtml } from "./transfer-format.mjs";
import { TransferError } from "./transfer.mjs";

const types = new Set(["RECTANGLE", "FRAME", "SECTION", "TEXT"]);
const containers = new Set(["FRAME", "SECTION"]);
const variableTypes = new Set(["VARIABLE", "VARIABLE_SET"]);
const numeric = ["width", "height", "opacity", "rotation", "cornerRadius", "fontSize", "fontWeight"];
const flags = ["visible", "locked", "flipX", "flipY", "clipsContent", "italic", "autoRename"];
const strings = ["name", "text", "fontFamily", "fontStyle", "textAlignHorizontal", "textAlignVertical",
  "textDirection", "textAutoResize"];
const colorKeys = ["r", "g", "b", "a"];
const matrixKeys = ["m00", "m01", "m02", "m10", "m11", "m12"];
const cornerKeys = ["topLeftRadius", "topRightRadius", "bottomLeftRadius", "bottomRightRadius"];
const notCopied = new Set(["id", "parentId", "childIds", "type", "x", "y", "source", "expanded",
  "derivedLayout", "textPicture", "derivedTextGlyphs", "derivedTextHeight"]);
const clipboardFileKey = "exact-open-pencil";
const clipboardFontDefaults = new Map(convertFontFeatures(FONT_FEATURE_DEFAULTS).map(({ tag, enabled }) => [tag, enabled]));
const bad = () => new TransferError("MALFORMED_PAYLOAD");
const unsupported = () => new TransferError("UNSUPPORTED_FLAVOR");
const fits = (width, height) => width > 0 && height > 0 && width <= 4096 && height <= 4096;

function fields(node, keys, accepts) {
  return Object.fromEntries(keys.flatMap(key => {
    if (node[key] === undefined) return [];
    if (!accepts(node[key])) throw bad();
    return [[key, node[key]]];
  }));
}

const recordOf = accepts => value => value && typeof value === "object" && !Array.isArray(value) &&
  Object.values(value).every(accepts);
const referenceRecord = recordOf(value => typeof value === "string" && !!value);
const bindingFields = ["boundVariables", "variableModes", "variableBindingScales"];

function paint(fill) {
  if (!fill || !["SOLID", "IMAGE"].includes(fill.type)) throw unsupported();
  if (!fill.color || !colorKeys.every(key => Number.isFinite(fill.color[key]))) throw bad();
  const result = { type: fill.type, color: fields(fill.color, colorKeys, Number.isFinite),
    ...fields(fill, ["opacity"], Number.isFinite), ...fields(fill, ["visible"], x => typeof x === "boolean") };
  if (fill.type === "IMAGE") {
    if (typeof fill.imageHash !== "string") throw bad();
    Object.assign(result, fields(fill, ["imageHash"], x => typeof x === "string"));
    if (fill.imageScaleMode !== undefined) {
      if (!["FILL", "FIT", "CROP", "TILE"].includes(fill.imageScaleMode)) throw unsupported();
      result.imageScaleMode = fill.imageScaleMode;
    }
    if (fill.imageTransform != null) {
      if (!matrixKeys.every(key => Number.isFinite(fill.imageTransform[key]))) throw bad();
      result.imageTransform = fields(fill.imageTransform, matrixKeys, Number.isFinite);
    }
  }
  return result;
}

function layer(node) {
  if (!types.has(node.type)) throw unsupported();
  const result = {
    ...fields(node, numeric, Number.isFinite),
    ...fields(node, flags, x => typeof x === "boolean"),
    ...fields(node, strings, x => typeof x === "string" || x === null),
    ...fields(node, ["boundVariables", "variableModes"], referenceRecord),
    ...fields(node, ["variableBindingScales"], recordOf(Number.isFinite)),
  };
  if (!fits(result.width, result.height) || !Array.isArray(node.fills)) throw bad();
  if (result.opacity !== undefined && (result.opacity < 0 || result.opacity > 1)) throw bad();
  if (result.fontSize !== undefined && (result.fontSize <= 0 || result.fontSize > 512)) throw bad();
  result.fills = node.fills.map(paint);
  return result;
}

function capture(node, graph) {
  const props = layer(node);
  const defaults = createDefaultNode(() => node.id, node.type);
  const mirroredCorners = !node.independentCorners && cornerKeys.every(key => node[key] === node.cornerRadius);
  if (Object.entries(node).some(([key, value]) => !notCopied.has(key) && !Object.hasOwn(props, key) &&
      !(key === "pluginData" && value.every(entry =>
        entry.pluginId === OPEN_PENCIL_PLUGIN_ID &&
        (entry.key === OPEN_PENCIL_PLUGIN_DATA.boundVariables.key ||
          (entry.key === "textDirection" && entry.value === node.textDirection) ||
          (entry.key === "layoutDirection" && entry.value === "AUTO")))) &&
      !(mirroredCorners && cornerKeys.includes(key)) &&
      !isEqual(value, defaults[key]))) throw unsupported();
  if (node.fills.some((fill, index) => Object.entries(fill).some(([key, value]) =>
      value != null && !(key === "blendMode" && value === "NORMAL") &&
      !isEqual(value, props.fills[index][key])))) throw unsupported();
  const assets = [...new Set(props.fills.filter(fill => fill.type === "IMAGE").map(fill => fill.imageHash))]
    .map(name => {
      const bytes = graph.images.get(name);
      const header = bytes && imageHeader(bytes);
      if (!header || !fits(header.width, header.height)) throw unsupported();
      return { name, bytes, mimeType: header.type };
    });
  return { kind: "layer", type: node.type, props, assets };
}

function reuseOriginals(incoming, existing, assetKey) {
  const local = new Map();
  for (const item of existing.values()) if (!item.key) local.set(assetKey(item), item);
  return incoming.flatMap(item => {
    const direct = existing.get(item.id);
    const original = direct && assetKey(direct) === item.key &&
      (!direct.key || direct.version === item.version) ? direct : local.get(item.key);
    return original ? [[item, original]] : [];
  });
}

function planVariables(graph, { variables, collections }, sameDocument, issued) {
  const reuse = matchLibraryResources(graph, { variables, collections, styles: [] });
  if (sameDocument) {
    for (const [source, original] of reuseOriginals(collections, graph.variableCollections, collectionAssetKey)) {
      reuse.collections.set(source.id, original.id);
      for (const mode of source.modes) {
        const originalMode = original.modes.find(candidate => candidate.modeId === mode.modeId) ??
          original.modes.find(candidate => libraryModeOf(candidate) === libraryModeOf(mode)) ??
          original.modes.find(candidate => candidate.name === mode.name);
        if (originalMode) reuse.modes.set(mode.modeId, originalMode.modeId);
      }
    }
    for (const [source, original] of reuseOriginals(variables, graph.variables, variableAssetKey))
      reuse.variables.set(source.id, original.id);
  }
  // Leave dangling aliases dangling, even if the foreign GUID names something here.
  const present = new Set(variables.map(variable => variable.id));
  const missing = new Set();
  for (const variable of variables)
    for (const value of Object.values(variable.valuesByMode))
      for (const id of variableValueReferences(value))
        if (!present.has(id)) missing.add(id);
  const reserved = new Set([...issued, ...missing]);
  const nextId = () => graph.nextNodeId(reserved);
  const variableIds = new Map(variables.map(({ id }) => [id, reuse.variables.get(id) ?? nextId()]));
  const collectionIds = new Map(collections.map(({ id }) => [id, reuse.collections.get(id) ?? nextId()]));
  const modeIds = new Map(collections.flatMap(({ modes }) => modes.map(({ modeId }) =>
    [modeId, reuse.modes.get(modeId) ?? nextId()])));
  for (const id of missing)
    if (graph.isEntityIdTaken(id) || issued.has(id)) variableIds.set(id, nextId());
  const variable = id => variableIds.get(id) ?? id;
  const collection = id => collectionIds.get(id) ?? id;
  const mode = id => modeIds.get(id) ?? id;
  const own = item => reuse.local.has(item.id) ? withoutLibraryKey(item) : item;
  return {
    collections: collections.filter(item => !reuse.collections.has(item.id)).map(item => ({
      ...own(item), id: collection(item.id), defaultModeId: mode(item.defaultModeId),
      modes: item.modes.map(entry => ({ ...entry, modeId: mode(entry.modeId),
        ...(item.key && !reuse.local.has(item.id) && { libraryModeId: libraryModeOf(entry) }),
      })),
      variableIds: item.variableIds.map(variable),
    })),
    variables: variables.filter(item => !reuse.variables.has(item.id)).map(item => ({
      ...own(item), id: variable(item.id), collectionId: collection(item.collectionId),
      valuesByMode: Object.fromEntries(Object.entries(item.valuesByMode).map(([id, value]) =>
        [mode(id), mapVariableValueReferences(value, variable, mode)])),
    })),
    remap(props) {
      if (props.boundVariables) props.boundVariables = Object.fromEntries(
        Object.entries(props.boundVariables).map(([field, id]) => [field, variable(id)]));
      if (props.variableModes) props.variableModes = Object.fromEntries(
        Object.entries(props.variableModes).map(([id, modeId]) => [collection(id), mode(modeId)]));
    },
  };
}

function copyTransferVariables(source, target, nodes) {
  const { variables, collections } = layerDependencies(source, nodes);
  copyVariableTables(target, variables, collections, () => [source]);
  for (const id of variables) {
    const variable = source.variables.get(id);
    if (variable.deleted) target.addVariable(structuredClone(variable));
  }
}

function clipboardChunks(binary) {
  if (figFileKind(binary) !== "design") throw bad();
  const view = new DataView(binary.buffer, binary.byteOffset, binary.byteLength);
  const chunks = [];
  let offset = 12;
  for (let i = 0; i < 2; i++) {
    if (offset + 4 > binary.length) throw bad();
    const size = view.getUint32(offset, true);
    offset += 4;
    if (!size || offset + size > binary.length) throw bad();
    chunks.push(binary.subarray(offset, offset + size));
    offset += size;
  }
  if (offset !== binary.length) throw bad();
  return chunks;
}

async function decodeClipboard({ meta, binary }, { maxBytes, signal }, targetColorSpace) {
  const kiwi = figFileKind(binary) === "design";
  if (!kiwi && meta.dataType !== "scene") throw unsupported();
  if (typeof meta.fileKey !== "string" || !meta.fileKey || !Number.isSafeInteger(meta.pasteID) ||
      meta.dataType !== "scene") throw bad();
  let fragment;
  try {
    const [schema, data] = clipboardChunks(binary);
    await preflight(binary, maxBytes, signal);
    signal?.throwIfAborted();
    const { decodeMessage } = compileSchema(decodeBinarySchema(inflateSync(schema)));
    const buffer = new ByteBuffer(await decompressFigKiwiDataAsync(data));
    signal?.throwIfAborted();
    const message = decodeMessage(buffer);
    if (buffer.offset !== buffer.length || message.type !== "NODE_CHANGES" ||
        !Array.isArray(message.nodeChanges)) throw bad();
    if (message.pasteAssetType != null && message.pasteAssetType !== "UNKNOWN") throw unsupported();
    for (const change of message.nodeChanges) {
      if (!types.has(change.type) && !variableTypes.has(change.type) &&
          change.type !== "DOCUMENT" && change.type !== "CANVAS")
        throw unsupported();
    }
    const blobs = (message.blobs ?? []).map(blob => blob.bytes);
    const images = new Map();
    forEachImageReference(message.nodeChanges, ({ hash, dataBlob }) => {
      if (dataBlob === undefined) return;
      const bytes = blobs[dataBlob];
      if (!(bytes instanceof Uint8Array) || !(hash instanceof Uint8Array)) throw bad();
      images.set(bytesToHex(hash), bytes);
    });
    fragment = materializeFigFragment(message.nodeChanges, blobs, { images });
  } catch (error) {
    if (signal?.aborted) throw new TransferError("CANCELLED");
    if (error instanceof TransferError) throw error;
    if (error.message === "FIG expansion budget exceeded") throw new TransferError("PAYLOAD_TOO_LARGE");
    throw bad();
  }
  const { graph, rootIds } = fragment;
  const source = meta.fileKey === clipboardFileKey ? meta.portSource : null;
  const sourceDocId = typeof source?.doc === "string" ? source.doc : undefined;
  const sourcePageId = typeof source?.page === "string" ? source.page : undefined;
  const nodes = [], seen = new Set();
  const pending = rootIds.map(id => [id, sourcePageId]).reverse();
  while (pending.length) {
    const [id, parentId] = pending.pop();
    if (seen.has(id)) throw bad();
    seen.add(id);
    const node = graph.getNode(id);
    if (!node) throw bad();
    const { x, y, childIds, name, text } = node;
    const fontFeatures = node.fontFeatures.filter(({ tag, enabled }) => clipboardFontDefaults.get(tag) !== enabled);
    const captured = capture({ ...node, fontFeatures }, graph);
    for (const fill of captured.props.fills) {
      if (fill.type === "SOLID")
        fill.color = convertColor(fill.color, graph.documentColorSpace, targetColorSpace, "map");
    }
    nodes.push({ id, parentId, x, y, childIds, name, text, ...captured });
    for (let i = childIds.length - 1; i >= 0; i--) pending.push([childIds[i], id]);
  }
  const variableResources = graph.variables.size || graph.variableCollections.size ? {
    collections: [...graph.variableCollections.values()], variables: [...graph.variables.values()],
  } : undefined;
  return { sourcePageId, sourceDocId, nodes, variableResources };
}

export function figTransferDocument({ graph, view, state, handleStore, signal, decodeImage, validateRaster, validatePage }) {
  const { doc: id, page } = state;
  const issued = new Set();
  const ensureActive = () => {
    if (signal?.aborted || handleStore.disposed) throw new TransferError("CANCELLED");
  };
  const validateRemove = ids => {
    ensureActive();
    const selected = new Set(ids);
    const roots = [];
    for (const id of ids) {
      const node = graph.getNode(id);
      if (!node || graph.pageOf(id) !== page || node.locked) throw unsupported();
      const parent = graph.getNode(node.parentId);
      if (!selected.has(parent?.id)) {
        if (parent?.id !== page && !containers.has(parent?.type)) throw unsupported();
        roots.push(id);
      }
    }
    const remaining = graph.getChildren(page).filter(node => !selected.has(node.id));
    if (!containers.has(remaining[0]?.type) && remaining.some(node => containers.has(node.type)))
      throw unsupported();
    return roots;
  };
  const preservePageOrder = () => {
    const layers = graph.getChildren(page);
    if (!containers.has(layers[0]?.type)) {
      const firstContainer = layers.find(node => containers.has(node.type));
      if (firstContainer) graph.insertChildAt(firstContainer.id, page, 0);
    }
  };
  const transferNodes = () => {
    const nodes = [], queue = [...graph.getChildren(page)].reverse();
    while (queue.length) {
      const node = queue.pop();
      const item = { id: node.id, parentId: node.parentId, childIds: node.childIds,
        pageId: page, x: node.x, y: node.y, name: node.name, text: node.text };
      let captured;
      for (const field of ["kind", "type", "props", "assets"]) {
        Object.defineProperty(item, field, { enumerable: true,
          get: () => (captured ??= capture(node, graph))[field] });
      }
      nodes.push(item);
      const children = graph.getChildren(node.id);
      for (let i = children.length - 1; i >= 0; i--) queue.push(children[i]);
    }
    return nodes;
  };
  return {
    id,
    async encodeClipboard(nodes, { maxBytes }) {
      ensureActive();
      const scene = new SceneGraph();
      scene.documentColorSpace = graph.documentColorSpace;
      const [canvas] = scene.getPages();
      const selected = new Set(nodes.map(node => node.id));
      let imageBytes = 0;
      for (const { id, parentId, x, y, type, props, assets } of nodes) {
        if (assets) for (const { name, bytes } of assets) {
          if (scene.images.has(name)) continue;
          checkSize(imageBytes += bytes.length, maxBytes);
          scene.images.set(name, bytes);
        }
        scene.createNode(type, selected.has(parentId) ? parentId : canvas.id, { ...props, x, y }, id);
      }
      copyTransferVariables(graph, scene, scene.getAllNodes());
      await initCodec();
      const html = await buildFigmaClipboardHTML(scene.getChildren(canvas.id), scene);
      ensureActive();
      const { meta, binary } = decodeFigmaHtmlPayload(html, { maxBytes });
      const clipboard = wrapFigmaClipboardHtml({ meta: {
        ...meta, fileKey: clipboardFileKey, portSource: { doc: id, page },
      }, binary });
      checkSize(clipboard.length, maxBytes);
      return clipboard;
    },
    decodeClipboard: (envelope, options) => decodeClipboard(envelope, options, graph.documentColorSpace),
    get nodes() { return transferNodes(); },
    nextId: () => graph.nextNodeId(issued),
    async commitBatch(label, inserted, payload) {
      const images = new Map(), created = new Map(), roots = [], handles = [];
      for (const node of inserted) {
        ensureActive();
        if (node.pageId !== page || !issued.has(node.id) || created.has(node.id) ||
            ![node.x, node.y].every(n => Number.isFinite(Math.fround(n)))) throw bad();
        const parent = node.parentId ?? page;
        if (parent !== page && !containers.has(created.get(parent)?.type)) throw bad();
        if (parent === page) roots.push(node.id);
        const imageHashes = new Map();
        for (const asset of node.assets ?? []) {
          const bytes = handleStore.read(asset.handleId);
          const header = imageHeader(bytes);
          if (!header || !fits(header.width, header.height)) throw unsupported();
          const hash = computeImageHash(bytes);
          if (!images.has(hash)) {
            await decodeImage?.(bytes, header.type);
            images.set(hash, { bytes, header });
          }
          imageHashes.set(asset.name, hash);
          handles.push(asset.handleId);
        }
        let type, props;
        if (node.kind === "layer") {
          type = node.type;
          props = layer({ ...node.props, type });
          if (!payload?.variableResources && bindingFields.some(field => Object.keys(props[field] ?? {}).length))
            throw bad();
          for (const fill of props.fills) if (fill.type === "IMAGE") {
            fill.imageHash = imageHashes.get(fill.imageHash);
            if (!fill.imageHash) throw bad();
          }
        } else if (node.kind === "text" && typeof node.text === "string") {
          type = "TEXT";
          props = { name: node.text.slice(0, 64), text: node.text, fontSize: 16,
            width: 240, height: 48 };
        } else if ((node.kind === "image" || node.kind === "file") && imageHashes.size === 1) {
          type = "RECTANGLE";
          const [imageHash] = imageHashes.values();
          const { width, height } = images.get(imageHash).header;
          props = { name: node.name || "Image", width, height,
            fills: [{ type: "IMAGE", imageHash, imageScaleMode: "FILL",
              color: { r: 0, g: 0, b: 0, a: 0 }, opacity: 1, visible: true }] };
        } else throw unsupported();
        created.set(node.id, { parent, type, props: { ...props, x: node.x, y: node.y } });
      }
      const resources = payload?.variableResources && planVariables(
        graph, payload.variableResources, payload.sourceDocId === id, issued);
      if (resources) for (const { props } of created.values()) resources.remap(props);
      await validateRaster?.(created, images, resources);
      ensureActive();
      const addedImages = [];
      try {
        const group = view.recordTransfer(state, label, () => {
          for (const collection of resources?.collections ?? []) graph.addCollection(collection);
          for (const variable of resources?.variables ?? []) graph.addVariable(variable);
          for (const [hash, { bytes }] of images) if (!graph.images.has(hash)) {
            graph.images.set(hash, bytes);
            addedImages.push(hash);
          }
          for (const [id, { type, parent, props }] of created) graph.createNode(type, parent, props, id);
          preservePageOrder();
          validatePage?.();
          return roots;
        });
        for (const handle of handles) handleStore.release(handle);
        return group;
      } catch (error) {
        for (const hash of addedImages) graph.images.delete(hash);
        throw error;
      }
    },
    validateRemove,
    removeBatch(label, ids) {
      const roots = validateRemove(ids);
      return view.recordTransfer(state, label, () => {
        for (const id of roots) graph.deleteNode(id);
        validatePage?.();
        return [];
      });
    },
  };
}
