import assert from "node:assert/strict";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, resolve } from "node:path";

const [source, dist, capture, negative] = process.argv.slice(2);
const { chromium, expect } = await import(source + "/node_modules/@playwright/test/index.mjs");
const mime = { ".html": "text/html", ".mjs": "text/javascript", ".js": "text/javascript",
  ".wasm": "application/wasm", ".ttf": "font/ttf", ".woff2": "font/woff2" };
const server = createServer(async (req, res) => {
  const pathname = new URL(req.url, "http://localhost").pathname;
  const file = resolve(dist, "." + (pathname === "/" ? "/index.html" : pathname));
  try {
    if (!file.startsWith(dist + "/")) throw Error("outside site");
    const bytes = await readFile(file);
    res.writeHead(200, { "Content-Type": mime[extname(file)] ?? "application/octet-stream" }).end(bytes);
  } catch {
    res.writeHead(404).end();
  }
});
server.listen(0, "127.0.0.1");
await once(server, "listening");
const origin = "http://127.0.0.1:" + server.address().port;
let browser;
try {
  browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: "en-US", deviceScaleFactor: 1 });
  page.setDefaultTimeout(6000);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.route("**/*", route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  await page.addInitScript(() => localStorage.setItem("pencil.welcome.v1", "done"));
  await page.goto(origin);
  const chooser = page.waitForEvent("filechooser");
  await page.getByTestId("open").click();
  await (await chooser).setFiles(capture + "/motion.fig");
  const board = page.locator('[data-page][data-revision="0"][aria-busy="false"]');
  await board.waitFor();
  const layer = name => page.locator(".layers button").filter({ hasText: name });
  const stage = layer("Motion stage");
  await stage.click();
  await expect(stage).toHaveAttribute("aria-pressed", "true");
  const button = page.getByRole("button", { name: "Scrub motion" });
  await expect(button).toBeVisible();
  const canvas = page.getByLabel("Drawing", { exact: true });
  const resting = await canvas.evaluate(c => c.toDataURL());
  const state = () => board.evaluate(({ dataset: { revision, dirty, undo, redo, children, selection } }) =>
    ({ revision, dirty, undo, redo, children, selection }));
  const before = await state();
  assert.equal(before.dirty, "false");
  async function save(name) {
    await page.getByTestId("save").click();
    await page.getByText("Copy saved · revision 0", { exact: true }).waitFor();
    const download = page.waitForEvent("download");
    await page.getByRole("link", { name: "Download FIG" }).click();
    await (await download).saveAs(capture + "/" + name + ".fig");
  }
  await save("before");
  await button.click();
  const range = page.getByRole("slider", { name: "Time (s)" });
  const clock = page.locator("#motion-clock");
  const expected = [
    { time: 0, redX: 100, blue: [255, 255, 255], textX: 150, wraps: true },
    { time: 0.5, redX: 150, blue: [127, 127, 255], textX: 200, wraps: true },
    { time: 1, redX: 200, blue: [0, 0, 255], textX: 250, wraps: false },
  ];
  for (const { time, redX, blue, textX, wraps } of expected) {
    const seek = negative ? 0 : time;
    if (seek === 1) await range.press("End");
    else if (seek !== 0) await range.evaluate((input, value) => {
      input.value = value;
      input.dispatchEvent(new Event("input", { bubbles: true }));
    }, String(seek));
    await expect(clock).toHaveAttribute("data-time", String(seek));
    const sample = await canvas.evaluate((c, { time, textX }) => {
      const ctx = c.getContext("2d");
      const left = Math.round((c.width - 480) / 2), top = Math.round((c.height - 120) / 2);
      const pixel = (x, y) => [...ctx.getImageData(left + x, top + y, 1, 1).data].slice(0, 3);
      const row = ctx.getImageData(left, top + 15, 250, 1).data;
      const start = Array.from({ length: 250 }, (_, x) => x).find(x =>
        row[x * 4] === 255 && row[x * 4 + 1] === 0 && row[x * 4 + 2] === 0);
      const ink = ctx.getImageData(left + textX, top + 26, 165, 60).data;
      const wraps = ink.some((v, i) => i % 4 === 0 && v < 100 && ink[i + 1] < 100 && ink[i + 2] < 100);
      const label = ctx.getImageData(left + textX, top + 2, 165, 22).data;
      const hasLabel = label.some((v, i) => i % 4 === 0 && v < 100 && label[i + 1] < 100 && label[i + 2] < 100);
      return { redX: start, blue: pixel(20, 10 + 40 * time), oldBlue: pixel(20, 5), wraps, hasLabel };
    }, { time, textX });
    assert.equal(sample.redX, redX, "layout-pushed red layer at " + time);
    assert.ok(sample.blue.every((value, i) => Math.abs(value - blue[i]) <= 2), "opacity and translation at " + time);
    assert.deepEqual(sample.oldBlue, [255, 255, 255], "no resting blue raster at " + time);
    assert.equal(sample.hasLabel, true, "measured label at " + time);
    assert.equal(sample.wraps, wraps, "measured label wrap at " + time);
    assert.deepEqual(await state(), before);
    if (time === 0.5) await page.screenshot({ path: capture + "/midpoint.png" });
    console.log("PASS clock", time, JSON.stringify(sample));
  }
  await range.press("Escape");
  await expect(button).toBeVisible();
  assert.equal(await canvas.evaluate(c => c.toDataURL()), resting, "escape restores the resting canvas");
  await button.click();
  await range.press("End");
  await layer("Pushed").click();
  await expect(range).toBeHidden();
  await expect(button).toBeHidden();
  await stage.click();
  await expect(button).toBeVisible();
  assert.deepEqual(await state(), before);
  await save("after");
  assert.deepEqual(errors, []);
  console.log("PASS scrub is transient and selection changes dismiss it", browser.version());
} catch (error) {
  if (browser?.contexts()[0]?.pages()[0]) {
    const page = browser.contexts()[0].pages()[0];
    console.error("Workspace notices:", await page.locator("output").allTextContents());
    console.error("Workspace layers:", await page.locator(".layers button").allTextContents());
  }
  throw error;
} finally {
  await browser?.close();
  server.close();
}
