import assert from "node:assert/strict";

const preference = "open-pencil:diagnostics-enabled";
const toggle = page => page.getByRole("button", { name: "Local diagnostics", exact: true });

async function failedOpen(page) {
  const chooser = page.waitForEvent("filechooser");
  await page.getByTestId("open").click();
  await (await chooser).setFiles({
    name: "PRIVATE_NAME.fig", mimeType: "application/octet-stream", buffer: Buffer.from("PRIVATE_BODY"),
  });
  await page.locator("output.error").filter({ hasText: "Could not open FIG" }).waitFor();
}

// Pause a different tab after accepting an event but before its first write.
async function delayRecorder(page) {
  await page.evaluate(() => {
    const open = IDBFactory.prototype.open;
    IDBFactory.prototype.open = function (...args) {
      const request = open.apply(this, args);
      if (args[0] !== "open-pencil-diagnostics") return request;
      IDBFactory.prototype.open = open;
      const listen = request.addEventListener.bind(request);
      request.addEventListener = (type, handler, options) => {
        if (type !== "success") return listen(type, handler, options);
        listen(type, event => {
          window.resumeRecorder = () => handler.call(request, event);
        }, options);
      };
      return request;
    };
    window.recorded = new Promise(resolve => {
      const put = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = function (...args) {
        if (this.name === "events") {
          IDBObjectStore.prototype.put = put;
          this.transaction.addEventListener("complete", () => resolve());
        }
        return put.apply(this, args);
      };
    });
  });
  await failedOpen(page);
  await page.waitForFunction(() => !!window.resumeRecorder);
}

// Read the public database shape independently of the recorder. Don't create
// an empty database before the workspace has had a chance to install its schema.
async function events(page) {
  return page.evaluate(async () => {
    const name = "open-pencil-diagnostics";
    if (!(await indexedDB.databases()).some(db => db.name === name)) return [];
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(name);
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const db = request.result;
        const read = db.transaction("events").objectStore("events").index("by-timestamp").getAll();
        read.onsuccess = () => resolve(read.result);
        read.onerror = () => reject(read.error);
        db.close();
      };
    });
  });
}

async function savedCopy(page) {
  return page.evaluate(async () => {
    const file = await new Promise((resolve, reject) => {
      const request = indexedDB.open("pencil-local");
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const db = request.result;
        const read = db.transaction("copies").objectStore("copies").get(1);
        read.onsuccess = () => resolve(read.result);
        read.onerror = () => reject(read.error);
        db.close();
      };
    });
    return { name: file.name, bytes: Array.from(new Uint8Array(await file.arrayBuffer())) };
  });
}

function checkFailure(event, operation, errorName, errorCode) {
  const { id, timestamp, ...body } = event;
  assert.match(id, /^[a-f0-9-]{36}$/);
  assert(Number.isFinite(timestamp));
  assert.deepEqual(body, {
    name: "document.operation.failed", category: "document", level: "error",
    attributes: { operation, format: "fig", errorName, errorCode, retryable: null },
  });
}

export async function exerciseWorkspace(context, origin, expect, capture) {
  const page = await context.newPage();
  await page.goto(origin);
  await page.getByTestId("welcome-skip").click();
  await failedOpen(page);
  await expect.poll(() => events(page)).toHaveLength(1);
  const first = await events(page);
  checkFailure(first[0], "open", "Error", null);

  const settings = await context.newPage();
  await settings.goto(origin);
  await settings.getByTestId("settings-open").press("Enter");
  await expect(toggle(settings)).toHaveAttribute("aria-pressed", "true");
  await expect(toggle(settings)).toHaveAccessibleDescription("Keep recent technical events on this device.");
  const clear = settings.getByRole("button", { name: "Clear diagnostics", exact: true });
  await expect(clear).toBeEnabled();
  await page.getByTestId("settings-open").click();
  await toggle(settings).click();
  await expect(toggle(page)).toHaveAttribute("aria-pressed", "false");
  assert.equal(await page.evaluate(key => localStorage.getItem(key), preference), "false");
  await page.reload();
  await page.getByTestId("settings-open").click();
  await expect(toggle(page)).toHaveAttribute("aria-pressed", "false");
  await page.keyboard.press("Escape");
  await failedOpen(page);
  assert.deepEqual(await events(page), first);

  await toggle(settings).press("Space");
  await expect(toggle(settings)).toBeFocused();
  await expect(toggle(settings)).toHaveAttribute("aria-pressed", "true");
  await page.getByTestId("home-new-design").click();
  await page.locator('[data-revision="0"][aria-busy="false"]').waitFor();
  await page.evaluate(() => {
    const add = IDBObjectStore.prototype.add;
    IDBObjectStore.prototype.add = function (...args) {
      if (this.name !== "copies") return add.apply(this, args);
      IDBObjectStore.prototype.add = add;
      throw new DOMException("PRIVATE_WRITE", "QuotaExceededError");
    };
  });
  await page.getByTestId("save").click();
  await page.locator("output.error").filter({ hasText: "PRIVATE_WRITE" }).waitFor();
  await expect.poll(() => events(page)).toHaveLength(2);
  const resumed = await events(page);
  assert.deepEqual(resumed[0], first[0]);
  checkFailure(resumed[1], "save", "QuotaExceededError", "22");

  await settings.evaluate(key => {
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function (name, value) {
      if (name !== key) return write.call(this, name, value);
      Storage.prototype.setItem = write;
      throw new DOMException("Full", "QuotaExceededError");
    };
  }, preference);
  await toggle(settings).press("Enter");
  await expect(toggle(settings)).toHaveAttribute("aria-pressed", "false");
  await settings.getByTestId("diagnostics-error").waitFor();
  await settings.getByTestId("app-settings-done").click();
  await failedOpen(settings);
  assert.deepEqual(await events(settings), resumed);

  await page.getByRole("button", { name: /rectangle/i }).first().click();
  await page.locator('[data-dirty="true"][aria-busy="false"]').waitFor();
  await page.getByTestId("save").click();
  await page.locator('[data-dirty="false"][aria-busy="false"]').waitFor();
  const copy = await savedCopy(page);
  assert.deepEqual(copy.bytes.slice(0, 4), [80, 75, 3, 4]);

  await settings.reload();
  await settings.getByTestId("settings-open").click();
  await toggle(settings).click();
  await expect(toggle(settings)).toHaveAttribute("aria-pressed", "false");
  const dialog = settings.getByRole("dialog", { name: "Clear diagnostics" });
  const cancel = dialog.getByRole("button", { name: "Cancel" });
  const confirm = dialog.getByRole("button", { name: "Clear", exact: true });
  await clear.click();
  await expect(cancel).toBeFocused();
  await expect(dialog).toHaveAccessibleDescription("This removes locally stored diagnostic events from this device.");
  if (capture) await settings.screenshot({ path: capture });
  await settings.keyboard.press("Escape");
  await expect(clear).toBeFocused();
  await clear.press("Space");
  await cancel.click();
  await expect(clear).toBeFocused();
  assert.deepEqual(await events(settings), resumed);

  await settings.evaluate(() => {
    const clear = IDBObjectStore.prototype.clear;
    IDBObjectStore.prototype.clear = function () {
      if (this.name !== "events") return clear.call(this);
      IDBObjectStore.prototype.clear = clear;
      throw new DOMException("Denied", "SecurityError");
    };
  });
  await clear.click();
  await confirm.click();
  await settings.getByTestId("diagnostics-clear-error").waitFor();
  assert.deepEqual(await events(settings), resumed);
  await clear.press("Enter");
  await settings.keyboard.press("Tab");
  await expect(confirm).toBeFocused();
  await settings.keyboard.press("Enter");
  await expect(clear).toBeFocused();
  await expect(clear).toBeDisabled();
  await settings.getByText("Diagnostics cleared.", { exact: true }).waitFor();
  assert.deepEqual(await events(settings), []);
  await clear.press("Enter");
  await expect(dialog).toBeHidden();

  await settings.reload();
  assert.equal(await settings.evaluate(key => localStorage.getItem(key), preference), "false");
  assert.deepEqual(await savedCopy(settings), copy);
  await failedOpen(settings);
  assert.deepEqual(await events(settings), []);
  await settings.getByTestId("settings-open").click();
  await expect(clear).toBeDisabled();
  await toggle(settings).click();
  await settings.keyboard.press("Escape");
  await failedOpen(settings);
  await expect.poll(() => events(settings)).toHaveLength(1);
  await settings.getByTestId("settings-open").click();
  await clear.click();
  await confirm.click();
  await settings.getByText("Diagnostics cleared.", { exact: true }).waitFor();
  assert.deepEqual(await events(page), []);
  assert.equal(await page.evaluate(key => localStorage.getItem(key), preference), "true");
  assert.deepEqual(await savedCopy(page), copy);

  await settings.keyboard.press("Escape");
  await failedOpen(settings);
  await expect.poll(() => events(settings)).toHaveLength(1);
  const writer = await context.newPage();
  await writer.goto(origin);
  await delayRecorder(writer);
  await settings.getByTestId("settings-open").click();
  await toggle(settings).click();
  await expect(toggle(settings)).toHaveAttribute("aria-pressed", "false");
  await clear.click();
  await confirm.click();
  // Wait for either a queued clear or the old premature success, without a timer.
  await settings.waitForFunction(async () =>
    document.body.innerText.includes("Diagnostics cleared.") ||
    (await navigator.locks.query()).pending.some(lock => lock.name === "open-pencil-diagnostics"));
  await writer.evaluate(() => {
    window.resumeRecorder();
    return window.recorded;
  });
  await settings.getByText("Diagnostics cleared.", { exact: true }).waitFor();
  assert.deepEqual(await events(settings), []);
  assert.equal(await writer.evaluate(key => localStorage.getItem(key), preference), "false");
}
