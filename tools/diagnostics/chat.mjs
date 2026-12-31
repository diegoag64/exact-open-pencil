import assert from "node:assert/strict";
import { events } from "./workspace.mjs";

const failure = { errorName: "AgentTurnError", errorCode: null, message: null, stack: null };

function checkFailure({ id, timestamp, ...event }, attributes = failure) {
  assert.match(id, /^[a-f0-9-]{36}$/);
  assert(Number.isFinite(timestamp));
  assert.deepEqual(event, { name: "chat.failed", category: "ai", level: "error", attributes });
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
    fixture.diagnosticsEnabled.value = false;
    fixture.recordChatFailed(failure);
    return fixture.diagnostics.recent().reverse();
  }, failure);
  assert.equal(log.length, 2);
  checkFailure(log[0], { ...failure, errorName: "AI_APICallError",
    stack: "AI_APICallError: [redacted]\n    at send (chat.js:2:4)" });
  checkFailure(log[1]);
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
      port2.onmessage = ({ data }) => {
        const { id, type } = data;
        if (type === "credential") port2.postMessage({ id, type, credential: "PRIVATE_FIXTURE" });
        if (type === "open") {
          port2.postMessage({ id, type: "event", event: { type: "text", text: "PRIVATE_RESPONSE" } });
          port2.postMessage({ id, type: "event", event: { type: "diagnostic", text: "PRIVATE_DETAIL" } });
          window.finish = outcome => {
            delete window.finish;
            port2.postMessage({ id, type: outcome, message: "PRIVATE_ERROR", code: "PRIVATE_CODE" });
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

  async function fail() {
    await page.waitForFunction(() => !!window.finish);
    await page.evaluate(() => window.finish("error"));
    await expect(status).toHaveText("Failed");
    const turn = chat.getByRole("article").last();
    await expect(turn).toContainText("PRIVATE_PROMPT");
    await expect(turn).toContainText("PRIVATE_RESPONSE");
    await ready.waitFor();
  }

  await design();
  await send();
  await fail();
  const initial = await read(page);
  assert.equal(initial.length, 1);
  checkFailure(initial[0]);
  const settings = await context.newPage();
  await settings.goto(origin);
  await settings.getByTestId("settings-open").click();
  const rows = settings.getByTestId("diagnostics-event");
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText("AI chat failed");
  const toggle = settings.getByTestId("settings-diagnostics");
  await retry.click();
  await expect(status).toHaveText("Streaming");
  await toggle.click();
  await fail();
  assert.deepEqual(await read(page), initial);
  await page.reload();
  await design();
  await send();
  await fail();
  assert.deepEqual(await read(page), initial);
  await toggle.click();

  // A fresh snapshot of an old failure must not record it on re-enable.
  await page.evaluate(() => {
    window.previous = workspace.tabs.get(workspace.active).agent;
    workspace.agentControl(workspace.active, "snapshot");
  });
  await page.waitForFunction(() => workspace.tabs.get(workspace.active).agent !== window.previous);
  await retry.click();
  await page.waitForFunction(() => !!window.finish);
  await chat.getByRole("button", { name: "Stop" }).click();
  await expect(status).toHaveText("Stopped");
  await page.evaluate(() => window.finish("error"));
  await retry.click();
  await page.waitForFunction(() => !!window.finish);
  await page.evaluate(() => window.finish("done"));
  await expect(status).toHaveText("Completed");
  assert.deepEqual(await read(page), initial);
  await retry.click();
  await fail();
  const recorded = await read(page);
  assert.equal(recorded.length, 2);
  assert.deepEqual(recorded[0], initial[0]);
  checkFailure(recorded[1]);
  await expect(rows).toHaveCount(2);
  await rows.first().press("Enter");
  const fields = settings.getByTestId("diagnostics-fields");
  await expect(fields).toHaveText("errorName: AgentTurnError");
  if (capture) {
    await fields.evaluate(element => element.scrollIntoView({ block: "center" }));
    await settings.screenshot({ path: capture });
  }
}
