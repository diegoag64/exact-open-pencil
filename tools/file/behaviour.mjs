import assert from "node:assert/strict";
import { once } from "node:events";
import { readFile, writeFile } from "node:fs/promises";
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
    await context.addInitScript(() => {
      localStorage.setItem("pencil.welcome.v1", "done");
      window.behaviourSamples = 0;
      const post = Worker.prototype.postMessage;
      Worker.prototype.postMessage = function (message, ...args) {
        if (message?.op === "sampleBehaviour") window.behaviourSamples++;
        return post.call(this, message, ...args);
      };
    });
    await page.clock.install();
    await page.goto(origin);
    async function open(path) {
      const chooser = page.waitForEvent("filechooser");
      await page.getByTestId("open").click();
      await (await chooser).setFiles(capture + "/" + path + ".fig");
    }
    async function saveCopy(suffix, openContent) {
      const link = page.getByRole("link", { name: "Download FIG" });
      const previous = await link.isVisible() ? await link.getAttribute("href") : null;
      const save = page.getByTestId("save");
      // Activate Save Copy without moving focus or dismissing the overlay on pointerdown.
      if (openContent) await save.dispatchEvent("click");
      else await save.click();
      await expect(page.getByText("Copy saved · revision 0", { exact: true })).toBeVisible();
      if (previous) await expect(link).not.toHaveAttribute("href", previous);
      if (openContent) await expect(openContent).toBeVisible();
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
    const samples = () => page.evaluate(() => window.behaviourSamples);
    assert.equal(await samples(), 0, "instant previews do not sample animation frames");
    console.log("PASS", name, "Button pixels and focus, nested Switch pointer/Space/Enter, Escape, reset and FIG reopen");

    await page.keyboard.press("Escape");
    await open("transition");
    await expect(page.getByTestId("document")).toContainText("transition.fig");
    await board.waitFor();
    await page.locator(".layers button").filter({ hasText: "Transition stage" }).click();
    const authored = await state();
    await saveCopy("timed-before");
    await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000));
    await preview.click();
    await expect(first).toHaveAttribute("aria-checked", "false");
    const point = await center(first);
    const { x, y, width, height } = await first.boundingBox();
    const background = await pixel({ x: Math.round(x + width / 8), y: point.y });
    const opacityRGB = opacity => background.map(channel => Math.round(channel * (1 - opacity)));
    const start = opacityRGB(0.25), middle = opacityRGB(0.763482), end = [0, 0, 0];
    const strip = await page.evaluateHandle(() => Object.assign(document.createElement("canvas"), { width: 616, height: 92 }));
    async function captureFrame(index, label) {
      await canvas.evaluate((c, { x, y, width, height, index, label, strip }) => {
        const box = c.getBoundingClientRect();
        const sx = c.width / box.width, sy = c.height / box.height;
        const ctx = strip.getContext("2d");
        const left = index * 104;
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(left, 0, 96, 92);
        ctx.drawImage(c, (x - box.left) * sx, (y - box.top) * sy, width * sx, height * sy, left, 0, 96, 72);
        ctx.fillStyle = "#111111";
        ctx.font = "12px sans-serif";
        ctx.fillText(label, left + 8, 86);
      }, { x, y, width, height, index, label, strip });
    }
    await color(point, start, "authored off opacity");
    await page.clock.fastForward(1000);
    assert.equal(await samples(), 0, "an idle authored transition does not sample animation frames");
    await first.press("Space");
    await expect(first).toHaveAttribute("aria-checked", "true");
    await color(point, start, "timed trigger must keep start opacity");
    await captureFrame(0, "Start · 0 ms");
    await page.clock.fastForward(200);
    await expect.poll(async () => (await pixel(point)).every((channel, i) => Math.abs(channel - middle[i]) <= 8),
      { message: name + " eased midpoint pixel" }).toBe(true);
    const midpoint = await pixel(point);
    await captureFrame(1, "Mid · 200 ms");
    assert.deepEqual(await state(), authored, "mid-transition rendering must not edit the workspace");
    await saveCopy("timed-midpoint");
    await page.clock.fastForward(240);
    await color(point, end, "transition settles");
    await captureFrame(2, "End · 400 ms");
    const settledCount = await samples();
    await page.clock.fastForward(1000);
    assert.equal(await samples(), settledCount, "settled preview stops sampling");
    await first.press("Enter");
    await expect(first).toHaveAttribute("aria-checked", "false");
    await color(point, end, "reverse starts at the on opacity");
    await page.keyboard.press("Escape");
    await expect(preview).toBeFocused();
    const cancelledCount = await samples();
    await page.clock.fastForward(1000);
    assert.equal(await samples(), cancelledCount, "ending a transition cancels sampling");
    assert.deepEqual(await state(), authored, "timed playback and cancellation do not edit the workspace");

    await preview.click();
    await expect(first).toHaveAttribute("aria-checked", "false");
    await first.press("Space");
    await expect(first).toHaveAttribute("aria-checked", "true");
    await page.clock.fastForward(200);
    await expect.poll(async () => (await pixel(point)).every((channel, i) => Math.abs(channel - middle[i]) <= 8),
      { message: name + " forward pixel before reversal" }).toBe(true);
    const beforeReverse = await pixel(point);
    await captureFrame(3, "Before reverse");
    await first.press("Enter");
    await expect(first).toHaveAttribute("aria-checked", "false");
    await color(point, beforeReverse, "reversal starts without a pixel jump");
    await captureFrame(4, "After reverse");
    await page.clock.fastForward(100);
    const reverseMiddle = opacityRGB(0.492167);
    await expect.poll(async () => (await pixel(point)).every((channel, i) => Math.abs(channel - reverseMiddle[i]) <= 8),
      { message: name + " eased return pixel" }).toBe(true);
    await saveCopy("timed-reversing");
    await page.clock.fastForward(200);
    await color(point, start, "shortened reverse settles at authored off opacity");
    await captureFrame(5, "Reverse settled");
    const reversedCount = await samples();
    await page.clock.fastForward(1000);
    assert.equal(await samples(), reversedCount, "settled reversal stops sampling");
    assert.deepEqual(await state(), authored, "reversing playback does not edit the workspace");
    const png = await strip.evaluate(c => c.toDataURL());
    await strip.dispose();
    await writeFile(capture + "/" + name + "-transition.png", Buffer.from(png.split(",")[1], "base64"));
    assert.deepEqual(errors, [], name + " uncaught browser errors");
    console.log("PASS", name, "timed Switch pixels", start.join(","), midpoint.join(","), end.join(","),
      "and no idle, settled or cancelled sampling");
    console.log("PASS", name, "mid-flight reversal pixel", beforeReverse.join(","), "stays continuous and returns to", start.join(","));

    await page.keyboard.press("Escape");
    await open("tooltip");
    await expect(page.getByTestId("document")).toContainText("tooltip.fig");
    await board.waitFor();
    await page.locator(".layers button").filter({ hasText: "Tooltip stage" }).click();
    await expect(preview, "Tooltip alone enables preview").toBeVisible();
    const initial = await state();
    await preview.click();
    const trigger = overlay.getByRole("button", { name: "Export" });
    const tip = overlay.getByRole("tooltip");
    await expect(trigger).toHaveAttribute("aria-expanded", "false");
    const box = await trigger.boundingBox();
    const unit = box.width / 120;
    const sample = { x: box.x - 15 * unit, y: box.y - 35 * unit };
    const closed = [245, 247, 255];
    await color(sample, closed, "hidden tooltip");
    await trigger.hover();
    await page.clock.fastForward(299);
    await expect(tip).toHaveCount(0);
    await page.mouse.move(0, 0);
    await page.clock.fastForward(500);
    await expect(trigger).toHaveAttribute("aria-expanded", "false");
    await trigger.hover();
    await page.clock.fastForward(300);
    await expect(trigger).toHaveAttribute("aria-expanded", "true");
    await expect(trigger).toHaveAccessibleDescription("Save a local copy");
    await expect(tip).toBeVisible();
    await color(sample, [28, 35, 60], "revealed tooltip");
    if (name === "chromium" && process.env.BEHAVIOUR_TOOLTIP_SCREENSHOT)
      await page.screenshot({ path: process.env.BEHAVIOUR_TOOLTIP_SCREENSHOT });
    await page.keyboard.press("Escape");
    await expect(trigger).toHaveAttribute("aria-expanded", "false");
    await expect(trigger).toHaveAccessibleDescription("");
    await color(sample, closed, "Escape dismisses only the tooltip");
    await page.mouse.move(0, 0);
    await page.keyboard.press(tab);
    await expect(trigger).toBeFocused();
    await expect(tip).toBeVisible();
    await trigger.hover();
    await page.mouse.move(0, 0);
    await expect(tip).toBeVisible();
    await overlay.focus();
    await expect(tip).toHaveCount(0);
    await trigger.hover();
    await page.clock.fastForward(300);
    await expect(tip).toBeVisible();
    await page.mouse.move(0, 0);
    await color(sample, closed, "pointer exit closes unfocused tooltip");
    await trigger.focus();
    await expect(tip).toBeVisible();
    assert.deepEqual(await state(), initial, "Tooltip playback leaves editing state alone");
    await saveCopy("tooltip", tip);
    await expect(tip, "outside press dismisses Tooltip").toHaveCount(0);
    await overlay.focus();
    await page.keyboard.press("Escape");
    await expect(preview).toBeFocused();
    assert.deepEqual(await state(), initial);
    async function nestedPreview(state) {
      await open(state + "-tooltip");
      await expect(page.getByTestId("document")).toContainText(state + "-tooltip.fig");
      await board.waitFor();
      await page.locator(".layers button").filter({ hasText: "Tooltip stage" }).click();
      await preview.click();
      await expect(overlay.getByRole("button").first()).toBeVisible();
    }
    await nestedPreview("enabled");
    const nested = overlay.getByRole("button");
    await expect(nested, "trigger frame leaves its role to the nested Button").toHaveCount(1);
    await page.keyboard.press(tab);
    await expect(nested).toBeFocused();
    await expect(nested).toHaveAccessibleDescription("Save a local copy");
    await nested.hover();
    await color(await center(nested), [40, 140, 220], "nested Button hover remains active");
    await page.keyboard.press("Escape");
    await expect(nested).toHaveAttribute("aria-expanded", "false");
    await page.keyboard.press("Escape");
    await nestedPreview("disabled");
    await expect(overlay.locator("button:disabled")).toHaveCount(1);
    await page.keyboard.press(tab);
    const fallback = overlay.locator("button:enabled");
    await expect(fallback, "enabled Tooltip around a disabled Button remains reachable").toBeFocused();
    await expect(fallback).toHaveAccessibleDescription("Save a local copy");
    await expect(overlay.locator("button:disabled")).toBeDisabled();
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await nestedPreview("moved");
    const share = overlay.getByRole("button", { name: "Share", exact: true });
    await share.focus();
    await share.hover();
    await page.clock.fastForward(300);
    await color(await center(share), [40, 140, 220], "unrelated Button still responds to hover");
    await expect(share).toHaveAccessibleDescription("");
    await expect(tip).toHaveCount(0);
    await trigger.hover({ position: { x: 3, y: 10 } });
    await share.focus();
    await expect(share).toBeFocused();
    await page.clock.fastForward(300);
    await expect(share).toHaveAccessibleDescription("Save a local copy");
    await share.hover();
    await color(await center(share), [40, 140, 220], "Open trigger Button retains hover");
    await expect(tip).toBeVisible();
    const shareCenter = await center(share);
    await page.mouse.move(0, 0);
    await color(shareCenter, [48, 80, 180], "pointer exit leaves the focused Button in the Open trigger");
    await expect(share).toBeFocused();
    await expect(tip, "focus on a Button joining the trigger holds the Tooltip").toBeVisible();
    await expect(nested, "the Open trigger delegates its tab stop to Share").toHaveCount(1);
    await overlay.focus();
    await expect(tip).toHaveCount(0);
    await expect(share).toHaveAccessibleDescription("");
    await page.keyboard.press("Escape");
    await nestedPreview("leaving");
    await share.focus();
    await expect(tip).toBeVisible();
    await expect(share).toBeFocused();
    await overlay.focus();
    await expect(tip, "a Button leaving the trigger still releases focus").toHaveCount(0);
    await page.keyboard.press("Escape");
    await nestedPreview("offscreen");
    await expect(overlay.locator('button[aria-label="Share"][hidden]')).toHaveCount(1);
    await nested.hover();
    await page.clock.fastForward(300);
    await expect(tip).toBeVisible();
    await page.keyboard.press(tab);
    await expect(nested, "offscreen Button leaves the visible trigger reachable").toBeFocused();
    await expect(nested).toHaveAccessibleDescription("Save a local copy");
    assert.deepEqual(errors, [], name + " uncaught Tooltip errors");
    console.log("PASS", name, "Tooltip hover delay, focus hold, description, Escape, pixels and Save Copy");
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");

    async function selectPopover(file) {
      await open(file);
      await expect(page.getByTestId("document")).toContainText(file + ".fig");
      await board.waitFor();
      await page.locator(".layers button").filter({ hasText: "Popover stage" }).click();
      await expect(page.locator("strong#name")).toHaveText("Popover stage");
    }
    async function popoverPreview(file) {
      await selectPopover(file);
      await expect(preview, "Popover alone enables preview").toBeVisible();
      const baseline = await state();
      await preview.click();
      const panelOnly = file === "panel-only-popover" || file === "overflow-popover";
      await expect(overlay.getByRole("button")).toHaveCount(panelOnly ? 0 : 1);
      return baseline;
    }
    const settings = overlay.getByRole("button", { name: "Settings" });
    const wifi = overlay.getByRole("switch", { name: "Wi-Fi" });
    const popoverState = await popoverPreview("popover");
    await expect(settings).toHaveAttribute("aria-haspopup", "dialog");
    await settings.hover();
    await page.clock.fastForward(500);
    await page.keyboard.press(tab);
    await expect(settings).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect(settings).toHaveAttribute("aria-expanded", "false");
    await expect(wifi).toHaveCount(0);
    const rect = await settings.boundingBox();
    const scale = rect.width / 144;
    const panel = { x: rect.x - 22 * scale, y: rect.y + 90 * scale };
    await color(panel, closed, "Popover closed");
    await page.keyboard.press("Enter");
    await expect(settings).toHaveAttribute("aria-expanded", "true");
    await expect(wifi).toHaveAttribute("aria-checked", "false");
    await color(panel, [28, 35, 60], "Popover reveals content");
    await page.keyboard.press(tab);
    await expect(wifi).toBeFocused();
    await page.keyboard.press("Space");
    await expect(wifi).toHaveAttribute("aria-checked", "true");
    const wifiBox = await wifi.boundingBox();
    const indicator = { x: wifiBox.x + 12 * scale, y: wifiBox.y + 24 * scale };
    await color(indicator, [30, 175, 112], "open-only Switch is on");
    if (name === "chromium" && process.env.BEHAVIOUR_POPOVER_SCREENSHOT)
      await page.screenshot({ path: process.env.BEHAVIOUR_POPOVER_SCREENSHOT });
    await page.keyboard.press("Escape");
    await expect(settings).toHaveAttribute("aria-expanded", "false");
    await expect(settings, "Escape returns focus from open content").toBeFocused();
    await expect(wifi).toHaveCount(0);
    await color(panel, closed, "Escape dismisses only the Popover");
    await page.keyboard.press("Space");
    await expect(wifi).toHaveAttribute("aria-checked", "true");
    await wifi.click();
    await expect(wifi).toHaveAttribute("aria-checked", "false");
    await page.mouse.click(panel.x, panel.y);
    await color(indicator, [90, 100, 114], "inside press keeps content interactive");
    await settings.click();
    await expect(settings).toHaveAttribute("aria-expanded", "false");
    await settings.click();
    await expect(wifi).toBeVisible();
    await page.mouse.click(rect.x - 90 * scale, rect.y + 24 * scale);
    await expect(settings, "outside press dismisses Popover").toHaveAttribute("aria-expanded", "false");
    await color(panel, closed, "outside dismissal clears the panel");
    await settings.click();
    await wifi.click();
    await expect(wifi).toHaveAttribute("aria-checked", "true");
    await page.keyboard.press("Escape");
    await expect(wifi, "Escape after a pointer activation closes the panel").toHaveCount(0);
    await settings.click();
    await expect(wifi).toHaveAttribute("aria-checked", "true");
    await page.keyboard.press("Escape");
    await expect(settings, "Escape after a trigger click dismisses the Popover").toHaveAttribute("aria-expanded", "false");
    await settings.click();
    await expect(wifi).toHaveAttribute("aria-checked", "true");
    assert.deepEqual(await state(), popoverState, "Popover playback leaves editing state alone");
    await saveCopy("popover", wifi);
    await expect(wifi).toHaveCount(0);
    await overlay.focus();
    await page.keyboard.press("Escape");
    await expect(preview).toBeFocused();
    assert.deepEqual(await state(), popoverState);
    await preview.click();
    await settings.click();
    await expect(wifi, "new playback resets the Switch").toHaveAttribute("aria-checked", "false");
    await stop.click();
    for (const fixture of ["open-popover", "unbound-popover"]) {
      await popoverPreview(fixture);
      await expect(wifi).toBeVisible();
      await wifi.focus();
      await page.keyboard.press("Escape");
      await expect(wifi).toHaveCount(0);
      await expect(settings, fixture + " returns focus to its closed trigger").toBeFocused();
      await page.keyboard.press("Enter");
      await expect(wifi).toBeVisible();
      await stop.click();
    }
    for (const fixture of ["replacement-popover", "panel-only-popover"]) {
      await popoverPreview(fixture);
      if (fixture === "replacement-popover") await settings.click();
      await expect(wifi).toBeVisible();
      await expect(settings).toHaveCount(0);
      await wifi.focus();
      await page.keyboard.press("Escape");
      await expect(settings, fixture + " dismisses before exiting preview").toBeFocused();
      await page.keyboard.press("Enter");
      await expect(wifi).toBeVisible();
      await page.mouse.click(rect.x - 90 * scale, rect.y + 24 * scale);
      await expect(settings).toHaveAttribute("aria-expanded", "false");
      await stop.click();
    }
    await popoverPreview("overflow-popover");
    await expect(overlay.getByRole("group")).toHaveCount(0);
    await expect(wifi).toBeVisible();
    await turnOnWifi();
    await page.mouse.click(rect.x - 90 * scale, rect.y + 24 * scale);
    await expect(wifi, "outside press dismisses overflowing panel content").toHaveCount(0);
    await expect(settings).toHaveAttribute("aria-expanded", "false");
    await stop.click();
    await selectPopover("unreachable-popover");
    await expect(preview, "an unreachable panel cannot enable preview").toHaveCount(0);
    await popoverPreview("nested-popover");
    await page.keyboard.press(tab);
    await expect(settings).toBeFocused();
    const nestedRect = await settings.boundingBox();
    const padding = { x: nestedRect.x - nestedRect.width / 8, y: nestedRect.y + nestedRect.height / 2 };
    await color(padding, [220, 100, 40], "Popover focus through nested Button");
    await page.keyboard.press("Enter");
    await expect(wifi).toBeVisible();
    await page.keyboard.press(tab);
    await expect(wifi, "Tab enters open content before the following sibling").toBeFocused();
    await page.keyboard.press(tab);
    await expect(overlay.getByRole("switch", { name: "Sibling" })).toBeFocused();
    await page.keyboard.press("Shift+" + tab);
    await expect(wifi).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(settings, "Escape returns to the nested Button").toBeFocused();
    await expect(settings).toHaveAttribute("aria-expanded", "false");
    await overlay.focus();
    await settings.hover();
    await color(padding, [20, 160, 110], "Popover hover through nested Button");
    await page.mouse.down();
    await color(padding, [130, 60, 180], "Popover press through nested Button");
    await page.mouse.up();
    await expect(wifi).toBeVisible();
    const sibling = overlay.getByRole("switch", { name: "Sibling" });
    const topSwitch = await wifi.boundingBox();
    assert.deepEqual(topSwitch, await sibling.boundingBox());
    const overlap = { x: topSwitch.x + topSwitch.width / 8, y: topSwitch.y + topSwitch.height / 2 };
    await color(overlap, [90, 100, 114], "first-on-top paints Wi-Fi above Sibling");
    await page.mouse.click(overlap.x, overlap.y);
    await expect(wifi, "the painted Switch receives the press").toHaveAttribute("aria-checked", "true");
    await expect(sibling).toHaveAttribute("aria-checked", "true");
    await page.mouse.click(padding.x, padding.y);
    await expect(settings, "padding belongs to the trigger frame").toHaveAttribute("aria-expanded", "false");
    await stop.click();

    const account = overlay.getByRole("button", { name: "Account" });
    async function turnOnWifi() {
      await expect(wifi).toHaveAttribute("aria-checked", "false");
      const box = await wifi.boundingBox();
      const point = { x: box.x + box.width / 8, y: box.y + box.height / 2 };
      await color(point, [90, 100, 114], "Wi-Fi starts off");
      await wifi.click();
      await expect(wifi).toHaveAttribute("aria-checked", "true");
      await color(point, [30, 175, 112], "Wi-Fi turns on");
    }
    const replaced = await popoverPreview("replaced-child-popover");
    await account.click();
    await expect(account).toHaveAttribute("aria-expanded", "true");
    await expect(wifi, "a frame replacing an unplayable Popover exposes its Switch").toBeVisible();
    await turnOnWifi();
    await page.keyboard.press("Escape");
    await expect(account).toHaveAttribute("aria-expanded", "false");
    await account.click();
    await expect(wifi).toHaveAttribute("aria-checked", "true");
    assert.deepEqual(await state(), replaced);
    await stop.click();

    const stacked = await popoverPreview("stacked-popover");
    await expect(settings).toHaveCount(0);
    await account.click();
    await expect(settings, "opening Account preserves the hidden child's authored state")
      .toHaveAttribute("aria-expanded", "true");
    await turnOnWifi();
    await wifi.focus();
    if (name === "chromium" && process.env.BEHAVIOUR_STACKED_SCREENSHOT)
      await page.screenshot({ path: process.env.BEHAVIOUR_STACKED_SCREENSHOT });
    await page.keyboard.press("Escape");
    await expect(settings).toBeFocused();
    await expect(settings).toHaveAttribute("aria-expanded", "false");
    await expect(account).toHaveAttribute("aria-expanded", "true");
    await page.keyboard.press("Escape");
    await expect(account).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(settings, "explicit dismissal survives reopening the parent").toHaveAttribute("aria-expanded", "false");
    await settings.click();
    await expect(wifi).toHaveAttribute("aria-checked", "true");
    assert.deepEqual(await state(), stacked);
    await saveCopy("stacked-popover", wifi);
    await expect(account).toHaveAttribute("aria-expanded", "false");
    await account.click();
    await expect(settings, "outside press also dismisses the visible child").toHaveAttribute("aria-expanded", "false");
    assert.deepEqual(errors, [], name + " uncaught Popover errors");
    console.log("PASS", name, "Popover trigger, nested Button, replacement frame, stacked dismissal, pixels and FIG copy");
    await stop.click();

    const launch = overlay.getByRole("button", { name: "Connections" });
    const dialog = page.getByRole("dialog", { name: "Network" });
    const bluetooth = dialog.getByRole("switch", { name: "Bluetooth" });
    const behind = overlay.getByRole("switch", { name: "Behind" });
    async function startDialog(file) {
      await open(file);
      await expect(page.getByTestId("document")).toContainText(file + ".fig");
      await board.waitFor();
      await page.locator(".layers button").filter({ hasText: "Dialog stage" }).click();
      await expect(page.locator("strong#name")).toHaveText("Dialog stage");
      await expect(preview, "Dialog alone enables preview").toBeVisible();
      const baseline = await state();
      await preview.click();
      await expect(launch).toHaveAttribute("aria-haspopup", "dialog");
      return baseline;
    }
    await startDialog("empty-dialog");
    await launch.click();
    await expect(dialog, "no tabbable children, so focus the dialog").toBeFocused();
    await page.keyboard.press(tab);
    await expect(dialog).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(launch).toBeFocused();
    await stop.click();

    const dialogState = await startDialog("dialog");
    const launchBox = await launch.boundingBox();
    const zoom = launchBox.width / 144;
    const at = (x, y) => ({ x: launchBox.x + x * zoom, y: launchBox.y + y * zoom });
    const dim = at(-164, 60);
    const outsideRoot = at(-164, 330);
    const panelOverlap = at(-80, 170);
    const backdropPress = await center(behind);
    await color(dim, closed, "undimmed root");
    const outsideColor = await pixel(outsideRoot);
    await launch.focus();
    await page.keyboard.press("Enter");
    await expect(dialog).toHaveAttribute("aria-modal", "true");
    await expect(dialog).toHaveAccessibleDescription("Choose your connections");
    await expect(wifi).toBeFocused();
    await expect(behind).toHaveAttribute("inert", "");
    await behind.evaluate(button => button.focus());
    await expect(wifi).toBeFocused();
    await color(dim, [122, 123, 127], "half-black backdrop");
    await color(panelOverlap, [28, 35, 60], "panel above sibling and backdrop");
    await color(outsideRoot, outsideColor, "outside selected frame");
    await page.keyboard.press("Shift+Tab");
    await expect(bluetooth).toBeFocused();
    await page.keyboard.press(tab);
    await expect(wifi).toBeFocused();
    await stop.focus();
    await expect(wifi, "focus cannot leave the panel").toBeFocused();
    await page.keyboard.press("Space");
    await expect(wifi).toHaveAttribute("aria-checked", "true");
    const toggleBox = await wifi.boundingBox();
    await color({ x: toggleBox.x + 12 * zoom, y: toggleBox.y + 24 * zoom }, [30, 175, 112], "Dialog Wi-Fi on");
    if (name === "chromium" && process.env.BEHAVIOUR_DIALOG_SCREENSHOT)
      await page.screenshot({ path: process.env.BEHAVIOUR_DIALOG_SCREENSHOT });
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(launch).toBeFocused();
    await color(dim, closed, "Escape clears backdrop");
    await launch.click();
    await expect(wifi).toHaveAttribute("aria-checked", "true");
    await page.mouse.click(backdropPress.x, backdropPress.y);
    await expect(launch, "backdrop dismisses to trigger").toBeFocused();
    await expect(behind, "backdrop press did not reach sibling").toHaveAttribute("aria-checked", "false");
    await launch.click();
    await expect(wifi).toBeFocused();
    assert.deepEqual(await state(), dialogState);
    await saveCopy("dialog", wifi);
    await expect(dialog).toHaveCount(0);
    await stop.click();
    await preview.click();
    await launch.click();
    await expect(wifi).toHaveAttribute("aria-checked", "false");
    await stop.click();
    await expect(preview).toBeFocused();
    assert.deepEqual(await state(), dialogState);
    await popoverPreview("stacked-dialog");
    await account.click();
    await expect(overlay).toHaveAttribute("role", "dialog");
    await expect(settings).toBeFocused();
    await page.keyboard.press(tab);
    await expect(wifi).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(settings).toBeFocused();
    await expect(settings).toHaveAttribute("aria-expanded", "false");
    await expect(overlay).toHaveAttribute("role", "dialog");
    await page.keyboard.press("Escape");
    await expect(account).toBeFocused();
    await expect(account).toHaveAttribute("aria-expanded", "false");
    assert.deepEqual(errors, [], name + " uncaught Dialog errors");
    console.log("PASS", name, "Dialog name, description, focus loop, dismissal, layered pixels, reset and FIG copy");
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
