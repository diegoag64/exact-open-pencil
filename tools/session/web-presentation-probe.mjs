import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { copyLabels, documentErrors, motionScrubLabels, presentationLabels, speakerWindowLabels } from "../../app/modules/workspace/web/locale.mjs";
import { presentationSlides } from "../../engine/presentation.mjs";
import { WorkspaceTransferController } from "../../engine/transfer-workspace.mjs";

const negative = process.argv[2];
const mutations = {
  clamp: ["const target = pres.slideIndex + delta;",
    "const target = pres.slideIndex === 0 && delta < 0 ? this.state.presentationSlides.slides.length - 1 : pres.slideIndex + delta;"],
  build: ["pres.buildTime = Math.min", "pres.buildTime = 0 * Math.min"],
  transition: ['op: "samplePresentationTransition"', 'op: "samplePresentation"'],
  "transition-interrupt": ["if (delta > 0) this.goToPresentationSlide(pres.transition.slideIndex);",
    "if (delta > 0) this.goToPresentationSlide(pres.transition.slideIndex + 1);"],
  "timed-advance": ["const delay = pres.slide.transition?.delay;", "const delay = null;"],
  "timed-build": ["this.advancePresentation(pres, target, pres.buildClicks + Number(pres.slide.automaticBuild === true));",
    "this.advancePresentation(pres, target);"],
  "keyboard-routes": ['event.key === " " || event.key === "Enter"', 'event.key === "Enter"'],
  notes: ["this.presentationNotes.hidden = !notes;", "this.presentationNotes.hidden = true;"],
  "transition-display": ["const displayedIndex = pres?.transition?.slideIndex ?? pres?.slideIndex;",
    "const displayedIndex = pres?.slideIndex;"],
  "speaker-command": ['if (command.type === "next") this.stepPresentation(1);',
    'if (command.type === "next") return;'],
  "speaker-ended": ["pres.presenterLink?.close();", "void pres.presenterLink;"],
  "notes-edit": ['this.apply({ kind: "slideNotes", id, notes })', 'this.apply({ kind: "slideNotes", id, notes: "" })'],
  "notes-reload": ["working || notesDraft ||", "working ||"],
  "skip-edit": ["skipped: !target.skipped", "skipped: target.skipped"],
  "slide-order": ["besideId: target[field]", "besideId: target.id"],
  "slide-row": ["afterId: target[field]", "afterId: target.id"],
  "new-row": ['kind: "slideNewRow"', 'kind: "slideMoveRow"'],
  "before-row": ["beforeId: target.beforeId", "beforeId: target.id"],
  "beside-anchor": ["besideId: target.besideId", "besideId: target.id"],
  "add-slide": ['kind: "slideAdd", id: target.id', 'kind: "slideAdd", id: target.earlierId'],
  "add-first-slide": ['this.apply({ kind: "slideAddFirst" })', 'this.apply({ kind: "slideAdd" })'],
  "duplicate-slide": ['kind: "slideDuplicate", id: target.id', 'kind: "slideDuplicate", id: target.earlierId'],
  "delete-slide": ['kind: "slideDelete", id: target.id', 'kind: "slideDelete", id: target.earlierId'],
  "resize-slide": ['kind: "slideResize", id: target.id', 'kind: "slideResize", id: "blue"'],
  "resize-preset": ['width: preset.width, height: preset.height, fit', 'width: preset.width + 1, height: preset.height, fit'],
  "filmstrip-presenter-order": ['this.syncSlideFilmstrip(deck ?? [], slide.id, revealPicked);',
    'this.syncSlideFilmstrip(deck?.length ? state.presentationSlides.slides.map(({ id }) => deck.find(slide => slide.id === id)) : [], slide.id);'],
  "filmstrip-stale-thumbnail": ["Object.keys(scope).every(key => scope[key] === previous[key])",
    'Object.keys(scope).every(key => key === "page" || scope[key] === previous[key])'],
  "filmstrip-drop-side": ['y < top + height / 2 ? "before" : "after"',
    'y < top + height / 2 ? "after" : "before"'],
  "filmstrip-fold": ["item.hidden = isFolded && index > 0", "item.hidden = false"],
  "stage-clip": ["ctx.rect(x, y, w, h);\n      ctx.clip();", "ctx.rect(x, y, w, h);"],
  "stage-hit": ["const slide = this.stagedSlide(index);\n    if (slide && !pointInSlideStage(slide, x, y)) return;", "const slide = null;"],
  "beside-side": ['this.slideBefore, "besideId", "before"', 'this.slideBefore, "besideId", "after"'],
};
assert([undefined, "--negative-control=mutation", ...Object.keys(mutations).map(name => "--negative-control=" + name)].includes(negative));
const workspaceURL = new URL("../../app/modules/workspace/web/index.mjs", import.meta.url);
const source = readFileSync(workspaceURL, "utf8");
assert(source.includes('class="presentation-speaker"'), "missing Speaker window button");
assert(source.includes('class="slide-resize"'), "missing Resize slide button");
assert(source.includes('class="slide-size-preset"'), "missing slide size preset select");
assert(source.includes('class="slide-filmstrip"'), "missing DECK filmstrip");
const generated = new Set(["snap", "minimap", "hits", "cursors", "zoom", "wheel", "palette", "text-input", "drafts", "room-info", "transfer", "easing-data", "diagnostics", "variable-css"]);
const imports = new Map();
const dependencies = ["./paint-channels.mjs", "./comment-pins.mjs", "./variable-easing.mjs", "./variable-expression.mjs"]
  .map(path => readFileSync(new URL(path, workspaceURL), "utf8"));
for (const [, names, path, module] of [source, ...dependencies].join("\n").matchAll(/import\s*\{([^}]+)\}\s*from\s*"(\.\/([\w-]+)\.mjs)";/g)) {
  if (!generated.has(module)) continue;
  if (!imports.has(path)) imports.set(path, new Set());
  for (const name of names.split(",")) if (name.trim()) imports.get(path).add(name.trim().split(/\s+as\s+/)[0]);
}
const stubs = new Map();
for (const [path, names] of imports) {
  const exports = [...names].map(name => name.endsWith("_PRESETS") ? `export const ${name} = [];` :
    name === "exactTileLevel" ? "export const exactTileLevel = () => 0;" :
    name === "diagnosticsState" ? 'export const diagnosticsState = () => "off";' :
    name === "tileWorldSize" ? "export const tileWorldSize = () => 512;" :
    name === "hasTransformHandles" ? "export const hasTransformHandles = () => false;" :
    name === "LAYER_HIT_PAD" ? "export const LAYER_HIT_PAD = 4;" :
    name === "strokeReach" ? "export const strokeReach = () => 0;" :
    name === "hitsShape" ? `export const hitsShape = (_, shape, x, y, pad) => {
      if (shape.type !== "ELLIPSE" || !shape.fills.length) throw Error("Unexpected test shape");
      const rx = shape.width / 2, ry = shape.height / 2;
      return ((x - rx) / (rx + pad)) ** 2 + ((y - ry) / (ry + pad)) ** 2 <= 1;
    };` :
    `export const ${name} = () => { throw Error("Unexpected generated helper: ${name}"); };`).join("\n");
  stubs.set(path, "data:text/javascript," + encodeURIComponent(exports));
}
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (context.parentURL?.startsWith(new URL(".", workspaceURL).href) && stubs.has(specifier))
      return nextResolve(stubs.get(specifier), context);
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    const mutation = mutations[negative?.split("=")[1]];
    if (url !== workspaceURL.href || !mutation) return nextLoad(url, context);
    const broken = source.replace(...mutation);
    assert.notEqual(broken, source, "negative control must change the workspace");
    return { format: "module", source: broken, shortCircuit: true };
  },
});
const { roster } = await import(workspaceURL);
hooks.deregister();
const { createPresenterLink, mountSpeakerWindow, presenterChannelName } =
  await import(new URL("./speaker-window.mjs", workspaceURL));
globalThis.BroadcastChannel = undefined;

const noOp = () => {};
let now = 0, frameId = 0, focused;
const frames = new Map();
const timers = new Map();
let timerId = 0;
Object.defineProperty(globalThis, "performance", { value: { now: () => now } });
globalThis.requestAnimationFrame = callback => { frames.set(++frameId, callback); return frameId; };
globalThis.cancelAnimationFrame = id => frames.delete(id);
globalThis.setTimeout = (callback, ms) => { timers.set(++timerId, { at: now + ms, callback }); return timerId; };
globalThis.clearTimeout = id => timers.delete(id);
const bitmaps = [];
globalThis.createImageBitmap = async blob => {
  assert.equal(blob.type, "image/png");
  const bitmap = { closed: false, close() { assert(!this.closed); this.closed = true; } };
  bitmaps.push(bitmap);
  return bitmap;
};

const clock = {
  advance(ms) {
    now += ms;
    for (const [id, frame] of [...frames]) if (frames.delete(id)) frame(now);
    for (const [id, { at, callback }] of [...timers]) if (at <= now && timers.delete(id)) callback();
  },
};
function element() {
  return { dataset: {}, attrs: {}, textContent: "", children: [], classList: { toggle: noOp, remove: noOp },
    get lastElementChild() { return this.children.at(-1); },
    append(...children) { this.children.push(...children); },
    replaceChildren(...children) { this.children = children; },
    setAttribute(name, value) { this.attrs[name] = value; }, querySelector: () => null, focus() { focused = this; } };
}
globalThis.Option = class {
  constructor(text, value) { Object.assign(this, { text, value }); }
};
const els = new Map([".presentation-control", "#presentation-bar", ".shell", ".restore-panels bdi", ".inspector",
  "#page", ".layers", "toggle", ".presentation-prev", ".presentation-next", ".presentation-slide",
  ".presentation-play", ".presentation-speaker", ".presentation-notes", "label span", "input", ".mode-tools", ".spec-source", ".spec-source form",
  ".slide-filmstrip", ".slide-filmstrip-header", ".slide-stage-toggle", ".slide-notes-editor", ".slide-notes-editor select", ".slide-notes-editor textarea",
  ".slide-notes-editor label:first-child", ".slide-notes-editor label:first-child span",
  ".slide-notes-editor label:nth-child(2) span", ".slide-skip", ".slide-moves", ".slide-earlier", ".slide-later",
  ".slide-previous-row", ".slide-next-row", ".slide-new-row", ".slide-row-position",
  ".slide-destination", ".slide-before", ".slide-after", ".slide-add-first", ".slide-add", ".slide-duplicate", ".slide-delete",
  ".slide-resize-editor", ".slide-size-preset", ".slide-width", ".slide-height", ".slide-scale-content input", ".slide-resize",
  ".slide-size label:first-child span", ".slide-size label:nth-child(2) span", ".slide-scale-content span",
  ".room-share", ".room-details"]
  .map(key => [key, element()]));
const find = key => els.get(key);
const slideHeaderText = element();
find(".slide-filmstrip-header").querySelector = () => slideHeaderText;
for (const key of [".slide-width", ".slide-height"])
  Object.defineProperty(find(key), "valueAsNumber", { get() { return this.value === "" ? NaN : Number(this.value); } });
find(".slide-scale-content input").checked = true;
const notes = find(".presentation-notes");
notes.hidden = true;
find(".mode-tools").replaceChildren = noOp;
find(".spec-source").close = noOp;
find(".spec-source form").querySelector = element;
find(".presentation-control").querySelector = () => find("toggle");
find("#presentation-bar").querySelector = find;
let slides = [
  { id: "intro", duration: 0, autoplay: true, loop: true },
  { id: "loop", duration: 2, autoplay: true, loop: true },
  { id: "final", duration: 4, autoplay: false, loop: false },
];
const requests = [];
function worker() {
  return { transferAbort: new AbortController(), postMessage(message) { requests.push({ worker: this, message }); } };
}
const firstWorker = worker(), secondWorker = worker();
const projection = (slideList = slides) => ({ page: "page", revision: 7, visit: 2, dirty: false,
  rows: [], selection: [], images: [], undo: "", redo: "", presentationSlides: { slides: slideList },
  motionTarget: { frameId: "loop", duration: 2, loop: true, autoplay: false },
});
const initial = projection();
const before = structuredClone(initial);
const notices = [];
const ws = Object.assign(Object.create(roster["drawing-view"].view.prototype), {
  preparations: new Map(),
  find, active: "one", worker: firstWorker, state: projection([]), language: "en",
  variableDescription: { disabled: true },
  variableCssName: { disabled: true },
  panes: [{ canvas: { clientWidth: 640, clientHeight: 480 }, left: 30, top: 20, scale: 2 }],
  tabs: new Map([["one", { state: initial, worker: firstWorker, images: new Map() }],
    ["two", { state: projection(), worker: secondWorker, images: new Map() }]]),
  motionControl: element(), motionButton: element(), motionPlay: element(), motionRange: element(),
  motionClock: { ...element(), querySelector: element },
  host: { ...element(), shadowRoot: { querySelectorAll: () => [] } }, gamut: element(),
  images: new Map(), previews: { updated: noOp }, events: { emit: noOp }, trackDraft: noOp, paint: noOp,
  showFontIssues: noOp, layoutPanes: noOp, showRevision: noOp, inspect: noOp, clearTextSelection: noOp,
  cancelWheel: noOp, closeFileMenu: noOp, clearLibraryPreview: noOp, setDrawer: noOp, redrawFonts: noOp,
  closePhotoPicker() {}, statuses: { close: noOp }, renderRoom: noOp,
  notice: (message, error) => notices.push({ message, error }),
});
const thumbnailRequests = [];
let holdThumbnails = false;
const ask = ws.ask.bind(ws);
ws.ask = (worker, message) => {
  if (message.op !== "slideThumbnail") return ask(worker, message);
  const result = { ...message, data: new Uint8Array([1]) };
  if (!holdThumbnails) return Promise.resolve(result);
  return new Promise((resolve, reject) => thumbnailRequests.push({ worker, message, resolve, reject, result }));
};
const canvases = new Map();
ws.bindPresentationControl();
const { presentationBar: bar, presentationButton: toggle, presentationControl: control,
  presentationPrev: prev, presentationNext: next, presentationRange: range, presentationPlay: play } = ws;
assert.deepEqual(Object.keys(presentationLabels), Object.keys(motionScrubLabels));
ws.syncPresentationControl();
assert.equal(control.hidden, true);
toggle.onclick();
assert.equal(requests.length, 0);
ws.update(initial);
assert.equal(control.hidden, false);
for (const language of Object.keys(presentationLabels)) {
  ws.language = language;
  ws.syncPresentationControl();
  assert.equal(toggle.textContent, presentationLabels[language][0]);
}
ws.language = "en";

const settle = () => new Promise(resolve => setImmediate(resolve));
async function reply(index, time, { error, stale, staleBuild, motion = false, buildClock, revision = 7 } = {}) {
  assert.equal(requests.length, 1, "at most one fixed-clock request is in flight");
  const { worker: target, message } = requests.shift();
  const { onlineFonts, fontList, ...sample } = message;
  const identity = motion ? { frameId: slides[index].id } : { slideIndex: index };
  assert.deepEqual(sample, { op: motion ? "scrubMotion" : "samplePresentation", ...identity,
    revision, visit: 2, activePane: 0, time, ...(buildClock && { buildClock }),
    viewport: { x: -15, y: -10, scale: 2, width: 640, height: 480 } });
  const result = { ...identity, slideId: stale ? "wrong" : slides[index].id, slideNumber: index + 1, slideCount: slides.length,
    time, revision, visit: 2, ...(buildClock && { buildClock: staleBuild ? { ...buildClock, time: -1 } : buildClock }),
    data: new Uint8Array([1]) };
  target.onmessage({ data: error ? { error } : { result } });
  await settle();
}
function shown(index, time) {
  assert.equal(ws.presentationSlide.textContent, `Slide ${index + 1} / ${slides.length}`);
  assert.deepEqual(bar.dataset, { slide: index + 1, time });
}
function shownNotes(text, label = "Speaker notes") {
  assert.equal(notes.hidden, text === "", "speaker notes visibility follows the current slide");
  assert.equal(notes.textContent, text, "speaker notes show plain text for the current slide");
  assert.equal(notes.attrs["aria-label"], label, "speaker notes use the localized accessible label");
}
function transitionDisplay(text, time) {
  assert.equal(ws.presentationSlide.textContent, `Slide 2 / ${slides.length}`,
    "the counter shows the incoming slide during a transition");
  shownNotes(text);
  if (time === undefined) return;
  assert.equal(bar.dataset.slide, 2, "the accepted transition frame identifies the incoming slide");
  assert.equal(bar.dataset.transitionTime, time);
}
function clearedDisplay() {
  assert.equal(ws.presentationSlide.textContent, "");
  shownNotes("");
}
function key(key, { handled = true, target = bar, ...modifiers } = {}) {
  let prevented = false, stopped = false;
  bar.onkeydown({ key, target, ...modifiers, preventDefault() { prevented = true; }, stopPropagation() { stopped = true; } });
  assert.deepEqual([prevented, stopped], [handled, handled], `presenter keyboard default and propagation for ${JSON.stringify(key)}`);
}

toggle.onclick();
assert.equal(focused, bar);
assert.equal(toggle.attrs["aria-expanded"], "true");
assert.equal(bar.hidden, false);
assert.equal(play.disabled, true);
assert.equal(range.disabled, true);
await reply(0, 0);
shown(0, 0);
prev.onclick();
assert.equal(ws.presentation.slideIndex, 0, "previous must clamp at the first slide");
assert.equal(requests.length, 0);
next.onclick();
await reply(1, 0);
shown(1, 0);
assert.equal(play.disabled, false);
assert.equal(Number(range.max), 2);
assert.equal(play.textContent, "Pause");
clock.advance(750);
await reply(1, 0.75);
shown(1, 0.75);
clock.advance(2000);
await reply(1, 0.75);
shown(1, 0.75);
play.onclick();
assert.equal(play.textContent, "Play");
clock.advance(250);
assert.equal(requests.length, 0);
play.onclick();
await reply(1, 0.75);
clock.advance(250);
await reply(1, 1);
range.valueAsNumber = 1.25;
range.oninput();
await reply(1, 1.25);
shown(1, 1.25);
assert.equal(play.textContent, "Play");
assert.equal(frames.size, 0);
key("ArrowRight");
await reply(2, 0);
shown(2, 0);
assert.equal(play.textContent, "Play");
assert.doesNotThrow(() => next.onclick(), "next must clamp at the last slide");
assert.equal(requests.length, 0);
range.valueAsNumber = -1;
range.oninput();
await reply(2, 0);
play.onclick();
await reply(2, 0);
clock.advance(6000);
await reply(2, 4);
shown(2, 4);
assert.equal(play.textContent, "Play");
assert.equal(frames.size, 0);
play.onclick();
await reply(2, 0);
key("ArrowLeft");
await reply(1, 0);
key("PageUp");
await reply(0, 0);
key("PageDown");
await reply(1, 0);
key("Escape");
assert.equal(focused, toggle);
assert.equal(toggle.attrs["aria-expanded"], "false");
assert.equal(bar.hidden, true);
assert.deepEqual(bar.dataset, {});
console.log("PASS visibility, locale labels, slide order, bounds, keyboard and fixed-clock playback");

toggle.onclick();
next.onclick();
next.onclick();
await reply(0, 0);
assert.deepEqual(bar.dataset, {}, "obsolete first-slide reply is not painted");
await reply(2, 0);
shown(2, 0);
for (const change of [{ revision: 8 }, { page: "other", visit: 3 }, { visit: 3 }, { activePane: 1 }]) {
  ws.update({ ...initial, ...change });
  assert.equal(ws.presentation, null);
  assert.equal(frames.size, 0);
  ws.update(initial);
  toggle.onclick();
  await reply(0, 0);
}
next.onclick();
ws.activate("two", true);
assert.equal(ws.presentation, null);
await reply(1, 0);
assert.deepEqual(bar.dataset, {});
ws.activate("one", true);
ws.startMotionScrub();
toggle.onclick();
assert.equal(ws.motionScrub, null);
assert(ws.presentation);
await reply(1, 0, { motion: true });
await reply(0, 0);
next.onclick();
ws.startMotionScrub();
assert.equal(ws.presentation, null);
assert(ws.motionScrub);
await reply(1, 0);
await reply(1, 0, { motion: true });
toggle.onclick();
await reply(0, 0, { error: "renderer refused" });
assert.equal(ws.presentation, null);
assert.equal(bar.hidden, true);
assert.deepEqual(notices.pop(), { message: "renderer refused", error: true });
toggle.onclick();
await reply(0, 0, { stale: true });
assert.deepEqual(notices.pop(), { message: "Stale presentation sample", error: true });
assert.equal(ws.presentation, null);
assert.equal(frames.size, 0);
assert(bitmaps.every(bitmap => bitmap.closed));
assert.equal(requests.length, 0);
console.log("PASS late replies, revision/page/pane/tab dismissal, mutual exclusion and error teardown");

if (negative === "--negative-control=mutation") initial.dirty = true;
assert.deepEqual(initial, before, "the presenter must not mutate the document projection");
console.log("PASS no mutation of document projection or edit messages");

const buildSlides = [
  { ...slides[0], buildDurations: [1, 2, 1] },
  { ...slides[1], buildDurations: [0, 1] },
  slides[2],
];
const builds = projection(buildSlides);
const beforeBuilds = structuredClone(builds);
const camera = { left: ws.panes[0].left, top: ws.panes[0].top, scale: ws.panes[0].scale };
const built = (clicks, time) => ({ buildClock: { clicks, time } });
ws.update(builds);
toggle.onclick();
await reply(0, 0, built(0, 0));
assert.equal(play.disabled, true, "automatic builds play without a timeline");
clock.advance(500);
await reply(0, 0, built(0, 0.5));
next.onclick();
await reply(0, 0, built(1, 0));
clock.advance(500);
key("ArrowRight");
await reply(0, 0, built(1, 0.5));
await reply(0, 0, built(2, 0));
assert.equal(ws.presentation.slideIndex, 0, "a rapid Next settles one step and starts the next");
prev.onclick();
await reply(0, 0, built(1, 2));
next.onclick();
await reply(0, 0, built(2, 0));
next.onclick();
await reply(1, 0, built(0, 0));
next.onclick();
await reply(1, 0, built(1, 0));
clock.advance(500);
await reply(1, 0.5, built(1, 0.5));
range.valueAsNumber = 1.25;
range.oninput();
await reply(1, 1.25, built(1, 0.5));
clock.advance(500);
await reply(1, 1.25, built(1, 1));
prev.onclick();
await reply(1, 1.25, built(0, 0));
key("PageUp");
await reply(0, 0, built(2, 1));
assert.equal(frames.size, 0, "Previous enters the previous slide with its build settled");
toggle.onclick();
assert.deepEqual(builds, beforeBuilds, "build playback must not change revision, history or document projection");
assert.deepEqual({ left: ws.panes[0].left, top: ws.panes[0].top, scale: ws.panes[0].scale }, camera);
toggle.onclick();
await reply(0, 0, { ...built(0, 0), staleBuild: true });
assert.equal(ws.presentation, null);
assert.equal(frames.size, 0);
assert.deepEqual(notices.pop(), { message: "Stale presentation sample", error: true });
assert.equal(requests.length, 0);
ws.update(projection([{ ...slides[0], buildDurations: [1] }]));
toggle.onclick();
await reply(0, 0, built(0, 0));
assert.equal(next.attrs["aria-disabled"], "false", "Next can settle a running build on the last slide");
next.onclick();
await reply(0, 0, built(0, 1));
assert.equal(next.attrs["aria-disabled"], "true", "Next is disabled after the last build has settled");
toggle.onclick();
console.log("PASS automatic and click builds, interrupted Next, Previous, independent clocks and unchanged editing state");

const deckNodes = {
  page: { childIds: ["grid"] },
  grid: { id: "grid", type: "SLIDE_GRID", childIds: ["secondRow", "firstRow"] },
  secondRow: { id: "secondRow", type: "SLIDE_ROW", childIds: ["blue", "skipped", "green"] },
  firstRow: { id: "firstRow", type: "SLIDE_ROW", childIds: ["red"] },
  blue: { id: "blue", type: "SLIDE", x: 300, y: 180 },
  skipped: { id: "skipped", type: "SLIDE", slide: { skipped: true } },
  green: { id: "green", type: "SLIDE", x: 10, y: 180 },
  red: { id: "red", type: "SLIDE", x: 0, y: 0 },
};
const deckWorker = worker();
const deckFile = { name: "Roadmap.DECK", async arrayBuffer() { return new ArrayBuffer(1); } };
const transfer = new WorkspaceTransferController({ provider: {
  extractDropFiles() { assert.fail("a DECK dropped on the canvas must not be decoded as media"); },
} });
const dropped = await transfer.drop({
  doc: { id: "canvas" }, pageId: "page", dataTransfer: { files: [deckFile] },
});
assert.deepEqual(dropped.deferredDocuments, [deckFile]);
assert.equal(dropped.deferredDocuments[0], deckFile);
assert.deepEqual(dropped.inserted, []);
transfer.dispose();
const openRequests = [];
const deckWorkspace = Object.assign(Object.create(Object.getPrototypeOf(ws)), {
  preparations: new Map(),
  tabs: new Map(), decode: async () => new Map(), activate() {},
  async ask(target, message) {
    assert.equal(target, deckWorker);
    openRequests.push(message);
    return projection(presentationSlides({ getNode: id => deckNodes[id] }, "page"));
  },
});
globalThis.document = { baseURI: "https://workspace.invalid/", createElement(tag) {
  const el = element();
  if (tag === "canvas") {
    const draws = [];
    el.getContext = () => ({ drawImage: bitmap => draws.push(bitmap) });
    canvases.set(el, draws);
  }
  return el;
} };
globalThis.Worker = class { constructor() { return deckWorker; } };
await deckWorkspace.open(dropped.deferredDocuments[0]);
assert.deepEqual(openRequests, [{ op: "open", name: "Roadmap.DECK", data: new ArrayBuffer(1) }]);
const [deckTab] = deckWorkspace.tabs.values();
slides = deckTab.state.presentationSlides.slides;
assert.deepEqual(slides.map(({ id }) => id), ["blue", "green", "red"]);
ws.update(deckTab.state);
toggle.onclick();
for (const [index, id] of ["blue", "green", "red"].entries()) {
  assert.equal(ws.presentation.slide.id, id);
  await reply(index, 0);
  shown(index, 0);
  if (index < 2) next.onclick();
}
key("PageUp");
assert.equal(ws.presentation.slide.id, "green");
await reply(1, 0);
toggle.onclick();
console.log("PASS .deck canvas drops open through the web workspace and present slides in deck order");

const outgoingNotes = "Blue cue", incomingNotes = "Green cue";
slides = [
  { ...slides[0], notes: outgoingNotes, duration: 2, autoplay: false, buildDurations: [0, 1],
    transition: { type: "PUSH_FROM_RIGHT", duration: 1 } },
  { ...slides[1], notes: incomingNotes, buildDurations: [1], transition: { type: "NONE", duration: 1 } },
  { ...slides[2], transition: { type: "DISSOLVE", duration: 0 } },
  { id: "last", duration: 0 },
];
const transitioning = projection(slides);
const beforeTransitioning = structuredClone(transitioning);
const outgoing = built(1, 1);
async function enterTransition({ playing = false } = {}) {
  ws.update(transitioning);
  toggle.onclick();
  await reply(0, 0, built(0, 0));
  range.valueAsNumber = 0.75;
  range.oninput();
  await reply(0, 0.75, built(0, 0));
  next.onclick();
  await reply(0, 0.75, built(1, 0));
  clock.advance(1000);
  await reply(0, 0.75, outgoing);
  if (playing) {
    play.onclick();
    await reply(0, 0.75, outgoing);
  }
  next.onclick();
}
async function replyTransition(time, { playing = false, wrongTarget = false, error,
  outgoingTimelineTime = 0.75, outgoingBuildPlayed } = {}) {
  assert.equal(requests.length, 1, "at most one transition sample is in flight");
  const { worker: target, message } = requests.shift();
  const { onlineFonts, fontList, ...sample } = message;
  assert.equal(sample.op, "samplePresentationTransition", "forward navigation samples the outgoing transition");
  assert.deepEqual(sample, {
    op: "samplePresentationTransition", fromSlideId: "blue", revision: 7, visit: 2, activePane: 0, time,
    options: { outgoingTimelineTime, outgoingTimelinePlaying: playing,
      ...(outgoingBuildPlayed !== undefined && { outgoingBuildPlayed }) },
    viewport: { x: -15, y: -10, scale: 2, width: 640, height: 480 },
  });
  target.onmessage({ data: error ? { error } : { result: {
    fromSlideId: "blue", toSlideId: wrongTarget ? "red" : "green", slideIndex: 1, slideNumber: 2,
    slideCount: slides.length, time, duration: 1, completed: time === 1, revision: 7, visit: 2,
    data: new Uint8Array([1]),
  } } });
  await settle();
}
await enterTransition();
transitionDisplay(incomingNotes);
clock.advance(1500);
await replyTransition(0);
assert.equal(ws.presentation.slide.id, "blue");
transitionDisplay(incomingNotes, 0);
clock.advance(500);
await replyTransition(0.5);
assert.equal(ws.presentation.slide.id, "blue");
assert.equal(bar.dataset.transitionTime, 0.5);
transitionDisplay(incomingNotes, 0.5);
clock.advance(500);
await replyTransition(1);
assert.equal(ws.presentation.slide.id, "green");
await reply(1, 0, built(0, 0));
shown(1, 0);
next.onclick();
await reply(2, 0);
next.onclick();
await reply(3, 0);
next.onclick();
assert.equal(requests.length, 0);
toggle.onclick();
console.log("PASS held forward transition clocks, preserved departure timeline/build, incoming entry and instant cuts");

await enterTransition({ playing: true });
await replyTransition(0, { playing: true });
clock.advance(250);
next.onclick();
const beforeLateBitmap = bitmaps.length;
await replyTransition(0.25, { playing: true });
assert.equal(bitmaps.length, beforeLateBitmap, "Next drops the late transition sample");
assert.equal(ws.presentation.slide.id, "green", "Next during transition settles on the incoming slide without skipping");
await reply(1, 0, built(0, 0));
toggle.onclick();

await enterTransition();
await replyTransition(0);
clock.advance(250);
prev.onclick();
await replyTransition(0.25);
await reply(0, 0.75, outgoing);
shown(0, 0.75);
shownNotes(outgoingNotes);
assert.equal(frames.size, 0);
toggle.onclick();

await enterTransition();
await replyTransition(0);
clock.advance(250);
play.onclick();
await replyTransition(0.25);
await replyTransition(0.25);
assert.equal(frames.size, 0);
assert.equal(play.textContent, "Play");
play.onclick();
await replyTransition(0.25);
clock.advance(250);
await replyTransition(0.5);
range.valueAsNumber = 1.5;
range.oninput();
await reply(0, 1.5, outgoing);
shown(0, 1.5);
assert.equal(frames.size, 0);
toggle.onclick();

for (const dismiss of [() => key("Escape"), () => toggle.onclick(),
  () => ws.update({ ...transitioning, page: "other", visit: 3 }), () => ws.activate("two", true)]) {
  await enterTransition();
  await replyTransition(0);
  clock.advance(250);
  dismiss();
  const beforeLateBitmap = bitmaps.length;
  await replyTransition(0.25);
  assert.equal(bitmaps.length, beforeLateBitmap, "dismissal drops the late transition sample");
  assert.equal(ws.presentation, null);
  assert.deepEqual(bar.dataset, {});
  clearedDisplay();
  assert.equal(frames.size, 0);
  if (ws.active === "two") ws.activate("one", true);
}
for (const [replyOptions, message] of [
  [{ wrongTarget: true }, "Stale presentation sample"],
  [{ error: "Transition sample failed" }, "Transition sample failed"],
]) {
  await enterTransition();
  transitionDisplay(incomingNotes);
  await replyTransition(0, replyOptions);
  assert.equal(ws.presentation, null);
  assert.deepEqual(bar.dataset, {});
  clearedDisplay();
  assert.deepEqual(notices.pop(), { message, error: true });
}
assert.equal(frames.size, 0);
assert.equal(requests.length, 0);
assert(bitmaps.every(bitmap => bitmap.closed));
assert.deepEqual(transitioning, beforeTransitioning, "transitions do not dirty or mutate the document projection");
assert.deepEqual({ left: ws.panes[0].left, top: ws.panes[0].top, scale: ws.panes[0].scale }, camera);
console.log("PASS transition Next/Previous, pause/resume, scrub, dismissal, stale replies and unchanged editing state");

slides = [
  { ...slides[0], transition: { ...slides[0].transition, delay: 0.5 } },
  { ...slides[1], buildDurations: undefined, transition: { type: "NONE", duration: 0, delay: 0.25 } },
  { ...slides[2], transition: { type: "NONE", duration: 0, delay: 0.25 } },
];
const timed = projection(slides);
const beforeTimed = structuredClone(timed);
function pendingDeadline() {
  assert.equal(timers.size, 1, "the first painted frame arms the timed slide deadline");
  return [...timers.values()][0].callback;
}
async function enterTimed() {
  ws.update(timed);
  toggle.onclick();
  assert.equal(timers.size, 0, "a pending initial bitmap does not consume the delay");
  clock.advance(1000);
  await reply(0, 0, built(0, 0));
  return pendingDeadline();
}
await enterTimed();
clock.advance(200);
play.onclick();
await reply(0, 0, built(0, 0));
play.onclick();
range.valueAsNumber = 0.75;
range.oninput();
await reply(0, 0.75, built(0, 0));
clock.advance(299);
assert.equal(requests.length, 0, "just before the deadline the slide is still held");
shown(0, 0.75);
clock.advance(1);
assert.equal(requests.length, 1, "at the deadline the transition starts despite the pending click build");
assert.equal(requests[0].message.options?.outgoingBuildPlayed, 0, "timed departure keeps the click build unplayed");
transitionDisplay(incomingNotes);
await replyTransition(0, { outgoingBuildPlayed: 0 });
transitionDisplay(incomingNotes, 0);
clock.advance(500);
await replyTransition(0.5, { outgoingBuildPlayed: 0 });
transitionDisplay(incomingNotes, 0.5);
clock.advance(500);
await replyTransition(1, { outgoingBuildPlayed: 0 });
await reply(1, 0);
shown(1, 0);
clock.advance(249);
assert.equal(requests.length, 0, "the static slide holds until its own deadline");
clock.advance(1);
await reply(2, 0);
shown(2, 0);
assert.equal(timers.size, 0, "the final slide does not arm a deadline");
clock.advance(1000);
assert.equal(requests.length, 0);
toggle.onclick();

const clickOnly = slides[0];
slides[0] = { ...clickOnly, duration: 0, buildDurations: undefined,
  transition: { type: "NONE", duration: 0, delay: 0 } };
ws.update(timed);
toggle.onclick();
await reply(0, 0);
shown(0, 0);
assert.equal(timers.size, 1, "the first painted frame arms a zero-delay deadline");
clock.advance(0);
await reply(1, 0);
shown(1, 0);
toggle.onclick();
console.log("PASS zero-delay DECK advances after its first frame without waiting");

slides[0] = { ...clickOnly, autoplay: true, automaticBuild: true };
ws.update(timed);
toggle.onclick();
await reply(0, 0, built(0, 0));
clock.advance(500);
await reply(0, 0.5, built(0, 0));
await replyTransition(0, { outgoingTimelineTime: 0.5, playing: true, outgoingBuildPlayed: 1 });
toggle.onclick();
slides[0] = clickOnly;

const canceledByNext = await enterTimed();
next.onclick();
assert.equal(timers.size, 0);
canceledByNext();
await reply(0, 0, built(1, 0));
clock.advance(1000);
await reply(0, 0, built(1, 1));
assert.equal(timers.size, 0, "later frames do not re-arm a canceled deadline");
assert.equal(ws.presentation.slide.id, "blue");
toggle.onclick();

for (const dismiss of [() => prev.onclick(), () => key("Escape"), () => toggle.onclick(),
  () => ws.update({ ...timed, page: "other", visit: 3 }), () => ws.activate("two", true)]) {
  const canceled = await enterTimed();
  dismiss();
  assert.equal(timers.size, 0);
  canceled();
  assert.equal(requests.length, 0, "an invalidated timer callback has no effect");
  if (ws.presentation) toggle.onclick();
  if (ws.active === "two") ws.activate("one", true);
}
assert.equal(frames.size, 0);
assert(bitmaps.every(bitmap => bitmap.closed));
assert.deepEqual(timed, beforeTimed, "timed playback leaves the document projection and history unchanged");
console.log("PASS timed advance at the deadline, unplayed build, static cut, final slide and stale timers without edits");

slides = slides.map(({ id }) => ({ id, duration: 0 }));
const keyboard = projection(slides);
const beforeKeyboard = structuredClone(keyboard);
next.tagName = "BUTTON";
range.tagName = "INPUT";
key("Home", { handled: false });
key("End", { handled: false });
assert.equal(requests.length, 0, "boundary keys cannot open a closed presenter");
ws.update(keyboard);
toggle.onclick();
await reply(0, 0);
for (const [route, target] of [[" ", 1], ["Enter", 2], ["ArrowUp", 1], ["ArrowDown", 2], ["Home", 0], ["End", 2]]) {
  key(route);
  await reply(target, 0);
  shown(target, 0);
}
key("Home");
await reply(0, 0);
for (const route of [" ", "Enter"]) {
  key(route, { target: next, handled: false });
  key(route, { target: range, handled: false });
}
for (const route of ["ArrowUp", "ArrowDown", "Home", "End"]) key(route, { target: range, handled: false });
for (const modifier of ["metaKey", "ctrlKey", "altKey"]) {
  for (const route of ["ArrowRight", "PageDown", "ArrowLeft", "PageUp", "ArrowDown", "ArrowUp", " ", "Enter", "Home", "End"])
    key(route, { [modifier]: true, handled: false });
}
key("Tab", { handled: false });
assert.equal(requests.length, 0, "unhandled keys do not sample another slide");
shown(0, 0);
key("Escape");
assert.equal(focused, toggle);
assert.deepEqual(keyboard, beforeKeyboard, "keyboard navigation leaves the document projection and history unchanged");

slides = timed.presentationSlides.slides;
const canceledByHome = await enterTimed();
key("Home");
assert.equal(timers.size, 0, "Home clears the armed deadline even on the first slide");
canceledByHome();
assert.equal(requests.length, 0);
next.onclick();
await reply(0, 0, built(1, 0));
next.onclick();
await replyTransition(0, { outgoingTimelineTime: 0 });
const transitionBitmap = bitmaps.at(-1);
key("Home");
assert.equal(ws.presentation.transition, null, "Home cancels the active transition on the first slide");
assert(transitionBitmap.closed);
assert.equal(frames.size, 0);
await reply(0, 0, outgoing);
shown(0, 0);
assert.equal(timers.size, 0, "restoring the slide does not re-arm its canceled deadline");
next.onclick();
await replyTransition(0, { outgoingTimelineTime: 0 });
key("End");
await reply(2, 0);
shown(2, 0);
assert.equal(ws.presentation.transition, null, "End jumps directly to the last slide during a transition");
assert.equal(frames.size, 0);
key("Home");
await reply(0, 0, built(0, 0));
const canceledByEnd = pendingDeadline();
key("End");
await reply(2, 0);
canceledByEnd();
assert.equal(timers.size, 0, "End clears the outgoing timed deadline");
assert.equal(requests.length, 0);
key("Escape");
assert(bitmaps.every(bitmap => bitmap.closed));
assert.deepEqual(timed, beforeTimed, "keyboard interruption leaves the document projection and history unchanged");
console.log("PASS keyboard routes, interactive controls and modifiers, transition and deadline cancellation without edits");

const copyLink = {};
deckWorkspace.find = () => copyLink;
for (const [language, labels] of Object.entries(copyLabels)) {
  deckWorkspace.copyText = labels;
  for (const [extension, format] of [["FIG", "FIG"], ["jam", "JAM"], ["DECK", "DECK"], ["", "FIG"]]) {
    copyLink.download = extension ? "Roadmap." + extension : "";
    deckWorkspace.labelCopyDownload();
    assert.equal(copyLink.textContent, labels.download.replace("FIG", format));
  }
  assert.deepEqual(documentErrors[language].unsupported.match(/\.(fig|jam|deck)/g), [".fig", ".jam", ".deck"]);
}
await assert.rejects(deckWorkspace.open({ name: "Roadmap.txt" }), { kind: "unsupported" });
assert.equal(openRequests.length, 1, "an unsupported extension does not reach the worker");
console.log("PASS localized copy captions and file type guidance for FIG, JAM and DECK");

const openingNotes = "Opening cue\n<strong>Read this literally.</strong>";
const finalNotes = "Closing cue";
slides = [
  { id: "blue", duration: 0, notes: openingNotes, transition: { type: "PUSH_FROM_RIGHT", duration: 1, delay: 0.5 } },
  { id: "green", duration: 0 },
  { id: "red", duration: 0, notes: finalNotes },
  { id: "invalid-notes", duration: 0, notes: { text: "Not a string" } },
];
const noted = projection(slides);
const beforeNotes = structuredClone(noted);
ws.update(noted);
toggle.onclick();
shownNotes(openingNotes);
for (const [language, labels] of Object.entries(presentationLabels)) {
  assert.equal(typeof labels[8], "string");
  assert(labels[8].length > 0);
  ws.language = language;
  ws.syncPresentationControl();
  shownNotes(openingNotes, labels[8]);
}
ws.language = "en";
ws.syncPresentationControl();
await reply(0, 0);
clock.advance(500);
transitionDisplay("");
await replyTransition(0, { outgoingTimelineTime: 0, outgoingBuildPlayed: 0 });
transitionDisplay("", 0);
clock.advance(500);
await replyTransition(0.5, { outgoingTimelineTime: 0, outgoingBuildPlayed: 0 });
transitionDisplay("", 0.5);
clock.advance(500);
await replyTransition(1, { outgoingTimelineTime: 0, outgoingBuildPlayed: 0 });
await reply(1, 0);
shownNotes("");
next.onclick();
await reply(2, 0);
shownNotes(finalNotes);
key("End");
await reply(3, 0);
shownNotes("");
key("Home");
await reply(0, 0);
shownNotes(openingNotes);
key("Escape");
shownNotes("");
clearedDisplay();
assert.equal(focused, toggle);
assert.equal(frames.size, 0);
assert.equal(timers.size, 0);
assert.equal(requests.length, 0, "showing notes sends no additional worker messages");
assert.deepEqual(noted, beforeNotes, "showing notes does not mutate the document projection");
console.log("PASS localized read-only notes through timed transitions, navigation and Escape without edits");

const editor = find(".slide-notes-editor"), picker = find(".slide-notes-editor select");
const field = find(".slide-notes-editor textarea");
const editableSlides = slides.slice(0, 2).map((slide, index) => ({ ...slide, name: ["Blue", "Green"][index], notesEditable: true }));
const editBefore = projection(editableSlides);
ws.update(editBefore);
assert.equal(editor.hidden, false, "speaker notes editor is visible outside presentation");
assert.equal(picker.value, "blue");
assert.equal(field.attrs["aria-label"], "Speaker notes");
assert.equal(field.value, openingNotes);
picker.value = "green";
picker.onchange();
assert.equal(field.value, "");
picker.value = "blue";
picker.onchange();
const edits = [];
ws.clearNudge = noOp;
ws.pendingEdits = [];
ws.run = async work => work();
ws.applyOnce = async intent => {
  edits.push(intent);
  await settle();
  const nextSlides = intent.kind === "undo" ? editableSlides :
    editableSlides.map(slide => slide.id === intent.id ? { ...slide, notes: intent.notes } : slide);
  ws.update({ ...projection(nextSlides), revision: 7 + edits.length });
};
const editedNotes = "Edited cue\n第二行";
function beforeUnloadPrevented() {
  const event = new Event("beforeunload", { cancelable: true });
  ws.beforeUnload(event);
  return event.defaultPrevented;
}
assert.equal(beforeUnloadPrevented(), false, "saved notes do not block reload");
field.value = editedNotes;
assert.equal(beforeUnloadPrevented(), true, "a notes draft blocks reload even on a clean document");
console.log("PASS reload warns only when the clean document has a speaker-notes draft");
await Promise.all([field.onchange(), toggle.onclick()]);
assert.deepEqual(edits, [{ kind: "slideNotes", id: "blue", notes: editedNotes }], "notes editor forwards the edited value");
assert.equal(editor.hidden, true);
shownNotes(editedNotes);
await reply(0, 0, { revision: 8 });
field.value = "Cannot edit during playback";
await field.onchange();
assert.equal(edits.length, 1);
toggle.onclick();
await ws.apply({ kind: "undo" });
assert.equal(field.value, openingNotes);
toggle.onclick();
shownNotes(openingNotes);
await reply(0, 0, { revision: 9 });
toggle.onclick();
ws.update({ ...editBefore, page: "next", selection: ["green"] });
assert.equal(picker.value, "green");
assert.equal(field.value, "");
console.log("PASS inspector notes editor submits through applyOnce, hides during playback and refreshes on undo and page change");

const skip = find(".slide-skip"), earlier = find(".slide-earlier"), later = find(".slide-later");
const addSlide = find(".slide-add");
const duplicateSlide = find(".slide-duplicate");
const deleteSlide = find(".slide-delete");
assert(source.includes('class="slide-delete"'), "missing Delete slide button");
assert.equal(deleteSlide.hidden, true, "non-DECK notes editor has no Delete slide action");
assert(source.includes('class="slide-duplicate"'), "missing Duplicate slide button");
assert.equal(duplicateSlide.hidden, true, "non-DECK notes editor has no Duplicate slide action");
assert(source.includes('class="slide-add"'), "missing Add slide button");
assert.equal(addSlide.hidden, true, "non-DECK notes editor has no Add slide action");
assert.equal(find(".slide-moves").hidden, true, "non-DECK notes editor has no reorder buttons");
assert.equal(skip.hidden, true, "non-DECK notes editor has no skip button");
assert.equal(find(".slide-resize-editor").hidden, true, "non-DECK notes editor has no resize action");
const deckRows = [{ ...editableSlides[0], rowId: "section-a", rowNumber: 1, skipped: false, laterId: "green" },
  { ...editableSlides[1], rowId: "section-a", rowNumber: 1, skipped: true, earlierId: "blue" }];
const deckProjection = (rows, revision = 9) => ({
  ...projection(rows.filter(slide => !slide.skipped)), revision, deckSlideEditorRows: rows,
});
const filmstrip = find(".slide-filmstrip");
assert.equal(filmstrip.hidden, true, "not a DECK");
const filmstripDeck = deckProjection([...deckRows, { ...deckRows[0], id: "red", name: "Red", rowId: "section-b", rowNumber: 2 }]);
const requestsBeforeFilmstrip = requests.length;
holdThumbnails = true;
ws.update(filmstripDeck);
assert.equal(filmstrip.hidden, false);
assert.deepEqual(filmstrip.children.map(group => group.attrs["aria-label"]), ["Row 1", "Row 2"]);
const [blueOption, greenOption, redOption] = filmstrip.children.flatMap(group => group.children.slice(1));
assert.deepEqual([blueOption?.dataset.slideId, greenOption?.dataset.slideId, redOption?.dataset.slideId],
  ["blue", "green", "red"], "filmstrip retains skipped slides in editor row order");
assert.equal(greenOption.children[1].textContent, "Skipped");
assert.equal(blueOption.children.length, 2, "filmstrip option includes a thumbnail");
const [bluePreview, greenPreview, redPreview] = [blueOption, greenOption, redOption].map(option => option.lastElementChild);
for (const preview of [bluePreview, greenPreview, redPreview]) assert.equal(preview.attrs["aria-hidden"], "true");
async function thumbnail(slideId, { page = "page", visit = 2, revision = 9, worker = firstWorker, error } = {}) {
  assert.equal(thumbnailRequests.length, 1, "only one thumbnail request is in flight");
  const sample = thumbnailRequests.shift();
  assert.equal(sample.worker, worker);
  assert.deepEqual(sample.message, { op: "slideThumbnail", slideId, page, visit, revision, activePane: 0 });
  if (error) sample.reject(Error(error));
  else sample.resolve(sample.result);
  await settle();
}
await thumbnail("blue");
assert.equal(canvases.get(bluePreview).length, 1);
assert(canvases.get(bluePreview)[0].closed);
await thumbnail("green");
assert.equal(canvases.get(greenPreview).length, 1, "the skipped slide has a rendered preview");
await thumbnail("red");
function filmstripPick(option) {
  assert.equal(focused, option);
  assert.equal(option.attrs["aria-selected"], "true");
  assert.equal(option.tabIndex, 0);
  assert.equal(picker.value, option.dataset.slideId);
}
greenOption.onclick();
filmstripPick(greenOption);
assert.equal(blueOption.tabIndex, -1);
assert.equal(skip.textContent, "Unskip slide");
function filmstripKey(from, key, to) {
  let prevented = false;
  from.onkeydown({ key, preventDefault() { prevented = true; }, stopPropagation: noOp });
  assert(prevented);
  filmstripPick(to);
}
filmstripKey(greenOption, "ArrowDown", redOption);
filmstripKey(redOption, "Home", blueOption);
filmstripKey(blueOption, "End", redOption);
filmstripKey(redOption, "ArrowUp", greenOption);
assert.equal(ws.state.revision, 9);
assert.equal(ws.state.dirty, false);
assert.deepEqual(ws.state.presentationSlides.slides.map(({ id }) => id), ["blue", "red"]);
assert.equal(requests.length, requestsBeforeFilmstrip, "picking is local to the inspector");
assert.equal(thumbnailRequests.length, 0, "picking does not rerender thumbnails");
ws.update({ ...filmstripDeck, revision: 10 });
await thumbnail("blue", { revision: 10, error: "Cannot render thumbnail" });
assert.equal(canvases.get(bluePreview).length, 1, "a failed preview did not paint");
await thumbnail("green", { revision: 10 });
assert.equal(canvases.get(greenPreview).length, 2, "a new revision repaints the skipped thumbnail too");
let finishFilmstripNotes;
ws.slideNotesCommit = new Promise(resolve => { finishFilmstripNotes = resolve; });
const pendingFilmstripPick = redOption.onclick();
assert.equal(picker.value, "green", "wait for the notes commit before picking");
ws.update({ ...filmstripDeck, page: "other", visit: 2, revision: 10 });
assert.equal(filmstrip.children[1].children[1], redOption, "same filmstrip options on the new page");
assert.equal(picker.value, "blue");
await thumbnail("red", { revision: 10 });
assert.equal(canvases.get(redPreview).length, 1, "a previous page's reply did not repaint the reused option");
await thumbnail("blue", { page: "other", revision: 10 });
finishFilmstripNotes();
await pendingFilmstripPick;
ws.slideNotesCommit = null;
assert.equal(picker.value, "blue", "pending pick cannot change a different page's pick");
ws.update({ ...deckProjection([filmstripDeck.deckSlideEditorRows[2]]), page: "other", visit: 3 });
assert.equal(picker.value, "red");
greenOption.onclick();
assert.equal(picker.value, "red", "detached option cannot change a different page's pick");
ws.activate("two", true);
assert.equal(filmstrip.hidden, true);
await thumbnail("green", { page: "other", revision: 10 });
assert.equal(canvases.get(greenPreview).length, 2, "a previous tab's reply did not repaint");
ws.activate("one", true);
ws.update({ ...projection([]), page: "empty", visit: 4, canAddFirstSlide: true, deckSlideEditorRows: [] });
assert.equal(filmstrip.hidden, true);
assert.equal(filmstrip.children.length, 0);
assert.equal(find(".slide-add-first").hidden, false);
await thumbnail("red", { page: "other", visit: 3 });
assert.equal(thumbnailRequests.length, 0, "empty decks request no thumbnails");
holdThumbnails = false;
console.log("PASS DECK filmstrip thumbnails include skipped slides, update by revision, and ignore stale replies");
console.log("PASS DECK filmstrip uses editor row order, marks skipped slides, picks locally and clears on empty, page and tab changes");
const foldRows = [...deckRows, { ...deckRows[1], id: "yellow", name: "Yellow", skipped: false },
  filmstripDeck.deckSlideEditorRows[2]];
const foldDeck = deckProjection(foldRows);
const visibleFilmstrip = () => ws.slideFilmstripItems.filter(item => !item.hidden);
ws.update(foldDeck);
assert.equal(visibleFilmstrip().length, 4, "all slides are visible initially");
const disclosure = () => filmstrip.children[0].children[0];
assert.equal(disclosure().type, "button", "multi-slide section offers a disclosure");
assert.notEqual(filmstrip.children[1].children[0].type, "button", "single-slide section needs no disclosure");
assert.equal(disclosure().attrs["aria-expanded"], "true");
const foldRequestStart = requests.length;
const pressFoldKey = (item, key) => item.onkeydown({ key, preventDefault: noOp, stopPropagation: noOp });
disclosure().onclick();
assert.equal(disclosure().attrs["aria-expanded"], "false");
assert.deepEqual(visibleFilmstrip().map(item => item.dataset.slideId), ["blue", "red"], "fold keeps only the section lead");
pressFoldKey(disclosure(), "ArrowRight");
assert.equal(visibleFilmstrip().length, 4);
pressFoldKey(disclosure(), "ArrowLeft");
assert.equal(visibleFilmstrip().length, 2);
disclosure().onclick();
assert.equal(visibleFilmstrip().length, 4);
const [foldBlue, foldGreen, , foldRed] = ws.slideFilmstripItems;
pressFoldKey(foldBlue, "ArrowLeft");
assert.equal(visibleFilmstrip().length, 2);
const reorderedFoldRows = [
  { ...foldRows[3], rowNumber: 1 },
  ...foldRows.slice(0, 3).map(slide => ({ ...slide, rowNumber: 2 })),
];
ws.update(deckProjection(reorderedFoldRows));
assert.deepEqual(visibleFilmstrip().map(item => item.dataset.slideId), ["red", "blue"], "fold follows the section ID after renumbering");
ws.update(foldDeck);
const currentBlue = ws.slideFilmstripItems[0];
pressFoldKey(currentBlue, "ArrowRight");
assert.equal(visibleFilmstrip().length, 4);
pressFoldKey(currentBlue, "ArrowLeft");
pressFoldKey(currentBlue, "ArrowDown");
assert.equal(ws.slideNotesTarget.id, foldRed.dataset.slideId, "arrow navigation passes hidden slides");
ws.update({ ...foldDeck, selection: [foldGreen.dataset.slideId] });
assert.equal(disclosure().attrs["aria-expanded"], "true", "canvas selection opens the hidden slide's section");
assert.equal(ws.slideNotesTarget.id, "green");
assert.equal(visibleFilmstrip().length, 4);
disclosure().onclick();
assert.equal(ws.slideNotesTarget.id, "green", "folding never replaces an inspector pick");
assert.equal(visibleFilmstrip().length, 2);
ws.update({ ...foldDeck, selection: ["green", "red"] });
assert.equal(disclosure().attrs["aria-expanded"], "false", "adding Red does not reveal the already selected Green");
ws.update({ ...foldDeck, selection: ["green"] });
assert.equal(disclosure().attrs["aria-expanded"], "false", "removing Red does not reveal Green either");
ws.update({ ...foldDeck, selection: ["blue", "yellow"] });
assert.equal(visibleFilmstrip().length, 4, "reveal also considers a hidden slide in a multi-selection");
assert.equal(ws.state.revision, foldDeck.revision);
assert.equal(ws.state.dirty, foldDeck.dirty);
assert.deepEqual(requests.slice(foldRequestStart).filter(({ message }) => ["apply", "saveCopy", "history"].includes(message.op)), []);
console.log("PASS DECK filmstrip folding is view-only, survives section renumbering and reveals external picks");

const greenSelected = { ...foldDeck, selection: ["green"], clearedImages: [] };
ws.update(greenSelected);
disclosure().onclick();
const applyOnce = Object.getPrototypeOf(ws).applyOnce.bind(ws);
const resizeHidden = { kind: "slideResize", id: "green", width: 244, height: 180, fit: "scale" };
const resizingHidden = applyOnce(resizeHidden);
await settle();
assert.deepEqual(requests.at(-1).message.intent, resizeHidden);
const resizedHidden = { ...greenSelected, revision: greenSelected.revision + 1,
  deckSlideEditorRows: foldRows.map(slide => slide.id === "green"
    ? { ...slide, width: resizeHidden.width, height: resizeHidden.height } : slide) };
firstWorker.onmessage({ data: { result: { ...resizedHidden, pickedSlide: "green" } } });
await resizingHidden;
assert.equal(ws.slideNotesTarget.id, "green");
assert.equal(ws.slideNotesTarget.width, 244);
assert.equal(disclosure().attrs["aria-expanded"], "false", "resizing the inspector pick keeps its section folded");
console.log("PASS DECK resizing a hidden inspector pick leaves its section folded");

ws.update(resizedHidden);
assert.equal(visibleFilmstrip().length, 2, "an ordinary refresh keeps the already selected Green hidden");
const match = { nodeId: "green", pageId: resizedHidden.page, field: "name", text: "Green", start: 0, end: 5 };
const findingHidden = applyOnce(null, { op: "revealFind", revision: resizedHidden.revision, match,
  size: { width: 640, height: 480 }, zoom: 2 });
await settle();
assert.equal(requests.at(-1).message.op, "revealFind");
assert.deepEqual(requests.at(-1).message.match, match);
firstWorker.onmessage({ data: { result: resizedHidden } });
await findingHidden;
assert.equal(disclosure().attrs["aria-expanded"], "true", "Find re-picking Green reveals it despite an unchanged selection");
assert.equal(visibleFilmstrip().length, 4);
console.log("PASS DECK Find re-picking a hidden slide opens its section");

const dragDeck = { ...filmstripDeck,
  deckSlideEditorRows: filmstripDeck.deckSlideEditorRows.map(slide => ({ ...slide, canInsertRow: true })) };
ws.update(dragDeck);
let [, dragSkipped, dragRed] = ws.slideFilmstripItems;
assert.equal(typeof dragRed.onpointerdown, "function", "filmstrip option starts a pointer drag");
const pointerWindow = new Map();
const stripListeners = new Map();
filmstrip.addEventListener = (type, listener) => stripListeners.set(type, listener);
filmstrip.removeEventListener = (type, listener) => {
  if (stripListeners.get(type) === listener) stripListeners.delete(type);
};
globalThis.window = {
  addEventListener(type, listener) { pointerWindow.set(type, listener); },
  removeEventListener(type, listener) { if (pointerWindow.get(type) === listener) pointerWindow.delete(type); },
};
let dropOption;
ws.host.shadowRoot.elementFromPoint = () => dropOption && { closest: () => dropOption };
const dragEdits = [];
const applySlide = ws.apply;
ws.apply = intent => dragEdits.push(intent);
const pointer = { pointerId: 1, button: 0, clientX: 0, clientY: 135 };
const sendPointer = (type, props) => pointerWindow.get(type)?.({ ...pointer, type, ...props });
function dragToSkipped() {
  [, dragSkipped, dragRed] = ws.slideFilmstripItems;
  dragSkipped.getBoundingClientRect = () => ({ top: 100, height: 40 });
  dragRed.onpointerdown(pointer);
  dropOption = dragSkipped;
  sendPointer("pointermove", { clientX: 10 });
  assert.equal(dragSkipped.dataset.drop, "after", "hover over bottom half offers placement after skipped slide");
}
dragRed.onpointerdown(pointer);
sendPointer("pointermove", { clientX: 3 });
await sendPointer("pointerup");
await dragRed.onclick({ detail: 1 });
filmstripPick(dragRed);
assert.deepEqual(dragEdits, [], "pointer movement below the threshold still clicks without editing");
dragToSkipped();
await sendPointer("pointerup");
assert.deepEqual(dragEdits.splice(0), [{ kind: "slideMoveRow", id: "red", besideId: "green", side: "after" }]);
assert.equal(dragSkipped.dataset.drop, undefined);
assert.equal(pointerWindow.size, 0);
const [dragBlue] = ws.slideFilmstripItems;
dragBlue.getBoundingClientRect = () => ({ top: 125, height: 40 });
const hitTest = ws.host.shadowRoot.elementFromPoint;
filmstrip.scrollTop = 40;
ws.host.shadowRoot.elementFromPoint = (x, y) => x === 10 && y === 135
  ? { closest: () => filmstrip.scrollTop ? dragSkipped : dragBlue } : null;
dragToSkipped();
filmstrip.scrollTop = 0;
stripListeners.get("scroll")?.();
assert.equal(dragBlue.dataset.drop, "before", "scroll moves the marker to the slide under the stationary pointer");
assert.equal(dragSkipped.dataset.drop, undefined);
await sendPointer("pointerup", { clientX: 10 });
assert.deepEqual(dragEdits.splice(0), [{ kind: "slideMoveRow", id: "red", besideId: "blue", side: "before" }]);
assert.equal(dragBlue.dataset.drop, undefined);
assert.equal(stripListeners.size, 0);
ws.host.shadowRoot.elementFromPoint = hitTest;
for (const cancel of ["self", "outside", "protected", "pointercancel", "released", "Escape", "blur",
  "revision", "page", "visit", "tab", "busy", "presentation", "hidden"]) {
  ws.update(dragDeck);
  dragToSkipped();
  if (cancel === "self") dropOption = dragRed;
  if (cancel === "outside") dropOption = null;
  if (cancel === "protected") ws.update({ ...dragDeck, deckSlideEditorRows: dragDeck.deckSlideEditorRows.map(
    slide => slide.id === "green" ? { ...slide, canInsertRow: false } : slide) });
  if (cancel === "pointercancel") await sendPointer("pointercancel");
  if (cancel === "released") sendPointer("pointermove", { buttons: 0 });
  if (cancel === "Escape") pointerWindow.get("keydown")({ key: cancel, preventDefault: noOp, stopPropagation: noOp });
  if (cancel === "blur") pointerWindow.get("blur")();
  if (cancel === "revision") ws.update({ ...dragDeck, revision: 10 });
  if (cancel === "page") ws.update({ ...dragDeck, page: "other" });
  if (cancel === "visit") ws.update({ ...dragDeck, visit: 3 });
  if (cancel === "tab") ws.activate("two", true);
  if (cancel === "busy") ws.busy = true;
  if (cancel === "presentation") {
    ws.presentation = {};
    ws.syncSlideNotesEditor();
  }
  if (cancel === "hidden") ws.syncSlideFilmstrip([]);
  await sendPointer("pointerup");
  assert.equal(dragSkipped.dataset.drop, undefined, cancel);
  assert.deepEqual(dragEdits, [], cancel);
  assert.equal(pointerWindow.size, 0, cancel);
  assert.equal(stripListeners.size, 0, cancel);
  if (cancel === "tab") ws.activate("one", true);
  ws.busy = false;
  ws.presentation = null;
}
ws.update(dragDeck);
const [, notesSkipped, notesRed] = ws.slideFilmstripItems;
notesSkipped.getBoundingClientRect = () => ({ top: 100, height: 40 });
let finishDropNotes;
ws.slideNotesCommit = new Promise(resolve => { finishDropNotes = resolve; });
ws.busy = true;
notesRed.onpointerdown(pointer);
dropOption = notesSkipped;
sendPointer("pointermove", { clientX: 10 });
const pendingDrop = sendPointer("pointerup");
assert.deepEqual(dragEdits, [], "drop waits for an in-flight notes commit");
ws.busy = false;
ws.update({ ...dragDeck, revision: 10 });
finishDropNotes();
await pendingDrop;
assert.deepEqual(dragEdits, [], "a notes commit advancing the revision cancels the drop");
assert.equal(pointerWindow.size, 0);
ws.slideNotesCommit = null;
ws.apply = applySlide;
delete globalThis.window;
console.log("PASS DECK filmstrip drag places beside skipped slides and cancels invalid or stale drops");
ws.update(deckProjection(deckRows));
await settle();
const fallbackPreview = filmstrip.children[0].children[1].lastElementChild;
const { page, visit, revision, dirty, selection } = ws.state;
const oldApplyOnce = ws.applyOnce;
ws.applyOnce = Object.getPrototypeOf(ws).applyOnce;
ws.command("retryFonts");
await settle();
const retry = requests.at(-1);
assert.equal(retry.worker, firstWorker);
assert.equal(retry.message.op, "fonts");
assert.equal(retry.message.retry, true);
assert.equal(retry.message.revision, revision);
assert.equal(canvases.get(fallbackPreview).length, 1, "retry waits for the font redraw before repainting thumbnails");
firstWorker.onmessage({ data: { result: { ...deckProjection(deckRows), clearedImages: [] } } });
await settle();
ws.applyOnce = oldApplyOnce;
assert.equal(ws.retryingFonts, false);
assert.deepEqual({ page: ws.state.page, visit: ws.state.visit, revision: ws.state.revision,
  dirty: ws.state.dirty, selection: ws.state.selection }, { page, visit, revision, dirty, selection });
assert.equal(canvases.get(fallbackPreview).length, 2, "font recovery repaints thumbnails without a revision change");
console.log("PASS DECK filmstrip refreshes after Retry fonts without changing the document revision");
assert.deepEqual(picker.children.map(option => option.value), ["blue", "green"]);
picker.value = "green";
picker.onchange();
assert.equal(skip.textContent, "Unskip slide");
ws.applyOnce = async intent => {
  edits.push(intent);
  ws.update(deckProjection(intent.kind === "undo" ? deckRows :
    deckRows.map(slide => slide.id === intent.id ? { ...slide, skipped: intent.skipped } : slide), 9 + edits.length));
};
await skip.onclick();
assert.deepEqual(edits.at(-1), { kind: "slideSkip", id: "green", skipped: false }, "skip editor sends the reversed flag");
assert.equal(picker.value, "green");
assert.equal(skip.textContent, "Skip slide");
await ws.apply({ kind: "undo" });
assert.equal(skip.textContent, "Unskip slide");
toggle.onclick();
assert.equal(editor.hidden, true);
const beforeBlockedSkip = edits.length;
await addSlide.onclick();
await duplicateSlide.onclick();
await skip.onclick();
await earlier.onclick();
assert.equal(edits.length, beforeBlockedSkip);
toggle.onclick();
ws.update(deckProjection(deckRows.map(slide => ({ ...slide, skipped: true }))));
assert.equal(editor.hidden, false, "an all-skipped deck remains editable");
assert.equal(skip.textContent, "Unskip slide");
picker.value = "green";
picker.onchange();
assert.equal(earlier.disabled, false);
assert.equal(later.disabled, true);
await later.onclick();
assert.equal(edits.length, beforeBlockedSkip);
await earlier.onclick();
assert.deepEqual(edits.at(-1), { kind: "slideReorder", id: "green", besideId: "blue" },
  "move earlier targets the adjacent slide");
console.log("PASS DECK reorder is available for skipped slides and blocked at the row end and during playback");
const nextRow = find(".slide-next-row");
assert.equal(nextRow.disabled, true);
ws.update(deckProjection([deckRows[0], { ...deckRows[1], nextRowEndId: "red" },
  { id: "red", name: "Red", rowNumber: 2, skipped: false }]));
assert.equal(find(".slide-previous-row").disabled, true);
assert.equal(nextRow.disabled, false);
await nextRow.onclick();
assert.deepEqual(edits.at(-1), { kind: "slideMoveRow", id: "green", afterId: "red" });
console.log("PASS moving a skipped slide to the next row uses the destination anchor");
const newRow = find(".slide-new-row");
assert.equal(newRow.disabled, true);
ws.update(deckProjection([deckRows[0], { ...deckRows[1], canMoveToNewRow: true }]));
assert.equal(newRow.disabled, false);
await newRow.onclick();
assert.deepEqual(edits.at(-1), { kind: "slideNewRow", id: "green" });
console.log("PASS skipped slide moves to a new row without an anchor");
const position = find(".slide-row-position");
ws.update({ ...deckProjection([deckRows[0], { ...deckRows[1], canMoveToNewRow: true, canInsertRow: true }]),
  deckRowTargets: [{ id: "opening", rowNumber: 1, name: "Opening" }] });
position.value = "opening";
position.onchange();
await newRow.onclick();
assert.deepEqual(edits.at(-1), { kind: "slideNewRow", id: "green", beforeId: "opening" });
console.log("PASS skipped slide moves to a new row before the chosen section");
const destination = find(".slide-destination");
const choices = deckProjection([
  ...deckRows.map(slide => ({ ...slide, canInsertRow: true })),
  { id: "locked", name: "Red", rowNumber: 2, skipped: false, canInsertRow: false },
  { id: "red", name: "Red", rowNumber: 3, skipped: true, canInsertRow: true },
  { id: "pink", name: "Red", rowNumber: 3, skipped: false, canInsertRow: true },
]);
for (const side of ["before", "after"]) {
  const button = find(".slide-" + side);
  ws.update(choices);
  assert.deepEqual(destination.children.map(option => option.value), ["", "red", "pink"]);
  assert.equal(button.disabled, true);
  destination.value = "red";
  destination.onchange();
  assert.equal(button.disabled, false);
  await button.onclick();
  assert.deepEqual(edits.at(-1), { kind: "slideMoveRow", id: "green", besideId: "red", side });
}
console.log("PASS skipped slide moves to either side of the selected skipped anchor across rows");
ws.update(choices);
picker.value = "locked";
picker.onchange();
assert.equal(addSlide.disabled, true);
assert.equal(duplicateSlide.disabled, true);
picker.value = "green";
picker.onchange();
assert.equal(addSlide.disabled, false);
await addSlide.onclick();
assert.deepEqual(edits.at(-1), { kind: "slideAdd", id: "green" });
console.log("PASS Add slide targets the picked skipped slide and respects locked rows");
ws.update(choices);
picker.value = "green";
picker.onchange();
assert.equal(duplicateSlide.disabled, false);
await duplicateSlide.onclick();
assert.deepEqual(edits.at(-1), { kind: "slideDuplicate", id: "green" });
console.log("PASS Duplicate slide targets the picked skipped slide and respects locked rows");
ws.update(choices);
picker.value = "locked";
picker.onchange();
assert.equal(deleteSlide.disabled, true);
picker.value = "green";
picker.onchange();
assert.equal(deleteSlide.disabled, false);
assert.equal(deleteSlide.textContent, "Delete slide");
await deleteSlide.onclick();
assert.deepEqual(edits.at(-1), { kind: "slideDelete", id: "green" });
ws.update(deckProjection([{ ...deckRows[0], canInsertRow: true, laterId: null }]));
assert.equal(deleteSlide.disabled, false, "Core allows deleting the last slide");
console.log("PASS Delete slide targets the picked skipped slide, respects locked rows and allows an empty deck");
ws.update({ ...projection([]), page: "empty", deckSlideEditorRows: [] });
assert.equal(editor.hidden, true);
console.log("PASS DECK inspector can unskip, refreshes on history and page change, and is read-only during playback");
const firstSlide = find(".slide-add-first");
assert(source.includes('class="slide-add-first"'), "missing Add first slide button");
assert.equal(firstSlide.hidden, true, "an empty editor projection is insufficient");
ws.update({ ...projection([]), page: "empty", canAddFirstSlide: true, deckSlideEditorRows: [] });
assert.equal(firstSlide.hidden, false);
assert.equal(firstSlide.disabled, false);
assert.equal(firstSlide.textContent, "Add first slide");
assert.equal(editor.hidden, true, "no anchor-dependent actions in an empty DECK");
const beforeBusyAdd = edits.length;
ws.busy = true;
ws.syncSlideNotesEditor();
assert.equal(firstSlide.disabled, true);
await firstSlide.onclick();
assert.equal(edits.length, beforeBusyAdd);
ws.busy = false;
ws.syncSlideNotesEditor();
await firstSlide.onclick();
assert.deepEqual(edits.at(-1), { kind: "slideAddFirst" }, "empty DECK sends an anchorless intent");
ws.update(choices);
assert.equal(firstSlide.hidden, true);
console.log("PASS only an eligible empty DECK can send Add first slide without an anchor");
const resizeRows = deckRows.map(slide => ({ ...slide, width: 320, height: 180, canResize: true }));
const resize = find(".slide-resize"), width = find(".slide-width"), height = find(".slide-height");
const scale = find(".slide-scale-content input");
ws.update(deckProjection(resizeRows));
picker.value = "green";
picker.onchange();
assert.equal(find(".slide-resize-editor").hidden, false);
assert.equal(resize.textContent, "Resize slide");
assert.deepEqual([+width.value, +height.value, scale.checked, resize.disabled], [320, 180, true, true]);
const beforeResize = edits.length;
for (const invalid of ["", 0.5, Infinity]) {
  width.value = invalid;
  width.oninput();
  assert.equal(resize.disabled, true);
  await resize.onclick();
}
width.value = 244.5;
width.oninput();
assert.equal(resize.disabled, false);
let finishNotes;
ws.slideNotesCommit = new Promise(resolve => { finishNotes = resolve; });
const staleResize = resize.onclick();
picker.value = "blue";
picker.onchange();
finishNotes();
await staleResize;
ws.slideNotesCommit = null;
assert.equal(edits.length, beforeResize, "invalid drafts and stale picks must not resize");
picker.value = "green";
picker.onchange();
ws.applyOnce = async intent => {
  edits.push(intent);
  ws.update({ ...deckProjection(resizeRows.map(slide => slide.id === intent.id
    ? { ...slide, width: intent.width, height: intent.height } : slide), 20 + edits.length), pickedSlide: intent.id });
};
width.value = 244.5;
width.oninput();
await resize.onclick();
assert.deepEqual(edits.at(-1), { kind: "slideResize", id: "green", width: 244.5, height: 180, fit: "scale" },
  "resize targets the picked skipped slide");
assert.equal(picker.value, "green");
assert.equal(resize.disabled, true);
height.value = 200;
height.oninput();
scale.checked = false;
await resize.onclick();
assert.deepEqual(edits.at(-1), { kind: "slideResize", id: "green", width: 244.5, height: 200, fit: "constraints" });
ws.busy = true;
ws.syncSlideNotesEditor();
assert.equal(resize.disabled && width.disabled && height.disabled && scale.disabled, true);
ws.busy = false;
toggle.onclick();
assert.equal(find(".slide-resize-editor").hidden, true, "presenting hides resize");
toggle.onclick();
ws.update(deckProjection(resizeRows.map(slide => ({ ...slide, canResize: false }))));
assert.equal(resize.disabled && width.disabled && height.disabled && scale.disabled, true);
ws.update(deckProjection([]));
assert.equal(find(".slide-resize-editor").hidden, true, "empty decks have no resize action");
console.log("PASS resize keeps the picked slide, supports both fit modes and rejects invalid, stale and protected edits");
const preset = find(".slide-size-preset");
const presetRows = (width, height, canResize = true) => resizeRows.map(slide =>
  slide.id === "green" ? { ...slide, width, height, canResize } : slide);
const presetCases = [
  ["wide", 1920, 1080, "16:9 · 1920×1080"],
  ["standard", 1440, 1080, "4:3 · 1440×1080"],
  ["square", 1080, 1080, "Square · 1080×1080"],
  ["portrait", 1080, 1920, "Portrait · 1080×1920"],
];
for (const [id, w, h] of [...presetCases, ["", 1080, 1081]]) {
  ws.update(deckProjection(presetRows(w, h)));
  picker.value = "green";
  picker.onchange();
  assert.equal(preset.value, id);
}
assert.deepEqual(preset.children.map(({ value, text }) => [value, text]),
  [["", "Custom"], ...presetCases.map(([id, , , label]) => [id, label])]);
assert.equal(preset.attrs["aria-label"], "Slide size preset");
ws.language = "fr";
ws.syncSlideNotesEditor();
assert.equal(preset.attrs["aria-label"], "Taille de diapositive prédéfinie");
assert.deepEqual(preset.children.map(({ text }) => text),
  ["Personnalisé", "16:9 · 1920×1080", "4:3 · 1440×1080", "Carré · 1080×1080", "Portrait · 1080×1920"]);
ws.language = "en";
ws.syncSlideNotesEditor();
const beforePreset = edits.length;
await preset.onchange();
assert.equal(edits.length, beforePreset, "Custom must not resize");
scale.checked = true;
preset.value = "square";
ws.slideNotesCommit = new Promise(resolve => { finishNotes = resolve; });
const stalePreset = preset.onchange();
picker.value = "blue";
picker.onchange();
finishNotes();
await stalePreset;
ws.slideNotesCommit = null;
assert.equal(edits.length, beforePreset, "a stale pick must not apply a preset");
picker.value = "green";
picker.onchange();
preset.value = "square";
ws.slideNotesCommit = new Promise(resolve => { finishNotes = resolve; });
const pendingPreset = preset.onchange();
ws.syncSlideNotesEditor();
assert.equal(edits.length, beforePreset, "a preset must wait for the notes commit");
finishNotes();
await pendingPreset;
ws.slideNotesCommit = null;
assert.deepEqual(edits.at(-1), { kind: "slideResize", id: "green", width: 1080, height: 1080, fit: "scale" });
assert.equal(preset.value, "square");
await preset.onchange();
assert.equal(edits.length, beforePreset + 1, "an already-matching preset must not resize");
scale.checked = false;
preset.value = "portrait";
await preset.onchange();
assert.deepEqual(edits.at(-1), { kind: "slideResize", id: "green", width: 1080, height: 1920, fit: "constraints" });
assert.equal(preset.value, "portrait");
ws.busy = true;
ws.syncSlideNotesEditor();
assert.equal(preset.disabled, true);
preset.value = "standard";
await preset.onchange();
ws.busy = false;
ws.update(deckProjection(presetRows(1080, 1920, false)));
assert.equal(preset.disabled, true);
preset.value = "wide";
await preset.onchange();
ws.update(deckProjection([]));
assert.equal(preset.disabled, true);
assert.equal(edits.length, beforePreset + 2, "disabled presets must not resize");
console.log("PASS slide size presets match dimensions, resize the picked slide in both fit modes and reject stale or disabled edits");

const stageToggle = find(".slide-stage-toggle");
const stageHeader = find(".slide-filmstrip-header");
ws.update({ ...deckProjection([]), documentKind: "slides" });
assert.equal(stageHeader.hidden, false);
assert.equal(stageToggle.disabled, true, "empty DECK shows an unavailable stage toggle");
stageToggle.onclick();
assert.equal(ws.stagedSlide(), undefined);
ws.update(projection());
assert.equal(stageHeader.hidden, true, "non-DECKs have no stage toggle");

const figSource = readFileSync(new URL("../../engine/fig-document.mjs", import.meta.url), "utf8");
const engineFunction = name => {
  const start = figSource.indexOf("function " + name + "(");
  assert(start >= 0, `missing engine function ${name}`);
  return figSource.slice(start, figSource.indexOf("\n}", start) + 2);
};
const projectStage = new Function("graph", "getWorldMatrix", "getAxisAlignedWorldBounds", "paintShows",
  "clipsChildren", "isClipboardShape", [
    "container", "outlineShape", "clipboardPageShape", "clipboardHitOutline", "slideStageRow",
  ].map(engineFunction).join("\n") + "\nreturn slideStageRow;");
const identityAxes = [1, 0, 0, 1, 0, 0];
globalThis.DOMMatrix ??= class {
  constructor(axes) { assert.deepEqual(axes, identityAxes); }
  inverse() { return this; }
  transformPoint(point) { return point; }
};
const stageRows = (greenWidth = 200) => filmstripDeck.deckSlideEditorRows.map((row, i) => {
  const x = 50 + i * 260, y = 100;
  const width = i === 1 ? greenWidth : 200, height = 100;
  const node = (id, type, dx, dy, width, height, children = []) => ({
    id, type, x: x + dx, y: y + dy, width, height, children, layoutMode: "NONE",
    visible: true, fills: [{ visible: true }], strokes: [],
  });
  const slide = node(row.id, "SLIDE", 0, 0, width, height, [
    node(row.id + "-child", "TEXT", 10, 10, 20, 20),
    node(row.id + "-frame", "FRAME", 40, 10, 30, 30, [node(row.id + "-frame-child", "TEXT", 45, 15, 20, 20)]),
    node(row.id + "-under", "TEXT", 90, 10, 50, 50),
    node(row.id + "-ellipse", "ELLIPSE", 90, 10, 50, 50),
  ]);
  const byId = new Map();
  const visit = n => { byId.set(n.id, n); n.children.forEach(visit); };
  visit(slide);
  const stage = projectStage({ getChildren: id => byId.get(id).children },
    n => [1, 0, n.x, 0, 1, n.y], ({ x, y, width, height }) => ({ x, y, width, height }),
    paint => paint.visible, n => n.type === "SLIDE", type => type === "ELLIPSE")(slide);
  return { ...row, width, height, stage };
});
const stageProjection = (deck = stageRows(), rest = {}) => ({
  ...deckProjection(deck, 30), documentKind: "slides", incarnation: 42, undo: "Existing edit",
  rows: [{ id: "grid", x: 0, y: 0, width: 1000, height: 500 },
    { id: "outside", x: 280, y: 120, width: 20, height: 20 }],
  ...rest,
});
const canvas = ws.panes[0].canvas;
const clips = [];
let transform, path, paintedClip, gridDraws = 0;
const context = { canvas, save: noOp, restore: noOp, beginPath: noOp,
  translate: noOp, transform: noOp,
  resetTransform: noOp, setTransform(a, b, c, d, e, f) { transform = { a, e, f }; },
  getTransform: () => transform,
  rect(...box) { path = box; }, clip() { clips.push(path); },
  fillRect: noOp, strokeRect: noOp, moveTo: noOp, lineTo: noOp, stroke: noOp, setLineDash: noOp,
  drawImage(bitmap, ...args) {
    if (bitmap === gridBitmap) gridDraws++;
    else if (args.length === 4) paintedClip = clips.at(-1);
  } };
const gridBitmap = { width: 1000, height: 500 };
Object.assign(canvas, { style: {}, dataset: {}, getContext: () => context,
  previousElementSibling: { ...element(), style: {} },
  nextElementSibling: { ...element(), style: {} } });
Object.assign(ws.panes[0], { map: {}, section: { querySelector: () => null }, zoom: { options: [{}] } });
globalThis.devicePixelRatio = 1;
ws.hideMinimap = true;
ws.statuses.place = noOp;
ws.renderLayers = noOp;
ws.tabs.get(ws.active).hideRulers = true;
ws.tabs.get("two").hideRulers = true;
ws.images.set("grid", { bitmap: gridBitmap, dx: 0, dy: 0 });
const normalAsk = ws.ask;
const stageRequests = [];
const stageSamples = [];
let holdStage;
ws.worker = ws.tabs.get(ws.active).worker = worker();
const postStageMessage = ws.worker.postMessage;
ws.worker.postMessage = function (message) {
  if (message.op !== "slideStage") return postStageMessage.call(this, message);
  const { slideId, page, visit, revision, activePane } = message;
  stageRequests.push(message);
  const reply = () => this.onmessage({ data: { result: {
    slideId, page, visit, revision, activePane, data: new Uint8Array([1]),
  } } });
  if (holdStage) holdStage = reply;
  else queueMicrotask(reply);
};
ws.ask = (worker, message) => {
  if (message.op === "samplePresentation") {
    stageSamples.push(message);
    return Promise.resolve({ ...message, slideId: "blue", slideNumber: 1, slideCount: 2,
      data: new Uint8Array([1]) });
  }
  return normalAsk(worker, message);
};
const productPaint = Object.getPrototypeOf(ws).paint.bind(ws);
ws.paint = () => { clips.length = 0; productPaint(); };
const stageEdits = [];
ws.apply = Object.getPrototypeOf(ws).apply.bind(ws);
ws.clearNudge = noOp;
ws.applyOnce = async intent => {
  stageEdits.push(intent);
  assert.equal(intent.kind, "select", "stage navigation submits no document edits");
  ws.update({ ...ws.state, selection: intent.ids });
};
const originalStageState = stageProjection();
ws.update(stageProjection(undefined, { selection: ["outside"] }));
assert.equal(stageToggle.textContent, "Slide view");
assert.equal(stageToggle.disabled, false);
assert.equal(ws.stagedSlide(), undefined, "DECK opens in Grid view");
picker.value = "blue";
picker.onchange();
const gridDrawsBeforeStage = gridDraws;
stageToggle.onclick();
const stage = () => ws.stagedSlide()?.id;
const at = (x, y) => ({ offsetX: ws.panes[0].left + x * ws.panes[0].scale,
  offsetY: ws.panes[0].top + y * ws.panes[0].scale });
assert.equal(stage(), "blue");
assert.equal(stageToggle.textContent, "Grid view");
assert.equal(ws.panes[0].scale, 2.88, "fit world bounds with viewport insets");
assert.deepEqual(at(150, 150), { offsetX: 320, offsetY: 240 }, "fit centers the staged slide");
assert.equal(gridDraws, gridDrawsBeforeStage, "a pending stage must not paint overlapping Grid slides");
await settle();
assert(Object.hasOwn(stageRequests[0], "onlineFonts"), "transport decorates the stage request");
assert.deepEqual(paintedClip, [50, 100, 200, 100], "isolated slide bitmap was drawn through the stage clip");
assert.equal(ws.canvasHit(0, at(290, 130)), undefined, "off-stage canvas point cannot hit the Grid");
assert.equal(ws.canvasHit(0, at(70, 120))?.id, "blue-child", "staged child is hittable");
assert.equal(ws.canvasHit(0, at(105, 125))?.id, "blue-frame", "a normal click stops at the unopened frame");
for (const key of ["ctrlKey", "metaKey"])
  assert.equal(ws.canvasHit(0, { ...at(105, 125), [key]: true })?.id, "blue-frame-child", "modified clicks drill into slide frames");
assert.equal(ws.canvasHit(0, at(165, 135))?.id, "blue-ellipse", "ellipse interior takes the click");
assert.equal(ws.canvasHit(0, at(142, 112))?.id, "blue-under", "ellipse corner passes through to the painted layer below");
await settle();
assert.deepEqual(stageEdits, [{ kind: "select", ids: [] }], "entering clears an off-stage selection");
ws.update({ ...ws.state, selection: ["blue-child"] });
await settle();
assert.deepEqual(ws.state.selection, ["blue-child"], "keep selected descendants of the stage");
const stageOptions = () => ws.slideFilmstripItems;
await stageOptions()[1].onclick();
assert.equal(stage(), "green", "a skipped slide can be staged from the filmstrip");
await settle();
assert.deepEqual(ws.state.selection, []);
filmstripKey(stageOptions()[1], "ArrowDown", stageOptions()[2]);
assert.equal(stage(), "red");
filmstripKey(stageOptions()[2], "Home", stageOptions()[0]);
assert.equal(stage(), "blue");
filmstripKey(stageOptions()[0], "End", stageOptions()[2]);
assert.equal(stage(), "red");
filmstripKey(stageOptions()[2], "ArrowUp", stageOptions()[1]);
assert.equal(stage(), "green");
pressFoldKey(stageOptions()[0], "ArrowLeft");
assert.deepEqual(visibleFilmstrip().map(item => item.dataset.slideId), ["blue", "red"]);
filmstripKey(stageOptions()[0], "ArrowDown", stageOptions()[2]);
assert.equal(stage(), "red", "stage navigation skips folded entries");
picker.value = "green";
picker.onchange();
assert.equal(stage(), "green", "the inspector can stage a folded, skipped slide");
assert.equal(stageOptions()[1].hidden, false, "picking the hidden slide reopens its row");
const findChild = { ...match, nodeId: "red-frame-child", pageId: ws.state.page };
const findingChild = applyOnce(null, { op: "revealFind", revision: ws.state.revision, match: findChild,
  size: { width: 640, height: 480 }, zoom: 2 });
await settle();
assert.deepEqual(requests.at(-1).message.match, findChild);
ws.worker.onmessage({ data: { result: { ...ws.state, clearedImages: [], selection: [findChild.nodeId] } } });
await findingChild;
await settle();
assert.equal(stage(), "red", "Find switches the stage to the matching layer's slide");
assert.deepEqual(ws.state.selection, [findChild.nodeId], "Find's revealed descendant stays selected");
picker.value = "blue";
picker.onchange();
assert.equal(stage(), "blue");
assert.equal(ws.state.revision, originalStageState.revision);
assert.equal(ws.state.dirty, false);
assert.equal(ws.state.undo, originalStageState.undo);
assert.equal(ws.state.redo, originalStageState.redo);
assert.deepEqual(ws.state.presentationSlides.slides.map(slide => slide.id), ["blue", "red"]);
assert.equal(stageRequests[0].slideId, "blue");

picker.value = "green";
picker.onchange();
ws.navigate(0, { x: 100, y: 100, zoom: 1 });
assert.equal(ws.panes[0].scale, 1);
ws.update(stageProjection(stageRows(400), { revision: 31, dirty: true }));
assert.equal(ws.panes[0].scale, 1.44, "resize refits the staged slide and drops its old camera");
ws.update(stageProjection(stageRows(), { revision: 32, redo: "Resize" }));
assert.equal(ws.panes[0].scale, 2.88, "Undo refits the restored size");
ws.update(stageProjection(stageRows(400), { revision: 33, dirty: true }));
assert.equal(ws.panes[0].scale, 1.44, "Redo refits the new size");
ws.update(stageProjection(stageRows().filter(row => row.id !== "green"), { revision: 34 }));
assert.equal(stage(), "blue", "removing the staged slide picks a surviving slide");
ws.update(stageProjection(stageRows(), { revision: 35, redo: "Delete" }));
assert.equal(stage(), "blue", "Undo retains a valid stage");
ws.update(stageProjection([], { revision: 36 }));
assert.equal(stage(), undefined, "deleting the final slide exits Slide view");
assert.equal(stageToggle.disabled, true);
ws.update(stageProjection(stageRows().slice(0, 1), { revision: 37, redo: "Delete" }));
assert.equal(stage(), undefined, "Undo restoring the last slide keeps the editor in Grid view");
assert.equal(stageToggle.disabled, false);

ws.update(stageProjection());
stageToggle.onclick();
assert.equal(stage(), "blue");
toggle.onclick();
assert(ws.presentation, "presenting from the stage does not dismiss the presenter");
assert.equal(stageHeader.hidden, true);
assert.equal(ws.presentation.slide.id, "blue");
assert.equal(stageSamples.length, 1);
await settle();
assert(ws.presentation?.bitmap, "presenter paints above the editor stage");
toggle.onclick();
assert.equal(stage(), "blue", "presenter exit restores the stage");
assert.equal(stageToggle.textContent, "Grid view");

const stageTab = ws.active;
const stageWorker = ws.worker;
const stageState = ws.state;
ws.active = "two";
ws.worker = secondWorker;
ws.update(stageProjection());
assert.equal(stage(), undefined, "stage does not leak across tabs");
picker.value = "red";
picker.onchange();
stageToggle.onclick();
assert.equal(stage(), "red");
ws.active = stageTab;
ws.worker = stageWorker;
ws.update(stageState);
assert.equal(stage(), "blue", "returning to the tab restores its own stage");
stageToggle.onclick();
assert.equal(stage(), undefined);
assert.equal(ws.panes[0].scale, 0.576, "Grid view fits the deck again");
assert.equal(ws.canvasHit(0, at(290, 130))?.id, "outside", "Grid hit testing is restored");
stageToggle.onclick();
holdStage = true;
ws.update({ ...ws.state, revision: 38 });
await settle();
const finishStage = holdStage;
assert.equal(typeof finishStage, "function");
holdStage = false;
ws.update({ ...ws.state, page: "other", visit: 3 });
assert.equal(stage(), undefined, "a page change resets stage view");
assert.equal(stageToggle.textContent, "Slide view");
await settle();
const bitmapCount = bitmaps.length;
finishStage();
await settle();
assert.equal(bitmaps.length, bitmapCount, "a late stage reply after switching pages is not decoded");
assert.equal(ws.slideStageRaster, null);
console.log("PASS DECK stage fits and clips the picked slide, scopes hit and selection, follows navigation and history, and survives presenter and tab round trips without editing");

class SpeakerChannel extends EventTarget {
  static channels = new Set();
  static messages = [];
  constructor(name) {
    super();
    this.name = name;
    SpeakerChannel.channels.add(this);
  }
  postMessage(data) {
    assert(SpeakerChannel.channels.has(this), "must not post on a closed channel");
    SpeakerChannel.messages.push(data);
    for (const other of SpeakerChannel.channels) {
      if (other !== this && other.name === this.name) queueMicrotask(() => {
        if (SpeakerChannel.channels.has(other))
          other.dispatchEvent(new MessageEvent("message", { data: structuredClone(data) }));
      });
    }
  }
  close() { assert(SpeakerChannel.channels.delete(this), "channel closes once"); }
}
function speakerPopup() {
  function createElement(tag) {
    return Object.assign(element(), { tag, style: {}, getAttribute(name) { return this.attrs[name]; },
      removeAttribute(name) { delete this.attrs[name]; }, closest: selector => selector === tag ? true : null,
      contains(target) { return target === this; } });
  }
  const popup = new EventTarget();
  popup.document = Object.fromEntries(["html", "head", "body"].map(tag => [tag, createElement(tag)]));
  popup.document.documentElement = popup.document.html;
  popup.document.createElement = createElement;
  popup.focusCount = 0;
  popup.focus = () => popup.focusCount++;
  return popup;
}
function speakerParts(popup) {
  const [header, message, main, strip] = popup.document.body.children;
  const [title, counter, build, timer, restart, exit] = header.children;
  const [stage, side] = main.children;
  const [current, currentPreview, controls] = stage.children;
  const [, nextPreview, noteControls, notes] = side.children;
  const [previous, next] = controls.children;
  const [, smaller, larger] = noteControls.children;
  return { title, counter, build, timer, restart, exit, message, main, strip, current, currentPreview,
    nextPreview, notes, previous, next, smaller, larger };
}
function speakerKey(popup, key, target) {
  const event = Object.assign(new Event("keydown", { cancelable: true }), { key });
  Object.defineProperty(event, "target", { value: target });
  popup.dispatchEvent(event);
  return event.defaultPrevented;
}
const speakerIntervals = new Set();
const setSpeakerInterval = fn => { speakerIntervals.add(fn); return fn; };
const clearSpeakerInterval = fn => assert(speakerIntervals.delete(fn), "speaker timer clears once");
const tickSpeaker = () => { for (const run of speakerIntervals) run(); };
const labels = speakerWindowLabels("en");
assert.equal(speakerWindowLabels("es").open, "Ventana del presentador");
assert.deepEqual(speakerWindowLabels("unknown"), labels);
assert.equal(createPresenterLink({ id: "missing", getStatus: noOp, onCommand: noOp }), undefined);
const waiting = speakerPopup();
const waitingUI = () => speakerParts(waiting);
const waitingOptions = { popup: waiting, id: "waiting", labels, language: "en", Channel: SpeakerChannel,
  setIntervalFn: setSpeakerInterval, clearIntervalFn: clearSpeakerInterval };
const disposeWaiting = mountSpeakerWindow(waitingOptions);
assert.equal(waitingUI().message.textContent, "Waiting for presentation");
assert(waitingUI().exit.disabled);
const wrongChannel = new SpeakerChannel(presenterChannelName("wrong"));
wrongChannel.postMessage({ type: "ended" });
await settle();
assert.equal(waitingUI().message.textContent, "Waiting for presentation");
wrongChannel.close();
const waitingChannel = new SpeakerChannel(presenterChannelName("waiting"));
const status = { type: "status", title: "Empty", index: 0, played: 0, steps: 0, startedAt: 0, slides: [] };
for (const bad of [null, [], { type: 0 }, { ...status, slides: [{ id: "bad" }] }, { ...status, index: -1 },
  { ...status, steps: NaN }, { ...status, startedAt: "0" }]) waitingChannel.postMessage(bad);
await settle();
assert.equal(waitingUI().message.textContent, "Waiting for presentation");
let hellos = 0;
waitingChannel.addEventListener("message", event => { if (event.data.type === "hello") hellos++; });
tickSpeaker();
await settle();
assert.equal(hellos, 1, "retry hello while waiting");
waitingChannel.postMessage(status);
await settle();
assert.equal(waitingUI().counter.textContent, "0 / 0");
assert.equal(waitingUI().message.textContent, "End of presentation");
assert(waitingUI().exit.disabled);
tickSpeaker();
await settle();
assert.equal(hellos, 1, "stop sending hello after the first status");
waiting.dispatchEvent(new Event("beforeunload"));
disposeWaiting();
waitingChannel.close();
assert.equal(speakerIntervals.size, 0);

globalThis.BroadcastChannel = SpeakerChannel;
globalThis.setInterval = setSpeakerInterval;
globalThis.clearInterval = clearSpeakerInterval;
let elapsed = 1_000;
Date.now = () => elapsed;
let popup, openCount = 0, blockPopup = false;
globalThis.window = new EventTarget();
window.open = (url, name, features) => {
  openCount++;
  assert.deepEqual([url, name, features], ["", "openpencil-presenter-" + ws.presentation.id, "popup,width=1100,height=720"]);
  if (blockPopup) return null;
  return popup = speakerPopup();
};
const speakerSlides = [
  { id: "blue", duration: 0, notes: "Blue cue\nSecond line", buildDurations: [0, 0],
    transition: { type: "DISSOLVE", duration: 1, delay: 10 } },
  { id: "green", duration: 0, notes: "<em>Green cue</em>" },
  { id: "red", duration: 0 },
];
const speakerState = stageProjection(stageRows(), { presentationSlides: { slides: speakerSlides } });
ws.tabs.get(ws.active).filename = "Roadmap.DECK";
ws.update(speakerState);
const beforeSpeaker = structuredClone(ws.state);
const speakerRequests = [];
ws.ask = (worker, message) => {
  speakerRequests.push(message);
  if (message.op === "samplePresentation" && message.viewport.width === 320 && message.slideIndex === 1)
    return Promise.reject(Error("Cannot render test thumbnail"));
  if (message.op === "samplePresentation" && message.viewport.width === 320)
    return Promise.resolve({ ...message, slideId: speakerSlides[message.slideIndex].id, data: new Uint8Array([1]) });
  return new Promise(noOp);
};
const speaker = ws.presentationSpeaker;
await toggle.onclick();
const firstPresentation = ws.presentation.id;
assert.equal(speaker.textContent, "Speaker window");
assert(!speaker.disabled);
blockPopup = true;
speaker.onclick();
assert.deepEqual(notices.at(-1), { message: labels.blocked, error: true });
blockPopup = false;
speaker.onclick();
await settle();
const ui = speakerParts(popup);
assert.equal(ui.title.textContent, "Roadmap.DECK");
assert.equal(ui.counter.textContent, "1 / 3");
assert.equal(ui.build.textContent, "Step 0 of 1");
assert.equal(ui.notes.textContent, "Blue cue\nSecond line");
assert.equal(ui.notes.style.fontSize, "1.125rem");
assert.match(ui.currentPreview.children[0].attrs.src, /^blob:/);
assert.equal(ui.nextPreview.children[1].textContent, "Slide 2", "next slide fallback survives failed raster");
assert.equal(ui.strip.children.length, 3);
assert.equal(ui.strip.children[0].attrs["aria-current"], "true");
speaker.onclick();
assert.equal(openCount, 2);
assert.equal(popup.focusCount, 1);
const peer = new SpeakerChannel(presenterChannelName(firstPresentation));
for (const bad of [null, "next", {}, { type: "slide", index: 1.5 }, { type: "slide", index: "2" },
  { type: "slide", index: Infinity }]) peer.postMessage(bad);
await settle();
assert.equal(ws.presentation.buildClicks, 0);
assert.equal(ws.presentation.slideIndex, 0);
ws.armPresentationDeadline(ws.presentation);
const deadline = ws.presentation.deadline;
assert(timers.has(deadline.timer));
peer.postMessage({ type: "slide", index: 0 });
await settle();
assert.equal(ws.presentation.deadline, deadline, "selecting the current speaker thumbnail preserves the deadline");
assert(timers.has(deadline.timer));
peer.postMessage({ type: "slide", index: -1 });
await settle();
assert.equal(ws.presentation.deadline, deadline, "a clamped same-slide command also preserves the deadline");
assert(timers.has(deadline.timer));
Object.assign(ui.notes, { scrollHeight: 200, clientHeight: 100 });
const beforeScroll = SpeakerChannel.messages.length;
for (const key of ["ArrowDown", "ArrowUp", "PageDown", "PageUp", " ", "Home", "End"])
  assert.equal(speakerKey(popup, key, ui.notes), false, `focused notes allow native ${key} scrolling`);
await settle();
assert.equal(SpeakerChannel.messages.length, beforeScroll, "scrolling notes sends no presenter commands");
ui.next.onclick();
await settle();
assert.equal(ui.build.textContent, "Step 1 of 1", "speaker Next advances a build");
assert.equal(speakerKey(popup, " ", ui.next), false);
assert.equal(speakerKey(popup, "Enter", ui.next), false);
assert.equal(speakerKey(popup, "n"), true);
await settle();
assert.equal(ws.presentation.transition.slideIndex, 1);
assert.equal(ui.counter.textContent, "2 / 3", "preview shows the incoming slide during a transition");
assert.equal(ui.notes.textContent, "<em>Green cue</em>");
assert.equal(ui.strip.children[1].attrs["aria-current"], "true");
assert.equal(ui.strip.children[0].attrs["aria-current"], undefined);
assert.equal(speakerKey(popup, "ArrowRight"), true);
await settle();
assert.equal(ws.presentation.slide.id, "green");
assert.equal(speakerKey(popup, "p"), true);
await settle();
assert.equal(ui.build.textContent, "Step 1 of 1");
ui.previous.onclick();
await settle();
assert.equal(ui.build.textContent, "Step 0 of 1");
ui.strip.children[2].onclick();
await settle();
assert.equal(ui.counter.textContent, "3 / 3");
assert.equal(ui.notes.textContent, "No notes for this slide");
assert.equal(ui.nextPreview.children[1].textContent, "End of presentation");
assert.equal(speakerKey(popup, "Home"), true);
await settle();
assert.equal(ui.counter.textContent, "1 / 3");
assert.equal(speakerKey(popup, "End"), true);
await settle();
assert.equal(ui.counter.textContent, "3 / 3");
ui.notes.scrollHeight = ui.notes.clientHeight;
assert.equal(speakerKey(popup, "Home", ui.notes), true, "short focused notes do not consume navigation");
await settle();
assert.equal(ui.counter.textContent, "1 / 3");
ui.notes.scrollHeight = 200;
assert.equal(speakerKey(popup, "End"), true, "overflowing notes do not consume navigation when unfocused");
await settle();
assert.equal(ui.counter.textContent, "3 / 3");
for (let i = 0; i < 8; i++) ui.smaller.onclick();
assert.equal(ui.notes.style.fontSize, "0.875rem");
assert(ui.smaller.disabled);
for (let i = 0; i < 8; i++) ui.larger.onclick();
assert.equal(ui.notes.style.fontSize, "2rem");
assert(ui.larger.disabled);
elapsed += 62_000;
tickSpeaker();
assert.equal(ui.timer.textContent, "1:02");
elapsed += 3_600_000;
tickSpeaker();
assert.equal(ui.timer.textContent, "1:01:02");
ui.restart.onclick();
assert.equal(ui.timer.textContent, "0:00");
assert.equal(speakerKey(popup, "Escape"), true);
await settle();
assert.equal(ws.presentation, null);
assert.equal(ui.message.textContent, "Presentation ended", "speaker learns when presentation ends");
assert(ui.exit.disabled);
assert.equal(speakerIntervals.size, 0);
peer.close();
assert.equal(SpeakerChannel.channels.size, 0);
assert.deepEqual(ws.state, beforeSpeaker, "speaker commands leave revision, history, selection and dirty state untouched");
assert(speakerRequests.length > 0);
assert(speakerRequests.every(({ op }) => ["samplePresentation", "samplePresentationTransition", "slideThumbnail", "slideStage"].includes(op)),
  `unexpected worker requests: ${speakerRequests.map(({ op }) => op).join(", ")}`);

await toggle.onclick();
assert.notEqual(ws.presentation.id, firstPresentation);
speaker.onclick();
const closed = popup;
closed.closed = true;
closed.dispatchEvent(new Event("beforeunload"));
assert.equal(speakerIntervals.size, 0);
speaker.onclick();
assert.notEqual(popup, closed);
await settle();
assert.equal(speakerParts(popup).counter.textContent, "1 / 3");
const outgoingSpeaker = popup;
ws.active = ws.active === "one" ? "two" : "one";
ws.worker = ws.tabs.get(ws.active).worker;
ws.update(projection());
await settle();
assert.equal(speakerParts(outgoingSpeaker).message.textContent, "Presentation ended");
assert.equal(SpeakerChannel.channels.size, 0);
assert.equal(speakerIntervals.size, 0);
await toggle.onclick();
speaker.onclick();
await settle();
window.dispatchEvent(new Event("pagehide"));
await settle();
assert.equal(speakerParts(popup).message.textContent, "Presentation ended", "workspace navigation retires the presenter link");
assert.equal(SpeakerChannel.channels.size, 0);
assert.equal(speakerIntervals.size, 0);
console.log("PASS speaker window retries hello, follows builds, transitions, notes and thumbnails, drives navigation and timer, ignores malformed traffic, and ends on exit and tab switch without editing");
