import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { resolve, extname } from "node:path";

import { fontsource, split } from "./fontsource.mjs";

const [source, dist, fixture, capture] = process.argv.slice(2);
const { chromium, webkit } = await import(source + "/node_modules/@playwright/test/index.mjs");
const fontRequests = [];
const server = createServer(async (req, res) => {
  const path = new URL(req.url, "http://localhost").pathname;
  const file = resolve(dist, "." + (path === "/" ? "/index.html" : path === "/demo/" ? "/demo/index.html" : path));
  try {
    if (!file.startsWith(dist + "/")) throw Error("outside site");
    const bytes = await readFile(file);
    const mime = {
      ".html": "text/html",
      ".mjs": "text/javascript",
      ".js": "text/javascript",
      ".wasm": "application/wasm",
      ".ttf": "font/ttf",
      ".woff2": "font/woff2",
    }[extname(file)];
    res.writeHead(200, { "Content-Type": mime }).end(bytes);
  } catch {
    res.writeHead(404).end();
  }
  if (/\.(ttf|woff2)$/.test(file)) fontRequests.push(path.split("/").pop() + " " + res.statusCode);
});
server.listen(0, "127.0.0.1");
await once(server, "listening");
const origin = "http://127.0.0.1:" + server.address().port;
const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 2000, height: 960 } });
const external = [],
  errors = [];
function localOnly(route) {
  const url = new URL(route.request().url());
  if (url.origin === origin) return route.continue();
  external.push(url.href);
  return route.abort();
}
await context.route("**/*", localOnly);
let page;
async function start() {
  page = await context.newPage();
  page.setDefaultTimeout(10000);
  page.on("console", (m) => console.log(m.text().slice(0, 200)));
  page.on("pageerror", (e) => {
    errors.push(e.message);
    console.error(e.message);
  });
  await page.goto(origin);
}
async function open(file) {
  const waiting = page.waitForEvent("filechooser");
  await page.getByTestId("open").click();
  await (await waiting).setFiles(file);
}
const board = () => page.locator("[data-page]");
const canvas = () => page.getByLabel("Drawing");
const click = (id) => page.getByTestId(id).click();
const log = [];
async function idle(revision) {
  await page.locator('[data-revision="' + revision + '"][aria-busy="false"]').waitFor();
  return board().evaluate((el) => ({ ...el.dataset }));
}
async function bounds() {
  return canvas().evaluate((c) => {
    // The 1270 × 760 reference frame is centered at 100% in this viewport.
    const left = Math.round((c.width - 1270) / 2),
      top = Math.round((c.height - 760) / 2);
    const pixels = c.getContext("2d").getImageData(left, top, 160, 100).data;
    let x0 = 160,
      y0 = 100,
      x1 = -1,
      y1 = -1;
    for (let y = 0; y < 100; y++)
      for (let x = 0; x < 160; x++) {
        const i = (y * 160 + x) * 4;
        if (
          Math.abs(pixels[i] - 64) > 1 ||
          Math.abs(pixels[i + 1] - 128) > 1 ||
          Math.abs(pixels[i + 2] - 191) > 1 ||
          pixels[i + 3] !== 255
        )
          continue;
        x0 = Math.min(x, x0);
        x1 = Math.max(x, x1);
        y0 = Math.min(y, y0);
        y1 = Math.max(y, y1);
      }
    return [x0, y0, x1 - x0 + 1, y1 - y0 + 1];
  });
}
async function check(stage, revision, x, y, dirty = true) {
  const state = await idle(revision);
  assert.equal(state.dirty, String(dirty));
  assert((await page.getByTestId("document").innerText()).endsWith(dirty ? "Unsaved" : "Saved"));
  assert.equal(state.page, "0:1");
  assert.equal(state.selection, "4242:1");
  assert.equal(state.children, "1:3461,4242:1");
  assert.equal(state.nodes, "2370");
  assert.deepEqual(
    await page.getByRole("spinbutton").evaluateAll((inputs) => inputs.map((i) => i.valueAsNumber)),
    [x, y],
  );
  const pixels = await bounds();
  // The selection stroke blends into the outer pixel on every edge.
  assert.deepEqual(pixels, [x + 1, y + 1, 78, 58]);
  log.push({ stage, ...state, x, y, pixels });
  return state;
}
async function drag(cancel) {
  const { x, y, width, height } = await canvas().boundingBox();
  const left = x + Math.round((width - 1270) / 2),
    top = y + Math.round((height - 760) / 2);
  await page.mouse.move(left + 36, top + 40);
  await page.mouse.down();
  await page.mouse.move(left + 68, top + 32, { steps: 12 });
  assert.deepEqual(await bounds(), [49, 13, 78, 58]);
  if (cancel) await page.keyboard.press("Escape");
  await page.mouse.up();
}
async function toolbarTheme(tab, engine, state) {
  const bar = tab.getByTestId("toolbar");
  const byId = id => bar.getByTestId(id);
  await checkThemes(tab, engine, async (scheme, check) => {
    await check(bar, "backgroundColor", "panel");
    async function button(control, selected = false) {
      const disabled = await control.isDisabled();
      await check(control, "backgroundColor", disabled ? "panel" : selected ? "primary" : "panel-field");
      await check(control, "color", disabled ? "muted" : selected ? "on-primary" : "surface");
    }
    for (const id of ["open", "tabbar-new", "close"]) await button(byId(id));
    await button(byId("home"), state === "home");
    const tabs = byId(/^tab-/);
    assert.equal(await bar.locator('[aria-pressed="true"]').count(), 1);
    for (const item of await tabs.all()) {
      const active = await item.getAttribute("aria-pressed") === "true";
      await button(item, active);
      await check(item.locator("[data-testid]").first(), "color", active ? "on-primary" : "surface");
    }
    if (state === "home") await check(byId("document"), "color", "muted");
    if (state === "tour") {
      await check(bar.getByText("Read only"), "color", "muted");
      await button(byId("tour-prev"));
      await button(byId("tour-next"), true);
    } else {
      for (const id of ["insert", "undo", "redo"]) await button(byId(id));
      await button(byId("save"), true);
      if (state === "editor") {
        await button(byId("commands"));
        await button(byId("view-menu"));
      }
    }
    await bar.screenshot({ path: capture + "/" + engine + "-toolbar-" + state + "-" + scheme + ".png" });
  });
}

async function settingsTheme(tab, engine, limit, state) {
  const byId = id => tab.getByTestId(id);
  const dialog = byId("settings");
  await checkThemes(tab, engine, async (scheme, check) => {
    await check(dialog, "backgroundColor", "panel");
    for (const label of ["General settings", "Number of recent files", "Custom…"]) {
      await check(dialog.getByText(label, { exact: true }), "color", "surface");
    }
    await check(dialog.getByText(/^Home and New tabs · Limit/), "color", "muted");
    for (const count of [10, 25, 50, 100]) {
      const button = byId("limit-" + count);
      await check(button, "backgroundColor", count === limit ? "primary" : "panel-field");
      await check(button, "color", count === limit ? "on-primary" : "surface");
    }
    await check(byId("custom-limit"), "backgroundColor", "input");
    await check(byId("custom-limit"), "color", "surface");
    await check(byId("custom-limit"), "borderTopColor", "border");
    for (const id of ["apply-limit", "reset-limit"]) {
      await check(byId(id), "backgroundColor", "panel-field");
      await check(byId(id), "color", "surface");
    }
    await check(byId("app-settings-done"), "backgroundColor", "primary");
    await check(byId("app-settings-done"), "color", "on-primary");
    if (state === "invalid" || state === "storage") await check(byId("limit-error"), "color", "error");
    else await check(dialog.getByText(/^Enter a whole number/), "color", "muted");
    assert(await dialog.evaluate(el => el.matches(":modal")));
    await tab.screenshot({ path: capture + "/" + engine + "-settings-" + state + "-" + scheme + ".png" });
  });
}

async function welcomeTheme(tab, engine, mode) {
  const byId = id => tab.getByTestId(id);
  const dialog = byId("welcome");
  await checkThemes(tab, engine, async (scheme, check) => {
    await check(dialog, "backgroundColor", "panel");
    await check(dialog.getByText("OpenPencil", { exact: true }), "color", "surface");
    await check(dialog.getByText("Welcome to OpenPencil", { exact: true }), "color", "surface");
    await check(byId("welcome-mark"), "backgroundColor", "accent");
    await check(dialog.getByText(mode === "demo" ? /^Explore eight/ : /^Start a new/), "color", "muted");
    if (mode !== "demo") {
      await check(byId("welcome-tour"), "backgroundColor", "panel-field");
      await check(byId("welcome-tour"), "color", "surface");
      if (mode === "retry") await check(byId("welcome-error"), "color", "error");
      else await check(dialog.getByText(/works offline/), "color", "muted");
    }
    await check(byId("welcome-skip"), "backgroundColor", "primary");
    await check(byId("welcome-skip"), "color", "on-primary");
    assert(await dialog.evaluate(el => el.matches(":modal")));
    await tab.screenshot({ path: capture + "/" + engine + "-welcome-" + mode + "-" + scheme + ".png" });
  });
}

async function checkDemoWelcome(tab, engine) {
  const dialog = tab.getByTestId("welcome");
  await dialog.waitFor();
  await tab.getByTestId("tour-next").waitFor();
  assert.equal(await tab.getByTestId("view-menu").count(), 0);
  assert.equal(await tab.getByTestId("commands").count(), 0);
  // Let the canvas request focus after the first chapter replaces Home.
  await tab.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
  await welcomeTheme(tab, engine, "demo");
  await tab.screenshot({ path: capture + "/" + engine + "-demo-welcome.png" });
  assert.equal(await tab.getByTestId("welcome-tour").count(), 0);
  assert.ok(await dialog.evaluate(el => el.matches(":modal")), engine + " welcome lost modality");
  assert.ok(await tab.getByTestId("welcome-skip").evaluate(el => el === document.activeElement));
  await tab.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  await tab.waitForFunction(() => localStorage.getItem("pencil.welcome.v1") === "done");
  await reloadApp(tab);
  await tab.getByTestId("tour-next").waitFor();
  assert.equal(await dialog.isVisible(), false);

  // Also retain the original fast Continue path on a fresh launch.
  await tab.evaluate(() => localStorage.removeItem("pencil.welcome.v1"));
  await reloadApp(tab);
  await tab.getByTestId("welcome-skip").click();
  await dialog.waitFor({ state: "hidden" });
  await tab.getByTestId("tour-next").waitFor();
  assert.equal(await tab.evaluate(() => localStorage.getItem("pencil.welcome.v1")), "done");
}

async function viewKeys(tab, engine) {
  const ready = () => tab.locator('[data-revision="1"][aria-busy="false"]').waitFor();
  const zoom = name => tab.getByRole("combobox", { name, exact: true });
  const label = control => control.evaluate(el => el.selectedOptions[0].text);
  const field = tab.getByRole("spinbutton").first();
  const single = zoom("Canvas zoom");
  const drawing = tab.getByLabel("Drawing");
  await single.selectOption("0.5");
  await ready();
  for (const key of ["Control+0", "Shift+1", "Control+Shift+Backslash"]) await field.press(key);
  await ready();
  assert(await field.evaluate(el => el.matches(":focus")));
  assert.equal(await label(single), "50%");
  // Shift+1 can type a digit into the field. Restore X before blur commits it.
  await field.fill("16");
  for (const key of ["Control+Meta+Equal", "Alt+Control+0", "Control+Meta+Shift+Backslash"]) await drawing.press(key);
  await ready();
  assert.equal(await label(single), "50%");
  await drawing.press("Control+0");
  await ready();
  assert.equal(await label(single), "100%");
  await drawing.press("Control+Shift+Backslash");
  const left = zoom("Zoom left view");
  const right = zoom("Zoom right view");
  await right.waitFor();
  await ready();
  await tab.keyboard.press("Shift+Equal");
  await ready();
  assert.equal(await label(right), "125%");
  await tab.getByRole("button", { name: "Activate left view" }).click();
  await ready();
  for (const [key, expected] of [["Minus", "75%"], ["Shift+0", "100%"], ["Meta+Equal", "125%"],
    ["Shift+1", "100%"], ["Control+-", "75%"], ["Meta+1", "100%"]]) {
    await tab.keyboard.press(key);
    await ready();
    assert.equal(await label(left), expected, key);
    assert.equal(await label(right), "125%");
  }
  await tab.screenshot({ path: capture + "/" + engine + "-view-keys.png" });
  await tab.getByRole("button", { name: "Close right view" }).click();
  await single.waitFor();
  await ready();
}

// Start with one unsaved insertion. A picker must not inherit its history.
async function historyKeys(tab, engine) {
  const drawing = tab.getByLabel("Drawing");
  const revision = n => tab.locator(`[data-revision="${n}"][aria-busy="false"]`).waitFor();
  const byId = id => tab.getByTestId(id);
  const field = tab.getByRole("spinbutton").first();
  await field.fill("31");
  for (const chord of ["Control+z", "Meta+Shift+z", "Control+y"]) await field.press(chord);
  await revision(1);
  assert(await field.evaluate(el => el.matches(":focus")));
  await field.fill("16");
  await drawing.press("Control+z");
  await revision(2);
  assert(await byId("redo").isEnabled());
  await byId("tabbar-new").click();
  const search = byId("file-search");
  await search.pressSequentially("test");
  await search.press("Meta+y");
  assert(await byId("redo").isDisabled());
  await tab.getByTestId(/^tab-/).first().click();
  await revision(2);
  assert(await byId("redo").isEnabled());
  for (const chord of ["Control+Shift+y", "Meta+Control+y", "Alt+Meta+y"]) await drawing.press(chord);
  await revision(2);
  await drawing.press("Meta+y");
  await revision(3);
  assert(await byId("undo").isEnabled());
  assert(await byId("redo").isDisabled());
  await drawing.press("Meta+z");
  await revision(4);
  await drawing.press("Control+y");
  await revision(5);
  assert.equal(await tab.locator("[data-page]").getAttribute("data-dirty"), "true");
  await tab.screenshot({ path: capture + "/" + engine + "-history-keys.png" });
  await tab.getByTestId(/^tab-/).last().click();
  assert.equal(await search.inputValue(), "test");
  await byId("close").click();
  await revision(5);
}

// Continue historyKeys with its restored rectangle. Send keys to the actual
// focus owner so the probe cannot repair lost focus by targeting a locator.
async function inspectorCommands(tab, engine) {
  const byId = id => tab.getByTestId(id);
  const search = byId("command-search");
  const revision = n => tab.locator(`[data-revision="${n}"][aria-busy="false"]`).waitFor();
  const focused = async el => assert(await el.evaluate(node => node.matches(":focus")), String(el));
  const x = tab.getByRole("spinbutton", { name: "X", exact: true });
  const y = tab.getByRole("spinbutton", { name: "Y", exact: true });
  await tab.locator(".layers button").first().click();
  await revision(5);
  await x.fill("77");
  await tab.keyboard.press("Control+k");
  await search.waitFor();
  await revision(6);
  await focused(search);
  await tab.keyboard.type("zoom");
  await tab.keyboard.press("ArrowDown");
  assert.equal(await search.getAttribute("aria-activedescendant"), "choice-zoom-out");
  await focused(search);
  await tab.screenshot({ path: capture + "/" + engine + "-inspector-commands.png" });
  await tab.keyboard.press("Escape");
  await byId("palette").waitFor({ state: "hidden" });
  await focused(x);
  assert.equal(await x.inputValue(), "77");
  await tab.screenshot({ path: capture + "/" + engine + "-inspector-return.png" });

  await tab.keyboard.press("Tab");
  await focused(y);
  await tab.keyboard.press("Meta+k");
  await search.waitFor();
  await focused(search);
  assert.equal(await search.inputValue(), "");
  await byId("palette-close").click();
  await focused(y);
  await tab.keyboard.press("Control+k");
  await search.waitFor();
  await tab.keyboard.type("help");
  await tab.keyboard.press("Enter");
  await byId("shortcuts-done").waitFor();
  await focused(byId("shortcuts-done"));
  await tab.keyboard.press("Enter");
  await focused(y);
  await revision(6);
  assert.equal(await y.inputValue(), "20");

  // Executing Undo should move focus to the drawing instead of the field.
  await tab.keyboard.press("Meta+k");
  await search.waitFor();
  await tab.keyboard.type("undo");
  await tab.keyboard.press("Enter");
  await revision(7);
  await focused(tab.getByLabel("Drawing"));
  assert.equal(await x.inputValue(), "16");
}

// Start with the restored rectangle from inspectorCommands.
async function paletteFiles(tab, engine) {
  const byId = id => tab.getByTestId(id);
  const tabs = byId(/^tab-/);
  const ready = n => tab.locator(`[data-revision="${n}"][aria-busy="false"]`).waitFor();
  const search = byId("command-search");
  const x = tab.getByRole("spinbutton", { name: "X", exact: true });
  await x.fill("83");
  await tab.keyboard.press("Control+k");
  await search.waitFor();
  assert.equal(await search.getAttribute("aria-activedescendant"), "choice-new-design");
  await tab.keyboard.press("Enter");
  await ready(0);
  assert.equal(await tabs.count(), 2);
  assert.equal(await tabs.last().getAttribute("aria-pressed"), "true");
  assert(await byId("undo").isDisabled());
  await byId("close").click();
  await ready(8);
  assert.equal(await x.inputValue(), "83");
  await byId("commands").click();
  await search.fill("new");
  assert.deepEqual(await byId("palette").getByRole("option").allTextContents(), ["New designCmd + N", "New tabCmd + T"]);
  await byId("palette-new-tab").click();
  await byId("file-search").waitFor();
  assert(await byId("file-search").evaluate(el => el.matches(":focus")));
  assert.equal(await tabs.count(), 2);
  assert.equal(await tabs.last().getAttribute("aria-pressed"), "true");
  await tab.screenshot({ path: capture + "/" + engine + "-palette-picker.png" });
  await byId("close").click();
  await ready(8);
  assert.equal(await tabs.count(), 1);
  assert.equal(await tabs.first().getAttribute("aria-pressed"), "true");
  assert.equal(await x.inputValue(), "83");
  await byId("undo").click();
  await ready(9);
  assert.equal(await x.inputValue(), "16");
  assert.equal(await tab.locator("[data-page]").getAttribute("data-dirty"), "true");
}

// Continue paletteFiles with the dirty original at revision 9.
async function paletteOpen(tab, engine) {
  const byId = id => tab.getByTestId(id);
  const tabs = byId(/^tab-/);
  const x = tab.getByRole("spinbutton", { name: "X", exact: true });
  const ready = n => tab.locator(`[data-revision="${n}"][aria-busy="false"]`).waitFor();
  for (const cancel of [true, false]) {
    await x.fill(cancel ? "85" : "86");
    await tab.keyboard.press("Control+k");
    const search = byId("command-search");
    await search.fill("open");
    assert.equal(await search.getAttribute("aria-activedescendant"), "choice-open");
    if (cancel) await byId("palette").screenshot({ path: capture + "/" + engine + "-open-command.png" });
    const pending = tab.waitForEvent("filechooser");
    if (cancel) await tab.keyboard.press("Enter");
    else await byId("palette-open").click();
    await (await pending).setFiles(cancel ? [] : fixture);
    assert(await byId("palette").isHidden());
    if (cancel) {
      await ready(10);
      assert.equal(await tabs.count(), 1);
      assert.equal(await x.inputValue(), "85");
    }
  }
  await ready(0);
  assert.equal(await tabs.count(), 2);
  assert.match(await tabs.last().innerText(), /gold-preview.fig/);
  assert.equal(await tabs.last().getAttribute("aria-pressed"), "true");
  assert.match(await tabs.first().innerText(), /Unsaved/);
  await tab.screenshot({ path: capture + "/" + engine + "-open-tabs.png" });
  await byId("close").click();
  await ready(11);
  assert.equal(await x.inputValue(), "86");
  await byId("undo").click();
  await ready(12);
  assert.equal(await x.inputValue(), "85");
}

// Continue paletteOpen with one dirty design at revision 12.
async function paletteAdjacent(tab, engine) {
  const byId = id => tab.getByTestId(id);
  const tabs = byId(/^tab-/);
  const ready = n => tab.locator(`[data-revision="${n}"][aria-busy="false"]`).waitFor();
  const x = tab.getByRole("spinbutton", { name: "X", exact: true });
  const run = async direction => {
    await tab.keyboard.press("Control+k");
    const search = byId("command-search");
    await search.fill(direction);
    assert.equal(await search.getAttribute("aria-activedescendant"), "choice-" + direction + "-tab");
    await search.press("Enter");
    await byId("palette").waitFor({ state: "hidden" });
  };
  for (const direction of ["previous", "next"]) {
    await run(direction);
    await byId("home-new-design").waitFor();
    assert.equal(await byId("home").getAttribute("aria-pressed"), "true");
    assert.equal(await tabs.count(), 1);
    await tabs.first().click();
    await ready(12);
  }
  await byId("commands").click();
  await byId("palette-new-design").click();
  await ready(0);
  await byId("commands").click();
  await byId("command-search").fill("select");
  await byId("palette").screenshot({ path: capture + "/" + engine + "-adjacent.png" });
  await byId("palette-previous-tab").click();
  await ready(12);
  // Activation reports ready before its focus frame. Typing earlier can
  // send the number to the canvas and leave X unchanged.
  await tab.locator("canvas:focus").waitFor();
  await x.fill("91");
  await run("next");
  await ready(0);
  assert.equal(await tabs.last().getAttribute("aria-pressed"), "true");
  await run("next");
  await byId("home-new-design").waitFor();
  assert.equal(await byId("home").getAttribute("aria-pressed"), "true");
  await tabs.last().click();
  await ready(0);
  await run("previous");
  await ready(13);
  assert.equal(await x.inputValue(), "91");
  await byId("undo").click();
  await ready(14);
  assert.equal(await x.inputValue(), "85");
  await tabs.last().click();
  await ready(0);
  await byId("close").click();
  await ready(14);
  await byId("tabbar-new").click();
  await byId("file-search").fill("kept");
  await tabs.first().click();
  await ready(14);
  await run("next");
  assert.equal(await byId("file-search").inputValue(), "kept");
  assert(await byId("file-search").evaluate(el => el.matches(":focus")));
  await byId("close").click();
  await ready(14);
}

// The published page accepts clicks and shows default settings before the
// workspace mounts. The scale attribute is set as saved settings are read.
const reloadApp = async tab => {
  await tab.reload();
  await tab.locator("html[data-interface-scale]").waitFor({ state: "attached" });
};

const abortNextCopy = tab => tab.evaluate(() => {
  const add = IDBObjectStore.prototype.add;
  IDBObjectStore.prototype.add = function (...args) {
    IDBObjectStore.prototype.add = add;
    const request = add.apply(this, args);
    this.transaction.abort();
    return request;
  };
});

// Start from the reopened copy made by paletteClose.
async function paletteSave(tab, engine) {
  const byId = id => tab.getByTestId(id);
  const tabs = byId(/^tab-/);
  const ready = n => tab.locator(`[data-revision="${n}"][aria-busy="false"]`).waitFor();
  const x = tab.getByRole("spinbutton", { name: "X", exact: true });
  const board = tab.locator("[data-page]");
  await byId("commands").click();
  await byId("palette-new-design").click();
  await ready(0);
  await byId("insert").click();
  await ready(1);
  await tabs.first().click();
  await ready(0);
  await abortNextCopy(tab);
  await tab.locator("canvas:focus").waitFor();
  await x.fill("107");
  await tab.keyboard.press("Control+k");
  const search = byId("command-search");
  await search.fill("save");
  assert.equal(await search.getAttribute("aria-activedescendant"), "choice-save-copy");
  await byId("palette").screenshot({ path: capture + "/" + engine + "-save-command.png" });
  await search.press("Enter");
  await tab.getByText(/Write cancelled/).waitFor();
  await ready(1);
  assert.equal(await board.getAttribute("data-dirty"), "true");
  assert.equal(await x.inputValue(), "107");
  await byId("commands").click();
  await byId("palette-save-copy").click();
  await tab.getByText("Copy saved · revision 1").waitFor();
  assert.equal(await board.getAttribute("data-dirty"), "false");
  assert.equal(await tabs.first().getAttribute("aria-pressed"), "true");
  assert.match(await tabs.last().innerText(), /Unsaved/);
  await tab.screenshot({ path: capture + "/" + engine + "-saved-tabs.png" });
  await reloadApp(tab);
  for (const [key, expected] of [[2, "107"], [1, "92"]]) {
    await byId("recent-" + key).click();
    await ready(0);
    await tab.locator(".layers button").first().click();
    await tab.locator('[data-selection="4242:1"][aria-busy="false"]').waitFor();
    assert.equal(await x.inputValue(), expected);
    await byId("close").click();
  }
}

async function recentRemoval(tab, engine) {
  const { recentLabels, copyLabels } = await import("../../app/modules/workspace/web/locale.mjs");
  const byId = id => tab.getByTestId(id);
  const remove = tab.locator("#actions-1");
  const copies = tab.getByRole("combobox", { name: copyLabels["zh-CN"].selector });
  await tab.setViewportSize({ width: 320, height: 740 });
  async function chooseLanguage(code) {
    await byId("settings-open").click();
    await byId("settings-language").selectOption(code);
    await byId("app-settings-done").click();
  }
  for (const [code, { actions, remove: action, browserCopy }] of Object.entries(recentLabels)) {
    await chooseLanguage(code);
    const labels = copyLabels[code];
    const selector = tab.getByRole("combobox", { name: labels.selector, exact: true });
    assert.deepEqual(await selector.locator("option").allTextContents(),
      [2, 1].map(key => labels.option.replace("{id}", key)));
    const download = tab.getByRole("link", { name: labels.download, exact: true });
    assert(await download.evaluate(el => el.getBoundingClientRect().right <= innerWidth), code);
    for (const key of [1, 2]) {
      const detail = byId("recent-" + key).getByText(browserCopy.replace("{id}", key), { exact: true });
      assert(await detail.evaluate(el => {
        const row = el.closest("button").getBoundingClientRect();
        const box = el.getBoundingClientRect();
        return box.width > 0 && box.height > 0 && box.bottom <= row.bottom &&
          el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight;
      }), code + " must show copy " + key);
    }
    if (code === "de") {
      await byId("recent-1").scrollIntoViewIfNeeded();
      await tab.screenshot({ path: capture + "/" + engine + "-remove-de.png" });
    }
    await remove.press("Enter");
    await byId("recent-menu-remove").waitFor();
    assert.equal(await byId("recent-menu-remove").innerText(), action);
    await tab.keyboard.press("Escape");
    assert(await remove.evaluate(el => el.matches(":focus")));
    assert.equal(await remove.getAttribute("aria-label"), `${actions.replace("{name}", "Untitled copy.fig")} (${browserCopy.replace("{id}", "1")})`);
    assert(await remove.evaluate(el => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight &&
      el.getBoundingClientRect().right <= innerWidth), code);
  }
  await chooseLanguage("de");
  await byId("file-search").fill("browserkopie 1");
  assert.equal(await byId("recent-2").count(), 0);
  await byId("recent-1").waitFor();
  await chooseLanguage("zh-CN");
  assert.equal(await byId("file-search").inputValue(), "browserkopie 1");
  await byId("no-matches").waitFor();
  await byId("clear-search").click();
  await byId("tabbar-new").click();
  await byId("file-search").fill("浏览器副本 1");
  assert.equal(await byId("recent-2").count(), 0);
  await byId("recent-1").scrollIntoViewIfNeeded();
  await tab.screenshot({ path: capture + "/" + engine + "-remove.png" });
  await remove.click();
  await byId("recent-menu-remove").click();
  await remove.waitFor({ state: "detached" });
  await reloadApp(tab);
  await byId("recent-2").waitFor();
  assert.equal(await byId("recent-1").count(), 0);
  assert.equal(await copies.getByRole("option").count(), 2);
}

async function dialogReturn(browserType, engine, hasTouch) {
  const profile = await browserType.launchPersistentContext("", { hasTouch, viewport: { width: 1200, height: 800 } });
  try {
    const tab = await profile.newPage();
    tab.setDefaultTimeout(6000);
    tab.on("pageerror", error => errors.push(error.message));
    await tab.route("**/*", localOnly);
    const byId = id => tab.getByTestId(id);
    const focused = id => byId(id).evaluate(el => el.matches(":focus"));
    await tab.goto(origin);
    await byId("welcome-skip").click();
    const openers = hasTouch ? ["commands"] : ["commands", "home", "picker"];
    for (const opener of openers) for (const settings of [false, true]) {
      let button = byId(opener);
      if (opener === "picker") {
        await byId("tabbar-new").click();
        button = byId(/^tab-/).first();
        await byId("home").click();
      }
      await byId("home-new-design").click();
      await tab.locator('[data-revision="0"][aria-busy="false"]').waitFor();
      await byId("insert").click();
      await tab.locator('[data-revision="1"][aria-busy="false"]').waitFor();
      await byId("close").click();
      // Keep Save pending until another dialog owns focus.
      await holdNextSave(tab);
      await byId("close-save").click();
      await tab.waitForFunction(() => typeof window.resumeSave === "function");
      if (opener === "commands") await button.click();
      else {
        if (engine === "chromium" && opener === "home") {
          for (let i = 0; i < 30 && !await focused("home"); i++) await tab.keyboard.press("Shift+Tab");
          assert.ok(await focused("home"));
        } else await button.focus();
        await tab.keyboard.press("Control+k");
      }
      if (settings) await byId("palette-settings").click();
      const target = settings ? "app-settings-done" : "command-search";
      assert.ok(await focused(target));
      await tab.evaluate(() => { window.resumeSave(); delete window.resumeSave; });
      await byId("file-search").waitFor();
      assert.ok(await focused(target), engine + " dialog priority");
      if (settings) await byId(target).click();
      else await tab.keyboard.press("Escape");
      if (opener !== "commands") {
        assert.equal(await button.getAttribute("aria-pressed"), "true");
        assert.ok(await button.evaluate(el => el.matches(":focus")), engine + " " + opener + " after " + target);
        if (settings && opener === "home")
          await tab.screenshot({ path: capture + "/" + engine + "-restored-tab.png" });
        if (opener === "picker") await byId("close").click();
        continue;
      }
      assert.equal(await focused("file-search"), !hasTouch, engine + " return from " + target);
      if (!hasTouch) {
        await tab.keyboard.type("copy");
        assert.equal(await byId("file-search").inputValue(), "copy");
        await tab.screenshot({ path: capture + "/" + engine + "-return-" + target + ".png" });
        await byId("file-search").fill("");
      }
    }
  } finally {
    await profile.close();
  }
}

async function paletteClose(browserType, engine) {
  for (const touch of [false, true]) await dialogReturn(browserType, engine, touch);
  // Ephemeral WebKit sessions reject IndexedDB File writes. Use a disposable profile.
  const profile = await browserType.launchPersistentContext("", { viewport: { width: 1200, height: 800 } });
  const tab = profile.pages()[0] ?? await profile.newPage();
  tab.on("pageerror", error => errors.push(error.message));
  await tab.route("**/*", localOnly);
  const byId = id => tab.getByTestId(id);
  const ready = n => tab.locator(`[data-revision="${n}"][aria-busy="false"]`).waitFor();
  const x = tab.getByRole("spinbutton", { name: "X", exact: true });
  const request = async choice => {
    await tab.keyboard.press("Control+k");
    const search = byId("command-search");
    await search.fill("close tab");
    assert.equal(await search.getAttribute("aria-activedescendant"), "choice-close-tab");
    if (choice === "cancel") {
      await byId("palette").screenshot({ path: capture + "/" + engine + "-close-command.png" });
      await tab.keyboard.press("Enter");
    } else await byId("palette-close-tab").click();
    await byId("unsaved").waitFor();
    assert(await byId("palette").isHidden());
    assert(await byId("close-cancel").evaluate(el => el.matches(":focus")));
    if (choice === "cancel")
      await byId("unsaved").screenshot({ path: capture + "/" + engine + "-close-prompt.png" });
    await byId("close-" + choice).click();
  };
  try {
    await tab.goto(origin);
    await byId("welcome-skip").click();
    await byId("home-new-design").click();
    await ready(0);
    await byId("insert").click();
    await ready(1);
    await x.fill("92");
    await request("cancel");
    await ready(2);
    assert.equal(await x.inputValue(), "92");
    assert.equal(await tab.locator("[data-page]").getAttribute("data-dirty"), "true");
    await byId("commands").click();
    await byId("palette-new-design").click();
    await ready(0);
    await byId("insert").click();
    await ready(1);
    await request("discard");
    await ready(2);
    assert.equal(await byId(/^tab-/).count(), 1);
    assert.equal(await x.inputValue(), "92");
    await request("save");
    await byId("recent-1").waitFor();
    assert(await byId("file-search").evaluate(el => el.matches(":focus")));
    assert.equal(await byId(/^tab-/).count(), 0);
    await reloadApp(tab);
    await byId("recent-1").click();
    await ready(0);
    await tab.locator(".layers button").first().click();
    await tab.locator('[data-selection="4242:1"][aria-busy="false"]').waitFor();
    assert.equal(await x.inputValue(), "92");
    assert.equal(await tab.locator("[data-page]").getAttribute("data-dirty"), "false");
    await paletteSave(tab, engine);
    await recentRemoval(tab, engine);
  } finally {
    await profile.close();
  }
}

async function paletteSettings(browser, engine) {
  const tab = await browser.newPage({ viewport: { width: 1200, height: 800 } });
  const byId = id => tab.getByTestId(id);
  const settings = byId("settings");
  const done = byId("app-settings-done");
  const field = byId("custom-limit");
  const focused = async el => assert(await el.evaluate(node => node.matches(":focus")), String(el));
  tab.on("pageerror", error => errors.push(error.message));
  try {
    await tab.route("**/*", localOnly);
    await tab.goto(origin);
    await byId("welcome-skip").click();
    await byId("home-new-design").click();
    await tab.locator('[data-revision="0"][aria-busy="false"]').waitFor();
    await byId("insert").click();
    await tab.locator('[data-revision="1"][aria-busy="false"]').waitFor();
    const x = tab.getByRole("spinbutton", { name: "X", exact: true });
    await x.fill("73");
    await tab.keyboard.press("Control+k");
    const search = byId("command-search");
    await search.fill("settings");
    assert.equal(await search.getAttribute("aria-activedescendant"), "choice-settings");
    await search.press("Enter");
    await settings.waitFor();
    await focused(done);
    await field.fill("37");
    await tab.keyboard.press("Control+k");
    await focused(field);
    assert(await byId("palette").isHidden());
    await done.click();
    await settings.waitFor({ state: "hidden" });
    await focused(x);
    await tab.locator('[data-revision="2"][aria-busy="false"]').waitFor();
    assert.equal(await x.inputValue(), "73");
    await byId("commands").click();
    await byId("palette-settings").click();
    await settings.waitFor();
    await focused(done);
    assert.equal(await field.inputValue(), "37");
    await tab.screenshot({ path: capture + "/" + engine + "-command-settings.png" });
    await field.fill("81");
    await tab.keyboard.press("Escape");
    await settings.waitFor({ state: "hidden" });
    await focused(byId("commands"));
    assert.equal(await tab.locator("[data-page]").getAttribute("data-dirty"), "true");
    await byId("undo").click();
    await tab.locator('[data-revision="3"][aria-busy="false"]').waitFor();
    assert.equal(await x.inputValue(), "16");
    await reloadApp(tab);
    await byId("settings-open").click();
    assert.equal(await field.inputValue(), "37");
  } finally {
    await tab.close();
  }
}

// Published buttons are clickable before the workspace module mounts.
async function earlyClicks(browser, engine) {
  for (const clicks of [1, 2]) {
    const tab = await browser.newPage({ viewport: { width: 1200, height: 800 } });
    const byId = id => tab.getByTestId(id);
    tab.setDefaultTimeout(6000);
    tab.on("pageerror", error => errors.push(error.message));
    try {
      await tab.route("**/*", localOnly);
      // WebKit reloads the module from memory without asking the route, so
      // hold a first load instead.
      await tab.addInitScript(() => localStorage.setItem("pencil.welcome.v1", "done"));
      let clicked = false;
      await tab.route("**/exact-pkg/local/workspace/*.mjs", async route => {
        await byId("home-new-design").click({ clickCount: clicks });
        clicked = true;
        await route.continue();
      }, { times: 1 });
      await tab.goto(origin);
      await tab.locator('[data-revision="0"][aria-busy="false"]').waitFor();
      assert.ok(clicked);
      assert.equal(await byId(/^tab-/).count(), 1, engine + " early clicks " + clicks);
      await byId("insert").click();
      await tab.locator('[data-revision="1"][aria-busy="false"]').waitFor();
      if (clicks === 1) await tab.screenshot({ path: capture + "/" + engine + "-early-click.png" });
      assert.deepEqual(errors, []);
    } finally {
      await tab.close();
    }
  }
}

// Welcome opens over a design requested before startup. Its tour waits.
async function tourBehindOpen(browser, engine) {
  for (const [early, fails] of [["home-new-design", false], ["home-new-design", true], ["home-tour", false], ["home-tour", true]]) {
    const tab = await browser.newPage({ locale: "en", viewport: { width: 1200, height: 800 } });
    const byId = id => tab.getByTestId(id);
    tab.setDefaultTimeout(6000);
    // A wrongly queued tour starts only after the first request finishes.
    const settled = async () => {
      await tab.evaluate(() => new Promise(done => setTimeout(done, 600)));
      await tab.locator('[aria-busy="false"]').waitFor({ state: "attached" });
    };
    tab.on("pageerror", error => errors.push(error.message));
    try {
      await tab.route("**/*", localOnly);
      await tab.route("**/exact-pkg/local/workspace/*.mjs", async route => {
        await byId(early).click();
        await route.continue();
      }, { times: 1 });
      let release;
      const held = new Promise(resolve => { release = resolve; });
      await tab.route("**/engine/worker.js", async route => {
        await held;
        await (fails ? route.abort() : route.continue());
      }, { times: 1 });
      await tab.goto(origin);
      await byId("welcome").waitFor();
      await byId("welcome-tour").click();
      assert(await byId("welcome-tour").isDisabled());
      release();
      if (early === "home-tour" && fails) {
        // One failed tour offers a retry instead of opening behind the error.
        await byId("welcome-error").waitFor();
        await settled();
        assert.equal(await byId(/^tab-/).count(), 0, [engine, early, "tabs behind the error"].join(" "));
        await byId("welcome-tour").click();
      }
      await byId("tour-next").waitFor();
      await byId("welcome").waitFor({ state: "hidden" });
      await settled();
      assert.equal(await byId(/^tab-/).count(), early === "home-new-design" && !fails ? 2 : 1,
        [engine, early, fails, "tabs"].join(" "));
    } finally {
      await tab.close();
    }
  }
}

// Home's tour button works before Welcome opens. Welcome closes for that tour.
async function earlyTour(browser, engine) {
  const tab = await browser.newPage({ locale: "en", viewport: { width: 1200, height: 800 } });
  const byId = id => tab.getByTestId(id);
  tab.setDefaultTimeout(6000);
  tab.on("pageerror", error => errors.push(error.message));
  try {
    await tab.route("**/*", localOnly);
    await tab.route("**/exact-pkg/local/workspace/*.mjs", async route => {
      await byId("home-tour").click();
      await route.continue();
    }, { times: 1 });
    let release;
    const held = new Promise(resolve => { release = resolve; });
    await tab.route("**/engine/worker.js", async route => {
      await held;
      await route.continue();
    }, { times: 1 });
    await tab.goto(origin);
    await byId("welcome").waitFor();
    release();
    await byId("tour-next").waitFor();
    await byId("welcome").waitFor({ state: "hidden" });
    await byId("tour-next").click();
    await tab.getByText("2 · Slots").first().waitFor();
    assert.equal(await byId(/^tab-/).count(), 1, engine + " early tour tabs");
    // Welcome counts as seen, as after its own tour button.
    await tab.reload();
    await tab.locator('[data-testid="file-search"]:focus').waitFor();
    assert.equal(await byId("welcome").isVisible(), false, engine + " Welcome after reload");
    // The demo link still introduces its tour with Welcome.
    await tab.evaluate(() => localStorage.removeItem("pencil.welcome.v1"));
    await tab.goto(origin + "/demo/");
    await byId("tour-next").waitFor();
    assert(await byId("welcome").isVisible(), engine + " demo Welcome");
  } finally {
    await tab.close();
  }
}

async function startupRaces(browser, engine) {
  await earlyClicks(browser, engine);
  await tourBehindOpen(browser, engine);
  await earlyTour(browser, engine);
  const tab = await browser.newPage({ viewport: { width: 1200, height: 800 } });
  const byId = id => tab.getByTestId(id);
  tab.setDefaultTimeout(6000);
  tab.on("pageerror", error => errors.push(error.message));
  try {
    await tab.route("**/*", localOnly);
    if (engine === "chromium") {
      await tab.goto(origin);
      await byId("welcome-skip").click();
      await tab.route("**/exact-pkg/local/workspace/*.mjs", async route => {
        await byId("home-new-design").focus();
        await route.continue();
      }, { times: 1 });
      await tab.reload();
      await tab.locator(".shell").waitFor({ state: "attached" });
      assert.ok(await byId("home-new-design").evaluate(el => el.matches(":focus")), "early focus");
      await tab.screenshot({ path: capture + "/early-focus.png" });
      await tab.keyboard.press("Enter");
      await tab.locator('[data-revision="0"][aria-busy="false"]').waitFor();
    }
    for (const early of [false, true]) {
      if (tab.url() !== "about:blank") await tab.evaluate(() => localStorage.removeItem("pencil.welcome.v1"));
      await tab.route("**/engine/worker.js", async route => {
        if (early) {
          await byId("welcome-skip").click();
          await byId("welcome").waitFor({ state: "hidden" });
        }
        await route.abort();
      }, { times: 1 });
      await tab.goto(origin + "/demo/");
      await tab.locator("output.error").waitFor();
      if (!early) {
        assert.ok(await byId("welcome-skip").evaluate(el => el.matches(":focus")));
        await byId("welcome-skip").click();
      }
      await tab.locator('[data-testid="file-search"]:focus').waitFor();
      await tab.keyboard.type("draft");
      assert.equal(await byId("file-search").inputValue(), "draft", engine + " demo failure");
    }
  } finally {
    await tab.close();
  }
}

async function checkCloseButtons(dialog, mirrored = false) {
  const bounds = await dialog.boundingBox();
  let previous;
  for (const id of ["close-discard", "close-cancel", "close-save"]) {
    const button = await dialog.getByTestId(id).boundingBox();
    assert(button.x >= bounds.x + 19 && button.x + button.width <= bounds.x + bounds.width - 19, id);
    assert(button.y >= bounds.y + 19 && button.y + button.height <= bounds.y + bounds.height - 19, id);
    if (previous) {
      const follows = mirrored ? button.x + button.width <= previous.x : button.x >= previous.x + previous.width;
      assert(button.y >= previous.y + previous.height || (button.y === previous.y && follows), id);
    }
    previous = button;
  }
}

async function localizedClose(browser, engine) {
  const { closeLabels, fileLabels } = await import("../../app/modules/workspace/web/locale.mjs");
  const tab = await browser.newPage({ locale: "fr", viewport: { width: 320, height: 480 } });
  const byId = id => tab.getByTestId(id);
  const dialog = byId("unsaved");
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", error => errors.push(error.message));
    await tab.goto(origin);
    await byId("welcome-skip").click();
    for (const code of ["fr", ...Object.keys(closeLabels).filter(code => code !== "fr")]) {
      await byId("settings-open").click();
      await byId("settings-language").selectOption(code);
      await byId("app-settings-done").click();
      await byId("home-new-design").click();
      await tab.locator('[data-revision="0"][aria-busy="false"]').waitFor();
      await byId("insert").click();
      await tab.locator('[data-revision="1"][aria-busy="false"]').waitFor();
      await byId("close").click();
      await dialog.waitFor();
      const [title, warning, discard, cancel] = closeLabels[code].split("|");
      assert.equal(await dialog.getAttribute("aria-label"), title);
      assert.equal(await dialog.getByText(warning, { exact: true }).count(), 1);
      assert.equal(await byId("close-discard").textContent(), discard);
      assert.equal(await byId("close-cancel").textContent(), cancel);
      assert.equal(await byId("close-save").textContent(), fileLabels[code].split("|")[7]);
      assert(await byId("close-cancel").evaluate(el => el.matches(":focus")));
      assert(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight), code);
      await checkCloseButtons(dialog, code === "ar");
      if (code === "fr") await tab.screenshot({ path: capture + "/" + engine + "-close-fr.png" });
      await tab.keyboard.press("Escape");
      await dialog.waitFor({ state: "hidden" });
      assert.equal(await tab.locator("[data-page]").getAttribute("data-dirty"), "true");
      await byId("close").click();
      await byId("close-discard").click();
      await byId("file-search").waitFor();
    }
  } finally {
    await tab.close();
  }
}

async function localizedPanes(browser, engine) {
  const { paneNames, panelLabels } = await import("../../app/modules/workspace/web/locale.mjs");
  const tab = await browser.newPage({ locale: "fr", viewport: { width: 1280, height: 780 } });
  const byId = id => tab.getByTestId(id);
  const button = name => tab.getByRole("button", { name, exact: true });
  const split = async direction => {
    await byId("view-menu").click();
    await byId("split-" + direction).click();
  };
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", error => errors.push(error.message));
    await tab.goto(origin);
    await byId("welcome-skip").click();
    await byId("home-new-design").click();
    await tab.locator('[data-revision="0"][aria-busy="false"]').waitFor();
    assert.equal(await tab.locator("canvas[tabindex]").getAttribute("aria-label"), "Dessin");
    assert.equal(await tab.getByLabel("Zoom du canevas").locator('[value="fit"]').textContent(), "Ajuster à l'écran");
    await byId("insert").click();
    await tab.locator('[data-revision="1"][aria-busy="false"]').waitFor();
    await split("right");
    await button("Activer la vue · droite").waitFor();
    await split("down");
    await button("Activer la vue · droite, bas").waitFor();
    const divider = tab.getByRole("separator", { name: "Redimensionner les vues · droite" });
    await divider.press("ArrowDown");
    const ratio = await divider.getAttribute("aria-valuenow");
    assert.equal(ratio, "55");
    const zoom = tab.getByLabel("Zoom de la vue · droite, bas");
    await zoom.selectOption("2");
    await tab.waitForFunction(() => document.querySelector("[data-page]").shadowRoot
      .querySelector("section.current .zoom").selectedOptions[0].text === "200%");
    await byId("commands").click();
    await byId("palette-settings").click();
    for (const code of Object.keys(panelLabels)) {
      await byId("settings-language").selectOption(code);
      for (const path of ["left", "right top", "right bottom"]) {
        const labels = paneNames(code, path);
        for (const key of ["activate", "close", "zoom", "canvas"])
          assert.equal(await tab.getByLabel(labels[key], { exact: true }).count(), 1, labels[key]);
      }
    }
    await byId("settings-language").selectOption("de");
    await byId("app-settings-done").click();
    const separator = tab.getByRole("separator", { name: "Ansichtsgrößen ändern · rechts" });
    assert.equal(await separator.getAttribute("aria-valuenow"), ratio);
    assert.equal(await tab.getByLabel("Ansicht zoomen · rechts, unten").evaluate(el => el.selectedOptions[0].text), "200%");
    await tab.screenshot({ path: capture + "/" + engine + "-panes-de.png" });
    await button("Ansicht aktivieren · links").click();
    await tab.locator('section.current canvas[aria-label="Ansicht · links"]').waitFor();
    await button("Ansicht schließen · rechts, unten").click();
    await button("Ansicht schließen · rechts").click();
    await tab.getByLabel("Zeichnung").waitFor();
    assert.equal(await tab.getByLabel("Zoom der Zeichenfläche").locator('[value="fit"]').textContent(), "Einpassen");
  } finally {
    await tab.close();
  }
}

async function checkLayerIcon(tab, mirrored, framed) {
  const layer = tab.locator(".layers button").first();
  const icon = await layer.evaluate((el, mirrored) => {
    const style = getComputedStyle(el, "::before");
    const box = el.getBoundingClientRect();
    const name = el.textContent;
    try {
      // Exercise both base directions even when the fixture uses Latin names.
      const insets = ["مستطيل", "Rectangle"].map(label => {
        el.textContent = label;
        const range = document.createRange();
        range.selectNodeContents(el);
        const text = range.getBoundingClientRect();
        return mirrored ? box.right - text.right : text.left - box.left;
      });
      return { content: style.content, insets };
    } finally {
      el.textContent = name;
    }
  }, mirrored);
  assert.equal(icon.content, framed ? '"#"' : '"□"');
  // 8 px edge padding, 14 px marker, 8 px gap. Allow one pixel for rounding.
  assert(icon.insets.every(inset => inset >= 29), JSON.stringify(icon));
}

async function mirrorEditor(browser, engine) {
  const tab = await browser.newPage({ locale: "ar", viewport: { width: 1100, height: 780 } });
  const byId = id => tab.getByTestId(id);
  const canvas = tab.locator("canvas[tabindex]").first();
  const style = (selector, prop) => tab.locator(selector).first().evaluate((el, key) => getComputedStyle(el)[key], prop);
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", error => errors.push(error.message));
    await tab.goto(origin);
    await byId("welcome-skip").click();
    const pending = tab.waitForEvent("filechooser");
    await byId("home-open").click();
    await (await pending).setFiles(fixture);
    await tab.locator('[data-revision="0"][aria-busy="false"]').waitFor();
    const geometry = await canvas.boundingBox();
    const page = await tab.locator("#page").textContent();
    const status = tab.locator("output");
    const count = await status.textContent();
    assert(count.includes("عدد العقد") && count.includes((2369).toLocaleString("ar")));
    for (const mirrored of [true, false]) {
      if (!mirrored) {
        await byId("commands").click();
        await byId("palette-settings").click();
        await byId("settings-mirror-interface").click();
        await byId("app-settings-done").click();
      }
      assert.equal(await style("canvas", "direction"), "ltr");
      for (const selector of ["#layers-heading", "#position-heading", "#design-heading", ".copies-hint", "output"]) {
        assert.equal(await style(selector, "direction"), "rtl", selector);
        assert.equal(await style(selector, "textAlign"), mirrored ? "right" : "left", selector);
      }
      await checkLayerIcon(tab, mirrored, true);
      for (const selector of ["#page", "#name", ".layers button"])
        assert.equal(await style(selector, "textAlign"), mirrored ? "right" : "left", selector);
      assert.equal(await tab.locator("#page").textContent(), page);
      assert.equal(await status.textContent(), count);
      assert.deepEqual(await canvas.boundingBox(), geometry);
      assert.equal(await style("canvas", "direction"), "ltr");
      assert.equal(await style(".fields input", "direction"), "ltr");
      await tab.locator(".inspector").screenshot({ path: capture + "/" + engine + "-editor-ar-" + mirrored + ".png" });
    }
    await byId("insert").click();
    await tab.locator('[data-revision="1"][aria-busy="false"]').waitFor();
    assert((await status.textContent()).includes((2370).toLocaleString("ar")));
    assert.equal(await tab.getByRole("spinbutton", { name: "X", exact: true }).inputValue(), "16");
  } finally {
    await tab.close();
  }
}

async function localizedPanels(browser, engine) {
  const { panelLabels } = await import("../../app/modules/workspace/web/locale.mjs");
  const tab = await browser.newPage({ locale: "fr", viewport: { width: 880, height: 620 } });
  const byId = id => tab.getByTestId(id);
  const ready = n => tab.locator(`[data-revision="${n}"][aria-busy="false"]`).waitFor();
  const settings = async () => {
    await byId("commands").click();
    await byId("palette-settings").click();
  };
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", error => errors.push(error.message));
    await tab.goto(origin);
    await byId("welcome-skip").click();
    await byId("home-new-design").click();
    await ready(0);
    assert.equal(await tab.locator("#name").textContent(), "Aucune sélection");
    const pageName = await tab.locator("#page").textContent();
    const title = await byId("document").innerText();
    await settings();
    for (const [code, labels] of Object.entries(panelLabels)) {
      await byId("settings-language").selectOption(code);
      assert.equal(await tab.locator("#name").textContent(), labels.noSelection);
      assert.equal(await tab.locator("#page").textContent(), pageName);
      assert.equal(await tab.locator("#layers-heading").textContent(), labels.layers);
      assert.equal(await tab.locator("#design-heading").textContent(), labels.design);
      assert.equal(await tab.locator("#position-heading").textContent(), labels.position);
    }
    await byId("settings-language").selectOption("fr");
    await byId("app-settings-done").click();
    assert.equal(await byId("document").innerText(), title);
    await byId("insert").click();
    await ready(1);
    const x = tab.getByRole("spinbutton", { name: "X", exact: true });
    await x.fill("92");
    await x.press("Enter");
    await ready(2);
    await settings();
    await byId("settings-language").selectOption("es");
    await byId("app-settings-done").click();
    const layers = tab.getByRole("complementary", { name: "Capas" });
    const inspector = tab.getByRole("complementary", { name: "Diseño" });
    assert.equal(await layers.locator(".layers button").innerText(), "Port witness");
    assert.equal(await inspector.locator("#name").textContent(), "Port witness");
    assert.equal(await x.inputValue(), "92");
    assert.equal(await tab.locator("#page").textContent(), pageName);
    await tab.screenshot({ path: capture + "/" + engine + "-panels-es.png" });
    await byId("undo").click();
    await ready(3);
    assert.equal(await x.inputValue(), "16");
  } finally {
    await tab.close();
  }
}

async function localizedOpenFailures(browser, engine) {
  const { documentErrors } = await import("../../app/modules/workspace/web/locale.mjs");
  const tab = await browser.newPage({ locale: "fr", viewport: { width: 1200, height: 760 } });
  const byId = id => tab.getByTestId(id);
  const output = tab.locator("output");
  async function open(file) {
    const pending = tab.waitForEvent("filechooser");
    await byId("open").click();
    await (await pending).setFiles(file);
  }
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", error => errors.push(error.message));
    await tab.goto(origin);
    await byId("welcome-skip").click();
    await open({ name: "bad.txt", mimeType: "text/plain", buffer: Buffer.from("bad") });
    await tab.locator("output.error").waitFor();
    assert.equal(await output.textContent(), "Format non pris en charge. Choisissez un document .fig.");
    await byId("settings-open").click();
    await byId("settings-language").selectOption("de");
    assert.equal(await output.textContent(), "Dateityp nicht unterstützt. Wähle eine .fig-Datei.");
    await byId("app-settings-done").click();
    await open({ name: "truncated.fig", mimeType: "application/octet-stream",
      buffer: (await readFile(fixture)).subarray(0, -10) });
    await tab.getByText(/Incomplete FIG directory/).waitFor();
    assert.equal(await output.textContent(), "FIG-Datei konnte nicht geöffnet werden. Incomplete FIG directory");
    await byId("settings-open").click();
    for (const [code, labels] of Object.entries(documentErrors)) {
      await byId("settings-language").selectOption(code);
      assert.equal(await output.textContent(), labels.open + " Incomplete FIG directory");
    }
    await byId("settings-language").selectOption("fr");
    await byId("app-settings-done").click();
    await tab.screenshot({ path: capture + "/" + engine + "-open-error-fr.png" });
    await open(fixture);
    await tab.locator('[data-revision="0"][aria-busy="false"]').waitFor();
    assert.equal(await tab.locator("output.error").count(), 0);
    await byId("commands").click();
    await byId("palette-settings").click();
    await byId("settings-language").selectOption("de");
    assert.equal(await output.textContent(), "Revision 0 · 2.369 Knoten");
  } finally {
    await tab.close();
  }
}

async function holdNextRead(tab) {
  await tab.evaluate(() => {
    const read = File.prototype.arrayBuffer;
    File.prototype.arrayBuffer = async function () {
      File.prototype.arrayBuffer = read;
      await new Promise(resolve => { window.finishReading = resolve; });
      return read.call(this);
    };
  });
}

async function workerStartupFailure(browser, engine) {
  const tab = await browser.newPage({ locale: "en", viewport: { width: 1280, height: 780 } });
  const byId = id => tab.getByTestId(id);
  const ready = n => tab.locator(`[data-revision="${n}"][aria-busy="false"]`).waitFor();
  async function open() {
    const pending = tab.waitForEvent("filechooser");
    await byId("open").click();
    await (await pending).setFiles(fixture);
  }
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", error => errors.push(error.message));
    await tab.goto(origin);
    await byId("welcome-skip").click();
    await byId("home-new-design").click();
    await ready(0);
    await byId("insert").click();
    await ready(1);
    await holdNextRead(tab);
    // Use the static server's real 404 once, without aborting a browser request.
    await tab.evaluate(() => {
      const WorkerClass = window.Worker;
      window.Worker = class extends WorkerClass {
        constructor(url, options) {
          super(new URL("missing-worker.js", url), options);
          window.Worker = WorkerClass;
          window.startedMissingWorker = true;
        }
      };
    });
    await open();
    await tab.waitForFunction(() => !!window.finishReading);
    assert.equal(await tab.evaluate(() => !!window.startedMissingWorker), false);
    await tab.evaluate(() => window.finishReading());
    await tab.getByText("Could not open FIG. Document worker failed", { exact: true }).waitFor();
    await ready(1);
    assert.equal(await tab.locator("[data-page]").getAttribute("data-dirty"), "true");
    assert.equal(await byId(/^tab-/).count(), 1);
    await tab.screenshot({ path: capture + "/" + engine + "-worker-failure.png" });
    await byId("undo").click();
    await ready(2);
    assert.equal(await tab.locator(".layers button").count(), 0);
    await open();
    await ready(0);
    assert.equal(await byId(/^tab-/).count(), 2);
    assert.equal(await tab.locator("output.error").count(), 0);
  } finally {
    await tab.close();
  }
}

async function localizedRevision(browser, engine) {
  const tab = await browser.newPage({ locale: "fr", viewport: { width: 1200, height: 720 } });
  const byId = id => tab.getByTestId(id);
  const status = tab.locator("output");
  const ready = n => tab.locator(`[data-revision="${n}"][aria-busy="false"]`).waitFor();
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", error => errors.push(error.message));
    await tab.goto(origin);
    await byId("welcome-skip").click();
    await holdNextRead(tab);
    const pending = tab.waitForEvent("filechooser");
    await byId("open").click();
    await (await pending).setFiles(fixture);
    await tab.waitForFunction(() => !!window.finishReading);
    assert.equal(await status.textContent(), "Traitement en cours…");
    await byId("settings-open").click();
    await byId("settings-language").selectOption("de");
    assert.equal(await status.textContent(), "Wird verarbeitet…");
    await byId("settings-language").selectOption("fr");
    await byId("app-settings-done").click();
    await tab.screenshot({ path: capture + "/" + engine + "-working-fr.png" });
    await tab.evaluate(() => window.finishReading());
    await ready(0);
    assert.equal(await status.textContent(), "Révision 0 · 2\u202f369 nœuds");
    await byId("commands").click();
    await byId("palette-settings").click();
    await byId("settings-language").selectOption("de");
    assert.equal(await status.textContent(), "Revision 0 · 2.369 Knoten");
    await byId("app-settings-done").click();
    await byId("insert").click();
    await ready(1);
    assert.equal(await status.textContent(), "Revision 1 · 2.370 Knoten");
    await tab.locator("aside").last().screenshot({ path: capture + "/" + engine + "-revision-de.png" });
    await byId("undo").click();
    await ready(2);
    assert.equal(await status.textContent(), "Revision 2 · 2.369 Knoten");
  } finally {
    await tab.close();
  }
}

async function localizedStatus(browser, engine) {
  const { tabLabels } = await import("../../app/modules/workspace/web/locale.mjs");
  const tab = await browser.newPage({ locale: "fr", viewport: { width: 1440, height: 720 } });
  const byId = id => tab.getByTestId(id);
  const tabs = tab.getByTestId(/^tab-/);
  const ready = n => tab.locator(`[data-revision="${n}"][aria-busy="false"]`).waitFor();
  const name = "Saved • Unsaved | Enregistré.fig";
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", error => errors.push(error.message));
    await tab.goto(origin);
    await byId("welcome-skip").click();
    assert.equal(await byId("document").innerText(), "Aucun document");
    const pending = tab.waitForEvent("filechooser");
    await byId("open").click();
    await (await pending).setFiles({ name, mimeType: "application/octet-stream", buffer: await readFile(fixture) });
    await ready(0);
    assert.equal(await byId("document").innerText(), name + " · Enregistré");
    await byId("insert").click();
    await ready(1);
    assert.equal(await byId("document").innerText(), name + " • Non enregistré");
    await byId("home").click();
    await byId("home-new-design").click();
    await ready(0);
    await byId("home").click();
    await byId("settings-open").click();
    for (const [code, entry] of Object.entries(tabLabels)) {
      const [saved, dirty, , empty] = entry.split("|");
      await byId("settings-language").selectOption(code);
      assert.equal(await byId("document").innerText(), empty);
      assert.deepEqual(await tabs.allInnerTexts(), [name + " • " + dirty, "Untitled.fig · " + saved]);
    }
    await byId("settings-language").selectOption("fr");
    await byId("app-settings-done").click();
    await tabs.first().click();
    await ready(1);
    await byId("toolbar").screenshot({ path: capture + "/" + engine + "-status-fr.png" });
    await byId("undo").click();
    await ready(2);
    assert.equal(await byId("document").innerText(), name + " · Enregistré");
    await byId("redo").click();
    await ready(3);
    assert.equal(await byId("document").innerText(), name + " • Non enregistré");
    await byId("close").click();
    assert.equal(await byId("closing-name").innerText(), name);
    await byId("close-discard").click();
  } finally {
    await tab.close();
  }
}

async function localizedTour(browser, engine) {
  const { tourLabels } = await import("../../app/modules/workspace/web/locale.mjs");
  const tab = await browser.newPage({ locale: "fr", viewport: { width: 1024, height: 640 } });
  const byId = id => tab.getByTestId(id);
  const chapter = title => byId("document").filter({ hasText: title }).waitFor();
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", error => errors.push(error.message));
    await tab.goto(origin);
    await byId("welcome-tour").click();
    await chapter("1 · Hello");
    assert.equal(await byId("tour-prev").textContent(), "Précédent");
    for (const [id, width] of [["tour-prev", 320], ["tour-next", 350]]) {
      const control = byId(id);
      await control.focus();
      await tab.setViewportSize({ width, height: 640 });
      await tab.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      assert(await control.evaluate(el => el.matches(":focus") && el.getBoundingClientRect().left >= -1 &&
        el.getBoundingClientRect().right <= innerWidth + 1), engine + " visible " + id);
      await control.press("Enter");
      await chapter(id === "tour-prev" ? "8 · Yours" : "1 · Hello");
      assert(await control.evaluate(el => el.matches(":focus") && el.getBoundingClientRect().left >= -1 &&
        el.getBoundingClientRect().right <= innerWidth + 1), engine + " activated " + id);
    }
    await tab.setViewportSize({ width: 1024, height: 640 });
    for (const code of ["fr", "de", "ar", "zh-CN"]) {
      if (code !== "fr") {
        await byId("settings-open").click();
        await byId("settings-language").selectOption(code);
        await byId("app-settings-done").click();
        await byId("home-tour").click();
        await chapter("1 · Hello");
      }
      const [status, previous, next] = tourLabels[code].split("|");
      const bar = byId("toolbar");
      assert.equal(await byId("tour-read-only").textContent(), status);
      assert.equal(await byId("save").count(), 0);
      if (code === "fr") await tab.screenshot({ path: capture + "/" + engine + "-tour-fr.png" });
      await tab.setViewportSize({ width: 320, height: 540 });
      await bar.getByRole("button", { name: previous, exact: true }).click();
      await chapter("8 · Yours");
      await bar.getByRole("button", { name: next, exact: true }).click();
      await chapter("1 · Hello");
      await byId("close").click();
      await byId("file-search").waitFor();
      assert.equal(await byId("tour-next").count(), 0);
    }
  } finally {
    await tab.close();
  }
}

async function localizedWelcome(browser, engine) {
  const { welcomeLabels, homeActions } = await import("../../app/modules/workspace/web/locale.mjs");
  const tab = await browser.newPage({ locale: "fr", viewport: { width: 320, height: 480 } });
  const byId = id => tab.getByTestId(id);
  const dialog = byId("welcome");
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", error => errors.push(error.message));
    await tab.goto(origin);
    await dialog.waitFor();
    assert.equal(await dialog.getAttribute("aria-label"), "Bienvenue dans OpenPencil");
    for (const [code, packed] of Object.entries(welcomeLabels)) {
      await tab.evaluate(value => localStorage.setItem("open-pencil-locale", value), code);
      await reloadApp(tab);
      await dialog.waitFor();
      const [title, start, , intro, offline] = packed.split("|");
      assert.equal(await dialog.getAttribute("aria-label"), title);
      assert.equal(await byId("welcome-tour").textContent(), homeActions[code].tour);
      assert.equal(await byId("welcome-skip").textContent(), start);
      assert(await byId("welcome-skip").evaluate(el => el.matches(":focus")));
      for (const text of [title, intro, offline])
        assert.equal(await dialog.getByText(text, { exact: true }).count(), 1);
      assert(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight), code);
      if (code === "fr") await tab.screenshot({ path: capture + "/" + engine + "-welcome-fr.png" });
    }
    await tab.evaluate(() => localStorage.setItem("open-pencil-locale", "fr"));
    await reloadApp(tab);
    const [, , proceed, , , demo, , retry] = welcomeLabels.fr.split("|");
    await tab.route("**/engine/worker.js", route => route.abort(), { times: 1 });
    await byId("welcome-tour").click();
    assert.equal(await byId("welcome-error").textContent(), retry);
    assert.equal(await tab.evaluate(() => localStorage.getItem("pencil.welcome.v1")), null);
    await byId("welcome-tour").click();
    await byId("tour-next").waitFor();
    await dialog.waitFor({ state: "hidden" });
    await tab.waitForFunction(() => localStorage.getItem("pencil.welcome.v1") === "done");
    await tab.evaluate(() => localStorage.removeItem("pencil.welcome.v1"));
    await tab.goto(origin + "/demo/");
    await byId("tour-next").waitFor();
    assert.equal(await byId("welcome-skip").textContent(), proceed);
    assert.equal(await dialog.getByText(demo, { exact: true }).count(), 1);
    await byId("welcome-skip").click();
    await dialog.waitFor({ state: "hidden" });
  } finally {
    await tab.close();
  }
}

async function checkSettingsControl(control, context) {
  assert(await control.evaluate(el => {
    const rect = el.getBoundingClientRect(), dialog = el.closest("dialog").getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    return rect.width > 0 && rect.height > 0 && rect.left >= dialog.left && rect.right <= dialog.right &&
      [rect.top + 2, rect.bottom - 2].every(y => el.contains(document.elementFromPoint(x, y)));
  }), context);
}

async function shortSettings(browser, engine) {
  const tab = await browser.newPage({ locale: "de", viewport: { width: 320, height: 420 } });
  const byId = id => tab.getByTestId(id);
  const reset = byId("reset-limit"), done = byId("app-settings-done");
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", error => errors.push(error.message));
    await tab.goto(origin);
    await byId("welcome-skip").click();
    await byId("settings-open").press("Enter");
    await byId("settings").waitFor();
    assert(await byId("settings-language").evaluate(el => el.matches(":focus")), engine + " initial Settings");
    await tab.setViewportSize({ width: 320, height: 320 });
    await byId("custom-limit").fill("1001");
    await done.click();
    await byId("limit-error").waitFor();
    await tab.keyboard.press("Escape");
    await byId("settings-open").press("Enter");
    await byId("settings").waitFor();
    assert(await byId("settings-language").evaluate(el => el.matches(":focus")), engine + " reopened Settings");
    await checkSettingsControl(byId("settings-language"), engine + " language");
    await tab.setViewportSize({ width: 320, height: 420 });
    for (const mode of ["de", "ar", "off"]) {
      if (mode === "ar") await byId("settings-language").selectOption("ar");
      if (mode === "off") await byId("settings-mirror-interface").click();
      const context = engine + " " + mode;
      await checkSettingsControl(reset, context + " reset");
      await checkSettingsControl(done, context + " done");
      await byId("custom-limit").fill("1001");
      await done.click();
      await byId("limit-error").waitFor();
      await checkSettingsControl(byId("limit-error"), context + " error");
      await checkSettingsControl(reset, context + " reset after error");
      await checkSettingsControl(done, context + " done after error");
      await reset.press("Enter");
      assert.equal(await byId("custom-limit").inputValue(), "10");
    }
    await done.press("Enter");
    await tab.locator('[data-testid="settings-open"]:focus').waitFor();
  } finally {
    await tab.close();
  }
}

async function localizedLimits(browser, engine) {
  const { settingsLabels } = await import("../../app/modules/workspace/web/locale.mjs");
  const tab = await browser.newPage({ locale: "fr", viewport: { width: 320, height: 640 } });
  const byId = id => tab.getByTestId(id);
  const dialog = byId("settings"), draft = byId("custom-limit");
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", error => errors.push(error.message));
    await tab.goto(origin);
    await byId("welcome-skip").click();
    await byId("settings-open").press("Enter");
    assert.equal(await dialog.getAttribute("aria-label"), "Paramètres généraux");
    await draft.fill("1001");
    await byId("apply-limit").click();
    await byId("limit-error").waitFor();
    for (const [code, labels] of Object.entries(settingsLabels)) {
      const [language, limit, custom, range, apply, done, title, summary, reset] = labels.split("|");
      await byId("settings-language").selectOption(code);
      assert.equal(await draft.inputValue(), "1001");
      assert.equal(await draft.getAttribute("aria-label"), limit);
      assert.equal(await byId("settings-language").getAttribute("aria-label"), language);
      assert.equal(await byId("limit-error").textContent(), range);
      assert.equal(await dialog.getAttribute("aria-label"), title);
      for (const label of [custom, apply, done, reset, summary.replace("{count}", "10")])
        assert(await dialog.getByText(label, { exact: true }).isVisible(), code + " " + label);
      assert(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth + 1), code);
      for (const id of ["reset-limit", "app-settings-done"])
        await checkSettingsControl(byId(id), engine + " " + code + " " + id);
      if (code === "fr") await dialog.screenshot({ path: capture + "/" + engine + "-limits-fr.png" });
    }
    await draft.fill("37");
    await byId("app-settings-done").click();
    await tab.locator('[data-testid="settings-open"]:focus').waitFor();
    await byId("settings-open").click();
    assert.equal(await draft.inputValue(), "37");
    await byId("reset-limit").click();
    assert.equal(await draft.inputValue(), "10");
  } finally {
    await tab.close();
  }
}

async function checkSelectedTab(tab, engine) {
  await tab.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const selected = tab.getByTestId("toolbar").locator('[data-testid^="tab-"][aria-pressed="true"]');
  assert(await selected.evaluate(el => {
    const box = el.getBoundingClientRect(), strip = el.parentElement.parentElement.parentElement.getBoundingClientRect();
    // Browsers round scroll positions to whole pixels.
    return box.width > 0 && box.left >= Math.max(0, strip.left) - 1 &&
      box.right <= Math.min(innerWidth, strip.right) + 1 &&
      el.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
  }), engine + " selected picker after relabeling");
}

async function queuedCoordinates(browser, engine) {
  const tab = await browser.newPage({ locale: "en", viewport: { width: 1440, height: 780 } });
  const byId = id => tab.getByTestId(id);
  const fields = tab.locator('input[type="number"]');
  const ready = n => tab.locator(`[data-revision="${n}"][aria-busy="false"]`).waitFor();
  const values = async (x, y) => assert.deepEqual(await fields.evaluateAll(nodes => nodes.map(node => node.valueAsNumber)), [x, y], engine);
  async function holdMove(typeY = true) {
    await tab.evaluate(() => {
      window.resumeMove = null;
      const post = Worker.prototype.postMessage;
      Worker.prototype.postMessage = function (...args) {
        Worker.prototype.postMessage = post;
        window.resumeMove = () => post.apply(this, args);
      };
    });
    await fields.first().fill("77");
    await fields.last().focus();
    await tab.waitForFunction(() => !!window.resumeMove);
    if (typeY) await fields.last().fill("61");
  }
  tab.setDefaultTimeout(5000);
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", e => errors.push(e.message));
    await tab.goto(origin);
    await byId("welcome-skip").click();
    await byId("home-new-design").click();
    await ready(0);
    await byId("insert").click();
    await ready(1);
    await holdMove();
    await tab.evaluate(() => window.resumeMove());
    await ready(2);
    await values(77, 61);
    await fields.last().blur();
    await ready(3);
    await byId("undo").click();
    await ready(4);
    await values(77, 20);
    await byId("undo").click();
    await ready(5);
    await values(16, 20);
    await holdMove();
    await byId("tabbar-new").click();
    await tab.evaluate(() => window.resumeMove());
    await byId("file-search").waitFor();
    await byId(/^tab-/).first().click();
    await ready(7);
    await values(77, 61);
    await byId("undo").click();
    await ready(8);
    await values(77, 20);
    await byId("undo").click();
    await ready(9);
    await holdMove(false);
    await byId("undo").click();
    await fields.last().fill("61");
    await fields.last().blur();
    await tab.evaluate(() => window.resumeMove());
    await ready(12);
    await values(16, 61);
    await byId("undo").click();
    await ready(13);
    await values(16, 20);
  } finally {
    await tab.close();
  }
}

async function editorTheme(browser, engine) {
  const tab = await browser.newPage({ locale: "en", viewport: { width: 1440, height: 780 } });
  const byId = id => tab.getByTestId(id);
  tab.setDefaultTimeout(5000);
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", error => errors.push(error.message));
    await tab.goto(origin);
    await byId("welcome-skip").click();
    await byId("home-new-design").click();
    await tab.locator("canvas:focus").waitFor();
    await byId("insert").click();
    await tab.locator('[data-revision="1"][aria-busy="false"]').waitFor();
    await tab.mouse.move(0, 0);
    const pixels = await tab.locator("canvas[tabindex]").evaluate(el => el.toDataURL());
    await checkThemes(tab, engine, async (scheme, check) => {
      await check(tab.locator(".shell"), "backgroundColor", "panel");
      await check(tab.locator(".shell"), "color", "surface");
      await check(tab.locator(".shell main"), "backgroundColor", "canvas");
      assert.equal(await tab.locator("canvas[tabindex]").evaluate(c => getComputedStyle(c).backgroundColor), "rgb(245, 245, 245)");
      await check(tab.locator("#layers-heading"), "color", "muted");
      await check(tab.locator('.layers button[aria-pressed="true"]'), "backgroundColor", "panel-selected-muted");
      await check(tab.locator('input[type="number"]').first(), "backgroundColor", "panel-field");
      await check(tab.locator('input[type="number"]').first(), "color", "surface");
      assert(await tab.locator("canvas[tabindex]").evaluate((el, previous) => el.toDataURL() === previous, pixels));
      await tab.screenshot({ path: capture + "/" + engine + "-editor-" + scheme + ".png" });
    });
    await tab.setViewportSize({ width: 390, height: 720 });
    await tab.locator(".mobile-file").click();
    await tab.locator("#mobile-files").waitFor();
    await checkThemes(tab, engine, async (scheme, check) => {
      await check(tab.locator(".mobile-history"), "backgroundColor", "canvas");
      await check(tab.locator("#mobile-files"), "color", "surface");
      await check(tab.locator("#mobile-files"), "backgroundColor", "panel");
      await check(tab.locator(".drawer button").first(), "backgroundColor", "panel");
      await tab.screenshot({ path: capture + "/" + engine + "-compact-" + scheme + ".png" });
    });
  } finally {
    await tab.close();
  }
}

async function menuKeys(browser, engine) {
  for (const locale of ["en", "ar"]) {
    const tab = await browser.newPage({ locale, viewport: { width: 710, height: 780 } });
    const byId = id => tab.getByTestId(id);
    const focused = id => tab.locator(`[data-testid="${id}"]:focus`).waitFor();
    const forward = locale === "ar" ? "ArrowLeft" : "ArrowRight";
    const back = locale === "ar" ? "ArrowRight" : "ArrowLeft";
    tab.setDefaultTimeout(4000);
    try {
      await tab.route("**/*", localOnly);
      tab.on("pageerror", error => errors.push(error.message));
      await tab.goto(origin);
      await byId("welcome-skip").click();
      await byId("home-new-design").click();
      await tab.locator("canvas:focus").waitFor();
      await byId("file-menu").focus();
      await tab.keyboard.down("Enter");
      await focused("file-new-design");
      await tab.keyboard.down("Enter");
      await tab.keyboard.up("Enter");
      assert.equal(await byId(/^tab-/).count(), 1);
      await focused("file-new-design");
      await tab.keyboard.press(back);
      await focused("file-new-design");
      await tab.keyboard.press(forward);
      await focused("edit-actions");
      await tab.keyboard.press("Escape");
      await focused("edit-menu");
      await tab.keyboard.press("Enter");
      await focused("edit-actions");
      await tab.keyboard.press(forward);
      await focused("zoom-100");
      await tab.keyboard.press(forward);
      await focused("help-shortcuts");
      await tab.keyboard.press(forward);
      await focused("help-shortcuts");
      await tab.keyboard.press("Escape");
      await focused("help-menu");
      await byId("insert").click();
      await tab.locator('[data-revision="1"][aria-busy="false"]').waitFor();
      await byId("view-menu").press("Enter");
      await tab.keyboard.press(back);
      await focused("edit-undo");
      await tab.keyboard.press("Escape");
      await focused("edit-menu");
    } finally {
      await tab.close();
    }
  }
}

async function tourCommand(browser, engine) {
  const tab = await browser.newPage({ locale: "en", viewport: { width: 1440, height: 800 } });
  const byId = id => tab.getByTestId(id);
  const tabs = byId(/^tab-/);
  const ready = n => tab.locator(`[data-revision="${n}"][aria-busy="false"]`).waitFor();
  tab.setDefaultTimeout(8000);
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", error => errors.push(error.message));
    await tab.goto(origin);
    await byId("welcome-skip").click();
    await byId("home-new-design").click();
    await ready(0);
    await byId("insert").click();
    await ready(1);
    const x = tab.getByRole("spinbutton", { name: "X", exact: true });
    await x.fill("77");
    await byId("help-menu").press("Enter");
    await tab.keyboard.press("ArrowUp");
    await tab.locator('[data-testid="open-tour"]:focus').waitFor();
    assert.equal(await byId("open-tour").innerText(), "Open the Tour");
    await tab.keyboard.press("Enter");
    await byId("tour-next").waitFor();
    assert.equal(await tabs.count(), 2);
    await byId("tour-next").click();
    await byId("document").filter({ hasText: "2 · Slots" }).waitFor();
    await tab.screenshot({ path: capture + "/" + engine + "-tour-command.png" });
    await byId("close").click();
    await ready(2);
    assert.equal(await x.inputValue(), "77");
    await byId("commands").click();
    await byId("command-search").fill("tour");
    await byId("palette-open-tour").click();
    await byId("tour-next").waitFor();
    assert.equal(await tabs.count(), 2);
    await byId("close").click();
    await ready(2);
    await byId("undo").click();
    await ready(3);
    assert.equal(await x.inputValue(), "16");
    assert.equal(await tabs.count(), 1);
  } finally {
    await tab.close();
  }
}

async function helpMenu(browser, engine) {
  for (const locale of ["en", "ar"]) {
    const tab = await browser.newPage({ locale, viewport: { width: 860, height: 720 } });
    const byId = id => tab.getByTestId(id);
    const focused = id => tab.locator(`[data-testid="${id}"]:focus`).waitFor();
    const opener = byId("help-menu");
    tab.setDefaultTimeout(4000);
    try {
      await tab.route("**/*", localOnly);
      tab.on("pageerror", error => errors.push(error.message));
      await tab.goto(origin);
      await byId("welcome-skip").click();
      await byId("home-new-design").click();
      await tab.locator("canvas:focus").waitFor();
      await opener.press("Enter");
      await focused("help-shortcuts");
      const title = await byId("help-shortcuts").innerText();
      await tab.keyboard.press("Enter");
      await focused("shortcuts-done");
      assert.equal(await byId("palette").getAttribute("aria-label"), title);
      assert.equal(await byId("help-actions").isVisible(), false);
      await tab.screenshot({ path: capture + "/" + engine + "-help-menu-" + locale + ".png" });
      await tab.keyboard.press("Escape");
      await focused("help-menu");
      await opener.click();
      await byId("help-shortcuts").click();
      await byId("shortcuts-done").click();
      await focused("help-menu");
      await tab.keyboard.press("Control+k");
      await focused("command-search");
      await tab.keyboard.press("Escape");
      await focused("help-menu");
    } finally {
      await tab.close();
    }
  }
}

async function fileMenu(browser, engine) {
  const profile = await browser.browserType().launchPersistentContext("", { locale: "en", viewport: { width: 1280, height: 780 } });
  const tab = await profile.newPage();
  const byId = id => tab.getByTestId(id);
  const menu = byId("file-actions"), opener = byId("file-menu");
  const ready = n => tab.locator(`[data-revision="${n}"][aria-busy="false"]`).waitFor();
  const focused = id => tab.locator(`[data-testid="${id}"]:focus`).waitFor();
  const choose = async id => {
    await opener.click();
    await byId("file-" + id).click();
    await menu.waitFor({ state: "hidden" });
  };
  tab.setDefaultTimeout(6000);
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", error => errors.push(error.message));
    await tab.goto(origin);
    await byId("welcome-skip").click();
    await byId("home-new-design").click();
    await ready(0);
    await opener.press("Enter");
    await focused("file-new-design");
    assert.equal(await menu.getAttribute("aria-label"), "File");
    await tab.keyboard.press("ArrowUp");
    await focused("file-settings");
    await tab.screenshot({ path: capture + "/" + engine + "-file-menu.png" });
    await tab.keyboard.press("Enter");
    await focused("app-settings-done");
    await tab.keyboard.press("Escape");
    await focused("file-menu");
    await byId("insert").click();
    await ready(1);
    await choose("close-tab");
    await focused("close-cancel");
    await tab.keyboard.press("Escape");
    await focused("file-menu");
    await choose("new-design");
    await ready(0);
    await choose("previous-tab");
    await ready(1);
    await choose("save-copy");
    await tab.getByText("Copy saved · revision 1").waitFor();
    await choose("next-tab");
    await ready(0);
    await choose("new-tab");
    await focused("file-search");
    await byId("close").click();
    await ready(0);
    const pending = tab.waitForEvent("filechooser");
    await choose("open");
    await (await pending).setFiles(fixture);
    await byId("document").filter({ hasText: "gold-preview.fig" }).waitFor();
    assert.equal(await byId(/^tab-/).count(), 3);
  } finally {
    await profile.close();
  }
}

async function editMenu(browser, engine) {
  const tab = await browser.newPage({ locale: "en", viewport: { width: 1280, height: 780 } });
  const byId = id => tab.getByTestId(id);
  const menu = byId("edit-actions"), opener = byId("edit-menu");
  const ready = n => tab.locator(`[data-revision="${n}"][aria-busy="false"]`).waitFor();
  const focused = id => tab.locator(`[data-testid="${id}"]:focus`).waitFor();
  tab.setDefaultTimeout(4000);
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", error => errors.push(error.message));
    await tab.goto(origin);
    await byId("welcome-skip").click();
    assert.equal(await opener.count(), 0);
    await byId("home-new-design").click();
    await ready(0);
    await opener.press("Enter");
    await menu.waitFor();
    assert.equal(await menu.getAttribute("aria-label"), "Edit");
    assert(await byId("edit-undo").isDisabled());
    assert(await byId("edit-redo").isDisabled());
    assert(await byId("edit-select-all").isDisabled());
    assert(await byId("edit-select-inverse").isDisabled());
    await tab.keyboard.press("Escape");
    await focused("edit-menu");
    for (const n of [1, 2]) {
      await byId("insert").click();
      await ready(n);
    }
    await opener.press("Enter");
    await focused("edit-undo");
    for (const id of ["edit-select-all", "edit-select-inverse", "edit-undo"]) {
      await tab.keyboard.press("ArrowDown");
      await focused(id);
    }
    await tab.keyboard.press("Enter");
    await menu.waitFor({ state: "hidden" });
    await ready(3);
    await opener.press("Enter");
    await focused("edit-undo");
    for (const id of ["edit-select-inverse", "edit-select-all", "edit-redo"]) {
      await tab.keyboard.press("ArrowUp");
      await focused(id);
    }
    await tab.screenshot({ path: capture + "/" + engine + "-edit-menu.png" });
    await tab.keyboard.press("Enter");
    await ready(4);
    await opener.click();
    assert(await byId("edit-redo").isDisabled());
    await byId("edit-undo").click();
    await ready(5);
    await opener.press("Enter");
    await focused("edit-undo");
    await tab.keyboard.press("Control+k");
    await focused("command-search");
    assert.equal(await menu.isVisible(), false);
    await tab.keyboard.press("Escape");
    await focused("commands");
    // Reopen while the final Undo is pending. Its reply disables the focused item.
    await tab.evaluate(() => {
      const post = Worker.prototype.postMessage;
      Worker.prototype.postMessage = function (...args) {
        Worker.prototype.postMessage = post;
        window.resumeHistory = () => post.apply(this, args);
      };
    });
    await opener.press("Enter");
    await focused("edit-undo");
    await tab.keyboard.press("Enter");
    await tab.waitForFunction(() => !!window.resumeHistory);
    await opener.press("Enter");
    await focused("edit-undo");
    await tab.evaluate(() => window.resumeHistory());
    await ready(6);
    await focused("edit-redo");
    await tab.keyboard.press("Escape");
    await focused("edit-menu");
    await opener.press("Enter");
    await focused("edit-redo");
    await tab.keyboard.press("Enter");
    await ready(7);
  } finally {
    await tab.close();
  }
}

// Drop files the way a desktop drag delivers them. Chromium also runs its own
// drag path, which shows the raw file when a page does not claim the drop.
async function dropFiles(browser, engine) {
  const context = await browser.newContext({ locale: "en", viewport: { width: 1200, height: 780 } });
  const tab = await context.newPage();
  const byId = id => tab.getByTestId(id);
  const tabs = byId(/^tab-/);
  const output = tab.locator("output");
  tab.setDefaultTimeout(8000);
  const bytes = await readFile(fixture);
  const send = (selector, files, types) => tab.locator(selector).first().evaluate((target, { files, types }) => {
    const transfer = new DataTransfer();
    for (const { name, data } of files)
      transfer.items.add(new File([Uint8Array.from(atob(data), c => c.charCodeAt(0))], name));
    for (const type of types ?? []) transfer.setData(type, "text");
    return ["dragover", "drop"].map(type => {
      const event = new DragEvent(type, { bubbles: true, cancelable: true, composed: true, dataTransfer: transfer });
      target.dispatchEvent(event);
      return event.defaultPrevented;
    });
  }, { files: files.map(({ name, data }) => ({ name, data: data.toString("base64") })), types });
  const good = name => ({ name, data: bytes });
  const bad = { name: "broken.fig", data: bytes.subarray(0, -10) };
  const text = { name: "notes.txt", data: Buffer.from("hello") };
  const names = () => tabs.evaluateAll(items => items.map(item => item.textContent.split(/\s+[·•]/)[0].trim()));
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", error => errors.push(error.message));
    await tab.goto(origin);
    const welcome = byId("welcome-skip");
    await welcome.waitFor();
    // A dialog keeps the page, but does not open files behind itself.
    assert.deepEqual(await send("body", [good("hidden.fig")]), [true, true]);
    await welcome.click();
    await byId("file-search").waitFor();
    assert.equal(await tabs.count(), 0);
    // Other drags stay with the browser.
    assert.deepEqual(await send("body", [], ["text/plain"]), [false, false]);
    // Home, over a text field.
    assert.deepEqual(await send('[data-testid="file-search"]', [good("first.fig")]), [true, true]);
    await tab.locator('[data-nodes="2369"][aria-busy="false"]').waitFor();
    assert.deepEqual(await names(), ["first.fig"]);
    await byId("insert").click();
    await tab.locator('[data-revision="1"][aria-busy="false"]').waitFor();
    // Failures do not stop the batch and name their files. The typed X stays
    // with the design it was typed in.
    const x = tab.getByLabel("X", { exact: true });
    await x.fill("91");
    await send("[data-page]", [good("second.fig"), text, bad, good("third.fig")]);
    // A second drop joins the first, and its success keeps the failures visible.
    await send("body", [good("fourth.fig")]);
    await tabs.filter({ hasText: "fourth.fig" }).waitFor();
    await tab.locator('[data-revision="0"][aria-busy="false"]').waitFor();
    assert.deepEqual(await names(), ["first.fig", "second.fig", "third.fig", "fourth.fig"]);
    const failed = "Could not open FIG. \u2068notes.txt\u2069 \u2068broken.fig\u2069: Incomplete FIG directory";
    assert.equal(await output.textContent(), failed);
    await tab.locator("canvas:focus").waitFor();
    await tabs.first().click();
    await tab.locator('[data-revision="2"][aria-busy="false"]').waitFor();
    assert.equal(await x.inputValue(), "91");
    await send("body", [text, bad]);
    await tab.locator("output.error").waitFor();
    assert.equal(await output.textContent(), failed);
    await send("body", [text]);
    await output.filter({ hasText: "Unsupported file" }).waitFor();
    assert.equal(await output.textContent(), "Unsupported file. Choose a .fig document. \u2068notes.txt\u2069");
    assert.equal(await tabs.count(), 4);
    // Drops during a failing save open, and still say that the save failed.
    for (const file of [good("fifth.fig"), text]) {
      await tabs.first().click();
      await tab.locator('[data-revision="2"][aria-busy="false"]').waitFor();
      await abortNextCopy(tab);
      await tab.evaluate(({ name, data }) => {
        const host = document.querySelector("[data-page]");
        new MutationObserver((_, observer) => {
          if (host.getAttribute("aria-busy") !== "true") return;
          observer.disconnect();
          const transfer = new DataTransfer();
          transfer.items.add(new File([Uint8Array.from(atob(data), c => c.charCodeAt(0))], name));
          document.body.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: transfer }));
          window.droppedDuringSave = name;
        }).observe(host, { attributeFilter: ["aria-busy"] });
      }, { name: file.name, data: file.data.toString("base64") });
      await byId("save").click();
      await tab.waitForFunction(name => window.droppedDuringSave === name, file.name);
      await output.filter({ hasText: "Write cancelled" }).waitFor();
      if (file === text) await output.filter({ hasText: "notes.txt" }).waitFor();
      else await tabs.nth(4).waitFor();
      await tab.locator('[data-page][aria-busy="false"]').waitFor();
      assert.match(await output.textContent(), file === text
        ? /Write cancelled Unsupported file\. Choose a \.fig document\. \u2068notes\.txt\u2069$/ : /Write cancelled$/);
    }
    if (engine === "chromium") {
      const client = await context.newCDPSession(tab);
      const drag = async (path, x, y) => {
        for (const type of ["dragEnter", "dragOver", "drop"])
          await client.send("Input.dispatchDragEvent", { type, x, y, data: { items: [], files: [path], dragOperationsMask: 1 } });
      };
      await drag(fixture, 600, 400);
      await tabs.nth(5).waitFor();
      await tab.locator('[data-revision="0"][aria-busy="false"]').waitFor();
      await tabs.first().click();
      await byId("close").click();
      await byId("unsaved").waitFor();
      await drag(fixture, 20, 760);
      await settledDrop(tab);
      assert.equal(await tabs.count(), 6);
      assert(await byId("close-cancel").evaluate(el => el.matches(":focus")));
      await byId("close-cancel").click();
    }
    assert.equal(tab.url(), origin + "/");
  } finally {
    await context.close();
  }
}

// Long enough for a navigation or a new tab to start.
const settledDrop = tab => tab.waitForTimeout(600);

async function fileShortcuts(browser, engine) {
  for (const [platform, mod, other] of [["MacIntel", "Meta", "Control"], ["Linux x86_64", "Control", "Meta"]]) {
    // WebKit can only store a copy in a real profile.
    const context = await browser.browserType().launchPersistentContext("", { locale: "en", viewport: { width: 1200, height: 780 } });
    const tab = context.pages()[0] ?? await context.newPage();
    const byId = id => tab.getByTestId(id);
    const tabs = byId(/^tab-/);
    const press = key => tab.keyboard.press(mod + "+" + key);
    const settle = () => tab.waitForTimeout(250);
    const front = () => tab.evaluate(() => {
      const buttons = [...document.querySelectorAll('[data-testid="home"],[data-testid^="tab-"]')];
      return buttons.findIndex(button => button.getAttribute("aria-pressed") === "true");
    });
    const reaches = async (key, index) => {
      await tab.keyboard.press(key);
      for (let i = 0; i < 40 && await front() !== index; i++) await tab.waitForTimeout(50);
      assert.equal(await front(), index, `${engine} ${platform} ${key}`);
    };
    tab.setDefaultTimeout(7000);
    try {
      await tab.route("**/*", localOnly);
      tab.on("pageerror", error => errors.push(error.message));
      await tab.addInitScript(platform => {
        Object.defineProperty(navigator, "platform", { get: () => platform });
        window.addEventListener("keydown", event => { window.lastKey = event; });
      }, platform);
      const claimed = () => tab.evaluate(() => window.lastKey.defaultPrevented);
      await tab.goto(origin);
      await byId("welcome-skip").waitFor();
      // A dialog keeps every command except the browser's own Save away.
      await press("n");
      await press("s");
      assert(await claimed());
      await settle();
      assert.equal(await tabs.count(), 0);
      await byId("welcome-skip").click();
      await tab.locator('[data-testid="file-search"]:focus').waitFor();
      // Nothing to save on Home, and the other platform's key does nothing.
      await press("s");
      assert(await claimed());
      await tab.keyboard.press(other + "+n");
      await settle();
      assert.equal(await tabs.count(), 0);
      await press(",");
      await byId("settings").waitFor();
      await tab.keyboard.press("Escape");
      await tab.locator('[data-testid="file-search"]:focus').waitFor();
      await press("n");
      await tab.locator('[data-revision="0"][aria-busy="false"]').waitFor();
      await byId("insert").click();
      await tab.locator('[data-revision="1"][aria-busy="false"]').waitFor();
      // Save writes a coordinate that is still being typed.
      const x = tab.getByLabel("X", { exact: true });
      await x.fill("91");
      await press("s");
      await tab.locator('[data-revision="2"][data-saved="2"][aria-busy="false"]').waitFor();
      assert.equal(await x.inputValue(), "91");
      await tab.locator("canvas:focus").waitFor();
      // Russian and Arabic layouts type other letters on the same keys.
      const typed = (key, code, repeat = false) => tab.evaluate(({ key, code, repeat, meta }) => {
        const event = new KeyboardEvent("keydown", { key, code, repeat, metaKey: meta, ctrlKey: !meta,
          bubbles: true, cancelable: true, composed: true });
        document.activeElement.dispatchEvent(event);
        return event.defaultPrevented;
      }, { key, code, repeat, meta: mod === "Meta" });
      await x.fill("92");
      assert(await typed("ы", "KeyS"));
      await tab.locator('[data-revision="3"][data-saved="3"][aria-busy="false"]').waitFor();
      assert(await typed("б", "Comma"));
      await byId("settings").waitFor();
      assert(await typed("س", "KeyS"));
      assert(!await typed("т", "KeyN"));
      await tab.keyboard.press("Escape");
      await byId("settings").waitFor({ state: "hidden" });
      assert(await typed("т", "KeyN", true));
      // Accented Latin letters are not W.
      assert(!await typed("é", "KeyW"));
      await settle();
      assert.equal(await tabs.count(), 1);
      // A held key opens one tab, and an open menu closes.
      await byId("file-menu").click();
      await byId("file-new-tab").waitFor();
      assert.equal(await byId("file-new-tab").innerText().then(text => text.replace(/\s+/g, " ").trim()), "New tab");
      await tab.keyboard.down(mod);
      await tab.keyboard.down("t");
      await tab.keyboard.down("t");
      await tab.keyboard.up("t");
      await tab.keyboard.up(mod);
      await tab.locator('[data-testid="file-search"]:focus').waitFor();
      await settle();
      assert.equal(await tabs.count(), 2);
      assert(!await byId("file-new-tab").isVisible());
      // Home counts as a tab, and both directions wrap.
      for (const index of [0, 1, 2]) await reaches("Control+Tab", index);
      for (const index of [1, 0, 2]) await reaches("Control+Shift+Tab", index);
      await press("w");
      await tab.locator('[data-revision="3"][aria-busy="false"]').waitFor();
      assert.equal(await tabs.count(), 1);
      const chosen = tab.waitForEvent("filechooser");
      await press("o");
      await (await chosen).setFiles({ name: "opened.fig", mimeType: "application/octet-stream", buffer: await readFile(fixture) });
      await tab.locator('[data-nodes="2369"][aria-busy="false"]').waitFor();
      await byId("insert").click();
      await tab.locator('[data-revision="1"][aria-busy="false"]').waitFor();
      await press(",");
      await byId("settings").waitFor();
      await tab.keyboard.press("Escape");
      await byId("settings").waitFor({ state: "hidden" });
      await press("w");
      await byId("unsaved").waitFor();
      await press("w");
      await press("n");
      await tab.keyboard.press("Control+Tab");
      await settle();
      assert.equal(await tabs.count(), 2);
      assert(await byId("unsaved").isVisible());
      await byId("close-discard").click();
      await tab.locator('[data-revision="3"][aria-busy="false"]').waitFor();
      assert.equal(await tabs.count(), 1);
    } catch (error) {
      throw new Error(`${platform}: ${error.message}`, { cause: error });
    } finally {
      await context.close();
    }
  }
}

async function launchHistory(browser, engine) {
  const tab = await browser.newPage({ locale: "en" });
  const byId = id => tab.getByTestId(id);
  const tabs = byId(/^tab-/);
  const length = () => tab.evaluate(() => history.length);
  tab.setDefaultTimeout(7000);
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", error => errors.push(error.message));
    await tab.goto(origin);
    await byId("welcome-skip").click();
    const initial = await length();
    await byId("home-new-design").click();
    await tab.locator("canvas:focus").waitFor();
    const id = (await tabs.first().getAttribute("id")).slice(4);
    await byId("close").click();
    await byId("home-new-design").waitFor();
    assert.equal(await length(), initial);
    const stale = origin + "/?tab=" + encodeURIComponent(id) + "#closed";
    await tab.goto(stale);
    await byId("file-search").waitFor();
    assert.equal(await tabs.count(), 0);
    const demo = origin + "/demo/?tab=" + encodeURIComponent(id) + "#closed";
    await tab.goto(demo);
    await byId("tour-next").waitFor();
    const launched = await length();
    await byId("tour-next").click();
    await byId("document").filter({ hasText: "2 · Slots" }).waitFor();
    await byId("home").click();
    await byId("tabbar-new").click();
    await byId("home-new-design").click();
    await tab.locator("canvas:focus").waitFor();
    assert.equal(await length(), launched);
    assert.equal(tab.url(), demo);
    await reloadApp(tab);
    await byId("tour-next").waitFor();
    assert.equal(await tabs.count(), 1);
    assert.notEqual(await tabs.first().getAttribute("id"), "tab-" + id);
    await tab.goBack();
    await byId("file-search").waitFor();
    assert.equal(tab.url(), stale);
    assert.equal(await tabs.count(), 0);
    await tab.goForward();
    await byId("tour-next").waitFor();
    assert.equal(tab.url(), demo);
    assert.equal(await tabs.count(), 1);
  } finally {
    await tab.close();
  }
}

async function closedDocuments(browser, engine, heavy = false) {
  const tab = await browser.newPage({ locale: "en", viewport: { width: 1280, height: 780 } });
  const byId = id => tab.getByTestId(id);
  const ready = n => tab.locator(`[data-revision="${n}"][aria-busy="false"]`).waitFor();
  const counts = () => tab.evaluate(() => window.resources());
  async function open(path = fixture) {
    const pending = tab.waitForEvent("filechooser");
    await byId("open").click();
    await (await pending).setFiles(path);
  }
  tab.setDefaultTimeout(heavy ? 120000 : 10000);
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", error => errors.push(error.message));
    await tab.goto(origin);
    await byId("welcome-skip").click();
    await tab.evaluate(() => {
      const workers = new Set(), bitmaps = new Set();
      const retired = [];
      window.retainedWorkers = () => retired.filter(ref => ref.deref()).length;
      window.resources = () => [workers.size, bitmaps.size];
      window.Worker = class extends window.Worker {
        constructor(...args) {
          const start = performance.now();
          super(...args);
          workers.add(this);
          if (window.measureOpen) {
            const board = document.querySelector("[data-revision]");
            let reply;
            this.addEventListener("message", () => { reply = performance.now(); }, { once: true });
            const observer = new MutationObserver(() => {
              if (board.dataset.revision !== "0" || board.getAttribute("aria-busy") !== "false") return;
              observer.disconnect();
              const ready = performance.now();
              window.openSample = { replyMs: reply - start, readyMs: ready - start };
            });
            observer.observe(board, { attributes: true, attributeFilter: ["aria-busy", "data-revision"] });
          }
          if (window.failDecode) this.addEventListener("message", ({ data }) => {
            data.result.images.push({ id: "corrupt", data: new Uint8Array([0]) });
          }, { once: true });
        }
        terminate() {
          super.terminate();
          workers.delete(this);
          retired.push(new WeakRef(this));
        }
      };
      const create = window.createImageBitmap.bind(window);
      window.createImageBitmap = async (...args) => {
        const bitmap = await create(...args);
        bitmaps.add(bitmap);
        return bitmap;
      };
      const close = ImageBitmap.prototype.close;
      ImageBitmap.prototype.close = function () {
        close.call(this);
        bitmaps.delete(this);
      };
    });
    await byId("home-new-design").click();
    await ready(0);
    await byId("insert").click();
    await ready(1);
    assert.deepEqual(await counts(), [1, 1]);
    for (let i = 0; i < 3; i++) {
      await open();
      await ready(0);
      assert.deepEqual(await counts(), [2, 2]);
      await byId("close").click();
      await ready(1);
      assert.deepEqual(await counts(), [1, 1]);
    }
    // Alternate the two navigation scenes while the dirty design stays
    // live. Measure explicit resource ownership independently of GC.
    const scenes = heavy ? ["material3", "nuxtui"] : [500, 2000];
    const prefix = capture + "/" + engine + (heavy ? "-covers" : "");
    const cycles = [];
    for (let cycle = 1; cycle <= 20; cycle++) {
      const scene = scenes[(cycle - 1) % scenes.length];
      const ids = scene === "material3" ? "55870:2704" : "3740:114479,3724:67";
      const expected = heavy ? ids.split(",").length : scene / 10;
      await tab.evaluate(() => { window.measureOpen = true; window.openSample = null; });
      await open(heavy ? resolve(source, "tests/fixtures/" + scene + ".fig")
        : capture + "/geometry.fig." + scene + ".fig");
      await ready(0);
      const opened = await counts();
      const cards = await tab.locator('[data-revision="0"][aria-busy="false"]').getAttribute("data-children");
      if (heavy) assert.equal(cards, ids, engine + " " + scene);
      assert.equal(cards.split(",").length, expected, engine + " card count");
      assert.deepEqual(opened, [2, 1 + expected], engine + " cycle " + cycle);
      // Split each size once, before the repeated unsplit opens.
      if (cycle <= 2) {
        const panes = tab.locator("canvas[tabindex]:visible");
        await byId("view-menu").click();
        await byId("split-right").click();
        await panes.nth(1).waitFor();
        await ready(0);
        assert.deepEqual(await counts(), opened, engine + " split must share the worker and bitmaps");
        await tab.locator(".close-pane:visible").first().click();
        await panes.nth(1).waitFor({ state: "hidden" });
        await ready(0);
        assert.equal(await panes.count(), 1);
        assert.deepEqual(await counts(), opened, engine + " remaining pane still owns the document");
      }
      await byId("close").click();
      await ready(1);
      const closed = await counts();
      const sample = await tab.evaluate(() => { window.measureOpen = false; return window.openSample; });
      assert(sample && Number.isFinite(sample.readyMs) && sample.replyMs >= 0 && sample.readyMs >= sample.replyMs);
      assert.deepEqual(closed, [1, 1], engine + " retained resources after cycle " + cycle);
      cycles.push({ cycle, ...(heavy ? { fixture: scene } : { leaves: scene }), opened, closed, ...sample });
    }
    await writeFile(prefix + "-resources.json", JSON.stringify(cycles, null, 2));
    const summary = scenes.map(scene => {
      // Each open uses a fresh worker in the same browser page. Separate
      // the first open per size and retain all nine subsequent samples.
      const [first, ...warm] = cycles.filter(c => (c.fixture ?? c.leaves) === scene);
      const ranks = key => {
        const times = warm.map(item => item[key]).sort((a, b) => a - b);
        const at = fraction => times[Math.ceil(fraction * times.length) - 1];
        return { p50: at(0.5), p95: at(0.95), p99: at(0.99), worst: times.at(-1) };
      };
      return { ...(heavy ? { fixture: scene } : { leaves: scene }), first, samples: warm.length, replyMs: ranks("replyMs"), readyMs: ranks("readyMs") };
    });
    await writeFile(prefix + "-open.json", JSON.stringify(summary, null, 2));
    await tab.evaluate(() => { window.failDecode = true; });
    await open();
    await tab.getByText(/Could not open FIG/).first().waitFor();
    await ready(1);
    assert.deepEqual(await counts(), [1, 1], engine + " partial decode");
    await byId("undo").click();
    await ready(2);
    await byId("close").click();
    await byId("home-new-design").waitFor();
    assert.deepEqual(await counts(), [0, 0]);
    if (engine === "chromium") {
      const cdp = await tab.context().newCDPSession(tab);
      try {
        for (let pass = 0; pass < 5; pass++) {
          await cdp.send("HeapProfiler.collectGarbage");
          if (!await tab.evaluate(() => window.retainedWorkers())) break;
        }
        assert.equal(await tab.evaluate(() => window.retainedWorkers()), 0);
      } finally {
        await cdp.detach();
      }
    }
  } finally {
    await tab.close();
  }
}

async function tabOverflow(browser, engine) {
  for (const locale of ["en", "ar"]) {
    const tab = await browser.newPage({ locale, reducedMotion: "reduce", viewport: { width: 990, height: 780 } });
    const byId = id => tab.getByTestId(id);
    const tabs = byId(/^tab-/), arrow = byId("tabbar-scroll");
    const position = () => tab.locator("#workspace-tabs").evaluate(strip => {
      const parent = strip.parentElement;
      return [parent.scrollLeft, parent.scrollWidth - parent.clientWidth, getComputedStyle(parent).direction];
    });
    tab.setDefaultTimeout(5000);
    try {
      await tab.route("**/*", localOnly);
      tab.on("pageerror", e => errors.push(e.message));
      await tab.goto(origin);
      await byId("welcome-skip").click();
      await byId("home-new-design").click();
      await tab.locator("canvas:focus").waitFor();
      assert.equal(await arrow.count(), 0);
      for (let i = 0; i < 8; i++) await byId("tabbar-new").click();
      await arrow.waitFor();
      const rtl = locale === "ar";
      const [end, extent] = await position();
      assert(extent > 0 && Math.abs(end - (rtl ? 0 : extent)) <= 2);
      await arrow.filter({ hasText: rtl ? "›" : "‹" }).waitFor();
      await arrow.click();
      await arrow.filter({ hasText: rtl ? "‹" : "›" }).waitFor();
      const [back, max] = await position();
      assert(Math.abs(back - (rtl ? max : 0)) <= 2);
      await tabs.first().hover();
      await byId("tabbar-preview").waitFor();
      await tab.locator("#workspace-tabs").evaluate(strip => {
        const row = strip.parentElement;
        row.scrollLeft = row.scrollWidth / 2 - row.clientWidth / 2;
      });
      await byId("tabbar-preview").waitFor({ state: "detached" });
      await tabs.last().hover();
      await byId("home").press(locale === "ar" ? "ArrowLeft" : "ArrowRight");
      await byId("tabbar-preview").waitFor();
      assert(await tabs.first().evaluate(el => el.matches(":focus")));
      await tab.waitForTimeout(100);
      const [start, range] = await position();
      assert(Math.abs(start - (rtl ? range : 0)) <= 2);
      await arrow.filter({ hasText: rtl ? "‹" : "›" }).waitFor();
      assert.equal(await byId("tabbar-preview").count(), 1);
      await arrow.hover();
      await byId("tabbar-preview").waitFor({ state: "detached" });
      await arrow.click();
      await tab.waitForTimeout(100);
      const [next] = await position();
      assert(rtl ? next < start && next > 0 : next > start && next < range);
      await byId("toolbar").screenshot({ path: capture + "/" + engine + "-tabs-overflow-" + locale + ".png" });
      await tab.setViewportSize({ width: 3000, height: 780 });
      await arrow.waitFor({ state: "detached" });
    } finally {
      await tab.close();
    }
  }
}

async function tabPreview(browser, engine) {
  const tab = await browser.newPage({ locale: "en", viewport: { width: 1540, height: 780 } });
  const byId = id => tab.getByTestId(id);
  const tabs = byId(/^tab-/), card = byId("tabbar-preview");
  tab.setDefaultTimeout(5000);
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", e => errors.push(e.message));
    await tab.goto(origin);
    await byId("welcome-skip").click();
    await byId("home-new-design").click();
    await tab.locator("canvas:focus").waitFor();
    await byId("insert").click();
    await tab.locator('[data-revision="1"][aria-busy="false"]').waitFor();
    await byId("tabbar-new").click();
    await byId("home-new-design").click();
    await tab.locator("canvas:focus").waitFor();
    // Hovering either tab must not scroll the strip. Scroll dismisses the card.
    assert.equal(await byId("tabbar-scroll").count(), 0);
    await tabs.first().hover();
    assert.equal(await card.count(), 0);
    await card.waitFor();
    assert.equal(await card.locator("bdi").textContent(), "Untitled.fig");
    assert(await card.locator("img").evaluate(async image => {
      await image.decode();
      const c = document.createElement("canvas").getContext("2d");
      if (image.naturalWidth !== 800 || image.naturalHeight !== 450) return false;
      c.drawImage(image, -400, -225);
      const [r, g, b, a] = c.getImageData(0, 0, 1, 1).data;
      return Math.abs(r - 64) <= 1 && Math.abs(g - 128) <= 1 && Math.abs(b - 191) <= 1 && a === 255;
    }));
    assert.match(await card.locator("small").textContent(), /^Edited /);
    assert.equal(await tabs.first().getAttribute("aria-description"), await card.locator("small").textContent());
    await tab.screenshot({ path: capture + "/" + engine + "-preview.png" });
    const first = await tabs.first().evaluate(el => el.closest('[id^="workspace-tab-"]').getBoundingClientRect().right);
    const last = await tabs.last().boundingBox();
    await tab.mouse.move(first + 2, last.y + last.height / 2);
    await tabs.last().hover();
    assert.equal(await card.count(), 1);
    assert.equal(await card.locator("img").count(), 0);
    assert.equal(await card.locator("small").textContent(), "");
    assert.equal(await tabs.first().getAttribute("aria-description"), null);
    assert.equal(await card.locator("bdi").textContent(), "Untitled 2.fig");
    await byId("tabbar-new").hover();
    assert.equal(await card.count(), 0);
    await tabs.first().hover();
    assert.equal(await card.count(), 0);
    await card.waitFor();
    await tab.mouse.down();
    assert.equal(await card.count(), 0);
    await tab.mouse.up();
    await byId("tabbar-new").hover();
    await byId("home").press("ArrowRight");
    assert(await tabs.first().evaluate(el => el.matches(":focus")));
    await card.waitFor();
    assert.equal(await card.locator("bdi").textContent(), "Untitled.fig");
    await tab.keyboard.press("Escape");
    assert.equal(await card.count(), 0);
    await byId("tabbar-new").click();
    await tabs.last().hover();
    await tab.waitForTimeout(350);
    assert.equal(await card.count(), 0);
  } finally {
    await tab.close();
  }
}

async function middleClose(browser, engine) {
  const profile = await browser.browserType().launchPersistentContext("", { locale: "en", viewport: { width: 1100, height: 780 } });
  const tab = await profile.newPage();
  const byId = id => tab.getByTestId(id);
  const tabs = byId(/^tab-/);
  const middle = { button: "middle" };
  tab.setDefaultTimeout(5000);
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", e => errors.push(e.message));
    await tab.goto(origin);
    await byId("welcome-skip").click();
    await byId("home-new-design").click();
    await tab.locator("canvas:focus").waitFor();
    await byId("tabbar-new").click();
    await byId("file-search").fill("pending");
    await byId("home").click(middle);
    assert.equal(await tabs.count(), 2);
    await tabs.first().click({ button: "right" });
    assert.equal(await tabs.count(), 2);
    await byId("file-search").focus();
    await tabs.first().click(middle);
    assert.equal(await tabs.count(), 1);
    await tab.keyboard.type("s");
    assert.equal(await byId("file-search").inputValue(), "pendings");
    await byId("home-new-design").click();
    await tab.locator("canvas:focus").waitFor();
    await byId("insert").click();
    await tab.locator('[data-revision="1"][aria-busy="false"]').waitFor();
    await tab.locator("canvas[tabindex]").focus();
    await tabs.first().click(middle);
    await byId("close-cancel").click();
    await tab.locator("canvas:focus").waitFor();
    await tab.locator('input[type="number"]').first().fill("77");
    await tabs.first().click(middle);
    await byId("close-cancel").click();
    await tab.locator('[data-revision="2"][aria-busy="false"]').waitFor();
    assert(await tabs.first().evaluate(el => el.matches(":focus")));
    assert.equal(await tabs.count(), 1);
    await byId("tabbar-new").click();
    await byId("file-search").fill("draft");
    await tabs.first().click(middle);
    await byId("close-cancel").click();
    assert(await byId("file-search").evaluate(el => el.matches(":focus")));
    await tab.keyboard.type("s");
    assert.equal(await byId("file-search").inputValue(), "drafts", engine + " search after Cancel");
    await byId("file-search").evaluate(input => input.setSelectionRange(1, 4, "backward"));
    await tabs.first().click(middle);
    await tab.keyboard.press("Escape");
    await tab.keyboard.type("x");
    assert.equal(await byId("file-search").inputValue(), "dxts", engine + " selection after Escape");
    await tabs.first().click(middle);
    await byId("close-discard").click();
    await tab.keyboard.type("y");
    assert.equal(await byId("file-search").inputValue(), "dxyts");
    assert.equal(await tabs.count(), 1);
    await tabs.first().click(middle);
    await byId("home-new-design").waitFor();
    assert.equal(await tabs.count(), 0);
    assert.equal(await byId("home").getAttribute("aria-pressed"), "true");
    await byId("home-new-design").click();
    await tab.locator("canvas:focus").waitFor();
    await byId("tabbar-new").click();
    await byId("home-new-design").click();
    await tab.locator("canvas:focus").waitFor();
    await byId("insert").click();
    await tab.locator('[data-revision="1"][aria-busy="false"]').waitFor();
    await tab.locator("canvas[tabindex]").focus();
    await tabs.first().click(middle);
    await tab.keyboard.press("Meta+z");
    await tab.locator('[data-revision="2"][aria-busy="false"]').waitFor();
    assert.equal(await tabs.count(), 1);
    await byId("insert").click();
    await tab.locator('[data-revision="3"][aria-busy="false"]').waitFor();
    await byId("tabbar-new").click();
    await byId("file-search").fill("copy");
    await tabs.first().click(middle);
    await byId("close-save").click();
    await byId(/^dismiss-/).waitFor({ state: "detached" });
    await tab.keyboard.type("!");
    assert.equal(await byId("file-search").inputValue(), "copy!");
    await byId("tabbar-new").click();
    await byId(/^dismiss-/).focus();
    await tabs.first().click(middle);
    assert(await tabs.last().evaluate(el => el.matches(":focus")));
  } finally {
    await profile.close();
  }
}

async function inactiveDirty(browser, engine) {
  const profile = await browser.browserType().launchPersistentContext("", { locale: "en", viewport: { width: 1240, height: 800 } });
  const tab = await profile.newPage();
  tab.setDefaultTimeout(6000);
  const byId = id => tab.getByTestId(id);
  const tabs = byId(/^tab-/), dismiss = byId(/^dismiss-/);
  const ready = n => tab.locator(`[data-revision="${n}"][aria-busy="false"]`).waitFor();
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", e => errors.push(e.message));
    await tab.goto(origin);
    await byId("welcome-skip").click();
    for (let i = 1; i <= 2; i++) {
      if (i === 2) await byId("tabbar-new").click();
      await byId("home-new-design").click();
      await ready(0);
      for (let n = 1; n <= i; n++) {
        await byId("insert").click();
        await ready(n);
      }
    }
    const selected = await tabs.last().getAttribute("data-testid");
    const prompt = async () => {
      await dismiss.click();
      await byId("unsaved").waitFor();
      assert.match(await byId("unsaved").textContent(), /Untitled\.fig/);
      assert.equal(await byId(selected).getAttribute("aria-pressed"), "true");
    };
    await prompt();
    await byId("close-cancel").click();
    assert.equal(await tabs.count(), 2);
    await prompt();
    await abortNextCopy(tab);
    await byId("close-save").click();
    await tab.getByText(/Write cancelled/).waitFor();
    await ready(2);
    assert.equal(await tabs.count(), 2);
    await prompt();
    await byId("close-save").click();
    await dismiss.waitFor({ state: "detached" });
    await ready(2);
    assert.equal(await byId(selected).getAttribute("aria-pressed"), "true");
    assert.equal(await tab.locator("[data-dirty]").getAttribute("data-dirty"), "true");
    await byId("home").click();
    await byId("recent-1").click();
    await ready(0);
    assert.equal(await tab.locator("[data-page]").getAttribute("data-nodes"), "3");
    await dismiss.click();
    await byId("close-discard").click();
    await dismiss.waitFor({ state: "detached" });
    assert.equal(await tabs.count(), 1);
    assert.match(await byId("document").textContent(), /Untitled copy\.fig/);
  } finally {
    await profile.close();
  }
}

async function inactiveTabs(browser, engine) {
  const tab = await browser.newPage({ locale: "en", viewport: { width: 1100, height: 780 } });
  const byId = id => tab.getByTestId(id);
  const tabs = byId(/^tab-/), dismiss = byId(/^dismiss-/);
  tab.setDefaultTimeout(5000);
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", e => errors.push(e.message));
    await tab.goto(origin);
    await byId("welcome-skip").click();
    await byId("home-new-design").click();
    await tab.locator("canvas:focus").waitFor();
    await byId("tabbar-new").click();
    await byId("tabbar-new").click();
    await byId("file-search").fill("preserve");
    await dismiss.first().waitFor();
    assert.equal(await dismiss.count(), 2);
    const selected = await tabs.last().getAttribute("data-testid");
    await dismiss.first().click();
    await tab.locator('[aria-pressed="true"][data-testid^="tab-"]:focus').waitFor();
    assert.equal(await tabs.count(), 2);
    assert.equal(await byId(selected).getAttribute("aria-pressed"), "true");
    assert.equal(await byId("file-search").inputValue(), "preserve");
    await dismiss.press("Enter");
    await dismiss.waitFor({ state: "hidden" });
    assert.equal(await byId(selected).getAttribute("aria-pressed"), "true");
    assert.equal(await byId("file-search").inputValue(), "preserve");
    await byId("home-new-design").click();
    await tab.locator("canvas:focus").waitFor();
    await byId("insert").click();
    await tab.locator('[data-revision="1"][aria-busy="false"]').waitFor();
    await byId("tabbar-new").click();
    assert.equal(await dismiss.count(), 1);
    await tabs.first().click();
    await tab.locator("canvas:focus").waitFor();
    await dismiss.click();
    assert.equal(await tabs.count(), 1);
    assert.equal(await tab.locator("[data-page]").getAttribute("data-dirty"), "true");
    await byId("close").click();
    await byId("unsaved").waitFor();
  } finally {
    await tab.close();
  }
}

async function tabKeys(browser, engine) {
  for (const [locale, mirrored] of [["en", false], ["ar", true], ["ar", false]]) {
    const tab = await browser.newPage({ locale, viewport: { width: 1100, height: 780 } });
    const byId = id => tab.getByTestId(id);
    const home = byId("home"), tabs = byId(/^tab-/);
    const next = mirrored ? "ArrowLeft" : "ArrowRight";
    const previous = mirrored ? "ArrowRight" : "ArrowLeft";
    const selected = async target => {
      await tab.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      assert(await target.evaluate(el => el.matches(':focus[aria-pressed="true"]')), engine + " " + locale);
    };
    try {
      await tab.route("**/*", localOnly);
      tab.on("pageerror", error => errors.push(error.message));
      await tab.goto(origin);
      await byId("welcome-skip").click();
      if (locale === "ar" && !mirrored) {
        await byId("settings-open").click();
        await byId("settings-mirror-interface").click();
        await byId("app-settings-done").click();
      }
      await byId("home-new-design").click();
      await tab.locator('[data-revision="0"][aria-busy="false"]').waitFor();
      await byId("insert").click();
      await tab.locator('[data-revision="1"][aria-busy="false"]').waitFor();
      await byId("tabbar-new").click();
      const search = byId("file-search");
      const draft = mirrored ? "اختبار" : "design";
      await search.fill(draft);
      await search.press(previous);
      assert.equal(await search.evaluate(el => el.selectionStart), draft.length - 1);
      await tabs.last().focus();
      await tab.keyboard.press(previous);
      await selected(tabs.first());
      assert.equal(await tab.locator("[data-page]").getAttribute("data-dirty"), "true");
      await tab.keyboard.press(previous);
      await selected(home);
      await tab.keyboard.press(previous);
      await selected(tabs.last());
      assert.equal(await search.inputValue(), draft);
      await tab.keyboard.press(next);
      await selected(home);
      await tab.keyboard.press("Shift+" + next);
      await selected(home);
      await tab.keyboard.press(next);
      await selected(tabs.first());
      await byId("toolbar").screenshot({ path: capture + "/" + engine + "-keys-" + locale + "-" + mirrored + ".png" });
      await tab.setViewportSize({ width: 710, height: 780 });
      for (let i = 0; i < 7; i++) await byId("tabbar-new").click();
      await home.focus();
      for (const key of ["End", "Home", "PageDown", "PageUp"]) {
        await tab.keyboard.press(key);
        if (key === "Home" || key === "PageUp") await selected(home);
        else {
          await selected(tabs.last());
          await checkSelectedTab(tab, engine);
        }
      }
    } finally {
      await tab.close();
    }
  }
}

async function clearSearch(browser, engine) {
  for (const locale of ["en", "ar"]) {
    const tab = await browser.newPage({ locale, viewport: { width: 880, height: 780 } });
    const byId = id => tab.getByTestId(id);
    const search = byId("file-search"), clear = byId("clear-search");
    try {
      await tab.route("**/*", localOnly);
      tab.on("pageerror", error => errors.push(error.message));
      await tab.goto(origin);
      await byId("welcome-skip").click();
      for (const picker of [false, true]) {
        if (picker) await byId("tabbar-new").click();
        for (const key of [null, "Enter", "Space"]) {
          await search.fill(locale === "ar" ? "اختبار" : "test");
          if (key) await clear.press(key);
          else await clear.click();
          await clear.waitFor({ state: "hidden" });
          assert.equal(await search.inputValue(), "");
          assert(await search.evaluate(el => el.matches(":focus")), [engine, locale, picker, key].join(" "));
          await tab.keyboard.type(picker ? "42" : "18");
          assert.equal(await search.inputValue(), picker ? "42" : "18");
        }
      }
      await byId("home").click();
      assert.equal(await search.inputValue(), "18");
      await byId(/^tab-/).click();
      assert.equal(await search.inputValue(), "42");
    } finally {
      await tab.close();
    }
  }
}

async function settingsOpener(browser, engine) {
  const tab = await browser.newPage({ locale: "ar", viewport: { width: 900, height: 760 } });
  const byId = id => tab.getByTestId(id);
  const settings = byId("settings-open"), search = byId("file-search");
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", error => errors.push(error.message));
    await tab.goto(origin);
    await byId("welcome-skip").click();
    for (const picker of [false, true]) {
      if (picker) await byId("tabbar-new").click();
      await search.fill("draft");
      await byId("clear-search").click();
      await settings.click();
      await byId("settings-language").selectOption(picker ? "ar" : "en");
      await byId("app-settings-done").click();
      await tab.locator('[data-testid="settings-open"]:focus').waitFor();
      await search.fill("draft");
      const openers = ["pointer", "keyboard", "home", "file-search"];
      if (picker) openers.push("picker");
      for (const opener of openers) {
        for (const cancel of [true, false]) {
          let expected = settings;
          if (opener === "pointer") await settings.click();
          else if (opener === "keyboard") await settings.press("Enter");
          else {
            expected = opener === "picker" ? byId(/^tab-/) : byId(opener);
            await expected.focus();
            await settings.evaluate(el => el.click());
          }
          await byId("custom-limit").fill(picker ? "39" : "37");
          if (cancel) await tab.keyboard.press("Escape");
          else await byId("app-settings-done").click();
          await byId("settings").waitFor({ state: "hidden" });
          await tab.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
          assert(await expected.evaluate(el => el.matches(":focus")), [engine, picker, opener, cancel].join(" "));
          assert.equal(await search.inputValue(), "draft");
        }
      }
    }
  } finally {
    await tab.close();
  }
}

async function resizeView(browser, engine) {
  const tab = await browser.newPage({ locale: "en", viewport: { width: 390, height: 720 } });
  const byId = id => tab.getByTestId(id);
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", error => errors.push(error.message));
    await tab.goto(origin);
    await byId("welcome-skip").click();
    await byId("home-new-design").click();
    await tab.locator('[data-revision="0"][aria-busy="false"]').waitFor();
    await byId("view-menu").press("Enter");
    await tab.locator('[data-testid="zoom-100"]:focus').waitFor();
    for (const width of [376, 320]) {
      await tab.setViewportSize({ width, height: 720 });
      await tab.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      assert(await byId("zoom-100").evaluate(el => el.matches(":focus") &&
        el.getBoundingClientRect().left >= -1 && el.getBoundingClientRect().right <= innerWidth + 1),
      engine + " View item at " + width);
    }
    await tab.keyboard.press("Escape");
    await tab.locator('[data-testid="view-menu"]:focus').waitFor();
    assert(await byId("view-menu").evaluate(el => el.getBoundingClientRect().left >= -1 &&
      el.getBoundingClientRect().right <= innerWidth + 1), engine + " View after Escape");
    // Leave history available after each step so the focused button stays enabled.
    for (const [revision, id] of ["insert", "insert", "insert", "undo", "undo", "redo"].entries()) {
      await byId(id).press("Enter");
      await tab.locator(`[data-revision="${revision + 1}"][aria-busy="false"]`).waitFor();
      assert(await byId(id).evaluate(el => el.matches(":focus") && el.getBoundingClientRect().left >= -1 &&
        el.getBoundingClientRect().right <= innerWidth + 1), engine + " activated " + id);
    }
    // The final Redo disables itself. Holding Enter must not trigger Undo.
    await tab.keyboard.down("Enter");
    await tab.locator('[data-revision="7"][aria-busy="false"]').waitFor();
    assert(await byId("undo").evaluate(el => el.matches(":focus")), engine + " after final Redo");
    await tab.keyboard.down("Enter");
    await tab.keyboard.up("Enter");
    assert.equal(await tab.locator("[data-revision]").getAttribute("aria-busy"), "false");
    for (const revision of [8, 9, 10]) {
      await tab.keyboard.press("Space");
      await tab.locator(`[data-revision="${revision}"][aria-busy="false"]`).waitFor();
    }
    assert(await byId("redo").evaluate(el => el.matches(":focus") && el.getBoundingClientRect().left >= -1 &&
      el.getBoundingClientRect().right <= innerWidth + 1), engine + " after final Undo");
    await tab.locator("canvas[tabindex]").press("Control+y");
    await tab.locator('[data-revision="11"][aria-busy="false"]').waitFor();
    await tab.keyboard.press("Control+z");
    await tab.locator('[data-revision="12"][aria-busy="false"]').waitFor();
    assert(await tab.locator("canvas[tabindex]").evaluate(el => el.matches(":focus")));
  } finally {
    await tab.close();
  }
}

async function retainFocus(browser, engine) {
  const profile = await browser.browserType().launchPersistentContext("", {
    locale: "fr", viewport: { width: 880, height: 820 },
  });
  const tab = profile.pages()[0];
  const byId = id => tab.getByTestId(id);
  async function visible(control, phase) {
    await tab.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    assert(await control.evaluate(el => {
      const rect = el.getBoundingClientRect();
      return el.matches(":focus") && rect.left >= -1 && rect.right <= innerWidth + 1 &&
        el.contains(document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2));
    }), engine + " " + phase);
  }
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", error => errors.push(error.message));
    await tab.goto(origin);
    await byId("welcome-skip").click();
    await byId("home-new-design").click();
    await tab.locator('[data-revision="0"][aria-busy="false"]').waitFor();
    await byId("insert").click();
    await tab.locator('[data-revision="1"][aria-busy="false"]').waitFor();
    const save = byId("save");
    await save.press("Enter");
    await tab.locator('[data-saved="1"][aria-busy="false"]').waitFor();
    await visible(save, "after saving");
    await tab.setViewportSize({ width: 710, height: 820 });
    await visible(save, "after shrinking");
    await byId("toolbar").screenshot({ path: capture + "/" + engine + "-saved-focus.png" });
    await tab.setViewportSize({ width: 1540, height: 820 });
    for (let i = 0; i < 2; i++) {
      await byId("tabbar-new").click();
      await byId("home-new-design").click();
      await tab.locator('[data-revision="0"][aria-busy="false"]').waitFor();
    }
    const first = byId(/^tab-/).first();
    await first.press("Control+k");
    await byId("palette-settings").click();
    await byId("app-settings-done").waitFor();
    await tab.setViewportSize({ width: 710, height: 820 });
    await tab.keyboard.press("Escape");
    await visible(first, "after Settings");
    assert.equal(await first.getAttribute("aria-pressed"), "false");
  } finally {
    await profile.close();
  }
}

async function compactPrompt(browser, engine) {
  const { paletteLabels } = await import("../../app/modules/workspace/web/locale.mjs");
  for (const [locale, labels] of Object.entries(paletteLabels)) {
    const [, name, long, , , , short] = labels.split("|");
    const tab = await browser.newPage({ locale, viewport: { width: 320, height: 640 } });
    const byId = id => tab.getByTestId(id);
    try {
      await tab.route("**/*", localOnly);
      tab.on("pageerror", error => errors.push(error.message));
      await tab.goto(origin);
      await byId("welcome-skip").click();
      await byId("home-new-design").click();
      await tab.locator('[data-revision="0"][aria-busy="false"]').waitFor();
      await tab.keyboard.press("Control+k");
      const field = byId("command-search");
      await field.waitFor();
      for (const width of [320, 520, 320]) {
        await tab.setViewportSize({ width, height: 640 });
        await tab.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        if (locale === "de" && width === 320) {
          await byId("palette").screenshot({ path: capture + "/" + engine + "-compact-de.png" });
        }
        assert.equal(await field.getAttribute("aria-label"), name);
        assert.equal(await field.getAttribute("placeholder"), width === 320 ? short : long);
        assert(await field.evaluate(el => {
          const ctx = document.createElement("canvas").getContext("2d");
          const css = getComputedStyle(el, "::placeholder");
          ctx.font = css.fontSize + " " + css.fontFamily;
          const style = getComputedStyle(el);
          return el.matches(":focus") && ctx.measureText(el.placeholder).width <=
            el.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
        }), [engine, locale, width].join(" "));
      }
      await field.fill(labels.split("|")[4]);
      await byId("palette-help-shortcuts").click();
      await byId("shortcuts-done").waitFor();
      const list = byId("shortcut-list");
      const chord = list.getByText("Cmd + Shift + Backslash", { exact: true });
      assert(await chord.evaluate(el => {
        const label = el.previousElementSibling.getBoundingClientRect(), key = el.getBoundingClientRect();
        return label.bottom <= key.top && key.width <= el.parentElement.clientWidth;
      }), engine + " stacked shortcut " + locale);
      assert(await list.evaluate(el => el.scrollWidth <= el.clientWidth));
      if (locale === "de" || locale === "ar")
        await byId("palette").screenshot({ path: capture + "/" + engine + "-guide-" + locale + ".png" });
      await tab.keyboard.press("Escape");
      await byId("palette").waitFor({ state: "hidden" });
    } finally {
      await tab.close();
    }
  }
}

async function saveFocus(browser, engine) {
  for (const locale of ["fr", "es", "it", "pt-BR", "de", "pl", "ru"]) {
    const tab = await browser.newPage({ locale, viewport: { width: 1024, height: 820 } });
    const byId = id => tab.getByTestId(id);
    const bar = byId("toolbar"), save = byId("save");
    try {
      await tab.route("**/*", localOnly);
      tab.on("pageerror", error => errors.push(error.message));
      await tab.goto(origin);
      await byId("welcome-skip").click();
      await byId("home-new-design").click();
      await tab.locator('[data-revision="0"][aria-busy="false"]').waitFor();
      for (const width of [1024, 880, 710]) {
        await tab.setViewportSize({ width, height: 820 });
        await byId("home").focus();
        await bar.evaluate(el => el.scrollLeft = 0);
        await byId("insert").press(engine === "webkit" ? "Alt+Tab" : "Tab");
        await tab.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        assert(await save.evaluate(el => {
          const r = el.getBoundingClientRect();
          return el.matches(":focus") && r.x >= -1 && r.right <= innerWidth + 1 &&
            el.contains(document.elementFromPoint(r.right - 4, r.y + r.height / 2));
        }), engine + " " + locale + " Save Copy at " + width);
        if (width === 1024 && locale === "de") await bar.screenshot({ path: capture + "/" + engine + "-save-de.png" });
      }
    } finally {
      await tab.close();
    }
  }
}

async function resizeCommands(browser, engine) {
  const tab = await browser.newPage({ locale: "ar", viewport: { width: 1540, height: 820 } });
  const byId = id => tab.getByTestId(id);
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", error => errors.push(error.message));
    await tab.goto(origin);
    await byId("welcome-skip").click();
    for (let i = 0; i < 3; i++) {
      if (i) await byId("tabbar-new").click();
      await byId("home-new-design").click();
      await tab.locator('[data-revision="0"][aria-busy="false"]').waitFor();
    }
    const commands = byId("commands");
    for (const [width, language, opener] of [
      [320, null, "view-menu"], [320, null, "commands"], [320, null, "selected"], [710], [320, "pl"],
      [710, null, "selected"], [320, null, "selected"], [710, null, "commands"], [710, null, "view-menu"],
      [710, null, "tabbar-new"], [710, null, "canvas"], [710], [320, "ar"],
    ]) {
      await tab.setViewportSize({ width: 1540, height: 820 });
      const active = byId(/^tab-/).last();
      const trigger = opener === "selected" ? active :
        opener === "canvas" ? tab.locator("canvas[tabindex]").first() : byId(opener ?? "commands");
      if (opener === "selected") await byId("home").press("End");
      if (opener) await trigger.press("Control+k");
      else await commands.click();
      await byId("command-search").waitFor();
      await tab.setViewportSize({ width, height: 820 });
      if (language) {
        await byId("palette-settings").click();
        await byId("settings-language").selectOption(language);
      }
      await tab.keyboard.press("Escape");
      await byId("palette").waitFor({ state: "hidden" });
      await tab.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      if (width === 320 && (opener === "view-menu" || opener === "commands")) {
        // A resize notification may arrive after the dialog has closed.
        await tab.setViewportSize({ width: 321, height: 820 });
        await tab.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        assert(await trigger.evaluate(el => el.matches(":focus") && el.getBoundingClientRect().left >= -1 &&
          el.getBoundingClientRect().right <= innerWidth + 1), engine + " resize focus " + opener);
        continue;
      }
      // A translated title may exceed the strip. Keep its visible portion selected.
      assert(await active.evaluate(el => {
        const rect = el.getBoundingClientRect(), strip = el.parentElement.parentElement.parentElement.getBoundingClientRect();
        const left = Math.max(0, strip.left), right = Math.min(innerWidth, strip.right);
        const visible = Math.min(right, rect.right) - Math.max(left, rect.left);
        return el.matches('[aria-pressed="true"]') && visible >= Math.min(rect.width, right - left) - 1 &&
          el.contains(document.elementFromPoint((left + right) / 2, rect.y + rect.height / 2));
      }), engine + " active tab at " + width);
      if (opener === "commands") await byId("toolbar").screenshot({ path: capture + "/" + engine + "-resize-pl.png" });
      assert(await trigger.evaluate(el => el.matches(":focus")), engine + " focus " + opener);
      if (opener === "canvas" || opener === "selected") continue;
      const button = await trigger.boundingBox();
      assert(button.x >= -1 && button.x + button.width <= width + 1, [engine, opener, width].join(" "));
    }
  } finally {
    await tab.close();
  }
}

async function mirrorToolbar(browser, engine) {
  const tab = await browser.newPage({ locale: "ar", viewport: { width: 320, height: 820 } });
  const byId = id => tab.getByTestId(id);
  const bar = byId("toolbar");
  const tabs = byId(/^tab-/);
  const x = async field => (await field.boundingBox()).x;
  const check = async mirrored => {
    assert.equal(await x(byId("home")) > await x(byId("open")), mirrored);
    assert.equal(await x(byId("tabbar-new")) > await x(byId("close")), mirrored);
    assert.equal(await x(tabs.first()) > await x(tabs.last()), mirrored);
    await checkSelectedTab(tab, engine);
  };
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", error => errors.push(error.message));
    await tab.goto(origin);
    await byId("welcome-skip").click();
    const checkHome = async () => {
      await tab.waitForFunction(() => {
        const home = document.querySelector('[data-testid="home"]').getBoundingClientRect();
        return home.left >= -1 && home.right <= innerWidth + 1;
      });
    };
    await checkHome();
    await reloadApp(tab);
    await byId("file-search").waitFor();
    await checkHome();
    for (const mirrored of [false, true]) {
      await byId("settings-open").click();
      await byId("settings-mirror-interface").click();
      await byId("app-settings-done").click();
      await checkHome();
      assert.equal(await x(byId("home")) > await x(byId("open")), mirrored);
    }
    await tab.setViewportSize({ width: 1280, height: 820 });
    await byId("home-new-design").click();
    const board = tab.locator('[data-revision="0"][aria-busy="false"]');
    await board.waitFor();
    const geometry = await board.boundingBox();
    assert(await x(byId("commands")) > await x(byId("save")));
    await bar.screenshot({ path: capture + "/" + engine + "-toolbar-ar.png" });
    await tab.setViewportSize({ width: 320, height: 820 });
    await byId("commands").click();
    await byId("palette-settings").click();
    await byId("settings").waitFor();
    await tab.keyboard.press("Escape");
    await tab.locator('[data-testid="commands"]:focus').waitFor();
    const commands = await byId("commands").boundingBox();
    assert(commands.x >= -1 && commands.x + commands.width <= 321, engine);
    for (const id of ["home", "save"]) {
      await byId(id).focus();
      await tab.waitForFunction(id => {
        const rect = document.querySelector(`[data-testid="${id}"]`).getBoundingClientRect();
        return rect.left >= 0 && rect.right <= innerWidth;
      }, id);
    }
    await tab.setViewportSize({ width: 1280, height: 820 });
    await byId("tabbar-new").press("Enter");
    await byId("file-search").fill("42");
    await check(true);
    await tabs.first().press("Enter");
    await board.waitFor();
    await byId("commands").click();
    await byId("palette-next-tab").click();
    await byId("file-search").waitFor();
    assert.equal(await byId("file-search").inputValue(), "42");
    await tab.setViewportSize({ width: 710, height: 820 });
    for (let i = 0; i < 7; i++) await byId("tabbar-new").click();
    await check(true);
    for (const mirrored of [false, true]) {
      await byId("settings-open").click();
      await byId("settings-mirror-interface").click();
      await byId("app-settings-done").click();
      await check(mirrored);
      await bar.screenshot({ path: capture + "/" + engine + "-tabs-ar-" + mirrored + ".png" });
    }
    await tab.setViewportSize({ width: 1280, height: 820 });
    await tabs.first().click();
    await board.waitFor();
    assert.deepEqual(await board.boundingBox(), geometry);
    await byId("home").click();
    await byId("home-tour").click();
    await byId("tour-next").waitFor();
    assert(await x(byId("tour-prev")) > await x(byId("tour-next")));
    await byId("tour-next").press("Enter");
    await byId("document").filter({ hasText: "2 · Slots" }).waitFor();
    await byId("tour-prev").press("Enter");
    await byId("document").filter({ hasText: "1 · Hello" }).waitFor();
  } finally {
    await tab.close();
  }
}

async function mirrorView(browser, engine) {
  for (const mirrored of [true, false]) {
    const tab = await browser.newPage({ locale: "ar", viewport: { width: 1100, height: 780 } });
    const byId = id => tab.getByTestId(id);
    const focus = id => tab.locator(`[data-testid="${id}"]:focus`).waitFor();
    const menu = byId("view-actions");
    const open = async () => {
      await byId("view-menu").press("Enter");
      await focus("zoom-100");
    };
    try {
      await tab.route("**/*", localOnly);
      tab.on("pageerror", error => errors.push(error.message));
      if (!mirrored) await tab.addInitScript(() => localStorage.setItem("pencil.mirrorInterface", "off"));
      await tab.goto(origin);
      await byId("welcome-skip").click();
      await byId("home-new-design").click();
      await tab.locator('[data-revision="0"][aria-busy="false"]').waitFor();
      await open();
      const items = menu.getByRole("menuitem");
      assert.equal(await items.count(), 12);
      for (const item of await items.all()) {
        const right = await item.evaluate(el => {
          const label = el.firstElementChild.getBoundingClientRect(), box = el.getBoundingClientRect();
          return box.right - label.right < label.left - box.left;
        });
        assert.equal(right, mirrored);
      }
      await tab.keyboard.press("ArrowUp");
      await focus("split-down");
      await menu.screenshot({ path: capture + "/" + engine + "-view-ar-" + mirrored + ".png" });
      await tab.keyboard.press("Escape");
      await focus("view-menu");
      await open();
      await tab.keyboard.press("ArrowDown");
      await tab.keyboard.press("ArrowDown");
      await focus("zoom-in");
      await tab.keyboard.press("Enter");
      await tab.getByLabel("تكبير اللوحة وتصغيرها").locator("option:checked").filter({ hasText: "125%" }).waitFor({ state: "attached" });
      for (const side of ["right", "down"]) {
        await open();
        await byId("split-" + side).click();
        const orientation = side === "right" ? "vertical" : "horizontal";
        await tab.locator(`main [role="separator"][aria-orientation="${orientation}"]`).waitFor();
      }
    } finally {
      await tab.close();
    }
  }
}

async function mirrorCommands(browser, engine) {
  for (const mirrored of [true, false]) {
    const tab = await browser.newPage({ locale: "ar", viewport: { width: 900, height: 740 } });
    const byId = id => tab.getByTestId(id);
    const palette = byId("palette");
    const search = byId("command-search");
    const x = async field => (await field.boundingBox()).x;
    try {
      await tab.route("**/*", localOnly);
      tab.on("pageerror", error => errors.push(error.message));
      if (!mirrored) await tab.addInitScript(() => localStorage.setItem("pencil.mirrorInterface", "off"));
      await tab.goto(origin);
      await byId("welcome-skip").click();
      await byId("home-new-design").click();
      await tab.locator('[data-revision="0"][aria-busy="false"]').waitFor();
      await byId("commands").click();
      await search.waitFor();
      assert(await search.evaluate(el => el.matches(":focus")));
      assert.equal(await x(search) > await x(byId("palette-close")), mirrored);
      assert.equal(await search.evaluate(el => getComputedStyle(el).direction), mirrored ? "rtl" : "ltr");
      assert.equal(await search.evaluate(el => getComputedStyle(el).textAlign), mirrored ? "right" : "left");
      const checkKeys = async parent => {
        const keys = parent.getByText("Cmd + Z", { exact: true });
        assert.equal(await keys.evaluate(el => getComputedStyle(el).direction), "ltr");
        assert.equal(await keys.evaluate(el =>
          el.getBoundingClientRect().x < el.previousElementSibling.getBoundingClientRect().x), mirrored);
      };
      await checkKeys(byId("palette-undo"));
      if (mirrored) await palette.screenshot({ path: capture + "/" + engine + "-commands-ar.png" });
      await search.fill("zzzzzzzz");
      await byId("palette-empty").waitFor();
      await search.fill("اختصارات");
      await byId("palette-help-shortcuts").waitFor();
      await search.press("Enter");
      await byId("shortcuts-done").waitFor();
      assert(await byId("shortcuts-done").evaluate(el => el.matches(":focus")));
      assert.equal(await x(palette.getByRole("heading")) > await x(byId("shortcuts-done")), mirrored);
      await checkKeys(byId("shortcut-list"));
      if (mirrored) await palette.screenshot({ path: capture + "/" + engine + "-help-ar.png" });
      if (mirrored) await tab.keyboard.press("Escape");
      else await byId("shortcuts-done").click();
      await palette.waitFor({ state: "hidden" });
      await byId("commands").click();
      assert.equal(await search.inputValue(), "");
      await byId("palette-close").click();
      await palette.waitFor({ state: "hidden" });
    } finally {
      await tab.close();
    }
  }
}

async function mirrorDialogs(browser, engine) {
  for (const mirrored of [true, false]) {
    const profile = await browser.browserType().launchPersistentContext("", {
      locale: "ar", viewport: { width: 1100, height: 780 },
    });
    const tab = profile.pages()[0] ?? await profile.newPage();
    const byId = id => tab.getByTestId(id);
    const x = async id => (await byId(id).boundingBox()).x;
    const checkHeading = async id => {
      const heading = byId(id).getByRole("heading");
      assert.equal(await heading.evaluate(el => getComputedStyle(el).direction), "rtl");
      assert.equal(await heading.evaluate(el => getComputedStyle(el).textAlign), mirrored ? "right" : "left");
    };
    const name = "Design-تصميم-42.fig";
    try {
      await tab.route("**/*", localOnly);
      tab.on("pageerror", error => errors.push(error.message));
      if (!mirrored) await tab.addInitScript(() => localStorage.setItem("pencil.mirrorInterface", "off"));
      await tab.goto(origin);
      await byId("welcome-skip").waitFor();
      assert(await byId("welcome-skip").evaluate(el => el.matches(":focus")));
      assert.equal(await x("welcome-tour") > await x("welcome-skip"), mirrored);
      await checkHeading("welcome");
      if (mirrored) await byId("welcome").screenshot({ path: capture + "/" + engine + "-welcome-ar.png" });
      await tab.keyboard.press("Escape");
      await byId("welcome").waitFor({ state: "hidden" });
      const pending = tab.waitForEvent("filechooser");
      await byId("home-open").click();
      await (await pending).setFiles({ name, mimeType: "application/octet-stream", buffer: await readFile(fixture) });
      await tab.locator('[data-revision="0"][aria-busy="false"]').waitFor();
      await byId("insert").click();
      await tab.locator('[data-revision="1"][aria-busy="false"]').waitFor();
      for (const choice of ["escape", "cancel", mirrored ? "save" : "discard"]) {
        await byId("close").click();
        await byId("unsaved").waitFor();
        assert(await byId("close-cancel").evaluate(el => el.matches(":focus")));
        await checkHeading("unsaved");
        assert.equal(await byId("closing-name").textContent(), name);
        assert.equal(await x("close-discard") > await x("close-cancel"), mirrored);
        assert.equal(await x("close-cancel") > await x("close-save"), mirrored);
        if (mirrored && choice === "save")
          await byId("unsaved").screenshot({ path: capture + "/" + engine + "-unsaved-ar.png" });
        if (choice === "escape") await tab.keyboard.press("Escape");
        else await byId("close-" + choice).click();
        await byId("unsaved").waitFor({ state: "hidden" });
        if (choice === "escape" || choice === "cancel")
          assert.equal(await tab.locator("[data-page]").getAttribute("data-dirty"), "true");
      }
      await byId("file-search").waitFor();
      if (mirrored) {
        await byId("recent-1").click();
        await tab.locator('[data-revision="0"][aria-busy="false"]').waitFor();
        assert.equal(await tab.locator("[data-page]").getAttribute("data-children"), "1:3461,4242:1");
      } else await byId("recent-empty").waitFor();
    } finally {
      await profile.close();
    }
  }
}

async function arabicPunctuation(browser, engine) {
  const tab = await browser.newPage({ locale: "ar", viewport: { width: 1280, height: 820 } });
  tab.setDefaultTimeout(6000);
  const byId = id => tab.getByTestId(id);
  async function check(label, left, contains = "") {
    const visual = await label.evaluate(el => {
      const node = document.createTreeWalker(el, NodeFilter.SHOW_TEXT).nextNode();
      const range = document.createRange();
      // The tested strings use BMP characters and fit on one line at this width.
      return Array.from(node.data, (char, i) => {
        range.setStart(node, i);
        range.setEnd(node, i + 1);
        const box = range.getBoundingClientRect();
        return { char, x: box.left, width: box.width };
      }).filter(c => c.width > 0).sort((a, b) => a.x - b.x).map(c => c.char).join("");
    });
    assert(visual.startsWith(left) && visual.includes(contains), engine + " " + JSON.stringify(visual));
  }
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", error => errors.push(error.message));
    await tab.goto(origin);
    await byId("welcome-skip").click();
    for (const mirrored of [true, false]) {
      assert.equal(await byId("file-search").evaluate(el => getComputedStyle(el).direction), mirrored ? "rtl" : "ltr");
      await check(byId("home-open"), "…");
      await check(byId("open"), "…");
      await check(byId("home-hint"), ".", "FIG");
      await byId("settings-open").click();
      await byId("custom-limit").fill("1001");
      await byId("app-settings-done").click();
      await check(byId("limit-error"), ".1000");
      if (mirrored) {
        await byId("custom-limit").fill("10");
        await byId("settings-mirror-interface").click();
        await byId("app-settings-done").click();
      }
    }
  } finally {
    await tab.close();
  }
}

async function mirrorHome(browser, engine) {
  const profile = await browser.browserType().launchPersistentContext("", {
    locale: "ar", viewport: { width: 1280, height: 820 },
  });
  const tab = profile.pages()[0] ?? await profile.newPage();
  const byId = id => tab.getByTestId(id);
  const search = byId("file-search");
  const x = async id => (await byId(id).boundingBox()).x;
  async function check(on) {
    for (const [a, b] of [["home-title", "home-open"], ["recent-heading", "home-tour"],
                          ["file-search", "clear-search"], ["recent-1", "file-actions-0"]])
      assert.equal(await x(a) > await x(b), on, a);
    for (const id of ["home-title", "home-hint", "recent-heading"]) {
      assert.equal(await byId(id).evaluate(el => getComputedStyle(el).direction), "rtl", id);
      assert.equal(await byId(id).evaluate(el => getComputedStyle(el).textAlign), on ? "right" : "left", id);
    }
    assert.equal(await search.evaluate(el => getComputedStyle(el).direction), on ? "rtl" : "ltr");
    assert.equal(await search.evaluate(el => getComputedStyle(el).textAlign), on ? "right" : "left");
    const location = byId("recent-1").getByText("نسخة المتصفح 1", { exact: true });
    assert.equal(await location.evaluate(el => getComputedStyle(el).direction), "rtl");
    assert((await byId("recent-1").innerText()).includes("Design-تصميم-42 نسخة.fig"));
  }
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", error => errors.push(error.message));
    await tab.goto(origin);
    await byId("welcome-skip").click();
    await byId("file-search").fill("Design");
    assert.equal(await x("file-search") > await x("clear-search"), true);
    await byId("clear-search").click();
    const pending = tab.waitForEvent("filechooser");
    await byId("home-open").click();
    await (await pending).setFiles({ name: "Design-تصميم-42.FIG", mimeType: "application/octet-stream",
      buffer: await readFile(fixture) });
    await tab.locator('[data-revision="0"][aria-busy="false"]').waitFor();
    await byId("insert").click();
    await tab.locator('[data-revision="1"][aria-busy="false"]').waitFor();
    await byId("save").click();
    await tab.locator('[data-saved="1"][aria-busy="false"]').waitFor();
    await byId("home").click();
    await search.fill("تصميم");
    await check(true);
    await search.screenshot({ path: capture + "/" + engine + "-search-ar.png" });
    await tab.screenshot({ path: capture + "/" + engine + "-home-ar.png" });
    await byId("tabbar-new").click();
    await search.fill("42");
    await check(true);
    await byId("settings-open").press("Enter");
    await byId("settings-mirror-interface").click();
    await byId("app-settings-done").click();
    await tab.locator('[data-testid="settings-open"]:focus').waitFor();
    assert.equal(await search.inputValue(), "42");
    await check(false);
    await byId("home").click();
    assert.equal(await search.inputValue(), "تصميم");
    await check(false);
    await byId("settings-open").press("Enter");
    await byId("settings-mirror-reset").click();
    await byId("app-settings-done").click();
    await tab.locator('[data-testid="settings-open"]:focus').waitFor();
    await check(true);
    await byId("recent-1").click();
    await tab.locator('[data-revision="0"][aria-busy="false"]').waitFor();
    assert((await byId("document").innerText()).includes("Design-تصميم-42 نسخة.fig"));
  } finally {
    await profile.close();
  }
}

async function sizeSettings(browser, engine) {
  const tab = await browser.newPage({ locale: "en", viewport: { width: 1280, height: 800 } });
  tab.setDefaultTimeout(5000);
  const byId = id => tab.getByTestId(id);
  const control = byId("settings-scale");
  const reset = byId("settings-scale-reset");
  const { scaleLabels } = await import("../../app/modules/workspace/web/locale.mjs");
  const check = async value => {
    await tab.locator('html[data-interface-scale="' + value + '"]').waitFor();
    assert.equal(await control.inputValue(), value);
    assert.equal(await reset.count(), value === "100" ? 0 : 1);
  };
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", e => errors.push(e.message));
    await tab.goto(origin);
    await byId("welcome-skip").click();
    await byId("settings-open").click();
    await check("100");
    await tab.setViewportSize({ width: 320, height: 720 });
    await control.selectOption("150");
    for (const [locale, [title, restore]] of Object.entries(scaleLabels)) {
      await byId("settings-language").selectOption(locale);
      const format = new Intl.NumberFormat(locale, { style: "percent" });
      assert.equal(await control.getAttribute("aria-label"), title);
      assert.deepEqual(await control.locator("option:enabled").allTextContents(),
        [1, 1.1, 1.25, 1.5].map(n => format.format(n)));
      assert.equal(await reset.innerText(), restore);
      await check("150");
      assert(await control.evaluate(el => el.clientWidth >= 96 && el.parentElement.scrollWidth <= el.parentElement.clientWidth), locale);
      if (locale === "it")
        await byId("settings").screenshot({ path: capture + "/" + engine + "-size-it.png" });
    }
    await tab.setViewportSize({ width: 1280, height: 800 });
    await control.selectOption("125");
    await byId("settings-language").selectOption("en");
    await byId("settings").screenshot({ path: capture + "/" + engine + "-size.png" });
    await byId("app-settings-done").click();
    await reloadApp(tab);
    await byId("settings-open").click();
    await check("125");
    await byId("app-settings-done").click();
    await byId("home-new-design").click();
    await tab.locator("canvas:focus").waitFor();
    await byId("insert").click();
    const board = tab.locator('[data-revision="1"][aria-busy="false"]');
    await board.waitFor();
    const selected = await board.getAttribute("data-selection");
    for (const value of ["125", "110", "150", "100"]) {
      if (value !== "125") {
        await tab.keyboard.press("Control+k");
        await byId("command-search").fill("settings");
        await byId("command-search").press("Enter");
        if (value === "100") {
          await reset.press("Enter");
          assert(await control.evaluate(el => el.matches(":focus")));
          assert.equal(await tab.evaluate(() => document.documentElement.style.fontSize), "");
        } else await control.selectOption(value);
        await check(value);
        await byId("app-settings-done").click();
      }
      const expected = value === "100" ? 230.4 : 240 * Number(value) / 100;
      assert(Math.abs((await tab.locator("#layer-panel").boundingBox()).width - expected) < 1);
      assert.equal(await board.getAttribute("data-selection"), selected);
      assert.equal(await tab.locator(".single-zoom select option:checked").textContent(), "100%");
    }
    assert.equal(await tab.evaluate(() => localStorage.getItem("pencil.interfaceScale")), "100");
    await tab.evaluate(() => localStorage.setItem("pencil.interfaceScale", "999"));
    await reloadApp(tab);
    await byId("settings-open").click();
    await check("100");
    await tab.evaluate(() => { Storage.prototype.setItem = () => { throw Error("unavailable"); }; });
    await control.selectOption("110");
    await byId("scale-error").waitFor();
    await check("110");
    await reloadApp(tab);
    await byId("settings-open").click();
    await check("100");
  } finally {
    await tab.close();
  }
}

async function scaleAnchor(browser, engine) {
  const tab = await browser.newPage({ locale: "en", viewport: { width: 1280, height: 800 } });
  const byId = id => tab.getByTestId(id);
  const canvas = tab.locator("canvas[tabindex]").first();
  const x = tab.getByRole("spinbutton").first();
  const revision = n => tab.locator(`[data-revision="${n}"][aria-busy="false"]`).waitFor();
  const choose = async size => {
    await tab.keyboard.press("Control+k");
    await byId("command-search").fill("settings");
    await byId("command-search").press("Enter");
    await byId("settings-scale").selectOption(size);
    await byId("app-settings-done").click();
    await tab.waitForFunction(el => el.width === el.clientWidth, await canvas.elementHandle());
  };
  tab.setDefaultTimeout(5000);
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", e => errors.push(e.message));
    await tab.goto(origin);
    await byId("welcome-skip").click();
    await byId("home-new-design").click();
    await tab.locator("canvas:focus").waitFor();
    await byId("insert").click();
    await revision(1);
    await x.fill("180");
    await x.press("Enter");
    await revision(2);
    const start = await canvas.boundingBox();
    let n = 2;
    for (const size of ["110", "125", "150", "100"]) {
      await choose(size);
      const box = await canvas.boundingBox();
      const shift = size === "100" ? 0 : 240 * Number(size) / 100 - 230.4;
      assert(Math.abs(box.x - start.x - shift) < 1);
      // Begin near the left edge of the rectangle at the original screen position.
      await tab.mouse.move(start.x + 220, start.y + 90);
      await tab.mouse.down();
      await tab.mouse.move(start.x + 260, start.y + 120, { steps: 4 });
      await tab.mouse.up();
      await revision(++n);
      assert.deepEqual(await tab.getByRole("spinbutton").evaluateAll(fields => fields.map(el => el.value)), ["220", "50"]);
      await byId("undo").click();
      await revision(++n);
      assert.equal(await x.inputValue(), "180");
    }
    const zoom = tab.locator(".single-zoom select");
    await zoom.selectOption("0.5");
    await zoom.locator("option:checked").filter({ hasText: "50%" }).waitFor({ state: "attached" });
    await choose("125");
    assert.equal(await zoom.locator("option:checked").textContent(), "50%");
    await zoom.selectOption("fit");
    await zoom.locator("option:checked").filter({ hasText: "100%" }).waitFor({ state: "attached" });
    await byId("insert").click();
    await revision(++n);
    await choose("110");
    await x.fill("3000");
    await x.press("Enter");
    await revision(++n);
    assert.equal(await x.inputValue(), "3000");
    const width = (await canvas.boundingBox()).width;
    const fit = (width - 64) / (3000 + 80 - 180);
    assert.equal(await zoom.locator("option:checked").textContent(), Math.round(fit * 100) + "%");
  } finally {
    await tab.close();
  }
}

async function layerScroll(browser, engine) {
  const tab = await browser.newPage({ locale: "en", viewport: { width: 1280, height: 600 } });
  const byId = id => tab.getByTestId(id);
  const panel = tab.locator("#layer-panel");
  const choose = async size => {
    await tab.keyboard.press("Control+k");
    await byId("command-search").fill("settings");
    await byId("command-search").press("Enter");
    await byId("settings-scale").selectOption(size);
    await byId("app-settings-done").click();
    await byId("settings").waitFor({ state: "hidden" });
  };
  const visible = () => panel.evaluate(el => {
    const top = el.getBoundingClientRect().top;
    for (const button of el.querySelectorAll(".layers button")) {
      const box = button.getBoundingClientRect();
      if (box.top <= top && box.bottom > top)
        return { id: button.dataset.layer, fraction: (top - box.top) / box.height };
    }
  });
  tab.setDefaultTimeout(5000);
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", e => errors.push(e.message));
    await tab.goto(origin);
    await byId("welcome-skip").click();
    await byId("home-new-design").click();
    await tab.locator("canvas:focus").waitFor();
    for (let i = 1; i <= 36; i++) {
      await byId("insert").click();
      await tab.locator(`[data-revision="${i}"][aria-busy="false"]`).waitFor();
    }
    const selected = tab.locator('.layers [aria-pressed="true"]');
    const id = await selected.getAttribute("data-layer");
    await panel.evaluate(el => {
      const row = el.querySelectorAll(".layers button")[9].getBoundingClientRect();
      el.scrollTop += row.top - el.getBoundingClientRect().top + 0.4 * row.height;
    });
    const before = await visible();
    assert(before?.id && before.fraction > 0.35 && before.fraction < 0.45);
    for (const value of ["150", "125", "100"]) {
      await choose(value);
      const after = await visible();
      assert.equal(after?.id, before.id, engine + " " + value);
      assert(Math.abs(after.fraction - before.fraction) < 0.05);
      assert.equal(await selected.getAttribute("data-layer"), id);
    }
    await choose("150");
    await panel.evaluate(el => { el.scrollTop = el.scrollHeight; });
    await choose("100");
    assert(await panel.evaluate(el => el.scrollTop > 0 && el.scrollHeight - el.scrollTop - el.clientHeight < 1));
  } finally {
    await tab.close();
  }
}

async function sidebarWidths(browser, engine) {
  const tab = await browser.newPage({ locale: "en", viewport: { width: 1280, height: 800 } });
  const byId = id => tab.getByTestId(id);
  const check = async (width, left, right) => {
    await tab.setViewportSize({ width, height: 800 });
    for (const [selector, expected] of [["#layer-panel", left], ["#design-panel", right], ["canvas", width - left - right]]) {
      const box = await tab.locator(selector).first().boundingBox();
      assert(Math.abs(box.width - expected) < 1, engine + " " + width + " " + selector + " " + box.width);
    }
  };
  tab.setDefaultTimeout(5000);
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", e => errors.push(e.message));
    await tab.goto(origin);
    await byId("welcome-skip").click();
    await byId("home-new-design").click();
    await tab.locator("canvas:focus").waitFor();
    await check(1280, 230.4, 256);
    await check(1800, 324, 256);
    await check(800, 144, 240);
    for (const [value, left, right] of [["110", 264, 270], ["125", 300, 300], ["150", 315, 315], ["100", 162, 256]]) {
      await tab.keyboard.press("Control+k");
      await byId("command-search").fill("settings");
      await byId("command-search").press("Enter");
      await byId("settings-scale").selectOption(value);
      await byId("app-settings-done").click();
      await check(900, left, right);
      if (value === "150") {
        await check(1280, 360, 384);
        await tab.screenshot({ path: capture + "/" + engine + "-scaled-sidebars.png" });
      }
    }
    await check(1280, 230.4, 256);
    assert.equal(await tab.evaluate(() => localStorage.getItem("open-pencil:editor-layout")), null);
  } finally {
    await tab.close();
  }
}

async function savedSidebars(browser, engine) {
  const tab = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const byId = id => tab.getByTestId(id);
  const layoutKey = "open-pencil:editor-layout";
  const widthsKey = "open-pencil:editor-sidebar-widths";
  const saved = { widths: [22, null], layout: [22, 58, 20] };
  const check = async (layout, widths, left, right, scale = "100") => {
    await tab.evaluate(([layoutKey, widthsKey, layout, widths, scale]) => {
      for (const [key, value] of [[layoutKey, layout], [widthsKey, widths]]) {
        if (value === null) localStorage.removeItem(key);
        else localStorage.setItem(key, typeof value === "string" ? value : JSON.stringify(value));
      }
      localStorage.setItem("pencil.interfaceScale", scale);
    }, [layoutKey, widthsKey, layout, widths, scale]);
    await reloadApp(tab);
    await byId("home-new-design").click();
    await tab.locator("canvas:focus").waitFor();
    for (const [id, expected] of [["#layer-panel", left], ["#design-panel", right]]) {
      const box = await tab.locator(id).boundingBox();
      assert(Math.abs(box.width - expected) < 1, engine + " " + id + " " + box.width + " expected " + expected);
    }
  };
  tab.setDefaultTimeout(5000);
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", e => errors.push(e.message));
    await tab.goto(origin);
    await byId("welcome-skip").click();
    await check(saved.layout, saved, 281.6, 281.6, "110");
    await check(saved.layout, saved, 281.6, 256);
    await check([22, 53, 25], saved, 281.6, 320);
    await check(null, saved, 281.6, 256);
    await check([5, 51, 44], null, 128, 384);
    await check([5, 51, 44], null, 360, 448, "150");
    await check("{", { ...saved, widths: ["22", null] }, 230.4, 256);
    await check([21, 55, 24], "invalid", 268.8, 307.2);
  } finally {
    await tab.close();
  }
}

async function sidebarHandles(browser, engine) {
  for (const [side, input] of [["left", "pointer"], ["right", "keyboard"], ["left", "keyboard"], ["right", "pointer"]]) {
    const tab = await browser.newPage({ locale: "en", viewport: { width: 1280, height: 800 } });
    const byId = id => tab.getByTestId(id);
    const left = side === "left";
    const own = tab.locator(left ? "#layer-panel" : "#design-panel");
    const other = tab.locator(left ? "#design-panel" : "#layer-panel");
    const handle = byId(side + "-splitter-handle");
    const width = async el => (await el.boundingBox()).width;
    const open = async () => {
      await byId("home-new-design").click();
      await tab.locator("canvas:focus").waitFor();
      await handle.waitFor();
    };
    const scale = async value => {
      await tab.keyboard.press("Control+k");
      await byId("command-search").fill("settings");
      await byId("command-search").press("Enter");
      await byId("settings-scale").selectOption(value);
      await byId("app-settings-done").click();
    };
    tab.setDefaultTimeout(5000);
    try {
      await tab.route("**/*", localOnly);
      tab.on("pageerror", e => errors.push(e.message));
      await tab.goto(origin);
      await byId("welcome-skip").click();
      await open();
      const initial = await width(other);
      await scale("125");
      const before = await width(own);
      const panel = await own.boundingBox();
      const edge = left ? panel.x + panel.width : panel.x;
      const grip = await handle.boundingBox();
      assert(Math.abs(grip.x + grip.width / 2 - edge) < 1, side + " handle must meet panel edge");
      await tab.setViewportSize({ width: 1100, height: 800 });
      await tab.waitForFunction(el => {
        const panel = el.getRootNode().getElementById(el.getAttribute("aria-controls"));
        return Math.abs(Number(el.getAttribute("aria-valuenow")) - panel.getBoundingClientRect().width * 100 / innerWidth) < 0.01;
      }, await handle.elementHandle());
      await tab.setViewportSize({ width: 1280, height: 800 });
      assert.equal(await handle.getAttribute("aria-controls"), await own.getAttribute("id"));
      if (input === "keyboard") {
        await handle.press(left ? "ArrowRight" : "ArrowLeft");
      } else {
        const cx = edge, cy = panel.y + panel.height / 2;
        await tab.mouse.move(cx, cy);
        await tab.mouse.down();
        await tab.mouse.move(cx + (left ? 40 : -40), cy, { steps: 5 });
        await tab.mouse.up();
      }
      const resized = await width(own);
      assert(Math.abs(resized - before - (input === "keyboard" ? 128 : 40)) < 1, engine + " " + side + " " + input);
      const saved = await tab.evaluate(() => JSON.parse(localStorage.getItem("open-pencil:editor-sidebar-widths")));
      assert.equal(saved.widths[left ? 1 : 0], null);
      assert(Math.abs(saved.widths[left ? 0 : 1] * 12.8 - resized) < 1);
      assert.deepEqual(saved.layout, await tab.evaluate(() => JSON.parse(localStorage.getItem("open-pencil:editor-layout"))));
      await tab.setViewportSize({ width: 900, height: 800 });
      assert(await width(other) >= 299);
      await tab.setViewportSize({ width: 1280, height: 800 });
      await scale("150");
      await reloadApp(tab);
      await open();
      await scale("125");
      assert(Math.abs(await width(own) - resized) < 1);
      await scale("100");
      assert(Math.abs(await width(other) - initial) < 1);
      await handle.press(left ? "Home" : "End");
      assert(Math.abs(await width(own) - 128) < 1);
      await tab.setViewportSize({ width: 600, height: 800 });
      await handle.waitFor({ state: "hidden" });
    } finally {
      await tab.close();
    }
  }
}

async function togglePanels(browser, engine) {
  const tab = await browser.newPage({ locale: "en", viewport: { width: 1280, height: 800 } });
  tab.setDefaultTimeout(5000);
  const byId = id => tab.getByTestId(id);
  const restore = byId("editor-show-ui");
  const panels = tab.locator("aside:visible");
  const canvas = tab.locator("canvas[tabindex]").first();
  const press = keys => tab.keyboard.press(keys);
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", e => errors.push(e.message));
    await tab.goto(origin);
    await byId("welcome-skip").click();
    await byId("home-new-design").click();
    await tab.locator("canvas:focus").waitFor();
    await byId("insert").click();
    const board = tab.locator('[data-revision="1"][aria-busy="false"]');
    await board.waitFor();
    const id = await board.getAttribute("data-selection");
    await tab.getByRole("spinbutton").first().press("Control+Backslash");
    assert.equal(await panels.count(), 2);
    await canvas.focus();
    await press("Alt+Control+Backslash");
    assert.equal(await panels.count(), 2);
    const drawing = () => canvas.evaluate(el => {
      const { x, y } = el.getBoundingClientRect();
      const { a, e, f } = el.getContext("2d").getTransform();
      return [x + e / devicePixelRatio, y + f / devicePixelRatio, a];
    });
    const position = await drawing();
    const original = await canvas.elementHandle();
    await press("Control+Backslash");
    await restore.waitFor();
    assert.equal(await panels.count(), 0);
    assert.equal(await tab.locator(".sidebar-handle:visible").count(), 0);
    assert.equal((await canvas.boundingBox()).width, 1280);
    assert.deepEqual(await drawing(), position);
    assert(await canvas.evaluate((el, old) => el === old, original));
    await press("Control+Backslash");
    await restore.waitFor({ state: "hidden" });
    assert.deepEqual(await drawing(), position);
    assert(await canvas.evaluate((el, old) => el === old, original));
    await press("Control+Backslash");
    assert.equal(await board.getAttribute("data-selection"), id);
    await tab.screenshot({ path: capture + "/" + engine + "-collapsed.png" });
    await byId("home").click();
    await byId("home-new-design").click();
    await tab.locator("canvas:focus").waitFor();
    assert.equal(await panels.count(), 2);
    await byId(/^tab-/).first().click();
    await restore.waitFor();
    await restore.click();
    await tab.locator("canvas:focus").waitFor();
    assert.equal(await panels.count(), 2);
    await press("Control+Shift+Backslash");
    await tab.locator("section.current canvas:focus").waitFor();
    await tab.locator("section:nth-child(3) > canvas").waitFor();
    await press("Meta+Backslash");
    await restore.waitFor();
    assert.equal(await tab.locator("canvas[tabindex]:visible").count(), 2);
    assert.equal(await tab.locator(".pane-bar:visible").count(), 0);
    await tab.setViewportSize({ width: 900, height: 800 });
    await press("Control+Shift+Backslash");
    await tab.locator("canvas[tabindex]:visible").nth(2).waitFor();
    assert.equal(await tab.locator(".pane-bar:visible").count(), 0);
    await press("Meta+Backslash");
    await tab.locator(".pane-bar:visible").nth(2).waitFor();
    await tab.locator(".close-pane:visible").first().click();
    await tab.locator("canvas[tabindex]:visible").nth(2).waitFor({ state: "hidden" });
    await tab.locator("canvas:focus").waitFor();
    await restore.waitFor({ state: "hidden" });
    assert.equal(await panels.count(), 2);
    await press("Control+Backslash");
    await tab.setViewportSize({ width: 390, height: 780 });
    await tab.locator(".drawer button").first().waitFor();
    await tab.locator(".drawer button").first().press("Enter");
    await tab.locator("#layer-panel:focus").waitFor();
    await tab.setViewportSize({ width: 1280, height: 800 });
    await restore.waitFor();
    await tab.locator("canvas:focus").waitFor();
    await tab.setViewportSize({ width: 390, height: 780 });
    const zoom = tab.locator(".pane-bar:visible .zoom").first();
    await zoom.waitFor();
    await zoom.focus();
    await tab.locator(".pane-bar .zoom:focus").waitFor();
    await tab.setViewportSize({ width: 1280, height: 800 });
    await restore.waitFor();
    await tab.locator("canvas:focus").waitFor();
    await press("Control+Backslash");
    await tab.locator(".pane-bar:visible").first().waitFor();
    await press("Control+Backslash");
    await restore.press("Enter");
    await tab.locator("canvas:focus").waitFor();
    assert.equal(await panels.count(), 2);
  } finally {
    await tab.close();
  }
}

async function toggleCommand(browser, engine) {
  const tab = await browser.newPage({ locale: "en", viewport: { width: 1100, height: 780 } });
  const byId = id => tab.getByTestId(id);
  const search = byId("command-search");
  const restore = byId("editor-show-ui");
  const view = byId("toggle-ui");
  const item = byId("palette-toggle-ui");
  tab.setDefaultTimeout(5000);
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", e => errors.push(e.message));
    await tab.goto(origin);
    await byId("welcome-skip").click();
    await byId("home-new-design").click();
    await tab.locator("canvas:focus").waitFor();
    await byId("view-menu").click();
    await view.click();
    await restore.waitFor();
    await tab.locator("canvas:focus").waitFor();
    await tab.keyboard.press("Control+k");
    await search.fill("o");
    await item.waitFor();
    const active = () => search.getAttribute("aria-activedescendant");
    for (let i = 0; i < 12 && await active() !== "choice-toggle-ui"; i++) await search.press("ArrowDown");
    assert.equal(await active(), "choice-toggle-ui");
    await tab.setViewportSize({ width: 390, height: 780 });
    await tab.locator('[data-testid="palette-toggle-ui"]:disabled').waitFor();
    await search.press("Enter");
    assert(await search.isVisible());
    assert(!await active());
    await search.press("ArrowUp");
    const last = await active();
    assert(last);
    await tab.setViewportSize({ width: 1100, height: 780 });
    await tab.locator('[data-testid="palette-toggle-ui"]:enabled').waitFor();
    assert.equal(await active(), last);
    await search.fill("toggle ui");
    await item.waitFor();
    assert.equal(await search.getAttribute("aria-activedescendant"), "choice-toggle-ui");
    await search.press("Enter");
    await restore.waitFor({ state: "hidden" });
    await tab.locator("canvas:focus").waitFor();
    await byId("view-menu").press("Enter");
    await view.focus();
    await tab.setViewportSize({ width: 390, height: 780 });
    await tab.locator('[data-testid="zoom-100"]:focus').waitFor();
    assert(await view.isDisabled());
    await tab.keyboard.press("Escape");
    await byId("commands").click();
    await search.fill("toggle ui");
    assert(await item.isDisabled());
    await search.press("Enter");
    assert(await search.isVisible());
    await tab.setViewportSize({ width: 1100, height: 780 });
    await tab.locator('[data-testid="palette-toggle-ui"]:enabled').waitFor();
    await search.press("Enter");
    await restore.waitFor();
  } finally {
    await tab.close();
  }
}

async function panelScale(browser, engine) {
  const tab = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  tab.setDefaultTimeout(5000);
  const byId = id => tab.getByTestId(id);
  const canvas = tab.locator("canvas[tabindex]").first();
  const scale = async percent => {
    await tab.evaluate(value => { document.documentElement.style.fontSize = value + "%"; }, percent);
    await tab.waitForFunction(el => el.width === el.clientWidth, await canvas.elementHandle());
  };
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", error => errors.push(error.message));
    await tab.goto(origin);
    await byId("welcome-skip").click();
    await byId("home-new-design").click();
    await tab.locator("canvas:focus").waitFor();
    await byId("insert").click();
    const board = tab.locator('[data-revision="1"][aria-busy="false"]');
    await board.waitFor();
    const id = await board.getAttribute("data-selection");
    for (const value of [100, 110, 125, 150, 100]) {
      await scale(value);
      for (const [selector, width] of [["#layer-panel", 1280 * 0.18], ["#design-panel", 256]]) {
        const panel = tab.locator(selector);
        assert(Math.abs((await panel.boundingBox()).width - width * value / 100) < 1, engine + " " + selector + " " + value);
        assert(await panel.evaluate(el => el.scrollWidth <= el.clientWidth));
      }
      assert.equal(await board.getAttribute("data-selection"), id);
      assert.equal(await tab.locator(".single-zoom select option:checked").textContent(), "100%");
      assert.equal(await tab.getByRole("spinbutton").first().inputValue(), "16");
    }
    await scale(150);
    await tab.screenshot({ path: capture + "/" + engine + "-panels-150.png" });
    const { x, y } = await canvas.boundingBox();
    await tab.mouse.move(x + 88, y + 90);
    await tab.mouse.down();
    await tab.mouse.move(x + 128, y + 120, { steps: 5 });
    await tab.mouse.up();
    await tab.locator('[data-revision="2"][aria-busy="false"]').waitFor();
    assert.deepEqual(await tab.getByRole("spinbutton").evaluateAll(fields => fields.map(el => el.value)), ["56", "50"]);
    await byId("undo").click();
    await tab.locator('[data-revision="3"][aria-busy="false"]').waitFor();
    assert.equal(await tab.getByRole("spinbutton").first().inputValue(), "16");
    await tab.setViewportSize({ width: 901, height: 800 });
    assert((await canvas.boundingBox()).width >= 270);
  } finally {
    await tab.close();
  }
}

async function recentMenu(browser, engine) {
  const profile = await browser.browserType().launchPersistentContext("", { locale: "en", viewport: { width: 1110, height: 760 } });
  const tab = await profile.newPage();
  const byId = id => tab.getByTestId(id);
  const menu = byId("recent-actions");
  const item = byId("recent-menu-remove");
  tab.setDefaultTimeout(6000);
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", e => errors.push(e.message));
    await tab.goto(origin);
    await byId("welcome-skip").click();
    await byId("home-new-design").click();
    await tab.locator("canvas:focus").waitFor();
    await byId("insert").click();
    await tab.locator('[data-revision="1"][aria-busy="false"]').waitFor();
    await byId("save").click();
    await tab.locator('[data-saved="1"][aria-busy="false"]').waitFor();
    await byId("insert").click();
    await tab.locator('[data-revision="2"][aria-busy="false"]').waitFor();
    await byId("save").click();
    await tab.locator('[data-saved="2"][aria-busy="false"]').waitFor();
    await byId("home").click();
    const recent = byId("recent-1");
    await recent.waitFor();
    const search = byId("file-search");
    const route = async (key, ids) => {
      for (const id of ids) {
        await tab.keyboard.press(key);
        assert(await byId(id).evaluate(el => el.matches(":focus")), engine + " " + key + " " + id);
      }
    };
    await reloadApp(tab);
    await recent.waitFor();
    await tab.locator('[data-testid="file-search"]:focus').waitFor();
    assert(await search.evaluate(el => el.matches(":focus")));

    const controls = ["settings-open", "home-new-design", "home-open", "recent-grid", "recent-list", "home-tour"];
    await route("Shift+Tab", [...controls].reverse());
    await route("Tab", [...controls.slice(1), "file-search", "recent-2", "file-actions-0", "recent-1", "file-actions-1"]);
    await route("Shift+Tab", ["recent-1", "file-actions-0", "recent-2", "file-search"]);
    await tab.keyboard.type("missing");
    await route("Tab", ["clear-search"]);
    await tab.keyboard.press("Enter");
    assert(await search.evaluate(el => el.matches(":focus")));
    assert.equal(await search.inputValue(), "");
    const grid = byId("recent-grid"), list = byId("recent-list");
    assert.equal(await grid.getAttribute("aria-pressed"), "true");
    assert.equal(await grid.getAttribute("aria-label"), "Grid view");
    assert.equal(await list.getAttribute("aria-label"), "List view");
    const fill = control => control.evaluate(el => getComputedStyle(el).backgroundColor);
    const accent = await fill(byId("home-new-design"));
    assert.equal(await fill(grid), accent);
    assert.notEqual(await fill(list), accent);
    const delta = async () => (await recent.boundingBox()).y - (await byId("recent-2").boundingBox()).y;
    assert.equal(await delta(), 0);
    await tab.screenshot({ path: capture + "/" + engine + "-grid.png" });
    await tab.setViewportSize({ width: 320, height: 740 });
    assert(await delta() >= 96);
    assert(await recent.evaluate(el => el.parentElement.getBoundingClientRect().right <= innerWidth));
    await tab.setViewportSize({ width: 1280, height: 720 });
    await list.press("Enter");
    assert.equal(await list.getAttribute("aria-pressed"), "true");
    assert(await delta() >= 56);
    assert.equal(await fill(list), accent);
    assert.notEqual(await fill(grid), accent);
    await tab.screenshot({ path: capture + "/" + engine + "-list.png" });
    await reloadApp(tab);
    await recent.waitFor();
    assert.equal(await list.getAttribute("aria-pressed"), "true");
    assert(await delta() >= 56);
    const peer = await profile.newPage();
    await peer.route("**/*", localOnly);
    await peer.goto(origin);
    await peer.getByTestId("recent-grid").click();
    await tab.locator('[data-testid="recent-grid"][aria-pressed="true"]').waitFor();
    assert.equal(await delta(), 0);
    await peer.close();
    await tab.evaluate(() => {
      const store = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) {
        if (key === "open-pencil:home-files-view") throw new Error("Storage blocked");
        return store.call(this, key, value);
      };
    });
    await list.click();
    assert(await delta() >= 56);
    await byId("settings-open").click();
    await byId("limit-25").click();
    await byId("app-settings-done").click();
    assert.equal(await tab.evaluate(() => localStorage.getItem("pencil.recent.limit")), "25");
    assert.equal(await list.getAttribute("aria-pressed"), "true");
    assert(await delta() >= 56);
    const older = byId("file-actions-1");
    const newer = byId("file-actions-0");
    const box = await newer.boundingBox();
    assert.deepEqual([box.width, box.height], [44, 44]);
    await older.click();
    await menu.waitFor();
    const oldTop = (await menu.boundingBox()).y;
    await newer.click();
    await menu.waitFor();
    assert((await menu.boundingBox()).y < oldTop - 30, engine);
    await newer.click();
    await menu.waitFor({ state: "hidden" });
    await recent.click({ button: "right" });
    await menu.waitFor();
    const firstTop = (await menu.boundingBox()).y;
    await byId("recent-2").click({ button: "right" });
    await menu.waitFor();
    assert((await menu.boundingBox()).y < firstTop - 30, engine);
    await tab.keyboard.press("Escape");
    await tab.locator('[data-testid="recent-2"]:focus').waitFor();
    await recent.click({ button: "right" });
    await menu.waitFor();
    assert.equal(await item.innerText(), "Remove from recent");
    await tab.screenshot({ path: capture + "/" + engine + "-recent-menu.png" });
    await tab.keyboard.press("Escape");
    await menu.waitFor({ state: "hidden" });
    await tab.locator('[data-testid="recent-1"]:focus').waitFor();
    await recent.press("Shift+F10");
    await menu.waitFor();
    await tab.locator('[data-testid="recent-menu-remove"]:focus').waitFor();
    await tab.keyboard.press("Enter");
    await menu.waitFor({ state: "hidden" });
    await recent.waitFor({ state: "hidden" });
    await tab.locator('[data-testid="file-search"]:focus').waitFor();
    const button = byId("file-actions-0");
    await button.press("Enter");
    await item.waitFor();
    await tab.keyboard.press("Escape");
    await tab.locator('[data-testid="file-actions-0"]:focus').waitFor();
    await button.click();
    await item.click();
    await byId("recent-empty").waitFor();
    await reloadApp(tab);
    await byId("recent-empty").waitFor();
    await tab.locator("select.copies").waitFor();
    assert.equal(await tab.locator("select.copies option").count(), 2);
  } finally {
    await profile.close();
  }
}

async function themeCommands(browser, engine) {
  const tab = await browser.newPage({ locale: "en", colorScheme: "light", viewport: { width: 1240, height: 780 } });
  const byId = id => tab.getByTestId(id);
  const panel = () => tab.locator(".shell").evaluate(el => getComputedStyle(el).backgroundColor);
  tab.setDefaultTimeout(5000);
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", e => errors.push(e.message));
    await tab.goto(origin);
    await byId("welcome-skip").click();
    await byId("home-new-design").click();
    await tab.locator("canvas:focus").waitFor();
    await byId("insert").click();
    await tab.locator('[data-revision="1"][aria-busy="false"]').waitFor();
    const light = await panel();
    await tab.setViewportSize({ width: 1090, height: 400 });
    await byId("view-menu").press("Enter");
    await tab.locator('[data-testid="zoom-100"]:focus').waitFor();
    await tab.keyboard.press("ArrowUp");
    await tab.locator('[data-testid="split-down"]:focus').waitFor();
    const last = await byId("split-down").boundingBox();
    assert(last.height >= 32 && last.y >= 0 && last.y + last.height <= 400, engine);
    assert(await byId("view-scroll").evaluate(el => el.scrollTop > 0), engine);
    await tab.keyboard.press("Escape");
    await tab.setViewportSize({ width: 1240, height: 780 });
    for (const [previous, value] of [["auto", "dark"], ["dark", "light"], ["light", "auto"]]) {
      await byId("view-menu").press("Enter");
      const choices = tab.getByRole("menuitemradio");
      await choices.first().waitFor();
      assert.equal(await choices.count(), 3);
      assert.equal(await byId("theme-" + previous).getAttribute("aria-checked"), "true");
      assert.equal(await tab.getByRole("menuitemradio", { checked: true }).count(), 1);
      await byId("theme-" + value).press("Enter");
      await tab.locator('[data-testid="view-menu"]:focus').waitFor();
      assert.equal(await tab.evaluate(() => localStorage.getItem("open-pencil:theme")), value);
      assert.equal(await panel() === light, value !== "dark");
    }
    for (const value of ["dark", "light", "auto"]) {
      await byId("commands").click();
      await byId("command-search").fill("theme");
      await byId("palette-theme-" + value).waitFor();
      if (value === "dark") await byId("palette").screenshot({ path: capture + "/" + engine + "-theme-commands.png" });
      await byId("palette-theme-" + value).press("Enter");
      await tab.locator('[data-testid="commands"]:focus').waitFor();
      assert.equal(await tab.evaluate(() => localStorage.getItem("open-pencil:theme")), value);
      assert.equal(await panel() === light, value !== "dark");
      await tab.locator('[data-revision="1"][data-dirty="true"]').waitFor();
    }
    await tab.locator("canvas[tabindex]").focus();
    await tab.keyboard.press("Control+k");
    await byId("command-search").fill("theme dark");
    await byId("palette-theme-dark").waitFor();
    await byId("command-search").press("Enter");
    await tab.locator("canvas:focus").waitFor();
    assert.notEqual(await panel(), light);
  } finally {
    await tab.close();
  }
}

async function themeSettings(browser, engine) {
  const tab = await browser.newPage({ locale: "en", colorScheme: "light", viewport: { width: 920, height: 780 } });
  const byId = id => tab.getByTestId(id);
  const theme = byId("settings-theme");
  const reset = byId("settings-theme-reset");
  const panel = () => byId("settings").evaluate(el => getComputedStyle(el).backgroundColor);
  const { themeLabels } = await import("../../app/modules/workspace/web/locale.mjs");
  tab.setDefaultTimeout(5000);
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", e => errors.push(e.message));
    await tab.goto(origin);
    await byId("welcome-skip").click();
    await byId("settings-open").click();
    assert.equal(await theme.inputValue(), "auto");
    const light = await panel();
    await theme.selectOption("dark");
    const dark = await panel();
    assert.notEqual(dark, light);
    assert.equal(await tab.evaluate(() => localStorage.getItem("open-pencil:theme")), "dark");
    await byId("settings").screenshot({ path: capture + "/" + engine + "-appearance.png" });
    await reloadApp(tab);
    await byId("settings-open").click();
    assert.equal(await theme.inputValue(), "dark");
    assert.equal(await panel(), dark);
    for (const [locale, labels] of Object.entries(themeLabels)) {
      await byId("settings-language").selectOption(locale);
      const [title, ...options] = labels.split("|");
      assert.equal(await reset.innerText(), options.pop());
      assert.equal(await theme.getAttribute("aria-label"), title);
      assert.deepEqual(await theme.locator("option:enabled").allTextContents(), options);
      assert.equal(await theme.inputValue(), "dark");
    }
    await byId("settings-language").selectOption("en");
    await tab.emulateMedia({ colorScheme: "dark" });
    await theme.selectOption("light");
    assert.equal(await panel(), light);
    await reset.press("Enter");
    await reset.waitFor({ state: "hidden" });
    assert(await theme.evaluate(el => el.matches(":focus")));
    assert.equal(await theme.inputValue(), "auto");
    assert.equal(await tab.evaluate(() => localStorage.getItem("open-pencil:theme")), "auto");
    assert.equal(await panel(), dark);
    await tab.emulateMedia({ colorScheme: "light" });
    assert.equal(await panel(), light);
    await tab.evaluate(() => localStorage.setItem("open-pencil:theme", "invalid"));
    await reloadApp(tab);
    await byId("settings-open").click();
    assert.equal(await theme.inputValue(), "auto");
    await tab.evaluate(() => { Storage.prototype.setItem = () => { throw Error("unavailable"); }; });
    await theme.selectOption("dark");
    await byId("theme-error").waitFor();
    await reset.click();
    assert.equal(await panel(), light);
    await reset.waitFor();
    await theme.selectOption("dark");
    assert.equal(await panel(), dark);
    await byId("app-settings-done").click();
    await byId("home-new-design").click();
    await tab.locator("canvas:focus").waitFor();
    assert.equal(await tab.locator(".shell").evaluate(el => getComputedStyle(el).backgroundColor), dark);
  } finally {
    await tab.close();
  }
}

async function motionSettings(browser, engine) {
  const tab = await browser.newPage({ locale: "en", reducedMotion: "reduce", viewport: { width: 920, height: 740 } });
  tab.setDefaultTimeout(5000);
  const byId = id => tab.getByTestId(id);
  const motion = byId("settings-motion");
  const reset = byId("settings-motion-reset");
  const policy = value => tab.locator('html[data-motion="' + value + '"]').waitFor();
  const { motionLabels } = await import("../../app/modules/workspace/web/locale.mjs");
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", e => errors.push(e.message));
    await tab.goto(origin);
    await byId("welcome-skip").click();
    await byId("settings-open").click();
    await policy("off");
    assert.equal(await motion.inputValue(), "system");
    await tab.emulateMedia({ reducedMotion: "no-preference" });
    await policy("full");
    await tab.emulateMedia({ reducedMotion: "reduce" });
    await policy("off");
    await tab.emulateMedia({ reducedMotion: "no-preference" });
    await policy("full");
    await motion.selectOption("off");
    assert.equal(await byId("settings").evaluate(el => getComputedStyle(el).animationName), "none");
    await policy("off");
    for (const [locale, labels] of Object.entries(motionLabels)) {
      const [title, ...options] = labels.split("|");
      await byId("settings-language").selectOption(locale);
      assert.equal(await motion.getAttribute("aria-label"), title);
      assert.deepEqual(await motion.locator("option:enabled").allTextContents(), options);
      assert.equal(await motion.inputValue(), "off");
    }
    await byId("settings-language").selectOption("de");
    await byId("settings").screenshot({ path: capture + "/" + engine + "-motion.png" });
    await byId("app-settings-done").click();
    await reloadApp(tab);
    await byId("settings-open").click();
    await policy("off");
    assert.equal(await motion.inputValue(), "off");
    await reset.press("Enter");
    await reset.waitFor({ state: "detached" });
    assert(await motion.evaluate(el => el.matches(":focus")));
    assert.equal(await motion.inputValue(), "system");
    assert.equal(await tab.evaluate(() => localStorage.getItem("pencil.animations")), "system");
    await motion.selectOption("off");
    await motion.selectOption("system");
    await policy("full");
    await tab.evaluate(() => {
      Storage.prototype.setItem = () => { throw Error("unavailable"); };
    });
    await motion.selectOption("off");
    await byId("motion-error").waitFor();
    await policy("off");
    await reset.click();
    await policy("full");
    assert(await byId("motion-error").isVisible());
    assert(await reset.isVisible());
    assert(await motion.evaluate(el => el.matches(":focus")));
    await reloadApp(tab);
    await policy("full");
    await tab.evaluate(() => localStorage.setItem("pencil.animations", "invalid"));
    await reloadApp(tab);
    await policy("full");
    await byId("settings-open").click();
    assert.equal(await motion.inputValue(), "system");
  } finally {
    await tab.close();
  }
}

// Text contrast against the nearest painted ancestor, including shadow roots.
const lowContrast = tab => tab.evaluate(() => {
  const canvas = new OffscreenCanvas(1, 1).getContext("2d", { willReadFrequently: true });
  const rgba = color => {
    canvas.clearRect(0, 0, 1, 1);
    canvas.fillStyle = color;
    canvas.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = canvas.getImageData(0, 0, 1, 1).data;
    return [r, g, b, a / 255];
  };
  const over = (top, under) => top.slice(0, 3).map((c, i) => c * top[3] + under[i] * (1 - top[3]));
  const light = rgb => {
    const [r, g, b] = rgb.map(c => (c /= 255) <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const parent = el => el.assignedSlot ?? el.parentElement ?? el.getRootNode().host;
  const painted = el => {
    const layers = [];
    for (let at = el; at; at = parent(at)) {
      const color = rgba(getComputedStyle(at).backgroundColor);
      if (color[3]) layers.push(color);
      if (color[3] === 1) break;
      if (at.matches("dialog,[popover]") && !layers.length) break;
    }
    const base = getComputedStyle(document.documentElement).colorScheme.includes("dark") &&
      (matchMedia("(prefers-color-scheme: dark)").matches || !getComputedStyle(document.documentElement).colorScheme.includes("light"))
      ? [18, 18, 18] : [255, 255, 255];
    return layers.reduceRight((under, layer) => over(layer, under), base);
  };
  const modal = [...document.querySelectorAll("dialog:modal")].at(-1);
  const found = [];
  let checked = 0;
  const visit = root => {
    for (const el of root.querySelectorAll("*")) {
      if (el.shadowRoot) visit(el.shadowRoot);
      const text = el.matches("input,select") ? el.value || el.placeholder
        : [...el.childNodes].filter(n => n.nodeType === 3).map(n => n.data).join("").trim();
      if (!text || !el.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
      if (el.matches("option,script,style,title") || el.closest(":disabled,[aria-disabled=true],[aria-hidden=true]")) continue;
      if (modal && !modal.contains(el)) continue;
      const box = el.getBoundingClientRect(), style = getComputedStyle(el);
      if (!box.width || !box.height) continue;
      const placeholder = el.matches("input") && !el.value;
      const back = painted(el), front = over(rgba((placeholder ? getComputedStyle(el, "::placeholder") : style).color), back);
      const [a, b] = [light(front), light(back)].sort((x, y) => y - x);
      const size = parseFloat(style.fontSize), large = size >= 24 || size >= 18.66 && style.fontWeight >= 700;
      checked++;
      const ratio = (a + 0.05) / (b + 0.05);
      if (ratio < (large ? 3 : 4.5))
        found.push([text.slice(0, 40), +ratio.toFixed(2), front.map(Math.round).join(), back.map(Math.round).join()]);
    }
  };
  visit(document);
  return { checked, found };
});

async function interfaceContrast(browser, engine) {
  for (const colorScheme of ["light", "dark"]) {
    const tab = await browser.newPage({ locale: "en", colorScheme, reducedMotion: "reduce", viewport: { width: 1280, height: 860 } });
    const byId = id => tab.getByTestId(id);
    tab.setDefaultTimeout(6000);
    const failures = [];
    const check = async stage => {
      const { checked, found } = await lowContrast(tab);
      assert(checked > 3, engine + " " + stage + " checked " + checked);
      failures.push(...found.map(row => [stage, ...row]));
    };
    try {
      await tab.route("**/*", localOnly);
      tab.on("pageerror", error => errors.push(error.message));
      await tab.goto(origin);
      await byId("welcome").waitFor();
      await check("welcome");
      await byId("welcome-skip").click();
      await check("home");
      await byId("settings-open").click();
      await byId("custom-limit").fill("0");
      await byId("custom-limit").press("Enter");
      await check("settings");
      await byId("custom-limit").fill("10");
      await byId("app-settings-done").click();
      await byId("home-new-design").click();
      await tab.locator("canvas:focus").waitFor();
      await byId("insert").click();
      await tab.locator('[data-revision="1"][aria-busy="false"]').waitFor();
      await check("editor");
      for (const menu of ["file", "edit", "view", "help"]) {
        await byId(menu + "-menu").press("Enter");
        await check(menu);
        await tab.keyboard.press("Escape");
      }
      await byId("commands").click();
      await check("commands");
      await byId("command-search").fill("no such command");
      await check("no commands");
      await tab.keyboard.press("Escape");
      await byId("close").click();
      await byId("unsaved").waitFor();
      await check("unsaved");
      await byId("close-cancel").click();
      await byId("help-menu").press("Enter");
      await byId("open-tour").press("Enter");
      await byId("tour-next").waitFor();
      await check("tour");
      await byId("tabbar-new").click();
      await byId("file-search").fill("none");
      await check("no files");
      assert.deepEqual(failures, [], engine + " " + colorScheme + " contrast");
    } finally {
      await tab.close();
    }
  }
}

// Hold focus on an inactive tab's close button while the strip shrinks.
async function dismissResize(browser, engine) {
  for (const locale of ["en", "ar"]) {
    const tab = await browser.newPage({ locale, reducedMotion: "reduce", viewport: { width: 900, height: 660 } });
    const byId = id => tab.getByTestId(id);
    tab.setDefaultTimeout(6000);
    try {
      await tab.route("**/*", localOnly);
      tab.on("pageerror", error => errors.push(error.message));
      await tab.goto(origin);
      await byId("welcome-skip").click();
      for (let count = 1; count <= 3; count++) {
        await byId("home-new-design").click();
        await tab.locator("canvas:focus").waitFor();
        if (count < 3) await byId("tabbar-new").click();
      }
      await byId("help-menu").press("Enter");
      await byId("open-tour").press("Enter");
      await byId("tour-next").waitFor();
      const dismiss = byId(/^dismiss-/).first();
      await dismiss.focus();
      for (const width of [420, 900, 420, 380]) {
        await tab.setViewportSize({ width, height: 660 });
        if (width < 900) await byId("tabbar-scroll").waitFor();
        // Check after the arrow has taken its space and layout has settled.
        await tab.evaluate(() => new Promise(done => setTimeout(done, 200)));
        const [left, right, start, end] = await dismiss.evaluate(button => {
          const box = button.getBoundingClientRect();
          const strip = button.closest("#workspace-tabs").parentElement.getBoundingClientRect();
          return [box.left, box.right, Math.max(0, strip.left), Math.min(innerWidth, strip.right)];
        });
        assert(await dismiss.evaluate(el => el.matches(":focus")));
        assert(left >= start - 1 && right <= end + 1, [engine, locale, width, "clipped", left, right, start, end].join(" "));
      }
      // After leaving the button, the next resize reveals the active tab.
      await tab.setViewportSize({ width: 900, height: 660 });
      await dismiss.focus();
      await byId("tour-next").focus();
      await tab.setViewportSize({ width: 420, height: 660 });
      await tab.waitForFunction(() => {
        const button = document.querySelector('[data-testid^="tab-"][aria-pressed="true"]');
        const box = button.getBoundingClientRect();
        const strip = button.closest("#workspace-tabs").parentElement.getBoundingClientRect();
        return box.left >= strip.left - 1 && box.right <= strip.right + 1;
      }).catch(cause => { throw new Error(engine + " " + locale + " active tab clipped", { cause }); });
      await dismiss.press("Enter");
      await tab.waitForFunction(() => document.querySelectorAll('[data-testid^="dismiss-"]').length === 2);
    } finally {
      await tab.close();
    }
  }
}

async function toolbarTraversal(browser, engine) {
  await interfaceContrast(browser, engine);
  await dismissResize(browser, engine);
  const tab = await browser.newPage({ locale: "en", viewport: { width: 900, height: 660 } });
  tab.setDefaultTimeout(6000);
  const byId = id => tab.getByTestId(id);
  async function traverse(ids) {
    await byId(ids[0]).focus();
    for (const [key, targets] of [["Tab", ids.slice(1)], ["Shift+Tab", ids.slice(0, -1).reverse()]]) {
      for (const id of targets) {
        await tab.keyboard.press(key);
        assert.equal(await tab.evaluate(() => document.activeElement.dataset.testid), id, engine + " " + key + " " + id);
        await tab.waitForFunction(id => {
          const button = document.activeElement;
          if (button.dataset.testid !== id) return false;
          const box = button.getBoundingClientRect();
          const strip = button.closest("#workspace-tabs")?.parentElement.getBoundingClientRect();
          return box.left >= Math.max(0, strip?.left ?? 0) - 1 &&
            box.right <= Math.min(innerWidth, strip?.right ?? innerWidth) + 1;
        }, id).catch(error => { throw new Error(engine + " " + key + " clipped " + id, { cause: error }); });
      }
    }
  }
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", error => errors.push(error.message));
    await tab.goto(origin);
    await byId("welcome-skip").click();
    await byId("home-new-design").click();
    await tab.locator("canvas:focus").waitFor();
    const active = () => tab.locator('button[data-testid^="tab-"][aria-pressed="true"]').getAttribute("data-testid");
    const design = await active();
    await traverse(["home", "open", design, "tabbar-new", "close", "commands",
      "file-menu", "edit-menu", "view-menu", "help-menu", "insert", "save"]);
    await byId("insert").press("Enter");
    await tab.locator('[data-revision="1"][aria-busy="false"]').waitFor();
    await traverse(["insert", "undo", "save"]);
    await byId("undo").press("Enter");
    await tab.locator('[data-revision="2"][aria-busy="false"]').waitFor();
    await traverse(["insert", "redo", "save"]);
    await byId("help-menu").press("Enter");
    await byId("open-tour").press("Enter");
    await byId("tour-next").waitFor();
    await tab.setViewportSize({ width: 420, height: 660 });
    await byId("tabbar-scroll").waitFor();
    await traverse(["home", "open", design, design.replace(/^tab-/, "dismiss-"), await active(),
      "tabbar-new", "close", "tour-prev", "tour-next"]);
  } finally {
    await tab.close();
  }
}

async function dialogTraversal(browser, engine) {
  const tab = await browser.newPage({ locale: "en", viewport: { width: 1050, height: 680 } });
  tab.setDefaultTimeout(6000);
  const byId = id => tab.getByTestId(id);
  async function step(key, id) {
    await tab.keyboard.press(key);
    assert(await byId(id).evaluate(el => el.matches(":focus")), engine + " " + id);
  }
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", error => errors.push(error.message));
    await tab.goto(origin);
    await byId("welcome-skip").waitFor();
    await step("Shift+Tab", "welcome-tour");
    await step("Tab", "welcome-skip");
    await tab.keyboard.press("Enter");
    await byId("home-new-design").click();
    await tab.locator("canvas:focus").waitFor();
    await byId("help-menu").click();
    await byId("help-shortcuts").click();
    await byId("shortcuts-done").waitFor();
    await step("Tab", "shortcut-list");
    await step("Shift+Tab", "shortcuts-done");
    await tab.keyboard.press("Enter");
    await byId("insert").click();
    await tab.locator('[data-revision="1"][aria-busy="false"]').waitFor();
    await byId("close").click();
    await byId("close-cancel").waitFor();
    await step("Tab", "close-save");
    await step("Shift+Tab", "close-cancel");
    await step("Shift+Tab", "close-discard");
    await step("Tab", "close-cancel");
    await tab.keyboard.press("Enter");
    await byId("unsaved").waitFor({ state: "hidden" });
    await tab.locator('[data-revision="1"][data-dirty="true"]').waitFor();
  } finally {
    await tab.close();
  }
}

async function fontRetention(browser, engine) {
  for (const supported of [true, false]) {
    const tab = await browser.newPage({ locale: "en", viewport: { width: 720, height: 660 } });
    tab.setDefaultTimeout(5000);
    try {
      await tab.route("**/*", localOnly);
      await tab.addInitScript(supported => {
        window.requests = 0;
        let held = false;
        Object.defineProperty(navigator, "storage", { value: supported ? {
          persisted: async () => held,
          persist: async () => {
            window.requests++;
            if (window.requests === 1) return false;
            if (window.requests === 2) throw Error("denied");
            return held = true;
          },
        } : {} });
      }, supported);
      await tab.goto(origin);
      await tab.getByTestId("welcome-skip").click();
      await tab.getByTestId("settings-open").click();
      const keep = tab.getByTestId("settings-keep-fonts");
      await tab.getByTestId("font-cache-count").filter({ hasText: "0 fonts" }).waitFor();
      if (!supported) {
        assert.equal(await keep.count(), 0);
        continue;
      }
      await keep.waitFor();
      assert.equal(await tab.evaluate(() => window.requests), 0);
      await keep.focus();
      for (let attempt = 1; attempt <= 2; attempt++) {
        await keep.press("Enter");
        await tab.waitForFunction(n => window.requests === n, attempt);
        await tab.getByTestId("keep-refused").waitFor();
        assert(await keep.evaluate(el => el.matches(":focus")));
      }
      await keep.click();
      await keep.filter({ hasText: "✓  Kept" }).waitFor();
      await tab.getByTestId("keep-refused").waitFor({ state: "hidden" });
      assert.equal(await keep.getAttribute("aria-disabled"), "true");
      await tab.keyboard.press("Escape");
      await tab.getByTestId("settings-open").click();
      await keep.filter({ hasText: "✓  Kept" }).waitFor();
      await keep.press("Enter");
      assert.equal(await tab.evaluate(() => window.requests), 3);
      await tab.getByTestId("settings").screenshot({ path: capture + "/" + engine + "-retention.png" });
    } finally {
      await tab.close();
    }
  }
}

async function settingsTraversal(browser, engine) {
  const tab = await browser.newPage({ locale: "en", viewport: { width: 640, height: 560 } });
  const byId = id => tab.getByTestId(id);
  tab.setDefaultTimeout(5000);
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", error => errors.push(error.message));
    await tab.goto(origin);
    await byId("welcome-skip").click();
    await byId("settings-open").click();
    const order = ["settings-language", "settings-theme", "settings-motion",
      // Only Chromium can ask for installed fonts.
      ...engine === "chromium" ? ["settings-system-fonts"] : [], "settings-online-fonts", "settings-clear-fonts",
      ...await tab.evaluate(() => !!(navigator.storage?.persist && navigator.storage.persisted)) ? ["settings-keep-fonts"] : [], "settings-zoom-speed", "settings-scale",
      "limit-10", "limit-25", "limit-50", "limit-100", "custom-limit", "apply-limit", "reset-limit", "app-settings-done"];
    for (const id of order) {
      assert(await byId(id).evaluate(el => el.matches(":focus")), engine + " " + id);
      if (id !== order.at(-1)) await tab.keyboard.press("Tab");
    }
    for (const id of order.slice(0, -1).reverse()) {
      await tab.keyboard.press("Shift+Tab");
      assert(await byId(id).evaluate(el => el.matches(":focus")), engine + " reverse " + id);
    }
    await tab.keyboard.press("Escape");
    await byId("settings").waitFor({ state: "hidden" });
  } finally {
    await tab.close();
  }
}

async function mirrorSettings(browser, engine) {
  const tab = await browser.newPage({ locale: "ar", viewport: { width: 900, height: 740 } });
  const byId = id => tab.getByTestId(id);
  const mirror = byId("settings-mirror-interface");
  const reset = byId("settings-mirror-reset");
  const language = byId("settings-language");
  async function check(on) {
    await mirror.waitFor();
    const description = byId("mirror-hint");
    assert.equal(await mirror.getAttribute("aria-describedby"), await description.getAttribute("id"));
    assert((await description.innerText()).includes("الإحداثيات"));
    assert.equal(await description.evaluate(el => getComputedStyle(el).direction), "rtl");
    assert(await description.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    assert.equal(await tab.locator("html").getAttribute("lang"), "ar");
    assert.equal(await tab.locator("html").getAttribute("dir"), on ? "rtl" : "ltr");
    for (const label of ["مخصص…", "أدخل عددًا صحيحًا من 1 إلى 1000."]) {
      const text = byId("settings").getByText(label, { exact: true });
      assert.equal(await text.evaluate(el => getComputedStyle(el).direction), "rtl");
      assert.equal(await text.evaluate(el => getComputedStyle(el).textAlign), on ? "right" : "left");
    }
    assert.equal(await byId("custom-limit").evaluate(el => getComputedStyle(el).direction), "ltr");
    if (!on && !(await byId("mirror-error").count())) {
      const hint = byId("settings").getByText("أدخل عددًا صحيحًا من 1 إلى 1000.", { exact: true });
      // The dialog's body scrolls. The hint must fit once reached.
      assert(await hint.evaluate(el => {
        el.scrollIntoView({ block: "nearest" });
        const box = el.getBoundingClientRect();
        const scroller = el.closest("#settings-body").parentElement.getBoundingClientRect();
        return box.top >= scroller.top - 1 && box.bottom <= scroller.bottom + 1;
      }), engine + " clipped Arabic range hint");
    }
    assert.equal(await mirror.getAttribute("aria-pressed"), String(on));
    assert.equal(await reset.count(), on ? 0 : 1);
    for (const [a, b] of [["limit-10", "limit-100"], ["custom-limit", "apply-limit"],
                          ["reset-limit", "app-settings-done"]]) {
      assert.equal((await byId(a).boundingBox()).x > (await byId(b).boundingBox()).x, on, a);
    }
  }
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", error => errors.push(error.message));
    await tab.goto(origin);
    await byId("welcome-skip").click();
    await byId("settings-open").click();
    await check(true);
    await byId("settings").screenshot({ path: capture + "/" + engine + "-mirror.png" });
    await mirror.press("Space");
    await check(false);
    await language.selectOption("en");
    assert.equal(await mirror.count(), 0);
    assert.equal(await byId("mirror-hint").count(), 0);
    await language.selectOption("ar");
    await check(false);
    await byId("app-settings-done").click();
    await reloadApp(tab);
    await byId("settings-open").click();
    await check(false);
    assert(await language.evaluate(el => el.matches(":focus")));
    await tab.keyboard.press("Tab");
    assert(await mirror.evaluate(el => el.matches(":focus")), engine + " language to mirror");
    await tab.keyboard.press("Tab");
    assert(await reset.evaluate(el => el.matches(":focus")));
    await tab.keyboard.down("Enter");
    await check(true);
    assert(await mirror.evaluate(el => el.matches(":focus")));
    await tab.keyboard.down("Enter");
    await check(true);
    await tab.keyboard.up("Enter");
    await mirror.press("Enter");
    await check(false);
    await reset.press("Enter");
    await check(true);
    assert(await mirror.evaluate(el => el.matches(":focus")));
    await reloadApp(tab);
    await byId("settings-open").click();
    await check(true);
    await tab.evaluate(() => {
      Storage.prototype.setItem = () => { throw new Error("Storage unavailable"); };
    });
    await mirror.click();
    await check(false);
    await byId("mirror-error").waitFor();
  } finally {
    await tab.close();
  }
}

async function languageSettings(browser, engine) {
  await localizedWelcome(browser, engine);
  await localizedTour(browser, engine);
  await localizedStatus(browser, engine);
  await workerStartupFailure(browser, engine);
  await localizedOpenFailures(browser, engine);
  await localizedRevision(browser, engine);
  await mirrorEditor(browser, engine);
  await localizedPanels(browser, engine);
  await localizedPanes(browser, engine);
  await localizedLimits(browser, engine);
  await shortSettings(browser, engine);
  await localizedClose(browser, engine);
  const tab = await browser.newPage({ locale: "fr-CA", viewport: { width: 1200, height: 800 } });
  const byId = id => tab.getByTestId(id);
  const field = byId("file-search");
  const choice = byId("settings-language");
  const saved = () => tab.evaluate(() => localStorage.getItem("open-pencil-locale"));
  const { searchLabels, clearLabels, noMatchLabels, recentLabels } = await import("../../app/modules/workspace/web/locale.mjs");
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", error => errors.push(error.message));
    await tab.goto(origin);
    await byId("welcome-skip").click();
    async function checkEmpty(code) {
      const { heading, empty, browser } = recentLabels[code];
      assert.equal(await byId("recent-heading").textContent(), heading);
      assert.equal(await byId("recent-empty-title").textContent(), empty);
      assert.equal(await byId("recent-empty-hint").textContent(), browser);
      assert.equal(await byId("no-matches").count(), 0);
    }
    await checkEmpty("fr");
    await field.fill("draft");
    await byId("settings-open").click();
    const names = JSON.parse(await readFile(capture + "/languages.json", "utf8"));
    assert.deepEqual(await choice.locator("option:enabled").evaluateAll(options =>
      options.map(option => [option.value, option.label])), Object.entries(names));
    assert.equal(await choice.inputValue(), "fr");
    assert.equal(await saved(), null);
    await byId("custom-limit").fill("37");
    for (const [code, label] of Object.entries(searchLabels)) {
      await choice.selectOption(code);
      assert.equal(await saved(), code);
      assert.equal(await tab.locator("html").getAttribute("lang"), code);
      assert.equal(await tab.locator("html").getAttribute("dir"), code === "ar" ? "rtl" : "ltr");
      assert.equal(await choice.inputValue(), code);
      assert.equal(await field.getAttribute("aria-label"), label);
      assert.equal(await field.getAttribute("placeholder"), label);
      assert.equal(await byId("recent-heading").textContent(), recentLabels[code].heading);
      assert.equal(await byId("recent-empty").count(), 0);
      assert.equal(await byId("clear-search").innerText(), clearLabels[code]);
      assert.equal(await byId("clear-search").getAttribute("aria-label"), clearLabels[code]);
      assert.equal(await byId("no-matches").textContent(), noMatchLabels[code].replace("{query}", "draft"));
      assert.equal(await field.inputValue(), "draft");
      assert.equal(await byId("custom-limit").inputValue(), "37");
    }
    await choice.selectOption("pt-BR");
    await tab.screenshot({ path: capture + "/" + engine + "-language.png" });
    await tab.keyboard.press("Escape");
    assert.equal(await field.inputValue(), "draft");
    await byId("clear-search").click();
    await checkEmpty("pt-BR");
    assert.equal(await field.getAttribute("placeholder"), searchLabels["pt-BR"]);
    await reloadApp(tab);
    await byId("settings-open").click();
    assert.equal(await choice.inputValue(), "pt-BR");
    assert.equal(await field.getAttribute("placeholder"), searchLabels["pt-BR"]);
    assert.equal(await byId("custom-limit").inputValue(), "10");
    await tab.evaluate(() => {
      const write = Storage.prototype.setItem;
      Storage.prototype.setItem = function(key, value) {
        if (key !== "open-pencil-locale") return write.call(this, key, value);
        throw new DOMException("Storage full", "QuotaExceededError");
      };
    });
    await choice.selectOption("de");
    await tab.getByText("Sprache konnte nicht gespeichert werden.").waitFor();
    assert.equal(await saved(), "pt-BR");
    assert.equal(await choice.inputValue(), "de");
    assert.equal(await field.getAttribute("placeholder"), searchLabels.de);
    await byId("app-settings-done").click();
    await byId("settings-open").click();
    assert.equal(await tab.getByText("Sprache konnte nicht gespeichert werden.").count(), 0);
    assert.equal(await choice.inputValue(), "de");
    await choice.selectOption("fr");
    assert.equal(await field.getAttribute("placeholder"), searchLabels.fr);
    assert.equal(await saved(), "pt-BR");
    await reloadApp(tab);
    await byId("settings-open").click();
    assert.equal(await choice.inputValue(), "pt-BR");
    assert.equal(await field.getAttribute("placeholder"), searchLabels["pt-BR"]);
    await choice.selectOption("de");
    assert.equal(await saved(), "de");
    await byId("app-settings-done").click();
    await byId("tabbar-new").click();
    assert.equal(await field.getAttribute("placeholder"), searchLabels.de);
    await tab.setViewportSize({ width: 360, height: 640 });
    for (const code of [...Object.keys(recentLabels), "de"]) {
      await byId("settings-open").click();
      await choice.selectOption(code);
      await byId("app-settings-done").click();
      await checkEmpty(code);
      for (const id of ["recent-heading", "recent-empty-title", "recent-empty-hint"]) {
        assert(await byId(id).evaluate(el => el.scrollWidth <= el.clientWidth &&
          el.scrollHeight <= el.clientHeight && el.getBoundingClientRect().right <= innerWidth), code + " " + id);
      }
    }
    await byId("recent-empty").scrollIntoViewIfNeeded();
    await tab.screenshot({ path: capture + "/" + engine + "-recent-empty-de.png" });
    const result = byId("no-matches");
    async function checkWrapped(code, query) {
      await field.fill("  " + query + "  ");
      assert.equal(await result.textContent(), noMatchLabels[code].replace("{query}", () => query));
      await result.scrollIntoViewIfNeeded();
      assert(await result.evaluate(el => {
        const box = el.getBoundingClientRect();
        const range = document.createRange();
        range.selectNodeContents(el);
        const lines = Array.from(range.getClientRects());
        return lines.length > 1 && box.left >= 0 && box.right <= innerWidth &&
          el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight &&
          lines.every(line => line.left >= box.left && line.right <= box.right &&
            line.top >= box.top && line.bottom <= box.bottom);
      }), code + " should wrap the full no-results message");
    }
    await checkWrapped("de", "MiXeD {query} $& <tag> " + "長".repeat(150));
    await tab.getByRole("button", { name: "Löschen", exact: true }).click();
    assert.equal(await field.inputValue(), "");
    await field.fill("Entwurf");
    await byId("no-matches").scrollIntoViewIfNeeded();
    await tab.screenshot({ path: capture + "/" + engine + "-search-de.png" });
    for (const code of ["ja", "ko", "zh-CN"]) {
      await byId("settings-open").click();
      await choice.selectOption(code);
      await byId("app-settings-done").click();
      await checkWrapped(code, "Quarterly marketing website redesign final version");
      if (code === "ja")
        await tab.screenshot({ path: capture + "/" + engine + "-search-ja.png" });
      await checkWrapped(code, "W".repeat(200));
    }
  } finally {
    await tab.close();
  }
}

async function localizedActions(browser, engine) {
  const { homeActions, homeIntro, editLabels } = await import("../../app/modules/workspace/web/locale.mjs");
  const tab = await browser.newPage({ viewport: { width: 320, height: 740 } });
  const byId = id => tab.getByTestId(id);
  const panel = byId("home-actions");
  async function checkIntro(code, picking) {
    const { home, title, newTab, hint } = homeIntro[code];
    assert.equal(await byId("home").textContent(), home);
    assert.equal(await byId("open").textContent(), homeActions[code].open);
    assert.equal(await byId("close").textContent(), homeActions[code].close);
    assert.equal(await byId("close").isDisabled(), !picking);
    for (const [id, label] of [["insert", "+ " + editLabels[code].rectangle], ["undo", editLabels[code].undo], ["redo", editLabels[code].redo]]) {
      assert.equal(await byId(id).textContent(), label);
      assert(await byId(id).isDisabled());
    }
    assert.equal(await byId("tabbar-new").getAttribute("aria-label"), newTab);
    if (picking) assert.equal(await byId("document").textContent(), newTab);
    for (const text of [picking ? newTab : title, hint]) {
      const label = panel.getByText(text, { exact: true });
      assert.equal(await label.count(), 1, code + " " + text);
      assert(await label.evaluate(el => {
        const box = el.getBoundingClientRect(), parent = el.parentElement.getBoundingClientRect();
        return box.width > 0 && box.height > 0 && box.left >= parent.left && box.right <= parent.right &&
          box.right <= innerWidth && el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight;
      }), code + " " + text);
    }
  }
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", error => errors.push(error.message));
    await tab.goto(origin);
    await byId("welcome-skip").click();
    for (const [code, labels] of Object.entries(homeActions)) {
      await byId("settings-open").click();
      await byId("settings-language").selectOption(code);
      await byId("app-settings-done").click();
      await checkIntro(code, false);
      if (code === "de") {
        for (const width of [640, 320]) {
          await tab.setViewportSize({ width, height: 740 });
          const lines = await byId("home-title").evaluate(el => {
            const word = "Arbeitsbereich", start = el.textContent.indexOf(word);
            const range = document.createRange();
            range.setStart(el.firstChild, start);
            range.setEnd(el.firstChild, start + word.length);
            return range.getClientRects().length;
          });
          assert.equal(lines, 1, engine + " German Home at " + width);
          await panel.screenshot({ path: capture + "/" + engine + "-home-de-" + width + ".png" });
        }
      }
      for (const name of [labels.newDesign, labels.open, labels.settings, labels.tour]) {
        const action = byId("recent-files-home").getByRole("button", { name, exact: true });
        assert.equal(await action.count(), 1, code + " " + name);
        assert(await action.evaluate(el => {
          const box = el.getBoundingClientRect(), parent = el.parentElement.getBoundingClientRect();
          return box.left >= parent.left && box.right <= parent.right && box.right <= innerWidth &&
            box.top >= parent.top && box.bottom <= parent.bottom &&
            el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight;
        }), code + " " + name);
      }
      if (code === "fr") await tab.screenshot({ path: capture + "/" + engine + "-actions.png" });
    }
    const ready = tab.locator('[data-revision="0"][aria-busy="false"]');
    const pending = tab.waitForEvent("filechooser");
    await panel.getByRole("button", { name: "打开…", exact: true }).click();
    await (await pending).setFiles(fixture);
    await ready.waitFor();
    await byId("document").filter({ hasText: "gold-preview.fig" }).waitFor({ state: "attached" });
    await byId("tabbar-new").click();
    await checkIntro("zh-CN", true);
    await panel.getByRole("button", { name: "新建设计", exact: true }).click();
    await ready.waitFor();
    assert.equal(await byId(/^tab-/).count(), 2);
    await byId("document").filter({ hasText: "Untitled" }).waitFor({ state: "attached" });
    await byId("tabbar-new").click();
    await tab.setViewportSize({ width: 880, height: 840 });
    await byId("file-search").fill("draft");
    await byId("tabbar-new").click();
    const picker = byId("recent-files-home");
    await picker.getByRole("button", { name: homeActions["zh-CN"].settings, exact: true }).click();
    await byId("settings-language").selectOption("pl");
    await byId("app-settings-done").click();
    await checkIntro("pl", true);
    const tabs = byId(/^tab-/);
    await checkSelectedTab(tab, engine);
    const names = await tabs.allTextContents();
    assert(names[0].includes("gold-preview.fig") && names[1].includes("Untitled"), names);
    assert.deepEqual(names.slice(2), ["Nowa karta", "Nowa karta"]);
    await tab.setViewportSize({ width: 1360, height: 800 });
    await tabs.nth(2).click();
    assert.equal(await byId("file-search").inputValue(), "draft");
    await byId("toolbar").screenshot({ path: capture + "/" + engine + "-tabs-pl.png" });
    for (const [width, code, extra] of [[710, "en", 1], [710, "pl", 0], [1024, "fr", 4]]) {
      await tab.setViewportSize({ width, height: 840 });
      for (let i = 0; i < extra; i++) await byId("tabbar-new").click();
      await byId("settings-open").click();
      await byId("settings-language").selectOption(code);
      await byId("app-settings-done").click();
      await checkSelectedTab(tab, engine);
    }
    await picker.getByRole("button", { name: homeActions.fr.tour, exact: true }).click();
    await byId("tour-next").waitFor();
  } finally {
    await tab.close();
  }
}

async function localizedToolbar(browser, engine) {
  const tab = await browser.newPage({ locale: "fr-FR", viewport: { width: 1024, height: 800 } });
  const byId = id => tab.getByTestId(id);
  const bar = byId("toolbar");
  const button = name => bar.getByRole("button", { name, exact: true });
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", error => errors.push(error.message));
    await tab.goto(origin);
    await byId("welcome-skip").click();
    assert.equal(await byId("open").textContent(), "Ouvrir…");
    assert(await button("Fermer").isDisabled());
    const pending = tab.waitForEvent("filechooser");
    await button("Ouvrir…").click();
    await (await pending).setFiles(fixture);
    await tab.locator('[data-revision="0"][aria-busy="false"]').waitFor();
    await byId("insert").click();
    await tab.locator('[data-revision="1"][aria-busy="false"]').waitFor();
    const revision = n => tab.locator(`[data-revision="${n}"][aria-busy="false"]`).waitFor();
    assert.equal(await byId("undo").textContent(), "Annuler");
    assert(await button("Rétablir").isDisabled());
    await button("Annuler").click();
    await revision(2);
    assert(await button("Annuler").isDisabled());
    await button("Rétablir").click();
    await revision(3);
    await byId("commands").click();
    await byId("command-search").fill("Annuler");
    await byId("palette-undo").click();
    await revision(4);
    await tab.getByLabel("Dessin").press("Control+y");
    await revision(5);
    assert.equal(await byId("view-menu").textContent(), "Affichage");
    await button("Affichage").press("Enter");
    const menu = tab.getByRole("menu", { name: "Affichage" });
    await menu.waitFor();
    assert.deepEqual(await menu.getByRole("menuitem").allTextContents(),
      ["Zoom 100 %", "Ajuster à l'écran", "Zoom sur la sélection", "Zoom avant", "Zoom arrière", "Zoom sur le cadre précédent", "Zoom sur le cadre suivant", "Page précédente", "Page suivante", "Basculer l’interface", "Diviser à droite", "Diviser vers le bas"]);
    await tab.keyboard.press("ArrowDown");
    await tab.locator('[data-testid="zoom-fit"]:focus').waitFor();
    await menu.screenshot({ path: capture + "/" + engine + "-view-fr.png" });
    await tab.keyboard.press("Escape");
    await tab.locator('[data-testid="view-menu"]:focus').waitFor();
    await byId("commands").click();
    const guide = byId("palette");
    assert.equal(await guide.getAttribute("aria-label"), "Palette de commandes");
    const query = guide.getByRole("searchbox", { name: "Rechercher des commandes" });
    assert.equal(await query.getAttribute("placeholder"), "Saisissez une commande ou recherchez…");
    await query.fill("zzzzzzzz");
    await guide.getByText("Aucune commande trouvée.", { exact: true }).waitFor();
    await guide.screenshot({ path: capture + "/" + engine + "-empty-fr.png" });
    await query.fill("raccourcis");
    await byId("palette-help-shortcuts").click();
    await byId("shortcuts-done").waitFor();
    assert.equal(await guide.getAttribute("aria-label"), "Raccourcis clavier");
    assert.equal(await byId("shortcuts-done").textContent(), "Terminé");
    await guide.screenshot({ path: capture + "/" + engine + "-help-fr.png" });
    const list = byId("shortcut-list");
    assert.equal(await list.getByText("Diviser à droite", { exact: true }).count(), 1);
    assert.equal(await list.getByText("Annuler", { exact: true }).count(), 1);
    const redoKeys = await list.getByText("Rétablir", { exact: true })
      .evaluateAll(labels => labels.map(label => label.nextElementSibling.textContent));
    assert.deepEqual(redoKeys, ["Cmd + Shift + Z", "Cmd + Y"]);
    await byId("shortcuts-done").click();
    await bar.screenshot({ path: capture + "/" + engine + "-toolbar-fr.png" });
    await byId("commands").click();
    await byId("command-search").fill("Diviser à droite");
    await byId("palette-split-right").click();
    await tab.getByRole("separator", { name: "Redimensionner les vues" }).waitFor();
    await button("Fermer").click();
    await byId("close-cancel").click();
    assert((await byId("document").textContent()).includes("gold-preview.fig"));
    await button("Fermer").click();
    await byId("close-discard").click();
    await byId("file-search").waitFor();
    assert(await button("Fermer").isDisabled());
  } finally {
    await tab.close();
  }
}

async function narrowViewSearch(browser, engine) {
  for (const [locale, label] of [["de", "Nach rechts teilen"], ["es", "Dividir a la derecha"]]) {
    const tab = await browser.newPage({ locale, viewport: { width: 320, height: 740 } });
    const byId = id => tab.getByTestId(id);
    try {
      await tab.route("**/*", localOnly);
      tab.on("pageerror", error => errors.push(error.message));
      await tab.goto(origin);
      await byId("welcome-skip").click();
      await byId("home-new-design").click();
      await byId("commands").click();
      await byId("command-search").fill(label);
      const split = byId("palette-split-right");
      await split.waitFor();
      assert(await split.evaluate(el => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight), locale);
      await split.screenshot({ path: capture + "/" + engine + "-split-" + locale + ".png" });
      await split.click();
      await tab.getByRole("separator", { name: locale === "de" ? "Ansichtsgrößen ändern" : "Cambiar tamaño de las vistas" }).waitFor();
    } finally {
      await tab.close();
    }
  }
}

async function mirrorCopyFooter(browser, engine) {
  const profile = await browser.browserType().launchPersistentContext("", {
    locale: "ar", viewport: { width: 1100, height: 780 },
  });
  const tab = profile.pages()[0] ?? await profile.newPage();
  const byId = id => tab.getByTestId(id);
  const board = tab.locator("[data-page]");
  const footer = tab.locator(".home .inspector");
  const copies = footer.locator(".copies");
  const link = footer.getByRole("link");
  const output = footer.locator("output");
  async function check(mirrored) {
    const select = await copies.boundingBox(), download = await link.boundingBox();
    assert.equal(select.x > download.x, mirrored);
    for (const box of [select, download]) {
      assert(box.x >= 0 && box.x + box.width <= 320 && box.y >= 0 && box.y + box.height <= 640);
    }
    assert(await footer.evaluate(el => el.scrollHeight <= el.clientHeight && el.scrollWidth <= el.clientWidth));
  }
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", error => errors.push(error.message));
    await tab.goto(origin);
    await byId("welcome-skip").click();
    await byId("home-new-design").click();
    await tab.locator('[data-revision="0"][aria-busy="false"]').waitFor();
    const bounds = await board.boundingBox();
    for (const n of [1, 2]) {
      await byId("insert").click();
      await tab.locator(`[data-revision="${n}"][aria-busy="false"]`).waitFor();
      await byId("save").click();
      await tab.locator(`[data-saved="${n}"][aria-busy="false"]`).waitFor();
    }
    const checkDownload = async mirrored => {
      await checkLayerIcon(tab, mirrored, false);
      const download = tab.locator(".inspector a");
      await download.waitFor();
      const box = await download.boundingBox(), selector = await tab.locator(".copies").boundingBox();
      assert(box.width < selector.width);
      const offset = mirrored ? selector.x + selector.width - box.x - box.width : box.x - selector.x;
      assert(Math.abs(offset) < 1, engine + " inspector download alignment");
    };
    await checkDownload(true);
    await byId("home").click();
    await tab.setViewportSize({ width: 320, height: 640 });
    await link.waitFor();
    await check(true);
    await tab.evaluate(() => {
      const keys = IDBObjectStore.prototype.getAllKeys;
      IDBObjectStore.prototype.getAllKeys = function () {
        IDBObjectStore.prototype.getAllKeys = keys;
        throw Error("StorageUnavailable".repeat(12));
      };
      window.dispatchEvent(new StorageEvent("storage", { key: "pencil.recent" }));
    });
    await output.filter({ hasText: "StorageUnavailable" }).waitFor();
    await check(true);
    assert(await output.evaluate(el => el.scrollHeight > el.clientHeight && el.scrollWidth <= el.clientWidth));
    await footer.screenshot({ path: capture + "/" + engine + "-footer-ar.png" });
    await output.focus();
    await tab.keyboard.press("End");
    await tab.waitForFunction(el => el.scrollTop > 0, await output.elementHandle());
    await copies.selectOption("1");
    await link.waitFor();
    const href = await link.getAttribute("href");
    await byId("settings-open").click();
    await byId("settings-mirror-interface").click();
    await byId("app-settings-done").click();
    await check(false);
    assert.equal(await copies.inputValue(), "1");
    assert.equal(await link.getAttribute("href"), href);
    const pending = tab.waitForEvent("download");
    await link.click();
    const file = capture + "/" + engine + "-footer.fig";
    await (await pending).saveAs(file);
    await tab.setViewportSize({ width: 1100, height: 780 });
    const choosing = tab.waitForEvent("filechooser");
    await byId("open").click();
    await (await choosing).setFiles(file);
    await tab.locator('[data-revision="0"][aria-busy="false"]').waitFor();
    await checkDownload(false);
    assert.deepEqual(await board.boundingBox(), bounds);
    assert.equal((await board.getAttribute("data-children")).split(",").length, 1);
  } finally {
    await profile.close();
  }
}

async function localizedCopyFailures(browser, engine) {
  const { documentErrors } = await import("../../app/modules/workspace/web/locale.mjs");
  const profile = await browser.browserType().launchPersistentContext("", {
    locale: "fr", viewport: { width: 1200, height: 760 },
  });
  const tab = profile.pages()[0] ?? await profile.newPage();
  const byId = id => tab.getByTestId(id);
  const board = tab.locator("[data-page]");
  const output = tab.locator("output");
  const ready = n => tab.locator(`[data-revision="${n}"][aria-busy="false"]`).waitFor();
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", error => errors.push(error.message));
    await tab.goto(origin);
    await byId("welcome-skip").click();
    await byId("home-new-design").click();
    await ready(0);
    await byId("insert").click();
    await ready(1);
    await abortNextCopy(tab);
    await byId("close").click();
    await byId("close-save").click();
    await tab.getByText(/Write cancelled/).waitFor();
    assert.equal(await output.textContent(), documentErrors.fr.write + " Write cancelled");
    assert.equal(await board.getAttribute("data-dirty"), "true");
    await tab.locator("aside").last().screenshot({ path: capture + "/" + engine + "-failed-fr.png" });
    await byId("commands").click();
    await byId("palette-settings").click();
    for (const [code, labels] of Object.entries(documentErrors)) {
      await byId("settings-language").selectOption(code);
      assert.equal(await output.textContent(), labels.write + " Write cancelled");
    }
    await byId("settings-language").selectOption("de");
    await byId("app-settings-done").click();
    await byId("save").click();
    await tab.getByText("Kopie gespeichert · Revision 1").waitFor();
    assert.equal(await board.getAttribute("data-dirty"), "false");
    await byId("insert").click();
    await ready(2);
    // Fail only the list read after IndexedDB has committed the second copy.
    await tab.evaluate(() => {
      const keys = IDBObjectStore.prototype.getAllKeys;
      IDBObjectStore.prototype.getAllKeys = function () {
        IDBObjectStore.prototype.getAllKeys = keys;
        throw Error("list unavailable");
      };
    });
    await byId("save").click();
    await tab.getByText(/list unavailable/).waitFor();
    await ready(2);
    assert.equal(await output.textContent(), documentErrors.de.refresh + " list unavailable");
    assert.equal(await board.getAttribute("data-dirty"), "false");
    assert.equal(await board.getAttribute("data-saved"), "2");
    await reloadApp(tab);
    await tab.setViewportSize({ width: 320, height: 640 });
    const copies = tab.locator("select.copies");
    await copies.waitFor();
    const failRead = method => tab.evaluate(method => {
      const original = IDBObjectStore.prototype[method];
      IDBObjectStore.prototype[method] = function () {
        IDBObjectStore.prototype[method] = original;
        throw Error("IndexedDBBlockedForThisOrigin");
      };
    }, method);
    await failRead("getAllKeys");
    await byId("file-actions-0").click();
    await byId("recent-menu-remove").click();
    await tab.getByText(/IndexedDBBlockedForThisOrigin/).waitFor();
    assert.equal(await output.textContent(), documentErrors.de.recent + " IndexedDBBlockedForThisOrigin");
    const footer = tab.locator("aside").last();
    assert(await footer.evaluate(el => el.scrollWidth <= el.clientWidth &&
      el.querySelector("output").getBoundingClientRect().top >= el.getBoundingClientRect().top));
    await failRead("getAllKeys");
    await tab.evaluate(() => window.dispatchEvent(new StorageEvent("storage", { key: "pencil.recent" })));
    await tab.getByText(documentErrors.de.storage + " IndexedDBBlockedForThisOrigin", { exact: true }).waitFor();
    await failRead("get");
    await copies.selectOption("1");
    await tab.getByText(documentErrors.de.read + " IndexedDBBlockedForThisOrigin", { exact: true }).waitFor();
    assert(await tab.locator("aside a").isHidden());
    await copies.selectOption("2");
    const downloading = tab.waitForEvent("download");
    await tab.getByRole("link", { name: "FIG herunterladen" }).click();
    const file = capture + "/" + engine + "-recovered.fig";
    await (await downloading).saveAs(file);
    const choosing = tab.waitForEvent("filechooser");
    await byId("open").click();
    await (await choosing).setFiles(file);
    await ready(0);
    assert.equal((await board.getAttribute("data-children")).split(",").length, 2);
  } finally {
    await profile.close();
  }
}

async function holdNextSave(tab) {
  await tab.evaluate(() => {
    const post = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (message, ...args) {
      if (message.op !== "save") return post.call(this, message, ...args);
      Worker.prototype.postMessage = post;
      window.resumeSave = () => post.call(this, message, ...args);
    };
  });
}

async function localizedFiles(browser, engine) {
  // Like paletteClose, use a disposable profile for IndexedDB File writes in WebKit.
  const profile = await browser.browserType().launchPersistentContext("", {
    locale: "fr-FR", viewport: { width: 1280, height: 800 },
  });
  const tab = profile.pages()[0] ?? await profile.newPage();
  const byId = id => tab.getByTestId(id);
  const palette = byId("palette");
  const search = byId("command-search");
  const run = async (label, id) => {
    await byId("commands").click();
    await search.fill(label);
    assert.equal(await search.getAttribute("aria-activedescendant"), "choice-" + id);
    await search.press("Enter");
  };
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", error => errors.push(error.message));
    await tab.goto(origin);
    await byId("welcome-skip").click();
    await byId("home-new-design").click();
    await byId("commands").click();
    assert.equal(await byId("save").textContent(), "Enregistrer une copie");
    assert.deepEqual((await palette.getByRole("option").allTextContents()).slice(0, 8),
      ["Nouveau designCmd + N", "Nouvel ongletCmd + T", "Ouvrir…Cmd + O", "Enregistrer une copieCmd + S",
       "Fermer l’ongletCmd + W", "Onglet précédentCtrl + Shift + Tab", "Onglet suivantCtrl + Tab", "Paramètres…Cmd + ,"]);
    for (const heading of ["Fichier", "Édition"])
      assert(await palette.getByText(heading, { exact: true }).isVisible());
    await palette.screenshot({ path: capture + "/" + engine + "-files-fr.png" });
    await search.fill("zoom");
    await palette.getByText("Affichage", { exact: true }).waitFor();
    await search.fill("raccourcis");
    await palette.getByText("Aide", { exact: true }).waitFor();
    await search.press("Escape");
    await byId("insert").click();
    await tab.locator('[data-revision="1"][aria-busy="false"]').waitFor();
    assert.equal(await byId("document").innerText(), "Untitled.fig • Non enregistré");
    await run("Enregistrer une copie", "save-copy");
    await tab.locator('[data-saved="1"]').waitFor();
    const copies = tab.locator("select.copies");
    assert.equal(await copies.getAttribute("aria-label"), "Copies enregistrées");
    await tab.getByText("Copie enregistrée · révision 1").waitFor();
    await byId("insert").click();
    await tab.locator('[data-revision="2"][aria-busy="false"]').waitFor();
    await byId("save").click();
    await tab.getByText("Copie enregistrée · révision 2").waitFor();
    assert.equal(await copies.inputValue(), "2");
    await copies.selectOption("1");
    const link = tab.getByRole("link", { name: "Télécharger FIG" });
    await link.waitFor();
    assert.equal(await link.getAttribute("download"), "Untitled copie.fig");
    const href = await link.getAttribute("href");
    assert.equal(await byId("document").innerText(), "Untitled.fig · Enregistré");
    await run("Paramètres", "settings");
    const { copyLabels } = await import("../../app/modules/workspace/web/locale.mjs");
    for (const [code, labels] of Object.entries(copyLabels)) {
      await byId("settings-language").selectOption(code);
      assert.equal(await copies.inputValue(), "1");
      assert.equal(await tab.locator(".copies-heading").textContent(), labels.heading);
      assert.equal(await tab.locator(".copies-hint").textContent(), labels.hint);
      assert.equal(await tab.locator("output").textContent(), labels.saved.replace("{revision}", (2).toLocaleString(code)));
      assert.equal(await tab.locator("aside a").getAttribute("href"), href);
    }
    await byId("settings-language").selectOption("de");
    await byId("app-settings-done").click();
    assert.equal(await byId("save").textContent(), "Kopie speichern");
    await tab.getByText("Kopie gespeichert · Revision 2").waitFor();
    assert.equal(await copies.getAttribute("aria-label"), "Gespeicherte Kopien");
    assert.equal(await copies.inputValue(), "1");
    assert.deepEqual(await copies.locator("option").allTextContents(), ["Kopie 2", "Kopie 1"]);
    const translated = tab.getByRole("link", { name: "FIG herunterladen" });
    assert.equal(await translated.getAttribute("href"), href);
    assert.equal(await translated.getAttribute("download"), "Untitled copie.fig");
    await tab.locator("aside").last().screenshot({ path: capture + "/" + engine + "-copies-de.png" });
    const downloading = tab.waitForEvent("download");
    await translated.click();
    const file = await downloading;
    assert.equal(file.suggestedFilename(), "Untitled copie.fig");
    const downloaded = capture + "/" + engine + "-selected.fig";
    await file.saveAs(downloaded);
    assert.equal(await byId("document").innerText(), "Untitled.fig · Gespeichert");
    await run("Tab schließen", "close-tab");
    const choosing = tab.waitForEvent("filechooser");
    await byId("open").click();
    await (await choosing).setFiles(downloaded);
    await tab.locator('[data-revision="0"][aria-busy="false"]').waitFor();
    assert.equal(await tab.locator("[data-page]").getAttribute("data-children"), "4242:1");
    await byId("close").click();
    await byId("recent-1").click();
    await tab.locator('[data-revision="0"][aria-busy="false"]').waitFor();
    assert.equal(await byId("document").innerText(), "Untitled copie.fig · Gespeichert");
    assert.equal(await tab.locator("[data-page]").getAttribute("data-dirty"), "false");
    assert.equal(await tab.locator("[data-page]").getAttribute("data-children"), "4242:1");
    await byId("insert").click();
    await tab.locator('[data-revision="1"][aria-busy="false"]').waitFor();
    await holdNextSave(tab);
    await byId("save").click();
    await tab.waitForFunction(() => typeof window.resumeSave === "function");
    await byId("commands").click();
    await byId("palette-settings").click();
    await byId("settings-language").selectOption("ja");
    await byId("app-settings-done").click();
    await tab.evaluate(() => window.resumeSave());
    await tab.locator('a[download="Untitled copie Kopie.fig"]').waitFor();
    await byId("home").click();
    await byId("recent-3").getByText("Untitled copie Kopie.fig", { exact: true }).waitFor();
    await tab.screenshot({ path: capture + "/" + engine + "-copy-names.png" });
    await reloadApp(tab);
    await byId("recent-1").getByText("Untitled copie.fig", { exact: true }).waitFor();
    await byId("recent-3").click();
    await tab.locator('[data-revision="0"][aria-busy="false"]').waitFor();
    assert.match(await byId("document").innerText(), /^Untitled copie Kopie\.fig/);
  } finally {
    await profile.close();
  }
}

async function mobileFiles(browser, engine) {
  for (const locale of ["de", "ar"]) {
    const touch = locale === "ar";
    const tab = await browser.newPage({ locale, hasTouch: touch, viewport: { width: 360, height: 720 } });
    tab.setDefaultTimeout(4500);
    const { fileLabels, homeActions, homeIntro, viewLabels } = await import("../../app/modules/workspace/web/locale.mjs");
    const byId = id => tab.getByTestId(id);
    const label = fileLabels[locale].split("|");
    const hud = tab.locator(".mobile-history");
    const button = hud.getByRole("button", { name: label[0], exact: true });
    const menu = hud.getByRole("menu", { name: label[0], exact: true });
    const item = id => menu.locator('[data-action="' + id + '"]');
    const press = control => touch ? control.tap() : control.press("Enter");
    try {
      await tab.route("**/*", localOnly);
      tab.on("pageerror", e => errors.push(e.message));
      await tab.goto(origin);
      await byId("welcome-skip").click();
      await byId("home-new-design").click();
      await tab.locator("canvas:focus").waitFor();
      await press(byId("insert"));
      await tab.locator('[data-revision="1"][aria-busy="false"]').waitFor();
      await press(button);
      await menu.waitFor();
      assert.deepEqual(await menu.getByRole("menuitem").allTextContents(),
        [homeIntro[locale].newTab, homeActions[locale].open, label[7], viewLabels[locale].split("|")[2]]);
      for (const size of ["", "150%"]) {
        await tab.evaluate(value => { document.documentElement.style.fontSize = value; }, size);
        const fonts = await menu.getByRole("menuitem").evaluateAll(items => items.map(el => getComputedStyle(el).fontSize));
        assert.deepEqual(fonts, Array(4).fill("13px"), engine + " " + locale + " " + (size || "default"));
      }
      await tab.evaluate(() => { document.documentElement.style.fontSize = ""; });
      assert(await item("new-tab").evaluate(el => el.matches(":focus")));
      await tab.keyboard.press("ArrowUp");
      assert(await item("zoom-fit").evaluate(el => el.matches(":focus")));
      await tab.screenshot({ path: capture + "/" + engine + "-mobile-file-" + locale + ".png" });
      await tab.keyboard.press("Escape");
      assert(await button.evaluate(el => el.matches(":focus")));
      await tab.keyboard.down("Enter");
      await item("new-tab").waitFor();
      await tab.keyboard.down("Enter");
      await tab.keyboard.up("Enter");
      assert(await item("new-tab").evaluate(el => el.matches(":focus")));
      await tab.keyboard.press("Control+k");
      await byId("command-search").waitFor();
      await tab.keyboard.press("Escape");
      await tab.locator(".mobile-file:focus").waitFor();
      await button.click();
      await button.click();
      await menu.waitFor({ state: "hidden" });
      await press(tab.locator(".drawer button").first());
      const zoom = tab.locator(".single-zoom select");
      const percent = zoom.locator("option:checked");
      await zoom.selectOption("2");
      await percent.filter({ hasText: "200%" }).waitFor({ state: "attached" });
      await press(button);
      await press(item("zoom-fit"));
      await percent.filter({ hasText: "100%" }).waitFor({ state: "attached" });
      await press(button);
      const chooser = tab.waitForEvent("filechooser");
      await press(item("open"));
      await (await chooser).setFiles([]);
      await menu.waitFor({ state: "hidden" });
      assert.equal(await tab.locator('[data-dirty="true"]').count(), 1);
      if (engine === "chromium") {
        await press(button);
        await press(item("save-copy"));
        await tab.locator('[data-saved="1"][aria-busy="false"]').waitFor();
      }
      await press(button);
      await press(item("new-tab"));
      await byId("home-open").waitFor();
      await byId("close").click();
      await tab.locator('[data-revision="1"]').waitFor();
      await press(button);
      await tab.setViewportSize({ width: 900, height: 720 });
      await tab.locator("canvas:focus").waitFor();
      await menu.waitFor({ state: "hidden" });
    } finally {
      await tab.close();
    }
  }
}

async function mobileHistory(browser, engine) {
  for (const locale of ["de", "ar"]) {
    const touch = locale === "ar";
    const tab = await browser.newPage({ locale, hasTouch: touch, viewport: { width: 360, height: 720 } });
    tab.setDefaultTimeout(5000);
    const byId = id => tab.getByTestId(id);
    const hud = tab.locator(".mobile-history");
    const { editLabels } = await import("../../app/modules/workspace/web/locale.mjs");
    const action = id => hud.getByRole("button", { name: editLabels[locale][id], exact: true });
    const undo = action("undo"), redo = action("redo");
    const press = button => touch ? button.tap() : button.press("Enter");
    const idle = async (revision, canUndo, canRedo) => {
      await tab.locator(`[aria-busy="false"][data-revision="${revision}"]`).waitFor();
      assert.equal(await undo.isEnabled(), canUndo);
      assert.equal(await redo.isEnabled(), canRedo);
      assert.equal(await byId("undo").isEnabled(), canUndo);
      assert.equal(await byId("redo").isEnabled(), canRedo);
    };
    try {
      await tab.route("**/*", localOnly);
      tab.on("pageerror", e => errors.push(e.message));
      await tab.goto(origin);
      await byId("welcome-skip").click();
      await byId("home-new-design").click();
      await hud.waitFor();
      await idle(0, false, false);
      assert.equal((await undo.boundingBox()).x > (await redo.boundingBox()).x, touch);
      await press(byId("insert"));
      await idle(1, true, false);
      await press(undo);
      await idle(2, false, true);
      await press(redo);
      await idle(3, true, false);
      await press(tab.locator(".drawer button").first());
      await press(tab.locator(".layers button").first());
      await tab.locator('.layers button[aria-pressed="true"]').waitFor();
      await press(tab.locator(".drawer button").last());
      const field = tab.getByRole("spinbutton").first();
      await field.fill("79");
      if (touch) await undo.tap();
      else await undo.press("Enter");
      await idle(5, true, true);
      assert.equal(await field.inputValue(), "16");
      await tab.screenshot({ path: capture + "/" + engine + "-hud-" + locale + ".png" });
      await redo.focus();
      await tab.setViewportSize({ width: 360, height: 390 });
      await hud.waitFor({ state: "hidden" });
      await tab.locator("canvas:focus").waitFor();
      await tab.setViewportSize({ width: 360, height: 720 });
      await hud.waitFor();
      await redo.focus();
      await tab.setViewportSize({ width: 768, height: 720 });
      await hud.waitFor({ state: "hidden" });
      await tab.locator("canvas:focus").waitFor();
    } finally {
      await tab.close();
    }
  }
}

async function drawerHeight(browser, engine) {
  const tab = await browser.newPage({ locale: "de", viewport: { width: 390, height: 720 } });
  tab.setDefaultTimeout(5000);
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", e => errors.push(e.message));
    await tab.goto(origin);
    await tab.getByTestId("welcome-skip").click();
    await tab.getByTestId("home-new-design").click();
    await tab.locator("canvas:focus").waitFor();
    const grip = tab.getByRole("slider", { name: "Navigation der mobilen Seitenleiste" });
    const expect = async (level, top) => {
      assert.equal(await grip.getAttribute("aria-valuenow"), String(level));
      const box = await grip.boundingBox();
      assert(Math.abs(box.y - top) < 2, JSON.stringify(box));
    };
    const drag = async (dy, cancel = false, slow = false) => {
      const { x, y } = await grip.boundingBox();
      await tab.mouse.move(x + 80, y + 8);
      await tab.mouse.down();
      await tab.mouse.move(x + 100, y + 8 + dy, { steps: 6 });
      // Let the velocity sample expire to isolate the distance threshold.
      if (slow) await tab.waitForTimeout(150);
      if (cancel) await tab.keyboard.press("Escape");
      await tab.mouse.up();
    };
    await expect(0, 656);
    await drag(-90, true);
    await expect(0, 656);
    await drag(-30, false, true);
    await expect(0, 656);
    await drag(-31, false, true);
    await expect(1, 411);
    await drag(-90);
    await expect(2, 94);
    await drag(90, true);
    await expect(2, 94);
    await tab.getByTestId("insert").click();
    await tab.locator('[data-revision="1"][aria-busy="false"]').waitFor();
    await tab.evaluate(() => {
      const add = IDBObjectStore.prototype.add;
      IDBObjectStore.prototype.add = function () {
        IDBObjectStore.prototype.add = add;
        throw Error("Write cancelled");
      };
    });
    const readable = async selector => {
      const output = tab.locator(selector);
      await output.waitFor();
      assert(await output.evaluate(el => {
        const box = el.getBoundingClientRect(), panel = el.parentElement.getBoundingClientRect();
        return box.top >= panel.top && box.bottom <= panel.bottom && box.bottom <= innerHeight &&
          box.height + 0.5 >= parseFloat(getComputedStyle(el).lineHeight);
      }), engine + " clipped " + selector);
    };
    await tab.getByTestId("save").click();
    await readable("output.error");
    assert((await tab.locator("output.error").textContent()).includes("Write cancelled"));
    assert.equal(await tab.locator('[data-dirty="true"]').count(), 1);
    await expect(2, 94);
    await tab.screenshot({ path: capture + "/" + engine + "-drawer-error.png" });
    if (engine === "chromium") {
      await tab.getByTestId("save").click();
      await readable("output.saved");
      await expect(2, 94);
    }
    await tab.locator(".drawer button").last().click();
    await expect(2, 94);
    await tab.screenshot({ path: capture + "/" + engine + "-drawer-full.png" });
    await drag(90);
    await expect(1, 411);
    await drag(90);
    await expect(0, 656);
    await grip.press("ArrowUp");
    await expect(1, 411);
    await tab.locator("#design-panel").waitFor();
    await grip.press("End");
    await expect(2, 94);
    await grip.press("Home");
    await expect(0, 656);
    assert.equal(await tab.locator('[data-revision="1"]').count(), 1);
  } finally {
    await tab.close();
  }
}

async function compactDrawer(browser, engine) {
  for (const locale of ["de", "ar"]) {
    const touch = locale === "ar";
    const tab = await browser.newPage({ locale, hasTouch: touch, viewport: { width: 320, height: 640 } });
    tab.setDefaultTimeout(5000);
    const byId = id => tab.getByTestId(id);
    const canvas = tab.locator("canvas[tabindex]").first();
    const controls = tab.locator(".drawer button");
    const layers = controls.first(), design = controls.last();
    const press = button => touch ? button.tap() : button.press("Enter");
    try {
      await tab.route("**/*", localOnly);
      tab.on("pageerror", e => errors.push(e.message));
      await tab.goto(origin);
      await byId("welcome-skip").click();
      await byId("home-new-design").click();
      await tab.locator("canvas:focus").waitFor();
      const closed = await canvas.boundingBox();
      assert(closed && closed.width >= 319 && closed.height > 400, JSON.stringify(closed));
      assert.equal(await tab.locator("aside:visible").count(), 0);
      assert.equal((await layers.boundingBox()).x > (await design.boundingBox()).x, touch);
      await press(byId("insert"));
      await tab.locator('[data-revision="1"][aria-busy="false"]').waitFor();
      await press(byId("insert"));
      await tab.locator('[data-revision="2"][aria-busy="false"]').waitFor();
      await press(layers);
      await tab.locator(".layers button").first().waitFor();
      if (!touch) {
        await tab.locator("#layer-panel:focus").waitFor();
        await tab.keyboard.press("Tab");
        await tab.locator("#layer-panel select:focus").waitFor();
        const first = tab.locator(".layers button").first();
        await first.press("Enter");
        await tab.locator('.layers button:first-child[aria-pressed="true"]').waitFor();
        assert(await first.evaluate(el => el.matches(":focus")), engine + " layer focus");
        await tab.keyboard.press("Escape");
        await tab.locator('.drawer button:focus').waitFor();
        await press(layers);
      }
      assert.equal(await layers.getAttribute("aria-expanded"), "true");
      assert((await canvas.boundingBox()).height < closed.height);
      await press(design);
      const field = tab.getByRole("spinbutton").first();
      await field.fill("79");
      await field.press("Enter");
      await tab.locator('[data-revision="3"][aria-busy="false"]').waitFor();
      assert.equal(await field.inputValue(), "79");
      assert.equal(await layers.getAttribute("aria-expanded"), "false");
      await tab.screenshot({ path: capture + "/" + engine + "-drawer-" + locale + ".png" });
      await field.press("Escape");
      assert(await design.evaluate(el => el.matches(":focus")));
      assert.equal(await design.getAttribute("aria-expanded"), "false");
      await tab.setViewportSize({ width: 768, height: 640 });
      await tab.locator("canvas:focus").waitFor();
      assert.equal(await tab.locator("aside:visible").count(), 2);
      await field.focus();
      await tab.setViewportSize({ width: 390, height: 640 });
      await tab.locator('.drawer button[aria-expanded="true"]').waitFor();
      assert(await field.evaluate(el => el.matches(":focus")));
      await press(design);
      assert.equal(await tab.locator("aside:visible").count(), 0);
      if (engine === "chromium") {
        await press(byId("save"));
        await tab.locator('[data-saved="3"][aria-busy="false"]').waitFor();
        await tab.locator("output.saved").waitFor();
        await press(layers);
        await tab.locator("output.saved").waitFor();
      }
      await press(byId("home"));
      await byId("home-open").waitFor();
      assert.equal(await controls.first().isVisible(), false);
    } finally {
      await tab.close();
    }
  }
}

async function dragPan(browser, engine) {
  const tab = await browser.newPage({ locale: "en", viewport: { width: 1200, height: 800 } });
  const byId = id => tab.getByTestId(id);
  const canvas = tab.locator("canvas[tabindex]:visible");
  tab.setDefaultTimeout(6000);
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", error => errors.push(error.message));
    await tab.goto(origin);
    await byId("welcome-skip").click();
    await byId("home-new-design").click();
    await tab.locator("canvas:focus").waitFor();
    await byId("insert").click();
    const board = tab.locator('[data-revision="1"][aria-busy="false"]');
    await board.waitFor();
    await canvas.focus();
    const selection = await board.getAttribute("data-selection");
    assert(selection);
    const box = await canvas.boundingBox();
    async function check(x, y) {
      assert.deepEqual(await canvas.evaluate(el => {
        const m = el.getContext("2d").getTransform();
        return [m.e, m.f];
      }), [x, y], engine + " drag origin");
    }
    await tab.mouse.move(box.x + 68, box.y + 80);
    await tab.keyboard.down("Space");
    await tab.mouse.down();
    await tab.mouse.move(box.x + 118, box.y + 96);
    await check(82, 56);
    await tab.keyboard.press("Escape");
    await tab.mouse.up();
    await check(32, 40);
    await tab.keyboard.press("Escape");
    // Re-grab the selected rectangle without releasing Space.
    await tab.mouse.move(box.x + 68, box.y + 80);
    await tab.mouse.down();
    await tab.mouse.move(box.x + 98, box.y + 100);
    await check(62, 60);
    await tab.keyboard.up("Space");
    await tab.mouse.up();
    await board.waitFor();
    await check(62, 60);
    await canvas.evaluate(el => el.addEventListener("pointerdown", e => {
      el.dataset.middlePointer = String(e.pointerId);
    }, { once: true }));
    await tab.mouse.down({ button: "middle" });
    await tab.mouse.move(box.x + 78, box.y + 70);
    await check(42, 30);
    // A release at a new location without a move must not jump the camera.
    await canvas.evaluate(el => el.dispatchEvent(new PointerEvent("pointerup", {
      pointerId: Number(el.dataset.middlePointer), pointerType: "mouse", button: 1,
      clientX: 100, clientY: 120, bubbles: true,
    })));
    await tab.mouse.up({ button: "middle" });
    await board.waitFor();
    await check(42, 30);
    assert.equal(await board.getAttribute("data-selection"), selection);
    await byId("home").click();
    await byId("file-search").waitFor();
    await byId(/^tab-/).click();
    await tab.locator("canvas:focus").waitFor();
    await check(42, 30);
    // middle-pan.spec.ts crosses from the canvas to the inspector.
    const bounds = await canvas.boundingBox();
    const edge = Math.floor(bounds.x + bounds.width);
    const y = Math.round(bounds.y + bounds.height / 2);
    const over = x => canvas.evaluate((c, [x, y]) => c.getRootNode().elementFromPoint(x, y) === c, [x, y]);
    assert(await over(edge - 40));
    assert(!await over(edge + 36));
    await canvas.evaluate(el => el.addEventListener("pointerdown", e => {
      el.dataset.middlePointer = String(e.pointerId);
    }, { once: true }));
    const captured = () => canvas.evaluate(el => el.hasPointerCapture(+el.dataset.middlePointer));
    await tab.mouse.move(edge - 40, y);
    await tab.mouse.down({ button: "middle" });
    await tab.mouse.move(edge - 28, y);
    await check(54, 30);
    await tab.mouse.move(edge + 36, y);
    assert(await captured(), engine + " lost pan outside");
    await check(118, 30);
    await tab.mouse.up({ button: "middle" });
    await board.waitFor();
    assert(!await captured(), engine + " retained pan after lift");
    await tab.mouse.move(edge - 40, y);
    await check(118, 30);
    assert.equal(await board.getAttribute("data-selection"), selection);
    assert.equal(await board.getAttribute("data-undo"), "Create rectangle");
  } finally {
    await tab.close();
  }
}

async function splitDragPan(browser, engine) {
  const tab = await browser.newPage({ locale: "en", viewport: { width: 1200, height: 800 } });
  const byId = id => tab.getByTestId(id);
  const panes = tab.locator("canvas[tabindex]:visible");
  tab.setDefaultTimeout(6000);
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", error => errors.push(error.message));
    await tab.goto(origin);
    await byId("welcome-skip").click();
    await byId("home-new-design").click();
    await tab.locator("canvas:focus").waitFor();
    await byId("view-menu").click();
    await byId("split-right").click();
    await panes.nth(1).waitFor();
    const read = () => panes.evaluateAll(els => els.map(el => {
      const m = el.getContext("2d").getTransform();
      return [m.a, m.e, m.f];
    }));
    const before = await read();
    async function drag(index, middle, cancel) {
      const box = await panes.nth(index).boundingBox();
      const button = middle ? "middle" : "left";
      await tab.mouse.move(box.x + 64, box.y + 85);
      if (!middle) await tab.keyboard.down("Space");
      await tab.mouse.down({ button });
      await tab.mouse.move(box.x + 90, box.y + 61);
      const preview = await read();
      if (cancel) await tab.keyboard.press("Escape");
      await tab.mouse.up({ button });
      await tab.locator('[data-revision="0"][data-dirty="false"][aria-busy="false"]').waitFor();
      const active = cancel ? 1 - index : index;
      if (!middle) {
        assert.equal(await panes.nth(active).evaluate(c => c.style.cursor.split(", ").at(-1)), "grab", engine + " hand retained");
        await tab.keyboard.up("Space");
        assert.equal(await panes.nth(active).evaluate(c => c.style.cursor), "");
      }
      assert(await panes.nth(active).evaluate(c => c.matches("section.current canvas:focus")), engine + " pan activation");
      return preview;
    }
    const shift = ([scale, x, y]) => [scale, x + 26, y - 24];
    const left = [shift(before[0]), before[1]];
    assert.deepEqual(await drag(0, false, true), left, engine + " preview left");
    assert.deepEqual(await read(), before, engine + " cancel");
    await drag(0, false, false);
    assert.deepEqual(await read(), left, engine + " space");
    await drag(1, true, false);
    assert.deepEqual(await read(), left.map((m, i) => i ? shift(m) : m), engine + " middle");
  } finally {
    await tab.close();
  }
}

async function splitHeldZoom(browser, engine) {
  const tab = await browser.newPage({ locale: "en", viewport: { width: 1200, height: 800 } });
  const byId = id => tab.getByTestId(id);
  const panes = tab.locator("canvas[tabindex]:visible");
  tab.setDefaultTimeout(6000);
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", error => errors.push(error.message));
    await tab.goto(origin);
    await byId("welcome-skip").click();
    await byId("home-new-design").click();
    await tab.locator("canvas:focus").waitFor();
    await byId("view-menu").click();
    await byId("split-right").click();
    await panes.nth(1).waitFor();
    const read = () => panes.evaluateAll(els => els.map(el => {
      const m = el.getContext("2d").getTransform();
      return [m.a, m.e, m.f];
    }));
    const before = await read();
    const cursors = () => panes.evaluateAll(els => els.map(el => getComputedStyle(el).cursor.split(", ").at(-1)));
    const normal = await cursors();
    const key = (type, key, code) => tab.locator("canvas:focus").evaluate((c, init) =>
      c.dispatchEvent(new KeyboardEvent(init.type, { ...init, cancelable: true })), { type, key, code });
    // A QWERTZ hold follows the letter. Release follows the physical key,
    // even if pressing Option changed the character.
    await key("keydown", "z", "KeyY");
    assert.deepEqual(await cursors(), ["zoom-in", "zoom-in"], engine + " zoom cursors");
    await tab.keyboard.down("Alt");
    assert.deepEqual(await cursors(), ["zoom-out", "zoom-out"]);
    const box = await panes.first().boundingBox();
    await tab.mouse.move(box.x + 80, box.y + 80);
    await tab.mouse.down();
    await tab.mouse.move(box.x + 200, box.y + 160);
    await tab.mouse.up();
    const idle = tab.locator('[data-revision="0"][aria-busy="false"]');
    await idle.waitFor();
    const [left, right] = await read();
    assert.deepEqual(right, before[1]);
    assert.equal(left[0], 0.5, engine + " Alt marquee");
    assert(await panes.first().evaluate(c => c.matches("section.current canvas:focus")));
    assert.deepEqual(await cursors(), ["zoom-out", "zoom-out"]);
    await key("keyup", "Ω", "KeyY");
    await tab.keyboard.up("Alt");
    assert.deepEqual(await cursors(), normal, engine + " release");
    await key("keydown", "y", "KeyZ");
    assert.deepEqual(await cursors(), normal);
    await key("keyup", "y", "KeyZ");
  } finally {
    await tab.close();
  }
}

async function splitWheel(browser, engine) {
  const tab = await browser.newPage({ locale: "en", viewport: { width: 1200, height: 800 } });
  const byId = id => tab.getByTestId(id);
  const panes = tab.locator("canvas[tabindex]:visible");
  tab.setDefaultTimeout(6000);
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", error => errors.push(error.message));
    await tab.goto(origin);
    await byId("welcome-skip").click();
    await byId("home-new-design").click();
    await tab.locator("canvas:focus").waitFor();
    await byId("view-menu").click();
    await byId("split-right").click();
    await panes.nth(1).waitFor();
    const read = () => panes.evaluateAll(els => els.map(el => {
      const m = el.getContext("2d").getTransform();
      return [m.a, m.e, m.f];
    }));
    const before = await read();
    const point = await panes.evaluateAll(([left, right]) => {
      const box = left.getBoundingClientRect();
      const clientX = Math.round(box.left + 89), clientY = Math.round(box.top + 70);
      for (const [el, init] of [[right, { deltaX: 13 }], [left, { metaKey: true, deltaY: -100 }]]) {
        if (el.dispatchEvent(new WheelEvent("wheel", { cancelable: true, clientX, clientY, ...init })))
          throw Error("split wheel default");
      }
      return [clientX - box.left, clientY - box.top];
    });
    await tab.waitForFunction(() => {
      const c = document.querySelector("[data-revision]").shadowRoot.querySelector("section.current canvas:focus");
      return c && c.getContext("2d").getTransform().a > 1;
    });
    const [left, right] = await read();
    assert.deepEqual(right, [1, before[1][1] - 26, before[1][2]], engine + " right pan");
    assert(Math.abs(left[0] - Math.exp(0.5)) < 0.0001, engine + " left zoom");
    point.forEach((anchor, i) => {
      const world = anchor - before[0][i + 1];
      assert(Math.abs(world * left[0] + left[i + 1] - anchor) < 0.01, engine + " split anchor");
    });
    // Switch panes again and press zoom before the worker reports activation.
    await panes.nth(1).evaluate(el => {
      const post = Worker.prototype.postMessage;
      Worker.prototype.postMessage = function (message, ...args) {
        if (message.op !== "zoomPane") return post.call(this, message, ...args);
        Worker.prototype.postMessage = post;
        window.resumeWheel = () => post.call(this, message, ...args);
      };
      el.dispatchEvent(new WheelEvent("wheel", { cancelable: true, deltaY: 10 }));
    });
    await tab.waitForFunction(() => !!window.resumeWheel);
    await tab.keyboard.press("Control+=");
    await tab.evaluate(() => window.resumeWheel());
    await tab.waitForFunction(() => {
      const c = document.querySelector("[data-revision]").shadowRoot.querySelector("section.current canvas:focus");
      return c && c.getContext("2d").getTransform().a === 1.25;
    });
    assert.deepEqual((await read())[0], left, engine + " shortcut changed previous pane");
    // A later explicit activation wins over a second queued wheel frame.
    for (const target of [".activate", "canvas", "later wheel"]) {
      await panes.evaluateAll(([left, right], target) => {
        const post = Worker.prototype.postMessage;
        const wheel = () => left.dispatchEvent(new WheelEvent("wheel", { cancelable: true, deltaY: 5 }));
        window.ops = [];
        Worker.prototype.postMessage = function (message, ...args) {
          window.ops.push(message.op);
          if (window.ops.length === 1) {
            wheel();
            const el = target === "later wheel" ? right : right.closest("section").querySelector(target);
            if (el === right)
              el.dispatchEvent(new PointerEvent("pointerdown", { button: 0, cancelable: true }));
            else el.click();
            if (target === "later wheel")
              right.dispatchEvent(new WheelEvent("wheel", { cancelable: true, deltaY: 8 }));
          }
          return post.call(this, message, ...args);
        };
        window.restorePost = () => { Worker.prototype.postMessage = post; };
        wheel();
      }, target);
      const expected = ["zoomPane", "focusPane"];
      if (target === "later wheel") expected.push("zoomPane");
      await tab.waitForFunction(n => window.ops.length >= n &&
        document.querySelector('[data-revision][aria-busy="false"]'), expected.length);
      const calls = await tab.evaluate(async () => {
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
        window.restorePost();
        return window.ops;
      });
      assert.deepEqual(calls, expected, engine + " later " + target);
      assert(await panes.nth(1).evaluate(c => c.matches("section.current canvas:focus")));
    }
    await tab.locator('[data-revision="0"][data-dirty="false"][aria-busy="false"]').waitFor();
  } finally {
    await tab.close();
  }
}

async function pinchMomentum(browser, engine) {
  const tab = await browser.newPage({ locale: "en", hasTouch: true, viewport: { width: 1200, height: 800 } });
  const byId = id => tab.getByTestId(id);
  const canvas = tab.locator("canvas[tabindex]:visible");
  tab.setDefaultTimeout(6000);
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", error => errors.push(error.message));
    await tab.goto(origin);
    await byId("welcome-skip").click();
    await byId("home-new-design").click();
    await canvas.waitFor();
    const transform = () => canvas.evaluate(c => {
      const m = c.getContext("2d").getTransform();
      return [m.a, m.e, m.f];
    });
    const before = await transform();
    const swipe = distance => canvas.evaluate((c, distance) => {
      const box = c.getBoundingClientRect();
      const now = performance.now();
      const finger = x => ({ clientX: box.left + x, clientY: box.top + 100 });
      const send = (type, xs, time, lifted) => {
        const event = new Event("touch" + type, { cancelable: true });
        Object.defineProperty(event, "timeStamp", { value: now + time });
        c.dispatchEvent(Object.assign(event, { targetTouches: xs.map(finger),
          changedTouches: lifted === undefined ? [] : [finger(lifted)] }));
      };
      send("start", [80, 160], -110);
      send("end", [160], -100, 80);
      send("move", [160 + distance], -5);
      send("end", [], 0, 160 + distance);
    }, distance);
    const idle = tab.locator('[data-revision="0"][data-dirty="false"][aria-busy="false"]');
    await swipe(20);
    await idle.waitFor();
    await canvas.evaluate(() => new Promise(resolve => requestAnimationFrame(() =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve())))));
    assert.equal((await transform())[1], before[1] + 20, engine + " incidental drift");
    await swipe(80);
    await tab.waitForFunction(min => document.querySelector("[data-revision]").shadowRoot
      .querySelector("canvas").getContext("2d").getTransform().e > min, before[1] + 120);
    await canvas.evaluate(c => c.dispatchEvent(Object.assign(new Event("touchstart"), { targetTouches: [{}] })));
    await idle.waitFor();
    const stopped = await transform();
    await canvas.evaluate(() => new Promise(resolve => requestAnimationFrame(() =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve())))));
    assert.deepEqual(await transform(), stopped, engine + " new contact stops glide");
  } finally {
    await tab.close();
  }
}

async function pinchContinuation(browser, engine) {
  const tab = await browser.newPage({ locale: "en", hasTouch: true, viewport: { width: 1200, height: 800 } });
  const byId = id => tab.getByTestId(id);
  const canvas = tab.locator("canvas[tabindex]:visible");
  tab.setDefaultTimeout(6000);
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", error => errors.push(error.message));
    await tab.goto(origin);
    await byId("welcome-skip").click();
    await byId("home-new-design").click();
    await canvas.waitFor();
    const transform = () => canvas.evaluate(c => {
      const m = c.getContext("2d").getTransform();
      return [m.a, m.e, m.f];
    });
    const before = await transform();
    const touch = (type, xs) => canvas.evaluate((c, { type, xs }) => {
      const box = c.getBoundingClientRect();
      const targetTouches = xs.map(x => ({ clientX: box.left + x, clientY: box.top + 100 }));
      c.dispatchEvent(Object.assign(new Event("touch" + type, { cancelable: true }), { targetTouches }));
    }, { type, xs });
    // A late move and release from the remaining finger must not restart a
    // cancelled preview, including after the editor is mounted again.
    for (const reason of ["cancel", "escape", "blur", "switch"]) {
      await touch("start", [80, 160]);
      await touch("move", [60, 220]);
      await touch("end", [220]);
      await touch("move", [244]);
      assert.deepEqual(await transform(), [2, before[1] * 2 - 76, before[2] * 2 - 100]);
      if (reason === "cancel") await touch("cancel", []);
      if (reason === "escape") await tab.keyboard.press("Escape");
      if (reason === "blur") await tab.evaluate(() => window.dispatchEvent(new Event("blur")));
      if (reason === "switch") {
        await byId("home").evaluate(button => button.click());
        await byId("file-search").waitFor();
        await byId(/^tab-/).click();
        await tab.locator("canvas:focus").waitFor();
      }
      assert.deepEqual(await transform(), before, engine + " interrupted pan " + reason);
      await touch("move", [270]);
      await touch("end", []);
      await tab.locator('[data-revision="0"][data-dirty="false"][data-selection=""][data-undo=""][aria-busy="false"]').waitFor();
      assert.deepEqual(await transform(), before, engine + " late release " + reason);
    }
    for (const end of ["cancel", "end"]) {
      await touch("start", [80, 160]);
      await touch("move", [60, 220]);
      await touch("end", [220]);
      await touch("move", [244]);
      const moved = [2, before[1] * 2 - 76, before[2] * 2 - 100];
      assert.deepEqual(await transform(), moved, engine + " remaining finger");
      await touch("start", [84, 244]);
      await touch("move", [124, 204]);
      await touch("end", [124]);
      const settled = [1, before[1] + 44, before[2]];
      assert.deepEqual(await transform(), settled, engine + " resumed pinch");
      await touch(end, []);
      await tab.locator('[data-revision="0"][data-dirty="false"][aria-busy="false"]').waitFor();
      assert.deepEqual(await transform(), end === "cancel" ? before : settled, engine + " " + end);
    }
  } finally {
    await tab.close();
  }
}

async function splitTouch(browser, engine, cancelMove = false) {
  if (!cancelMove && engine === "chromium") await splitTouch(browser, engine, true);
  const tab = await browser.newPage({ locale: "en", hasTouch: true, viewport: { width: 1200, height: 800 } });
  const byId = id => tab.getByTestId(id);
  const panes = tab.locator("canvas[tabindex]:visible");
  tab.setDefaultTimeout(6000);
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", error => errors.push(error.message));
    await tab.goto(origin);
    await byId("welcome-skip").click();
    await byId("home-new-design").click();
    await byId("view-menu").click();
    await byId("split-right").click();
    const canvas = panes.first();
    await panes.nth(1).waitFor();
    const read = () => panes.evaluateAll(els => els.map(c => {
      const m = c.getContext("2d").getTransform();
      return [m.a, m.e, m.f];
    }));
    const before = await read();
    const session = engine === "chromium" ? await tab.context().newCDPSession(tab) : null;
    if (cancelMove) {
      // Keep a selected rectangle under a finger in the active pane.
      // A cancelled move must not interfere with the next inactive pinch.
      await byId("insert").click();
      const board = tab.locator('[data-revision="1"][aria-busy="false"]');
      await board.waitFor();
      const selected = await board.getAttribute("data-selection");
      assert(selected);
      const right = panes.nth(1);
      const { x, y } = await right.boundingBox();
      const images = () => panes.evaluateAll(els => els.map(c => c.toDataURL()));
      const original = await images();
      await right.evaluate(c => c.addEventListener("pointerdown", e => {
        c.dataset.moveTouch = e.pointerId;
      }, { once: true }));
      const touch = (type, dx) => session.send("Input.dispatchTouchEvent", {
        type, touchPoints: dx === undefined ? [] : [{ x: x + 88 + dx, y: y + 90, id: 1 }],
      });
      await touch("touchStart", 0);
      await touch("touchMove", 42);
      await tab.waitForFunction(([c, initial]) => c.toDataURL() !== initial,
        [await right.elementHandle(), original[1]]);
      const captured = () => right.evaluate(c => c.hasPointerCapture(+c.dataset.moveTouch));
      assert(await captured());
      await touch("touchCancel");
      await board.waitFor();
      assert(!await captured());
      assert((await images()).every((image, index) => image === original[index]));
      assert.equal(await board.getAttribute("data-selection"), selected);
      assert.equal(await board.getAttribute("data-undo"), "Create rectangle");
      assert.deepEqual(await read(), before);
      await byId("undo").click();
      await tab.locator('[data-revision="2"][aria-busy="false"][data-selection=""]').waitFor();
    }
    const box = await canvas.boundingBox();
    const pinch = async (type, offset = 0) => {
      const xs = type === "Start" ? [80, 160] : type === "Move" ? [60, 220] : [];
      const touchPoints = xs.map((x, id) => ({ x: box.x + x + offset, y: box.y + 100, id }));
      if (session) {
        await session.send("Input.dispatchTouchEvent", { type: "touch" + type, touchPoints });
      } else {
        await canvas.evaluate((c, { type, touchPoints }) => {
          const targetTouches = touchPoints.map(({ x, y }) => ({ clientX: x, clientY: y }));
          c.dispatchEvent(Object.assign(new Event("touch" + type.toLowerCase(), { cancelable: true }), { targetTouches }));
        }, { type, touchPoints });
      }
    };
    const idle = tab.locator(cancelMove ? '[data-revision="2"][aria-busy="false"][data-redo="Create rectangle"]'
      : '[data-revision="0"][data-dirty="false"][aria-busy="false"]');
    const zoomed = [2, before[0][1] * 2 - 100, before[0][2] * 2 - 100];
    for (const end of ["Cancel", "End"]) {
      await pinch("Start");
      await pinch("Move");
      assert.deepEqual(await read(), [zoomed, before[1]], engine + " inactive pinch");
      await pinch(end);
      await idle.waitFor();
      assert.deepEqual(await read(), end === "Cancel" ? before : [zoomed, before[1]], engine + " split " + end);
      const current = panes.nth(end === "Cancel" ? 1 : 0);
      assert(await current.evaluate(c => c.matches("section.current canvas:focus")), engine + " split focus");
    }
    await panes.nth(1).tap({ position: { x: 80, y: 85 } });
    await idle.waitFor();
    assert(await panes.nth(1).evaluate(c => c.matches("section.current canvas:focus")), engine + " tap activation");
  } finally {
    await tab.close();
  }
}

async function touchPinch(browser, engine) {
  const tab = await browser.newPage({ locale: "en", hasTouch: true, viewport: { width: 1200, height: 800 } });
  const byId = id => tab.getByTestId(id);
  const canvas = tab.locator("canvas[tabindex]:visible");
  tab.setDefaultTimeout(6000);
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", error => errors.push(error.message));
    await tab.goto(origin);
    await byId("welcome-skip").click();
    await byId("home-new-design").click();
    await canvas.waitFor();
    const transform = () => canvas.evaluate(c => {
      const m = c.getContext("2d").getTransform();
      return [m.a, m.e, m.f];
    });
    const before = await transform();
    const session = engine === "chromium" ? await tab.context().newCDPSession(tab) : null;
    let box = await canvas.boundingBox();
    if (session) {
      // Replay touch-cancel.spec.ts with a real touch pointer and its capture.
      const send = (type, points) => session.send("Input.dispatchTouchEvent", { type, touchPoints: points });
      const point = (x, y) => ({ x: box.x + x, y: box.y + y, id: 1 });
      const pixels = () => canvas.evaluate(c => c.toDataURL());
      const initial = await pixels();
      await canvas.evaluate(c => c.addEventListener("pointerdown", e => {
        c.dataset.touchId = String(e.pointerId);
      }, { once: true }));
      await send("touchStart", [point(160, 140)]);
      await send("touchMove", [point(260, 230)]);
      assert(await pixels() !== initial, "touch marquee missing");
      await tab.screenshot({ path: capture + "/chromium-touch-marquee.png" });
      await send("touchCancel", []);
      assert.equal(await pixels() === initial, true, "stale touch marquee");
      assert(await canvas.evaluate(c => !!c.dataset.touchId && !c.hasPointerCapture(+c.dataset.touchId)));
      const clean = tab.locator('[data-revision="0"][data-dirty="false"][aria-busy="false"]');
      await clean.waitFor();
      assert.equal(await clean.getAttribute("data-selection"), "");
      assert.equal(await clean.getAttribute("data-undo"), "");
    }
    const pinch = async (type, offset = 0) => {
      const xs = type === "Start" ? [80, 160] : type === "Move" ? [60, 220] : [];
      const touchPoints = xs.map((x, id) => ({ x: box.x + x + offset, y: box.y + 100, id }));
      if (session) {
        await session.send("Input.dispatchTouchEvent", { type: "touch" + type, touchPoints });
      } else {
        await canvas.evaluate((c, { type, touchPoints }) => {
          const targetTouches = touchPoints.map(({ x, y }) => ({ clientX: x, clientY: y }));
          c.dispatchEvent(Object.assign(new Event("touch" + type.toLowerCase(), { cancelable: true }), { targetTouches }));
        }, { type, touchPoints });
      }
    };
    await byId("insert").click();
    const board = tab.locator('[data-revision="1"][aria-busy="false"]');
    await board.waitFor();
    const selection = await board.getAttribute("data-selection");
    assert(selection);
    if (session) {
      // A cancelled preview must not suppress the next one-finger selection.
      await canvas.tap({ position: { x: 210, y: 100 } });
      await tab.locator('[data-selection=""][aria-busy="false"]').waitFor();
      const point = (x, y, id = 1) => ({ x: box.x + x, y: box.y + y, id });
      const send = (type, touchPoints) => session.send("Input.dispatchTouchEvent", { type, touchPoints });
      for (const finish of ["cancel", "pinch", "escape", "blur", "switch", "release"]) {
        const node = await canvas.elementHandle();
        const captured = () => node.evaluate(c => c.hasPointerCapture(+c.dataset.dragPointer));
        const initial = await canvas.evaluate(c => {
          c.addEventListener("pointerdown", e => c.dataset.dragPointer = e.pointerId, { once: true });
          return c.toDataURL();
        });
        await send("touchStart", [point(240, 190)]);
        await send("touchMove", [point(50, 60)]);
        await tab.waitForFunction(([c, image]) => c.toDataURL() !== image, [node, initial]);
        assert(await captured(), finish);
        if (finish === "pinch") {
          await send("touchStart", [point(50, 60), point(150, 60, 2)]);
          await send("touchMove", [point(50, 60), point(250, 60, 2)]);
          await tab.waitForFunction(() => {
            const c = document.querySelector("[data-revision]").shadowRoot.querySelector("canvas[tabindex]");
            return c.getContext("2d").getTransform().a === 2;
          });
        }
        if (finish === "escape") await tab.keyboard.press("Escape");
        if (finish === "blur") await tab.evaluate(() => window.dispatchEvent(new Event("blur")));
        if (finish === "switch") {
          await byId("home").evaluate(button => button.click());
          await byId("file-search").waitFor();
        }
        const interrupted = ["escape", "blur", "switch"].includes(finish);
        if (interrupted) assert(!await captured(), finish);
        await send(interrupted || finish === "release" ? "touchEnd" : "touchCancel", []);
        if (finish === "switch") {
          await byId(/^tab-/).click();
          await tab.locator("canvas:focus").waitFor();
          box = await canvas.boundingBox();
        }
        if (interrupted) assert(await canvas.evaluate(c => c.toDataURL()) === initial, finish);
        await board.waitFor();
        assert.deepEqual(await transform(), before);
        assert.equal(await board.getAttribute("data-selection"), finish === "release" ? selection : "");
        assert.equal(await board.getAttribute("data-undo"), "Create rectangle");
      }
    }
    for (const end of ["Cancel", "End"]) {
      await pinch("Start", 120);
      await pinch("Move", 120);
      assert.deepEqual(await transform(), [2, before[1] * 2 - 220, before[2] * 2 - 100],
        engine + " pinch beside selection");
      await pinch("Cancel");
      assert.equal(await board.getAttribute("data-selection"), selection);
      await canvas.tap({ position: { x: 210, y: 100 } });
      await tab.locator('[data-selection=""][aria-busy="false"]').waitFor();
      await pinch("Start");
      await pinch("Move");
      assert.equal((await transform())[0], 2, engine + " pinch on unselected layer");
      await pinch("Cancel");
      assert.equal(await board.getAttribute("data-selection"), "");
      await canvas.tap({ position: { x: 70, y: 80 } });
      await board.waitFor();
      assert.equal(await board.getAttribute("data-selection"), selection);
      await pinch("Start");
      await pinch("Move");
      const expected = [2, before[1] * 2 - 100, before[2] * 2 - 100];
      assert.deepEqual(await transform(), expected, engine + " moving midpoint");
      await pinch(end);
      await board.waitFor();
      assert.equal(await board.getAttribute("data-selection"), selection);
      assert.deepEqual(await transform(), end === "Cancel" ? before : expected, engine + " touch" + end);
    }
    await byId("home").click();
    await byId("file-search").waitFor();
    await byId(/^tab-/).click();
    await canvas.waitFor();
    assert.equal((await transform())[0], 2, engine + " pinch persistence");
    await byId("home").click();
    const picker = tab.waitForEvent("filechooser");
    await byId("home-open").click();
    await (await picker).setFiles(fixture);
    const framed = tab.locator('[data-revision="0"][data-dirty="false"][aria-busy="false"]');
    await framed.waitFor();
    box = await canvas.boundingBox();
    const initial = await transform();
    const selected = await framed.getAttribute("data-selection");
    await pinch("Start", Math.floor(box.width / 2) - 120);
    await pinch("Move", Math.floor(box.width / 2) - 120);
    assert(Math.abs((await transform())[0] - 2 * initial[0]) < 0.0001, engine + " framed pinch");
    await pinch("End");
    await framed.waitFor();
    assert.equal(await framed.getAttribute("data-selection"), selected);
  } finally {
    await tab.close();
  }
}

async function gestureZoom(browser, engine) {
  const tab = await browser.newPage({ locale: "en", viewport: { width: 1200, height: 800 } });
  const byId = id => tab.getByTestId(id);
  const canvas = tab.locator("canvas[tabindex]:visible");
  tab.setDefaultTimeout(6000);
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", error => errors.push(error.message));
    await tab.goto(origin);
    await byId("welcome-skip").click();
    await byId("home-new-design").click();
    await tab.locator("canvas:focus").waitFor();
    const point = await canvas.evaluate(c => {
      const { left, top } = c.getBoundingClientRect();
      const clientX = Math.round(left + 115), clientY = Math.round(top + 168);
      const m = c.getContext("2d").getTransform();
      window.pinch = (type, scale) => {
        const event = Object.assign(new Event("gesture" + type, { cancelable: true }),
          { clientX, clientY, scale });
        if (c.dispatchEvent(event)) throw Error("gesture " + type + " default");
      };
      window.pinch("start", 1);
      window.pinch("change", Math.exp(0.25));
      window.pinch("change", Math.exp(0.5));
      return { x: clientX - left, y: clientY - top, left: m.e, top: m.f };
    });
    async function check(scale) {
      await tab.waitForFunction(scale => {
        const c = document.querySelector("[data-revision]").shadowRoot.querySelector("canvas");
        return Math.abs(c.getContext("2d").getTransform().a - scale) < 0.0001;
      }, scale);
      const drift = await canvas.evaluate((el, p) => {
        const m = el.getContext("2d").getTransform();
        return Math.hypot((p.x - p.left) * m.a + m.e - p.x, (p.y - p.top) * m.d + m.f - p.y);
      }, point);
      assert(drift < 0.01, engine + " gesture drift " + drift);
    }
    await check(2);
    await tab.evaluate(() => {
      window.pinch("change", Math.exp(-0.5));
      window.pinch("end", 1);
    });
    await check(0.5);
    await tab.evaluate(async () => {
      window.pinch("start", 1);
      window.pinch("change", Math.exp(0.5));
      window.pinch("end", 1);
      window.pinch("start", 1);
      window.pinch("end", 1);
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    });
    await tab.locator('[data-revision="0"][aria-busy="false"]').waitFor();
    await check(0.5);
    // Once the previous frame is sent, its zoom is the next gesture's base.
    await tab.evaluate(() => {
      const post = Worker.prototype.postMessage;
      Worker.prototype.postMessage = function (message, ...args) {
        if (message.op !== "zoomPane") return post.call(this, message, ...args);
        Worker.prototype.postMessage = post;
        window.resumeGesture = () => post.call(this, message, ...args);
      };
      window.pinch("start", 1);
      window.pinch("change", Math.exp(0.5));
      window.pinch("end", 1);
    });
    await tab.waitForFunction(() => !!window.resumeGesture);
    await tab.evaluate(() => {
      window.pinch("start", 1);
      window.pinch("change", Math.exp(0.5));
      window.pinch("end", 1);
      window.resumeGesture();
    });
    await check(2);
    await tab.locator('[data-revision="0"][data-dirty="false"][aria-busy="false"]').waitFor();
  } finally {
    await tab.close();
  }
}

async function viewportCursors(browser, engine) {
  const tab = await browser.newPage({ locale: "en", viewport: { width: 1200, height: 800 } });
  const byId = id => tab.getByTestId(id);
  const canvas = tab.locator("canvas[tabindex]:visible");
  tab.setDefaultTimeout(6000);
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", error => errors.push(error.message));
    await tab.goto(origin);
    await byId("welcome-skip").click();
    await byId("home-new-design").click();
    await tab.locator("canvas:focus").waitFor();
    const box = await canvas.boundingBox();
    const themed = await tab.evaluate(() => /Linux/.test(navigator.platform) &&
      /AppleWebKit/.test(navigator.userAgent) && !/Chrom(?:e|ium)\//.test(navigator.userAgent));
    async function check(asset, fallback) {
      const value = await canvas.evaluate(c => getComputedStyle(c).cursor);
      if (themed) return assert.equal(value, fallback);
      const match = value.match(/^url\("data:image\/svg\+xml,([^"]+)"\) 16 16, (.+)$/);
      assert(match, engine + " cursor URL and hotspot " + asset);
      assert.equal(match[2], fallback);
      const original = await readFile(resolve(source, "packages/vue/src/shared/assets/cursors", asset + ".svg"), "utf8");
      assert.equal(decodeURIComponent(match[1]), original);
    }
    await tab.mouse.move(box.x + 80, box.y + 80);
    await tab.keyboard.down("Space");
    await check("hand", "grab");
    await tab.mouse.down();
    await check("hand-grab", "grabbing");
    await tab.mouse.up();
    await tab.keyboard.up("Space");
    await tab.keyboard.down("z");
    await check("zoom-in", "zoom-in");
    await tab.keyboard.down("Alt");
    await check("zoom-out", "zoom-out");
    await tab.keyboard.up("Alt");
    await tab.keyboard.up("z");
    assert.equal(await canvas.evaluate(c => c.style.cursor), "");
  } finally {
    await tab.close();
  }
}

async function rapidZoom(browser, engine) {
  const tab = await browser.newPage({ locale: "en", viewport: { width: 1200, height: 800 } });
  const byId = id => tab.getByTestId(id);
  const canvas = tab.locator("canvas[tabindex]:visible");
  tab.setDefaultTimeout(6000);
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", error => errors.push(error.message));
    await tab.goto(origin);
    await byId("welcome-skip").click();
    await byId("home-new-design").click();
    await tab.locator("canvas:focus").waitFor();
    const box = await canvas.boundingBox();
    const idle = tab.locator('[data-revision="0"][data-dirty="false"][aria-busy="false"]');
    const read = () => canvas.evaluate(c => {
      const m = c.getContext("2d").getTransform();
      return [m.a, m.e, m.f];
    });
    const move = (x, y) => tab.mouse.move(Math.round(box.x + x), Math.round(box.y + y));
    const start = await read();
    const hold = () => tab.evaluate(() => {
      delete window.releaseZoom;
      const post = Worker.prototype.postMessage;
      Worker.prototype.postMessage = function (message, ...args) {
        if (message.op !== "zoomPane") return post.call(this, message, ...args);
        Worker.prototype.postMessage = post;
        window.releaseZoom = () => post.call(this, message, ...args);
      };
    });
    await hold();
    await tab.keyboard.down("z");
    const expected = [...start];
    for (const [x, y] of [[90, 100], [170, 115], [115, 80]]) {
      await move(x, y);
      await tab.mouse.down();
      await tab.mouse.up();
      expected[0] *= 2;
      expected[1] = expected[1] * 2 - (Math.round(box.x + x) - box.x);
      expected[2] = expected[2] * 2 - (Math.round(box.y + y) - box.y);
    }
    await tab.keyboard.up("z");
    assert.deepEqual(await read(), start, engine + " held request");
    await tab.evaluate(() => window.releaseZoom());
    await idle.waitFor();
    assert.deepEqual(await read(), expected, engine + " rapid zoom");
    await byId("view-menu").click();
    await byId("split-right").click();
    const left = canvas.first();
    await canvas.nth(1).waitFor();
    const leftBox = await left.boundingBox();
    await hold();
    await tab.keyboard.down("z");
    await tab.mouse.click(leftBox.x + 90, leftBox.y + 90);
    await tab.waitForFunction(() => !!window.releaseZoom);
    await tab.mouse.down();
    await tab.evaluate(() => window.releaseZoom());
    await idle.waitFor();
    assert(await left.evaluate(c => c.matches("section.current canvas:focus")));
    await tab.mouse.up();
    await tab.keyboard.up("z");
    await idle.waitFor();
    assert.equal(await left.evaluate(c => c.getContext("2d").getTransform().a), 32, engine + " focus transfer");
    await hold();
    await tab.keyboard.down("z");
    await tab.mouse.click(leftBox.x + 60, leftBox.y + 60);
    await tab.waitForFunction(() => !!window.releaseZoom);
    await tab.mouse.move(leftBox.x + 160, leftBox.y + 160);
    await tab.mouse.down();
    await tab.mouse.move(leftBox.x + 220, leftBox.y + 220);
    const inside = () => left.evaluate(c => c.getContext("2d").getImageData(190, 190, 1, 1).data[3]);
    assert(await inside() > 0, engine + " marquee before reply");
    await tab.evaluate(() => window.releaseZoom());
    await idle.waitFor();
    assert(await inside() > 0, engine + " marquee after reply");
    await tab.keyboard.press("Escape");
    await tab.mouse.up();
    await tab.keyboard.up("z");
    assert.equal(await inside(), 0, engine + " cancelled zoom");
  } finally {
    await tab.close();
  }
}

async function heldZoom(browser, engine) {
  const tab = await browser.newPage({ locale: "en", viewport: { width: 1200, height: 800 } });
  const byId = id => tab.getByTestId(id);
  const canvas = tab.locator("canvas[tabindex]:visible");
  tab.setDefaultTimeout(6000);
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", error => errors.push(error.message));
    await tab.goto(origin);
    await byId("welcome-skip").click();
    await byId("home-new-design").click();
    await tab.locator("canvas:focus").waitFor();
    const box = await canvas.boundingBox();
    const idle = tab.locator('[data-revision="0"][data-dirty="false"][aria-busy="false"]');
    const read = () => canvas.evaluate(c => {
      const m = c.getContext("2d").getTransform();
      return [m.a, m.e, m.f];
    });
    const move = (x, y) => tab.mouse.move(Math.round(box.x + x), Math.round(box.y + y));
    const image = () => canvas.evaluate(c => c.toDataURL());
    const start = await read();
    await tab.keyboard.down("z");
    await move(90, 100);
    await tab.mouse.down();
    await move(92, 100);
    assert.deepEqual(await read(), start);
    await tab.mouse.up();
    await idle.waitFor();
    const [scale, x, y] = await read();
    assert.equal(scale, 2, engine + " zoom click");
    assert(Math.abs(x - (start[1] * 2 - (Math.round(box.x + 90) - box.x))) < 0.01);
    assert(Math.abs(y - (start[2] * 2 - (Math.round(box.y + 100) - box.y))) < 0.01);
    await move(90, 100);
    await tab.mouse.down();
    await tab.keyboard.down("Alt");
    await tab.mouse.up();
    await tab.keyboard.up("Alt");
    await idle.waitFor();
    assert.deepEqual(await read(), start, engine + " Alt click");
    const initial = await image();
    await tab.mouse.down();
    await move(290, 200);
    assert.notEqual(await image(), initial, engine + " marquee missing");
    assert.deepEqual(await read(), start);
    await tab.keyboard.press("Escape");
    await tab.mouse.up();
    assert.equal(await image() === initial, true, engine + " stale marquee");
    await canvas.evaluate(c => c.addEventListener("pointerdown", e => {
      window.zoomPointer = e.pointerId;
    }, { once: true }));
    await tab.mouse.down();
    await move(120, 90);
    await canvas.evaluate(c => c.dispatchEvent(new PointerEvent("pointercancel", { pointerId: window.zoomPointer })));
    await tab.mouse.up();
    assert.equal(await image() === initial, true, engine + " cancelled marquee");
    await move(290, 200);
    await tab.mouse.down();
    await move(90, 100);
    await tab.keyboard.up("z");
    await tab.mouse.up();
    await idle.waitFor();
    const [zoom, left, top] = await read();
    const size = await canvas.evaluate(c => [c.clientWidth, c.clientHeight]);
    assert(Math.abs(zoom - Math.min(size[0] / 200, size[1] / 100)) < 0.001, engine + " fit marquee");
    const cx = Math.round(box.x + 190) - box.x - start[1];
    const cy = Math.round(box.y + 150) - box.y - start[2];
    assert(Math.hypot(left + cx * zoom - size[0] / 2, top + cy * zoom - size[1] / 2) < 0.01);
  } finally {
    await tab.close();
  }
}

async function frameCards(browser, engine) {
  const profiles = [];
  for (const count of [500, 2000]) {
    const tab = await browser.newPage({ locale: "en", viewport: { width: 1280, height: 800 } });
    tab.setDefaultTimeout(30000);
    try {
      await tab.route("**/*", localOnly);
      tab.on("pageerror", error => errors.push(error.message));
      const workspace = tab.waitForResponse(/\/exact-pkg\/local\/workspace\/[a-f0-9]+\.mjs$/);
      await tab.goto(origin);
      await tab.getByTestId("welcome-skip").click();
      const pending = tab.waitForEvent("filechooser");
      await tab.getByTestId("home-open").click();
      await (await pending).setFiles(capture + "/geometry.fig." + count + ".fig");
      const board = tab.locator('[data-revision="0"][data-dirty="false"][aria-busy="false"]');
      await board.waitFor();
      const ids = (await board.getAttribute("data-children")).split(",");
      assert.equal(ids.length, count / 10);
      const canvas = tab.locator("canvas[tabindex]:visible");
      // Instrument the published hit method in this disposable page only.
      // Like tests/helpers/performance/hit-testing.ts, time just the lookup.
      const probe = await tab.evaluateHandle(async url => {
        const { roster } = await import(url);
        const proto = roster["drawing-view"].view.prototype;
        const original = proto.canvasHit;
        const path = [];
        const repeats = 500;
        let view, calls, totalMs;
        proto.canvasHit = function (...args) {
          view = this;
          const start = performance.now();
          const hit = original.apply(this, args);
          totalMs += performance.now() - start;
          path.push({ offsetX: args[1].offsetX, offsetY: args[1].offsetY, id: hit?.id });
          calls++;
          return hit;
        };
        return {
          reset() { path.length = calls = totalMs = 0; },
          dispose() { proto.canvasHit = original; },
          // CPU submission cost only. Synthetic selection and pan previews
          // keep the worker, event delivery and monitor out of these samples.
          paints() {
            if (!view || view.drag || view.pendingMove) throw Error("Expected idle frame scene");
            const { canvas, left, top, scale } = view.panes[0];
            const row = view.state.rows.at(-1);
            if (!view.images.has(row.id)) throw Error("Missing card raster");
            const previous = view.drag;
            const samples = {};
            const batch = (mode, drag) => {
              view.drag = drag;
              const times = samples[mode] = new Array(100);
              const start = performance.now();
              for (let i = 0; i < times.length; i++) {
                const before = performance.now();
                view.paint();
                times[i] = performance.now() - before;
              }
              return (performance.now() - start) / times.length;
            };
            try {
              const baseMs = batch("base", null);
              const selectionMs = batch("selection", { canvas, boxIds: [row.id] });
              const panMs = batch("pan", { canvas, pan: { left: left + 8, top: top - 8, zoom: scale } });
              const matrix = canvas.getContext("2d").getTransform();
              if (Math.abs(matrix.e / devicePixelRatio - left - 8) > 0.01 ||
                  Math.abs(matrix.f / devicePixelRatio - top + 8) > 0.01) throw Error("Missing pan preview");
              return { baseMs, selectionMs, panMs, samples };
            } finally {
              view.drag = previous;
              view.paint();
            }
          },
          read() {
            if (!calls) throw Error("Pointer path missed the hit method");
            const { left, top, scale } = view.panes[0];
            const last = view.state.rows.at(-1);
            function average(x, y, id) {
              const e = { offsetX: left + x * scale, offsetY: top + y * scale };
              const start = performance.now();
              for (let i = 0; i < 50 * repeats; i++) {
                if (original.call(view, 0, e)?.id !== id) throw Error("Unexpected profile hit");
              }
              return (performance.now() - start) / (50 * repeats);
            }
            // Coarse timers can return zero for individual calls. Keep the
            // live samples and also time batches of the same pointer path.
            const start = performance.now();
            for (let n = 0; n < repeats; n++) {
              for (const point of path) {
                if (original.call(view, 0, point)?.id !== point.id) throw Error("Unstable pointer hit");
              }
            }
            const pathMs = (performance.now() - start) / repeats;
            return { calls, totalMs, pathMs, missMs: average(-100, -100),
              hitMs: average(last.x + last.width - 5, last.y + last.height / 2, last.id) };
          },
        };
      }, (await workspace).url());
      const box = await canvas.boundingBox();
      const runs = [];
      try {
        for (let i = 0; i < 6; i++) {
          await probe.evaluate(p => p.reset());
          await tab.mouse.move(box.x + 10, box.y + 10);
          await tab.mouse.move(box.x + box.width - 10, box.y + box.height - 10, { steps: 40 });
          const result = await probe.evaluate(p => p.read());
          const { samples, ...paints } = await probe.evaluate(p => p.paints());
          assert(Object.values(paints).every(ms => Number.isFinite(ms) && ms >= 0));
          const submission = {};
          for (const mode of ["base", "selection", "pan"]) {
            const times = samples[mode];
            assert.equal(times.length, 100);
            assert(times.every(ms => Number.isFinite(ms) && ms >= 0));
            // Nearest ranks in 100 individual submissions. Preserve zeros
            // from coarse browser clocks and keep the original sample order.
            const sorted = [...times].sort((a, b) => a - b);
            submission[mode] = { times, p50: sorted[49], p95: sorted[94], p99: sorted[98], worst: sorted[99] };
          }
          if (i) runs.push({ ...result, ...paints, submission });
        }
      } finally {
        await probe.evaluate(p => p.dispose());
        await probe.dispose();
      }
      const median = key => runs.map(r => r[key]).sort((a, b) => a - b)[2];
      profiles.push({ count, runs, totalMs: median("totalMs"), pathMs: median("pathMs"), missMs: median("missMs"),
        baseMs: median("baseMs"), selectionMs: median("selectionMs"), panMs: median("panMs") });
      const label = await readFile(capture + "/geometry.fig." + count + ".label", "utf8");
      const atLabel = await canvas.evaluate(el => {
        const m = el.getContext("2d").getTransform();
        return { x: m.e + m.a * 392, y: m.f + m.d * 217 };
      });
      await canvas.click({ position: atLabel });
      await board.waitFor();
      assert.equal(await board.getAttribute("data-selection"), label, engine + " card label " + count);
      assert.equal(await tab.locator("#name").textContent(), "Label 1-9");
      assert(await tab.getByRole("spinbutton").first().isDisabled());
      await tab.screenshot({ path: capture + "/" + engine + "-card-label-" + count + ".png" });
      await canvas.press("Tab");
      await board.waitFor();
      assert.equal(await tab.locator("#name").textContent(), "Row 1-8");
      await canvas.press("Shift+Enter");
      await board.waitFor();
      assert.equal(await board.getAttribute("data-selection"), ids[1]);
      await canvas.press("Escape");
      await board.waitFor();
      assert.equal(await board.getAttribute("data-selection"), "");
      const point = await canvas.evaluate(el => {
        const m = el.getContext("2d").getTransform();
        return { x: Math.ceil(m.e + m.a * (272 + 232)), y: m.f + m.d * 118 };
      });
      await canvas.click({ position: point });
      await board.waitFor();
      assert.equal(await board.getAttribute("data-selection"), ids[1], engine + " second frame " + count);
      assert(await tab.getByRole("spinbutton").first().isDisabled());
      await tab.locator(".layers button").last().click();
      await board.waitFor();
      assert.equal(await board.getAttribute("data-selection"), ids.at(-1));
      assert(await tab.getByRole("spinbutton").last().isDisabled());
      await tab.screenshot({ path: capture + "/" + engine + "-cards-" + count + ".png" });
    } finally {
      await tab.close();
    }
  }
  await writeFile(capture + "/" + engine + "-pointer.json", JSON.stringify(profiles, null, 2));
  const [small, large] = profiles;
  const ratio = large.count / small.count;
  assert(large.missMs <= Math.max(small.missMs * ratio * 2, 1), engine + " miss scaling");
  assert(large.totalMs <= Math.max(small.totalMs * ratio * 2, 10), engine + " pointer scaling");
  assert(large.pathMs <= Math.max(small.pathMs * ratio * 2, 10), engine + " replay scaling");
}

async function queuedSection(browser, engine, mode = "touch") {
  if (mode === "touch") {
    await queuedSection(browser, engine, "mouse");
    await queuedSection(browser, engine, "early");
    await queuedSection(browser, engine, "late");
    await queuedSection(browser, engine, "layer");
    if (engine === "chromium") {
      await queuedSection(browser, engine, "cancel");
      await queuedSection(browser, engine, "layer-cancel");
      await queuedSection(browser, engine, "layer-blur-cancel");
    }
  }
  const tab = await browser.newPage({ locale: "en", hasTouch: true, viewport: { width: 1600, height: 960 } });
  tab.setDefaultTimeout(8000);
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", error => errors.push(error.message));
    await tab.goto(origin);
    await tab.getByTestId("welcome-skip").click();
    const pending = tab.waitForEvent("filechooser");
    await tab.getByTestId("home-open").click();
    await (await pending).setFiles(capture + "/geometry.fig.section-clicks.fig");
    const board = tab.locator('[data-revision="0"][data-dirty="false"][aria-busy="false"]');
    await board.waitFor();
    const canvas = tab.locator("canvas[tabindex]:visible");
    const padding = await canvas.evaluate(c => {
      const m = c.getContext("2d").getTransform();
      return { x: m.e + 700 * m.a, y: m.f + 400 * m.d };
    });
    await canvas.click({ position: padding });
    await board.waitFor();
    assert.equal(await tab.locator(".inspector #name").innerText(), "Section");
    const sectionId = await board.getAttribute("data-selection");
    assert(sectionId);
    const drag = mode === "early" || mode === "late";
    let full;
    if (drag) {
      await canvas.press("Escape");
      await board.waitFor();
      const position = await canvas.evaluate(c => {
        const m = c.getContext("2d").getTransform();
        return { x: m.e + 450 * m.a, y: m.f + 180 * m.d };
      });
      await canvas.click({ position, button: "right" });
      await board.waitFor();
      assert.equal(await tab.locator(".inspector #name").innerText(), "Full");
      full = await board.getAttribute("data-selection");
      assert(full && full !== sectionId);
    }
    await tab.getByTestId("insert").click();
    const idle = tab.locator('[aria-busy="false"][data-revision="1"]');
    await idle.waitFor();
    const rectId = await idle.getAttribute("data-selection");
    await canvas.press("Escape");
    await idle.waitFor();
    assert.equal(await idle.getAttribute("data-selection"), "");
    await tab.getByTestId("view-menu").click();
    await tab.getByTestId("split-right").click();
    await canvas.nth(1).waitFor();
    await idle.waitFor();
    const active = tab.locator("section.current canvas[tabindex]:visible");
    const position = await active.evaluate(c => {
      const m = c.getContext("2d").getTransform();
      return { x: m.e + 50 * m.a, y: m.f + 50 * m.d };
    });
    await active.click({ position });
    await idle.waitFor();
    assert.equal(await idle.getAttribute("data-selection"), rectId);
    const field = tab.getByRole("spinbutton").first();
    await field.fill("580");
    await tab.evaluate(() => {
      const post = Worker.prototype.postMessage;
      Worker.prototype.postMessage = function (message, ...args) {
        if (message.intent?.kind !== "move") return post.call(this, message, ...args);
        Worker.prototype.postMessage = post;
        window.finishEdit = () => post.call(this, message, ...args);
      };
    });
    const blur = mode === "layer-blur-cancel";
    if (!blur) {
      await field.press("Enter");
      await tab.waitForFunction(() => !!window.finishEdit);
    }
    const dest = tab.locator("section:not(.current) canvas[tabindex]:visible");
    const target = await dest.elementHandle();
    const layer = mode.startsWith("layer");
    const cancel = mode.endsWith("cancel");
    const point = await dest.evaluate((c, layer) => {
      const m = c.getContext("2d").getTransform(), b = c.getBoundingClientRect();
      // Hit the rectangle where it was pressed, before its move to X 580.
      const [x, y] = layer ? [50, 50] : [700, 400];
      return [b.x + m.e + x * m.a, b.y + m.f + y * m.d];
    }, layer);
    assert(await target.evaluate((c, point) => c.getRootNode().elementFromPoint(...point) === c, point));
    if (drag) {
      const end = await dest.evaluate(c => {
        const m = c.getContext("2d").getTransform(), b = c.getBoundingClientRect();
        return [b.x + m.e + 270 * m.a, b.y + m.f + 65 * m.d];
      });
      const pixel = () => target.evaluate(c => {
        const ctx = c.getContext("2d");
        const sample = ctx.getTransform().transformPoint({ x: 540, y: 300 });
        return [...ctx.getImageData(sample.x, sample.y, 1, 1).data];
      });
      const before = await pixel();
      await tab.mouse.move(...point);
      await tab.mouse.down();
      await tab.mouse.move(...end, { steps: 5 });
      const preview = await pixel();
      assert.notDeepEqual(preview, before);
      if (mode === "early") {
        await tab.evaluate(() => window.finishEdit());
        await tab.locator('[aria-busy="false"][data-revision="2"]').waitFor();
        assert.deepEqual(await pixel(), preview);
      }
      assert(await target.evaluate(c => !c.matches("section.current canvas")));
      await tab.mouse.up();
    } else if (cancel) {
      const session = await tab.context().newCDPSession(tab);
      try {
        const first = { x: point[0], y: point[1], id: 1 };
        await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [first] });
        if (blur) await tab.waitForFunction(() => !!window.finishEdit);
        await session.send("Input.dispatchTouchEvent", { type: "touchCancel", touchPoints: [] });
      } finally {
        await session.detach();
      }
    } else if (mode === "mouse") await tab.mouse.click(...point);
    else await tab.touchscreen.tap(...point);
    if (mode !== "early") await tab.evaluate(() => window.finishEdit());

    const moved = tab.locator('[aria-busy="false"][data-revision="2"]');
    await moved.waitFor();
    if (cancel) {
      assert(await target.evaluate(c => !c.matches("section.current canvas")));
      assert.equal(await moved.getAttribute("data-selection"), rectId);
    } else {
      await tab.waitForFunction(c => c.matches("section.current canvas:focus"), target);
      assert.equal(await moved.getAttribute("data-selection"), layer ? rectId : drag ? full : sectionId, "queued section " + mode);
    }
  } finally {
    await tab.close();
  }
}

async function observeDimensions(canvas) {
  await canvas.evaluate(c => {
    const ctx = c.getContext("2d"), draw = ctx.fillText;
    ctx.fillText = function (text, ...args) {
      if (text.includes(" × ")) {
        const { a, b, e, f } = this.getTransform();
        c.label = { text, a, b, e, f };
      }
      return draw.call(this, text, ...args);
    };
  });
}

async function checkDimensions(canvas, text, x, y, angle, ratio = 1) {
  const label = await canvas.evaluate(c => c.label);
  assert.equal(label?.text, text);
  assert(Math.hypot(label.a / ratio - Math.cos(angle), label.b / ratio - Math.sin(angle)) < 0.00001);
  assert(Math.hypot(label.e / ratio - x, label.f / ratio - y) < 0.01);
}

async function sectionClicks(browser, engine, scene = "section-clicks") {
  if (scene === "section-clicks") {
    for (const other of ["section-painted", "stack-clip", "stack-open", "stack-locked", "empty-clear", "both-clear", "section-pair", "over-solid", "over-glass", "section-swatches", "section-order", "painted-parent", "painted-row", "text-stack", "mixed-row", "mixed-marquee", "turned-title", "diagonal-caption"])
      await sectionClicks(browser, engine, other);
  }
  const painted = scene === "section-painted";
  const tab = await browser.newPage({ locale: "en", hasTouch: true, viewport: { width: 1600, height: 960 } });
  tab.setDefaultTimeout(8000);
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", error => errors.push(error.message));
    if (scene === "section-pair") await tab.addInitScript(observeBitmaps);
    await tab.goto(origin);
    await tab.getByTestId("welcome-skip").click();
    const pending = tab.waitForEvent("filechooser");
    await tab.getByTestId("home-open").click();
    await (await pending).setFiles(capture + "/geometry.fig." + scene + ".fig");
    const board = tab.locator('[data-revision="0"][data-dirty="false"][aria-busy="false"]');
    await board.waitFor();
    const canvas = tab.locator("canvas[tabindex]:visible");
    const [x, y] = await canvas.evaluate(el => {
      const m = el.getContext("2d").getTransform(), b = el.getBoundingClientRect();
      if (m.a !== 1) throw Error("Expected unscaled section");
      return [b.left + m.e, b.top + m.f];
    });
    const ids = new Map();
    async function press(dx, dy, name, button = "left") {
      await tab.mouse.click(x + dx, y + dy, { button });
      await board.waitFor();
      const id = await board.getAttribute("data-selection");
      if (!name) return assert.equal(id, "");
      assert(id && !id.includes(","));
      const selected = tab.locator(".inspector #name");
      assert.equal((await selected.innerText()).trim(), name);
      if (ids.has(name)) assert.equal(id, ids.get(name));
      ids.set(name, id);
      assert(await tab.getByRole("spinbutton").first().isDisabled());
    }
    if (painted) {
      const edge = () => canvas.evaluate(c => {
        const ctx = c.getContext("2d"), { e, f } = ctx.getTransform();
        return [...ctx.getImageData(e + 400, f + 498, 1, 4).data];
      });
      const before = await edge();
      await tab.keyboard.down("Meta");
      await tab.mouse.move(x + 400, y + 320);
      const highlighted = await edge();
      // Core centers a two-screen-pixel stroke on the section boundary.
      const accent = [59, 130, 245, 255];
      assert.deepEqual(highlighted, [...before.slice(0, 4), ...accent, ...accent, ...before.slice(12)]);
      await tab.keyboard.up("Meta");
      await tab.mouse.move(x + 400, y + 510);
      assert.deepEqual(await edge(), before);
    }
    if (scene === "diagonal-caption" || scene === "turned-title") await observeDimensions(canvas);
    async function checkLabel(text, dx, dy, angle) {
      const box = await canvas.boundingBox();
      await checkDimensions(canvas, text, x + dx - box.x, y + dy - box.y, angle);
    }
    if (scene === "diagonal-caption") {
      await press(140, 60, "Caption", "right");
      // At the 45 degree tie, Core chooses the right edge and turns text back.
      const shift = 100 * Math.SQRT1_2;
      await checkLabel("200 × 40", 200 + shift, 120 + shift, -Math.PI / 4);
      await press(140, 180, "Paper", "right");
      await press(550, 350, "");
      for (const [dx, dy, expected] of [[140, 60, ids.get("Caption")], [110, 130, ""]]) {
        await tab.mouse.move(x + 20, y + 20);
        await tab.mouse.down();
        await tab.mouse.move(x + dx, y + dy, { steps: 5 });
        await tab.mouse.up();
        await board.waitFor();
        assert.equal(await board.getAttribute("data-selection"), expected);
        if (expected) await tab.screenshot({ path: capture + "/" + engine + "-caption.png" });
      }
      return;
    }
    if (scene === "turned-title") {
      await tab.keyboard.down("Meta");
      try {
        await press(150, 110, "Title");
        await checkLabel("200 × 30", 150, 165, 0);
        await tab.screenshot({ path: capture + "/" + engine + "-turned-title.png" });
        await press(168, 110, "Title");
        await press(169, 110, "Board");
        await press(100, 60, "Board");
        await press(150, 40, "Board");
      } finally { await tab.keyboard.up("Meta"); }
      // Keep the right edge under the wheel pointer. Two screen pixels
      // of padding still hit at 2x, four reach the painted board.
      const [ax, ay, left, top] = await canvas.evaluate(el => {
        const m = el.getContext("2d").getTransform(), b = el.getBoundingClientRect();
        const clientX = Math.round(b.left + m.e + 165), clientY = Math.round(b.top + m.f + 110);
        for (let i = 0; i < 10; ++i)
          el.dispatchEvent(new WheelEvent("wheel", { bubbles: true, cancelable: true, ctrlKey: true,
            deltaY: -5, clientX, clientY }));
        return [clientX - b.left - m.e, clientY - b.top - m.f, m.e, m.f];
      });
      await tab.waitForFunction(() => {
        const c = document.querySelector("[data-revision]").shadowRoot.querySelector("canvas");
        return Math.abs(c.getContext("2d").getTransform().a - 2) < 0.00001;
      });
      await board.waitFor();
      assert.equal(await board.getAttribute("data-selection"), ids.get("Board"));
      const [tx, ty] = await canvas.evaluate(el => {
        const m = el.getContext("2d").getTransform();
        return [m.e, m.f];
      });
      assert(Math.hypot(tx + ax - left, ty + ay - top) < 0.01);
      await tab.keyboard.down("Meta");
      try {
        await press(2 * 166 - ax, 2 * 110 - ay, "Title");
        await press(2 * 167 - ax, 2 * 110 - ay, "Board");
      } finally { await tab.keyboard.up("Meta"); }
      return;
    }
    if (scene === "mixed-marquee") {
      for (const start of [20, 360]) {
        await tab.mouse.move(x + start, y + 20);
        await tab.mouse.down();
        await tab.mouse.move(x + 490, y + 240, { steps: 5 });
        await tab.mouse.up();
        await board.waitFor();
        if (start === 20) {
          assert.equal(await tab.locator(".inspector #name").innerText(), "Stack");
          await tab.screenshot({ path: capture + "/" + engine + "-mixed-marquee.png" });
        } else assert.equal(await board.getAttribute("data-selection"), "");
      }
      return;
    }
    if (scene === "mixed-row") {
      for (const [dx, dy, row] of [[240, 70, "Light Row 1"], [100, 470, "Dark Row 2"]]) {
        ids.delete("Rows"); // Each section has its own Rows frame.
        await press(dx, dy, row);
        await press(240, 280, "");
        await press(dx, dy, row, "right");
        await tab.keyboard.down("Meta");
        try { await press(dx, dy, "Rows"); } finally { await tab.keyboard.up("Meta"); }
      }
      await tab.keyboard.down("Meta");
      try { await press(100, 70, "Light Row 1 Card 1"); } finally { await tab.keyboard.up("Meta"); }
      // Keyboard traversal follows the layer list, including hidden cards.
      async function step(key, name) {
        await canvas.press(key);
        await board.waitFor();
        const selected = (await board.getAttribute("data-selection")).split(",");
        assert(selected.every(Boolean));
        if (name) {
          assert.equal(selected.length, 1);
          assert.equal(await tab.locator(".inspector #name").innerText(), name);
        }
        return selected;
      }
      const card = await step("Shift+Enter", "Card 1");
      await step("Tab", "Card 3");
      const hidden = await step("Tab", "Card 2");
      const pair = await step("Enter");
      assert.equal(new Set(pair).size, 2);
      assert.deepEqual(await step("Tab"), [...pair].reverse());
      assert.deepEqual(await step("Shift+Enter", "Card 2"), hidden);
      assert.deepEqual(await step("Tab", "Card 1"), card);
      await tab.screenshot({ path: capture + "/" + engine + "-mixed-card.png" });
      return;
    }
    if (scene === "text-stack") {
      await press(100, 110, "Stack");
      await press(100, 110, "Stack");
      await tab.keyboard.down("Meta");
      try { await press(100, 60, "Title"); } finally { await tab.keyboard.up("Meta"); }
      await press(100, 110, "Stack");
      await press(100, 60, "Title", "right");
      await press(100, 110, "Stack", "right");
      return;
    }
    if (scene === "painted-parent") {
      await press(170, 70, "Light Row 1");
      await press(240, 280, "");
      await press(170, 70, "Light Row 1", "right");
      await tab.keyboard.down("Meta");
      try { await press(170, 70, "Rows"); } finally { await tab.keyboard.up("Meta"); }
      return;
    }
    if (scene === "painted-row") {
      await tab.mouse.dblclick(x + 100, y + 70);
      await board.waitFor();
      assert.equal(await tab.locator(".inspector #name").innerText(), "Card 1");
      await press(240, 104, "Card 2");
      await tab.keyboard.down("Meta");
      try { await press(240, 104, "Light Row 1"); } finally { await tab.keyboard.up("Meta"); }
      return;
    }
    if (scene === "section-order") {
      await press(135, 100, "First");
      await canvas.press("Tab");
      await board.waitFor();
      assert.equal(await tab.locator(".inspector #name").innerText(), "Third");
      await press(220, 100, "Second", "right");
      await press(135, 220, "First");
      await tab.screenshot({ path: capture + "/" + engine + "-section-order.png" });
      return;
    }
    if (scene === "section-swatches") {
      async function drill(dx, dy, name) {
        await tab.mouse.dblclick(x + dx, y + dy);
        await board.waitFor();
        assert.equal(await tab.locator(".inspector #name").innerText(), name);
        assert(await tab.getByRole("spinbutton").first().isDisabled());
      }
      for (const [dx, dy, target] of [[170, 70, "Light Row 1"], [240, 130, "Rows"], [240, 104, "Light Row 1"]]) {
        await press(dx, dy, target);
        await press(240, 280, "");
        await press(dx, dy, target, "right");
        await press(240, 280, "");
        for (const key of ["Meta", "Control"]) {
          await tab.keyboard.down(key);
          try { await press(dx, dy, "Rows"); } finally { await tab.keyboard.up(key); }
          await press(240, 280, "");
        }
      }
      // Deliver both clicks before the worker can acknowledge the first.
      async function rapid(name) {
        await canvas.evaluate((c, [x, y]) => {
          for (const detail of [1, 2]) {
            const options = { bubbles: true, cancelable: true, clientX: x, clientY: y,
              detail, pointerId: 1, pointerType: "mouse", isPrimary: true };
            c.dispatchEvent(new PointerEvent("pointerdown", { ...options, buttons: 1 }));
            c.dispatchEvent(new MouseEvent("mousedown", { ...options, buttons: 1 }));
            c.dispatchEvent(new PointerEvent("pointerup", options));
            c.dispatchEvent(new MouseEvent("mouseup", options));
          }
        }, [x + 240, y + 70]);
        await board.waitFor();
        assert.equal(await tab.locator(".inspector #name").innerText(), name);
      }
      await rapid("Card 2");
      await rapid("Light Row 1 Card 2");
      await canvas.press("Shift+Enter");
      await board.waitFor();
      assert.equal(await tab.locator(".inspector #name").innerText(), "Card 2");
      await canvas.press("Tab");
      await board.waitFor();
      assert.equal(await tab.locator(".inspector #name").innerText(), "Card 1");
      await press(20, 250, "");
      await press(20, 250, "Light");
      await press(240, 280, "");
      await press(240, 70, "Light Row 1");
      await drill(240, 70, "Card 2");
      await drill(240, 70, "Light Row 1 Card 2");
      await press(380, 170, "Light Row 2");
      await press(100, 470, "Dark Row 2");
      await drill(100, 470, "Card 1");
      await drill(100, 470, "Dark Row 2 Card 1");
      await tab.screenshot({ path: capture + "/" + engine + "-swatches.png" });
      await press(240, 280, "");
      return;
    }
    if (scene.startsWith("over-")) {
      const transparent = scene === "over-glass";
      const pixels = () => canvas.evaluate(c => c.toDataURL());
      await tab.mouse.move(x + 25, y + 25);
      const resting = await pixels();
      await tab.mouse.move(x + 100, y + 110);
      assert.equal((await pixels()) !== resting, transparent, scene + " hover through section");
      await press(100, 110, transparent ? "Light A chip" : "Dark");
      await press(150, 130, "");
      await press(150, 130, "Dark A", "right");
      await press(150, 130, "");
      await tab.mouse.move(x + 150, y + 130);
      await tab.mouse.down();
      await tab.mouse.move(x + 530, y + 230, { steps: 5 });
      await tab.mouse.up();
      await board.waitFor();
      assert.equal(await tab.locator(".inspector #name").innerText(), "Dark A chip");
      return;
    }
    if (scene === "section-pair") {
      await press(120, 100, "Light A chip");
      await press(120, 400, "Dark A chip");
      const chips = () => canvas.evaluate(c => {
        const ctx = c.getContext("2d"), { e, f } = ctx.getTransform();
        return [100, 400].map(y => [...ctx.getImageData(e + 120, f + y, 1, 1).data]);
      });
      await canvas.press("Escape");
      await board.waitFor();
      const original = await chips();
      assert.notDeepEqual(original[0], original[1]);
      const [worker] = tab.workers();
      const id = ids.get("Light A chip");
      const parents = await worker.evaluate(ids => {
        const graph = self.viewportTestGraph();
        return [...ids.map(id => graph.getNode(id).parentId), graph.getPages()[0].id];
      }, [id, ids.get("Dark A chip")]);
      const [light, dark, page] = parents;
      const section = await worker.evaluate(id => self.viewportTestGraph().getNode(id).parentId, light);
      for (const target of [id, light, section]) {
        for (const opacity of [0, 1]) {
          await press(460, 400, "Dark B chip");
          await worker.evaluate(({ target, opacity }) => {
            self.viewportTestGraph().updateNode(target, { opacity });
          }, { target, opacity });
          await canvas.press("Escape");
          await board.waitFor();
          const [a, b] = await chips();
          assert.deepEqual(b, original[1]);
          if (opacity) assert.deepEqual(a, original[0]);
          else if (target === section) assert.equal(a[3], 0);
          else assert.notDeepEqual(a, original[0]);
          assert.equal(await tab.evaluate(() => window.liveBitmaps()), target === section && !opacity ? 1 : 2);
        }
      }
      console.log(engine, "nested and section opacity passed");
      // Move between sections at the same local coordinates. Then lift
      // the chip out to the page and back at the same world coordinates.
      for (const [parent, preserve] of [[dark, false], [light, false], [page, true], [light, true]]) {
        await press(460, 400, "Dark B chip");
        await worker.evaluate(({ id, parent, preserve }) => {
          const graph = self.viewportTestGraph();
          if (preserve) graph.reparentNode(id, parent);
          else graph.insertChildAt(id, parent, 1);
        }, { id, parent, preserve });
        if (parent === dark) {
          // Delay the second replacement. The first decoded bitmap must
          // not appear alone or evict either image on the current canvas.
          await tab.evaluate(() => {
            const create = window.createImageBitmap;
            let calls = 0;
            window.createImageBitmap = async (...args) => {
              if (++calls === 2) {
                window.createImageBitmap = create;
                await new Promise(resolve => { window.resumeDecode = resolve; });
              }
              return create(...args);
            };
          });
        }
        await canvas.press("Escape");
        if (parent === dark) {
          await tab.waitForFunction(() => window.resumeDecode && window.liveBitmaps() === 3);
          await tab.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
          assert.deepEqual(await chips(), original);
          assert.equal(await tab.evaluate(() => window.liveBitmaps()), 3);
          await tab.evaluate(() => window.resumeDecode());
        }
        await board.waitFor();
        assert.deepEqual(await chips(), parent === dark ? [[255, 255, 255, 255], original[0]] : original);
        assert.equal(await tab.evaluate(() => window.liveBitmaps()), parent === page ? 3 : 2);
        if (parent === page) {
          // The new root can move independently. Its former section
          // must no longer have the chip baked into the white frame.
          for (const x of [210, 80]) {
            await press(460, 400, "Dark B chip");
            await worker.evaluate(({ id, x }) => self.viewportTestGraph().updateNode(id, { x }), { id, x });
            await canvas.press("Escape");
            await board.waitFor();
            assert.deepEqual(await chips(), x === 210 ? [[255, 255, 255, 255], original[1]] : original);
          }
        }
      }
      // Add and delete the same green patch as a child and as a root.
      for (const parent of [light, page]) {
        let patch;
        for (const add of [true, false]) {
          await press(460, 400, "Dark B chip");
          patch = await worker.evaluate(({ parent, page, patch }) => {
            const graph = self.viewportTestGraph();
            if (patch) return graph.deleteNode(patch);
            const start = parent === page ? 80 : 40;
            return graph.createNode("RECTANGLE", parent, {
              x: start, y: start, width: 120, height: 60,
              fills: [{ type: "SOLID", color: { r: 0, g: 1, b: 0, a: 1 }, opacity: 1, visible: true }],
            }).id;
          }, { parent, page, patch });
          await canvas.press("Escape");
          await board.waitFor();
          assert.deepEqual(await chips(), add ? [[0, 255, 0, 255], original[1]] : original);
          assert.equal(await tab.evaluate(() => window.liveBitmaps()), add && parent === page ? 3 : 2);
        }
      }
      await press(460, 400, "Dark B chip");
      await press(460, 400, "Dark B chip", "right");
      async function step(key, name) {
        await canvas.press(key);
        await board.waitFor();
        assert.equal(await tab.locator(".inspector #name").innerText(), name);
        if (ids.has(name)) assert.equal(await board.getAttribute("data-selection"), ids.get(name));
      }
      await step("Shift+Enter", "Dark B");
      await step("Tab", "Dark A");
      await step("Enter", "Dark A chip");
      await step("Shift+Enter", "Dark A");
      await step("Shift+Enter", "Dark");
      await tab.keyboard.down("Shift");
      try { await press(460, 400, "Dark B chip"); } finally { await tab.keyboard.up("Shift"); }
      await press(120, 280, "");
      await tab.mouse.move(x + 20, y + 330);
      await tab.mouse.down();
      await tab.mouse.move(x + 480, y + 460, { steps: 5 });
      await tab.mouse.up();
      await board.waitFor();
      assert.equal(await tab.locator(".inspector #name").innerText(), "Dark A, Dark B");
      await tab.screenshot({ path: capture + "/" + engine + "-section-pair.png" });
      await press(120, 280, "");
      assert.equal(await board.getAttribute("data-undo"), "");
      return;
    }
    if (scene.endsWith("-clear")) {
      const clear = scene === "both-clear";
      for (const button of ["left", "right"]) await press(150, 155, clear ? "" : "Empty", button);
      if (!clear) {
        await tab.mouse.dblclick(x + 150, y + 155);
        await board.waitFor();
        assert.equal(await board.getAttribute("data-selection"), ids.get("Empty"));
      }
      for (const key of ["Meta", "Control"]) {
        await press(330, 110, "Child");
        await tab.keyboard.down(key);
        try { await press(150, 155, clear ? "" : "Section"); } finally { await tab.keyboard.up(key); }
      }
      await tab.mouse.move(x + 450, y + 180);
      await tab.mouse.down();
      await tab.mouse.move(x + 140, y + 85, { steps: 5 });
      await tab.mouse.up();
      await board.waitFor();
      assert.equal(await board.getAttribute("data-selection"), ids.get("Child"));
      assert.equal(await board.getAttribute("data-undo"), "");
      return;
    }
    if (scene.startsWith("stack-")) {
      const clip = scene === "stack-clip";
      if (clip) {
        // Clear's right edge is x=300. Front extends 60 units past it.
        const colors = () => canvas.evaluate(c => {
          const ctx = c.getContext("2d"), { e, f } = ctx.getTransform();
          return [260, 335].map(x => [...ctx.getImageData(e + x, f + 180, 1, 1).data]);
        });
        const front = [255, 102, 51, 255], back = [51, 153, 255, 255];
        assert.deepEqual(await colors(), [front, back]);
        for (const clipsContent of [false, true]) {
          await press(200, 305, "Stack");
          await tab.workers()[0].evaluate(({ id, clipsContent }) => {
            const graph = self.viewportTestGraph();
            const frame = graph.getChildren(id).find(row => row.name === "Clear");
            graph.updateNode(frame.id, { clipsContent });
          }, { id: ids.get("Stack"), clipsContent });
          await canvas.press("Escape");
          await board.waitFor();
          assert.deepEqual(await colors(), [front, clipsContent ? back : front]);
          await press(335, 180, clipsContent ? "Back" : "Front");
          await canvas.press("Escape");
          await board.waitFor();
        }
      }
      if (scene === "stack-open") {
        const front = [255, 102, 51, 255], back = [51, 153, 255, 255];
        await press(260, 180, "Front");
        // Hide and restore Front, then move Clear behind Base and back.
        for (const [reorder, onTop] of [[false, false], [false, true], [true, false], [true, true]]) {
          await tab.workers()[0].evaluate(({ id, reorder, onTop }) => {
            const graph = self.viewportTestGraph();
            if (reorder) {
              const frame = graph.getNode(graph.getNode(id).parentId);
              graph.insertChildAt(frame.id, frame.parentId, onTop ? 1 : 0);
            } else graph.updateNode(id, { visible: onTop });
          }, { id: ids.get("Front"), reorder, onTop });
          await canvas.press("Escape");
          await board.waitFor();
          const pixel = await canvas.evaluate(c => {
            const ctx = c.getContext("2d"), { e, f } = ctx.getTransform();
            return [...ctx.getImageData(e + 260, f + 180, 1, 1).data];
          });
          assert.deepEqual(pixel, onTop ? front : back);
          await press(260, 180, onTop ? "Front" : "Back");
        }
        // Move within Clear one axis at a time. Check both the newly
        // covered and uncovered parts of the underlying blue rectangle.
        for (const [changes, expected, hitX, hitY] of [
          [{ x: 20 }, [front, back, back], 190, 180],
          [{ y: 120 }, [back, back, front], 190, 230],
          [{ x: 80, y: 60 }, [back, front, back], 335, 180],
        ]) {
          await tab.workers()[0].evaluate(({ id, changes }) => {
            self.viewportTestGraph().updateNode(id, changes);
          }, { id: ids.get("Front"), changes });
          await canvas.press("Escape");
          await board.waitFor();
          const colors = await canvas.evaluate(c => {
            const ctx = c.getContext("2d"), { e, f } = ctx.getTransform();
            return [[190, 180], [335, 180], [190, 230]].map(([x, y]) =>
              [...ctx.getImageData(e + x, f + y, 1, 1).data]);
          });
          assert.deepEqual(colors, expected);
          await press(hitX, hitY, "Front");
        }
        await canvas.press("Escape");
        await board.waitFor();
      }
      await press(200, 305, "Stack");
      await press(200, 305, "");
      await press(200, 305, "Stack", "right");
      await press(200, 305, "");
      await tab.mouse.move(x + 200, y + 305);
      await tab.mouse.down();
      await tab.mouse.move(x + 120, y + 220, { steps: 5 });
      await tab.mouse.up();
      await board.waitFor();
      assert.equal(await tab.locator(".inspector #name").innerText(),
        scene === "stack-locked" ? "Base" : "Base, Clear");
      await canvas.press("Escape");
      await board.waitFor();
      for (const button of ["left", "right"]) {
        const front = scene === "stack-locked" ? (button === "right" ? "Clear" : "Back") : "Front";
        await press(190, 180, "Back", button);
        await press(260, 180, front, button);
        await press(300, 180, front, button);
        await press(335, 180, clip ? "Back" : front, button);
      }
      assert.equal(await board.getAttribute("data-undo"), "");
      await tab.screenshot({ path: capture + "/" + engine + "-" + scene + ".png" });
      return;
    }
    for (const key of ["Meta", "Control"]) {
      await tab.keyboard.down(key);
      try { await press(450, 180, "Full"); } finally { await tab.keyboard.up(key); }
      await press(450, 180, "");
    }
    // Only Full's direct child is in scope, even when the drag crosses Empty.
    await tab.mouse.move(x + 450, y + 180);
    await tab.mouse.down();
    await tab.mouse.move(x + 140, y + 85, { steps: 5 });
    await tab.mouse.up();
    await board.waitFor();
    assert.equal(await tab.locator(".inspector #name").innerText(), "Child");
    assert(await tab.getByRole("spinbutton").first().isDisabled());
    await press(450, 180, "");
    await press(330, 110, painted ? "Child" : "");
    if (painted) {
      await tab.screenshot({ path: capture + "/" + engine + "-section-child.png" });
      // A nested fill is baked into the section raster. Changing only
      // the child's paint must invalidate the cached ancestor.
      const [worker] = tab.workers();
      const childPixel = () => canvas.evaluate(c => {
        const ctx = c.getContext("2d"), { e, f } = ctx.getTransform();
        return [...ctx.getImageData(e + 330, f + 110, 1, 1).data];
      });
      const original = await childPixel();
      const fills = await worker.evaluate(id => {
        const graph = self.viewportTestGraph();
        const saved = graph.getNode(id).fills;
        graph.updateNode(id, { fills: [] });
        return saved;
      }, ids.get("Child"));
      await press(450, 180, "");
      assert.deepEqual(await childPixel(), [255, 255, 255, 255]);
      await worker.evaluate(({ id, fills }) => self.viewportTestGraph().updateNode(id, { fills }),
        { id: ids.get("Child"), fills });
      await press(450, 180, "Full", "right");
      assert.deepEqual(await childPixel(), original);
      await press(450, 180, "");
      await press(330, 110, "Child", "right");
      await press(450, 180, "");
      assert.equal(await board.getAttribute("data-undo"), "");
      return;
    }
    await press(700, 400, "Section");
    await canvas.press("Escape");
    await board.waitFor();
    for (const [dx, dy, name] of [[450, 180, "Full"], [150, 155, "Empty"], [700, 400, "Section"]]) {
      await press(dx, dy, name, "right");
      await canvas.press("Escape");
      await board.waitFor();
    }
    async function drag(dx, dy) {
      await tab.mouse.move(x + dx, y + dy);
      await tab.mouse.down();
      await tab.mouse.move(x + 500, y + 250, { steps: 10 });
      await tab.mouse.up();
      await board.waitFor();
    }
    // A cancelled marquee must neither commit its preview nor become a padding click.
    const readPadding = ([c, before]) => {
      const ctx = c.getContext("2d");
      const p = ctx.getTransform().transformPoint({ x: 270, y: 200 });
      const pixel = [...ctx.getImageData(p.x, p.y, 1, 1).data].join(",");
      return before === undefined ? pixel : pixel !== before;
    };
    const paddingPixel = async () => tab.evaluate(readPadding, [await canvas.elementHandle()]);
    const clearPadding = await paddingPixel();
    for (const reason of ["escape", "blur", "pointercancel", "switch"]) {
      await tab.mouse.move(x + 30, y + 50);
      await canvas.evaluate(c => c.addEventListener("pointerdown", e => c.dataset.pointer = e.pointerId, { once: true }));
      const captured = () => canvas.evaluate(c => c.hasPointerCapture(Number(c.dataset.pointer)));
      await tab.mouse.down();
      await tab.mouse.move(x + 500, y + 250, { steps: 4 });
      assert(await captured(), reason);
      assert.notEqual(await paddingPixel(), clearPadding, reason);
      if (reason === "escape") await tab.keyboard.press("Escape");
      if (reason === "blur") await tab.evaluate(() => window.dispatchEvent(new Event("blur")));
      if (reason === "pointercancel") await canvas.evaluate(c => c.dispatchEvent(
        new PointerEvent("pointercancel", { pointerId: Number(c.dataset.pointer) })));
      if (reason === "switch") {
        await tab.getByTestId("home").evaluate(button => button.click());
        await tab.getByTestId("file-search").waitFor();
        assert(!await tab.locator("canvas[tabindex]").first().evaluate(c =>
          c.hasPointerCapture(Number(c.dataset.pointer))));
        await tab.mouse.up();
        await tab.getByTestId(/^tab-/).click();
        await tab.locator("canvas:focus").waitFor();
      } else {
        assert(!await captured(), reason);
        await tab.mouse.up();
      }
      await board.waitFor();
      assert.equal(await board.getAttribute("data-selection"), "", reason);
      assert.equal(await board.getAttribute("data-undo"), "", reason);
      assert.equal(await paddingPixel(), clearPadding, reason);
    }
    // finishMarquee uses the final distance, even after crossing the threshold.
    for (const distance of [2, 3]) {
      await tab.mouse.move(x + 30, y + 50);
      await tab.mouse.down();
      await tab.mouse.move(x + 500, y + 250);
      await tab.mouse.move(x + 30 + distance, y + 50);
      await tab.mouse.up();
      await board.waitFor();
      assert.equal(await board.getAttribute("data-selection"), distance < 3 ? ids.get("Section") : "");
      await canvas.press("Escape");
      await board.waitFor();
    }
    // CanvasPointer.drag uses canvas coordinates. Subtract the driver's 50px pan.
    await drag(30, 50);
    const both = [ids.get("Empty"), ids.get("Full")].join(",");
    assert.equal(await board.getAttribute("data-selection"), both);
    await tab.mouse.click(x + 150, y + 155);
    await board.waitFor();
    assert.equal(await board.getAttribute("data-selection"), both);
    await tab.screenshot({ path: capture + "/" + engine + "-section-clicks.png" });
    await press(700, 400, "");
    await drag(80, 100);
    assert.equal(await board.getAttribute("data-selection"), ids.get("Empty"));
    await press(700, 400, "");
    await press(700, 400, "Section");
    await canvas.press("Escape");
    await board.waitFor();
    if (engine === "chromium") {
      const session = await tab.context().newCDPSession(tab);
      try {
        const send = (type, touchPoints) => session.send("Input.dispatchTouchEvent", { type, touchPoints });
        for (const finish of ["touchCancel", "touchEnd"]) {
          await send("touchStart", [{ x: x + 30, y: y + 50, id: 1 }]);
          await send("touchMove", [{ x: x + 500, y: y + 250, id: 1 }]);
          await tab.waitForFunction(readPadding, [await canvas.elementHandle(), clearPadding]);
          if (finish === "touchCancel")
            await tab.screenshot({ path: capture + "/chromium-section-touch.png" });
          assert.equal(await board.getAttribute("data-selection"), "");
          await send(finish, []);
          await board.waitFor();
          assert.equal(await board.getAttribute("data-selection"), finish === "touchEnd" ? both : "");
          assert.equal(await paddingPixel(), clearPadding, finish);
        }
        await canvas.press("Escape");
        await board.waitFor();
        const first = { x: x + 610, y: y + 420, id: 0 };
        const second = { x: x + 700, y: y + 420, id: 1 };
        for (const [type, touchPoints] of [
          ["touchStart", [first]], ["touchStart", [first, second]],
          ["touchMove", [first, { ...second, x: x + 745 }]], ["touchCancel", []],
        ]) {
          await session.send("Input.dispatchTouchEvent", { type, touchPoints });
          await board.waitFor();
          assert.equal(await board.getAttribute("data-selection"), "", type + " must not commit tap");
          if (type === "touchMove")
            assert.equal(await canvas.evaluate(el => el.getContext("2d").getTransform().a), 1.5);
        }
        assert.equal(await canvas.evaluate(el => el.getContext("2d").getTransform().a), 1);
      } finally {
        await session.detach();
      }
    }
    for (const expected of [ids.get("Section"), ""]) {
      await tab.touchscreen.tap(x + 750, y + 450);
      await board.waitFor();
      assert.equal(await board.getAttribute("data-selection"), expected, engine + " section tap");
    }
    for (const expected of [ids.get("Section"), ""]) {
      await canvas.evaluate((el, [clientX, clientY]) => {
        for (const type of ["pointerdown", "pointerup"])
          el.dispatchEvent(new PointerEvent(type, { pointerType: "pen", pointerId: 67,
            isPrimary: true, button: 0, clientX, clientY, bubbles: true, cancelable: true }));
      }, [x + 750, y + 450]);
      await board.waitFor();
      assert.equal(await board.getAttribute("data-selection"), expected, engine + " section pen");
    }
    assert.equal(await board.getAttribute("data-undo"), "");
  } finally {
    await tab.close();
  }
}

async function largeCover(browser, engine, heavy = false, fixture = "tall") {
  if (fixture === "tall") {
    if (!heavy) await largeCover(browser, engine, false, "narrow");
    await largeCover(browser, engine, heavy, "section");
  }
  const section = fixture === "section";
  const tab = await browser.newPage({ locale: "en", viewport: { width: 1280, height: 800 } });
  tab.setDefaultTimeout(heavy ? 120000 : 10000);
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", error => errors.push(error.message));
    await tab.goto(origin);
    await tab.getByTestId("welcome-skip").click();
    const pending = tab.waitForEvent("filechooser");
    await tab.getByTestId("home-open").click();
    await (await pending).setFiles(heavy
      ? resolve(source, section ? "tests/fixtures/material3.fig" : "tests/fixtures/nuxtui.fig")
      : capture + "/geometry.fig." + fixture + ".fig");
    const board = tab.locator('[data-revision="0"][data-dirty="false"][aria-busy="false"]');
    await board.or(tab.locator("output.error:visible")).first().waitFor();
    assert(await board.isVisible(), engine + " " + fixture + " " + await tab.locator("output.error:visible").allTextContents());
    const ids = (await board.getAttribute("data-children")).split(",");
    assert.equal(ids.length, heavy && !section ? 2 : 1);
    if (!heavy && fixture !== "narrow") {
      // An offset based on the text box instead of ink shifts the raster
      // left by over 100 units. Sample the fill 40 units from the right.
      const pixel = await tab.locator("canvas[tabindex]:visible").evaluate(el => {
        const ctx = el.getContext("2d"), m = ctx.getTransform();
        return [...ctx.getImageData(m.e + 280 * m.a, m.f + 2000 * m.d, 1, 1).data];
      });
      assert(pixel[3] === 255 && pixel[section ? 1 : 2] > 140 && pixel[0] < 85,
        engine + " " + (section ? "section" : "frame") + " ink offset " + pixel);
    }
    await tab.locator(".layers button").last().click();
    await board.waitFor();
    assert.equal(await board.getAttribute("data-selection"), ids.at(-1));
    assert(await tab.getByRole("spinbutton").first().isDisabled());
    if (section) {
      const canvas = tab.locator("canvas[tabindex]:visible");
      const box = await canvas.boundingBox();
      await canvas.press("Escape");
      await board.waitFor();
      assert.equal(await board.getAttribute("data-selection"), "");
      await tab.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      await board.waitFor();
      assert.equal(await board.getAttribute("data-selection"), heavy ? "54727:23604" : ids[0]);
      assert(await tab.getByRole("spinbutton").first().isDisabled());
      if (heavy) {
        assert.equal(await tab.locator(".inspector #name").innerText(), "Introduction");
        await tab.screenshot({ path: capture + "/" + engine + "-material3.png" });
        // Overview copy is a text sibling in Body, near the bottom of the section.
        const point = await canvas.evaluate(c => {
          const m = c.getContext("2d").getTransform();
          return [m.e + (2150 + 1937) * m.a, m.f + (-3033 + 5538) * m.d];
        });
        await tab.mouse.click(box.x + point[0], box.y + point[1]);
        await board.waitFor();
        assert.equal(await board.getAttribute("data-selection"), "58956:9357");
        assert.equal(await tab.locator(".inspector #name").innerText(), "Overview copy");
        assert(await tab.getByRole("spinbutton").first().isDisabled());
        await tab.screenshot({ path: capture + "/" + engine + "-material3-text.png" });
      }
    } else if (heavy) {
      await tab.screenshot({ path: capture + "/" + engine + "-nuxtui.png" });
    } else {
      const canvas = tab.locator("canvas[tabindex]:visible");
      const page = await board.getAttribute("data-page");
      await canvas.press("PageDown");
      await tab.locator("output.error").filter({ hasText: "This page has unsupported layers." }).waitFor();
      assert.equal(await board.getAttribute("data-page"), page);
      assert.equal(await board.getAttribute("data-selection"), ids[0]);
    }
  } finally {
    await tab.close();
  }
}

async function navigationReversals(browser, engine, leaves = 0, nested = false) {
  if (!nested && (leaves === "material3" || typeof leaves === "number" && leaves > 0))
    await navigationReversals(browser, engine, leaves, true);
  const label = nested && typeof leaves === "number"
    ? await readFile(capture + "/geometry.fig." + leaves + ".label", "utf8") : null;
  if (!leaves) {
    for (const size of [500, 2000, "diagonal-caption", "reflect-11"]) await navigationReversals(browser, engine, size);
  }
  // Pinned first-page IDs and union of top-level boxes from the FIG reader.
  const fixture = {
    material3: { ids: ["55870:2704"], bounds: [2150, -3033, 2028, 5576] },
    nuxtui: { ids: ["3740:114479", "3724:67"], bounds: [-6283, 1086, 3560, 5230] },
  }[leaves];
  const caption = leaves === "diagonal-caption";
  const mirrored = leaves === "reflect-11";
  const reflected = capture + "/geometry.fig.reflect-11";
  // Fit the reflected section by its rotated world box. Reflection
  // keeps the centre and absolute extents unchanged.
  const angle = 25 * Math.PI / 180;
  const spanX = 500 * Math.cos(angle) + 350 * Math.sin(angle);
  const spanY = 350 * Math.cos(angle) + 500 * Math.sin(angle);
  const rotated = [390 - spanX / 2, 315 - spanY / 2, spanX, spanY];
  const sample = mirrored && JSON.parse(await readFile(reflected + ".json", "utf8"))[0];
  const anchor = mirrored && JSON.parse(await readFile(reflected + ".labels", "utf8"))[0];
  const checkpoints = [];
  let events = 0;
  for (const name of ["momentum-pan", "pinch", "repeated-pinch"]) {
    const file = resolve(source, "tests/fixtures/navigation/gestures/synthetic-" + name + "-reversal.json");
    const { wheel, environment } = JSON.parse(await readFile(file, "utf8"));
    events += wheel.length;
    const { viewportWidth, viewportHeight, devicePixelRatio } = environment;
    const tab = await browser.newPage({ locale: "en", deviceScaleFactor: devicePixelRatio,
      viewport: { width: viewportWidth, height: viewportHeight } });
    tab.setDefaultTimeout(fixture ? 120000 : leaves ? 30000 : 6000);
    try {
      await tab.route("**/*", localOnly);
      tab.on("pageerror", error => errors.push(error.message));
      await tab.goto(origin);
      await tab.getByTestId("welcome-skip").click();
      if (leaves) {
        const pending = tab.waitForEvent("filechooser");
        await tab.getByTestId("home-open").click();
        await (await pending).setFiles(fixture
          ? resolve(source, "tests/fixtures/" + leaves + ".fig")
          : capture + "/geometry.fig." + leaves + ".fig");
      } else {
        await tab.getByTestId("home-new-design").click();
        await tab.getByTestId("insert").click();
      }
      const board = tab.locator(`[data-revision="${leaves ? 0 : 1}"][aria-busy="false"]`);
      await board.waitFor();
      const cards = (await board.getAttribute("data-children")).split(",");
      if (fixture) assert.deepEqual(cards, fixture.ids);
      else assert.equal(cards.length, leaves && !caption && !mirrored ? leaves / 10 : 1);
      const canvas = tab.locator("canvas[tabindex]:visible");
      const box = await canvas.boundingBox();
      const camera = () => canvas.evaluate(el => {
        const { a, e, f } = el.getContext("2d").getTransform();
        return [a, e, f].map(v => v / devicePixelRatio);
      });
      if (caption || mirrored) await observeDimensions(canvas);
      let [zoom, x, y] = await camera();
      if (leaves) {
        // Pinned large-document.ts uses 240 by 236 cards with 32 point gaps.
        const columns = Math.ceil(Math.sqrt(cards.length));
        const [left, top, width, height] = fixture?.bounds ?? (mirrored ? rotated : caption ? [0, 0, 600, 400] :
          [0, 0, columns * 272 - 32, Math.ceil(cards.length / columns) * 268 - 32]);
        const [w, h] = await canvas.evaluate(el => [el.clientWidth, el.clientHeight]);
        const fit = Math.min(1, (w - 64) / width, (h - 80) / height);
        assert(Math.abs(zoom - fit) < 0.00001 && Math.abs(x + left * fit - Math.round((w - width * fit) / 2)) < 0.01 &&
          Math.abs(y + top * fit - Math.round((h - height * fit) / 2)) < 0.01, engine + " initial card fit " + leaves);
      } else assert.deepEqual([zoom, x, y], [1, 32, 40]);
      if (mirrored) {
        await tab.mouse.click(box.x + x + sample[0] * zoom, box.y + y + sample[1] * zoom);
        await board.waitFor();
      } else if (label !== null) {
        await tab.mouse.click(box.x + x + 392 * zoom, box.y + y + 217 * zoom);
        await board.waitFor();
        assert.equal(await tab.locator(".inspector #name").innerText(), "Label 1-9");
      } else if (nested) {
        // The Overview copy text is near the lower right of Body.
        await tab.mouse.click(box.x + x + (2150 + 1937) * zoom, box.y + y + (-3033 + 5538) * zoom);
        await board.waitFor();
        assert.equal(await tab.locator(".inspector #name").innerText(), "Overview copy");
      } else if (caption) {
        await tab.mouse.click(box.x + x + 140 * zoom, box.y + y + 60 * zoom, { button: "right" });
        await board.waitFor();
        assert.equal(await tab.locator(".inspector #name").innerText(), "Caption");
      } else if (leaves) {
        await tab.locator(".layers button").last().click();
        await board.waitFor();
      }
      const selected = await board.getAttribute("data-selection");
      if (mirrored) assert.equal(selected, sample[2]);
      else if (caption) assert(selected && !cards.includes(selected) && !selected.includes(","));
      else assert.equal(selected, label ?? (nested ? "58956:9357" : cards.at(-1)));
      assert.deepEqual(await camera(), [zoom, x, y], "selection changed the camera");
      // Pause at each reversal. Preserve the intervals within each burst.
      for (let i = 0; i < wheel.length;) {
        const start = i;
        do {
          const e = wheel[i++];
          assert(e.clientX >= box.x && e.clientX < box.x + box.width &&
            e.clientY >= box.y && e.clientY < box.y + box.height);
          if (e.ctrlKey) {
            const scale = 2 ** (-e.deltaY / 50);
            const px = e.clientX - box.x, py = e.clientY - box.y;
            x = px + (x - px) * scale;
            y = py + (y - py) * scale;
            zoom *= scale;
          } else {
            x -= 2 * e.deltaX;
            y -= 2 * e.deltaY;
          }
        } while (i < wheel.length && wheel[i].deltaY * wheel[start].deltaY > 0);
        await canvas.evaluate(async (el, events) => {
          el.label = null;
          const t = performance.now() - events[0].timeMs;
          for (const init of events) {
            const delay = t + init.timeMs - performance.now();
            if (delay > 0) await new Promise(resolve => setTimeout(resolve, delay));
            if (el.dispatchEvent(new WheelEvent("wheel", init))) throw Error("wheel default");
          }
        }, wheel.slice(start, i));
        await tab.waitForFunction(([zoom, x, y]) => {
          const c = document.querySelector("[data-revision]").shadowRoot.querySelector("canvas[tabindex]");
          const m = c.getContext("2d").getTransform();
          return Math.abs(m.a / devicePixelRatio - zoom) < 0.00001 &&
            Math.hypot(m.e / devicePixelRatio - x, m.f / devicePixelRatio - y) < 0.01;
        }, [zoom, x, y]);
        await board.waitFor();
        assert.equal(await board.getAttribute("data-selection"), selected, engine + " " + name + " event " + i);
        assert.equal(await board.getAttribute("data-undo"), leaves ? "" : "Create rectangle");
        if (leaves) assert.equal(await board.getAttribute("data-dirty"), "false");
        const actual = await camera();
        assert(Math.abs(actual[0] - zoom) < 0.00001 && Math.hypot(actual[1] - x, actual[2] - y) < 0.01,
          engine + " settled camera " + leaves + " " + name + " event " + i);
        if (mirrored) {
          await checkDimensions(canvas, "70 × 30", x + anchor.x * zoom, y + anchor.y * zoom,
            anchor.rotation * Math.PI / 180, devicePixelRatio);
        }
        if (caption) {
          const shift = 100 * Math.SQRT1_2;
          await checkDimensions(canvas, "200 × 40", x + (200 + shift) * zoom,
            y + (120 + shift) * zoom, -Math.PI / 4, devicePixelRatio);
        }
        checkpoints.push({ name, events: i, selected, expected: [zoom, x, y], actual });
      }
    } finally {
      await tab.close();
    }
  }
  assert.equal(events, 49);
  assert.equal(checkpoints.length, 10);
  const scene = label !== null ? leaves + "-label" : nested ? "material3-copy" : leaves;
  await writeFile(capture + "/" + engine + "-reversals-" + scene + ".json", JSON.stringify(checkpoints, null, 2));
}

async function zoomSpeedSettings(browser, engine) {
  const tab = await browser.newPage({ locale: "en", viewport: { width: 1100, height: 800 } });
  tab.setDefaultTimeout(5000);
  const byId = id => tab.getByTestId(id);
  const speed = byId("settings-zoom-speed");
  const reset = byId("settings-zoom-speed-reset");
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", e => errors.push(e.message));
    await tab.goto(origin);
    await byId("welcome-skip").click();
    await byId("settings-open").click();
    assert.equal(await speed.inputValue(), "1");
    assert.deepEqual(await speed.locator("option:enabled").allTextContents(),
      ["0.1×", "0.25×", "0.5×", "0.75×", "1×", "1.5×", "2×"]);
    await speed.selectOption("0.5");
    await reloadApp(tab);
    await byId("settings-open").click();
    assert.equal(await speed.inputValue(), "0.5");
    await tab.screenshot({ path: capture + "/" + engine + "-zoom-speed.png" });
    await byId("app-settings-done").click();
    await byId("home-new-design").click();
    const canvas = tab.locator("canvas[tabindex]:visible");
    await canvas.waitFor();
    const zoom = async (gesture, expected) => {
      await canvas.evaluate((c, gesture) => {
        const box = c.getBoundingClientRect();
        const point = { clientX: Math.round(box.left + 120), clientY: Math.round(box.top + 100) };
        if (gesture) {
          for (const type of ["gesturestart", "gesturechange", "gestureend"])
            c.dispatchEvent(Object.assign(new Event(type, { cancelable: true }),
              { ...point, scale: type === "gesturestart" ? 1 : Math.exp(0.5) }));
        } else c.dispatchEvent(new WheelEvent("wheel", { ...point, metaKey: true, deltaY: -100, cancelable: true }));
      }, gesture);
      await tab.waitForFunction(level => {
        const c = document.querySelector("[data-revision]").shadowRoot.querySelector("canvas");
        return Math.abs(c.getContext("2d").getTransform().a - level) < 0.00001;
      }, expected);
      await tab.locator('[data-revision="0"][data-dirty="false"][aria-busy="false"]').waitFor();
    };
    await zoom(false, Math.exp(0.25));
    await byId("home").click();
    await byId("settings-open").click();
    await speed.selectOption("2");
    await byId("app-settings-done").click();
    await byId(/^tab-/).click();
    await zoom(true, Math.exp(0.25) * 4);
    await byId("home").click();
    await byId("settings-open").click();
    await reset.click();
    assert.equal(await speed.inputValue(), "1");
    assert(await speed.evaluate(el => el.matches(":focus")));
    assert.equal(await tab.evaluate(() => localStorage.getItem("pencil.zoomSpeed")), "1");
    await tab.evaluate(() => localStorage.setItem("pencil.zoomSpeed", "invalid"));
    await reloadApp(tab);
    await byId("settings-open").click();
    assert.equal(await speed.inputValue(), "1");
    await tab.evaluate(() => { Storage.prototype.setItem = () => { throw Error("unavailable"); }; });
    await speed.selectOption("0.1");
    await byId("zoomSpeed-error").waitFor();
  } finally {
    await tab.close();
  }
}

async function sizeLabel(browser, engine, ratio = 1) {
  if (ratio === 1) await sizeLabel(browser, engine, 2);
  const tab = await browser.newPage({ locale: "en", viewport: { width: 1200, height: 800 }, deviceScaleFactor: ratio });
  tab.setDefaultTimeout(8000);
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", error => errors.push(error.message));
    await tab.goto(origin);
    await tab.getByTestId("welcome-skip").click();
    await tab.getByTestId("home-new-design").click();
    const canvas = tab.locator("canvas[tabindex]:visible");
    const node = await canvas.elementHandle();
    await canvas.evaluate(c => {
      const ctx = c.getContext("2d");
      const draw = ctx.fillText;
      ctx.fillText = function (text, ...args) {
        if (text.includes(" × ")) {
          c.dataset.sizeText = text;
          const { e, f } = this.getTransform();
          c.sizeAnchor = [e, f];
        }
        return draw.call(this, text, ...args);
      };
    });
    await tab.getByTestId("insert").click();
    const board = tab.locator('[data-revision="1"][aria-busy="false"]');
    await board.waitFor();
    const id = await board.getAttribute("data-selection");
    assert(id);
    async function check(zoom, visible) {
      await tab.waitForFunction(([c, scale]) => Math.abs(c.getContext("2d").getTransform().a - scale) < 0.00001,
        [node, zoom * ratio]);
      await board.waitFor();
      const result = await canvas.evaluate((c, dpr) => {
        const ctx = c.getContext("2d");
        const center = ctx.getTransform().transformPoint({ x: 56, y: 80 });
        const data = ctx.getImageData(center.x - 30*dpr, center.y, 60*dpr, 30*dpr).data;
        const lines = [];
        for (let y = 0; y < 30*dpr; y++) {
          let blue = 0;
          for (let x = 0; x < 60*dpr; x++) {
            const i = (y * 60*dpr + x) * 4;
            if (data[i+2] - data[i] > 150 && data[i+3] > 200) blue++;
          }
          if (blue > 15*dpr && y >= 3*dpr) lines.push(y);
        }
        const text = c.dataset.sizeText;
        delete c.dataset.sizeText;
        return { lines, text };
      }, ratio);
      assert.deepEqual(result.lines, visible ? Array.from({ length: 18*ratio }, (_, i) => i + 6*ratio) : []);
      assert.equal(result.text, visible ? "80 × 60" : undefined);
      assert.equal(await board.getAttribute("data-selection"), id);
    }
    await check(1, true);
    for (const sign of [1, -1]) {
      await canvas.evaluate((c, sign) => {
        c.sizeAnchor = null;
        c.dispatchEvent(new WheelEvent("wheel", { deltaX: -0.2 * sign, deltaY: -0.35 * sign,
          bubbles: true, cancelable: true }));
      }, sign);
      await tab.waitForFunction(([c, x]) => Math.abs(c.getContext("2d").getTransform().e - x) < 0.001,
        [node, (sign === 1 ? 32.4 : 32) * ratio]);
      await board.waitFor();
      assert.deepEqual(await canvas.evaluate(c => c.sizeAnchor), [88 * ratio, (sign === 1 ? 121 : 120) * ratio]);
    }
    for (const [zoom, delta] of [[2, -Math.log(2)*200], [0.2, Math.log(10)*200], [0.1, Math.log(2)*200]]) {
      await canvas.evaluate((c, deltaY) => {
        const b = c.getBoundingClientRect();
        c.dispatchEvent(new WheelEvent("wheel", { clientX: b.x + 88, clientY: b.y + 120,
          metaKey: true, deltaY, bubbles: true, cancelable: true }));
      }, delta);
      await check(zoom, zoom !== 0.1);
      if (zoom === 2) await tab.screenshot({ path: capture + "/" + engine + "-size-" + ratio + ".png" });
    }
  } finally {
    await tab.close();
  }
}

function observeBitmaps() {
  const create = window.createImageBitmap.bind(window);
  const live = new Set();
  window.createImageBitmap = async (...args) => {
    const image = await create(...args);
    live.add(image);
    return image;
  };
  const close = ImageBitmap.prototype.close;
  ImageBitmap.prototype.close = function () {
    close.call(this);
    live.delete(this);
  };
  window.liveBitmaps = () => live.size;
}

async function gridWheel(browser, engine) {
  const tab = await browser.newPage({ locale: "en", viewport: { width: 1600, height: 1080 } });
  tab.setDefaultTimeout(8000);
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", error => errors.push(error.message));
    await tab.addInitScript(observeBitmaps);
    // Replay the macOS wheel profile. Other hosts can interpret integer
    // deltas as accelerated notches, even for synthetic WheelEvents.
    await tab.addInitScript(() => {
      const live = new Set();
      const transfer = OffscreenCanvas.prototype.transferToImageBitmap;
      const close = ImageBitmap.prototype.close;
      let made = 0, draws = 0;
      window.tileStats = () => [made, live.size, draws];
      let previous;
      window.markTiles = () => { previous = [...live]; };
      window.oldTiles = () => previous.filter(image => live.has(image)).length;
      OffscreenCanvas.prototype.transferToImageBitmap = function () {
        if (window.failTile && ++window.tileAttempts >= 2) throw new Error("Surface unavailable");
        const bitmap = transfer.call(this);
        made++;
        live.add(bitmap);
        return bitmap;
      };
      ImageBitmap.prototype.close = function () {
        close.call(this);
        live.delete(this);
      };
      const draw = CanvasRenderingContext2D.prototype.drawImage;
      CanvasRenderingContext2D.prototype.drawImage = function (image) {
        if (live.has(image)) draws++;
        return draw.apply(this, arguments);
      };
      window.gridRasters = [];
      window.gridClears = [];
      window.Worker = class extends window.Worker {
        constructor(...args) {
          super(...args);
          this.addEventListener("message", ({ data: { result } }) => {
            if (result?.images) window.gridRasters.push(result.images.map(image => image.id));
            if (result?.clearedImages) window.gridClears.push(...result.clearedImages);
          });
        }
      };
      if (!/Mac/.test(navigator.platform))
        Object.defineProperty(navigator, "platform", { value: "MacIntel" });
    });
    await tab.goto(origin);
    await tab.getByTestId("welcome-skip").click();
    const pending = tab.waitForEvent("filechooser");
    await tab.getByTestId("home-open").click();
    await (await pending).setFiles(capture + "/geometry.fig.grid-pages.fig");
    const board = tab.locator('[data-revision="0"][data-dirty="false"][aria-busy="false"]');
    await board.waitFor();
    const canvas = tab.locator("canvas[tabindex]:visible");
    const node = await canvas.elementHandle();
    const camera = () => canvas.evaluate(c => {
      const m = c.getContext("2d").getTransform();
      return [m.a, m.e, m.f];
    });
    const before = await camera();
    const rows = tab.locator(".layers button");
    assert.equal(await rows.count(), 200);
    // The rectangle at (480,480) crosses both 512px world tile
    // boundaries at unit device scale. Check all four sides of the join.
    assert.equal(before[0], 1);
    async function tileJoin() {
      const pixels = await canvas.evaluate(c => {
        const ctx = c.getContext("2d"), { e, f } = ctx.getTransform();
        const at = (x, y) => [...ctx.getImageData(e + x, f + y, 1, 1).data];
        return [at(500, 500), at(511, 511), at(512, 511), at(511, 512), at(512, 512)];
      });
      assert.equal(pixels[0][3], 255);
      for (const pixel of pixels) assert.deepEqual(pixel, pixels[0]);
      console.log(engine, "tile join", pixels[0]);
    }
    await tileJoin();
    const clean = await canvas.evaluate(c => c.toDataURL());
    const tileStats = () => tab.evaluate(() => window.tileStats());
    const [made, count, draws] = await tileStats();
    assert(count > 0 && count <= 12 && draws >= count);
    await canvas.hover({ position: { x: before[1] + 25, y: before[2] + 25 } });
    await canvas.hover({ position: { x: before[1] + 55, y: before[2] + 55 } });
    const [after, retained, repainted] = await tileStats();
    assert.equal(after, made);
    assert.equal(retained, count);
    assert(repainted >= draws + count);
    assert.equal(await canvas.evaluate(c => c.toDataURL()) === clean, true);
    console.log(engine, "tiles reused", count, repainted - draws);
    const rect = await canvas.boundingBox();
    await canvas.focus();
    await tab.keyboard.down("Space");
    await tab.mouse.move(rect.x + 207, rect.y + 215);
    await tab.mouse.down();
    await tab.mouse.move(rect.x + 143, rect.y + 151);
    assert.deepEqual(await camera(), [1, before[1] - 64, before[2] - 64]);
    const [during, remaining] = await tileStats();
    // The top and left strips leave the viewport. Four original
    // tiles remain, plus any new ones exposed along the far edges.
    assert.equal(remaining - (during - made), 4);
    await tileJoin();
    await tab.keyboard.press("Escape");
    await tab.mouse.up();
    await tab.keyboard.up("Space");
    await canvas.hover({ position: { x: before[1] + 55, y: before[2] + 55 } });
    assert.deepEqual(await camera(), before);
    const [cancelled, returned] = await tileStats();
    assert.equal(cancelled - during, 5);
    assert.equal(returned, count);
    assert(await canvas.evaluate(c => c.toDataURL()) === clean);
    console.log(engine, "tile pan", count, remaining, returned);
    // Simulate the canvas event sequence without resetting a real GPU.
    await canvas.evaluate(c => {
      c.dispatchEvent(new Event("contextlost"));
      c.width = c.width;
    });
    assert.equal((await tileStats())[1], 0);
    assert(await canvas.evaluate(c => c.toDataURL()) !== clean);
    await canvas.evaluate(c => c.dispatchEvent(new Event("contextrestored")));
    const [recovered, current] = await tileStats();
    assert.equal(current, count);
    assert.equal(recovered, cancelled + count);
    assert(await canvas.evaluate(c => c.toDataURL()) === clean);
    console.log(engine, "canvas restored", current);
    const layers = await tab.evaluate(() => window.liveBitmaps());
    await tab.getByTestId("home").click();
    await tab.getByTestId("home-new-design").waitFor();
    assert.equal((await tileStats())[1], 0);
    assert.equal(await tab.evaluate(() => window.liveBitmaps()), layers);
    await tab.getByTestId(/^tab-/).first().click();
    await board.waitFor();
    await tab.waitForFunction(n => window.tileStats()[1] === n, count);
    assert.equal((await tileStats())[1], count);
    assert.equal(await canvas.evaluate(c => c.toDataURL()) === clean, true);
    const [restored] = await tileStats();
    assert(restored >= recovered + count);
    console.log(engine, "tiles after Home", count, layers);
    await tab.evaluate(() => { window.tileAttempts = 0; window.failTile = true; });
    await canvas.click({ position: { x: before[1] + 25 * before[0], y: before[2] + 25 * before[0] } });
    await board.waitFor();
    const selection = await board.getAttribute("data-selection");
    assert.equal(selection, await readFile(capture + "/geometry.fig.viewport-first.txt", "utf8"));
    assert.equal(await tab.locator('.layers button[aria-pressed="true"]').getAttribute("data-layer"), selection);
    assert(await canvas.evaluate(c => c.toDataURL()) !== clean);
    await tab.screenshot({ path: capture + "/" + engine + "-viewport-grid.png" });
    await canvas.press("Escape");
    await board.waitFor();
    assert.equal(await board.getAttribute("data-selection"), "");
    assert(await canvas.evaluate(c => c.toDataURL()) === clean);
    assert.equal((await tileStats())[1], 0);
    assert(await tab.evaluate(() => window.tileAttempts >= 2));
    assert.equal((await tileStats())[0], restored + 1);
    await tab.evaluate(() => { window.failTile = false; });
    console.log(engine, "direct fallback matched");
    await tileJoin();
    const live = await tab.evaluate(() => window.liveBitmaps());
    for (const fill of ["red", "empty", "restore"]) {
      // The empty rectangle has no canvas hit. Its layer row still works.
      if (fill === "restore") await tab.locator('.layers button[data-layer="' + selection + '"]').click();
      else await canvas.click({ position: { x: before[1] + 25 * before[0], y: before[2] + 25 * before[0] } });
      await board.waitFor();
      assert.equal(await board.getAttribute("data-selection"), selection);
      // Selecting an unpainted layer must not retire the same image twice.
      assert.deepEqual(await tab.evaluate(() => window.gridClears), []);
      // As in zoom-pan.spec.ts, update the graph directly. Clearing the
      // selection requests the next projection without a document edit.
      const [worker] = tab.workers();
      await worker.evaluate(({ id, red, empty }) => {
        const graph = self.viewportTestGraph();
        const color = red ? { r: 1, g: 0, b: 0, a: 1 } : { r: 0.5, g: 0.5, b: 0.8, a: 1 };
        graph.updateNode(id, { fills: empty ? [] : [{ type: "SOLID", color, visible: true, opacity: 1 }] });
      }, { id: selection, red: fill === "red", empty: fill === "empty" });
      await tab.evaluate(() => { window.gridRasters = []; });
      await canvas.press("Escape");
      await board.waitFor();
      assert.equal(await board.getAttribute("data-selection"), "");
      assert.deepEqual(await tab.evaluate(() => window.gridRasters.flat()), fill === "empty" ? [] : [selection]);
      const cleared = await tab.evaluate(() => window.gridClears.splice(0));
      assert.deepEqual(cleared, fill === "empty" ? [selection] : []);
      assert.deepEqual(await camera(), before);
      if (fill !== "restore") {
        const pixel = await canvas.evaluate(c => {
          const ctx = c.getContext("2d"), { a, e, f } = ctx.getTransform();
          return [...ctx.getImageData(e + 25 * a, f + 25 * a, 1, 1).data];
        });
        assert.deepEqual(pixel, fill === "red" ? [255, 0, 0, 255] : [0, 0, 0, 0]);
        await tab.screenshot({ path: capture + "/" + engine + "-viewport-" + fill + ".png" });
      } else assert(await canvas.evaluate(c => c.toDataURL()) === clean);
      assert.equal(await tab.evaluate(() => window.liveBitmaps()), live - Number(fill === "empty"), engine + " retained replaced grid bitmap");
    }
    // Outside strokes expand the raster and move its origin. Switch back
    // without changing the fill to catch stale pixels and stale offsets.
    const blue = { r: 0, g: 0, b: 1, a: 1 };
    const outline = { type: "SOLID", color: blue, visible: true, opacity: 1, align: "OUTSIDE", weight: 4 };
    async function updateRaster(changes, expected = [selection], preview = false, count = live) {
      await tab.locator('.layers button[data-layer="' + selection + '"]').click();
      await board.waitFor();
      assert.equal(await board.getAttribute("data-selection"), selection);
      await tab.workers()[0].evaluate(({ id, changes, preview }) => {
        const graph = self.viewportTestGraph();
        if (preview) graph.updateNodePreview(id, changes);
        else graph.updateNode(id, changes);
      }, { id: selection, changes, preview });
      await tab.evaluate(() => { window.gridRasters = []; });
      await canvas.press("Escape");
      await board.waitFor();
      assert.deepEqual(await tab.evaluate(() => window.gridRasters.flat()), expected);
      assert.equal(await tab.evaluate(() => window.liveBitmaps()), count);
    }
    for (const [opacity, alpha, transient] of [[0.5, 128, true], [0, 0, false], [1, 255, false]]) {
      await updateRaster({ opacity }, opacity ? [selection] : [], transient, opacity ? live : live - 1);
      const sample = await canvas.evaluate(c => {
        const ctx = c.getContext("2d"), { e, f } = ctx.getTransform();
        return ctx.getImageData(e + 25, f + 25, 1, 1).data[3];
      });
      assert.equal(sample, alpha);
      console.log(engine, "layer opacity", opacity, sample);
    }
    assert(await canvas.evaluate(c => c.toDataURL()) === clean);
    // A shadow on the left changes the export origin. On the right
    // it extends into the gap without shifting the underlying fill.
    for (const offset of [-8, 8, 0]) {
      const effects = offset ? [{
        type: "DROP_SHADOW", color: { r: 1, g: 0, b: 0, a: 1 },
        offset: { x: offset, y: 0 }, radius: 0, spread: 0, visible: true,
        blendMode: "NORMAL", showShadowBehindNode: false,
      }] : [];
      await updateRaster({ effects }, [selection], offset < 0);
      const pixels = await canvas.evaluate(c => {
        const ctx = c.getContext("2d"), { e, f } = ctx.getTransform();
        return [-4, 25, 54].map(x => [...ctx.getImageData(e + x, f + 25, 1, 1).data]);
      });
      const empty = [0, 0, 0, 0], red = [255, 0, 0, 255];
      assert.deepEqual(pixels, [offset < 0 ? red : empty, [128, 128, 204, 255], offset > 0 ? red : empty]);
      console.log(engine, "shadow offset", offset);
    }
    assert(await canvas.evaluate(c => c.toDataURL()) === clean);
    // Root translation only changes the placement of an existing image.
    await updateRaster({ x: 4 }, []);
    assert.deepEqual(await canvas.evaluate(c => {
      const ctx = c.getContext("2d"), { a, e, f } = ctx.getTransform();
      return [1, 52].map(x => ctx.getImageData(e + x * a, f + 25 * a, 1, 1).data[3]);
    }), [0, 255]);
    await updateRaster({ x: 0 }, []);
    assert(await canvas.evaluate(c => c.toDataURL()) === clean);
    async function updateStroke(changes, widths) {
      await updateRaster(changes);
      // Scan outward from the midpoint of each edge, stopping in the
      // ten-unit gap between neighboring rectangles.
      const samples = await canvas.evaluate(c => {
        const ctx = c.getContext("2d"), { a, e, f } = ctx.getTransform();
        const pixel = (x, y) => [...ctx.getImageData(e + x * a, f + y * a, 1, 1).data];
        return Array.from({ length: 8 }, (_, d) => [
          pixel(25, -1 - d), pixel(50 + d, 25), pixel(25, 50 + d), pixel(-1 - d, 25),
        ]);
      });
      for (const [d, pixels] of samples.entries()) {
        assert.deepEqual(pixels, widths.map(w => d < w ? [0, 0, 255, 255] : [0, 0, 0, 0]));
      }
    }
    await updateStroke({ strokes: [outline] }, [4, 4, 4, 4]);
    await updateStroke({ independentStrokeWeights: true, borderTopWeight: 2, borderRightWeight: 3,
      borderBottomWeight: 4, borderLeftWeight: 6 }, [2, 3, 4, 6]);
    await updateStroke({ borderTopWeight: 5 }, [5, 3, 4, 6]);
    await updateStroke({ borderRightWeight: 7 }, [5, 7, 4, 6]);
    await updateStroke({ borderBottomWeight: 1 }, [5, 7, 1, 6]);
    await updateStroke({ borderLeftWeight: 0 }, [5, 7, 1, 0]);
    await updateStroke({ independentStrokeWeights: false }, [4, 4, 4, 4]);
    await updateStroke({ strokes: [] }, [0, 0, 0, 0]);
    assert(await canvas.evaluate(c => c.toDataURL()) === clean);
    const corners = () => canvas.evaluate(c => {
      const ctx = c.getContext("2d"), { a, e, f } = ctx.getTransform();
      return [[1, 1], [48, 1], [48, 48], [1, 48]].map(([x, y]) =>
        ctx.getImageData(e + x * a, f + y * a, 1, 1).data[3]);
    });
    // Preview changes use a separate graph event. Repeating the same
    // preview is a no-op. Restore without committing an edit.
    await updateRaster({ cornerRadius: 12 }, [selection], true);
    assert.deepEqual(await corners(), [0, 0, 0, 0]);
    const preview = await canvas.evaluate(c => c.toDataURL());
    await updateRaster({ cornerRadius: 12 }, [], true);
    assert(await canvas.evaluate(c => c.toDataURL()) === preview);
    await updateRaster({ cornerRadius: 0 }, [selection], true);
    assert(await canvas.evaluate(c => c.toDataURL()) === clean);
    await updateRaster({ cornerRadius: 12 });
    assert.deepEqual(await corners(), [0, 0, 0, 0]);
    const rounded = await canvas.evaluate(c => c.toDataURL());
    assert(rounded === preview);
    await updateRaster({ cornerSmoothing: 0.6 });
    assert(await canvas.evaluate(c => c.toDataURL()) !== rounded);
    await updateRaster({ cornerSmoothing: 0 });
    assert(await canvas.evaluate(c => c.toDataURL()) === rounded);
    await updateRaster({ independentCorners: true, topLeftRadius: 0, topRightRadius: 0,
      bottomRightRadius: 0, bottomLeftRadius: 0 });
    assert.deepEqual(await corners(), [255, 255, 255, 255]);
    const fields = ["topLeftRadius", "topRightRadius", "bottomRightRadius", "bottomLeftRadius"];
    for (const [index, field] of fields.entries()) {
      await updateRaster({ [field]: 12 });
      assert.deepEqual(await corners(), fields.map((_, i) => i <= index ? 0 : 255));
    }
    await updateRaster({ topLeftRadius: 0 });
    assert.deepEqual(await corners(), [255, 0, 0, 0]);
    await updateRaster({ independentCorners: false });
    assert(await canvas.evaluate(c => c.toDataURL()) === rounded);
    await updateRaster({ cornerRadius: 0 });
    assert(await canvas.evaluate(c => c.toDataURL()) === clean);
    // A 45° turn covers the left gap. At 30° skew the top and bottom
    // of the square shift horizontally in opposite directions.
    async function orientation(changes, expected) {
      await updateRaster(changes);
      assert.deepEqual(await canvas.evaluate(c => {
        const ctx = c.getContext("2d"), { a, e, f } = ctx.getTransform();
        return [[1, 1], [-6, 25], [25, 25], [2, 9], [2, 41]].map(([x, y]) =>
          ctx.getImageData(e + x * a, f + y * a, 1, 1).data[3]);
      }), expected);
    }
    await orientation({ rotation: 45 }, [0, 255, 255, 0, 0]);
    await updateRaster({ rotation: 0 });
    await orientation({ skew: 30 }, [0, 0, 255, 255, 0]);
    await orientation({ flipX: true }, [0, 0, 255, 0, 255]);
    await orientation({ flipY: true }, [0, 0, 255, 255, 0]);
    await updateRaster({ skew: 0, flipX: false, flipY: false });
    assert(await canvas.evaluate(c => c.toDataURL()) === clean);
    // Change one dimension at a time. The right strip disappears
    // before the bottom strip extends into the gap below.
    for (const [change, right, below] of [
      [{ width: 40 }, 0, 0],
      [{ height: 56 }, 0, 255],
      [{ width: 50, height: 50 }, 255, 0],
    ]) {
      await updateRaster(change);
      assert.deepEqual(await canvas.evaluate(c => {
        const ctx = c.getContext("2d"), { a, e, f } = ctx.getTransform();
        return [[25, 25], [45, 25], [25, 53]].map(([x, y]) =>
          ctx.getImageData(e + x * a, f + y * a, 1, 1).data[3]);
      }), [255, right, below]);
    }
    assert(await canvas.evaluate(c => c.toDataURL()) === clean);
    // Stall one genuine replacement across two pans. The old scene
    // stays coherent until decode and the second wheel delta survives.
    const paintJoin = red => tab.workers()[0].evaluate(red => {
      const graph = self.viewportTestGraph();
      const row = graph.getChildren(graph.getPages()[0].id).find(n => n.x === 480 && n.y === 480);
      const color = red ? { r: 1, g: 0, b: 0, a: 1 } : { r: 0.5, g: 0.5, b: 0.8, a: 1 };
      graph.updateNode(row.id, { fills: [{ ...row.fills[0], color }] });
      return row.id;
    }, red);
    const panGrid = deltaX => canvas.evaluate((c, deltaX) => {
      const box = c.getBoundingClientRect();
      c.dispatchEvent(new WheelEvent("wheel", {
        deltaX, clientX: box.x + 400, clientY: box.y + 300, bubbles: true, cancelable: true,
      }));
    }, deltaX);
    const joinId = await paintJoin(true);
    await tab.evaluate(() => {
      window.gridRasters = [];
      const create = window.createImageBitmap;
      window.createImageBitmap = async (...args) => {
        window.createImageBitmap = create;
        const image = await create(...args);
        await new Promise(resolve => { window.releaseGridImage = resolve; });
        return image;
      };
    });
    await panGrid(16);
    await tab.waitForFunction(() => !!window.releaseGridImage);
    await panGrid(16);
    await tab.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    assert.deepEqual(await camera(), before);
    assert(await canvas.evaluate(c => c.toDataURL()) === clean);
    assert.equal(await tab.evaluate(() => window.liveBitmaps()), live + 1);
    await tab.evaluate(() => window.releaseGridImage());
    const settle = async left => {
      await tab.waitForFunction(([c, x]) => c.getContext("2d").getTransform().e === x, [node, left]);
      await board.waitFor();
      assert.deepEqual(await camera(), [1, left, before[2]]);
      assert.deepEqual(await tab.evaluate(() => window.gridRasters.flat()), [joinId]);
      assert.equal(await tab.evaluate(() => window.liveBitmaps()), live);
      await tileJoin();
    };
    await settle(before[1] - 64);
    assert.deepEqual(await canvas.evaluate(c => {
      const ctx = c.getContext("2d"), { e, f } = ctx.getTransform();
      return [...ctx.getImageData(e + 512, f + 512, 1, 1).data];
    }), [255, 0, 0, 255]);
    await tab.evaluate(() => { window.gridRasters = []; });
    await paintJoin(false);
    await panGrid(-32);
    await settle(before[1]);
    assert(await canvas.evaluate(c => c.toDataURL()) === clean);
    console.log(engine, "delayed grid pan passed", live);
    // The next page uses identical tile coordinates. Hold its first
    // decoded image and send a wheel event against the outgoing page.
    const firstPage = await board.getAttribute("data-page");
    await tab.evaluate(() => {
      window.markTiles();
      const create = window.createImageBitmap;
      window.createImageBitmap = async (...args) => {
        window.createImageBitmap = create;
        const image = await create(...args);
        await new Promise(resolve => { window.releaseAlternate = resolve; });
        return image;
      };
    });
    await canvas.press("PageDown");
    await tab.waitForFunction(() => !!window.releaseAlternate);
    await panGrid(16);
    const twoFrames = () => tab.evaluate(() =>
      new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    await twoFrames();
    assert.equal(await tab.evaluate(() => window.oldTiles()), count);
    assert(await canvas.evaluate(c => c.toDataURL()) === clean);
    await tab.evaluate(() => window.releaseAlternate());
    await board.waitFor();
    await twoFrames();
    assert.notEqual(await board.getAttribute("data-page"), firstPage);
    assert.deepEqual(await camera(), before);
    assert.equal(await tab.evaluate(() => window.oldTiles()), 0);
    assert.equal(await tab.evaluate(() => window.liveBitmaps()), live);
    assert.equal((await tileStats())[1], count);
    await tileJoin();
    assert.deepEqual(await canvas.evaluate(c => {
      const ctx = c.getContext("2d"), { e, f } = ctx.getTransform();
      return [...ctx.getImageData(e + 512, f + 512, 1, 1).data];
    }), [0, 255, 0, 255]);
    await tab.evaluate(() => window.markTiles());
    await canvas.press("PageUp");
    await board.waitFor();
    await twoFrames();
    assert.equal(await board.getAttribute("data-page"), firstPage);
    assert.equal(await tab.evaluate(() => window.oldTiles()), 0);
    assert.equal(await tab.evaluate(() => window.liveBitmaps()), live);
    assert.equal((await tileStats())[1], count);
    assert(await canvas.evaluate(c => c.toDataURL()) === clean);
    console.log(engine, "grid pages passed", count);
    await canvas.evaluate(c => {
      const ctx = c.getContext("2d"), draw = ctx.drawImage;
      c.gridDraws = new Map();
      ctx.drawImage = function (image, x, y) {
        const { a, e, f } = ctx.getTransform();
        const key = [a, e, f].join();
        if (!c.gridDraws.has(key)) c.gridDraws.set(key, new Set());
        c.gridDraws.get(key).add([x, y].join());
        return draw.apply(this, arguments);
      };
    });
    async function checkDraws() {
      const [actual, expected] = await canvas.evaluate(c => {
        const { a, e, f } = c.getContext("2d").getTransform();
        const positions = [];
        for (let i = 0; i < 200; i++) {
          const x = (i % 15) * 60, y = Math.floor(i / 15) * 60;
          if (x * a + e < c.width && y * a + f < c.height &&
              (x + 50) * a + e > 0 && (y + 50) * a + f > 0) positions.push([x, y].join());
        }
        return [[...c.gridDraws.get([a, e, f].join()) ?? []], positions];
      });
      assert.deepEqual(actual, expected);
      console.log(engine, "grid visible", actual.length);
    }
    const { x, y } = await canvas.boundingBox();
    await tab.mouse.move(x + 400, y + 300);
    function anchored(from, to, factor) {
      assert(Math.abs(to[0] / from[0] - factor) < 0.00001, engine + " zoom factor");
      assert(Math.abs(to[1] - (400 + factor * (from[1] - 400))) < 0.01, engine + " X anchor");
      assert(Math.abs(to[2] - (300 + factor * (from[2] - 300))) < 0.01, engine + " Y anchor");
    }
    await tab.keyboard.down("Control");
    await tab.mouse.wheel(0, -100);
    await tab.keyboard.up("Control");
    await tab.waitForFunction(([c, scale]) => c.getContext("2d").getTransform().a > scale, [node, before[0]]);
    await board.waitFor();
    const zoom = await camera();
    // The macOS branch of wheel.ts treats Ctrl as pinch, without wheel notches.
    anchored(before, zoom, 4);
    assert.equal((await tileStats())[1], 0);
    await checkDraws();
    // Move the first image from an entirely offscreen chunk through
    // two gaps between grid rows. No decode or history entry is needed.
    async function gapAlpha() {
      return canvas.evaluate(c => {
        const ctx = c.getContext("2d"), { a, e, f } = ctx.getTransform();
        return [[295, 235], [355, 295]].map(([x, y]) =>
          ctx.getImageData(e + x * a, f + y * a, 1, 1).data[3]);
      });
    }
    assert.deepEqual(await gapAlpha(), [0, 0]);
    for (const [left, top, pixels] of [
      [270, 210, [255, 0]], [330, 270, [0, 255]], [0, 0, [0, 0]],
    ]) {
      await updateRaster({ x: left, y: top }, [], true);
      assert.deepEqual(await camera(), zoom);
      assert.equal(await board.getAttribute("data-selection"), "");
      assert.deepEqual(await gapAlpha(), pixels);
    }
    console.log(engine, "grid preview passed");
    // At 4× the pane begins at world x=268. The box ends at 264,
    // but its outside stroke reaches 271. Sample in the grid gap.
    await updateRaster({ x: 214, y: 210, strokes: [{ ...outline, weight: 7 }] });
    assert.deepEqual(await camera(), zoom);
    assert.deepEqual(await canvas.evaluate(c => {
      const ctx = c.getContext("2d"), { a, e, f } = ctx.getTransform();
      return [...ctx.getImageData(e + 269 * a, f + 237 * a, 1, 1).data];
    }), [0, 0, 255, 255]);
    await updateRaster({ x: 0, y: 0, strokes: [] });
    await tab.mouse.move(x + 400, y + 300);
    await tab.mouse.wheel(100, 50);
    await tab.waitForFunction(([c, x, y]) => {
      const m = c.getContext("2d").getTransform();
      return m.e < x && m.f < y;
    }, [node, zoom[1], zoom[2]]);
    await board.waitFor();
    const pan = await camera();
    await checkDraws();
    assert.equal(pan[0], zoom[0]);
    const unit = 120 / Math.hypot(100, 50);
    assert(Math.abs(pan[1] - zoom[1] + unit * 100) < 0.01, engine + " pan X");
    assert(Math.abs(pan[2] - zoom[2] + unit * 50) < 0.01, engine + " pan Y");
    await canvas.evaluate(c => {
      const box = c.getBoundingClientRect();
      for (let i = 0; i < 50; i++) c.dispatchEvent(new WheelEvent("wheel", {
        ctrlKey: true, deltaY: -5, clientX: box.x + 400, clientY: box.y + 300,
        bubbles: true, cancelable: true,
      }));
    });
    await tab.waitForFunction(([c, scale]) => c.getContext("2d").getTransform().a > scale, [node, pan[0]]);
    await board.waitFor();
    const burst = await camera();
    assert(burst[0] > pan[0] && burst[0] < 256);
    anchored(pan, burst, 32);
    await checkDraws();
    assert.equal(await board.getAttribute("data-selection"), "");
    assert.equal(await board.getAttribute("data-undo"), "");
    console.log(engine, "viewport grid", { before, zoom, pan, burst });
  } finally {
    await tab.close();
  }
}

async function wheelZoom(browser, engine) {
  const tab = await browser.newPage({ locale: "en", viewport: { width: 1200, height: 800 } });
  const byId = id => tab.getByTestId(id);
  const canvas = tab.locator("canvas[tabindex]:visible");
  const path = "tests/fixtures/navigation/gestures/synthetic-pinch-reversal.json";
  const { wheel } = JSON.parse(await readFile(resolve(source, path), "utf8"));
  tab.setDefaultTimeout(6000);
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", error => errors.push(error.message));
    // Replay the macOS wheel profile. Other hosts can interpret integer
    // deltas as accelerated notches, even for synthetic WheelEvents.
    await tab.addInitScript(() => {
      if (!/Mac/.test(navigator.platform))
        Object.defineProperty(navigator, "platform", { value: "MacIntel" });
    });
    await tab.goto(origin);
    await byId("welcome-skip").click();
    await byId("home-new-design").click();
    await tab.locator("canvas:focus").waitFor();
    const point = { x: 129, y: 94 };
    async function zoom(events, scale) {
      const expected = await canvas.evaluate((el, { point, events }) => {
        const box = el.getBoundingClientRect();
        const clientX = Math.round(box.left + point.x), clientY = Math.round(box.top + point.y);
        const x = clientX - box.left, y = clientY - box.top;
        const m = el.getContext("2d").getTransform();
        for (const init of events) {
          const event = new WheelEvent("wheel", { cancelable: true, ...init, clientX, clientY });
          if (el.dispatchEvent(event)) throw Error("wheel default");
        }
        return { x, y, worldX: (x - m.e) / m.a, worldY: (y - m.f) / m.d };
      }, { point, events });
      await tab.waitForFunction(scale => {
        const c = document.querySelector("[data-revision]").shadowRoot.querySelector("canvas");
        return Math.abs(c.getContext("2d").getTransform().a - scale) < 0.00001;
      }, scale);
      const error = await canvas.evaluate((el, p) => {
        const m = el.getContext("2d").getTransform();
        return Math.hypot(m.a * p.worldX + m.e - p.x, m.d * p.worldY + m.f - p.y);
      }, expected);
      assert(error < 0.01, engine + " pointer drift " + error);
    }
    // zoom-pan.spec.ts sends fifty pinch steps before the next animation frame.
    await tab.evaluate(() => {
      const post = Worker.prototype.postMessage;
      let count = 0;
      Worker.prototype.postMessage = function (message, ...args) {
        if (message.op === "zoomPane") count++;
        return post.call(this, message, ...args);
      };
      window.finishBurst = () => {
        Worker.prototype.postMessage = post;
        return count;
      };
    });
    await zoom(Array(50).fill({ ctrlKey: true, deltaY: -5, bubbles: true }), 32);
    await tab.locator('[data-revision="0"][data-dirty="false"][aria-busy="false"]').waitFor();
    assert.equal(await tab.evaluate(() => window.finishBurst()), 1, engine + " zoom submissions");
    const pinch = 32 * 2 ** (5.2 / 50);
    await zoom(wheel, pinch);
    await zoom([{ deltaX: 20 }, { metaKey: true, deltaY: -100 }], pinch * Math.exp(0.5));
    await zoom(Array(4).fill({ metaKey: true, deltaY: -1000 }), 256);
    await zoom(Array(5).fill({ metaKey: true, deltaY: 1000 }), 0.02);
    await tab.locator('[data-revision="0"][data-dirty="false"][aria-busy="false"]').waitFor();
  } finally {
    await tab.close();
  }
}

async function wheelPan(browser, engine) {
  const tab = await browser.newPage({ locale: "en", viewport: { width: 1200, height: 800 } });
  const byId = id => tab.getByTestId(id);
  const canvas = tab.locator("canvas[tabindex]:visible");
  const fixturePath = "tests/fixtures/navigation/gestures/synthetic-momentum-pan-reversal.json";
  const { wheel } = JSON.parse(await readFile(resolve(source, fixturePath), "utf8"));
  const pan = events => canvas.evaluate((el, events) => events.map(init =>
    el.dispatchEvent(new WheelEvent("wheel", { cancelable: true, ...init }))), events);
  const originAt = async (x, y) => {
    await tab.waitForFunction(([x, y]) => {
      const el = document.querySelector("[data-revision]")?.shadowRoot?.querySelector("canvas");
      if (!el) return false;
      const m = el.getContext("2d").getTransform();
      return m.a === 1 && m.e === x && m.f === y;
    }, [x, y]);
  };
  tab.setDefaultTimeout(6000);
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", error => errors.push(error.message));
    await tab.goto(origin);
    await byId("welcome-skip").click();
    await byId("home-new-design").click();
    await canvas.waitFor();
    await byId("insert").click();
    const board = tab.locator('[data-revision="1"][aria-busy="false"]');
    await board.waitFor();
    await originAt(32, 40);
    await canvas.focus();
    assert.deepEqual(await pan(wheel), wheel.map(() => false), engine + " wheel default");
    // The fixture sums to (61.5, 98.5) before OpenPencil's 2x pan multiplier.
    await originAt(-91, -157);
    await pan([{ deltaY: -1, deltaMode: 1, shiftKey: true }, { deltaY: -1000 }, { deltaY: -41 }]);
    await originAt(-11, 45);
    await byId("home").click();
    await byId("file-search").waitFor();
    await byId(/^tab-/).click();
    await tab.locator("canvas:focus").waitFor();
    await originAt(-11, 45);
    assert.equal(await board.getAttribute("data-undo"), "Create rectangle");
    // Hold one camera request so the shortcut always lands during the pan.
    await tab.evaluate(() => {
      const post = Worker.prototype.postMessage;
      Worker.prototype.postMessage = function (message, ...args) {
        if (message.op !== "zoomPane") return post.call(this, message, ...args);
        Worker.prototype.postMessage = post;
        window.resumePan = () => post.call(this, message, ...args);
      };
    });
    await pan([{ deltaX: 5 }]);
    await tab.waitForFunction(() => !!window.resumePan);
    await tab.keyboard.press("Control+z");
    await tab.evaluate(() => window.resumePan());
    await tab.locator('[data-revision="2"][data-redo="Create rectangle"]').waitFor();
    await originAt(-21, 45);
    // Let the worker settle each pan separately while painting is suspended.
    await tab.locator('[data-revision="2"][aria-busy="false"]').waitFor();
    await tab.evaluate(() => {
      window.panReplies = 0;
      const post = Worker.prototype.postMessage;
      Worker.prototype.postMessage = function (message, ...args) {
        if (message.op === "zoomPane")
          this.addEventListener("message", () => window.panReplies++, { once: true });
        return post.call(this, message, ...args);
      };
    });
    await canvas.evaluate(c => c.dispatchEvent(new Event("contextlost")));
    for (let i = 1; i <= 2; i++) {
      await pan([{ deltaX: 5 }]);
      await tab.waitForFunction(n => window.panReplies === n, i);
      await tab.locator('[data-revision="2"][aria-busy="false"]').waitFor();
    }
    await canvas.evaluate(c => c.dispatchEvent(new Event("contextrestored")));
    await originAt(-41, 45);
    console.log(engine, "restored two pans");

  } finally {
    await tab.close();
  }
}

async function secondarySelection(browser, engine) {
  const tab = await browser.newPage({ locale: "en", viewport: { width: 1200, height: 800 } });
  const byId = id => tab.getByTestId(id);
  const canvas = tab.locator("canvas[tabindex]:visible");
  tab.setDefaultTimeout(6000);
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", error => errors.push(error.message));
    await tab.goto(origin);
    await byId("welcome-skip").click();
    await byId("home-new-design").click();
    await canvas.waitFor();
    await byId("insert").click();
    const board = tab.locator("[data-revision]");
    await tab.locator('[data-revision="1"][aria-busy="false"]').waitFor();
    const id = await board.getAttribute("data-selection");
    assert(id);
    const secondary = async (target, hit) => {
      await target.click({ button: "right", position: hit ? { x: 80, y: 80 } : { x: 195, y: 180 } });
      await tab.locator(`[data-selection="${hit ? id : ""}"][aria-busy="false"]`).waitFor();
      await target.and(tab.locator("canvas:focus")).waitFor();
      assert.equal(await board.getAttribute("data-revision"), "1");
    };
    await secondary(canvas, false);
    await secondary(canvas, true);
    await secondary(canvas, true);
    await byId("view-menu").click();
    await byId("split-right").click();
    const right = canvas.nth(1);
    await right.waitFor();
    await secondary(right, false);
    await secondary(canvas.first(), true);
    await secondary(right, true);
    await secondary(canvas.first(), false);
  } finally {
    await tab.close();
  }
}

async function splitHover(browser, engine) {
  const tab = await browser.newPage({ locale: "en", viewport: { width: 1200, height: 800 } });
  const byId = id => tab.getByTestId(id);
  const canvas = tab.locator("canvas[tabindex]:visible");
  tab.setDefaultTimeout(6000);
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", error => errors.push(error.message));
    await tab.goto(origin);
    await byId("welcome-skip").click();
    await byId("home-new-design").click();
    await canvas.waitFor();
    await byId("insert").click();
    const board = tab.locator("[data-revision]");
    await tab.locator('[data-revision="1"][aria-busy="false"]').waitFor();
    const row = tab.locator(".layers button").first();
    const color = () => row.evaluate(el => getComputedStyle(el).backgroundColor);
    const selected = await color();
    await row.hover();
    assert.equal(await color(), selected, engine + " selected row");
    await byId("view-menu").click();
    await byId("split-right").click();
    const right = canvas.nth(1);
    await right.waitFor();
    await right.click({ position: { x: 195, y: 180 } });
    await tab.locator('[data-selection=""][aria-busy="false"]').waitFor();
    const normal = await color();
    await row.hover();
    assert.notEqual(await color(), normal, engine + " row hover");
    const read = () => canvas.evaluateAll(els => els.map(el => el.toDataURL()));
    const before = await read();
    await right.hover({ position: { x: 80, y: 80 } });
    const over = await read();
    assert.equal(await color(), normal, engine + " row exit");
    assert(over[1] !== before[1] && over[0] === before[0], engine + " pane-local outline");
    await canvas.first().hover({ position: { x: 80, y: 80 } });
    const after = await read();
    assert(after[0] === before[0] && after[1] === before[1], engine + " selected in other pane");
    assert(await right.evaluate(c => c.matches("section.current canvas:focus")));
    assert.equal(await board.getAttribute("data-selection"), "");
    assert.equal(await board.getAttribute("data-revision"), "1");
  } finally {
    await tab.close();
  }
}

async function layerHover(browser, engine) {
  const tab = await browser.newPage({ locale: "en", viewport: { width: 1200, height: 800 } });
  const byId = id => tab.getByTestId(id);
  const canvas = tab.locator("canvas[tabindex]:visible");
  tab.setDefaultTimeout(6000);
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", error => errors.push(error.message));
    await tab.goto(origin);
    await byId("welcome-skip").click();
    await byId("home-new-design").click();
    await canvas.waitFor();
    await byId("insert").click();
    const board = tab.locator("[data-revision]");
    await tab.locator('[data-revision="1"][aria-busy="false"]').waitFor();
    const { x, y } = await canvas.boundingBox();
    // Blank design at 100%, 32 × 40 margin, rectangle at (16, 20).
    const start = [x + 32 + 16 + 40, y + 40 + 20 + 30];
    const pixels = () => canvas.evaluate(c => c.toDataURL());
    const selected = await pixels();
    await tab.mouse.move(...start);
    assert(await pixels() === selected, engine + " selected hover");
    await canvas.click({ position: { x: 200, y: 170 } });
    await tab.locator('[data-selection=""][aria-busy="false"]').waitFor();
    const initial = await pixels();
    await tab.mouse.move(...start);
    assert(await pixels() !== initial, engine + " hover missing");
    const pixel = () => canvas.evaluate(c => [...c.getContext("2d").getImageData(47, 90, 1, 1).data]);
    const edge = await pixel();
    assert(edge[2] > edge[0] && edge[3] >= 120 && edge[3] < 140, engine + " one pixel outline " + edge);
    await tab.mouse.move(10, 10);
    assert(await pixels() === initial, engine + " hover on leave");
    for (const key of ["Space", "z"]) {
      await tab.mouse.move(...start);
      await tab.keyboard.down(key);
      assert(await pixels() === initial, engine + " hover with " + key);
      await tab.keyboard.up(key);
      await tab.mouse.move(10, 10);
    }
    assert.equal(await board.getAttribute("data-selection"), "");
    assert.equal(await board.getAttribute("data-revision"), "1");
    assert.equal(await board.getAttribute("data-undo"), "Create rectangle");
    if (engine === "chromium") {
      await byId("save").click();
      await tab.locator('[data-dirty="false"][aria-busy="false"]').waitFor();
      await byId("close").focus();
      await tab.mouse.move(...start);
      assert(await pixels() !== initial, "hover before closing");
      await tab.keyboard.press("Enter");
      await byId("file-search").waitFor();
      assert.equal(await canvas.count(), 0, "released canvas still visible");

      // Repeating the close with an unsaved neighbour must leave its worker usable.
      await byId("home-new-design").click();
      await canvas.waitFor();
      await byId("insert").click();
      await tab.locator('[data-revision="1"][data-dirty="true"][aria-busy="false"]').waitFor();
      await byId("tabbar-new").click();
      await byId("home-new-design").click();
      await canvas.waitFor();
      await byId("insert").click();
      await tab.locator('[data-revision="1"][aria-busy="false"]').waitFor();
      await canvas.click({ position: { x: 200, y: 170 } });
      await tab.locator('[data-selection=""][aria-busy="false"]').waitFor();
      await byId("save").click();
      await tab.locator('[data-dirty="false"][aria-busy="false"]').waitFor();
      await byId("close").focus();
      await tab.mouse.move(...start);
      assert(await pixels() !== initial, "hover before closing beside dirty tab");
      await tab.keyboard.press("Enter");
      await tab.locator('[data-revision="1"][data-dirty="true"][aria-busy="false"]').waitFor();
      await byId("insert").click();
      await tab.locator('[data-revision="2"][aria-busy="false"]').waitFor();
    }
  } finally {
    await tab.close();
  }
}

async function atomicGuide(browser, engine) {
  const profile = await browser.browserType().launchPersistentContext("", { locale: "en", viewport: { width: 1200, height: 800 } });
  const tab = profile.pages()[0] ?? await profile.newPage();
  const byId = id => tab.getByTestId(id);
  const idle = n => tab.locator(`[data-revision="${n}"][aria-busy="false"]`).waitFor();
  tab.setDefaultTimeout(6500);
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", error => errors.push(error.message));
    await tab.goto(origin);
    await byId("welcome-skip").click();
    const opening = tab.waitForEvent("filechooser");
    await byId("home-open").click();
    await (await opening).setFiles(capture + "/geometry.fig.cards.fig");
    await idle(0);
    const canvas = tab.locator("canvas[tabindex]:visible");
    const { x, y } = await canvas.boundingBox();
    const lines = tab.locator(".guides line");
    const positions = () => lines.evaluateAll(rows => rows.map(line => [
      line.getAttribute("data-axis"), Number(line.getAttribute("data-position"))
    ]));
    const [left, top] = await canvas.evaluate(el => {
      const m = el.getContext("2d").getTransform();
      return [m.e, m.f];
    });
    const move = dx => tab.mouse.move(x + left + dx, y + top + 80);
    await move(400);
    await tab.mouse.click(x + left + 175, y + top + 165);
    await idle(0);
    const board = tab.locator("[data-children]");
    const [, rect, card] = (await board.getAttribute("data-children")).split(",");
    for (const [dx, dy, id] of [[530, 80, card], [450, 230, card], [531, 80, ""], [175, 165, rect]]) {
      await tab.mouse.click(x + left + dx, y + top + dy);
      await idle(0);
      assert.equal(await board.getAttribute("data-selection"), id, engine + " card edge " + dx + "," + dy);
    }
    for (const expected of [[rect, card], [rect]]) {
      await tab.keyboard.down("Shift");
      await tab.mouse.click(x + left + 400, y + top + 80);
      await tab.keyboard.up("Shift");
      await idle(0);
      assert.equal(await board.getAttribute("data-selection"), expected.join(","));
    }
    await tab.mouse.move(x + 10, y + top + 80);
    await tab.mouse.down();
    await move(100);
    assert.deepEqual(await positions(), [["x", 50]]);
    await move(400);
    assert.deepEqual(await positions(), [], engine + " no page fallback");
    await tab.mouse.up();
    await idle(0);
    await tab.mouse.move(x + 10, y + top + 80);
    await tab.mouse.down();
    await move(100);
    await tab.mouse.up();
    await idle(1);
    await move(100);
    await tab.mouse.down();
    await move(400);
    await tab.mouse.up();
    await idle(1);
    assert.deepEqual(await positions(), [["x", 50]], engine + " preserve existing guide");
    await move(100);
    await tab.mouse.down();
    await move(400);
    await tab.mouse.move(x + 10, y + top + 80);
    await tab.mouse.up();
    await idle(2);
    assert.deepEqual(await positions(), []);
  } finally {
    await profile.close();
  }
}

async function frameGuide(browser, engine) {
  const profile = await browser.browserType().launchPersistentContext("", { locale: "en", viewport: { width: 1200, height: 800 } });
  const tab = profile.pages()[0] ?? await profile.newPage();
  const byId = id => tab.getByTestId(id);
  const idle = n => tab.locator(`[data-revision="${n}"][aria-busy="false"]`).waitFor();
  tab.setDefaultTimeout(6500);
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", error => errors.push(error.message));
    await tab.goto(origin);
    await byId("welcome-skip").click();
    const opening = tab.waitForEvent("filechooser");
    await byId("home-open").click();
    await (await opening).setFiles(capture + "/geometry.fig.scope.fig");
    await idle(0);
    const canvas = tab.locator("canvas[tabindex]:visible");
    const { x, y } = await canvas.boundingBox();
    const lines = tab.locator(".guides line");
    const positions = () => lines.evaluateAll(rows => rows.map(line => [
      line.getAttribute("data-axis"), Number(line.getAttribute("data-position"))
    ]));
    const box = await canvas.boundingBox();
    const left = Math.round((box.width - 300) / 2), top = Math.round((box.height - 200) / 2);
    const selectLayer = async () => {
      await tab.locator(".layers button").first().click();
      await tab.locator('[data-selection]:not([data-selection=""])[aria-busy="false"]').waitFor();
    };
    const selectedLayers = () => tab.locator("[data-selection]").getAttribute("data-selection");
    await selectLayer();
    await tab.mouse.move(x + 10, y + 100);
    await tab.mouse.down();
    await tab.mouse.move(x + left + 300, y + top + 100);
    assert.deepEqual(await positions(), [["x", 300]], engine + " right frame edge");
    await tab.mouse.move(x + left + 301, y + top + 100);
    assert.deepEqual(await positions(), [["x", 351]], engine + " outside frame");
    await tab.mouse.move(x + left + 75, y + top + 200);
    assert.deepEqual(await positions(), [["x", 75]], engine + " bottom frame edge");
    await tab.mouse.move(x + left + 55, y + top + 55);
    assert.deepEqual(await positions(), [["x", 55]], engine + " child owns frame guide");
    const label = tab.locator(".rulers .guide-position");
    assert.deepEqual(await label.allTextContents(), ["55"]);
    assert.equal(Number(await label.getAttribute("x")), left + 55);
    assert.equal(await tab.locator(".guides path[stroke-dasharray]").count(), 1);
    await tab.mouse.up();
    await idle(1);
    assert.equal(await selectedLayers(), "", engine + " guide creation retained layers");
    await selectLayer();
    await tab.mouse.click(x + left + 55, y + top + 55);
    await idle(1);
    assert.equal(await selectedLayers(), "", engine + " guide press retained layers");
    assert.equal(await lines.first().getAttribute("data-selected"), "true");
    assert.equal(await tab.locator(".guides path[stroke-dasharray]").count(), 0);
    assert.equal(Number(await lines.first().getAttribute("y1")), top);
    assert.equal(Number(await lines.first().getAttribute("y2")), top + 200);
    await tab.mouse.move(x + 90, y + 10);
    await tab.mouse.down();
    // A page rectangle covers the frame at this point.
    await tab.mouse.move(x + left + 125, y + top + 130);
    await tab.mouse.up();
    await idle(2);
    const both = [["y", 160], ["x", 55]];
    assert.deepEqual(await positions(), both);
    assert.equal(await lines.first().getAttribute("x2"), "100%");
    await byId("undo").click();
    await idle(3);
    assert.deepEqual(await positions(), both.slice(1));
    await byId("redo").click();
    await idle(4);
    assert.deepEqual(await positions(), both);
    await byId("save").click();
    await tab.getByText("Copy saved · revision 4").waitFor();
    const pending = tab.waitForEvent("download");
    await tab.getByRole("link", { name: "Download FIG" }).click();
    const file = capture + "/" + engine + "-frame-guides.fig";
    await (await pending).saveAs(file);
    const choosing = tab.waitForEvent("filechooser");
    await byId("open").click();
    await (await choosing).setFiles(file);
    await idle(0);
    assert.deepEqual(await positions(), both, engine + " saved guides");
    // FIGs without stored GUIDs number the first guide on each owner
    // independently. Transfer the frame guide, then edit only it.
    const transfer = async (from, to, revision) => {
      await tab.mouse.move(x + from, y + top + 55);
      await tab.mouse.down();
      await tab.mouse.move(x + to, y + top + 55);
      await tab.mouse.up();
      await idle(revision);
    };
    await selectLayer();
    await transfer(left + 55, left - 40, 1);
    assert.equal(await selectedLayers(), "", engine + " transfer retained layers");
    assert.deepEqual(await positions(), [["y", 160], ["x", 10]]);
    await transfer(left - 40, left - 60, 2);
    assert.deepEqual(await positions(), [["y", 160], ["x", -10]], engine + " moved only transferred guide");
    await transfer(left - 60, 10, 3);
    assert.deepEqual(await positions(), [["y", 160]]);
    for (const revision of [4, 5, 6]) {
      await byId("undo").click();
      await idle(revision);
    }
    assert.deepEqual(await positions(), both);
    assert.equal(Number(await lines.last().getAttribute("y1")), top);
    const holdGuidePress = async (down = false) => {
      await selectLayer();
      await tab.evaluate(() => {
        window.resumeGuidePress = null;
        const post = Worker.prototype.postMessage;
        Worker.prototype.postMessage = function (message, ...args) {
          if (message.intent?.kind !== "select") return post.call(this, message, ...args);
          Worker.prototype.postMessage = post;
          window.resumeGuidePress = () => post.call(this, message, ...args);
        };
      });
      await tab.mouse.move(x + left + 55, y + top + 55);
      await tab.mouse.down();
      if (!down) await tab.mouse.up();
      await tab.waitForFunction(() => !!window.resumeGuidePress);
    };
    await holdGuidePress();
    await tab.keyboard.press("Control+y");
    await tab.keyboard.press("Backspace");
    await tab.evaluate(() => window.resumeGuidePress());
    await idle(7);
    assert.deepEqual(await positions(), [["y", 160], ["x", 10]], engine + " queued redo before guide deletion");
    await byId("undo").click();
    await idle(8);
    await holdGuidePress();
    await tab.keyboard.press("Backspace");
    await tab.evaluate(() => window.resumeGuidePress());
    await tab.locator('[aria-busy="false"][data-revision]').waitFor();
    assert.deepEqual(await positions(), [["y", 160]], engine + " immediate guide Backspace");
    await idle(9);
    await byId("undo").click();
    await idle(10);
    assert.equal(await tab.locator("[data-undo]").getAttribute("data-undo"), "");
    await holdGuidePress();
    await tab.keyboard.press("Control+z");
    await tab.keyboard.press("Backspace");
    await tab.evaluate(() => window.resumeGuidePress());
    await tab.locator('[aria-busy="false"][data-revision]').waitFor();
    assert.deepEqual(await positions(), [["y", 160]], engine + " empty Undo before removal");
    await idle(11);
    await byId("undo").click();
    await idle(12);
    // Move the page guide, then undo it while a frame guide press is pending.
    await tab.mouse.move(x + left + 125, y + top + 130);
    await tab.mouse.down();
    await tab.mouse.move(x + left + 125, y + top + 145);
    await tab.mouse.up();
    await idle(13);
    assert.deepEqual(await positions(), [["y", 175], ["x", 55]]);
    await holdGuidePress(true);
    await tab.keyboard.press("Control+z");
    await tab.mouse.move(x + left + 80, y + top + 55);
    await tab.mouse.up();
    await tab.evaluate(() => window.resumeGuidePress());
    await tab.locator('[aria-busy="false"][data-revision]').waitFor();
    assert.deepEqual(await positions(), both, engine + " Undo before stale guide move");
    await idle(14);
  } finally {
    await profile.close();
  }
}

async function pixelSnapOptions(browser, engine) {
  const tab = await browser.newPage({ locale: "en", viewport: { width: 1200, height: 800 } });
  tab.setDefaultTimeout(6000);
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", error => errors.push(error.message));
    await tab.goto(origin);
    await tab.getByTestId("welcome-skip").click();
    const start = async () => {
      await tab.getByTestId("home-new-design").click();
      await tab.getByTestId("insert").click();
      await tab.locator('[data-revision="1"][aria-busy="false"]').waitFor();
    };
    await start();
    const zoom = tab.locator(".single-zoom select");
    const option = zoom.locator('option[value="pixel-snap"]');
    const label = "Snap to pixel grid";
    assert.equal(await option.textContent(), "✓  " + label);
    await zoom.selectOption("pixel-snap");
    assert.equal(await zoom.inputValue(), "current");
    assert.equal(await option.textContent(), label);
    await reloadApp(tab);
    await start();
    assert.equal(await option.textContent(), label);
    const field = tab.getByRole("spinbutton").first();
    await field.fill("16.25");
    await field.press("Enter");
    await tab.locator('[data-revision="2"][aria-busy="false"]').waitFor();
    const canvas = tab.locator("canvas[tabindex]:visible");
    const { x, y } = await canvas.boundingBox();
    for (const [revision, expected] of [[3, "36.25"], [4, "56"]]) {
      await tab.mouse.move(x + 90, y + 80);
      await tab.mouse.down();
      await tab.mouse.move(x + 110, y + 80);
      await tab.mouse.up();
      await tab.locator(`[data-revision="${revision}"][aria-busy="false"]`).waitFor();
      assert.equal(await field.inputValue(), expected, engine + " pixel preference");
      if (revision === 3) await canvas.press("ControlOrMeta+Shift+Quote");
    }
    assert.equal(await option.textContent(), "✓  " + label);
    await tab.getByTestId("view-menu").click();
    await tab.getByTestId("split-right").click();
    const panes = tab.locator('section:visible .zoom');
    await panes.nth(1).waitFor();
    await panes.first().selectOption("pixel-snap");
    assert.deepEqual(await panes.locator('[value="pixel-snap"]').allTextContents(), [label, label]);
  } finally {
    await tab.close();
  }
}

async function pixelSnap(browser, engine) {
  const tab = await browser.newPage({ locale: "en", viewport: { width: 1200, height: 800 } });
  const byId = id => tab.getByTestId(id);
  const idle = n => tab.locator(`[data-revision="${n}"][aria-busy="false"]`).waitFor();
  tab.setDefaultTimeout(6000);
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", error => errors.push(error.message));
    await tab.goto(origin);
    await byId("welcome-skip").click();
    await byId("home-new-design").click();
    await byId("insert").click();
    await idle(1);
    const field = tab.getByRole("spinbutton").first();
    await field.fill("16.25");
    await field.press("Enter");
    await idle(2);
    const canvas = tab.locator("canvas[tabindex]:visible");
    const { x, y } = await canvas.boundingBox();
    const move = async (delta, n, expected, bypass = false) => {
      await tab.mouse.move(x + 90, y + 80);
      await tab.mouse.down();
      if (bypass) await tab.keyboard.down("Control");
      await tab.mouse.move(x + 90 + delta, y + 80);
      await tab.mouse.up();
      if (bypass) await tab.keyboard.up("Control");
      await idle(n);
      assert.equal(await field.inputValue(), String(expected), engine + " pixel snap " + n);
    };
    await move(20, 3, 36);
    await tab.keyboard.down("z");
    await tab.mouse.click(x + 90, y + 80);
    await tab.keyboard.up("z");
    await tab.locator(".single-zoom option:checked").filter({ hasText: "200%" }).waitFor({ state: "attached" });
    await move(21, 4, 46.5, true);
    await move(-20, 5, 37);
    await byId("undo").click();
    await idle(6);
    assert.equal(await field.inputValue(), "46.5");
  } finally {
    await tab.close();
  }
}

async function objectSnap(browser, engine) {
  const tab = await browser.newPage({ locale: "en", viewport: { width: 1200, height: 800 } });
  const byId = id => tab.getByTestId(id);
  const idle = n => tab.locator(`[data-revision="${n}"][aria-busy="false"]`).waitFor();
  tab.setDefaultTimeout(6000);
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", error => errors.push(error.message));
    await tab.goto(origin);
    await byId("welcome-skip").click();
    await byId("home-new-design").click();
    for (const n of [1, 2]) {
      await byId("insert").click();
      await idle(n);
    }
    const fields = tab.getByRole("spinbutton");
    await fields.first().fill("180");
    await fields.first().press("Enter");
    await idle(3);
    const canvas = tab.locator("canvas[tabindex]:visible");
    const { x, y } = await canvas.boundingBox();
    const drag = async (delta, n, expected) => {
      await tab.mouse.move(x + 230, y + 80);
      await tab.mouse.down();
      await tab.mouse.move(x + 230 + delta, y + 83);
      await tab.mouse.up();
      await idle(n);
      assert.equal(await fields.first().inputValue(), String(expected), engine + " alignment X");
      assert.equal(await fields.last().inputValue(), "20", engine + " alignment Y");
    };
    await drag(-81, 4, 96);
    await byId("undo").click();
    await idle(5);
    await tab.mouse.move(x + 10, y + 210);
    await tab.mouse.down();
    await tab.mouse.move(x + 132, y + 210);
    await tab.mouse.up();
    await idle(6);
    // Right edge of the stationary layer is 96. Page guide 100 wins
    // even when moving X 97 is nearer to the stationary edge.
    await drag(-83, 7, 100);
  } finally {
    await tab.close();
  }
}

async function pageGuideSnap(browser, engine) {
  const tab = await browser.newPage({ locale: "en", viewport: { width: 1200, height: 800 } });
  const byId = id => tab.getByTestId(id);
  const idle = n => tab.locator(`[data-revision="${n}"][aria-busy="false"]`).waitFor();
  tab.setDefaultTimeout(6000);
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", error => errors.push(error.message));
    await tab.goto(origin);
    await byId("welcome-skip").click();
    await byId("home-new-design").click();
    await byId("insert").click();
    await idle(1);
    const canvas = tab.locator("canvas[tabindex]:visible");
    const { x, y } = await canvas.boundingBox();
    await tab.mouse.move(x + 10, y + 210);
    await tab.mouse.down();
    await tab.mouse.move(x + 172, y + 210);
    await tab.mouse.up();
    await idle(2);
    const move = async (start, delta, revision, expected, ctrl = false) => {
      await tab.mouse.move(x + start, y + 80);
      await tab.mouse.down();
      if (ctrl) await tab.keyboard.down("Control");
      await tab.mouse.move(x + start + delta, y + 80);
      await tab.mouse.up();
      if (ctrl) await tab.keyboard.up("Control");
      await idle(revision);
      assert.equal(await tab.getByRole("spinbutton").first().inputValue(), String(expected), engine + " guide move " + revision);
    };
    await move(68, 41, 3, 60); // Right edge at 137 snaps to 140.
    await move(112, 35, 4, 95); // Exactly five pixels away stays free.
    await move(147, 7, 5, 100); // Centre at 142.
    await move(152, 37, 6, 137, true); // Bypass the left edge.
    await tab.mouse.move(x + 200, y + 80);
    await tab.mouse.down();
    await tab.keyboard.down("Shift");
    await tab.mouse.move(x + 200, y + 83);
    await tab.mouse.up();
    await tab.keyboard.up("Shift");
    await idle(7);
    assert.equal(await tab.getByRole("spinbutton").first().inputValue(), "140", engine + " Shift tie after snap");
    assert.equal(await tab.getByRole("spinbutton").last().inputValue(), "20");
    await byId("undo").click();
    await idle(8);
    await move(200, 7, 9, 140);
    await byId("undo").click();
    await idle(10);
    assert.equal(await tab.getByRole("spinbutton").first().inputValue(), "137");
    await byId("insert").click();
    await idle(11);
    await tab.mouse.move(x + 300, y + 10);
    await tab.mouse.down();
    await tab.mouse.move(x + 300, y + 160);
    await tab.mouse.up();
    await idle(12);
    // Creating the guide cleared the inserted layer. Select both explicitly.
    await canvas.click({ position: { x: 70, y: 80 } });
    await idle(12);
    await canvas.click({ position: { x: 195, y: 80 }, modifiers: ["Shift"] });
    await idle(12);
    const pink = () => canvas.evaluate(c => {
      const [r, g, b, a] = c.getContext("2d").getImageData(172, 220, 1, 1).data;
      return r > 230 && g < 20 && b > 120 && a > 0;
    });
    await tab.mouse.move(x + 70, y + 80);
    await tab.mouse.down();
    await tab.mouse.move(x + 91, y + 117);
    assert(await pink(), engine + " transient snap line");
    await tab.mouse.up();
    await idle(13);
    assert(!await pink());
    await canvas.dblclick({ position: { x: 110, y: 126 } });
    await idle(13);
    const fields = tab.getByRole("spinbutton");
    assert.equal(await fields.first().inputValue(), "39.5", engine + " group centre");
    assert.equal(await fields.last().inputValue(), "60", engine + " group bottom");
  } finally {
    await tab.close();
  }
}

async function shiftGuideDelete(browser, engine) {
  const profile = await browser.browserType().launchPersistentContext("", { locale: "en", viewport: { width: 1200, height: 800 } });
  const tab = profile.pages()[0] ?? await profile.newPage();
  const byId = id => tab.getByTestId(id);
  const idle = n => tab.locator(`[data-revision="${n}"][aria-busy="false"]`).waitFor();
  tab.setDefaultTimeout(6500);
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", error => errors.push(error.message));
    await tab.goto(origin);
    await byId("welcome-skip").click();
    await byId("home-new-design").click();
    await idle(0);
    const canvas = tab.locator("canvas[tabindex]:visible");
    const { x, y } = await canvas.boundingBox();
    const lines = tab.locator(".guides line");
    const positions = () => lines.evaluateAll(rows => rows.map(line => [
      line.getAttribute("data-axis"), Number(line.getAttribute("data-position"))
    ]));
    // Leave same-document history in both directions for WebKit Backspace.
    await tab.evaluate(() => {
      history.pushState(null, "", "#canvas");
      history.pushState(null, "", "#forward");
      history.back();
    });
    await tab.waitForFunction(() => location.hash === "#canvas");
    for (const [dx, dy] of [[172, 140], [240, 140]]) {
      await tab.mouse.move(x + 10, y + 100);
      await tab.mouse.down();
      await tab.mouse.move(x + dx, y + dy);
      await tab.mouse.up();
      await idle(dx === 172 ? 1 : 2);
    }
    const both = [["x", 140], ["x", 208]];
    assert.deepEqual(await positions(), both);
    await canvas.evaluate(c => {
      window.shiftBackspaces = [];
      c.addEventListener("keydown", event => {
        if (event.code === "Backspace" && event.shiftKey)
          window.shiftBackspaces.push([event.repeat, event.defaultPrevented]);
      });
    });
    let revision = 2;
    for (const key of ["Backspace", "Delete"]) {
      await tab.mouse.click(x + 172, y + 210);
      await tab.keyboard.down("Shift");
      await tab.keyboard.down(key);
      await tab.keyboard.down(key);
      await tab.keyboard.up(key);
      await tab.keyboard.up("Shift");
      await idle(++revision);
      assert.deepEqual(await positions(), [both[1]], engine + " Shift+" + key);
      await tab.keyboard.press("Control+z");
      await idle(++revision);
      assert.deepEqual(await positions(), both);
      assert.equal(await tab.evaluate(() => location.hash), "#canvas");
      await tab.mouse.click(x + 172, y + 210);
      await tab.keyboard.press("Shift+g");
      await tab.keyboard.press("Shift+" + key);
      await tab.keyboard.press("Shift+g");
      await idle(revision);
      assert.deepEqual(await positions(), both);
    }
    await byId("insert").click();
    await idle(++revision);
    const field = tab.getByRole("spinbutton", { name: "X", exact: true });
    await field.fill("123");
    await field.press("End");
    await field.press("Shift+Backspace");
    assert.equal(await field.inputValue(), "12");
    assert.deepEqual(await tab.evaluate(() => window.shiftBackspaces),
      [[false, true], [true, true], [false, true]], engine + " Shift+Backspace stays on canvas");
    assert.deepEqual(await positions(), both);
    assert.equal(await tab.evaluate(() => location.hash), "#canvas");
  } finally {
    await profile.close();
  }
}

async function pageGuide(browser, engine) {
  const profile = await browser.browserType().launchPersistentContext("", { locale: "en", viewport: { width: 1200, height: 800 } });
  const tab = profile.pages()[0] ?? await profile.newPage();
  const byId = id => tab.getByTestId(id);
  const idle = n => tab.locator(`[data-revision="${n}"][aria-busy="false"]`).waitFor();
  tab.setDefaultTimeout(6500);
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", error => errors.push(error.message));
    await tab.goto(origin);
    await byId("welcome-skip").click();
    await byId("home-new-design").click();
    await idle(0);
    const canvas = tab.locator("canvas[tabindex]:visible");
    const { x, y } = await canvas.boundingBox();
    const lines = tab.locator(".guides line");
    const positions = () => lines.evaluateAll(rows => rows.map(line => [
      line.getAttribute("data-axis"), Number(line.getAttribute("data-position"))
    ]));
    const pull = async () => {
      await tab.mouse.move(x + 10, y + 100);
      await tab.mouse.down();
      await tab.mouse.move(x + 172, y + 140);
      assert.deepEqual(await positions(), [["x", 140]], engine + " preview");
    };
    await pull();
    await tab.keyboard.press("Escape");
    await tab.mouse.up();
    await idle(0);
    assert.deepEqual(await positions(), []);
    await pull();
    await tab.evaluate(() => {
      const post = Worker.prototype.postMessage;
      Worker.prototype.postMessage = function (message, ...args) {
        if (message.intent?.kind !== "addPageGuide") return post.call(this, message, ...args);
        Worker.prototype.postMessage = post;
        window.resumeGuide = () => post.call(this, message, ...args);
      };
    });
    await tab.mouse.up();
    await tab.waitForFunction(() => !!window.resumeGuide);
    await tab.keyboard.press("Shift+g");
    await tab.keyboard.press("Shift+g");
    await tab.evaluate(() => window.resumeGuide());
    await idle(1);
    assert.equal(await tab.locator(".guides [data-selected]").count(), 0, engine + " cleared during add");
    assert.deepEqual(await positions(), [["x", 140]]);
    await tab.mouse.move(x + 90, y + 10);
    await tab.mouse.down();
    await tab.mouse.move(x + 80, y + 125);
    await tab.mouse.up();
    await idle(2);
    const both = [["x", 140], ["y", 85]];
    assert.deepEqual(await positions(), both);
    const cursor = () => canvas.evaluate(c => getComputedStyle(c).cursor);
    await tab.mouse.move(x + 90, y + 10);
    assert.equal(await cursor(), "ns-resize", engine + " ruler cursor");
    await tab.mouse.move(x + 177, y + 210);
    assert.equal(await cursor(), "ew-resize", engine + " five pixel guide tolerance");
    const labels = tab.locator(".rulers .guide-position");
    assert.deepEqual(await labels.allTextContents(), ["140", "85"]);
    assert.equal(await lines.first().getAttribute("stroke"), "#f56642");
    await tab.mouse.move(x + 178, y + 210);
    assert.notEqual(await cursor(), "ew-resize");
    assert.deepEqual(await labels.allTextContents(), ["85"]);
    // The zoom tool clears a selected guide even when pressed on a guide.
    const level = () => canvas.evaluate(c => c.getContext("2d").getTransform().a);
    const beforeZoom = await level();
    await tab.keyboard.down("z");
    await tab.mouse.click(x + 172, y + 210);
    await idle(2);
    assert.equal(await level(), beforeZoom * 2);
    assert.equal(await tab.locator(".guides [data-selected]").count(), 0, engine + " zoom clears guide");
    await tab.keyboard.down("Alt");
    await tab.mouse.click(x + 172, y + 210);
    await tab.keyboard.up("Alt");
    await tab.keyboard.up("z");
    await idle(2);
    assert.equal(await level(), beforeZoom);
    assert.deepEqual(await positions(), both);
    await tab.mouse.move(x + 172, y + 210);
    await tab.mouse.down();
    await tab.mouse.move(x + 180, y + 210);
    assert.deepEqual(await labels.allTextContents(), ["148"]);
    await tab.keyboard.press("Shift+g");
    assert.deepEqual(await labels.allTextContents(), []);
    assert.deepEqual(await positions(), []);
    await tab.keyboard.press("Shift+g");
    await tab.mouse.up();
    await idle(2);
    assert.deepEqual(await positions(), both, engine + " hide cancels preview");
    await tab.keyboard.press("Shift+g");
    await tab.mouse.move(x + 172, y + 210);
    assert.notEqual(await cursor(), "ew-resize");
    await tab.keyboard.press("Shift+g");
    assert.deepEqual(await positions(), both);
    const move = async (from, to, cancel = false) => {
      await tab.mouse.move(x + from, y + 210);
      await tab.mouse.down();
      await tab.mouse.move(x + to, y + 210);
      if (cancel) await tab.keyboard.press("Escape");
      await tab.mouse.up();
    };
    await move(172, 190, true);
    await idle(2);
    assert.deepEqual(await positions(), both);
    await move(176, 190);
    await idle(3);
    assert.deepEqual(await positions(), [["x", 158], ["y", 85]], engine + " move guide");
    await tab.keyboard.down("Alt");
    await move(190, 240);
    await tab.keyboard.up("Alt");
    await idle(4);
    assert.deepEqual(await positions(), [["x", 158], ["y", 85], ["x", 208]], engine + " copy guide");
    await move(240, -40);
    await idle(5);
    assert.deepEqual(await positions(), [["x", 158], ["y", 85]], engine + " return to ruler");
    await move(190, 172);
    await idle(6);
    assert.deepEqual(await positions(), both);
    await byId("undo").click();
    await idle(7);
    assert.deepEqual(await positions(), [["x", 158], ["y", 85]]);
    await byId("redo").click();
    await idle(8);
    assert.deepEqual(await positions(), both);
    await byId("save").click();
    await tab.getByText("Copy saved · revision 8").waitFor();
    const pending = tab.waitForEvent("download");
    await tab.getByRole("link", { name: "Download FIG" }).click();
    const file = capture + "/" + engine + "-guides.fig";
    await (await pending).saveAs(file);
    const choosing = tab.waitForEvent("filechooser");
    await byId("open").click();
    await (await choosing).setFiles(file);
    await idle(0);
    assert.deepEqual(await positions(), both, engine + " saved guides");
    const selected = tab.locator(".guides [data-selected]");
    await tab.mouse.click(x + 172, y + 210);
    assert.equal(await selected.getAttribute("data-axis"), "x");
    await canvas.evaluate(c => {
      window.guideBackspaces = [];
      c.addEventListener("keydown", e => {
        if (e.code !== "Backspace") return;
        window.guideBackspaces.push([e.repeat, e.defaultPrevented]);
        e.preventDefault(); // Keep the control run on this document too.
      });
    });
    await tab.keyboard.down("Backspace");
    await tab.keyboard.down("Backspace");
    await tab.keyboard.up("Backspace");
    await idle(1);
    await tab.keyboard.press("Backspace");
    assert.deepEqual(await tab.evaluate(() => window.guideBackspaces),
      [[false, true], [true, true], [false, true]], engine + " canvas handles Backspace");
    assert.deepEqual(await positions(), [["y", 85]]);
    await tab.keyboard.press("Control+z");
    await idle(2);
    assert.deepEqual(await positions(), both);
    await tab.keyboard.press("Delete");
    assert.deepEqual(await positions(), both, engine + " no stale selection");
    await tab.mouse.click(x + 240, y + 125);
    assert.equal(await selected.getAttribute("data-axis"), "y");
    await tab.keyboard.press("Shift+g");
    await tab.keyboard.press("Shift+g");
    assert.equal(await selected.count(), 0);
    await tab.mouse.click(x + 240, y + 125);
    await tab.keyboard.press("Delete");
    await idle(3);
    assert.deepEqual(await positions(), [["x", 140]]);
    // Crossing the threshold parallel to the line still duplicates it.
    await tab.keyboard.down("Alt");
    await tab.mouse.move(x + 172, y + 210);
    await tab.mouse.down();
    await tab.mouse.move(x + 172, y + 245);
    await tab.mouse.up();
    await tab.keyboard.up("Alt");
    await idle(4);
    assert.deepEqual(await positions(), [["x", 140], ["x", 140]]);
    assert.equal(await lines.last().getAttribute("data-selected"), "true");
    await tab.keyboard.press("Delete");
    await idle(5);
    assert.deepEqual(await positions(), [["x", 140]]);
    await tab.mouse.move(x + 10, y + 100);
    await tab.mouse.down({ button: "middle" });
    await tab.mouse.move(x + 40, y + 130);
    await tab.mouse.up({ button: "middle" });
    assert.notEqual(await cursor(), "ew-resize", engine + " released pan");
    await idle(5);
    await byId("view-menu").click();
    await byId("split-right").click();
    await canvas.nth(1).waitFor();
    const left = await canvas.first().boundingBox();
    const at = Number(await tab.locator(".guides line").first().getAttribute("x1"));
    await tab.mouse.click(left.x + at, left.y + 180);
    await tab.getByRole("button", { name: "Activate left view" }).and(tab.locator('[aria-pressed="true"]')).waitFor();
  } finally {
    await profile.close();
  }
}

async function minimapOptions(browser, engine) {
  const tab = await browser.newPage({ locale: "en", viewport: { width: 1200, height: 800 } });
  tab.setDefaultTimeout(6000);
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", error => errors.push(error.message));
    await tab.goto(origin);
    await tab.getByTestId("welcome-skip").click();
    const start = async () => {
      await tab.getByTestId("home-new-design").click();
      await tab.getByTestId("insert").click();
      await tab.locator('[data-revision="1"][aria-busy="false"]').waitFor();
    };
    await start();
    const map = tab.getByRole("img", { name: "Minimap", exact: true });
    await map.waitFor();
    const toggle = tab.getByTestId("view-minimap");
    for (const checked of [true, false]) {
      await tab.getByTestId("view-menu").click();
      await toggle.waitFor();
      assert.equal(await toggle.getAttribute("role"), "menuitemcheckbox");
      assert.equal(await toggle.getAttribute("aria-checked"), String(checked));
      await toggle.click();
      await tab.locator("canvas:focus").waitFor();
      assert.equal(await map.count(), checked ? 0 : 1);
    }
    const hide = tab.getByRole("menuitem", { name: "Hide minimap", exact: true });
    const bounds = await map.boundingBox();
    await tab.mouse.move(bounds.x + 5, bounds.y + 50);
    await tab.mouse.down({ button: "right" });
    await tab.mouse.move(bounds.x - 1, bounds.y + 50);
    await tab.mouse.up({ button: "right" });
    await hide.waitFor();
    assert(await hide.evaluate(el => el.matches(":focus")), engine + " map menu focus");
    await tab.keyboard.press("Escape");
    await hide.waitFor({ state: "hidden" });
    await tab.locator("canvas:focus").waitFor();
    if (await tab.evaluate(() => /Mac/.test(navigator.platform))) {
      const camera = () => tab.locator("canvas[tabindex]:visible").evaluate(c => {
        const { a, e, f } = c.getContext("2d").getTransform();
        return [a, e, f];
      });
      const before = await camera();
      await tab.mouse.move(bounds.x + 5, bounds.y + 50);
      await tab.keyboard.down("Control");
      await tab.mouse.down();
      await tab.keyboard.up("Control");
      await tab.mouse.up();
      await hide.waitFor();
      assert(await hide.evaluate(el => el.matches(":focus")), engine + " Control released first");
      await tab.keyboard.press("Escape");
      await tab.locator("canvas:focus").waitFor();
      // An explicit dismissal during the press must survive the release.
      await tab.keyboard.down("Control");
      await tab.mouse.down();
      await tab.keyboard.up("Control");
      await hide.waitFor();
      await tab.keyboard.press("Escape");
      await tab.mouse.up();
      await tab.locator("canvas:focus").waitFor();
      await hide.waitFor({ state: "hidden" });
      await map.click({ modifiers: ["Control"] });
      await hide.waitFor();
      assert(await hide.evaluate(el => el.matches(":focus")), engine + " control click");
      assert.deepEqual(await camera(), before);
      await tab.locator("canvas[tabindex]:visible").click({ button: "right", position: { x: 180, y: 210 } });
      await hide.waitFor({ state: "hidden" });
    }
    // A busy primary press can leave focus on the old menu item.
    await tab.evaluate(() => {
      const post = Worker.prototype.postMessage;
      Worker.prototype.postMessage = function (message, ...args) {
        if (message.op !== "zoomPane") return post.call(this, message, ...args);
        Worker.prototype.postMessage = post;
        window.resumeMapFit = () => post.call(this, message, ...args);
      };
    });
    await tab.locator("canvas[tabindex]:visible").press("Shift+1");
    await tab.waitForFunction(() => !!window.resumeMapFit);
    await map.click({ button: "right" });
    await hide.waitFor();
    await map.click({ position: { x: 4, y: 4 } });
    await hide.waitFor({ state: "hidden" });
    await tab.evaluate(() => window.resumeMapFit());
    await tab.locator('[data-revision="1"][aria-busy="false"]').waitFor();
    await map.click({ button: "right" });
    await hide.click();
    assert.equal(await map.count(), 0);
    const zoom = tab.locator(".single-zoom select");
    await zoom.selectOption({ label: "Minimap" });
    await map.waitFor();
    await zoom.selectOption({ label: "Hide minimap" });
    assert.equal(await map.count(), 0);
    assert.equal(await zoom.inputValue(), "current");
    await reloadApp(tab);
    await start();
    assert.equal(await tab.locator(".minimap:visible").count(), 0, engine + " hidden on reload");
    await zoom.selectOption({ label: "Minimap" });
    await map.waitFor();
    await tab.getByTestId("view-menu").click();
    await tab.getByTestId("split-right").click();
    await map.nth(1).waitFor();
    const panes = tab.locator("section .zoom");
    await panes.last().selectOption("minimap");
    assert.equal(await map.count(), 0);
    await panes.first().selectOption("minimap");
    await map.nth(1).waitFor();
    assert.equal(await tab.locator('[data-revision="1"]').count(), 1);
  } finally {
    await tab.close();
  }
}

async function pendingMapZoom(browser, engine) {
  const tab = await browser.newPage({ locale: "en", viewport: { width: 1200, height: 800 } });
  tab.setDefaultTimeout(6000);
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", error => errors.push(error.message));
    await tab.addInitScript(() => {
      if (!/Mac/.test(navigator.platform))
        Object.defineProperty(navigator, "platform", { value: "MacIntel" });
    });
    await tab.goto(origin);
    await tab.getByTestId("welcome-skip").click();
    await tab.getByTestId("home-new-design").click();
    await tab.getByTestId("insert").click();
    const map = tab.locator(".minimap:visible");
    const canvas = tab.locator("canvas[tabindex]:visible");
    const idle = tab.locator('[data-revision="1"][aria-busy="false"]');
    await idle.waitFor();
    for (const start of ["map", "canvas"]) {
      await canvas.focus();
      await tab.keyboard.press("Shift+1");
      await idle.waitFor();
      const box = await canvas.boundingBox();
      const marker = await map.locator("div").boundingBox();
      const mx = Math.round(marker.x + marker.width * 0.4);
      const my = Math.round(marker.y + marker.height * 0.6);
      const wx = (mx - marker.x) / marker.width * box.width - 32;
      const wy = (my - marker.y) / marker.height * box.height - 40;
      await map.evaluate((el, { start, mx, my }) => {
        const c = el.parentNode.querySelector("canvas");
        const rect = c.getBoundingClientRect();
        window.zoomFromCanvas = () => c.dispatchEvent(new WheelEvent("wheel", {
          clientX: rect.left + 200, clientY: rect.top + 150, ctrlKey: true, deltaY: -50, cancelable: true,
        }));
        window.zoomFromMap = () => el.dispatchEvent(new WheelEvent("wheel", {
          clientX: mx, clientY: my, deltaY: -120, cancelable: true,
        }));
        window.resumeZoom = null;
        window.finalCamera = null;
        const post = Worker.prototype.postMessage;
        Worker.prototype.postMessage = function (message, ...args) {
          if (message.op === "zoomPane") {
            if (!window.resumeZoom) {
              window.resumeZoom = () => post.call(this, message, ...args);
              return;
            }
            Worker.prototype.postMessage = post;
            window.finalCamera = message.camera;
          }
          return post.call(this, message, ...args);
        };
        if (start === "map") window.zoomFromMap();
        else window.zoomFromCanvas();
      }, { start, mx, my });
      await tab.waitForFunction(() => !!window.resumeZoom);
      await tab.evaluate(() => {
        window.zoomFromCanvas();
        window.zoomFromMap();
        window.resumeZoom();
      });
      await tab.waitForFunction(() => !!window.finalCamera);
      await idle.waitFor();
      const [z, x, y] = await canvas.evaluate(c => {
        const m = c.getContext("2d").getTransform();
        return [m.a, m.e, m.f];
      });
      const first = start === "map" ? 1.25 : 2;
      const left = start === "map" ? 32 - wx / 4 : 2 * 32 - 200;
      const top = start === "map" ? 40 - wy / 4 : 2 * 40 - 150;
      assert.equal(z, first * 2 * 1.25, engine + " pending " + start);
      assert(Math.hypot(x - (2 * left - 200 - wx * first / 2),
        y - (2 * top - 150 - wy * first / 2)) < 0.35, engine + " mixed anchors " + start);
    }
    // Clamp each step. A single clamp after the entire burst would leave 256.
    await map.evaluate(el => {
      const box = el.getBoundingClientRect();
      for (const deltaY of [...Array(24).fill(-120), 120])
        el.dispatchEvent(new WheelEvent("wheel", { clientX: box.x + 60,
          clientY: box.y + 40, deltaY, cancelable: true }));
    });
    await tab.waitForFunction(() => document.querySelector("[data-revision]").shadowRoot
      .querySelector("canvas").getContext("2d").getTransform().a === 192);
  } finally {
    await tab.close();
  }
}

async function pendingMapFit(browser, engine) {
  const tab = await browser.newPage({ locale: "en", viewport: { width: 1200, height: 800 } });
  tab.setDefaultTimeout(6000);
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", error => errors.push(error.message));
    await tab.goto(origin);
    await tab.getByTestId("welcome-skip").click();
    await tab.getByTestId("home-new-design").click();
    await tab.getByTestId("insert").click();
    const map = tab.locator(".minimap:visible");
    const canvas = tab.locator("canvas[tabindex]:visible");
    const idle = tab.locator('[data-revision="1"][aria-busy="false"]');
    await idle.waitFor();
    for (const mode of ["keyboard", "inactive"]) {
      if (mode === "inactive") {
        await tab.getByTestId("view-menu").click();
        await tab.getByTestId("split-right").click();
        await map.nth(1).waitFor();
        await idle.waitFor();
        assert(await canvas.first().evaluate(c => !c.closest("section").matches(".current")));
      } else {
        await canvas.focus();
        await tab.keyboard.press("Control+=");
        await idle.waitFor();
      }
      const target = map.first();
      const first = canvas.first();
      const read = c => {
        const { a, e, f } = c.getContext("2d").getTransform();
        return [a, e, f];
      };
      const [scale, left, top] = await first.evaluate(read);
      assert.equal(scale, 1.25);
      const sibling = mode === "inactive" && await canvas.last().evaluate(read);
      await tab.evaluate(() => {
        const post = Worker.prototype.postMessage;
        window.resumeFit = null;
        window.afterFit = null;
        Worker.prototype.postMessage = function (message, ...args) {
          if (message.op === "zoomPane" && message.camera === null) {
            window.resumeFit = () => post.call(this, message, ...args);
            return;
          }
          if (window.resumeFit && message.op === "zoomPane") {
            Worker.prototype.postMessage = post;
            window.afterFit = message.camera;
          }
          return post.call(this, message, ...args);
        };
      });
      if (mode === "keyboard") await tab.keyboard.press("Shift+1");
      else await target.locator("div").dblclick();
      await tab.waitForFunction(() => !!window.resumeFit);
      const marker = await target.locator("div").boundingBox();
      const box = await first.boundingBox();
      const clientX = Math.round(marker.x + marker.width * 0.35);
      const clientY = Math.round(marker.y + marker.height * 0.65);
      const wx = ((clientX - marker.x) / marker.width * box.width - left) / scale;
      const wy = ((clientY - marker.y) / marker.height * box.height - top) / scale;
      await target.evaluate((el, point) => {
        el.dispatchEvent(new WheelEvent("wheel", { ...point, deltaY: -120, cancelable: true }));
        window.resumeFit();
      }, { clientX, clientY });
      await tab.waitForFunction(() => !!window.afterFit);
      await idle.waitFor();
      const [z, x, y] = await first.evaluate(read);
      assert.equal(z, 1.25, engine + " " + mode + " wheel after fit");
      assert(Math.hypot(x - (32 - wx / 4), y - (40 - wy / 4)) < 0.2, engine + " " + mode + " map anchor");
      if (sibling) assert.deepEqual(await canvas.last().evaluate(read), sibling);
    }
  } finally {
    await tab.close();
  }
}

async function minimapZoom(browser, engine) {
  const tab = await browser.newPage({ locale: "en", viewport: { width: 1200, height: 800 } });
  tab.setDefaultTimeout(6000);
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", error => errors.push(error.message));
    await tab.goto(origin);
    await tab.getByTestId("welcome-skip").click();
    await tab.getByTestId("home-new-design").click();
    await tab.getByTestId("insert").click();
    const map = tab.locator(".minimap:visible");
    const canvas = tab.locator("canvas[tabindex]:visible");
    const area = await canvas.boundingBox();
    const camera = () => canvas.evaluate(c => {
      const m = c.getContext("2d").getTransform();
      return [m.a, m.e, m.f];
    });
    for (const delta of [-120, 4, 120]) {
      const [zoom, x, y] = await camera();
      const marker = await map.locator("div").boundingBox();
      const u = Math.round(marker.x + marker.width * 0.31);
      const v = Math.round(marker.y + marker.height * 0.67);
      const px = (u - marker.x) / marker.width * area.width;
      const py = (v - marker.y) / marker.height * area.height;
      await tab.mouse.move(u, v);
      await tab.mouse.wheel(0, delta);
      await tab.waitForFunction(z => {
        const root = document.querySelector("[data-revision]").shadowRoot;
        return root.querySelector("canvas").getContext("2d").getTransform().a !== z;
      }, zoom);
      const [next, left, top] = await camera();
      assert(Math.abs(next / zoom - Math.min(1.25, Math.max(0.75, Math.exp(-delta / 50)))) < 1e-5, engine);
      assert(Math.abs((px - x) / zoom * next + left - px) < 0.15);
      assert(Math.abs((py - y) / zoom * next + top - py) < 0.15);
    }
    const idle = tab.locator('[data-revision="1"][aria-busy="false"]');
    await idle.waitFor();
    const rect = await map.boundingBox();
    await tab.mouse.dblclick(rect.x + rect.width / 2, rect.y + rect.height / 2);
    await idle.waitFor();
    assert.deepEqual(await camera(), [1, 32, 40], engine + " fit from map");
    await tab.evaluate(() => {
      const post = Worker.prototype.postMessage;
      Worker.prototype.postMessage = function (message, ...args) {
        if (message.op !== "zoomPane") return post.call(this, message, ...args);
        Worker.prototype.postMessage = post;
        window.resumeCentre = () => post.call(this, message, ...args);
      };
    });
    await tab.mouse.dblclick(rect.x + rect.width - 6, rect.y + rect.height / 2);
    await tab.evaluate(() => window.resumeCentre());
    await idle.waitFor();
    assert.deepEqual(await camera(), [1, 32, 40], engine + " fit after pending centre");
    assert(await canvas.evaluate(c => c.matches(":focus")), engine + " retained keyboard focus");
    const marker = await map.locator("div").boundingBox();
    const anchors = [0.3, 0.7].map(f => Math.round(marker.x + marker.width * f));
    await map.evaluate((el, points) => {
      for (const clientX of points) el.dispatchEvent(new WheelEvent("wheel", {
        clientX, clientY: el.getBoundingClientRect().top + 50, deltaY: -120, cancelable: true,
      }));
    }, anchors);
    await tab.waitForFunction(() => document.querySelector("[data-revision]").shadowRoot
      .querySelector("canvas").getContext("2d").getTransform().a > 1.5);
    const [scale, left] = await camera();
    assert.equal(scale, 1.5625);
    let expected = 32;
    let zoom = 1;
    for (const u of anchors) {
      const world = (u - marker.x) / marker.width * area.width - 32;
      expected -= world * zoom * 0.25;
      zoom *= 1.25;
    }
    assert(Math.abs(left - expected) < 0.15, engine + " both wheel anchors");
    await idle.waitFor();
    await tab.getByTestId("view-menu").click();
    await tab.getByTestId("split-right").click();
    await map.nth(1).waitFor();
    const first = canvas.first();
    const scaleOf = c => c.getContext("2d").getTransform().a;
    assert.equal(await first.evaluate(scaleOf), 1.5625);
    const target = await map.first().locator("div").boundingBox();
    await tab.evaluate(() => {
      const post = Worker.prototype.postMessage;
      Worker.prototype.postMessage = function (message, ...args) {
        if (message.op !== "focusPane") return post.call(this, message, ...args);
        Worker.prototype.postMessage = post;
        window.resumeFocus = () => post.call(this, message, ...args);
      };
    });
    await tab.mouse.dblclick(target.x + target.width / 2, target.y + target.height / 2);
    await tab.evaluate(() => window.resumeFocus());
    await idle.waitFor();
    assert.equal(await first.evaluate(scaleOf), 1, engine + " fit after activation");
    await map.first().evaluate(el => {
      const rect = el.getBoundingClientRect();
      const clientX = rect.left + 45, clientY = rect.top + 50;
      el.dispatchEvent(new WheelEvent("wheel", { clientX, clientY, deltaY: -120, cancelable: true }));
      el.parentNode.querySelector("canvas").dispatchEvent(new WheelEvent("wheel",
        { clientX: rect.left - 5, clientY, deltaY: 10, cancelable: true }));
    });
    await tab.waitForFunction(() => document.querySelector("[data-revision]").shadowRoot
      .querySelector("canvas").getContext("2d").getTransform().a === 1.25);
  } finally {
    await tab.close();
  }
}

async function minimapDrag(browser, engine) {
  const tab = await browser.newPage({ locale: "en", viewport: { width: 1200, height: 800 } });
  tab.setDefaultTimeout(6000);
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", error => errors.push(error.message));
    await tab.goto(origin);
    await tab.getByTestId("welcome-skip").click();
    await tab.getByTestId("home-new-design").click();
    await tab.getByTestId("insert").click();
    const map = tab.locator(".minimap:visible");
    const marker = map.locator("div");
    const canvas = tab.locator("canvas[tabindex]:visible");
    const idle = tab.locator('[data-revision="1"][aria-busy="false"]');
    await idle.waitFor();
    const area = await canvas.boundingBox();
    const box = await marker.boundingBox();
    const originX = Math.round(box.x + box.width / 3);
    const originY = Math.round(box.y + box.height / 2);
    const camera = () => canvas.evaluate(c => {
      const m = c.getContext("2d").getTransform();
      return [m.e, m.f];
    });
    const before = await camera();
    for (const cancel of [true, false]) {
      await tab.mouse.move(originX, originY);
      await tab.mouse.down();
      await tab.mouse.move(originX - 24, originY, { steps: 3 });
      const moved = await marker.boundingBox();
      assert(Math.abs(moved.x - box.x + 24) < 0.1, engine + " fixed map during grab");
      assert(Math.abs(moved.width - box.width) < 0.1);
      if (cancel) await tab.keyboard.press("Escape");
      await tab.mouse.up();
      await idle.waitFor();
      const after = await camera();
      if (cancel) assert.deepEqual(after, before);
      else {
        assert(Math.abs(after[0] - before[0] - 24 * area.width / box.width) < 0.2);
        assert.equal(after[1], before[1]);
      }
    }
    const rect = await map.boundingBox();
    await tab.mouse.click(rect.x + rect.width - 5, originY);
    await idle.waitFor();
    assert((await camera())[0] < before[0], engine + " press outside viewport");
    await tab.mouse.move(originX, originY);
    await tab.mouse.down();
    await tab.setViewportSize({ width: 420, height: 760 });
    await map.waitFor({ state: "hidden" });
    await tab.mouse.up();
    await tab.setViewportSize({ width: 1200, height: 800 });
    await map.waitFor();
    await tab.getByTestId("undo").click();
    await map.waitFor({ state: "hidden" });
  } finally {
    await tab.close();
  }
}

async function minimapFit(browser, engine) {
  for (const deviceScaleFactor of [1, 2]) {
    const tab = await browser.newPage({ locale: "en", deviceScaleFactor, viewport: { width: 1200, height: 800 } });
    tab.setDefaultTimeout(6000);
    try {
      await tab.route("**/*", localOnly);
      tab.on("pageerror", error => errors.push(error.message));
      await tab.goto(origin);
      await tab.getByTestId("welcome-skip").click();
      await tab.getByTestId("home-new-design").click();
      const canvas = tab.locator("canvas[tabindex]:visible");
      await canvas.waitFor();
      const map = tab.locator(".minimap:visible");
      assert.equal(await map.count(), 0);
      await tab.getByTestId("insert").click();
      await map.waitFor();
      const area = await canvas.boundingBox();
      const box = await map.boundingBox();
      assert.deepEqual([box.width, box.height], [155, 120], engine + " 80 by 60 content");
      const pixels = await map.locator("canvas").evaluate(c => {
        const bytes = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
        return [c.width, c.height, bytes.some((value, i) => i % 4 === 3 && value > 0)];
      });
      assert.deepEqual(pixels, [155 * deviceScaleFactor, 120 * deviceScaleFactor, true]);
      const marker = await map.locator("div").boundingBox();
      const scale = Math.min(139 / area.width, 104 / area.height);
      assert(Math.abs(marker.width - scale * area.width) < 0.1);
      assert(Math.abs(marker.height - scale * area.height) < 0.1);
      // A pan away and back widens the world until the camera settles.
      const center = area.x + area.width / 2;
      await tab.mouse.move(center, area.y + 120);
      await tab.mouse.down({ button: "middle" });
      await tab.mouse.move(center, area.y + 320);
      await tab.mouse.move(center, area.y + 120);
      const viewport = map.locator("div");
      assert((await viewport.boundingBox()).width < marker.width - 5, engine + " retained extent");
      await tab.mouse.up({ button: "middle" });
      await tab.waitForFunction(w => {
        const root = document.querySelector("[data-revision]").shadowRoot;
        return Math.abs(root.querySelector(".minimap > div").getBoundingClientRect().width - w) < 0.1;
      }, marker.width);
      await tab.getByTestId("undo").click();
      await map.waitFor({ state: "hidden" });
      await tab.getByTestId("redo").click();
      await map.waitFor();
      await tab.setViewportSize({ width: 1200, height: 650 });
      await tab.getByTestId("view-menu").click();
      await tab.getByTestId("split-down").click();
      await map.nth(1).waitFor();
      const divider = tab.getByRole("separator", { name: "Resize views" });
      const upper = tab.locator("section").first().locator(".minimap");
      for (let i = 0; i < 6; i++) await divider.press("ArrowUp");
      await upper.waitFor({ state: "hidden" });
      assert.equal(await map.count(), 1, engine + " only bottom fits");
      for (let i = 0; i < 6; i++) await divider.press("ArrowDown");
      await upper.waitFor();
      assert.equal(await map.count(), 2);
      await tab.setViewportSize({ width: 420, height: 760 });
      await map.first().waitFor({ state: "hidden" });
    } finally {
      await tab.close();
    }
  }
}

async function rulerTicks(browser, engine) {
  for (const deviceScaleFactor of [1, 2]) {
    const tab = await browser.newPage({ locale: "en", deviceScaleFactor, viewport: { width: 1200, height: 800 } });
    tab.setDefaultTimeout(6000);
    try {
      await tab.route("**/*", localOnly);
      tab.on("pageerror", error => errors.push(error.message));
      await tab.goto(origin);
      await tab.getByTestId("welcome-skip").click();
      await tab.getByTestId("home-new-design").click();
      const canvas = tab.locator("canvas[tabindex]:visible");
      const idle = tab.locator('[data-revision="0"][aria-busy="false"]');
      await idle.waitFor();
      const ruler = tab.locator("svg.rulers");
      const labels = () => ruler.locator("text:not([transform])").evaluateAll(nodes =>
        nodes.map(node => [Number(node.textContent), Number(node.getAttribute("x"))]));
      await canvas.focus();
      await tab.keyboard.press("Tab");
      await tab.keyboard.press("Shift+Tab");
      await canvas.focus();
      assert(await ruler.evaluate(el => getComputedStyle(el).outlineStyle === "solid"), engine + " focus above scale");
      assert(await ruler.locator(":scope > rect:last-child").count(), engine + " corner cover");
      const initial = await labels();
      assert(initial.length >= 3, engine + " horizontal scale");
      assert.equal(initial[1][0] - initial[0][0], 100);
      assert.equal(initial[1][1] - initial[0][1], 100);
      assert(await ruler.locator("text[transform]").count() >= 2);
      const box = await canvas.boundingBox();
      await tab.mouse.move(box.x + 90, box.y + 90);
      await tab.mouse.down({ button: "middle" });
      await tab.mouse.move(box.x + 101, box.y + 95);
      const shifted = await labels();
      const [value, x] = initial[1];
      assert.equal(shifted.find(([v]) => v === value)[1], x + 11);
      await tab.mouse.up({ button: "middle" });
      await idle.waitFor();
      assert.deepEqual(await labels(), shifted);
      await tab.keyboard.press("Shift+r");
      assert(await ruler.isHidden());
      await tab.keyboard.press("Shift+r");
      assert.deepEqual(await labels(), shifted);
      await tab.keyboard.down("z");
      await canvas.click({ position: { x: 90, y: 90 } });
      await tab.keyboard.up("z");
      await idle.waitFor();
      const zoomed = await labels();
      assert.equal(zoomed[1][0] - zoomed[0][0], 50);
      assert.equal(zoomed[1][1] - zoomed[0][1], 100);
    } finally {
      await tab.close();
    }
  }
}

async function canvasAids(browser, engine) {
  const aids = [["view-rulers", "Shift+r", "Rulers"], ["view-guides", "Shift+g", "Layout guides"],
    ["view-pixel-grid", "Shift+Quote", "Pixel grid"]];
  const tab = await browser.newPage({ locale: "en", viewport: { width: 1200, height: 800 } });
  const byId = id => tab.getByTestId(id);
  tab.setDefaultTimeout(7000);
  const paint = () => tab.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
  const open = async () => { await byId("view-menu").click(); await byId("view-rulers").waitFor(); };
  const shut = async () => { await tab.keyboard.press("Escape"); await byId("view-rulers").waitFor({ state: "hidden" }); };
  const checks = async () => {
    await open();
    const values = await Promise.all(aids.map(async ([id, , label]) => {
      assert.equal(await byId(id).getAttribute("role"), "menuitemcheckbox");
      const on = await byId(id).getAttribute("aria-checked") === "true";
      assert.equal(await byId(id).textContent(), (on ? "✓  " : "") + label);
      return on;
    }));
    await shut();
    return values;
  };
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", error => errors.push(error.message));
    await tab.goto(origin);
    await byId("welcome-skip").click();
    await byId("home-new-design").click();
    await tab.locator('[data-revision="0"][aria-busy="false"]').waitFor();
    const canvas = tab.locator("canvas[tabindex]:visible");
    await canvas.focus();
    await tab.keyboard.down("z");
    for (let zoom = 1; zoom < 8; zoom *= 2) {
      await canvas.click({ position: { x: 100, y: 100 } });
      await tab.locator('[data-revision="0"][aria-busy="false"]').waitFor();
    }
    await tab.keyboard.up("z");
    const { x, y } = await canvas.boundingBox();
    await tab.mouse.move(x + 200, y + 8);
    await tab.mouse.down();
    await tab.mouse.move(x + 200, y + 160, { steps: 4 });
    await tab.mouse.up();
    await tab.locator('[data-revision="1"][aria-busy="false"]').waitFor();
    // Hiding guides also clears the selected one, so start without it.
    await tab.mouse.click(x + 300, y + 400);
    await tab.locator('.guides line:not([data-selected])').first().waitFor({ state: "attached" });
    const picture = async () => { await paint(); return canvas.evaluate(c =>
      [c.previousElementSibling.outerHTML, c.toDataURL(), c.nextElementSibling.outerHTML].join()); };
    assert.deepEqual(await checks(), [true, true, true]);
    for (const [id, key] of aids) {
      await canvas.focus();
      const shown = await picture();
      await tab.keyboard.press(key);
      const hidden = await picture();
      assert.notEqual(hidden, shown, engine + " " + id);
      assert.deepEqual(await checks(), aids.map(aid => aid[0] !== id), engine + " " + key);
      // The menu and the key are the same switch.
      await open();
      await byId(id).click();
      await tab.locator("canvas:focus").waitFor();
      await tab.mouse.move(x + 300, y + 400);
      assert.equal(await picture(), shown, engine + " show " + id);
      await open();
      await byId(id).click();
      await tab.locator("canvas:focus").waitFor();
      await tab.mouse.move(x + 300, y + 400);
      assert.equal(await picture(), hidden, engine + " hide " + id);
      await tab.keyboard.press(key);
    }
    // Commands run them too, and each design keeps its own.
    await byId("commands").click();
    await byId("command-search").fill("rulers");
    assert.deepEqual(await byId("palette").getByRole("option").allTextContents(), ["RulersShift + R"]);
    await byId("command-search").press("Enter");
    await tab.locator("canvas:focus").waitFor();
    assert.deepEqual(await checks(), [false, true, true]);
    await byId("home").click();
    await byId("home-new-design").click();
    await tab.locator('[data-revision="0"][aria-busy="false"]').waitFor();
    assert.deepEqual(await checks(), [true, true, true]);
    await byId(/^tab-/).first().click();
    await tab.locator('[data-revision="1"][aria-busy="false"]').waitFor();
    assert.deepEqual(await checks(), [false, true, true]);
    await tab.setViewportSize({ width: 390, height: 800 });
    await open();
    for (const [id] of aids) assert(await byId(id).isEnabled(), engine + " narrow " + id);
    await shut();
  } finally {
    await tab.close();
  }
}

// Frames, selections and cameras must match the pinned editor in geometry.mjs.
async function frameZoom(browser, engine, scene = "frame-tour") {
  if (scene === "frame-tour") await frameZoom(browser, engine, "frame-cover");
  const { size, steps } = JSON.parse(await readFile(capture + "/geometry.fig." + scene + ".json"));
  const tab = await browser.newPage({ locale: "en", viewport: { width: 1600, height: 900 } });
  tab.setDefaultTimeout(7000);
  const byId = id => tab.getByTestId(id);
  const board = tab.locator('[data-revision="0"][data-dirty="false"][aria-busy="false"]');
  const canvas = tab.locator("canvas:focus");
  const name = async () => (await tab.locator(".inspector #name").innerText()).trim();
  const camera = target => target.evaluate(c => {
    const m = c.getContext("2d").getTransform(), ratio = c.width / c.clientWidth;
    return { zoom: m.a / ratio, panX: m.e / ratio, panY: m.f / ratio };
  });
  const near = (actual, step, label) => {
    for (const key of ["zoom", "panX", "panY"])
      assert(Math.abs(actual[key] - step[key]) < 0.51, label + " " + key + " " + JSON.stringify([actual, step]));
  };
  const menu = async id => { await byId("view-menu").click(); await byId(id).click(); };
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", error => errors.push(error.message));
    await tab.goto(origin);
    await byId("welcome-skip").click();
    const pending = tab.waitForEvent("filechooser");
    await byId("home-open").click();
    await (await pending).setFiles(capture + "/geometry.fig." + scene + ".fig");
    await board.waitFor();
    const single = tab.locator("canvas[tabindex]:visible");
    // Give the canvas the size used by the reference.
    const now = await single.evaluate(c => ({ width: c.clientWidth, height: c.clientHeight }));
    await tab.setViewportSize({ width: 1600, height: 900 + size.height - now.height });
    const fitted = await single.evaluate(c => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() =>
      done({ width: c.clientWidth, height: c.clientHeight })))));
    assert.deepEqual(fitted, size, engine + " canvas from " + JSON.stringify(now));
    await byId("view-menu").click();
    assert(!(await byId("zoom-selection").isEnabled()), engine + " nothing selected");
    await tab.keyboard.press("Escape");
    await single.focus();
    const before = await camera(single);
    await tab.keyboard.press("Shift+2");
    await board.waitFor();
    assert.deepEqual(await camera(single), before, engine + " empty zoom");
    const keys = { nextFrame: "n", previousFrame: "Shift+N", zoomSelection: "Shift+2" };
    const ids = { nextFrame: "next-frame", previousFrame: "previous-frame", zoomSelection: "zoom-selection" };
    for (const [i, step] of steps.entries()) {
      if (step.op === "zoomSelection") {
        const { x, y } = await single.boundingBox();
        await tab.keyboard.press("Shift+1");
        await board.waitFor();
        const m = await camera(single);
        // Chip sits at 340, 320 on the page. Meta selects through its frame.
        await tab.keyboard.down("Meta");
        await tab.mouse.click(x + m.panX + 340 * m.zoom, y + m.panY + 320 * m.zoom);
        await tab.keyboard.up("Meta");
        await board.waitFor();
        assert.equal(await name(), "Chip");
      }
      // Alternate the keys and the menu. Both must leave focus on the canvas.
      if (i % 3 === 2) await menu(ids[step.op]);
      else await tab.keyboard.press(keys[step.op]);
      await canvas.waitFor();
      await board.waitFor();
      await tab.waitForFunction(name => [...document.querySelectorAll("*")].some(host =>
        host.shadowRoot?.querySelector(".inspector #name")?.textContent.trim() === name), step.name);
      assert.equal(await name(), step.name, engine + " step " + i);
      near(await camera(single), step, engine + " step " + i + " " + step.name);
      // The outline shows even for a frame in a closed section.
      const outlined = await single.evaluate((c, { box, zoom, panX, panY }) => {
        const ratio = c.width / c.clientWidth;
        const x = Math.round((box.x * zoom + panX) * ratio), y = Math.round(((box.y + box.height / 3) * zoom + panY) * ratio);
        const { data } = c.getContext("2d").getImageData(x - 2, y, 5, 1);
        return [0, 1, 2, 3, 4].some(i => data[i * 4 + 2] - data[i * 4] > 60);
      }, step);
      assert(outlined, engine + " outline " + step.name);
    }
    await tab.screenshot({ path: capture + "/" + engine + "-" + scene + ".png" });
    if (scene === "frame-cover") {
      // Shift+Enter goes to the section and Escape clears, as for listed frames.
      await tab.keyboard.press("Shift+N");
      await board.waitFor();
      await tab.keyboard.press("n");
      await board.waitFor();
      await tab.keyboard.press("n");
      await board.waitFor();
      await tab.keyboard.press("n");
      await board.waitFor();
      assert.equal(await name(), "One");
      await tab.keyboard.press("Shift+Enter");
      await board.waitFor();
      assert.equal(await name(), "Screens");
      await tab.keyboard.press("Escape");
      await board.waitFor();
      assert.equal(await board.getAttribute("data-selection"), "");
      return;
    }
    // A split keeps the other view where it was.
    await tab.keyboard.press("Control+Shift+Backslash");
    await tab.getByLabel("Right view", { exact: true }).waitFor();
    await board.waitFor();
    const left = tab.getByLabel("Left view", { exact: true }), right = tab.getByLabel("Right view", { exact: true });
    const still = await camera(left);
    await byId("commands").click();
    await byId("command-search").fill("next frame");
    await byId("command-search").press("Enter");
    await canvas.waitFor();
    await board.waitFor();
    assert.deepEqual(await camera(left), still, engine + " other view");
    assert.notDeepEqual(await camera(right), still, engine + " active view");
    assert.equal(await name(), "Left");
    // Typing N in a field stays in the field.
    await byId("commands").click();
    await byId("command-search").press("n");
    assert.equal(await byId("command-search").inputValue(), "n");
    await tab.keyboard.press("Escape");
    // A page without frames leaves the canvas alone.
    await byId("home").click();
    await byId("home-new-design").click();
    await board.waitFor();
    const blank = tab.locator("canvas[tabindex]:visible");
    await blank.focus();
    const origin0 = await camera(blank);
    await tab.keyboard.press("n");
    await board.waitFor();
    await tab.keyboard.press("Shift+N");
    await board.waitFor();
    assert.deepEqual(await camera(blank), origin0, engine + " no frames");
    assert.equal(await board.getAttribute("data-selection"), "");
  } finally {
    await tab.close();
  }
}

async function selectLayers(browser, engine) {
  const expected = JSON.parse(await readFile(capture + "/geometry.fig.select-all.json"));
  const tab = await browser.newPage({ locale: "en", viewport: { width: 1400, height: 900 } });
  tab.setDefaultTimeout(7000);
  const byId = id => tab.getByTestId(id);
  const idle = () => tab.locator('[data-revision="0"][data-dirty="false"][aria-busy="false"]').waitFor();
  const canvas = tab.locator("canvas:focus");
  const layer = name => tab.locator(".layers button").getByText(name, { exact: true });
  const picked = async (names, label) => {
    await idle();
    const wanted = names.join();
    await tab.waitForFunction(names => [...document.querySelectorAll("*")].some(host => host.shadowRoot?.querySelector(".layers") &&
      [...host.shadowRoot.querySelectorAll('.layers [aria-pressed="true"]')].map(b => b.textContent).sort().join() === names), wanted)
      .catch(async () => assert.fail(engine + " " + label + ": " +
        await tab.locator('.layers [aria-pressed="true"]').allTextContents() + " not " + wanted));
  };
  const key = (key, code, more) => canvas.evaluate((c, init) =>
    !c.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, composed: true, ...init })),
    { key, code, metaKey: true, ...more });
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", error => errors.push(error.message));
    await tab.goto(origin);
    await byId("welcome-skip").click();
    const pending = tab.waitForEvent("filechooser");
    await byId("home-open").click();
    await (await pending).setFiles(capture + "/geometry.fig.select-all.fig");
    await idle();
    const single = tab.locator("canvas[tabindex]:visible");
    await single.focus();
    await tab.keyboard.press("Control+a");
    await picked(expected.all, "Ctrl+A");
    await tab.screenshot({ path: capture + "/" + engine + "-select-all.png" });
    await tab.keyboard.press("Meta+Shift+A");
    await picked(expected.none, "inverse of everything");
    await layer("Card").click();
    await picked(["Card"], "one layer");
    await byId("edit-menu").click();
    await byId("edit-select-inverse").click();
    await picked(expected.card, "menu inverse");
    await canvas.waitFor();
    // Meta reaches a layer inside the frame. Its frame is still not selected.
    await tab.keyboard.press("Escape");
    await picked([], "cleared");
    const at = await single.evaluate(c => {
      const m = c.getContext("2d").getTransform(), ratio = c.width / c.clientWidth;
      return { x: (m.a * 100 + m.e) / ratio, y: (m.d * 100 + m.f) / ratio };
    });
    const { x, y } = await single.boundingBox();
    await tab.keyboard.down("Meta");
    await tab.mouse.click(x + at.x, y + at.y);
    await tab.keyboard.up("Meta");
    await idle();
    assert.equal((await tab.locator(".inspector #name").innerText()).trim(), "Inside");
    await byId("commands").click();
    await byId("command-search").fill("inverse");
    await byId("command-search").press("Enter");
    await picked(expected.nested, "inverse of a nested layer");
    await canvas.waitFor();
    // Another script types its own letter. A remapped Latin layout keeps its letters.
    await tab.keyboard.press("Escape");
    await picked([], "cleared again");
    assert.equal(await key("q", "KeyA"), false, engine + " AZERTY Q");
    await picked([], "AZERTY Q");
    assert.equal(await key("a", "KeyA", { repeat: true }), true, engine + " held key");
    await picked([], "held key");
    assert.equal(await key("ф", "KeyA"), true, engine + " Cyrillic");
    await picked(expected.all, "Cyrillic");
    await layer("Plain").click();
    await picked(["Plain"], "Plain");
    // A text field keeps its own Select All.
    const field = tab.getByRole("spinbutton").first();
    await field.focus();
    await tab.keyboard.press("ControlOrMeta+a");
    await picked(["Plain"], "text field");
    // Selecting leaves the view where hiding the panels pinned it.
    await single.focus();
    await tab.keyboard.press("Control+Backslash");
    await tab.locator(".shell.collapsed").waitFor();
    const camera = () => single.evaluate(c => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => {
      const { a, e, f } = c.getContext("2d").getTransform();
      done([a, e, f, c.width]);
    }))));
    const still = await camera();
    for (const keys of ["Control+a", "Control+Shift+A"]) {
      await tab.keyboard.press(keys);
      await idle();
      assert.deepEqual(await camera(), still, engine + " view after " + keys);
    }
    await tab.keyboard.press("Control+Backslash");
    await layer("Plain").click();
    await picked(["Plain"], "Plain again");
    // Only the active view changes.
    await single.focus();
    await tab.keyboard.press("Control+Shift+Backslash");
    await tab.getByLabel("Right view", { exact: true }).waitFor();
    await idle();
    await tab.keyboard.press("Control+a");
    await picked(expected.all, "right view");
    await tab.getByLabel("Left view", { exact: true }).focus();
    await picked(["Plain"], "left view");
    // An empty page has nothing to select.
    await byId("home").click();
    await byId("home-new-design").click();
    await idle();
    await tab.locator("canvas[tabindex]:visible").focus();
    await tab.keyboard.press("Control+a");
    await tab.keyboard.press("Control+Shift+A");
    await picked([], "empty page");
    await byId("edit-menu").click();
    assert(await byId("edit-select-all").isDisabled());
    assert(await byId("edit-select-inverse").isDisabled());
  } finally {
    await tab.close();
  }
}

async function pixelGrid(browser, engine) {
  for (const deviceScaleFactor of [1, 2]) {
    const tab = await browser.newPage({ locale: "en", deviceScaleFactor, viewport: { width: 1200, height: 800 } });
    tab.setDefaultTimeout(6000);
    try {
      await tab.route("**/*", localOnly);
      tab.on("pageerror", error => errors.push(error.message));
      await tab.goto(origin);
      await tab.getByTestId("welcome-skip").click();
      await tab.getByTestId("home-new-design").click();
      const canvas = tab.locator("canvas[tabindex]:visible");
      const idle = tab.locator('[data-revision="0"][aria-busy="false"]');
      await idle.waitFor();
      const pixels = () => canvas.evaluate(c => {
        const data = c.getContext("2d").getImageData(0, 0, 24, 24).data;
        return Array.from(data.filter((_, i) => i % 4 === 3));
      });
      await canvas.focus();
      await tab.keyboard.down("z");
      for (let step = deviceScaleFactor; step < 8; step *= 2) {
        assert((await pixels()).every(a => a === 0));
        await canvas.click({ position: { x: 32, y: 40 } });
        await idle.waitFor();
      }
      await tab.keyboard.up("z");
      const grid = await pixels();
      assert(grid[0] > 0, engine + " grid at " + deviceScaleFactor);
      assert(grid.every((a, i) => a === (i % 8 === 0 || Math.floor(i / 24) % 8 === 0 ? grid[0] : 0)),
        engine + " single device pixel, including intersections");
      await tab.keyboard.press("Shift+Quote");
      assert((await pixels()).every(a => a === 0));
      await tab.keyboard.press("Shift+Quote");
      assert.deepEqual(await pixels(), grid);
      const { x, y } = await canvas.boundingBox();
      await tab.mouse.move(x + 80, y + 80);
      await tab.mouse.down({ button: "middle" });
      await tab.mouse.move(x + 83, y + 81);
      const shifted = await pixels();
      assert(shifted.every((a, i) => a === (i % 8 === 3 * deviceScaleFactor ||
        Math.floor(i / 24) % 8 === deviceScaleFactor ? grid[0] : 0)), engine + " pan preview");
      await tab.mouse.up({ button: "middle" });
      await idle.waitFor();
      assert.deepEqual(await pixels(), shifted);
      // A line centred half a device pixel before the viewport rounds onto pixel zero.
      await canvas.evaluate((c, ratio) => c.dispatchEvent(new WheelEvent("wheel", {
        cancelable: true, deltaX: (3 + 0.5 / ratio) / 2, deltaY: (1 + 0.5 / ratio) / 2,
      })), deviceScaleFactor);
      await tab.waitForFunction(ratio => {
        const c = document.querySelector("[data-revision]").shadowRoot.querySelector("canvas");
        const { e, f } = c.getContext("2d").getTransform();
        return e === 32 * ratio - 0.5 && f === 40 * ratio - 0.5;
      }, deviceScaleFactor);
      assert.deepEqual(await pixels(), grid, engine + " fractional edge");
      assert.equal(await idle.getAttribute("data-selection"), "");
    } finally {
      await tab.close();
    }
  }
}

async function smoothHover(browser, engine) {
  const tab = await browser.newPage({ locale: "en", viewport: { width: 1200, height: 800 } });
  const byId = id => tab.getByTestId(id);
  const canvas = tab.locator("canvas[tabindex]:visible");
  tab.setDefaultTimeout(6000);
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", error => errors.push(error.message));
    await tab.goto(origin);
    await byId("welcome-skip").click();
    const pending = tab.waitForEvent("filechooser");
    await byId("home-open").click();
    await (await pending).setFiles(capture + "/geometry.fig.smooth.fig");
    await canvas.waitFor();
    const board = tab.locator('[data-revision="0"][aria-busy="false"]');
    await board.waitFor();
    const sample = () => canvas.evaluate(c => {
      const ctx = c.getContext("2d");
      const patch = (x, y) => Array.from(ctx.getImageData(x, y, 2, 2).data);
      return { circle: patch(103, 42), curve: patch(103, 45) };
    });
    const before = await sample();
    await canvas.hover({ position: { x: 82, y: 90 } });
    const hover = await sample();
    assert.deepEqual(hover.circle, before.circle, engine + " circular arc");
    assert.notDeepEqual(hover.curve, before.curve, engine + " smooth outline");
    await canvas.hover({ position: { x: 10, y: 10 } });
    assert.deepEqual(await sample(), before, engine + " hover cleared");
    assert.equal(await board.getAttribute("data-selection"), "");
  } finally {
    await tab.close();
  }
}

async function roundedHover(browser, engine) {
  const tab = await browser.newPage({ locale: "en", viewport: { width: 1200, height: 800 } });
  const byId = id => tab.getByTestId(id);
  const canvas = tab.locator("canvas[tabindex]:visible");
  tab.setDefaultTimeout(6000);
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", error => errors.push(error.message));
    await tab.goto(origin);
    await byId("welcome-skip").click();
    const pending = tab.waitForEvent("filechooser");
    await byId("home-open").click();
    await (await pending).setFiles(capture + "/geometry.fig.shapes.fig");
    await canvas.waitFor();
    const board = tab.locator('[data-revision="0"][aria-busy="false"]');
    await board.waitFor();
    const sample = () => canvas.evaluate(c => {
      const ctx = c.getContext("2d");
      const patch = (x, y) => Array.from(ctx.getImageData(x, y, 6, 6).data);
      return { corner: patch(30, 38), arc: patch(41, 49) };
    });
    const before = await sample();
    await canvas.hover({ position: { x: 82, y: 90 } });
    const hover = await sample();
    assert.deepEqual(hover.corner, before.corner, engine + " empty corner");
    assert.notDeepEqual(hover.arc, before.arc, engine + " rounded outline");
    await canvas.hover({ position: { x: 10, y: 10 } });
    assert.deepEqual(await sample(), before, engine + " hover cleared");
    assert.equal(await board.getAttribute("data-selection"), "");
  } finally {
    await tab.close();
  }
}

async function clearHit(browser, engine) {
  const tab = await browser.newPage({ locale: "en", viewport: { width: 1200, height: 800 } });
  const byId = id => tab.getByTestId(id);
  const canvas = tab.locator("canvas[tabindex]:visible");
  tab.setDefaultTimeout(6000);
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", error => errors.push(error.message));
    await tab.goto(origin);
    await byId("welcome-skip").click();
    const pending = tab.waitForEvent("filechooser");
    await byId("home-open").click();
    await (await pending).setFiles(capture + "/geometry.fig.clear.fig");
    await canvas.waitFor();
    const board = tab.locator('[data-revision="0"][aria-busy="false"]');
    await board.waitFor();
    const [back, front] = (await board.getAttribute("data-children")).split(",");
    assert(back && front);
    for (const [x, expected] of [[107, back], [157, ""]]) {
      await canvas.click({ position: { x, y: 90 } });
      await board.waitFor();
      assert.equal(await board.getAttribute("data-selection"), expected, engine + " clear hit");
    }
    const edge = () => canvas.evaluate(c => c.getContext("2d").getImageData(182, 90, 1, 1).data[3]);
    assert.equal(await edge(), 0);
    await tab.locator(".layers button").last().click();
    await board.waitFor();
    assert.equal(await board.getAttribute("data-selection"), front);
    assert.equal(await edge(), 128, engine + " selection outline without raster");
    const { x, y } = await canvas.boundingBox();
    await tab.mouse.move(x + 200, y + 150);
    await tab.mouse.down();
    await tab.mouse.move(x + 140, y + 80);
    await tab.mouse.up();
    await board.waitFor();
    assert.equal(await board.getAttribute("data-selection"), front, engine + " marquee");
  } finally {
    await tab.close();
  }
}

async function diagonalHit(browser, engine) {
  const tab = await browser.newPage({ locale: "en", viewport: { width: 1200, height: 800 } });
  const byId = id => tab.getByTestId(id);
  const canvas = tab.locator("canvas[tabindex]:visible");
  tab.setDefaultTimeout(6000);
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", error => errors.push(error.message));
    await tab.goto(origin);
    await byId("welcome-skip").click();
    const pending = tab.waitForEvent("filechooser");
    await byId("home-open").click();
    await (await pending).setFiles(capture + "/geometry.fig.diagonal.fig");
    await canvas.waitFor();
    const board = tab.locator('[data-revision="0"][aria-busy="false"]');
    await board.waitFor();
    const id = await board.getAttribute("data-children");
    assert(id);
    // Centre (152,120). Both probes lie in the world box, only one on the diagonal.
    for (const [x, expected] of [[112, id], [192, ""]]) {
      const red = await canvas.evaluate((c, x) => c.getContext("2d").getImageData(x, 80, 1, 1).data[0], x);
      assert.equal(red, expected ? 255 : 0, engine + " diagonal raster");
      await canvas.click({ position: { x, y: 80 } });
      assert.equal(await board.getAttribute("data-selection"), expected, engine + " inverse hit");
    }
  } finally {
    await tab.close();
  }
}

async function turnedHit(browser, engine) {
  const tab = await browser.newPage({ locale: "en", viewport: { width: 1200, height: 800 } });
  const byId = id => tab.getByTestId(id);
  const canvas = tab.locator("canvas[tabindex]:visible");
  tab.setDefaultTimeout(6000);
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", error => errors.push(error.message));
    await tab.goto(origin);
    await byId("welcome-skip").click();
    const pending = tab.waitForEvent("filechooser");
    await byId("home-open").click();
    await (await pending).setFiles(capture + "/geometry.fig.turned.fig");
    await canvas.waitFor();
    const board = tab.locator('[data-revision="0"][aria-busy="false"]');
    await board.waitFor();
    const id = await board.getAttribute("data-children");
    assert(id);
    // A quarter turn about (80,20) produces a 40 x 160 world box starting at (60,-60).
    const read = () => canvas.evaluate(c => {
      const ctx = c.getContext("2d");
      const { a, e, f } = ctx.getTransform();
      return [a, e, f, ...ctx.getImageData(112, 60, 1, 1).data];
    });
    const [scale, left, top, red, green] = await read();
    assert.deepEqual([scale, left, top], [1, 32, 100], engine + " world bounds");
    assert(green > red);
    await canvas.click({ position: { x: 60, y: 120 } });
    assert.equal(await board.getAttribute("data-selection"), "", engine + " outside turn");
    await canvas.click({ position: { x: 112, y: 60 } });
    assert.equal(await board.getAttribute("data-selection"), id, engine + " inside turn");
    const labels = () => tab.locator(".rulers .edge text").allTextContents();
    assert.deepEqual(await labels(), ["60", "100", "-60", "100"], engine + " rotated edges");
    const edge = await canvas.evaluate(c => [...c.getContext("2d").getImageData(91, 60, 1, 1).data]);
    // At DPR 1 the outside pixel has half coverage. Chromium rounds
    // this rotated edge down, WebKit up.
    assert(edge[2] > edge[0] && (edge[3] === 127 || edge[3] === 128), engine + " rotated selection");
    const { x, y } = await canvas.boundingBox();
    await tab.mouse.move(x + 24, y + 24);
    await tab.mouse.down();
    await tab.mouse.move(x + 110, y + 50);
    await tab.mouse.up();
    assert.equal(await board.getAttribute("data-selection"), id, engine + " world marquee");
    await tab.mouse.move(x + 112, y + 60);
    await tab.mouse.down();
    await tab.mouse.move(x + 122, y + 80);
    assert.deepEqual(await labels(), ["70", "110", "-40", "120"], engine + " moving edges");
    await tab.mouse.up();
    await tab.locator('[data-revision="1"][aria-busy="false"]').waitFor();
    const fields = tab.getByRole("spinbutton");
    assert.equal(await fields.first().inputValue(), "70");
    assert.equal(await fields.last().inputValue(), "-40");
    await fields.first().fill("76.126");
    await fields.first().press("Tab");
    await tab.locator('[data-revision="2"][aria-busy="false"]').waitFor();
    assert.equal(await fields.first().inputValue(), "76.13");
    assert.deepEqual(await labels(), ["76.126", "116.126", "-40", "120"], engine + " exact edges");
    assert.equal(await fields.last().inputValue(), "-40");
    await fields.first().focus();
    await fields.first().press("Tab");
    await canvas.focus();
    assert.equal(await tab.locator("[data-revision]").getAttribute("data-revision"), "2");
    await tab.keyboard.press("Control+z");
    await tab.locator('[data-revision="3"][aria-busy="false"]').waitFor();
    assert.equal(await fields.first().inputValue(), "70");
    await tab.mouse.move(x + 240, y + 200);
    await tab.mouse.down({ button: "middle" });
    await tab.mouse.move(x + 145, y + 145);
    assert.deepEqual(await labels(), ["70", "110", "-40", "120"], engine + " edges under rulers");
    await tab.mouse.up({ button: "middle" });
    await tab.locator('[data-revision="3"][aria-busy="false"]').waitFor();
    assert.deepEqual(await labels(), ["70", "110", "-40", "120"]);
  } finally {
    await tab.close();
  }
}

async function clearScope(browser, engine) {
  for (const file of ["clearscope", "lockedclear"]) {
    const tab = await browser.newPage({ locale: "en", viewport: { width: 1200, height: 800 } });
    const byId = id => tab.getByTestId(id);
    const canvas = tab.locator("canvas[tabindex]:visible");
    tab.setDefaultTimeout(6000);
    try {
      await tab.route("**/*", localOnly);
      tab.on("pageerror", error => errors.push(error.message));
      await tab.goto(origin);
      await byId("welcome-skip").click();
      const pending = tab.waitForEvent("filechooser");
      await byId("home-open").click();
      await (await pending).setFiles(capture + `/geometry.fig.${file}.fig`);
      await canvas.waitFor();
      const board = tab.locator('[data-revision="0"][aria-busy="false"]');
      await board.waitFor();
      const { x, y, width, height } = await canvas.boundingBox();
      const left = x + Math.round((width - 300) / 2), top = y + Math.round((height - 200) / 2);
      const [frame, sibling] = (await board.getAttribute("data-children")).split(",");
      assert(sibling);
      await tab.mouse.move(left + 15, top + 15);
      await tab.mouse.down();
      await tab.mouse.move(left + 315, top + 210);
      await tab.mouse.up();
      assert.equal(await board.getAttribute("data-selection"), sibling, engine + " page scope");
      await tab.mouse.click(left + 15, top + 15, { button: "right" });
      assert.equal(await board.getAttribute("data-selection"), "", engine + " clear background");
      if (file === "lockedclear") {
        await tab.mouse.click(left + 55, top + 55, { button: "right" });
        assert.equal(await board.getAttribute("data-selection"), frame, engine + " locked parent owns child");
      }
    } finally {
      await tab.close();
    }
  }
}

async function nestedFrame(browser, engine, turned = false) {
  if (!turned) await nestedFrame(browser, engine, true);
  const tab = await browser.newPage({ locale: "en", viewport: { width: 1200, height: 800 } });
  const byId = id => tab.getByTestId(id);
  const canvas = tab.locator("canvas[tabindex]:visible");
  tab.setDefaultTimeout(6000);
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", error => errors.push(error.message));
    await tab.goto(origin);
    await byId("welcome-skip").click();
    const pending = tab.waitForEvent("filechooser");
    await byId("home-open").click();
    await (await pending).setFiles(capture + (turned ? "/geometry.fig.depth-turn.fig" : "/geometry.fig.depth.fig"));
    await canvas.waitFor();
    const board = tab.locator('[data-revision="0"][aria-busy="false"]');
    await board.waitFor();
    const { x, y, width, height } = await canvas.boundingBox();
    const left = x + Math.round((width - 300) / 2), top = y + Math.round((height - 200) / 2);
    const selection = () => board.getAttribute("data-selection");
    const click = async (x, y, label) => {
      await tab.mouse.click(left + x, top + y);
      await board.waitFor();
      assert.equal(await tab.locator("#name").textContent(), label, engine + " nested " + label);
      assert(await tab.getByRole("spinbutton").first().isDisabled());
      return selection();
    };
    if (turned) {
      const clear = await click(235, 125, "Clear");
      assert.equal(await click(231, 142, "Clear"), clear, "tile stays atomic");
      assert.equal(await click(253, 128, "Clear"), clear, "saved circle");
      assert.equal(await click(249, 121, "Clear"), clear, "saved edge");
      const topId = await click(254, 119, "Top");
      assert.equal(await click(250, 136, "Top"), topId, "outside saved edge");
      // Equal distance from the centre, different distances from the flattened edge.
      assert.equal(await click(223, 119, "Top"), topId, "beyond the chord");
      assert.equal(await click(247, 119, "Clear"), clear, "near a vertex");
      assert.equal(await click(250, 141, "Top"), topId, "hidden dot");
      assert.equal(await click(224, 114, "Top"), topId, "outside padded circle");
      await tab.keyboard.down("Meta");
      const turn = await click(190, 50, "Turn");
      await tab.keyboard.up("Meta");
      assert.equal(await tab.getByRole("spinbutton").first().inputValue(), "140");
      assert.equal(await tab.getByRole("spinbutton").last().inputValue(), "10");
      await tab.screenshot({ path: capture + "/" + engine + "-nested-turn.png" });
      await tab.keyboard.press("Tab");
      await board.waitFor();
      assert.equal(await tab.locator("#name").textContent(), "Leaf");
      await tab.keyboard.press("Shift+Tab");
      await board.waitFor();
      assert.equal(await selection(), turn);
      await tab.mouse.click(left + 210, top + 50);
      await board.waitFor();
      assert.equal(await selection(), "", engine + " outside Inset clip");
      return;
    }
    const inset = await click(110, 90, "Inset");
    assert.equal(await tab.getByRole("spinbutton").first().inputValue(), "40");
    const pixels = () => canvas.evaluate(c => c.toDataURL());
    await tab.mouse.move(left + 55, top + 45);
    const plain = await pixels();
    await tab.mouse.move(left + 110, top + 90);
    assert(plain === await pixels(), engine + " plain hover inside selected Inset");
    await tab.keyboard.down("Meta");
    await tab.mouse.move(left + 111, top + 90);
    assert(plain !== await pixels(), engine + " deep hover on Leaf");
    await tab.keyboard.up("Meta");
    await tab.mouse.move(left + 110, top + 90);
    assert(plain === await pixels(), engine + " clear deep hover");
    await tab.screenshot({ path: capture + "/" + engine + "-nested-frame.png" });
    await tab.keyboard.press("Enter");
    await board.waitFor();
    assert.equal(await tab.locator("#name").textContent(), "Leaf", engine + " enter inner frame");
    assert.equal(await tab.getByRole("spinbutton").first().inputValue(), "30");
    assert(await tab.getByRole("spinbutton").first().isDisabled());
    const leaf = await selection();
    assert.notEqual(leaf, inset);
    await tab.screenshot({ path: capture + "/" + engine + "-nested-leaf.png" });
    await tab.keyboard.press("Shift+Enter");
    await board.waitFor();
    assert.equal(await selection(), inset);
    const topLayer = await click(190, 130, "Top");
    assert.notEqual(inset, topLayer);
    assert.equal(await click(235, 125, "Top"), topLayer);
    const clear = await click(270, 95, "Clear");
    assert.equal(await click(55, 45, "Inset"), inset);
    await tab.keyboard.press("Shift+Enter");
    await board.waitFor();
    assert.equal(await tab.locator("#name").textContent(), "Outer");
    await tab.keyboard.press("Enter");
    await board.waitFor();
    assert.equal(await selection(), [inset, topLayer, clear].join(","));
    await tab.keyboard.press("Enter");
    await board.waitFor();
    assert.equal(await selection(), [leaf, topLayer, clear].join(","));
    assert.equal(await tab.locator("#name").textContent(), "Leaf, Top, Clear");
    const mixed = await selection();
    assert.equal(await click(110, 90, "Leaf, Top, Clear"), mixed);
    assert.equal(await click(190, 130, "Leaf, Top, Clear"), mixed);
    await tab.keyboard.press("Shift+Enter");
    await board.waitFor();
    assert.equal(await selection(), await board.getAttribute("data-children"));
    for (let i = 0; i < 2; i++) {
      await tab.keyboard.press("Enter");
      await board.waitFor();
    }
    assert.equal(await selection(), mixed);
    await tab.mouse.dblclick(left + 110, top + 90);
    await board.waitFor();
    assert.equal(await selection(), leaf, engine + " narrow mixed leaves");
    await tab.keyboard.press("Shift+Enter");
    await board.waitFor();
    await tab.keyboard.down("Shift");
    await click(190, 130, "Inset, Top");
    await tab.keyboard.up("Shift");
    await tab.mouse.dblclick(left + 110, top + 90);
    await board.waitFor();
    assert.equal(await selection(), leaf, engine + " drill mixed frames");
    await tab.keyboard.press("Shift+Enter");
    await board.waitFor();
    await tab.keyboard.press("Shift+Enter");
    await board.waitFor();
    assert.equal(await selection(), await board.getAttribute("data-children"));
    for (const modifier of ["Meta", "Control"]) {
      await tab.keyboard.press("Escape");
      await board.waitFor();
      await tab.keyboard.down(modifier);
      assert.equal(await click(110, 90, "Leaf"), leaf);
      await tab.keyboard.up(modifier);
      assert.equal(await click(110, 90, "Leaf"), leaf);
      await tab.keyboard.press("Shift+Enter");
      await board.waitFor();
      assert.equal(await selection(), inset);
    }
    await tab.keyboard.down("Meta");
    await tab.keyboard.down("Shift");
    assert.equal(await click(110, 90, "Leaf"), leaf);
    await tab.keyboard.up("Shift");
    await tab.keyboard.up("Meta");
    assert.equal(await click(190, 130, "Top"), topLayer);
    await tab.mouse.dblclick(left + 110, top + 90);
    await board.waitFor();
    assert.equal(await selection(), leaf, engine + " double-click inside Inset");
    await tab.mouse.dblclick(left + 55, top + 45);
    await board.waitFor();
    assert.equal(await selection(), inset, engine + " double-click empty Inset");
    assert.equal(await click(110, 90, "Inset"), inset);
    await tab.keyboard.press("Escape");
    await board.waitFor();
    await tab.keyboard.down("Meta");
    await tab.mouse.click(left + 110, top + 90, { button: "right" });
    await tab.keyboard.up("Meta");
    await board.waitFor();
    assert.equal(await selection(), inset, engine + " secondary click stays shallow");
    await tab.keyboard.down("Meta");
    await click(110, 90, "Leaf");
    await tab.keyboard.up("Meta");
    await tab.keyboard.down("Shift");
    await click(190, 130, "Leaf, Top");
    await tab.keyboard.up("Shift");
    const group = await selection();
    await byId("view-menu").click();
    await byId("split-right").click();
    await canvas.nth(1).waitFor();
    await board.waitFor();
    const first = canvas.first();
    const point = await first.evaluate(c => {
      const { a, e, f } = c.getContext("2d").getTransform();
      const box = c.getBoundingClientRect();
      return [box.left + e + 160 * a, box.top + f + 120 * a];
    });
    for (const clicks of [1, 2]) {
      assert(await first.evaluate(c => !c.closest("section").matches(".current")));
      await tab.evaluate(() => {
        window.resumePane = null;
        const post = Worker.prototype.postMessage;
        Worker.prototype.postMessage = function (message, ...args) {
          if (message.op !== "focusPane") return post.call(this, message, ...args);
          Worker.prototype.postMessage = post;
          window.resumePane = () => post.call(this, message, ...args);
        };
      });
      await tab.mouse.click(...point, { clickCount: clicks });
      await tab.waitForFunction(() => !!window.resumePane);
      await tab.evaluate(() => window.resumePane());
      await board.waitFor();
      assert.equal(await selection(), clicks === 1 ? group : leaf, engine + " pending split clicks " + clicks);
      if (clicks === 1) {
        await tab.locator("section:not(.current) .activate").first().click();
        await board.waitFor();
      }
    }
  } finally {
    await tab.close();
  }
}

async function enterChild(browser, engine) {
  const tab = await browser.newPage({ locale: "en", viewport: { width: 1200, height: 800 } });
  const byId = id => tab.getByTestId(id);
  const canvas = tab.locator("canvas[tabindex]:visible");
  tab.setDefaultTimeout(6000);
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", error => errors.push(error.message));
    await tab.goto(origin);
    await byId("welcome-skip").click();
    const pending = tab.waitForEvent("filechooser");
    await byId("home-open").click();
    await (await pending).setFiles(capture + "/geometry.fig.scope.fig");
    await canvas.waitFor();
    const board = tab.locator('[data-revision="0"][aria-busy="false"]');
    await board.waitFor();
    const { x, y, width, height } = await canvas.boundingBox();
    const left = x + Math.round((width - 300) / 2), top = y + Math.round((height - 200) / 2);
    const selection = () => board.getAttribute("data-selection");
    const [frame, sibling] = (await board.getAttribute("data-children")).split(",");
    await tab.locator(".layers button").first().click();
    assert.equal(await selection(), frame);
    await canvas.focus();
    await tab.keyboard.press("Enter");
    const children = (await selection()).split(",");
    assert.equal(children.length, 4, engine + " open frame");
    assert.equal(await tab.locator("#name").textContent(), "First, Second, Locked, Hidden");
    await tab.keyboard.press("Shift+Enter");
    assert.equal(await selection(), frame, engine + " one parent");
    await tab.keyboard.press("Escape");
    assert.equal(await selection(), "", engine + " clear frame");
    await tab.mouse.click(left + 55, top + 55);
    assert.equal(await selection(), children[0]);
    const step = async (key, ids) => {
      await tab.keyboard.press(key);
      await board.waitFor();
      assert.equal(await selection(), ids.join(","), engine + " sibling " + key);
      assert(await canvas.evaluate(c => c.matches(":focus")), engine + " sibling focus");
    };
    await tab.evaluate(() => {
      const post = Worker.prototype.postMessage;
      Worker.prototype.postMessage = function (message, ...args) {
        if (message.intent?.kind !== "select") return post.call(this, message, ...args);
        Worker.prototype.postMessage = post;
        window.sendSibling = () => post.call(this, message, ...args);
      };
    });
    await tab.keyboard.press("Tab");
    await tab.locator('[aria-busy="true"][data-revision]').waitFor();
    await tab.keyboard.press("Tab");
    assert(await canvas.evaluate(c => c.matches(":focus")), engine + " pending sibling focus");
    await tab.evaluate(() => window.sendSibling());
    await board.waitFor();
    assert.equal(await selection(), children[3], engine + " sibling wrap");
    await step("Tab", [children[2]]);
    await step("Shift+Tab", [children[3]]);
    await step("Shift+Tab", [children[0]]);
    await tab.keyboard.down("Shift");
    await tab.mouse.click(left + 125, top + 130);
    await tab.keyboard.up("Shift");
    assert.equal(await selection(), [children[0], sibling].join(","), engine + " mixed selection");
    await tab.keyboard.press("Shift+Enter");
    assert.equal(await selection(), [frame, sibling].join(","), engine + " preserve page layer");
    await tab.keyboard.press("Enter");
    assert.equal(await selection(), [...children, sibling].join(","), engine + " expand frame only");
    // The page sibling now steps to the frame. Core keeps the
    // outermost layer when the request also contains its children.
    await step("Tab", [frame]);
    await step("Shift+Tab", [sibling]);
    await tab.keyboard.press("Escape");
    assert.equal(await selection(), "", engine + " clear children");
  } finally {
    await tab.close();
  }
}

async function childShift(browser, engine) {
  const tab = await browser.newPage({ locale: "en", viewport: { width: 1200, height: 800 } });
  const byId = id => tab.getByTestId(id);
  const canvas = tab.locator("canvas[tabindex]:visible");
  tab.setDefaultTimeout(6000);
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", error => errors.push(error.message));
    await tab.goto(origin);
    await byId("welcome-skip").click();
    const pending = tab.waitForEvent("filechooser");
    await byId("home-open").click();
    await (await pending).setFiles(capture + "/geometry.fig.scope.fig");
    await canvas.waitFor();
    const board = tab.locator('[data-revision="0"][aria-busy="false"]');
    await board.waitFor();
    const { x, y, width, height } = await canvas.boundingBox();
    const left = x + Math.round((width - 300) / 2), top = y + Math.round((height - 200) / 2);
    const selection = () => board.getAttribute("data-selection");
    const [frame, sibling] = (await board.getAttribute("data-children")).split(",");
    const press = async (dx, dy, shift = false) => {
      if (shift) await tab.keyboard.down("Shift");
      await tab.mouse.click(left + dx, top + dy);
      if (shift) await tab.keyboard.up("Shift");
      return selection();
    };
    const first = await press(55, 55);
    const second = await press(125, 55);
    assert(first && second && first !== second);
    assert.equal(await press(55, 55, true), [second, first].join(","), engine + " add child");
    assert.equal(await press(125, 55, true), first, engine + " remove child");
    assert.equal(await press(125, 130, true), [first, sibling].join(","), engine + " add sibling");
    assert.equal(await press(55, 55, true), sibling, engine + " remove across levels");
    assert.equal(await press(55, 55, true), [sibling, first].join(","), engine + " add across levels");
    await tab.locator(".layers button").first().click();
    assert.equal(await selection(), frame);
    assert.equal(await press(55, 55, true), first, engine + " replace ancestor");
  } finally {
    await tab.close();
  }
}

async function insideBox(browser, engine) {
  const tab = await browser.newPage({ locale: "en", viewport: { width: 1200, height: 800 } });
  const byId = id => tab.getByTestId(id);
  const canvas = tab.locator("canvas[tabindex]:visible");
  tab.setDefaultTimeout(6000);
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", error => errors.push(error.message));
    await tab.goto(origin);
    await byId("welcome-skip").click();
    const pending = tab.waitForEvent("filechooser");
    await byId("home-open").click();
    await (await pending).setFiles(capture + "/geometry.fig.scope.fig");
    await canvas.waitFor();
    const board = tab.locator('[data-revision="0"][aria-busy="false"]');
    await board.waitFor();
    const { x, y, width, height } = await canvas.boundingBox();
    const left = x + Math.round((width - 300) / 2), top = y + Math.round((height - 200) / 2);
    const selection = () => board.getAttribute("data-selection");
    const pick = async dx => {
      await tab.mouse.click(left + dx, top + 55);
      return selection();
    };
    const first = await pick(55), second = await pick(125);
    assert(first && second && first !== second);
    const [frame] = (await board.getAttribute("data-children")).split(",");
    await tab.mouse.click(left + 15, top + 15, { button: "right" });
    assert.equal(await selection(), frame, engine + " frame background context");
    await tab.mouse.click(left + 15, top + 15);
    assert.equal(await selection(), "", engine + " empty frame background");
    const start = async () => {
      await tab.mouse.move(left + 15, top + 15);
      await tab.mouse.down();
      await tab.mouse.move(left + 315, top + 210);
    };
    for (const [x, y, endX, endY] of [[300, 10, 10, 150], [10, 200, 290, 10]]) {
      await tab.mouse.move(left + x, top + y);
      await tab.mouse.down();
      await tab.mouse.move(left + endX, top + endY);
      await tab.mouse.up();
      assert.equal(await selection(), [first, second].join(","), engine + " frame edge scope");
    }
    await start();
    await tab.mouse.up();
    assert.equal(await selection(), [first, second].join(","), engine + " frame scope");
    assert.equal(await tab.locator("#name").textContent(), "First, Second");
    assert(await tab.getByRole("spinbutton").first().isDisabled());
    await start();
    await tab.mouse.move(left + 60, top + 50);
    await tab.keyboard.press("Escape");
    await tab.mouse.up();
    assert.equal(await selection(), [first, second].join(","), engine + " cancel");
  } finally {
    await tab.close();
  }
}

async function hiddenHit(browser, engine, turned = false) {
  if (!turned) await hiddenHit(browser, engine, true);
  const tab = await browser.newPage({ locale: "en", viewport: { width: 1200, height: 800 } });
  const byId = id => tab.getByTestId(id);
  const canvas = tab.locator("canvas[tabindex]:visible");
  tab.setDefaultTimeout(6000);
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", error => errors.push(error.message));
    await tab.goto(origin);
    await byId("welcome-skip").click();
    const pending = tab.waitForEvent("filechooser");
    await byId("home-open").click();
    await (await pending).setFiles(capture + (turned ? "/geometry.fig.hidden-turned.fig" : "/geometry.fig.hidden.fig"));
    await canvas.waitFor();
    const board = tab.locator('[data-revision="0"][aria-busy="false"]');
    await board.waitFor();
    const [back, front, distant] = (await board.getAttribute("data-children")).split(",");
    assert(back && front && distant);
    assert.equal(await tab.locator(".layers button").count(), 3);
    const [scale, red, green] = await canvas.evaluate(c => {
      const ctx = c.getContext("2d");
      return [ctx.getTransform().a, ...ctx.getImageData(82, 90, 1, 1).data];
    });
    assert.equal(scale, 1, engine + " hidden bounds");
    assert(green > red, engine + " hidden paint");
    for (const button of ["left", "right"]) {
      await canvas.click({ position: { x: 82, y: 90 }, button });
      await board.waitFor();
      assert.equal(await board.getAttribute("data-selection"), back, engine + " " + button);
    }
    const { x, y } = await canvas.boundingBox();
    await tab.mouse.move(x + 10, y + 10);
    await tab.mouse.down();
    await tab.mouse.move(x + 160, y + 180);
    await tab.mouse.up();
    await board.waitFor();
    assert.equal(await board.getAttribute("data-selection"), back, engine + " marquee");
    await tab.locator(".layers button").nth(1).click();
    await board.waitFor();
    assert.equal(await board.getAttribute("data-selection"), front, engine + " layer row");
    // A hidden unlocked member still moves and contributes to the
    // selection bounds. Its distant edge keeps the centre off this guide.
    const idle = tab.locator('[data-page][aria-busy="false"]');
    await tab.mouse.move(x + 10, y + 210);
    await tab.mouse.down();
    await tab.mouse.move(x + 132, y + 210);
    await tab.mouse.up();
    await idle.waitFor();
    await tab.locator(".layers button").last().click();
    await idle.waitFor();
    await canvas.evaluate(c => {
      const ctx = c.getContext("2d"), draw = ctx.fillText;
      ctx.fillText = function (text, ...args) {
        if (text.includes(" × ")) c.sizeText = text;
        return draw.call(this, text, ...args);
      };
    });
    await canvas.click({ position: { x: 82, y: 90 }, modifiers: ["Shift"] });
    await idle.waitFor();
    assert.equal(await idle.getAttribute("data-selection"), [distant, back].join(","));
    if (turned) {
      // The hidden square extends 50√2 either side of (250,50).
      assert.equal(await canvas.evaluate(c => c.sizeText), "320.71 × 141.42", "hidden rotation");
      await tab.screenshot({ path: capture + "/" + engine + "-hidden-size.png" });
      return;
    }
    assert.equal(await canvas.evaluate(c => c.sizeText), "8100 × 100", "hidden member");
    await tab.mouse.move(x + 82, y + 90);
    await tab.mouse.down();
    await tab.mouse.move(x + 129, y + 100);
    await tab.mouse.up();
    await idle.waitFor();
    for (const [index, value] of [[0, "47"], [2, "8047"]]) {
      await tab.locator(".layers button").nth(index).click();
      await idle.waitFor();
      assert.equal(await tab.getByRole("spinbutton").first().inputValue(), value, engine + " hidden member");
    }
  } finally {
    await tab.close();
  }
}

async function paintHit(browser, engine) {
  const tab = await browser.newPage({ locale: "en", viewport: { width: 1200, height: 800 } });
  const byId = id => tab.getByTestId(id);
  const canvas = tab.locator("canvas[tabindex]:visible");
  tab.setDefaultTimeout(6000);
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", error => errors.push(error.message));
    await tab.goto(origin);
    await byId("welcome-skip").click();
    const pending = tab.waitForEvent("filechooser");
    await byId("home-open").click();
    await (await pending).setFiles(capture + "/geometry.fig.shapes.fig");
    await canvas.waitFor();
    const board = tab.locator('[data-revision="0"][aria-busy="false"]');
    await board.waitFor();
    const [rounded, outline] = (await board.getAttribute("data-children")).split(",");
    assert(rounded && outline);
    const hit = async (x, y, expected) => {
      await canvas.click({ position: { x: 32 + x, y: 40 + y } });
      await board.waitFor();
      assert.equal(await board.getAttribute("data-selection"), expected, engine + " " + x + "," + y);
    };
    await hit(50, 50, rounded);
    await hit(1, 1, "");
    await hit(103, 50, rounded);
    await hit(104, 50, "");
    await hit(210, 50, "");
    await hit(150, 50, outline);
    await hit(144, 50, "");
    await tab.keyboard.down("z");
    await canvas.click({ position: { x: 132, y: 90 } });
    await tab.keyboard.up("z");
    await board.waitFor();
    await hit(103, 50, rounded);
    await hit(104, 50, "");
    await hit(200, 50, outline);
    await hit(192, 50, "");
  } finally {
    await tab.close();
  }
}

async function lockedPair(browser, engine) {
  const tab = await browser.newPage({ locale: "en", viewport: { width: 1200, height: 800 } });
  const byId = id => tab.getByTestId(id);
  const canvas = tab.locator("canvas[tabindex]:visible");
  tab.setDefaultTimeout(6000);
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", error => errors.push(error.message));
    await tab.goto(origin);
    await byId("welcome-skip").click();
    const pending = tab.waitForEvent("filechooser");
    await byId("home-open").click();
    await (await pending).setFiles(capture + "/geometry.fig.stack.fig");
    await canvas.waitFor();
    const board = tab.locator('[data-revision="0"][aria-busy="false"]');
    await board.waitFor();
    const [back, middle, front] = (await board.getAttribute("data-children")).split(",");
    assert(back && middle && front);
    const idle = tab.locator('[data-page][aria-busy="false"]');
    await tab.locator(".layers button").last().click();
    await idle.waitFor();
    for (const offset of [20, 60]) {
      await canvas.click({ position: { x: 32 + offset, y: 90 }, modifiers: ["Shift"] });
      await idle.waitFor();
    }
    const ids = [front, back, middle].join(",");
    assert.equal(await idle.getAttribute("data-selection"), ids);
    const { x, y } = await canvas.boundingBox();
    await tab.mouse.move(x + 52, y + 90);
    await tab.mouse.down();
    await tab.mouse.move(x + 89, y + 100);
    await tab.mouse.up();
    await idle.waitFor();
    assert.equal(await idle.getAttribute("data-selection"), ids, engine + " locked member");
    assert.equal(await idle.getAttribute("data-revision"), "1");
    await byId("view-menu").click();
    await byId("split-right").click();
    await canvas.nth(1).waitFor();
    await tab.evaluate(() => {
      const post = Worker.prototype.postMessage;
      Worker.prototype.postMessage = function (message, ...args) {
        if (message.op !== "focusPane") return post.call(this, message, ...args);
        Worker.prototype.postMessage = post;
        window.activatePair = () => post.call(this, message, ...args);
      };
    });
    await canvas.first().dblclick({ position: { x: 86, y: 90 } });
    await tab.evaluate(() => window.activatePair());
    await idle.waitFor();
    assert.equal(await idle.getAttribute("data-selection"), back, engine + " second press");
    for (const [index, value] of [[0, "37"], [1, "77"], [2, "80"]]) {
      await tab.locator(".layers button").nth(index).click();
      await idle.waitFor();
      assert.equal(await tab.getByRole("spinbutton").first().inputValue(), value);
    }
  } finally {
    await tab.close();
  }
}

async function overlapHit(browser, engine) {
  const tab = await browser.newPage({ locale: "en", viewport: { width: 1200, height: 800 } });
  const byId = id => tab.getByTestId(id);
  const canvas = tab.locator("canvas[tabindex]:visible");
  tab.setDefaultTimeout(6000);
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", error => errors.push(error.message));
    await tab.goto(origin);
    await byId("welcome-skip").click();
    const pending = tab.waitForEvent("filechooser");
    await byId("home-open").click();
    await (await pending).setFiles(capture + "/geometry.fig.stack.fig");
    await canvas.waitFor();
    const board = tab.locator('[data-revision="0"][aria-busy="false"]');
    await board.waitFor();
    const [back, middle, front] = (await board.getAttribute("data-children")).split(",");
    assert(back && middle && front);
    const hit = async (offset, expected, button = "left") => {
      await canvas.click({ position: { x: 32 + offset, y: 90 }, button });
      await board.waitFor();
      assert.equal(await board.getAttribute("data-selection"), expected, engine + " " + offset + " " + button);
    };
    await hit(20, back);
    await hit(60, middle);
    await hit(110, middle);
    await hit(110, front, "right");
    await hit(220, "");
    await hit(220, front, "right");
    await hit(110, middle);
  } finally {
    await tab.close();
  }
}

async function lockedHit(browser, engine) {
  for (const kind of ["empty", "parent"]) {
    const tab = await browser.newPage({ locale: "en", viewport: { width: 1200, height: 800 } });
    const byId = id => tab.getByTestId(id);
    const canvas = tab.locator("canvas[tabindex]:visible");
    tab.setDefaultTimeout(6000);
    try {
      await tab.route("**/*", localOnly);
      tab.on("pageerror", error => errors.push(error.message));
      await tab.goto(origin);
      await byId("welcome-skip").click();
      const pending = tab.waitForEvent("filechooser");
      await byId("home-open").click();
      await (await pending).setFiles(capture + "/geometry.fig." + kind + ".fig");
      await canvas.waitFor();
      const board = tab.locator('[data-revision="0"][aria-busy="false"]');
      await board.waitFor();
      const [frame, locked] = (await board.getAttribute("data-children")).split(",");
      assert(frame && locked);
      const { x, y, width, height } = await canvas.boundingBox();
      const left = x + Math.round((width - 300) / 2), top = y + Math.round((height - 160) / 2);
      const point = { x: left + 260, y: top + 30 };
      const pixels = () => canvas.evaluate(c => c.toDataURL());
      const before = await pixels();
      await tab.mouse.move(point.x, point.y);
      assert(await pixels() === before, engine + " no locked hover");
      await tab.mouse.click(point.x, point.y, { button: "right" });
      await board.waitFor();
      assert.equal(await board.getAttribute("data-selection"), locked);
      await tab.mouse.down();
      await tab.mouse.move(point.x + 12, point.y + 10);
      await tab.mouse.up();
      await board.waitFor();
      assert.equal(await board.getAttribute("data-selection"), "");
      assert(await pixels() === before, engine + " locked position");
      await tab.locator(".layers button").last().click();
      await board.waitFor();
      assert.equal(await board.getAttribute("data-selection"), locked);
      await tab.mouse.click(point.x, point.y);
      await board.waitFor();
      assert.equal(await board.getAttribute("data-selection"), "");
    } finally {
      await tab.close();
    }
  }
}

async function mixedPress(browser, engine) {
  for (const kind of ["empty", "parent"]) {
    const tab = await browser.newPage({ locale: "en", viewport: { width: 1200, height: 800 } });
    const byId = id => tab.getByTestId(id);
    const canvas = tab.locator("canvas[tabindex]:visible");
    tab.setDefaultTimeout(6000);
    try {
      await tab.route("**/*", localOnly);
      tab.on("pageerror", error => errors.push(error.message));
      await tab.goto(origin);
      await byId("welcome-skip").click();
      const pending = tab.waitForEvent("filechooser");
      await byId("home-open").click();
      await (await pending).setFiles(capture + "/geometry.fig." + kind + ".fig");
      await canvas.waitFor();
      const board = tab.locator('[data-revision="0"][aria-busy="false"]');
      await board.waitFor();
      const [frame, locked] = (await board.getAttribute("data-children")).split(",");
      assert(frame && locked);
      const { x, y, width, height } = await canvas.boundingBox();
      const left = x + Math.round((width - 300) / 2), top = y + Math.round((height - 160) / 2);
      await byId("insert").click();
      const idle = tab.locator('[data-page][aria-busy="false"]');
      await tab.locator('[data-revision="1"][aria-busy="false"]').waitFor();
      const rect = await idle.getAttribute("data-selection");
      await tab.locator(".layers button").first().click();
      await idle.waitFor();
      await tab.keyboard.down("Shift");
      await tab.mouse.click(left + 56, top + 50);
      await tab.keyboard.up("Shift");
      await idle.waitFor();
      assert.equal(await idle.getAttribute("data-selection"), [frame, rect].join(","));
      await tab.mouse.move(left + 56, top + 50);
      await tab.mouse.down();
      await tab.mouse.move(left + 86, top + 50);
      await tab.mouse.up();
      await idle.waitFor();
      assert.equal(await idle.getAttribute("data-selection"), rect, engine + " mixed " + kind);
      assert.equal(await idle.getAttribute("data-revision"), "2");
      assert.equal(await tab.getByRole("spinbutton").first().inputValue(), "46");
    } finally {
      await tab.close();
    }
  }
}

async function frameChild(browser, engine) {
  for (const kind of ["clip", "overflow", "turnclip", "turnoverflow"]) {
    const tab = await browser.newPage({ locale: "en", viewport: { width: 1200, height: 800 } });
    const byId = id => tab.getByTestId(id);
    const canvas = tab.locator("canvas[tabindex]:visible");
    tab.setDefaultTimeout(6000);
    try {
      await tab.route("**/*", localOnly);
      tab.on("pageerror", error => errors.push(error.message));
      await tab.goto(origin);
      await byId("welcome-skip").click();
      const pending = tab.waitForEvent("filechooser");
      await byId("home-open").click();
      await (await pending).setFiles(capture + "/geometry.fig." + kind + ".fig");
      await canvas.waitFor();
      const board = tab.locator('[data-revision="0"][aria-busy="false"]');
      await board.waitFor();
      const frame = await board.getAttribute("data-children");
      const { width, height } = await canvas.boundingBox();
      const left = Math.round((width - 200) / 2), top = Math.round((height - 160) / 2);
      const turned = kind.startsWith("turn");
      const inside = turned ? 195 : 170, across = turned ? 215 : 230;
      const pointY = turned ? 40 : 80;
      const click = async dx => {
        await canvas.click({ position: { x: left + dx, y: top + pointY } });
        await board.waitFor();
        return board.getAttribute("data-selection");
      };
      if (turned) assert.equal(await click(170), "", engine + " outside rotated child");
      const child = await click(inside);
      assert(child && child !== frame, engine + " frame child");
      assert.equal(await tab.locator("#name").textContent(), "Inner");
      assert.equal(await tab.getByRole("spinbutton").first().inputValue(), turned ? "190" : "150");
      assert.equal(await tab.getByRole("spinbutton").last().inputValue(), turned ? "20" : "60");
      assert(await tab.getByRole("spinbutton").first().isDisabled());
      const border = await canvas.evaluate((c, [x, y]) =>
        [...c.getContext("2d").getImageData(x, y, 1, 1).data], [left + (turned ? 190 : 150), top + pointY]);
      // Half coverage of the default selection stroke over solid green.
      assert.deepEqual(border, [29, 192, 123, 255], engine + " child outline");
      assert.equal(await click(across), kind.endsWith("clip") ? "" : child, engine + " " + kind);
      assert.equal(await click(inside), child);
      assert.equal(await click(10), "", engine + " clear before split");
      await byId("view-menu").click();
      await byId("split-right").click();
      await canvas.nth(1).waitFor();
      const first = canvas.first();
      const box = await first.boundingBox();
      await first.click({ position: { x: Math.round((box.width - 200) / 2) + inside,
        y: Math.round((box.height - 160) / 2) + pointY } });
      await board.waitFor();
      assert.equal(await board.getAttribute("data-selection"), child, engine + " inactive child");
    } finally {
      await tab.close();
    }
  }
}

async function cardTap(browser, engine, reflected = false) {
  const tab = await browser.newPage({ locale: "en", hasTouch: true, viewport: { width: 1280, height: 800 } });
  tab.setDefaultTimeout(30000);
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", error => errors.push(error.message));
    await tab.goto(origin);
    await tab.getByTestId("welcome-skip").click();
    const pending = tab.waitForEvent("filechooser");
    await tab.getByTestId("home-open").click();
    const path = capture + "/geometry.fig." + (reflected ? "reflect-11" : "500");
    await (await pending).setFiles(path + ".fig");
    const board = tab.locator('[data-revision="0"][data-dirty="false"][aria-busy="false"]');
    await board.waitFor();
    const canvas = tab.locator("canvas[tabindex]:visible");
    const [x, y, label] = reflected
      ? JSON.parse(await readFile(path + ".json", "utf8"))[0]
      : [392, 217, await readFile(path + ".label", "utf8")];
    const point = await canvas.evaluate((c, [x, y]) => {
      const m = c.getContext("2d").getTransform();
      const box = c.getBoundingClientRect();
      return { x: box.x + m.e + x * m.a, y: box.y + m.f + y * m.d };
    }, [x, y]);
    const camera = () => canvas.evaluate(c => {
      const { a, e, f } = c.getContext("2d").getTransform();
      return [a, e, f];
    });
    const initial = await camera();
    await canvas.evaluate(c => c.addEventListener("pointerdown", e => {
      if (e.pointerType === "touch") c.dataset.cardTouch = e.pointerId;
    }));
    const surface = await canvas.elementHandle();
    const released = () => surface.evaluate(c => !!c.dataset.cardTouch && !c.hasPointerCapture(+c.dataset.cardTouch));
    if (engine === "chromium") {
      const session = await tab.context().newCDPSession(tab);
      for (const reason of ["cancel", "escape", "blur", "switch"]) {
        await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point] });
        assert.equal(await released(), false);
        if (reason === "escape") await tab.keyboard.press("Escape");
        if (reason === "blur") await tab.evaluate(() => window.dispatchEvent(new Event("blur")));
        if (reason === "switch") {
          await tab.getByTestId("home").evaluate(button => button.click());
          await tab.getByTestId("file-search").waitFor();
          assert(await released(), "switch before lift");
        }
        await session.send("Input.dispatchTouchEvent", {
          type: reason === "cancel" ? "touchCancel" : "touchEnd", touchPoints: [],
        });
        if (reason === "switch") await tab.getByTestId(/^tab-/).click();
        await board.waitFor();
        if (reason === "switch") {
          // The shell expands from the Home layout over several frames.
          await tab.waitForFunction(([c, [scale, left, top]]) => {
            const m = c.getContext("2d").getTransform();
            return m.a === scale && m.e === left && m.f === top;
          }, [surface, initial], { timeout: 3000 });
        }
        assert.deepEqual(await camera(), initial, reason);
        assert(await released(), reason);
        assert.equal(await board.getAttribute("data-selection"), "", reason);
      }
    }
    await tab.touchscreen.tap(point.x, point.y);
    await board.waitFor();
    assert(await released());
    assert.deepEqual(await camera(), initial);
    assert.equal(await board.getAttribute("data-selection"), label, engine);
    assert.equal(await board.getAttribute("data-undo"), "");
  } finally {
    await tab.close();
  }
}

async function reflectedSection(browser, engine) {
  for (const flags of ["00", "01", "10", "11"]) {
    const tab = await browser.newPage({ locale: "en", viewport: { width: 1280, height: 900 } });
    tab.setDefaultTimeout(7000);
    try {
      await tab.route("**/*", localOnly);
      tab.on("pageerror", error => errors.push(error.message));
      await tab.goto(origin);
      await tab.getByTestId("welcome-skip").click();
      const pending = tab.waitForEvent("filechooser");
      await tab.getByTestId("home-open").click();
      const path = capture + "/geometry.fig.reflect-" + flags;
      await (await pending).setFiles(path + ".fig");
      const canvas = tab.locator("canvas[tabindex]:visible");
      const board = tab.locator('[data-revision="0"][data-dirty="false"][aria-busy="false"]');
      await board.waitFor();
      const points = JSON.parse(await readFile(path + ".json", "utf8"));
      const labels = JSON.parse(await readFile(path + ".labels", "utf8"));
      await observeDimensions(canvas);
      for (const [x, y, id] of points) {
        const position = await canvas.evaluate((c, [x, y]) => {
          const m = c.getContext("2d").getTransform();
          return { x: m.e + x * m.a, y: m.f + y * m.d };
        }, [x, y]);
        await canvas.click({ position });
        await board.waitFor();
        assert.equal(await board.getAttribute("data-selection"), id, engine + " reflected " + flags);
        if (x === points[0][0] && y === points[0][1]) {
          const [zoom, left, top] = await canvas.evaluate(c => {
            const m = c.getContext("2d").getTransform();
            return [m.a, m.e, m.f];
          });
          for (const [index, label] of labels.entries()) {
            if (index) {
              await canvas.press("Shift+Enter");
              await board.waitFor();
              assert.equal(await tab.locator("#name").textContent(), "Nested frame");
            }
            await checkDimensions(canvas, index ? "220 × 120" : "70 × 30",
              left + label.x * zoom, top + label.y * zoom, label.rotation * Math.PI / 180);
            await tab.screenshot({ path: capture + "/" + engine + "-reflect-" + flags + "-" + index + ".png" });
          }
        }
        await canvas.press("Escape");
        await board.waitFor();
        assert.equal(await board.getAttribute("data-selection"), "");
      }
      if (flags === "11") {
        // The rotated section spans (89.46,50.74)–(690.54,579.26).
        // Ink starts at x=440.01 inside the frame. Leave room for
        // client coordinate rounding on each side of both boundaries.
        const box = await canvas.boundingBox();
        const [zoom, left, top] = await canvas.evaluate(c => {
          const m = c.getContext("2d").getTransform();
          return [m.a, m.e, m.f];
        });
        const move = (x, y) => tab.mouse.move(box.x + left + zoom * x, box.y + top + zoom * y);
        const section = await board.getAttribute("data-children");
        assert(section && !section.includes(","));
        for (const [x, y, right, bottom, expected] of [
          [80, 42, 684, 587, ""], [80, 42, 698, 587, section],
          [429, 225, 436, 240, ""], [429, 225, 444, 240, points[0][2]],
        ]) {
          await move(x, y);
          await tab.mouse.down();
          await move(right, bottom);
          if (expected === points[0][2])
            await tab.screenshot({ path: capture + "/" + engine + "-reflect-box.png" });
          await tab.mouse.up();
          await board.waitFor();
          assert.equal(await board.getAttribute("data-selection"), expected, engine + " reflected box " + right);
          assert.equal(await board.getAttribute("data-undo"), "");
        }
      }
    } finally {
      await tab.close();
    }
  }
}

async function nestedBoard(browser, engine) {
  const tab = await browser.newPage({ locale: "en", viewport: { width: 1200, height: 800 } });
  tab.setDefaultTimeout(8000);
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", error => errors.push(error.message));
    await tab.goto(origin);
    await tab.getByTestId("welcome-skip").click();
    const pending = tab.waitForEvent("filechooser");
    await tab.getByTestId("home-open").click();
    await (await pending).setFiles(capture + "/geometry.fig.nested-board.fig");
    const canvas = tab.locator("canvas[tabindex]:visible");
    const board = tab.locator('[data-revision="0"][data-dirty="false"][aria-busy="false"]');
    await board.waitFor();
    const position = await canvas.evaluate(c => {
      const m = c.getContext("2d").getTransform();
      return { x: m.e + 200 * m.a, y: m.f + 200 * m.d };
    });
    const check = async name => {
      await board.waitFor();
      if (name) assert.equal(await tab.locator("#name").textContent(), name, engine + " depth " + name);
      else assert.equal(await board.getAttribute("data-selection"), "");
    };
    // Change modifiers without moving the pointer. The arrow stays at
    // the same screen point while the hovered layer changes depth.
    const edges = () => canvas.evaluate(c => {
      const ctx = c.getContext("2d"), m = ctx.getTransform();
      return [120, 180].map(x =>
        Array.from(ctx.getImageData(m.e + x * m.a - 2, m.f + 200 * m.d, 5, 5).data));
    });
    const [plainGrid, plainLabel] = await edges();
    await canvas.hover({ position });
    const [grid, label] = await edges();
    assert.notDeepEqual(grid, plainGrid, engine + " grid hover");
    assert.deepEqual(label, plainLabel);
    await tab.keyboard.down("Meta");
    const [deepGrid, deepLabel] = await edges();
    assert.deepEqual(deepGrid, plainGrid);
    assert.notDeepEqual(deepLabel, plainLabel, engine + " label hover");
    await tab.screenshot({ path: capture + "/" + engine + "-depth-hover.png" });
    await tab.keyboard.up("Meta");
    assert.deepEqual(await edges(), [grid, plainLabel], engine + " release Command");
    await canvas.click({ position });
    await check("Grid");
    const stationary = async (reason, selected = "Grid") => {
      const before = (await edges())[1];
      await tab.keyboard.down("Meta");
      assert.notDeepEqual((await edges())[1], before, engine + " Command after " + reason);
      await tab.keyboard.up("Meta");
      assert.deepEqual((await edges())[1], before);
      await check(selected);
    };
    await stationary("click");
    const zoomAtPointer = async deltaY => {
      await canvas.evaluate((c, { position, deltaY }) => {
        const box = c.getBoundingClientRect();
        c.dispatchEvent(new WheelEvent("wheel", { clientX: box.x + position.x, clientY: box.y + position.y,
          ctrlKey: true, deltaY, bubbles: true, cancelable: true }));
      }, { position, deltaY });
      await tab.waitForFunction(([c, level]) => Math.abs(c.getContext("2d").getTransform().a - level) < 0.001,
        [await canvas.elementHandle(), deltaY < 0 ? 2 : 1]);
      await board.waitFor();
    };
    await zoomAtPointer(-50);
    await stationary("zoom");
    await zoomAtPointer(50);
    await canvas.evaluate((c, position) => {
      const box = c.getBoundingClientRect();
      for (const type of ["start", "change", "end"]) {
        const event = Object.assign(new Event("gesture" + type, { cancelable: true }), {
          clientX: box.x + position.x, clientY: box.y + position.y, scale: Math.exp(0.5),
        });
        if (c.dispatchEvent(event)) throw Error("Unhandled gesture " + type);
      }
    }, position);
    await tab.waitForFunction(c => Math.abs(c.getContext("2d").getTransform().a - 2) < 0.001,
      await canvas.elementHandle());
    await board.waitFor();
    await stationary("gesture");
    await zoomAtPointer(50);
    const rect = await canvas.boundingBox();
    await tab.mouse.move(rect.x + position.x, rect.y + position.y);
    await tab.mouse.down();
    await check("Grid");
    await tab.mouse.move(rect.x + position.x + 1, rect.y + position.y);
    await tab.mouse.up();
    await stationary("one pixel drift");
    await tab.mouse.move(rect.x + position.x, rect.y + position.y);
    await tab.mouse.down();
    await check("Grid");
    await tab.mouse.move(rect.x + position.x + 90, rect.y + position.y);
    await tab.mouse.up();
    const resting = (await edges())[1];
    await tab.keyboard.down("Meta");
    assert.deepEqual((await edges())[1], resting, engine + " stale press point");
    await tab.keyboard.up("Meta");
    await check("Grid");
    await canvas.press("Escape");
    await check("");
    await tab.evaluate(() => {
      const post = Worker.prototype.postMessage;
      Worker.prototype.postMessage = function (message, ...args) {
        if (message.intent?.kind !== "select") return post.call(this, message, ...args);
        Worker.prototype.postMessage = post;
        window.releaseFirst = () => post.call(this, message, ...args);
      };
    });
    await canvas.dblclick({ position });
    await tab.evaluate(() => window.releaseFirst());
    await check("Cell");
    await stationary("queued drill", "Cell");
    await canvas.press("Escape");
    await check("");
    for (const layer of ["Grid", "Grid", "Cell", "Label"]) {
      if (layer === "Grid") await canvas.click({ position });
      else await canvas.dblclick({ position });
      await check(layer);
      await tab.screenshot({ path: capture + "/" + engine + "-depth-" + layer + ".png" });
    }
    for (const layer of ["Cell", "Grid"]) {
      await canvas.press("Shift+Enter");
      await check(layer);
    }
    await canvas.dblclick({ position });
    await check("Cell");
    await canvas.press("Escape");
    await check("");
    await canvas.click({ position });
    await check("Grid");
    await canvas.press("Escape");
    await check("");
    await canvas.click({ position, clickCount: 3 });
    await check("Label");
    await canvas.press("Escape");
    await check("");
    await canvas.click({ position, modifiers: ["Meta"] });
    await check("Label");
    const padding = await canvas.evaluate(c => {
      const m = c.getContext("2d").getTransform();
      return { x: m.e + 110 * m.a, y: m.f + 270 * m.d };
    });
    for (const modifier of ["Meta", "Control"]) {
      await canvas.click({ position: padding });
      await check("");
      await canvas.click({ position: padding, modifiers: [modifier] });
      await check("Board");
    }
  } finally {
    await tab.close();
  }
}

async function roundCard(browser, engine) {
  const tab = await browser.newPage({ locale: "en", viewport: { width: 1200, height: 800 } });
  tab.setDefaultTimeout(8000);
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", error => errors.push(error.message));
    await tab.goto(origin);
    await tab.getByTestId("welcome-skip").click();
    const pending = tab.waitForEvent("filechooser");
    await tab.getByTestId("home-open").click();
    await (await pending).setFiles(capture + "/geometry.fig.round-card.fig");
    const canvas = tab.locator("canvas[tabindex]:visible");
    const board = tab.locator('[data-revision="0"][data-dirty="false"][aria-busy="false"]');
    await board.waitFor();
    const [auto] = (await board.getAttribute("data-children")).split(",");
    const at = (x, y) => canvas.evaluate((c, [x, y]) => {
      const m = c.getContext("2d").getTransform();
      return { x: m.e + x * m.a, y: m.f + y * m.d };
    }, [x, y]);
    const sample = d => canvas.evaluate((c, d) => {
      const ctx = c.getContext("2d"), m = ctx.getTransform();
      return Array.from(ctx.getImageData(m.e + d * m.a - 2, m.f + d * m.d - 2, 5, 5).data);
    }, d);
    const corner = await sample(100), arc = await sample(107);
    const position = await at(101, 101);
    await canvas.hover({ position });
    assert.deepEqual(await sample(100), corner, engine + " no square corner");
    assert.notDeepEqual(await sample(107), arc, engine + " radius 24 arc");
    await tab.screenshot({ path: capture + "/" + engine + "-round-card.png" });
    await canvas.click({ position });
    await board.waitFor();
    assert.equal(await board.getAttribute("data-selection"), auto, engine + " frame hit stays rectangular");
  } finally {
    await tab.close();
  }
}

async function clickCards(browser, engine) {
  const tab = await browser.newPage({ locale: "en", viewport: { width: 1200, height: 800 } });
  tab.setDefaultTimeout(8000);
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", error => errors.push(error.message));
    await tab.goto(origin);
    await tab.getByTestId("welcome-skip").click();
    const pending = tab.waitForEvent("filechooser");
    await tab.getByTestId("home-open").click();
    await (await pending).setFiles(capture + "/geometry.fig.click-cards.fig");
    const canvas = tab.locator("canvas[tabindex]:visible");
    const board = tab.locator('[data-revision="0"][data-dirty="false"][aria-busy="false"]');
    await board.waitFor();
    const [auto, plain] = (await board.getAttribute("data-children")).split(",");
    const at = (x, y) => canvas.evaluate((c, [x, y]) => {
      const m = c.getContext("2d").getTransform();
      return { x: m.e + x * m.a, y: m.f + y * m.d };
    }, [x, y]);
    const edge = (x = 100) => canvas.evaluate((c, x) => {
      const ctx = c.getContext("2d"), m = ctx.getTransform();
      return Array.from(ctx.getImageData(m.e + x * m.a - 2, m.f + 300 * m.d, 5, 5).data);
    }, x);
    const before = await edge();
    const position = await at(200, 300);
    await canvas.hover({ position });
    assert.notDeepEqual(await edge(), before, engine + " card gap hover");
    await tab.screenshot({ path: capture + "/" + engine + "-card-hover.png" });
    await canvas.hover({ position: await at(350, 300) });
    assert.deepEqual(await edge(), before, engine + " card hover exit");
    await canvas.click({ position });
    await board.waitFor();
    assert.equal(await board.getAttribute("data-selection"), auto);
    await canvas.click({ position: await at(200, 208) });
    await board.waitFor();
    assert.equal(await tab.locator("#name").textContent(), "Auto card button");
    await canvas.click({ position: await at(500, 208) });
    await board.waitFor();
    assert.equal(await tab.locator("#name").textContent(), "Plain card button");
    await canvas.press("Shift+Enter");
    await board.waitFor();
    assert.equal(await board.getAttribute("data-selection"), plain);
    const gap = await at(500, 300);
    await canvas.click({ position: gap });
    await board.waitFor();
    assert.equal(await board.getAttribute("data-selection"), "");
    await canvas.hover({ position: await at(350, 300) });
    const clean = await edge(400);
    await canvas.hover({ position: gap });
    assert.deepEqual(await edge(400), clean, engine + " plain gap hover");
    const bounds = await canvas.boundingBox(), end = await at(560, 340);
    await tab.mouse.down();
    await tab.mouse.move(bounds.x + end.x, bounds.y + end.y, { steps: 4 });
    await tab.mouse.up();
    await board.waitFor();
    assert.equal(await board.getAttribute("data-selection"), "");
    await tab.screenshot({ path: capture + "/" + engine + "-plain-gap.png" });
    for (const modifier of ["Meta", "Control"]) {
      await canvas.click({ position: gap, modifiers: [modifier] });
      await board.waitFor();
      assert.equal(await board.getAttribute("data-selection"), plain, engine + " " + modifier + " plain gap");
      await canvas.click({ position: gap });
      await board.waitFor();
      assert.equal(await board.getAttribute("data-selection"), "");
    }
  } finally {
    await tab.close();
  }
}

async function stackedCards(browser, engine) {
  const tab = await browser.newPage({ locale: "en", viewport: { width: 1200, height: 800 } });
  tab.setDefaultTimeout(8000);
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", error => errors.push(error.message));
    await tab.goto(origin);
    await tab.getByTestId("welcome-skip").click();
    const pending = tab.waitForEvent("filechooser");
    await tab.getByTestId("home-open").click();
    await (await pending).setFiles(capture + "/geometry.fig.stacked.fig");
    const canvas = tab.locator("canvas[tabindex]:visible");
    const board = tab.locator('[data-revision="0"][data-dirty="false"][aria-busy="false"]');
    await board.waitFor();
    const points = JSON.parse(await readFile(capture + "/geometry.fig.stacked.json", "utf8"));
    for (const [x, y, name] of points) {
      const position = await canvas.evaluate((c, [x, y]) => {
        const m = c.getContext("2d").getTransform();
        return { x: m.e + x * m.a, y: m.f + y * m.d };
      }, [x, y]);
      await canvas.click({ position });
      await board.waitFor();
      assert.equal(await tab.locator("#name").textContent(), name || "No selection", engine + " stack " + x);
    }
    await canvas.press("Enter");
    await board.waitFor();
    assert.equal((await board.getAttribute("data-selection")).split(",").length, 2);
    await canvas.press("Shift+Enter");
    await board.waitFor();
    assert.equal(await tab.locator("#name").textContent(), "Clipped");
    await tab.screenshot({ path: capture + "/" + engine + "-stacked.png" });
  } finally {
    await tab.close();
  }
}

async function hugCard(browser, engine) {
  const tab = await browser.newPage({ locale: "en", viewport: { width: 1200, height: 800 } });
  tab.setDefaultTimeout(8000);
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", error => errors.push(error.message));
    await tab.goto(origin);
    await tab.getByTestId("welcome-skip").click();
    const pending = tab.waitForEvent("filechooser");
    await tab.getByTestId("home-open").click();
    await (await pending).setFiles(capture + "/geometry.fig.hug.fig");
    const canvas = tab.locator("canvas[tabindex]:visible");
    const board = tab.locator('[data-revision="0"][data-dirty="false"][aria-busy="false"]');
    await board.waitFor();
    const { x, y, width, height } = await canvas.boundingBox();
    const left = x + Math.round((width - 224) / 2), top = y + Math.round((height - 124) / 2);
    for (const [dx, name] of [[175, "Wide"], [220, "Hug"]]) {
      await tab.mouse.click(left + dx, top + 80);
      await board.waitFor();
      assert.equal(await tab.locator("#name").textContent(), name, engine + " hug " + dx);
      await tab.screenshot({ path: capture + "/" + engine + "-hug-" + name + ".png" });
    }
  } finally {
    await tab.close();
  }
}

async function frameBox(browser, engine) {
  for (const kind of ["empty", "parent"]) {
    const tab = await browser.newPage({ locale: "en", viewport: { width: 1200, height: 800 } });
    const byId = id => tab.getByTestId(id);
    const canvas = tab.locator("canvas[tabindex]:visible");
    tab.setDefaultTimeout(6000);
    try {
      await tab.route("**/*", localOnly);
      tab.on("pageerror", error => errors.push(error.message));
      await tab.goto(origin);
      await byId("welcome-skip").click();
      const pending = tab.waitForEvent("filechooser");
      await byId("home-open").click();
      await (await pending).setFiles(capture + "/geometry.fig." + kind + ".fig");
      await canvas.waitFor();
      const board = tab.locator('[data-revision="0"][aria-busy="false"]');
      await board.waitFor();
      const [frame, locked] = (await board.getAttribute("data-children")).split(",");
      assert(frame && locked);
      const { x, y, width, height } = await canvas.boundingBox();
      const left = x + Math.round((width - 300) / 2), top = y + Math.round((height - 160) / 2);
      for (const full of [false, true]) {
        await tab.mouse.move(left - 12, top - 12);
        await tab.mouse.down();
        await tab.mouse.move(left + (full ? 312 : 100), top + (full ? 172 : 80));
        await tab.mouse.up();
        await board.waitFor();
        assert.equal(await board.getAttribute("data-selection"), full || kind === "empty" ? frame : "",
          engine + " " + kind + " full " + full);
      }
    } finally {
      await tab.close();
    }
  }
}

async function shiftPick(browser, engine) {
  const tab = await browser.newPage({ locale: "en", viewport: { width: 1200, height: 800 } });
  const byId = id => tab.getByTestId(id);
  const canvas = tab.locator("canvas[tabindex]:visible");
  tab.setDefaultTimeout(6000);
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", error => errors.push(error.message));
    await tab.goto(origin);
    await byId("welcome-skip").click();
    await byId("home-new-design").click();
    await canvas.waitFor();
    await byId("insert").click();
    const board = tab.locator("[data-revision]");
    await tab.locator('[data-revision="1"][aria-busy="false"]').waitFor();
    const id = await board.getAttribute("data-selection");
    const idle = () => tab.locator('[aria-busy="false"][data-revision]').waitFor();
    await byId("insert").click();
    await tab.locator('[data-revision="2"][aria-busy="false"]').waitFor();
    const both = await board.getAttribute("data-children");
    const second = await board.getAttribute("data-selection");
    const field = tab.getByRole("spinbutton").first();
    await field.fill("180");
    await field.press("Enter");
    await tab.locator('[data-revision="3"][aria-busy="false"]').waitFor();
    const { x, y } = await canvas.boundingBox();
    const pick = async (offset, expected) => {
      await canvas.click({ position: { x: offset, y: 80 }, modifiers: ["Shift"] });
      await idle();
      assert.equal(await board.getAttribute("data-selection"), expected, engine + " shift toggle");
      assert.equal(await board.getAttribute("data-revision"), "3");
    };
    await pick(80, [second, id].join(","));
    assert(await field.isDisabled());
    await tab.keyboard.down("Shift");
    await tab.mouse.move(x + 80, y + 80);
    await tab.mouse.down();
    await tab.keyboard.press("Escape");
    await tab.mouse.up();
    await tab.keyboard.up("Shift");
    assert.equal(await board.getAttribute("data-selection"), [second, id].join(","));
    await pick(240, id);
    assert.equal(await field.inputValue(), "16");
    await pick(80, "");
    await pick(80, id);
    await pick(240, both);
    await pick(240, id);
    await tab.keyboard.down("Shift");
    await tab.mouse.move(x + 80, y + 80);
    await tab.mouse.down();
    await tab.mouse.move(x + 110, y + 90);
    await tab.mouse.up();
    await tab.keyboard.up("Shift");
    await idle();
    assert.equal(await board.getAttribute("data-selection"), id);
    assert.equal(await field.inputValue(), "46");
    assert.equal(await tab.getByRole("spinbutton").nth(1).inputValue(), "20");
    await byId("view-menu").click();
    await byId("split-right").click();
    await canvas.nth(1).waitFor();
    const inactive = tab.locator("section:not(.current) canvas[tabindex]:visible");
    const active = tab.locator("section.current > canvas");
    const add = async expected => {
      await inactive.click({ position: { x: 240, y: 80 }, modifiers: ["Shift"] });
      await idle();
      assert.equal(await board.getAttribute("data-selection"), expected);
      assert(await active.evaluate(c => c.matches(":focus")));
    };
    await add(both);
    await add(second);
    await inactive.click({ position: { x: 100, y: 80 }, modifiers: ["Shift"] });
    await idle();
    assert.equal(await board.getAttribute("data-selection"), second);
    assert.equal(await board.getAttribute("data-revision"), "4");
  } finally {
    await tab.close();
  }
}

async function draftBox(browser, engine) {
  const tab = await browser.newPage({ locale: "en", viewport: { width: 1200, height: 800 } });
  const byId = id => tab.getByTestId(id);
  const canvas = tab.locator("canvas[tabindex]:visible");
  tab.setDefaultTimeout(6000);
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", error => errors.push(error.message));
    await tab.goto(origin);
    await byId("welcome-skip").click();
    await byId("home-new-design").click();
    await canvas.waitFor();
    await byId("insert").click();
    const board = tab.locator("[data-revision]");
    await tab.locator('[data-revision="1"][aria-busy="false"]').waitFor();
    const id = await board.getAttribute("data-selection");
    const idle = () => tab.locator('[aria-busy="false"][data-revision]').waitFor();
    await byId("insert").click();
    await tab.locator('[data-revision="2"][aria-busy="false"]').waitFor();
    const second = await board.getAttribute("data-selection");
    const field = tab.getByRole("spinbutton").first();
    const { x, y } = await canvas.boundingBox();
    for (const mode of ["late", "cancel", "early"]) {
      const value = mode === "late" ? "180" : mode === "cancel" ? "200" : "220";
      await field.fill(value);
      await tab.evaluate(() => {
        const post = Worker.prototype.postMessage;
        Worker.prototype.postMessage = function (message, ...args) {
          if (message.intent?.kind !== "move") return post.call(this, message, ...args);
          Worker.prototype.postMessage = post;
          window.finishEdit = () => post.call(this, message, ...args);
        };
      });
      await tab.mouse.move(x + 10, y + 10);
      await tab.mouse.down();
      if (mode === "late") {
        await tab.evaluate(() => window.finishEdit());
        await idle();
      }
      await tab.mouse.move(x + 100, y + 100);
      if (mode === "cancel") await tab.keyboard.press("Escape");
      await tab.mouse.up();
      if (mode !== "late") await tab.evaluate(() => window.finishEdit());
      await idle();
      assert.equal(await board.getAttribute("data-selection"), mode === "cancel" ? second : id, engine + " " + mode);
      if (mode !== "cancel") {
        await tab.locator(".layers button").last().click();
        await idle();
      }
      assert.equal(await field.inputValue(), value);
    }
    assert.equal(await board.getAttribute("data-revision"), "5");
  } finally {
    await tab.close();
  }
}

async function groupDrag(browser, engine) {
  const tab = await browser.newPage({ locale: "en", viewport: { width: 1200, height: 800 } });
  const byId = id => tab.getByTestId(id);
  const canvas = tab.locator("canvas[tabindex]:visible");
  tab.setDefaultTimeout(6000);
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", error => errors.push(error.message));
    await tab.goto(origin);
    await byId("welcome-skip").click();
    await byId("home-new-design").click();
    await canvas.waitFor();
    await byId("insert").click();
    const board = tab.locator("[data-revision]");
    await tab.locator('[data-revision="1"][aria-busy="false"]').waitFor();
    const id = await board.getAttribute("data-selection");
    const idle = () => tab.locator('[aria-busy="false"][data-revision]').waitFor();
    await byId("insert").click();
    await tab.locator('[data-revision="2"][aria-busy="false"]').waitFor();
    const second = await board.getAttribute("data-selection");
    const field = tab.getByRole("spinbutton").first();
    await field.fill("180");
    await field.press("Enter");
    await tab.locator('[data-revision="3"][aria-busy="false"]').waitFor();
    const { x, y } = await canvas.boundingBox();
    const pixels = () => canvas.evaluate(c => c.toDataURL());
    await canvas.evaluate(c => {
      const ctx = c.getContext("2d"), draw = ctx.fillText;
      ctx.fillText = function (text, x, y) {
        if (text.includes(" × ")) {
          const point = this.getTransform().transformPoint({ x, y });
          c.sizeLabel = [text, point.x, point.y];
        }
        return draw.call(this, text, x, y);
      };
    });
    const checkSize = async (dx, dy) => {
      // (16,20) to (260,80), with a 6 px gap and a 13 px baseline.
      assert.deepEqual(await canvas.evaluate(c => c.sizeLabel), ["244 × 60", 32 + 138 + dx, 40 + 80 + 19 + dy]);
    };
    await canvas.click({ position: { x: 80, y: 80 }, modifiers: ["Shift"] });
    await idle();
    const selected = [second, id].join(",");
    assert.equal(await board.getAttribute("data-selection"), selected);
    await canvas.dblclick({ position: { x: 240, y: 80 } });
    await idle();
    assert.equal(await board.getAttribute("data-selection"), second, engine + " isolate on double click");
    assert.equal(await field.inputValue(), "180");
    await canvas.click({ position: { x: 80, y: 80 }, modifiers: ["Shift"] });
    await idle();
    assert.equal(await board.getAttribute("data-selection"), selected);
    await checkSize(0, 0);
    await tab.screenshot({ path: capture + "/" + engine + "-group-size.png" });
    const before = await pixels();
    const drag = async cancel => {
      await tab.mouse.move(x + 80, y + 80);
      await tab.mouse.down();
      await tab.mouse.move(x + 140, y + 120);
      await checkSize(60, 40);
      if (cancel) await tab.keyboard.press("Escape");
      await tab.mouse.up();
      await idle();
      assert.equal(await board.getAttribute("data-selection"), selected, engine + " group");
    };
    await drag(true);
    await checkSize(0, 0);
    assert(await pixels() === before);
    await drag(false);
    await checkSize(60, 40);
    assert.equal(await board.getAttribute("data-revision"), "4");
    assert.equal(await board.getAttribute("data-undo"), "Move layers");
    const moved = await pixels();
    assert(before !== moved);
    await tab.keyboard.press("Control+z");
    await idle();
    assert(await pixels() === before, engine + " undo both");
    await tab.keyboard.press("Control+Shift+z");
    await idle();
    assert(await pixels() === moved, engine + " redo both");
    for (const [i, value] of [[0, "76"], [1, "240"]]) {
      await tab.locator(".layers button").nth(i).click();
      await idle();
      assert.equal(await field.inputValue(), value);
      assert.equal(await tab.getByRole("spinbutton").nth(1).inputValue(), "60");
    }
    // Add on the same press as the drag and release ahead of selection.
    await tab.evaluate(() => {
      const post = Worker.prototype.postMessage;
      Worker.prototype.postMessage = function (message, ...args) {
        if (message.intent?.kind !== "select") return post.call(this, message, ...args);
        Worker.prototype.postMessage = post;
        window.selectPair = () => post.call(this, message, ...args);
      };
    });
    await tab.keyboard.down("Shift");
    await tab.mouse.move(x + 140, y + 120);
    await tab.mouse.down();
    await tab.mouse.move(x + 160, y + 115);
    await tab.mouse.up();
    await tab.keyboard.up("Shift");
    await tab.evaluate(() => window.selectPair());
    await idle();
    assert.equal(await board.getAttribute("data-selection"), selected);
    assert.equal(await board.getAttribute("data-revision"), "7");
    for (const [i, value] of [[0, "96"], [1, "260"]]) {
      await tab.locator(".layers button").nth(i).click();
      await idle();
      assert.equal(await field.inputValue(), value);
      assert.equal(await tab.getByRole("spinbutton").nth(1).inputValue(), "60");
    }
  } finally {
    await tab.close();
  }
}

async function lowZoomMarquee(browser, engine) {
  const tab = await browser.newPage({ locale: "en", deviceScaleFactor: 2, viewport: { width: 1400, height: 900 } });
  tab.setDefaultTimeout(12000);
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", error => errors.push(error.message));
    await tab.goto(origin);
    await tab.getByTestId("welcome-skip").click();
    const pending = tab.waitForEvent("filechooser");
    await tab.getByTestId("home-open").click();
    await (await pending).setFiles(capture + "/geometry.fig.low-zoom.fig");
    const board = tab.locator('[data-revision="0"][data-dirty="false"][aria-busy="false"]');
    await board.waitFor();
    const canvas = tab.locator("canvas[tabindex]:visible");
    const box = await canvas.boundingBox();
    await canvas.evaluate(el => {
      const b = el.getBoundingClientRect();
      const zoom = el.getContext("2d").getTransform().a / devicePixelRatio;
      for (let i = 0; i < 10; ++i)
        el.dispatchEvent(new WheelEvent("wheel", { bubbles: true, cancelable: true,
          clientX: b.left + 32, clientY: b.top + 40, ctrlKey: true, deltaY: 5 * Math.log2(zoom / 0.05) }));
    });
    await tab.waitForFunction(() => {
      const c = document.querySelector("[data-revision]").shadowRoot.querySelector("canvas[tabindex]");
      return Math.abs(c.getContext("2d").getTransform().a / devicePixelRatio - 0.05) < 0.00001;
    });
    await board.waitFor();
    await tab.mouse.move(box.x + 60, box.y + 60);
    await tab.mouse.down();
    await tab.mouse.move(box.x + 450, box.y + 350, { steps: 10 });
    // The pinned DPR 2 snapshot has two blue pixels along each edge.
    // Sample away from the selected object, rulers and handles.
    const edges = await canvas.evaluate(c => {
      const ctx = c.getContext("2d");
      const m = ctx.getTransform();
      const left = Math.round(m.e + 2000 * m.a);
      const middle = Math.round(m.f + 3000 * m.d);
      return [[100, 150, 40, 1], [150, 100, 1, 40], [left - 5, middle, 10, 1]].map(rect => {
        const bytes = ctx.getImageData(...rect).data;
        const blue = [];
        for (let i = 0; i < bytes.length; i += 4)
          if ((bytes[i + 2] - bytes[i]) * bytes[i + 3] / 255 > 80) blue.push(i / 4);
        return blue;
      });
    });
    assert.deepEqual(edges.slice(0, 2), [[19, 20], [19, 20]], engine + " marquee at 5%");
    assert(edges[2].length > 0, engine + " missing live selection outline");
    await tab.screenshot({ path: capture + "/" + engine + "-low-marquee.png" });
    await tab.mouse.up();
    await board.waitFor();
    assert.equal(await tab.locator(".inspector #name").innerText(), "Large");
    assert.equal(await board.getAttribute("data-selection"), await board.getAttribute("data-children"));
  } finally {
    await tab.close();
  }
}

async function selectBox(browser, engine) {
  const tab = await browser.newPage({ locale: "en", viewport: { width: 1200, height: 800 } });
  const byId = id => tab.getByTestId(id);
  const canvas = tab.locator("canvas[tabindex]:visible");
  tab.setDefaultTimeout(6000);
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", error => errors.push(error.message));
    await tab.goto(origin);
    await byId("welcome-skip").click();
    await byId("home-new-design").click();
    await canvas.waitFor();
    await byId("insert").click();
    const board = tab.locator("[data-revision]");
    await tab.locator('[data-revision="1"][aria-busy="false"]').waitFor();
    const id = await board.getAttribute("data-selection");
    const idle = () => tab.locator('[aria-busy="false"][data-revision]').waitFor();
    await byId("insert").click();
    await tab.locator('[data-revision="2"][aria-busy="false"]').waitFor();
    const both = await board.getAttribute("data-children");
    const second = await board.getAttribute("data-selection");
    const field = tab.getByRole("spinbutton").first();
    await field.fill("180");
    await field.press("Enter");
    await tab.locator('[data-revision="3"][aria-busy="false"]').waitFor();
    const { x, y } = await canvas.boundingBox();
    const pixels = () => canvas.evaluate(c => c.toDataURL());
    const initial = await pixels();
    const box = async (left, top, right, bottom, expected, cancel = false) => {
      await tab.mouse.move(x + left, y + top);
      await tab.mouse.down();
      await tab.mouse.move(x + right, y + bottom, { steps: 4 });
      if (cancel) {
        assert(await pixels() !== initial, engine + " selection box preview");
        await tab.keyboard.press("Escape");
      }
      await tab.mouse.up();
      await idle();
      assert.equal(await board.getAttribute("data-selection"), expected, engine + " box");
      assert.equal(await board.getAttribute("data-revision"), "3");
      assert.equal(await board.getAttribute("data-undo"), "Move");
    };
    await box(330, 170, 60, 90, second, true);
    assert(await pixels() === initial, engine + " cancelled box");
    await box(330, 170, 60, 90, both);
    assert(await field.isDisabled());
    await box(24, 24, 48, 100, "");
    await box(24, 24, 49, 100, id);
    assert.equal(await field.inputValue(), "16");
  } finally {
    await tab.close();
  }
}

async function splitBox(browser, engine, touch = false) {
  if (!touch && engine === "chromium") await splitBox(browser, engine, true);
  const tab = await browser.newPage({ hasTouch: touch, locale: "en", viewport: { width: 1200, height: 800 } });
  const byId = id => tab.getByTestId(id);
  const canvas = tab.locator("canvas[tabindex]:visible");
  tab.setDefaultTimeout(6000);
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", error => errors.push(error.message));
    await tab.goto(origin);
    await byId("welcome-skip").click();
    await byId("home-new-design").click();
    await canvas.waitFor();
    await byId("insert").click();
    const board = tab.locator("[data-revision]");
    await tab.locator('[data-revision="1"][aria-busy="false"]').waitFor();
    const id = await board.getAttribute("data-selection");
    const idle = () => tab.locator('[aria-busy="false"][data-revision]').waitFor();
    await canvas.click({ position: { x: 210, y: 210 } });
    await tab.locator('[aria-busy="false"][data-selection=""]').waitFor();
    await byId("view-menu").click();
    await byId("split-right").click();
    const right = canvas.nth(1);
    await right.waitFor();
    const inactive = tab.locator("section:not(.current) canvas[tabindex]:visible");
    const index = await canvas.first().evaluate(c => c.matches("section.current canvas")) ? 1 : 0;
    const dest = canvas.nth(index);
    await tab.locator('[aria-busy="false"][data-selection=""]').waitFor();
    const read = () => canvas.evaluateAll(nodes => nodes.map(c => c.toDataURL()));
    const initial = await read();
    const { x, y } = await inactive.boundingBox();
    const session = touch ? await tab.context().newCDPSession(tab) : null;
    const send = (type, touchPoints) => session.send("Input.dispatchTouchEvent", { type, touchPoints });
    for (const mode of touch ? ["cancel", "release"] : ["escape", "blur", "release"]) {
      if (touch) {
        await send("touchStart", [{ x: x + 160, y: y + 160, id: 1 }]);
        await send("touchMove", [{ x: x + 80, y: y + 80, id: 1 }]);
        await tab.waitForFunction(([el, before]) => el.toDataURL() !== before,
          [await dest.elementHandle(), initial[index]]);
        assert.equal(await board.getAttribute("data-selection"), "");
        assert(await dest.evaluate(c => !c.matches("section.current canvas")));
      } else {
        await tab.mouse.move(x + 160, y + 160);
        await tab.mouse.down();
        await tab.mouse.move(x + 80, y + 80, { steps: 3 });
      }
      const preview = await read();
      assert(preview[index] !== initial[index] && preview[1-index] === initial[1-index], engine + " preview");
      if (mode === "escape") await tab.keyboard.press("Escape");
      if (mode === "blur") await tab.evaluate(() => window.dispatchEvent(new Event("blur")));
      if (touch) await send(mode === "cancel" ? "touchCancel" : "touchEnd", []);
      else await tab.mouse.up();
      await idle();
      if (mode !== "release") {
        assert((await read()).every((value, i) => value === initial[i]), engine + " " + mode);
        assert.equal(await board.getAttribute("data-selection"), "");
        assert(await inactive.evaluate(el => !el.matches(":focus")));
      }
    }
    await dest.and(tab.locator("section.current canvas:focus")).waitFor();
    assert.equal(await board.getAttribute("data-selection"), id);
    assert.equal(await board.getAttribute("data-revision"), "1");
    const after = await read();
    assert(after[index] !== initial[index] && after[1-index] === initial[1-index], engine + " selected only in destination");
  } finally {
    await tab.close();
  }
}

async function splitMove(browser, engine) {
  const tab = await browser.newPage({ locale: "en", viewport: { width: 1200, height: 800 } });
  const byId = id => tab.getByTestId(id);
  const canvas = tab.locator("canvas[tabindex]:visible");
  tab.setDefaultTimeout(6000);
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", error => errors.push(error.message));
    await tab.goto(origin);
    await byId("welcome-skip").click();
    await byId("home-new-design").click();
    await canvas.waitFor();
    await byId("insert").click();
    const board = tab.locator("[data-revision]");
    await tab.locator('[data-revision="1"][aria-busy="false"]').waitFor();
    const id = await board.getAttribute("data-selection");
    const idle = () => tab.locator('[aria-busy="false"][data-revision]').waitFor();
    await byId("view-menu").click();
    await byId("split-right").click();
    const right = canvas.nth(1);
    await right.waitFor();
    for (const mode of ["reject", "undo", "early", "cancel", "repeat", "late"]) {
      const target = tab.locator("section:not(.current) canvas[tabindex]:visible");
      const { x, y } = await target.boundingBox();
      const index = await canvas.first().evaluate(c => c.matches("section.current canvas")) ? 1 : 0;
      const start = ["reject", "undo", "early"].includes(mode);
      await tab.mouse.move(x + (start ? 80 : 110), y + 80);
      await tab.evaluate(() => {
        const post = Worker.prototype.postMessage;
        Worker.prototype.postMessage = function (message, ...args) {
          if (message.op !== "focusPane") return post.call(this, message, ...args);
          Worker.prototype.postMessage = post;
          window.sendFocus = reject => post.call(this, reject ? { ...message, revision: -1 } : message, ...args);
        };
      });
      await tab.mouse.down({ clickCount: mode === "repeat" ? 2 : 1 });
      await tab.mouse.move(x + (start ? 110 : 140), y + 80);
      if (mode === "cancel") await tab.keyboard.press("Escape");
      if (mode === "late") {
        await tab.evaluate(() => window.sendFocus());
        await idle();
      }
      await tab.mouse.up({ clickCount: mode === "repeat" ? 2 : 1 });
      if (mode === "undo") {
        await tab.keyboard.press("Control+z");
        await tab.evaluate(() => {
          const post = Worker.prototype.postMessage;
          Worker.prototype.postMessage = function (message, ...args) {
            if (message.intent?.kind !== "undo") return post.call(this, message, ...args);
            Worker.prototype.postMessage = post;
            window.sendUndo = () => post.call(this, message, ...args);
          };
        });
      }
      if (mode !== "late") await tab.evaluate(reject => window.sendFocus(reject), mode === "reject");
      if (mode === "undo") {
        await tab.waitForFunction(() => !!window.sendUndo);
        await tab.keyboard.press("Control+Shift+z");
        await tab.evaluate(() => window.sendUndo());
        await idle();
        assert.equal(await tab.getByRole("spinbutton").first().inputValue(), "46");
        assert.equal(await board.getAttribute("data-revision"), "4", engine + " queued redo");
        await tab.keyboard.press("Control+z");
      }
      await idle();
      if (mode === "reject") {
        await canvas.nth(1-index).and(tab.locator("section.current canvas:focus")).waitFor();
        assert.equal(await board.getAttribute("data-revision"), "1");
        continue;
      }
      await canvas.nth(index).and(tab.locator("section.current canvas:focus")).waitFor();
      assert.equal(await board.getAttribute("data-selection"), id);
      assert.equal(await tab.getByRole("spinbutton").first().inputValue(), mode === "undo" ? "16" : mode === "late" ? "76" : "46", engine + " " + mode);
      assert.equal(await board.getAttribute("data-revision"), mode === "undo" ? "5" : mode === "late" ? "7" : "6");
    }
  } finally {
    await tab.close();
  }
}

async function firstMove(browser, engine) {
  const tab = await browser.newPage({ locale: "en", viewport: { width: 1200, height: 800 } });
  const byId = id => tab.getByTestId(id);
  const canvas = tab.locator("canvas[tabindex]:visible");
  tab.setDefaultTimeout(6000);
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", error => errors.push(error.message));
    await tab.goto(origin);
    await byId("welcome-skip").click();
    await byId("home-new-design").click();
    await canvas.waitFor();
    await byId("insert").click();
    const board = tab.locator("[data-revision]");
    await tab.locator('[data-revision="1"][aria-busy="false"]').waitFor();
    const { x, y } = await canvas.boundingBox();
    // Blank design at 100%, 32 × 40 margin, rectangle at (16, 20).
    const start = [x + 32 + 16 + 40, y + 40 + 20 + 30];
    const pixels = () => canvas.evaluate(c => c.toDataURL());
    const id = await board.getAttribute("data-selection");
    const idle = () => tab.locator('[aria-busy="false"][data-revision]').waitFor();
    for (const mode of ["switch", "cancel", "early", "late"]) {
      await canvas.click({ position: { x: 260, y: 200 } });
      await tab.locator('[data-selection=""][aria-busy="false"]').waitFor();
      await tab.mouse.move(...start);
      await tab.evaluate(() => {
        const post = Worker.prototype.postMessage;
        Worker.prototype.postMessage = function (message, ...args) {
          if (message.intent?.kind !== "select") return post.call(this, message, ...args);
          Worker.prototype.postMessage = post;
          window.sendSelection = () => post.call(this, message, ...args);
        };
      });
      await tab.mouse.down();
      const before = await pixels();
      await tab.mouse.move(start[0] + 40, start[1] + 12);
      assert(await pixels() !== before, engine + " preview before selection");
      if (mode === "switch") {
        await byId("home").evaluate(button => button.click());
        await tab.mouse.up();
        await tab.evaluate(() => window.sendSelection());
        await byId("file-search").waitFor();
        await byId(/^tab-/).click();
        await tab.locator("canvas:focus").waitFor();
        assert.equal(await board.getAttribute("data-revision"), "1");
        continue;
      }
      if (mode === "cancel") await tab.keyboard.press("Escape");
      if (mode === "late") {
        await tab.evaluate(() => window.sendSelection());
        await idle();
      }
      await tab.mouse.up();
      if (mode === "early") {
        await tab.evaluate(() => {
          const post = Worker.prototype.postMessage;
          Worker.prototype.postMessage = function (message, ...args) {
            if (message.intent?.kind !== "move") return post.call(this, message, ...args);
            Worker.prototype.postMessage = post;
            window.sendMove = () => post.call(this, message, ...args);
          };
        });
      }
      if (mode !== "late") await tab.evaluate(() => window.sendSelection());
      if (mode === "early") {
        await tab.waitForFunction(() => !!window.sendMove);
        const alpha = await canvas.evaluate(c => {
          const ratio = c.width / c.clientWidth;
          return c.getContext("2d").getImageData(55 * ratio, 90 * ratio, 1, 1).data[3];
        });
        assert.equal(alpha, 0, engine + " no snap back during move");
        await tab.evaluate(() => window.sendMove());
      }
      await idle();
      assert.equal(await board.getAttribute("data-selection"), id);
      assert.equal(await tab.getByRole("spinbutton").first().inputValue(), mode === "cancel" ? "16" : "56");
      if (mode === "cancel") assert.equal(await board.getAttribute("data-revision"), "1");
      if (mode === "early") {
        await tab.keyboard.press("Control+z");
        await idle();
        assert.equal(await tab.getByRole("spinbutton").first().inputValue(), "16");
      }
    }
    const fields = tab.getByRole("spinbutton");
    await fields.first().fill("66");
    await tab.mouse.move(start[0] + 40, start[1] + 12);
    await tab.mouse.down();
    await idle();
    await tab.mouse.move(start[0] + 80, start[1] + 24);
    await tab.mouse.up();
    await idle();
    assert.equal(await fields.first().inputValue(), "106");
    assert.equal(await fields.nth(1).inputValue(), "44");
    await fields.nth(1).fill("54");
    await tab.mouse.move(start[0] + 90, start[1] + 24);
    await tab.evaluate(() => {
      const post = Worker.prototype.postMessage;
      Worker.prototype.postMessage = function (message, ...args) {
        if (message.intent?.kind !== "move") return post.call(this, message, ...args);
        Worker.prototype.postMessage = post;
        window.sendDraft = () => post.call(this, message, ...args);
      };
    });
    await tab.mouse.down();
    await tab.mouse.move(start[0] + 95, start[1] + 30);
    await tab.mouse.up();
    await tab.evaluate(() => window.sendDraft());
    await idle();
    assert.equal(await fields.first().inputValue(), "111");
    assert.equal(await fields.nth(1).inputValue(), "60");
  } finally {
    await tab.close();
  }
}

async function axisMove(browser, engine) {
  const tab = await browser.newPage({ locale: "en", viewport: { width: 1200, height: 800 } });
  const byId = id => tab.getByTestId(id);
  const canvas = tab.locator("canvas[tabindex]:visible");
  tab.setDefaultTimeout(6000);
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", error => errors.push(error.message));
    await tab.goto(origin);
    await byId("welcome-skip").click();
    await byId("home-new-design").click();
    await canvas.waitFor();
    await byId("insert").click();
    const board = tab.locator("[data-revision]");
    await tab.locator('[data-revision="1"][aria-busy="false"]').waitFor();
    const { x, y } = await canvas.boundingBox();
    // Blank design at 100%, 32 × 40 margin, rectangle at (16, 20).
    const start = [x + 32 + 16 + 40, y + 40 + 20 + 30];
    const pixels = () => canvas.evaluate(c => c.toDataURL());
    const move = (dx, dy) => tab.mouse.move(start[0] + dx, start[1] + dy);
    await move(0, 0);
    await tab.mouse.down();
    await move(30, 0);
    const horizontal = await pixels();
    await move(0, 40);
    const vertical = await pixels();
    assert(horizontal !== vertical);
    await tab.keyboard.down("Shift");
    await move(30, -30);
    assert(await pixels() === horizontal, engine + " horizontal tie");
    await move(-10, 40);
    assert(await pixels() === vertical, engine + " vertical");
    await tab.keyboard.up("Shift");
    await move(-11, 40);
    assert(await pixels() !== vertical, engine + " unlock");
    await tab.keyboard.down("Shift");
    await move(30, 15);
    await tab.keyboard.up("Shift");
    await tab.mouse.up();
    await tab.locator('[data-revision="2"][aria-busy="false"]').waitFor();
    const fields = tab.getByRole("spinbutton");
    assert.equal(await fields.first().inputValue(), "46");
    assert.equal(await fields.nth(1).inputValue(), "20");
    assert.equal(await board.getAttribute("data-undo"), "Move");
    // Pressing Shift at rest must likewise leave the last preview intact.
    await move(30, 0);
    await tab.mouse.down();
    await move(50, 10);
    await tab.keyboard.down("Shift");
    await tab.mouse.up();
    await tab.keyboard.up("Shift");
    await tab.locator('[data-revision="3"][aria-busy="false"]').waitFor();
    assert.equal(await fields.first().inputValue(), "66");
    assert.equal(await fields.nth(1).inputValue(), "30");
  } finally {
    await tab.close();
  }
}

async function moveThreshold(browser, engine) {
  const tab = await browser.newPage({ locale: "en", viewport: { width: 1200, height: 800 } });
  const byId = id => tab.getByTestId(id);
  const canvas = tab.locator("canvas[tabindex]:visible");
  tab.setDefaultTimeout(6000);
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", error => errors.push(error.message));
    await tab.goto(origin);
    await byId("welcome-skip").click();
    await byId("home-new-design").click();
    await canvas.waitFor();
    await byId("insert").click();
    const board = tab.locator("[data-revision]");
    await tab.locator('[data-revision="1"][aria-busy="false"]').waitFor();
    const { x, y } = await canvas.boundingBox();
    // Blank design at 100%, 32 × 40 margin, rectangle at (16, 20).
    const start = [x + 32 + 16 + 40, y + 40 + 20 + 30];
    const pixels = () => canvas.evaluate(c => c.toDataURL());
    const initial = await pixels();
    for (const [dx, dy] of [[2, 0], [2, 2], [0, -2]]) {
      await tab.mouse.move(...start);
      await tab.mouse.down();
      await tab.mouse.move(start[0] + dx, start[1] + dy);
      assert(await pixels() === initial, engine + " below threshold");
      await tab.mouse.up();
      assert.equal(await board.getAttribute("aria-busy"), "false");
      assert.equal(await board.getAttribute("data-revision"), "1");
    }
    await tab.mouse.move(...start);
    await tab.mouse.down();
    await tab.mouse.move(start[0] + 3, start[1]);
    assert(await pixels() !== initial, engine + " at threshold");
    await tab.mouse.move(start[0] + 1, start[1]);
    await tab.mouse.up();
    await tab.locator('[data-revision="2"][aria-busy="false"]').waitFor();
    assert.equal(await tab.getByRole("spinbutton").first().inputValue(), "17");
    assert.equal(await board.getAttribute("data-undo"), "Move");
  } finally {
    await tab.close();
  }
}

async function repeatedPress(browser, engine) {
  const tab = await browser.newPage({ locale: "en", viewport: { width: 1200, height: 800 } });
  const byId = id => tab.getByTestId(id);
  const canvas = tab.locator("canvas[tabindex]:visible");
  tab.setDefaultTimeout(6000);
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", error => errors.push(error.message));
    await tab.goto(origin);
    await byId("welcome-skip").click();
    await byId("home-new-design").click();
    await canvas.waitFor();
    await byId("insert").click();
    const board = tab.locator("[data-revision]");
    await tab.locator('[data-revision="1"][aria-busy="false"]').waitFor();
    const { x, y } = await canvas.boundingBox();
    // Blank design at 100%, 32 × 40 margin, rectangle at (16, 20).
    const start = [x + 32 + 16 + 40, y + 40 + 20 + 30];
    const pixels = () => canvas.evaluate(c => c.toDataURL());
    const initial = await pixels();
    for (const count of [1, 2, 3, 1]) {
      await tab.mouse.move(...start);
      await canvas.evaluate(c => c.addEventListener("pointerdown", e => c.dataset.pointer = e.pointerId, { once: true }));
      await tab.mouse.down({ clickCount: count });
      await tab.mouse.move(start[0] + 42, start[1] + 12, { steps: 4 });
      const captured = await canvas.evaluate(c => c.hasPointerCapture(Number(c.dataset.pointer)));
      assert.equal(captured, count === 1, engine + " capture on press " + count);
      assert.equal(await pixels() !== initial, count === 1, engine + " preview on press " + count);
      if (count === 1) await tab.keyboard.press("Escape");
      await tab.mouse.up({ clickCount: count });
      assert.equal(await board.getAttribute("data-revision"), "1");
      assert(await pixels() === initial, engine + " no move");
    }
  } finally {
    await tab.close();
  }
}

async function dragCancellation(browser, engine) {
  const tab = await browser.newPage({ hasTouch: engine === "chromium", locale: "en", viewport: { width: 1200, height: 800 } });
  const byId = id => tab.getByTestId(id);
  const canvas = tab.locator("canvas[tabindex]:visible");
  tab.setDefaultTimeout(6000);
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", error => errors.push(error.message));
    await tab.goto(origin);
    await byId("welcome-skip").click();
    await byId("home-new-design").click();
    await canvas.waitFor();
    await byId("insert").click();
    const board = tab.locator("[data-revision]");
    await tab.locator('[data-revision="1"][aria-busy="false"]').waitFor();
    const { x, y } = await canvas.boundingBox();
    // Blank design at 100%, 32 × 40 margin, rectangle at (16, 20).
    const start = [x + 32 + 16 + 40, y + 40 + 20 + 30];
    const pixels = () => canvas.evaluate(c => c.toDataURL());
    const initial = await pixels();
    const selected = await board.getAttribute("data-selection");
    assert(selected);
    const unchanged = async label => {
      await tab.locator('[data-revision="1"][aria-busy="false"]').waitFor();
      assert.equal(await board.getAttribute("data-selection"), selected, label);
      assert.equal(await board.getAttribute("data-undo"), "Create rectangle", label);
      assert.equal(await board.getAttribute("data-redo"), "", label);
      assert.deepEqual(await tab.getByRole("spinbutton").evaluateAll(fields =>
        fields.slice(0, 2).map(field => field.value)), ["16", "20"], label);
    };
    await unchanged(engine + " initial");
    if (engine === "chromium") {
      const session = await tab.context().newCDPSession(tab);
      const surface = await canvas.elementHandle();
      const send = (type, dx = 0) => session.send("Input.dispatchTouchEvent", {
        type, touchPoints: type === "touchStart" || type === "touchMove"
          ? [{ x: start[0] + dx, y: start[1], id: 1 }] : [],
      });
      const captured = () => surface.evaluate(c => c.hasPointerCapture(+c.dataset.touchId));
      for (const reason of ["touchcancel", "escape", "blur", "switch"]) {
        await canvas.evaluate(c => c.addEventListener("pointerdown", e => {
          c.dataset.touchId = e.pointerId;
        }, { once: true }));
        await send("touchStart");
        await send("touchMove", 42);
        await tab.waitForFunction(([c, original]) => c.toDataURL() !== original, [surface, initial]);
        assert(await captured(), reason);
        if (reason === "escape") await tab.keyboard.press("Escape");
        if (reason === "blur") await tab.evaluate(() => window.dispatchEvent(new Event("blur")));
        if (reason === "switch") {
          await byId("home").evaluate(button => button.click());
          await byId("file-search").waitFor();
        }
        if (reason === "touchcancel") await send("touchCancel");
        assert(!await captured(), reason + " release");
        if (reason !== "touchcancel") {
          await send("touchMove", 60);
          await send("touchEnd");
        }
        if (reason === "switch") {
          await byId(/^tab-/).click();
          await tab.locator("canvas:focus").waitFor();
        }
        await unchanged(reason);
        assert(await pixels() === initial, reason + " touch restore");
      }
    }
    for (const reason of ["window", "focus", "escape", "cancel", "release", "hidden", "switch", "commit"]) {
      const label = engine + " " + reason;
      await tab.mouse.move(...start);
      await canvas.evaluate(c => c.addEventListener("pointerdown", e => c.dataset.pointer = e.pointerId, { once: true }));
      await tab.mouse.down();
      await tab.mouse.move(start[0] + 42, start[1] + 12, { steps: 4 });
      const captured = () => canvas.evaluate(c => c.hasPointerCapture(Number(c.dataset.pointer)));
      assert(await captured(), label + " capture");
      assert(await pixels() !== initial, label + " preview");
      if (reason === "commit") {
        await canvas.evaluate(c => {
          c.dispatchEvent(new PointerEvent("pointercancel", { pointerId: Number(c.dataset.pointer) + 1 }));
          c.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", isComposing: true }));
        });
        assert(await captured(), label + " ignore unrelated cancellation");
      }
      if (reason === "hidden") await tab.evaluate(() => {
        Object.defineProperty(document, "hidden", { configurable: true, value: true });
        try { document.dispatchEvent(new Event("visibilitychange")); }
        finally { delete document.hidden; }
      });
      if (reason === "switch") {
        // Exercise activation without relying on a pointer click to blur the canvas.
        await byId("home").evaluate(button => button.click());
        await byId("file-search").waitFor();
        assert(!await tab.locator("canvas[tabindex]").first().evaluate(c =>
          c.hasPointerCapture(Number(c.dataset.pointer))), label + " release");
        await tab.mouse.up();
        await byId(/^tab-/).click();
        await tab.locator("canvas:focus").waitFor();
        assert(await pixels() === initial, label + " restored document");
        await unchanged(label);
        continue;
      }
      if (reason === "window") await tab.evaluate(() => window.dispatchEvent(new Event("blur")));
      if (reason === "focus") await byId("commands").focus();
      if (reason === "escape") await tab.keyboard.press("Escape");
      if (reason === "cancel") await canvas.evaluate(c =>
        c.dispatchEvent(new PointerEvent("pointercancel", { pointerType: "mouse", pointerId: Number(c.dataset.pointer) })));
      if (reason === "release") {
        await canvas.evaluate(c => c.releasePointerCapture(Number(c.dataset.pointer)));
        await tab.mouse.move(start[0] + 44, start[1] + 12);
      }
      if (reason !== "commit") {
        assert(!await captured(), label + " release");
        assert(await pixels() === initial, label + " restore");
      }
      await tab.mouse.move(start[0] + 60, start[1] + 20);
      await tab.mouse.up();
      if (reason !== "commit") {
        assert(await pixels() === initial, label + " late move");
        await unchanged(label);
      }
    }
    await tab.locator('[data-revision="2"][aria-busy="false"]').waitFor();
    assert.equal(await board.getAttribute("data-undo"), "Move");
    assert.equal(await tab.getByRole("spinbutton").first().inputValue(), "76");
  } finally {
    await tab.close();
  }
}

async function workspaceAccessibility(browser, engine) {
  for (const touch of [false, true]) {
    const tab = await browser.newPage({ locale: touch ? "ar" : "en", hasTouch: touch,
      viewport: { width: touch ? 390 : 1200, height: 780 } });
    tab.setDefaultTimeout(6000);
    const byId = id => tab.getByTestId(id);
    const toolbar = byId("toolbar");
    const [saved, close, next, edit, undo, redo, drawing] = touch
      ? ["محفوظ", "إغلاق", "علامة تبويب جديدة", "تحرير", "تراجع", "إعادة", "الرسم"]
      : ["Saved", "Close", "New tab", "Edit", "Undo", "Redo", "Drawing"];
    try {
      await tab.route("**/*", localOnly);
      tab.on("pageerror", error => errors.push(error.message));
      await tab.goto(origin);
      await byId("welcome-skip").click();
      await byId("home-new-design").click();
      await tab.locator("canvas:focus").waitFor();
      await byId("tabbar-new").press("Enter");
      await byId("home-new-design").click();
      await tab.locator("canvas:focus").waitFor();
      for (const [name, pressed] of [["Untitled.fig · " + saved, false], ["Untitled 2.fig · " + saved, true]])
        await toolbar.getByRole("button", { name, exact: true, pressed }).waitFor();
      for (const name of [next, close + " · Untitled.fig"])
        await toolbar.getByRole("button", { name, exact: true }).waitFor();
      await toolbar.getByRole("button", { name: edit, exact: true }).press("Enter");
      const menu = toolbar.getByRole("menu", { name: edit, exact: true });
      for (const name of [undo, redo])
        await menu.getByRole("menuitem", { name, exact: true, disabled: true }).waitFor();
      if (engine === "chromium") {
        // Playwright's role snapshot omits the drawing canvas.
        const session = await tab.context().newCDPSession(tab);
        const { nodes } = await session.send("Accessibility.getFullAXTree");
        await session.detach();
        assert(nodes.some(n => n.role.value === "Canvas" && n.name.value === drawing));
        const trigger = nodes.find(n => n.role.value === "button" && n.name.value === edit);
        assert(trigger.properties.some(p => p.name === "expanded" && p.value.value === true));
      }
    } finally {
      await tab.close();
    }
  }
}

async function workspaceScenario(browser, engine) {
  for (const [locale, touch] of [["de", false], ["ar", true]]) {
    const tab = await browser.newPage({ locale, hasTouch: touch, reducedMotion: "reduce",
      viewport: { width: touch ? 940 : 1180, height: 760 } });
    tab.setDefaultTimeout(6500);
    const { closeLabels, fileLabels } = await import("../../app/modules/workspace/web/locale.mjs");
    const byId = id => tab.getByTestId(id);
    const press = id => touch ? byId(id).tap() : byId(id).press("Enter");
    const first = "Map.fig", second = "Plan.fig";
    const idle = n => tab.locator(`[aria-busy="false"][data-revision="${n}"]`);
    const history = async (undo, redo) => {
      assert.equal(await byId("undo").isEnabled(), undo);
      assert.equal(await byId("redo").isEnabled(), redo);
      assert(await byId("view-menu").isEnabled());
      // Read the same menu buttons without moving focus from the editor.
      assert(await byId("edit-menu").isEnabled());
      assert.equal(await byId("edit-undo").isEnabled(), undo);
      assert.equal(await byId("edit-redo").isEnabled(), redo);
      assert(await byId("file-menu").isEnabled());
      for (const id of ["save-copy", "close-tab", "previous-tab", "next-tab"])
        assert(await byId("file-" + id).isEnabled(), engine + " " + id);
    };
    try {
      await tab.route("**/*", localOnly);
      tab.on("pageerror", e => errors.push(e.message));
      await tab.goto(origin + "/?tab=missing#stale");
      await byId("home-open").waitFor({ state: "attached" });
      // The static button exists before WebKit opens the modal. An early
      // Enter can reach the body and leave the next key to dismiss Welcome.
      await tab.locator('[data-testid="welcome"]:modal').waitFor();
      if (!touch) await tab.locator('[data-testid="welcome-skip"]:focus').waitFor();
      await press("welcome-skip");
      await byId("welcome").waitFor({ state: "hidden" });
      for (const name of [first, second]) {
        const picker = tab.waitForEvent("filechooser");
        await press(name === first ? "home-open" : "open");
        await (await picker).setFiles({ name, mimeType: "application/octet-stream",
          buffer: await readFile(capture + "/geometry.fig.pages.fig") });
        await byId("document").filter({ hasText: name }).waitFor();
        await idle(0).waitFor();
        await tab.locator("canvas:focus").waitFor();
        await history(false, false);
      }
      await press("view-menu");
      await press("split-right");
      await tab.locator("canvas[tabindex]").nth(1).waitFor();
      await history(false, false);
      await press("insert");
      await idle(1).waitFor();
      if (!touch) assert(await byId("insert").evaluate(el => el.matches(":focus")));
      await history(true, false);
      const field = tab.getByRole("spinbutton").first();
      await field.fill("79");
      await field.press("Enter");
      await idle(2).waitFor();
      assert.equal(await field.inputValue(), "79");
      await history(true, false);
      assert(await field.evaluate(el => el.matches(":focus")));
      await press("undo");
      await idle(3).waitFor();
      if (!touch) assert(await byId("undo").evaluate(el => el.matches(":focus")));
      await history(true, true);
      assert.equal(await field.inputValue(), "16");
      assert.equal(await idle(3).getAttribute("data-dirty"), "true");
      await press("close");
      const [title, warning, discard, cancel] = closeLabels[locale].split("|");
      const dialog = tab.getByRole("dialog", { name: title, exact: true });
      await dialog.waitFor();
      assert(await byId("close-cancel").evaluate(el => el.matches(":focus")));
      const tree = await dialog.ariaSnapshot();
      for (const text of [second, warning, discard, cancel, fileLabels[locale].split("|")[7]])
        assert(tree.includes(text), engine + " missing " + text);
      for (const name of [discard, cancel, fileLabels[locale].split("|")[7]])
        assert.equal(await dialog.getByRole("button", { name, exact: true }).count(), 1);
      assert(await byId("close-cancel").evaluate(el => el.matches(":focus")));
      assert((await byId("unsaved").innerText()).includes(second));
      await tab.screenshot({ path: capture + "/" + engine + "-workspace-" + locale + ".png" });
      await tab.keyboard.press("Escape");
      await byId("close-cancel").waitFor({ state: "hidden" });
      await history(true, true);
      assert.equal(await tab.locator("canvas[tabindex]").count(), 2);
      await press("close");
      await press("close-discard");
      await byId("document").filter({ hasText: first }).waitFor();
      await idle(0).waitFor();
      await tab.locator("canvas:focus").waitFor();
      assert.equal(await tab.locator("canvas[tabindex]").count(), 1);
      assert.equal(await idle(0).getAttribute("data-dirty"), "false");
      await history(false, false);
      await tab.goto(origin + "/demo/");
      await byId("tour-next").waitFor();
      await tab.goBack();
      assert.equal(tab.url(), origin + "/?tab=missing#stale");
      await byId("tour-next").waitFor({ state: "hidden" });
      // A browser cache may restore the clean document or reload Home.
      await byId("home-open").or(byId("document")).first().waitFor();
      assert.equal(await tab.locator('[data-dirty="true"]').count(), 0);
      await tab.goForward();
      await byId("tour-next").waitFor();
    } finally {
      await tab.close();
    }
  }
}

async function pageCanvas(browser, engine) {
  const profile = await browser.browserType().launchPersistentContext("", {
    viewport: { width: 1360, height: 760 }, locale: "en-US",
  });
  const tab = await profile.newPage();
  tab.setDefaultTimeout(5000);
  const byId = id => tab.getByTestId(id);
  const canvas = tab.locator("canvas[tabindex]");
  const active = tab.locator("section.current > canvas");
  const details = tab.locator("#page").filter({ hasText: /^Details$/ });
  const idle = tab.locator('[data-page][aria-busy="false"]');
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", e => errors.push(e.message));
    await tab.goto(origin);
    await byId("welcome-skip").click();
    const pending = tab.waitForEvent("filechooser");
    await byId("home-open").click();
    await (await pending).setFiles(capture + "/geometry.fig.pages.fig");
    await idle.waitFor();
    const first = await idle.getAttribute("data-page");
    await byId("view-menu").click();
    await byId("split-right").click();
    await canvas.nth(1).waitFor();
    await active.press("Shift+PageDown");
    assert.equal(await idle.getAttribute("data-page"), first);
    // Hold the destination bitmap until both panes have had a chance
    // to paint. The old page and its background must stay together.
    const panePixels = () => canvas.evaluateAll(nodes => nodes.map(c =>
      [getComputedStyle(c).backgroundColor, c.toDataURL()]));
    const originalPanes = await panePixels();
    assert.equal(originalPanes.length, 2);
    await tab.evaluate(() => {
      const create = window.createImageBitmap;
      window.createImageBitmap = async png => {
        window.createImageBitmap = create;
        const image = await create(png);
        await new Promise(resolve => { window.releasePageImage = resolve; });
        return image;
      };
    });
    // A no-op at the first page must not drop the next key.
    await active.evaluate(el => {
      for (const key of ["PageUp", "PageDown"])
        el.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
    });
    await tab.waitForFunction(() => !!window.releasePageImage);
    await tab.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    assert.deepEqual(await panePixels(), originalPanes);
    assert.equal(await tab.locator("[data-page]").first().getAttribute("data-page"), first);
    await tab.screenshot({ path: capture + "/" + engine + "-pages-held.png" });
    await tab.evaluate(() => { window.releasePageImage(); delete window.releasePageImage; });
    console.log(engine, "destination held");
    await details.waitFor();
    assert(await active.evaluate(c => c.matches(":focus")));
    const backgrounds = () => canvas.evaluateAll(nodes => nodes.map(c => getComputedStyle(c).backgroundColor));
    for (const colorScheme of ["dark", "light"]) {
      await tab.emulateMedia({ colorScheme });
      assert.deepEqual(await backgrounds(), ["rgb(255, 255, 0)", "rgb(0, 255, 255)"]);
    }
    const second = await idle.getAttribute("data-page");
    assert.notEqual(first, second);
    const pixel = (c, x, y) => c.evaluate((el, [x, y]) =>
      [...el.getContext("2d").getImageData(x ?? el.width / 2 - 60, y ?? el.height / 2, 1, 1).data], [x, y]);
    assert.deepEqual(await pixel(canvas.first()), [255, 0, 0, 255]);
    assert.deepEqual(await pixel(active, 50, 60), [0, 255, 0, 255]);
    await tab.screenshot({ path: capture + "/" + engine + "-pages.png" });
    await active.press("PageDown");
    await tab.locator("output.error").filter({ hasText: "This page has unsupported layers." }).waitFor();
    assert.equal(await idle.getAttribute("data-page"), second);
    await byId("commands").click();
    await byId("palette-settings").click();
    for (const [code, text] of [["fr", "Cette page contient des calques non pris en charge."],
                                ["ar", "تحتوي هذه الصفحة على طبقات غير مدعومة."],
                                ["en", "This page has unsupported layers."]]) {
      await byId("settings-language").selectOption(code);
      assert.equal(await tab.locator("output.error").textContent(), text);
    }
    await byId("app-settings-done").click();
    await active.press("PageUp");
    await details.waitFor({ state: "hidden" });
    await active.press("PageDown");
    await details.waitFor();
    await canvas.first().click();
    await tab.locator('[data-page="' + first + '"][aria-busy="false"]').waitFor();
    await canvas.nth(1).click({ position: { x: 50, y: 60 } });
    await tab.locator('[data-page="' + second + '"][aria-busy="false"]').waitFor();
    assert.equal(await idle.getAttribute("data-selection"), await idle.getAttribute("data-children"));
    const scales = () => tab.locator("section .zoom").evaluateAll(
      controls => controls.map(zoom => zoom.selectedOptions[0].text));
    const original = await scales();
    await tab.locator("section.current .zoom").selectOption("2");
    await idle.waitFor();
    assert.deepEqual(await scales(), [original[0], "200%"]);
    await active.press("PageUp");
    await details.waitFor({ state: "hidden" });
    assert.deepEqual(await backgrounds(), ["rgb(255, 255, 0)", "rgb(255, 255, 0)"]);
    assert.deepEqual(await scales(), [original[0], original[0]]);
    await active.press("PageDown");
    await details.waitFor();
    assert.deepEqual(await scales(), [original[0], "200%"]);
    await tab.locator("section.current .zoom").selectOption("1");
    await idle.waitFor();
    await byId("insert").click();
    await tab.locator('[data-revision="1"][aria-busy="false"]').waitFor();
    const detailPixel = () => canvas.nth(1).evaluate(el => {
      const ctx = el.getContext("2d");
      const point = ctx.getTransform().transformPoint({ x: 56, y: 48 });
      return [...ctx.getImageData(point.x, point.y, 1, 1).data];
    });
    assert.deepEqual(await detailPixel(), [64, 128, 191, 255]);
    await byId("undo").click();
    await tab.locator('[data-revision="2"][aria-busy="false"]').waitFor();
    assert.deepEqual(await detailPixel(), [0, 255, 0, 255]);
    await canvas.first().click();
    await tab.locator('[data-page="' + first + '"][aria-busy="false"]').waitFor();
    await byId("redo").click();
    await tab.locator('[data-revision="3"][aria-busy="false"]').waitFor();
    assert.equal(await idle.getAttribute("data-page"), first);
    assert.deepEqual(await detailPixel(), [64, 128, 191, 255]);
    await tab.screenshot({ path: capture + "/" + engine + "-pages-redo.png" });
    await canvas.nth(1).click();
    await tab.locator('[data-page="' + second + '"][aria-busy="false"]').waitFor();
    await byId("save").click();
    await tab.locator('[data-saved="3"][aria-busy="false"]').waitFor();
    await byId("home").click();
    await byId("recent-1").click();
    await tab.locator('[data-revision="0"][aria-busy="false"]').waitFor();
    await active.press("PageDown");
    await details.waitFor();
    assert.equal(await tab.locator(".layers button").count(), 2);
    assert.equal(await idle.getAttribute("data-dirty"), "false");
    await byId("view-menu").click();
    await byId("previous-page").click();
    await details.waitFor({ state: "hidden" });
    await byId("commands").click();
    await byId("command-search").fill("Next page");
    await byId("palette-next-page").click();
    await details.waitFor();
    await tab.locator("canvas:focus").waitFor();
    await byId("insert").click();
    await tab.locator('[data-revision="1"][aria-busy="false"]').waitFor();
    // Page Up can arrive before the undo worker reply.
    await active.focus();
    await active.evaluate(el => {
      for (const [key, ctrlKey] of [["z", true], ["PageUp", false]])
        el.dispatchEvent(new KeyboardEvent("keydown", { key, ctrlKey, bubbles: true, cancelable: true }));
    });
    await tab.locator('[data-revision="2"][aria-busy="false"]').waitFor();
    await details.waitFor({ state: "hidden" });
    await byId("view-menu").click();
    await byId("next-page").waitFor();
    await tab.screenshot({ path: capture + "/" + engine + "-page-menu.png" });
  } finally {
    await profile.close();
  }
}

async function pageWorker(browser, engine) {
  const tab = await browser.newPage();
  try {
    await tab.route("**/*", localOnly);
    await tab.goto(origin);
    const bytes = await readFile(capture + "/geometry.fig.pages.fig");
    const trace = await tab.evaluate(async data => {
      const worker = new Worker("/engine/worker.js", { type: "module" });
      let state;
      const ask = (op, args = {}) => new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(Error(op)), 15000);
        worker.onerror = e => reject(Error(e.message));
        worker.onmessage = ({ data }) => {
          clearTimeout(timer);
          if (data.error) return resolve(data.error);
          state = data.result;
          resolve(state);
        };
        worker.postMessage({ op, requestId: crypto.randomUUID(), revision: state?.revision, visit: state?.visit, ...args });
      });
      try {
        const start = await ask("open", { name: "Pages.fig", data: new Uint8Array(data).buffer });
        if (!start.rows) throw Error(String(start));
        const first = start.rows[1].id;
        const edge = await ask("previousPage");
        await ask("apply", { intent: { kind: "select", ids: [first] } });
        const camera = { x: 10, y: 15, zoom: 2 };
        await ask("zoomPane", { index: 0, camera });
        await ask("splitRight");
        const next = await ask("nextPage");
        if (!next.rows) throw Error(String(next));
        const stale = await ask("apply", { visit: 0, intent: { kind: "undo" } });
        const detail = next.rows[0].id;
        await ask("apply", { intent: { kind: "select", ids: [detail] } });
        const failed = await ask("nextPage");
        const clone = await ask("splitDown");
        const back = await ask("focusPane", { index: 1 });
        const previous = await ask("previousPage");
        const again = await ask("nextPage");
        const moved = await ask("apply", { intent: { kind: "move", id: detail, x: 90, y: 30 } });
        await ask("focusPane", { index: 0 });
        const undone = await ask("apply", { intent: { kind: "undo" } });
        await ask("focusPane", { index: 1 });
        const inserted = await ask("apply", { intent: {
          kind: "create", name: "Cross-pane", x: 110, y: 10, width: 80, height: 60,
        } });
        const removed = await ask("apply", { intent: { kind: "undo" } });
        await ask("focusPane", { index: 0 });
        const redone = await ask("apply", { intent: { kind: "redo" } });
        return {
          inserted: inserted.selection[0], removed: removed.clearedImages,
          redone: redone.panePages.map(p => p.rows.at(-1).id),
          replacements: redone.images.map(image => image.id),
          first, detail, label: start.pageName,
          stopped: edge.page === start.page && !start.hasPreviousPage && start.hasNextPage,
          destination: [next.pageName, next.rows[0].name, next.images.length, next.dirty, next.revision],
          counts: next.panePages.map(p => p.rows.length),
          selections: next.paneSelections, cameras: next.paneCameras, stale, failed,
          split: clone.panePages.map(p => p.name), retained: back.selection,
          restored: [previous.page === start.page, previous.paneCameras[1], previous.images.length],
          revisit: [again.page === next.page, again.images.length, again.selection],
          positions: [moved, undone].map(s => s.panePages.slice(1).map(p => p.rows[0].x)),
          clean: !undone.dirty,
        };
      } finally {
        worker.terminate();
      }
    }, [...bytes]);
    const camera = { x: 10, y: 15, zoom: 2 };
    assert(trace.stopped && trace.clean, engine);
    assert.deepEqual(trace.destination, ["Details", "Detail", 1, false, 0]);
    assert.deepEqual(trace.counts, [2, 1]);
    assert.deepEqual(trace.selections, [[trace.first], []]);
    assert.deepEqual(trace.cameras, [camera, null]);
    assert.equal(trace.stale, "Page changed");
    assert.equal(trace.failed, "Unsupported page contents");
    assert.deepEqual(trace.split, [trace.label, "Details", "Details"]);
    assert.deepEqual(trace.retained, [trace.detail]);
    assert.deepEqual(trace.restored, [true, camera, 0]);
    assert.deepEqual(trace.revisit, [true, 0, []]);
    assert.deepEqual(trace.positions, [[90, 90], [0, 0]]);
    assert(trace.inserted);
    assert.deepEqual(trace.removed, [trace.inserted]);
    assert.deepEqual(trace.redone, [trace.first, trace.inserted, trace.inserted]);
    assert.deepEqual(trace.replacements, [trace.inserted]);
  } finally {
    await tab.close();
  }
}

async function withPaintFixture(browser, engine, fixture, check, { disableGPU = false, persistent = false, deviceScaleFactor = 1, height = 1200 } = {}) {
  const options = { locale: "en", colorScheme: "light",
    viewport: { width: 2000, height }, deviceScaleFactor };
  const profile = persistent ? await browser.browserType().launchPersistentContext("", options) : await browser.newContext(options);
  try {
    const tab = await profile.newPage();
    tab.setDefaultTimeout(8000);
    await tab.route("**/*", localOnly);
    tab.on("pageerror", error => errors.push(error.message));
    // WebKit can draw a decoded picture as blank for a moment. Wait up to two
    // seconds, so a picture that stays blank still fails.
    await tab.addInitScript(() => {
      window.drawable = async image => {
        await image.decode();
        const c = document.createElement("canvas");
        c.width = image.naturalWidth;
        c.height = image.naturalHeight;
        const ctx = c.getContext("2d");
        for (let tries = 0; tries < 40; tries++) {
          ctx.drawImage(image, 0, 0);
          if (ctx.getImageData(0, 0, c.width, c.height).data.some(value => value)) return;
          await new Promise(resolve => setTimeout(resolve, 50));
        }
      };
    });
    if (disableGPU) await tab.addInitScript(() => Object.defineProperty(navigator, "gpu", { value: undefined }));
    await tab.goto(origin);
    await tab.getByTestId("welcome-skip").click();
    const pending = tab.waitForEvent("filechooser");
    await tab.getByTestId("home-open").click();
    await (await pending).setFiles(capture + "/overlap-" + fixture + ".fig");
    await tab.locator('[data-revision="0"][data-dirty="false"][aria-busy="false"]').waitFor();
    const canvas = tab.locator("canvas[tabindex]:visible");
    await tab.screenshot({ path: capture + "/" + engine + "-" + fixture + (fixture === "boolean" ? "-" + deviceScaleFactor : "") + ".png" });
    await check(canvas, tab);
  } finally {
    await profile.close();
  }
}

async function widePaint(browser, engine, dpr) {
  const samples = JSON.parse(await readFile(capture + "/overlap-wide.json", "utf8"));
  await withPaintFixture(browser, engine, "wide", async (canvas, tab) => {
    await tab.getByTestId("wide-gamut").getByRole("button").click();
    const el = await canvas.elementHandle();
    async function inspect(stage) {
      await tab.waitForFunction(c => c.width === c.clientWidth * devicePixelRatio && c.height === c.clientHeight * devicePixelRatio, el);
      assert.equal(await tab.workers()[0].evaluate(() => self.viewportTestGraph().documentColorSpace), "display-p3");
      const values = await canvas.evaluate((c, samples) => {
        const ctx = c.getContext("2d"), { a, e, f } = ctx.getTransform();
        if (ctx.getContextAttributes?.().colorSpace && ctx.getContextAttributes().colorSpace !== "srgb")
          throw Error("Expected an sRGB preview");
        return samples.map(({ x, y }) => [...ctx.getImageData(e + x * a, f + y * a, 1, 1).data]);
      }, samples);
      const errors = values.map((v, i) => Math.max(...v.map((n, j) => Math.abs(n - samples[i].rgba[j]))));
      console.log(engine, "wide paints", dpr, stage, errors, values);
      assert(Math.max(...errors) <= 3);
    }
    await inspect("initial");
    const start = await canvas.evaluate(c => c.getContext("2d").getTransform().e);
    await canvas.hover();
    await tab.mouse.wheel(80, 40);
    await tab.waitForFunction(([c, start]) => c.getContext("2d").getTransform().e !== start, [el, start]);
    await inspect("pan");
    const position = await canvas.evaluate(c => {
      const { a, e, f } = c.getContext("2d").getTransform();
      return { x: (e + a * 280) / devicePixelRatio, y: (f + a * 180) / devicePixelRatio };
    });
    await canvas.hover({ position });
    await tab.keyboard.down("Control");
    try {
      await tab.mouse.wheel(0, -24);
    } finally {
      await tab.keyboard.up("Control");
    }
    await tab.waitForFunction(c => c.getContext("2d").getTransform().a > devicePixelRatio, el);
    await inspect("zoom");
    for (const width of [1800, 2000]) {
      const before = await canvas.evaluate(c => c.width);
      await tab.setViewportSize({ width, height: width - 800 });
      await tab.waitForFunction(([c, before]) => c.width !== before, [el, before]);
      await inspect(width);
    }
  }, { deviceScaleFactor: dpr });
}

async function paintModes(browser, engine) {
  const rows = JSON.parse(await readFile(capture + "/overlap-modes.json", "utf8"));
  await withPaintFixture(browser, engine, "modes", async canvas => {
    const pixels = await canvas.evaluate((c, rows) => {
      const ctx = c.getContext("2d"), { a, e, f } = ctx.getTransform();
      return rows.map(({ x }) => [60, 140].map(y =>
        [...ctx.getImageData(e + x * a, f + y * a, 1, 1).data]));
    }, rows);
    const errors = rows.map((row, i) => {
      const expected = row.pixels.flat();
      const delta = Math.max(...pixels[i].flat().map((v, j) => Math.abs(v - expected[j])));
      console.log(engine, row.mode, delta, pixels[i], row.pixels);
      return delta;
    });
    assert(Math.max(...errors) <= 2);
    const swatches = JSON.parse(await readFile(capture + "/overlap-swatches.json", "utf8"));
    const differences = await canvas.evaluate((c, points) => {
      const ctx = c.getContext("2d"), { a, e, f } = ctx.getTransform();
      return points.map(({ x, y, rgba }) => Math.max(...[...ctx.getImageData(
        e + x * a, f + y * a, 1, 1).data].map((v, i) => Math.abs(v - rgba[i]))));
    }, swatches);
    console.log(engine, "blend swatches", differences.length, Math.max(...differences), differences);
    assert(Math.max(...differences) <= 2);
    const seam = JSON.parse(await readFile(capture + "/overlap-seam.json", "utf8"));
    const actual = await canvas.evaluate(c => {
      const ctx = c.getContext("2d"), { a, e, f } = ctx.getTransform();
      if (a !== 1) throw new Error("Expected unit scale");
      return [511, 512, 609, 610, 620].map(x => [...ctx.getImageData(e + x, f + 215, 1, 1).data]);
    });
    console.log(engine, "linear burn seam", actual, seam);
    const expected = seam.flat();
    assert(actual.flat().every((v, i) => Math.abs(v - expected[i]) <= 2));
  });
}

async function paintRoots(browser, engine) {
  await withPaintFixture(browser, engine, "outlined", async (_, tab) => {
    await tab.getByTestId(/^tab-/).first().hover();
    const cover = tab.getByTestId("tabbar-preview").locator("img");
    // Outside stroke expands 100 × 80 to 120 × 100. At 4.5× its left edge is x=130.
    const pixels = await cover.evaluate(async image => {
      await window.drawable(image);
      const c = document.createElement("canvas");
      c.width = image.naturalWidth;
      c.height = image.naturalHeight;
      const ctx = c.getContext("2d");
      ctx.drawImage(image, 0, 0);
      return [[150, 225], [400, 20], [400, 225], [650, 225], [400, 430]].map(([x, y]) =>
        [...ctx.getImageData(x, y, 1, 1).data]);
    });
    console.log(engine, "outside stroke cover", pixels);
    const blue = [0, 0, 255, 255];
    assert.deepEqual(pixels, [blue, blue, [255, 0, 0, 255], blue, blue]);
    await tab.screenshot({ path: capture + "/" + engine + "-cover-stroke.png" });
  });
  for (const [fixture, reference, count] of [["p3-layers", "p3-strips", 17], ["p3-normal", "p3-pair", 2]]) {
    await withPaintFixture(browser, engine, fixture, async (canvas, tab) => {
      const samples = JSON.parse(await readFile(capture + "/overlap-" + reference + ".json", "utf8"));
      assert.equal(samples.length, count);
      const check = (name, pixels) => {
        const errors = pixels.map((v, i) => Math.max(...v.map((n, j) => Math.abs(n - samples[i].rgba[j]))));
        console.log(engine, fixture, name, errors, pixels);
        assert(Math.max(...errors) <= 3);
      };
      const read = (c, points) => {
        const ctx = c.getContext("2d"), { a, e, f } = ctx.getTransform();
        return points.map(({ x, y }) => [...ctx.getImageData(e + x * a, f + y * a, 1, 1).data]);
      };
      check("board", await canvas.evaluate(read, samples));
      await tab.getByTestId(/^tab-/).first().hover();
      const cover = tab.getByTestId("tabbar-preview").locator("img");
      check("cover", await cover.evaluate(async (image, points) => {
        await window.drawable(image);
        const c = document.createElement("canvas");
        c.width = image.naturalWidth;
        c.height = image.naturalHeight;
        const ctx = c.getContext("2d");
        ctx.drawImage(image, 0, 0);
        const scale = c.width / 850;
        return points.map(({ x, y }) =>
          [...ctx.getImageData(x * scale, c.height / 2 + (y - 90) * scale, 1, 1).data]);
      }, samples));
      await tab.mouse.move(1, 1);
      await tab.setViewportSize({ width: 1500, height: 530 });
      const map = tab.locator(".minimap:visible canvas");
      // At least four device pixels across each 42-unit strip.
      await tab.waitForFunction(c => c.getContext("2d").getTransform().a * 42 >= 4, await map.elementHandle());
      check("map", await map.evaluate(read, samples));
      if (fixture === "p3-normal") {
        for (const view of [canvas, map]) {
          const [overPage] = await view.evaluate(read, [{ x: 700, y: 80 }]);
          const css = await view.evaluate(c =>
            getComputedStyle(c.matches("[tabindex]") ? c : c.parentElement).backgroundColor);
          console.log(engine, fixture, "over page", overPage, css);
          assert.equal(css, "rgb(255, 0, 0)");
          assert(overPage.every((v, i) => Math.abs(v - samples[1].rgba[i]) <= 3));
        }
      }
    });
  }
  await withPaintFixture(browser, engine, "separate", async (canvas, tab) => {
    await tab.getByTestId(/^tab-/).first().hover();
    const cover = tab.getByTestId("tabbar-preview").locator("img");
    const reference = JSON.parse(await readFile(capture + "/overlap-muted.json", "utf8"));
    const pixels = await cover.evaluate(async image => {
      await window.drawable(image);
      const c = document.createElement("canvas");
      c.width = image.naturalWidth;
      c.height = image.naturalHeight;
      const ctx = c.getContext("2d");
      ctx.drawImage(image, 0, 0);
      return Array.from({ length: 6 }, (_, i) =>
        [...ctx.getImageData((i + 0.5) * c.width / 6, 225, 1, 1).data]);
    });
    console.log(engine, "separate P3", pixels);
    const map = tab.locator(".minimap:visible canvas");
    for (const view of [canvas, map]) {
      const colors = await view.evaluate(c => {
        const ctx = c.getContext("2d"), { a, e, f } = ctx.getTransform();
        return Array.from({ length: 6 }, (_, i) =>
          [...ctx.getImageData(e + (120 + i * 240) * a, f + 120 * a, 1, 1).data]);
      });
      console.log(engine, view === canvas ? "P3 board" : "P3 map", colors);
      assert(colors.every((rgba, i) => rgba.every((v, j) => Math.abs(v - reference[i].rgba[j]) <= 3)));
      assert(pixels.every((rgba, i) => rgba.every((v, j) => Math.abs(v - reference[i].rgba[j]) <= 3)));
    }
  });
  await withPaintFixture(browser, engine, "rounded-page", async (canvas, tab) => {
    const reference = JSON.parse(await readFile(capture + "/overlap-rounded-page.json", "utf8"));
    for (const view of [canvas, tab.locator(".minimap:visible canvas")]) {
      const [corner, center] = await view.evaluate(c => {
        const ctx = c.getContext("2d"), { a, e, f } = ctx.getTransform();
        return [30, 320].map(x => [...ctx.getImageData(e + x * a, f + x * a, 1, 1).data]);
      });
      console.log(engine, view === canvas ? "P3 board coverage" : "P3 map coverage", corner, center, reference);
      assert.equal(corner[3], 0);
      assert.equal(center[3], 255);
      assert(reference.every((v, i) => Math.abs(v - center[i]) <= 3));
    }
    const seam = (c, cached) => {
      const ctx = c.getContext("2d"), { a, e, f } = ctx.getTransform();
      if (a !== 1) throw Error("Expected unit scale");
      const x = cached ? e + 512 : Math.round((e + 320) / 512) * 512;
      if (x <= e + 10 || x >= e + 630) throw Error("No interior join");
      return [x - 1, x].map(px => [...ctx.getImageData(px, f + 320, 1, 1).data]);
    };
    const direct = await canvas.evaluate(seam, false);
    // Keep the requested grid under the 12-tile cache limit.
    await tab.setViewportSize({ width: 1600, height: 1080 });
    const idle = tab.locator('[data-revision="0"][aria-busy="false"]');
    await tab.locator(".layers button").first().click();
    await idle.waitFor();
    await canvas.evaluate(c => {
      const ctx = c.getContext("2d"), draw = ctx.drawImage;
      c.tiles = 0;
      ctx.drawImage = function (image) {
        if (image instanceof ImageBitmap && image.width === 512 && image.height === 512) c.tiles++;
        return draw.apply(this, arguments);
      };
    });
    await tab.workers()[0].evaluate(() => {
      const graph = self.viewportTestGraph(), page = graph.getPages()[0];
      for (let i = 0; i < 63; i++) graph.createNode("RECTANGLE", page.id, {
        x: i * 4, y: 0, width: 2, height: 2, fills: graph.getChildren(page.id)[0].fills,
      });
    });
    await canvas.press("Escape");
    await idle.waitFor();
    assert(await canvas.evaluate(c => c.tiles > 0));
    const cached = await canvas.evaluate(seam, true);
    console.log(engine, "P3 joins", direct, cached);
    for (const pixel of [...direct, ...cached]) {
      assert.equal(pixel[3], 255);
      assert(reference.every((v, i) => Math.abs(v - pixel[i]) <= 3));
    }
  });
  // Leave unpainted pixels
  // transparent over the sRGB preview of the P3 page in both views.
  await withPaintFixture(browser, engine, "p3-roots", async (canvas, tab) => {
    for (const view of [canvas, tab.locator(".minimap:visible canvas")]) {
      const [color, alpha] = await view.evaluate(c => {
        const ctx = c.getContext("2d"), { a, e, f } = ctx.getTransform();
        const background = c.matches("[tabindex]") ? c : c.parentElement;
        return [getComputedStyle(background).backgroundColor,
          ctx.getImageData(e + 75 * a, f + 160 * a, 1, 1).data[3]];
      });
      assert.equal(color, "rgb(193, 68, 101)");
      assert.equal(alpha, 0);
    }
    await tab.getByTestId(/^tab-/).first().hover();
    const cover = tab.getByTestId("tabbar-preview").locator("img");
    const samples = await cover.evaluate(async image => {
      await window.drawable(image);
      const c = document.createElement("canvas");
      c.width = image.naturalWidth;
      c.height = image.naturalHeight;
      const ctx = c.getContext("2d");
      ctx.drawImage(image, 0, 0);
      return [c.width, c.height, ...[10, 160, 400, 640].map(x => [...ctx.getImageData(x, 6, 1, 1).data])];
    });
    console.log(engine, "P3 cover", samples);
    const expected = JSON.parse(await readFile(capture + "/overlap-p3-page.json", "utf8"));
    assert.deepEqual(samples.slice(0, 2), [800, 450]);
    assert.deepEqual(samples[3], [255, 0, 0, 255]);
    assert.deepEqual(samples[4], [255, 0, 255, 255]);
    assert(samples[5].every((v, i) => Math.abs(v - (i < 2 ? expected[i] : 255)) <= 2));
    assert.equal(samples[2][3], 255);
    assert(expected[0] > 185);
    assert(expected.every((value, i) => Math.abs(value - samples[2][i]) <= 2));
    await tab.mouse.move(1, 1);
    await cover.waitFor({ state: "detached" });
    const banner = tab.getByTestId("wide-gamut");
    await banner.waitFor();
    assert.match(await banner.textContent(), /Display-P3.*sRGB/);
    await tab.getByTestId("save").click();
    const download = tab.getByRole("link", { name: "Download FIG", exact: true });
    await download.waitFor();
    assert.match(await download.getAttribute("href"), /^blob:/);
    assert.match(await download.getAttribute("download"), /\.fig$/i);
    assert.equal(await banner.getByRole("link", { name: "Check browser support" }).getAttribute("href"),
      "https://caniuse.com/mdn-api_webglrenderingcontext_drawingbufferstorage");
    await canvas.press("Control+Backslash");
    await tab.getByTestId("editor-show-ui").waitFor();
    assert(await banner.isHidden());
    await canvas.press("Control+Backslash");
    await banner.waitFor();
    await tab.setViewportSize({ width: 390, height: 844 });
    await tab.getByTestId("editor-show-ui").waitFor({ state: "hidden" });
    assert(await banner.evaluate(el => el.scrollWidth <= el.clientWidth));
    assert((await canvas.boundingBox()).height > 100);
    await tab.screenshot({ path: capture + "/" + engine + "-gamut-mobile.png" });
    await tab.setViewportSize({ width: 2000, height: 1200 });
    await tab.locator(".layers:visible").waitFor();
    const initial = await canvas.boundingBox();
    await banner.getByRole("button", { name: "Dismiss" }).press("Enter");
    await banner.waitFor({ state: "hidden" });
    assert(await canvas.evaluate(c => c.matches(":focus")));
    assert((await canvas.boundingBox()).height > initial.height);
    assert.equal(await tab.evaluate(() => localStorage.getItem("wide-gamut-banner-dismissed")), "true");
    assert.equal(await tab.workers()[0].evaluate(() => self.viewportTestGraph().documentColorSpace), "display-p3");
    await tab.getByTestId("home").click();
    await tab.getByTestId("home-new-design").waitFor();
    await tab.getByTestId(/^tab-/).first().click();
    await canvas.waitFor();
    assert(await banner.isHidden());
    console.log(engine, "P3 backdrop preserved and notice dismissed");
  }, { persistent: true });
  const reference = JSON.parse(await readFile(capture + "/overlap-roots.json", "utf8"));
  const red = [255, 0, 0, 255], black = [0, 0, 0, 255];
  assert.deepEqual(reference.MULTIPLY, [red, black, black]);
  assert.deepEqual(reference.SCREEN, [red, [255, 0, 255, 255], [0, 255, 255, 255]]);
  await withPaintFixture(browser, engine, "roots", async (canvas, tab) => {
    assert(await tab.getByTestId("wide-gamut").isHidden());
    await tab.setViewportSize({ width: 1600, height: 1080 });
    const sample = c => {
      const ctx = c.getContext("2d"), { a, e, f } = ctx.getTransform();
      return [25, 75, 125].map(x => [...ctx.getImageData(e + x * a, f + 50 * a, 1, 1).data]);
    };
    const map = tab.locator(".minimap:visible canvas");
    for (const mode of ["MULTIPLY", "SCREEN"]) {
      if (mode === "SCREEN") {
        const idle = tab.locator('[data-revision="0"][aria-busy="false"]');
        await tab.locator(".layers button").first().click();
        await idle.waitFor();
        await canvas.evaluate(c => {
          const ctx = c.getContext("2d"), draw = ctx.drawImage;
          c.tileCount = 0;
          ctx.drawImage = function (image) {
            if (image.width === 512 && image.height === 512) c.tileCount++;
            return draw.apply(this, arguments);
          };
        });
        await tab.workers()[0].evaluate(() => {
          const graph = self.viewportTestGraph(), page = graph.getPages()[0];
          const front = graph.getChildren(page.id)[1];
          graph.updateNode(front.id, { blendMode: "SCREEN" });
          // Reach the tile threshold without changing the sampled area.
          for (let i = 0; i < 62; i++) graph.createNode("RECTANGLE", page.id, {
            x: 180 + i * 4, y: 0, width: 2, height: 2, fills: front.fills,
          });
        });
        await canvas.press("Escape");
        await idle.waitFor();
        assert(await canvas.evaluate(c => c.tileCount > 0));
      }
      const pixels = await canvas.evaluate(sample);
      assert.deepEqual(pixels, reference[mode]);
      assert.deepEqual(await map.evaluate(sample), reference[mode]);
      await canvas.screenshot({ path: capture + "/" + engine + "-roots-" + mode + ".png" });
      await tab.getByTestId(/^tab-/).first().hover();
      const thumbnail = tab.getByTestId("tabbar-preview").locator("img");
      const preview = await thumbnail.evaluate(async (image, width) => {
        await window.drawable(image);
        const canvas = document.createElement("canvas");
        canvas.width = image.naturalWidth;
        canvas.height = image.naturalHeight;
        const ctx = canvas.getContext("2d");
        ctx.drawImage(image, 0, 0);
        const scale = Math.min(800 / width, 450 / 100);
        return [25, 75, 125].map(x =>
          [...ctx.getImageData(400 + (x - width / 2) * scale, 225, 1, 1).data]);
      }, mode === "SCREEN" ? 426 : 150);
      assert.deepEqual(preview, reference[mode]);
      await tab.mouse.move(1, 1);
      await thumbnail.waitFor({ state: "detached" });
      console.log(engine, "top-level", mode, pixels);
    }
  });
}

async function paintGrain(browser, engine) {
  await withPaintFixture(browser, engine, "grain", async canvas => {
    const stats = await canvas.evaluate(c => {
      const ctx = c.getContext("2d"), { a, e, f } = ctx.getTransform();
      if (a !== 1) throw Error("Expected unit scale");
      const { data } = ctx.getImageData(e, f, 400, 400);
      const red = (x, y) => data[(y * 400 + x) * 4];
      const rows = Array.from({ length: 14 }, (_, y) =>
        new Set(Array.from({ length: 140 }, (_, x) => red(x + 130, y + 14))));
      const cols = Array.from({ length: 280 }, (_, x) =>
        new Set(Array.from({ length: 30 }, (_, y) => red(x + 60, y + 145))));
      return [rows.filter(s => s.size > 1).length, cols.filter(s => s.size > 1).length,
        red(200, 27) - red(200, 14), red(60, 160) - red(339, 160)];
    });
    console.log(engine, "grain", stats);
    assert.deepEqual(stats.slice(0, 2), [0, 0]);
    assert(stats[2] > 0 && stats[3] > 0);
  });
}

function shaderSamples(canvas) {
  return canvas.evaluate(c => {
    const ctx = c.getContext("2d"), { a, e, f } = ctx.getTransform();
    return [10, 32, 70, 92].map(x => [...ctx.getImageData(e + x * a, f + 10 * a, 1, 1).data]);
  });
}

async function paintShared(browser, engine) {
  await withPaintFixture(browser, engine, "shared", async (canvas, tab) => {
    const gpu = await tab.evaluate(async () => !!(await navigator.gpu?.requestAdapter()));
    const worker = tab.workers()[0];
    const ids = await worker.evaluate(() => self.viewportTestGraph().getPages().map(page => page.id));
    const sample = async index => {
      await tab.locator('[data-page="' + ids[index] + '"][data-revision="0"][data-dirty="false"][aria-busy="false"]').waitFor();
      const key = await worker.evaluate(id => {
        const graph = self.viewportTestGraph();
        return graph.getChildren(id)[0].fills[0].imageHash;
      }, ids[index]);
      const pixels = (await shaderSamples(canvas)).slice(0, 2);
      console.log(engine, "shared", index, key, JSON.stringify(pixels));
      return { key, pixels };
    };
    const before = await sample(0);
    await canvas.press("PageDown");
    const photo = await sample(1);
    assert.deepEqual(photo.pixels, [[0, 255, 0, 255], [0, 0, 255, 255]]);
    assert.equal(before.key === photo.key, !gpu);
    if (gpu) assert.notDeepEqual(before.pixels, photo.pixels);
    else assert.deepEqual(before.pixels, photo.pixels);
    await canvas.press("PageDown");
    const twin = await sample(2);
    assert.deepEqual(twin.pixels, before.pixels);
    assert.equal(twin.key === photo.key, !gpu);
    await canvas.press("PageUp");
    assert.deepEqual(await sample(1), photo);
    await canvas.press("PageUp");
    assert.deepEqual(await sample(0), before);
    const digests = await worker.evaluate(async () => {
      const graph = self.viewportTestGraph();
      return Promise.all(graph.getPages().map(async page => {
        const [card] = graph.getChildren(page.id);
        const bytes = graph.images.get(card.fills[0].imageHash);
        return [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))];
      }));
    });
    assert.deepEqual(digests[0], digests[2]);
    assert.equal(digests[0].join() !== digests[1].join(), gpu);
    const path = capture + "/" + engine + "-shared";
    await writeFile(path + ".json", JSON.stringify(digests));
    await tab.getByTestId("insert").click();
    await tab.locator('[data-revision="1"][aria-busy="false"]').waitFor();
    await tab.getByTestId("save").click();
    await tab.locator('[data-saved="1"][aria-busy="false"]').waitFor();
    const pending = tab.waitForEvent("download");
    await tab.getByRole("link", { name: "Download FIG" }).click();
    await (await pending).saveAs(path + ".fig");
  }, { persistent: true });
}

// Shaders and ordinary images can share stored bytes on one page.
async function paintMix(browser, engine) {
  const seen = {};
  let gpu;
  const saved = engine + "-mix-saved";
  for (const name of ["apart", "mix", saved]) {
    await withPaintFixture(browser, engine, name, async (canvas, tab) => {
      gpu = await tab.evaluate(async () => !!(await navigator.gpu?.requestAdapter()));
      assert.equal(await tab.locator(".layers button").count(), 7, engine + " " + name + " layers");
      const read = () => canvas.evaluate(c => {
        const ctx = c.getContext("2d"), { a, e, f } = ctx.getTransform();
        // Stay a pixel inside each 40 by 20 layer.
        return Array.from({ length: 7 }, (_, i) => [...ctx.getImageData(
          Math.round(e + (60 * i + 1) * a), Math.round(f + a), Math.round(38 * a), Math.round(18 * a)).data]);
      });
      seen[name] = await read();
      // An edit redraws the page. Undo must bring back the same pixels.
      await tab.getByTestId("insert").click();
      await tab.locator('[data-revision="1"][aria-busy="false"]').waitFor();
      await tab.getByTestId("undo").click();
      await tab.locator('[data-revision="2"][aria-busy="false"]').waitFor();
      await tab.waitForFunction(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done(true)))));
      const again = await read();
      for (const [i, pixels] of again.entries())
        assert(pixels.join() === seen[name][i].join(), [engine, name, "layer", i, "after undo"].join(" "));
      if (name !== "mix") return;
      await tab.getByTestId("save").click();
      await tab.locator('[data-saved="2"][aria-busy="false"]').waitFor();
      const pending = tab.waitForEvent("download");
      await tab.getByRole("link", { name: "Download FIG" }).click();
      await (await pending).saveAs(capture + "/overlap-" + saved + ".fig");
    }, { persistent: true });
  }
  const [photo, aurora, swirl, twin, wave, bent, last] = seen.mix.map(pixels => pixels.join());
  console.log(engine, "mixed shaders and images", gpu, seen.mix.map(pixels => pixels.slice(0, 4)));
  assert.deepEqual([seen.mix[0].slice(0, 4), seen.mix[0].slice(-4)], [[0, 255, 0, 255], [0, 0, 255, 255]]);
  assert(last === photo, engine + " last photo");
  assert(twin === aurora, engine + " twin Aurora");
  assert.equal(aurora !== photo, gpu, engine + " Aurora");
  assert.equal(swirl !== photo && swirl !== aurora, gpu, engine + " Swirl");
  // The wave bends a red layer. Without WebGPU its saved frame shows instead.
  if (gpu) assert.deepEqual(seen.mix[4].slice(1, 3), [0, 0], engine + " wave");
  else assert(wave === photo, engine + " saved wave");
  assert.equal(bent !== photo && bent !== wave, gpu, engine + " bent photo");
  for (const name of ["apart", saved]) for (const [i, pixels] of seen.mix.entries())
    assert(pixels.join() === seen[name][i].join(), [engine, "layer", i, "differs in", name].join(" "));
}

// Saving layers with equal shader frames must not add layers or mix up opacity.
async function paintTwins(browser, engine) {
  let name = "twins", first, stored;
  for (let round = 0; round < 4; round++) {
    await withPaintFixture(browser, engine, name, async (canvas, tab) => {
      const layers = async () => [await tab.locator(".layers button").allInnerTexts(),
        // Nested leftovers only show in the node count.
        (await tab.locator(".inspector").innerText()).match(/(\d+) nodes/)[1],
        // Sample the middle of each twin.
        await canvas.evaluate(c => {
          const ctx = c.getContext("2d"), { a, e, f } = ctx.getTransform();
          return [20, 80, 140].map(x => [...ctx.getImageData(Math.round(e + x * a), Math.round(f + 10 * a), 1, 1).data]);
        })];
      const page = index => tab.locator("#page").filter({ hasText: ["Page 1", "Saved", "Parts"][index] }).waitFor();
      const idle = tab.locator('[aria-busy="false"][data-page]');
      const seen = [await layers()];
      await canvas.press("PageDown");
      await page(1);
      await idle.waitFor();
      seen.push(await layers());
      await canvas.press("PageDown");
      await page(2);
      await idle.waitFor();
      seen.push(await layers());
      console.log(engine, "equal shader frames", round, JSON.stringify(seen));
      first ??= seen;
      assert.deepEqual(first[0][0].map(text => text.trim()), ["Twin 0", "Twin 1", "Twin 2"]);
      assert.equal(new Set(first[0][2].map(String)).size, 3, engine + " twin opacity");
      assert.deepEqual(seen, first, engine + " after " + round + " saves");
      await canvas.press("PageUp");
      await page(1);
      await idle.waitFor();
      await canvas.press("PageUp");
      await page(0);
      await idle.waitFor();
      await tab.getByTestId("insert").click();
      await tab.locator('[data-revision="1"][aria-busy="false"]').waitFor();
      await tab.getByTestId("undo").click();
      await tab.locator('[data-revision="2"][aria-busy="false"]').waitFor();
      await tab.getByTestId("save").click();
      await tab.locator('[data-saved="2"][aria-busy="false"]').waitFor();
      const pending = tab.waitForEvent("download");
      await tab.getByRole("link", { name: "Download FIG" }).click();
      name = engine + "-twins-" + round;
      await (await pending).saveAs(capture + "/overlap-" + name + ".fig");
      // Saving the same frames again must not store more pictures.
      const file = await readFile(capture + "/overlap-" + name + ".fig", "latin1");
      const pictures = [...new Set(file.match(/images\/[0-9a-f]{40}/g))].sort();
      console.log(engine, "stored pictures", pictures.length);
      stored ??= pictures;
      assert.deepEqual(pictures, stored, engine + " pictures after " + round + " saves");
    }, { persistent: true });
  }
}

// A shader effect distorts the frame of the layer's own shader fill.
async function paintLayered(browser, engine) {
  let name = "layered", first;
  for (let round = 0; round < 2; round++) {
    await withPaintFixture(browser, engine, name, async (canvas, tab) => {
      const gpu = await tab.evaluate(async () => !!(await navigator.gpu?.requestAdapter()));
      assert.equal(await tab.locator(".layers button").count(), 3, engine + " layered count");
      const seen = await canvas.evaluate(c => {
        const ctx = c.getContext("2d"), { a, e, f } = ctx.getTransform();
        return [0, 1, 2].map(i => [...ctx.getImageData(
          Math.round(e + (60 * i + 1) * a), Math.round(f + a), Math.round(38 * a), Math.round(18 * a)).data]);
      });
      const [bent, plain, white] = seen.map(String), poster = [0, 255, 0, 255];
      console.log(engine, "layered shaders", round, gpu, seen.map(pixels => pixels.slice(0, 4)));
      if (gpu) {
        assert.equal(new Set([bent, plain, white]).size, 3, engine + " layered shaders");
        assert.notDeepEqual(seen[0].slice(0, 4), poster, engine + " used the old fill");
        assert.notDeepEqual(seen[1].slice(0, 4), poster);
      } else {
        assert(bent === plain, engine + " fallback");
        assert.deepEqual(seen[0].slice(0, 4), poster);
      }
      first ??= seen;
      for (const [i, pixels] of seen.entries()) assert(String(pixels) === String(first[i]), engine + " saved layer " + i);
      // A saved wave stays when its fill cannot be drawn. A photo that shares
      // its effect's image keeps its pixels, undistorted.
      for (const [key, page] of [["PageDown", "Kept"], ["PageDown", "Photo"], ["PageUp", "Kept"], ["PageUp", "Page 1"]]) {
        await canvas.press(key);
        await tab.locator("#page").filter({ hasText: page }).waitFor();
        await tab.locator('[aria-busy="false"][data-page]').waitFor();
        if (page !== "Page 1") assert.deepEqual((await shaderSamples(canvas)).slice(0, 2),
          [[0, 255, 0, 255], [0, 0, 255, 255]], engine + " " + page + " " + round);
      }
      await tab.getByTestId("insert").click();
      await tab.locator('[data-revision="1"][aria-busy="false"]').waitFor();
      await tab.getByTestId("undo").click();
      await tab.locator('[data-revision="2"][aria-busy="false"]').waitFor();
      await tab.getByTestId("save").click();
      await tab.locator('[data-saved="2"][aria-busy="false"]').waitFor();
      const pending = tab.waitForEvent("download");
      await tab.getByRole("link", { name: "Download FIG" }).click();
      name = engine + "-layered-saved";
      await (await pending).saveAs(capture + "/overlap-" + name + ".fig");
    }, { persistent: true });
  }
}

// Each visible effect on a layer distorts what the one before it drew.
async function paintStacked(browser, engine) {
  let name = "stacked", first;
  for (let round = 0; round < 3; round++) {
    await withPaintFixture(browser, engine, name, async (canvas, tab) => {
      const gpu = await tab.evaluate(async () => !!(await navigator.gpu?.requestAdapter()));
      const layers = async count => [await tab.locator(".layers button").allInnerTexts(),
        ...await canvas.evaluate((c, count) => {
          const ctx = c.getContext("2d"), { a, e, f } = ctx.getTransform();
          return Array.from({ length: count }, (_, i) => String(ctx.getImageData(
            Math.round(e + (60 * i + 1) * a), Math.round(f + a), Math.round(38 * a), Math.round(18 * a)).data));
        }, count)];
      const seen = [await layers(5)];
      for (const [key, page, count] of [["PageDown", "Kept", 1], ["PageDown", "Shared", 1],
        ["PageDown", "Left over", 4], ["PageUp", "Shared", 1], ["PageUp", "Kept", 1], ["PageUp", "Page 1", 5]]) {
        await canvas.press(key);
        await tab.locator("#page").filter({ hasText: page }).waitFor();
        await tab.locator('[aria-busy="false"][data-page]').waitFor();
        // The writer keeps one effect per picture, so a saved Shared layer loses one.
        if (page === "Shared" && round) continue;
        if (count === 1) assert.deepEqual((await shaderSamples(canvas)).slice(0, 2),
          [[0, 255, 0, 255], [0, 0, 255, 255]], engine + " " + page + " " + round);
        if (page === "Kept") assert.deepEqual(await tab.workers()[0].evaluate(() => {
          const graph = self.viewportTestGraph();
          return graph.getChildren(graph.getPages().find(({ name }) => name === "Kept").id)
            .map(node => node.effects.map(effect => self.testShaderOfEffect(node, effect).preset));
        }), [["Ascii", "WaveDistortion"].map(type => ({ components: [{ type }] }))], engine + " both effects " + round);
        seen.push(await layers(count));
      }
      const [names, once, twice, partly] = seen[0];
      console.log(engine, "stacked effects", round, gpu, once !== twice, once === partly, JSON.stringify(seen.map(page => page[0])));
      assert.deepEqual(names.map(text => text.trim()), ["Once", "Twice", "One hidden", "Two waves", "Copy"]);
      assert(once === partly, engine + " drew a hidden effect");
      assert.equal(once !== twice, gpu, engine + " second wave");
      first ??= seen;
      const kept = first.filter(page => !round || page[0][0].trim() !== "Shared");
      assert.equal(seen.length, kept.length);
      for (const [i, page] of seen.entries()) for (const [j, value] of page.entries())
        assert(String(value) === String(kept[i][j]), engine + " saved page " + i + " item " + j + " round " + round);
      await tab.getByTestId("insert").click();
      await tab.locator('[data-revision="1"][aria-busy="false"]').waitFor();
      await tab.getByTestId("undo").click();
      await tab.locator('[data-revision="2"][aria-busy="false"]').waitFor();
      await tab.getByTestId("save").click();
      await tab.locator('[data-saved="2"][aria-busy="false"]').waitFor();
      const pending = tab.waitForEvent("download");
      await tab.getByRole("link", { name: "Download FIG" }).click();
      name = engine + "-stacked-" + round;
      await (await pending).saveAs(capture + "/overlap-" + name + ".fig");
    }, { persistent: true });
  }
}

// A shader effect takes in a layer's strokes, fills and inner shadow. Its drop
// shadow stays around the frame.
async function paintAround(browser, engine) {
  let name = "around", first;
  for (let round = 0; round < 2; round++) {
    await withPaintFixture(browser, engine, name, async (canvas, tab) => {
      const gpu = await tab.evaluate(async () => !!(await navigator.gpu?.requestAdapter()));
      const names = (await tab.locator(".layers button").allInnerTexts()).map(text => text.trim());
      const [inside, below] = await canvas.evaluate(c => {
        const ctx = c.getContext("2d"), { a, e, f } = ctx.getTransform();
        const read = (y, height) => [0, 1, 2, 3].map(i => [0, 50].map(top => String(ctx.getImageData(
          Math.round(e + (60 * i + 1) * a), Math.round(f + (top + y) * a), Math.round(38 * a), Math.round(height * a)).data)));
        return [read(1, 18), read(21, 8)];
      });
      console.log(engine, "effects around a shader", round, gpu, inside.map(([bent, plain]) => bent !== plain), JSON.stringify(names));
      assert.deepEqual(names, ["Stroke bent", "Stroke", "Shadow bent", "Shadow", "Tinted bent", "Tinted", "Shader stroke bent", "Shader stroke"]);
      for (const [i, [bent, plain]] of inside.entries()) assert.equal(bent !== plain, gpu, engine + " bent layer " + i);
      for (const [i, [bent, plain]] of below.entries()) assert(bent === plain, engine + " below layer " + i);
      assert.equal(new Set(below.map(String)).size, 2, engine + " drop shadow");
      first ??= [inside, below];
      assert(String([inside, below]) === String(first), engine + " saved effects around a shader");
      await tab.getByTestId("insert").click();
      await tab.locator('[data-revision="1"][aria-busy="false"]').waitFor();
      await tab.getByTestId("undo").click();
      await tab.locator('[data-revision="2"][aria-busy="false"]').waitFor();
      await tab.getByTestId("save").click();
      await tab.locator('[data-saved="2"][aria-busy="false"]').waitFor();
      const pending = tab.waitForEvent("download");
      await tab.getByRole("link", { name: "Download FIG" }).click();
      name = engine + "-around-saved";
      await (await pending).saveAs(capture + "/overlap-" + name + ".fig");
    }, { persistent: true });
  }
}

// A hidden photo can share its image with the effect's saved frame. Drawing a
// new frame would replace the photo in the file.
async function paintHiddenPhoto(browser, engine) {
  const pictures = async name => [...new Set((await readFile(capture + "/overlap-" + name + ".fig", "latin1")).match(/images\/[0-9a-f]{40}/g))];
  await withPaintFixture(browser, engine, "veiled", async (canvas, tab) => {
    assert.deepEqual((await shaderSamples(canvas)).slice(0, 2), [[0, 255, 0, 255], [0, 0, 255, 255]], engine + " hidden photo");
    await tab.getByTestId("insert").click();
    await tab.locator('[data-revision="1"][aria-busy="false"]').waitFor();
    await tab.getByTestId("save").click();
    await tab.locator('[data-saved="1"][aria-busy="false"]').waitFor();
    const pending = tab.waitForEvent("download");
    await tab.getByRole("link", { name: "Download FIG" }).click();
    await (await pending).saveAs(capture + "/overlap-" + engine + "-veiled-saved.fig");
    const photo = await pictures("veiled");
    assert.equal(photo.length, 1);
    assert.deepEqual(await pictures(engine + "-veiled-saved"), photo, engine + " lost a hidden photo");
  }, { persistent: true });
}

// A distorted shape keeps its own outline.
async function paintOutlines(browser, engine) {
  let name = "outlines", first;
  for (let round = 0; round < 2; round++) {
    await withPaintFixture(browser, engine, name, async (canvas, tab) => {
      const gpu = await tab.evaluate(async () => !!(await navigator.gpu?.requestAdapter()));
      const nodes = (await tab.locator(".inspector").innerText()).match(/(\d+) nodes/)[1];
      const shapes = await canvas.evaluate(c => {
        const ctx = c.getContext("2d"), { a, e, f } = ctx.getTransform();
        return [0, 1, 2, 3].map(i => [5, 55].map(y => [...ctx.getImageData(
          Math.round(e + (60 * i + 10) * a), Math.round(f + y * a), Math.round(40 * a), Math.round(40 * a)).data]));
      });
      // The wave can pull empty space into a shape, but draws nothing outside it.
      const ground = (pixels, i) => pixels[i] > 250 && pixels[i + 1] > 250 && pixels[i + 2] > 250;
      const compare = shapes.map(([bent, plain]) => {
        let outline = 0, moved = 0, empty = 0;
        for (let i = 0; i < plain.length; i += 4) {
          if (ground(plain, i)) empty++;
          if (ground(plain, i) && Math.min(bent[i], bent[i + 1], bent[i + 2]) < 230) outline++;
          else if (Math.abs(bent[i + 1] - plain[i + 1]) > 200) moved++;
        }
        return { outline, moved, empty };
      });
      console.log(engine, "distorted shapes", round, gpu, nodes, JSON.stringify(compare));
      for (const [i, { outline, moved, empty }] of compare.entries()) {
        assert(empty > 100, engine + " shape " + i);
        assert.equal(outline, 0, engine + " outline " + i);
        assert.equal(moved > 0, gpu, engine + " wave " + i);
      }
      first ??= [nodes, shapes];
      assert(String([nodes, shapes]) === String(first), engine + " saved shapes");
      for (const [key, page] of [["PageDown", "Torn"], ["PageUp", "Page 1"]]) {
        await canvas.press(key);
        await tab.locator("#page").filter({ hasText: page }).waitFor();
        await tab.locator('[aria-busy="false"][data-page]').waitFor();
        if (page === "Torn") assert.deepEqual((await shaderSamples(canvas)).slice(0, 2),
          [[0, 255, 0, 255], [0, 0, 255, 255]], engine + " missing region image " + round);
      }
      await tab.getByTestId("insert").click();
      await tab.locator('[data-revision="1"][aria-busy="false"]').waitFor();
      await tab.getByTestId("undo").click();
      await tab.locator('[data-revision="2"][aria-busy="false"]').waitFor();
      await tab.getByTestId("save").click();
      await tab.locator('[data-saved="2"][aria-busy="false"]').waitFor();
      const pending = tab.waitForEvent("download");
      await tab.getByRole("link", { name: "Download FIG" }).click();
      name = engine + "-outlines-saved";
      await (await pending).saveAs(capture + "/overlap-" + name + ".fig");
    }, { persistent: true });
  }
}

// An effect on a frame or group distorts everything inside it.
async function paintBoxes(browser, engine) {
  let name = "boxes", first;
  for (let round = 0; round < 2; round++) {
    await withPaintFixture(browser, engine, name, async (canvas, tab) => {
      const gpu = await tab.evaluate(async () => !!(await navigator.gpu?.requestAdapter()));
      const nodes = (await tab.locator(".inspector").innerText()).match(/(\d+) nodes/)[1];
      const boxes = await canvas.evaluate(c => {
        const ctx = c.getContext("2d"), { a, e, f } = ctx.getTransform();
        return [10, 90, 170].map(x => [10, 80].map(y => [...ctx.getImageData(
          Math.round(e + (x - 5) * a), Math.round(f + (y - 5) * a), Math.round(70 * a), Math.round(50 * a)).data]));
      });
      const white = (pixels, i) => pixels[i] > 250 && pixels[i + 1] > 250 && pixels[i + 2] > 250;
      const compare = boxes.map(([bent, plain]) => {
        let outside = 0, moved = 0;
        for (let i = 0; i < plain.length; i += 4) {
          const change = Math.max(...[0, 1, 2].map(n => Math.abs(bent[i + n] - plain[i + n])));
          if (white(plain, i) && Math.min(bent[i], bent[i + 1], bent[i + 2]) < 230) outside++;
          else if (change > 200) moved++;
        }
        return { outside, moved };
      });
      console.log(engine, "distorted boxes", round, gpu, nodes, JSON.stringify(compare));
      for (const [i, { outside, moved }] of compare.entries()) {
        assert.equal(outside, 0, engine + " drew outside box " + i);
        assert.equal(moved > 0, gpu, engine + " box " + i);
      }
      first ??= [nodes, boxes];
      assert(String([nodes, boxes]) === String(first), engine + " saved boxes");
      for (const [key, page] of [["PageDown", "Missing"], ["PageDown", "Nested"], ["PageDown", "Masked"],
        ["PageUp", "Nested"], ["PageUp", "Missing"], ["PageUp", "Page 1"]]) {
        await canvas.press(key);
        await tab.locator("#page").filter({ hasText: page }).waitFor();
        await tab.locator('[aria-busy="false"][data-page]').waitFor();
        if (page !== "Page 1") assert.deepEqual((await shaderSamples(canvas)).slice(0, 2),
          [[0, 255, 0, 255], [0, 0, 255, 255]], engine + " " + page + " " + round);
      }
      await tab.getByTestId("insert").click();
      await tab.locator('[data-revision="1"][aria-busy="false"]').waitFor();
      await tab.getByTestId("undo").click();
      await tab.locator('[data-revision="2"][aria-busy="false"]').waitFor();
      await tab.getByTestId("save").click();
      await tab.locator('[data-saved="2"][aria-busy="false"]').waitFor();
      const pending = tab.waitForEvent("download");
      await tab.getByRole("link", { name: "Download FIG" }).click();
      name = engine + "-boxes-saved";
      await (await pending).saveAs(capture + "/overlap-" + name + ".fig");
    }, { persistent: true });
  }
}

// Text and auto layout frames distort in place.
async function paintWording(browser, engine) {
  let name = "wording", first;
  for (let round = 0; round < 2; round++) {
    await withPaintFixture(browser, engine, name, async (canvas, tab) => {
      const gpu = await tab.evaluate(async () => !!(await navigator.gpu?.requestAdapter()));
      const nodes = (await tab.locator(".inspector").innerText()).match(/(\d+) nodes/)[1];
      const columns = await canvas.evaluate(c => {
        const ctx = c.getContext("2d"), { a, e, f } = ctx.getTransform();
        return [0, 130].map(x => [[0, 50], [50, 110]].map(([y, height]) => [...ctx.getImageData(
          Math.round(e + x * a), Math.round(f + y * a), Math.round(130 * a), Math.round(height * a)).data]));
      });
      const [bent, plain] = columns;
      const compare = plain.map((pixels, i) => {
        let ink = 0, moved = 0, outside = 0;
        for (let p = 0; p < pixels.length; p += 4) {
          if (pixels[p + 2] < 100) ink++;
          if ([0, 1, 2].some(n => Math.abs(pixels[p + n] - bent[i][p + n]) > 200)) moved++;
          if (Math.min(...pixels.slice(p, p + 3)) > 250 && Math.min(...bent[i].slice(p, p + 3)) < 200) outside++;
        }
        return { ink, moved, outside };
      });
      // The plain column's hash shows whether attaching a renderer moved its layout.
      const plainHash = [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(plain))))]
        .slice(0, 6).map(byte => byte.toString(16).padStart(2, "0")).join("");
      console.log(engine, "distorted wording", round, gpu, nodes, plainHash, JSON.stringify(compare));
      for (const [i, { ink, moved, outside }] of compare.entries()) {
        assert(ink > 100, engine + " missing layer " + i);
        assert.equal(moved > 0, gpu, engine + " wording " + i);
        assert.equal(outside, 0, engine + " drew outside wording " + i);
      }
      first ??= [nodes, columns];
      assert(String([nodes, columns]) === String(first), engine + " saved wording");
      let chinese = 0;
      for (const [key, page] of [["PageDown", "Font"], ["PageDown", "Symbol"], ["PageDown", "Emoji"], ["PageDown", "Snow"], ["PageDown", "Arabic"], ["PageDown", "Chinese"],
        ["PageUp", "Arabic"], ["PageDown", "Chinese"], ["PageUp", "Arabic"], ["PageUp", "Snow"], ["PageUp", "Emoji"], ["PageUp", "Symbol"], ["PageUp", "Font"], ["PageUp", "Page 1"]]) {
        await canvas.press(key);
        await tab.locator("#page").filter({ hasText: page }).waitFor();
        await tab.locator('[aria-busy="false"][data-page]').waitFor();
        if (["Chinese", "Snow"].includes(page)) {
          const [tops, bent] = await canvas.evaluate(c => {
            const ctx = c.getContext("2d"), { a, e, f } = ctx.getTransform();
            const row = y => String(ctx.getImageData(Math.round(e + 182 * a), Math.round(f + y * a), Math.round(36 * a), 1).data);
            const bent = row(12) !== row(30);
            const column = ctx.getImageData(Math.round(e + 35 * a), Math.round(f), 1, Math.round(100 * a)).data;
            for (let y = 0; y < column.length / 4; y++) if (column[y * 4] < 100) return [Math.round(y / a), bent];
          });
          console.log(engine, "photo below text", page, key, round, tops, bent);
          assert.equal(bent, gpu && page === "Snow", engine + " wave beside " + page);
          // Core lays Chinese out again on a second visit, but saves the original.
          if (page === "Snow") assert.equal(tops, 23, engine + " moved " + page);
          else assert.equal(tops, chinese++ ? 24 : 60, engine + " moved " + page + " " + chinese);
        } else if (page === "Emoji") {
          const [bent, plain] = await canvas.evaluate(c => {
            const ctx = c.getContext("2d"), { a, e, f } = ctx.getTransform();
            return [0, 60].map(x => [...ctx.getImageData(Math.round(e + x * a), Math.round(f), Math.round(60 * a), Math.round(50 * a)).data]);
          });
          const yellow = data => data.reduce((sum, value, i) => sum + (i % 4 === 0 && value > 200 && data[i + 1] > 130 && data[i + 2] < 120), 0);
          const moved = bent.reduce((sum, value, i) => sum + (Math.abs(value - plain[i]) > 100), 0);
          await canvas.screenshot({ path: capture + "/" + engine + "-wavy-emoji.png" });
          console.log(engine, "wavy emoji", key, round, yellow(bent), yellow(plain), moved);
          assert(yellow(plain) > 300, engine + " plain emoji");
          if (gpu) assert(yellow(bent) > yellow(plain) / 2, engine + " wavy emoji");
          assert(moved > 20, engine + " wave over emoji");
        } else if (page !== "Page 1") assert.deepEqual((await shaderSamples(canvas)).slice(0, 2),
          [[0, 255, 0, 255], [0, 0, 255, 255]], engine + " " + page + " " + round);
      }
      await tab.getByTestId("insert").click();
      await tab.locator('[data-revision="1"][aria-busy="false"]').waitFor();
      await tab.getByTestId("undo").click();
      await tab.locator('[data-revision="2"][aria-busy="false"]').waitFor();
      await tab.getByTestId("save").click();
      await tab.locator('[data-saved="2"][aria-busy="false"]').waitFor();
      const pending = tab.waitForEvent("download");
      await tab.getByRole("link", { name: "Download FIG" }).click();
      name = engine + "-wording-saved";
      await (await pending).saveAs(capture + "/overlap-" + name + ".fig");
    }, { persistent: true });
  }
}

// Visiting a page with another weight must not mark text on the first page as
// edited, which would save it at a new size.
async function paintRetry(browser, engine) {
  let name = "retry";
  for (let round = 0; round < 2; round++) {
    await withPaintFixture(browser, engine, name, async (canvas, tab) => {
      const price = () => tab.workers()[0].evaluate(() => {
        const { source } = [...self.viewportTestGraph().getAllNodes()].find(node => node.name === "Price");
        return { edited: source.editedFields, height: source.fig.rawSize.y };
      });
      if (!round) {
        await canvas.press("PageDown");
        await tab.locator("#page").filter({ hasText: "Bold" }).waitFor();
        await tab.locator('[aria-busy="false"][data-page]').waitFor();
      }
      await tab.getByTestId("insert").click();
      await tab.locator('[data-revision="1"][aria-busy="false"]').waitFor();
      const text = await price();
      console.log(engine, "text beside a new weight", round, JSON.stringify(text));
      assert.deepEqual(text, { edited: [], height: 60 }, engine + " edited text " + round);
      if (round) return;
      await tab.getByTestId("save").click();
      await tab.locator('[data-saved="1"][aria-busy="false"]').waitFor();
      const pending = tab.waitForEvent("download");
      await tab.getByRole("link", { name: "Download FIG" }).click();
      name = engine + "-retry-saved";
      await (await pending).saveAs(capture + "/overlap-" + name + ".fig");
    }, { persistent: true });
  }
}

// Effects run in order with their default settings.
async function paintFillKinds(browser, engine) {
  let name = "fills", first;
  for (let round = 0; round < 2; round++) {
    await withPaintFixture(browser, engine, name, async (canvas, tab) => {
      const requests = [];
      tab.on("request", request => { if (!/^(blob|data):/.test(request.url()) && new URL(request.url()).hostname !== "127.0.0.1") requests.push(request.url()); });
      const gpu = await tab.evaluate(async () => !!(await navigator.gpu?.requestAdapter()));
      const cards = await canvas.evaluate(c => {
        const ctx = c.getContext("2d"), { a, e, f } = ctx.getTransform();
        return [0, 1, 2, 3].map(i => [2, 37].map(x =>
          [...ctx.getImageData(Math.round(e + (60 * i + x) * a), Math.round(f + 10 * a), 1, 1).data].slice(0, 3)));
      });
      console.log(engine, "fills", round, gpu, JSON.stringify(cards));
      const near = (got, want) => got.flat().every((value, i) => Math.abs(value - want.flat()[i]) <= 6);
      const poster = [[0, 255, 0], [0, 0, 255]];
      if (gpu) {
        // The pinned library turns a setting's #ff0000 into this in every browser.
        assert(near(cards[0], [[234, 51, 35], [234, 51, 35]]), engine + " solid fill");
        assert(near(cards[1], [[0, 0, 0], [0, 0, 0]]), engine + " stacked fill");
        assert(cards[2][0][0] < 80 && cards[2][1][0] > 200, engine + " gradient stops");
      } else for (const card of cards.slice(0, 3)) assert(near(card, poster), engine + " fallback");
      assert(near(cards[3], poster), engine + " refused fill");
      first ??= cards;
      assert.deepEqual(cards, first, engine + " saved fills");
      const pages = round ? [] : ["Fills 1", "Fills 2", "Fills 3", "Fills 4"];
      // The library follows the mouse anywhere in the window, even mid-draw.
      await tab.evaluate(() => {
        self.testMoves = setInterval(() => window.dispatchEvent(new MouseEvent("mousemove", { clientX: 600, clientY: 500 })));
      });
      for (const page of pages) {
        await canvas.press("PageDown");
        await tab.locator("#page").filter({ hasText: page }).waitFor();
        await tab.locator('[aria-busy="false"][data-page]').waitFor();
        const missing = await tab.workers()[0].evaluate(async page => {
          const graph = self.viewportTestGraph(), names = [];
          for (const node of graph.getChildren(graph.getPages().find(({ name }) => name === page).id)) {
            const bytes = graph.images.get(node.fills[0].imageHash);
            const picture = bytes && await createImageBitmap(new Blob([bytes]));
            const ctx = new OffscreenCanvas(160, 100).getContext("2d");
            if (picture) ctx.drawImage(picture, 0, 0);
            if (!ctx.getImageData(0, 0, 160, 100).data.some(Boolean)) names.push(node.name);
          }
          return names;
        }, page);
        console.log(engine, page, "fills not drawn", ...missing);
        if (gpu) assert.deepEqual(missing, [], engine + " " + page);
      }
      await tab.evaluate(() => clearInterval(self.testMoves));
      assert.deepEqual(requests, [], engine + " loaded something for a fill");
      for (const page of ["Page 1", ...pages].slice(0, -1).reverse()) {
        await canvas.press("PageUp");
        await tab.locator("#page").filter({ hasText: page }).waitFor();
        await tab.locator('[aria-busy="false"][data-page]').waitFor();
      }
      await tab.getByTestId("insert").click();
      await tab.locator('[data-revision="1"][aria-busy="false"]').waitFor();
      await tab.getByTestId("undo").click();
      await tab.locator('[data-revision="2"][aria-busy="false"]').waitFor();
      await tab.getByTestId("save").click();
      await tab.locator('[data-saved="2"][aria-busy="false"]').waitFor();
      const pending = tab.waitForEvent("download");
      await tab.getByRole("link", { name: "Download FIG" }).click();
      name = engine + "-fills-saved";
      await (await pending).saveAs(capture + "/overlap-" + name + ".fig");
    }, { persistent: true });
  }
}

async function paintFaces(browser, engine, fixture = "faces") {
  const want = await readFile(capture + "/overlap-" + fixture + ".rgba");
  let name = fixture;
  for (let round = 0; round < 2; round++) {
    fontRequests.length = 0;
    await withPaintFixture(browser, engine, name, async (canvas, tab) => {
      // Styles that share a file ask for it once, and every file is there.
      assert.deepEqual([...fontRequests].sort(), [
        ...fixture === "faces" ? ["CaveatVariable.woff2 200", "InterVariable-Italic.ttf 200"] : [], "Inter-SemiBold.ttf 200",
        "InterVariable.ttf 200", "NotoNaskhArabic-Regular.ttf 200",
        "OpenPencilEmojiMetrics-Regular.ttf 200"].sort(), engine + " font files round " + round);
      const got = await canvas.evaluate(c => {
        const ctx = c.getContext("2d"), { a, e, f } = ctx.getTransform();
        if (a !== 1) throw Error("Expected unit scale");
        return [...ctx.getImageData(Math.round(e), Math.round(f), 850, 340).data];
      });
      const lines = Array.from({ length: 7 }, (_, line) => {
        let wrong = 0, dark = 0;
        for (let i = line * 48 * 850 * 4; i < (line + 1) * 48 * 850 * 4; i += 4) {
          if (Math.abs(got[i] - want[i]) > 8) wrong++;
          if (want[i] < 128) dark++;
        }
        return [wrong, dark];
      });
      console.log(engine, fixture, round, JSON.stringify(lines));
      for (const [line, [wrong, dark]] of lines.entries()) {
        assert(dark > 200, engine + " reference line " + line);
        assert.equal(wrong, 0, engine + " face on line " + line + " round " + round);
      }
      await canvas.screenshot({ path: capture + "/" + engine + "-" + fixture + ".png" });
      if (fixture === "loose") {
        const { x, y } = await canvas.evaluate(c => {
          const { e, f } = c.getContext("2d").getTransform();
          return { x: e + 550, y: f + 70 };
        });
        const label = await tab.workers()[0].evaluate(() => {
          const graph = self.viewportTestGraph();
          return graph.getChildren(graph.getPages()[0].id).find(n => n.name === "loose 1").id;
        });
        await canvas.click({ position: { x, y } });
        await tab.locator(`[data-selection="${label}"][aria-busy="false"]`).waitFor();
        if (!round) {
          const box = await canvas.boundingBox();
          await tab.mouse.move(box.x + x, box.y + y);
          await tab.mouse.down();
          await tab.mouse.move(box.x + x + 40, box.y + y + 24, { steps: 5 });
          await tab.mouse.up();
          await tab.locator('[data-revision="1"][aria-busy="false"]').waitFor();
          const moved = await tab.workers()[0].evaluate(id => {
            const { x, y } = self.viewportTestGraph().getNode(id);
            return [x, y];
          }, label);
          assert.deepEqual(moved, [50, 72]);
        }
      }
      if (fixture !== "loose" || round) await tab.getByTestId("insert").click();
      await tab.locator('[data-revision="1"][aria-busy="false"]').waitFor();
      await tab.getByTestId("undo").click();
      await tab.locator('[data-revision="2"][aria-busy="false"]').waitFor();
      await tab.getByTestId("save").click();
      await tab.locator('[data-saved="2"][aria-busy="false"]').waitFor();
      const pending = tab.waitForEvent("download");
      await tab.getByRole("link", { name: "Download FIG" }).click();
      name = engine + "-" + fixture + "-saved";
      await (await pending).saveAs(capture + "/overlap-" + name + ".fig");
    }, { persistent: true });
  }
}

async function snappedText(browser, engine) {
  const ref = await readFile(capture + "/overlap-snapped.rgba");
  await withPaintFixture(browser, engine, "snapped", async (canvas, tab) => {
    const [left, top] = await canvas.evaluate(c => {
      const { e, f } = c.getContext("2d").getTransform(), box = c.getBoundingClientRect();
      return [box.left + e, box.top + f];
    });
    for (const [x, y, revision] of [[300, 50, 1], [630, 150, 2]]) {
      await tab.mouse.move(left + x, top + y);
      await tab.mouse.down();
      await tab.mouse.move(left + x + 30, top + y + 22, { steps: 5 });
      await tab.mouse.up();
      await tab.locator(`[data-revision="${revision}"][aria-busy="false"]`).waitFor();
    }
    await tab.mouse.move(left + 900, top + 360);
    await canvas.press("Escape");
    await tab.locator('[data-selection=""][aria-busy="false"]').waitFor();
    const positions = await tab.workers()[0].evaluate(() => {
      const g = self.viewportTestGraph();
      return g.getChildren(g.getPages()[0].id).slice(1).map(n => [n.x, n.y]);
    });
    assert.deepEqual(positions, [[251, 43], [581, 140]]);
    const got = await canvas.evaluate(c => {
      const ctx = c.getContext("2d"), { e, f } = ctx.getTransform();
      return [...ctx.getImageData(Math.round(e), Math.round(f), 850, 340).data];
    });
    const wrong = [0, 0];
    for (let i = 0; i < 850 * 340; i++)
      if (Math.abs(got[4 * i] - ref[4 * i]) > 8) wrong[i % 850 < 425 ? 0 : 1]++;
    console.log(engine, "after drag", wrong);
    assert.deepEqual(wrong, [0, 0]);
  });
}

// Compare the committed image with a fresh render at the same position.
// The host requests a replacement by reporting a missing bitmap.
async function textRasterMoves(browser, engine) {
  const tab = await browser.newPage();
  try {
    await tab.route("**/*", localOnly);
    await tab.goto(origin);
    const bytes = await readFile(capture + "/overlap-loose.fig");
    const moves = await tab.evaluate(async data => {
      const worker = new Worker("/engine/worker.js", { type: "module" });
      let state;
      const ask = args => new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(Error("Text move timeout")), 15000);
        worker.onerror = event => reject(Error(event.message));
        worker.onmessage = ({ data }) => {
          clearTimeout(timer);
          if (data.error) return reject(Error(data.error));
          state = data.result;
          resolve(state);
        };
        worker.postMessage({ op: "apply", requestId: crypto.randomUUID(), revision: state?.revision, ...args });
      });
      try {
        await ask({ op: "open", name: "Labels.fig", data: new Uint8Array(data).buffer });
        const id = state.rows.find(row => row.name === "loose 1").id;
        const image = () => state.images.find(i => i.id === id);
        const results = [];
        for (const intent of [{ kind: "move", id, x: 10.5, y: 48 }, { kind: "move", id, x: 11, y: 48 },
                              { kind: "move", id, x: 11, y: 49.5 }, { kind: "undo" }, { kind: "redo" }]) {
          await ask({ intent });
          const moved = image();
          await ask({ intent: { kind: "select", ids: [id] }, missingImages: [id] });
          const fresh = image();
          results.push(!!moved && moved.dx === fresh.dx && moved.dy === fresh.dy &&
            moved.data.length === fresh.data.length && moved.data.every((v, i) => v === fresh.data[i]));
        }
        await ask({ intent: { kind: "move", id, x: 15, y: 55.5 } });
        return { results, reused: !image() };
      } finally { worker.terminate(); }
    }, [...bytes]);
    console.log(engine, "text moves", moves);
    assert.deepEqual(moves, { results: [true, true, true, true, true], reused: true });
  } finally { await tab.close(); }
}

async function labelDrag(browser, engine) {
  await withPaintFixture(browser, engine, "turned", async (canvas, tab) => {
    const input = tab.locator("textarea.label-input:focus");
    const { x, y } = await canvas.evaluate(c => {
      const { e, f } = c.getContext("2d").getTransform(), rect = c.getBoundingClientRect();
      return { x: rect.left + e + 105, y: rect.top + f };
    });
    await tab.mouse.dblclick(x, y + 130);
    await input.waitFor();
    const drag = async (from, to, start, end) => {
      await tab.mouse.move(x, y + from);
      await tab.mouse.down();
      await tab.mouse.move(x, y + to, { steps: 6 });
      await tab.mouse.up();
      await tab.waitForFunction(({ el, start, end }) =>
        el.selectionStart === start && el.selectionEnd === end, { el: await input.elementHandle(), start, end });
      assert.equal(await input.evaluate(el => el.selectionDirection), from > to ? "backward" : "forward");
    };
    await drag(138, 64, 0, 3);
    await tab.keyboard.type("O");
    assert.equal(await input.inputValue(), "On 0");
    await drag(91, 272, 0, 4);
    await tab.keyboard.type("Done");
    await tab.keyboard.press("Escape");
    await tab.locator('[data-revision="1"][aria-busy="false"]').waitFor();
    const text = () => tab.workers()[0].evaluate(() => {
      const graph = self.viewportTestGraph();
      return graph.getChildren(graph.getPages()[0].id)[1].text;
    });
    assert.equal(await text(), "Done");
    await tab.getByTestId("undo").click();
    await tab.locator('[data-revision="2"][data-dirty="false"][aria-busy="false"]').waitFor();
    assert.equal(await text(), "Turn 0");
    console.log(engine, "drag beyond both ends of rotated label, replace and undo");
  });
}

async function labelIndentKeys(browser, engine) {
  await withPaintFixture(browser, engine, "loose", async (canvas, tab) => {
    const position = await canvas.evaluate(c => {
      const { e, f } = c.getContext("2d").getTransform();
      return { x: e + 120, y: f + 305 };
    });
    const input = tab.locator("textarea.label-input:focus");
    const check = async (revision, levels) => {
      await tab.locator(`[data-revision="${revision}"][aria-busy="false"]`).waitFor();
      await input.waitFor();
      assert.deepEqual(await tab.workers()[0].evaluate(() => {
        const graph = self.viewportTestGraph();
        const node = graph.getChildren(graph.getPages()[0].id).find(row => row.name === "loose 6");
        return node.textParagraphs.map(p => p.indentation);
      }), levels);
    };
    await canvas.dblclick({ position });
    await input.waitFor();
    await tab.keyboard.press("ArrowRight");
    await input.evaluate(el => el.setAttribute("aria-invalid", "true"));
    await tab.keyboard.press("Tab");
    await input.waitFor({ state: "hidden" });
    // Inject a CRLF selection reply without relying on FIG normalization.
    await tab.evaluate(() => {
      const post = Worker.prototype.postMessage;
      Worker.prototype.postMessage = function(message, ...args) {
        if (message.op === "selectText") {
          Worker.prototype.postMessage = post;
          const deliver = this.onmessage;
          this.onmessage = e => {
            e.data.result.text = e.data.result.text.replace("\n", "\r\n");
            window.receivedCR = e.data.result.text.includes("\r");
            deliver.call(this, e);
          };
        }
        return post.call(this, message, ...args);
      };
    });
    await canvas.dblclick({ position });
    await input.waitFor();
    assert.equal(await tab.evaluate(() => window.receivedCR), true);
    await tab.keyboard.press("Shift+Tab");
    await input.waitFor({ state: "hidden" });
    await tab.locator('[data-revision="0"][aria-busy="false"]').waitFor();
    await canvas.dblclick({ position });
    await input.waitFor();
    await tab.keyboard.press("Tab");
    await check(1, [2, 2]);
    await tab.keyboard.press("ArrowRight");
    await tab.keyboard.press("Shift+Tab");
    await check(2, [2, 1]);
    await tab.keyboard.press("Enter");
    await tab.keyboard.type("Next");
    await tab.keyboard.press("Tab");
    await check(4, [2, 1, 2]);
    const delay = op => tab.evaluate(op => {
      window.resumeTab = null;
      const post = Worker.prototype.postMessage;
      Worker.prototype.postMessage = function(message, ...args) {
        if ((message.intent?.kind ?? message.op) !== op) return post.call(this, message, ...args);
        Worker.prototype.postMessage = post;
        window.resumeTab = () => post.call(this, message, ...args);
      };
    }, op);
    for (const [action, key, tabKey] of [["formatText", "ControlOrMeta+Shift+8", "Tab"], ["draftMove", "End", "Shift+Tab"]]) {
      await delay(action);
      await tab.keyboard.press(key);
      await tab.waitForFunction(() => !!window.resumeTab);
      await tab.keyboard.press(tabKey);
      await tab.evaluate(() => window.resumeTab());
      await input.waitFor({ state: "hidden" });
      await tab.locator('[data-revision="5"][aria-busy="false"]').waitFor();
      await canvas.dblclick({ position });
      await input.waitFor();
      await tab.keyboard.press("ArrowRight");
      await check(5, [2, 1]);
    }
    await tab.keyboard.press("Tab");
    await input.waitFor({ state: "hidden" });
    console.log(engine, "indent selection, outdent caret, indent typed line, leave plain paragraph");
  });
}

async function labelListKeys(browser, engine) {
  await withPaintFixture(browser, engine, "loose", async (canvas, tab) => {
    const position = await canvas.evaluate(c => {
      const { e, f } = c.getContext("2d").getTransform();
      return { x: e + 120, y: f + 305 };
    });
    const input = tab.locator("textarea.label-input:focus");
    const check = async (revision, types) => {
      await tab.locator(`[data-revision="${revision}"][aria-busy="false"]`).waitFor();
      assert.deepEqual(await tab.workers()[0].evaluate(() => {
        const graph = self.viewportTestGraph();
        const node = graph.getChildren(graph.getPages()[0].id).find(row => row.name === "loose 6");
        return [node.text, node.textParagraphs.map(p => p.listType)];
      }), ["Happy glyphs\nHappy again", types]);
    };
    await canvas.dblclick({ position });
    await input.waitFor();
    await tab.keyboard.press("ControlOrMeta+Shift+8");
    await check(1, ["UNORDERED", "UNORDERED"]);
    await tab.keyboard.press("ControlOrMeta+Shift+8");
    await check(2, []);
    await tab.keyboard.press("ArrowLeft");
    for (let i = 0; i < 13; i++) await tab.keyboard.press("Shift+ArrowRight");
    await tab.keyboard.press("ControlOrMeta+Shift+7");
    await check(3, ["ORDERED"]);
    assert.deepEqual(await input.evaluate(el => [el.selectionStart, el.selectionEnd]), [0, 13]);
    await tab.keyboard.press("ArrowRight");
    await tab.keyboard.press("ControlOrMeta+Shift+7");
    await check(4, ["ORDERED", "ORDERED"]);
    await tab.keyboard.press("Escape");
    await tab.getByTestId("undo").click();
    await check(5, ["ORDERED"]);
    console.log(engine, "list shortcuts on mixed paragraphs, newline boundary, caret and undo");
  });
}

async function labelFormatKeys(browser, engine) {
  await withPaintFixture(browser, engine, "runs", async (canvas, tab) => {
    const position = await canvas.evaluate(c => {
      const { e, f } = c.getContext("2d").getTransform();
      return { x: e + 40, y: f + 30 };
    });
    const input = tab.locator("textarea.label-input:focus");
    const wait = revision => tab.locator(`[data-revision="${revision}"][aria-busy="false"]`).waitFor();
    const content = () => tab.workers()[0].evaluate(() => {
      const graph = self.viewportTestGraph();
      const node = graph.getChildren(graph.getPages()[0].id)[1];
      return [node.text, node.textDecoration, Array.from(node.text, (_, i) => {
        const style = node.styleRuns.find(r => r.start <= i && r.start + r.length > i)?.style;
        return (style?.fontWeight === 700 ? 4 : 0) + (style?.italic ? 2 : 0) + (style?.textDecoration === "UNDERLINE" ? 1 : 0);
      })];
    });
    const original = await content();
    await canvas.dblclick({ position });
    await input.waitFor();
    for (const key of ["ArrowLeft", "Shift+ArrowRight", "Shift+ArrowRight", "ControlOrMeta+b"]) await tab.keyboard.press(key);
    await wait(1);
    assert.deepEqual(await input.evaluate(el => [el.selectionStart, el.selectionEnd]), [0, 2]);
    assert.deepEqual(await content(), ["AB test", "NONE", [4, 4, 0, 2, 2, 2, 2]]);
    await tab.keyboard.press("ControlOrMeta+i");
    await tab.keyboard.press("ControlOrMeta+u");
    await wait(3);
    assert.deepEqual(await content(), ["AB test", "NONE", [7, 7, 0, 2, 2, 2, 2]]);
    await tab.keyboard.insertText("XY");
    await tab.keyboard.press("ControlOrMeta+u");
    await wait(5);
    assert.deepEqual(await content(), ["XY test", "UNDERLINE", [7, 7, 0, 2, 2, 2, 2]]);
    await tab.keyboard.press("Escape");
    await wait(5);
    for (let revision = 6; revision <= 10; revision++) {
      await tab.getByTestId("undo").click();
      await wait(revision);
    }
    assert.deepEqual(await content(), original);
    await canvas.press("Enter");
    await input.waitFor();
    await tab.keyboard.press("ControlOrMeta+u");
    await wait(11);
    assert.deepEqual(await input.evaluate(el => [el.selectionStart, el.selectionEnd]), [0, 7]);
    await tab.keyboard.press("ControlOrMeta+z");
    await wait(12);
    assert.deepEqual(await content(), original);
    const holdFormat = async () => {
      await tab.evaluate(() => {
        window.releaseFormat = null;
        const post = Worker.prototype.postMessage;
        Worker.prototype.postMessage = function(message, ...args) {
          if (message.intent?.kind !== "formatText") return post.call(this, message, ...args);
          Worker.prototype.postMessage = post;
          window.releaseFormat = () => post.call(this, message, ...args);
        };
      });
      await canvas.press("Enter");
      await input.waitFor();
      await tab.keyboard.press("ControlOrMeta+u");
      await tab.waitForFunction(() => !!window.releaseFormat);
    };
    await holdFormat();
    await tab.keyboard.press("ControlOrMeta+z");
    await tab.evaluate(() => window.releaseFormat());
    await wait(14);
    assert.deepEqual(await content(), original);
    await holdFormat();
    await tab.keyboard.press("ControlOrMeta+z");
    await tab.keyboard.press("ControlOrMeta+i");
    await tab.evaluate(() => window.releaseFormat());
    await wait(17);
    assert.deepEqual(await content(), ["AB test", "NONE", [6, 2, 2, 2, 2, 2, 2]]);
    await tab.keyboard.press("Escape");
    await tab.getByTestId("undo").click();
    await wait(18);
    assert.deepEqual(await content(), original);
    await canvas.press("Enter");
    await input.waitFor();
    await tab.evaluate(() => {
      const post = Worker.prototype.postMessage;
      Worker.prototype.postMessage = function(message, ...args) {
        if (message.op !== "draftMove") return post.call(this, message, ...args);
        Worker.prototype.postMessage = post;
        window.releaseEnd = () => post.call(this, message, ...args);
      };
    });
    await tab.keyboard.press("End");
    await tab.waitForFunction(() => !!window.releaseEnd);
    await tab.keyboard.type("X");
    await tab.keyboard.press("ControlOrMeta+u");
    await tab.keyboard.press("ControlOrMeta+z");
    await tab.evaluate(() => window.releaseEnd());
    await tab.waitForFunction(el => el.value === "AB testX", await input.elementHandle());
    await tab.keyboard.press("Escape");
    await wait(19);
    assert.deepEqual(await content(), ["AB testX", "NONE", [4, 0, 0, 2, 2, 2, 2, 2]]);
    await tab.getByTestId("undo").click();
    await wait(20);
    assert.deepEqual(await content(), original);
    await canvas.press("Enter");
    await input.waitFor();
    await tab.keyboard.type("AB tent");
    await tab.keyboard.press("ControlOrMeta+u");
    await wait(22);
    assert.deepEqual(await content(), ["AB tent", "UNDERLINE", Array(7).fill(4)]);
    await tab.keyboard.press("Escape");
    for (const revision of [23, 24]) {
      await tab.getByTestId("undo").click();
      await wait(revision);
    }
    assert.deepEqual(await content(), original);
    await holdFormat();
    await tab.keyboard.type("X");
    await tab.keyboard.press("ControlOrMeta+i");
    await tab.keyboard.press("ControlOrMeta+z");
    await tab.evaluate(() => window.releaseFormat());
    await wait(28);
    assert.deepEqual(await content(), ["X", "NONE", [5]]);
    for (const revision of [29, 30]) {
      await tab.getByTestId("undo").click();
      await wait(revision);
    }
    assert.deepEqual(await content(), original);
    for (const [suffix, revision] of [["", 32], ["!", 37]]) {
      await canvas.press("Enter");
      await input.waitFor();
      await tab.keyboard.type("AB tent");
      await tab.evaluate(() => {
        window.releaseReplacement = null;
        const post = Worker.prototype.postMessage;
        Worker.prototype.postMessage = function(message, ...args) {
          if (message.intent?.kind !== "replaceText") return post.call(this, message, ...args);
          Worker.prototype.postMessage = post;
          window.releaseReplacement = () => post.call(this, message, ...args);
        };
      });
      await tab.keyboard.press("ControlOrMeta+s");
      await tab.waitForFunction(() => !!window.releaseReplacement);
      if (suffix) await tab.keyboard.type(suffix);
      await tab.keyboard.press("ControlOrMeta+u");
      await tab.evaluate(() => window.releaseReplacement());
      await wait(revision);
      assert.deepEqual(await content(), ["AB tent" + suffix, "UNDERLINE", Array(7 + suffix.length).fill(4)]);
      await tab.keyboard.press("Escape");
      for (let step = 1; step <= 2 + suffix.length; step++) {
        await tab.getByTestId("undo").click();
        await wait(revision + step);
      }
      assert.deepEqual(await content(), original);
    }
    for (const [early, revision] of [[true, 43], [false, 49]]) {
      await holdFormat();
      await tab.keyboard.type("X");
      await tab.keyboard.press("ControlOrMeta+i");
      await tab.keyboard.type("Z");
      if (early) await tab.keyboard.press("ControlOrMeta+z");
      await tab.evaluate(() => window.releaseFormat());
      await wait(revision);
      if (!early) await tab.keyboard.press("ControlOrMeta+z");
      assert.equal(await input.inputValue(), "X");
      await tab.keyboard.press("Escape");
      await wait(revision);
      assert.deepEqual(await content(), ["X", "NONE", [5]]);
      assert.equal(await tab.workers()[0].evaluate(() => {
        const graph = self.viewportTestGraph();
        return graph.getChildren(graph.getPages()[0].id)[1].italic;
      }), true);
      for (let step = 1; step <= 3; step++) {
        await tab.getByTestId("undo").click();
        await wait(revision + step);
      }
      assert.deepEqual(await content(), original);
    }
    await holdFormat();
    await tab.keyboard.type("XY");
    await tab.keyboard.press("ControlOrMeta+s");
    await tab.evaluate(() => window.releaseFormat());
    await tab.locator('[data-revision="54"][data-dirty="false"][aria-busy="false"]').waitFor();
    assert.deepEqual(await content(), ["XY", "NONE", [5, 5]]);
    await input.waitFor();
    await tab.keyboard.press("Escape");
    console.log(engine, "format selection and caret, retain range, type, undo each step");
  }, { persistent: true });
}

async function styledLabelKeys(browser, engine) {
  await withPaintFixture(browser, engine, "runs", async (canvas, tab) => {
    const position = await canvas.evaluate(c => {
      const { e, f } = c.getContext("2d").getTransform();
      return { x: e + 40, y: f + 30 };
    });
    const content = () => tab.workers()[0].evaluate(() => {
      const graph = self.viewportTestGraph();
      const node = graph.getChildren(graph.getPages()[0].id)[1];
      return [node.text, node.styleRuns.map(r => [r.start, r.length, r.style.fontWeight === 700, !!r.style.italic])];
    });
    const original = await content();
    assert.deepEqual(original, ["AB test", [[0, 1, true, false], [3, 4, false, true]]]);
    await canvas.dblclick({ position });
    await tab.locator("textarea.label-input:focus").waitFor();
    for (const key of ["ArrowLeft", "Shift+ArrowRight", "Shift+ArrowRight"]) await tab.keyboard.press(key);
    await tab.keyboard.insertText("AX");
    await tab.keyboard.press("Escape");
    await tab.locator('[data-revision="1"][aria-busy="false"]').waitFor();
    assert.deepEqual(await content(), ["AX test", [[0, 2, true, false], [3, 4, false, true]]]);
    await tab.screenshot({ path: capture + "/" + engine + "-edited-runs.png" });
    await tab.getByTestId("undo").click();
    await tab.locator('[data-revision="2"][data-dirty="false"][aria-busy="false"]').waitFor();
    assert.deepEqual(await content(), original);
    await canvas.press("Enter");
    await tab.locator("textarea.label-input:focus").waitFor();
    for (const key of ["ArrowLeft", "Delete", "A"]) await tab.keyboard.press(key);
    await tab.keyboard.press("Escape");
    await tab.locator('[data-revision="3"][aria-busy="false"]').waitFor();
    assert.deepEqual(await content(), ["AB test", [[3, 4, false, true]]]);
    await tab.getByTestId("undo").click();
    await tab.locator('[data-revision="4"][data-dirty="false"][aria-busy="false"]').waitFor();
    assert.deepEqual(await content(), original);
    const startRange = async () => {
      await canvas.press("Enter");
      await tab.locator("textarea.label-input:focus").waitFor();
      for (const key of ["ArrowLeft", "Shift+ArrowRight", "Shift+ArrowRight"]) await tab.keyboard.press(key);
    };
    await startRange();
    await tab.keyboard.type("AB");
    await tab.keyboard.press("ControlOrMeta+z");
    await tab.keyboard.press("Escape");
    await tab.locator('[aria-busy="false"] canvas:focus').waitFor();
    assert.deepEqual(await content(), original);
    await canvas.press("Enter");
    await tab.locator("textarea.label-input:focus").waitFor();
    await tab.keyboard.press("ArrowRight");
    for (let i = 0; i < 4; i++) await tab.keyboard.press("Shift+ArrowLeft");
    await tab.keyboard.press("Delete");
    await tab.keyboard.type("tests");
    await tab.keyboard.press("ControlOrMeta+z");
    await tab.keyboard.press("Escape");
    await tab.locator('[aria-busy="false"] canvas:focus').waitFor();
    assert.deepEqual(await content(), original);
    await startRange();
    await tab.keyboard.insertText("AX");
    await tab.keyboard.press("ControlOrMeta+s");
    await tab.locator('[data-revision="5"][data-dirty="false"][aria-busy="false"]').waitFor();
    const saved = ["AX test", [[0, 2, true, false], [3, 4, false, true]]];
    assert.deepEqual(await content(), saved);
    await tab.keyboard.press("ControlOrMeta+z");
    await tab.keyboard.press("Escape");
    await tab.locator('[data-revision="6"][aria-busy="false"]').waitFor();
    assert.deepEqual(await content(), original);
    await tab.getByTestId("redo").click();
    await tab.locator('[data-revision="7"][aria-busy="false"]').waitFor();
    assert.deepEqual(await content(), saved);
    const holdSave = async () => {
      await tab.evaluate(() => {
        window.releaseEdit = null;
        const post = Worker.prototype.postMessage;
        Worker.prototype.postMessage = function(message, ...args) {
          if (message.intent?.kind !== "editText") return post.call(this, message, ...args);
          Worker.prototype.postMessage = post;
          window.releaseEdit = () => post.call(this, message, ...args);
        };
      });
      await tab.keyboard.press("ControlOrMeta+s");
      await tab.waitForFunction(() => !!window.releaseEdit);
    };
    await startRange();
    await tab.keyboard.press("Delete");
    await holdSave();
    await tab.keyboard.press("ControlOrMeta+z");
    await tab.evaluate(() => window.releaseEdit());
    await tab.locator('[data-revision="9"][aria-busy="false"]').waitFor();
    assert.deepEqual(await content(), saved);
    for (const [word, early, revision] of [["AY", false, 10], ["AZ", true, 11]]) {
      await startRange();
      await tab.keyboard.type(word);
      await holdSave();
      await tab.keyboard.type("!");
      if (early) await tab.keyboard.press("ControlOrMeta+z");
      await tab.evaluate(() => window.releaseEdit());
      await tab.locator(`[data-revision="${revision}"][data-dirty="false"][aria-busy="false"]`).waitFor();
      if (!early) await tab.keyboard.press("ControlOrMeta+z");
      assert.equal(await tab.locator("textarea.label-input:focus").inputValue(), word + " test");
      if (!early) {
        await tab.keyboard.press("Escape");
        await tab.locator('[aria-busy="false"] canvas:focus').waitFor();
      }
      assert.deepEqual(await content(), [word + " test", saved[1]]);
    }
    await tab.locator("textarea.label-input:focus").evaluate(el =>
      el.dispatchEvent(new InputEvent("beforeinput", { inputType: "historyUndo", cancelable: true, bubbles: true })));
    await tab.locator('[data-revision="12"][aria-busy="false"]').waitFor();
    assert.deepEqual(await content(), ["AY test", saved[1]]);
    console.log(engine, "replace AB with AX across bold boundary, keep italic suffix and undo");
  }, { persistent: true });
  await withPaintFixture(browser, engine, "loose", async (canvas, tab) => {
    const position = await canvas.evaluate(c => {
      const { e, f } = c.getContext("2d").getTransform();
      return { x: e + 120, y: f + 305 };
    });
    const input = tab.locator("textarea.label-input:focus");
    const wait = revision => tab.locator(`[data-revision="${revision}"][aria-busy="false"]`).waitFor();
    const check = async text => assert.deepEqual(await tab.workers()[0].evaluate(() => {
      const graph = self.viewportTestGraph();
      const node = graph.getChildren(graph.getPages()[0].id).find(row => row.name === "loose 6");
      return [node.text, node.textParagraphs.map(p => p.listType)];
    }), [text, ["ORDERED", "UNORDERED"]]);
    const original = "Happy glyphs\nHappy again";
    const replaceWord = async word => {
      for (let i = 0; i < 5; i++) await tab.keyboard.press("Shift+ArrowRight");
      await tab.keyboard.type(word);
    };
    await canvas.dblclick({ position });
    await input.waitFor();
    await tab.keyboard.press("ArrowLeft");
    assert.equal(await input.inputValue(), original);
    await replaceWord("New");
    await tab.keyboard.press("ControlOrMeta+z");
    assert.equal(await input.inputValue(), original);
    await tab.keyboard.press("ControlOrMeta+Shift+z");
    assert.equal(await input.inputValue(), "New glyphs\nHappy again");
    await tab.keyboard.press("ArrowDown");
    await tab.keyboard.press("Home");
    await tab.waitForFunction(el => el.selectionStart === 11 && el.selectionEnd === 11, await input.elementHandle());
    await replaceWord("Old");
    await check(original);
    await tab.keyboard.press("Escape");
    await wait(1);
    await check("New glyphs\nOld again");
    await tab.getByTestId("undo").click();
    await wait(2);
    await check(original);
    await canvas.press("Enter");
    await input.waitFor();
    await tab.keyboard.press("ArrowLeft");
    await replaceWord("First");
    await tab.keyboard.press("ControlOrMeta+s");
    await tab.locator('[data-revision="3"][data-dirty="false"][aria-busy="false"]').waitFor();
    await check("First glyphs\nHappy again");
    await input.waitFor();
    await tab.keyboard.type("!");
    await tab.keyboard.press("ControlOrMeta+z");
    assert.equal(await input.inputValue(), "First glyphs\nHappy again");
    await tab.keyboard.press("ArrowRight");
    await tab.keyboard.type("X");
    await tab.keyboard.press("Escape");
    await wait(4);
    await check("First Xglyphs\nHappy again");
    await tab.getByTestId("undo").click();
    await wait(5);
    await check("First glyphs\nHappy again");
    console.log(engine, "styled keyboard selection, draft undo/redo, mixed lists, save and continue");
  }, { persistent: true });
}

async function styledLabelPointer(browser, engine) {
  await withPaintFixture(browser, engine, "runs", async (canvas, tab) => {
    const { x, y } = await canvas.evaluate(c => {
      const { e, f } = c.getContext("2d").getTransform();
      return { x: e + 10, y: f + 30 };
    });
    const input = tab.locator("textarea.label-input:focus");
    const range = async (start, end) => tab.waitForFunction(({ el, start, end }) =>
      el.selectionStart === start && el.selectionEnd === end, { el: await input.elementHandle(), start, end });
    await canvas.dblclick({ position: { x: x + 30, y } });
    await input.waitFor();
    await canvas.click({ position: { x: x + 44, y }, modifiers: ["Shift"] });
    await range(0, 2);
    await tab.keyboard.press("Escape");
    await tab.locator('[data-revision="0"] canvas:focus').waitFor();
    await canvas.press("Enter");
    await input.waitFor();
    const box = await canvas.boundingBox();
    await tab.mouse.move(box.x + x + 44, box.y + y);
    await tab.mouse.down();
    await tab.mouse.move(box.x + x + 1, box.y + y, { steps: 4 });
    await tab.mouse.up();
    await range(0, 2);
    assert.equal(await input.evaluate(el => el.selectionDirection), "backward");
    await tab.keyboard.insertText("AX");
    await canvas.dblclick({ position: { x: x + 78, y } });
    await range(3, 7);
    await tab.keyboard.insertText("end");
    await tab.keyboard.press("Escape");
    await tab.locator('[data-revision="1"][aria-busy="false"]').waitFor();
    const content = () => tab.workers()[0].evaluate(() => {
      const graph = self.viewportTestGraph();
      const node = graph.getChildren(graph.getPages()[0].id)[1];
      return [node.x, node.text, node.styleRuns.map(r => [r.start, r.length, r.style.fontWeight === 700, !!r.style.italic])];
    });
    assert.deepEqual(await content(), [10, "AX end", [[0, 2, true, false], [3, 3, false, true]]]);
    await tab.getByTestId("undo").click();
    await tab.locator('[data-revision="2"][data-dirty="false"][aria-busy="false"]').waitFor();
    assert.deepEqual(await content(), [10, "AB test", [[0, 1, true, false], [3, 4, false, true]]]);
    // Delay the first press so the second drag follows queued typing.
    await canvas.press("Enter");
    await input.waitFor();
    await tab.evaluate(() => {
      const post = Worker.prototype.postMessage;
      Worker.prototype.postMessage = function(message, ...args) {
        if (message.op !== "draftPoint") return post.call(this, message, ...args);
        Worker.prototype.postMessage = post;
        window.releasePoint = () => post.call(this, message, ...args);
      };
    });
    await canvas.click({ position: { x: x + 260, y } });
    await tab.waitForFunction(() => !!window.releasePoint);
    await tab.keyboard.type("!");
    await tab.mouse.move(box.x + x + 44, box.y + y);
    await tab.mouse.down();
    await tab.mouse.move(box.x + x + 1, box.y + y, { steps: 4 });
    await tab.mouse.up();
    await tab.evaluate(() => window.releasePoint());
    await range(0, 2);
    assert.equal(await input.inputValue(), "AB test!");
    await tab.keyboard.insertText("AX");
    await tab.keyboard.press("Escape");
    await tab.locator('[data-revision="3"][aria-busy="false"]').waitFor();
    assert.deepEqual(await content(), [10, "AX test!", [[0, 2, true, false], [3, 5, false, true]]]);
    const keycap = { x: x + 10, y: y + 90 };
    await canvas.dblclick({ position: keycap });
    await input.waitFor();
    await tab.mouse.move(box.x + keycap.x, box.y + keycap.y);
    await tab.mouse.down();
    await tab.mouse.move(box.x + x + 260, box.y + keycap.y, { steps: 4 });
    await tab.mouse.up();
    await tab.waitForFunction(el => el.selectionEnd === 8 && el.selectionStart > 0, await input.elementHandle());
    const start = await input.evaluate(el => el.selectionStart);
    assert(start < 3, "Expected a hit inside the keycap, got " + start);
    for (const revision of [4, 5]) {
      await tab.keyboard.press("ControlOrMeta+Shift+8");
      await tab.locator(`[data-revision="${revision}"][aria-busy="false"]`).waitFor();
      await range(start, 8);
      assert.deepEqual(await tab.workers()[0].evaluate(() => {
        const graph = self.viewportTestGraph();
        return graph.getChildren(graph.getPages()[0].id)[2].textParagraphs.map(style => style.listType);
      }), revision === 4 ? ["UNORDERED"] : []);
    }
    await tab.keyboard.type("X");
    const typed = await input.inputValue();
    assert(["1X", "1️⃣X"].includes(typed));
    await tab.keyboard.press("Escape");
    await tab.locator('[data-revision="6"][aria-busy="false"]').waitFor();
    const value = await tab.workers()[0].evaluate(() => {
      const graph = self.viewportTestGraph();
      return graph.getChildren(graph.getPages()[0].id)[2].text;
    });
    assert.equal(value, typed);
    console.log(engine, "keycap drag from offset", start, "committed", value);
    console.log(engine, "styled Shift-click, backward drag and word replacement without moving the layer");
  });
}

async function labelTripleClick(browser, engine) {
  await withPaintFixture(browser, engine, "loose", async (canvas, tab) => {
    const position = await canvas.evaluate(c => {
      const { e, f } = c.getContext("2d").getTransform();
      return { x: e + 120, y: f + 305 };
    });
    const input = tab.locator("textarea.label-input:focus");
    const content = () => tab.workers()[0].evaluate(() => {
      const graph = self.viewportTestGraph();
      const node = graph.getChildren(graph.getPages()[0].id).find(row => row.name === "loose 6");
      return [node.text, node.textParagraphs.map(p => p.listType)];
    });
    const original = ["Happy glyphs\nHappy again", ["ORDERED", "UNORDERED"]];
    assert.deepEqual(await content(), original);
    await canvas.click({ position, clickCount: 3, delay: 80 });
    await input.waitFor();
    await tab.keyboard.press("Escape");
    await tab.locator('[data-revision="0"][aria-busy="false"]').waitFor();
    assert.deepEqual(await content(), original);
    await canvas.click({ position, clickCount: 3, delay: 80 });
    await input.waitFor();
    await tab.keyboard.type("New");
    await tab.keyboard.press("Escape");
    await tab.locator('[data-revision="1"][aria-busy="false"]').waitFor();
    assert.equal((await content())[0], "New");
    await tab.getByTestId("undo").click();
    await tab.locator('[data-revision="2"][data-dirty="false"][aria-busy="false"]').waitFor();
    assert.deepEqual(await content(), original);
    // With the editor closed, Shift-click and drag still act on layers.
    await canvas.click({ position, modifiers: ["Shift"] });
    await tab.locator('[data-selection=""][aria-busy="false"]').waitFor();
    await canvas.click({ position });
    await tab.locator('[data-revision="2"]:not([data-selection=""])[aria-busy="false"]').waitFor();
    const box = await canvas.boundingBox();
    await tab.mouse.move(box.x + position.x, box.y + position.y);
    await tab.mouse.down();
    await tab.mouse.move(box.x + position.x + 36, box.y + position.y, { steps: 5 });
    await tab.mouse.up();
    await tab.locator('[data-revision="3"][aria-busy="false"]').waitFor();
    const moved = await tab.workers()[0].evaluate(() => {
      const graph = self.viewportTestGraph();
      return graph.getChildren(graph.getPages()[0].id).find(row => row.name === "loose 6").x;
    });
    assert.equal(moved, 46);
    assert.deepEqual(await content(), original);
    console.log(engine, "triple-click mixed paragraphs, cancel, replace, undo, Shift and drag");
  });
  await withPaintFixture(browser, engine, "turned", async (canvas, tab) => {
    const position = await canvas.evaluate(c => {
      const { e, f } = c.getContext("2d").getTransform();
      return { x: e + 105, y: f + 130 };
    });
    const input = tab.locator("textarea.label-input:focus");
    await canvas.click({ position, clickCount: 3 });
    await input.waitFor();
    await tab.keyboard.type("Two words");
    assert.equal(await input.inputValue(), "Two words");
    await canvas.click({ position, clickCount: 3 });
    await tab.waitForFunction(el => el.selectionStart === 0 && el.selectionEnd === 9, await input.elementHandle());
    await tab.keyboard.type("All");
    assert.equal(await input.inputValue(), "All");
    await tab.keyboard.press("Escape");
    await tab.locator('[data-revision="1"][aria-busy="false"]').waitFor();
    await tab.getByTestId("undo").click();
    await tab.locator('[data-revision="2"][data-dirty="false"][aria-busy="false"]').waitFor();
    console.log(engine, "triple-click opens the whole label and reselects the draft");
  });
}

async function labelWords(browser, engine) {
  await withPaintFixture(browser, engine, "turned", async (canvas, tab) => {
    const input = tab.locator("textarea.label-input:focus");
    const position = await canvas.evaluate(c => {
      const { e, f } = c.getContext("2d").getTransform();
      return { x: e + 105, y: f + 130 };
    });
    const word = async (y, start, end) => {
      await canvas.dblclick({ position: { x: position.x, y: position.y + y } });
      await tab.waitForFunction(({ el, start, end }) =>
        el.selectionStart === start && el.selectionEnd === end, { el: await input.elementHandle(), start, end });
    };
    await canvas.dblclick({ position });
    await input.waitFor();
    await word(0, 0, 4);
    await tab.keyboard.type("Go");
    assert.equal(await input.inputValue(), "Go 0");
    await word(34, 3, 4);
    await tab.keyboard.type("now");
    assert.equal(await input.inputValue(), "Go now");
    await tab.keyboard.press("Escape");
    await tab.locator('[data-revision="1"][aria-busy="false"]').waitFor();
    const text = () => tab.workers()[0].evaluate(() => {
      const graph = self.viewportTestGraph();
      return graph.getChildren(graph.getPages()[0].id)[1].text;
    });
    assert.equal(await text(), "Go now");
    await tab.getByTestId("undo").click();
    await tab.locator('[data-revision="2"][data-dirty="false"][aria-busy="false"]').waitFor();
    assert.equal(await text(), "Turn 0");
    console.log(engine, "select a word on the original and draft, replace both and undo");
  });
}

async function labelClicks(browser, engine) {
  await withPaintFixture(browser, engine, "turned", async (canvas, tab) => {
    const input = tab.locator("textarea.label-input:focus");
    const { e, f } = await canvas.evaluate(c => {
      const { e, f } = c.getContext("2d").getTransform();
      return { e, f };
    });
    const at = y => ({ x: e + 105, y: f + y });
    const range = async (start, end = start) => {
      await tab.waitForFunction(({ el, start, end }) =>
        el.selectionStart === start && el.selectionEnd === end, { el: await input.elementHandle(), start, end });
    };
    const text = () => tab.workers()[0].evaluate(() => {
      const graph = self.viewportTestGraph();
      return graph.getChildren(graph.getPages()[0].id)[1].text;
    });
    await canvas.dblclick({ position: at(170) });
    await input.waitFor();
    await canvas.click({ position: at(138) });
    await range(3);
    assert.equal(await input.inputValue(), "Turn 0");
    await canvas.click({ position: at(91), modifiers: ["Shift"] });
    await range(0, 3);
    assert.equal(await input.evaluate(el => el.selectionDirection), "backward");
    await tab.keyboard.type("O");
    assert.equal(await input.inputValue(), "On 0");
    await canvas.click({ position: at(235) });
    await range(4);
    await canvas.click({ position: at(91), modifiers: ["Shift"] });
    await range(0, 4);
    await tab.keyboard.type("Test");
    await canvas.click({ position: at(91) });
    await tab.keyboard.type("Go ");
    await tab.keyboard.press("Escape");
    await tab.locator('[data-revision="1"][aria-busy="false"]').waitFor();
    assert.equal(await text(), "Go Test");
    await tab.getByTestId("undo").click();
    await tab.locator('[data-revision="2"][data-dirty="false"][aria-busy="false"]').waitFor();
    assert.equal(await text(), "Turn 0");
    // Hold the point request while typing and issuing a command.
    const hold = async () => {
      await tab.evaluate(() => {
        window.releasePoint = null;
        const post = Worker.prototype.postMessage;
        Worker.prototype.postMessage = function(message, ...args) {
          if (message.op !== "draftPoint") return post.call(this, message, ...args);
          Worker.prototype.postMessage = post;
          window.releasePoint = () => post.call(this, message, ...args);
        };
      });
    };
    const release = () => tab.evaluate(() => window.releasePoint());
    await canvas.press("Enter");
    await input.waitFor();
    await hold();
    await canvas.click({ position: at(138) });
    await tab.waitForFunction(() => !!window.releasePoint);
    await tab.keyboard.press("ArrowRight");
    await tab.keyboard.press("Shift+ArrowRight");
    await tab.keyboard.type("X");
    await release();
    await tab.waitForFunction(el => el.value === "TurnX0", await input.elementHandle());
    await hold();
    await canvas.click({ position: at(138) });
    await tab.waitForFunction(() => !!window.releasePoint);
    await canvas.click({ position: at(91), modifiers: ["Shift"] });
    await release();
    await range(0, 3);
    await tab.keyboard.type("O");
    assert.equal(await input.inputValue(), "OnX0");
    await hold();
    await canvas.click({ position: at(91) });
    await tab.waitForFunction(() => !!window.releasePoint);
    await tab.keyboard.press("ArrowRight");
    await canvas.click({ position: at(236), modifiers: ["Shift"] });
    await tab.keyboard.type("k");
    await release();
    await tab.waitForFunction(el => el.value === "Ok", await input.elementHandle());
    await input.fill("Turn 0");
    await tab.keyboard.press("Escape");
    await tab.locator('[data-revision="2"][aria-busy="false"]').waitFor();
    const delay = async () => {
      await canvas.press("Enter");
      await input.waitFor();
      await tab.keyboard.type("Test");
      await hold();
      await canvas.click({ position: at(91) });
      await tab.waitForFunction(() => !!window.releasePoint);
      await tab.keyboard.type("Gob");
      await tab.keyboard.press("Backspace");
      await tab.keyboard.type(" ");
    };
    await delay();
    await tab.keyboard.press("Escape");
    await tab.keyboard.press("Escape");
    await release();
    await tab.locator('[data-revision="3"][aria-busy="false"]').waitFor();
    assert.equal(await text(), "Go Test");
    await tab.getByTestId("undo").click();
    await tab.locator('[data-revision="4"][aria-busy="false"]').waitFor();
    await delay();
    await tab.keyboard.press("ControlOrMeta+s");
    await release();
    await tab.locator('[data-revision="5"][aria-busy="false"]').waitFor();
    assert.equal(await text(), "Go Test");
    await tab.keyboard.press("Escape");
    await tab.getByTestId("undo").click();
    await tab.locator('[data-revision="6"][aria-busy="false"]').waitFor();
    await tab.getByTestId("file-menu").click();
    await tab.getByTestId("file-new-design").click();
    const blank = tab.locator('[data-selection=""][aria-busy="false"]');
    await blank.waitFor();
    await tab.keyboard.press("Control+Shift+Tab");
    await tab.locator('[data-revision="6"][aria-busy="false"]').waitFor();
    await delay();
    await tab.keyboard.press("Control+Tab");
    await release();
    await blank.waitFor();
    await tab.keyboard.press("Control+Shift+Tab");
    await tab.locator('[data-selection]:not([data-selection=""])[aria-busy="false"]').waitFor();
    assert.equal(await text(), "Go Test");
    await tab.getByTestId("undo").click();
    await tab.locator('[data-revision="8"][aria-busy="false"]').waitFor();
    await delay();
    await tab.keyboard.type("a ");
    await tab.getByTestId("close").click();
    await release();
    await tab.getByTestId("unsaved").waitFor();
    await tab.getByTestId("close-cancel").click();
    assert.equal(await text(), "Go a Test");
    console.log(engine, "rotated clicks, Shift and delayed double Escape, Save, switch and close");
  });
}

async function labelDeletion(browser, engine) {
  await withPaintFixture(browser, engine, "mixed-text", async (canvas, tab) => {
    const position = await canvas.evaluate(c => {
      const { e, f } = c.getContext("2d").getTransform();
      return { x: e + 110, y: f + 35 };
    });
    const input = tab.locator("textarea.label-input:focus");
    await canvas.dblclick({ position });
    await input.waitFor();
    await tab.keyboard.press("ArrowLeft");
    await tab.keyboard.press("ArrowRight");
    await tab.keyboard.press("Backspace");
    assert.equal(await input.inputValue(), " test");
    await tab.keyboard.press("ControlOrMeta+z");
    assert.equal(await input.inputValue(), "A\u0301 test");
    if (engine === "chromium") {
      await input.selectText();
      await tab.keyboard.type("Hello");
      for (let i = 0; i < 3; i++) await tab.keyboard.press("Backspace");
      assert.equal(await input.inputValue(), "He");
      await tab.keyboard.press("ControlOrMeta+z");
      assert.equal(await input.inputValue(), "Hello", "grouped plain deletion");
    }
    for (const cluster of ["A\u0301", "👩🏽‍💻", "🇰🇷", "한", "ก็", "क्षि"]) {
      const value = "x" + cluster + "y";
      await input.fill(value);
      await tab.keyboard.press("ArrowLeft");
      await tab.keyboard.press("Backspace");
      assert.equal(await input.inputValue(), "xy", "Backspace " + cluster);
      await input.fill(value);
      await input.evaluate(el => el.setSelectionRange(1, 1));
      await tab.keyboard.press("Delete");
      assert.equal(await input.inputValue(), "xy", "Delete " + cluster);
    }
    await tab.keyboard.press("Escape");
    await tab.locator('[data-revision="1"][aria-busy="false"]').waitFor();
    const text = () => tab.workers()[0].evaluate(() => {
      const graph = self.viewportTestGraph();
      return graph.getChildren(graph.getPages()[0].id)[1].text;
    });
    assert.equal(await text(), "xy");
    await tab.getByTestId("undo").click();
    await tab.locator('[data-revision="2"][data-dirty="false"][aria-busy="false"]').waitFor();
    assert.equal(await text(), "A\u0301 test");
    console.log(engine, "Backspace, undo and Delete across accents, joined emoji, flags and Hangul");
  });
}

async function labelDeleteToBoundary(browser, engine) {
  await withPaintFixture(browser, engine, "turned", async (canvas, tab) => {
    const position = await canvas.evaluate(c => {
      const { e, f } = c.getContext("2d").getTransform();
      return { x: e + 105, y: f + 138 };
    });
    const input = tab.locator("textarea.label-input:focus");
    await canvas.dblclick({ position });
    await input.waitFor();
    const check = async (key, start, expected) => {
      await input.fill("One 2\nABC");
      await input.evaluate((el, offset) => el.setSelectionRange(offset, offset), start);
      await tab.keyboard.press(key);
      await tab.waitForFunction(({ el, expected }) => el.value === expected, { el: await input.elementHandle(), expected });
    };
    await check("Alt+Delete", 0, "2\nABC");
    await check("Alt+Backspace", 4, "2\nABC");
    await check("ControlOrMeta+Delete", 1, "O\nABC");
    await check("ControlOrMeta+Backspace", 8, "One 2\nC");
    await input.fill("Turn 0");
    await tab.evaluate(() => {
      const post = Worker.prototype.postMessage;
      Worker.prototype.postMessage = function(message, ...args) {
        if (message.op !== "draftPoint") return post.call(this, message, ...args);
        Worker.prototype.postMessage = post;
        window.releasePoint = () => post.call(this, message, ...args);
      };
    });
    await canvas.click({ position });
    await tab.waitForFunction(() => !!window.releasePoint);
    await tab.keyboard.press("Alt+Backspace");
    await tab.keyboard.press("Escape");
    await tab.evaluate(() => window.releasePoint());
    await tab.locator('[data-revision="1"][aria-busy="false"]').waitFor();
    const text = () => tab.workers()[0].evaluate(() => {
      const graph = self.viewportTestGraph();
      return graph.getChildren(graph.getPages()[0].id)[1].text;
    });
    assert.equal(await text(), "n 0");
    await tab.getByTestId("undo").click();
    await tab.locator('[data-revision="2"][data-dirty="false"][aria-busy="false"]').waitFor();
    assert.equal(await text(), "Turn 0");
    console.log(engine, "delete to line and word boundaries, delayed click and undo");
  });
}

async function labelPendingInput(browser, engine) {
  await withPaintFixture(browser, engine, "turned", async (canvas, tab) => {
    const position = await canvas.evaluate(c => {
      const { e, f } = c.getContext("2d").getTransform();
      return { x: e + 105, y: f + 138 };
    });
    const input = tab.locator("textarea.label-input:focus");
    const hold = async (key = "Home") => {
      await tab.evaluate(() => {
        window.releaseMove = null;
        const post = Worker.prototype.postMessage;
        Worker.prototype.postMessage = function(message, ...args) {
          if (message.op !== "draftMove") return post.call(this, message, ...args);
          Worker.prototype.postMessage = post;
          window.releaseMove = () => post.call(this, message, ...args);
        };
      });
      await tab.keyboard.press(key);
      await tab.waitForFunction(() => !!window.releaseMove);
    };
    await canvas.dblclick({ position });
    await input.waitFor();
    await tab.keyboard.press("ArrowRight");
    await tab.keyboard.type("Z");
    await hold("Alt+Backspace");
    await tab.keyboard.press("ControlOrMeta+z");
    await tab.evaluate(() => window.releaseMove());
    await tab.waitForFunction(el => el.selectionStart === 5 && el.selectionEnd === 7, await input.elementHandle());
    assert.equal(await input.inputValue(), "Turn 0Z");
    await input.selectText();
    await tab.keyboard.type("ABC");
    await hold();
    await tab.keyboard.type("x");
    await tab.keyboard.press("ControlOrMeta+z");
    await tab.evaluate(() => window.releaseMove());
    await tab.waitForFunction(el => el.selectionStart === 0 && el.selectionEnd === 0, await input.elementHandle());
    assert.equal(await input.inputValue(), "ABC");
    await input.selectText();
    await hold();
    await tab.keyboard.type("x");
    await tab.keyboard.press("ControlOrMeta+z");
    await input.evaluate(el => {
      el.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
      el.value = "한";
      el.dispatchEvent(new InputEvent("input", { bubbles: true, isComposing: true, data: "한" }));
      el.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true, data: "한" }));
    });
    await tab.keyboard.press("ControlOrMeta+Shift+z");
    await tab.evaluate(() => window.releaseMove());
    await tab.waitForFunction(el => el.value === "한ABC", await input.elementHandle());
    await tab.keyboard.press("Escape");
    await tab.locator('[data-revision="1"][aria-busy="false"]').waitFor();
    const text = await tab.workers()[0].evaluate(() => {
      const graph = self.viewportTestGraph();
      return graph.getChildren(graph.getPages()[0].id)[1].text;
    });
    assert.equal(text, "한ABC");
    // The earlier draft can finish while Home is still queued behind it.
    await canvas.press("Enter");
    await input.waitFor();
    await tab.evaluate(() => {
      const post = Worker.prototype.postMessage;
      Worker.prototype.postMessage = function(message, ...args) {
        if (message.op === "draftText" && message.text === "ABC") {
          Worker.prototype.postMessage = post;
          window.releaseDraft = async () => {
            post.call(this, message, ...args);
            await this.draftReply;
          };
        } else post.call(this, message, ...args);
      };
    });
    await input.fill("ABC");
    await tab.waitForFunction(() => !!window.releaseDraft);
    await tab.keyboard.press("Home");
    await input.evaluate(async el => {
      el.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
      el.value = "ABCㅎ";
      el.dispatchEvent(new InputEvent("input", { bubbles: true, isComposing: true, data: "ㅎ" }));
      await window.releaseDraft();
      el.value = "ABC한";
      el.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true, data: "한" }));
    });
    await tab.waitForFunction(el => el.value === "한ABC", await input.elementHandle());
    await tab.keyboard.press("Escape");
    await tab.locator('[data-revision="1"][aria-busy="false"]').waitFor();
    if (engine === "chromium") {
      const client = await tab.context().newCDPSession(tab);
      try {
        for (const early of [true, false]) {
          await canvas.press("Enter");
          await input.waitFor();
          await input.fill("ABC");
          await input.selectText();
          await hold();
          await client.send("Input.imeSetComposition", { text: "ㅎ", selectionStart: 1, selectionEnd: 1 });
          if (early) {
            await tab.evaluate(() => window.releaseMove());
            // Wait for the worker to process the request before ending preedit.
            await tab.workers()[0].evaluate(() => self.viewportTestGraph().getPages().length);
          }
          await client.send("Input.insertText", { text: "한" });
          if (!early) await tab.evaluate(() => window.releaseMove());
          await tab.waitForFunction(el => el.value === "한ABC", await input.elementHandle());
          await tab.keyboard.press("Escape");
          await tab.locator('[data-revision="1"][aria-busy="false"]').waitFor();
        }
      } finally { await client.detach(); }
    }
    console.log(engine, "undo and composition behind pending line navigation");
  });
}

async function labelLines(browser, engine) {
  await withPaintFixture(browser, engine, "turned", async (canvas, tab) => {
    const position = await canvas.evaluate(c => {
      const { e, f } = c.getContext("2d").getTransform();
      return { x: e + 105, y: f + 130 };
    });
    const input = tab.locator("textarea.label-input:focus");
    await canvas.dblclick({ position });
    await input.waitFor();
    const step = async (key, start, end = start, direction) => {
      await tab.keyboard.press(key);
      await tab.waitForFunction(({ el, start, end, direction }) =>
        el.selectionStart === start && el.selectionEnd === end && (!direction || el.selectionDirection === direction),
        { el: await input.elementHandle(), start, end, direction });
    };
    await step("Home", 0);
    assert.equal(await input.inputValue(), "Turn 0");
    await step("Alt+ArrowRight", 5);
    await step("Shift+Alt+ArrowLeft", 0, 5, "backward");
    await step("ControlOrMeta+ArrowRight", 6);
    await input.fill("ABC\nABC  \nABC");
    await step("Home", 10);
    await step("ArrowRight", 11);
    await step("ArrowUp", 5);
    await step("Shift+ArrowUp", 1, 5, "backward");
    await step("ArrowDown", 5);
    await step("End", 7);
    await step("Shift+Home", 4, 7, "backward");
    await tab.keyboard.type("New");
    assert.equal(await input.inputValue(), "ABC\nNew  \nABC");
    await tab.keyboard.press("Escape");
    await tab.locator('[data-revision="1"][aria-busy="false"]').waitFor();
    const text = () => tab.workers()[0].evaluate(() => {
      const graph = self.viewportTestGraph();
      return graph.getChildren(graph.getPages()[0].id)[1].text;
    });
    assert.equal(await text(), "ABC\nNew  \nABC");
    await tab.getByTestId("undo").click();
    await tab.locator('[data-revision="2"][data-dirty="false"][aria-busy="false"]').waitFor();
    assert.equal(await text(), "Turn 0");
    await canvas.press("Enter");
    await input.waitFor();
    await tab.evaluate(() => {
      const post = Worker.prototype.postMessage;
      Worker.prototype.postMessage = function(message, ...args) {
        if (message.op !== "draftMove") return post.call(this, message, ...args);
        Worker.prototype.postMessage = post;
        window.releaseMove = () => post.call(this, message, ...args);
      };
    });
    await tab.keyboard.press("Home");
    await tab.waitForFunction(() => !!window.releaseMove);
    await tab.keyboard.press("Shift+Alt+ArrowRight");
    await tab.keyboard.type("Step ");
    await tab.keyboard.press("Escape");
    await tab.evaluate(() => window.releaseMove());
    await tab.locator('[data-revision="3"][aria-busy="false"]').waitFor();
    assert.equal(await text(), "Step 0");
    console.log(engine, "vertical arrows, line edges, words, backward extension and delayed input");
  });
}

async function labelArrows(browser, engine) {
  await withPaintFixture(browser, engine, "mixed-text", async (canvas, tab) => {
    const input = tab.locator("textarea.label-input:focus");
    const step = async (key, start, end = start) => {
      await tab.keyboard.press(key);
      assert.deepEqual(await input.evaluate(el => [el.selectionStart, el.selectionEnd]), [start, end], key);
    };
    for (const [i, end, left] of [[0, 7, 2], [2, 9, 1], [3, 9, 1], [1, 4, 1]]) {
      const position = await canvas.evaluate((c, i) => {
        const { e, f } = c.getContext("2d").getTransform();
        return { x: e + 110, y: f + 35 + i * 70 };
      }, i);
      await canvas.dblclick({ position });
      await input.waitFor();
      await step("ArrowLeft", 0);
      await step(i >= 2 ? "ArrowLeft" : "ArrowRight", left);
      if (i === 1) {
        await step("Shift+ArrowRight", 1, 3);
        await step("ArrowRight", 3);
        await step("Shift+ArrowLeft", 1, 3);
        await tab.keyboard.type("Z");
      } else {
        for (let j = left + 1; j <= end; j++) await step(i >= 2 ? "ArrowLeft" : "ArrowRight", j);
        assert(await tab.evaluate(() => dispatchEvent(new Event("beforeunload", { cancelable: true }))));
      }
      await tab.keyboard.press("Escape");
      await tab.locator(`[data-revision="${i === 1 ? 1 : 0}"][aria-busy="false"]`).waitFor();
    }
    const text = () => tab.workers()[0].evaluate(() => {
      const graph = self.viewportTestGraph();
      return graph.getChildren(graph.getPages()[0].id)[2].text;
    });
    assert.equal(await text(), "AZB");
    await tab.getByTestId("undo").click();
    await tab.locator('[data-revision="2"][data-dirty="false"][aria-busy="false"]').waitFor();
    assert.equal(await text(), "A😀B");
    console.log(engine, "grapheme arrows, RTL digits, Shift replacement and undo");
  });
}

async function composeLabel(browser, engine) {
  await withPaintFixture(browser, engine, "turned", async (canvas, tab) => {
    const position = await canvas.evaluate(c => {
      const { e, f } = c.getContext("2d").getTransform();
      return { x: e + 100, y: f + 170 };
    });
    const input = tab.locator("textarea.label-input:focus");
    const wait = rev => tab.locator(`[data-revision="${rev}"][aria-busy="false"]`).waitFor();
    const text = () => tab.workers()[0].evaluate(() => {
      const g = self.viewportTestGraph();
      return g.getChildren(g.getPages()[0].id)[1].text;
    });
    const compose = (type, data = "") => input.evaluate((el, [type, data]) => {
      if (type === "compositionupdate" || type === "input") el.value = data;
      if (type !== "input") el.dispatchEvent(new CompositionEvent(type, { data, bubbles: true }));
      if (type === "compositionupdate" || type === "input")
        el.dispatchEvent(new InputEvent("input", { data, isComposing: type !== "input", bubbles: true,
          inputType: type === "input" ? "insertText" : "insertCompositionText" }));
    }, [type, data]);
    await canvas.dblclick({ position });
    await input.waitFor();
    await compose("compositionstart");
    await compose("compositionupdate", "ㅎ");
    await input.evaluate(el => { el.value = ""; });
    await compose("compositionend");
    assert.equal(await input.inputValue(), "");
    await tab.keyboard.press("Escape");
    await wait(0);
    assert.equal(await text(), "Turn 0");
    await canvas.press("Enter");
    await input.waitFor();
    await compose("compositionstart");
    for (const part of ["ㅎ", "하", "한"]) {
      await compose("compositionupdate", part);
      assert.equal(await text(), "Turn 0");
    }
    // The preedit should replace the original five letters on the canvas.
    await tab.waitForFunction(c => {
      const ctx = c.getContext("2d"), { e, f } = ctx.getTransform();
      const count = y => ctx.getImageData(e + 66, f + y, 48, 32).data.filter((v, i) => i % 4 === 0 && v < 90).length;
      return count(92) > 10 && count(155) === 0;
    }, await canvas.elementHandle());
    await canvas.screenshot({ path: capture + "/" + engine + "-composing.png" });
    await compose("compositionend"); // WebKit can leave the syllable in the input with empty event data.
    await compose("input", "한");
    await tab.keyboard.press("Escape");
    await wait(1);
    assert.equal(await text(), "한");
    await canvas.press("Enter");
    await input.waitFor();
    await tab.keyboard.type("Done");
    await compose("compositionstart");
    await compose("compositionupdate", "Doneㅎ");
    await input.evaluate(el => el.blur());
    await wait(2);
    assert.equal(await text(), "Doneㅎ");
    await tab.getByTestId("undo").click();
    await wait(3);
    assert.equal(await text(), "한");
    // A cancelled composition must restore even a rejected draft.
    await canvas.press("Enter");
    await input.waitFor();
    const large = "中\n".repeat(600);
    await input.fill(large);
    await tab.keyboard.press("Escape");
    await tab.locator('textarea.label-input[aria-invalid="true"]:focus').waitFor();
    const pixels = () => canvas.evaluate(c => {
      const ctx = c.getContext("2d"), { e, f } = ctx.getTransform();
      return ctx.getImageData(e + 60, f + 90, 60, 160).data.reduce((h, v) => (Math.imul(h, 31) + v) | 0, 0);
    });
    const before = await pixels();
    await compose("compositionstart");
    await compose("compositionupdate", "ㅎ");
    await tab.waitForFunction(({ c, before }) => {
      const ctx = c.getContext("2d"), { e, f } = ctx.getTransform();
      return ctx.getImageData(e + 60, f + 90, 60, 160).data.reduce((h, v) => (Math.imul(h, 31) + v) | 0, 0) !== before;
    }, { c: await canvas.elementHandle(), before });
    await input.evaluate(el => { el.value = ""; });
    await compose("compositionend");
    assert.equal(await input.inputValue(), large);
    assert.equal(await input.getAttribute("aria-invalid"), "true");
    assert.equal(await pixels(), before);
    await tab.keyboard.press("Escape");
    await input.waitFor({ state: "hidden" });
    assert.equal(await text(), "한");
    if (engine === "chromium") {
      const client = await tab.context().newCDPSession(tab);
      try {
        const set = text => client.send("Input.imeSetComposition", { text, selectionStart: text.length, selectionEnd: text.length });
        await canvas.press("Enter");
        await input.waitFor();
        await set("ㅎ");
        await set("");
        await tab.keyboard.press("Escape");
        await wait(3);
        assert.equal(await text(), "한");
        await canvas.press("Enter");
        await input.waitFor();
        await tab.keyboard.type("Hi ");
        for (const value of ["ㅎ", "화", "환"]) await set(value);
        assert.equal(await input.inputValue(), "Hi 환");
        assert.equal(await text(), "한");
        await client.send("Input.insertText", { text: "환경설정" });
        await tab.keyboard.press("Escape");
        await wait(4);
        assert.equal(await text(), "Hi 환경설정");
        for (const [exit, revision] of [["canvas", 5], ["blur", 6]]) {
          await canvas.press("Enter");
          await input.waitFor();
          await tab.keyboard.type(exit + " ");
          for (const value of ["ㅎ", "하", "한"]) await set(value);
          if (exit === "canvas") await canvas.click({ position: { x: 900, y: 500 } });
          else await input.evaluate(el => el.blur());
          await wait(revision);
          assert.equal(await text(), exit + " 한");
        }
        console.log(engine, "browser composition protocol cancel, commit, canvas click and blur");
      } finally { await client.detach(); }
    }
    await canvas.press("Enter");
    await input.waitFor();
    await tab.keyboard.type("ABCD");
    await tab.keyboard.press("Shift+ArrowLeft");
    if (engine === "chromium") {
      const client = await tab.context().newCDPSession(tab);
      try {
        for (const value of ["ㅎ", ""]) await client.send("Input.imeSetComposition",
          { text: value, selectionStart: value.length, selectionEnd: value.length });
      } finally { await client.detach(); }
    } else {
      await compose("compositionstart");
      await compose("compositionupdate", "ABCㅎ");
      await input.evaluate(el => { el.value = "ABC"; });
      await compose("compositionend");
    }
    await tab.keyboard.press("Shift+ArrowLeft");
    await tab.keyboard.type("Z");
    assert.equal(await input.inputValue(), "ABZ");
    await tab.keyboard.press("Escape");
    await wait(engine === "chromium" ? 7 : 4);
    assert.equal(await text(), "ABZ");
    console.log(engine, "composition cancel, backward anchor, preview, commit and interrupted preedit");
  });
}

async function labelInputKeys(browser, engine) {
  await withPaintFixture(browser, engine, "turned", async (canvas, tab) => {
    const position = await canvas.evaluate(c => {
      const { e, f } = c.getContext("2d").getTransform();
      return { x: e + 100, y: f + 170 };
    });
    const input = tab.locator("textarea.label-input:focus");
    const wait = rev => tab.locator(`[data-revision="${rev}"][aria-busy="false"]`).waitFor();
    const text = () => tab.workers()[0].evaluate(() => {
      const g = self.viewportTestGraph();
      return g.getChildren(g.getPages()[0].id)[1].text;
    });
    await canvas.dblclick({ position });
    await input.waitFor();
    await tab.keyboard.press("Tab");
    await tab.locator('[aria-busy="false"] canvas:focus').waitFor();
    await tab.keyboard.press("Shift+Tab");
    await wait(0);
    await canvas.press("Enter");
    await input.waitFor();
    await tab.keyboard.type("New");
    await tab.keyboard.press("ControlOrMeta+z");
    await tab.keyboard.press("Escape");
    await wait(0);
    assert.equal(await text(), "Turn 0");
    await canvas.press("Enter");
    await input.waitFor();
    await tab.keyboard.type("Hel");
    const y = await canvas.evaluate(c => c.getContext("2d").getTransform().f);
    await canvas.hover({ position });
    await tab.mouse.wheel(0, 40);
    await tab.waitForFunction(({ c, y }) => c.getContext("2d").getTransform().f !== y, { c: await canvas.elementHandle(), y });
    await input.waitFor();
    await tab.keyboard.type("lo");
    assert.equal(await input.inputValue(), "Hello");
    await wait(0);
    await tab.keyboard.press("ControlOrMeta+s");
    await wait(1);
    await input.waitFor();
    assert.equal(await text(), "Hello");
    await tab.keyboard.type(" there");
    await tab.keyboard.press("Escape");
    await wait(2);
    assert.equal(await text(), "Hello there");
    await canvas.press("Enter");
    await input.waitFor();
    await tab.keyboard.press("Backspace");
    await tab.keyboard.press("Escape");
    await wait(3);
    assert.equal(await text(), "");
    await canvas.press("Enter");
    await input.waitFor();
    await tab.keyboard.type("Hello there");
    await tab.evaluate(() => {
      const create = window.createImageBitmap;
      window.restoreDecoder = () => { window.createImageBitmap = create; };
      window.createImageBitmap = async () => { throw new DOMException("Decode unavailable", "InvalidStateError"); };
    });
    await tab.keyboard.press("ControlOrMeta+s");
    await wait(4);
    await tab.evaluate(() => window.restoreDecoder());
    await input.waitFor();
    await tab.keyboard.press("Escape");
    await tab.locator('[aria-busy="false"] canvas:focus').waitFor();
    assert.equal(await text(), "Hello there");
    await wait(4);
    console.log(engine, "typing across undo, wheel and save, deliberate clear, failed decode");
  });
}

async function typeLabel(browser, engine) {
  await withPaintFixture(browser, engine, "turned", async (canvas, tab) => {
    const position = await canvas.evaluate(c => {
      const { e, f } = c.getContext("2d").getTransform();
      return { x: e + 100, y: f + 170 };
    });
    const input = tab.locator("textarea.label-input:focus");
    const contents = () => tab.workers()[0].evaluate(() => {
      const g = self.viewportTestGraph();
      return g.getChildren(g.getPages()[0].id)[1].text;
    });
    const wait = (revision, dirty) => tab.locator(`[data-revision="${revision}"][data-dirty="${dirty}"][aria-busy="false"]`).waitFor();
    await canvas.dblclick({ position });
    await input.waitFor();
    await tab.keyboard.type("New");
    await tab.keyboard.press("Enter");
    await tab.keyboard.insertText("A\u0301 😀");
    const text = "New\nA\u0301 😀";
    assert.equal(await input.inputValue(), text);
    await wait(0, false);
    assert.equal(await contents(), "Turn 0");
    await tab.waitForFunction(c => {
      const ctx = c.getContext("2d"), { e, f } = ctx.getTransform();
      const { data } = ctx.getImageData(e + 30, f + 94, 28, 140);
      return data.some((v, i) => i % 4 === 0 && v < 80);
    }, await canvas.elementHandle());
    await canvas.screenshot({ path: capture + "/" + engine + "-typing.png" });
    await tab.keyboard.press("Escape");
    await wait(1, true);
    assert.equal(await contents(), text);
    await tab.getByTestId("undo").click();
    await wait(2, false);
    assert.equal(await contents(), "Turn 0");
    await tab.getByTestId("redo").click();
    await wait(3, true);
    assert.equal(await contents(), text);
    await canvas.press("Enter");
    await input.waitFor();
    await tab.keyboard.type("Fast");
    await input.evaluate(el => el.blur());
    await wait(4, true);
    assert.equal(await contents(), "Fast");
    const oversized = "中\n".repeat(600);
    for (const exit of ["Escape", "blur"]) {
      await canvas.press("Enter");
      await input.waitFor();
      await input.fill(oversized);
      if (exit === "Escape") await tab.keyboard.press("Escape");
      else await input.evaluate(el => el.blur());
      await wait(4, true);
      await input.waitFor();
      assert.equal(await input.inputValue(), oversized);
      assert.equal(await contents(), "Fast");
      await input.fill(exit === "Escape" ? "Fast" : "Short");
      await tab.keyboard.press("Escape");
      await input.waitFor({ state: "hidden" });
    }
    await wait(5, true);
    assert.equal(await contents(), "Short");
    console.log(engine, "typed, committed on Escape and blur, corrected rejected drafts");
  });
}

async function selectLabelText(browser, engine) {
  for (const [fixture, x, y, expected] of [
    ["loose", 550, 70, "Happy glyphs\nHappy again"], ["turned", 100, 170, "Turn 0"],
  ]) await withPaintFixture(browser, engine, fixture, async (canvas, tab) => {
    const position = await canvas.evaluate((c, [x, y]) => {
      const { e, f } = c.getContext("2d").getTransform();
      return { x: e + x, y: f + y };
    }, [x, y]);
    await canvas.click({ position });
    const selected = tab.locator('[data-revision="0"][data-dirty="false"][aria-busy="false"][data-selection]:not([data-selection=""])');
    await selected.waitFor();
    const copy = () => canvas.evaluate((c, host) => {
      const clipboardData = new DataTransfer();
      const event = new Event("copy", { bubbles: true, cancelable: true, composed: true });
      Object.defineProperty(event, "clipboardData", { value: clipboardData });
      (host ? c.getRootNode().host : c).dispatchEvent(event);
      return event.defaultPrevented ? clipboardData.getData("text/plain") : null;
    }, fixture === "turned");
    const blue = () => canvas.evaluate((c, turned) => {
      const ctx = c.getContext("2d"), { e, f } = ctx.getTransform();
      const { data } = ctx.getImageData(e + (turned ? 64 : 10), f + (turned ? 91 : 48),
        turned ? 54 : 400, turned ? 140 : 100);
      let count = 0;
      for (let i = 0; i < data.length; i += 4) if (data[i+2] - data[i] > 50) count++;
      return count;
    }, fixture === "turned");
    const initial = await blue();
    await canvas.dblclick({ position });
    await selected.waitFor();
    assert.equal(await copy(), expected);
    await tab.keyboard.press("Escape");
    await canvas.press("Escape");
    await tab.locator('[data-selection=""][aria-busy="false"]').waitFor();
    await canvas.dblclick({ position });
    await selected.waitFor();
    assert.equal(await copy(), expected);
    await tab.keyboard.press("Escape");
    // Cancel before the worker can return the geometry.
    await canvas.evaluate(c => {
      for (const key of ["Enter", "Escape"])
        c.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
    });
    await selected.waitFor();
    assert.equal(await blue(), initial);
    assert.equal(await copy(), null);
    await canvas.press("Enter");
    await selected.waitFor();
    assert.equal(await copy(), expected);
    const added = await blue() - initial;
    console.log(engine, fixture, "text selection", added);
    assert(added > 1000);
    await canvas.screenshot({ path: capture + "/" + engine + "-" + fixture + "-selected.png" });
    await tab.keyboard.press("Escape");
    await selected.waitFor();
    assert.equal(await copy(), null);
    assert.equal(await blue(), initial);
    await canvas.press("Enter");
    await selected.waitFor();
    await canvas.evaluate(c => c.getRootNode().activeElement.blur());
    assert.equal(await copy(), null);
    assert.equal(await blue(), initial);
    if (fixture === "turned") {
      // WebKit can detach a focused canvas without delivering blur.
      await tab.getByTestId("file-menu").click();
      await tab.getByTestId("file-new-design").click();
      const blank = tab.locator('[data-selection=""][aria-busy="false"]');
      await blank.waitFor();
      await tab.keyboard.press("Control+Shift+Tab");
      await selected.waitFor();
      await canvas.press("Enter");
      await selected.waitFor();
      assert.equal(await copy(), expected);
      await tab.keyboard.press("Control+Tab");
      await blank.waitFor();
      assert.equal(await copy(), null);
      await tab.getByTestId("insert").click();
      const rectangle = tab.locator('[data-revision="1"][aria-busy="false"]');
      await rectangle.waitFor();
      await tab.keyboard.press("Control+Shift+Tab");
      await selected.waitFor();
      assert.equal(await copy(), null);
      await canvas.press("Enter");
      await selected.waitFor();
      assert.equal(await copy(), expected);
      await tab.keyboard.press("Control+Tab");
      await rectangle.waitFor();
      assert.equal(await copy(), null);
      await tab.keyboard.press("Control+Shift+Tab");
      await selected.waitFor();
      assert.equal(await copy(), null);
    }
    await canvas.press("Escape");
    await tab.locator('[data-selection=""][aria-busy="false"]').waitFor();
  });
}

async function mirroredLabel(browser, engine) {
  await withPaintFixture(browser, engine, "mirrored-label", async (canvas, tab) => {
    const position = await canvas.evaluate(c => {
      const { e, f } = c.getContext("2d").getTransform();
      return { x: e + 150, y: f + 160 };
    });
    await canvas.click({ position });
    const selected = tab.locator('[data-revision="0"][aria-busy="false"][data-selection]:not([data-selection=""])');
    await selected.waitFor();
    await canvas.press("Enter");
    await selected.waitFor();
    const halves = await canvas.evaluate(c => {
      const ctx = c.getContext("2d"), { e, f } = ctx.getTransform();
      return [15, 95].map(x => {
        const { data } = ctx.getImageData(e + x, f + 144, 70, 50);
        let ink = 0, blue = 0;
        for (let i = 0; i < data.length; i += 4) {
          if (data[i] < 80) ink++;
          if (data[i+2] - data[i] > 50) blue++;
        }
        return [ink, blue];
      });
    });
    console.log(engine, "mirrored ink and selection", halves);
    assert.deepEqual(halves[0], [0, 0]);
    assert(halves[1][0] > 100 && halves[1][1] > 500);
    // Observe the trusted route only. Stop propagation before any handler
    // can set clipboard data and leave no native selection to copy.
    await canvas.evaluate(c => {
      getSelection().removeAllRanges();
      const root = c.getRootNode();
      root.getSelection?.()?.removeAllRanges();
      window.addEventListener("copy", e => {
        e.stopImmediatePropagation();
        window.copyRoute = e.isTrusted && e.composedPath().includes(root.host) && root.activeElement?.matches("textarea.label-input");
      }, { capture: true, once: true });
    });
    await tab.keyboard.press("ControlOrMeta+c");
    await tab.waitForFunction(() => window.copyRoute !== undefined);
    assert(await tab.evaluate(() => window.copyRoute));
    await canvas.screenshot({ path: capture + "/" + engine + "-mirror-selected.png" });
  });
}

async function labelClipboard(browser, engine) {
  await withPaintFixture(browser, engine, "turned", async (canvas, tab) => {
    const position = await canvas.evaluate(c => {
      const { e, f } = c.getContext("2d").getTransform();
      return { x: e + 100, y: f + 170 };
    });
    await canvas.click({ position });
    const wait = revision => tab.locator(`[data-revision="${revision}"][aria-busy="false"][data-selection]:not([data-selection=""])`).waitFor();
    await wait(0);
    const clipboard = (type, value = "") => canvas.evaluate((c, [type, value]) => {
      const clipboardData = new DataTransfer();
      if (type === "paste") {
        clipboardData.setData("text/html", "<b>Ignore this</b>");
        if (value) clipboardData.setData("text/plain", value);
      }
      const event = new Event(type, { bubbles: true, cancelable: true, composed: true });
      Object.defineProperty(event, "clipboardData", { value: clipboardData });
      c.getRootNode().host.dispatchEvent(event);
      return event.defaultPrevented ? clipboardData.getData("text/plain") : null;
    }, [type, value]);
    const contents = () => tab.workers()[0].evaluate(() => {
      const g = self.viewportTestGraph();
      return g.getChildren(g.getPages()[0].id)[1].text;
    });
    const pixels = () => canvas.evaluate(c => {
      const ctx = c.getContext("2d"), { e, f } = ctx.getTransform();
      return ctx.getImageData(e + 63, f + 94, 54, 150).data.reduce((hash, byte) => Math.imul(hash ^ byte, 16777619), 0);
    });
    const originalImage = await pixels();
    const pasted = "A\u0301 😀\nNext";
    assert.equal(await clipboard("paste", pasted), null);
    await canvas.press("Enter");
    await wait(0);
    assert.equal(await clipboard("paste"), null);
    assert.equal(await clipboard("paste", pasted), pasted);
    await wait(1);
    assert.equal(await contents(), pasted);
    const pastedImage = await pixels();
    assert.notEqual(pastedImage, originalImage);
    await canvas.screenshot({ path: capture + "/" + engine + "-pasted.png" });
    assert.equal(await clipboard("cut"), null);
    await canvas.press("Enter");
    await wait(1);
    assert.equal(await clipboard("cut"), pasted);
    await wait(2);
    assert.equal(await contents(), "");
    const emptyImage = await pixels();
    assert.notEqual(emptyImage, pastedImage);
    for (const [revision, expected, image] of [[3, pasted, pastedImage], [4, "Turn 0", originalImage],
                                            [5, pasted, pastedImage], [6, "", emptyImage]]) {
      await tab.getByTestId(revision < 5 ? "undo" : "redo").click();
      await wait(revision);
      assert.equal(await contents(), expected);
      assert.equal(await pixels(), image);
      await tab.locator(`[data-dirty="${revision !== 4}"]`).waitFor();
    }
    console.log(engine, "plain text paste, cut and history");
  });
}

async function replaceLabel(browser, engine, preview = false) {
  const tab = await browser.newPage();
  try {
    await tab.route("**/*", localOnly);
    await tab.goto(origin);
    const bytes = await readFile(capture + (preview ? "/overlap-draft.fig" : "/overlap-loose.fig"));
    const tasks = preview ? [] : [...await readFile(capture + "/overlap-tasks.fig")];
    const runs = preview ? [] : [...await readFile(capture + "/overlap-runs.fig")];
    const result = await tab.evaluate(async ({ data, preview, runs, tasks }) => {
      let worker, revision = 0;
      function start() {
        worker = new Worker("/engine/worker.js", { type: "module" });
        revision = 0;
      }
      const ask = args => new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(Error("Text replacement timeout")), 15000);
        worker.onerror = event => reject(Error(event.message));
        worker.onmessage = ({ data }) => {
          clearTimeout(timer);
          if (data.error) return resolve(data.error);
          revision = data.result.revision ?? revision;
          resolve(data.result);
        };
        worker.postMessage({ op: "apply", requestId: crypto.randomUUID(), revision, ...args });
      });
      start();
      try {
        const opened = await ask({ op: "open", name: "Labels.fig", data: new Uint8Array(data).buffer });
        const id = opened.rows.find(row => row.name === (preview ? "Turn 3" : "loose 1")).id;
        const image = state => state.images.find(i => i.id === id);
        const same = (a, b) => a.dx === b.dx && a.dy === b.dy && a.data.length === b.data.length &&
          a.data.every((v, i) => v === b.data[i]);
        if (preview) {
          const draft = text => ask({ op: "draftText", id, text });
          const point = (distance, args = {}) => ask({ op: "draftPoint", id, text,
            x: 588 + (distance - 80) * Math.cos(Math.PI / 6) + 7.5,
            y: 170 + (distance - 80) / 2 - 15 * Math.cos(Math.PI / 6), ...args });
          const text = "A\u0301 😀";
          if (await point(0) !== "Invalid text selection") throw Error("Point without selection");
          if (await draft("X") !== "Invalid text selection") throw Error("Draft without selection");
          await ask({ intent: { kind: "select", ids: [id] } });
          const move = (motion, offset, anchor = offset, extend = false, value = "ABC\nABC  \nABC") =>
            ask({ op: "draftMove", id, text: value, motion, offset, anchor, extend });
          const moves = [
            await move("down", 1), await move("up", 5, 6, true),
            await move("start", 5, 1, true), await move("end", 5),
            await move("wordLeft", 7), await move("wordRight", 4, 4, true),
            await move("start", 3, 3, false, "אב 1"), await move("end", 3, 3, false, "אב 1"),
          ];
          if (await move("up", -1) !== "Invalid text motion" ||
              await move("down", 2, 90) !== "Invalid text motion" ||
              await move("other", 0) !== "Invalid text motion") throw Error("Invalid motion accepted");
          const empty = await draft("");
          if (await point(0, { revision: 1 }) !== "Revision changed" ||
              await point(0, { text: "\ud800" }) !== "Invalid text draft" ||
              await point(0, { x: NaN }) !== "Invalid text point" ||
              await point(0, { text: "中\n".repeat(600) }) !== "text-too-large")
            throw Error("Invalid draft point accepted");
          const distances = [0, 9, 18, 27, 36, 45, 54, 63, 150];
          const points = [];
          for (const distance of distances) points.push(await point(distance));
          const first = await draft("A");
          const final = await draft(text);
          const tooBig = await draft("中\n".repeat(600));
          const invalid = await draft("\ud800");
          const copy = await ask({ op: "save" });
          const before = await ask({ op: "ack", written: true });
          const selected = await ask({ op: "selectText", id });
          const edited = await ask({ intent: { kind: "replaceText", id, start: 0, end: selected.text.length, text } });
          for (const [i, distance] of distances.entries()) {
            const committed = await point(distance, { op: "textPoint" });
            if (!points[i].top || !points[i].bottom || JSON.stringify(points[i]) !== JSON.stringify(committed))
              throw Error("Draft caret differs from committed text at " + distance);
          }
          const undone = await ask({ intent: { kind: "undo" } });
          worker.terminate();
          start();
          const reopened = await ask({ op: "open", name: "Draft.fig", data: copy.data });
          const shadow = reopened.rows.find(row => row.name === "Shadow").id;
          await ask({ intent: { kind: "select", ids: [shadow] } });
          const lines = "One\nTwo\nThree\nFour";
          const overflow = await ask({ op: "draftText", id: shadow, text: lines });
          const committed = await ask({ intent: { kind: "replaceText", id: shadow, start: 0, end: 2, text: lines } });
          if (!same(overflow.images[0], committed.images.find(i => i.id === shadow)))
            throw Error("Clipped draft for translucent label with shadow");
          return {
            moves: moves.map(m => [m.offset, m.anchor]),
            offsets: [...new Set(points.map(p => p.offset))],
            empty: empty.images.length, carets: [empty, first, final].every(r => r.caret?.y1 > r.caret?.y0),
            tooBig, invalid, original: selected.text,
            history: [before.revision, before.dirty, !!before.undo, !!before.redo, edited.revision, undone.dirty],
            images: [same(image(first), image(final)), same(image(final), image(edited)),
              same(image(opened), image(undone)), same(image(opened), image(reopened))],
          };
        }
        const mixed = opened.rows.find(row => row.name === "loose 6").id;
        await ask({ intent: { kind: "select", ids: [mixed] } });
        const original = await ask({ op: "selectText", id: mixed });
        const unchanged = await ask({ op: "draftText", id: mixed, text: original.text });
        if (!same(opened.images.find(i => i.id === mixed), unchanged.images[0]))
          throw Error("Unchanged draft lost mixed paragraph styles");
        const changes = [{ start: 0, end: 5, text: "New" }, { start: 11, end: 16, text: "Old" }];
        const rich = { id: mixed, text: "New glyphs\nOld again", changes };
        const draft = await ask({ ...rich, op: "draftText" });
        const flat = await ask({ op: "draftText", id: mixed, text: rich.text });
        if (same(draft.images[0], flat.images[0])) throw Error("Draft flattened mixed paragraphs");
        if (await ask({ ...rich, op: "draftText", text: "Mismatch" }) !== "Invalid text draft")
          throw Error("Mismatched draft accepted");
        const point = await ask({ ...rich, op: "draftPoint", x: 62, y: 318 });
        const movement = await ask({ ...rich, op: "draftMove", motion: "start", offset: 14, anchor: 14, extend: false });
        if (movement.offset !== 11) throw Error("Wrong second paragraph start");
        const largeText = "Line\n".repeat(600);
        if (await ask({ intent: { ...rich, kind: "editText", text: "Mismatch" } }) !== "invalid" ||
            await ask({ intent: { ...rich, kind: "editText", text: rich.text + largeText,
              changes: [...changes, { start: rich.text.length, end: rich.text.length, text: largeText }] } }) !== "text-too-large")
          throw Error("Invalid or oversized rich edit accepted");
        const changed = await ask({ intent: { ...rich, kind: "editText" } });
        if (changed.revision !== 1 || !same(draft.images[0], changed.images.find(i => i.id === mixed)))
          throw Error("Rich text edit differs from draft");
        if (!point.top || JSON.stringify(point) !== JSON.stringify(await ask({ op: "textPoint", id: mixed, x: 62, y: 318 })))
          throw Error("Rich text point differs from commit");
        const richCopy = await ask({ op: "save" });
        await ask({ op: "ack", written: true });
        const restored = await ask({ intent: { kind: "undo" } });
        if (!same(unchanged.images[0], restored.images.find(i => i.id === mixed))) throw Error("Rich undo failed");
        worker.terminate();
        start();
        const again = await ask({ op: "open", name: "Rich.fig", data: richCopy.data });
        if (!same(draft.images[0], again.images.find(i => i.id === mixed))) throw Error("Saved list styles changed");
        const bullets = await ask({ intent: { kind: "formatText", id: mixed, start: 0, end: 11, toggle: "bullets" } });
        const listed = bullets.images.find(i => i.id === mixed);
        if (same(draft.images[0], listed)) throw Error("Bullet shortcut did not repaint");
        const listCopy = await ask({ op: "save" });
        await ask({ op: "ack", written: true });
        worker.terminate();
        start();
        const listAgain = await ask({ op: "open", name: "Bullets.fig", data: listCopy.data });
        if (!same(listed, listAgain.images.find(i => i.id === mixed))) throw Error("Reopened bullets changed");
        worker.terminate();
        start();
        const todo = await ask({ op: "open", name: "Tasks.fig", data: new Uint8Array(tasks).buffer });
        const tasksId = todo.rows.find(row => row.name === "Tasks").id;
        const boxes = state => state.images.find(i => i.id === tasksId);
        const tick = { kind: "formatText", id: tasksId, start: 0, end: 0, toggle: "check" };
        const done = await ask({ intent: tick });
        if (done.revision !== 1 || same(boxes(todo), boxes(done))) throw Error("Checkbox did not change");
        const unticked = await ask({ intent: { kind: "undo" } });
        if (!same(boxes(todo), boxes(unticked))) throw Error("Checkbox undo failed");
        await ask({ intent: { kind: "redo" } });
        const checked = await ask({ op: "save" });
        await ask({ op: "ack", written: true });
        worker.terminate();
        start();
        const reopenedTasks = await ask({ op: "open", name: "Done.fig", data: checked.data });
        if (!same(boxes(done), boxes(reopenedTasks))) throw Error("Reopened checkbox changed");
        worker.terminate();
        start();
        const initial = await ask({ op: "open", name: "Runs.fig", data: new Uint8Array(runs).buffer });
        const target = initial.rows.find(row => row.name === "Runs").id;
        const pixels = state => state.images.find(i => i.id === target);
        const format = (toggle, start, end) => ask({ intent: { kind: "formatText", id: target, toggle, start, end } });
        const invalidFormat = await format("other", 0, 1);
        if (invalidFormat !== "invalid") throw Error("Unexpected format response " + invalidFormat);
        const bold = await format("bold", 0, 2);
        const italic = await format("italic", 1, 2);
        const underline = await format("underline", 3, 3);
        if (underline.revision !== 3 || same(pixels(initial), pixels(bold)) || same(pixels(bold), pixels(italic)) ||
            same(pixels(italic), pixels(underline))) throw Error("Formatting did not repaint");
        if (!same(pixels(italic), pixels(await ask({ intent: { kind: "undo" } }))) ||
            !same(pixels(underline), pixels(await ask({ intent: { kind: "redo" } })))) throw Error("Format history mismatch");
        const formatted = await ask({ op: "save" });
        await ask({ op: "ack", written: true });
        worker.terminate();
        start();
        const loaded = await ask({ op: "open", name: "Styled.fig", data: formatted.data });
        if (!same(pixels(underline), pixels(loaded))) throw Error("Reopened formatting changed");
        await ask({ intent: { kind: "select", ids: [target] } });
        if ((await ask({ op: "selectText", id: target })).text !== "AB test") throw Error("Formatting changed text");
        // Imported names such as Bold and Italic must follow a range's
        // new weight and slant through both the renderer and FIG writer.
        for (const [toggle, startAt, endAt] of [["bold", 0, 1], ["italic", 3, 7], ["bold", 3, 7]]) {
          worker.terminate();
          start();
          const source = await ask({ op: "open", name: "Runs.fig", data: new Uint8Array(runs).buffer });
          const styled = await format(toggle, startAt, endAt);
          const label = toggle + " at " + startAt;
          if (same(pixels(source), pixels(styled))) throw Error("Unchanged imported face " + label);
          const archive = await ask({ op: "save" });
          await ask({ op: "ack", written: true });
          worker.terminate();
          start();
          const restored = await ask({ op: "open", name: "Face.fig", data: archive.data });
          if (!same(pixels(styled), pixels(restored))) throw Error("Reopened imported face " + label);
        }
        worker.terminate();
        start();
        await ask({ op: "open", name: "Labels.fig", data: new Uint8Array(data).buffer });
        const intent = { kind: "replaceText", id, start: 0, end: 5, text: "Updated" };
        for (const line of ["Line", "مرحبا", "中"]) {
          const large = await ask({ intent: { ...intent, text: (line + "\n").repeat(600) } });
          if (large !== "text-too-large") throw Error(line + " oversize result: " + JSON.stringify(large).slice(0, 120));
        }
        const clean = await ask({ op: "save" });
        if (clean.revision !== 0 || !clean.data.byteLength) throw Error("Rejected text changed the save");
        const before = await ask({ op: "ack", written: true });
        if (before.dirty || before.undo || before.redo) throw Error("Rejected text changed history");
        const edited = await ask({ intent });
        const undone = await ask({ intent: { kind: "undo" } });
        const redone = await ask({ intent: { kind: "redo" } });
        const saved = await ask({ op: "save" });
        const ack = await ask({ op: "ack", written: true });
        worker.terminate();
        start();
        const reopened = await ask({ op: "open", name: "Saved.fig", data: saved.data });
        return {
          data: [...new Uint8Array(saved.data)],
          revisions: [edited.revision, undone.revision, redone.revision],
          dirty: [edited.dirty, undone.dirty, redone.dirty, ack.dirty, reopened.dirty],
          matches: [same(image(opened), image(edited)), same(image(opened), image(undone)),
            same(image(edited), image(redone)), same(image(edited), image(reopened))],
        };
      } finally { worker.terminate(); }
    }, { data: [...bytes], preview, runs, tasks });
    if (preview) {
      console.log(engine, "draft text", result);
      assert.deepEqual(result, {
        moves: [[5, null], [1, 6], [4, 1], [7, null], [4, null], [10, 4], [4, null], [0, null]],
        offsets: [0, 2, 3, 5], empty: 0, carets: true, tooBig: "text-too-large", invalid: "Invalid text draft", original: "Turn 3",
        history: [0, false, false, false, 1, false], images: [false, true, true, true],
      });
      return;
    }
    const { data, ...trace } = result;
    console.log(engine, "replace text", trace);
    await writeFile(capture + "/overlap-" + engine + "-replacement.fig", new Uint8Array(data));
    assert.deepEqual(trace, { revisions: [1, 2, 3], dirty: [true, false, true, false, false],
      matches: [false, true, true, true] });
  } finally { await tab.close(); }
}

async function labelCarets(browser, engine) {
  const tab = await browser.newPage();
  try {
    await tab.route("**/*", localOnly);
    await tab.goto(origin);
    for (const fixture of ["turned", "loose", "mixed-text", "truncated"]) {
      const path = capture + "/overlap-" + fixture;
      const points = JSON.parse(await readFile(path + "-carets.json", "utf8"));
      const actual = await tab.evaluate(async ({ data, points }) => {
        const worker = new Worker("/engine/worker.js", { type: "module" });
        const ask = args => new Promise((resolve, reject) => {
          const timer = setTimeout(() => reject(Error("Caret timeout")), 15000);
          worker.onerror = event => reject(Error(event.message));
          worker.onmessage = ({ data }) => {
            clearTimeout(timer);
            resolve(data.error ?? data.result);
          };
          worker.postMessage({ requestId: crypto.randomUUID(), revision: 0, ...args });
        });
        try {
          const opened = await ask({ op: "open", name: "Labels.fig", data: new Uint8Array(data).buffer });
          const results = [];
          for (const { id, x, y } of points) results.push(await ask({ op: "textPoint", id, x, y }));
          const query = { op: "textPoint", id: points[0].id, x: 0, y: 0 };
          const rejected = [];
          for (const changes of [{ id: opened.rows[0].id }, { x: NaN }, { revision: 1 }, { visit: 1 }])
            rejected.push(await ask({ ...query, ...changes }));
          const { revision, dirty, selection, images } = await ask({ op: "previousPage" });
          return { results, rejected, revision, dirty, selection, images: images.length };
        } finally { worker.terminate(); }
      }, { data: [...await readFile(path + ".fig")], points });
      assert.deepEqual(actual.rejected, ["Invalid text point", "Invalid text point", "Revision changed", "Page changed"]);
      assert.deepEqual([actual.revision, actual.dirty, actual.selection, actual.images], [0, false, [], 0]);
      let error = 0;
      for (const [i, point] of points.entries()) {
        const got = actual.results[i];
        assert.deepEqual([got.id, got.offset], [point.id, point.offset]);
        if (!point.top) {
          assert.deepEqual([got.top, got.bottom], [null, null]);
          continue;
        }
        for (const key of ["top", "bottom"])
          error = Math.max(error, Math.hypot(point[key].x - got[key].x, point[key].y - got[key].y));
      }
      console.log(engine, fixture, points.length, "caret points, max error", error);
      assert(error < 0.01);
    }
  } finally { await tab.close(); }
}

async function paintTurnedText(browser, engine) {
  const ref = await readFile(capture + "/overlap-turned.rgba");
  await withPaintFixture(browser, engine, "turned", async (canvas, tab) => {
    const got = await canvas.evaluate(c => {
      const ctx = c.getContext("2d"), { a, e, f } = ctx.getTransform();
      if (a !== 1) throw Error("Expected unit scale");
      return [...ctx.getImageData(Math.round(e), Math.round(f), 850, 340).data];
    });
    const counts = Array.from({ length: 5 }, () => [0, 0]);
    for (let i = 0; i < 850 * 340; i++) {
      const column = counts[Math.min(4, Math.floor((i % 850) / 166))];
      if (Math.abs(got[4 * i] - ref[4 * i]) > 8) column[0]++;
      if (ref[4 * i] < 128) column[1]++;
    }
    console.log(engine, "rotated text", counts);
    for (const [wrong, dark] of counts) {
      assert(dark > 900);
      assert.equal(wrong, 0);
    }
    const ids = await tab.workers()[0].evaluate(() => {
      const g = self.viewportTestGraph();
      return Object.fromEntries(g.getChildren(g.getPages()[0].id).map(n => [n.name, n.id]));
    });
    async function hit(x, name) {
      const position = await canvas.evaluate((c, x) => {
        const { a, e, f } = c.getContext("2d").getTransform();
        return { x: e + a * x, y: f + a * 170 };
      }, x);
      await canvas.click({ position });
      await tab.locator(`[data-selection="${ids[name]}"][data-revision="0"][aria-busy="false"]`).waitFor();
    }
    await hit(123, "Turn 0");
    await hit(124, "Paper");
    await canvas.evaluate(c => {
      const { e, f } = c.getContext("2d").getTransform(), box = c.getBoundingClientRect();
      for (let i = 0; i < 10; i++)
        c.dispatchEvent(new WheelEvent("wheel", { bubbles: true, cancelable: true, ctrlKey: true,
          deltaY: -5, clientX: Math.round(box.left + e + 120), clientY: Math.round(box.top + f + 170) }));
    });
    await tab.waitForFunction(c => Math.abs(c.getContext("2d").getTransform().a - 2) < 0.00001, await canvas.elementHandle());
    await hit(121, "Turn 0");
    await hit(122, "Paper");
  });
}

// Outside the emoji every pixel matches Core. Core's marks say where each one goes.
async function paintEmoji(browser, engine) {
  const want = [...await readFile(capture + "/overlap-emoji.rgba")];
  const texts = JSON.parse(await readFile(capture + "/overlap-emoji.json", "utf8"));
  let name = "emoji";
  for (let round = 0; round < 2; round++) {
    await withPaintFixture(browser, engine, name, async (canvas, tab) => {
      const shown = await canvas.evaluate((c, { want, texts }) => {
        const ctx = c.getContext("2d"), { a, e, f } = ctx.getTransform(), width = 850, height = 340;
        if (a !== 1) throw Error("Expected unit scale");
        const got = ctx.getImageData(Math.round(e), Math.round(f), width, height).data;
        // The page behind an emoji comes from its corner, since one is half transparent.
        const marks = texts.map((_, i) => {
          let left = width, top = height, right = 0, bottom = 0;
          for (let at = 0; at < want.length; at += 4) {
            const [r, g, b] = want.slice(at, at + 3), mark = 255 - (i + 1) * 10;
            const solid = r === 255 && g === 0 && Math.abs(b - mark) < 3;
            const faint = r === 255 && Math.abs(g - 128) < 3 && Math.abs(b - (mark + 255) / 2) < 3;
            if (!solid && !faint) continue;
            const x = at / 4 % width, y = Math.floor(at / 4 / width);
            left = Math.min(left, x); right = Math.max(right, x + 1); top = Math.min(top, y); bottom = Math.max(bottom, y + 1);
          }
          return { left, top, right, bottom };
        });
        let outside = 0;
        for (let at = 0; at < want.length; at += 4) {
          const x = at / 4 % width, y = Math.floor(at / 4 / width);
          if (marks.some(m => x >= m.left - 1 && x <= m.right && y >= m.top - 1 && y <= m.bottom)) continue;
          if ([0, 1, 2].some(i => Math.abs(got[at + i] - want[at + i]) > 8)) outside++;
        }
        const pictures = texts.map((text, i) => {
          // The mark's edges fall between pixels, so try quarter steps around it.
          const { left, top, right, bottom } = marks[i], size = right - left < 30 ? 24 : 36, room = size + 4;
          const big = new OffscreenCanvas(160, 160), draw = big.getContext("2d");
          draw.font = '160px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji"';
          draw.fillText(text, 0, 160 * 0.8775);
          // Browsers shrink pictures differently. Average the pixels under each spot.
          const source = draw.getImageData(0, 0, 160, 160).data, strength = text === "🌍" ? 0.5 : 1;
          const at = (x, y, part) => {
            let sum = 0, count = 0;
            for (let v = Math.ceil(y * 160 / size); v < (y + 1) * 160 / size; v++)
              for (let u = Math.ceil(x * 160 / size); u < (x + 1) * 160 / size; u++, count++)
                if (u >= 0 && v >= 0 && u < 160 && v < 160)
                  sum += (255 - source[(v * 160 + u) * 4 + part]) * source[(v * 160 + u) * 4 + 3] / 255;
            return 255 - strength * sum / count;
          };
          let wrong = Infinity, blank = 0;
          for (let dx = 0; dx <= 2; dx += 0.25) for (let dy = 0; dy <= 2; dy += 0.25) {
            let off = 0, ink = 0;
            for (let y = 1; y < room - 1; y++) for (let x = 1; x < room - 1; x++) for (let part = 0; part < 3; part++) {
              const value = at(x - 1 - dx, y - 1 - dy, part);
              off += Math.abs(got[((y + top - 2) * width + x + left - 2) * 4 + part] - value);
              ink += 255 - value;
            }
            if (off < wrong) [wrong, blank] = [Math.round(off), Math.round(ink)];
          }
          return { text, size: [right - left, bottom - top], wrong, blank };
        });
        return { outside, pictures };
      }, { want, texts });
      console.log(engine, "emoji", round, JSON.stringify(shown));
      await canvas.screenshot({ path: capture + "/" + engine + "-emoji.png" });
      assert.equal(shown.outside, 0, engine + " text around emoji");
      assert.equal(shown.pictures.length, 10);
      for (const { text, size, wrong, blank } of shown.pictures)
        assert(size[0] > 20 && blank > 0 && wrong < blank / 10, engine + " emoji " + text);
      await tab.getByTestId("insert").click();
      await tab.locator('[data-revision="1"][aria-busy="false"]').waitFor();
      await tab.getByTestId("undo").click();
      await tab.locator('[data-revision="2"][aria-busy="false"]').waitFor();
      await tab.getByTestId("save").click();
      await tab.locator('[data-saved="2"][aria-busy="false"]').waitFor();
      const pending = tab.waitForEvent("download");
      await tab.getByRole("link", { name: "Download FIG" }).click();
      name = engine + "-emoji-saved";
      await (await pending).saveAs(capture + "/overlap-" + name + ".fig");
    }, { persistent: true });
  }
}

async function openFile(tab, file) {
  const pending = tab.waitForEvent("filechooser");
  await tab.getByTestId("home-open").click();
  await (await pending).setFiles(file);
  await tab.locator('[data-revision="0"][data-dirty="false"][aria-busy="false"]').waitFor();
}

// A window whose Fontsource requests are recorded and answered by the stand-in.
async function fontWindow(profile, asked, answer) {
  const tab = await profile.newPage();
  tab.setDefaultTimeout(8000);
  tab.on("pageerror", error => errors.push(error.message));
  await tab.route("**/*", localOnly);
  await tab.route(url => ["api.fontsource.org", "cdn.jsdelivr.net"].includes(url.hostname), async route => {
    const request = route.request();
    asked.push({ url: request.url(), headers: await request.allHeaders() });
    if (answer() === "offline") return route.abort();
    if (answer() === "silent") return;
    if (answer() === "slow") await new Promise(resolve => setTimeout(resolve, 400));
    const file = await fontsource(request.url(), source + "/tests/fixtures/fonts");
    return route.fulfill(file ? { contentType: file.type, body: file.body, headers: { "Access-Control-Allow-Origin": "*" } } : { status: 404 });
  });
  await tab.goto(origin);
  return tab;
}

// Empty the downloaded fonts in a new window, as a person does.
async function forgetFonts(tab) {
  const clear = tab.getByTestId("settings-clear-fonts");
  await tab.keyboard.press("ControlOrMeta+,");
  await tab.locator('[data-testid="settings-clear-fonts"][aria-disabled="false"]').waitFor();
  await clear.focus();
  await clear.press("Enter");
  await tab.getByTestId("font-cache-cleared").waitFor();
  assert.equal(await tab.getByTestId("font-cache-count").textContent(), "0 fonts · 0 MB");
  assert.equal(await clear.getAttribute("aria-disabled"), "true");
  assert(await clear.evaluate(el => el.matches(":focus")));
  await tab.close();
}

// The list of missing fonts matches Core's for the same file.
async function paintMissingFonts(browser, engine) {
  const profile = await browser.browserType().launchPersistentContext("", { locale: "en", colorScheme: "light", viewport: { width: 1400, height: 900 } });
  const asked = [];
  let answer = "offline";
  const idle = '[data-revision="0"][data-dirty="false"][aria-busy="false"]';
  const lines = issues => issues.map(({ family, name, status, substitute, layers }) => family + " " + name +
    (status === "saved-glyphs" ? " · looks as saved; edits switch to " + substitute : " → " + substitute) +
    (layers.length === 1 ? "1 affected layer" : layers.length + " affected layers"));
  try {
    const want = JSON.parse(await readFile(capture + "/overlap-font-issues.json", "utf8"));
    assert.deepEqual(want.map(({ family, status }) => [family, status]),
      [["Figma Hand", "substituted"], ["Roboto Mono", "saved-glyphs"], ["Zeta Gone", "saved-glyphs"]]);
    const tab = await fontWindow(profile, asked, () => answer);
    const banner = tab.getByTestId("font-status-banner"), rows = tab.getByTestId("font-status-issue");
    const select = tab.getByTestId("font-status-select"), retry = tab.getByTestId("font-status-retry");
    const toggle = tab.getByTestId("font-status-toggle"), heading = banner.locator("p");
    await tab.getByTestId("welcome-skip").click();
    await openFile(tab, capture + "/overlap-font-issues.fig");
    await banner.waitFor();
    assert.equal(await heading.textContent(), "3 font faces are unavailable or substituted");
    assert.equal(await heading.getAttribute("role"), "alert");
    assert.equal(await rows.count(), 0);
    await toggle.press("Enter");
    assert.equal(await toggle.getAttribute("aria-expanded"), "true");
    assert.equal(await toggle.getAttribute("aria-label"), "Hide font issues");
    assert.deepEqual(await rows.allTextContents(), lines(want));
    await tab.screenshot({ path: capture + "/" + engine + "-font-issues.png" });
    // Include hidden labels and text inside closed frames.
    await select.click();
    await tab.locator('[data-selection*=","][aria-busy="false"]').waitFor();
    const picked = await tab.locator("[data-selection]").getAttribute("data-selection");
    const names = await tab.workers()[0].evaluate(ids => ids.map(id => self.viewportTestGraph().getNode(id).name), picked.split(","));
    assert.deepEqual(names.sort(), want.flatMap(issue => issue.layers).sort());
    await tab.screenshot({ path: capture + "/" + engine + "-font-selected.png" });
    await tab.locator(idle).waitFor();
    const canvas = tab.locator("canvas[tabindex]:visible");
    assert(await canvas.evaluate(c => c.matches(":focus")));
    // The next page lacks nothing.
    await canvas.press("PageDown");
    await banner.waitFor({ state: "hidden" });
    await canvas.press("PageUp");
    await banner.waitFor();
    assert.equal(await rows.count(), 3);
    await tab.setViewportSize({ width: 390, height: 844 });
    assert(await banner.evaluate(el => el.scrollWidth <= el.clientWidth));
    assert((await canvas.boundingBox()).height > 100);
    await tab.screenshot({ path: capture + "/" + engine + "-font-issues-mobile.png" });
    await tab.setViewportSize({ width: 1400, height: 900 });
    // Retrying asks again once the network is back.
    await tab.keyboard.press("ControlOrMeta+,");
    await tab.getByTestId("settings-online-fonts").click();
    await tab.locator('[data-testid="settings-online-fonts"][aria-pressed="true"]').waitFor();
    await tab.locator(idle).waitFor();
    await tab.getByTestId("app-settings-done").click();
    assert(asked.length > 0);
    assert.equal(await rows.count(), 3);
    answer = "slow";
    await retry.press("Enter");
    assert.equal(await retry.textContent(), "Retrying…");
    await rows.nth(2).waitFor({ state: "detached" });
    await tab.locator(idle).waitFor();
    assert.deepEqual(await rows.allTextContents(), lines(want.filter(({ family }) => family !== "Roboto Mono")));
    assert.equal(await heading.textContent(), "2 font faces are unavailable or substituted");
    assert.equal(await retry.textContent(), "Retry fonts");
    assert(await retry.evaluate(button => button.matches(":focus")));
    // A retry reaches both panes when their pages lack the same font. The
    // notice then goes and gives focus to the canvas.
    answer = "offline";
    await forgetFonts(await fontWindow(profile, asked, () => answer));
    const pair = await fontWindow(profile, asked, () => answer);
    await openFile(pair, capture + "/overlap-font-pair.fig");
    const ready = pair.locator('[data-revision="0"][aria-busy="false"]'), notice = pair.getByTestId("font-status-banner");
    const panes = pair.locator("canvas[tabindex]:visible");
    const ink = index => panes.nth(index).evaluate(c => {
      const ctx = c.getContext("2d"), { a, e, f } = ctx.getTransform();
      const { data, width } = ctx.getImageData(Math.round(e), Math.round(f), Math.floor(190 * a), Math.floor(58 * a));
      let last = 0;
      for (let i = 0; i < data.length; i += 4) if (data[i] < 128) last = Math.max(last, i / 4 % width);
      return Math.round(last / a);
    });
    await notice.waitFor();
    const narrow = await ink(0);
    await pair.getByTestId("view-menu").click();
    await pair.getByTestId("split-right").click();
    await panes.nth(1).waitFor();
    await ready.waitFor();
    await panes.nth(1).press("PageDown");
    await ready.waitFor();
    answer = "files";
    await pair.getByTestId("font-status-retry").press("Enter");
    await notice.waitFor({ state: "hidden" });
    await ready.waitFor();
    const wide = [await ink(0), await ink(1)];
    console.log(engine, "retried pair", narrow, wide);
    assert.equal(wide[0], wide[1], engine + " left a pane without its font");
    assert.notEqual(wide[0], narrow);
    assert(await panes.nth(1).evaluate(c => c.matches(":focus")), engine + " lost focus");
    await pair.close();
    console.log(engine, "missing fonts listed, selected and retried");
  } finally {
    await profile.close();
  }
}

// Installed fonts need the browser's permission, then draw like Core with the
// same files. A stand-in answers for the browser and lists two of the fixtures.
async function paintSystemFonts(browser, engine) {
  const off = await readFile(capture + "/overlap-online-off.rgba"), on = await readFile(capture + "/overlap-online.rgba");
  const profile = await browser.browserType().launchPersistentContext("", { locale: "en", colorScheme: "light", viewport: { width: 2000, height: 1200 } });
  const folder = source + "/tests/fixtures/fonts/", idle = '[data-revision="0"][data-dirty="false"][aria-busy="false"]';
  const files = Object.fromEntries(await Promise.all([["mono", "RobotoMono-Latin-wght.woff2"], ["chinese", "NotoSansCJK-Test.otf"]]
    .map(async ([key, name]) => {
      const font = Buffer.from(await readFile(folder + name));
      if (key === "chinese") {
        // Name it Medium throughout, and give it that weight.
        font.writeUInt16BE(500, font.readUInt32BE(font.indexOf("OS/2") + 8) + 4);
        const [from, to] = ["Regular", "Medium "].map(name => Buffer.from(name, "utf16le").swap16());
        for (let at; (at = font.indexOf(from)) >= 0;) to.copy(font, at);
      }
      return [key, font.toString("base64")];
    })));
  // Each system looks for its own Chinese font. Core takes its closest weight.
  const families = { mono: ["Roboto Mono"], chinese: [{ darwin: "PingFang SC", win32: "Microsoft YaHei" }[process.platform] ?? "Noto Sans CJK SC"] };
  const asked = [];
  const start = async (state, answers, listed = ["mono", "chinese"]) => {
    const tab = await fontWindow(profile, asked, () => "offline");
    await tab.addInitScript(({ state, answers, listed, files, families }) => {
      const status = new EventTarget(), query = navigator.permissions.query.bind(navigator.permissions);
      const system = window.testFonts = { status, listed, calls: 0, reads: 0, answers };
      status.state = state;
      navigator.permissions.query = request => request.name === "local-fonts" ? Promise.resolve(status) : query(request);
      // Bring the fonts in just as the app sends a request to its worker.
      const post = Worker.prototype.postMessage;
      Worker.prototype.postMessage = function (message, ...rest) {
        post.call(this, message, ...rest);
        if (message.op !== system.op) return;
        system.op = null;
        system.listed = ["mono", "chinese"];
        dispatchEvent(new Event("focus"));
      };
      window.queryLocalFonts = async () => {
        system.calls++;
        if (status.state !== "granted") status.state = system.answers.shift();
        return status.state !== "granted" ? [] : system.listed.flatMap(key => families[key].map(family => ({
          family, fullName: family, style: key === "chinese" ? "Medium" : "Regular", postscriptName: family.replaceAll(" ", ""),
          async blob() { system.reads++; await new Promise(resolve => setTimeout(resolve, system.wait)); return new Blob([Uint8Array.from(atob(files[key]), c => c.charCodeAt(0))]); },
        })));
      };
    }, { state, answers, listed, files, families });
    await tab.reload();
    return tab;
  };
  const wrong = async (tab, want) => {
    const got = await tab.locator("canvas[tabindex]:visible").evaluate(c => {
      const ctx = c.getContext("2d"), { a, e, f } = ctx.getTransform();
      if (a !== 1) throw Error("Expected unit scale");
      return [...ctx.getImageData(Math.round(e), Math.round(f), 850, 340).data];
    });
    return got.reduce((sum, value, i) => sum + (i % 4 === 0 && Math.abs(value - want[i]) > 8), 0);
  };
  const matches = async (tab, want, what) => {
    for (let tries = 0; await wrong(tab, want) && tries < 40; tries++) await tab.waitForTimeout(100);
    assert.equal(await wrong(tab, want), 0, engine + " " + what);
  };
  try {
    let tab = await start("prompt", ["denied", "granted"]);
    await tab.getByTestId("welcome-skip").click();
    await openFile(tab, capture + "/overlap-online.fig");
    await matches(tab, off, "without installed fonts");
    assert.equal(await tab.evaluate(() => testFonts.calls), 0, engine + " asked for installed fonts unprompted");
    await tab.keyboard.press("ControlOrMeta+,");
    const allowIn = tab => tab.getByTestId("settings-system-fonts"), allow = allowIn(tab), hint = tab.getByTestId("system-fonts-hint");
    assert.equal(await allow.textContent(), "Allow");
    assert.equal(await allow.getAttribute("aria-label"), "Allow · System font access");
    assert.equal(await allow.getAttribute("aria-describedby"), await hint.getAttribute("id"));
    await allow.press("Enter");
    await tab.getByTestId("system-fonts-state").filter({ hasText: "Denied" }).waitFor();
    await matches(tab, off, "after a refusal");
    await allow.press("Enter");
    await allow.filter({ hasText: "Enabled" }).waitFor();
    assert(await allow.evaluate(button => button.matches(":focus")), engine + " kept focus");
    assert.equal(await allow.getAttribute("aria-disabled"), "true");
    assert.equal(await hint.textContent(), "System fonts are available.");
    assert.equal(await tab.getByTestId("system-fonts-state").count(), 0);
    await tab.getByTestId("settings").screenshot({ path: capture + "/" + engine + "-system-settings.png" });
    // Pressing it again does nothing.
    const calls = await tab.evaluate(() => testFonts.calls);
    await allow.press("Enter");
    await tab.getByTestId("app-settings-done").click();
    assert.equal(await tab.evaluate(() => testFonts.calls), calls);
    await matches(tab, on, "with installed fonts");
    await tab.locator(idle).waitFor();
    const reads = await tab.evaluate(() => testFonts.reads);
    console.log(engine, "installed fonts", calls, "lists", reads, "reads");
    assert(reads <= 6, engine + " read fonts " + reads + " times");
    await tab.getByTestId("insert").click();
    await tab.locator('[data-revision="1"][aria-busy="false"]').waitFor();
    await tab.getByTestId("undo").click();
    await tab.locator('[data-revision="2"][aria-busy="false"]').waitFor();
    await matches(tab, on, "after an edit");
    // A browser that remembers the answer is not asked again. A font installed
    // meanwhile appears when the window comes back.
    tab = await start("granted", [], ["mono"]);
    await openFile(tab, capture + "/overlap-online.fig");
    for (let tries = 0; !await wrong(tab, off) && tries < 40; tries++) await tab.waitForTimeout(100);
    assert(await wrong(tab, off) && await wrong(tab, on), engine + " drew one of two fonts");
    await tab.evaluate(() => { testFonts.listed = ["mono", "chinese"]; dispatchEvent(new Event("focus")); });
    await matches(tab, on, "with a font installed later");
    await tab.locator(idle).waitFor();
    // Fonts can also arrive while a file opens or is being saved.
    for (const op of ["open", "save"]) {
      tab = await start("granted", [], []);
      await tab.evaluate(op => { testFonts.op = op; }, op);
      await openFile(tab, capture + "/overlap-online.fig");
      if (op === "save") {
        await matches(tab, off, "before a save");
        await tab.getByTestId("save").click();
        await tab.locator('[data-saved="0"]').waitFor();
      }
      await matches(tab, on, "with fonts that arrived during " + op);
      await tab.getByTestId("font-status-banner").waitFor({ state: "hidden" });
      await tab.locator(idle).waitFor();
    }
    // Settings can be opened from Home. The open file has the fonts on return.
    tab = await start("prompt", ["granted"]);
    await openFile(tab, capture + "/overlap-online.fig");
    await matches(tab, off, "before going Home");
    await tab.getByTestId("home").click();
    await tab.getByTestId("settings-open").click();
    await allowIn(tab).click();
    await allowIn(tab).filter({ hasText: "Enabled" }).waitFor();
    await tab.getByTestId("app-settings-done").click();
    // A save asked for before the fonts are drawn follows them.
    await tab.evaluate(() => { testFonts.wait = 500; });
    await tab.locator('button[data-testid^="tab-"]').first().click();
    await tab.locator('[data-revision="0"][aria-busy="true"]').waitFor();
    // Nothing is lost if the window closes now.
    assert(await tab.evaluate(() => dispatchEvent(new Event("beforeunload", { cancelable: true }))), engine + " asks before closing");
    await tab.keyboard.press("ControlOrMeta+S");
    await tab.locator('[data-saved="0"][aria-busy="false"]').waitFor();
    // The canvas grows back over a frame.
    await tab.waitForFunction(() => {
      const find = root => root.querySelector("canvas[tabindex]") ?? [...root.querySelectorAll("*")].map(el => el.shadowRoot && find(el.shadowRoot)).find(Boolean);
      return find(document)?.getContext("2d").getTransform().a === 1;
    });
    await matches(tab, on, "back from Home");
    await tab.locator(idle).waitFor();
    // Retrying from the notice asks too.
    tab = await start("prompt", ["granted"]);
    await openFile(tab, capture + "/overlap-font-pair.fig");
    await tab.getByTestId("font-status-retry").click();
    await tab.getByTestId("font-status-banner").waitFor({ state: "hidden" });
    await tab.locator(idle).waitFor();
    assert.equal(await tab.evaluate(() => testFonts.calls), 1);
    // A browser without installed fonts says so.
    tab = await fontWindow(profile, asked, () => "offline");
    await tab.addInitScript(() => { delete Window.prototype.queryLocalFonts; delete window.queryLocalFonts; });
    await tab.reload();
    await tab.keyboard.press("ControlOrMeta+,");
    await tab.getByTestId("system-fonts-state").filter({ hasText: "Unavailable" }).waitFor();
    assert.equal(await tab.getByTestId("settings-system-fonts").count(), 0);
    assert.deepEqual(asked, [], engine + " asked for online fonts");
  } finally {
    await profile.close();
  }
}

// Online fonts stay off until asked for, then draw like Core with the same
// files. The stand-in answers for Fontsource, so nothing leaves this machine.
async function paintOnline(browser, engine) {
  const off = await readFile(capture + "/overlap-online-off.rgba"), on = await readFile(capture + "/overlap-online.rgba");
  const profile = await browser.browserType().launchPersistentContext("", { locale: "en", colorScheme: "light", viewport: { width: 2000, height: 1200 } });
  const asked = [];
  let answer = "files";
  const wrong = async (tab, want) => {
    const got = await tab.locator("canvas[tabindex]:visible").evaluate(c => {
      const ctx = c.getContext("2d"), { a, e, f } = ctx.getTransform();
      if (a !== 1) throw Error("Expected unit scale");
      return [...ctx.getImageData(Math.round(e), Math.round(f), 850, 340).data];
    });
    return got.reduce((sum, value, i) => sum + (i % 4 === 0 && Math.abs(value - want[i]) > 8), 0);
  };
  const open = openFile, start = () => fontWindow(profile, asked, () => answer);
  const count = tab => tab.getByTestId("font-cache-count"), clear = tab => tab.getByTestId("settings-clear-fonts");
  const forget = async () => forgetFonts(await start());
  try {
    assert.notDeepEqual(off, on);
    let tab = await start();
    await tab.getByTestId("welcome-skip").click();
    await open(tab, capture + "/overlap-online.fig");
    assert.equal(await wrong(tab, off), 0, engine + " without online fonts");
    assert.deepEqual(asked, [], engine + " asked for fonts while off");
    // Turning them on draws the open page again, without an edit.
    await tab.keyboard.press("ControlOrMeta+,");
    const button = tab.getByTestId("settings-online-fonts");
    assert.equal(await button.getAttribute("aria-pressed"), "false");
    await count(tab).filter({ hasText: "0 fonts · 0 MB" }).waitFor();
    assert.equal(await clear(tab).getAttribute("aria-disabled"), "true");
    await button.click();
    await tab.locator('[data-testid="settings-online-fonts"][aria-pressed="true"]').waitFor();
    await tab.locator('[data-revision="0"][data-dirty="false"][aria-busy="false"]').waitFor();
    // The count follows the downloads while Settings is open.
    await tab.locator('[data-testid="settings-clear-fonts"][aria-disabled="false"]').waitFor();
    await tab.waitForTimeout(500);
    const files = asked.filter(({ url }) => /\.(woff2?|ttf)$/.test(url)).length;
    assert.match(await count(tab).textContent(), RegExp(`^${files} fonts? · \\d+\\.\\d MB$`));
    await tab.getByTestId("settings").screenshot({ path: capture + "/" + engine + "-online-settings.png" });
    await tab.getByTestId("app-settings-done").click();
    for (let tries = 0; await wrong(tab, on) && tries < 40; tries++) await tab.waitForTimeout(100);
    assert.equal(await wrong(tab, on), 0, engine + " with online fonts");
    await tab.locator("canvas[tabindex]:visible").screenshot({ path: capture + "/" + engine + "-online.png" });
    assert(asked.length > 0);
    for (const { url, headers } of asked) {
      assert.match(url, /^https:\/\//);
      assert.equal(headers.referer, undefined, url);
      assert.equal(headers.cookie, undefined, url);
    }
    await tab.getByTestId("insert").click();
    await tab.locator('[data-revision="1"][aria-busy="false"]').waitFor();
    await tab.getByTestId("undo").click();
    await tab.locator('[data-revision="2"][aria-busy="false"]').waitFor();
    await tab.getByTestId("save").click();
    await tab.locator('[data-saved="2"][aria-busy="false"]').waitFor();
    const pending = tab.waitForEvent("download");
    await tab.getByRole("link", { name: "Download FIG" }).click();
    const saved = capture + "/overlap-" + engine + "-online-saved.fig";
    await (await pending).saveAs(saved);
    await tab.close();
    // The next visit draws the same without asking for anything.
    answer = "offline";
    asked.length = 0;
    tab = await start();
    await open(tab, capture + "/overlap-online.fig");
    assert.equal(await wrong(tab, on), 0, engine + " with kept fonts");
    // Like OpenPencil, they also draw while online fonts are off.
    await tab.keyboard.press("ControlOrMeta+,");
    await tab.getByTestId("settings-online-fonts").click();
    await tab.getByTestId("app-settings-done").click();
    await tab.getByTestId("tabbar-new").click();
    await open(tab, capture + "/overlap-online.fig");
    assert.equal(await wrong(tab, on), 0, engine + " with kept fonts while off");
    assert.deepEqual(asked, [], engine + " asked for kept fonts");
    await tab.keyboard.press("ControlOrMeta+,");
    await tab.getByTestId("settings-online-fonts").click();
    await tab.close();
    // The choice is kept. Without the fonts a file still opens without the
    // network, or with one that never answers.
    for (const mode of ["files", "offline", "silent"]) {
      answer = "files";
      if (mode !== "silent") await forget();
      answer = mode;
      asked.length = 0;
      tab = await start();
      if (mode === "silent") tab.setDefaultTimeout(25000);
      const began = Date.now();
      await open(tab, mode === "files" ? saved : capture + "/overlap-online.fig");
      assert.equal(await wrong(tab, mode === "files" ? on : off), 0, engine + " reopened " + mode);
      assert(asked.length > 0, engine + " did not ask for fonts " + mode);
      console.log(engine, "online fonts", mode, asked.length, Date.now() - began + " ms");
      if (mode === "offline") assert(Date.now() - began < 4000, engine + " waited for a missing network");
      await tab.close();
    }
    // Every layer gets its text, and no file is asked for twice.
    answer = "files";
    asked.length = 0;
    tab = await start();
    await open(tab, capture + "/overlap-many-fonts.fig");
    const drawn = page => page.locator("canvas[tabindex]:visible").evaluate((c, count) => {
      const ctx = c.getContext("2d"), { a, e, f } = ctx.getTransform();
      return Array.from({ length: count }, (_, i) => {
        const { data } = ctx.getImageData(Math.round(e + 100 * i * a), Math.round(f), Math.floor(90 * a), Math.floor(60 * a));
        return data.reduce((sum, value, at) => sum + (at % 4 === 0 && value < 128), 0);
      });
    }, split.length + 1);
    const dark = await drawn(tab);
    const urls = asked.map(({ url }) => url);
    console.log(engine, "one font per layer", dark, urls.length);
    assert(dark.every(count => count > 20), engine + " drew a layer without its font");
    assert.equal(new Set(urls).size, urls.length, engine + " asked for a font file twice");
    assert(urls.length > split.length);
    // Another window turns them off while this one is still downloading.
    await tab.close();
    await forget();
    tab = await start();
    const other = await start();
    answer = "slow";
    asked.length = 0;
    const opening = open(tab, capture + "/overlap-many-fonts.fig");
    while (!asked.length) await tab.waitForTimeout(20);
    await other.keyboard.press("ControlOrMeta+,");
    await other.getByTestId("settings-online-fonts").click();
    await tab.waitForTimeout(150);
    const sent = asked.length;
    await opening;
    await tab.waitForTimeout(500);
    assert.equal(asked.length, sent, engine + " kept downloading after it was turned off");
    assert.equal(await tab.getByTestId("settings-online-fonts").getAttribute("aria-pressed"), "false");
    // They were turned off before the list of fonts arrived. The open page
    // still gets its fonts when they are turned on again.
    answer = "files";
    const counts = async (page, enough) => {
      let last;
      for (let tries = 0; tries < 50; tries++) {
        last = await drawn(page);
        if (last.every((count, i) => enough(count, i))) return;
        await page.waitForTimeout(100);
      }
      assert.fail(engine + " drew " + last);
    };
    await other.getByTestId("settings-online-fonts").click();
    await counts(tab, (count, i) => count === dark[i]);
    await other.getByTestId("settings-online-fonts").click();
    await tab.locator('[data-testid="settings-online-fonts"][aria-pressed="false"]').waitFor({ state: "attached" });
    await forget();
    asked.length = 0;
    await tab.getByTestId("tabbar-new").click();
    await open(tab, capture + "/overlap-online.fig");
    assert.equal(await wrong(tab, off), 0, engine + " drew a font it never downloaded");
    assert.equal(asked.length, 0, engine + " asked after it was turned off");
    // A font that an open file downloads after the others were cleared also
    // draws on the next visit.
    await tab.close();
    await other.getByTestId("settings-online-fonts").click();
    const page = async (window, name) => {
      await window.locator("canvas[tabindex]:visible").press("PageDown");
      await window.locator("#page").filter({ hasText: name }).waitFor();
      await window.locator('[aria-busy="false"][data-page]').waitFor();
    };
    const later = await start(), notice = window => window.getByTestId("font-status-banner");
    await open(later, capture + "/overlap-font-later.fig");
    await forget();
    await page(later, "Later");
    await notice(later).waitFor({ state: "hidden" });
    await later.waitForTimeout(500);
    await later.close();
    answer = "offline";
    const next = await start();
    await open(next, capture + "/overlap-font-later.fig");
    await notice(next).waitFor();
    await page(next, "Later");
    await notice(next).waitFor({ state: "hidden" });
  } finally {
    await profile.close();
  }
}

async function paintEvery(browser, engine) {
  let name = "every", first;
  for (let round = 0; round < 2; round++) {
    await withPaintFixture(browser, engine, name, async (canvas, tab) => {
      const requests = [];
      tab.on("request", request => { if (!/^(blob|data):/.test(request.url()) && new URL(request.url()).hostname !== "127.0.0.1") requests.push(request.url()); });
      const gpu = await tab.evaluate(async () => !!(await navigator.gpu?.requestAdapter()));
      const cards = await canvas.evaluate(c => {
        const ctx = c.getContext("2d"), { a, e, f } = ctx.getTransform();
        return Array.from({ length: 10 }, (_, i) => [...ctx.getImageData(
          Math.round(e + (60 * i + 1) * a), Math.round(f + a), Math.round(38 * a), Math.round(18 * a)).data]);
      });
      const [plain, invert, gray, twirl, invertFirst, duotoneFirst, flip, tint, dark, twirlMoved] = cards;
      const ends = pixels => [pixels.slice(0, 3), pixels.slice(-4, -1)];
      console.log(engine, "every", round, gpu, JSON.stringify(cards.map(ends)));
      const near = (got, want) => got.flat().every((value, i) => Math.abs(value - want.flat()[i]) <= 6);
      assert(near(ends(plain), [[0, 255, 0], [0, 0, 255]]));
      if (gpu) {
        assert(near(ends(invert), [[255, 0, 255], [255, 255, 0]]), engine + " invert");
        assert(ends(gray).every(([r, g, b]) => Math.max(r, g, b) - Math.min(r, g, b) <= 3), engine + " grayscale");
        assert(String(twirl) !== String(plain), engine + " twirl");
        assert(String(invertFirst) !== String(duotoneFirst), engine + " effect order");
        assert(near(ends(flip), [[0, 0, 255], [0, 255, 0]]), engine + " flip setting");
        // The pinned library turns a setting's #ff0000 into this in every browser.
        assert(near(ends(tint), [[234, 51, 35], [234, 51, 35]]), engine + " tint settings");
        assert(near(ends(dark), [[0, 0, 0], [0, 0, 0]]), engine + " brightness setting");
        assert(String(twirlMoved) !== String(twirl), engine + " twirl center");
      } else for (const pixels of cards) assert(String(pixels) === String(plain), engine + " fallback");
      first ??= cards;
      assert(String(cards) === String(first), engine + " saved filters");
      const pages = ["Settings", ...(round ? [] : ["Every 1", "Every 2", "Every 3", "Every 4", "Every 5"])];
      for (const page of pages) {
        await canvas.press("PageDown");
        await tab.locator("#page").filter({ hasText: page }).waitFor();
        await tab.locator('[aria-busy="false"][data-page]').waitFor();
        if (page === "Settings") {
          assert.deepEqual((await shaderSamples(canvas)).slice(0, 2),
            [[0, 255, 0, 255], [0, 0, 255, 255]], engine + " custom settings " + round);
          continue;
        }
        const missing = await tab.workers()[0].evaluate(page => {
          const graph = self.viewportTestGraph();
          return graph.getChildren(graph.getPages().find(({ name }) => name === page).id)
            .filter(node => !graph.images.has(self.testShaderOfEffect(node, node.effects[0]).image)).map(node => node.name);
        }, page);
        console.log(engine, page, "effects not drawn", missing.length);
        if (gpu) assert.deepEqual(missing, [], engine + " " + page);
      }
      assert.deepEqual(requests, [], engine + " loaded something for an effect");
      for (const page of ["Page 1", ...pages].slice(0, -1).reverse()) {
        await canvas.press("PageUp");
        await tab.locator("#page").filter({ hasText: page }).waitFor();
        await tab.locator('[aria-busy="false"][data-page]').waitFor();
      }
      await tab.getByTestId("insert").click();
      await tab.locator('[data-revision="1"][aria-busy="false"]').waitFor();
      await tab.getByTestId("undo").click();
      await tab.locator('[data-revision="2"][aria-busy="false"]').waitFor();
      await tab.getByTestId("save").click();
      await tab.locator('[data-saved="2"][aria-busy="false"]').waitFor();
      const pending = tab.waitForEvent("download");
      await tab.getByRole("link", { name: "Download FIG" }).click();
      name = engine + "-every-saved";
      await (await pending).saveAs(capture + "/overlap-" + name + ".fig");
    }, { persistent: true });
  }
}

async function paintWavePages(browser, engine) {
  await withPaintFixture(browser, engine, "wave-pages", async (canvas, tab) => {
    const gpu = await tab.evaluate(async () => !!(await navigator.gpu?.requestAdapter()));
    const worker = tab.workers()[0];
    const pages = await worker.evaluate(() => self.viewportTestGraph().getPages().map(page => page.id));
    assert.equal(pages.length, 3);
    let current = 0;
    let active;
    for (const index of [1, 2, 1, 2, 1, 0]) {
      await canvas.press(index > current ? "PageDown" : "PageUp");
      current = index;
      await tab.locator('[data-page="' + pages[index] + '"][data-revision="0"][data-dirty="false"][aria-busy="false"]').waitFor();
      const pixels = await shaderSamples(canvas);
      console.log(engine, "wave visit", index, gpu, JSON.stringify(pixels));
      if (index === 0) {
        assert.deepEqual(pixels.slice(0, 2), Array(2).fill([255, 255, 255, 255]));
        continue;
      }
      const cards = await worker.evaluate(id => {
        const graph = self.viewportTestGraph();
        return graph.getChildren(id).filter(node => node.effects.length)
          .map(node => {
            const { preset, image } = self.testShaderOfEffect(node, node.effects[0]);
            return { type: preset.components[0].type, image };
          });
      }, pages[index]);
      if (index === 1) {
        active ??= cards[0].image;
        assert.equal(cards[0].image, active);
      } else {
        assert.equal(cards[0].image, cards[1].image);
        assert.equal(cards[0].image === active, !gpu);
      }
      assert.deepEqual(cards.map(card => card.type), index === 1 ? ["WaveDistortion"] : ["WaveDistortion", "Ascii"]);
      const poster = [[0, 255, 0, 255], [0, 0, 255, 255]];
      if (index === 2) assert.deepEqual(pixels, [...poster, ...poster]);
      else if (!gpu) assert.deepEqual(pixels.slice(0, 2), poster);
      else for (const pixel of pixels.slice(0, 2)) {
        assert.ok(pixel[0] >= 250);
        assert.deepEqual(pixel.slice(1), [0, 0, 255]);
      }
    }
  });
}

async function paintWave(browser, engine) {
  const saved = engine + "-wave-saved";
  let original;
  for (const name of ["wave", saved]) {
    await withPaintFixture(browser, engine, name, async (canvas, tab) => {
      const gpu = await tab.evaluate(async () => !!(await navigator.gpu?.requestAdapter()));
      const frame = await tab.workers()[0].evaluate(async () => {
        const graph = self.viewportTestGraph();
        const rows = graph.getChildren(graph.getPages()[0].id);
        const card = rows.find(row => row.name === "Wave");
        const shader = self.testShaderOfEffect(card, card.effects[0]);
        const bytes = graph.images.get(shader.image);
        const digest = bytes ? [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))] : null;
        return { count: rows.length, preset: shader.preset, digest, size: bytes?.length ?? 0 };
      });
      assert.deepEqual(frame.preset, { components: [{ type: "WaveDistortion" }] });
      const edges = await canvas.evaluate(c => {
        const ctx = c.getContext("2d"), { a, e, f } = ctx.getTransform();
        return Array.from({ length: 180 }, (_, i) => {
          const row = ctx.getImageData(e + a * 150, f + a * (10 + i), Math.floor(200 * a), 1).data;
          if (row[1] < 200 || row.at(-2) < 200) throw Error("Missing image fill");
          for (let x = 0; x < row.length; x += 4)
            if (row[x + 2] > row[x + 1]) return 150 + x / (4 * a);
          throw Error("Missing color boundary");
        });
      });
      console.log(engine, "wave frame", name, gpu, frame.count, frame.size);
      if (name === saved) {
        assert.equal(gpu, false);
        assert.deepEqual(frame, { ...original.frame, count: 2 });
        assert.deepEqual(edges, original.edges);
        return;
      }
      assert.equal(frame.count, 1);
      assert.equal(frame.size > 0, gpu);
      original = { frame, edges };
      const spread = Math.max(...edges) - Math.min(...edges);
      console.log(engine, "wave boundary", gpu, Math.min(...edges), Math.max(...edges));
      if (gpu) {
        assert.ok(Math.abs(Math.min(...edges) - 220) <= 2 && Math.abs(Math.max(...edges) - 280) <= 2);
      } else assert.ok(spread === 0 && Math.abs(edges[0] - 250) <= 1);

      await tab.getByTestId("insert").click();
      await tab.locator('[data-revision="1"][aria-busy="false"]').waitFor();
      await tab.getByTestId("save").click();
      await tab.locator('[data-saved="1"][aria-busy="false"]').waitFor();
      const pending = tab.waitForEvent("download");
      await tab.getByRole("link", { name: "Download FIG" }).click();
      await (await pending).saveAs(capture + "/overlap-" + saved + ".fig");
    }, { persistent: true, disableGPU: name === saved });
  }
  await withPaintFixture(browser, engine, "shader", async (canvas, tab) => {
    const gpu = await tab.evaluate(async () => !!(await navigator.gpu?.requestAdapter()));
    const sizes = await tab.workers()[0].evaluate(() => {
      const graph = self.viewportTestGraph();
      const [frame] = graph.getChildren(graph.getPages()[0].id);
      return graph.getChildren(frame.id).map(card =>
        graph.images.get(self.testShaderOfEffect(card, card.effects[0]).image)?.length ?? 0);
    });
    const pixels = await shaderSamples(canvas);
    console.log(engine, "wave", gpu, sizes, JSON.stringify(pixels));
    if (gpu) {
      assert.ok(sizes.length === 2 && sizes.every(n => n > 0));
      for (const pixel of pixels) {
        assert.ok(pixel[0] >= 250);
        assert.deepEqual(pixel.slice(1), [0, 0, 255]);
      }
    } else {
      assert.ok(sizes[0] && !sizes[1]);
      assert.deepEqual(pixels.slice(0, 2), [[0, 255, 0, 255], [0, 0, 255, 255]]);
    }
  });
}

async function paintShader(browser, engine) {
  const saved = pass => engine + "-shader-saved-" + pass;
  let original;
  const check = async pass => withPaintFixture(browser, engine, pass ? saved(pass) : "shader", async (canvas, tab) => {
    const { count, cards, bytes } = await tab.workers()[0].evaluate(() => {
      const graph = self.viewportTestGraph();
      const rows = graph.getChildren(graph.getPages()[0].id);
      const [frame] = rows;
      const bytes = [];
      const cards = graph.getChildren(frame.id).map(node => {
        const shader = self.testShaderOfEffect(node, node.effects[0]);
        if (!shader?.image) throw new Error("Missing shader reference");
        bytes.push(Array.from(graph.images.get(shader.image) ?? []));
        return [node.name, node.effects.map(e => e.type), graph.images.has(shader.image), shader.preset];
      });
      return { count: rows.length, cards, bytes };
    });
    const pixels = await shaderSamples(canvas);
    console.log(engine, "shader frames", JSON.stringify({ cards, pixels }));
    const preset = { components: [{ type: "WaveDistortion" }] };
    assert.deepEqual(cards, [["Card", ["SHADER"], true, preset], ["Card", ["SHADER"], false, preset]]);
    const red = [255, 0, 0, 255];
    assert.deepEqual(pixels, [[0, 255, 0, 255], [0, 0, 255, 255], red, red]);

    assert.equal(count, 1 + pass);
    assert.ok(bytes[0].length && !bytes[1].length);
    if (pass === 0) original = bytes;
    else {
      assert.deepEqual(bytes, original);
      console.log(engine, "reopened shader bytes", pass, bytes.map(data => data.length));
      if (pass === 2) return;
    }
    await tab.getByTestId("insert").click();
    await tab.locator('[data-revision="1"][aria-busy="false"]').waitFor();
    await tab.getByTestId("save").click();
    await tab.locator('[data-saved="1"][aria-busy="false"]').waitFor();
    const pending = tab.waitForEvent("download");
    await tab.getByRole("link", { name: "Download FIG" }).click();
    await (await pending).saveAs(capture + "/overlap-" + saved(pass + 1) + ".fig");
  }, { persistent: true, disableGPU: true });
  for (let pass = 0; pass <= 2; pass++) await check(pass);
}

async function paintShaderUpdates(browser, engine) {
  await withPaintFixture(browser, engine, "shader", async (canvas, tab) => {
    const red = [255, 0, 0, 255];
    const idle = tab.locator('[data-revision="0"][aria-busy="false"]');
    await tab.locator(".layers button").first().click();
    await idle.waitFor();
    await tab.workers()[0].evaluate(bytes => {
      const graph = self.viewportTestGraph();
      const frame = graph.getChildren(graph.getPages()[0].id)[0];
      const [card] = graph.getChildren(frame.id);
      const shader = self.testShaderOfEffect(card, card.effects[0]);
      graph.images.set(shader.image, new Uint8Array(bytes));
      graph.updateNode(card.id, { pluginData: structuredClone(card.pluginData) });
    }, Array.from(await readFile(capture + "/overlap-next.png")));
    await canvas.press("Escape");
    await idle.waitFor();
    const changed = await shaderSamples(canvas);
    console.log(engine, "shader replacement", JSON.stringify(changed));
    assert.deepEqual(changed, [[255, 255, 0, 255], [255, 0, 255, 255], red, red]);

    // Supply the missing frame, hold its decode during navigation and
    // queue a second wheel step while the first request is outstanding.
    await tab.workers()[0].evaluate(() => {
      const graph = self.viewportTestGraph();
      const frame = graph.getChildren(graph.getPages()[0].id)[0];
      const keys = graph.getChildren(frame.id).map(card =>
        self.testShaderOfEffect(card, card.effects[0]).image);
      const card = graph.getChildren(frame.id)[1];
      graph.images.set(keys[1], graph.images.get(keys[0]).slice());
      graph.updateNode(card.id, { pluginData: structuredClone(card.pluginData) });
    });
    const start = await canvas.evaluate(c => {
      const create = window.createImageBitmap;
      window.createImageBitmap = async (...args) => {
        window.createImageBitmap = create;
        await new Promise(resolve => { window.resumeDecode = resolve; });
        return create(...args);
      };
      return c.getContext("2d").getTransform().e;
    });
    const pan = dx => canvas.evaluate((c, deltaX) =>
      c.dispatchEvent(new WheelEvent("wheel", { cancelable: true, deltaX })), dx);
    assert.equal(await pan(-8), false);
    await tab.waitForFunction(() => window.resumeDecode !== undefined);
    assert.equal(await pan(-12), false);
    await tab.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    assert.deepEqual(await shaderSamples(canvas), changed);
    await tab.evaluate(() => window.resumeDecode());
    await tab.waitForFunction(x => {
      const c = document.querySelector("[data-revision]").shadowRoot.querySelector("canvas");
      return c.getContext("2d").getTransform().e === x;
    }, start + 40);
    await idle.waitFor();
    const settled = await shaderSamples(canvas);
    console.log(engine, "shader mid-pan", start, start + 40, JSON.stringify(settled));
    assert.deepEqual(settled, [...changed.slice(0, 2), ...changed.slice(0, 2)]);
    await tab.screenshot({ path: capture + "/" + engine + "-shader-pan.png" });
  }, { disableGPU: true });
}

async function paintCustom(browser, engine) {
  for (let pass = 0; pass <= 2; pass++) {
    const file = pass ? engine + "-custom-" + pass : "custom";
    await withPaintFixture(browser, engine, file, async (canvas, tab) => {
      const { count, paints } = await tab.workers()[0].evaluate(() => {
        const graph = self.viewportTestGraph();
        const rows = graph.getChildren(graph.getPages()[0].id);
        return { count: rows.length, paints: rows.slice(1, 4).map((node, i) => {
          const paint = i === 2 ? node.strokes[0] : node.fills.at(-1);
          return [paint.type, paint.customEffectAssetRef, paint.opacity, paint.visible];
        }) };
      });
      assert.equal(count, 4 + pass);
      assert.deepEqual(paints, [0.5, 0.5, 1].map(opacity =>
        ["CUSTOM", { key: "abc", version: "v1" }, opacity, true]));
      const layers = await canvas.evaluate(c => {
        const ctx = c.getContext("2d"), { a, e, f } = ctx.getTransform();
        if (a !== 1) throw Error("Expected unit scale");
        return [0, 8, 16].map(x => [...ctx.getImageData(e + x, f, 4, 4).data]);
      });
      const red = [255, 0, 0, 255], solid = [51, 153, 102, 255];
      for (const [i, pixels] of layers.entries()) assert.deepEqual(pixels, Array(16).fill(i ? red : solid).flat());
      console.log(engine, "custom fallback passed", pass, count, JSON.stringify(paints));
      if (pass === 2) return;
      // Force a new revision before each save. Reopen the downloaded bytes
      // in another browser profile so no cached graph can satisfy the test.
      await tab.getByTestId("insert").click();
      await tab.locator('[data-revision="1"][aria-busy="false"]').waitFor();
      await tab.getByTestId("save").click();
      await tab.locator('[data-saved="1"][aria-busy="false"]').waitFor();
      const pending = tab.waitForEvent("download");
      await tab.getByRole("link", { name: "Download FIG" }).click();
      await (await pending).saveAs(capture + "/overlap-" + engine + "-custom-" + (pass + 1) + ".fig");
    }, { persistent: true });
  }
}

async function paintPosters(browser, engine) {
  await withPaintFixture(browser, engine, "posters", async (canvas, tab) => {
    const types = await tab.workers()[0].evaluate(() => {
      const graph = self.viewportTestGraph();
      return graph.getChildren(graph.getPages()[0].id).map(frame => {
        const layer = graph.getChildren(frame.id)[1];
        return (layer.fills[0] ?? layer.strokes[0]).type;
      });
    });
    assert.deepEqual(types, Array(4).fill("VIDEO"));
    const samples = await canvas.evaluate(c => {
      const ctx = c.getContext("2d"), { a, e, f } = ctx.getTransform();
      if (a !== 1) throw Error("Expected unit scale");
      return [
        [[2, 2], [13, 17], [17, 2], [18, 17]],
        [[10, 1], [10, 18], [2, 10], [17, 10]],
        [[2, 2], [7, 17]],
        [[1, 10], [18, 10], [10, 10]],
      ].map((points, i) => points.map(([x, y]) =>
        [...ctx.getImageData(e + i * 40 + x, f + y, 1, 1).data]));
    });
    console.log(engine, "video posters", JSON.stringify(samples));
    const r = [255, 0, 0, 255], g = [0, 255, 0, 255], b = [0, 0, 255, 255];
    assert.deepEqual(samples, [[g, g, b, b], [r, r, g, b], [g, b], [g, b, r]]);
  });
}

async function paintTexture(browser, engine) {
  let baseline;
  for (const profile of ["srgb", "display-p3"]) {
    await withPaintFixture(browser, engine, "texture-" + profile, async (canvas, tab) => {
      const idle = tab.locator('[data-revision="0"][aria-busy="false"]');
      assert.equal(await tab.workers()[0].evaluate(() => self.viewportTestGraph().documentColorSpace), profile);
      for (const clipped of [false, true]) {
        if (clipped) {
          await tab.locator(".layers button").first().click();
          await idle.waitFor();
          await tab.workers()[0].evaluate(() => {
            const graph = self.viewportTestGraph();
            const frame = graph.getChildren(graph.getPages()[0].id)[0];
            const child = graph.getChildren(frame.id)[0];
            const effect = child.effects[0];
            graph.updateNode(child.id, { effects: [{ ...effect, texture: { ...effect.texture, clipToShape: true } }] });
          });
          await canvas.press("Escape");
          await idle.waitFor();
        }
        const red = await canvas.evaluate(c => {
          const ctx = c.getContext("2d"), { a, e, f } = ctx.getTransform();
          if (a !== 1) throw Error("Expected unit scale");
          const { data } = ctx.getImageData(e, f, 160, 160);
          return Array.from({ length: 160 * 160 }, (_, i) => {
            if (data[i * 4 + 3] !== 255) throw Error("Missing texture backing");
            return data[i * 4];
          });
        });
        let outside = 0, missing = 0;
        for (let y = 0; y < 160; y++) for (let x = 0; x < 160; x++) {
          const white = red[y * 160 + x] / 255;
          if (x >= 20 && x < 140 && y >= 20 && y < 140) missing += white;
          else outside += 1 - white;
        }
        console.log(engine, "texture", profile, clipped, outside, missing);
        if (clipped) assert(outside < 40 && missing < 40);
        else {
          assert(outside > 120 && missing > 120);
          if (profile === "srgb") baseline = red;
          else {
            const moved = red.filter((v, i) => Math.abs(v - baseline[i]) > 1).length;
            console.log(engine, "texture moved", moved);
            assert(moved <= 8);
          }
        }
      }
    });
  }
}

async function paintGlass(browser, engine) {
  const rows = JSON.parse(await readFile(capture + "/overlap-glass.json", "utf8"));
  assert.equal(rows.length, 11);
  await withPaintFixture(browser, engine, "glass", async canvas => {
    for (const { name, x, y, row, expected, limit, rms } of rows) {
      const actual = await canvas.evaluate((c, { x, y, row, count }) => {
        const ctx = c.getContext("2d"), { a, e, f } = ctx.getTransform();
        if (a !== 1) throw Error("Expected unit scale");
        const { data } = ctx.getImageData(e + x, f + y, row ? count : 1, row ? 1 : count);
        return Array.from({ length: count }, (_, i) => data[i * 4]);
      }, { x, y, row, count: expected.length });
      const errors = actual.map((r, i) => Math.abs(r - expected[i]));
      const measured = Math.sqrt(errors.reduce((sum, v) => sum + v * v, 0) / errors.length);
      console.log(engine, "glass", name, Math.max(...errors), measured);
      assert(Math.max(...errors) <= limit && (rms === undefined || measured <= rms));
    }
  });
}

async function paintFilters(browser, engine) {
  const rows = JSON.parse(await readFile(capture + "/overlap-filters.json", "utf8"));
  await withPaintFixture(browser, engine, "filters", async canvas => {
    const levels = await canvas.evaluate((c, rows) => {
      const ctx = c.getContext("2d"), { a, e, f } = ctx.getTransform();
      if (a !== 1) throw Error("Expected unit scale");
      return rows.map(({ y, expected }) => {
        const { data } = ctx.getImageData(e, f + y, expected.length, 1);
        return Math.max(...expected.flatMap((rgb, i) =>
          [...rgb, 255].map((value, j) => Math.abs(value - data[i * 4 + j]))));
      });
    }, rows);
    console.log(engine, "adjustments", levels);
    assert.equal(levels.length, 19);
    levels.forEach((level, i) => assert(level <= 1, JSON.stringify(rows[i].filters)));
  });
}

async function paintNoise(browser, engine) {
  const srgb = new Map();
  for (const profile of ["srgb", "display-p3"]) {
    await withPaintFixture(browser, engine, "noise-" + profile, async (canvas, tab) => {
      const idle = tab.locator('[data-revision="0"][aria-busy="false"]');
      assert.equal(await tab.workers()[0].evaluate(() => self.viewportTestGraph().documentColorSpace), profile);
      for (const density of [0.5, 1, 0]) {
        if (density !== 0.5) {
          await tab.locator(".layers button").first().click();
          await idle.waitFor();
          await tab.workers()[0].evaluate(density => {
            const graph = self.viewportTestGraph();
            const row = graph.getChildren(graph.getPages()[0].id)[0];
            graph.updateNode(row.id, { effects: [{ ...row.effects[0], noise: { ...row.effects[0].noise, density } }] });
          }, density);
          await canvas.press("Escape");
          await idle.waitFor();
        }
        const red = await canvas.evaluate(c => {
          const ctx = c.getContext("2d"), { a, e, f } = ctx.getTransform();
          if (a !== 1) throw Error("Expected unit scale");
          const { data } = ctx.getImageData(e, f, 128, 128);
          return Array.from({ length: 128 * 128 }, (_, i) => {
            if (data[i * 4 + 3] !== 255) throw Error("Missing noise backing");
            return data[i * 4];
          });
        });
        const mean = red.reduce((sum, r) => sum + (1 - r / 255), 0) / red.length;
        const bare = red.filter(r => 1 - r / 255 < 1 / 32).length / red.length;
        console.log(engine, "noise", profile, density, mean, bare);
        // Figma 126 measurements and tolerances from Core's noise suite.
        if (density === 0) assert.equal(mean, 0);
        else {
          assert(Math.abs(mean - (density === 1 ? 0.4996 : 0.0897)) < 0.005);
          assert(Math.abs(bare - (density === 1 ? 0.021 : 0.514)) < (density === 1 ? 0.005 : 0.05));
        }
        if (profile === "srgb") srgb.set(density, red);
        else assert(red.every((r, i) => Math.abs(r - srgb.get(density)[i]) <= 1));
      }
    });
  }
}

async function paintPattern(browser, engine) {
  await withPaintFixture(browser, engine, "pattern", async (canvas, tab) => {
    const idle = tab.locator('[data-revision="0"][aria-busy="false"]');
    for (const step of ["open", "blue", "restore"]) {
      if (step !== "open") {
        await tab.locator(".layers button").first().click();
        await idle.waitFor();
        await tab.workers()[0].evaluate(blue => {
          const graph = self.viewportTestGraph();
          const source = graph.getChildren(graph.getPages()[0].id)[0];
          const child = graph.getChildren(source.id)[0];
          const color = { r: blue ? 0 : 1, g: 0, b: blue ? 1 : 0, a: 1 };
          graph.updateNode(child.id, { fills: [{ ...child.fills[0], color }] });
        }, step === "blue");
        await canvas.press("Escape");
        await idle.waitFor();
      }
      const pixels = await canvas.evaluate(c => {
        const ctx = c.getContext("2d"), { a, e, f } = ctx.getTransform();
        if (a !== 1) throw Error("Expected unit scale");
        return [[170, 10], [10, 10], [50, 50], [90, 10], [50, 150], [110, 50]].map(([x, y]) =>
          [...ctx.getImageData(e + x, f + y, 1, 1).data]);
      });
      console.log(engine, "pattern", step, pixels);
      const stripe = step === "blue" ? [0, 0, 255, 255] : [255, 0, 0, 255];
      assert.deepEqual(pixels, [stripe, stripe, stripe, stripe, stripe, [255, 255, 255, 255]]);
    }
  });
}

async function paintMesh(browser, engine) {
  const edits = JSON.parse(await readFile(capture + "/overlap-mesh.json", "utf8"));
  await withPaintFixture(browser, engine, "mesh", async (canvas, tab) => {
    const idle = tab.locator('[data-revision="0"][aria-busy="false"]');
    for (const [index, pluginData] of [null, ...edits].entries()) {
      if (pluginData) {
        await tab.locator(".layers button").first().click();
        await idle.waitFor();
        await tab.workers()[0].evaluate(pluginData => {
          const graph = self.viewportTestGraph();
          const row = graph.getChildren(graph.getPages()[0].id)[0];
          graph.updateNode(row.id, { pluginData });
        }, pluginData);
        await canvas.press("Escape");
        await idle.waitFor();
      }
      const pixels = await canvas.evaluate((c, reverse) => {
        const ctx = c.getContext("2d"), { a, e, f } = ctx.getTransform();
        if (a !== 1) throw Error("Expected unit scale");
        return [25, 50, 100, 150].map(x =>
          [...ctx.getImageData(e + (reverse ? 199 - x : x), f + 100, 1, 1).data]);
      }, index === 1);
      console.log(engine, "mesh", index, pixels);
      // pen.dev ramp from Core's test, reflected around the pixel centers for the edit.
      for (const [i, [r, g, b, a]] of pixels.entries()) {
        assert.equal(a, 255);
        assert.equal(g, r);
        assert.equal(b, r);
        assert(Math.abs(r - [15, 47, 128, 209][i]) <= 2);
      }
    }
  });
}

async function paintStack(browser, engine) {
  await withPaintFixture(browser, engine, "stack", async (canvas, tab) => {
    const idle = tab.locator('[data-revision="0"][aria-busy="false"]');
    const red = [255, 0, 0, 255], blue = [0, 0, 255, 255];
    for (const [patch, first] of [
      [{ itemReverseZIndex: false }, false], [{ itemReverseZIndex: true }, true],
      [{ layoutMode: "NONE" }, false], [{ layoutMode: "HORIZONTAL" }, true],
      [{ itemReverseZIndex: false }, false],
    ]) {
      await tab.locator(".layers button").first().click();
      await idle.waitFor();
      await tab.workers()[0].evaluate(patch => {
        const graph = self.viewportTestGraph();
        const row = graph.getChildren(graph.getPages()[0].id)[0];
        graph.updateNode(row.id, patch);
      }, patch);
      await canvas.press("Escape");
      await idle.waitFor();
      const pixels = await canvas.evaluate(c => {
        const ctx = c.getContext("2d"), { a, e, f } = ctx.getTransform();
        return [10, 30, 50].map(x => [...ctx.getImageData(e + x * a, f + 20 * a, 1, 1).data]);
      });
      console.log(engine, "stack first", first, pixels);
      assert.deepEqual(pixels, [red, first ? red : blue, blue]);
    }
  });
}

async function paintGradients(browser, engine) {
  const { probes, steps } = JSON.parse(await readFile(capture + "/overlap-gradient.json", "utf8"));
  await withPaintFixture(browser, engine, "gradient", async (canvas, tab) => {
    const idle = tab.locator('[data-revision="0"][aria-busy="false"]');
    for (const [index, { patch, raster, pixels }] of steps.entries()) {
      if (index) {
        await tab.locator(".layers button").first().click();
        await idle.waitFor();
        await tab.workers()[0].evaluate(patch => {
          const graph = self.viewportTestGraph();
          const frame = graph.getChildren(graph.getPages()[0].id)[0];
          graph.updateNode(patch.fills ? graph.getChildren(frame.id)[0].id : frame.id, patch);
        }, patch);
        await canvas.press("Escape");
        await idle.waitFor();
      }
      const actual = await canvas.evaluate((c, probes) => {
        const ctx = c.getContext("2d"), { a, e, f } = ctx.getTransform();
        if (a !== 1) throw Error("Expected unit scale");
        return probes.map(([x, y]) => [...ctx.getImageData(e + x, f + y, 1, 1).data]);
      }, probes);
      const errors = actual.map((rgba, i) => Math.max(...rgba.map((v, j) => Math.abs(v - pixels[i][j]))));
      console.log(engine, "gradient", index, patch.fills?.[0].type, errors);
      assert.deepEqual(actual, raster);
      for (const [i, delta] of errors.entries()) {
        const center = patch.fills?.[0].type === "GRADIENT_ANGULAR" &&
          probes[i][0] === 100 && probes[i][1] === 60;
        assert(delta <= (center ? 3 : 1), JSON.stringify({ actual, pixels }));
      }
      if (patch.fills) await canvas.screenshot({ path: capture + "/" + engine + "-gradient-" + index + ".png" });
    }
  });
}

async function paintMask(browser, engine) {
  const stages = JSON.parse(await readFile(capture + "/overlap-mask.json", "utf8"));
  await withPaintFixture(browser, engine, "mask", async (canvas, tab) => {
    const idle = tab.locator('[data-revision="0"][aria-busy="false"]');
    for (const { changes, pixels } of stages) {
      await tab.locator(".layers button").first().click();
      await idle.waitFor();
      await tab.workers()[0].evaluate(changes => {
        const graph = self.viewportTestGraph();
        const frame = graph.getChildren(graph.getPages()[0].id)[0];
        graph.updateNode(graph.getChildren(frame.id)[0].id, changes);
      }, changes);
      await canvas.press("Escape");
      await idle.waitFor();
      const actual = await canvas.evaluate(c => {
        const ctx = c.getContext("2d"), { a, e, f } = ctx.getTransform();
        return [40, 120].map(x => [...ctx.getImageData(e + x * a, f + 50 * a, 1, 1).data]);
      });
      console.log(engine, "nested mask", changes, actual, "Core", pixels);
      assert.deepEqual(actual, pixels);
    }
  });
}

async function paintBlend(browser, engine) {
  const samples = JSON.parse(await readFile(capture + "/overlap-blend.json", "utf8"));
  assert.deepEqual(samples, { NORMAL: [0, 0, 255, 255], MULTIPLY: [0, 0, 0, 255], SCREEN: [255, 0, 255, 255] });
  await withPaintFixture(browser, engine, "blend", async (canvas, tab) => {
    const idle = tab.locator('[data-revision="0"][aria-busy="false"]');
    for (const mode of ["NORMAL", "MULTIPLY", "SCREEN", "NORMAL"]) {
      await tab.locator(".layers button").first().click();
      await idle.waitFor();
      await tab.workers()[0].evaluate(blendMode => {
        const graph = self.viewportTestGraph();
        const frame = graph.getChildren(graph.getPages()[0].id)[0];
        graph.updateNode(graph.getChildren(frame.id)[0].id, { blendMode });
      }, mode);
      await canvas.press("Escape");
      await idle.waitFor();
      const pixels = await canvas.evaluate(c => {
        const ctx = c.getContext("2d"), { a, e, f } = ctx.getTransform();
        return [10, 80].map(x => [...ctx.getImageData(e + x * a, f + 50 * a, 1, 1).data]);
      });
      assert.deepEqual(pixels, [[255, 0, 0, 255], samples[mode]]);
      if (mode !== "NORMAL")
        await canvas.screenshot({ path: capture + "/" + engine + "-blend-" + mode + ".png" });
      console.log(engine, "nested blend", mode, pixels[1]);
    }
  });
}

async function paintImages(browser, engine) {
  await withPaintFixture(browser, engine, "images", async canvas => {
    const [original, enlarged, reduced] = await canvas.evaluate(c => {
      const ctx = c.getContext("2d"), { a, e, f } = ctx.getTransform();
      if (a !== 1) throw Error("Expected 1× at 100%");
      const line = (x, width) => [...ctx.getImageData(e + x, f + 56, width, 1).data];
      return [line(40, 32), line(100, 128), line(260, 32)];
    });
    const left = [250, 245, 230, 255], right = [40, 90, 200, 255];
    for (const line of [original, enlarged]) {
      for (let i = 0; i < line.length; i += 4)
        assert.deepEqual(line.slice(i, i + 4), i < line.length / 2 ? left : right);
    }
    // Each reduced pixel spans two light and two dark stripes.
    for (const [i, value] of reduced.entries()) {
      const mean = (left[i % 4] + right[i % 4]) / 2;
      assert(Math.abs(value - mean) <= 0.5, engine + " stripe average at byte " + i);
    }
    console.log(engine, "image rows passed", original.length / 4, enlarged.length / 4, reduced.length / 4);
  });
}

async function paintDashes(browser, engine) {
  const rows = JSON.parse(await readFile(capture + "/overlap-dashes.json", "utf8"));
  assert.equal(rows.length, 6);
  await withPaintFixture(browser, engine, "dashes", async (canvas, tab) => {
    async function check(row) {
      const samples = await canvas.evaluate((c, { x, y, alpha }) => {
        const ctx = c.getContext("2d"), { a, e, f } = ctx.getTransform();
        if (a !== 1) throw Error("Expected 1× at 100%");
        return alpha.map((_, i) => ctx.getImageData(e + x + 2 * i, f + y, 1, 1).data[3]);
      }, row);
      const delta = samples.map((v, i) => Math.abs(v - row.alpha[i]));
      const rms = Math.sqrt(delta.reduce((sum, d) => sum + d * d, 0) / delta.length);
      // Use the pinned expectFigmaRow limits on each row independently.
      console.log(engine, row.name, "max", Math.max(...delta), "rms", rms);
      assert(Math.max(...delta) <= 10 && rms <= 3, engine + " dashed outline " + row.name);
    }
    for (const row of rows) await check(row);
    const idle = tab.locator('[data-revision="0"][aria-busy="false"]');
    for (const [index, field, other, value] of [
      [0, "strokeCap", 1, "SQUARE"], [0, "strokeCap", 0, "ROUND"],
      [3, "strokeJoin", 4, "BEVEL"], [3, "strokeJoin", 3, "ROUND"],
    ]) {
      await tab.locator(".layers button").first().click();
      await idle.waitFor();
      await tab.workers()[0].evaluate(({ index, field, value }) => {
        const graph = self.viewportTestGraph();
        const frame = graph.getChildren(graph.getPages()[0].id)[index];
        graph.updateNode(graph.getChildren(frame.id)[0].id, { [field]: value });
      }, { index, field, value });
      await canvas.press("Escape");
      await idle.waitFor();
      await check({ ...rows[index], name: field + " " + value, alpha: rows[other].alpha });
    }
  });
}

async function paintHistory(browser, engine) {
  const profile = await browser.browserType().launchPersistentContext("", { locale: "en", viewport: { width: 1600, height: 960 } });
  const tab = await profile.newPage();
  tab.setDefaultTimeout(8000);
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", error => errors.push(error.message));
    await tab.addInitScript(observeBitmaps);
    await tab.goto(origin);
    await tab.getByTestId("welcome-skip").click();
    await tab.getByTestId("home-new-design").click();
    const canvas = tab.locator("canvas[tabindex]:visible");
    for (const [index, action] of ["insert", "undo", "redo", "undo", "redo"].entries()) {
      if (index === 2) await tab.evaluate(() => {
        const create = window.createImageBitmap;
        let first;
        window.createImageBitmap = async png => {
          if (!first) {
            first = png;
            throw new DOMException("One failed decode", "InvalidStateError");
          }
          window.createImageBitmap = create;
          window.retriedSameImage = png === first;
          return create(png);
        };
      });
      await tab.getByTestId(action).click();
      await tab.locator(`[data-revision="${index + 1}"][aria-busy="false"]`).waitFor();
      if (index === 2) assert.equal(await tab.evaluate(() => window.retriedSameImage), true);
      const painted = action !== "undo";
      const pixel = await canvas.evaluate(c => {
        const ctx = c.getContext("2d");
        const point = ctx.getTransform().transformPoint({ x: 56, y: 48 });
        return [...ctx.getImageData(point.x, point.y, 1, 1).data];
      });
      assert.deepEqual(pixel, painted ? [64, 128, 191, 255] : [0, 0, 0, 0]);
      assert.equal(await tab.evaluate(() => window.liveBitmaps()), Number(painted));
      if (index < 3) await tab.screenshot({ path: capture + "/" + engine + "-paint-" + action + ".png" });
    }
    // A failed decode cannot roll the worker back. Save the committed
    // rectangle while decoding still fails, then recover on selection.
    await tab.getByTestId("undo").click();
    await tab.locator('[data-revision="6"][aria-busy="false"]').waitFor();
    await tab.evaluate(() => {
      const create = window.createImageBitmap;
      window.restoreDecoder = () => { window.createImageBitmap = create; };
      window.createImageBitmap = async () => { throw new DOMException("Decode unavailable", "InvalidStateError"); };
    });
    await tab.getByTestId("redo").click();
    await tab.locator("output.error").filter({ hasText: "Decode unavailable" }).waitFor();
    await tab.getByTestId("save").click();
    await tab.locator('[data-saved="7"][aria-busy="false"]').waitFor();
    assert.equal(await tab.evaluate(() => window.liveBitmaps()), 0);
    await tab.evaluate(() => window.restoreDecoder());
    await tab.locator(".layers button").first().click();
    await tab.locator('[data-revision="7"]:not([data-selection=""])[aria-busy="false"]').waitFor();
    assert.equal(await tab.evaluate(() => window.liveBitmaps()), 1);
    await tab.getByTestId("home").click();
    await tab.getByTestId("recent-1").click();
    await tab.locator('[data-revision="0"][aria-busy="false"]').waitFor();
    assert.equal(await tab.locator(".layers button").count(), 1);
    assert.deepEqual(await canvas.evaluate(c => {
      const ctx = c.getContext("2d"), point = ctx.getTransform().transformPoint({ x: 56, y: 48 });
      return [...ctx.getImageData(point.x, point.y, 1, 1).data];
    }), [64, 128, 191, 255]);
  } finally {
    await profile.close();
  }
}

async function paintBooleans(browser, engine) {
  const png = await readFile(capture + "/overlap-boolean-export.png");
  for (const deviceScaleFactor of [1, 2]) await withPaintFixture(browser, engine, "boolean", async canvas => {
    const result = await canvas.evaluate(async (c, encoded) => {
      const img = new Image();
      img.src = "data:image/png;base64," + encoded;
      await img.decode();
      const ref = document.createElement("canvas");
      const scale = devicePixelRatio;
      ref.width = 720 * scale;
      ref.height = 1200 * scale;
      const ctx = ref.getContext("2d");
      ctx.drawImage(img, 0, 0, ref.width, ref.height);
      const board = c.getContext("2d");
      const { a, e, f } = board.getTransform();
      const cells = [];
      const width = 180 * scale, height = 150 * scale;
      const diff = ctx.createImageData(width, height);
      for (let y = 0; y < ref.height; y += height) {
        for (let x = 0; x < ref.width; x += width) {
          const expected = ctx.getImageData(x, y, width, height).data;
          const actual = board.getImageData(e + x, f + y, width, height).data;
          let colored = 0, changed = 0, max = 0;
          for (let i = 0; i < actual.length; i += 4) {
            if (Math.min(actual[i], actual[i + 1], actual[i + 2]) <= 245 && actual[i + 3]) colored++;
            let error = 0;
            for (let k = i; k < i + 4; k++) error = Math.max(error, Math.abs(actual[k] - expected[k]));
            diff.data[i] = error ? 255 : 0;
            diff.data[i + 3] = 255;
            if (error) changed++;
            max = Math.max(max, error);
          }
          ctx.putImageData(diff, x, y);
          cells.push([colored, changed, max]);
        }
      }
      return { size: [img.naturalWidth, img.naturalHeight], a, e, f, cells, diff: ref.toDataURL().split(",")[1] };
    }, png.toString("base64"));
    await writeFile(capture + "/" + engine + "-boolean-diff-" + deviceScaleFactor + ".png",
      Buffer.from(result.diff, "base64"));
    delete result.diff;
    console.log(engine, "Boolean matrix", JSON.stringify(result));
    assert.deepEqual(result.size, [720, 1200]);
    assert.equal(result.a, deviceScaleFactor);
    assert.equal(result.cells.length, 32);
    assert(result.cells.every(([colored, changed]) => colored > 50 && !changed));
    assert(result.cells.reduce((sum, [colored]) => sum + colored, 0) > 20000);
  }, { height: 1600, deviceScaleFactor });
}

async function paintCycles(browser, engine) {
  const tab = await browser.newPage({ locale: "en", viewport: { width: 1600, height: 1080 } });
  tab.setDefaultTimeout(8000);
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", error => errors.push(error.message));
    await tab.addInitScript(observeBitmaps);
    await tab.addInitScript(() => {
      const tiles = new Set(), workers = new Set();
      const transfer = OffscreenCanvas.prototype.transferToImageBitmap;
      const close = ImageBitmap.prototype.close;
      OffscreenCanvas.prototype.transferToImageBitmap = function () {
        const tile = transfer.call(this);
        tiles.add(tile);
        return tile;
      };
      ImageBitmap.prototype.close = function () {
        close.call(this);
        tiles.delete(this);
      };
      window.Worker = class extends window.Worker {
        constructor(...args) {
          super(...args);
          workers.add(this);
        }
        terminate() {
          super.terminate();
          workers.delete(this);
        }
      };
      window.paintResources = () => [window.liveBitmaps(), tiles.size, workers.size];
    });
    await tab.goto(origin);
    const byId = id => tab.getByTestId(id);
    await byId("welcome-skip").click();
    const resources = () => tab.evaluate(() => window.paintResources());
    const board = tab.locator('[data-revision="0"][aria-busy="false"]');
    const canvas = tab.locator("canvas[tabindex]:visible");
    assert.deepEqual(await resources(), [0, 0, 0]);
    let first;
    for (let i = 0; i < 20; i++) {
      const pending = tab.waitForEvent("filechooser");
      await byId("home-open").click();
      await (await pending).setFiles(capture + "/overlap-cycles.fig");
      await board.waitFor();
      // Decoding can finish before the pane has a layout and builds its tiles.
      await tab.waitForFunction(() => window.paintResources()[1] > 0);
      const active = await resources();
      assert.equal(active[0], 64);
      assert(active[1] > 0 && active[1] <= 12);
      assert.equal(active[2], 1);
      first ??= active;
      assert.deepEqual(active, first);
      assert.equal(await canvas.evaluate(c => {
        const ctx = c.getContext("2d"), { a, e, f } = ctx.getTransform();
        if (a !== 1) throw Error("Expected unit scale");
        for (let i = 0; i < 64; i++) {
          const x = e + (i % 8) * 80 + 32, y = f + Math.floor(i / 8) * 80 + 32;
          const [r, g, b, alpha] = ctx.getImageData(x, y, 1, 1).data;
          if (r !== 255 || g || b || alpha !== 255) return i;
        }
        return -1;
      }), -1);
      await byId("commands").click();
      await byId("palette-close-tab").click();
      await byId("home-open").waitFor();
      assert.deepEqual(await resources(), [0, 0, 0], engine + " close " + (i + 1));
    }
    console.log(engine, "20 paint cycles", first, await resources());
  } finally {
    await tab.close();
  }
}

async function loadReferenceRasterizer(tab) {
  const { build } = await import(source + "/node_modules/esbuild/lib/main.js");
  const { outputFiles } = await build({
    entryPoints: [source + "/packages/vue/src/canvas/surface/shader/rasterizer.ts"],
    bundle: true, format: "iife", globalName: "testRasterizer", write: false,
  });
  await tab.addScriptTag({ content: outputFiles[0].text });
}

async function paintAurora(browser, engine) {
  await withPaintFixture(browser, engine, "aurora", async (canvas, tab) => {
    const read = () => canvas.evaluate(c => {
      const ctx = c.getContext("2d"), { a, e, f } = ctx.getTransform();
      if (a !== 1) throw Error("Expected 1× shader surface");
      return [...ctx.getImageData(e, f, 40, 20).data];
    });
    const before = await read();
    assert.deepEqual(before.slice(0, 4), [0, 255, 0, 255]);
    assert.deepEqual(before.slice(-4), [0, 0, 255, 255]);
    await loadReferenceRasterizer(tab);
    // Exercise only the pinned, input-free preset. Never execute imported code.
    const adapter = await tab.evaluate(async () => !!(await navigator.gpu?.requestAdapter()));
    const frame = await tab.evaluate(async () => {
      const raster = testRasterizer.createShaderRasterizer();
      if (!raster) return null;
      try {
        const bytes = await raster.render({ components: [{ type: "Aurora" }] }, { width: 40, height: 20 });
        if (!bytes) return null;
        const bitmap = await createImageBitmap(new Blob([bytes]));
        const ref = document.createElement("canvas");
        ref.width = 40;
        ref.height = 20;
        const ctx = ref.getContext("2d");
        ctx.fillStyle = "white";
        ctx.fillRect(0, 0, 40, 20);
        ctx.drawImage(bitmap, 0, 0);
        bitmap.close();
        return { bytes: [...bytes], pixels: [...ctx.getImageData(0, 0, 40, 20).data] };
      } finally {
        raster.destroy();
      }
    });
    if (!frame) {
      assert.deepEqual(await read(), before);
      assert.equal(adapter, false, "Aurora returned no frame with an available adapter");
      console.log(engine, "Aurora skipped, no WebGPU adapter");
      return;
    }
    const idle = tab.locator('[data-revision="0"][aria-busy="false"]');
    await tab.locator(".layers button").first().click();
    await idle.waitFor();
    await tab.workers()[0].evaluate(bytes => {
      const graph = self.viewportTestGraph();
      const owner = graph.getChildren(graph.getPages()[0].id)[0];
      const [card] = graph.getChildren(owner.id);
      graph.images.set(card.fills[0].imageHash, new Uint8Array(bytes));
      graph.updateNode(card.id, { pluginData: structuredClone(card.pluginData) });
    }, frame.bytes);
    await canvas.press("Escape");
    await idle.waitFor();
    const after = await read();
    const max = Math.max(...after.map((value, i) => Math.abs(value - frame.pixels[i])));
    console.log(engine, "Aurora bytes and max", frame.bytes.length, max);
    assert.notDeepEqual(after, before);
    assert.ok(after.some(value => value < 200));
    assert.equal(max, 0);
    await writeFile(capture + "/" + engine + "-aurora-frame.png", Buffer.from(frame.bytes));
    await tab.screenshot({ path: capture + "/" + engine + "-aurora-rendered.png" });
  });
}

async function paintStaleFrame(browser, engine) {
  await withPaintFixture(browser, engine, "stale", async (canvas, tab) => {
    const adapter = await tab.evaluate(async () => !!(await navigator.gpu?.requestAdapter()));
    const bytes = await tab.workers()[0].evaluate(() => {
      const graph = self.viewportTestGraph();
      const frame = graph.getChildren(graph.getPages()[0].id)[0];
      const [card] = graph.getChildren(frame.id);
      return [...graph.images.get(card.fills[0].imageHash)];
    });
    const result = await canvas.evaluate(async (c, bytes) => {
      const bitmap = await createImageBitmap(new Blob([new Uint8Array(bytes)]));
      const ctx = c.getContext("2d"), { a, e, f } = ctx.getTransform();
      const pixels = ctx.getImageData(e, f, 40, 20).data;
      const size = [bitmap.width, bitmap.height];
      bitmap.close();
      return { size, a, first: [...pixels.slice(0, 4)], last: [...pixels.slice(-4)] };
    }, bytes);
    console.log(engine, "Aurora open", adapter, bytes.length, result);
    assert.equal(result.a, 1);
    if (adapter) {
      assert.deepEqual(result.size, [80, 40]);
      assert.notDeepEqual(result.first, [0, 255, 0, 255]);
      assert.notDeepEqual(result.last, [0, 0, 255, 255]);
    } else {
      assert.deepEqual(result.size, [40, 20]);
      assert.deepEqual(result.first, [0, 255, 0, 255]);
      assert.deepEqual(result.last, [0, 0, 255, 255]);
    }
  });
}

async function paintShaderPages(browser, engine) {
  const saved = engine + "-aurora-saved";
  let expected, expectedPixels;
  for (const name of ["aurora-pages", saved]) {
    await withPaintFixture(browser, engine, name, async (canvas, tab) => {
      const worker = tab.workers()[0];
      const ids = await worker.evaluate(() => self.viewportTestGraph().getPages().map(p => p.id));
      assert.equal(ids.length, 2);
      if (name === saved) {
        // A deterministic redraw could mask a missing PNG in the download.
        await tab.evaluate(() => Object.defineProperty(navigator, "gpu", { value: undefined }));
        assert.equal(await worker.evaluate(() => {
          const graph = self.viewportTestGraph();
          return graph.getChildren(graph.getPages()[0].id).length;
        }), 2);
      }
      const adapter = await tab.evaluate(async () => !!(await navigator.gpu?.requestAdapter()));
      const page = index => tab.locator('[data-page="' + ids[index] + '"][data-dirty="false"][aria-busy="false"]');
      const pixels = () => canvas.evaluate(c => {
        const ctx = c.getContext("2d"), { e, f } = ctx.getTransform();
        return [...ctx.getImageData(e, f, 40, 20).data];
      });
      const frame = () => worker.evaluate(() => {
        const graph = self.viewportTestGraph();
        const owner = graph.getChildren(graph.getPages()[1].id)[0];
        const [card] = graph.getChildren(owner.id);
        return [...graph.images.get(card.fills[0].imageHash)];
      });
      await page(0).waitFor();
      const original = await pixels();
      await canvas.press("PageDown");
      await page(1).waitFor();
      const drawn = await pixels();
      const bytes = await frame();
      console.log(engine, "Aurora visit", name, adapter, bytes.length);
      if (name === saved) {
        assert.equal(adapter, false);
        assert.deepEqual(bytes, expected);
        assert.deepEqual(drawn, expectedPixels);
        return;
      }
      if (adapter) assert.notDeepEqual(drawn, original);
      else assert.deepEqual(drawn, original);
      expected = bytes;
      expectedPixels = drawn;
      await canvas.press("PageUp");
      await page(0).waitFor();
      assert.deepEqual(await pixels(), original);
      await tab.getByTestId("insert").click();
      await tab.locator('[data-revision="1"][aria-busy="false"]').waitFor();
      await tab.getByTestId("save").click();
      await tab.locator('[data-saved="1"][aria-busy="false"]').waitFor();
      const pending = tab.waitForEvent("download");
      await tab.getByRole("link", { name: "Download FIG" }).click();
      await (await pending).saveAs(capture + "/overlap-" + saved + ".fig");
    }, { persistent: true });
  }
}

async function paintLateFrame(browser, engine) {
  await withPaintFixture(browser, engine, "aurora-pages", async (canvas, tab) => {
    const ids = await tab.workers()[0].evaluate(() => self.viewportTestGraph().getPages().map(p => p.id));
    const page = index => tab.locator('[data-page="' + ids[index] + '"][data-dirty="false"][aria-busy="false"]');
    const sample = () => canvas.evaluate(c => {
      const ctx = c.getContext("2d"), { e, f } = ctx.getTransform();
      return [...ctx.getImageData(e + 10, f + 10, 1, 1).data];
    });
    await tab.evaluate(() => {
      // Make both requests return null, then take control of reply timing.
      Object.defineProperty(navigator, "gpu", { value: undefined });
      const send = MessagePort.prototype.postMessage;
      const close = MessagePort.prototype.close;
      const held = new Set();
      window.replies = [];
      MessagePort.prototype.postMessage = function (data, ...args) {
        if (data !== null) return send.call(this, data, ...args);
        held.add(this);
        window.replies.push(bytes => {
          send.call(this, bytes && new Uint8Array(bytes));
          held.delete(this);
          close.call(this);
        });
      };
      MessagePort.prototype.close = function () {
        if (!held.has(this)) close.call(this);
      };
    });
    await canvas.press("PageDown");
    await tab.waitForFunction(() => window.replies.length === 1);
    await page(1).waitFor({ timeout: 12000 });
    assert.deepEqual(await sample(), [0, 255, 0, 255]);
    await canvas.press("PageUp");
    await page(0).waitFor();
    await canvas.press("PageDown");
    await tab.waitForFunction(() => window.replies.length === 2);
    // A late red frame must not satisfy the next visit. That request
    // must consume its own yellow frame, not time out to green again.
    await tab.evaluate(async () => {
      const c = document.createElement("canvas");
      c.width = 80;
      c.height = 40;
      const ctx = c.getContext("2d");
      ctx.fillStyle = "red";
      ctx.fillRect(0, 0, 80, 40);
      const blob = await new Promise(resolve => c.toBlob(resolve));
      window.replies[0](await blob.arrayBuffer());
    });
    await tab.evaluate(bytes => window.replies[1](bytes), Array.from(await readFile(capture + "/overlap-next.png")));
    await page(1).waitFor();
    assert.deepEqual(await sample(), [255, 255, 0, 255]);
    console.log(engine, "late Aurora ignored");
  });
}

async function paintProcedural(browser, engine) {
  await withPaintFixture(browser, engine, "procedural", async (canvas, tab) => {
    const adapter = await tab.evaluate(async () => !!(await navigator.gpu?.requestAdapter()));
    const frames = await tab.workers()[0].evaluate(async () => {
      const graph = self.viewportTestGraph();
      const frame = graph.getChildren(graph.getPages()[0].id)[0];
      return Promise.all(graph.getChildren(frame.id).map(async card => {
        const bytes = graph.images.get(card.fills[0].imageHash);
        const bitmap = await createImageBitmap(new Blob([bytes]));
        const size = [bitmap.width, bitmap.height];
        bitmap.close();
        const digest = [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))];
        return { size, name: card.name, digest };
      }));
    });
    const artwork = await canvas.evaluate(c => {
      const ctx = c.getContext("2d"), { a, e, f } = ctx.getTransform();
      if (a !== 1) throw Error("Expected unit scale");
      const box = c.getBoundingClientRect();
      const colors = Array.from({ length: 10 }, (_, i) => {
        const x = e + 12 + i % 4 * 208, y = f + 12 + Math.floor(i / 4) * 148;
        const data = ctx.getImageData(x, y, 200, 140).data;
        const poster = [20, 170].map(x => [...data.slice(x * 4, x * 4 + 4)]);
        return { count: new Set(new Uint32Array(data.buffer)).size, poster };
      });
      return { colors, clip: { x: box.x + e, y: box.y + f, width: 848, height: 312 } };
    });
    console.log(engine, "procedural", JSON.stringify({ sizes: frames.map(f => f.size), ...artwork }));
    assert.deepEqual(frames.map(f => f.name), [
      "Aurora", "Swirl", "Marble", "Plasma", "Voronoi", "Stripes", "Checkerboard", "ColorWheel",
      "Aurora", "ImageTexture",
    ]);
    for (const [i, frame] of frames.entries()) {
      const generated = adapter && i < 8;
      assert.deepEqual(frame.size, generated ? [400, 280] : [40, 20]);
      const poster = [[0, 255, 0, 255], [0, 0, 255, 255]];
      if (generated) {
        assert.ok(artwork.colors[i].count > 1, frame.name);
        assert.notDeepEqual(artwork.colors[i].poster, poster);
      } else assert.deepEqual(artwork.colors[i].poster, poster);
    }
    if (adapter) {
      await loadReferenceRasterizer(tab);
      const expected = await tab.evaluate(async names => {
        const raster = testRasterizer.createShaderRasterizer();
        const results = [];
        try {
          for (const type of names) {
            const bytes = await raster.render({ components: [{ type }] }, { width: 400, height: 280 });
            if (!bytes) throw Error("Missing source frame for " + type);
            results.push([...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))]);
          }
          return results;
        } finally {
          raster.destroy();
        }
      }, frames.slice(0, 8).map(f => f.name));
      assert.equal(new Set(expected.map(digest => digest.join(","))).size, 8);
      for (const [i, digest] of expected.entries())
        assert.deepEqual(frames[i].digest, digest, frames[i].name);
      console.log(engine, "procedural source matches", expected.length);
    }
    await tab.screenshot({ clip: artwork.clip, path: capture + "/" + engine + "-defaults.png" });
  });
}

async function paintGpuCycles(browser, engine) {
  const tab = await browser.newPage({ locale: "en", viewport: { width: 1600, height: 1080 } });
  tab.setDefaultTimeout(10000);
  try {
    await tab.route("**/*", localOnly);
    tab.on("pageerror", error => errors.push(error.message));
    await tab.goto(origin);
    const available = await tab.evaluate(async () => {
      if (!(await navigator.gpu?.requestAdapter())) return false;
      const resources = [];
      for (const [owner, method, resource] of [
        [GPUAdapter, "requestDevice", GPUDevice],
        [GPUDevice, "createTexture", GPUTexture],
        [GPUDevice, "createBuffer", GPUBuffer],
      ]) {
        const live = new WeakSet();
        const count = { created: 0, destroyed: 0 };
        resources.push(count);
        const create = owner.prototype[method];
        const destroy = resource.prototype.destroy;
        const track = item => {
          live.add(item);
          count.created++;
          return item;
        };
        owner.prototype[method] = function (...args) {
          const result = create.apply(this, args);
          return method === "requestDevice" ? result.then(track) : track(result);
        };
        resource.prototype.destroy = function () {
          destroy.call(this);
          if (live.delete(this)) count.destroyed++;
        };
      }
      window.gpuResources = () => resources;
      return true;
    });
    if (!available) {
      console.log(engine, "GPU cycles skipped, no adapter");
      return;
    }
    const byId = id => tab.getByTestId(id);
    await byId("welcome-skip").click();
    const board = tab.locator('[data-revision="0"][aria-busy="false"]');
    let previous = 0;
    for (let i = 0; i < 20; i++) {
      const pending = tab.waitForEvent("filechooser");
      await byId("home-open").click();
      await (await pending).setFiles(capture + "/overlap-procedural.fig");
      await board.waitFor();
      const sizes = await tab.workers()[0].evaluate(() => {
        const graph = self.viewportTestGraph();
        const frame = graph.getChildren(graph.getPages()[0].id)[0];
        return graph.getChildren(frame.id).map(card => graph.images.get(card.fills[0].imageHash).length);
      });
      assert.equal(sizes.length, 10);
      assert.ok(sizes.slice(0, 8).every(n => n !== sizes[9]));
      await byId("commands").click();
      await byId("palette-close-tab").click();
      await byId("home-open").waitFor();
      const [devices, textures, buffers] = await tab.evaluate(() => window.gpuResources());
      assert.deepEqual(devices, { created: 1, destroyed: 0 });
      assert.equal(textures.created, textures.destroyed);
      assert.equal(buffers.created, buffers.destroyed);
      assert.ok(buffers.created >= previous + 8, "missing WebGPU buffer observations");
      previous = buffers.created;
      console.log(engine, "GPU cycle", i + 1, JSON.stringify({ devices, textures, buffers }));
    }
  } finally {
    await tab.close();
  }
}

async function paintOverlap(browser, engine) {
  await paintGpuCycles(browser, engine);
  await paintProcedural(browser, engine);
  await paintLateFrame(browser, engine);
  await paintShaderPages(browser, engine);
  await paintStaleFrame(browser, engine);
  await paintAurora(browser, engine);
  await paintShared(browser, engine);
  await paintMix(browser, engine);
  await paintTwins(browser, engine);
  await paintLayered(browser, engine);
  await paintStacked(browser, engine);
  await paintAround(browser, engine);
  await paintHiddenPhoto(browser, engine);
  await paintOutlines(browser, engine);
  await paintBoxes(browser, engine);
  await paintWording(browser, engine);
  await paintRetry(browser, engine);
  await paintFaces(browser, engine);
  await paintFaces(browser, engine, "axes");
  await paintFaces(browser, engine, "features");
  await paintFaces(browser, engine, "leading");
  await paintFaces(browser, engine, "decorations");
  await paintFaces(browser, engine, "lists");
  await paintFaces(browser, engine, "loose");
  await paintTurnedText(browser, engine);
  await textRasterMoves(browser, engine);
  await snappedText(browser, engine);
  await labelCarets(browser, engine);
  await replaceLabel(browser, engine, true);
  await replaceLabel(browser, engine);
  await labelDrag(browser, engine);
  await labelFormatKeys(browser, engine);
  await labelListKeys(browser, engine);
  await labelIndentKeys(browser, engine);
  await styledLabelKeys(browser, engine);
  await styledLabelPointer(browser, engine);
  await labelTripleClick(browser, engine);
  await labelWords(browser, engine);
  await labelClicks(browser, engine);
  await labelDeletion(browser, engine);
  await labelDeleteToBoundary(browser, engine);
  await labelPendingInput(browser, engine);
  await labelLines(browser, engine);
  await labelArrows(browser, engine);
  await composeLabel(browser, engine);
  await labelInputKeys(browser, engine);
  await typeLabel(browser, engine);
  await selectLabelText(browser, engine);
  await labelClipboard(browser, engine);
  await mirroredLabel(browser, engine);
  await paintEmoji(browser, engine);
  await paintSystemFonts(browser, engine);
  await paintMissingFonts(browser, engine);
  await paintOnline(browser, engine);
  await paintEvery(browser, engine);
  await paintFillKinds(browser, engine);
  await paintWavePages(browser, engine);
  await paintWave(browser, engine);
  await paintShader(browser, engine);
  await paintShaderUpdates(browser, engine);
  await paintCycles(browser, engine);
  await paintBooleans(browser, engine);
  await paintHistory(browser, engine);
  for (const dpr of [1, 2]) await widePaint(browser, engine, dpr);
  await withPaintFixture(browser, engine, "muted", async canvas => {
    const samples = JSON.parse(await readFile(capture + "/overlap-muted.json", "utf8"));
    const values = await canvas.evaluate((c, samples) => {
      const ctx = c.getContext("2d"), { a, e, f } = ctx.getTransform();
      return samples.map(({ x, y }) => [...ctx.getImageData(e + x * a, f + y * a, 1, 1).data]);
    }, samples);
    const delta = values.map((v, i) => Math.max(...v.map((n, j) => Math.abs(n - samples[i].rgba[j]))));
    console.log(engine, "muted P3", delta, values);
    assert(Math.max(...delta) <= 3);
  });
  await paintModes(browser, engine);
  await paintRoots(browser, engine);
  await paintGrain(browser, engine);
  await paintCustom(browser, engine);
  await paintPosters(browser, engine);
  await paintTexture(browser, engine);
  await paintGlass(browser, engine);
  await paintFilters(browser, engine);
  await paintNoise(browser, engine);
  await paintPattern(browser, engine);
  await paintMesh(browser, engine);
  await paintStack(browser, engine);
  await paintGradients(browser, engine);
  await paintMask(browser, engine);
  await paintBlend(browser, engine);
  await paintImages(browser, engine);
  await paintDashes(browser, engine);
  const expected = JSON.parse(await readFile(capture + "/overlap.json", "utf8"));
  for (const deviceScaleFactor of [1, 2]) {
    const tab = await browser.newPage({ locale: "en", colorScheme: "light",
      viewport: { width: 1200, height: 800 }, deviceScaleFactor });
    tab.setDefaultTimeout(8000);
    try {
      await tab.route("**/*", localOnly);
      tab.on("pageerror", error => errors.push(error.message));
      await tab.goto(origin);
      await tab.getByTestId("welcome-skip").click();
      const pending = tab.waitForEvent("filechooser");
      await tab.getByTestId("home-open").click();
      await (await pending).setFiles(capture + "/overlap.fig");
      const board = tab.locator('[data-revision="0"][data-dirty="false"][aria-busy="false"]');
      await board.waitFor();
      const canvas = tab.locator("canvas[tabindex]:visible");
      const sample = () => canvas.evaluate((c, points) => {
        const ctx = c.getContext("2d"), { a, e, f } = ctx.getTransform();
        if (a !== devicePixelRatio) throw Error("Expected 100% zoom");
        return points.map(([x, y]) => [...ctx.getImageData(e + x * a, f + y * a, 1, 1).data]);
      }, expected.points);
      const { scene, full, overlays, hover, marquee } = expected[deviceScaleFactor];
      const name = capture + "/" + engine + "-overlap-" + deviceScaleFactor;
      assert.deepEqual(await sample(), scene);
      const clean = await canvas.evaluate(c => c.toDataURL());
      await tab.screenshot({ path: name + "-scene.png" });
      const position = await canvas.evaluate(c => {
        const { a, e, f } = c.getContext("2d").getTransform();
        return { x: (e + 60 * a) / devicePixelRatio, y: (f + 60 * a) / devicePixelRatio };
      });
      const compareEdge = (pixel, target, filled = false) => {
        if (deviceScaleFactor === 2) return assert.deepEqual(pixel, target);
        // Half coverage rounds down by one red level on Canvas2D.
        // Over the marquee fill, blue can also round up by one.
        const [r, g, b, a] = target;
        assert([r - 1, r].includes(pixel[0]), engine + " edge red");
        assert.equal(pixel[1], g);
        assert(pixel[2] === b || (filled && pixel[2] === b + 1), engine + " edge blue");
        assert.equal(pixel[3], a);
      };
      const compareOutline = (pixels, reference) => {
        for (const [i, pixel] of pixels.entries()) {
          if (i === 2) compareEdge(pixel, reference[i]);
          else assert.deepEqual(pixel, reference[i]);
        }
      };
      await canvas.hover({ position });
      const hovered = await sample();
      console.log(engine, deviceScaleFactor, "hover", hovered[2], "Core", hover[2]);
      compareOutline(hovered, hover);
      await tab.mouse.move(10, 10);
      assert.equal(await canvas.evaluate(c => c.toDataURL()), clean);
      // Force a fresh layer export in the very reply that selects it.
      // Otherwise a cached scene image could hide accidental editing chrome.
      await tab.evaluate(id => {
        const post = Worker.prototype.postMessage;
        Worker.prototype.postMessage = function (message, ...args) {
          if (message.intent?.kind !== "select") return post.call(this, message, ...args);
          Worker.prototype.postMessage = post;
          this.addEventListener("message", ({ data }) => {
            const result = data.result;
            const layer = result.images.find(image => image.id === id);
            window.selectedExport = { selection: result.selection, layer };
          }, { once: true });
          return post.call(this, { ...message, missingImages: [id] }, ...args);
        };
      }, expected.id);
      await canvas.click({ position });
      await board.waitFor();
      assert.equal(await board.getAttribute("data-selection"), expected.id);
      const selected = await sample();
      await tab.screenshot({ path: name + "-selected.png" });
      console.log(engine, deviceScaleFactor, "selection edge", selected[2], "Core", full[2]);
      assert.equal(overlays[2][3], deviceScaleFactor === 1 ? 128 : 255);
      compareOutline(selected, full);
      const exported = await tab.evaluate(async () => {
        const { selection, layer } = window.selectedExport;
        const bitmap = await createImageBitmap(new Blob([layer.data], { type: "image/png" }));
        try {
          const c = document.createElement("canvas");
          c.width = bitmap.width;
          c.height = bitmap.height;
          const ctx = c.getContext("2d");
          ctx.drawImage(bitmap, 0, 0);
          const pixels = ctx.getImageData(0, 0, c.width, c.height).data;
          return { selection, size: [c.width, c.height], offset: [layer.dx, layer.dy],
            solid: pixels.every((v, i) => v === (i % 4 === 0 || i % 4 === 3 ? 255 : 0)) };
        } finally {
          bitmap.close();
          delete window.selectedExport;
        }
      });
      console.log(engine, deviceScaleFactor, "selected PNG", exported);
      assert.deepEqual(exported, { selection: [expected.id], size: [80, 60], offset: [0, 0], solid: true });
      await canvas.press("Escape");
      await board.waitFor();
      assert.equal(await board.getAttribute("data-selection"), "");
      assert.equal(await canvas.evaluate(c => c.toDataURL()), clean);
      const box = await canvas.boundingBox();
      const move = (x, y) => tab.mouse.move(box.x + position.x + x - 60, box.y + position.y + y - 60);
      await move(180, 140);
      await tab.mouse.down();
      // Core skips a marquee with either dimension zero. Stay outside
      // the artwork so the live selection cannot change the scene.
      for (const [x, y] of [[180, 70], [118, 140]]) {
        await move(x, y);
        assert(await canvas.evaluate(c => c.toDataURL()) === clean,
          engine + " unexpected marquee at " + [x, y]);
      }
      await move(118, 70);
      const drag = await sample();
      console.log(engine, deviceScaleFactor, "marquee", drag[5], drag[3], "Core", marquee[5], marquee[3]);
      // Avoid the live selection outline at x=120 beneath the marquee.
      assert.deepEqual(drag[3], marquee[3]);
      compareEdge(drag[5], marquee[5], true);
      await tab.screenshot({ path: name + "-marquee.png" });
      await tab.keyboard.press("Escape");
      await tab.mouse.up();
      await board.waitFor();
      assert.equal(await board.getAttribute("data-selection"), "");
      assert.equal(await canvas.evaluate(c => c.toDataURL()), clean);
    } finally {
      await tab.close();
    }
  }
}

async function viewportTests(browser, engine) {
  await pageWorker(browser, engine);
  await pageCanvas(browser, engine);
  await frameCards(browser, engine);
  await sectionClicks(browser, engine);
  await queuedSection(browser, engine);
  await largeCover(browser, engine);
  if (process.env.PENCIL_LARGE_FIG === "1") await largeCover(browser, engine, true);
  await navigationReversals(browser, engine);
  if (process.env.PENCIL_LARGE_FIG === "1") {
    for (const fixture of ["material3", "nuxtui"]) await navigationReversals(browser, engine, fixture);
  }
  await zoomSpeedSettings(browser, engine);
  await sizeLabel(browser, engine);
  await gridWheel(browser, engine);
  await wheelZoom(browser, engine);
  await heldZoom(browser, engine);
  await layerHover(browser, engine);
  await splitHover(browser, engine);
  await secondarySelection(browser, engine);
  await repeatedPress(browser, engine);
  await moveThreshold(browser, engine);
  await axisMove(browser, engine);
  await firstMove(browser, engine);
  await splitMove(browser, engine);
  await lowZoomMarquee(browser, engine);
  await selectBox(browser, engine);
  await draftBox(browser, engine);
  await shiftPick(browser, engine);
  await groupDrag(browser, engine);
  await mixedPress(browser, engine);
  await clearScope(browser, engine);
  await nestedFrame(browser, engine);
  await enterChild(browser, engine);
  await childShift(browser, engine);
  await insideBox(browser, engine);
  await frameChild(browser, engine);
  await cardTap(browser, engine);
  await cardTap(browser, engine, true);
  await reflectedSection(browser, engine);
  await nestedBoard(browser, engine);
  await roundCard(browser, engine);
  await clickCards(browser, engine);
  await stackedCards(browser, engine);
  await hugCard(browser, engine);
  await frameBox(browser, engine);
  await lockedHit(browser, engine);
  await overlapHit(browser, engine);
  await lockedPair(browser, engine);
  await atomicGuide(browser, engine);
  await frameGuide(browser, engine);
  await pixelSnapOptions(browser, engine);
  await pixelSnap(browser, engine);
  await objectSnap(browser, engine);
  await pageGuideSnap(browser, engine);
  await shiftGuideDelete(browser, engine);
  await pageGuide(browser, engine);
  await minimapOptions(browser, engine);
  await pendingMapZoom(browser, engine);
  await pendingMapFit(browser, engine);
  await minimapZoom(browser, engine);
  await minimapDrag(browser, engine);
  await minimapFit(browser, engine);
  await rulerTicks(browser, engine);
  await pixelGrid(browser, engine);
  await smoothHover(browser, engine);
  await roundedHover(browser, engine);
  await clearHit(browser, engine);
  await diagonalHit(browser, engine);
  await turnedHit(browser, engine);
  await hiddenHit(browser, engine);
  await paintHit(browser, engine);
  await splitBox(browser, engine);
  await rapidZoom(browser, engine);
  await viewportCursors(browser, engine);
  await splitHeldZoom(browser, engine);
  await gestureZoom(browser, engine);
  await touchPinch(browser, engine);
  await splitTouch(browser, engine);
  await pinchContinuation(browser, engine);
  await pinchMomentum(browser, engine);
  await splitWheel(browser, engine);
  await dragPan(browser, engine);
  await splitDragPan(browser, engine);
  await wheelPan(browser, engine);
  await dragCancellation(browser, engine);
}

async function localeSearch(browser, engine) {
  await paintOverlap(browser, engine);
  await viewportTests(browser, engine);
  await workspaceAccessibility(browser, engine);
  await workspaceScenario(browser, engine);
  await compactDrawer(browser, engine);
  await drawerHeight(browser, engine);
  await mobileHistory(browser, engine);
  await mobileFiles(browser, engine);
  await mirrorCopyFooter(browser, engine);
  await localizedCopyFailures(browser, engine);
  await localizedFiles(browser, engine);
  await narrowViewSearch(browser, engine);
  await localizedToolbar(browser, engine);
  await localizedActions(browser, engine);
  await inactiveTabs(browser, engine);
  await inactiveDirty(browser, engine);
  await middleClose(browser, engine);
  await queuedCoordinates(browser, engine);
  await editorTheme(browser, engine);
  await menuKeys(browser, engine);
  await tourCommand(browser, engine);
  await helpMenu(browser, engine);
  await fileMenu(browser, engine);
  await editMenu(browser, engine);
  await dropFiles(browser, engine);
  await fileShortcuts(browser, engine);
  await canvasAids(browser, engine);
  await frameZoom(browser, engine);
  await selectLayers(browser, engine);
  await launchHistory(browser, engine);
  await closedDocuments(browser, engine);
  if (process.env.PENCIL_LARGE_FIG === "1") await closedDocuments(browser, engine, true);
  await tabOverflow(browser, engine);
  await tabPreview(browser, engine);
  await tabKeys(browser, engine);
  await clearSearch(browser, engine);
  await settingsOpener(browser, engine);
  await resizeCommands(browser, engine);
  await saveFocus(browser, engine);
  await compactPrompt(browser, engine);
  await resizeView(browser, engine);
  await retainFocus(browser, engine);
  await mirrorToolbar(browser, engine);
  await mirrorView(browser, engine);
  await mirrorCommands(browser, engine);
  await mirrorDialogs(browser, engine);
  await arabicPunctuation(browser, engine);
  await mirrorHome(browser, engine);
  await toolbarTraversal(browser, engine);
  await dialogTraversal(browser, engine);
  await fontRetention(browser, engine);
  await settingsTraversal(browser, engine);
  await mirrorSettings(browser, engine);
  await recentMenu(browser, engine);
  await themeCommands(browser, engine);
  await themeSettings(browser, engine);
  await motionSettings(browser, engine);
  await sizeSettings(browser, engine);
  await scaleAnchor(browser, engine);
  await layerScroll(browser, engine);
  await sidebarWidths(browser, engine);
  await savedSidebars(browser, engine);
  await sidebarHandles(browser, engine);
  await togglePanels(browser, engine);
  await toggleCommand(browser, engine);
  await panelScale(browser, engine);
  await languageSettings(browser, engine);
  for (const [languages, saved, label] of [
    [["pt-PT", "en"], null, "Buscar arquivos…"],
    [["zh-TW", "fr-CA"], "fr-FR", "Rechercher des fichiers…"],
    [["zh-SG"], null, "搜索文件…"],
    [["en"], "ar", "البحث في الملفات…"],
    [["nl"], null, "Search files…"],
    [[], null, "Buscar archivos…"],
  ]) {
    const tab = await browser.newPage({ locale: "es-MX", viewport: { width: 1200, height: 800 } });
    try {
      tab.on("pageerror", error => errors.push(error.message));
      await tab.route("**/*", localOnly);
      await tab.addInitScript(({ languages, saved }) => {
        Object.defineProperty(navigator, "languages", { value: languages });
        localStorage.setItem("pencil.welcome.v1", "done");
        if (saved) localStorage.setItem("open-pencil-locale", saved);
      }, { languages, saved });
      await tab.goto(origin);
      const search = tab.getByTestId("file-search");
      await tab.locator('[data-testid="file-search"]:focus').waitFor();
      assert.equal(await search.getAttribute("placeholder"), label);
      assert.equal(await search.getAttribute("aria-label"), label);
      if (languages[0] === "pt-PT")
        await tab.screenshot({ path: capture + "/" + engine + "-locale.png" });
      await tab.getByTestId("tabbar-new").click();
      const title = await tab.getByTestId("tabbar-new").getAttribute("aria-label");
      assert(title);
      await tab.getByTestId("document").filter({ hasText: title }).waitFor({ state: "attached" });
      assert.equal(await search.getAttribute("placeholder"), label);
      assert.equal(await search.getAttribute("aria-label"), label);
    } finally {
      await tab.close();
    }
  }
}

async function homeFocus(browser, engine) {
  await localeSearch(browser, engine);
  await startupRaces(browser, engine);
  for (const hasTouch of [false, true]) {
    const tab = await browser.newPage({ hasTouch, viewport: { width: 1200, height: 800 } });
    const byId = id => tab.getByTestId(id);
    const search = byId("file-search");
    const focused = el => el.evaluate(node => node.matches(":focus"));
    const home = async () => {
      await search.waitFor();
      assert.equal(await focused(search), !hasTouch, engine + " Home search");
    };
    const design = async () => {
      await byId("home-new-design").click();
      await tab.locator('[data-revision="0"][aria-busy="false"]').waitFor();
    };
    tab.on("pageerror", error => errors.push(error.message));
    try {
      await tab.route("**/*", localOnly);
      await tab.goto(origin);
      await byId("welcome-skip").waitFor();
      assert.ok(await focused(byId("welcome-skip")));
      await byId("welcome-skip").click();
      assert.equal(await tab.evaluate(() => matchMedia("(pointer: coarse)").matches), hasTouch);
      await home();
      if (!hasTouch) {
        await tab.keyboard.type("draft");
        assert.equal(await search.inputValue(), "draft");
        await tab.screenshot({ path: capture + "/" + engine + "-startup.png" });
      }
      await reloadApp(tab);
      await home();
      assert.equal(await search.inputValue(), "");
      await tab.evaluate(() => localStorage.removeItem("pencil.welcome.v1"));
      await reloadApp(tab);
      await byId("welcome-skip").waitFor();
      await tab.keyboard.press("Escape");
      await byId("welcome").waitFor({ state: "hidden" });
      await home();
      await design();
      await byId("commands").click();
      await byId("command-search").fill("next tab");
      await tab.keyboard.press("Enter");
      await home();
      if (!hasTouch) {
        await tab.keyboard.type("draft");
        assert.equal(await search.inputValue(), "draft");
        await tab.screenshot({ path: capture + "/" + engine + "-home-focus.png" });
      }
      await byId(/^tab-/).click();
      await byId("commands").click();
      await byId("palette-close-tab").click();
      await home();
      assert.equal(await search.inputValue(), hasTouch ? "" : "draft");
      await design();
      await byId("home").focus();
      await tab.keyboard.press("Enter");
      await search.waitFor();
      assert(await focused(byId("home")));
      await byId(/^tab-/).click();
      await byId("insert").click();
      await tab.locator('[data-revision="1"][aria-busy="false"]').waitFor();
      await byId("close").click();
      assert(await focused(byId("close-cancel")));
      await byId("close-discard").click();
      await home();
      await byId("tabbar-new").click();
      assert.equal(await focused(search), !hasTouch);
      assert.equal(await search.inputValue(), "");
    } finally {
      await tab.close();
    }
  }
}

async function webkitTour() {
  if (!existsSync(webkit.executablePath())) {
    console.log("Skipped WebKit tour (install with playwright install webkit)");
    return;
  }
  const engine = await webkit.launch();
  try {
    const tab = await engine.newPage({ viewport: { width: 900, height: 900 } });
    tab.setDefaultTimeout(15000);
    tab.on("pageerror", error => errors.push(error.message));
    await tab.route("**/*", localOnly);
    const [response] = await Promise.all([
      tab.waitForResponse(r => r.url().endsWith("/exact-modules.mjs")),
      tab.goto(origin + "/demo/"),
    ]);
    assert.equal(response.url(), origin + "/exact-modules.mjs");
    assert.equal(response.status(), 200);
    await checkDemoWelcome(tab, "webkit");
    assert.match(await tab.getByTestId("document").innerText(), /1 · Hello/);
    assert.equal((await tab.getByLabel("Drawing").boundingBox()).width, 900);
    await toolbarTheme(tab, "webkit", "tour");
    await tab.screenshot({ path: capture + "/webkit-tour.png" });
    await tab.getByTestId("tour-next").click();
    await tab.getByTestId("document").filter({ hasText: "2 · Slots" }).waitFor();
    await tab.getByTestId("close").click();
    await tab.getByTestId("home-new-design").click();
    await tab.getByTestId("document").filter({ hasText: "Untitled.fig" }).waitFor();
    await toolbarTheme(tab, "webkit", "editor");
    await checkViewMenu(true, tab, "webkit");
    await escapeView(tab);
    await paletteTheme(tab, "webkit");
    await tab.getByTestId("tabbar-new").click();
    const field = tab.getByRole("searchbox", { name: "Search files…" });
    await field.waitFor();
    await toolbarTheme(tab, "webkit", "picker");
    assert.ok(await field.evaluate(el => el === document.activeElement));
    await tab.getByTestId("close").click();
    await tab.getByTestId("document").filter({ hasText: "Untitled.fig" }).waitFor();
    await tab.getByTestId("insert").click();
    await tab.locator('[data-revision="1"][aria-busy="false"]').waitFor();
    await viewKeys(tab, "webkit");
    await historyKeys(tab, "webkit");
    await inspectorCommands(tab, "webkit");
    await paletteFiles(tab, "webkit");
    await paletteOpen(tab, "webkit");
    await paletteAdjacent(tab, "webkit");
    await paletteClose(webkit, "webkit");
    await paletteSettings(engine, "webkit");
    await homeFocus(engine, "webkit");
    await tab.getByTestId("close").click();
    await unsavedTheme(tab, "webkit");
    await tab.getByTestId("close-discard").click();
    await tab.getByTestId("home-new-design").waitFor();
    await fileSearchTheme(tab, "webkit");
    console.log("Passed WebKit", engine.version(), "direct demo, next chapter and new design");
  } finally {
    await engine.close();
  }
}

async function paletteShortcut(chord, opener) {
  const search = page.getByTestId("command-search");
  await page.keyboard.press(chord);
  await search.waitFor();
  assert(await search.evaluate(el => el.matches(":focus")));
  await search.press("Escape");
  await search.waitFor({ state: "hidden" });
  if (opener) await page.locator(`[data-testid="${opener}"]:focus`).waitFor();
}

async function paletteAfterClicks() {
  await paletteShortcut("Meta+k");
  await page.locator(".layers button").first().click();
  await idle(1);
  await paletteShortcut("Control+k");
  await page.locator("aside").last().locator("header").click();
  await paletteShortcut("Meta+k");
  await click("view-menu");
  await page.keyboard.press("ArrowDown");
  await page.locator('[data-testid="zoom-fit"]:focus').waitFor();
  await paletteShortcut("Control+k", "commands");
  await paletteShortcut("Meta+k", "commands");
  await click("view-menu");
  await page.keyboard.press("Meta+k");
  await page.getByTestId("command-search").waitFor();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Escape");
  await page.locator('[data-testid="commands"]:focus').waitFor();
  assert.equal((await idle(1)).dirty, "true");
}

async function shortPalette() {
  const original = page.viewportSize();
  const search = page.getByTestId("command-search");
  const checkSelection = async id => {
    const option = page.getByTestId("palette-" + id);
    assert.equal(await option.getAttribute("aria-selected"), "true");
    // Measuring the clipped area must not scroll the button into view.
    const ratio = await option.evaluate(el => new Promise(resolve => {
      const observer = new IntersectionObserver(([entry]) => {
        observer.disconnect();
        resolve(entry.intersectionRect.height / entry.boundingClientRect.height);
      });
      observer.observe(el);
    }));
    assert(ratio >= 0.99, id + " visible fraction " + ratio);
  };
  await page.setViewportSize({ width: 1800, height: 440 });
  await click("commands");
  await search.press("ArrowUp");
  await checkSelection("select-inverse");
  await search.press("Escape");
  await click("commands");
  await page.screenshot({ path: capture + "/short-palette.png" });
  await checkSelection("new-design");
  await search.press("ArrowUp");
  await checkSelection("select-inverse");
  await search.press("o");
  await checkSelection("open");
  await page.screenshot({ path: capture + "/filtered-palette.png" });
  await search.press("ArrowUp");
  await checkSelection("help-shortcuts");
  await search.press("Backspace");
  await checkSelection("new-design");
  await search.fill("missing");
  await page.getByTestId("palette-empty").waitFor();
  await search.fill("");
  await checkSelection("new-design");
  assert(await search.evaluate(el => el.matches(":focus")));
  await search.press("Escape");
  await page.setViewportSize(original);
}

async function paletteHistory() {
  const search = page.getByTestId("command-search");
  const show = async (undo, redo) => {
    await click("commands");
    await search.waitFor();
    for (const [id, enabled] of [["undo", undo], ["redo", redo]]) {
      assert.equal(await page.getByTestId(id).isEnabled(), enabled);
      assert.equal(await page.getByTestId("palette-" + id).isEnabled(), enabled);
    }
  };
  // The first document has a single undone rectangle.
  await show(false, true);
  await search.fill("undo");
  await search.press("Enter");
  assert(await search.isVisible());
  await search.fill("ReDo");
  await search.press("Enter");
  assert.equal((await idle(3)).dirty, "true");
  assert(await canvas().evaluate(el => el.matches(":focus")));
  await page.locator(".layers button").first().click();
  await idle(3);
  const x = page.getByRole("spinbutton").first();
  await x.fill("77");
  await click("commands");
  await idle(4);
  await search.fill("undo");
  await search.press("Control+z");
  assert.equal((await idle(4)).undo, "Move");
  await search.fill("undo");
  await search.press("Enter");
  assert.equal((await idle(5)).redo, "Move");
  assert(await canvas().evaluate(el => el.matches(":focus")));
  assert.equal(await x.inputValue(), "16");
  await show(true, true);
  await page.screenshot({ path: capture + "/palette-history.png" });
  await search.press("Escape");
  await click("home");
  await click("home-new-design");
  await idle(0);
  await show(false, false);
  await search.press("Escape");
  await click("close");
  await idle(5);
  await show(true, true);
  await click("palette-redo");
  await idle(6);
  assert(await canvas().evaluate(el => el.matches(":focus")));
  assert.equal(await x.inputValue(), "77");
  await show(true, false);
  await click("palette-undo");
  await idle(7);
  assert(await canvas().evaluate(el => el.matches(":focus")));
  await page.keyboard.press("Control+z");
  assert.equal((await idle(8)).dirty, "false");
  log.push({ stage: "palette-history" });
}

async function checkThemes(tab, engine, inspect) {
  // Read the pinned OpenPencil theme independently of the Forma mapping.
  const css = await readFile(source + "/packages/theme/src/tokens.css", "utf8");
  const [base, overrides] = css.split("html[data-theme='light'] {");
  const tokens = block => Object.fromEntries(
    [...block.split("}")[0].matchAll(/--color-([\w-]+): #([a-f0-9]{6});/g)]
      .map(([, role, hex]) => [role, "rgb(" + hex.match(/../g).map(v => parseInt(v, 16)).join(", ") + ")"]),
  );
  const dark = tokens(base.split("@theme {")[1]);
  const light = { ...dark, ...tokens(overrides) };
  for (const [colorScheme, colors] of [["light", light], ["dark", dark]]) {
    await tab.emulateMedia({ colorScheme });
    await tab.waitForFunction(scheme => matchMedia("(prefers-color-scheme: " + scheme + ")").matches, colorScheme);
    const check = async (locator, property, role, pseudo = null) => {
      const actual = await locator.evaluate((el, [key, pseudo]) => getComputedStyle(el, pseudo)[key], [property, pseudo]);
      assert.equal(actual, colors[role], engine + " " + colorScheme + " " + role + " " + locator);
    };
    await inspect(colorScheme, check);
  }
  await tab.emulateMedia({ colorScheme: null });
}

// Chromium paints its own clear glyph inside the search field. The control can
// still accept clicks when it is white on white, so check the actual pixels too.
async function clearGlyph(tab, field) {
  const image = await field.screenshot({ scale: "css" });
  const point = await tab.evaluate(async encoded => {
    const img = new Image();
    img.src = "data:image/png;base64," + encoded;
    await img.decode();
    const canvas = document.createElement("canvas");
    canvas.width = img.width;
    canvas.height = img.height;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(img, 0, 0);
    // Inspect the trailing interior, away from the border and short query.
    const x = img.width - 40, y = Math.floor(img.height / 2) - 10;
    const { data } = ctx.getImageData(x, y, 32, 20);
    let ink = 0, sumX = 0, sumY = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (Math.abs(data[i + 1] - data[1]) < 80) continue;
      ink++;
      sumX += (i / 4) % 32;
      sumY += Math.floor(i / 128);
    }
    return ink >= 8 ? { x: x + sumX / ink, y: y + sumY / ink } : null;
  }, image.toString("base64"));
  assert(point, "visible Chromium clear glyph");
  await field.click({ position: point });
  assert.equal(await field.inputValue(), "");
}

async function homeTheme(tab, engine, place, populated) {
  const byId = id => tab.getByTestId(id);
  const home = byId("recent-files-home");
  const footer = tab.locator(".shell.home");
  await checkThemes(tab, engine, async (scheme, check) => {
    await check(home, "backgroundColor", "canvas");
    await check(footer, "backgroundColor", "canvas");
    await check(home.getByText("Pencil", { exact: true }), "color", "surface");
    await check(byId("home-actions"), "backgroundColor", "panel");
    await check(home.getByText(place === "new" ? "New tab" : "Local workspace"), "color", "surface");
    await check(home.getByText(/Start a blank design/), "color", "muted");
    await check(byId("home-new-design"), "backgroundColor", "primary");
    await check(byId("home-new-design"), "color", "on-primary");
    await check(byId("home-open"), "backgroundColor", "panel-field");
    await check(home.getByText("Settings"), "color", "primary");
    await check(home.getByText("Take the tour"), "color", "primary");
    await check(home.getByText("Recent files", { exact: true }), "color", "surface");
    if (populated) {
      const row = byId("recent-1");
      await check(row, "backgroundColor", "panel");
      await check(row, "color", "surface");
      await check(row.getByText("FIG", { exact: true }), "backgroundColor", "panel-field");
      await check(row.getByText("Browser copy 1"), "color", "muted");
      await check(byId("file-actions-0").getByText("⋯"), "color", "muted");
      await check(footer.getByLabel("Saved copies"), "backgroundColor", "panel");
      await check(footer.getByRole("link", { name: "Download FIG" }), "color", "primary");
    } else {
      await check(byId("recent-empty"), "backgroundColor", "panel");
      await check(home.getByText("No recent files"), "color", "surface");
      await check(home.getByText(/Save a local copy/), "color", "muted");
    }
    const state = populated ? "recents" : "empty";
    await tab.screenshot({ path: capture + "/" + engine + "-" + place + "-" + state + "-" + scheme + ".png" });
  });
}

async function fileSearchTheme(tab, engine) {
  const field = tab.getByTestId("file-search");
  const clear = tab.getByTestId("clear-search");
  const empty = tab.getByTestId("no-matches");
  for (const place of ["home", "new"]) {
    if (place === "new") {
      await tab.getByTestId("tabbar-new").click();
      assert(await field.evaluate(el => el === document.activeElement));
    }
    await homeTheme(tab, engine, place, false);
    await checkThemes(tab, engine, async (scheme, check) => {
      await check(field, "backgroundColor", "input");
      await check(field, "borderTopColor", "border");
      await check(field, "color", "surface");
      await check(field, "color", "muted", "::placeholder");
      await field.fill("missing");
      await check(clear, "backgroundColor", "panel");
      await check(clear, "color", "primary");
      await check(empty, "color", "muted");
      await check(tab.getByTestId("no-matches-panel"), "backgroundColor", "panel");
      await tab.screenshot({ path: capture + "/" + engine + "-search-" + place + "-" + scheme + ".png" });
      if (engine === "chromium") {
        await clearGlyph(tab, field);
        await empty.waitFor({ state: "hidden" });
        await field.fill("missing");
      }
      await clear.click();
      assert.equal(await field.inputValue(), "");
      await empty.waitFor({ state: "hidden" });
    });
  }
  await tab.getByTestId("close").click();
}

async function unsavedTheme(tab, engine) {
  const byId = id => tab.getByTestId(id);
  const dialog = byId("unsaved");
  await dialog.waitFor();
  await checkThemes(tab, engine, async (scheme, check) => {
    await check(dialog, "backgroundColor", "panel");
    await check(dialog.getByText("Unsaved changes", { exact: true }), "color", "surface");
    await check(byId("closing-name"), "color", "surface");
    await check(dialog.getByText(/Your changes will be discarded/), "color", "muted");
    await check(byId("close-discard"), "color", "muted");
    await check(byId("close-discard"), "backgroundColor", "panel");
    await check(byId("close-cancel"), "color", "surface");
    await check(byId("close-cancel"), "borderTopColor", "border");
    await check(byId("close-save"), "backgroundColor", "primary");
    await check(byId("close-save"), "color", "on-primary");
    assert(await byId("close-cancel").evaluate(el => el === document.activeElement));
    await tab.screenshot({ path: capture + "/" + engine + "-unsaved-" + scheme + ".png" });
  });
  const viewport = tab.viewportSize();
  await tab.setViewportSize({ width: 320, height: 360 });
  await checkCloseButtons(dialog);
  await tab.setViewportSize(viewport);
}

const commandHints = [
  ["New design", "Cmd + N"], ["New tab", "Cmd + T"], ["Open…", "Cmd + O"], ["Save Copy", "Cmd + S"], ["Close tab", "Cmd + W"],
  ["Select previous tab", "Ctrl + Shift + Tab"], ["Select next tab", "Ctrl + Tab"], ["Settings…", "Cmd + ,"],
  ["Undo", "Cmd + Z"], ["Redo", "Cmd + Shift + Z"],
  ["Select all", "Cmd + A"], ["Select inverse", "Cmd + Shift + A"],
  ["Zoom to 100%", "Cmd + 0"], ["Zoom to fit", "Shift + 1"],
  ["Zoom to selection", "Shift + 2"], ["Zoom in", "Cmd + ="], ["Zoom out", "Cmd + −"],
  ["Zoom to previous frame", "Shift + N"], ["Zoom to next frame", "N"],
  ["Previous page", "Page Up"], ["Next page", "Page Down"],
  ["Toggle UI", "Cmd + Backslash"], ["Rulers", "Shift + R"], ["Layout guides", "Shift + G"],
  ["Pixel grid", "Shift + '"], ["Split right", "Cmd + Shift + Backslash"], ["Split down"], ["Keyboard shortcuts"],
];

async function checkSearchStatus(tab, engine) {
  const palette = tab.getByTestId("palette");
  const search = tab.getByTestId("command-search");
  const empty = palette.getByTestId("palette-empty");
  // A transient live region can disappear before a screenshot or locator sees it.
  const monitor = await palette.evaluateHandle(dialog => {
    let additions = 0;
    const selector = '[data-testid="palette-empty"][role="status"]';
    const observer = new MutationObserver(records => {
      for (const record of records) for (const node of record.addedNodes) {
        if (node.nodeType === Node.ELEMENT_NODE && (node.matches(selector) || node.querySelector(selector)))
          additions++;
      }
    });
    observer.observe(dialog, { childList: true, subtree: true });
    return { count: () => additions, stop: () => observer.disconnect() };
  });
  try {
    await search.pressSequentially("zoom");
    await tab.getByTestId("palette-zoom-in").waitFor();
    await search.fill("");
    assert.equal(await palette.getByRole("option").count(), 12);
    assert.equal(await monitor.evaluate(m => m.count()), 0, "Matching prefixes and clearing");

    await search.fill("zoon");
    await empty.waitFor();
    assert.equal(await empty.textContent(), "No commands found.");
    assert.equal(await monitor.evaluate(m => m.count()), 1, "Completed empty search");
    await palette.screenshot({ path: capture + "/" + engine + "-empty.png" });
    await search.pressSequentially("qqq");
    for (let i = 0; i < 3; i++) await search.press("Backspace");
    assert.equal(await search.inputValue(), "zoon");
    assert.equal(await empty.textContent(), "No commands found.");
    assert.equal(await monitor.evaluate(m => m.count()), 1, "Consecutive misses retain one status");
    await search.press("Backspace");
    await tab.getByTestId("palette-zoom-in").waitFor();
    assert.equal(await empty.count(), 0);
    await search.fill("");
    assert.equal(await monitor.evaluate(m => m.count()), 1, "Returning to matches");
    await search.fill("zoon");
    await empty.waitFor();
    assert.equal(await monitor.evaluate(m => m.count()), 2, "A new empty result after matches");
    await search.fill("");
    assert.equal(await empty.count(), 0);
    assert.equal(await palette.getByRole("option").count(), 12);
  } finally {
    await monitor.evaluate(m => m.stop());
    await monitor.dispose();
  }
}

async function checkRanking(tab, engine) {
  const search = tab.getByTestId("command-search");
  const options = tab.getByTestId("palette").getByRole("option");
  // Expected positions from the pinned fuzzySearch, regrouped by File, Edit, View and Help.
  for (const [query, indices] of [
    ["new", [0, 1]], ["  ZoOm ", [15, 16, 12, 13, 14, 17, 18]], ["zoom ot", [16, 12, 13, 14, 17, 18]], ["zoomout", [16]],
    ["zoon", []], ["splti", [25, 26]], ["hotkys", [27]], ["help", [27]], ["select", [5, 6, 10, 11, 14]],
    ["o", [2, 3, 4, 8, 9, 15, 16, 19, 21, 23, 26, 27]], ["   ", commandHints.slice(0, 12).map((_, i) => i)],
  ]) {
    await search.fill(query);
    assert.deepEqual(await options.allTextContents(), indices.map(i => commandHints[i].join("")), query);
    assert(await search.evaluate(el => el.matches(":focus")));
    if (query === "zoom ot")
      await tab.getByTestId("palette").screenshot({ path: capture + "/" + engine + "-rank.png" });
  }
  await search.fill("");
}

async function paletteTheme(tab, engine) {
  const byId = id => tab.getByTestId(id);
  const search = byId("command-search");
  await byId("commands").click();
  await search.waitFor();
  await checkSearchStatus(tab, engine);
  await checkRanking(tab, engine);
  await checkThemes(tab, engine, async (colorScheme, check) => {
    await check(byId("palette"), "backgroundColor", "panel");
    await check(search, "color", "surface");
    await check(search, "borderTopColor", "border");
    await check(search, "color", "muted", "::placeholder");
    await check(byId("palette-close"), "backgroundColor", "panel-field");
    await check(byId("palette-undo"), "color", "muted");
    const options = byId("palette").getByRole("option");
    assert.deepEqual(await options.allTextContents(), commandHints.slice(0, 12).map(row => row.join("")));
    assert(await options.evaluateAll(rows => rows.every(row =>
      row.getBoundingClientRect().right <= row.parentElement.getBoundingClientRect().right + 1)));
    await check(byId("palette-redo").getByText("Cmd + Shift + Z"), "backgroundColor", "panel-field");
    await check(byId("palette-new-design"), "backgroundColor", "hover");
    await search.press("ArrowDown");
    await check(byId("palette-new-design"), "backgroundColor", "panel");
    await check(byId("palette-new-tab"), "backgroundColor", "hover");
    await tab.screenshot({ path: capture + "/" + engine + "-palette-" + colorScheme + ".png" });
    await search.fill("missing");
    await check(byId("palette-empty"), "color", "muted");
    await search.fill("keyboard");
    await search.press("Enter");
    await check(byId("shortcut-list").getByText("Cmd + Z", { exact: true }), "backgroundColor", "panel-field");
    const guide = await byId("shortcut-list").innerText();
    const [canvasKeys, paletteKeys] = guide.split("Command palette");
    assert(canvasKeys.includes("Canvas focused") && canvasKeys.includes("Cmd + Y"));
    for (const [label, keys] of commandHints) {
      if (keys) assert(canvasKeys.replace(/\s+/g, " ").includes(label + " " + keys), label);
      else assert(!canvasKeys.includes(label));
    }
    assert(paletteKeys.trim().replace(/\s+/g, " ").startsWith("Open commands Cmd + K"));
    await check(byId("shortcuts-done"), "backgroundColor", "accent");
    await check(byId("shortcuts-done"), "color", "on-accent");
    await tab.screenshot({ path: capture + "/" + engine + "-guide-" + colorScheme + ".png" });
    await byId("shortcuts-done").click();
    if (colorScheme === "light") await byId("commands").click();
  });
}

async function keyboardHelp() {
  const search = page.getByTestId("command-search");
  const dialog = page.getByRole("dialog", { name: "Keyboard shortcuts" });
  await click("commands");
  await search.fill("  KeYbOaRd ");
  assert.equal(await page.getByRole("option", { selected: true }).textContent(), "Keyboard shortcuts");
  await search.press("Enter");
  await dialog.waitFor();
  await page.locator('[data-testid="shortcuts-done"]:focus').waitFor();
  const list = page.getByTestId("shortcut-list");
  for (const key of ["Cmd + S", "Cmd + W", "Ctrl + Tab", "Cmd + ,", "Cmd + Z", "Cmd + Shift + Z", "Cmd + Y", "Cmd + =", "Cmd + −", "Cmd + 0", "Shift + 1", "Cmd + Shift + Backslash", "Cmd + K", "↑  ↓", "Enter", "Esc"])
    assert(await list.getByText(key, { exact: true }).isVisible(), key);
  await page.screenshot({ path: capture + "/shortcuts.png" });
  await page.keyboard.press("Control+k");
  assert(await dialog.isVisible());
  await page.keyboard.press("Escape");
  await page.locator('[data-testid="commands"]:focus').waitFor();
  await click("commands");
  assert.equal(await search.inputValue(), "");
  const viewport = page.viewportSize();
  await page.setViewportSize({ width: 320, height: 360 });
  await search.fill("split");
  const split = page.getByTestId("palette-split-right");
  assert(await split.evaluate(el => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight));
  await search.fill("help");
  await click("palette-help-shortcuts");
  const bounds = await dialog.boundingBox();
  assert(bounds.x >= 0 && bounds.x + bounds.width <= 320);
  await page.keyboard.press("Tab");
  assert(await list.evaluate(el => el === document.activeElement && el.scrollWidth <= el.clientWidth));
  await page.keyboard.press("End");
  await page.waitForFunction(() => {
    const el = document.querySelector('[data-testid="shortcut-list"]');
    return el.scrollTop > 0 && el.scrollTop + el.clientHeight >= el.scrollHeight - 1;
  });
  await page.setViewportSize(viewport);
  await click("shortcuts-done");
  await page.locator('[data-testid="commands"]:focus').waitFor();
  log.push({ stage: "keyboard-help" });
}

async function commandPalette() {
  const palette = page.getByRole("dialog", { name: "Command palette" });
  const search = palette.getByRole("searchbox", { name: "Search commands" });
  const options = palette.getByRole("option");
  await canvas().focus();
  await page.keyboard.press("Control+k");
  await search.waitFor();
  assert(await search.evaluate(el => el === document.activeElement));
  assert.equal(await options.count(), 12);
  await search.fill("  ZoOm ");
  assert.deepEqual(await options.allTextContents(), [15, 16, 12, 13, 14, 17, 18].map(i => commandHints[i].join("")));
  assert.equal(await search.getAttribute("aria-activedescendant"), "choice-zoom-in");
  await search.press("ArrowUp");
  assert.equal(await search.getAttribute("aria-activedescendant"), "choice-next-frame");
  await search.fill("missing");
  await search.press("Enter");
  await page.getByTestId("palette-empty").waitFor();
  await search.press("Escape");
  await palette.waitFor({ state: "hidden" });
  assert(await canvas().evaluate(el => el.matches(":focus")));
  await click("commands");
  assert.equal(await search.inputValue(), "");
  await click("palette-close");
  await page.locator('[data-testid="commands"]:focus').waitFor();
  await click("commands");
  await search.fill("split");
  await search.press("ArrowDown");
  assert.equal(await palette.getByRole("option", { selected: true }).textContent(), "Split down");
  await page.screenshot({ path: capture + "/palette.png" });
  await search.press("Enter");
  const focusedPane = side => page.getByLabel(side + " view", { exact: true }).evaluate(el => el.matches(":focus"));
  await page.getByLabel("Bottom view", { exact: true }).waitFor();
  await idle(0);
  assert(await focusedPane("Bottom"));
  await click("commands");
  await search.fill("100");
  await click("palette-zoom-100");
  await idle(0);
  const zoom = side => page.getByLabel("Zoom " + side + " view", { exact: true }).evaluate(el => el.selectedOptions[0].text);
  assert.equal(await zoom("bottom"), "100%");
  assert(await focusedPane("Bottom"));
  const fit = await zoom("top");
  assert.notEqual(fit, "100%");
  await page.getByRole("button", { name: "Activate top view" }).click();
  await idle(0);
  await click("commands");
  await search.fill("Zoom to 100%");
  await search.press("Enter");
  await idle(0);
  assert(await focusedPane("Top"));
  assert.equal(await zoom("top"), "100%");
  // Send to the actual focus owner. Locator.press would refocus the target.
  await page.keyboard.press("Shift+1");
  await idle(0);
  assert.equal(await zoom("top"), fit);
  assert.equal(await zoom("bottom"), "100%");
  await page.screenshot({ path: capture + "/palette-focus.png" });
  await page.getByRole("button", { name: "Close bottom view" }).click();
  await canvas().waitFor();
  await idle(0);
  log.push({ stage: "command-palette" });
}

async function checkViewMenu(canSplit, tab = page, engine = "chromium") {
  const ids = ["zoom-100", "zoom-fit", "zoom-selection", "zoom-in", "zoom-out", "previous-frame", "next-frame", "previous-page", "next-page", "theme-light", "theme-dark", "theme-auto", "toggle-ui", "view-rulers", "view-guides", "view-minimap", "view-pixel-grid", "split-right", "split-down"];
  const selected = await tab.locator("[data-selection]").first().getAttribute("data-selection");
  const enabled = (canSplit ? ids : ids.slice(0, -2)).filter(id => id !== "zoom-selection" || selected);
  await tab.getByTestId("view-menu").press("Enter");
  await tab.locator('[data-testid="zoom-100"]:focus').waitFor();
  const items = tab.getByRole("menuitem");
  assert.deepEqual(await items.allTextContents(),
    ["Zoom to 100%", "Zoom to fit", "Zoom to selection", "Zoom in", "Zoom out", "Zoom to previous frame", "Zoom to next frame", "Previous page", "Next page", "Toggle UI", "Split right", "Split down"]);
  for (const id of ids) assert.equal(await tab.getByTestId(id).isEnabled(), enabled.includes(id));
  const menu = tab.getByTestId("view-actions");
  await checkThemes(tab, engine, async (scheme, check) => {
    await check(menu, "backgroundColor", "panel");
    await check(menu, "borderTopColor", "border");
    for (const id of ids) {
      const item = tab.getByTestId(id);
      await check(item, "backgroundColor", id === enabled[0] ? "primary" : "panel");
      await check(item, "color", id === enabled[0] ? "on-primary" : enabled.includes(id) ? "surface" : "muted");
    }
    assert(await tab.getByTestId("zoom-100").evaluate(el => el.matches(":focus-visible")));
    await tab.keyboard.press("ArrowUp");
    const last = tab.getByTestId(enabled.at(-1));
    assert(await last.evaluate(el => el.matches(":focus-visible")));
    await check(last, "backgroundColor", "primary");
    await check(last, "color", "on-primary");
    await check(tab.getByTestId(enabled[0]), "backgroundColor", "panel");
    await menu.screenshot({ path: capture + "/" + engine + "-view-" + (canSplit ? "open" : "cap") + "-" + scheme + ".png" });
    await tab.keyboard.press("ArrowDown");
  });
  for (const key of ["ArrowDown", "ArrowUp"]) {
    const order = enabled.slice(1);
    if (key === "ArrowUp") order.reverse();
    for (const id of [...order, enabled[0]]) {
      await tab.keyboard.press(key);
      await tab.locator(`[data-testid="${id}"]:focus`).waitFor();
    }
  }
}

async function escapeView(tab) {
  await tab.keyboard.press("ArrowDown");
  await tab.locator('[data-testid="zoom-fit"]:focus').waitFor();
  await tab.keyboard.press("Escape");
  await tab.getByTestId("view-actions").waitFor({ state: "hidden" });
  await tab.locator('[data-testid="view-menu"]:focus').waitFor();
}

async function viewAction(name) {
  await click("view-menu");
  await page.getByRole("menuitem", { name, exact: true }).click();
  await page.getByTestId("view-actions").waitFor({ state: "hidden" });
}

async function splitFromView(direction) {
  await viewAction("Split " + direction);
}

async function splitViews(revision) {
  const button = name => page.getByRole("button", { name, exact: true });
  const left = page.getByLabel("Left view", { exact: true });
  const right = page.getByLabel("Right view", { exact: true });
  const x = page.getByRole("spinbutton").first();
  const layers = page.locator(".layers button");
  await layers.first().click();
  const original = await idle(revision);
  assert(await x.isDisabled());
  await splitFromView("right");
  await right.waitFor();
  const split = await idle(revision);
  assert.equal(split.selection, "");
  assert.equal(split.dirty, original.dirty);
  assert.equal(await button("Activate right view").getAttribute("aria-pressed"), "true");
  assert(await x.isDisabled());
  await layers.nth(1).click();
  const other = await idle(revision);
  assert(other.selection && other.selection !== original.selection);
  assert.equal(await x.inputValue(), "200");
  const divider = page.getByRole("separator", { name: "Resize views" });
  const rect = await divider.boundingBox();
  const before = await left.boundingBox();
  await page.mouse.move(rect.x + 2, rect.y + 100);
  await page.mouse.down();
  await page.mouse.move(rect.x + 82, rect.y + 100);
  await page.mouse.up();
  assert((await left.boundingBox()).width > before.width + 60);
  await divider.press("ArrowLeft");
  const ratio = await divider.getAttribute("aria-valuenow");
  await page.screenshot({ path: capture + "/split.png" });
  await x.fill("144");
  await button("Activate left view").click();
  assert.equal((await idle(revision + 1)).selection, original.selection);
  assert(await x.isDisabled());
  await click("home");
  await page.getByTestId("recent-files-home").waitFor();
  await page.getByTestId(/^tab-/).first().click();
  await left.waitFor();
  assert.equal(await divider.getAttribute("aria-valuenow"), ratio);
  await button("Activate right view").click();
  assert.equal((await idle(revision + 1)).selection, other.selection);
  assert.equal(await x.inputValue(), "144");
  await button("Activate left view").click();
  await idle(revision + 1);
  await click("undo");
  const undone = await idle(revision + 2);
  assert.equal(undone.dirty, original.dirty);
  await button("Close left view").click();
  await canvas().waitFor();
  assert.equal((await idle(revision + 2)).selection, other.selection);
  assert.equal(await x.inputValue(), "200");
  await canvas().press("Control+Shift+Backslash");
  await right.waitFor();
  assert.equal((await idle(revision + 2)).selection, "");
  // The geometry frame is 400 × 300, centered and fitted to each pane.
  async function point(surface, x, y) {
    const { width, height } = await surface.boundingBox();
    const scale = Math.min(1, (width - 64) / 400, (height - 80) / 300);
    await surface.click({ position: {
      x: width / 2 + (x - 200) * scale, y: height / 2 + (y - 150) * scale,
    } });
  }
  await point(left, 50, 50);
  assert.equal((await idle(revision + 2)).selection, "", "open frame background clears selection");
  assert.equal(await button("Activate left view").getAttribute("aria-pressed"), "true");
  await point(right, 225, 150);
  assert.equal((await idle(revision + 2)).selection, other.selection);
  assert.equal(await x.inputValue(), "200");
  await x.fill("144");
  await point(left, 225, 150);
  const clicked = await idle(revision + 3);
  assert.equal(clicked.selection, other.selection);
  assert.equal(clicked.dirty, "true");
  assert.equal(await x.inputValue(), "144");
  assert.equal(await button("Activate left view").getAttribute("aria-pressed"), "true");
  await page.screenshot({ path: capture + "/split-click.png" });
  await right.click({ position: { x: 8, y: 8 } });
  assert.equal((await idle(revision + 3)).selection, "");
  await click("undo");
  assert.equal((await idle(revision + 4)).dirty, original.dirty);
  await button("Close right view").click();
  await canvas().waitFor();
  assert.equal((await idle(revision + 4)).selection, other.selection);
  assert.equal(await x.inputValue(), "200");
  assert(await divider.isHidden());
  log.push({ stage: "split-right", ratio });
}

async function splitDown(revision) {
  const button = name => page.getByRole("button", { name, exact: true });
  const top = page.getByLabel("Top view", { exact: true });
  const bottom = page.getByLabel("Bottom view", { exact: true });
  const divider = page.getByRole("separator", { name: "Resize views" });
  const x = page.getByRole("spinbutton").first();
  const original = await idle(revision);
  assert.equal(await x.inputValue(), "200");
  await checkViewMenu(true);
  await page.keyboard.press("ArrowUp");
  assert(await page.getByTestId("split-down").evaluate(el => el === document.activeElement));
  await page.keyboard.press("Enter");
  await bottom.waitFor();
  assert.equal((await idle(revision)).selection, "");
  assert.equal(await button("Activate bottom view").getAttribute("aria-pressed"), "true");
  assert.equal(await divider.getAttribute("aria-orientation"), "horizontal");
  const first = await top.boundingBox();
  const second = await bottom.boundingBox();
  assert(first.height > 100 && second.height > 100 && first.y + first.height < second.y);
  assert.equal(first.width, second.width);
  const bar = await divider.boundingBox();
  await page.mouse.move(bar.x + 80, bar.y + 3);
  await page.mouse.down();
  await page.mouse.move(bar.x + 80, bar.y + 83);
  await page.mouse.up();
  assert((await top.boundingBox()).height > first.height + 60);
  const resized = Number(await divider.getAttribute("aria-valuenow"));
  await divider.press("ArrowUp");
  assert.equal(Number(await divider.getAttribute("aria-valuenow")), resized - 5);
  await click("home");
  await page.getByTestId("recent-files-home").waitFor();
  await page.getByTestId(/^tab-/).first().click();
  await bottom.waitFor();
  assert.equal(Number(await divider.getAttribute("aria-valuenow")), resized - 5);
  await button("Activate top view").click();
  assert.equal((await idle(revision)).selection, original.selection);
  await x.fill("144");
  const box = await bottom.boundingBox();
  await bottom.click({ position: { x: box.width / 2 - 60, y: box.height / 2 } });
  const changed = await idle(revision + 1);
  assert.equal(changed.selection, "", "lower pane frame background clears selection");
  assert.equal(await button("Activate bottom view").getAttribute("aria-pressed"), "true");
  await page.screenshot({ path: capture + "/down.png" });
  await click("undo");
  assert.equal((await idle(revision + 2)).dirty, original.dirty);
  await button("Close bottom view").click();
  await canvas().waitFor();
  assert.equal((await idle(revision + 2)).selection, original.selection);
  assert.equal(await x.inputValue(), "200");
  log.push({ stage: "split-down", resized });
}

async function nestedViews(revision) {
  const button = name => page.getByRole("button", { name, exact: true });
  const divider = name => page.getByRole("separator", { name, exact: true });
  const original = await idle(revision);
  await splitFromView("right");
  await button("Activate right view").waitFor();
  await splitFromView("down");
  await button("Activate right bottom view").waitFor();
  const right = divider("Resize right views");
  await right.press("ArrowDown");
  await button("Activate left view").click();
  assert.equal((await idle(revision)).selection, original.selection);
  await splitFromView("down");
  await button("Activate left bottom view").waitFor();
  assert.equal((await idle(revision)).selection, "");
  await click("commands");
  const search = page.getByTestId("command-search");
  await search.fill("split");
  for (const side of ["right", "down"]) assert(await page.getByTestId("palette-split-" + side).isDisabled());
  await search.press("ArrowDown");
  await search.press("Enter");
  assert(await search.isVisible());
  await search.press("Escape");
  await checkViewMenu(false);
  log.push({ stage: "view-theme" });
  await page.screenshot({ path: capture + "/view-at-cap.png" });
  await escapeView(page);
  await page.getByLabel("Left bottom view", { exact: true }).press("Control+Shift+Backslash");
  assert.equal(await page.locator("main").getByRole("separator").count(), 3);
  assert.equal(await divider("Resize left views").getAttribute("aria-valuenow"), "50");
  await click("home");
  await page.getByTestId("recent-files-home").waitFor();
  await page.getByTestId(/^tab-/).first().click();
  assert.equal(await right.getAttribute("aria-valuenow"), "55");
  await page.screenshot({ path: capture + "/nested.png" });
  await button("Close left bottom view").click();
  await button("Activate left view").waitFor();
  await checkViewMenu(true);
  await escapeView(page);
  assert.equal(await right.getAttribute("aria-valuenow"), "55");
  await button("Activate right bottom view").click();
  await idle(revision);
  await button("Close right top view").click();
  assert.equal(await button("Activate right view").getAttribute("aria-pressed"), "true");
  await button("Close right view").click();
  await canvas().waitFor();
  assert.equal((await idle(revision)).dirty, original.dirty);
  log.push({ stage: "nested-views" });
}

async function resizeDuringOpen(revision, geometry) {
  await splitFromView("right");
  const divider = page.getByRole("separator", { name: "Resize views" });
  await divider.waitFor();
  await click("insert");
  const edited = await idle(revision + 1);
  assert.equal(edited.dirty, "true");

  // Hold this one read until the pointer is down, regardless of file size or host speed.
  await page.locator('input[type="file"]').evaluate(input => {
    input.addEventListener("change", () => {
      const file = input.files[0];
      const read = file.arrayBuffer.bind(file);
      file.arrayBuffer = async () => {
        await new Promise(resolve => window.addEventListener("resume-read", resolve, { once: true }));
        return read();
      };
    }, { capture: true, once: true });
  });
  await open(geometry);
  await page.locator('[data-page][aria-busy="true"]').waitFor();
  const bar = await divider.boundingBox();
  await page.mouse.move(bar.x + 3, bar.y + 80);
  await page.mouse.down();
  await page.mouse.move(bar.x + 60, bar.y + 80);
  await page.evaluate(() => window.dispatchEvent(new Event("resume-read")));
  await idle(0);
  await page.mouse.up();

  await click("home");
  await page.getByTestId("recent-files-home").waitFor();
  await page.getByTestId(/^tab-/).first().click();
  const restored = await idle(revision + 1);
  assert.equal(restored.selection, edited.selection);
  assert.equal(restored.dirty, "true");
  assert.equal(await divider.getAttribute("aria-valuenow"), "50");
  await page.screenshot({ path: capture + "/restored-split.png" });
  await click("undo");
  assert.equal((await idle(revision + 2)).dirty, "false");
  await page.getByRole("button", { name: "Close right view" }).click();
  await canvas().waitFor();
  await page.getByTestId(/^tab-/).last().click();
  await idle(0);
  await click("close");
  await idle(revision + 2);
  log.push({ stage: "resize-during-open" });
}

async function paneZoom(revision) {
  const button = name => page.getByRole("button", { name, exact: true });
  const menu = name => page.getByRole("combobox", { name, exact: true });
  const single = menu("Canvas zoom");
  const left = menu("Zoom left view");
  const right = menu("Zoom right view");
  const label = control => control.evaluate(el => el.selectedOptions[0].text);
  const choose = async (control, value) => {
    await control.selectOption(value);
    await idle(revision);
  };
  const original = await idle(revision);
  await viewAction("Zoom to 100%");
  await idle(revision);
  assert.equal(await label(single), "100%");
  await splitFromView("right");
  await right.waitFor();
  assert.equal(await label(left), "100%");
  assert.equal(await label(right), "100%");
  const surface = page.getByLabel("Left view", { exact: true });
  await button("Activate left view").click();
  await idle(revision);
  await surface.press("Control+=");
  await idle(revision);
  assert.equal(await label(left), "125%");
  assert.equal(await label(right), "100%");
  await surface.press("Control+-");
  await idle(revision);
  assert.equal(await label(left), "94%");
  await choose(left, "2");
  await choose(right, "0.5");
  assert.equal(await button("Activate right view").getAttribute("aria-pressed"), "true");
  assert.equal(await label(left), "200%");
  assert.equal(await label(right), "50%");

  await choose(right, "fit");
  const fitted = await label(right);
  await choose(right, "0.5");
  for (const [name, expected] of [["Zoom to 100%", "100%"], ["Zoom in", "125%"],
                                  ["Zoom out", "94%"], ["Zoom to fit", fitted]]) {
    await viewAction(name);
    await idle(revision);
    assert.equal(await label(left), "200%");
    assert.equal(await label(right), expected);
  }
  await choose(right, "0.5");
  // The same point 140 CSS pixels right of center hits blue at 200% and empty space at 50%.
  const pixel = canvas => canvas.evaluate(c => [...c.getContext("2d").getImageData(
    c.width / 2 + 140 * devicePixelRatio, c.height / 2, 1, 1).data]);
  assert.deepEqual(await pixel(surface), [0, 0, 255, 255]);
  assert.equal((await pixel(page.getByLabel("Right view", { exact: true })))[3], 0);
  const box = await surface.boundingBox();
  await surface.click({ position: { x: box.width / 2 + 140, y: box.height / 2 } });
  assert.equal((await idle(revision)).selection, original.children.split(",")[1]);
  await page.screenshot({ path: capture + "/pane-zoom.png" });
  await splitFromView("down");
  const bottom = menu("Zoom left bottom view");
  assert.equal(await label(bottom), "200%");
  await choose(bottom, "1");
  assert.equal(await label(menu("Zoom left top view")), "200%");
  await button("Close left top view").click();
  assert.equal(await label(left), "100%");
  await button("Close left view").click();
  assert.equal(await label(single), "50%");
  await click("home");
  await page.getByTestId("recent-files-home").waitFor();
  await page.getByTestId(/^tab-/).first().click();
  assert.equal(await label(single), "50%");
  await choose(single, "fit");
  assert.equal(await label(single), "100%");
  const restored = await idle(revision);
  for (const key of ["dirty", "undo", "redo"]) assert.equal(restored[key], original[key]);
  log.push({ stage: "pane-zoom" });
}

async function distantFit(revision) {
  await splitFromView("right");
  const zoom = page.getByRole("combobox", { name: "Zoom right view" });
  await zoom.selectOption("1");
  await idle(revision);
  await page.locator(".layers button").last().click();
  await idle(revision);
  const x = page.getByRole("spinbutton").first();
  await x.fill("1000");
  await x.press("Enter");
  const moved = await idle(revision + 1);
  await zoom.selectOption("fit");
  assert.deepEqual(await idle(revision + 1), moved);
  const right = page.getByLabel("Right view", { exact: true });
  // The frame spans 0–400 and its sibling spans 1000–1100.
  const box = await right.boundingBox();
  const scale = (box.width - 64) / 1100;
  const pixels = await right.evaluate((canvas, scale) => {
    const ctx = canvas.getContext("2d");
    return [200, 1050].map(x => [...ctx.getImageData((32 + x * scale) * devicePixelRatio,
      canvas.height / 2, 1, 1).data]);
  }, scale);
  assert.deepEqual(pixels, [[255, 0, 0, 255], [0, 0, 255, 255]]);
  await page.screenshot({ path: capture + "/distant-fit.png" });
  await page.getByRole("button", { name: "Activate left view" }).click();
  await idle(revision + 1);
  await right.click({ position: { x: 32 + 1050 * scale, y: box.height / 2 } });
  assert.equal((await idle(revision + 1)).selection, moved.selection);
  await click("undo");
  assert.equal((await idle(revision + 2)).dirty, "false");
  await page.getByRole("button", { name: "Close right view" }).click();
  await canvas().waitFor();
  log.push({ stage: "distant-fit" });
}

async function wideZoom() {
  await click("home");
  await click("home-new-design");
  await idle(0);
  await click("insert");
  await idle(1);
  await click("insert");
  await idle(2);
  const x = page.getByRole("spinbutton").first();
  await x.fill("40000");
  await x.press("Enter");
  await idle(3);
  await splitFromView("right");
  const right = page.getByLabel("Right view", { exact: true });
  await right.waitFor();
  const before = await idle(3);
  const zoom = page.getByRole("combobox", { name: "Zoom right view" });
  const label = () => zoom.evaluate(el => el.selectedOptions[0].text);
  assert.equal(await label(), "1%");
  const image = await right.evaluate(c => c.toDataURL());
  await click("commands");
  await page.getByTestId("command-search").fill("zoom out");
  await click("palette-zoom-out");
  await page.getByTestId("palette").waitFor({ state: "hidden" });
  assert(await right.evaluate(el => el.matches(":focus")), "Zoom out lost canvas focus below the zoom floor");
  await page.keyboard.press("Control+-");
  assert.deepEqual(await idle(3), before);
  assert.equal(await label(), "1%");
  assert.equal(await right.evaluate(c => c.toDataURL()), image);
  await page.keyboard.press("Control+=");
  await idle(3);
  assert.equal(await label(), "2%");
  await right.press("Control+-");
  await idle(3);
  assert.equal(await label(), "2%");
  await click("commands");
  const search = page.getByTestId("command-search");
  await search.fill("zoom ot");
  await search.press("Enter");
  await page.getByTestId("palette").waitFor({ state: "hidden" });
  assert(await right.evaluate(el => el.matches(":focus")), "Zoom out lost canvas focus at the floor");
  assert.equal(await label(), "2%");
  log.push({ stage: "wide-zoom" });
}

const paintOnly = process.argv[6] === "--paint";
if (paintOnly || process.argv[6] === "--viewport") {
  try {
    const wk = await webkit.launch();
    try {
      for (const [client, engine] of [[browser, "chromium"], [wk, "webkit"]]) {
        if (paintOnly) await paintOverlap(client, engine);
        else await viewportTests(client, engine);
        assert.deepEqual(errors, []);
        assert.deepEqual(external, []);
        console.log(paintOnly ? "Passed paint" : "Passed viewport", engine, client.version());
      }
      if (!paintOnly && process.env.PENCIL_LARGE_FIG !== "1") console.log("Skipped Material 3 and Nuxt UI (PENCIL_LARGE_FIG=1)");
    } finally {
      await wk.close();
    }
  } finally {
    await browser.close();
    server.close();
  }
} else try {
  await context.tracing.start({ screenshots: true, snapshots: true });
  await webkitTour();
  await start();
  await page.setViewportSize({ width: 1280, height: 900 });
  const welcome = page.getByTestId("welcome");
  await welcome.waitFor();
  assert.ok(await page.getByTestId("welcome-skip").evaluate(el => el === document.activeElement));
  await welcomeTheme(page, "chromium", "start");
  await page.screenshot({ path: capture + "/welcome.png" });
  await click("welcome-skip");
  await welcome.waitFor({ state: "hidden" });
  await reloadApp(page);
  await page.getByTestId("home-new-design").waitFor();
  assert.equal(await welcome.isVisible(), false);
  await toolbarTheme(page, "chromium", "home");
  await fileSearchTheme(page, "chromium");
  log.push({ stage: "file-search-theme" });
  const historyTab = await context.newPage();
  await historyTab.goto(origin);
  await historyTab.getByTestId("home-new-design").click();
  await historyTab.getByTestId("insert").click();
  await historyTab.locator('[data-revision="1"][aria-busy="false"]').waitFor();
  await viewKeys(historyTab, "chromium");
  log.push({ stage: "view-keys" });
  await historyKeys(historyTab, "chromium");
  log.push({ stage: "history-keys" });
  await inspectorCommands(historyTab, "chromium");
  log.push({ stage: "inspector-commands" });
  await paletteFiles(historyTab, "chromium");
  log.push({ stage: "palette-files" });
  await paletteOpen(historyTab, "chromium");
  log.push({ stage: "palette-open" });
  await paletteAdjacent(historyTab, "chromium");
  log.push({ stage: "palette-adjacent" });
  await historyTab.close();
  await homeFocus(browser, "chromium");
  log.push({ stage: "home-focus" });
  await paletteSettings(browser, "chromium");
  log.push({ stage: "palette-settings" });
  await paletteClose(chromium, "chromium");
  log.push({ stage: "palette-save-copy" });
  log.push({ stage: "palette-close-tab" });
  await page.evaluate(() => localStorage.removeItem("pencil.welcome.v1"));
  await reloadApp(page);
  await welcome.waitFor();
  await page.keyboard.press("Escape");
  await welcome.waitFor({ state: "hidden" });
  await page.waitForFunction(() => localStorage.getItem("pencil.welcome.v1") === "done");
  await page.evaluate(() => localStorage.removeItem("pencil.welcome.v1"));
  await reloadApp(page);
  await page.route("**/engine/worker.js", route => route.abort(), { times: 1 });
  await click("welcome-tour");
  await page.getByTestId("welcome-error").waitFor();
  await welcomeTheme(page, "chromium", "retry");
  log.push({ stage: "welcome-theme" });
  assert.equal(await page.evaluate(() => localStorage.getItem("pencil.welcome.v1")), null);
  await click("welcome-tour");
  await welcome.waitFor({ state: "hidden" });
  await page.getByTestId("tour-next").waitFor();
  await page.waitForFunction(() => localStorage.getItem("pencil.welcome.v1") === "done");
  await page.evaluate(() => localStorage.removeItem("pencil.welcome.v1"));
  await page.goto(origin + "/demo/");
  await checkDemoWelcome(page, "chromium");
  log.push({ stage: "first-run" });
  await page.getByTestId("tour-next").waitFor();
  assert.equal((await idle(0)).nodes, "603");
  assert.match(await page.getByTestId("document").innerText(), /Demo.fig.*1 · Hello/);
  assert.equal(await page.getByTestId("save").count(), 0);
  await toolbarTheme(page, "chromium", "tour");
  await page.screenshot({ path: capture + "/demo.png" });
  for (const width of [901, 900, 640, 800]) {
    await page.setViewportSize({ width, height: 900 });
    const size = await canvas().boundingBox();
    assert.equal(size.width, width, `Tour canvas at ${width}px`);
    // ResizeObserver must also update the paint buffer at device scale 1.
    await page.waitForFunction(width => {
      const canvas = document.querySelector("[data-page]").shadowRoot.querySelector("canvas");
      return canvas.width === width;
    }, width);
    if (width === 900) await page.screenshot({ path: capture + "/demo-900.png" });
  }
  for (const title of ["Slots", "Controls", "Modes", "Shaders", "Code", "Lint", "Yours", "Hello"]) {
    await click("tour-next");
    await idle(0);
    assert.ok((await page.getByTestId("document").innerText()).includes(title), title);
    assert.ok(await canvas().evaluate(c => c.getContext("2d").getImageData(0,0,c.width,c.height)
      .data.some((value, i) => i % 4 === 3 && value > 0)));
  }
  await click("tour-prev");
  await idle(0);
  assert.match(await page.getByTestId("document").innerText(), /8 · Yours/);
  await click("close");
  await click("home-new-design");
  await idle(0);
  await click("insert");
  await idle(1);
  await paletteAfterClicks();
  await shortPalette();
  await click("home");
  await click("home-tour");
  await idle(0);
  assert.equal((await canvas().boundingBox()).width, 800);
  await click("close");
  assert.equal((await idle(1)).dirty, "true");
  assert.equal((await canvas().boundingBox()).width, 800 - 144 - 240);
  assert.equal(await page.locator("aside:visible").count(), 2);
  await click("undo");
  await idle(2);
  assert(await page.getByTestId("undo").isDisabled());
  await paletteShortcut("Control+k");
  await paletteHistory();
  await page.close();
  log.push({ stage: "offline-tour" });
  await start();
  const native = process.argv[6];
  if (native) {
    await open(native + "/copy.fig");
    const copy = await idle(0);
    assert.equal(copy.children, "1:3461,4242:1");
    assert.equal(copy.nodes, "2370");
    assert.deepEqual(await bounds(), [48, 12, 80, 60]);
    console.log("Native copy reopened in Chromium", copy.children);
    await page.close();
    await start();
  }
  await open(fixture);
  const initial = await idle(0);
  assert.equal(initial.page, "0:1");
  assert.equal(initial.children, "1:3461");
  assert.equal(initial.nodes, "2369");
  assert.equal(initial.dirty, "false");
  assert.equal(initial.undo + initial.redo, "");
  await page.getByText("Page 1", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Preview Thumbnail" }).waitFor();
  const painted = await canvas().evaluate((c) => {
    const image = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
    let dark = 0;
    for (let i = 0; i < image.length; i += 4) if (image[i] < 80 && image[i + 3] === 255) dark++;
    return dark;
  });
  assert(painted > 10000, "empty frame");
  if (native) {
    const png = await readFile(native + "/edit-frame.png");
    const differences = await canvas().evaluate(async (c, base64) => {
      const frame = new Image();
      frame.src = "data:image/png;base64," + base64;
      await frame.decode();
      const { width, height } = frame;
      const ref = document.createElement("canvas");
      ref.width = width;
      ref.height = height;
      const ctx = ref.getContext("2d");
      ctx.drawImage(frame, 0, 0);
      const actual = ctx.getImageData(0, 0, width, height).data;
      const web = c.getContext("2d").getImageData(
        Math.round((c.width - width) / 2), Math.round((c.height - height) / 2), width, height,
      ).data;
      let changed = 0;
      for (let i = 0; i < web.length; i += 4)
        if (web[i] !== actual[i] || web[i+1] !== actual[i+1] ||
            web[i+2] !== actual[i+2] || web[i+3] !== actual[i+3]) changed++;
      return { width, height, changed };
    }, png.toString("base64"));
    console.log("WebKit vs Chromium frame", differences);
    assert.deepEqual(differences, { width: 1270, height: 760, changed: 0 });
  }
  log.push({ stage: "open", ...initial, painted });
  await page.screenshot({ path: capture + "/open.png" });
  await paletteTheme(page, "chromium");
  log.push({ stage: "palette-theme" });
  await keyboardHelp();
  assert.deepEqual(await idle(0), initial);
  await commandPalette();
  assert.deepEqual(await idle(0), initial);
  await splitFromView("right");
  await page.getByLabel("Right view", { exact: true }).waitFor();
  assert.deepEqual(await idle(0), initial);
  for (const side of ["Left", "Right"]) {
    const surface = page.getByLabel(side + " view", { exact: true });
    assert(await surface.evaluate(c => c.width > 300 && c.getContext("2d")
      .getImageData(0, 0, c.width, c.height).data.some((v, i) => i % 4 === 3 && v > 0)), side);
  }
  await page.screenshot({ path: capture + "/split-fig.png" });
  const zoomLabel = side => page.getByLabel("Zoom " + side + " view", { exact: true }).evaluate(el => el.selectedOptions[0].text);
  const fit = await zoomLabel("right");
  assert.notEqual(fit, "100%");
  await viewAction("Zoom to 100%");
  await idle(0);
  assert.equal(await zoomLabel("right"), "100%");
  assert.equal(await zoomLabel("left"), fit);
  await click("view-menu");
  await page.getByRole("menuitem", { name: "Split right" }).waitFor();
  await page.screenshot({ path: capture + "/view-menu.png" });
  await page.keyboard.press("Escape");
  await page.getByTestId("view-actions").waitFor({ state: "hidden" });
  await page.locator('[data-testid="view-menu"]:focus').waitFor();
  await viewAction("Zoom to fit");
  assert.deepEqual(await idle(0), initial);
  assert.equal(await zoomLabel("right"), fit);
  await page.getByRole("button", { name: "Close right view" }).click();
  await canvas().waitFor();
  assert.deepEqual(await idle(0), initial);
  await open({ name: "unsupported.txt", mimeType: "text/plain", buffer: Buffer.from("untouched") });
  await page.getByText(/Unsupported file/).waitFor();
  assert.deepEqual(await idle(0), initial);
  await open({
    name: "broken.fig",
    mimeType: "application/octet-stream",
    buffer: Buffer.from("bad"),
  });
  await page.getByText(/Could not open FIG/).waitFor();
  assert.deepEqual(await idle(0), initial);
  await open({
    name: "truncated.fig",
    mimeType: "application/octet-stream",
    buffer: (await readFile(fixture)).subarray(0, -10),
  });
  await page.getByText(/Incomplete FIG directory/).waitFor();
  assert.deepEqual(await idle(0), initial);
  const damaged = await readFile(fixture);
  damaged[damaged.length - 9] ^= 1;
  await open({ name: "partial.fig", mimeType: "application/octet-stream", buffer: damaged });
  await page.getByText(/Inconsistent FIG directory/).waitFor();
  assert.deepEqual(await idle(0), initial);
  await click("insert");
  const created = await check("insert", 1, 16, 20);
  assert.equal(created.undo, "Create rectangle");
  await drag(true);
  assert.equal((await check("cancel", 1, 16, 20)).undo, created.undo);
  await drag(false);
  assert.equal((await check("move", 2, 48, 12)).undo, "Move");
  await click("undo");
  const undone = await check("undo", 3, 16, 20);
  assert.equal(undone.undo, created.undo);
  assert.equal(undone.redo, "Move");
  await click("redo");
  await check("redo", 4, 48, 12);
  // Abort the actual next local write transaction after serialization.
  await abortNextCopy(page);
  await click("save");
  await page.getByText(/Write cancelled/).waitFor();
  await check("write-failed", 4, 48, 12);
  assert.equal(await page.getByRole("link", { name: "Download FIG" }).count(), 0);
  await click("save");
  await page.getByText("Copy saved · revision 4").waitFor();
  assert.equal((await check("saved", 4, 48, 12, false)).saved, "4");
  await page.screenshot({ path: capture + "/settled.png" });
  const download = page.waitForEvent("download");
  await page.getByRole("link", { name: "Download FIG" }).click();
  const copy = await download;
  assert.equal(copy.suggestedFilename(), "gold-preview copy.fig");
  await copy.saveAs(capture + "/copy.fig");
  await page.close();
  await start();
  await page.getByRole("link", { name: "Download FIG" }).waitFor();
  await open(capture + "/copy.fig");
  const reopened = await idle(0);
  assert.equal(reopened.children, "1:3461,4242:1");
  assert.equal(reopened.undo + reopened.redo, "");
  assert.deepEqual(await bounds(), [48, 12, 80, 60]);
  await page.getByRole("button", { name: "Port witness" }).click();
  await check("reopened", 0, 48, 12, false);
  await page.getByLabel("X", { exact: true }).fill("51");
  await page.getByLabel("X", { exact: true }).press("Enter");
  await check("numeric", 1, 51, 12);
  await click("undo");
  await check("numeric-undo", 2, 48, 12, false);
  await page.getByLabel("X", { exact: true }).fill("56");
  await click("save");
  await page.getByText("Copy saved · revision 3").waitFor();
  await check("save-on-blur", 3, 56, 12, false);
  assert.equal(await page.getByRole("combobox", { name: "Saved copies" }).getByRole("option").count(), 2);

  // Hold the transaction open while checking the inspector at the write boundary.
  await page.evaluate(() => {
    const add = IDBObjectStore.prototype.add;
    IDBObjectStore.prototype.add = function (...args) {
      IDBObjectStore.prototype.add = add;
      const request = add.apply(this, args);
      window.writing = true;
      const hold = () => {
        if (window.writing) this.get(0).onsuccess = hold;
      };
      hold();
      return request;
    };
  });
  await click("save");
  await page.waitForFunction(() => window.writing);
  const fields = page.getByRole("spinbutton");
  assert.deepEqual(await fields.evaluateAll((list) => list.map((i) => i.disabled)), [true, true]);
  await page.evaluate(() => { window.writing = false; });
  await check("write-locked", 3, 56, 12, false);
  assert.deepEqual(await fields.evaluateAll((list) => list.map((i) => i.disabled)), [false, false]);

  // Delay one worker reply so the Undo click definitely arrives during the blur move.
  await page.evaluate(() => {
    const send = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (message) {
      Worker.prototype.postMessage = send;
      window.resumeMove = () => send.call(this, message);
    };
  });
  await fields.first().fill("72");
  await click("undo");
  await page.evaluate(() => window.resumeMove());
  await check("undo-on-blur", 5, 56, 12, false);
  await click("redo");
  await check("redo-after-blur", 6, 72, 12);

  // Use actual keyboard focus. Locator.press would refocus a dropped field.
  await fields.first().fill("48");
  await page.keyboard.press("Tab");
  await idle(7);
  assert(await fields.last().evaluate((field) => field.matches(":focus")));
  await page.keyboard.type("27");
  await page.keyboard.press("Shift+Tab");
  await check("tab-between-fields", 8, 48, 27);
  for (let revision = 9; revision <= 13; revision++) {
    assert(await fields.first().evaluate((field) => field.matches(":focus")));
    await page.keyboard.press("ArrowUp");
    await idle(revision);
  }
  const dirty = await check("keyboard-increments", 13, 53, 27);

  // A second document must not replace the dirty first one.
  const geometry = capture + "/geometry.fig";
  await fields.first().focus();
  await page.keyboard.press("Control+z");
  assert.deepEqual(await idle(13), dirty);
  await toolbarTheme(page, "chromium", "editor");
  log.push({ stage: "toolbar-theme" });
  await fields.first().fill("53");
  await open(geometry);
  const loaded = await idle(0);
  assert.equal(loaded.dirty, "false");
  assert(await page.evaluate(() => !window.dispatchEvent(new Event("beforeunload", { cancelable: true }))));
  assert.equal(await page.getByTestId("undo").isDisabled(), true);
  assert.equal(await page.getByTestId("redo").isDisabled(), true);
  const tab = name => page.getByTestId(/^tab-/).filter({ hasText: name });
  await tab("copy.fig").click();
  assert.deepEqual(await idle(13), dirty);
  assert.equal(await page.getByTestId("undo").isEnabled(), true);
  await click("home");
  await page.getByTestId("recent-files-home").waitFor();
  for (const id of ["insert", "undo", "redo", "save", "close"])
    assert(await page.getByTestId(id).isDisabled(), id);
  await tab("copy.fig").focus();
  await page.keyboard.press("Enter");
  assert.deepEqual(await idle(13), dirty);
  await canvas().focus();
  await page.keyboard.press("Control+z");
  await idle(14);
  await page.keyboard.press("Control+Shift+z");
  const restored = await idle(15);
  assert.equal(restored.children, dirty.children);
  await click("close");
  await page.getByTestId("unsaved").waitFor();
  assert.equal(await page.getByTestId("closing-name").innerText(), "copy.fig");
  async function checkModalShortcuts() {
    for (const key of ["Control+k", "Meta+k"]) {
      await page.keyboard.press(key);
      assert(await page.getByTestId("palette").isHidden());
      assert(await page.getByTestId("close-cancel").evaluate(el => el === document.activeElement));
    }
  }
  await checkModalShortcuts();
  assert.deepEqual(await idle(15), restored);
  await unsavedTheme(page, "chromium");
  log.push({ stage: "unsaved-theme" });
  await page.screenshot({ path: capture + "/unsaved.png" });
  await page.keyboard.press("Escape");
  await page.getByTestId("unsaved").waitFor({ state: "hidden" });
  assert.deepEqual(await idle(15), restored);
  await click("close");
  await click("close-cancel");
  assert.deepEqual(await idle(15), restored);
  await click("close");
  await checkModalShortcuts();
  await click("close-discard");
  assert.deepEqual(await idle(0), loaded);
  assert.equal(await tab("copy.fig").count(), 0);
  assert(await page.evaluate(() => window.dispatchEvent(new Event("beforeunload", { cancelable: true }))));
  log.push({ stage: "tabs-home-history-close", ...loaded });
  const fills = await canvas().evaluate((c) => {
    const left = Math.round((c.width - 400) / 2);
    const top = Math.round((c.height - 300) / 2);
    const data = c.getContext("2d").getImageData(left, top, 500, 320).data;
    return [0, 1, 2].map((channel) => {
      let x0 = 500, y0 = 320, x1 = -1, y1 = -1;
      for (let i = 0; i < data.length; i += 4) {
        if (data[i + channel] < 250 || data[i + 3] < 250) continue;
        const x = (i / 4) % 500, y = Math.floor(i / 2000);
        x0 = Math.min(x0, x);
        y0 = Math.min(y0, y);
        x1 = Math.max(x1, x);
        y1 = Math.max(y1, y);
      }
      return [x0, y0, x1 - x0 + 1, y1 - y0 + 1];
    });
  });
  assert.deepEqual(fills, [[0, 0, 400, 300], [100, 20, 400, 40], [200, 100, 100, 100]]);
  log.push({ stage: "overflow-and-stroke", fills });
  await page.locator(".layers button").last().click();
  await idle(0);
  const x = fields.first();
  await x.waitFor();
  assert.equal(await x.inputValue(), "200");
  const undo = page.getByTestId("undo");
  assert(await undo.isDisabled());
  await x.fill("333");
  await x.fill("200");
  assert(await undo.isDisabled());
  await x.fill("333");
  await undo.click();
  const reverted = await idle(2);
  assert.equal(reverted.dirty, "false");
  assert.equal(await x.inputValue(), "200");
  assert(await undo.isDisabled());
  assert(await page.getByTestId("redo").isEnabled());
  log.push({ stage: "first-undo", ...reverted });

  await page.setViewportSize({ width: 1280, height: 900 });
  await splitViews(2);
  await splitDown(6);
  await nestedViews(8);
  await paneZoom(8);
  await resizeDuringOpen(8, geometry);
  await distantFit(10);
  const buffer = await readFile(geometry);
  async function visibleTab(name) {
    const current = page.getByTestId("document");
    await current.filter({ hasText: name }).waitFor();
    // No locator action here should scroll the target on the user's behalf.
    assert(await current.evaluate(label => {
      const button = label.closest("button");
      const strip = button.parentElement.parentElement.parentElement.getBoundingClientRect();
      const box = button.getBoundingClientRect();
      return box.left >= strip.left - 1 && box.right <= strip.right + 1;
    }), name);
  }
  for (let n = 1; n <= 5; n++) {
    const name = "Design system " + n + ".fig";
    await open({ name, mimeType: "application/octet-stream", buffer });
    await visibleTab(name);
  }
  await click("insert");
  await idle(1);
  await visibleTab("Unsaved");
  log.push({ stage: "overflowing-tabs" });
  await wideZoom();
  await page.close();
  await start();
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.getByTestId("recent-1").waitFor();
  // Keep an older window deliberately behind the shared order, like a suspended tab.
  const older = await context.newPage();
  older.setDefaultTimeout(10000);
  await older.addInitScript(() => window.addEventListener("storage", e => e.stopImmediatePropagation()));
  await older.goto(origin);
  await older.getByTestId("recent-1").waitFor();
  await click("home-new-design");
  const blank = await idle(0);
  assert.equal(blank.children, "");
  assert.equal(blank.dirty, "false");
  await click("insert");
  await idle(1);
  const coordinate = page.getByRole("spinbutton").first();
  await coordinate.fill("3000");
  await click("close");
  await abortNextCopy(page);
  await click("close-save");
  await page.getByText(/Write cancelled/).waitFor();
  assert.equal((await idle(2)).dirty, "true");
  assert.equal(await coordinate.inputValue(), "3000");
  await click("close");
  await checkModalShortcuts();
  await click("close-save");
  await page.getByTestId("recent-4").waitFor();
  assert.equal(await page.getByTestId("view-menu").count(), 0);
  assert.equal(await page.getByTestId("commands").count(), 0);
  await homeTheme(page, "chromium", "home", true);
  await page.screenshot({ path: capture + "/home.png" });
  const search = page.getByRole("searchbox", { name: "Search files…" });
  await search.fill("missing");
  await page.getByTestId("no-matches").waitFor();
  await click("tabbar-new");
  assert.ok(await search.evaluate(el => el === document.activeElement));
  assert.equal(await search.inputValue(), "");
  assert.ok(await page.getByTestId("save").isDisabled());
  assert.ok(await page.getByTestId("insert").isDisabled());
  await homeTheme(page, "chromium", "new", true);
  log.push({ stage: "home-theme" });
  await search.fill("  GoLD  ");
  await page.getByTestId("recent-1").waitFor();
  assert.equal(await page.getByTestId(/^recent-\d+$/).count(), 1);
  await page.screenshot({ path: capture + "/picker.png" });
  await click("tabbar-new");
  assert.equal(await search.inputValue(), "");
  const pickerTabs = page.getByTestId(/^tab-/);
  assert.equal(await pickerTabs.count(), 2);
  assert.equal(await page.getByTestId("view-menu").count(), 0);
  assert.equal(await page.getByTestId("commands").count(), 0);
  await toolbarTheme(page, "chromium", "picker");
  await pickerTabs.first().click();
  assert.equal(await search.inputValue(), "  GoLD  ");
  await open({ name: "broken.fig", mimeType: "application/octet-stream", buffer: Buffer.from("bad") });
  await page.locator("output.error").waitFor();
  assert.equal(await search.inputValue(), "  GoLD  ");
  await click("home-new-design");
  await idle(0);
  assert.equal(await pickerTabs.count(), 2);
  assert.match(await pickerTabs.first().innerText(), /Untitled/);
  await click("insert");
  await idle(1);
  await pickerTabs.last().click();
  await search.fill("untitled");
  await click("recent-4");
  await idle(0);
  assert.equal(await pickerTabs.count(), 3);
  await click("close");
  assert.equal(await search.inputValue(), "untitled");
  await click("close");
  assert.equal((await idle(1)).dirty, "true");
  await click("undo");
  await idle(2);
  await click("close");
  assert.equal(await search.inputValue(), "missing");
  await click("clear-search");
  assert.equal(await pickerTabs.count(), 0);
  log.push({ stage: "searchable-new-tab" });
  await older.getByTestId("recent-1").click();
  await older.locator('[data-revision="0"][aria-busy="false"]').waitFor();
  await older.getByTestId("home").click();
  await page.locator("#actions-2").click();
  await page.getByTestId("recent-menu-remove").click();
  await page.getByTestId("recent-2").waitFor({ state: "detached" });
  await older.locator("#actions-3").click();
  await older.getByTestId("recent-menu-remove").click();
  await page.getByTestId("recent-3").waitFor({ state: "detached" });
  await older.close();
  await reloadApp(page);
  await page.getByTestId("recent-4").waitFor();
  assert.deepEqual(await page.getByTestId(/^recent-\d+$/).evaluateAll(rows =>
    rows.map(row => row.getAttribute("data-testid"))), ["recent-1", "recent-4"]);
  log.push({ stage: "shared-recents" });
  await click("recent-4");
  await idle(0);
  const hit = await canvas().evaluate(c => {
    const data = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
    const i = data.findIndex((v, i) => i % 4 === 3 && v > 0);
    return i < 0 ? null : { x: Math.floor(i / 4) % c.width + 6, y: Math.floor(i / 4 / c.width) + 6 };
  });
  assert.ok(hit, "Reopened rectangle must be visible");
  await canvas().click({ position: hit });
  await idle(0);
  assert.equal(await coordinate.inputValue(), "3000");
  await page.screenshot({ path: capture + "/distant.png" });
  await click("insert");
  await idle(1);
  await click("home");
  await click("recent-4");
  assert.equal((await idle(1)).dirty, "true");
  assert.equal(await page.getByTestId(/^tab-/).count(), 1);
  await click("home");
  await page.locator("#actions-4").click();
  await click("recent-menu-remove");
  await page.getByTestId("recent-4").waitFor({ state: "detached" });
  await page.close();
  await start();
  await page.getByTestId("recent-1").waitFor();
  assert.equal(await page.getByTestId("recent-4").count(), 0);
  assert.equal(await page.getByRole("combobox", { name: "Saved copies" }).getByRole("option").count(), 4);
  log.push({ stage: "new-reopen-forget" });
  await click("home-new-design");
  await idle(0);
  for (let copy = 5; copy <= 14; copy++) {
    await click("save");
    await page.getByRole("option", { name: "Copy " + copy, exact: true }).waitFor({ state: "attached" });
    await idle(0);
  }
  await click("close");
  await page.getByTestId("recent-14").waitFor();
  assert.equal(await page.getByTestId(/^recent-\d+$/).count(), 10);
  assert.equal(await page.getByTestId("recent-1").count(), 0);
  assert.equal(await page.getByRole("combobox", { name: "Saved copies" }).getByRole("option").count(), 14);
  log.push({ stage: "recent-limit" });

  const custom = page.getByTestId("custom-limit");
  const rows = page.getByTestId(/^recent-\d+$/);
  const setting = async count => {
    await page.getByText(`Home and New tabs · Limit ${count}`).waitFor();
    assert.equal(await custom.inputValue(), String(count));
    for (const preset of [10, 25, 50, 100]) {
      const button = page.getByTestId("limit-" + preset);
      const selected = Number(count) === preset;
      assert.equal((await button.innerText()).includes("✓"), selected);
      assert.equal(await button.getAttribute("aria-pressed"), String(selected));
    }
  };
  await click("settings-open");
  await setting(10);
  await click("limit-25");
  await setting(25);
  await settingsTheme(page, "chromium", 25, "preset");
  await click("app-settings-done");
  await click("home-new-design");
  await idle(0);
  for (const copy of [15, 16]) {
    await click("save");
    await page.getByRole("option", { name: "Copy " + copy, exact: true }).waitFor({ state: "attached" });
    await idle(0);
  }
  await click("close");
  await page.getByTestId("recent-16").waitFor();
  assert.equal(await rows.count(), 12);
  const peer = await context.newPage();
  await peer.goto(origin);
  await peer.getByTestId("recent-5").waitFor();
  await click("settings-open");
  await click("reset-limit");
  await setting(10);
  await peer.getByTestId("recent-5").waitFor({ state: "detached" });
  await click("app-settings-done");
  await reloadApp(page);
  await page.getByTestId("recent-16").waitFor();
  assert.equal(await rows.count(), 10);
  await click("settings-open");
  await click("limit-25");
  await setting(25);
  await page.screenshot({ path: capture + "/settings.png" });
  await click("app-settings-done");
  await page.getByTestId("recent-5").waitFor();
  await peer.getByTestId("recent-5").waitFor();
  await peer.close();
  await reloadApp(page);
  await page.getByTestId("recent-5").waitFor();
  assert.equal(await rows.count(), 12);
  await click("settings-open");
  await setting(25);
  for (const value of ["", "0", "2.5", "1001"]) {
    await custom.fill(value);
    await click("apply-limit");
    await page.getByTestId("limit-error").waitFor();
    assert.equal(await page.evaluate(() => localStorage.getItem("pencil.recent.limit")), "25");
  }
  await click("app-settings-done");
  await page.getByTestId("limit-error").waitFor();
  assert.equal(await custom.inputValue(), "1001");
  await settingsTheme(page, "chromium", 25, "invalid");
  await custom.fill("37");
  await page.evaluate(() => {
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function(key, value) {
      if (key === "pencil.recent.limit") {
        Storage.prototype.setItem = write;
        throw new DOMException("Storage full", "QuotaExceededError");
      }
      return write.call(this, key, value);
    };
  });
  await click("app-settings-done");
  await page.getByText("Could not save this setting on this device.").waitFor();
  await settingsTheme(page, "chromium", 25, "storage");
  assert.equal(await custom.inputValue(), "37");
  assert.equal(await page.evaluate(() => localStorage.getItem("pencil.recent.limit")), "25");
  await click("app-settings-done");
  await page.getByTestId("settings").waitFor({ state: "hidden" });
  await reloadApp(page);
  await page.getByTestId("recent-5").waitFor();
  await click("settings-open");
  await setting(37);
  await settingsTheme(page, "chromium", 37, "custom");
  log.push({ stage: "settings-theme" });
  for (const value of ["1000", "1"]) {
    await custom.fill(value);
    await click("apply-limit");
    await setting(value);
  }
  await click("app-settings-done");
  await page.getByTestId("recent-15").waitFor({ state: "detached" });
  assert.equal(await rows.count(), 1);
  await page.locator("#actions-16").click();
  await click("recent-menu-remove");
  await page.getByTestId("recent-16").waitFor({ state: "detached" });
  await click("settings-open");
  await click("reset-limit");
  await setting(10);
  await click("app-settings-done");
  await reloadApp(page);
  await page.getByRole("option", { name: "Copy 16", exact: true }).waitFor({ state: "attached" });
  assert.equal(await rows.count(), 0);
  assert.equal(await page.getByRole("combobox", { name: "Saved copies" }).getByRole("option").count(), 16);
  log.push({ stage: "recent-settings" });
  assert.deepEqual(errors, []);
  assert.deepEqual(external, []);
  console.log("Passed", log.map((s) => s.stage).join(", "));
} finally {
  await writeFile(capture + "/interaction.json", JSON.stringify(log, null, 2));
  if (page && !page.isClosed()) {
    console.log(
      await page.locator("output").allTextContents(),
      await board().evaluateAll((els) => els.map((e) => ({ ...e.dataset }))),
    );
    await page.screenshot({ path: capture + "/last.png" });
  }
  await context.tracing.stop({ path: capture + "/trace.zip" });
  await browser.close();
  server.close();
}
