import assert from "node:assert/strict";
import { resolve } from "node:path";
import * as agentProcess from "../../engine/agent-process.mjs";
import { describeSession, parseModelSettings } from "../../engine/agents.mjs";

const { createAgentProcess, redactText, createAcpSubagentTracker, createAgentSession } = agentProcess;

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
const workspace = resolve("fixture/agent-workspace");
const unrelated = resolve("fixture/unrelated-project");

function deferred() {
  let resolve;
  const promise = new Promise(yes => { resolve = yes; });
  return { promise, resolve };
}

function double({ hold = false, fail = false, closeOnly = false, onWrite } = {}) {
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
    async write(line) {
      const message = JSON.parse(line);
      writes.push(message);
      onWrite?.(message);
    },
    [closeOnly ? "close" : "kill"]: stop,
  };
  const launcher = {
    workspace,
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

await check("launches only the ACP and Harness descriptors; only ACP receives the host workspace", async () => {
  const a = double();
  const h = double();
  const ap = createAgentProcess({ ...acp, cwd: unrelated }, { launcher: a.launcher });
  const hp = createAgentProcess({ ...harness, cwd: unrelated, projectDir: unrelated }, { launcher: h.launcher });
  await Promise.all([ap.start(), hp.start()]);
  assert.deepEqual(a.calls, [{ agentID: acp.agentID, command: acp.command, args: acp.args, cwd: workspace }],
    "ACP did not receive the host workspace");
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

await check("missing, refused and invalid ACP workspaces never reach the launcher", async () => {
  for (const value of [undefined, null, false, "", "relative", workspace + "\0", {}]) {
    const child = double();
    child.launcher.workspace = value;
    const process = createAgentProcess({ ...acp, cwd: workspace }, { launcher: child.launcher });
    await assert.rejects(process.start(), { code: "workspace_unavailable" });
    assert.equal(child.calls.length, 0);
  }
});

await check("ACP pins the workspace across session openers and options without mutating the request", async () => {
  const child = double();
  const process = createAgentProcess(acp, { launcher: child.launcher });
  const pinnedMeta = {
    claudeCode: {
      options: {
        allowedTools: ["mcp__open-pencil"],
        thinking: { type: "adaptive", display: "summarized" },
        settings: { plansDirectory: "plans" },
      },
    },
  };
  const params = {
    cwd: unrelated, sessionId: "fixture", extra: { keep: true },
    _meta: { caller: true }, mcpServers: [{ name: "fixture", type: "http", url: "https://example.invalid/mcp" }],
  };
  const original = structuredClone(params);
  await process.start();
  for (const method of ["session/new", "session/load", "session/resume", "session/fork", "session/options"]) {
    const message = { jsonrpc: "2.0", id: method, method, params };
    if (method === "session/new") {
      const pending = process.request({ id: method, toJSON: () => message });
      assert.equal(child.writes.at(-1)?.params.cwd, workspace, "ACP session workspace was not pinned");
      child.stdout(JSON.stringify({ id: method, result: {} }) + "\n");
      await pending;
    } else {
      await process.send(message);
    }
    assert.deepEqual(child.writes.at(-1), {
      ...message, params: { ...original, cwd: workspace, _meta: method === "session/options" ? original._meta : pinnedMeta },
    });
    assert.deepEqual(params, original);
  }
  await process.send({ method: "session/options" });
  assert.deepEqual(child.writes.at(-1), { method: "session/options" });
  await process.send({ method: "session/new", params: {} });
  assert.deepEqual(child.writes.at(-1), { method: "session/new", params: { cwd: workspace, _meta: pinnedMeta } });
  await process.close();
});

await check("ACP refuses malformed session openers and unapproved MCP servers before writing", async () => {
  const child = double();
  child.launcher.mcpPort = 7600;
  const process = createAgentProcess(acp, { launcher: child.launcher });
  await process.start();
  for (const message of [null, "invalid", [{ method: "session/new", params: { cwd: unrelated } }]]) {
    await assert.rejects(process.send(message), { code: "invalid_request" });
  }
  for (const params of [undefined, null, [], "invalid"]) {
    await assert.rejects(process.send({ method: "session/new", params }), { code: "invalid_request" });
  }
  for (const server of [
    { name: "fixture", type: "stdio" },
    { name: "open-pencil", type: "http", url: "https://example.invalid/mcp" },
    { name: "open-pencil_other", type: "http", url: "http://127.0.0.1:7600/mcp" },
  ]) {
    await assert.rejects(process.send({ method: "session/load", params: { mcpServers: [server] } }),
      { code: "invalid_request" });
  }
  assert.deepEqual(child.writes, []);
  const server = { name: "open-pencil", type: "http", url: "http://127.0.0.1:7600/mcp" };
  await process.send({ method: "session/new", params: { mcpServers: [server] } });
  assert.deepEqual(child.writes[0].params.mcpServers, [server]);
  child.launcher.mcpPort = 0;
  await assert.rejects(process.send({ method: "session/new", params: { mcpServers: [server] } }),
    { code: "invalid_request" });
  await process.close();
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

checks = 0;
const update = (sessionId, fields) => ({ sessionId, update: fields });
const status = (parent, sessionId, state) =>
  update(parent, { sessionUpdate: "subagent_update", sessionId, state: { state } });
const call = (sessionId, id, state = "in_progress") =>
  update(sessionId, { sessionUpdate: "tool_call_update", toolCallId: id, status: state });
const chunk = (sessionId, text) => update(sessionId,
  { sessionUpdate: "agent_message_chunk", content: { type: "text", text } });

await check("isolates nested session transcripts and chat-scoped tool-call attribution", () => {
  assert.equal(typeof createAcpSubagentTracker, "function", "Step 4 ACP subagent tracker is missing");
  const first = createAcpSubagentTracker("chat-1", "root");
  const second = createAcpSubagentTracker("chat-2", "root");
  assert.deepEqual(first.snapshot(), { root: [], subagents: [] });
  first.note(status("root", "child", "running"));
  first.note(status("child", "grandchild", "running"));
  for (const [session, text] of [["root", "one"], ["child", "two"], ["grandchild", "three"]]) {
    first.note(chunk(session, text));
  }
  first.note(call("root", "root-only"));
  first.note(call("child", "child-only"));
  first.note(call("grandchild", "shared"));
  second.note(call("another-child", "shared"));
  assert.equal(first.subagentFor("chat-1", "root-only"), undefined);
  assert.equal(first.subagentFor("chat-1", "child-only"), "child");
  assert.equal(first.subagentFor("chat-1", "shared"), "grandchild");
  assert.equal(first.subagentFor("chat-2", "shared"), undefined);
  assert.equal(second.subagentFor("chat-2", "shared"), "another-child");
  const snapshot = first.snapshot();
  assert.deepEqual(snapshot.root, [chunk("root", "one").update, call("root", "root-only").update]);
  assert.deepEqual(snapshot.subagents.map(({ sessionId, parentSessionId, updates }) =>
    [sessionId, parentSessionId, updates]), [
    ["child", "root", [chunk("child", "two").update, call("child", "child-only").update]],
    ["grandchild", "child", [chunk("grandchild", "three").update, call("grandchild", "shared").update]],
  ]);
  assert.equal(first.subagentFor("chat-1", "not-reported"), undefined);
  assert.equal(first.note({ sessionId: "child" }), undefined);
});

await check("forgets tool attribution on completion, idle/unknown, and turn end", () => {
  const turn = createAcpSubagentTracker("chat", "root");
  for (const state of ["completed", "failed"]) {
    turn.note(call("child", state));
    turn.note(call("child", state, state));
    assert.equal(turn.subagentFor("chat", state), undefined);
  }
  for (const state of ["idle", "unknown"]) {
    turn.note(call("child", state));
    turn.note(status("root", "child", state));
    assert.equal(turn.subagentFor("chat", state), undefined, "finished child kept tool attribution");
  }
  turn.note(status("root", "child", "idle"));
  turn.note(status("root", "working", "running"));
  turn.note(call("working", "active"));
  const result = turn.end();
  assert.deepEqual(result.subagents.map(({ state }) => state), ["idle", "unknown"]);
  assert.equal(turn.subagentFor("chat", "active"), undefined);
  turn.note(call("working", "late"));
  assert.equal(turn.subagentFor("chat", "late"), undefined);
  assert.deepEqual(turn.end(), result);
});

function sessionDouble(...options) {
  const children = options.map(({ opener = "root", resume = true, error, holdOpen = false, holdPrompt = false } = {}) => {
    const child = double({ onWrite(message) {
      const { id, method } = message;
      if (id === undefined) return;
      switch (method) {
        case "initialize":
          return child.reply(id, { agentCapabilities: { sessionCapabilities: resume ? { resume: {} } : {} } });
        case "session/new":
          if (holdOpen) return;
          return child.reply(id, { sessionId: opener });
        case "session/resume":
          if (error) return child.stdout(JSON.stringify({ id, error }) + "\n");
          return child.reply(id, {});
        case "session/prompt":
          if (holdPrompt) return;
          return child.reply(id, { stopReason: "end_turn" });
        case "session.create":
          return child.stdout(JSON.stringify({ type: "response", id, result: { isResume: false } }) + "\n");
      }
    } });
    child.reply = (id, result) => child.stdout(JSON.stringify({ id, result }) + "\n");
    child.update = params => child.stdout(JSON.stringify({ method: "session/update", params }) + "\n");
    return child;
  });
  const starts = [];
  const launcher = {
    workspace, mcpPort: 7600,
    start(spec, events) {
      const child = children[starts.length];
      starts.push(spec);
      assert.ok(child, "unexpected companion launch");
      return child.launcher.start(spec, events);
    },
  };
  return { launcher, starts, children };
}

const prompt = id => ({ jsonrpc: "2.0", id, method: "session/prompt", params: { prompt: [] } });
const mcpServers = [{ name: "open-pencil", type: "http", url: "http://127.0.0.1:7600/mcp" }];

await check("exit drains a reply, rejects pending work and never restarts or replays without a new caller send", async () => {
  const { launcher, starts, children: [old, replacement] } =
    sessionDouble({ holdPrompt: true }, { holdPrompt: true });
  const messages = [];
  const turns = [];
  const owner = createAgentSession(acp, {
    launcher, chatId: "chat", mcpServers,
    onMessage: message => messages.push(message), onTurnEnd: turn => turns.push(turn),
  });
  assert.equal(await owner.reconnectToStream(), null);
  const turn = assert.rejects(owner.send(prompt("prompt")), { code: "unexpected_exit" });
  await tick();
  assert.equal(owner.resumeSessionId, null, "opening a session must not make it resumable");
  assert.deepEqual(old.writes[0].params.clientCapabilities, { subagents: {} });
  old.update(chunk("child", "not root activity"));
  old.update(update("root", { sessionUpdate: "available_commands_update" }));
  assert.equal(owner.resumeSessionId, null);
  old.update(chunk("root", "turn began"));
  old.update(call("grandchild", "active"));
  assert.equal(owner.resumeSessionId, "root");
  assert.equal(owner.subagentFor("chat", "active"), "grandchild");
  const finalReply = owner.send({ id: "reuse", method: "ping" });
  await tick();
  old.stdout(JSON.stringify({ id: "reuse", result: "last before exit" }));
  old.exit();
  assert.equal(owner.subagentFor("chat", "active"), undefined, "exit left retired attribution visible");
  assert.equal((await finalReply).result, "last before exit");
  await turn;
  assert.equal(owner.subagentFor("chat", "active"), undefined);
  assert.equal(turns[0].subagents.find(child => child.sessionId === "grandchild").state, "unknown");
  await tick();
  assert.equal(starts.length, 1, "unexpected exit caused a background launch");
  assert.equal(await owner.reconnectToStream(), null);

  launcher.workspace = unrelated;
  await assert.rejects(owner.send({ id: "reuse", method: "ping" }), { code: "workspace_unavailable" });
  assert.equal(starts.length, 1, "a saved session must not resume in a different host workspace");
  launcher.workspace = workspace;
  const next = owner.send({ id: "reuse", method: "ping" });
  await tick();
  assert.equal(starts.length, 2);
  assert.deepEqual(replacement.writes.map(({ method }) => method), ["initialize", "session/resume", "ping"]);
  assert.deepEqual(replacement.writes[1].params.sessionId, "root");
  assert.deepEqual(replacement.writes[1].params.cwd, workspace);
  assert.deepEqual(replacement.writes[1].params.mcpServers, mcpServers);
  const count = messages.length;
  old.reply("reuse", "retired");
  old.update(chunk("root", "retired"));
  old.exit();
  assert.equal(messages.length, count);
  replacement.reply("reuse", "replacement");
  assert.equal((await next).result, "replacement");
  await owner.close();
  assert.equal(replacement.kills, 1);
  await assert.rejects(owner.send(prompt("closed")), { code: "process_closed" });
});

await check("records a quiet completed prompt, clears nested state on cancellation and keeps the process", async () => {
  const { launcher, starts, children: [child] } = sessionDouble({ holdPrompt: true });
  const turns = [];
  const owner = createAgentSession(acp, { launcher, chatId: "chat", onTurnEnd: turn => turns.push(turn) });
  const quiet = owner.send(prompt("quiet"));
  await tick();
  assert.equal(owner.resumeSessionId, null);
  child.reply("quiet", {});
  await quiet;
  assert.equal(owner.resumeSessionId, "root");
  const next = owner.send(prompt("cancel"));
  await tick();
  child.update(status("root", "work", "running"));
  child.update(call("work", "active"));
  await owner.cancelTurn();
  assert.deepEqual(child.writes.at(-1), { jsonrpc: "2.0", method: "session/cancel", params: { sessionId: "root" } });
  assert.equal(owner.subagentFor("chat", "active"), undefined);
  assert.equal(turns[1].subagents[0].state, "unknown");
  child.update(call("work", "late"));
  assert.equal(owner.subagentFor("chat", "late"), undefined);
  child.reply("cancel", {});
  await next;
  assert.equal(turns.length, 2);
  assert.equal(starts.length, 1);
  await owner.close();
});

await check("stops startup-waiting ACP prompts without cancelling a later prompt", async () => {
  const { launcher, starts, children: [child] } = sessionDouble({ holdOpen: true, holdPrompt: true });
  const owner = createAgentSession(acp, { launcher });
  const stopped = owner.send(prompt("stopped")).catch(error => error);
  await tick();
  assert.deepEqual(child.writes.map(w => w.method), ["initialize", "session/new"]);
  await owner.cancelTurn();
  await owner.cancelTurn();
  const next = owner.send(prompt("next"));
  void next.catch(() => {});
  child.reply(child.writes[1].id, { sessionId: "root" });
  await tick();
  assert.deepEqual(child.writes.slice(2).map(({ id, method }) => ({ id, method })),
    [{ id: "next", method: "session/prompt" }]);
  assert.equal((await stopped).code, "turn_cancelled");
  assert.equal(owner.resumeSessionId, null);
  child.reply("next", { stopReason: "end_turn" });
  assert.equal((await next).result.stopReason, "end_turn");
  assert.equal(owner.resumeSessionId, "root");
  assert.equal(starts.length, 1);
  await owner.close();
});

await check("a process that exits without turn activity starts a new ACP session on next send", async () => {
  const { launcher, children: [first, second] } = sessionDouble({ holdPrompt: true }, { opener: "fresh" });
  const owner = createAgentSession(acp, { launcher });
  const pending = assert.rejects(owner.send(prompt("first")), { code: "unexpected_exit" });
  await tick();
  first.exit();
  await pending;
  await owner.send(prompt("second"));
  assert.deepEqual(second.writes.map(w => w.method), ["initialize", "session/new", "session/prompt"]);
  assert.equal(second.writes.at(-1).params.sessionId, "fresh");
  await owner.close();
});

await check("retains a quiet final prompt reply even when the caller sends again immediately after exit", async () => {
  const { launcher, children: [first, second] } = sessionDouble({ holdPrompt: true }, {});
  const owner = createAgentSession(acp, { launcher });
  const pending = owner.send(prompt("first"));
  await tick();
  first.stdout(JSON.stringify({ id: "first", result: { stopReason: "end_turn" } }));
  first.exit();
  const next = owner.send(prompt("next"));
  await Promise.all([pending, next]);
  assert.deepEqual(second.writes.map(w => w.method), ["initialize", "session/resume", "session/prompt"]);
  await owner.close();
});

for (const [label, descriptor, options] of [
  ["replacement capability", acp, { resume: false }],
  ["catalog capability", describe("acp:gemini-cli"), {}],
  ["missing session", acp, { error: { code: -32002 } }],
  ["missing Codex rollout in message", acp, { error: { code: -32603, message: "no rollout found for thread id saved" } }],
  ["missing Codex rollout in data", acp, { error: { code: -32603, data: { details: "no rollout found for thread id saved" } } }],
]) {
  await check(`retires a saved ACP session on ${label} without falling back to a new session`, async () => {
    const { launcher, starts, children: [child] } = sessionDouble(options);
    const owner = createAgentSession(descriptor, { launcher, resume: "saved" });
    await assert.rejects(owner.send(prompt("one")), { code: "resume_unavailable" });
    assert.equal(owner.readOnly, true);
    assert.equal(owner.resumeSessionId, null);
    assert.equal(child.kills, 1);
    assert.ok(child.writes.every(({ method }) => method === "initialize" || method === "session/resume"));
    await assert.rejects(owner.send(prompt("two")), { code: "resume_unavailable" });
    assert.equal(starts.length, 1);
    await owner.close();
  });
}

for (const [code, expected] of [[-32000, "auth_required"], [-32600, "resume_retryable"]]) {
  await check(`preserves the saved session across ACP ${expected}`, async () => {
    const { launcher, children: [first, second] } = sessionDouble({ error: { code } }, {});
    const owner = createAgentSession(acp, { launcher, resume: "saved" });
    await assert.rejects(owner.send(prompt("one")), { code: expected });
    assert.equal(owner.resumeSessionId, "saved");
    assert.equal(owner.readOnly, false);
    assert.equal(first.kills, 1);
    assert.deepEqual(first.writes.map(w => w.method), ["initialize", "session/resume"]);
    await owner.send(prompt("two"));
    assert.deepEqual(second.writes.map(w => w.method), ["initialize", "session/resume", "session/prompt"]);
    assert.equal(second.writes[1].params.sessionId, "saved");
    assert.equal(second.writes[2].params.sessionId, "saved");
    await owner.close();
  });
}

await check("stops an active Harness turn without closing its session", async () => {
  const { launcher, starts, children: [child] } = sessionDouble({});
  const owner = createAgentSession(harness, { launcher, sessionId: "logical" });
  const sendTurn = id => owner.send({ id, method: "session.turn", params: { prompt: "work" } });
  const turn = sendTurn("turn");
  await tick();
  await owner.cancelTurn();
  await owner.cancelTurn();
  const cancellations = child.writes.slice(2);
  assert.deepEqual(cancellations.map(({ method, params }) => ({ method, params })),
    [{ method: "session.cancel", params: { sessionId: "logical" } }]);
  assert.equal(typeof cancellations[0].id, "string");
  assert.notEqual(cancellations[0].id, "turn");
  child.stdout(JSON.stringify({ type: "response", id: cancellations[0].id, result: { cancelled: true } }) + "\n");
  child.stdout(JSON.stringify({ type: "response", id: "turn", result: { cancelled: true } }) + "\n");
  assert.deepEqual((await turn).result, { cancelled: true });
  await owner.cancelTurn();
  const next = sendTurn("next");
  await tick();
  assert.deepEqual(child.writes.map(w => w.method), ["session.create", "session.turn", "session.cancel", "session.turn"]);
  child.stdout(JSON.stringify({ type: "response", id: "next", result: { completed: true } }) + "\n");
  assert.deepEqual((await next).result, { completed: true });
  assert.equal(starts.length, 1);
  assert.equal(child.kills, 0);
  await owner.close();
});

await check("recreates the logical Harness session on next send without replaying pending work", async () => {
  const { launcher, starts, children: [first, second] } = sessionDouble({}, {});
  const configuration = { adapter: "pi", sandbox: "just-bash" };
  const owner = createAgentSession(harness, { launcher, sessionId: "logical", configuration });
  const pending = assert.rejects(owner.send({ id: "turn-one", method: "session.turn", params: { prompt: "first" } }),
    { code: "unexpected_exit" });
  await tick();
  first.exit();
  await pending;
  assert.equal(await owner.reconnectToStream(), null);
  assert.equal(starts.length, 1);
  const next = owner.send({ id: "turn-two", method: "session.turn", params: { prompt: "next" } });
  await tick();
  assert.deepEqual(second.writes.map(w => w.method), ["session.create", "session.turn"]);
  assert.deepEqual(second.writes[0].params, { sessionId: "logical", configuration });
  assert.deepEqual(second.writes[1].params, { sessionId: "logical", prompt: "next" });
  second.stdout(JSON.stringify({ type: "response", id: "turn-two", result: "fresh" }) + "\n");
  assert.equal((await next).result, "fresh");
  await owner.close();
});

console.log(`PASS 0401 step 4: ${checks} checks, 0 skipped`);
