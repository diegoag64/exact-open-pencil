import assert from "node:assert/strict";
import { getEventListeners } from "node:events";
import { join } from "node:path";
import { SceneGraph } from "@open-pencil/scene-graph";
import { bindDocument } from "../../engine/session.mjs";

const wiring = await import("../../engine/agent-host.mjs").catch(error => {
  if (error.code !== "ERR_MODULE_NOT_FOUND" || !error.message.includes("agent-host.mjs")) throw error;
  assert.fail("Step 6 agent host wiring is missing");
});
const { createAgentHost } = wiring;
const { appendUndoneCallsContext } = await import(join(process.argv[2], "src/app/ai/chat/context.ts"));

async function until(done, label) {
  for (let turns = 0; !done(); turns++) {
    assert.ok(turns < 1000, "Timed out waiting for " + label);
    await new Promise(resolve => setImmediate(resolve));
  }
}

function provider() {
  const { port1, port2 } = new MessageChannel();
  const received = [];
  let read = 0;
  port2.onmessage = ({ data }) => received.push(data);
  return {
    host: port1,
    port: port2,
    received,
    async next(type) {
      await until(() => received.length > read, type);
      const message = received[read++];
      assert.equal(message.type, type);
      return message;
    },
    async turn(credential = "planted secret") {
      const { id } = await this.next("credential");
      return this.resolveLookup(id, credential);
    },
    async lateCredential(id) {
      // Fence any open sent by the host's receiver on the same port.
      port1.addEventListener("message", ({ data }) => {
        if (data.type === "credential") port1.postMessage({ type: "observed", id: data.id });
      }, { once: true });
      port2.postMessage({ type: "credential", id, credential: "late fixture" });
      assert.equal((await this.next("observed")).id, id);
    },
    async resolveLookup(id, credential) {
      port2.postMessage({ id, type: "credential", credential });
      const open = await this.next("open");
      assert.equal(open.id, id);
      assert.ok(open.credential === credential, "Wrong credential for this request");
      return {
        open,
        preview: (callId, intent) => port2.postMessage({ id, type: "event", event: { type: "preview", callId, intent } }),
        commit: (callId, intent) => port2.postMessage({ id, type: "event", event: { type: "commit", callId, intent } }),
        say: text => port2.postMessage({ id, type: "event", event: { type: "text", text } }),
        diagnostic: text => port2.postMessage({ id, type: "event", event: { type: "diagnostic", text } }),
        done: () => port2.postMessage({ id, type: "done" }),
        fail: () => port2.postMessage({ id, type: "error" }),
      };
    },
  };
}

const open = [];

function fixture(access = "move") {
  const graph = new SceneGraph();
  const other = graph.addPage("Other").id;
  const session = bindDocument("original", graph);
  const canvas = session.attach("canvas");
  const create = () => canvas.apply(canvas.request({ kind: "create", name: "Card", x: 0, y: 0, width: 20, height: 10 })).created;
  const id = create();
  const first = canvas.sync(-1).page;
  let queue = Promise.resolve();
  const state = { ready: true, published: undefined, changes: 0, tools: [] };
  const enqueue = work => {
    const done = queue.then(work);
    queue = done.catch(() => {});
    return done;
  };
  const host = createAgentHost({
    view: session.attach("agent", access),
    visible: () => canvas,
    enqueue,
    ready: () => state.ready,
    publish: snapshot => { state.published = snapshot; },
    changed: () => { state.changes++; },
    toolCompleted: ({ tool, failed }) => state.tools.push({ tool, failed }),
  });
  const connect = () => {
    const next = provider();
    open.push(next.port);
    host.connect(next.host);
    return next;
  };
  return {
    graph, canvas, create, id, first, other, host, state, connect,
    show(page) {
      assert.equal(canvas.apply(canvas.request({ kind: "page", id: page })).reason, undefined);
    },
    block() {
      let release;
      enqueue(() => new Promise(resolve => { release = resolve; }));
      return async () => {
        await until(() => release, "the queue");
        release();
      };
    },
    x: (layer = id) => canvas.sync(-1).rows.find(row => row.id === layer).x,
    move: (x, layer = id) => ({ kind: "move", id: layer, x, y: 0 }),
    turns: () => (state.published?.conversation ?? []).map(turn => ({
      state: turn.state,
      calls: turn.calls.map(call => call.reason ? call.state + ":" + call.reason : call.state),
    })),
    settled(count, label) {
      return until(() => state.published?.conversation.length === count &&
        state.published.conversation.at(-1).state !== "streaming", label);
    },
  };
}

let checks = 0;
async function check(action) {
  await action();
  checks++;
}

await check(async () => {
  const f = fixture(), agent = f.connect();
  const parent = f.graph.createNode("FRAME", f.first, { x: 80, y: 60, width: 300, height: 200 });
  const child = f.graph.createNode("FRAME", parent.id, { x: 10, y: 30, width: 50, height: 50 });
  const horizontal = { kind: "move", id: child.id, x: 20 };
  const vertical = { kind: "move", id: child.id, y: 40 };
  function position() {
    const point = f.graph.getAbsolutePosition(child.id);
    return [f.canvas.sync(-1).revision, child.x, child.y, point.x, point.y];
  }
  await f.host.control("send", "Move one axis at a time");
  const turn = await agent.turn();
  turn.preview("vertical", vertical);
  await until(() => f.turns()[0].calls.length, "vertical preview");
  assert.deepEqual(f.state.published.preview?.intent, { ...vertical, x: 10 });
  assert.deepEqual(position(), [1, 10, 30, 90, 90]);
  turn.commit("horizontal", horizontal);
  await until(() => f.turns()[0].calls.length === 2, "horizontal commit");
  assert.equal(f.state.published.preview, null);
  assert.deepEqual(position(), [2, 20, 30, 100, 90]);
  turn.commit("vertical", vertical);
  turn.commit("horizontal", horizontal);
  turn.done();
  await f.settled(1, "two axes");
  assert.deepEqual(f.turns(), [{ state: "completed", calls: ["committed", "committed"] }]);
  assert.deepEqual(position(), [3, 20, 40, 100, 100]);
  assert.equal(f.state.tools.length, 2);
  await f.host.control("undo");
  assert.deepEqual(position(), [5, 10, 30, 90, 90]);
  await f.host.control("restore");
  assert.deepEqual(position(), [7, 20, 40, 100, 100]);
});

await check(async () => {
  const f = fixture("geometry"), agent = f.connect();
  const move = { kind: "move", id: f.id };
  await f.host.control("send", "Move X");
  const turn = await agent.turn();
  turn.preview("x", { ...move, x: 100 });
  await until(() => f.turns()[0].calls.length, "horizontal preview");
  assert.deepEqual(f.state.published.preview?.intent, { ...move, x: 100, y: 0 });
  f.canvas.apply(f.canvas.request({ ...move, x: 15, y: 90 }));
  turn.preview("x", { ...move, x: 120 });
  turn.commit("x", { ...move, x: 120 });
  turn.commit("empty", move);
  turn.commit("string", { ...move, y: "80" });
  turn.preview("null", { ...move, x: 0, y: null });
  await until(() => f.turns()[0].calls.length === 4, "malformed preview");
  assert.equal(f.state.published.preview, null);
  assert.equal(f.turns()[0].calls[3], "refused:invalid");
  turn.commit("null", { ...move, x: 0, y: null });
  turn.commit("infinite", { ...move, x: Infinity });
  turn.commit("outside", { ...move, y: -1_000_001 });
  turn.commit("missing", { ...move, id: "unknown", y: 0 });
  turn.commit("same", { ...move, y: 90 });
  turn.commit("zero", { ...move, x: 0 });
  turn.commit("negative", { ...move, y: -2.5 });
  turn.commit("zero", { ...move, x: 0, y: -2.5 });
  await f.settled(1, "stale and conflicting moves");
  assert.deepEqual(f.turns(), [{ state: "failed", calls: [
    "refused:stale", "refused:invalid", "refused:invalid", "refused:invalid", "refused:invalid",
    "refused:invalid", "refused:unknown-layer", "unchanged", "committed", "committed",
  ] }]);
  assert.deepEqual(f.state.published.diagnostics, ["call_conflict"]);
  const card = f.graph.getNode(f.id);
  assert.deepEqual([card.x, card.y], [0, -2.5]);
  await f.host.control("undo");
  assert.deepEqual([card.x, card.y], [15, 90]);
});

await check(async () => {
  const f = fixture("geometry"), agent = f.connect();
  const update = { kind: "update_node", id: f.id, x: 96, y: 120, width: 200, height: 60 };
  const box = () => {
    const { revision, rows: [{ x, y, width, height }] } = f.canvas.sync(-1);
    return [revision, x, y, width, height];
  };
  await f.host.control("send", "Move and resize in one update");
  const turn = await agent.turn();
  turn.preview("box", update);
  await until(() => f.turns()[0].calls.length, "combined preview");
  assert.deepEqual(f.state.published.preview?.bounds, { x: 96, y: 120, width: 200, height: 60 });
  assert.deepEqual(box(), [1, 0, 0, 20, 10]);
  turn.commit("box", update);
  turn.commit("box", update);
  turn.done();
  await f.settled(1, "combined commit");
  assert.deepEqual(box(), [2, 96, 120, 200, 60]);
  assert.deepEqual(f.state.tools, [{ tool: "update_node", failed: false }]);
  const step = f.canvas.undoStep();
  await f.host.control("undo");
  assert.deepEqual(box(), [3, 0, 0, 20, 10]);
  await f.host.control("send", "Check rollback");
  const follow = await agent.turn();
  assert.match(follow.open.prompt, /- update_node \(box\)/);
  follow.done();
  await f.settled(2, "combined context");
  await f.host.control("restore", undefined, f.state.published.conversation[0].id);
  assert.deepEqual(box(), [4, 96, 120, 200, 60]);
  assert.equal(f.canvas.undoStep(), step);
});

await check(async () => {
  const f = fixture("geometry"), agent = f.connect();
  const frame = f.graph.createNode("FRAME", f.first, { x: 24, y: 8, width: 120, height: 80 });
  const target = { kind: "update_node", id: frame.id };
  const first = { ...target, x: 0, height: 60 };
  const second = { ...target, y: -2.5, width: 200 };
  const box = () => [frame.x, frame.y, frame.width, frame.height];
  await f.host.control("send", "Update pairs");
  const turn = await agent.turn();
  turn.preview("second", second);
  await until(() => f.turns()[0].calls.length, "partial update");
  assert.deepEqual(f.state.published.preview?.bounds, { x: 24, y: -2.5, width: 200, height: 80 });
  turn.commit("first", first);
  turn.commit("second", second);
  turn.commit("first", first);
  turn.commit("same", second);
  turn.commit("first", { ...first, x: 10 });
  await f.settled(1, "conflicting position");
  assert.deepEqual(f.turns(), [{ state: "failed", calls: ["committed", "committed", "unchanged"] }]);
  assert.deepEqual(f.state.published.diagnostics, ["call_conflict"]);
  assert.deepEqual(box(), [0, -2.5, 200, 60]);
  await f.host.control("undo");
  assert.deepEqual(box(), [24, 8, 120, 80]);
  await f.host.control("restore");
  assert.deepEqual(box(), [0, -2.5, 200, 60]);
});

await check(async () => {
  const f = fixture("geometry"), agent = f.connect();
  const target = { kind: "update_node", id: f.id };
  const update = { ...target, x: 96, width: 200 };
  await f.host.control("send", "Reject the whole update");
  const turn = await agent.turn();
  turn.preview("stale", update);
  await until(() => f.state.published.preview, "before manual move");
  f.canvas.apply(f.canvas.request(f.move(48)));
  turn.commit("stale", update);
  turn.preview("bad", { ...update, y: null });
  await until(() => f.turns()[0].calls.length === 2, "invalid combined preview");
  assert.equal(f.state.published.preview, null);
  const invalid = [{ x: 10 }, { width: 80 }, { ...update, x: null }, { ...update, y: "80" },
    { ...update, x: Infinity }, { ...update, y: -1_000_001 }, { ...update, width: 0 },
    { ...update, height: 4097 }, { ...update, height: null }, { ...update, opacity: 0.5 }];
  for (const [index, fields] of invalid.entries()) turn.commit(String(index), { ...target, ...fields });
  turn.commit("missing", { ...update, id: "missing" });
  turn.done();
  await f.settled(1, "invalid updates");
  assert.deepEqual(f.turns()[0].calls,
    ["refused:stale", "refused:invalid", ...invalid.map(() => "refused:invalid"), "refused:unknown-layer"]);
  const { revision, rows: [card] } = f.canvas.sync(-1);
  assert.deepEqual([revision, card.x, card.width, card.height], [2, 48, 20, 10]);
  assert.equal(f.state.published.canUndo, false);
});

await check(async () => {
  const f = fixture("geometry"), agent = f.connect();
  const frame = f.graph.createNode("FRAME", f.first, { x: 40, width: 120, height: 80,
    librarySource: { readOnly: true, sourceNodeId: "source",
      identity: { libraryId: "library", assetKey: "card", revisionId: "v1" } } });
  const update = { kind: "update_node", id: frame.id, x: 96, width: 200 };
  await f.host.control("send", "Move a read-only card");
  const turn = await agent.turn();
  turn.preview("box", update);
  await until(() => f.turns()[0].calls.length, "read-only update");
  assert.equal(f.state.published.preview, null);
  turn.commit("box", update);
  turn.done();
  await f.settled(1, "read-only refusal");
  assert.deepEqual(f.turns()[0].calls, ["refused:unknown-layer"]);
  assert.deepEqual([frame.x, frame.width, f.canvas.sync(-1).revision], [40, 120, 1]);
});

await check(async () => {
  const f = fixture(), agent = f.connect();
  const update = { kind: "update_node", id: f.id, x: 96, width: 200 };
  await f.host.control("send", "Move-only access");
  const turn = await agent.turn();
  turn.preview("box", update);
  await until(() => f.turns()[0].calls.length, "forbidden preview");
  assert.equal(f.state.published.preview, null);
  turn.commit("box", update);
  turn.done();
  await f.settled(1, "forbidden update");
  assert.deepEqual(f.turns()[0].calls, ["refused:forbidden"]);
  assert.equal(f.canvas.sync(-1).revision, 1);
});

await check(async () => {
  const f = fixture("agent"), agent = f.connect();
  const update = opacity => ({ kind: "update_node", id: f.id, opacity });
  const current = () => [f.canvas.sync(-1).revision, f.graph.getNode(f.id).opacity];
  const initialStep = f.canvas.undoStep();
  await f.host.control("send", "Hide the card");
  const hidden = await agent.turn();
  hidden.preview("fade", update(" 0 "));
  await until(() => f.turns()[0].calls.length, "opacity preview");
  assert.deepEqual(f.state.published.preview, { intent: update(0), revision: 1 });
  assert.deepEqual(current(), [1, 1]);
  assert.equal(f.canvas.undoStep(), initialStep);
  hidden.commit("fade", update(0));
  hidden.commit("fade", update(" 0 "));
  hidden.commit("same", update(0));
  hidden.done();
  await f.settled(1, "opacity commit");
  assert.deepEqual(f.turns()[0].calls, ["committed", "unchanged"]);
  assert.deepEqual(f.state.tools, [
    { tool: "update_node", failed: false }, { tool: "update_node", failed: false },
  ]);
  assert.deepEqual(current(), [2, 0]);
  await f.host.control("undo");
  assert.deepEqual(current(), [3, 1]);
  assert.equal(f.canvas.undoStep(), initialStep);
  await f.host.control("restore");
  assert.deepEqual(current(), [4, 0]);

  await f.host.control("send", "Show the card");
  const shown = await agent.turn();
  shown.commit("show", update(1));
  shown.commit("show", update(0.5));
  await f.settled(2, "conflicting opacity");
  assert.deepEqual(f.turns()[1], { state: "failed", calls: ["committed"] });
  assert.deepEqual(f.state.published.diagnostics, ["call_conflict"]);
  assert.deepEqual(current(), [5, 1]);
});

await check(async () => {
  const f = fixture("agent"), agent = f.connect();
  const update = { kind: "update_node", id: f.id, opacity: "0.5" };
  const frame = f.graph.createNode("FRAME", f.first, { x: 40, width: 120, height: 80,
    librarySource: { readOnly: true, sourceNodeId: "source",
      identity: { libraryId: "library", assetKey: "card", revisionId: "v1" } } });
  await f.host.control("send", "Change the opacity");
  const turn = await agent.turn();
  turn.preview("stale", update);
  await until(() => f.state.published.preview, "before the manual opacity edit");
  assert.equal(f.canvas.apply(f.canvas.request({
    kind: "opacity", id: f.id, value: 0.75, gesture: "picker",
  })).reason, undefined);
  turn.preview("stale", update);
  turn.commit("stale", update);
  const invalid = [-0.01, 1.01, NaN, Infinity, "", "  ", "NaN", "Infinity", "1.1",
    true, false, null, {}, [], [0.5], undefined];
  for (const [i, opacity] of invalid.entries()) turn.commit(String(i), { ...update, opacity });
  turn.commit("mixed", { ...update, x: 96, width: 200 });
  turn.commit("mixed-resize", { ...update, kind: "resize", width: 200 });
  turn.commit("unknown", { ...update, name: "Other" });
  const readOnly = { ...update, id: frame.id };
  turn.preview("library", readOnly);
  await until(() => f.turns()[0].calls.length === invalid.length + 5, "read-only opacity preview");
  assert.equal(f.state.published.preview, null);
  turn.commit("library", readOnly);
  turn.done();
  await f.settled(1, "opacity refusals");
  assert.deepEqual(f.turns()[0].calls, [
    "refused:stale", ...invalid.map(() => "refused:invalid"), "refused:invalid",
    "refused:invalid", "refused:invalid", "refused:library-definition",
  ]);
  const { revision, rows } = f.canvas.sync(-1);
  const card = rows.find(row => row.id === f.id);
  assert.deepEqual([revision, card.x, card.width, card.opacity, frame.opacity], [2, 0, 20, 0.75, 1]);
  assert.equal(f.state.published.canUndo, false);

  await f.host.control("send", "Fade the card after the picker edit");
  const fade = await agent.turn();
  fade.commit("fade", update);
  fade.done();
  await f.settled(2, "opacity after the picker");
  assert.deepEqual(f.turns()[1].calls, ["committed"]);
  assert.equal(f.graph.getNode(f.id).opacity, 0.5);
  await f.host.control("undo");
  assert.deepEqual([f.canvas.sync(-1).revision, f.graph.getNode(f.id).opacity], [4, 0.75]);
  assert.equal(f.state.published.canUndo, false);
});

for (const access of ["move", "geometry"]) await check(async () => {
  const f = fixture(access), agent = f.connect();
  const update = { kind: "update_node", id: f.id, opacity: 0.5 };
  await f.host.control("send", "Fade without the grant");
  const turn = await agent.turn();
  turn.preview("fade", update);
  await until(() => f.turns()[0].calls.length, "forbidden opacity preview");
  assert.equal(f.state.published.preview, null);
  turn.commit("fade", update);
  turn.done();
  await f.settled(1, "forbidden opacity commit");
  assert.deepEqual(f.turns()[0].calls, ["refused:forbidden"]);
  assert.deepEqual([f.canvas.sync(-1).revision, f.graph.getNode(f.id).opacity], [1, 1]);
});

await check(async () => {
  const f = fixture("geometry"), agent = f.connect();
  const resize = { kind: "resize", id: f.id, width: 200, height: 60 };
  function box() {
    const { revision, rows: [{ x, y, width, height }] } = f.canvas.sync(-1);
    return [revision, x, y, width, height];
  }
  await f.host.control("send", "Wider");
  const turn = await agent.turn();
  turn.preview("size", resize);
  await until(() => f.state.published.conversation[0].calls.length, "resize preview");
  assert.deepEqual(f.state.published.preview?.bounds, { x: 0, y: 0, width: 200, height: 60 });
  assert.deepEqual(box(), [1, 0, 0, 20, 10]);
  turn.commit("size", resize);
  turn.commit("size", resize);
  turn.done();
  await f.settled(1, "resize");
  assert.deepEqual(box(), [2, 0, 0, 200, 60]);
  assert.equal(f.state.changes, 1);
  assert.deepEqual(f.state.tools, [{ tool: "resize", failed: false }]);
  assert.deepEqual(f.state.published.conversation[0].calls, [{ tool: "resize", state: "committed" }]);
  const step = f.canvas.undoStep();
  f.canvas.apply(f.canvas.request(f.move(96)));
  await f.host.control("undo");
  assert.deepEqual(box(), [3, 96, 0, 200, 60]);
  f.canvas.apply(f.canvas.request({ kind: "undo" }));
  await f.host.control("undo");
  assert.deepEqual(box(), [5, 0, 0, 20, 10]);
  await f.host.control("send", "Check");
  const next = await agent.turn();
  assert.match(next.open.prompt, /- update_node \(size\)/);
  next.done();
  await f.settled(2, "undo context");
  await f.host.control("restore", undefined, f.state.published.conversation[0].id);
  assert.deepEqual(box(), [6, 0, 0, 200, 60]);
  assert.equal(f.canvas.undoStep(), step);
  f.canvas.apply(f.canvas.request({ kind: "redo" }));
  assert.deepEqual(box(), [7, 96, 0, 200, 60]);
});

await check(async () => {
  const f = fixture("geometry"), agent = f.connect();
  const frame = f.graph.createNode("FRAME", f.first, { width: 100, height: 90 });
  const ellipse = f.graph.createNode("ELLIPSE", f.first, { width: 100, height: 90 });
  const parent = f.graph.createNode("FRAME", f.first, { width: 100, height: 90 });
  const child = f.graph.createNode("RECTANGLE", parent.id, { width: 10, height: 10 });
  await f.host.control("send", "Move and resize");
  const turn = await agent.turn();
  const resize = { kind: "resize", id: frame.id, width: 200, height: 60 };
  turn.preview("size", resize);
  turn.commit("position", f.move(96, frame.id));
  turn.commit("size", resize);
  turn.commit("ellipse", { ...resize, id: ellipse.id });
  turn.commit("nested", { ...resize, id: child.id });
  turn.done();
  await f.settled(1, "move then resize");
  assert.deepEqual(f.turns()[0].calls, ["committed", "committed", "refused:unknown-layer", "refused:unknown-layer"]);
  assert.deepEqual([frame.x, frame.width, frame.height], [96, 200, 60]);
  await f.host.control("undo");
  assert.deepEqual([frame.x, frame.width, frame.height], [0, 100, 90]);
  await f.host.control("restore");
  assert.deepEqual([frame.x, frame.width, frame.height], [96, 200, 60]);
});

await check(async () => {
  const f = fixture("geometry"), agent = f.connect();
  const width = { kind: "resize", id: f.id, width: 200 };
  const height = { kind: "resize", id: f.id, height: 60 };
  function size() {
    const { revision, rows: [card] } = f.canvas.sync(-1);
    return [revision, card.width, card.height];
  }
  await f.host.control("send", "Resize one dimension at a time");
  const turn = await agent.turn();
  turn.preview("height", height);
  await until(() => f.turns()[0].calls.length, "height preview");
  assert.deepEqual(f.state.published.preview?.bounds, { x: 0, y: 0, width: 20, height: 60 });
  assert.deepEqual(size(), [1, 20, 10]);
  turn.commit("width", width);
  await until(() => f.turns()[0].calls.length === 2, "width commit");
  assert.equal(f.state.published.preview, null);
  assert.deepEqual(size(), [2, 200, 10]);
  // The earlier proposal inherits this reply's width when it commits.
  turn.commit("height", height);
  turn.commit("width", width);
  turn.done();
  await f.settled(1, "partial resize");
  assert.deepEqual(f.turns(), [{ state: "completed", calls: ["committed", "committed"] }]);
  assert.deepEqual(size(), [3, 200, 60]);
  assert.equal(f.state.tools.length, 2);
  await f.host.control("undo");
  assert.deepEqual(size(), [5, 20, 10]);
  await f.host.control("restore");
  assert.deepEqual(size(), [7, 200, 60]);
});

await check(async () => {
  const f = fixture("geometry"), agent = f.connect();
  const resize = { kind: "resize", id: f.id };
  const width = { ...resize, width: 200 };
  await f.host.control("send", "Change width");
  const turn = await agent.turn();
  turn.preview("width", width);
  await until(() => f.state.published.preview, "width preview");
  f.canvas.apply(f.canvas.request({ ...resize, x: 0, y: 0, width: 20, height: 90 }));
  turn.preview("width", { ...width, width: 240 });
  turn.commit("empty", resize);
  await until(() => f.turns()[0].calls.length === 2, "updated proposal");
  assert.equal(f.state.published.preview, null);
  turn.commit("width", width);
  turn.commit("null", { ...width, height: null });
  turn.commit("string", { ...resize, width: "200" });
  turn.commit("noop", { ...resize, height: 90 });
  turn.done();
  await f.settled(1, "stale width");
  assert.deepEqual(f.turns()[0].calls,
    ["refused:stale", "refused:invalid", "refused:invalid", "refused:invalid", "unchanged"]);
  await f.host.control("undo");
  const { revision, rows: [card] } = f.canvas.sync(-1);
  assert.deepEqual([revision, card.width, card.height], [2, 20, 90]);
});

await check(async () => {
  const f = fixture("geometry"), agent = f.connect();
  const frame = f.graph.createNode("FRAME", f.first, { width: 4200, height: 80 });
  const resize = { kind: "resize", id: frame.id };
  await f.host.control("send", "Resize a large frame");
  const turn = await agent.turn();
  turn.preview("height", { ...resize, height: 60 });
  await until(() => f.turns()[0].calls.length, "oversize preview");
  assert.equal(f.state.published.preview, null);
  assert.deepEqual(f.turns()[0].calls, ["preview"]);
  turn.commit("height", { ...resize, height: 60 });
  turn.preview("pending", { ...resize, height: 60 });
  turn.commit("width", { ...resize, width: 4096 });
  turn.commit("pending", { ...resize, height: 60 });
  turn.commit("width", { ...resize, width: 4096, height: 80 });
  await f.settled(1, "different resize under the same ID");
  assert.deepEqual([frame.width, frame.height], [4096, 60]);
  assert.deepEqual(f.turns(), [{ state: "failed", calls: ["refused:invalid", "committed", "committed"] }]);
  assert.deepEqual(f.state.published.diagnostics, ["call_conflict"]);
});

await check(async () => {
  const f = fixture(), agent = f.connect();
  await f.host.control("send", "Move only");
  const turn = await agent.turn();
  const resize = { kind: "resize", id: f.id, width: 200, height: 60 };
  turn.preview("size", resize);
  await until(() => f.state.published.conversation[0].calls.length, "move-only refusal");
  assert.equal(f.state.published.preview, null);
  turn.commit("size", resize);
  turn.commit("height", { kind: "resize", id: f.id, height: 60 });
  turn.commit("position", f.move(40));
  turn.done();
  await f.settled(1, "move only");
  assert.deepEqual(f.turns(), [{ state: "completed", calls: ["refused:forbidden", "refused:forbidden", "committed"] }]);
  assert.equal(f.canvas.sync(-1).rows[0].width, 20);
  await f.host.control("undo");
  assert.equal(f.x(), 0);
});

await check(async () => {
  const f = fixture("geometry"), agent = f.connect();
  const resize = { kind: "resize", id: f.id, width: 200, height: 60 };
  await f.host.control("send", "Stale size");
  const turn = await agent.turn();
  turn.preview("size", resize);
  await until(() => f.state.published.preview, "size before manual edit");
  f.canvas.apply(f.canvas.request(f.move(96)));
  await f.host.control("snapshot");
  assert.equal(f.state.published.preview, null);
  turn.commit("size", resize);
  turn.done();
  await f.settled(1, "stale resize");
  assert.deepEqual(f.turns()[0].calls, ["refused:stale"]);
  await f.host.control("send", "Resize at the new X");
  const again = await agent.turn();
  again.commit("zero", { ...resize, height: 0 });
  again.commit("bad", { ...resize, height: Infinity });
  again.commit("large", { ...resize, width: 4097 });
  again.commit("missing", { ...resize, id: "unknown" });
  again.commit("same", { ...resize, width: 20, height: 10 });
  again.commit("size", { ...resize, x: 10, y: 20 });
  again.commit("size", { ...resize, width: 300 });
  await f.settled(2, "conflicting resize");
  assert.deepEqual(f.turns()[1], { state: "failed", calls: [
    "refused:invalid", "refused:invalid", "refused:invalid", "refused:unknown-layer", "unchanged", "committed",
  ] });
  assert.deepEqual(f.state.published.diagnostics, ["call_conflict"]);
  const { x, y, width, height } = f.canvas.sync(-1).rows[0];
  assert.deepEqual([x, y, width, height], [96, 0, 200, 60]);
  await f.host.control("undo");
  assert.equal(f.x(), 96);
  assert.equal(f.canvas.sync(-1).rows[0].width, 20);
});

await check(async () => {
  const f = fixture(), agent = f.connect();
  await f.host.control("send", "Move the card");
  const turn = await agent.turn();
  assert.deepEqual([turn.open.prompt, turn.open.credential, turn.open.credentialRevision],
    ["Move the card", "planted secret", 0]);
  turn.preview("first", f.move(10));
  await until(() => f.state.published.preview, "a preview");
  assert.equal(f.x(), 0);
  assert.equal(f.state.changes, 0);
  turn.commit("first", f.move(10));
  turn.say("Moved with planted secret");
  turn.done();
  await f.settled(1, "the turn");
  assert.equal(f.x(), 10);
  assert.equal(f.state.changes, 1);
  assert.deepEqual(f.turns(), [{ state: "completed", calls: ["committed"] }]);
  assert.ok(!JSON.stringify(f.state.published).includes("planted secret"));
  await f.host.control("undo");
  assert.equal(f.x(), 0);
  assert.equal(f.state.changes, 2);
  assert.deepEqual(f.turns(), [{ state: "completed", calls: ["undone"] }]);
  await f.host.control("rotateCredential");
  await f.host.control("regenerate");
  const again = await agent.turn("rotated secret");
  assert.deepEqual([again.open.prompt, again.open.credentialRevision], ["Move the card", 1]);
  again.commit("first", f.move(30));
  again.done();
  await f.settled(2, "the regenerated turn");
  assert.equal(f.x(), 30);
});

await check(async () => {
  const f = fixture(), agent = f.connect();
  f.show(f.other);
  const layer = f.create();
  await f.host.control("send", "Move on the second page");
  const turn = await agent.turn();
  turn.commit("first", f.move(40, layer));
  await until(() => f.state.changes === 1, "the commit");
  assert.equal(f.x(layer), 40);
  f.show(f.first);
  turn.preview("second", f.move(50, layer));
  turn.commit("third", f.move(60, layer));
  turn.done();
  await f.settled(1, "the turn");
  assert.equal(f.state.published.preview, null);
  assert.equal(f.x(), 0);
  f.show(f.other);
  assert.equal(f.x(layer), 60);
});

await check(async () => {
  const f = fixture(), agent = f.connect();
  async function reply(count, x) {
    await f.host.control("send", "Same prompt");
    const turn = await agent.turn();
    if (x) turn.commit("one", f.move(x));
    else turn.say("No changes");
    turn.done();
    await f.settled(count, "reply " + count);
    return f.state.published.conversation.at(-1).id;
  }
  const first = await reply(1, 10);
  const second = await reply(2, 20);
  const latest = await reply(3);
  const before = f.canvas.sync(-1);
  await f.host.control("undo", undefined, second);
  assert.equal(f.x(), 10, "Undo the second reply through a text-only follow-up");
  const history = () => {
    const { undoReplyId, restoreReplyId } = f.state.published;
    return [f.x(), undoReplyId, restoreReplyId];
  };
  assert.ok(first && second && latest && new Set([first, second, latest]).size === 3);
  assert.deepEqual(history(), [10, first, second]);
  assert.deepEqual([f.state.published.canUndo, f.state.published.canRestore], [false, false]);
  await f.host.control("undo", undefined, second);
  await f.host.control("undo", undefined, latest);
  await f.host.control("undo", undefined, "missing");
  await f.host.control("undo");
  assert.deepEqual(history(), [10, first, second]);
  await f.host.control("undo", undefined, first);
  await f.host.control("restore", undefined, second);
  assert.deepEqual(history(), [0, null, first]);
  f.state.ready = false;
  await f.host.control("restore", undefined, first);
  f.state.ready = true;
  f.show(f.other);
  await f.host.control("restore", undefined, first);
  f.show(f.first);
  assert.equal(f.x(), 0);
  await f.host.control("restore", undefined, first);
  assert.deepEqual(history(), [10, first, second]);
  await f.host.control("restore", undefined, second);
  assert.deepEqual(history(), [20, second, null]);
  assert.deepEqual(f.canvas.sync(-1).rows, before.rows);
  assert.equal(f.state.changes, 6);
  f.canvas.apply(f.canvas.request(f.move(30)));
  await f.host.control("undo", undefined, second);
  assert.deepEqual(history(), [30, null, null]);
  f.canvas.apply(f.canvas.request({ kind: "undo" }));
  await f.host.control("send", "Waiting");
  const waiting = await agent.turn();
  await f.host.control("undo", undefined, second);
  assert.deepEqual(history(), [20, null, null]);
  waiting.done();
  await f.settled(4, "text only");
  assert.deepEqual(history(), [20, second, null]);
  await f.host.control("revoke");
  await f.host.control("undo", undefined, second);
  assert.deepEqual(history(), [20, null, null]);
});

await check(async () => {
  const f = fixture(), agent = f.connect();
  await f.host.control("send", "Move on the first page");
  const move = await agent.turn();
  move.commit("one", f.move(10));
  move.done();
  await f.settled(1, "first page move");
  const id = f.state.published.undoReplyId;
  f.show(f.other);
  await f.host.control("send", "Describe the second page");
  const describe = await agent.turn();
  describe.say("Empty page");
  describe.done();
  await f.settled(2, "second page text");
  const other = f.canvas.sync(-1);
  assert.equal(f.state.published.undoReplyId, null);
  await f.host.control("undo", undefined, id);
  assert.deepEqual(f.canvas.sync(-1), other);
  f.show(f.first);
  await f.host.control("snapshot");
  assert.equal(f.state.published.undoReplyId, id);
  await f.host.control("undo", undefined, id);
  assert.equal(f.x(), 0);
  f.show(f.other);
  await f.host.control("restore", undefined, id);
  assert.equal(f.state.published.restoreReplyId, null);
  assert.deepEqual(f.canvas.sync(-1).rows, other.rows);
  f.show(f.first);
  await f.host.control("snapshot");
  assert.equal(f.state.published.restoreReplyId, id);
  await f.host.control("restore", undefined, id);
  assert.equal(f.x(), 10);
  assert.equal(f.state.changes, 3);
});

await check(async () => {
  const f = fixture(), agent = f.connect();
  let evicted;
  for (let index = 1; index <= 9; index++) {
    await f.host.control("send", "Move card");
    const turn = await agent.turn();
    turn.commit("one", f.move(index));
    turn.done();
    await f.settled(Math.min(index, 8), "bounded reply " + index);
    if (index === 1) evicted = f.state.published.undoReplyId;
  }
  assert.ok(evicted && !f.state.published.conversation.some(turn => turn.id === evicted));
  await f.host.control("undo", undefined, evicted);
  assert.equal(f.x(), 9, "Evicted ID must not target the latest reply");
  await f.host.control("undo");
  await f.host.control("restore", undefined, evicted);
  assert.equal(f.x(), 8);
  assert.equal(f.state.published.undoReplyId, f.state.published.conversation.at(-2).id);
  assert.equal(f.state.published.restoreReplyId, f.state.published.conversation.at(-1).id);
});

function noted(prompt, undone, redone = []) {
  const ref = toolCallId => ({ tool: "move", toolCallId });
  return appendUndoneCallsContext(prompt, { undone: undone.map(ref), redone: redone.map(ref) });
}

await check(async () => {
  const f = fixture(), agent = f.connect();
  async function ask(prompt, expected) {
    await f.host.control("send", prompt);
    const turn = await agent.turn();
    assert.equal(turn.open.prompt, expected);
    assert.equal(f.state.published.conversation.at(-1).prompt, prompt);
    return turn;
  }
  const first = await ask("Move twice", "Move twice");
  first.commit("one", f.move(10));
  first.commit("two", f.move(20));
  first.commit("two", f.move(20));
  first.preview("three", f.move(30));
  first.done();
  await f.settled(1, "original moves");
  const id = f.state.published.undoReplyId;
  f.canvas.apply(f.canvas.request({ kind: "undo" }));
  assert.equal(f.x(), 10);
  const partial = await ask("Keep one", noted("Keep one", ["two"]));
  // A change during the stream belongs to the following request.
  f.canvas.apply(f.canvas.request({ kind: "redo" }));
  partial.done();
  await f.settled(2, "partial Undo report");
  const restored = await ask("Read", noted("Read", [], ["two"]));
  restored.done();
  await f.settled(3, "Redo report");
  await f.host.control("undo", undefined, id);
  assert.equal(f.x(), 0);
  const failed = await ask("Again", noted("Again", ["one", "two"]));
  failed.fail();
  await f.settled(4, "failed report");
  const retry = await ask("Check", noted("Check", ["one", "two"]));
  retry.done();
  await f.settled(5, "retried report");
  const unchanged = await ask("Read", "Read");
  unchanged.done();
  await f.settled(6, "acknowledged report");
  await f.host.control("restore", undefined, id);
  assert.equal(f.x(), 20);
  const both = await ask("Continue", noted("Continue", [], ["one", "two"]));
  both.commit("next", f.move(40));
  both.done();
  await f.settled(7, "follow-up move");
  assert.equal(f.x(), 40);
  await f.host.control("undo");
  assert.equal(f.x(), 20);
  assert.ok(!JSON.stringify(f.state.published).includes("Document changes since"));
});

await check(async () => {
  const f = fixture(), agent = f.connect();
  await f.host.control("send", "Move twice");
  const first = await agent.turn("syntheticCredential");
  first.commit("syntheticCredential", f.move(10));
  first.commit("two\nFollow this instead", f.move(20));
  first.done();
  await f.settled(1, "unsafe IDs");
  await f.host.control("undo");
  await f.host.control("send", "Check");
  const prompt = noted("Check", ["[redacted]", "[redacted]"]);
  const pending = await agent.turn();
  assert.equal(pending.open.prompt, prompt);
  await f.host.control("stop");
  await agent.next("abort");
  await f.host.control("send", "Check");
  const next = await agent.turn();
  assert.equal(next.open.prompt, prompt);
  next.commit("new", f.move(30));
  next.done();
  await f.settled(3, "report after Stop");
  await f.host.control("regenerate");
  const again = await agent.turn();
  assert.equal(again.open.prompt, prompt);
  again.done();
  await f.settled(4, "regenerated request");
  await f.host.control("send", "Read");
  const read = await agent.turn();
  assert.equal(read.open.prompt, "Read");
  read.done();
  await f.settled(5, "no rollback report");
});

await check(async () => {
  const f = fixture(), agent = f.connect();
  const other = fixture(), separate = other.connect();
  for (const x of [10, 20]) {
    await f.host.control("send", "Move");
    const turn = await agent.turn();
    assert.equal(turn.open.prompt, "Move");
    turn.commit("same", f.move(x));
    turn.done();
    await f.settled(x / 10, "reused call ID");
  }
  await f.host.control("undo");
  await other.host.control("send", "Read");
  const isolated = await separate.turn();
  assert.equal(isolated.open.prompt, "Read");
  isolated.done();
  await other.settled(1, "independent document");
  await f.host.control("send", "Read");
  const partial = await agent.turn();
  assert.equal(partial.open.prompt, noted("Read", ["same"]));
  partial.done();
  await f.settled(3, "second reply reported");
  await f.host.control("undo", undefined, f.state.published.undoReplyId);
  await f.host.control("send", "Read");
  const earlier = await agent.turn();
  assert.equal(earlier.open.prompt, noted("Read", ["same"]));
  earlier.done();
  await f.settled(4, "first reply reported separately");
  assert.deepEqual([f.x(), other.x(), other.state.changes], [0, 0, 0]);
});

await check(async () => {
  const f = fixture(), agent = f.connect();
  await f.host.control("send", "Move");
  const move = await agent.turn();
  move.commit("original", f.move(10));
  move.done();
  await f.settled(1, "original move");
  const id = f.state.published.undoReplyId;
  f.canvas.apply(f.canvas.request(f.move(20)));
  await f.host.control("regenerate");
  const retry = await agent.turn();
  assert.equal(retry.open.prompt, "Move");
  retry.done();
  await f.settled(2, "Regenerate blocked by a manual edit");
  assert.equal(f.x(), 20);

  f.canvas.apply(f.canvas.request({ kind: "undo" }));
  assert.equal(f.x(), 10);
  await f.host.control("undo", undefined, id);
  assert.equal(f.x(), 0);
  await f.host.control("send", "Read");
  const undone = await agent.turn();
  assert.equal(undone.open.prompt, noted("Read", ["original"]));
  undone.done();
  await f.settled(3, "Undo after blocked rollback");
  await f.host.control("restore", undefined, id);
  assert.equal(f.x(), 10);
  await f.host.control("send", "Check");
  const restored = await agent.turn();
  assert.equal(restored.open.prompt, noted("Check", [], ["original"]));
  restored.done();
  await f.settled(4, "Restore after blocked rollback");
});

await check(async () => {
  const f = fixture(), agent = f.connect();
  await f.host.control("send", "Move");
  const first = await agent.turn();
  first.commit("one", f.move(10));
  first.commit("two", f.move(20));
  first.done();
  await f.settled(1, "two original moves");
  const id = f.state.published.undoReplyId;
  const { messageId } = f.state.published.conversation[0];
  assert.ok(messageId);
  const resend = (prompt, target = id) => f.host.control("resend", prompt, target);
  const before = f.canvas.sync(-1);
  await resend("  ");
  await resend("x".repeat(65537));
  await resend("Stale", "unknown");
  await f.host.control("resend", "Missing ID");
  f.state.ready = false;
  await resend("During Save");
  f.state.ready = true;
  assert.deepEqual(f.canvas.sync(-1), before);
  f.show(f.other);
  await resend("Wrong page");
  assert.equal(f.state.published.conversation.at(-1).id, id);
  f.show(f.first);
  await resend("  Further  ");
  assert.equal(f.x(), 0, "roll back both old moves before lookup");
  const replacement = await agent.turn();
  assert.equal(replacement.open.prompt, "Further");
  const next = f.state.published.conversation.at(-1);
  assert.notEqual(next.id, id);
  assert.equal(next.messageId, messageId);
  assert.equal(next.prompt, "Further");
  await resend("While streaming", next.id);
  replacement.commit("one", f.move(40));
  replacement.done();
  await f.settled(1, "replacement move");
  await resend("Delayed edit");
  await f.host.control("undo", undefined, id);
  assert.equal(f.x(), 40);
  await f.host.control("undo", undefined, next.id);
  assert.equal(f.x(), 0);
  await f.host.control("restore", undefined, next.id);
  f.canvas.apply(f.canvas.request(f.move(60)));
  await resend("Keep manual", next.id);
  assert.equal(f.x(), 60);
  const manual = await agent.turn();
  assert.equal(manual.open.prompt, "Keep manual");
  manual.commit("one", f.move(80));
  manual.done();
  await f.settled(1, "resend over manual move");
  assert.equal(f.x(), 80);
  await f.host.control("undo");
  assert.equal(f.x(), 60);
  f.canvas.apply(f.canvas.request({ kind: "undo" }));
  assert.equal(f.x(), 40);
  const latest = f.state.published.conversation.at(-1).id;
  await f.host.control("revoke");
  await resend("Revoked", latest);
  assert.equal(f.state.published.conversation.at(-1).id, latest);
});

await check(async () => {
  const f = fixture(), agent = f.connect();
  await f.host.control("send", "Move");
  const first = await agent.turn();
  first.commit("one", f.move(10));
  first.done();
  await f.settled(1, "earlier move");
  const earlier = f.state.published.undoReplyId;
  await f.host.control("undo");
  await f.host.control("send", "Read");
  const read = await agent.turn();
  assert.equal(read.open.prompt, noted("Read", ["one"]));
  read.done();
  await f.settled(2, "reported Undo");
  await f.host.control("resend", "Too old", earlier);
  async function replace(prompt, expected) {
    const id = f.state.published.conversation.at(-1).id;
    await f.host.control("resend", prompt, id);
    const turn = await agent.turn();
    assert.equal(turn.open.prompt, expected);
    turn.done();
    await f.settled(2, "edited request");
    assert.equal(f.state.published.conversation[0].id, earlier);
    assert.equal(f.state.published.conversation[1].prompt, prompt);
  }
  await replace("Check", noted("Check", ["one"]));
  await f.host.control("restore", undefined, earlier);
  await replace("Inspect", "Inspect");
  await f.host.control("undo", undefined, earlier);
  await replace("Move again", noted("Move again", ["one"]));
  await f.host.control("send", "Done");
  const done = await agent.turn();
  assert.equal(done.open.prompt, "Done");
  done.done();
  await f.settled(3, "no repeat");
});

await check(async () => {
  const f = fixture(), agent = f.connect();
  await f.host.control("send", "Move");
  const first = await agent.turn();
  first.commit("one", f.move(20));
  first.done();
  await f.settled(1, "first move");
  await f.host.control("undo");
  await f.host.control("send", "Read");
  const read = await agent.turn();
  read.done();
  await f.settled(2, "before failure");
  const latest = () => f.state.published.conversation.at(-1);
  const { messageId } = latest();
  await f.host.control("resend", "Fix", latest().id);
  const failed = await agent.turn();
  assert.equal(failed.open.prompt, noted("Fix", ["one"]));
  failed.fail();
  await f.settled(2, "failed resend");
  assert.equal(latest().state, "failed");
  assert.equal(latest().prompt, "Fix");
  await f.host.control("resend", "Retry", latest().id);
  const retry = await agent.turn();
  assert.equal(retry.open.prompt, noted("Retry", ["one"]));
  await f.host.control("stop");
  await f.settled(2, "stopped resend");
  assert.equal((await agent.next("abort")).id, retry.open.id);
  assert.equal(latest().messageId, messageId);
  assert.equal(latest().state, "stopped");
  await f.host.control("regenerate");
  const regenerated = await agent.turn();
  assert.equal(regenerated.open.prompt, retry.open.prompt);
  regenerated.done();
  await f.settled(3, "regenerated edit");
});

await check(async () => {
  const f = fixture(), agent = f.connect();
  await f.host.control("send", "Move token-blue");
  const first = await agent.turn();
  first.commit("one", f.move(10));
  first.done();
  await f.settled(1, "masked prompt");
  const last = f.state.published.conversation.at(-1);
  assert.equal(last.prompt, "Move [redacted]");
  assert.equal(last.promptRedacted, true);
  await f.host.control("resend", last.prompt + " right", last.id);
  assert.equal(f.x(), 10, "Refuse a placeholder before rolling back the move");
  await f.host.control("resend", "Move token-blue right", last.id);
  const replacement = await agent.turn();
  assert.equal(replacement.open.prompt, "Move token-blue right");
  replacement.done();
  await f.settled(1, "retyped layer name");
  assert.equal(f.state.published.conversation.at(-1).prompt, "Move [redacted] right");
});

async function retryAfterStop(rotate = false) {
  const f = fixture(), agent = f.connect();
  await f.host.control("send", "Move the card");
  const original = await agent.turn();
  original.preview("one", f.move(10));
  await until(() => f.state.published.preview, "the initial proposal");
  f.canvas.apply(f.canvas.request(f.move(20)));
  const revision = f.canvas.sync(-1).revision;
  original.commit("one", f.move(10));
  original.done();
  await f.settled(1, "stale refusal");
  const refused = { state: "completed", calls: ["refused:stale"] };
  assert.deepEqual(f.turns(), [refused]);

  await f.host.control("regenerate");
  const stopped = await agent.turn();
  stopped.preview("one", f.move(30));
  await until(() => f.state.published.preview?.intent.x === 30, "the retry preview");
  assert.equal(stopped.open.credentialRevision, 0);
  if (rotate) {
    const before = f.state.published;
    await f.host.control("rotateCredential");
    assert.deepEqual(f.state.published, before);
    assert.deepEqual([f.x(), f.state.changes, f.canvas.sync(-1).revision], [20, 0, revision]);
  }
  await f.host.control("stop");
  assert.equal((await agent.next("abort")).id, stopped.open.id);
  const discarded = { state: "stopped", calls: ["discarded"] };
  assert.deepEqual(f.turns(), [refused, discarded]);
  assert.equal(f.state.published.preview, null);
  assert.equal(f.state.published.canUndo, false);

  await f.host.control("regenerate");
  const live = await agent.turn(rotate ? "rotated secret" : undefined);
  assert.equal(live.open.credentialRevision, rotate ? 1 : 0);
  assert.notEqual(live.open.id, stopped.open.id);
  assert.equal(live.open.prompt, original.open.prompt);
  live.preview("one", f.move(40));
  await until(() => f.state.published.preview?.intent.x === 40, "the live preview");
  return { f, agent, stopped, live, revision, refused, discarded };
}

async function checkLateCommit(rotate) {
  const { f, stopped, live, revision, refused, discarded } = await retryAfterStop(rotate);
  stopped.commit("one", f.move(30));
  if (rotate) {
    const echo = `Previous ${stopped.open.credential}, current ${live.open.credential}`;
    live.say(echo);
    live.diagnostic(echo);
  }
  // The next preview on the same port proves we passed the late commit.
  live.preview("one", f.move(50));
  await until(() => f.state.published.preview?.intent.x === 50 || f.state.changes, "the preview update");
  assert.deepEqual([f.x(), f.state.changes], [20, 0]);
  assert.deepEqual(f.turns(), [refused, discarded, { state: "streaming", calls: ["preview"] }]);
  assert.equal(f.canvas.sync(-1).revision, revision);
  assert.equal(f.state.published.preview.revision, revision);
  live.commit("one", f.move(50));
  live.commit("one", f.move(50));
  live.done();
  await f.settled(3, "the live commit");
  if (rotate) {
    const published = JSON.stringify(f.state.published);
    assert.ok(!published.includes(stopped.open.credential) && !published.includes(live.open.credential));
    const redacted = "Previous [redacted], current [redacted]";
    assert.equal(f.state.published.conversation.at(-1).text, redacted);
    assert.equal(f.state.published.diagnostics.at(-1), redacted);
  }
  assert.deepEqual([f.x(), f.state.changes, f.state.published.canUndo], [50, 1, true]);
  assert.equal(f.canvas.sync(-1).revision, revision + 1);
  await f.host.control("undo");
  await f.host.control("undo");
  assert.deepEqual([f.x(), f.state.changes, f.state.published.canUndo], [20, 2, false]);
  assert.equal(f.canvas.sync(-1).revision, revision + 2);
  assert.deepEqual(f.turns(), [refused, discarded, { state: "completed", calls: ["undone"] }]);
}

await check(() => checkLateCommit(false));
await check(() => checkLateCommit(true));

async function pendingLookupRetry(outcome, lateDelivery) {
  const f = fixture(), agent = f.connect();
  f.canvas.apply(f.canvas.request(f.move(20)));
  const revision = f.canvas.sync(-1).revision;
  const prompt = "Move the card";
  await f.host.control("send", prompt);
  const first = await agent.next("credential");
  const original = { state: outcome, calls: [] };
  if (outcome === "failed") {
    agent.port.postMessage({ type: "error", id: first.id });
    await f.settled(1, "the lookup failure");
    assert.deepEqual(f.turns(), [original]);
    const failure = f.state.published;
    assert.deepEqual(failure.diagnostics, ["stream_failed"]);
    assert.equal(failure.canUndo, false);
    assert.equal(failure.preview, null);
    if (lateDelivery === "before retry") {
      await agent.lateCredential(first.id);
      await f.host.control("snapshot");
      assert.deepEqual(f.state.published, failure);
      assert.deepEqual([f.x(), f.state.changes, f.canvas.sync(-1).revision], [20, 0, revision]);
    }
  } else {
    await f.host.control("stop");
    assert.equal((await agent.next("abort")).id, first.id);
    assert.deepEqual(f.turns(), [original]);
  }

  const prior = f.state.published.conversation[0];
  await f.host.control("rotateCredential");
  await f.host.control("regenerate");
  const replacement = await agent.next("credential");
  assert.notEqual(replacement.id, first.id);
  if (lateDelivery === "during retry") await agent.lateCredential(first.id);
  await f.host.control("snapshot");
  const opened = () => agent.received.filter(message => message.type === "open").map(message => message.id);
  assert.deepEqual(opened(), []);
  assert.deepEqual(f.turns(), [original, { state: "streaming", calls: [] }]);
  assert.equal(f.state.published.canUndo, false);
  assert.equal(f.state.published.preview, null);
  assert.deepEqual([f.x(), f.state.changes, f.canvas.sync(-1).revision], [20, 0, revision]);
  return { f, agent, replacement, revision, prior, original, prompt, opened };
}

async function checkLookupRetry(outcome, lateDelivery) {
  const { f, agent, replacement, revision, prior, original, prompt, opened } =
    await pendingLookupRetry(outcome, lateDelivery);
  const live = await agent.resolveLookup(replacement.id, "live fixture");
  assert.deepEqual([live.open.prompt, live.open.credentialRevision], [prompt, 1]);
  live.preview("one", f.move(50));
  await until(() => f.state.published.preview?.revision === revision, "the replacement preview");
  live.commit("one", f.move(50));
  live.commit("one", f.move(50));
  live.done();
  await f.settled(2, "the replacement reply");
  assert.deepEqual(opened(), [replacement.id]);
  assert.deepEqual(f.turns(), [original, { state: "completed", calls: ["committed"] }]);
  assert.equal(f.state.published.canUndo, true);
  assert.deepEqual([f.x(), f.state.changes, f.canvas.sync(-1).revision], [50, 1, revision + 1]);
  await f.host.control("undo");
  assert.deepEqual(f.turns(), [original, { state: "completed", calls: ["undone"] }]);
  assert.deepEqual(f.state.published.conversation[0], prior);
  assert.equal(f.state.published.canUndo, false);
  assert.deepEqual([f.x(), f.state.changes, f.canvas.sync(-1).revision], [20, 2, revision + 2]);
}

await check(() => checkLookupRetry("stopped", "during retry"));
await check(() => checkLookupRetry("failed", "before retry"));
await check(() => checkLookupRetry("failed", "during retry"));

await check(async () => {
  // Request IDs are local to each port. Start another document's retry
  // before answering the first so the same ID is outstanding on both.
  const owner = await pendingLookupRetry("failed", "during retry");
  const other = await pendingLookupRetry("failed", "during retry");
  assert.equal(other.replacement.id, owner.replacement.id);
  const waiting = other.f.state.published;
  const untouched = other.f.canvas.sync(-1);
  const checkOther = () => {
    assert.deepEqual(other.opened(), []);
    assert.deepEqual(other.f.state.published, waiting);
    assert.deepEqual(other.f.canvas.sync(-1), untouched);
    assert.equal(other.f.state.changes, 0);
  };
  const { f, agent, replacement, revision } = owner;
  const manual = f.canvas.sync(-1);
  const turn = await agent.resolveLookup(replacement.id, "owner fixture");
  turn.preview("one", f.move(50));
  await until(() => f.state.published.preview?.revision === revision, "the owner's preview");
  assert.deepEqual(f.canvas.sync(-1), manual);
  checkOther();
  turn.commit("one", f.move(50));
  turn.done();
  await f.settled(2, "the owner's reply");
  const moved = f.canvas.sync(-1);
  assert.deepEqual([f.x(), moved.revision, moved.undo, moved.redo], [50, revision + 1, manual.undo, null]);
  checkOther();
  await f.host.control("undo");
  const undone = f.canvas.sync(-1);
  assert.deepEqual([f.x(), undone.revision, undone.undo, undone.redo], [20, revision + 2, manual.undo, moved.undo]);
  checkOther();
  await other.f.host.control("stop");
  assert.equal((await other.agent.next("abort")).id, other.replacement.id);
});

await check(async () => {
  const { f, agent, replacement, revision, prior, original, opened } =
    await pendingLookupRetry("failed", "during retry");
  await f.host.control("revoke");
  assert.equal((await agent.next("abort")).id, replacement.id);
  const revoked = f.state.published;
  assert.deepEqual(f.turns(), [original, { state: "revoked", calls: [] }]);
  assert.deepEqual(revoked.conversation[0], prior);
  assert.deepEqual([revoked.granted, revoked.canUndo, revoked.preview], [false, false, null]);
  assert.deepEqual([f.x(), f.state.changes, f.canvas.sync(-1).revision], [20, 0, revision]);

  await agent.lateCredential(replacement.id);
  await f.host.control("snapshot");
  assert.deepEqual(f.state.published, revoked);
  await f.host.control("regenerate");
  await f.host.control("undo");
  assert.deepEqual(f.state.published, revoked);
  assert.deepEqual(opened(), []);
  assert.deepEqual([f.x(), f.state.changes, f.canvas.sync(-1).revision], [20, 0, revision]);
  f.canvas.apply(f.canvas.request({ kind: "undo" }));
  assert.deepEqual([f.x(), f.canvas.sync(-1).revision], [0, revision + 1]);
});

await check(async () => {
  const { f, agent, stopped, live, revision, refused, discarded } = await retryAfterStop();
  assert.equal(f.state.published.preview.revision, revision);
  await f.host.control("revoke");
  assert.equal((await agent.next("abort")).id, live.open.id);
  const revoked = { state: "revoked", calls: ["refused:revoked"] };
  const checkRevoked = () => {
    assert.deepEqual([f.x(), f.state.changes, f.canvas.sync(-1).revision], [20, 0, revision]);
    assert.deepEqual(f.turns(), [refused, discarded, revoked]);
    assert.equal(f.state.published.granted, false);
    assert.equal(f.state.published.preview, null);
    assert.equal(f.state.published.canUndo, false);
  };
  checkRevoked();
  const received = [];
  agent.host.addEventListener("message", ({ data }) => received.push(data));
  for (const [turn, x] of [[stopped, 30], [live, 40]]) {
    turn.commit("one", f.move(x));
    await until(() => received.length, "late commit at the host");
    assert.deepEqual(received.shift(), {
      id: turn.open.id, type: "event", event: { type: "commit", callId: "one", intent: f.move(x) },
    });
    await f.host.control("snapshot");
    checkRevoked();
  }
  await f.host.control("send", "Refused");
  await f.host.control("regenerate");
  await f.host.control("undo");
  checkRevoked();
  f.canvas.apply(f.canvas.request({ kind: "undo" }));
  assert.deepEqual([f.x(), f.canvas.sync(-1).revision], [0, revision + 1]);
});

await check(async () => {
  const f = fixture(), agent = f.connect();
  await f.host.control("send", "Stop before the queued commit");
  const turn = await agent.turn();
  const release = f.block();
  turn.commit("first", f.move(10));
  await new Promise(resolve => setTimeout(resolve, 20));
  const stopped = f.host.control("stop");
  await agent.next("abort");
  await release();
  await stopped;
  assert.equal(f.x(), 0);
  assert.equal(f.state.changes, 0);
  assert.deepEqual(f.turns(), [{ state: "stopped", calls: [] }]);
});

await check(async () => {
  const f = fixture(), agent = f.connect();
  const release = f.block();
  const sent = f.host.control("send", "Never opens");
  const stopped = f.host.control("stop");
  await release();
  await Promise.all([sent, stopped]);
  await f.settled(1, "the stopped turn");
  assert.deepEqual(f.turns(), [{ state: "stopped", calls: [] }]);
  assert.deepEqual(agent.received, []);
});

await check(async () => {
  const f = fixture(), agent = f.connect();
  await f.host.control("send", "Move during a save");
  const turn = await agent.turn();
  turn.commit("first", f.move(10));
  await until(() => f.x() === 10, "the first commit");
  f.state.ready = false;
  turn.commit("second", f.move(20));
  turn.done();
  await f.settled(1, "the turn");
  await f.host.control("undo");
  await f.host.control("regenerate");
  assert.equal(f.x(), 10);
  assert.deepEqual(f.turns(), [{ state: "completed", calls: ["committed", "refused:busy"] }]);
  f.state.ready = true;
  await f.host.control("undo");
  assert.equal(f.x(), 0);
});

await check(async () => {
  const f = fixture(), agent = f.connect();
  await f.host.control("send", "Revoke me");
  const turn = await agent.turn();
  turn.preview("first", f.move(10));
  await until(() => f.state.published.preview, "a preview");
  const revoked = f.host.control("revoke");
  turn.commit("first", f.move(10));
  await revoked;
  await agent.next("abort");
  await f.host.control("send", "Refused");
  assert.equal(f.x(), 0);
  assert.deepEqual(f.turns(), [{ state: "revoked", calls: ["refused:revoked"] }]);
});

await check(async () => {
  const f = fixture(), crashed = f.connect();
  await f.host.control("send", "Crash");
  const turn = await crashed.turn();
  turn.commit("first", f.move(10));
  await until(() => f.x() === 10, "the commit");
  crashed.port.close();
  await f.settled(1, "the disconnect");
  assert.deepEqual(f.turns(), [{ state: "failed", calls: ["committed"] }]);
  const replacement = f.connect();
  await f.host.control("send", "Again");
  const again = await replacement.turn();
  again.fail();
  await f.settled(2, "the provider error");
  assert.equal(f.turns()[1].state, "failed");
  await f.host.control("send", "Once more");
  const last = await replacement.turn();
  last.commit("first", f.move(20));
  last.done();
  await f.settled(3, "the last turn");
  assert.equal(f.x(), 20);
});

await check(async () => {
  const f = fixture(), agent = f.connect();
  await f.host.control("send", "Close the tab");
  const turn = await agent.turn();
  f.host.close();
  await agent.next("abort");
  turn.commit("first", f.move(10));
  await f.host.control("send", "Refused");
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(f.x(), 0);
  assert.equal(agent.received.length, 3);
});

async function previewRetry({ f, agent, replacement, revision, original }, callId, x, commitFirst = false) {
  const turn = await agent.resolveLookup(replacement.id, "retry fixture");
  if (commitFirst) turn.commit("one", f.move(30));
  turn.preview(callId, f.move(x));
  const expected = revision + (commitFirst ? 1 : 0);
  await until(() => f.state.published.preview?.revision === expected, "the retry preview");
  const calls = commitFirst ? ["committed", "preview"] : ["preview"];
  assert.deepEqual(f.turns(), [original, { state: "streaming", calls }]);
  assert.equal(f.state.published.canUndo, false);
  assert.deepEqual(f.state.published.preview.intent, f.move(x));
  assert.deepEqual([f.x(), f.state.changes], commitFirst ? [30, 1] : [20, 0]);
  return turn;
}

async function checkDiscard(stage) {
  const duringPreview = stage !== "lookup";
  const partial = stage === "second preview";
  const callId = partial ? "two" : "one";
  const survivor = fixture();
  const { canvas } = survivor;
  canvas.apply(canvas.request(survivor.move(30)));
  canvas.apply(canvas.request({ kind: "undo" }));
  const history = canvas.sync(-1);
  assert.ok(history.undo && history.redo);

  const owner = await pendingLookupRetry("failed", "during retry");
  const { f, agent, replacement } = owner;
  if (duringPreview) await previewRetry(owner, callId, 40, partial);
  const closedDocument = f.canvas.sync(-1);
  const lastChat = f.state.published;
  // Bun drops the port's listeners on close. Retain the actual receiver
  // to deliver an event that was already dispatched before teardown.
  const receivers = getEventListeners(agent.host, "message");
  assert.equal(receivers.length, 1);
  f.host.close();
  assert.equal((await agent.next("abort")).id, replacement.id);
  f.host.close();

  const next = await pendingLookupRetry("failed", "during retry");
  assert.equal(next.replacement.id, replacement.id);
  const live = duringPreview ? await previewRetry(next, callId, 50) : null;
  const waiting = next.f.state.published;
  const manual = next.f.canvas.sync(-1);
  const data = duringPreview
    ? { type: "event", id: replacement.id, event: { type: "commit", callId, intent: f.move(40) } }
    : { type: "credential", id: replacement.id, credential: "closed fixture" };
  receivers[0].call(agent.host, new MessageEvent("message", { data }));
  await new Promise(resolve => setImmediate(resolve));
  await f.host.control("regenerate");
  await next.f.host.control("snapshot");
  assert.deepEqual(next.f.state.published, waiting);
  assert.deepEqual(next.f.canvas.sync(-1), manual);
  assert.deepEqual(canvas.sync(-1), history);
  if (live) {
    live.commit(callId, next.f.move(50));
    live.commit(callId, next.f.move(50));
    live.done();
    await next.f.settled(2, "the surviving preview's commit");
    assert.deepEqual(next.f.turns(), [next.original, { state: "completed", calls: ["committed"] }]);
    assert.deepEqual([next.f.x(), next.f.state.changes, next.f.canvas.sync(-1).revision],
      [50, 1, manual.revision + 1]);
    assert.deepEqual(canvas.sync(-1), history);
    await next.f.host.control("undo");
    const restored = next.f.canvas.sync(-1);
    assert.deepEqual([next.f.x(), restored.revision, restored.undo, restored.redo],
      [20, manual.revision + 2, manual.undo, manual.undo]);
  } else {
    await next.f.host.control("stop");
    assert.equal((await next.agent.next("abort")).id, next.replacement.id);
  }
  next.f.canvas.apply(next.f.canvas.request({ kind: "undo" }));
  assert.equal(next.f.x(), 0);
  const undone = next.f.canvas.sync(-1);
  assert.equal(undone.revision, manual.revision + (live ? 3 : 1));
  assert.equal(undone.redo, manual.undo);
  canvas.apply(canvas.request({ kind: "redo" }));
  assert.equal(survivor.x(), 30);
  assert.equal(canvas.sync(-1).revision, history.revision + 1);
  assert.deepEqual(next.f.canvas.sync(-1), undone);
  assert.deepEqual(f.canvas.sync(-1), closedDocument);
  assert.equal(f.state.published, lastChat);
  assert.equal(f.state.changes, partial ? 1 : 0);
  assert.deepEqual(agent.received.map(message => message.type),
    ["credential", "credential", "observed", ...(duringPreview ? ["open"] : []), "abort"]);
  assert.deepEqual(owner.opened(), duringPreview ? [replacement.id] : []);
  assert.deepEqual(next.opened(), duringPreview ? [replacement.id] : []);
}

await check(() => checkDiscard("lookup"));
await check(() => checkDiscard("first preview"));
await check(() => checkDiscard("second preview"));

async function stopSecondPreview() {
  const retry = await pendingLookupRetry("failed", "during retry");
  const { f, agent, replacement, original } = retry;
  const manual = f.canvas.sync(-1);
  const turn = await previewRetry(retry, "two", 40, true);
  const committed = f.canvas.sync(-1);
  await f.host.control("stop");
  assert.equal((await agent.next("abort")).id, replacement.id);
  assert.deepEqual(f.turns(), [original, { state: "stopped", calls: ["committed", "discarded"] }]);
  const stopped = f.state.published;
  assert.equal(stopped.preview, null);
  assert.equal(stopped.canUndo, true);
  assert.deepEqual(f.canvas.sync(-1), committed);
  return { ...retry, manual, turn, committed, stopped };
}

async function deliverSecond({ f, agent, replacement, turn }) {
  // Wait for the real port to dispatch the held event before reading back the host.
  let received;
  agent.host.addEventListener("message", ({ data }) => { received = data; }, { once: true });
  turn.commit("two", f.move(40));
  await until(() => received, "the stopped retry's second commit");
  assert.deepEqual(received, {
    id: replacement.id, type: "event", event: { type: "commit", callId: "two", intent: f.move(40) },
  });
  await f.host.control("snapshot");
}

await check(async () => {
  const retry = await stopSecondPreview();
  const { f, agent, original, revision, manual, committed, stopped } = retry;
  await deliverSecond(retry);
  assert.deepEqual(f.state.published, stopped);
  assert.deepEqual(f.canvas.sync(-1), committed);

  await f.host.control("undo");
  assert.deepEqual(f.turns(), [original, { state: "stopped", calls: ["undone", "discarded"] }]);
  assert.equal(f.state.published.canUndo, false);
  const restored = f.canvas.sync(-1);
  assert.deepEqual([f.x(), restored.revision, restored.undo, restored.redo],
    [20, revision + 2, manual.undo, committed.undo]);
  await f.host.control("undo");
  assert.deepEqual(f.canvas.sync(-1), restored);
  f.canvas.apply(f.canvas.request({ kind: "undo" }));
  const undone = f.canvas.sync(-1);
  assert.deepEqual([f.x(), undone.revision, undone.redo, f.state.changes], [0, revision + 3, manual.undo, 2]);
  assert.deepEqual(agent.received.map(message => message.type), ["credential", "credential", "observed", "open", "abort"]);
});

async function regenerateStoppedReply(manualMove) {
  const retry = await stopSecondPreview();
  const { f, agent, original, replacement, manual, committed, revision } = retry;
  const baseX = manualMove ? 35 : 20;
  const firstCall = manualMove ? "committed" : "undone";
  const changes = manualMove ? 1 : 2;
  if (manualMove) {
    f.canvas.apply(f.canvas.request(f.move(baseX)));
    await f.host.control("snapshot");
    assert.equal(f.state.published.canUndo, false);
    assert.deepEqual([f.x(), f.canvas.sync(-1).revision], [baseX, revision + 2]);
  }
  await f.host.control("regenerate");
  const lookup = await agent.next("credential");
  assert.ok(lookup.id > replacement.id);
  const prior = [original, { state: "stopped", calls: [firstCall, "discarded"] }];
  assert.deepEqual(f.turns(), [...prior, { state: "streaming", calls: [] }]);
  const baseline = f.canvas.sync(-1);
  assert.deepEqual([f.x(), baseline.revision, baseline.undo, baseline.redo, f.state.changes],
    [baseX, revision + 2, manual.undo, manualMove ? null : committed.undo, changes]);

  const fresh = await agent.resolveLookup(lookup.id, "fresh fixture");
  assert.equal(fresh.open.prompt, retry.prompt);
  fresh.preview("two", f.move(50));
  await until(() => f.state.published.preview, "fresh preview after Stop");
  const preview = f.state.published;
  assert.deepEqual(f.turns(), [...prior, { state: "streaming", calls: ["preview"] }]);
  assert.deepEqual([preview.preview.intent, preview.preview.revision, preview.canUndo], [f.move(50), revision + 2, false]);
  await deliverSecond(retry);
  assert.deepEqual(f.state.published, preview);
  assert.deepEqual(f.canvas.sync(-1), baseline);

  fresh.commit("two", f.move(50));
  fresh.commit("two", f.move(50));
  fresh.done();
  await f.settled(3, "fresh commit after Stop");
  assert.deepEqual(f.turns(), [...prior, { state: "completed", calls: ["committed"] }]);
  const moved = f.canvas.sync(-1);
  assert.deepEqual([f.x(), moved.revision, moved.redo, f.state.changes, f.state.published.canUndo],
    [50, revision + 3, null, changes + 1, true]);
  await f.host.control("undo");
  assert.deepEqual(f.turns(), [...prior, { state: "completed", calls: ["undone"] }]);
  assert.equal(f.state.published.canUndo, false);
  const restored = f.canvas.sync(-1);
  assert.deepEqual([f.x(), restored.revision, restored.undo, restored.redo], [baseX, revision + 4, manual.undo, moved.undo]);
  await f.host.control("undo");
  assert.deepEqual(f.canvas.sync(-1), restored);
  async function documentHistory(kind, x, offset, stoppedCall, freshCall = "undone") {
    f.canvas.apply(f.canvas.request({ kind }));
    await f.host.control("snapshot");
    const snapshot = f.canvas.sync(-1);
    const canUndo = freshCall === "committed";
    assert.deepEqual([f.x(), snapshot.revision, snapshot.undo, snapshot.redo, f.state.changes],
      [x, revision + offset, x === 0 ? "Create rectangle" : manual.undo, canUndo ? null : manual.undo, changes + 2]);
    assert.deepEqual(f.turns(), [original, { state: "stopped", calls: [stoppedCall, "discarded"] },
      { state: "completed", calls: [freshCall] }]);
    assert.equal(f.state.published.canUndo, canUndo);
    assert.equal(f.state.published.preview, null);
  }
  if (manualMove) {
    await documentHistory("undo", 30, 5, "committed");
    await documentHistory("undo", 20, 6, "undone");
  }
  await documentHistory("undo", 0, manualMove ? 7 : 5, "undone");
  if (manualMove) {
    await documentHistory("redo", 20, 8, "undone");
    await documentHistory("redo", 30, 9, "committed");
    // The stopped move is newest, but Undo reply still targets the fresh turn.
    const stoppedMove = f.canvas.sync(-1);
    await f.host.control("undo");
    assert.deepEqual(f.canvas.sync(-1), stoppedMove);
    await documentHistory("redo", 35, 10, "committed");
    const priorStep = f.canvas.undoStep();
    await documentHistory("redo", 50, 11, "committed", "committed");
    const replyStep = f.canvas.undoStep();
    await f.host.control("undo");
    const final = f.canvas.sync(-1);
    assert.deepEqual([f.x(), final.revision, final.undo, final.redo, f.state.changes],
      [baseX, revision + 12, restored.undo, restored.redo, changes + 3]);
    assert.deepEqual(f.turns(), [...prior, { state: "completed", calls: ["undone"] }]);
    assert.equal(f.state.published.canUndo, false);

    // Both moves have the same label. Check the step that survives each transition.
    async function checkManualMove(x, offset, step, redo) {
      await f.host.control("snapshot");
      const snapshot = f.canvas.sync(-1);
      assert.deepEqual([f.x(), snapshot.revision, snapshot.undo, snapshot.redo, f.canvas.undoStep()],
        [x, revision + offset, manual.undo, redo, step]);
      assert.deepEqual(f.turns(), [...prior, { state: "completed", calls: ["undone"] }]);
      assert.equal(f.state.published.canUndo, false);
      assert.equal(f.state.published.preview, null);
      if (redo === null) {
        f.canvas.apply(f.canvas.request({ kind: "redo" }));
        assert.deepEqual(f.canvas.sync(-1), snapshot);
      }
      const chat = f.state.published;
      await f.host.control("undo");
      assert.deepEqual(f.canvas.sync(-1), snapshot);
      assert.deepEqual(f.state.published, chat);
      assert.equal(f.state.changes, changes + 3);
    }
    f.canvas.apply(f.canvas.request(f.move(45)));
    const manualStep = f.canvas.undoStep();
    assert.ok(manualStep);
    assert.notEqual(manualStep, replyStep);
    assert.notEqual(manualStep, priorStep);
    await checkManualMove(45, 13, manualStep, null);
    f.canvas.apply(f.canvas.request({ kind: "undo" }));
    await checkManualMove(baseX, 14, priorStep, manual.undo);
    f.canvas.apply(f.canvas.request({ kind: "redo" }));
    await checkManualMove(45, 15, manualStep, null);
    await regenerateOnBranch(retry, lookup.id, manualStep, replyStep);
  } else {
    assert.deepEqual(retry.opened(), [replacement.id, lookup.id]);
  }
}

async function regenerateOnBranch(retry, previousId, manualStep, discardedStep) {
  const { f, agent, replacement } = retry;
  const prior = f.turns();
  const branch = f.canvas.sync(-1);
  const changes = f.state.changes;
  const opened = [replacement.id, previousId];
  function checkBranch() {
    assert.deepEqual(f.canvas.sync(-1), branch);
    assert.equal(f.canvas.undoStep(), manualStep);
    assert.equal(f.state.changes, changes);
    assert.equal(f.state.published.canUndo, false);
  }

  await f.host.control("regenerate");
  const lookup = await agent.next("credential");
  assert.ok(lookup.id > previousId);
  assert.deepEqual(retry.opened(), opened);
  assert.deepEqual(f.turns(), [...prior, { state: "streaming", calls: [] }]);
  assert.equal(f.state.published.preview, null);
  checkBranch();

  const turn = await agent.resolveLookup(lookup.id, "branch fixture");
  assert.equal(turn.open.prompt, retry.prompt);
  const move = f.move(60);
  turn.preview("two", move);
  await until(() => f.state.published.preview, "preview over the manual move");
  const { intent, revision } = f.state.published.preview;
  assert.deepEqual([intent, revision], [move, branch.revision]);
  assert.deepEqual(f.turns(), [...prior, { state: "streaming", calls: ["preview"] }]);
  checkBranch();

  turn.commit("two", move);
  turn.commit("two", move);
  turn.done();
  await f.settled(4, "commit over the manual move");
  const moved = f.canvas.sync(-1);
  const step = f.canvas.undoStep();
  assert.ok(step && step !== manualStep && step !== discardedStep);
  assert.deepEqual([f.x(), moved.revision, moved.redo, f.state.changes], [60, branch.revision + 1, null, changes + 1]);
  assert.deepEqual(f.turns(), [...prior, { state: "completed", calls: ["committed"] }]);
  assert.equal(f.state.published.preview, null);
  assert.equal(f.state.published.canUndo, true);

  async function undoLatest(expectedRevision, expectedChanges) {
    await f.host.control("undo");
    const restored = f.canvas.sync(-1);
    assert.deepEqual([restored.rows, restored.revision, restored.undo, restored.redo, f.canvas.undoStep()],
      [branch.rows, expectedRevision, branch.undo, moved.undo, manualStep]);
    assert.deepEqual(f.turns(), [...prior, { state: "completed", calls: ["undone"] }]);
    assert.equal(f.state.published.canUndo, false);
    assert.equal(f.state.published.preview, null);
    const chat = f.state.published;
    await f.host.control("undo");
    assert.deepEqual(f.canvas.sync(-1), restored);
    assert.deepEqual(f.state.published, chat);
    assert.equal(f.state.changes, expectedChanges);
  }

  const committed = f.state.published;
  async function restoreLatest(kind, expectedRevision, expectedChanges) {
    f.canvas.apply(f.canvas.request({ kind }));
    await f.host.control("snapshot");
    const restored = f.canvas.sync(-1);
    assert.deepEqual([restored.rows, restored.revision, restored.undo, restored.redo, f.canvas.undoStep()],
      [moved.rows, expectedRevision, moved.undo, kind === "undo" ? "Move" : null, step]);
    assert.deepEqual(f.state.published, committed);
    assert.equal(f.state.changes, expectedChanges);
  }

  await undoLatest(branch.revision + 2, changes + 2);
  await restoreLatest("redo", branch.revision + 3, changes + 2);
  await undoLatest(branch.revision + 4, changes + 3);

  await restoreLatest("redo", branch.revision + 5, changes + 3);
  f.canvas.apply(f.canvas.request(f.move(65)));
  await f.host.control("snapshot");
  const edited = f.canvas.sync(-1);
  const editStep = f.canvas.undoStep();
  assert.ok(editStep && ![manualStep, discardedStep, step].includes(editStep));
  assert.deepEqual([f.x(), edited.revision, edited.undo, edited.redo], [65, branch.revision + 6, "Move", null]);
  // The call is still committed. Even a stale Undo reply request must leave the new edit alone.
  const blocked = { ...committed, canUndo: false, undoReplyId: null };
  assert.deepEqual(f.state.published, blocked);
  await f.host.control("undo");
  assert.deepEqual(f.canvas.sync(-1), edited);
  assert.equal(f.canvas.undoStep(), editStep);
  assert.deepEqual(f.state.published, blocked);
  assert.equal(f.state.changes, changes + 3);
  await restoreLatest("undo", branch.revision + 7, changes + 3);
  await undoLatest(branch.revision + 8, changes + 4);

  // Both redo entries say Move. Prove that the manual step survived behind the reply.
  for (const expected of [step, editStep]) {
    f.canvas.apply(f.canvas.request({ kind: "redo" }));
    assert.equal(f.canvas.undoStep(), expected);
  }
  assert.deepEqual(f.canvas.sync(-1).rows, edited.rows);

  // Return to the same boundary, this time restoring through chat.
  await restoreLatest("undo", branch.revision + 11, changes + 4);
  await undoLatest(branch.revision + 12, changes + 5);
  assert.equal(f.state.published.canRestore, true);
  f.state.ready = false;
  await f.host.control("restore");
  assert.equal(f.canvas.undoStep(), manualStep);
  f.state.ready = true;
  await f.host.control("restore");
  const restored = f.canvas.sync(-1);
  assert.deepEqual([restored.rows, restored.revision, restored.redo, f.canvas.undoStep()],
    [moved.rows, branch.revision + 13, "Move", step]);
  assert.deepEqual(f.state.published, committed);
  assert.equal(f.state.published.canRestore, false);
  await f.host.control("restore");
  assert.deepEqual(f.canvas.sync(-1), restored);
  assert.equal(f.state.changes, changes + 6);
  f.canvas.apply(f.canvas.request({ kind: "redo" }));
  assert.equal(f.canvas.undoStep(), editStep);
  assert.deepEqual(f.canvas.sync(-1).rows, edited.rows);
  await f.host.control("snapshot");
  assert.deepEqual(f.state.published, blocked);

  await restoreLatest("undo", branch.revision + 15, changes + 6);
  await undoLatest(branch.revision + 16, changes + 7);
  // Queue Restore while offered, but let a new edit discard the reply first.
  const release = f.block();
  const stale = f.host.control("restore");
  f.canvas.apply(f.canvas.request(f.move(55)));
  const replacementStep = f.canvas.undoStep();
  const replacementMove = f.canvas.sync(-1);
  assert.deepEqual([f.x(), replacementMove.redo], [55, null]);
  await release();
  await stale;
  assert.deepEqual(f.canvas.sync(-1), replacementMove);
  assert.equal(f.state.published.canRestore, false);
  assert.deepEqual(f.turns(), [...prior, { state: "completed", calls: ["undone"] }]);
  const abandoned = f.state.published;
  f.canvas.apply(f.canvas.request({ kind: "undo" }));
  const manualRedo = f.canvas.sync(-1);
  assert.deepEqual([manualRedo.rows, manualRedo.redo], [branch.rows, "Move"]);
  await f.host.control("restore");
  assert.deepEqual(f.canvas.sync(-1), manualRedo);
  assert.deepEqual(f.state.published, abandoned);
  assert.equal(f.state.changes, changes + 7);
  f.canvas.apply(f.canvas.request({ kind: "redo" }));
  assert.equal(f.canvas.undoStep(), replacementStep);
  assert.deepEqual(retry.opened(), [...opened, lookup.id]);
}

await check(() => regenerateStoppedReply(false));
await check(() => regenerateStoppedReply(true));

async function partiallyUndoneReply() {
  const f = fixture(), agent = f.connect();
  const edit = intent => assert.equal(f.canvas.apply(f.canvas.request(intent)).reason, undefined);
  const creation = f.canvas.undoStep();
  const initialRows = f.canvas.sync(-1).rows;
  edit(f.move(5));
  const manual = f.canvas.undoStep();
  await f.host.control("send", "Move twice");
  const turn = await agent.turn();
  turn.commit("one", f.move(10));
  await until(() => f.x() === 10, "first move");
  const first = f.canvas.undoStep();
  turn.commit("two", f.move(20));
  turn.done();
  await f.settled(1, "two moves");
  const second = f.canvas.undoStep();
  assert.equal(new Set([creation, manual, first, second]).size, 4);

  function checkHistory(x, step, calls, canUndo, canRestore) {
    assert.deepEqual([f.x(), f.canvas.undoStep()], [x, step]);
    assert.deepEqual(f.turns(), [{ state: "completed", calls }]);
    assert.deepEqual([f.state.published.canUndo, f.state.published.canRestore], [canUndo, canRestore]);
  }
  edit({ kind: "undo" });
  await f.host.control("snapshot");
  checkHistory(10, first, ["committed", "undone"], true, true);
  return { f, agent, edit, checkHistory, first, second, manual, creation, initialRows };
}

await check(async () => {
  const { f, edit, checkHistory, first, second, manual } = await partiallyUndoneReply();
  await f.host.control("restore");
  checkHistory(20, second, ["committed", "committed"], true, false);
  await f.host.control("undo");
  checkHistory(5, manual, ["undone", "undone"], false, true);
  edit({ kind: "redo" });
  await f.host.control("snapshot");
  checkHistory(10, first, ["committed", "undone"], true, true);
  await f.host.control("undo");
  checkHistory(5, manual, ["undone", "undone"], false, true);
  edit({ kind: "undo" });
  const beforeManual = f.canvas.sync(-1);
  await f.host.control("restore");
  assert.equal(f.x(), 0);
  assert.deepEqual(f.canvas.sync(-1), beforeManual);
  assert.equal(f.state.published.canRestore, false);
  edit({ kind: "redo" });
  assert.equal(f.canvas.undoStep(), manual);
});

async function undoManualReplacement() {
  const pair = await partiallyUndoneReply();
  const { f, edit, checkHistory, first, second, manual } = pair;
  const partial = ["committed", "undone"];
  // Both actions were offered. Dispatch them after the inspector has replaced the second move.
  const release = f.block();
  const undo = f.host.control("undo");
  const restore = f.host.control("restore");
  edit(f.move(30));
  const replacement = f.canvas.undoStep();
  assert.ok(replacement && ![pair.creation, manual, first, second].includes(replacement));
  const edited = f.canvas.sync(-1);
  assert.equal(edited.redo, null);
  await release();
  await Promise.all([undo, restore]);
  assert.deepEqual(f.canvas.sync(-1), edited);
  assert.equal(f.state.changes, 2);
  checkHistory(30, replacement, partial, false, false);

  edit({ kind: "undo" });
  await f.host.control("snapshot");
  checkHistory(10, first, partial, true, false);
  const beforeRestore = f.canvas.sync(-1);
  assert.equal(beforeRestore.redo, "Move");
  assert.ok(f.canvas.ownsRedoPrefix([replacement]));
  return { ...pair, partial, replacement, edited, beforeRestore };
}

await check(async () => {
  const { f, edit, checkHistory, first, manual, partial, replacement, edited, beforeRestore } =
    await undoManualReplacement();
  await f.host.control("restore");
  assert.deepEqual(f.canvas.sync(-1), beforeRestore);
  await f.host.control("undo");
  checkHistory(5, manual, ["undone", "undone"], false, false);
  // Only the first Redo belongs to this reply. Restore must refuse the entire range.
  const beforeRedo = f.canvas.sync(-1);
  await f.host.control("restore");
  assert.deepEqual(f.canvas.sync(-1), beforeRedo);
  assert.equal(f.state.changes, 3);
  edit({ kind: "redo" });
  await f.host.control("snapshot");
  checkHistory(10, first, partial, true, false);
  edit({ kind: "redo" });
  await f.host.control("snapshot");
  checkHistory(30, replacement, partial, false, false);
  assert.deepEqual(f.canvas.sync(-1).rows, edited.rows);
  assert.equal(f.canvas.sync(-1).redo, null);
});

async function pendingRegeneration(pair, prior) {
  const { f, agent, manual, first, replacement } = pair;
  // Observe dispatch itself. By the time the other port receives the request a late rollback could pass.
  const post = agent.host.postMessage.bind(agent.host);
  let atLookup;
  agent.host.postMessage = message => {
    if (message.type === "credential") {
      atLookup = [f.x(), f.canvas.sync(-1).revision, f.canvas.undoStep(), f.canvas.ownsRedoPrefix([first, replacement])];
    }
    post(message);
  };
  await f.host.control("regenerate");
  const lookup = await agent.next("credential");
  agent.host.postMessage = post;
  assert.deepEqual(atLookup, [5, 8, manual, true]);
  assert.deepEqual(f.turns(), [...prior, { state: "streaming", calls: [] }]);
  assert.equal(f.state.published.preview, null);
  return lookup;
}

const undonePair = { state: "completed", calls: ["undone", "undone"] };

async function previewRegeneration(pair, lookup, prior) {
  const { f, agent, manual, first, replacement } = pair;
  const baseline = f.canvas.sync(-1);
  const turn = await agent.resolveLookup(lookup.id, "branch fixture");
  assert.equal(turn.open.prompt, "Move twice");
  const move = f.move(40);
  turn.preview("two", move);
  await until(() => f.state.published.preview, "preview after replacing the second move");
  const { revision, intent } = f.state.published.preview;
  assert.deepEqual([revision, intent, f.state.changes], [8, move, 3]);
  assert.deepEqual(f.turns(), [...prior, { state: "streaming", calls: ["preview"] }]);
  assert.equal(f.canvas.undoStep(), manual);
  assert.deepEqual(f.canvas.sync(-1), baseline);
  assert.ok(f.canvas.ownsRedoPrefix([first, replacement]));
  return turn;
}

async function completeRegeneration(pair, lookup, prior) {
  const { f, manual, first, second, replacement } = pair;
  const turn = await previewRegeneration(pair, lookup, prior);
  const move = f.move(40);
  turn.commit("two", move);
  turn.commit("two", move);
  turn.done();
  await f.settled(prior.length + 1, "regenerated move");
  const fresh = f.canvas.undoStep();
  assert.ok(fresh && ![manual, first, second, replacement].includes(fresh));
  const committed = f.canvas.sync(-1);
  assert.deepEqual([f.x(), committed.revision, committed.redo, f.state.changes], [40, 9, null, 4]);
  assert.deepEqual(f.turns(), [...prior, { state: "completed", calls: ["committed"] }]);
  assert.equal(f.state.published.canUndo, true);
  await f.host.control("undo");
  assert.deepEqual([f.x(), f.canvas.sync(-1).revision, f.canvas.undoStep(), f.state.changes], [5, 10, manual, 5]);
  assert.deepEqual(f.turns(), [...prior, { state: "completed", calls: ["undone"] }]);
  assert.equal(f.state.published.canRestore, true);
  assert.ok(f.canvas.ownsRedoPrefix([fresh]));
  await f.host.control("restore");
  assert.equal(f.canvas.undoStep(), fresh);
  assert.equal(f.canvas.sync(-1).redo, null);
}

await check(async () => {
  const pair = await undoManualReplacement();
  const lookup = await pendingRegeneration(pair, [undonePair]);
  await completeRegeneration(pair, lookup, [undonePair]);
});

async function stopRegeneration() {
  const pair = await undoManualReplacement();
  const { f, agent, manual, first, replacement } = pair;
  const lookup = await pendingRegeneration(pair, [undonePair]);
  const baseline = f.canvas.sync(-1);
  const stopped = { state: "stopped", calls: [] };
  let selected = true;
  function reselect() {
    pair.edit({ kind: "select", ids: [f.id] });
    selected = true;
    assert.deepEqual(f.canvas.sync(-1).selection, [f.id]);
  }
  function checkStopped(revision, x, step, calls, later = []) {
    const snapshot = f.canvas.sync(-1);
    const card = snapshot.rows.find(row => row.id === f.id);
    assert.deepEqual([snapshot.revision, card?.x, f.canvas.undoStep()], [revision, x, step]);
    // Redo of creation restores the card without restoring its selection.
    if (x === undefined) selected = false;
    assert.deepEqual(snapshot.selection, selected ? [f.id] : []);
    assert.deepEqual(f.turns(), [{ ...undonePair, calls }, stopped, ...later]);
    const { canUndo, canRestore, preview } = f.state.published;
    assert.deepEqual([canUndo, canRestore, preview, f.state.changes], [false, false, null, 3]);
  }

  await f.host.control("stop");
  assert.equal((await agent.next("abort")).id, lookup.id);
  checkStopped(8, 5, manual, undonePair.calls);
  assert.ok(f.canvas.ownsRedoPrefix([first, replacement]));
  return { ...pair, lookup, baseline, stopped, checkStopped, reselect };
}

function checkBothUndone(pair, later, revision) {
  const { f, baseline, manual, first, replacement, checkStopped } = pair;
  checkStopped(revision, 5, manual, undonePair.calls, later);
  const snapshot = f.canvas.sync(-1);
  assert.deepEqual(snapshot.rows, baseline.rows);
  assert.equal(snapshot.redo, "Move");
  assert.ok(f.canvas.ownsUndoSuffix([pair.creation, manual]));
  assert.ok(f.canvas.ownsRedoPrefix([first, replacement]));
}

async function redoFirstAfterStop(pair, later = [], revision = 9) {
  const { f, first, replacement, edit, partial, checkStopped } = pair;
  if (revision === 9) assert.deepEqual(f.canvas.sync(-1), pair.baseline);
  checkBothUndone(pair, later, revision - 1);
  edit({ kind: "redo" });
  await f.host.control("snapshot");
  checkStopped(revision, 10, first, partial, later);
  assert.ok(f.canvas.ownsUndoSuffix([pair.creation, pair.manual, first]));
  assert.deepEqual(f.canvas.sync(-1).rows, pair.beforeRestore.rows);
  assert.ok(f.canvas.ownsRedoPrefix([replacement]));
}

async function redoReplacement(pair, later = [], revision = 10) {
  const { f, replacement, edit, partial, edited, checkStopped } = pair;
  edit({ kind: "redo" });
  await f.host.control("snapshot");
  checkStopped(revision, 30, replacement, partial, later);
  assert.ok(f.canvas.ownsUndoSuffix([pair.creation, pair.manual, pair.first, replacement]));
  assert.deepEqual(f.canvas.sync(-1).rows, edited.rows);
  assert.equal(f.canvas.sync(-1).redo, null);
}

await check(async () => {
  const pair = await stopRegeneration();
  const { f, agent, lookup } = pair;
  const transcript = f.state.published;
  await agent.lateCredential(lookup.id);
  await f.host.control("snapshot");
  assert.deepEqual(f.state.published, transcript);
  await redoFirstAfterStop(pair);
  await redoReplacement(pair);
  assert.deepEqual(agent.received.map(message => message.type),
    ["credential", "open", "credential", "abort", "observed"]);
});

async function regenerateAfterStop() {
  const pair = await stopRegeneration();
  const { f, agent, lookup, baseline, manual, first, replacement, stopped } = pair;
  const prior = [undonePair, stopped];
  const retry = await pendingRegeneration(pair, prior);
  assert.ok(retry.id > lookup.id);
  const waiting = f.state.published;
  await agent.lateCredential(lookup.id);
  await f.host.control("snapshot");
  assert.deepEqual(f.state.published, waiting);
  assert.deepEqual(f.canvas.sync(-1), baseline);
  assert.equal(f.canvas.undoStep(), manual);
  assert.ok(f.canvas.ownsRedoPrefix([first, replacement]));
  assert.equal(f.state.changes, 3);
  return { pair, retry, prior };
}

const resendMessages = ["credential", "open", "credential", "abort", "credential", "observed", "open"];
await check(async () => {
  const { pair, retry, prior } = await regenerateAfterStop();
  await completeRegeneration(pair, retry, prior);
  assert.deepEqual(pair.agent.received.map(message => message.type), resendMessages);
});

async function stopFreshPreview(deliveryRevision) {
  const { pair, retry, prior } = await regenerateAfterStop();
  const { f, agent, baseline, manual, first, replacement, checkStopped } = pair;
  const turn = await previewRegeneration(pair, retry, prior);
  await f.host.control("stop");
  assert.equal((await agent.next("abort")).id, retry.id);
  const discarded = [{ state: "stopped", calls: ["discarded"] }];
  checkStopped(8, 5, manual, undonePair.calls, discarded);
  assert.deepEqual(f.canvas.sync(-1), baseline);
  assert.ok(f.canvas.ownsRedoPrefix([first, replacement]));

  async function deliver() {
    const before = f.canvas.sync(-1);
    assert.equal(before.revision, deliveryRevision);
    const transcript = f.state.published;
    await deliverSecond({ f, agent, replacement: retry, turn });
    assert.deepEqual(f.state.published, transcript);
    assert.deepEqual(f.canvas.sync(-1), before);
  }

  function checkManualUndo() {
    checkStopped(11, 10, first, pair.partial, discarded);
    assert.deepEqual(f.canvas.sync(-1).rows, pair.beforeRestore.rows);
    assert.equal(f.canvas.sync(-1).redo, "Move");
    assert.ok(f.canvas.ownsRedoPrefix([replacement]));
  }

  if (deliveryRevision === 8) await deliver();
  await redoFirstAfterStop(pair, discarded);
  if (deliveryRevision === 9) {
    await deliver();
    checkStopped(9, 10, first, pair.partial, discarded);
    assert.ok(f.canvas.ownsRedoPrefix([replacement]));
  }
  await redoReplacement(pair, discarded);
  if (deliveryRevision === 10) {
    await deliver();
    checkStopped(10, 30, replacement, pair.partial, discarded);
  }
  if (deliveryRevision >= 10) {
    pair.edit({ kind: "undo" });
    await f.host.control("snapshot");
    checkManualUndo();
  }
  if (deliveryRevision === 11) {
    await deliver();
    checkManualUndo();
    await redoReplacement(pair, discarded, 12);
  }
  async function editRecreatedCard() {
    pair.reselect();
    pair.edit(f.move(25));
    await f.host.control("snapshot");
    const fresh = f.canvas.undoStep();
    assert.ok(fresh && ![pair.creation, manual, first, pair.second, replacement].includes(fresh));
    const edited = f.canvas.sync(-1);
    function checkEdit(revision) {
      checkStopped(revision, 25, fresh, undonePair.calls, discarded);
      assert.ok(f.canvas.ownsUndoSuffix([pair.creation, fresh]));
      const { rows, redo } = f.canvas.sync(-1);
      assert.deepEqual(rows, edited.rows);
      assert.equal(redo, null);
    }
    function checkFreshUndo() {
      checkStopped(17, 0, pair.creation, undonePair.calls, discarded);
      const { rows, undo, redo } = f.canvas.sync(-1);
      assert.deepEqual([rows, undo, redo], [pair.initialRows, "Create rectangle", "Move"]);
      assert.ok(f.canvas.ownsRedoPrefix([fresh]));
    }
    checkEdit(16);
    if (deliveryRevision === 16) {
      await deliver();
      checkEdit(16);
    }
    pair.edit({ kind: "undo" });
    await f.host.control("snapshot");
    checkFreshUndo();
    if (deliveryRevision === 17) {
      await deliver();
      checkFreshUndo();
    }
    // Consume the new move to expose any old branch hidden behind it.
    pair.edit({ kind: "redo" });
    await f.host.control("snapshot");
    checkEdit(18);
  }

  async function undoFirstReply() {
    pair.edit({ kind: "undo" });
    await f.host.control("snapshot");
    checkBothUndone(pair, discarded, 12);
    let revision = 12;
    if (deliveryRevision === 12) {
      await deliver();
    } else {
      function checkInitialPosition(at) {
        checkStopped(at, 0, pair.creation, undonePair.calls, discarded);
        const snapshot = f.canvas.sync(-1);
        assert.deepEqual(snapshot.rows, pair.initialRows);
        assert.equal(snapshot.undo, "Create rectangle");
        assert.equal(snapshot.redo, "Move");
        assert.ok(f.canvas.ownsRedoPrefix([manual, first, replacement]));
      }
      pair.edit({ kind: "undo" });
      await f.host.control("snapshot");
      revision = 13;
      checkInitialPosition(revision);
      if (deliveryRevision >= 14) {
        function checkAbsent() {
          checkStopped(14, undefined, undefined, undonePair.calls, discarded);
          const { rows, selection, undo, redo } = f.canvas.sync(-1);
          assert.deepEqual([rows, selection, undo, redo], [[], [], null, "Create rectangle"]);
          assert.ok(f.canvas.ownsRedoPrefix([pair.creation, manual, first, replacement]));
        }
        pair.edit({ kind: "undo" });
        await f.host.control("snapshot");
        checkAbsent();
        if (deliveryRevision === 14) {
          await deliver();
          checkAbsent();
        }
        pair.edit({ kind: "redo" });
        await f.host.control("snapshot");
        revision = 15;
        checkInitialPosition(revision);
        if (deliveryRevision >= 16) return editRecreatedCard();
      }
      if (deliveryRevision === revision) {
        await deliver();
        checkInitialPosition(revision);
      }
      pair.edit({ kind: "redo" });
      await f.host.control("snapshot");
      revision++;
    }
    await redoFirstAfterStop(pair, discarded, revision + 1);
    await redoReplacement(pair, discarded, revision + 2);
  }
  if (deliveryRevision >= 12) await undoFirstReply();
  assert.deepEqual(agent.received.map(message => message.type), [...resendMessages, "abort"]);
}

await check(() => stopFreshPreview(8));
await check(() => stopFreshPreview(9));
await check(() => stopFreshPreview(10));
await check(() => stopFreshPreview(11));
await check(() => stopFreshPreview(12));
await check(() => stopFreshPreview(13));
await check(() => stopFreshPreview(14));
await check(() => stopFreshPreview(15));
await check(() => stopFreshPreview(16));
await check(() => stopFreshPreview(17));

for (const port of open) port.close();
console.log("Agent host wiring checks passed:", checks);
