import assert from "node:assert/strict";
import { once } from "node:events";
import { readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join } from "node:path";
import { parseArgs } from "node:util";

const [source, work, ...args] = process.argv.slice(2);
const { values } = parseArgs({ args, options: { "write-visual": { type: "string" } } });
const { chromium } = await import(join(source, "node_modules/@playwright/test/index.mjs"));
const mime = { ".js": "text/javascript", ".wasm": "application/wasm", ".ttf": "font/ttf",
  ".woff2": "font/woff2", ".fig": "application/octet-stream" };
const server = createServer(async (req, res) => {
  if (req.url === "/") return res.setHeader("content-type", "text/html").end("<!doctype html>");
  const path = req.url === "/modes.fig" ? join(work, req.url)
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
  const result = await tab.evaluate(async visual => {
    const openWorker = () => new Worker("/worker.js", { type: "module" });
    let worker = openWorker(), state, image;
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
    async function project(op, args) {
      const reply = await ask(op, args);
      if (reply.error) throw Error(reply.error);
      state = reply.result;
      const frame = state.rows.find(row => row.name === "Parent");
      image = state.images.find(entry => entry.id === frame.id)?.data ?? image;
    }
    const apply = intent => project("apply", { intent });
    const selectChild = () => apply({ kind: "select", ids: [state.rows.find(row => row.name === "Parent").parts[0].id] });
    const raster = document.createElement("canvas");
    raster.width = 540;
    raster.height = 128;
    const context = raster.getContext("2d");
    context.fillStyle = "white";
    context.fillRect(0, 0, raster.width, raster.height);
    context.fillStyle = "black";
    context.font = "13px sans-serif";
    const trace = [];
    async function capture(label) {
      const bitmap = await createImageBitmap(new Blob([image], { type: "image/png" }));
      const x = trace.length * 108;
      context.fillText(label, x + 8, 20);
      context.drawImage(bitmap, x + 8, 34);
      bitmap.close();
      const pixel = [...context.getImageData(x + 28, 54, 1, 1).data];
      trace.push({ label, modes: state.variableModes, pixel, revision: state.revision,
        dirty: state.dirty, undo: state.undo, redo: state.redo });
    }
    try {
      await project("open", { name: "Modes.fig", data: await (await fetch("/modes.fig")).arrayBuffer() });
      const empty = state.variableModes;
      await selectChild();
      if (!state.variableModes?.length) throw Error("Selected child has no variable mode projection");
      await capture("Inherited");
      const [theme] = state.variableModes;
      const [day] = theme.modes;
      const intent = { kind: "variableMode", id: state.selection[0], collectionId: theme.collectionId, modeId: day.id };
      const bad = await ask("apply", { intent: { ...intent, modeId: "unknown" } });
      await selectChild(); // Uses the same displayed revision; would fail if the refusal advanced it.
      const refused = [bad.error, state.revision, state.dirty, state.undo, state.redo, state.variableModes];
      await apply(intent);
      await capture("Explicit Day");
      await apply({ ...intent, modeId: null });
      await capture("Cleared");
      await apply({ kind: "undo" });
      await capture("Undo");
      const saved = await ask("save");
      if (saved.error) throw Error(saved.error);
      await project("ack", { written: true });
      worker.terminate();
      worker = openWorker();
      state = image = undefined;
      await project("open", { name: "Modes.fig", data: saved.result.data });
      await selectChild();
      await capture("Reopened");
      const { id } = state.rows.find(row => row.name === "Removed override");
      await apply({ kind: "select", ids: [id] });
      const [removed] = state.variableModes;
      await apply({ kind: "variableMode", id, collectionId: removed.collectionId, modeId: null });
      const [removedCleared] = state.variableModes;
      return { empty, trace, refused, removed, removedCleared,
        png: visual && raster.toDataURL("image/png").split(",")[1] };
    } finally {
      worker.terminate();
    }
  }, !!values["write-visual"]);
  assert.deepEqual(external, []);
  assert.deepEqual(result.empty, [], "no selected layer");
  const [{ modes: [theme], revision: initial, dirty, undo, redo }] = result.trace;
  const { collectionName, modes: [day, night] } = theme;
  assert.equal(collectionName, "Theme");
  assert.deepEqual(theme.modes.map(mode => mode.name), ["Day", "Night"]);
  const { removed, removedCleared } = result;
  assert.ok(removed.explicitModeId && !removed.modes.some(({ id }) => id === removed.explicitModeId));
  assert.equal(removed.effectiveModeId, removed.modes[0].id);
  assert.deepEqual(removedCleared, { ...removed, explicitModeId: null });
  assert.deepEqual([dirty, undo, redo], [false, null, null]);
  assert.deepEqual(result.refused, ["unknown-mode", initial, dirty, undo, redo, [theme]]);
  console.log("Unknown mode refused; revision, dirty state, history and modes unchanged");
  for (const [i, { label, modes: [mode], pixel, revision }] of result.trace.entries()) {
    const inherited = i === 0 || i === 2;
    assert.equal(mode.explicitModeId, inherited ? null : mode.modes[0].id, label);
    assert.equal(mode.effectiveModeId, (inherited ? mode.modes[1] : mode.modes[0]).id, label);
    assert.deepEqual(mode.modes.map(({ name }) => name), [day.name, night.name], label);
    assert.deepEqual(pixel, inherited ? [0, 0, 255, 255] : [255, 0, 0, 255], label);
    assert.equal(revision, i === 4 ? 0 : initial + i, label);
    console.log(`${label}: revision ${revision}, explicit ${inherited ? "none" : day.name}, effective ${inherited ? night.name : day.name}, RGBA ${pixel.join(",")}`);
  }
  console.log("Removed mode override remains clearable without changing the effective mode");
  if (values["write-visual"]) await writeFile(values["write-visual"], Buffer.from(result.png, "base64"));
  console.log("Chromium", browser.version(), "· selected-layer modes, FIG worker raster and save/reopen passed");
} finally {
  await browser.close();
  server.close();
}
