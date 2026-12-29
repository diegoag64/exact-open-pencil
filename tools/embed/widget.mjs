import assert from "node:assert/strict";
import { once } from "node:events";
import { readFile, writeFile } from "node:fs/promises";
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

async function mount(page, edit = false, file = fixture) {
  await page.goto(pageSite.origin + "/host");
  await page.locator("input").setInputFiles(file);
  await page.evaluate(async ({ url, edit }) => {
    const { mountWidget } = await import("/widget/host.mjs");
    window.input = document.querySelector("input").files[0];
    window.opened = [];
    window.controller = new AbortController();
    window.edits = [];
    window.kept = [];
    window.viewer = await mountWidget("#design", url, {
      signal: controller.signal,
      mode: edit ? "edit" : "view",
      async save({ file }) {
        kept.push(file);
        await window.write?.promise;
      },
    });
    viewer.on("opened", ({ name }) => opened.push(name));
    viewer.on("edited", ({ edited }) => edits.push(edited));
  }, { url: widget, edit });
}

async function artwork(page, engine, name) {
  await mount(page, true, join(site, "..", name + ".fig"));
  await page.evaluate(() => viewer.open(input));
  const frame = page.frameLocator("#design");
  const add = frame.getByRole("button", { name: "Add rectangle" });
  const preview = () => frame.locator("img").evaluate(img => {
    const canvas = document.createElement("canvas");
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(img, 0, 0);
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
    let blue = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 2] - data[i] > 90) blue++;
    }
    return { width: canvas.width, blue };
  });
  const before = await preview();
  if (name === "large") assert.equal(before.width, 1600);
  assert.equal(before.blue, 0);
  await add.click();
  await expect(add).toBeEnabled();
  assert.ok((await preview()).blue > 100, name + " displays the inserted rectangle");
  await frame.getByRole("button", { name: "Undo" }).click();
  await expect(add).toBeEnabled();
  assert.deepEqual(await preview(), before);
  if (name !== "large") {
    await frame.getByRole("button", { name: "Redo" }).click();
    await expect(add).toBeEnabled();
    assert.ok((await preview()).blue > 100);
    const bytes = await page.evaluate(async () => {
      const copy = await viewer.export();
      await viewer.open(copy);
      return Array.from(new Uint8Array(await copy.arrayBuffer()));
    });
    assert.ok((await preview()).blue > 100, name + " retains the edit on reopen");
    if (name === "masked") await writeFile(join(site, "..", engine + "-masked.fig"), Buffer.from(bytes));
  }
  console.log("PASS visible edit and undo", name);
}

async function editable(page, engine) {
  await mount(page, true);
  await page.evaluate(() => viewer.open(input, { save: true }));
  const frame = page.frameLocator("#design");
  const child = page.frames()[1];
  const button = name => frame.getByRole("button", { name, exact: true });
  const add = button("Add rectangle"), save = button("Save");
  const state = frame.getByRole("status");
  await expect(state).toHaveText("Saved");
  assert.deepEqual(await page.evaluate(() => opened), ["gold-preview"]);
  await add.click();
  await expect(state).toHaveText("Unsaved");
  await button("Undo").click();
  await expect(state).toHaveText("Saved");
  await button("Redo").click();
  await expect(state).toHaveText("Unsaved");
  await expect(add).toBeEnabled();
  await expect.poll(() => page.evaluate(() => edits)).toEqual([true, false, true]);
  await page.screenshot({ path: join(site, "..", engine + "-edit.png") });

  await assert.rejects(page.evaluate(() => viewer.open(input)), /unsaved/i);
  await assert.rejects(page.evaluate(() => viewer.setMode("owner")), /mode/i);
  await page.evaluate(() => viewer.setMode("view"));
  await expect(add).toBeDisabled();
  await expect(save).toBeDisabled();
  await child.evaluate(origin => {
    for (const [source, sender, version] of [[window, origin, 1], [parent, location.origin, 1], [parent, origin, 2]]) {
      dispatchEvent(new MessageEvent("message", {
        source, origin: sender, data: { pencilWidget: version, mode: "edit" }, ports: [new MessageChannel().port2],
      }));
    }
    // Bypass the native disabled control to exercise the command guard too.
    document.querySelector("button").dispatchEvent(new MouseEvent("click"));
  }, pageSite.origin);
  await child.evaluate(() => dispatchEvent(new KeyboardEvent("keydown", { key: "s", metaKey: true })));
  // Even a request from the bound frame cannot write after a downgrade.
  await page.evaluate(() => {
    const data = { openpencil: 1, id: "denied", method: "save", params: { file: input } };
    dispatchEvent(new MessageEvent("message", { source: viewer.iframe.contentWindow,
      origin: new URL(viewer.iframe.src).origin, data }));
  });
  await expect(state).toHaveText("View only · Unsaved");
  await expect(add).toBeDisabled();
  assert.equal(await page.evaluate(() => kept.length), 0);
  await page.evaluate(() => viewer.setMode("edit"));
  await expect(add).toBeEnabled();
  console.log("PASS edit history, dirty replacement refusal and permission changes");

  await page.evaluate(() => { window.write = Promise.withResolvers(); });
  await save.click();
  await expect.poll(() => page.evaluate(() => kept.length)).toBe(1);
  await expect(state).toHaveText("Saving…");
  await expect(save).toBeDisabled();
  await assert.rejects(page.evaluate(() => viewer.export()), /saving/i);
  await page.evaluate(() => write.reject(Error("Full")));
  await expect(state).toHaveText("Save failed");
  assert.deepEqual(await page.evaluate(() => edits), [true, false, true]);
  await page.evaluate(() => { window.write = Promise.withResolvers(); });
  await save.focus();
  await page.keyboard.press("Meta+s");
  await expect.poll(() => page.evaluate(() => kept.length)).toBe(2);
  await add.click();
  await expect(add).toBeEnabled();
  await page.evaluate(() => viewer.setMode("view"));
  await expect(state).toHaveText("View only · Saving…");
  await page.evaluate(() => write.resolve());
  await expect(state).toHaveText("View only · Unsaved");
  await page.evaluate(() => viewer.setMode("edit"));
  await expect(state).toHaveText("Unsaved");
  await save.click();
  await expect(state).toHaveText("Saved");
  await expect.poll(() => page.evaluate(() => edits)).toEqual([true, false, true, false]);
  assert.equal(await page.evaluate(() => kept.length), 3);
  console.log("PASS rejected write, keyboard retry and delayed checkpoint");

  await assert.rejects(page.evaluate(() => viewer.open(new File(["broken"], "bad.fig"))), /Cannot preview/);
  assert.equal(await child.evaluate(() => liveWorkers.size), 1);
  await button("Undo").click();
  await expect(state).toHaveText("Unsaved");
  await expect(add).toBeEnabled();
  await page.evaluate(async () => { window.copy = await viewer.export(); });
  await expect(state).toHaveText("Saved");
  await expect.poll(() => page.evaluate(() => edits)).toEqual([true, false, true, false, true, false]);
  // Reopen the actual Files independently in the pinned reference reader.
  for (const key of [1, 2, "export"]) {
    const [name, type, url] = await page.evaluate(async key => {
      const file = key === "export" ? copy : kept[key];
      const reader = new FileReader();
      const done = new Promise(resolve => reader.onload = () => resolve(reader.result));
      reader.readAsDataURL(file);
      return [file.name, file.type, await done];
    }, key);
    assert.equal(name, "gold-preview.fig");
    assert.equal(type, "application/octet-stream");
    await writeFile(join(site, "..", engine + "-" + key + ".fig"), Buffer.from(url.split(",")[1], "base64"));
  }
  await page.evaluate(() => viewer.setMode("view"));
  await page.evaluate(() => viewer.open(copy));
  await expect(add).toBeDisabled();
  await expect(state).toHaveText("View only · Saved");
  await page.evaluate(() => viewer.setMode("edit"));
  await add.click();
  await expect(state).toHaveText("Unsaved");
  await expect(save).toBeHidden();
  await expect(add).toBeEnabled();
  await page.keyboard.press("Meta+s");
  await page.evaluate(() => viewer.export());
  assert.equal(await page.evaluate(() => kept.length), 3, "new open dropped the host save grant");
  assert.deepEqual(await child.evaluate(async () => [
    localStorage.length, (await indexedDB.databases()).length, (await navigator.serviceWorker.getRegistrations()).length,
  ]), [1, 0, 0]);
  console.log("PASS export, failed replacement, per-open save grant and storage isolation");

  await page.evaluate(() => {
    window.write = Promise.withResolvers();
    return viewer.open(input, { save: true });
  });
  await add.click();
  await save.click();
  await expect.poll(() => page.evaluate(() => kept.length)).toBe(4);
  const before = await page.evaluate(() => edits);
  await child.evaluate(() => {
    dispatchEvent(new PageTransitionEvent("pagehide"));
    if (liveWorkers.size || document.querySelector("main").childElementCount) throw Error("Editor still active");
  });
  await page.evaluate(() => write.resolve());
  await page.evaluate(() => controller.abort());
  await expect(page.locator("iframe")).toHaveCount(0);
  await assert.rejects(page.evaluate(() => viewer.export()), /closed/);
  assert.deepEqual(await page.evaluate(() => edits), before);
  console.log("PASS teardown during save and late host acknowledgement");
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
    await assert.rejects(page.evaluate(() => viewer.setMode("edit")), /read-only/);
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

    await artwork(page, engine, "large");
    await artwork(page, engine, "masked");
    await artwork(page, engine, "sections");
    await editable(page, engine);

    await mount(page, true);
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
    await assert.rejects(page.evaluate(() => viewer.setMode("view")), /Cannot change/);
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
      window.changing = viewer.setMode("view").then(() => "unexpected change", error => error.message);
      controller.abort();
      return pending;
    });
    hold.resolve();
    assert.match(closed, /closed/);
    assert.match(await page.evaluate(() => changing), /closed/);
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
