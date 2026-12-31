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

function describe(control, state) {
  return { path: control.path, kind: control.kind, ...values(control, state),
    ...(control.kind === "switch" && { checked: state.checked }) };
}

function instanceState(control, state) {
  const variants = {}, properties = {}, prefer = {};
  for (const [key, { designed, definition, on, off }] of Object.entries(control.booleans)) {
    const checked = key === "value" && control.kind === "switch" ? state.checked : designed;
    if (definition.type === "BOOLEAN") properties[definition.id] = String(checked);
    else if (definition.type === "VARIANT") {
      const value = checked ? on : off;
      if (value) variants[definition.name] = value;
    }
  }
  const { value } = values(control, state);
  if (value) prefer[control.states.name] = value;
  return { variants, properties, prefer, reveal: [...control.reveal] };
}

export function createBehaviourSession(graph, rootId, { behaviourControls, resolvePlayState, status = () => undefined }) {
  const controls = new Map([...behaviourControls(graph, rootId)].filter(([, control]) =>
    control.kind === "button" || control.kind === "switch"));
  if (!controls.size) return { reason: "no-controls" };

  let active = true;
  const states = new Map();
  function initialize() {
    states.clear();
    for (const [path, control] of controls) {
      states.set(path, { hovered: false, pressed: false, focused: false, checked: control.booleans.value?.designed ?? false });
    }
  }
  function inspect() {
    return { rootId, active, controls: [...states].map(([path, state]) => describe(controls.get(path), state)) };
  }
  function clear() {
    active = false;
    states.clear();
    controls.clear();
  }
  function reason() {
    const unavailable = status();
    if (unavailable === "stale" || unavailable === "detached") clear();
    return unavailable ?? (active ? undefined : "inactive");
  }
  initialize();
  return {
    state() {
      const refusal = reason();
      return refusal ? { reason: refusal } : inspect();
    },
    trigger(path, type) {
      const refusal = reason();
      if (refusal) return { reason: refusal };
      if (typeof path !== "string" || (!activation.has(type) && !interaction.has(type))) return { reason: "invalid" };
      const control = controls.get(path);
      if (!control) return { reason: "unknown-control" };
      const state = states.get(path);
      let activated = activation.has(type);
      if (activated) {
        const { disabled, invalid } = values(control, state);
        const blocked = disabled || invalid;
        if (blocked) activated = false;
        if (activated && control.kind === "switch") state.checked = !state.checked;
      } else {
        Object.assign(state, interaction.get(type));
      }
      return { ...describe(control, state), activated };
    },
    sample() {
      const refusal = reason();
      if (refusal) return { reason: refusal };
      const overrides = new Map([...states].map(([path, state]) => [path, instanceState(controls.get(path), state)]));
      const preview = resolvePlayState(graph, rootId, overrides);
      const layers = [preview.getNode(rootId), ...preview.flattenTree(rootId).map(({ node }) => node)];
      return { ...inspect(), layers: structuredClone(layers) };
    },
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
