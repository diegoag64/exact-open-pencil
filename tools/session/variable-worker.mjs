import assert from "node:assert/strict";
import { once } from "node:events";
import { readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join } from "node:path";
import { parseArgs } from "node:util";

const [source, work, ...args] = process.argv.slice(2);
const { values } = parseArgs({ args, options: {
  "write-visual": { type: "string" }, "base-admission": { type: "boolean" },
} });
const { chromium } = await import(join(source, "node_modules/@playwright/test/index.mjs"));
const expected = JSON.parse(await readFile(join(work, "expected.json"), "utf8"));
const mime = { ".js": "text/javascript", ".wasm": "application/wasm", ".ttf": "font/ttf",
  ".woff2": "font/woff2", ".png": "image/png", ".fig": "application/octet-stream" };
const server = createServer(async (req, res) => {
  if (req.url === "/") return res.setHeader("content-type", "text/html").end("<!doctype html>");
  const path = /^\/(?:labels\.fig|core-\d\.png)$/.test(req.url) ? join(work, req.url)
    : /^\/[-\w.]+$/.test(req.url) && mime[extname(req.url)] && join(work, "assets", req.url);
  try {
    if (!path) throw Error("Unknown asset");
    res.setHeader("content-type", mime[extname(path)]).end(await readFile(path));
  } catch {
    res.writeHead(404).end();
  }
});
const browser = await chromium.launch();
try {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const origin = "http://127.0.0.1:" + server.address().port;
  const tab = await browser.newPage();
  const external = [];
  await tab.route("**/*", route => {
    if (new URL(route.request().url()).origin === origin) return route.continue();
    external.push(route.request().url());
    return route.abort();
  });
  await tab.goto(origin);
  const result = await tab.evaluate(async ({ intents, labels, visual, baseAdmission }) => {
    const worker = new Worker("/worker.js", { type: "module" });
    let state;
    function ask(op, args) {
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(Error("worker timeout")), 15000);
        worker.onerror = event => {
          clearTimeout(timer);
          reject(Error(event.message));
        };
        worker.onmessage = ({ data }) => {
          if (data.progress) return;
          clearTimeout(timer);
          resolve(data);
        };
        worker.postMessage({ op, requestId: crypto.randomUUID(), revision: state?.revision,
          visit: state?.visit, ...args });
      });
    }
    const strip = document.createElement("canvas");
    strip.width = (198 + 16) * labels.length + 16;
    strip.height = 148;
    const context = strip.getContext("2d");
    context.fillStyle = "#f1f3f6";
    context.fillRect(0, 0, strip.width, strip.height);
    context.fillStyle = "#222831";
    context.font = "13px sans-serif";
    const trace = [];
    async function capture(reply, i) {
      const stage = labels[i];
      if (reply.error) throw Error(stage + ": " + reply.error);
      state = reply.result;
      const [frame] = state.rows;
      const { data, dx, dy } = state.images.find(image => image.id === frame.id) ?? {};
      if (!data) throw Error(stage + ": no fresh frame raster");
      const bitmap = await createImageBitmap(new Blob([data], { type: "image/png" }));
      const core = await createImageBitmap(await (await fetch(`/core-${i}.png`)).blob());
      const actualSize = [dx, dy, bitmap.width, bitmap.height];
      const expectedSize = [0, 0, core.width, core.height];
      const pixels = image => {
        const canvas = new OffscreenCanvas(image.width, image.height);
        const ctx = canvas.getContext("2d");
        ctx.drawImage(image, 0, 0);
        return ctx.getImageData(0, 0, image.width, image.height).data;
      };
      const a = pixels(bitmap), b = pixels(core);
      const differences = a.reduce((n, byte, j) => n + (byte !== b[j]), 0);
      if (visual) {
        const x = 16 + i * (198 + 16);
        context.fillText(stage, x, 22);
        context.drawImage(bitmap, x, 30);
      }
      bitmap.close();
      core.close();
      const boxes = [frame, ...frame.contents].map(({ name, x, y, width, height }) =>
        ({ name, x, y, width, height }));
      trace.push({ stage, boxes, actualSize, expectedSize, differences, revision: state.revision, dirty: state.dirty });
    }
    try {
      const data = await (await fetch("/labels.fig")).arrayBuffer();
      await capture(await ask("open", { name: "Labels.fig", data }), 0);
      if (baseAdmission) {
        const errors = [];
        for (const intent of intents.slice(0, 2)) errors.push((await ask("apply", { intent })).error);
        return { errors };
      }
      const invalid = await ask("apply", { intent: { ...intents[0], id: "missing" } });
      const empty = await ask("apply", { intent: { kind: "undo" } });
      for (const [i, intent] of intents.entries()) await capture(await ask("apply", { intent }), i + 1);
      return { trace, invalid: invalid.error, empty: [empty.error, empty.result?.revision],
        png: visual && strip.toDataURL("image/png").split(",")[1] };
    } finally {
      worker.terminate();
    }
  }, { ...expected, visual: !!values["write-visual"], baseAdmission: !!values["base-admission"] });
  assert.deepEqual(external, [], "worker must stay offline");
  if (values["base-admission"]) {
    assert.deepEqual(result.errors, ["unmeasured-text", "unmeasured-text"]);
    console.log("Base with admission only: variableValue and styleApply both refused unmeasured-text");
  } else {
    assert.equal(result.invalid, "unknown-variable");
    assert.deepEqual(result.empty, ["empty-history", undefined]);
    assert.equal(result.trace.length, expected.trace.length);
    for (const [i, { stage, boxes, actualSize, expectedSize, differences, revision, dirty }] of result.trace.entries()) {
      assert.equal(revision, i, stage);
      assert.equal(dirty, i !== 0 && i !== 4, stage);
      assert.deepEqual(boxes, expected.trace[i], stage + " projection");
      assert.deepEqual(actualSize, expectedSize, stage + " raster bounds");
      assert.equal(differences, 0, stage + " raster RGBA channel differences");
      console.log(stage, { revision, dirty, boxes: boxes.map(({ x, y, width, height }) => [x, y, width, height]) });
    }
    if (values["write-visual"]) await writeFile(values["write-visual"], Buffer.from(result.png, "base64"));
    console.log("Chromium", browser.version(), "· FIG worker: 7 projections and RGBA rasters matched Core");
    console.log("Empty undo and unknown variable left revision unchanged");
  }
} finally {
  await browser.close();
  server.close();
}
