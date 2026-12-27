import assert from "node:assert/strict";
import { BUILTIN_IO_FORMATS, IORegistry } from "@open-pencil/core/io";
import { fontManager } from "@open-pencil/core/text";
import { loadFigDataCompressor } from "@open-pencil/kiwi/fig/container";
import { encodeBinarySchema, parseSchema } from "@open-pencil/kiwi/schema-runtime";
import { SceneGraph } from "@open-pencil/scene-graph";
import { frame, rectangle, sketchArchive } from "@open-pencil/test-support/sketch/archive";
import { zipSync, zlibSync } from "fflate";
import {
  READABLE_DOCUMENT_FORMATS, WRITABLE_DOCUMENT_FORMATS, findDocumentReader, readDocument, writeDocument,
} from "../../engine/formats.mjs";
import { readPixsoArchive, writePixsoArchive } from "../../engine/pixso.mjs";

const [mode, visualOut] = process.argv.slice(2);
fontManager.setOnlineFontProviders({});
const reference = new IORegistry(BUILTIN_IO_FORMATS);
const bytes = (text) => new TextEncoder().encode(text);
const drawioMime = "application/vnd.jgraph.mxfile";
const penMime = "application/json";
const mermaidMime = "text/vnd.mermaid";

assert.deepEqual(READABLE_DOCUMENT_FORMATS, ["fig", "pen", "sketch", "drawio", "mermaid", "design-md", "md"]);
assert.deepEqual(WRITABLE_DOCUMENT_FORMATS, ["fig", "drawio"]);
assert.deepEqual(READABLE_DOCUMENT_FORMATS, reference.listReadableFormats().map(({ id }) => id));
assert.deepEqual(WRITABLE_DOCUMENT_FORMATS, reference.listWritableFormats().map(({ id }) => id));

for (const [name, mimeType, expected] of [
  ["Work.FIG", penMime, "fig"],
  ["Work.JAM", undefined, "fig"],
  ["Work.DECK", undefined, "fig"],
  ["Work.PEN", drawioMime, "pen"],
  ["Work.SKETCH", drawioMime, "sketch"],
  ["Flow.DRAWIO.PNG", "image/png", "drawio"],
  ["Flow.DrAwIo.SVG", "image/svg+xml", "drawio"],
  ["Flow.DIO", undefined, "drawio"],
  ["Flow.drawio.svg", penMime, "pen"],
  ["Flow.MMD", drawioMime, "drawio"],
  ["Flow.MERMAID", undefined, "mermaid"],
  ["notes.txt", penMime, "pen"],
  ["notes.txt", drawioMime, "drawio"],
  ["notes.txt", mermaidMime, "mermaid"],
  ["notes.txt", "text/plain", null],
  ["docs/DeSiGn.MD", "text/markdown", "design-md"],
  ["docs/notes.design.md", "text/markdown", "md"],
  ["notes.markdown", undefined, "md"],
  [undefined, "text/markdown", "md"],
  [undefined, undefined, null],
  ["flow.drawio.svg.backup", undefined, null],
  ["plain.png", "image/png", null],
  ["plain.svg", "image/svg+xml", null],
  ["archive.pix", undefined, null],
  ["page.html", "text/html", null],
  ["view.jsx", "text/jsx", null],
  ["bundle.spec.json", undefined, null],
  ["bundle.spec.json", penMime, "pen"],
]) {
  const targetName = mode === "--negative-control" ? name?.replace(/\.drawio(?=\.(png|svg)$)/i, "") : name;
  assert.equal(reference.findReader(name ?? "", mimeType)?.id ?? null, expected, "pinned reader for " + name);
  assert.equal(findDocumentReader(targetName, mimeType), expected, "reader for " + name);
}
console.log("PASS registry order, filename and MIME collisions, and document-only capabilities");

function project(graph) {
  const layer = (node) => ({
    type: node.type, name: node.name, x: node.x, y: node.y,
    width: node.width, height: node.height, fills: node.fills, text: node.text,
    children: graph.getChildren(node.id).map(layer),
  });
  return { kind: graph.documentKind, pages: graph.getPages().map(layer) };
}

function pngChunk(type, data) {
  const body = Buffer.concat([bytes(type), data]);
  const chunk = Buffer.alloc(body.length + 8);
  chunk.writeUInt32BE(data.length, 0);
  body.copy(chunk, 4);
  chunk.writeUInt32BE(Bun.hash.crc32(body), body.length + 4);
  return chunk;
}

const pen = bytes(JSON.stringify({ version: "2.21", children: [
  { id: "tile", type: "rectangle", name: "Pencil Tile", x: 3, y: 4, width: 60, height: 40, fill: "#E05B63" },
] }));
const emptyPen = bytes(JSON.stringify({ version: "2.21", children: [] }));
const sketch = sketchArchive([rectangle({ name: "Sketch Tile", frame: frame(6, 7, 80, 50) })]);
const mermaid = bytes("flowchart LR\n  A[Draft] --> B[Review]");
const diagram = '<mxfile><diagram id="proof" name="Import Proof"><mxGraphModel><root>' +
  '<mxCell id="0"/><mxCell id="1" parent="0"/>' +
  '<mxCell id="draft" value="Draft" style="rounded=1;fillColor=#FFD8D0;strokeColor=none;" vertex="1" parent="1">' +
  '<mxGeometry x="10" y="20" width="120" height="80" as="geometry"/></mxCell>' +
  '<mxCell id="review" value="Review" style="rounded=1;fillColor=#B6E5D7;strokeColor=none;" vertex="1" parent="1">' +
  '<mxGeometry x="190" y="20" width="120" height="80" as="geometry"/></mxCell>' +
  '<mxCell id="link" style="endArrow=classic;" edge="1" parent="1" source="draft" target="review">' +
  '<mxGeometry relative="1" as="geometry"/></mxCell></root></mxGraphModel></diagram></mxfile>';
const drawioSVG = bytes('<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1" content="' +
  diagram.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;") +
  '"><rect width="1" height="1" fill="black"/></svg>');
const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const drawioPNG = Buffer.concat([
  signature,
  pngChunk("IHDR", Buffer.from([0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0])),
  pngChunk("tEXt", bytes("mxfile\0" + encodeURIComponent(diagram))),
  pngChunk("IDAT", zlibSync(new Uint8Array([0, 0, 0, 0, 255]))),
  pngChunk("IEND", new Uint8Array()),
]);

const open = new SceneGraph();
const pageId = open.getPages()[0].id;
const sentinel = open.createNode("RECTANGLE", pageId, { name: "Still open", width: 42, height: 12 });
const original = project(open);
const native = await reference.writeDocument("fig", open);
let importedDiagram;
let embedded;
for (const [name, mimeType, data, expected, names] of [
  ["native.fig", undefined, native.data, "fig", ["Still open"]],
  ["native.JAM", undefined, native.data, "fig", ["Still open"]],
  ["native.DECK", undefined, native.data, "fig", ["Still open"]],
  ["tile.PEN", undefined, pen, "pen", ["Pencil Tile"]],
  [undefined, penMime, pen, "pen", ["Pencil Tile"]],
  ["empty.pen", undefined, emptyPen, "pen", []],
  ["tile.sketch", undefined, sketch, "sketch", ["Sketch Tile"]],
  ["flow.drawio", undefined, bytes(diagram), "drawio", ["Draft", "Review"]],
  ["flow.DIO", undefined, bytes(diagram), "drawio", ["Draft", "Review"]],
  ["flow.DRAWIO.PNG", "image/png", drawioPNG, "drawio", ["Draft", "Review"]],
  ["flow.drawio.SVG", "image/svg+xml", drawioSVG, "drawio", ["Draft", "Review"]],
  ["flow.bin", drawioMime, drawioPNG, "drawio", ["Draft", "Review"]],
  ["flow.mmd", undefined, mermaid, "mermaid", ["Draft", "Review"]],
  ["flow.bin", mermaidMime, mermaid, "mermaid", ["Draft", "Review"]],
  ["docs/DESIGN.md", "text/markdown", bytes("# Tokens"), "design-md", ["DESIGN"]],
  ["docs/README.md", "text/markdown", bytes("# Notes"), "md", ["README"]],
]) {
  const input = { name, mimeType, data };
  const result = await readDocument(input);
  const core = await reference.readDocument(input);
  assert.equal(result.sourceFormat, expected, name);
  assert.equal(result.sourceFormat, core.sourceFormat, name);
  const projection = project(result.graph);
  assert.deepEqual(projection, project(core.graph), name);
  assert.deepEqual(projection.pages[0].children.filter(({ type }) => type !== "CONNECTOR")
    .map(({ name }) => name), names, name);
  if (name === "flow.drawio") importedDiagram = projection;
  if (expected === "drawio") assert.deepEqual(projection, importedDiagram, name);
  if (name === "flow.drawio.SVG") {
    assert.deepEqual(projection.pages[0].children.map(({ type }) => type),
      ["SHAPE_WITH_TEXT", "SHAPE_WITH_TEXT", "CONNECTOR"]);
    embedded = result;
  }
}
console.log("PASS editable FIG, Pencil, Sketch, draw.io XML/PNG/SVG, Mermaid and Markdown reads");

for (const [name, data, mimeType, message] of [
  ["bad.fig", new Uint8Array()],
  ["bad.pen", bytes("{")],
  ["bad.sketch", zipSync({ "meta.json": bytes('{"version":146}') }), undefined, /no document\.json/i],
  ["bad.drawio", bytes('<mxfile><diagram id="p" name="Broken">!!!</diagram></mxfile>'),
    undefined, /Could not read the draw\.io pages Broken/],
  ["bad.drawio.svg", bytes('<svg xmlns="http://www.w3.org/2000/svg"/>'), undefined, /no draw\.io diagram/],
  ["bad.drawio.png", drawioPNG.subarray(0, 40), undefined, /no draw\.io diagram/],
  ["bad.mmd", bytes("sequenceDiagram\n  A->>B: Hello"), undefined, /no Mermaid flowchart/],
  ["flow.png", drawioPNG, "image/png", /Unsupported document format/],
  ["flow.svg", drawioSVG, "image/svg+xml", /Unsupported document format/],
  ["unknown", pen, undefined, /Unsupported document format/],
  ["archive.pix", new Uint8Array(), undefined, /Unsupported document format/],
]) {
  const input = { name, mimeType, data };
  let coreError;
  await assert.rejects(reference.readDocument(input), (error) => {
    coreError = error.message;
    return !message || message.test(coreError);
  }, name);
  await assert.rejects(readDocument(input), (error) => error.message === coreError, name);
  assert.deepEqual(project(open), original, name);
}
assert.equal(open.getNode(sentinel.id), sentinel);
open.updateNode(sentinel.id, { name: "Still editable" });
assert.equal(open.getNode(sentinel.id).name, "Still editable");
console.log("PASS malformed and unsupported inputs never replace or change an open graph");

for (const { id } of reference.listFormats().filter(({ support }) => !support.writeDocument)) {
  await assert.rejects(writeDocument(id, open), { message: "Format does not support writeDocument: " + id });
}
for (const id of ["pixso", "drawio.png", "drawio.svg", "jam", "deck", "unknown"]) {
  await assert.rejects(writeDocument(id, open), { message: "Format does not support writeDocument: " + id });
}
const written = await writeDocument("drawio", embedded.graph);
assert.deepEqual(written, await reference.writeDocument("drawio", embedded.graph));
assert.equal(written.extension, "drawio");
const reopened = await readDocument({ name: "edited." + written.extension, data: bytes(written.data) });
assert.deepEqual(project(reopened.graph).pages[0].children.map(({ type, name }) => [type, name]),
  importedDiagram.pages[0].children.map(({ type, name }) => [type, name]));
const writtenNative = await writeDocument("fig", open);
assert.equal(writtenNative.extension, "fig");
const reopenedNative = await reference.readDocument({ name: "edited.fig", data: writtenNative.data });
assert.equal(project(reopenedNative.graph).pages[0].children[0].name, "Still editable");
console.log("PASS native and draw.io document writers, with read-only and export-only directions refused");

const schema = encodeBinarySchema(parseSchema("message PixsoMsg { string name = 1; }")).slice();
const media = new Uint8Array([5, 7, 9, 0, 255]);
const compress = await loadFigDataCompressor();
const archive = zipSync({
  VERSION: bytes('{"app_version":"3.0","kiwi_version":"v10.01"}'),
  "pixso.binary": schema,
  "native.pix": Buffer.concat([bytes("pixso-kw\x00\x02\rcompress:zstd"), compress(new Uint8Array([1, 65, 0, 0]))]),
  "opaque.png": media,
});
await assert.rejects(readDocument({ name: "archive.pix", data: archive }), /Unsupported document format/);
const pixso = await readPixsoArchive(archive);
assert.deepEqual(pixso.message, { name: "A" });
pixso.message.name = "Edited";
const pixsoReopened = await readPixsoArchive(await writePixsoArchive(pixso));
assert.deepEqual(pixsoReopened.message, { name: "Edited" });
assert.deepEqual(pixsoReopened.files["pixso.binary"], schema);
assert.deepEqual(pixsoReopened.files["opaque.png"], media);
await assert.rejects(readPixsoArchive(zipSync({})), /Expected VERSION/);
console.log("PASS standalone Pixso archive round-trip preserves schema and opaque members");

if (visualOut) {
  const { chromium } = await import("@playwright/test");
  const svg = await reference.exportContent("svg", { graph: embedded.graph, target: { scope: "page",
    pageId: embedded.graph.getPages()[0].id } });
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 348, height: 128 }, deviceScaleFactor: 2 });
    const url = "data:image/svg+xml;base64," + Buffer.from(svg.data).toString("base64");
    await page.setContent('<body style="margin:24px;background:#f5f7fa"><img src="' + url + '">');
    const rendered = await page.evaluate(async () => {
      const image = document.querySelector("img");
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      const context = canvas.getContext("2d");
      context.drawImage(image, 0, 0);
      return {
        size: [canvas.width, canvas.height],
        pixels: [[25, 20], [150, 20], [205, 20]].map(([x, y]) =>
          [...context.getImageData(x, y, 1, 1).data]),
      };
    });
    assert.deepEqual(rendered, {
      size: [300, 80], pixels: [[255, 216, 208, 255], [0, 0, 0, 0], [182, 229, 215, 255]],
    });
    await page.screenshot({ path: visualOut });
    console.log("PASS headless Chrome draw.io SVG import paint and gap samples; captured 696×256 PNG");
  } finally {
    await browser.close();
  }
}
console.log("5 format checks passed");
