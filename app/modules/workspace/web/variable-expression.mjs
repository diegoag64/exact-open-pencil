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

const mathFunctions = [
  ["calc", "expression"], ["clamp", "min, preferred, max"], ["min", "a, b, …"], ["max", "a, b, …"]
].map(([label, text]) => ({ id: label, label, text, insert: label + "(" }));

// Read only through the caret so a closing ')' in the suffix doesn't turn
// the name being typed into an already complete reference.
function completionRange(input, explicit) {
  const { value, selectionStart: caret, selectionEnd } = input;
  if (caret !== selectionEnd) return;
  const tokens = cssValueTokens(value.slice(0, caret));
  const last = tokens.at(-1);
  // The tokenizer includes a trailing sign in both "32px+" and "1e+".
  // Only the binary sign needs spaces when we insert the next operand.
  const sign = last?.text.at(-1);
  if ((sign === "+" || sign === "-") && !value.slice(last.to, caret).trim()) {
    const joined = last.kind === "number" && !/\de[+-]$/i.test(last.text);
    const left = last.kind === "operator" ? tokens.at(-2) : undefined;
    if (joined || left?.kind === "number" || left?.kind === "reference" || left?.text === ")") {
      const before = joined || left.to === last.from ? " " : "";
      const after = value.slice(last.to, caret) || " ";
      return { caret, term: "", from: last.to - 1, to: caret, variablesOnly: false, prefix: before + sign + after };
    }
  }
  const typed = last?.to === caret &&
    (last.kind === "property" || last.kind === "keyword" || last.text === "-");
  const paren = tokens.at(typed ? -2 : -1);
  const name = tokens.at(typed ? -3 : -2);
  const term = typed ? last.text : "";
  const variablesOnly = paren?.text === "(" && name?.text === "var" && name.to === paren.from;
  // Filter by the prefix but replace the whole identifier, even mid-name.
  let to = caret;
  if (typed || variablesOnly || value.startsWith("--", caret))
    to += value.slice(caret).match(/^[\w\u0080-\uFFFF-]*/)[0].length;
  if (variablesOnly) {
    if (value[to] === ")") to++;
    return { caret, term, from: name.from, to, variablesOnly };
  }
  if (typed || explicit || !last || last.kind === "separator" || last.kind === "operator" || last.text === "(")
    return { caret, term, from: caret - term.length, to, variablesOnly: false };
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
  input.setAttribute("aria-keyshortcuts", "Alt+ArrowDown Control+Space");
  input.setAttribute("aria-autocomplete", "list");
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
  input.setAttribute("aria-controls", list.id);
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
  trigger.disabled = search.disabled = input.disabled;
  let completion;
  let inserting = false;

  function close() {
    completion = undefined;
    trigger.setAttribute("aria-expanded", "false");
    picker.hidden = true;
    list.replaceChildren();
    input.removeAttribute("aria-activedescendant");
    search.removeAttribute("aria-activedescendant");
  }
  function moved() {
    return completion && (input.selectionStart !== completion.caret || input.selectionEnd !== completion.caret);
  }
  function choose(option) {
    if (!option || input.disabled || picker.hidden) return;
    if (moved()) return close();
    const insert = (completion?.prefix ?? "") + option.dataset.insert;
    const from = completion?.from ?? input.selectionStart;
    let to = completion?.to ?? input.selectionEnd;
    if (completion?.term && insert.endsWith("(") && input.value[to] === "(") to++;
    input.focus();
    close();
    input.setSelectionRange(from, to);
    // Native editing records the replacement in the textarea's undo history.
    inserting = true;
    try {
      if (document.execCommand("insertText", false, insert)) return;
      input.setRangeText(insert, from, to, "end");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    } finally {
      inserting = false;
    }
  }
  function highlight(option) {
    const owner = completion ? input : search;
    list.querySelector('[aria-selected="true"]')?.setAttribute("aria-selected", "false");
    if (!option) return owner.removeAttribute("aria-activedescendant");
    option.setAttribute("aria-selected", "true");
    owner.setAttribute("aria-activedescendant", option.id);
    option.scrollIntoView({ block: "nearest" });
  }
  function filter(selectedId) {
    const variables = new Map(catalog.map(item => [item.id, item]));
    const items = references.map(([property, text, id]) => {
      const variable = variables.get(id);
      return { id, property, text, insert: `var(${property})`, group: variable?.collectionName ?? "",
        label: completion ? property : variable?.name ?? property };
    });
    if (completion && !completion.variablesOnly) items.unshift(...mathFunctions);
    const term = completion ? completion.term : search.value.trim();
    const matches = term ? fuzzySearch(items, completion ? ["label"] : ["label", "group"], term) : items;
    if (completion && !matches.length) return close();
    picker.hidden = false;
    search.hidden = !!completion;
    list.setAttribute("aria-label", completion ? input.getAttribute("aria-label") : labels.useVariable);
    const groups = new Map();
    let selected;
    list.replaceChildren();
    for (const [index, item] of matches.entries()) {
      if (item.group && !groups.has(item.group)) {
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
      option.dataset.insert = item.insert;
      option.dataset.id = item.id;
      if (option.dataset.id === selectedId) selected = option;
      option.title = item.property ?? item.insert;
      const name = document.createElement("bdi");
      name.textContent = item.label;
      const value = document.createElement("bdi");
      value.textContent = item.text;
      option.append(name, value);
      (groups.get(item.group) ?? list).append(option);
    }
    empty.textContent = matches.length ? "" : labels.noMatchingVariables;
    highlight(selected ?? list.querySelector('[role="option"]'));
  }
  function complete(explicit, selectedId) {
    if (inserting || input.disabled || !input.matches(":focus")) return;
    completion = completionRange(input, explicit);
    if (!completion) return close();
    filter(selectedId);
  }
  input.onselectionchange = () => {
    if (moved()) close();
  };
  input.onpointerdown = () => {
    if (completion) close();
  };
  trigger.onclick = () => {
    if (input.disabled) return;
    if (!picker.hidden && !completion) return input.focus();
    close();
    search.value = "";
    trigger.setAttribute("aria-expanded", "true");
    filter();
    search.focus();
    picker.scrollIntoView({ block: "nearest" });
  };
  search.oninput = event => {
    event.stopPropagation();
    filter();
  };
  function navigate(event) {
    const accept = event.key === "Enter" || (completion && event.key === "Tab" && !event.shiftKey);
    if (event.isComposing || (!accept && !["Escape", "ArrowDown", "ArrowUp"].includes(event.key))) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.repeat && (accept || event.key === "Escape")) return;
    if (event.key === "Escape") return completion ? close() : input.focus();
    const options = [...list.querySelectorAll('[role="option"]')];
    const current = options.findIndex(option => option.getAttribute("aria-selected") === "true");
    if (accept) return choose(options[current]);
    highlight(options[current + (event.key === "ArrowDown" ? 1 : -1)] ?? options[current]);
  }
  search.onkeydown = navigate;
  list.onclick = event => choose(event.target.closest('[role="option"]'));
  const selectedId = list.querySelector('[aria-selected="true"]')?.dataset.id;
  if (input.disabled || picker.hidden) close();
  else if (search.hidden) complete(true, selectedId);
  else filter(selectedId);
  return { close, complete, navigate };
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
  const { close, complete, navigate } = showReferences(editor, variable.cssReferences, catalog, labels, modeLabel);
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
  input.oninput = event => {
    report("");
    if (event.isComposing || !input.value || !["insertText", "deleteContentBackward"].includes(event.inputType))
      return close();
    complete(false);
  };
  input.onkeydown = event => {
    if (event.isComposing) return;
    if (event.ctrlKey && event.key === " ") {
      event.preventDefault();
      event.stopPropagation();
      return complete(true);
    }
    if (event.altKey && event.key === "ArrowDown") {
      event.preventDefault();
      event.stopPropagation();
      return trigger.click();
    }
    if (!picker.hidden && search.hidden) {
      const vertical = event.key === "ArrowUp" || event.key === "ArrowDown";
      if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key) ||
          (vertical && (event.shiftKey || event.ctrlKey || event.metaKey || event.altKey))) return close();
      navigate(event);
      if (event.defaultPrevented) return;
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
    if (event.target === search || search.hidden) close();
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
