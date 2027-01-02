import assert from "node:assert/strict";
import { events } from "./workspace.mjs";

const failure = { errorName: "AgentTurnError", errorCode: null, message: null, stack: null };

function checkEvent({ id, timestamp, ...event }, name, attributes, level = name === "chat.failed" ? "error" : "info") {
  assert.match(id, /^[a-f0-9-]{36}$/);
  assert(Number.isFinite(timestamp));
  assert.deepEqual(event, { name, category: "ai", level, attributes });
}

export async function checkReferenceChat(page) {
  const log = await page.evaluate(async failure => {
    await fixture.diagnostics.clear();
    fixture.diagnosticsEnabled.value = true;
    const prompt = "PRIVATE_PROMPT", response = "PRIVATE_RESPONSE";
    const error = Object.assign(Error(prompt + " " + response), {
      name: "AI_APICallError", responseBody: response,
      stack: "AI_APICallError: " + prompt + " " + response + "\n    at send (chat.js:2:4)",
    });
    fixture.recordChatFailed(fixture.diagnosticErrorDetails(error));
    fixture.recordChatFailed({ ...failure, prompt, response });
    fixture.recordChatStopped();
    fixture.recordChatCompleted({ finishReason: null, prompt, response });
    fixture.recordChatCompleted({ finishReason: "stop" });
    fixture.diagnosticsEnabled.value = false;
    fixture.recordChatFailed(failure);
    fixture.recordChatStopped();
    fixture.recordChatCompleted({ finishReason: null });
    return fixture.diagnostics.recent().reverse();
  }, failure);
  assert.equal(log.length, 5);
  checkEvent(log[0], "chat.failed", { ...failure, errorName: "AI_APICallError",
    stack: "AI_APICallError: [redacted]\n    at send (chat.js:2:4)" });
  checkEvent(log[1], "chat.failed", failure);
  checkEvent(log[2], "chat.stopped", {});
  checkEvent(log[3], "chat.completed", { finishReason: null });
  checkEvent(log[4], "chat.completed", { finishReason: "stop" });

  const tools = await page.evaluate(async () => {
    await fixture.diagnostics.clear();
    fixture.diagnosticsEnabled.value = true;
    const call = { tool: "move", durationMs: 12, mutates: true, failed: true,
      args: "PRIVATE_ARGUMENT", result: "PRIVATE_RESULT" };
    fixture.recordToolCompleted({ ...call, failed: false });
    fixture.recordToolCompleted(call);
    fixture.recordToolCompleted(call, {}, Error("PRIVATE_NODE"));
    fixture.recordToolCompleted(call, {}, TypeError("Failed to fetch"));
    const bug = TypeError("stops.map is not a function");
    bug.stack = "TypeError: stops.map is not a function";
    fixture.recordToolCompleted(call, {}, bug);
    fixture.diagnosticsEnabled.value = false;
    fixture.recordToolCompleted(call);
    return fixture.diagnostics.recent().reverse();
  });
  const call = { tool: "move", durationMs: 12, mutates: true, failed: true };
  assert.equal(tools.length, 5);
  checkEvent(tools[0], "tool.completed", { ...call, failed: false });
  checkEvent(tools[1], "tool.completed", call, "warning");
  checkEvent(tools[2], "tool.completed", { ...call, errorName: "Error" }, "warning");
  checkEvent(tools[3], "tool.completed", { ...call, errorName: "TypeError" }, "warning");
  checkEvent(tools[4], "tool.completed", { ...call, errorName: "TypeError",
    message: "stops.map is not a function", stack: "TypeError: stops.map is not a function" }, "error");

  // Compare the worker classifier with the pinned levels, including exceptions
  // that an offline provider cannot cause directly through the move protocol.
  const classified = await page.evaluate(call => [
    Object.assign(Error("PRIVATE_NODE"), { name: "PRIVATE_NAME" }), TypeError("Failed to fetch"),
    TypeError("PRIVATE_MESSAGE"), RangeError("PRIVATE_RANGE"), ReferenceError("PRIVATE_REF"), "PRIVATE_VALUE",
  ].map(cause => fixture.editDiagnostic({ ...call, cause, args: "PRIVATE_ARGS", result: "PRIVATE_RESULT" })), call);
  const names = ["Error", "TypeError", "TypeError", "RangeError", "ReferenceError", "UnknownError"];
  const levels = [tools[2].level, tools[3].level, tools[4].level, "error", "error", "warning"];
  assert.deepEqual(classified, names.map((errorName, i) => ({ level: levels[i], attributes: { ...call, errorName } })));
  for (const tool of ["resize", "update_node"]) {
    const result = await page.evaluate(call => fixture.editDiagnostic({
      ...call, cause: RangeError("PRIVATE_SIZE"), args: "PRIVATE_ARGS",
    }), { ...call, tool });
    assert.deepEqual(result, { level: "error", attributes: { ...call, tool, errorName: "RangeError" } });
  }
}

async function read(page) {
  await page.evaluate(() => navigator.locks.request("open-pencil-diagnostics", () => {}));
  const log = await events(page);
  assert.doesNotMatch(JSON.stringify(log), /PRIVATE_/);
  return log;
}

export async function exerciseChat(context, origin, expect, capture, toolCapture) {
  const page = await context.newPage();
  const module = page.waitForResponse(/\/exact-pkg\/local\/workspace\/[a-f0-9]+\/index\.mjs$/);
  await page.goto(origin);
  await page.getByTestId("welcome-skip").click();
  const url = (await module).url();
  const chat = page.getByRole("region", { name: "Chat" });
  const status = chat.getByRole("status");
  const retry = chat.getByRole("button", { name: "Regenerate" });
  const ready = page.locator('[data-revision="0"][aria-busy="false"]');

  async function design() {
    // Capture the published workspace instance on the next command. Exercise
    // its own listener and worker, with only the far end of the port doubled.
    await page.evaluate(async url => {
      const { roster } = await import(url);
      const proto = roster["drawing-view"].view.prototype;
      const command = proto.command;
      proto.command = function (...args) {
        proto.command = command;
        window.workspace = this;
        return command.apply(this, args);
      };
    }, url);
    await page.getByTestId("home-new-design").click();
    await ready.waitFor();
    assert.equal(await page.evaluate(() => {
      const { port1, port2 } = new MessageChannel();
      let previousId;
      port2.onmessage = ({ data }) => {
        const { id, type } = data;
        if (type === "credential") port2.postMessage({ id, type, credential: "PRIVATE_FIXTURE" });
        if (type === "open") {
          // The retry is live. Deliver stale text and both terminal messages
          // before its response so the same port guarantees their order.
          if (previousId !== undefined) {
            port2.postMessage({ id: previousId, type: "event", event: { type: "commit", callId: "PRIVATE_LATE" } });
            port2.postMessage({ id: previousId, type: "event", event: { type: "text", text: "PRIVATE_LATE" } });
            port2.postMessage({ id: previousId, type: "done" });
            port2.postMessage({ id: previousId, type: "error" });
          }
          previousId = id;
          window.tool = (type, callId, intent) => port2.postMessage({ id, type: "event",
            event: { type, callId, intent, tool: "PRIVATE_TOOL", args: "PRIVATE_ARGUMENT",
              result: "PRIVATE_RESULT", error: "PRIVATE_ERROR", cause: TypeError("PRIVATE_CAUSE") } });
          port2.postMessage({ id, type: "event", event: { type: "text", text: "PRIVATE_RESPONSE" } });
          port2.postMessage({ id, type: "event", event: { type: "diagnostic", text: "PRIVATE_DETAIL" } });
          window.finish = outcome => {
            delete window.finish;
            if (outcome === "Stopped") return;
            port2.postMessage({ id, type: outcome === "Failed" ? "error" : "done",
              message: "PRIVATE_ERROR", code: "PRIVATE_CODE", finishReason: "PRIVATE_REASON" });
          };
        }
      };
      return workspace.attachAgentPort(workspace.active, port1);
    }), true);
    await expect(status).toHaveText("Ready");
  }

  async function send() {
    const input = chat.getByRole("textbox", { name: "Message" });
    await input.fill("PRIVATE_PROMPT");
    await input.press("Enter");
  }

  async function finish(outcome) {
    await page.waitForFunction(() => !!window.finish);
    await page.evaluate(outcome => window.finish(outcome), outcome);
    if (outcome === "Stopped") await chat.getByRole("button", { name: "Stop" }).click();
    await expect(status).toHaveText(outcome);
    const turn = chat.getByRole("article").last();
    await expect(turn).toContainText("PRIVATE_PROMPT");
    if (outcome !== "Stopped") await expect(turn).toContainText("PRIVATE_RESPONSE");
    await expect(chat).not.toContainText("PRIVATE_LATE");
    await ready.waitFor();
  }

  async function snapshot() {
    await page.evaluate(() => {
      window.previous = workspace.tabs.get(workspace.active).agent;
      workspace.agentControl(workspace.active, "snapshot");
    });
    await page.waitForFunction(() => workspace.tabs.get(workspace.active).agent !== window.previous);
  }

  async function refused() {
    await page.waitForFunction(() => !!window.finish);
    await page.evaluate(() => window.tool("commit", "PRIVATE_CALL",
      { kind: "move", id: "PRIVATE_MISSING", x: 123, y: 80 }));
    await expect(chat.getByRole("article").last()).toContainText("Move · Refused");
  }

  await design();
  await send();
  await finish("Failed");
  const initial = await read(page);
  assert.equal(initial.length, 1);
  checkEvent(initial[0], "chat.failed", failure);
  const settings = await context.newPage();
  await settings.goto(origin);
  await settings.getByTestId("settings-open").click();
  const rows = settings.getByTestId("diagnostics-event");
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText("AI chat failed");
  const toggle = settings.getByTestId("settings-diagnostics");
  for (const outcome of ["Failed", "Stopped", "Completed"]) {
    await retry.click();
    await expect(status).toHaveText("Streaming");
    await toggle.click();
    await refused();
    await finish(outcome);
    assert.deepEqual(await read(page), initial);
    await toggle.click();
    // Re-enabling must not backfill a suppressed turn.
    await snapshot();
    assert.deepEqual(await read(page), initial);
  }
  await toggle.click();
  await page.reload();
  await design();
  await send();
  await refused();
  await finish("Completed");
  await retry.click();
  await finish("Stopped");
  await retry.click();
  await finish("Failed");
  assert.deepEqual(await read(page), initial);
  await toggle.click();

  await retry.click();
  await finish("Stopped");
  await snapshot();
  const stopped = await read(page);
  assert.equal(stopped.length, 2);
  assert.deepEqual(stopped[0], initial[0]);
  checkEvent(stopped[1], "chat.stopped", {});
  await retry.click();
  await finish("Completed");
  await snapshot();
  const completed = await read(page);
  assert.equal(completed.length, 3);
  assert.deepEqual(completed.slice(0, 2), stopped);
  checkEvent(completed[2], "chat.completed", { finishReason: null });
  await retry.click();
  await finish("Failed");
  await snapshot();
  const recorded = await read(page);
  assert.equal(recorded.length, 4);
  assert.deepEqual(recorded.slice(0, 3), completed);
  checkEvent(recorded[3], "chat.failed", failure);
  await expect(rows).toHaveCount(4);
  await expect(rows.nth(1)).toContainText("AI chat completed");
  await expect(rows.nth(2)).toContainText("AI chat stopped");
  await rows.first().press("Enter");
  const fields = settings.getByTestId("diagnostics-fields");
  await expect(fields).toHaveText("errorName: AgentTurnError");
  if (capture) {
    await fields.evaluate(element => element.scrollIntoView({ block: "center" }));
    await settings.screenshot({ path: capture });
  }

  // Exercise the real document session, including duplicate deliveries,
  // a no-op and a second call using an ID suppressed in a previous turn.
  await page.evaluate(() => workspace.apply({ kind: "create", name: "PRIVATE_LAYER",
    x: 40, y: 40, width: 120, height: 80 }));
  const board = page.locator('[data-page][aria-busy="false"]');
  await expect(board).toHaveAttribute("data-revision", "1");
  await retry.click();
  await page.waitForFunction(() => !!window.finish);
  await page.evaluate(() => {
    const id = workspace.tabs.get(workspace.active).state.rows[0].id;
    window.move = { kind: "move", id, x: 180, y: 80 };
    window.tool("preview", "PRIVATE_MOVE", window.move);
  });
  const turn = chat.getByRole("article").last();
  await expect(turn).toContainText("Move · Preview");
  assert.deepEqual(await read(page), recorded);
  await page.evaluate(() => {
    window.tool("commit", "PRIVATE_MOVE", window.move);
    window.tool("commit", "PRIVATE_MOVE", window.move);
  });
  await expect(turn).toContainText("Move · Committed");
  await expect(board).toHaveAttribute("data-revision", "2");
  await page.evaluate(() => window.tool("commit", "PRIVATE_NO_CHANGE", window.move));
  await expect(turn).toContainText("Move · Unchanged");
  await refused();
  await page.evaluate(() => {
    window.tool("commit", "PRIVATE_CALL", { kind: "move", id: "PRIVATE_MISSING", x: 123, y: 80 });
    window.tool("preview", "PRIVATE_DISCARD", window.move);
  });
  await expect(turn).toContainText("Move · Preview");
  await snapshot();
  const moved = await read(page);
  assert.equal(moved.length, recorded.length + 3);
  assert.deepEqual(moved.slice(0, recorded.length), recorded);
  for (const [index, event] of moved.slice(-3).entries()) {
    const failed = index === 2;
    const { durationMs } = event.attributes;
    assert.ok(Number.isSafeInteger(durationMs) && durationMs >= 0);
    checkEvent(event, "tool.completed", { tool: "move", durationMs, mutates: true, failed },
      failed ? "warning" : "info");
  }
  await expect(rows).toHaveCount(moved.length);
  await expect(rows.first()).toContainText("Tool failed: move");
  await expect(rows.nth(1)).toContainText("Tool: move");
  await rows.first().press("Enter");
  await expect(fields).toHaveText(`tool: move · durationMs: ${moved.at(-1).attributes.durationMs} · mutates: true · failed: true`);
  if (toolCapture) {
    await fields.evaluate(element => element.scrollIntoView({ block: "center" }));
    await settings.screenshot({ path: toolCapture });
  }
  await chat.getByRole("button", { name: "Stop" }).click();
  await expect(turn).toContainText("Move · Discarded");
  await chat.getByRole("button", { name: "Undo reply" }).click();
  await expect(turn).toContainText("Move · Undone");
  await chat.getByRole("button", { name: "Restore reply" }).click();
  await expect(turn).toContainText("Move · Committed");
  await expect(board).toHaveAttribute("data-revision", "4");
  await snapshot();
  const restored = await read(page);
  assert.equal(restored.length, moved.length + 1);
  assert.deepEqual(restored.slice(0, -1), moved);
  checkEvent(restored.at(-1), "chat.stopped", {});
}
