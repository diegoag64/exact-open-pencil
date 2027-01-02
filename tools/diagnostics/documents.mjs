import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { checkFailure, events, failedOpen, failSaveCopy } from "./workspace.mjs";

const preparationName = "editor.preparation.finished";
const documentFailureName = "document.operation.failed";

export async function referenceOpenReports(page) {
  const reports = await page.evaluate(async () => {
    const reports = [];
    for (const durationMs of [50, 500, 2000, 10000, 35000]) {
      fixture.cancelReport();
      await fixture.diagnostics.clear();
      fixture.recordPreparationOutcome({
        kind: "document-open", outcome: "failed", terminalPhase: "decoding",
        failureCode: "decode-failed", cancellationReason: null, durationMs,
        subject: "PRIVATE_NAME.fig", detail: "PRIVATE_BODY",
      });
      fixture.recordDocumentFailure({
        operation: "open", format: "fig", errorName: "Error", errorCode: null, retryable: null,
        fileName: "PRIVATE_NAME.fig", message: "PRIVATE_BODY", stack: "PRIVATE_STACK",
      });
      reports.push((await fixture.preview()).preview);
    }
    fixture.cancelReport();
    return reports;
  });
  for (const report of reports) {
    assert.deepEqual(report.steps.map(step => step.name), [preparationName, documentFailureName]);
    assert.doesNotMatch(JSON.stringify(report), /PRIVATE_|installId|files/);
  }
  return new Map(reports.map(report => [report.steps[0].attributes.durationBucket, report]));
}

export async function referenceDocumentReport(page, operation) {
  const report = await page.evaluate(async operation => {
    fixture.cancelReport();
    await fixture.diagnostics.clear();
    const failure = {
      export: { format: "svg", errorName: "SecurityError", errorCode: "18" },
      import: { format: "svg", errorName: "Error", errorCode: null },
      save: { format: "fig", errorName: "QuotaExceededError", errorCode: "22" },
    }[operation];
    fixture.recordDocumentFailure({
      operation, ...failure, retryable: null,
      fileName: "PRIVATE_LAYER." + failure.format, message: "PRIVATE_DESTINATION", stack: "PRIVATE_STACK",
    });
    const { preview } = await fixture.preview();
    fixture.cancelReport();
    return preview;
  }, operation);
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
  return log.filter(event => event.name === documentFailureName);
}

async function checkDocumentReport(page, expect, reference, failures, capture) {
  const { steps, ...body } = reference;
  body.version = "0.0.0-exact";
  // The reference recorder uses a fixed clock. Match each local event's time.
  assert.deepEqual(failures.map(event => event.name), steps.map(step => step.name));
  const expected = steps.map((step, i) => ({ ...step, timestamp: new Date(failures[i].timestamp).toISOString() }));
  const dialog = page.getByRole("dialog", { name: "Local report preview" });
  const preview = dialog.getByTestId("report-preview");
  const open = page.getByRole("button", { name: "Local report preview" });
  await page.getByTestId("commands").click();
  await page.getByTestId("palette-settings").click();
  await open.click();
  await dialog.getByRole("textbox", { name: "What happened?" }).fill(body.note);
  await expect(preview).toBeVisible();
  await expect.poll(async () => JSON.parse(await preview.textContent()),
    { message: "Included report activity differs from the pinned preview" }).toEqual({ ...body, steps: expected });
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

async function dropSvg(page, files) {
  await page.getByLabel("Drawing", { exact: true }).evaluate((canvas, files) => {
    const dataTransfer = new DataTransfer();
    for (const [name, svg] of files) {
      dataTransfer.items.add(new File([svg], name, { type: "image/svg+xml" }));
    }
    const { left, top } = canvas.getBoundingClientRect();
    canvas.dispatchEvent(new DragEvent("drop", { dataTransfer, bubbles: true, composed: true,
      cancelable: true, clientX: left + 190, clientY: top + 160 }));
  }, files);
}

async function dropArtwork(page) {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 80">' +
    '<path id="PRIVATE_CONTENT" fill="#e97922" d="M10 65L50 10L90 65Z"/></svg>';
  await dropSvg(page, [["PRIVATE_LAYER.svg", svg]]);
}

async function reopenCopy(page) {
  await page.getByTestId("save").click();
  await page.locator('[data-dirty="false"][aria-busy="false"]').waitFor();
  await page.getByTestId("close").click();
  await page.getByTestId("recent-1").waitFor();
  await page.reload();
  await page.getByTestId("recent-1").click();
}

async function storedEdits(page) {
  return page.evaluate(async () => {
    function result(request) {
      return new Promise((resolve, reject) => {
        request.onerror = () => reject(request.error);
        request.onsuccess = () => resolve(request.result);
      });
    }
    const local = await result(indexedDB.open("pencil-local"));
    const recovery = await result(indexedDB.open("pencil-drafts"));
    try {
      const copies = await result(local.transaction("copies").objectStore("copies").getAllKeys());
      const records = recovery.transaction("records").objectStore("records");
      const [keys, values] = await Promise.all([result(records.getAllKeys()), result(records.getAll())]);
      const drafts = keys.flatMap((key, index) => JSON.parse(key)[0] === "draft"
        ? [{ key, bytes: Array.from(values[index]) }]
        : []);
      return { copies, drafts };
    } finally {
      local.close();
      recovery.close();
    }
  });
}

export async function exerciseOpenReport(context, origin, expect, references, capture, fault) {
  const page = await context.newPage();
  await page.goto(origin);
  await page.getByTestId("welcome-skip").click();
  await page.getByTestId("home-new-design").click();
  const design = page.locator("[data-revision]");
  const tabs = page.locator('button[data-testid^="tab-"]');
  const layers = page.locator(".layers button[data-layer]");
  const selection = layers.and(page.locator('[aria-pressed="true"]'));
  const layer = layers.filter({ hasText: /^PRIVATE_LAYER$/ });
  const artwork = ["PRIVATE_LAYER", "PRIVATE_CONTENT"];
  await page.locator('[data-revision="0"][aria-busy="false"]').waitFor();
  await dropArtwork(page);
  await expect(layers).toHaveText(artwork);
  const tabId = await tabs.and(page.locator('[aria-pressed="true"]')).getAttribute("data-testid");
  const layerId = await layer.getAttribute("data-layer");
  const draftKey = JSON.stringify(["draft", tabId.slice(4)]);
  const readDraft = async () => (await storedEdits(page)).drafts.find(draft => draft.key === draftKey);
  const draftChanged = async previous => {
    const draft = await readDraft();
    return !!draft && !Buffer.from(draft.bytes).equals(Buffer.from(previous.bytes));
  };
  await expect.poll(readDraft).toBeDefined();
  const artworkDraft = await readDraft();
  await expect(design).toHaveAttribute("aria-busy", "false");
  await page.getByRole("button", { name: /rectangle/i }).first().click();
  await expect(design).toHaveAttribute("data-revision", "2");
  await expect.poll(() => draftChanged(artworkDraft)).toBe(true);
  const rectangleDraft = await readDraft();
  await page.getByTestId("undo").click();
  await expect(design).toHaveAttribute("data-revision", "3");
  await layer.click();

  const checkArtwork = async () => {
    await expect(design).toHaveAttribute("data-nodes", "4");
    await expect(design).toHaveAttribute("data-dirty", "true");
    await expect(layers).toHaveText(artwork);
  };
  const checkEdit = async () => {
    await expect(tabs).toHaveCount(1);
    await expect(page.getByTestId(tabId)).toHaveAttribute("aria-pressed", "true");
    await checkArtwork();
    await expect(layer).toHaveAttribute("data-layer", layerId);
    await expect(selection).toHaveText("PRIVATE_LAYER");
    await expect(design).toHaveAttribute("data-revision", "3");
    await expect(design).toHaveAttribute("data-undo", "Drop files");
    await expect(design).toHaveAttribute("data-redo", "Create rectangle");
  };
  await checkEdit();
  await expect.poll(() => draftChanged(rectangleDraft)).toBe(true);
  const pending = await storedEdits(page);
  assert.deepEqual(pending.copies, []);
  assert.deepEqual(pending.drafts.map(draft => draft.key), [draftKey]);
  assert.deepEqual(pending.drafts[0].bytes.slice(0, 4), [80, 75, 3, 4]);

  await failedOpen(page);
  await expect(design).toHaveAttribute("aria-busy", "false");
  if (fault === "lost-draft") await amendStoredRecord(page, "pencil-drafts", "records", draftKey);
  await checkEdit();
  assert.deepEqual(await storedEdits(page), pending, "The draft changed after the failed open");

  await page.evaluate(() => navigator.locks.request("open-pencil-diagnostics", () => {}));
  const recorded = await events(page);
  const preparation = recorded.find(event => event.name === preparationName);
  const failure = recorded.find(event => event.name === documentFailureName);
  assert.equal(recorded.length, 2);
  assert(preparation && failure, "Both failed-open events must be recorded");
  const reference = references.get(preparation.attributes.durationBucket);
  assert(reference, "The preparation must use a pinned duration bucket");
  if (fault === "private-activity") {
    await amendStoredRecord(page, "open-pencil-diagnostics", "events", failure.id,
      { ...failure, attributes: { ...failure.attributes, message: "PRIVATE_BODY" } });
  }
  assert.doesNotMatch(JSON.stringify(await events(page)), /PRIVATE_/, "Private content in the local log");
  checkFailure(failure, "open", "Error", null);
  const { id, timestamp, ...step } = preparation;
  assert.match(id, /^[a-f0-9-]{36}$/);
  assert(Number.isFinite(timestamp));
  assert.deepEqual({ ...step, timestamp: reference.steps[0].timestamp }, reference.steps[0]);
  if (fault === "missing-activity")
    await amendStoredRecord(page, "open-pencil-diagnostics", "events", failure.id);
  await checkDocumentReport(page, expect, reference, [preparation, failure], capture);
  await checkEdit();
  assert.deepEqual(await storedEdits(page), pending, "The draft changed after report cancellation");
  const afterReport = await events(page);
  assert.deepEqual(afterReport, recorded);
  assert(!JSON.stringify(afterReport).includes(reference.note));

  await page.getByTestId("undo").click();
  await expect(layers).toHaveCount(0);
  await expect(design).toHaveAttribute("data-nodes", "2");
  await expect(page.getByTestId("undo")).toBeDisabled();
  await expect.poll(async () => (await storedEdits(page)).drafts).toEqual([]);
  await page.getByTestId("redo").click();
  await checkArtwork();
  await expect(layer).toHaveAttribute("data-layer", layerId);
  await expect(layer).toHaveAttribute("aria-pressed", "true");
  await expect(design).toHaveAttribute("data-revision", "5");
  await expect(design).toHaveAttribute("data-redo", "Create rectangle");
  await expect.poll(async () => (await storedEdits(page)).drafts.map(draft => draft.key)).toEqual([draftKey]);

  const acceptReload = dialog => dialog.accept();
  page.on("dialog", acceptReload);
  try { await page.reload(); }
  finally { page.off("dialog", acceptReload); }
  await expect(page.getByTestId(tabId)).toHaveAttribute("aria-pressed", "true");
  await checkArtwork();
  await expect.poll(async () => (await events(page)).filter(event => event.name === preparationName)
    .map(event => [event.attributes.kind, event.attributes.outcome])).toEqual([
    ["document-open", "failed"], ["recovery-restore", "completed"],
  ]);
  await layer.click();
  await checkTriangleExport(page);
  assert.deepEqual((await storedEdits(page)).copies, []);
  if (fault === "stray-request") {
    await page.evaluate(() => fetch("/reports", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: "{}",
    }));
  }
}

async function amendStoredRecord(page, database, storeName, key, replacement) {
  await page.evaluate(({ database, storeName, key, replacement }) => new Promise((resolve, reject) => {
    const request = indexedDB.open(database);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const transaction = db.transaction(storeName, "readwrite");
      transaction.oncomplete = () => { db.close(); resolve(); };
      transaction.onabort = () => { db.close(); reject(transaction.error); };
      const store = transaction.objectStore(storeName);
      if (replacement) store.put(replacement);
      else store.delete(key);
    };
  }), { database, storeName, key, replacement });
}

export async function exerciseEditReport(context, origin, expect, operation, reference, capture) {
  const page = await context.newPage();
  await page.goto(origin);
  await page.getByTestId("welcome-skip").click();
  await page.getByTestId("home-new-design").click();
  const design = page.locator("[data-revision]");
  const layers = page.locator(".layers button[data-layer]");
  const layer = layers.filter({ hasText: /^PRIVATE_LAYER$/ });
  const checkArtwork = async () => {
    await expect(design).toHaveAttribute("data-nodes", "4");
    await expect(layers).toHaveText(["PRIVATE_LAYER", "PRIVATE_CONTENT"]);
  };
  await page.locator('[data-revision="0"][aria-busy="false"]').waitFor();
  await dropArtwork(page);
  const selected = await layer.getAttribute("data-layer");
  const checkEdit = async () => {
    await checkArtwork();
    await expect(design).toHaveAttribute("data-revision", "1");
    await expect(design).toHaveAttribute("data-dirty", "true");
    await expect(design).toHaveAttribute("data-undo", "Drop files");
    await expect(design).toHaveAttribute("data-redo", "");
    await expect(layer).toHaveAttribute("data-layer", selected);
    await expect(layer).toHaveAttribute("aria-pressed", "true");
  };
  await checkEdit();

  let pending;
  if (operation === "save") {
    await failSaveCopy(page);
    pending = await storedEdits(page);
    assert.deepEqual(pending.copies, []);
    assert.equal(pending.drafts.length, 1);
    assert.deepEqual(pending.drafts[0].bytes.slice(0, 4), [80, 75, 3, 4]);
  } else {
    // A valid first file exposes partial commits if the second file fails.
    const circle = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20"><circle cx="10" cy="10" r="8"/></svg>';
    await dropSvg(page, [["PRIVATE_PARTIAL.svg", circle], ["PRIVATE_BAD.SVG", "<svg>PRIVATE_REJECTED"]]);
    await expect(page.locator("output.error")).toHaveText("MALFORMED_PAYLOAD");
  }
  await checkEdit();
  const failures = await read(page);
  assert.equal(failures.length, 1);
  if (operation === "save") checkFailure(failures[0], "save", "QuotaExceededError", "22");
  else checkFailure(failures[0], "import", "Error", null, "svg");
  await checkDocumentReport(page, expect, reference, failures, capture);
  await checkEdit();
  if (pending) assert.deepEqual(await storedEdits(page), pending);
  assert.deepEqual(await read(page), failures);
  assert(!JSON.stringify(await events(page)).includes(reference.note));

  await page.getByTestId("undo").click();
  await expect(layers).toHaveCount(0);
  await expect(design).toHaveAttribute("data-nodes", "2");
  await expect(page.getByTestId("undo")).toBeDisabled();
  await page.getByTestId("redo").click();
  await checkArtwork();
  await expect(layer).toHaveAttribute("data-layer", selected);
  await expect(layer).toHaveAttribute("aria-pressed", "true");
  await expect(design).toHaveAttribute("data-dirty", "true");
  await expect(page.getByTestId("redo")).toBeDisabled();
  await reopenCopy(page);
  await checkArtwork();
  await expect(design).toHaveAttribute("data-dirty", "false");
  if (pending) assert.deepEqual(await storedEdits(page), { copies: [1], drafts: [] });
  await layer.click();
  await checkTriangleExport(page);
  assert.deepEqual(await read(page), failures);
  assert(!JSON.stringify(await events(page)).includes(reference.note));
}

async function checkTriangleExport(page) {
  await page.locator(".add-export").click();
  await page.locator(".export-row select").selectOption("svg");
  const [download] = await Promise.all([page.waitForEvent("download"), page.locator(".run-export").click()]);
  const svg = await readFile(await download.path(), "utf8");
  assert.match(svg, /<path\b[^>]*d="M0 55L40 0L80 55L0 55Z"[^>]*fill="#e97922"/i);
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
    await dropSvg(page, [["PRIVATE_FILE.SVG", "<svg>PRIVATE_CONTENT"]]);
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
  await dropArtwork(page);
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
  await checkDocumentReport(page, expect, reference, [failed[2]], reportCapture);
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
  await reopenCopy(page);
  await expect(layer).toBeVisible();
  await expect(page.locator(".layers button").filter({ hasText: /^PRIVATE_CONTENT$/ })).toBeVisible();
  await layer.click();
  await expect(format).toHaveValue("svg");
  assert.equal(await exportSvg(), svg);
  assert.deepEqual(downloads, ["PRIVATE_LAYER.svg", "PRIVATE_LAYER.svg"]);
  assert.deepEqual(await read(page), failed);
  assert(!JSON.stringify(await events(page)).includes(reference.note));
}
