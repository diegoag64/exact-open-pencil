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

// The tokenizer includes a trailing sign in both "32px+" and "1e+".
// Only the binary sign needs spaces when we insert the next operand.
function binaryPrefix(value, caret, last, left) {
  const sign = last?.text.at(-1);
  if (sign !== "+" && sign !== "-") return;
  const after = value.slice(last.to, caret) || " ";
  if (after.trim()) return;
  if (last.kind === "number" && !/\de[+-]$/i.test(last.text)) return " " + sign + after;
  if (last.kind === "operator" && (left?.kind === "number" || left?.kind === "reference" || left?.text === ")"))
    return (left.to === last.from ? " " : "") + sign + after;
}

// Read only through the caret so a closing ')' in the suffix doesn't turn
// the name being typed into an already complete reference.
function completionRange(input, explicit) {
  const { value, selectionStart: caret, selectionEnd } = input;
  if (caret !== selectionEnd) return;
  const tokens = cssValueTokens(value.slice(0, caret));
  const last = tokens.at(-1);
  const prefix = binaryPrefix(value, caret, last, tokens.at(-2));
  const typed = !prefix && last?.to === caret &&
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
  if (prefix || typed || explicit || !last || last.kind === "separator" || last.kind === "operator" || last.text === "(")
    return { caret, term, from: prefix ? last.to - 1 : caret - term.length, to, variablesOnly: false, prefix };
}

// Leave the source, clipboard and undo history in the textarea. Paint just
// the resolved property names behind it, using the same UTF-16 offsets.
function referencePills(input, references, catalog) {
  const layer = input.previousElementSibling;
  const hint = input.title;
  const variables = new Map(catalog.map(item => [item.id, item]));
  const titles = new Map(references.map(([property, text, id]) => {
    const variable = variables.get(id);
    return [property, [variable?.collectionName, variable?.name, text].join(" · ")];
  }));
  let ranges = [];
  function syncScroll() {
    layer.scrollTop = input.scrollTop;
    layer.scrollLeft = input.scrollLeft;
  }
  function render() {
    const source = input.value;
    input.title = hint;
    let cursor = 0;
    ranges = [];
    layer.replaceChildren();
    for (const token of cssValueTokens(source)) {
      if (token.kind !== "reference") continue;
      const property = cssTokenProperty(token);
      if (!titles.has(property)) continue;
      const from = token.from + token.text.indexOf(property);
      const to = from + property.length;
      const pill = document.createElement("span");
      pill.dataset.reference = property;
      pill.textContent = property;
      pill.title = titles.get(property);
      layer.append(source.slice(cursor, from), pill);
      ranges.push({ from, to, pill });
      cursor = to;
    }
    // Preserve an empty last line when scrolling a multiline draft.
    if (cursor) layer.append(source.slice(cursor), "\u200b");
    syncScroll();
  }
  input.onscroll = syncScroll;
  input.onpointerup = snap;
  input.onkeyup = () => {
    if (movement) snap();
  };
  input.onpointermove = ({ clientX, clientY }) => {
    const hit = ranges.find(({ pill }) => [...pill.getClientRects()].some(rect =>
      clientX >= rect.left && clientX <= rect.right && clientY >= rect.top && clientY <= rect.bottom));
    const title = hit?.pill.title ?? hint;
    if (input.title !== title) input.title = title;
  };
  // Native line and word moves can land inside a wrapped reference.
  // Snap in the direction of travel so repeated moves make progress.
  let movement;
  function snap() {
    const direction = movement;
    movement = undefined;
    const { selectionStart: start, selectionEnd: end, selectionDirection } = input;
    const inside = offset => ranges.find(({ from, to }) => from < offset && offset < to);
    const first = inside(start);
    if (start === end) {
      if (!first) return;
      const nearest = start - first.from < first.to - start ? "from" : "to";
      const edge = first[direction ?? nearest];
      input.setSelectionRange(edge, edge);
    } else {
      const last = inside(end);
      if (!first && !last) return;
      const reverse = selectionDirection === "backward";
      const left = first?.[reverse && direction ? direction : "from"] ?? start;
      const right = last?.[!reverse && direction ? direction : "to"] ?? end;
      input.setSelectionRange(left, right, selectionDirection);
    }
  }
  function selectAdjacent(backward) {
    const { selectionStart: start, selectionEnd: end } = input;
    if (start !== end) return;
    const adjacent = ranges.find(({ from, to }) => (backward ? to : from) === start);
    if (!adjacent) return false;
    input.setSelectionRange(adjacent.from, adjacent.to);
    return true;
  }
  input.onbeforeinput = event => {
    if (event.isComposing) return;
    snap();
    // Virtual keyboards may skip keydown. WebKit has already chosen its
    // deletion range by beforeinput, so replace that edit explicitly.
    if (event.cancelable && ["deleteContentBackward", "deleteContentForward"].includes(event.inputType) &&
        selectAdjacent(event.inputType === "deleteContentBackward")) {
      event.preventDefault();
      document.execCommand("delete");
    }
  };
  function keydown(event) {
    snap();
    if (["ArrowUp", "ArrowLeft", "Home", "PageUp"].includes(event.key)) movement = "from";
    if (["ArrowDown", "ArrowRight", "End", "PageDown"].includes(event.key)) movement = "to";
    if (event.key === "Backspace" || event.key === "Delete") {
      if (event.metaKey) return;
      selectAdjacent(event.key === "Backspace");
      return;
    }
    const backward = event.key === "ArrowLeft";
    // Let the browser handle modified arrows (word moves or history navigation).
    if ((!backward && event.key !== "ArrowRight") || event.metaKey || event.ctrlKey || event.altKey) return;
    const { selectionStart: start, selectionEnd: end, selectionDirection } = input;
    if (!event.shiftKey && start !== end) return;
    const reverse = selectionDirection === "backward";
    const head = reverse ? start : end;
    const adjacent = ranges.find(({ from, to }) => (backward ? to : from) === head);
    if (!adjacent) return;
    event.preventDefault();
    const next = backward ? adjacent.from : adjacent.to;
    const anchor = event.shiftKey ? (reverse ? end : start) : next;
    input.setSelectionRange(Math.min(next, anchor), Math.max(next, anchor), next < anchor ? "backward" : "forward");
  }
  return { render, snap, keydown };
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
  const field = document.createElement("div");
  field.className = "variable-css-field";
  const layer = document.createElement("div");
  layer.className = "variable-css-pills";
  layer.dir = "ltr";
  layer.setAttribute("aria-hidden", "true");
  field.append(layer, input);
  editor.append(trigger, field, error, picker);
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

function showReferences(editor, input, references, catalog, labels, modeLabel, pills) {
  const [trigger, , , picker] = editor.children;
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
    pills.snap();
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
  const [trigger, field, error, picker] = editor.children;
  const input = field.lastElementChild;
  const search = picker.firstElementChild;
  const labels = cssLabels[language.toLowerCase()] ?? cssLabels.en;
  const multiple = variable.modes.length > 1;
  input.setAttribute("aria-label", multiple ? mode.name + ": " + labels.expression : labels.expression);
  input.title = labels.expressionHint;
  input.disabled = button.disabled = disabled;
  const modeLabel = action => multiple ? action + ": " + mode.name : action;
  const pills = referencePills(input, variable.cssReferences, catalog);
  const { close, complete, navigate } = showReferences(editor, input, variable.cssReferences, catalog, labels, modeLabel, pills);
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
    pills.render();
    report("");
    show(!!mode.css);
  };
  if (!editor.matches(":focus-within") || disabled) reset();
  else pills.render();
  const validate = () => {
    const css = input.value.trim();
    const problem = css && cssExpressionProblem(css, variable.effectiveUnit,
      new Map(variable.cssReferences), validator, (property, value) => CSS.supports(property, value));
    report(problemMessage(problem, labels));
    return !problem;
  };
  input.oninput = event => {
    pills.render();
    report("");
    if (event.isComposing || !input.value || !["insertText", "deleteContentBackward"].includes(event.inputType))
      return close();
    complete(false);
  };
  input.onkeydown = event => {
    if (event.isComposing) return;
    pills.keydown(event);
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
