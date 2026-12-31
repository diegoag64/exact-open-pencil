import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const path = new URL("../../engine/behaviours.mjs", import.meta.url);
const argument = process.argv[2];
const projectionCase = argument?.startsWith("--case=") ? argument.slice(7) : undefined;
const negative = projectionCase ? undefined : argument;
const mutations = {
  "--negative-control=disabled": ["if (blocked) activated = false;", "if (false) activated = false;"],
  "--negative-control=variant": ["prefer[control.states.name] = value;", "prefer[control.states.name] = control.states.rest;"],
  "--negative-control=snap": ["if (at < duration) {", "if (false) {"],
  "--negative-control=linear": ["easingPosition(transition.easing, at, duration)", "at / duration"],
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

const tooltip = {
  ...control("tooltip", "Hint", { open: bound(false, "Open") }),
  parts: { trigger: "Hint/Trigger", content: "Hint/Content" }, reveal: ["Hint/Content"],
};
function previewOverlay(model) {
  return createBehaviourSession(graph, "root", {
    behaviourControls: () => new Map([[model.path, model]]),
    openedControls: designed => designed,
    resolvePlayState(_graph, _root, overrides) {
      const content = { id: "content", visible: true };
      return { content, override: overrides.get("Hint"),
        updateNodePreview(id, changes) {
          assert.equal(id, content.id);
          Object.assign(content, changes);
        } };
    },
    findLayerByPath(preview, root, path) {
      assert.equal(root, "root");
      assert.equal(path, tooltip.parts.content);
      return preview.content;
    },
  });
}
const hint = previewOverlay(tooltip);
assert.equal(hint.sampleGraph().preview.content.visible, false);
assert.equal(hint.trigger("Hint", "click").open, false);
assert.equal(hint.trigger("Hint", "openTooltip").open, true);
const opened = hint.sampleGraph().preview;
assert.equal(opened.override.variants.Open, "On");
assert.deepEqual(opened.override.reveal, ["Hint/Content"]);
assert.equal(hint.trigger("Hint", "closeTooltip").open, false);
assert.equal(hint.sampleGraph(undefined, 0).preview.override.variants.Open, "Off");
assert.equal(opened.content.visible, true);
const fixed = previewOverlay({ ...tooltip, booleans: {} });
assert.equal(fixed.sampleGraph().preview.content.visible, false);
assert.equal(fixed.trigger("Hint", "openTooltip").open, true);
assert.equal(fixed.reset().controls[0].open, false);
const unavailable = previewOverlay({ ...tooltip, booleans: { disabled: bound(true) } });
assert.equal(unavailable.trigger("Hint", "openTooltip").open, false);
assert.equal(previewOverlay({ ...tooltip, booleans: {}, parts: { trigger: "Hint/Trigger" } }).reason, "no-controls");
assert.equal(trigger("Button", "openTooltip").reason, "invalid");
console.log("PASS Tooltip slots, variant, unbound visibility, disabled, missing part and reset");

const popover = { ...tooltip, kind: "popover" };
const pop = previewOverlay(popover);
assert.equal(pop.reason, undefined, "Popover alone enables playback");
assert.equal(pop.trigger("Hint", "pointerEnter").open, false);
assert.equal(pop.trigger("Hint", "focusVisible").open, false);
assert.equal(pop.trigger("Hint", "openTooltip").reason, "invalid");
assert.equal(pop.trigger("Hint", "Enter").open, true);
assert.equal(pop.sampleGraph().preview.override.variants.Open, "On");
assert.equal(pop.trigger("Hint", "Space").open, false);
assert.equal(pop.sampleGraph().preview.content.visible, false);
assert.equal(pop.trigger("Hint", "click").open, true);
assert.equal(pop.trigger("Hint", "closePopover").open, false);
assert.equal(pop.trigger("Hint", "closePopover").open, false);
assert.equal(hint.trigger("Hint", "closePopover").reason, "invalid");
const locked = previewOverlay({ ...popover, booleans: { disabled: bound(true) } });
assert.equal(locked.trigger("Hint", "click").open, false);
const unbound = previewOverlay({ ...popover, booleans: {} });
assert.equal(unbound.sampleGraph().preview.content.visible, false);
assert.equal(unbound.trigger("Hint", "activate").open, true);
assert.equal(unbound.sampleGraph().preview.content.visible, true);
assert.equal(unbound.reset().controls[0].open, false);
console.log("PASS Popover activation, dismissal, disabled, unbound content and reset");

const dialog = { ...tooltip, kind: "dialog" };
const modal = previewOverlay(dialog);
assert.equal(modal.reason, undefined, "Dialog alone enables playback");
assert.equal(modal.trigger("Hint", "Enter").open, true);
assert.equal(modal.trigger("Hint", "click").open, true, "Dialog activation never toggles closed");
assert.equal(modal.sampleGraph().preview.override.variants.Open, "On");
assert.equal(modal.trigger("Hint", "closePopover").reason, "invalid");
assert.equal(pop.trigger("Hint", "closeDialog").reason, "invalid");
assert.equal(modal.trigger("Hint", "closeDialog").open, false);
assert.equal(modal.sampleGraph().preview.content.visible, false);
assert.equal(previewOverlay({ ...dialog, booleans: { disabled: bound(true) } }).trigger("Hint", "Space").open, false);
console.log("PASS Dialog activation, repeated click, disabled trigger and explicit dismissal");

const select = { ...tooltip, kind: "select", behaviour: { texts: { value: { propertyId: "Value" } } },
  options: [{ path: "Hint/Content/Apple", text: "Apple" }, { path: "Hint/Content/Banana", text: "Banana" }] };
const picker = previewOverlay(select);
assert.equal(picker.reason, undefined, "Select alone enables playback");
const choose = { option: select.options[1].path };
assert.equal(picker.trigger("Hint", choose).reason, "invalid", "closed Select");
assert.equal(picker.trigger("Hint", "Enter").open, true);
assert.equal(picker.trigger("Hint", { option: "Hint/Content/Heading" }).reason, "invalid");
assert.equal(picker.trigger("Hint", choose).open, false);
assert.deepEqual(picker.sampleGraph().preview.override.properties, { Value: "Banana" });
assert.equal(picker.trigger("Hint", "Space").open, true);
assert.equal(picker.trigger("Hint", "closeSelect").open, false);
assert.deepEqual(picker.sampleGraph().preview.override.properties, { Value: "Banana" });
picker.reset();
assert.deepEqual(picker.sampleGraph().preview.override.properties, {});
assert.equal(modal.trigger("Hint", choose).reason, "invalid");
assert.equal(previewOverlay({ ...select, booleans: { disabled: bound(true) } }).trigger("Hint", "click").open, false);
console.log("PASS Select validates choices, retains the preview value on dismissal and resets");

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

const animatedPath = "Group/Switch";
const animated = controls.find(control => control.path === animatedPath);
const animatedPlay = createBehaviourSession(graph, "root", {
  behaviourControls: () => new Map([[animatedPath, { ...animated, behaviour: { transition: true } }]]),
  findLayerByPath: (scene, root, path) => {
    assert.equal(root, "root");
    return scene.byPath.get(path);
  },
  layerPath: (scene, root, id) => {
    assert.equal(root, "root");
    return scene.getNode(id).path;
  },
  resolveTransition: (scene, behaviour, id) => {
    assert.equal(scene, graph);
    assert.equal(id, "switch");
    assert.equal(behaviour.transition, true);
    return { duration: 0.4, easing: "ease-out" };
  },
  easingPosition: (easing, time, duration) => {
    assert.equal(easing, "ease-out");
    assert.equal(duration, 0.4);
    return 1 - (1 - time / duration) ** 3;
  },
  resolvePlayState: (scene, root, overrides) => {
    assert.equal(scene, graph);
    assert.equal(root, "root");
    const on = overrides.get(animatedPath).variants.Checked === "On";
    const nodes = [{ id: root, path: "", opacity: 1 },
      { id: on ? "on-child" : "off-child", path: animatedPath + "/Thumb", opacity: on ? 1 : 0.2 },
      { id: on ? "added" : "removed", path: on ? "Added" : "Removed", opacity: 0.6 }];
    return {
      getNode: id => nodes.find(node => node.id === id),
      byPath: new Map(nodes.map(node => [node.path, node])),
      flattenTree: () => nodes.slice(1).map(node => ({ node })),
      updateNodePreview: (id, changes) => Object.assign(nodes.find(node => node.id === id), changes),
    };
  },
});
graph.byPath = new Map([[animatedPath, { id: "switch" }]]);
const thumb = sample => sample.layers[1];
assert.equal(animatedPlay.sample(0.2).time, 0, "idle samples clamp to zero");
assert.equal(animatedPlay.trigger(animatedPath, "click").checked, true);
assert.equal(thumb(animatedPlay.sample()).opacity, 1, "omitted clock samples the target");
for (const [time, held, progress, opacity] of [
  [0.2, 0.2, 0.875, 0.9], [0, 0, 0, 0.2], [0.4, 0.4, 1, 1],
  [-1, 0, 0, 0.2], [2, 0.4, 1, 1], [0.2, 0.2, 0.875, 0.9],
]) {
  const sample = animatedPlay.sample(time);
  assert.ok(Math.abs(thumb(sample).opacity - opacity) < 1e-12, `held opacity at ${time}s`);
  assert.deepEqual([sample.time, sample.duration, sample.progress], [held, 0.4, progress]);
  assert.deepEqual(sample.layers.slice(1).map(node => node.id), ["on-child", "added"]);
}
for (const bad of [NaN, Infinity, -Infinity, null, "0.2", {}]) {
  assert.deepEqual(animatedPlay.sample(bad), { reason: "invalid" });
}
animatedPlay.reset();
assert.equal(animatedPlay.sample(0.2).duration, 0);
assert.equal(thumb(animatedPlay.sample(0.2)).opacity, 0.2);
const instant = start();
instant.trigger(animatedPath, "click");
const held = instant.sample(0.2);
assert.deepEqual([held.time, held.duration, held.progress], [0, 0, 1]);
assert.deepEqual(held.layers, instant.sample().layers);
console.log("PASS held opacity, eased midpoint, clamping, repeat/rewind, refusals, reset and instant fallback");

for (const scenario of ["returning", "new-fade"]) {
  if (projectionCase && projectionCase !== scenario) continue;
  const playback = createBehaviourSession(graph, "root", {
    behaviourControls: () => new Map([[animatedPath, { ...animated,
      states: { name: "Interaction", rest: "Rest", values: { hover: "Hover" } },
      behaviour: { transition: true } }]]),
    findLayerByPath: (scene, _root, path) => scene.byPath.get(path),
    layerPath: (scene, _root, id) => scene.getNode(id).path,
    resolveTransition: () => ({ duration: 0.4 }),
    easingPosition: (_easing, time, duration) => time / duration,
    resolvePlayState: (_scene, root, overrides) => {
      const { variants, prefer } = overrides.get(animatedPath);
      const on = variants.Checked === "On", hover = prefer.Interaction === "Hover";
      const nodes = [{ id: root, path: "", opacity: 1 },
        { id: "thumb", path: "Thumb", opacity: on && !hover ? 1 : 0.2 }];
      if (scenario === "returning" && (!on || hover)) {
        nodes[1].opacity = on ? 1 : 0.2;
        nodes.push({ id: "extra", path: "Extra", opacity: on ? 0.9 : 0.3 });
      } else if (scenario === "new-fade" && on) {
        nodes.push({ id: "extra", path: "Extra", opacity: hover ? 0.9 : 0.3 });
      }
      return {
        getNode: id => nodes.find(node => node.id === id),
        byPath: new Map(nodes.map(node => [node.path, node])),
        flattenTree: () => nodes.slice(1).map(node => ({ node })),
        updateNodePreview: (id, changes) => Object.assign(nodes.find(node => node.id === id), changes),
      };
    },
  });
  playback.trigger(animatedPath, "click", 0);
  const hover = playback.trigger(animatedPath, "pointerEnter", 0.2);
  if (scenario === "returning") {
    assert.equal(hover.restarted, false);
    assert.equal(playback.sample(0.2).layers[2].opacity, 0.9, "returning layer shows its hover opacity immediately");
    assert.equal(playback.sample(0.2).layers[1].opacity, 0.6000000000000001);
    console.log("PASS returning layers never join an existing opacity fade");
  } else {
    assert.equal(hover.restarted, true);
    assert.equal(playback.sample(0).duration, 0.4, "a new opacity fade must not inherit reversal timing");
    assert.equal(playback.sample(0.3).layers[2].opacity < 0.9, true);
    console.log("PASS a newly animated layer retains the full authored duration");
  }
}
