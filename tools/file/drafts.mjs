// Recovery drafts through tab close, reload and a browser restart.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { once } from "node:events";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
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
  const profile = await mkdtemp(join(capture, "drafts-" + engine + "-"));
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
  async function crash() {
    const children = execFileSync("ps", ["-axww", "-o", "pid=,ppid=,command="], { encoding: "utf8" })
      .split("\n").map(line => line.trim().match(/^(\d+)\s+(\d+)\s+(.*)$/))
      .filter(row => row && Number(row[2]) === process.pid && row[3].includes("--user-data-dir=" + profile));
    assert.equal(children.length, 1, engine + ": expected one browser for the disposable profile");
    const closed = once(context, "close", { signal: AbortSignal.timeout(15000) });
    process.kill(-Number(children[0][1]), "SIGKILL");
    await closed;
    await launch();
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
  async function layerX() {
    await page.locator(".layers button").filter({ hasText: "Port witness" }).last().click();
    await page.locator('[data-page]:not([data-selection=""]):not([aria-busy="true"])').waitFor();
    return Number(await x().inputValue());
  }
  async function restored(name, value, count = 1) {
    await ready(true);
    assert.equal(await tabs().count(), count);
    assert.match(await tabs().filter({ hasText: name }).innerText(), name);
    assert.equal(await layerX(), Number(value), engine + ": restored X");
  }
  async function startSave(tab = page) {
    await tab.getByTestId("commands").click();
    await tab.getByTestId("palette-save-copy").click();
  }
  async function saveCopy() {
    await startSave();
    await ready(false);
  }
  async function discard() {
    await page.getByTestId("close").click();
    await page.getByTestId("close-discard").click();
  }
  async function openFile(file) {
    const chooser = page.waitForEvent("filechooser");
    await page.getByTestId("open").click();
    await (await chooser).setFiles(file);
    await ready(false);
  }
  async function editFixture(value) {
    await openFile(fixture);
    await page.getByRole("button", { name: /rectangle/i }).first().click();
    await ready(true);
    await move(value);
  }
  async function copies() {
    return page.evaluate(async () => {
      const db = await new Promise((resolve, reject) => {
        const request = indexedDB.open("pencil-local", 1);
        request.onupgradeneeded = () => request.result.createObjectStore("copies", { autoIncrement: true });
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const rows = await new Promise((resolve, reject) => {
        const request = db.transaction("copies").objectStore("copies").openCursor();
        const result = [];
        request.onsuccess = () => {
          const cursor = request.result;
          if (!cursor) return resolve(result);
          result.push([cursor.key, cursor.value]);
          cursor.continue();
        };
        request.onerror = () => reject(request.error);
      }).finally(() => db.close());
      return Promise.all(rows.map(async ([key, file]) => {
        return { key, name: file.name, bytes: Array.from(new Uint8Array(await file.arrayBuffer())) };
      }));
    });
  }
  async function reopenCopy({ name, bytes }) {
    const buffer = Buffer.from(bytes);
    assert.equal(buffer.subarray(0, 4).toString(), "PK\u0003\u0004", engine + ": saved FIG ZIP");
    await openFile({ name, mimeType: "application/octet-stream", buffer });
    const value = await layerX();
    await page.getByTestId("close").click();
    await readyForHome();
    return value;
  }
  const readyForHome = () => tabs().first().waitFor({ state: "detached" });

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

    // Drop a .fig file, edit, restore after restart, Save Copy, download and reopen.
    const fixtureBytes = Array.from(await readFile(fixture));
    await page.evaluate(bytes => {
      const dt = new DataTransfer();
      dt.items.add(new File([new Uint8Array(bytes)], "dropped.fig", { type: "application/octet-stream" }));
      window.dispatchEvent(new DragEvent("drop", { dataTransfer: dt, bubbles: true, cancelable: true }));
    }, fixtureBytes);
    await ready(false);
    await page.getByRole("button", { name: /rectangle/i }).first().click();
    await ready(true);
    await until(1, "a dropped file writes a draft");
    await move(149);
    await page.waitForTimeout(2000);
    await restart();
    await restored(/dropped/, 149);
    console.log("PASS", engine, "a dropped file draft survives a restart");

    // Out-of-space Save Copy keeps dirty state and draft; retry succeeds.
    await page.evaluate(() => {
      const original = IDBObjectStore.prototype.add;
      IDBObjectStore.prototype.add = function (...args) {
        IDBObjectStore.prototype.add = original;
        throw new DOMException("Quota exceeded", "QuotaExceededError");
      };
    });
    await page.getByTestId("commands").click();
    await page.getByTestId("palette-save-copy").click();
    await page.waitForTimeout(800);
    await ready(true);
    await until(1, "out-of-space Save Copy keeps the draft and dirty state");

    await saveCopy();
    await until(0, "retry Save Copy succeeds and removes the draft");
    await page.locator(".download-copy:not([hidden])").waitFor();
    await page.screenshot({ path: join(capture, engine + "-drop-saved.png") });
    const downloaded = await page.evaluate(async () => {
      const link = document.querySelector("[data-page]")?.shadowRoot?.querySelector(".download-copy");
      if (!link || link.hidden || !link.href) return null;
      const response = await fetch(link.href);
      return { name: link.download, bytes: Array.from(new Uint8Array(await response.arrayBuffer())) };
    });
    assert.ok(downloaded && downloaded.bytes.length > 8, engine + ": download link has FIG bytes");
    assert.equal(String.fromCharCode(...downloaded.bytes.slice(0, 4)), "PK\u0003\u0004", engine + ": downloaded copy is a FIG ZIP");
    const copyPath = join(profile, downloaded.name || "dropped-copy.fig");
    await writeFile(copyPath, Uint8Array.from(downloaded.bytes));
    await page.getByTestId("close").click();
    await page.waitForTimeout(500);
    const reopenChooser = page.waitForEvent("filechooser");
    await page.getByTestId("open").click();
    await (await reopenChooser).setFiles(copyPath);
    await ready(false);
    await page.locator(".layers button").filter({ hasText: "Port witness" }).last().click();
    await page.locator('[data-page]:not([data-selection=""]):not([aria-busy="true"])').waitFor();
    assert.equal(await x().inputValue(), "149", engine + ": reopened downloaded copy X");
    console.log("PASS", engine, "downloaded copy reopens with the edited layer");

    // Evicting a copy from IndexedDB prunes the stale recent card on click.
    await page.getByTestId("close").click();
    await page.waitForTimeout(500);
    const recentButton = page.locator('[id^="recent-open-"]').first();
    await recentButton.waitFor();
    await page.evaluate(() => new Promise((done, fail) => {
      const req = indexedDB.open("pencil-local", 1);
      req.onerror = () => fail(req.error);
      req.onsuccess = () => {
        const db = req.result;
        const tx = db.transaction("copies", "readwrite");
        tx.objectStore("copies").clear();
        tx.oncomplete = () => { db.close(); done(); };
        tx.onabort = () => { db.close(); fail(tx.error); };
      };
    }));
    await recentButton.click();
    await page.waitForFunction(() => document.querySelectorAll('[id^="recent-open-"]').length === 0);
    assert.equal(await tabs().count(), 0, engine + ": evicted recent copy opens no tab");
    assert.equal(await page.evaluate(() => localStorage.getItem("pencil.recent")), "[]", engine + ": evicted recent copy removed from localStorage");
    console.log("PASS", engine, "evicted recent copy is pruned on reopen");

    await page.evaluate(() => {
      const timeout = window.setTimeout, add = IDBObjectStore.prototype.add;
      // Stop the background debounce from masking a missing pre-save draft flush.
      window.setTimeout = (fn, ms, ...args) => timeout(fn, ms === 1000 ? 60000 : ms, ...args);
      IDBObjectStore.prototype.add = function (...args) {
        const request = add.apply(this, args);
        if (this.transaction.db.name === "pencil-local" && this.name === "copies") {
          const keepOpen = () => { this.count().onsuccess = keepOpen; };
          request.addEventListener("success", () => {
            keepOpen();
            window.copyPublicationHeld = true;
          }, { once: true });
        }
        return request;
      };
    });
    await editFixture(171);
    await startSave();
    await page.waitForFunction(() => window.copyPublicationHeld);
    assert.equal(await drafts(), 1, engine + ": draft committed while the copy is still uncommitted");
    await crash();
    assert.deepEqual(await copies(), [], engine + ": no copy published before interruption");
    await restored(/gold-preview/, 171);
    await page.screenshot({ path: join(capture, engine + "-before-publication-restored.png") });
    await discard();
    await readyForHome();
    await until(0, "pre-publication interruption restores the dirty edit and no copy");

    await page.evaluate(() => {
      const post = Worker.prototype.postMessage;
      Worker.prototype.postMessage = function (message, ...rest) {
        if (message?.op === "ack" && message.written) {
          window.copyAckHeld = true;
          return;
        }
        return post.call(this, message, ...rest);
      };
    });
    await editFixture(172);
    await startSave();
    await page.waitForFunction(() => window.copyAckHeld);
    await crash();
    await restored(/gold-preview/, 172);
    await page.screenshot({ path: join(capture, engine + "-before-ack-restored.png") });
    const committed = await copies();
    assert.equal(committed.length, 1, engine + ": one complete copy after interruption");
    await discard();
    await readyForHome();
    await until(0, "post-publication interruption restores the dirty edit");
    assert.equal(await reopenCopy(committed[0]), 172, engine + ": reopened committed copy X");
    console.log("PASS", engine, "copy committed before interruption reopens with the edited geometry");

    await page.evaluate(() => {
      const put = IDBObjectStore.prototype.put;
      let writes = 0;
      IDBObjectStore.prototype.put = function (...args) {
        const request = put.apply(this, args);
        if (this.transaction.db.name !== "pencil-drafts" || JSON.parse(args[1])[0] !== "draft") return request;
        if (++writes === 1) {
          let released = false;
          const keepOpen = () => { if (!released) this.count().onsuccess = keepOpen; };
          request.addEventListener("success", () => {
            keepOpen();
            window.releaseFirstDraft = () => { released = true; };
          }, { once: true });
        } else this.transaction.addEventListener("complete", () => { window.latestDraftCommitted = true; }, { once: true });
        return request;
      };
    });
    await editFixture(173);
    await page.waitForFunction(() => window.releaseFirstDraft);
    await move(174);
    await ready(true);
    await page.evaluate(() => window.releaseFirstDraft());
    await page.waitForFunction(() => window.latestDraftCommitted);
    await ready(true);
    await restart();
    await restored(/gold-preview/, 174);
    await discard();
    await readyForHome();
    await until(0, "second edit during a held draft write stays dirty and restores the latest geometry");

    const holdCopy = tab => tab.evaluate(() => {
      const post = Worker.prototype.postMessage;
      Worker.prototype.postMessage = function (message, ...rest) {
        if (message?.op === "save") window.releaseCopy = () => post.call(this, message, ...rest);
        else return post.call(this, message, ...rest);
      };
    });
    const left = page;
    await editFixture(175);
    await holdCopy(left);
    await visit();
    const right = page;
    await editFixture(176);
    await holdCopy(right);
    await Promise.all([left, right].map(startSave));
    await Promise.all([left, right].map(tab => tab.waitForFunction(() => window.releaseCopy)));
    await Promise.all([left, right].map(tab => tab.evaluate(() => window.releaseCopy())));
    await ready(false);
    await left.locator('[data-dirty="false"]:not([aria-busy="true"])').waitFor();
    const saved = (await copies()).filter(copy => copy.key !== committed[0].key);
    assert.equal(saved.length, 2, engine + ": both simultaneous saves published");
    assert.notEqual(saved[0].key, saved[1].key);
    assert.equal(saved[0].name, saved[1].name);
    await right.close();
    page = left;
    await page.getByTestId("close").click();
    await readyForHome();
    const positions = [];
    for (const copy of saved) positions.push(await reopenCopy(copy));
    assert.deepEqual(positions.sort(), [175, 176], engine + ": each same-name copy keeps its own edit");
    console.log("PASS", engine, "concurrent same-name copies reopen under distinct keys without overwriting");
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
