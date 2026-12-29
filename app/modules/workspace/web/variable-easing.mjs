import {
  CURVE_PRESETS, SPRING_PRESETS, listedCurve, easingBezier, easingPreset, easingSpring,
  springBounce, springWithBounce, parseCSSEasing, variableEasingMessageDefaults, easingTranslations,
} from "./easing-data.mjs";

const presets = [...CURVE_PRESETS, ...SPRING_PRESETS];

export function easingControls(row, variableId, modeId) {
  row.className = "variable-expression variable-easing";
  const preset = document.createElement("select");
  const mode = document.createElement("select");
  mode.className = "spring-mode";
  const details = document.createElement("label");
  const input = document.createElement("input");
  input.dir = "ltr";
  for (const field of [preset, mode, input]) {
    field.dataset.variableId = variableId;
    field.dataset.modeId = modeId;
  }
  details.append(document.createElement("span"), input);
  row.append(document.createElement("span"), preset, mode, details);
}

export function showEasing(row, title, value, language, disabled, draft) {
  const labels = easingTranslations[language.toLowerCase()] ?? variableEasingMessageDefaults;
  const [name, preset, mode, details] = row.children;
  const [caption, input] = details.children;
  name.textContent = title;
  if (preset.lang !== language) {
    preset.lang = language;
    preset.replaceChildren(...presets.map(({ curve, message }) => new Option(labels[message], curve)));
    mode.replaceChildren(new Option(labels.time, "TIME"),
      new Option(labels.physics + " · " + labels.iosWeb, "IOS_WEB"),
      new Option(labels.physics + " · " + labels.android, "ANDROID"));
  }
  preset.setAttribute("aria-label", labels.presets + ": " + title);
  mode.setAttribute("aria-label", labels.springMode + ": " + title);
  preset.disabled = mode.disabled = input.disabled = disabled || !value;
  preset.value = value ? listedCurve(value) : "";
  preset.easingValue = mode.easingValue = value;
  const spring = value && easingSpring(value);
  mode.hidden = !spring;
  mode.value = spring?.type === "PHYSICAL" ? spring.platform ?? "IOS_WEB" : "TIME";
  if (draft === input && !input.disabled) return;
  // Interpret a draft against the curve it displayed, even across a queued edit.
  input.easingValue = value;
  const curve = value && easingBezier(value);
  details.hidden = !curve && !spring;
  if (details.hidden) return;
  input.type = spring && spring.type !== "PHYSICAL" ? "number" : "text";
  if (curve) {
    caption.textContent = labels.bezier;
    input.value = [curve.x1, curve.y1, curve.x2, curve.y2].map(n => Number(n.toFixed(3))).join(", ");
  } else if (spring.type === "PHYSICAL") {
    caption.textContent = [labels.stiffness, labels.damping, labels.mass].join(", ");
    input.value = [spring.stiffness, spring.damping, spring.mass].join(", ");
  } else {
    caption.textContent = labels.bounce;
    input.min = "0";
    input.max = "1";
    input.step = "0.01";
    input.value = String(Number(springBounce(spring).toFixed(2)));
  }
  input.setAttribute("aria-label", caption.textContent + ": " + title);
}

export function readEasing(field) {
  const current = field.easingValue;
  const text = field.value.trim();
  if (!text || !current) return;
  const spring = easingSpring(current);
  if (field.matches(".spring-mode")) {
    if (!spring || !["TIME", "IOS_WEB", "ANDROID"].includes(text)) return;
    const { stiffness, damping, mass } = spring;
    const physics = { stiffness, damping, mass };
    return { easing: "CUSTOM_SPRING", spring: text === "TIME" ? physics :
      { ...physics, type: "PHYSICAL", platform: text } };
  }
  if (field.matches("select")) {
    if (!presets.some(({ curve }) => curve === text)) return;
    if (text === "CUSTOM_CUBIC")
      return { easing: text, bezier: easingBezier(current) ?? easingBezier(easingPreset("OUT_CUBIC")) };
    if (text === "CUSTOM_SPRING")
      return { easing: text, spring: spring ?? springWithBounce(0) };
    return easingPreset(text);
  }
  if (spring && spring.type !== "PHYSICAL") {
    const bounce = Number(text);
    if (bounce >= 0 && bounce <= 1) return { easing: "CUSTOM_SPRING", spring: springWithBounce(bounce) };
    return;
  }
  // Reject empty components and values that overflow FIG's single-precision fields.
  const parts = text.split(",").map(part => part.trim());
  if (parts.some(part => !part || !Number.isFinite(Math.fround(Number(part))))) return;
  if (spring) {
    const [stiffness, damping, mass] = parts.map(Number);
    if (parts.length === 3 && stiffness >= 1 && damping >= 0 && mass >= 0.1)
      return { easing: "CUSTOM_SPRING", spring: { ...spring, stiffness, damping, mass } };
    return;
  }
  return parseCSSEasing("cubic-bezier(" + text + ")") ?? undefined;
}
