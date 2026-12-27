import assert from "node:assert/strict";
import { createAgentProcess, redactText } from "../../engine/agent-process.mjs";
import { describeSession, parseModelSettings } from "../../engine/agents.mjs";

const describe = providerID => describeSession(parseModelSettings({
  version: 1,
  connections: [{
    id: "connection", providerID, customBaseURL: "", customAPIType: "completions",
    credentialProfileId: "probe",
  }],
  models: [{
    id: "model-test", name: "Test", connectionId: "connection", modelID: "", customModelID: "",
    capabilities: ["tools"],
  }],
  assignments: { design: "model-test" },
}), "design");

const acp = describe("acp:codex");
const harness = describe("harness:pi");

function deferred() {
  let resolve;
  const promise = new Promise(yes => { resolve = yes; });
  return { promise, resolve };
}

function double({ hold = false, fail = false, closeOnly = false } = {}) {
  const started = deferred();
  const entered = deferred();
  const calls = [];
  const writes = [];
  let events;
  let kills = 0;
  const stop = async () => {
    kills++;
    events.onExit({ code: null, signal: "SIGTERM" });
  };
  const handle = {
    async write(line) { writes.push(JSON.parse(line)); },
    [closeOnly ? "close" : "kill"]: stop,
  };
  const launcher = {
    start(spec, handlers) {
      calls.push(spec);
      events = handlers;
      entered.resolve();
      if (fail) throw new Error("fixture launch failure");
      return hold ? started.promise : Promise.resolve(handle);
    },
  };
  return {
    calls, writes, launcher, entered: entered.promise,
    release: () => started.resolve(handle),
    stdout: chunk => events.onStdout(chunk),
    stderr: chunk => events.onStderr(chunk),
    exit: (code = 0) => events.onExit({ code, signal: null }),
    get kills() { return kills; },
    get signal() { return events.signal; },
  };
}

const tick = () => new Promise(resolve => setImmediate(resolve));
const encode = text => new TextEncoder().encode(text);
let checks = 0;
async function check(label, run) {
  await run();
  console.log(`  PASS ${label}`);
  checks++;
}

await check("launches only the ACP and Harness descriptors", async () => {
  const a = double();
  const h = double();
  const ap = createAgentProcess(acp, { launcher: a.launcher });
  const hp = createAgentProcess(harness, { launcher: h.launcher });
  await Promise.all([ap.start(), hp.start()]);
  assert.deepEqual(a.calls, [{ agentID: acp.agentID, command: acp.command, args: acp.args }]);
  assert.notEqual(a.calls[0].args, acp.args);
  assert.deepEqual(h.calls, [{
    program: "openpencil-harness", adapter: "pi", sandbox: "just-bash",
    credentialKey: "v1:harness-pi:probe:api-key",
  }]);
  await Promise.all([ap.close(), hp.close()]);
  for (const value of [null, describe("openai")]) {
    assert.throws(() => createAgentProcess(value, { launcher: a.launcher }), { code: "invalid_session_kind" });
  }
  for (const value of [{ providerID: "openpencil", kind: "api" }, { kind: "openpencil" }]) {
    assert.throws(() => createAgentProcess(value, { launcher: a.launcher }), { code: "deferred_to_0403" });
  }
  assert.throws(() => createAgentProcess({ ...acp, command: "not-the-catalog-command" }, { launcher: a.launcher }),
    { code: "invalid_session_kind" });
  assert.throws(() => createAgentProcess({ ...acp, args: ["--different"] }, { launcher: a.launcher }),
    { code: "invalid_session_kind" });
});

await check("already-aborted start calls no launcher", async () => {
  const child = double();
  const process = createAgentProcess(acp, { launcher: child.launcher });
  await assert.rejects(process.start({ signal: AbortSignal.abort() }), { code: "startup_aborted" });
  assert.equal(child.calls.length, 0);
});

for (const kind of ["abort", "timeout", "close"]) {
  await check(`${kind} stops startup and reaps a late child`, async () => {
    const child = double({ hold: true, closeOnly: kind === "close" });
    const abort = new AbortController();
    const process = createAgentProcess(acp, {
      launcher: child.launcher, ...(kind === "timeout" && { startupTimeoutMs: 5 }),
    });
    const start = process.start({ signal: abort.signal });
    const rejected = assert.rejects(start, {
      code: { abort: "startup_aborted", timeout: "startup_timeout", close: "process_closed" }[kind],
    });
    await child.entered;
    if (kind === "abort") abort.abort();
    if (kind === "close") await process.close();
    await rejected;
    assert.equal(child.signal.aborted, true);
    child.release();
    await tick();
    assert.equal(child.kills, 1);
  });
}

await check("an abort immediately after a successful launch leaves the child running", async () => {
  const child = double({ hold: true });
  const abort = new AbortController();
  const process = createAgentProcess(acp, { launcher: child.launcher });
  const start = process.start({ signal: abort.signal });
  await child.entered;
  child.release();
  queueMicrotask(() => abort.abort());
  await start;
  assert.equal(child.signal.aborted, false);
  assert.equal(process.state, "running");
  await process.close();
});

await check("reports a failed launch and refuses writes when no child started", async () => {
  const child = double({ fail: true });
  const process = createAgentProcess(harness, { launcher: child.launcher });
  await assert.rejects(process.start(), { code: "startup_failed" });
  await assert.rejects(process.send({ method: "ping" }), { code: "process_closed" });
});

await check("frames split UTF-8, drops a whole oversized line and recovers", async () => {
  const child = double();
  const messages = [];
  const diagnostics = [];
  const process = createAgentProcess(acp, {
    launcher: child.launcher, maxLineBytes: 24,
    onMessage: message => messages.push(message), onDiagnostic: item => diagnostics.push(item),
  });
  await process.start();
  const split = encode('{"text":"漢"}\n');
  child.stdout(split.subarray(0, 10));
  assert.deepEqual(messages, []);
  child.stdout(split.subarray(10));
  child.stdout('\n{"n":"' + "x".repeat(30));
  child.stdout('{"ignored":true}" }\nnot JSON\n{"ok":1}\n');
  assert.deepEqual(messages, [{ text: "漢" }, { ok: 1 }]);
  assert.deepEqual(diagnostics.map(item => item.code), ["oversized_line", "malformed_line"]);
  assert.ok(!JSON.stringify(diagnostics).includes("not JSON"));
  await process.close();
});

await check("limits Harness request bytes, not character count", async () => {
  const child = double();
  const process = createAgentProcess(harness, { launcher: child.launcher });
  await process.start();
  const limit = 1024 * 1024;
  const body = { text: "" };
  body.text = "x".repeat(limit - Buffer.byteLength(JSON.stringify(body)));
  await process.send(body);
  await assert.rejects(process.send({ text: "é".repeat(limit / 2) }), { code: "oversized_request" });
  assert.equal(child.writes.length, 1);
  await process.close();
});

for (const session of [acp, harness]) {
  await check(`${session.kind} cancel leaves the child running and close rejects pending work deliberately`, async () => {
    const child = double();
    const messages = [];
    const process = createAgentProcess(session, { launcher: child.launcher, onMessage: m => messages.push(m) });
    const params = { sessionId: "session" };
    await process.start();
    await process.cancelTurn(params);
    assert.deepEqual(child.writes, [session.kind === "acp"
      ? { jsonrpc: "2.0", method: "session/cancel", params }
      : { type: "session.cancel", ...params }]);
    assert.equal(child.kills, 0);
    const reply = session.kind === "acp"
      ? { jsonrpc: "2.0", id: "ping", result: "pong" }
      : { type: "response", id: "ping", result: "pong" };
    const response = process.request({ id: "ping", method: "ping" });
    child.stdout(JSON.stringify(reply) + "\n");
    assert.deepEqual(await response, reply);
    assert.deepEqual(messages, [reply]);
    const pending = assert.rejects(process.request({ id: "pending", method: "ping" }), { code: "process_closed" });
    await process.close();
    await pending;
    assert.equal(process.state, "closed");
    assert.equal(child.kills, 1);
    await process.close();
    assert.equal(child.kills, 1);
  });
}

await check("drains final stdout before reporting unexpected exit even with a zero exit code", async () => {
  const child = double();
  const messages = [];
  const process = createAgentProcess(acp, { launcher: child.launcher, onMessage: message => messages.push(message) });
  await process.start();
  const answered = process.request({ id: "done", method: "first" });
  const pending = assert.rejects(process.request({ id: "waiting", method: "second" }),
    { code: "unexpected_exit" });
  const reply = { jsonrpc: "2.0", id: "done", result: "last" };
  child.stdout(JSON.stringify(reply));
  child.exit();
  assert.deepEqual(await answered, reply);
  await pending;
  assert.deepEqual(messages, [reply]);
  assert.equal(process.state, "failed");
  await process.close();
  assert.equal(child.kills, 0);
});

await check("redacts stderr, including a secret split across chunks and final stderr without newline", async () => {
  const child = double();
  const diagnostics = [];
  const secret = "fixture-private-marker";
  const process = createAgentProcess(acp, {
    launcher: child.launcher, redactSecrets: [secret],
    onDiagnostic: item => diagnostics.push(item),
  });
  await process.start();
  child.stderr("WARN Bearer privateBearer sk-faketest123 api_key=fakeApi token=fakeToken ");
  child.stderr("https://fakeUser:fakePass@example.org/ fixture-private-");
  child.stderr("marker\nfinal fixture-private-marker");
  child.exit();
  const raw = [
    "privateBearer", "sk-faketest123", "fakeApi", "fakeToken", "fakeUser", "fakePass", secret,
  ];
  const log = JSON.stringify(diagnostics);
  assert.ok(raw.every(value => !log.includes(value)), "stderr diagnostics exposed a planted secret");
  assert.deepEqual(diagnostics.filter(item => item.code === "stderr").map(item => item.text), [
    "WARN Bearer [redacted] [redacted] api_key=[redacted] token=[redacted] https://[redacted]@example.org/ [redacted]",
    "final [redacted]",
  ]);
  assert.equal(redactText("Authorization: Basic secretValue", []), "Authorization: Basic [redacted]");
});

console.log(`PASS 0401 step 2: ${checks} checks, 0 skipped`);
