import { filename } from "pathe/utils";
import { TRANSPARENT } from "@open-pencil/core/constants";
import { finishRenderPlacement, renderRoots, resolveRenderPlacement } from "@open-pencil/core/design-jsx";
import { BUILTIN_IO_FORMATS, IORegistry, findPageId } from "@open-pencil/core/io";
import {
  defaultTokenImportOptions, importTokensIntoGraph, planTokenImport, readDesignTokens,
} from "@open-pencil/core/io/formats/design-tokens";
import { readHTMLDocument } from "@open-pencil/core/io/formats/html/import";
import { sceneGraphFromStyledHTML } from "@open-pencil/core/io/formats/html/layers";
import { createSVGNodes, loadSVGStyles } from "@open-pencil/core/io/formats/svg";
import { fetchRemoteFile, MAX_REMOTE_FILE_BYTES, parseWebAddress } from "@open-pencil/core/io/remote";
import { SceneGraph } from "@open-pencil/scene-graph";
import { computeImageHash, imageHeader, imageMimeType, IMPORTABLE_RASTER_TYPES, isSVGFile } from "@open-pencil/scene-graph/images";
import { findDocumentReader, readDocument } from "./formats.mjs";

export { headlessHTMLReader } from "@open-pencil/core/io/formats/html/import";
export {
  MAX_PAGE_FILE_BYTES, MAX_PAGE_RESOURCE_BYTES, MAX_REMOTE_FILE_BYTES, RefusedPageError,
} from "@open-pencil/core/io/remote";

const io = new IORegistry(BUILTIN_IO_FORMATS);
const IMAGE_MAX_DIMENSION = 4096;

export function importHTMLHeadless(html, options) {
  return readHTMLDocument(html, options);
}

export function importStyledHTML(styled, options) {
  return sceneGraphFromStyledHTML(styled, options);
}

export function parseCapturedURL(input) {
  return parseWebAddress(input instanceof URL ? input.href : input);
}

function requireWebAddress(input) {
  const url = parseCapturedURL(input);
  if (!url) throw new TypeError("Expected an HTTP(S) address without credentials");
  return url;
}

export async function fetchCapturedURL(input, { fetch = globalThis.fetch, signal, maxBytes = MAX_REMOTE_FILE_BYTES } = {}) {
  const url = requireWebAddress(input);
  if (!Number.isSafeInteger(maxBytes) || maxBytes <= 0) throw new RangeError("Invalid remote file size limit");
  return fetchRemoteFile(url, {
    io, signal, maxBytes: Math.min(maxBytes, MAX_REMOTE_FILE_BYTES),
    async fetch(address, init) {
      const response = await fetch(requireWebAddress(address), init);
      if (response.url && !parseCapturedURL(response.url)) {
        await response.body?.cancel();
        throw new TypeError("The address redirected outside HTTP(S)");
      }
      return response;
    },
  });
}

export async function importCapturedURL(input, { fetch, signal, maxBytes, context, ...htmlOptions } = {}) {
  const file = await fetchCapturedURL(input, { fetch, signal, maxBytes });
  if (file.kind === "html" || file.contentType === "text/html" || file.contentType === "application/xhtml+xml") {
    const { graph } = await importHTMLHeadless(new TextDecoder().decode(file.bytes), {
      pageName: file.title, ...htmlOptions, baseURL: file.url,
    });
    return { graph, sourceFormat: "html" };
  }
  if (findDocumentReader(file.name, file.contentType)) {
    return readDocument({ name: file.name, mimeType: file.contentType, data: file.bytes }, context);
  }
  if (file.kind === "svg" || file.kind === "image") {
    const graph = new SceneGraph();
    const media = await placeMediaAsset(graph, graph.getPages()[0].id, {
      name: file.name || file.title,
      mimeType: file.kind === "svg" ? "image/svg+xml" : imageMimeType(file.bytes),
      bytes: file.bytes,
    });
    if (media) return { graph, sourceFormat: file.kind };
    throw new Error(`No editable layers in remote media: ${file.url}`);
  }
  throw new Error(`Unsupported remote document (${file.contentType ?? file.kind}): ${file.url}`);
}

export async function importDesignJSX(tree, graph, parentId, options = {}) {
  const placement = resolveRenderPlacement(graph, { ...options, parent_id: parentId }, parentId);
  const results = await renderRoots(graph, tree, placement);
  return finishRenderPlacement(graph, results, placement);
}

export function importDesignTokens(files, graph, { pageId = graph.getPages()[0]?.id, choices } = {}) {
  if (graph.getNode(pageId)?.type !== "CANVAS") throw new Error("Design tokens need a target page");
  const bundle = readDesignTokens(files);
  const plan = planTokenImport(graph, bundle, choices ?? defaultTokenImportOptions(graph, bundle));
  return { bundle, plan, ...importTokensIntoGraph(graph, pageId, plan) };
}

function requirePlacementParent(graph, parentId) {
  if (graph.getNode(parentId)?.type !== "CANVAS" && !findPageId(graph, parentId)) {
    throw new Error("Placement parent does not belong to a page");
  }
}

export async function placeSVG(graph, parentId, svgSource, options) {
  await loadSVGStyles();
  requirePlacementParent(graph, parentId);
  return createSVGNodes(graph, parentId, svgSource, options);
}

export function placeRasterImage(graph, parentId, { bytes, name, width, height, x = 0, y = 0 }) {
  requirePlacementParent(graph, parentId);
  const header = bytes instanceof Uint8Array ? imageHeader(bytes) : null;
  if (!header) throw new Error("Invalid raster image");
  const { orientation = 1 } = header;
  const swapsAxes = orientation >= 5 && orientation <= 8;
  const displayWidth = swapsAxes ? header.height : header.width;
  const displayHeight = swapsAxes ? header.width : header.height;
  if (width == null && height == null && Math.max(displayWidth, displayHeight) > IMAGE_MAX_DIMENSION) {
    const ratio = Math.min(IMAGE_MAX_DIMENSION / displayWidth, IMAGE_MAX_DIMENSION / displayHeight);
    width = Math.round(displayWidth * ratio);
    height = Math.round(displayHeight * ratio);
  }
  width ??= displayWidth;
  height ??= displayHeight;
  if (![width, height, x, y].every(Number.isFinite) || width <= 0 || height <= 0) {
    throw new RangeError("Invalid raster placement geometry");
  }
  const stored = new Uint8Array(bytes);
  const imageHash = computeImageHash(stored);
  const layerName = name && filename(name);
  graph.images.set(imageHash, stored);
  return graph.createNode("RECTANGLE", parentId, {
    ...(layerName ? { name: layerName } : {}), x, y, width, height,
    fills: [{ type: "IMAGE", imageHash, imageScaleMode: "FILL", color: TRANSPARENT, opacity: 1, visible: true }],
  });
}

export async function placeMediaAsset(graph, parentId, { name = "", mimeType = "", bytes }, options = {}) {
  const type = mimeType.split(";")[0].trim().toLowerCase();
  if (findDocumentReader(name, type)) throw new Error("A document must be opened, not placed as media");
  if (isSVGFile({ name, type })) {
    return placeSVG(graph, parentId, new TextDecoder().decode(bytes), { name: filename(name) || undefined, ...options });
  }
  if (IMPORTABLE_RASTER_TYPES.has(type)) {
    return placeRasterImage(graph, parentId, { ...options, name, bytes });
  }
  throw new Error(`Unsupported placement media: ${type || name}`);
}
