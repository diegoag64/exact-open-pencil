import {
  instanceSlotLabels, slotLabels, slotRemovalWarning, textPropertyLabels, visibilityPropertyLabels,
} from "./locale.mjs";

function field(parent, label, type, value) {
  const row = document.createElement("label");
  const text = document.createElement("bdi");
  text.textContent = label;
  const input = document.createElement(type === "textarea" ? "textarea" : "input");
  if (type !== "textarea") input.type = type;
  if (type === "checkbox") {
    row.className = "slot-toggle";
    input.checked = input.defaultChecked = value;
    row.append(input, text);
  } else {
    input.dir = "auto";
    input.value = input.defaultValue = value ?? "";
    row.append(text, input);
  }
  parent.append(row);
  return input;
}

function choices(parent, label) {
  const list = document.createElement("div");
  list.className = "slot-choices";
  list.setAttribute("role", "group");
  list.setAttribute("aria-label", label);
  parent.append(list);
  return list;
}

// Multiple variants can have identically named layers. Use their position in the
// list to distinguish them without changing the names saved in the document.
function labeled(items) {
  const counts = new Map();
  for (const { name } of items) counts.set(name, (counts.get(name) ?? 0) + 1);
  return items.map((item, index) => ({
    ...item, label: counts.get(item.name) > 1 || !item.name ? `${item.name} (${index + 1})` : item.name,
  }));
}

function creation(sources, language, create, apply) {
  const form = document.createElement("form");
  const list = choices(form, visibilityPropertyLabels[language][1]);
  const layers = labeled(sources).map(source => ({
    ...source, input: field(list, source.label, "checkbox", false),
  }));
  const submit = document.createElement("button");
  submit.textContent = create;
  submit.disabled = true;
  form.append(submit);
  form.onchange = () => {
    const first = layers.find(layer => layer.input.checked);
    for (const layer of layers) layer.input.disabled = !!first && first.parentId !== layer.parentId;
    submit.disabled = !first;
  };
  form.onsubmit = event => {
    event.preventDefault();
    const ids = layers.filter(layer => layer.input.checked).map(layer => layer.id);
    if (ids.length) apply({ kind: "slotCreate", ids });
  };
  return form;
}

function settings(slot, names, options, language, apply) {
  const [, title, describe, minimum, maximum, preferred, only, , remove, unlimited] = slotLabels[language];
  const form = document.createElement("form");
  form.setAttribute("aria-label", slot.label);
  const name = field(form, title, "text", slot.name);
  const description = field(form, describe, "textarea", slot.description);
  const limits = document.createElement("div");
  limits.className = "slot-limits";
  form.append(limits);
  const min = field(limits, minimum, "number", slot.slotSettings?.minChildren);
  const max = field(limits, maximum, "number", slot.slotSettings?.maxChildren);
  for (const input of [min, max]) {
    input.min = "0";
    input.max = "4294967295";
    input.placeholder = unlimited;
  }
  const heading = document.createElement("strong");
  heading.textContent = preferred;
  form.append(heading);
  const list = choices(form, preferred);
  const components = options.map(option => ({
    ...option, input: field(list, option.label, "checkbox", option.keys.some(key => slot.preferredValues.includes(key))),
  }));
  const preferredOnly = field(form, only, "checkbox", !!slot.slotSettings?.allowPreferredValuesOnly);
  const actions = document.createElement("div");
  actions.className = "slot-actions";
  const save = document.createElement("button");
  save.textContent = textPropertyLabels[language][2];
  save.disabled = true;
  const discard = document.createElement("button");
  discard.type = "button";
  discard.textContent = remove;
  discard.onclick = () => {
    if (window.confirm(slotRemovalWarning[language])) apply({ kind: "slotRemove" });
  };
  actions.append(save, discard);
  form.append(actions);

  // Send only edited fields. A FIG can reference preferred components on unopened pages.
  function changes() {
    const patch = {};
    if (name.value !== name.defaultValue) patch.name = name.value.trim();
    if (description.value !== description.defaultValue) patch.description = description.value.trim();
    const slotSettings = {};
    for (const [key, input] of [["minChildren", min], ["maxChildren", max]])
      if (input.value !== input.defaultValue) slotSettings[key] = input.value === "" ? null : input.valueAsNumber;
    if (preferredOnly.checked !== preferredOnly.defaultChecked)
      slotSettings.allowPreferredValuesOnly = preferredOnly.checked;
    if (Object.keys(slotSettings).length) patch.slotSettings = slotSettings;
    for (const { input, keys, value } of components) {
      if (input.checked === input.defaultChecked) continue;
      patch.preferredValues = (patch.preferredValues ?? slot.preferredValues).filter(key => !keys.includes(key));
      if (input.checked) patch.preferredValues.push(value);
    }
    return patch;
  }
  form.oninput = () => {
    max.min = min.value || "0";
    const title = name.value.trim();
    const duplicate = title !== slot.name && names.includes(title);
    save.disabled = !title || duplicate || !form.checkValidity() || !Object.keys(changes()).length;
  };
  form.onsubmit = event => {
    event.preventDefault();
    if (!save.disabled) apply({ kind: "slotUpdate", patch: changes() });
  };
  return form;
}

function contents(slot, options, language, apply) {
  const [inherited, modified, add, reset, clear, empty, all] = instanceSlotLabels[language];
  const [, , , minimum, maximum, preferred, only] = slotLabels[language];
  const group = document.createElement("fieldset");
  group.className = "slot-content";
  group.setAttribute("aria-label", slot.label);
  group.disabled = slot.disabled;
  const status = document.createElement("strong");
  status.textContent = `${slot.modified ? modified : inherited} · ${slot.count}`;
  group.append(status);
  for (const [key, label, limit] of [
    ["BELOW_MIN", minimum, slot.slotSettings?.minChildren],
    ["ABOVE_MAX", maximum, slot.slotSettings?.maxChildren],
    ["HAS_NON_PREFERRED", only, slot.slotSettings?.allowPreferredValuesOnly || undefined],
  ]) {
    if (limit === undefined) continue;
    const line = document.createElement("span");
    const value = limit === true ? label : `${label} · ${limit}`;
    line.textContent = slot.violations.includes(key) ? `⚠ ${value}` : value;
    group.append(line);
  }
  const picker = document.createElement("select");
  picker.setAttribute("aria-label", add);
  const first = document.createElement("optgroup");
  first.label = preferred;
  const rest = document.createElement("optgroup");
  rest.label = all;
  for (const option of options) {
    const matches = option.keys.some(key => slot.preferredValues.includes(key));
    if (matches || !slot.slotSettings?.allowPreferredValuesOnly)
      (matches ? first : rest).append(new Option(option.label, option.id));
  }
  picker.disabled = !first.childElementCount && !rest.childElementCount;
  picker.add(new Option(picker.disabled ? empty : "—", ""));
  if (first.childElementCount) picker.append(first);
  if (rest.childElementCount) picker.append(rest);
  const insert = document.createElement("button");
  insert.type = "button";
  insert.textContent = add;
  insert.disabled = true;
  picker.onchange = () => { insert.disabled = !picker.value; };
  insert.onclick = () => apply({ kind: "slotAddInstance", componentId: picker.value });
  const actions = document.createElement("div");
  actions.className = "slot-actions";
  for (const [kind, label, enabled] of [["slotReset", reset, slot.modified], ["slotClear", clear, slot.count]]) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = label;
    button.disabled = !enabled;
    button.onclick = () => apply({ kind });
    actions.append(button);
  }
  group.append(picker, insert, actions);
  return group;
}

export class SlotInspector {
  constructor(workspace, panel) {
    this.workspace = workspace;
    this.panel = panel;
    this.fields = panel.querySelector("fieldset");
  }

  inspect() {
    const { active, state, busy, language } = this.workspace;
    const view = state?.componentPropertyControls;
    const slots = view?.slots;
    this.panel.hidden = !slots;
    if (!slots) {
      this.fields.replaceChildren();
      this.selection = this.signature = null;
      return;
    }
    this.fields.disabled = busy || slots.disabled;
    if (busy) return;
    const selection = JSON.stringify([active, view.id]);
    const signature = JSON.stringify([selection, language, slots]);
    if (signature === this.signature) return;
    const open = new Set(selection === this.selection ?
      Array.from(this.fields.querySelectorAll("details[open]"), row => row.dataset.id) : []);
    this.selection = selection;
    this.signature = signature;
    const [title, , , , , , , create] = slotLabels[language];
    this.panel.firstElementChild.textContent = title;
    const apply = intent => {
      if (!this.workspace.busy && !this.fields.disabled && this.signature === signature)
        this.workspace.apply(intent);
    };
    this.fields.replaceChildren();
    const options = labeled([...slots.options].sort((a, b) => a.name.localeCompare(b.name, language)));
    for (const slot of labeled(slots.definitions)) {
      const row = document.createElement("details");
      row.dataset.id = slot.id;
      const summary = document.createElement("summary");
      summary.textContent = slot.label;
      summary.dir = "auto";
      row.append(summary);
      row.ontoggle = () => {
        if (!row.open || row.childElementCount !== 1) return;
        const edit = intent => apply({ id: slots.owner, propertyId: slot.id, ...intent });
        row.append(slots.instance ? contents(slot, options, language, edit) :
          settings(slot, slots.names, options, language, edit));
      };
      row.open = open.has(slot.id);
      this.fields.append(row);
    }
    if (slots.sources?.length) this.fields.append(creation(slots.sources, language, create, apply));
  }
}
