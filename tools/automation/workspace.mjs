import assert from "node:assert/strict";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";

const [source, dist, capture, mode] = process.argv.slice(2);
const { chromium, expect } = await import(pathToFileURL(join(source, "node_modules/@playwright/test/index.mjs")));
const clientSource = await readFile(new URL("../../engine/automation-browser.mjs", import.meta.url));
const mime = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".wasm": "application/wasm" };
const server = createServer(async (req, res) => {
  const path = new URL(req.url, "http://localhost").pathname;
  try {
    const file = resolve(dist, path === "/" ? "index.html" : "." + path);
    if (!file.startsWith(dist + sep)) return res.writeHead(404).end();
    const bytes = path === "/automation-browser.mjs" ? clientSource : await readFile(file);
    res.writeHead(200, { "Content-Type": mime[extname(file)] ?? "application/octet-stream" }).end(bytes);
  } catch {
    res.writeHead(404).end();
  }
});
const browser = await chromium.launch();
try {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const origin = "http://127.0.0.1:" + server.address().port;
  const foreign = "https://foreign.example";
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.route("**/*", route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  await page.goto(origin);
  const byId = id => page.getByTestId(id);
  const board = page.locator('[data-page][data-revision][aria-busy="false"]');
  const selected = page.locator('[data-testid^="tab-"][aria-pressed="true"]');
  const dialog = byId("automation-consent");
  const activeId = async () => (await selected.getAttribute("data-testid")).slice(4);
  const checkRevision = revision => expect(board).toHaveAttribute("data-revision", String(revision));
  await byId("welcome-skip").click();
  await byId("home-new-design").click();
  await checkRevision(0);
  const a = await activeId();
  await byId("tabbar-new").click();
  await byId("home-new-design").click();
  await checkRevision(0);
  const b = await activeId();
  assert.notEqual(a, b);

  const options = mode === "--negative-control" ? { allowedOrigins: [origin, foreign] } : {};
  async function attach(key, id, overrides = {}) {
    assert.equal(await page.evaluate(async ({ key, id, options }) => {
      const { createBrowserAutomationClient } = await import("/automation-browser.mjs");
      const { port1, port2 } = new MessageChannel();
      window.automationClients ??= {};
      window.automationClients[key] = createBrowserAutomationClient(port2);
      return window.testAttachAutomation(id, port1, options);
    }, { key, id, options: { ...options, ...overrides } }), true);
  }
  const request = (key, method, ...args) => page.evaluate(async ({ key, method, args }) => {
    let timer;
    try {
      const deadline = new Promise((_, reject) => {
        timer = setTimeout(() => reject(Error(method + " did not return")), 10000);
      });
      return await Promise.race([window.automationClients[key][method](...args), deadline]);
    } finally {
      clearTimeout(timer);
    }
  }, { key, method, args });
  const denied = (reply, code) => assert.deepEqual(reply, { ok: false, error: { code } });
  const success = reply => {
    assert.equal(reply.ok, true, reply.error?.code);
    return reply.result;
  };
  const consent = (key, clientName) => request(key, "consent", { clientName, access: "edit" });
  const shape = { name: "Automation witness", x: 10, y: 20, width: 80, height: 40 };
  const create = (key, credential) => request(key, "call", credential, "create", shape);

  await attach("A", a);
  await attach("B", b);
  const [targetA] = success(await request("A", "discover")).sessions;
  const [targetB] = success(await request("B", "discover")).sessions;
  assert.notEqual(targetA.docId, targetB.docId);
  await byId("tab-" + a).click();
  let pending = consent("A", "Synthetic client");
  await expect(dialog).toBeVisible();
  for (const value of ["Synthetic client", origin, a, targetA.docId, "edit"])
    await expect(byId("automation-details")).toContainText(value);
  await expect(byId("automation-deny")).toBeFocused();
  await page.screenshot({ path: join(capture, "automation-consent.png") });
  await page.keyboard.press("Escape");
  denied(await pending, "consent_denied");
  await checkRevision(0);
  console.log("Deny (Escape): consent_denied; Tab A revision 0");

  await attach("departing", a);
  pending = consent("departing", "Departing client");
  await expect(dialog).toBeVisible();
  await request("departing", "close");
  denied(await pending, "transport_error");
  await expect(dialog).toBeHidden();
  console.log("Client disconnect: pending consent cancelled and dialog dismissed");

  pending = consent("A", "Read witness");
  await byId("automation-allow-read").click();
  const reader = success(await pending);
  assert.equal(reader.access, "read");
  const beforeA = success(await request("A", "call", reader.credential, "inspect"));
  denied(await create("A", reader.credential), "insufficient_access");
  assert.deepEqual(success(await request("A", "call", reader.credential, "inspect")), beforeA);
  assert.deepEqual(success(await request("A", "listRoots", reader.credential)), { roots: [] });
  denied(await request("A", "resolvePath", reader.credential, "design.fig"), "outside_root");
  await checkRevision(0);
  console.log("Read-only: inspect passed; insufficient_access; empty roots; outside_root; Tab A revision 0");

  pending = consent("A", "Edit witness");
  await byId("automation-allow-edit").click();
  const writer = success(await pending);
  assert.equal(writer.access, "edit");
  const beforeOversized = success(await request("A", "call", writer.credential, "inspect"));
  denied(await request("A", "call", writer.credential, "create", { ...shape, width: 8192, height: 4096 }),
    "invalid");
  assert.deepEqual(success(await request("A", "call", writer.credential, "inspect")), beforeOversized);
  await checkRevision(0);
  console.log("Oversized rectangle refused before commit; document revision unchanged");
  const created = success(await create("A", writer.credential));
  assert.equal(created.revision, 1);
  assert.ok(created.rows.some(row => row.id === created.created && row.name === shape.name));
  await checkRevision(1);
  const layer = page.locator(`button[data-layer="${created.created}"]`);
  await expect(board).toHaveAttribute("data-children", created.created);
  await expect(layer).toHaveText(shape.name);

  await byId("tab-" + b).click();
  await checkRevision(0);
  denied(await request("B", "consent", {
    clientName: "Cross-tab witness", access: "edit", target: { ...targetA, tabId: a },
  }), "wrong_session");
  await expect(dialog).toBeHidden();
  const crossTab = await create("B", writer.credential);
  denied(crossTab, "invalid_credential");
  await checkRevision(0);
  await expect(board).toHaveAttribute("data-children", "");
  console.log("Edit: Tab A revision 1 and visible layer; cross-tab invalid_credential; Tab B revision 0");

  await attach("foreign", a, { origin: foreign });
  const foreignReply = await request("foreign", "discover");
  assert.equal(foreignReply.error?.code, "wrong_origin", "foreign origin discovered the live workspace tab");
  denied(await create("foreign", writer.credential), "wrong_origin");
  await attach("trusted-foreign", a, { origin: foreign, allowedOrigins: [foreign] });
  assert.deepEqual(success(await request("trusted-foreign", "discover")).sessions, [targetA]);
  await attach("restricted-foreign", a, { origin: foreign, allowedOrigins: [] });
  denied(await request("restricted-foreign", "discover"), "wrong_origin");
  await attach("restricted-local", a, { allowedOrigins: [] });
  denied(await create("restricted-local", writer.credential), "wrong_origin");
  console.log("Origin policy: later trusted attachment accepted; narrower attachments refused");

  await byId("tab-" + a).click();
  await checkRevision(1);
  assert.deepEqual(success(await request("A", "call", writer.credential, "inspect")).rows, created.rows);

  await byId("close").click();
  await byId("close-discard").click();
  await expect(byId("tab-" + a)).toHaveCount(0);
  denied(await request("A", "call", writer.credential, "inspect"), "transport_error");
  await checkRevision(0);

  pending = consent("B", "Background edit witness");
  await byId("automation-allow-edit").click();
  const background = success(await pending);

  await byId("tabbar-new").click();
  const chooser = page.waitForEvent("filechooser");
  await byId("home-open").click();
  await (await chooser).setFiles(join(capture, "draft.fig"));
  await expect(selected).toContainText("draft.fig");
  await checkRevision(0);
  await attach("draft", await activeId());
  pending = consent("draft", "Active edit witness");
  await byId("automation-allow-edit").click();
  const editor = success(await pending);
  const textRows = success(await request("draft", "call", editor.credential, "inspect")).rows;
  assert.equal(textRows.length, 1);
  const label = page.locator(`button[data-layer="${textRows[0].id}"]`);
  const canvas = page.locator("canvas[tabindex]:visible");
  const input = page.locator("textarea.label-input");
  await label.click();
  await expect(board).toHaveAttribute("data-selection", textRows[0].id);
  await canvas.press("Enter");
  await expect(input).toBeFocused();
  const original = await input.inputValue();
  await input.press("End");
  await input.press("Shift+x");
  const draft = await input.inputValue();
  assert.notEqual(draft, original);
  assert.equal(success(await create("draft", editor.credential)).revision, 1);
  await checkRevision(1);
  await expect(input).toHaveValue(draft);
  await input.press("Escape");
  await checkRevision(2);
  await canvas.press("Enter");
  await input.press("End");
  await expect(input).toHaveValue(draft);
  await page.keyboard.insertText("y");
  await expect(input).toHaveValue(draft + "y");

  assert.equal(success(await create("B", background.credential)).revision, 1);
  await byId("tab-" + b).click({ button: "middle" });
  await expect(byId("close-cancel")).toBeVisible();
  await byId("close-cancel").click();
  await expect(byId("tab-" + b)).toBeVisible();
  console.log("Draft typing survives active automation; closing an edited background tab asks before discarding");

  assert.deepEqual(errors, []);
  console.log("Wrong origin: wrong_origin; close: transport_error; Tab B still at revision 0");
  console.log("Chromium", browser.version(), "workspace automation passed");
} finally {
  await browser.close();
  server.close();
}
