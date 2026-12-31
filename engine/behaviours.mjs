const activation = new Set(["click", "activate", "Space", "Enter"]);
const interaction = new Map([
  ["pointerEnter", { hovered: true }],
  ["pointerLeave", { hovered: false, pressed: false }],
  ["pointerDown", { pressed: true }],
  ["pointerUp", { pressed: false }],
  ["pointerCancel", { pressed: false }],
  ["focusVisible", { focused: true }],
  ["blur", { focused: false }],
]);

function values(control, state) {
  const { states, booleans } = control;
  const mapped = states?.values;
  const disabled = Boolean(booleans.disabled?.designed || states?.designedDisabled);
  const invalid = Boolean(booleans.invalid?.designed || states?.designedInvalid);
  const shown = disabled && mapped?.disabled !== undefined ? "disabled"
    : invalid && mapped?.invalid !== undefined ? "invalid"
    : disabled || invalid ? "rest"
    : state.pressed ? "pressed"
    : state.focused && mapped?.focus !== undefined ? "focus"
    : state.hovered ? "hover"
    : state.focused ? "focus"
    : "rest";
  return { disabled, invalid, interaction: shown, value: mapped?.[shown] ?? states?.rest };
}

export function isOverlay(kind) {
  return kind === "tooltip" || kind === "popover" || kind === "dialog" || kind === "select";
}

function playableControl({ kind, parts, openParts = parts }) {
  return kind === "button" || kind === "switch" ||
    (isOverlay(kind) && Boolean(parts?.trigger && parts.trigger !== parts.content &&
      openParts?.content && openParts.trigger !== openParts.content));
}

// openedControls appends controls found only in the other variant. Place
// them after their preceding shared control so Tab stays inside the panel
// before moving on to the next sibling in the authored layout.
function playbackOrder(controls, designed, other) {
  const groups = new Map();
  const unreachable = [];
  for (const path of designed.keys()) {
    const control = controls.get(path);
    groups.set(path, [[path, control]]);
    // A parent variant can replace an unreachable overlay with a plain
    // frame at the same path. Its descendants then belong to that frame.
    if (isOverlay(control.kind) && other.get(path)?.kind === control.kind && !playableControl(control))
      unreachable.push(path ? path + "/" : "");
  }
  const leading = [];
  let group = leading;
  for (const path of other.keys()) {
    if (groups.has(path)) group = groups.get(path);
    else if (!unreachable.some(prefix => path.startsWith(prefix))) group.push([path, controls.get(path)]);
  }
  return new Map([leading, ...groups.values()].flat());
}

export function playbackControls(graph, rootId, resolvers) {
  const controls = variantControls(graph, rootId, resolvers);
  return new Map([...controls].filter(([, control]) => playableControl(control)));
}

function variantControls(graph, rootId, resolvers, outer) {
  const { behaviourControls, openedControls, resolvePlayState, findLayerByPath } = resolvers;
  const designed = behaviourControls(graph, rootId);
  // Either layout can introduce controls or move slots. Inspect the other
  // layout on a private graph and keep the authored values for playback.
  const alternate = new Map();
  for (const [path, control] of designed) {
    if (outer?.has(path)) continue;
    if (isOverlay(control.kind) && control.booleans.open?.definition.type === "VARIANT")
      alternate.set(path, instanceState(control, { open: !control.booleans.open.designed }));
  }
  let controls = designed;
  if (alternate.size) {
    const preview = resolvePlayState(graph, rootId, alternate);
    // A Dialog can introduce a closed Popover. Inspect the variants of
    // newly revealed controls once, with the parent still open.
    const other = outer ? behaviourControls(preview, rootId) : variantControls(preview, rootId, resolvers, designed);
    // Closing an authored-open Dialog can remove its Select before the
    // Select's other variant is inspected. Swap those pickers together
    // with their ancestors left as designed.
    const missing = new Map([...alternate].filter(([path]) =>
      designed.get(path).kind === "select" && other.get(path)?.kind !== "select"));
    const retained = missing.size && resolvePlayState(graph, rootId, missing);
    const pickers = retained && behaviourControls(retained, rootId);
    controls = openedControls(designed, other);
    for (const path of alternate.keys()) {
      const control = controls.get(path);
      const initiallyOpen = control.booleans.open.designed;
      const scene = missing.has(path) ? retained : preview;
      const layout = missing.has(path) ? pickers : other;
      const closed = initiallyOpen ? layout.get(path) : designed.get(path);
      const opened = initiallyOpen ? designed.get(path) : layout.get(path);
      if (!opened?.parts.content) continue;
      // Use the merged trigger binding only where its frame still exists.
      // Keep content local: its path can name the trigger in the other layout.
      const trigger = control.parts.trigger;
      function slots(model, source) {
        const parts = model?.parts ?? {};
        if (parts.trigger || !trigger || parts.content === trigger) return parts;
        // A static instance can draw the trigger. An independent control
        // replacing it at this path owns the hit area in its own layout.
        const layoutControls = source === graph ? designed : layout;
        if (layoutControls.has(trigger) || !findLayerByPath(source, rootId, trigger)) return parts;
        return { ...parts, trigger };
      }
      controls.set(path, {
        ...control, parts: slots(closed, initiallyOpen ? scene : graph),
        openParts: slots(opened, initiallyOpen ? graph : scene), reveal: opened.reveal,
        ...(control.kind === "select" && { options: opened.options }),
      });
    }
    controls = playbackOrder(controls, designed, other);
  }
  return controls;
}

function describe(control, state) {
  const parts = state.open && control.openParts ? control.openParts : control.parts;
  return { path: control.path, kind: control.kind, ...values(control, state),
    ...(isOverlay(control.kind) && { open: state.open, trigger: parts.trigger, content: parts.content }),
    ...(control.kind === "dialog" && { title: parts.title, description: parts.description }),
    ...(control.kind === "select" && { options: state.open ? structuredClone(control.options) : [],
      selected: state.choice?.path }),
    ...(control.kind === "switch" && { checked: state.checked }) };
}

function instanceState(control, state) {
  const variants = {}, properties = {}, prefer = {};
  for (const [key, { designed, definition, on, off }] of Object.entries(control.booleans)) {
    const checked = key === "value" && control.kind === "switch" ? state.checked
      : key === "open" && isOverlay(control.kind) ? state.open : designed;
    if (definition.type === "BOOLEAN") properties[definition.id] = String(checked);
    else if (definition.type === "VARIANT") {
      const value = checked ? on : off;
      if (value) variants[definition.name] = value;
    }
  }
  // Apply the authored text binding after the variant swap on Core's private graph.
  const property = control.behaviour?.texts?.value?.propertyId;
  if (property && state.choice) properties[property] = state.choice.text;
  const { value } = values(control, state);
  if (value) prefer[control.states.name] = value;
  const reveal = isOverlay(control.kind) && !state.open ? [] : [...control.reveal];
  return { variants, properties, prefer, reveal };
}

export function createBehaviourSession(graph, rootId, resolvers) {
  const { resolvePlayState, resolveTransition, easingPosition, findLayerByPath, layerPath,
    status = () => undefined } = resolvers;
  const controls = playbackControls(graph, rootId, resolvers);
  if (!controls.size) return { reason: "no-controls" };

  let active = true, transition;
  const states = new Map();
  function initialize() {
    transition = undefined;
    states.clear();
    for (const [path, control] of controls) {
      states.set(path, { hovered: false, pressed: false, focused: false,
        checked: control.booleans.value?.designed ?? false, open: control.booleans.open?.designed ?? false });
    }
  }
  function inspect() {
    return { rootId, active, controls: [...states].map(([path, state]) => describe(controls.get(path), state)) };
  }
  function clear() {
    active = false;
    transition = undefined;
    states.clear();
    controls.clear();
  }
  function reason() {
    const unavailable = status();
    if (unavailable === "stale" || unavailable === "detached") clear();
    return unavailable ?? (active ? undefined : "inactive");
  }
  const overrides = () => new Map([...states].map(([path, state]) => [path, instanceState(controls.get(path), state)]));
  const layers = preview => [preview.getNode(rootId), ...preview.flattenTree(rootId).map(({ node }) => node)];
  function opacityChanges(from, to) {
    const changes = new Map();
    for (const node of layers(to)) {
      const path = layerPath(to, rootId, node.id);
      const previous = findLayerByPath(from, rootId, path);
      if (previous && previous.opacity !== node.opacity) changes.set(path, node.opacity);
    }
    return changes;
  }
  function opacitySamples(from, preview, progress) {
    const samples = new Map();
    for (const node of layers(preview)) {
      const path = layerPath(preview, rootId, node.id);
      if (transition.paths && !transition.paths.has(path)) continue;
      const previous = transition.start?.get(path) ?? findLayerByPath(from, rootId, path)?.opacity;
      if (previous !== undefined && previous !== node.opacity) {
        const opacity = Math.min(1, Math.max(0, previous + (node.opacity - previous) * progress));
        preview.updateNodePreview(node.id, { opacity });
        samples.set(path, opacity);
      }
    }
    return samples;
  }

  function sampleGraph(project = resolvePlayState, time) {
    const refusal = reason();
    if (refusal) return { reason: refusal };
    if (time !== undefined && !Number.isFinite(time)) return { reason: "invalid" };
    const current = overrides();
    const preview = project(graph, rootId, current);
    // Unbound content may be visible in the design even when the overlay is closed.
    for (const [path, control] of controls) {
      if (!isOverlay(control.kind) || states.get(path).open || !control.parts.content) continue;
      const content = findLayerByPath(preview, rootId, control.parts.content);
      if (content?.visible) preview.updateNodePreview(content.id, { visible: false });
    }
    if (time === undefined) return { ...inspect(), preview };
    const duration = transition?.duration ?? 0;
    const at = Math.min(Math.max(time, 0), duration);
    const progress = at < duration ? easingPosition(transition.easing, at, duration) : 1;
    if (at < duration) {
      const from = project(graph, rootId, new Map(current).set(transition.path, transition.previous));
      opacitySamples(from, preview, progress);
    }
    return { ...inspect(), preview, time: at, duration, progress };
  }
  initialize();
  return {
    state() {
      const refusal = reason();
      return refusal ? { reason: refusal } : inspect();
    },
    trigger(path, type, time, project = resolvePlayState) {
      const refusal = reason();
      if (refusal) return { reason: refusal };
      const overlay = type === "openTooltip" || type === "closeTooltip" ? "tooltip"
        : type === "closePopover" ? "popover" : type === "closeDialog" ? "dialog"
        : type === "closeSelect" ? "select" : null;
      const choosing = typeof type?.option === "string";
      if (typeof path !== "string" || (!activation.has(type) && !interaction.has(type) && !overlay && !choosing))
        return { reason: "invalid" };
      const control = controls.get(path);
      if (!control) return { reason: "unknown-control" };
      const state = states.get(path);
      if (choosing) {
        if (control.kind !== "select" || !state.open || values(control, state).disabled) return { reason: "invalid" };
        const choice = control.options.find(item => item.path === type.option);
        if (!choice) return { reason: "invalid" };
        state.choice = choice;
        state.open = false;
        return { ...describe(control, state), activated: true, restarted: false };
      }
      if (overlay) {
        if (control.kind !== overlay) return { reason: "invalid" };
        if (type !== "openTooltip" || !values(control, state).disabled) state.open = type === "openTooltip";
        return { ...describe(control, state), activated: false, restarted: false };
      }
      const nextState = { ...state };
      const previous = instanceState(control, state);
      let activated = activation.has(type);
      if (activated) {
        const { disabled, invalid } = values(control, state);
        const blocked = disabled || (invalid && !["popover", "dialog", "select"].includes(control.kind));
        if (blocked) activated = false;
        if (activated && control.kind === "switch") nextState.checked = !state.checked;
        if (activated && (control.kind === "popover" || control.kind === "select")) nextState.open = !state.open;
        if (activated && control.kind === "dialog") nextState.open = true;
      } else {
        Object.assign(nextState, interaction.get(type));
      }
      const next = instanceState(control, nextState);
      let restarted = false;
      if (JSON.stringify(previous) !== JSON.stringify(next)) {
        const instance = control.behaviour?.transition && findLayerByPath(graph, rootId, path);
        const resolved = instance && resolveTransition(graph, control.behaviour, instance.id);
        if (resolved?.duration > 0) {
          let start, shortening = 1;
          if (Number.isFinite(time)) {
            const current = overrides();
            const target = project(graph, rootId, new Map(current).set(path, next));
            const preview = project(graph, rootId, current);
            const changes = opacityChanges(preview, target);
            if (!changes.size) {
              if (transition?.path === path && time < transition.duration) {
                transition.paths = new Set(layers(preview).map(node => layerPath(preview, rootId, node.id))
                  .filter(layer => (!transition.paths || transition.paths.has(layer)) && findLayerByPath(target, rootId, layer)));
              }
              states.set(path, nextState);
              return { ...describe(control, nextState), activated, restarted: false };
            }
            if (transition?.path === path && time < transition.duration) {
              const progress = easingPosition(transition.easing, Math.max(0, time), transition.duration);
              const from = project(graph, rootId, new Map(current).set(path, transition.previous));
              start = opacitySamples(from, preview, progress);
              const returning = [...changes].every(([layer, opacity]) =>
                start.has(layer) && findLayerByPath(from, rootId, layer)?.opacity === opacity);
              if (returning && !opacityChanges(from, target).size) {
                shortening = Math.min(1, Math.abs(progress * transition.shortening + 1 - transition.shortening));
              }
            }
          }
          transition = { ...resolved, duration: resolved.duration * shortening, path, previous, start, shortening };
          restarted = true;
        }
      }
      states.set(path, nextState);
      return { ...describe(control, nextState), activated, restarted };
    },
    sample(time) {
      const { preview, ...state } = sampleGraph(undefined, time);
      if (state.reason) return state;
      return { ...state, layers: structuredClone(layers(preview)) };
    },
    sampleGraph,
    reset() {
      const refusal = reason();
      if (refusal) return { reason: refusal };
      initialize();
      return inspect();
    },
    close() {
      const unavailable = status();
      clear();
      return unavailable ? { reason: unavailable } : inspect();
    },
  };
}

function worldQuad(graph, node, worldMatrix) {
  const [a, c, x, b, d, y] = worldMatrix(node, graph);
  return [[0, 0], [node.width, 0], [node.width, node.height], [0, node.height]]
    .map(([u, v]) => [a * u + c * v + x, b * u + d * v + y]);
}

function side([x, y], [u, v], [a, b]) {
  return (u - x) * (b - y) - (v - y) * (a - x);
}

function clipQuad(points, quad) {
  const area = side(quad[0], quad[1], quad[2]);
  if (!area) return [];
  const direction = Math.sign(area);
  for (let i = 0; i < quad.length && points.length; i++) {
    const from = quad[i], to = quad[(i + 1) % quad.length];
    let previous = points.at(-1), distance = direction * side(from, to, previous);
    const clipped = [];
    for (const current of points) {
      const next = direction * side(from, to, current);
      if ((distance < 0) !== (next < 0)) {
        const t = distance / (distance - next);
        clipped.push(previous.map((value, axis) => value + t * (current[axis] - value)));
      }
      if (next >= 0) clipped.push(current);
      previous = current;
      distance = next;
    }
    points = clipped;
  }
  return points;
}

export function behaviourBounds(graph, node, worldMatrix, clipsChildren) {
  if (!node?.visible || !(node.width > 0 && node.height > 0)) return null;
  let points = worldQuad(graph, node, worldMatrix);
  for (let parent = graph.getNode(node.parentId); parent; parent = graph.getNode(parent.parentId)) {
    if (!parent.visible) return null;
    if (clipsChildren(parent)) points = clipQuad(points, worldQuad(graph, parent, worldMatrix));
    if (points.length < 3) return null;
  }
  const area = points.reduce((sum, point, i) => sum + side(points[0], point, points[(i + 1) % points.length]), 0);
  if (!area) return null;
  const xs = points.map(([x]) => x), ys = points.map(([, y]) => y);
  const x = Math.min(...xs), y = Math.min(...ys);
  const width = Math.max(...xs) - x, height = Math.max(...ys) - y;
  if (![x, y, width, height].every(Number.isFinite)) return null;
  const bounds = { x, y, width, height };
  if (points.some(([px, py], i) => {
    const [qx, qy] = points[(i + 1) % points.length];
    return px !== qx && py !== qy;
  })) {
    bounds.clip = `polygon(${points.map(([px, py]) =>
      `${(px - x) / width * 100}% ${(py - y) / height * 100}%`).join(", ")})`;
  }
  return bounds;
}
