import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { checkFailure, events } from "./workspace.mjs";

export async function referenceExportReport(page) {
  const report = await page.evaluate(async () => {
    fixture.cancelReport();
    await fixture.diagnostics.clear();
    fixture.recordDocumentFailure({
      operation: "export", format: "svg", errorName: "SecurityError", errorCode: "18", retryable: null,
      fileName: "PRIVATE_LAYER.svg", message: "PRIVATE_DESTINATION", stack: "PRIVATE_STACK",
    });
    const { preview } = await fixture.preview();
    fixture.cancelReport();
    return preview;
  });
  assert.equal(report.steps.length, 1);
  assert.doesNotMatch(JSON.stringify(report), /PRIVATE_|installId|files/);
  return report;
}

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

async function checkExportReport(page, expect, reference, failure, capture) {
  const { steps, ...body } = reference;
  body.version = "0.0.0-exact";
  // The reference recorder uses a fixed clock. Match the local event's time.
  const step = { ...steps[0], timestamp: new Date(failure.timestamp).toISOString() };
  const dialog = page.getByRole("dialog", { name: "Local report preview" });
  const preview = dialog.getByTestId("report-preview");
  const open = page.getByRole("button", { name: "Local report preview" });
  await page.getByTestId("commands").click();
  await page.getByTestId("palette-settings").click();
  await open.click();
  await dialog.getByRole("textbox", { name: "What happened?" }).fill(body.note);
  await expect(preview).toBeVisible();
  await expect.poll(async () => JSON.parse(await preview.textContent())).toEqual({ ...body, steps: [step] });
  assert.doesNotMatch(await dialog.textContent(), /PRIVATE_|appSession|installId/);
  if (capture) await page.screenshot({ path: capture });
  await dialog.getByRole("button", { name: "Include recent activity" }).click();
  await expect.poll(async () => JSON.parse(await preview.textContent())).toEqual(body);
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByTestId("report-preview")).toHaveCount(0);
  await expect(open).toBeFocused();
  await page.getByTestId("app-settings-done").click();
  await expect(page.getByTestId("settings")).toBeHidden();
}

export async function exerciseDocuments(context, origin, expect, reference, capture, reportCapture) {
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
  await page.getByRole("button", { name: /rectangle/i }).first().click();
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
  const layer = page.locator(".layers button").filter({ hasText: /^PRIVATE_LAYER$/ });
  await page.getByLabel("Drawing", { exact: true }).evaluate(canvas => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 80">' +
      '<path id="PRIVATE_CONTENT" fill="#e97922" d="M10 65L50 10L90 65Z"/></svg>';
    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(new File([svg], "PRIVATE_LAYER.svg", { type: "image/svg+xml" }));
    const { left, top } = canvas.getBoundingClientRect();
    canvas.dispatchEvent(new DragEvent("drop", { dataTransfer, bubbles: true, composed: true,
      cancelable: true, clientX: left + 190, clientY: top + 160 }));
  });
  await expect(layer).toHaveAttribute("aria-pressed", "true");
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
  await checkExportReport(page, expect, reference, failed[2], reportCapture);
  await expect(page.locator("[data-revision]")).toHaveAttribute("data-dirty", "true");
  await expect(layer).toHaveAttribute("aria-pressed", "true");
  const exportSvg = async () => {
    const [download] = await Promise.all([page.waitForEvent("download"), run.click()]);
    return readFile(await download.path(), "utf8");
  };
  const svg = await exportSvg();
  assert.match(svg, /<svg/);
  assert.match(svg, /<path\b/);
  assert.match(svg, /#e97922/i);
  assert.deepEqual(downloads, ["PRIVATE_LAYER.svg"]);
  await expect(page.locator("[data-revision]")).toHaveAttribute("data-revision", revision);
  await expect(page.locator("[data-revision]")).toHaveAttribute("data-dirty", "true");
  assert.deepEqual(await read(page), failed);
  await expect(rows).toHaveCount(3);
  await rows.first().press("Enter");
  await expect(fields).toHaveText("operation: export · format: svg · errorName: SecurityError · errorCode: 18");
  if (capture) {
    await fields.evaluate(element => element.scrollIntoView({ block: "center" }));
    await settings.screenshot({ path: capture });
  }
  await page.getByTestId("save").click();
  await page.locator('[data-dirty="false"][aria-busy="false"]').waitFor();
  await page.getByTestId("close").click();
  await page.getByTestId("recent-1").waitFor();
  await page.reload();
  await page.getByTestId("recent-1").click();
  await expect(layer).toBeVisible();
  await expect(page.locator(".layers button").filter({ hasText: /^PRIVATE_CONTENT$/ })).toBeVisible();
  await layer.click();
  await expect(format).toHaveValue("svg");
  assert.equal(await exportSvg(), svg);
  assert.deepEqual(downloads, ["PRIVATE_LAYER.svg", "PRIVATE_LAYER.svg"]);
  assert.deepEqual(await read(page), failed);
  assert(!JSON.stringify(await events(page)).includes(reference.note));
}
