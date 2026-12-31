import { cssExpressionPreview, cssExpressionProblem, cssLabels, cssTokenProperty, cssValueTokens, fuzzySearch, tokenNumberToCSS, validator } from "./variable-css.mjs";

// A peer can claim a name before the worker accepts a queued edit. Keep the
// previewed token IDs, rewriting only properties whose spelling changed.
export function rebaseCssExpression(css, previous, current) {
  if (!css.includes("--")) return css;
  const ids = new Map(previous.map(([name, , id]) => [name, id]));
  const names = new Map(current.map(([name, , id]) => [id, name]));
  for (const token of cssValueTokens(css).reverse()) {
    const property = cssTokenProperty(token);
    if (!property) continue;
    const name = names.get(ids.get(property));
    if (!name) return;
    if (name === property) continue;
    const replacement = token.kind === "reference" ? `var(${name})` : name;
    css = css.slice(0, token.from) + replacement + css.slice(token.to);
  }
  return css;
}

function measure(property, value, variables) {
  const probe = document.createElement("div");
  probe.hidden = true;
  for (const [name, text] of variables) probe.style.setProperty(name, text);
  probe.style.setProperty(property, value);
  document.body.append(probe);
  const computed = getComputedStyle(probe).getPropertyValue(property);
  probe.remove();
  return computed;
}

function problemMessage(problem, labels) {
  if (!problem) return "";
  if (problem.kind === "syntax") return labels.cssExpressionSyntax;
  if (problem.kind === "unclosed") return labels.cssExpressionUnclosed;
  const message = problem.kind === "unknown-token" ? labels.cssExpressionUnknownToken
    : problem.kind === "negated-reference" ? labels.cssExpressionNegated : labels.cssExpressionInvalid;
  // English parameterized messages carry their template in input. Translations are strings.
  return (message.input ?? message).replace(/{(name|property)}/g, (_, key) => problem[key]);
}

function createControls(row, variable, mode) {
  const controls = document.createElement("div");
  controls.className = "variable-css-expression";
  const button = document.createElement("button");
  button.type = "button";
  const input = document.createElement("textarea");
  input.className = "variable-css-source";
  input.dir = "ltr";
  input.rows = 2;
  input.spellcheck = false;
  input.placeholder = "clamp(1rem, 4vw, 1.5rem)";
  input.dataset.variableId = variable.id;
  input.dataset.modeId = mode.id;
  const error = document.createElement("small");
  error.setAttribute("role", "alert");
  error.id = "css-error-" + mode.id;
  input.setAttribute("aria-errormessage", error.id);
  input.setAttribute("aria-keyshortcuts", "Alt+ArrowDown");
  // Workspace notices target the inspector's output element.
  const preview = document.createElement("span");
  preview.setAttribute("role", "status");
  preview.dir = "ltr";
  const editor = document.createElement("div");
  editor.className = "variable-css-editor";
  const trigger = document.createElement("button");
  trigger.type = "button";
  trigger.setAttribute("aria-haspopup", "listbox");
  const picker = document.createElement("div");
  picker.className = "variable-css-picker";
  picker.hidden = true;
  const search = document.createElement("input");
  search.setAttribute("role", "combobox");
  search.setAttribute("aria-expanded", "true");
  search.setAttribute("aria-autocomplete", "list");
  search.dir = "auto";
  const list = document.createElement("div");
  list.id = "css-references-" + mode.id;
  list.setAttribute("role", "listbox");
  search.setAttribute("aria-controls", list.id);
  trigger.setAttribute("aria-controls", list.id);
  const empty = document.createElement("div");
  empty.setAttribute("aria-live", "polite");
  picker.append(search, list, empty);
  editor.append(trigger, input, error, picker);
  controls.append(editor, button, preview);
  row.append(controls);
  // A CSS draft is separate from both the literal and formula controls on this row.
  input.onchange = event => event.stopPropagation();
  search.onchange = event => event.stopPropagation();
  trigger.onmousedown = list.onmousedown = event => event.preventDefault();
  button.onmousedown = event => {
    if (editor.matches(":focus-within")) event.preventDefault();
  };
  return controls;
}

function showReferences(editor, references, catalog, labels, modeLabel) {
  const [trigger, input, , picker] = editor.children;
  const [search, list, empty] = picker.children;
  trigger.textContent = labels.useVariable;
  trigger.setAttribute("aria-label", modeLabel(labels.useVariable));
  search.placeholder = labels.searchVariables;
  search.setAttribute("aria-label", labels.searchVariables);
  list.setAttribute("aria-label", labels.useVariable);
  trigger.disabled = search.disabled = input.disabled;

  function close() {
    trigger.setAttribute("aria-expanded", "false");
    picker.hidden = true;
    list.replaceChildren();
    search.removeAttribute("aria-activedescendant");
  }
  function choose(option) {
    if (!option || input.disabled || picker.hidden) return;
    const reference = `var(${option.dataset.property})`;
    const { selectionStart, selectionEnd } = input;
    input.focus();
    input.setSelectionRange(selectionStart, selectionEnd);
    // Native editing records the replacement in the textarea's undo history.
    if (document.execCommand("insertText", false, reference)) return;
    input.setRangeText(reference, selectionStart, selectionEnd, "end");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }
  function highlight(option) {
    list.querySelector('[aria-selected="true"]')?.setAttribute("aria-selected", "false");
    if (!option) return search.removeAttribute("aria-activedescendant");
    option.setAttribute("aria-selected", "true");
    search.setAttribute("aria-activedescendant", option.id);
    option.scrollIntoView({ block: "nearest" });
  }
  function filter(selectedId) {
    const variables = new Map(catalog.map(item => [item.id, item]));
    const items = references.map(([property, text, id]) => {
      const variable = variables.get(id);
      return { id, property, text, label: variable?.name ?? property, group: variable?.collectionName ?? "" };
    });
    const term = search.value.trim();
    const matches = term ? fuzzySearch(items, ["label", "group"], term) : items;
    const groups = new Map();
    let selected;
    list.replaceChildren();
    for (const [index, item] of matches.entries()) {
      if (!groups.has(item.group)) {
        const group = document.createElement("div");
        group.setAttribute("role", "group");
        group.setAttribute("aria-label", item.group);
        group.textContent = item.group;
        groups.set(item.group, group);
        list.append(group);
      }
      const option = document.createElement("div");
      option.id = list.id + "-" + index;
      option.setAttribute("role", "option");
      option.setAttribute("aria-selected", "false");
      option.dataset.property = item.property;
      option.dataset.id = item.id;
      if (option.dataset.id === selectedId) selected = option;
      option.title = item.property;
      const name = document.createElement("bdi");
      name.textContent = item.label;
      const value = document.createElement("bdi");
      value.textContent = item.text;
      option.append(name, value);
      groups.get(item.group).append(option);
    }
    empty.textContent = matches.length ? "" : labels.noMatchingVariables;
    highlight(selected ?? list.querySelector('[role="option"]'));
  }
  trigger.onclick = () => {
    if (input.disabled) return;
    if (!picker.hidden) return input.focus();
    search.value = "";
    picker.hidden = false;
    trigger.setAttribute("aria-expanded", "true");
    search.focus();
    filter();
    picker.scrollIntoView({ block: "nearest" });
  };
  search.oninput = event => {
    event.stopPropagation();
    filter();
  };
  search.onkeydown = event => {
    if (event.isComposing || !["Escape", "Enter", "ArrowDown", "ArrowUp"].includes(event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.repeat && (event.key === "Enter" || event.key === "Escape")) return;
    if (event.key === "Escape") return input.focus();
    const options = [...list.querySelectorAll('[role="option"]')];
    const current = options.findIndex(option => option.getAttribute("aria-selected") === "true");
    if (event.key === "Enter") return choose(options[current]);
    highlight(options[current + (event.key === "ArrowDown" ? 1 : -1)] ?? options[current]);
  };
  list.onclick = event => choose(event.target.closest('[role="option"]'));
  if (input.disabled || picker.hidden) close();
  else filter(list.querySelector('[aria-selected="true"]')?.dataset.id);
  return close;
}

export function showCssExpression(row, variable, mode, catalog, language, disabled, edit) {
  const controls = row.querySelector(".variable-css-expression") ?? createControls(row, variable, mode);
  const [editor, button, preview] = controls.children;
  const [trigger, input, error, picker] = editor.children;
  const search = picker.firstElementChild;
  const labels = cssLabels[language.toLowerCase()] ?? cssLabels.en;
  const multiple = variable.modes.length > 1;
  input.setAttribute("aria-label", multiple ? mode.name + ": " + labels.expression : labels.expression);
  input.title = labels.expressionHint;
  input.disabled = button.disabled = disabled;
  const modeLabel = action => multiple ? action + ": " + mode.name : action;
  const close = showReferences(editor, variable.cssReferences, catalog, labels, modeLabel);
  const show = visible => {
    editor.hidden = !visible;
    const action = visible ? labels.removeExpression : labels.addExpression;
    button.textContent = action;
    button.setAttribute("aria-label", modeLabel(action));
  };
  const report = message => {
    input.setAttribute("aria-invalid", String(!!message));
    error.textContent = message;
    error.hidden = !message;
    const css = input.value.trim();
    const result = !message && css && cssExpressionPreview(css, variable.effectiveUnit,
      new Map(variable.cssReferences), measure);
    preview.hidden = !result;
    preview.textContent = result ? (result.approximate ? "≈ " : "") +
      tokenNumberToCSS(result.value, variable.effectiveUnit) : "";
  };
  const reset = () => {
    input.defaultValue = input.value = mode.css;
    input.setSelectionRange(input.value.length, input.value.length);
    report("");
    show(!!mode.css);
  };
  if (!editor.matches(":focus-within") || disabled) reset();
  const validate = () => {
    const css = input.value.trim();
    const problem = css && cssExpressionProblem(css, variable.effectiveUnit,
      new Map(variable.cssReferences), validator, (property, value) => CSS.supports(property, value));
    report(problemMessage(problem, labels));
    return !problem;
  };
  input.oninput = () => report("");
  input.onkeydown = event => {
    if (event.isComposing) return;
    if (event.altKey && event.key === "ArrowDown") {
      event.preventDefault();
      event.stopPropagation();
      return trigger.click();
    }
    if (!["Enter", "Escape"].includes(event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    // The first keydown may have just returned focus from the picker.
    if (event.repeat) return;
    if (event.key === "Escape") reset();
    else if (!validate()) return;
    input.blur();
  };
  // Moving focus into the picker must not commit a partial expression.
  input.onblur = trigger.onblur = search.onblur = event => {
    if (event.target === search) close();
    if (editor.contains(event.relatedTarget)) return;
    if (event.target.disabled || input.disabled || !validate()) return;
    const css = input.value.trim();
    if (css === mode.css) reset();
    else edit(input, css);
  };
  button.onclick = () => {
    if (button.disabled) return;
    if (editor.hidden) {
      show(true);
      input.focus();
    } else {
      close();
      reset();
      if (mode.css) edit(input, "");
    }
  };
}
