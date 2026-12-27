import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join, resolve } from "node:path";
import { parseArgs } from "node:util";

const { values, positionals: [source, work, visual] } = parseArgs({
  allowPositionals: true,
  options: { "suppress-gap-paint": { type: "boolean" }, "stale-save-bytes": { type: "boolean" },
    "suppress-padding-paint": { type: "boolean" },
    reopen: { type: "boolean" }, padding: { type: "boolean" }, bun: { type: "string" } },
});
const { chromium, expect } = await import(join(source, "node_modules/@playwright/test/index.mjs"));
const expected = JSON.parse(await readFile(join(work, "expected.json"), "utf8"));
const dist = join(work, "dist");
const mime = { ".html": "text/html", ".mjs": "text/javascript", ".js": "text/javascript",
  ".wasm": "application/wasm", ".ttf": "font/ttf", ".woff2": "font/woff2" };
const server = createServer(async (request, response) => {
  const path = new URL(request.url, "http://localhost").pathname;
  const file = resolve(dist, "." + (path === "/" ? "/index.html" : path));
  try {
    if (!file.startsWith(dist + "/")) throw Error("Outside site");
    const bytes = await readFile(file);
    response.setHeader("Content-Type", mime[extname(file)] ?? "application/octet-stream").end(bytes);
  } catch {
    response.writeHead(404).end();
  }
});
const browser = await chromium.launch();
try {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const origin = "http://127.0.0.1:" + server.address().port;
  const errors = [];
  async function openWorkspace(file, staleBytes) {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1,
      locale: "en", colorScheme: "light", reducedMotion: "reduce" });
    page.setDefaultTimeout(15000);
    page.on("pageerror", error => errors.push(error.message));
    await page.route("**/*", route => new URL(route.request().url()).origin === origin
      ? route.continue() : route.abort());
    await page.addInitScript(staleBytes => {
      localStorage.setItem("pencil.welcome.v1", "done");
      const post = Worker.prototype.postMessage;
      window.workspaceIntents = [];
      Worker.prototype.postMessage = function (message, ...args) {
        if (message?.op === "apply") window.workspaceIntents.push(structuredClone(message.intent));
        return post.call(this, message, ...args);
      };
      if (staleBytes) {
        const bytes = Uint8Array.from(atob(staleBytes), char => char.charCodeAt(0));
        const add = IDBObjectStore.prototype.add;
        IDBObjectStore.prototype.add = function (file, ...args) {
          if (this.name === "copies" && this.transaction.db.name === "pencil-local" && file instanceof File)
            file = new File([bytes], file.name, { type: file.type, lastModified: file.lastModified });
          return add.call(this, file, ...args);
        };
      }
    }, staleBytes);
    await page.goto(origin);
    const chooser = page.waitForEvent("filechooser");
    await page.getByTestId("open").click();
    await (await chooser).setFiles(file);
    const board = page.locator("[data-page]");
    const idle = async revision => {
      await expect(board).toHaveAttribute("data-revision", String(revision));
      await expect(board).toHaveAttribute("aria-busy", "false");
    };
    const column = page.locator(".layers button").filter({ hasText: /^Column$/ });
    const gap = page.getByRole("spinbutton", { name: "Vertical gap", exact: true });
    const paddingTop = page.getByRole("spinbutton", { name: "Top padding", exact: true });
    const canvas = page.getByLabel("Drawing", { exact: true });
    return { page, board, idle, column, gap, paddingTop, canvas };
  }
  const fixture = join(work, "layout.fig");
  const original = await openWorkspace(fixture,
    values["stale-save-bytes"] ? (await readFile(fixture)).toString("base64") : undefined);
  const { page, board, idle, column, gap, paddingTop, canvas } = original;
  await idle(0);
  const measure = canvas => canvas.evaluate(canvas => {
    const { width, height } = canvas;
    const data = canvas.getContext("2d").getImageData(0, 0, width, height).data;
    let frameTop = height, blueTop = height, blueBottom = -1, orangeTop = height;
    for (let y = 0, i = 0; y < height; y++) {
      for (let x = 0; x < width; x++, i += 4) {
        const r = data[i], g = data[i + 1], b = data[i + 2], a = data[i + 3];
        if (a !== 255) continue;
        if (Math.abs(r - 51) <= 2 && Math.abs(g - 64) <= 2 && Math.abs(b - 77) <= 2) {
          frameTop = Math.min(frameTop, y);
        } else if (g >= 110 && g <= 145) {
          if (r === 0 && b === 255) {
            blueTop = Math.min(blueTop, y);
            blueBottom = y;
          } else if (r === 255 && b === 0) orangeTop = Math.min(orangeTop, y);
        }
      }
    }
    return {
      frameTop: frameTop === height ? null : frameTop,
      blueTop: blueTop === height ? null : blueTop,
      blueHeight: blueBottom >= 0 ? blueBottom - blueTop + 1 : 0,
      orangeTop: orangeTop === height ? null : orangeTop,
    };
  });
  const siblingPoint = () => canvas.evaluate(canvas => {
    const { width, height, clientWidth, clientHeight } = canvas;
    const { data } = canvas.getContext("2d").getImageData(0, 0, width, height);
    for (let y = 2; y < height - 2; y++) {
      for (let x = 2; x < width - 2; x++) {
        const i = 4 * (y * width + x);
        if (data[i] === 0 && data[i + 1] === 255 && data[i + 2] === 0 && data[i + 3] === 255)
          return { x: (x + 2) * clientWidth / width, y: (y + 2) * clientHeight / height };
      }
    }
  });
  const intents = () => page.evaluate(() => window.workspaceIntents.filter(intent =>
    ["layout", "undo", "redo"].includes(intent.kind)));
  if (values.padding) {
    assert.equal(await paddingTop.count(), 0, "Top padding should not be shown without a selection");
    await column.click();
    await expect(column).toHaveAttribute("aria-pressed", "true");
    await idle(0);
    assert.equal(await paddingTop.count(), 1, "Selected auto-layout frame has no inspector top padding control");
    async function checkPadding(stage, revision, value, [frame, blue, orange], dirty) {
      await idle(revision);
      await expect(board).toHaveAttribute("data-dirty", String(dirty));
      await expect(paddingTop).toHaveValue(String(value));
      const pixels = await measure(canvas);
      assert.ok(pixels.frameTop !== null && pixels.blueTop !== null && pixels.blueHeight > 0 &&
        pixels.orangeTop !== null && pixels.blueTop > pixels.frameTop && pixels.orangeTop > pixels.blueTop,
        stage + ": missing child pixels");
      const topOffset = (pixels.blueTop - pixels.frameTop) * blue.height / pixels.blueHeight;
      assert.ok(Math.abs(topOffset - (blue.y - frame.y)) <= 2,
        stage + ": canvas top padding offset " + topOffset + ", expected " + (blue.y - frame.y));
      const childOffset = (pixels.orangeTop - pixels.blueTop) * blue.height / pixels.blueHeight;
      assert.ok(Math.abs(childOffset - (orange.y - blue.y)) <= 2,
        stage + ": canvas child offset " + childOffset + ", expected " + (orange.y - blue.y));
      console.log(stage + ": revision " + revision + ", paddingTop " + value +
        ", blue top " + pixels.blueTop + ", orange top " + pixels.orangeTop);
      return pixels;
    }
    const initial = await checkPadding("Open", 0, 8, expected[0], false);
    for (const value of ["", "-1", "8"]) {
      await paddingTop.fill(value);
      await paddingTop.press("Tab");
      await idle(0);
      await expect(paddingTop).toHaveValue("8");
    }
    await paddingTop.fill("24");
    await paddingTop.press("Escape");
    await idle(0);
    await expect(paddingTop).toHaveValue("8");
    assert.deepEqual(await intents(), []);
    if (values["suppress-padding-paint"]) await canvas.evaluate(canvas => {
      const context = canvas.getContext("2d");
      context.drawImage = () => {};
    });
    await paddingTop.fill("24");
    await paddingTop.press("Enter");
    const edited = await checkPadding("Padding edit", 1, 24, expected[1], true);
    assert.ok(edited.blueTop > initial.blueTop, "Padding edit did not move blue pixels");
    assert.ok(edited.orangeTop > initial.orangeTop, "Padding edit did not move orange pixels");
    const edit = { kind: "layout", id: expected[0][0].id, field: "paddingTop", value: 24 };
    const undo = { kind: "undo" }, redo = { kind: "redo" };
    await page.getByTestId("undo").click();
    assert.deepEqual(await checkPadding("Undo", 2, 8, expected[2], false), initial);
    await expect(page.getByTestId("undo")).toBeDisabled();
    await page.getByTestId("redo").click();
    assert.deepEqual(await checkPadding("Redo", 3, 24, expected[3], true), edited);
    await expect(page.getByTestId("redo")).toBeDisabled();
    assert.deepEqual(await intents(), [edit, undo, redo]);
    if (visual) await page.screenshot({ path: visual });
    const undoButton = page.getByTestId("undo");
    await undoButton.click();
    await idle(4);
    await expect(undoButton).toBeDisabled();
    await paddingTop.fill("24");
    await undoButton.click();
    assert.deepEqual(await checkPadding("Undo from focused padding", 6, 8, expected[2], false), initial);
    const gapEdit = { kind: "layout", id: expected[0][0].id, field: "itemSpacing", value: 18 };
    await gap.fill("18");
    await gap.press("Tab");
    await idle(7);
    await expect(paddingTop, "Tab from gap edit should keep focus on Top padding").toBeFocused();
    await undoButton.click();
    await idle(8);
    assert.deepEqual(await intents(), [edit, undo, redo, undo, edit, undo, gapEdit, undo]);
    const point = await siblingPoint();
    assert.ok(point, "Missing green sibling on the canvas");
    const sibling = page.locator(".layers button").filter({ hasText: /^Sibling$/ });
    await paddingTop.fill("24");
    await canvas.click({ position: point });
    await idle(9);
    await expect(sibling, "Canvas click should select the sibling after committing top padding").toHaveAttribute("aria-pressed", "true");
    assert.deepEqual(await intents(), [edit, undo, redo, undo, edit, undo, gapEdit, undo, edit]);
    console.log("Canvas click selected the sibling after committing focused top padding");
    assert.deepEqual(errors, []);
    console.log("Passed workspace top padding, canvas repaint and one-step history · Chromium " + browser.version());
  } else {
  assert.equal(await gap.count(), 0, "Gap should not be shown without a selection");
  await column.click();
  await expect(column).toHaveAttribute("aria-pressed", "true");
  await idle(0);
  assert.equal(await gap.count(), 1, "Selected flex frame has no inspector gap control");
  async function check(stage, revision, value, [, blue, orange], dirty,
      { board, idle, gap, canvas } = original) {
    await idle(revision);
    await expect(board).toHaveAttribute("data-dirty", String(dirty));
    await expect(gap).toHaveValue(String(value));
    const pixels = await measure(canvas);
    assert.ok(pixels.blueHeight > 0 && pixels.orangeTop !== null &&
      pixels.orangeTop > pixels.blueTop, stage + ": missing child pixels");
    const childOffset = (pixels.orangeTop - pixels.blueTop) * blue.height / pixels.blueHeight;
    assert.ok(Math.abs(childOffset - (orange.y - blue.y)) <= 2,
      stage + ": canvas child offset " + childOffset + ", expected " + (orange.y - blue.y));
    console.log(stage + ": revision " + revision + ", gap " + value + ", orange top " + pixels.orangeTop);
    return pixels;
  }
  const initial = await check("Open", 0, 4, expected[0], false);
  for (const value of ["", "-1", "4"]) {
    await gap.fill(value);
    await gap.press("Tab");
    await idle(0);
    await expect(gap).toHaveValue("4");
  }
  assert.deepEqual(await intents(), []);
  if (values["suppress-gap-paint"]) await canvas.evaluate(canvas => {
    const context = canvas.getContext("2d");
    context.drawImage = () => {};
  });
  await gap.fill("18");
  await gap.press("Enter");
  const edited = await check("Gap edit", 1, 18, expected[1], true);
  assert.ok(edited.orangeTop > initial.orangeTop, "Gap edit did not move orange pixels");
  const edit = { kind: "layout", id: expected[0][0].id, field: "itemSpacing", value: 18 };
  if (values.reopen) {
    assert.deepEqual(await intents(), [edit]);
    await page.getByTestId("save").click();
    await expect(board).toHaveAttribute("data-saved", "1");
    await check("Saved", 1, 18, expected[1], false);
    const pending = page.waitForEvent("download");
    await page.getByRole("link", { name: "Download FIG" }).click();
    const download = await pending;
    const name = download.suggestedFilename();
    assert.equal(name, "layout copy.fig");
    const copy = join(work, name);
    await download.saveAs(copy);
    await page.close();
    const decoder = await readFile(new URL("./fig-reopen.mjs", import.meta.url), "utf8");
    execFileSync(values.bun, ["-e", decoder, copy, join(work, "expected.json")],
      { cwd: source, stdio: "inherit" });

    const reopened = await openWorkspace(copy);
    await reopened.idle(0);
    await reopened.column.click();
    await expect(reopened.column).toHaveAttribute("aria-pressed", "true");
    await check("Reopened", 0, 18, expected[1], false, reopened);
    await expect(reopened.page.getByTestId("undo")).toBeDisabled();
    await expect(reopened.page.getByTestId("redo")).toBeDisabled();
    assert.deepEqual(errors, []);
    if (visual) await reopened.page.screenshot({ path: visual });
    console.log("Passed workspace gap save and fresh FIG reopen · Chromium " + browser.version());
  } else {
    await page.getByTestId("undo").click();
    assert.deepEqual(await check("Undo", 2, 4, expected[0], false), initial);
    await expect(page.getByTestId("undo")).toBeDisabled();
    await page.getByTestId("redo").click();
    assert.deepEqual(await check("Redo", 3, 18, expected[1], true), edited);
    await expect(page.getByTestId("redo")).toBeDisabled();
    const undo = { kind: "undo" }, redo = { kind: "redo" };
    assert.deepEqual(await intents(), [edit, undo, redo]);
    if (visual) await page.screenshot({ path: visual });
    const undoButton = page.getByTestId("undo");
    await undoButton.click();
    await idle(4);
    await expect(undoButton).toBeDisabled();
    await gap.fill("18");
    await undoButton.click();
    assert.deepEqual(await check("Undo from focused gap", 6, 4, expected[0], false), initial);
    assert.deepEqual(await intents(), [edit, undo, redo, undo, edit, undo]);
    const point = await siblingPoint();
    assert.ok(point, "Missing green sibling on the canvas");
    const sibling = page.locator(".layers button").filter({ hasText: /^Sibling$/ });
    await gap.fill("18");
    await canvas.click({ position: point });
    await idle(7);
    await expect(sibling, "Canvas click should select the sibling after committing the gap").toHaveAttribute("aria-pressed", "true");
    assert.deepEqual(await intents(), [edit, undo, redo, undo, edit, undo, edit]);
    console.log("Canvas click selected the sibling after committing the focused gap");
    assert.deepEqual(errors, []);
    console.log("Passed workspace gap, canvas repaint and one-step history · Chromium " + browser.version());
  }
  }
} finally {
  await browser.close();
  if (server.listening) server.close();
}
