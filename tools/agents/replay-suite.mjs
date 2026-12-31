import assert from "node:assert/strict";
import { SceneGraph } from "@open-pencil/scene-graph";
import { bindDocument, openDocument } from "../../engine/session.mjs";

const replay = await import("../../engine/agent-edits.mjs").catch(error => {
  if (error.code !== "ERR_MODULE_NOT_FOUND" || !error.message.includes("agent-edits.mjs")) throw error;
  assert.fail("Step 5 scoped-edit replay is missing");
});
const { createAgentEdits } = replay;

function deferred() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
}

function document(id) {
  const session = openDocument(id);
  const editor = session.attach("editor", "edit");
  const created = editor.apply(editor.request({
    kind: "create", name: "Card", x: 0, y: 0, width: 20, height: 10,
  })).created;
  assert.ok(created);
  return { session, editor, agent: session.attach("agent", "move"), id: created };
}

const move = (id, x) => ({ kind: "move", id, x, y: 0 });
const proposal = (callId, intent) => ({ type: "preview", callId, intent });
const commit = (callId, intent) => ({ type: "commit", callId, intent });
const say = text => ({ type: "text", text });
const reply = (state, calls = [], text = "") => ({ state, calls, text });
const call = (state, reason) => ({ tool: "move", state, ...(reason && { reason }) });

function fixture(...streams) {
  const file = document("original");
  const requests = [];
  let credential = "planted first secret";
  const owner = createAgentEdits({
    view: file.agent,
    resolveCredential: async () => credential,
    openStream(request) {
      const stream = streams[requests.length];
      requests.push(request);
      return stream(file.id);
    },
  });
  function state(visible) {
    const { preview, conversation, diagnostics } = owner.snapshot(visible);
    const { rows, undo, redo } = file.editor.sync(-1);
    return {
      preview: preview && { x: preview.intent.x, y: preview.intent.y },
      x: rows[0].x, undo, redo,
      conversation: conversation.map(({ state, calls, text }) => reply(state, calls, text)),
      diagnostics,
    };
  }
  function expect(x, conversation, { preview = null, undo = x ? "Move" : "Create rectangle", redo = null,
    visible, diagnostics = [] } = {}) {
    assert.deepEqual(state(visible), { x, conversation, preview, undo, redo, diagnostics });
  }
  return { ...file, owner, requests, expect, rotate(value) { credential = value; owner.rotateCredential(); } };
}

let checks = 0;
async function check(action) {
  await action();
  checks++;
}

await check(async () => {
  const beforeFirst = deferred(), firstVisible = deferred(), afterFirst = deferred(),
    firstCommitted = deferred(), afterSecond = deferred(), secondVisible = deferred();
  const f = fixture(async function* (id) {
    await beforeFirst.promise;
    yield proposal("first", move(id, 10));
    firstVisible.resolve();
    await afterFirst.promise;
    yield commit("first", move(id, 10));
    yield commit("first", move(id, 10));
    firstCommitted.resolve();
    yield proposal("second", move(id, 20));
    secondVisible.resolve();
    await afterSecond.promise;
    yield commit("second", move(id, 20));
  }, async function* (id) {
    yield commit("first", move(id, 10));
    yield commit("second", move(id, 20));
    yield say("Moved both times.");
  });
  const first = f.owner.send("Move the card");
  f.expect(0, [reply("streaming")]);
  beforeFirst.resolve();
  await firstVisible.promise;
  f.expect(0, [reply("streaming", [call("preview")])], { preview: { x: 10, y: 0 } });
  afterFirst.resolve();
  await firstCommitted.promise;
  await secondVisible.promise;
  f.expect(10, [reply("streaming", [call("committed"), call("preview")])],
    { preview: { x: 20, y: 0 } });
  f.owner.stop();
  f.expect(10, [reply("stopped", [call("committed"), call("discarded")])]);
  afterSecond.resolve();
  await first;
  f.expect(10, [reply("stopped", [call("committed"), call("discarded")])]);
  await f.owner.regenerate();
  const earlier = reply("stopped", [call("undone"), call("discarded")]);
  f.expect(20, [earlier, reply("completed", [call("committed"), call("committed")], "Moved both times.")]);
  assert.equal(f.requests.length, 2);
  assert.equal(f.requests[0].prompt, f.requests[1].prompt);
  assert.equal(f.owner.undo(), true);
  assert.equal(f.owner.undo(), false);
  f.expect(0, [earlier, reply("completed", [call("undone"), call("undone")], "Moved both times.")],
    { redo: "Move" });
});

await check(async () => {
  const f = fixture(async function* (id) {
    yield commit("first", move(id, 10));
    yield commit("second", move(id, 20));
  });
  await f.owner.send("Move again");
  f.editor.apply(f.editor.request(move(f.id, 30)));
  assert.equal(f.owner.undo(), false, "unrelated newest Move must not be undone");
  f.expect(30, [reply("completed", [call("committed"), call("committed")])]);
  f.editor.apply(f.editor.request({ kind: "undo" }));
  f.editor.apply(f.editor.request({ kind: "undo" }));
  f.expect(10, [reply("completed", [call("committed"), call("undone")])], { redo: "Move" });
  assert.equal(f.owner.snapshot().canUndo, true);
  assert.equal(f.owner.snapshot().canRestore, true);
  assert.equal(f.owner.restore(), true);
  f.expect(20, [reply("completed", [call("committed"), call("committed")])], { redo: "Move" });
  f.editor.apply(f.editor.request({ kind: "undo" }));
  assert.equal(f.owner.undo(), true);
  f.expect(0, [reply("completed", [call("undone"), call("undone")])], { redo: "Move" });
  assert.equal(f.owner.restore(), true);
  f.expect(20, [reply("completed", [call("committed"), call("committed")])], { redo: "Move" });
  assert.equal(f.owner.restore(), false);
  f.editor.apply(f.editor.request({ kind: "redo" }));
  f.expect(30, [reply("completed", [call("committed"), call("committed")])]);
});

await check(async () => {
  const f = fixture(async function* (id) {
    yield commit("first", move(id, 10));
    yield commit("second", move(id, 20));
  });
  await f.owner.send("Move twice before an editor edit clears Redo");
  assert.equal(f.editor.apply(f.editor.request({ kind: "undo" })).reason, undefined);
  assert.equal(f.editor.apply(f.editor.request(move(f.id, 30))).reason, undefined);
  assert.equal(f.editor.apply(f.editor.request({ kind: "undo" })).reason, undefined);
  assert.equal(f.editor.sync(-1).rows[0].x, 10);
  assert.equal(f.owner.undo(), true, "an abandoned Redo step must not block undo of the remaining reply move");
  assert.equal(f.owner.snapshot().canRestore, false);
  assert.equal(f.owner.restore(), false, "one matching Redo must not partially restore the reply");
  f.expect(0, [reply("completed", [call("undone"), call("undone")])], { redo: "Move" });
});

await check(async () => {
  const f = fixture(async function* (id) {
    yield commit("first", move(id, 10));
    yield commit("second", move(id, 20));
  });
  await f.owner.send("Move twice before the earliest move falls out of Undo");
  const historyLimit = 200;
  for (let i = 1; i < historyLimit; i++) {
    assert.equal(f.editor.apply(f.editor.request(move(f.id, 20 + i))).reason, undefined);
  }
  for (let i = 1; i < historyLimit; i++) {
    assert.equal(f.editor.apply(f.editor.request({ kind: "undo" })).reason, undefined);
  }
  const conversation = [reply("completed", [call("committed"), call("committed")])];
  f.expect(20, conversation, { redo: "Move" });
  assert.equal(f.owner.undo(), false, "reply undo must refuse rather than leave a trimmed move applied");
  f.expect(20, conversation, { redo: "Move" });
});

await check(async () => {
  const proposed = deferred(), proceed = deferred();
  const f = fixture(async function* (id) {
    yield commit("first", move(id, 10));
    yield proposal("second", move(id, 20));
    proposed.resolve();
    await proceed.promise;
    yield { ...commit("second", move(id, 20)), attribution: "ACP" };
  });
  const turn = f.owner.send("Move twice");
  await proposed.promise;
  f.owner.revoke();
  const previewAfterRevoke = f.owner.snapshot().preview;
  proceed.resolve();
  await turn;
  assert.equal(f.editor.sync(-1).rows[0].x, 10, "revoked grant still wrote to the document");
  assert.equal(previewAfterRevoke, null);
  f.expect(10, [reply("revoked", [call("committed"), call("refused", "revoked")])]);
});

await check(async () => {
  const proposed = deferred(), proceed = deferred();
  const f = fixture(async function* (id) {
    yield commit("first", move(id, 10));
    yield proposal("second", move(id, 20));
    proposed.resolve();
    await proceed.promise;
    throw new Error("companion exited with planted first secret");
  });
  const turn = f.owner.send("Move then fail");
  await proposed.promise;
  f.expect(10, [reply("streaming", [call("committed"), call("preview")])],
    { preview: { x: 20, y: 0 } });
  proceed.resolve();
  await turn;
  f.expect(10, [reply("failed", [call("committed"), call("discarded")])],
    { diagnostics: ["stream_failed"] });
  assert.equal(f.requests.length, 1, "failed stream automatically started a new send");
});

await check(async () => {
  const waiting = deferred(), proceed = deferred();
  const f = fixture(async function* (id) {
    yield say("First: planted ");
    waiting.resolve();
    await proceed.promise;
    yield say("first secret");
    yield { type: "diagnostic", text: "Previous: planted first secret" };
    yield commit("first", move(id, 10));
  }, async function* (id) {
    yield say("Current: planted next secret");
    yield { type: "diagnostic", text: "Previous: planted first secret" };
    yield commit("next", move(id, 20));
  });
  const turn = f.owner.send("Move");
  await waiting.promise;
  f.rotate("planted next secret");
  proceed.resolve();
  await turn;
  await f.owner.send("Move farther");
  const snapshot = JSON.stringify(f.owner.snapshot());
  assert.ok(!snapshot.includes("planted first secret") && !snapshot.includes("planted next secret"),
    "replay transcript or diagnostics exposed a planted secret");
  assert.equal(f.requests[0].credential, "planted first secret");
  assert.equal(f.requests[1].credential, "planted next secret");
  assert.notEqual(f.requests[0].credentialRevision, f.requests[1].credentialRevision);
  f.expect(20, [reply("completed", [call("committed")], "First: [redacted]"),
    reply("completed", [call("committed")], "Current: [redacted]")],
    { diagnostics: ["Previous: [redacted]", "Previous: [redacted]"] });
});

await check(async () => {
  const proposed = deferred(), proceed = deferred();
  const shown = document("other");
  const f = fixture(async function* (id) {
    yield proposal("first", move(id, 10));
    proposed.resolve();
    await proceed.promise;
    yield commit("first", move(id, 10));
    yield commit("second", move(id, 20));
  });
  const turn = f.owner.send("Move in the background");
  await proposed.promise;
  f.expect(0, [reply("streaming", [call("preview")])], { visible: shown.editor });
  proceed.resolve();
  await turn;
  f.expect(20, [reply("completed", [call("committed"), call("committed")])]);
  assert.equal(shown.editor.sync(-1).rows[0].x, 0);
});

await check(async () => {
  const proposed = deferred(), proceed = deferred();
  const f = fixture(async function* (id) {
    yield proposal("late", move(id, 10));
    proposed.resolve();
    await proceed.promise;
    yield commit("late", move(id, 10));
  });
  const turn = f.owner.send("Move in the original file");
  await proposed.promise;
  f.session.close();
  const replacement = document("original");
  assert.equal(f.owner.snapshot(replacement.editor).preview, null);
  proceed.resolve();
  await turn;
  assert.equal(f.owner.undo(), false);
  assert.equal(replacement.editor.sync(-1).rows[0].x, 0);
  assert.deepEqual(f.owner.snapshot().conversation[0].calls, [call("refused", "target_changed")]);
});

await check(async () => {
  let freshPreview;
  const f = fixture(async function* (id) {
    yield commit("first", move(id, 10));
  }, async function* (id) {
    yield proposal("replacement", move(id, 20));
    assert.equal(f.owner.snapshot().preview.intent.x, 20);
    assert.equal(f.editor.apply(f.editor.request(move(id, 30))).reason, undefined);
    assert.equal(f.owner.snapshot().preview, null);
    yield commit("replacement", move(id, 20));
    yield commit("replacement", move(id, 20));
  }, async function* (id) {
    // Reuse the refused call ID on a new turn with a different destination.
    yield proposal("replacement", move(id, 40));
    freshPreview = f.owner.snapshot().preview;
    yield commit("replacement", move(id, 40));
    yield commit("replacement", move(id, 40));
  });
  await f.owner.send("Move the card");
  await f.owner.regenerate();
  const turns = [reply("completed", [call("undone")]), reply("completed", [call("refused", "stale")])];
  f.expect(30, turns);
  assert.equal(f.owner.undo(), false);
  const revision = f.editor.sync(-1).revision;
  assert.equal(await f.owner.regenerate(), true);
  assert.equal(f.requests[2].prompt, "Move the card");
  assert.deepEqual(freshPreview, { intent: move(f.id, 40), revision });
  f.expect(40, [...turns, reply("completed", [call("committed")])]);
  assert.equal(f.editor.sync(-1).revision, revision + 1);
  assert.equal(f.owner.undo(), true);
  const undone = [...turns, reply("completed", [call("undone")])];
  f.expect(30, undone, { redo: "Move" });
  assert.equal(f.owner.undo(), false);
  assert.equal(f.editor.sync(-1).revision, revision + 2);
  f.editor.apply(f.editor.request({ kind: "undo" }));
  f.expect(0, undone, { redo: "Move" });
});

await check(async () => {
  const f = fixture(async function* (id) {
    yield proposal("first", move(id, 10));
    f.editor.apply(f.editor.request(move(id, 30)));
    yield commit("second", move(id, 20));
    yield proposal("first", move(id, 15));
    assert.equal(f.owner.snapshot().preview, null);
    yield commit("first", move(id, 15));
  });
  await f.owner.send("Update a stale proposal after another call commits");
  f.expect(20, [reply("completed", [call("refused", "stale"), call("committed")])]);
  assert.equal(f.owner.undo(), true);
  f.expect(30, [reply("completed", [call("refused", "stale"), call("undone")])], { redo: "Move" });
});

await check(async () => {
  const f = fixture(async function* (id) {
    yield proposal("first", move(id, 10));
    yield commit("second", move(id, 20));
    yield commit("first", move(id, 10));
  });
  await f.owner.send("Commit in a different order from the previews");
  f.expect(10, [reply("completed", [call("committed"), call("committed")])]);
  assert.equal(f.owner.undo(), true);
  f.expect(0, [reply("completed", [call("undone"), call("undone")])], { redo: "Move" });
  assert.equal(f.owner.restore(), true);
  f.expect(10, [reply("completed", [call("committed"), call("committed")])]);
});

await check(async () => {
  const turn = x => async function* (id) { yield commit("two", move(id, x)); };
  const f = fixture(turn(10), turn(20));
  await f.owner.send("First move");
  const first = f.editor.undoStep();
  await f.owner.send("Second move");
  const second = f.editor.undoStep();
  f.editor.apply(f.editor.request({ kind: "undo" }));
  f.editor.apply(f.editor.request({ kind: "undo" }));
  assert.equal(f.owner.snapshot().canRestore, false);
  assert.equal(f.owner.restore(), false, "the earlier reply owns the next Move");
  const other = f.session.attach("another agent", "move");
  assert.equal(other.ownsRedoPrefix([first, second]), false);
  assert.equal(other.redoSteps([first, second]), false);
  f.editor.apply(f.editor.request({ kind: "redo" }));
  assert.equal(f.editor.undoStep(), first);
  assert.equal(f.owner.snapshot().canRestore, true);
  f.owner.revoke();
  assert.equal(f.owner.restore(), false);
  f.editor.apply(f.editor.request({ kind: "redo" }));
  assert.equal(f.editor.undoStep(), second);
});

await check(async () => {
  const graph = new SceneGraph(() => crypto.randomUUID());
  const [page] = graph.getPages();
  const parent = graph.createNode("FRAME", page.id, { width: 200, height: 200 });
  const frame = graph.createNode("FRAME", parent.id, { x: 5, width: 50, height: 50 });
  const locked = graph.createNode("FRAME", parent.id, { locked: true });
  const session = bindDocument("nested", graph);
  const agent = session.attach("agent", "move");
  const lockedProposed = deferred(), proposed = deferred(), proposeMove = deferred(), proceed = deferred();
  const intent = move(frame.id, 20);
  const owner = createAgentEdits({
    view: agent,
    resolveCredential: async () => null,
    async *openStream() {
      yield proposal("locked", move(locked.id, 20));
      lockedProposed.resolve();
      await proposeMove.promise;
      yield proposal("nested", intent);
      proposed.resolve();
      await proceed.promise;
      yield commit("nested", intent);
    },
  });
  const turn = owner.send("Move a nested frame");
  await lockedProposed.promise;
  assert.equal(owner.snapshot().preview, null);
  proposeMove.resolve();
  await proposed.promise;
  assert.deepEqual(owner.snapshot().preview?.intent, intent, "movable nested frame has no preview");
  assert.equal(graph.getNode(frame.id).x, 5);
  assert.equal(agent.sync(-1).undo, null);
  proceed.resolve();
  assert.equal(await turn, true);
  assert.equal(graph.getNode(frame.id).x, 20);
  assert.equal(agent.sync(-1).undo, "Move");
  assert.equal(owner.snapshot().preview, null);
  assert.equal(owner.undo(), true);
  assert.equal(graph.getNode(frame.id).x, 5);
});

await check(async () => {
  const f = fixture(async function* () {}, async function* (id) {
    yield commit("bad", move("not-on-page", 20));
    yield commit("no-op", move(id, 0));
    yield commit("conflict", move(id, 10));
    yield commit("conflict", move(id, 20));
  });
  await f.owner.send("No tools");
  f.expect(0, [reply("completed")]);
  assert.equal(f.owner.undo(), false);
  await f.owner.send("Invalid, no-op, and conflicting calls");
  f.expect(10, [reply("completed"), reply("failed",
    [call("refused", "unknown-layer"), call("unchanged"), call("committed")])],
    { diagnostics: ["call_conflict"] });
});

console.log(`PASS 0401 step 5: ${checks} checks, 0 skipped`);
