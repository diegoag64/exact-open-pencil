import assert from "node:assert/strict";
import { events } from "./workspace.mjs";

const failure = { errorName: "AgentTurnError", errorCode: null, message: null, stack: null };

function checkEvent({ id, timestamp, ...event }, name, attributes) {
  assert.match(id, /^[a-f0-9-]{36}$/);
  assert(Number.isFinite(timestamp));
  const level = name === "chat.failed" ? "error" : "info";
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
}

async function read(page) {
  await page.evaluate(() => navigator.locks.request("open-pencil-diagnostics", () => {}));
  const log = await events(page);
  assert.doesNotMatch(JSON.stringify(log), /PRIVATE_/);
  return log;
}

export async function exerciseChat(context, origin, expect, capture) {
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
            port2.postMessage({ id: previousId, type: "event", event: { type: "text", text: "PRIVATE_LATE" } });
            port2.postMessage({ id: previousId, type: "done" });
            port2.postMessage({ id: previousId, type: "error" });
          }
          previousId = id;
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
}
