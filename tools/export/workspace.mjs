import assert from "node:assert/strict";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join } from "node:path";
import { chromium, expect } from "@playwright/test";

const [work, visual] = process.argv.slice(2);
const html = `<!doctype html><html lang="en"><body style="margin:0;height:100vh">
<script type="module">
  import { roster } from "/web/index.mjs";
  window.workspace = new roster["drawing-view"].view({ element: document.body, events: { emit() {} } });
  workspace.publishLanguage("en");
</script></body></html>`;
const mime = { ".js": "text/javascript", ".mjs": "text/javascript", ".wasm": "application/wasm",
  ".ttf": "font/ttf", ".woff2": "font/woff2", ".fig": "application/octet-stream" };
const server = createServer(async ({ url }, res) => {
  if (url === "/") return res.setHeader("content-type", "text/html").end(html);
  const path = url === "/workspace.fig" ? join(work, url)
    : /^\/web\/[\w.-]+$/.test(url) ? join(work, url)
      : /^\/engine\/[\w.-]+$/.test(url) ? join(work, "assets", url.slice("/engine/".length)) : null;
  try {
    if (!path || !mime[extname(path)]) throw Error("Unknown asset");
    const bytes = await readFile(path);
    res.setHeader("content-type", mime[extname(path)]).end(bytes);
  } catch {
    res.writeHead(404).end();
  }
});
const browser = await chromium.launch({ downloadsPath: join(work, "downloads") });
try {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const origin = "http://127.0.0.1:" + server.address().port;
  const page = await browser.newPage({ locale: "en-US", viewport: { width: 960, height: 600 } });
  await page.context().route("**/*", route =>
    new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  await page.goto(origin);
  await page.waitForFunction(() => !!window.workspace);
  await page.evaluate(async () => {
    const data = await (await fetch("/workspace.fig")).arrayBuffer();
    await workspace.open(new File([data], "Workspace.fig"));
  });
  const panel = page.locator(".asset-export");
  const add = panel.getByRole("button", { name: "Add export" });
  const format = panel.getByRole("combobox", { name: "Export format" });
  const scale = panel.getByRole("spinbutton", { name: "Export scale" });
  const download = panel.getByRole("button", { name: "Export SVG" });
  await expect(panel).toBeVisible();
  await expect(format).toHaveCount(0);
  await add.click();
  await expect(format).toHaveValue("png");
  await scale.fill("2");
  await scale.press("Tab");
  await expect(scale).toHaveValue("2");
  await format.selectOption("svg");
  await expect(download).toBeEnabled();
  const layer = page.locator(".layers button").filter({ hasText: "Export card" });
  await layer.click();
  await expect(format).toHaveCount(0);
  await add.click();
  await format.selectOption("svg");
  const [file] = await Promise.all([page.waitForEvent("download"), download.click()]);
  assert.equal(file.suggestedFilename(), "Export card.svg");
  assert.match(await readFile(await file.path(), "utf8"), /<svg[^>]+viewBox="0 0 160 96"/);
  await expect(page.locator(".inspector output")).toContainText("Export card.svg — Unsupported effects: Export card");
  if (visual) {
    await page.screenshot({ path: visual });
    console.log("PASS captured the workspace SVG controls and warning in headless Chromium");
  }
  await panel.getByRole("button", { name: "Remove export" }).click();
  await expect(format).toHaveCount(0);
  await page.evaluate(() => workspace.apply({ kind: "undo" }));
  await expect(format).toHaveValue("svg");
  await page.evaluate(async () => {
    const { data } = await workspace.ask(workspace.worker, { op: "snapshot" });
    await workspace.open(new File([data], "Reopened.fig"));
  });
  await expect(format).toHaveValue("svg"); // Page.
  await panel.getByRole("button", { name: "Remove export" }).click();
  await expect(format).toHaveCount(0);
  await page.evaluate(async () => {
    const { data } = await workspace.ask(workspace.worker, { op: "snapshot" });
    await workspace.open(new File([data], "Removed.fig"));
  });
  await expect(format).toHaveCount(0);
  await layer.click();
  await expect(format).toHaveValue("svg"); // Layer.
  console.log("PASS workspace added, updated, downloaded, warned, removed, undid, and reopened page and layer settings");
} finally {
  await browser.close();
  server.close();
}
