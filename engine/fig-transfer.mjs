import { isEqual } from "es-toolkit/predicate";
import { computeImageHash, imageHeader } from "@open-pencil/scene-graph/images";
import { createDefaultNode } from "@open-pencil/scene-graph/node-defaults";
import { TransferError } from "./transfer.mjs";

const types = new Set(["RECTANGLE", "FRAME", "SECTION", "TEXT"]);
const containers = new Set(["FRAME", "SECTION"]);
const numeric = ["width", "height", "opacity", "rotation", "cornerRadius", "fontSize", "fontWeight"];
const flags = ["visible", "locked", "flipX", "flipY", "clipsContent", "italic", "autoRename"];
const strings = ["name", "text", "fontFamily", "fontStyle", "textAlignHorizontal", "textAlignVertical",
  "textDirection", "textAutoResize"];
const colorKeys = ["r", "g", "b", "a"];
const matrixKeys = ["m00", "m01", "m02", "m10", "m11", "m12"];
const notCopied = new Set(["id", "parentId", "childIds", "type", "x", "y", "source", "expanded",
  "derivedLayout", "textPicture", "derivedTextGlyphs", "derivedTextHeight"]);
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
  if (Object.entries(node).some(([key, value]) => !notCopied.has(key) && !Object.hasOwn(props, key) &&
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
    get nodes() { return transferNodes(); },
    nextId: () => graph.nextNodeId(issued),
    async commitBatch(label, inserted) {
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
      await validateRaster?.(created, images);
      ensureActive();
      const addedImages = [];
      try {
        const group = view.recordTransfer(state, label, () => {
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
