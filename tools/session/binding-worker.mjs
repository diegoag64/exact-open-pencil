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
  const path = req.url === "/bindings.fig" ? join(work, req.url)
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
    const childRow = () => state.rows.find(row => row.name === "Parent").parts[0];
    const selectChild = () => apply({ kind: "select", ids: [childRow().id] });
    const raster = document.createElement("canvas");
    raster.width = 756;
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
      const left = [...context.getImageData(x + 28, 54, 1, 1).data];
      const right = [...context.getImageData(x + 78, 54, 1, 1).data];
      const child = childRow();
      trace.push({ label, bindings: state.variableBindings, left, right, width: child.width,
        revision: state.revision, dirty: state.dirty, undo: state.undo, redo: state.redo });
    }
    try {
      await project("open", { name: "Bindings.fig", data: await (await fetch("/bindings.fig")).arrayBuffer() });
      const empty = state.variableBindings;
      await selectChild();
      if (!state.variableBindings?.length) throw Error("Selected child has no variable binding projection");
      await capture("Unbound");
      const fill = state.variableBindings.find(entry => entry.field === "fills/0/color");
      const width = state.variableBindings.find(entry => entry.field === "width");
      const accent = fill?.variables.find(entry => entry.name === "Accent");
      const cardWidth = width?.variables.find(entry => entry.name === "CardWidth");
      if (!accent || !cardWidth) throw Error("Missing expected Accent or CardWidth variable options");
      const fillIntent = { kind: "variableBinding", id: state.selection[0], field: "fills/0/color", variableId: accent.id };
      const badUnknown = await ask("apply", { intent: { ...fillIntent, variableId: "unknown" } });
      await selectChild();
      const refusedUnknown = [badUnknown.error, state.revision, state.dirty, state.undo, state.redo, state.variableBindings];
      const badType = await ask("apply", { intent: { ...fillIntent, variableId: cardWidth.id } });
      await selectChild();
      const refusedType = [badType.error, state.revision, state.dirty, state.undo, state.redo, state.variableBindings];
      await apply(fillIntent);
      await capture("Bound Fill");
      await apply({ kind: "variableBinding", id: state.selection[0], field: "width", variableId: cardWidth.id });
      await capture("Bound Width");
      await apply({ ...fillIntent, variableId: null });
      await capture("Unbound Fill");
      await apply({ kind: "undo" });
      await capture("Undo");
      const saved = await ask("save");
      if (saved.error) throw Error(saved.error);
      await project("ack", { written: true });
      worker.terminate();
      worker = openWorker();
      state = image = undefined;
      await project("open", { name: "Bindings.fig", data: saved.result.data });
      await selectChild();
      await capture("Reopened");
      const [reopenedTheme] = state.variableModes;
      await apply({ kind: "variableMode", id: state.selection[0],
        collectionId: reopenedTheme.collectionId, modeId: reopenedTheme.modes[0].id });
      await capture("Reopened Day");
      const { id } = state.rows.find(row => row.name === "Stale bound");
      await apply({ kind: "select", ids: [id] });
      const staleBefore = state.variableBindings.find(entry => entry.field === "fills/0/color");
      await apply({ kind: "variableBinding", id, field: "fills/0/color", variableId: null });
      const staleAfter = state.variableBindings.find(entry => entry.field === "fills/0/color");
      return { empty, trace, refusedUnknown, refusedType, staleBefore, staleAfter,
        png: visual && raster.toDataURL("image/png").split(",")[1] };
    } finally {
      worker.terminate();
    }
  }, !!values["write-visual"]);
  assert.deepEqual(external, []);
  assert.deepEqual(result.empty, [], "no selected layer");
  const [{ bindings: initialBindings, revision: initial, dirty, undo, redo }] = result.trace;
  const fill0 = initialBindings.find(entry => entry.field === "fills/0/color");
  const width0 = initialBindings.find(entry => entry.field === "width");
  assert.deepEqual(fill0.variables.map(entry => entry.name), ["Brand", "Accent"]);
  assert.deepEqual(width0.variables.map(entry => entry.name), ["CardWidth"]);
  assert.deepEqual([dirty, undo, redo], [false, null, null]);
  assert.deepEqual(result.refusedUnknown, ["unknown-variable", initial, dirty, undo, redo, initialBindings]);
  assert.deepEqual(result.refusedType, ["type", initial, dirty, undo, redo, initialBindings]);
  console.log("Unknown variable and type mismatch refused; revision, dirty state, history and bindings unchanged");
  const accentId = fill0.variables.find(entry => entry.name === "Accent").id;
  const cardWidthId = width0.variables.find(entry => entry.name === "CardWidth").id;
  const expected = [
    { fill: null, width: null, pxWidth: 32, left: [128, 128, 128, 255], right: [255, 255, 255, 255], rev: initial },
    { fill: accentId, width: null, pxWidth: 32, left: [0, 0, 255, 255], right: [255, 255, 255, 255], rev: initial + 1 },
    { fill: accentId, width: cardWidthId, pxWidth: 64, left: [0, 0, 255, 255], right: [0, 0, 255, 255], rev: initial + 2 },
    { fill: null, width: cardWidthId, pxWidth: 64, left: [0, 0, 255, 255], right: [0, 0, 255, 255], rev: initial + 3 },
    { fill: accentId, width: cardWidthId, pxWidth: 64, left: [0, 0, 255, 255], right: [0, 0, 255, 255], rev: initial + 4 },
    { fill: accentId, width: cardWidthId, pxWidth: 64, left: [0, 0, 255, 255], right: [0, 0, 255, 255], rev: 0 },
    { fill: accentId, width: cardWidthId, pxWidth: 56, left: [255, 0, 0, 255], right: [255, 255, 255, 255], rev: 1 },
  ];
  for (const [i, step] of result.trace.entries()) {
    const want = expected[i];
    const fill = step.bindings.find(entry => entry.field === "fills/0/color");
    const width = step.bindings.find(entry => entry.field === "width");
    if (i >= 5) {
      assert.equal(fill.variables.find(entry => entry.id === fill.boundVariableId)?.name, "Accent", step.label);
      assert.equal(width.variables.find(entry => entry.id === width.boundVariableId)?.name, "CardWidth", step.label);
    } else {
      assert.equal(fill.boundVariableId, want.fill, step.label);
      assert.equal(width.boundVariableId, want.width, step.label);
    }
    assert.equal(step.width, want.pxWidth, step.label);
    assert.deepEqual(step.left, want.left, `${step.label} left pixel`);
    assert.deepEqual(step.right, want.right, `${step.label} right pixel`);
    assert.equal(step.revision, want.rev, step.label);
    console.log(`${step.label}: revision ${step.revision}, fill ${fill.boundVariableId ? "Accent" : "none"}, width ${width.boundVariableId ? "CardWidth" : "none"} (${step.width}px), RGBA left ${step.left.join(",")} right ${step.right.join(",")}`);
  }
  const { staleBefore, staleAfter } = result;
  assert.ok(staleBefore.boundVariableId && !staleBefore.variables.some(({ id }) => id === staleBefore.boundVariableId));
  assert.deepEqual(staleAfter, { ...staleBefore, boundVariableId: null });
  console.log("Deleted variable binding remains clearable");
  if (values["write-visual"]) await writeFile(values["write-visual"], Buffer.from(result.png, "base64"));
  console.log("Chromium", browser.version(), "· selected-layer bindings, FIG worker raster/geometry and save/reopen passed");
} finally {
  await browser.close();
  server.close();
}
