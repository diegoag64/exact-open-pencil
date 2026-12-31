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
  if (capture) await settings.screenshot({ path: capture });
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
}
