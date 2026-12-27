import assert from "node:assert/strict";
import { once } from "node:events";
import { readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join } from "node:path";
import { DOMParser } from "@xmldom/xmldom";
import { unzipSync } from "fflate";
import { chromium, expect } from "@playwright/test";
import { readPDF } from "./pdf.mjs";
import { readPPTX, withoutPPTXMedia } from "./pptx.mjs";
import { readDotLottie, readLottie, withoutDotLottieImage } from "./lottie.mjs";

const [work, mode, visual] = process.argv.slice(2);
const deck = JSON.parse(await readFile(join(work, "deck.json"), "utf8"));
const deckPage = await readFile(join(work, "deck.html"), "utf8");
const deckSite = unzipSync(await readFile(join(work, "deck.zip")));
for (const scope of ["node", "selection"]) {
  const entry = `html-${scope}.html`;
  deckSite[entry] = await readFile(join(work, entry));
}
const fontSite = unzipSync(await readFile(join(work, "deck-fonts.zip")));
const [fontEntry] = Object.keys(fontSite).filter(name => name.endsWith(".ttf"));
assert(fontEntry, "font ZIP must contain the test face");
if (mode === "--html-font-negative-control") delete fontSite[fontEntry];
if (mode === "--html-negative-control") {
  const [first, second] = deckPage.match(/<section class="op-deck-slide[^"]*"[\s\S]*?<\/section>/g);
  deckSite["Single.html"] = Buffer.from(deckPage.replace(first + second, second + first));
} else deckSite["Single.html"] = Buffer.from(deckPage);
if (mode === "--html-asset-negative-control")
  for (const name of Object.keys(deckSite)) if (name.endsWith(".png")) delete deckSite[name];
const html = `<!doctype html><html lang="en"><body style="margin:0;height:100vh">
<script type="module">
  import { roster } from "/web/index.mjs";
  window.workspace = new roster["drawing-view"].view({ element: document.body, events: { emit() {} } });
  workspace.publishLanguage("en");
</script></body></html>`;
const mime = { ".js": "text/javascript", ".mjs": "text/javascript", ".wasm": "application/wasm",
  ".ttf": "font/ttf", ".woff2": "font/woff2", ".fig": "application/octet-stream",
  ".html": "text/html; charset=utf-8", ".css": "text/css", ".png": "image/png" };
const server = createServer(async ({ url }, res) => {
  if (url === "/") return res.setHeader("content-type", "text/html").end(html);
  const asset = url.startsWith("/deck/") ? deckSite[url.slice("/deck/".length)]
    : url.startsWith("/font-deck/") ? fontSite[url.slice("/font-deck/".length)] : undefined;
  if (asset) return res.setHeader("content-type", mime[extname(url)] ?? "application/octet-stream").end(asset);
  const path = ["/workspace.fig", "/presentation.fig", "/motion.fig"].includes(url) ? join(work, url)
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
  const download = panel.getByRole("button", { name: "Export", exact: true });
  const save = async () => {
    const [saved] = await Promise.all([page.waitForEvent("download"), download.click()]);
    return [saved.suggestedFilename(), await readFile(await saved.path())];
  };
  await expect(panel).toBeVisible();
  await expect(format).toHaveCount(0);
  await add.click();
  await expect(format).toHaveValue("png");
  await scale.fill("2");
  await scale.press("Tab");
  await expect(scale).toHaveValue("2");
  await format.selectOption("svg");
  await expect(download).toBeEnabled();
  await format.selectOption("pdf");
  await expect(download).toBeEnabled();
  const [pageName, pagePDF] = await save();
  assert.match(pageName, /\.pdf$/);
  const { pages: pageSheets, objects: pageObjects } = readPDF(pagePDF);
  assert.equal(pageSheets.length, 1);
  assert.deepEqual(pageSheets[0].box.slice(0, 3), [0, 0, 160]);
  assert.match(pageSheets[0].content, /\bBT\b[\s\S]*\bT[Jj]\b/, "downloaded page PDF must draw the saved text");
  assert.match(pageObjects, /\/FontFile2\b/);
  await format.selectOption("svg");
  const layer = page.locator(".layers button").filter({ hasText: "Export card" });
  await layer.click();
  await expect(format).toHaveCount(0);
  await add.click();
  await format.selectOption("svg");
  const [file] = await Promise.all([page.waitForEvent("download"), download.click()]);
  assert.equal(file.suggestedFilename(), "Export card.svg");
  assert.match(await readFile(await file.path(), "utf8"), /<svg[^>]+viewBox="0 0 160 96"/);
  await expect(page.locator(".inspector output")).toContainText("Export card.svg — Unsupported effects: Export card");
  const pngSize = bytes => {
    assert.equal(bytes.toString("latin1", 1, 4), "PNG");
    return [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
  };
  await format.selectOption("png");
  await scale.fill("2");
  await scale.press("Tab");
  await expect(scale).toHaveValue("2");
  const [pngName, png] = await save();
  assert.deepEqual([pngName, ...pngSize(png)], ["Export card@2x.png", 320, 192]);
  await add.click();
  await format.nth(1).selectOption("svg");
  await expect(format.nth(1)).toHaveValue("svg");
  const [zipName, zip] = await save();
  assert.equal(zipName, "Export card.zip");
  const entries = unzipSync(zip);
  assert.deepEqual(Object.keys(entries), ["Export card@2x.png", "Export card.svg"]);
  assert.deepEqual(pngSize(Buffer.from(entries["Export card@2x.png"])), [320, 192]);
  await expect(page.locator(".inspector output")).toContainText("Export card.svg — Unsupported effects: Export card");
  await page.evaluate(() => workspace.apply({ kind: "select",
    ids: ["Export card", "Export label"].map(name => workspace.state.rows.find(row => row.name === name).id) }));
  await expect(page.locator(".asset-export .run-export")).toBeEnabled();
  const documentState = () => page.evaluate(() => [workspace.state.revision, workspace.state.dirty, workspace.state.undo]);
  const unexported = await documentState();
  const [allName, all] = await save();
  assert.equal(allName, "export.zip");
  const layers = unzipSync(all);
  assert.deepEqual(Object.keys(layers),
    ["Export card@2x.png", "Export card.svg", "Export label@2x.png", "Export label.svg"]);
  const ink = await page.evaluate(async data => {
    const bitmap = await createImageBitmap(new Blob([new Uint8Array(data)], { type: "image/png" }));
    const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext("2d");
    context.drawImage(bitmap, 0, 0);
    return context.getImageData(0, 0, bitmap.width, bitmap.height).data.filter((value, i) => i % 4 === 3 && value > 200).length;
  }, [...layers["Export label@2x.png"]]);
  assert(ink > 500, `worker PNG must draw text, found ${ink} opaque pixels`);
  const cancel = page.getByRole("button", { name: "Cancel export" });
  await expect(cancel).toBeHidden();
  let downloads = 0;
  const count = () => downloads++;
  page.on("download", count);
  await page.evaluate(() => {
    window.replies = [];
    workspace.worker.addEventListener("message", ({ data }) => {
      if (data.error || data.result) window.replies.push(data.error ? "aborted" : "file");
    });
  });
  const cancelled = async expected => {
    await expect(cancel).toBeHidden();
    await expect(download).toBeEnabled();
    assert.deepEqual(await page.evaluate(() => window.replies.splice(0)), expected);
    await expect(page.locator(".inspector output")).not.toContainText("Unsupported effects");
    assert.deepEqual(await documentState(), unexported, "a cancelled export must not edit the document");
  };
  // Both clicks land in one task, so the request to cancel follows the export into the worker.
  await page.evaluate(buttons => { for (const button of buttons) button.click(); },
    [await download.elementHandle(), await page.locator(".cancel-export").elementHandle()]);
  await cancelled(["aborted"]);
  // Holding the request back keeps the button on screen, and cancels before the worker has the export.
  await page.evaluate(() => { workspace.worker.draftReply = new Promise(resolve => { window.release = resolve; }); });
  await download.click();
  await expect(cancel).toBeVisible();
  await expect(cancel).toBeEnabled();
  await expect(download).toBeDisabled();
  if (mode === "--cancel-workspace-out") await page.screenshot({ path: visual });
  await cancel.click();
  await expect(cancel).toBeDisabled();
  await page.evaluate(() => window.release());
  await cancelled(["aborted"]);
  assert.equal(downloads, 0, "a cancelled export must not download");
  const [againName, again] = await save();
  assert.equal(againName, "export.zip");
  assert.deepEqual(Object.keys(unzipSync(again)), Object.keys(layers));
  assert.equal(downloads, 1);
  page.off("download", count);
  console.log("PASS workspace Cancel export aborts in the worker, downloads nothing and exports again");
  await page.evaluate(() => workspace.apply({ kind: "select", ids: [] }));
  assert.deepEqual(await documentState(), unexported, "export must not edit the document");
  await layer.click();
  await expect(format).toHaveCount(2);
  const remove = panel.getByRole("button", { name: "Remove export" });
  for (const [index, type] of ["pdf", "jpg", "webp"].entries()) {
    await add.click();
    await format.nth(index + 2).selectOption(type);
    if (type !== "pdf") {
      await scale.last().fill("1");
      await scale.last().press("Tab");
      await expect(scale.last()).toHaveValue("1");
    }
  }
  const beforeMixed = await documentState();
  const [mixedName, mixed] = await save();
  assert.equal(mixedName, "Export card.zip");
  const mixedEntries = unzipSync(mixed);
  assert.deepEqual(Object.keys(mixedEntries), [
    "Export card@2x.png", "Export card.svg", "Export card.pdf", "Export card@1x.jpg", "Export card@1x.webp",
  ]);
  const checkPDF = bytes => {
    const pdf = readPDF(bytes);
    assert.deepEqual(pdf.pages.map(({ box }) => box), [[0, 0, 160, 96]]);
    assert.match(pdf.pages[0].content, /\bre\s+f\b/, "PDF must draw the card");
  };
  checkPDF(mixedEntries["Export card.pdf"]);
  assert.deepEqual(await documentState(), beforeMixed, "mixed PDF export must not edit the document");
  await expect(page.locator(".inspector output")).toContainText("Export card.svg — Unsupported effects: Export card");
  const selectDrawio = async row => {
    const revision = () => page.evaluate(() => workspace.state.revision);
    const before = await revision();
    await row.selectOption("drawio");
    await expect.poll(revision).toBeGreaterThan(before);
  };
  await selectDrawio(format.nth(4));
  const checkDrawio = bytes => {
    const root = new DOMParser({ onError: (_, message) => { throw Error(message); } })
      .parseFromString(new TextDecoder().decode(bytes), "application/xml").documentElement;
    assert.equal(root.tagName, "mxfile");
    assert.equal(root.getElementsByTagName("diagram").length, 1);
    const cells = Array.from(root.getElementsByTagName("mxCell")).filter(cell => cell.getAttribute("vertex") === "1");
    assert.equal(cells.length, 1);
    const geometry = cells[0].getElementsByTagName("mxGeometry")[0];
    assert.deepEqual([geometry.getAttribute("width"), geometry.getAttribute("height")], ["160", "96"]);
  };
  const beforeDrawioZIP = await documentState();
  const [diagramZIPName, diagramZIP] = await save();
  assert.equal(diagramZIPName, "Export card.zip");
  const diagramEntries = unzipSync(diagramZIP);
  assert.deepEqual(Object.keys(diagramEntries), [
    "Export card@2x.png", "Export card.svg", "Export card.pdf", "Export card@1x.jpg", "Export card.drawio",
  ]);
  checkDrawio(diagramEntries["Export card.drawio"]);
  assert.deepEqual(await documentState(), beforeDrawioZIP);
  for (const index of [4, 3, 2, 1]) await remove.nth(index).click();
  await expect(format).toHaveCount(1);
  await selectDrawio(format);
  await expect(scale).toHaveCount(0);
  const beforeDrawio = await documentState();
  const [diagramName, diagram] = await save();
  assert.equal(diagramName, "Export card.drawio");
  checkDrawio(diagram);
  assert.deepEqual(diagram, Buffer.from(diagramEntries[diagramName]));
  await expect(page.locator(".inspector output")).toContainText("Export card.drawio — Unsupported effects: Export card");
  assert.deepEqual(await documentState(), beforeDrawio);
  if (mode === "--drawio-workspace-out") {
    await page.screenshot({ path: visual });
    console.log("PASS captured the verified workspace draw.io row and warning in headless Chromium");
  }
  console.log("PASS workspace direct draw.io and mixed ZIP contain editable cells without document edits");
  await format.selectOption("pdf");
  await expect(scale).toHaveCount(0);
  await expect(download).toBeEnabled();
  const [pdfName, pdf] = await save();
  assert.equal(pdfName, "Export card.pdf");
  checkPDF(pdf);
  if (mode === "--workspace-out") {
    await page.screenshot({ path: visual });
    console.log("PASS captured the workspace PDF setting and Export button in headless Chromium");
  }
  console.log("PASS workspace direct PDF and mixed PDF/PNG/JPEG/WebP/SVG ZIP");
  await format.selectOption("svg");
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
  console.log("PASS workspace added, updated, downloaded SVG, PNG and multi-layer ZIPs, warned, removed, undid, and reopened page and layer settings");

  await page.evaluate(async () => {
    const data = await (await fetch("/presentation.fig")).arrayBuffer();
    await workspace.open(new File([data], "Presentation.fig"));
  });
  await expect(format).toHaveCount(0);
  await add.click();
  await format.selectOption("pptx");
  await expect(format).toHaveValue("pptx");
  await expect(scale).toHaveCount(0);
  await expect(download).toBeEnabled();
  const checkPPTX = async bytes => {
    const slides = readPPTX(bytes);
    assert.deepEqual(slides.map(({ text, hidden }) => [text, hidden]),
      [["Opening & goals", false], ["Closing <summary>", false]]);
    assert.deepEqual(slides.map(({ media }) => media.map(png => [png.readUInt32BE(16), png.readUInt32BE(20)])),
      [[[64, 40]], [[80, 48]]], "each slide must reference its own fallback PNG");
    const samples = await page.evaluate(images => Promise.all(images.map(async bytes => {
      const bitmap = await createImageBitmap(new Blob([new Uint8Array(bytes)], { type: "image/png" }));
      const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext("2d");
      context.drawImage(bitmap, 0, 0);
      const points = [bitmap.width / 4, bitmap.width * 3 / 4];
      const pixels = points.map(x => [...context.getImageData(x, bitmap.height / 2, 1, 1).data]);
      bitmap.close();
      return pixels;
    })), slides.map(({ media }) => [...media[0]]));
    for (const [left, right] of samples) {
      assert(left[0] > left[2] && right[2] > right[0] && left[3] === 255 && right[3] === 255,
        "fallback image must draw the opaque red-to-blue gradient");
    }
  };
  const beforePPTX = await documentState();
  const [pptxName, pptx] = await save();
  assert.equal(pptxName, "Presentation.pptx");
  await checkPPTX(mode === "--pptx-negative-control" ? withoutPPTXMedia(pptx) : pptx);
  assert.deepEqual(await documentState(), beforePPTX, "PPTX export must not edit the document");
  if (mode === "--pptx-workspace-out") {
    await page.screenshot({ path: visual });
    console.log("PASS captured the verified workspace PPTX setting and Export button in headless Chromium");
  }
  for (const [index, type] of ["png", "svg", "pdf", "jpg", "webp"].entries()) {
    await add.click();
    await format.nth(index + 1).selectOption(type);
    if (["png", "jpg", "webp"].includes(type)) {
      await scale.last().fill("1");
      await scale.last().press("Tab");
      await expect(scale.last()).toHaveValue("1");
    }
  }
  const beforeDeckZIP = await documentState();
  const [deckZIPName, deckZIP] = await save();
  assert.equal(deckZIPName, "Presentation.zip");
  const deckEntries = unzipSync(deckZIP);
  assert.deepEqual(Object.keys(deckEntries), ["Presentation.pptx", "Presentation@1x.png",
    "Presentation.svg", "Presentation.pdf", "Presentation@1x.jpg", "Presentation@1x.webp"]);
  await checkPPTX(deckEntries["Presentation.pptx"]);
  assert.deepEqual(await documentState(), beforeDeckZIP, "mixed PPTX export must not edit the document");
  console.log("PASS workspace direct PPTX and mixed PPTX/PNG/JPEG/WebP/SVG/PDF ZIP, editable slide order and referenced fallback images");

  await page.evaluate(async () => {
    const data = await (await fetch("/motion.fig")).arrayBuffer();
    await workspace.open(new File([data], "Motion.fig"));
  });
  await add.click();
  await expect(format.locator('option[value="lottie"], option[value="dotlottie"]')).toHaveCount(0);
  await page.locator(".layers button").filter({ hasText: "Motion card" }).click();
  await expect(format).toHaveCount(0);
  await add.click();
  const picture = await readFile(join(work, "motion.png"));
  await format.selectOption("lottie");
  await expect(format).toHaveValue("lottie");
  await expect(scale).toHaveCount(0);
  await expect(download).toBeEnabled();
  const beforeLottie = await documentState();
  const [lottieName, lottie] = await save();
  assert.equal(lottieName, "Motion card.json");
  assert.deepEqual(readLottie(lottie).picture, picture);
  assert.deepEqual(await documentState(), beforeLottie);
  await expect(page.locator(".inspector output")).toContainText("Motion card.json — Unsupported effects: Moving square");
  await format.selectOption("dotlottie");
  await expect(format).toHaveValue("dotlottie");
  await expect(scale).toHaveCount(0);
  const beforeDot = await documentState();
  const [dotName, dot] = await save();
  assert.equal(dotName, "Motion card.lottie");
  assert.deepEqual(readDotLottie(mode === "--lottie-negative-control" ? withoutDotLottieImage(dot) : dot).picture, picture);
  assert.deepEqual(await documentState(), beforeDot);
  await expect(page.locator(".inspector output")).toContainText("Motion card.lottie — Unsupported effects: Moving square");
  for (const [index, type] of ["lottie", "svg"].entries()) {
    await add.click();
    await format.nth(index + 1).selectOption(type);
    await expect(format.nth(index + 1)).toHaveValue(type);
  }
  const beforeMotionZIP = await documentState();
  const [motionZIPName, motionZIP] = await save();
  assert.equal(motionZIPName, "Motion card.zip");
  const motionEntries = unzipSync(motionZIP);
  assert.deepEqual(Object.keys(motionEntries), [dotName, lottieName, "Motion card.svg"]);
  assert.deepEqual(unzipSync(motionEntries[dotName]), unzipSync(dot));
  assert.deepEqual(Buffer.from(motionEntries[lottieName]), lottie);
  assert.match(Buffer.from(motionEntries["Motion card.svg"]).toString(), /<svg\b/);
  assert.deepEqual(await documentState(), beforeMotionZIP);
  if (mode === "--lottie-workspace-out") {
    await page.screenshot({ path: visual });
    console.log("PASS captured the verified Lottie and dotLottie workspace rows in headless Chromium");
  }
  console.log("PASS workspace direct Lottie and dotLottie downloads, keyframes and picture, mixed ZIP, and unchanged history");

  // An autosave snapshot still unanswered when its tab goes, with the export queued behind it.
  await page.evaluate(() => {
    const worker = workspace.worker, post = worker.postMessage.bind(worker);
    worker.postMessage = message => message.op === "snapshot" || post(message);
    void workspace.ask(worker, { op: "snapshot" }).catch(() => {});
  });
  await download.click();
  await expect(cancel).toBeVisible();
  // This page has no tab strip, so mounting stops before it releases commands.
  await page.evaluate(() => { workspace.early = null; });
  const tabs = () => page.evaluate(() => workspace.tabs.size);
  const openTabs = await tabs();
  const close = choice => page.evaluate(choice => choice
    ? workspace.command("resolveClose", { choice }) : workspace.command("closeTab", { fromMenu: true }), choice);
  await close();
  assert.equal(await page.evaluate(() => workspace.pendingClose?.id === workspace.active), true,
    "closing an edited tab mid-export must ask about its changes");
  await close("cancel");
  assert.equal(await tabs(), openTabs);
  await expect(cancel).toBeVisible();
  await close();
  // Discarding terminates the worker the export is waiting on.
  await close("discard");
  assert.equal(await tabs(), openTabs - 1);
  await expect(cancel).toBeHidden();
  await expect.poll(() => page.evaluate(() => workspace.busy)).toBe(false);
  await expect(page.locator(".inspector output")).not.toContainText("abort");
  console.log("PASS workspace closing a tab mid-export releases the workspace");

  for (const [folder, entry] of [["deck", "Single.html"], ["deck", "Deck.html"], ["font-deck", "Deck.html"]]) {
    const show = await browser.newPage({ viewport: { width: 320, height: 180 }, reducedMotion: "reduce" });
    const outside = [];
    const fonts = [];
    await show.context().route("**/*", route => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.origin === origin || url.protocol === "data:") {
        if (request.resourceType() === "font") fonts.push(url.pathname);
        return route.continue();
      }
      outside.push(url.href);
      return route.abort();
    });
    await show.goto(`${origin}/${folder}/${entry}`);
    await expect(show.locator(".op-deck-slide")).toHaveCount(3);
    const shows = async index => {
      await expect(show.locator(".op-deck-slide:visible")).toHaveCount(1);
      await expect(show.locator(".op-deck-slide:visible > [data-open-pencil-node-id]"))
        .toHaveAttribute("data-open-pencil-node-id", deck.presented[index]);
      assert.equal(new URL(show.url()).hash, `#${index + 1}`);
    };
    await shows(0);
    if (folder === "font-deck") {
      await show.evaluate(() => document.fonts.ready.then(() => undefined));
      assert.deepEqual(fonts, [`/${folder}/${fontEntry}`], "the deck must request its local bundled font");
      const title = show.locator(".op-deck-slide:visible").getByText("Opener", { exact: true });
      const cdp = await show.context().newCDPSession(show);
      await cdp.send("DOM.enable");
      await cdp.send("CSS.enable");
      const { root } = await cdp.send("DOM.getDocument");
      const id = await title.evaluate(element => element.closest("[data-open-pencil-node-id]").dataset.openPencilNodeId);
      const { nodeId } = await cdp.send("DOM.querySelector", {
        nodeId: root.nodeId, selector: `[data-open-pencil-node-id="${id}"]`,
      });
      const rendered = await cdp.send("CSS.getPlatformFontsForNode", { nodeId });
      assert(rendered.fonts.some(({ isCustomFont, glyphCount }) => isCustomFont && glyphCount > 0),
        "the deck title must draw with bundled Inter");
    }
    const shot = await show.screenshot();
    const pixel = await show.evaluate(async data => {
      const image = new Image();
      image.src = "data:image/png;base64," + data;
      await image.decode();
      const context = new OffscreenCanvas(image.width, image.height).getContext("2d");
      context.drawImage(image, 0, 0);
      return [...context.getImageData(48, 128, 1, 1).data];
    }, shot.toString("base64"));
    assert.deepEqual(pixel, [255, 204, 0, 255], `${entry} must draw its bundled picture`);
    if (mode === "--html-deck-out" && entry === "Single.html") await show.screenshot({ path: visual });
    for (const [key, index] of [["ArrowRight", 1], ["Space", 2], ["ArrowRight", 2]]) {
      await show.keyboard.press(key);
      await shows(index);
    }
    await expect(show.locator(".op-deck-slide:visible")).toContainText("<script>window.injected=1</script>");
    assert.equal(await show.evaluate(() => window.injected), undefined, "design text must stay inert");
    await show.keyboard.press("ArrowLeft");
    await shows(1);
    assert.deepEqual(outside, [], "the deck must not need the network");
    if (mode === "--html-font-out" && folder === "font-deck") await writeFile(visual, shot);
    await show.close();
  }
  console.log("PASS HTML deck presents its slides in order in headless Chromium, inline and packaged, with its picture");
  console.log("PASS headless Chromium draws the HTML deck title with bundled Inter and makes no external requests");
  const standalone = await browser.newPage({ viewport: { width: 720, height: 240 } });
  for (const scope of ["node", "selection"]) {
    await standalone.goto(`${origin}/deck/html-${scope}.html`);
    await expect(standalone.getByText("Middle", { exact: true })).toBeVisible();
    if (scope === "selection") await expect(standalone.getByText("Opener", { exact: true })).toBeVisible();
    else await expect(standalone.getByText("Opener", { exact: true })).toHaveCount(0);
  }
  await standalone.close();
  console.log("PASS headless Chromium displays the correct HTML selection and node text");
} finally {
  await browser.close();
  server.close();
}
