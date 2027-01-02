import assert from "node:assert/strict";
import { once } from "node:events";
import { readFile, rename, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { join, resolve, sep } from "node:path";
import { chromium, expect } from "@playwright/test";
import { figFormat } from "@open-pencil/core/io";
import { SceneGraph } from "@open-pencil/scene-graph";
import { attachMqttRelay } from "./mqtt-relay.mjs";
import { startStunServer } from "./stun-server.mjs";

const witness = resolve(process.argv[2]);
const negativeControl = process.argv.includes("--negative-control");
const timeout = 25000;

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

async function waitForMarker(name, ms = 45000) {
  const path = join(witness, name);
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    try { return (await readFile(path, "utf8")).trim(); } catch {}
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  throw Error("Timed out waiting for marker: " + name);
}

async function writeMarker(name, value = "ok") {
  const tmp = join(witness, name + ".tmp");
  await writeFile(tmp, String(value));
  await rename(tmp, join(witness, name));
}

async function saveCopy(page) {
  await page.waitForFunction(() => !workspace.busy);
  await page.evaluate(() => workspace.command("saveCopy"));
  await page.waitForFunction(() => !workspace.busy && !workspace.state.dirty);
}

async function savedBytes(page) {
  await saveCopy(page);
  const encoded = await page.evaluate(async () => {
    const copy = await fetch(workspace.url);
    return (await copy.bytes()).toBase64();
  });
  return Buffer.from(encoded, "base64");
}

async function checkConversation(page, panel) {
  await page.setViewportSize({ width: 1100, height: 960 });
  const name = panel.getByRole("textbox", { name: "Guest name" });
  await name.fill("Browser Indigo");
  await name.press("Tab");
  await panel.getByRole("textbox", { name: "Add a comment" }).fill("Check spacing");
  await panel.getByRole("button", { name: "Post comment" }).click();
  const thread = panel.getByRole("list", { name: "Comments", exact: true }).getByRole("listitem");
  const action = name => thread.getByRole("button", { name, exact: true });
  const show = panel.getByRole("checkbox", { name: "Show resolved comments" });
  await expect(thread).toContainText("Updated spacing", { timeout });
  const [original] = await page.evaluate(() => workspace.tabs.get(workspace.active).room.comments);
  const card = page.locator('[data-slot="comment-thread"]:visible');
  const rows = card.getByRole("article");
  const draft = card.getByRole("textbox", { name: "Reply" });
  const remove = rows.getByRole("button", { name: "Delete reply", exact: true });

  // Each edit starts only after both writers acknowledged the previous revision.
  let revision;
  const snapshot = () => page.evaluate(() => {
    const { busy, state, tabs, active } = workspace;
    return { busy, dirty: state.dirty, revision: state.revision, comments: tabs.get(active).room.comments,
      undo: state.undo, redo: state.redo, selection: state.selection, cameras: state.paneCameras,
      page: state.page, visit: state.visit };
  });
  async function save(stage, capture) {
    revision = await page.evaluate(() => workspace.state.revision);
    await writeFile(join(witness, `browser-${stage}.fig`), await savedBytes(page));
    assert.equal(await page.evaluate(() => workspace.state.revision), revision, stage);
    if (capture) await page.screenshot({ path: join(witness, `browser-${stage}.png`) });
    await waitForMarker(`native-${stage}.txt`);
    await writeMarker(`browser-${stage}.txt`);
  }
  async function checkpoint(stage, resolved, live) {
    await expect.poll(snapshot, { message: stage, timeout }).toMatchObject({
      busy: false, dirty: true, revision: revision === undefined ? expect.any(Number) : revision + 1,
      comments: [{ id: original.id, resolved, replies: live ?? original.replies }],
    });
    if (live) {
      await expect(card).toHaveAccessibleName("Browser Indigo: Check spacing");
      await expect(draft).toHaveValue("Browser draft");
      await expect(draft).toBeFocused();
      await expect(rows).toHaveCount(live.length);
      await expect(remove).toHaveCount(live.length);
      for (const [index, reply] of live.entries()) {
        await expect(rows.nth(index)).toHaveAttribute("data-reply", reply.id);
        await expect(rows.nth(index)).toContainText(reply.text);
      }
    } else {
      if (resolved) {
        await expect(show).not.toBeChecked();
        await expect(thread).toHaveCount(0);
        await show.check();
      } else {
        await show.uncheck();
      }
      await expect(action(resolved ? "Reopen" : "Resolve")).toBeEnabled();
      for (const text of ["Browser Indigo", "Check spacing", "Native Amber", "Updated spacing"]) {
        await expect(thread).toContainText(text);
      }
    }
    await save(stage, stage === "native-resolved" || stage === "native-reopened" || live);
  }

  await checkpoint("seed", false);
  await checkpoint("native-resolved", true);
  await checkpoint("native-reopened", false);
  await action("Resolve").click();
  await checkpoint("browser-resolved", true);
  await action("Reopen").click();
  await checkpoint("browser-reopened", false);
  console.error("PASS browser Share synchronized Resolve and Reopen in both directions");

  await action("Browser Indigo: Check spacing").click();
  await draft.fill("Looks good");
  await card.getByRole("button", { name: "Post reply" }).click();
  await expect(rows).toHaveCount(2);
  const added = await page.evaluate(() => workspace.tabs.get(workspace.active).room.comments[0].replies[1]);
  assert.equal(added.author, "Browser Indigo");
  assert.equal(added.text, "Looks good");
  await writeMarker("conversation.json", JSON.stringify({
    thread: original.id, reply: original.replies[0].id, browserReply: added.id,
  }));
  await draft.fill("Browser draft");
  await checkpoint("both-replies", false, [...original.replies, added]);
  await checkpoint("native-deleted", false, original.replies);
  await remove.press("Enter");
  await checkpoint("browser-deleted", false, []);
  const share = page.getByRole("button", { name: "Share", exact: true });
  await share.click();
  await expect(action("Resolve")).toBeEnabled();
  await expect(thread.getByRole("article")).toHaveCount(0);
  console.error("PASS mixed room Delete reply in both directions with browser draft intact");

  const more = card.getByRole("button", { name: "More actions" });
  const dialog = page.getByRole("alertdialog", { name: "Delete comment?" });
  const cancel = dialog.getByRole("button", { name: "Cancel" });
  async function askDelete(pinSource) {
    if (pinSource) await pinSource.click({ button: "right" });
    else await more.click();
    await page.getByRole("menuitem", { name: "Delete", exact: true }).click();
    await expect(dialog).toHaveAccessibleDescription(
      "This removes the comment and all of its replies for everyone.");
    await expect(cancel).toBeFocused();
  }

  // Keep a live reply alongside the earlier tombstones, then reverse the authorship.
  await action("Browser Indigo: Check spacing").click();
  await draft.fill("Spacing approved");
  await card.getByRole("button", { name: "Post reply" }).click();
  for (const actor of ["native", "browser"]) {
    const first = actor === "native";
    const text = first ? original.text : "Check alignment";
    const author = first ? original.author : "Native Amber";
    const replies = first ? [{ text: "Spacing approved", author }] : [];
    await expect.poll(snapshot, { timeout }).toMatchObject({
      busy: false, dirty: true, revision: revision + 1, comments: [{ text, author, resolved: false, replies }],
    });
    const [target] = (await snapshot()).comments;
    assert.equal(target.id === original.id, first);
    await writeMarker(`${actor}-target.json`, JSON.stringify(target));
    if (!first) await action(author + ": " + text).click();
    await expect(card).toHaveAccessibleName(author + ": " + text);
    await expect(rows).toHaveCount(replies.length);
    if (first) await expect(rows).toContainText("Spacing approved");
    await draft.fill("Browser draft");
    await save(actor + "-before", false);
    const before = await snapshot();
    await askDelete();
    if (first) {
      await page.screenshot({ path: join(witness, "browser-confirm.png") });
      await cancel.click();
    } else {
      await page.keyboard.press("Escape");
    }
    await expect(dialog).toHaveCount(0);
    await expect(more).toBeFocused();
    await expect(draft).toHaveValue("Browser draft");
    assert.deepEqual(await snapshot(), before, "Dismissal changed the browser document");
    await save(actor + "-cancel", true);

    await askDelete();
    await writeMarker(`browser-${actor}-pending.txt`);
    await waitForMarker(`native-${actor}-pending.txt`);
    if (!first) await dialog.getByRole("button", { name: "Delete", exact: true }).press("Space");
    await expect.poll(snapshot, { message: actor + " thread deletion", timeout }).toEqual({
      ...before, dirty: true, revision: revision + 1, comments: [],
    });
    await expect(dialog).toHaveCount(0);
    await expect(card).toHaveCount(0);
    await expect(page.locator('[data-slot="comment-pin"]')).toHaveCount(0);
    await expect(page.locator("canvas[tabindex]:visible")).toBeFocused();
    await share.click();
    await expect(panel).toBeVisible();
    await expect(thread).toHaveCount(0);
    await save(actor + "-removed", true);
  }
  console.error("PASS mixed room Cancel, Escape and whole-thread Delete in both directions");

  await page.evaluate(() => workspace.navigate(0, { x: 80, y: 110, zoom: 2 }));
  // The accessible name collapses spaces. Copy must keep the original body.
  const pinBody = "Move  this pin → café";
  const pinTitle = "Browser Indigo: Move this pin → café";
  await panel.getByRole("textbox", { name: "Add a comment" }).fill(pinBody);
  await panel.getByRole("button", { name: "Post comment" }).click();
  await expect.poll(snapshot, { timeout }).toMatchObject({
    busy: false, dirty: true, revision: revision + 1,
    comments: [{ text: pinBody, author: "Browser Indigo", x: 80, y: 110, nodeName: "Browser host layer" }],
  });
  const pageDraft = panel.getByRole("textbox", { name: "Add a comment" });
  await pageDraft.fill("Browser page draft");
  await action("Reply").click();
  const inlineReply = panel.getByRole("textbox", { name: "Reply" });
  await expect(inlineReply).toHaveValue("");
  await inlineReply.fill("Browser pin draft");
  await share.click();
  await expect(panel).toBeHidden();
  const pin = page.locator('[data-slot="comment-pin"]');
  const canvasCenter = () => page.locator("canvas[tabindex]:visible").evaluate(canvas => {
    const box = canvas.getBoundingClientRect();
    return { x: box.x + canvas.clientWidth / 2, y: box.y + canvas.clientHeight / 2 };
  });
  const center = await canvasCenter();
  async function checkTip(dx, dy) {
    await expect.poll(() => pin.boundingBox()).toEqual({
      x: center.x + dx, y: center.y + dy - 32, width: 32, height: 32,
    });
    await expect(card).toHaveCount(0);
  }
  async function drag(dx, dy) {
    const box = await pin.boundingBox();
    const x = box.x + 8, y = box.y + box.height - 8;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx, y + dy, { steps: 4 });
    await expect(pin).toHaveAttribute("data-dragging", "");
  }
  await checkTip(0, 0);
  await save("pin-start", true);
  const clean = await snapshot();
  const [start] = clean.comments;
  await writeMarker("pin-target.json", JSON.stringify(start));
  await waitForMarker("native-preview.txt");
  await checkTip(0, 0);
  assert.deepEqual(await snapshot(), clean);
  await writeMarker("native-preview-seen.txt");

  await drag(120, 100);
  await checkTip(120, 100);
  assert.deepEqual(await snapshot(), clean);
  await writeMarker("browser-preview.txt");
  await waitForMarker("browser-preview-seen.txt");
  await pin.dispatchEvent("pointercancel", { pointerId: 1 });
  await page.mouse.up();
  await expect(pin).not.toHaveAttribute("data-dragging", "");
  await checkTip(0, 0);
  assert.deepEqual(await snapshot(), clean);
  await save("pin-cancel", false);

  async function moved(stage, x, y, nodeName) {
    await expect.poll(snapshot, { message: stage, timeout }).toEqual({
      ...clean, dirty: true, revision: revision + 1, comments: [{ ...start, x, y, nodeName }],
    });
    await expect(pin).not.toHaveAttribute("data-dragging", "");
    await checkTip((x - 80) * 2, (y - 110) * 2);
    await save(stage, true);
  }
  await moved("pin-canvas", 140, 160, null);
  const canvas = await snapshot();
  await drag(80, -120);
  await checkTip(200, -20);
  assert.deepEqual(await snapshot(), canvas);
  await waitForMarker("native-holding.txt");
  await page.mouse.up();
  await moved("pin-layer", 180, 100, "Native guest edit");
  console.error("PASS mixed room pin previews, pointer cancellation and both drops");

  const saved = await snapshot();
  const away = { x: 900, y: -500, zoom: 2 };
  await page.evaluate(camera => workspace.navigate(0, camera), away);
  await share.click();
  const open = action(pinTitle);
  await expect(open).toBeEnabled();
  await writeMarker("browser-away.txt");
  await waitForMarker("native-opened.txt");
  assert.deepEqual(await snapshot(), { ...saved, cameras: [away] }, "Native Share changed the browser view");
  await expect(card).toHaveCount(0);
  await expect(inlineReply).toHaveValue("Browser pin draft");
  await open.press("Enter");
  await expect(card).toHaveAccessibleName(pinTitle);
  await expect(draft).toBeFocused();
  await expect(draft).toHaveValue("Browser pin draft");
  await expect(pin).toHaveAttribute("aria-expanded", "true");
  await expect.poll(() => pin.boundingBox()).toEqual({ x: center.x, y: center.y - 32, width: 32, height: 32 });
  const centered = { ...saved, cameras: [{ x: 180, y: 100, zoom: 2 }] };
  await expect.poll(snapshot, { message: "Share must center the moved pin without editing" }).toEqual(centered);
  assert.equal(await page.evaluate(() => workspace.openPin.thread.id), start.id);
  assert.equal(await page.evaluate(() => workspace.panes[0].scale), 2);
  await writeMarker("browser-opened.txt");
  await save("share-moved", true);
  await page.keyboard.press("Escape");
  await expect(pin).toBeFocused();
  await share.click();
  await expect(inlineReply).toHaveValue("Browser pin draft");
  const search = panel.getByRole("searchbox", { name: "Search comments" });
  const empty = panel.getByText("No comments match.", { exact: true });
  async function checkSearch(name, expected) {
    await expect(search).toBeFocused();
    await expect(search).toHaveValue(name);
    await expect(inlineReply).toHaveValue("Browser pin draft");
    await expect(pin).toHaveAccessibleName(pinTitle);
    await checkTip(0, 0);
    assert.deepEqual(await snapshot(), expected, "Search changed the browser view or document");
  }
  async function checkEmpty(query, expected) {
    await expect(thread).toHaveCount(0);
    await expect(empty).toBeVisible();
    await checkSearch(query, expected);
  }
  async function checkMatch(expected) {
    await expect(empty).toHaveCount(0);
    await expect(thread).toHaveCount(1);
    await expect(open).toBeVisible();
    await expect(open).toBeEnabled();
    await expect(open).toHaveAttribute("data-thread", start.id);
    await expect(open).toContainText("#3 ·");
    await checkSearch("Native guest edit", expected);
  }
  await search.fill("Browser host layer");
  await checkEmpty("Browser host layer", centered);
  await writeMarker("browser-filtered.txt");
  await save("search-old", true);

  // Native Share now lists the pin while this guest still filters by the old layer.
  await waitForMarker("native-search-new.txt");
  await checkEmpty("Browser host layer", centered);
  await search.fill("Native guest edit");
  await checkMatch(centered);
  await save("search-new", true);
  console.error("PASS browser Share found the moved pin only by its new layer");

  const mine = panel.getByRole("checkbox", { name: "Only my threads" });
  await waitForMarker("native-mine-before.txt");
  await expect(mine).not.toBeChecked();
  await checkMatch(centered);
  await mine.press("Space");
  await expect(mine).toBeChecked();
  await search.focus();
  await checkMatch(centered);
  await save("mine-before", true);

  // Participation follows the current name. Watch a peer reply reveal a hidden result.
  await name.fill("Native Amber");
  await search.focus();
  await checkEmpty("Native guest edit", centered);
  await writeMarker("browser-mine-waiting.txt");
  const replyId = await waitForMarker("pin-reply.txt");
  const replied = { ...centered, dirty: true, revision: revision + 1, comments: [{
    ...centered.comments[0], replies: [{ id: replyId, author: "Native Amber", text: "Native pin draft" }],
  }] };
  await expect.poll(snapshot, { message: "Mixed room pin reply", timeout }).toEqual(replied);
  await expect(mine).toBeChecked();
  await expect(name).toHaveValue("Native Amber");
  await expect(thread).toContainText("Native Amber");
  await expect(thread).toContainText("Native pin draft");
  await checkMatch(replied);
  await search.fill("Browser host layer");
  await checkEmpty("Browser host layer", replied);
  await search.fill("Native guest edit");
  await checkMatch(replied);
  await name.fill("native amber");
  await search.focus();
  await checkEmpty("Native guest edit", replied);
  await name.fill("Browser Indigo");
  await search.focus();
  await checkMatch(replied);
  await save("mine-replied", true);
  assert.equal(await page.evaluate(() => localStorage.getItem("pencil.onlyMyThreads")), "on");
  console.error("PASS browser Only my threads followed the starter, live peer reply and exact name");
  await panel.getByRole("button", { name: "Cancel reply" }).click();
  await expect(pageDraft).toHaveValue("Browser page draft");
  assert.deepEqual(await snapshot(), { ...replied, dirty: false });
  console.error("PASS browser Share centered the moved pin at 200%, retained the local draft and restored focus");

  // Show both threads and their replies in the scrollable Share list.
  await page.setViewportSize({ width: 1100, height: 1280 });
  const sort = panel.getByRole("combobox", { name: "Filter and sort" });
  await waitForMarker("native-sort-ready.txt");
  await expect(sort).toHaveValue("newest");
  await search.fill("");
  await page.evaluate(() => workspace.navigate(0, { x: 140, y: 160, zoom: 2 }));
  await pageDraft.fill("Check margins");
  await panel.getByRole("button", { name: "Post comment" }).click();
  const [older] = replied.comments;
  await expect.poll(snapshot, { timeout }).toMatchObject({
    busy: false, dirty: true, revision: revision + 1,
    comments: [older, { number: 4, author: "Browser Indigo", text: "Check margins", x: 140, y: 160, replies: [] }],
  });
  await page.evaluate(() => workspace.navigate(0, { x: 180, y: 100, zoom: 2 }));
  const [, newer] = (await snapshot()).comments;
  assert.ok(newer.id && newer.id !== older.id && newer.createdAt > older.createdAt);
  await writeMarker("sort-thread.json", JSON.stringify(newer));
  const before = { ...replied, revision: revision + 1, comments: [older, newer] };
  async function checkOrder(direction, expected, state) {
    await expect(sort).toHaveValue(direction);
    await expect(mine).toBeChecked();
    await expect(thread).toHaveCount(expected.length);
    for (const [index, entry] of expected.entries()) {
      const row = thread.nth(index).getByRole("button", { name: entry.author + ": " + entry.text, exact: true });
      await expect(row).toBeVisible();
      await expect(row).toHaveAttribute("data-thread", entry.id);
      const place = "#" + entry.number + " · " + entry.displayPageName;
      await expect(row.locator("small")).toHaveText(place);
      await expect(row).toHaveAccessibleDescription(place);
    }
    await expect(pin).toHaveCount(state.comments.filter(entry => entry.pageId === state.page).length);
    assert.deepEqual(await snapshot(), state, "Browser sort changed the document or view");
  }
  await checkOrder("newest", [newer, older], before);
  await pageDraft.fill("Keep browser draft");
  await thread.last().getByRole("button", { name: "Reply", exact: true }).click();
  await sort.press("o");
  await expect(sort).toBeFocused();
  await checkOrder("oldest", [older, newer], before);
  await search.fill("margins");
  await checkOrder("oldest", [newer], before);
  await expect(inlineReply).toHaveAccessibleDescription("Browser Indigo · " + pinBody);
  await expect(inlineReply).toHaveValue("Browser pin draft");
  await search.fill("");
  await checkOrder("oldest", [older, newer], before);
  assert.equal(await page.evaluate(() => localStorage.getItem("pencil.commentSort")), "oldest");
  await save("sort-before", true);

  // The older start now has the most recent activity.
  await inlineReply.press("Enter");
  const live = { id: expect.any(String), author: "Browser Indigo", text: "Browser pin draft" };
  await expect.poll(snapshot, { timeout }).toEqual({ ...before, revision: revision + 1,
    comments: [{ ...older, replies: [...older.replies, live] }, newer] });
  const after = await snapshot();
  const [updated] = after.comments;
  await expect(thread.first()).toContainText(live.text);
  await expect(pageDraft).toHaveValue("Keep browser draft");
  await checkOrder("oldest", [updated, newer], after);
  await writeMarker("sort-reply.txt", updated.replies.at(-1).id);
  await save("sort-replied", true);

  // Change direction while only one row is visible, then restore both rows.
  await search.fill("browser pin");
  await checkOrder("oldest", [updated], { ...after, dirty: false });
  await sort.press("n");
  await expect(sort).toBeFocused();
  await checkOrder("newest", [updated], { ...after, dirty: false });
  await search.fill("");
  await checkOrder("newest", [newer, updated], { ...after, dirty: false });
  await save("sort-swapped", true);
  await checkOrder("newest", [newer, updated], { ...after, dirty: false });
  await expect(pageDraft).toHaveValue("Keep browser draft");
  assert.equal(await page.evaluate(() => localStorage.getItem("pencil.commentSort")), "newest");
  console.error("PASS browser Share kept independent start order through a live reply and filters");

  // Keep the native guest on Page 1 while this guest posts on a different page.
  const onlyPage = panel.getByRole("checkbox", { name: "Only current page" });
  await expect(onlyPage).not.toBeChecked();
  assert.equal(updated.number, 3);
  assert.equal(updated.displayPageName, "Page 1");
  assert.equal(newer.displayPageName, "Page 1");
  await page.evaluate(() => workspace.command("nextPage"));
  await page.waitForFunction(() => !workspace.busy && workspace.state.pageName === "Proofs");
  const camera = { x: 320, y: 120, zoom: 2 };
  await page.evaluate(view => workspace.navigate(0, view), camera);
  const second = await snapshot();
  assert.notEqual(second.page, after.page);
  assert.deepEqual(second, { ...after, dirty: false, page: second.page, visit: after.visit + 1,
    selection: [], cameras: [camera] });
  await expect(pageDraft).toHaveValue("");
  await pageDraft.fill("Review folio");
  await panel.getByRole("button", { name: "Post comment" }).click();
  await expect.poll(snapshot, { timeout }).toMatchObject({
    busy: false, dirty: true, revision: revision + 1,
    comments: [updated, newer, { number: 5, pageId: second.page, displayPageName: "Proofs",
      author: "Browser Indigo", text: "Review folio", x: camera.x, y: camera.y, replies: [] }],
  });
  const folio = (await snapshot()).comments.at(-1);
  assert.ok(folio.id && folio.createdAt > newer.createdAt);
  await writeMarker("folio.json", JSON.stringify(folio));
  const posted = { ...second, revision: revision + 1, dirty: true, comments: [updated, newer, folio] };
  await pageDraft.fill("Keep folio draft");
  await checkOrder("newest", [folio, newer, updated], posted);
  await expect(pin).toHaveAccessibleName("Browser Indigo: Review folio");
  await save("numbers-all", true);

  await onlyPage.check();
  await checkOrder("newest", [folio], { ...posted, dirty: false });
  await search.fill("folio");
  await writeMarker("browser-folio-filtered.txt");
  const removed = { ...posted, revision: revision + 1, comments: [updated, folio] };
  await expect.poll(snapshot, { timeout }).toEqual(removed);
  await expect(search).toBeFocused();
  await expect(search).toHaveValue("folio");
  await expect(onlyPage).toBeChecked();
  await expect(pageDraft).toHaveValue("Keep folio draft");
  await expect(pin).toHaveAccessibleName("Browser Indigo: Review folio");
  await checkOrder("newest", [folio], removed);
  await save("numbers-filtered", true);

  const savedPair = { ...removed, dirty: false };
  await onlyPage.uncheck();
  await checkOrder("newest", [folio], savedPair);
  await search.fill("");
  await checkOrder("newest", [folio, updated], savedPair);
  await expect(pageDraft).toHaveValue("Keep folio draft");
  await save("numbers-restored", true);
  await page.evaluate(() => workspace.command("previousPage"));
  await expect(pageDraft).toHaveValue("Keep browser draft");
  await checkOrder("newest", [folio, updated], { ...savedPair, page: after.page,
    visit: second.visit + 1, cameras: after.cameras });
  await expect(pin).toHaveAccessibleName(pinTitle);
  console.error("PASS browser Share kept document numbers across pages, native deletion and filters");

  // Remember different, off-center cameras and drafts before opening either result.
  await page.evaluate(view => workspace.navigate(0, view), away);
  await thread.last().getByRole("button", { name: "Reply", exact: true }).click();
  await inlineReply.fill("Browser layer reply");
  await page.evaluate(() => workspace.command("nextPage"));
  await expect(pageDraft).toHaveValue("Keep folio draft");
  const offPage = { x: -900, y: 500, zoom: 1.25 };
  await page.evaluate(view => workspace.navigate(0, view), offPage);
  await thread.first().getByRole("button", { name: "Reply", exact: true }).click();
  await inlineReply.fill("Browser folio reply");
  await writeMarker("browser-on-folio.txt");
  await waitForMarker("native-on-folio.txt");
  const origin = { ...savedPair, visit: second.visit + 2, cameras: [offPage] };
  await checkOrder("newest", [folio, updated], origin);
  await expect(inlineReply).toBeFocused();
  await expect(inlineReply).toHaveValue("Browser folio reply");

  const midpoint = await canvasCenter();
  const hide = panel.getByRole("checkbox", { name: "Hide comments" });
  async function openAcrossPages(target, zoom, visit, replyText, pageText, stage, hidden = false) {
    const title = target.author + ": " + target.text;
    const result = action(title);
    await expect(result).toHaveAccessibleDescription("#" + target.number + " · " + target.displayPageName);
    assert.notEqual((await snapshot()).page, target.pageId);
    await result.press("Enter");
    const destination = { ...origin, page: target.pageId, visit, selection: [],
      cameras: [{ x: target.x, y: target.y, zoom }] };
    if (hidden) {
      async function checkHidden() {
        await expect.poll(snapshot, { message: "Hidden Share visit" }).toEqual(destination);
        await expect.poll(() => page.evaluate(() => workspace.roomViewport())).toEqual(destination.cameras[0]);
        await expect(result).toBeFocused();
        await expect(hide).toBeChecked();
        await expect(pageDraft).toHaveValue(pageText);
        await expect(pin).toHaveCount(0);
        await expect(page.locator('[data-slot="comment-cluster"]')).toHaveCount(0);
        await expect(card).toHaveCount(0);
      }
      await checkHidden();
      await writeMarker("browser-hidden.txt");
      await save("pages-hidden", true);
      await waitForMarker("native-shown.txt");
      await checkHidden();
      await hide.press("Space");
    }
    await expect(card).toHaveAccessibleName(title);
    await expect(draft).toBeFocused();
    await expect(draft).toHaveValue(replyText);
    await expect(pin).toHaveAccessibleName(title);
    await expect(pin).toHaveAttribute("aria-expanded", "true");
    await expect.poll(() => pin.boundingBox()).toEqual({
      x: midpoint.x, y: midpoint.y - 32, width: 32, height: 32,
    });
    await expect.poll(snapshot, { message: stage }).toEqual(destination);
    assert.equal(await page.evaluate(() => workspace.openPin.thread.id), target.id);
    assert.equal(await page.evaluate(() => workspace.panes[0].scale), zoom);
    await save(stage, stage !== "pages-open");
    await page.keyboard.press("Escape");
    await expect(pin).toBeFocused();
    await share.click();
    await expect(hide).not.toBeChecked();
    await expect(pageDraft).toHaveValue(pageText);
    await checkOrder("newest", [folio, updated], destination);
  }
  await openAcrossPages(updated, 2, origin.visit + 1, "Browser layer reply", "Keep browser draft", "pages-open");
  await page.evaluate(() => workspace.command("selectAll"));
  await expect.poll(snapshot).toMatchObject({ busy: false, selection: [expect.any(String), expect.any(String)] });
  await openAcrossPages(folio, 1.25, origin.visit + 2, "Browser folio reply", "Keep folio draft", "pages-return");
  // A hidden visit must center Proofs even when its remembered camera is elsewhere.
  await page.evaluate(view => workspace.navigate(0, view), offPage);
  await openAcrossPages(updated, 2, origin.visit + 3, "Browser layer reply", "Keep browser draft", "pages-revisit");
  console.error("PASS browser Share visited off-page pins and restored focus and both pages' drafts");

  await page.evaluate(() => workspace.command("selectAll"));
  await expect.poll(snapshot).toMatchObject({ busy: false, selection: [expect.any(String), expect.any(String)] });
  await pageDraft.focus();
  const beforeHide = await snapshot();
  await writeMarker("browser-before-hide.txt");
  await waitForMarker("native-hidden.txt");
  await checkOrder("newest", [folio, updated], beforeHide);
  await expect(pageDraft).toBeFocused();
  await expect(pageDraft).toHaveValue("Keep browser draft");
  await expect(hide).not.toBeChecked();
  await expect(pin).toHaveAccessibleName(pinTitle);
  await hide.press("Space");
  await expect(hide).toBeChecked();
  await expect(pin).toHaveCount(0);
  await openAcrossPages(folio, 1.25, origin.visit + 4, "Browser folio reply", "Keep folio draft", "pages-shown", true);
  console.error("PASS hidden browser Share kept result focus and restored Reply independently");

  await show.check();
  await action(pinTitle).press("Enter");
  await expect(draft).toBeFocused();
  await expect(draft).toHaveValue("Browser layer reply");
  const beforeMenu = { ...origin, page: updated.pageId, visit: origin.visit + 5,
    cameras: [{ x: updated.x, y: updated.y, zoom: 2 }] };
  await expect.poll(snapshot).toEqual(beforeMenu);
  const menu = page.locator(".comment-menu:popover-open");
  const item = name => menu.getByRole("menuitem", { name, exact: true });
  async function openMenu(name) {
    await pin.click({ button: "right" });
    await page.keyboard.press("Home");
    await expect(item(name)).toBeFocused();
  }
  async function checkMenu(stage, resolved) {
    await expect.poll(snapshot, { message: stage, timeout }).toEqual({
      ...beforeMenu, revision: revision + 1, dirty: true, comments: [{ ...updated, resolved }, folio],
    });
    await expect(pin).toHaveAttribute("aria-expanded", "true");
    if (resolved) await expect(pin).toHaveAttribute("data-resolved", "");
    else await expect(pin).not.toHaveAttribute("data-resolved", "");
    await expect(draft).toHaveValue("Browser layer reply");
    await expect(card.getByRole("button", { name: resolved ? "Reopen" : "Resolve", exact: true })).toBeVisible();
    if (stage === "menu-copy-resolved") {
      await expect(item("Reopen")).toBeVisible();
      await expect(item("Copy text")).toBeFocused();
    } else if (stage.startsWith("menu-native-")) {
      await expect(item(resolved ? "Reopen" : "Resolve")).toBeFocused();
    } else {
      await expect(menu).toHaveCount(0);
      await expect(pin).toBeFocused();
    }
    await save(stage, true);
  }

  // Releasing the old Resolve must not activate the replacement Reopen.
  await openMenu("Resolve");
  const held = await item("Resolve").elementHandle();
  await item("Resolve").hover();
  await page.mouse.down();
  await writeMarker("browser-holding-resolve.txt");
  await expect(item("Reopen")).toBeFocused({ timeout });
  assert.equal(await held.evaluate(button => button.isConnected), false);
  await held.dispose();
  await page.mouse.up();
  await checkMenu("menu-native-resolved", true);
  await checkMenu("menu-native-reopened", false);

  await waitForMarker("native-holding-resolve.txt");
  await item("Resolve").press("Enter");
  await checkMenu("menu-browser-resolved", true);
  await waitForMarker("native-saw-reopen.txt");
  await openMenu("Reopen");
  await item("Reopen").click();
  await checkMenu("menu-browser-reopened", false);
  assert.deepEqual(await snapshot(), { ...beforeMenu, revision: beforeMenu.revision + 4 });
  console.error("PASS browser pin menu followed native changes and cancelled a held Resolve");

  // Keep Copy focused across native Resolve. On Reopen AppKit holds its menu instead.
  const writes = () => page.evaluate(() => window.copyWrites);
  await openMenu("Resolve");
  await page.keyboard.press("ArrowDown");
  await expect(item("Copy text")).toBeFocused();
  await writeMarker("browser-holding-copy.txt");
  for (const resolved of [true, false]) {
    const stage = resolved ? "resolved" : "reopened";
    if (!resolved) {
      await waitForMarker("native-holding-copy.txt");
      await openMenu("Reopen");
      await item("Reopen").click();
    }
    await checkMenu("menu-copy-" + stage, resolved);
    const clean = { ...beforeMenu, revision, comments: [{ ...updated, resolved }, folio] };
    assert.deepEqual(await snapshot(), clean);
    assert.deepEqual(await writes(), resolved ? [] : [pinBody]);
    if (resolved) {
      await expect(item("Copy text")).toBeFocused();
      await page.keyboard.press("Enter");
    } else {
      await openMenu("Resolve");
      await item("Copy text").click();
    }
    const expected = resolved ? [pinBody] : [pinBody, pinBody];
    assert.deepEqual(await writes(), expected, "Copy must write only the exact pin body");
    await expect(menu).toHaveCount(0);
    await expect(pin).toBeFocused();
    await writeMarker("browser-copied-" + stage + ".txt");
    await waitForMarker("native-copied-" + stage + ".txt");
    assert.deepEqual(await writes(), expected, "Native Copy changed browser clipboard");
    await expect(pin).toBeFocused();
    await expect(pin).toHaveAttribute("aria-expanded", "true");
    await expect(card).toHaveAccessibleName(pinTitle);
    await expect(draft).toHaveValue("Browser layer reply");
    assert.equal(await page.evaluate(() => workspace.tabs.get(workspace.active).room.drafts.get(
      workspace.roomDraftKey())), "Keep browser draft");
    assert.deepEqual(await snapshot(), clean);
    await save("menu-copied-" + stage, true);
  }
  await share.click();
  await expect(pageDraft).toHaveValue("Keep browser draft");
  await expect(show).toBeChecked();
  assert.deepEqual(await snapshot(), { ...beforeMenu, revision: beforeMenu.revision + 6 });
  console.error("PASS browser pin Copy text kept exact bodies, focus and drafts through peer changes");

  // Keep the old form across a round trip that makes the same ID visible again.
  await show.uncheck();
  await action(pinTitle).press("Enter");
  await expect(draft).toHaveValue("Browser layer reply");
  await expect.poll(snapshot).toEqual({ ...beforeMenu, revision });
  await askDelete(pin);
  const pendingForm = await dialog.locator("form").elementHandle();
  await dialog.getByRole("button", { name: "Delete", exact: true }).focus();
  await page.keyboard.down("Space");
  await writeMarker("browser-delete-held.txt");
  const hidden = { ...beforeMenu, revision: revision + 1, dirty: true,
    comments: [{ ...updated, resolved: true }, folio] };
  await expect.poll(snapshot, { timeout }).toEqual(hidden);
  await expect(dialog).toHaveCount(0);
  await expect(card).toHaveCount(0);
  await expect(pin).toHaveCount(0);
  await expect(page.locator("canvas[tabindex]:visible")).toBeFocused();
  await page.keyboard.up("Space");
  await share.click();
  await expect(show).not.toBeChecked();
  await expect(pageDraft).toHaveValue("Keep browser draft");
  await expect(thread).toHaveCount(1);
  await expect(action(folio.author + ": " + folio.text)).toBeVisible();
  assert.deepEqual(await snapshot(), hidden);
  await save("menu-pending-browser-resolved", true);

  const restored = { ...beforeMenu, revision: revision + 1, dirty: true };
  await expect.poll(snapshot, { timeout }).toEqual(restored);
  await expect(pin).toBeVisible();
  await pendingForm.evaluate(form => form.requestSubmit());
  await pendingForm.dispose();
  await expect(dialog).toHaveCount(0);
  assert.deepEqual(await snapshot(), restored, "Late Delete changed the reopened browser thread");
  await action(pinTitle).press("Enter");
  await expect(draft).toBeFocused();
  await expect(draft).toHaveValue("Browser layer reply");
  await expect.poll(snapshot).toEqual(restored);
  await save("menu-pending-browser-reopened", true);

  await share.click();
  await show.check();
  await action(pinTitle).press("Enter");
  await expect.poll(snapshot).toEqual({ ...beforeMenu, revision });
  await waitForMarker("native-delete-held.txt");
  await openMenu("Resolve");
  await item("Resolve").press("Enter");
  await checkMenu("menu-pending-native-resolved", true);
  await openMenu("Reopen");
  await item("Reopen").press("Enter");
  await checkMenu("menu-pending-native-reopened", false);
  await share.click();
  await expect(pageDraft).toHaveValue("Keep browser draft");
  console.error("PASS browser invalidated pending Delete across peer Resolve and Reopen");

  async function deletePin(actor, target, replyText, pageText, before) {
    const title = target.author + ": " + target.text;
    const stage = "menu-delete-" + actor;
    await action(title).press("Enter");
    await expect(draft).toBeFocused();
    await expect(draft).toHaveValue(replyText);
    await expect.poll(snapshot).toEqual(before);
    await askDelete(pin);
    if (actor === "browser") {
      await page.screenshot({ path: join(witness, "browser-menu-delete-prompt.png") });
      await cancel.click();
    } else {
      await page.keyboard.press("Escape");
    }
    await expect(dialog).toHaveCount(0);
    await expect(pin).toBeFocused();
    await expect(pin).toHaveAttribute("aria-expanded", "true");
    await expect(card).toHaveAccessibleName(title);
    await expect(draft).toHaveValue(replyText);
    await expect(rows).toHaveCount(target.replies.length);
    assert.equal(await page.evaluate(() => workspace.tabs.get(workspace.active).room.drafts.get(
      workspace.roomDraftKey())), pageText);
    assert.deepEqual(await snapshot(), before, "Pin dismissal edited the document or view");
    await save(stage + "-cancel", true);

    // Only the other guest can post while the actor's Delete prompt is open.
    const remaining = before.comments.filter(entry => entry.id !== target.id);
    const deleting = actor === "browser";
    const author = deleting ? "Native Amber" : "Browser Indigo";
    let current = target;
    async function post(step, text) {
      if (!deleting) {
        await draft.fill(text);
        await card.getByRole("button", { name: "Post reply" }).click();
      }
      const id = deleting ? await waitForMarker(step + "-id.txt") : expect.any(String);
      const expected = { ...current, resolved: false, replies: [...current.replies, { id, author, text }] };
      const edited = { ...before, revision: revision + 1, dirty: true };
      await expect.poll(snapshot, { message: step, timeout }).toEqual({ ...edited, comments: [expected, ...remaining] });
      current = (await snapshot()).comments[0];
      const posted = current.replies.at(-1);
      if (deleting) await expect(cancel).toBeFocused();
      else await writeMarker(step + "-id.txt", posted.id);
      await expect(rows).toHaveCount(current.replies.length);
      await expect(rows.last()).toHaveAttribute("data-reply", posted.id);
      await expect(rows.last()).toContainText(text);
      await expect(draft).toHaveValue(deleting ? replyText : "");
      await save(step, true);
      return posted;
    }
    for (const outcome of ["cancel", "confirm"]) {
      const step = "menu-reply-" + actor + "-" + outcome;
      if (deleting) {
        await askDelete(pin);
        await writeMarker(step + "-open.txt");
      } else {
        await waitForMarker(step + "-open.txt");
      }
      const obsolete = await post(step + "-extra", author + " withdraw before " + outcome);
      const kept = await post(step, author + " before " + outcome);
      if (!deleting) {
        const row = rows.filter({ hasText: obsolete.text });
        await expect(row).toHaveAttribute("data-reply", obsolete.id);
        await row.getByRole("button", { name: "Delete reply", exact: true }).press("Enter");
      }
      current = { ...current, replies: current.replies.filter(reply => reply.id !== obsolete.id) };
      const edited = { ...before, revision: revision + 1, dirty: true, comments: [current, ...remaining] };
      await expect.poll(snapshot, { message: step, timeout }).toEqual(edited);
      if (deleting) {
        await expect(cancel).toBeFocused();
        if (outcome === "cancel") {
          await cancel.click();
          await expect(dialog).toHaveCount(0);
          await expect(pin).toBeFocused();
        }
      } else {
        await expect(remove.first()).toBeFocused();
      }
      await expect(rows).toHaveCount(current.replies.length);
      await expect(rows.filter({ hasText: obsolete.text })).toHaveCount(0);
      await expect(rows.last()).toHaveAttribute("data-reply", kept.id);
      await expect(rows.last()).toContainText(kept.text);
      await expect(draft).toHaveValue(deleting ? replyText : "");
      await expect(pin).toHaveAttribute("aria-expanded", "true");
      assert.equal(await page.evaluate(() => workspace.tabs.get(workspace.active).room.drafts.get(
        workspace.roomDraftKey())), pageText);
      assert.deepEqual(await snapshot(), edited, step);
      await save(step + "-removed", true);

      // The next reply reopens the first resolution. Delete must retain the second.
      const visible = "menu-visible-" + actor + "-" + outcome;
      if (deleting) {
        if (outcome === "cancel") await askDelete(pin);
        await expect(cancel).toBeFocused();
        await writeMarker(visible + "-open.txt");
      } else {
        await waitForMarker(visible + "-open.txt");
        await card.getByRole("button", { name: "Resolve", exact: true }).click();
      }
      current = { ...current, resolved: true };
      const resolved = { ...edited, revision: revision + 1, comments: [current, ...remaining] };
      await expect.poll(snapshot, { message: visible, timeout }).toEqual(resolved);
      if (deleting) {
        await expect(cancel).toBeFocused();
        if (outcome === "cancel") {
          await cancel.click();
          await expect(dialog).toHaveCount(0);
          await expect(pin).toBeFocused();
        }
      }
      await expect(pin).toHaveAttribute("data-resolved", "");
      await expect(pin).toHaveAttribute("aria-expanded", "true");
      await expect(card.getByRole("button", { name: "Reopen", exact: true })).toBeVisible();
      await expect(rows).toHaveCount(current.replies.length);
      await expect(rows.last()).toHaveAttribute("data-reply", kept.id);
      await expect(draft).toHaveValue(deleting ? replyText : "");
      assert.equal(await page.evaluate(() => workspace.tabs.get(workspace.active).room.drafts.get(
        workspace.roomDraftKey())), pageText);
      assert.deepEqual(await snapshot(), resolved, visible);
      await save(visible, true);
    }

    if (actor === "native") await askDelete(pin);
    await expect(cancel).toBeFocused();
    await writeMarker("browser-" + stage + "-pending.txt");
    await waitForMarker("native-" + stage + "-pending.txt");
    if (actor === "browser") await dialog.getByRole("button", { name: "Delete", exact: true }).press("Space");
    const after = { ...before, revision: revision + 1, dirty: true, comments: remaining };
    await expect.poll(snapshot, { message: stage, timeout }).toEqual(after);
    await expect(dialog).toHaveCount(0);
    await expect(card).toHaveCount(0);
    await expect(pin).toHaveCount(0);
    await expect(page.locator("canvas[tabindex]:visible")).toBeFocused();
    await share.click();
    await expect(pageDraft).toHaveValue(pageText);
    await expect(show).toBeChecked();
    await checkOrder("newest", remaining, after);
    await save(stage, true);
  }
  await deletePin("browser", updated, "Browser layer reply", "Keep browser draft", { ...beforeMenu, revision });
  await deletePin("native", folio, "Browser folio reply", "Keep folio draft", {
    ...beforeMenu, revision, comments: [folio], page: folio.pageId, visit: beforeMenu.visit + 1,
    cameras: [{ x: folio.x, y: folio.y, zoom: 1.25 }],
  });
  console.error("PASS browser pin Delete kept drafts on Cancel and Escape and cleared both pending prompts");
}

const server = createServer(serveWorkspace);
const relay = attachMqttRelay(server);
const stun = await startStunServer();
const browser = await chromium.launch();
const errors = [];
let networkRequests = 0;

try {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const origin = "http://127.0.0.1:" + server.address().port;
  const relayUrl = origin.replace(/^http:/, "ws:") + "/mqtt";
  console.log(JSON.stringify({ NATIVE_ROOM_RELAY: relayUrl, NATIVE_ROOM_STUN: stun.url }));

  const context = await browser.newContext({
    locale: "en", viewport: { width: 1100, height: 700 }, serviceWorkers: "block",
  });
  await context.route("**/*", route => {
    const url = route.request().url();
    if (url.startsWith(origin + "/") || url === origin || url.startsWith("blob:") || url.startsWith("data:")) {
      return route.continue();
    }
    networkRequests++;
    return route.abort();
  });
  await context.routeWebSocket(url => url.href !== relayUrl, ws => {
    networkRequests++;
    ws.close({ code: 1008, reason: "blocked" });
  });
  await context.addInitScript(({ relayUrl, stunUrl }) => {
    window.copyWrites = [];
    Object.defineProperty(navigator, "clipboard", {
      value: { async writeText(text) { window.copyWrites.push(text); } },
    });
    // A fallback must never reach the system clipboard.
    const exec = document.execCommand.bind(document);
    document.execCommand = (command, ...args) => {
      if (command.toLowerCase() !== "copy") return exec(command, ...args);
      window.copyWrites.push("unexpected fallback");
      return false;
    };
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

  const page = await context.newPage();
  page.on("pageerror", error => errors.push(error.message));
  page.setDefaultTimeout(timeout);
  await page.goto(origin);
  await page.waitForFunction(() => window.workspace?.language);
  await page.evaluate(() => workspace.open());

  const panel = page.getByRole("dialog", { name: "Share room" });
  const button = (parent, name) => parent.getByRole("button", { name, exact: true });

  // Phase 1: Native shares https://app.openpencil.dev/rooms/<id>; browser joins it.
  const nativeLink = await waitForMarker("native-link.txt");
  assert.match(nativeLink, /^https:\/\/app\.openpencil\.dev\/rooms\/[\w-]{16,128}$/);
  await button(page, "Join").click();
  const joinDialog = page.getByRole("dialog", { name: "Join room" });
  await joinDialog.getByRole("textbox", { name: "Room link or ID" }).fill(nativeLink);
  await button(joinDialog, "Join room").click();
  await page.waitForFunction(() =>
    !workspace.busy && workspace.state?.rows.some(row => row.name === "Port witness") && Boolean(window.connectedRoomLink()),
    null, { timeout });
  assert.equal(relay.stats.connects, 2);
  assert.ok(relay.stats.deliveries > 0, "expected local MQTT signaling deliveries");
  assert.ok(stun.stats.responses > 0, "expected loopback STUN binding responses");

  await page.evaluate(() => workspace.apply({ kind: "create", name: "Browser live edit", x: 180, y: 120, width: 80, height: 60 }));
  await page.waitForFunction(() => workspace.state.rows.some(row => row.name === "Browser live edit" && row.x === 180));
  await writeMarker("browser-live.txt");

  const nativeName = await waitForMarker("native-live.txt");
  await page.waitForFunction(() => workspace.state.rows.some(row => row.name === "Native live edit" && row.x === 16), null, { timeout });
  const nativeCursor = page.locator(".room-cursors > div");
  await expect(nativeCursor).toHaveText(nativeName, { timeout });
  await expect.poll(() => nativeCursor.evaluate(mark => {
    const pane = workspace.panes[0], box = pane.canvas.getBoundingClientRect();
    const tip = mark.getBoundingClientRect();
    return [Math.round((tip.x - box.x - pane.left) / pane.scale),
      Math.round((tip.y - box.y - pane.top) / pane.scale)];
  })).toEqual([56, 140]);
  const nativeBorder = page.locator(".room-selections path");
  await expect(nativeBorder).toHaveCount(1);
  await expect.poll(() => nativeBorder.evaluate(mark => {
    const pane = workspace.panes[0], box = pane.canvas.getBoundingClientRect();
    const border = mark.getBoundingClientRect();
    return [border.x - box.x - pane.left, border.y - box.y - pane.top, border.width, border.height]
      .map(value => Math.round(value / pane.scale));
  })).toEqual([16, 110, 80, 60]);
  console.error("PASS native Share link joined by browser and bidirectional live edits converged");

  if (negativeControl) {
    await page.evaluate(() => {
      const { send } = RTCDataChannel.prototype;
      const decoder = new TextDecoder();
      RTCDataChannel.prototype.send = function (data) {
        const action = data instanceof Uint8Array && data[0] === 1 ?
          data.subarray(3 + new DataView(data.buffer, data.byteOffset, data.byteLength).getUint16(1)) : null;
        if (action?.[0] === 2 && (action[1] & 0x0f) === 0 &&
            decoder.decode(action.subarray(2, 13)) === "yjs-update\0") {
          window.droppedInteropUpdates = (window.droppedInteropUpdates ?? 0) + 1;
          return;
        }
        return send.call(this, data);
      };
    });
    await page.evaluate(() => workspace.apply({ kind: "create", name: "Dropped browser edit", x: 260, y: 120, width: 80, height: 60 }));
    await page.waitForFunction(() => window.droppedInteropUpdates > 0, null, { timeout });
    await writeMarker("negative-sent.txt");
    await waitForMarker("negative-done.txt");
    console.error("FAIL native-browser room divergence: dropped WebRTC Yjs update did not reach native");
    process.exitCode = 1;
  } else {
    // Phase 2: Forced WebRTC partition, concurrent offline edits, reconnect convergence, detached FIG saves.
    relay.paused = true;
    await page.evaluate(() => {
      window.interruptedRoomPeer = window.connectedRoomLink()[0];
      window.roomLinks.get(window.interruptedRoomPeer).close();
    });
    await page.waitForFunction(() =>
      window.interruptedRoomPeer.connectionState === "closed" && !window.connectedRoomLink(), null, { timeout });
    await expect(nativeCursor).toHaveCount(0);
    await expect(nativeBorder).toHaveCount(0);
    console.error("PASS AppKit cursor and selection border cleared on WebRTC disconnect");
    await writeMarker("partitioned.txt");

    await page.evaluate(() => workspace.apply({ kind: "create", name: "Browser offline layer", x: 120, y: 190, width: 80, height: 60 }));
    await page.waitForFunction(() => workspace.state.rows.some(row => row.name === "Browser offline layer" && row.x === 120));
    await waitForMarker("native-offline.txt");
    assert.equal(await page.evaluate(() => workspace.state.rows.some(row => row.name === "Native offline layer")), false);

    const deliveries = relay.stats.deliveries;
    const responses = stun.stats.responses;
    relay.paused = false;
    await page.waitForFunction(() =>
      Boolean(window.connectedRoomLink()) && window.connectedRoomLink()[0] !== window.interruptedRoomPeer &&
      workspace.state.rows.some(row => row.name === "Native offline layer" && row.x === 20 && row.y === 190),
      null, { timeout });
    assert.equal(relay.stats.connects, 2);
    assert.ok(relay.stats.deliveries > deliveries, "expected reconnect MQTT signaling");
    assert.ok(stun.stats.responses > responses, "expected reconnect STUN binding");
    await writeMarker("reconnected.txt");
    console.error("PASS WebRTC partition, concurrent offline edits, and reconnect convergence across native and browser");

    await waitForMarker("native-left.txt");
    const browserCopy = await savedBytes(page);
    await writeFile(join(witness, "browser-interop-copy.fig"), browserCopy);
    await page.evaluate(() => workspace.apply({ kind: "create", name: "Post-leave browser edit", x: 260, y: 190, width: 80, height: 60 }));
    await page.waitForFunction(() => workspace.state.rows.some(row => row.name === "Post-leave browser edit"));
    await writeMarker("browser-post-leave.txt");
    await waitForMarker("native-detached-verified.txt");

    // Phase 3: Reverse direction — browser shares http://127.0.0.1:<port>/?room=<id>; native joins it.
    await button(panel, "Leave").click();
    await expect(button(page, "Share")).toBeVisible();
    const graph = new SceneGraph();
    graph.addPage("Proofs");
    const bytes = new Uint8Array((await figFormat.writeDocument(graph)).data);
    await page.evaluate(data => workspace.open(new File([data], "Review.fig")), bytes);
    await page.waitForFunction(() => !workspace.busy && workspace.state.rows.length === 0);
    await page.evaluate(() => workspace.apply({ kind: "create", name: "Browser host layer", x: 40, y: 80, width: 80, height: 60 }));
    await page.waitForFunction(() => workspace.state.rows.some(row => row.name === "Browser host layer" && row.x === 40));
    await button(page, "Share").click();
    const browserLink = await panel.getByRole("textbox", { name: "Room link" }).inputValue();
    assert.ok(browserLink.startsWith(origin + "/?room="), "expected browser room link");
    await writeMarker("browser-link.txt", browserLink);

    await waitForMarker("native-guest.txt");
    await page.waitForFunction(() => workspace.state.rows.some(row => row.name === "Native guest edit" && row.x === 160 && row.y === 80),
      null, { timeout });
    await checkConversation(page, panel);
    await button(panel, "Leave").click();
    await expect(button(page, "Share")).toBeVisible();

    assert.deepEqual(errors, []);
    assert.deepEqual(relay.errors, []);
    assert.deepEqual(stun.errors, []);
    assert.equal(networkRequests, 0);
    await writeMarker("interop-done.txt");
    console.error("PASS browser Share link joined by native and reverse edit converged");
  }
} finally {
  await browser.close();
  await relay.close();
  server.close();
  await stun.close();
}
