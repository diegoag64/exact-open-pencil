import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { checkFailure, events } from "./workspace.mjs";

export async function checkReferenceDocuments(page) {
  const log = await page.evaluate(async () => {
    await fixture.diagnostics.clear();
    const failure = {
      operation: "import", format: "svg", errorName: "Error", errorCode: null, retryable: null,
      path: "/home/PRIVATE_USER/PRIVATE_FILE.svg", message: "PRIVATE_MESSAGE", stack: "PRIVATE_STACK",
    };
    fixture.recordDocumentFailure({ ...failure, operation: "open", format: "fig" });
    fixture.recordDocumentFailure(failure);
    fixture.recordDocumentFailure({ ...failure, operation: "export", format: "unknown" });
    fixture.recordDocumentFailure({ ...failure, format: "PRIVATE_FORMAT" });
    fixture.diagnosticsEnabled.value = false;
    fixture.recordDocumentFailure({ ...failure, operation: "open", format: "fig" });
    fixture.recordDocumentFailure(failure);
    fixture.recordDocumentFailure({ ...failure, operation: "export" });
    return fixture.diagnostics.recent().reverse();
  });
  assert.equal(log.length, 3);
  checkFailure(log[0], "open", "Error", null);
  checkFailure(log[1], "import", "Error", null, "svg");
  checkFailure(log[2], "export", "Error", null, "unknown");
}

async function read(page) {
  await page.evaluate(() => navigator.locks.request("open-pencil-diagnostics", () => {}));
  const log = await events(page);
  assert.doesNotMatch(JSON.stringify(log), /PRIVATE_/);
  return log.filter(event => event.name === "document.operation.failed");
}

export async function exerciseDocuments(context, origin, expect, capture) {
  const page = await context.newPage();
  await page.goto(origin);
  await page.getByTestId("welcome-skip").click();
  const design = async () => {
    await page.getByTestId("home-new-design").click();
    await page.locator('[data-revision="0"][aria-busy="false"]').waitFor();
  };
  await design();
  const drop = async () => {
    const canvas = page.locator("canvas[tabindex]:visible").first();
    await canvas.evaluate(element => {
      const dataTransfer = new DataTransfer();
      dataTransfer.items.add(new File(["<svg>PRIVATE_CONTENT"], "PRIVATE_FILE.SVG", { type: "image/svg+xml" }));
      element.dispatchEvent(new DragEvent("drop", { dataTransfer, bubbles: true, composed: true, cancelable: true }));
    });
    await expect(page.locator("output.error")).toHaveText("MALFORMED_PAYLOAD");
    await page.locator('[data-revision="0"][aria-busy="false"]').waitFor();
  };
  const run = page.locator(".run-export");
  const setupExport = async () => {
    await page.getByRole("button", { name: /rectangle/i }).first().click();
    await page.locator('[data-revision="1"][aria-busy="false"]').waitFor();
    await page.locator(".add-export").click();
    await expect(run).toBeEnabled();
  };
  const failExport = async () => {
    const revision = await page.locator("[data-revision]").getAttribute("data-revision");
    await page.evaluate(() => {
      const post = Worker.prototype.postMessage;
      window.inspected = false;
      Worker.prototype.postMessage = function (request, ...args) {
        if (request.op !== "export") return post.call(this, request, ...args);
        Worker.prototype.postMessage = post;
        const error = Object.assign(Error("PRIVATE_MESSAGE"), { code: "PRIVATE_CODE", stack: "PRIVATE_STACK" });
        Object.defineProperty(error, "name", { get() { window.inspected = true; return "PRIVATE_NAME"; } });
        throw error;
      };
    });
    await run.click();
    await expect(page.locator("output.error")).toHaveText("PRIVATE_MESSAGE");
    await expect(run).toBeEnabled();
    await expect(page.locator("[data-revision]")).toHaveAttribute("data-revision", revision);
  };
  await drop();
  await setupExport();
  await failExport();
  assert.equal(await page.evaluate(() => window.inspected), true);
  const initial = await read(page);
  assert.equal(initial.length, 2);
  checkFailure(initial[0], "import", "Error", null, "svg");
  checkFailure(initial[1], "export", "Error", null, "unknown");

  const settings = await context.newPage();
  await settings.goto(origin);
  await settings.getByTestId("settings-open").click();
  const rows = settings.getByTestId("diagnostics-event").filter({ hasText: "Document operation failed" });
  await expect(rows).toHaveCount(2);
  const fields = settings.getByTestId("diagnostics-fields");
  await rows.last().press("Enter");
  await expect(fields).toHaveText("operation: import · format: svg · errorName: Error");
  await rows.first().press("Enter");
  await expect(fields).toHaveText("operation: export · format: unknown · errorName: Error");
  const toggle = settings.getByTestId("settings-diagnostics");
  await toggle.click();
  await failExport();
  assert.equal(await page.evaluate(() => window.inspected), false);
  assert.deepEqual(await read(page), initial);
  await page.reload();
  await design();
  await drop();
  await setupExport();
  await failExport();
  assert.equal(await page.evaluate(() => window.inspected), false);
  assert.deepEqual(await read(page), initial);
  await toggle.click();

  const format = page.locator(".export-row select");
  await format.selectOption("svg");
  await expect(format).toHaveValue("svg");
  await expect(run).toBeEnabled();
  const revision = await page.locator("[data-revision]").getAttribute("data-revision");
  const downloads = [];
  page.on("download", download => downloads.push(download.suggestedFilename()));
  // Hold both possible replies until Cancel sends its worker message.
  for (const reply of [{ error: "PRIVATE_CANCELLED" }, {
    result: { data: "<svg/>", fileName: "PRIVATE_LATE.svg", mimeType: "image/svg+xml", warningSummary: [] },
  }]) {
    await page.evaluate(data => {
      const post = Worker.prototype.postMessage;
      Worker.prototype.postMessage = function (request, ...args) {
        if (request.op === "export") return;
        if (!request.cancelExport) return post.call(this, request, ...args);
        Worker.prototype.postMessage = post;
        this.onmessage({ data });
      };
    }, reply);
    await run.click();
    await page.locator(".cancel-export").click();
    await expect(run).toBeEnabled();
    assert.deepEqual(await read(page), initial);
  }

  await page.evaluate(() => {
    const click = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function () {
      HTMLAnchorElement.prototype.click = click;
      throw new DOMException("PRIVATE_DESTINATION", "SecurityError");
    };
  });
  await run.click();
  await expect(page.locator("output.error")).toHaveText("PRIVATE_DESTINATION");
  const failed = await read(page);
  assert.equal(failed.length, 3);
  checkFailure(failed[2], "export", "SecurityError", "18", "svg");
  const [download] = await Promise.all([page.waitForEvent("download"), run.click()]);
  assert.match(await readFile(await download.path(), "utf8"), /<svg/);
  assert.deepEqual(downloads, [download.suggestedFilename()]);
  assert.doesNotMatch(download.suggestedFilename(), /PRIVATE_/);
  await expect(page.locator("[data-revision]")).toHaveAttribute("data-revision", revision);
  assert.deepEqual(await read(page), failed);
  await expect(rows).toHaveCount(3);
  await rows.first().press("Enter");
  await expect(fields).toHaveText("operation: export · format: svg · errorName: SecurityError · errorCode: 18");
  if (capture) {
    await fields.evaluate(element => element.scrollIntoView({ block: "center" }));
    await settings.screenshot({ path: capture });
  }
}
