import assert from "node:assert/strict";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { encodeTransferDocument } from "../../engine/transfer-providers.mjs";

const paste = (target, representations) => target.evaluate((element, data) => {
  const clipboardData = new DataTransfer();
  for (const [type, value] of Object.entries(data)) clipboardData.setData(type, value);
  return !element.dispatchEvent(new ClipboardEvent("paste", { clipboardData, bubbles: true, composed: true, cancelable: true }));
}, representations);

const [dist, proof] = process.argv.slice(2).map(path => resolve(path));
const source = resolve(".parity/source");
const { chromium } = await import(pathToFileURL(source + "/node_modules/@playwright/test/index.mjs"));
const mime = { ".html": "text/html", ".mjs": "text/javascript", ".js": "text/javascript", ".wasm": "application/wasm" };
const server = createServer(async (req, res) => {
  const { pathname } = new URL(req.url, "http://localhost");
  const file = resolve(dist, "." + (pathname === "/" ? "/index.html" : pathname));
  try {
    if (!file.startsWith(dist + "/")) throw Error("Outside build");
    const data = await readFile(file);
    res.writeHead(200, { "Content-Type": mime[extname(file)] ?? "application/octet-stream" }).end(data);
  } catch {
    res.writeHead(404).end();
  }
});
const browser = await chromium.launch();
try {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const origin = "http://127.0.0.1:" + server.address().port;
  const page = await browser.newPage({ locale: "en", viewport: { width: 1280, height: 800 },
    permissions: ["clipboard-read", "clipboard-write"] });
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.addInitScript(() => {
    window.Worker = class extends Worker {
      postMessage(message, ...args) {
        if (window.holdTransfer && message.op === "transfer") {
          window.pendingTransfer = true;
          return;
        }
        super.postMessage(message, ...args);
      }
    };
  });
  await page.route("**/*", route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  await page.goto(origin);
  await page.getByTestId("welcome-skip").click();
  await page.getByTestId("home-new-design").click();
  const canvas = page.getByLabel("Drawing", { exact: true });
  const board = page.locator("[data-page]");
  const snapshot = async revision => {
    try {
      await board.and(page.locator(`[data-revision="${revision}"][aria-busy="false"]`)).waitFor();
    } catch (error) {
      console.error("Workspace state:", await board.evaluate(el => ({ ...el.dataset })),
        await page.locator('output[role="status"]').allTextContents(), errors);
      throw error;
    }
    return board.evaluate(el => ({ ...el.dataset }));
  };
  await snapshot(0);
  const fill = { type: "SOLID", color: { r: 1, g: 0, b: 0, a: 1 }, visible: true, opacity: 1 };
  const layer = (id, parentId, type, x) => ({
    id, parentId, kind: "layer", type, x, y: 0,
    props: { width: 100, height: 100, fills: [fill] },
  });
  const oversized = encodeTransferDocument({ sourcePageId: "source", nodes: [
    layer("frame", "source", "FRAME", 0), layer("overflow", "frame", "RECTANGLE", 9000),
  ] });
  await canvas.focus();
  assert.equal(await paste(canvas, { "text/html": oversized }), true);
  await page.locator('output[role="status"]').filter({ hasText: "This page has unsupported layers." }).waitFor();
  assert.equal((await snapshot(0)).children, "");
  await page.getByTestId("insert").click();
  const original = await snapshot(1);
  console.log("PASS oversized paste rejected and the next edit succeeded");
  assert.ok(original.selection);
  await canvas.focus();
  const mod = process.platform === "darwin" ? "Meta" : "Control";
  await page.keyboard.press(mod + "+c");
  await page.waitForFunction(async () =>
    (await navigator.clipboard.read()).some(item => item.types.includes("text/html")));
  const clipboard = await page.evaluate(async () => {
    const item = (await navigator.clipboard.read())[0];
    const representations = await Promise.all(item.types.map(async type => [type, await (await item.getType(type)).text()]));
    return Object.fromEntries(representations);
  });
  assert.match(clipboard["text/html"], /figmeta/);
  assert.ok(clipboard["text/plain"]);
  assert.equal(await paste(canvas, clipboard), true);
  const pasted = await snapshot(2);
  assert.equal(pasted.children.split(",").length, 2);
  assert.equal(pasted.undo, "Paste");
  await page.keyboard.press(mod + "+z");
  assert.equal((await snapshot(3)).children, original.children);
  const field = page.locator('input[type="number"]').first();
  await field.focus();
  assert.equal(await paste(field, { "text/plain": "123" }), false);
  assert.equal((await snapshot(3)).children, original.children);
  await canvas.focus();
  await page.keyboard.press(mod + "+x");
  const cut = await snapshot(4);
  assert.equal(cut.children, "");
  assert.equal(cut.undo, "Cut");
  await page.keyboard.press(mod + "+z");
  assert.equal((await snapshot(5)).children, original.children);

  const png = await page.evaluate(() => {
    const image = document.createElement("canvas");
    image.width = 120;
    image.height = 80;
    const ctx = image.getContext("2d");
    ctx.fillStyle = "#7b53db";
    ctx.fillRect(0, 0, image.width, image.height);
    return image.toDataURL().split(",")[1];
  });
  const drop = (files) => canvas.evaluate((element, files) => {
    const dataTransfer = new DataTransfer();
    for (const { name, bytes, type } of files)
      dataTransfer.items.add(new File([Uint8Array.from(atob(bytes), c => c.charCodeAt(0))], name, { type }));
    const { left, top } = element.getBoundingClientRect();
    const clientX = Math.round(left + element.clientWidth / 2);
    const clientY = Math.round(top + element.clientHeight / 2);
    const ratio = devicePixelRatio;
    const expected = new DOMPoint((clientX - left) * ratio, (clientY - top) * ratio)
      .matrixTransform(element.getContext("2d").getTransform().inverse());
    const accepted = !element.dispatchEvent(new DragEvent("drop", {
      clientX, clientY, dataTransfer, bubbles: true, composed: true, cancelable: true,
    }));
    return { accepted, expected: [expected.x, expected.y] };
  }, files);
  const image = { name: "Probe.png", bytes: png, type: "image/png" };
  const { accepted, expected } = await drop([image, image]);
  assert.equal(accepted, true);
  const dropped = await snapshot(6);
  assert.equal(dropped.children.split(",").length, 2);
  assert.equal(dropped.undo, "Drop files");
  const actual = await Promise.all(["X", "Y"].map(async axis =>
    Number(await page.getByLabel(axis, { exact: true }).inputValue())));
  assert.ok(actual.every((value, i) => Math.abs(value - expected[i]) < 0.01),
    `Dropped at ${actual}; expected ${expected}`);
  console.log("PASS image drop follows the pointer in canvas coordinates");
  await page.keyboard.press(mod + "+z");
  assert.equal((await snapshot(7)).children, original.children);
  await page.keyboard.press(mod + "+Shift+z");
  assert.equal((await snapshot(8)).children, dropped.children);
  await page.screenshot({ path: proof, animations: "disabled" });
  console.log("PASS shipped Chromium canvas: clipboard HTML/text, paste/cut, image drop deduplication, one-step undo/redo, native-field bypass");

  const fixture = await readFile(source + "/tests/fixtures/gold-preview.fig");
  assert.equal((await drop([{ name: "Transfer fixture.fig", bytes: fixture.toString("base64") }])).accepted, true);
  await page.locator("#workspace-tabs").getByRole("button", { name: /^Transfer fixture\.fig/ }).waitFor();
  assert.notEqual((await snapshot(0)).page, original.page);
  assert.equal((await drop([{ name: "Transfer fixture.pen", bytes: "" }])).accepted, true);
  await page.locator('output[role="status"]').filter({ hasText: "Transfer fixture.pen" }).waitFor();
  await snapshot(0);
  assert.deepEqual(errors, []);
  console.log("PASS shipped Chromium canvas: deferred .fig opened a tab; .pen reached the FIG-only opener");

  await page.evaluate(() => { window.holdTransfer = true; });
  assert.equal((await drop([image])).accepted, true);
  await page.waitForFunction(() => window.pendingTransfer);
  await page.getByTestId("close").click();
  assert.equal((await snapshot(8)).children, dropped.children);
  assert.equal(await page.locator("#workspace-tabs").getByRole("button", { name: /^Transfer fixture\.fig/ }).count(), 0);
  assert.deepEqual(errors, []);
  console.log("PASS shipped Chromium canvas: tab close cancels a pending worker transfer");
} finally {
  await browser.close();
  server.close();
}
