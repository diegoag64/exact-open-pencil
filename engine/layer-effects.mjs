// Shader effects the port draws over a layer, with their default settings only.
// Each gave the same pixels in repeated runs without loading anything. Others in
// the library react to the pointer, need several frames or, like Ascii, fetch a
// font.
const layerEffects = new Set(`
  AngularBlur BarnDoors BarShift Bend BlockDissolve BrightnessContrast Bulge Chalkboard
  CheckerWipe ChromaticAberration ConcentricSpin ContourLines CornerPin DiamondWipe DiffuseBlur
  DisplacementMap DropShadow Duotone Engraving Exposure FilmGrain Flip FlowField FlutedGlass
  Form3D GlassTiles Glitch GradientMap Grayscale Halftone HueShift Invert IrisWipe Kaleidoscope
  LensDistortion LinearBlur LinearWipe Mirror NoiseDissolve ObjectTracker Paper Perspective
  Pixelate PolarCoordinates Posterize RadialWipe RandomBars RectangularCoordinates Repeater
  RippleWipe Saturation Sharpness SliceWipe Solarize Sparkle Spherize Stone Stretch Tint Tritone
  Twirl VenetianBlinds VHS Vibrance Vignette Watercolor WaveDistortion Wool ZoomBlur
`.trim().split(/\s+/));

// Imported settings can hold URLs, so accept nothing but the type.
export function drawableEffects({ components }) {
  return components.length > 0 && components.length <= 8 && components.every(({ type }, i) =>
    layerEffects.has(type) && JSON.stringify(components[i]) === JSON.stringify({ type }));
}
