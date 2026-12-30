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
    "suppress-padding-paint": { type: "boolean" }, "padding-sides": { type: "boolean" },
    "padding-pairs": { type: "boolean" }, alignment: { type: "boolean" },
    "suppress-alignment-paint": { type: "boolean" },
    sizing: { type: "boolean" }, "size-limit": { type: "string" }, "suppress-sizing-paint": { type: "boolean" },
    "grid-gaps": { type: "boolean" }, "grid-reopen": { type: "boolean" },
    "grid-mode": { type: "boolean" }, "suppress-grid-mode-paint": { type: "boolean" },
    wrap: { type: "boolean" }, "suppress-wrap-paint": { type: "boolean" },
    "fill-sizing": { type: "boolean" }, "suppress-fill-paint": { type: "boolean" },
    "grid-tracks": { type: "boolean" }, "suppress-grid-track-paint": { type: "boolean" },
    reorder: { type: "boolean" }, "suppress-reorder-paint": { type: "boolean" },
    "canvas-reorder": { type: "string" }, "suppress-canvas-reorder-paint": { type: "boolean" },
    "canvas-gap": { type: "string" }, "canvas-counter-gap": { type: "string" },
    "suppress-canvas-gap-paint": { type: "boolean" }, "canvas-gap-editor": { type: "boolean" },
    "scrub-field": { type: "boolean" }, "cancel-spacing": { type: "boolean" },
    "navigate-spacing": { type: "boolean" }, "pan-spacing": { type: "boolean" },
    "canvas-padding": { type: "string" }, "canvas-padding-editor": { type: "boolean" },
    "suppress-canvas-padding-paint": { type: "boolean" },
    reopen: { type: "boolean" }, padding: { type: "boolean" }, bun: { type: "string" } },
});
const { chromium, expect } = await import(join(source, "node_modules/@playwright/test/index.mjs"));
const canvasReorder = values["canvas-reorder"];
const crossGap = values["canvas-counter-gap"];
const canvasGap = values["canvas-gap"] || crossGap;
const gapEditor = values["canvas-gap-editor"];
const scrubField = values["scrub-field"];
const canvasPadding = values["canvas-padding"];
const sizeLimit = values["size-limit"];
const reorder = values.reorder || canvasReorder;
const expected = JSON.parse(await readFile(join(work, "expected.json"), "utf8"));
const gridOracle = join(work, "grid-expected.json");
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
  async function openWorkspace(file, staleBytes, gridId) {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1,
      locale: "en", colorScheme: "light", reducedMotion: "reduce" });
    page.setDefaultTimeout(15000);
    page.on("pageerror", error => errors.push(error.message));
    await page.route("**/*", route => new URL(route.request().url()).origin === origin
      ? route.continue() : route.abort());
    await page.addInitScript(({ staleBytes, gridId, trackRows, shader }) => {
      localStorage.setItem("pencil.welcome.v1", "done");
      if (shader) {
        Object.defineProperty(navigator, "gpu", { value: {} });
        window.Worker = class extends Worker {
          constructor(...args) {
            super(...args);
            this.addEventListener("message", event => {
              const input = event.data?.procedural?.input;
              if (!input) return;
              event.stopImmediatePropagation();
              event.ports[0].postMessage(input);
            });
          }
        };
      }
      const post = Worker.prototype.postMessage;
      window.workspaceIntents = [];
      window.sizeLimitDrafts = [];
      Worker.prototype.postMessage = function (message, ...args) {
        if (message?.op === "apply") window.workspaceIntents.push(structuredClone(message.intent));
        if (message?.op === "draftSizeLimit") window.sizeLimitDrafts.push(message.value);
        if (window.holdPan && message?.op === "zoomPane") {
          window.holdPan = false;
          const receive = this.onmessage;
          this.onmessage = event => {
            if (!event.data.result?.rows) return receive.call(this, event);
            window.resumePan = () => {
              delete window.resumePan;
              receive.call(this, event);
            };
          };
        }
        if (window.holdSpacing && ["draftCanvasGap", "draftCanvasPadding", "draftSizeLimit"].includes(message?.op)) {
          window.holdSpacing = false;
          const receive = this.onmessage;
          this.onmessage = event => {
            if (!event.data.result?.marks && !event.data.result?.previewBoxes) return receive.call(this, event);
            this.onmessage = receive;
            window.resumeReply = () => {
              delete window.resumeReply;
              receive.call(this, event);
            };
          };
        }
        if (trackRows && message?.op === "open") this.addEventListener("message", ({ data }) => {
          if (data.result?.rows) window.workspaceRows = data.result.rows;
          if (data.result?.previewBoxes) window.workspacePreviewBoxes = data.result.previewBoxes;
        });
        // Seed these fixtures using the worker's layout-mode transaction.
        if (gridId && message?.op === "open") {
          const receive = this.onmessage;
          this.onmessage = event => {
            const state = event.data.result;
            if (!state) return receive.call(this, event);
            this.onmessage = receive;
            post.call(this, { op: "apply", revision: state.revision, visit: state.visit,
              requestId: crypto.randomUUID(), missingImages: state.images.map(image => image.id),
              intent: { kind: "layout", id: gridId, field: "layoutMode", value: "GRID" } });
          };
        }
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
    }, { staleBytes, gridId, shader: canvasGap === "shader-column",
      trackRows: !!(values["grid-mode"] || values.wrap || values["fill-sizing"] || values["grid-tracks"] ||
        sizeLimit || reorder || canvasGap || canvasPadding) });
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
  const seedGrid = values["grid-gaps"] || values["grid-reopen"] || values["grid-tracks"];
  const original = await openWorkspace(fixture,
    values["stale-save-bytes"] ? (await readFile(fixture)).toString("base64") : undefined,
    seedGrid ? expected[0][0].id : undefined);
  const { page, board, idle, column, gap, paddingTop, canvas } = original;
  async function downloadColumn(field, value, revision = 1, sourcePage = page, fileName) {
    const pending = sourcePage.waitForEvent("download");
    await sourcePage.getByRole("link", { name: "Download FIG" }).click();
    const download = await pending;
    const name = download.suggestedFilename();
    assert.equal(name, fileName ?? (sourcePage === page ? "layout copy.fig" : "layout copy copy.fig"));
    const copy = join(work, name);
    await download.saveAs(copy);
    const decoder = await readFile(new URL("./fig-reopen.mjs", import.meta.url), "utf8");
    execFileSync(values.bun, ["-e", decoder, copy, join(work, "expected.json"), field, String(value), String(revision)],
      { cwd: source, stdio: "inherit" });
    return copy;
  }
  await idle(seedGrid ? 1 : 0);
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
  const colorPoint = color => canvas.evaluate((canvas, [r, g, b]) => {
    const { width, height, clientWidth, clientHeight } = canvas;
    const { data } = canvas.getContext("2d").getImageData(0, 0, width, height);
    for (let y = 2; y < height - 2; y++) {
      for (let x = 2; x < width - 2; x++) {
        const i = 4 * (y * width + x);
        if (data[i] === r && data[i + 1] === g && data[i + 2] === b && data[i + 3] === 255)
          return { x: (x + 2) * clientWidth / width, y: (y + 2) * clientHeight / height };
      }
    }
  }, color);
  const siblingPoint = () => colorPoint([0, 255, 0]);
  const intents = () => page.evaluate(() => window.workspaceIntents.filter(intent =>
    ["layout", "undo", "redo"].includes(intent.kind)));
  async function checkPixels(stage, revision, boxes, drawing = canvas) {
    const pixels = await drawing.evaluate(canvas => {
      const { width, height } = canvas;
      const { data } = canvas.getContext("2d").getImageData(0, 0, width, height);
      const boxes = [null, null, null];
      for (let y = 0, i = 0; y < height; y++) {
        for (let x = 0; x < width; x++, i += 4) {
          const r = data[i], g = data[i + 1], b = data[i + 2], a = data[i + 3];
          if (a !== 255) continue;
          const index = Math.abs(r - 51) <= 2 && Math.abs(g - 64) <= 2 && Math.abs(b - 77) <= 2 ? 0
            : g >= 110 && g <= 145 && r === 0 && b === 255 ? 1
            : g >= 110 && g <= 145 && r === 255 && b === 0 ? 2 : -1;
          if (index < 0) continue;
          const box = boxes[index] ??= { left: x, top: y, right: x, bottom: y };
          box.left = Math.min(box.left, x);
          box.right = Math.max(box.right, x);
          box.bottom = y;
        }
      }
      return boxes;
    });
    const collapsed = sizeLimit && (boxes[0].width === 0 || boxes[0].height === 0);
    if (collapsed) {
      assert.equal(pixels[0], null, stage + ": collapsed frame still painted");
      assert.ok(pixels[1] && pixels[2], stage + ": missing overflowing children");
    } else if (sizeLimit === "current" && boxes[0].height < 1) {
      // A subpixel cap may leave no fully opaque frame pixels.
      assert.ok(pixels[1] && pixels[2], stage + ": missing overflowing children");
    } else assert.ok(pixels.every(Boolean), stage + ": missing frame or child pixels");
    // Use the first child as the origin when there is no painted frame.
    const origin = pixels[0] ? 0 : 1;
    const frame = pixels[origin], blue = pixels[1];
    const scale = values["grid-mode"] || values.wrap || values["fill-sizing"] || values["grid-tracks"] ||
      sizeLimit || reorder || canvasGap || canvasPadding
      ? await drawing.evaluate(canvas => canvas.getContext("2d").getTransform().a)
      : (blue.bottom - blue.top + 1) / boxes[1].height;
    for (let index = origin; index < pixels.length; index++) {
      const { left, top, right, bottom } = pixels[index];
      const box = boxes[index];
      const actual = [left - frame.left, top - frame.top, right - left + 1, bottom - top + 1];
      const target = [box.x - boxes[origin].x, box.y - boxes[origin].y, box.width, box.height];
      for (const [axis, value] of actual.entries()) {
        assert.ok(Math.abs(value / scale - target[axis]) <= 2,
          stage + ": " + box.name + " " + ["x", "y", "width", "height"][axis] +
          " " + value / scale + ", expected " + target[axis]);
      }
    }
    console.log(stage + ": revision " + revision + ", frame " + boxes[0].width + " × " + boxes[0].height +
      ", blue left offset " + (boxes[1].x - boxes[0].x) +
      (values["padding-pairs"] || values.alignment || values.sizing || sizeLimit || values["grid-mode"] || values.wrap || seedGrid
        ? ", top offset " + (boxes[1].y - boxes[0].y) : ""));
  }
  const point = ({ x, y }) => canvas.evaluate((c, { x, y }) => {
    const { left, top } = c.getBoundingClientRect(), { a, e, f } = c.getContext("2d").getTransform();
    return { x: left + e + x * a, y: top + f + y * a, scale: a };
  }, { x, y });
  const tick = ({ x, y }) => canvas.evaluate((c, { x, y }) => {
    const ctx = c.getContext("2d"), { a, e, f } = ctx.getTransform();
    const { data } = ctx.getImageData(Math.floor(e + x * a) - 2, Math.floor(f + y * a) - 2, 5, 5);
    for (let i = 0; i < data.length; i += 4)
      if (data[i] > 170 && data[i + 1] < 125 && data[i + 2] > 125) return true;
    return false;
  }, { x, y });
  const picked = boxes => [boxes[0], ...["Blue", "Orange"].map(name => boxes.find(box => box.name === name))];
  const worker = id => page.evaluate(id => {
    const row = window.workspaceRows.find(row => row.id === id);
    return [row, ...(row.contents ?? [])].map(({ id, name, x, y, width, height }) => ({ id, name, x, y, width, height }));
  }, id);
  const edits = () => page.evaluate(() => window.workspaceIntents.filter(intent => intent.kind !== "select"));
  if (canvasPadding || gapEditor) spacingChecks: {
    const oracle = gapEditor ? "canvas-gap.json" : "canvas-padding.json";
    const { start, value, marks, preview, overlaps, split } = JSON.parse(await readFile(join(work, oracle), "utf8"));
    const [root] = expected[0];
    const undo = page.getByTestId("undo"), redo = page.getByTestId("redo");
    const right = canvasPadding === "right";
    const bottom = canvasPadding === "bottom";
    const left = canvasPadding === "left";
    const horizontal = gapEditor ? canvasGap.endsWith("-row") : right || left;
    const editorLabels = {
      paddingTop: "Top padding", paddingRight: "Right padding", paddingBottom: "Bottom padding", paddingLeft: "Left padding",
      itemSpacing: horizontal ? "Horizontal gap" : "Vertical gap",
    };
    const field = gapEditor ? "itemSpacing" : right ? "paddingRight" : bottom ? "paddingBottom" : left ? "paddingLeft" : "paddingTop";
    const input = page.getByRole("spinbutton", { name: editorLabels[field], exact: true });
    const extent = horizontal ? "width" : "height";
    const label = gapEditor ? "Canvas " + canvasGap + " gap" : "Canvas " + canvasPadding + " padding";
    const projected = boxes => canvasGap === "mixed-row" ? boxes.slice(0, 1) : boxes;
    const command = value => ({ kind: "layout", id: root.id, field, value });
    function compareBoxes(actual, reference, stage) {
      assert.equal(actual.length, reference.length, stage + ": number of boxes");
      for (const [i, box] of actual.entries()) {
        const expected = reference[i];
        assert.equal(box.id, expected.id, stage + ": box order");
        for (const key of ["x", "y", "width", "height"])
          assert.ok(Math.abs(box[key] - expected[key]) <= 0.01,
            stage + ": " + expected.name + " " + key + " " + box[key] + ", expected " + expected[key]);
      }
    }
    const check = async (stage, revision, value, dirty, boxes = expected[revision]) => {
      await idle(revision);
      await expect(board).toHaveAttribute("data-dirty", String(dirty));
      const settledInput = left && value === 0
        ? page.getByRole("spinbutton", { name: "Horizontal padding", exact: true }) : input;
      await expect(settledInput).toHaveValue(String(value));
      compareBoxes(await worker(root.id), projected(boxes), stage);
      await checkPixels(stage, revision, picked(boxes));
    };
    const origin = await point(marks[0]);
    const move = (from, delta) => page.mouse.move(from.x + (horizontal ? (right ? -delta : delta) * from.scale : 0),
      from.y + (horizontal ? 0 : (bottom ? -delta : delta) * from.scale), { steps: 8 });
    await page.mouse.move(origin.x, origin.y);
    assert.equal(await tick(marks[0]), false, "Unselected frame exposed a canvas spacing handle");
    await column.click();
    await expect(column).toHaveAttribute("aria-pressed", "true");
    await check(label + " open", 0, start, false);
    await page.mouse.move(origin.x, origin.y);
    assert.equal(await tick(marks[0]), true, label + ": missing handle");
    await expect(canvas).toHaveCSS("cursor", horizontal ? "ew-resize" : "ns-resize");
    await page.mouse.click(origin.x, origin.y);
    assert.deepEqual(await edits(), [], "Click committed a spacing edit");
    if (values["suppress-canvas-padding-paint"] || values["suppress-canvas-gap-paint"]) await canvas.evaluate(c => {
      c.getContext("2d").drawImage = () => {};
    });
    if (values["canvas-padding-editor"] || gapEditor) {
      const editorFor = field => page.getByRole("textbox", { name: editorLabels[field], exact: true });
      const editor = editorFor(field);
      const open = async (mark, spacing, target = editor, context = label) => {
        const at = await point(mark);
        await page.mouse.dblclick(at.x, at.y);
        await expect(target, "Missing " + context + " numeric editor").toBeFocused();
        await expect(target).toHaveValue(String(spacing));
      };
      const checkAnchor = async anchor => {
        const at = await point(anchor);
        await expect.poll(async () => {
          const box = await editor.boundingBox();
          return Math.max(Math.abs(box.x + box.width / 2 - at.x - 18), Math.abs(box.y + box.height - at.y + 18));
        }, { message: label + ": editor offset from pinned tick" }).toBeLessThan(1);
      };
      const checkPreview = async (boxes, anchor, revision) => {
        if (gapEditor) await checkAnchor(anchor);
        else {
          await expect.poll(() => page.evaluate(key => window.workspacePreviewBoxes?.[0]?.[key], extent)).toBe(boxes[0][extent]);
          compareBoxes(await page.evaluate(() => window.workspacePreviewBoxes), boxes, label + " editor preview");
        }
        await expect(() => checkPixels(label + " editor preview", revision, picked(boxes))).toPass({ timeout: 5000 });
      };
      const close = async (key, stage) => {
        await editor.press(key);
        await expect(editor).toHaveCount(0);
        await expect(canvas).toBeFocused();
        if (stage) {
          await check(label + " " + stage, 0, start, false);
          assert.deepEqual(await edits(), []);
        }
      };
      const pressField = async () => {
        const box = await editor.boundingBox();
        const x = Math.round(box.x + box.width / 2), y = Math.round(box.y + box.height / 2);
        await page.mouse.move(x, y);
        await editor.evaluate(input => input.addEventListener("pointerdown", event => {
          input.testPointer = event.pointerId;
        }, { once: true }));
        await page.mouse.down();
        return (dx, steps = 1) => page.mouse.move(x + dx, y, { steps });
      };
      const scrub = async (from, to) => {
        const move = await pressField();
        if (split && from === start) {
          await move(40 - from);
          await checkPreview(split.boxes, split.anchor, 0);
        }
        await move(to - from, to - from === 40 ? 10 : 4);
        await expect(editor).toHaveValue(String(Math.max(0, to)));
      };
      const release = async (selected = column) => {
        await page.mouse.up();
        await expect(editor).toHaveCount(0);
        await expect(canvas).toBeFocused();
        await expect(selected).toHaveAttribute("aria-pressed", "true");
      };
      const saveAndReopen = async (revision, boxes) => {
        await page.getByTestId("save").click();
        await expect(board).toHaveAttribute("data-saved", String(revision));
        await expect(board).toHaveAttribute("data-dirty", "false");
        const reopened = await openWorkspace(await downloadColumn(field, value));
        await reopened.idle(0);
        await reopened.column.click();
        await expect(reopened.page.getByRole("spinbutton", { name: editorLabels[field], exact: true }))
          .toHaveValue(String(value));
        await expect(reopened.board).toHaveAttribute("data-dirty", "false");
        await expect(reopened.page.getByTestId("undo")).toBeDisabled();
        await expect(reopened.page.getByTestId("redo")).toBeDisabled();
        await checkPixels("Reopened " + field, 0, picked(boxes), reopened.canvas);
        await reopened.page.close();
      };
      const holdBitmap = () => page.evaluate(() => {
        const decode = window.createImageBitmap;
        window.createImageBitmap = async (...args) => {
          window.createImageBitmap = decode;
          const bitmap = await decode(...args);
          await new Promise(resolve => { window.resumePreview = resolve; });
          window.lateBitmap = bitmap;
          return bitmap;
        };
      });
      if (values["pan-spacing"]) {
        const middle = { button: "middle" };
        const dragPan = async anchor => {
          const before = await point(anchor);
          const box = await canvas.boundingBox();
          const x = Math.round(box.x + 100), y = Math.round(box.y + box.height - 110);
          await page.mouse.move(x, y);
          await page.mouse.down(middle);
          await expect(editor, "Pan blurred the spacing editor").toBeFocused();
          await page.mouse.move(x + 40, y + 36, { steps: 4 });
          const checkPan = async () => {
            const at = await point(anchor);
            assert.equal(at.x - before.x, 40, "Canvas lost horizontal pan");
            assert.equal(at.y - before.y, 36, "Canvas lost vertical pan");
          };
          await checkPan();
          await checkAnchor(anchor);
          await expect(editor).toHaveValue(String(value));
          return checkPan;
        };
        // Release while the draft request still owns the worker, then allow
        // the reflow to paint before delivering the camera acknowledgement.
        await open(marks[0], start);
        await page.evaluate(() => { window.holdSpacing = window.holdPan = true; });
        await editor.fill(String(value));
        await page.waitForFunction(() => !!window.resumeReply);
        const released = await dragPan(marks[0]);
        await page.mouse.up(middle);
        await expect(board).toHaveAttribute("aria-busy", "true");
        await page.evaluate(() => window.resumeReply());
        await page.waitForFunction(() => !!window.resumePan);
        await checkPreview(preview, marks[1], 0);
        await released();
        await checkAnchor(marks[1]);
        await page.evaluate(() => window.resumePan());
        await idle(0);
        await released();
        await checkAnchor(marks[1]);
        await expect(editor).toBeFocused();
        await expect(undo).toBeDisabled();
        compareBoxes(await worker(root.id), expected[0], "Pan changed committed geometry");
        await editor.fill(String(start));
        await checkAnchor(marks[0]);
        await editor.fill(String(value));
        await checkPreview(preview, marks[1], 0);
        await close("Escape", "cancelled after pan");
        await released();

        // Escape while dragging also discards the uncommitted camera.
        await open(marks[0], start);
        await editor.fill(String(value));
        await checkPreview(preview, marks[1], 0);
        await dragPan(marks[1]);
        await close("Escape", "cancelled during pan");
        await page.mouse.up(middle);
        await released();

        // Pan an already painted draft. Enter can beat the camera reply.
        await open(marks[0], start);
        await editor.fill(String(value));
        await checkPreview(preview, marks[1], 0);
        await canvas.evaluate(c => c.addEventListener("pointerdown", e => {
          c.panPointer = e.pointerId;
        }, { once: true }));
        await dragPan(marks[1]);
        await canvas.evaluate(c => c.releasePointerCapture(c.panPointer));
        await page.mouse.up(middle);
        await released();
        await expect(editor).toBeFocused();
        await checkAnchor(marks[1]);
        await checkPreview(preview, marks[1], 0);
        const moved = await dragPan(marks[1]);
        await checkPreview(preview, marks[1], 0);
        if (visual) await page.screenshot({ path: visual });
        await page.evaluate(() => { window.holdPan = true; });
        await page.mouse.up(middle);
        await page.waitForFunction(() => !!window.resumePan);
        await expect(editor).toBeFocused();
        await moved();
        await checkAnchor(marks[1]);
        const canLeave = () => page.evaluate(() => window.dispatchEvent(new Event("beforeunload", { cancelable: true })));
        assert.equal(await canLeave(), true, "A camera change alone blocked reload");
        await close("Enter");
        assert.equal(await canLeave(), false, "Reload would discard the submitted spacing edit");
        await page.evaluate(() => window.resumePan());
        await check(label + " committed after pan", 1, value, true);
        await moved();
        await undo.click();
        await check(label + " undone", 2, start, false, expected[0]);
        await expect(undo).toBeDisabled();
        await redo.click();
        await check(label + " redone", 3, value, true, expected[1]);
        await expect(redo).toBeDisabled();
        assert.deepEqual(await edits(), [command(value), { kind: "undo" }, { kind: "redo" }]);
        await saveAndReopen(3, expected[1]);
        assert.deepEqual(errors, []);
        console.log("Passed " + label + " pan · Chromium " + browser.version());
        break spacingChecks;
      }
      if (values["navigate-spacing"]) {
        const firstPage = await board.getAttribute("data-page");
        const returnToColumn = async revision => {
          await expect(page.locator(".layers button").filter({ hasText: /^Destination$/ })).toBeVisible();
          await idle(revision);
          await expect(board).not.toHaveAttribute("data-page", firstPage);
          await canvas.press("PageUp");
          await expect(board).toHaveAttribute("data-page", firstPage);
          await idle(revision);
          await column.evaluate(button => button.click());
          await expect(column).toHaveAttribute("aria-pressed", "true");
        };

        // A menu command can arrive before the field loses capture or its worker replies.
        await open(marks[0], start);
        await page.evaluate(() => { window.holdSpacing = true; });
        await scrub(start, value);
        await page.waitForFunction(() => !!window.resumeReply);
        await page.getByTestId("previous-page").evaluate(button => button.click());
        await expect(editor).toBeFocused();
        await expect(editor).toHaveValue(String(value));
        await page.getByTestId("next-page").evaluate(button => button.click());
        await expect(page.locator(".canvas-spacing-editor")).toHaveCount(0);
        await expect(board).toHaveAttribute("data-page", firstPage);
        await page.evaluate(() => window.resumeReply());
        await returnToColumn(0);
        await page.mouse.up();
        await check(label + " after page return", 0, start, false);
        await expect(undo).toBeDisabled();

        await open(marks[0], start);
        await scrub(start, value);
        await checkPreview(preview, marks[1], 0);
        await release();
        await check(label + " committed", 1, value, true);

        const dragTick = async () => {
          const at = await point(marks[1]);
          await page.mouse.move(at.x, at.y);
          await page.mouse.down();
          await move(at, start - value);
        };
        await dragTick();
        await expect(() => checkPixels("Tick preview", 1, picked(expected[0]))).toPass({ timeout: 5000 });
        await page.keyboard.press("PageUp");
        await checkPixels("Tick at page boundary", 1, picked(expected[0]));
        await page.keyboard.press("PageDown");
        await returnToColumn(1);
        await page.mouse.up();
        await check(label + " after tick", 1, value, true);

        // Reopen the same IDs in a new worker while the old preview is decoding.
        const activeTab = page.locator('[data-testid^="tab-"][aria-pressed="true"]');
        const originalTab = page.getByTestId(await activeTab.getAttribute("data-testid"));
        await open(marks[1], value);
        await holdBitmap();
        await scrub(value, value + 16);
        await page.waitForFunction(() => !!window.resumePreview);
        await page.locator("#open-fig-file").setInputFiles(fixture);
        await expect(originalTab).toHaveAttribute("aria-pressed", "false");
        await idle(0);
        const replacementTab = page.getByTestId(await activeTab.getAttribute("data-testid"));
        await expect(editor).toHaveCount(0);
        await column.evaluate(button => button.click());
        await expect(column).toHaveAttribute("aria-pressed", "true");
        await check(label + " replacement", 0, start, false);
        await expect(undo).toBeDisabled();
        await expect(redo).toBeDisabled();
        await originalTab.evaluate(button => button.click());
        await idle(1);
        await page.evaluate(() => window.resumePreview());
        await page.waitForFunction(() => window.lateBitmap?.width === 0);
        await page.mouse.up();
        await expect(input).toHaveValue(String(value));
        await checkPixels("Restored original", 1, picked(expected[1]));

        // Return to the same worker, revision, selection and visit before delivery.
        await page.evaluate(() => { window.holdSpacing = true; });
        await dragTick();
        await page.waitForFunction(() => !!window.resumeReply);
        await replacementTab.evaluate(button => button.click());
        await idle(0);
        await expect(input).toHaveValue(String(start));
        await checkPixels("Replacement during tick", 0, picked(expected[0]));
        await originalTab.evaluate(button => button.click());
        await idle(1);
        await page.evaluate(() => window.resumeReply());
        await page.mouse.up();
        await expect(input).toHaveValue(String(value));
        await checkPixels("Tick after tab return", 1, picked(expected[1]));
        await undo.click();
        await check(label + " undone", 2, start, false, expected[0]);
        await expect(undo).toBeDisabled();
        await redo.click();
        await check(label + " redone", 3, value, true, expected[1]);
        await expect(redo).toBeDisabled();
        assert.deepEqual(await edits(), [command(value), { kind: "undo" }, { kind: "redo" }]);
        if (visual) await page.screenshot({ path: visual });
        await saveAndReopen(3, expected[1]);
        assert.deepEqual(errors, []);
        console.log("Passed " + label + " navigation · Chromium " + browser.version());
        break spacingChecks;
      }
      if (values["cancel-spacing"]) {
        // Delete through a second attachment so the field keeps focus and capture.
        const tab = page.locator('[data-testid^="tab-"][aria-pressed="true"]');
        await Promise.all([tab.evaluate(async button => {
          const { createBrowserAutomationClient } = await import("/automation-browser.mjs");
          const { port1, port2 } = new MessageChannel();
          const client = createBrowserAutomationClient(port2);
          if (!window.testAttachAutomation(button.dataset.testid.slice(4), port1)) throw Error("No session");
          const grant = await client.consent({ clientName: "Layout witness", access: "edit" });
          if (!grant.ok) throw Error(grant.error.code);
          window.deleteFrame = async id => {
            const reply = await client.call(grant.result.credential, "delete", { id });
            if (!reply.ok) throw Error(reply.error.code);
          };
        }), page.getByTestId("automation-allow-edit").click()]);
        const sibling = page.locator(".layers button").filter({ hasText: /^Sibling$/ });
        // Activate without blurring the field first, like the pinned store selection.
        const selectSibling = async () => {
          await sibling.evaluate(button => button.click());
          await expect(sibling).toHaveAttribute("aria-pressed", "true");
          await expect(editor).toHaveCount(0);
        };
        await open(marks[0], start);
        await editor.fill(String(value));
        await checkPreview(preview, marks[1], 0);
        await selectSibling();
        await checkPixels("Cancelled typed preview", 0, picked(expected[0]));
        await column.click();
        await check(label + " reselected", 0, start, false);
        await expect(undo).toBeDisabled();

        await open(marks[0], start);
        await scrub(start, value);
        await release();
        await check(label + " committed", 1, value, true);
        await open(marks[1], value);
        // Hold one decoded preview bitmap until the sibling is selected.
        await holdBitmap();
        await scrub(value, value + 16);
        await page.waitForFunction(() => !!window.resumePreview);
        await selectSibling();
        await page.evaluate(() => window.resumePreview());
        await page.waitForFunction(() => window.lateBitmap?.width === 0);
        await page.mouse.up();
        await expect(sibling).toHaveAttribute("aria-pressed", "true");
        await checkPixels("Cancelled scrub", 1, picked(expected[1]));
        await column.click();
        await check(label + " preserved", 1, value, true);
        assert.deepEqual(await edits(), [command(value)]);
        if (visual) await page.screenshot({ path: visual });

        // A pending worker reply also blocks the snapshot that reports deletion.
        await open(marks[1], value);
        await page.evaluate(() => { window.holdSpacing = true; });
        await scrub(value, 0);
        await page.waitForFunction(() => !!window.resumeReply);
        await page.evaluate(id => window.deleteFrame(id), root.id);
        await expect(page.locator(".canvas-spacing-editor")).toHaveCount(0);
        await expect(board).toHaveAttribute("data-revision", "1");
        await page.mouse.up();
        await page.evaluate(() => window.resumeReply());
        await idle(2);
        await expect(column).toHaveCount(0);
        await undo.click();
        await idle(3);
        await column.click();
        await check(label + " restored", 3, value, true, expected[1]);
        await undo.click();
        await check(label + " undone", 4, start, false, expected[0]);
        await expect(undo).toBeDisabled();
        await redo.click();
        await check(label + " redone", 5, value, true, expected[1]);

        const at = await point(marks[1]);
        await page.mouse.move(at.x, at.y);
        await page.mouse.down();
        await move(at, start - value);
        await expect(() => checkPixels("Tick preview", 5, picked(expected[0]))).toPass({ timeout: 5000 });
        await page.evaluate(id => window.deleteFrame(id), root.id);
        await idle(6);
        await expect(column).toHaveCount(0);
        await page.mouse.up();
        await undo.click();
        await idle(7);
        await column.click();
        await check(label + " restored after tick", 7, value, true, expected[1]);
        await saveAndReopen(7, expected[1]);
        await redo.click();
        await idle(8);
        await expect(column).toHaveCount(0);
        assert.deepEqual(await edits(), [command(value), { kind: "undo" }, { kind: "undo" },
          { kind: "redo" }, { kind: "undo" }, { kind: "redo" }]);
        assert.deepEqual(errors, []);
        console.log("Passed " + label + " cancellation · Chromium " + browser.version());
        break spacingChecks;
      }
      await expect(editor).toHaveCount(0);
      await open(marks[0], start);
      if (gapEditor) await checkAnchor(marks[0]);
      const beforePan = await editor.boundingBox();
      await page.mouse.wheel(-36, 0);
      await expect.poll(async () => (await editor.boundingBox()).x).toBeGreaterThan(beforePan.x + 20);
      await idle(0);
      await expect(editor).toBeFocused();
      const afterPan = await editor.boundingBox();
      if (!scrubField && gapEditor && canvasGap === "column") {
        const pane = await canvas.boundingBox();
        await editor.fill("1400");
        await expect.poll(async () => {
          const box = await editor.boundingBox();
          return pane.y + pane.height - (box.y + box.height);
        }, { message: "Growing gap should keep the editor inside the canvas" }).toBeCloseTo(4, 0);
        await expect(editor).toBeFocused();
      }
      if (scrubField) await scrub(start, value);
      else {
        if (split) {
          await editor.fill("40");
          await checkPreview(split.boxes, split.anchor, 0);
        }
        await editor.fill(String(value));
      }
      await checkPreview(preview, marks[1], 0);
      const axis = horizontal ? "x" : "y";
      const shift = (marks[1][axis] - marks[0][axis]) * origin.scale;
      await expect.poll(async () => (await editor.boundingBox())[axis] - afterPan[axis]).toBeCloseTo(shift);
      await idle(0);
      await expect(board).toHaveAttribute("data-dirty", "false");
      await expect(input).toHaveValue(String(start));
      await expect(undo).toBeDisabled();
      compareBoxes(await worker(root.id), projected(expected[0]), "Live worker during editor preview");
      assert.deepEqual(await edits(), []);
      if (visual) {
        await input.scrollIntoViewIfNeeded();
        await page.screenshot({ path: visual });
      }
      if (scrubField) {
        for (const reason of ["Escape", "pointercancel", "lostpointercapture"]) {
          if (reason === "Escape") {
            await page.keyboard.down("Escape");
            await page.keyboard.down("Escape");
            await page.keyboard.up("Escape");
          } else {
            await scrub(start, value);
            await editor.evaluate((input, reason) => {
              if (!input.hasPointerCapture(input.testPointer)) throw Error("Field lost the pointer");
              if (reason === "pointercancel")
                input.dispatchEvent(new PointerEvent(reason, { pointerId: input.testPointer }));
              else input.releasePointerCapture(input.testPointer);
            }, reason);
          }
          await page.mouse.up();
          await expect(editor).toBeFocused();
          await expect(editor).toHaveValue(String(start));
          if (gapEditor) await checkAnchor(marks[0]);
          await check(label + " " + reason, 0, start, false);
          assert.deepEqual(await edits(), []);
        }
        const move = await pressField();
        await move(2);
        await expect(editor).toHaveValue(String(start));
        await move(6);
        await expect(editor).toHaveValue(String(start + 4));
        await move(2);
        await release();
        await check(label + " returned to start", 0, start, false);
        assert.deepEqual(await edits(), []);
        await open(marks[0], start);
        await editor.click();
        await expect(editor).toBeFocused();
        await page.keyboard.type("16");
        await expect(editor).toHaveValue("16");
        const select = await pressField();
        await select(16);
        await page.mouse.up();
        await expect(editor).toHaveValue("16");
      }
      await close("Escape", "editor Escape");
      for (const [draft, stage] of [["", "empty"], ["1/0", "invalid"], [String(start), "unchanged"]]) {
        await open(marks[0], start);
        await editor.fill(draft);
        if (stage === "invalid") await expect(editor).toHaveAttribute("aria-invalid", "true");
        await close("Enter", "editor " + stage);
      }
      await open(marks[0], start);
      if (scrubField) {
        await scrub(start, value);
        await release();
      } else {
        await editor.fill(String(value));
        await close("Enter");
      }
      await check(label + " editor commit", 1, value, true);
      await open(marks[1], value);
      if (scrubField) await scrub(value, -9);
      else await editor.fill("-9");
      await checkPreview(expected[2], marks[2], 1);
      await expect(input).toHaveValue(String(value));
      assert.deepEqual(await edits(), [command(value)]);
      const sibling = page.locator(".layers button").filter({ hasText: /^Sibling$/ });
      if (scrubField) await release();
      else if (right || gapEditor) {
        const at = await point(await page.evaluate(() => {
          const { x, y, width, height } = window.workspaceRows.find(row => row.name === "Sibling");
          return { x: x + width / 2, y: y + height / 2 };
        }));
        await page.mouse.click(at.x, at.y);
      } else await canvas.click({ position: await siblingPoint() });
      await expect(editor).toHaveCount(0);
      if (!scrubField) await expect(sibling).toHaveAttribute("aria-pressed", "true");
      await column.click();
      await check(label + " editor clamp", 2, 0, true);
      assert.equal(await page.evaluate(({ id, field }) => {
        const row = window.workspaceRows.find(row => row.id === id);
        return [...row.canvasGaps, ...row.canvasPadding].some(mark => mark.field === field);
      }, { id: root.id, field }), false, label + ": zero spacing still projected a canvas handle");
      const [clamped] = expected[2];
      const oldTick = await point(right ? { x: clamped.x + clamped.width - 1, y: clamped.y + clamped.height / 2 }
        : bottom ? { x: clamped.x + clamped.width / 2, y: clamped.y + clamped.height - 1 } : marks[0]);
      await page.mouse.dblclick(oldTick.x, oldTick.y);
      await expect(editor).toHaveCount(0);
      await column.click();
      await expect(column).toHaveAttribute("aria-pressed", "true");
      for (const [button, revision, spacing, dirty] of [[undo, 3, value, true], [undo, 4, start, false],
        [redo, 5, value, true], [redo, 6, 0, true]]) {
        await button.click();
        await check(label + " editor history", revision, spacing, dirty);
        if (revision === 4) await expect(undo).toBeDisabled();
        if ((left || gapEditor) && revision === 5) {
          // Save the nonzero spacing after the first Redo, before replaying the clamp.
          await saveAndReopen(revision, expected[revision]);
        }
      }
      assert.deepEqual(await edits(), [command(value), command(0), { kind: "undo" }, { kind: "undo" },
        { kind: "redo" }, { kind: "redo" }]);
      if (gapEditor && canvasGap === "column") {
        const layer = page.locator(".layers button").filter({ hasText: /^Compact$/ });
        await layer.click();
        await idle(6);
        assert.equal(overlaps.length, 2);
        for (const { mark, anchor, start } of overlaps) {
          await open(mark, start, editor, "first gap priority");
          await checkAnchor(anchor);
          await close("Escape");
        }
        const first = overlaps[0];
        if (scrubField) {
          const before = await edits();
          await open(first.mark, first.start);
          const move = await pressField();
          await move(6);
          await expect(editor).not.toHaveValue(String(first.start));
          await move(0);
          await expect(editor).toHaveValue(String(first.start));
          await release(layer);
          await idle(6);
          assert.deepEqual(await edits(), before, "Returning to a fractional gap must preserve its binding");
        }
        await open(first.mark, first.start);
        await editor.fill("10");
        await close("Enter");
        await idle(7);
        const compact = await page.evaluate(() => window.workspaceRows.find(row => row.name === "Compact"));
        assert.equal(compact.paddingTop, 16);
        assert.equal(compact.itemSpacing, 10);
      }
      if (right || bottom || left) {
        const priorities = {
          right: ["paddingTop", "paddingRight"],
          bottom: ["paddingBottom", "paddingRight", "paddingTop"],
          left: ["paddingTop", "paddingBottom", "paddingLeft", "paddingLeft", "paddingLeft"],
        };
        assert.deepEqual(overlaps.map(({ field }) => field), priorities[canvasPadding]);
        let revision = 6;
        for (const { id, name, mark, start, field, committed } of overlaps) {
          assert.equal(committed, start + 6, name + ": pinned padding commit");
          const layer = page.locator(".layers button").filter({ hasText: new RegExp("^" + name + "$") });
          await layer.click();
          await expect(layer).toHaveAttribute("aria-pressed", "true");
          await idle(revision);
          const row = await page.evaluate(id => window.workspaceRows.find(row => row.id === id), id);
          assert.equal(row.canvasPadding?.length, 2, name + ": both padding marks must be projected");
          assert.equal((await point(mark)).scale, 1, name + ": test requires 100% zoom");
          const target = editorFor(field);
          await open(mark, start, target, name + " " + field);
          const before = await edits();
          await target.fill(String(start + 6));
          await target.press("Enter");
          await expect(target).toHaveCount(0);
          await idle(++revision);
          assert.deepEqual(await edits(), [...before, { kind: "layout", id, field, value: committed }]);
          const updated = await page.evaluate(id => window.workspaceRows.find(row => row.id === id), id);
          for (const mark of row.canvasPadding)
            assert.equal(updated[mark.field], mark.field === field ? committed : row[mark.field], name + ": " + mark.field);
        }
        console.log("Passed overlapping canvas padding editors against pinned OpenPencil");
      }
      assert.deepEqual(errors, []);
      const gesture = scrubField ? "field scrub" : "numeric editor";
      console.log("Passed " + label + " " + gesture + ", isolated preview and one-step history · Chromium " + browser.version());
      break spacingChecks;
    }
    const previewDrag = async () => {
      await page.evaluate(() => { delete window.workspacePreviewBoxes; });
      await page.mouse.down();
      await move(origin, value - start + 0.25);
      await expect.poll(() => page.evaluate(key => window.workspacePreviewBoxes?.[0]?.[key], extent)).toBe(preview[0][extent]);
      await expect.poll(() => tick(marks[1])).toBe(true);
      compareBoxes(await page.evaluate(() => window.workspacePreviewBoxes), preview, label + " preview");
      await checkPixels(label + " preview", 0, preview);
      await idle(0);
      await expect(board).toHaveAttribute("data-dirty", "false");
      await expect(input).toHaveValue(String(start));
      await expect(undo).toBeDisabled();
      compareBoxes(await worker(root.id), expected[0], "Live worker during padding preview");
      assert.deepEqual(await edits(), [], "Preview committed a padding edit");
    };
    await previewDrag();
    if (visual) await page.screenshot({ path: visual });
    await page.keyboard.press("Escape");
    await page.mouse.up();
    await check(label + " Escape", 0, start, false);
    assert.deepEqual(await edits(), []);
    await page.mouse.move(origin.x, origin.y);
    await canvas.evaluate(c => c.addEventListener("pointerdown", event => {
      c.paddingTestPointer = event.pointerId;
    }, { once: true }));
    await previewDrag();
    await canvas.evaluate(c => c.dispatchEvent(new PointerEvent("pointercancel", { pointerId: c.paddingTestPointer })));
    await page.mouse.up();
    await check(label + " pointercancel", 0, start, false);
    assert.deepEqual(await edits(), []);
    await page.mouse.move(origin.x, origin.y);
    await page.mouse.down();
    await move(origin, value - start + 0.25);
    await move(origin, 0);
    await page.mouse.up();
    await check(label + " unchanged", 0, start, false);
    assert.deepEqual(await edits(), []);
    await page.mouse.down();
    await move(origin, value - start + 0.25);
    await page.mouse.up();
    await check(label + " release", 1, value, true);
    assert.deepEqual(await edits(), [command(value)]);
    const stop = await point(marks[1]);
    await page.mouse.move(stop.x, stop.y);
    await page.mouse.down();
    await move(stop, -value - 9);
    if (bottom || left) {
      await expect.poll(() => page.evaluate(key => window.workspacePreviewBoxes?.[0]?.[key], extent)).toBe(expected[2][0][extent]);
      compareBoxes(await page.evaluate(() => window.workspacePreviewBoxes), expected[2], label + " zero preview");
      await expect(() => checkPixels(label + " zero preview", 1, expected[2])).toPass({ timeout: 5000 });
      await idle(1);
      await expect(input).toHaveValue(String(value));
      assert.deepEqual(await edits(), [command(value)]);
    }
    await page.mouse.up();
    await check(label + " clamp", 2, 0, true);
    const [clamped] = expected[2];
    const zeroMark = right ? { x: clamped.x + clamped.width, y: clamped.y + clamped.height / 2 }
      : bottom ? { x: clamped.x + clamped.width / 2, y: clamped.y + clamped.height }
      : left ? { x: clamped.x, y: clamped.y + clamped.height / 2 } : marks[0];
    const zero = horizontal || bottom ? await point(zeroMark) : origin;
    await page.mouse.move(zero.x + (right ? -1 : left ? 1 : 0), zero.y - (bottom ? 1 : 0));
    assert.equal(await tick(zeroMark), false, "Zero " + canvasPadding + " padding exposed a handle");
    for (const [button, revision, padding, dirty] of [[undo, 3, value, true], [undo, 4, start, false],
      [redo, 5, value, true], [redo, 6, 0, true]]) {
      await button.click();
      await check(label + " history", revision, padding, dirty);
      if (revision === 4) await expect(undo).toBeDisabled();
    }
    assert.deepEqual(await edits(), [command(value), command(0), { kind: "undo" }, { kind: "undo" },
      { kind: "redo" }, { kind: "redo" }]);
    await page.locator(".layers button").filter({ hasText: /^Sibling$/ }).click();
    const sibling = await page.evaluate(() => window.workspaceRows.find(row => row.name === "Sibling"));
    const siblingMark = horizontal
      ? { x: sibling.x + (right ? sibling.width - start / 2 : start / 2), y: sibling.y + sibling.height / 2 }
      : { x: sibling.x + sibling.width / 2, y: sibling.y + (bottom ? sibling.height - start / 2 : start / 2) };
    const at = await point(siblingMark);
    await page.mouse.move(at.x, at.y);
    assert.equal(await tick(siblingMark), false,
      "Non-flex sibling exposed a canvas padding handle");
    if (right || bottom) {
      const overlapSide = right ? "top" : "bottom";
      const overlapField = right ? "paddingTop" : "paddingBottom";
      assert.deepEqual(overlaps.map(({ field }) => field),
        bottom ? [overlapField, "paddingRight", "paddingTop"] : [overlapField, "paddingRight"]);
      let revision = 6;
      for (const { id, name, mark, start, field } of overlaps) {
        const layer = page.locator(".layers button").filter({ hasText: new RegExp("^" + name + "$") });
        await layer.click();
        await expect(layer).toHaveAttribute("aria-pressed", "true");
        await idle(revision);
        const row = await page.evaluate(id => window.workspaceRows.find(row => row.id === id), id);
        assert.equal(row.canvasPadding?.length, 2, name + ": both padding marks must be projected");
        const from = await point(mark);
        assert.equal(from.scale, 1, name + ": test requires 100% zoom");
        const rightWins = field === "paddingRight";
        await page.mouse.move(from.x, from.y);
        await expect(canvas, name + ": differs from pinned padding priority")
          .toHaveCSS("cursor", rightWins ? "ew-resize" : "ns-resize");
        const before = await edits();
        await page.mouse.down();
        await move(from, 6);
        await page.mouse.up();
        const scrubbed = right === rightWins;
        await idle(revision += Number(scrubbed));
        assert.deepEqual(await edits(), scrubbed
          ? [...before, { kind: "layout", id, field, value: start + (field === "paddingTop" ? -6 : 6) }] : before);
      }
      console.log("Passed overlapping canvas padding priority against pinned OpenPencil");
      const clamped = page.locator(".layers button").filter({ hasText: new RegExp("^Clamped " + overlapSide + " handle$") });
      await clamped.click();
      await expect(clamped).toHaveAttribute("aria-pressed", "true");
      await idle(revision);
      const row = await page.evaluate(name => window.workspaceRows.find(row => row.name === name), "Clamped " + overlapSide + " handle");
      assert.ok(row[overlapField] > row.height);
      const mark = { x: row.x + row.width / 2, y: row.y + row.height / 2 };
      const from = await point(mark);
      await page.mouse.move(from.x, from.y);
      await expect(canvas, "Clamped " + overlapSide + " padding must own its visible tick").toHaveCSS("cursor", "ns-resize");
      assert.equal(await tick(mark), true, "Missing visible clamped " + overlapSide + " padding tick");
      const before = await edits();
      await page.mouse.down();
      await page.mouse.move(from.x, from.y + (bottom ? -6 : 6) * from.scale, { steps: 8 });
      await page.mouse.up();
      await idle(revision + 1);
      assert.deepEqual(await edits(), [...before, { kind: "layout", id: row.id, field: overlapField, value: row[overlapField] + 6 }]);
      console.log("Passed clamped " + overlapSide + " padding tick over overlapping right padding");
    }
    if (left) {
      assert.deepEqual(overlaps.map(({ field }) => field), ["paddingTop", "paddingBottom", "paddingLeft", "paddingLeft"]);
      let revision = 6;
      for (const { id, name, mark, start, field } of overlaps) {
        const layer = page.locator(".layers button").filter({ hasText: new RegExp("^" + name + "$") });
        await layer.click();
        await expect(layer).toHaveAttribute("aria-pressed", "true");
        await idle(revision);
        const row = await page.evaluate(id => window.workspaceRows.find(row => row.id === id), id);
        assert.equal(row.canvasPadding?.length, 2, name + ": both padding marks must be projected");
        const from = await point(mark);
        assert.equal(from.scale, 1, name + ": test requires 100% zoom");
        const leftWins = field === "paddingLeft";
        await page.mouse.move(from.x, from.y);
        await expect(canvas, name + ": differs from pinned padding priority")
          .toHaveCSS("cursor", leftWins ? "ew-resize" : "ns-resize");
        const before = await edits();
        await page.mouse.down();
        await move(from, 6);
        await page.mouse.up();
        await idle(revision += Number(leftWins));
        assert.deepEqual(await edits(), leftWins ? [...before, { kind: "layout", id, field, value: start + 6 }] : before);
      }
      console.log("Passed overlapping left padding priority against pinned OpenPencil");
      const clamped = page.locator(".layers button").filter({ hasText: /^Clamped left handle$/ });
      await clamped.click();
      await expect(clamped).toHaveAttribute("aria-pressed", "true");
      await idle(revision);
      const row = await page.evaluate(() => window.workspaceRows.find(row => row.name === "Clamped left handle"));
      assert.ok(row.paddingLeft > row.width);
      const mark = { x: row.x + row.width / 2, y: row.y + row.height / 2 };
      const from = await point(mark);
      await page.mouse.move(from.x, from.y);
      await expect(canvas).toHaveCSS("cursor", "ew-resize");
      assert.equal(await tick(mark), true, "Missing visible clamped left padding tick");
      const before = await edits();
      await page.mouse.down();
      await move(from, 6);
      await page.mouse.up();
      await idle(revision + 1);
      assert.deepEqual(await edits(), [...before, { kind: "layout", id: row.id, field, value: row.paddingLeft + 6 }]);
      console.log("Passed clamped left padding tick over overlapping right padding");
    }
    assert.deepEqual(errors, []);
    console.log("Passed workspace canvas " + canvasPadding + " padding, isolated preview and one-step history · Chromium " + browser.version());
  } else if (canvasGap) {
    const { start, value, marks, preview, rotatedTick, overflowTick } = JSON.parse(await readFile(join(work, "canvas-gap.json"), "utf8"));
    const [root] = expected[0];
    const horizontal = crossGap ? crossGap === "wrapped-column"
      : canvasGap === "rtl-row" || canvasGap === "wrapped-row" || canvasGap === "mixed-row";
    const mixed = canvasGap === "mixed-row";
    const projected = boxes => mixed ? boxes.slice(0, 1) : boxes;
    const direction = canvasGap === "rtl-row" || mixed ? -1 : 1;
    const field = page.getByRole("spinbutton", { name: horizontal ? "Horizontal gap" : "Vertical gap", exact: true });
    const command = n => ({ kind: "layout", id: root.id, field: crossGap ? "counterAxisSpacing" : "itemSpacing", value: n });
    const move = async (from, change) => {
      const delta = change * from.scale * direction;
      await page.mouse.move(from.x + (horizontal ? delta : 0), from.y + (horizontal ? 0 : delta), { steps: 8 });
    };
    const check = async (stage, revision, spacing) => {
      await idle(revision);
      await expect(field).toHaveValue(String(spacing));
      assert.deepEqual(await worker(root.id), projected(expected[revision]), stage + ": worker geometry and order");
      await checkPixels(stage, revision, picked(expected[revision]));
    };
    const original = await point(marks[0]);
    await page.mouse.move(original.x, original.y);
    assert.equal(await tick(marks[0]), false, canvasGap + ": unselected frame exposed a gap handle");
    if (rotatedTick) {
      const layer = page.locator(".layers button").filter({ hasText: /^Rotated child$/ });
      await layer.click();
      await expect(layer).toHaveAttribute("aria-pressed", "true");
      await idle(0);
      const at = await point(rotatedTick);
      await page.mouse.move(at.x, at.y);
      await expect(canvas, "Rotated child: missing counter-axis gap handle").toHaveCSS("cursor", "ns-resize");
      await expect.poll(() => tick(rotatedTick)).toBe(true);
      await page.mouse.down();
      await move(at, 12);
      await expect.poll(() => tick({ x: rotatedTick.x, y: rotatedTick.y + 6 })).toBe(true);
      await page.keyboard.press("Escape");
      await page.mouse.up();
      await idle(0);
      assert.deepEqual(await edits(), [], "Rotated child: Escape committed a gap edit");
    }
    if (overflowTick) {
      const layer = page.locator(".layers button").filter({ hasText: /^Overflowing lines$/ });
      await layer.click();
      await expect(layer).toHaveAttribute("aria-pressed", "true");
      await idle(0);
      const row = await page.evaluate(() => window.workspaceRows.find(row => row.name === "Overflowing lines"));
      const at = await point({ x: row.x + row.width / 2, y: row.y + row.height / 2 });
      await page.mouse.move(at.x, at.y);
      assert.equal(await tick(overflowTick), false, "Overflowing lines: drew an unreachable counter-axis gap handle");
      assert.ok(!row.canvasGaps?.some(mark => mark.field === "counterAxisSpacing"),
        "Overflowing lines: published an unreachable counter-axis gap handle");
    }
    if (crossGap) {
      for (const name of ["Unwrapped", "Single line", "Sibling"]) {
        await page.locator(".layers button").filter({ hasText: new RegExp("^" + name + "$") }).click();
        const row = await page.evaluate(name => window.workspaceRows.find(row => row.name === name), name);
        const mark = { x: row.x + row.width / 2, y: row.y + row.height / 2 };
        const at = await point(mark);
        await page.mouse.move(at.x, at.y);
        assert.equal(await tick(mark), false, name + ": exposed a counter-axis gap handle");
        await expect(canvas).not.toHaveCSS("cursor", /^(ew|ns)-resize$/);
        await page.mouse.down();
        await move(at, 12);
        await page.keyboard.press("Escape");
        await page.mouse.up();
        await idle(0);
        assert.deepEqual(await edits(), [], name + ": sent an edit");
      }
    }
    await column.click();
    await check(canvasGap + " open", 0, start);
    const from = await point(marks[0]);
    await page.mouse.move(from.x, from.y);
    assert.equal(await tick(marks[0]), true, canvasGap + (crossGap ? ": missing counter-axis gap handle" : ": missing Core gap handle"));
    if (crossGap) {
      await page.mouse.move(from.x + (horizontal ? 0 : 10), from.y + (horizontal ? 10 : 0));
      await expect(canvas).toHaveCSS("cursor", horizontal ? "ew-resize" : "ns-resize");
    }
    if (canvasGap === "column") {
      const [, blue] = picked(expected[0]);
      const edge = { x: blue.x + 1, y: blue.y + blue.height / 2 };
      const pixels = () => canvas.evaluate((c, { x, y }) => {
        const ctx = c.getContext("2d"), { a, e, f } = ctx.getTransform();
        return Array.from(ctx.getImageData(Math.floor(e + x * a) - 2, Math.floor(f + y * a) - 2, 4, 4).data);
      }, edge);
      const before = await pixels();
      const child = await point({ x: marks[0].x, y: blue.y + blue.height - 2 });
      await page.mouse.move(child.x, child.y);
      assert.notDeepEqual(await pixels(), before, canvasGap + ": gap overlay suppressed child hover");
      await page.mouse.click(child.x, child.y);
      await expect(page.locator(".layers button").filter({ hasText: /^Blue$/ })).toHaveAttribute("aria-pressed", "true");
      await idle(0);
      assert.deepEqual(await edits(), [], canvasGap + ": pressing the child edited the gap");
      await column.click();
      await idle(0);
      await page.mouse.move(from.x, from.y);
      const zoom = page.getByRole("combobox", { name: "Canvas zoom", exact: true });
      await zoom.selectOption("0.5");
      await expect.poll(async () => (await point(marks[0])).scale).toBe(0.5);
      const center = await point(marks[0]);
      const tip = { ...center, x: center.x + 10 };
      await page.mouse.move(tip.x, tip.y);
      await expect(canvas).toHaveCSS("cursor", "ns-resize");
      await page.mouse.down();
      await move(tip, value - start);
      await expect.poll(() => tick(marks[1])).toBe(true);
      await page.keyboard.press("Escape");
      await page.mouse.up();
      await idle(0);
      assert.deepEqual(await edits(), [], canvasGap + ": canceling a zoomed tip drag committed a gap edit");
      await zoom.selectOption("fit");
      await expect.poll(async () => (await point(marks[0])).scale).toBe(1);
    }
    const origin = await point(marks[0]);
    await page.mouse.move(origin.x, origin.y);
    await page.mouse.down();
    await page.mouse.up();
    assert.deepEqual(await edits(), [], canvasGap + ": click committed a gap edit");
    await page.mouse.down();
    await move(origin, value - start);
    await move(origin, 0);
    await page.mouse.up();
    await idle(0);
    await expect(page.getByTestId("undo")).toBeDisabled();
    assert.deepEqual(await edits(), [], canvasGap + ": returning to the starting gap committed an edit");
    if (values["suppress-canvas-gap-paint"]) await canvas.evaluate(c => {
      c.getContext("2d").drawImage = () => {};
    });
    await page.mouse.down();
    await move(origin, value - start + 0.25);
    await expect.poll(() => tick(marks[1])).toBe(true);
    await checkPixels(canvasGap + " drag preview", 0, picked(preview));
    await idle(0);
    assert.deepEqual(await worker(root.id), projected(expected[0]), canvasGap + ": preview changed the worker projection");
    assert.deepEqual(await edits(), [], canvasGap + ": preview sent an edit");
    await expect(field).toHaveValue(String(start));
    if (visual) await page.screenshot({ path: visual });
    await page.keyboard.press("Escape");
    await page.mouse.up();
    await check(canvasGap + " Escape", 0, start);
    assert.deepEqual(await edits(), [], canvasGap + ": Escape committed a gap edit");
    await page.mouse.move(origin.x, origin.y);
    await page.mouse.down();
    await move(origin, value - start + 0.25);
    await page.mouse.up();
    await check(canvasGap + " release", 1, value);
    assert.deepEqual(await edits(), [command(value)]);
    const stop = await point(marks[1]);
    await page.mouse.move(stop.x, stop.y);
    await page.mouse.down();
    await move(stop, -value - 12);
    await page.mouse.up();
    await check(canvasGap + " clamp", 2, 0);
    assert.deepEqual(await edits(), [command(value), command(0)]);
    await page.mouse.move(stop.x + 3, stop.y + 3);
    assert.equal(await tick(marks[0]), false, canvasGap + ": zero gap exposed a handle");
    for (const [action, revision, spacing] of [["undo", 3, value], ["undo", 4, start],
      ["redo", 5, value], ["redo", 6, 0]]) {
      await page.getByTestId(action).click();
      await check(canvasGap + " " + action, revision, spacing);
    }
    assert.deepEqual(await edits(), [command(value), command(0), { kind: "undo" }, { kind: "undo" },
      { kind: "redo" }, { kind: "redo" }]);
    console.log("Passed workspace canvas " + (crossGap ? "counter-axis" : "primary") + " gap for " +
      canvasGap + " · Chromium " + browser.version());
  } else if (reorder) {
    const [root, , blue] = expected[0];
    const layer = name => page.locator(".layers button").filter({ hasText: new RegExp("^" + name + "$") });
    const drag = async (source, target, ratio) => {
      const from = await layer(source).boundingBox(), to = await layer(target).boundingBox();
      assert.ok(from && to, "Missing Layers drag source or target");
      await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
      await page.mouse.down();
      await page.mouse.move(to.x + to.width / 2, to.y + to.height * ratio, { steps: 8 });
      await page.mouse.up();
    };
    const history = [];
    const check = async stage => {
      const revision = history.length, boxes = expected[revision];
      await idle(revision);
      assert.deepEqual(await page.locator(`.layers button[data-parent="${root.id}"]`).allTextContents(),
        boxes.slice(1).map(box => box.name), stage + ": Layers order");
      assert.deepEqual(await page.evaluate(id => {
        const row = window.workspaceRows.find(row => row.id === id);
        return [row, ...row.contents].map(({ id, name, x, y, width, height }) => ({ id, name, x, y, width, height }));
      }, root.id), boxes, stage + ": settled worker boxes and child order");
      assert.deepEqual(await intents(), history);
      await checkPixels(stage, revision, [boxes[0], boxes.find(box => box.name === "Blue"), boxes.find(box => box.name === "Orange")]);
    };
    const first = { kind: "layout", id: blue.id, field: "childOrder", value: 3 };
    if (canvasReorder) {
      const drops = JSON.parse(await readFile(join(work, "canvas-drops.json"), "utf8"));
      const point = ({ x, y }, dx = 0, dy = 0) => canvas.evaluate((c, { x, y }) => {
        const rect = c.getBoundingClientRect(), { a, e, f } = c.getContext("2d").getTransform();
        return { x: rect.left + e + x * a, y: rect.top + f + y * a };
      }, { x: x + dx, y: y + dy });
      const center = ({ x, y, width, height }) => ({ x: x + width / 2, y: y + height / 2 });
      const marker = ({ x, y }) => canvas.evaluate((c, { x, y }) => {
        const ctx = c.getContext("2d"), { a, e, f } = ctx.getTransform();
        const { data } = ctx.getImageData(Math.floor(e + x * a) - 1, Math.floor(f + y * a) - 1, 3, 3);
        for (let i = 0; i < data.length; i += 4)
          if (data[i] === 59 && data[i + 1] === 130 && data[i + 2] === 245 && data[i + 3] === 255) return true;
        return false;
      }, { x, y });
      const startDrag = async (from, to, steps = 8) => {
        await page.mouse.move(from.x, from.y);
        await page.mouse.down();
        await page.mouse.move(to.x, to.y, { steps });
      };
      await check(canvasReorder + " open");
      for (const [i, drop] of drops.entries()) {
        const stage = canvasReorder + (i ? " backward" : " forward");
        await startDrag(await point(drop.grab), await point(drop.grab, drop.dx, drop.dy));
        await idle(i);
        assert.deepEqual(await intents(), history, stage + ": preview sent an edit");
        assert.equal(await marker(drop.marker), true, stage + ": missing Core placement indicator");
        await check(stage + " preview");
        if (visual && i === 0) await page.screenshot({ path: visual });
        if (values["suppress-canvas-reorder-paint"]) await canvas.evaluate(canvas => {
          canvas.getContext("2d").drawImage = () => {};
        });
        await page.mouse.up();
        history.push({ ...first, value: drop.value });
        assert.deepEqual(await intents(), history, stage + ": incorrect canvas reorder intent");
        await check(stage + " drop");
      }
      const current = name => center(expected[2].find(box => box.name === name));
      const blueCenter = current("Blue");
      const source = await point(blueCenter);
      const to = await point(drops[0].grab, drops[0].dx, drops[0].dy);
      await startDrag(source, { x: source.x + 2, y: source.y }, 1);
      assert.equal(await marker(drops[0].marker), false, "Subthreshold drag drew a reorder preview");
      await page.mouse.up();
      await startDrag(source, await point(blueCenter, canvasReorder === "column" ? 6 : 0,
        canvasReorder === "column" ? 0 : 5));
      assert.equal(await marker(drops[0].marker), false, "Unchanged slot drew a reorder preview");
      await page.mouse.up();
      await startDrag(source, to);
      assert.equal(await marker(drops[0].marker), true, "Escape test did not reach a reorder preview");
      await page.keyboard.press("Escape");
      await page.mouse.up();
      assert.equal(await marker(drops[0].marker), false, "Escape left a reorder preview");
      const frame = expected[2][0];
      await startDrag(source, await point({ x: frame.x + frame.width + 80, y: frame.y + frame.height + 80 }));
      await page.mouse.up();
      await startDrag(await point(current("Absolute")), await point(current("Orange")));
      await page.mouse.up();
      await check(canvasReorder + " short, no-op, cancelled, outside and absolute drags");
      await expect(layer("Absolute")).toHaveAttribute("aria-pressed", "true");
      assert.deepEqual(await page.evaluate(() => window.workspaceIntents.filter(intent => intent.kind === "move")), []);
      await layer("Blue").click();
    } else {
      await layer("Blue").click();
      await check("Open flex");
      if (values["suppress-reorder-paint"]) await canvas.evaluate(canvas => {
        canvas.getContext("2d").drawImage = () => {};
      });
      await drag("Blue", "Orange", 0.8);
      assert.deepEqual(await intents(), [first], "Layers after-drop did not send a child-order intent");
      history.push(first);
      await check("Drop after Orange");
      await drag("Blue", "Orange", 0.2);
      history.push({ ...first, value: 2 });
      await check("Drop before Orange");
      await drag("Blue", "Orange", 0.2);
      await drag("Blue", "Absolute", 0.8);
      await drag("Blue", "Hidden", 0.8);
      await drag("Absolute", "Blue", 0.8);
      await drag("Blue", "Column", 0.5);
      await check("No-op and ineligible drops");
    }
    assert.deepEqual(await page.evaluate(() => window.workspaceIntents.filter(intent => intent.kind === "reparent")), []);
    for (const kind of ["undo", "redo"]) {
      for (let i = 0; i < 2; i++) {
        await page.getByTestId(kind).click();
        history.push({ kind });
        await check(kind + " " + (i + 1));
      }
    }
    await expect(layer("Blue")).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("redo")).toBeDisabled();
    assert.deepEqual(errors, []);
    if (visual && !canvasReorder) await page.screenshot({ path: visual });
    console.log("Passed workspace " + (canvasReorder ? canvasReorder + " canvas" : "flex child") +
      " reorder, canvas repaint and one-step history · Chromium " + browser.version());
  } else if (values["grid-tracks"]) {
    const templates = JSON.parse(await readFile(join(work, "grid-tracks.json"), "utf8"));
    const [root] = expected[0], fields = ["gridTemplateColumns", "gridTemplateRows"];
    const layer = name => page.locator(".layers button").filter({ hasText: new RegExp("^" + name + "$") });
    const grid = layer("Grid"), addColumn = page.getByRole("button", { name: "Add column", exact: true });
    const addRow = page.getByRole("button", { name: "Add row", exact: true });
    const size = name => page.getByRole("combobox", { name, exact: true });
    const amount = name => page.getByRole("spinbutton", { name, exact: true });
    const remove = name => page.getByRole("button", { name, exact: true });
    await expect(addColumn).toBeHidden();
    await layer("Flex").click();
    await expect(addColumn).toBeHidden();
    await grid.click();
    await expect(grid).toHaveAttribute("aria-pressed", "true");
    assert.equal(await addColumn.isVisible(), true, "Selected grid has no inspector Add column control");
    const point = await siblingPoint();
    assert.ok(point, "Missing green sibling on the canvas");
    await canvas.click({ position: point, modifiers: ["Shift"] });
    await expect(layer("Sibling")).toHaveAttribute("aria-pressed", "true");
    await expect(addColumn).toBeHidden();
    await grid.click();
    const child = await colorPoint([0, 128, 255]);
    assert.ok(child, "Missing blue grid child on the canvas");
    await canvas.click({ position: child });
    await expect(board).toHaveAttribute("data-selection", expected[0].find(row => row.name === "Blue").id);
    await expect(addColumn).toBeHidden();
    await grid.click();

    const history = [];
    const checkTracks = async stage => {
      const index = history.length, revision = index + 1;
      await idle(revision);
      const result = await page.evaluate(({ id, fields }) => {
        const row = window.workspaceRows.find(row => row.id === id);
        return {
          tracks: fields.map(field => row[field]),
          boxes: [row, ...row.contents].map(({ id, name, x, y, width, height }) => ({ id, name, x, y, width, height })),
        };
      }, { id: root.id, fields });
      assert.deepEqual(result.tracks, templates[index], stage + ": worker grid templates");
      assert.deepEqual(result.boxes, expected[index], stage + ": settled worker boxes");
      for (const [axis, tracks] of templates[index].entries()) {
        const group = page.locator('[data-grid-tracks="' + fields[axis] + '"]');
        await expect(group.getByRole("combobox")).toHaveCount(tracks.length);
        for (const [i, { sizing, value }] of tracks.entries()) {
          const name = (axis ? "Rows " : "Columns ") + (i + 1);
          await expect(size(name)).toHaveValue(sizing);
          if (sizing === "AUTO") await expect(amount(name + " (px)")).toBeHidden();
          else await expect(amount(name + (sizing === "FR" ? " (fr)" : " (px)"))).toHaveValue(String(value));
        }
      }
      assert.deepEqual(await intents(), history);
      const boxes = expected[index];
      await checkPixels(stage, revision, [boxes[0], boxes.find(box => box.name === "Blue"), boxes.find(box => box.name === "Orange")]);
    };
    await checkTracks("Open grid");
    assert.deepEqual(await size("Columns 1").locator("option").allTextContents(), ["Fill (fr)", "Fixed (px)", "Auto"]);
    const first = amount("Columns 1 (fr)");
    for (const [value, key] of [["", "Enter"], ["-1", "Enter"], ["1", "Enter"], ["3", "Escape"]]) {
      await first.fill(value);
      await first.press(key);
      await expect(first).toHaveValue("1");
    }
    assert.deepEqual(await intents(), []);
    if (values["suppress-grid-track-paint"]) await canvas.evaluate(canvas => {
      canvas.getContext("2d").drawImage = () => {};
    });
    const change = async (axis, value, action) => {
      await action();
      history.push({ kind: "layout", id: root.id, field: fields[axis], value });
      await checkTracks(fields[axis] + " " + value.op);
    };
    await change(0, { op: "sizing", index: 0, sizing: "FIXED" }, () => size("Columns 1").selectOption("FIXED"));
    await change(0, { op: "value", index: 0, value: 77.5 }, async () => {
      const input = amount("Columns 1 (px)");
      await input.fill("77.5");
      await input.press("Tab");
      await expect(size("Columns 1")).toBeFocused();
    });
    await change(0, { op: "add" }, () => addColumn.click());
    await change(1, { op: "add" }, () => addRow.click());
    await change(1, { op: "sizing", index: 0, sizing: "AUTO" }, () => size("Rows 1").selectOption("AUTO"));
    await change(1, { op: "remove", index: 2 }, () => remove("Remove row 3").click());
    await change(0, { op: "remove", index: 2 }, () => remove("Remove column 3").click());
    const count = history.length;
    for (const kind of ["undo", "redo"]) {
      for (let i = 0; i < count; i++) {
        await page.getByTestId(kind).click();
        history.push({ kind });
        await checkTracks(kind + " " + (i + 1));
      }
    }
    await expect(page.getByTestId("redo")).toBeDisabled();
    assert.deepEqual(errors, []);
    if (visual) await page.screenshot({ path: visual });
    console.log("Passed workspace grid tracks, canvas repaint and one-step history · Chromium " + browser.version());
  } else if (values["fill-sizing"]) {
    const width = page.getByRole("combobox", { name: "Width", exact: true });
    const height = page.getByRole("combobox", { name: "Height", exact: true });
    const undo = page.getByTestId("undo"), redo = page.getByTestId("redo");
    const [root, child] = expected[0];
    const options = async (widthChoices, heightChoices = widthChoices) => {
      for (const [menu, choices] of [[width, widthChoices], [height, heightChoices]]) {
        await expect(menu).toBeVisible();
        assert.deepEqual(await menu.locator("option:not([hidden]):not([disabled])").allTextContents(), choices);
      }
    };
    await expect(width).toBeHidden();
    await column.click();
    await options(["Fixed", "Hug", "Add min width", "Add max width"], ["Fixed", "Hug", "Add min height", "Add max height"]);
    const plain = page.locator(".layers button").filter({ hasText: /^Plain$/ });
    await plain.click();
    const freeformPoint = await colorPoint([255, 0, 255]);
    assert.ok(freeformPoint, "Missing freeform child on the canvas");
    await canvas.click({ position: freeformPoint });
    await expect(page.locator(".layers button").filter({ hasText: /^Freeform child$/ }))
      .toHaveAttribute("aria-pressed", "true");
    await expect(width).toBeHidden();
    await column.click();
    const point = await colorPoint([0, 128, 255]);
    assert.ok(point, "Missing auto-layout child on the canvas");
    await canvas.click({ position: point });
    await expect(board).toHaveAttribute("data-selection", child.id);
    assert.equal(await width.count(), 1, "Selected auto-layout child has no inspector Width sizing control");
    assert.equal(await width.isVisible(), true, "Selected auto-layout child has no visible Width sizing control");
    await options(["Fixed", "Fill"]);
    const history = [], modes = [["FIXED", "FIXED"]];
    const checkFill = async (stage, state) => {
      const revision = history.length;
      await idle(revision);
      await expect(width).toHaveValue(modes[state][0]);
      await expect(height).toHaveValue(modes[state][1]);
      await expect(board).toHaveAttribute("data-dirty", String(state !== 0));
      const projected = await page.evaluate(id => {
        const row = window.workspaceRows.find(row => row.id === id);
        return [row, ...row.contents].map(({ id, name, x, y, width, height }) => ({ id, name, x, y, width, height }));
      }, root.id);
      assert.deepEqual(projected, expected[revision], stage + ": settled worker boxes");
      assert.deepEqual(await intents(), history);
      await checkPixels(stage, revision, expected[revision]);
      console.log("  Blue " + projected[1].width + " × " + projected[1].height);
    };
    await width.selectOption("FIXED");
    await checkFill("Open fixed child", 0);
    await expect(undo).toBeDisabled();
    await expect(redo).toBeDisabled();
    if (values["suppress-fill-paint"]) await canvas.evaluate(canvas => {
      canvas.getContext("2d").drawImage = () => {};
    });
    for (const [axis, menu, field, value] of [[0, width, "widthSizing", "FILL"], [1, height, "heightSizing", "FILL"],
      [0, width, "widthSizing", "FIXED"], [1, height, "heightSizing", "FIXED"]]) {
      const next = [...modes.at(-1)];
      next[axis] = value;
      modes.push(next);
      await menu.selectOption(value);
      history.push({ kind: "layout", id: child.id, field, value });
      await checkFill(field + " " + value, modes.length - 1);
      if (visual && modes.length === 3) await page.screenshot({ path: visual });
    }
    for (let state = 3; state >= 0; state--) {
      await undo.click();
      history.push({ kind: "undo" });
      await checkFill("Undo to edit " + state, state);
    }
    await expect(undo).toBeDisabled();
    for (let state = 1; state <= 4; state++) {
      await redo.click();
      history.push({ kind: "redo" });
      await checkFill("Redo edit " + state, state);
    }
    await expect(redo).toBeDisabled();
    const nested = page.locator(".layers button").filter({ hasText: /^Nested layout child$/ });
    await nested.click();
    await expect(nested).toHaveAttribute("aria-pressed", "true");
    await options(["Fixed", "Hug", "Fill"]);
    assert.deepEqual(errors, []);
    console.log("Passed workspace child Fill and Fixed sizing, canvas repaint and one-step history · Chromium " + browser.version());
  } else if (values.wrap) {
    const layer = name => page.locator(".layers button").filter({ hasText: new RegExp("^" + name + "$") });
    const wrap = page.getByRole("button", { name: "Wrap layout", exact: true });
    const auto = page.getByRole("button", { name: "Horizontal gap: Auto", exact: true });
    const horizontalGap = page.getByRole("spinbutton", { name: "Horizontal gap", exact: true });
    const verticalGap = page.getByRole("spinbutton", { name: "Vertical gap", exact: true });
    const undo = page.getByTestId("undo"), redo = page.getByTestId("redo");
    const rowLayer = layer("Row");
    const id = expected[0][0].id;
    await expect(wrap).toBeHidden();
    await expect(verticalGap).toBeHidden();
    for (const name of ["Sibling", "Plain", "Grid"]) {
      const target = layer(name);
      await target.click();
      await expect(target).toHaveAttribute("aria-pressed", "true");
      await expect(wrap).toBeHidden();
      if (name !== "Grid") await expect(verticalGap).toBeHidden();
    }
    await rowLayer.click();
    await expect(rowLayer).toHaveAttribute("aria-pressed", "true");
    assert.equal(await wrap.count(), 1, "Selected flex frame has no inspector Wrap layout control");
    const point = await colorPoint([0, 128, 255]);
    assert.ok(point, "Missing blue child on the canvas");
    await canvas.click({ position: point });
    await expect(board).toHaveAttribute("data-selection", expected[0][1].id);
    await expect(wrap).toBeHidden();
    await expect(verticalGap).toBeHidden();
    await rowLayer.click();
    await expect(rowLayer).toHaveAttribute("aria-pressed", "true");
    const history = [];
    const checkWrap = async (stage, revision, wrapped, autoState, counterGap) => {
      await idle(revision);
      await expect(board).toHaveAttribute("data-dirty", String(revision !== 0 && revision !== 4));
      await expect(wrap).toHaveAttribute("aria-pressed", String(wrapped));
      if (wrapped) {
        await expect(auto).toBeHidden();
        await expect(horizontalGap).toBeVisible();
        await expect(horizontalGap).toHaveValue("8");
        await expect(verticalGap).toBeVisible();
        if (counterGap != null) await expect(verticalGap).toHaveValue(String(counterGap));
      } else {
        await expect(verticalGap).toBeHidden();
        await expect(auto).toBeVisible();
        await expect(auto).toHaveAttribute("aria-pressed", String(autoState));
        await (autoState ? expect(horizontalGap).toBeHidden() : expect(horizontalGap).toBeVisible());
      }
      const projected = await page.evaluate(id => {
        const row = window.workspaceRows.find(row => row.id === id);
        return [row, ...(row.parts ?? row.contents ?? [])].map(({ id, name, x, y, width, height }) =>
          ({ id, name, x, y, width, height }));
      }, id);
      assert.deepEqual(projected, expected[revision], stage + ": settled worker boxes");
      assert.deepEqual(await intents(), history);
      await checkPixels(stage, revision, expected[revision]);
    };
    await checkWrap("Open no-wrap", 0, false, true);
    await expect(undo).toBeDisabled();
    await expect(redo).toBeDisabled();
    if (values["suppress-wrap-paint"]) await canvas.evaluate(canvas => {
      canvas.getContext("2d").drawImage = () => {};
    });
    await wrap.click();
    history.push({ kind: "layout", id, field: "layoutWrap", value: "WRAP" });
    await checkWrap("Enable wrap", 1, true, false, 6);
    for (const value of ["", "-1", "6"]) {
      await verticalGap.fill(value);
      await verticalGap.press("Tab");
      await expect(verticalGap).toHaveValue("6");
    }
    await verticalGap.fill("20");
    await verticalGap.press("Escape");
    await expect(verticalGap).toHaveValue("6");
    assert.deepEqual(await intents(), history);
    await verticalGap.fill("20");
    await verticalGap.press("Enter");
    history.push({ kind: "layout", id, field: "counterAxisSpacing", value: 20 });
    await checkWrap("Set counter-axis gap", 2, true, false, 20);
    await undo.click();
    history.push({ kind: "undo" });
    await checkWrap("Undo counter-axis gap", 3, true, false, 6);
    await undo.click();
    history.push({ kind: "undo" });
    await checkWrap("Undo wrap", 4, false, true);
    await expect(undo).toBeDisabled();
    await redo.click();
    history.push({ kind: "redo" });
    await checkWrap("Redo wrap", 5, true, false, 6);
    await redo.click();
    history.push({ kind: "redo" });
    await checkWrap("Redo counter-axis gap", 6, true, false, 20);
    await expect(redo).toBeDisabled();
    if (visual) await page.screenshot({ path: visual });
    await wrap.click();
    history.push({ kind: "layout", id, field: "layoutWrap", value: "NO_WRAP" });
    await checkWrap("Disable wrap", 7, false, false);
    assert.deepEqual(errors, []);
    console.log("Passed workspace flex wrap, counter-axis gap, canvas repaint and one-step history · Chromium " + browser.version());
  } else if (values["grid-mode"]) {
    const flow = page.getByRole("combobox", { name: "Flow", exact: true });
    const horizontalGap = page.getByRole("spinbutton", { name: "Horizontal gap", exact: true });
    const verticalGap = page.getByRole("spinbutton", { name: "Vertical gap", exact: true });
    const padding = page.getByRole("button", { name: "Individual padding", exact: true });
    const sibling = page.locator(".layers button").filter({ hasText: /^Sibling$/ });
    const undo = page.getByTestId("undo"), redo = page.getByTestId("redo");
    const id = expected[0][0].id;
    await expect(flow).toBeHidden();
    await sibling.click();
    await expect(sibling).toHaveAttribute("aria-pressed", "true");
    await expect(flow).toBeHidden();
    await column.click();
    await expect(column).toHaveAttribute("aria-pressed", "true");
    assert.equal(await flow.count(), 1, "Selected freeform frame has no inspector Flow control");
    const point = await colorPoint([0, 128, 255]);
    assert.ok(point, "Missing blue child on the canvas");
    await canvas.click({ position: point });
    await expect(board).toHaveAttribute("data-selection", expected[0][1].id);
    await expect(flow).toBeHidden();
    await column.click();
    await expect(flow.locator("option")).toHaveText(["Freeform", "Vertical layout", "Horizontal layout", "Grid layout"]);
    const history = [];
    const checkMode = async (stage, revision, mode) => {
      await idle(revision);
      await expect(flow).toHaveValue(mode);
      await expect(board).toHaveAttribute("data-dirty", String(revision !== 0 && revision !== 2));
      await (mode === "GRID" || mode === "HORIZONTAL" ? expect(horizontalGap).toBeVisible() : expect(horizontalGap).toBeHidden());
      await (mode === "GRID" || mode === "VERTICAL" ? expect(verticalGap).toBeVisible() : expect(verticalGap).toBeHidden());
      await (mode === "NONE" ? expect(padding).toBeHidden() : expect(padding).toBeVisible());
      const projected = await page.evaluate(id => {
        const row = window.workspaceRows.find(row => row.id === id);
        return [row, ...(row.parts ?? row.contents ?? [])].map(({ id, name, x, y, width, height }) =>
          ({ id, name, x, y, width, height }));
      }, id);
      assert.deepEqual(projected, expected[revision], stage + ": settled worker boxes");
      assert.deepEqual(await intents(), history);
      await checkPixels(stage, revision, expected[revision]);
    };
    const setMode = async (mode, revision, stage) => {
      await flow.selectOption(mode);
      history.push({ kind: "layout", id, field: "layoutMode", value: mode });
      await checkMode(stage, revision, mode);
    };
    await checkMode("Open freeform", 0, "NONE");
    await expect(undo).toBeDisabled();
    await expect(redo).toBeDisabled();
    await flow.selectOption("NONE");
    assert.deepEqual(await intents(), []);
    if (values["suppress-grid-mode-paint"]) await canvas.evaluate(canvas => {
      canvas.getContext("2d").drawImage = () => {};
    });
    await setMode("GRID", 1, "Create grid");
    await undo.click();
    history.push({ kind: "undo" });
    await checkMode("Undo grid", 2, "NONE");
    await expect(undo).toBeDisabled();
    await redo.click();
    history.push({ kind: "redo" });
    await checkMode("Redo grid", 3, "GRID");
    await expect(redo).toBeDisabled();
    if (visual) await page.screenshot({ path: visual });
    await setMode("VERTICAL", 4, "Switch to vertical");
    await setMode("HORIZONTAL", 5, "Switch to horizontal");
    await setMode("NONE", 6, "Switch to freeform");
    assert.deepEqual(errors, []);
    console.log("Passed workspace Flow modes, canvas repaint and one-step grid history · Chromium " + browser.version());
  } else if (values["grid-reopen"]) {
    const { edits, boxes: [frame, orange, blue] } = JSON.parse(await readFile(gridOracle, "utf8"));
    let revision = 1;
    for (const [id, changes] of edits) {
      await page.evaluate(({ id, changes }) => window.testEditContent(id, changes), { id, changes });
      await idle(++revision);
    }
    const selectGrid = async tab => {
      const grid = tab.locator(".layers button").filter({ hasText: /^Grid$/ });
      await grid.click();
      await expect(grid).toHaveAttribute("aria-pressed", "true");
      return ["Horizontal gap", "Vertical gap"].map(name => tab.getByRole("spinbutton", { name, exact: true }));
    };
    const inputs = await selectGrid(page);
    for (const [index, value] of ["18", "24"].entries()) {
      await inputs[index].fill(value);
      await inputs[index].press("Enter");
      await idle(++revision);
    }
    const boxes = [frame, blue, orange];
    await checkPixels("Edited grid", revision, boxes);
    await page.getByTestId("save").click();
    await expect(board).toHaveAttribute("data-saved", String(revision));
    const pending = page.waitForEvent("download");
    await page.getByRole("link", { name: "Download FIG" }).click();
    const download = await pending;
    const copy = join(work, "layout copy.fig");
    await download.saveAs(copy);
    const decoder = await readFile(new URL("./fig-grid-reopen.mjs", import.meta.url), "utf8");
    execFileSync(values.bun, ["-e", decoder, copy, gridOracle, join(work, "engine/archive.mjs")],
      { cwd: source, stdio: "inherit" });
    await page.close();
    const reopened = await openWorkspace(copy);
    await reopened.idle(0);
    const [columnGap, rowGap] = await selectGrid(reopened.page);
    await expect(columnGap).toHaveValue("18");
    await expect(rowGap).toHaveValue("24");
    await expect(reopened.board).toHaveAttribute("data-dirty", "false");
    await expect(reopened.page.getByTestId("undo")).toBeDisabled();
    await expect(reopened.page.getByTestId("redo")).toBeDisabled();
    await checkPixels("Reopened grid", 0, boxes, reopened.canvas);
    assert.deepEqual(errors, []);
    if (visual) await reopened.page.screenshot({ path: visual });
    console.log("Passed workspace grid FIG save and fresh reopen · Chromium " + browser.version());
  } else if (values["grid-gaps"]) {
    const columnGap = page.getByRole("spinbutton", { name: "Horizontal gap", exact: true });
    const rowGap = page.getByRole("spinbutton", { name: "Vertical gap", exact: true });
    const layer = name => page.locator(".layers button").filter({ hasText: new RegExp("^" + name + "$") });
    const grid = layer("Grid"), sibling = layer("Sibling"), flex = layer("Flex");
    const hidden = async () => {
      await expect(columnGap).toBeHidden();
      await expect(rowGap).toBeHidden();
    };
    await hidden();
    await flex.click();
    await expect(columnGap).toBeVisible();
    await expect(rowGap).toBeHidden();
    await sibling.click();
    await hidden();
    await grid.click();
    await expect(grid).toHaveAttribute("aria-pressed", "true");
    assert.equal(await columnGap.count(), 1, "Selected grid frame has no inspector column gap control");
    assert.equal(await rowGap.count(), 1, "Selected grid frame has no inspector row gap control");
    const point = await siblingPoint();
    assert.ok(point, "Missing green sibling on the canvas");
    await canvas.click({ position: point, modifiers: ["Shift"] });
    await expect(grid).toHaveAttribute("aria-pressed", "true");
    await expect(sibling).toHaveAttribute("aria-pressed", "true");
    await hidden();
    await grid.click();
    const childPoint = await colorPoint([0, 128, 255]);
    assert.ok(childPoint, "Missing blue grid child on the canvas");
    await canvas.click({ position: childPoint });
    await expect(board).toHaveAttribute("data-selection", expected[0][1].id);
    await hidden();
    await grid.click();
    const history = [];
    const checkGaps = async (stage, index, horizontal, vertical) => {
      await idle(index + 1);
      await expect(columnGap).toHaveValue(String(horizontal));
      await expect(rowGap).toHaveValue(String(vertical));
      await checkPixels(stage, index + 1, expected[index]);
      assert.deepEqual(await intents(), history);
    };
    await checkGaps("Open grid", 0, 0, 0);
    for (const [input, value, key] of [[columnGap, "", "Enter"], [rowGap, "-1", "Enter"],
      [columnGap, "0", "Enter"], [rowGap, "12", "Escape"]]) {
      await input.fill(value);
      await input.press(key);
      await expect(input).toHaveValue("0");
    }
    assert.deepEqual(await intents(), []);
    if (values["suppress-gap-paint"]) await canvas.evaluate(canvas => {
      canvas.getContext("2d").drawImage = () => {};
    });
    await columnGap.fill("18");
    await columnGap.press("Tab");
    history.push({ kind: "layout", id: expected[0][0].id, field: "gridColumnGap", value: 18 });
    await checkGaps("Column gap edit", 1, 18, 0);
    await expect(rowGap).toBeFocused();
    await rowGap.fill("24");
    await rowGap.press("Enter");
    history.push({ kind: "layout", id: expected[0][0].id, field: "gridRowGap", value: 24 });
    await checkGaps("Row gap edit", 2, 18, 24);
    for (const [kind, stage, index, horizontal, vertical] of [
      ["undo", "Undo row gap", 3, 18, 0], ["undo", "Undo column gap", 4, 0, 0],
      ["redo", "Redo column gap", 5, 18, 0], ["redo", "Redo row gap", 6, 18, 24],
    ]) {
      await page.getByTestId(kind).click();
      history.push({ kind });
      await checkGaps(stage, index, horizontal, vertical);
    }
    await expect(page.getByTestId("redo")).toBeDisabled();
    if (visual) await page.screenshot({ path: visual });
    assert.deepEqual(errors, []);
    console.log("Passed workspace grid gaps, canvas repaint and one-step history · Chromium " + browser.version());
  } else if (sizeLimit) {
    const limits = JSON.parse(await readFile(join(work, "limits.json"), "utf8"));
    const { id } = expected[0][0];
    const dimension = key => key.endsWith("Height") ? "height" : "width";
    const current = sizeLimit === "current";
    const liveLimit = {
      previewMinHeight: { field: "minHeight", first: 68, last: 116, pending: 96, skipped: 105 },
      previewMaxHeight: { field: "maxHeight", first: 28, last: 0, pending: 24, skipped: 20 },
      previewMinWidth: { field: "minWidth", first: 112, last: 236, pending: 136, skipped: 164 },
      previewMaxWidth: { field: "maxWidth", first: 76, last: 0, pending: 64, skipped: 48 },
    }[sizeLimit];
    const firstLimit = liveLimit?.field ?? (current ? "minHeight" : sizeLimit);
    const previewMax = liveLimit && firstLimit.startsWith("max");
    const axis = dimension(firstLimit);
    const vertical = axis === "height";
    const minimum = vertical ? "minHeight" : "minWidth";
    const initial = expected[0][0][axis];
    assert.ok(!Number.isInteger(initial), "Fixture must distinguish rounded and exact size");
    if (previewMax) {
      assert.equal(limits[1][firstLimit], 0);
      assert.equal(limits[1][minimum], 16);
      assert.equal(expected[1][0][axis], 16);
      assert.equal(limits[5][firstLimit], 0);
      assert.equal(limits[5][minimum], null);
      assert.equal(expected[5][0][axis], 0);
    } else if (liveLimit && !vertical) {
      assert.equal(limits[1].minWidth, 236);
      assert.equal(limits[1].maxWidth, 126);
      assert.equal(expected[1][0].width, 236);
      assert.ok(expected[1][1].x > expected[0][0].x + initial, "Blue must move beyond the original frame");
      assert.equal(expected[5][0].width, 76);
    } else if (liveLimit) assert.equal(limits[1].minHeight, 116);
    else assert.equal(limits[1][firstLimit], Math.round(initial));
    const maximum = sizeLimit.startsWith("max");
    const cap = vertical ? 28 : 76;
    if (sizeLimit === "maxHeight") {
      assert.equal(expected[2][0].height, cap);
      assert.equal(expected[3][0].height, 0);
      assert.equal(expected[4][0].height, initial);
      assert.equal(expected[10][0].height, limits[10].minHeight);
    }
    const names = { minWidth: "Min W", maxWidth: "Max W", minHeight: "Min H", maxHeight: "Max H" };
    const action = (key, remove) => (remove ? "Remove " : "Add ") + (key.startsWith("max") ? "max " : "min ") + dimension(key);
    const sizing = (page, key) => page.getByRole("combobox", { name: dimension(key) === "height" ? "Height" : "Width", exact: true });
    const field = (page, key) => page.getByRole("spinbutton", { name: names[key], exact: true });
    const menu = (page, key) => page.getByRole("combobox", { name: names[key], exact: true });
    const setLabel = key => "Set to current " + dimension(key);
    const history = [];
    const check = async (revision, workspace = original, localRevision = workspace === original ? revision : 0) => {
      await workspace.idle(localRevision);
      await expect(workspace.column).toHaveAttribute("aria-pressed", "true");
      await expect(sizing(workspace.page, "minWidth")).toHaveValue("HUG");
      await expect(sizing(workspace.page, "minHeight")).toHaveValue(vertical || liveLimit ? "HUG" : "FIXED");
      for (const [key, value] of Object.entries(limits[revision])) {
        const name = action(key, value != null);
        const option = sizing(workspace.page, key).getByRole("option", { name });
        const rounded = Math.round(expected[revision][0][dimension(key)]);
        if (key.startsWith("min") && value == null && rounded === 0)
          await expect(option).toHaveCount(0);
        else await expect(option).toBeEnabled();
        const input = field(workspace.page, key);
        if (value == null) await expect(input).toHaveCount(0);
        else await expect(input).toHaveValue(String(value));
        if (current) {
          const actions = menu(workspace.page, key);
          if (value == null) await expect(actions).toHaveCount(0);
          else {
            await expect(actions).toHaveValue("");
            await expect(actions.getByRole("option", { name })).toBeEnabled();
            await expect(actions.getByRole("option", { name: setLabel(key) }))
              .toBeEnabled({ enabled: !key.startsWith("min") || rounded > 0 });
          }
        }
      }
      if (workspace === original) {
        assert.deepEqual(await intents(), history);
        assert.deepEqual(await worker(id), expected[revision]);
      }
      await checkPixels(JSON.stringify(limits[revision]), localRevision, expected[revision], workspace.canvas);
    };
    const save = async (revision, second) => {
      await page.getByTestId("save").click();
      await expect(board).toHaveAttribute("data-saved", String(revision));
      const reopened = await openWorkspace(await downloadColumn("sizeLimits", JSON.stringify(limits[revision]), revision));
      await reopened.idle(0);
      await reopened.column.click();
      await check(revision, reopened);
      await expect(reopened.board).toHaveAttribute("data-dirty", "false");
      await expect(reopened.page.getByTestId("undo")).toBeDisabled();
      await expect(reopened.page.getByTestId("redo")).toBeDisabled();
      if (second != null && (current || liveLimit || limits[revision][sizeLimit] != null)) {
        // Change a limit that came from source metadata, then decode the second copy.
        if (liveLimit) {
          const input = field(reopened.page, firstLimit);
          await input.fill(String(limits[second][firstLimit]));
          await input.press("Enter");
        } else if (current) await menu(reopened.page, "maxHeight").selectOption({ label: setLabel("maxHeight") });
        else await sizing(reopened.page, sizeLimit).selectOption({ label: action(sizeLimit, true) });
        await check(second, reopened, 1);
        await reopened.page.getByTestId("save").click();
        await expect(reopened.board).toHaveAttribute("data-saved", "1");
        await downloadColumn("sizeLimits", JSON.stringify(limits[second]), second, reopened.page);
      }
      await reopened.page.close();
    };
    const change = async (key, value) => {
      if (value === "current") {
        await menu(page, key).selectOption({ label: setLabel(key) });
        value = Math.round(expected[history.length][0][dimension(key)]);
      } else if (current && value === null) {
        await menu(page, key).selectOption({ label: action(key, true) });
      } else if (value === "add" || value === null) {
        await sizing(page, key).selectOption({ label: action(key, value === null) });
        if (value === "add") value = Math.round(expected[history.length][0][dimension(key)]);
      } else {
        await field(page, key).fill(String(value));
        await field(page, key).press("Enter");
      }
      history.push({ kind: "layout", id, field: key, value });
      await check(history.length);
    };
    await column.click();
    await check(0);
    if (!current && !liveLimit) await change(sizeLimit, "add");
    for (const limit of current ? ["maxHeight", "minHeight"] : [firstLimit]) {
      const input = field(page, limit);
      const isMax = limit.startsWith("max");
      const cancelled = [[isMax ? String(cap - 4) : "104", "Escape"], ["", "Enter"], ["-1", "Enter"],
        ["1e-50", "Enter"], ["1e-500", "Enter"], ["1000001", "Enter"]];
      if (!isMax) cancelled.push(["0", "Enter"]);
      for (const [draft, key] of cancelled) {
        await input.fill(draft);
        await input.press(key);
        await check(history.length);
      }
    }
    if (values["suppress-sizing-paint"]) await canvas.evaluate(c => {
      c.getContext("2d").drawImage = () => {};
    });
    if (liveLimit) {
      const previews = JSON.parse(await readFile(join(work, "previews.json"), "utf8"));
      const input = field(page, firstLimit);
      const label = names[firstLimit];
      const { first, last, pending, skipped } = liveLimit;
      const preview = async (value, index) => {
        const revision = history.length;
        const boxes = previews[index];
        await page.evaluate(() => { delete window.workspacePreviewBoxes; });
        await input.fill(String(value));
        await page.evaluate(() => window.resumeReply?.());
        await expect(input).toBeFocused();
        await expect.poll(() => page.evaluate(() => window.workspacePreviewBoxes),
          { message: label + " " + value + " preview boxes" }).toEqual(boxes.map(({ name, ...box }) => box));
        await expect(() => checkPixels("Preview " + label + " " + value, revision, boxes)).toPass({ timeout: 5000 });
        await idle(revision);
        await expect(board).toHaveAttribute("data-dirty", String(revision > 0));
        assert.deepEqual(await intents(), history);
        assert.deepEqual(await worker(id), expected[revision]);
        for (const [key, limit] of Object.entries(limits[revision])) {
          if (key === firstLimit) continue;
          if (limit == null) await expect(field(page, key)).toHaveCount(0);
          else await expect(field(page, key)).toHaveValue(String(limit));
        }
      };
      const commit = async (value, key) => {
        await input.press(key);
        history.push({ kind: "layout", id, field: firstLimit, value });
        await check(history.length);
      };
      await preview(first, 0);
      await preview(last, 1);
      if (visual) {
        await input.evaluate(field => field.scrollIntoView({ block: "center" }));
        await page.screenshot({ path: visual });
      }
      await input.press("Escape");
      await check(0);
      await expect(page.getByTestId("undo")).toBeDisabled();
      const discarded = ["1e-50", "1e-500", "", String(limits[0][firstLimit])];
      if (!previewMax) discarded.push("0");
      for (const invalid of discarded) {
        await preview(first, 0);
        const drafts = await page.evaluate(() => window.sizeLimitDrafts);
        await input.fill(invalid);
        await checkPixels("Discard " + label + " " + invalid, 0, expected[0]);
        await input.press("Enter");
        await check(0);
        assert.deepEqual(await page.evaluate(() => window.sizeLimitDrafts), drafts);
      }
      await page.evaluate(() => { window.holdSpacing = true; });
      await input.fill(String(pending));
      await page.waitForFunction(() => !!window.resumeReply);
      await input.press("Escape");
      await page.evaluate(async () => {
        window.resumeReply();
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      });
      await check(0);
      await preview(first, 2);
      // Type through a pending render. Only the latest sample should reach the canvas.
      await page.evaluate(() => { window.holdSpacing = true; });
      await input.fill(String(pending));
      await page.waitForFunction(() => !!window.resumeReply);
      await input.fill(String(skipped));
      await preview(last, 3);
      assert.deepEqual(await page.evaluate(() => window.sizeLimitDrafts.slice(-2)), [pending, last]);
      // Blue now extends outside the original frame. Clicking its visible pixels
      // commits on blur and must select Blue after layout settles.
      const point = await colorPoint([0, 128, 255]);
      assert.ok(point, "Missing blue preview child");
      await canvas.click({ position: { x: point.x + 10, y: point.y + 4 } });
      history.push({ kind: "layout", id, field: firstLimit, value: last });
      await idle(1);
      await expect(board).toHaveAttribute("data-selection", expected[1].find(row => row.name === "Blue").id);
      await column.click();
      await check(1);
      if (previewMax) {
        if (vertical) await change("maxWidth", 76);
        else await change("minHeight", 68);
        const next = vertical ? 32 : 72;
        await preview(next, 4);
        await commit(next, "Tab");
        await change(minimum, null);
        await preview(0, 5);
        await commit(0, "Enter");
      } else if (!vertical) {
        await change("minHeight", 68);
        await preview(104, 4);
        await commit(104, "Tab");
        await change("maxWidth", 76);
        await preview(48, 5);
        await commit(48, "Enter");
      } else {
        await change("minWidth", 112);
        await preview(52, 4);
        await commit(52, "Tab");
        await change("maxHeight", 28);
        await preview(12, 5);
        await commit(12, "Enter");
      }
    } else if (current) {
      await change("minHeight", "current");
      await change("maxHeight", 28);
      await change("maxHeight", "current");
      await change("maxWidth", "current");
      await change("minWidth", "current");
      // Repeating Set at the same size must leave the history cursor alone.
      await menu(page, "minWidth").selectOption({ label: setLabel("minWidth") });
      await check(history.length);
      if (visual) {
        await field(page, "maxHeight").evaluate(input => input.scrollIntoView({ block: "center" }));
        await page.screenshot({ path: visual });
      }
      await change("minHeight", 0.25);
      await change("maxHeight", 0.25);
      await change("maxHeight", "current");
      await change("minHeight", null);
    } else {
      await change(sizeLimit, maximum ? cap : 116);
      if (sizeLimit === "minHeight") await change("minWidth", 112);
      if (maximum) {
        await change(sizeLimit, 0);
        await change(sizeLimit, null);
        await change(minimum, "add");
        await change(minimum, vertical ? 48 : 80);
        await change(sizeLimit, "add");
        await change(sizeLimit, cap);
        if (vertical) await change("maxWidth", 120);
      }
      if (visual) await page.screenshot({ path: visual });
      if (maximum) await change(sizeLimit, 0);
      await change(sizeLimit, null);
    }
    const edits = history.length;
    for (let revision = edits + 1; revision <= 3 * edits; revision++) {
      const kind = revision <= 2 * edits ? "undo" : "redo";
      await page.getByTestId(kind).click();
      history.push({ kind });
      await check(revision);
      if (revision === 2 * edits) {
        await expect(board).toHaveAttribute("data-dirty", "false");
        await expect(page.getByTestId("undo")).toBeDisabled();
      }
      // Before adding the minimum, removing either cap restores the frame at edit 4.
      if (maximum && [2, 3].includes(revision - 2 * edits)) await save(revision, 4);
      if (sizeLimit === "minHeight" && revision === 2 * edits + 2) await save(revision, 0);
      if (liveLimit) {
        const edit = revision - 2 * edits;
        if (edit === 2 || edit === 4) await save(revision, revision + 1);
        if (edit === 5) await save(revision);
      } else if (current) {
        const edit = revision - 2 * edits;
        if ([2, 7].includes(edit)) await save(revision, revision + 1);
        if ([5, 9].includes(edit)) await save(revision);
      } else if (revision >= 3 * edits - (maximum ? 2 : 1)) await save(revision, 3 * edits);
    }
    await expect(page.getByTestId("redo")).toBeDisabled();
    if (sizeLimit === "minHeight") {
      const capped = await openWorkspace(join(work, "capped.fig"));
      const collapsed = limits.length - 1;
      await capped.column.click();
      await check(collapsed - 1, capped);
      await sizing(capped.page, sizeLimit).selectOption({ label: action(sizeLimit, true) });
      await check(collapsed, capped, 1);
      await capped.page.getByTestId("save").click();
      await expect(capped.board).toHaveAttribute("data-saved", "1");
      const copy = await downloadColumn("sizeLimits", JSON.stringify(limits[collapsed]), collapsed, capped.page, "capped copy.fig");
      const reopened = await openWorkspace(copy);
      await reopened.column.click();
      await check(collapsed, reopened);
      await expect(reopened.board).toHaveAttribute("data-dirty", "false");
      await reopened.page.close();
      await capped.page.close();
    }
    assert.deepEqual(errors, []);
    console.log("Passed " + sizeLimit + ", history and FIG reopen · Chromium " + browser.version());
  } else if (values.sizing) {
    const width = page.getByRole("combobox", { name: "Width", exact: true });
    const height = page.getByRole("combobox", { name: "Height", exact: true });
    const layer = name => page.locator(".layers button").filter({ hasText: new RegExp("^" + name + "$") });
    const hidden = async () => {
      await expect(width).toBeHidden();
      await expect(height).toBeHidden();
    };
    const modes = async (w, h) => {
      await expect(width).toHaveValue(w);
      await expect(height).toHaveValue(h);
    };
    await hidden();
    await column.click();
    await expect(column).toHaveAttribute("aria-pressed", "true");
    await idle(0);
    assert.equal(await width.count(), 1, "Selected auto-layout frame has no inspector Width sizing control");
    assert.equal(await height.count(), 1, "Selected auto-layout frame has no inspector Height sizing control");
    const sibling = layer("Sibling");
    const point = await siblingPoint();
    assert.ok(point, "Missing green sibling on the canvas");
    await canvas.click({ position: point, modifiers: ["Shift"] });
    await expect(column).toHaveAttribute("aria-pressed", "true");
    await expect(sibling).toHaveAttribute("aria-pressed", "true");
    await hidden();
    for (const name of ["Sibling", "Plain frame"]) {
      const item = layer(name);
      await item.click();
      await expect(item).toHaveAttribute("aria-pressed", "true");
      await hidden();
    }
    await column.click();
    await modes("FIXED", "FIXED");
    const childPoint = await colorPoint([0, 128, 255]);
    assert.ok(childPoint, "Missing blue child on the canvas");
    await canvas.click({ position: childPoint });
    await expect(board).toHaveAttribute("data-selection", expected[0][1].id);
    await modes("FIXED", "FIXED");
    await layer("Row").click();
    await modes("HUG", "FIXED");
    await column.click();
    await modes("FIXED", "FIXED");
    await checkPixels("Open", 0, expected[0]);
    await width.selectOption("FIXED");
    await height.selectOption("FIXED");
    assert.deepEqual(await intents(), []);
    if (values["suppress-sizing-paint"]) await canvas.evaluate(canvas => {
      canvas.getContext("2d").drawImage = () => {};
    });
    const changes = [
      [width, "widthSizing", "HUG", "HUG", "FIXED"],
      [height, "heightSizing", "HUG", "HUG", "HUG"],
      [width, "widthSizing", "FIXED", "FIXED", "HUG"],
      [height, "heightSizing", "FIXED", "FIXED", "FIXED"],
    ];
    const history = [];
    const checkSizing = async (stage, revision, editCount) => {
      await idle(revision);
      const edit = changes[editCount - 1];
      await modes(edit?.[3] ?? "FIXED", edit?.[4] ?? "FIXED");
      await expect(board).toHaveAttribute("data-dirty", String(editCount > 0));
      await checkPixels(stage, revision, expected[revision]);
      assert.deepEqual(await intents(), history);
    };
    for (const [i, [control, field, value]] of changes.entries()) {
      if (i === 0) {
        await height.focus();
        await page.keyboard.press("Shift+Tab");
        await expect(width).toBeFocused();
        await page.keyboard.press("h");
      } else await control.selectOption(value);
      history.push({ kind: "layout", id: expected[0][0].id, field, value });
      await checkSizing("Sizing edit " + (i + 1), i + 1, i + 1);
      if (i === 0) {
        await expect(width).toBeFocused();
        await page.keyboard.press("Tab");
        await expect(height).toBeFocused();
      }
      if (i === 1 && visual) await page.screenshot({ path: visual });
    }
    const undo = page.getByTestId("undo"), redo = page.getByTestId("redo");
    for (let i = 0; i < changes.length; i++) {
      await undo.click();
      history.push({ kind: "undo" });
      await checkSizing("Undo sizing " + (i + 1), i + 5, 3 - i);
    }
    await expect(undo).toBeDisabled();
    for (let i = 0; i < changes.length; i++) {
      await redo.click();
      history.push({ kind: "redo" });
      await checkSizing("Redo sizing " + (i + 1), i + 9, i + 1);
    }
    await expect(redo).toBeDisabled();
    const relativeFrame = layer("Relative frame");
    await relativeFrame.click();
    await modes("RELATIVE", "FIXED");
    await expect(width.locator('option[value="RELATIVE"]')).toBeDisabled();
    await width.selectOption("FIXED");
    await idle(13);
    await modes("FIXED", "FIXED");
    history.push({ kind: "layout", id: await relativeFrame.getAttribute("data-layer"), field: "widthSizing", value: "FIXED" });
    await undo.click();
    await idle(14);
    await modes("RELATIVE", "FIXED");
    assert.deepEqual(await intents(), [...history, { kind: "undo" }]);
    assert.deepEqual(errors, []);
    console.log("Passed workspace Hug/Fixed sizing, canvas repaint and one-step history · Chromium " + browser.version());
  } else if (values.alignment) {
    const group = page.getByRole("group", { name: "Alignment", exact: true });
    const cell = (vertical, horizontal) =>
      group.getByRole("button", { name: vertical + ", " + horizontal, exact: true });
    const auto = page.getByRole("button", { name: / gap: Auto$/ });
    const start = cell("Align top", "Align left");
    const bottomCenter = cell("Align bottom", "Align center horizontally");
    const middleRight = cell("Align center vertically", "Align right");
    const pressed = control => expect(control).toHaveAttribute("aria-pressed", "true");
    const layer = name => page.locator(".layers button").filter({ hasText: new RegExp("^" + name + "$") });
    await expect(group).toBeHidden();
    await column.click();
    await expect(column).toHaveAttribute("aria-pressed", "true");
    await idle(0);
    assert.equal(await group.count(), 1, "Selected flex frame has no inspector Alignment group");
    const sibling = layer("Sibling");
    const point = await siblingPoint();
    assert.ok(point, "Missing green sibling on the canvas");
    await canvas.click({ position: point, modifiers: ["Shift"] });
    await expect(column).toHaveAttribute("aria-pressed", "true");
    await expect(sibling).toHaveAttribute("aria-pressed", "true");
    await expect(group).toBeHidden();
    for (const name of ["Sibling", "Grid"]) {
      const control = layer(name);
      await control.click();
      await expect(control).toHaveAttribute("aria-pressed", "true");
      await expect(group).toBeHidden();
      await expect(auto).toBeHidden();
    }
    await column.click();
    await idle(0);
    await pressed(start);
    await expect(auto).toHaveAttribute("aria-pressed", "false");
    await checkPixels("Open", 0, expected[0]);
    await start.click();
    assert.deepEqual(await intents(), []);
    if (values["suppress-alignment-paint"]) await canvas.evaluate(canvas => {
      canvas.getContext("2d").drawImage = () => {};
    });
    const changes = [
      [bottomCenter, "MAX", "CENTER", bottomCenter],
      [auto, "SPACE_BETWEEN", "CENTER", cell("Align center vertically", "Align center horizontally")],
      [middleRight, "SPACE_BETWEEN", "MAX", middleRight],
    ];
    const history = [];
    const checkAlignment = async (stage, revision, editCount) => {
      await idle(revision);
      await expect(board).toHaveAttribute("data-dirty", String(editCount > 0));
      await pressed(editCount ? changes[editCount - 1][3] : start);
      await expect(auto).toHaveAttribute("aria-pressed", String(editCount >= 2));
      if (editCount >= 2) await expect(gap).toBeHidden();
      else await expect(gap).toHaveValue("4");
      await checkPixels(stage, revision, expected[revision]);
    };
    for (const [index, [control, primary, counter]] of changes.entries()) {
      if (index === 0) {
        await start.focus();
        for (const key of ["ArrowDown", "ArrowDown", "ArrowRight"]) await page.keyboard.press(key);
        await expect(bottomCenter).toBeFocused();
        await expect(bottomCenter).toHaveAttribute("tabindex", "0");
        await page.keyboard.press("Tab");
        await expect(gap).toBeFocused();
        await page.keyboard.press("Shift+Tab");
        await expect(start).toBeFocused();
        await page.keyboard.press("End");
        await page.keyboard.press("ArrowLeft");
        await expect(bottomCenter).toBeFocused();
        assert.deepEqual(await intents(), []);
        await page.keyboard.press("Enter");
      } else await control.click();
      await checkAlignment("Alignment edit " + (index + 1), index + 1, index + 1);
      history.push({ kind: "layout", id: expected[0][0].id, field: "alignment", value: { primary, counter } });
      assert.deepEqual(await intents(), history);
    }
    const undo = page.getByTestId("undo"), redo = page.getByTestId("redo");
    for (let i = 0; i < changes.length; i++) {
      await undo.click();
      await checkAlignment("Undo alignment " + (i + 1), i + 4, changes.length - i - 1);
      history.push({ kind: "undo" });
    }
    await expect(undo).toBeDisabled();
    for (let i = 0; i < changes.length; i++) {
      await redo.click();
      await checkAlignment("Redo alignment " + (i + 1), i + 7, i + 1);
      history.push({ kind: "redo" });
    }
    await expect(redo).toBeDisabled();
    if (visual) await page.screenshot({ path: visual });
    const topRight = cell("Align top", "Align right");
    await auto.click();
    await idle(10);
    await pressed(topRight);
    await expect(auto).toHaveAttribute("aria-pressed", "false");
    await expect(gap).toHaveValue("4");
    await checkPixels("Fixed gap restored", 10, expected[10]);
    history.push({ kind: "layout", id: expected[0][0].id, field: "alignment",
      value: { primary: "MIN", counter: "MAX" } });
    const row = layer("Row");
    await row.click();
    await expect(row).toHaveAttribute("aria-pressed", "true");
    await idle(10);
    await expect(auto).toBeHidden();
    await topRight.click();
    await idle(11);
    await pressed(topRight);
    history.push({ kind: "layout", id: await row.getAttribute("data-layer"), field: "alignment",
      value: { primary: "MAX", counter: "MIN" } });
    await column.click();
    await page.setViewportSize({ width: 800, height: 800 });
    const splitter = page.getByTestId("right-splitter-handle");
    await splitter.press("End");
    await expect(splitter).toHaveAttribute("aria-valuenow", "10");
    await expect(gap).toHaveValue("4");
    const gapWidth = await gap.evaluate(input => input.clientWidth);
    assert.ok(gapWidth >= 32, "Gap field is too narrow at the sidebar minimum: " + gapWidth + "px");
    console.log("Fixed gap field at the sidebar minimum: " + gapWidth + "px");
    assert.deepEqual(await intents(), history);
    assert.deepEqual(errors, []);
    console.log("Passed workspace flex alignment, canvas repaint and one-step history · Chromium " + browser.version());
  } else if (values["padding-sides"] || values["padding-pairs"]) {
    const paired = values["padding-pairs"];
    const sides = (paired
      ? [["paddingHorizontal", "Horizontal padding", 12, 24], ["paddingVertical", "Vertical padding", 8, 16]]
      : [["paddingRight", "Right padding", 0, 19], ["paddingBottom", "Bottom padding", 8, 21],
         ["paddingLeft", "Left padding", 12, 27]]
    ).map(([field, name, start, end]) => ({
      field, name, start, end, input: page.getByRole("spinbutton", { name, exact: true }),
    }));
    const toggle = page.getByRole("button", { name: "Individual padding", exact: true });
    const individual = ["Top", "Right", "Bottom", "Left"].map(side =>
      page.getByRole("spinbutton", { name: side + " padding", exact: true }));
    if (paired) await expect(toggle).toBeHidden();
    for (const { input, name } of sides) assert.equal(await input.count(), 0, name + " without selection");
    await column.click();
    await expect(column).toHaveAttribute("aria-pressed", "true");
    await idle(0);
    for (const { input, name } of sides) {
      assert.equal(await input.count(), 1, "Selected auto-layout frame has no inspector " + name + " control");
    }
    if (paired) {
      await expect(toggle).toHaveAttribute("aria-pressed", "false");
      for (const input of individual) await expect(input).toBeHidden();
      await toggle.click();
      await expect(toggle).toHaveAttribute("aria-pressed", "true");
      for (const { input } of sides) await expect(input).toBeHidden();
      for (const [index, input] of individual.entries()) await expect(input).toHaveValue(index % 2 ? "12" : "8");
      await toggle.click();
      await expect(toggle).toHaveAttribute("aria-pressed", "false");
    }
    const checkSides = async (stage, revision, editCount, boxes = expected[revision]) => {
      await idle(revision);
      await expect(board).toHaveAttribute("data-dirty", String(editCount > 0));
      if (!paired) await expect(paddingTop).toHaveValue("8");
      for (const [index, { input, start, end }] of sides.entries()) {
        await expect(input).toHaveValue(String(index < editCount ? end : start));
      }
      await checkPixels(stage, revision, boxes);
    };
    await checkSides("Open", 0, 0);
    for (const { input, start, end } of sides) {
      for (const value of ["", "-1", String(start)]) {
        await input.fill(value);
        await input.press("Tab");
        await expect(input).toHaveValue(String(start));
      }
      await input.fill(String(end));
      await input.press("Escape");
      await expect(input).toHaveValue(String(start));
    }
    assert.deepEqual(await intents(), []);
    if (values["suppress-padding-paint"]) await canvas.evaluate(canvas => {
      canvas.getContext("2d").drawImage = () => {};
    });
    const history = [];
    const undoButton = page.getByTestId("undo"), redoButton = page.getByTestId("redo");
    for (const [index, { input, name, field, end }] of sides.entries()) {
      await input.fill(String(end));
      await input.press(index === 0 ? "Tab" : "Enter");
      await checkSides(name + " edit", index + 1, index + 1);
      if (index === 0) await expect(sides[1].input).toBeFocused();
      history.push({ kind: "layout", id: expected[0][0].id, field, value: end });
      assert.deepEqual(await intents(), history);
    }
    for (let index = 0; index < sides.length; index++) {
      await undoButton.click();
      await checkSides("Undo " + sides[sides.length - 1 - index].name, index + sides.length + 1, sides.length - 1 - index);
      history.push({ kind: "undo" });
    }
    await expect(undoButton).toBeDisabled();
    for (const [index, { name }] of sides.entries()) {
      await redoButton.click();
      await checkSides("Redo " + name, index + 2 * sides.length + 1, index + 1);
      history.push({ kind: "redo" });
    }
    await expect(redoButton).toBeDisabled();
    assert.deepEqual(await intents(), history);
    if (visual) await page.screenshot({ path: visual });
    if (paired) {
      await toggle.click();
      await individual[1].fill("19");
      await individual[1].press("Enter");
      await idle(7);
      await toggle.click();
      await expect(toggle).toHaveAttribute("aria-pressed", "false");
      for (const { input } of sides) await expect(input).toBeHidden();
      for (const [index, value] of ["16", "19", "16", "24"].entries()) await expect(individual[index]).toHaveValue(value);
      await undoButton.click();
      await checkSides("Undo asymmetry", 8, 2, expected[6]);
      await undoButton.click();
      await checkSides("Undo vertical padding again", 9, 1, expected[1]);
      await undoButton.click();
      await checkSides("Back to clean", 10, 0, expected[0]);
      await expect(undoButton).toBeDisabled();
      await sides[0].input.fill("24");
      await undoButton.click();
      await checkSides("Undo from focused horizontal padding", 12, 0, expected[0]);
      history.push({ kind: "layout", id: expected[0][0].id, field: "paddingRight", value: 19 },
        { kind: "undo" }, { kind: "undo" }, { kind: "undo" },
        { kind: "layout", id: expected[0][0].id, field: sides[0].field, value: 24 }, { kind: "undo" });
    }
    const point = await siblingPoint();
    assert.ok(point, "Missing green sibling on the canvas");
    const last = sides.at(-1);
    const value = paired ? 16 : 30;
    await last.input.fill(String(value));
    await canvas.click({ position: point });
    await idle(paired ? 13 : 10);
    const sibling = page.locator(".layers button").filter({ hasText: /^Sibling$/ });
    await expect(sibling).toHaveAttribute("aria-pressed", "true");
    for (const { input, name } of sides) assert.equal(await input.count(), 0, name + " on a non-layout layer");
    if (paired) {
      await expect(toggle).toBeHidden();
      for (const input of individual) await expect(input).toBeHidden();
    }
    history.push({ kind: "layout", id: expected[0][0].id, field: last.field, value });
    assert.deepEqual(await intents(), history);
    assert.deepEqual(errors, []);
    console.log("Passed workspace " + (paired ? "paired padding" : "right, bottom and left padding") +
      ", canvas repaint and one-step history · Chromium " + browser.version());
  } else if (values.padding) {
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
    const copy = await downloadColumn(edit.field, edit.value);
    await page.close();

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
