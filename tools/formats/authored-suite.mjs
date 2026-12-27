import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { BUILTIN_IO_FORMATS, IORegistry } from "@open-pencil/core/io";
import { fontManager } from "@open-pencil/core/text";
import { Frame, Rect } from "@open-pencil/design-jsx";
import { Fragment } from "@open-pencil/design-jsx/jsx-runtime";
import { setHTMLEngineLocator } from "@open-pencil/html-engine/styles";
import { SceneGraph } from "@open-pencil/scene-graph";
import { FIXTURES } from "@open-pencil/test-support/paths";
import { zlibSync } from "fflate";
import { findDocumentReader, readDocument } from "../../engine/formats.mjs";

const [mode, visualOut] = process.argv.slice(2);
const bytes = (text) => new TextEncoder().encode(text);
const pixel = new Uint8Array(Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aBfoAAAAASUVORK5CYII=", "base64",
));
const markup = '<svg xmlns="http://www.w3.org/2000/svg" width="36" height="36">' +
  '<style>.ink { fill: #35b49c }</style><rect class="ink" width="36" height="36"/></svg>';
const layers = (graph) => graph.getChildren(graph.getPages()[0].id);
const allLayers = (graph) => graph.flattenTree(graph.getPages()[0].id).map(({ node }) => node);
const box = ({ x, y, width, height }) => [x, y, width, height];
const rgb = ({ r, g, b }) => [r, g, b].map((value) => Math.round(value * 255));

function grayscalePNG(width, height) {
  const chunk = (type, data = Buffer.alloc(0)) => {
    const body = Buffer.concat([bytes(type), data]);
    const result = Buffer.alloc(data.length + 12);
    result.writeUInt32BE(data.length);
    body.copy(result, 4);
    result.writeUInt32BE(Bun.hash.crc32(body), body.length + 4);
    return result;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  return Buffer.concat([
    pixel.subarray(0, 8), chunk("IHDR", header),
    chunk("IDAT", zlibSync(new Uint8Array((width + 1) * height))), chunk("IEND"),
  ]);
}

fontManager.setOnlineFontProviders({});
const originalFetch = globalThis.fetch;
const resourceRequests = [];
globalThis.fetch = async (url) => {
  resourceRequests.push(String(url));
  if (String(url) === "https://capture.example/final/site.css") {
    return new Response(".remote { width: 54px }", { headers: { "content-type": "text/css" } });
  }
  throw new Error(`Unexpected resource request: ${url}`);
};
const {
  MAX_REMOTE_FILE_BYTES, MAX_PAGE_FILE_BYTES, MAX_PAGE_RESOURCE_BYTES, RefusedPageError,
  fetchCapturedURL, headlessHTMLReader, importCapturedURL, importDesignJSX, importDesignTokens,
  importHTMLHeadless, importStyledHTML, parseCapturedURL, placeMediaAsset, placeRasterImage, placeSVG,
} = await import("../../engine/authored-import.mjs");

// No Blitz module may be requested while importing a browser's computed boxes.
const moduleURL = import.meta.resolve("@open-pencil/html-engine/wasm/html-engine.wasm");
let blitzLoads = 0;
setHTMLEngineLocator(() => {
  blitzLoads++;
  return moduleURL;
});
const capturedBox = {
  type: "element", tagName: "div", attrs: {}, children: [],
  computedStyle: { width: "42px", height: "18px", "background-color": "rgb(206, 95, 71)" },
  layout: { box: { x: 0, y: 0, width: 42, height: 18 } },
};
const browserGraph = await importStyledHTML({ type: "document", children: [capturedBox] }, { pageName: "Capture" });
const [browserLayer] = layers(browserGraph);
assert.equal(blitzLoads, 0);
assert.deepEqual(box(browserLayer), [0, 0, 42, 18]);
assert.deepEqual(rgb(browserLayer.fills[0].color), [206, 95, 71]);
browserGraph.updateNode(browserLayer.id, { width: 44 });
assert.equal(browserGraph.getNode(browserLayer.id).width, 44);
assert.equal(layers(await importStyledHTML({ type: "document", children: [] })).length, 0);
console.log("PASS browser capture produces editable layers from captured boxes without loading Blitz");

const font = await readFile(resolve(FIXTURES, "fonts/InterVariable-Latin.ttf"));
const enormous = new Uint8Array(MAX_PAGE_FILE_BYTES + 1);
const oversizedStyle = bytes(".card { width: 999px }");
enormous.set(oversizedStyle);
const assets = new Map([
  ["styles/site.css", bytes(
    '@font-face {font-family: Proof Sans; src: url(../fonts/proof.ttf)} body {margin: 0} ' +
    '.card {width: 120px; height: 52px; background: #ec856f; display: flex; align-items: center; ' +
    'gap: 8px; font-family: Proof Sans, sans-serif} .card img {width: 24px; height: 24px}',
  )],
  ["styles/huge.css", mode === "--negative-control" ? oversizedStyle : enormous],
  ["images/tile.png", pixel], ["fonts/proof.ttf", font],
]);
const requested = [];
const { graph: headless } = await importHTMLHeadless(
  '<link rel="stylesheet" href="styles/site.css"><link rel="stylesheet" href="styles/huge.css">' +
  '<div class="card"><img src="images/tile.png"><span>HTML</span></div>',
  { readAsset: async (path) => { requested.push(path); return assets.get(path) ?? null; } },
);
assert(blitzLoads > 0);
assert.deepEqual([...new Set(requested)].sort(), [...assets.keys()].sort());
assert.deepEqual(box(layers(headless)[0]), [0, 0, 120, 52], "oversized stylesheet must not set the card width");
assert(allLayers(headless).some((node) => node.fills.some(({ type }) => type === "IMAGE")));
assert.equal(allLayers(headless).find(({ text }) => text === "HTML").fontFamily, "Proof Sans");
assert.equal(fontManager.loadedFontSource("Proof Sans", "Regular"), "registered");
assert.equal(layers(await new IORegistry([headlessHTMLReader]).readDocument({
  name: "empty.html", data: bytes(""),
}).then(({ graph }) => graph)).length, 0);
console.log("PASS Blitz resolves relative CSS, image and font assets; oversized stylesheet omitted");

function remoteResponse(body, type, url, extra = {}) {
  const response = new Response(body, { headers: { "content-type": type, ...extra } });
  Object.defineProperty(response, "url", { value: url });
  return response;
}
const entered = "https://capture.example/start";
const final = "https://capture.example/final/index.html";
const diskStyle = pathToFileURL(resolve("authored-local.css")).href;
await writeFile(new URL(diskStyle), ".remote { height: 999px }");
const remoteHTML = `<style>body {margin: 0}</style><link rel="stylesheet" href="${diskStyle}">
  <link rel="stylesheet" href="openpencil-asset:///local.css"><link rel="stylesheet" href="site.css">
  <div class="remote" style="min-height:20px"></div>`;
const requests = [];
const fetch = async (url) => {
  requests.push(url.href);
  return remoteResponse(remoteHTML, "text/html; charset=utf-8", final);
};
assert.equal(parseCapturedURL(" capture.example/start ").href, entered);
assert.equal(parseCapturedURL("file:///authored-local.css"), null);
const remote = await fetchCapturedURL(entered, { fetch });
assert.deepEqual([remote.kind, remote.url], ["html", final]);
let localReads = 0;
const { graph: remoteGraph, sourceFormat } = await importCapturedURL(entered, {
  fetch, baseURL: diskStyle, readAsset: async () => { localReads++; return bytes(".remote { height: 888px }"); },
});
assert.equal(sourceFormat, "html");
assert.deepEqual(box(layers(remoteGraph)[0]), [0, 0, 54, 20]);
assert.equal(localReads, 0);
assert.deepEqual(requests, [entered, entered]);
assert.deepEqual(resourceRequests, ["https://capture.example/final/site.css"]);
assert.equal(layers((await importHTMLHeadless(
  `<link rel="stylesheet" href="${diskStyle}"><div class="remote" style="width:54px"></div>`,
)).graph)[0].height, 999);
assert.equal((await importCapturedURL("https://capture.example/card.pen", {
  fetch: async () => remoteResponse('{"version":"2.8","children":[]}', "application/json", "https://capture.example/card.pen"),
})).sourceFormat, "pen");
const pngURL = "https://capture.example/tile.png";
const remoteRaster = await importCapturedURL(pngURL, {
  fetch: async () => remoteResponse(pixel, "application/octet-stream", pngURL),
});
assert.equal(remoteRaster.sourceFormat, "image");
const [rasterLayer] = layers(remoteRaster.graph);
assert.equal(rasterLayer.type, "RECTANGLE");
assert.deepEqual(remoteRaster.graph.images.get(rasterLayer.fills[0].imageHash), pixel);
const svgURL = "https://capture.example/mark.svg";
const remoteSVG = await importCapturedURL(svgURL, {
  fetch: async () => remoteResponse(markup, "text/plain", svgURL),
});
assert.equal(remoteSVG.sourceFormat, "svg");
const [svgLayer] = layers(remoteSVG.graph);
assert.deepEqual(rgb(remoteSVG.graph.getChildren(svgLayer.id)[0].fills[0].color), [53, 180, 156]);
await assert.rejects(importCapturedURL(svgURL, {
  fetch: async () => remoteResponse("<svg/>", "image/svg+xml", svgURL),
}), /No editable layers in remote media/);
await assert.rejects(fetchCapturedURL(entered, {
  maxBytes: MAX_REMOTE_FILE_BYTES * 2,
  fetch: async () => remoteResponse("x", "text/plain", final, { "content-length": MAX_REMOTE_FILE_BYTES + 1 }),
}), /too large|exceed/i);
assert(MAX_PAGE_RESOURCE_BYTES >= MAX_PAGE_FILE_BYTES);
await assert.rejects(fetchCapturedURL(entered, { fetch: async () => new Response("Blocked", {
  status: 403, headers: { "content-type": "text/html" },
}) }), RefusedPageError);
await assert.rejects(fetchCapturedURL(new URL(diskStyle), { fetch }), /HTTP\(S\)/);
await assert.rejects(fetchCapturedURL(entered, {
  fetch: async () => remoteResponse(remoteHTML, "text/html", diskStyle),
}), /outside HTTP\(S\)/);
await assert.rejects(fetchCapturedURL(entered, {
  fetch: async (url) => {
    assert.equal(url.href, entered);
    return remoteResponse(`<meta http-equiv="refresh" content="0;url=${diskStyle}">`, "text/html", final);
  },
}), /HTTP\(S\)/);
await assert.rejects(fetchCapturedURL(entered, { fetch: async () => new Response("") }), /carried no body/);
await assert.rejects(importCapturedURL(entered, {
  fetch: async () => remoteResponse("unknown format", "application/octet-stream", "https://capture.example/unknown"),
}), /Unsupported remote document/);
globalThis.fetch = originalFetch;
console.log("PASS URL caps and refusals, document dispatch, final-address resource resolution and no local reads");
console.log("PASS plain raster and SVG URLs open as editable media layers");

const open = new SceneGraph();
const page = open.getPages()[0];
const sentinel = open.createNode("RECTANGLE", page.id, { name: "Already open" });
const rectangle = (name, w) => Rect({ name, w, h: 24, fill: "#ce5f47" });
const row = Frame({ name: "JSX row", w: 92, h: 36, flex: "row", p: 6, gap: 8 },
  rectangle("First", 24), rectangle("Second", 36));
const [placedRow, sibling] = await importDesignJSX(Fragment({ children: [row, rectangle("Sibling", 24)] }),
  open, page.id, { insert_index: 0 });
assert.deepEqual(page.childIds, [placedRow.id, sibling.id, sentinel.id]);
assert.deepEqual(open.getChildren(placedRow.id).map(box), [[6, 6, 24, 24], [38, 6, 36, 24]]);
await assert.rejects(importDesignJSX(Fragment({}), open, page.id), /must return a Figma element/);
await assert.rejects(importDesignJSX(row, open, "missing"), /does not belong to a page/);
assert.deepEqual(page.childIds, [placedRow.id, sibling.id, sentinel.id]);
console.log("PASS Design JSX inserts all rendered roots and computes editable child layout");

const tokenFile = { path: "Brand.tokens.json", text: JSON.stringify({ Space: { $type: "number", $value: 8 } }) };
const tokenResult = importDesignTokens([tokenFile], open, { pageId: page.id });
assert.equal(tokenResult.collectionIds.length, 1);
assert.equal(tokenResult.variableIds.length, 1);
const [variable] = open.getLiveVariables();
assert.equal(variable.name, "Space");
assert.deepEqual(Object.values(variable.valuesByMode), [8]);
assert.deepEqual(importDesignTokens([], open).variableIds, []);
assert.equal(importDesignTokens([{ path: "bad.tokens.json", text: "{" }], open).bundle.issues[0].kind, "invalid-file");
assert.equal(open.getLiveVariables().length, 1);
const designMarkdown = await readDocument({
  name: "DESIGN.md", data: bytes("---\nname: Brand\ncolors:\n  primary: '#ce5f47'\n---\n# Brand"),
});
assert.equal(designMarkdown.sourceFormat, "design-md");
assert(designMarkdown.graph.getLiveVariables().some(({ name }) => name === "colors/primary"));
console.log("PASS design tokens create named collections and variables; DESIGN.md uses its document reader");

const svg = await placeSVG(open, page.id, markup, { name: "Styled SVG", x: 14, y: 48, transparentFrame: true });
assert.deepEqual(box(svg), [14, 48, 36, 36]);
assert.deepEqual(rgb(open.getChildren(svg.id)[0].fills[0].color), [53, 180, 156]);
const raster = placeRasterImage(open, page.id, { bytes: pixel, name: "Tile.png", x: 58, y: 48, width: 36, height: 36 });
const duplicate = await placeMediaAsset(open, page.id, { bytes: pixel, name: "Copy.png", mimeType: "image/png" }, { width: 12, height: 12 });
const unnamedRaster = placeRasterImage(open, page.id, { bytes: pixel });
assert.equal(typeof unnamedRaster.name, "string");
const svgByName = await placeMediaAsset(open, page.id, { bytes: bytes(markup), name: "Mark.svg" });
assert.equal(svgByName.name, "Mark");
assert.deepEqual(box(raster), [58, 48, 36, 36]);
const [{ imageHash, imageScaleMode, type }] = raster.fills;
assert.deepEqual([raster.type, type, imageScaleMode], ["RECTANGLE", "IMAGE", "FILL"]);
assert.equal(imageHash, duplicate.fills[0].imageHash);
assert.deepEqual(open.images.get(imageHash), pixel);
assert.equal(open.images.size, 1);
const widePNG = grayscalePNG(8192, 7);
assert.deepEqual(box(placeRasterImage(open, page.id, { bytes: widePNG })), [0, 0, 4096, 4]);
assert.deepEqual(box(placeRasterImage(open, page.id, { bytes: widePNG, width: 5000, height: 15 })), [0, 0, 5000, 15]);
// SOI, Exif orientation 6, and a baseline JPEG frame header storing 640 × 480.
const rotatedJPEG = Buffer.from(
  "ffd8ffe1002245786966000049492a0008000000010012010300010000000600000000000000" +
  "ffc000110801e0028003011100021101031101",
  "hex",
);
assert.deepEqual(box(placeRasterImage(open, page.id, { bytes: rotatedJPEG })), [0, 0, 480, 640]);
assert.equal(findDocumentReader("Tile.png", "image/png"), null);
assert.equal(findDocumentReader("Mark.svg", "image/svg+xml"), null);
const children = [...page.childIds];
assert.equal(await placeSVG(open, page.id, "<svg/>"), null);
await assert.rejects(placeMediaAsset(open, page.id, { bytes: pixel, name: "Map.drawio.png", mimeType: "image/png" }), /must be opened/);
await assert.rejects(placeMediaAsset(open, page.id, { bytes: bytes(markup), name: "Map.drawio.svg", mimeType: "image/svg+xml" }), /must be opened/);
await assert.rejects(placeMediaAsset(open, page.id, { bytes: pixel, name: "Unknown.raw" }), /Unsupported placement media/);
assert.throws(() => placeRasterImage(open, page.id, { bytes: new Uint8Array(), name: "Bad.png" }), /Invalid raster image/);
assert.deepEqual(page.childIds, children);
assert.equal(open.getNode(sentinel.id), sentinel);
console.log("PASS SVG stylesheet paint and raster image fills placed without replacing the open graph");

if (visualOut) {
  const { chromium } = await import("@playwright/test");
  const format = new IORegistry(BUILTIN_IO_FORMATS);
  const svg = await format.exportContent("svg", {
    graph: headless, target: { scope: "selection", nodeIds: [layers(headless)[0].id] },
  });
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 168, height: 100 }, deviceScaleFactor: 3 });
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
        pixels: [[110, 26], [12, 26]].map(([x, y]) => [...context.getImageData(x, y, 1, 1).data]),
      };
    });
    assert.deepEqual(rendered, { size: [120, 52], pixels: [[236, 133, 111, 255], [255, 255, 255, 255]] });
    await page.screenshot({ path: visualOut });
    console.log("PASS headless Chrome authored HTML export paint and image samples; captured 504×300 PNG");
  } finally {
    await browser.close();
  }
}
console.log("6 authored format checks passed");
