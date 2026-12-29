import assert from "node:assert/strict";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join, resolve } from "node:path";

const [source, site, fixture] = process.argv.slice(2);
const playwright = await import(source + "/node_modules/@playwright/test/index.mjs");
const { expect } = playwright;
const mime = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".wasm": "application/wasm" };
const host = `<!doctype html><title>Local host</title>
<style>body { margin: 0 } iframe { width: 100%; height: 100vh; border: none; display: block }</style>
<input hidden type=file><div id="design"></div>`;
async function serve() {
  const server = createServer(async (req, res) => {
    const path = new URL(req.url, "http://localhost").pathname;
    if (path === "/host") return res.writeHead(200, { "Content-Type": "text/html" }).end(host);
    const file = resolve(site, "." + path + (path.endsWith("/") ? "index.html" : ""));
    if (!file.startsWith(site + "/")) return res.writeHead(404).end();
    try {
      const bytes = await readFile(file);
      res.writeHead(200, { "Content-Type": mime[extname(file)] ?? "application/octet-stream",
        "Cache-Control": "no-store" }).end(bytes);
    } catch {
      res.writeHead(404).end();
    }
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return { server, origin: "http://127.0.0.1:" + server.address().port };
}
const pageSite = await serve(), frameSite = await serve();
const widget = frameSite.origin + "/widget/";

async function mount(page) {
  await page.goto(pageSite.origin + "/host");
  await page.locator("input").setInputFiles(fixture);
  await page.evaluate(async url => {
    const { mountWidget } = await import("/widget/host.mjs");
    window.input = document.querySelector("input").files[0];
    window.opened = [];
    window.controller = new AbortController();
    window.viewer = await mountWidget("#design", url, { signal: controller.signal });
    viewer.on("opened", ({ name }) => opened.push(name));
  }, widget);
}

async function boundaries(page) {
  // Independently vary the two MessageEvent fields on both ports.
  await page.evaluate(async url => {
    const sibling = document.createElement("iframe");
    sibling.src = url;
    const loaded = new Promise(resolve => sibling.onload = resolve);
    document.body.append(sibling);
    await loaded;
    const origin = new URL(url).origin;
    function send(source, origin, name) {
      const data = { openpencil: 1, event: "opened", data: { name } };
      dispatchEvent(new MessageEvent("message", { source, origin, data }));
    }
    send(viewer.iframe.contentWindow, location.origin, "wrong origin");
    send(sibling.contentWindow, origin, "wrong window");
    sibling.remove();
  }, widget);
  assert.deepEqual(await page.evaluate(() => opened), [], "only the bound peer can report an open");
  await page.evaluate(() => {
    window.replies = [];
    addEventListener("message", ({ data }) => {
      if (data?.reply?.startsWith("probe-")) replies.push(data.reply);
    });
  });
  await page.frames()[1].evaluate(origin => {
    function ask(source, origin, id) {
      const data = { openpencil: 1, id: "probe-" + id, method: "connect", params: {} };
      dispatchEvent(new MessageEvent("message", { source, origin, data }));
    }
    ask(window, origin, "wrong-window");
    ask(parent, location.origin, "wrong-origin");
    ask(parent, origin, "parent");
  }, pageSite.origin);
  await expect.poll(() => page.evaluate(() => replies)).toEqual(["probe-parent"]);
}

async function check(engine) {
  const browser = await playwright[engine].launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 900, height: 560 } });
  const errors = [], external = [];
  await page.addInitScript(() => {
    window.liveWorkers = new Set();
    window.Worker = class extends Worker {
      constructor(...args) {
        super(...args);
        liveWorkers.add(this);
      }
      terminate() {
        liveWorkers.delete(this);
        super.terminate();
      }
    };
  });
  page.on("pageerror", error => errors.push(error.message));
  await page.context().route("**/*", async route => {
    if ([pageSite.origin, frameSite.origin].includes(new URL(route.request().url()).origin)) return route.continue();
    external.push(route.request().url());
    await route.abort();
  });
  try {
    console.log(engine, browser.version());
    await mount(page);
    await expect(page.locator("#design")).toHaveAttribute("title", "OpenPencil");
    const frame = page.frameLocator("#design");
    await expect(frame.getByRole("status")).toHaveText("Waiting for a FIG file");
    await boundaries(page);
    await assert.rejects(page.evaluate(() => viewer.export()), /No document is open/);
    await assert.rejects(page.evaluate(() => viewer.open(input, { save: true })), /read-only/);
    await assert.rejects(page.evaluate(() => viewer.open("bytes")), /bad arguments/);
    await assert.rejects(page.evaluate(() => viewer.open(new File([], "test.txt"))), /Choose a FIG/);
    await assert.rejects(page.evaluate(() => {
      const chunk = new Blob([new Uint8Array(1024 * 1024)]);
      return viewer.open(new File(Array(385).fill(chunk), "oversize.fig"));
    }), /384 MiB preview limit/);
    await page.evaluate(() => viewer.open(input));
    await expect(frame.getByRole("img", { name: "gold-preview.fig" })).toBeVisible();
    await expect(frame.locator("footer")).toHaveText("gold-preview.fig");
    assert.deepEqual(await page.evaluate(() => opened), ["gold-preview"]);
    assert.equal(await page.frames()[1].evaluate(() => liveWorkers.size), 0);
    const size = await frame.locator("img").evaluate(img => [img.naturalWidth, img.naturalHeight]);
    assert.deepEqual(size, [1600, 958]);
    await page.screenshot({ path: join(site, "..", engine + ".png") });
    // A history traversal can freeze and resume both documents without
    // re-running the host module. Keep the displayed preview and port live.
    for (const target of [page.frames()[1], page]) {
      await target.evaluate(() => {
        dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));
        dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
      });
    }
    assert.equal(await page.locator("#design").count(), 1, "history restore kept the frame");
    await expect(frame.getByRole("img", { name: "gold-preview.fig" })).toBeVisible();
    await assert.rejects(page.evaluate(() => viewer.open(new File(["broken"], "broken.fig"))), /Cannot preview/);
    assert.deepEqual(await page.evaluate(() => opened), ["gold-preview"]);
    const exported = await page.evaluate(async () => {
      const file = await viewer.export();
      return [file.name, file.size, Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", await file.arrayBuffer())))];
    });
    const bytes = await readFile(fixture);
    assert.deepEqual(exported, ["gold-preview.fig", bytes.length,
      Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)))]);
    console.log("PASS host first, peer checks, read-only, FIG", size, "failed replacement and byte-exact export");

    // A second host connection starts after its frame, with the pinned
    // package's own page API. Neither viewer can export the other's file.
    await page.evaluate(async url => {
      const { connectOpenPencil } = await import("/widget/embed.mjs");
      const second = document.createElement("iframe");
      second.src = url + "?embedder=" + encodeURIComponent(location.origin + "/");
      const loaded = new Promise(resolve => second.onload = resolve);
      document.body.append(second);
      await loaded;
      window.other = await connectOpenPencil(second);
    }, widget);
    await assert.rejects(page.evaluate(() => other.export()), /No document is open/);
    await page.evaluate(() => {
      other.close();
      const source = viewer.iframe.contentWindow;
      const origin = new URL(viewer.iframe.src).origin;
      const data = { openpencil: 1, event: "opened", data: { name: "late" } };
      const late = new MessageEvent("message", { source, origin, data });
      viewer.close();
      viewer.close();
      dispatchEvent(late);
    });
    assert.deepEqual(await page.evaluate(() => opened), ["gold-preview"], "closed port ignored late event");
    await assert.rejects(page.evaluate(() => viewer.export()), /closed/);
    await expect(page.locator("#design")).toHaveCount(0);
    console.log("PASS frame first, separate documents, idempotent close");

    for (const value of ["*", "null", "file:///tmp", pageSite.origin + "/path",
      pageSite.origin + "?q", pageSite.origin + "#hash", "https://a@host.example"]) {
      const child = page.frames()[1];
      await child.goto(widget + "?embedder=" + encodeURIComponent(value));
      await expect(child.getByRole("status")).toHaveText("Preview unavailable");
    }
    await page.goto(widget + "?embedder=" + encodeURIComponent(frameSite.origin));
    await expect(page.getByRole("status")).toHaveText("Preview unavailable");
    for (const url of ["data:text/html,widget", "https://a@host.example/"]) {
      await assert.rejects(page.evaluate(async url => {
        const { mountWidget } = await import("/widget/host.mjs");
        await mountWidget("main", url);
      }, url), /requires HTTP/);
    }
    await page.evaluate(() => localStorage.setItem("pencil.recent", "private"));
    console.log("PASS invalid origins and top-level entry stay inert");

    await mount(page);
    await page.evaluate(() => viewer.open(input));
    const child = page.frames()[1];
    assert.deepEqual(await child.evaluate(async () => [
      localStorage.getItem("pencil.recent"), localStorage.length, (await indexedDB.databases()).map(db => db.name),
      (await navigator.serviceWorker.getRegistrations()).length,
    ]), ["private", 1, [], 0]);
    await page.evaluate(() => viewer.iframe.remove());
    await assert.rejects(page.evaluate(() => viewer.export()), /closed/);
    console.log("PASS storage isolation and external removal");

    await mount(page);
    await page.evaluate(() => { viewer.iframe.src = "/host"; });
    await expect(page.locator("iframe")).toHaveCount(0);
    await assert.rejects(page.evaluate(() => viewer.export()), /closed/);
    await mount(page);
    await page.evaluate(() => dispatchEvent(new PageTransitionEvent("pagehide")));
    await expect(page.locator("iframe")).toHaveCount(0);
    await assert.rejects(page.evaluate(() => viewer.export()), /closed/);
    console.log("PASS frame replacement and host pagehide");

    await mount(page);
    const hold = Promise.withResolvers();
    const started = Promise.withResolvers();
    await page.route("**/engine/worker.js", async route => {
      started.resolve();
      await hold.promise;
      await route.abort();
    });
    await page.evaluate(() => {
      window.pending = viewer.open(input).then(() => "unexpected open", error => error.message);
    });
    await started.promise;
    await assert.rejects(page.evaluate(() => viewer.open(input)), /A file is opening/);
    await assert.rejects(page.evaluate(() => viewer.export()), /A file is opening/);
    await page.frames()[1].evaluate(() => {
      if (liveWorkers.size !== 1) throw Error("Expected an active preview worker");
      dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));
      dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
      dispatchEvent(new PageTransitionEvent("pagehide"));
      if (liveWorkers.size || document.querySelector("main").childElementCount) throw Error("Frame still active");
    });
    const closed = await page.evaluate(() => {
      controller.abort();
      return pending;
    });
    hold.resolve();
    assert.match(closed, /closed/);
    await expect(page.locator("iframe")).toHaveCount(0);
    assert.deepEqual(await page.evaluate(() => opened), []);
    await assert.rejects(page.evaluate(async () => {
      const { mountWidget } = await import("/widget/host.mjs");
      const target = document.body.appendChild(document.createElement("div"));
      const abort = new AbortController();
      const waiting = mountWidget(target, "/host", { signal: abort.signal });
      abort.abort();
      await waiting;
    }), /Abort|aborted/i);
    await expect(page.locator("iframe")).toHaveCount(0);
    assert.deepEqual(external, []);
    assert.deepEqual(errors, []);
    console.log("PASS teardown during open and handshake, no external requests");
  } finally {
    await browser.close();
  }
}

try {
  for (const engine of ["chromium", "webkit"]) await check(engine);
} finally {
  pageSite.server.close();
  frameSite.server.close();
}
