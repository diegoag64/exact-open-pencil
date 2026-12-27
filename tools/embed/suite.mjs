import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";

import {
  EMBED_PROTOCOL_VERSION as version, isTrustedFrameEvent, validateEmbedMessage,
} from "../../engine/embed-protocol.mjs";
import * as ports from "../../engine/embed-port.mjs";

const HOST = "https://host.example";
const FRAME = "https://frame.example";
const code = code => ({ code });
const settle = () => new Promise(resolve => setImmediate(resolve));
const packet = (type, payload, id) => ({ version, type, payload, ...(id === undefined ? {} : { id }) });
const file = new File(["design"], "design.fig", { type: "application/octet-stream", lastModified: 123 });
const bytes = text => new TextEncoder().encode(text);
const openPacket = packet("open", { file: { name: file.name, type: file.type, bytes: bytes("design") } }, "attempt");
const edit = { kind: "append", text: " edited" };

function windowDouble() {
  const listeners = new Set();
  return {
    listeners,
    addEventListener(type, listener) {
      assert.equal(type, "message");
      listeners.add(listener);
    },
    removeEventListener(type, listener) {
      assert.equal(type, "message");
      listeners.delete(listener);
    },
    receive(data, origin, source) {
      const event = { data: structuredClone(data), origin, source };
      for (const listener of listeners) listener(event);
    },
  };
}

function harness({ createEmbedHost, createEmbedFrame } = ports, extension = {}) {
  const host = windowDouble(), guest = windowDouble();
  const outgoing = [], incoming = [], hostRejected = [], frameRejected = [];
  const state = { text: "", opens: 0, edits: 0, teardowns: 0 };
  let activeFile;
  const toFrame = {
    postMessage(message, origin) {
      assert.equal(origin, FRAME);
      const data = structuredClone(message);
      outgoing.push(data);
      queueMicrotask(() => guest.receive(data, HOST, toHost));
    },
  };
  const toHost = {
    postMessage(message, origin) {
      assert.equal(origin, HOST);
      const data = structuredClone(message);
      incoming.push(data);
      queueMicrotask(() => host.receive(data, FRAME, toFrame));
    },
  };
  const handler = {
    async open(file) {
      state.opens++;
      assert.ok(file instanceof File);
      state.text = await file.text();
      activeFile = file;
    },
    edit(intent) {
      state.edits++;
      state.text += intent.text;
    },
    save() {
      return new File([state.text], activeFile.name, activeFile);
    },
    export(format) {
      assert.equal(format, "fig");
      return bytes(state.text);
    },
    onTeardown() { state.teardowns++; },
    ...extension,
  };
  return {
    host, guest, state, toFrame, toHost, outgoing, incoming, hostRejected, frameRejected,
    startHost: () => createEmbedHost({
      hostWindow: host, targetWindow: toFrame, targetOrigin: FRAME,
      onRejected: (reason, event) => hostRejected.push({ reason, event }),
    }),
    startFrame: () => createEmbedFrame({
      frameWindow: guest, hostWindow: toHost, hostOrigin: HOST, handler,
      onRejected: (reason, event) => frameRejected.push({ reason, event }),
    }),
  };
}

async function exchange() {
  const test = harness();
  test.startFrame();
  await settle();
  const host = test.startHost();
  assert.deepEqual(await host.waitForReady(), { version: 1, cloudEnabled: false });
  await assert.rejects(host.save(), code("NOT_INITIALIZED"));
  await host.init();
  await host.open(file);
  await host.edit(edit);
  const saved = await host.save();
  assert.ok(saved instanceof File);
  assert.equal(saved.name, file.name);
  assert.equal(saved.type, file.type);
  assert.equal(saved.lastModified, file.lastModified);
  assert.equal(await saved.text(), "design edited");
  assert.equal(await file.text(), "design");
  assert.deepEqual(await host.exportDocument("fig"), bytes("design edited"));
  host.teardown();
  await settle();
}

async function viewer() {
  const test = harness();
  const host = test.startHost();
  const initializing = host.init({ mode: "view" });
  await settle();
  test.startFrame();
  await initializing;
  await host.open({ name: "empty.fig", type: "", bytes: bytes("") });
  await assert.rejects(host.edit(edit), code("PERMISSION_DENIED"));
  assert.deepEqual(await host.exportDocument("fig"), bytes(""));
  assert.equal(test.state.edits, 0);
  await host.setMode("edit");
  await host.edit(edit);
  await host.setMode("view");
  await assert.rejects(host.edit(edit), code("PERMISSION_DENIED"));
  assert.equal(test.state.edits, 1);
  assert.deepEqual(await host.exportDocument("fig"), bytes(" edited"));
  host.teardown();
  await settle();
}

async function boundary(api = ports, only) {
  const test = harness(api);
  const host = test.startHost();
  test.startFrame();
  await host.init();
  const malformed = { ...openPacket, payload: { file: "not binary" } };
  const attempts = [
    ["origin", "wrong origin", openPacket, "https://other.example", test.toHost],
    ["origin", "wildcard sender", openPacket, "*", test.toHost],
    ["origin", "opaque sender", openPacket, "null", test.toHost],
    ["source", "wrong window", openPacket, HOST, {}],
    ["payload", "bad file", malformed, HOST, test.toHost],
    ["payload", "wrong version", { ...openPacket, version: 99 }, HOST, test.toHost],
    ["payload", "unknown type", { ...openPacket, type: "unknown" }, HOST, test.toHost],
    ["payload", "bad mode", packet("set-mode", { mode: "owner" }, "attempt"), HOST, test.toHost],
    ["payload", "remote file", { ...openPacket, payload: { ...openPacket.payload, url: "https://files.example/doc" } },
      HOST, test.toHost],
    ["payload", "cloud intent", packet("edit", { intent: { ...edit, data: { remoteUrl: "https://files.example/" } } },
      "attempt"), HOST, test.toHost],
    ["payload", "missing id", packet("open", openPacket.payload), HOST, test.toHost],
  ];
  for (const [gate, label, data, origin, source] of attempts) {
    if (only && only !== gate) continue;
    const rejected = test.frameRejected.length;
    const posted = test.incoming.length;
    test.guest.receive(data, origin, source);
    await settle();
    assert.equal(test.state.opens + test.state.edits, 0, `${label}: handler not called`);
    assert.equal(test.frameRejected.length, rejected + 1, `${label}: event rejected`);
    assert.equal(test.incoming.length, posted, `${label}: no reply`);
  }
  const save = host.save();
  const { id } = test.outgoing.at(-1);
  const forged = packet("result", { method: "save", file: openPacket.payload.file }, id);
  test.host.receive(forged, HOST, test.toFrame);
  test.host.receive(forged, FRAME, {});
  test.host.receive(packet("result", { method: "save", file: "bad" }, id), FRAME, test.toFrame);
  test.host.receive(packet("result", { method: "open" }, id), FRAME, test.toFrame);
  assert.equal(test.hostRejected.length, 4);
  await assert.rejects(save, code("REQUEST_FAILED"));
  host.teardown();
  await settle();
}

async function errors() {
  const source = {};
  for (const origin of ["*", "null", "", "not-an-origin", "https://host.example/", "file://"]) {
    assert.equal(isTrustedFrameEvent({ origin, source }, origin, source), false);
    assert.throws(() => ports.createEmbedHost({
      hostWindow: windowDouble(), targetWindow: { postMessage() {} }, targetOrigin: origin,
    }), TypeError);
  }
  assert.equal(validateEmbedMessage([]).ok, false);
  assert.equal(validateEmbedMessage(null).ok, false);
  assert.equal(validateEmbedMessage(packet("save", {}, " ")).ok, false);
  assert.equal(validateEmbedMessage(packet("result", { method: ["save"] }, "1")).ok, false);
  const test = harness(undefined, { export: () => "not binary" });
  const host = test.startHost();
  test.startFrame();
  await host.init();
  await assert.rejects(host.open({ name: "", type: "", bytes: bytes("") }), code("INVALID_MESSAGE"));
  await assert.rejects(host.setMode("invalid"), code("INVALID_MESSAGE"));
  await assert.rejects(host.exportDocument("fig"), code("INVALID_RESULT"));
  host.teardown();
  await settle();
}

async function teardown() {
  let started, finish;
  const saving = new Promise(resolve => { started = resolve; });
  const saved = new Promise(resolve => { finish = resolve; });
  const test = harness(undefined, { save: () => { started(); return saved; } });
  const host = test.startHost();
  test.startFrame();
  await host.init();
  const pending = host.save();
  const { id } = test.outgoing.at(-1);
  await saving;
  const rejected = assert.rejects(pending, code("TEARDOWN"));
  const queued = assert.rejects(host.edit(edit), code("TEARDOWN"));
  host.teardown();
  host.teardown();
  await Promise.all([rejected, queued]);
  assert.equal(test.state.teardowns, 1);
  assert.equal(test.host.listeners.size, 0);
  assert.equal(test.guest.listeners.size, 0);
  assert.equal(test.outgoing.filter(message => message.type === "teardown").length, 1);
  const posted = test.incoming.length;
  finish(file);
  test.host.receive(packet("result", { method: "save", file: openPacket.payload.file }, id), FRAME, test.toFrame);
  test.guest.receive(openPacket, HOST, test.toHost);
  await settle();
  assert.equal(test.incoming.length, posted);
  assert.equal(test.state.opens + test.state.edits + test.hostRejected.length, 0);
  await assert.rejects(host.open(file), code("TEARDOWN"));
  const waiting = harness().startHost();
  const readyRejected = assert.rejects(waiting.waitForReady(), code("TEARDOWN"));
  waiting.teardown();
  await readyRejected;
}

async function negativeControls() {
  const protocol = await readFile(new URL("../../engine/embed-protocol.mjs", import.meta.url), "utf8");
  const port = await readFile(new URL("../../engine/embed-port.mjs", import.meta.url), "utf8");
  const original = [
    ["origin", "event?.origin === expectedOrigin && ", "wrong origin: handler not called"],
    ["source", "event.source === expectedSource", "wrong window: handler not called"],
    ["payload", "const parsed = validateEmbedMessage(event.data);", "bad file: handler not called"],
  ];
  for (const [gate, guard, assertion] of original) {
    const dir = await mkdtemp(process.cwd() + "/embed-control-");
    try {
      const mutant = gate === "payload" ? port : protocol;
      assert.equal(mutant.split(guard).length, 2, `${gate}: unique guard to disable`);
      await writeFile(dir + "/embed-protocol.mjs", gate === "payload" ? protocol :
        protocol.replace(guard, gate === "origin" ? "" : "true"));
      await writeFile(dir + "/embed-port.mjs", gate === "payload" ?
        port.replace(guard, "const parsed = { ok: true, message: event.data };") : port);
      const api = await import(dir + "/embed-port.mjs");
      await assert.rejects(boundary(api, gate), { code: "ERR_ASSERTION", message: new RegExp(assertion) });
      console.log(`PASS negative control: ${gate} guard disabled → ${assertion}`);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }
}

if (process.argv[2] === "--negative-control") {
  await negativeControls();
  console.log("3 embed negative controls caught");
} else {
  for (const [label, test] of [
    ["Cloud-free handshake and File open/edit/save/export", exchange],
    ["local viewer mode and ordered permission changes", viewer],
    ["origin, source, envelope and payload rejection", boundary],
    ["invalid configuration, requests and handler results", errors],
    ["teardown, pending requests and late replies", teardown],
  ]) {
    await test();
    console.log(`PASS ${label}`);
  }
  console.log("5 embed cases passed");
}
