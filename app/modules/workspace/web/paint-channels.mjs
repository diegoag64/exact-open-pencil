import { convertToHsb, convertToHsl, convertToRgb, rgba255ToColor } from "./text-input.mjs";

export function paintChannels({ r, g, b, a }, format) {
  const rgb = { space: "rgb", r: r * 255, g: g * 255, b: b * 255, alpha: a };
  return format === "hsl" ? convertToHsl(rgb) : format === "hsb" ? convertToHsb(rgb) : rgb;
}

export function channelValues(color, format) {
  const model = paintChannels(color, format);
  return [...format].map(key => Math.round(model[key])).concat(Math.round(color.a * 100));
}

export function channelPaint({ color, format, channel }, value) {
  if (channel === "a") return { ...color, a: value / 100 };
  if (format === "rgb") return { ...color, [channel]: value / 255 };
  const model = paintChannels(color, format);
  // OpenPencil starts HSL saturation at mid-lightness on black or white.
  if (format === "hsl" && channel === "s" && !model.s && value > 0 && (model.l <= 0 || model.l >= 100))
    model.l = 50;
  model[channel] = channel === "h" ? value % 360 : value;
  const rgb = convertToRgb(model);
  return rgba255ToColor(rgb.r, rgb.g, rgb.b, rgb.alpha);
}
