import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { once } from "node:events";
import { resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import { tokenSnapshot } from "./spec-tokens.mjs";
import { instanceSnapshot, seedBadge } from "./spec-instance.mjs";

const html = `<!doctype html><style>html,body,#mount { margin:0; height:100% }</style>
<div hidden><div id="workspace-tabs"></div></div><div id="mount"></div>
<script type="module">
  import { roster } from "/workspace/index.mjs";
  window.workspace = new roster["drawing-view"].view({
    element: document.querySelector("#mount"), events: { emit() {} },
  });
</script>`;
const types = { js: "text/javascript", mjs: "text/javascript", wasm: "application/wasm" };
const site = resolve(fileURLToPath(new URL("./site/", import.meta.url)));
const server = createServer(async (req, res) => {
  const path = req.url.split("?")[0];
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
try {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const origin = "http://127.0.0.1:" + server.address().port;
  const page = await browser.newPage({ viewport: { width: 1100, height: 700 } });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.context().route("**/*", route => route.request().url().startsWith(origin + "/")
    ? route.continue() : route.abort());
  await page.goto(origin);
  await page.waitForFunction(() => window.workspace?.language);
  await page.evaluate(() => workspace.open());
  const canvas = page.locator("section:visible canvas[tabindex]").first();
  await canvas.focus();
  await page.keyboard.press("r");
  assert.equal(await page.evaluate(() => workspace.drawTool), "RECTANGLE");
  await page.keyboard.press("d");
  assert.equal(await page.evaluate(() => workspace.drawTool), "SPEC", "design D must arm the spec tool");
  const idle = () => page.waitForFunction(() => !workspace.busy && !workspace.drag);
  const select = () => page.evaluate(() => workspace.selected());
  const snapshot = () => page.evaluate(() => workspace.state);
  const press = async key => { await canvas.focus(); await page.keyboard.press(key); await idle(); };
  const draw = async (x, y, x2, y2) => {
    const { x: left, y: top } = await canvas.boundingBox();
    await page.mouse.move(left + x, top + y);
    await page.mouse.down();
    await page.mouse.move(left + x2, top + y2, { steps: 5 });
    await page.mouse.up();
    await idle();
  };
  const position = row => page.evaluate(({ x, y, width, height }) => {
    const pane = workspace.panes[workspace.state.activePane ?? 0];
    return { x: pane.left + (x + width / 2) * pane.scale, y: pane.top + (y + height / 2) * pane.scale };
  }, row);
  await press("r");
  await draw(90, 75, 200, 155);
  assert.equal((await select()).type, "RECTANGLE");
  await press("d");
  await canvas.click({ position: { x: 245, y: 185 } });
  await idle();
  const spec = (await select()).id;
  assert.equal((await snapshot()).specTarget, spec);
  await press("Enter");
  const dialog = page.locator(".spec-source");
  const markdown = "# Release notes\n\nVerify the workspace.";
  const revision = (await snapshot()).revision;
  await dialog.locator("textarea").fill("");
  await dialog.getByRole("button", { name: "Apply" }).click();
  assert.ok(await dialog.isVisible());
  assert.equal((await snapshot()).revision, revision);
  await dialog.locator("textarea").fill(markdown);
  const commandEvents = () => page.evaluate(() => window.commandEvents);
  await page.evaluate(() => {
    window.commandEvents = 0;
    document.addEventListener("keydown", event => {
      if (event.key.toLowerCase() === "k" && event.ctrlKey !== event.metaKey) window.commandEvents++;
    });
  });
  await page.keyboard.press("ControlOrMeta+k");
  assert.equal(await commandEvents(), 0);
  assert.equal(await dialog.locator("textarea").inputValue(), markdown);
  await dialog.getByRole("button", { name: "Apply" }).click();
  await idle();
  await press("ControlOrMeta+k");
  assert.equal(await commandEvents(), 1);
  const source = id => page.evaluate(async id => {
    if (workspace.state.specTarget !== id) await workspace.apply({ kind: "select", ids: [id] });
    const { revision, visit } = workspace.state;
    const { markdown } = await workspace.ask(workspace.worker, { op: "readSpec", id, revision, visit });
    return markdown;
  }, id);
  assert.equal((await source(spec)).trim(), markdown);
  await press("ControlOrMeta+z");
  assert.notEqual((await source(spec)).trim(), markdown);
  await press("ControlOrMeta+Shift+z");
  assert.equal((await source(spec)).trim(), markdown);
  const reopen = suffix => page.evaluate(async suffix => {
    await workspace.save();
    const copy = workspace.recent[0];
    if (!copy?.name.endsWith(suffix)) throw Error("Wrong saved file extension");
    workspace.command("reopen", { token: String(copy.key) });
  }, suffix).then(idle);
  const [specWorker] = await Promise.all([page.waitForEvent("worker"), reopen(".fig")]);
  const restoredSpec = (await snapshot()).rows.find(row => row.type === "SPEC");
  assert.ok(restoredSpec);
  await page.evaluate(id => workspace.apply({ kind: "select", ids: [id] }), restoredSpec.id);
  assert.equal((await source(restoredSpec.id)).trim(), markdown);
  if (process.env.SPEC_SCREENSHOT) await page.screenshot({ path: process.env.SPEC_SCREENSHOT });
  console.log("Design R draws a rectangle; D places a spec; Markdown edit, undo/redo and FIG reopen preserve source");
  const links = await readFile("spec-links.md", "utf8");
  await press("Enter");
  await dialog.locator("textarea").fill(links);
  await dialog.getByRole("button", { name: "Apply" }).click();
  await idle();
  async function recordLinks(phase, worker) {
    const markdown = await source(spec);
    assert.equal(markdown, links);
    const blocks = await worker.evaluate(id => {
      const graph = self.viewportTestGraph();
      return graph.getChildren(id).map(({ text, styleRuns }) => ({
        text,
        runs: styleRuns.flatMap(({ start, length, style }) => {
          const token = style.boundVariables?.characters;
          const link = style.hyperlink;
          return token || link ? [{ start, length, token, link, decoration: style.textDecoration }] : [];
        }),
      }));
    }, spec);
    console.log("0302 L " + JSON.stringify({ phase, markdown, blocks }));
    return blocks;
  }
  const editedLinks = await recordLinks("edited", specWorker);
  const [linksWorker] = await Promise.all([page.waitForEvent("worker"), reopen(".fig")]);
  assert.deepEqual(await recordLinks("reopen", linksWorker), editedLinks);
  if (process.env.LINKS_SCREENSHOT) await page.screenshot({ path: process.env.LINKS_SCREENSHOT });

  const apply = intent => page.evaluate(intent => workspace.apply(intent), intent).then(idle);
  await apply({ kind: "variableCollectionAdd", name: "Theme" });
  const tokens = await readFile("spec-tokens.md", "utf8");
  await press("Enter");
  await dialog.locator("textarea").fill(tokens);
  await dialog.getByRole("button", { name: "Apply" }).click();
  await idle();
  async function recordTokens(phase, worker = linksWorker) {
    const markdown = await source(spec);
    const { undo, redo } = await snapshot();
    const data = await worker.evaluate(tokenSnapshot, spec);
    console.log("0302 T " + JSON.stringify({ phase, markdown, undo: undo ?? "", redo: redo ?? "", data }));
    assert.equal(markdown, tokens);
    return data;
  }
  const { collectionId, modeId } = await recordTokens("missing");
  await apply({ kind: "variableAdd", collectionId, type: "COLOR", name: "colors/accent",
    value: { r: 0, g: 0.4, b: 1, a: 1 } });
  const { variableId } = await recordTokens("resolved");
  await press("ControlOrMeta+z");
  await recordTokens("undo-add");
  await press("ControlOrMeta+Shift+z");
  await recordTokens("redo-add");
  await apply({ kind: "variableValue", id: variableId, modeId, value: { r: 0.6, g: 0.2, b: 1, a: 1 } });
  await recordTokens("changed");
  await press("ControlOrMeta+z");
  await recordTokens("undo-change");
  await press("ControlOrMeta+Shift+z");
  const changed = await recordTokens("redo-change");
  const [tokensWorker] = await Promise.all([page.waitForEvent("worker"), reopen(".fig")]);
  assert.deepEqual(await recordTokens("reopen", tokensWorker), changed);
  await page.locator(".add-export").click();
  await idle();
  async function downloadExport(format) {
    if (format) {
      await page.locator(".export-row select").selectOption(format);
      await idle();
    }
    const [download] = await Promise.all([page.waitForEvent("download"), page.locator(".run-export").click()]);
    await idle();
    const data = await readFile(await download.path(), "utf8");
    return { format, data, fileName: download.suggestedFilename() };
  }
  let design;
  for (const format of ["md", "spec", "design-md"]) {
    const file = await downloadExport(format);
    console.log("0302 E " + JSON.stringify(file));
    if (format === "design-md") design = file.data;
  }
  if (process.env.TOKENS_SCREENSHOT) await page.screenshot({ path: process.env.TOKENS_SCREENSHOT });

  const [designWorker] = await Promise.all([page.waitForEvent("worker"), page.evaluate(() => workspace.open())]);
  await idle();
  await apply({ kind: "specPlaceMarkdown", name: "DESIGN", designSystem: true, markdown: design, x: 0, y: 0 });
  const placed = (await select()).id;
  const markdownReadback = await source(placed);
  const data = await designWorker.evaluate(tokenSnapshot, placed);
  console.log("0302 D " + JSON.stringify({ markdown: markdownReadback, data }));
  if (process.env.DESIGN_SCREENSHOT) await page.screenshot({ path: process.env.DESIGN_SCREENSHOT });

  const [badgeWorker] = await Promise.all([page.waitForEvent("worker"), page.evaluate(() => workspace.open())]);
  await idle();
  await apply({ kind: "specPlaceMarkdown", markdown: await badgeWorker.evaluate(seedBadge), x: 180, y: 0 });
  const badgeSpec = (await select()).id;
  await page.locator(".add-export").click();
  await idle();
  await page.locator(".export-row select").selectOption("spec");
  await idle();
  async function recordInstance(phase, worker) {
    const markdown = await source(badgeSpec);
    const data = await worker.evaluate(instanceSnapshot, badgeSpec);
    console.log("0302 I " + JSON.stringify({ phase, markdown, data }));
    console.log("0302 B " + JSON.stringify({ phase, ...await downloadExport() }));
    return data;
  }
  const { iconId, minusId } = await recordInstance("placed", badgeWorker);
  await apply({ kind: "instanceSwap", id: iconId, componentId: minusId });
  await recordInstance("swapped", badgeWorker);
  await press("ControlOrMeta+z");
  await recordInstance("undo", badgeWorker);
  await press("ControlOrMeta+Shift+z");
  await recordInstance("redo", badgeWorker);
  const [reopened] = await Promise.all([page.waitForEvent("worker"), reopen(".fig")]);
  await recordInstance("reopen", reopened);
  if (process.env.INSTANCE_SCREENSHOT) await page.screenshot({ path: process.env.INSTANCE_SCREENSHOT });

  await page.evaluate(() => workspace.command("newBoard"));
  await idle();
  assert.equal((await snapshot()).documentKind, "board");
  assert.equal(await page.locator('.mode-tools [data-tool="SPEC"]').count(), 0);
  await press("d");
  assert.equal(await page.evaluate(() => workspace.drawTool), null);
  console.log("Negative control: design D does not arm a spec in a board and board toolbar hides it");
  const boardRevision = (await snapshot()).revision;
  await assert.rejects(page.evaluate(() => {
    const { revision, visit } = workspace.state;
    return workspace.ask(workspace.worker, {
      op: "apply", revision, visit,
      intent: { kind: "connectorCreate", start: { position: { x: 0, y: 0 } }, end: { position: { x: 12000, y: 0 } } },
    });
  }), /Unsupported page|DocumentFailure/i);
  assert.equal((await page.evaluate(() => workspace.ask(workspace.worker, { op: "automationSnapshot" }))).revision, boardRevision);
  await press("r");
  assert.equal(await page.evaluate(() => workspace.drawTool), "SHAPE_WITH_TEXT");
  await draw(90, 75, 200, 155);
  const a = await select();
  assert.equal(a.type, "SHAPE_WITH_TEXT");
  await press("s");
  await canvas.click({ position: { x: 390, y: 250 } });
  await idle();
  const b = await select();
  assert.equal(b.type, "STICKY");
  const p = await position(a), q = await position(b);
  await press("x");
  await draw(p.x, p.y, q.x, q.y);
  const connector = await select();
  assert.equal(connector.type, "CONNECTOR");
  assert.deepEqual([connector.connector.start.nodeId, connector.connector.end.nodeId], [a.id, b.id]);
  await draw(p.x, p.y, p.x + 20, p.y + 35);
  const moved = (await snapshot()).rows.find(row => row.id === a.id);
  assert.notEqual(moved.y, a.y);
  const rerouted = (await snapshot()).rows.find(row => row.id === connector.id);
  const box = ({ x, y, width, height }) => [x, y, width, height];
  assert.notDeepEqual(box(rerouted), box(connector));
  assert.equal(rerouted.connector.start.nodeId, a.id);
  await press("Delete");
  assert.ok(!(await snapshot()).rows.some(row => row.id === a.id));
  assert.ok(!(await snapshot()).rows.some(row => row.id === connector.id));
  await press("ControlOrMeta+z");
  const restored = (await snapshot()).rows.find(row => row.id === connector.id);
  assert.equal(restored.connector.start.nodeId, a.id);
  assert.deepEqual(box(restored), box(rerouted));
  await press("Shift+s");
  assert.equal(await page.evaluate(() => workspace.drawTool), "SECTION");
  await draw(65, 260, 210, 360);
  assert.equal((await select()).type, "SECTION");
  await page.locator('.mode-tools [data-tool="TEXT"]').click();
  await canvas.click({ position: { x: 280, y: 120 } });
  await idle();
  assert.equal((await select()).type, "TEXT");
  await press("Enter");
  await page.locator(".label-input").focus();
  await page.keyboard.type("- ");
  await page.waitForFunction(() => workspace.state.listParagraphs?.[0]?.listType === "UNORDERED");
  await page.keyboard.type("Board item");
  await page.keyboard.press("Escape");
  await idle();
  const thin = await page.evaluate(async () => {
    await workspace.apply({ kind: "shapeWithTextCreate", x: 256, y: 416, width: 112, height: 0 });
    return workspace.selected();
  });
  assert.equal(thin.type, "SHAPE_WITH_TEXT");
  assert.deepEqual(box(thin), [256, 416, 112, 0]);
  const checkConnection = (state, shape, link) => {
    const row = id => state.rows.find(layer => layer.id === id);
    assert.equal(state.documentKind, "board");
    assert.deepEqual(box(row(a.id)), box(shape));
    assert.deepEqual(box(row(b.id)), box(b));
    const actual = row(connector.id);
    assert.equal(actual.type, "CONNECTOR");
    assert.deepEqual(box(actual), box(link));
    assert.deepEqual(actual.connector.start, connector.connector.start);
    assert.deepEqual(actual.connector.end, connector.connector.end);
    assert.equal(actual.connector.path, link.connector.path);
  };
  const reopenBoard = async (shape, link) => {
    const savedTab = await page.evaluate(() => workspace.active);
    await reopen(".jam");
    assert.notEqual(await page.evaluate(() => workspace.active), savedTab, "JAM must reopen in a new tab");
    const state = await snapshot();
    checkConnection(state, shape, link);
    return state;
  };
  assert.ok(rerouted.connector.path && connector.connector.path);
  assert.notEqual(rerouted.connector.path, connector.connector.path);
  const board = await reopenBoard(moved, rerouted);
  const reopenedThin = board.rows.find(row => row.id === thin.id);
  assert.equal(reopenedThin?.type, thin.type);
  assert.deepEqual(box(reopenedThin), box(thin));
  console.log("Web engine JAM reopen preserves thin shape bounds");
  assert.ok(board.rows.some(row => row.type === "TEXT" && row.name === "Board item"));
  if (process.env.BOARD_SCREENSHOT) await page.screenshot({ path: process.env.BOARD_SCREENSHOT });
  const movedCenter = await position(moved), originalCenter = await position(a);
  // Suppress alignment guides so the return drag restores the exact initial route.
  await page.keyboard.down("Control");
  await draw(movedCenter.x, movedCenter.y, originalCenter.x, originalCenter.y);
  await page.keyboard.up("Control");
  checkConnection(await snapshot(), a, connector);
  const resaved = await reopenBoard(a, connector);
  console.log("Web JAM preserves both bindings and the rerouted path through a second reopen");
  const sticky = resaved.rows.find(row => row.type === "STICKY");
  const center = { x: sticky.x + sticky.width / 2, y: sticky.y + sticky.height / 2 };
  await page.evaluate(({ x, y }) => workspace.apply({
    kind: "connectorCreate", lineType: "STRAIGHT",
    start: { position: { x: x - 60, y: y - 60 } },
    end: { position: { x: x + 60, y: y + 60 } },
  }), center);
  const diagonal = (await select()).id;
  await canvas.click({ position: await position({ ...center, width: 0, height: 0 }) });
  await idle();
  assert.equal((await select()).id, diagonal);
  await canvas.click({ position: await position({ x: center.x - 40, y: center.y + 40, width: 0, height: 0 }) });
  await idle();
  assert.equal((await select()).id, sticky.id);
  await page.evaluate(({ x, y }) => workspace.apply({
    kind: "connectorCreate", lineType: "STRAIGHT", text: "A wide connector label",
    start: { position: { x: x - 120, y: y - 80 } },
    end: { position: { x: x + 120, y: y - 80 } },
  }), center);
  const labeled = await select();
  await press("Escape");
  assert.equal(await select(), undefined);
  await canvas.click({ position: await position(labeled.connector.label) });
  await idle();
  assert.equal((await select()).id, labeled.id);
  await press("Escape");
  const labelEdge = { ...labeled.connector.label, y: labeled.connector.label.y + 1, height: 0 };
  await canvas.click({ position: await position(labelEdge) });
  await idle();
  assert.equal((await select()).id, labeled.id);
  console.log("Connector hits follow the routed stroke and label; empty bounding-box space selects the sticky behind it");
  const from = await position(labeled.connector.label);
  const shapeBehind = resaved.rows.find(row => row.type === "SHAPE_WITH_TEXT");
  const to = await position(shapeBehind);
  await press("x");
  await draw(from.x, from.y, to.x, to.y);
  const attached = (await select()).connector;
  assert.deepEqual([attached.start.nodeId, attached.end.nodeId], [sticky.id, shapeBehind.id]);
  console.log("Connector drawing binds through a connector label to the sticky behind it");
  assert.deepEqual(errors, []);
  console.log("Board R/S/X/Shift+S draw board nodes; connector bindings survive move, delete/undo and JAM reopen; typing - Space starts a list");
} finally {
  await browser.close();
  server.close();
}
