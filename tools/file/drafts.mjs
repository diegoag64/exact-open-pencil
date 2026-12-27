// Recovery drafts through tab close, reload and a browser restart.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve, extname, join } from "node:path";

const [source, dist, fixture, capture, mode] = process.argv.slice(2);
const playwright = await import(source + "/node_modules/@playwright/test/index.mjs");
const server = createServer(async (req, res) => {
  const path = new URL(req.url, "http://localhost").pathname;
  const file = resolve(dist, "." + (path === "/" ? "/index.html" : path));
  try {
    if (!file.startsWith(dist + "/")) throw Error("outside site");
    const bytes = await readFile(file);
    const mime = { ".html": "text/html", ".mjs": "text/javascript", ".js": "text/javascript",
      ".wasm": "application/wasm", ".ttf": "font/ttf", ".woff2": "font/woff2" }[extname(file)];
    res.writeHead(200, { "Content-Type": mime }).end(bytes);
  } catch {
    res.writeHead(404).end();
  }
});
server.listen(0, "127.0.0.1");
await once(server, "listening");
const origin = "http://127.0.0.1:" + server.address().port;

async function check(engine) {
  const profile = await mkdtemp(join(tmpdir(), "drafts-" + engine + "-"));
  let context, page;
  const errors = [];
  async function visit(prepare) {
    page = await context.newPage();
    page.setDefaultTimeout(15000);
    page.on("pageerror", error => errors.push(error.message));
    page.on("dialog", dialog => dialog.accept());
    await prepare?.(page);
    await page.goto(origin);
    await page.getByTestId("open").waitFor();
  }
  async function launch(prepare) {
    context = await playwright[engine].launchPersistentContext(profile, { viewport: { width: 1600, height: 960 } });
    await context.route("**/*", route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
    await context.addInitScript(() => localStorage.setItem("pencil.welcome.v1", "done"));
    await visit(prepare);
  }
  async function restart(prepare) {
    await context.close();
    await launch(prepare);
  }
  // Holds the recovery and Save requests until the check releases them, to order the two.
  const hold = tab => tab.addInitScript(() => {
    const post = Worker.prototype.postMessage, held = window.held = {};
    Worker.prototype.postMessage = function (message, ...rest) {
      const name = message?.recovered ? "recovery" : message?.op === "save" ? "save" : null;
      if (!name) return post.call(this, message, ...rest);
      held[name] = () => post.call(this, message, ...rest);
    };
  });
  async function release(name) {
    await page.waitForFunction(name => window.held[name], name);
    await page.evaluate(name => window.held[name](), name);
  }
  const board = () => page.locator("[data-page]");
  const tabs = () => page.getByTestId(/^tab-/);
  const x = () => page.getByRole("spinbutton", { name: "X", exact: true });
  const ready = (dirty) => page.locator(`[data-dirty="${dirty}"]:not([aria-busy="true"])`).waitFor();
  const drafts = () => page.evaluate(() => new Promise((done, fail) => {
    const request = indexedDB.open("pencil-drafts", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("records");
    request.onerror = () => fail(request.error);
    request.onsuccess = () => {
      const db = request.result, all = db.transaction("records").objectStore("records").getAllKeys();
      all.onsuccess = () => { db.close(); done(all.result.filter(key => JSON.parse(key)[0] === "draft").length); };
    };
  }));
  async function until(expected, label) {
    const deadline = Date.now() + 15000;
    let count;
    while ((count = await drafts()) !== expected) {
      assert(Date.now() < deadline, `${engine}: ${label}: expected ${expected} drafts, found ${count}`);
      await page.waitForTimeout(100);
    }
    console.log("PASS", engine, label);
  }
  async function move(value) {
    await x().fill(String(value));
    await x().press("Enter");
    await page.locator('[aria-busy="true"]').waitFor({ state: "detached" });
  }
  async function restored(name, value, count = 1) {
    await ready(true);
    assert.equal(await tabs().count(), count);
    assert.match(await tabs().filter({ hasText: name }).innerText(), name);
    await page.locator(".layers button").filter({ hasText: "Port witness" }).last().click();
    await page.locator('[data-page]:not([data-selection=""]):not([aria-busy="true"])').waitFor();
    assert.equal(await x().inputValue(), String(value), engine + ": restored X");
  }
  async function saveCopy() {
    await page.getByTestId("commands").click();
    await page.getByTestId("palette-save-copy").click();
    await ready(false);
  }
  async function discard() {
    await page.getByTestId("close").click();
    await page.getByTestId("close-discard").click();
  }

  try {
    await launch();
    const chooser = page.waitForEvent("filechooser");
    await page.getByTestId("open").click();
    await (await chooser).setFiles(fixture);
    await ready(false);
    assert.equal(await drafts(), 0, "opening alone writes no draft");

    await page.getByRole("button", { name: /rectangle/i }).first().click();
    await ready(true);
    await until(1, "an edit writes a draft");
    await move(107);
    await move(131);
    await page.waitForTimeout(2500);

    await restart();
    await restored(/gold-preview/, mode === "--negative-control" ? 999 : 131);
    console.log("PASS", engine, "a browser restart restores the latest edit as unsaved");
    await page.screenshot({ path: join(capture, engine + "-draft-restored.png") });

    await page.reload();
    await restored(/gold-preview/, 131);
    console.log("PASS", engine, "reload restores the draft once");

    const first = page;
    await visit();
    await page.waitForTimeout(1500);
    assert.equal(await tabs().count(), 0, "another window must not take a draft that is open");
    console.log("PASS", engine, "a second window leaves an open draft alone");
    await page.close();
    page = first;

    await restart(hold);
    await page.getByTestId("home-new-design").click();
    await ready(false);
    await page.getByRole("button", { name: /rectangle/i }).first().click();
    await ready(true);
    await page.getByTestId("commands").click();
    await page.getByTestId("palette-save-copy").click();
    await release("recovery");
    await page.waitForTimeout(2000);
    await release("save");
    await page.waitForTimeout(2500);
    await restored(/gold-preview/, 131, 2);
    await until(1, "a draft recovered during Save Copy stays unsaved");
    await restart();
    await restored(/gold-preview/, 131);

    // Neither leaves a dirty tab for beforeunload to flush, so nothing may wait for the debounce.
    await saveCopy();
    await page.reload();
    await page.waitForTimeout(1500);
    assert.equal(await tabs().count(), 0, engine + ": reload right after Save Copy");
    await until(0, "Save Copy removes the draft");
    await restart();
    await page.waitForTimeout(1500);
    assert.equal(await tabs().count(), 0);

    await page.getByTestId("home-new-design").click();
    await ready(false);
    await page.getByRole("button", { name: /rectangle/i }).first().click();
    await ready(true);
    await until(1, "an edit to undo writes a draft");
    await page.getByTestId("undo").click();
    await ready(false);
    await page.reload();
    await page.waitForTimeout(1500);
    assert.equal(await tabs().count(), 0, engine + ": reload right after Undo");
    await until(0, "Undo to clean removes the draft");
    await restart();

    // A new design has no source archive and uses the other FIG writer.
    await page.getByTestId("home-new-design").click();
    await ready(false);
    await page.getByRole("button", { name: /rectangle/i }).first().click();
    await ready(true);
    await until(1, "a new design writes a draft");
    const placed = await x().inputValue();
    await restart();
    await restored(/Untitled/, placed);
    console.log("PASS", engine, "a new design survives a restart");

    await discard();
    await until(0, "Discard removes the draft");
    assert.equal(await tabs().count(), 0, engine + ": Discard closes the restored tab");
    await restart();
    await page.waitForTimeout(1500);
    assert.equal(await tabs().count(), 0);
    console.log("PASS", engine, "a discarded draft stays discarded");
    assert.deepEqual(errors, []);
  } finally {
    await context?.close();
    await rm(profile, { recursive: true, force: true });
  }
}

try {
  for (const engine of mode === "--negative-control" ? ["chromium"] : ["chromium", "webkit"]) await check(engine);
} finally {
  server.close();
}
