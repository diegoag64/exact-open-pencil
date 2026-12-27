import assert from "node:assert/strict";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const [dist, proof] = process.argv.slice(2).map(path => resolve(path));
const { chromium } = await import(pathToFileURL(resolve(".parity/source/node_modules/@playwright/test/index.mjs")));
const mime = { ".js": "text/javascript", ".wasm": "application/wasm" };
const server = createServer(async (req, res) => {
  const { pathname } = new URL(req.url, "http://localhost");
  if (pathname === "/") return res.setHeader("Content-Type", "text/html").end(`<!doctype html>
    <meta charset="utf-8"><title>FIG media transaction</title>
    <style>
      body { margin: 32px; background: #f5f5f5; color: #191919; font: 16px system-ui; }
      main { display: grid; grid-template-columns: repeat(3, 258px); gap: 14px; }
      figure { margin: 0; background: white; padding: 12px; border: 1px solid #ddd; border-radius: 10px; }
      canvas { width: 232px; height: 116px; }
      figcaption { margin-top: 6px; }
    </style>
    <h1>FIG image crop and replacement</h1><main></main>`);
  const file = resolve(dist, "." + pathname);
  try {
    if (!file.startsWith(dist + "/")) throw Error("Outside build");
    const data = await readFile(file);
    res.writeHead(200, { "Content-Type": mime[extname(file)] ?? "application/octet-stream" }).end(data);
  } catch {
    res.writeHead(404).end();
  }
});

const browser = await chromium.launch();
try {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const origin = "http://127.0.0.1:" + server.address().port;
  const page = await browser.newPage({ viewport: { width: 870, height: 466 } });
  await page.route("**/*", route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  await page.goto(origin);
  const result = await page.evaluate(async () => {
    function openWorker() {
      const worker = new Worker("/worker.js", { type: "module" });
      let effectDraws = 0;
      return {
        get effectDraws() { return effectDraws; },
        ask: message => new Promise((resolve, reject) => {
          const timeout = setTimeout(() => reject(Error("Worker timed out: " + message.op)), 15000);
          worker.onmessage = ({ data, ports }) => {
            if (data.progress) return;
            if (data.procedural) {
              const { input } = data.procedural;
              if (input) effectDraws++;
              ports[0].postMessage(input ?? null);
              ports[0].close();
              return;
            }
            clearTimeout(timeout);
            if (data.error || data.unsupportedPage) reject(Error(data.error ?? "Unsupported FIG page"));
            else resolve(data.result);
          };
          worker.onerror = event => {
            clearTimeout(timeout);
            reject(Error(event.message));
          };
          worker.postMessage(message);
        }),
        close: () => worker.terminate(),
      };
    }
    async function png(left, right) {
      const canvas = new OffscreenCanvas(128, 64);
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = left;
      ctx.fillRect(0, 0, 64, 64);
      ctx.fillStyle = right;
      ctx.fillRect(64, 0, 64, 64);
      return new Uint8Array(await (await canvas.convertToBlob()).arrayBuffer());
    }
    async function show(state, title) {
      if (state.images.length !== 1) throw Error(title + ": expected one updated worker raster");
      const figure = document.createElement("figure");
      const canvas = document.createElement("canvas");
      const caption = document.createElement("figcaption");
      caption.textContent = title;
      figure.append(canvas, caption);
      document.querySelector("main").append(figure);
      const bitmap = await createImageBitmap(new Blob([state.images[0].data], { type: "image/png" }));
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(bitmap, 0, 0);
      bitmap.close();
      return [0.25, 0.75].map(x =>
        Array.from(ctx.getImageData(canvas.width * x, canvas.height / 2, 1, 1).data));
    }
    const original = await png("#d92348", "#3665e8");
    const replacement = await png("#fbbc12", "#149c58");
    const mimeType = "image/png";
    const seed = openWorker();
    let file;
    try {
      const { revision } = await seed.ask({ op: "new" });
      await seed.ask({ op: "transfer", action: "drop", revision, input: {
        text: {}, files: [new File([original], "Photo.png", { type: mimeType })],
      } });
      file = (await seed.ask({ op: "snapshot" })).data;
    } finally {
      seed.close();
    }
    const worker = openWorker(), reopen = openWorker();
    try {
      let state = await worker.ask({ op: "open", name: "Media.fig", data: file });
      const nodeId = state.rows[0].id;
      const apply = async (intent, effectInput) => {
        state = await worker.ask({ op: "apply", revision: state.revision, requestId: crypto.randomUUID(), intent, effectInput });
      };
      const media = async (action, options) => {
        ({ state } = await worker.ask({ op: "transfer", action, revision: state.revision, nodeId, ...options }));
      };
      const pixels = [], history = [];
      const stage = async title => {
        pixels.push(await show(state, title));
        history.push([state.revision, state.undo, state.redo]);
      };
      await stage("Original image");
      const crop = { x: 0.5, y: 0, width: 0.5, height: 1 };
      await media("cropImage", { crop });
      await stage("Cropped to the right half");
      try {
        await media("replaceImage", { bytes: replacement.slice(0, 33), mimeType });
        throw Error("Accepted a truncated replacement PNG");
      } catch (error) {
        if (!/could not be decoded/i.test(error.message)) throw error;
      }
      await media("replaceImage", { bytes: replacement, mimeType });
      await stage("Replacement keeps the crop");
      await apply({ kind: "undo" });
      await stage("One undo restores the image");
      await apply({ kind: "redo" });
      await stage("One redo restores the replacement");
      const saved = await worker.ask({ op: "snapshot" });
      await apply({ kind: "setShaderEffects", id: nodeId, presets: [{ components: [{ type: "WaveDistortion" }] }] }, true);
      const effectDraws = [{ setup: worker.effectDraws }];
      await media("cropImage", { crop: { ...crop, x: 0 }, effectInput: true });
      effectDraws.push({ crop: worker.effectDraws });
      await media("replaceImage", { bytes: original, mimeType, effectInput: true });
      effectDraws.push({ replacement: worker.effectDraws });
      state = await reopen.ask({ op: "open", name: "Media.fig", data: saved.data });
      await stage("Saved and reopened");
      return { pixels, history, effectDraws };
    } finally {
      worker.close();
      reopen.close();
    }
  });
  const red = [217, 35, 72, 255], blue = [54, 101, 232, 255], green = [20, 156, 88, 255];
  assert.deepEqual(result.pixels, [[red, blue], [blue, blue], [green, green], [blue, blue], [green, green], [green, green]]);
  assert.deepEqual(result.history, [[0, null, null], [1, "Crop image", null], [2, "Replace image", null],
    [3, "Crop image", "Replace image"], [4, "Replace image", null], [0, null, null]]);
  assert.deepEqual(result.effectDraws, [{ setup: 1 }, { crop: 2 }, { replacement: 3 }]);
  if (proof) await page.screenshot({ path: proof, animations: "disabled" });
  console.log(`PASS Chromium ${browser.version()}: worker raster pixels, crop, replacement, one-step undo/redo and FIG reopen`);
  console.log("PASS shader effect inputs refreshed after crop and replacement");
} finally {
  await browser.close();
  server.close();
}
