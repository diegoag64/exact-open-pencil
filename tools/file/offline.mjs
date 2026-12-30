import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtemp, readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join, resolve } from "node:path";

const [source, work, fixture] = process.argv.slice(2);
const playwright = await import(source + "/node_modules/@playwright/test/index.mjs");
const { expect } = playwright;
const first = join(work, "first");
const second = join(work, "second");
let site, unavailable, engineSite;
let heldEngine;
const server = createServer(async (req, res) => {
  if (unavailable) return req.socket.destroy();
  const path = new URL(req.url, "http://localhost").pathname;
  if (path === "/observer") return res.writeHead(200, { "Content-Type": "text/html" }).end("<title>Observer</title>");
  if (path === "/engine/worker.js" && heldEngine) {
    heldEngine.started = true;
    await heldEngine.release.promise;
  }
  const root = path === "/engine/worker.js" ? engineSite : site;
  const file = resolve(root, "." + path + (path.endsWith("/") ? "index.html" : ""));
  if (!file.startsWith(root + "/")) return res.writeHead(404).end();
  try {
    const bytes = await readFile(file);
    const mime = {
      ".html": "text/html", ".mjs": "text/javascript", ".js": "text/javascript",
      ".wasm": "application/wasm", ".ttf": "font/ttf", ".woff2": "font/woff2",
    }[extname(file)];
    res.writeHead(200, { "Content-Type": mime ?? "application/octet-stream", "Cache-Control": "no-store" }).end(bytes);
  } catch {
    res.writeHead(404).end();
  }
});
server.listen(0, "127.0.0.1");
await once(server, "listening");
const origin = "http://127.0.0.1:" + server.address().port;

async function startUpdate(page) {
  await page.evaluate(async () => {
    const registration = await navigator.serviceWorker.getRegistration();
    // A fast failed install can disappear from the registration before
    // update() resolves. Keep the worker observed at updatefound as well.
    window.candidate = registration.installing;
    registration.onupdatefound = () => {
      window.candidate ??= registration.installing;
    };
    await registration.update();
    window.candidate ??= registration.installing;
  });
}

async function update(page) {
  await startUpdate(page);
  await page.waitForFunction(() => ["installed", "redundant", "activated"].includes(window.candidate?.state));
  return page.evaluate(() => window.candidate.state);
}

async function edit(page) {
  const chooser = page.waitForEvent("filechooser");
  await page.getByTestId("open").click();
  await (await chooser).setFiles(fixture);
  await page.locator('[data-dirty="false"][aria-busy="false"]').waitFor();
  await page.getByRole("button", { name: /rectangle/i }).first().click();
  await page.locator('[data-dirty="true"][aria-busy="false"]').waitFor();
  await waitForDraft(page);
}

async function waitForDraft(page) {
  await expect.poll(() => page.evaluate(() => new Promise((resolve, reject) => {
    const request = indexedDB.open("pencil-drafts");
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const keys = db.transaction("records").objectStore("records").getAllKeys();
      keys.onsuccess = () => resolve(keys.result.map(key => JSON.parse(key)[0]).sort());
      keys.onerror = () => reject(keys.error);
      db.close();
    };
  })), { timeout: 15000 }).toEqual(["draft", "name"]);
}

const names = page => page.evaluate(() => caches.keys());
async function recovered(page) {
  await page.locator('[data-dirty="true"]:not([aria-busy="true"])').waitFor();
  await expect(page.getByTestId(/^tab-/)).toContainText(["gold-preview.fig"]);
  await page.locator(".layers button").filter({ hasText: "Port witness" }).last().click();
  await expect(page.getByRole("spinbutton", { name: "X", exact: true })).toHaveValue("16");
}

const upgraded = page => page.evaluate(async () =>
  (await (await fetch("/engine/worker.js")).text()).endsWith("// offline upgrade witness\n"));

// Drive the hour without advancing editor and autosave clocks. Keep the real
// update request, rejection, install, cache and controller transitions.
function observeChecks() {
  const interval = window.setInterval;
  window.hours = [];
  window.setInterval = (callback, delay, ...args) => {
    if (delay === 3600000) window.hours.push(callback);
    return interval(callback, delay, ...args);
  };
  const update = ServiceWorkerRegistration.prototype.update;
  window.checks = [];
  ServiceWorkerRegistration.prototype.update = function () {
    const request = update.call(this);
    window.checks.push(request.then(() => "checked", () => "offline"));
    return request;
  };
  window.show = visible => {
    Object.defineProperty(document, "hidden", { configurable: true, value: !visible });
    document.dispatchEvent(new Event("visibilitychange"));
  };
  const post = ServiceWorker.prototype.postMessage;
  window.activations = 0;
  ServiceWorker.prototype.postMessage = function (message, ...args) {
    if (message?.type === "SKIP_WAITING") {
      window.activations++;
      if (window.holdActivation) {
        window.releaseActivation = () => post.call(this, message, ...args);
        return;
      }
    }
    return post.call(this, message, ...args);
  };
}

const reload = page => page.getByRole("button", { name: "Reload", exact: true });

async function protectedInBackground(page, reason) {
  const requests = await page.evaluate(() => {
    const before = window.activations;
    window.show(false);
    return window.activations - before;
  });
  assert.equal(requests, 0, reason);
  await expect(page.getByTestId("unsaved")).toBeHidden();
  await page.evaluate(() => window.show(true));
}

async function openSaved(page, expectedX) {
  await page.locator('[id^="recent-open-"]').first().click();
  await page.locator('[data-dirty="false"][aria-busy="false"]').waitFor();
  await page.locator(".layers button").filter({ hasText: "Port witness" }).last().click();
  await expect(page.getByRole("spinbutton", { name: "X", exact: true })).toHaveValue(expectedX);
}

async function check(engine) {
  site = engineSite = first;
  unavailable = false;
  const profile = await mkdtemp(join(work, engine + "-"));
  const context = await playwright[engine].launchPersistentContext(profile, {
    headless: true, viewport: { width: 1440, height: 900 }, locale: "en-US",
  });
  try {
    await context.route("**/*", route => new URL(route.request().url()).origin === origin
      ? route.continue() : route.abort());
    // An uncontrolled page can watch activation after the last editor closes.
    const observer = await context.newPage();
    await observer.goto(origin + "/observer");
    const page = await context.newPage();
    await page.addInitScript(observeChecks);
    page.setDefaultTimeout(20000);
    page.on("dialog", dialog => dialog.accept());
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.goto(origin);
    await page.getByTestId("welcome-skip").click();
    await page.getByTestId("open").waitFor();
    await expect.poll(() => page.evaluate(async () =>
      (await navigator.serviceWorker.getRegistration())?.active?.state), { timeout: 20000 }).toBe("activated");
    const original = await names(page);
    await expect(reload(page)).toHaveCount(0);
    assert.equal(original.length, 1);
    const other = "exact-open-pencil:" + origin + "/sibling/:" + "0".repeat(64);
    await page.evaluate(async name => {
      const cache = await caches.open(name);
      await cache.put("/engine/worker.js", new Response("unrelated"));
    }, other);
    unavailable = true;
    await context.setOffline(true);
    await page.reload();
    await page.getByTestId("open").waitFor();
    assert(await page.evaluate(() => !!navigator.serviceWorker.controller));
    await edit(page);
    await page.reload();
    await recovered(page);
    await page.screenshot({ path: join(work, engine + ".png") });
    console.log("PASS", engine, "offline Home, FIG edit and dirty draft recovery");

    await page.goto(origin + "/open/");
    await recovered(page);
    assert.equal(await page.evaluate(() => window.hours.length), 1, "one hourly update check");
    await page.evaluate(() => window.hours[0]());
    await expect.poll(() => page.evaluate(() => Promise.all(window.checks))).toEqual(["offline"]);
    await expect(reload(page)).toHaveCount(0);
    for (const path of ["/demo/?tab=missing#closed", "/demo/index.html"]) {
      await page.goto(origin + path);
      await page.getByTestId("tour-next").click();
      await page.getByText("2 · Slots").first().waitFor();
      assert.equal(await page.getByTestId(/^tab-/).count(), 1);
      assert.equal(page.url(), origin + path);
    }
    console.log("PASS", engine, "offline demo and chapter change");

    await context.setOffline(false);
    unavailable = false;
    for (const path of ["/api/account/status", "/oauth/callback", "/.well-known/openpencil", "/community", "/unknown"]) {
      const response = await page.goto(origin + path);
      assert.equal(response.status(), 404);
      assert.equal(response.fromServiceWorker(), false);
    }
    await page.goto(origin);
    await recovered(page);
    const entries = await page.evaluate(async name => (await (await caches.open(name)).keys()).map(r => r.url), original[0]);
    assert(entries.includes(origin + "/engine/worker.js"));
    assert(entries.every(url => url.startsWith(origin + "/") && !url.includes("?") && !url.endsWith(".fig")));
    console.log("PASS", engine, entries.length, "local assets, server paths bypassed");

    site = second;
    assert.equal(await update(page), "redundant", "reject stale worker bytes served with HTTP 200");
    assert.deepEqual(await names(page), [...original, other]);
    assert.equal(await upgraded(page), false);
    await expect(reload(page)).toHaveCount(0);
    engineSite = second;
    await page.evaluate(() => {
      window.checks = [];
      return window.hours[0]();
    });
    await page.waitForFunction(async () =>
      (await navigator.serviceWorker.getRegistration()).waiting?.state === "installed");
    await expect(reload(page)).toBeVisible();
    await expect(page.getByText("A new version of OpenPencil is ready")).toBeVisible();
    await page.screenshot({ path: join(work, engine + ".png") });
    await page.getByRole("button", { name: "Dismiss update" }).click();
    await expect(reload(page)).toHaveCount(0);
    await page.evaluate(() => window.show(false));
    assert.equal(await page.evaluate(() => window.activations), 0, "dirty FIG must not request activation");
    assert.deepEqual(await page.evaluate(() => Promise.all(window.checks)), ["checked"]);
    await page.evaluate(() => window.show(true));
    await expect.poll(() => page.evaluate(() => Promise.all(window.checks))).toEqual(["checked", "checked"]);
    await expect(reload(page)).toBeVisible();
    assert.equal(await upgraded(page), false, "old editor must keep its engine");
    assert(await page.locator('[data-dirty="true"]').isVisible());
    const waiting = (await names(page)).filter(name => name !== original[0] && name !== other);
    assert.equal(waiting.length, 1);
    console.log("PASS", engine, "stale install rejected, retry waits beside active editor");

    site = first;
    assert.equal(await update(page), "redundant", "reject rollback with mismatched engine");
    assert.deepEqual(await names(page), [...original, other, ...waiting]);
    unavailable = true;
    await context.setOffline(true);
    await page.getByTestId("home").click();
    await protectedInBackground(page, "inactive dirty FIG");
    await reload(page).focus();
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("close-cancel")).toBeFocused();
    await expect(page.getByTestId("closing-name")).toHaveText("gold-preview.fig");
    await page.keyboard.press("Escape");
    await page.getByTestId(/^tab-/).first().click();
    await recovered(page);
    await expect(reload(page)).toBeVisible();
    console.log("PASS", engine, "hourly and visible checks, dismissal, inactive dirty tab and offline Cancel");
    assert.equal(await upgraded(page), false, "failed rollback must preserve the active offline engine");
    console.log("PASS", engine, "failed rollback preserves the active cache and pending update");
    await page.close();
    const next = await context.newPage();
    next.on("pageerror", error => errors.push(error.message));
    await next.goto(origin);
    await recovered(next);
    assert.equal(await upgraded(next), true, "new editor must use upgraded engine");
    assert.deepEqual(await names(next), [other, ...waiting], "retire only the previous publication");
    assert.deepEqual(errors, []);
    console.log("PASS", engine, "offline upgrade, old cache removed, sibling cache and draft retained");

    await context.setOffline(false);
    unavailable = false;
    site = engineSite = first;
    assert.equal(await update(observer), "installed");
    await observer.evaluate(() => { window.rollback = window.candidate; });
    site = engineSite = second;
    heldEngine = { started: false, release: Promise.withResolvers() };
    await startUpdate(observer);
    await expect.poll(() => heldEngine.started, { timeout: 20000 }).toBe(true);
    await next.close();
    await observer.waitForFunction(() => window.rollback.state === "activated");
    heldEngine.release.resolve();
    await observer.waitForFunction(() => window.candidate.state === "activated");
    assert.deepEqual(await names(observer), [other, ...waiting]);
    unavailable = true;
    await context.setOffline(true);
    const reopened = await context.newPage();
    await reopened.addInitScript(observeChecks);
    await reopened.goto(origin);
    await recovered(reopened);
    assert.equal(await upgraded(reopened), true);
    console.log("PASS", engine, "activation during a concurrent install keeps the next editor available offline");

    await context.setOffline(false);
    unavailable = false;
    site = engineSite = first;
    assert.equal(await update(observer), "installed");
    unavailable = true;
    await context.setOffline(true);
    reopened.on("pageerror", error => errors.push(error.message));
    await reopened.evaluate(() => {
      const add = IDBObjectStore.prototype.add;
      IDBObjectStore.prototype.add = function () {
        IDBObjectStore.prototype.add = add;
        throw new DOMException("Quota exceeded", "QuotaExceededError");
      };
    });
    await reload(reopened).click();
    await reopened.getByTestId("close-save").click();
    await reopened.locator('[data-dirty="true"][aria-busy="false"]').waitFor();
    assert.equal(await upgraded(reopened), true, "failed save keeps the old editor");
    await reload(reopened).click();
    await expect(reopened.getByTestId("close-cancel")).toBeFocused();
    await reopened.getByTestId("close-save").click();
    await expect(reopened.getByText("Close other OpenPencil tabs and try again.")).toBeVisible();
    assert.equal(await upgraded(reopened), true, "another window prevents switching engines");
    await observer.close();
    const navigation = reopened.waitForEvent("framenavigated", frame => frame === reopened.mainFrame());
    await reload(reopened).click();
    await navigation;
    await expect(reload(reopened)).toHaveCount(0);
    assert.equal(await upgraded(reopened), false, "accepted update loads the waiting publication");
    await openSaved(reopened, "16");
    assert.deepEqual(errors, []);
    console.log("PASS", engine, "failed save, retry, sibling guard, offline reload and reopen saved edit");

    await context.setOffline(false);
    unavailable = false;
    site = engineSite = second;
    assert.equal(await update(reopened), "installed");
    await reload(reopened).waitFor();
    const x = reopened.getByRole("spinbutton", { name: "X", exact: true });
    await x.fill("24");
    await protectedInBackground(reopened, "uncommitted coordinate");
    // A button activation need not move focus. Keep the uncommitted
    // inspector value in place until the field's own blur handler runs.
    await reload(reopened).evaluate(button => button.click());
    await expect(reload(reopened)).toBeEnabled();
    await expect(x).toBeFocused();
    await expect(x).toHaveValue("24");
    await x.press("Escape");
    await expect(x).toHaveValue("16");
    console.log("PASS", engine, "uncommitted coordinate blocks reload");

    const share = reopened.getByRole("button", { name: "Share", exact: true });
    await share.click();
    const comment = reopened.getByRole("textbox", { name: "Add a comment" });
    await comment.fill("Unsent");
    await comment.press("Escape");
    await expect(comment).toBeHidden();
    await protectedInBackground(reopened, "dismissed comment draft");
    await reload(reopened).click();
    await expect(reopened.getByText("Send or clear unsent comments before reloading.")).toBeVisible();
    await share.click();
    await expect(comment).toHaveValue("Unsent");
    await comment.fill("");
    await comment.press("Escape");
    await reopened.getByTestId("commands").click();
    await expect(reopened.getByTestId("palette")).toBeVisible();
    unavailable = true;
    await context.setOffline(true);
    await reopened.evaluate(() => window.show(false));
    assert.equal(await reopened.evaluate(() => window.activations), 0, "open dialog");
    const navigations = [];
    reopened.on("framenavigated", frame => {
      if (frame === reopened.mainFrame()) navigations.push(frame.url());
    });
    await reopened.keyboard.press("Escape");
    await expect.poll(() => navigations.length).toBe(1);
    await openSaved(reopened, "16");
    assert.equal(await upgraded(reopened), true);
    await expect(reload(reopened)).toHaveCount(0);
    assert.equal(navigations.length, 1);
    console.log("PASS", engine, "cleared comment and closed dialog allow one hidden offline reload");

    // Install while already hidden. Hold only the outgoing request so
    // focus or a fresh edit can race the real worker's activation.
    await context.setOffline(false);
    unavailable = false;
    site = engineSite = first;
    await reopened.evaluate(() => {
      window.holdActivation = true;
      window.show(false);
    });
    assert.equal(await update(reopened), "installed");
    await reopened.waitForFunction(() => window.releaseActivation);
    await reopened.evaluate(() => {
      window.show(true);
      window.show(false);
      window.show(true);
      window.releaseActivation();
    });
    await reopened.waitForFunction(() => window.candidate.state === "activated");
    await expect(reload(reopened)).toBeEnabled();
    assert.equal(await reopened.evaluate(() => window.activations), 1);
    await expect(x).toHaveValue("16");
    assert.equal(navigations.length, 1, "returning during activation cancels automatic navigation");
    assert.equal(await upgraded(reopened), false, "the active worker already serves the next engine");
    await reopened.getByRole("button", { name: "Dismiss update" }).click();
    const chooser = reopened.waitForEvent("filechooser");
    await reopened.getByTestId("open").click();
    await (await chooser).setFiles(fixture);
    await expect(reopened.locator("output.error")).toContainText("A new version of OpenPencil is ready");
    await expect(reopened.getByTestId(/^tab-/)).toHaveCount(1);
    await expect(reload(reopened)).toBeEnabled();
    await expect(x).toHaveValue("16");
    await reopened.evaluate(() => window.show(false));
    await expect.poll(() => navigations.length).toBe(2);
    await openSaved(reopened, "16");
    assert.equal(await upgraded(reopened), false);
    console.log("PASS", engine, "hidden install, single request and foreground return during activation");

    site = engineSite = second;
    assert.equal(await update(reopened), "installed");
    await reload(reopened).waitFor();
    await reopened.evaluate(() => {
      window.holdActivation = true;
      window.show(false);
    });
    await x.fill("24");
    await x.press("Enter");
    await reopened.locator('[data-dirty="true"][aria-busy="false"]').waitFor();
    unavailable = true;
    await context.setOffline(true);
    await reopened.evaluate(() => window.releaseActivation());
    await reopened.waitForFunction(() => window.candidate.state === "activated");
    await expect(reload(reopened)).toBeEnabled();
    await expect(x).toHaveValue("24");
    await expect(reopened.getByTestId("unsaved")).toBeHidden();
    assert.equal(navigations.length, 2, "an edit during activation must survive");
    await reopened.getByTestId("commands").click();
    await reopened.getByTestId("palette-save-copy").click();
    await expect.poll(() => navigations.length).toBe(3);
    await openSaved(reopened, "24");
    assert.equal(await upgraded(reopened), true);
    await expect(reopened.getByTestId(/^tab-/)).toHaveCount(1);
    await expect(reload(reopened)).toHaveCount(0);
    assert.equal(navigations.length, 3);
    await reopened.screenshot({ path: join(work, engine + "-background.png") });
    assert.deepEqual(errors, []);
    console.log("PASS", engine, "late edit blocks reload until Save Copy, X = 24 reopens offline");

    // An Undo can make the graph clean while its recovery copy is stale.
    await context.setOffline(false);
    unavailable = false;
    site = engineSite = first;
    assert.equal(await update(reopened), "installed");
    await reload(reopened).waitFor();
    await reopened.getByTestId("home").click();
    await reopened.getByTestId("home-new-design").click();
    await reopened.getByRole("button", { name: /rectangle/i }).first().click();
    await waitForDraft(reopened);
    await reopened.evaluate(() => {
      const remove = IDBObjectStore.prototype.delete;
      IDBObjectStore.prototype.delete = function (id) {
        if (this.transaction.db.name === "pencil-drafts")
          throw new DOMException("Draft deletion failed", "UnknownError");
        return remove.call(this, id);
      };
    });
    await reopened.getByTestId("undo").click();
    await reopened.locator('[data-dirty="false"][aria-busy="false"]').waitFor();
    await expect(reopened.locator("output.error")).toContainText("Draft deletion failed");
    await protectedInBackground(reopened, "failed Undo cleanup");
    assert.equal(navigations.length, 3);
    assert.deepEqual(errors, []);
    console.log("PASS", engine, "failed draft cleanup after Undo prevents automatic reload");
  } finally {
    heldEngine?.release.resolve();
    heldEngine = undefined;
    await context.close();
  }
}

try {
  for (const engine of ["chromium", "webkit"]) await check(engine);
} finally {
  server.close();
}
