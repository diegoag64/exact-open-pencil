import assert from "node:assert/strict";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, resolve } from "node:path";
import { clocks, motionPixelChecks, motionPixelColor, stageSize } from "../session/motion-variants-fixture.mjs";

const [source, dist, capture, negative] = process.argv.slice(2);
const { chromium, webkit, expect } = await import(source + "/node_modules/@playwright/test/index.mjs");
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
async function openWorkspace(browser) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: "en-US", deviceScaleFactor: 1 });
  page.setDefaultTimeout(6000);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.route("**/*", route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  await page.addInitScript(() => localStorage.setItem("pencil.welcome.v1", "done"));
  await page.clock.install();
  await page.goto(origin);
  async function open(name, extension = "fig") {
    const chooser = page.waitForEvent("filechooser");
    await page.getByTestId("open").click();
    await (await chooser).setFiles(capture + "/" + name + "." + extension);
  }
  return { page, open, errors };
}

function workspaceState(board) {
  return board.evaluate(({ dataset: { revision, dirty, undo, redo, children, selection } }) =>
    ({ revision, dirty, undo, redo, children, selection }));
}

function presentationNotes(bar) {
  const notes = bar.locator(".presentation-notes");
  const expectNotes = text => expect.poll(() => notes.evaluate(p => p.hidden ? "" : p.textContent)).toBe(text);
  const blueNotes = "Blue cue\nSecond line", greenNotes = "Green cue";
  const transitioning = async time => {
    await expect(bar).toHaveAttribute("data-transition-time", String(time));
    await expect(bar).toHaveAttribute("data-slide", "2");
    await expect(bar.getByRole("status")).toHaveText("Slide 2 / 3");
    await expectNotes(greenNotes);
  };
  return { notes, expectNotes, blueNotes, greenNotes, transitioning };
}

async function checkPresenterKeys(page, state, deckBefore, deckResting, label, screenshot) {
  const present = page.getByRole("button", { name: "Present", exact: true });
  const bar = page.locator("#presentation-bar");
  const playhead = bar.getByRole("slider", { name: "Time (s)" });
  const nextSlide = bar.getByRole("button", { name: "Next slide" });
  const prevSlide = bar.getByRole("button", { name: "Previous slide" });
  const canvas = page.getByLabel("Drawing", { exact: true });
  const { notes, expectNotes, blueNotes, greenNotes, transitioning } = presentationNotes(bar);
  const onSlide = async (number, text) => {
    await expect(bar).toHaveAttribute("data-slide", String(number));
    await expect(bar).not.toHaveAttribute("data-transition-time", /.+/);
    await expectNotes(text);
  };
  const press = key => page.keyboard.press(key);
  await present.click();
  await expect(bar).toBeFocused();
  await onSlide(1, blueNotes);
  await expect(bar.getByRole("status")).toHaveText("Slide 1 / 3");
  if (screenshot) await page.screenshot({ path: screenshot });
  await press("End");
  await onSlide(3, "");
  await press("Home");
  await onSlide(1, blueNotes);
  await page.clock.fastForward(1100);
  await press("ArrowDown");
  await transitioning(0);
  await press("ArrowDown");
  await onSlide(2, greenNotes);
  await press("ArrowUp");
  await onSlide(1, blueNotes);
  await page.clock.fastForward(1100);
  await press("PageDown");
  await transitioning(0);
  await press("PageDown");
  await onSlide(2, greenNotes);
  await press("PageUp");
  await onSlide(1, blueNotes);
  await press("Space");
  await transitioning(0);
  await press("Home");
  await onSlide(1, blueNotes);
  await page.clock.fastForward(1100);
  await press("Enter");
  await transitioning(0);
  await press("Enter");
  await onSlide(2, greenNotes);
  await press("Home");
  await onSlide(1, blueNotes);
  console.log(`PASS ${label}: keys from the presenter bar step, jump and settle transitions with the slide's notes`);

  await page.clock.fastForward(1100);
  await nextSlide.focus();
  await press("Space");
  await transitioning(0);
  await press("Enter");
  await onSlide(2, greenNotes);
  await press("End");
  await onSlide(3, "");
  await expect(nextSlide).toBeFocused();
  await press("ArrowLeft");
  await onSlide(2, greenNotes);
  await prevSlide.focus();
  await press("Space");
  await onSlide(1, blueNotes);
  await press("End");
  await onSlide(3, "");
  await press("Enter");
  await onSlide(2, greenNotes);
  await press("Home");
  await onSlide(1, blueNotes);
  console.log(`PASS ${label}: keys from a presenter button activate it once and still navigate`);

  await page.clock.fastForward(1100);
  await playhead.focus();
  await press("Space");
  await press("Enter");
  await onSlide(1, blueNotes);
  await press("End");
  await expect(bar).toHaveAttribute("data-time", "1");
  await press("Home");
  await expect(bar).toHaveAttribute("data-time", "0");
  await press("ArrowUp");
  await expect(bar).not.toHaveAttribute("data-time", "0");
  await press("ArrowDown");
  await expect(bar).toHaveAttribute("data-time", "0");
  await onSlide(1, blueNotes);
  await press("ArrowRight");
  await transitioning(0);
  await press("ArrowLeft");
  await onSlide(1, blueNotes);
  await press("Escape");
  await expect(bar).toBeHidden();
  await expect(present).toBeFocused();
  assert.equal(await notes.evaluate(p => p.textContent), "");
  assert.equal(await canvas.evaluate(c => c.toDataURL()), deckResting);
  assert.deepEqual(await state(), deckBefore);
  console.log(`PASS ${label}: timeline range keys scrub, Left and Right step, and Escape clears the notes`);
  await page.clock.resume();
}

async function checkSlideOrder(browser, save) {
  const { page, open, errors } = await openWorkspace(browser);
  await open("deck", "deck");
  const board = page.locator("[data-page][data-revision]");
  const editor = page.locator(".slide-notes-editor");
  const picker = editor.getByRole("combobox", { name: "Slide" });
  const options = picker.locator("option");
  const earlier = editor.getByRole("button", { name: "Move earlier" });
  const later = editor.getByRole("button", { name: "Move later" });
  const bar = page.locator("#presentation-bar");
  const { expectNotes, greenNotes, blueNotes } = presentationNotes(bar);
  const initial = ["Blue", "Skipped", "Green", "Red"];
  const final = ["Green", "Blue", "Skipped", "Red"];
  async function checkPresenter() {
    await page.getByRole("button", { name: "Present", exact: true }).click();
    await expect(editor).toBeHidden();
    await expect(bar.getByRole("status")).toHaveText("Slide 1 / 3");
    await expectNotes(greenNotes);
    await page.keyboard.press("ArrowRight");
    await expect(bar.getByRole("status")).toHaveText("Slide 2 / 3");
    await expectNotes(blueNotes);
    await page.keyboard.press("End");
    await expect(bar.getByRole("status")).toHaveText("Slide 3 / 3");
    await expectNotes("");
    await page.keyboard.press("Escape");
    await expect(editor).toBeVisible();
  }
  await expect(options).toHaveText(initial);
  await picker.selectOption({ label: "Red" });
  await expect(earlier).toBeDisabled();
  await expect(later).toBeDisabled();
  await picker.selectOption({ label: "Green" });
  await expect(later).toBeDisabled();
  await earlier.click();
  await expect(options).toHaveText(["Blue", "Green", "Skipped", "Red"]);
  await expect(picker.locator("option:checked")).toHaveText("Green");
  await later.press("Enter");
  await expect(options).toHaveText(initial);
  await page.getByTestId("undo").click();
  await expect(options).toHaveText(["Blue", "Green", "Skipped", "Red"]);
  await earlier.press("Space");
  await expect(options).toHaveText(final);
  await expect(earlier).toBeDisabled();
  await expect(editor.getByText("Row 1 · Slide 1 / 4", { exact: true })).toBeVisible();
  await page.getByTestId("undo").click();
  await expect(options).toHaveText(["Blue", "Green", "Skipped", "Red"]);
  await page.getByTestId("redo").click();
  await expect(options).toHaveText(final);
  await expect(editor.getByRole("textbox")).toHaveValue(greenNotes);
  await expect(board).toHaveAttribute("data-revision", "6");
  await page.screenshot({ path: process.env.PRESENTATION_ORDER_SCREENSHOT ?? capture + "/presentation-order.png" });
  await checkPresenter();
  await save("deck-order", "deck", 6, page);
  await open("deck-order", "deck");
  await expect(board).toHaveAttribute("data-revision", "0");
  await expect(options).toHaveText(final);
  await checkPresenter();
  await expect(board).toHaveAttribute("data-dirty", "false");
  assert.deepEqual(errors, []);
  console.log("PASS DECK row boundaries, pointer and keyboard moves, Undo/Redo, presenter and reopened order");
}

async function checkSlideResize(browser, save, name, screenshot) {
  const { page, open, errors } = await openWorkspace(browser);
  await open("resize-slide", "deck");
  const board = page.locator("[data-page][data-revision]");
  const picker = page.locator(".slide-notes-editor select").first();
  const fields = page.locator(".slide-resize-editor");
  const preset = fields.getByRole("combobox", { name: "Slide size preset", exact: true });
  const width = fields.getByRole("spinbutton", { name: "Width", exact: true });
  const height = fields.getByRole("spinbutton", { name: "Height", exact: true });
  const resize = fields.getByRole("button", { name: "Resize slide", exact: true });
  async function checkSize(slide, w, h) {
    await expect(picker.locator("option:checked")).toHaveText(slide);
    await expect(width).toHaveValue(w);
    await expect(height).toHaveValue(h);
    await expect(resize).toBeDisabled();
    await expect(board).toHaveAttribute("aria-busy", "false");
  }
  async function captureSize(stage) {
    if (!screenshot) return;
    await fields.scrollIntoViewIfNeeded();
    await page.screenshot({ path: screenshot + ".resize-" + stage + ".png" });
  }
  await picker.selectOption({ label: "Green" });
  await checkSize("Green", "200", "100");
  await picker.selectOption({ label: "Blue" });
  await checkSize("Blue", "200", "100");
  await expect(fields.getByRole("checkbox", { name: "Scale content" })).toBeChecked();
  await captureSize("before");
  await width.fill("0");
  await expect(resize).toBeDisabled();
  await width.fill("160");
  await height.fill("140");
  if (name === "deck-resize") await resize.press("Enter");
  else await resize.click();
  await checkSize("Blue", "160", "140");
  await save(name, "deck", 1, page);
  await picker.selectOption({ label: "Green" });
  await checkSize("Green", "200", "100");
  await page.getByTestId("undo").click();
  await checkSize("Blue", "200", "100");
  await expect(board).toHaveAttribute("data-dirty", "true");
  await save(name + "-undo", "deck", 2, page);
  await page.getByTestId("redo").click();
  await checkSize("Blue", "160", "140");
  await captureSize("after");
  await save(name + "-redo", "deck", 3, page);
  await open(name + "-redo", "deck");
  await checkSize("Blue", "160", "140");
  await expect(board).toHaveAttribute("data-revision", "0");
  await picker.selectOption({ label: "Green" });
  await checkSize("Green", "200", "100");
  await save(name + "-resaved", "deck", 0, page);
  await picker.selectOption({ label: "Blue" });
  await expect(preset).toHaveValue("");
  await preset.selectOption({ label: "Square · 1080×1080" });
  await checkSize("Blue", "1080", "1080");
  await expect(preset).toHaveValue("square");
  await save(name + "-preset", "deck", 1, page);
  await picker.selectOption({ label: "Green" });
  await checkSize("Green", "200", "100");
  await expect(preset).toHaveValue("");
  await page.getByTestId("undo").click();
  await checkSize("Blue", "160", "140");
  await expect(preset).toHaveValue("");
  await save(name + "-preset-undo", "deck", 2, page);
  await page.getByTestId("redo").click();
  await checkSize("Blue", "1080", "1080");
  await expect(preset).toHaveValue("square");
  await captureSize("preset");
  await save(name + "-preset-redo", "deck", 3, page);
  await open(name + "-preset-redo", "deck");
  await checkSize("Blue", "1080", "1080");
  await expect(preset).toHaveValue("square");
  await expect(board).toHaveAttribute("data-revision", "0");
  await save(name + "-preset-resaved", "deck", 0, page);
  assert.deepEqual(errors, []);
  await page.close();
  console.log("PASS", name, "picked slide resize, unchanged neighbor, Undo/Redo and clean reopen");
  console.log("PASS", name, "square slide preset, Undo/Redo and clean reopen");
}

async function checkSlideFilmstrip(browser, name, screenshot) {
  const { page, open, errors } = await openWorkspace(browser);
  await open("deck", "deck");
  const board = page.locator("[data-page][data-revision]");
  const strip = page.getByRole("listbox", { name: "Slides", exact: true });
  const slides = strip.getByRole("option");
  const picker = page.getByRole("combobox", { name: "Slide", exact: true });
  const notes = page.locator(".slide-notes-editor textarea");
  const bar = page.locator("#presentation-bar");
  const { expectNotes, blueNotes, greenNotes } = presentationNotes(bar);
  await expect(board).toHaveAttribute("aria-busy", "false");
  await expect(board).toHaveAttribute("data-revision", "0");
  await expect(board).toHaveAttribute("data-dirty", "false");
  await expect(strip.getByRole("group", { name: "Row 1" }).locator("bdi")).toHaveText(["Blue", "Skipped", "Green"]);
  await expect(strip.getByRole("group", { name: "Row 2" }).locator("bdi")).toHaveText(["Red"]);
  await expect(strip.locator(".slide-filmstrip-skipped")).toHaveText(["Skipped"]);
  const rgba = (option, x, y) => option.locator(".slide-filmstrip-thumbnail").evaluate((canvas, [x, y]) =>
    canvas.width ? Array.from(canvas.getContext("2d").getImageData(x, y, 1, 1).data) : null, [x, y]);
  const before = await workspaceState(board);
  const blue = [0, 0, 255, 255];
  const colors = [blue, [255, 0, 255, 255], [0, 255, 0, 255], [255, 0, 0, 255]];
  await expect.poll(() => Promise.all(colors.map((_, index) => rgba(slides.nth(index), 64, 36)))).toEqual(colors);
  await expect.poll(() => rgba(slides.nth(0), 3, 36)).toEqual(blue);
  const picked = async (index, slideName, cue = "") => {
    await expect(slides.nth(index)).toBeFocused();
    await expect(slides.nth(index)).toHaveAttribute("aria-selected", "true");
    await expect(slides.nth(index)).toHaveAttribute("tabindex", "0");
    await expect(strip.locator('[aria-selected="true"]')).toHaveCount(1);
    await expect(picker.locator("option:checked")).toHaveText(slideName);
    await expect(notes).toHaveValue(cue);
  };
  await slides.nth(1).click();
  await picked(1, "Skipped");
  await expect(page.getByRole("button", { name: "Unskip slide", exact: true })).toBeEnabled();
  await page.keyboard.press("ArrowDown");
  await picked(2, "Green", greenNotes);
  await page.keyboard.press("End");
  await picked(3, "Red");
  await page.keyboard.press("Home");
  await picked(0, "Blue", blueNotes);
  await page.keyboard.press("ArrowDown");
  await picked(1, "Skipped");
  assert.deepEqual(await workspaceState(board), before);
  if (screenshot) {
    await strip.scrollIntoViewIfNeeded();
    await page.screenshot({ path: screenshot + ".filmstrip.png" });
  }
  await page.getByRole("button", { name: "Present", exact: true }).click();
  await expect(strip).toBeHidden();
  for (const [index, cue] of [blueNotes, greenNotes, ""].entries()) {
    if (index) await page.keyboard.press("ArrowRight");
    await expect(bar.getByRole("status")).toHaveText(`Slide ${index + 1} / 3`);
    await expectNotes(cue);
    await expect(bar).toHaveAttribute("data-slide", String(index + 1));
    await expect(bar).not.toHaveAttribute("data-transition-time", /.+/);
  }
  await page.keyboard.press("Escape");
  assert.deepEqual(await workspaceState(board), before);
  await slides.nth(0).click();
  await picked(0, "Blue", blueNotes);
  const editedBlueNotes = blueNotes + "\nEdited before picking Green";
  await notes.fill(editedBlueNotes);
  await slides.nth(2).click();
  await picked(2, "Green", greenNotes);
  await expect(board).toHaveAttribute("data-revision", "1");
  await slides.nth(0).click();
  await picked(0, "Blue", editedBlueNotes);
  await expect(board).toHaveAttribute("data-revision", "1");
  console.log("PASS", name, "one filmstrip click picks Green while edited speaker notes save to Blue");
  await page.getByRole("combobox", { name: "Slide size preset", exact: true }).selectOption("square");
  await expect(board).toHaveAttribute("data-revision", "2");
  await expect.poll(() => rgba(slides.nth(0), 3, 36)).toEqual([0, 0, 0, 255]);
  await expect.poll(() => Promise.all(colors.map((_, index) => rgba(slides.nth(index), 64, 36)))).toEqual(colors);
  assert.equal((await workspaceState(board)).selection, before.selection);
  await expect(board).toHaveAttribute("data-revision", "2");
  console.log("PASS", name, "DECK thumbnail pixels include the skipped slide and refresh after resizing Blue");
  const option = name => strip.getByRole("option", { name, exact: true });
  const row = number => strip.getByRole("group", { name: `Row ${number}` }).locator("bdi");
  async function startDrag(from, target, side) {
    await from.scrollIntoViewIfNeeded();
    await target.scrollIntoViewIfNeeded();
    const source = await from.boundingBox();
    const destination = await target.boundingBox();
    assert(source && destination, "drag endpoints are visible");
    await page.mouse.move(source.x + source.width / 2, source.y + source.height / 2);
    await page.mouse.down();
    await page.mouse.move(destination.x + destination.width / 2,
      destination.y + destination.height * (side === "before" ? 0.25 : 0.75), { steps: 8 });
    await expect(target).toHaveAttribute("data-drop", side);
  }
  async function checkOrder(revision, firstRow, secondRow, pickedName) {
    await expect(board).toHaveAttribute("data-revision", String(revision));
    await expect(row(1)).toHaveText(firstRow);
    await expect(row(2)).toHaveText(secondRow);
    await expect(picker.locator("option:checked")).toHaveText(pickedName);
    await expect(strip.locator("[data-drop]")).toHaveCount(0);
    assert.equal((await workspaceState(board)).selection, before.selection);
  }
  const original = ["Blue", "Skipped", "Green"];
  const reordered = ["Skipped", "Green", "Blue"];
  await startDrag(option("Blue"), option("Green"), "after");
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await checkOrder(2, original, ["Red"], "Blue");
  await startDrag(option("Blue"), option("Green"), "after");
  await page.mouse.up();
  await checkOrder(3, reordered, ["Red"], "Blue");
  await picked(2, "Blue", editedBlueNotes);
  await page.getByTestId("undo").click();
  await checkOrder(4, original, ["Red"], "Blue");
  await page.getByTestId("redo").click();
  await checkOrder(5, reordered, ["Red"], "Blue");
  await startDrag(option("Red"), slides.nth(0), "before");
  if (screenshot) await page.screenshot({ path: screenshot + ".filmstrip-drag.png" });
  await page.mouse.up();
  const combined = ["Red", ...reordered];
  await checkOrder(6, combined, [], "Red");
  await picked(0, "Red");
  await page.getByTestId("undo").click();
  await checkOrder(7, reordered, ["Red"], "Red");
  await page.getByTestId("redo").click();
  await checkOrder(8, combined, [], "Red");
  console.log("PASS", name, "DECK filmstrip pointer reorder within and across rows, beside a skipped slide, with cancellation and Undo/Redo");
  assert.deepEqual(errors, []);
  await page.close();
  console.log("PASS", name, "DECK filmstrip row order, skipped marker, pointer and keyboard picks, unchanged revision and presenter order");
}

async function checkSlideRowMove(browser, save, name, screenshot) {
  const { page, open, errors } = await openWorkspace(browser);
  await open("deck", "deck");
  const board = page.locator("[data-page][data-revision]");
  const editor = page.locator(".slide-notes-editor");
  const picker = editor.getByRole("combobox", { name: "Slide" });
  const previous = editor.getByRole("button", { name: "Move to previous row" });
  const next = editor.getByRole("button", { name: "Move to next row" });
  const bar = page.locator("#presentation-bar");
  const { expectNotes, greenNotes, blueNotes } = presentationNotes(bar);
  const initial = ["Blue", "Skipped", "Green", "Red"];
  const moved = ["Skipped", "Green", "Red", "Blue"];
  async function checkPosition(row, order, rowCount = 2) {
    await expect(picker.locator("option")).toHaveText(order);
    await expect(picker.locator("option:checked")).toHaveText("Blue");
    await expect(editor.getByText(`Row ${row} · Slide ${order.indexOf("Blue") + 1} / 4`, { exact: true })).toBeVisible();
    await expect(editor.getByRole("textbox")).toHaveValue(blueNotes);
    await expect(board).toHaveAttribute("aria-busy", "false");
    await expect(previous).toBeEnabled({ enabled: row > 1 });
    await expect(next).toBeEnabled({ enabled: row < rowCount });
  }
  async function checkPresenter(cues = [greenNotes, "", blueNotes], expectBlank = true) {
    await page.getByRole("button", { name: "Present", exact: true }).click();
    for (const [index, notes] of cues.entries()) {
      if (index) await page.keyboard.press("ArrowRight");
      await expect(bar.getByRole("status")).toHaveText(`Slide ${index + 1} / ${cues.length}`);
      await expectNotes(notes);
      // The counter and notes switch on entry. Wait for the incoming
      // slide to finish painting before the next key can interrupt it.
      await expect(bar).toHaveAttribute("data-slide", String(index + 1));
      await expect(bar).not.toHaveAttribute("data-transition-time", /.+/);
      if (expectBlank && cues.length === 4 && index === 1) {
        const canvas = page.getByLabel("Drawing", { exact: true });
        await expect.poll(() => canvas.evaluate(c =>
          [...c.getContext("2d").getImageData(c.width / 2, c.height / 2, 1, 1).data])).toEqual([255, 255, 255, 255]);
      }
    }
    await page.keyboard.press("Escape");
    await expect(editor).toBeVisible();
  }
  await picker.selectOption({ label: "Red" });
  await expect(previous).toBeEnabled();
  await expect(next).toBeDisabled();
  await picker.selectOption({ label: "Blue" });
  await checkPosition(1, initial);
  await next.click();
  await checkPosition(2, moved);
  await page.getByTestId("undo").click();
  await checkPosition(1, initial);
  await expect(board).toHaveAttribute("data-dirty", "false");
  await page.getByTestId("redo").click();
  await checkPosition(2, moved);
  await previous.press("Enter");
  await checkPosition(1, ["Skipped", "Green", "Blue", "Red"]);
  await page.getByTestId("undo").click();
  await checkPosition(2, moved);
  await expect(board).toHaveAttribute("data-revision", "5");
  if (screenshot) await page.screenshot({ path: extname(screenshot) ? screenshot : screenshot + ".png" });
  await checkPresenter();
  await save(name, "deck", 5, page);
  await open(name, "deck");
  await expect(board).toHaveAttribute("data-revision", "0");
  await picker.selectOption({ label: "Blue" });
  await checkPosition(2, moved);
  await checkPresenter();
  await expect(board).toHaveAttribute("data-dirty", "false");
  // Green's original position overlaps Red in this manually positioned row.
  await picker.selectOption({ label: "Green" });
  await next.click();
  await expect(picker.locator("option")).toHaveText(["Skipped", "Red", "Blue", "Green"]);
  await save(name + "-collision", "deck", 1, page);
  await open("single-slide-row", "deck");
  const original = ["Blue", "Green", "Skipped", "Red"];
  const collapsed = ["Green", "Skipped", "Red", "Blue"];
  await checkPosition(1, original);
  if (screenshot) await page.screenshot({ path: screenshot + ".before.png" });
  await next.press("Enter");
  await checkPosition(1, collapsed, 1);
  await page.getByTestId("undo").click();
  await checkPosition(1, original);
  await expect(board).toHaveAttribute("data-dirty", "false");
  await save(name + "-restored", "deck", 2, page);
  await page.getByTestId("redo").click();
  await checkPosition(1, collapsed, 1);
  await expect(board).toHaveAttribute("data-dirty", "true");
  if (screenshot) await page.screenshot({ path: screenshot + ".after.png" });
  await checkPresenter();
  await save(name + "-collapsed", "deck", 3, page);
  await open(name + "-collapsed", "deck");
  await expect(board).toHaveAttribute("data-revision", "0");
  await picker.selectOption({ label: "Blue" });
  await checkPosition(1, collapsed, 1);
  await checkPresenter();
  await expect(board).toHaveAttribute("data-dirty", "false");
  console.log("PASS", name, "single-slide row removal, restoration, presenter and clean reopen");
  const destination = editor.getByRole("combobox", { name: "Choose destination" });
  const before = editor.getByRole("button", { name: "Move before" });
  const after = editor.getByRole("button", { name: "Move after" });
  for (const side of ["before", "after"]) {
    const copy = name + "-beside-" + side;
    const order = side === "before" ? original : ["Green", "Skipped", "Blue", "Red"];
    const cues = side === "before" ? [blueNotes, greenNotes, ""] : [greenNotes, blueNotes, ""];
    await open("single-slide-row", "deck");
    await checkPosition(1, original);
    await expect(before).toBeDisabled();
    await expect(after).toBeDisabled();
    await expect(destination.locator("option")).toHaveText([
      "Choose destination", "Row 2 · 2 · Green", "Row 2 · 3 · Skipped", "Row 2 · 4 · Red",
    ]);
    await destination.selectOption({ label: side === "before" ? "Row 2 · 2 · Green" : "Row 2 · 3 · Skipped" });
    if (screenshot && side === "after") {
      await editor.scrollIntoViewIfNeeded();
      await page.screenshot({ path: screenshot + ".beside-before.png" });
    }
    if (side === "before") await before.press("Enter");
    else await after.click();
    await checkPosition(1, order, 1);
    await expect(destination).toBeDisabled();
    await save(copy, "deck", 1, page);
    await page.getByTestId("undo").click();
    await checkPosition(1, original);
    await save(copy + "-undo", "deck", 2, page);
    await page.getByTestId("redo").click();
    await checkPosition(1, order, 1);
    await expect(board).toHaveAttribute("data-dirty", "true");
    if (screenshot && side === "after") {
      await editor.scrollIntoViewIfNeeded();
      await page.screenshot({ path: screenshot + ".beside-after.png" });
    }
    await checkPresenter(cues);
    await save(copy + "-redo", "deck", 3, page);
    await open(copy + "-redo", "deck");
    await expect(board).toHaveAttribute("data-revision", "0");
    await picker.selectOption({ label: "Blue" });
    await checkPosition(1, order, 1);
    await checkPresenter(cues);
    await expect(board).toHaveAttribute("data-dirty", "false");
    await save(copy + "-resaved", "deck", 0, page);
    console.log("PASS", name, "move", side, "chosen slide, history, presenter and clean reopen");
  }
  const add = editor.getByRole("button", { name: "Add slide after" });
  const blank = name + "-blank";
  async function checkBlank() {
    await expect(picker.locator("option")).toHaveText(["Blue", "Skipped", "2", "Green", "Red"]);
    await expect(picker.locator("option:checked")).toHaveText("2");
    await expect(editor.getByText("Row 1 · Slide 3 / 5")).toBeVisible();
    await expect(editor.getByRole("textbox")).toHaveValue("");
    await expect(editor.getByRole("button", { name: "Skip slide", exact: true })).toBeEnabled();
    await expect(board).toHaveAttribute("aria-busy", "false");
  }
  await open("new-row", "deck");
  await checkPosition(1, initial);
  await picker.selectOption({ label: "Skipped" });
  await expect(add).toBeEnabled();
  async function captureBlank(stage) {
    if (!screenshot) return;
    await editor.evaluate(element => element.scrollIntoView({ block: "center" }));
    await page.screenshot({ path: screenshot + ".blank-" + stage + ".png" });
  }
  await captureBlank("before");
  if (name === "deck-rows") await add.press("Enter");
  else await add.click();
  await checkBlank();
  const blankId = await picker.inputValue();
  await save(blank, "deck", 1, page);
  await page.getByTestId("undo").click();
  await expect(picker.locator("option")).toHaveText(initial);
  await expect(picker.locator("option:checked")).toHaveText("Skipped");
  await save(blank + "-undo", "deck", 2, page);
  await page.getByTestId("redo").click();
  await checkBlank();
  await expect(picker).toHaveValue(blankId);
  await expect(board).toHaveAttribute("data-dirty", "true");
  await captureBlank("after");
  await checkPresenter([blueNotes, "", greenNotes, ""]);
  await save(blank + "-redo", "deck", 3, page);
  await open(blank + "-redo", "deck");
  await expect(board).toHaveAttribute("data-revision", "0");
  await picker.selectOption({ label: "2" });
  await checkBlank();
  await checkPresenter([blueNotes, "", greenNotes, ""]);
  await expect(board).toHaveAttribute("data-dirty", "false");
  await save(blank + "-resaved", "deck", 0, page);
  console.log("PASS", name, "blank slide after Skipped, history, presenter pixels and clean reopen");
  const duplicate = editor.getByRole("button", { name: "Duplicate slide", exact: true });
  const duplicated = name + "-duplicate";
  const duplicatedOrder = ["Blue", "Blue", "Skipped", "Green", "Red"];
  await open("new-row", "deck");
  await checkPosition(1, initial);
  const sourceId = await picker.inputValue();
  async function captureDuplicate(stage) {
    if (!screenshot) return;
    await editor.evaluate(element => element.scrollIntoView({ block: "center" }));
    await page.screenshot({ path: screenshot + ".duplicate-" + stage + ".png" });
  }
  await captureDuplicate("before");
  if (name === "deck-rows") await duplicate.press("Enter");
  else await duplicate.click();
  await expect(picker.locator("option")).toHaveText(duplicatedOrder);
  const duplicateId = await picker.inputValue();
  assert.notEqual(duplicateId, sourceId);
  await expect(editor.getByText("Row 1 · Slide 2 / 5")).toBeVisible();
  await expect(editor.getByRole("textbox")).toHaveValue(blueNotes);
  await save(duplicated, "deck", 1, page);
  await page.getByTestId("undo").click();
  await expect(picker.locator("option")).toHaveText(initial);
  await expect(picker).toHaveValue(sourceId);
  await save(duplicated + "-undo", "deck", 2, page);
  await page.getByTestId("redo").click();
  await expect(picker.locator("option")).toHaveText(duplicatedOrder);
  await expect(picker).toHaveValue(duplicateId);
  await captureDuplicate("after");
  await save(duplicated + "-redo", "deck", 3, page);
  await open(duplicated + "-redo", "deck");
  await expect(board).toHaveAttribute("data-revision", "0");
  await expect(board).toHaveAttribute("data-dirty", "false");
  await picker.selectOption(duplicateId);
  await expect(editor.getByRole("textbox")).toHaveValue(blueNotes);
  const cue = editor.getByRole("textbox");
  await cue.fill("Copy-only cue");
  await cue.press("Tab");
  await expect(board).toHaveAttribute("data-revision", "1");
  await picker.selectOption(sourceId);
  await expect(cue).toHaveValue(blueNotes);
  await checkPresenter([blueNotes, "Copy-only cue", greenNotes, ""], false);
  await save(duplicated + "-resaved", "deck", 1, page);
  console.log("PASS", name, "slide copy, Undo/Redo, clean reopen and independent presenter cues");
  const deleted = name + "-delete";
  const deleteSlide = editor.getByRole("button", { name: "Delete slide", exact: true });
  const survivingOrder = ["Green", "Skipped", "Red"];
  const deletionOrder = [...survivingOrder, "Blue"];
  const checkDeleted = async picked => {
    await expect(picker.locator("option")).toHaveText(survivingOrder);
    await expect(picker.locator("option:checked")).toHaveText(picked);
    await expect(editor.getByText(`Row 1 · Slide ${survivingOrder.indexOf(picked) + 1} / 3`, { exact: true })).toBeVisible();
    await expect(editor.getByRole("textbox")).toHaveValue(picked === "Red" ? "" : greenNotes);
    await expect(board).toHaveAttribute("aria-busy", "false");
  };
  async function captureDeletion(stage) {
    if (!screenshot) return;
    await editor.evaluate(element => element.scrollIntoView({ block: "center" }));
    await page.screenshot({ path: screenshot + ".delete-" + stage + ".png" });
  }
  await open("delete-slide", "deck");
  await expect(picker.locator("option")).toHaveText(deletionOrder);
  await picker.selectOption({ label: "Blue" });
  await checkPosition(2, deletionOrder);
  const deletedId = await picker.inputValue();
  await captureDeletion("before");
  if (name === "deck-rows") await deleteSlide.press("Enter");
  else await deleteSlide.click();
  await checkDeleted("Red");
  await save(deleted, "deck", 1, page);
  await page.getByTestId("undo").click();
  await checkPosition(2, deletionOrder);
  await expect(picker).toHaveValue(deletedId);
  await save(deleted + "-undo", "deck", 2, page);
  await page.getByTestId("redo").click();
  await checkDeleted("Red");
  await captureDeletion("after");
  await checkPresenter([greenNotes, ""]);
  await save(deleted + "-redo", "deck", 3, page);
  await open(deleted + "-redo", "deck");
  await expect(board).toHaveAttribute("data-revision", "0");
  await checkDeleted("Green");
  await checkPresenter([greenNotes, ""]);
  await expect(board).toHaveAttribute("data-dirty", "false");
  await save(deleted + "-resaved", "deck", 0, page);
  console.log("PASS", name, "slide and section deletion, Undo/Redo, presenter and clean reopen");
  const first = name + "-first";
  const addFirst = page.getByRole("button", { name: "Add first slide", exact: true });
  const slideOption = editor.locator("select").first().locator("option:checked");
  async function checkEmptyDeck() {
    await expect(board).toHaveAttribute("aria-busy", "false");
    await expect(addFirst).toBeEnabled();
    await expect(editor).toBeHidden();
    await expect(page.getByRole("button", { name: "Present", exact: true })).toBeHidden();
  }
  async function captureFirst(stage) {
    if (!screenshot) return;
    await (stage === "before" ? addFirst : editor).scrollIntoViewIfNeeded();
    await page.screenshot({ path: screenshot + ".first-" + stage + ".png" });
  }
  await open("last-slide-skipped", "deck");
  await expect(slideOption).toHaveText("Last slide");
  await expect(addFirst).toBeHidden();
  await expect(page.getByRole("button", { name: "Present", exact: true })).toBeHidden();
  await open("last-slide", "deck");
  await expect(slideOption).toHaveText("Last slide");
  const lastId = await slideOption.getAttribute("value");
  await expect(addFirst).toBeHidden();
  await deleteSlide.click();
  await checkEmptyDeck();
  await save(first + "-empty", "deck", 1, page);
  await captureFirst("before");
  if (name === "deck-rows") await addFirst.press("Enter");
  else await addFirst.click();
  await expect(slideOption).toHaveText("1");
  await expect(board).toHaveAttribute("aria-busy", "false");
  const firstId = await slideOption.getAttribute("value");
  assert.notEqual(firstId, lastId);
  await expect(board).toHaveAttribute("data-selection", firstId);
  await expect(addFirst).toBeHidden();
  await save(first, "deck", 2, page);
  await page.getByTestId("undo").click();
  await checkEmptyDeck();
  await save(first + "-undo", "deck", 3, page);
  await page.getByTestId("undo").click();
  await expect(slideOption).toHaveAttribute("value", lastId);
  await expect(editor.getByRole("textbox")).toHaveValue("Last cue");
  await save(first + "-restore", "deck", 4, page);
  await page.getByTestId("redo").click();
  await checkEmptyDeck();
  await page.getByTestId("redo").click();
  await expect(slideOption).toHaveText("1");
  await expect(slideOption).toHaveAttribute("value", firstId);
  await expect(board).toHaveAttribute("data-selection", firstId);
  await expect(board).toHaveAttribute("aria-busy", "false");
  await captureFirst("after");
  await checkPresenter([""]);
  await save(first + "-redo", "deck", 6, page);
  await open(first + "-redo", "deck");
  await expect(board).toHaveAttribute("data-revision", "0");
  await expect(board).toHaveAttribute("data-dirty", "false");
  await expect(slideOption).toHaveAttribute("value", firstId);
  await expect(addFirst).toBeHidden();
  await checkPresenter([""]);
  await save(first + "-resaved", "deck", 0, page);
  await open(first + "-empty", "deck");
  await checkEmptyDeck();
  console.log("PASS", name, "first slide without an anchor, two-step Undo/Redo, presenter and clean reopen");
  await open("new-row", "deck");
  const newRow = editor.getByRole("button", { name: "Move to new row" });
  await checkPosition(1, initial);
  await expect(newRow).toBeEnabled();
  if (screenshot) await page.screenshot({ path: screenshot + ".new-before.png" });
  await newRow.press("Enter");
  await checkPosition(3, moved, 3);
  await expect(newRow).toBeDisabled();
  await save(name + "-new", "deck", 1, page);
  await page.getByTestId("undo").click();
  await checkPosition(1, initial);
  await expect(newRow).toBeEnabled();
  await save(name + "-undo", "deck", 2, page);
  await page.getByTestId("redo").click();
  await checkPosition(3, moved, 3);
  await expect(board).toHaveAttribute("data-dirty", "true");
  if (screenshot) {
    await editor.scrollIntoViewIfNeeded();
    await page.screenshot({ path: screenshot + ".new-after.png" });
  }
  await checkPresenter();
  await save(name + "-redo", "deck", 3, page);
  await open(name + "-redo", "deck");
  await expect(board).toHaveAttribute("data-revision", "0");
  await picker.selectOption({ label: "Blue" });
  await checkPosition(3, moved, 3);
  await expect(newRow).toBeDisabled();
  await checkPresenter();
  await expect(board).toHaveAttribute("data-dirty", "false");
  await save(name + "-resaved", "deck", 0, page);
  console.log("PASS", name, "new final row, picked slide, history, presenter and clean reopen");
  await open("new-row", "deck");
  const position = editor.getByRole("combobox", { name: "New row position" });
  const inserted = ["Skipped", "Green", "Blue", "Red"];
  const cues = [greenNotes, blueNotes, ""];
  await checkPosition(1, initial);
  await expect(position.locator("option")).toHaveText(["At end", "Before row 1 · Opening", "Before row 2 · Closing"]);
  await position.selectOption({ label: "Before row 2 · Closing" });
  if (screenshot) await page.screenshot({ path: screenshot + ".insert-before.png" });
  await newRow.press("Enter");
  await checkPosition(2, inserted, 3);
  await expect(position.locator("option")).toHaveText(["At end", "Before row 1 · Opening"]);
  await save(name + "-insert", "deck", 1, page);
  await page.getByTestId("undo").click();
  await checkPosition(1, initial);
  await save(name + "-insert-undo", "deck", 2, page);
  await page.getByTestId("redo").click();
  await checkPosition(2, inserted, 3);
  await expect(board).toHaveAttribute("data-dirty", "true");
  if (screenshot) {
    await editor.scrollIntoViewIfNeeded();
    await page.screenshot({ path: screenshot + ".insert-after.png" });
  }
  await checkPresenter(cues);
  await save(name + "-insert-redo", "deck", 3, page);
  await open(name + "-insert-redo", "deck");
  await expect(board).toHaveAttribute("data-revision", "0");
  await picker.selectOption({ label: "Blue" });
  await checkPosition(2, inserted, 3);
  await checkPresenter(cues);
  await expect(board).toHaveAttribute("data-dirty", "false");
  await save(name + "-insert-resaved", "deck", 0, page);
  console.log("PASS", name, "insert before Closing, picked slide, history, presenter and clean reopen");
  // The inserted section wraps the third 200-wide slide onto a second line.
  await picker.selectOption({ label: "Blue" });
  for (const number of ["3", "4"]) {
    await add.click();
    await expect(picker.locator("option:checked")).toHaveText(number);
    await expect(board).toHaveAttribute("aria-busy", "false");
  }
  await save(name + "-wrapped", "deck", 2, page);
  await open("tall-deck", "deck");
  await checkPosition(1, initial);
  await newRow.click();
  await expect(page.locator("output.error")).toHaveText("This page has unsupported layers.");
  await checkPosition(1, initial);
  await expect(board).toHaveAttribute("data-revision", "0");
  await expect(board).toHaveAttribute("data-dirty", "false");
  console.log("PASS", name, "refuses a new row beyond the grid raster limit");
  await position.selectOption({ label: "Before row 1 · Opening" });
  await newRow.click();
  await expect(board).toHaveAttribute("aria-busy", "false");
  await expect(page.locator("output.error")).toHaveText("This page has unsupported layers.");
  await checkPosition(1, initial);
  await expect(board).toHaveAttribute("data-revision", "0");
  await expect(board).toHaveAttribute("data-dirty", "false");
  console.log("PASS", name, "refuses an insertion pushing Closing beyond the raster limit");
  await open("low-source", "deck");
  await checkPosition(1, original);
  await newRow.click();
  await checkPosition(2, collapsed);
  await save(name + "-fitted", "deck", 1, page);
  await page.getByTestId("undo").click();
  await checkPosition(1, original);
  await expect(board).toHaveAttribute("data-revision", "2");
  console.log("PASS", name, "ignores a removed source row when fitting a new section");
  await open("wide-deck", "deck");
  await checkPosition(1, initial);
  await add.click();
  await expect(page.locator("output.error")).toHaveText("This page has unsupported layers.");
  await checkPosition(1, initial);
  await expect(board).toHaveAttribute("data-revision", "0");
  await expect(board).toHaveAttribute("data-dirty", "false");
  await open("wide-deck", "deck");
  await expect(page.locator("output.error")).toBeHidden();
  await duplicate.click();
  await expect(page.locator("output.error")).toHaveText("This page has unsupported layers.");
  await checkPosition(1, initial);
  await expect(board).toHaveAttribute("data-revision", "0");
  await expect(board).toHaveAttribute("data-dirty", "false");
  await destination.selectOption({ label: "Row 2 · 4 · Red" });
  await before.click();
  await expect(page.locator("output.error")).toHaveText("This page has unsupported layers.");
  await checkPosition(1, initial);
  await expect(board).toHaveAttribute("data-revision", "0");
  await expect(board).toHaveAttribute("data-dirty", "false");
  await next.click();
  await expect(page.locator("output.error")).toHaveText("This page has unsupported layers.");
  await checkPosition(1, initial);
  await expect(board).toHaveAttribute("data-revision", "0");
  await expect(board).toHaveAttribute("data-dirty", "false");
  await picker.selectOption({ label: "Green" });
  await next.click();
  await expect(picker.locator("option")).toHaveText(["Blue", "Skipped", "Red", "Green"]);
  console.log("PASS", name, "refuses grid overflow before history and accepts a fitting move");
  assert.deepEqual(errors, []);
  console.log("PASS", name, "cross-row moves, history, presenter order and clean reopen");
}

let browser;
try {
  browser = await chromium.launch();
  const { page, open, errors } = await openWorkspace(browser);
  await open("motion");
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
  const state = () => workspaceState(board);
  const before = await state();
  assert.equal(before.dirty, "false");
  async function save(name, extension = "fig", revision = 0, target = page) {
    await target.getByTestId("save").click();
    await target.getByText(`Copy saved · revision ${revision}`, { exact: true }).waitFor();
    const download = target.waitForEvent("download");
    await target.getByRole("link", { name: "Download " + extension.toUpperCase() }).click();
    const copy = await download;
    assert.ok(copy.suggestedFilename().endsWith("." + extension));
    await copy.saveAs(capture + "/" + name + "." + extension);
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
  const play = page.getByRole("button", { name: "Play motion" });
  const pause = page.getByRole("button", { name: "Pause motion" });
  const paintedTime = async () => Number(await clock.getAttribute("data-time") ?? NaN);
  const inTime = (min, max) => expect.poll(async () => {
    const time = await paintedTime();
    return time >= min && time <= max;
  }).toBe(true);
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000));
  await button.click();
  await expect(play).toBeVisible();
  await expect(clock).toHaveAttribute("data-time", "0");
  await page.clock.fastForward(250);
  await expect(clock).toHaveAttribute("data-time", "0");
  await play.click();
  await page.clock.fastForward(250);
  await inTime(0.23, 0.27);
  await pause.click();
  const held = await paintedTime();
  await page.clock.fastForward(1000);
  assert.equal(await paintedTime(), held, "paused clock excludes elapsed time");
  await play.click();
  await page.clock.fastForward(250);
  await inTime(0.46, 0.54);
  await page.clock.fastForward(600);
  await expect(clock).toHaveAttribute("data-time", "1");
  await expect(play).toBeVisible();
  await page.clock.fastForward(1000);
  await expect(clock).toHaveAttribute("data-time", "1");
  await play.click();
  await expect(clock).toHaveAttribute("data-time", "0");
  await range.press("End");
  await expect(play).toBeVisible();
  await expect(clock).toHaveAttribute("data-time", "1");
  await page.clock.fastForward(250);
  await expect(clock).toHaveAttribute("data-time", "1");
  await range.press("Escape");
  await expect(button).toBeVisible();
  assert.equal(await canvas.evaluate(c => c.toDataURL()), resting, "dismissing playback restores the resting canvas");
  assert.deepEqual(await state(), before);
  await page.clock.resume();
  await save("after");
  console.log("PASS manual play, pause/resume, end hold, restart and scrub use the held clock");

  await open("motion-loop");
  const loopStage = layer("Loop stage");
  await loopStage.click();
  await expect(loopStage).toHaveAttribute("aria-pressed", "true");
  const beforeLoop = await state();
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000));
  await button.click();
  await expect(pause).toBeVisible();
  await expect(clock).toHaveAttribute("data-time", "0");
  await page.clock.fastForward(750);
  await inTime(0.73, 0.77);
  await page.clock.fastForward(500);
  await inTime(0.23, 0.27);
  const redX = await canvas.evaluate(c => {
    const left = Math.round((c.width - 480) / 2), top = Math.round((c.height - 120) / 2);
    const row = c.getContext("2d").getImageData(left, top + 15, 250, 1).data;
    return Array.from({ length: 250 }, (_, x) => x).find(x =>
      row[x * 4] === 255 && row[x * 4 + 1] === 0 && row[x * 4 + 2] === 0);
  });
  assert.ok(redX >= 123 && redX <= 128, "loop shows the wrapped frame's pixels");
  assert.deepEqual(await state(), beforeLoop);
  await page.screenshot({ path: capture + "/playback.png" });
  await layer("Pushed").click();
  await expect(range).toBeHidden();
  await page.clock.fastForward(1000);
  await expect(clock).not.toHaveAttribute("data-time", /.+/);
  console.log("PASS autoplay loops to the wrapped pixels and stops on selection change");
  await page.clock.resume();
  await open("presentation");
  const present = page.getByRole("button", { name: "Present", exact: true });
  await expect(present).toBeVisible();
  const presentationBefore = await state();
  await save("presentation-before");
  const editCanvas = await canvas.evaluate(c => c.toDataURL());
  const bar = page.locator("#presentation-bar");
  await present.click();
  await expect(bar).toHaveAttribute("data-slide", "1");
  await expect(bar).toHaveAttribute("data-time", "0");
  await expect(bar.getByRole("status")).toHaveText("Slide 1 / 2");
  async function slidePixel(width, height, x, y) {
    return canvas.evaluate((c, { width, height, x, y }) => {
      const scale = Math.min(c.width / width, c.height / height);
      const sx = Math.round((c.width - width * scale) / 2 + x * scale);
      const sy = Math.round((c.height - height * scale) / 2 + y * scale);
      return [...c.getContext("2d").getImageData(sx, sy, 1, 1).data];
    }, { width, height, x, y });
  }
  assert.deepEqual(await slidePixel(480, 120, 20, 30), [255, 255, 255, 255]);
  const playhead = bar.getByRole("slider", { name: "Time (s)" });
  await playhead.evaluate(input => {
    input.value = "0.5";
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await expect(bar).toHaveAttribute("data-time", "0.5");
  const midpoint = await slidePixel(480, 120, 20, 30);
  assert.ok(midpoint.every((value, i) => Math.abs(value - [127, 127, 255, 255][i]) <= 2));
  await page.screenshot({ path: capture + "/presentation.png" });
  await page.keyboard.press("ArrowRight");
  await expect(bar).toHaveAttribute("data-slide", "2");
  await expect(bar).toHaveAttribute("data-time", "0");
  await expect(bar.getByRole("status")).toHaveText("Slide 2 / 2");
  await expect(playhead).toBeDisabled();
  assert.deepEqual(await slidePixel(160, 80, 80, 40), [0, 255, 0, 255], "the distant static slide fills the presenter");
  await page.keyboard.press("Escape");
  await expect(present).toBeFocused();
  assert.equal(await canvas.evaluate(c => c.toDataURL()), editCanvas, "closing presentation restores the editing canvas");
  assert.deepEqual(await state(), presentationBefore);
  await save("presentation-after");
  console.log("PASS presentation seeks measured pixels, centers a distant static slide and restores the editing canvas");

  await open("builds");
  await expect(present).toBeVisible();
  const buildBefore = await state();
  await save("builds-before");
  const buildEditCanvas = await canvas.evaluate(c => c.toDataURL());
  const buildPixel = (x, color) => expect.poll(() => slidePixel(260, 110, x, 55)).toEqual([...color, 255]);
  const nextSlide = bar.getByRole("button", { name: "Next slide" });
  const prevSlide = bar.getByRole("button", { name: "Previous slide" });
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000));
  await present.click();
  await expect(bar).toHaveAttribute("data-slide", "1");
  await buildPixel(41, [255, 255, 255]);
  await page.clock.fastForward(1100);
  await buildPixel(41, [255, 0, 0]);
  await nextSlide.click();
  await page.clock.fastForward(500);
  await expect.poll(async () => {
    const [r, g, b] = await slidePixel(260, 110, 101, 55);
    return r >= 120 && r <= 135 && g === r && b === 255;
  }).toBe(true);
  await page.screenshot({ path: capture + "/presentation-build.png" });
  await page.keyboard.press("ArrowRight");
  await buildPixel(101, [0, 0, 255]);
  await buildPixel(161, [255, 255, 255]);
  await page.clock.fastForward(1100);
  await buildPixel(161, [0, 0, 0]);
  await prevSlide.click();
  await buildPixel(161, [255, 255, 255]);
  await nextSlide.click();
  await page.clock.fastForward(1100);
  await buildPixel(161, [0, 0, 0]);
  await nextSlide.click();
  await expect(bar).toHaveAttribute("data-slide", "2");
  await page.keyboard.press("PageUp");
  await expect(bar).toHaveAttribute("data-slide", "1");
  await buildPixel(161, [0, 0, 0]);
  await page.keyboard.press("Escape");
  assert.equal(await canvas.evaluate(c => c.toDataURL()), buildEditCanvas);
  assert.deepEqual(await state(), buildBefore);
  await page.clock.resume();
  await save("builds-after");
  console.log("PASS presentation build pixels, pointer/keyboard navigation, interruption, Previous and editing canvas");

  await open("variants");
  const variants = layer("Motion variants");
  await variants.click();
  await expect(variants).toHaveAttribute("aria-pressed", "true");
  const variantsBefore = await state();
  await save("variants-before");
  const variantsResting = await canvas.evaluate(c => c.toDataURL());
  await button.click();
  for (const time of clocks) {
    if (time === 1) await range.press("End");
    else if (time !== 0) await range.evaluate((input, value) => {
      input.value = value;
      input.dispatchEvent(new Event("input", { bubbles: true }));
    }, String(time));
    await expect(clock).toHaveAttribute("data-time", String(time));
    const checks = motionPixelChecks(time);
    const pixels = await canvas.evaluate((c, { checks, width, height }) => {
      const ctx = c.getContext("2d");
      const left = Math.round((c.width - width) / 2), top = Math.round((c.height - height) / 2);
      return checks.map(([x, y]) => [...ctx.getImageData(left + x, top + y, 1, 1).data]);
    }, { checks, ...stageSize });
    for (const [i, [, , expectedColor, label]] of checks.entries())
      assert.equal(motionPixelColor(pixels[i]), expectedColor, label + " at " + time + " s");
    assert.deepEqual(await state(), variantsBefore);
  }
  await range.press("Escape");
  await expect(button).toBeVisible();
  assert.equal(await canvas.evaluate(c => c.toDataURL()), variantsResting);
  await save("variants-after");
  console.log("PASS held easing, preset and stroke trim pixels without editing");

  await open("deck", "deck");
  await expect(present).toBeVisible();
  const deckBefore = await state();
  await save("deck-before", "deck");
  const deckResting = await canvas.evaluate(c => c.toDataURL());
  const deckPixel = (x, rgba) => expect.poll(() => slidePixel(200, 100, x, 50)).toEqual(rgba);
  const white = [255, 255, 255, 255], blue = [0, 0, 255, 255], green = [0, 255, 0, 255];
  const { notes, expectNotes, blueNotes, greenNotes, transitioning } = presentationNotes(bar);
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000));
  await present.click();
  await expect(bar).toHaveAttribute("data-slide", "1");
  await expect(bar.getByRole("status")).toHaveText("Slide 1 / 3");
  await expectNotes(blueNotes);
  await expect(notes).toHaveAttribute("aria-label", "Speaker notes");
  await deckPixel(100, blue);
  await deckPixel(25, blue);
  await page.clock.fastForward(1100);
  await deckPixel(25, white);
  await deckPixel(165, blue);
  await playhead.press("End");
  await expect(bar).toHaveAttribute("data-time", "1");
  await deckPixel(165, white);
  await nextSlide.click();
  await transitioning(0);
  await deckPixel(25, white);
  await deckPixel(165, white);
  await page.clock.fastForward(500);
  await transitioning(0.5);
  await deckPixel(25, blue);
  await deckPixel(65, white);
  await deckPixel(175, green);
  await page.screenshot({ path: capture + "/presentation-deck-transition.png" });
  await prevSlide.click();
  await expect(bar).not.toHaveAttribute("data-transition-time", /.+/);
  await expect(bar).toHaveAttribute("data-slide", "1");
  await expect(bar).toHaveAttribute("data-time", "1");
  await deckPixel(25, white);
  await deckPixel(165, white);
  await nextSlide.click();
  await expect(bar).toHaveAttribute("data-transition-time", "0");
  await page.clock.fastForward(500);
  await expect(bar).toHaveAttribute("data-transition-time", "0.5");
  await nextSlide.click();
  await expect(bar).toHaveAttribute("data-slide", "2");
  await deckPixel(100, [0, 255, 0, 255]);
  await prevSlide.click();
  await expect(bar).toHaveAttribute("data-slide", "1");
  await nextSlide.click();
  await expect(bar).toHaveAttribute("data-transition-time", "0");
  await page.clock.fastForward(1100);
  await expect(bar).toHaveAttribute("data-slide", "2");
  await deckPixel(100, green);
  await expectNotes(greenNotes);
  await page.keyboard.press("ArrowRight");
  await expect(bar).toHaveAttribute("data-slide", "3");
  await deckPixel(100, [255, 0, 0, 255]);
  await expectNotes("");
  await page.screenshot({ path: capture + "/presentation-deck.png" });
  await prevSlide.click();
  await expect(bar).toHaveAttribute("data-slide", "2");
  await deckPixel(100, [0, 255, 0, 255]);
  await prevSlide.click();
  await expect(bar).toHaveAttribute("data-slide", "1");
  await nextSlide.click();
  await expect(bar).toHaveAttribute("data-transition-time", "0");
  await page.keyboard.press("Escape");
  await page.clock.fastForward(1100);
  await expect(bar).toBeHidden();
  assert.equal(await canvas.evaluate(c => c.toDataURL()), deckResting);
  assert.deepEqual(await state(), deckBefore);

  await checkPresenterKeys(page, state, deckBefore, deckResting, `Chromium ${browser.version()}`);
  await save("deck-after", "deck");
  console.log("PASS imported DECK order, build/timeline and forward transition pixels, interruption and read-only playback");

  await open("timed-deck", "deck");
  await expect(present).toBeVisible();
  const timedDeckBefore = await state();
  await save("timed-deck-before", "deck");
  const timedDeckResting = await canvas.evaluate(c => c.toDataURL());
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000));
  await present.click();
  await expect(bar).toHaveAttribute("data-slide", "1");
  await expectNotes(blueNotes);
  await page.clock.fastForward(1999);
  await deckPixel(25, white);
  await deckPixel(75, blue);
  await expect(bar).not.toHaveAttribute("data-transition-time", /.+/);
  await page.clock.fastForward(1);
  await transitioning(0);
  await page.clock.fastForward(250);
  await expect(bar).toHaveAttribute("data-transition-time", "0.25");
  await deckPixel(25, blue);
  await page.clock.fastForward(250);
  await transitioning(0.5);
  await deckPixel(65, blue);
  await deckPixel(125, green);
  await deckPixel(175, green);
  await page.screenshot({ path: process.env.PRESENTATION_TIMED_SCREENSHOT ?? capture + "/presentation-deck-timed.png" });
  await page.clock.fastForward(500);
  await expect(bar).not.toHaveAttribute("data-transition-time", /.+/);
  await expect(bar).toHaveAttribute("data-slide", "2");
  await expectNotes(greenNotes);
  await page.clock.fastForward(499);
  await deckPixel(100, green);
  await page.clock.fastForward(1);
  await expect(bar).toHaveAttribute("data-slide", "3");
  await deckPixel(100, [255, 0, 0, 255]);
  await expectNotes("");
  await page.clock.fastForward(1000);
  await expect(bar).toHaveAttribute("data-slide", "3");
  await page.keyboard.press("Escape");
  await expect(bar).toBeHidden();
  assert.equal(await notes.evaluate(p => p.textContent), "");
  assert.equal(await canvas.evaluate(c => c.toDataURL()), timedDeckResting);
  assert.deepEqual(await state(), timedDeckBefore);
  await page.clock.resume();
  await save("timed-deck-after", "deck");
  console.log("PASS timed DECK transition pixels, pending click build, static cut and final slide");

  const { page: notesPage, open: openNotes, errors: notesErrors } = await openWorkspace(browser);
  await openNotes("deck", "deck");
  const notesBoard = notesPage.locator("[data-page][data-revision]");
  const notesEditor = notesPage.locator(".slide-notes-editor");
  const presentNotes = notesPage.getByRole("button", { name: "Present", exact: true });
  const { expectNotes: expectEditedNotes } = presentationNotes(notesPage.locator("#presentation-bar"));
  const notesField = notesEditor.getByRole("textbox", { name: "Speaker notes" });
  const notesPicker = notesEditor.getByRole("combobox", { name: "Slide" });
  await expect(notesField).toHaveValue(blueNotes);
  await notesPicker.selectOption({ label: "Green" });
  await expect(notesField).toHaveValue(greenNotes);
  await notesPicker.selectOption({ label: "Blue" });
  const editedNotes = "Edited speaker cue\n第二行";
  await notesField.fill(editedNotes);
  await notesField.press("Tab");
  await expect(notesBoard).toHaveAttribute("data-revision", "1");
  await expect(notesBoard).toHaveAttribute("data-dirty", "true");
  await expect(notesField).toHaveValue(editedNotes);
  await notesPage.screenshot({ path: process.env.PRESENTATION_NOTES_EDITOR_SCREENSHOT ?? capture + "/presentation-notes-editor.png" });
  await presentNotes.click();
  await expect(notesEditor).toBeHidden();
  await expectEditedNotes(editedNotes);
  await notesPage.screenshot({ path: capture + "/presentation-notes-edited.png" });
  await notesPage.keyboard.press("Escape");
  await notesPage.getByTestId("undo").click();
  await expect(notesField).toHaveValue(blueNotes);
  await expect(notesBoard).toHaveAttribute("data-dirty", "false");
  await presentNotes.click();
  await expectEditedNotes(blueNotes);
  await notesPage.keyboard.press("Escape");
  await notesPage.getByTestId("redo").click();
  await expect(notesField).toHaveValue(editedNotes);
  await save("deck-notes", "deck", 3, notesPage);
  await openNotes("deck-notes", "deck");
  await expect(notesField).toHaveValue(editedNotes);
  await expect(notesBoard).toHaveAttribute("data-revision", "0");
  await presentNotes.click();
  await expectEditedNotes(editedNotes);
  await notesPage.keyboard.press("Escape");
  assert.deepEqual(notesErrors, []);
  console.log("PASS DECK inspector edits, Undo/Redo, presenter display, and saved notes after reopening");

  const { page: skipPage, open: openSkip, errors: skipErrors } = await openWorkspace(browser);
  await openSkip("deck", "deck");
  const skipBoard = skipPage.locator("[data-page][data-revision]");
  const skipEditor = skipPage.locator(".slide-notes-editor");
  const skipPicker = skipEditor.getByRole("combobox", { name: "Slide" });
  const skipSlide = skipEditor.getByRole("button", { name: "Skip slide", exact: true });
  const unskipSlide = skipEditor.getByRole("button", { name: "Unskip slide", exact: true });
  const presentSkip = skipPage.getByRole("button", { name: "Present", exact: true });
  const skipBar = skipPage.locator("#presentation-bar");
  const { expectNotes: expectSkipNotes } = presentationNotes(skipBar);
  async function expectOrderStart(count, notes) {
    await presentSkip.click();
    await expect(skipEditor).toBeHidden();
    await expect(skipBar.getByRole("status")).toHaveText(`Slide 1 / ${count}`);
    await expectSkipNotes(notes);
    await skipPage.keyboard.press("Escape");
    await expect(skipEditor).toBeVisible();
  }
  await expect(skipPicker.locator("option")).toHaveText(["Blue", "Skipped", "Green", "Red"]);
  await skipPicker.selectOption({ label: "Blue" });
  await skipSlide.click();
  await expect(skipBoard).toHaveAttribute("data-revision", "1");
  await expect(unskipSlide).toBeVisible();
  await expect(skipEditor.getByRole("textbox", { name: "Speaker notes" })).toHaveValue(blueNotes);
  await skipPage.screenshot({ path: process.env.PRESENTATION_SKIP_EDITOR_SCREENSHOT ?? capture + "/presentation-skip-editor.png" });
  await expectOrderStart(2, greenNotes);
  await skipPage.getByTestId("undo").click();
  await expect(skipSlide).toBeVisible();
  await expect(skipBoard).toHaveAttribute("data-dirty", "false");
  await expectOrderStart(3, blueNotes);
  await skipPage.getByTestId("redo").click();
  await expect(unskipSlide).toBeVisible();
  await skipPicker.selectOption({ label: "Skipped" });
  await unskipSlide.click();
  await expect(skipSlide).toBeVisible();
  await expectOrderStart(3, "");
  await save("deck-skip", "deck", 4, skipPage);
  await openSkip("deck-skip", "deck");
  await expect(skipBoard).toHaveAttribute("data-revision", "0");
  await skipPicker.selectOption({ label: "Blue" });
  await expect(unskipSlide).toBeVisible();
  await skipPicker.selectOption({ label: "Skipped" });
  await expect(skipSlide).toBeVisible();
  await expectOrderStart(3, "");
  assert.deepEqual(skipErrors, []);
  console.log("PASS DECK inspector skip/unskip, Undo/Redo, presenter order and saved flags after reopening");
  await checkSlideOrder(browser, save);
  await checkSlideRowMove(browser, save, "deck-rows", process.env.PRESENTATION_ROWS_SCREENSHOT);
  await checkSlideResize(browser, save, "deck-resize", process.env.PRESENTATION_ROWS_SCREENSHOT);
  await checkSlideFilmstrip(browser, `Chromium ${browser.version()}`, process.env.PRESENTATION_ROWS_SCREENSHOT);

  assert.deepEqual(errors, []);
  console.log("PASS scrub is transient and selection changes dismiss it", browser.version());

  await browser.close();
  browser = await webkit.launch();
  const { page: webkitPage, open: openWebKit, errors: webkitErrors } = await openWorkspace(browser);
  await openWebKit("deck", "deck");
  const webkitBoard = webkitPage.locator('[data-page][data-revision="0"][aria-busy="false"]');
  await webkitBoard.waitFor();
  const webkitState = () => workspaceState(webkitBoard);
  const webkitBefore = await webkitState();
  assert.equal(webkitBefore.dirty, "false");
  const webkitResting = await webkitPage.getByLabel("Drawing", { exact: true }).evaluate(c => c.toDataURL());
  await webkitPage.clock.pauseAt(await webkitPage.evaluate(() => Date.now() + 1000));
  await checkPresenterKeys(webkitPage, webkitState, webkitBefore, webkitResting,
    `WebKit ${browser.version()}`, process.env.PRESENTATION_WEBKIT_SCREENSHOT);
  assert.deepEqual(webkitErrors, []);
  const profile = await webkit.launchPersistentContext("", { viewport: { width: 1440, height: 900 }, locale: "en-US" });
  try {
    await checkSlideRowMove(profile, save, "deck-rows-webkit");
    await checkSlideResize(profile, save, "deck-resize-webkit");
    await checkSlideFilmstrip(profile, `WebKit ${browser.version()}`);
  } finally {
    await profile.close();
  }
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
