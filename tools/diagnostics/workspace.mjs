import assert from "node:assert/strict";

const preference = "open-pencil:diagnostics-enabled";
const retentionKey = "open-pencil:diagnostics-retention";
const toggle = page => page.getByRole("button", { name: "Local diagnostics", exact: true });
const rows = page => page.getByTestId("diagnostics-event");
const details = page => page.getByTestId("diagnostics-fields");
const more = page => page.getByRole("button", { name: "Show more", exact: true });

const cycle = [
  { category: "renderer", level: "debug", name: "renderer.sample", attributes: { frame: 1 } },
  { category: "ai", level: "info", name: "chat.completed", attributes: { finishReason: "stop" } },
  { category: "ai", level: "warning", name: "tool.completed",
    attributes: { tool: "get_selection", failed: true, durationMs: 12, mutates: false } },
  { category: "runtime", level: "error", name: "runtime.error",
    attributes: { errorName: "TypeError", source: "window" } },
];
export const mixedEvents = Array.from({ length: 96 }, (_, index) => ({
  ...cycle[index % cycle.length], timestamp: (index + 1) * 1000,
}));

// Exercise the pinned error recorder's 500-character message and 25-line,
// 4000-character stack limits with delimiters used by the compact row protocol.
const frames = ["    at drawLayer (scene.ts:42:9)", "    at paint (canvas.ts:18:6)",
  ...Array.from({ length: 21 }, (_, i) => `    at drawGroup (tree.ts:${84 + i}:5)`)];
export const longEvent = {
  id: "long-event", category: "runtime", level: "error", name: "runtime.error",
  timestamp: 100000, durationMs: 0, runId: "trace-42",
  attributes: {
    errorName: "TypeError",
    message: "Invalid layer | expected a shape\nReceived: ".padEnd(494, "group_42/child_03/") + " · end",
    stack: ["TypeError: Invalid layer | render", ...frames, "    at "].join("\n")
      .padEnd(3984, "x") + " (scene.ts:99:1)",
    retryable: false, errorCode: null,
  },
};

async function checkStats(page, expect, count, size, shown = Math.min(count, 20)) {
  const summary = `${count} events · ${size} KB`;
  const stats = page.getByTestId("diagnostics-stats");
  await expect(stats).toHaveText(summary);
  await expect(stats).toBeVisible();
  await expect(page.getByRole("button", { name: "Clear diagnostics", exact: true }))
    .toHaveAccessibleDescription(summary);
  await expect(rows(page)).toHaveCount(shown);
  if (shown < count) await expect(more(page)).toHaveAccessibleDescription(`${shown} of ${count}`);
  else await expect(more(page)).toHaveCount(0);
  if (!count) await expect(details(page)).toHaveCount(0);
}

export async function failedOpen(page) {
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
export async function events(page) {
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

// Use the same faults for the reference recorder and the published window.
export async function runtimeBurst(reference, native = false) {
  const failure = Object.assign(new TypeError("Cannot load https://example.test/app.js?q=PRIVATE_QUERY for PRIVATE_MAIL@example.test"), {
    code: 42, stack: "TypeError: Bearer PRIVATE_KEY\n    at draw (file:///Users/PRIVATE_USER/app.js:42:9)",
  });
  const provider = Object.assign(new Error("PRIVATE_PROMPT"), {
    name: "AI_InvalidPromptError", stack: "AI_InvalidPromptError: PRIVATE_PROMPT\n    at send (chat.js:2:4)",
  });
  const fallback = "password=PRIVATE_VALUE";
  for (let i = 0; i < 2; i++) {
    if (reference) {
      fixture.recordRuntimeError(failure, "window");
      fixture.recordRuntimeError(fallback, "window");
    } else {
      dispatchEvent(new ErrorEvent("error", { error: failure, message: "PRIVATE_UNUSED" }));
      dispatchEvent(new ErrorEvent("error", { message: fallback }));
    }
  }
  if (reference) return fixture.recordRuntimeError(provider, "rejection");
  dispatchEvent(new ErrorEvent("error", { message: "ResizeObserver loop completed with undelivered notifications." }));
  // Let the browser surface the rejection. Suppress its default console report in the test only.
  await new Promise(resolve => {
    window.addEventListener("unhandledrejection", event => {
      event.preventDefault();
      resolve();
    }, { once: true });
    Promise.reject(provider);
  });
  if (!native) await navigator.locks.request("open-pencil-diagnostics", () => {});
}

export function checkRuntime(log, appSession, appVersion) {
  assert.equal(log.length, 3);
  assert.doesNotMatch(JSON.stringify(log), /PRIVATE_/);
  const expected = {
    TypeError: { source: "window", errorCode: "42",
      message: "Cannot load https://example.test/app.js for [redacted]",
      stack: "TypeError: Bearer [redacted]\n    at draw (file:///Users/~/app.js:42:9)" },
    UnknownError: { source: "window", errorCode: null, message: "password=[redacted]", stack: null },
    AI_InvalidPromptError: { source: "rejection", errorCode: null, message: null,
      stack: "AI_InvalidPromptError: [redacted]\n    at send (chat.js:2:4)" },
  };
  for (const { id, timestamp, ...event } of log) {
    assert.match(id, /^[a-f0-9-]{36}$/);
    assert(Number.isFinite(timestamp));
    const { errorName } = event.attributes;
    assert.deepEqual(event, {
      name: "runtime.error", category: "runtime", level: "error",
      attributes: { errorName, ...expected[errorName], info: null, appSession, appVersion },
    });
    delete expected[errorName];
  }
  assert.deepEqual(expected, {});
}

export async function exerciseRuntime(context, origin, expect, capture) {
  const page = await context.newPage();
  await page.goto(origin);
  await page.getByTestId("welcome-skip").click();
  await page.clock.setFixedTime(new Date("2026-10-12T12:00:00Z"));
  await page.evaluate(runtimeBurst, false);
  const log = await events(page);
  const session = log[0]?.attributes.appSession;
  checkRuntime(log, session, "Exact port");
  assert.match(session, /^[a-f0-9-]{36}$/);
  const settings = await context.newPage();
  await settings.goto(origin);
  await settings.getByTestId("settings-open").click();
  await expect(rows(settings)).toHaveCount(3);
  await rows(settings).filter({ hasText: "TypeError" }).press("Enter");
  await expect(details(settings)).toContainText("Cannot load https://example.test/app.js for [redacted]");
  const stack = settings.getByTestId("diagnostics-stack");
  await expect(stack).toHaveText(log.find(e => e.attributes.errorName === "TypeError").attributes.stack);
  if (capture) {
    await details(settings).evaluate(element => element.scrollIntoView({ block: "center" }));
    await settings.screenshot({ path: capture });
  }
  await toggle(settings).click();
  await page.reload();
  // The static settings button can precede the workspace listeners.
  await page.locator("html[data-interface-scale]").waitFor({ state: "attached" });
  assert.equal(await page.evaluate(() => {
    let inspected = false;
    const error = new Error("PRIVATE_DISABLED");
    Object.defineProperty(error, "code", { get() { inspected = true; } });
    dispatchEvent(new ErrorEvent("error", { error }));
    return inspected;
  }), false);
  await page.evaluate(runtimeBurst, false);
  assert.deepEqual(await events(page), log);
  await toggle(settings).click();
  await page.evaluate(runtimeBurst, false);
  const resumed = (await events(page)).filter(event => event.attributes.appSession !== session);
  checkRuntime(resumed, resumed[0]?.attributes.appSession, "Exact port");
  assert.match(resumed[0].attributes.appSession, /^[a-f0-9-]{36}$/);
  await expect(rows(settings)).toHaveCount(6);

  await page.clock.setFixedTime(new Date("2026-10-12T12:00:02Z"));
  await page.evaluate(async () => {
    const report = error => dispatchEvent(new ErrorEvent("error", { error }));
    report("password=PRIVATE_CHANGED");
    report(Object.assign(new Error("PRIVATE_RESPONSE"), {
      name: "RequestError", code: -32603, stack: "PRIVATE_AGENT_STACK",
    }));
    report(Object.assign(new Error("x ".repeat(255)), {
      name: "PRIVATE_NAME@example.test", code: "token=PRIVATE_CODE",
      stack: "frame\n".repeat(26),
    }));
    await navigator.locks.request("open-pencil-diagnostics", () => {});
  });
  const all = await events(page);
  assert.equal(all.length, 9);
  assert.doesNotMatch(JSON.stringify(all), /PRIVATE_/);
  const attributes = all.map(event => event.attributes);
  assert.equal(attributes.filter(a => a.message === "password=[redacted]").length, 3);
  const agent = attributes.find(a => a.errorName === "RequestError");
  assert.equal(agent.message, null);
  assert.equal(agent.stack, null);
  const custom = attributes.find(a => a.errorName === "[redacted]");
  assert.equal(custom.errorCode, "token=[redacted]");
  assert.equal(custom.message, "x ".repeat(250));
  assert.equal(custom.stack, Array(25).fill("frame").join("\n"));
}

export async function failSaveCopy(page) {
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

export function checkFailure(event, operation, errorName, errorCode, format = "fig") {
  const { id, timestamp, ...body } = event;
  assert.match(id, /^[a-f0-9-]{36}$/);
  assert(Number.isFinite(timestamp));
  assert.deepEqual(body, {
    name: "document.operation.failed", category: "document", level: "error",
    attributes: { operation, format, errorName, errorCode, retryable: null },
  });
}

async function seedEvents(page, entries) {
  await page.evaluate(events => new Promise((resolve, reject) => {
    const request = indexedDB.open("open-pencil-diagnostics");
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const transaction = db.transaction("events", "readwrite");
      transaction.oncomplete = () => resolve();
      transaction.onabort = () => reject(transaction.error);
      for (const event of events.reverse()) transaction.objectStore("events").add(event);
      db.close();
    };
  }), entries);
}

async function retention(settings, writer, failure, expect, capture, pagingCapture) {
  const select = page => page.getByRole("combobox", { name: "Diagnostics retention", exact: true });
  const field = settings.getByRole("textbox", { name: "Diagnostics retention: Custom…" });
  const stored = () => settings.evaluate(key => localStorage.getItem(key), retentionKey);
  await expect(select(settings)).toHaveValue("500");
  await writer.getByTestId("settings-open").click();
  await select(settings).selectOption("1000");
  await expect(select(writer)).toHaveValue("1000");
  await settings.getByRole("button", { name: /Reset.*Diagnostics retention/ }).click();
  await expect(select(writer)).toHaveValue("500");

  // Seed the real schema with chronological events in reverse insertion order.
  // Use non-ASCII text to distinguish JSON length from encoded bytes. Evicting
  // event 53 changes the displayed size even when the count stays at 50.
  const initial = Array.from({ length: 102 }, (_, index) => ({
    ...failure, timestamp: (index + 1) * 1000, id: failure.id.slice(0, -3) + String(102 - index).padStart(3, "0"),
    sessionId: "検".repeat(index === 52 ? 1021 : 17),
  }));
  initial.at(-1).attributes = { ...failure.attributes, operation: "save" };
  await seedEvents(settings, initial);
  await select(settings).selectOption("100");
  await expect.poll(() => events(settings)).toEqual(initial.slice(-100));
  await checkStats(settings, expect, 100, 28);
  await checkStats(writer, expect, 100, 28);
  for (const count of [40, 60, 80, 100]) {
    await more(writer).click();
    await checkStats(writer, expect, 100, 28, count);
  }
  await checkStats(settings, expect, 100, 28);
  await select(settings).selectOption("custom");
  await expect(field).toBeFocused();
  await field.fill("50");
  await settings.getByRole("button", { name: /Reset.*Diagnostics retention/ }).click();
  await expect(select(writer)).toHaveValue("500");
  await expect(select(settings)).toHaveValue("500");
  // Wait for any pruning started by the field or reset before checking the log.
  await settings.evaluate(() => navigator.locks.request("open-pencil-diagnostics", () => {}));
  assert.deepEqual(await events(settings), initial.slice(-100));
  await select(settings).selectOption("100");
  await select(settings).selectOption("custom");
  for (const invalid of ["49", "20001", "50.5", "0x32", ""]) {
    await field.fill(invalid);
    await field.press("Enter");
    await expect(field).toHaveAccessibleDescription("Enter a whole number from 50 to 20000.");
    assert.equal(await stored(), "100");
  }
  await field.fill("20000");
  await field.press("Tab");
  const apply = settings.getByRole("button", { name: /Apply.*Diagnostics retention/ });
  await expect(apply).toBeFocused();
  assert.equal(await stored(), "100");
  await apply.press("Space");
  await expect.poll(stored).toBe("20000");
  assert.deepEqual(await events(settings), initial.slice(-100));
  await rejectPreference(settings, retentionKey);
  await field.fill("50");
  await field.press("Enter");
  await settings.getByTestId("retention-error").waitFor();
  assert.equal(await stored(), "20000");
  assert.deepEqual(await events(settings), initial.slice(-100));
  await settings.evaluate(() => {
    const remove = IDBObjectStore.prototype.delete;
    IDBObjectStore.prototype.delete = function (...args) {
      if (this.name !== "events") return remove.apply(this, args);
      IDBObjectStore.prototype.delete = remove;
      throw new DOMException("Denied", "SecurityError");
    };
  });
  await field.fill("50");
  await field.press("Enter");
  await settings.getByTestId("retention-prune-error").waitFor();
  await checkStats(settings, expect, 100, 28);
  await more(settings).click();
  await checkStats(settings, expect, 100, 28, 40);
  await expect(settings.getByTestId("retention-retry")).toBeVisible();
  assert.equal(await stored(), "50");
  assert.deepEqual(await events(settings), initial.slice(-100));
  await settings.reload();
  await settings.getByTestId("settings-open").click();
  await settings.getByTestId("retention-retry").click();
  await expect.poll(() => events(settings)).toEqual(initial.slice(-50));
  await expect(settings.getByTestId("retention-retry")).toBeHidden();
  await checkStats(settings, expect, 50, 15);
  await settings.reload();
  await settings.getByTestId("settings-open").click();
  await expect(field).toHaveValue("50");
  await expect(toggle(settings)).toHaveAttribute("aria-pressed", "false");
  assert.deepEqual(await events(settings), initial.slice(-50));
  await checkStats(settings, expect, 50, 15);
  await rows(settings).first().click();
  await expect(details(settings)).toContainText("operation: save");
  await settings.getByTestId("settings-clear-diagnostics").scrollIntoViewIfNeeded();
  if (capture) await settings.screenshot({ path: capture });
  await more(settings).press("Enter");
  await expect(rows(settings).nth(20)).toBeFocused();
  await checkStats(settings, expect, 50, 15, 40);
  await expect(details(settings)).toContainText("operation: save");
  await settings.getByTestId("settings-language").selectOption("fr");
  await expect(settings.getByRole("button", { name: "Afficher plus" })).toHaveAccessibleDescription("40 sur 50");
  await settings.getByTestId("settings-language").selectOption("en");
  await rows(settings).nth(38).click();
  await expect(details(settings)).toContainText("operation: open");
  if (pagingCapture) {
    await settings.getByTestId("settings-clear-diagnostics").scrollIntoViewIfNeeded();
    await details(settings).evaluate(element => element.scrollIntoView({ block: "nearest" }));
    await settings.screenshot({ path: pagingCapture });
  }
  await more(settings).click();
  await expect(rows(settings).nth(40)).toBeFocused();
  await checkStats(settings, expect, 50, 15, 50);
  const times = await settings.evaluate(events => {
    const clock = new Intl.DateTimeFormat("en", { timeStyle: "medium" });
    return events.reverse().map(event => clock.format(event.timestamp));
  }, initial.slice(-50));
  await expect(rows(settings)).toContainText(times);
  await expect(rows(settings).nth(38)).toHaveAttribute("aria-expanded", "true");
  await settings.keyboard.press("Escape");
  await settings.getByTestId("settings-open").click();
  await checkStats(settings, expect, 50, 15);
  await expect(details(settings)).toHaveCount(0);
  await rows(settings).first().click();
  await more(settings).press("Space");
  await checkStats(settings, expect, 50, 15, 40);
  await toggle(settings).click();
  await writer.keyboard.press("Escape");
  await failedOpen(writer);
  await expect.poll(async () => (await events(settings)).at(-2)?.timestamp).toBeGreaterThan(102000);
  await expect.poll(() => events(settings)).toHaveLength(50);
  const after = await events(settings);
  assert.deepEqual(after.slice(0, -2), initial.slice(-48));
  checkFailedOpen(after.slice(-2));
  await checkStats(settings, expect, 50, 14, 40);
  await expect(rows(settings).nth(2)).toHaveAttribute("aria-expanded", "true");
  await expect(details(settings)).toContainText("operation: save");

  await writer.getByTestId("settings-open").click();
  await checkStats(writer, expect, 50, 14);
  await more(writer).click();
  await rows(writer).nth(25).click();
  await writer.getByTestId("settings-clear-diagnostics").click();
  await writer.keyboard.press("Escape");
  await checkStats(writer, expect, 50, 14, 40);
  await rejectClear(writer);
  await writer.getByTestId("settings-clear-diagnostics").click();
  await writer.getByRole("button", { name: "Clear", exact: true }).click();
  await writer.getByTestId("diagnostics-clear-error").waitFor();
  await checkStats(writer, expect, 50, 14, 40);
  await more(writer).click();
  await checkStats(writer, expect, 50, 14, 50);
  await expect(writer.getByTestId("diagnostics-clear-error")).toBeVisible();
  await expect(rows(writer).nth(25)).toHaveAttribute("aria-expanded", "true");
  await writer.getByTestId("settings-clear-diagnostics").click();
  await writer.getByRole("button", { name: "Clear", exact: true }).click();
  await checkStats(writer, expect, 0, 1);
  await checkStats(settings, expect, 0, 1);
  assert.deepEqual(await events(settings), []);

  // Repopulate without remounting either panel. A retention commit refreshes both.
  await seedEvents(settings, initial.slice(-50));
  await select(settings).selectOption("100");
  await checkStats(settings, expect, 50, 15);
  await checkStats(writer, expect, 50, 15);
  await expect(details(settings)).toHaveCount(0);
  await expect(details(writer)).toHaveCount(0);
}

async function rejectClear(page) {
  await page.evaluate(() => {
    const clear = IDBObjectStore.prototype.clear;
    IDBObjectStore.prototype.clear = function () {
      if (this.name !== "events") return clear.call(this);
      IDBObjectStore.prototype.clear = clear;
      throw new DOMException("Denied", "SecurityError");
    };
  });
}

async function rejectPreference(page, preference) {
  await page.evaluate(key => {
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function (name, value) {
      if (name !== key) return write.call(this, name, value);
      Storage.prototype.setItem = write;
      throw new DOMException("Full", "QuotaExceededError");
    };
  }, preference);
}

// The pair can share a timestamp, in which case IndexedDB orders it by UUID.
function checkFailedOpen(pair) {
  const failure = pair.find(event => event.name === "document.operation.failed");
  checkFailure(failure, "open", "Error", null);
  const preparation = pair.find(event => event.name === "editor.preparation.finished");
  assert.equal(preparation.attributes.failureCode, "decode-failed");
  assert.doesNotMatch(JSON.stringify(pair), /PRIVATE_/);
  return failure;
}

export async function exerciseWorkspace(context, origin, expect, capture, retentionCapture, eventsCapture, pagingCapture, filtersCapture, stackCapture) {
  const page = await context.newPage();
  await page.goto(origin);
  await page.getByTestId("welcome-skip").click();
  await failedOpen(page);
  await expect.poll(() => events(page)).toHaveLength(2);
  const first = await events(page);
  const failure = checkFailedOpen(first);

  const settings = await context.newPage();
  await settings.goto(origin);
  await settings.getByTestId("settings-open").press("Enter");
  await expect(toggle(settings)).toHaveAttribute("aria-pressed", "true");
  await expect(toggle(settings)).toHaveAccessibleDescription("Keep recent technical events on this device.");
  const clear = settings.getByRole("button", { name: "Clear diagnostics", exact: true });
  await expect(clear).toBeEnabled();
  await checkStats(settings, expect, 2, 1);
  const open = settings.locator("#diagnostic-" + failure.id);
  await expect(open).toHaveAccessibleName(/Document operation failed.*Error/);
  await open.press("Enter");
  await expect(open).toHaveAttribute("aria-expanded", "true");
  await expect(open).toBeFocused();
  await expect(details(settings)).toHaveText("operation: open · format: fig · errorName: Error");
  await settings.getByTestId("settings-language").selectOption("fr");
  await expect(settings.getByTestId("diagnostics-stats")).toHaveText("2 événements · 1 Ko");
  await expect(open).toContainText("Échec de l’opération sur le document");
  const clock = await settings.evaluate(time =>
    new Intl.DateTimeFormat("fr", { timeStyle: "medium" }).format(time), failure.timestamp);
  await expect(open).toContainText(clock);
  await settings.getByTestId("settings-language").selectOption("en");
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
  await failSaveCopy(page);
  await expect.poll(() => events(page)).toHaveLength(3);
  const resumed = await events(page);
  assert.deepEqual(resumed.slice(0, 2), first);
  checkFailure(resumed[2], "save", "QuotaExceededError", "22");
  await checkStats(settings, expect, 3, 1);
  await expect(rows(settings).first()).toContainText("QuotaExceededError");
  await expect(open).toHaveAttribute("aria-expanded", "true");
  await expect(details(settings)).toContainText("operation: open");
  await open.press("Space");
  await expect(details(settings)).toHaveCount(0);

  await rejectPreference(settings, preference);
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
  await rows(settings).first().click();
  const saveFields = "operation: save · format: fig · errorName: QuotaExceededError · errorCode: 22";
  await expect(details(settings)).toHaveText(saveFields);
  if (eventsCapture) {
    await details(settings).evaluate(element => element.scrollIntoView({ block: "center" }));
    await settings.screenshot({ path: eventsCapture });
  }
  await clear.click();
  await expect(cancel).toBeFocused();
  await expect(dialog).toHaveAccessibleDescription("This removes locally stored diagnostic events from this device.");
  if (capture) await settings.screenshot({ path: capture });
  await settings.keyboard.press("Escape");
  await expect(clear).toBeFocused();
  await clear.press("Space");
  await cancel.click();
  await expect(clear).toBeFocused();
  await expect(details(settings)).toHaveText(saveFields);
  assert.deepEqual(await events(settings), resumed);

  await rejectClear(settings);
  await clear.click();
  await confirm.click();
  await settings.getByTestId("diagnostics-clear-error").waitFor();
  await checkStats(settings, expect, 3, 1);
  await expect(details(settings)).toHaveText(saveFields);
  assert.deepEqual(await events(settings), resumed);
  await clear.press("Enter");
  await settings.keyboard.press("Tab");
  await expect(confirm).toBeFocused();
  await settings.keyboard.press("Enter");
  await expect(clear).toBeFocused();
  await expect(clear).toBeDisabled();
  // The pinned panel measures the serialized list, including the empty brackets.
  await checkStats(settings, expect, 0, 1);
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
  await checkStats(settings, expect, 0, 1);
  await expect(clear).toBeDisabled();
  await toggle(settings).click();
  await settings.keyboard.press("Escape");
  await failedOpen(settings);
  await expect.poll(() => events(settings)).toHaveLength(2);
  await settings.getByTestId("settings-open").click();
  await clear.click();
  await confirm.click();
  await settings.getByText("Diagnostics cleared.", { exact: true }).waitFor();
  assert.deepEqual(await events(page), []);
  await checkStats(settings, expect, 0, 1);
  assert.equal(await page.evaluate(key => localStorage.getItem(key), preference), "true");
  assert.deepEqual(await savedCopy(page), copy);

  await settings.keyboard.press("Escape");
  await failedOpen(settings);
  await expect.poll(() => events(settings)).toHaveLength(2);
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
  await retention(settings, writer, failure, expect, retentionCapture, pagingCapture);
  await filters(settings, writer, expect, filtersCapture);
  await expandedDetails(settings, writer, expect, stackCapture);
  assert.deepEqual(await savedCopy(settings), copy);
}

async function expandedDetails(page, other, expect, capture) {
  await page.setViewportSize({ width: 390, height: 720 });
  await seedEvents(page, [longEvent]);
  await page.getByTestId("settings-diagnostics-retention").selectOption("100");
  const first = rows(page).first();
  await expect(first).toHaveId("diagnostic-long-event");
  const stack = page.getByTestId("diagnostics-stack");
  const fields = details(page);
  await expect(stack).toHaveCount(0);
  await first.press("Enter");
  await expect(first).toBeFocused();
  await expect(first).toHaveAttribute("aria-expanded", "true");
  const expected = `errorName: TypeError · message: ${longEvent.attributes.message} · retryable: false · durationMs: 0 · runId: trace-42`;
  await expect(fields).toBeVisible();
  assert.equal(await fields.textContent(), expected);
  await expect(stack).toBeVisible();
  assert.equal(await stack.textContent(), longEvent.attributes.stack);
  await expect(stack.getByText("at drawLayer", { exact: false })).toHaveCSS("white-space", "pre-wrap");
  await expect(stack).toHaveAccessibleName(/TypeError.*stack/);
  await expect(rows(page)).toHaveCount(20);
  await expect(other.getByTestId("diagnostics-stack")).toHaveCount(0);
  for (const region of [fields, stack]) {
    await page.keyboard.press("Tab");
    await expect(region).toBeFocused();
    await expect(region).toBeInViewport();
    assert(await region.evaluate(element => {
      const box = element.getBoundingClientRect();
      return box.left >= 0 && box.right <= innerWidth && element.scrollWidth <= element.clientWidth + 1 &&
        element.clientHeight <= 192 && element.scrollHeight > element.clientHeight;
    }));
    if (capture && region === stack) await page.screenshot({ path: capture });
    await page.keyboard.press("PageDown");
    await expect.poll(() => region.evaluate(element => element.scrollTop)).toBeGreaterThan(0);
    await page.keyboard.press("End");
    await expect.poll(() => region.evaluate(element =>
      element.scrollHeight - element.clientHeight - element.scrollTop)).toBeLessThan(2);
  }
  await page.keyboard.press("Shift+Tab");
  await expect(fields).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(first).toBeFocused();
  await first.press("Space");
  await expect(fields).toHaveCount(0);
  await expect(stack).toHaveCount(0);
  await first.click();
  await expect(stack).toBeVisible();
  await rows(page).nth(1).click();
  await expect(fields).toHaveText("errorName: TypeError · source: window");
  await expect(stack).toHaveCount(0);
  assert.deepEqual((await events(page)).at(-1), longEvent);
  console.log("PASS narrow fields, stack, keyboard scroll, collapse and stackless replacement");
}

async function filters(page, other, expect, capture) {
  const clear = page.getByTestId("settings-clear-diagnostics");
  await clear.click();
  await page.getByRole("button", { name: "Clear", exact: true }).click();
  await checkStats(page, expect, 0, 1);
  const log = mixedEvents.map((event, index) => ({ ...event, id: `mixed-${index}` }));
  await seedEvents(page, log);
  await page.getByTestId("settings-diagnostics-retention").selectOption("500");
  const stats = `96 events · ${Math.ceil(JSON.stringify(log).length / 1024)} KB`;
  await expect(page.getByTestId("diagnostics-stats")).toHaveText(stats);
  const problems = page.getByRole("button", { name: "Errors and warnings" });
  const all = page.getByRole("button", { name: "All", exact: true });
  const category = page.getByRole("combobox", { name: "Event category" });
  await expect(problems).toHaveAttribute("aria-pressed", "false");
  await expect(all).toHaveAttribute("aria-pressed", "true");
  const options = ["All categories", "Runtime", "AI", "Renderer"];
  const choices = category.locator("option:not([hidden]):not([disabled])");
  await expect(choices).toHaveText(options);
  const newest = log.slice().reverse();
  const issues = newest.filter((_, index) => index % 4 < 2);
  const warnings = newest.filter((_, index) => index % 4 === 1);
  async function check(matches, shown) {
    await expect(rows(page)).toHaveCount(shown);
    const ids = await rows(page).evaluateAll(nodes => nodes.map(node => node.id));
    assert.deepEqual(ids, matches.slice(0, shown).map(event => "diagnostic-" + event.id));
    if (shown < matches.length)
      await expect(more(page)).toHaveAccessibleDescription(`${shown} of ${matches.length}`);
    else await expect(more(page)).toHaveCount(0);
    await expect(clear).toHaveAccessibleDescription(stats);
  }
  await check(newest, 20);
  await expect(rows(page).nth(2)).toContainText("AI chat completed");
  await more(page).click();
  await check(newest, 40);
  await rows(page).first().click();
  await problems.press("Space");
  await expect(problems).toBeFocused();
  await expect(problems).toHaveAttribute("aria-pressed", "true");
  await check(issues, 20);
  await expect(rows(page).first()).toHaveAccessibleName(/Error: TypeError/);
  await expect(rows(page).first()).toHaveAttribute("aria-expanded", "true");
  await expect(choices).toHaveText(options);
  await more(page).click();
  await check(issues, 40);
  await category.selectOption("ai");
  await check(warnings, 20);
  await expect(details(page)).toHaveCount(0);
  await expect(rows(page).first()).toContainText("Tool failed: get_selection");
  await rows(page).first().click();
  await expect(details(page)).toContainText("failed: true");
  if (capture) {
    await details(page).evaluate(element => element.scrollIntoView({ block: "center" }));
    await page.screenshot({ path: capture });
  }
  await more(page).press("Enter");
  await check(warnings, 24);
  await expect(rows(page).nth(20)).toBeFocused();
  await page.getByTestId("settings-language").selectOption("fr");
  await expect(page.getByRole("button", { name: "Erreurs et avertissements" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("combobox", { name: "Catégorie de l’événement" })).toHaveValue("ai");
  await expect(rows(page)).toHaveCount(24);
  await page.getByTestId("settings-language").selectOption("en");
  await category.selectOption("renderer");
  await check([], 0);
  await expect(page.getByText("No events match these filters.")).toBeVisible();
  await expect(details(page)).toHaveCount(0);
  await expect(clear).toBeEnabled();
  await all.click();
  await check(newest.filter(event => event.category === "renderer"), 20);
  await category.selectOption("all");
  await check(newest, 20);
  await expect(more(other)).toHaveAccessibleDescription("20 of 96");
  assert.deepEqual(await events(page), log);
  console.log("PASS mixed event filters, reset, expansion, no matches and full log totals");
}
