// Shader effects the port draws over a layer, and the settings it passes on.
// Each gave the same pixels in repeated runs, at both ends of every setting,
// without loading anything. Other effects react to the pointer, need several
// frames or, like Ascii, fetch a font. ObjectTracker's labels fetch one too.
export const edges = ["stretch", "transparent", "mirror", "wrap"];
export const spaces = ["linear", "oklch", "oklab", "hsl", "hsv", "lch"];

// [least, most] for a number, a list of names for a choice.
export const layerEffects = {
  AngularBlur: {
    intensity: [0, 100], center: "point", dispersion: [-1, 1], falloff: [0, 1], focus: [0, 1],
    bias: [-1, 1], highlights: [0, 1], jitter: [0, 1],
  },
  BarnDoors: { progress: [0, 1], angle: [0, 360], feather: [0, 1], invert: "switch" },
  BarShift: { count: [1, 30], angle: [-180, 180], intensity: [0, 1], seed: [0, 100], speed: [-2, 2], edges },
  Bend: { strength: [-1, 1], falloff: [0, 1], angle: [0, 360], edges },
  BlockDissolve: { progress: [0, 1], blockSize: [0.01, 0.5], softness: [0, 1], invert: "switch" },
  BrightnessContrast: { brightness: [-1, 1], contrast: [-1, 1] },
  Bulge: { center: "point", strength: [-1, 1], radius: [0, 5], falloff: [0, 1], edges },
  Chalkboard: {
    boardColor: "color", chalkColor: "color", edgeSensitivity: [0, 1], edgeThickness: [0.5, 4],
    shading: [0, 1], hatchScale: [3, 24], grain: [0, 1],
  },
  CheckerWipe: { progress: [0, 1], blockSize: [0.02, 0.5], softness: [0, 1], invert: "switch" },
  ChromaticAberration: {
    strength: [0, 1], angle: [0, 360], redOffset: [-2, 2], greenOffset: [-2, 2], blueOffset: [-2, 2],
  },
  ConcentricSpin: {
    intensity: [0, 100], rings: [1, 30], smoothness: [0, 1], seed: [0, 100], speed: [-5, 5],
    speedRandomness: [0, 1], edges, center: "point",
  },
  ContourLines: {
    levels: [2, 30], lineWidth: [0.5, 5], softness: [0, 1], gamma: [0.1, 2], invert: "switch",
    source: ["luminance", "alpha"], colorMode: ["source", "custom"], lineColor: "color",
    backgroundColor: "color",
  },
  CornerPin: {
    topLeft: "point", topRight: "point", bottomLeft: "point", bottomRight: "point", amount: [0, 1], edges,
  },
  DiamondWipe: { progress: [0, 1], size: [0.02, 0.5], feather: [0, 1], invert: "switch" },
  DiffuseBlur: { intensity: [0, 100], edges, chromatic: [0, 1] },
  DisplacementMap: { amount: [0, 1], channelMode: ["twoAxis", "directional"], angle: [0, 360], edges },
  DropShadow: {
    color: "color", distance: [0, 1], angle: [0, 360], blur: [0, 20], intensity: [0, 1], cutout: "switch",
  },
  Duotone: { colorA: "color", colorB: "color", blend: [0, 1], colorSpace: spaces },
  Engraving: {
    style: ["line", "crosshatch", "spiral"], frequency: [20, 300], angle: [0, 360], center: "point",
    relief: [0, 2], waviness: [0, 1], contrast: [0.25, 3], inkColor: "color", paperColor: "color",
  },
  Exposure: { exposure: [0, 8] },
  FilmGrain: { strength: [0, 1], bias: [0, 10], animated: "switch" },
  Flip: { flipX: "switch", flipY: "switch" },
  FlowField: {
    strength: [0, 0.5], detail: [0.5, 5], speed: [0, 20], evolutionSpeed: [0, 20], seed: [0, 100], edges,
  },
  FlutedGlass: {
    shape: ["bars", "rounded", "waves"], angle: [0, 360], frequency: [1, 20], softness: [0, 1],
    waveAmplitude: [0, 0.5], waveFrequency: [0.1, 10], speed: [-1, 1], refraction: [0, 4],
    aberration: [0, 1], lightAngle: [-90, 90], highlight: [0, 2], highlightSoftness: [0, 1],
    highlightColor: "color", edges,
  },
  Form3D: {
    center: "point", zoom: [10, 200], glossiness: [0, 200], lighting: [0, 200],
    uvMode: ["stretch", "mirror", "wrap"], speed: [-10, 10],
  },
  GlassTiles: { intensity: [0, 10], tileCount: [5, 50], rotation: [0, 360], roundness: [0, 1] },
  Glitch: {
    intensity: [0, 1], speed: [0.1, 5], rgbShift: [0, 20], blockDensity: [2, 50],
    colorBarIntensity: [0, 1], mirrorAmount: [0, 1], scanlineIntensity: [0, 1],
  },
  GradientMap: {
    palette: ["rainbow", "sunset", "ocean", "fire", "pastel", "neon", "custom"], colorLow: "color",
    colorMid: "color", colorHigh: "color", speed: [-2, 2], contrast: [0, 3], blackPoint: [0, 1],
    whitePoint: [0, 1], strength: [0, 1], colorSpace: spaces,
  },
  Grayscale: {},
  Halftone: {
    style: ["classic", "cmyk"], frequency: [10, 300], angle: [0, 360], cyanAngle: [0, 360],
    magentaAngle: [0, 360], yellowAngle: [0, 360], blackAngle: [0, 360], misprint: [0, 0.01],
    misprintAngle: [0, 360], paperColor: "color", cyanColor: "color", magentaColor: "color",
    yellowColor: "color", blackColor: "color",
  },
  HueShift: { shift: [-180, 180] },
  Invert: {},
  IrisWipe: { progress: [0, 1], center: "point", feather: [0, 1], invert: "switch" },
  Kaleidoscope: { center: "point", segments: [2, 24], angle: [0, 360], edges },
  LensDistortion: {
    center: "point", spread: [0, 1], angle: [0, 360], perspective: [0, 1], bias: [-1, 1], count: [2, 50],
    dispersion: [0, 1], dispersionShift: [-1, 1], dispersionColor: [0, 1], focusCenter: [0, 1],
    focusEdges: [0, 1], lensBulge: [-1, 1], lensCircle: [0, 1], swirl: [-1, 1], noise: [0, 1],
    noiseFrequency: [0, 1], noiseOffset: [0, 1], grainMixer: [0, 1], grainOverlay: [0, 1],
  },
  LinearBlur: {
    intensity: [0, 100], angle: [0, 360], dispersion: [-1, 1], falloff: [0, 1], focus: [0, 1],
    bias: [-1, 1], highlights: [0, 1], jitter: [0, 1],
  },
  LinearWipe: { progress: [0, 1], angle: [0, 360], feather: [0, 1], invert: "switch" },
  Mirror: { center: "point", angle: [0, 360], edges },
  NoiseDissolve: { progress: [0, 1], scale: [0.5, 20], softness: [0, 1], seed: [0, 100], invert: "switch" },
  ObjectTracker: {
    detectionMode: ["alpha", "bright", "dark", "red", "green", "blue"], threshold: [0, 1],
    layout: ["grid", "quadtree", "mosaic"], cellSize: [24, 800], maxDepth: [1, 5],
    boxStyle: ["full", "corners"], lineWidth: [0.5, 12], cornerRadius: [0, 40], strokeColor: "color",
    fillColor: "color", labelColor: "color", labelBackgroundColor: "color", labelMode: ["none"],
    labelPosition: ["bottom-left", "bottom-right", "top-left", "top-right"], labelRadius: [0, 30],
    labelInset: "switch", fontSize: [0.01, 0.5], letterSpacing: [-0.1, 0.5],
  },
  Paper: { roughness: [0, 1], grainScale: [0.1, 3], displacement: [0, 1], seed: [0, 100] },
  Perspective: {
    center: "point", pan: [-90, 90], tilt: [-90, 90], fov: [30, 120], zoom: [0.5, 3], offset: "point",
    edges,
  },
  Pixelate: { scale: [1, 200], gap: [0, 0.95], roundness: [0, 1] },
  PolarCoordinates: { center: "point", wrap: [0, 2], radius: [0, 2], intensity: [0, 1], edges },
  Posterize: { intensity: [2, 20] },
  RadialWipe: {
    progress: [0, 1], startAngle: [0, 360], direction: ["cw", "ccw", "both"], center: "point",
    feather: [0, 1], invert: "switch",
  },
  RandomBars: { progress: [0, 1], angle: [0, 360], barCount: [2, 100], softness: [0, 1], invert: "switch" },
  RectangularCoordinates: { center: "point", scale: [0.1, 3], intensity: [0, 1], edges },
  Repeater: {
    mode: ["grid", "radial", "linear"], cropLeft: [0, 0.49], cropRight: [0, 0.49], cropTop: [0, 0.49],
    cropBottom: [0, 0.49], columns: [1, 12], rows: [1, 12], gapX: [0, 0.5], gapY: [0, 0.5],
    stagger: [0, 1], flip: ["none", "alternate-flip-x", "alternate-flip-y", "both"], count: [1, 64],
    radius: [0, 1], startAngle: [0, 360], sweep: [0, 360], faceCenter: "switch", direction: [0, 360],
    spacing: [0, 1], instanceScale: [0.5, 2], instanceRotation: [-180, 180], instanceOpacity: [0, 1],
    hueShift: [0, 360], phase: [0, 1], zOrder: ["forward", "backward"], jitterPosition: [0, 1],
    jitterRotation: [0, 1], jitterScale: [0, 1], jitterOpacity: [0, 1], seed: [0, 100],
  },
  RippleWipe: { progress: [0, 1], center: "point", rings: [2, 40], feather: [0, 1], invert: "switch" },
  Saturation: { intensity: [0, 3] },
  Sharpness: { sharpness: [0, 5] },
  SliceWipe: { progress: [0, 1], angle: [0, 360], sliceCount: [2, 60] },
  Solarize: { threshold: [0, 1], strength: [0, 1] },
  Sparkle: {
    size: [10, 200], intensity: [0, 20], threshold: [0, 1], expand: [0, 100], rayLength: [0, 20],
    colorize: [0, 1], speed: [0, 5], seed: [0, 100],
  },
  Spherize: {
    radius: [0.1, 3], depth: [0, 3], center: "point", lightPosition: "point", lightIntensity: [0, 1],
    lightSoftness: [0, 1], lightColor: "color",
  },
  Stone: { intensity: [0, 1], scale: [0.1, 8], contrast: [-1, 2], distortion: [0, 1], seed: [0, 100] },
  Stretch: { center: "point", strength: [0, 1], angle: [0, 360], falloff: [0, 1], edges },
  Tint: { color: "color", amount: [0, 1], preserveLuminosity: "switch" },
  Tritone: { colorA: "color", colorB: "color", colorC: "color", blendMid: [0, 1], colorSpace: spaces },
  Twirl: { center: "point", intensity: [-5, 5], edges },
  VenetianBlinds: {
    progress: [0, 1], angle: [0, 360], stripCount: [2, 60], feather: [0, 1], invert: "switch",
  },
  VHS: { wobble: [0, 5], scanlineNoise: [0, 1], smear: [-2, 2], speed: [0.1, 3] },
  Vibrance: { intensity: [-2, 2] },
  Vignette: { color: "color", center: "point", radius: [0, 1.5], falloff: [0.01, 1.5], intensity: [0, 1] },
  Watercolor: { radius: [1, 8], bleed: [0, 3], strength: [0, 1], paper: [0, 1], paperColor: "color" },
  WaveDistortion: {
    strength: [0, 1], frequency: [0.1, 10], speed: [0, 5], angle: [0, 360],
    waveType: ["sine", "triangle", "square", "sawtooth", "bounce"], edges,
  },
  Wool: { intensity: [0, 1], scale: [0.1, 8], contrast: [-1, 2], distortion: [0, 1], seed: [0, 100] },
  ZoomBlur: {
    intensity: [0, 100], center: "point", dispersion: [-1, 1], falloff: [0, 1], focus: [0, 1],
    bias: [-1, 1], highlights: [0, 1], spiral: [-1, 1], jitter: [0, 1],
  },
};

const isNumber = (value, least, most) => typeof value === "number" && value >= least && value <= most;
const isColor = value => typeof value === "string" &&
  /^(#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})|transparent)$/i.test(value);
const hasOnly = (value, keys) => typeof value === "object" && value !== null &&
  Object.keys(value).sort().join() === keys;

function drawableSetting(rule, value) {
  if (rule === "switch") return typeof value === "boolean";
  if (rule === "color") return isColor(value);
  // Handles can be dragged a little outside the layer.
  if (rule === "point") return hasOnly(value, "x,y") && isNumber(value.x, -10, 10) && isNumber(value.y, -10, 10);
  // The library draws at most eight gradient stops.
  if (rule === "stops") return Array.isArray(value) && value.length >= 2 && value.length <= 8 &&
    value.every(stop => hasOnly(stop, "color,position") && isColor(stop.color) && isNumber(stop.position, 0, 1));
  return typeof rule[0] === "number" ? isNumber(value, ...rule) : rule.includes(value);
}

// Imported settings can hold URLs or anything else, so accept only known ones.
// Any other key, such as an ID, a mask or children, is refused too.
export function drawableComponents(known, components) {
  return components.length > 0 && components.length <= 8 && components.every(({ type, props = {}, ...rest }) =>
    Object.hasOwn(known, type) && !Object.keys(rest).length &&
    Object.entries(props).every(([key, value]) =>
      Object.hasOwn(known[type], key) && drawableSetting(known[type][key], value)));
}

export function validPreset(preset) {
  return hasOnly(preset, "components") && Array.isArray(preset.components) &&
    preset.components.length <= 8 && Array.from(preset.components).every(component =>
      (hasOnly(component, "type") || (hasOnly(component, "props,type") &&
        component.props && typeof component.props === "object" && !Array.isArray(component.props))) &&
      typeof component.type === "string");
}

export function drawableEffects(preset) {
  return validPreset(preset) && drawableComponents(layerEffects, preset.components);
}
