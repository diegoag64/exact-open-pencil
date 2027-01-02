import assert from "node:assert/strict";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { resolve, sep } from "node:path";
import { chromium, expect, webkit } from "@playwright/test";
import { createDocumentGraph } from "@open-pencil/core";
import { figFormat } from "@open-pencil/core/io";
import { SceneGraph } from "@open-pencil/scene-graph";
import { readComments, writeComments } from "@open-pencil/scene-graph/comments";
import { attachMqttRelay } from "./mqtt-relay.mjs";
import { startStunServer } from "./stun-server.mjs";

const negativeControl = process.argv.includes("--negative-control");
const html = `<!doctype html><style>html,body,#mount { margin:0; height:100% }</style>
<div hidden><div id="workspace-tabs"></div></div><div id="mount"></div>
<script type="module">
  import { roster } from "/workspace/index.mjs";
  window.workspace = new roster["drawing-view"].view({
    element: document.querySelector("#mount"), events: { emit() {} }, roomTransport: window.roomTransportOptions,
  });
</script>`;
const site = resolve("site");
const types = { js: "text/javascript", mjs: "text/javascript", wasm: "application/wasm" };
async function serveWorkspace(req, res) {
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
}
const server = createServer(serveWorkspace);
const relay = attachMqttRelay(server);
const browser = await chromium.launch();
let networkRequests = 0;

const commentList = page => page.getByRole("list", { name: "Comments", exact: true });
const comments = page => commentList(page).getByRole("listitem");
const onlyPage = page => page.getByRole("checkbox", { name: "Only current page" });
const hideComments = page => page.getByRole("checkbox", { name: "Hide comments" });
const searchComments = page => page.getByRole("searchbox", { name: "Search comments" });
const onlyMine = page => page.getByRole("checkbox", { name: "Only my threads" });
const commentSort = page => page.getByRole("combobox", { name: "Filter and sort" });
const threadTexts = page => comments(page).locator('[data-action="open"] span');
const threadPlaces = page => comments(page).locator('[data-action="open"] small');
const spacingThread = page => comments(page).filter({ hasText: "Check the spacing" });
const openSpacing = page => spacingThread(page).getByRole("button", {
  name: "Trystero guest: Check the spacing <16 px>", exact: true,
});
const pins = page => page.locator('[data-slot="comment-pin"]');
const clusters = page => page.locator('[data-slot="comment-cluster"]');
const spacingPin = page => pins(page).and(page.getByLabel("Trystero guest: Check the spacing <16 px>", { exact: true }));
const card = page => page.locator('[data-slot="comment-thread"]:visible');
const cardReply = page => card(page).getByRole("textbox", { name: "Reply" });
const dirty = (page, before) => page.waitForFunction(
  revision => !workspace.busy && workspace.state.dirty && workspace.state.revision > revision, before);

async function saveCopy(page) {
  await page.waitForFunction(() => !workspace.busy);
  await page.evaluate(() => workspace.command("saveCopy"));
  await page.waitForFunction(() => !workspace.busy && !workspace.state.dirty);
  return page.evaluate(() => workspace.state.revision);
}

async function namePeer(page, name) {
  const input = page.getByRole("textbox", { name: "Guest name" });
  await input.fill(name);
  await input.press("Tab");
}

async function openTiedThreads(page) {
  const graph = new SceneGraph();
  const second = graph.addPage("Second");
  const started = "2026-01-04T00:00:00Z";
  const thread = (id, text, createdAt) => ({
    id, text, createdAt, updatedAt: createdAt, author: "Ada", pageId: graph.getPages()[0].id,
    x: 0, y: 0, resolved: false, replies: [],
  });
  writeComments(graph, [
    thread("z", "Check contrast", started),
    thread("a", "Align labels", started),
    thread("b", "Review spacing", "2026-01-01T00:00:00Z"),
    { ...thread("gone", "Deleted note", "2026-01-02T00:00:00Z"), deleted: true },
    { ...thread("other", "Check margins", "2026-01-03T00:00:00Z"), pageId: second.id,
      pageName: "Former name", x: 720, y: -240 },
  ]);
  const bytes = new Uint8Array((await figFormat.writeDocument(graph)).data);
  await page.evaluate(data => workspace.open(new File([data], "Ties.fig")), bytes);
}

async function checkTiedThreads(host, guest) {
  const ties = ["Check contrast", "Align labels"];
  const newest = [...ties, "Review spacing"];
  for (const page of [host, guest]) {
    await page.locator(".room-comments li").first().waitFor();
    if (page === host && process.env.ROOM_ALL_PAGES)
      await host.screenshot({ path: process.env.ROOM_ALL_PAGES });
    assert.equal(await onlyPage(page).count(), 1, "Share is missing Only current page");
    await expect(onlyPage(page)).not.toBeChecked();
    await expect(threadPlaces(page)).toHaveText(["#4 · Page 1", "#5 · Page 1", "#3 · Second", "#1 · Page 1"]);
    await onlyPage(page).check();
    await expect(comments(page)).toHaveCount(3);
    if (page === host && process.env.ROOM_SORT_BEFORE)
      await host.screenshot({ path: process.env.ROOM_SORT_BEFORE });
    assert.equal(await commentSort(page).count(), 1, "Share is missing comment sorting");
    await expect(commentSort(page)).toHaveValue("newest");
    await expect(threadTexts(page)).toHaveText(newest);
    if (page === host && process.env.ROOM_SORT_TIES)
      await host.screenshot({ path: process.env.ROOM_SORT_TIES });
    await expect(threadPlaces(page)).toHaveText(["#4 · Page 1", "#5 · Page 1", "#1 · Page 1"]);
    await expect(comments(page).first().getByRole("button", { name: "Ada: Check contrast" }))
      .toHaveAccessibleDescription("#4 · Page 1");
    await commentSort(page).selectOption({ label: "Oldest first" });
    await expect(threadTexts(page)).toHaveText(["Review spacing", ...ties]);
    await expect(threadPlaces(page)).toHaveText(["#1 · Page 1", "#4 · Page 1", "#5 · Page 1"]);
    await commentSort(page).selectOption({ label: "Newest first" });
    await page.evaluate(() => workspace.command("nextPage"));
    await expect(threadTexts(page)).toHaveText(["Check margins"]);
    await expect(threadPlaces(page)).toHaveText(["#3 · Second"]);
    if (page === guest && process.env.ROOM_NUMBER_SECOND)
      await guest.screenshot({ path: process.env.ROOM_NUMBER_SECOND });
    await page.evaluate(() => workspace.navigate(0, { x: 15, y: 25, zoom: 2 }));
    await page.evaluate(() => workspace.command("previousPage"));
    await expect(threadTexts(page)).toHaveText(newest);
    await expect(threadPlaces(page)).toHaveText(["#4 · Page 1", "#5 · Page 1", "#1 · Page 1"]);
  }
  await checkCrossPageThread(host, guest);
  await guest.evaluate(() => workspace.navigate(0, { x: 50, y: 37.5, zoom: 1 }));
  await expectCluster(guest, 3);
  if (process.env.ROOM_VISIBLE) await guest.screenshot({ path: process.env.ROOM_VISIBLE });
  assert.equal(await hideComments(guest).count(), 1, "Share is missing Hide comments");
  await expect(hideComments(guest)).not.toBeChecked();
  await hideComments(guest).press("Space");
  await expect(hideComments(guest)).toBeFocused();
  await expect(clusters(guest)).toHaveCount(0);
  await expect(threadTexts(guest)).toHaveText(newest);
  await expectCluster(host, 3);
  if (process.env.ROOM_HIDDEN) await guest.screenshot({ path: process.env.ROOM_HIDDEN });
  console.log("PASS Hide comments keeps Share results and the other peer's cluster");
  console.log("PASS document numbers across pages, deleted threads and tied dates in both directions on both tabs");
}

async function checkCrossPageThread(host, guest) {
  const share = host.getByRole("button", { name: "Share", exact: true });
  const draft = host.getByRole("textbox", { name: "Add a comment" });
  await host.waitForFunction(() => !workspace.busy);
  await host.evaluate(() => workspace.command("selectAll"));
  await host.waitForFunction(() => !workspace.busy);
  const { revision, visit } = await host.evaluate(() => ({
    revision: workspace.state.revision, visit: workspace.state.visit,
  }));
  assert.equal(await host.evaluate(() => workspace.state.selection.length), 1);
  await draft.fill("Page one draft");
  await comments(host).first().getByRole("button", { name: "Reply" }).click();
  await host.getByRole("textbox", { name: "Reply" }).fill("Contrast draft");
  await searchComments(host).fill("margins");
  await expect(host.getByText("No comments match.")).toBeVisible();
  await onlyPage(host).press("Space");
  await expect(threadPlaces(host)).toHaveText(["#3 · Second"]);
  // The source searches the stored page name but displays the current one.
  await searchComments(host).fill("Former name");
  await expect(threadPlaces(host)).toHaveText(["#3 · Second"]);
  await expect(comments(host).getByRole("button")).toHaveCount(1);
  await expect(onlyPage(guest)).toBeChecked();
  await expect(comments(guest)).toHaveCount(3);
  await expect(clusters(host)).toHaveText("3");
  const open = comments(host).getByRole("button", { name: "Ada: Check margins" });
  await expect(open).toHaveAccessibleDescription("#3 · Second");
  await open.press("Enter");
  await expect(cardReply(host)).toBeFocused();
  await host.waitForFunction(() => !workspace.busy);
  assert.deepEqual(await host.evaluate(() => {
    const { pageName, selection, camera } = workspace.state;
    return { pageName, selection, camera };
  }), { pageName: "Second", selection: [], camera: { x: 720, y: -240, zoom: 2 } });
  await expect(pins(host)).toHaveAccessibleName("Ada: Check margins");
  await expect(cardReply(host)).toHaveValue("");
  await cardReply(host).fill("Margin draft");
  if (process.env.ROOM_OTHER_PAGE) await host.screenshot({ path: process.env.ROOM_OTHER_PAGE });
  await host.keyboard.press("Escape");
  await expect(pins(host)).toBeFocused();
  await share.click();
  await expect(draft).toHaveValue("");
  await searchComments(host).fill("");
  await comments(host).getByRole("button", { name: "Ada: Check contrast" }).click();
  await expect(cardReply(host)).toBeFocused();
  await expect(cardReply(host)).toHaveValue("Contrast draft");
  await host.waitForFunction(() => !workspace.busy);
  await host.keyboard.press("Escape");
  await share.click();
  await expect(draft).toHaveValue("Page one draft");
  // Returning to the same page must not revive a reply from its previous visit.
  await assert.rejects(host.evaluate(visit => {
    const { room, worker } = workspace.tabs.get(workspace.active);
    return workspace.ask(worker, {
      op: "roomAddComment", roomId: room.id, pageId: workspace.state.page, visit,
      threadId: room.comments.find(thread => thread.text === "Check contrast").id, text: "Late reply",
    });
  }, visit), /Page changed/);
  await host.evaluate(() => workspace.command("splitRight"));
  const left = () => host.evaluate(() => ({
    page: workspace.state.panePages?.[0].page ?? workspace.state.page,
    camera: workspace.state.paneCameras[0], visit: workspace.state.paneVisits[0],
  }));
  const before = await left();
  await comments(host).getByRole("button", { name: "Ada: Check margins" }).click();
  await expect(cardReply(host)).toHaveValue("Margin draft");
  await host.waitForFunction(() => !workspace.busy);
  assert.deepEqual(await left(), before);
  assert.equal(await host.evaluate(() => workspace.state.activePane), 1);
  await host.keyboard.press("Escape");
  await host.evaluate(() => workspace.command("closePane", { index: 1 }));
  await share.click();
  await expect(draft).toHaveValue("Page one draft");
  assert.equal(await host.evaluate(() => workspace.state.revision), revision);
  await host.evaluate(() => workspace.command("splitRight"));
  await comments(host).getByRole("button", { name: "Ada: Check margins" }).click();
  await expect(cardReply(host)).toBeFocused();
  await host.keyboard.press("Escape");
  const panes = host.locator("section:visible");
  await panes.first().locator(".activate").click();
  await host.waitForFunction(() => !workspace.busy && workspace.state.activePane === 0);
  const margin = pins(panes.nth(1)).and(host.getByRole("button", { name: "Ada: Check margins", exact: true }));
  const menu = host.locator(".comment-menu:popover-open");
  await margin.click({ button: "right" });
  const resolve = menu.getByRole("menuitem", { name: "Resolve", exact: true });
  assert.equal(await resolve.count(), 1, "Pin menu is missing Resolve");
  await assert.rejects(host.evaluate(() => {
    const { room, worker } = workspace.tabs.get(workspace.active);
    const thread = room.comments.find(thread => thread.text === "Check margins");
    return workspace.ask(worker, {
      op: "roomResolveComment", roomId: room.id, threadId: thread.id,
      pageId: thread.pageId, pane: 1, visit: workspace.state.paneVisits[1] + 1,
    });
  }), /Page changed/);
  await host.evaluate(() => {
    const ask = workspace.ask;
    const probe = window.commentFocusProbe = { attempts: [], zooms: [], error: null };
    const advance = new Promise(resolve => { probe.advance = resolve; });
    const refresh = workspace.refreshAutomationTab;
    workspace.refreshAutomationTab = function (...args) {
      if (probe.attempts.length === 1) probe.changed = true;
      return refresh.apply(this, args);
    };
    workspace.ask = async function (worker, request, ...rest) {
      if (request.op === "zoomPane") probe.zooms.push(request.index);
      if (request.op !== "focusPane" || request.index !== 1) return ask.call(this, worker, request, ...rest);
      probe.attempts.push(request.revision);
      if (probe.attempts.length !== 1) return ask.call(this, worker, request, ...rest);
      await advance;
      try {
        return await ask.call(this, worker, request, ...rest);
      } catch (error) {
        probe.error = error.message;
        throw error;
      }
    };
    probe.restore = () => { workspace.ask = ask; workspace.refreshAutomationTab = refresh; };
  });
  await resolve.click();
  await expect(margin).toHaveCount(0);
  await host.waitForFunction(() => window.commentFocusProbe.attempts.length === 1);
  await expect(panes.nth(1).locator("canvas[tabindex]")).toBeFocused();
  await host.keyboard.press("Control+Equal");
  await guest.waitForFunction(() => !workspace.busy && !workspace.tabs.get(workspace.active).automationRefresh);
  await guest.evaluate(() => {
    const { id, x, y } = workspace.state.rows.find(row => row.name === "Room witness");
    return workspace.apply({ kind: "move", id, x, y: y + 1 });
  });
  await host.waitForFunction(() => window.commentFocusProbe.changed);
  await host.evaluate(() => window.commentFocusProbe.advance());
  await host.waitForFunction(() => window.commentFocusProbe.error);
  assert.equal(await host.evaluate(() => window.commentFocusProbe.error), "Revision changed");
  await expect(panes.nth(1).locator("canvas[tabindex]")).toBeFocused();
  await host.waitForFunction(() => workspace.state.activePane === 1);
  const attempts = await host.evaluate(() => {
    const probe = window.commentFocusProbe;
    probe.restore();
    delete window.commentFocusProbe;
    return { revisions: probe.attempts, zooms: probe.zooms };
  });
  assert.equal(attempts.revisions.length, 2);
  assert.ok(attempts.revisions[1] > attempts.revisions[0], "Pane activation must retry against a newer revision");
  assert.deepEqual(attempts.zooms, [], "Zoom In dispatched before the focused pane became active");
  await host.waitForFunction(() => !workspace.busy && !workspace.tabs.get(workspace.active).automationRefresh);
  const scales = () => host.evaluate(() => workspace.panes.slice(0, 2).map(pane => pane.scale));
  const [leftScale, rightScale] = await scales();
  await host.keyboard.press("Control+Equal");
  await host.waitForFunction(([left, right]) => !workspace.busy &&
    (workspace.panes[0].scale !== left || workspace.panes[1].scale !== right), [leftScale, rightScale]);
  const [nextLeft, nextRight] = await scales();
  assert.equal(nextLeft, leftScale, "Zoom In changed the other pane after resolving a pin");
  assert.ok(nextRight > rightScale, "Zoom In did not zoom the focused pane");
  assert.equal(await host.evaluate(() => workspace.state.activePane), 1);
  if (process.env.ROOM_SPLIT_FOCUS_CAPTURE) await host.screenshot({ path: process.env.ROOM_SPLIT_FOCUS_CAPTURE });
  await panes.first().locator(".activate").click();
  await host.waitForFunction(() => !workspace.busy && workspace.state.activePane === 0);
  await share.click();
  const showResolved = host.getByRole("checkbox", { name: "Show resolved comments" });
  await showResolved.check();
  await share.click();
  await margin.click({ button: "right" });
  await menu.getByRole("menuitem", { name: "Reopen", exact: true }).click();
  await expect(margin).not.toHaveAttribute("data-resolved", "");
  await host.evaluate(() => workspace.command("closePane", { index: 1 }));
  await share.click();
  await showResolved.uncheck();
  await onlyPage(host).check();
  console.log("PASS local page filter, cross-page thread camera, selection and page and reply drafts");
  console.log("PASS Zoom In targets the split pane focused after pin resolution");
}

async function expectPeerOrder(host, guest) {
  const oldest = [/Check the spacing/, "Looks good", /^Long comment/];
  await expect(threadTexts(host)).toHaveText(oldest.toReversed());
  await expect(threadTexts(guest)).toHaveText(oldest);
  await expect(threadPlaces(host)).toHaveText(["#3 · Page 1", "#2 · Page 1", "#1 · Page 1"]);
  await expect(threadPlaces(guest)).toHaveText(["#1 · Page 1", "#2 · Page 1", "#3 · Page 1"]);
}

async function checkMyThreads(host, guest) {
  // The guest has just replied to the host while that conversation was filtered out.
  await expect(onlyMine(guest)).toBeChecked();
  await expect(threadTexts(guest)).toHaveText([/Check the spacing/, "Looks good"]);
  await expect(onlyMine(host)).not.toBeChecked();
  await onlyMine(host).check();
  await expect(comments(host)).toHaveCount(1);
  await expect(comments(host)).toContainText("Looks good");
  await expect(pins(host)).toHaveCount(2);
  if (process.env.ROOM_MINE_SCREENSHOT) await host.screenshot({ path: process.env.ROOM_MINE_SCREENSHOT });
  await searchComments(host).fill("spacing");
  await expect(comments(host)).toHaveCount(0);
  await expect(host.getByText("No comments match.")).toBeVisible();
  await searchComments(host).fill("updated");
  await expect(comments(host)).toHaveCount(1);
  await expect(threadPlaces(host)).toHaveText(["#2 · Page 1"]);
  await expect(host.getByRole("textbox", { name: "Reply" })).toHaveValue("Thanks!");
  await onlyMine(host).uncheck();
  await searchComments(host).fill("");

  await namePeer(guest, "TRYSTERO GUEST");
  await expect(comments(guest)).toHaveCount(0);
  await expect(guest.getByText("No comments match.")).toBeVisible();
  await namePeer(guest, "  Trystero host  ");
  await expect(comments(guest)).toHaveCount(1);
  await expect(comments(guest)).toContainText("Looks good");
  await namePeer(guest, "   ");
  const guestName = guest.getByRole("textbox", { name: "Guest name" });
  await expect(guestName).toHaveValue(/^[A-Z][a-z]+ [A-Z][a-z]+$/);
  await expect(host.getByRole("list", { name: "Peers" })).toHaveText(new RegExp(await guestName.inputValue()));
  await expect(comments(guest)).toHaveCount(0);
  await namePeer(guest, "Trystero\t guest");
  await expect(comments(guest)).toHaveCount(2);
  await expect(guestName).toHaveValue("Trystero guest");
  await expect(guest.getByRole("textbox", { name: "Add a comment" })).toHaveValue("New thread draft");
  await onlyMine(guest).uncheck();
  console.log("PASS Only my threads, guest names, live participation, search, pins and drafts");
}

async function checkCommentSearch(host, guest) {
  const search = searchComments(host);
  const reply = host.getByRole("textbox", { name: "Reply" });
  if (process.env.ROOM_SEARCH_BEFORE) await host.screenshot({ path: process.env.ROOM_SEARCH_BEFORE });
  assert.equal(await search.count(), 1, "Share is missing Search comments");
  const revisions = () => Promise.all([host, guest].map(page => page.evaluate(() => workspace.state.revision)));
  const before = await revisions();
  await checkMyThreads(host, guest);
  await search.fill("  SPACİNG  ");
  await expect(comments(host)).toHaveCount(1);
  await expect(openSpacing(host)).toBeVisible();
  await expect(reply).toHaveAccessibleDescription("Trystero host · Looks good");
  await expect(reply).toHaveValue("Thanks!");
  await expect(comments(guest)).toHaveCount(2);
  await expect(pins(host)).toHaveCount(2);
  await search.fill("Trystero guest");
  await expect(threadTexts(host)).toHaveText(["Looks good", /Check the spacing/]); // Reply and thread author.
  await search.fill("Page 1");
  await expect(comments(host)).toHaveCount(2);
  await search.fill("Cross-context room witness");
  await expect(openSpacing(host)).toBeVisible();
  await search.fill("");
  await search.pressSequentially("Updated");
  await search.press("Enter");
  await expect(search).toBeFocused();
  await expect(comments(host)).toHaveCount(1);
  await expect(comments(host)).toContainText("Looks good");
  await expect(comments(host).getByRole("article")).toHaveCount(1);
  await expect(reply).toHaveValue("Thanks!");
  if (process.env.ROOM_SEARCH_SCREENSHOT) await host.screenshot({ path: process.env.ROOM_SEARCH_SCREENSHOT });
  await search.press("Tab");
  await expect(host.getByRole("checkbox", { name: "Show resolved comments" })).toBeFocused();
  await search.fill("   ");
  await expect(comments(host)).toHaveCount(2);
  await search.fill("");
  await hideComments(guest).check();
  await expect(pins(guest)).toHaveCount(0);
  await expect(pins(host)).toHaveCount(2);
  await searchComments(guest).fill("Thanks!");
  await expect(comments(guest)).toHaveCount(0);
  await expect(guest.getByText("No comments match.")).toBeVisible();
  await searchComments(guest).press("Enter");
  await guest.keyboard.press("Shift+ArrowLeft");
  assert.deepEqual(await revisions(), before);
}

async function checkReplies(host, guest) {
  const thread = page => comments(page).filter({ hasText: "Looks good" });
  const reply = thread(guest).getByRole("button", { name: "Reply" });
  assert.equal(await reply.count(), 1, "Share is missing Reply on the host thread");
  const [hostRevision, guestRevision] = await Promise.all([saveCopy(host), saveCopy(guest)]);
  const composer = guest.getByRole("textbox", { name: "Reply" });
  const post = guest.getByRole("button", { name: "Post reply" });
  const draft = guest.getByRole("textbox", { name: "Add a comment" });
  await draft.fill("New thread draft");
  await reply.press("Enter");
  await expect(composer).toBeFocused();
  await composer.fill("  ");
  await expect(post).toBeDisabled();
  await composer.press("Enter");
  await expect(thread(guest).getByRole("article")).toHaveCount(0);
  await composer.fill("  Updated");
  await composer.press("Shift+Enter");
  await composer.pressSequentially("<16 px>  ");
  await spacingThread(guest).getByRole("button", { name: "Reply" }).click();
  await expect(composer).toHaveValue("");
  await guest.getByRole("button", { name: "Cancel reply" }).click();
  await expect(draft).toHaveValue("New thread draft");
  await reply.click();
  await expect(composer).toHaveValue("  Updated\n<16 px>  ");
  const answerDraft = host.getByRole("textbox", { name: "Reply" });
  await thread(host).getByRole("button", { name: "Reply" }).click();
  await answerDraft.fill("Thanks!");
  if (!negativeControl) {
    const order = ["Looks good", "Check the spacing <16 px>"];
    for (const page of [host, guest]) await expect(threadTexts(page)).toHaveText(order);
    if (process.env.ROOM_SORT_NEWEST) await guest.screenshot({ path: process.env.ROOM_SORT_NEWEST });
    await commentSort(guest).press("o");
    await expect(commentSort(guest)).toBeFocused();
    await expect(commentSort(guest)).toHaveValue("oldest");
    await expect(threadTexts(guest)).toHaveText(order.toReversed());
    await expect(threadTexts(host)).toHaveText(order);
    assert.equal(await guest.evaluate(() => workspace.state.revision), guestRevision);
    await expect(pins(guest)).toHaveCount(2);
    await expect(composer).toHaveAccessibleDescription("Trystero host · Looks good");
    await expect(composer).toHaveValue("  Updated\n<16 px>  ");
    if (process.env.ROOM_SORT_OLDEST) await guest.screenshot({ path: process.env.ROOM_SORT_OLDEST });
    if (process.env.ROOM_MINE_BEFORE) await guest.screenshot({ path: process.env.ROOM_MINE_BEFORE });
    assert.equal(await onlyMine(guest).count(), 1, "Share is missing Only my threads");
    await onlyMine(guest).press("Space");
    await expect(onlyMine(guest)).toBeFocused();
    await expect(comments(guest)).toHaveCount(1);
    await expect(openSpacing(guest)).toBeVisible();
    await expect(composer).toHaveAccessibleDescription("Trystero host · Looks good");
    await expect(composer).toHaveValue("  Updated\n<16 px>  ");
    if (process.env.ROOM_MINE_DRAFT) await guest.screenshot({ path: process.env.ROOM_MINE_DRAFT });
    await expect(comments(host)).toHaveCount(2);
  }
  assert.equal(await guest.evaluate(() => workspace.state.dirty), false);
  assert.equal(await host.evaluate(() => workspace.state.dirty), false);
  const dropped = await guest.evaluate(() => window.droppedTrysteroUpdates ?? 0);
  await composer.press("Enter");
  await expect(draft).toHaveValue("New thread draft");
  const checkReply = async page => {
    await expect(comments(page)).toHaveCount(2);
    const entry = thread(page).getByRole("article");
    await expect(entry).toHaveCount(1);
    await expect(entry.getByText("Trystero guest", { exact: true })).toBeVisible();
    assert.equal(await entry.locator("p").textContent(), "Updated\n<16 px>");
    await expect(spacingThread(page).getByRole("article")).toHaveCount(0);
  };
  await checkReply(guest);
  await dirty(guest, guestRevision);
  if (negativeControl) {
    await guest.waitForFunction(before => window.droppedTrysteroUpdates > before, dropped);
    await assert.rejects(thread(host).getByRole("article").waitFor({ timeout: 1000 }), { name: "TimeoutError" });
    await expect(thread(host)).toHaveCount(1);
    await expect(thread(host).getByRole("article")).toHaveCount(0);
    assert.equal(await host.evaluate(() => workspace.state.dirty), false);
    await host.getByRole("button", { name: "Cancel reply" }).click();
    console.error("FAIL room reply divergence: guest replied, host missed dropped WebRTC Yjs update");
    process.exitCode = 1;
    return;
  }
  await checkReply(host);
  await dirty(host, hostRevision);
  await expect(answerDraft).toHaveValue("Thanks!");
  await expect(answerDraft).toBeFocused();
  const answerButton = host.getByRole("button", { name: "Post reply" });
  if (process.env.ROOM_REPLIES_SCREENSHOT) {
    await answerButton.scrollIntoViewIfNeeded();
    await host.screenshot({ path: process.env.ROOM_REPLIES_SCREENSHOT });
  }
  await checkCommentSearch(host, guest);
  await answerButton.click();
  await expect(thread(guest).getByRole("article")).toHaveCount(2);
  await expect(searchComments(guest)).toBeFocused();
  assert.equal(await searchComments(guest).evaluate(input => input.value.slice(input.selectionStart, input.selectionEnd)), "!");
  await expect(comments(guest)).toHaveCount(1);
  await expect(guest.getByText("No comments match.")).toHaveCount(0);
  await searchComments(guest).fill("");
  await expect(comments(guest)).toHaveCount(2);
  console.log("PASS local Share search, authors, anchor names, remote reply, keyboard and both drafts");
  const answer = thread(guest).getByRole("article").last();
  await expect(answer.getByText("Trystero host", { exact: true })).toBeVisible();
  await expect(answer.locator("p")).toHaveText("Thanks!");
  await expect(hideComments(guest)).toBeChecked();
  await expect(pins(guest)).toHaveCount(0);
  await expect(hideComments(host)).not.toBeChecked();
  await expect(pins(host)).toHaveCount(2);
  await hideComments(guest).uncheck();
  await expect(pins(guest)).toHaveCount(2);
  await expect(draft).toHaveValue("New thread draft");
  console.log("PASS threaded WebRTC replies, author, multiline text, drafts and both dirty states");
}

function canvasCenter(scope) {
  return scope.locator("section:visible > canvas").first().evaluate(canvas => {
    const box = canvas.getBoundingClientRect();
    return { x: box.x + canvas.clientWidth / 2, y: box.y + canvas.clientHeight / 2 };
  });
}

const cursors = scope => scope.locator(".room-cursors > div");

async function checkRoomDrags(dragger, owner) {
  const apply = (page, intent) => page.evaluate(intent => workspace.apply(intent), intent);
  const button = (parent, name) => parent.getByRole("button", { name, exact: true });
  await owner.evaluate(() => workspace.open(null, undefined, false, "board"));
  await apply(owner, { kind: "create", name: "Drag target", x: 40, y: 30, width: 80, height: 60 });
  await button(owner, "Share").click();
  const link = await owner.getByRole("textbox", { name: "Room link", exact: true }).inputValue();
  await button(owner, "Share").click();
  await dragger.evaluate(() => workspace.open());
  await button(dragger, "Join").click();
  const join = dragger.getByRole("dialog", { name: "Join room" });
  await join.getByRole("textbox", { name: "Room link or ID" }).fill(link);
  await button(join, "Join room").click();
  await dragger.waitForFunction(() => !workspace.busy && workspace.state.rows.some(row => row.name === "Drag target"));
  await button(dragger, "Share").click();
  await dragger.evaluate(() => workspace.navigate(0, { x: 80, y: 60, zoom: 1 }));
  await dragger.waitForFunction(() => !workspace.busy);

  const marker = "Local Undo witness";
  const rows = page => page.evaluate(() => workspace.state.rows.map(({ id, name, x, y }) => ({ id, name, x, y })));
  const original = await rows(dragger);
  const target = original.find(row => row.name === "Drag target");
  const { id } = target;
  const saved = async (page, expected) => {
    const { graph } = await figFormat.readDocument({ name: "Drag.fig", data: await savedBytes(page) });
    const layers = graph.getChildren(graph.getPages()[0].id).map(({ id, name, x, y }) => ({ id, name, x, y }));
    assert.deepEqual(layers, expected);
  };

  await apply(dragger, { kind: "create", name: marker, x: 180, y: 30, width: 50, height: 40 });
  const withMarker = await rows(dragger);
  assert.deepEqual(withMarker.map(row => row.name), ["Drag target", marker]);
  await expect.poll(() => rows(owner)).toEqual(withMarker);
  await apply(dragger, { kind: "select", ids: [id] });
  await apply(owner, { kind: "select", ids: [id] });
  const { x, y } = await dragger.evaluate(({ x, y }) => {
    const pane = workspace.panes[0], box = pane.canvas.getBoundingClientRect();
    return { x: box.x + pane.left + (x + 40) * pane.scale, y: box.y + pane.top + (y + 30) * pane.scale };
  }, target);

  await dragger.mouse.move(x, y);
  await dragger.mouse.down();
  await dragger.mouse.move(x + 35, y + 50, { steps: 3 });
  await dragger.waitForFunction(id => workspace.drag?.id === id && workspace.drag.dragStarted, id);
  const pointer = await dragger.evaluate(() => workspace.drag.pointer);
  const captured = () => dragger.evaluate(pointer => workspace.activeCanvas().hasPointerCapture(pointer), pointer);
  assert.ok(await captured());
  const history = () => dragger.evaluate(() => {
    const { undo, redo, revision } = workspace.state;
    return { undo, redo, revision };
  });
  const held = await history();
  if (process.env.ROOM_DRAG_BEFORE) await dragger.screenshot({ path: process.env.ROOM_DRAG_BEFORE });
  await owner.evaluate(() => workspace.activeCanvas().focus());
  await owner.keyboard.press("Delete");
  const deleted = withMarker.filter(row => row.id !== id);
  await expect.poll(() => rows(owner)).toEqual(deleted);
  await expect.poll(() => rows(dragger), { message: "Peer deletion must reach the canvas before release" }).toEqual(deleted);
  assert.equal(await captured(), false);
  assert.deepEqual(await dragger.evaluate(() => workspace.state.selection), []);
  if (process.env.ROOM_DRAG_AFTER) await dragger.screenshot({ path: process.env.ROOM_DRAG_AFTER });
  await dragger.mouse.move(x + 60, y + 60);
  await dragger.mouse.up();
  assert.deepEqual(await history(), { ...held, revision: held.revision + 1 });
  for (const page of [dragger, owner]) await saved(page, deleted);

  await apply(dragger, { kind: "undo" });
  const remaining = original.filter(row => row.id !== id);
  for (const page of [dragger, owner]) await expect.poll(() => rows(page)).toEqual(remaining);
  await apply(owner, { kind: "undo" });
  for (const page of [dragger, owner]) {
    await expect.poll(() => rows(page)).toEqual(original);
    await saved(page, original);
  }
  await apply(owner, { kind: "redo" });
  for (const page of [dragger, owner]) await expect.poll(() => rows(page)).toEqual(remaining);
  await apply(dragger, { kind: "redo" });
  for (const page of [dragger, owner]) await expect.poll(() => rows(page)).toEqual(deleted);
  console.log("PASS peer Delete retired the captured drag before release, both guests undid their own edits and both FIGs agreed");

  await apply(owner, { kind: "undo" });
  const both = async (expected, save = false) => {
    for (const page of [dragger, owner]) {
      await expect.poll(() => rows(page)).toEqual(expected);
      if (save) await saved(page, expected);
    }
  };
  await both(withMarker);
  await apply(dragger, { kind: "select", ids: [id] });
  await dragger.mouse.move(x, y);
  await dragger.mouse.down();
  await dragger.keyboard.down("Control");
  await dragger.mouse.move(x + 35, y + 50, { steps: 3 });
  await dragger.waitForFunction(id => workspace.drag?.id === id && workspace.drag.dragStarted, id);
  const start = await history();
  const at = (x, y) => withMarker.map(row => row.id === id ? { ...row, x, y } : row);
  const peer = at(20, 115);
  await apply(owner, { kind: "move", id, x: 20, y: 115 });
  await expect.poll(() => rows(owner)).toEqual(peer);
  await dragger.waitForFunction(() => workspace.tabs.get(workspace.active).automationRefresh ||
    workspace.state.rows.some(row => row.x === 20 && row.y === 115));
  assert.deepEqual(await dragger.evaluate(() => {
    const { x, y, pointer, canvas } = workspace.drag;
    return [x, y, canvas.hasPointerCapture(pointer)];
  }), [75, 80, true]);
  if (process.env.ROOM_MOVE_HELD) await owner.screenshot({ path: process.env.ROOM_MOVE_HELD });
  await dragger.mouse.up();
  await dragger.keyboard.up("Control");
  const dropped = at(75, 80);
  await both(dropped, true);
  assert.equal((await history()).revision, start.revision + 2);
  assert.deepEqual(await dragger.evaluate(() => workspace.state.selection), [id]);
  if (process.env.ROOM_MOVE_RELEASED) await owner.screenshot({ path: process.env.ROOM_MOVE_RELEASED });
  await apply(dragger, { kind: "undo" });
  await both(peer, true);
  await apply(owner, { kind: "undo" });
  await both(withMarker);
  await apply(owner, { kind: "redo" });
  await both(peer);
  await apply(dragger, { kind: "redo" });
  await both(dropped, true);
  console.log("PASS the local drop won after a peer move and Undo restored the peer position in both boards");

  await apply(dragger, { kind: "undo" });
  await both(peer);
  await apply(owner, { kind: "undo" });
  await both(withMarker);
  const ids = withMarker.map(row => row.id);
  await apply(dragger, { kind: "select", ids });
  await dragger.mouse.move(x, y);
  await dragger.mouse.down();
  await dragger.keyboard.down("Control");
  await dragger.mouse.move(x + 35, y + 50, { steps: 3 });
  await dragger.waitForFunction(() => workspace.drag?.group?.size === 2 && workspace.drag.dragStarted);
  const groupStart = await history();
  const groupDrop = withMarker.map(row => ({ ...row, x: row.x + 35, y: row.y + 50 }));
  const preview = () => dragger.evaluate(() => {
    const { dx, dy, group, pointer, canvas } = workspace.drag;
    return {
      captured: canvas.hasPointerCapture(pointer), selection: workspace.state.selection,
      positions: workspace.state.rows.filter(row => group.has(row.id)).map(row => [row.x + dx, row.y + dy]),
    };
  });
  const heldGroup = { captured: true, selection: ids, positions: groupDrop.map(row => [row.x, row.y]) };
  assert.deepEqual(await preview(), heldGroup);
  await apply(owner, { kind: "move", id, x: 20, y: 115 });
  await expect.poll(() => rows(owner)).toEqual(peer);
  await dragger.waitForFunction(() => !!workspace.tabs.get(workspace.active).automationRefresh);
  assert.deepEqual(await preview(), heldGroup);
  assert.deepEqual(await history(), groupStart);
  if (process.env.ROOM_GROUP_MOVE_HELD) await dragger.screenshot({ path: process.env.ROOM_GROUP_MOVE_HELD });
  await dragger.mouse.up();
  await dragger.keyboard.up("Control");
  await both(groupDrop, true);
  assert.equal((await history()).revision, groupStart.revision + 2);
  assert.deepEqual(await dragger.evaluate(() => workspace.state.selection), ids);
  if (process.env.ROOM_GROUP_MOVE_RELEASED) await dragger.screenshot({ path: process.env.ROOM_GROUP_MOVE_RELEASED });
  await apply(dragger, { kind: "undo" });
  await both(peer, true);
  await apply(owner, { kind: "undo" });
  await both(withMarker);
  await apply(owner, { kind: "redo" });
  await both(peer);
  await apply(dragger, { kind: "redo" });
  await both(groupDrop, true);

  const rejectPlacements = targets => dragger.evaluate(async targets => {
    const { revision, visit } = workspace.state;
    return Promise.all(targets.map(async targets => {
      try {
        await workspace.ask(workspace.worker, { op: "apply", intent: { kind: "placeSelection", targets },
          revision, visit, requestId: crypto.randomUUID() });
        return "accepted";
      } catch (error) {
        return error.message;
      }
    }));
  }, targets);
  const rejected = await rejectPlacements([[], [...groupDrop].reverse(), [{ ...groupDrop[0], x: null }, groupDrop[1]]]);
  assert.deepEqual(rejected, Array(3).fill("Invalid selection placement"));
  await both(groupDrop);
  console.log("PASS the group drop kept both absolute landings, rejected invalid placements and preserved peer history in both boards");

  const groupY = dragger.getByLabel("Y", { exact: true });
  await groupY.fill("60");
  await dragger.mouse.move(x + 35, y + 50);
  await dragger.mouse.down();
  await dragger.keyboard.down("Control");
  await dragger.mouse.move(x + 70, y + 100, { steps: 3 });
  await dragger.waitForFunction(() => workspace.drag?.group?.size === 2 && workspace.drag.dragStarted);
  const edited = groupDrop.map(row => ({ ...row, y: 60 }));
  await both(edited);
  const editedDrop = edited.map(row => ({ ...row, x: row.x + 35, y: row.y + 50 }));
  const editedPreview = { ...heldGroup, positions: editedDrop.map(row => [row.x, row.y]) };
  assert.deepEqual(await preview(), editedPreview);
  await apply(owner, { kind: "move", id, x: 20, y: 115 });
  await dragger.waitForFunction(() => !!workspace.tabs.get(workspace.active).automationRefresh);
  assert.deepEqual(await preview(), editedPreview);
  await dragger.mouse.up();
  await dragger.keyboard.up("Control");
  await both(editedDrop);
  console.log("PASS the group drop kept the inspector-edited preview after a peer move");

  await dragger.mouse.move(x + 70, y + 80);
  await dragger.mouse.down();
  await dragger.keyboard.down("Control");
  await dragger.mouse.move(x + 105, y + 130, { steps: 3 });
  await dragger.waitForFunction(() => workspace.drag?.group?.size === 2 && workspace.drag.dragStarted);
  const returnStart = await history();
  await apply(owner, { kind: "move", id, x: 20, y: 115 });
  await dragger.waitForFunction(() => !!workspace.tabs.get(workspace.active).automationRefresh);
  await dragger.mouse.move(x + 70, y + 80, { steps: 3 });
  assert.deepEqual(await preview(), editedPreview);
  await dragger.mouse.up();
  await dragger.keyboard.up("Control");
  const returnPeer = editedDrop.map(row => row.id === id ? { ...row, x: 20, y: 115 } : row);
  await both(returnPeer);
  assert.deepEqual(await history(), { ...returnStart, revision: returnStart.revision + 1 });
  console.log("PASS a zero-distance group drop kept the peer move as the only revision");

  const graph = createDocumentGraph("board", "light"), page = graph.getPages()[0].id;
  const fills = [{ type: "SOLID", color: { r: 0.2, g: 0.4, b: 0.8, a: 1 }, opacity: 1, visible: true }];
  graph.createNode("RECTANGLE", page, { name: "First", x: 40, y: 30, width: 80, height: 60, fills });
  graph.createNode("RECTANGLE", page, { name: "Locked", x: 150, y: 30, width: 50, height: 40, locked: true, fills });
  graph.createNode("RECTANGLE", page, { name: "Last", x: 240, y: 30, width: 50, height: 40, fills });
  graph.createNode("RECTANGLE", page, { name: "Hidden", x: 340, y: 30, width: 50, height: 40, visible: false, fills });
  graph.createNode("ELLIPSE", page, { name: "Hidden stroked ellipse", x: 440, y: 30, width: 50, height: 40,
    visible: false, strokes: [{ ...fills[0], weight: 2, align: "CENTER" }] });
  const bytes = new Uint8Array((await figFormat.writeDocument(graph)).data);
  await owner.evaluate(data => workspace.open(new File([data], "Locked group.jam")), bytes);
  await button(owner, "Share").click();
  const lockedLink = await owner.getByRole("textbox", { name: "Room link", exact: true }).inputValue();
  await button(owner, "Share").click();
  await dragger.evaluate(() => workspace.open());
  await button(dragger, "Join").click();
  await join.getByRole("textbox", { name: "Room link or ID" }).fill(lockedLink);
  await button(join, "Join room").click();
  await dragger.waitForFunction(() => !workspace.busy && workspace.state.rows.some(row => row.name === "Locked"));
  await button(dragger, "Share").click();
  await dragger.evaluate(() => workspace.navigate(0, { x: 80, y: 60, zoom: 1 }));
  await dragger.waitForFunction(() => !workspace.busy);
  const mixed = await rows(dragger);
  const mixedIds = ["First", "Locked", "Last", "Hidden", "Hidden stroked ellipse"]
    .map(name => mixed.find(row => row.name === name).id);
  assert.equal(await dragger.evaluate(() => workspace.state.documentKind), "board");
  await dragger.evaluate(() => workspace.command("selectAll"));
  await dragger.waitForFunction(() => !workspace.busy);
  assert.deepEqual(await dragger.evaluate(() => workspace.state.selection), mixedIds);
  const [a, lock, b, hidden, ellipse] = mixedIds;
  const point = await dragger.evaluate(() => {
    const pane = workspace.panes[0], box = pane.canvas.getBoundingClientRect();
    return [box.x + pane.left + 80 * pane.scale, box.y + pane.top + 60 * pane.scale];
  });
  await dragger.mouse.move(...point);
  await dragger.mouse.down();
  await dragger.keyboard.down("Control");
  await dragger.mouse.move(point[0] + 35, point[1] + 50, { steps: 3 });
  assert.deepEqual(await preview(), { captured: true, selection: mixedIds,
    positions: [[75, 80], [275, 80], [375, 80], [475, 80]] });
  await apply(owner, { kind: "move", id: a, x: 20, y: 115 });
  await dragger.waitForFunction(() => !!workspace.tabs.get(workspace.active).automationRefresh);
  await dragger.mouse.up();
  await dragger.keyboard.up("Control");
  const mixedDrop = mixed.map(row => row.id === lock || row.id === ellipse
    ? row : { ...row, x: row.x + 35, y: row.y + 50 });
  await both(mixedDrop, true);
  assert.deepEqual(await dragger.evaluate(() => workspace.state.selection), mixedIds);
  const unlocked = mixedDrop.filter(row => row.id !== lock);
  assert.deepEqual(await rejectPlacements([
    [mixedDrop.find(row => row.id === b)], mixedDrop, unlocked.filter(row => row.id !== hidden),
    [unlocked.at(-1), ...unlocked.slice(0, -1)], [...unlocked, unlocked.at(-1)],
    [...unlocked.slice(0, -1), { ...unlocked.at(-1), x: null }],
    [...unlocked.slice(0, -1), { ...unlocked.at(-1), id: "unknown-layer" }],
  ]), Array(7).fill("Invalid selection placement"));
  await apply(dragger, { kind: "undo" });
  await both(mixed.map(row => row.id === a ? { ...row, x: 20, y: 115 } : row));
  console.log("PASS the room group drop moved the ordered movable subset and left the locked layer unchanged");
  console.log("PASS the selected hidden layer moved with the group and returned on Undo");
  console.log("PASS the hidden stroked ellipse stayed put without blocking the drop or relaxing placement validation");
}

async function checkRoomCursor(host, guest, layerId, moveLayer) {
  const share = page => page.getByRole("button", { name: "Share", exact: true });
  for (const page of [host, guest]) await share(page).click();
  const saved = async () => {
    const { graph } = await figFormat.readDocument({ name: "Presence.fig", data: await savedBytes(guest) });
    const layers = [...graph.getAllNodes()].map(({ id, name, x, y }) => ({ id, name, x, y }));
    assert.ok(layers.some(layer => layer.name === "Cross-context room witness"));
    return { layers, comments: readComments(graph) };
  };
  const original = await saved();
  const state = () => guest.evaluate(() => {
    const { revision, dirty, undo, redo, selection } = workspace.state;
    return { revision, dirty, undo, redo, selection };
  });
  const before = await state();
  const { x, y } = await canvasCenter(host);
  const cursor = cursors(guest);
  const location = () => cursor.evaluate(mark => {
    const canvas = mark.closest("section").querySelector("canvas");
    const box = canvas.getBoundingClientRect(), tip = mark.getBoundingClientRect();
    const { color } = workspace.tabs.get(workspace.active).room.peers[0].presence;
    const rgb = [color.r, color.g, color.b].map(channel => Math.round(channel * 255));
    const label = mark.querySelector("bdi");
    return {
      dx: Math.round(tip.x - box.x - canvas.clientWidth / 2),
      dy: Math.round(tip.y - box.y - canvas.clientHeight / 2),
      labelHeight: label.offsetHeight,
      tinted: getComputedStyle(label).backgroundColor === "rgb(" + rgb.join(", ") + ")",
      through: workspace.host.shadowRoot.elementFromPoint(tip.x + 2, tip.y + 5) === canvas,
    };
  });
  await host.mouse.move(x - 32, y + 28);
  await guest.waitForFunction(() => workspace.tabs.get(workspace.active).room.peers[0]?.presence.cursor);
  await expect(cursor).toHaveText("Trystero host");
  await expect(cursor.locator("bdi")).toBeVisible();
  const expected = { dx: -32, dy: 28, labelHeight: 16, tinted: true, through: true };
  await expect.poll(location).toEqual(expected);
  await guest.evaluate(() => workspace.navigate(0, { x: 64, y: 70, zoom: 2 }));
  await expect.poll(location).toEqual({ ...expected, dy: 36 });
  await host.mouse.move(x + 16, y - 10);
  await expect.poll(location).toEqual({ ...expected, dx: 64, dy: -40 });
  if (process.env.ROOM_CURSOR_SCREENSHOT) await guest.screenshot({ path: process.env.ROOM_CURSOR_SCREENSHOT });
  const select = ids => host.evaluate(ids => workspace.apply({ kind: "select", ids }), ids);
  const outlines = guest.locator(".room-selections path");
  const bounds = () => outlines.evaluate(mark => {
    const canvas = mark.closest("section").querySelector("canvas");
    const box = canvas.getBoundingClientRect(), rect = mark.getBoundingClientRect();
    const style = getComputedStyle(mark);
    const label = mark.closest("section").querySelector(".room-cursors bdi");
    return {
      dx: Math.round(rect.x - box.x - box.width / 2), dy: Math.round(rect.y - box.y - box.height / 2),
      width: Math.round(rect.width), height: Math.round(rect.height),
      tinted: style.stroke === getComputedStyle(label).backgroundColor,
      stroke: style.strokeWidth, opacity: style.strokeOpacity, through: style.pointerEvents === "none",
    };
  });
  await select([]);
  await expect(outlines).toHaveCount(0);
  await host.mouse.click(x + 16, y - 10);
  await host.waitForFunction(id => workspace.state.selection.length === 1 && workspace.state.selection[0] === id, layerId);
  await expect(outlines).toHaveCount(1);
  const border = { dx: -48, dy: -80, width: 160, height: 120, tinted: true, stroke: "1.5px", opacity: "0.6", through: true };
  await expect.poll(bounds).toEqual(border);
  if (process.env.ROOM_SELECTION_SCREENSHOT) await guest.screenshot({ path: process.env.ROOM_SELECTION_SCREENSHOT });
  assert.deepEqual(await state(), before);
  assert.deepEqual(await saved(), original);
  await moveLayer(52);
  await expect.poll(bounds).toEqual({ ...border, dx: -24 });
  await moveLayer(40);
  await expect.poll(bounds).toEqual(border);
  const slide = await host.evaluate(() => workspace.state.rows.find(row => row.name === "Slide").id);
  await select([layerId, slide]);
  await expect(outlines).toHaveCount(2);
  await select([]);
  await expect(outlines).toHaveCount(0);
  await select([layerId]);
  await expect(outlines).toHaveCount(1);
  // The hand grabs a fixed world point even as the sender's camera moves.
  await host.mouse.down({ button: "middle" });
  await host.mouse.move(x + 56, y + 10, { steps: 4 });
  await host.mouse.up({ button: "middle" });
  await guest.waitForFunction(() => {
    const viewport = workspace.tabs.get(workspace.active).room.peers[0]?.presence.viewport;
    return viewport?.x === 40 && viewport.y === 40;
  });
  await expect.poll(location).toEqual({ ...expected, dx: 64, dy: -40 });
  await host.evaluate(() => workspace.navigate(0, { x: 80, y: 60, zoom: 1 }));
  await host.mouse.move(x + 16, y - 10);
  await host.mouse.down({ button: "middle" });
  await host.mouse.move(x + 56, y + 10);
  await host.keyboard.press("Escape");
  await host.waitForFunction(() => !workspace.drag);
  await host.mouse.up({ button: "middle" });
  await expect.poll(location).toEqual({ ...expected, dx: 144, dy: 0 });
  await guest.evaluate(() => workspace.command("splitRight"));
  await expect(cursor).toHaveCount(2);
  await expect(outlines).toHaveCount(2);
  await guest.evaluate(() => workspace.command("nextPage"));
  const panes = guest.locator("section:visible");
  await expect(cursors(panes.nth(1))).toHaveCount(0);
  await expect(cursors(panes.first())).toHaveText("Trystero host");
  await expect(outlines).toHaveCount(1);
  await expect(panes.first().locator(".room-selections path")).toHaveCount(1);
  await guest.evaluate(() => workspace.command("closePane", { index: 1 }));
  await expect(panes).toHaveCount(1);
  await guest.evaluate(() => workspace.navigate(0, { x: 900, y: 60, zoom: 1 }));
  await expect(cursor).toHaveCount(0);
  await guest.evaluate(() => workspace.navigate(0, { x: 80, y: 60, zoom: 1 }));
  await expect(cursor).toHaveCount(1);
  const id = await host.evaluate(() => {
    const id = workspace.active;
    workspace.activate("");
    return id;
  });
  await expect(cursor).toHaveCount(0);
  await host.evaluate(id => workspace.activate(id), id);
  await host.mouse.move(x, y);
  await expect(cursor).toHaveCount(1);
  await expect(outlines).toHaveCount(1);
  await host.mouse.move(1, 1);
  await expect(cursor).toHaveCount(0);
  await expect(outlines).toHaveCount(0);
  console.log("PASS peer selection followed layer edits and split pages, cleared on deselection and pointer exit");
  for (const page of [host, guest]) await share(page).click();
  console.log("PASS WebRTC peer cursor followed motion and local camera without intercepting edits or changing history");
}

async function checkPinDrag(host, guest, moveLayer) {
  const peers = [host, guest];
  const [[original]] = await Promise.all(peers.map(savedComments));
  assert.equal(original.nodeName, "Cross-context room witness");
  const state = page => page.evaluate(() => {
    const { revision, dirty, selection, undo, redo } = workspace.state;
    return { revision, dirty, selection, undo, redo };
  });
  const press = async (page, dx, dy) => {
    const pin = spacingPin(page);
    const box = await pin.boundingBox();
    const x = box.x + 8, y = box.y + box.height - 8;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx, y + dy, { steps: 4 });
  };
  const checkDrop = async (page, dx, dy, x, y, nodeId, offsetX, offsetY) => {
    const before = await Promise.all(peers.map(state));
    const start = await spacingPin(page).boundingBox();
    const other = page === host ? guest : host;
    const stationary = await spacingPin(other).boundingBox();
    await press(page, dx, dy);
    if (process.env.ROOM_DRAG_SCREENSHOT && page === host)
      await host.screenshot({ path: process.env.ROOM_DRAG_SCREENSHOT });
    assert.deepEqual(await spacingPin(page).boundingBox(), { ...start, x: start.x + dx, y: start.y + dy });
    assert.deepEqual(await spacingPin(other).boundingBox(), stationary);
    await expect(spacingPin(page)).toHaveAttribute("data-dragging", "");
    assert.deepEqual(await Promise.all(peers.map(state)), before);
    await page.mouse.up();
    await Promise.all(peers.map((peer, i) => dirty(peer, before[i].revision)));
    await tip(host, 120 + (x - 80) * 2, 90 + (y - 60) * 2);
    await tip(guest, x - 80, y - 60);
    await expect(card(page)).toHaveCount(0);
    for (const [i, peer] of peers.entries()) {
      await expect(spacingPin(peer)).not.toHaveAttribute("data-dragging", "");
      const current = await state(peer);
      assert.deepEqual(current, { ...before[i], dirty: true, revision: before[i].revision + 1 });
      const [thread] = await savedComments(peer);
      assert.deepEqual(thread, { ...original, x, y, nodeId, nodeName: nodeId ? original.nodeName : null,
        offsetX, offsetY, updatedAt: thread.updatedAt });
      assert.notEqual(thread.updatedAt, original.updatedAt);
    }
  };
  await checkDrop(host, 40, 40, 100, 80, original.nodeId, 60, 50);
  const clean = await Promise.all(peers.map(state));
  await press(host, 2, 0);
  await host.mouse.up();
  await expect(cardReply(host)).toBeFocused();
  await cardReply(host).fill("Draft while moving");
  const anchor = await card(host).boundingBox();
  await press(host, -3, 0);
  await expect(spacingPin(host)).toHaveAttribute("data-dragging", "");
  assert.equal((await card(host).boundingBox()).x, anchor.x - 3);
  await host.keyboard.press("Escape");
  await host.mouse.up();
  await expect(cardReply(host)).toHaveValue("Draft while moving");
  await host.keyboard.press("Escape");
  for (const event of ["pointercancel", "lostpointercapture", "blur"]) {
    await press(host, -40, -40);
    if (event === "blur") await host.evaluate(() => window.dispatchEvent(new Event("blur")));
    else await spacingPin(host).dispatchEvent(event, { pointerId: 1 });
    await host.mouse.up();
    await host.waitForFunction(() => !workspace.busy);
    await tip(host, 160, 130);
    await expect(card(host)).toHaveCount(0);
  }
  const session = await host.context().newCDPSession(host);
  const box = await spacingPin(host).boundingBox();
  const finger = { x: box.x + 16, y: box.y + 16 };
  const touch = (type, touchPoints) => session.send("Input.dispatchTouchEvent", { type, touchPoints });
  await touch("touchStart", [finger]);
  await touch("touchMove", [{ ...finger, x: finger.x - 40 }]);
  await tip(host, 120, 130);
  await touch("touchCancel", []);
  await session.detach();
  await tip(host, 160, 130);
  assert.deepEqual(await Promise.all(peers.map(state)), clean);
  const share = guest.getByRole("button", { name: "Share", exact: true });
  await share.click();
  await checkDrop(guest, 60, 40, 160, 120, null, 0, 0);
  // The guest starts a drag against the old graph. A peer edit invalidates
  // the captured pin, so the eventual release cannot overwrite the edit.
  await press(guest, -60, -40);
  await expect(spacingPin(guest)).toHaveAttribute("data-dragging", "");
  await moveLayer(60);
  await expect(spacingPin(guest)).not.toHaveAttribute("data-dragging", "");
  await guest.mouse.up();
  await tip(guest, 80, 60);
  await moveLayer(40);
  await checkDrop(guest, -80, -60, 80, 60, original.nodeId, 40, 30);
  await share.click();
  console.log("PASS WebRTC pin drag, 200% scale, canvas and layer anchors, both saved FIGs");
}

async function tip(page, dx, dy, scope = page) {
  const { x, y } = await canvasCenter(page);
  await expect.poll(async () => {
    const box = await spacingPin(scope).boundingBox();
    return box && [box.x - x, box.y + box.height - y, box.width, box.height];
  }).toEqual([dx, dy, 32, 32]);
}

async function checkPinPlacement(host, guest, moveLayer) {
  const share = host.getByRole("button", { name: "Share", exact: true });
  await share.click();
  await expect(spacingPin(host)).toHaveText("TG");
  await tip(host, 0, 0);
  await tip(guest, 0, 0);
  // The guest posted at (80,60), 40px into the shared layer.
  await moveLayer(60);
  await tip(host, 20, 0);
  await tip(guest, 20, 0);
  await moveLayer(40);
  await tip(host, 0, 0);
  await tip(guest, 0, 0);
  const { x, y } = await canvasCenter(host);
  await host.mouse.move(x + 8, y - 8);
  await host.mouse.down({ button: "middle" });
  await host.mouse.move(x + 68, y + 37, { steps: 4 });
  await tip(host, 60, 45);
  await host.mouse.up({ button: "middle" });
  await host.waitForFunction(() => !workspace.busy);
  await tip(host, 60, 45);
  await host.locator(".single-zoom select").selectOption("2");
  await tip(host, 120, 90);
  await tip(guest, 0, 0);
  await checkPinDrag(host, guest, moveLayer);
  await host.evaluate(() => workspace.command("splitRight"));
  const panes = host.locator("section:visible");
  await expect(pins(panes.first())).toHaveCount(1);
  await expect(pins(panes.nth(1))).toHaveCount(1);
  await host.getByRole("button", { name: "Present", exact: true }).click();
  await expect(host.locator("#presentation-bar")).toHaveAttribute("data-slide", "1");
  await expect(pins(panes.nth(1))).toHaveCount(0);
  await expect(pins(panes.first())).toHaveCount(1);
  await share.click();
  await expect(openSpacing(host)).toBeDisabled();
  await share.click();
  await host.locator("#presentation-bar").focus();
  await host.keyboard.press("Escape");
  await expect(pins(panes.nth(1))).toHaveCount(1);
  await host.evaluate(() => workspace.command("nextPage"));
  await expect(pins(panes.nth(1))).toHaveCount(0);
  await expect(pins(panes.first())).toHaveCount(1);
  // Move the pin in the inactive pane while the active one visits page 2.
  // Deliver a release beyond the last move sample, then one with no move.
  const box = await spacingPin(panes.first()).boundingBox();
  const mouse = await host.context().newCDPSession(host);
  const sample = (type, dx) => mouse.send("Input.dispatchMouseEvent", {
    type, x: box.x + 8 + dx, y: box.y + 24, button: "left", clickCount: 1,
    buttons: type === "mouseReleased" ? 0 : 1,
  });
  await sample("mousePressed", 0);
  await sample("mouseMoved", -10);
  await sample("mouseReleased", -40);
  await tip(guest, -20, 0);
  await expect(pins(panes.nth(1))).toHaveCount(0);
  await host.waitForFunction(() => !workspace.busy && workspace.state.activePane === 1);
  await sample("mousePressed", -40);
  await sample("mouseReleased", 0);
  await mouse.detach();
  await tip(guest, 0, 0);
  await host.waitForFunction(() => !workspace.busy);
  await host.evaluate(() => workspace.command("closePane", { index: 1 }));
  await tip(host, 120, 90);
  await share.click();
  console.log("PASS WebRTC pins follow layer, middle-drag preview, release, 200% zoom, split pages and presentation");
}

async function expectCluster(scope, count) {
  await expect(clusters(scope)).toHaveText(String(count));
  await expect(clusters(scope)).toHaveAccessibleName("Comments: " + count);
  await expect(pins(scope)).toHaveCount(0);
}

async function checkClusterThresholds(page) {
  const placements = await page.evaluate(async () => {
    const { groupCommentPins } = await import("/workspace/comment-pins.mjs");
    const place = (points, zoom = 1) => groupCommentPins(points.map(([x, y]) => ({ x, y })), zoom)
      .map(({ item, rect }) => [item.length, rect.x, rect.y]);
    // The ring's center joins the first inner pin, then reaches the second
    // on a further pass. Both inner pins are clear of every ring member.
    const ring = [-48, -24, 0, 24, 48].flatMap(x => [[x, -30], [x, 30]]);
    ring.push([-48, -10], [-48, 10], [48, -10], [48, 10]);
    const sample = [[0, 0], [30, 40], [70, 10]];
    return [
      place([[0, 0], [27, 27]]),
      place([[0, 0], [28, 0]]),
      place([[0, 0], [0, 28]]),
      place([[0, 0], [0, 0]], 2),
      place([[-16, 0], [16, 0], ...ring]),
      place(sample),
      place(sample, 0.25),
    ];
  });
  assert.deepEqual(placements, [
    [[2, 29.5, -2.5]],
    [[1, 16, -16], [1, 44, -16]],
    [[1, 16, -16], [1, 16, 12]],
    [[2, 16, -16]],
    [[16, 16, -16]],
    [[1, 16, -16], [1, 46, 24], [1, 86, -6]],
    [[3, 73 / 3, -35.5 / 3]],
  ]);
  console.log("PASS 28 px threshold on each axis, coincident pins, repeated center merges and pinned zoom sample");
}

async function checkClusterInk(host) {
  // Three pairs of coincident pins. At exactly 28 px the outer bubbles
  // overlap the middle one, which draws first and must still show its count.
  await host.evaluate(() => {
    const pane = workspace.panes[0];
    const pageId = (workspace.state.panePages?.[0] ?? workspace.state).page;
    const comments = [50, 50, -6, -6, 106, 106].map(x => ({ pageId, x, y: 37.5 }));
    // Keep the fixture independent of room repaints.
    const layer = pane.pins.parentElement.cloneNode(false);
    layer.id = "overlapping-clusters";
    pane.section.append(layer);
    const pins = layer.appendChild(document.createElement("div"));
    workspace.renderCommentPins({ ...pane, pins }, 0, comments);
  });
  const fixture = host.locator("#overlapping-clusters");
  await expect(clusters(fixture)).toHaveText(["2", "2", "2"]);
  const middle = clusters(fixture).first();
  const drawn = await middle.screenshot();
  const blank = await middle.screenshot({
    style: "#overlapping-clusters [data-slot=comment-cluster]:first-child { color: transparent !important }",
  });
  assert.ok(!drawn.equals(blank), "outer bubbles obscured the middle count");
  await fixture.evaluate(layer => layer.remove());
}

async function checkClusterActivation(host, guest, panes) {
  const left = panes.first();
  const cluster = clusters(left);
  const state = page => page.evaluate(() => {
    const { revision, dirty, undo, redo, paneSelections, selection } = workspace.state;
    return { revision, dirty, undo, redo, selections: paneSelections ?? [selection] };
  });
  const camera = pane => pane.evaluate(section => {
    const { left, top, scale } = workspace.panes.find(pane => pane.section === section);
    return { left, top, scale };
  });
  const right = panes.nth(1);
  const other = guest.locator("section:visible");
  const snapshot = () => Promise.all([state(host), state(guest), camera(right), camera(other)]);
  const before = await snapshot();
  await expect(cluster).toHaveRole("button");
  await cluster.click();
  await expect(pins(left)).toHaveCount(3);
  await host.waitForFunction(() => !workspace.busy);
  assert.equal(await host.evaluate(() => workspace.state.activePane), 0);
  assert.equal(await pins(left).evaluateAll(items => items.some(pin => pin.matches(":focus"))), false);
  assert.deepEqual(await snapshot(), before);
  // The closest pair is 30 units apart on X and 22.5 on Y. Fit the tips
  // with Core's selection insets (60/40 horizontally and 60/50 vertically).
  const { x, y } = await canvasCenter(host);
  const box = await spacingPin(left).boundingBox();
  assert.equal((await camera(left)).scale, 35 / 30);
  // Chromium lays out the scaled tips in 1/64 CSS px units.
  assert.ok(Math.abs(box.x - x - 45) < 1 / 64);
  assert.ok(Math.abs(box.y + box.height - y - 31.25) < 1 / 64);
  const reset = () => host.evaluate(() => workspace.navigate(0, { x: 50, y: 37.5, zoom: 0.5 }));
  await reset();
  await left.locator(".close-pane").press("Tab");
  await expect(cluster).toBeFocused();
  await host.keyboard.press("Enter");
  await expect(spacingPin(left)).toBeFocused();
  await host.waitForFunction(() => !workspace.busy);
  assert.deepEqual(await snapshot(), before);
  if (process.env.ROOM_ACTIVATION_SCREENSHOT)
    await host.screenshot({ path: process.env.ROOM_ACTIVATION_SCREENSHOT });
  await expect(spacingPin(left)).toHaveRole("button");
  await host.keyboard.press("Enter");
  await expect(cardReply(host)).toBeFocused();
  await expect(card(host)).toContainText("Check the spacing");
  await expect(spacingPin(left)).toHaveAttribute("aria-expanded", "true");
  await expect(spacingPin(right)).toHaveAttribute("aria-expanded", "false");
  await expect(card(guest)).toHaveCount(0);
  await cardReply(host).fill("Keep this draft");
  await reset();
  await expect(pins(left)).toHaveCount(1);
  await expect(spacingPin(left)).toBeVisible();
  await expect(clusters(left)).toHaveText("2");
  await expect(cardReply(host)).toBeFocused();
  await host.keyboard.press("Escape");
  await expectCluster(left, 3);
  await expect(cluster).toBeFocused();
  await spacingPin(right).click();
  await expect(cardReply(host)).toBeFocused();
  await expect(cardReply(host)).toHaveValue("Keep this draft");
  assert.equal(await host.evaluate(() => workspace.state.activePane), 1);
  await expectCluster(left, 3);
  await cardReply(host).fill("");
  await spacingPin(right).click();
  await expect(card(host)).toHaveCount(0);
  assert.deepEqual(await snapshot(), before);
  await reset();
  // Move focus after activation but before the worker returns the new camera.
  const share = host.getByRole("button", { name: "Share", exact: true });
  await cluster.evaluate(button => button.addEventListener("click", () =>
    button.getRootNode().querySelector(".room-share").focus(), { once: true }));
  await cluster.press("Enter");
  await expect(pins(left)).toHaveCount(3);
  await expect(share).toBeFocused();
  // A clipped button must not scroll the overlay away from the canvas.
  await host.evaluate(() => workspace.navigate(0, { x: -900, y: 37.5, zoom: 0.5 }));
  await left.locator(".close-pane").press("Tab");
  await expect(left.locator(":scope > canvas")).toBeFocused();
  // The bounding square overlaps the corner, but the disk misses it.
  await host.evaluate(() => {
    const { clientWidth, clientHeight } = workspace.panes[0].canvas;
    return workspace.navigate(0, {
      x: 50 + (clientWidth / 2 + 16 + 28) / 0.5,
      y: 37.5 + (clientHeight / 2 - 16 + 28) / 0.5,
      zoom: 0.5,
    });
  });
  await left.locator(".close-pane").press("Tab");
  await expect(left.locator(":scope > canvas")).toBeFocused();
  await reset();
  await checkMarkGestures(host, cluster, reset);
  assert.deepEqual(await snapshot(), before);
  await reset();
  console.log("PASS inactive pane click, pin tip fit, Enter focus handoff, later focus and peer isolation");

  await share.click();
  await openSpacing(host).press("Space");
  await expect(cardReply(host)).toBeFocused();
  await host.waitForFunction(() => !workspace.busy);
  await tip(host, 0, 0, left);
  assert.equal((await camera(left)).scale, 0.5);
  await expect(clusters(left)).toHaveText("2");
  await expect(card(guest)).toHaveCount(0);
  assert.deepEqual(await snapshot(), before);
  await host.keyboard.press("Escape");
  await expect(cluster).toBeFocused();
  await reset();
  console.log("PASS Space from Share centers a clustered tip in just the active pane");
}

async function checkMarkGestures(host, mark, reset) {
  const zoom = await host.evaluate(() => workspace.panes[0].scale);
  const box = await mark.boundingBox();
  await mark.hover();
  await host.mouse.wheel(0, 40);
  await expect.poll(async () => (await mark.boundingBox()).y).toBeLessThan(box.y);
  await host.waitForFunction(() => !workspace.busy);
  await reset();
  const center = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await host.locator("section:visible > canvas").first().focus();
  await host.keyboard.down("z");
  await host.mouse.click(center.x, center.y);
  await host.keyboard.up("z");
  await expect(card(host)).toHaveCount(0);
  await expect.poll(() => host.evaluate(() => workspace.panes[0].scale)).toBeCloseTo(zoom * 2);
  await host.waitForFunction(() => !workspace.busy);
  await reset();
  if (await mark.getAttribute("data-slot") === "comment-pin") {
    await host.keyboard.down("z");
    await host.mouse.move(center.x, center.y);
    await host.mouse.down();
    await host.mouse.move(center.x + 80, center.y + 60);
    await host.mouse.up();
    await host.keyboard.up("z");
    await expect.poll(() => host.evaluate(() => workspace.panes[0].scale)).toBeGreaterThan(zoom);
    await host.waitForFunction(() => !workspace.busy);
    await reset();
    await host.mouse.move(center.x, center.y);
    await host.mouse.down();
    await host.mouse.move(center.x + 40, center.y);
    await host.mouse.move(center.x, center.y);
    await host.mouse.up();
    await expect(card(host)).toHaveCount(0);
  }
  await host.mouse.move(center.x, center.y);
  await host.mouse.down({ button: "middle" });
  await host.mouse.move(center.x + 40, center.y);
  await host.mouse.up({ button: "middle" });
  await expect.poll(async () => (await mark.boundingBox()).x).toBe(box.x + 40);
  await host.waitForFunction(() => !workspace.busy);
  await reset();
  // One contact starts on the button, the other on the same pane's canvas.
  const session = await host.context().newCDPSession(host);
  const touch = (type, touchPoints) => session.send("Input.dispatchTouchEvent", { type, touchPoints });
  await touch("touchStart", [center, { ...center, x: center.x - 50 }]);
  await touch("touchMove", [center, { ...center, x: center.x - 100 }]);
  await touch("touchEnd", []);
  await session.detach();
  await expect.poll(() => host.evaluate(() => workspace.panes[0].scale)).toBeCloseTo(zoom * 2);
  await host.waitForFunction(() => !workspace.busy);
  await expect(card(host)).toHaveCount(0);
}

async function checkCoincidentPins(page) {
  // Post again at the first tip in the new room. The first member of
  // the resulting cluster must stay clustered when the others split off.
  const first = await page.evaluate(() => {
    const { x, y } = workspace.tabs.get(workspace.active).room.comments[0];
    return { x, y, zoom: 1 };
  });
  await page.evaluate(camera => workspace.navigate(0, camera), first);
  const draft = page.getByRole("textbox", { name: "Add a comment" });
  await draft.fill("Same spot");
  await draft.press("Enter");
  await expect(comments(page)).toHaveCount(4);
  await page.waitForFunction(() => !workspace.busy);
  await page.evaluate(camera => workspace.navigate(0, { ...camera, zoom: 0.25 }), first);
  await page.getByRole("button", { name: "Share", exact: true }).click();
  await expectCluster(page, 4);
  await clusters(page).press("Enter");
  await expect(clusters(page)).toHaveText("2");
  await expect(clusters(page)).toBeFocused();
  await expect(pins(page)).toHaveCount(2);
  await clusters(page).press("Enter");
  await page.waitForFunction(() => !workspace.busy);
  assert.equal(await page.evaluate(() => workspace.panes[0].scale), 256);
  await expect(clusters(page)).toBeFocused();
  console.log("PASS first member stays in focused pair and coincident tips cap at 256x");
}

async function checkClusterDuringEdit(page) {
  await page.evaluate(async () => {
    await workspace.navigate(0, { x: 50, y: 37.5, zoom: 0.5 });
    await workspace.command("splitRight");
    await workspace.apply({ kind: "create", shape: "TEXT", name: "Label", x: 0, y: 0, width: 120, height: 32 });
  });
  const panes = page.locator("section:visible");
  const left = panes.first();
  await expectCluster(left, 4);
  const canvas = panes.nth(1).locator(":scope > canvas");
  await canvas.press("Enter");
  await page.waitForFunction(() => workspace.textSelection);
  await page.keyboard.insertText("Draft");
  await page.waitForFunction(() => workspace.textSelection?.changed && !workspace.busy);
  await clusters(left).click();
  await expect(pins(left)).toHaveCount(2);
  await page.waitForFunction(() => !workspace.busy);
  assert.equal(await page.evaluate(() => workspace.state.activePane), 0);
  await canvas.focus();
  await page.waitForFunction(() => !workspace.busy && workspace.state.activePane === 1);
  await canvas.press("Enter");
  await page.waitForFunction(() => workspace.textSelection?.text === "Draft");
  await page.keyboard.press("Escape");
  console.log("PASS cross-pane count click commits text and fits pins");
}

async function checkDragAmongPins(host, guest) {
  const pin = spacingPin(host);
  await pin.click();
  await cardReply(host).fill("Preserve through drop");
  // Cross the middle pin in both directions, restoring the fixture.
  for (const dx of [-100, 100]) {
    const box = await pin.boundingBox();
    const revision = await guest.evaluate(() => workspace.state.revision);
    await host.mouse.move(box.x + 8, box.y + 24);
    await host.mouse.down();
    await host.mouse.move(box.x + 8 + dx, box.y + 24, { steps: 10 });
    await expect(pin).toHaveAttribute("data-dragging", "");
    await host.mouse.up();
    await dirty(guest, revision);
    await host.mouse.move(box.x + 200, box.y + 200, { steps: 4 });
    await expect(pin).not.toHaveAttribute("data-dragging", "");
    await expect(cardReply(host)).toHaveValue("Preserve through drop");
    assert.deepEqual(await pin.boundingBox(), { ...box, x: box.x + dx });
  }
  await cardReply(host).fill("");
  await host.keyboard.press("Escape");
}

async function checkClusters(host, guest) {
  const share = host.getByRole("button", { name: "Share", exact: true });
  await share.click();
  // At 50% the first two pins are still 30 px apart. The third bridges them.
  await host.evaluate(() => workspace.navigate(0, { x: 50, y: 37.5, zoom: 0.5 }));
  await host.evaluate(() => workspace.command("splitRight"));
  await host.evaluate(() => workspace.command("zoomPane", { index: 1, level: 2 }));
  const panes = host.locator("section:visible");
  if (process.env.ROOM_CLUSTERS_SCREENSHOT) await host.screenshot({ path: process.env.ROOM_CLUSTERS_SCREENSHOT });
  await expectCluster(panes.first(), 3);
  const { x, y } = await canvasCenter(host);
  const bubble = await clusters(panes.first()).boundingBox();
  assert.deepEqual([bubble.width, bubble.height], [64, 64]);
  assert.equal(bubble.x + 32, x + 16);
  assert.equal(bubble.y + 32, y - 16);
  for (const scope of [panes.nth(1), guest]) {
    await expect(pins(scope)).toHaveCount(3);
    await expect(clusters(scope)).toHaveCount(0);
  }
  const pin = spacingPin(panes.nth(1));
  await pin.click({ button: "right" });
  const hide = host.getByRole("menuitem", { name: "Hide comments" });
  await expect(hide).toBeFocused();
  await hide.press("Escape");
  await expect(pin).toBeFocused();
  if (await host.evaluate(() => /Mac/.test(navigator.platform))) {
    await pin.click({ modifiers: ["Control"] });
    await expect(hide).toBeFocused();
    await hide.press("Escape");
    await expect(pin).toBeFocused();
  }
  await pin.click({ button: "right" });
  if (process.env.ROOM_HIDE_MENU) await host.screenshot({ path: process.env.ROOM_HIDE_MENU });
  await hide.click();
  await expect(clusters(host)).toHaveCount(0);
  await expect(pins(host)).toHaveCount(0);
  await expect(pins(guest)).toHaveCount(3);
  await share.click();
  await expect(hideComments(host)).toBeChecked();
  await expect(comments(host)).toHaveCount(3);
  await share.click();
  await panes.nth(1).locator("canvas[tabindex]").press("Shift+c");
  await expectCluster(panes.first(), 3);
  await expect(pins(panes.nth(1))).toHaveCount(3);
  await checkClusterInk(host);
  await checkClusterActivation(host, guest, panes);
  await host.evaluate(() => workspace.command("closePane", { index: 1 }));
  await expectCluster(host, 3);
  await host.locator(".single-zoom select").selectOption("1");
  await expect(pins(host)).toHaveCount(3);
  await expect(clusters(host)).toHaveCount(0);
  const resetPins = () => host.evaluate(() => workspace.navigate(0, { x: 50, y: 37.5, zoom: 1 }));
  await checkMarkGestures(host, spacingPin(host), resetPins);
  await resetPins();
  await checkDragAmongPins(host, guest);
  await share.click();
  await checkClusterThresholds(host);
  console.log("PASS WebRTC bridge cluster, bubble center, independent pane and peer zoom, zoom separation");
}

async function checkHiddenPane(guest, share) {
  const selectHidden = async () => {
    await share.click();
    await hideComments(guest).check();
    await openSpacing(guest).click();
    await guest.waitForFunction(() => !workspace.busy);
    await share.click();
  };
  const closeLeftAndShow = async () => {
    await guest.evaluate(() => workspace.command("closePane", { index: 0 }));
    await guest.keyboard.press("Shift+c");
    await expect(pins(guest)).toHaveCount(2);
  };
  // The right pane keeps the selection when it becomes the only pane.
  await guest.evaluate(() => workspace.command("splitRight"));
  await selectHidden();
  await closeLeftAndShow();
  await expect(cardReply(guest)).toBeFocused();
  await expect(cardReply(guest)).toHaveValue("Draft from Share");
  await guest.keyboard.press("Escape");
  // A new pane at the same index must not inherit a closed pane's card.
  await selectHidden();
  await guest.evaluate(() => workspace.command("splitRight"));
  await closeLeftAndShow();
  await expect(card(guest)).toHaveCount(0);
}

async function checkShareThread(host, guest) {
  const share = guest.getByRole("button", { name: "Share", exact: true });
  const draft = guest.getByRole("textbox", { name: "Add a comment" });
  const reply = guest.getByRole("textbox", { name: "Reply" });
  await guest.evaluate(() => workspace.navigate(0, { x: -900, y: 500, zoom: 2 }));
  await draft.fill("Separate draft");
  await comments(guest).first().getByRole("button", { name: "Reply" }).click();
  await reply.fill("Draft from Share");
  if (process.env.ROOM_LIST_SCREENSHOT)
    await guest.screenshot({ path: process.env.ROOM_LIST_SCREENSHOT });
  assert.equal(await openSpacing(guest).count(), 1, "Share is missing the thread button");
  const revision = await guest.evaluate(() => workspace.state.revision);
  await hideComments(guest).check();
  await openSpacing(guest).press("Enter");
  await guest.waitForFunction(() => !workspace.busy && workspace.state.camera.x !== -900);
  await expect(openSpacing(guest)).toBeFocused();
  await expect(card(guest)).toHaveCount(0);
  await expect(pins(guest)).toHaveCount(0);
  await expect(hideComments(guest)).toBeChecked();
  await expect(reply).toHaveValue("Draft from Share");
  assert.equal(await guest.evaluate(() => workspace.state.revision), revision);
  await hideComments(guest).uncheck();
  await expect(cardReply(guest)).toBeFocused();
  await expect(cardReply(guest)).toHaveValue("Draft from Share");
  await tip(guest, 0, 0);
  await guest.keyboard.press("Escape");
  await checkHiddenPane(guest, share);
  await guest.evaluate(() => workspace.navigate(0, { x: -900, y: 500, zoom: 2 }));
  await share.click();
  await openSpacing(guest).click();
  await expect(cardReply(guest)).toBeFocused();
  await expect(cardReply(guest)).toHaveValue("Draft from Share");
  await guest.waitForFunction(() => !workspace.busy);
  await tip(guest, 0, 0);
  assert.equal(await guest.evaluate(() => workspace.panes[0].scale), 2);
  await expect(card(host)).toHaveCount(0);
  if (process.env.ROOM_CENTER_SCREENSHOT)
    await guest.screenshot({ path: process.env.ROOM_CENTER_SCREENSHOT });
  await cardReply(guest).fill("Draft from card");
  await guest.keyboard.press("Escape");
  await expect(spacingPin(guest)).toBeFocused();
  await share.click();
  await expect(reply).toHaveValue("Draft from card");
  await comments(guest).nth(1).getByRole("button", { name: "Reply" }).click();
  await reply.fill("Other reply");
  await searchComments(guest).fill("spacing");
  await guest.keyboard.press("Tab"); // Show resolved
  await guest.keyboard.press("Tab"); // Only my threads
  await expect(onlyMine(guest)).toBeFocused();
  await guest.keyboard.press("Tab"); // Only current page
  await expect(onlyPage(guest)).toBeFocused();
  await guest.keyboard.press("Tab"); // Hide comments
  await expect(hideComments(guest)).toBeFocused();
  await guest.keyboard.press("Tab"); // List
  await guest.keyboard.press("Tab"); // First result
  await expect(openSpacing(guest)).toBeFocused();
  await guest.keyboard.down("Enter");
  await expect(cardReply(guest)).toBeFocused();
  await guest.waitForFunction(() => !workspace.busy);
  await guest.keyboard.down("Enter");
  await guest.keyboard.up("Enter");
  await expect(cardReply(guest)).toHaveValue("Draft from card");
  await cardReply(guest).fill("");
  await guest.keyboard.press("Escape");
  await share.click();
  await expect(searchComments(guest)).toHaveValue("spacing");
  await expect(comments(guest)).toHaveCount(1);
  await expect(reply).toHaveValue("Other reply");
  await searchComments(guest).fill("");
  await reply.fill("");
  await guest.getByRole("button", { name: "Cancel reply" }).click();
  await expect(draft).toHaveValue("Separate draft");
  await expect(spacingThread(host).getByRole("article")).toHaveCount(0);
  console.log("PASS Share opens an offscreen pin at 200%, Enter repeat, focus and independent drafts");
}

async function checkComments(host, guest, moveLayer) {
  const composer = guest.getByRole("textbox", { name: "Add a comment" });
  const post = guest.getByRole("button", { name: "Post comment" });
  assert.equal(await composer.count(), 1, "joined room is missing the comment composer");
  await saveCopy(host);
  await composer.fill("   ");
  await expect(post).toBeDisabled();
  await composer.press("Enter");
  await expect(comments(guest)).toHaveCount(0);
  const before = await guest.evaluate(() => workspace.state.revision);
  const hostComposer = host.getByRole("textbox", { name: "Add a comment" });
  await hostComposer.fill("Looks good");
  await composer.fill("  Check the spacing");
  await composer.press("Shift+Enter");
  await composer.pressSequentially("<16 px>  ");
  await expect(post).toBeEnabled();
  await composer.press("Enter");
  await expect(composer).toHaveValue("");
  await expect(comments(guest)).toHaveCount(1);
  await guest.waitForFunction(revision => workspace.state.dirty && workspace.state.revision > revision, before);
  if (negativeControl) {
    await guest.waitForFunction(() => window.droppedTrysteroUpdates > 0);
    await assert.rejects(comments(host).first().waitFor({ timeout: 1000 }), { name: "TimeoutError" });
    console.error("FAIL room comment divergence: guest posted, host missed dropped WebRTC Yjs update");
    process.exitCode = 1;
  }
  for (const page of negativeControl ? [guest] : [guest, host]) {
    await expect(comments(page)).toHaveCount(1);
    await expect(comments(page).getByText("Trystero guest", { exact: true })).toBeVisible();
    assert.equal(await comments(page).locator("[dir=auto]").textContent(), "Check the spacing\n<16 px>");
  }
  await expect(hostComposer).toHaveValue("Looks good");
  if (!negativeControl) {
    await host.waitForFunction(() => !workspace.busy && workspace.state.dirty);
    await checkPinPlacement(host, guest, moveLayer);
  } else {
    await expect(pins(guest)).toHaveCount(1);
    await expect(pins(host)).toHaveCount(0);
  }
  await host.getByRole("button", { name: "Post comment" }).click();
  await expect(hostComposer).toHaveValue("");
  for (const page of [guest, host]) {
    await expect(comments(page)).toHaveCount(negativeControl && page === host ? 1 : 2);
    await expect(comments(page).first()).toContainText("Trystero host");
    await expect(comments(page).first().locator("[dir=auto]")).toHaveText("Looks good");
  }
  if (process.env.ROOM_COMMENTS_SCREENSHOT) await host.screenshot({ path: process.env.ROOM_COMMENTS_SCREENSHOT });
  await checkReplies(host, guest);
  assert.equal(await comments(guest).filter({ hasText: "Looks good" }).getByRole("button", { name: "Resolve" }).count(), 1,
    "Share is missing Resolve on the host thread");
  if (negativeControl) return;
  for (const page of [host, guest]) await expect(pins(page)).toHaveCount(2);
  if (process.env.ROOM_PINS_SCREENSHOT) {
    const share = host.getByRole("button", { name: "Share", exact: true });
    await share.click();
    await host.screenshot({ path: process.env.ROOM_PINS_SCREENSHOT });
    await share.click();
  }
  const list = commentList(guest);
  await expect(list).toHaveAttribute("tabindex", "0");
  await guest.waitForFunction(() => !workspace.busy);
  await checkShareThread(host, guest);
  await guest.evaluate(() => workspace.navigate(0, { x: 50, y: 37.5, zoom: 1 }));
  await composer.fill("Long comment\n".repeat(20));
  await composer.press("Enter");
  await expect(comments(host)).toHaveCount(3);
  await expectPeerOrder(host, guest);
  await composer.press("Shift+Tab");
  for (const index of [2, 1, 0]) {
    const resolve = comments(guest).nth(index).getByRole("button", { name: "Resolve" });
    await expect(resolve).toBeFocused();
    await resolve.press("Shift+Tab");
    const reply = comments(guest).nth(index).getByRole("button", { name: "Reply" });
    await expect(reply).toBeFocused();
    await reply.press("Shift+Tab");
    const open = comments(guest).nth(index).getByRole("button", { name: /^Trystero / });
    await expect(open).toBeFocused();
    await open.press("Shift+Tab");
  }
  await expect(list).toBeFocused();
  await list.press("End");
  await expect.poll(() => list.evaluate(el => el.scrollTop)).toBeGreaterThan(0);
  await checkClusters(host, guest);
  console.log("PASS page comments by keyboard and button on both WebRTC peers");
}

async function checkFollowDuringReply(host, guest) {
  await onlyPage(guest).check();
  const original = await guest.evaluate(() => workspace.state.page);
  await guest.getByRole("button", { name: "Follow Trystero host" }).click();
  await guest.getByRole("button", { name: "Unfollow Trystero host" }).waitFor();
  const reply = comments(guest).first().getByRole("button", { name: "Reply" });
  await reply.click();
  const composer = guest.getByRole("textbox", { name: "Reply" });
  await composer.fill("Still writing");
  await host.evaluate(() => workspace.command("nextPage"));
  await guest.waitForFunction(page => !workspace.busy && workspace.state.page !== page, original);
  await guest.keyboard.type(" the reply");
  await guest.keyboard.press("Enter");
  await guest.waitForFunction(() => !workspace.busy);
  assert.equal(await comments(guest).count(), 0, "reply fragment posted on the followed page");
  await expect(comments(host)).toHaveCount(3);
  await expect(onlyPage(host)).not.toBeChecked();
  await onlyPage(guest).uncheck();
  await expect(comments(guest)).toHaveCount(3);
  for (const page of [host, guest]) {
    await expect(pins(page)).toHaveCount(0);
    await expect(clusters(page)).toHaveCount(0);
  }
  await expect(guest.getByRole("textbox", { name: "Add a comment" })).toHaveValue("");
  await host.evaluate(() => workspace.command("previousPage"));
  await guest.waitForFunction(page => !workspace.busy && workspace.state.page === page, original);
  for (const page of [host, guest]) await expect(pins(page)).toHaveCount(3);
  await guest.getByRole("button", { name: "Unfollow Trystero host" }).click();
  await reply.click();
  await expect(composer).toHaveValue("Still writing");
  console.log("PASS following a page switch preserves the draft and cannot post a reply fragment");
}

async function savedBytes(page) {
  await saveCopy(page);
  const encoded = await page.evaluate(async () => {
    const copy = await fetch(workspace.url);
    return (await copy.bytes()).toBase64();
  });
  return Buffer.from(encoded, "base64");
}

async function savedComments(page) {
  const { graph } = await figFormat.readDocument({ name: "Comments.fig", data: await savedBytes(page) });
  return readComments(graph);
}

async function checkSavedNumbers(page) {
  const data = await savedBytes(page);
  const { graph } = await figFormat.readDocument({ name: "Ties.fig", data });
  const threads = readComments(graph);
  assert.equal(threads.length, 5);
  assert.ok(threads.find(thread => thread.id === "gone")?.deleted);
  assert.ok(threads.every(thread => !("number" in thread)));
  const reopened = await page.context().newPage();
  await reopened.goto(page.url());
  await reopened.waitForFunction(() => window.workspace?.language);
  await reopened.evaluate(bytes => workspace.open(new File([bytes], "Saved.fig")), new Uint8Array(data));
  await reopened.getByRole("button", { name: "Share", exact: true }).click();
  await expect(onlyPage(reopened)).toBeChecked();
  await expect(hideComments(reopened)).toBeChecked();
  await expect(clusters(reopened)).toHaveCount(0);
  await hideComments(reopened).uncheck();
  await expect(clusters(reopened)).toHaveText("3");
  await expect(threadTexts(reopened)).toHaveText(["Check contrast", "Align labels", "Review spacing"]);
  await expect(threadPlaces(reopened)).toHaveText(["#4 · Page 1", "#5 · Page 1", "#1 · Page 1"]);
  await reopened.close();
}

async function checkResolution(host, guest) {
  const thread = page => comments(page).filter({ hasText: "Looks good" });
  if (!negativeControl) {
    for (const page of [host, guest]) {
      await page.evaluate(() => workspace.navigate(0, { x: 50, y: 37.5, zoom: 0.5 }));
      await expectCluster(page, 3);
    }
  }
  const [hostRevision, guestRevision] = await Promise.all([saveCopy(host), saveCopy(guest)]);
  const draft = host.getByRole("textbox", { name: "Add a comment" });
  await draft.fill("Separate note");
  await thread(host).getByRole("button", { name: "Reply" }).click();
  const reply = host.getByRole("textbox", { name: "Reply" });
  await reply.fill("Still reviewing");
  const post = host.getByRole("button", { name: "Post reply" });
  await post.hover();
  await host.mouse.down();
  const dropped = await guest.evaluate(() => window.droppedTrysteroUpdates ?? 0);
  const resolve = thread(guest).getByRole("button", { name: "Resolve" });
  await expect(resolve).toHaveAccessibleDescription("Looks good");
  if (process.env.ROOM_RESOLVE_SCREENSHOT) {
    await resolve.focus();
    await guest.screenshot({ path: process.env.ROOM_RESOLVE_SCREENSHOT });
  }
  await resolve.press("Enter");
  await expect(thread(guest)).toHaveCount(0);
  await dirty(guest, guestRevision);
  await expect(commentList(guest)).toBeFocused();
  if (negativeControl) {
    await guest.waitForFunction(before => window.droppedTrysteroUpdates > before, dropped);
    await assert.rejects(thread(host).waitFor({ state: "detached", timeout: 1000 }), { name: "TimeoutError" });
    await host.mouse.move(0, 0);
    await host.mouse.up();
    await expect(reply).toHaveValue("Still reviewing");
    assert.equal(await host.evaluate(() => workspace.state.dirty), false);
    console.error("FAIL room resolution divergence: guest resolved, host missed dropped WebRTC Yjs update");
    process.exitCode = 1;
    return;
  }
  await expect(thread(host)).toHaveCount(0);
  await dirty(host, hostRevision);
  await expect(commentList(host)).toBeFocused();
  await host.mouse.up();
  await host.waitForFunction(() => !workspace.busy);
  await expect(draft).toHaveValue("Separate note");
  await expect(guest.getByRole("textbox", { name: "Reply" })).toHaveValue("Still writing");
  for (const page of [host, guest]) {
    await expect(comments(page)).toHaveCount(2);
    await expect(threadTexts(page)).toHaveText(page === host
      ? [/^Long comment/, /Check the spacing/] : [/Check the spacing/, /^Long comment/]);
    await expect(threadPlaces(page)).toHaveText(page === host
      ? ["#3 · Page 1", "#1 · Page 1"] : ["#1 · Page 1", "#3 · Page 1"]);
    await expectCluster(page, 2);
  }
  const [hostSaved, guestSaved] = await Promise.all([saveCopy(host), saveCopy(guest)]);
  await hideComments(guest).check();
  await expect(clusters(guest)).toHaveCount(0);
  await openSpacing(guest).click();
  await guest.waitForFunction(() => !workspace.busy);
  await expect(card(guest)).toHaveCount(0);
  await guest.getByRole("textbox", { name: "Reply" }).focus();
  await spacingThread(host).getByRole("button", { name: "Resolve" }).click();
  await Promise.all([dirty(host, hostSaved), dirty(guest, guestSaved)]);
  await expect(commentList(guest)).toBeFocused();
  await guest.keyboard.type(" the reply");
  await guest.keyboard.press("Enter");
  await guest.waitForFunction(() => !workspace.busy);
  await expect(guest.getByRole("textbox", { name: "Add a comment" })).toHaveValue("");
  await expect(comments(guest)).toHaveCount(1);
  await expect(pins(guest)).toHaveCount(0);
  await expect(clusters(guest)).toHaveCount(0);
  await hideComments(guest).uncheck();
  await expect(card(guest)).toHaveCount(0);
  for (const page of [host, guest]) {
    await expect(comments(page)).toHaveCount(1);
    await expect(comments(page)).toContainText("Long comment");
    await expect(clusters(page)).toHaveCount(0);
    await expect(pins(page)).toHaveCount(1);
    await expect(spacingPin(page)).toHaveCount(0);
    const resolved = (await savedComments(page)).filter(thread => thread.resolved && thread.resolvedAt && !thread.deleted);
    assert.equal(resolved.length, 2);
    const conversation = resolved.find(thread => thread.text === "Looks good");
    assert.deepEqual(conversation.replies.map(entry => entry.text), ["Updated\n<16 px>", "Thanks!"]);
  }
  console.log("PASS WebRTC resolution, both dirty states, in-flight drafts and both resolved FIG copies");
}

async function checkReopen(host, guest) {
  const show = page => page.getByRole("checkbox", { name: "Show resolved comments" });
  const thread = (page, text) => comments(page).filter({ hasText: text });
  const action = (page, text, name) => thread(page, text).getByRole("button", { name, exact: true });
  assert.equal(await show(guest).count(), 1, "Share is missing Show resolved comments");
  await expect(show(guest)).not.toBeChecked();
  // The dropped guest edits left the earlier conversation divergent. Start
  // with a fresh host thread that both peers have observed becoming resolved.
  const text = negativeControl ? "Ready to revisit" : "Looks good";
  if (negativeControl) {
    await host.getByRole("button", { name: "Cancel reply" }).click();
    const composer = host.getByRole("textbox", { name: "Add a comment" });
    await composer.fill(text);
    await composer.press("Enter");
    await expect(thread(guest, text)).toHaveCount(1);
    await action(host, text, "Resolve").click();
    await expect(thread(guest, text)).toHaveCount(0);
  }
  const [hostSaved, guestSaved] = await Promise.all([saveCopy(host), saveCopy(guest)]);
  if (!negativeControl) {
    await onlyMine(guest).check();
    await onlyMine(host).check();
    await expect(comments(host)).toHaveCount(0);
    await show(host).check();
    await expect(comments(host)).toHaveCount(1);
    await expect(action(host, text, "Reopen")).toBeVisible();
    await show(host).uncheck();
    await onlyMine(host).uncheck();
    await searchComments(guest).fill("updated");
    await expect(comments(guest)).toHaveCount(0);
    await expect(guest.getByText("No comments match.")).toBeVisible();
  }
  await show(guest).press("Space");
  await expect(show(guest)).toBeChecked();
  await expect(show(host)).not.toBeChecked();
  await expect(thread(host, text)).toHaveCount(0);
  const reopen = action(guest, text, "Reopen");
  await expect(reopen).toHaveAccessibleDescription(text);
  if (!negativeControl) {
    await expect(comments(guest)).toHaveCount(1);
    await expect(threadPlaces(guest)).toHaveText(["#2 · Page 1"]);
    await expectCluster(guest, 3);
    await searchComments(guest).fill("");
    await expect(threadTexts(guest)).toHaveText([/Check the spacing/, "Looks good", /^Long comment/]);
    await expect(clusters(host)).toHaveCount(0);
    await guest.evaluate(() => workspace.navigate(0, { x: 50, y: 37.5, zoom: 1 }));
    await expect(pins(guest)).toHaveCount(3);
    await expect(spacingPin(guest)).toHaveCSS("filter", "grayscale(1)");
    await expect(pins(host)).toHaveCount(1);
    await openSpacing(guest).press("Enter");
    await expect(cardReply(guest)).toBeFocused();
    await expect(card(guest).getByRole("button", { name: "Reopen" })).toBeVisible();
    await tip(guest, 0, 0);
    await guest.keyboard.press("Escape");
    await guest.getByRole("button", { name: "Share", exact: true }).click();
    await expect(thread(guest, text).getByRole("article")).toHaveCount(2);
    await expect(comments(host)).toHaveCount(1);
    const nextWorkspace = await guest.context().newPage();
    await nextWorkspace.goto(guest.url());
    await expect(nextWorkspace.locator(".room-show-resolved input")).toBeChecked();
    await expect(nextWorkspace.locator(".room-only-mine input")).toBeChecked();
    await expect(nextWorkspace.locator(".room-sort")).toHaveValue("oldest");
    await nextWorkspace.close();
    await searchComments(guest).fill("updated");
  }
  for (const page of [host, guest]) assert.equal(await page.evaluate(() => workspace.state.dirty), false);
  const dropped = await guest.evaluate(() => window.droppedTrysteroUpdates ?? 0);
  await reopen.focus();
  if (!negativeControl && process.env.ROOM_REOPEN_SCREENSHOT)
    await guest.screenshot({ path: process.env.ROOM_REOPEN_SCREENSHOT });
  await guest.keyboard.down("Enter");
  await dirty(guest, guestSaved);
  await expect(action(guest, text, "Resolve")).toBeFocused();
  await guest.keyboard.down("Enter");
  await guest.keyboard.up("Enter");
  await guest.waitForFunction(() => !workspace.busy);
  await expect(action(guest, text, "Resolve")).toBeFocused();
  if (negativeControl) {
    await guest.waitForFunction(before => window.droppedTrysteroUpdates > before, dropped);
    await assert.rejects(thread(host, text).waitFor({ timeout: 1000 }), { name: "TimeoutError" });
    await show(host).check();
    await expect(action(host, text, "Reopen")).toBeVisible();
    assert.equal(await host.evaluate(() => workspace.state.dirty), false);
    console.error("FAIL room reopen divergence: guest reopened, host missed dropped WebRTC Yjs update");
    process.exitCode = 1;
    return;
  }
  await dirty(host, hostSaved);
  await show(guest).uncheck();
  await expect(onlyMine(guest)).toBeChecked();
  await onlyMine(guest).uncheck();
  await expect(comments(guest)).toHaveCount(1);
  await expect(action(guest, text, "Resolve")).toBeVisible();
  await searchComments(guest).fill("");
  for (const page of [host, guest]) {
    await expect(comments(page)).toHaveCount(2);
    await expect(action(page, text, "Resolve")).toBeVisible();
    const saved = await savedComments(page);
    assert.equal(saved.length, 3);
    const reopened = saved.find(thread => thread.text === text);
    assert.ok(!reopened.deleted && !reopened.resolved);
    assert.equal(reopened.resolvedAt, null);
    assert.deepEqual(reopened.replies.map(entry => entry.text), ["Updated\n<16 px>", "Thanks!"]);
    assert.ok(saved.some(thread => thread.text.startsWith("Check the spacing") && thread.resolved && thread.resolvedAt));
  }
  await action(host, text, "Reply").click();
  await expect(host.getByRole("textbox", { name: "Reply" })).toHaveValue("Still reviewing");
  await show(host).check();
  await expectCluster(host, 3);
  await host.evaluate(() => workspace.navigate(0, { x: 50, y: 37.5, zoom: 1 }));
  const spacing = "Check the spacing";
  const [hostRevision, guestRevision] = await Promise.all([saveCopy(host), saveCopy(guest)]);
  await action(host, spacing, "Reopen").click();
  await Promise.all([dirty(host, hostRevision), dirty(guest, guestRevision)]);
  for (const page of [host, guest]) {
    await expect(comments(page)).toHaveCount(3);
    await expect(action(page, spacing, "Resolve")).toBeVisible();
    await expect(spacingPin(page)).toHaveCSS("filter", "none");
    await expect(pins(page)).toHaveCount(3);
  }
  await action(guest, spacing, "Reply").click();
  await expect(guest.getByRole("textbox", { name: "Reply" })).toHaveValue("Still writing");
  // The selected thread keeps its composer, but a held press cannot reopen it.
  await host.getByRole("button", { name: "Post reply" }).hover();
  await host.mouse.down();
  await action(guest, text, "Resolve").click();
  await expect(action(host, text, "Reopen")).toBeVisible();
  await host.mouse.up();
  await host.waitForFunction(() => !workspace.busy);
  await expect(action(host, text, "Reopen")).toBeVisible();
  await expect(thread(host, text).getByRole("article")).toHaveCount(2);
  await expect(host.getByRole("textbox", { name: "Reply" })).toHaveValue("Still reviewing");
  await show(host).uncheck();
  await expect(host.getByRole("textbox", { name: "Add a comment" })).toHaveValue("Separate note");
  // Enter on the filter must not implicitly submit the restored draft.
  await show(host).press("Enter");
  await host.waitForFunction(() => !workspace.busy);
  await expect(host.getByRole("textbox", { name: "Add a comment" })).toHaveValue("Separate note");
  await expect(thread(host, "Separate note")).toHaveCount(0);
  await show(host).check();
  await action(host, text, "Reply").click();
  const reply = host.getByRole("textbox", { name: "Reply" });
  await expect(reply).toHaveValue("Still reviewing");
  const [hostClean, guestClean] = await Promise.all([saveCopy(host), saveCopy(guest)]);
  await reply.press("Enter");
  await Promise.all([dirty(host, hostClean), dirty(guest, guestClean)]);
  for (const page of [host, guest]) {
    await expect(action(page, text, "Resolve")).toBeVisible();
    const saved = await savedComments(page);
    assert.equal(saved.length, 3);
    assert.ok(saved.every(thread => !thread.deleted && !thread.resolved && !thread.resolvedAt));
    assert.equal(saved.find(thread => thread.text.startsWith(spacing)).resolvedAt, null);
    assert.deepEqual(saved.find(thread => thread.text === text).replies.map(entry => entry.text),
      ["Updated\n<16 px>", "Thanks!", "Still reviewing"]);
  }
  await expect(guest.getByRole("textbox", { name: "Reply" })).toHaveValue("Still writing");
  await expect(host.getByRole("textbox", { name: "Add a comment" })).toHaveValue("Separate note");
  await expectPeerOrder(host, guest);
  console.log("PASS local creation order through live posts, replies, resolution, filters and drafts");
  for (const page of [host, guest]) {
    const share = page.getByRole("button", { name: "Share", exact: true });
    await page.evaluate(() => workspace.navigate(0, { x: 50, y: 37.5, zoom: 0.5 }));
    await share.click();
    await clusters(page).press("Enter");
    await expect(spacingPin(page)).toBeFocused();
    await share.click();
    await expect(comments(page)).toHaveCount(3);
    assert.equal(await page.evaluate(() => workspace.state.dirty), false);
  }
  await expect(guest.getByRole("textbox", { name: "Reply" })).toHaveValue("Still writing");
  await expect(host.getByRole("textbox", { name: "Add a comment" })).toHaveValue("Separate note");
  console.log("PASS WebRTC reopen both ways, local filters, drafts, reply to reopen, dirty states and both FIGs");
}

async function checkPinThreads(host, guest) {
  const share = page => page.getByRole("button", { name: "Share", exact: true });
  const pin = page => page.getByRole("button", { name: "Trystero host: Looks good" });
  await host.getByRole("checkbox", { name: "Show resolved comments" }).check();
  for (const page of [host, guest]) await share(page).click();
  await pin(host).click();
  await expect(cardReply(host)).toBeFocused();
  const anchor = await pin(host).boundingBox();
  const dialog = await card(host).boundingBox();
  assert.ok(Math.abs(dialog.x - anchor.x - anchor.width - 8) < 1 / 64);
  assert.ok(Math.abs(dialog.y - anchor.y) < 1 / 64);
  await expect(card(host).getByRole("article")).toHaveText([
    /Trystero guest.*Updated\s+<16 px>/s, /Trystero host.*Thanks!/, /Trystero host.*Still reviewing/,
  ]);
  if (process.env.ROOM_THREAD_SCREENSHOT)
    await host.screenshot({ path: process.env.ROOM_THREAD_SCREENSHOT });
  await cardReply(host).fill("Pending reply");
  await card(host).getByRole("button", { name: "Close" }).click();
  await expect(pin(host)).toBeFocused();
  await host.keyboard.press("Space");
  await expect(cardReply(host)).toHaveValue("Pending reply");
  await pin(guest).click();
  await expect(cardReply(guest)).toHaveValue("");
  // A held Resolve press must not turn into Reopen when the peer resolves first.
  await card(host).getByRole("button", { name: "Resolve" }).hover();
  await host.mouse.down();
  await card(guest).getByRole("button", { name: "Resolve" }).click();
  await expect(card(host).getByRole("button", { name: "Reopen" })).toBeVisible();
  await host.mouse.up();
  await host.waitForFunction(() => !workspace.busy);
  await expect(cardReply(host)).toHaveValue("Pending reply");
  await card(host).getByRole("button", { name: "Reopen" }).click();
  await expect(card(host).getByRole("button", { name: "Resolve" })).toBeVisible();
  await share(host).click();
  await host.getByRole("checkbox", { name: "Show resolved comments" }).uncheck();
  await share(host).click();
  await pin(host).click();
  await pin(guest).click();
  await card(host).getByRole("button", { name: "Post reply" }).hover();
  await host.mouse.down();
  await card(guest).getByRole("button", { name: "Resolve" }).click();
  await expect(card(host)).toHaveCount(0);
  await host.mouse.up();
  await host.keyboard.type("tail");
  await host.keyboard.press("Enter");
  await share(guest).click();
  const show = guest.getByRole("checkbox", { name: "Show resolved comments" });
  await show.check();
  await comments(guest).filter({ hasText: "Looks good" }).getByRole("button", { name: "Reopen" }).click();
  await show.uncheck();
  await pin(host).press("Enter");
  await expect(cardReply(host)).toHaveValue("Pending reply");
  await expect(card(host).getByRole("article")).toHaveCount(3);
  await cardReply(host).press("Shift+Enter");
  await host.keyboard.insertText("from the pin");
  await host.keyboard.press("Enter");
  await expect(cardReply(host)).toHaveValue("");
  await expect(comments(guest).getByRole("article").last()).toContainText("Pending reply from the pin");
  await host.keyboard.press("Escape");
  await share(host).click();
  await expect(host.getByRole("textbox", { name: "Add a comment" })).toHaveValue("Separate note");
  await expect(guest.getByRole("textbox", { name: "Reply" })).toHaveValue("Still writing");
  for (const page of [host, guest]) {
    const saved = await savedComments(page);
    assert.equal(saved.length, 3);
    const thread = saved.find(entry => entry.text === "Looks good");
    assert.equal(thread.replies.length, 4);
    assert.equal(thread.replies.at(-1).text, "Pending reply\nfrom the pin");
  }
  const viewport = host.viewportSize();
  await share(host).click();
  for (const height of [600, 320, 260]) {
    await host.setViewportSize({ width: 480, height });
    await host.waitForFunction(() => !workspace.busy && workspace.panes[0].canvas.clientWidth <= 480);
    await pin(host).click();
    await expect(cardReply(host)).toBeFocused();
    const narrowPin = await pin(host).boundingBox();
    const narrowCard = await card(host).boundingBox();
    assert.ok(narrowCard.y >= narrowPin.y + narrowPin.height || narrowCard.y + narrowCard.height <= narrowPin.y);
    const messages = card(host).locator(".thread-messages");
    await expect(messages).toBeVisible();
    for (const item of [messages.getByText("Looks good"), messages.getByRole("article").last(), cardReply(host)]) {
      await item.scrollIntoViewIfNeeded();
      await expect(item).toBeInViewport({ ratio: 0.75 });
    }
    await pin(host).click();
    await expect(card(host)).toHaveCount(0);
  }
  await host.setViewportSize(viewport);
  await share(host).click();
  console.log("PASS WebRTC pin cards, narrow toggle, preserved drafts through remote resolve, multiline reply and both FIGs");
}

async function checkPinResolutionMenu(host, guest) {
  const share = page => page.getByRole("button", { name: "Share", exact: true });
  const show = page => page.getByRole("checkbox", { name: "Show resolved comments" });
  const pin = page => pins(page).and(page.getByRole("button", { name: "Trystero host: Looks good", exact: true }));
  const canvas = page => page.locator("canvas[tabindex]:visible");
  const menu = page => page.locator(".comment-menu:popover-open");
  const action = (page, name) => menu(page).getByRole("menuitem", { name, exact: true });
  const rightClick = page => pin(page).click({ button: "right" });
  await expect(show(host)).not.toBeChecked();
  await show(guest).check();
  for (const page of [host, guest]) await share(page).click();

  await pin(host).click();
  await expect(cardReply(host)).toBeFocused();
  await rightClick(host);
  assert.equal(await action(host, "Resolve").count(), 1, "Pin menu is missing Resolve");
  await expect(menu(host).getByRole("menuitem")).toHaveText(["Resolve", "Copy text", "Delete", "Hide comments"]);
  await expect(card(host)).toBeVisible();
  await expect(action(host, "Hide comments")).toBeFocused();
  await host.keyboard.press("Home");
  await expect(action(host, "Resolve")).toBeFocused();
  await host.keyboard.press("ArrowUp");
  await expect(action(host, "Hide comments")).toBeFocused();
  await host.keyboard.press("ArrowDown");
  await expect(action(host, "Resolve")).toBeFocused();
  await host.keyboard.press("ArrowDown");
  await expect(action(host, "Copy text")).toBeFocused();
  await host.keyboard.press("ArrowDown");
  await expect(action(host, "Delete")).toBeFocused();
  await host.keyboard.press("ArrowDown");
  await expect(action(host, "Hide comments")).toBeFocused();
  await host.keyboard.press("ArrowUp");
  await expect(action(host, "Delete")).toBeFocused();
  await host.keyboard.press("ArrowUp");
  await expect(action(host, "Copy text")).toBeFocused();
  await host.keyboard.press("End");
  await expect(action(host, "Hide comments")).toBeFocused();
  await host.keyboard.press("Tab");
  await expect(menu(host)).toHaveCount(0);
  await expect(pin(host)).toBeFocused();
  await rightClick(host);
  if (process.env.ROOM_RESOLVE_MENU) await host.screenshot({ path: process.env.ROOM_RESOLVE_MENU });
  await action(host, "Resolve").click();
  await expect(card(host)).toHaveCount(0);
  await expect(pin(host)).toHaveCount(0);
  await expect(canvas(host)).toBeFocused();
  await expect(pin(guest)).toHaveAttribute("data-resolved", "");
  await rightClick(guest);
  await expect(menu(guest).getByRole("menuitem")).toHaveText(["Reopen", "Copy text", "Delete", "Hide comments"]);
  await action(guest, "Reopen").click();
  await expect(pin(guest)).not.toHaveAttribute("data-resolved", "");
  await expect(pin(guest)).toBeFocused();
  await expect(pin(host)).toBeVisible();

  await rightClick(guest);
  const resolve = action(guest, "Resolve");
  await resolve.focus();
  const pressed = await resolve.elementHandle();
  await resolve.hover();
  await guest.mouse.down();
  await rightClick(host);
  await action(host, "Resolve").click();
  const reopen = action(guest, "Reopen");
  await expect(reopen).toBeFocused();
  assert.equal(await pressed.evaluate(button => button.isConnected), false);
  await pressed.dispose();
  await guest.mouse.up();
  await expect(reopen).toBeFocused();
  await expect(pin(host)).toHaveCount(0);
  const reopening = await reopen.elementHandle();
  await share(host).click();
  await show(host).check();
  await comments(host).filter({ hasText: "Looks good" }).getByRole("button", { name: "Reopen" }).click();
  await expect(resolve).toBeFocused();
  assert.equal(await reopening.evaluate(button => button.isConnected), false);
  await reopening.dispose();
  await show(host).uncheck();
  await share(host).click();
  await resolve.press("Escape");
  await expect(pin(guest)).toBeFocused();

  await pin(host).click();
  await expect(cardReply(host)).toBeFocused();
  await rightClick(host);
  await expect(action(host, "Resolve")).toBeVisible();
  await rightClick(guest);
  await action(guest, "Resolve").click();
  await expect(menu(host)).toHaveCount(0);
  await expect(card(host)).toHaveCount(0);
  await expect(canvas(host)).toBeFocused();
  await expect(pin(guest)).toHaveAttribute("data-resolved", "");
  await rightClick(guest);
  await action(guest, "Reopen").click();
  await expect(pin(host)).toBeVisible();
  for (const page of [host, guest]) await share(page).click();
  await expect(show(host)).not.toBeChecked();
  await expect(show(guest)).toBeChecked();
  await show(guest).uncheck();
  console.log("PASS WebRTC pin menu Resolve and Reopen, held press cancellation, focus and independent resolved filters");
}

async function checkPinDelete(host, guest) {
  const peers = [host, guest];
  const title = "Delete this thread";
  const share = page => page.getByRole("button", { name: "Share", exact: true });
  const pin = page => pins(page).and(page.getByRole("button", { name: "Trystero host: " + title, exact: true }));
  const action = page => page.getByRole("menuitem", { name: "Delete", exact: true });
  const confirm = page => page.getByRole("alertdialog", { name: "Delete comment?" });
  const cancel = page => confirm(page).getByRole("button", { name: "Cancel", exact: true });
  const remove = page => confirm(page).getByRole("button", { name: "Delete", exact: true });
  const snapshot = page => page.evaluate(() => {
    const { revision, dirty, undo, redo } = workspace.state;
    return { revision, dirty, undo, redo, comments: workspace.tabs.get(workspace.active).room.comments };
  });
  const cameras = await Promise.all(peers.map(page => page.evaluate(() => workspace.state.camera)));
  await Promise.all(peers.map(page => page.evaluate(() => workspace.navigate(0, { x: -160, y: 160, zoom: 1 }))));
  await host.getByRole("textbox", { name: "Add a comment" }).fill(title);
  await host.getByRole("button", { name: "Post comment" }).click();
  for (const page of peers) {
    await expect(comments(page).filter({ hasText: title })).toHaveCount(1);
    await share(page).click();
    await expect(pin(page)).toBeVisible();
  }
  await pin(host).click();
  await cardReply(host).fill("Posted inside the thread");
  await card(host).getByRole("button", { name: "Post reply" }).click();
  await pin(guest).click();
  await expect(card(guest).getByText("Posted inside the thread")).toBeVisible();
  await cardReply(guest).fill("Draft stays if deletion is canceled");
  await Promise.all(peers.map(saveCopy));
  const before = await Promise.all(peers.map(snapshot));
  const open = async (page, keyboard = false) => {
    await pin(page).click({ button: "right" });
    assert.equal(await action(page).count(), 1, "Pin menu is missing Delete");
    if (keyboard) {
      await page.keyboard.press("Home");
      await page.keyboard.press("ArrowDown");
      await page.keyboard.press("ArrowDown");
      await expect(action(page)).toBeFocused();
      await page.keyboard.down("Enter");
      await expect(cancel(page)).toBeFocused();
      await page.keyboard.down("Enter");
      await page.keyboard.up("Enter");
    } else await action(page).click();
    await expect(confirm(page)).toHaveAccessibleDescription(
      "This removes the comment and all of its replies for everyone.");
    await expect(cancel(page)).toBeFocused();
  };
  await open(guest, true);
  if (process.env.ROOM_DELETE_DIALOG) await guest.screenshot({ path: process.env.ROOM_DELETE_DIALOG });
  await cancel(guest).click();
  await expect(pin(guest)).toBeFocused();
  await open(guest);
  await guest.keyboard.press("Escape");
  await expect(pin(guest)).toBeFocused();
  await expect(cardReply(guest)).toHaveValue("Draft stays if deletion is canceled");
  assert.deepEqual(await Promise.all(peers.map(snapshot)), before, "Cancel and Escape must not edit either document");

  const workerDelete = (page, stale) => page.evaluate(({ title, stale }) => {
    const { room, worker } = workspace.tabs.get(workspace.active);
    const thread = room.comments.find(thread => thread.text === title);
    return workspace.ask(worker, { op: "roomDeleteComment", roomId: room.id, threadId: thread?.id,
      pageId: workspace.state.page, pane: 0, visit: workspace.state.visit + Number(stale) });
  }, { title, stale });
  await assert.rejects(workerDelete(guest, true), /Page changed/);
  assert.deepEqual(await Promise.all(peers.map(snapshot)), before);
  await open(host);
  await open(guest);
  await remove(guest).press("Space");
  for (const [index, page] of peers.entries()) {
    await expect(confirm(page)).toHaveCount(0);
    await expect(card(page)).toHaveCount(0);
    await expect(pin(page)).toHaveCount(0);
    await expect(page.locator("canvas[tabindex]:visible")).toBeFocused();
    await dirty(page, before[index].revision);
    await share(page).click();
    await expect(comments(page).filter({ hasText: title })).toHaveCount(0);
    const stored = await savedComments(page);
    const thread = stored.find(item => item.text === title);
    assert.equal(thread?.deleted, true, "Saved FIG must retain the deleted thread as a tombstone");
    assert.deepEqual(thread.replies.map(reply => reply.text), ["Posted inside the thread"]);
    assert.equal(stored.filter(item => !item.deleted).length, before[index].comments.length - 1);
    await page.evaluate(camera => workspace.navigate(0, camera), cameras[index]);
  }
  await assert.rejects(workerDelete(guest, false), /Thread changed/);
  console.log("PASS WebRTC pin Delete for the author and another guest, Cancel and Escape, stale and missing target refusal, focus, and both FIG tombstones");
}

async function checkPinDeleteReply(host, guest) {
  const peers = [host, guest], title = "Keep this thread";
  const first = "Remove this reply", second = "Remove this reply next";
  const share = page => page.getByRole("button", { name: "Share", exact: true });
  const pin = page => pins(page).and(page.getByRole("button", { name: "Trystero host: " + title, exact: true }));
  const row = (page, text) => card(page).getByRole("article").filter({ has: page.getByText(text, { exact: true }) });
  const remove = (page, text) => (text ? row(page, text) : card(page))
    .getByRole("button", { name: "Delete reply", exact: true });
  const cameras = await Promise.all(peers.map(page => page.evaluate(() => workspace.state.camera)));
  await Promise.all(peers.map(page => page.evaluate(() => workspace.navigate(0, { x: -160, y: 160, zoom: 1 }))));
  await host.getByRole("textbox", { name: "Add a comment" }).fill(title);
  await host.getByRole("button", { name: "Post comment" }).click();
  for (const page of peers) {
    await expect(comments(page).filter({ hasText: title })).toHaveCount(1);
    await share(page).click();
    await pin(page).click();
  }
  for (const text of [first, second]) {
    await cardReply(host).fill(text);
    await card(host).getByRole("button", { name: "Post reply" }).click();
    await expect(row(guest, text)).toBeVisible();
  }
  await share(guest).click();
  const listedReplies = comments(guest).filter({ hasText: title });
  await expect(listedReplies.getByRole("article")).toHaveCount(2);
  await expect(listedReplies.getByRole("button", { name: "Delete reply" })).toHaveCount(0);
  await share(guest).click();
  await pin(guest).click();
  assert.equal(await remove(guest).count(), 2, "Pin card is missing Delete reply");
  for (const [index, page] of peers.entries()) await cardReply(page).fill("Unsent reply " + index);
  const revisions = await Promise.all(peers.map(saveCopy));
  const workerDelete = (overrides = {}) => guest.evaluate(({ title, first, overrides }) => {
    const { room, worker } = workspace.tabs.get(workspace.active);
    const thread = room.comments.find(thread => thread.text === title);
    return workspace.ask(worker, { op: "roomDeleteReply", roomId: room.id, threadId: thread.id,
      replyId: thread.replies.find(reply => reply.text === first)?.id, pageId: workspace.state.page,
      pane: 0, visit: workspace.state.visit + Number(!!overrides.stale), ...overrides.target });
  }, { title, first, overrides });
  await assert.rejects(workerDelete({ stale: true }), /Page changed/);
  await assert.rejects(workerDelete({ target: { pane: 1 } }), /Page changed/);
  await assert.rejects(workerDelete({ target: { roomId: "missing" } }), /Room changed/);
  await assert.rejects(workerDelete({ target: { threadId: "missing" } }), /Thread changed/);
  await assert.rejects(workerDelete({ target: { replyId: "missing" } }), /Reply changed/);
  assert.deepEqual(await Promise.all(peers.map(page => page.evaluate(() => [
    workspace.state.revision, workspace.state.dirty,
  ]))), revisions.map(revision => [revision, false]));

  await remove(host, second).focus();
  await remove(guest, first).hover();
  if (process.env.ROOM_DELETE_REPLY_CAPTURE)
    await guest.screenshot({ path: process.env.ROOM_DELETE_REPLY_CAPTURE });
  await remove(guest, first).click();
  for (const page of peers) {
    await expect(row(page, first)).toHaveCount(0);
    await expect(row(page, second)).toBeVisible();
    await expect(remove(page, second)).toBeFocused();
    await expect(page.getByRole("alertdialog")).toHaveCount(0);
  }
  await Promise.all(peers.map((page, i) => dirty(page, revisions[i])));
  await remove(guest, second).press("Enter");
  for (const [index, page] of peers.entries()) {
    await expect(remove(page)).toHaveCount(0);
    await expect(cardReply(page)).toBeFocused();
    await expect(cardReply(page)).toHaveValue("Unsent reply " + index);
    await expect(page.getByRole("alertdialog")).toHaveCount(0);
    const stored = (await savedComments(page)).find(thread => thread.text === title);
    assert.ok(stored && !stored.deleted && !stored.resolved);
    assert.deepEqual(new Map(stored.replies.map(reply => [reply.text, reply.deleted])),
      new Map([[first, true], [second, true]]));
    await share(page).click();
    const listed = comments(page).filter({ hasText: title });
    await expect(listed).toHaveCount(1);
    await expect(listed.getByRole("article")).toHaveCount(0);
    await expect(listed.getByRole("button", { name: "Delete reply" })).toHaveCount(0);
    await page.evaluate(camera => workspace.navigate(0, camera), cameras[index]);
  }
  await host.evaluate(title => {
    const { room, worker } = workspace.tabs.get(workspace.active);
    const thread = room.comments.find(thread => thread.text === title);
    return workspace.ask(worker, { op: "roomDeleteComment", roomId: room.id, threadId: thread.id,
      pageId: workspace.state.page, pane: 0, visit: workspace.state.visit });
  }, title);
  for (const page of peers) await expect(comments(page).filter({ hasText: title })).toHaveCount(0);
  console.log("PASS WebRTC pin Delete reply by a non-author, pointer and keyboard, focus, drafts, refusals, and both FIG tombstones");
}

async function checkPinCardMenu(host, guest) {
  const peers = [host, guest], title = "Review the **card** actions", draft = "Unsent card reply";
  const share = page => page.getByRole("button", { name: "Share", exact: true });
  const show = page => page.getByRole("checkbox", { name: "Show resolved comments" });
  const pin = page => pins(page).and(page.getByRole("button", { name: "Trystero host: " + title, exact: true }));
  const more = page => card(page).getByRole("button", { name: "More actions", exact: true });
  const menu = page => page.locator(".comment-menu:popover-open");
  const item = (page, name) => menu(page).getByRole("menuitem", { name, exact: true });
  const confirm = page => page.getByRole("alertdialog", { name: "Delete comment?" });
  const revision = page => page.evaluate(() => workspace.state.revision);
  const cameras = await Promise.all(peers.map(page => page.evaluate(() => workspace.state.camera)));
  await Promise.all(peers.map(page => page.evaluate(() => workspace.navigate(0, { x: -160, y: 160, zoom: 1 }))));
  await host.getByRole("textbox", { name: "Add a comment" }).fill(title);
  await host.getByRole("button", { name: "Post comment" }).click();
  for (const page of peers) {
    await expect(comments(page).filter({ hasText: title })).toHaveCount(1);
    await show(page).check();
    await share(page).click();
    await pin(page).click();
    await expect(cardReply(page)).toBeFocused();
  }
  await cardReply(host).fill(draft);
  assert.equal(await more(host).count(), 1, "Pin card is missing More actions");
  await expect(more(host)).toHaveAttribute("title", "More actions");
  const actions = card(host).locator("header").getByRole("button");
  await expect(actions).toHaveCount(3);
  for (const [index, name] of ["More actions", "Resolve", "Close"].entries())
    await expect(actions.nth(index)).toHaveAccessibleName(name);
  const before = await revision(host);
  await more(host).click();
  await expect(more(host)).toHaveAttribute("aria-expanded", "true");
  await expect(menu(host).getByRole("menuitem")).toHaveText(["Resolve", "Copy text", "Delete"]);
  await expect(menu(host).getByRole("separator")).toHaveCount(1);
  await expect(item(host, "Resolve")).toBeFocused();
  if (process.env.ROOM_CARD_MENU_CAPTURE) await host.screenshot({ path: process.env.ROOM_CARD_MENU_CAPTURE });
  await host.keyboard.press("Escape");
  await expect(menu(host)).toHaveCount(0);
  await expect(more(host)).toHaveAttribute("aria-expanded", "false");
  await expect(more(host)).toBeFocused();
  await expect(cardReply(host)).toHaveValue(draft);

  await more(host).click();
  await more(host).click();
  await expect(menu(host)).toHaveCount(0);
  await expect(more(host)).toBeFocused();

  const viewport = host.viewportSize();
  const shortHeight = 320;
  await host.setViewportSize({ width: viewport.width, height: shortHeight });
  const placement = await card(host).evaluateHandle(element => {
    const style = document.createElement("style");
    style.textContent = ".thread-card:popover-open { top: calc(100dvh - 100px) !important }";
    element.getRootNode().append(style);
    return style;
  });
  const trigger = await more(host).boundingBox();
  const x = trigger.x + trigger.width / 2, y = trigger.y + trigger.height / 2;
  await host.mouse.click(x, y);
  await expect(menu(host)).toHaveCount(1);
  const dropdown = await menu(host).boundingBox();
  assert.ok(trigger.y + trigger.height + dropdown.height + 8 > shortHeight, "The menu must not fit below the trigger");
  assert.ok(dropdown.y >= 4 && dropdown.y + dropdown.height <= trigger.y - 4,
    "The menu must fit above the trigger without overlapping it");
  await host.mouse.click(x, y);
  await expect(menu(host)).toHaveCount(0);
  await expect(more(host)).toBeFocused();
  for (const page of peers) await expect(pin(page)).not.toHaveAttribute("data-resolved", "");
  assert.equal(await revision(host), before, "Clicking More actions again must not resolve the thread");
  await expect(cardReply(host)).toHaveValue(draft);
  await placement.evaluate(style => style.remove());
  await placement.dispose();
  await host.setViewportSize(viewport);

  await host.context().grantPermissions(["clipboard-read", "clipboard-write"], { origin: new URL(host.url()).origin });
  await host.evaluate(() => navigator.clipboard.writeText("Not the comment"));
  await more(host).press("Enter");
  await host.keyboard.press("ArrowDown");
  await expect(item(host, "Copy text")).toBeFocused();
  await host.keyboard.press("Enter");
  await expect(menu(host)).toHaveCount(0);
  await expect(more(host)).toBeFocused();
  await expect.poll(() => host.evaluate(() => navigator.clipboard.readText())).toBe(title);
  assert.equal(await revision(host), before, "Opening, dismissing and copying must not edit the document");
  await expect(cardReply(host)).toHaveValue(draft);

  await more(host).press("Space");
  const pressed = await item(host, "Resolve").elementHandle();
  await item(host, "Resolve").hover();
  await host.mouse.down();
  await card(guest).getByRole("button", { name: "Resolve", exact: true }).click();
  await expect(item(host, "Reopen")).toBeFocused();
  assert.equal(await pressed.evaluate(button => button.isConnected), false);
  await pressed.dispose();
  await host.mouse.up();
  await expect(menu(host).getByRole("menuitem")).toHaveText(["Reopen", "Copy text", "Delete"]);
  await item(host, "Reopen").click();
  await expect(pin(guest)).not.toHaveAttribute("data-resolved", "");
  await more(host).click();
  await item(host, "Resolve").click();
  await expect(pin(host)).toHaveAttribute("data-resolved", "");
  await expect(pin(guest)).toHaveAttribute("data-resolved", "");

  await more(host).click();
  await host.evaluate(() => workspace.command("nextPage"));
  await expect(menu(host)).toHaveCount(0);
  await expect(card(host)).toHaveCount(0);
  await host.evaluate(() => workspace.command("previousPage"));
  await pin(host).click();
  await expect(cardReply(host)).toHaveValue(draft);

  const beforeCancel = await Promise.all(peers.map(revision));
  await more(host).click();
  await host.keyboard.press("End");
  await expect(item(host, "Delete")).toBeFocused();
  await host.keyboard.press("Enter");
  const cancel = confirm(host).getByRole("button", { name: "Cancel", exact: true });
  await expect(cancel).toBeFocused();
  await cancel.click();
  await expect(confirm(host)).toHaveCount(0);
  await expect(more(host)).toBeFocused();
  await expect(cardReply(host)).toHaveValue(draft);
  assert.deepEqual(await Promise.all(peers.map(revision)), beforeCancel, "Cancel must not edit either document");

  await more(host).click();
  await more(guest).click();
  await item(guest, "Delete").click();
  await confirm(guest).getByRole("button", { name: "Delete", exact: true }).press("Space");
  for (const [index, page] of peers.entries()) {
    await expect(menu(page)).toHaveCount(0);
    await expect(card(page)).toHaveCount(0);
    await expect(pin(page)).toHaveCount(0);
    await expect(page.locator("canvas[tabindex]:visible")).toBeFocused();
    const saved = await savedComments(page);
    assert.equal(saved.find(thread => thread.text === title)?.deleted, true, "Saved FIG must retain the thread tombstone");
    await page.evaluate(camera => workspace.navigate(0, camera), cameras[index]);
    await share(page).click();
    await show(page).uncheck();
  }
  console.log("PASS WebRTC pin-card More actions: pointer and keyboard, focus and draft, clipboard, peer updates, Delete and both FIG tombstones");
}

async function checkPinCopyText(origin) {
  const context = await browser.newContext({ viewport: { width: 1100, height: 700 } });
  await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin });
  await context.route("**/*", route => routeWorkspace(route, origin));
  await context.routeWebSocket(/.*/, blockWebSocket);
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  try {
    await page.goto(origin);
    await page.waitForFunction(() => window.workspace?.language);
    const graph = new SceneGraph();
    const at = "2026-01-04T00:00:00Z";
    const text = "  **Ship it**\r\n[Proof](/details)  ";
    const draft = "Unsent reply";
    const thread = {
      id: "copy", text, createdAt: at, updatedAt: at, author: "Ada", pageId: graph.getPages()[0].id,
      x: 0, y: 0, resolved: false, replies: [{ id: "reply", author: "Lou", text: "Posted reply", createdAt: at }],
    };
    graph.createNode("FRAME", thread.pageId, { name: "Copy text witness", x: -100, y: -100, width: 320, height: 200 });
    writeComments(graph, [thread, { ...thread, id: "empty", author: "Lou", x: -120, text: "", replies: [] }]);
    const bytes = new Uint8Array((await figFormat.writeDocument(graph)).data);
    await page.evaluate(data => workspace.open(new File([data], "Copy text.fig")), bytes);
    const share = page.getByRole("button", { name: "Share", exact: true });
    const show = page.getByRole("checkbox", { name: "Show resolved comments" });
    await share.click();
    await show.check();
    await share.click();
    await page.evaluate(() => workspace.navigate(0, { x: 0, y: 0, zoom: 1 }));
    const pin = pins(page).and(page.getByRole("button", { name: "Ada: **Ship it** [Proof](/details)", exact: true }));
    const menu = page.locator(".comment-menu:popover-open");
    const item = name => menu.getByRole("menuitem", { name, exact: true });
    const openMenu = () => pin.click({ button: "right" });
    const snapshot = () => page.evaluate(() => {
      const { revision, dirty, undo, redo } = workspace.state;
      return { revision, dirty, undo, redo, comments: workspace.tabs.get(workspace.active).room.comments };
    });
    const readClipboard = () => page.evaluate(() =>
      Object.getOwnPropertyDescriptor(Navigator.prototype, "clipboard").get.call(navigator).readText());
    const setClipboard = value => page.evaluate(text =>
      Object.getOwnPropertyDescriptor(Navigator.prototype, "clipboard").get.call(navigator).writeText(text), value);
    const copy = async (activate, before, expected, capture = false) => {
      await setClipboard("Not the comment");
      await openMenu();
      assert.equal(await item("Copy text").count(), 1, "Pin menu is missing Copy text");
      await expect(cardReply(page)).toHaveValue(draft);
      if (capture && process.env.ROOM_COPY_TEXT_MENU) await page.screenshot({ path: process.env.ROOM_COPY_TEXT_MENU });
      if (activate === "click") await item("Copy text").click();
      else {
        await page.keyboard.press("Home");
        await page.keyboard.press("ArrowDown");
        await expect(item("Copy text")).toBeFocused();
        await page.keyboard.press(activate);
      }
      await expect(menu).toHaveCount(0);
      await expect(pin).toBeFocused();
      await expect(cardReply(page)).toHaveValue(draft);
      await expect(card(page)).toContainText("Posted reply");
      await expect.poll(readClipboard, { message: "Copy text must write only the original comment body" }).toBe(expected);
      assert.deepEqual(await snapshot(), before);
    };

    await saveCopy(page);
    await pin.click();
    await cardReply(page).fill(draft);
    const before = await snapshot();
    assert.equal(before.dirty, false);
    assert.equal(before.comments.find(comment => comment.id === "copy").text, text);
    await copy("click", before, text, true);

    await openMenu();
    await item("Resolve").click();
    await expect(pin).toHaveAttribute("data-resolved", "");
    await expect(cardReply(page)).toHaveValue(draft);
    await saveCopy(page);
    await expect(cardReply(page)).toHaveValue(draft);
    const resolved = await snapshot();
    assert.equal(resolved.dirty, false);
    assert.equal(resolved.comments.find(comment => comment.id === "copy").resolved, true);
    await copy("Enter", resolved, text);
    await copy("Space", resolved, text);

    for (const mode of ["unavailable", "rejected", "failed"]) {
      await page.evaluate(mode => {
        Object.defineProperty(navigator, "clipboard", { configurable: true, value: mode === "unavailable" ?
          undefined : { writeText: () => Promise.reject(new DOMException("Clipboard denied", "NotAllowedError")) } });
        const exec = Document.prototype.execCommand;
        window.legacyCopy = null;
        document.execCommand = function (command) {
          const input = document.activeElement;
          const result = mode !== "failed" && exec.call(this, command);
          window.legacyCopy = { input, command, result, readonly: input.readOnly,
            selected: input.value?.slice(input.selectionStart, input.selectionEnd) };
          return result;
        };
      }, mode);
      await copy("click", resolved, mode === "failed" ? "Not the comment" : text);
      assert.deepEqual(await page.evaluate(() => {
        const { input, ...copy } = window.legacyCopy;
        return { ...copy, removed: !input.isConnected };
      }), { command: "copy", result: mode !== "failed", readonly: true, selected: text.replace("\r\n", "\n"), removed: true });
    }
    await page.evaluate(() => {
      delete navigator.clipboard;
      delete document.execCommand;
    });
    await setClipboard("Not the comment");
    const empty = pins(page).and(page.getByRole("button", { name: "Lou:", exact: true }));
    await empty.click({ button: "right" });
    await item("Copy text").click();
    await expect.poll(readClipboard).toBe("");
    await expect(empty).toBeFocused();
    await expect(cardReply(page)).toHaveValue(draft);
    assert.deepEqual(await snapshot(), resolved);
    assert.deepEqual(errors, []);
    console.log("PASS pin menu Copy text: pointer, Enter/Space, exact clipboard, resolved pin, clean document, and fallback");
  } finally {
    await context.close();
  }
}

async function checkTrystero(origin) {
  const timeout = 20000;
  const relayUrl = origin.replace(/^http:/, "ws:") + "/mqtt";
  // The isolated Chromium contexts cannot resolve one another's mDNS host candidates.
  const peerBrowser = await chromium.launch({ args: ["--disable-features=WebRtcHideLocalIpsWithMdns"] });
  const contexts = [];
  const errors = [];
  const pages = [];
  try {
    for (const name of ["Trystero host", "Trystero guest"]) {
      const context = await peerBrowser.newContext({ viewport: { width: 1100, height: 700 }, serviceWorkers: "block" });
      contexts.push(context);
      await context.route("**/*", route => {
        if (new URL(route.request().url()).origin === origin) return route.continue();
        networkRequests++;
        return route.abort();
      });
      await context.routeWebSocket(url => url.href !== relayUrl, socket => { networkRequests++; socket.close(); });
      await context.addInitScript(({ relayUrl, dropUpdate }) => {
        window.roomTransportOptions = { relayUrls: [relayUrl], rtcConfig: { iceServers: [] } };
        const links = window.roomLinks = new Map();
        window.RTCPeerConnection = class extends RTCPeerConnection {
          constructor(config) {
            super(config);
            if (this.getConfiguration().iceServers.length) throw Error("the room must not use STUN or TURN");
            this.addEventListener("datachannel", event => links.set(this, event.channel));
          }
          createDataChannel(...args) {
            const channel = super.createDataChannel(...args);
            links.set(this, channel);
            return channel;
          }
        };
        window.connectedRoomLink = () => [...links].find(([pc, channel]) =>
          pc.connectionState === "connected" && channel.readyState === "open");
        if (dropUpdate) {
          const send = RTCDataChannel.prototype.send;
          const decoder = new TextDecoder();
          RTCDataChannel.prototype.send = function (data) {
            // Trystero 0.26.0 wraps each action in a versioned room-token envelope.
            const action = data instanceof Uint8Array && data[0] === 1 ?
              data.subarray(3 + new DataView(data.buffer, data.byteOffset, data.byteLength).getUint16(1)) : null;
            if (action?.[0] === 2 && (action[1] & 0x0f) === 0 &&
                decoder.decode(action.subarray(2, 13)) === "yjs-update\0") {
              window.droppedTrysteroUpdates = (window.droppedTrysteroUpdates ?? 0) + 1;
              return;
            }
            return send.call(this, data);
          };
        }
      }, { relayUrl, dropUpdate: negativeControl && name === "Trystero guest" });
      const page = await context.newPage();
      page.on("pageerror", error => errors.push(error.message));
      page.setDefaultTimeout(timeout);
      await page.goto(origin);
      await page.waitForFunction(() => window.workspace?.language);
      if (name === "Trystero host") {
        const graph = new SceneGraph();
        graph.createNode("FRAME", graph.getPages()[0].id, { name: "Slide", x: 500, width: 200, height: 100 });
        graph.addPage("Second");
        const bytes = new Uint8Array((await figFormat.writeDocument(graph)).data);
        await page.evaluate(data => workspace.open(new File([data], "Two pages.fig")), bytes);
      } else await page.evaluate(() => workspace.open());
      pages.push(page);
    }
    const [host, guest] = pages;
    const panel = page => page.getByRole("dialog", { name: "Share room" });
    const button = (parent, name) => parent.getByRole("button", { name, exact: true });
    const create = (page, name, y) => page.evaluate(([name, y]) =>
      workspace.apply({ kind: "create", name, x: 20, y, width: 80, height: 60 }), [name, y]);
    const hasLayer = (page, name) => page.evaluate(name => workspace.state.rows.some(row => row.name === name), name);
    const waitLayer = (page, name) => page.waitForFunction(
      name => workspace.state.rows.some(row => row.name === name), name, { timeout });
    await create(host, "Cross-context room witness", 30);
    const id = await host.evaluate(() => workspace.state.rows.find(row => row.name === "Cross-context room witness").id);
    const waitX = (page, x, ms = timeout) => page.waitForFunction(
      ([id, x]) => workspace.state.rows.find(row => row.id === id)?.x === x, [id, x], { timeout: ms });
    const move = (page, x) => page.evaluate(([id, x]) => workspace.apply({ kind: "move", id, x, y: 30 }), [id, x]);
    await button(host, "Share").click();
    const link = await panel(host).getByRole("textbox", { name: "Room link" }).inputValue();
    await expect.poll(() => relay.stats.connects, { timeout: 5000,
      message: "Cross-context Share must connect to the configured MQTT relay" }).toBe(1);
    await namePeer(host, "Trystero host");
    await button(guest, "Join").click();
    const join = guest.getByRole("dialog", { name: "Join room" });
    await join.getByRole("textbox", { name: "Room link or ID" }).fill(link);
    await button(join, "Join room").click();
    await waitX(guest, 20);
    await namePeer(guest, "Trystero guest");
    const waitPeers = async () => {
      await Promise.all([
        panel(host).getByRole("list", { name: "Peers" }).getByText("Trystero guest", { exact: true }).waitFor(),
        panel(guest).getByRole("list", { name: "Peers" }).getByText("Trystero host", { exact: true }).waitFor(),
        ...pages.map(page => page.waitForFunction(() => !!window.connectedRoomLink(), null, { timeout })),
      ]);
    };
    await waitPeers();
    assert.equal(relay.stats.connects, 2);
    assert.ok(relay.stats.deliveries > 0, "the MQTT relay did not deliver cross-context signaling");
    const moveLayer = async x => {
      await host.waitForFunction(() => !workspace.busy);
      await move(host, x);
      await Promise.all(pages.map(page => waitX(page, x)));
    };
    await moveLayer(40);
    await Promise.all(pages.map(page => page.evaluate(() => workspace.navigate(0, { x: 80, y: 60, zoom: 1 }))));
    if (!negativeControl) await checkRoomCursor(host, guest, id, moveLayer);
    await checkComments(host, guest, moveLayer);
    if (!negativeControl) await checkFollowDuringReply(host, guest);
    await checkResolution(host, guest);
    await checkReopen(host, guest);
    if (!negativeControl) {
      await checkPinThreads(host, guest);
      await checkPinDelete(host, guest);
      await checkPinDeleteReply(host, guest);
      await checkPinResolutionMenu(host, guest);
      await checkPinCardMenu(host, guest);
    }
    await move(guest, 60);
    await waitX(guest, 60);
    if (negativeControl) {
      await guest.waitForFunction(() => window.droppedTrysteroUpdates > 0, null, { timeout });
      await assert.rejects(waitX(host, 60, 1000), { name: "TimeoutError" });
      await waitX(host, 40);
      assert.deepEqual(errors, []);
      assert.deepEqual(relay.errors, []);
      console.error("FAIL Trystero room divergence: guest X=60, host missed dropped WebRTC Yjs update");
      process.exitCode = 1;
    } else {
      await waitX(host, 60);
      relay.paused = true;
      await Promise.all(pages.map(page => page.evaluate(() => {
        window.interruptedRoomPeer = window.connectedRoomLink()[0];
      })));
      await host.evaluate(() => window.roomLinks.get(window.interruptedRoomPeer).close());
      await Promise.all(pages.flatMap(page => [
        page.waitForFunction(() => window.interruptedRoomPeer.connectionState === "closed" &&
          !window.connectedRoomLink(), null, { timeout }),
        panel(page).getByText("0 peers", { exact: true }).waitFor(),
      ]));
      await create(host, "Host offline layer", 110);
      await create(guest, "Guest offline layer", 190);
      await Promise.all([waitLayer(host, "Host offline layer"), waitLayer(guest, "Guest offline layer")]);
      assert.equal(await hasLayer(host, "Guest offline layer"), false);
      assert.equal(await hasLayer(guest, "Host offline layer"), false);
      const deliveries = relay.stats.deliveries;
      relay.paused = false;
      await waitPeers();
      await Promise.all([waitLayer(guest, "Host offline layer"), waitLayer(host, "Guest offline layer")]);
      for (const page of pages) assert.ok(await page.evaluate(() =>
        window.connectedRoomLink()[0] !== window.interruptedRoomPeer), "expected a new WebRTC connection");
      assert.equal(relay.stats.connects, 2, "the MQTT sockets should survive the WebRTC interruption");
      assert.ok(relay.stats.deliveries > deliveries, "expected fresh MQTT signaling for reconnect");
      assert.deepEqual(errors, []);
      assert.deepEqual(relay.errors, []);
      await host.screenshot({ path: process.env.ROOM_TRYSTERO_SCREENSHOT || "/tmp/0402-step6-rooms.png" });
      await expect(pins(guest)).toHaveCount(3);
      await button(panel(guest), "Leave").click();
      await expect(pins(guest)).toHaveCount(0);
      await expect(pins(host)).toHaveCount(3);
      // A fresh room seeded from the detached copy has no incoming edit to trigger a paint.
      await button(guest, "Share").click();
      await expect(comments(guest)).toHaveCount(3);
      await expect(pins(guest)).toHaveCount(3);
      await checkCoincidentPins(guest);
      await checkClusterDuringEdit(guest);
      await checkRoomDrags(host, guest);
      console.log("PASS cross-context Trystero discovery, bidirectional edits and offline convergence after WebRTC reconnect");
    }
    console.log(JSON.stringify({ mqtt: relay.stats, networkRequests, negativeControl }));
  } catch (error) {
    const links = await Promise.allSettled(pages.map(page => page.evaluate(() =>
      [...(window.roomLinks ?? [])].reduce((states, [pc, channel]) => {
        const state = `${pc.connectionState}/${pc.iceConnectionState}/${channel.readyState}`;
        states[state] = (states[state] ?? 0) + 1;
        return states;
      }, {}))));
    console.error(JSON.stringify({ mqtt: relay.stats, relayErrors: relay.errors, errors, links, networkRequests }));
    throw error;
  } finally {
    await Promise.all(contexts.map(context => context.close()));
    await peerBrowser.close();
  }
}

async function checkWebKitRoom() {
  const timeout = 20000;
  const stun = await startStunServer();
  const server = createServer(serveWorkspace);
  const relay = attachMqttRelay(server);
  const contexts = [], pages = [], errors = [];
  const panel = page => page.getByRole("dialog", { name: "Share room" });
  const button = (parent, name) => parent.getByRole("button", { name, exact: true });
  const create = (page, name, y) => page.evaluate(([name, y]) =>
    workspace.apply({ kind: "create", name, x: 20, y, width: 80, height: 60 }), [name, y]);
  try {
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const origin = "http://127.0.0.1:" + server.address().port;
    const relayUrl = origin.replace(/^http:/, "ws:") + "/mqtt";
    for (const role of ["host", "guest"]) {
      const context = await webkit.launchPersistentContext(resolve("webkit-" + role), {
        headless: true, locale: "en", viewport: { width: 1100, height: 700 }, serviceWorkers: "block",
      });
      contexts.push(context);
      await context.route("**/*", route => routeWorkspace(route, origin));
      await context.routeWebSocket(url => url.href !== relayUrl, blockWebSocket);
      await context.addInitScript(({ relayUrl, stunUrl }) => {
        window.roomTransportOptions = { relayUrls: [relayUrl], rtcConfig: { iceServers: [{ urls: stunUrl }] } };
        const links = window.roomLinks = new Map();
        window.RTCPeerConnection = class extends RTCPeerConnection {
          constructor(config) {
            super(config);
            const urls = this.getConfiguration().iceServers.flatMap(server => server.urls);
            if (urls.length !== 1 || urls[0] !== stunUrl) throw Error("expected only the loopback STUN server");
            this.addEventListener("icecandidate", ({ candidate }) => {
              if (candidate?.type === "srflx") window.sawRoomCandidate = true;
            });
            this.addEventListener("datachannel", ({ channel }) => links.set(this, channel));
          }
          createDataChannel(...args) {
            const channel = super.createDataChannel(...args);
            links.set(this, channel);
            return channel;
          }
        };
        window.connectedRoomLink = () => [...links].find(([pc, channel]) =>
          pc.connectionState === "connected" && channel.readyState === "open");
      }, { relayUrl, stunUrl: stun.url });
      const page = context.pages()[0];
      pages.push(page);
      page.on("pageerror", error => errors.push(error.message));
      page.setDefaultTimeout(timeout);
      await page.goto(origin);
      await page.waitForFunction(() => window.workspace?.language);
      await page.evaluate(() => workspace.open());
    }

    const [host, guest] = pages;
    const name = "WebKit room witness";
    await create(host, name, 30);
    const id = await host.evaluate(name => workspace.state.rows.find(row => row.name === name).id, name);
    const waitX = (page, x, ms = timeout) => page.waitForFunction(
      ([id, x]) => workspace.state.rows.find(row => row.id === id)?.x === x, [id, x], { timeout: ms });
    const move = (page, x) => page.evaluate(([id, x]) => workspace.apply({ kind: "move", id, x, y: 30 }), [id, x]);
    await button(host, "Share").click();
    const link = await panel(host).getByRole("textbox", { name: "Room link" }).inputValue();
    await namePeer(host, "WebKit host");
    await button(guest, "Join").click();
    const join = guest.getByRole("dialog", { name: "Join room" });
    await join.getByRole("textbox", { name: "Room link or ID" }).fill(link);
    await button(join, "Join room").click();
    await waitX(guest, 20);
    await namePeer(guest, "WebKit guest");
    const waitPeers = () => Promise.all([
      panel(host).getByRole("list", { name: "Peers" }).getByText("WebKit guest", { exact: true }).waitFor(),
      panel(guest).getByRole("list", { name: "Peers" }).getByText("WebKit host", { exact: true }).waitFor(),
      ...pages.map(page => page.waitForFunction(() => !!window.connectedRoomLink() && window.sawRoomCandidate)),
    ]);
    await waitPeers();
    assert.equal(relay.stats.connects, 2);
    assert.ok(relay.stats.deliveries > 0, "expected cross-profile MQTT discovery");
    assert.ok(stun.stats.responses >= 2, "expected loopback STUN replies to both peers");
    await move(host, 40);
    await waitX(guest, 40);
    if (negativeControl) await guest.evaluate(() => {
      const send = RTCDataChannel.prototype.send;
      const decoder = new TextDecoder();
      RTCDataChannel.prototype.send = function (data) {
        // Trystero 0.26.0 wraps each action in a versioned room-token envelope.
        const action = data instanceof Uint8Array && data[0] === 1 ?
          data.subarray(3 + new DataView(data.buffer, data.byteOffset, data.byteLength).getUint16(1)) : null;
        if (action?.[0] === 2 && (action[1] & 0x0f) === 0 &&
            decoder.decode(action.subarray(2, 13)) === "yjs-update\0") {
          window.droppedWebKitUpdates = (window.droppedWebKitUpdates ?? 0) + 1;
          return;
        }
        return send.call(this, data);
      };
    });
    await move(guest, 60);
    await waitX(guest, 60);
    if (negativeControl) {
      await guest.waitForFunction(() => window.droppedWebKitUpdates > 0);
      await assert.rejects(waitX(host, 60, 1000), { name: "TimeoutError" });
      await waitX(host, 40);
      console.error("FAIL WebKit room divergence: guest X=60, host X=40 after dropped WebRTC Yjs update");
      process.exitCode = 1;
    } else {
      await waitX(host, 60);
      await button(host, "Share").click();
      const center = await canvasCenter(host);
      await host.mouse.move(center.x, center.y);
      await expect(cursors(guest)).toHaveText("WebKit host");
      await host.evaluate(id => workspace.apply({ kind: "select", ids: [id] }), id);
      const border = guest.locator(".room-selections path");
      await expect(border).toHaveCount(1);
      relay.paused = true;
      await Promise.all(pages.map(page => page.evaluate(() => {
        window.interruptedRoomPeer = window.connectedRoomLink()[0];
      })));
      await host.evaluate(() => window.roomLinks.get(window.interruptedRoomPeer).close());
      await expect(cursors(guest)).toHaveCount(0);
      await expect(border).toHaveCount(0);
      await button(host, "Share").click();
      await Promise.all(pages.flatMap(page => [
        page.waitForFunction(() => window.interruptedRoomPeer.connectionState === "closed" &&
          !window.connectedRoomLink()),
        panel(page).getByText("0 peers", { exact: true }).waitFor(),
      ]));
      const offline = ["Host offline layer", "Guest offline layer"];
      const hasLayer = (page, name) => page.evaluate(name => workspace.state.rows.some(row => row.name === name), name);
      const waitLayer = (page, name) => page.waitForFunction(
        name => workspace.state.rows.some(row => row.name === name), name);
      for (const [index, page] of pages.entries()) {
        await create(page, offline[index], 110 + 80 * index);
        await waitLayer(page, offline[index]);
      }
      assert.equal(await hasLayer(host, offline[1]), false);
      assert.equal(await hasLayer(guest, offline[0]), false);
      const deliveries = relay.stats.deliveries, responses = stun.stats.responses;
      relay.paused = false;
      await waitPeers();
      await Promise.all([waitLayer(host, offline[1]), waitLayer(guest, offline[0])]);
      for (const page of pages) {
        await page.waitForFunction(() => window.connectedRoomLink()?.[0] !== window.interruptedRoomPeer &&
          !!window.connectedRoomLink());
        const { graph } = await figFormat.readDocument({ name: "Room.fig", data: await savedBytes(page) });
        const layers = graph.getChildren(graph.getPages()[0].id).map(({ name, x, y }) => [name, x, y]).sort();
        assert.deepEqual(layers, [[offline[1], 20, 190], [offline[0], 20, 110], [name, 60, 30]]);
      }
      assert.equal(relay.stats.connects, 2, "the MQTT sockets should survive the WebRTC interruption");
      assert.ok(relay.stats.deliveries > deliveries, "expected fresh MQTT signaling for reconnect");
      assert.ok(stun.stats.responses > responses, "expected fresh STUN replies for reconnect");
      if (process.env.ROOM_WEBKIT_CAPTURE) {
        await host.evaluate(() => workspace.navigate(0, { x: 72, y: 125, zoom: 1.5 }));
        await host.waitForFunction(() => !workspace.busy && workspace.state.camera?.zoom === 1.5);
        await host.screenshot({ path: process.env.ROOM_WEBKIT_CAPTURE });
      }
      await checkRoomDrags(host, guest);
    }
    assert.deepEqual(errors, []);
    assert.deepEqual(relay.errors, []);
    assert.deepEqual(stun.errors, []);
    assert.equal(networkRequests, 0);
    if (!negativeControl) console.log("PASS WebKit Share/Join, bidirectional edits, offline convergence and both saved FIGs");
    const webkitVersion = await host.evaluate(() => navigator.userAgent.match(/Version\/([\d.]+)/)?.[1]);
    console.log(JSON.stringify({ webkit: webkitVersion, mqtt: relay.stats, stun: stun.stats, networkRequests,
      negativeControl }));
  } catch (error) {
    const links = await Promise.allSettled(pages.map(page => page.evaluate(() => ({
      candidate: !!window.sawRoomCandidate,
      states: [...window.roomLinks].map(([pc, channel]) => [pc.connectionState, pc.iceConnectionState, channel.readyState]),
    }))));
    console.error(JSON.stringify({ mqtt: relay.stats, stun: stun.stats, links, errors,
      relayErrors: relay.errors, stunErrors: stun.errors, networkRequests }));
    throw error;
  } finally {
    relay.close();
    await Promise.all([...contexts.map(context => context.close()), stun.close(),
      new Promise(resolve => server.close(resolve))]);
  }
}

function routeWorkspace(route, origin) {
  if (new URL(route.request().url()).origin === origin) return route.continue();
  networkRequests++;
  return route.abort();
}

function blockWebSocket(socket) {
  networkRequests++;
  socket.close();
}

try {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const origin = "http://127.0.0.1:" + server.address().port;
  const context = await browser.newContext({ viewport: { width: 1100, height: 700 } });
  await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin });
  const errors = [];
  await context.route("**/*", route => routeWorkspace(route, origin));
  await context.routeWebSocket(/.*/, blockWebSocket);
  if (!negativeControl) await checkPinCopyText(origin);
  const host = await context.newPage();
  const guest = await context.newPage();
  for (const page of [host, guest]) {
    page.on("pageerror", error => errors.push(error.message));
    page.setDefaultTimeout(7000);
    await page.goto(origin);
    await page.waitForFunction(() => window.workspace?.language);
    if (page === host && !negativeControl) await openTiedThreads(host);
    else await page.evaluate(() => workspace.open());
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
  if (!negativeControl) await checkTiedThreads(host, guest);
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
    await checkSavedNumbers(guest);
    console.log("PASS browser Share/Join, peer presence, bidirectional edits and detached local copy");
  }
  assert.deepEqual(errors, []);
  assert.equal(networkRequests, 0);
  await checkTrystero(origin);
  await checkWebKitRoom();
  assert.equal(networkRequests, 0);
  console.log(JSON.stringify({ browser: browser.version(), networkRequests, negativeControl }));
} finally {
  await browser.close();
  relay.close();
  server.close();
}
