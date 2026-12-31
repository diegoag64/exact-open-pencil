import { cssExpressionPreview, cssExpressionProblem, cssLabels, cssTokenProperty, cssValueTokens, tokenNumberToCSS, validator } from "./variable-css.mjs";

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
  // Workspace notices target the inspector's output element.
  const preview = document.createElement("span");
  preview.setAttribute("role", "status");
  preview.dir = "ltr";
  controls.append(input, error, button, preview);
  row.append(controls);
  // A CSS draft is separate from both the literal and formula controls on this row.
  input.onchange = event => event.stopPropagation();
  button.onmousedown = event => {
    if (input.matches(":focus")) event.preventDefault();
  };
  return controls;
}

export function showCssExpression(row, variable, mode, language, disabled, edit) {
  const controls = row.querySelector(".variable-css-expression") ?? createControls(row, variable, mode);
  const [input, error, button, preview] = controls.children;
  const labels = cssLabels[language.toLowerCase()] ?? cssLabels.en;
  const multiple = variable.modes.length > 1;
  input.setAttribute("aria-label", multiple ? mode.name + ": " + labels.expression : labels.expression);
  input.title = labels.expressionHint;
  input.disabled = button.disabled = disabled;
  const show = visible => {
    input.hidden = !visible;
    const action = visible ? labels.removeExpression : labels.addExpression;
    button.textContent = action;
    button.setAttribute("aria-label", multiple ? action + ": " + mode.name : action);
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
    report("");
    show(!!mode.css);
  };
  if (!input.matches(":focus") || disabled) reset();
  const validate = () => {
    const css = input.value.trim();
    const problem = css && cssExpressionProblem(css, variable.effectiveUnit,
      new Map(variable.cssReferences), validator, (property, value) => CSS.supports(property, value));
    report(problemMessage(problem, labels));
    return !problem;
  };
  input.oninput = () => report("");
  input.onkeydown = event => {
    if (event.isComposing || !["Enter", "Escape"].includes(event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.key === "Escape") reset();
    else if (!validate()) return;
    input.blur();
  };
  input.onblur = () => {
    if (input.disabled || !validate()) return;
    const css = input.value.trim();
    if (css === mode.css) reset();
    else edit(input, css);
  };
  button.onclick = () => {
    if (button.disabled) return;
    if (input.hidden) {
      show(true);
      input.focus();
    } else {
      reset();
      if (mode.css) edit(input, "");
    }
  };
}
