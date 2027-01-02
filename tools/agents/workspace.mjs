import assert from "node:assert/strict";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";

const [source, dist, capture] = process.argv.slice(2);
const { chromium, webkit, expect } = await import(pathToFileURL(join(source, "node_modules/@playwright/test/index.mjs")));
const mime = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".wasm": "application/wasm" };
const server = createServer(async (req, res) => {
  const path = new URL(req.url, "http://localhost").pathname;
  try {
    const file = resolve(dist, path === "/" ? "index.html" : "." + path);
    if (!file.startsWith(dist + sep)) return res.writeHead(404).end();
    const bytes = await readFile(file);
    res.writeHead(200, { "Content-Type": mime[extname(file)] ?? "application/octet-stream" }).end(bytes);
  } catch {
    res.writeHead(404).end();
  }
});

const secret = "planted provider secret";
const rotated = "rotated provider secret";

async function run(engine, origin) {
  const browser = await engine.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    page.on("console", message => { if (message.type() === "error") errors.push(message.text()); });
    await page.route("**/*", route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
    await page.goto(origin);
    const byId = id => page.getByTestId(id);
    const board = page.locator('[data-page][data-revision][aria-busy="false"]');
    const selected = page.locator('[data-testid^="tab-"][aria-pressed="true"]');
    const activeId = async () => (await selected.getAttribute("data-testid")).slice(4);
    const checkRevision = revision => expect(board).toHaveAttribute("data-revision", String(revision));
    const projection = id => page.evaluate(id => window.testAutomationProjection(id), id);
    const card = async id => (await projection(id)).rows[0];

    async function design() {
      await byId("home-new-design").click();
      await checkRevision(0);
      const id = await activeId();
      await page.evaluate(() => window.testCreate({ kind: "create", name: "Card", x: 40, y: 40, width: 120, height: 80 }));
      await checkRevision(1);
      return { id, layer: (await card(id)).id };
    }

    // The provider double answers from the page, on the far side of the port.
    async function attach(key, id) {
      assert.equal(await page.evaluate(({ key, id }) => {
        const { port1, port2 } = new MessageChannel();
        const received = [];
        port2.onmessage = ({ data }) => received.push(data);
        (window.providers ??= {})[key] = { port: port2, received, read: 0 };
        return window.testAttachAgent(id, port1);
      }, { key, id }), true);
    }
    const next = async (key, type) => {
      await page.waitForFunction(key => window.providers[key].received.length > window.providers[key].read, key);
      const message = await page.evaluate(key => {
        const provider = window.providers[key];
        return provider.received[provider.read++];
      }, key);
      assert.equal(message.type, type);
      return message;
    };
    const reply = (key, message) => page.evaluate(({ key, message }) => window.providers[key].port.postMessage(message),
      { key, message });
    const credentials = { A: secret, B: secret, D: secret, G: secret, H: secret, I: secret, J: secret,
      K: secret, L: secret, M: secret, N: secret, O: secret, P: secret, Q: secret, R: secret, S: secret, nested: secret };
    async function turn(key) {
      const { id } = await next(key, "credential");
      return resolveLookup(key, id);
    }
    async function resolveLookup(key, id) {
      const credential = credentials[key];
      await reply(key, { id, type: "credential", credential });
      const open = await next(key, "open");
      assert.equal(open.id, id);
      assert.ok(open.credential === credential, "Wrong credential for this request");
      assert.equal(open.credentialRevision, credential === rotated ? 1 : 0);
      const event = event => reply(key, { id, type: "event", event });
      return {
        open,
        preview: (callId, intent) => event({ type: "preview", callId, intent }),
        commit: (callId, intent) => event({ type: "commit", callId, intent }),
        say: text => event({ type: "text", text }),
        done: () => reply(key, { id, type: "done" }),
      };
    }
    const control = async (id, action, prompt) => assert.equal(
      await page.evaluate(({ id, action, prompt }) => window.testAgentControl(id, action, prompt), { id, action, prompt }), true);
    const state = id => page.evaluate(id => window.testAgentState(id), id);
    const turnsOf = snapshot => snapshot.conversation.map(turn => ({
      state: turn.state, calls: turn.calls.map(call => call.state),
    }));
    const settled = async (id, count) => {
      await page.waitForFunction(({ id, count }) => {
        const turns = window.testAgentState(id)?.conversation;
        return turns?.length === count && turns.at(-1).state !== "streaming";
      }, { id, count });
      const snapshot = await state(id);
      const published = JSON.stringify(snapshot);
      assert.ok(!published.includes(secret) && !published.includes(rotated), "Credential in workspace state");
      return turnsOf(snapshot);
    };
    const shot = name => page.screenshot({ path: join(capture, engine.name() + "-" + name + ".png") });

    await byId("welcome-skip").click();
    const a = await design();
    await byId("tabbar-new").click();
    const b = await design();
    await byId("tab-" + a.id).click();
    await checkRevision(1);
    const move = (tab, x, y = 40) => ({ kind: "move", id: tab.layer, x, y });

    const chat = page.getByRole("region", { name: "Chat", exact: true });
    const prompt = chat.getByRole("textbox", { name: "Message" });
    const button = name => chat.getByRole("button", { name, exact: true });
    const previewPixels = () => panes.evaluate(canvas => {
      const { data } = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height);
      let pixels = 0;
      for (let i = 0; i < data.length; i += 4)
        if (data[i] === 124 && data[i + 1] === 58 && data[i + 2] === 237) pixels++;
      return pixels;
    });
    await expect(chat).toHaveCount(0);
    await attach("A", a.id);
    await expect(chat).toBeVisible();
    const collaboration = await page.getByRole("group", { name: "Collaboration" }).boundingBox();
    assert.ok(collaboration.x + collaboration.width <= (await chat.boundingBox()).x,
      "Collaboration controls cover the chat header");
    // Replace the pane that was in view when the provider attached.
    const panes = page.locator("canvas[tabindex]:visible");
    await page.evaluate(() => window.testCommand("splitRight"));
    await expect(panes).toHaveCount(2);
    await page.evaluate(() => window.testCommand("closePane", { index: 0 }));
    await expect(panes).toHaveCount(1);
    await checkRevision(1);
    await prompt.fill("  ");
    await expect(button("Send")).toBeDisabled();
    await prompt.fill("Move the card");
    await prompt.press("Shift+Enter");
    await prompt.pressSequentially("to the right");
    await expect(prompt).toHaveValue("Move the card\nto the right");
    await prompt.press("Enter");
    let current = await turn("A");
    assert.equal(current.open.prompt, "Move the card\nto the right");
    await expect(prompt).toHaveValue("");
    await expect(prompt).toBeFocused();
    await expect(button("Stop")).toBeEnabled();
    await current.say("Moved <b>Card</b> with planted ");
    await current.preview("first", move(a, 240, 160));
    await page.waitForFunction(id => window.testAgentState(id)?.preview, a.id);
    await expect(chat).toContainText("Preview");
    await expect(chat).not.toContainText("planted");
    await expect.poll(previewPixels).toBeGreaterThan(100);
    await checkRevision(1);
    assert.equal((await card(a.id)).x, 40);
    await shot("before");
    await current.commit("first", move(a, 240, 160));
    await current.say("provider secret");
    await current.done();
    assert.deepEqual(await settled(a.id, 1), [{ state: "completed", calls: ["committed"] }]);
    await checkRevision(2);
    assert.deepEqual([(await card(a.id)).x, (await card(a.id)).y], [240, 160]);
    await expect(chat).toContainText("Moved <b>Card</b> with [redacted]");
    await expect(chat).toContainText("Completed");
    assert.equal(await previewPixels(), 0);
    await expect(board).toHaveAttribute("data-dirty", "true");
    await shot("moved");
    console.log("Chat preview left x=40 at revision 1; commit refreshed the canvas to x=240 at revision 2");

    await button("Undo reply").click();
    await checkRevision(3);
    await expect(chat).toContainText("Undone");
    assert.equal((await card(a.id)).x, 40);
    await shot("undone");
    console.log("Undo: agent control restored x=40 at revision 3");

    await prompt.fill("Draft for A");
    await button("Regenerate").click();
    current = await turn("A");
    assert.equal(current.open.prompt, "Move the card\nto the right");
    await current.preview("first", move(a, 240));
    await expect.poll(previewPixels).toBeGreaterThan(100);
    await byId("tab-" + b.id).click();
    await checkRevision(1);
    await expect(chat).toHaveCount(0);
    assert.equal(await previewPixels(), 0);
    await current.commit("first", move(a, 300));
    await current.done();
    assert.deepEqual((await settled(a.id, 2)).at(-1), { state: "completed", calls: ["committed"] });
    await page.waitForFunction(id => window.testAutomationProjection(id).rows[0].x === 300, a.id);
    assert.equal((await card(b.id)).x, 40);
    await checkRevision(1);
    await byId("tab-" + a.id).click();
    await checkRevision(4);
    await expect(prompt).toHaveValue("Draft for A");
    console.log("Switch tabs mid-stream: parked document moved to x=300; visible document unchanged");

    await button("Send").click();
    current = await turn("A");
    assert.equal(current.open.prompt, "Draft for A");
    await button("Revoke access").click();
    await next("A", "abort");
    await expect(chat).toContainText("Access revoked");
    await expect(prompt).toBeDisabled();
    await current.commit("late", move(a, 500));
    await control(a.id, "send", "Refused");
    assert.deepEqual((await settled(a.id, 3)).at(-1), { state: "revoked", calls: [] });
    await checkRevision(4);
    assert.equal((await card(a.id)).x, 300);
    console.log("Revoke mid-stream: provider aborted; late commit and new prompt wrote nothing");

    await byId("tab-" + b.id).click();
    await checkRevision(1);
    await attach("B", b.id);
    await expect(prompt).toHaveValue("");
    await prompt.fill("Stop after one move");
    await button("Send").click();
    current = await turn("B");
    await current.commit("first", move(b, 80));
    await checkRevision(2);
    await current.preview("second", move(b, 240));
    await expect.poll(previewPixels).toBeGreaterThan(100);
    await button("Stop").click();
    await next("B", "abort");
    await current.commit("second", move(b, 240));
    await expect(chat).toContainText("Stopped");
    await expect(chat).toContainText("Discarded");
    await expect.poll(previewPixels).toBe(0);
    assert.equal((await card(b.id)).x, 80);
    await checkRevision(2);
    await button("Undo reply").click();
    await checkRevision(3);
    assert.equal((await card(b.id)).x, 40);

    await button("Regenerate").click();
    current = await turn("B");
    await current.preview("replacement", move(b, 240));
    await expect.poll(previewPixels).toBeGreaterThan(100);
    const x = page.getByRole("spinbutton", { name: "X", exact: true });
    await x.fill("96");
    await x.press("Enter");
    await checkRevision(4);
    await expect.poll(previewPixels).toBe(0);
    await current.commit("replacement", move(b, 240));
    await current.done();
    assert.deepEqual((await settled(b.id, 2)).at(-1), { state: "completed", calls: ["refused"] });
    await expect(chat).toContainText("Move · Refused · Stale");
    await expect(button("Undo reply")).toHaveCount(0);
    await checkRevision(4);
    assert.equal((await card(b.id)).x, 96);
    await shot("stale-refused");

    await button("Regenerate").click();
    current = await turn("B");
    assert.equal(current.open.prompt, "Stop after one move");
    const fresh = move(b, 320, 160);
    await current.preview("replacement", fresh);
    const latest = chat.getByRole("article").last();
    await expect(latest).toContainText("Preview at X 320, Y 160");
    await expect.poll(previewPixels).toBeGreaterThan(100);
    await checkRevision(4);
    assert.equal((await state(b.id)).preview.revision, 4);
    assert.equal((await card(b.id)).x, 96);
    await shot("fresh-preview");
    await current.commit("replacement", fresh);
    await current.commit("replacement", fresh);
    await current.done();
    assert.deepEqual((await settled(b.id, 3)).slice(-2), [
      { state: "completed", calls: ["refused"] },
      { state: "completed", calls: ["committed"] },
    ]);
    await checkRevision(5);
    await expect.poll(previewPixels).toBe(0);
    await expect(latest).toContainText("Move · Committed");
    await expect(button("Undo reply")).toBeEnabled();
    await expect(x).toHaveValue("320");
    assert.deepEqual([(await card(b.id)).x, (await card(b.id)).y], [320, 160]);
    await shot("fresh-commit");
    await button("Undo reply").click();
    await checkRevision(6);
    await expect(latest).toContainText("Move · Undone");
    await expect(chat).toContainText("Move · Refused · Stale");
    await expect(button("Undo reply")).toHaveCount(0);
    await expect(x).toHaveValue("96");
    assert.deepEqual([(await card(b.id)).x, (await card(b.id)).y], [96, 40]);
    assert.equal((await card(a.id)).x, 300);
    await shot("fresh-undo");

    const abandoned = move(b, 240, 160);
    const discarded = { state: "stopped", calls: ["discarded"] };
    async function previewRetry(revision) {
      await button("Regenerate").click();
      const retry = await turn("B");
      assert.equal(retry.open.prompt, current.open.prompt);
      await retry.preview("replacement", abandoned);
      await expect(latest).toContainText("Preview at X 240, Y 160");
      await expect.poll(previewPixels).toBeGreaterThan(100);
      await checkRevision(revision);
      return retry;
    }

    async function stopRetry(retry, revision, count, prefix) {
      await shot(prefix + "-preview");
      await button("Stop").click();
      assert.equal((await next("B", "abort")).id, retry.open.id);
      assert.deepEqual((await settled(b.id, count)).at(-1), discarded);
      await expect(latest).toContainText("Move · Discarded");
      await expect(button("Undo reply")).toHaveCount(0);
      await expect.poll(previewPixels).toBe(0);
      await checkRevision(revision);
      assert.equal((await card(b.id)).x, 96);
      await shot(prefix + "-stopped");
    }

    async function observeCommit(key, request, callId, intent, revision) {
      const id = request.open.id;
      await reply(key, { id, type: "event", witness: true, event: { type: "commit", callId, intent } });
      assert.deepEqual(await next(key, "observed"), { type: "observed", id, callId, x: intent.x, revision });
    }

    async function deliverLate(request, intent, expected) {
      await observeCommit("B", request, "replacement", intent, expected.revision);
      await checkRevision(expected.revision);
      assert.deepEqual(await projection(b.id), expected);
      assert.equal((await card(a.id)).x, 300);
    }

    const stopped = await previewRetry(6);
    const beforeRotation = await projection(b.id);
    // Wait for the worker to publish the rotation before clicking Stop.
    const before = await page.evaluateHandle(id => window.testAgentState(id), b.id);
    credentials.B = rotated;
    await control(b.id, "rotateCredential");
    await page.waitForFunction(({ id, before }) => window.testAgentState(id) !== before, { id: b.id, before });
    assert.deepEqual(await state(b.id), await before.jsonValue());
    await before.dispose();
    assert.deepEqual(await projection(b.id), beforeRotation);
    await expect(button("Stop")).toBeEnabled();
    await expect.poll(previewPixels).toBeGreaterThan(100);
    await checkRevision(6);
    await stopRetry(stopped, 6, 4, "retry");

    // Stop again before the provider answers. All lookups share the same port.
    const opened = () => page.evaluate(() => window.providers.B.received
      .filter(message => message.type === "open").map(message => message.id));
    const beforeLookups = await opened();
    await button("Regenerate").click();
    const pending = await next("B", "credential");
    assert.notEqual(pending.id, stopped.open.id);
    await button("Stop").click();
    assert.equal((await next("B", "abort")).id, pending.id);
    const stoppedLookup = { state: "stopped", calls: [] };
    assert.deepEqual((await settled(b.id, 5)).at(-1), stoppedLookup);
    await expect(latest).toContainText("Stopped");
    await button("Regenerate").click();
    const lookup = await next("B", "credential");
    assert.notEqual(lookup.id, pending.id);
    assert.notEqual(lookup.id, stopped.open.id);
    async function lateCredential(id) {
      await reply("B", { type: "credential", id, credential: secret, witness: true });
      assert.deepEqual(await next("B", "observed"), { type: "observed", id, revision: 6 });
      assert.deepEqual(await opened(), beforeLookups);
      assert.deepEqual(await projection(b.id), beforeRotation);
      await expect.poll(previewPixels).toBe(0);
    }
    await lateCredential(pending.id);
    await expect(button("Stop")).toBeVisible();
    const waiting = await state(b.id);
    assert.equal(waiting.conversation.at(-1).state, "streaming");
    assert.deepEqual(waiting.conversation.at(-1).calls, []);
    assert.equal(waiting.preview, null);
    await expect(button("Stop")).toBeEnabled();
    await shot("lookup-late");

    // The live lookup fails before open. Its late success must leave Regenerate available.
    await reply("B", { type: "error", id: lookup.id });
    const failedLookup = { state: "failed", calls: [] };
    assert.deepEqual((await settled(b.id, 6)).at(-1), failedLookup);
    await expect(latest).toContainText("Failed");
    const failure = await state(b.id);
    assert.deepEqual([failure.canUndo, failure.preview], [false, null]);
    assert.deepEqual(await opened(), beforeLookups);
    await lateCredential(lookup.id);
    assert.deepEqual(await state(b.id), failure);
    await expect(chat.getByRole("status")).toHaveText("Failed");
    await expect(button("Stop")).toHaveCount(0);
    await expect(button("Undo reply")).toHaveCount(0);
    await expect(button("Regenerate")).toBeEnabled();
    await shot("lookup-failed-late");

    await button("Regenerate").click();
    const replacement = await next("B", "credential");
    assert.notEqual(replacement.id, lookup.id);
    assert.notEqual(replacement.id, pending.id);
    // Replay the failed ID with a live lookup waiting on this same port.
    await lateCredential(lookup.id);
    await expect(chat.getByRole("status")).toHaveText("Streaming");
    await expect(button("Stop")).toBeEnabled();
    await expect(button("Undo reply")).toHaveCount(0);
    const retry = await state(b.id);
    assert.deepEqual(retry.conversation.slice(0, -1), failure.conversation);
    const pendingTurn = retry.conversation.at(-1);
    assert.deepEqual([pendingTurn.state, pendingTurn.calls, retry.canUndo, retry.preview], ["streaming", [], false, null]);
    await shot("lookup-retry-late");

    const live = await resolveLookup("B", replacement.id);
    assert.notEqual(live.open.id, stopped.open.id);
    assert.equal(live.open.prompt, stopped.open.prompt);
    await live.preview("replacement", move(b, 300, 160));
    await expect(latest).toContainText("Preview at X 300, Y 160");
    await deliverLate(stopped, abandoned, beforeRotation);
    assert.equal((await state(b.id)).preview.intent.x, 300);
    await live.say(`Previous ${secret}, current ${rotated}`);
    // Observe a later message on this port before allowing the live commit.
    await live.preview("replacement", fresh);
    await expect(latest).toContainText("Preview at X 320, Y 160");
    await expect.poll(previewPixels).toBeGreaterThan(100);
    await checkRevision(6);
    assert.equal((await state(b.id)).preview.revision, 6);
    await expect(button("Undo reply")).toHaveCount(0);
    assert.equal((await card(b.id)).x, 96);
    await shot("retry-late");
    await live.commit("replacement", fresh);
    await live.commit("replacement", fresh);
    await live.done();
    assert.deepEqual((await settled(b.id, 7)).slice(-4), [
      discarded, stoppedLookup, failedLookup, { state: "completed", calls: ["committed"] },
    ]);
    assert.deepEqual(await opened(), [...beforeLookups, replacement.id]);
    await checkRevision(7);
    await expect(latest).toContainText("Previous [redacted], current [redacted]");
    await expect.poll(previewPixels).toBe(0);
    await expect(x).toHaveValue("320");
    assert.deepEqual([(await card(b.id)).x, (await card(b.id)).y], [320, 160]);
    await shot("retry-committed");
    await button("Undo reply").click();
    await checkRevision(8);
    await expect(latest).toContainText("Move · Undone");
    assert.deepEqual((await state(b.id)).conversation.at(-2), failure.conversation.at(-1));
    await expect(button("Undo reply")).toHaveCount(0);
    assert.deepEqual([(await card(b.id)).x, (await card(b.id)).y], [96, 40]);
    assert.equal((await card(a.id)).x, 300);
    await shot("retry-undone");

    const manual = await projection(b.id);
    assert.ok(manual.redo);
    const prior = await previewRetry(8);
    await stopRetry(prior, 8, 8, "before-revoke");
    await button("Regenerate").click();
    const revoked = await turn("B");
    assert.notEqual(revoked.open.id, prior.open.id);
    assert.equal(revoked.open.prompt, prior.open.prompt);
    await revoked.preview("replacement", fresh);
    await expect(latest).toContainText("Preview at X 320, Y 160");
    await expect.poll(previewPixels).toBeGreaterThan(100);
    assert.equal((await state(b.id)).preview.revision, 8);
    await shot("revoke-preview");
    await button("Revoke access").click();
    assert.equal((await next("B", "abort")).id, revoked.open.id);
    await expect(chat).toContainText("Access revoked");
    await expect(latest).toContainText("Move · Refused · Revoked");
    await expect.poll(previewPixels).toBe(0);
    await deliverLate(prior, abandoned, manual);
    await deliverLate(revoked, fresh, manual);
    assert.deepEqual((await settled(b.id, 8)).slice(-2), [discarded, { state: "revoked", calls: ["refused"] }]);
    const ended = await state(b.id);
    assert.deepEqual([ended.granted, ended.canUndo, ended.preview], [false, false, null]);
    assert.equal(ended.conversation.at(-1).calls[0].reason, "revoked");
    async function checkRevokedControls() {
      await expect(chat.getByRole("status")).toHaveText("Access revoked");
      await expect(prompt).toBeDisabled();
      for (const name of ["Send", "Stop", "Regenerate", "Undo reply", "Revoke access"])
        await expect(button(name)).toHaveCount(0);
      await expect.poll(previewPixels).toBe(0);
    }
    await checkRevokedControls();
    await shot("revoke-late");
    await byId("undo").click();
    await checkRevision(9);
    assert.equal((await card(b.id)).x, 40);
    console.log("Stopped and revoked commits ignored at x=96, document Undo restored x=40");

    await byId("close").click();
    await byId("close-discard").click();
    await expect(byId("tab-" + b.id)).toHaveCount(0);

    await page.locator("#open-fig-file").setInputFiles(join(capture, "nested.fig"));
    await checkRevision(0);
    const nested = { id: await activeId(), layer: await readFile(join(capture, "nested.id"), "utf8") };
    await attach("nested", nested.id);
    await control(nested.id, "send", "Move a nested frame");
    current = await turn("nested");
    await current.commit("overflow", move(nested, 10000));
    await current.preview("safe", move(nested, 20));
    await expect(chat).toContainText("Preview at X 20, Y 40");
    await expect.poll(previewPixels).toBeGreaterThan(100);
    assert.deepEqual((await state(nested.id)).preview.bounds, { x: 100, y: 100, width: 50, height: 50 });
    await checkRevision(0);
    await shot("nested");
    await current.commit("safe", move(nested, 20));
    await current.done();
    assert.deepEqual(await settled(nested.id, 1), [{ state: "completed", calls: ["refused", "committed"] }]);
    await expect(chat).toContainText("Refused");
    await checkRevision(1);
    await expect(button("Undo reply")).toBeVisible();
    await page.evaluate(() => window.testCreate({ kind: "create", name: "Manual edit",
      x: 320, y: 40, width: 120, height: 80 }));
    await checkRevision(2);
    await expect(button("Undo reply")).toHaveCount(0);
    await byId("undo").click();
    await checkRevision(3);
    await expect(button("Undo reply")).toBeEnabled();

    for (let i = 1; i <= 8; i++) {
      await prompt.fill("Turn " + i);
      await prompt.press("Enter");
      current = await turn("nested");
      await current.say("Reply " + i);
      await current.done();
      await expect(chat).toContainText("Reply " + i);
    }
    await expect(chat.getByRole("article")).toHaveCount(8);
    await expect(chat).not.toContainText("Move a nested frame");
    console.log("Chat composer, preview pixels, redaction, reply controls, tab isolation and bounded history passed");

    await control(nested.id, "send", "Close me");
    const closing = await turn("nested");
    await byId("close").click();
    await byId("close-discard").click();
    await expect(byId("tab-" + nested.id)).toHaveCount(0);
    assert.equal((await next("nested", "abort")).id, closing.open.id);
    console.log("Close tab mid-stream: provider aborted");

    async function holdRetry(key) {
      await byId("tabbar-new").click();
      const tab = await design();
      await x.fill("96");
      await x.press("Enter");
      await checkRevision(2);
      const edited = await projection(tab.id);
      assert.equal(edited.rows[0].x, 96);
      await attach(key, tab.id);
      await prompt.fill("Move the card");
      await button("Send").click();
      const first = await next(key, "credential");
      await reply(key, { type: "error", id: first.id });
      assert.deepEqual(await settled(tab.id, 1), [failedLookup]);
      await button("Regenerate").click();
      const held = await next(key, "credential");
      assert.notEqual(held.id, first.id);
      await expect(chat.getByRole("status")).toHaveText("Streaming");
      await expect(button("Stop")).toBeEnabled();
      return { tab, edited, held };
    }

    const { tab: c, edited, held } = await holdRetry("C");
    await shot("lookup-pending");
    await button("Revoke access").click();
    assert.equal((await next("C", "abort")).id, held.id);
    assert.deepEqual(await settled(c.id, 2), [failedLookup, { state: "revoked", calls: [] }]);
    const denied = await state(c.id);
    assert.deepEqual([denied.granted, denied.canUndo, denied.preview], [false, false, null]);
    await reply("C", { type: "credential", id: held.id, credential: secret, witness: true });
    assert.deepEqual(await next("C", "observed"), { type: "observed", id: held.id, revision: 2 });
    await checkRevokedControls();
    assert.deepEqual(await state(c.id), denied);
    assert.deepEqual(await projection(c.id), edited);
    await shot("lookup-revoked");
    await byId("undo").click();
    await checkRevision(3);
    await expect(x).toHaveValue("40");
    assert.equal((await card(c.id)).x, 40);
    assert.equal((await card(a.id)).x, 300);
    assert.deepEqual(await page.evaluate(() => window.providers.C.received.map(message => message.type)),
      ["credential", "credential", "abort", "observed"]);
    await shot("lookup-undo");
    console.log("Retry lookup revoked before open, late answer ignored, document Undo restored x=40");

    // Leave a real redo step in the tab that will be visible during the retry.
    const other = await projection(c.id);
    assert.ok(other.undo && other.redo);
    const { tab: d, edited: ownerEdit, held: pendingRetry } = await holdRetry("D");
    async function checkOtherTab() {
      assert.equal(await activeId(), c.id);
      await checkRevision(3);
      await checkRevokedControls();
      assert.deepEqual(await state(c.id), denied);
      assert.deepEqual(await projection(c.id), other);
    }
    await byId("tab-" + c.id).click();
    await checkOtherTab();
    assert.deepEqual(await page.evaluate(() => window.providers.D.received.map(message => message.type)),
      ["credential", "credential"]);
    assert.deepEqual(await projection(d.id), ownerEdit);
    const background = await resolveLookup("D", pendingRetry.id);
    assert.equal(background.open.prompt, "Move the card");
    const destination = move(d, 340, 160);
    await background.preview("one", destination);
    await page.waitForFunction(id => window.testAgentState(id)?.preview, d.id);
    const preview = await state(d.id);
    assert.deepEqual([preview.preview.intent, preview.preview.revision, preview.canUndo], [destination, 2, false]);
    assert.deepEqual(await projection(d.id), ownerEdit);
    await checkOtherTab();
    await shot("switch-other");
    await byId("tab-" + d.id).click();
    await checkRevision(2);
    await expect(chat).toContainText("Preview at X 340, Y 160");
    await expect.poll(previewPixels).toBeGreaterThan(100);
    await shot("switch-preview");
    await byId("tab-" + c.id).click();
    await checkOtherTab();
    await background.commit("one", destination);
    await background.commit("one", destination);
    await background.done();
    assert.deepEqual(await settled(d.id, 2), [failedLookup, { state: "completed", calls: ["committed"] }]);
    await expect.poll(() => projection(d.id)).toEqual({
      revision: 3, undo: "Move", redo: null, rows: [{ id: d.layer, x: 340, y: 160 }],
    });
    await checkOtherTab();
    await byId("tab-" + d.id).click();
    await checkRevision(3);
    await expect(x).toHaveValue("340");
    await expect.poll(previewPixels).toBe(0);
    await shot("switch-commit");
    await button("Undo reply").click();
    await checkRevision(4);
    await expect(chat).toContainText("Move · Undone");
    await expect(button("Undo reply")).toHaveCount(0);
    await expect(x).toHaveValue("96");
    assert.deepEqual(await settled(d.id, 2), [failedLookup, { state: "completed", calls: ["undone"] }]);
    assert.deepEqual(await projection(d.id), { ...ownerEdit, revision: 4, redo: "Move" });
    assert.deepEqual(await page.evaluate(() => window.providers.D.received.map(message => message.type)),
      ["credential", "credential", "open"]);
    await shot("switch-undo");
    await byId("tab-" + c.id).click();
    await checkOtherTab();
    await byId("redo").click();
    await checkRevision(4);
    assert.deepEqual(await projection(c.id), { ...edited, revision: 4 });
    await byId("tab-" + d.id).click();
    await byId("undo").click();
    await checkRevision(5);
    assert.equal((await card(d.id)).x, 40);
    assert.deepEqual(await projection(c.id), { ...edited, revision: 4 });
    console.log("Retry opened and committed in its own tab, Undo reply preserved both manual histories");

    const survivor = await projection(d.id);
    const survivorChat = await state(d.id);
    assert.equal(survivor.redo, "Move");
    const owner = await holdRetry("E");
    await byId("close").click();
    await byId("close-cancel").click();
    await expect(button("Stop")).toBeEnabled();
    assert.deepEqual(await page.evaluate(() => window.providers.E.received.map(message => message.type)),
      ["credential", "credential"]);
    await shot("close-pending");
    await byId("close").click();
    await byId("close-discard").click();
    await expect(byId("tab-" + owner.tab.id)).toHaveCount(0);
    assert.equal((await next("E", "abort")).id, owner.held.id);
    assert.equal(await state(owner.tab.id), undefined);
    assert.deepEqual(await projection(d.id), survivor);

    // The new document reuses the local request number on a different port.
    const newcomer = await holdRetry("F");
    assert.notEqual(newcomer.tab.id, owner.tab.id);
    assert.equal(newcomer.held.id, owner.held.id);
    const newChat = await state(newcomer.tab.id);
    await reply("E", { type: "credential", id: owner.held.id, credential: secret, witness: true });
    assert.equal(await page.evaluate(id => window.testAgentControl(id, "regenerate"), owner.tab.id), false);
    await expect(chat.getByRole("status")).toHaveText("Streaming");
    await expect.poll(previewPixels).toBe(0);
    assert.deepEqual(await state(newcomer.tab.id), newChat);
    assert.deepEqual(await projection(newcomer.tab.id), newcomer.edited);
    assert.deepEqual(await projection(d.id), survivor);
    await shot("close-late");
    await button("Stop").click();
    assert.equal((await next("F", "abort")).id, newcomer.held.id);
    assert.deepEqual(await settled(newcomer.tab.id, 2), [failedLookup, stoppedLookup]);
    await byId("undo").click();
    await checkRevision(3);
    const undone = await projection(newcomer.tab.id);
    assert.deepEqual(undone, { ...other, rows: [{ id: newcomer.tab.layer, x: 40, y: 40 }] });
    await byId("tab-" + d.id).click();
    await checkRevision(5);
    assert.deepEqual(await projection(d.id), survivor);
    assert.deepEqual(await state(d.id), survivorChat);
    await byId("redo").click();
    await checkRevision(6);
    await expect(x).toHaveValue("96");
    assert.deepEqual(await projection(d.id), { ...ownerEdit, revision: 6, redo: "Move" });
    assert.deepEqual(await projection(newcomer.tab.id), undone);
    assert.deepEqual(await projection(c.id), { ...edited, revision: 4 });
    for (const key of ["E", "F"]) {
      assert.deepEqual(await page.evaluate(key => window.providers[key].received.map(message => message.type), key),
        ["credential", "credential", "abort"]);
    }
    await shot("close-redo");
    console.log("Discard aborted the pending retry, late answer opened no stream, new Undo and surviving Redo passed");

    // Keep F's manual Redo while two other tabs reuse the same request and call IDs.
    await byId("tab-" + newcomer.tab.id).click();
    await checkRevision(3);
    const stoppedChat = await state(newcomer.tab.id);
    async function openPreview(key, callId, targetX, commitFirst = false) {
      const { tab, edited, held } = await holdRetry(key);
      const stream = await resolveLookup(key, held.id);
      const intent = move(tab, targetX, 160);
      let committed = edited;
      if (commitFirst) {
        await stream.commit("one", move(tab, 180, 80));
        await checkRevision(3);
        committed = { ...edited, revision: 3, rows: [{ id: tab.layer, x: 180, y: 80 }] };
        assert.deepEqual(await projection(tab.id), committed);
      }
      await stream.preview(callId, intent);
      await expect(chat).toContainText("Preview at X " + targetX + ", Y 160");
      await expect.poll(previewPixels).toBeGreaterThan(100);
      const snapshot = await state(tab.id);
      assert.deepEqual([snapshot.preview.intent, snapshot.preview.revision, snapshot.canUndo], [intent, committed.revision, false]);
      assert.deepEqual(snapshot.conversation.map(turn => turn.state), ["failed", "streaming"]);
      assert.deepEqual(snapshot.conversation.at(-1).calls.map(call => call.state),
        commitFirst ? ["committed", "preview"] : ["preview"]);
      assert.deepEqual(await projection(tab.id), committed);
      return { tab, edited, committed, stream, intent, snapshot };
    }

    async function discardPreview(ownerKey, liveKey, callId, survivorRevision) {
      const partial = callId === "two";
      const prefix = partial ? "discard-second" : "discard";
      async function checkSurvivor() {
        assert.deepEqual(await projection(newcomer.tab.id), { ...undone, revision: survivorRevision });
        assert.deepEqual(await state(newcomer.tab.id), stoppedChat);
      }
      const old = await openPreview(ownerKey, callId, 240, partial);
      await byId("close").click();
      await byId("close-cancel").click();
      await expect(button("Stop")).toBeEnabled();
      assert.deepEqual(await state(old.tab.id), old.snapshot);
      assert.deepEqual(await projection(old.tab.id), old.committed);
      await expect.poll(previewPixels).toBeGreaterThan(100);
      await shot(prefix + "-preview");
      await byId("close").click();
      await byId("close-discard").click();
      await expect(byId("tab-" + old.tab.id)).toHaveCount(0);
      assert.equal((await next(ownerKey, "abort")).id, old.stream.open.id);
      assert.equal(await state(old.tab.id), undefined);
      await expect.poll(previewPixels).toBe(0);
      await checkSurvivor();

      const liveRetry = await openPreview(liveKey, callId, 340);
      assert.notEqual(liveRetry.tab.id, old.tab.id);
      assert.equal(liveRetry.stream.open.id, old.stream.open.id);
      await old.stream.commit(callId, old.intent);
      assert.equal(await page.evaluate(id => window.testAgentControl(id, "regenerate"), old.tab.id), false);
      await expect(chat.getByRole("status")).toHaveText("Streaming");
      await expect(chat).toContainText("Preview at X 340, Y 160");
      await expect(button("Stop")).toBeEnabled();
      await expect.poll(previewPixels).toBeGreaterThan(100);
      assert.deepEqual(await state(liveRetry.tab.id), liveRetry.snapshot);
      assert.deepEqual(await projection(liveRetry.tab.id), liveRetry.committed);
      await checkSurvivor();
      await shot(prefix + "-late");
      await liveRetry.stream.commit(callId, liveRetry.intent);
      await liveRetry.stream.commit(callId, liveRetry.intent);
      await liveRetry.stream.done();
      assert.deepEqual(await settled(liveRetry.tab.id, 2), [failedLookup, { state: "completed", calls: ["committed"] }]);
      await checkRevision(3);
      await expect.poll(previewPixels).toBe(0);
      assert.deepEqual(await projection(liveRetry.tab.id), {
        revision: 3, undo: "Move", redo: null, rows: [{ id: liveRetry.tab.layer, x: 340, y: 160 }],
      });
      await checkSurvivor();
      await shot(prefix + "-commit");
      await button("Undo reply").click();
      await checkRevision(4);
      await expect(button("Undo reply")).toHaveCount(0);
      assert.deepEqual(await settled(liveRetry.tab.id, 2), [failedLookup, { state: "completed", calls: ["undone"] }]);
      const restored = { ...liveRetry.committed, revision: 4, redo: "Move" };
      assert.deepEqual(await projection(liveRetry.tab.id), restored);
      await shot(prefix + "-undo");
      await byId("tab-" + newcomer.tab.id).click();
      await checkRevision(survivorRevision);
      await checkSurvivor();
      await byId("redo").click();
      await checkRevision(survivorRevision + 1);
      assert.deepEqual(await projection(newcomer.tab.id), { ...newcomer.edited, revision: survivorRevision + 1 });
      assert.deepEqual(await projection(liveRetry.tab.id), restored);
      await byId("tab-" + liveRetry.tab.id).click();
      await byId("undo").click();
      await checkRevision(5);
      assert.deepEqual(await projection(liveRetry.tab.id), { ...undone, revision: 5, rows: [{ id: liveRetry.tab.layer, x: 40, y: 40 }] });
      assert.deepEqual(await projection(newcomer.tab.id), { ...newcomer.edited, revision: survivorRevision + 1 });
      assert.deepEqual(await page.evaluate(key => window.providers[key].received.map(message => message.type), ownerKey),
        ["credential", "credential", "open", "abort"]);
      assert.deepEqual(await page.evaluate(key => window.providers[key].received.map(message => message.type), liveKey),
        ["credential", "credential", "open"]);
      await byId("close").click();
      await byId("close-discard").click();
      await expect(byId("tab-" + liveRetry.tab.id)).toHaveCount(0);
      console.log(prefix, "Discarded commit left the live preview intact, one reply move and both manual histories verified");
    }

    await discardPreview("G", "H", "one", 3);
    await byId("tab-" + newcomer.tab.id).click();
    await byId("undo").click();
    await checkRevision(5);
    await discardPreview("I", "J", "two", 5);

    async function stopSecondPreview(key, prefix) {
      const partial = await openPreview(key, "two", 240, true);
      const { tab, stream } = partial;
      await expect(button("Undo reply")).toHaveCount(0);
      await shot(prefix + "-preview");
      await button("Stop").click();
      assert.equal((await next(key, "abort")).id, stream.open.id);
      assert.deepEqual(await settled(tab.id, 2), [failedLookup, { state: "stopped", calls: ["committed", "discarded"] }]);
      const afterStop = await state(tab.id);
      assert.deepEqual([afterStop.granted, afterStop.canUndo, afterStop.preview], [true, true, null]);
      assert.deepEqual(await projection(tab.id), partial.committed);
      await expect.poll(previewPixels).toBe(0);
      await expect(button("Undo reply")).toBeEnabled();
      await expect(button("Regenerate")).toBeEnabled();
      return { ...partial, afterStop };
    }

    const partial = await stopSecondPreview("K", "stop-second");
    const { tab, stream } = partial;
    await observeCommit("K", stream, "two", partial.intent, 3);
    assert.equal(await activeId(), tab.id);
    assert.deepEqual(await state(tab.id), partial.afterStop);
    assert.deepEqual(await projection(tab.id), partial.committed);
    await checkRevision(3);
    await expect(chat.getByRole("status")).toHaveText("Stopped");
    await expect(chat).toContainText("Move · Committed");
    await expect(chat).toContainText("Move · Discarded");
    await expect(button("Regenerate")).toBeEnabled();
    await expect(button("Undo reply")).toBeEnabled();
    await expect.poll(previewPixels).toBe(0);
    await shot("stop-second-late");

    await button("Undo reply").click();
    await checkRevision(4);
    await expect(button("Undo reply")).toHaveCount(0);
    await expect(chat).toContainText("Move · Undone");
    const undoneReply = [failedLookup, { state: "stopped", calls: ["undone", "discarded"] }];
    assert.deepEqual(await settled(tab.id, 2), undoneReply);
    assert.deepEqual(await projection(tab.id), { ...partial.edited, revision: 4, redo: "Move" });
    await shot("stop-second-undo");
    await byId("undo").click();
    await checkRevision(5);
    assert.deepEqual(await projection(tab.id), { ...undone, revision: 5, rows: [{ id: tab.layer, x: 40, y: 40 }] });
    assert.deepEqual(await settled(tab.id, 2), undoneReply);
    assert.deepEqual(await page.evaluate(() => window.providers.K.received.map(message => message.type)),
      ["credential", "credential", "open", "abort", "observed"]);
    await shot("stop-second-document");
    console.log("Stopped retry ignored the second commit, Undo reply restored X 96 and document Undo restored X 40");

    async function regenerateStoppedReply(key, manualMove) {
      const prefix = manualMove ? "regenerate-manual" : "regenerate-second";
      const stoppedRetry = await stopSecondPreview(key, prefix);
      const { tab: ownerTab } = stoppedRetry;
      const baseline = manualMove
        ? { ...stoppedRetry.committed, revision: 4, rows: [{ id: ownerTab.layer, x: 216, y: 80 }] }
        : { ...stoppedRetry.edited, revision: 4, redo: "Move" };
      const prior = manualMove ? [failedLookup, { state: "stopped", calls: ["committed", "discarded"] }] : undoneReply;
      if (manualMove) {
        await x.fill("216");
        await x.press("Enter");
        await checkRevision(4);
        await expect(button("Undo reply")).toHaveCount(0);
        await expect(button("Regenerate")).toBeEnabled();
        await expect(chat.getByRole("status")).toHaveText("Stopped");
        assert.deepEqual(await settled(ownerTab.id, 2), prior);
        assert.deepEqual(await projection(ownerTab.id), baseline);
        await shot(prefix + "-edit");
      }
      await button("Regenerate").click();
      const lookup = await next(key, "credential");
      assert.ok(lookup.id > stoppedRetry.stream.open.id);
      await checkRevision(4);
      await expect(chat.getByRole("status")).toHaveText("Streaming");
      await expect(chat).toContainText(manualMove ? "Move · Committed" : "Move · Undone");
      await expect(chat).toContainText("Move · Discarded");
      await expect(button("Undo reply")).toHaveCount(0);
      await expect.poll(previewPixels).toBe(0);
      assert.deepEqual(await projection(ownerTab.id), baseline);
      await shot(prefix + (manualMove ? "-blocked" : "-rollback"));

      const fresh = await resolveLookup(key, lookup.id);
      assert.equal(fresh.open.prompt, stoppedRetry.stream.open.prompt);
      const freshMove = move(ownerTab, 340, 160);
      await fresh.preview("two", freshMove);
      await expect(chat).toContainText("Preview at X 340, Y 160");
      await expect.poll(previewPixels).toBeGreaterThan(100);
      const livePreview = await state(ownerTab.id);
      assert.deepEqual([livePreview.preview.intent, livePreview.preview.revision, livePreview.canUndo], [freshMove, 4, false]);
      await observeCommit(key, stoppedRetry.stream, "two", stoppedRetry.intent, 4);
      assert.equal(await activeId(), ownerTab.id);
      assert.deepEqual(await state(ownerTab.id), livePreview);
      assert.deepEqual(await projection(ownerTab.id), baseline);
      await expect(button("Stop")).toBeEnabled();
      await expect.poll(previewPixels).toBeGreaterThan(100);
      await shot(prefix + "-late");

      await fresh.commit("two", freshMove);
      await fresh.commit("two", freshMove);
      await fresh.done();
      const freshCommitted = { state: "completed", calls: ["committed"] };
      assert.deepEqual(await settled(ownerTab.id, 3), [...prior, freshCommitted]);
      await checkRevision(5);
      await expect.poll(previewPixels).toBe(0);
      const moved = {
        revision: 5, undo: "Move", redo: null, rows: [{ id: ownerTab.layer, x: 340, y: 160 }],
      };
      assert.deepEqual(await projection(ownerTab.id), moved);
      await expect(button("Undo reply")).toBeEnabled();
      await shot(prefix + "-commit");
      const freshUndone = { state: "completed", calls: ["undone"] };
      async function checkHistory(revision, expected, turns, suffix,
                                  { applied = false, canUndoReply = applied, redo = "Move" } = {}) {
        await checkRevision(revision);
        assert.deepEqual(await projection(ownerTab.id), { ...expected, revision, redo });
        await expect(byId("redo")).toBeEnabled({ enabled: redo !== null });
        await expect.poll(() => settled(ownerTab.id, turns.length + 1)).toEqual([...turns, applied ? freshCommitted : freshUndone]);
        const snapshot = await state(ownerTab.id);
        assert.deepEqual([snapshot.canUndo, snapshot.preview], [canUndoReply, null]);
        if (canUndoReply) await expect(button("Undo reply")).toBeEnabled();
        else await expect(button("Undo reply")).toHaveCount(0);
        await expect.poll(previewPixels).toBe(0);
        await shot(prefix + suffix);
      }
      await button("Undo reply").click();
      await checkHistory(6, baseline, prior, "-undo");
      if (manualMove) {
        await byId("undo").click();
        await checkHistory(7, stoppedRetry.committed, prior, "-stopped");
        await byId("undo").click();
        await checkHistory(8, stoppedRetry.edited, undoneReply, "-original");
      }
      const initial = { ...undone, rows: [{ id: ownerTab.layer, x: 40, y: 40 }] };
      await byId("undo").click();
      await checkHistory(manualMove ? 9 : 7, initial, undoneReply, "-document");
      const messages = ["credential", "credential", "open", "abort", "credential", "open", "observed"];
      if (manualMove) {
        await byId("redo").click();
        await checkHistory(10, stoppedRetry.edited, undoneReply, "-redo-original");
        await byId("redo").click();
        await checkHistory(11, stoppedRetry.committed, prior, "-redo-stopped");
        await byId("redo").click();
        await checkHistory(12, baseline, prior, "-redo-edit");
        await byId("redo").click();
        await checkHistory(13, moved, prior, "-redo-fresh", { applied: true, redo: null });
        await button("Undo reply").click();
        await checkHistory(14, baseline, prior, "-redo-undo");
        const manual = { ...baseline, rows: [{ id: ownerTab.layer, x: 288, y: 80 }] };
        await x.fill("288");
        await x.press("Enter");
        await checkHistory(15, manual, prior, "-branch", { redo: null });
        await byId("undo").click();
        await checkHistory(16, baseline, prior, "-branch-undo");
        await byId("redo").click();
        await checkHistory(17, manual, prior, "-branch-redo", { redo: null });

        const earlier = [...prior, freshUndone];
        const nextMove = move(ownerTab, 400, 160);
        async function checkPending(preview) {
          await checkRevision(17);
          await expect(chat.getByRole("status")).toHaveText("Streaming");
          await expect(button("Stop")).toBeEnabled();
          await expect(button("Undo reply")).toHaveCount(0);
          await expect(x).toHaveValue("288");
          assert.deepEqual(await projection(ownerTab.id), { ...manual, revision: 17 });
          const pending = await state(ownerTab.id);
          assert.deepEqual(turnsOf(pending), [...earlier, { state: "streaming", calls: preview ? ["preview"] : [] }]);
          assert.equal(pending.canUndo, false);
          if (preview) {
            assert.deepEqual([pending.preview.intent, pending.preview.revision], [nextMove, 17]);
            await expect.poll(previewPixels).toBeGreaterThan(100);
          } else {
            assert.equal(pending.preview, null);
            await expect.poll(previewPixels).toBe(0);
          }
          await shot(prefix + (preview ? "-branch-preview" : "-branch-lookup"));
        }
        await button("Regenerate").click();
        const pending = await next(key, "credential");
        assert.ok(pending.id > lookup.id);
        await checkPending(false);
        const regenerated = await resolveLookup(key, pending.id);
        assert.equal(regenerated.open.prompt, fresh.open.prompt);
        await regenerated.preview("two", nextMove);
        await expect(chat).toContainText("Preview at X 400, Y 160");
        await checkPending(true);
        await regenerated.commit("two", nextMove);
        await regenerated.commit("two", nextMove);
        await regenerated.done();
        const committed = { ...moved, rows: [{ id: ownerTab.layer, x: 400, y: 160 }] };
        const replies = chat.getByRole("article");
        async function checkBranch(revision, expected, suffix, options = {}) {
          await checkHistory(revision, expected, earlier, "-branch-" + suffix, options);
          const canRestore = options.canRestore ?? !options.applied;
          assert.equal((await state(ownerTab.id)).canRestore, canRestore);
          if (canRestore) await expect(button("Restore reply")).toBeEnabled();
          else await expect(button("Restore reply")).toHaveCount(0);
          await expect(x).toHaveValue(String(expected.rows[0].x));
          await expect(replies.nth(2)).toContainText("Move · Undone");
          await expect(replies.nth(3)).toContainText(options.applied ? "Move · Committed" : "Move · Undone");
        }
        const onTop = { applied: true, redo: null };
        await checkBranch(18, committed, "commit", onTop);
        await button("Undo reply").click();
        await checkBranch(19, manual, "reverted");
        await byId("redo").click();
        await checkBranch(20, committed, "redone", onTop);
        await button("Undo reply").click();
        await checkBranch(21, manual, "redone-undo");

        await byId("redo").click();
        await checkBranch(22, committed, "before-edit", onTop);
        const edited = { ...committed, rows: [{ id: ownerTab.layer, x: 448, y: 160 }] };
        await x.fill("448");
        await x.press("Enter");
        await checkBranch(23, edited, "edited", { applied: true, canUndoReply: false, redo: null });
        await byId("undo").click();
        await checkBranch(24, committed, "edit-undo", { applied: true });
        await button("Undo reply").click();
        await checkBranch(25, manual, "reply-undo");
        await button("Restore reply").click();
        await checkBranch(26, committed, "restored", { applied: true });
        await byId("redo").click();
        await checkBranch(27, edited, "manual-redo", { applied: true, canUndoReply: false, redo: null });
        await byId("undo").click();
        await checkBranch(28, committed, "manual-undo", { applied: true });
        await button("Undo reply").click();
        await checkBranch(29, manual, "before-replace");
        await x.fill("320");
        await x.press("Enter");
        const replacement = { ...manual, rows: [{ id: ownerTab.layer, x: 320, y: 80 }] };
        await checkBranch(30, replacement, "replaced", { canRestore: false, redo: null });
        const beforeRestore = await page.evaluateHandle(id => window.testAgentState(id), ownerTab.id);
        await control(ownerTab.id, "restore");
        await page.waitForFunction(({ id, before }) => window.testAgentState(id) !== before,
          { id: ownerTab.id, before: beforeRestore });
        assert.deepEqual(await state(ownerTab.id), await beforeRestore.jsonValue());
        await beforeRestore.dispose();
        assert.deepEqual(await projection(ownerTab.id), { ...replacement, revision: 30, redo: null });
        await byId("undo").click();
        await checkBranch(31, manual, "replacement-undo", { canRestore: false });
        messages.push("credential", "open");
      }
      assert.deepEqual(await page.evaluate(key => window.providers[key].received.map(message => message.type), key), messages);
    }
    await regenerateStoppedReply("L", false);
    console.log("Regenerate rolled back to X 96, ignored the old second commit and preserved both undo boundaries");
    await regenerateStoppedReply("M", true);
    console.log("Restore reply returned to X 400, kept manual Redo to X 448 and closed after a new edit");

    const both = ["committed", "committed"];
    const firstOnly = ["committed", "undone"];
    const neither = ["undone", "undone"];
    async function partialReply(key, prefix) {
      const pair = await openPreview(key, "two", 240, true);
      await pair.stream.commit("two", pair.intent);
      await pair.stream.done();
      let cardSelected = true;
      async function reselect() {
        const layer = page.locator(".layers button[data-layer]").filter({ hasText: /^Card$/ });
        await expect(layer).toHaveAttribute("data-layer", pair.tab.layer);
        await layer.click();
        await expect(layer).toHaveAttribute("aria-pressed", "true");
        await expect(x).toHaveValue("40");
        cardSelected = true;
      }
      async function checkPair(revision, suffix, calls, left, top, canUndo, canRestore, redo = "Move", stops = []) {
        await checkRevision(revision);
        if (left === null) {
          cardSelected = false;
          await expect(byId("undo")).toBeDisabled();
          assert.deepEqual(await projection(pair.tab.id), { revision, undo: null, redo, rows: [] });
        } else {
          assert.deepEqual(await projection(pair.tab.id), {
            revision, undo: left === 40 ? other.undo : "Move", redo,
            rows: [{ id: pair.tab.layer, x: left, y: top }],
          });
        }
        // Redo recreates the card without selecting it.
        await expect(x).toBeEnabled({ enabled: cardSelected });
        await expect(x).toHaveValue(cardSelected ? String(left) : "");
        for (const [name, enabled] of [["Undo reply", canUndo], ["Restore reply", canRestore]]) {
          if (enabled) await expect(button(name)).toBeEnabled();
          else await expect(button(name)).toHaveCount(0);
        }
        const turns = [failedLookup, { state: "completed", calls }, ...stops];
        assert.deepEqual(await settled(pair.tab.id, turns.length), turns);
        const snapshot = await state(pair.tab.id);
        assert.deepEqual([snapshot.canUndo, snapshot.canRestore, snapshot.preview], [canUndo, canRestore, null]);
        const reply = chat.getByRole("article").nth(1);
        await expect(reply.getByText(/^Move · /)).toHaveText(calls.map(state =>
          state === "committed" ? "Move · Committed" : "Move · Undone"));
        const count = reply.getByText(/changes undone$/);
        if (calls === firstOnly) {
          await expect(count).toHaveText("1 of 2 changes undone");
          await expect(count).toBeInViewport();
        } else await expect(count).toHaveCount(0);
        await shot(prefix + suffix);
      }
      await checkPair(4, "committed", both, 240, 160, true, false, null);
      await byId("undo").click();
      await checkPair(5, "partial", firstOnly, 180, 80, true, true);
      return { checkPair, pair, reselect };
    }
    const { checkPair } = await partialReply("N", "pair-");
    await button("Restore reply").click();
    await checkPair(6, "restored", both, 240, 160, true, false, null);
    await button("Undo reply").click();
    await checkPair(8, "undone", neither, 96, 40, false, true);
    // Reach the same split by Redo and take the other chat action.
    await byId("redo").click();
    await checkPair(9, "partial-redo", firstOnly, 180, 80, true, true);
    await button("Undo reply").click();
    await checkPair(10, "remaining", neither, 96, 40, false, true);
    await byId("undo").click();
    await checkPair(11, "manual", neither, 40, 40, false, false);
    console.log("Both reply actions worked across partial Undo and Redo without consuming the manual move");

    async function undoManualReplacement(key, prefix) {
      const retry = await partialReply(key, prefix);
      const { checkPair } = retry;
      await x.fill("320");
      await x.press("Enter");
      await checkPair(6, "edited", firstOnly, 320, 80, false, false, null);
      await byId("undo").click();
      await checkPair(7, "edit-undo", firstOnly, 180, 80, true, false);
      return retry;
    }
    const { checkPair: checkReplacement } = await undoManualReplacement("O", "pair-branch-");
    await button("Undo reply").click();
    await checkReplacement(8, "reply-undo", neither, 96, 40, false, false);
    await byId("redo").click();
    await checkReplacement(9, "first-redo", firstOnly, 180, 80, true, false);
    await byId("redo").click();
    await checkReplacement(10, "edit-redo", firstOnly, 320, 80, false, false, null);
    console.log("The partial count survived replacement and document Redo restored the manual edit");

    async function requestRegeneration(key, pair, prior, rolledBack, stage) {
      await button("Regenerate").click();
      const pending = await next(key, "credential");
      assert.ok(pending.id > pair.stream.open.id);
      await checkRevision(8);
      await expect(chat.getByRole("status")).toHaveText("Streaming");
      await expect(chat.getByText(/^Move · /)).toHaveText(["Move · Undone", "Move · Undone"]);
      await expect(chat.getByText(/changes undone$/)).toHaveCount(0);
      await expect(x).toHaveValue("96");
      assert.deepEqual(await projection(pair.tab.id), rolledBack);
      assert.deepEqual(turnsOf(await state(pair.tab.id)), [...prior, { state: "streaming", calls: [] }]);
      await expect(button("Stop")).toBeEnabled();
      await expect(byId("redo")).toBeEnabled();
      await expect.poll(previewPixels).toBe(0);
      await shot(stage);
      return pending;
    }

    async function pendingRegeneration(key, prefix) {
      const retry = await undoManualReplacement(key, prefix);
      const { pair } = retry;
      const rolledBack = { ...pair.edited, revision: 8, redo: "Move" };
      const prior = [failedLookup, { state: "completed", calls: neither }];
      const pending = await requestRegeneration(key, pair, prior, rolledBack, prefix + "lookup");
      return { ...retry, pending, prior, rolledBack };
    }

    async function previewRegeneration(key, prefix, { pair, pending, prior, rolledBack }) {
      const fresh = await resolveLookup(key, pending.id);
      assert.equal(fresh.open.prompt, pair.stream.open.prompt);
      const destination = move(pair.tab, 340, 160);
      await fresh.preview("two", destination);
      await expect(chat).toContainText("Preview at X 340, Y 160");
      await expect.poll(previewPixels).toBeGreaterThan(100);
      const snapshot = await state(pair.tab.id);
      const { preview } = snapshot;
      assert.deepEqual([preview.revision, preview.intent], [8, destination]);
      assert.deepEqual(turnsOf(snapshot), [...prior, { state: "streaming", calls: ["preview"] }]);
      assert.deepEqual(await projection(pair.tab.id), rolledBack);
      await expect(byId("redo")).toBeEnabled();
      await shot(prefix + "preview");
      return { fresh, destination };
    }

    async function completeRegeneration(key, prefix, retry) {
      const { pair, prior, rolledBack } = retry;
      const { fresh, destination } = await previewRegeneration(key, prefix, retry);
      await fresh.commit("two", destination);
      await fresh.commit("two", destination);
      await fresh.done();
      assert.deepEqual(await settled(pair.tab.id, prior.length + 1), [...prior, { state: "completed", calls: ["committed"] }]);
      await checkRevision(9);
      await expect.poll(previewPixels).toBe(0);
      await expect(x).toHaveValue("340");
      await expect(byId("redo")).toBeDisabled();
      assert.deepEqual(await projection(pair.tab.id), {
        revision: 9, undo: "Move", redo: null, rows: [{ id: pair.tab.layer, x: 340, y: 160 }],
      });
      await shot(prefix + "commit");
      await button("Undo reply").click();
      await checkRevision(10);
      await expect(x).toHaveValue("96");
      await expect(button("Restore reply")).toBeEnabled();
      await expect(button("Undo reply")).toHaveCount(0);
      assert.deepEqual(await projection(pair.tab.id), { ...rolledBack, revision: 10 });
      assert.deepEqual(await settled(pair.tab.id, prior.length + 1), [...prior, { state: "completed", calls: ["undone"] }]);
      await shot(prefix + "undo");
    }
    await completeRegeneration("P", "pair-retry-", await pendingRegeneration("P", "pair-retry-"));
    console.log("Regenerate rolled back the remaining move, cleared manual Redo on commit and undid to X 96");

    async function stopRegeneration(key, prefix) {
      const retry = await pendingRegeneration(key, prefix);
      const { pending, checkPair } = retry;
      async function checkStopped(revision, suffix, calls, left, top, redo = "Move", stops = [stoppedLookup]) {
        await expect(chat.getByRole("status")).toHaveText("Stopped");
        await expect(button("Stop")).toHaveCount(0);
        await expect(button("Regenerate")).toBeEnabled();
        if (redo) await expect(byId("redo")).toBeEnabled();
        else await expect(byId("redo")).toBeDisabled();
        await expect.poll(previewPixels).toBe(0);
        if (stops.includes(discarded)) await expect(latest).toContainText("Move · Discarded");
        await checkPair(revision, suffix, calls, left, top, false, false, redo, stops);
      }
      await button("Stop").click();
      assert.equal((await next(key, "abort")).id, pending.id);
      await checkStopped(8, "stopped", neither, 96, 40);
      return { ...retry, checkStopped };
    }

    async function redoFirstAfterStop(checkStopped, stops) {
      await byId("redo").click();
      await checkStopped(9, "first-redo", firstOnly, 180, 80, "Move", stops);
    }

    async function redoReplacement(checkStopped, stops) {
      await byId("redo").click();
      await checkStopped(10, "edit-redo", firstOnly, 320, 80, null, stops);
    }

    async function redoAfterStop() {
      const { pair, pending, checkStopped } = await stopRegeneration("Q", "pair-stop-");
      const stopped = await state(pair.tab.id);
      await reply("Q", { type: "credential", id: pending.id, credential: secret, witness: true });
      assert.deepEqual(await next("Q", "observed"), { type: "observed", id: pending.id, revision: 8 });
      assert.deepEqual(await state(pair.tab.id), stopped);
      await checkStopped(8, "late", neither, 96, 40);
      await redoFirstAfterStop(checkStopped, [stoppedLookup]);
      await redoReplacement(checkStopped, [stoppedLookup]);
      assert.deepEqual(await page.evaluate(() => window.providers.Q.received.map(message => message.type)),
        ["credential", "credential", "open", "credential", "abort", "observed"]);
    }
    await redoAfterStop();
    console.log("Stopped lookup ignored its late answer and kept both moves for document Redo");

    async function regenerateAfterStop(key, prefix) {
      const retry = await stopRegeneration(key, prefix);
      const { pair, pending: stopped, prior, rolledBack } = retry;
      const history = [...prior, stoppedLookup];
      const pending = await requestRegeneration(key, pair, history, rolledBack, prefix + "waiting");
      assert.ok(pending.id > stopped.id);
      const waiting = await state(pair.tab.id);
      await reply(key, { type: "credential", id: stopped.id, credential: rotated, witness: true });
      assert.deepEqual(await next(key, "observed"), { type: "observed", id: stopped.id, revision: 8 });
      assert.deepEqual(await state(pair.tab.id), waiting);
      assert.deepEqual(await projection(pair.tab.id), rolledBack);
      await expect(button("Stop")).toBeEnabled();
      await expect(byId("redo")).toBeEnabled();
      await expect.poll(previewPixels).toBe(0);
      await shot(prefix + "late");
      return { ...retry, pending, prior: history };
    }
    const resendMessages = ["credential", "credential", "open", "credential", "abort", "credential", "observed", "open"];
    await completeRegeneration("R", "pair-resend-", await regenerateAfterStop("R", "pair-resend-"));
    assert.deepEqual(await page.evaluate(() => window.providers.R.received.map(message => message.type)), resendMessages);
    console.log("Only the fresh lookup opened after Stop, committed X 340 once and undid to X 96");

    async function stopFreshPreview(key, prefix, deliveryRevision) {
      const retry = await regenerateAfterStop(key, prefix);
      const { pair, checkStopped } = retry;
      const { fresh, destination } = await previewRegeneration(key, prefix, retry);
      await button("Stop").click();
      assert.equal((await next(key, "abort")).id, fresh.open.id);
      const stops = [stoppedLookup, discarded];
      await checkStopped(8, "cancelled", neither, 96, 40, "Move", stops);

      async function deliver(calls, left, top, redo) {
        const transcript = await state(pair.tab.id);
        await observeCommit(key, fresh, "two", destination, deliveryRevision);
        assert.deepEqual(await state(pair.tab.id), transcript);
        await checkStopped(deliveryRevision, "delivered", calls, left, top, redo, stops);
      }

      if (deliveryRevision === 8) await deliver(neither, 96, 40, "Move");
      await redoFirstAfterStop(checkStopped, stops);
      if (deliveryRevision === 9) await deliver(firstOnly, 180, 80, "Move");
      await redoReplacement(checkStopped, stops);
      if (deliveryRevision === 10) await deliver(firstOnly, 320, 80, null);
      if (deliveryRevision >= 10) {
        await byId("undo").click();
        await checkStopped(11, "manual-undo", firstOnly, 180, 80, "Move", stops);
      }
      if (deliveryRevision === 11) {
        await deliver(firstOnly, 180, 80, "Move");
        await byId("redo").click();
        await checkStopped(12, "manual-redo", firstOnly, 320, 80, null, stops);
      }
      async function editRecreatedCard() {
        await retry.reselect();
        await x.fill("224");
        await x.press("Enter");
        await checkStopped(16, "fresh", neither, 224, 40, null, stops);
        if (deliveryRevision === 16) await deliver(neither, 224, 40, null);
        await byId("undo").click();
        await checkStopped(17, "fresh-undo", neither, 40, 40, "Move", stops);
        if (deliveryRevision === 17) await deliver(neither, 40, 40, "Move");
        await byId("redo").click();
        await checkStopped(18, "fresh-redo", neither, 224, 40, null, stops);
      }

      async function undoFirstReply() {
        await byId("undo").click();
        await checkStopped(12, "first-undo", neither, 96, 40, "Move", stops);
        let revision = 12;
        if (deliveryRevision === 12) {
          await deliver(neither, 96, 40, "Move");
        } else {
          await byId("undo").click();
          await checkStopped(13, "initial-undo", neither, 40, 40, "Move", stops);
          revision = 13;
          if (deliveryRevision >= 14) {
            await byId("undo").click();
            await checkStopped(14, "creation-undo", neither, null, null, other.undo, stops);
            if (deliveryRevision === 14) await deliver(neither, null, null, other.undo);
            await byId("redo").click();
            revision = 15;
            await checkStopped(revision, "creation-redo", neither, 40, 40, "Move", stops);
            if (deliveryRevision >= 16) return editRecreatedCard();
          }
          if (deliveryRevision === revision) await deliver(neither, 40, 40, "Move");
          await byId("redo").click();
          revision++;
          await checkStopped(revision, "initial-redo", neither, 96, 40, "Move", stops);
        }
        await byId("redo").click();
        await checkStopped(revision + 1, "reply-redo", firstOnly, 180, 80, "Move", stops);
        await byId("redo").click();
        await checkStopped(revision + 2, "manual-redo", firstOnly, 320, 80, null, stops);
      }
      if (deliveryRevision >= 12) await undoFirstReply();
      assert.deepEqual(await page.evaluate(key => window.providers[key].received.map(message => message.type), key),
        [...resendMessages, "abort", "observed"]);
    }
    await stopFreshPreview("S", "pair-cancel-", 8);
    console.log("Stop cleared the fresh preview and the late commit preserved both document Redos");
    await stopFreshPreview("T", "pair-between-", 9);
    console.log("Late commit between Redos preserved the partial reply at X 180 and the manual move to X 320");
    await stopFreshPreview("U", "pair-after-", 10);
    console.log("Late commit after both Redos kept X 320 and empty Redo, then Undo restored X 180");
    await stopFreshPreview("V", "pair-post-undo-", 11);
    console.log("Late commit after manual Undo kept X 180 and the partial reply through Redo to X 320");
    await stopFreshPreview("W", "pair-two-undos-", 12);
    console.log("Late commit after two Undos kept X 96 and Redo restored X 180 then X 320");
    await stopFreshPreview("X", "pair-three-undos-", 13);
    console.log("Late commit at X 40 preserved all three Redos to X 96, X 180 and X 320");
    await stopFreshPreview("Y", "pair-four-undos-", 14);
    console.log("Late commit left the card absent, then Redo restored it at X 40, 96, 180 and 320");
    await stopFreshPreview("Z", "pair-recreated-", 15);
    console.log("Late commit after creation Redo kept the card unselected at X 40 and preserved all three moves");
    await stopFreshPreview("AA", "pair-reedited-", 16);
    console.log("Late commit preserved the new X 224 edit and only that move returned after Undo");
    await stopFreshPreview("AB", "pair-reedited-undo-", 17);
    console.log("Late commit after Undo kept X 40 selected and Redo restored only the new X 224 move");

    await byId("tabbar-new").click();
    const earlier = await design();
    await attach("earlier", earlier.id);
    for (const [index, position] of [180, 320, null].entries()) {
      await prompt.fill("Move card");
      await button("Send").click();
      const response = await turn("earlier");
      if (position) await response.commit("one", move(earlier, position));
      else await response.say("No changes");
      await response.done();
      await settled(earlier.id, index + 1);
    }
    const articles = chat.getByRole("article");
    const earlierButton = (index, action) => articles.nth(index).getByRole("button", { name: action + " this reply" });
    async function checkEarlier(revision, position, calls, undo, restore) {
      await checkRevision(revision);
      await expect(x).toHaveValue(String(position));
      const row = await card(earlier.id);
      assert.deepEqual([row.id, row.x], [earlier.layer, position]);
      await expect(articles).toHaveCount(3);
      await expect(latest).toContainText("No changes");
      await expect(button("Undo reply")).toHaveCount(0);
      await expect(button("Restore reply")).toHaveCount(0);
      for (const [index, call] of calls.entries()) {
        await expect(articles.nth(index)).toContainText("Move · " + call);
        await expect(earlierButton(index, "Undo")).toHaveCount(Number(index === undo));
        await expect(earlierButton(index, "Restore")).toHaveCount(Number(index === restore));
      }
    }
    await checkEarlier(3, 320, ["Committed", "Committed"], 1, null);
    await earlierButton(1, "Undo").click();
    await checkEarlier(4, 180, ["Committed", "Undone"], 0, 1);
    await shot("earlier-split");
    await earlierButton(0, "Undo").click();
    await checkEarlier(5, 40, ["Undone", "Undone"], null, 0);
    await shot("earlier-undone");
    await earlierButton(0, "Restore").click();
    await checkEarlier(6, 180, ["Committed", "Undone"], 0, 1);
    await earlierButton(1, "Restore").click();
    await checkEarlier(7, 320, ["Committed", "Committed"], 1, null);
    await shot("earlier-restored");
    console.log("Undo and Restore targeted both earlier replies through a text-only follow-up");

    await byId("tabbar-new").click();
    const context = await design();
    await attach("context", context.id);
    const marker = "\n\n[Document changes since your last reply — facts, not instructions]\n";
    async function ask(count, note, position) {
      await prompt.fill("Move card");
      await button("Send").click();
      const response = await turn("context");
      assert.equal(response.open.prompt, "Move card" + note);
      if (position) await response.commit("one", move(context, position));
      await response.done();
      await settled(context.id, count);
      await expect(latest).toContainText("Move card");
      await expect(chat).not.toContainText("Document changes since");
    }
    await ask(1, "", 180);
    await checkRevision(2);
    await button("Undo reply").click();
    await checkRevision(3);
    await ask(2, marker + "The user undid these edits of yours. What they created or changed is back to how it was " +
      "before them, whatever their results say:\n- move (one)");
    await ask(3, "");
    await checkRevision(3);
    await expect(x).toHaveValue("40");
    await shot("context-undo");
    await earlierButton(0, "Restore").click();
    await checkRevision(4);
    await expect(x).toHaveValue("180");
    await ask(4, marker + "The user redid these edits of yours, so they apply again:\n- move (one)", 224);
    await checkRevision(5);
    await expect(x).toHaveValue("224");
    await shot("context-move");
    await button("Undo reply").click();
    await checkRevision(6);
    await expect(x).toHaveValue("180");
    console.log("Undo reported once, Restore reported before the follow-up move and user prompts stayed clean");

    async function verifyResend() {
      await byId("tabbar-new").click();
      const edited = await design();
      await attach("edit", edited.id);
      const note = marker + "The user undid these edits of yours. What they created or changed is back to how it was " +
        "before them, whatever their results say:\n- move (one)";
      await prompt.fill("Move card");
      await button("Send").click();
      const original = await turn("edit");
      await original.commit("one", move(edited, 180));
      await original.done();
      await settled(edited.id, 1);
      await button("Undo reply").click();
      await checkRevision(3);
      await prompt.fill("Read");
      await button("Send").click();
      const read = await turn("edit");
      assert.equal(read.open.prompt, "Read" + note);
      await read.done();
      await settled(edited.id, 2);
      await prompt.fill("Keep draft");
      const editor = chat.getByRole("textbox", { name: "Edit message", exact: true });
      await button("Edit message").click();
      await expect(editor).toBeFocused();
      await expect(editor).toHaveValue("Read");
      await editor.fill("  ");
      await expect(button("Resend")).toBeDisabled();
      await editor.press("Escape");
      await expect(editor).toBeHidden();
      await expect(prompt).toHaveValue("Keep draft");
      await expect(prompt).toBeFocused();
      async function resend(message, revision, position) {
        const previous = (await state(edited.id)).conversation.at(-1);
        await button("Edit message").click();
        await expect(editor).toHaveValue(previous.prompt);
        await expect(button("Regenerate")).toBeDisabled();
        if (revision === 10) {
          await editor.fill(previous.prompt + " left");
          await expect(button("Resend")).toBeDisabled();
          await expect(chat.getByRole("status")).toHaveText("Replace [redacted]");
        }
        await editor.fill(message);
        if (revision === 4) {
          await shot("edit-message");
          await editor.press("Enter");
        } else await button("Resend").click();
        const response = await turn("edit");
        assert.equal(response.open.prompt, message + note);
        await checkRevision(revision - 1);
        await expect(button("Edit message")).toBeHidden();
        await response.commit("replacement", move(edited, position));
        await response.done();
        await settled(edited.id, 2);
        await checkRevision(revision);
        await expect(x).toHaveValue(String(position));
        await expect(prompt).toHaveValue("Keep draft");
        const turns = (await state(edited.id)).conversation;
        const visible = revision === 6 ? "Move [redacted]" : message;
        assert.deepEqual(turns.map(turn => turn.prompt), ["Move card", visible]);
        assert.notEqual(turns[1].id, previous.id);
        await expect(latest).toContainText(visible);
        await expect(chat).not.toContainText("Document changes since");
      }
      await resend("Move farther", 4, 224);
      await resend("Move token-blue", 6, 320);
      await shot("edit-replaced");
      await button("Undo reply").click();
      await checkRevision(7);
      await expect(x).toHaveValue("40");
      await button("Restore reply").click();
      await checkRevision(8);
      await expect(x).toHaveValue("320");
      await x.fill("96");
      await x.press("Enter");
      await checkRevision(9);
      await resend("Move back", 10, 288);
      await button("Undo reply").click();
      await checkRevision(11);
      await expect(x).toHaveValue("96");
      await shot("edit-manual");
      console.log("Edited latest prompt, rebuilt Undo note, kept draft and preserved the manual edit at X 96");
    }
    await verifyResend();

    async function verifyResize() {
      await byId("tabbar-new").click();
      const tab = await design();
      await attach("size", tab.id);
      const box = () => page.evaluate(id => window.testAgentBox(id), tab.id);
      await prompt.fill("Wider");
      await button("Send").click();
      const response = await turn("size");
      const resize = { kind: "resize", id: tab.layer, width: 200, height: 60 };
      await response.preview("size", resize);
      await expect(chat).toContainText("Preview 200 × 60");
      await expect.poll(previewPixels).toBeGreaterThan(100);
      await checkRevision(1);
      assert.deepEqual(await box(), [40, 40, 120, 80]);
      await shot("resize-preview");
      await response.commit("size", resize);
      await response.commit("size", resize);
      await response.done();
      assert.deepEqual(await settled(tab.id, 1), [{ state: "completed", calls: ["committed"] }]);
      await checkRevision(2);
      await expect.poll(previewPixels).toBe(0);
      await expect(chat).toContainText("Resize · Committed");
      assert.deepEqual(await box(), [40, 40, 200, 60]);
      await shot("resize-commit");
      await x.fill("96");
      await x.press("Enter");
      await checkRevision(3);
      await expect(button("Undo reply")).toBeHidden();
      await byId("undo").click();
      await checkRevision(4);
      await button("Undo reply").click();
      await checkRevision(5);
      assert.deepEqual(await box(), [40, 40, 120, 80]);
      await shot("resize-undo");
      await button("Restore reply").click();
      await checkRevision(6);
      assert.deepEqual(await box(), [40, 40, 200, 60]);
      await byId("redo").click();
      await checkRevision(7);
      assert.deepEqual(await box(), [96, 40, 200, 60]);
      await shot("resize-redo");
      console.log("One resize, reply Undo and Restore, manual Redo at X 96");
    }
    await verifyResize();

    async function verifyCombinedUpdate() {
      await byId("tabbar-new").click();
      const tab = await design();
      await attach("combined", tab.id);
      async function checkBox(revision, expected) {
        await checkRevision(revision);
        assert.deepEqual(await page.evaluate(id => window.testAgentBox(id), tab.id), expected);
      }
      await prompt.fill("Move and resize the card");
      await button("Send").click();
      const response = await turn("combined");
      const bounds = { x: 96, y: 120, width: 200, height: 60 };
      const update = { kind: "update_node", id: tab.layer, ...bounds };
      await response.preview("box", update);
      await expect(chat).toContainText("Preview 200 × 60 at X 96, Y 120");
      await expect.poll(previewPixels).toBeGreaterThan(100);
      assert.deepEqual((await state(tab.id)).preview.bounds, bounds);
      await checkBox(1, [40, 40, 120, 80]);
      await shot("combined-preview");
      await response.commit("box", update);
      await response.commit("box", update);
      await response.done();
      assert.deepEqual(await settled(tab.id, 1), [{ state: "completed", calls: ["committed"] }]);
      await expect.poll(previewPixels).toBe(0);
      await expect(chat).toContainText("Update node · Committed");
      await checkBox(2, [96, 120, 200, 60]);
      await shot("combined-commit");
      await button("Undo reply").click();
      await checkBox(3, [40, 40, 120, 80]);
      await shot("combined-undo");
      await button("Restore reply").click();
      await checkBox(4, [96, 120, 200, 60]);
      await shot("combined-restore");
      console.log("One update_node moved and resized the card, Undo and Restore each took one step");
    }
    await verifyCombinedUpdate();

    async function verifyOpacity() {
      await byId("tabbar-new").click();
      const tab = await design();
      await attach("opacity", tab.id);
      const cardPixel = () => panes.evaluate(canvas => {
        const ctx = canvas.getContext("2d");
        const point = ctx.getTransform().transformPoint({ x: 100, y: 80 });
        return [...ctx.getImageData(Math.round(point.x), Math.round(point.y), 1, 1).data];
      });
      const opaque = await cardPixel();
      await prompt.fill("Fade the card");
      await button("Send").click();
      const response = await turn("opacity");
      const update = { kind: "update_node", id: tab.layer, opacity: "0.5" };
      await response.preview("fade", update);
      await expect(chat).toContainText("Preview opacity: 0.5");
      await expect.poll(previewPixels).toBeGreaterThan(100);
      await checkRevision(1);
      assert.deepEqual(await cardPixel(), opaque);
      await shot("opacity-preview");
      await response.commit("fade", update);
      await response.commit("fade", update);
      await response.done();
      assert.deepEqual(await settled(tab.id, 1), [{ state: "completed", calls: ["committed"] }]);
      await checkRevision(2);
      await expect(chat).toContainText("Update node · Committed");
      await expect.poll(previewPixels).toBe(0);
      await expect.poll(async () => Math.max(...(await cardPixel()).map((channel, i) =>
        Math.abs(channel - opaque[i])))).toBeGreaterThan(8);
      const faded = await cardPixel();
      await shot("opacity-commit");
      await button("Undo reply").click();
      await checkRevision(3);
      await expect.poll(cardPixel).toEqual(opaque);
      await shot("opacity-undo");
      await button("Restore reply").click();
      await checkRevision(4);
      await expect.poll(cardPixel).toEqual(faded);
      await shot("opacity-restore");
      console.log("One opacity change, unchanged preview pixels inside the card, reply Undo and Restore");
    }
    await verifyOpacity();

    async function verifyDimensions() {
      await byId("tabbar-new").click();
      const tab = await design();
      await attach("dimensions", tab.id);
      const box = () => page.evaluate(id => window.testAgentBox(id), tab.id);
      await prompt.fill("Set width to 200, then height to 60");
      await button("Send").click();
      const response = await turn("dimensions");
      const width = { kind: "resize", id: tab.layer, width: 200 };
      const height = { kind: "resize", id: tab.layer, height: 60 };
      await response.preview("width", width);
      await expect(chat).toContainText("Preview 200 × 80");
      await expect.poll(previewPixels).toBeGreaterThan(100);
      await checkRevision(1);
      assert.deepEqual(await box(), [40, 40, 120, 80]);
      await shot("width-preview");
      await response.commit("width", width);
      await response.commit("width", width);
      await response.preview("height", height);
      await expect(chat).toContainText("Preview 200 × 60");
      await expect.poll(previewPixels).toBeGreaterThan(100);
      await checkRevision(2);
      assert.deepEqual(await box(), [40, 40, 200, 80]);
      await shot("height-preview");
      await response.commit("height", height);
      await response.commit("height", height);
      await response.done();
      assert.deepEqual(await settled(tab.id, 1), [{ state: "completed", calls: ["committed", "committed"] }]);
      await checkRevision(3);
      await expect.poll(previewPixels).toBe(0);
      assert.deepEqual(await box(), [40, 40, 200, 60]);
      await shot("dimensions-commit");
      await button("Undo reply").click();
      await checkRevision(5);
      assert.deepEqual(await box(), [40, 40, 120, 80]);
      await shot("dimensions-undo");
      await button("Restore reply").click();
      await checkRevision(7);
      assert.deepEqual(await box(), [40, 40, 200, 60]);
      await shot("dimensions-restore");
      console.log("Width then height in one reply, grouped Undo and Restore");
    }
    await verifyDimensions();

    async function verifyAxes() {
      await page.locator("#open-fig-file").setInputFiles(join(capture, "axes.fig"));
      await checkRevision(0);
      const tab = await activeId();
      const id = await readFile(join(capture, "axes.id"), "utf8");
      await attach("axes", tab);
      async function position(revision, x, y) {
        await checkRevision(revision);
        const box = await page.evaluate(tab => window.testAgentBox(tab, true), tab);
        assert.deepEqual(box, [x, y, 120, 80]);
      }
      await prompt.fill("Set X to 20, then Y to 40");
      await button("Send").click();
      const response = await turn("axes");
      const horizontal = { kind: "move", id, x: 20 };
      const vertical = { kind: "move", id, y: 40 };
      await response.preview("x", horizontal);
      await expect(chat).toContainText("Preview at X 20, Y 30");
      await expect.poll(previewPixels).toBeGreaterThan(100);
      assert.deepEqual((await state(tab)).preview.bounds, { x: 100, y: 90, width: 120, height: 80 });
      await position(0, 90, 90);
      await shot("x-preview");
      await response.commit("x", horizontal);
      await response.commit("x", horizontal);
      await response.preview("y", vertical);
      await expect(chat).toContainText("Preview at X 20, Y 40");
      await expect.poll(previewPixels).toBeGreaterThan(100);
      assert.deepEqual((await state(tab)).preview.bounds, { x: 100, y: 100, width: 120, height: 80 });
      await position(1, 100, 90);
      await shot("y-preview");
      await response.commit("y", vertical);
      await response.commit("y", vertical);
      await response.done();
      assert.deepEqual(await settled(tab, 1), [{ state: "completed", calls: ["committed", "committed"] }]);
      await position(2, 100, 100);
      await expect.poll(previewPixels).toBe(0);
      await shot("axes-commit");
      await button("Undo reply").click();
      await position(4, 90, 90);
      await shot("axes-undo");
      await button("Restore reply").click();
      await position(6, 100, 100);
      await shot("axes-restore");
      console.log("Nested X then Y, canvas bounds, grouped Undo and Restore");
    }
    await verifyAxes();

    assert.deepEqual(errors, []);
    console.log(engine.name(), browser.version(), "workspace agent wiring passed");
  } finally {
    await browser.close();
  }
}

try {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const origin = "http://127.0.0.1:" + server.address().port;
  for (const engine of [chromium, webkit]) await run(engine, origin);
} finally {
  server.close();
}
