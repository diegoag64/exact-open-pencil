import assert from "node:assert/strict";
import { events } from "./workspace.mjs";

const buckets = ["under-100ms", "100ms-1s", "1s-5s", "5s-30s", "over-30s"];
const name = "editor.preparation.finished";

function check(event, kind, outcome, terminalPhase, durationBucket, failureCode = null, cancellationReason = null) {
  const { id, timestamp, ...body } = event;
  assert.match(id, /^[a-f0-9-]{36}$/);
  assert(Number.isFinite(timestamp));
  assert(buckets.includes(durationBucket));
  assert.deepEqual(body, {
    name, category: "document", level: outcome === "failed" ? "error" : "info",
    attributes: { kind, outcome, terminalPhase, durationBucket, failureCode, cancellationReason },
  });
}

export async function checkReferencePreparations(page) {
  const log = await page.evaluate(async () => {
    await fixture.diagnostics.clear();
    const input = {
      kind: "document-open", outcome: "completed", terminalPhase: "preparing-render",
      failureCode: null, cancellationReason: null, subject: "PRIVATE_NAME", detail: "PRIVATE_TEXT",
    };
    for (const durationMs of [99, 100, 999, 1000, 4999, 5000, 29999, 30000])
      fixture.recordPreparationOutcome({ ...input, durationMs });
    fixture.recordPreparationOutcome({ ...input, outcome: "failed", terminalPhase: "decoding",
      failureCode: "decode-failed", durationMs: 1234 });
    for (const cancellationReason of ["superseded", "tab-closed", "user", "PRIVATE_INVALID"])
      fixture.recordPreparationOutcome({ ...input, outcome: "cancelled", cancellationReason,
        terminalPhase: "decoding", durationMs: 50 });
    return fixture.diagnostics.recent().reverse();
  });
  assert.equal(log.length, 12);
  for (const [i, bucket] of [0, 1, 1, 2, 2, 3, 3, 4].entries())
    check(log[i], "document-open", "completed", "preparing-render", buckets[bucket]);
  check(log[8], "document-open", "failed", "decoding", "1s-5s", "decode-failed");
  for (const [i, reason] of ["superseded", "tab-closed", "user"].entries())
    check(log[9 + i], "document-open", "cancelled", "decoding", "under-100ms", null, reason);
}

async function read(page) {
  await page.evaluate(() => navigator.locks.request("open-pencil-diagnostics", () => {}));
  const log = await events(page);
  assert.doesNotMatch(JSON.stringify(log), /PRIVATE_|Find Destination|Locked label/);
  return log.filter(event => event.name === name);
}

export async function exercisePreparations(context, origin, expect, { archive, overflow, unsupported }, capture) {
  let page = await context.newPage();
  const module = page.waitForResponse(/\/exact-pkg\/local\/workspace\/[a-f0-9]+\/index\.mjs$/);
  await page.goto(origin);
  await page.getByTestId("welcome-skip").click();
  const open = async (file = archive) => {
    const chooser = page.waitForEvent("filechooser");
    await page.getByTestId("open").click();
    await (await chooser).setFiles(file);
  };
  // Control elapsed time across the actual async read, independently of Date.now.
  await page.evaluate(() => {
    const start = performance.now();
    performance.now = () => start;
    const read = File.prototype.arrayBuffer;
    File.prototype.arrayBuffer = function () {
      File.prototype.arrayBuffer = read;
      performance.now = () => start + 1000;
      return read.call(this);
    };
  });
  await open();
  const ready = page.locator('[data-revision="0"][aria-busy="false"]');
  await ready.waitFor();
  const first = await ready.getAttribute("data-page");
  const initial = await read(page);
  assert.equal(initial.length, 1);
  check(initial[0], "document-open", "completed", "preparing-render", "1s-5s");
  await page.evaluate(() => { delete performance.now; });
  const canvas = page.locator("canvas[tabindex]:visible").first();
  await canvas.press("PageUp");
  await canvas.press("PageDown");
  await expect(ready).not.toHaveAttribute("data-page", first);
  const second = await ready.getAttribute("data-page");
  await canvas.press("PageDown");
  await page.locator("output.error").waitFor();
  await expect(ready).toHaveAttribute("data-page", second);
  const log = await read(page);
  assert.equal(log.length, 3);
  check(log[1], "page-switch", "completed", "preparing-render", log[1].attributes.durationBucket);
  check(log[2], "page-switch", "failed", "populating-page", log[2].attributes.durationBucket, "layout-failed");

  const settings = await context.newPage();
  await settings.goto(origin);
  await settings.getByTestId("settings-open").click();
  const rows = settings.getByTestId("diagnostics-event");
  await expect(rows).toHaveCount(3);
  await expect(rows.first()).toContainText("Failed: layout-failed");
  await rows.filter({ hasText: "Open document" }).press("Enter");
  const fields = settings.getByTestId("diagnostics-fields");
  await expect(fields).toHaveText("kind: document-open · outcome: completed · terminalPhase: preparing-render · durationBucket: 1s-5s");
  if (capture) {
    await fields.evaluate(element => element.scrollIntoView({ block: "center" }));
    await settings.screenshot({ path: capture });
  }
  const toggle = settings.getByTestId("settings-diagnostics");
  await toggle.click();
  await canvas.press("PageUp");
  await expect(ready).toHaveAttribute("data-page", first);
  await page.addInitScript(() => {
    const query = navigator.permissions.query.bind(navigator.permissions);
    navigator.permissions.query = request => request.name === "local-fonts"
      ? Promise.resolve({ state: "prompt" }) : query(request);
    window.queryLocalFonts = () => new Promise(resolve => {
      window.answerFonts = () => {
        delete window.answerFonts;
        resolve([]);
      };
    });
  });
  await page.reload();
  await open();
  await ready.waitFor();
  assert.deepEqual(await read(page), log);
  await toggle.click();
  await page.getByTestId("font-status-toggle").click();
  const retryButton = page.getByTestId("font-status-retry");
  const startRetry = async () => {
    await retryButton.click();
    await page.waitForFunction(() => !!window.answerFonts);
  };
  const finishRetry = async () => {
    await page.evaluate(() => window.answerFonts());
    await expect(retryButton).toHaveAttribute("aria-disabled", "false");
  };
  await page.evaluate(() => { performance.now = () => 1000; });
  await startRetry();
  await page.evaluate(() => { performance.now = () => 6000; });
  await finishRetry();
  await page.evaluate(() => { delete performance.now; });
  await expect.poll(() => read(page)).toHaveLength(4);
  const retry = (await read(page)).at(-1);
  check(retry, "font-retry", "completed", "preparing-render", "5s-30s");

  await startRetry();
  await toggle.click();
  await finishRetry();
  assert.equal((await read(page)).length, 4);
  await toggle.click();

  // A page switch can supersede a retry while permission is pending.
  await startRetry();
  await canvas.press("PageDown");
  await expect(ready).toHaveAttribute("data-page", second);
  await finishRetry();
  const overlap = (await read(page)).slice(4);
  assert.equal(overlap.length, 2);
  const stopped = overlap.find(event => event.attributes.kind === "font-retry");
  check(stopped, "font-retry", "cancelled", "reading", stopped.attributes.durationBucket, null, "superseded");
  const switched = overlap.find(event => event.attributes.kind === "page-switch");
  check(switched, "page-switch", "completed", "preparing-render", switched.attributes.durationBucket);

  await page.getByRole("button", { name: /rectangle/i }).first().click();
  const dirty = '[data-dirty="true"]:not([aria-busy="true"])';
  await page.locator(dirty).waitFor();
  await expect.poll(() => page.evaluate(() => new Promise((resolve, reject) => {
    const request = indexedDB.open("pencil-drafts");
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const keys = db.transaction("records").objectStore("records").getAllKeys();
      keys.onsuccess = () => resolve(keys.result.map(key => JSON.parse(key)[0]));
      keys.onerror = () => reject(keys.error);
      db.close();
    };
  }))).toContain("name");
  await page.close();
  page = await context.newPage();
  await page.goto(origin);
  await expect.poll(() => read(page)).toHaveLength(7);
  const restored = await read(page);
  check(restored[6], "recovery-restore", "completed", "preparing-render", restored[6].attributes.durationBucket);
  await page.locator(dirty).waitFor();

  // Exercise the published view's teardown while a File read is still
  // pending. The late read failure must not produce a second outcome.
  await page.evaluate(async url => {
    const { roster } = await import(url);
    const proto = roster["drawing-view"].view.prototype;
    const original = proto.open;
    proto.open = function (file) {
      proto.open = original;
      let rejectRead;
      file.arrayBuffer = () => new Promise((resolve, reject) => { rejectRead = reject; });
      const opening = original.call(this, file);
      window.finishRead = async () => {
        this.destroy();
        rejectRead(Error("PRIVATE_LATE_FAILURE"));
        await opening.catch(() => {});
      };
      return opening;
    };
  }, (await module).url());
  await open();
  await page.waitForFunction(() => !!window.finishRead);
  await page.evaluate(() => window.finishRead());
  const cancelled = await read(page);
  assert.equal(cancelled.length, 8);
  check(cancelled[7], "document-open", "cancelled", "decoding", cancelled[7].attributes.durationBucket, null, "tab-closed");
  await expect(rows).toHaveCount(8);
  await expect(rows.first()).toContainText("Cancelled: tab-closed");

  // The archive decodes and the frame fits. Its overflowing children
  // exceed the raster budget inside the worker before it can reply.
  page = settings;
  await settings.keyboard.press("Escape");
  await open(overflow);
  await expect.poll(() => read(page)).toHaveLength(9);
  const raster = (await read(page)).at(-1);
  check(raster, "document-open", "failed", "preparing-render", raster.attributes.durationBucket, "render-failed");
  await open(unsupported);
  await expect.poll(() => read(page)).toHaveLength(10);
  const layout = (await read(page)).at(-1);
  check(layout, "document-open", "failed", "populating-page", layout.attributes.durationBucket, "layout-failed");
}
