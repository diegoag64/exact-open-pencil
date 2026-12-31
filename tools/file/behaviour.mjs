import assert from "node:assert/strict";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, resolve } from "node:path";

const [source, dist, capture] = process.argv.slice(2);
const { chromium, webkit, expect } = await import(source + "/node_modules/@playwright/test/index.mjs");
const mime = { ".html": "text/html", ".mjs": "text/javascript", ".js": "text/javascript",
  ".wasm": "application/wasm", ".ttf": "font/ttf", ".woff2": "font/woff2" };
const server = createServer(async (request, response) => {
  const pathname = new URL(request.url, "http://localhost").pathname;
  const path = resolve(dist, "." + (pathname === "/" ? "/index.html" : pathname));
  try {
    if (!path.startsWith(dist + "/")) throw Error("outside site");
    const bytes = await readFile(path);
    response.writeHead(200, { "Content-Type": mime[extname(path)] ?? "application/octet-stream" }).end(bytes);
  } catch {
    response.writeHead(404).end();
  }
});
server.listen(0, "127.0.0.1");
await once(server, "listening");
const origin = "http://127.0.0.1:" + server.address().port;

async function check(browser, name) {
  const context = await browser.launchPersistentContext(capture + "/" + name + "-profile", {
    viewport: { width: 1440, height: 900 }, locale: "en-US", deviceScaleFactor: 1,
    acceptDownloads: true, headless: true,
  });
  try {
    const [page] = context.pages();
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    page.setDefaultTimeout(8000);
    await context.route("**/*", route =>
      new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
    await context.addInitScript(() => localStorage.setItem("pencil.welcome.v1", "done"));
    await page.goto(origin);
    async function open(path) {
      const chooser = page.waitForEvent("filechooser");
      await page.getByTestId("open").click();
      await (await chooser).setFiles(capture + "/" + path + ".fig");
    }
    async function saveCopy(suffix) {
      const link = page.getByRole("link", { name: "Download FIG" });
      const previous = await link.isVisible() ? await link.getAttribute("href") : null;
      await page.getByTestId("save").click();
      await expect(page.getByText("Copy saved · revision 0", { exact: true })).toBeVisible();
      if (previous) await expect(link).not.toHaveAttribute("href", previous);
      const download = page.waitForEvent("download");
      await link.click();
      await (await download).saveAs(capture + "/" + name + "-" + suffix + ".fig");
    }
    const board = page.locator('[data-page][data-revision][aria-busy="false"]:visible');
    const state = () => board.evaluate(({ dataset: { revision, dirty, undo, redo, children, selection } }) =>
      ({ revision, dirty, undo, redo, children, selection }));
    const stage = page.locator(".layers button").filter({ hasText: "Interaction stage" });
    const preview = page.getByRole("button", { name: "Preview interactions", exact: true });
    const stop = page.getByRole("button", { name: "End interaction preview", exact: true });
    const overlay = page.locator(".behaviour-overlay:visible");
    const button = overlay.getByRole("button").first();
    const disabled = overlay.getByRole("button").nth(1);
    const first = overlay.getByRole("switch").first();
    const second = overlay.getByRole("switch").nth(1);
    const canvas = page.getByLabel("Drawing", { exact: true });
    const tab = name === "webkit" ? "Alt+Tab" : "Tab";
    const pixel = point => canvas.evaluate((c, { x, y }) => {
      const rect = c.getBoundingClientRect();
      return Array.from(c.getContext("2d").getImageData(
        Math.floor((x - rect.left) * c.width / rect.width),
        Math.floor((y - rect.top) * c.height / rect.height), 1, 1).data).slice(0, 3);
    }, point);
    async function center(control) {
      const { x, y, width, height } = await control.boundingBox();
      return { x: x + width / 2, y: y + height / 2 };
    }
    async function color(point, rgb, description) {
      await expect.poll(async () => (await pixel(point)).map((channel, i) => Math.abs(channel - rgb[i])),
        { message: name + " " + description }).toEqual([0, 0, 0]);
    }
    await open("behaviours");
    await board.waitFor();
    await stage.click();
    await expect(stage).toHaveAttribute("aria-pressed", "true");
    await expect(preview, "selected root exposes interaction preview").toBeVisible();
    const before = await state();
    assert.equal(before.revision, "0");
    assert.equal(before.dirty, "false");
    await saveCopy("before");
    await preview.click();
    await expect(overlay).toBeFocused();
    await expect(overlay.getByRole("button")).toHaveCount(2);
    await expect(overlay.getByRole("switch")).toHaveCount(2);
    await expect(disabled).toBeDisabled();
    await expect(first).toHaveAttribute("aria-checked", "false");
    await expect(second).toHaveAttribute("aria-checked", "false");
    const buttonPoint = await center(button);
    const switchPoint = await center(first);
    await color(buttonPoint, [48, 80, 180], "Button rest");
    await page.keyboard.press(tab);
    await expect(button, name + " first preview tab stop").toBeFocused();
    await color(buttonPoint, [220, 100, 40], "Button keyboard focus");
    await page.keyboard.press(tab);
    await expect(first, name + " keyboard traversal skips the disabled Button").toBeFocused();
    await button.hover();
    await color(buttonPoint, [40, 140, 220], "Button hover");
    await page.mouse.down();
    await color(buttonPoint, [130, 60, 180], "Button pressed");
    await page.mouse.up();
    await color(buttonPoint, [40, 140, 220], "Button release");
    const disabledPoint = await center(disabled);
    await page.mouse.click(disabledPoint.x, disabledPoint.y);
    await color(disabledPoint, [110, 110, 110], "disabled Button");
    await color(buttonPoint, [48, 80, 180], "Button pointer exit");
    await first.click();
    await first.focus();
    await expect(first).toHaveAttribute("aria-checked", "true");
    await color(switchPoint, [30, 175, 112], "Switch on");
    await expect(second).toHaveAttribute("aria-checked", "false");
    await color(await center(second), [90, 100, 114], "untouched Switch off");
    await page.keyboard.press("Space");
    await expect(first).toHaveAttribute("aria-checked", "false");
    await color(switchPoint, [90, 100, 114], "Switch off");
    await page.keyboard.press("Enter");
    await expect(first).toHaveAttribute("aria-checked", "true");
    await color(switchPoint, [30, 175, 112], "Switch on after Enter");
    await page.keyboard.press("Shift+" + tab);
    await expect(button, name + " reverse preview tab stop").toBeFocused();
    await color(buttonPoint, [220, 100, 40], "keyboard focus and disabled tab skip");
    assert.deepEqual(await state(), before, "active preview must not edit the workspace");
    await page.screenshot({ path: capture + "/" + name + "-preview.png" });
    await saveCopy("after");
    await expect(first).toHaveAttribute("aria-checked", "true");
    await overlay.focus();
    await page.keyboard.press("Escape");
    await expect(stop).toHaveCount(0);
    await expect(preview).toBeFocused();
    assert.deepEqual(await state(), before, "Escape restores the editing workspace");
    await preview.click();
    await expect(first).toHaveAttribute("aria-checked", "false");
    await page.keyboard.press("Escape");
    await open(name + "-after");
    await expect(page.getByTestId("document")).toContainText(name + "-after.fig");
    await board.waitFor();
    await expect(stage).toHaveAttribute("aria-pressed", "false");
    await stage.click();
    await preview.click();
    await expect(first).toHaveAttribute("aria-checked", "false");
    await expect(second).toHaveAttribute("aria-checked", "false");
    assert.deepEqual(errors, [], name + " uncaught browser errors");
    console.log("PASS", name, "Button pixels and focus, nested Switch pointer/Space/Enter, Escape, reset and FIG reopen");
  } finally {
    await context.close();
  }
}

try {
  await check(chromium, "chromium");
  await check(webkit, "webkit");
} finally {
  server.close();
}
