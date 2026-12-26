import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { promisify } from "node:util";
import {
  AUTOMATION_INVENTORY, createAutomationHost, createBrowserBridgeAdapter, createCliAdapter,
  createMcpAdapter, createSdkAdapter, listAdapters, listTools,
} from "../../engine/automation.mjs";
import { startMcpHttpServer } from "../../engine/automation-transport.mjs";

const control = process.argv[2] === "--negative-control";
let engine;
let realSession = false;
try {
  engine = await import("../../engine/session.mjs");
  realSession = true;
  console.log("Session: real engine/session.mjs");
} catch (error) {
  if (!["ERR_MODULE_NOT_FOUND", "MODULE_NOT_FOUND"].includes(error.code) ||
      !/open-pencil\/(kiwi|core)/.test(error.message)) throw error;
  engine = await import("./session-double.mjs");
  console.log("Session: protocol double (pinned OpenPencil packages unavailable)");
}

const origin = "http://localhost:1234", foreignOrigin = "http://localhost:5678";
const shape = { name: "Witness", x: 16, y: 20, width: 80, height: 60 };
const denied = code => ({ ok: false, error: { code } });
const discoveryHash = "58ac3afc9e9c204a426358c731ca45c5879821aabd49745d570ffad4708e15b5";
const hashDiscovery = value => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const exec = promisify(execFile);
const cases = [];
const test = (name, run) => cases.push({ name, run });
let guid = 0;

function fixture(options) {
  const session = engine.openDocument("document", () => "4242:" + ++guid);
  const other = engine.openDocument("other", () => "4242:" + ++guid);
  const targetOf = session => ({ docId: session.ready().doc, incarnation: session.ready().incarnation });
  const doc = targetOf(session), second = targetOf(other);
  const tab = { ...doc, tabId: "tab-a" }, nextTab = { ...doc, tabId: "tab-b" };
  const credentials = new Map([
    ["edit", "writer"], ["read", "reader"], ["move", "mover"], ["tab-a", "first"], ["tab-b", "second"],
  ]);
  const host = createAutomationHost({
    allowedOrigins: control ? [origin, foreignOrigin] : [origin],
    validateCredential: token => credentials.get(token),
    ...options,
  });
  const unregister = host.registerSession(session);
  host.registerSession(other);
  const revoke = host.registerClient("writer", doc, "edit");
  host.registerClient("reader", doc, "read");
  host.registerClient("mover", doc, "move");
  host.registerClient("first", tab, "edit");
  host.registerClient("second", nextTab, "edit");
  const sdk = credential => createSdkAdapter(host, { credential });
  const browser = (credential, tabId, from = origin) =>
    createBrowserBridgeAdapter(host, { credential, tabId, origin: from });
  const cli = createCliAdapter(host, { credential: "edit" });
  const stdio = createMcpAdapter(host, "stdio", { credential: "edit" });
  const http = createMcpAdapter(host, "http", { origin, credential: "edit" });
  const writer = sdk("edit");
  const inspect = async () => Promise.all([
    writer.call(doc, "inspect"), sdk("read").call(doc, "inspect"), sdk("move").call(doc, "inspect"),
    browser("tab-a", "tab-a").call(tab, "inspect"), browser("tab-b", "tab-b").call(nextTab, "inspect"),
  ]);
  const witness = other.attach("witness", "edit");
  return {
    doc, second, tab, nextTab, host, sdk, browser, cli, stdio, http, writer, inspect, revoke, unregister, session, other,
    state: async () => ({ views: await inspect(), other: witness.snapshot() }),
  };
}

async function using(options, run) {
  const f = fixture(options);
  try {
    await run(f);
  } finally {
    f.session.close();
    f.other.close();
  }
}

async function success(reply) {
  const { ok, result } = await reply;
  assert.equal(ok, true);
  return result;
}

async function withHttp(f, run) {
  const server = await startMcpHttpServer({ host: f.host, target: f.doc });
  try {
    await run(server.url);
  } finally {
    await server.close();
  }
}

const rpc = (method, params, id = "witness") => ({ jsonrpc: "2.0", id, method, params });
const create = rpc("tools/call", { name: "create", arguments: shape });

async function http(url, body, { from = origin, auth = "Bearer edit", method = "POST" } = {}) {
  const response = await fetch(url, {
    method,
    headers: { "Content-Type": "application/json", Origin: from, ...(auth && { Authorization: auth }) },
    body: typeof body === "string" ? body : JSON.stringify(body),
    signal: AbortSignal.timeout(5000),
  });
  return { status: response.status, message: await response.json() };
}

function rpcRefusal(reply, status, id, data, code) {
  assert.deepEqual(reply, { status, message: { jsonrpc: "2.0", id,
    error: { code, message: data, data: { code: data } } } });
}

async function subprocess(credential, ...args) {
  let result, exitCode = 0;
  try {
    result = await exec("node", ["engine/automation-cli.mjs", ...args], {
      timeout: 15000, env: { ...process.env, OPENPENCIL_AUTOMATION_CREDENTIAL: credential },
    });
  } catch (error) {
    if (typeof error.code !== "number" || error.killed) throw error;
    exitCode = error.code;
    result = error;
  }
  assert.equal(result.stderr, "");
  return { exitCode, json: JSON.parse(result.stdout) };
}

function matchSession(reply, snapshot) {
  for (const key of ["docId", "incarnation", "revision", "rows"]) assert.deepEqual(reply[key], snapshot[key], key);
}

test("inventory and deterministic MCP discovery", () => using({}, async f => {
  assert.deepEqual(listAdapters(), ["sdk", "cli", "mcp-stdio", "mcp-http", "browser-bridge"]);
  assert.deepEqual(AUTOMATION_INVENTORY.deferred, {
    plan: "0403", features: ["cloud-pairing", "hosted-mcp", "cloud-oauth"],
  });
  assert.deepEqual(listTools().map(({ name, access, optIn, inputSchema }) =>
    [name, access, optIn, inputSchema.required]), [
    ["inspect", "read", false, []], ["select", "read", false, ["ids"]],
    ["create", "edit", false, ["name", "x", "y", "width", "height"]], ["move", "move", false, ["id", "x", "y"]],
    ["batch", "move", false, ["items"]], ["delete", "edit", false, ["id"]],
    ["opacity", "edit", false, ["id", "value"]], ["undo", "move", false, []], ["redo", "move", false, []],
    ["export", "read", false, ["format"]], ["eval", "read", true, ["code"]],
  ]);
  const discovery = await success(f.stdio.request(f.doc, "tools/list"));
  assert.equal(JSON.stringify(await success(f.http.request(f.doc, "tools/list"))), JSON.stringify(discovery));
  assert.equal(createHash("sha256").update(JSON.stringify(discovery)).digest("hex"),
    "58ac3afc9e9c204a426358c731ca45c5879821aabd49745d570ffad4708e15b5");
  discovery.tools[0].inputSchema.additionalProperties = true;
  assert.equal(listTools()[0].inputSchema.additionalProperties, false);
  const before = await f.state();
  for (const name of AUTOMATION_INVENTORY.deferred.features) {
    assert.deepEqual(await f.stdio.request(f.doc, "tools/call", { name }), denied("deferred_to_0403"));
  }
  assert.deepEqual(await f.state(), before);
}));

test("all five adapters share document identity and history", () => using({}, async f => {
  const ids = [];
  const first = await success(f.writer.call(f.doc, "create", shape));
  const cli = await f.cli.call(f.doc, "create", shape);
  assert.equal(cli.exitCode, 0);
  const replies = [
    first, await success(cli.json),
    await success(f.stdio.request(f.doc, "tools/call", { name: "create", arguments: shape })),
    await success(f.http.request(f.doc, "tools/call", { name: "create", arguments: shape })),
    await success(f.browser("tab-a", "tab-a").call(f.tab, "create", shape)),
  ];
  for (const reply of replies) {
    assert.equal(reply.docId, f.doc.docId);
    assert.equal(reply.incarnation, f.doc.incarnation);
    assert.equal(reply.revision, ids.length + 1);
    ids.push(reply.created);
    assert.deepEqual(reply.rows.map(row => row.id), ids);
  }
  const [a, b] = ids;
  const select = await success(f.browser("tab-a", "tab-a").call(f.tab, "select", { ids: [a] }));
  assert.deepEqual(select.selection, [a]);
  assert.deepEqual((await success(f.writer.call(f.doc, "inspect"))).selection, [ids[3]]);
  await success(f.sdk("move").call(f.doc, "move", { id: a, x: 25, y: 30 }));
  const mover = f.sdk("move");
  const before = await success(mover.call(f.doc, "inspect"));
  const batch = await success(mover.call(f.doc, "batch", { items: [{ id: a, x: 38, y: 40 }, { id: b, x: 53, y: 60 }] }));
  assert.equal(batch.revision, before.revision + 1);
  assert.deepEqual(batch.rows.slice(0, 2).map(row => [row.x, row.y]), [[38, 40], [53, 60]]);
  const undo = await success(f.http.request(f.doc, "tools/call", { name: "undo" }));
  assert.deepEqual(undo.rows, before.rows);
  assert.deepEqual((await success(f.writer.call(f.doc, "redo"))).rows, batch.rows);
  const opacity = await success(f.stdio.request(f.doc, "tools/call", { name: "opacity", arguments: { id: a, value: 0.5 } }));
  assert.equal(opacity.rows[0].opacity, 0.5);
  assert.deepEqual(await mover.call(f.doc, "undo"), denied("forbidden"));
  const removed = await success((await f.cli.call(f.doc, "delete", { id: b })).json);
  assert.deepEqual(removed.rows.map(row => row.id), ids.filter(id => id !== b));
  const exported = await success(f.writer.call(f.doc, "export", { format: "json" }));
  assert.deepEqual(JSON.parse(exported.data), JSON.parse(JSON.stringify(removed)));
  assert.ok(!Object.hasOwn(removed, "attachment"));
}));

test("CLI result JSON and stable usage/refusal exit codes", () => using({}, async f => {
  const before = await f.state();
  const empty = await f.cli.call(f.doc, "inspect");
  assert.equal(empty.exitCode, 0);
  assert.deepEqual(JSON.parse(JSON.stringify(empty.json)).result.rows, []);
  assert.deepEqual(await f.cli.call(f.doc, "undo"), { exitCode: 1, json: denied("empty-history") });
  assert.deepEqual(await f.cli.call(f.doc, "create", { ...shape, width: 0 }), { exitCode: 2, json: denied("invalid_usage") });
  assert.deepEqual(await f.cli.call(f.doc, "batch", { items: [] }), { exitCode: 2, json: denied("invalid_usage") });
  assert.deepEqual(await f.cli.call(f.doc, "export", { format: "png" }), { exitCode: 2, json: denied("invalid_usage") });
  const nonWireArgs = Object.defineProperty({}, "ids", { value: [] });
  assert.deepEqual(await f.cli.call(f.doc, "select", nonWireArgs), { exitCode: 2, json: denied("invalid_usage") });
  assert.deepEqual(await f.state(), before);
}));

test("wrong origin cannot change document or tab state", () => using({}, async f => {
  const before = await f.state();
  const untrusted = createMcpAdapter(f.host, "http", { origin: foreignOrigin, credential: "edit" });
  const result = await untrusted.request(f.doc, "tools/call", { name: "create", arguments: shape });
  const after = await f.state();
  const author = after.views[0].result;
  assert.equal(author.rows.length, before.views[0].result.rows.length, "unauthorized origin changed node count");
  assert.deepEqual(after, before);
  assert.deepEqual(result, denied("wrong_origin"));
  assert.deepEqual(await untrusted.request(f.doc, "tools/list"), denied("wrong_origin"));
  assert.deepEqual(await f.browser("tab-a", "tab-a", foreignOrigin).call(f.tab, "create", shape), denied("wrong_origin"));
  assert.deepEqual(await f.state(), before);
}));

test("wrong origin cannot mutate through the live HTTP transport", () => using({}, f => withHttp(f, async url => {
  const before = await f.state();
  const reply = await http(url, create, { from: foreignOrigin });
  const after = await f.state();
  assert.equal(after.views[0].result.rows.length, before.views[0].result.rows.length,
    "unauthorized HTTP origin changed node count");
  assert.deepEqual(after, before);
  rpcRefusal(reply, 403, create.id, "wrong_origin", -32000);
  rpcRefusal(await http(url, rpc("tools/list", {}), { from: foreignOrigin }), 403, "witness", "wrong_origin", -32000);
  assert.deepEqual(await f.state(), before);
})));

test("live HTTP discovery and edits share the Step 1 contract with SDK", () => using({}, f => withHttp(f, async url => {
  const before = await f.state();
  const discovery = await http(url, rpc("tools/list", undefined, 7), { auth: "Bearer   edit" });
  assert.deepEqual(discovery, { status: 200, message: { jsonrpc: "2.0", id: 7, result: { tools: listTools() } } });
  assert.equal(hashDiscovery(discovery.message.result), discoveryHash);
  assert.deepEqual(await f.state(), before);
  const reply = await http(url, create);
  assert.equal(reply.status, 200);
  assert.equal(reply.message.jsonrpc, "2.0");
  assert.equal(reply.message.id, create.id);
  const current = await success(f.writer.call(f.doc, "inspect"));
  matchSession(reply.message.result, current);
  assert.equal(current.revision, before.views[0].result.revision + 1);
  assert.equal(current.rows.length, 1);
  assert.equal(current.rows[0].name, shape.name);
})));

test("live HTTP rejects bad framing and credentials without side effects", () => using({}, f => withHttp(f, async url => {
  const before = await f.state();
  rpcRefusal(await http(url, create, { from: "" }), 403, create.id, "wrong_origin", -32000);
  for (const auth of [null, "Basic edit", "Bearer edit extra", "Bearer unknown"]) {
    rpcRefusal(await http(url, create, { auth }), 403, create.id, "invalid_credential", -32000);
  }
  rpcRefusal(await http(url, create, { auth: "Bearer read" }), 403, create.id, "forbidden", -32000);
  rpcRefusal(await http(url, { ...create, method: "tools/unknown" }), 200, create.id, "invalid_usage", -32601);
  rpcRefusal(await http(url, rpc("tools/call", {})), 200, "witness", "invalid_usage", -32602);
  rpcRefusal(await http(url, "{"), 400, null, "invalid_json", -32700);
  for (const [body, id] of [[{ ...create, jsonrpc: "1.0" }, create.id], [{ ...create, id: undefined }, null],
    [{ ...create, id: {} }, null], [{ ...create, params: "bad" }, create.id]]) {
    rpcRefusal(await http(url, body), 400, id, "invalid_request", -32600);
  }
  rpcRefusal(await http(url, undefined, { method: "GET" }), 405, null, "method_not_allowed", -32600);
  rpcRefusal(await http(url + "/missing", create), 404, null, "not_found", -32600);
  rpcRefusal(await http(url, " ".repeat(1024 * 1024 + 1)), 413, null, "request_too_large", -32600);
  assert.deepEqual(await f.state(), before);
})));

test("headless CLI subprocess uses the local adapter or the same live HTTP document", () => using({}, f => withHttp(f, async url => {
  const live = ["--url", url, "--origin", origin];
  const before = await f.state();
  for (const args of [[...live, "tools", "extra"], [...live, "call", "create", "{"],
    [...live, "call", "create", "{}"], ["--local", "--unrecognized", "tools"],
    [...live, "--credential", "edit", "call", "create", JSON.stringify(shape)]]) {
    assert.deepEqual(await subprocess("edit", ...args), { exitCode: 2, json: denied("invalid_usage") });
    assert.deepEqual(await f.state(), before);
  }
  assert.deepEqual(await subprocess("", ...live, "tools"), { exitCode: 2, json: denied("invalid_usage") });
  assert.deepEqual(await subprocess("edit", ...live, "call", "undo"),
    { exitCode: 1, json: denied("empty-history") });
  assert.deepEqual(await subprocess("bad", ...live, "call", "create", JSON.stringify(shape)),
    { exitCode: 1, json: denied("invalid_credential") });
  const discovered = await subprocess("edit", ...live, "tools");
  assert.equal(discovered.exitCode, 0);
  assert.equal(hashDiscovery(await success(discovered.json)), discoveryHash);
  assert.deepEqual(await f.state(), before);

  const edited = await subprocess("edit", ...live, "call", "create", JSON.stringify(shape));
  assert.equal(edited.exitCode, 0);
  const current = await success(f.writer.call(f.doc, "inspect"));
  matchSession(await success(edited.json), current);
  assert.equal(current.revision, before.views[0].result.revision + 1);
  assert.equal(current.rows[0].name, shape.name);
})));

if (realSession) {
  test("headless CLI subprocess creates in a deterministic blank local document", async () => {
    const listed = await subprocess("", "--local", "tools");
    assert.equal(listed.exitCode, 0);
    assert.equal(hashDiscovery(await success(listed.json)), discoveryHash);
    const args = ["--local", "call", "create", JSON.stringify(shape)];
    const created = await subprocess("", ...args);
    assert.equal(created.exitCode, 0);
    const result = await success(created.json);
    assert.equal(result.docId, "local");
    assert.equal(result.revision, 1);
    assert.equal(result.rows.length, 1);
    assert.equal(result.rows[0].name, shape.name);
    assert.deepEqual(await subprocess("", ...args), created);
    const empty = await subprocess("", "--local", "call", "inspect");
    assert.equal(empty.exitCode, 0);
    assert.deepEqual((await success(empty.json)).rows, []);
    assert.deepEqual(await subprocess("", "--local", "call", "undo"),
      { exitCode: 1, json: denied("empty-history") });
  });
} else console.log("SKIP local CLI subprocess: pinned OpenPencil packages unavailable");

test("denials leave revision, nodes, selection and history untouched", () => using({}, async f => {
  const { created: id } = await success(f.writer.call(f.doc, "create", shape));
  const before = await f.state();
  const attempts = [
    [() => f.sdk("unknown").call(f.doc, "create", shape), "invalid_credential"],
    [() => f.writer.call(f.second, "create", shape), "wrong_session"],
    [() => f.writer.call({ ...f.doc, incarnation: "stale" }, "create", shape), "wrong_session"],
    [() => f.browser("tab-a", "tab-a").call(f.nextTab, "delete", { id }), "wrong_session"],
    [() => f.browser("tab-a", "tab-b").call(f.nextTab, "delete", { id }), "wrong_session"],
    [() => f.sdk("read").call(f.doc, "move", { id, x: 25, y: 25 }), "forbidden"],
    [() => f.sdk("move").call(f.doc, "create", shape), "forbidden"],
    [() => f.sdk("move").call(f.doc, "delete", { id }), "forbidden"],
    [() => f.writer.call(f.doc, "eval", { code: "1" }), "eval_disabled"],
    [() => f.writer.call(f.doc, "batch", { items: [{ id, x: 7, y: 7 }, { id: "missing", x: 8, y: 8 }] }), "unknown-layer"],
  ];
  for (const [invoke, reason] of attempts) {
    assert.deepEqual(await invoke(), denied(reason));
    assert.deepEqual(await f.state(), before, reason);
  }
  assert.equal((await success(f.writer.call(f.doc, "undo"))).rows.length, 0);
}));

test("opt-in eval sees only detached data and errors are structured", () => using({
  allowEval: true,
  evaluateIsolated({ code, document }) {
    if (code !== "fixture") throw Error("private evaluator error");
    assert.equal(Object.hasOwn(document, "attachment"), false);
    document.rows[0].name = "isolated copy";
    return document.rows[0].name;
  },
}, async f => {
  await success(f.writer.call(f.doc, "create", shape));
  const before = await f.state();
  assert.equal(await success(f.writer.call(f.doc, "eval", { code: "fixture" })), "isolated copy");
  assert.deepEqual(await f.writer.call(f.doc, "eval", { code: "failure" }), denied("automation_error"));
  assert.deepEqual(await f.state(), before);
}));

test("revoked and closed attachments cannot be reused", () => using({}, async f => {
  f.revoke();
  assert.deepEqual(await f.writer.call(f.doc, "create", shape), denied("invalid_credential"));
  f.session.close();
  assert.deepEqual(await f.sdk("read").call(f.doc, "inspect"), denied("detached"));
  f.unregister();
  assert.deepEqual(await f.sdk("read").call(f.doc, "inspect"), denied("invalid_credential"));
}));

const selected = cases.filter(({ name }) => !control || name.startsWith("wrong origin"));
let failures = 0;
for (const { name, run } of selected) {
  try {
    await run();
    console.log("PASS", name);
  } catch (error) {
    console.error("FAIL", name);
    if (!control) throw error;
    console.error(error);
    failures++;
  }
}
if (failures) process.exitCode = 1;
console.log("Automation:", selected.length - failures, "passed,", cases.length - selected.length, "not selected");
