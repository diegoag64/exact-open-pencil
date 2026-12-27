import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { BUILTIN_IO_FORMATS, IORegistry } from "@open-pencil/core/io";
import { fontManager } from "@open-pencil/core/text";
import { Frame, Rect, defineVars } from "@open-pencil/design-jsx";
import { Fragment } from "@open-pencil/design-jsx/jsx-runtime";
import { SceneGraph } from "@open-pencil/scene-graph";
import { DEFAULT_FONT_FAMILY } from "@open-pencil/scene-graph/constants";
import { connectorSublayers } from "@open-pencil/scene-graph/connectors";
import { shapeWithTextLabel } from "@open-pencil/scene-graph/generated";
import { repoPath } from "@open-pencil/test-support/paths";
import {
  color, fill, frame, rectangle, sketchArchive, style, symbolInstance, symbolMaster,
} from "@open-pencil/test-support/sketch/archive";
import { zipSync } from "fflate";
import { readDocument, writeDocument } from "../../engine/formats.mjs";
import { readPixsoArchive } from "../../engine/pixso.mjs";

const [mode, visualOut] = process.argv.slice(2);
const reference = new IORegistry(BUILTIN_IO_FORMATS);
const bytes = (value) => new TextEncoder().encode(value);
const pinned = (...path) => readFile(repoPath(...path));
const page = (graph) => graph.getPages()[0];
const box = ({ x, y, width, height }) => [x, y, width, height];
const named = (graph, name) => {
  const node = [...graph.getAllNodes()].find((node) => node.name === name);
  assert(node, `Expected layer: ${name}`);
  return node;
};
fontManager.setOnlineFontProviders({});

function projection(graph) {
  const paths = new Map();
  function index(node, path) {
    paths.set(node.id, path);
    graph.getChildren(node.id).forEach((child, i) => index(child, `${path}/${i}`));
  }
  graph.getChildren(graph.rootId).forEach((node, i) => index(node, String(i)));
  function layer(node) {
    return {
      name: node.name, type: node.type, box: box(node), fills: node.fills,
      strokes: node.strokes, text: node.text, fontFamily: node.fontFamily, styleRuns: node.styleRuns,
      component: paths.get(node.componentId),
      endpoints: [node.connectorStart, node.connectorEnd].map((end) => end && ({
        ...end, nodeId: paths.get(end.nodeId),
      })),
      children: graph.getChildren(node.id).map(layer),
    };
  }
  return graph.getChildren(graph.rootId).map(layer);
}

async function observe(read, input) {
  const warn = console.warn;
  const warnings = [];
  console.warn = (...args) => warnings.push(args.map(String).join(" "));
  try {
    return { ...(await read(input)), warnings };
  } finally {
    console.warn = warn;
  }
}

const native = await pinned("tests", "fixtures", "gold-preview.fig");
const sketch = await pinned("packages", "sketch", "tests", "fixtures", "stacks.sketch");
const flowFixture = repoPath("packages", "core", "tests", "io", "formats", "drawio", "order-flow.drawio");
const flow = await readFile(flowFixture);
const symbol = sketchArchive([
  symbolMaster("button", [rectangle({
    name: "Face", frame: frame(4, 6, 60, 24), style: style({ fills: [fill({ color: color(1, 0, 0) })] }),
  })], { frame: frame(0, 0, 100, 40) }),
  symbolInstance("button", {}, { name: "Save", frame: frame(200, 0, 100, 40) }),
  symbolInstance("missing"),
]);
const pen = bytes(JSON.stringify({ version: "2.21", children: [
  { id: "frame", name: "Card", type: "frame", x: 20, y: 30, width: 100, height: 60, layout: "none",
    children: [{ id: "tile", name: "Tile", type: "rectangle", x: 4, y: 6, width: 40, height: 24,
      fill: "#CE5F47" }] },
] }));
const mermaid = bytes("flowchart LR\n  A[Start] --> B[Review]\n  subgraph Finish\n    B --> C[Ship]\n  end");
for (const [name, data, expected] of [
  ["gold-preview.fig", native, "fig"], ["stacks.sketch", sketch, "sketch"],
  ["symbols.sketch", symbol, "sketch"], ["order-flow.drawio", flow, "drawio"],
  ["card.pen", pen, "pen"], ["flow.mmd", mermaid, "mermaid"],
  ["DESIGN.md", bytes("---\nname: Brand\ncolors:\n  primary: '#ce5f47'\n---\n# Brand"), "design-md"],
  ["notes.md", bytes("# Notes\n\nEditable **body**"), "md"],
]) {
  const input = { name, data };
  const core = await observe(reference.readDocument.bind(reference), input);
  const port = await observe(readDocument, input);
  assert.equal(port.sourceFormat, expected, name);
  assert.equal(port.sourceFormat, core.sourceFormat, name);
  assert.deepEqual(projection(port.graph), projection(core.graph), name);
  assert.deepEqual(port.warnings, core.warnings, name);
  assert(port.graph.getChildren(page(port.graph).id).length > 0, name);
  if (name === "symbols.sketch") {
    const instance = named(port.graph, "Save");
    const component = port.graph.getNode(instance.componentId);
    assert.equal(instance.type, "INSTANCE");
    assert.equal(component?.type, "COMPONENT");
    assert.deepEqual(box(instance), [200, 0, 100, 40]);
    const [face] = port.graph.getChildren(instance.id);
    assert.equal(face.name, "Face");
    assert.deepEqual(box(face), [4, 6, 60, 24]);
    assert.deepEqual(face.fills[0].color, { r: 1, g: 0, b: 0, a: 1 });
    assert.deepEqual(port.warnings, ["Sketch layers not read yet: 1 symbolInstance without its symbol"]);
  }
}
console.log("PASS pinned document files and source-derived fixtures: layer order, geometry, paints, links and warnings");

const drawio = bytes('<mxfile><diagram id="p" name="Round trip"><mxGraphModel><root>' +
  '<mxCell id="0"/><mxCell id="1" parent="0"/>' +
  '<mxCell id="group" style="group;" vertex="1" parent="1"><mxGeometry x="30" y="20" width="160" height="90" as="geometry"/></mxCell>' +
  '<mxCell id="tile" value="Draft" style="rounded=1;fillColor=#FFD8D0;strokeColor=none;" vertex="1" parent="group">' +
  '<mxGeometry x="15" y="10" width="120" height="60" as="geometry"/></mxCell>' +
  '<mxCell id="next" value="Ship" style="rounded=1;fillColor=#B6E5D7;strokeColor=none;" vertex="1" parent="1">' +
  '<mxGeometry x="235" y="30" width="120" height="60" as="geometry"/></mxCell>' +
  '<mxCell id="edge" value="Next" style="endArrow=classic;" edge="1" parent="1" source="tile" target="next">' +
  '<mxGeometry relative="1" as="geometry"/></mxCell></root></mxGraphModel></diagram></mxfile>');
const { graph: diagram } = await readDocument({ name: "edit.drawio", data: drawio });
const draft = named(diagram, "Draft");
const group = diagram.getNode(draft.parentId);
assert.equal(group.type, "GROUP");
const label = shapeWithTextLabel(diagram, draft);
const green = { r: 0, g: 1, b: 0, a: 1 };
diagram.updateNode(draft.id, { x: draft.x + 12, fills: [{ ...draft.fills[0], color: green }] });
diagram.updateNode(label.id, { text: "Ready" });
const worldX = group.x + draft.x;
const worldY = group.y + draft.y;
if (mode === "--negative-control") diagram.updateNode(draft.id, { x: draft.x + 1 });
const saved = await writeDocument("drawio", diagram);
assert.equal(saved.extension, "drawio");
const reopenedInput = { name: "saved.drawio", data: bytes(saved.data) };
const { graph: reopened } = await readDocument(reopenedInput);
const { graph: reopenedCore } = await reference.readDocument(reopenedInput);
assert.deepEqual(projection(reopened), projection(reopenedCore));
const ready = named(reopened, "Ready");
const reopenedGroup = reopened.getNode(ready.parentId);
assert.equal(reopenedGroup.type, "GROUP");
assert.equal(reopenedGroup.parentId, page(reopened).id);
assert.deepEqual(box(ready).slice(2), [120, 60]);
assert.equal(reopenedGroup.x + ready.x, worldX, "edited draw.io world x must survive reopening");
assert.equal(reopenedGroup.y + ready.y, worldY);
assert.deepEqual(ready.fills[0].color, green);
assert.equal(shapeWithTextLabel(reopened, ready).text, "Ready");
const connector = reopened.getChildren(page(reopened).id).find(({ type }) => type === "CONNECTOR");
assert.equal(connector.connectorStart.nodeId, ready.id);
assert.equal(connector.connectorEnd.nodeId, named(reopened, "Ship").id);
assert.equal(connectorSublayers(reopened, connector).label.text, "Next");
console.log("PASS editable draw.io read, edit, write and reopen preserve a nested shape and connector");

const attemptedRequests = [];
globalThis.fetch = async (url) => {
  attemptedRequests.push(String(url));
  throw new Error("Unexpected resource request");
};
const {
  RefusedPageError, fetchCapturedURL, headlessHTMLReader, importCapturedURL, importDesignJSX, importDesignTokens,
  placeMediaAsset, placeRasterImage, placeSVG,
} = await import("../../engine/authored-import.mjs");

const open = new SceneGraph();
const parentId = page(open).id;
const sentinel = open.createNode("RECTANGLE", parentId, { name: "Still open", x: 20 });
const token = { path: "Recovery.tokens.json", text: '{"Spacing":{"$type":"number","$value":8}}' };
assert.equal(importDesignTokens([token], open).variableIds.length, 1);
const png = Uint8Array.from(Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aBfoAAAAASUVORK5CYII=", "base64",
));
placeRasterImage(open, parentId, { bytes: png, name: "Existing.png" });
const snapshot = () => structuredClone({
  nodes: open.nodes, images: open.images, variables: open.variables, collections: open.variableCollections,
  instances: open.instanceIndex, connectors: open.connectorIds, libraries: open.enabledLibraries,
  rootId: open.rootId, kind: open.documentKind, colorSpace: open.documentColorSpace,
  kiwiVersion: open.figKiwiVersion, schema: open.figSchemaDeflated,
});
const unchanged = snapshot();
const verifyUnchanged = (description) => {
  assert.deepEqual(snapshot(), unchanged, description);
  assert.equal(open.getNode(sentinel.id), sentinel, description);
};

for (const [name, data, error] of [
  ["bad.fig", native.subarray(0, 32)],
  ["bad.sketch", sketch.subarray(0, 32)],
  ["bad.pen", bytes('{"version":"2.21","children":['), /Not a \.pen document.*Invalid JSON/s],
  ["bad.drawio", bytes('<mxfile><diagram name="Broken">!!!</diagram></mxfile>'), /Could not read the draw.io pages/],
  ["bad.drawio.png", png.subarray(0, 32), /no draw.io diagram/],
  ["bad.drawio.svg", bytes('<svg xmlns="http://www.w3.org/2000/svg"/>'), /no draw.io diagram/],
]) {
  await assert.rejects(readDocument({ name, data }), error, name);
  verifyUnchanged(name);
}
const badPixso = zipSync({
  VERSION: bytes('{"app_version":"3.0","kiwi_version":"v10.01"}'),
  "document.pix": Uint8Array.of(0),
});
await assert.rejects(readPixsoArchive(badPixso), /Expected pixso.binary/);
verifyUnchanged("Pixso archive missing its schema");
await assert.rejects(readPixsoArchive(badPixso.subarray(0, 32)));
verifyUnchanged("truncated Pixso archive");
assert.equal(await placeSVG(open, parentId, "<svg><g></svg>"), null);
verifyUnchanged("malformed SVG");
assert.throws(() => placeRasterImage(open, parentId, { bytes: png.subarray(0, 8) }), /Invalid raster image/);
verifyUnchanged("truncated raster");
assert.throws(() => placeRasterImage(open, parentId, { bytes: png, x: Infinity }), /placement geometry/);
verifyUnchanged("invalid raster geometry");
await assert.rejects(placeMediaAsset(open, "missing", { mimeType: "image/png", bytes: png }), /does not belong/);
verifyUnchanged("missing placement parent");
const invalidTokens = importDesignTokens([{ ...token, text: "{" }], open);
assert.equal(invalidTokens.bundle.issues[0].kind, "invalid-file");
assert.deepEqual(invalidTokens.collectionIds, []);
verifyUnchanged("invalid token source");
const { Paint } = defineVars("Failed import", { Paint: "#ce5f47" });
await assert.rejects(importDesignJSX(Fragment({ children: [
  Rect({ name: "First root", w: 24, h: 16, fill: Paint }),
  Frame({ name: "Invalid root", keepChildren: true }, Rect({ w: 10, h: 10 })),
] }), open, parentId), /has keepChildren and children of its own/);
verifyUnchanged("JSX fails after beginning to render");
const interrupted = importDesignJSX(Frame({ keepChildren: true }, Rect({ w: 10, h: 10 })), open, parentId);
await Promise.resolve();
await Promise.resolve();
const peerTokenIds = open.runOutsideEdits(() => {
  open.updateNode(sentinel.id, { x: 21 });
  return importDesignTokens([{ path: "Peer.tokens.json", text: '{"Gap":{"$type":"number","$value":4}}' }], open);
});
await assert.rejects(interrupted, /has keepChildren and children of its own/);
assert.equal(open.getNode(sentinel.id).x, 21);
assert(open.variables.has(peerTokenIds.variableIds[0]));
assert(open.variableCollections.has(peerTokenIds.collectionIds[0]));
assert.equal(open.getNode(sentinel.id), sentinel);
open.updateNode(sentinel.id, { x: 22 });
assert.equal(open.getNode(sentinel.id).x, 22);
console.log("PASS malformed documents and failed placement/import cases leave the seeded graph unchanged and editable");

const requestedPages = [];
const webURL = "https://proof.invalid/page.html";
const fileURL = pathToFileURL(flowFixture).href;
const response = (body, init) => new Response(body, {
  ...init, headers: { "content-type": "text/html" },
});
const stub = (produce) => async (url) => {
  requestedPages.push(url.href);
  assert.equal(url.href, webURL);
  return produce();
};
const neverFetch = stub(() => assert.fail("Blocked addresses must not reach fetch"));
for (const address of [fileURL, "ftp://proof.invalid/file", "https://user@proof.invalid/page.html"]) {
  await assert.rejects(fetchCapturedURL(address, { fetch: neverFetch }), /HTTP\(S\)/);
}
assert.deepEqual(requestedPages, []);
await assert.rejects(fetchCapturedURL(webURL, {
  fetch: stub(() => response(`<meta http-equiv="refresh" content="0; url=${fileURL}">`)),
}), /HTTP\(S\)/);
await assert.rejects(fetchCapturedURL(webURL, {
  fetch: stub(() => response("Refused", { status: 403 })),
}), RefusedPageError);
await assert.rejects(fetchCapturedURL(webURL, {
  maxBytes: 8, fetch: stub(() => response("123456789")),
}), /too large|exceed/i);
assert.deepEqual(requestedPages, [webURL, webURL, webURL]);

const unknownFont = "LLP0304 Unavailable Font";
const disabledContent = "omitted-active-markup";
const marker = "__llp0304Ran";
const script = `globalThis.${marker} = true`;
const html = '<style>body{margin:0} .card{width:120px;height:52px;background:#ec856f}' +
  `.card{font-family:"${unknownFont}"}</style>` +
  `<div class="card" onerror="${script}">Fallback label</div><script>${script}</script>` +
  `<script src="https://proof.invalid/${disabledContent}.js"></script>` +
  `<iframe src="https://proof.invalid/${disabledContent}.html"></iframe>` +
  `<a href="javascript:${script}"></a><link rel="stylesheet" href="${fileURL}">`;
const { graph: htmlGraph } = await importCapturedURL(webURL, { fetch: stub(() => response(html)) });
assert.deepEqual(requestedPages, [webURL, webURL, webURL, webURL]);
assert.deepEqual(attemptedRequests, [], "HTML capture must not request frame or script documents");
assert.equal(globalThis[marker], undefined);
const fallback = [...htmlGraph.getAllNodes()].find((node) => node.text === "Fallback label");
assert.equal(fallback?.type, "TEXT");
assert.equal(fallback.fontFamily, DEFAULT_FONT_FAMILY);
assert(fallback.width > 0 && fallback.height > 0);
const localAssets = [];
const { graph: localHTML } = await new IORegistry([headlessHTMLReader]).readDocument({
  name: "local.html",
  data: bytes('<div>Local HTML</div><iframe src="frame.html" srcdoc="Frame document"></iframe>'),
  readAsset: async (path) => { localAssets.push(path); return null; },
});
assert.deepEqual(localAssets, []);
assert([...localHTML.getAllNodes()].some((node) => node.text === "Local HTML"));

const safeShape = '<rect id="Face" x="8" y="6" width="100" height="36" fill="#35b49c"/>';
const activeSVG = `<svg xmlns="http://www.w3.org/2000/svg" width="116" height="48" onload="${script}">`
  + safeShape + `<script>${script}</script><a href="javascript:${script}"/><foreignObject width="16" height="16">`
  + `<iframe xmlns="http://www.w3.org/1999/xhtml" src="https://proof.invalid/${disabledContent}.html"/>`
  + '</foreignObject></svg>';
const artwork = new SceneGraph();
const placed = await placeSVG(artwork, page(artwork).id, activeSVG, { transparentFrame: true });
assert(placed);
assert.deepEqual(artwork.getChildren(placed.id).map(({ name }) => name), ["Face"]);
assert.deepEqual(attemptedRequests, []);
assert.equal(globalThis[marker], undefined);
console.log("PASS blocked addresses and redirects, HTTP refusal, response cap, missing font fallback and resource isolation");

const svg = await reference.exportContent("svg", { graph: artwork, target: {
  scope: "selection", nodeIds: [placed.id],
} });
const htmlSvg = await reference.exportContent("svg", { graph: htmlGraph, target: {
  scope: "page", pageId: page(htmlGraph).id,
} });
const markupOf = ({ data }) => typeof data === "string" ? data : new TextDecoder().decode(data);
const exported = markupOf(svg);
const exportedHTML = markupOf(htmlSvg);
for (const markup of [exported, exportedHTML]) {
  assert.doesNotMatch(markup, /<(?:script|iframe|foreignObject)\b|\son\w+\s*=|javascript:|omitted-active-markup/i);
}
const { chromium } = await import("@playwright/test");
const browser = await chromium.launch({ channel: "chrome", headless: true });
try {
  const tab = await browser.newPage({ viewport: { width: 164, height: 96 }, deviceScaleFactor: 3,
    serviceWorkers: "block" });
  const browserRequests = [];
  await tab.route("**/*", async (route) => {
    browserRequests.push(route.request().url());
    await route.abort();
  });
  await tab.setContent('<body style="margin:24px;background:#f5f7fa">' + exported);
  assert.equal(await tab.locator("svg").count(), 1);
  assert.equal(await tab.locator("svg path").count(), 1);
  const rgba = await tab.evaluate(async (url) => {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const context = canvas.getContext("2d");
    context.drawImage(image, 0, 0);
    return [[30, 20], [2, 2]].map(([x, y]) => [...context.getImageData(x, y, 1, 1).data]);
  }, "data:image/svg+xml;base64," + Buffer.from(exported).toString("base64"));
  assert.deepEqual(rgba, [[53, 180, 156, 255], [0, 0, 0, 0]]);
  assert.deepEqual(browserRequests, []);
  assert.equal(await tab.evaluate((key) => globalThis[key] === undefined, marker), true);
  if (visualOut) {
    await tab.screenshot({ path: visualOut });
    console.log("Captured 492×288 PNG of the retained SVG paint");
  }
  await tab.setContent(exportedHTML);
  assert.equal(await tab.locator("svg").count(), 1);
  assert.equal(await tab.locator("script, iframe, foreignObject").count(), 0);
  assert.equal(await tab.evaluate((key) => globalThis[key] === undefined, marker), true);
  assert.deepEqual(browserRequests, []);
} finally {
  await browser.close();
}
console.log("PASS inert active-element probes and inline exported SVG with no intercepted browser requests");
console.log("5 format verification checks passed");
