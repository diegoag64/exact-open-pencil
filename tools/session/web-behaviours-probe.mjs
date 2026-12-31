import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { behaviourBounds, createBehaviourSession } from "../../engine/behaviours.mjs";

const negative = process.argv[2];
const mutations = {
  "--negative-control=disabled": [
    'button.disabled = disabled;\n      if (invalid) button.setAttribute("aria-invalid"',
    'button.disabled = false;\n      if (invalid) button.setAttribute("aria-invalid"',
  ],
  "--negative-control=hover": ['onpointerenter = () => trigger("pointerEnter")', 'onpointerenter = () => trigger("pointerUp")'],
  "--negative-control=snap": ['viewport, triggers, time });', 'viewport, triggers });'],
  "--negative-control=cancel": ['cancelAnimationFrame(run.frame)', 'void run.frame'],
};
assert(negative === undefined || Object.hasOwn(mutations, negative), "unknown negative control");
const workspace = new URL("../../app/modules/workspace/web/index.mjs", import.meta.url);
const source = readFileSync(workspace, "utf8");
const generated = new Set(["snap", "minimap", "hits", "cursors", "zoom", "wheel", "palette", "text-input", "drafts", "room-info", "transfer", "easing-data", "diagnostics", "variable-css"]);
const imports = new Map();
for (const text of [source, ...["paint-channels", "comment-pins", "variable-easing", "variable-expression"]
  .map(name => readFileSync(new URL(name + ".mjs", workspace), "utf8"))]) {
  for (const [, names, path, name] of text.matchAll(/import\s*\{([^}]+)\}\s*from\s*"(\.\/([\w-]+)\.mjs)";/g)) {
    if (!generated.has(name)) continue;
    const exports = imports.get(path) ?? new Set();
    names.split(",").map(name => name.trim().split(/\s+as\s+/)[0]).filter(Boolean).forEach(name => exports.add(name));
    imports.set(path, exports);
  }
}
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (context.parentURL?.startsWith(new URL(".", workspace).href) && imports.has(specifier)) {
      const exports = [...imports.get(specifier)].map(name =>
        `export const ${name} = ${name.endsWith("_PRESETS") ? "[]" : '() => { throw Error("Unexpected generated helper"); }'};`);
      return next("data:text/javascript," + encodeURIComponent(exports.join("\n")), context);
    }
    return next(specifier, context);
  },
  load(url, context, next) {
    if (url !== workspace.href || !negative) return next(url, context);
    const mutated = source.replace(...mutations[negative]);
    assert.notEqual(mutated, source, "negative control must change workspace wiring");
    return { format: "module", source: mutated, shortCircuit: true };
  },
});
const { roster } = await import(workspace);
hooks.deregister();

let focused;
function element() {
  return { style: {}, attrs: {}, children: [], focusVisible: false,
    append(child) { this.children.push(child); },
    replaceChildren() { this.children.length = 0; },
    setAttribute(name, value) { this.attrs[name] = value; },
    removeAttribute(name) { delete this.attrs[name]; },
    focus() { focused?.onblur?.(); focused = this; this.onfocus?.(); },
    matches(selector) { assert.equal(selector, ":focus-visible"); return this.focusVisible; },
  };
}
globalThis.document = { createElement(tag) { assert.equal(tag, "button"); return element(); } };
let decode;
let clock = 0, nextFrame = 0;
const frames = new Map();
Object.defineProperty(performance, "now", { value: () => clock });
globalThis.requestAnimationFrame = callback => { frames.set(++nextFrame, callback); return nextFrame; };
globalThis.cancelAnimationFrame = id => frames.delete(id);
const bitmaps = [];
globalThis.createImageBitmap = async blob => {
  assert.equal(blob.type, "image/png");
  if (decode) await decode;
  const bitmap = { close() { assert(!this.closed, "bitmap closed twice"); this.closed = true; } };
  bitmaps.push(bitmap);
  return bitmap;
};

const states = { name: "Interaction", rest: "Default", values: { hover: "Hover", pressed: "Pressed", focus: "Focus" } };
const value = { designed: false, on: "On", off: "Off", definition: { type: "VARIANT", name: "Checked" } };
const control = (path, kind, booleans = {}) => [path, { path, kind, states, booleans, reveal: [] }];
const controls = new Map([
  control("Button", "button"),
  control("Group/Switch", "switch", { value }),
  control("Disabled", "switch", { value, disabled: { ...value, designed: true } }),
  control("Hidden", "button"),
]);
const rotated = { visible: true, width: 15, height: 15, matrix: [1, -1, 20, 1, 1, 10] };
const rotatedBounds = behaviourBounds({ getNode: () => undefined }, rotated, node => node.matrix, () => false);
const diamond = "polygon(50% 0%, 100% 50%, 50% 100%, 0% 50%)";
assert.deepEqual(rotatedBounds, { x: 5, y: 10, width: 30, height: 30, clip: diamond });
const original = { label: "untouched", variant: "Off" };
const overlay = element(), toggle = element(), canvas = { ...element(), tabIndex: 0, clientWidth: 640, clientHeight: 480 };
const state = { page: "page", revision: 5, visit: 1, activePane: 0, selection: ["root"], dirty: false, undo: "", redo: "",
  behaviourTarget: { rootId: "root" } };
const before = structuredClone({ state, original });
const messages = [], notices = [];
let run, playback, requestError, animated, opacity, buttonVariant;
const ws = Object.assign(Object.create(roster["drawing-view"].view.prototype), {
  state, worker: {}, active: "tab", behaviourButton: toggle,
  panes: [{ canvas, behaviourOverlay: overlay, left: 30, top: 10, scale: 2 }],
  paint() {},
  notice(message) { notices.push(message); },
  async ask(worker, message) {
    assert.equal(worker, this.worker);
    messages.push(message);
    const { op, runId, rootId, revision, visit, activePane, time } = message;
    assert.equal(activePane, 0);
    if (op === "closeBehaviour") {
      if (run === runId) playback.close();
      return true;
    }
    if (requestError) throw Error(requestError);
    let restarted = false;
    if (op === "startBehaviour") {
      run = runId;
      playback = createBehaviourSession(original, rootId, {
        behaviourControls: () => animated
          ? new Map(controls).set("Group/Switch", { ...controls.get("Group/Switch"),
            behaviour: { transition: { duration: 0.4 } } }) : controls,
        resolvePlayState: (_document, _root, overrides) => {
          const node = { id: rootId, opacity: overrides.get("Group/Switch").variants.Checked === "On" ? 1 : 0.25,
            buttonVariant: overrides.get("Button").prefer.Interaction };
          return { getNode: () => node, flattenTree: () => [],
            updateNodePreview: (_id, changes) => Object.assign(node, changes) };
        },
        findLayerByPath: scene => scene === original ? { id: "switch" } : scene.getNode(),
        layerPath: () => "",
        resolveTransition: () => ({ duration: 0.4 }),
        easingPosition: (_easing, time, duration) => time / duration,
      });
    } else {
      assert(["triggerBehaviour", "sampleBehaviour"].includes(op));
      assert.equal(runId, run);
      for (const { path, type, time: inputTime } of message.triggers) {
        const result = playback.trigger(path, type, time === undefined ? undefined : restarted ? 0 : inputTime ?? time);
        restarted ||= result.restarted ?? result.changed;
      }
    }
    const sample = playback.sampleGraph(undefined, restarted && time !== undefined ? 0 : time);
    ({ opacity, buttonVariant } = sample.preview.getNode());
    return { runId, rootId, revision, visit, data: new Uint8Array([1]),
      time: sample.time, duration: sample.duration, restarted,
      controls: sample.controls.map((control, i) => ({
        ...control, bounds: i === 3 ? null : i === 0 && control.interaction === "rest" ? rotatedBounds
          : { x: 5 + 40 * i, y: 10, width: 30, height: 15 },
      })) };
  },
});
const tick = () => new Promise(resolve => setImmediate(resolve));
async function frame(at) {
  assert.equal(frames.size, 1, "one animated frame must be pending");
  const [[id, callback]] = frames;
  frames.delete(id);
  clock = at;
  callback(clock);
  await tick();
}
const event = (key, button = 0) => ({ key, button, preventDefault() { this.defaultPrevented = true; },
  stopPropagation() { this.stopped = true; } });
const buttonState = () => playback.state().controls[0].interaction;
const checkSwitch = button => button.attrs["aria-checked"];
async function press(button, key) {
  assert([" ", "Enter"].includes(key));
  assert.equal(button.onkeydown, undefined, "native buttons must not duplicate click with a key handler");
  assert.equal(button.onkeyup, undefined);
  if (!button.disabled) button.onclick(event(key));
  await tick();
}

ws.syncBehaviourControl();
assert.equal(toggle.textContent, "Preview interactions");
await ws.startBehaviourPreview();
assert.equal(canvas.tabIndex, -1);
assert.equal(focused, overlay);
assert.equal(toggle.textContent, "End interaction preview");
const [button, switchButton, disabled, hidden] = overlay.children;
assert.equal(button.type, "button");
assert.equal(button.style.left, "40px");
assert.equal(button.style.top, "30px");
assert.equal(button.style.width, "60px");
assert.equal(button.style.clipPath, diamond, "rotated controls must not hit outside their visible polygon");
assert.equal(hidden.hidden, true);
assert.equal(buttonState(), "rest");
button.onpointerenter();
await tick();
assert.equal(buttonState(), "hover", "pointer enter must show hover");
assert.equal(button.style.clipPath, "", "a rectangular variant must clear the previous clip");
button.onpointerdown(event());
await tick();
assert.equal(buttonState(), "pressed");
button.onpointerup(event());
await tick();
assert.equal(buttonState(), "hover");
button.onpointerdown(event());
button.onpointercancel();
await tick();
assert.equal(buttonState(), "hover");
button.onpointerleave();
await tick();
assert.equal(buttonState(), "rest");
button.focus();
await tick();
assert.equal(buttonState(), "rest");
overlay.focus();
button.focusVisible = true;
button.focus();
await tick();
assert.equal(buttonState(), "focus");
assert.equal(overlay.children[0], button, "raster updates must preserve native focus targets");
button.onclick(event());
await tick();
assert.deepEqual(messages.at(-1).triggers, [{ path: "Button", type: "click", time: 0 }]);
console.log("PASS Button hover, press, cancel, focus-visible and click with stable overlay positions and rotated clipping");

assert.equal(switchButton.attrs.role, "switch");
assert.equal(checkSwitch(switchButton), "false");
switchButton.focus();
await tick();
assert.equal(buttonState(), "rest");
switchButton.onclick(event());
await tick();
assert.equal(checkSwitch(switchButton), "true");
await press(switchButton, " ");
assert.equal(checkSwitch(switchButton), "false");
await press(switchButton, "Enter");
assert.equal(checkSwitch(switchButton), "true");
assert.equal(disabled.disabled, true, "disabled must reach the native button");
const messageCount = messages.length;
disabled.onclick(event());
await press(disabled, " ");
assert.equal(messages.length, messageCount);
assert.equal(checkSwitch(disabled), "false");
assert.equal(frames.size, 0, "instant Button and Switch never schedule frames");
console.log("PASS Switch pointer and simulated native Space/Enter clicks; disabled blocks activation");

const input = { ...element(), matches(selector) {
  return selector.split(",").includes("input");
} };
input.focus();
const inputEscape = { ...event("Escape"), target: input };
const activePreview = ws.behaviourPreview;
ws.behaviourKey(inputEscape);
assert.equal(ws.behaviourPreview, activePreview, "Escape in an input must leave the preview running");
assert(!inputEscape.defaultPrevented && !inputEscape.stopped);
assert.equal(focused, input);
console.log("PASS Escape in an inspector input preserves the preview and field focus");

const escape = event("Escape");
ws.behaviourKey(escape);
assert(escape.defaultPrevented && escape.stopped);
assert.equal(focused, toggle);
assert.equal(canvas.tabIndex, 0);
assert.equal(overlay.hidden, true);
assert.equal(overlay.children.length, 0);
assert.equal(messages.at(-1).op, "closeBehaviour");
assert(bitmaps.every(bitmap => bitmap.closed));
await ws.startBehaviourPreview();
assert.equal(checkSwitch(overlay.children[1]), "false");
ws.endBehaviourPreview(true, true);
assert.equal(focused, toggle);

let releaseDecode;
decode = new Promise(resolve => { releaseDecode = resolve; });
const stale = ws.startBehaviourPreview();
await tick();
ws.endBehaviourPreview();
decode = undefined;
releaseDecode();
await stale;
assert.equal(ws.behaviourPreview, null);
assert.equal(overlay.children.length, 0);
assert(bitmaps.at(-1).closed, "discarded decode must release its bitmap");
requestError = "cannot render";
await ws.startBehaviourPreview();
assert.deepEqual(notices, ["cannot render"]);
assert.equal(overlay.hidden, true);
assert.equal(ws.behaviourPreview, null);
delete ws.state.behaviourTarget;
ws.syncBehaviourControl();
assert.equal(toggle.hidden, true);
const count = messages.length;
await ws.startBehaviourPreview();
assert.equal(messages.length, count);
ws.state.behaviourTarget = before.state.behaviourTarget;
assert.deepEqual({ state, original }, before);
console.log("PASS Escape and stop reset, late decode is discarded, empty/error states, document unchanged");

requestError = undefined;
animated = true;
await ws.startBehaviourPreview();
const animatedSwitch = overlay.children[1];
assert.equal(opacity, 0.25);
assert.equal(frames.size, 0, "idle authored transition has no frame");
await press(animatedSwitch, " ");
assert.equal(opacity, 0.25, "animated trigger must keep start opacity");
assert.equal(checkSwitch(animatedSwitch), "true", "checked state updates before animation settles");
await frame(200);
assert.equal(opacity, 0.625, "samples advance with elapsed seconds");
assert.equal(messages.at(-1).time, 0.2);
const pending = ws.behaviourPreview.frame;
animatedSwitch.onpointerenter();
assert(!frames.has(pending), "new input cancels the queued frame");
await tick();
assert.equal(playback.state().controls[1].interaction, "hover", "Switch hover changes its interaction variant");
assert.equal(opacity, 0.625, "Switch hover must not restart an unchanged opacity fade");
overlay.children[0].onpointerenter();
await tick();
assert.equal(opacity, 0.625, "unrelated Button hover must not settle or restart the Switch fade");
assert.equal(buttonVariant, "Hover", "Button hover must appear in the sampled scene");
await frame(250);
assert.equal(opacity, 0.71875, "Switch fade must keep advancing on its original clock");
assert.equal(buttonVariant, "Hover");
console.log("PASS unrelated Button hover renders without interrupting the Switch fade");
await frame(430);
assert.equal(opacity, 1);
assert.equal(frames.size, 0, "settled transition stops scheduling");
animatedSwitch.onpointerleave();
await tick();
assert.equal(opacity, 1, "no-op pointer input must not replay a settled fade");
assert.equal(frames.size, 0);
await press(animatedSwitch, "Enter");
await frame(630);
assert.equal(opacity, 0.625, "reverse animation samples the other direction");
assert.equal(frames.size, 1);
ws.behaviourKey(event("Escape"));
assert.equal(frames.size, 0, "Escape must cancel queued frames");
assert.deepEqual({ state, original }, before);
await ws.startBehaviourPreview();
await press(overlay.children[1], " ");
decode = new Promise(resolve => { releaseDecode = resolve; });
await frame(830);
ws.state.visit++;
ws.endBehaviourPreview(false);
decode = undefined;
releaseDecode();
await tick();
assert.equal(frames.size, 0, "page reset must not restart in-flight sampling");
assert(bitmaps.at(-1).closed, "stale animated bitmap is released");
ws.state.visit--;
console.log("PASS timed Switch start, midpoint, settle, reverse, input supersession, Escape and page reset");

await ws.startBehaviourPreview();
const reversing = overlay.children[1];
await press(reversing, " ");
decode = new Promise(resolve => { releaseDecode = resolve; });
await frame(1030);
await press(reversing, "Enter");
assert.equal(opacity, 0.625);
assert.equal(checkSwitch(reversing), "true", "reversal waits for the pending sample decode");
clock = 1080;
decode = undefined;
releaseDecode();
await tick();
assert.equal(checkSwitch(reversing), "false");
assert.equal(opacity, 0.625, "mid-flight reversal starts at the sampled opacity");
await frame(1180);
assert.equal(opacity, 0.4375, "shortened reverse fade advances toward Off");
await press(reversing, " ");
assert.equal(checkSwitch(reversing), "true");
assert.equal(opacity, 0.4375, "a second reversal keeps the current opacity");
await frame(1490);
assert.equal(opacity, 1);
assert.equal(frames.size, 0, "repeated reversals settle on the latest target");
ws.behaviourKey(event("Escape"));
assert.deepEqual({ state, original }, before);
console.log("PASS repeated mid-flight Switch reversals keep opacity continuous and settle without edits");

const parent = { id: "p", visible: true, width: 10, height: 10, matrix: [0, -1, 10, 1, 0, 0] };
const child = { id: "c", parentId: "p", visible: true, width: 4, height: 6, matrix: [1, 0, 8, 0, 1, 7] };
const graph = { getNode: id => id === "p" ? parent : undefined };
const bounds = () => behaviourBounds(graph, child, node => node.matrix, node => node === parent);
assert.deepEqual(bounds(), { x: 8, y: 7, width: 2, height: 3 });
child.matrix[2] = 10;
assert.equal(bounds(), null);
child.matrix[2] = 8;
parent.visible = false;
assert.equal(bounds(), null);
console.log("PASS transformed ancestor clipping, edge-only and hidden bounds");
