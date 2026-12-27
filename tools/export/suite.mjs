import assert from "node:assert/strict";
import { realpath } from "node:fs/promises";
import { resolve } from "node:path";
import { BUILTIN_IO_FORMATS, IORegistry, figFormat, svgFormat } from "@open-pencil/core/io";
import { SceneGraph, setIdSession } from "@open-pencil/scene-graph";
import { IDENTITY_GRADIENT_TRANSFORM } from "@open-pencil/scene-graph/gradient";
import { computeImageHash } from "@open-pencil/scene-graph/images";
import { createSlide, createSlideGrid, createSlideRow, defaultSlideSettings } from "@open-pencil/scene-graph/slides";
import { easingPreset } from "@open-pencil/scene-graph/variables";
import { DOMParser } from "@xmldom/xmldom";
import { getCanvasKit } from "@open-pencil/core/canvaskit";
import { unzipSync } from "fflate";
import { bindDocument } from "../../engine/session.mjs";
import { writeExportSettingsFig } from "../../engine/archive.mjs";
import {
  EXPORT_ADAPTER_MATRIX,
  createExportEntryNamer,
  exportAssets,
  exportFileName,
  exportHTML,
  exportPDF,
  exportSVG,
  normalizeExportSetting,
  projectExportSettings,
  resolveExportTarget,
  summarizeExportWarnings,
} from "../../engine/export.mjs";
import { readPDF } from "./pdf.mjs";
import { readPPTX } from "./pptx.mjs";
import { readDotLottie, readLottie } from "./lottie.mjs";
import { verifyJSX } from "./jsx.mjs";
import { verifyCode } from "./code.mjs";
import { verifyDocuments } from "./documents.mjs";
import { verifyCancellation } from "./cancel.mjs";

const args = process.argv.slice(2);
const negativeControl = args.includes("--negative-control");
const pdfNegativeControl = args.includes("--pdf-negative-control");
const visualOut = args[0] === "--visual-out" ? args[1] : null;
const io = new IORegistry(BUILTIN_IO_FORMATS);
const coveredPairs = new Set();
const covered = (format, target) => coveredPairs.add(`${format}/${target.scope}`);
await verifyDocuments(io, args.includes("--drawio-negative-control"), covered);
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
const releaseSpec = graph.createNode("SPEC", first.id, { name: "Release spec" });
const mixedSpecTarget = { scope: "selection", nodeIds: [releaseSpec.id, card.id] };
for (const format of ["md", "design-md", "spec"]) {
  const settings = [{ format, scale: 1 }];
  graph.updateNode(releaseSpec.id, { exportSettings: settings });
  const single = projectExportSettings(graph, first.id, [releaseSpec.id]);
  assert.equal(single.exportable, true, format);
  const mixed = projectExportSettings(graph, first.id, mixedSpecTarget.nodeIds);
  assert.equal(mixed.exportable, false, format);
  assert.equal(mixed.formats.includes(format), false, format);
  assert.deepEqual(mixed.settings, single.settings);
  await assert.rejects(exportAssets(graph, mixedSpecTarget, settings), /No supported export setting/);
}
graph.deleteNode(releaseSpec.id);
const markdown = "# Release\n\nReady to export.\n";
const { graph: specGraph } = await io.readDocument({ name: "Release.md", data: new TextEncoder().encode(markdown) });
const specNode = specGraph.getChildren(specGraph.getPages()[0].id)[0];
for (const [format, name] of [["design-md", "DESIGN.md"], ["md", "Release.md"], ["spec", "Release.spec.json"]]) {
  for (const target of [{ scope: "node", nodeId: specNode.id }, { scope: "selection", nodeIds: [specNode.id] }]) {
    const file = await exportAssets(specGraph, target, [{ format }]);
    const reference = await io.exportContent(format, { graph: specGraph, target });
    assert.equal(file.fileName, name);
    assert.equal(file.data, reference.data);
    assert.match(format === "spec" ? JSON.parse(file.data).markdown : file.data, /Ready to export/);
    covered(format, target);
  }
}
console.log("PASS Markdown, DESIGN.md and spec bundle artifacts match Core");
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
  assertCardStructure(result);
  covered("svg", target);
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
assert.equal((await view.exportCurrent()).fileName, exportFileName(first.name, { format: "svg" }));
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
const workspacePackage = await view.exportCurrent();
assert.equal(workspacePackage.fileName, "Export proof.zip");
const entries = unzipSync(workspacePackage.data);
assert.deepEqual(Object.keys(entries), ["Export proof@1x.png", "Export proof.svg"]);
const workspaceSVG = { data: new TextDecoder().decode(entries["Export proof.svg"]) };
assertCardStructure(workspaceSVG);
assert.deepEqual(workspacePackage.warnings, result.warnings);
assert.deepEqual(workspacePackage.warningSummary, [{ fileName: "Export proof.svg", layers: ["Export proof"] }]);
assert.deepEqual(view.snapshot().exportSettings.warnings, workspacePackage.warnings);
const beforeOneOff = view.snapshot();
const oneOff = await view.exportCurrent(cardTarget, "SVG");
assert.equal(oneOff.fileName, "Export proof.svg");
assert.equal(oneOff.mimeType, "image/svg+xml");
assertCardStructure(oneOff);
assert.deepEqual(oneOff.warningSummary, workspacePackage.warningSummary);
const afterOneOff = view.snapshot();
for (const key of ["revision", "dirty", "undo", "redo", "exportSettings"])
  assert.deepEqual(afterOneOff[key], beforeOneOff[key], key);
await assert.rejects(view.exportCurrent({ scope: "selection", nodeIds: [first.id] }, "SVG"), /stale/);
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
await assert.rejects(view.exportCurrent(view.snapshot().exportSettings.target, "SVG"), /one selected layer/);
assert.equal(apply(add).reason, "stale");
assert.equal(apply({ kind: "page", id: second.id }).exportSettings.settings.length, 0);
await assert.rejects(view.exportCurrent(), /No supported export setting/);
session.close();
console.log("PASS session page/selection settings, access, undo/redo, FIG reopen, and SVG warnings");

const ck = await getCanvasKit();
function decode(bytes) {
  const image = ck.MakeImageFromEncoded(bytes);
  assert(image, "image must decode");
  const width = image.width(), height = image.height();
  const pixels = image.readPixels(0, 0, { width, height, colorType: ck.ColorType.RGBA_8888,
    alphaType: ck.AlphaType.Unpremul, colorSpace: ck.ColorSpace.SRGB });
  image.delete();
  return { width, height, pixels, pixel: (x, y) => [...pixels.slice((y * width + x) * 4, (y * width + x) * 4 + 4)] };
}
const one = (target, row) => exportAssets(graph, target, [row]);
const before = JSON.stringify([...graph.getAllNodes()]);
if (pdfNegativeControl) graph.updateNode(label.id, { visible: false });
for (const target of targets) {
  const file = await one(target, { format: "pdf", scale: 2 });
  assert.equal(file.mimeType, "application/pdf");
  assert.equal(file.fileName, `${target.scope === "document" ? "Export" : target.scope === "page" ? first.name : card.name}.pdf`);
  const pdf = readPDF(file.data);
  assert.deepEqual(pdf.pages.map(({ box }) => box), [[0, 0, 320, 180]], target.scope);
  assert.match(pdf.pages[0].content, /\bBT\b[\s\S]*\bT[Jj]\b/, "PDF must draw the saved text");
  assert.match(pdf.objects, /\/FontFile2\b/);
  assert.match(pdf.streams, /beginbfchar[\s\S]*<0053>[\s\S]*endbfchar/, "PDF font maps saved text to Unicode");
  assert.deepEqual(file.warnings, []);
  const core = await io.exportContent("pdf", { graph, target });
  assert.deepEqual(pdf.pages, readPDF(core.data).pages, target.scope);
  covered("pdf", target);
}
assert.equal(JSON.stringify([...graph.getAllNodes()]), before);
assert.deepEqual(readPDF((await exportPDF(graph, { scope: "page", pageId: second.id })).data)
  .pages.map(({ box }) => box), [[0, 0, 60, 20]]);
const combinedCard = graph.createNode("RECTANGLE", first.id, { x: 400, y: 24, width: 40, height: 20, fills: [white] });
const combinedTarget = { scope: "selection", nodeIds: [card.id, combinedCard.id] };
assert.deepEqual(readPDF((await exportPDF(graph, combinedTarget)).data).pages.map(({ box }) => box), [[0, 0, 400, 180]]);
graph.deleteNode(combinedCard.id);
const deck = new SceneGraph();
const slides = (page, widths) => {
  const row = createSlideRow(deck, createSlideGrid(deck, page.id).id);
  return widths.map(width => {
    const slide = createSlide(deck, row.id);
    deck.updateNode(slide.id, { width, height: 100 });
    return slide;
  });
};
const cover = deck.getPages()[0];
const [opening, skipped] = slides(cover, [120, 130]);
deck.updateNode(skipped.id, { slide: { ...defaultSlideSettings(), skipped: true } });
const conclusion = deck.addPage("Conclusion");
const [closing] = slides(conclusion, [150]);
const pageBoxes = data => readPDF(data).pages.map(({ box }) => box);
for (const [target, boxes] of [
  [documentTarget, [[0, 0, 120, 100], [0, 0, 150, 100]]],
  [{ scope: "page", pageId: cover.id }, [[0, 0, 120, 100]]],
  [{ scope: "node", nodeId: skipped.id }, [[0, 0, 130, 100]]],
]) {
  const base = await io.getFormat("pdf").exportContent({ graph: deck, target });
  assert.deepEqual(pageBoxes(base.data), boxes);
  assert.deepEqual(pageBoxes((await exportAssets(deck, target, [{ format: "pdf" }])).data), boxes);
}
console.log("PASS PDF scopes, MediaBoxes, embedded searchable text, and Core slide ordering and skips");

const expectedSlides = [["Opening & goals", false], ["Skipped", true], ["Closing <summary>", false]];
for (const [index, slide] of [opening, skipped, closing].entries()) {
  deck.createNode("TEXT", slide.id, { x: 8, y: 8, width: 100, height: 30,
    text: expectedSlides[index][0], fontFamily: "Inter", fontSize: 12, fills: [paint(0, 0, 0)] });
}
const geometryBeforePPTX = JSON.stringify([...deck.getAllNodes()]);
const pptx = { format: "pptx", scale: 2, suffix: "-slides" };
const titles = data => readPPTX(data).map(({ text, hidden }) => [text, hidden]);
for (const [target, baseName, expected] of [
  [documentTarget, "Export", expectedSlides],
  [{ scope: "page", pageId: cover.id }, cover.name, expectedSlides.slice(0, 2)],
  [{ scope: "selection", nodeIds: [skipped.id] }, skipped.name, expectedSlides.slice(1, 2)],
  [{ scope: "node", nodeId: skipped.id }, skipped.name, expectedSlides.slice(1, 2)],
]) {
  const base = await io.getFormat("pptx").exportContent({ graph: deck, target });
  assert.deepEqual(titles(base.data), expected);
  const file = await exportAssets(deck, target, [pptx]);
  assert.equal(file.mimeType, "application/vnd.openxmlformats-officedocument.presentationml.presentation");
  assert.equal(file.fileName, `${baseName}-slides.pptx`);
  assert.deepEqual(titles(file.data), expected);
  assert.deepEqual(file.warnings, []);
  covered("pptx", target);
}
assert.equal(JSON.stringify([...deck.getAllNodes()]), geometryBeforePPTX);
console.log("PASS PPTX scopes match Core, including deck order across pages, hidden skipped slides and editable text");

const show = new SceneGraph();
const showPage = show.getPages()[0];
show.updateNode(showPage.id, { name: "Deck" });
const grid = createSlideGrid(show, showPage.id);
const showRows = [createSlideRow(show, grid.id), createSlideRow(show, grid.id)];
const addSlide = (row, text, color, changes = {}) => {
  const slide = createSlide(show, row.id);
  show.updateNode(slide.id, { width: 320, height: 180, fills: [paint(...color)], ...changes });
  show.createNode("TEXT", slide.id, { x: 16, y: 16, width: 288, height: 60, text,
    fontFamily: "Inter", fontSize: 14, fills: [white] });
  return slide;
};
// The last row is filled first, so presentation order differs from creation order.
const markup = `</script><script>window.injected=1</script><img src=x onerror="window.injected=2">`;
const third = addSlide(showRows[1], markup, [0.1, 0.2, 0.5]);
const opener = addSlide(showRows[0], "Opener", [0.5, 0.1, 0.1]);
addSlide(showRows[0], "Skipped", [0, 0, 0],
  { slide: { ...defaultSlideSettings(), skipped: true } });
addSlide(showRows[0], "Hidden", [0, 0, 0], { visible: false });
const middle = addSlide(showRows[0], "Middle", [0.1, 0.4, 0.2]);
const swatch = graph.createNode("RECTANGLE", first.id, { width: 8, height: 8, fills: [paint(1, 0.8, 0)] });
const picture = (await one({ scope: "node", nodeId: swatch.id }, { format: "png", scale: 1 })).data;
graph.deleteNode(swatch.id);
show.images.set("picture", picture);
show.createNode("RECTANGLE", opener.id, { x: 16, y: 96, width: 64, height: 64,
  fills: [{ type: "IMAGE", imageHash: "picture", imageScaleMode: "FILL", color: { r: 0, g: 0, b: 0, a: 1 },
    opacity: 1, visible: true }] });

const showTarget = { scope: "page", pageId: showPage.id };
const savedShow = JSON.stringify([...show.getAllNodes()]);
const presented = [opener.id, middle.id, third.id];
const slideIds = html => [...html.matchAll(/<section class="op-deck-slide[^>]*><[^>]*data-open-pencil-node-id="([^"]+)"/g)]
  .map(([, id]) => id);
const deckHTML = await exportHTML(show, showTarget, { html: "standalone" });
assert.equal(deckHTML.fileName, "Deck.html");
assert.equal(deckHTML.mimeType, "text/html");
assert.equal(deckHTML.data, (await io.exportContent("html",
  { graph: show, target: showTarget, fileName: "Deck.html" }, { html: "standalone" })).data);
assert.deepEqual(slideIds(deckHTML.data), presented, "deck order, without skipped and hidden slides");
assert.equal(deckHTML.data.match(/<script/g).length, 1, "design text must not add a script");
assert(deckHTML.data.includes(Buffer.from(picture).toString("base64")), "the page must embed its picture");
covered("html", showTarget);
const documentHTML = await exportHTML(show, documentTarget, { html: "standalone" });
assert.equal(documentHTML.data, (await io.exportContent("html",
  { graph: show, target: documentTarget }, { html: "standalone" })).data);
assert.equal(documentHTML.data, deckHTML.data, "the document's first page must present the same deck");
covered("html", documentTarget);

const externalDeck = await exportHTML(show, showTarget, { html: "standalone", assets: "external" });
assert.equal(externalDeck.fileName, "Deck.zip");
assert.equal(externalDeck.mimeType, "application/zip");
const site = unzipSync(externalDeck.data);
const [pageEntry, ...assetNames] = Object.keys(site);
assert.equal(pageEntry, "Deck.html");
assert(assetNames.every(name => name.startsWith("Deck.assets/")), `assets beside the page: ${assetNames}`);
const sitePage = new TextDecoder().decode(site[pageEntry]);
assert.deepEqual(slideIds(sitePage), presented);
const bundled = assetNames.filter(name => Buffer.from(site[name]).equals(Buffer.from(picture)));
assert.equal(bundled.length, 1, "the package must hold the picture's bytes");
const stylesheet = "Deck.assets/openpencil.css";
assert(assetNames.includes(stylesheet) && sitePage.includes(stylesheet), "the page must link its stylesheet");

const source = resolve(await realpath("node_modules"), "..");
const { fakeGoogleFonts } = await import(resolve(source, "packages/core/tests/helpers/google-fonts.ts"));
const fontBytes = await Bun.file(resolve(source, "packages/core/assets/InterVariable.ttf")).arrayBuffer();
const { fetch: fetchFonts } = fakeGoogleFonts([{
  family: "Inter", files: [{ url: "https://fonts.gstatic.com/s/test/inter.ttf", data: fontBytes, subset: "latin" }],
}]);
const originalFetch = globalThis.fetch;
try {
  globalThis.fetch = fetchFonts;
  const options = { html: "standalone", assets: "external", fonts: "assets" };
  const fontDeck = await exportHTML(show, showTarget, options);
  const core = await io.exportContent("html", { graph: show, target: showTarget, fileName: pageEntry }, options);
  assert.deepEqual([fontDeck.fileName, fontDeck.mimeType], ["Deck.zip", "application/zip"]);
  const files = unzipSync(fontDeck.data);
  assert.deepEqual(files, { [pageEntry]: new TextEncoder().encode(core.data),
    ...Object.fromEntries(core.assets.map(({ path, content }) =>
      [path, typeof content === "string" ? new TextEncoder().encode(content) : content])) });
  const font = "Deck.assets/fonts/inter-400-normal.ttf";
  assert.deepEqual(files[font], new Uint8Array(fontBytes), "ZIP must contain the provider's font");
  assert.match(new TextDecoder().decode(files[stylesheet]), /@font-face\s*\{[^}]*url\(["']?fonts\/inter-400-normal\.ttf/);
  await Bun.write("deck-fonts.zip", fontDeck.data);
} finally {
  globalThis.fetch = originalFetch;
}
console.log("PASS HTML font ZIP matches Core; stylesheet points to the bundled Inter file");

for (const [target, options] of [
  [{ scope: "node", nodeId: middle.id }, { html: "standalone" }],
  [{ scope: "selection", nodeIds: [opener.id, middle.id] }, { html: "standalone" }],
  [showTarget, {}],
]) {
  const { data } = await exportHTML(show, target, options);
  assert(!data.includes("op-deck"), "only a whole deck as a standalone page presents it");
  assert.equal(data.startsWith("<!doctype html>"), options.html === "standalone");
  assert.equal(data, (await io.exportContent("html", { graph: show, target }, options)).data);
  if (target.scope === "node" || target.scope === "selection") {
    assert(data.includes("Middle"));
    assert.equal(data.includes("Opener"), target.scope === "selection");
    await Bun.write(`html-${target.scope}.html`, data);
    covered("html", target);
  }
}
// A layer name can hold characters a URL reads as more than a path.
show.updateNode(showPage.id, { name: "Deck #1 100%" });
const punctuated = await exportHTML(show, showTarget, { html: "standalone", assets: "external" });
const punctuatedSite = unzipSync(punctuated.data);
const [punctuatedEntry, ...punctuatedAssets] = Object.keys(punctuatedSite);
const punctuatedPage = new TextDecoder().decode(punctuatedSite[punctuatedEntry]);
for (const [, link] of punctuatedPage.matchAll(/ (?:href|src)="([^"]+)"/g)) {
  const { pathname } = new URL(link, "https://deck.invalid/");
  assert(punctuatedAssets.includes(decodeURIComponent(pathname.slice(1))), `the package must hold ${link}`);
}
show.updateNode(showPage.id, { name: "Deck" });
await assert.rejects(exportHTML(show, { scope: "selection", nodeIds: [] }), /Nothing to export/);
await assert.rejects(exportHTML(show, { scope: "selection", nodeIds: [opener.id, card.id] }), /Nothing to export|single page/);
assert.equal(JSON.stringify([...show.getAllNodes()]), savedShow, "HTML export must not edit the deck");
await Bun.write("deck.html", deckHTML.data);
await Bun.write("deck.zip", externalDeck.data);
await Bun.write("deck.json", JSON.stringify({ presented }));
console.log("PASS HTML deck matches Core, keeps slide order, inert text and bundled assets, inline or packaged");

for (const target of targets) {
  const file = await one(target, { format: "png", scale: 2 });
  assert.equal(file.mimeType, "image/png");
  assert.equal(file.fileName, `${target.scope === "document" ? "Export" : target.scope === "page" ? first.name : card.name}@2x.png`);
  const image = decode(file.data);
  assert.deepEqual([image.width, image.height], [640, 360], target.scope);
  assert.deepEqual([[90, 105], [130, 105], [215, 105], [282, 105]].map(([x, y]) => image.pixel(x * 2, y * 2)),
    [[255, 89, 102, 255], [24, 36, 58, 255], [51, 209, 179, 255], [24, 36, 58, 255]], "clip and mask pixels");
  let ink = 0;
  for (let y = 46; y < 106; y++) for (let x = 48; x < 588; x++) if (image.pixel(x, y)[0] > 200) ink++;
  assert(ink > 500, `saved text must be drawn, found ${ink} light pixels`);
}
const rasterPixels = bytes => {
  const { width, height, pixels } = decode(bytes);
  return [width, height, pixels];
};
for (const [format, mimeType] of [["png", "image/png"], ["jpg", "image/jpeg"], ["webp", "image/webp"]]) {
  for (const target of [
    documentTarget,
    { scope: "page", pageId: second.id },
    { scope: "selection", nodeIds: [label.id, clip.id] },
    nodeTarget,
  ]) {
    if (args.includes("--matrix-negative-control") && format === "jpg" && target.scope === "page") continue;
    const options = { scale: 2, ...(format === "png" ? {} : { quality: 80 }) };
    // Several selected layers yield a ZIP of per-layer files, not Core's combined image.
    const file = await one(target, { format, ...options });
    if (target.scope === "selection") {
      assert.equal(file.mimeType, "application/zip");
      const files = unzipSync(file.data);
      const names = [];
      for (const nodeId of target.nodeIds) {
        const name = exportFileName(graph.getNode(nodeId).name, { format, ...options });
        const reference = await io.exportContent(format, { graph, target: { scope: "node", nodeId } }, options);
        assert.deepEqual(rasterPixels(files[name]), rasterPixels(reference.data), `${format}/selection Core pixels: ${name}`);
        names.push(name);
      }
      assert.deepEqual(Object.keys(files), names);
    } else {
      const reference = await io.exportContent(format, { graph, target }, options);
      assert.equal(file.mimeType, mimeType);
      assert.deepEqual(rasterPixels(file.data), rasterPixels(reference.data), `${format}/${target.scope} Core pixels`);
    }
    covered(format, target);
  }
}
for (const [size, expected, name] of [
  [{ type: "WIDTH", value: 640 }, [640, 360], "Export proof@640w.png"],
  [{ type: "HEIGHT", value: 90 }, [160, 90], "Export proof@90h.png"],
]) {
  const file = await one(nodeTarget, { format: "png", scale: 1, size });
  const image = decode(file.data);
  assert.deepEqual([file.fileName, image.width, image.height], [name, ...expected]);
}
const maskTarget = { scope: "node", nodeId: masked.id };
const transparency = {};
for (const format of ["png", "webp", "jpg"]) {
  const file = await one(maskTarget, { format, scale: 1 });
  const image = decode(file.data);
  assert.equal(image.pixel(59, 32)[3], 255, `${format} masked content`);
  transparency[format] = image.pixel(0, 0)[3];
}
assert.deepEqual(transparency, { png: 0, webp: 0, jpg: 255 });
for (const format of ["jpg", "webp"]) {
  const [low, high] = await Promise.all([5, 100].map(quality => one(nodeTarget, { format, scale: 2, quality })));
  assert(low.data.length < high.data.length, `${format} quality must change the encoded file`);
}
assert.equal(JSON.stringify([...graph.getAllNodes()]), before, "export must not change the document");
console.log("PASS decoded PNG/JPG/WEBP across four scopes: scale, width, height, quality, transparency, clip and mask");

const packagePage = graph.createNode("CANVAS", graph.rootId, { name: "Package" });
const swatches = [paint(1, 0, 0), paint(0, 0, 1)].map((fill, i) => graph.createNode("RECTANGLE", packagePage.id,
  { name: "Swatch", x: i * 40, width: 24, height: 16, fills: [fill] }));
const rows = [{ format: "png", scale: 1 }, { format: "jpg", scale: 2 }, { format: "svg", scale: 1 }];
const swatchTarget = { scope: "selection", nodeIds: swatches.map(({ id }) => id) };
const packaged = await exportAssets(graph, swatchTarget, rows);
assert.deepEqual([packaged.fileName, packaged.mimeType], ["Swatch.zip", "application/zip"]);
const methods = {};
const files = unzipSync(packaged.data, { filter: file => { methods[file.name] = file.compression; return true; } });
assert.deepEqual(methods, { "Swatch@1x.png": 0, "Swatch@2x.jpg": 0, "Swatch.svg": 8,
  "Swatch@1x (2).png": 0, "Swatch@2x (2).jpg": 0, "Swatch (2).svg": 8 });
assert.deepEqual(decode(files["Swatch@1x.png"]).pixel(12, 8), [255, 0, 0, 255]);
assert.deepEqual(decode(files["Swatch@1x (2).png"]).pixel(12, 8), [0, 0, 255, 255]);
assert.deepEqual([decode(files["Swatch@2x (2).jpg"]).width, decode(files["Swatch@2x (2).jpg"]).height], [48, 32]);
const vector = new DOMParser().parseFromString(new TextDecoder().decode(files["Swatch (2).svg"]), "image/svg+xml");
assert.equal(vector.documentElement.getAttribute("viewBox"), "0 0 24 16");
graph.updateNode(swatches[1].id, { name: "Other swatch" });
assert.equal((await exportAssets(graph, swatchTarget, [rows[0]])).fileName, "export.zip");
const emptyPage = graph.createNode("CANVAS", graph.rootId, { name: "Empty" });
for (const [target, settings, message] of [
  [{ scope: "selection", nodeIds: [] }, rows, /Nothing to export/],
  [{ scope: "selection", nodeIds: [card.id, other.id] }, rows, /Export selection must stay on a single page/],
  [{ scope: "page", pageId: emptyPage.id }, [rows[0]], /Nothing to export/],
  [nodeTarget, [], /No supported export setting/],
  [{ scope: "page", pageId: emptyPage.id }, [{ format: "pdf" }], /Nothing to export/],
  [{ scope: "selection", nodeIds: [] }, [{ format: "pdf" }], /Nothing to export/],
  [{ scope: "selection", nodeIds: [card.id, other.id] }, [{ format: "pdf" }], /Export selection must stay on a single page/],
  [{ scope: "page", pageId: emptyPage.id }, [{ format: "pptx" }], /Nothing to export/],
  [{ scope: "selection", nodeIds: [] }, [{ format: "pptx" }], /Nothing to export/],
  [{ scope: "selection", nodeIds: [card.id, other.id] }, [{ format: "pptx" }], /Export selection must stay on a single page/],
  [nodeTarget, [rows[0], { format: "pdf" }, { format: "fig" }], /No supported export setting/],
  [nodeTarget, [{ format: "png", scale: 1024 }], /at most/],
  [nodeTarget, [{ format: "png", size: { type: "WIDTH", value: 1e9 } }], /Export size is out of range/],
]) await assert.rejects(exportAssets(graph, target, settings), message);
assert.equal(projectExportSettings(graph, first.id, [card.id]).exportable, true);
graph.updateNode(swatches[0].id, { exportSettings: [rows[0], { format: "pdf", scale: 1 }] });
assert.equal(projectExportSettings(graph, packagePage.id, [swatches[0].id]).exportable, true);
graph.updateNode(swatches[0].id, { exportSettings: [rows[0], { format: "pdf", scale: 1 }, { format: "pptx", scale: 1 }] });
assert.equal(projectExportSettings(graph, packagePage.id, [swatches[0].id]).exportable, true);
graph.updateNode(swatches[0].id, { exportSettings: [rows[0], { format: "pdf", scale: 1 }, { format: "drawio", scale: 1 }] });
assert.equal(projectExportSettings(graph, packagePage.id, [swatches[0].id]).exportable, true);
assert.equal(projectExportSettings(graph, emptyPage.id).exportable, false);
console.log("PASS multi-asset ZIP entries, names, compression, decoded content, and packaging refusals");

const stalePage = graph.createNode("CANVAS", graph.rootId, { name: "Saved layout" });
const row = graph.createNode("FRAME", stalePage.id,
  { name: "Row", width: 120, height: 60, layoutMode: "HORIZONTAL", fills: [paint(1, 1, 1)] });
const stale = graph.createNode("RECTANGLE", row.id,
  { x: 80, y: 30, width: 20, height: 20, fills: [paint(1, 0, 0)] });
const savedLayout = JSON.stringify([...graph.getAllNodes()]);
let updates = 0;
const stopWatching = graph.emitter.on("node:updated", () => updates++);
for (const target of [
  { scope: "page", pageId: stalePage.id }, { scope: "node", nodeId: row.id },
  { scope: "selection", nodeIds: [stale.id] },
]) await exportAssets(graph, target, [{ format: "png", scale: 1 }, { format: "png", size: { type: "WIDTH", value: 40 } },
  { format: "pdf" }, { format: "pptx" }]);
stopWatching();
assert.equal(updates, 0, "export must not lay out the open document");
assert.equal(JSON.stringify([...graph.getAllNodes()]), savedLayout);
assert.deepEqual(decode((await one({ scope: "node", nodeId: row.id }, { format: "png", scale: 1 })).data).pixel(10, 10),
  [255, 0, 0, 255], "the drawn copy takes the auto layout the canvas shows");
console.log("PASS raster, PDF and PPTX exports keep saved auto-layout positions");

const marginPage = graph.createNode("CANVAS", graph.rootId, { name: "Margins" });
const margin = graph.createNode("FRAME", marginPage.id, { name: "Margin", width: 100, height: 50, fills: [] });
graph.createNode("RECTANGLE", margin.id, { x: 40, y: 20, width: 20, height: 10, fills: [paint(1, 0, 0)] });
const marginTarget = { scope: "page", pageId: marginPage.id };
for (const [row, expected] of [
  [{ format: "png", size: { type: "WIDTH", value: 200 } }, [200, 100]],
  [{ format: "png", size: { type: "HEIGHT", value: 100 } }, [200, 100]],
  [{ format: "png", scale: 2 }, [40, 20]],
]) {
  const image = decode((await one(marginTarget, row)).data);
  assert.deepEqual([image.width, image.height], expected, `page margins: ${JSON.stringify(row)}`);
}
console.log("PASS fixed-size page exports keep transparent margins; scaled ones are trimmed as the source does");

// 147 * (640 / 147) and 11 * (100 / 11) both come out just above the requested size.
for (const [type, width, height, value, expected] of [
  ["WIDTH", 147, 49, 640, [640, 214]], ["HEIGHT", 22, 11, 100, [200, 100]],
]) {
  const inexact = graph.createNode("RECTANGLE", marginPage.id, { name: "Inexact", width, height, fills: [paint(1, 0, 0)] });
  const image = decode((await one({ scope: "node", nodeId: inexact.id }, { format: "png", size: { type, value } })).data);
  assert.deepEqual([image.width, image.height], expected, `${type} ${value} of ${width}×${height}`);
}
console.log("PASS fixed widths and heights are not rounded up by a pixel");

const fixture = new SceneGraph();
fixture.createNode("RECTANGLE", fixture.getPages()[0].id, { name: "Export card",
  x: 24, y: 24, width: 160, height: 96, fills: [paint(0.2, 0.82, 0.7)], effects: [glass] });
fixture.createNode("TEXT", fixture.getPages()[0].id, { name: "Export label", text: "Saved text",
  x: 24, y: 144, width: 160, height: 30, fontFamily: "Inter", fontSize: 22, fills: [paint(0, 0, 0)] });
await Bun.write("workspace.fig", (await figFormat.writeDocument(fixture)).data);

const workspaceDeck = new SceneGraph();
const deckPage = workspaceDeck.getPages()[0];
workspaceDeck.updateNode(deckPage.id, { name: "Presentation" });
for (const [index, text] of ["Opening & goals", "Closing <summary>"].entries()) {
  const frame = workspaceDeck.createNode("FRAME", deckPage.id, { name: text, x: 24 + index * 190,
    y: 24, width: 160, height: 96, fills: [white] });
  workspaceDeck.createNode("TEXT", frame.id, { x: 8, y: 8, width: 144, height: 24, text,
    fontFamily: "Inter", fontSize: 14, fills: [paint(0, 0, 0)] });
  workspaceDeck.createNode("RECTANGLE", frame.id, { x: 8, y: 44, width: 32 + index * 8, height: 20 + index * 4,
    fills: [{ ...white, type: "GRADIENT_LINEAR", gradientTransform: IDENTITY_GRADIENT_TRANSFORM, gradientStops: [
      { position: 0, color: { r: 1, g: 0, b: 0, a: 1 } },
      { position: 1, color: { r: 0, g: 0, b: 1, a: 1 } },
    ] }] });
}
await Bun.write("presentation.fig", (await figFormat.writeDocument(workspaceDeck)).data);

const motion = new SceneGraph();
const motionPage = motion.getPages()[0];
const motionCard = motion.createNode("FRAME", motionPage.id, { name: "Motion card", x: 24, y: 24,
  width: 160, height: 96, fills: [paint(0.09, 0.16, 0.3)],
  timeline: { duration: 1, autoplay: true, loop: false, muted: false } });
const moving = motion.createNode("RECTANGLE", motionCard.id, { name: "Moving square", x: 16, y: 17,
  width: 28, height: 28, cornerRadius: 5, fills: [paint(0.2, 0.82, 0.7)], effects: [glass],
  keyframeTracks: { "motion/translationX": { operation: "SET", keyframes: [0, 64].map((value, time) =>
    ({ time, value: { type: "FLOAT", value }, easing: easingPreset("LINEAR") })) } } });
const imageHash = computeImageHash(picture);
motion.images.set(imageHash, picture);
const photo = motion.createNode("RECTANGLE", motionCard.id, { name: "Embedded picture", x: 16, y: 56,
  width: 24, height: 24, fills: [{ ...white, type: "IMAGE", imageHash, imageScaleMode: "FILL" }] });
const motionNode = { scope: "node", nodeId: motionCard.id };
const motionSelection = { scope: "selection", nodeIds: [motionCard.id] };
const motionPageTarget = { scope: "page", pageId: motionPage.id };
const motionRows = ["lottie", "dotlottie"].map(format => ({ format, scale: 2, quality: 25, suffix: "-motion" }));
const savedMotion = structuredClone([...motion.getAllNodes()]);
const lottieCore = await io.exportContent("lottie", { graph: motion, target: motionNode });
const dotCore = await io.exportContent("dotlottie", { graph: motion, target: motionNode });
const lottie = await exportAssets(motion, motionNode, [motionRows[0]]);
const dot = await exportAssets(motion, motionSelection, [motionRows[1]]);
assert.deepEqual([lottie.fileName, lottie.mimeType], ["Motion card-motion.json", "application/json"]);
assert.deepEqual([dot.fileName, dot.mimeType], ["Motion card-motion.lottie", "application/zip+dotlottie"]);
assert.equal(lottie.data, lottieCore.data);
assert.deepEqual(unzipSync(dot.data), unzipSync(dotCore.data));
assert.deepEqual(readLottie(lottie.data).picture, Buffer.from(picture));
assert.deepEqual(readDotLottie(dot.data).picture, Buffer.from(picture));
assert(lottieCore.warnings.some(warning => warning.nodeId === moving.id && warning.effect === "GLASS"));
for (const [actual, core] of [[lottie, lottieCore], [dot, dotCore]]) {
  assert.deepEqual(actual.warnings, core.warnings);
  assert.deepEqual(actual.warningSummary, [{ fileName: actual.fileName, layers: [moving.name] }]);
}
for (const [setting, read] of [[motionRows[0], readLottie], [motionRows[1], readDotLottie]]) {
  const { format } = setting;
  for (const target of [motionNode, motionSelection]) {
    const reference = await io.exportContent(format, { graph: motion, target });
    const { data } = await exportAssets(motion, target, [setting]);
    const unpack = format === "dotlottie" ? unzipSync : JSON.parse;
    assert.deepEqual(unpack(data), unpack(reference.data), `${format}/${target.scope}`);
    assert.deepEqual(read(data).picture, Buffer.from(picture));
    covered(format, target);
  }
}
assert.deepEqual([...motion.getAllNodes()], savedMotion, "Lottie exports must not edit the source graph");
assert.deepEqual(motion.images.get(imageHash), picture);

const motionZip = await exportAssets(motion, motionSelection, [...motionRows, { format: "svg" }]);
assert.equal(motionZip.fileName, "Motion card.zip");
const motionFiles = unzipSync(motionZip.data);
assert.deepEqual(Object.keys(motionFiles), ["Motion card-motion.json", "Motion card-motion.lottie", "Motion card.svg"]);
assert.equal(new TextDecoder().decode(motionFiles[lottie.fileName]), lottie.data);
assert.deepEqual(unzipSync(motionFiles[dot.fileName]), unzipSync(dot.data));
const still = await exportAssets(motion, { scope: "node", nodeId: photo.id }, [motionRows[0]]);
assert(JSON.parse(still.data).layers.length, "a still layer can also export as Lottie");

const combinedMotion = { scope: "selection", nodeIds: [motionCard.id, moving.id] };
for (const row of motionRows) {
  const { format } = row;
  motion.updateNode(motionCard.id, { exportSettings: [row] });
  motion.updateNode(motionPage.id, { exportSettings: [row] });
  const single = projectExportSettings(motion, motionPage.id, motionSelection.nodeIds);
  assert(single.formats.includes(format) && single.exportable);
  for (const ids of [[], [motionPage.id], combinedMotion.nodeIds]) {
    const projection = projectExportSettings(motion, motionPage.id, ids);
    assert(!projection.formats.includes(format) && !projection.exportable);
  }
  for (const [target, message] of [
    [documentTarget, /one layer at a time/],
    [motionPageTarget, /one layer at a time/],
    [combinedMotion, /one layer at a time/],
    [{ scope: "node", nodeId: motionPage.id }, /Nothing to export/],
    [{ scope: "selection", nodeIds: [] }, /Nothing to export/],
    [{ scope: "node", nodeId: "missing" }, /Nothing to export/],
  ]) await assert.rejects(exportAssets(motion, target, [row]), message);
}
motion.updateNode(motionPage.id, { exportSettings: [] });
motion.updateNode(motionCard.id, { exportSettings: [] });
await Bun.write("motion.fig", (await figFormat.writeDocument(motion)).data);
await Bun.write("motion.png", picture);
const beforeMotionLayout = structuredClone(graph.getNode(stale.id));
for (const format of ["lottie", "dotlottie"]) {
  await exportAssets(graph, { scope: "node", nodeId: row.id }, [{ format }]);
}
assert.deepEqual(graph.getNode(stale.id), beforeMotionLayout,
  "Lottie exports must not lay out the open document");
console.log("PASS Lottie and dotLottie match Core motion, assets and warnings; static layer, mixed ZIP, and target refusals");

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
await verifyJSX(io, {
  negativeControl: args.includes("--jsx-negative-control"),
  visualOut: args[0] === "--jsx-out" ? args[1] : null,
  covered,
});
await verifyCode(io, {
  picture,
  negativeControl: args.includes("--code-negative-control"),
  visualOut: args[0] === "--code-out" ? args[1] : null,
});
const advertisedPairs = EXPORT_ADAPTER_MATRIX.flatMap(({ format, scopes }) => scopes.map(scope => `${format}/${scope}`));
const missingPairs = advertisedPairs.filter(pair => !coveredPairs.has(pair));
assert.deepEqual(missingPairs, [], `Missing artifact checks for: ${missingPairs.join(", ")}`);
assert.deepEqual([...coveredPairs].filter(pair => !advertisedPairs.includes(pair)), [], "Unadvertised artifact checks");
console.log(`PASS all ${advertisedPairs.length} advertised format/target pairs across ${EXPORT_ADAPTER_MATRIX.length} adapters have an artifact check`);
await verifyCancellation(args.includes("--cancel-negative-control"));
console.log("Engine export checks passed");
