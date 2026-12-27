import assert from "node:assert/strict";
import { once } from "node:events";
import { readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join } from "node:path";

const [source, work, visual] = process.argv.slice(2);
const { chromium } = await import(join(source, "node_modules/@playwright/test/index.mjs"));
const expected = JSON.parse(await readFile(join(work, "expected.json"), "utf8"));
const mime = { ".js": "text/javascript", ".wasm": "application/wasm", ".ttf": "font/ttf",
  ".fig": "application/octet-stream" };
const server = createServer(async (req, res) => {
  if (req.url === "/") return res.setHeader("content-type", "text/html").end("<!doctype html>");
  const path = req.url === "/layout.fig" ? join(work, "layout.fig")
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
  const labels = ["Open", "Gap", "Hug height", "Undo height", "Undo gap", "Redo gap", "Redo height"];
  const { trace, png } = await tab.evaluate(async ({ labels, visual }) => {
    const worker = new Worker("/worker.js", { type: "module" });
    let state;
    let shaderDraws = 0;
    function ask(stage, op, args) {
      return new Promise((resolve, reject) => {
        const fail = error => reject(Error(stage + ": " + error));
        const timer = setTimeout(() => fail("worker timeout"), 15000);
        worker.onerror = event => {
          clearTimeout(timer);
          fail(event.message);
        };
        worker.onmessage = ({ data, ports }) => {
          if (data.procedural) {
            shaderDraws++;
            ports[0].postMessage(data.procedural.input);
            return;
          }
          clearTimeout(timer);
          if (data.error) return fail(data.error);
          resolve(data.result);
        };
    worker.postMessage({ op, requestId: crypto.randomUUID(), revision: state?.revision,
          visit: state?.visit, ...args });
      });
    }
    const strip = document.createElement("canvas");
    strip.width = labels.length * 128;
    strip.height = 144;
    const preview = strip.getContext("2d");
    preview.fillStyle = "#f1f3f6";
    preview.fillRect(0, 0, strip.width, strip.height);
    preview.fillStyle = "#222831";
    preview.font = "13px sans-serif";
    const trace = [];
    async function capture(stage, result) {
      state = result;
      const [frame] = state.rows;
      const { data, dx, dy } = state.images.find(image => image.id === frame.id) ?? {};
      if (!data) throw Error(stage + ": missing fresh frame raster");
      const bitmap = await createImageBitmap(new Blob([data], { type: "image/png" }));
      const canvas = document.createElement("canvas");
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      ctx.drawImage(bitmap, 0, 0);
      const left = frame.x + dx, top = frame.y + dy;
      const rgba = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      function ink(match) {
        let x0 = canvas.width, y0 = canvas.height, x1 = -1, y1 = -1;
        for (let y = 0, i = 0; y < canvas.height; y++) {
          for (let x = 0; x < canvas.width; x++, i += 4) {
            if (rgba[i + 3] !== 255 || !match(rgba[i], rgba[i + 2])) continue;
            x0 = Math.min(x, x0);
            y0 = Math.min(y, y0);
            x1 = Math.max(x, x1);
            y1 = Math.max(y, y1);
          }
        }
        return [left + x0, top + y0, x1 - x0 + 1, y1 - y0 + 1];
      }
      const boxes = [frame, ...(frame.contents ?? [])].map(({ id, name, x, y, width, height }) =>
        ({ id, name, x, y, width, height }));
      trace.push({ stage, revision: state.revision, dirty: state.dirty, boxes,
        raster: [[left, top, bitmap.width, bitmap.height], ink((r, b) => r === 0 && b === 255),
          ink((r, b) => r === 255 && b === 0)] });
      const offset = (trace.length - 1) * 128 + 14;
      preview.fillText(stage, offset, 19);
      preview.drawImage(bitmap, offset, 28);
      bitmap.close();
    }
    try {
      const data = await (await fetch("/layout.fig")).arrayBuffer();
      await capture(labels[0], await ask(labels[0], "open", { name: "Layout.fig", data }));
      for (const name of ["Hidden vector", "Hidden Boolean"]) {
        if (!state.rows.find(row => row.name === name)?.hidden) throw Error(name + " is a canvas hit target");
      }
      const [{ id }] = state.rows;
      const refused = await ask("Flatten leading frame", "apply", {
        intent: { kind: "vector", op: "flatten", ids: [id] },
      }).then(() => null, error => error.message);
      if (refused !== "Flatten leading frame: Unsupported page contents")
        throw Error(refused ?? "Flatten left populated frames on an unsupported page");
      const intents = [
        { kind: "layout", id, field: "itemSpacing", value: 18 },
        { kind: "layout", id, field: "heightSizing", value: "HUG" },
        { kind: "undo" }, { kind: "undo" }, { kind: "redo" }, { kind: "redo" },
      ];
      for (const [i, intent] of intents.entries()) {
        if (i === 1) {
          let overflow;
          try {
            await ask("Overflow", "apply", { intent: { kind: "layout", id, field: "itemSpacing", value: 9000 } });
          } catch (error) {
            overflow = error.message;
          }
          if (overflow !== "Overflow: Unsupported page contents") throw Error(overflow ?? "Overflow was accepted");
        }
        const stage = labels[i + 1];
        await capture(stage, await ask(stage, "apply", { intent }));
      }
      const inkFrame = state.rows.find(row => row.name === "Ink overflow");
      let inkError;
      try {
        await ask("Ink overflow", "apply", {
          intent: { kind: "layout", id: inkFrame.id, field: "itemSpacing", value: 8030 },
        });
      } catch (error) {
        inkError = error.message;
      }
      if (inkError !== "Ink overflow: Unsupported page contents") throw Error(inkError ?? "Ink overflow was accepted");
      const undone = await ask("Undo after ink overflow", "apply", { intent: { kind: "undo" } });
      if (undone.revision !== 7 || undone.rows[0].height !== 104) throw Error("Ink overflow changed history");
      state = undone;
      const shaderFrame = state.rows.find(row => row.name === "Shader column");
      for (const [intent, y] of [
        [{ kind: "layout", id: shaderFrame.id, field: "itemSpacing", value: 18 }, 38],
        [{ kind: "undo" }, 24], [{ kind: "redo" }, 38],
      ]) {
        const before = shaderDraws;
        state = await ask("Shader " + intent.kind, "apply", { intent, effectInput: true });
        if (shaderDraws !== before + 1) throw Error("Shader " + intent.kind + ": saved poster was not redrawn");
        const image = state.images.find(({ id }) => id === shaderFrame.id);
        const bitmap = await createImageBitmap(new Blob([image.data], { type: "image/png" }));
        const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
        const ctx = canvas.getContext("2d");
        ctx.drawImage(bitmap, 0, 0);
        bitmap.close();
        const red = top => ctx.getImageData(4, top - image.dy, 1, 1).data[0];
        if (red(y) !== 255 || red(y - 1) === 255) throw Error("Shader " + intent.kind + ": stale gap pixels");
      }
      for (const [axis, end] of [["height", { x: 80, y: 180 }], ["width", { x: 24, y: 236 }]]) {
        state = await ask("Straight vector", "apply", {
          intent: { kind: "vector", op: "penCommit", points: [{ x: 24, y: 180 }, end] },
        });
        const row = state.rows.find(row => row.id === state.selection[0]);
        if (row?.[axis] !== 0 || !row.boxHit || !state.images.some(image => image.id === row.id))
          throw Error("Painted zero-" + axis + " vector needs a padded canvas hit box");
      }
      return { trace, png: visual && strip.toDataURL("image/png").split(",")[1] };
    } finally {
      worker.terminate();
    }
  }, { labels, visual: Boolean(visual) });
  assert.deepEqual(external, [], "worker must stay offline");
  assert.equal(trace.length, expected.length);
  const geometry = ({ x, y, width, height }) => [x, y, width, height];
  for (const [i, { stage, revision, dirty, boxes, raster }] of trace.entries()) {
    assert.equal(revision, i, stage);
    assert.equal(dirty, i !== 0 && i !== 4, stage);
    // This fixture uses integer geometry, so both rows and PNG ink must match exactly.
    assert.deepEqual(boxes, expected[i], stage + " projection");
    assert.deepEqual(raster, expected[i].map(geometry), stage + " raster");
    console.log(stage, { revision, dirty, boxes: boxes.map(geometry) });
  }
  if (visual) await writeFile(visual, Buffer.from(png, "base64"));
  console.log("Chromium", browser.version(), "· .fig worker: 7 projections and rasters matched Core");
  console.log("Overflowing gap rejected without advancing revision or history");
  console.log("Overflowing fixed text ink rejected without advancing revision or history");
  console.log("Shader poster pixels refreshed after gap edit, undo, and redo");
} finally {
  await browser.close();
  server.close();
}
