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
const mode = process.argv[4];
const source = resolve(".parity/source");
const { chromium, expect } = await import(pathToFileURL(source + "/node_modules/@playwright/test/index.mjs"));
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
  const mod = process.platform === "darwin" ? "Meta" : "Control";
  const png = (color, right = color) => page.evaluate(([color, right]) => {
    const image = document.createElement("canvas");
    image.width = 120;
    image.height = 80;
    const ctx = image.getContext("2d");
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, image.width / 2, image.height);
    ctx.fillStyle = right;
    ctx.fillRect(image.width / 2, 0, image.width / 2, image.height);
    return image.toDataURL().split(",")[1];
  }, [color, right]);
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
  const image = { name: "Probe.png", bytes: await png("#7b53db"), type: "image/png" };
  if (mode === "--replace-image") await verifyReplacement();
  else if (mode === "--crop-image") await verifyCrop();
  else await verifyTransfer();

  async function verifyTransfer() {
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
    await page.keyboard.press(mod + "+c");
    let clipboard;
    await expect(async () => {
      const representations = await page.evaluate(async () => {
        const item = (await navigator.clipboard.read()).find(item =>
          item.types.includes("text/html") && item.types.includes("text/plain"));
        if (!item) return {};
        const entries = await Promise.all(item.types.map(async type => [type, await (await item.getType(type)).text()]));
        return Object.fromEntries(entries);
      });
      assert.match(representations["text/html"], /figmeta/);
      assert.ok(representations["text/plain"]);
      clipboard = representations;
    }).toPass({ timeout: 10000 });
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
    console.log("PASS shipped Chromium canvas: clipboard HTML/text, paste/cut, image drop deduplication, one-step undo/redo, native-field bypass");
    await page.screenshot({ path: proof, animations: "disabled" });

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
  }

  async function verifyCrop() {
    const crop = page.getByRole("button", { name: "Crop image", exact: true });
    const apply = page.getByRole("button", { name: "Apply crop", exact: true });
    const left = page.getByRole("spinbutton", { name: "X (%)", exact: true });
    const width = page.getByRole("spinbutton", { name: "Width (%)", exact: true });
    assert.equal(await crop.isVisible(), false);
    await page.getByTestId("insert").click();
    const solid = await snapshot(1);
    assert.equal(await crop.isVisible(), false);
    const striped = { ...image, bytes: await png("#7b53db", "#18be65") };
    assert.equal((await drop([striped])).accepted, true);
    const dropped = await snapshot(2);
    const layerId = dropped.children.split(",").find(id => id !== solid.children);
    const select = async id => {
      await page.locator(`[data-layer="${id}"]`).click();
      await board.and(page.locator(`[data-selection="${id}"][aria-busy="false"]`)).waitFor();
    };
    await select(layerId);
    assert.equal(await crop.isVisible(), true, "Selected image must expose the crop editor");
    const pixelCounts = () => canvas.evaluate(element => {
      const { data } = element.getContext("2d").getImageData(0, 0, element.width, element.height);
      let purple = 0, green = 0;
      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] !== 255) continue;
        const r = data[i], g = data[i + 1], b = data[i + 2];
        if (r > 100 && r < 150 && g > 60 && g < 105 && b > 200) purple++;
        if (r < 50 && g > 165 && g < 215 && b > 75 && b < 130) green++;
      }
      return { purple, green };
    });
    const original = await pixelCounts();
    assert.ok(original.purple > 100 && original.green > 100);
    await crop.click();
    assert.equal(await left.inputValue(), "0");
    assert.equal(await width.inputValue(), "100");
    await left.fill("50");
    assert.equal(await apply.isDisabled(), true, "Crop must stay inside the source image");
    await width.fill("50");
    await width.press("Escape");
    assert.equal(await apply.isVisible(), false);
    await snapshot(2);
    assert.deepEqual(await pixelCounts(), original);
    await crop.click();
    await left.fill("50");
    await width.fill("50");
    await select(solid.children);
    assert.equal(await apply.isVisible(), false);
    assert.equal(await crop.isVisible(), false);
    await select(layerId);
    await crop.click();
    assert.equal(await left.inputValue(), "0", "Selection changes must discard the previous crop draft");
    assert.equal(await apply.isDisabled(), true, "An unchanged crop should not create history");
    await left.fill("50");
    await width.fill("50");
    await apply.click();
    const cropped = await snapshot(3);
    assert.equal(cropped.children, dropped.children);
    assert.equal(cropped.undo, "Crop image");
    const rightOnly = await pixelCounts();
    assert.equal(rightOnly.purple, 0);
    assert.ok(rightOnly.green > 1.8 * original.green);
    await crop.click();
    assert.equal(await left.inputValue(), "50");
    assert.equal(await width.inputValue(), "50");
    await page.screenshot({ path: proof, animations: "disabled" });
    await width.press("Escape");
    await canvas.focus();
    await page.keyboard.press(mod + "+z");
    assert.equal((await snapshot(4)).redo, "Crop image");
    assert.deepEqual(await pixelCounts(), original);
    await page.keyboard.press(mod + "+Shift+z");
    assert.equal((await snapshot(5)).undo, "Crop image");
    assert.deepEqual(await pixelCounts(), rightOnly);

    await crop.click();
    await left.fill("20");
    await width.fill("80");
    await apply.click();
    await snapshot(6);
    await page.getByTestId("save").click();
    await expect(board).toHaveAttribute("data-saved", "6");
    const pending = page.waitForEvent("download");
    await page.getByRole("link", { name: "Download FIG" }).click();
    const bytes = await readFile(await (await pending).path());
    const name = "Edge crop.fig";
    assert.equal((await drop([{ name, bytes: bytes.toString("base64") }])).accepted, true);
    await page.locator("#workspace-tabs").getByRole("button", { name: /^Edge crop\.fig/ }).waitFor();
    await snapshot(0);
    const imageRow = page.locator("[data-layer]").filter({ hasText: "Probe.png" });
    await select(await imageRow.getAttribute("data-layer"));
    await crop.click();
    assert.ok(Number(await left.inputValue()) + Number(await width.inputValue()) > 100,
      "The FIG round trip must reproduce edge overflow");
    const height = page.getByRole("spinbutton", { name: "Height (%)", exact: true });
    await height.fill("90");
    assert.equal(await apply.isEnabled(), true, "An unchanged FIG-rounded axis must not block a crop on the other axis");
    await apply.click();
    assert.equal((await snapshot(1)).undo, "Crop image");
    assert.deepEqual(errors, []);
    console.log("PASS shipped Chromium canvas: crop pixels, invalid bounds, cancel, selection change, one-step undo/redo and FIG round-trip edge");
  }

  async function verifyReplacement() {
    const replace = page.getByRole("button", { name: "Replace image", exact: true });
    assert.equal(await replace.isVisible(), false);
    await page.getByTestId("insert").click();
    const original = await snapshot(1);
    assert.equal(await replace.isVisible(), false);
    assert.equal((await drop([image])).accepted, true);
    const dropped = await snapshot(2);
    const layerId = dropped.children.split(",").find(id => id !== original.children);
    await page.locator(`[data-layer="${layerId}"]`).click();
    await board.and(page.locator(`[data-selection="${layerId}"][aria-busy="false"]`)).waitFor();
    const selected = await snapshot(2);
    assert.equal(selected.selection, layerId);
    assert.equal(await replace.isVisible(), true, "Selected image must expose the replacement picker");
    const status = page.locator('output[role="status"]');
    const openImagePicker = async () => {
      const chooser = page.waitForEvent("filechooser");
      await replace.click();
      return chooser;
    };
    const pixelCounts = () => canvas.evaluate(element => {
      const { data } = element.getContext("2d").getImageData(0, 0, element.width, element.height);
      let original = 0, replacement = 0;
      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] !== 255) continue;
        const r = data[i], g = data[i + 1], b = data[i + 2];
        if (r > 100 && r < 150 && g > 60 && g < 105 && b > 200) original++;
        if (r < 50 && g > 165 && g < 215 && b > 75 && b < 130) replacement++;
      }
      return { original, replacement };
    });
    const originalPixels = await pixelCounts();
    assert.ok(originalPixels.original > 100);
    assert.equal(originalPixels.replacement, 0);
    await (await openImagePicker()).setFiles([]);
    assert.deepEqual(await snapshot(2), selected);
    assert.deepEqual(await pixelCounts(), originalPixels);
    assert.equal(await status.evaluate(element => element.classList.contains("error")), false);
    for (const mimeType of ["text/plain", "image/png"]) {
      await (await openImagePicker()).setFiles({ name: "Invalid", mimeType, buffer: Buffer.from("not a PNG") });
      await status.and(page.locator(".error")).filter({ hasText: "The image could not be replaced." }).waitFor();
      assert.deepEqual(await snapshot(2), selected);
      assert.deepEqual(await pixelCounts(), originalPixels);
      await page.locator(`[data-layer="${layerId}"]`).click();
      await status.and(page.locator(":not(.error)")).waitFor();
      await snapshot(2);
  }
  await (await openImagePicker()).setFiles({ name: "Replacement.png", mimeType: "image/png",
    buffer: Buffer.from(await png("#18be65"), "base64") });
  const replaced = await snapshot(3);
  assert.equal(replaced.children, selected.children);
  assert.equal(replaced.undo, "Replace image");
  const replacedPixels = await pixelCounts();
  assert.equal(replacedPixels.original, 0);
  assert.ok(replacedPixels.replacement >= 0.98 * originalPixels.original);
  await page.screenshot({ path: proof, animations: "disabled" });
  await canvas.focus();
  await page.keyboard.press(mod + "+z");
  const restored = await snapshot(4);
  assert.equal(restored.children, selected.children);
  assert.equal(restored.redo, "Replace image");
  assert.deepEqual(await pixelCounts(), originalPixels);
  await page.locator(`[data-layer="${original.children}"]`).click();
  await board.and(page.locator(`[data-selection="${original.children}"][aria-busy="false"]`)).waitFor();
  assert.equal(await replace.isVisible(), false);
  assert.deepEqual(errors, []);
  console.log("PASS shipped Chromium canvas: image replacement pixels, cancel, invalid files and one-step undo");
  }
} finally {
  await browser.close();
  server.close();
}
