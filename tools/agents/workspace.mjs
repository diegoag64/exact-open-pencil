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
    async function turn(key) {
      const { id } = await next(key, "credential");
      await reply(key, { id, type: "credential", credential: secret });
      const open = await next(key, "open");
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
    const settled = async (id, count) => {
      await page.waitForFunction(({ id, count }) => {
        const turns = window.testAgentState(id)?.conversation;
        return turns?.length === count && turns.at(-1).state !== "streaming";
      }, { id, count });
      const snapshot = await state(id);
      assert.ok(!JSON.stringify(snapshot).includes(secret), "the provider secret reached the workspace state");
      return snapshot.conversation.map(turn => ({ state: turn.state, calls: turn.calls.map(call => call.state) }));
    };
    const shot = name => page.screenshot({ path: join(capture, engine.name() + "-" + name + ".png") });

    await byId("welcome-skip").click();
    const a = await design();
    await byId("tabbar-new").click();
    const b = await design();
    await byId("tab-" + a.id).click();
    await checkRevision(1);
    const move = (tab, x, y = 40) => ({ kind: "move", id: tab.layer, x, y });

    await attach("A", a.id);
    // Replace the pane that was in view when the provider attached.
    const panes = page.locator("canvas[tabindex]:visible");
    await page.evaluate(() => window.testCommand("splitRight"));
    await expect(panes).toHaveCount(2);
    await page.evaluate(() => window.testCommand("closePane", { index: 0 }));
    await expect(panes).toHaveCount(1);
    await checkRevision(1);
    await control(a.id, "send", "Move the card right");
    let current = await turn("A");
    assert.equal(current.open.prompt, "Move the card right");
    await current.preview("first", move(a, 360, 200));
    await page.waitForFunction(id => window.testAgentState(id)?.preview, a.id);
    await checkRevision(1);
    assert.equal((await card(a.id)).x, 40);
    await shot("before");
    await current.commit("first", move(a, 360, 200));
    await current.say("Moved with " + secret);
    await current.done();
    assert.deepEqual(await settled(a.id, 1), [{ state: "completed", calls: ["committed"] }]);
    await checkRevision(2);
    assert.deepEqual([(await card(a.id)).x, (await card(a.id)).y], [360, 200]);
    await expect(board).toHaveAttribute("data-dirty", "true");
    await shot("moved");
    console.log("Commit: preview left x=40 at revision 1; commit refreshed the canvas to x=360 at revision 2");

    await control(a.id, "undo");
    await checkRevision(3);
    assert.equal((await card(a.id)).x, 40);
    await shot("undone");
    console.log("Undo: agent control restored x=40 at revision 3");

    await control(a.id, "regenerate");
    current = await turn("A");
    await byId("tab-" + b.id).click();
    await checkRevision(1);
    await current.commit("first", move(a, 300));
    await current.done();
    assert.deepEqual((await settled(a.id, 2)).at(-1), { state: "completed", calls: ["committed"] });
    await page.waitForFunction(id => window.testAutomationProjection(id).rows[0].x === 300, a.id);
    assert.equal((await card(b.id)).x, 40);
    await checkRevision(1);
    await byId("tab-" + a.id).click();
    await checkRevision(4);
    console.log("Switch tabs mid-stream: parked document moved to x=300; visible document unchanged");

    await control(a.id, "send", "Revoke me");
    current = await turn("A");
    await control(a.id, "revoke");
    await next("A", "abort");
    await current.commit("late", move(a, 500));
    await control(a.id, "send", "Refused");
    assert.deepEqual((await settled(a.id, 3)).at(-1), { state: "revoked", calls: [] });
    await checkRevision(4);
    assert.equal((await card(a.id)).x, 300);
    console.log("Revoke mid-stream: provider aborted; late commit and new prompt wrote nothing");

    await byId("tab-" + b.id).click();
    await checkRevision(1);
    await attach("B", b.id);
    await control(b.id, "send", "Close me");
    await turn("B");
    await byId("close").click();
    await byId("close-discard").click();
    await expect(byId("tab-" + b.id)).toHaveCount(0);
    await next("B", "abort");
    console.log("Close tab mid-stream: provider aborted");

    await page.locator("#open-fig-file").setInputFiles(join(capture, "nested.fig"));
    await checkRevision(0);
    const nested = { id: await activeId(), layer: await readFile(join(capture, "nested.id"), "utf8") };
    await attach("nested", nested.id);
    await control(nested.id, "send", "Move a nested frame");
    current = await turn("nested");
    await current.commit("overflow", move(nested, 10000));
    await current.commit("safe", move(nested, 20));
    await current.done();
    assert.deepEqual(await settled(nested.id, 1), [{ state: "completed", calls: ["refused", "committed"] }]);
    await checkRevision(1);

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
