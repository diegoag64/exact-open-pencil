import assert from "node:assert/strict";
import { BUILTIN_IO_FORMATS, IORegistry, figFormat, svgFormat } from "@open-pencil/core/io";
import { SceneGraph, setIdSession } from "@open-pencil/scene-graph";
import { DOMParser } from "@xmldom/xmldom";
import { bindDocument } from "../../engine/session.mjs";
import { writeExportSettingsFig } from "../../engine/archive.mjs";
import {
  EXPORT_ADAPTER_MATRIX,
  createExportEntryNamer,
  exportFileName,
  exportSVG,
  normalizeExportSetting,
  projectExportSettings,
  resolveExportTarget,
  summarizeExportWarnings,
} from "../../engine/export.mjs";

const args = process.argv.slice(2);
const negativeControl = args.includes("--negative-control");
const visualOut = args[0] === "--visual-out" ? args[1] : null;
const io = new IORegistry(BUILTIN_IO_FORMATS);
const paint = (r, g, b) => ({ type: "SOLID", color: { r, g, b, a: 1 }, opacity: 1, visible: true });
const white = paint(1, 1, 1);
const glass = { type: "GLASS", radius: 4, color: { r: 0, g: 0, b: 0, a: 0.5 },
  offset: { x: 0, y: 0 }, spread: 0, visible: true };

setIdSession(305);
const graph = new SceneGraph();
const first = graph.getPages()[0];
const second = graph.createNode("CANVAS", graph.rootId, { name: "Other page" });
const card = graph.createNode("FRAME", first.id, { name: "Export proof", x: 40, y: 24,
  width: 320, height: 180, fills: [paint(24 / 255, 36 / 255, 58 / 255)], effects: [glass] });
const label = graph.createNode("TEXT", card.id, { x: 24, y: 23, width: 270, height: 30,
  text: "Saved text & SVG", fontFamily: "Inter", fontSize: 22, fills: [white] });
const clip = graph.createNode("FRAME", card.id, { x: 24, y: 73, width: 100, height: 64,
  cornerRadius: 12, clipsContent: true });
graph.createNode("RECTANGLE", clip.id, { x: 12, y: 12, width: 114, height: 76,
  fills: [paint(1, 0.35, 0.4)] });
const masked = graph.createNode("FRAME", card.id, { x: 158, y: 73, width: 130, height: 64 });
graph.createNode("ELLIPSE", masked.id, { width: 118, height: 64, isMask: true, maskType: "ALPHA",
  fills: [white] });
graph.createNode("RECTANGLE", masked.id, { x: 16, width: 112, height: 64, fills: [paint(0.2, 0.82, 0.7)] });
const other = graph.createNode("RECTANGLE", second.id, { name: "Other panel", width: 60, height: 20,
  fills: [white] });

const documentTarget = { scope: "document" };
const pageTarget = { scope: "page", pageId: first.id };
const selectionTarget = { scope: "selection", nodeIds: [card.id] };
const nodeTarget = { scope: "node", nodeId: card.id };
const targets = [documentTarget, pageTarget, selectionTarget, nodeTarget];

for (const { scope } of targets) {
  assert.deepEqual(EXPORT_ADAPTER_MATRIX.filter(({ scopes }) => scopes.includes(scope)).map(({ format }) => format),
    io.listExportFormats(scope).map(({ id }) => id));
}
const metadata = (format) => EXPORT_ADAPTER_MATRIX.find((entry) => entry.format === format);
assert.deepEqual(metadata("svg"), {
  format: "svg", scopes: ["document", "page", "selection", "node"],
  supportsScale: false, supportsQuality: false, supportsColorSpace: true, fixedSize: true,
  extension: "svg", mimeType: "image/svg+xml",
});
assert.equal(metadata("jpg").mimeType, "image/jpeg");
assert.equal(metadata("webp").supportsQuality, true);
assert.equal(metadata("png").supportsQuality, false);
assert.deepEqual(normalizeExportSetting(), { format: "png", scale: 1 });
assert.deepEqual(normalizeExportSetting({ format: "jpg", scale: 5000, quality: 75, colorProfile: "SRGB" }),
  { format: "jpg", scale: 1024, quality: 75 });
assert.deepEqual(normalizeExportSetting({ format: "png", scale: NaN, quality: 75 }),
  { format: "png", scale: 1 });
assert.deepEqual(normalizeExportSetting({ format: "png", size: { type: "WIDTH", value: 320 }, scale: 2 }),
  { format: "png", size: { type: "WIDTH", value: 320 } });
assert.deepEqual(normalizeExportSetting({ format: "svg", scale: 2, quality: 75, colorProfile: "DISPLAY_P3_V4",
  useAbsoluteBounds: true, svgOutlineText: false, svgIdAttribute: true }),
{ format: "svg", colorSpace: "display-p3", useAbsoluteBounds: true, svgOutlineText: false, svgIdAttribute: true });
const pageProjection = projectExportSettings(graph, first.id);
assert.deepEqual(pageProjection.target, pageTarget);
assert.deepEqual(pageProjection.settings, []);
for (const format of ["fig", "jsx", "md"]) assert(!pageProjection.formats.includes(format));
assert(pageProjection.formats.includes("svg"));
const spec = graph.createNode("SPEC", second.id);
assert(projectExportSettings(graph, second.id, [spec.id]).formats.includes("md"));
assert(!projectExportSettings(graph, second.id, [spec.id, other.id]).formats.includes("md"));
const otherSpec = graph.createNode("SPEC", second.id);
for (const [pageId, nodeIds, singleLayerFormats, refusal] of [
  [first.id, [card.id, label.id], ["lottie", "dotlottie"], /Lottie exports one layer at a time/],
  [second.id, [spec.id, otherSpec.id], ["md", "design-md", "spec"], /Only a spec exports as/],
]) {
  const single = projectExportSettings(graph, pageId, [nodeIds[0]]);
  const combined = projectExportSettings(graph, pageId, nodeIds);
  for (const format of singleLayerFormats) {
    await assert.rejects(io.exportContent(format, { graph, target: combined.target }), refusal);
    assert(single.formats.includes(format), `${format} is available for one eligible layer`);
    assert(!combined.formats.includes(format), `${format} cannot export a combined selection`);
  }
  assert(combined.formats.includes("svg"));
}
graph.updateNode(card.id, { exportSettings: [{ format: "png", scale: 1 }] });
graph.updateNode(label.id, { exportSettings: [{ format: "png", scale: 1, contentsOnly: true }] });
assert.equal(projectExportSettings(graph, first.id, [card.id, label.id]).mixed, false);
graph.updateNode(label.id, { exportSettings: [{ format: "png", scale: 1, colorProfile: "DISPLAY_P3_V4" }] });
const mixedProfiles = projectExportSettings(graph, first.id, [card.id, label.id]);
assert.deepEqual(mixedProfiles.settings, [{ format: "png", scale: 1 }]);
assert.equal(mixedProfiles.mixed, true, "different saved profiles are mixed even when the adapter omits color space");
graph.updateNode(label.id, { exportSettings: [{ format: "svg", scale: 1 }] });
assert.equal(projectExportSettings(graph, first.id, [card.id, label.id]).mixed, true);
console.log("PASS adapter matrix, normalized settings, and mixed rows");

for (const target of targets) assert.deepEqual(resolveExportTarget(graph, target), {
  pageId: first.id, nodeIds: [card.id],
});
assert.deepEqual(resolveExportTarget(graph, { scope: "page", pageId: second.id }), {
  pageId: second.id, nodeIds: [other.id, spec.id, otherSpec.id],
});
assert.deepEqual(resolveExportTarget(graph, { scope: "selection", nodeIds: [label.id, card.id] }), {
  pageId: first.id, nodeIds: [label.id, card.id],
});
for (const [target, message] of [
  [{ scope: "selection", nodeIds: [] }, /Nothing to export/],
  [{ scope: "selection", nodeIds: [card.id, other.id] }, /Export selection must stay on a single page/],
  [{ scope: "page", pageId: card.id }, /Nothing to export/],
  [{ scope: "node", nodeId: "missing" }, /Nothing to export/],
]) {
  assert.throws(() => resolveExportTarget(graph, target), message);
  await assert.rejects(exportSVG(graph, target), message);
}
assert.throws(() => normalizeExportSetting({ format: "unknown" }), /Unknown export format: unknown/);
await assert.rejects(exportSVG(graph, nodeTarget, { format: "unknown" }), /Unknown export format: unknown/);
console.log("PASS four target scopes; empty, missing, cross-page, and unknown-format refusals");

assert.equal(exportFileName("Card", { format: "png", scale: 2 }), "Card@2x.png");
assert.equal(exportFileName("Card", { format: "png", size: { type: "WIDTH", value: 320 } }), "Card@320w.png");
assert.equal(exportFileName("Card", { format: "svg", scale: 2, suffix: "/dark" }), "Card_dark.svg");
assert.equal(exportFileName("...", { format: "svg" }), "Export.svg");
const entry = createExportEntryNamer();
assert.deepEqual(["Card.svg", "card.svg", "card (2).svg", "../unsafe.svg", "Café.svg", "Cafe\u0301.svg"].map(entry),
  ["Card.svg", "card (2).svg", "card (2) (2).svg", "_unsafe.svg", "Café.svg", "Café (2).svg"]);
const longName = "🟦".repeat(100) + ".svg";
const [longFirst, longSecond] = [entry(longName), entry(longName)];
assert.notEqual(longFirst, longSecond);
for (const name of [longFirst, longSecond]) assert(Buffer.byteLength(name) <= 255);
console.log("PASS export filenames and collision-safe package entries");

const setting = { useAbsoluteBounds: true, svgIdAttribute: true };
const results = [];
for (const target of targets) {
  const result = await exportSVG(graph, target, setting);
  const expected = await svgFormat.exportContent({ graph, target }, { useAbsoluteBounds: true, layerIds: true });
  const warnings = negativeControl ? [] : result.warnings;
  assert.deepEqual(warnings.map(({ code, effect, nodeId, nodeName }) => ({ code, effect, nodeId, nodeName })),
    [{ code: "unsupported-effect", effect: "GLASS", nodeId: card.id, nodeName: "Export proof" }],
    "visible GLASS must retain Core's structured warning");
  assert.deepEqual(warnings, expected.warnings);
  assert.equal(result.data, expected.data);
  results.push(result);
}
assert.deepEqual(results.map(({ fileName }) => fileName), ["Export.svg", "Page 1.svg", "Export proof.svg", "Export proof.svg"]);
const result = results.at(-1);
assert.deepEqual(summarizeExportWarnings([result, { ...result, warnings: [] }, { ...result, warnings: [...result.warnings, ...result.warnings] }]),
  [{ fileName: result.fileName, layers: ["Export proof"] }, { fileName: result.fileName, layers: ["Export proof"] }]);
graph.updateNode(card.id, { effects: [{ ...glass, visible: false }] });
assert.deepEqual((await exportSVG(graph, nodeTarget)).warnings, []);
const svgOptions = { useAbsoluteBounds: true, layerIds: true };
const documentSVG = await svgFormat.exportContent({ graph, target: documentTarget }, svgOptions);
for (const target of [
  { scope: "page", pageId: second.id },
  { scope: "selection", nodeIds: [label.id, clip.id] },
  { scope: "node", nodeId: other.id },
]) {
  const expected = await svgFormat.exportContent({ graph, target }, svgOptions);
  assert.notEqual(expected.data, documentSVG.data);
  assert.equal((await exportSVG(graph, target, setting)).data, expected.data, target.scope);
}
console.log("PASS SVG bytes match Core on distinct targets; warning identity is preserved and hidden GLASS emits none");

function assertCardStructure(result) {
  const root = new DOMParser().parseFromString(result.data, "image/svg+xml").documentElement;
  assert.equal(root.getAttribute("viewBox"), "0 0 320 180");
  assert.equal(root.getElementsByTagName("text")[0].textContent, "Saved text & SVG");
  assert(root.getElementsByTagName("clipPath").length > 0, "missing clip path");
  assert(root.getElementsByTagName("mask").length > 0, "missing alpha mask");
}
assertCardStructure(result);
const saved = await figFormat.writeDocument(graph);
const { graph: reopened } = await figFormat.readDocument({ data: saved.data });
assertCardStructure(await exportSVG(reopened, documentTarget, setting));
const p3 = await exportSVG(graph, nodeTarget, normalizeExportSetting({ format: "svg", colorProfile: "DISPLAY_P3_V4" }));
assert.match(p3.data, /color\(display-p3\b/);
console.log("PASS SVG text, 320×180 bounds, clip path, and alpha mask after FIG reopen; Display P3 conversion");

const session = bindDocument("exports", graph);
const view = session.attach("canvas");
const reader = session.attach("reader", "read");
const apply = intent => view.apply(view.request(intent));
const edit = (op, options) => apply({
  kind: "exportSetting", target: view.snapshot().exportSettings.target, op, ...options,
});
assert.deepEqual(view.snapshot().exportSettings, { ...projectExportSettings(graph, first.id), warnings: [] },
  "initial workspace session must project the active page's settings");
assert.equal(edit("add").dirty, true);
assert.equal(edit("format", { index: 0, format: "svg" }).exportSettings.settings[0].format, "svg");
assert.equal((await view.exportCurrentSVG(0)).fileName, exportFileName(first.name, { format: "svg" }));
assert.equal(apply({ kind: "select", ids: [card.id] }).exportSettings.target.nodeIds[0], card.id);
const cardTarget = view.snapshot().exportSettings.target;
const add = { kind: "exportSetting", target: cardTarget, op: "add" };
assert.equal(reader.apply(reader.request(add)).reason, "forbidden");
assert.equal(edit("format", { index: 99, format: "svg" }).reason, "invalid");
assert.equal(edit("format", { index: 0, format: "html" }).reason, "invalid");
assert.equal(edit("add").exportSettings.settings.at(-1).format, graph.getNode(card.id).exportSettings.at(-2).format);
const index = view.snapshot().exportSettings.settings.length - 1;
assert.equal(edit("format", { index, format: "png" }).exportSettings.settings[index].format, "png");
assert.equal(edit("scale", { index, scale: 2 }).exportSettings.settings[index].scale, 2);
assert.equal(edit("format", { index, format: "svg" }).exportSettings.settings[index].format, "svg");
graph.updateNode(card.id, { effects: [glass] });
const workspaceSVG = await view.exportCurrentSVG(index);
assertCardStructure(workspaceSVG);
assert.deepEqual(workspaceSVG.warnings, result.warnings);
assert.deepEqual(workspaceSVG.warningSummary, summarizeExportWarnings([workspaceSVG]));
assert.deepEqual(view.snapshot().exportSettings.warnings, workspaceSVG.warnings);
assert.equal(edit("remove", { index }).exportSettings.settings.length, index);
assert.deepEqual(view.snapshot().exportSettings.warnings, []);
assert.equal(apply({ kind: "undo" }).exportSettings.settings[index].format, "svg");
assert.equal(apply({ kind: "redo" }).exportSettings.settings.length, index);
assert.equal(apply({ kind: "undo" }).exportSettings.settings[index].format, "svg");
const reopenedExport = (await figFormat.readDocument({ data: (await writeExportSettingsFig(graph)).data })).graph;
const reopenedPage = reopenedExport.getPages()[0];
const reopenedCard = reopenedExport.getChildren(reopenedPage.id).find(node => node.name === card.name);
assert.equal(projectExportSettings(reopenedExport, reopenedPage.id).settings[0].format, "svg");
assert.equal(projectExportSettings(reopenedExport, reopenedPage.id, [reopenedCard.id]).settings[index].format, "svg");
assert.equal(apply({ kind: "select", ids: [] }).exportSettings.target.scope, "page");
assert.equal(apply(add).reason, "stale");
assert.equal(apply({ kind: "page", id: second.id }).exportSettings.settings.length, 0);
await assert.rejects(view.exportCurrentSVG(0), /No SVG export setting/);
session.close();
console.log("PASS session page/selection settings, access, undo/redo, FIG reopen, and SVG warnings");

const fixture = new SceneGraph();
fixture.createNode("RECTANGLE", fixture.getPages()[0].id, { name: "Export card",
  x: 24, y: 24, width: 160, height: 96, fills: [paint(0.2, 0.82, 0.7)], effects: [glass] });
await Bun.write("workspace.fig", (await figFormat.writeDocument(fixture)).data);

if (visualOut) {
  const { chromium } = await import("@playwright/test");
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 320, height: 180 }, deviceScaleFactor: 2 });
    const url = "data:image/svg+xml;base64," + Buffer.from(workspaceSVG.data).toString("base64");
    await page.setContent(`<body style="margin:0"><img src="${url}" style="display:block"></body>`);
    const pixels = await page.evaluate(async () => {
      const image = document.querySelector("img");
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = image.width;
      canvas.height = image.height;
      const context = canvas.getContext("2d");
      context.drawImage(image, 0, 0);
      return [[90, 105], [130, 105], [215, 105], [282, 105]].map(([x, y]) =>
        [...context.getImageData(x, y, 1, 1).data]);
    });
    assert.deepEqual(pixels, [[255, 89, 102, 255], [24, 36, 58, 255], [51, 209, 179, 255], [24, 36, 58, 255]]);
    await page.locator("img").screenshot({ path: visualOut });
    console.log("PASS headless Chrome clip/mask pixel samples; captured 640×360 PNG");
  } finally {
    await browser.close();
  }
}
console.log("6 export checks passed");
