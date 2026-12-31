import {
  BUILTIN_IO_FORMATS, CODE_FRAMEWORKS, extractExportGraph, findPageId, layerCode, svgFormat,
} from "@open-pencil/core/io";
import { fileName, fileNameFits, fileNameKey, fileNameStem } from "@open-pencil/core/io/file-names";
import { exportBounds, withHeadlessExport } from "@open-pencil/core/io/formats/raster";
import { withTextInkMeasurer } from "@open-pencil/core/text";
import { COMPONENT_STYLINGS } from "@open-pencil/dom-css/export";
import { compactExportSetting, EXPORT_FORMAT_IDS, EXPORT_OPTION_DEFAULTS } from "@open-pencil/scene-graph/export-format";
import { clampExportScale, isValidExportScale } from "@open-pencil/scene-graph/export-scale";
import { OPEN_PENCIL_PLUGIN_DATA, withPluginData } from "@open-pencil/scene-graph/plugin-data";
import { isEqual } from "es-toolkit/predicate";
import { zipSync } from "fflate";
import { nameDesignTable, specReader } from "./specs.mjs";

const SCOPES = {
  document: "exportDocument",
  page: "exportPage",
  selection: "exportSelection",
  node: "exportNode",
};

const animationFormats = new Set(["lottie", "dotlottie"]);
const SINGLE_LAYER_EXPORTS = new Set([...animationFormats, "md", "design-md", "spec"]);

const COLOR_SPACES = new Map([
  ["DOCUMENT", undefined],
  ["SRGB", "srgb"],
  ["DISPLAY_P3_V4", "display-p3"],
]);

const adapters = new Map(BUILTIN_IO_FORMATS.filter((adapter) => adapter.exportContent)
  .map((adapter) => [adapter.id, adapter]));

export const EXPORT_ADAPTER_MATRIX = Object.freeze([...adapters.values()].map((adapter) => {
  const { scale = false, quality = false, colorSpace = false } = adapter.exportOptions ?? {};
  return Object.freeze({
    format: adapter.id,
    scopes: Object.freeze(Object.keys(SCOPES).filter((scope) => adapter.support[SCOPES[scope]])),
    supportsScale: scale,
    supportsQuality: quality,
    supportsColorSpace: colorSpace,
    fixedSize: !scale,
    extension: adapter.extensions[0],
    mimeType: adapter.mimeTypes[0],
  });
}));

const byFormat = new Map(EXPORT_ADAPTER_MATRIX.map((entry) => [entry.format, entry]));

const fixedDrawingFormats = new Set(["pdf", "pptx", ...animationFormats]);
const specFormats = new Set(["md", "design-md", "spec"]);
function isRunnable(format, scope, nodes) {
  if (specFormats.has(format))
    return (scope === "selection" || scope === "node") && nodes.length === 1 &&
      !!nodes[0] && adapters.get(format).exportsNode(nodes[0]);
  return format === "svg" || format === "drawio" || fixedDrawingFormats.has(format) || adapters.get(format)?.category === "raster";
}

function exportAdapter(format) {
  const adapter = byFormat.get(format);
  if (!adapter) throw new Error(`Unknown export format: ${format}`);
  return adapter;
}

export function normalizeExportSetting(setting = {}) {
  const { format = "png" } = setting;
  const adapter = exportAdapter(format);
  const normalized = { format };
  if (adapter.supportsScale) {
    const { size } = setting;
    if (["WIDTH", "HEIGHT"].includes(size?.type) && Number.isFinite(size.value) && size.value > 0) {
      normalized.size = { type: size.type, value: size.value };
    } else {
      normalized.scale = clampExportScale(Number.isFinite(setting.scale) ? setting.scale : 1);
    }
  }
  if (adapter.supportsQuality && Number.isFinite(setting.quality)) {
    normalized.quality = Math.max(0, Math.min(100, setting.quality));
  }
  if (adapter.supportsColorSpace) {
    const colorSpace = setting.colorProfile === undefined
      ? setting.colorSpace : COLOR_SPACES.get(setting.colorProfile);
    if (colorSpace === "srgb" || colorSpace === "display-p3") normalized.colorSpace = colorSpace;
  }
  if (typeof setting.suffix === "string" && setting.suffix) normalized.suffix = setting.suffix;
  for (const key of ["contentsOnly", "useAbsoluteBounds", "svgOutlineText", "svgIdAttribute", "svgSimplifyStroke"]) {
    if (key.startsWith("svg") && format !== "svg") continue;
    if (typeof setting[key] === "boolean" && setting[key] !== EXPORT_OPTION_DEFAULTS[key]) {
      normalized[key] = setting[key];
    }
  }
  return normalized;
}

export function resolveExportTarget(graph, target) {
  if (target.scope === "document" || target.scope === "page") {
    const page = target.scope === "document" ? graph.getPages()[0] : graph.getNode(target.pageId);
    if (page?.type !== "CANVAS") throw new Error("Nothing to export");
    return { pageId: page.id, nodeIds: [...page.childIds] };
  }
  if (target.scope === "selection" || target.scope === "node") {
    const nodeIds = target.scope === "node" ? [target.nodeId] : [...target.nodeIds];
    const pageId = nodeIds.length ? findPageId(graph, nodeIds[0]) : null;
    if (!pageId) throw new Error("Nothing to export");
    if (!nodeIds.every((id) => findPageId(graph, id) === pageId)) {
      throw new Error("Export selection must stay on a single page");
    }
    return { pageId, nodeIds };
  }
  throw new Error(`Unknown export scope: ${target.scope}`);
}

export function projectExportSettings(graph, pageId, selectedIds = []) {
  const target = selectedIds.length
    ? { scope: "selection", nodeIds: [...selectedIds] }
    : { scope: "page", pageId };
  const nodes = (selectedIds.length ? selectedIds : [pageId]).map((id) => graph.getNode(id));
  const [firstRows, ...otherRows] = nodes.map((node) => (node?.exportSettings ?? []).map(compactExportSetting));
  const formats = EXPORT_FORMAT_IDS.filter((id) => {
    if (!byFormat.get(id)?.scopes.includes(target.scope)) return false;
    if (selectedIds.length > 1 && SINGLE_LAYER_EXPORTS.has(id)) return false;
    const { exportsNode } = adapters.get(id);
    return !exportsNode || (target.scope === "selection" && nodes.every((node) => node && exportsNode(node)));
  });
  return {
    target,
    formats,
    settings: firstRows.map(normalizeExportSetting),
    exportable: firstRows.length > 0 && firstRows.every(({ format }) =>
      formats.includes(format) && isRunnable(format, target.scope, nodes)),
    mixed: otherRows.some((rows) => !isEqual(firstRows, rows)),
  };
}

const settingLabels = new Map([
  ["add", "Add export setting"], ["remove", "Remove export setting"],
  ["format", "Update export format"], ["scale", "Update export scale"],
]);

export function planExportSettingEdit(graph, projection, { target, op, index, format, scale }) {
  if (!isEqual(target, projection.target)) return { reason: "stale" };
  const label = settingLabels.get(op);
  const setting = projection.settings[index];
  if (!label || (op !== "add" && (!Number.isInteger(index) || !setting)) ||
      (op === "format" && !projection.formats.includes(format)) ||
      (op === "scale" && (!byFormat.get(setting.format).supportsScale || !Number.isFinite(scale))))
    return { reason: "invalid" };
  const changes = [];
  for (const id of target.scope === "page" ? [target.pageId] : target.nodeIds) {
    const node = graph.getNode(id);
    const rows = node.exportSettings;
    let exportSettings;
    if (op === "add") {
      const last = rows.at(-1);
      const nextFormat = last && projection.formats.includes(last.format) ? last.format : "png";
      exportSettings = [...rows, { format: nextFormat, scale: last ? clampExportScale(last.scale * 2) : 1 }];
    } else if (op === "remove") {
      exportSettings = rows.filter((_, i) => i !== index);
    } else {
      exportSettings = rows.map((row, i) => {
        if (i !== index) return row;
        if (op === "format") return { ...row, format };
        const { size, ...scalable } = row;
        return { ...scalable, scale: clampExportScale(scale) };
      });
    }
    if (!isEqual(rows, exportSettings)) changes.push([id, {
      exportSettings,
      pluginData: withPluginData(node.pluginData, OPEN_PENCIL_PLUGIN_DATA.exportSettings,
        exportSettings.length ? exportSettings : undefined),
    }]);
  }
  return { label, changes };
}

export function exportFileName(baseName, setting) {
  const normalized = normalizeExportSetting(setting);
  const adapter = exportAdapter(normalized.format);
  const size = normalized.size;
  const scale = normalized.scale;
  const marker = size ? `@${size.value}${size.type === "WIDTH" ? "w" : "h"}`
    : scale === undefined ? "" : `@${scale}x`;
  return fileName(baseName + (normalized.suffix ?? ""), {
    tail: marker + "." + adapter.extension,
    fallback: "Export",
  });
}

export function createExportEntryNamer() {
  const used = new Set();
  return (entry) => {
    const extension = entry.match(/\.[a-z\d_-]{1,15}$/i)?.[0] ?? "";
    const stem = entry.slice(0, entry.length - extension.length);
    const options = { tail: extension, fallback: "export" };
    const whole = fileName(stem, { ...options, shorten: false });
    let name = fileNameFits(whole) ? whole : fileName(stem, options);
    if (used.has(fileNameKey(name))) {
      const base = fileNameStem(stem, options);
      for (let i = 2; used.has(fileNameKey(name)); i++) name = `${base} (${i})${extension}`;
    }
    used.add(fileNameKey(name));
    return name;
  };
}

export function summarizeExportWarnings(files) {
  return files.flatMap(({ fileName, warnings }) => {
    const layers = [...new Set(warnings?.map(({ nodeName }) => nodeName))];
    return layers.length ? [{ fileName, layers }] : [];
  });
}

function exportBaseName(graph, target) {
  const id = target.scope === "node" ? target.nodeId
    : target.scope === "selection" && target.nodeIds.length === 1 ? target.nodeIds[0]
      : target.scope === "page" ? target.pageId : null;
  return graph.getNode(id)?.name ?? (target.scope === "page" ? "Page" : "Export");
}

// A host asks to cancel by message, which needs a turn of the event loop to arrive.
async function checkpoint(signal) {
  if (!signal) return;
  await new Promise((resolve) => setTimeout(resolve, 0));
  signal.throwIfAborted();
}

// Core takes no signal, so the step in progress finishes and its result is dropped.
async function cancellable(signal, work) {
  signal?.throwIfAborted();
  const result = await work();
  await checkpoint(signal);
  return result;
}

async function writeDrawing(graph, target, setting) {
  const result = await adapters.get(setting.format).exportContent({ graph, target });
  if (setting.format === "design-md") result.data = await nameDesignTable(graph, result.data);
  return {
    ...result,
    fileName: setting.format === "design-md" ? "DESIGN.md" : exportFileName(exportBaseName(graph, target), setting),
    warnings: result.warnings ?? [],
  };
}

function copyDrawingGraph(graph, target, pageId) {
  return extractExportGraph(graph, target.scope === "document" ? target : { scope: "page", pageId }).graph;
}

export async function exportPDF(graph, target, setting = {}, { signal } = {}) {
  const { pageId } = resolveExportTarget(graph, target);
  return cancellable(signal, () =>
    writeDrawing(copyDrawingGraph(graph, target, pageId), target, { ...setting, format: "pdf" }));
}

export async function exportFIG(graph, target, { signal } = {}) {
  resolveExportTarget(graph, target);
  const result = await cancellable(signal, () => adapters.get("fig").exportContent({ graph, target }));
  const file = {
    ...result,
    fileName: fileName(exportBaseName(graph, target), { tail: "." + result.extension, fallback: "Export" }),
    warnings: result.warnings ?? [],
  };
  return { ...file, warningSummary: summarizeExportWarnings([file]) };
}

export async function exportDrawio(graph, target, { signal } = {}) {
  resolveExportTarget(graph, target);
  const file = await cancellable(signal, () => writeDrawing(graph, target, { format: "drawio" }));
  return { ...file, warningSummary: summarizeExportWarnings([file]) };
}

export async function exportSVG(graph, target, setting = {}, { signal } = {}) {
  const { format, colorSpace, useAbsoluteBounds, svgIdAttribute } = normalizeExportSetting({ format: "svg", ...setting });
  if (format !== "svg") throw new Error(`Expected SVG export settings, got: ${format}`);
  resolveExportTarget(graph, target);
  const result = await cancellable(signal, () => svgFormat.exportContent({ graph, target }, {
    colorSpace, useAbsoluteBounds, layerIds: svgIdAttribute,
  }));
  return {
    ...result,
    fileName: exportFileName(exportBaseName(graph, target), { format: "svg", suffix: setting.suffix }),
    warnings: result.warnings ?? [],
  };
}

// A width or height fits the layers' bounds, as Core's Figma export API reads it.
async function rasterScale(graph, target, { scale, size }) {
  if (!size) return scale;
  const { pageId, nodeIds } = resolveExportTarget(graph, target);
  const bounds = await withHeadlessExport(async (renderer) => {
    await renderer.prepareForExport(graph, pageId, nodeIds);
    return withTextInkMeasurer((node) => renderer.measureTextInk(node), () => exportBounds(graph, nodeIds));
  });
  if (!bounds) throw new Error("Nothing to export");
  const extent = size.type === "WIDTH" ? bounds.maxX - bounds.minX : bounds.maxY - bounds.minY;
  let fitted = size.value / extent;
  if (!isValidExportScale(fitted)) throw new RangeError("Export size is out of range");
  // Core rounds the drawn size up, so rounding error would add a pixel.
  while (Math.ceil(extent * fitted) > Math.ceil(size.value)) fitted *= 1 - Number.EPSILON;
  return fitted;
}

async function exportRaster(graph, target, setting) {
  const normalized = normalizeExportSetting(setting);
  const { nodeIds } = resolveExportTarget(graph, target);
  // Core trims a page or document to what it draws, which would miss a requested width or height.
  const drawn = normalized.size ? { scope: "selection", nodeIds } : target;
  const result = await adapters.get(normalized.format).exportContent({ graph, target: drawn }, {
    scale: await rasterScale(graph, target, normalized),
    quality: normalized.quality,
  });
  return { ...result, fileName: exportFileName(exportBaseName(graph, target), normalized), warnings: result.warnings ?? [] };
}

const zipEntry = (data) => typeof data === "string" ? new TextEncoder().encode(data) : [data, { level: 0 }];

// HTML is no Export panel row in the source; its export command writes it. A deck page's whole
// content as a standalone page presents the deck.
export async function exportHTML(graph, target, { signal, ...options } = {}) {
  const { pageId } = resolveExportTarget(graph, target);
  const htmlName = exportFileName(exportBaseName(graph, target), { format: "html" });
  // Core links external files by a path made from this name, which a URL must read as written.
  const { data, mimeType, assets } = await cancellable(signal, () => adapters.get("html").exportContent(
    { graph: copyDrawingGraph(graph, target, pageId), target, fileName: htmlName.replace(/[#%?:]/g, "_") },
    options));
  const report = { warnings: [], warningSummary: [] };
  if (!assets.length) return { data, mimeType, fileName: htmlName, ...report };
  return {
    data: zipSync(Object.fromEntries([
      [htmlName, zipEntry(data)],
      ...assets.map(({ path, content }) => [path, zipEntry(content)]),
    ])),
    fileName: fileName(exportBaseName(graph, target), { tail: ".zip", fallback: "export" }),
    mimeType: "application/zip",
    ...report,
  };
}

export async function exportJSX(graph, target, { format = "jsx", signal } = {}) {
  if (format !== "jsx" && format !== "tailwind-jsx") throw new Error(`Unknown JSX export format: ${format}`);
  if (!exportAdapter(format).scopes.includes(target.scope))
    throw new Error(`${format} does not support ${target.scope} export`);
  resolveExportTarget(graph, target);
  const result = await cancellable(signal, () => adapters.get(format).exportContent({ graph, target }));
  return {
    ...result,
    fileName: exportFileName(exportBaseName(graph, target), { format }),
    warnings: [],
    warningSummary: [],
  };
}

// Code is no IO format in the source; its Code panel and export command generate these files.
export async function exportCode(graph, target, { framework = "html", styling = "css", signal } = {}) {
  if (!CODE_FRAMEWORKS.includes(framework)) throw new Error(`Unknown code framework: ${framework}`);
  if (!COMPONENT_STYLINGS.includes(styling)) throw new Error(`Unknown code styling: ${styling}`);
  const { nodeIds } = resolveExportTarget(graph, target);
  // Rebuilding a marked animation lays out its page, so Core draws copied layers.
  const { graph: drawn } = extractExportGraph(graph, { scope: "document" });
  Object.assign(drawn, { images: graph.images, variables: graph.variables, variableCollections: graph.variableCollections });
  const files = await cancellable(signal, () => layerCode(drawn, nodeIds, { framework, styling }));
  // HTML always has its page, which is empty when no layer is drawn.
  if (!files.some(({ content }) => content.length)) throw new Error("Nothing to export");
  const report = { warnings: [], warningSummary: [] };
  // Core can name a group's item component like a selected layer, and one file would replace the other.
  const written = new Map();
  for (const { path, content } of files) {
    const key = fileNameKey(path);
    if (written.has(key) && !isEqual(written.get(key), { path, content }))
      throw new Error(`Two layers generate the same file: ${path}. Rename one of them`);
    written.set(key, { path, content });
  }
  // Files import and point at each other by these paths, so they keep them.
  if (files.length === 1) {
    const [{ path, content }] = files;
    return { data: content, fileName: path, mimeType: path.endsWith(".html") ? "text/html" : "text/plain", ...report };
  }
  return {
    data: zipSync(Object.fromEntries(files.map(({ path, content }) => [path, zipEntry(content)]))),
    fileName: fileName(exportBaseName(graph, target), { tail: ".zip", fallback: "export" }),
    mimeType: "application/zip",
    ...report,
  };
}

// As the source Export button does: every row for each selected layer, zipped when there are several files.
export async function exportAssets(graph, target, settings, { signal } = {}) {
  signal?.throwIfAborted();
  const { pageId, nodeIds } = resolveExportTarget(graph, target);
  const nodes = nodeIds.map(id => graph.getNode(id));
  if (!settings.length || !settings.every(({ format }) => isRunnable(format, target.scope, nodes)))
    throw new Error("No supported export setting");
  const animation = settings.find(({ format }) => animationFormats.has(format));
  if (animation) {
    if (!byFormat.get(animation.format).scopes.includes(target.scope) || nodeIds.length !== 1)
      throw new Error("Lottie exports one layer at a time");
    if (!adapters.get(animation.format).exportsNode(graph.getNode(nodeIds[0])))
      throw new Error("Lottie exports a layer, not a page");
  }
  const targets = target.scope === "selection"
    ? target.nodeIds.map((nodeId) => ({ scope: "node", nodeId })) : [target];
  // Core lays out the page it draws. Draw a copy so that the saved positions stay.
  const rasterGraph = settings.some(({ format }) => adapters.get(format).category === "raster")
    ? extractExportGraph(graph, { scope: "page", pageId }).graph : null;
  const drawingGraph = settings.some(({ format }) => fixedDrawingFormats.has(format))
    ? (target.scope !== "document" && rasterGraph) || copyDrawingGraph(graph, target, pageId) : null;
  const bundleGraph = settings.some(({ format }) => format === "spec")
    ? extractExportGraph(graph, target).graph : null;
  if (bundleGraph) {
    bundleGraph.variables = graph.variables;
    bundleGraph.variableCollections = graph.variableCollections;
  }
  const files = [];
  for (const each of targets) {
    for (const setting of settings) {
      await checkpoint(signal);
      if (setting.format === "svg") files.push(await exportSVG(graph, each, setting));
      else if (setting.format === "drawio") files.push(await writeDrawing(graph, each, setting));
      else if (fixedDrawingFormats.has(setting.format)) files.push(await writeDrawing(drawingGraph, each, setting));
      else if (specFormats.has(setting.format)) {
        const source = setting.format === "spec" ? bundleGraph : graph;
        files.push(await writeDrawing(specReader(source, each.nodeId), each, setting));
      } else files.push(await exportRaster(rasterGraph, each, setting));
    }
  }
  await checkpoint(signal);
  if (files.length > 1) {
    const entryName = createExportEntryNamer();
    for (const file of files) file.fileName = entryName(file.fileName);
  }
  const report = {
    warnings: files.flatMap(({ warnings }) => warnings),
    warningSummary: summarizeExportWarnings(files),
  };
  if (files.length === 1) return { ...files[0], ...report };
  const baseNames = new Set(targets.map((each) => exportBaseName(graph, each)));
  return {
    data: zipSync(Object.fromEntries(files.map((file) => [file.fileName, zipEntry(file.data)]))),
    fileName: fileName(baseNames.size === 1 ? [...baseNames][0] : "export", { tail: ".zip", fallback: "export" }),
    mimeType: "application/zip",
    ...report,
  };
}
