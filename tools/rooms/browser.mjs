import assert from "node:assert/strict";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { resolve, sep } from "node:path";
import { chromium } from "@playwright/test";

const negativeControl = process.argv.includes("--negative-control");
const html = `<!doctype html><style>html,body,#mount { margin:0; height:100% }</style>
<div hidden><div id="workspace-tabs"></div></div><div id="mount"></div>
<script type="module">
  import { roster } from "/workspace/index.mjs";
  window.workspace = new roster["drawing-view"].view({
    element: document.querySelector("#mount"), events: { emit() {} },
  });
</script>`;
const site = resolve("site");
const types = { js: "text/javascript", mjs: "text/javascript", wasm: "application/wasm" };
const server = createServer(async (req, res) => {
  const path = new URL(req.url, "http://localhost").pathname;
  if (path === "/") return res.writeHead(200, { "Content-Type": "text/html" }).end(html);
  try {
    const file = resolve(site, "." + decodeURIComponent(path));
    if (!file.startsWith(site + sep)) throw Error("outside site");
    const data = await readFile(file);
    res.writeHead(200, { "Content-Type": types[path.split(".").at(-1)] ?? "application/octet-stream" }).end(data);
  } catch {
    res.writeHead(404).end();
  }
});
const browser = await chromium.launch();
let networkRequests = 0;
try {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const origin = "http://127.0.0.1:" + server.address().port;
  const context = await browser.newContext({ viewport: { width: 1100, height: 700 } });
  await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin });
  const errors = [];
  await context.route("**/*", route => {
    if (new URL(route.request().url()).origin === origin) return route.continue();
    networkRequests++;
    return route.abort();
  });
  await context.routeWebSocket(/.*/, socket => { networkRequests++; socket.close(); });
  const host = await context.newPage();
  const guest = await context.newPage();
  for (const page of [host, guest]) {
    page.on("pageerror", error => errors.push(error.message));
    page.setDefaultTimeout(7000);
    await page.goto(origin);
    await page.waitForFunction(() => window.workspace?.language);
    await page.evaluate(() => workspace.open());
  }
  const button = (page, name) => page.getByRole("button", { name, exact: true });
  assert.equal(await button(host, "Share").count(), 1, "workspace is missing its Share control");
  await host.evaluate(() => workspace.apply({ kind: "create", name: "Room witness", x: 20, y: 30, width: 80, height: 60 }));
  const id = await host.evaluate(() => workspace.state.rows.find(row => row.name === "Room witness").id);
  const waitX = (page, x, timeout = 7000) => page.waitForFunction(
    ([id, x]) => workspace.state.rows.find(row => row.id === id)?.x === x, [id, x], { timeout });
  const move = (page, x) => page.evaluate(([id, x]) => workspace.apply({ kind: "move", id, x, y: 30 }), [id, x]);
  await button(host, "Share").click();
  const hostPanel = host.getByRole("dialog", { name: "Share room" });
  await hostPanel.getByText("Anyone holding this link can edit this document.", { exact: true }).waitFor();
  const link = await hostPanel.getByRole("textbox", { name: "Room link" }).inputValue();
  assert.ok(new URL(link).searchParams.get("room"));
  await hostPanel.getByRole("button", { name: "Copy link" }).click();
  assert.equal(await host.evaluate(() => navigator.clipboard.readText()), link);
  await hostPanel.getByRole("textbox", { name: "Guest name" }).fill("Host");
  await hostPanel.getByRole("textbox", { name: "Guest name" }).press("Tab");
  const original = await guest.evaluate(() => workspace.active);
  await button(guest, "Join").click();
  const join = guest.getByRole("dialog", { name: "Join room" });
  await join.getByRole("textbox", { name: "Room link or ID" }).fill("not a room");
  await join.getByRole("button", { name: "Join room" }).click();
  await join.getByRole("alert").waitFor();
  assert.equal(await guest.evaluate(() => workspace.active), original);
  await join.getByRole("textbox", { name: "Room link or ID" }).fill(link);
  await join.getByRole("button", { name: "Join room" }).click();
  await waitX(guest, 20);
  assert.notEqual(await guest.evaluate(() => workspace.active), original);
  const guestPanel = guest.getByRole("dialog", { name: "Share room" });
  await guestPanel.getByRole("textbox", { name: "Guest name" }).fill("Guest witness");
  await guestPanel.getByRole("textbox", { name: "Guest name" }).press("Tab");
  await hostPanel.getByText("Guest witness", { exact: true }).waitFor();
  await guestPanel.getByText("Host", { exact: true }).waitFor();
  await Promise.all([hostPanel, guestPanel].map(panel => panel.getByText("1 peer", { exact: true }).waitFor()));
  const roomTab = await guest.evaluate(original => {
    const roomTab = workspace.active;
    workspace.command("activate", { key: original });
    const ask = workspace.ask;
    const writing = new Promise(resolve => { window.finishSave = resolve; });
    workspace.ask = async function (worker, message) {
      if (message.op === "save") {
        await writing;
        workspace.ask = ask;
      }
      return ask.call(this, worker, message);
    };
    workspace.command("saveCopy");
    return roomTab;
  }, original);
  await button(guest, "Join").click();
  await join.getByRole("textbox", { name: "Room link or ID" }).fill(link);
  await join.getByRole("button", { name: "Join room" }).click();
  await join.getByRole("alert").waitFor();
  assert.equal(await guest.evaluate(() => workspace.active), original, "Join must not switch tabs during Save Copy");
  await guest.evaluate(() => window.finishSave());
  await guest.waitForFunction(() => !workspace.busy);
  await join.getByRole("button", { name: "Join room" }).click();
  await guestPanel.getByText("Host", { exact: true }).waitFor();
  assert.equal(await guest.evaluate(() => workspace.active), roomTab);
  await waitX(guest, 20);
  await host.locator("section:visible canvas[tabindex]").first().hover({ position: { x: 50, y: 80 } });
  await guest.waitForFunction(() => workspace.tabs.get(workspace.active).room.peers.some(peer => peer.presence.cursor));
  await guestPanel.getByRole("button", { name: "Follow Host" }).click();
  await guestPanel.getByRole("button", { name: "Unfollow Host" }).waitFor();
  await guest.waitForFunction(() => !workspace.busy);
  await guest.evaluate(() => workspace.command("toggleUI"));
  assert.ok(await guest.evaluate(() => workspace.tabs.get(workspace.active).anchors?.[0]),
    "hiding panels should save the pane anchor while the layer stays visible");
  await host.evaluate(() => workspace.navigate(0, { x: 104, y: 86, zoom: 1.5 }));
  await guest.waitForFunction(() => workspace.state.camera?.x === 104 && workspace.state.camera?.zoom === 1.5);
  assert.equal(await guest.evaluate(() => workspace.panes[0].scale), 1.5,
    "the painted viewport should follow the host even with panels hidden");
  await guest.waitForFunction(() => !workspace.busy);
  await guest.evaluate(() => workspace.command("toggleUI"));
  await guestPanel.getByRole("button", { name: "Unfollow Host" }).click();
  await guestPanel.getByRole("button", { name: "Follow Host" }).waitFor();
  await move(host, 40);
  await waitX(guest, 40);
  if (negativeControl) await guest.evaluate(() => {
    const post = BroadcastChannel.prototype.postMessage;
    BroadcastChannel.prototype.postMessage = function (data) {
      if (data.kind !== "action" || data.name !== "yjs-update") return post.call(this, data);
      window.droppedRoomUpdate = true;
    };
  });
  await move(guest, 60);
  await waitX(guest, 60);
  if (negativeControl) {
    await guest.waitForFunction(() => window.droppedRoomUpdate);
    try { await waitX(host, 60, 1000); }
    catch (error) {
      if (error.name !== "TimeoutError") throw error;
      const x = await host.evaluate(id => workspace.state.rows.find(row => row.id === id)?.x, id);
      assert.equal(x, 40);
      console.error("FAIL browser room divergence: guest X=60, host missed dropped Yjs update");
      process.exitCode = 1;
    }
    assert.equal(process.exitCode, 1, "dropped room update did not cause divergence");
  } else {
    await waitX(host, 60);
    await host.screenshot({ path: process.env.ROOM_SCREENSHOT || "/tmp/0402-step5-rooms.png" });
    await guestPanel.getByRole("button", { name: "Leave" }).click();
    await hostPanel.getByText("0 peers", { exact: true }).waitFor();
    assert.equal(await hostPanel.getByText("Guest witness", { exact: true }).count(), 0);
    await move(host, 100);
    await waitX(host, 100);
    await guest.evaluate(() => workspace.ask(workspace.worker, { op: "automationSnapshot" })).then(state =>
      assert.equal(state.rows.find(row => row.id === id)?.x, 60));
    console.log("PASS browser Share/Join, peer presence, bidirectional edits and detached local copy");
  }
  assert.deepEqual(errors, []);
  assert.equal(networkRequests, 0);
  console.log(JSON.stringify({ browser: browser.version(), networkRequests, negativeControl }));
} finally {
  await browser.close();
  server.close();
}
