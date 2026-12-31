import assert from "node:assert/strict";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join } from "node:path";
import { parseArgs } from "node:util";

const [source, work, ...args] = process.argv.slice(2);
const { values } = parseArgs({ args, options: {
  "write-visual": { type: "string" }, "write-formula-visual": { type: "string" },
  "write-document-variable-visual": { type: "string" },
  "write-easing-visual": { type: "string" },
  "write-collection-visual": { type: "string" },
  "write-mode-visual": { type: "string" },
  "write-add-mode-visual": { type: "string" },
  "write-duplicate-mode-visual": { type: "string" },
  "write-default-mode-visual": { type: "string" },
  "write-remove-mode-visual": { type: "string" },
  "write-remove-collection-visual": { type: "string" },
  "write-add-collection-visual": { type: "string" },
  "write-add-variable-visual": { type: "string" },
  "write-variable-rename-visual": { type: "string" },
  "write-variable-remove-visual": { type: "string" },
  "write-variable-duplicate-visual": { type: "string" },
  "write-variable-reorder-visual": { type: "string" },
  "write-variable-group-visual": { type: "string" },
  "write-variable-group-filter-visual": { type: "string" },
  "write-variable-filtered-reorder-visual": { type: "string" },
  "write-variable-type-filter-visual": { type: "string" },
  "write-variable-description-visual": { type: "string" },
  "write-variable-publishing-visibility-visual": { type: "string" },
  "write-variable-scopes-visual": { type: "string" },
  "write-variable-css-name-visual": { type: "string" },
  "write-variable-unit-visual": { type: "string" },
  "write-variable-expression-visual": { type: "string" },
  "write-css-picker-visual": { type: "string" },
  "write-css-completion-visual": { type: "string" },
  "write-css-pill-visual": { type: "string" },
} });
const { chromium, webkit } = await import(join(source, "node_modules/@playwright/test/index.mjs"));
const useWebKit = process.env.PORT_VALUES_BROWSER === "webkit";
const mime = { ".js": "text/javascript", ".mjs": "text/javascript", ".wasm": "application/wasm",
  ".ttf": "font/ttf", ".woff2": "font/woff2", ".fig": "application/octet-stream" };
const server = createServer(async (req, res) => {
  const path = new URL(req.url, "http://local").pathname;
  if (path === "/") return res.setHeader("content-type", "text/html").end(
    '<!doctype html><meta charset="utf-8"><body style="margin:0;height:100vh;font:13px sans-serif"><div><div id="workspace-tabs"></div></div><div id="root" style="height:100vh"></div>');
  try {
    if (path.includes("..") || !mime[extname(path)]) throw Error("Unknown asset");
    res.setHeader("content-type", mime[extname(path)]).end(await readFile(join(work, "site", path)));
  } catch {
    res.writeHead(404).end();
  }
});
const viewport = { width: 1100, height: 900 };
const browser = useWebKit ? await webkit.launchPersistentContext(join(work, "profile"), { viewport }) : await chromium.launch();
try {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const origin = "http://127.0.0.1:" + server.address().port;
  const tab = useWebKit ? await browser.newPage() : await browser.newPage({ viewport });
  const external = [], errors = [];
  tab.on("pageerror", error => { errors.push(error.message); });
  await tab.route("**/*", route => {
    if (new URL(route.request().url()).origin === origin) return route.continue();
    external.push(route.request().url());
    return route.abort();
  });
  await tab.addInitScript(() => {
    // The workspace asks for shader effects only where WebGPU exists.
    if (!navigator.gpu) Object.defineProperty(navigator, "gpu", { value: {} });
    window.effectRequests = [];
    window.modeValueRequests = [];
    window.collectionDraftRequests = [];
    window.variableRenameRequests = [];
    window.variableDescriptionRequests = [];
    window.variablePublishingVisibilityRequests = [];
    window.variableScopeRequests = [];
    window.variableCssNameRequests = [];
    window.variableRemoveRequests = [];
    window.variableDuplicateRequests = [];
    window.variableReorderRequests = [];
    window.variableGroupRequests = [];
    const post = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (message, ...rest) {
      if (message?.intent?.kind === "variableValue") window.effectRequests.push(message.effectInput === true);
      if (message?.intent?.kind === "variableCollectionModeDefault" && message.intent.modeId === "910:3")
        window.defaultEffectInput = message.effectInput === true;
      if (message?.intent?.kind === "variableCollectionModeRemove")
        window.removeEffectInput = message.effectInput === true;
      if (message?.intent?.kind === "variableCollectionRemove")
        window.removeCollectionEffectInput = message.effectInput === true;
      if (message?.intent?.kind === "variableMode") {
        if (message.intent.modeId === null) window.clearModeEffectInput = message.effectInput === true;
        else window.setModeEffectInput = message.effectInput === true;
      }
      if (["variableCollectionModeRename", "variableValue"].includes(message?.intent?.kind))
        window.modeValueRequests.push(message.intent.modeId);
      if (["variableCollectionRename", "variableCollectionModeRename", "variableValue"].includes(message?.intent?.kind))
        window.collectionDraftRequests.push(message.intent.kind);
      if (message?.op === "browseVariable") window.collectionDraftRequests.push(message.op);
      if (message?.intent?.kind === "variableRename") window.variableRenameRequests.push(message.intent);
      if (message?.intent?.kind === "variableDescription") window.variableDescriptionRequests.push(message.intent);
      if (message?.intent?.kind === "variablePublishingVisibility") window.variablePublishingVisibilityRequests.push(message.intent);
      if (message?.intent?.kind === "variableScope") window.variableScopeRequests.push(message.intent);
      if (message?.intent?.kind === "variableCssName") window.variableCssNameRequests.push(message.intent);
      if (message?.intent?.kind === "variableRemove")
        window.variableRemoveRequests.push({ intent: message.intent, effectInput: message.effectInput });
      if (message?.intent?.kind === "variableDuplicate") window.variableDuplicateRequests.push(message.intent);
      if (message?.intent?.kind === "variableReorder") window.variableReorderRequests.push(message.intent);
      if (message?.intent?.kind === "variableMoveToGroup") window.variableGroupRequests.push(message.intent);
      return post.call(this, message, ...rest);
    };
  });
  await tab.goto(origin);
  await tab.evaluate(async () => {
    const { roster } = await import("/index.mjs");
    window.workspace = new roster["drawing-view"].view({ element: document.querySelector("#root"), events: { emit() {} } });
    // Mounting finishes in a microtask that reads the language and saved settings.
    await new Promise(resolve => setTimeout(resolve));
    await window.workspace.open(new File([await (await fetch("/values.fig")).arrayBuffer()], "Values.fig"));
  });
  const settled = () => tab.waitForFunction(() => !window.workspace.busy);
  const layer = name => tab.evaluate(name => {
    const { rows } = window.workspace.state;
    return rows.concat(rows.find(row => row.name === "Parent").parts).find(row => row.name === name);
  }, name);
  async function select(name) {
    const { id } = await layer(name);
    await tab.evaluate(id => window.workspace.apply({ kind: "select", ids: [id] }), id);
  }
  const field = async (variable, mode, control = "input,textarea,select") => {
    const key = await tab.evaluate(([variable, mode]) => {
      const entry = window.workspace.state.variableValues?.find(entry => entry.name === variable);
      return entry && [entry.id, entry.modes.find(entry => entry.name === mode).id];
    }, [variable, mode]);
    assert.ok(key, `no value input for ${variable}`);
    return tab.locator(`.variable-values :is(${control}):not(.variable-formula,.variable-css-source)[data-variable-id="${key[0]}"][data-mode-id="${key[1]}"]`);
  };
  async function type(variable, mode, value) {
    const input = await field(variable, mode);
    await input.fill(value);
    await input.blur();
    await settled();
  }
  // RGB inside each rectangle of the frame picture, and the layer geometry.
  const snapshot = () => tab.evaluate(() => {
    const { workspace } = window;
    const frame = workspace.state.rows.find(row => row.name === "Parent");
    const { bitmap } = workspace.tabs.get(workspace.active).images.get(frame.id);
    const canvas = new OffscreenCanvas(120, 120);
    const context = canvas.getContext("2d");
    context.drawImage(bitmap, 0, 0, 120, 120);
    const rgb = (x, y) => [...context.getImageData(x, y, 1, 1).data].slice(0, 3).join(",");
    const width = name => workspace.state.rows.concat(frame.parts).find(row => row.name === name).width;
    return { child: rgb(14, 20), wide: rgb(50, 20), sibling: rgb(14, 50), fixed: rgb(14, 80),
      childWidth: width("Child"), labelWidth: width("Label"), revision: workspace.state.revision };
  });
  const history = async kind => {
    await tab.evaluate(kind => window.workspace.apply({ kind }), kind);
  };
  const formula = (name, mode, collection = "Theme") =>
    tab.getByRole("textbox", { name: `Formula: ${collection} / ${name} / ${mode}`, exact: true });
  const formulaSnapshot = () => tab.evaluate(() => {
    const { workspace } = window;
    const { rows, revision, dirty, undo, redo } = workspace.state;
    const frame = rows.find(row => row.name === "Parent");
    const { bitmap } = workspace.tabs.get(workspace.active).images.get(frame.id);
    const canvas = new OffscreenCanvas(120, 120);
    const context = canvas.getContext("2d");
    context.drawImage(bitmap, 0, 0, 120, 120);
    const pixel = [...context.getImageData(94, 50, 1, 1).data].slice(0, 3).join(",");
    return { width: frame.parts.find(row => row.name === "Formula").width, pixel, revision, dirty, undo, redo };
  });
  async function typeFormula(input, source) {
    await input.fill(source);
    await input.blur();
    await settled();
  }
  const report = (label, state) => console.log(`${label}: revision ${state.revision}, Child ${state.child} ` +
    `(width ${state.childWidth}), Sibling ${state.sibling}, Label width ${Math.round(state.labelWidth)}`);

  assert.equal(await tab.locator(".variable-values").isVisible(), false, "no selection");
  const collection = name => tab.getByRole("textbox", { name: "Collection: " + name, exact: true });
  const modeName = (collection, mode) =>
    tab.getByRole("textbox", { name: `Rename mode: ${collection} / ${mode}`, exact: true });
  const theme = collection("Theme");
  const addMode = name => tab.getByRole("button", { name: "Add mode: " + name, exact: true });
  const duplicateMode = (collection, mode) =>
    tab.getByRole("button", { name: `Duplicate mode: ${collection} / ${mode}`, exact: true });
  const setDefault = (collection, mode) =>
    tab.getByRole("button", { name: `Set as default: ${collection} / ${mode}`, exact: true });
  const removeMode = (collection, mode) =>
    tab.getByRole("button", { name: `Remove mode: ${collection} / ${mode}`, exact: true });
  const removeCollection = name => tab.getByRole("button", { name: "Remove collection: " + name, exact: true });
  assert.equal(await removeCollection("Theme").count(), 1, "Remove collection without a layer selection");
  assert.ok(await removeCollection("Library").isDisabled());
  assert.equal(await removeMode("Theme", "Night").count(), 1, "Remove mode without a layer selection");
  assert.equal(await setDefault("Theme", "Night").count(), 1, "Set as default without a layer selection");
  assert.equal(await setDefault("Theme", "Day").count(), 0, "no action on the current default");
  assert.equal(await duplicateMode("Theme", "Night").count(), 1, "Duplicate mode without a layer selection");
  assert.ok(await duplicateMode("Library", "Default").isDisabled());
  assert.equal(await addMode("Theme").count(), 1, "Add mode without a layer selection");
  assert.ok(await addMode("Library").isDisabled());
  assert.equal(await theme.count(), 1, "local collection name without a layer selection");
  assert.ok(await collection("Library").isDisabled());
  for (const kind of ["variableCollectionRename", "variableCollectionModeAdd", "variableCollectionModeDuplicate",
    "variableCollectionModeDefault", "variableCollectionRemove"]) {
    await assert.rejects(tab.evaluate(kind => {
      const { workspace } = window;
      return workspace.ask(workspace.worker, {
        op: "apply", visit: workspace.state.visit, revision: workspace.state.revision,
        requestId: crypto.randomUUID(),
        intent: { kind, collectionId: "920:1", modeId: "920:2", name: "Private" },
      });
    }, kind), /read-only/);
  }
  for (const draft of ["  ", " Theme ", "Cancelled"]) {
    await theme.fill(draft);
    await theme.press(draft === "Cancelled" ? "Escape" : "Enter");
    await settled();
    assert.equal(await theme.inputValue(), "Theme");
  }
  const nightField = modeName("Theme", "Night");
  assert.equal(await nightField.count(), 1, "local mode name without a layer selection");
  assert.ok(await modeName("Library", "Default").isDisabled());
  for (const draft of ["  ", " Night ", "Cancelled"]) {
    await nightField.fill(draft);
    await nightField.press(draft === "Cancelled" ? "Escape" : "Enter");
    await settled();
    assert.equal(await nightField.inputValue(), "Night");
  }
  await select("Child");
  async function childCollection() {
    const state = await tab.evaluate(() => {
      const { selection, variableModes, variableBindings, variableValues, dirty, undo, redo } = workspace.state;
      const accent = variableValues.find(variable => variable.name === "Accent");
      return { selection, mode: variableModes.find(mode => mode.collectionId === "910:1"),
        bound: Object.fromEntries(variableBindings.filter(binding => binding.boundVariableId)
          .map(binding => [binding.field, binding.boundVariableId])),
        aliases: accent.modes.map(mode => [mode.id, mode.alias.id]), dirty, undo, redo };
    });
    assert.deepEqual(state.selection, [(await layer("Child")).id]);
    assert.deepEqual(state.bound, { "fills/0/color": "910:5", width: "910:6", visible: "910:7" });
    return state;
  }
  async function checkCollection(name, revision, undo, redo, nightName = "Night", addedId) {
    const state = await childCollection();
    const modes = [{ id: "910:2", name: "Day" }, { id: "910:3", name: nightName }];
    if (addedId) modes.push({ id: addedId, name: "Mode 3" });
    assert.deepEqual(state.mode, { collectionId: "910:1", collectionName: name, modes,
      explicitModeId: null, effectiveModeId: "910:3" });
    assert.deepEqual(state.aliases, modes.map(({ id }) => [id, "910:4"]));
    if (addedId) {
      assert.equal(await (await field("Brand", "Mode 3")).inputValue(), "#FF0000");
      assert.equal(await (await field("CardWidth", "Mode 3")).inputValue(), "24");
      assert.ok(await (await field("Shown", "Mode 3")).isChecked());
    }
    assert.deepEqual([state.dirty, state.undo, state.redo], [!!undo, undo, redo]);
    const picture = await snapshot();
    assert.deepEqual([picture.revision, picture.child, picture.childWidth], [revision, "0,0,255", 32]);
    assert.equal(await collection(name).inputValue(), name);
    assert.equal(await modeName(name, nightName).inputValue(), nightName);
    const alias = tab.getByRole("combobox", { name: `Retarget alias: ${name} / Accent / ${nightName}` });
    assert.equal(await alias.locator("option:checked").textContent(), name + " / Brand");
    assert.equal(await tab.locator('.variable-browser option[value="910:5"]').textContent(), name + " / Accent");
  }
  const renamed = "Product colors", step = "Rename collection";
  await checkCollection("Theme", 0, null, null);
  await theme.click();
  await theme.fill("  Product colors  ");
  await theme.press("Enter");
  await settled();
  await checkCollection(renamed, 1, step, null);
  await tab.keyboard.press("Control+z");
  await settled();
  await checkCollection("Theme", 2, null, step);
  await tab.keyboard.press("Control+Shift+z");
  await settled();
  await checkCollection(renamed, 3, step, null);
  async function reopenFig(copy) {
    await tab.evaluate(async copy => {
      const { workspace } = window;
      const { data } = await workspace.ask(workspace.worker,
        { op: "save", visit: workspace.state.visit, revision: workspace.state.revision });
      await workspace.open(new File([data], "Collection " + copy + ".fig"));
    }, copy);
  }
  async function reopenCollection(copy, nightName, addedId) {
    await reopenFig(copy);
    await select("Parent");
    const picker = tab.getByRole("combobox", { name: "Variable mode: " + renamed });
    assert.equal(await picker.inputValue(), "910:3");
    assert.equal(await picker.locator("option:checked").textContent(), nightName);
    await select("Child");
    await checkCollection(renamed, 0, null, null, nightName, addedId);
  }
  await reopenCollection(1, "Night");
  await reopenCollection(2, "Night");
  if (values["write-collection-visual"]) {
    await collection(renamed).evaluate(input => input.scrollIntoView({ block: "center" }));
    await tab.screenshot({ path: values["write-collection-visual"] });
  }
  const modeStep = "Rename mode";
  const input = modeName(renamed, "Night");
  await input.click();
  await input.fill("  Midnight  ");
  await input.press("Enter");
  await settled();
  await checkCollection(renamed, 1, modeStep, null, "Midnight");
  await tab.keyboard.press("Control+z");
  await settled();
  await checkCollection(renamed, 2, null, modeStep);
  await tab.keyboard.press("Control+Shift+z");
  await settled();
  await checkCollection(renamed, 3, modeStep, null, "Midnight");
  await reopenCollection(3, "Midnight");
  await reopenCollection(4, "Midnight");
  if (values["write-mode-visual"]) {
    await tab.locator(".variable-bindings select").first().evaluate(input => input.scrollIntoView({ block: "center" }));
    await tab.screenshot({ path: values["write-mode-visual"] });
  }
  console.log("Mode rename kept explicit and inherited modes, bindings and aliases through history and two FIG reopens");
  const add = addMode(renamed);
  await add.focus();
  await add.press("Enter");
  await settled();
  assert.ok(await tab.evaluate(() => workspace.activeCanvas().matches(":focus")), "canvas receives history shortcuts");
  const third = modeName(renamed, "Mode 3");
  assert.equal(await third.count(), 1);
  const addedId = await third.getAttribute("data-mode-id");
  assert.ok(addedId && !["910:2", "910:3"].includes(addedId));
  await checkCollection(renamed, 1, "Add mode", null, "Midnight", addedId);
  await tab.keyboard.press("Control+z");
  await settled();
  await checkCollection(renamed, 2, null, "Add mode", "Midnight");
  assert.equal(await third.count(), 0);
  await tab.keyboard.press("Control+Shift+z");
  await settled();
  await checkCollection(renamed, 3, "Add mode", null, "Midnight", addedId);
  await reopenCollection(5, "Midnight", addedId);
  await reopenCollection(6, "Midnight", addedId);
  await select("Label");
  assert.equal(await tab.evaluate(() => workspace.state.variableModes
    .find(mode => mode.collectionId === "910:1").effectiveModeId), "910:2", "default stays Day");
  await select("Child");
  const explicit = tab.getByRole("combobox", { name: "Variable mode: " + renamed });
  await explicit.selectOption(addedId);
  await settled();
  const added = await snapshot();
  assert.deepEqual([added.child, added.childWidth, added.sibling], ["255,0,0", 24, "0,0,255"]);
  if (values["write-add-mode-visual"]) {
    await add.evaluate(button => button.scrollIntoView({ block: "center" }));
    await tab.screenshot({ path: values["write-add-mode-visual"] });
  }
  await type("CardWidth", "Mode 3", "44");
  assert.equal((await snapshot()).childWidth, 44);
  assert.equal(await (await field("CardWidth", "Day")).inputValue(), "24");
  console.log("Add mode copied Day, preserved Midnight through history and two FIG reopens, and edited independently");
  await explicit.selectOption("910:2");
  await settled();
  const switched = await snapshot();
  assert.deepEqual([switched.child, switched.childWidth], ["255,0,0", 24]);
  const dayField = modeName(renamed, "Day");
  await dayField.fill("Sunrise");
  await dayField.press("Tab");
  await settled();
  assert.equal(await explicit.inputValue(), "910:2");
  assert.equal(await explicit.locator("option:checked").textContent(), "Sunrise");
  assert.deepEqual(await snapshot(), { ...switched, revision: switched.revision + 1 });
  await explicit.selectOption(addedId);
  await settled();
  await collection(renamed).fill("  Updated  ");
  const canvas = await tab.locator("canvas").first().boundingBox();
  await tab.mouse.click(canvas.x + canvas.width / 4, canvas.y + canvas.height / 4);
  await settled();
  assert.deepEqual(await tab.evaluate(() => workspace.state.selection), []);
  assert.equal(await collection("Updated").count(), 1, "canvas click commits and clears selection");
  await collection("Updated").fill("Saved");
  await tab.evaluate(() => workspace.command("saveCopy"));
  await settled();
  assert.equal(await collection("Saved").count(), 1, "Save commits the focused collection");
  assert.equal(await tab.evaluate(() => workspace.state.dirty), false);
  await tab.evaluate(async () => {
    const { keys, getCopy } = await import("/copies.mjs");
    await workspace.open(await getCopy((await keys()).at(-1)));
  });
  assert.equal(await collection("Saved").count(), 1, "saved copy contains the focused rename");
  assert.equal(await modeName("Saved", "Sunrise").count(), 1, "saved copy contains the renamed default mode");
  await modeName("Saved", "Mode 3").fill("Afternoon");
  await addMode("Saved").click();
  await settled();
  assert.equal(await modeName("Saved", "Mode 4").count(), 1, "click adds a mode without a selected layer");
  assert.equal(await modeName("Saved", "Afternoon").count(), 1, "click commits the focused mode name first");
  await select("Child");
  assert.equal(await tab.getByRole("combobox", { name: "Variable mode: Saved" }).inputValue(), addedId);
  const saved = await snapshot();
  assert.deepEqual([saved.revision, saved.child, saved.childWidth], [2, "255,0,0", 44]);
  assert.equal(await (await field("CardWidth", "Mode 4")).inputValue(), "24");
  assert.equal(await (await field("Accent", "Afternoon")).inputValue(), "910:4");
  console.log("Collection rename kept modes, bindings and aliases through undo, redo and two FIG reopens");
  await modeName("Saved", "Afternoon").fill("Twilight");
  await duplicateMode("Saved", "Afternoon").click();
  await settled();
  assert.equal(await modeName("Saved", "Twilight copy").count(), 1, "commit the focused rename before duplicating");
  assert.equal(await (await field("CardWidth", "Twilight copy")).inputValue(), "44");
  assert.equal(await (await field("CardWidth", "Mode 4")).inputValue(), "24");

  await tab.evaluate(async () => workspace.open(new File([await (await fetch("/values.fig")).arrayBuffer()], "Duplicate.fig")));
  await select("Child");
  // Give Night a different alias target from Day before copying it.
  await (await field("Accent", "Night", "select")).selectOption("910:10");
  await settled();
  await reopenFig(7);
  await select("Child");
  await duplicateMode("Theme", "Night").press("Enter");
  await settled();
  assert.ok(await tab.evaluate(() => workspace.activeCanvas().matches(":focus")));
  const copied = modeName("Theme", "Night copy");
  assert.equal(await copied.count(), 1);
  const copyId = await copied.getAttribute("data-mode-id");
  assert.ok(copyId && !["910:2", "910:3"].includes(copyId));
  async function checkDuplicate(revision, undo, redo, duplicateId, edited = false) {
    const state = await childCollection();
    const modes = [{ id: "910:2", name: "Day" }, { id: "910:3", name: "Night" }];
    const aliases = [["910:2", "910:4"], ["910:3", "910:10"]];
    if (duplicateId) {
      modes.push({ id: duplicateId, name: "Night copy" });
      aliases.push([duplicateId, edited ? "910:4" : "910:10"]);
      assert.equal(await (await field("CardWidth", "Night copy")).inputValue(), edited ? "48" : "32");
      assert.equal(await (await field("Brand", "Night copy")).inputValue(), "#0000FF");
      assert.ok(await (await field("Shown", "Night copy")).isChecked());
    }
    assert.deepEqual(state.aliases, aliases);
    assert.deepEqual(state.mode, { collectionId: "910:1", collectionName: "Theme", modes,
      explicitModeId: edited ? duplicateId : null, effectiveModeId: edited ? duplicateId : "910:3" });
    assert.deepEqual([state.dirty, state.undo, state.redo], [!!undo, undo, redo]);
    assert.equal(await (await field("CardWidth", "Night")).inputValue(), "32");
    const picture = await snapshot();
    assert.deepEqual([picture.revision, picture.child, picture.childWidth, picture.sibling],
      [revision, edited ? "0,0,255" : "0,255,255", edited ? 48 : 32, "0,0,255"]);
  }
  await checkDuplicate(1, "Duplicate mode", null, copyId);
  await tab.keyboard.press("Control+z");
  await settled();
  await checkDuplicate(2, null, "Duplicate mode");
  assert.equal(await copied.count(), 0);
  await tab.keyboard.press("Control+Shift+z");
  await settled();
  await checkDuplicate(3, "Duplicate mode", null, copyId);
  await reopenFig(8);
  await select("Child");
  await checkDuplicate(0, null, null, copyId);
  const themePicker = tab.getByRole("combobox", { name: "Variable mode: Theme", exact: true });
  await themePicker.selectOption(copyId);
  await settled();
  assert.equal((await snapshot()).child, "0,255,255");
  if (values["write-duplicate-mode-visual"]) {
    await copied.evaluate(input => input.scrollIntoView({ block: "center" }));
    await tab.screenshot({ path: values["write-duplicate-mode-visual"] });
  }
  await type("CardWidth", "Night copy", "48");
  await (await field("Accent", "Night copy", "select")).selectOption("910:4");
  await settled();
  await reopenFig(9);
  await select("Parent");
  assert.equal(await themePicker.inputValue(), "910:3");
  await select("Label");
  assert.equal(await (await field("Title", "Night copy")).inputValue(), "Go");
  assert.equal(await tab.evaluate(() => workspace.state.variableModes
    .find(mode => mode.collectionId === "910:1").effectiveModeId), "910:2");
  await select("Child");
  await checkDuplicate(0, null, null, copyId, true);
  console.log("Duplicate mode preserved Night values, bindings and aliases through history, independent edits and FIG reopen");
  await tab.evaluate(async () => workspace.open(new File([await (await fetch("/defaults.fig")).arrayBuffer()], "Defaults.fig")));
  assert.ok(await setDefault("Library", "Alternate").isDisabled());
  async function checkDefault(first, revision, undo, redo) {
    const nightFirst = first === "Night";
    const other = nightFirst ? "Day" : "Night";
    const order = nightFirst ? ["910:3", "910:2"] : ["910:2", "910:3"];
    const current = tab.locator(".collection-mode").filter({ has: modeName("Theme", first) });
    assert.ok(await current.getByText("Default", { exact: true }).isVisible(), `${first} has the Default badge`);
    assert.equal(await modeName("Theme", first).getAttribute("aria-description"), "Default");
    assert.equal(await setDefault("Theme", first).count(), 0);
    assert.ok(await setDefault("Theme", other).isEnabled());
    await select("Parent");
    assert.equal(await themePicker.inputValue(), "910:2", "explicit Day stays on Parent");
    await select("Label");
    assert.equal(await themePicker.inputValue(), "", "Label follows the collection");
    const label = await tab.evaluate(async () => {
      const { selection, variableModes, revision, visit } = workspace.state;
      const mode = variableModes.find(mode => mode.collectionId === "910:1");
      const { text } = await workspace.ask(workspace.worker, { op: "selectText", id: selection[0], revision, visit });
      return [mode.effectiveModeId, text];
    });
    assert.deepEqual(label, [order[0], nightFirst ? "Go" : "Hi"]);
    await select("Child");
    const state = await childCollection();
    assert.deepEqual(state.mode.modes.map(mode => mode.id), order);
    assert.deepEqual([state.mode.explicitModeId, state.mode.effectiveModeId], [null, "910:2"]);
    assert.deepEqual(state.aliases, order.map(id => [id, "910:4"]));
    assert.deepEqual([state.dirty, state.undo, state.redo], [!!undo, undo, redo]);
    const picture = await snapshot();
    assert.deepEqual([picture.revision, picture.child, picture.childWidth], [revision, "255,0,0", 24]);
  }
  const defaultStep = "Set default mode";
  await checkDefault("Day", 0, null, null);
  await setDefault("Theme", "Night").press("Enter");
  await settled();
  assert.ok(await tab.evaluate(() => workspace.activeCanvas().matches(":focus")));
  await checkDefault("Night", 1, defaultStep, null);
  await tab.keyboard.press("Control+z");
  await settled();
  await checkDefault("Day", 2, null, defaultStep);
  await tab.keyboard.press("Control+Shift+z");
  await settled();
  await checkDefault("Night", 3, defaultStep, null);
  await reopenFig(10);
  await checkDefault("Night", 0, null, null);
  await reopenFig(11);
  await checkDefault("Night", 0, null, null);
  if (values["write-default-mode-visual"]) {
    await setDefault("Theme", "Day").evaluate(button => button.scrollIntoView({ block: "center" }));
    await tab.screenshot({ path: values["write-default-mode-visual"] });
  }
  await modeName("Theme", "Day").fill("Sunrise");
  await setDefault("Theme", "Day").click();
  await settled();
  assert.equal(await modeName("Theme", "Sunrise").count(), 1, "commit the rename before changing default");
  assert.ok(await setDefault("Theme", "Night").isEnabled());
  assert.equal((await snapshot()).revision, 2);
  // Start typing while the worker is still switching the order of the mode rows.
  async function draftDuringSwitch(mode, input, draft) {
    await tab.evaluate(() => {
      workspace.worker.draftReply = new Promise(resolve => { window.releaseDefault = resolve; });
    });
    await setDefault("Theme", mode).click();
    await input.fill(draft);
    await tab.evaluate(() => {
      window.releaseDefault();
      delete window.releaseDefault;
    });
    await settled();
    assert.equal(await input.and(tab.locator(":focus")).count(), 1, "reordering keeps the draft focused");
    assert.equal(await input.inputValue(), draft);
  }
  const sunrise = modeName("Theme", "Sunrise");
  await draftDuringSwitch("Night", sunrise, "Morning");
  await sunrise.press("Escape");
  assert.equal(await sunrise.inputValue(), "Sunrise");
  const widthDraft = await field("CardWidth", "Sunrise");
  await draftDuringSwitch("Sunrise", widthDraft, "36");
  await widthDraft.blur();
  await settled();
  assert.equal((await snapshot()).childWidth, 36);
  assert.equal((await snapshot()).revision, 5);
  console.log("Set as default changed Label and kept explicit and inherited Day through history and two FIG reopens");
  const coreRemoval = JSON.parse(await readFile(join(work, "remove-modes.json"), "utf8"));
  const openModes = () => tab.evaluate(async () =>
    workspace.open(new File([await (await fetch("/remove-modes.fig")).arrayBuffer()], "Remove modes.fig")));
  await openModes();
  assert.ok(await removeMode("Library", "Alternate").isDisabled());
  const refuseRemoval = (collectionId, modeId, reason) => assert.rejects(tab.evaluate(([collectionId, modeId]) => {
    const { visit, revision } = workspace.state;
    return workspace.ask(workspace.worker, { op: "apply", visit, revision, requestId: crypto.randomUUID(),
      intent: { kind: "variableCollectionModeRemove", collectionId, modeId } });
  }, [collectionId, modeId]), reason);
  await refuseRemoval("920:1", "920:7", /read-only/);
  await refuseRemoval("910:1", "unknown", /unknown-mode/);
  await refuseRemoval("930:1", "930:2", /last-mode-value/);
  await removeMode("Sparse", "Populated").click();
  await settled();
  assert.match(await tab.locator("output.error").textContent(), /holds a variable’s only value/);
  assert.equal(await removeMode("Sparse", "Populated").count(), 1);
  assert.deepEqual(await tab.evaluate(() => {
    const { revision, dirty, undo } = workspace.state;
    return [revision, dirty, undo];
  }), [0, false, null]);
  await removeMode("Sparse", "Empty").click();
  await settled();
  assert.equal(await removeMode("Sparse", "Empty").count(), 0);
  assert.ok(await removeMode("Sparse", "Populated").isDisabled());
  await tab.evaluate(() => workspace.command("saveCopy"));
  await settled();
  await tab.evaluate(async () => {
    const { keys, getCopy } = await import("/copies.mjs");
    await workspace.command("closeTab");
    await workspace.open(await getCopy((await keys()).at(-1)));
  });
  assert.ok(await removeMode("Sparse", "Populated").isDisabled());
  await tab.getByRole("combobox", { name: "Document variable", exact: true }).selectOption("930:4");
  await settled();
  assert.equal(await tab.locator('.variable-values input[data-variable-id="930:4"][data-mode-id="930:2"]').inputValue(), "17");
  console.log("Refusing removal of a variable’s only populated mode kept Save Copy reopenable");
  await tab.evaluate(() => workspace.command("closeTab"));
  await openModes();
  async function checkRemoval(expected, revision, undo, redo) {
    const { modes, defaultModeId } = await tab.evaluate(() => workspace.state.variableCollections
      .find(collection => collection.id === "910:1"));
    assert.deepEqual({ modes, defaultModeId }, { modes: expected.modes, defaultModeId: expected.defaultModeId });
    for (const mode of modes) {
      assert.equal(await modeName("Theme", mode.name).getAttribute("aria-description"),
        mode.id === defaultModeId ? "Default" : null);
      assert.equal(await removeMode("Theme", mode.name).isEnabled(), modes.length > 1);
    }
    for (const [name, mode] of Object.entries(expected.layers)) {
      await select(name);
      const actual = await tab.evaluate(() => workspace.state.variableModes.find(mode => mode.collectionId === "910:1"));
      assert.deepEqual([actual.explicitModeId, actual.effectiveModeId], mode, name);
      assert.equal(await themePicker.inputValue(), mode[0] ?? "");
      if (mode[0] && !modes.some(({ id }) => id === mode[0])) {
        const stale = themePicker.locator("option:checked");
        assert.equal(await stale.textContent(), "Unavailable mode");
        assert.ok(await stale.isDisabled());
      }
    }
    const label = await tab.evaluate(async () => {
      const { selection, revision, visit } = workspace.state;
      const { text } = await workspace.ask(workspace.worker, { op: "selectText", id: selection[0], revision, visit });
      return text;
    });
    assert.equal(label, expected.label);
    await select("Child");
    const state = await childCollection();
    assert.deepEqual(state.aliases, expected.aliases);
    assert.deepEqual(state.bound, expected.bindings);
    assert.deepEqual([state.dirty, state.undo, state.redo], [!!undo, undo, redo]);
    const picture = await snapshot();
    assert.deepEqual([picture.revision, picture.child, picture.childWidth],
      [revision, expected.childColor, expected.childWidth]);
  }
  const removalStep = "Remove mode";
  await checkRemoval(coreRemoval.initial, 0, null, null);
  await removeMode("Theme", "Night").press("Enter");
  await settled();
  assert.ok(await tab.evaluate(() => workspace.activeCanvas().matches(":focus")));
  assert.equal(await removeMode("Theme", "Night").count(), 0);
  await checkRemoval(coreRemoval.nonDefault, 1, removalStep, null);
  if (values["write-remove-mode-visual"]) {
    await removeMode("Theme", "Day").evaluate(button => button.scrollIntoView({ block: "center" }));
    await tab.screenshot({ path: values["write-remove-mode-visual"] });
  }
  await tab.keyboard.press("Control+z");
  await settled();
  await checkRemoval(coreRemoval.initial, 2, null, removalStep);
  await tab.keyboard.press("Control+Shift+z");
  await settled();
  await checkRemoval(coreRemoval.nonDefault, 3, removalStep, null);
  await openModes();
  await removeMode("Theme", "Day").click();
  await settled();
  await checkRemoval(coreRemoval.defaultOnly, 1, removalStep, null);
  await removeMode("Theme", "Night").click();
  await settled();
  await refuseRemoval("910:1", "910:20", /last-mode/);
  await checkRemoval(coreRemoval.removedDefault, 2, removalStep, null);
  for (const [key, expected, revision, undo, redo] of [
    ["Control+z", coreRemoval.defaultOnly, 3, removalStep, removalStep],
    ["Control+z", coreRemoval.initial, 4, null, removalStep],
    ["Control+Shift+z", coreRemoval.defaultOnly, 5, removalStep, removalStep],
    ["Control+Shift+z", coreRemoval.removedDefault, 6, removalStep, null],
  ]) {
    await tab.keyboard.press(key);
    await settled();
    await checkRemoval(expected, revision, undo, redo);
  }
  for (const copy of [12, 13]) {
    await reopenFig(copy);
    await checkRemoval(coreRemoval.removedDefault, 0, null, null);
  }
  async function draftDuringRemoval(input, draft, { blur = false, survives = true } = {}) {
    await tab.evaluate(() => {
      window.modeValueRequests.length = 0;
      workspace.worker.draftReply = new Promise(resolve => { window.releaseRemoval = resolve; });
    });
    await removeMode("Theme", "Night").click();
    await input.fill(draft);
    if (blur) await input.blur();
    await tab.evaluate(() => { window.releaseRemoval(); delete window.releaseRemoval; });
    await settled();
    assert.deepEqual(await tab.evaluate(() => window.modeValueRequests), [], "no mode draft sent during removal");
    assert.equal((await snapshot()).revision, 1);
    if (survives) {
      assert.equal(await input.and(tab.locator(":focus")).count(), 1, "surviving mode draft retains focus");
      assert.equal(await input.inputValue(), draft);
    } else {
      assert.equal(await input.count(), 0);
      assert.ok(await tab.evaluate(() => workspace.valueDraft == null));
    }
  }
  await openModes();
  const dayDraft = modeName("Theme", "Day");
  await draftDuringRemoval(dayDraft, "Sunrise");
  await dayDraft.press("Escape");
  assert.equal(await dayDraft.inputValue(), "Day");
  await openModes();
  await select("Child");
  const contrastDraft = await field("CardWidth", "Contrast");
  await draftDuringRemoval(contrastDraft, "48");
  await contrastDraft.blur();
  await settled();
  assert.equal((await snapshot()).childWidth, 48);
  assert.equal((await snapshot()).revision, 2);
  await openModes();
  await draftDuringRemoval(modeName("Theme", "Night"), "Gone", { survives: false });
  assert.ok(await tab.evaluate(() => workspace.activeCanvas().matches(":focus")));
  await openModes();
  await select("Child");
  await draftDuringRemoval(await field("CardWidth", "Night"), "52", { blur: true, survives: false });
  console.log("Remove mode matched Core for stale overrides, ancestor and default fallback, history and two FIG reopens; kept surviving drafts and dropped removed drafts");

  const coreCollections = JSON.parse(await readFile(join(work, "remove-collections.json"), "utf8"));
  const openCollections = () => tab.evaluate(async () => {
    const file = new File([await (await fetch("/remove-collections.fig")).arrayBuffer()], "Remove collections.fig");
    const active = await workspace.open(file);
    for (const [id, tab] of workspace.tabs) {
      if (id === active || !tab.worker) continue;
      workspace.closeTab(id);
      await workspace.resolveClose("discard");
    }
  });
  const binding = field => tab.locator(`.variable-bindings select[data-field="${field}"]`);
  const documentPicker = tab.getByRole("combobox", { name: "Document variable", exact: true });
  await openCollections();
  const removeTheme = removeCollection("Theme");
  await removeTheme.press("Enter");
  await settled();
  assert.deepEqual(await tab.evaluate(() => {
    const { selection, revision, undo } = workspace.state;
    return [selection, revision, undo, window.removeCollectionEffectInput];
  }), [[], 1, "Remove collection", true], "keyboard removal without selection requests shader inputs");
  assert.equal(await removeTheme.count(), 0);
  await assert.rejects(tab.evaluate(() => {
    const { visit, revision } = workspace.state;
    return workspace.ask(workspace.worker, { op: "apply", visit, revision, requestId: crypto.randomUUID(),
      intent: { kind: "variableCollectionRemove", collectionId: "910:1" } });
  }), /unknown-collection/);
  assert.equal(await tab.evaluate(() => workspace.state.revision), 1);

  async function checkCollectionRemoval(expected, revision, undo, redo) {
    const state = await tab.evaluate(() => {
      const { variableCollections, variableCatalog, revision, undo, redo } = workspace.state;
      return { collections: variableCollections.map(({ name }) => name).sort(),
        theme: variableCatalog.some(({ collectionName }) => collectionName === "Theme"), revision, undo, redo };
    });
    assert.deepEqual(state, { collections: expected.collections, theme: !expected.deleted, revision, undo, redo });
    for (const [name, mode] of Object.entries(expected.layers)) {
      await select(name);
      const actual = await tab.evaluate(() => workspace.state.variableModes.find(mode => mode.collectionId === "910:1"));
      assert.deepEqual([actual.explicitModeId, actual.effectiveModeId], mode, name);
      assert.equal(await themePicker.inputValue(), mode[0] ?? "");
      if (expected.deleted) {
        assert.deepEqual(actual.modes, [], name);
        if (mode[0] !== null) {
          const option = themePicker.locator("option:checked");
          assert.equal(await option.textContent(), "Unavailable mode");
          assert.equal(await option.isDisabled(), true);
        }
      }
    }
    const crossAlias = await field("Linked color", "Default", "select");
    assert.equal(await crossAlias.inputValue(), expected.target);
    assert.equal(await crossAlias.locator("option:checked").textContent(), expected.deleted ? "Unavailable variable" : "Theme / Brand");
    assert.equal(await crossAlias.locator("option:checked").isDisabled(), expected.deleted);
    await select("Child");
    const stored = await tab.evaluate(() => Object.fromEntries(workspace.state.variableBindings
      .filter(({ boundVariableId }) => boundVariableId !== null)
      .map(({ field, boundVariableId }) => [field, boundVariableId])));
    assert.deepEqual(stored, expected.bindings);
    const fill = binding("fills/0/color").locator("option:checked");
    assert.equal(await fill.textContent(), expected.deleted ? "Unavailable variable" : "Theme / Accent");
    assert.equal(await fill.isDisabled(), expected.deleted);
    const picture = await snapshot();
    assert.deepEqual([picture.child, picture.childWidth, picture.sibling],
      [expected.childColor, expected.childWidth, expected.siblingColor]);
  }
  await openCollections();
  await checkCollectionRemoval(coreCollections.initial, 0, null, null);
  await removeTheme.click();
  await settled();
  await checkCollectionRemoval(coreCollections.removed, 1, "Remove collection", null);
  if (values["write-remove-collection-visual"]) {
    await themePicker.evaluate(select => select.scrollIntoView({ block: "center" }));
    await tab.screenshot({ path: values["write-remove-collection-visual"] });
  }
  for (const [key, expected, revision, undo, redo] of [
    ["Control+z", coreCollections.initial, 2, null, "Remove collection"],
    ["Control+Shift+z", coreCollections.removed, 3, "Remove collection", null],
  ]) {
    await tab.keyboard.press(key);
    await settled();
    await checkCollectionRemoval(expected, revision, undo, redo);
  }
  for (const copy of [14, 15]) {
    await reopenFig(copy);
    await checkCollectionRemoval(coreCollections.removed, 0, null, null);
  }
  await assert.rejects(tab.evaluate(() => {
    const { visit, revision, selection: [id] } = workspace.state;
    return workspace.ask(workspace.worker, { op: "apply", visit, revision, requestId: crypto.randomUUID(),
      intent: { kind: "variableMode", id, collectionId: "910:1", modeId: "910:20" } });
  }), /unknown-collection/);
  await tab.evaluate(() => { delete window.clearModeEffectInput; });
  await themePicker.selectOption("");
  await settled();
  assert.equal(await themePicker.inputValue(), "", "clear a retained override");
  assert.equal(await tab.evaluate(() => window.clearModeEffectInput), true,
    "clearing a removed collection's override requests shader inputs");
  assert.equal(await tab.evaluate(() => workspace.state.variableModes
    .find(mode => mode.collectionId === "910:1").effectiveModeId), "910:20");
  await binding("fills/0/color").selectOption("");
  await settled();
  assert.equal(await binding("fills/0/color").inputValue(), "", "clear an unavailable binding");
  await select("Fixed");
  assert.equal(await themePicker.count(), 0, "unrelated layer does not offer a removed collection");

  async function collectionDraft(input, draft, { blur = false, survives = true, selectValue } = {}) {
    await tab.evaluate(() => {
      window.collectionDraftRequests.length = 0;
      workspace.worker.draftReply = new Promise(resolve => { window.releaseCollection = resolve; });
    });
    await removeTheme.click();
    if (selectValue) await input.selectOption(selectValue);
    else await input.fill(draft);
    if (blur) await input.blur();
    await tab.evaluate(() => window.releaseCollection());
    await settled();
    assert.deepEqual(await tab.evaluate(() => window.collectionDraftRequests), [], "no follow-up edit for removed draft");
    assert.equal((await snapshot()).revision, 1);
    if (survives) {
      assert.equal(await input.and(tab.locator(":focus")).count(), 1, "surviving draft retains focus");
      assert.equal(await input.inputValue(), draft);
    } else if (!selectValue) {
      assert.equal(await input.count(), 0);
      assert.ok(await tab.evaluate(blurred =>
        workspace.valueDraft == null && (blurred || workspace.activeCanvas().matches(":focus")), blur));
    } else assert.equal(await input.inputValue(), "");
  }
  await openCollections();
  const survivorName = collection("Survivor");
  await collectionDraft(survivorName, "Surviving");
  await survivorName.press("Escape");
  assert.equal(await survivorName.inputValue(), "Survivor");
  await openCollections();
  const survivorMode = modeName("Survivor", "Default");
  await collectionDraft(survivorMode, "Retained");
  await survivorMode.press("Enter");
  await settled();
  assert.equal(await modeName("Survivor", "Retained").count(), 1);
  await openCollections();
  await select("Child");
  const survivorValue = await field("Opacity", "Default", "input");
  await collectionDraft(survivorValue, "0.5");
  await survivorValue.blur();
  await settled();
  assert.equal(await survivorValue.inputValue(), "0.5");
  assert.equal((await snapshot()).revision, 2);
  await openCollections();
  await collectionDraft(collection("Theme"), "Gone", { survives: false });
  await openCollections();
  await select("Child");
  await collectionDraft(await field("CardWidth", "Night"), "52", { blur: true, survives: false });
  await openCollections();
  await collectionDraft(documentPicker, "", { selectValue: "910:4", survives: false });
  await tab.evaluate(async () => {
    await workspace.open();
    await workspace.apply({ kind: "variableCollectionAdd" });
  });
  await removeCollection("New collection").click();
  await settled();
  assert.equal(await tab.locator(".variable-collections").isVisible(), false, "removing the last collection hides the editor");
  assert.equal(await tab.evaluate(() => workspace.state.revision), 2);
  console.log("Remove collection matched Core through keyboard history and two FIG reopens; bindings, modes, aliases and drafts checked");

  const addCollection = tab.getByRole("button", { name: "Add collection", exact: true });
  assert.equal(await addCollection.count(), 1, "Add collection with no collections or selection");
  await assert.rejects(tab.evaluate(() => {
    const { visit, revision } = workspace.state;
    return workspace.ask(workspace.worker, { op: "apply", visit, revision, requestId: crypto.randomUUID(),
      intent: { kind: "variableCollectionAdd", name: "   " } });
  }), /invalid/);
  assert.equal(await tab.evaluate(() => workspace.state.revision), 2);

  const coreAdd = JSON.parse(await readFile(join(work, "add-collections.json"), "utf8"));
  async function checkAddedCollection(existing, revision, undo, redo, selection) {
    const { variableCollections, variableCatalog, ...state } = await tab.evaluate(() => {
      const { variableCollections, variableCatalog, revision, undo, redo, selection } = workspace.state;
      return { variableCollections, variableCatalog, revision, undo, redo, selection };
    });
    assert.deepEqual(state, { revision, undo, redo, selection });
    assert.equal(variableCollections.length, existing.length + 1);
    assert.deepEqual(variableCollections.filter(row => row.name !== coreAdd.name), existing);
    const added = variableCollections.find(row => row.name === coreAdd.name);
    assert.ok(added.id && added.defaultModeId && added.id !== added.defaultModeId);
    assert.equal(added.readOnly, false);
    assert.deepEqual(added.modes, [{ id: added.defaultModeId, name: coreAdd.mode }]);
    assert.deepEqual(variableCatalog.filter(row => row.collectionName === added.name), coreAdd.variables);
    assert.equal(await collection(added.name).inputValue(), coreAdd.name);
    assert.equal(await modeName(added.name, coreAdd.mode).getAttribute("aria-description"), "Default");
    return added;
  }
  await addCollection.press("Enter");
  await settled();
  await checkAddedCollection([], 3, "Add collection", null, []);
  assert.ok(await tab.evaluate(() => workspace.activeCanvas().matches(":focus")));

  const openAddFixture = name => tab.evaluate(async name => {
    const file = new File([await (await fetch("/" + name)).arrayBuffer()], name);
    const active = await workspace.open(file);
    for (const [id, tab] of workspace.tabs) {
      if (id === active || !tab.worker) continue;
      workspace.closeTab(id);
      await workspace.resolveClose("discard");
    }
  }, name);
  const collections = () => tab.evaluate(() => workspace.state.variableCollections);
  await openAddFixture("library-collections.fig");
  const libraries = await collections();
  assert.deepEqual(libraries.map(({ name, readOnly }) => [name, readOnly]), [["Library", true]]);
  await addCollection.click();
  await settled();
  await checkAddedCollection(libraries, 1, "Add collection", null, []);
  assert.ok(await collection("Library").isDisabled());
  await tab.evaluate(async () => {
    await workspace.ask(workspace.worker, { op: "widgetMode", mode: "read" });
    await workspace.apply({ kind: "select", ids: [] });
  });
  assert.equal(await tab.evaluate(() => workspace.state.access), "read");
  assert.ok(await addCollection.isDisabled(), "read-only view cannot add a collection");
  await assert.rejects(tab.evaluate(() => {
    const { visit, revision } = workspace.state;
    return workspace.ask(workspace.worker, { op: "apply", visit, revision, requestId: crypto.randomUUID(),
      intent: { kind: "variableCollectionAdd" } });
  }), /forbidden/);
  assert.equal(await tab.evaluate(() => workspace.state.revision), 1);

  await openAddFixture("values.fig");
  await select("Label");
  await tab.evaluate(() => workspace.activeCanvas().focus());
  await tab.keyboard.press("Enter");
  await tab.waitForFunction(() => !!workspace.textSelection && !workspace.busy);
  assert.ok(await addCollection.isDisabled(), "active text editing cannot add a collection");
  await tab.keyboard.press("Escape");
  await settled();
  assert.ok(await addCollection.isEnabled());
  await select("Child");
  const beforeAdd = await childCollection();
  const beforeCollections = await collections();
  await addCollection.click();
  await settled();
  const created = await checkAddedCollection(beforeCollections, 1, "Add collection", null, beforeAdd.selection);
  const newModePicker = tab.getByRole("combobox", { name: "Variable mode: New collection", exact: true });
  assert.equal(await newModePicker.locator("option:checked").textContent(), "Inherit");
  assert.equal(await tab.evaluate(id =>
    workspace.state.variableModes.find(mode => mode.collectionId === id).effectiveModeId, created.id), created.defaultModeId);
  assert.deepEqual(await childCollection(), { ...beforeAdd, dirty: true, undo: "Add collection" });
  if (values["write-add-collection-visual"]) {
    await modeName(coreAdd.name, coreAdd.mode).evaluate(input => input.scrollIntoView({ block: "end" }));
    await tab.screenshot({ path: values["write-add-collection-visual"] });
  }
  await tab.keyboard.press("Control+z");
  await settled();
  assert.deepEqual(await collections(), beforeCollections);
  assert.deepEqual(await childCollection(), { ...beforeAdd, redo: "Add collection" });
  assert.equal(await tab.evaluate(() => workspace.state.revision), 2);
  await tab.keyboard.press("Control+Shift+z");
  await settled();
  assert.deepEqual(await checkAddedCollection(beforeCollections, 3, "Add collection", null, beforeAdd.selection), created);
  for (const copy of [16, 17]) {
    await reopenFig(copy);
    await select("Child");
    assert.deepEqual(await checkAddedCollection(beforeCollections, 0, null, null, beforeAdd.selection), created);
    assert.deepEqual(await childCollection(), beforeAdd);
  }
  for (const [input, draft, key, request, label] of [
    [async () => collection("Theme"), "Colors", "Enter", "variableCollectionRename", () => collection("Colors")],
    [async () => modeName("Theme", "Day"), "Morning", "Enter", "variableCollectionModeRename", () => modeName("Theme", "Morning")],
    [() => field("CardWidth", "Night", "input"), "46", null, "variableValue", () => field("CardWidth", "Night", "input")],
  ]) {
    await openAddFixture("values.fig");
    await select("Child");
    const draftField = await input();
    await tab.evaluate(() => {
      window.collectionDraftRequests.length = 0;
      workspace.worker.draftReply = new Promise(resolve => { window.releaseAdd = resolve; });
    });
    await addCollection.click();
    await draftField.fill(draft);
    await tab.evaluate(() => window.releaseAdd());
    await settled();
    assert.equal(await draftField.and(tab.locator(":focus")).count(), 1, "adding keeps a surviving draft focused");
    assert.equal(await draftField.inputValue(), draft);
    assert.deepEqual(await tab.evaluate(() => window.collectionDraftRequests), []);
    if (key) await draftField.press(key);
    else await draftField.blur();
    await settled();
    assert.equal(await (await label()).inputValue(), draft);
    assert.deepEqual(await tab.evaluate(() => window.collectionDraftRequests), [request]);
    assert.equal(await tab.evaluate(() => workspace.state.revision), 2);
  }
  console.log("Add collection matched Core through keyboard history and two FIG reopens; empty, library, read-only, text and surviving drafts checked");

  const coreTokens = JSON.parse(await readFile(join(work, "add-variables.json"), "utf8"));
  const tokenCollection = coreTokens.collection;
  const addVariable = name => tab.getByRole("button", { name: "Add variable: " + name, exact: true });
  const variableType = name => tab.getByRole("combobox", { name: "Variable type: " + name, exact: true });
  const tokenCatalog = () => tab.evaluate(name => workspace.state.variableCatalog
    .filter(row => row.collectionName === name), tokenCollection);
  const tokenState = () => tab.evaluate(() => {
    const { selection, revision, undo, redo, browsedVariable } = workspace.state;
    return { selection, revision, undo, redo, browsedVariable };
  });
  const checkToken = async (expected, id, collection = tokenCollection) => {
    const { browsedVariable } = await tokenState();
    const { name, type, collectionName, readOnly, modes } = browsedVariable;
    assert.deepEqual({ name, type, valuesByMode: Object.fromEntries(modes.map(mode => [mode.id, mode.value])) },
      expected, "created variable matches pinned Core type, name and every mode default");
    assert.equal(collectionName, collection);
    assert.equal(readOnly, false);
    assert.equal(await documentPicker.inputValue(), browsedVariable.id);
    if (id) assert.equal(browsedVariable.id, id);
    return browsedVariable.id;
  };
  const refuseToken = (collectionId, reason) => assert.rejects(tab.evaluate(collectionId => {
    const { visit, revision } = workspace.state;
    return workspace.ask(workspace.worker, { op: "apply", visit, revision, requestId: crypto.randomUUID(),
      intent: { kind: "variableAdd", collectionId, type: "COLOR" } });
  }, collectionId), reason);

  await openAddFixture("add-variables.fig");
  const createToken = addVariable(tokenCollection);
  const tokenType = variableType(tokenCollection);
  assert.equal(await createToken.count(), 1, "Add variable in an empty local collection");
  assert.deepEqual(await tokenCatalog(), []);
  assert.deepEqual(await tokenType.locator("option").evaluateAll(options =>
    options.map(option => [option.value, option.textContent])), coreTokens.types);
  assert.equal(await tokenType.inputValue(), "COLOR");
  const libraryId = (await collections()).find(row => row.name === "Library").id;
  assert.ok(await addVariable("Library").isDisabled());
  assert.ok(await variableType("Library").isDisabled());
  await refuseToken(libraryId, /read-only/);
  await tab.evaluate(async () => {
    await workspace.ask(workspace.worker, { op: "widgetMode", mode: "read" });
    await workspace.apply({ kind: "select", ids: [] });
  });
  assert.ok(await createToken.isDisabled(), "read-only view cannot add a variable");
  assert.ok(await tokenType.isDisabled());
  await refuseToken((await collections()).find(row => row.name === tokenCollection).id, /forbidden/);
  assert.equal((await tokenState()).revision, 0);
  assert.deepEqual(await tokenCatalog(), []);

  await openAddFixture("add-variables.fig");
  await select("Label");
  await tab.evaluate(() => workspace.activeCanvas().focus());
  await tab.keyboard.press("Enter");
  await tab.waitForFunction(() => !!workspace.textSelection && !workspace.busy);
  assert.ok(await createToken.isDisabled(), "active text editing cannot add a variable");
  assert.ok(await tokenType.isDisabled());
  await tab.keyboard.press("Escape");
  await settled();
  await select("Child");
  const tokenSelection = (await tokenState()).selection;
  const filter = tab.locator('.variable-browser input[type="search"]');
  await filter.fill("no matching variable");
  const tokenIds = [];
  for (const [i, expected] of coreTokens.tokens.entries()) {
    if (i) await tokenType.selectOption(expected.type);
    if (i === 0) await createToken.press("Enter");
    else await createToken.click();
    await settled();
    tokenIds.push(await checkToken(expected));
    const { selection, revision, undo, redo } = await tokenState();
    assert.deepEqual({ selection, revision, undo, redo },
      { selection: tokenSelection, revision: i + 1, undo: "Add variable", redo: null });
    assert.equal(await filter.inputValue(), "");
  }
  assert.equal(new Set(tokenIds).size, coreTokens.tokens.length);
  assert.deepEqual((await tokenCatalog()).map(row => row.id), tokenIds);
  const timingInput = tab.locator(`.variable-values .variable-timing[data-variable-id="${tokenIds.at(-1)}"]`).first();
  assert.ok(await timingInput.isEditable());
  assert.equal(await timingInput.inputValue(), "0");
  assert.ok(await tab.evaluate(() => workspace.activeCanvas().matches(":focus")));
  if (values["write-add-variable-visual"]) {
    await timingInput.evaluate(input => input.scrollIntoView({ block: "end" }));
    await tab.screenshot({ path: values["write-add-variable-visual"] });
  }
  await tab.keyboard.press("Control+z");
  await settled();
  assert.deepEqual((await tokenCatalog()).map(row => row.id), tokenIds.slice(0, -1));
  assert.equal((await tokenState()).redo, "Add variable");
  assert.equal((await tokenState()).browsedVariable, null);
  await tab.keyboard.press("Control+Shift+z");
  await settled();
  assert.deepEqual((await tokenCatalog()).map(row => row.id), tokenIds);
  assert.equal((await tokenState()).revision, 8);
  assert.deepEqual((await tokenState()).selection, tokenSelection);
  for (const copy of [18, 19]) {
    await reopenFig(copy);
    assert.deepEqual((await tokenCatalog()).map(row => row.id), tokenIds);
    for (const [i, expected] of coreTokens.tokens.entries()) {
      await documentPicker.selectOption(tokenIds[i]);
      await settled();
      await checkToken(expected, tokenIds[i]);
    }
  }
  await timingInput.fill("150");
  await timingInput.press("Enter");
  await settled();
  assert.equal((await tokenState()).browsedVariable.modes[0].value, 0.15);
  await openAddFixture("add-variables.fig");
  await tab.evaluate(() => {
    workspace.worker.draftReply = new Promise(resolve => { window.releaseTokenDraft = resolve; });
  });
  const tokenRename = modeName(tokenCollection, "Light");
  await tokenRename.fill("Daylight");
  await tokenRename.press("Enter");
  await createToken.click();
  await tab.evaluate(() => window.releaseTokenDraft());
  await settled();
  await checkToken(coreTokens.tokens[0]);
  assert.equal(await modeName(tokenCollection, "Daylight").inputValue(), "Daylight");
  assert.equal((await tokenState()).revision, 2, "queued add follows the draft as a separate edit");
  console.log("Add variable matched pinned Core for all six types through keyboard history and two FIG reopens; guards and queued draft checked");

  await openAddFixture("rename-variables.fig");
  const coreRename = JSON.parse(await readFile(join(work, "rename-variables.json"), "utf8"));
  const renameField = tab.getByRole("textbox", { name: "Variable name", exact: true });
  const browseForRename = async id => {
    await documentPicker.selectOption(id);
    await settled();
  };
  const renameRequests = () => tab.evaluate(() => window.variableRenameRequests);
  const variableBindings = () => tab.evaluate(() => workspace.state.variableBindings);
  const beforeUnloadPrevented = () => tab.evaluate(() => {
    const event = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  });
  const holdVariableRefresh = () => tab.evaluate(() => {
    const ask = workspace.ask.bind(workspace);
    workspace.ask = async (worker, message) => {
      if (message.op === "automationSnapshot") {
        workspace.ask = ask;
        await new Promise(resolve => { window.releaseVariableRefresh = resolve; });
      }
      return ask(worker, message);
    };
    workspace.refreshAutomationTab(workspace.active, workspace.tabs.get(workspace.active));
  });
  const releaseVariableRefresh = () => tab.evaluate(() => {
    const release = window.releaseVariableRefresh;
    delete window.releaseVariableRefresh;
    release();
  });
  const cssAction = (action, mode) => tab.getByRole("button", { name: action + " CSS expression: " + mode, exact: true });
  const expression = mode => tab.getByRole("textbox", { name: mode + ": CSS expression", exact: true });
  const cssPreview = input => tab.locator(".variable-css-expression").filter({ has: input }).getByRole("status");
  const dayCss = expression("Day"), nightCss = expression("Night");
  const useVariable = mode => tab.getByRole("button", { name: "Use a variable: " + mode, exact: true });
  const cssReference = JSON.parse(await readFile(join(work, "variable-css.json"), "utf8"));
  await select("Child");
  await browseForRename(coreRename.id);
  assert.equal(await cssAction("Add", "Day").count(), 1, "opened FLOAT offers per-mode CSS");
  const cssBefore = await snapshot(), expressionBindings = await variableBindings();
  await cssAction("Add", "Day").click();
  assert.ok(await dayCss.evaluate(input => input.matches(":focus")));
  assert.equal(await dayCss.getAttribute("dir"), "ltr");
  assert.equal(await useVariable("Day").count(), 1, "open CSS field offers a reference picker");
  const referenceSearch = tab.getByRole("combobox", { name: "Search variables", exact: true });
  const references = tab.getByRole("listbox", { name: "Use a variable", exact: true });
  const range = input => input.evaluate(field => [field.matches(":focus"), field.selectionStart, field.selectionEnd]);
  async function holdPickerKey(key) {
    await tab.keyboard.down(key);
    await tab.keyboard.down(key);
    await tab.keyboard.up(key);
  }
  const completions = tab.getByRole("listbox", { name: "Day: CSS expression", exact: true });
  async function checkChoices(expected) {
    assert.equal(await completions.getByRole("option").count(), expected.length);
    for (const name of expected) assert.equal(await completions.getByRole("option", { name, exact: true }).count(), 1, name);
    const active = completions.getByRole("option", { selected: true });
    assert.equal(await dayCss.getAttribute("aria-activedescendant"), await active.getAttribute("id"));
  }
  await dayCss.pressSequentially("cla");
  assert.equal(await completions.getByRole("option", { name: /^clamp /, selected: true }).count(), 1, "complete clamp");
  await holdPickerKey("Enter");
  assert.equal(await dayCss.inputValue(), "clamp(");
  assert.deepEqual(await range(dayCss), [true, 6, 6]);
  await dayCss.press("Control+Space");
  await checkChoices(cssReference.operands);
  await holdPickerKey("Escape");
  assert.deepEqual(await range(dayCss), [true, 6, 6]);
  assert.equal(await completions.count(), 0);
  await dayCss.pressSequentially("1rem, var(");
  await checkChoices(cssReference.properties);
  await dayCss.press("ArrowDown");
  await holdVariableRefresh();
  await tab.waitForFunction(() => !!window.releaseVariableRefresh);
  await releaseVariableRefresh();
  await settled();
  assert.equal(await completions.getByRole("option", { selected: true, name: /^--computed-width / }).count(), 1);
  if (values["write-css-completion-visual"]) {
    await dayCss.evaluate(input => input.scrollIntoView({ block: "center" }));
    await tab.screenshot({ path: values["write-css-completion-visual"] });
  }
  await dayCss.press("Tab");
  assert.equal(await dayCss.inputValue(), "clamp(1rem, var(--computed-width)");
  await dayCss.pressSequentially(", 2rem)");
  assert.equal(await completions.count(), 0);
  assert.equal(await cssPreview(dayCss).textContent(), "16px");
  assert.deepEqual(await snapshot(), cssBefore);
  const pills = tab.locator(".variable-css-expression").filter({ has: dayCss }).locator("[data-reference]");
  assert.deepEqual(await pills.allTextContents(), ["--computed-width"], "completion renders a property pill");
  const { pillDraft, pills: expectedPills } = cssReference;
  await dayCss.fill(pillDraft);
  assert.equal(await pills.count(), 2);
  for (const [index, { source, tooltip }] of expectedPills.entries()) {
    const pill = pills.nth(index);
    assert.equal(await pill.textContent(), source);
    assert.equal(await pill.getAttribute("title"), tooltip);
    assert.equal(await pill.evaluate(node => node.isContentEditable), false);
  }
  const { from, to } = expectedPills[0];
  await dayCss.evaluate(input => input.scrollIntoView({ block: "center" }));
  const box = await pills.first().boundingBox();
  assert.ok(box, "the first resolved reference is visible");
  await tab.mouse.click(box.x + 0.75 * box.width, box.y + box.height / 2);
  assert.equal(await dayCss.getAttribute("title"), expectedPills[0].tooltip);
  assert.deepEqual(await range(dayCss), [true, to, to]);
  await dayCss.press("ArrowLeft");
  assert.deepEqual(await range(dayCss), [true, from, from]);
  assert.ok(await dayCss.evaluate(input => input.dispatchEvent(new KeyboardEvent("keydown", {
    key: "ArrowRight", altKey: true, bubbles: true, cancelable: true
  }))), "the editor leaves modified browser shortcuts available");
  assert.deepEqual(await range(dayCss), [true, from, from]);
  await dayCss.press(process.platform === "darwin" ? "Alt+ArrowRight" : "Control+ArrowRight");
  assert.deepEqual(await range(dayCss), [true, to, to], "word movement crosses a resolved name");
  await dayCss.press("ArrowLeft");
  await dayCss.press("ArrowRight");
  assert.deepEqual(await range(dayCss), [true, to, to]);
  await dayCss.press("Shift+ArrowLeft");
  assert.deepEqual(await range(dayCss), [true, from, to]);
  assert.equal(await dayCss.evaluate(input => input.value.slice(input.selectionStart, input.selectionEnd)),
    expectedPills[0].source);
  await dayCss.press("Shift+ArrowRight");
  assert.deepEqual(await range(dayCss), [true, to, to]);
  await dayCss.press("Shift+ArrowLeft");
  await dayCss.press("ArrowRight");
  await dayCss.press("Backspace");
  assert.equal(await dayCss.inputValue(), "calc(var() + var(--computed-width))");
  assert.deepEqual(await range(dayCss), [true, from, from]);
  assert.deepEqual(await pills.allTextContents(), ["--computed-width"]);
  await dayCss.fill(pillDraft);
  assert.equal(await pills.count(), 2);
  const operator = pillDraft.indexOf("+");
  await dayCss.evaluate((input, at) => input.setSelectionRange(at, at + 1), operator);
  await dayCss.press("-");
  assert.equal(await dayCss.inputValue(), pillDraft.replace("+", "-"));
  assert.equal(await pills.count(), 2);
  await dayCss.evaluate((input, start) => input.setSelectionRange(start, start), from);
  await dayCss.press("Shift+ArrowRight");
  assert.deepEqual(await range(dayCss), [true, from, to]);
  await dayCss.press("ArrowLeft");
  await dayCss.press("Delete");
  assert.equal(await dayCss.inputValue(), "calc(var() - var(--computed-width))");
  await dayCss.fill("var(--computed-width) + 2px");
  await dayCss.evaluate(input => {
    input.parentElement.style.width = "92px";
    input.setSelectionRange(4, 4);
  });
  assert.ok(await pills.first().evaluate(pill => pill.getClientRects().length > 1));
  await dayCss.press("ArrowDown");
  const afterName = 4 + expectedPills[1].source.length;
  assert.deepEqual(await range(dayCss), [true, afterName, afterName], "Down crosses a wrapped pill");
  await dayCss.evaluate(input => input.parentElement.style.removeProperty("width"));
  await dayCss.fill("calc(var(--radius) +\n  var(--computed-width))");
  assert.deepEqual(await pills.allTextContents(), expectedPills.map(pill => pill.source));
  if (values["write-css-pill-visual"])
    await tab.screenshot({ path: values["write-css-pill-visual"] });
  await dayCss.fill("var(--missing) + --radius + var(--radius, 1px) + var(--radius");
  assert.equal(await pills.count(), 0);
  assert.deepEqual(await snapshot(), cssBefore);
  await dayCss.fill("calc() + 1rem");
  await dayCss.evaluate(input => input.setSelectionRange(5, 5));
  await dayCss.pressSequentially("--rad");
  await completions.getByRole("option", { name: /^--radius / }).click();
  assert.equal(await dayCss.inputValue(), "calc(var(--radius)) + 1rem");
  assert.deepEqual(await range(dayCss), [true, 18, 18]);
  await dayCss.fill("var() + 1rem");
  await dayCss.evaluate(input => input.setSelectionRange(4, 4));
  await dayCss.pressSequentially("--comp");
  await dayCss.press("Enter");
  assert.equal(await dayCss.inputValue(), "var(--computed-width) + 1rem");
  assert.deepEqual(await range(dayCss), [true, 21, 21]);
  await dayCss.fill("var(--radius) + 1rem");
  await dayCss.evaluate(input => input.setSelectionRange(9, 9));
  await dayCss.press("Control+Space");
  await dayCss.press("Enter");
  assert.equal(await dayCss.inputValue(), "var(--radius) + 1rem");
  assert.deepEqual(await range(dayCss), [true, 13, 13]);
  await dayCss.fill("clamp(1rem, 4vw, 2rem)");
  await dayCss.evaluate(input => input.setSelectionRange(3, 3));
  await dayCss.press("Control+Space");
  await dayCss.press("Enter");
  assert.equal(await dayCss.inputValue(), "clamp(1rem, 4vw, 2rem)");
  assert.deepEqual(await range(dayCss), [true, 6, 6]);
  for (const sign of ["+", "-"]) {
    await dayCss.fill("1e2px");
    await dayCss.evaluate(input => input.setSelectionRange(2, 2));
    await dayCss.pressSequentially(sign);
    assert.equal(await dayCss.inputValue(), `1e${sign}2px`);
    assert.equal(await completions.count(), 0, "exponent signs stay inside the number");
    for (const draft of ["calc(32px )", "calc(32px)"]) {
      await dayCss.fill(draft);
      await dayCss.evaluate(input => input.setSelectionRange(input.value.length - 1, input.value.length - 1));
      await dayCss.pressSequentially(sign);
      assert.equal(await completions.count(), 1, `operand after ${draft.slice(0, -1)}${sign}`);
      await completions.getByRole("option", { name: /^--computed-width / }).click();
      assert.equal(await dayCss.inputValue(), `calc(32px ${sign} var(--computed-width))`);
      assert.equal(await cssPreview(dayCss).textContent(), sign === "+" ? "48px" : "16px");
    }
    const prefix = `calc(32px ${sign} `;
    await dayCss.fill(prefix + "--radius)");
    await dayCss.evaluate((input, caret) => input.setSelectionRange(caret, caret), prefix.length);
    await dayCss.press("Control+Space");
    await completions.getByRole("option", { name: /^--computed-width / }).click();
    assert.equal(await dayCss.inputValue(), prefix + "var(--computed-width))");
    assert.equal(await cssPreview(dayCss).textContent(), sign === "+" ? "48px" : "16px");
  }
  for (const key of ["Shift+ArrowUp", "Shift+ArrowDown"]) {
    await dayCss.fill("calc(\nmi\n)");
    await dayCss.evaluate(input => input.setSelectionRange(8, 8));
    await dayCss.press("Control+Space");
    assert.equal(await completions.count(), 1);
    await dayCss.press(key);
    assert.equal(await completions.count(), 0);
    assert.ok(await dayCss.evaluate(input => input.selectionStart < input.selectionEnd), key);
  }
  await dayCss.fill("");
  await dayCss.pressSequentially("mi");
  await dayCss.press("ArrowLeft");
  await dayCss.press("ArrowRight");
  assert.equal(await completions.count(), 0, "moving the caret retires the completion range");
  await dayCss.press("Escape");
  assert.deepEqual(await snapshot(), cssBefore);
  await cssAction("Add", "Day").click();
  console.log("CSS operand and var() choices matched the pinned dialect, with keyboard and pointer insertion");
  await dayCss.fill("calc(2 * )");
  await dayCss.press("ArrowLeft");
  await useVariable("Day").click();
  assert.equal(await useVariable("Day").getAttribute("aria-expanded"), "true");
  assert.ok(await referenceSearch.evaluate(input => input.matches(":focus")));
  assert.equal(await beforeUnloadPrevented(), true);
  assert.equal(await references.getByRole("option").count(), cssReference.candidates.length);
  for (const candidate of cssReference.candidates) {
    const group = references.getByRole("group", { name: candidate.collection, exact: true });
    const option = group.getByRole("option", { name: candidate.name + " " + candidate.text, exact: true });
    assert.equal(await option.getAttribute("title", { timeout: 2000 }), "--" + candidate.cssName);
  }
  await referenceSearch.fill("Library");
  assert.equal(await references.getByRole("option").count(), 2);
  await referenceSearch.fill("zzzzzz");
  assert.equal(await references.getByRole("option").count(), 0);
  assert.ok(await tab.getByText("No variables of this type", { exact: true }).isVisible());
  await holdPickerKey("Escape");
  assert.deepEqual(await range(dayCss), [true, 9, 9]);
  assert.equal(await dayCss.inputValue(), "calc(2 * )");
  await useVariable("Day").click();
  assert.equal(await referenceSearch.inputValue(), "");
  await holdVariableRefresh();
  await tab.waitForFunction(() => !!window.releaseVariableRefresh);
  await releaseVariableRefresh();
  await settled();
  assert.equal(await beforeUnloadPrevented(), true);
  await references.getByRole("option", { name: /^Computed width / }).click();
  assert.equal(await dayCss.inputValue(), "calc(2 * var(--computed-width))");
  assert.deepEqual(await range(dayCss), [true, 30, 30]);
  assert.equal(await references.count(), 0);
  assert.equal(await cssPreview(dayCss).textContent(), "32px");
  assert.deepEqual(await snapshot(), cssBefore);
  for (const invalid of ["calc(2px +", "var(--missing)", "var(--missing, 10px)", "var(--card-width)", "-var(--radius)", "red", "2px; color: red"]) {
    await dayCss.fill(invalid);
    if (await completions.count()) await dayCss.press("Escape");
    await dayCss.press("Enter");
    assert.ok(await dayCss.evaluate(input => input.matches(":focus") && input.ariaInvalid === "true"));
    if (invalid.includes("--missing"))
      assert.equal(await dayCss.evaluate(input => input.closest(".variable-css-editor").querySelector('[role="alert"]').textContent), "No token is named --missing");
  }
  await dayCss.press("Escape");
  assert.equal(await dayCss.count(), 0);
  assert.deepEqual(await snapshot(), cssBefore);
  await cssAction("Add", "Day").click();
  await dayCss.pressSequentially("  cla");
  await dayCss.press("Enter");
  await dayCss.pressSequentially("16px, 4vw, 64px)  ");
  assert.equal(await dayCss.inputValue(), "  " + cssReference.responsive + "  ");
  await holdVariableRefresh();
  await tab.waitForFunction(() => !!window.releaseVariableRefresh);
  await dayCss.press("Enter");
  await tab.evaluate(() => {
    const ask = workspace.ask.bind(workspace);
    workspace.ask = async (worker, message) => {
      if (message.intent?.kind === "variableValue") {
        workspace.ask = ask;
        await new Promise(resolve => { window.releaseCssEdit = resolve; });
      }
      return ask(worker, message);
    };
  });
  await releaseVariableRefresh();
  await tab.waitForFunction(() => !!window.releaseCssEdit);
  assert.equal((await tokenState()).revision, 0);
  assert.equal(await beforeUnloadPrevented(), true, "reload warns while the queued CSS edit is in flight");
  await tab.evaluate(() => window.releaseCssEdit());
  await settled();
  assert.equal(await dayCss.inputValue(), cssReference.responsive);
  await cssAction("Add", "Night").click();
  await nightCss.fill("50vw");
  assert.equal(await cssPreview(nightCss).textContent(), "≈ 550px");
  await holdVariableRefresh();
  await tab.waitForFunction(() => !!window.releaseVariableRefresh);
  await releaseVariableRefresh();
  await settled();
  assert.ok(await nightCss.evaluate(input => input.matches(":focus") && input.value === "50vw"),
    "background refresh keeps the focused CSS draft");
  await holdVariableRefresh();
  await tab.waitForFunction(() => !!window.releaseVariableRefresh);
  await nightCss.press("Tab");
  assert.ok(await tab.evaluate(() => workspace.pendingInput()), "CSS commit waits for the background refresh");
  await releaseVariableRefresh();
  await settled();
  assert.equal(await nightCss.inputValue(), "50vw");
  assert.deepEqual(await snapshot(), { ...cssBefore, revision: 2 });
  await nightCss.fill("10vw");
  await nightCss.press("Escape");
  assert.equal(await nightCss.inputValue(), "50vw");
  // Selecting a reference over a valid literal must defer even the blur commit.
  await nightCss.fill("calc(8px + 3rem)");
  await nightCss.evaluate(input => input.setSelectionRange(5, 8));
  await nightCss.press("Alt+ArrowDown");
  if (values["write-css-picker-visual"]) {
    await nightCss.evaluate(input => input.scrollIntoView({ block: "center" }));
    await tab.screenshot({ path: values["write-css-picker-visual"] });
  }
  await referenceSearch.fill("Theme");
  await referenceSearch.press("ArrowDown");
  assert.ok(await references.getByRole("option", { name: /^Computed width /, selected: true }).count());
  await referenceSearch.press("ArrowUp");
  await holdPickerKey("Enter");
  assert.deepEqual(await range(nightCss), [true, 18, 18]);
  assert.equal(await nightCss.inputValue(), cssReference.arithmetic);
  assert.equal(await cssPreview(nightCss).count(), 0, "unitless zero plus a length has no browser preview");
  assert.deepEqual(await snapshot(), { ...cssBefore, revision: 2 });
  await nightCss.press("Enter");
  await settled();
  const checkExpression = async revision => {
    assert.equal(await dayCss.inputValue(), cssReference.responsive);
    assert.equal(await nightCss.count(), 0);
    assert.equal(await formula("CardWidth", "Night").inputValue(), cssReference.formulaText);
    assert.deepEqual(await variableBindings(), expressionBindings);
    assert.deepEqual(await snapshot(), { ...cssBefore, revision, childWidth: cssReference.width, wide: cssBefore.child });
  };
  await checkExpression(3);
  assert.equal((await tokenState()).undo, "Update variable value");
  await history("undo");
  assert.equal(await nightCss.inputValue(), "50vw");
  assert.deepEqual(await snapshot(), { ...cssBefore, revision: 4 });
  await history("redo");
  await checkExpression(5);
  for (let copy = 1; copy <= 2; copy++) {
    await reopenFig("CSS expressions " + copy);
    await select("Child");
    await browseForRename(coreRename.id);
    await checkExpression(0);
  }
  if (values["write-variable-expression-visual"]) {
    await dayCss.evaluate(input => input.scrollIntoView({ block: "center" }));
    await tab.screenshot({ path: values["write-variable-expression-visual"] });
  }
  // Check the textarea's native undo group independently of preceding typing.
  await dayCss.focus();
  await dayCss.evaluate(input => input.setSelectionRange(6, 6));
  await dayCss.press("Control+Space");
  await completions.getByRole("option", { name: /^max / }).click();
  assert.equal(await dayCss.inputValue(), "clamp(max(16px, 4vw, 64px)");
  await tab.evaluate(() => document.execCommand("undo"));
  assert.equal(await dayCss.inputValue(), cssReference.responsive, "browser Undo restores the draft before completion");
  await dayCss.evaluate(input => input.setSelectionRange(6, 10));
  await useVariable("Day").click();
  await references.getByRole("option", { name: /^Computed width / }).click();
  const replaced = "clamp(var(--computed-width), 4vw, 64px)";
  assert.equal(await dayCss.inputValue(), replaced);
  await tab.evaluate(() => document.execCommand("undo"));
  assert.equal(await dayCss.inputValue(), cssReference.responsive, "browser Undo restores the selected text");
  await tab.evaluate(() => document.execCommand("redo"));
  assert.equal(await dayCss.inputValue(), replaced);
  assert.deepEqual(await pills.allTextContents(), ["--computed-width"]);
  await dayCss.evaluate(input => input.setSelectionRange(10, 10));
  await dayCss.press("Delete");
  assert.equal(await dayCss.inputValue(), "clamp(var(), 4vw, 64px)");
  await tab.evaluate(() => document.execCommand("undo"));
  assert.equal(await dayCss.inputValue(), replaced);
  assert.deepEqual(await pills.allTextContents(), ["--computed-width"]);
  await dayCss.press("Escape");
  await checkExpression(0);
  await cssAction("Remove", "Day").click();
  await settled();
  assert.equal(await dayCss.count(), 0);
  assert.equal((await snapshot()).childWidth, cssReference.width);
  await history("undo");
  await checkExpression(2);
  console.log("Per-mode CSS override, conversion to a live formula, history and two FIG reopens matched Core");

  // A worker edit can change the owner of --radius between preview and blur.
  await openAddFixture("rename-variables.fig");
  await select("Child");
  await browseForRename(coreRename.id);
  await cssAction("Add", "Night").click();
  await nightCss.fill(cssReference.arithmetic);
  await holdVariableRefresh();
  await tab.waitForFunction(() => !!window.releaseVariableRefresh);
  await nightCss.press("Tab");
  await tab.evaluate(async () => {
    const { visit, revision } = workspace.state;
    await workspace.ask(workspace.worker, { op: "apply", visit, revision, requestId: crypto.randomUUID(),
      intent: { kind: "variableCssName", variableId: "910:14", cssName: "radius" } });
  });
  await releaseVariableRefresh();
  await settled();
  assert.deepEqual(await tab.evaluate(() => window.variableCssNameRequests.splice(0)),
    [{ kind: "variableCssName", variableId: "910:14", cssName: "radius" }]);
  assert.equal((await snapshot()).childWidth, cssReference.width, "the queued formula follows the previewed Radius");
  assert.equal(await formula("CardWidth", "Night").inputValue(), cssReference.formulaText);
  await history("undo");
  assert.equal((await snapshot()).childWidth, cssBefore.childWidth);
  await history("redo");
  assert.equal((await snapshot()).childWidth, cssReference.width);
  console.log("A queued CSS formula kept its original token after a conflicting CSS name arrived");

  await openAddFixture("rename-variables.fig");
  const unit = tab.getByRole("combobox", { name: "Unit", exact: true });
  assert.equal(await unit.count(), 0, "no Unit before opening a variable");
  await select("Child");
  await browseForRename(coreRename.id);
  assert.equal(await unit.count(), 1, "opened FLOAT variable offers Unit");
  const units = JSON.parse(await readFile(join(work, "variable-units.json"), "utf8"));
  assert.deepEqual(await unit.locator("option").allTextContents(), ["Auto", ...units.options]);
  const unitPicture = await snapshot(), unitBindings = await variableBindings();
  const checkUnit = async (expected, revision, undo, redo) => {
    const state = await tokenState();
    assert.equal(await unit.inputValue(), expected.unit);
    assert.deepEqual([state.revision, state.undo, state.redo], [revision, undo, redo]);
    assert.deepEqual(state.browsedVariable.modes.map(mode => mode.value), expected.values);
    assert.deepEqual(await variableBindings(), unitBindings);
    const suffix = expected.unit === "auto" ? "px" : expected.unit;
    for (const [index, mode] of ["Day", "Night"].entries()) {
      const input = tab.getByRole("spinbutton", { name: `Theme / CardWidth / ${mode} (${suffix})`, exact: true });
      assert.equal(await input.inputValue(), expected.text[index]);
    }
    assert.deepEqual(await snapshot(), { ...unitPicture, revision, childWidth: expected.values[1],
      wide: expected.values[1] > 40 ? unitPicture.child : unitPicture.wide });
  };
  const tokenEdit = "Update variable token", valueEdit = "Update variable value";
  await checkUnit(units.auto, 0, null, null);
  await unit.selectOption("rem");
  await settled();
  await checkUnit(units.rem, 1, tokenEdit, null);
  await history("undo");
  await checkUnit(units.auto, 2, null, tokenEdit);
  await history("redo");
  await checkUnit(units.rem, 3, tokenEdit, null);
  const nightWidth = await field("CardWidth", "Night");
  await nightWidth.fill("5");
  await nightWidth.press("Escape");
  await checkUnit(units.rem, 3, tokenEdit, null);
  await nightWidth.fill("3.25");
  await nightWidth.press("Enter");
  await settled();
  await checkUnit(units.wide, 4, valueEdit, null);
  await history("undo");
  await checkUnit(units.rem, 5, tokenEdit, valueEdit);
  await history("redo");
  await checkUnit(units.wide, 6, valueEdit, null);
  await reopenFig("number units");
  await select("Child");
  assert.equal(await (await field("CardWidth", "Night")).inputValue(), "3.25", "layer-bound value uses rem");
  await browseForRename(coreRename.id);
  await checkUnit(units.wide, 0, null, null);
  if (values["write-variable-unit-visual"]) {
    await unit.evaluate(menu => menu.scrollIntoView({ block: "center" }));
    await tab.screenshot({ path: values["write-variable-unit-visual"] });
  }
  const widthFormula = formula("CardWidth", "Night");
  await tab.getByRole("combobox", { name: "Edit formula", exact: true })
    .selectOption({ label: "Theme / CardWidth / Night" });
  assert.equal(await widthFormula.inputValue(), "3.25", "formula editor opens a literal in rem");
  await typeFormula(widthFormula, "40 + 8");
  assert.equal((await snapshot()).childWidth, 48, "formula operands stay in pixels");
  await typeFormula(widthFormula, "3.25");
  await checkUnit(units.wide, 2, valueEdit, null);
  await unit.selectOption("auto");
  await settled();
  await checkUnit({ ...units.auto, values: [24, 52], text: ["24", "52"] }, 3, tokenEdit, null);
  await reopenFig("automatic units");
  await select("Child");
  await browseForRename(coreRename.id);
  await checkUnit({ ...units.auto, values: [24, 52], text: ["24", "52"] }, 0, null, null);
  await tab.locator('.variable-scopes input[data-scope="OPACITY"]').click();
  await settled();
  assert.equal(await tab.getByRole("spinbutton", { name: "Theme / CardWidth / Night", exact: true }).inputValue(), "52");
  await tab.evaluate(() => { window.variableScopeRequests.length = 0; });
  for (const option of units.options.filter(value => value !== "rem")) {
    await unit.selectOption(option);
    await settled();
    assert.equal(await unit.inputValue(), option);
    const suffix = option === "none" ? "" : " (" + option + ")";
    const input = tab.getByRole("spinbutton", { name: "Theme / CardWidth / Night" + suffix, exact: true });
    assert.equal(await input.inputValue(), "52");
    await input.fill("51");
    await input.blur();
    await settled();
    assert.equal((await snapshot()).childWidth, 51);
    await history("undo");
  }
  await browseForRename("910:15");
  assert.equal(await unit.count(), 0, "TIMING has no Unit selector");
  const addCss = tab.getByRole("button", { name: /^Add CSS expression/ });
  assert.equal(await addCss.count(), 0, "TIMING has no CSS expression");
  await browseForRename("920:5");
  assert.ok(await unit.isDisabled(), "library-owned FLOAT");
  assert.ok(await addCss.first().isDisabled());
  await browseForRename("920:7");
  assert.ok(await unit.isEnabled(), "file-owned FLOAT in a library collection");
  assert.ok(await addCss.first().isEnabled());
  await tab.evaluate(async () => {
    await workspace.ask(workspace.worker, { op: "widgetMode", mode: "read" });
    await workspace.apply({ kind: "select", ids: [] });
  });
  assert.ok(await unit.isDisabled(), "read-only view");
  assert.ok(await addCss.first().isDisabled());
  console.log("FLOAT Unit, rem input, rendering, history and two FIG reopens matched pinned token values");

  await openAddFixture("rename-variables.fig");
  const cssName = tab.getByRole("textbox", { name: "CSS name", exact: true });
  const cssRequests = () => tab.evaluate(() => window.variableCssNameRequests);
  assert.equal(await cssName.count(), 0, "no CSS name before opening a variable");
  await browseForRename(coreRename.id);
  assert.equal(await cssName.count(), 1, "opened variable CSS name is available");
  assert.equal(await cssName.getAttribute("dir"), "ltr");
  await browseForRename("920:3");
  assert.ok(await cssName.isDisabled(), "library-owned CSS name is read-only");
  await browseForRename("920:7");
  assert.ok(await cssName.isEditable(), "file-owned variable in a library collection");
  await tab.evaluate(async () => {
    await workspace.ask(workspace.worker, { op: "widgetMode", mode: "read" });
    await workspace.apply({ kind: "select", ids: [] });
  });
  assert.ok(await cssName.isDisabled());
  await cssName.dispatchEvent("change");
  assert.deepEqual(await cssRequests(), []);

  await openAddFixture("rename-variables.fig");
  await select("Child");
  await browseForRename(coreRename.id);
  const cssPicture = await snapshot(), cssBindings = await variableBindings(), cssState = await tokenState();
  const cssStep = "Update variable token";
  const checkCss = async (name, revision, undo, redo) => {
    assert.equal(await cssName.inputValue(), name);
    const cssPlaceholder = name || "card-width";
    assert.equal(await cssName.getAttribute("placeholder"), cssPlaceholder);
    assert.deepEqual(await tokenState(), { ...cssState, revision, undo, redo,
      browsedVariable: { ...cssState.browsedVariable, cssName: name, cssPlaceholder } });
    assert.deepEqual(await variableBindings(), cssBindings);
    assert.deepEqual(await snapshot(), { ...cssPicture, revision });
  };
  await checkCss("", 0, null, null);
  await cssName.fill("not valid");
  await cssName.press("Enter");
  assert.ok(await cssName.evaluate(input => input.matches(":focus")));
  assert.equal(await cssName.getAttribute("aria-invalid"), "true");
  assert.equal(await cssName.getAttribute("aria-describedby"), "variable-css-error");
  assert.ok(await tab.locator("#variable-css-error[role=alert]").isVisible());
  await cssName.blur();
  await settled();
  await cssName.fill("Cancelled");
  await cssName.press("Escape");
  await checkCss("", 0, null, null);
  assert.deepEqual(await cssRequests(), []);
  await cssName.fill("  var(--layout-card, 32px)  ");
  assert.equal(await cssName.getAttribute("aria-invalid"), "false");
  assert.equal(await cssName.getAttribute("aria-describedby"), "variable-css-hint");
  await cssName.dispatchEvent("keydown", { key: "Enter", isComposing: true });
  assert.ok(await cssName.evaluate(input => input.matches(":focus") && workspace.pendingInput()));
  await cssName.press("Enter");
  await settled();
  await checkCss("layout-card", 1, cssStep, null);
  if (values["write-variable-css-name-visual"]) {
    await cssName.evaluate(input => input.scrollIntoView({ block: "center" }));
    await tab.screenshot({ path: values["write-variable-css-name-visual"] });
  }
  await cssName.fill("--layout-card");
  await cssName.blur();
  await settled();
  await checkCss("layout-card", 1, cssStep, null);
  await history("undo");
  await checkCss("", 2, null, cssStep);
  await history("redo");
  await checkCss("layout-card", 3, cssStep, null);
  await reopenFig("explicit CSS name");
  await select("Child");
  await browseForRename(coreRename.id);
  await checkCss("layout-card", 0, null, null);
  await cssName.fill("  ");
  await cssName.press("Tab");
  await settled();
  await checkCss("", 1, cssStep, null);
  assert.deepEqual(await cssRequests(), ["layout-card", ""].map(cssName =>
    ({ kind: "variableCssName", variableId: coreRename.id, cssName })));
  await reopenFig("cleared CSS name");
  await select("Child");
  await browseForRename(coreRename.id);
  await checkCss("", 0, null, null);
  console.log("CSS name validation, paste, history, clear and FIG reopens passed with stable bindings and pixels");

  await openAddFixture("rename-variables.fig");
  const visibility = tab.getByRole("checkbox", { name: "Hidden from publishing", exact: true });
  const visibilityRequests = () => tab.evaluate(() => window.variablePublishingVisibilityRequests);
  const coreVisibility = JSON.parse(await readFile(join(work, "variable-publishing-visibility.json"), "utf8"));
  assert.equal(await visibility.count(), 0, "no publishing visibility field before opening a variable");
  await browseForRename(coreVisibility.id);
  assert.equal(await visibility.count(), 1, "opened variable publishing visibility checkbox is available");
  assert.equal(await visibility.getAttribute("aria-describedby"), "variable-publishing-hint");
  assert.ok(await tab.locator("#variable-publishing-hint").isVisible());
  await browseForRename("920:3");
  assert.equal(await visibility.count(), 0, "library-owned variables have no publishing visibility control");
  await browseForRename("920:7");
  assert.ok(await visibility.isEnabled(), "file-owned variable in a library collection is editable");
  await tab.evaluate(async () => {
    await workspace.ask(workspace.worker, { op: "widgetMode", mode: "read" });
    await workspace.apply({ kind: "select", ids: [] });
  });
  assert.ok(await visibility.isDisabled(), "read-only views cannot change publishing visibility");
  await visibility.dispatchEvent("change");
  assert.deepEqual(await visibilityRequests(), [], "read-only views send no publishing visibility edits");

  await openAddFixture("rename-variables.fig");
  await select("Child");
  await browseForRename(coreVisibility.id);
  const initialVisibilityState = await tokenState(), initialVisibilityPicture = await snapshot();
  const initialVisibilityBindings = await variableBindings();
  const checkVisibility = async (hiddenFromPublishing, revision, undo, redo) => {
    assert.equal(await visibility.isChecked(), hiddenFromPublishing);
    assert.deepEqual(await tokenState(), { ...initialVisibilityState, revision, undo, redo,
      browsedVariable: { ...initialVisibilityState.browsedVariable, hiddenFromPublishing } });
    assert.deepEqual(await variableBindings(), initialVisibilityBindings);
    assert.deepEqual(await snapshot(), { ...initialVisibilityPicture, revision });
  };
  const [tokenHidden, tokenShown] = coreVisibility.states.map(state => state.hiddenFromPublishing);
  const visibilityStep = coreVisibility.step;
  await checkVisibility(false, 0, null, null);
  await visibility.press("Space");
  await settled();
  await checkVisibility(tokenHidden, 1, visibilityStep, null);
  if (values["write-variable-publishing-visibility-visual"]) {
    await visibility.evaluate(input => input.scrollIntoView({ block: "center" }));
    await tab.screenshot({ path: values["write-variable-publishing-visibility-visual"] });
  }
  await visibility.dispatchEvent("change");
  await visibility.click();
  await settled();
  await checkVisibility(tokenShown, 2, visibilityStep, null);
  assert.deepEqual(await visibilityRequests(), [tokenHidden, tokenShown].map(hiddenFromPublishing =>
    ({ kind: "variablePublishingVisibility", variableId: coreVisibility.id, hiddenFromPublishing })));
  await history("undo");
  await checkVisibility(tokenHidden, 3, visibilityStep, visibilityStep);
  await history("redo");
  await checkVisibility(tokenShown, 4, visibilityStep, null);
  await history("undo");
  for (const hiddenFromPublishing of [tokenHidden, tokenShown]) {
    if (!hiddenFromPublishing) {
      await visibility.click();
      await settled();
    }
    await reopenFig("publishing visibility " + hiddenFromPublishing);
    await select("Child");
    await browseForRename(coreVisibility.id);
    await checkVisibility(hiddenFromPublishing, 0, null, null);
  }
  console.log("Variable publishing visibility matched pinned Core through history and two FIG reopens; unchanged values, bindings, selection and pixels checked");

  await openAddFixture("rename-variables.fig");
  const coreScopes = JSON.parse(await readFile(join(work, "variable-scopes.json"), "utf8"));
  const scopeGroup = tab.getByRole("group", { name: "Scopes", exact: true });
  const scopeRequests = () => tab.evaluate(() => window.variableScopeRequests);
  assert.equal(await scopeGroup.count(), 0, "no scopes before opening a variable");
  await browseForRename(coreScopes.id);
  assert.equal(await scopeGroup.count(), 1, "opened variable scopes are available");
  for (const [id, type] of [
    [coreScopes.id, "FLOAT"], ["910:4", "COLOR"], ["910:8", "STRING"],
    ["910:7", "BOOLEAN"], ["910:15", "TIMING"], ["910:16", "EASING"],
  ]) {
    await browseForRename(id);
    if (coreScopes.options[type].length) {
      const options = await scopeGroup.locator("label").evaluateAll(labels =>
        labels.map(label => [label.firstElementChild.dataset.scope, label.textContent]));
      assert.deepEqual(options, coreScopes.options[type]);
    } else {
      assert.equal(await scopeGroup.count(), 0, type + " has no scopes in pinned OpenPencil");
    }
  }
  const scopeCheckbox = code => scopeGroup.locator(`input[data-scope="${code}"]`);
  const assertBlockedScope = async input => {
    assert.ok(await input.isDisabled());
    await input.evaluate(input => {
      input.checked = true;
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });
    assert.equal(await input.isChecked(), false);
    assert.deepEqual(await scopeRequests(), []);
  };
  await browseForRename("920:3");
  await assertBlockedScope(scopeCheckbox("STROKE"));
  await browseForRename("920:7");
  assert.ok(await scopeCheckbox("GAP").isEnabled(), "file-owned variable in a library collection is editable");
  await tab.evaluate(async () => {
    await workspace.ask(workspace.worker, { op: "widgetMode", mode: "read" });
    await workspace.apply({ kind: "select", ids: [] });
  });
  await assertBlockedScope(scopeCheckbox("GAP"));

  await openAddFixture("rename-variables.fig");
  await select("Child");
  await browseForRename(coreScopes.id);
  const initialScopeState = await tokenState(), initialScopePicture = await snapshot();
  const initialScopeBindings = await variableBindings();
  const checkScopes = async (scopes, revision, undo, redo) => {
    const checked = await scopeGroup.locator("input:checked").evaluateAll(inputs => inputs.map(input => input.dataset.scope));
    assert.deepEqual(checked, coreScopes.options.FLOAT.map(([code]) => code).filter(code => scopes.includes(code)));
    const cssPlaceholder = scopes.some(scope => ["WIDTH_HEIGHT", "GAP"].includes(scope)) ? "spacing-card-width" : "card-width";
    assert.equal(await cssName.getAttribute("placeholder"), cssPlaceholder);
    assert.deepEqual(await tokenState(), { ...initialScopeState, revision, undo, redo,
      browsedVariable: { ...initialScopeState.browsedVariable, scopes, cssPlaceholder } });
    assert.deepEqual(await variableBindings(), initialScopeBindings);
    assert.deepEqual(await snapshot(), { ...initialScopePicture, revision });
  };
  const { step: scopeStep, states: scopeStates } = coreScopes;
  await checkScopes(coreScopes.initialScopes, 0, null, null);
  for (const [index, { scope, scopes }] of scopeStates.entries()) {
    const input = scopeCheckbox(scope);
    if (index === 0) await input.press("Space");
    else await input.click();
    await settled();
    await checkScopes(scopes, index + 1, scopeStep, null);
    await input.dispatchEvent("change");
    if (index === 1 && values["write-variable-scopes-visual"]) {
      await input.evaluate(input => input.scrollIntoView({ block: "center" }));
      await tab.screenshot({ path: values["write-variable-scopes-visual"] });
    }
  }
  assert.deepEqual(await scopeRequests(), scopeStates.map(({ scope, checked }) =>
    ({ kind: "variableScope", variableId: coreScopes.id, scope, checked })));
  await history("undo");
  await checkScopes(scopeStates[2].scopes, 5, scopeStep, scopeStep);
  await history("redo");
  await checkScopes(scopeStates[3].scopes, 6, scopeStep, null);
  await history("undo");
  for (const { scope, reopened } of scopeStates.slice(2)) {
    if (reopened.includes("ALL_SCOPES")) {
      await scopeCheckbox(scope).click();
      await settled();
    }
    await reopenFig("variable scopes " + reopened.join(", "));
    await select("Child");
    await browseForRename(coreScopes.id);
    await checkScopes(reopened, 0, null, null);
  }
  console.log("Variable scopes matched pinned Core through history and two FIG reopens; unchanged values, bindings, selection and pixels checked");

  await openAddFixture("rename-variables.fig");
  assert.equal(await renameField.count(), 0, "no name field before opening a document variable");
  await browseForRename(coreRename.id);
  assert.equal(await renameField.count(), 1, "name field for an opened document variable without a layer selection");
  assert.ok(await renameField.isEditable());
  assert.equal(await renameField.inputValue(), "CardWidth");
  await browseForRename("920:3");
  assert.equal(await renameField.inputValue(), "Locked");
  assert.ok(await renameField.isDisabled(), "library-owned variable name is read-only");
  await browseForRename("920:7");
  assert.equal(await renameField.inputValue(), "File-owned");
  assert.ok(await renameField.isEditable(), "file-owned variable in a library collection is editable");
  await renameField.fill("File-owned width");
  await renameField.blur();
  await settled();
  assert.equal(await renameField.inputValue(), "File-owned width");
  assert.deepEqual((await renameRequests()).at(-1),
    { kind: "variableRename", variableId: "920:7", name: "File-owned width" });

  await openAddFixture("rename-variables.fig");
  await browseForRename(coreRename.id);
  await tab.evaluate(async () => {
    await workspace.ask(workspace.worker, { op: "widgetMode", mode: "read" });
    await workspace.apply({ kind: "select", ids: [] });
  });
  assert.ok(await renameField.isDisabled(), "read-only view cannot rename local variables");
  await openAddFixture("rename-variables.fig");
  await select("Child");
  await browseForRename(coreRename.id);
  const originalToken = await tokenState();
  const originalPicture = await snapshot();
  await tab.evaluate(() => { window.variableRenameRequests.length = 0; });
  for (const [draft, key] of [["  ", "Enter"], [" CardWidth ", "Enter"], ["Cancelled", "Escape"]]) {
    await renameField.fill(draft);
    await renameField.press(key);
    await settled();
    assert.equal(await renameField.inputValue(), "CardWidth");
  }
  await renameField.fill("Composing");
  await renameField.dispatchEvent("keydown", { key: "Enter", isComposing: true });
  assert.equal(await renameField.and(tab.locator(":focus")).count(), 1);
  assert.equal(await renameField.inputValue(), "Composing");
  await renameField.press("Escape");
  assert.deepEqual(await renameRequests(), []);
  assert.deepEqual(await tokenState(), originalToken);
  await renameField.fill("Stale draft");
  await tab.evaluate(() => workspace.apply(null, { op: "browseVariable", id: "910:7", revision: workspace.state.revision }));
  assert.equal(await renameField.inputValue(), "Shown");
  await renameField.press("Enter");
  await settled();
  assert.deepEqual(await renameRequests(), [], "a draft cannot rename the newly browsed variable");
  await browseForRename(coreRename.id);

  const checkRename = async (name, revision, undo, redo) => {
    const { browsedVariable, ...history } = await tokenState();
    assert.deepEqual(history, { revision, undo, redo, selection: originalToken.selection });
    const cssPlaceholder = name === coreRename.name ? "layout-card-width" : "card-width";
    assert.deepEqual(browsedVariable, { ...originalToken.browsedVariable, name, cssPlaceholder });
    assert.equal(await cssName.getAttribute("placeholder"), cssPlaceholder);
    assert.deepEqual(Object.fromEntries(browsedVariable.modes.map(({ id, value }) => [id, value])),
      coreRename.valuesByMode);
    assert.equal(await documentPicker.inputValue(), coreRename.id);
    assert.equal(await documentPicker.locator("option:checked").textContent(), "Theme / " + name);
    assert.equal(await renameField.inputValue(), name);
    assert.deepEqual(await snapshot(), { ...originalPicture, revision });
    for (const { name: mode, value } of browsedVariable.modes) {
      const field = tab.getByRole("spinbutton", { name: `Theme / ${name} / ${mode} (px)`, exact: true });
      assert.equal(await field.inputValue(), String(value));
    }
  };
  await renameField.fill("  " + coreRename.name + "  ");
  await renameField.press("Enter");
  await settled();
  assert.deepEqual(await renameRequests(), [{ kind: "variableRename", variableId: coreRename.id, name: coreRename.name }],
    "rename intent targets the opened variable ID");
  await checkRename(coreRename.name, 1, "Rename variable", null);
  if (values["write-variable-rename-visual"]) {
    await renameField.evaluate(input => input.scrollIntoView({ block: "center" }));
    await tab.screenshot({ path: values["write-variable-rename-visual"] });
  }
  await tab.keyboard.press("Control+z");
  await settled();
  await checkRename("CardWidth", 2, null, "Rename variable");
  await tab.keyboard.press("Control+Shift+z");
  await settled();
  await checkRename(coreRename.name, 3, "Rename variable", null);
  await tab.evaluate(() => workspace.command("saveCopy"));
  await settled();
  await tab.evaluate(async () => {
    const { keys, getCopy } = await import("/copies.mjs");
    if (workspace.state.dirty) throw Error("Save Copy did not acknowledge the renamed revision");
    const copy = await getCopy((await keys()).at(-1));
    await workspace.command("closeTab");
    await workspace.open(copy);
  });
  await select("Child");
  await browseForRename(coreRename.id);
  await checkRename(coreRename.name, 0, null, null);

  const delayRenameNeighbour = () => tab.evaluate(() => {
    window.variableRenameRequests.length = 0;
    workspace.worker.draftReply = new Promise(resolve => { window.releaseRenameNeighbour = resolve; });
  });
  const releaseRenameNeighbour = async () => {
    await tab.evaluate(() => window.releaseRenameNeighbour());
    await settled();
  };
  await delayRenameNeighbour();
  await addCollection.click();
  await renameField.fill("Surviving draft");
  await releaseRenameNeighbour();
  assert.equal(await renameField.and(tab.locator(":focus")).count(), 1);
  assert.equal(await renameField.inputValue(), "Surviving draft");
  assert.deepEqual(await renameRequests(), []);
  await renameField.press("Escape");
  await delayRenameNeighbour();
  await removeCollection("Theme").click();
  await renameField.fill("Removed draft");
  await renameField.press("Enter");
  assert.deepEqual(await tab.evaluate(() => workspace.pendingEdits.map(edit => edit.variableRename)),
    [{ kind: "variableRename", variableId: coreRename.id, name: "Removed draft" }]);
  await releaseRenameNeighbour();
  assert.deepEqual(await renameRequests(), [], "collection removal drops its queued rename");
  assert.equal(await renameField.count(), 0);
  console.log("Variable name matched pinned Core through keyboard history and Save Copy/reopen; stable ID, unchanged raster and width, guards and drafts checked");

  await openAddFixture("rename-variables.fig");
  const coreDescription = JSON.parse(await readFile(join(work, "variable-description.json"), "utf8"));
  const descriptionField = tab.getByRole("textbox", { name: "Description", exact: true });
  const descriptionRequests = () => tab.evaluate(() => window.variableDescriptionRequests);
  assert.equal(await descriptionField.count(), 0, "no description field before opening a variable");
  await browseForRename(coreDescription.id);
  assert.equal(await descriptionField.count(), 1, "opened variable description field is available");
  assert.equal(await descriptionField.getAttribute("rows"), "2");
  assert.ok(await descriptionField.isEditable());
  await browseForRename("920:3");
  assert.ok(await descriptionField.isDisabled(), "library-owned variable description is read-only");
  assert.equal(await descriptionField.inputValue(), "Managed by the library.");
  await browseForRename("920:7");
  assert.ok(await descriptionField.isEditable(), "file-owned variable in a library collection is editable");
  await tab.evaluate(async () => {
    await workspace.ask(workspace.worker, { op: "widgetMode", mode: "read" });
    await workspace.apply({ kind: "select", ids: [] });
  });
  assert.ok(await descriptionField.isDisabled(), "read-only view cannot edit local variable descriptions");

  await openAddFixture("rename-variables.fig");
  await select("Child");
  await browseForRename(coreDescription.id);
  const initialDescriptionState = await tokenState();
  const initialDescriptionPicture = await snapshot();
  assert.equal(await descriptionField.inputValue(), "");
  await descriptionField.focus();
  assert.equal(await beforeUnloadPrevented(), false, "an unchanged description does not warn on reload");
  await descriptionField.fill("Stale draft");
  assert.equal(await beforeUnloadPrevented(), true, "a description draft warns on reload in a clean document");
  await tab.evaluate(() => workspace.apply(null, { op: "browseVariable", id: "910:7", revision: workspace.state.revision }));
  assert.equal(await descriptionField.inputValue(), "");
  await descriptionField.blur();
  assert.deepEqual(await descriptionRequests(), [], "a draft cannot edit the newly browsed variable");
  assert.equal(await beforeUnloadPrevented(), false, "a discarded draft does not warn on reload");
  await browseForRename(coreDescription.id);
  await tab.evaluate(async () => {
    window.descriptionTab = workspace.active;
    const data = await (await fetch("/rename-variables.fig")).arrayBuffer();
    window.otherDescriptionTab = await workspace.open(new File([data], "Other description.fig"));
  });
  await browseForRename(coreDescription.id);
  await tab.evaluate(() => workspace.activate(window.descriptionTab, true));
  await descriptionField.fill("Draft from the other tab");
  await tab.evaluate(() => workspace.activate(window.otherDescriptionTab, true));
  assert.equal(await descriptionField.inputValue(), "", "switching tabs resets the draft even for the same variable ID");
  await descriptionField.blur();
  assert.deepEqual(await descriptionRequests(), []);
  await tab.evaluate(() => workspace.activate(window.descriptionTab, true));
  await descriptionField.fill(coreDescription.description.split("\n")[0]);
  await descriptionField.press("Enter");
  await tab.keyboard.insertText(coreDescription.description.split("\n")[1]);
  assert.equal(await descriptionField.inputValue(), coreDescription.description, "Enter inserts a newline");
  await holdVariableRefresh();
  await tab.waitForFunction(() => !!window.releaseVariableRefresh);
  assert.ok(await descriptionField.isEditable(), "room refresh does not disable the focused description");
  await releaseVariableRefresh();
  await tab.waitForFunction(() => !workspace.tabs.get(workspace.active).automationRefresh && !workspace.busy);
  assert.equal(await descriptionField.inputValue(), coreDescription.description, "room refresh keeps the draft");
  assert.ok(await descriptionField.evaluate(input => input.matches(":focus")), "room refresh keeps editing focus");
  assert.deepEqual(await descriptionRequests(), [], "typing does not send an edit");
  await holdVariableRefresh();
  await tab.waitForFunction(() => !!window.releaseVariableRefresh);
  await descriptionField.blur();
  assert.deepEqual(await descriptionRequests(), [], "a commit waits for the room refresh");
  assert.equal(await beforeUnloadPrevented(), true, "a queued description commit warns on reload");
  await releaseVariableRefresh();
  await settled();
  const descriptionEdit = { kind: "variableDescription", variableId: coreDescription.id, description: coreDescription.description };
  const checkDescription = async (description, revision, undo, redo) => {
    assert.deepEqual(await tokenState(), { ...initialDescriptionState, revision, undo, redo,
      browsedVariable: { ...initialDescriptionState.browsedVariable, description } });
    assert.deepEqual(await snapshot(), { ...initialDescriptionPicture, revision });
    assert.equal(await descriptionField.inputValue(), description);
  };
  const descriptionStep = "Update variable token";
  const clearDescriptionEdit = { ...descriptionEdit, description: "" };
  assert.deepEqual(await descriptionRequests(), [descriptionEdit]);
  await checkDescription(coreDescription.description, 1, descriptionStep, null);
  if (values["write-variable-description-visual"]) {
    await descriptionField.evaluate(input => input.scrollIntoView({ block: "center" }));
    await tab.screenshot({ path: values["write-variable-description-visual"] });
  }
  await descriptionField.dispatchEvent("change");
  assert.deepEqual(await descriptionRequests(), [descriptionEdit], "unchanged text does not send an edit");
  await descriptionField.fill("");
  await descriptionField.blur();
  await settled();
  assert.deepEqual(await descriptionRequests(), [descriptionEdit, clearDescriptionEdit]);
  await checkDescription("", 2, descriptionStep, null);
  await tab.evaluate(() => workspace.activeCanvas().focus());
  await tab.keyboard.press("Control+z");
  await settled();
  await checkDescription(coreDescription.description, 3, descriptionStep, descriptionStep);
  await tab.keyboard.press("Control+Shift+z");
  await settled();
  await checkDescription("", 4, descriptionStep, null);
  await tab.keyboard.press("Control+z");
  await settled();
  await reopenFig("variable description");
  await select("Child");
  await browseForRename(coreDescription.id);
  await checkDescription(coreDescription.description, 0, null, null);
  await descriptionField.fill("");
  await descriptionField.blur();
  await settled();
  await reopenFig("cleared variable description");
  await select("Child");
  await browseForRename(coreDescription.id);
  await checkDescription("", 0, null, null);

  await delayRenameNeighbour();
  await removeCollection("Theme").click();
  await descriptionField.fill("Removed draft");
  await descriptionField.blur();
  const beforeRemoval = await cssRequests();
  await cssName.fill("removed-draft");
  await cssName.blur();
  assert.deepEqual(await tab.evaluate(() => workspace.pendingEdits.map(edit => edit.variableMetadata)),
    [{ ...descriptionEdit, description: "Removed draft" },
      { kind: "variableCssName", variableId: coreDescription.id, cssName: "removed-draft" }]);
  await releaseRenameNeighbour();
  assert.deepEqual(await cssRequests(), beforeRemoval, "collection removal drops its queued CSS name edit");
  assert.deepEqual(await descriptionRequests(), [descriptionEdit, clearDescriptionEdit, clearDescriptionEdit],
    "collection removal drops its queued description edit");
  assert.equal(await descriptionField.count(), 0);
  console.log("Variable description matched pinned Core through history and FIG reopen; unchanged raster, guards and drafts checked");

  const removeVariable = tab.getByRole("button", { name: "Remove variable", exact: true });
  const removeRequests = () => tab.evaluate(() => window.variableRemoveRequests);
  const { live: coreLive, removed: coreRemoved } = JSON.parse(await readFile(join(work, "remove-variable.json"), "utf8"));
  const widthId = coreRemoved.variable.id;
  await openAddFixture("rename-variables.fig");
  assert.equal(await removeVariable.count(), 0, "no removal action without an opened variable");
  await browseForRename(widthId);
  assert.equal(await removeVariable.count(), 1, "Remove variable for an opened local variable without a layer selection");
  assert.ok(await removeVariable.isEnabled());
  await browseForRename("920:3");
  assert.ok(await removeVariable.isDisabled(), "library-owned variable cannot be removed");
  await removeVariable.evaluate(button => button.click());
  await browseForRename(widthId);
  await tab.evaluate(async () => {
    await workspace.ask(workspace.worker, { op: "widgetMode", mode: "read" });
    await workspace.apply({ kind: "select", ids: [] });
  });
  assert.ok(await removeVariable.isDisabled(), "read-only view cannot remove local variables");
  await removeVariable.evaluate(button => button.click());
  assert.deepEqual(await removeRequests(), []);

  await openAddFixture("rename-variables.fig");
  await select("Child");
  await browseForRename(widthId);
  const originalRemovalPicture = await snapshot();
  const removalSelection = (await tokenState()).selection;
  const widthBinding = tab.locator('.variable-bindings select[data-field="width"] option:checked');
  const checkVariableRemoval = async (expected, revision, undo, redo) => {
    const { browsedVariable, ...history } = await tokenState();
    assert.deepEqual(history, { revision, undo, redo, selection: removalSelection });
    assert.equal(browsedVariable, null, "removed detail is closed and does not reopen on history");
    assert.equal(await documentPicker.inputValue(), "");
    assert.equal(await removeVariable.count(), 0);
    const ids = await tab.evaluate(() => workspace.state.variableCatalog
      .filter(variable => variable.collectionName === "Theme").map(variable => variable.id));
    assert.deepEqual(ids, expected.ids);
    assert.equal(await widthBinding.getAttribute("value"), expected.boundId);
    assert.equal(await widthBinding.textContent(), expected.variable.deleted ? "Unavailable variable" : "Theme / CardWidth");
    assert.deepEqual(await snapshot(), { ...originalRemovalPicture, childWidth: expected.width, revision });
  };
  if (values["write-variable-remove-visual"]) {
    await removeVariable.evaluate(button => button.scrollIntoView({ block: "center" }));
    await removeVariable.focus();
    await tab.screenshot({ path: values["write-variable-remove-visual"] });
  }
  await delayRenameNeighbour();
  await removeVariable.press("Enter");
  await renameField.fill("Stale after deletion");
  await renameField.press("Enter");
  await removeVariable.press("Enter");
  await documentPicker.selectOption("910:7");
  assert.ok(await removeVariable.isDisabled(), "a queued browse cannot leave removal enabled for the previous detail");
  await documentPicker.selectOption(widthId);
  assert.deepEqual(await tab.evaluate(() => workspace.pendingEdits
    .map(edit => edit.variableRename?.variableId ?? edit.variableRemove?.variableId ?? edit.browseVariable?.id)),
    [widthId, widthId, "910:7", widthId]);
  await releaseRenameNeighbour();
  assert.deepEqual(await removeRequests(), [{ intent: { kind: "variableRemove", variableId: widthId }, effectInput: true }],
    "remove intent targets the opened variable ID exactly once and forwards effectInput");
  assert.deepEqual(await renameRequests(), [], "a deleted variable's queued rename is not sent");
  assert.equal(await documentPicker.inputValue(), "910:7", "only the surviving queued browse is applied");
  await documentPicker.selectOption("");
  await settled();
  const removeStep = "Remove variable";
  await checkVariableRemoval(coreRemoved, 1, removeStep, null);
  await tab.keyboard.press("Control+z");
  await settled();
  await checkVariableRemoval(coreLive, 2, null, removeStep);
  await tab.keyboard.press("Control+Shift+z");
  await settled();
  await checkVariableRemoval(coreRemoved, 3, removeStep, null);
  for (let copy = 1; copy <= 2; copy++) {
    await reopenFig(copy);
    await select("Child");
    await checkVariableRemoval(coreRemoved, 0, null, null);
  }
  await openAddFixture("rename-variables.fig");
  await browseForRename("920:7");
  await removeVariable.click();
  await settled();
  assert.equal((await removeRequests()).at(-1).intent.variableId, "920:7");
  assert.equal(await documentPicker.locator('option[value="920:7"]').count(), 0);
  assert.equal(await documentPicker.locator('option[value="920:3"]').count(), 1);
  assert.deepEqual(await tokenState(), { browsedVariable: null, revision: 1, undo: removeStep, redo: null, selection: [] });
  console.log("Remove variable matched pinned Core through keyboard history and two FIG reopens; library, read-only and queued edits checked");

  const duplicateVariable = tab.getByRole("button", { name: "Duplicate", exact: true });
  const duplicateRequests = () => tab.evaluate(() => window.variableDuplicateRequests);
  const coreDuplicate = JSON.parse(await readFile(join(work, "duplicate-variable.json"), "utf8"));
  await openAddFixture("rename-variables.fig");
  assert.equal(await duplicateVariable.count(), 0, "no duplication action without an opened variable");
  await browseForRename(widthId);
  assert.equal(await duplicateVariable.count(), 1, "Duplicate for an opened local variable without a layer selection");
  assert.ok(await duplicateVariable.isEnabled());
  await browseForRename("920:3");
  assert.ok(await duplicateVariable.isDisabled(), "library-owned variable cannot be duplicated");
  await duplicateVariable.evaluate(button => button.click());
  await browseForRename("920:7");
  assert.ok(await removeVariable.isEnabled(), "the file owns the variable but not its library collection");
  assert.ok(await duplicateVariable.isDisabled(), "file-owned variable in a library collection cannot be duplicated");
  await duplicateVariable.evaluate(button => button.click());
  await browseForRename(widthId);
  await tab.evaluate(async () => {
    await workspace.ask(workspace.worker, { op: "widgetMode", mode: "read" });
    await workspace.apply({ kind: "select", ids: [] });
  });
  assert.ok(await duplicateVariable.isDisabled(), "read-only view cannot duplicate local variables");
  await duplicateVariable.evaluate(button => button.click());
  assert.deepEqual(await duplicateRequests(), []);

  await openAddFixture("rename-variables.fig");
  await select("Child");
  await browseForRename(widthId);
  const duplicationSelection = (await tokenState()).selection;
  const duplicationPicture = await snapshot();
  const sourceBinding = await widthBinding.getAttribute("value");
  await duplicateVariable.press("Enter");
  await settled();
  assert.deepEqual(await duplicateRequests(), [{ kind: "variableDuplicate", variableId: widthId, name: coreDuplicate.name }]);
  const { browsedVariable: copiedVariable, ...duplicationHistory } = await tokenState();
  const duplicateId = copiedVariable?.id;
  assert.ok(duplicateId && duplicateId !== widthId, "the newly created duplicate opens automatically");
  await checkToken(coreDuplicate, duplicateId, "Theme");
  const duplicateStep = "Duplicate variable";
  const duplicateOption = documentPicker.getByRole("option", { name: "Theme / " + coreDuplicate.name, exact: true });
  assert.deepEqual(duplicationHistory, {
    revision: 1, undo: duplicateStep, redo: null, selection: duplicationSelection,
  });
  assert.equal(await widthBinding.getAttribute("value"), sourceBinding);
  assert.deepEqual(await snapshot(), { ...duplicationPicture, revision: 1 });
  if (values["write-variable-duplicate-visual"]) {
    await duplicateVariable.evaluate(button => button.scrollIntoView({ block: "center" }));
    await duplicateVariable.focus();
    await tab.screenshot({ path: values["write-variable-duplicate-visual"] });
    await tab.evaluate(() => workspace.activeCanvas().focus());
  }
  await tab.keyboard.press("Control+z");
  await settled();
  assert.equal(await duplicateOption.count(), 0);
  assert.deepEqual(await tokenState(), {
    browsedVariable: null, revision: 2, undo: null, redo: duplicateStep, selection: duplicationSelection,
  });
  await tab.keyboard.press("Control+Shift+z");
  await settled();
  assert.equal(await duplicateOption.getAttribute("value"), duplicateId);
  assert.deepEqual(await tokenState(), {
    browsedVariable: null, revision: 3, undo: duplicateStep, redo: null, selection: duplicationSelection,
  });
  await browseForRename(duplicateId);
  await checkToken(coreDuplicate, duplicateId, "Theme");
  assert.equal(await widthBinding.getAttribute("value"), sourceBinding);
  assert.deepEqual(await snapshot(), { ...duplicationPicture, revision: 3 });
  for (let copy = 1; copy <= 2; copy++) {
    await reopenFig(copy);
    await select("Child");
    await browseForRename(await duplicateOption.getAttribute("value"));
    await checkToken(coreDuplicate, undefined, "Theme");
    assert.equal(await widthBinding.getAttribute("value"), sourceBinding);
    assert.deepEqual(await snapshot(), { ...duplicationPicture, revision: 0 });
  }
  await openAddFixture("rename-variables.fig");
  await browseForRename(widthId);
  await tab.evaluate(() => workspace.publishLanguage("ar"));
  await tab.getByRole("button", { name: "تكرار", exact: true }).click();
  await settled();
  assert.equal((await tokenState()).browsedVariable?.name, "نسخة من CardWidth");
  await tab.evaluate(() => workspace.publishLanguage("en"));
  await openAddFixture("rename-variables.fig");
  await browseForRename(widthId);
  await delayRenameNeighbour();
  await removeVariable.click();
  await duplicateVariable.press("Enter");
  assert.deepEqual(await tab.evaluate(() => workspace.pendingEdits.map(edit => edit.variableDuplicate?.variableId)),
    [widthId]);
  const existingDuplicates = await duplicateRequests();
  await releaseRenameNeighbour();
  assert.deepEqual(await duplicateRequests(), existingDuplicates, "a deleted variable's queued duplication is not sent");
  console.log("Duplicate opened the new record with pinned Core mode values; layer, binding and pixels stayed unchanged through history and two FIG reopens; library, read-only, Arabic and queued deletion checked");

  for (const queued of [false, true]) {
    await openAddFixture("rename-variables.fig");
    await browseForRename(widthId);
    await cssAction("Add", "Day").click();
    await dayCss.fill(cssReference.responsive);
    if (!queued) {
      await dayCss.press("Enter");
      await settled();
    }
    await delayRenameNeighbour();
    await duplicateVariable.click();
    assert.equal((await tokenState()).browsedVariable.id, widthId);
    assert.equal(await tab.evaluate(() => workspace.pendingEdits.some(edit => edit.variableDuplicate)), queued);
    assert.ok(await cssAction("Add", "Night").isDisabled(), "cannot start CSS on the outgoing variable");
    assert.ok(await dayCss.isDisabled(), "cannot overwrite CSS while a duplicate is opening");
    assert.ok(await useVariable("Day").isDisabled());
    assert.ok(await cssAction("Remove", "Day").isDisabled());
    assert.equal(await tab.locator("output").textContent(), "Working…");
    if (!queued) assert.equal(await cssPreview(dayCss).textContent(), "≈ 44px");
    if (queued) {
      // Let the blur commit redraw the original while the copy still waits.
      await tab.evaluate(() => {
        window.releaseRenameNeighbour();
        workspace.worker.draftReply = new Promise(resolve => { window.releaseRenameNeighbour = resolve; });
      });
      await tab.waitForFunction(() => workspace.state.revision === 1);
      assert.ok(await dayCss.isDisabled(), "the blur reply keeps the original locked");
    }
    await releaseRenameNeighbour();
    const copy = await tokenState();
    assert.notEqual(copy.browsedVariable.id, widthId);
    assert.equal(copy.revision, 2);
    assert.ok(await cssAction("Add", "Night").isEnabled());
    await cssAction("Add", "Night").click();
    await nightCss.fill("45vw");
    await nightCss.press("Enter");
    await settled();
    assert.equal(await nightCss.inputValue(), "45vw");
    await browseForRename(widthId);
    assert.equal(await dayCss.inputValue(), cssReference.responsive);
    assert.equal(await nightCss.count(), 0, "the copy edit did not reach the original");
  }
  console.log("Direct and queued duplication guarded CSS until the copy opened and kept edits on their intended variables");

  const { initialOrder, movedOrder, groupedOrder } = JSON.parse(await readFile(join(work, "reorder-variables.json"), "utf8"));
  const collectionOrder = tab.getByRole("list", { name: "Collection order: Theme", exact: true });
  const allOrderControls = tab.locator(".variable-order");
  const reorderRows = () => collectionOrder.getByRole("listitem").evaluateAll(rows =>
    rows.map(row => [row.dataset.variableId, row.firstElementChild.textContent]));
  const move = (direction, name) => collectionOrder.getByRole("button", { name: `Move ${direction}: ${name}`, exact: true });
  const reorderRequests = () => tab.evaluate(() => window.variableReorderRequests);
  await openAddFixture("reorder-variables.fig");
  assert.equal(await allOrderControls.isVisible(), false, "no order controls without an opened variable");
  await browseForRename("960:3");
  assert.equal(await allOrderControls.isVisible(), false, "one variable cannot be reordered");
  await browseForRename("920:3");
  assert.equal(await allOrderControls.isVisible(), false, "library collection has no reorder controls");
  const reorderOnWorker = intent => tab.evaluate(intent => workspace.ask(workspace.worker, {
    op: "apply", visit: workspace.state.visit, revision: workspace.state.revision, requestId: crypto.randomUUID(),
    intent: { kind: "variableReorder", ...intent },
  }), intent);
  await assert.rejects(reorderOnWorker({ collectionId: "920:1", variableId: "920:3", index: 1 }), /read-only/);
  await select("Child");
  await browseForRename(widthId);
  assert.equal(await collectionOrder.count(), 1, "unfiltered local collection order is available");
  const originalOrderState = await tokenState(), originalOrderPicture = await snapshot();
  const last = initialOrder.at(-1)[1];
  assert.deepEqual(await reorderRows(), initialOrder);
  assert.ok(await move("up", "Brand").isDisabled());
  assert.ok(await move("down", last).isDisabled());
  await move("up", "Brand").evaluate(button => button.click());
  await move("down", last).evaluate(button => button.click());
  assert.equal((await reorderRequests()).length, 1, "boundary controls send no intent");
  await assert.rejects(reorderOnWorker({ collectionId: "910:1", variableId: widthId, index: -1 }), /invalid/);
  const unchanged = await reorderOnWorker({ collectionId: "910:1", variableId: widthId, index: 2 });
  assert.equal(unchanged.revision, 0, "an unchanged position does not advance history");
  assert.equal(unchanged.undo, null);
  assert.deepEqual(await reorderRows(), initialOrder);
  await filter.fill("CardWidth");
  assert.equal(await documentPicker.locator('option[value="910:5"]').count(), 0, "search filters the picker");
  await filter.fill("");
  assert.deepEqual(await reorderRows(), initialOrder, "clearing search restores the collection order");
  await move("up", "CardWidth").press("Enter");
  await settled();
  assert.deepEqual((await reorderRequests()).at(-1), {
    kind: "variableReorder", collectionId: "910:1", variableId: widthId, index: 1,
  });
  const reorderStep = "Reorder variables";
  const checkOrder = async (order, revision, undo, redo, browsedVariable = originalOrderState.browsedVariable) => {
    assert.deepEqual(await reorderRows(), order);
    assert.deepEqual(await tokenState(), { ...originalOrderState, revision, undo, redo, browsedVariable });
    assert.deepEqual(await snapshot(), { ...originalOrderPicture, revision });
    assert.equal(await widthBinding.getAttribute("value"), widthId);
  };
  await checkOrder(movedOrder, 1, reorderStep, null);
  await tab.keyboard.press("Control+z");
  await settled();
  await checkOrder(initialOrder, 2, null, reorderStep);
  await tab.keyboard.press("Control+Shift+z");
  await settled();
  await checkOrder(movedOrder, 3, reorderStep, null);
  for (let copy = 1; copy <= 2; copy++) {
    await reopenFig(copy);
    await select("Child");
    await browseForRename(widthId);
    await checkOrder(movedOrder, 0, null, null);
  }
  if (values["write-variable-reorder-visual"]) {
    await collectionOrder.evaluate(list => list.parentElement.scrollIntoView({ block: "center" }));
    await tab.screenshot({ path: values["write-variable-reorder-visual"] });
  }
  await tab.evaluate(async () => {
    await workspace.ask(workspace.worker, { op: "widgetMode", mode: "read" });
    await workspace.apply({ kind: "select", ids: [] });
  });
  assert.ok(await move("down", "CardWidth").isDisabled(), "read-only view cannot reorder");
  await openAddFixture("reorder-variables.fig");
  await browseForRename(widthId);
  const beforeStale = await reorderRequests();
  await delayRenameNeighbour();
  await tab.evaluate(() => { void workspace.apply({ kind: "variableRemove", variableId: "910:5" }); });
  await move("up", "CardWidth").click();
  assert.equal(await tab.evaluate(() => workspace.pendingEdits[0]?.variableReorder?.targetId), "910:5");
  await releaseRenameNeighbour();
  assert.deepEqual(await reorderRequests(), beforeStale, "a stale move is discarded instead of retargeted");
  assert.deepEqual(await reorderRows(), initialOrder.filter(([id]) => id !== "910:5"));
  assert.equal((await tokenState()).revision, 1, "only removal records an edit");
  console.log("Collection order matched pinned Core through keyboard reorder, undo, redo and two FIG reopens; library, singleton, boundaries, read-only and stale moves checked");

  await openAddFixture("reorder-variables.fig");
  const destination = tab.getByRole("combobox", { name: "Move to group", exact: true });
  const groupName = tab.getByRole("textbox", { name: "Group name", exact: true });
  const groupMove = tab.getByRole("button", { name: "Move", exact: true });
  const include = name => collectionOrder.getByRole("checkbox", { name: `Include in group move: ${name}`, exact: true });
  const requests = () => tab.evaluate(() => window.variableGroupRequests);
  assert.equal(await destination.count(), 0, "no group controls without an opened variable");
  await browseForRename("920:3");
  assert.equal(await destination.count(), 0, "library-owned variables cannot be moved");
  await select("Child");
  await browseForRename(widthId);
  assert.equal(await destination.count(), 1, "local group controls are available");
  const groupValuesAndBindings = () => tab.evaluate(() => {
    const { variableValues, variableBindings } = workspace.state;
    return [
      variableValues.map(({ id, modes }) => [id, modes.map(mode => [mode.id, mode.value, mode.alias?.id])]),
      variableBindings.map(({ field, boundVariableId }) => [field, boundVariableId]),
    ];
  });
  const originalGroupValuesAndBindings = await groupValuesAndBindings();
  const checkGroups = async (...args) => {
    await checkOrder(...args);
    assert.deepEqual(await groupValuesAndBindings(), originalGroupValuesAndBindings);
  };
  assert.ok(await include("CardWidth").isChecked(), "opening a variable selects it for grouping");
  await destination.selectOption({ label: "No group" });
  await include("CardWidth").uncheck();
  assert.ok(await groupMove.isDisabled(), "an empty selection cannot send a group move");
  await include("CardWidth").check();
  await destination.selectOption({ label: "New group…" });
  await groupName.fill(" / / ");
  assert.ok(await groupMove.isDisabled(), "a new path must have a nonempty segment");
  await groupName.press("Enter");
  assert.deepEqual(await requests(), [], "group refusals send no intent");
  await include("Accent").check();
  await groupName.fill(" Brand / / Primary ");
  await groupName.press("Enter");
  await settled();
  const groupStep = "Move variables to group";
  const groupedWidth = { ...originalOrderState.browsedVariable,
    name: "Brand/Primary/CardWidth", cssPlaceholder: "brand-primary-card-width" };
  assert.deepEqual(await requests(), [{ kind: "variableMoveToGroup", variableIds: [widthId, "910:5"], group: "Brand/Primary" }]);
  await checkGroups(groupedOrder, 1, groupStep, null, groupedWidth);
  await tab.keyboard.press("Control+z");
  await settled();
  await checkGroups(initialOrder, 2, null, groupStep);
  await tab.keyboard.press("Control+Shift+z");
  await settled();
  await checkGroups(groupedOrder, 3, groupStep, null, groupedWidth);
  for (let copy = 1; copy <= 2; copy++) {
    await reopenFig(copy);
    await select("Child");
    await browseForRename(widthId);
    await checkGroups(groupedOrder, 0, null, null, groupedWidth);
    assert.equal(await renameField.inputValue(), groupedWidth.name);
  }
  await destination.selectOption({ label: "Brand/Primary" });
  await include("Brand/Primary/Accent").check();
  if (values["write-variable-group-visual"]) {
    await destination.evaluate(control => control.closest("form").scrollIntoView({ block: "center" }));
    await tab.screenshot({ path: values["write-variable-group-visual"] });
  }
  await groupMove.click();
  await settled();
  await checkGroups(groupedOrder, 0, null, null, groupedWidth);
  await destination.selectOption({ label: "No group" });
  await groupMove.click();
  await settled();
  assert.deepEqual((await requests()).at(-1), { kind: "variableMoveToGroup", variableIds: [widthId, "910:5"], group: "" });
  await checkGroups(initialOrder, 1, groupStep, null);
  assert.equal(await destination.locator('option[value="path:Brand/Primary"]').count(), 0);
  await reopenFig(3);
  await select("Child");
  await browseForRename(widthId);
  await checkGroups(initialOrder, 0, null, null);
  await groupName.fill("Layout/Widths");
  await groupName.press("Enter");
  await settled();
  await browseForRename("910:5");
  await destination.selectOption({ label: "Layout/Widths" });
  await groupMove.click();
  await settled();
  assert.equal(await renameField.inputValue(), "Layout/Widths/Accent", "a single variable can join an existing group");
  await browseForRename(widthId);
  await renameField.fill("Layout / Widths/CardWidth");
  await renameField.press("Enter");
  await settled();
  await browseForRename("910:5");
  await destination.selectOption({ label: "Layout / Widths" });
  await groupMove.click();
  await settled();
  assert.equal(await renameField.inputValue(), "Layout / Widths/Accent", "an existing path preserves spaces around slashes");
  const afterSpacedMove = await tokenState();
  await groupMove.click();
  await settled();
  assert.deepEqual(await tokenState(), afterSpacedMove, "moving to the same spaced path is a no-op");
  console.log("Existing group paths preserve spaces around slashes; repeating the move records no history");
  await tab.evaluate(async () => {
    await workspace.ask(workspace.worker, { op: "widgetMode", mode: "read" });
    await workspace.apply({ kind: "select", ids: [] });
  });
  assert.ok(await destination.isDisabled(), "read-only view cannot move a variable");
  await openAddFixture("reorder-variables.fig");
  await select("Label");
  await browseForRename(widthId);
  const beforeDraft = await requests();
  await tab.evaluate(() => workspace.activeCanvas().focus());
  await tab.keyboard.press("Enter");
  await tab.waitForFunction(() => !!workspace.textSelection && !workspace.busy);
  assert.ok(await destination.isDisabled(), "an active text draft cannot move variables");
  assert.ok(await groupName.isDisabled());
  assert.ok(await include("CardWidth").isDisabled());
  assert.deepEqual(await requests(), beforeDraft);
  await tab.keyboard.press("Escape");
  await settled();
  assert.ok(await destination.isEnabled(), "ending the text draft restores grouping");
  console.log("Move to group matched pinned Core through batch move, keyboard history and retained FIG reopens; No group, no-op, empty, library, read-only and text draft checked");

  await openAddFixture("filter-variable-groups.fig");
  const groupFilter = tab.getByRole("combobox", { name: "Groups", exact: true });
  const groupOptions = () => groupFilter.locator("option").allTextContents();
  const chooseGroup = path => groupFilter.selectOption(path ? "path:" + path : "");
  const visibleNames = async () => (await reorderRows()).map(([, name]) => name);
  await browseForRename(widthId);
  assert.equal(await groupFilter.count(), 1, "local collection group filter is available");
  await browseForRename("");
  assert.equal(await groupFilter.count(), 0, "no collection is open");
  await browseForRename("960:3");
  assert.equal(await groupFilter.count(), 0, "ungrouped collection has no filter");
  await browseForRename("920:7");
  assert.equal(await groupFilter.count(), 0, "grouped library collection has no filter");
  await select("Child");
  await browseForRename(widthId);
  const beforeFiltering = await tokenState();
  const beforeFilterPicture = await snapshot();
  const beforeFilterValues = await groupValuesAndBindings();
  const allRows = await reorderRows();
  const beforeFilteringOrder = await tab.evaluate(() => workspace.state.variableCollections.find(c => c.id === "910:1").variableIds);
  const brandNames = ["Brand/Base", "Brand/Primary/Accent", "Brand/Primary/Spacing/CardWidth", "Brand/Secondary/Shown"];
  assert.deepEqual(await groupOptions(), [
    `All (${allRows.length})`, "Brand (4)", "Brand/Primary (2)", "Brand/Primary/Spacing (1)",
    "Brand/Secondary (1)", "Branding (1)",
  ]);
  await groupFilter.focus();
  await groupFilter.press("b");
  assert.equal(await groupFilter.inputValue(), "path:Brand");
  assert.deepEqual(await visibleNames(), brandNames, "parent includes nested rows, not Brand-like prefixes or root variables");
  assert.equal(await move("up", "Brand/Primary/Accent").count(), 1, "filtered reorder control is available");
  assert.ok(await move("up", "Brand/Primary/Accent").isEnabled(), "filtered rows can be reordered");
  await include("Brand/Base").check();
  await chooseGroup("Brand/Primary");
  assert.deepEqual(await visibleNames(), brandNames.slice(1, 3));
  await filter.fill("Accent");
  assert.deepEqual(await visibleNames(), [brandNames[1]], "search intersects the active group");
  assert.ok(await groupOptions().then(options => options.includes("Brand/Primary (2)")), "the count ignores search");
  await filter.fill("Title");
  assert.deepEqual(await visibleNames(), [], "a matching token outside the group is not shown");
  assert.ok(await tab.locator(".variable-group-empty").isVisible());
  assert.ok(await groupMove.isDisabled(), "hidden rows cannot be moved by a bulk action");
  await filter.fill("No such variable");
  assert.equal(await tab.getByText("No matching variables", { exact: true }).count(), 1,
    "an empty group and document search announce one result");
  await filter.fill("");
  await chooseGroup("");
  assert.deepEqual(await reorderRows(), allRows);
  assert.ok(await move("up", "Brand/Primary/Accent").isEnabled());
  assert.ok(!(await include("Brand/Base").isChecked()), "a hidden selection is not restored");
  assert.deepEqual(await tokenState(), beforeFiltering);
  assert.deepEqual(await snapshot(), beforeFilterPicture);
  assert.deepEqual(await groupValuesAndBindings(), beforeFilterValues);
  assert.equal(await widthBinding.getAttribute("value"), widthId);
  assert.deepEqual(await tab.evaluate(() => workspace.state.variableCollections.find(c => c.id === "910:1").variableIds),
    beforeFilteringOrder);
  await chooseGroup("Brand");
  await browseForRename("910:5");
  assert.equal(await groupFilter.inputValue(), "path:Brand", "browsing the same collection keeps its filter");
  await browseForRename("960:3");
  await browseForRename(widthId);
  assert.equal(await groupFilter.inputValue(), "", "switching collections clears the filter");
  await chooseGroup("Brand/Primary/Spacing");
  await renameField.fill("CardWidth");
  await renameField.press("Enter");
  await settled();
  assert.equal(await groupFilter.inputValue(), "", "renaming out of the last row clears the filter");
  assert.ok(!(await groupOptions()).includes("Brand/Primary/Spacing (1)"));
  await tab.keyboard.press("Control+z");
  await settled();
  assert.equal(await groupFilter.inputValue(), "", "undo restores the group, not the stale filter");
  await chooseGroup("Brand/Primary/Spacing");
  await tab.evaluate(() => workspace.activeCanvas().focus());
  await tab.keyboard.press("Control+Shift+z");
  await settled();
  assert.equal(await groupFilter.inputValue(), "", "redo clears the filter when its path disappears again");
  await tab.keyboard.press("Control+z");
  await settled();
  await chooseGroup("Brand/Primary/Spacing");
  await destination.selectOption({ label: "New group…" });
  await groupName.fill("Layout/Widths");
  await include("Brand/Primary/Spacing/CardWidth").check();
  await groupMove.click();
  await settled();
  assert.equal(await groupFilter.inputValue(), "path:Layout/Widths", "a group move follows the destination like the pinned panel");
  assert.deepEqual(await visibleNames(), ["Layout/Widths/CardWidth"]);
  await chooseGroup("Brand/Secondary");
  await tab.evaluate(() => workspace.apply({ kind: "variableRemove", variableId: "910:7" }));
  await settled();
  assert.equal(await groupFilter.inputValue(), "", "deleting the last group member clears the filter");
  assert.ok(!(await groupOptions()).includes("Brand/Secondary (1)"));
  await tab.evaluate(async () => {
    await workspace.ask(workspace.worker, { op: "widgetMode", mode: "read" });
    await workspace.apply({ kind: "select", ids: [] });
  });
  await chooseGroup("Brand/Primary");
  assert.deepEqual(await visibleNames(), ["Brand/Primary/Accent"], "read-only views can filter local collections");
  assert.ok(await destination.isDisabled(), "filtering does not grant write access");
  if (values["write-variable-group-filter-visual"]) {
    await openAddFixture("filter-variable-groups.fig");
    await select("Child");
    await browseForRename(widthId);
    await chooseGroup("Brand/Primary");
    await groupFilter.evaluate(control => control.closest(".variable-order").scrollIntoView({ block: "center" }));
    await tab.screenshot({ path: values["write-variable-group-filter-visual"] });
  }
  console.log("Group filter checked parent and nested counts, search, layer and binding preservation, collection reset, live edits, history, library and read-only controls");

  const [beforeFiltered, afterGroup, afterSearch] =
    JSON.parse(await readFile(join(work, "reorder-filtered-variables.json"), "utf8"));
  const accentName = "Brand/Primary/Accent", widthName = "Brand/Primary/Spacing/CardWidth";
  const shownName = "Brand/Secondary/Shown";
  await openAddFixture("reorder-filtered-variables.fig");
  await browseForRename("920:7");
  await filter.fill("Brand");
  assert.equal(await allOrderControls.isVisible(), false, "search does not expose library reorder");
  await filter.fill("");
  await select("Child");
  await browseForRename(widthId);
  const filteredState = await tokenState(), filteredPicture = await snapshot();
  const filteredValues = await groupValuesAndBindings();
  const checkFilteredOrder = async (order, revision, undo, redo) => {
    await filter.fill("");
    await chooseGroup("");
    assert.deepEqual(await reorderRows(), order, "all slots match the pinned token model");
    assert.deepEqual(await tokenState(), { ...filteredState, revision, undo, redo });
    assert.deepEqual(await snapshot(), { ...filteredPicture, revision });
    assert.deepEqual(await groupValuesAndBindings(), filteredValues);
  };
  await checkFilteredOrder(beforeFiltered, 0, null, null);
  await chooseGroup("Brand");
  const beforeFilteredRequests = await reorderRequests();
  for (const button of [move("up", "Brand/Base"), move("down", shownName)]) {
    assert.ok(await button.isDisabled(), "only visible rows count toward move boundaries");
    await button.evaluate(element => element.click());
  }
  assert.deepEqual(await reorderRequests(), beforeFilteredRequests);
  await move("up", shownName).press("Enter");
  await settled();
  assert.deepEqual(await visibleNames(), ["Brand/Base", accentName, shownName, widthName]);
  await checkFilteredOrder(afterGroup, 1, reorderStep, null);
  await chooseGroup("Brand");
  await filter.fill("Primary");
  assert.deepEqual(await visibleNames(), [accentName, widthName]);
  await move("down", accentName).click();
  await settled();
  assert.deepEqual(await visibleNames(), [widthName, accentName]);
  assert.deepEqual((await reorderRequests()).slice(beforeFilteredRequests.length), [
    { kind: "variableReorder", collectionId: "910:1", variableId: "910:10", index: 2, swap: true },
    { kind: "variableReorder", collectionId: "910:1", variableId: "910:5", index: 6, swap: true },
  ]);
  if (values["write-variable-filtered-reorder-visual"]) {
    await groupFilter.evaluate(control => control.closest(".variable-order").scrollIntoView({ block: "center" }));
    await tab.screenshot({ path: values["write-variable-filtered-reorder-visual"] });
  }
  await checkFilteredOrder(afterSearch, 2, reorderStep, null);
  for (const [key, order, revision, undo, redo] of [
    ["Control+z", afterGroup, 3, reorderStep, reorderStep],
    ["Control+z", beforeFiltered, 4, null, reorderStep],
    ["Control+Shift+z", afterGroup, 5, reorderStep, reorderStep],
    ["Control+Shift+z", afterSearch, 6, reorderStep, null],
  ]) {
    await tab.evaluate(() => workspace.activeCanvas().focus());
    await tab.keyboard.press(key);
    await settled();
    await checkFilteredOrder(order, revision, undo, redo);
  }
  for (let copy = 1; copy <= 2; copy++) {
    await reopenFig(copy);
    await select("Child");
    await browseForRename(widthId);
    await checkFilteredOrder(afterSearch, 0, null, null);
  }
  await filter.fill("Primary");
  assert.deepEqual(await visibleNames(), [widthName, accentName], "search filters collection order even with All groups");
  assert.ok(await move("down", widthName).isEnabled());
  const beforeRefusedMoves = await reorderRequests();
  await chooseGroup("Brand");
  await filter.fill("Accent");
  assert.deepEqual(await visibleNames(), [accentName]);
  for (const direction of ["up", "down"]) {
    assert.ok(await move(direction, accentName).isDisabled(), "a sole result cannot cross hidden rows");
    await move(direction, accentName).evaluate(button => button.click());
  }
  await filter.fill("No such variable");
  assert.deepEqual(await visibleNames(), []);
  assert.equal(await collectionOrder.getByRole("button").count(), 0);
  await filter.fill("Primary");
  await select("Label");
  await tab.evaluate(() => workspace.activeCanvas().focus());
  await tab.keyboard.press("Enter");
  await tab.waitForFunction(() => !!workspace.textSelection && !workspace.busy);
  assert.ok(await move("down", widthName).isDisabled(), "an active text draft cannot reorder");
  await move("down", widthName).evaluate(button => button.click());
  await tab.keyboard.press("Escape");
  await settled();
  assert.ok(await move("down", widthName).isEnabled(), "ending the draft restores reorder");
  await tab.evaluate(async () => {
    await workspace.ask(workspace.worker, { op: "widgetMode", mode: "read" });
    await workspace.apply({ kind: "select", ids: [] });
  });
  assert.ok(await move("down", widthName).isDisabled(), "a read-only view cannot reorder filtered rows");
  await move("down", widthName).evaluate(button => button.click());
  assert.deepEqual(await reorderRequests(), beforeRefusedMoves, "blocked moves send no reorder intent");
  console.log("Filtered collection swaps matched pinned slots through group, group and search, undo, redo and two FIG reopens; search-only, boundaries, empty, library, read-only and text draft checked");

  await openAddFixture("reorder-filtered-variables.fig");
  await select("Child");
  await browseForRename(widthId);
  const typeDisclosure = tab.locator(".variable-type-filter summary");
  assert.equal(await typeDisclosure.count(), 1, "local collection type filter is available");
  await typeDisclosure.press("Enter");
  const types = tab.locator(".variable-type-filter");
  const typeChoice = name => types.getByRole("checkbox", { name, exact: true });
  const chooseType = (name, checked = true) => typeChoice(name).setChecked(checked);
  const allTypes = types.getByRole("button", { name: "All types", exact: true });
  assert.deepEqual(await types.locator("label").allTextContents(), ["Color", "Number", "Text", "Boolean", "Easing", "Timing"]);
  const { numbers, afterNumberReorder, afterCombinedReorder } =
    JSON.parse(await readFile(join(work, "type-filter-reorder.json"), "utf8"));
  const beforeTypeFiltering = await tokenState();
  const typePicture = await snapshot(), typeValues = await groupValuesAndBindings();
  const beforeTypeMoves = await reorderRequests();
  const clearTypes = async () => {
    if (!(await types.evaluate(control => control.open))) await typeDisclosure.press("Enter");
    if (await allTypes.isEnabled()) await allTypes.click();
  };
  await include(accentName).check();
  await chooseType("Number");
  assert.deepEqual(await reorderRows(), numbers);
  await chooseGroup("Brand");
  assert.deepEqual(await visibleNames(), [widthName]);
  await filter.fill("Accent");
  assert.deepEqual(await visibleNames(), [], "type intersects group and search");
  assert.equal(await tab.getByText("No matching variables", { exact: true }).count(), 1);
  assert.ok(await groupMove.isDisabled(), "type-hidden rows cannot be moved by a bulk action");
  await chooseType("Color");
  assert.deepEqual(await visibleNames(), [accentName], "checked types form a union");
  assert.ok(!(await include(accentName).isChecked()), "type-hidden selections are not restored");
  for (const direction of ["up", "down"]) {
    assert.ok(await move(direction, accentName).isDisabled());
    await move(direction, accentName).evaluate(button => button.click());
  }
  assert.deepEqual(await reorderRequests(), beforeTypeMoves);
  await filter.fill("");
  await chooseGroup("");
  await clearTypes();
  assert.deepEqual(await reorderRows(), beforeFiltered);
  assert.deepEqual(await tokenState(), beforeTypeFiltering);
  assert.deepEqual(await snapshot(), typePicture);
  assert.deepEqual(await groupValuesAndBindings(), typeValues);

  await chooseType("Number");
  await move("down", widthName).click();
  await settled();
  assert.deepEqual(await visibleNames(), [numbers[1][1], widthName, numbers[2][1]]);
  await clearTypes();
  assert.deepEqual(await reorderRows(), afterNumberReorder);
  await chooseType("Number");
  await chooseType("Color");
  await chooseGroup("Brand");
  await filter.fill("Primary");
  assert.deepEqual(await visibleNames(), [accentName, widthName]);
  await move("up", widthName).press("Enter");
  await settled();
  assert.deepEqual(await visibleNames(), [widthName, accentName]);
  assert.deepEqual((await reorderRequests()).slice(beforeTypeMoves.length), [
    { kind: "variableReorder", collectionId: "910:1", variableId: widthId, index: 5, swap: true },
    { kind: "variableReorder", collectionId: "910:1", variableId: widthId, index: 1, swap: true },
  ]);
  if (values["write-variable-type-filter-visual"]) {
    await types.evaluate(control => control.scrollIntoView({ block: "center" }));
    await tab.screenshot({ path: values["write-variable-type-filter-visual"] });
  }
  const checkTypeOrder = async (order, revision, undo, redo) => {
    await filter.fill("");
    await chooseGroup("");
    await clearTypes();
    assert.deepEqual(await reorderRows(), order, "the full order matches the pinned slot swap");
    assert.deepEqual(await tokenState(), { ...beforeTypeFiltering, revision, undo, redo });
    assert.deepEqual(await snapshot(), { ...typePicture, revision });
    assert.deepEqual(await groupValuesAndBindings(), typeValues);
  };
  await checkTypeOrder(afterCombinedReorder, 2, reorderStep, null);
  for (const [key, order, revision, undo, redo] of [
    ["Control+z", afterNumberReorder, 3, reorderStep, reorderStep],
    ["Control+z", beforeFiltered, 4, null, reorderStep],
    ["Control+Shift+z", afterNumberReorder, 5, reorderStep, reorderStep],
    ["Control+Shift+z", afterCombinedReorder, 6, reorderStep, null],
  ]) {
    await tab.evaluate(() => workspace.activeCanvas().focus());
    await tab.keyboard.press(key);
    await settled();
    await checkTypeOrder(order, revision, undo, redo);
  }
  await reopenFig(1);
  await select("Child");
  await browseForRename(widthId);
  await checkTypeOrder(afterCombinedReorder, 0, null, null);
  await chooseType("Boolean");
  await browseForRename("960:3");
  assert.ok(await typeChoice("Boolean").isChecked(), "an absent type is still offered across collections");
  assert.ok(await tab.locator(".variable-group-empty").isVisible());
  await browseForRename("920:7");
  assert.ok(!(await types.isVisible()), "library collections have no local collection list to filter");
  assert.ok(!(await allOrderControls.isVisible()));
  await browseForRename(widthId);
  assert.ok(await typeChoice("Boolean").isChecked(), "returning from a library keeps the filter");
  await tab.evaluate(() => workspace.apply({ kind: "variableRemove", variableId: "910:7" }));
  await settled();
  assert.ok(await typeChoice("Boolean").isChecked(), "deleting the last member keeps the type selected");
  assert.deepEqual(await visibleNames(), []);
  await variableType("Theme").selectOption("BOOLEAN");
  await addVariable("Theme").click();
  await settled();
  assert.ok(await allTypes.isDisabled(), "adding a variable clears the filter");
  assert.ok((await visibleNames()).includes((await tokenState()).browsedVariable.name));
  await chooseType("Boolean");
  await duplicateVariable.click();
  await settled();
  assert.ok(await typeChoice("Boolean").isChecked(), "duplicating a variable keeps the filter");
  assert.equal((await visibleNames()).length, 2);
  await tab.evaluate(async () => {
    await workspace.ask(workspace.worker, { op: "widgetMode", mode: "read" });
    await workspace.apply({ kind: "select", ids: [] });
  });
  const beforeReadOnly = await reorderRequests();
  await chooseType("Number");
  await chooseType("Boolean", false);
  assert.equal((await visibleNames()).length, numbers.length, "read-only views can filter local collections");
  assert.ok(await move("down", widthName).isDisabled());
  await move("down", widthName).evaluate(button => button.click());
  assert.deepEqual(await reorderRequests(), beforeReadOnly, "a read-only filter does not grant write access");
  await browseForRename("");
  assert.ok(!(await types.isVisible()), "no type filter without an open collection");
  console.log("Type filter checked six options, multiselect, group and search intersection, hidden selection, pinned reorder slots, history, FIG reopen, live variable edits, library and read-only controls");

  await openAddFixture("rename-variables.fig");
  await browseForRename(coreRename.id);
  await renameField.fill("Saved draft");
  await tab.evaluate(() => workspace.command("saveCopy"));
  await settled();
  assert.equal(await renameField.inputValue(), "Saved draft", "Save Copy commits the focused variable name");
  await tab.evaluate(async () => {
    const { keys, getCopy } = await import("/copies.mjs");
    if (workspace.state.dirty) throw Error("Save Copy did not acknowledge the focused rename");
    const copy = await getCopy((await keys()).at(-1));
    await workspace.command("closeTab");
    await workspace.open(copy);
  });
  await browseForRename(coreRename.id);
  assert.equal(await renameField.inputValue(), "Saved draft", "Saved copy preserves the focused rename");
  await renameField.fill("Closing draft");
  await tab.evaluate(() => workspace.command("closeTab"));
  await settled();
  assert.equal(await tab.evaluate(() => workspace.pendingClose?.id === workspace.active && workspace.state.dirty),
    true, "Close Tab warns about the focused rename on an otherwise clean document");
  assert.equal((await tokenState()).browsedVariable.name, "Closing draft");
  await tab.evaluate(() => workspace.resolveClose("cancel"));
  console.log("Save Copy and Close Tab committed the focused variable name");

  await select("Child");
  const label = await layer("Label");
  const labelPoint = await tab.evaluate(({ x, y, width, height }) => {
    const pane = workspace.panes[workspace.state.activePane ?? 0];
    const rect = pane.canvas.getBoundingClientRect();
    return { x: rect.left + pane.left + (x + width / 2) * pane.scale,
      y: rect.top + pane.top + (y + height / 2) * pane.scale };
  }, label);
  await renameField.fill("Canvas draft");
  await tab.mouse.click(labelPoint.x, labelPoint.y);
  await settled();
  const canvasRename = await tokenState();
  assert.equal(canvasRename.browsedVariable.name, "Canvas draft", "canvas click commits the focused rename");
  assert.deepEqual(canvasRename.selection, [label.id], "canvas click selects the layer after the rename");
  console.log("Canvas click committed the focused variable name and selected the clicked layer");

  await tab.evaluate(async () => workspace.open(new File([await (await fetch("/values.fig")).arrayBuffer()], "Original.fig")));
  await select("Child");
  const labels = await tab.locator(".variable-values span").allTextContents();
  assert.deepEqual(labels, ["Accent", "CardWidth", "Shown", "Brand"].flatMap(name =>
    ["Day", "Night"].map(mode => `Theme / ${name} / ${mode}${name === "CardWidth" ? " (px)" : ""}`)));
  const alias = await field("Accent", "Night");
  assert.equal(await (await field("Accent", "Night", "select")).count(), 1, "alias retarget control");
  assert.equal(await alias.locator("option:checked").textContent(), "Theme / Brand");
  assert.equal(await (await field("Brand", "Night")).inputValue(), "#0000FF");
  const start = await snapshot();
  assert.deepEqual([start.child, start.sibling, start.childWidth], ["0,0,255", "0,0,255", 32]);
  report("Opened", start);

  await type("Brand", "Night", "nonsense");
  assert.equal(await (await field("Brand", "Night")).inputValue(), "#0000FF");
  await type("CardWidth", "Night", "");
  assert.equal(await (await field("CardWidth", "Night")).inputValue(), "32");
  assert.deepEqual(await snapshot(), start);
  console.log("Malformed color and empty number restored; revision and picture unchanged");
  await type("CardWidth", "Night", "1e39");
  assert.equal(await (await field("CardWidth", "Night")).inputValue(), "32");
  assert.deepEqual(await snapshot(), start);
  console.log("Refused number restored; revision and picture unchanged");

  // Tab leaves one value for the next while the first is still being applied.
  await (await field("CardWidth", "Day")).fill("40");
  await tab.keyboard.press("Tab");
  await tab.keyboard.press("ControlOrMeta+a");
  await tab.keyboard.type("48");
  await tab.keyboard.press("Tab");
  await settled();
  const tabbed = await snapshot();
  assert.deepEqual([await (await field("CardWidth", "Day")).inputValue(),
    await (await field("CardWidth", "Night")).inputValue(), tabbed.childWidth, tabbed.revision],
    ["40", "48", 48, start.revision + 2]);
  console.log("Tab across CardWidth Day and Night committed both");
  await history("undo");
  await history("undo");
  const base = (await snapshot()).revision;

  await type("Brand", "Night", "#00ff00");
  const alias1 = await snapshot();
  assert.deepEqual([alias1.child, alias1.sibling, alias1.revision], ["0,255,0", "0,255,0", base + 1]);
  report("Brand Night #00FF00", alias1);
  await type("Brand", "Day", "#ffff00");
  const other = await snapshot();
  assert.deepEqual([other.child, other.revision], ["0,255,0", base + 2]);
  report("Brand Day #FFFF00", other);
  await type("CardWidth", "Night", "56");
  const wide = await snapshot();
  assert.deepEqual([wide.childWidth, wide.wide], [56, "0,255,0"]);
  report("CardWidth Night 56", wide);
  await (await field("Shown", "Night")).click();
  await settled();
  const hidden = await snapshot();
  assert.equal(hidden.child, "255,255,255");
  report("Shown Night off", hidden);
  for (let i = 0; i < 4; i++) await history("undo");
  const undone = await snapshot();
  assert.deepEqual({ ...undone, revision: 0 }, { ...start, revision: 0 });
  assert.deepEqual([await (await field("Brand", "Night")).inputValue(),
    await (await field("Brand", "Day")).inputValue()], ["#0000FF", "#FF0000"]);
  report("Undo x4", undone);
  for (let i = 0; i < 4; i++) await history("redo");
  assert.deepEqual({ ...await snapshot(), revision: 0 }, { ...hidden, revision: 0 });
  console.log("Redo x4 restored the edited picture");
  await history("undo");

  await (await field("CardWidth", "Night")).fill("64");
  const { x, y, width, height } = await tab.locator("canvas").first().boundingBox();
  await tab.mouse.click(x + width / 4, y + height / 4);
  await settled();
  assert.deepEqual(await tab.evaluate(() => window.workspace.state.selection), []);
  assert.equal((await snapshot()).childWidth, 64);
  await history("undo");
  assert.equal((await snapshot()).childWidth, 56);
  console.log("A canvas click while typing committed the value and cleared the selection");

  await select("Child");
  await (await field("CardWidth", "Night")).fill("64");
  await tab.evaluate(() => window.workspace.command("saveCopy"));
  await settled();
  assert.equal((await snapshot()).childWidth, 64, "Save commits the value being typed");
  await history("undo");
  console.log("Save while typing committed the value");

  await select("Sibling");
  assert.deepEqual(await tab.locator(".variable-values span").allTextContents(),
    ["Brand", "Radius"].flatMap(name => ["Day", "Night"].map(mode => `Theme / ${name} / ${mode}${name === "Radius" ? " (px)" : ""}`)));
  console.log("A variable bound outside the binding menu has value inputs");

  await select("Fixed");
  const locked = await field("Locked", "Default");
  assert.deepEqual([await locked.isDisabled(), await locked.inputValue()], [true, "#808080"]);
  console.log("Library variable shown read-only");

  await select("Label");
  const beforeText = await snapshot();
  await type("Title", "Day", "Longer\ntitle");
  const retitled = await snapshot();
  assert.ok(retitled.labelWidth > beforeText.labelWidth, "bound text reflows");
  report("Title Day edited", retitled);
  await history("undo");
  assert.equal((await snapshot()).labelWidth, beforeText.labelWidth);
  await history("redo");

  await tab.evaluate(async () => {
    const { workspace } = window;
    const { data } = await workspace.ask(workspace.worker,
      { op: "save", visit: workspace.state.visit, revision: workspace.state.revision });
    await workspace.open(new File([data], "Reopened.fig"));
  });
  await select("Child");
  const reopened = await snapshot();
  assert.deepEqual([reopened.child, reopened.sibling, reopened.childWidth, reopened.labelWidth, reopened.revision],
    ["0,255,0", "0,255,0", 56, retitled.labelWidth, 0]);
  assert.equal(await (await field("Brand", "Night")).inputValue(), "#00FF00");
  assert.equal(await (await field("Brand", "Day")).inputValue(), "#FFFF00");
  assert.equal(await (await field("CardWidth", "Night")).inputValue(), "56");
  await select("Label");
  assert.equal(await (await field("Title", "Day")).inputValue(), "Longer\ntitle");
  report("Saved and reopened", reopened);

  await select("Library alias");
  assert.equal(await (await field("Locked alias", "Default", "select")).isDisabled(), true);
  assert.equal(await (await field("Locked alias", "Default", "button")).isDisabled(), true);
  await select("Unresolved");
  assert.equal(await (await field("Broken", "Day", "button")).isDisabled(), true);
  assert.equal(await (await field("Broken", "Day", "select")).isEnabled(), true);

  await select("Child");
  const night = await field("Accent", "Night", "select");
  const candidates = await night.locator("option:enabled").allTextContents();
  assert.ok(candidates.includes("Theme / Alternate"));
  assert.ok(!candidates.some(name => ["Theme / Accent", "Theme / Dependent", "Theme / CardWidth"].includes(name)),
    "exclude self, a variable that points back in another mode, and mismatched types");
  await night.selectOption({ label: "Theme / Alternate" });
  await settled();
  const retargeted = await snapshot();
  assert.deepEqual([retargeted.child, retargeted.sibling, retargeted.revision], ["0,255,255", "0,255,0", 1]);
  report("Retargeted Accent Night to Alternate", retargeted);
  await history("undo");
  assert.equal((await snapshot()).child, "0,255,0");
  assert.equal(await night.locator("option:checked").textContent(), "Theme / Brand");
  await history("redo");
  assert.equal((await snapshot()).child, retargeted.child);
  assert.equal(await night.locator("option:checked").textContent(), "Theme / Alternate");

  await (await field("Accent", "Day", "button")).click();
  await settled();
  const detached = await snapshot();
  assert.equal(detached.child, retargeted.child, "detaching Day does not change the Night canvas");
  assert.equal(await (await field("Accent", "Day", "input")).inputValue(), "#FFFF00", "detach stores the Day literal");
  await history("undo");
  assert.equal(await (await field("Accent", "Day", "select")).locator("option:checked").textContent(), "Theme / Brand");
  await history("redo");
  assert.equal(await (await field("Accent", "Day", "input")).inputValue(), "#FFFF00");
  if (values["write-visual"]) await tab.screenshot({ path: values["write-visual"] });
  await select("Sibling");
  await type("Brand", "Day", "#ff0000");
  await tab.evaluate(() => {
    const { workspace } = window;
    return workspace.apply({ kind: "variableMode", id: workspace.state.rows.find(row => row.name === "Parent").id,
      collectionId: "910:1", modeId: "910:2" });
  });
  const day = await snapshot();
  assert.deepEqual([day.child, day.sibling], ["255,255,0", "255,0,0"]);
  report("Detached Accent Day remains yellow after Brand Day changes and the canvas switches to Day", day);
  await tab.evaluate(async () => {
    const { workspace } = window;
    const { data } = await workspace.ask(workspace.worker,
      { op: "save", visit: workspace.state.visit, revision: workspace.state.revision });
    await workspace.open(new File([data], "Aliases reopened.fig"));
  });
  await select("Child");
  const aliasesReopened = await snapshot();
  assert.deepEqual([aliasesReopened.child, aliasesReopened.sibling,
    await (await field("Accent", "Day", "input")).inputValue(),
    await (await field("Accent", "Night", "select")).locator("option:checked").textContent()],
    ["255,255,0", "255,0,0", "#FFFF00", "Theme / Alternate"], "alias changes survive FIG reopen");
  console.log("Alias retarget and detach survived undo, redo and FIG reopen; library and invalid targets stayed unavailable");
  await (await field("Accent", "Night", "select")).evaluate(select => {
    const detach = select.nextElementSibling;
    select.value = [...select.options].find(option => option.text === "Theme / Brand").value;
    select.dispatchEvent(new Event("change", { bubbles: true }));
    detach.click();
  });
  await settled();
  assert.equal(await (await field("Accent", "Night", "input")).inputValue(), "#00FF00",
    "queued detach sees the newly retargeted alias");
  console.log("A detach queued behind retargeting used the newly selected target");

  await select("Formula");
  const dayFormula = formula("Computed width", "Day");
  assert.equal(await dayFormula.count(), 1, "formula edit control");
  const originalSource = await dayFormula.inputValue();
  assert.equal(originalSource, "{CardWidth} - 8");
  assert.equal(await (await field("CardWidth", "Day")).inputValue(), "24", "formula operand is reachable");
  const beforeFormula = await formulaSnapshot();
  assert.deepEqual([beforeFormula.width, beforeFormula.pixel], [16, "255,255,255"]);
  for (const invalid of ["", "1 +", "{Computed width} + 1", "true and false", "{No such variable} + 1", "1e308 * 1e308"]) {
    await typeFormula(dayFormula, invalid);
    assert.equal(await tab.locator("output.error").textContent(), "The formula could not be applied.");
    assert.equal(await dayFormula.inputValue(), originalSource);
    assert.deepEqual(await formulaSnapshot(), beforeFormula, `refused formula: ${JSON.stringify(invalid)}`);
  }
  console.log("Empty, malformed, cyclic, wrong-type, missing-reference and non-finite formulas left revision, history, width and pixels unchanged");
  await dayFormula.fill("{CardWidth} + 6");
  await dayFormula.press("Enter");
  await settled();
  const editedFormula = await formulaSnapshot();
  assert.deepEqual([editedFormula.width, editedFormula.pixel, editedFormula.revision],
    [30, "255,0,0", beforeFormula.revision + 1]);
  await history("undo");
  assert.deepEqual([(await formulaSnapshot()).width, (await formulaSnapshot()).pixel, await dayFormula.inputValue()],
    [16, "255,255,255", originalSource]);
  await history("redo");
  assert.deepEqual([(await formulaSnapshot()).width, (await formulaSnapshot()).pixel, await dayFormula.inputValue()],
    [30, "255,0,0", "{CardWidth} + 6"]);

  const nightFormula = formula("Computed width", "Night");
  await tab.getByRole("combobox", { name: "Edit formula", exact: true })
    .selectOption({ label: "Theme / Computed width / Night" });
  assert.equal(await nightFormula.inputValue(), "20");
  await typeFormula(nightFormula, "{CardWidth} + 4");
  assert.equal(await nightFormula.inputValue(), "{CardWidth} + 4");
  assert.equal((await formulaSnapshot()).width, 30, "editing Night leaves visible Day mode unchanged");
  await typeFormula(nightFormula, "22");
  assert.equal(await nightFormula.count(), 0);
  assert.equal(await (await field("Computed width", "Night", "input")).inputValue(), "22");
  await history("undo");
  assert.equal(await nightFormula.inputValue(), "{CardWidth} + 4");
  const beforeQueue = await formulaSnapshot();
  await dayFormula.evaluate(day => {
    const night = day.parentElement.nextElementSibling.querySelector(".variable-formula");
    for (const [input, value] of [[day, "1 +"], [night, "{CardWidth} + 5"]]) {
      input.value = value;
      input.dispatchEvent(new Event("change", { bubbles: true }));
    }
  });
  await settled();
  assert.deepEqual([await dayFormula.inputValue(), await nightFormula.inputValue(), (await formulaSnapshot()).revision],
    ["{CardWidth} + 6", "{CardWidth} + 5", beforeQueue.revision + 1], "a refused formula does not discard the next queued edit");
  console.log("A refused formula did not discard the next queued edit");
  await history("undo");
  assert.equal(await nightFormula.inputValue(), "{CardWidth} + 4");
  await select("Library alias");
  assert.equal(await formula("Locked width", "Default", "Library").isDisabled(), true);
  const lockedFormula = await formulaSnapshot();
  await assert.rejects(tab.evaluate(() => {
    const { workspace } = window;
    const { id, modes: [{ id: modeId }] } = workspace.state.variableValues.find(variable => variable.name === "Locked width");
    return workspace.ask(workspace.worker, {
      op: "apply", visit: workspace.state.visit, revision: workspace.state.revision,
      requestId: crypto.randomUUID(),
      intent: { kind: "variableValue", id, modeId, value: { formulaSource: "10 + 1" } },
    });
  }), /read-only/);
  assert.deepEqual(await formulaSnapshot(), lockedFormula);
  console.log("A literal became a formula and back; the library formula stayed disabled");
  await tab.evaluate(async () => {
    const { workspace } = window;
    const { data } = await workspace.ask(workspace.worker,
      { op: "save", visit: workspace.state.visit, revision: workspace.state.revision });
    await workspace.open(new File([data], "Formulas reopened.fig"));
  });
  await select("Formula");
  const reopenedFormula = await formulaSnapshot();
  assert.deepEqual([reopenedFormula.width, reopenedFormula.pixel, reopenedFormula.revision,
    await dayFormula.inputValue(), await nightFormula.inputValue()],
    [30, "255,0,0", 0, "{CardWidth} + 6", "{CardWidth} + 4"]);
  console.log("Formula edits survived undo, redo and FIG reopen: width 16 → 30, sampled pixel white → red");
  if (values["write-formula-visual"]) {
    await dayFormula.scrollIntoViewIfNeeded();
    await tab.screenshot({ path: values["write-formula-visual"] });
  }
  const search = tab.getByRole("searchbox", { name: "Find document variables" });
  const picker = tab.getByRole("combobox", { name: "Document variable", exact: true });
  const choose = async (query, label) => {
    await search.fill(query);
    await picker.selectOption({ label });
    await settled();
  };
  await tab.evaluate(() => window.workspace.apply({ kind: "select", ids: [] }));
  assert.equal(await search.count(), 1, "document-variable search without a selected layer");
  assert.ok(await search.isVisible());
  assert.equal(await dayFormula.count(), 0, "no selected-layer value controls without a layer");
  await search.fill("unmatched variable");
  assert.ok(await tab.getByText("No matching variables", { exact: true }).isVisible());
  assert.deepEqual(await picker.locator("option").allTextContents(), ["Selected layer variables"]);

  await choose("theme / computed", "Theme / Computed width");
  assert.equal(await dayFormula.count(), 1, "unreached variable editor without a selected layer");
  assert.equal(await dayFormula.inputValue(), "{CardWidth} + 6");
  const baseDocument = await formulaSnapshot();
  await typeFormula(dayFormula, "{Computed width} + 1");
  assert.equal(await dayFormula.inputValue(), "{CardWidth} + 6");
  assert.deepEqual(await formulaSnapshot(), baseDocument, "refused document variable formula stayed unchanged");
  await typeFormula(dayFormula, "{CardWidth} + 11");
  assert.equal((await formulaSnapshot()).width, 35, "editing with no selected layer updates bound width");

  await select("Fixed");
  assert.deepEqual(await tab.evaluate(() => window.workspace.state.selection), [(await layer("Fixed")).id]);
  await typeFormula(dayFormula, "{CardWidth} + 16");
  const editedDocument = await formulaSnapshot();
  assert.deepEqual([editedDocument.width, editedDocument.pixel, editedDocument.revision],
    [40, "255,0,0", baseDocument.revision + 2], "editing a variable not reached by Fixed updates its bound layer");
  await history("undo");
  assert.equal(await dayFormula.inputValue(), "{CardWidth} + 11");
  assert.equal((await formulaSnapshot()).width, 35);
  await history("redo");
  assert.equal(await dayFormula.inputValue(), "{CardWidth} + 16");
  assert.equal((await formulaSnapshot()).width, 40);

  await choose("library", "Library / Locked width");
  assert.ok(await formula("Locked width", "Default", "Library").isDisabled());
  await choose("theme / dependent", "Theme / Dependent");
  const documentAlias = tab.getByRole("combobox", { name: "Retarget alias: Theme / Dependent / Day" });
  await documentAlias.selectOption({ label: "Theme / Alternate" });
  await settled();
  assert.equal(await documentAlias.locator("option:checked").textContent(), "Theme / Alternate");
  await tab.getByRole("button", { name: "Detach alias: Theme / Dependent / Day" }).click();
  await settled();
  const documentColor = tab.getByRole("textbox", { name: "Theme / Dependent / Day", exact: true });
  await documentColor.fill("#112233");
  await documentColor.blur();
  await settled();
  assert.equal(await documentColor.inputValue(), "#112233");
  await picker.selectOption({ label: "Selected layer variables" });
  await settled();
  assert.ok(await tab.getByRole("textbox", { name: "Library / Locked / Default" }).isDisabled());
  await tab.evaluate(async () => {
    const { workspace } = window;
    const { data } = await workspace.ask(workspace.worker,
      { op: "save", visit: workspace.state.visit, revision: workspace.state.revision });
    await workspace.open(new File([data], "Document variables reopened.fig"));
  });
  assert.equal(await search.inputValue(), "");
  await choose("dependent", "Theme / Dependent");
  assert.equal(await documentColor.inputValue(), "#112233");
  await select("Fixed");
  await choose("computed width", "Theme / Computed width");
  const savedDocument = await formulaSnapshot();
  assert.deepEqual([await dayFormula.inputValue(), savedDocument.width, savedDocument.pixel],
    ["{CardWidth} + 16", 40, "255,0,0"]);
  if (values["write-document-variable-visual"]) {
    await dayFormula.scrollIntoViewIfNeeded();
    await tab.screenshot({ path: values["write-document-variable-visual"] });
  }
  await search.fill("Duration");
  assert.equal(await picker.locator("option", { hasText: "Theme / Duration" }).count(), 1, "timing in document catalog");
  await choose("Duration", "Theme / Duration");
  const duration = tab.getByRole("spinbutton", { name: "Theme / Duration / Day (ms)" });
  const stored = () => tab.evaluate(() => window.workspace.state.browsedVariable.modes.map(mode => mode.value));
  const commit = async (input, text) => {
    await input.fill(text);
    await input.press("Enter");
    await settled();
  };
  assert.equal(await duration.inputValue(), "150");
  assert.equal(await tab.locator(".variable-formula-menu").isVisible(), false);
  const beforeTiming = await formulaSnapshot();
  await duration.fill("500");
  await duration.press("Escape");
  assert.equal(await duration.inputValue(), "150");
  for (const invalid of ["-1", "", "1e50"]) {
    await commit(duration, invalid);
    assert.equal(await duration.inputValue(), "150");
    assert.deepEqual(await formulaSnapshot(), beforeTiming, "invalid timing kept history");
  }
  await commit(duration, "250");
  assert.deepEqual(await stored(), [0.25, 0], "milliseconds stored as seconds in Day only");
  await history("undo");
  assert.equal(await duration.inputValue(), "150");
  await history("redo");
  assert.equal(await duration.inputValue(), "250");
  await choose("Delay", "Theme / Delay");
  const delay = tab.getByRole("spinbutton", { name: "Theme / Delay / Night (ms)" });
  assert.deepEqual(await stored(), [0.5, null]);
  assert.ok(await delay.isEnabled(), "empty Night timing accepts its first edit");
  await commit(delay, "125");
  assert.deepEqual(await stored(), [0.5, 0.125]);
  await history("undo");
  assert.equal(await delay.inputValue(), "");
  await history("redo");
  assert.equal(await delay.inputValue(), "125");
  await choose("Light spring", "Theme / Light spring");
  const light = tab.getByRole("textbox", { name: "Stiffness, Damping, Mass: Theme / Light spring / Day" });
  assert.equal(await light.inputValue(), "0.5, 2, 0.0625");
  await commit(light, "0.5, 3, 0.0625");
  assert.equal(await light.inputValue(), "0.5, 3, 0.0625", "keep imported stiffness and mass when editing damping");
  await commit(light, "0.25, 3, 0.0625");
  await commit(light, "0.5, 3, 0.05");
  assert.equal(await light.inputValue(), "0.5, 3, 0.0625", "apply minimums to changed components");
  await choose("Locked curve", "Library / Locked curve");
  assert.ok(await tab.getByRole("combobox", { name: "Library / Locked curve / Default" }).isDisabled());
  assert.ok(await tab.locator(".variable-values input:visible").isDisabled());
  await choose("Transition", "Theme / Transition");
  const preset = tab.getByRole("combobox", { name: "Easing: Theme / Transition / Day" });
  const bezier = tab.getByRole("textbox", { name: "Bezier: Theme / Transition / Day" });
  const physics = tab.getByRole("textbox", { name: "Stiffness, Damping, Mass: Theme / Transition / Night" });
  assert.equal(await tab.locator(".variable-formula-menu").isVisible(), false);
  assert.equal(await preset.locator("option:checked").textContent(), "Ease in and out");
  assert.equal(await bezier.inputValue(), "0.42, 0, 0.58, 1");
  const beforeEasing = await formulaSnapshot();
  for (const invalid of ["1.2, 0, 0, 1", "0, , 1, 1", "0, 1e50, 1, 1"]) await commit(bezier, invalid);
  for (const invalid of ["120, 12, 0", "0, 12, 1", "120, -1, 1", "1e50, 12, 1"])
    await commit(physics, invalid);
  assert.equal(await physics.inputValue(), "120, 12, 1");
  assert.equal(await bezier.inputValue(), "0.42, 0, 0.58, 1");
  assert.deepEqual(await formulaSnapshot(), beforeEasing, "invalid easing kept history");
  await preset.selectOption({ label: "Hold" });
  await settled();
  assert.deepEqual((await stored())[0], { easing: "HOLD" });
  assert.equal(await bezier.isVisible(), false);
  await history("undo");
  await preset.selectOption({ label: "Gentle" });
  await settled();
  assert.deepEqual((await stored())[0], { easing: "GENTLE_SPRING", spring: { stiffness: 100, damping: 15, mass: 1 } });
  const bounce = tab.getByRole("spinbutton", { name: "Bounce: Theme / Transition / Day" });
  await commit(bounce, "1.1");
  assert.equal(await bounce.inputValue(), "0.25");
  await bounce.evaluate(input => {
    const mode = input.closest(".variable-easing").querySelector(".spring-mode");
    input.value = "0.4";
    input.dispatchEvent(new Event("change", { bubbles: true }));
    mode.value = "ANDROID";
    mode.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await settled();
  assert.deepEqual((await stored())[0].spring,
    { stiffness: 100, damping: 12, mass: 1, type: "PHYSICAL", platform: "ANDROID" },
    "queued platform change kept the edited bounce");
  await history("undo");
  assert.equal(await bounce.inputValue(), "0.4");
  await history("undo");
  assert.equal(await bounce.inputValue(), "0.25");
  await commit(bounce, "0.26");
  assert.deepEqual((await stored())[0], { easing: "CUSTOM_SPRING", spring: { stiffness: 100, damping: 14.8, mass: 1 } });
  const springMode = tab.getByRole("combobox", { name: "Spring timing mode: Theme / Transition / Day" });
  await springMode.selectOption("IOS_WEB");
  await settled();
  assert.deepEqual((await stored())[0].spring, { stiffness: 100, damping: 14.8, mass: 1, type: "PHYSICAL", platform: "IOS_WEB" });
  await springMode.selectOption("TIME");
  await settled();
  assert.deepEqual((await stored())[0].spring, { stiffness: 100, damping: 14.8, mass: 1 });
  await history("undo");
  await history("undo");
  await history("undo");
  assert.equal(await preset.inputValue(), "GENTLE_SPRING");
  await history("undo");
  assert.equal(await preset.inputValue(), "INOUT_CUBIC");
  await commit(bezier, "0.42, 0, 1, 1");
  assert.equal(await preset.inputValue(), "EASE_IN", "canonical preset for matching coordinates");
  await commit(bezier, "0.234375, 0, 1, 1");
  await commit(bezier, (await bezier.inputValue()).replace(", 0,", ", -0.5,"));
  assert.equal((await stored())[0].bezier.x1, 0.234375, "editing y1 preserves x1 precision");
  await commit(bezier, "0.25, -0.5, 0.75, 1");
  const custom = { easing: "CUSTOM_CUBIC", bezier: { x1: 0.25, y1: -0.5, x2: 0.75, y2: 1 } };
  await commit(physics, "150, 10, 2");
  const physical = { easing: "CUSTOM_SPRING",
    spring: { stiffness: 150, damping: 10, mass: 2, type: "PHYSICAL", platform: "ANDROID" } };
  assert.deepEqual(await stored(), [custom, physical]);
  await history("undo");
  assert.equal(await physics.inputValue(), "120, 12, 1");
  await history("redo");
  assert.deepEqual(await stored(), [custom, physical]);
  await choose("linked", "Theme / Linked transition");
  await tab.getByRole("button", { name: "Detach alias: Theme / Linked transition / Day" }).click();
  await settled();
  assert.deepEqual(await stored(), [custom, null], "detach resolves the edited curve in its mode");
  await tab.evaluate(async () => {
    const { workspace } = window;
    const { data } = await workspace.ask(workspace.worker,
      { op: "save", visit: workspace.state.visit, revision: workspace.state.revision });
    await workspace.open(new File([data], "Motion variables.fig"));
  });
  await choose("Duration", "Theme / Duration");
  assert.deepEqual(await stored(), [0.25, 0]);
  assert.equal(await duration.inputValue(), "250");
  await choose("Delay", "Theme / Delay");
  assert.deepEqual(await stored(), [0.5, 0.125]);
  await choose("linked", "Theme / Linked transition");
  assert.deepEqual(await stored(), [custom, null], "detached curve survived FIG reopen");
  await choose("Transition", "Theme / Transition");
  assert.deepEqual(await stored(), [custom, physical], "curve and spring survived FIG reopen");
  assert.equal(await bezier.inputValue(), "0.25, -0.5, 0.75, 1");
  if (values["write-easing-visual"]) {
    await physics.scrollIntoViewIfNeeded();
    await tab.screenshot({ path: values["write-easing-visual"] });
  }
  console.log("Motion variables: ms to seconds, easing presets, bezier, springs, refusal, alias, history and FIG reopen passed");
  await tab.evaluate(() => window.workspace.open());
  assert.equal(await search.count(), 0, "no document-variable search when the document has no variables");
  console.log("Document variable search, unrelated selection, refused formula, literal and alias edits, undo, redo and FIG reopen passed");
  // Without it the worker keeps stale shader effects after an edit moves their input.
  const effectRequests = await tab.evaluate(() => window.effectRequests);
  assert.ok(effectRequests.length && effectRequests.every(Boolean), "value edits request shader effects");
  const redraws = await tab.evaluate(async () => {
    const worker = new Worker("/engine/worker.js", { type: "module" });
    let state, draws = 0;
    const ask = (op, args) => new Promise((resolve, reject) => {
      worker.onerror = event => reject(Error(event.message));
      worker.onmessage = ({ data, ports }) => {
        if (data.procedural) {
          draws++;
          return ports[0].postMessage(data.procedural.input);
        }
        if (data.progress) return;
        if (data.error) return reject(Error(data.error));
        resolve(data.result);
      };
      worker.postMessage({ op, requestId: crypto.randomUUID(), revision: state?.revision, visit: state?.visit,
        effectInput: true, ...args });
    });
    try {
      state = await ask("open", { name: "Effects.fig", data: await (await fetch("/effects.fig")).arrayBuffer() });
      const { id: corner } = state.rows.find(row => row.name === "Shaded").parts.find(row => row.name === "Corner");
      const counts = [];
      for (const intent of [
        { kind: "variableValue", id: "910:9", modeId: "910:2", value: 12 },
        { kind: "undo" }, { kind: "redo" },
        { kind: "variableValue", id: "910:7", modeId: "910:2", value: false },
        { kind: "variableCollectionModeDefault", collectionId: "910:1", modeId: "910:3" },
        { kind: "undo" },
        { kind: "variableCollectionModeRemove", collectionId: "910:1", modeId: "910:2" },
        { kind: "variableCollectionRemove", collectionId: "910:1" },
        { kind: "undo" }, { kind: "undo" },
        { kind: "variableMode", id: corner, collectionId: "910:1", modeId: "910:3" },
        { kind: "variableCollectionRemove", collectionId: "910:1" },
        { kind: "variableMode", id: corner, collectionId: "910:1", modeId: null },
      ]) {
        const before = draws;
        // Replay the inspector's flags for collection and layer mode edits.
        const effectInput = intent.kind === "variableCollectionModeDefault" ? window.defaultEffectInput :
          intent.kind === "variableCollectionModeRemove" ? window.removeEffectInput :
            intent.kind === "variableCollectionRemove" ? window.removeCollectionEffectInput :
              intent.kind === "variableMode" ? (intent.modeId === null ? window.clearModeEffectInput : window.setModeEffectInput) : true;
        state = await ask("apply", { intent, effectInput });
        counts.push(draws - before);
      }
      return counts;
    } finally {
      worker.terminate();
    }
  });
  assert.deepEqual(redraws.slice(0, 7), [1, 1, 1, 1, 1, 1, 1], "radius, visibility, default and removal edits redraw the enclosing shader effect");
  assert.equal(redraws[7], 0, "soft deletion keeps the bound values, so the shader does not need to redraw");
  assert.deepEqual(redraws.slice(-3), [1, 0, 1],
    "setting Night reveals Corner; deleting Theme keeps it visible; clearing the override hides it and redraws");
  console.log("Radius, undo, redo, visibility, default and mode removal redrew the enclosing shader effect; collection removal kept its input");
  console.log("Setting a layer mode and clearing a removed collection's override each redrew the enclosing shader effect");
  assert.deepEqual(external, []);
  assert.deepEqual(errors, []);
  console.log(useWebKit ? "WebKit" : "Chromium", (useWebKit ? browser.browser() : browser).version(),
    "· web workspace variable value editing passed");
} finally {
  await browser.close();
  server.close();
}
