import {
  allComponentLabels, propertyManagementLabels, slotLabels, variantLabels, visibilityPropertyLabels,
} from "./locale.mjs";

function field(name, input) {
  const label = document.createElement("label");
  const text = document.createElement("bdi");
  text.textContent = name;
  label.append(text, input);
  return label;
}

function addForm(labels, action, commit) {
  const form = document.createElement("form");
  form.className = "property-create";
  const inputs = labels.map(label => {
    const input = document.createElement("input");
    input.dir = "auto";
    input.autocomplete = "off";
    input.required = true;
    form.append(field(label, input));
    return input;
  });
  const button = document.createElement("button");
  button.textContent = action;
  button.disabled = true;
  form.append(button);
  form.oninput = () => { button.disabled = inputs.some(input => !input.value.trim()); };
  form.onsubmit = event => {
    event.preventDefault();
    if (!button.disabled) commit(...inputs.map(input => input.value.trim()));
  };
  return form;
}

function valuePicker(axis, current, commit, disabled = false) {
  const select = document.createElement("select");
  select.disabled = disabled;
  for (const value of axis.variantOptions) {
    const option = new Option(value, value);
    option.disabled = !!axis.available && !axis.available.includes(value);
    select.add(option);
  }
  select.value = current;
  select.onchange = () => {
    const value = select.value;
    select.value = current;
    if (!select.disabled && value !== current) commit(value);
  };
  return field(axis.name, select);
}

export function instanceVariantPickers(axes, apply, disabled = false) {
  return axes.map(axis => valuePicker(axis, axis.value, value =>
    apply({ kind: "instancePropertySet", propertyId: axis.id, value }), disabled));
}

function instanceSwapPicker(swap, language, kind, apply) {
  const select = document.createElement("select");
  select.disabled = swap.disabled;
  const preferred = document.createElement("optgroup");
  preferred.label = slotLabels[language][5];
  const others = document.createElement("optgroup");
  others.label = allComponentLabels[language];
  const choices = [...swap.options].sort((a, b) => a.label.localeCompare(b.label, language));
  for (const choice of choices) {
    const option = new Option(choice.label, choice.id);
    option.disabled = !!choice.disabled;
    (choice.preferred ? preferred : others).append(option);
  }
  if (preferred.childElementCount) select.append(preferred, others);
  else select.append(...others.children);
  select.value = swap.value;
  select.onchange = () => {
    const value = select.value;
    select.value = swap.value;
    if (!select.disabled && value !== swap.value && choices.some(choice => choice.id === value && !choice.disabled))
      apply({ kind, propertyId: swap.id, value });
  };
  const label = field(swap.name, select);
  const status = document.createElement("small");
  const [, , , , , defaultLabel, inherited, overridden] = visibilityPropertyLabels[language];
  status.textContent = kind === "componentPropertyDefault" ? defaultLabel : swap.overridden ? overridden : inherited;
  label.firstElementChild.after(status);
  return label;
}

export function propertyPicker(property, language, kind, apply) {
  const fields = document.createDocumentFragment();
  // Instance swap controls have options even when the instance omits the definition type.
  if (property.options) fields.append(instanceSwapPicker(property, language, kind, apply));
  const [, , , , linkLabel, detachLabel] = propertyManagementLabels[language];
  const binding = { BOOLEAN: "componentVisibilityBind", TEXT: "componentTextBind", INSTANCE_SWAP: "componentSwapBind" };
  const unbinding = { BOOLEAN: "componentVisibilityUnbind", TEXT: "componentTextUnbind", INSTANCE_SWAP: "componentSwapUnbind" };
  for (const layer of property.detachable ?? []) {
    const row = document.createElement("div");
    row.className = "property-binding";
    const path = document.createElement("bdi");
    path.textContent = layer.name;
    const detach = document.createElement("button");
    detach.type = "button";
    detach.textContent = detachLabel;
    detach.setAttribute("aria-label", detachLabel + ": " + layer.name);
    detach.onclick = () => apply({ kind: unbinding[property.type], propertyId: property.id, layerId: layer.id });
    row.append(path, detach);
    fields.append(row);
    const options = layer.bindingOptions ?? property.bindingOptions;
    if (options) {
      const select = document.createElement("select");
      const source = property.type === "BOOLEAN" ? layer.name : `${layer.name} (${property.name})`;
      select.setAttribute("aria-label", linkLabel + ": " + source);
      select.append(...options.map(option => new Option(option.name, option.id)));
      select.value = property.id;
      select.onchange = () => {
        const propertyId = select.value;
        select.value = property.id;
        if (propertyId !== property.id && options.some(option => option.id === propertyId))
          apply({ kind: binding[property.type], propertyId, fromPropertyId: property.id, layerId: layer.id });
      };
      fields.append(select);
    }
  }
  if (!property.linkable?.length) return fields;
  const link = document.createElement("select");
  const prompt = new Option(visibilityPropertyLabels[language][2], "");
  prompt.disabled = true;
  link.append(prompt, ...property.linkable.map(layer => new Option(layer.name, layer.id)));
  link.value = "";
  link.onchange = () => {
    const layerId = link.value;
    link.value = "";
    if (property.linkable.some(layer => layer.id === layerId))
      apply({ kind: binding[property.type], propertyId: property.id, layerId });
  };
  fields.append(field(linkLabel + ": " + property.name, link));
  return fields;
}

export class VariantInspector {
  constructor(workspace, panel) {
    this.workspace = workspace;
    this.panel = panel;
    this.fields = panel.querySelector("fieldset");
  }

  inspect() {
    const { state, active, language, busy } = this.workspace;
    const view = state?.componentPropertyControls;
    const variants = view?.variants;
    this.panel.hidden = !variants;
    if (!variants) {
      this.selection = this.signature = null;
      this.fields.replaceChildren();
      return;
    }
    this.fields.disabled = busy || variants.disabled;
    if (busy) return;
    // Keep drafts and disclosure state through unrelated workspace updates.
    const selection = JSON.stringify([active, view.id]);
    const members = state.componentVariants;
    const signature = JSON.stringify([selection, language, variants, members]);
    if (signature === this.signature) return;
    const same = selection === this.selection;
    const open = new Set(same ? Array.from(this.fields.querySelectorAll("details[open]"), row => row.dataset.id) : []);
    if (!same) this.member = null;
    this.signature = signature;
    this.selection = selection;
    const [title, variant, name, initial, add] = variantLabels[language];
    this.panel.firstElementChild.textContent = title;
    const { axes } = variants;
    const apply = intent => {
      if (!this.workspace.busy && !this.fields.disabled && this.signature === signature)
        this.workspace.apply({ id: view.id, ...intent });
    };
    this.fields.replaceChildren();
    if (!members) {
      this.fields.append(...instanceVariantPickers(axes, apply));
      return;
    }
    if (members.length && axes.length) {
      // The workspace selects top-level layers, so choose a member from its set.
      const picker = document.createElement("select");
      const labels = members.map(({ componentPropertyValues }) =>
        axes.map(({ name }) => name + "=" + (componentPropertyValues[name] ?? "")).join(", "));
      // Removing an axis can make distinct members show the same combination.
      const ambiguous = new Set(labels).size !== labels.length;
      labels.forEach((label, index) => {
        picker.add(new Option(ambiguous ? (index + 1) + " · " + label : label, members[index].id));
      });
      if (members.some(member => member.id === this.member)) picker.value = this.member;
      const values = document.createElement("fieldset");
      values.className = "property-create";
      picker.onchange = () => {
        const member = members[picker.selectedIndex];
        this.member = member.id;
        values.disabled = variants.lockedMembers.includes(member.id);
        values.replaceChildren(...axes.map(axis => valuePicker(axis, member.componentPropertyValues[axis.name], value =>
          apply({ kind: "variantValueSet", id: member.id, propertyId: axis.id, value }))));
      };
      picker.onchange();
      this.fields.append(field(variant, picker), values);
    }
    const definitions = document.createElement("fieldset");
    definitions.disabled = variants.lockedMembers.length > 0;
    for (const axis of axes) {
      const row = this.axisEditor(axis, members, intent => apply({ propertyId: axis.id, ...intent }));
      row.open = open.has(axis.id);
      definitions.append(row);
    }
    definitions.append(addForm([name, initial], add, (name, value) =>
      apply({ kind: "variantPropertyAdd", name, value })));
    this.fields.append(definitions);
  }

  axisEditor(axis, members, apply) {
    const { language } = this.workspace;
    const [, rename, remove] = propertyManagementLabels[language];
    const [, , , , , add, renameValue, removeValue, replacement] = variantLabels[language];
    const details = document.createElement("details");
    details.dataset.id = axis.id;
    const summary = document.createElement("summary");
    summary.textContent = axis.name + " · " + axis.variantOptions.join(", ");
    const body = document.createElement("div");
    details.append(summary, body);
    body.append(this.management(axis.name, rename, remove,
      name => apply({ kind: "variantPropertyRename", name }), () => apply({ kind: "variantPropertyRemove" })));
    const used = new Set(members.map(member => member.componentPropertyValues[axis.name]));
    const select = document.createElement("select");
    for (const value of axis.variantOptions) {
      const form = this.management(value, renameValue, removeValue,
        next => apply({ kind: "variantValueRename", previousValue: value, value: next }),
        () => {
          if (!used.has(value)) return apply({ kind: "variantValueRemove", value });
          select.setAttribute("aria-label", replacement + ": " + value);
          select.replaceChildren(new Option(replacement, ""));
          for (const other of axis.variantOptions) if (other !== value) select.add(new Option(other, other));
          select.onchange = () => {
            if (select.value) apply({ kind: "variantValueRemove", value, replacement: select.value });
            select.value = "";
          };
          form.append(select);
          select.focus();
        });
      form.lastElementChild.disabled = used.has(value) && axis.variantOptions.length < 2;
      body.append(form);
    }
    body.append(addForm([add + ": " + axis.name], add, value => apply({ kind: "variantValueAdd", value })));
    return details;
  }

  management(name, renameLabel, removeLabel, rename, remove) {
    const form = this.workspace.makeManagementForm("property-management");
    const [input, submit, button] = form.children;
    this.workspace.inspectRenameField(form, name, renameLabel, true);
    button.textContent = removeLabel;
    button.setAttribute("aria-label", removeLabel + ": " + name);
    form.onsubmit = event => {
      event.preventDefault();
      if (!submit.disabled) rename(input.value.trim());
    };
    button.onclick = remove;
    return form;
  }
}
