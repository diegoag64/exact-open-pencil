import assert from "node:assert/strict";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join } from "node:path";
import { parseArgs } from "node:util";

const [source, work, ...args] = process.argv.slice(2);
const { values } = parseArgs({ args, options: { "write-visual": { type: "string" } } });
const { chromium } = await import(join(source, "node_modules/@playwright/test/index.mjs"));
const mime = { ".js": "text/javascript", ".mjs": "text/javascript", ".wasm": "application/wasm",
  ".ttf": "font/ttf", ".woff2": "font/woff2", ".fig": "application/octet-stream" };
const server = createServer(async (req, res) => {
  const path = new URL(req.url, "http://local").pathname;
  if (path === "/") return res.setHeader("content-type", "text/html").end(
    '<!doctype html><meta charset="utf-8"><body style="margin:0;height:100vh;font:13px sans-serif"><div id="workspace-tabs"></div><div id="root" style="height:100vh"></div>');
  try {
    if (path.includes("..") || !mime[extname(path)]) throw Error("Unknown asset");
    res.setHeader("content-type", mime[extname(path)]).end(await readFile(join(work, "site", path)));
  } catch {
    res.writeHead(404).end();
  }
});
const browser = await chromium.launch();
try {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const origin = "http://127.0.0.1:" + server.address().port;
  const tab = await browser.newPage({ locale: "en-US", viewport: { width: 1100, height: 900 } });
  const external = [], errors = [];
  tab.on("pageerror", error => errors.push(error.message));
  await tab.route("**/*", route => {
    if (new URL(route.request().url()).origin === origin) return route.continue();
    external.push(route.request().url());
    return route.abort();
  });
  await tab.goto(origin);
  await tab.evaluate(async () => {
    const { roster } = await import("/index.mjs");
    window.workspace = new roster["drawing-view"].view({ element: document.querySelector("#root"), events: { emit() {} } });
    await new Promise(resolve => setTimeout(resolve));
    await workspace.open(new File([await (await fetch("/styles.fig")).arrayBuffer()], "Styles.fig"));
  });
  const group = tab.locator(".shared-styles");
  const menu = kind => group.locator(`select[data-style-kind="${kind}"]`);
  const section = kind => group.locator(`div[data-style-kind="${kind}"]`);
  const settled = () => tab.waitForFunction(() => !workspace.busy);
  const apply = intent => tab.evaluate(intent => workspace.apply(intent), intent);
  const select = (...names) => tab.evaluate(names => {
    const frame = workspace.state.rows.find(row => row.name === "Swatches");
    return workspace.apply({ kind: "select", ids: names.map(name =>
      [...workspace.state.rows, ...frame.parts].find(row => row.name === name).id) });
  }, names);
  const snapshot = () => tab.evaluate(() => {
    const frame = workspace.state.rows.find(row => row.name === "Swatches");
    const { bitmap } = workspace.tabs.get(workspace.active).images.get(frame.id);
    const context = new OffscreenCanvas(260, 156).getContext("2d");
    context.drawImage(bitmap, 0, 0, 260, 156);
    const rgb = x => [...context.getImageData(x, 55, 1, 1).data].slice(0, 3).join(",");
    return { colors: [rgb(45), rgb(129), rgb(216)],
      width: workspace.state.rows.find(row => row.name === "Label").width, revision: workspace.state.revision };
  });
  const id = (kind, name) => menu(kind).locator("option").filter({ hasText: new RegExp(`^${name}$`) }).getAttribute("value");
  const pick = async (kind, value) => {
    await menu(kind).selectOption(value);
    await settled();
  };
  const blue = "0,0,255", green = "0,255,0", red = "255,0,0";
  assert.equal(await group.isVisible(), false, "no selection");
  await select("Target", "Peer");
  assert.equal(await group.isVisible(), false, "multiple selection");
  await select("Target");
  assert.deepEqual(await group.locator("select").evaluateAll(menus => menus.map(menu => menu.dataset.styleKind)),
    ["fill", "stroke", "effect"], "applicable shared style controls");
  assert.deepEqual(await menu("fill").locator("option").allTextContents(), ["None", "Ocean"]);
  assert.deepEqual(await menu("stroke").locator("option").allTextContents(), ["None", "Ocean"]);
  assert.deepEqual(await menu("effect").locator("option").allTextContents(), ["None"]);
  assert.equal(await section("stroke").getByRole("button").count(), 0, "paint styles take their values from fills");
  const opened = await snapshot();
  assert.deepEqual(opened.colors, [green, blue, blue]);
  const ocean = await id("fill", "Ocean");
  await pick("fill", ocean);
  assert.equal(await menu("fill").inputValue(), ocean);
  assert.deepEqual((await snapshot()).colors, [blue, blue, blue], "applying a paint changes target pixels");
  await pick("fill", "");
  assert.equal(await menu("fill").inputValue(), "");
  assert.deepEqual((await snapshot()).colors, [blue, blue, blue], "detaching keeps pixels");
  console.log("Fill apply changed pixels; detach kept pixels and removed the link");

  await select("Stale");
  const selected = menu("fill").locator("option:checked");
  assert.deepEqual([await selected.textContent(), await selected.isDisabled()], ["Unavailable style", true]);
  await pick("fill", "");
  assert.equal(await menu("fill").inputValue(), "");
  console.log("Unavailable style stayed visible and could be detached");

  await select("Source");
  await tab.evaluate(() => workspace.apply({ kind: "variableBinding", id: workspace.state.selection[0],
    field: "fills/0/color", variableId: "910:3" }));
  assert.equal(await menu("fill").inputValue(), ocean, "binding the source fill keeps the style link");
  const beforeRefusal = await snapshot();
  assert.deepEqual(beforeRefusal.colors, [blue, red, blue]);
  const refusal = await tab.evaluate(async () => {
    const { visit, revision, selection } = workspace.state;
    try {
      await workspace.ask(workspace.worker, { op: "apply", visit, revision, requestId: crypto.randomUUID(),
        intent: { kind: "styleApply", id: selection[0], styleKind: "fill", styleId: "910:99" } });
    } catch (error) { return error.message; }
  });
  assert.equal(refusal, "unknown-style");
  assert.deepEqual(await snapshot(), beforeRefusal);
  await section("fill").getByRole("button", { name: "Update style" }).click();
  await settled();
  assert.deepEqual((await snapshot()).colors, [blue, red, red], "updating a style repaints its other users");
  await apply({ kind: "undo" });
  assert.deepEqual((await snapshot()).colors, [blue, red, blue]);
  await apply({ kind: "redo" });
  assert.deepEqual((await snapshot()).colors, [blue, red, red]);
  console.log("Unknown style refused; update, undo and redo repainted linked peer only");

  await select("Target");
  const name = section("fill").getByRole("textbox", { name: "Style name" });
  const create = section("fill").getByRole("button", { name: "Create style" });
  await name.fill("   ");
  assert.equal(await create.isDisabled(), true, "blank style name");
  await name.fill("Indigo");
  await create.click();
  await settled();
  const created = await id("fill", "Indigo");
  assert.match(created, /^S:/);
  assert.equal(await menu("fill").inputValue(), "", "creation does not silently attach a style");
  await apply({ kind: "undo" });
  assert.deepEqual(await menu("fill").locator("option").allTextContents(), ["None", "Ocean"]);
  await apply({ kind: "redo" });
  assert.equal(await id("fill", "Indigo"), created);
  await pick("fill", created);
  assert.equal(await menu("fill").inputValue(), created);
  console.log("Blank create blocked; named creation and its undo/redo restored the same style ID");

  await select("Swatches");
  assert.deepEqual(await menu("grid").locator("option").allTextContents(), ["None"]);
  await select("Label");
  await pick("text", await id("text", "Large label"));
  const restyled = await snapshot();
  assert.ok(restyled.width > opened.width, "text style remeasures the text");
  await apply({ kind: "undo" });
  assert.equal((await snapshot()).width, opened.width);
  await apply({ kind: "redo" });
  assert.equal((await snapshot()).width, restyled.width);
  console.log(`Text style widened label from ${Math.round(opened.width)} to ${Math.round(restyled.width)} px; undo and redo followed`);

  await tab.evaluate(async () => {
    const { visit, revision } = workspace.state;
    const { data } = await workspace.ask(workspace.worker, { op: "save", visit, revision });
    await workspace.open(new File([data], "Reopened.fig"));
  });
  await select("Stale");
  assert.equal(await menu("fill").inputValue(), "");
  await select("Peer");
  assert.equal(await menu("fill").inputValue(), await id("fill", "Ocean"));
  await select("Target");
  const reopened = await id("fill", "Indigo");
  assert.notEqual(reopened, created);
  assert.equal(await menu("fill").inputValue(), reopened);
  assert.deepEqual(await snapshot(), { ...restyled, revision: 0 });
  console.log("FIG reopen preserved style links, updated pixels and text geometry; created style got a new ID");

  await apply({ kind: "styleRemove", styleId: reopened });
  assert.equal(await menu("fill").inputValue(), "");
  assert.deepEqual(await menu("fill").locator("option").allTextContents(), ["None", "Ocean"]);
  assert.deepEqual(await snapshot(), { ...restyled, revision: 1 }, "removal keeps pixels and geometry");
  await apply({ kind: "undo" });
  assert.equal(await menu("fill").inputValue(), reopened);
  await apply({ kind: "redo" });
  assert.equal(await menu("fill").inputValue(), "");
  await tab.evaluate(async () => {
    const { visit, revision } = workspace.state;
    const { data } = await workspace.ask(workspace.worker, { op: "save", visit, revision });
    await workspace.open(new File([data], "After removal.fig"));
  });
  await select("Target");
  assert.equal(await menu("fill").inputValue(), "");
  assert.deepEqual(await menu("fill").locator("option").allTextContents(), ["None", "Ocean"]);
  assert.deepEqual(await snapshot(), { ...restyled, revision: 0 });
  if (values["write-visual"]) await tab.screenshot({ path: values["write-visual"] });
  console.log("Removal cleared the link and the picker entry, kept pixels, and survived undo, redo and FIG reopen");
  assert.deepEqual(external, []);
  assert.deepEqual(errors, []);
  console.log("Chromium", browser.version(), "· web workspace shared style editing passed");
} finally {
  await browser.close();
  server.close();
}
