import { drawableComponents, edges, layerEffects, spaces } from "./layer-effects.mjs";

// Shader fills the port draws, and the settings it passes on. Each gave the same
// pixels in repeated runs, at both ends of every setting, without loading
// anything. Left out are images, videos, the webcam, page content and text, the
// ones that draw nothing until the pointer moves, and Boids, which varied.
const origins = [
  "top-left", "top-center", "top-right", "center-left", "center", "center-right",
  "bottom-left", "bottom-center", "bottom-right",
];

export const shaderFills = {
  Arc: {
    origin: origins, color: "color", center: "point", radius: [0, 1], aperture: [0, 360],
    rotation: [0, 360], softness: [0, 0.1], strokeThickness: [0, 0.2], strokeColor: "color",
    strokePosition: ["outside", "center", "inside"], colorSpace: spaces,
  },
  Aurora: {
    colorA: "color", colorB: "color", colorC: "color", colorSpace: spaces, balance: [0, 100],
    intensity: [0, 100], curtainCount: [1, 4], speed: [-10, 10], waviness: [0, 200], rayDensity: [0, 100],
    height: [10, 200], center: "point", seed: [0, 100],
  },
  Beam: {
    startPosition: "point", endPosition: "point", startThickness: [0, 2], endThickness: [0, 2],
    startSoftness: [0, 50], endSoftness: [0, 20], insideColor: "color", outsideColor: "color",
    colorSpace: spaces,
  },
  Blob: {
    origin: origins, colorA: "color", colorB: "color", stops: "stops", size: [0, 2], deformation: [0, 1],
    softness: [0, 1], highlightIntensity: [0, 1], highlightX: [-1, 1], highlightY: [-1, 1],
    highlightZ: [-1, 1], highlightColor: "color", speed: [0, 2], seed: [0, 100], center: "point",
    colorSpace: spaces,
  },
  BlockNoise: {
    colorA: "color", colorB: "color", stops: "stops", colorSpace: spaces, scale: [-2, 5],
    contrast: [-1, 5], balance: [-1, 1], seed: [0, 100], speed: [0, 5],
  },
  BlueNoise: {
    colorA: "color", colorB: "color", stops: "stops", colorSpace: spaces, grain: [1, 32],
    contrast: [-1, 5], balance: [-1, 1], seed: [0, 100],
  },
  BrickPattern: {
    colorBrick: "color", colorMortar: "color", cellsX: [1, 30], cellsY: [1, 30], mortar: [0, 1],
    softness: [0, 1], variation: [0, 1], rotation: [0, 360], speed: [-2, 2], offset: [0, 1],
    speedVariance: [0, 1], seed: [0, 100], colorSpace: spaces,
  },
  BrushedMetal: {
    origin: origins, center: "point", scale: [0.1, 3], rotation: [0, 360], lightColor: "color",
    darkColor: "color", brushAngle: [0, 360], anisotropy: [0, 1], grain: [0, 1], grainScale: [0.25, 4],
    roughness: [0, 1], environment: [0, 2], envRotation: [0, 360], lightAngle: [0, 360], speed: [0, 4],
    bevelWidth: [0.005, 0.2], bevelShape: [0, 1], edgeSoftness: [0, 1],
  },
  CarbonFiber: {
    origin: origins, center: "point", scale: [0.1, 3], rotation: [0, 360], lightColor: "color",
    darkColor: "color", weaveStyle: ["twill", "plain"], weaveScale: [2, 50], weaveAngle: [0, 360],
    relief: [0, 1], fiberSheen: [0, 1.5], roughness: [0, 1], clearcoat: [0, 2], environment: [0, 2],
    envRotation: [0, 360], lightAngle: [0, 360], bevelWidth: [0.005, 0.2], bevelShape: [0, 1],
    edgeSoftness: [0, 1],
  },
  Checkerboard: { colorA: "color", colorB: "color", cells: [1, 50], softness: [0, 1], colorSpace: spaces },
  Chevron: {
    colorA: "color", colorB: "color", count: [1, 30], angle: [-180, 180], balance: [0, 1],
    softness: [0, 1], speed: [-2, 2], offset: [0, 1], colorSpace: spaces,
  },
  Chrome: {
    origin: origins, center: "point", scale: [0.1, 3], rotation: [0, 360], tint: "color",
    warmColor: "color", coolColor: "color", bevelWidth: [0.005, 0.2], bevelShape: [0, 1],
    curvature: [0, 1], waviness: [0, 1], environment: [0, 2], envRotation: [0, 360], softness: [0, 1],
    spectral: [0, 2], dispersion: [0, 1], shadows: [0, 1], speed: [0, 4], edgeSoftness: [0, 1],
  },
  Circle: {
    origin: origins, color: "color", radius: [0, 2], softness: [0, 1], center: "point",
    strokeThickness: [0, 0.5], strokeColor: "color", strokePosition: ["outside", "center", "inside"],
    colorSpace: spaces,
  },
  ColorWheel: {
    mode: ["rainbow", "custom"], colorA: "color", colorB: "color", colorC: "color", scale: [0.1, 10],
    angle: [-180, 180], speed: [-1, 1], colorSpace: spaces,
  },
  ConicGradient: {
    colorA: "color", colorB: "color", stops: "stops", center: "point", rotation: [0, 360],
    repeat: [1, 24], colorSpace: spaces,
  },
  Crescent: {
    origin: origins, color: "color", center: "point", radius: [0.05, 1], innerRatio: [0.3, 1.2],
    offset: [0.01, 0.5], rotation: [0, 360], softness: [0, 0.1], strokeThickness: [0, 0.2],
    strokeColor: "color", strokePosition: ["outside", "center", "inside"], colorSpace: spaces,
  },
  Cross: {
    origin: origins, color: "color", center: "point", radius: [0, 1], thickness: [0.01, 0.5],
    rounding: [0, 0.2], rotation: [0, 360], softness: [0, 0.1], strokeThickness: [0, 0.2],
    strokeColor: "color", strokePosition: ["outside", "center", "inside"], colorSpace: spaces,
  },
  CurlNoise: {
    colorA: "color", colorB: "color", stops: "stops", colorSpace: spaces, scale: [-2, 5],
    contrast: [-1, 5], balance: [-1, 1], seed: [0, 100], speed: [0, 5],
  },
  DiamondGradient: {
    colorA: "color", colorB: "color", stops: "stops", center: "point", size: [0.01, 2],
    rotation: [0, 360], repeat: [1, 16], roundness: [0, 1], colorSpace: spaces,
  },
  DotGrid: {
    color: "color", density: [1, 200], dotSize: [0, 1], offset: [0, 1], speed: [-3, 3],
    speedVariance: [0, 1], twinkle: [0, 1],
  },
  Ellipse: {
    origin: origins, color: "color", center: "point", radiusX: [0.01, 1], radiusY: [0.01, 1],
    rotation: [0, 360], softness: [0, 0.1], strokeThickness: [0, 0.2], strokeColor: "color",
    strokePosition: ["outside", "center", "inside"], colorSpace: spaces,
  },
  ErosionNoise: {
    colorA: "color", colorB: "color", stops: "stops", colorSpace: spaces, scale: [-2, 5],
    contrast: [-1, 5], balance: [-1, 1], seed: [0, 100],
  },
  FallingLines: {
    colorA: "color", colorB: "color", colorSpace: spaces, angle: [0, 360], speed: [0, 3],
    speedVariance: [0, 1], density: [1, 60], trailLength: [0.01, 1], balance: [0, 1],
    strokeWidth: [0.02, 1], rounding: [0, 1],
  },
  FloatingParticles: {
    particleColor: "color", shape: ["dot", "square", "glow"], count: [100, 8192], particleSize: [0.3, 4],
    softness: [0, 1], speed: [0, 1], angle: [0, 360], speedVariance: [0, 1], angleVariance: [0, 180],
    randomness: [0, 1], twinkle: [0, 1], cursorStrength: [0, 1],
  },
  Flower: {
    origin: origins, color: "color", center: "point", radius: [0, 1], sides: [3, 12],
    innerRatio: [0.1, 0.95], rotation: [0, 360], softness: [0, 0.1], strokeThickness: [0, 0.2],
    strokeColor: "color", strokePosition: ["outside", "center", "inside"], colorSpace: spaces,
  },
  FlowingGradient: {
    colorA: "color", colorB: "color", colorC: "color", colorD: "color", colorSpace: spaces,
    speed: [0, 10], distortion: [0, 2], seed: [0, 100],
  },
  FractalNoise: {
    colorA: "color", colorB: "color", stops: "stops", octaves: [1, 8], detail: [1, 4], contrast: [0.1, 1],
    speed: [0, 1], angle: [-180, 180], seed: [0, 100], colorSpace: spaces,
  },
  Frost: {
    origin: origins, center: "point", scale: [0.1, 3], rotation: [0, 360], iceColor: "color",
    ambient: [0, 1], edgeSoftness: [0, 1], density: [0, 10], absorption: [0, 2], scatter: [0, 1],
    frostAmount: [0, 1], frostDepth: [0, 1], frostScale: [0.3, 4], frostRoughness: [1, 5],
    sparkle: [0, 1], gloss: [0, 1], fresnel: [0, 1], lightAngle: [0, 360], speed: [0, 2],
  },
  GaborNoise: {
    colorA: "color", colorB: "color", stops: "stops", colorSpace: spaces, scale: [-2, 5],
    frequency: [1, 24], contrast: [-1, 5], balance: [-1, 1], seed: [0, 100], speed: [0, 5],
  },
  Godrays: {
    center: "point", density: [0, 1], intensity: [0, 1], spotty: [0, 1], speed: [0, 2], rayColor: "color",
    backgroundColor: "color",
  },
  Goo: {
    origin: origins, center: "point", scale: [0.1, 3], rotation: [0, 360], gooColor: "color",
    translucency: [0, 1], absorb: [0, 6], containment: [0, 1], edgeSoftness: [0, 0.3],
    blobScale: [0.1, 1], spread: [0, 2], merge: [0, 1], bulge: [0, 1.5], threshold: [0.2, 0.9],
    lightAngle: [0, 360], wetness: [0, 5], fresnel: [0, 1], specColor: "color", ambient: [0, 1],
    speed: [0, 2], wobble: [0, 1], breathe: [0, 1], seed: [0, 100],
  },
  Grid: {
    color: "color", cellColor: "color", cells: [1, 50], thickness: [0, 20], rotation: [0, 360],
    softness: [0, 1], variation: [0, 1], colorSpace: spaces,
  },
  Heart: {
    origin: origins, color: "color", center: "point", radius: [0, 1], rotation: [0, 360],
    softness: [0, 0.1], strokeThickness: [0, 0.2], strokeColor: "color",
    strokePosition: ["outside", "center", "inside"], colorSpace: spaces,
  },
  Heatmap: {
    origin: origins, center: "point", scale: [0.1, 3], rotation: [0, 360], colorA: "color",
    colorB: "color", stops: "stops", colorSpace: spaces, innerGlow: [0, 1], outerGlow: [0, 1],
    contour: [0, 1], angle: [0, 360], speed: [0, 4],
  },
  HexGrid: {
    colorA: "color", colorB: "color", cells: [1, 40], thickness: [0, 10], rotation: [0, 360],
    softness: [0, 1], variation: [0, 1], colorSpace: spaces,
  },
  Hologram: {
    origin: origins, center: "point", scale: [0.1, 3], rotation: [0, 360], color: "color",
    brightness: [0.2, 3], edgeSoftness: [0, 1], fill: [0, 1], edgeGlow: [0, 2.5], depthLines: [0, 1],
    depthScale: [4, 70], scanlines: [0, 1], scanlineScale: [20, 400], scanlineSpeed: [0, 5],
    sweep: [0, 1], flicker: [0, 1], distortion: [0, 1], grain: [0, 1], speed: [0, 3],
  },
  Holographic: {
    origin: origins, center: "point", scale: [0.1, 3], rotation: [0, 360], hueShift: [0, 360],
    foilScale: [0.3, 6], saturation: [0, 1], roughness: [0, 1], speed: [0, 2], crinkle: [0, 1],
    crinkleScale: [0.3, 6], sparkle: [0, 1], edgeSoftness: [0, 1],
  },
  Irradiance: {
    origin: origins, center: "point", scale: [0.1, 3], rotation: [0, 360], lightHeight: [0.05, 3],
    lightRange: [0.1, 4], reach: [0.5, 8], core: [0, 2], wrap: [0, 1], shadows: "switch",
    shadowSoftness: [0, 1], bodyColor: "color", bodyLight: [0, 2], bevelWidth: [0.005, 0.2],
    edgeSoftness: [0, 1],
  },
  IsometricCubes: {
    colorA: "color", colorB: "color", lineColor: "color", cells: [1, 30], thickness: [0, 10],
    rotation: [0, 360], softness: [0, 1], colorVariation: [0, 1], colorSpace: spaces,
  },
  LensFlare: {
    lightPosition: "point", intensity: [0, 2], ghostIntensity: [0, 1], ghostSpread: [0.1, 2],
    ghostChroma: [0, 1], haloIntensity: [0, 1], haloRadius: [0.1, 1], haloChroma: [0, 1],
    haloSoftness: [0.01, 3], starburstIntensity: [0, 1], starburstPoints: [4, 16],
    streakIntensity: [0, 1], streakLength: [0.1, 1], glareIntensity: [0, 1], glareSize: [0.1, 1],
    edgeFade: [0, 1], speed: [0, 3],
  },
  LightEdge: {
    origin: origins, center: "point", scale: [0.1, 3], rotation: [0, 360], colorA: "color",
    colorB: "color", stops: "stops", colorSpace: spaces, thickness: [0.01, 1], softness: [0, 1],
    intensity: [0, 1], bloom: [0, 1], spots: [1, 5], spotSize: [0, 1], pulse: [0, 1], smoke: [0, 1],
    smokeSize: [0, 1], speed: [0, 4], seed: [0, 100],
  },
  Line: {
    color: "color", pointA: "point", pointB: "point", thickness: [0, 0.25],
    style: ["solid", "dashed", "dotted"], dashLength: [0, 0.5], gapLength: [0, 0.5],
    capStart: ["square", "rounded"], capEnd: ["square", "rounded"],
  },
  LinearGradient: {
    colorA: "color", colorB: "color", stops: "stops", start: "point", end: "point", angle: [0, 360],
    edges, colorSpace: spaces,
  },
  LiquidMetal: {
    origin: origins, center: "point", scale: [0.1, 3], rotation: [0, 360], lightColor: "color",
    darkColor: "color", turbulence: [0, 1.5], ripple: [0.5, 8], warp: [0, 1.5], speed: [0, 4],
    environment: [0, 2], envRotation: [0, 360], sharpness: [0, 1], dispersion: [0, 1],
    lightAngle: [0, 360], bevelWidth: [0.005, 0.2], bevelShape: [0, 1], edgeSoftness: [0, 1],
  },
  MagneticFilings: {
    colorA: "color", colorB: "color", colorSpace: spaces,
    shape: ["arrow", "streak", "dot", "square", "glow"], count: [500, 12000], size: [0.5, 3],
    restOrientation: ["random", "horizontal", "vertical"], fieldType: ["dipole", "radial"],
    strength: [0, 3], reach: [0.1, 1], response: [0, 1],
  },
  Marble: {
    colorA: "color", colorB: "color", colorC: "color", scale: [0.1, 10], turbulence: [0, 50],
    speed: [0, 0.25], seed: [0, 100], colorSpace: spaces,
  },
  MeshGradient: {
    colorA: "color", colorB: "color", stops: "stops", colorSpace: spaces, count: [2, 8],
    smoothness: [0, 5], variation: [0, 1], swirl: [-1, 1], drift: [0, 1], wrapping: [0, 1],
    speed: [0, 10], seed: [0, 100],
  },
  MultiPointGradient: {
    colorA: "color", positionA: "point", colorB: "color", positionB: "point", colorC: "color",
    positionC: "point", colorD: "color", positionD: "point", colorE: "color", positionE: "point",
    colorSpace: spaces, smoothness: [0, 5],
  },
  Nebula: {
    origin: origins, center: "point", scale: [0.1, 3], rotation: [0, 360], coreColor: "color",
    gasColor: "color", veilColor: "color", colorSpace: spaces, density: [0, 1], cavity: [0, 1],
    dust: [0, 1], gasScale: [0.1, 1], billow: [0, 1], glow: [0, 2], seed: [0, 100], stars: [0, 1],
    starScale: [0.25, 3], twinkle: [0, 1], refraction: [0, 1], environment: [0, 2], highlight: [0, 2],
    highlightSoftness: [0, 1], lightAngle: [0, 360], edgeSoftness: [0, 1], speed: [0, 4],
  },
  Neon: {
    origin: origins, center: "point", scale: [0.1, 3], rotation: [0, 360], color: "color",
    secondaryColor: "color", secondaryBlend: [0, 1], glowColor: "color", tubeThickness: [0, 1],
    intensity: [0.5, 4], hotCoreIntensity: [0, 1], glowIntensity: [0, 2], glowRadius: [0.01, 1],
    lightAngle: [0, 360], specularIntensity: [0, 2], specularSize: [0, 1], cornerSmoothing: [0, 1],
    flickerSpeed: [0, 5], flickerAmount: [0, 1], flowSpeed: [0, 5], flowAmount: [0, 1],
  },
  Obsidian: {
    origin: origins, center: "point", scale: [0.1, 3], rotation: [0, 360], bodyColor: "color",
    colorA: "color", colorB: "color", stops: "stops", colorSpace: spaces, iridescence: [0, 1.5],
    rimWidth: [0, 1], rimSoftness: [0.02, 0.6], flowAngle: [0, 360], flowScale: [0.2, 4], speed: [0, 4],
    gloss: [0, 2], envRotation: [0, 360], bevelWidth: [0.005, 0.3], bevelShape: [0, 1],
    edgeSoftness: [0, 1],
  },
  Parallelogram: {
    origin: origins, color: "color", center: "point", width: [0.02, 1], height: [0.02, 1],
    skew: [-0.4, 0.4], rotation: [0, 360], softness: [0, 0.1], strokeThickness: [0, 0.2],
    strokeColor: "color", strokePosition: ["outside", "center", "inside"], colorSpace: spaces,
  },
  Particles: {
    origin: origins, center: "point", scale: [0.1, 3], rotation: [0, 360], colorA: "color",
    colorB: "color", count: [1000, 16000], size: [0.6, 6], particleShape: ["dot", "square", "glow"],
    spread: [0.1, 3], agitation: [0, 1], damping: [0, 1], gravity: [-2, 2], mouseInfluence: [-5, 5],
    mouseRadius: [0.05, 0.8], exposure: [0.2, 3], softness: [0, 1], depth: [0.02, 0.6],
    colorSpace: spaces,
  },
  PerlinNoise: {
    colorA: "color", colorB: "color", stops: "stops", colorSpace: spaces, scale: [-2, 5],
    contrast: [-1, 5], balance: [-1, 1], seed: [0, 100], speed: [0, 5],
  },
  Plasma: {
    density: [0, 4], speed: [0, 5], intensity: [0.1, 3], warp: [0, 1], contrast: [0, 3],
    balance: [0, 100], colorA: "color", colorB: "color", stops: "stops", colorSpace: spaces,
  },
  Plastic: {
    origin: origins, center: "point", scale: [0.1, 3], rotation: [0, 360], colorA: "color",
    colorB: "color", stops: "stops", gradientAngle: [0, 360], colorSpace: spaces, thickness: [0.05, 1],
    roughness: [0, 1], reflectivity: [0, 2], crumple: [0, 1], crumpleScale: [0.5, 10],
    crumpleCoverage: [0, 1], seed: [0, 100], edgeSoftness: [0, 1], lightAngle: [0, 360], speed: [0, 4],
    shading: [0, 1], rim: [0, 1], rimColor: "color",
  },
  Polygon: {
    origin: origins, color: "color", center: "point", radius: [0, 1], sides: [3, 12], rounding: [0, 1],
    rotation: [0, 360], softness: [0, 0.1], strokeThickness: [0, 0.2], strokeColor: "color",
    strokePosition: ["outside", "center", "inside"], colorSpace: spaces,
  },
  Prism: {
    position: "point", beamWidth: [0.002, 0.3], intensity: [0, 4], beamColor: "color",
    startFalloff: [0, 1], endFalloff: [0.02, 2], splitPosition: "point", spread: [0, 3],
    softness: [0.001, 1], saturation: [0, 1], speed: [-1, 1],
  },
  RadialGradient: {
    colorA: "color", colorB: "color", stops: "stops", center: "point", radius: [0, 2], repeat: [1, 20],
    aspect: [0.1, 4], skewAngle: [0, 360], colorSpace: spaces,
  },
  ReactionDiffusion: {
   
    preset: ["coral", "mitosis", "spots", "maze", "worms", "fingerprints", "holes", "solitons", "bubbles", "waves", "flowers", "custom"],
    feed: [0.01, 0.1], kill: [0.03, 0.07], diffusionRatio: [0.2, 0.9], featureSize: [1, 6],
    speed: [1, 16], brushSize: [0.01, 0.3], brushStrength: [0, 1], colorA: "color", colorC: "color",
    colorB: "color", contrast: [0, 1], threshold: [0.05, 0.6], colorSpace: spaces, relief: [0, 1],
    lightAngle: [0, 360], childInfluence: [0, 1], childContrast: [0, 1], childThreshold: [0, 1],
    childInvert: "switch",
  },
  Ring: {
    origin: origins, color: "color", center: "point", radius: [0, 1], thickness: [0.005, 0.3],
    softness: [0, 0.1], strokeThickness: [0, 0.1], strokeColor: "color",
    strokePosition: ["outside", "center", "inside"], colorSpace: spaces,
  },
  Ripples: {
    center: "point", colorA: "color", colorB: "color", speed: [-5, 5], frequency: [1, 80],
    softness: [0, 3], thickness: [0, 1], phase: [0, 6.28],
  },
  RoundedRect: {
    origin: origins, color: "color", center: "point", width: [0.01, 1], height: [0.01, 1],
    rounding: [0, 0.5], rotation: [0, 360], softness: [0, 0.1], strokeThickness: [0, 0.2],
    strokeColor: "color", strokePosition: ["outside", "center", "inside"], colorSpace: spaces,
  },
  Satin: {
    color: "color", highlightColor: "color", foldCount: [1, 12], foldDirection: [0, 360],
    foldDepth: [0, 1], foldWidth: [0.04, 0.4], pinning: [0, 1], seed: [0, 100], speed: [0, 4],
    breeze: [0, 1], gloss: [0, 1], anisotropy: [0, 1], bloom: [0, 1], sheen: [0, 1], weave: [0, 1],
    fiberAngle: [0, 360], lightAngle: [0, 360], fill: [0, 1],
  },
  Scratches: {
    colorA: "color", colorB: "color", scale: [-2, 5], thickness: [0.2, 5], seed: [0, 100], speed: [0, 5],
  },
  SimplexNoise: {
    colorA: "color", colorB: "color", stops: "stops", colorSpace: spaces, scale: [-2, 5],
    balance: [-1, 1], contrast: [-2, 5], seed: [0, 100], speed: [0, 5],
  },
  SineWave: {
    color: "color", amplitude: [0, 1], frequency: [0.1, 20], speed: [-5, 5], angle: [0, 360],
    position: "point", thickness: [0, 2], softness: [0, 1],
  },
  SolidColor: { color: "color" },
  Spiral: {
    colorA: "color", colorB: "color", strokeWidth: [0, 2], strokeFalloff: [0, 1], softness: [0, 1],
    speed: [-3, 3], center: "point", scale: [0.1, 5], colorSpace: spaces,
  },
  Star: {
    origin: origins, color: "color", center: "point", radius: [0, 1], sides: [3, 12],
    innerRatio: [0.1, 0.9], rotation: [0, 360], softness: [0, 0.1], strokeThickness: [0, 0.2],
    strokeColor: "color", strokePosition: ["outside", "center", "inside"], colorSpace: spaces,
  },
  Strands: {
    speed: [0, 2], amplitude: [0, 5], frequency: [0, 5], lineCount: [1, 16], lineWidth: [0, 1],
    softness: [0, 1], spread: [0, 1], pinEdges: "switch", stops: "stops", colorSpace: spaces,
    colorScale: [1, 6], colorVariance: [0, 1], colorSpeed: [0, 2], start: "point", end: "point",
  },
  Stripes: {
    colorA: "color", colorB: "color", angle: [-180, 180], density: [1, 30], balance: [0, 1],
    softness: [0, 1], speed: [-1, 1], offset: [0, 1], colorSpace: spaces,
  },
  StudioBackground: {
    color: "color", keyColor: "color", keyIntensity: [0, 100], keySoftness: [0, 100], fillColor: "color",
    fillIntensity: [0, 100], fillSoftness: [0, 100], fillAngle: [0, 100], backColor: "color",
    backIntensity: [0, 100], backSoftness: [0, 100], brightness: [0, 100], vignette: [0, 100],
    center: "point", lightTarget: [0, 100], wallCurvature: [0, 100], ambientIntensity: [0, 100],
    ambientSpeed: [-5, 5], seed: [0, 100],
  },
  SunBurst: {
    color: "color", background: "color", center: "point", rayCount: [3, 64], softness: [0, 1],
    radius: [0, 1.2], feather: [0, 5], speed: [-2, 2],
  },
  Swirl: {
    colorA: "color", colorB: "color", stops: "stops", speed: [0, 5], detail: [0, 5], blend: [0, 100],
    colorSpace: spaces,
  },
  Teardrop: {
    origin: origins, color: "color", center: "point", radius: [0.02, 0.6], height: [0.1, 0.7],
    rotation: [0, 360], softness: [0, 0.1], strokeThickness: [0, 0.2], strokeColor: "color",
    strokePosition: ["outside", "center", "inside"], colorSpace: spaces,
  },
  ThinFilm: {
    origin: origins, center: "point", scale: [0.1, 3], rotation: [0, 360], intensity: [0, 4],
    rimWidth: [0, 3], edgeSoftness: [0, 1], thickness: [0, 1], dispersion: [0, 1], saturation: [0, 1],
    hueShift: [0, 1], lightAngle: [0, 360], mode: ["rainbow", "custom"], colorA: "color", colorB: "color",
    colorC: "color", colorSpace: spaces, speed: [-1, 1],
  },
  Trapezoid: {
    origin: origins, color: "color", center: "point", bottomWidth: [0.01, 1], topWidth: [0.01, 1],
    height: [0.01, 1], rotation: [0, 360], softness: [0, 0.1], strokeThickness: [0, 0.2],
    strokeColor: "color", strokePosition: ["outside", "center", "inside"], colorSpace: spaces,
  },
  TriangularGrid: {
    colorA: "color", colorB: "color", cells: [1, 40], thickness: [0, 10], rotation: [0, 360],
    softness: [0, 1], variation: [0, 1], speed: [-3, 3], speedVariance: [0, 1], colorSpace: spaces,
  },
  Truchet: {
    colorA: "color", colorB: "color", cells: [2, 40], thickness: [0, 20], rotation: [0, 360],
    softness: [0, 1], seed: [0, 100], colorSpace: spaces,
  },
  Vesica: {
    origin: origins, color: "color", center: "point", radius: [0.05, 1], spread: [0.05, 0.95],
    rotation: [0, 360], softness: [0, 0.1], strokeThickness: [0, 0.2], strokeColor: "color",
    strokePosition: ["outside", "center", "inside"], colorSpace: spaces,
  },
  Voronoi: {
    colorA: "color", colorB: "color", stops: "stops", colorBorder: "color", scale: [1, 20], speed: [0, 5],
    seed: [0, 100], edgeIntensity: [0, 1], edgeSoftness: [0, 0.4], colorSpace: spaces,
  },
  Voxels: {
    origin: origins, center: "point", scale: [0.1, 3], rotation: [0, 360], voxelSize: [0.006, 0.15],
    voxelShape: ["cube", "rounded", "sphere"], voxelScale: [0.3, 1], fill: [-0.5, 0.5], bevel: [0, 1],
    depth: [0.01, 0.6], gridSpace: ["shape", "view"], colorA: "color", colorB: "color",
    colorMode: ["solid", "height", "depth", "random", "faces"], colorVariation: [0, 1],
    colorSpace: spaces, lightAngle: [0, 360], lightElevation: [5, 85], lightColor: "color",
    lightIntensity: [0, 3], ambientColor: "color", ambient: [0, 2], shadows: [0, 1],
    shadowSoftness: [0, 1], ao: [0, 2], glossiness: [0, 1], specular: [0, 2], seams: [0, 1],
  },
  Water: {
    origin: origins, center: "point", scale: [0.1, 3], rotation: [0, 360], waterColor: "color",
    clarity: [0, 1], depth: [0, 8], shallows: [0, 1], caustics: [0, 2], causticScale: [1, 20],
    choppiness: [0, 1.5], waveScale: [0.5, 8], swirl: [0, 1.5], speed: [0, 4], reflection: [0, 2],
    envRotation: [0, 360], sharpness: [0, 1], lightAngle: [0, 360], foam: [0, 1], edgeSoftness: [0, 1],
  },
  Waveform: {
    style: ["bars", "wave", "line", "dots"], colorA: "color", colorB: "color", stops: "stops",
    colorSpace: spaces, from: "point", to: "point", amplitude: [0, 2], frequency: [0.2, 3],
    height: [0.05, 1], align: ["mirrored", "top", "bottom"], count: [4, 128], barWidth: [0.1, 1],
    rounding: [0, 1], dotSize: [0.2, 1], lineWidth: [0.001, 0.05], softness: [0, 1], speed: [0, 3],
    seed: [0, 100],
  },
  WaveletNoise: {
    colorA: "color", colorB: "color", stops: "stops", colorSpace: spaces, scale: [-2, 5],
    detail: [1.05, 2], contrast: [-1, 5], balance: [-1, 1], seed: [0, 100], speed: [0, 5],
  },
  Weave: { colorA: "color", colorB: "color", cells: [2, 40], gap: [0, 0.45], rotation: [0, 360] },
  WorleyNoise: {
    colorA: "color", colorB: "color", colorSpace: spaces, scale: [1, 30],
    mode: ["f1", "f2", "f2MinusF1", "f1PlusF2", "f1TimesF2"],
    distance: ["euclidean", "manhattan", "chebyshev"], octaves: [1, 4], lacunarity: [1.5, 4],
    persistence: [0, 1], jitter: [0, 1], contrast: [0.25, 4], balance: [-1, 1], seed: [0, 100],
    speed: [0, 5],
  },
};

// A fill starts with one of these. Others, or layer effects, can go on top.
const stacked = { ...layerEffects, ...shaderFills };

export function drawableFill({ components }) {
  return drawableComponents(shaderFills, components.slice(0, 1)) && drawableComponents(stacked, components);
}
