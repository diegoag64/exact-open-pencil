import assert from "node:assert/strict";
import { once } from "node:events";
import { readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join } from "node:path";
import { parseArgs } from "node:util";

const [source, work, ...args] = process.argv.slice(2);
const { values } = parseArgs({ args, options: { "write-visual": { type: "string" }, "write-range-visual": { type: "string" },
  "write-binding-visual": { type: "string" }, "write-removal-visual": { type: "string" },
  "write-style-binding-visual": { type: "string" }, "write-rename-visual": { type: "string" } } });
const { chromium } = await import(join(source, "node_modules/@playwright/test/index.mjs"));
const mime = { ".js": "text/javascript", ".mjs": "text/javascript", ".wasm": "application/wasm",
  ".ttf": "font/ttf", ".woff2": "font/woff2", ".fig": "application/octet-stream" };
const server = createServer(async (req, res) => {
  const path = new URL(req.url, "http://local").pathname;
  if (path === "/") return res.setHeader("content-type", "text/html").end(
    '<!doctype html><meta charset="utf-8"><body style="margin:0;height:100vh;font:13px sans-serif"><div id="workspace-tabs"></div><div id="root" style="height:100vh"></div>');
  try {
    if (path.includes("..") || !mime[extname(path)]) throw Error("Unknown asset");
    res.setHeader("content-type", mime[extname(path)]).end(await readFile(join(work, "site", path)));
  } catch {
    res.writeHead(404).end();
  }
});
const browser = await chromium.launch();
try {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const origin = "http://127.0.0.1:" + server.address().port;
  const tab = await browser.newPage({ locale: "en-US", viewport: { width: 1100, height: 900 } });
  const external = [], errors = [];
  tab.on("pageerror", error => errors.push(error.message));
  await tab.route("**/*", route => {
    if (new URL(route.request().url()).origin === origin) return route.continue();
    external.push(route.request().url());
    return route.abort();
  });
  await tab.goto(origin);
  await tab.evaluate(async () => {
    const { roster } = await import("/index.mjs");
    window.workspace = new roster["drawing-view"].view({ element: document.querySelector("#root"), events: { emit() {} } });
    await new Promise(resolve => setTimeout(resolve));
    await workspace.open(new File([await (await fetch("/styles.fig")).arrayBuffer()], "Styles.fig"));
  });
  const group = tab.locator(".shared-styles");
  const menu = kind => group.locator(`select[data-style-kind="${kind}"]`);
  const section = kind => group.locator(`div[data-style-kind="${kind}"]`);
  const remove = kind => section(kind).getByRole("button", { name: "Remove style from file" });
  const rename = kind => section(kind).getByRole("button", { name: "Rename style" });
  const renameField = kind => section(kind).getByRole("textbox", { name: "Rename style" });
  const settled = () => tab.waitForFunction(() => !workspace.busy);
  const apply = intent => tab.evaluate(intent => workspace.apply(intent), intent);
  const select = (...names) => tab.evaluate(names => {
    const frame = workspace.state.rows.find(row => row.name === "Swatches");
    const rows = workspace.state.rows.concat(frame?.parts ?? []);
    return workspace.apply({ kind: "select", ids: names.map(name => rows.find(row => row.name === name).id) });
  }, names);
  const snapshot = () => tab.evaluate(() => {
    const frame = workspace.state.rows.find(row => row.name === "Swatches");
    const { bitmap } = workspace.tabs.get(workspace.active).images.get(frame.id);
    const context = new OffscreenCanvas(260, 156).getContext("2d");
    context.drawImage(bitmap, 0, 0, 260, 156);
    const rgb = x => [...context.getImageData(x, 55, 1, 1).data].slice(0, 3).join(",");
    return { colors: [rgb(45), rgb(129), rgb(216)],
      width: workspace.state.rows.find(row => row.name === "Label").width, revision: workspace.state.revision };
  });
  const id = (kind, name) => menu(kind).locator("option").filter({ hasText: new RegExp(`^${name}$`) }).getAttribute("value");
  const pick = async (kind, value) => {
    await menu(kind).selectOption(value);
    await settled();
  };
  const blue = "0,0,255", green = "0,255,0", red = "255,0,0";
  assert.equal(await group.isVisible(), false, "no selection");
  await select("Target", "Peer");
  assert.equal(await group.isVisible(), false, "multiple selection");
  await select("Target");
  assert.deepEqual(await group.locator("select").evaluateAll(menus => menus.map(menu => menu.dataset.styleKind)),
    ["fill", "stroke", "effect"], "applicable shared style controls");
  assert.deepEqual(await menu("fill").locator("option").allTextContents(), ["None", "Ocean"]);
  assert.deepEqual(await menu("stroke").locator("option").allTextContents(), ["None", "Ocean"]);
  assert.deepEqual(await menu("effect").locator("option").allTextContents(), ["None"]);
  assert.equal(await section("stroke").getByRole("button").count(), 0, "paint styles take their values from fills");
  const opened = await snapshot();
  assert.deepEqual(opened.colors, [green, blue, blue]);
  const ocean = await id("fill", "Ocean");
  await pick("fill", ocean);
  assert.equal(await menu("fill").inputValue(), ocean);
  assert.deepEqual((await snapshot()).colors, [blue, blue, blue], "applying a paint changes target pixels");
  await pick("fill", "");
  assert.equal(await menu("fill").inputValue(), "");
  assert.deepEqual((await snapshot()).colors, [blue, blue, blue], "detaching keeps pixels");
  console.log("Fill apply changed pixels; detach kept pixels and removed the link");

  await select("Stale");
  const selected = menu("fill").locator("option:checked");
  assert.deepEqual([await selected.textContent(), await selected.isDisabled()], ["Unavailable style", true]);
  assert.equal(await remove("fill").count(), 0, "a missing style can only be detached");
  assert.equal(await rename("fill").count(), 0);
  await pick("fill", "");
  assert.equal(await menu("fill").inputValue(), "");
  console.log("Unavailable style stayed visible and could be detached");

  await select("Source");
  await tab.evaluate(() => workspace.apply({ kind: "variableBinding", id: workspace.state.selection[0],
    field: "fills/0/color", variableId: "910:3" }));
  assert.equal(await menu("fill").inputValue(), ocean, "binding the source fill keeps the style link");
  const beforeRefusal = await snapshot();
  assert.deepEqual(beforeRefusal.colors, [blue, red, blue]);
  const refusal = await tab.evaluate(async () => {
    const { visit, revision, selection } = workspace.state;
    try {
      await workspace.ask(workspace.worker, { op: "apply", visit, revision, requestId: crypto.randomUUID(),
        intent: { kind: "styleApply", id: selection[0], styleKind: "fill", styleId: "910:99" } });
    } catch (error) { return error.message; }
  });
  assert.equal(refusal, "unknown-style");
  assert.deepEqual(await snapshot(), beforeRefusal);
  await section("fill").getByRole("button", { name: "Update style" }).click();
  await settled();
  assert.deepEqual((await snapshot()).colors, [blue, red, red], "updating a style repaints its other users");
  await apply({ kind: "undo" });
  assert.deepEqual((await snapshot()).colors, [blue, red, blue]);
  await apply({ kind: "redo" });
  assert.deepEqual((await snapshot()).colors, [blue, red, red]);
  console.log("Unknown style refused; update, undo and redo repainted linked peer only");

  await select("Target");
  const name = section("fill").getByRole("textbox", { name: "Style name" });
  const create = section("fill").getByRole("button", { name: "Create style" });
  await name.fill("   ");
  assert.equal(await create.isDisabled(), true, "blank style name");
  await name.fill("Indigo");
  await create.click();
  await settled();
  const created = await id("fill", "Indigo");
  assert.match(created, /^S:/);
  assert.equal(await menu("fill").inputValue(), "", "creation does not silently attach a style");
  await apply({ kind: "undo" });
  assert.deepEqual(await menu("fill").locator("option").allTextContents(), ["None", "Ocean"]);
  await apply({ kind: "redo" });
  assert.equal(await id("fill", "Indigo"), created);
  await pick("fill", created);
  assert.equal(await menu("fill").inputValue(), created);
  await select("Peer");
  await pick("stroke", created);
  assert.equal(await menu("stroke").inputValue(), created);
  console.log("Blank create blocked; named creation and its undo/redo restored the same style ID");
  assert.equal(await rename("stroke").count(), 1, "a linked stroke offers rename");
  await renameField("stroke").fill("Discard");
  await pick("stroke", ocean);
  assert.equal(await renameField("stroke").inputValue(), "Ocean", "changing the link resets the rename field");
  await apply({ kind: "undo" });
  assert.equal(await renameField("stroke").inputValue(), "Indigo");
  await renameField("stroke").fill("Deep indigo");
  await rename("stroke").click();
  await settled();
  assert.equal(await menu("stroke").inputValue(), created);
  await select("Target");
  assert.equal(await menu("fill").inputValue(), created);
  assert.equal(await menu("fill").locator("option:checked").textContent(), "Deep indigo");
  await apply({ kind: "undo" });
  assert.equal(await renameField("fill").inputValue(), "Indigo");

  await select("Swatches");
  assert.deepEqual(await menu("grid").locator("option").allTextContents(), ["None"]);
  await select("Label");
  await pick("text", await id("text", "Large label"));
  const restyled = await snapshot();
  assert.ok(restyled.width > opened.width, "text style remeasures the text");
  await apply({ kind: "undo" });
  assert.equal((await snapshot()).width, opened.width);
  await apply({ kind: "redo" });
  assert.equal((await snapshot()).width, restyled.width);
  console.log(`Text style widened label from ${Math.round(opened.width)} to ${Math.round(restyled.width)} px; undo and redo followed`);

  await tab.evaluate(async () => {
    const { visit, revision } = workspace.state;
    const { data } = await workspace.ask(workspace.worker, { op: "save", visit, revision });
    await workspace.open(new File([data], "Reopened.fig"));
  });
  await select("Stale");
  assert.equal(await menu("fill").inputValue(), "");
  await select("Peer");
  assert.equal(await menu("fill").inputValue(), await id("fill", "Ocean"));
  const reopened = await id("stroke", "Indigo");
  assert.equal(await menu("stroke").inputValue(), reopened);
  await select("Target");
  assert.notEqual(reopened, created);
  assert.equal(await menu("fill").inputValue(), reopened);
  assert.deepEqual(await snapshot(), { ...restyled, revision: 0 });
  console.log("FIG reopen preserved style links, updated pixels and text geometry; created style got a new ID");

  const checkConsumers = async (linked, revision) => {
    const expected = linked ? reopened : "";
    await select("Peer");
    assert.equal(await menu("stroke").inputValue(), expected, "peer stroke link");
    assert.equal(await menu("fill").inputValue(), await id("fill", "Ocean"), "other style stays linked");
    await select("Target");
    assert.equal(await menu("fill").inputValue(), expected, "target fill link");
    assert.deepEqual(await menu("fill").locator("option").allTextContents(),
      linked ? ["None", "Indigo", "Ocean"] : ["None", "Ocean"], "style catalog");
    assert.equal(await remove("fill").count(), Number(linked));
    assert.deepEqual(await snapshot(), { ...restyled, revision }, "removal keeps pixels and geometry");
  };
  assert.equal(await remove("fill").count(), 1, "linked fill has a removal action");
  if (values["write-removal-visual"]) {
    await remove("fill").evaluate(button => button.scrollIntoView({ block: "center" }));
    await tab.screenshot({ path: values["write-removal-visual"] });
  }
  await remove("fill").click();
  await settled();
  assert.equal(await tab.evaluate(() => workspace.selected().name), "Target", "removal keeps selection");
  assert.equal(await menu("fill").inputValue(), "");
  await checkConsumers(false, 1);
  await apply({ kind: "undo" });
  await checkConsumers(true, 2);
  await apply({ kind: "redo" });
  await checkConsumers(false, 3);
  await tab.evaluate(async () => {
    const { visit, revision } = workspace.state;
    const { data } = await workspace.ask(workspace.worker, { op: "save", visit, revision });
    await workspace.open(new File([data], "After removal.fig"));
  });
  await checkConsumers(false, 0);
  if (values["write-visual"]) await tab.screenshot({ path: values["write-visual"] });
  console.log("Inspector removal cleared fill and stroke links, preserved Ocean, pixels and geometry through undo, redo and FIG reopen");

  await tab.evaluate(async () => {
    const { data } = await workspace.ask(workspace.worker, { op: "snapshot" });
    window.beforeRangeStyles = new File([data], "Before range styles.fig");
  });
  await select("Range label");
  const type = await id("text", "Large label"), ink = await id("fill", "Ocean");
  const editor = tab.locator(".label-input");
  const selectCharacters = async () => {
    if (!(await editor.count())) {
      await tab.waitForFunction(() => !workspace.busy && workspace.labelTarget());
      await tab.evaluate(() => workspace.activeCanvas().focus());
      await tab.keyboard.press("Enter");
    }
    await editor.waitFor({ state: "attached" });
    await editor.press("Home");
    for (const _ of "Selected") await editor.press("Shift+ArrowRight");
    await tab.waitForFunction(() => {
      const input = workspace.textSelection?.input;
      return input?.value.slice(input.selectionStart, input.selectionEnd) === "Selected";
    });
  };
  const pickRange = async (kind, styleId) => {
    await selectCharacters();
    await menu(kind).focus();
    await pick(kind, styleId);
  };
  const captureRange = () => tab.evaluate(() => {
    const row = workspace.state.rows.find(row => row.name === "Range label");
    const { bitmap, dx, dy } = workspace.tabs.get(workspace.active).images.get(row.id);
    const canvas = document.createElement("canvas");
    canvas.width = 320;
    canvas.height = 70;
    const context = canvas.getContext("2d");
    context.fillStyle = "white";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, dx, dy);
    const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
    const black = [], red = [];
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i], g = data[i + 1], b = data[i + 2];
      const bounds = g < 30 && b < 30 ? r < 30 ? black : r > 225 ? red : null : null;
      if (bounds) {
        const x = (i / 4) % canvas.width, y = Math.floor(i / 4 / canvas.width);
        bounds[0] = Math.min(x, bounds[0] ?? x);
        bounds[1] = Math.min(y, bounds[1] ?? y);
        bounds[2] = Math.max(x, bounds[2] ?? x);
        bounds[3] = Math.max(y, bounds[3] ?? y);
      }
    }
    return { black, red, image: canvas.toDataURL() };
  });
  const plain = await captureRange();
  await pickRange("text", type);
  const sized = await captureRange();
  await pickRange("fill", ink);
  const ranged = await captureRange();
  const height = ([, top, , bottom]) => bottom - top + 1;
  assert.deepEqual(plain.red, []);
  assert.deepEqual(sized.red, []);
  assert.ok(ranged.red[2] < ranged.black[0], "only the left word takes the updated red style");
  assert.ok(height(ranged.red) > height(ranged.black), "the styled word is larger than the untouched word");
  assert.equal(height(ranged.black), height(plain.black), "untouched characters keep their original size");
  assert.equal(await editor.count(), 1, "the inspector keeps the character selection active");
  await editor.press("Escape");
  await settled();
  await apply({ kind: "undo" });
  assert.equal((await captureRange()).image, sized.image);
  await apply({ kind: "undo" });
  assert.equal((await captureRange()).image, plain.image);
  await apply({ kind: "redo" });
  await apply({ kind: "redo" });
  assert.equal((await captureRange()).image, ranged.image);
  await tab.evaluate(async () => {
    const { visit, revision } = workspace.state;
    const { data } = await workspace.ask(workspace.worker, { op: "save", visit, revision });
    await workspace.open(new File([data], "Selected characters.fig"));
  });
  const reopenedRange = await captureRange();
  assert.equal(reopenedRange.image, ranged.image, "independently reopened FIG keeps both rendered ranges");
  if (values["write-range-visual"]) {
    const proof = await tab.evaluate(async images => {
      const canvas = document.createElement("canvas");
      canvas.width = 672;
      canvas.height = 118;
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#edf1f6";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      for (const [i, [label, url]] of images.entries()) {
        const bitmap = await createImageBitmap(await (await fetch(url)).blob());
        const x = 10 + 332 * i;
        ctx.fillStyle = "#263142";
        ctx.font = "14px sans-serif";
        ctx.fillText(label, x + 4, 22);
        ctx.drawImage(bitmap, x, 32);
        bitmap.close();
      }
      return canvas.toDataURL().split(",")[1];
    }, [["Before applying styles", plain.image], ["After applying both styles and reopening FIG", reopenedRange.image]]);
    await writeFile(values["write-range-visual"], Buffer.from(proof, "base64"));
  }
  console.log("Range styles: selected red glyphs", ranged.red, "untouched black glyphs", ranged.black,
    "· undo, redo and FIG reopen preserved the expected rasters");

  await select("Label");
  const large = await id("text", "Large label");
  assert.equal(await menu("text").inputValue(), large);
  await remove("text").press("Enter");
  await settled();
  assert.ok(await menu("text").evaluate(select => select.getRootNode().activeElement === select),
    "keyboard focus returns to the style picker");
  assert.deepEqual(await menu("text").locator("option").allTextContents(), ["None"]);
  assert.equal((await snapshot()).width, restyled.width, "the layer keeps its size");
  assert.equal((await captureRange()).image, ranged.image, "the styled characters keep their appearance");
  await apply({ kind: "undo" });
  assert.equal(await menu("text").inputValue(), large);
  console.log("Enter removed a shared text style, kept the layer and range appearance and returned focus to Text");

  await tab.evaluate(() => workspace.open(window.beforeRangeStyles));
  await select("Range label");
  const reopenedInk = await id("fill", "Ocean");
  await selectCharacters();
  await editor.dispatchEvent("compositionstart");
  const composing = await tab.evaluate(() => workspace.state.revision);
  await pick("fill", "");
  assert.equal(await tab.evaluate(() => workspace.state.revision), composing, "a picker does not style IME preedit");
  await editor.dispatchEvent("compositionend", { data: "" });
  await editor.press("End");
  await tab.waitForFunction(() => {
    const label = workspace.textSelection;
    return label && !label.point && label.input.selectionStart === label.input.selectionEnd;
  });
  await menu("fill").focus();
  await pick("fill", reopenedInk);
  assert.equal(await menu("fill").inputValue(), reopenedInk, "a collapsed selection applies a layer style");
  assert.equal(await remove("fill").count(), 0, "editing characters hides document-wide removal");
  assert.deepEqual((await captureRange()).black, [], "the layer style affects both words");
  await editor.press("Escape");
  await settled();
  await apply({ kind: "undo" });
  assert.equal((await captureRange()).image, plain.image);

  await selectCharacters();
  await tab.keyboard.insertText("😊Typed");
  await editor.press("Shift+End");
  await tab.waitForFunction(() => {
    const draft = workspace.textSelection;
    const input = draft?.input;
    return input && !draft.point && input.value.slice(input.selectionStart, input.selectionEnd) === " Untouched";
  });
  await menu("fill").focus();
  await pick("fill", reopenedInk);
  const typed = await captureRange();
  assert.equal(await editor.inputValue(), "😊Typed Untouched");
  assert.ok(typed.black[2] < typed.red[0],
    `style offsets apply after pending UTF-16 input: black ${typed.black}, red ${typed.red}`);
  await editor.press("Escape");
  await settled();
  console.log("Range styles: IME preedit ignored, collapsed selection used the layer, and pending UTF-16 typing committed before the range");

  await tab.evaluate(() => workspace.open(window.beforeRangeStyles));
  await select("Range label");
  const bindings = tab.locator(".variable-bindings");
  const binding = field => bindings.locator(`select[data-field="${field}"]`);
  const fill = binding("fills/0/color"), size = binding("fontSize");
  const coral = "910:3", displaySize = "910:4";
  const revision = () => tab.evaluate(() => workspace.state.revision);
  const setVariable = (id, value) => apply({ kind: "variableValue", id, modeId: "910:2", value });
  const saveAndReopen = () => tab.evaluate(async () => {
    const { visit, revision } = workspace.state;
    const { data } = await workspace.ask(workspace.worker, { op: "save", visit, revision });
    await workspace.open(new File([data], "Bound characters.fig"));
  });
  const bindRange = async (menu, variableId) => {
    await selectCharacters();
    await menu.focus();
    await menu.selectOption(variableId);
    await settled();
    assert.equal(await editor.count(), 1, "a binding control keeps the character selection active");
    assert.equal(await menu.locator("option:checked").textContent(), "—", "a character range shows no layer binding");
  };
  const leave = async () => {
    await editor.press("Escape");
    await settled();
  };
  const unbound = await captureRange();
  assert.equal(unbound.image, plain.image);

  await bindRange(fill, coral);
  const colored = await captureRange();
  assert.ok(colored.red.length && colored.red[2] < colored.black[0], "only the selected word takes the color variable");
  await bindRange(size, displaySize);
  const bound = await captureRange();
  assert.ok(bound.red[2] < bound.black[0], "the selected word keeps its color variable");
  assert.ok(height(bound.red) > height(colored.red), "the selected word takes the size variable");
  assert.equal(height(bound.black), height(unbound.black), "unselected characters keep their size");
  if (values["write-binding-visual"]) await tab.screenshot({ path: values["write-binding-visual"] });
  await size.press("Escape");
  assert.ok(await editor.evaluate(input => input.getRootNode().activeElement === input), "Escape returns to the text");
  await leave();
  await apply({ kind: "undo" });
  assert.equal((await captureRange()).image, colored.image);
  await apply({ kind: "undo" });
  assert.equal((await captureRange()).image, unbound.image);
  await apply({ kind: "redo" });
  await apply({ kind: "redo" });
  assert.equal((await captureRange()).image, bound.image);

  await saveAndReopen();
  await select("Range label");
  assert.equal((await captureRange()).image, bound.image, "reopened FIG keeps both character values");
  assert.deepEqual([await fill.inputValue(), await size.inputValue()], ["", ""], "the layer stays unbound");
  await setVariable(coral, { r: 0, g: 0, b: 1, a: 1 });
  await setVariable(displaySize, 48);
  const followed = await captureRange();
  assert.deepEqual(followed.red, [], "the selected characters follow the color variable");
  assert.notEqual(followed.image, bound.image);
  assert.equal(height(followed.black), height(unbound.black), "unselected characters do not follow either variable");
  await setVariable(coral, { r: 1, g: 0, b: 0, a: 1 });
  const resized = await captureRange();
  assert.ok(height(resized.red) > height(bound.red), "the selected characters follow the size variable");

  await selectCharacters();
  await editor.press("End");
  for (const _ of "Untouched") await editor.press("Shift+ArrowLeft");
  const clean = await revision();
  for (const menu of [fill, size]) {
    await menu.focus();
    await menu.selectOption("");
    await settled();
  }
  assert.equal(await revision(), clean, "unselected characters have no bindings to remove");
  await leave();
  await bindRange(fill, "");
  await bindRange(size, "");
  assert.equal((await captureRange()).image, resized.image, "unbinding keeps the values");
  await leave();
  await setVariable(coral, { r: 0, g: 0, b: 1, a: 1 });
  await setVariable(displaySize, 18);
  assert.equal((await captureRange()).image, resized.image, "unbound characters no longer follow");
  console.log("Range bindings: selected glyphs", bound.red, "unselected glyphs", bound.black,
    "· values and bindings survived undo, redo and FIG reopen; unselected characters stayed unbound");

  await tab.evaluate(() => workspace.open(window.beforeRangeStyles));
  await select("Range label");
  await selectCharacters();
  await editor.dispatchEvent("compositionstart");
  const preedit = await revision();
  await fill.selectOption(coral);
  await settled();
  assert.equal(await revision(), preedit, "a binding control does not bind IME preedit");
  assert.equal(await fill.inputValue(), "__range__");
  await editor.dispatchEvent("compositionend", { data: "" });
  await editor.press("End");
  await tab.waitForFunction(() => {
    const label = workspace.textSelection;
    return label && !label.point && label.input.selectionStart === label.input.selectionEnd;
  });
  await fill.focus();
  await fill.selectOption(coral);
  await settled();
  assert.equal(await editor.count(), 1);
  assert.equal(await fill.inputValue(), coral, "a collapsed selection binds the layer");
  assert.deepEqual((await captureRange()).black, [], "the layer binding affects both words");
  await leave();
  await apply({ kind: "undo" });
  assert.equal((await captureRange()).image, plain.image);

  await selectCharacters();
  await tab.keyboard.insertText("😊Typed");
  await editor.press("Shift+End");
  await tab.waitForFunction(() => {
    const draft = workspace.textSelection;
    const input = draft?.input;
    return input && !draft.point && input.value.slice(input.selectionStart, input.selectionEnd) === " Untouched";
  });
  await fill.focus();
  await fill.selectOption(coral);
  await settled();
  const bindingTyped = await captureRange();
  assert.equal(await editor.inputValue(), "😊Typed Untouched");
  assert.ok(bindingTyped.black[2] < bindingTyped.red[0],
    `binding offsets apply after pending UTF-16 input: black ${bindingTyped.black}, red ${bindingTyped.red}`);
  await leave();
  console.log("Range bindings: IME preedit ignored, collapsed selection bound the layer, and pending UTF-16 typing committed before the range");

  await tab.evaluate(() => workspace.open(window.beforeRangeStyles));
  await select("Range label");
  const enterText = async () => {
    await tab.waitForFunction(() => !workspace.busy && workspace.labelTarget());
    await tab.evaluate(() => workspace.activeCanvas().focus());
    await tab.keyboard.press("Enter");
    await editor.waitFor({ state: "attached" });
  };
  const chooseForAll = async (menu, variableId) => {
    await enterText();
    assert.equal(await menu.locator("option:checked").textContent(), "—", "Enter selects all characters");
    await menu.focus();
    await menu.selectOption(variableId);
    await settled();
    await leave();
  };
  await chooseForAll(fill, coral);
  assert.deepEqual((await captureRange()).black, [], "every character takes the variable");
  assert.equal(await fill.inputValue(), "", "the layer stays unbound after Enter selects all");
  await bindRange(fill, coral);
  await leave();
  await chooseForAll(fill, "");
  const released = await captureRange();
  await setVariable(coral, { r: 0, g: 0, b: 1, a: 1 });
  assert.equal((await captureRange()).image, released.image, "None unbinds every character");
  console.log("Range bindings: Enter's whole-text selection bound and unbound characters");

  await tab.evaluate(() => workspace.open(window.beforeRangeStyles));
  await select("Range label");
  await bindRange(fill, coral);
  await bindRange(size, displaySize);
  await leave();
  await apply({ kind: "variableCollectionRemove", collectionId: "910:1" });
  for (const menu of [fill, size]) {
    assert.equal(await menu.count(), 1, "a character binding without a live variable keeps its control");
    const before = await revision();
    await selectCharacters();
    await menu.focus();
    await menu.selectOption("");
    await settled();
    assert.equal(await editor.count(), 1, "removing the chosen menu keeps the character selection active");
    await leave();
    assert.equal(await revision(), before + 1, "None detaches the deleted variable from the characters");
    assert.equal(await menu.count(), 0, "a detached field with no variables has no control");
  }
  console.log("Range bindings: characters detached from deleted variables");

  await tab.evaluate(async () => {
    await workspace.open(new File([await (await fetch("/headings.fig")).arrayBuffer()], "Headings.fig"));
  });
  const styleBindings = section("text").locator("details");
  const styleSize = styleBindings.getByRole("combobox", { name: "Font size", exact: true });
  const titleSize = "920:4";
  await select("Label");
  assert.equal(await styleBindings.isVisible(), false, "no style binding on an unlinked layer");
  assert.equal(await rename("text").count(), 0);
  await select("Compact");
  assert.equal(await styleBindings.isVisible(), true, "a linked text style offers variable bindings");
  const summary = styleBindings.locator("summary");
  assert.equal(await summary.textContent(), "Style variables · Heading");
  await summary.press("Enter");
  for (const field of ["Font family", "Font style", "Font size", "Font weight", "Letter spacing",
    "Line height", "Paragraph spacing", "Paragraph indent"]) {
    const menu = styleBindings.getByRole("combobox", { name: field, exact: true });
    const strings = field === "Font family" || field === "Font style";
    assert.deepEqual(await menu.locator("option").allTextContents(),
      strings ? ["None", "Type scale / Family"] : ["None", "Palette / Display size", "Type scale / Title"], field);
  }
  const checkHeading = async (name, expected, variableId, styleName = "Heading") => {
    await select(name);
    assert.equal(await menu("text").locator("option:checked").textContent(), styleName, name + " style name");
    assert.equal(await menu("text").inputValue(), await id("text", styleName), name + " style link");
    assert.equal(await tab.evaluate(() => workspace.state.fontSize), expected, name + " size");
    assert.equal(await size.inputValue(), "", name + " layer stays unbound");
    if (!await styleBindings.evaluate(details => details.open)) await styleBindings.locator("summary").click();
    assert.equal(await styleSize.inputValue(), variableId, name + " style binding");
  };
  const checkModes = async (step, compact, roomy, variableId) => {
    assert.equal(await revision(), step);
    await checkHeading("Compact", compact, variableId);
    await checkHeading("Roomy", roomy, variableId);
  };
  await styleSize.focus();
  await styleSize.selectOption(titleSize);
  await settled();
  assert.ok(await styleSize.evaluate(menu => menu.getRootNode().activeElement === menu), "style menu keeps focus");
  await checkModes(1, 18, 30, titleSize);
  if (values["write-style-binding-visual"]) {
    await styleSize.evaluate(select => select.scrollIntoView({ block: "center" }));
    await tab.screenshot({ path: values["write-style-binding-visual"] });
  }
  await apply({ kind: "undo" });
  await checkModes(2, 14, 14, "");
  await apply({ kind: "redo" });
  await checkModes(3, 18, 30, titleSize);
  await styleSize.selectOption("");
  await settled();
  await checkModes(4, 18, 18, "");
  await apply({ kind: "undo" });
  await checkModes(5, 18, 30, titleSize);
  await saveAndReopen();
  await checkModes(0, 18, 30, titleSize);
  const headingId = await menu("text").inputValue();
  const renamed = "Type / Display";
  const field = renameField("text");
  assert.equal(await field.inputValue(), "Heading");
  for (const invalid of ["  ", " Heading "]) {
    await field.fill(invalid);
    assert.equal(await rename("text").isDisabled(), true);
    await field.press("Enter");
  }
  await field.fill("Discard");
  await field.press("Escape");
  assert.equal(await field.inputValue(), "Heading");
  assert.equal(await revision(), 0);
  await field.fill("  " + renamed + "  ");
  await field.press("Enter");
  await settled();
  assert.ok(await field.evaluate(input => input.getRootNode().activeElement === input), "rename keeps keyboard focus");
  assert.equal(await tab.evaluate(() => workspace.selected().name), "Roomy");
  const checkRename = async (step, styleName, styleId) => {
    assert.equal(await revision(), step);
    for (const [consumer, expected] of [["Compact", 18], ["Roomy", 30]]) {
      await checkHeading(consumer, expected, titleSize, styleName);
      assert.equal(await menu("text").inputValue(), styleId, consumer + " keeps its style ID");
      assert.equal(await summary.textContent(), "Style variables · " + styleName);
      assert.equal(await field.inputValue(), styleName);
    }
  };
  await checkRename(1, renamed, headingId);
  await apply({ kind: "undo" });
  await checkRename(2, "Heading", headingId);
  await apply({ kind: "redo" });
  await checkRename(3, renamed, headingId);
  await saveAndReopen();
  await select("Roomy");
  const savedId = await menu("text").inputValue();
  await checkRename(0, renamed, savedId);
  if (values["write-rename-visual"]) {
    await field.evaluate(input => input.scrollIntoView({ block: "center" }));
    await tab.screenshot({ path: values["write-rename-visual"] });
  }
  await tab.evaluate(() => workspace.activeCanvas().focus());
  await tab.keyboard.press("Enter");
  await editor.waitFor({ state: "attached" });
  assert.equal(await styleBindings.isVisible(), false, "no shared binding edits in a text draft");
  assert.equal(await rename("text").count(), 0);
  const collection = tab.getByRole("textbox", { name: "Collection: Type scale", exact: true });
  const mode = tab.getByRole("textbox", { name: "Rename mode: Type scale / Roomy", exact: true });
  const addMode = tab.getByRole("button", { name: "Add mode: Type scale", exact: true });
  const duplicate = tab.getByRole("button", { name: "Duplicate mode: Type scale / Roomy", exact: true });
  const setDefault = tab.getByRole("button", { name: "Set as default: Type scale / Roomy", exact: true });
  assert.ok(await setDefault.isDisabled(), "no default change in a text draft");
  assert.ok(await duplicate.isDisabled(), "no duplication in a text draft");
  assert.ok(await addMode.isDisabled(), "no mode creation in a text draft");
  assert.ok(await collection.isDisabled(), "no collection rename in a text draft");
  assert.ok(await mode.isDisabled(), "no mode rename in a text draft");
  await editor.press("Escape");
  await settled();
  assert.ok(await collection.isEnabled(), "collection rename returns after Escape");
  assert.ok(await mode.isEnabled(), "mode rename returns after Escape");
  assert.ok(await addMode.isEnabled(), "mode creation returns after Escape");
  assert.ok(await duplicate.isEnabled(), "duplication returns after Escape");
  assert.ok(await setDefault.isEnabled(), "default editing returns after Escape");
  await tab.evaluate(() => workspace.command("nextPage"));
  await settled();
  await checkHeading("Later title", 30, titleSize, renamed);
  assert.equal(await menu("text").inputValue(), savedId, "unvisited consumer keeps its link");
  console.log("Renamed Heading to Type / Display, kept bindings and links through undo, redo and FIG reopen");
  await apply({ kind: "variableCollectionRemove", collectionId: "920:1" });
  assert.equal(await mode.count(), 0, "removed collections expose no mode fields");
  assert.equal(await addMode.count(), 0, "removed collections expose no Add mode button");
  assert.equal(await duplicate.count(), 0, "removed collections expose no Duplicate mode button");
  assert.equal(await setDefault.count(), 0, "removed collections expose no Set as default button");
  const stale = styleSize.locator("option:checked");
  assert.deepEqual([await stale.textContent(), await stale.isDisabled()], ["Unavailable variable", true]);
  await styleSize.selectOption("");
  await settled();
  assert.equal(await styleSize.inputValue(), "", "clear a stale style binding");
  console.log("Shared Heading: 14/14 → 18/30, unbound 18/18, history and FIG reopen including Roomy on the unvisited page");
  assert.deepEqual(external, []);
  assert.deepEqual(errors, []);
  console.log("Chromium", browser.version(), "· web workspace shared style editing passed");
} finally {
  await browser.close();
  server.close();
}
