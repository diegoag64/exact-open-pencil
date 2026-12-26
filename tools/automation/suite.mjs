import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  AUTOMATION_INVENTORY, createAutomationHost, createBrowserBridgeAdapter, createCliAdapter,
  createMcpAdapter, createSdkAdapter, listAdapters, listTools,
} from "../../engine/automation.mjs";

const control = process.argv[2] === "--negative-control";
let engine;
try {
  engine = await import("../../engine/session.mjs");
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
for (const { name, run } of selected) {
  try {
    await run();
    console.log("PASS", name);
  } catch (error) {
    console.error("FAIL", name);
    throw error;
  }
}
console.log("Automation:", selected.length, "passed,", cases.length - selected.length, "not selected");
