// LLP 0404 reference inventory and optional published workspace replay.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFile, readdir } from "node:fs/promises";
import { resolve } from "node:path";
import { checkReferenceChat, exerciseChat } from "./diagnostics/chat.mjs";
import {
  checkReferenceDocuments, exerciseDocuments, exerciseEditReport, exerciseOpenReport,
  referenceDocumentReport, referenceOpenReports,
} from "./diagnostics/documents.mjs";
import { checkReferencePreparations, exercisePreparations } from "./diagnostics/preparation.mjs";
import { checkReferenceReport, exerciseReport } from "./diagnostics/report.mjs";
import { exerciseRuntime, exerciseWorkspace, longEvent, mixedEvents, runtimeBurst, checkRuntime } from "./diagnostics/workspace.mjs";

const source = resolve(".parity/source");
const ledger = JSON.parse(await readFile("tools/parity/ledger.json"));
assert.equal((await readFile(source + "/.reference-revision", "utf8")).trim(), ledger.source);
const { build } = await import(source + "/node_modules/esbuild/lib/main.js");
const { chromium, webkit, expect } = await import(source + "/node_modules/@playwright/test/index.mjs");
const origin = "http://127.0.0.1";
const timestamp = "2026-10-12T12:00:00.000Z";
const reportId = "12345678-1234-4123-8123-123456789abc";
const upload = "/reports/" + reportId + "/files/document.fig";

// Keep the real preference store, consent, recorder, report dialog and Hono client.
// Narrow renderer dependencies to the constants the store consumes.
const substitutes = {
  "@open-pencil/core": `
    export * from "./packages/core/src/editor/preferences.ts";
    export * from "./packages/core/src/editor/tool-registry.ts";`,
  "@open-pencil/core/canvas": 'export * from "./packages/core/src/canvas/labels/title/types.ts"',
  "@open-pencil/core/constants": 'export * from "./packages/core/src/constants.ts"',
  "@open-pencil/vue/primitives/Toolbar": 'export * from "./packages/vue/src/primitives/Toolbar/context.ts"',
  "@open-pencil/vue/i18n": `
    export const locale = { get: () => "en" };
    export const messageStores = { diagnostics: { get: () => ({}) } };`,
  "@/app/feedback/client": `
    import { createFeedbackClient } from "@open-pencil/feedback/client";
    export const feedback = createFeedbackClient({ origin: location.origin });`,
  "@/app/shell/ui": "export const toast = { info() {} }; export const openExternalLink = url => window.links.push(url)",
  "@/app/cloud/integration": "export const officialCloudSignedIn = { value: false }",
  "@/app/document/recovery/session": 'export const recoverySessionId = "fixture"',
  "@/app/tabs": "export const showsDocument = () => true",
  "@/app/editor/active-store": "export const useActiveEditorStoreRef = () => ({ value: { graph: {}, state: {} } })",
  "@open-pencil/core/io/formats/fig": `
    export async function exportFigFile(graph, options) {
      window.exports.push(options.documentName);
      return new Uint8Array([1, 2, 3]);
    }`,
  "@/constants": 'export const IS_BROWSER = true, IS_TAURI = "__TAURI_INTERNALS__" in window',
  "@tauri-apps/plugin-os": 'export const platform = () => "macos", arch = () => "aarch64"',
};

async function bundle(prod, flag) {
  const result = await build({
    stdin: { contents: await readFile("tools/diagnostics/fixture.mjs", "utf8"), resolveDir: source },
    absWorkingDir: source, bundle: true, write: false, globalName: "fixture",
    alias: { "@": "./src", "diagnostic-error": "./src/app/diagnostics/error.ts",
      "diagnostics-tool": resolve("engine/diagnostics-tool.mjs") },
    define: {
      "import.meta.env.PROD": String(prod),
      "import.meta.env.VITE_OPENPENCIL_FEEDBACK": JSON.stringify(flag),
      __OPENPENCIL_APP_VERSION__: '"0.19.0-beta.2"',
      __OPENPENCIL_DONATION_URL__: '"https://example.test/donate"',
    },
    plugins: [{
      name: "fixture",
      setup(builder) {
        builder.onResolve({ filter: /^@/ }, ({ path }) => {
          if (Object.hasOwn(substitutes, path)) return { path, namespace: "fixture" };
        });
        builder.onLoad({ filter: /.*/, namespace: "fixture" }, ({ path }) => ({
          contents: substitutes[path], resolveDir: source,
        }));
      },
    }],
  });
  return result.outputFiles[0].text;
}

const campaign = {
  id: "sample", kind: "donation", placement: "prompt",
  content: { en: { title: "Test", body: "Local fixture" } },
  timing: { repeatAfterDays: 30, afterActionDays: null },
};

function checkPrivacy(value) {
  assert.doesNotMatch(JSON.stringify(value), /PRIVATE_/);
}

async function installSink(context, publication) {
  const requests = [];
  const errors = [];
  const assets = publication ? new Set(await readdir(publication, { recursive: true })) : null;
  context.on("weberror", event => errors.push(event.error().message));
  await context.route("**/*", async route => {
    const request = route.request();
    const url = request.url();
    // WebKit routes the FIG worker's in-memory blob reads here too.
    if (assets && request.method() === "GET" && url.startsWith("blob:" + origin + "/"))
      return route.continue();
    if (assets && request.method() === "GET" && url.startsWith(origin + "/")) {
      const file = url.slice(origin.length + 1) || "index.html";
      if (assets.has(file)) return route.fulfill({ path: resolve(publication, file) });
    }
    if (!assets && url === origin + "/" && request.method() === "GET") {
      return route.fulfill({
        contentType: "text/html", body: "<!doctype html><title>Local fixture</title>",
        headers: { "Content-Security-Policy": "connect-src 'self'" },
      });
    }
    if (request.method() === "PUT" && url === origin + upload) {
      requests.push({ path: upload, bytes: [...request.postDataBuffer()] });
      return route.fulfill({ status: 204 });
    }
    if (request.method() !== "POST" || !["/ping", "/ingest", "/reports"].some(path => url === origin + path)) {
      errors.push("unexpected request");
      return route.abort();
    }
    const path = new URL(url).pathname;
    requests.push({ path, body: request.postDataJSON() });
    if (path === "/reports") {
      return route.fulfill({ status: 201, json: { reportId, uploadToken: "fixture" } });
    }
    return route.fulfill({ json: { campaigns: [campaign, { id: "bad" }] } });
  });
  return { requests, errors };
}

function browserAgent(engine) {
  return "Mozilla/5.0 (Macintosh) " + (engine === chromium ? "Chrome/159.0" : "Version/27.2 Safari/605.1");
}

async function localPage(browser, script, blocked) {
  const page = await browser.newPage({
    serviceWorkers: "block", locale: "en-US", userAgent: browserAgent(browser.browserType()),
  });
  const { requests, errors } = await installSink(page.context());
  await page.clock.setFixedTime(new Date(timestamp));
  await page.goto(origin);
  await page.evaluate(blocked => {
    window.links = [];
    window.exports = [];
    document.addEventListener("securitypolicyviolation", () => { throw Error("blocked external connection"); });
    if (blocked) window.__TAURI_INTERNALS__ = {
      async invoke(command) {
        window.command = command;
        if (blocked === "failure") throw Error("unavailable");
        return true;
      },
    };
  }, blocked);
  await page.addScriptTag({ content: script });
  assert.deepEqual(errors, []);
  return { page, requests, errors };
}

async function exercise(browser, script, scenario) {
  const { page, requests, errors } = await localPage(browser, script, scenario.blocked);
  const defaults = await page.evaluate(() => fixture.defaults());
  if (scenario.blocked) assert.equal(await page.evaluate(() => window.command), "sharing_disabled_by_env");
  const allowed = scenario.official && !scenario.blocked;
  assert.deepEqual(defaults, {
    diagnostics: true, usage: true, retention: 500,
    sharing: { dailyPing: true, usageStats: "unset" },
    state: { installId: null, lastPingDay: null, pingDays: 0 },
    prompt: allowed ? "welcome" : null, reports: scenario.official,
  });
  const { log, scrubbed } = await page.evaluate(() => fixture.localLog());
  checkPrivacy({ log, scrubbed });
  const steps = log.events.map(({ name, category, level, timestamp, attributes }) => ({
    name, category, level, timestamp: new Date(timestamp).toISOString(), attributes,
  }));
  // IndexedDB orders ties on our fixed clock by a random key.
  const byEvent = (a, b) => a.name.localeCompare(b.name)
    || a.attributes.operation?.localeCompare(b.attributes.operation);
  assert.deepEqual(steps.sort(byEvent), [
    ...["open", "save"].map(operation => ({
      name: "document.operation.failed", category: "document", level: "error", timestamp,
      attributes: { operation, format: "fig", errorName: "TypeError", errorCode: null, retryable: false },
    })),
    {
      name: "model.step.completed", category: "ai", level: "info", timestamp,
      attributes: {
        provider: "openai", model: "fixture", inputTokens: 8, outputTokens: 2,
        cacheReadTokens: null, cacheWriteTokens: null,
      },
    },
  ]);
  assert.deepEqual(requests, []);

  const result = await page.evaluate(options => fixture.share(options), scenario);
  assert.equal(result.prompt, allowed && scenario.consent === undefined ? "prompt" : null);
  assert.deepEqual(await page.evaluate(() => window.links), ["https://example.test/donate"]);
  const ping = allowed && scenario.dailyPing !== false;
  const granted = scenario.regrant || (scenario.consent && !scenario.revoke);
  const usage = allowed && granted;
  const expected = [];
  const buildFields = scenario.blocked ? {
    app: "desktop", platform: "macos", arch: "arm64", version: "0.19.0-beta.2", browser: "unknown",
  } : {
    app: "web", platform: "macos", arch: "unknown", version: "0.19.0-beta.2",
    browser: browser.browserType() === chromium ? "chrome" : "safari",
  };
  if (ping) {
    expected.push({ path: "/ping", body: {
      ...buildFields, pingDays: "1", enteredStep: true,
      usageStats: granted ? "granted" : scenario.consent === undefined ? "unset" : "denied",
    } });
  }
  if (scenario.consent) assert.match(result.initialId, /^[0-9a-f]{32}$/);
  const installId = granted ? result.state.installId : null;
  if (scenario.regrant) {
    assert.match(installId, /^[0-9a-f]{32}$/);
    assert.notEqual(installId, result.initialId);
  } else if (granted) assert.equal(installId, result.initialId);
  assert.deepEqual(result.state, {
    installId, pingDays: ping ? 1 : 0, lastPingDay: ping ? timestamp.slice(0, 10) : null,
  });
  if (usage) {
    const events = [
      { name: "usage_stats_enabled", source: scenario.regrant ? "prompt" : "settings", timestamp },
      { name: "app_opened", locale: "en", timestamp },
    ];
    if (!scenario.regrant) events.push(
      { name: "document_opened", format: "fig", timestamp },
      { name: "donate_clicked", source: "settings", timestamp },
    );
    expected.push({ path: "/ingest", body: {
      ...buildFields, installId, events,
    } });
  }
  assert.deepEqual(result.campaigns, ping ? ["donation", "sample"] : ["donation"]);
  assert.deepEqual(await page.evaluate(() => fixture.disablePing()), ["donation"]);
  assert.deepEqual(requests, expected);

  if (scenario.official) {
    const draft = await page.evaluate(() => fixture.preview());
    assert.equal(draft.empty, "");
    assert.equal(draft.activity, true);
    assert.equal(draft.attach, false);
    assert.deepEqual(await page.evaluate(() => window.exports), []);
    assert.deepEqual(requests, expected);
    const report = { ...buildFields, kind: "problem", note: "Example problem" };
    if (granted) report.installId = installId;
    assert.deepEqual(draft.preview.steps.toSorted(byEvent), steps);
    assert.deepEqual(draft.preview, { ...report, steps: draft.preview.steps });
    if (scenario.activity) report.steps = draft.preview.steps;
    if (scenario.attach) report.files = [{ name: "document.fig", size: 3 }];
    const preview = await page.evaluate(options => fixture.prepare(options), {
      activity: !!scenario.activity, attach: !!scenario.attach,
    });
    assert.deepEqual(await page.evaluate(() => window.exports), scenario.attach ? ["document"] : []);
    assert.deepEqual(preview, report);
    assert.deepEqual(requests, expected);
    assert.equal(await page.evaluate(() => fixture.send()), null);
    expected.push({ path: "/reports", body: report });
    if (scenario.attach) expected.push({ path: upload, bytes: [1, 2, 3] });
  }
  checkPrivacy(requests);
  assert.deepEqual(requests, expected);
  assert.deepEqual(await page.evaluate(() => fixture.clearLog()), { recent: [], stored: [], enabled: false });
  if (scenario.name === "development") {
    const newest = Array.from({ length: 50 }, (_, index) => 52 - index);
    assert.deepEqual(await page.evaluate(() => fixture.pruneLog()), [newest, newest]);
    assert.deepEqual(await page.evaluate(() => fixture.recentPages()), [
      [newest.slice(0, 20), true], [newest.slice(0, 40), true], [newest, false],
    ]);
    const log = await page.evaluate(entries => fixture.filteredPages(entries), mixedEvents);
    const times = mixedEvents.map(event => event.timestamp).reverse();
    const problems = times.filter((_, index) => index % 4 < 2);
    const warnings = times.filter((_, index) => index % 4 === 1);
    assert.deepEqual(log, [
      ["runtime", "ai", "renderer"], [times.slice(0, 40), 96, true],
      [problems.slice(0, 20), 48, true], [problems.slice(0, 40), 48, true],
      [warnings.slice(0, 20), 24, true], [[], 0, false],
    ]);
    console.log("PASS reference filters 40/96, 20/48, 40/48, 20/24, 0/0");
    const expanded = await page.evaluate(event => fixture.expandedEvent(event), longEvent);
    assert.deepEqual(expanded, {
      fields: [["errorName", "TypeError"], ["message", longEvent.attributes.message],
        ["retryable", "false"], ["durationMs", "0"], ["runId", longEvent.runId]],
      stack: longEvent.attributes.stack,
    });
    console.log("PASS reference long fields and separate stack");
  }
  assert.deepEqual(requests, expected);
  assert.deepEqual(errors, []);
  const fields = requests.map(({ path, body }) => body ? path + " " + Object.keys(body).sort().join(",") : "document.fig");
  console.log(scenario.name, fields.join(" | ") || "silent");
  await page.close();
  const body = path => requests.find(request => request.path === path)?.body;
  const sent = body("/reports");
  return [
    scenario.name, body("/ping")?.usageStats ?? "—", body("/ingest")?.events.length ?? "—",
    sent ? (sent.installId ? "With ID" : "No ID") : "—",
    sent?.steps?.length ?? "—", requests.find(request => request.path === upload)?.bytes.length ?? "—",
  ];
}

async function capture(browser, rows) {
  const page = await browser.newPage({ viewport: { width: 900, height: 620 } });
  await page.setContent(`<style>
    body { font: 16px system-ui; color: #172e42; padding: 24px; margin: 0 }
    h1 { font-size: 26px; margin: 0 }
    p { color: #455971; margin: 6px 0 20px }
    table { border-collapse: collapse; width: 100%; text-align: left }
    th, td { padding: 8px 12px; border-bottom: 1px solid #dae3eb }
    th { background: #20435b; color: white; font-weight: 500 }
    td:first-child { font-weight: 600; text-transform: capitalize }
    td:nth-child(4) { background: #e1f5ef }
  </style>
  <h1>OpenPencil sharing · local request capture</h1>
  <p>Headless Chromium · official builds include an explicit Send · — means absent</p>
  <table><tr><th>Scenario</th><th>Ping consent</th><th>Usage events</th>
  <th>Report</th><th>Steps</th><th>File bytes</th></tr>
  ${rows.map(row => `<tr>${row.map(cell => `<td>${cell}</td>`).join("")}</tr>`).join("")}
  </table>`);
  await page.screenshot({ path: process.env.PENCIL_DIAGNOSTICS_PNG, fullPage: true });
}

const publication = process.argv.includes("--workspace") ? resolve(".parity/diagnostics-site") : null;
const archive = resolve(".parity/PRIVATE_NAME.fig");
const overflow = resolve(".parity/PRIVATE_OVERFLOW.fig");
const unsupported = resolve(".parity/PRIVATE_UNSUPPORTED.fig");
if (publication) {
  execFileSync("python3", ["tools/file.py", "--build", publication], { stdio: "inherit" });
  const bun = execFileSync("python3", ["-c", "import sys; sys.path.insert(0,'tools/parity'); import run; print(run.pinned_bun())"],
    { encoding: "utf8" }).trim();
  execFileSync(bun, ["-e", await readFile("tools/file/find-fixture.mjs", "utf8"),
    archive, "PRIVATE_FONT", overflow, unsupported], { cwd: source });
}
const dev = await bundle(false, "on");
const fork = await bundle(true, "off");
const release = await bundle(true, "on");
for (const engine of [chromium, webkit]) {
  const browser = await engine.launch({ headless: true });
  try {
    console.log(engine.name(), browser.version());
    const report = await localPage(browser, release);
    const draft = await checkReferenceReport(report.page);
    const exportReport = await referenceDocumentReport(report.page, "export");
    const importReport = await referenceDocumentReport(report.page, "import");
    const saveReport = await referenceDocumentReport(report.page, "save");
    const openReports = await referenceOpenReports(report.page);
    assert.deepEqual(report.requests, []);
    assert.deepEqual(report.errors, []);
    await report.page.close();
    console.log("PASS reference report snapshot, activity selection and reopening");
    console.log("PASS pinned failed-open report activities and all duration buckets");
    const reference = await localPage(browser, dev);
    assert.equal(await reference.page.evaluate(() => fixture.diagnosticsEnabled.value), true);
    for (const enabled of [false, true]) {
      await reference.page.evaluate(value => { fixture.diagnosticsEnabled.value = value; }, enabled);
      await reference.page.reload();
      await reference.page.addScriptTag({ content: dev });
      const observed = await reference.page.evaluate(() => {
        fixture.recordChatStopped();
        return { enabled: fixture.diagnosticsEnabled.value, count: fixture.diagnostics.recent().length };
      });
      assert.deepEqual(observed, { enabled, count: enabled ? 1 : 0 });
    }
    await reference.page.evaluate(() => fixture.diagnostics.clear());
    await reference.page.evaluate(runtimeBurst, true);
    const recorded = await reference.page.evaluate(() => fixture.diagnostics.list());
    checkRuntime(recorded, "fixture", "0.19.0-beta.2");
    await checkReferencePreparations(reference.page);
    await checkReferenceDocuments(reference.page);
    await checkReferenceChat(reference.page);
    assert.deepEqual(reference.requests, []);
    assert.deepEqual(reference.errors, []);
    await reference.page.close();
    console.log("PASS reference runtime, preparation, document, chat and tool recording and scrubbing");
    const rows = [
      await exercise(browser, dev, { name: "development", official: false, consent: true }),
      await exercise(browser, fork, { name: "unofficial", official: false, consent: true }),
    ];
    for (const scenario of [
      { name: "environment off", blocked: "off", consent: true },
      { name: "environment failure", blocked: "failure", consent: true },
      { name: "unset", activity: true },
      { name: "denied", consent: false },
      { name: "granted", consent: true, activity: true },
      { name: "ping off", consent: true, dailyPing: false },
      { name: "revoked", consent: true, revoke: true },
      { name: "re-granted", consent: true, revoke: true, regrant: true },
      { name: "attach explicitly", consent: false, attach: true },
    ]) rows.push(await exercise(browser, release, { official: true, ...scenario }));
    if (engine === chromium && process.env.PENCIL_DIAGNOSTICS_PNG) await capture(browser, rows);
    if (publication) {
      const reports = await browser.newContext({ serviceWorkers: "block", locale: "en-US",
        userAgent: browserAgent(engine) });
      try {
        const sink = await installSink(reports, publication);
        await exerciseReport(reports, origin, expect, draft, engine === chromium && process.env.PENCIL_REPORT_PNG);
        assert.deepEqual(sink, { requests: [], errors: [] });
        console.log("PASS local report snapshot, opt-out, cancel, privacy and silent sink");
      } finally {
        await reports.close();
      }
      const chat = await browser.newContext({ serviceWorkers: "block", locale: "en-US" });
      try {
        const sink = await installSink(chat, publication);
        await exerciseChat(chat, origin, expect, engine === chromium && process.env.PENCIL_CHAT_PNG,
          engine === chromium && process.env.PENCIL_TOOL_PNG);
        assert.deepEqual(sink, { requests: [], errors: [] });
        console.log("PASS local chat and tool outcomes, late events, privacy, opt-out and silent sink");
      } finally {
        await chat.close();
      }
      // WebKit needs a persistent profile for the saved FIG in IndexedDB.
      const documentContext = () => engine.launchPersistentContext("", {
        headless: true, serviceWorkers: "block", locale: "en-US", userAgent: browserAgent(engine),
      });
      const runOpenReport = async (capture, fault) => {
        const edits = await documentContext();
        try {
          const sink = await installSink(edits, publication);
          await exerciseOpenReport(edits, origin, expect, openReports, capture, fault);
          assert.deepEqual(sink, { requests: [], errors: [] }, "The workspace request sink was not silent");
        } finally {
          await edits.close();
        }
      };
      await runOpenReport(engine === chromium && process.env.PENCIL_OPEN_REPORT_PNG);
      console.log("PASS failed FIG open preserves the dirty design, selection, history and draft; private report and recovery (0 requests, 0 page errors)");
      if (engine === chromium && process.argv.includes("--open-report-controls")) {
        for (const [fault, rejection] of [
          ["lost-draft", /The draft changed after the failed open/],
          ["missing-activity", /Included report activity differs from the pinned preview/],
          ["private-activity", /Private content in the local log/],
          ["stray-request", /The workspace request sink was not silent/],
        ]) {
          await assert.rejects(runOpenReport(undefined, fault), rejection);
          console.log("PASS failed-open fault control:", fault);
        }
      }
      for (const [operation, reference, capture] of [
        ["import", importReport, process.env.PENCIL_IMPORT_REPORT_PNG],
        ["save", saveReport, process.env.PENCIL_SAVE_REPORT_PNG],
      ]) {
        const edits = await documentContext();
        try {
          const sink = await installSink(edits, publication);
          await exerciseEditReport(edits, origin, expect, operation, reference, engine === chromium && capture);
          assert.deepEqual(sink, { requests: [], errors: [] });
          console.log("PASS failed", operation, "with private report, undo, redo, FIG recovery and silent sink");
        } finally {
          await edits.close();
        }
      }
      const documents = await documentContext();
      try {
        const sink = await installSink(documents, publication);
        await exerciseDocuments(documents, origin, expect, exportReport,
          engine === chromium && process.env.PENCIL_DOCUMENT_PNG,
          engine === chromium && process.env.PENCIL_EXPORT_REPORT_PNG);
        assert.deepEqual(sink, { requests: [], errors: [] });
        console.log("PASS import and export failures, opt-out, private report, cancellation, retry, FIG reopen and silent sink");
      } finally {
        await documents.close();
      }
      const preparations = await engine.launchPersistentContext("", {
        headless: true, serviceWorkers: "block", locale: "en-US",
      });
      try {
        const sink = await installSink(preparations, publication);
        await exercisePreparations(preparations, origin, expect, { archive, overflow, unsupported },
          engine === chromium && process.env.PENCIL_PREPARATION_PNG);
        assert.deepEqual(sink, { requests: [], errors: [] });
        console.log("PASS local preparations, terminal phases, duration buckets, cancellation, opt-out and silent sink");
      } finally {
        await preparations.close();
      }
      const runtime = await browser.newContext({ serviceWorkers: "block", locale: "en-US" });
      try {
        const sink = await installSink(runtime, publication);
        await exerciseRuntime(runtime, origin, expect, engine === chromium && process.env.PENCIL_RUNTIME_PNG);
        assert.deepEqual(sink, { requests: [], errors: [] });
        console.log("PASS runtime recording, scrubbing, opt-out, duplicate suppression and silent sink");
      } finally {
        await runtime.close();
      }
      // WebKit needs a persistent profile to save a File in IndexedDB.
      const context = await engine.launchPersistentContext("", {
        headless: true, serviceWorkers: "block", locale: "en-US",
      });
      try {
        const sink = await installSink(context, publication);
        await exerciseWorkspace(context, origin, expect, engine === chromium && process.env.PENCIL_LOCAL_DIAGNOSTICS_PNG,
          engine === chromium && process.env.PENCIL_RETENTION_PNG,
          engine === chromium && process.env.PENCIL_EVENTS_PNG,
          engine === chromium && process.env.PENCIL_PAGING_PNG,
          engine === chromium && process.env.PENCIL_FILTERS_PNG,
          engine === chromium && process.env.PENCIL_STACK_PNG);
        checkPrivacy(sink.requests);
        assert.deepEqual(sink, { requests: [], errors: [] });
        console.log("PASS local diagnostics preference, count, size, recent events, paging, clear, cancel, retry, retention, saved copy, reload and silent sink");
      } finally {
        await context.close();
      }
    }
  } finally {
    await browser.close();
  }
}
