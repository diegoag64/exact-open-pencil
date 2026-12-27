import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, realpathSync, renameSync, rmSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { PassThrough, Writable } from "node:stream";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { MessageChannel } from "node:worker_threads";
import {
  AUTOMATION_INVENTORY, createAutomationHost, createBrowserBridgeAdapter, createCliAdapter,
  createMcpAdapter, createSdkAdapter, listAdapters, listTools, resolveRootPath,
} from "../../engine/automation.mjs";
import { attachBrowserAutomationTransport, createBrowserAutomationClient } from "../../engine/automation-browser.mjs";
import { serveMcpStdio } from "../../engine/automation-stdio.mjs";
import { startMcpHttpServer } from "../../engine/automation-transport.mjs";

const control = process.argv[2] === "--negative-control";
let engine, SceneGraph;
let realSession = false;
try {
  engine = await import("../../engine/session.mjs");
  ({ SceneGraph } = await import("@open-pencil/scene-graph"));
  realSession = true;
  console.log("Session: real engine/session.mjs");
} catch (error) {
  if (!["ERR_MODULE_NOT_FOUND", "MODULE_NOT_FOUND"].includes(error.code) ||
      !/open-pencil\/(kiwi|core)/.test(error.message)) throw error;
  engine = await import("./session-double.mjs");
  console.log("Session: protocol double (pinned OpenPencil packages unavailable)");
}
let mcpClient;
try {
  mcpClient = {
    ...await import("@modelcontextprotocol/client"),
    ...await import("@modelcontextprotocol/client/stdio"),
  };
} catch (error) {
  if (!["ERR_MODULE_NOT_FOUND", "MODULE_NOT_FOUND"].includes(error.code)) throw error;
}

const origin = "http://localhost:1234", foreignOrigin = "http://localhost:5678";
const shape = { name: "Witness", x: 16, y: 20, width: 80, height: 60 };
const denied = code => ({ ok: false, error: { code } });
const discoveryHash = "1973f4349509dd4e007b69ba35288c72ba4fe3b67d9ce95c4fa7d159975f3bda";
const hashDiscovery = value => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const exec = promisify(execFile);
const cases = [];
const test = (name, run) => cases.push({ name, run });
let guid = 0;

function fixture({ observeGraph = false, ...options }) {
  const generateId = () => "4242:" + ++guid;
  const graph = observeGraph && SceneGraph ? new SceneGraph(generateId) : null;
  const session = graph ? engine.bindDocument("document", graph) : engine.openDocument("document", generateId);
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
    children: id => graph ? graph.getChildren(id) : session.children(id),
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
    await run(server.url, server);
  } finally {
    await server.close();
  }
}

async function withMultiHttp(f, run) {
  const server = await startMcpHttpServer({ host: f.host });
  try {
    await run(server);
  } finally {
    await server.close();
  }
}

const rpc = (method, params, id = "witness") => ({ jsonrpc: "2.0", id, method, params });
const create = rpc("tools/call", { name: "create", arguments: shape });

async function http(url, body, { from = origin, auth = "Bearer edit", method = "POST", headers = {} } = {}) {
  const response = await fetch(url, {
    method,
    headers: {
      ...(body !== undefined && { "Content-Type": "application/json" }),
      ...(from !== null && { Origin: from }),
      ...(auth && { Authorization: auth }),
      ...headers,
    },
    ...(body !== undefined && { body: typeof body === "string" ? body : JSON.stringify(body) }),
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

const handshake = rpc("initialize", {
  protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "witness", version: "1" },
}, "init");
const lineOf = message => typeof message === "string" ? message : JSON.stringify(message);
const content = value => ({ content: [{ type: "text", text: JSON.stringify(value) }] });
const stdioError = (id, code, data) => ({ jsonrpc: "2.0", id, error: { code, message: data, data: { code: data } } });

function replies(text) {
  return text.split("\n").filter(Boolean).map(line => JSON.parse(line));
}

const drainId = "drain-test-requests";
function closeAfterReplies(input, onOutput) {
  onOutput(text => {
    if (text.includes(`"id":"${drainId}"`)) input.end();
  });
  const timeout = setTimeout(() => input.destroy(), 12000);
  input.once("close", () => clearTimeout(timeout));
}

async function stdioExchange(f, credential, messages) {
  const adapter = createMcpAdapter(f.host, "stdio", { credential });
  const input = new PassThrough(), output = new PassThrough();
  let text = "";
  output.setEncoding("utf8").on("data", chunk => { text += chunk; });
  const served = serveMcpStdio({
    request: (method, params, options) => adapter.request(f.doc, method, params, options), input, output,
  });
  closeAfterReplies(input, listen => output.on("data", () => listen(text)));
  const bytes = Buffer.from([...messages, rpc("ping", {}, drainId)].map(message => lineOf(message) + "\n").join(""));
  const size = bytes.length < 10000 ? 7 : 4096;
  for (let at = 0; at < bytes.length; at += size) input.write(bytes.subarray(at, at + size));
  await served;
  return replies(text).filter(message => message.id !== drainId);
}

function stdioProcess(credential, args, messages) {
  return new Promise((done, fail) => {
    const child = spawn("node", ["engine/automation-stdio.mjs", ...args], {
      timeout: 15000, env: { ...process.env, OPENPENCIL_AUTOMATION_CREDENTIAL: credential },
    });
    let stdout = "", stderr = "";
    child.stdout.setEncoding("utf8").on("data", chunk => { stdout += chunk; });
    child.stderr.setEncoding("utf8").on("data", chunk => { stderr += chunk; });
    child.on("error", fail);
    child.on("close", exitCode => done({ exitCode, stderr, replies: replies(stdout).filter(message => message.id !== drainId) }));
    child.stdin.on("error", () => {});
    closeAfterReplies(child.stdin, listen => child.stdout.on("data", () => listen(stdout)));
    child.stdin.write([...messages, rpc("ping", {}, drainId)].map(message => lineOf(message) + "\n").join(""));
  });
}

async function stdioReplies(...args) {
  const { exitCode, stderr, replies } = await stdioProcess(...args);
  assert.equal(stderr, "");
  assert.equal(exitCode, 0);
  return replies;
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
    ["resize", "edit", false, ["id", "x", "y", "width", "height"]], ["duplicate", "edit", false, ["id", "x", "y"]],
    ["reparent", "edit", false, ["id", "parentId"]],
    ["batch", "move", false, ["items"]], ["delete", "edit", false, ["id"]],
    ["opacity", "edit", false, ["id", "value"]], ["undo", "move", false, []], ["redo", "move", false, []],
    ["export", "read", false, ["format"]], ["eval", "read", true, ["code"]],
  ]);
  const discovery = await success(f.stdio.request(f.doc, "tools/list"));
  assert.equal(JSON.stringify(await success(f.http.request(f.doc, "tools/list"))), JSON.stringify(discovery));
  assert.equal(createHash("sha256").update(JSON.stringify(discovery)).digest("hex"),
    discoveryHash);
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

test("wrong origin cannot mutate through the stdio MCP bridge", () => using({}, f => withHttp(f, async url => {
  const before = await f.state();
  const sent = await stdioReplies("edit", ["--url", url, "--origin", foreignOrigin], [create]);
  const after = await f.state();
  assert.equal(after.views[0].result.rows.length, before.views[0].result.rows.length,
    "unauthorized stdio origin changed node count");
  assert.deepEqual(after, before);
  assert.deepEqual(sent, [stdioError(create.id, -32000, "wrong_origin")]);
})));

test("stdio MCP lifecycle, discovery and dispatch use the owner's scoped session", () => using({}, async f => {
  const before = await f.state();
  const [ready, pong, listed] = await stdioExchange(f, "edit", [
    handshake, { jsonrpc: "2.0", method: "notifications/initialized" },
    rpc("ping", undefined, 1), rpc("tools/list", { _meta: { progressToken: 1 } }, 2),
  ]);
  assert.deepEqual(ready, { jsonrpc: "2.0", id: "init", result: {
    protocolVersion: "2025-06-18", capabilities: { tools: {} },
    serverInfo: { name: "openpencil-automation", version: "0.1.0" },
  } });
  assert.deepEqual(pong, { jsonrpc: "2.0", id: 1, result: {} });
  assert.equal(listed.id, 2);
  assert.equal(hashDiscovery(listed.result), discoveryHash);
  const [fallback] = await stdioExchange(f, "edit", [
    { ...handshake, params: { ...handshake.params, protocolVersion: "1999-01-01" } },
  ]);
  assert.equal(fallback.result.protocolVersion, "2025-11-25");
  assert.deepEqual(await f.state(), before);

  const named = { ...shape, name: "Wïtness 名" };
  const [made] = await stdioExchange(f, "edit", [rpc(create.method, { name: "create", arguments: named })]);
  const current = await success(f.writer.call(f.doc, "inspect"));
  assert.equal(made.id, create.id);
  assert.equal(made.result.isError, undefined);
  matchSession(JSON.parse(made.result.content[0].text), current);
  assert.equal(current.revision, before.views[0].result.revision + 1);
  assert.equal(current.rows[0].name, named.name);
  const [undone, again] = await stdioExchange(f, "edit", [
    rpc("tools/call", { name: "undo" }, 3), rpc("tools/call", { name: "undo" }, 4),
  ]);
  assert.deepEqual(JSON.parse(undone.result.content[0].text).rows, []);
  assert.deepEqual(again, { jsonrpc: "2.0", id: 4, result: { ...content({ error: "empty-history" }), isError: true } });
}));

test("stdio MCP refusals and malformed messages have no side effects", () => using({}, async f => {
  const before = await f.state();
  assert.deepEqual(await stdioExchange(f, "read", [create]), [stdioError(create.id, -32000, "forbidden")]);
  assert.deepEqual(await stdioExchange(f, "unknown", [create, rpc("tools/list", {}, 1)]),
    [stdioError(create.id, -32000, "invalid_credential"), stdioError(1, -32000, "invalid_credential")]);
  const { id, ...notification } = create;
  assert.deepEqual(await stdioExchange(f, "edit", [
    notification, { jsonrpc: "2.0", id: 9, result: {} }, "",
    "{", [create], { ...create, jsonrpc: "1.0" }, { ...create, id: null },
    rpc("resources/list", {}, 5), rpc("tools/call", {}, 6), rpc("tools/call", [], 7),
    rpc("initialize", {}, 8), " ".repeat(1024 * 1024 + 1) + JSON.stringify(create), rpc("ping", {}, 10),
  ]), [
    stdioError(null, -32700, "invalid_json"), stdioError(null, -32600, "invalid_request"),
    stdioError(id, -32600, "invalid_request"), stdioError(null, -32600, "invalid_request"),
    stdioError(5, -32601, "method_not_found"), stdioError(6, -32602, "invalid_usage"),
    stdioError(7, -32602, "invalid_usage"), stdioError(8, -32602, "invalid_usage"),
    stdioError(null, -32600, "request_too_large"), { jsonrpc: "2.0", id: 10, result: {} },
  ]);
  assert.deepEqual(await f.state(), before);
}));

test("stdio MCP accepts batches only after negotiating 2025-03-26", () => using({}, async f => {
  const negotiate = version => ({ ...handshake, params: { ...handshake.params, protocolVersion: version } });
  const [, rejected] = await stdioExchange(f, "edit", [negotiate("2025-06-18"), [create]]);
  assert.deepEqual(rejected, stdioError(null, -32600, "invalid_request"));

  const before = await f.state();
  const { id, ...notification } = create;
  const [, empty, mixed, pong, ...rest] = await stdioExchange(f, "edit", [
    negotiate("2025-03-26"), [], [notification, { jsonrpc: "2.0", id: 9, result: {} }, 1, negotiate("2025-06-18")],
    rpc("ping", {}, 2), [notification],
  ]);
  assert.deepEqual(empty, stdioError(null, -32600, "invalid_request"));
  assert.deepEqual(mixed,
    [stdioError(null, -32600, "invalid_request"), stdioError("init", -32600, "invalid_request")]);
  assert.deepEqual(pong, { jsonrpc: "2.0", id: 2, result: {} });
  assert.deepEqual(rest, []);
  assert.deepEqual(await f.state(), before);

  const [, batch] = await stdioExchange(f, "edit", [
    negotiate("2025-03-26"), [create, rpc("ping", {}, 3)],
  ]);
  assert.deepEqual(batch.map(entry => entry.id), [create.id, 3]);
  assert.deepEqual((await f.state()).views[0].result.rows.map(row => row.name), [shape.name]);
}));

test("stdio MCP reports argument errors of known tools as tool results", () => using({}, async f => {
  const before = await f.state();
  const call = (params, id) => rpc("tools/call", params, id);
  assert.deepEqual(await stdioExchange(f, "edit", [
    call({ name: "create", arguments: { ...shape, width: 0 } }, 1), call({ name: "create" }, 2),
    call({ name: "missing", arguments: {} }, 3), call({ name: "create", arguments: [] }, 4),
    call({ name: "create", arguments: shape, extra: true }, 5),
  ]), [
    { jsonrpc: "2.0", id: 1, result: { ...content({ error: "invalid_usage" }), isError: true } },
    { jsonrpc: "2.0", id: 2, result: { ...content({ error: "invalid_usage" }), isError: true } },
    stdioError(3, -32602, "invalid_usage"), stdioError(4, -32602, "invalid_usage"),
    stdioError(5, -32602, "invalid_usage"),
  ]);
  assert.deepEqual(await f.state(), before);
}));

test("stdio MCP subprocess bridges discovery and edits to the live session", () => using({}, async f => {
  const before = await f.state();
  let live;
  await withHttp(f, async url => {
    live = ["--url", url, "--origin", origin];
    assert.deepEqual(await stdioReplies("bad", live, [create]),
      [stdioError(create.id, -32000, "invalid_credential")]);
    assert.deepEqual(await stdioReplies("read", live, [create]), [stdioError(create.id, -32000, "forbidden")]);
    for (const [credential, args] of [["", live], ["edit", [...live, "tools"]],
      ["edit", ["--url", "http://example.com/mcp", "--origin", origin]], ["edit", []]]) {
      const refused = await stdioProcess(credential, args, [create]);
      assert.equal(refused.exitCode, 2);
      assert.deepEqual(refused.replies, []);
      assert.match(refused.stderr, /^invalid_usage/);
    }
    assert.deepEqual(await f.state(), before);
    const [, listed, made] = await stdioReplies("edit", live, [handshake, rpc("tools/list", undefined, 1), create]);
    assert.equal(hashDiscovery(listed.result), discoveryHash);
    const current = await success(f.writer.call(f.doc, "inspect"));
    matchSession(JSON.parse(made.result.content[0].text), current);
    assert.equal(current.revision, before.views[0].result.revision + 1);
    assert.equal(current.rows[0].name, shape.name);
  });
  const after = await f.state();
  assert.deepEqual(await stdioReplies("edit", live, [create]), [stdioError(create.id, -32603, "transport_error")]);
  assert.deepEqual(await f.state(), after);
}));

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
  test("stdio MCP subprocess keeps one blank local document for its lifetime", async () => {
    const [listed, made, seen] = await stdioReplies("", ["--local"], [
      rpc("tools/list", {}, 1), create, rpc("tools/call", { name: "inspect" }, 2),
    ]);
    assert.equal(hashDiscovery(listed.result), discoveryHash);
    const created = JSON.parse(made.result.content[0].text);
    matchSession(JSON.parse(seen.result.content[0].text), created);
    assert.equal(created.docId, "local");
    assert.equal(created.rows[0].name, shape.name);
  });
} else console.log("SKIP local CLI and stdio subprocesses: pinned OpenPencil packages unavailable");

if (mcpClient) {
  test("reference MCP client initializes, lists and calls over stdio", () => using({}, f => withHttp(f, async url => {
    const transport = new mcpClient.StdioClientTransport({
      command: "node", args: ["engine/automation-stdio.mjs", "--url", url, "--origin", origin],
      env: { PATH: process.env.PATH, OPENPENCIL_AUTOMATION_CREDENTIAL: "edit" },
    });
    const client = new mcpClient.Client({ name: "witness", version: "1" });
    try {
      await client.connect(transport);
      const { tools } = await client.listTools();
      assert.deepEqual(tools.map(tool => tool.name), listTools().map(tool => tool.name));
      const made = await client.callTool({ name: "create", arguments: shape });
      matchSession(JSON.parse(made.content[0].text), await success(f.writer.call(f.doc, "inspect")));
      const refused = await client.callTool({ name: "redo", arguments: {} });
      assert.equal(refused.isError, true);
    } finally {
      await client.close();
    }
  })));
} else console.log("SKIP reference MCP client: pinned OpenPencil packages unavailable");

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

test("wrong origin cannot discover sessions or obtain consent", () => {
  let asked = 0;
  return using({
    requestConsent() { asked++; return true; },
  }, f => withMultiHttp(f, async server => {
    const before = await f.state();
    const listed = await http(server.sessionsUrl, undefined, { method: "GET", from: foreignOrigin, auth: null });
    assert.equal(listed.status, 403, "unauthorized origin discovered sessions");
    assert.deepEqual(listed.message, denied("wrong_origin"));

    const granted = await http(server.consentUrl, { clientName: "witness", target: f.doc, access: "edit" },
      { from: foreignOrigin, auth: null });
    assert.equal(granted.status, 403, "unauthorized origin obtained consent");
    assert.deepEqual(granted.message, denied("wrong_origin"));
    assert.equal(asked, 0);
    assert.deepEqual(await f.state(), before);
  }));
});

test("live session discovery lists only offered open sessions", () => using({}, async f => {
  const hidden = engine.openDocument("private", () => "4242:" + ++guid);
  try {
    f.host.registerSession(hidden, { offer: false });
    const expected = [f.doc, f.second].sort((a, b) => a.docId < b.docId ? -1 : 1);
    const local = await success(f.host.discover("sdk"));
    assert.deepEqual(local.sessions, expected);
    local.sessions.pop();
    assert.deepEqual((await success(f.host.discover("sdk"))).sessions, expected);

    await withMultiHttp(f, async server => {
      const reply = await http(server.sessionsUrl, undefined, { method: "GET", auth: null });
      assert.deepEqual(reply, { status: 200, message: { ok: true, result: { sessions: expected } } });
      assert.deepEqual(await http(server.sessionsUrl, {}, { method: "POST", auth: null }),
        { status: 405, message: denied("method_not_allowed") });
      f.other.close();
      const afterClose = await http(server.sessionsUrl, undefined, { method: "GET", auth: null });
      assert.deepEqual(afterClose, { status: 200, message: { ok: true, result: { sessions: [f.doc] } } });
    });

    await withHttp(f, async (_url, server) => {
      const bound = await http(server.sessionsUrl, undefined, { method: "GET", auth: null });
      assert.deepEqual(bound, { status: 200, message: { ok: true, result: { sessions: [f.doc] } } });
    });
  } finally {
    hidden.close();
  }
}));

test("consent grants scoped credentials only after owner approval", () => using({}, async f => {
  // Default host without requestConsent denies consent by default.
  assert.deepEqual(await f.host.requestGrant("sdk", {}, { clientName: "witness", target: f.doc, access: "read" }),
    denied("consent_denied"));

  const secondOrigin = "http://localhost:2345";
  let mode = "deny";
  let onCloseDuring = null;
  let disconnectSeen = false;
  const seen = [];
  await using({
    allowedOrigins: [origin, secondOrigin],
    async requestConsent(request, { signal } = {}) {
      seen.push(request);
      if (mode === "deny") return false;
      if (mode === "object-deny") return { approved: false };
      if (mode === "throw") throw new Error("prompt closed");
      if (mode === "escalate") return { approved: true, access: "edit" };
      if (mode === "narrow") return { approved: true, access: "read" };
      if (mode === "close-during") {
        onCloseDuring?.();
        return true;
      }
      if (mode === "wait-disconnect") {
        await new Promise(resolve => {
          if (signal?.aborted) return resolve();
          signal?.addEventListener("abort", resolve, { once: true });
        });
        disconnectSeen = Boolean(signal?.aborted);
        return true;
      }
      return true;
    },
  }, async g => {
    onCloseDuring = () => g.other.close();
    const hidden = engine.openDocument("private", () => "4242:" + ++guid);
    const hiddenTarget = { docId: hidden.ready().doc, incarnation: hidden.ready().incarnation };
    g.host.registerSession(hidden, { offer: false });
    try {
      await withMultiHttp(g, async server => {
        const before = await g.state();
        for (const nextMode of ["deny", "object-deny", "throw"]) {
          mode = nextMode;
          const refused = await http(server.consentUrl,
            { clientName: "witness", target: g.doc, access: "edit" }, { auth: null });
          assert.deepEqual(refused, { status: 403, message: denied("consent_denied") });
        }
        mode = "escalate";
        assert.deepEqual(await http(server.consentUrl,
          { clientName: "witness", target: g.doc, access: "read" }, { auth: null }),
          { status: 403, message: denied("consent_denied") });

        const askedBeforeInvalid = seen.length;
        // Unoffered session and invalid inputs never invoke requestConsent.
        assert.deepEqual(await http(server.consentUrl,
          { clientName: "witness", target: hiddenTarget, access: "read" }, { auth: null }),
          { status: 403, message: denied("wrong_session") });
        assert.deepEqual(await http(server.consentUrl,
          { clientName: "witness", target: { ...g.doc, incarnation: "stale" }, access: "read" }, { auth: null }),
          { status: 403, message: denied("wrong_session") });
        for (const bad of [
          { clientName: "", target: g.doc, access: "read" },
          { clientName: "bad\nname", target: g.doc, access: "read" },
          { clientName: "witness", target: g.doc, access: "admin" },
          { clientName: "witness", target: g.doc, access: ["read"] },
          { clientName: "witness", target: g.doc, access: "read", extra: true },
        ]) {
          assert.deepEqual(await http(server.consentUrl, bad, { auth: null }),
            { status: 400, message: denied("invalid_usage") });
        }
        const nonWire = Object.defineProperty({ target: g.doc, access: "read" }, "clientName", { value: "witness" });
        assert.deepEqual(await g.host.requestGrant("sdk", {}, nonWire), denied("invalid_usage"));
        assert.deepEqual(await http(server.consentUrl, "{", { auth: null }),
          { status: 400, message: denied("invalid_json") });
        assert.deepEqual(await http(server.consentUrl, undefined, { method: "GET", auth: null }),
          { status: 405, message: denied("method_not_allowed") });
        assert.deepEqual(await http(server.consentUrl, " ".repeat(1024 * 1024 + 1), { auth: null }),
          { status: 413, message: denied("request_too_large") });
        assert.equal(seen.length, askedBeforeInvalid);

        // Owner narrows requested "edit" to "read".
        mode = "narrow";
        const narrowed = await http(server.consentUrl,
          { clientName: "witness", target: g.doc, access: "edit" }, { auth: null });
        assert.equal(narrowed.status, 200);
        assert.equal(narrowed.message.ok, true);
        const { credential, target, access } = narrowed.message.result;
        assert.equal(typeof credential, "string");
        assert.equal(credential.length, 48);
        assert.deepEqual(target, g.doc);
        assert.equal(access, "read");
        assert.equal(seen.at(-1).origin, origin);
        assert.equal(seen.at(-1).clientName, "witness");

        const auth = "Bearer " + credential;
        const inspected = await http(server.url, rpc("tools/call", { name: "inspect" }), { auth });
        assert.equal(inspected.status, 200);
        assert.equal(inspected.message.result.docId, g.doc.docId);
        rpcRefusal(await http(server.url, create, { auth }), 403, create.id, "forbidden", -32000);
        rpcRefusal(await http(server.url, rpc("tools/call", { name: "inspect" }), {
          auth, headers: { "X-OpenPencil-Doc": g.second.docId, "X-OpenPencil-Incarnation": g.second.incarnation },
        }), 403, "witness", "wrong_session", -32000);
        // Grant is bound to the origin that requested it, even if another origin is allowlisted.
        rpcRefusal(await http(server.url, rpc("tools/call", { name: "inspect" }),
          { from: secondOrigin, auth }), 403, "witness", "wrong_origin", -32000);
        assert.deepEqual(await g.state(), before);

        // Closing the session while awaiting consent refuses without minting a grant.
        mode = "close-during";
        assert.deepEqual(await http(server.consentUrl,
          { clientName: "witness", target: g.second, access: "read" }, { auth: null }),
          { status: 403, message: denied("wrong_session") });

        // Aborting while awaiting consent cancels without minting a grant.
        mode = "approve";
        const aborted = new AbortController();
        aborted.abort();
        assert.deepEqual(await g.host.requestGrant("sdk", {},
          { clientName: "witness", target: g.doc, access: "read" }, { signal: aborted.signal }),
          denied("consent_denied"));

        // HTTP client disconnect aborts pending consent and does not strand a grant.
        mode = "wait-disconnect";
        disconnectSeen = false;
        const clientAbort = new AbortController();
        const pending = fetch(server.consentUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json", Origin: origin },
          body: JSON.stringify({ clientName: "witness", target: g.doc, access: "read" }),
          signal: clientAbort.signal,
        });
        await new Promise(resolve => setTimeout(resolve, 20));
        clientAbort.abort();
        await assert.rejects(pending, { name: "AbortError" });
        await new Promise(resolve => setTimeout(resolve, 50));
        assert.equal(disconnectSeen, true);

        // Unregistering the session revokes the consented credential.
        g.unregister();
        rpcRefusal(await http(server.url, rpc("tools/call", { name: "inspect" }), { auth }),
          403, "witness", "invalid_credential", -32000);
      });
      await withHttp(g, async (_url, bound) => {
        // Bound server validates consent schema before checking target binding.
        assert.deepEqual(await http(bound.consentUrl,
          { clientName: "", target: { docId: 123, incarnation: null }, access: "bogus" }, { auth: null }),
          { status: 400, message: denied("invalid_usage") });
        // Bound server validates credentials before refusing mismatched target headers.
        rpcRefusal(await http(bound.url, rpc("tools/call", { name: "inspect" }), {
          auth: "Bearer wrong",
          headers: { "X-OpenPencil-Doc": g.second.docId, "X-OpenPencil-Incarnation": g.second.incarnation },
        }), 403, "witness", "invalid_credential", -32000);
        // Bound server refuses consent for another session even if offered.
        mode = "approve";
        assert.deepEqual(await http(bound.consentUrl,
          { clientName: "witness", target: g.second, access: "read" }, { auth: null }),
          { status: 403, message: denied("wrong_session") });
      });
    } finally {
      hidden.close();
    }
  });
}));

test("CLI and stdio MCP discover sessions, obtain consent, and edit only the granted session", () => using({
  requestConsent({ target, access }) {
    return target.docId === "document" ? { approved: true, access } : false;
  },
}, f => withMultiHttp(f, async server => {
  const live = ["--url", server.url, "--origin", origin];
  const before = await f.state();

  // Discovery and consent work via CLI without a pre-existing credential.
  const listed = await subprocess("", ...live, "sessions");
  assert.equal(listed.exitCode, 0);
  const expected = [f.doc, f.second].sort((a, b) => a.docId < b.docId ? -1 : 1);
  assert.deepEqual(listed.json, { ok: true, result: { sessions: expected } });

  // Local mode rejects live-only commands and mismatched target flags.
  for (const args of [["--local", "sessions"], ["--local", "consent", "{}"],
    ["--local", "--doc", f.doc.docId, "--incarnation", f.doc.incarnation, "tools"],
    [...live, "--doc", f.doc.docId, "tools"], [...live, "--doc", f.doc.docId, "--incarnation", f.doc.incarnation, "sessions"]]) {
    assert.deepEqual(await subprocess("", ...args), { exitCode: 2, json: denied("invalid_usage") });
  }

  // Denied session consent returns exit 1 and changes nothing.
  const deniedGrant = await subprocess("", ...live, "consent",
    JSON.stringify({ clientName: "cli-witness", target: f.second, access: "edit" }));
  assert.deepEqual(deniedGrant, { exitCode: 1, json: denied("consent_denied") });

  // Approved session consent mints a scoped credential usable by CLI and stdio MCP.
  const approved = await subprocess("", ...live, "consent",
    JSON.stringify({ clientName: "cli-witness", target: f.doc, access: "edit" }));
  assert.equal(approved.exitCode, 0);
  const { credential } = await success(approved.json);
  assert.deepEqual(await f.state(), before);

  // CLI edits the consented session; targeting the other session is refused.
  const crossCli = await subprocess(credential, ...live, "--doc", f.second.docId, "--incarnation", f.second.incarnation,
    "call", "create", JSON.stringify(shape));
  assert.deepEqual(crossCli, { exitCode: 1, json: denied("wrong_session") });
  const cliEdit = await subprocess(credential, ...live, "call", "create", JSON.stringify(shape));
  assert.equal(cliEdit.exitCode, 0);
  matchSession(await success(cliEdit.json), await success(f.writer.call(f.doc, "inspect")));

  // Stdio MCP bridges with the consented credential and refuses cross-session targeting.
  const crossStdio = await stdioReplies(credential,
    [...live, "--doc", f.second.docId, "--incarnation", f.second.incarnation], [create]);
  assert.deepEqual(crossStdio, [stdioError(create.id, -32000, "wrong_session")]);

  const [, stdioList, stdioEdit] = await stdioReplies(credential, live,
    [handshake, rpc("tools/list", undefined, 1), create]);
  assert.equal(hashDiscovery(stdioList.result), discoveryHash);
  const current = await success(f.writer.call(f.doc, "inspect"));
  matchSession(JSON.parse(stdioEdit.result.content[0].text), current);
  assert.equal(current.rows.length, 2);
  assert.deepEqual((await f.state()).other, before.other);

  if (mcpClient) {
    const transport = new mcpClient.StdioClientTransport({
      command: "node", args: ["engine/automation-stdio.mjs", ...live],
      env: { PATH: process.env.PATH, OPENPENCIL_AUTOMATION_CREDENTIAL: credential },
    });
    const client = new mcpClient.Client({ name: "consented-witness", version: "1" });
    try {
      await client.connect(transport);
      const made = await client.callTool({ name: "create", arguments: shape });
      matchSession(JSON.parse(made.content[0].text), await success(f.writer.call(f.doc, "inspect")));
    } finally {
      await client.close();
    }
    assert.equal((await success(f.writer.call(f.doc, "inspect"))).rows.length, 3);
    assert.deepEqual((await f.state()).other, before.other);
  }
})));

function withBrowser(f, binding, run) {
  const { port1, port2 } = new MessageChannel();
  const transport = attachBrowserAutomationTransport({ host: f.host, target: f.tab, origin, tabId: "tab-a",
    port: port1, ...binding });
  const client = createBrowserAutomationClient(port2);
  return Promise.resolve().then(() => run(client, transport)).finally(() => {
    client.close();
    transport.close();
  });
}

test("browser MessageChannel scopes discovery, consent, tool inventory and edits to the bound tab", () => using({
  requestConsent: () => true,
}, async f => {
  await withBrowser(f, {}, async client => {
    assert.deepEqual(await success(client.discover()), { sessions: [f.doc] });
    const grant = { clientName: "browser", target: f.doc, access: "edit" };
    assert.deepEqual(await client.consent({ ...grant, target: f.nextTab }), denied("wrong_session"));
    assert.deepEqual(await client.consent({ ...grant, target: f.second }), denied("wrong_session"));
    const before = await f.state();
    assert.deepEqual(await client.call("tab-b", "create", shape), denied("wrong_session"));
    assert.deepEqual(await client.call("bad", "create", shape), denied("invalid_credential"));
    assert.deepEqual(await client.request("tools/call", { credential: "tab-a", name: "create", arguments: shape,
      tabId: f.nextTab.tabId }), denied("invalid_usage"));
    assert.deepEqual(await client.request("tools/call", null), denied("invalid_usage"));
    assert.deepEqual(await f.state(), before);
    const { credential, target } = await success(client.consent(grant));
    assert.deepEqual(target, f.tab);
    assert.equal(hashDiscovery(await success(client.listTools(credential))), discoveryHash);
    const created = await success(client.call(credential, "create", shape));
    const inspected = await success(client.call(credential, "inspect"));
    matchSession(created, inspected);
    assert.equal(inspected.docId, f.doc.docId);
    assert.equal(inspected.rows[0].name, shape.name);
    assert.deepEqual(await success(client.listRoots(credential)), { roots: [] });
  });
}));

test("wrong origin cannot create through the browser MessageChannel", () => using({}, async f => {
  const before = await f.state();
  await withBrowser(f, { origin: foreignOrigin }, async client => {
    const reply = await client.call("tab-a", "create", shape);
    assert.deepEqual(await f.state(), before, "unauthorized browser origin changed session state");
    assert.deepEqual(reply, denied("wrong_origin"));
    assert.deepEqual(await client.discover(), denied("wrong_origin"));
  });
}));

function concreteCalls(f, url, browser) {
  const flags = (from, target) => ["--url", url, "--origin", from,
    ...(target ? ["--doc", target.docId, "--incarnation", target.incarnation] : [])];
  return {
    sdk: (name, args, { credential = "edit", target = f.doc } = {}) => f.sdk(credential).call(target, name, args),
    cli: (name, args, { credential = "edit", from = origin, target } = {}) =>
      subprocess(credential, ...flags(from, target), ...(name ? ["call", name, JSON.stringify(args)] : ["tools"])),
    stdio: async (name, args, { credential = "edit", from = origin, target } = {}) => {
      const messages = await stdioReplies(credential, flags(from, target), [handshake,
        name ? rpc("tools/call", { name, arguments: args }) : rpc("tools/list", {})]);
      assert.equal(messages.length, 2);
      assert.equal(messages[0].result.protocolVersion, handshake.params.protocolVersion);
      return messages[1];
    },
    http: (name, args, { credential = "edit", from = origin, target } = {}) =>
      http(url, name ? rpc("tools/call", { name, arguments: args }) : rpc("tools/list", {}), {
        auth: "Bearer " + credential, from,
        headers: target && { "X-OpenPencil-Doc": target.docId, "X-OpenPencil-Incarnation": target.incarnation },
      }),
    browser: (name, args, { credential = "tab-a", from = origin, target } = {}) => {
      const invoke = client => name ? client.call(credential, name, args) : client.listTools(credential);
      return target ? withBrowser(f, { origin: from, target, tabId: "tab-b" }, invoke)
        : from !== origin ? withBrowser(f, { origin: from }, invoke) : invoke(browser);
    },
  };
}

function assertConcreteResult(surface, reply, result, tool, message) {
  const envelope = { ok: true, result };
  const response = { jsonrpc: "2.0", id: create.id, result };
  const expected = { sdk: envelope, browser: envelope, cli: { exitCode: 0, json: envelope },
    http: { status: 200, message: response }, stdio: tool ? { ...response, result: content(result) } : response };
  assert.deepEqual(reply, expected[surface], message);
}

function assertConcreteRefusal(surface, reply, reason) {
  const toolError = !["wrong_origin", "invalid_credential", "wrong_session", "forbidden"].includes(reason);
  const usage = reason === "invalid_usage";
  const error = stdioError(create.id, usage ? -32602 : -32000, reason);
  const expected = { sdk: denied(reason), browser: denied(reason), cli: { exitCode: usage ? 2 : 1, json: denied(reason) },
    http: { status: toolError ? 200 : 403, message: error },
    stdio: toolError ? { jsonrpc: "2.0", id: create.id, result: { ...content({ error: reason }), isError: true } } : error };
  assert.deepEqual(reply, expected[surface], `${surface} ${reason} envelope`);
}

function assertConcreteCommit(surface, tool, reply, witness, before, { rows, changed, selection, created, removed = [] }) {
  const { doc, incarnation, revision, sequence, page, visit, dirty, undo, redo } = witness.snapshot();
  const message = `${surface} ${tool} trace`;
  assert.equal(revision, before.revision + 1, message);
  assert.equal(sequence, before.sequence + 1, message);
  assert.deepEqual(witness.snapshot().rows, rows, message);
  assert.deepEqual(witness.sync(before.revision, before.visit).delta,
    { page, changed, removed, order: rows.map(row => row.id) }, message);
  assertConcreteResult(surface, reply, { docId: doc, incarnation, revision, sequence, page, visit,
    selection, rows, dirty, undo, redo, ...(created === undefined ? {} : { created }) }, true, message);
}

test("concrete transport Step 3 parity and batch undo", () => using({}, f => withHttp(f, url =>
  withBrowser(f, {}, async browser => {
    const witness = f.session.attach("step-3-witness", "edit");
    const other = f.other.attach("step-3-other", "edit");
    const state = () => [witness.snapshot(), other.snapshot()];
    const seeded = witness.apply(witness.request({ kind: "create", ...shape, name: "Batch anchor" }));
    assert.ok(seeded.created);
    const otherBefore = other.snapshot();
    const discovery = { tools: listTools() };
    assert.equal(hashDiscovery(discovery), discoveryHash);

    for (const [surface, call] of Object.entries(concreteCalls(f, url, browser))) {
      const [before] = state();
      if (surface !== "sdk") {
        assertConcreteResult(surface, await call(), discovery, false, `${surface} discovery snapshot`);
      }
      assert.deepEqual(state(), [before, otherBefore], `${surface} discovery state`);

      const made = await call("create", shape);
      if (control && surface === "sdk") made.result.sequence++;
      const row = witness.snapshot().rows.at(-1);
      assert.ok(row);
      for (const [key, value] of Object.entries(shape)) assert.equal(row[key], value, `${surface} rectangle ${key}`);
      assert.equal(row.parentId, before.page);
      const selection = [row.id];
      const rows = [...before.rows, row];
      assertConcreteCommit(surface, "create", made, witness, before, { rows, changed: [row], selection, created: row.id });
      assert.deepEqual(other.snapshot(), otherBefore, `${surface} creation changed the other document`);

      const anchor = before.rows.find(layer => layer.id === seeded.created);
      const items = [{ id: anchor.id, x: 31, y: 47 }, { id: row.id, x: 53, y: 61 }];
      const stable = state();
      const refused = await call("batch", { items: [items[0], { ...items[1], id: "missing" }] });
      assertConcreteRefusal(surface, refused, "unknown-layer");
      assert.deepEqual(state(), stable, `${surface} invalid batch changed session state`);
      const attempts = [
        [{ credential: "unknown" }, "invalid_credential"],
        [{ target: f.second }, "wrong_session"],
        ...(surface === "sdk" ? [] : [[{ from: foreignOrigin }, "wrong_origin"]]),
      ];
      for (const [options, reason] of attempts) {
        assertConcreteRefusal(surface, await call("create", shape, options), reason);
        assert.deepEqual(state(), stable, `${surface} ${reason} changed session state`);
      }
      if (surface === "cli") {
        assert.deepEqual(await subprocess("edit", "--url", url, "--origin", origin, "call", "create", "{"),
          { exitCode: 2, json: denied("invalid_usage") });
        assert.deepEqual(state(), stable, "CLI usage error changed session state");
      }

      const moved = rows.map(layer => {
        const item = items.find(({ id }) => id === layer.id);
        return item ? { ...layer, x: item.x, y: item.y } : layer;
      });
      const changed = moved.filter((layer, index) => layer !== rows[index]);
      assertConcreteCommit(surface, "batch", await call("batch", { items }), witness, stable[0],
        { rows: moved, changed, selection });
      const beforeUndo = witness.snapshot();
      assertConcreteCommit(surface, "undo", await call("undo", {}), witness, beforeUndo,
        { rows, changed: rows.filter((layer, index) => layer !== moved[index]), selection });
      assert.equal(witness.snapshot().undo, stable[0].undo, `${surface} undo did not restore the prior history boundary`);
      assert.deepEqual(other.snapshot(), otherBefore, `${surface} batch or undo changed the other document`);
    }
  }))));

const broaderEditing = "concrete transport Step 9 broader layer editing parity";
test(broaderEditing, () => using({ observeGraph: true }, f => withHttp(f, url =>
  withBrowser(f, {}, async browser => {
    const witness = f.session.attach("step-9-witness", "edit");
    const other = f.other.attach("step-9-other", "edit");
    const otherBefore = other.snapshot();
    const page = witness.snapshot().page;
    const layers = parent => f.children(parent).map(({ id, type, parentId, name, x, y, width, height }) =>
      ({ id, type, parentId, name, x, y, width, height }));

    for (const [surface, call] of Object.entries(concreteCalls(f, url, browser))) {
      const commit = async (name, args, expected) => {
        const before = witness.snapshot();
        const reply = await call(name, args);
        if (control && surface === "sdk" && name === "resize") reply.result.rows.at(-1).width++;
        assertConcreteCommit(surface, name, reply, witness, before, expected(before));
        assert.deepEqual(other.snapshot(), otherBefore, `${surface} ${name} changed the other document`);
      };
      const refuse = async (name, args, reason, options) => {
        const before = witness.snapshot();
        const graphBefore = [layers(page), layers(frame.id)];
        assertConcreteRefusal(surface, await call(name, args, options), reason);
        assert.deepEqual([layers(page), layers(frame.id)], graphBefore);
        assert.deepEqual([witness.snapshot(), other.snapshot()], [before, otherBefore]);
      };
      const frameArgs = { ...shape, name: "Frame", shape: "FRAME", x: 8, y: 12, width: 300, height: 240 };
      const { shape: frameType, ...frameBox } = frameArgs;
      let frame, rect, child;
      await commit("create", frameArgs, ({ rows }) => {
        const created = layers(page).at(-1).id;
        frame = { id: created, parentId: page, ...frameBox, opacity: 1, emptyFrame: true };
        assert.deepEqual(layers(page).at(-1), { id: created, type: frameType, parentId: page, ...frameBox });
        return { rows: [...rows, frame], changed: [frame], selection: [created], created };
      });
      await commit("create", { ...shape, shape: "RECTANGLE" }, ({ rows }) => {
        const created = layers(page).at(-1).id;
        rect = { id: created, parentId: page, ...shape, opacity: 1 };
        return { rows: [...rows, rect], changed: [rect], selection: [created], created };
      });

      await refuse("create", { ...shape, shape: "TRIANGLE" }, "invalid_usage");
      await refuse("resize", { id: rect.id, x: 29, y: 37, width: 0, height: 70 }, "invalid_usage");
      const geometry = { id: rect.id, x: 29, y: 37, width: 102, height: 70 };
      await commit("resize", geometry, ({ rows }) => {
        rect = { ...rect, ...geometry };
        return { rows: [...rows.slice(0, -1), rect], changed: [rect], selection: [rect.id] };
      });
      const copyPosition = { x: 146, y: 85 };
      await commit("duplicate", { id: rect.id, ...copyPosition }, ({ rows }) => {
        const created = layers(page).at(-1).id;
        assert.notEqual(created, rect.id);
        const copy = { ...rect, ...copyPosition, id: created };
        return { rows: [...rows, copy], changed: [copy], selection: [created], created };
      });

      const childBox = { ...shape, name: "Child", x: 2, y: 4 };
      const { emptyFrame, ...filled } = frame;
      await commit("create", { ...childBox, parentId: frame.id }, ({ rows }) => {
        const created = layers(frame.id)[0].id;
        child = { id: created, type: "RECTANGLE", parentId: frame.id, ...childBox };
        assert.deepEqual(layers(frame.id), [child]);
        return { rows: rows.map(row => row.id === frame.id ? filled : row), changed: [filled],
          selection: [created], created };
      });
      for (const index of [-1, 0.5])
        await refuse("reparent", { id: rect.id, parentId: frame.id, index }, "invalid_usage");
      if (surface !== "browser") {
        for (const [name, args] of [["resize", geometry], ["duplicate", { id: rect.id, ...copyPosition }],
          ["reparent", { id: rect.id, parentId: frame.id }]]) {
          await refuse(name, args, "forbidden", { credential: "move" });
        }
      }

      const prior = witness.snapshot();
      const reparented = prior.rows.filter(row => row.id !== rect.id);
      const nested = { id: rect.id, type: "RECTANGLE", parentId: frame.id, name: rect.name,
        x: geometry.x - frame.x, y: geometry.y - frame.y, width: geometry.width, height: geometry.height };
      await commit("reparent", { id: rect.id, parentId: frame.id, index: 0 }, () => {
        assert.deepEqual(layers(frame.id), [nested, child]);
        return { rows: reparented, changed: [], removed: [rect.id], selection: [child.id] };
      });
      await refuse("reparent", { id: frame.id, parentId: rect.id }, "cycle");
      await commit("undo", {}, () => {
        assert.deepEqual(layers(frame.id), [child]);
        return { rows: prior.rows, changed: [rect], selection: [child.id] };
      });
      assert.equal(witness.snapshot().undo, prior.undo, `${surface} undo did not restore the prior history boundary`);
      await commit("redo", {}, () => {
        assert.deepEqual(layers(frame.id), [nested, child]);
        return { rows: reparented, changed: [], removed: [rect.id], selection: [child.id] };
      });
      await commit("reparent", { id: rect.id, parentId: frame.id }, () => {
        assert.deepEqual(layers(frame.id), [child, nested]);
        return { rows: reparented, changed: [], selection: [child.id] };
      });
    }
  }))));

const evalParams = { name: "eval", arguments: { code: "wait for cancellation" } };
const cancelRpc = requestId => ({ jsonrpc: "2.0", method: "notifications/cancelled", params: { requestId } });
function waitingEvaluator() {
  const signals = [];
  let start;
  return {
    signals,
    next: () => new Promise(resolve => { start = resolve; }),
    options: {
      allowEval: true,
      evaluateIsolated(_input, { signal }) {
        signals.push(signal);
        start(signal);
        return new Promise(() => {});
      },
    },
  };
}
function aborted(signal) {
  if (signal.aborted) return Promise.resolve();
  return new Promise(resolve => signal.addEventListener("abort", resolve, { once: true }));
}
async function bounded(promise) {
  let timer;
  try {
    return await Promise.race([promise, new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error("cancellation probe timed out")), 3000);
    })]);
  } finally {
    clearTimeout(timer);
  }
}

test("AbortSignal stops SDK eval and create plus other adapter calls without editing", async () => {
  const evaluator = waitingEvaluator();
  await using(evaluator.options, async f => {
    const before = await f.state();
    const controller = new AbortController();
    const started = evaluator.next();
    const call = f.writer.call(f.doc, "eval", evalParams.arguments, { signal: controller.signal });
    assert.equal(await bounded(started), controller.signal);
    controller.abort();
    assert.deepEqual(await bounded(call), denied("cancelled"));
    const options = { signal: controller.signal };
    assert.deepEqual(await f.writer.call(f.doc, "create", shape, options), denied("cancelled"));
    assert.deepEqual(await f.cli.call(f.doc, "create", shape, options), { exitCode: 1, json: denied("cancelled") });
    assert.deepEqual(await f.browser("tab-a", "tab-a").call(f.tab, "create", shape, options), denied("cancelled"));
    assert.deepEqual(await f.stdio.request(f.doc, create.method, create.params, options), denied("cancelled"));
    const authorizing = new AbortController();
    const editing = f.writer.call(f.doc, "create", shape, { signal: authorizing.signal });
    await Promise.resolve();
    authorizing.abort();
    assert.deepEqual(await bounded(editing), denied("cancelled"));
    assert.deepEqual(await f.state(), before);
  });
});

test("browser abort after an edit commits preserves the successful reply", () => using({}, async f => {
  const controller = new AbortController();
  let committed;
  const host = { ...f.host, async route(...args) {
    committed = await f.host.route(...args);
    controller.abort();
    return committed;
  } };
  await withBrowser(f, { host }, async client => {
    const reply = await bounded(client.call("tab-a", "create", shape, { signal: controller.signal }));
    assert.equal(controller.signal.aborted, true);
    assert.deepEqual(reply, committed);
    const inspected = await success(f.writer.call(f.doc, "inspect"));
    matchSession(await success(reply), inspected);
    assert.equal(inspected.rows.length, 1);
  });
}));

test("browser cancel and close stop a pending evaluation without mutating the document", async () => {
  const evaluator = waitingEvaluator();
  await using(evaluator.options, async f => withBrowser(f, {}, async (client, transport) => {
    const before = await f.state();
    const started = evaluator.next();
    const controller = new AbortController();
    const pending = client.call("tab-a", "eval", evalParams.arguments, { signal: controller.signal });
    const hostSignal = await bounded(started);
    controller.abort();
    assert.deepEqual(await bounded(pending), denied("cancelled"));
    await bounded(aborted(hostSignal));
    const again = evaluator.next();
    const closing = client.call("tab-a", "eval", evalParams.arguments);
    const second = await bounded(again);
    transport.close();
    await bounded(aborted(second));
    client.close();
    assert.deepEqual(await bounded(closing), denied("transport_error"));
    assert.deepEqual(await f.state(), before);
  }));
});

test("stdio MCP does not execute queued edits after stdout fails", () => using({}, async f => {
  const input = new PassThrough();
  const failure = new Error("stdout write failed");
  const output = new Writable({ write(_chunk, _encoding, callback) { callback(failure); } });
  const failed = new Promise(resolve => {
    output.once("error", resolve);
  });
  const before = await f.state();
  const served = serveMcpStdio({ request: (method, params, options) => f.stdio.request(f.doc, method, params, options),
    input, output });
  const rejected = assert.rejects(served, error => error === failure);
  try {
    input.write([rpc("ping", {}, 1), rpc(create.method, create.params, 2)].map(lineOf).join("\n") + "\n");
    assert.equal(await bounded(failed), failure);
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(await f.state(), before);
  } finally {
    input.end();
    await bounded(rejected);
  }
}));

test("stdio MCP cancellation interrupts eval without replying and EOF aborts remaining work", async () => {
  const evaluator = waitingEvaluator();
  await using(evaluator.options, async f => {
    const input = new PassThrough(), output = new PassThrough();
    let text = "";
    output.setEncoding("utf8").on("data", chunk => { text += chunk; });
    const served = serveMcpStdio({ request: (method, params, options) => f.stdio.request(f.doc, method, params, options),
      input, output });
    const send = message => input.write(lineOf(message) + "\n");
    const before = await f.state();
    try {
      const started = evaluator.next();
      send(rpc("tools/call", evalParams, 1));
      const signal = await bounded(started);
      send(cancelRpc(999));
      send({ ...cancelRpc(1), params: { requestId: 1, reason: false } });
      send({ ...cancelRpc(1), id: "not-a-notification" });
      assert.equal(signal.aborted, false);
      send(cancelRpc(1));
      await bounded(aborted(signal));
      const next = evaluator.next();
      send(rpc("ping", {}, 3));
      send(rpc("tools/call", evalParams, 4));
      const onEof = await bounded(next);
      input.end();
      await bounded(served);
      assert.equal(onEof.aborted, true);
      assert.deepEqual(replies(text), [stdioError("not-a-notification", -32601, "method_not_found"),
        { jsonrpc: "2.0", id: 3, result: {} }]);
      assert.deepEqual(await f.state(), before);
    } finally {
      input.end();
    }
  });
});

test("HTTP MCP cancels eval on disconnect or a matching scoped notification", async () => {
  const evaluator = waitingEvaluator();
  await using(evaluator.options, async f => withHttp(f, async url => {
    const headers = { "Content-Type": "application/json", Origin: origin, Authorization: "Bearer edit" };
    const send = (message, signal, overrides) => fetch(url, { method: "POST", headers: { ...headers, ...overrides },
      body: JSON.stringify(message), signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(5000)]) :
        AbortSignal.timeout(5000) });
    const before = await f.state();
    for (const byNotification of [false, true]) {
      const started = evaluator.next();
      const controller = new AbortController();
      const pending = send(rpc("tools/call", evalParams, 1), controller.signal);
      const signal = await bounded(started);
      if (byNotification) {
        assert.equal((await send(cancelRpc(1), null, { Authorization: "Bearer read" })).status, 202);
        assert.equal((await send(cancelRpc(1), null, { Origin: foreignOrigin })).status, 202);
        assert.equal(signal.aborted, false);
        assert.equal((await send(cancelRpc(1))).status, 202);
        const response = await pending;
        assert.equal(response.status, 202);
        assert.equal(await response.text(), "");
      } else {
        controller.abort();
        await assert.rejects(pending, { name: "AbortError" });
      }
      await bounded(aborted(signal));
    }
    assert.deepEqual(await f.state(), before);
  }));
});

test("stdio bridge cancellation reaches the live HTTP evaluator", async () => {
  const evaluator = waitingEvaluator();
  await using(evaluator.options, async f => withHttp(f, async url => {
    const child = spawn("node", ["engine/automation-stdio.mjs", "--url", url, "--origin", origin], {
      env: { ...process.env, OPENPENCIL_AUTOMATION_CREDENTIAL: "edit" },
    });
    let stdout = "", stderr = "";
    child.stdout.setEncoding("utf8").on("data", chunk => { stdout += chunk; });
    child.stderr.setEncoding("utf8").on("data", chunk => { stderr += chunk; });
    const stopped = new Promise((resolve, reject) => {
      child.once("close", resolve);
      child.once("error", reject);
    });
    const send = message => child.stdin.write(lineOf(message) + "\n");
    const before = await f.state();
    try {
      const started = evaluator.next();
      send(rpc("tools/call", evalParams, 1));
      const signal = await bounded(started);
      send(cancelRpc(1));
      await bounded(aborted(signal));
      closeAfterReplies(child.stdin, listen => child.stdout.on("data", () => listen(stdout)));
      send(rpc("ping", {}, drainId));
      assert.equal(await bounded(stopped), 0);
      assert.equal(stderr, "");
      assert.deepEqual(replies(stdout), [{ jsonrpc: "2.0", id: drainId, result: {} }]);
      assert.deepEqual(await f.state(), before);
    } finally {
      if (child.exitCode === null) child.kill();
    }
  }));
});

test("symlinked roots accept canonical paths returned by relative lookups", async () => {
  const sandbox = realpathSync(mkdtempSync("automation-roots-"));
  const root = join(sandbox, "root"), alias = join(sandbox, "alias");
  try {
    mkdirSync(root);
    symlinkSync(root, alias);
    const expected = { path: join(root, "file") };
    const result = await success(resolveRootPath([alias], "file"));
    assert.deepEqual(result, expected);
    assert.deepEqual(await success(resolveRootPath([alias], result.path)), expected);
    assert.deepEqual(await success(resolveRootPath([alias], join(alias, "file"))), expected);
    assert.deepEqual(resolveRootPath([alias], join(sandbox, "root-other", "file")), denied("outside_root"));
    await using({ allowedRoots: [alias] }, async f => {
      const context = { credential: "edit" };
      const result = await success(f.host.resolvePath("sdk", context, f.doc, "file"));
      assert.deepEqual(result, expected);
      assert.deepEqual(await success(f.host.resolvePath("sdk", context, f.doc, result.path)), expected);
    });
  } finally {
    rmSync(sandbox, { recursive: true, force: true });
  }
});

test("roots are validated, narrowed by consent, and scoped across browser, HTTP and stdio", async () => {
  const sandbox = realpathSync(mkdtempSync("automation-roots-"));
  const first = join(sandbox, "root"), other = join(sandbox, "root-other");
  mkdirSync(first);
  mkdirSync(other);
  symlinkSync(other, join(first, "link"));
  symlinkSync(join(other, "missing"), join(first, "dangling"));
  const roots = [first, other], list = { roots: [{ uri: pathToFileURL(first).href, name: "root" }] };
  try {
    let decision = { approved: true, roots: [first] };
    await using({ allowedRoots: roots, requestConsent: () => decision }, async f => {
      const path = join(first, "new", "file");
      assert.deepEqual(await success(resolveRootPath([first], path)), { path });
      assert.deepEqual(await success(resolveRootPath([first], "new/file")), { path });
      for (const candidate of [join(other, "file"), "../root-other/file", "link/file", "link/../root",
        "dangling/file", "bad\0path"]) assert.deepEqual(resolveRootPath([first], candidate), denied("outside_root"));
      assert.deepEqual(resolveRootPath([], path), denied("outside_root"));
      assert.deepEqual(resolveRootPath([first], 12), denied("invalid_usage"));
      for (const bad of ["relative", first + "\0", 1]) {
        assert.throws(() => createAutomationHost({ allowedRoots: [bad] }), /invalid automation roots/);
        assert.throws(() => f.host.registerClient("bad", f.doc, "read", { roots: [bad] }), /invalid automation roots/);
      }
      const request = { clientName: "root client", target: f.doc, access: "read", roots };
      const grant = await success(f.host.requestGrant("mcp-stdio", {}, request));
      assert.deepEqual(grant.roots, [first]);
      const context = { credential: grant.credential };
      assert.deepEqual(await success(f.host.resolvePath("sdk", context, f.doc, path)), { path });
      assert.deepEqual(await f.host.resolvePath("sdk", context, f.doc, join(other, "file")), denied("outside_root"));
      const [stdio] = await stdioExchange(f, grant.credential, [rpc("roots/list", {})]);
      assert.deepEqual(stdio.result, list);
      await withHttp(f, async url => {
        const reply = await http(url, rpc("roots/list", {}), { auth: "Bearer " + grant.credential });
        assert.deepEqual(reply.message.result, list);
        rpcRefusal(await http(url, rpc("roots/list", {}), { auth: "Bearer wrong" }), 403, "witness",
          "invalid_credential", -32000);
      });
      await withBrowser(f, {}, async client => {
        const { credential } = await success(client.consent(request));
        assert.deepEqual(await success(client.listRoots(credential)), list);
        assert.deepEqual(await success(client.resolvePath(credential, path)), { path });
        assert.deepEqual(await client.resolvePath(credential, "link/file"), denied("outside_root"));
      });
      decision = { approved: true, roots };
      assert.deepEqual(await f.host.requestGrant("mcp-stdio", {}, { ...request, roots: [first] }), denied("consent_denied"));
      decision = { approved: true, roots: [sandbox] };
      assert.deepEqual(await f.host.requestGrant("mcp-stdio", {}, request), denied("consent_denied"));
      assert.throws(() => f.host.registerClient("outside", f.doc, "read", { roots: [sandbox] }), /invalid automation roots/);
      renameSync(first, join(sandbox, "previous-root"));
      symlinkSync(other, first);
      assert.deepEqual(await f.host.resolvePath("sdk", context, f.doc, path), denied("outside_root"));
    });
  } finally {
    rmSync(sandbox, { recursive: true, force: true });
  }
});

const selected = cases.filter(({ name }) => !control || name.startsWith("wrong origin") ||
  name === "concrete transport Step 3 parity and batch undo" || name === broaderEditing);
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
