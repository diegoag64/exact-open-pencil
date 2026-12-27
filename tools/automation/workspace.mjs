import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";

const [source, dist, capture, mode] = process.argv.slice(2);
const { chromium, expect } = await import(pathToFileURL(join(source, "node_modules/@playwright/test/index.mjs")));
const clientSource = await readFile(new URL("../../engine/automation-browser.mjs", import.meta.url));
const cli = fileURLToPath(new URL("../../engine/automation-cli.mjs", import.meta.url));
const run = promisify(execFile);
const mime = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".wasm": "application/wasm" };
let sharedMcp;
const server = createServer(async (req, res) => {
  const path = new URL(req.url, "http://localhost").pathname;
  if (path === "/mcp")
    return sharedMcp && req.method === "POST" ? sharedMcp(req, res) : res.writeHead(404).end();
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

  const projection = id => page.evaluate(id => window.testAutomationProjection(id), id);
  const untouched = await projection(b);
  assert.equal(untouched.revision, 0);
  assert.deepEqual(untouched.rows, []);
  const initial = await projection(a);
  assert.equal(initial.doc, targetA.docId);
  assert.equal(initial.incarnation, targetA.incarnation);
  const layerButtons = page.locator(".layers button[data-layer]");
  const call = (tool, input = {}) => request("A", "call", writer.credential, tool, input);
  let revision = 1;
  const commit = async (tool, input) => {
    const reply = success(await call(tool, input));
    assert.equal(reply.revision, ++revision, tool);
    assert.equal(reply.docId, initial.doc, tool);
    assert.equal(reply.incarnation, initial.incarnation, tool);
    await expect(board, "workspace did not refresh after " + tool).toHaveAttribute("data-revision", String(revision));
    assert.equal(await activeId(), a);
    assert.deepEqual(await projection(b), untouched, tool + " changed parked Tab B");
    return reply;
  };
  const checkTree = async (snapshot, tree, parent = initial.page) => {
    const expected = [];
    const walk = (rows, parentId, depth) => rows.map(({ children = [], ...row }, index) => {
      expected.push([row.id, parentId, String(index), String(depth), row.name]);
      return { ...row, parentId, children: walk(children, row.id, depth + 1) };
    });
    assert.deepEqual(snapshot.rows, walk(tree, parent, 0));
    assert.deepEqual(await layerButtons.evaluateAll(buttons => buttons.map(button => [
      button.dataset.layer, button.dataset.parent, button.dataset.index, button.dataset.depth, button.textContent,
    ])), expected);
  };
  const rectangle = { ...shape, id: created.created, type: "RECTANGLE" };
  const frameInput = { name: "Automation frame", x: 8, y: 12, width: 300, height: 240 };
  const frame = { ...frameInput, type: "FRAME", id: (await commit("create", { ...frameInput, shape: "FRAME" })).created };
  await checkTree(await projection(a), [rectangle, frame]);
  const geometry = { x: 29, y: 37, width: 102, height: 70 };
  await commit("resize", { id: rectangle.id, ...geometry });
  const resized = { ...rectangle, ...geometry };
  await checkTree(await projection(a), [resized, frame]);
  const position = { x: 360, y: 85 };
  const copy = { ...resized, ...position, id: (await commit("duplicate", { id: rectangle.id, ...position })).created };
  await checkTree(await projection(a), [resized, frame, copy]);
  const childInput = { name: "Automation child", x: 124, y: 102, width: 80, height: 40 };
  const child = { ...childInput, type: "RECTANGLE", id: (await commit("create", { ...childInput, parentId: frame.id })).created,
    x: frame.x + childInput.x, y: frame.y + childInput.y };
  const beforeReparent = await projection(a);
  const originalTree = [resized, { ...frame, children: [child] }, copy];
  await checkTree(beforeReparent, originalTree);

  await commit("reparent", { id: rectangle.id, parentId: frame.id, index: 0 });
  const reparented = await projection(a);
  const nestedTree = [{ ...frame, children: [resized, child] }, copy];
  await checkTree(reparented, nestedTree);
  denied(await call("reparent", { id: frame.id, parentId: rectangle.id }), "cycle");
  await checkRevision(6);
  assert.deepEqual(await projection(a), reparented, "Cycle refusal changed Tab A");
  assert.deepEqual(await projection(b), untouched, "Cycle refusal changed parked Tab B");
  await commit("undo", {});
  const undone = await projection(a);
  await checkTree(undone, originalTree);
  assert.equal(undone.undo, beforeReparent.undo);
  assert.equal(undone.redo, reparented.undo);
  await commit("redo", {});
  await checkTree(await projection(a), nestedTree);
  await expect(board).toHaveAttribute("data-dirty", "true");
  await expect(page.getByRole("status").filter({ hasText: "Revision 8" })).toBeVisible();
  await page.screenshot({ path: join(capture, "automation-layers.png") });
  console.log("Step 10 live layer projection passed: reparent 6, undo 7, redo 8; cycle refused; parked Tab B unchanged");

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
  const draftTab = await activeId();
  await attach("draft", draftTab);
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
  await input.press("End");
  await input.press("Shift+x");
  const draft = "Beforex";
  await expect(input).toHaveValue(draft);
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

  const [oldTarget] = success(await request("draft", "discover")).sessions;
  await byId("tab-" + draftTab).click();
  await byId("close").click();
  await byId("close-discard").click();
  await expect(byId("tab-" + draftTab)).toHaveCount(0);
  await byId("tabbar-new").click();
  const reopening = page.waitForEvent("filechooser");
  await byId("home-open").click();
  await (await reopening).setFiles(join(capture, "draft.fig"));
  await expect(selected).toContainText("draft.fig");
  await checkRevision(0);
  const reopenedTab = await activeId();
  assert.notEqual(reopenedTab, draftTab);
  await attach("reopened", reopenedTab);
  const [newTarget] = success(await request("reopened", "discover")).sessions;
  assert.notEqual(newTarget.docId, oldTarget.docId);
  assert.notEqual(newTarget.incarnation, oldTarget.incarnation);
  const reopened = await projection(reopenedTab);
  assert.deepEqual(reopened.rows.map(row => row.name), ["Draft witness"]);
  denied(await request("draft", "call", editor.credential, "inspect"), "transport_error");
  for (const target of [oldTarget, { ...oldTarget, tabId: reopenedTab }]) {
    denied(await request("reopened", "consent", { clientName: "Stale target", access: "edit", target }), "wrong_session");
    await expect(dialog).toBeHidden();
  }
  denied(await create("reopened", editor.credential), "invalid_credential");
  assert.deepEqual(await projection(reopenedTab), reopened);

  pending = consent("reopened", "Reopened edit witness");
  await byId("automation-allow-edit").click();
  const fresh = success(await pending);
  const inspect = () => request("reopened", "call", fresh.credential, "inspect").then(success);
  const unedited = await inspect();
  assert.equal(unedited.revision, 0);
  assert.deepEqual(unedited.rows.map(row => row.name), ["Draft witness"]);
  const stale = await create("reopened", editor.credential);
  assert.equal(stale.error?.code, "invalid_credential", "stale credential edited the reopened document");
  assert.deepEqual(await inspect(), unedited);
  assert.deepEqual(await projection(reopenedTab), reopened);
  await checkRevision(0);
  const accepted = success(await create("reopened", fresh.credential));
  assert.equal(accepted.revision, 1);
  await checkRevision(1);
  await expect(page.locator(`button[data-layer="${accepted.created}"]`)).toHaveText(shape.name);
  await page.screenshot({ path: join(capture, "automation-reopen.png") });
  console.log("Step 12 reopen passed: old target wrong_session; stale credential invalid_credential; fresh grant revision 1");

  sharedMcp = async (req, res) => {
    let id;
    const send = (status, body) => res.writeHead(status, { "Content-Type": "application/json" })
      .end(JSON.stringify({ jsonrpc: "2.0", id: id ?? null, ...body }));
    const refuse = (status, code, reason) => send(status, { error: { code, message: reason, data: { code: reason } } });
    try {
      const chunks = [];
      let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        if (size > 16384) return refuse(413, -32600, "invalid_request");
        chunks.push(chunk);
      }
      const rpc = JSON.parse(Buffer.concat(chunks));
      id = rpc?.id;
      if (rpc?.jsonrpc !== "2.0" || typeof id !== "string") return refuse(400, -32600, "invalid_request");
      if (req.headers.origin !== origin) return refuse(403, -32000, "wrong_origin");
      const credential = /^Bearer (\S+)$/i.exec(req.headers.authorization ?? "")?.[1];
      if (!credential) return refuse(403, -32000, "invalid_credential");
      let reply;
      if (rpc.method === "tools/list") reply = await request("reopened", "listTools", credential);
      else if (rpc.method === "tools/call" && typeof rpc.params?.name === "string")
        reply = await request("reopened", "call", credential, rpc.params.name, rpc.params.arguments ?? {});
      else return refuse(400, -32601, "invalid_usage");
      if (!reply.ok) return refuse(403, -32000, reply.error.code);
      if (mode === "--shared-control" && rpc.method === "tools/call" && rpc.params.name === "inspect")
        reply.result.incarnation += "-control";
      send(200, { result: reply.result });
    } catch {
      refuse(500, -32603, "transport_error");
    }
  };
  const headless = async (args, from = origin, credential = fresh.credential) => {
    try {
      const { stdout } = await run(process.execPath, [cli, "--url", origin + "/mcp", "--origin", from, ...args],
        { env: { ...process.env, OPENPENCIL_AUTOMATION_CREDENTIAL: credential }, timeout: 15000 });
      return { code: 0, reply: JSON.parse(stdout) };
    } catch (error) {
      if (typeof error.code !== "number") throw error;
      return { code: error.code, reply: JSON.parse(error.stdout) };
    }
  };
  const headlessSuccess = async (...args) => {
    const { code, reply } = await headless(args);
    assert.equal(code, 0, reply.error?.code);
    return success(reply);
  };
  const sharedIdentity = (headless, live) => {
    assert.equal(headless.docId, live.docId, "Step 13 shared document ID mismatch");
    assert.equal(headless.incarnation, live.incarnation, "Step 13 shared document incarnation mismatch");
  };
  const list = success(await request("reopened", "listTools", fresh.credential));
  assert.ok(list.tools.some(tool => tool.name === "create"));
  assert.deepEqual(await headlessSuccess("tools"), list);
  const beforeShared = await inspect();
  const cliInspect = await headlessSuccess("call", "inspect");
  sharedIdentity(beforeShared, newTarget);
  sharedIdentity(cliInspect, beforeShared);
  assert.equal(cliInspect.revision, beforeShared.revision, "Step 13 shared document revision mismatch");
  const nodeIds = state => state.rows.map(row => row.id);
  assert.deepEqual(nodeIds(cliInspect), nodeIds(beforeShared), "Step 13 shared document node IDs mismatch");

  const sharedShape = { ...shape, name: "Headless CLI witness", x: 110 };
  const createArgs = ["call", "create", JSON.stringify(sharedShape)];
  const cliCreated = await headlessSuccess(...createArgs);
  const afterShared = await inspect();
  sharedIdentity(cliCreated, beforeShared);
  sharedIdentity(afterShared, beforeShared);
  assert.equal(afterShared.revision, beforeShared.revision + 1);
  assert.equal(cliCreated.revision, afterShared.revision);
  assert.ok(!nodeIds(beforeShared).includes(cliCreated.created));
  assert.deepEqual(nodeIds(cliCreated), nodeIds(afterShared));
  assert.deepEqual(nodeIds(afterShared).filter(id => id !== cliCreated.created), nodeIds(beforeShared));
  assert.equal(afterShared.rows.find(row => row.id === cliCreated.created)?.name, sharedShape.name);
  await checkRevision(afterShared.revision);
  const sharedLayer = page.locator(`button[data-layer="${cliCreated.created}"]`);
  await expect(sharedLayer).toHaveText(sharedShape.name);

  const afterProjection = await projection(reopenedTab);
  const renderedNodeCount = await layerButtons.count();
  for (const [from, credential, expected] of [
    [foreign, fresh.credential, "wrong_origin"],
    [origin, fresh.credential + "-invalid", "invalid_credential"],
  ]) {
    const { code, reply } = await headless(createArgs, from, credential);
    assert.equal(code, 1, "Expected denied CLI create to exit 1");
    denied(reply, expected);
    assert.deepEqual(await inspect(), afterShared, expected + " changed the live document");
    assert.deepEqual(await projection(reopenedTab), afterProjection, expected + " changed the workspace projection");
    await checkRevision(afterShared.revision);
    await expect(layerButtons).toHaveCount(renderedNodeCount);
  }
  await page.screenshot({ path: join(capture, "automation-shared.png") });
  console.log(`Step 13 shared-document passed: headless CLI and live web share ${afterShared.docId}/${afterShared.incarnation} at revision ${afterShared.revision}; denied CLI calls had no side effects`);

  assert.deepEqual(errors, []);
  console.log("Wrong origin: wrong_origin; close: transport_error; Tab B still at revision 0");
  console.log("Chromium", browser.version(), "workspace automation passed");
} finally {
  await browser.close();
  server.close();
}
