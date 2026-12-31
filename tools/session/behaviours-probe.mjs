import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const path = new URL("../../engine/behaviours.mjs", import.meta.url);
const negative = process.argv[2];
const mutations = {
  "--negative-control=disabled": ["if (blocked) activated = false;", "if (false) activated = false;"],
  "--negative-control=variant": ["prefer[control.states.name] = value;", "prefer[control.states.name] = control.states.rest;"],
};
let module = path;
if (negative !== undefined) {
  assert.ok(Object.hasOwn(mutations, negative), "unknown negative control");
  const source = await readFile(path, "utf8");
  const [from, to] = mutations[negative];
  assert.ok(source.includes(from), "negative control must change the controller");
  module = "data:text/javascript," + encodeURIComponent(source.replace(from, to));
}
let createBehaviourSession;
try {
  ({ createBehaviourSession } = await import(module));
} catch (error) {
  if (error.code === "ERR_MODULE_NOT_FOUND") throw Error("Step 39 controller is absent from the base", { cause: error });
  throw error;
}

const states = {
  name: "Interaction", rest: "Default",
  values: { rest: "Default", hover: "Hover", pressed: "Pressed", focus: "Focus",
    disabled: "Disabled", invalid: "Invalid" },
};
const bound = (designed, name = "Checked") => ({
  designed, on: "On", off: "Off", definition: { type: "VARIANT", name, id: name },
});
const control = (kind, path, booleans = {}, model = states) => ({ kind, path, booleans, states: model, reveal: [] });
const controls = [
  control("button", "Button"),
  control("switch", "Group/Switch", { value: bound(false) }),
  control("switch", "Other/Switch", { value: bound(true) }),
  control("switch", "Disabled", { value: bound(false), disabled: bound(true, "Disabled") }),
  control("switch", "Invalid", { value: bound(false), invalid: bound(true, "Invalid") }),
  control("switch", "Both", { value: bound(false), disabled: bound(true, "Disabled"), invalid: bound(true, "Invalid") }),
  control("button", "Unmapped", {}, { ...states, values: { rest: "Default" } }),
  control("popover", "Overlay"),
];
const graph = { nodes: { root: { id: "root" }, child: { id: "child" } } };
const resolvers = {
  behaviourControls(source, rootId) {
    assert.equal(source, graph);
    return new Map(rootId === "root" ? controls.map(model => [model.path, model]) : []);
  },
  resolvePlayState(source, rootId, overrides) {
    assert.equal(source, graph);
    const nodes = structuredClone(source.nodes);
    Object.assign(nodes.child, { overrides: [...structuredClone(overrides)] });
    return { getNode: id => nodes[id], flattenTree: id => id === rootId ? [{ node: nodes.child }] : [] };
  },
};
const view = { attached: true, busy: false, visit: 0, revision: 7, undo: "previous-edit", selection: ["root"] };
function start() {
  const { visit, revision } = view;
  return createBehaviourSession(graph, "root", {
    ...resolvers,
    status: () => !view.attached ? "detached" : view.busy ? "spec-busy" :
      visit !== view.visit || revision !== view.revision ? "stale" : undefined,
  });
}
const play = start();
const other = start();
const before = structuredClone({ graph, view });
const trigger = (path, type) => play.trigger(path, type);
const state = (path, playback = play) => playback.state().controls.find(item => item.path === path);
const drawn = path => new Map(play.sample().layers[1].overrides).get(path);

assert.equal(state("Button").interaction, "rest");
assert.equal(trigger("Button", "pointerEnter").interaction, "hover");
assert.equal(drawn("Button").prefer.Interaction, "Hover", "preview must pass the hover variant to Core");
assert.equal(trigger("Button", "pointerDown").interaction, "pressed");
assert.equal(trigger("Button", "pointerUp").interaction, "hover");
trigger("Button", "pointerDown");
assert.equal(trigger("Button", "pointerCancel").interaction, "hover");
trigger("Button", "pointerDown");
assert.equal(trigger("Button", "pointerLeave").interaction, "rest");
trigger("Button", "pointerEnter");
assert.equal(trigger("Button", "focusVisible").interaction, "focus");
assert.equal(trigger("Button", "blur").interaction, "hover");
for (const type of ["click", "activate", "Space", "Enter"]) {
  const result = trigger("Button", type);
  assert.equal(result.activated, true);
  assert.equal(result.checked, undefined, "Button must not toggle");
}
console.log("PASS Button pointer, focus-visible and activation");

for (const [type, checked] of [["click", true], ["Space", false], ["Enter", true]]) {
  assert.equal(trigger("Group/Switch", type).checked, checked);
  assert.equal(drawn("Group/Switch").variants.Checked, checked ? "On" : "Off");
  assert.equal(drawn("Other/Switch").variants.Checked, "On");
  assert.equal(state("Group/Switch", other).checked, false);
}
play.sample().layers[1].overrides.length = 0;
assert.equal(drawn("Group/Switch").variants.Checked, "On");
assert.equal(play.reset().controls.find(item => item.path === "Group/Switch").checked, false);
assert.equal(state("Other/Switch").checked, true);
console.log("PASS Switch click/Space/Enter, nested path and view isolation, reset and independent samples");

for (const [path, interaction] of [["Disabled", "disabled"], ["Invalid", "invalid"], ["Both", "disabled"]]) {
  for (const type of ["pointerEnter", "pointerDown", "focusVisible"]) {
    assert.equal(trigger(path, type).interaction, interaction);
  }
  for (const type of ["click", "activate", "Space", "Enter"]) {
    const result = trigger(path, type);
    assert.equal(result.activated, false, `${interaction} control must not activate (${type})`);
    assert.equal(result.checked, false);
  }
}
assert.equal(trigger("Unmapped", "pointerDown").value, "Default");
assert.equal(drawn("Unmapped").prefer.Interaction, "Default");
assert.equal(trigger("Overlay", "click").reason, "unknown-control");
assert.equal(trigger("Button", "drag").reason, "invalid");
assert.equal(createBehaviourSession(graph, "empty", resolvers).reason, "no-controls");
assert.deepEqual({ graph, view }, before, "playback must leave graph, revision, undo and selection unchanged");
console.log("PASS disabled/invalid precedence blocks activation, missing mappings use rest, document state unchanged");

assert.equal(trigger("Group/Switch", "click").checked, true);
view.busy = true;
assert.equal(play.sample().reason, "spec-busy");
view.busy = false;
assert.equal(state("Group/Switch").checked, true);
view.visit++;
assert.equal(play.sample().reason, "stale");
assert.equal(state("Group/Switch", start()).checked, false);
view.attached = false;
assert.equal(other.trigger("Button", "click").reason, "detached");
view.attached = true;
const fresh = start();
assert.equal(fresh.close().active, false);
assert.equal(fresh.reset().reason, "inactive");
assert.equal(fresh.trigger("Button", "click").reason, "inactive");
console.log("PASS page-visit, spec-busy, detach and close lifecycle");
