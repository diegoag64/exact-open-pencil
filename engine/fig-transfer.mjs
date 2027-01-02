import { isEqual } from "es-toolkit/predicate";
import { filename } from "pathe/utils";
import { getNodeEditCapability } from "@open-pencil/core";
import { buildFigmaClipboardHTML } from "@open-pencil/core/clipboard";
import { requestedPasteTarget } from "../node_modules/@open-pencil/core/dist/editor/clipboard/paste/target.js";
import { clipboardPlacement, createClipboardPlacementActions } from "../node_modules/@open-pencil/core/dist/editor/clipboard/placement.js";
import { convertColors } from "../node_modules/@open-pencil/core/dist/editor/color-space/convert.js";
import { createSVGNodes, loadSVGStyles } from "@open-pencil/core/io/formats/svg";
// The icons barrel also loads symbol fonts, which this worker does not use.
import { createIconifyProvider } from "../node_modules/@open-pencil/core/dist/icons/provider.js";
import { placeIcon } from "../node_modules/@open-pencil/core/dist/icons/render.js";
import { effectiveFigmaRawNodeFields, materializeFigFragment } from "@open-pencil/fig";
import { parseFigmaClipboard } from "@open-pencil/fig/clipboard";
import { convertFontFeatures, FONT_FEATURE_DEFAULTS, forEachImageReference, modeledEffectType } from "@open-pencil/fig/node-change";
import { initCodec } from "@open-pencil/kiwi/fig/codec";
import { figFileKind, decompressFigKiwiDataAsync } from "@open-pencil/kiwi/fig/container";
import { guidToString, isUnsetGuid } from "@open-pencil/kiwi/fig/guid";
import { ByteBuffer, compileSchema, decodeBinarySchema } from "@open-pencil/kiwi/schema-runtime";
import { SceneGraph } from "@open-pencil/scene-graph";
import { collectionAssetKey, variableAssetKey } from "@open-pencil/scene-graph/asset-keys";
import { convertColor, normalizeColor } from "@open-pencil/scene-graph/color";
import { BLACK, UNSET_GLASS, UNSET_NOISE, UNSET_TEXTURE } from "@open-pencil/scene-graph/constants";
import { mapEffectColors } from "@open-pencil/scene-graph/copy";
import { getAxisAlignedWorldBounds } from "@open-pencil/scene-graph/coordinate";
import { computeImageHash, coverImageTransform, imageHeader } from "@open-pencil/scene-graph/images";
import { instanceLayerId, overridePathKey, overrideTarget, parseInstanceLayerId, parseOverridePathKey,
  setLayerOverride } from "@open-pencil/scene-graph/instances";
import { createDefaultNode, createDefaultSourceMetadata } from "@open-pencil/scene-graph/node-defaults";
import { internalCanvas, newSharedStyleId, sharedStylePatch } from "@open-pencil/scene-graph/shared-styles";
import { STROKE_LINE_KEYS } from "@open-pencil/scene-graph/strokes";
import { OPEN_PENCIL_PLUGIN_DATA, OPEN_PENCIL_PLUGIN_ID, readPluginData } from "@open-pencil/scene-graph/plugin-data";
import { POINT_COUNT_RANGE } from "@open-pencil/scene-graph/polygon";
import { copyVariableTables, layerDependencies, libraryModeOf, matchLibraryResources,
  variableDependencies, withoutLibraryKey } from "@open-pencil/scene-graph/transfer";
import { boundNumberAtScale, effectBindableProperties, effectBindingField, effectBindingTarget, effectBindingVariableType,
  isUnsupportedVariableValue, mapVariableValueReferences, resolvedEffectBindings,
  variableValueReferences } from "@open-pencil/scene-graph/variables";
import { bytesToHex } from "@noble/hashes/utils.js";
import { inflateSync } from "fflate";
import { preflight } from "./archive.mjs";
import { plainFrame } from "./session.mjs";
import { checkSize, decodeFigmaHtmlPayload, DEFAULT_MAX_PAYLOAD_BYTES, wrapFigmaClipboardHtml } from "./transfer-format.mjs";
import { fetchIconSet, visibleImageFillIndex } from "./transfer-media.mjs";
import { placementApplied, TransferError } from "./transfer.mjs";

const containers = new Set(["FRAME", "SECTION", "COMPONENT", "INSTANCE"]);
const vectorTypes = new Set(["VECTOR", "BOOLEAN_OPERATION"]);
const shapeTypes = new Set(["ELLIPSE", "LINE", "POLYGON", "STAR"]);
const types = new Set(["RECTANGLE", "TEXT", "GROUP", ...vectorTypes, ...shapeTypes, ...containers]);
const pageContainers = new Set([...containers, "COMPONENT_SET"]);
const booleanOperations = new Set(["UNION", "SUBTRACT", "INTERSECT", "EXCLUDE"]);
const booleanOperand = type => types.has(type) && type !== "SECTION";
const variableTypes = new Set(["VARIABLE", "VARIABLE_SET"]);
const strokeAligns = new Set(["INSIDE", "CENTER", "OUTSIDE"]);
const strokeCaps = new Set(["NONE", "ROUND", "SQUARE", "ARROW_LINES", "ARROW_EQUILATERAL",
  "TRIANGLE_FILLED", "DIAMOND_FILLED", "CIRCLE_FILLED"]);
const strokeJoins = new Set(["MITER", "BEVEL", "ROUND"]);
const gradients = new Set(["GRADIENT_LINEAR", "GRADIENT_RADIAL", "GRADIENT_ANGULAR", "GRADIENT_DIAMOND"]);
const imageScaleModes = new Set(["FILL", "FIT", "CROP", "TILE"]);
const handleMirrorings = new Set(["NONE", "ANGLE", "ANGLE_AND_LENGTH"]);
const windingRules = new Set(["NONZERO", "EVENODD"]);
const constraints = new Set(["MIN", "CENTER", "MAX", "STRETCH", "SCALE"]);
const blendModes = new Set(["PASS_THROUGH", "NORMAL", "DARKEN", "MULTIPLY", "LINEAR_BURN",
  "COLOR_BURN", "LIGHTEN", "SCREEN", "LINEAR_DODGE", "COLOR_DODGE", "OVERLAY", "SOFT_LIGHT",
  "HARD_LIGHT", "DIFFERENCE", "EXCLUSION", "HUE", "SATURATION", "COLOR", "LUMINOSITY"]);
const vertexKeys = new Set(["x", "y", "strokeCap", "strokeJoin", "cornerRadius", "handleMirroring"]);
const segmentKeys = new Set(["start", "end", "tangentStart", "tangentEnd"]);
const regionKeys = new Set(["windingRule", "loops", "fills"]);
const preservedPluginData = new Map([
  [OPEN_PENCIL_PLUGIN_DATA.icon.key, OPEN_PENCIL_PLUGIN_DATA.icon],
  [OPEN_PENCIL_PLUGIN_DATA.iconTint.key, OPEN_PENCIL_PLUGIN_DATA.iconTint],
]);
const numeric = ["width", "height", "opacity", "rotation", "cornerRadius", "fontSize", "fontWeight",
  "strokeWeight", "strokeMiterLimit"];
const flags = ["visible", "locked", "flipX", "flipY", "clipsContent", "italic", "autoRename"];
const strings = ["name", "text", "fontFamily", "fontStyle", "textAlignHorizontal", "textAlignVertical",
  "textDirection", "textAutoResize"];
const colorKeys = ["r", "g", "b", "a"];
const offsetKeys = ["x", "y"];
const blurTypes = new Set(["FOREGROUND_BLUR", "BACKGROUND_BLUR"]);
const shadowTypes = new Set(["DROP_SHADOW", "INNER_SHADOW"]);
const effectBindings = new Map([
  ["colorVar", "color"],
  ["radiusVar", "radius"], ["spreadVar", "spread"], ["xVar", "offsetX"], ["yVar", "offsetY"],
]);
const effectKeys = new Set(["type", "color", "offset", "radius", "spread", "visible", "blendMode", "showShadowBehindNode"]);
const rampKeys = new Set(["startRadius", "startOffset", "endOffset"]);
const glassFields = {
  refraction: "refractionIntensity",
  depth: "refractionRadius",
  lightAngle: "specularAngle",
  lightIntensity: "specularIntensity",
  dispersion: "chromaticAberration",
};
const glassKeys = Object.keys(glassFields);
const wireGlassKeys = new Set([...Object.values(glassFields), "bevelSize"]);
const noiseTypes = new Set(["MONOTONE", "DUOTONE", "MULTITONE"]);
const noiseKeys = new Set(["noiseType", "noiseSize", "density", "seed", "secondaryColor", "opacity"]);
const textureKeys = new Set(["noiseSize", "clipToShape", "seed"]);
const matrixKeys = ["m00", "m01", "m02", "m10", "m11", "m12"];
const arcKeys = ["startingAngle", "endingAngle", "innerRadius"];
const cornerKeys = ["topLeftRadius", "topRightRadius", "bottomLeftRadius", "bottomRightRadius"];
const textClaims = new Set(["text", "styleRuns", "textParagraphs"]);
const notCopied = new Set(["id", "parentId", "childIds", "type", "x", "y", "source", "expanded",
  "derivedLayout", "textPicture", "derivedTextGlyphs", "derivedTextHeight"]);
const clipboardFileKey = "exact-open-pencil";
const iconSize = 24;
const clipboardFontDefaults = new Map(convertFontFeatures(FONT_FEATURE_DEFAULTS).map(({ tag, enabled }) => [tag, enabled]));
const bad = () => new TransferError("MALFORMED_PAYLOAD");
const unsupported = () => new TransferError("UNSUPPORTED_FLAVOR");
const unsupportedEffect = () => new TransferError("UNSUPPORTED_CONTENT", "Unsupported clipboard effect");
const unsupportedFill = () => new TransferError("UNSUPPORTED_CONTENT", "Unsupported clipboard fill style");
const fits = (width, height) => width > 0 && height > 0 && width <= 4096 && height <= 4096;
const fitsLine = (width, height) => Number.isFinite(width) && Math.fround(width) > 0 && width <= 4096 && height === 0;
const fitsVector = (width, height) => width >= 0 && height >= 0 && width <= 4096 && height <= 4096;

function fields(node, keys, accepts) {
  return Object.fromEntries(keys.flatMap(key => {
    if (node[key] === undefined) return [];
    if (!accepts(node[key])) throw bad();
    return [[key, node[key]]];
  }));
}

const recordOf = accepts => value => value && typeof value === "object" && !Array.isArray(value) &&
  Object.values(value).every(accepts);
const referenceRecord = recordOf(value => typeof value === "string" && !!value);
const bindingFields = ["boundVariables", "variableModes", "variableBindingScales"];
const wirePaintKeys = new Set(["type", "color", "opacity", "visible", "blendMode", "colorVar"]);
const wireImageKeys = new Set(["image", "imageScaleMode", "transform", "scale", "originalImageWidth",
  "originalImageHeight", "imageShouldColorManage"]);

const finiteFloat = value => typeof value === "number" && Number.isFinite(Math.fround(value));
const unitFloat = value => finiteFloat(value) && value >= 0 && value <= 1;
const pointCount = value => Number.isInteger(value) && value >= POINT_COUNT_RANGE.min && value <= POINT_COUNT_RANGE.max;
const dashPattern = value => Array.isArray(value) && Array.from(value).every(n => finiteFloat(n) && n >= 0);

function shapeFields(type, { arcData, pointCount: count, starInnerRadius }, wire = false) {
  const result = {};
  if (arcData !== undefined && (wire || arcData !== null)) {
    if (type !== "ELLIPSE" || !recordOf(finiteFloat)(arcData) ||
        Object.keys(arcData).some(key => !arcKeys.includes(key)) ||
        (!wire && !arcKeys.every(key => Object.hasOwn(arcData, key))) ||
        (Object.hasOwn(arcData, "innerRadius") && !unitFloat(arcData.innerRadius))) throw bad();
    result.arcData = { ...arcData };
  }
  if (wire ? count !== undefined : type === "POLYGON" || type === "STAR") {
    if ((type !== "POLYGON" && type !== "STAR") || !pointCount(count)) throw bad();
    result.pointCount = count;
  }
  if (wire ? starInnerRadius !== undefined : type === "STAR") {
    if (type !== "STAR" || !unitFloat(starInnerRadius)) throw bad();
    result.starInnerRadius = starInnerRadius;
  }
  return result;
}

function validateWireShape(type, node) {
  const { x, y } = node.size ?? {};
  if (!(type === "LINE" ? fitsLine : fits)(x, y)) throw bad();
  shapeFields(type, { arcData: node.arcData, pointCount: node.count, starInnerRadius: node.starInnerScale }, true);
  if (node.vectorData?.vectorNetworkBlob !== undefined) throw unsupported();
  if (Object.hasOwn(node, "strokeCap") && !strokeCaps.has(node.strokeCap) ||
      Object.hasOwn(node, "strokeJoin") && !strokeJoins.has(node.strokeJoin) ||
      Object.hasOwn(node, "strokeAlign") && !strokeAligns.has(node.strokeAlign) ||
      node.strokeWeight !== undefined && (!finiteFloat(node.strokeWeight) || node.strokeWeight < 0) ||
      node.miterLimit !== undefined && (!finiteFloat(node.miterLimit) || node.miterLimit <= 0) ||
      node.dashPattern !== undefined && !dashPattern(node.dashPattern)) throw bad();
}

function isWireGroup(node) {
  return node.type === "GROUP" || (node.type === "FRAME" && node.resizeToFit === true &&
    (!Object.hasOwn(node, "stackMode") || node.stackMode === "NONE"));
}

function validateWireGroup(node) {
  const { x, y } = node.size ?? {};
  if (!fitsVector(x, y) ||
      Object.hasOwn(node, "opacity") && !unitFloat(node.opacity) ||
      Object.hasOwn(node, "blendMode") && !blendModes.has(node.blendMode) ||
      ["horizontalConstraint", "verticalConstraint"].some(key =>
        Object.hasOwn(node, key) && !constraints.has(node[key]))) throw bad();
  if (node.frameMaskDisabled === false ||
      Object.hasOwn(node, "stackMode") && node.stackMode !== "NONE" ||
      node.vectorData?.vectorNetworkBlob !== undefined) throw unsupported();
  if (node.transform) {
    const { m00, m01, m10, m11 } = node.transform;
    if (![...matrixKeys].every(key => finiteFloat(node.transform[key]))) throw bad();
    // The scene reader would discard scale or a degenerate basis.
    if ([m00 * m00 + m10 * m10 - 1, m01 * m01 + m11 * m11 - 1, m00 * m01 + m10 * m11]
      .some(error => Math.abs(error) > 1e-5)) throw unsupported();
  }
}

export function isClipboardShape(type) {
  return shapeTypes.has(type);
}

function validateImageScale(scale) {
  if (scale === undefined) return;
  if (!finiteFloat(scale) || Math.fround(scale) <= 0) throw bad();
}

function paintRecord(value, keys, unexpected = unsupported) {
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      !keys.every(key => finiteFloat(value[key]))) throw bad();
  if (Object.keys(value).some(key => !keys.includes(key))) throw unexpected();
  return fields(value, keys, finiteFloat);
}

function gradientFields(stops, transform) {
  if (!Array.isArray(stops) || !stops.length) throw bad();
  return {
    gradientStops: Array.from(stops, stop => {
      if (!stop || typeof stop !== "object" || !finiteFloat(stop.position)) throw bad();
      if (Object.keys(stop).some(key => key !== "position" && key !== "color")) throw unsupported();
      return { position: stop.position, color: paintRecord(stop.color, colorKeys) };
    }),
    gradientTransform: paintRecord(transform, matrixKeys),
  };
}

function imagePaints(props) {
  return [...props.fills, ...(props.strokes ?? [])].filter(item => item.type === "IMAGE");
}

function paint(fill) {
  if (!fill || !(fill.type === "SOLID" || fill.type === "IMAGE" || gradients.has(fill.type))) throw unsupported();
  if (!fill.color || !colorKeys.every(key => Number.isFinite(fill.color[key]))) throw bad();
  const result = { type: fill.type, color: fields(fill.color, colorKeys, Number.isFinite),
    ...fields(fill, ["opacity"], Number.isFinite), ...fields(fill, ["visible"], x => typeof x === "boolean") };
  if (gradients.has(fill.type)) Object.assign(result, gradientFields(fill.gradientStops, fill.gradientTransform));
  if (fill.type === "IMAGE") {
    if (typeof fill.imageHash !== "string" || !fill.imageHash) throw bad();
    result.imageHash = fill.imageHash;
    if (fill.imageScaleMode !== undefined) {
      if (!imageScaleModes.has(fill.imageScaleMode)) throw bad();
      result.imageScaleMode = fill.imageScaleMode;
    }
    validateImageScale(fill.scale);
    if (fill.scale !== undefined) result.scale = fill.scale;
    if (fill.imageTransform != null) {
      result.imageTransform = paintRecord(fill.imageTransform, matrixKeys);
    }
  }
  return result;
}

function stroke(item) {
  const result = paint(item);
  if (!finiteFloat(item.weight) || item.weight < 0 || !strokeAligns.has(item.align)) throw bad();
  result.weight = item.weight;
  result.align = item.align;
  if (item.cap !== undefined) {
    if (!strokeCaps.has(item.cap)) throw bad();
    result.cap = item.cap;
  }
  if (item.join !== undefined) {
    if (!strokeJoins.has(item.join)) throw bad();
    result.join = item.join;
  }
  if (item.dashPattern !== undefined) {
    if (!dashPattern(item.dashPattern)) throw bad();
    result.dashPattern = [...item.dashPattern];
  }
  if (result.imageTransform && result.imageScaleMode !== "CROP") throw unsupported();
  return result;
}

function clipboardRamp(ramp) {
  if (!ramp || typeof ramp !== "object" || Array.isArray(ramp)) throw bad();
  if (Object.keys(ramp).some(key => !rampKeys.has(key))) throw unsupportedEffect();
  return {
    startRadius: 0,
    ...fields(ramp, ["startRadius"], value => finiteFloat(value) && value >= 0),
    startOffset: ramp.startOffset === undefined ? { x: 0.5, y: 0 } :
      paintRecord(ramp.startOffset, offsetKeys, unsupportedEffect),
    endOffset: ramp.endOffset === undefined ? { x: 0.5, y: 1 } :
      paintRecord(ramp.endOffset, offsetKeys, unsupportedEffect),
  };
}

function clipboardGlass(effect, wire) {
  const glass = wire
    ? Object.fromEntries(glassKeys.map(key => [key, effect[glassFields[key]]]))
    : effect.glass === undefined ? UNSET_GLASS : effect.glass;
  if (!glass || typeof glass !== "object" || Array.isArray(glass)) throw bad();
  if (Object.keys(glass).some(key => !glassKeys.includes(key)) ||
      (wire && effect.bevelSize !== undefined && effect.bevelSize !== 1)) throw unsupportedEffect();
  return { ...UNSET_GLASS, ...fields(glass, glassKeys, finiteFloat) };
}

function clipboardGrainSize(size, fallback) {
  if (size === undefined) return { ...fallback };
  const noiseSize = paintRecord(size, offsetKeys, unsupportedEffect);
  if (Object.values(noiseSize).some(size => size < 0 || size > 100)) throw bad();
  return noiseSize;
}

const grainSeed = value => Number.isInteger(value) && value >= 0 && value <= 0xffffffff;

function clipboardNoise(effect, wire, color) {
  const noise = wire ? effect : effect.noise === undefined ? UNSET_NOISE : effect.noise;
  if (!noise || typeof noise !== "object" || Array.isArray(noise)) throw bad();
  if (!wire && Object.keys(noise).some(key => !noiseKeys.has(key))) throw unsupportedEffect();
  const noiseType = Object.hasOwn(noise, "noiseType") ? noise.noiseType : UNSET_NOISE.noiseType;
  if (!noiseTypes.has(noiseType) ||
      (noiseType !== "DUOTONE" && Object.hasOwn(noise, "secondaryColor")) ||
      (noiseType !== "MULTITONE" && Object.hasOwn(noise, "opacity"))) throw unsupportedEffect();
  return {
    noiseType, noiseSize: clipboardGrainSize(noise.noiseSize, UNSET_NOISE.noiseSize),
    density: UNSET_NOISE.density,
    ...fields(noise, ["density"], unitFloat),
    ...fields(noise, ["seed"], grainSeed),
    ...(noiseType === "DUOTONE" ? {
      secondaryColor: noise.secondaryColor === undefined ? { ...color } :
        paintRecord(noise.secondaryColor, colorKeys, unsupportedEffect),
    } : {}),
    ...(noiseType === "MULTITONE" ? { opacity: 1, ...fields(noise, ["opacity"], unitFloat) } : {}),
  };
}

function clipboardTexture(effect, wire) {
  const texture = wire ? effect : effect.texture === undefined ? UNSET_TEXTURE : effect.texture;
  if (!texture || typeof texture !== "object" || Array.isArray(texture)) throw bad();
  if (!wire && Object.keys(texture).some(key => !textureKeys.has(key))) throw unsupportedEffect();
  return {
    noiseSize: clipboardGrainSize(texture.noiseSize, UNSET_TEXTURE.noiseSize),
    clipToShape: UNSET_TEXTURE.clipToShape,
    ...fields(texture, ["clipToShape"], value => typeof value === "boolean"),
    ...fields(texture, ["seed"], grainSeed),
  };
}

function supportsEffectBinding(type, property) {
  // A progressive blur binds its end radius. The start radius and offsets stay literal.
  return (shadowTypes.has(type) || blurTypes.has(type) || type === "LAYER_BLUR") &&
    effectBindableProperties(type).includes(property);
}

function clipboardEffect(effect, wire, boundRadius) {
  if (!effect || typeof effect !== "object" || Array.isArray(effect) || effect.type === undefined) throw bad();
  const type = wire && effect.type === "GRAIN" ? "TEXTURE" :
    !wire && effect.type === "LAYER_BLUR" ? "FOREGROUND_BLUR" : effect.type;
  const blur = blurTypes.has(type);
  const glass = type === "GLASS";
  const noise = type === "NOISE";
  const texture = wire ? effect.type === "GRAIN" : type === "TEXTURE";
  const uniformBlur = blur && effect.blurOpType === "NORMAL";
  const progressive = blur &&
    (wire ? effect.blurOpType === "PROGRESSIVE" : effect.progressive !== undefined);
  if ((!blur && !glass && !noise && !texture && !shadowTypes.has(type)) || Object.keys(effect).some(key =>
    !effectKeys.has(key) && !(key === "blurOpType" && uniformBlur) &&
    !(wire && supportsEffectBinding(type, effectBindings.get(key))) &&
    !(progressive && (wire ? key === "blurOpType" || rampKeys.has(key) : key === "progressive")) &&
    !(glass && (wire ? wireGlassKeys.has(key) : key === "glass")) &&
    !(noise && (wire ? noiseKeys.has(key) : key === "noise")) &&
    !(texture && (wire ? textureKeys.has(key) : key === "texture")) &&
    (wire || effect[key] !== undefined)))
    throw unsupportedEffect();
  if (wire && Object.hasOwn(effect, "blendMode") && !blendModes.has(effect.blendMode)) throw bad();
  const color = effect.color === undefined ? normalizeColor() : paintRecord(effect.color, colorKeys, unsupportedEffect);
  return {
    type,
    color,
    offset: effect.offset === undefined ? { x: 0, y: 0 } : paintRecord(effect.offset, offsetKeys, unsupportedEffect),
    radius: 0, spread: 0, visible: true, blendMode: "NORMAL", showShadowBehindNode: true,
    ...fields(effect, ["radius"], value => finiteFloat(value) &&
      (value >= 0 || (boundRadius && supportsEffectBinding(type, "radius"))) && (!texture || value <= 100)),
    ...fields(effect, ["spread"], finiteFloat),
    ...fields(effect, ["visible", "showShadowBehindNode"], value => typeof value === "boolean"),
    ...fields(effect, ["blendMode"], value => blendModes.has(value)),
    ...(progressive ? { progressive: clipboardRamp(wire ? {
      startRadius: effect.startRadius, startOffset: effect.startOffset, endOffset: effect.endOffset,
    } : effect.progressive) } : {}),
    ...(glass ? { glass: clipboardGlass(effect, wire) } : {}),
    ...(noise ? { noise: clipboardNoise(effect, wire, color) } : {}),
    ...(texture ? { texture: clipboardTexture(effect, wire) } : {}),
  };
}

function clipboardEffects(effects, wire = false, bindings) {
  if (!Array.isArray(effects)) throw bad();
  // A valid variable edit can produce a negative blur. Core keeps the value and draws no blur.
  return Array.from(effects, (effect, index) => clipboardEffect(effect, wire,
    wire ? effect?.radiusVar != null : bindings?.[effectBindingField(index, "radius")] != null));
}

function styleReference(style, refuse) {
  if (style == null) return;
  if (!style.guid || style.assetRef) throw refuse();
  if (!isUnsetGuid(style.guid)) return guidToString(style.guid);
}

// Core can omit unsupported expressions or read just their static value.
// Spread and offsets accept signed multipliers. Radius scales stay nonnegative.
function effectAlias(binding, property) {
  const type = effectBindingVariableType(property);
  let alias;
  function visit(entry, depth) {
    const value = entry?.value;
    if (depth > 64 || entry?.resolvedDataType !== type || !value || Object.keys(value).length !== 1)
      throw unsupportedEffect();
    if (entry.dataType === "ALIAS" && value.alias && !alias) {
      alias = value.alias;
      return;
    }
    if (type !== "FLOAT") throw unsupportedEffect();
    if (entry.dataType === "FLOAT" && finiteFloat(value.floatValue) &&
        (property !== "radius" || value.floatValue >= 0)) return;
    const expression = value.expressionValue;
    const args = expression?.expressionArguments;
    if (entry.dataType !== "EXPRESSION" || expression?.expressionFunction !== "MULTIPLY" ||
        !Array.isArray(args) || args.length < 2) throw unsupportedEffect();
    for (const factor of args) visit(factor, depth + 1);
  }
  visit(binding, 0);
  if (!alias) throw unsupportedEffect();
  return alias;
}

function* effectAliases(effects) {
  for (const [index, effect] of (effects ?? []).entries()) {
    for (const [key, property] of effectBindings) {
      if (effect[key] === undefined) continue;
      yield { field: effectBindingField(index, property), type: effectBindingVariableType(property),
        alias: effectAlias(effect[key], property) };
    }
  }
}

function validateEffectAliases(effects, node, graph) {
  for (const { field, alias } of effectAliases(effects)) {
    const id = node?.boundVariables[field];
    if (!id || (alias.guid && guidToString(alias.guid) !== id) ||
        (alias.assetRef && alias.assetRef.key !== graph.variables.get(id)?.key) ||
        (!alias.guid && !alias.assetRef?.key)) throw unsupportedEffect();
  }
}

function validateSourceEffects(node, graph) {
  // FIG keeps unmodeled effects such as REPEAT even after the modeled effects are edited.
  const raw = node.source.fig.rawNodeFields.effects;
  if (raw !== undefined && (!Array.isArray(raw) ||
      raw.some(effect => !modeledEffectType(effect?.type)))) throw unsupportedEffect();
  const fields = effectiveFigmaRawNodeFields(node);
  const reference = styleReference(fields.styleIdForEffect, unsupportedEffect);
  if (reference && reference !== node.effectStyleId) throw unsupportedEffect();
  if (fields.effects !== undefined) {
    clipboardEffects(fields.effects, true);
    validateEffectAliases(fields.effects, node, graph);
  }
}

// Both links point to FILL definitions. Stroke geometry belongs to the layer.
const paintStyles = [
  { kind: "fill", link: "fillStyleId", paints: "fills", wireId: "styleIdForFill", wirePaints: "fillPaints",
    keys: wirePaintKeys },
  { kind: "stroke", link: "strokeStyleId", paints: "strokes", wireId: "styleIdForStrokeFill", wirePaints: "strokePaints",
    keys: new Set([...wirePaintKeys, ...STROKE_LINE_KEYS]) },
];

function stylePaints(fills, keys = wirePaintKeys) {
  if (!fills?.length) throw unsupportedFill();
  const layeredGradient = fills.length === 2 && fills[0].type === "SOLID" &&
    ["GRADIENT_LINEAR", "GRADIENT_RADIAL"].includes(fills[1].type);
  if (fills.length > 1 && !layeredGradient && fills.some(fill => fill.type !== "SOLID")) throw unsupportedFill();
  return fills.map(fill => stylePaint(fill, keys));
}

function stylePaint(fill, keys) {
  const gradient = gradients.has(fill.type);
  if ((!gradient && fill.type !== "SOLID") || fill.colorVar != null ||
      (fill.blendMode != null && fill.blendMode !== "NORMAL")) throw unsupportedFill();
  for (const key of Object.keys(fill)) {
    if (gradient && (key === "gradientStops" || key === "gradientTransform")) continue;
    if (!keys.has(key) && fill[key] != null) throw unsupportedFill();
  }
  const result = paint(fill);
  if (gradient && result.gradientStops.some(stop =>
      !unitFloat(stop.position) || !colorKeys.every(key => unitFloat(stop.color[key])))) throw bad();
  return { ...result, blendMode: "NORMAL" };
}

function validateWireStylePaints(fills) {
  stylePaints(fills?.map(item => {
    if (!gradients.has(item.type)) return item;
    const { stops, transform, color = BLACK, ...fill } = item;
    return { ...fill, color, gradientStops: stops, gradientTransform: transform };
  }));
}

function localStyle(node, id, graph, effectVariables) {
  if (node?.sharedStyleType === "FILL") {
    const raw = effectiveFigmaRawNodeFields(node);
    if (node.type !== "RECTANGLE" || node.childIds.length || raw.key != null ||
        paintStyles.some(({ link, wireId }) => node[link] != null || styleReference(raw[wireId], unsupportedFill)) ||
        bindingFields.some(key => Object.keys(node[key]).length)) throw unsupportedFill();
    if (raw.fillPaints) validateWireStylePaints(raw.fillPaints);
    return { name: node.name, symbolDescription: node.symbolDescription, internalOnly: true, sharedStyleType: "FILL",
      fills: stylePaints(node.fills), source: { ...createDefaultSourceMetadata(), id } };
  }
  if (node?.sharedStyleType !== "EFFECT" || node.type !== "RECTANGLE" || node.childIds.length ||
      node.effectStyleId != null || effectiveFigmaRawNodeFields(node).key != null ||
      Object.keys(node.variableModes).length || [node.boundVariables, node.variableBindingScales].some(
        bindings => Object.keys(bindings).some(field => !field.startsWith("effects/")))) throw unsupportedEffect();
  validateSourceEffects(node, graph);
  // Core can retain an unused multiplier after Update Style removes its binding.
  const variableBindingScales = Object.fromEntries(Object.entries(node.variableBindingScales)
    .filter(([field]) => Object.hasOwn(node.boundVariables, field)));
  validateEffectFields({ effects: node.effects, boundVariables: node.boundVariables, variableBindingScales });
  validateEffectBindings(node, graph, effectVariables);
  return { name: node.name, symbolDescription: node.symbolDescription, internalOnly: true, sharedStyleType: "EFFECT",
    boundVariables: { ...node.boundVariables }, variableBindingScales,
    effects: clipboardEffects(node.effects, false, node.boundVariables), source: { ...createDefaultSourceMetadata(), id } };
}

function reusableStyle(original, saved, graph) {
  // A restored driver needs a separate definition to preserve existing users' links.
  if (!original || Object.values(saved.boundVariables ?? {}).some(id => !graph.variables.has(id))) return;
  try {
    return localStyle(original, original.source.id, graph);
  } catch (error) {
    // An unsupported edit since Cut must not invalidate the already checked clipboard copy.
    if (!(error instanceof TransferError) ||
        !["UNSUPPORTED_CONTENT", "MALFORMED_PAYLOAD"].includes(error.code)) throw error;
  }
}

function validateWireStyles(nodeChanges) {
  const definitions = new Map();
  const variables = new Map();
  for (const change of nodeChanges) {
    if (change.type === "VARIABLE" && change.guid) {
      variables.set(guidToString(change.guid), change);
      if (change.key) variables.set(change.key, change);
    }
    if (change.styleType !== "EFFECT" && change.styleType !== "FILL") continue;
    if (change.key != null || change.type !== "RECTANGLE")
      throw change.styleType === "FILL" ? unsupportedFill() : unsupportedEffect();
    if (change.styleType === "FILL") validateWireStylePaints(change.fillPaints);
    if (definitions.has(guidToString(change.guid))) throw bad();
    definitions.set(guidToString(change.guid), change);
  }
  const pending = [...nodeChanges];
  while (pending.length) {
    const change = pending.pop();
    for (const { wireId, wirePaints } of paintStyles) {
      const fill = styleReference(change[wireId], unsupportedFill);
      if (!fill) continue;
      if (definitions.get(fill)?.styleType !== "FILL" || change.styleType || !change.guid) throw unsupportedFill();
      if (change[wirePaints]?.length) validateWireStylePaints(change[wirePaints]);
    }
    const reference = styleReference(change.styleIdForEffect, unsupportedEffect);
    if (reference && (definitions.get(reference)?.styleType !== "EFFECT" || change.styleType || !change.guid))
      throw unsupportedEffect();
    if (change.effects !== undefined) {
      clipboardEffects(change.effects, true);
      for (const { alias, type } of effectAliases(change.effects)) {
        const variable = variables.get(alias.guid ? guidToString(alias.guid) : alias.assetRef?.key);
        if (variable?.variableResolvedType !== type || !change.guid || (change.styleType && change.styleType !== "EFFECT") ||
            (alias.assetRef && variable.key !== alias.assetRef.key) ||
            (alias.assetRef?.version && variable.version !== alias.assetRef.version)) throw unsupportedEffect();
      }
      // Core replaces a user's effects with the definition before materializing aliases.
      // Reject an override that would silently disappear during that replacement.
      if (reference) for (const [index, effect] of change.effects.entries()) {
        for (const key of effectBindings.keys()) {
          if (effect[key] !== undefined && !isEqual(effect[key], definitions.get(reference).effects?.[index]?.[key]))
            throw unsupportedEffect();
        }
      }
    }
    for (const nested of change.symbolData?.symbolOverrides ?? []) pending.push(nested);
    for (const nested of change.derivedSymbolData ?? []) pending.push(nested);
  }
  return definitions;
}

function vectorNetwork(network) {
  if (!network || typeof network !== "object" ||
      !Array.isArray(network.vertices) || !Array.isArray(network.segments) || !Array.isArray(network.regions))
    throw bad();
  const vertices = network.vertices.map(vertex => {
    if (!vertex || typeof vertex !== "object" || !Number.isFinite(vertex.x) || !Number.isFinite(vertex.y)) throw bad();
    if (Object.keys(vertex).some(key => !vertexKeys.has(key) && vertex[key] !== undefined)) throw unsupported();
    const result = { x: vertex.x, y: vertex.y };
    if (vertex.strokeCap !== undefined) {
      if (!strokeCaps.has(vertex.strokeCap)) throw bad();
      result.strokeCap = vertex.strokeCap;
    }
    if (vertex.strokeJoin !== undefined) {
      if (!strokeJoins.has(vertex.strokeJoin)) throw bad();
      result.strokeJoin = vertex.strokeJoin;
    }
    if (vertex.cornerRadius !== undefined) {
      if (!Number.isFinite(vertex.cornerRadius) || vertex.cornerRadius < 0) throw bad();
      result.cornerRadius = vertex.cornerRadius;
    }
    if (vertex.handleMirroring !== undefined) {
      if (!handleMirrorings.has(vertex.handleMirroring)) throw bad();
      result.handleMirroring = vertex.handleMirroring;
    }
    return result;
  });
  const segments = network.segments.map(segment => {
    if (!segment || typeof segment !== "object" ||
        !Number.isInteger(segment.start) || segment.start < 0 || segment.start >= vertices.length ||
        !Number.isInteger(segment.end) || segment.end < 0 || segment.end >= vertices.length ||
        !Number.isFinite(segment.tangentStart?.x) || !Number.isFinite(segment.tangentStart?.y) ||
        !Number.isFinite(segment.tangentEnd?.x) || !Number.isFinite(segment.tangentEnd?.y)) throw bad();
    if (Object.keys(segment).some(key => !segmentKeys.has(key) && segment[key] !== undefined)) throw unsupported();
    return {
      start: segment.start, end: segment.end,
      tangentStart: { x: segment.tangentStart.x, y: segment.tangentStart.y },
      tangentEnd: { x: segment.tangentEnd.x, y: segment.tangentEnd.y },
    };
  });
  const regions = network.regions.map(region => {
    if (!region || typeof region !== "object" || !windingRules.has(region.windingRule) ||
        !Array.isArray(region.loops) || !region.loops.every(loop => Array.isArray(loop) &&
          loop.every(index => Number.isInteger(index) && index >= 0 && index < segments.length))) throw bad();
    if (Object.keys(region).some(key => !regionKeys.has(key) && region[key] !== undefined)) throw unsupported();
    const result = { windingRule: region.windingRule, loops: region.loops.map(loop => [...loop]) };
    if (region.fills !== undefined) {
      if (!Array.isArray(region.fills)) throw bad();
      result.fills = region.fills.map(fill => {
        if (!fill || fill.type !== "SOLID") throw unsupported();
        const painted = paint(fill);
        if (Object.entries(fill).some(([key, value]) =>
            value != null && !(key === "blendMode" && value === "NORMAL") && !isEqual(value, painted[key])))
          throw unsupported();
        return painted;
      });
    }
    return result;
  });
  return { vertices, segments, regions };
}

function geometryPaths(paths) {
  if (!Array.isArray(paths)) throw bad();
  return paths.map(path => {
    if (!path || typeof path !== "object" || !windingRules.has(path.windingRule) ||
        !(path.commandsBlob instanceof Uint8Array)) throw bad();
    if (Object.keys(path).some(key => key !== "windingRule" && key !== "commandsBlob" && path[key] !== undefined))
      throw unsupported();
    return { windingRule: path.windingRule, commandsBlob: new Uint8Array(path.commandsBlob) };
  });
}

function convertPaintColors(paints, from, to) {
  for (const item of paints ?? []) {
    if (item.type === "SOLID") item.color = convertColor(item.color, from, to, "map");
    if (gradients.has(item.type)) for (const stop of item.gradientStops)
      stop.color = convertColor(stop.color, from, to, "map");
  }
}

function validateEffectFields({ boundVariables, variableBindingScales, effects }) {
  for (const [field, scale] of Object.entries(variableBindingScales ?? {})) {
    if (field.startsWith("effects/") && (!boundVariables?.[field] || !finiteFloat(scale)))
      throw unsupportedEffect();
  }
  for (const field of Object.keys(boundVariables ?? {})) {
    if (!field.startsWith("effects/")) continue;
    const target = effectBindingTarget(field);
    if (!target || !supportsEffectBinding(effects?.[target.index]?.type, target.property) ||
        field !== effectBindingField(target.index, target.property) ||
        (target.property === "color" && variableBindingScales?.[field] !== undefined) ||
        (target.property === "radius" && variableBindingScales?.[field] < 0)) throw unsupportedEffect();
  }
}

function layer(node) {
  if (!types.has(node.type)) throw unsupported();
  const result = {
    ...fields(node, numeric, Number.isFinite),
    ...fields(node, flags, x => typeof x === "boolean"),
    ...fields(node, strings, x => typeof x === "string" || x === null),
    ...fields(node, ["strokeAlign"], value => strokeAligns.has(value)),
    ...fields(node, ["strokeCap"], value => strokeCaps.has(value)),
    ...fields(node, ["strokeJoin"], value => strokeJoins.has(value)),
    ...fields(node, ["horizontalConstraint", "verticalConstraint"], value => constraints.has(value)),
    ...fields(node, ["boundVariables", "variableModes"], referenceRecord),
    ...fields(node, ["variableBindingScales"], recordOf(Number.isFinite)),
  };
  if (node.effectStyleId != null) result.effectStyleId = node.effectStyleId;
  for (const { link } of paintStyles) if (node[link] != null) result[link] = node[link];
  validateEffectFields(node);
  if (node.effects !== undefined) {
    const effects = clipboardEffects(node.effects, false, node.boundVariables);
    if (effects.length) result.effects = effects;
  }
  const vector = vectorTypes.has(node.type);
  const shape = shapeTypes.has(node.type);
  const group = node.type === "GROUP";
  const withinBounds = node.type === "LINE" ? fitsLine : vector || group ? fitsVector : fits;
  if (!withinBounds(result.width, result.height) || !Array.isArray(node.fills)) throw bad();
  if (group) {
    if (!blendModes.has(node.blendMode)) throw bad();
    if (node.clipsContent) throw unsupported();
    result.blendMode = node.blendMode;
  }
  if (shape) Object.assign(result, shapeFields(node.type, node));
  if (node.type === "BOOLEAN_OPERATION") {
    if (node.booleanOperation !== undefined && !booleanOperations.has(node.booleanOperation)) throw bad();
    result.booleanOperation = node.booleanOperation ?? "UNION";
  }
  if (result.opacity !== undefined && (result.opacity < 0 || result.opacity > 1)) throw bad();
  if (result.fontSize !== undefined && (result.fontSize <= 0 || result.fontSize > 512)) throw bad();
  if (result.strokeWeight !== undefined && (!finiteFloat(result.strokeWeight) || result.strokeWeight < 0)) throw bad();
  if (result.strokeMiterLimit !== undefined && (!finiteFloat(result.strokeMiterLimit) || Math.fround(result.strokeMiterLimit) <= 0))
    throw bad();
  if (node.dashPattern !== undefined) {
    if (!dashPattern(node.dashPattern)) throw bad();
    result.dashPattern = [...node.dashPattern];
  }
  if (node.type === "INSTANCE") {
    if (typeof node.componentId !== "string" || !node.componentId) throw bad();
    result.componentId = node.componentId;
  }
  result.fills = node.fills.map(paint);
  if (node.strokes !== undefined) {
    if (!Array.isArray(node.strokes)) throw bad();
    result.strokes = node.strokes.map(stroke);
    if (shape && result.strokes.length) {
      const [first] = result.strokes;
      if (result.strokes.some(item => item.weight !== first.weight || item.align !== first.align ||
          (item.cap ?? result.strokeCap) !== result.strokeCap || (item.join ?? result.strokeJoin) !== result.strokeJoin ||
          !isEqual(item.dashPattern ?? [], first.dashPattern ?? []))) throw unsupported();
    }
  }
  if (node.vectorNetwork !== undefined) {
    if (node.vectorNetwork !== null) {
      if (node.type !== "VECTOR") throw unsupported();
      result.vectorNetwork = vectorNetwork(node.vectorNetwork);
    } else result.vectorNetwork = null;
  }
  if (node.fillGeometry !== undefined) {
    const paths = geometryPaths(node.fillGeometry);
    if (paths.length && !vector) throw unsupported();
    if (paths.length) result.fillGeometry = paths;
  }
  if (node.strokeGeometry !== undefined) {
    const paths = geometryPaths(node.strokeGeometry);
    if (paths.length && !vector) throw unsupported();
    if (paths.length) result.strokeGeometry = paths;
  }
  if (node.pluginData !== undefined) {
    if (!Array.isArray(node.pluginData)) throw bad();
    const kept = [];
    for (const entry of node.pluginData) {
      if (!entry || typeof entry !== "object") throw bad();
      if (entry.pluginId !== OPEN_PENCIL_PLUGIN_ID || !preservedPluginData.has(entry.key)) continue;
      if (typeof entry.value !== "string" || readPluginData([entry], preservedPluginData.get(entry.key)) === undefined)
        throw bad();
      kept.push({ pluginId: entry.pluginId, key: entry.key, value: entry.value });
    }
    if (kept.length) result.pluginData = kept;
  }
  return result;
}

function localEffectVariable(variable, collection) {
  return variable && collection &&
    (!variable.key || variable.key === variableAssetKey({ id: variable.id })) &&
    (!collection.key || collection.key === collectionAssetKey({ id: collection.id }));
}

function validateEffectBindings(node, graph, effectVariables) {
  for (const [field, id] of Object.entries(node.boundVariables)) {
    if (!field.startsWith("effects/")) continue;
    const variable = graph.variables.get(id);
    const collection = graph.variableCollections.get(variable?.collectionId);
    const type = effectBindingVariableType(effectBindingTarget(field).property);
    if (!localEffectVariable(variable, collection) || variable.type !== type || variable.deleted || collection.deleted)
      throw unsupportedEffect();
    for (const dependency of variableDependencies(graph, [id]).variables) {
      const driver = graph.variables.get(dependency);
      if (!localEffectVariable(driver, graph.variableCollections.get(driver.collectionId))) throw unsupportedEffect();
    }
    if (type === "COLOR") {
      const value = graph.resolveColorVariableForNode(node.id, id);
      if (!value || !colorKeys.every(key => finiteFloat(value[key]))) throw unsupportedEffect();
    } else {
      // Core preserves signed variable edits and draws a negative blur as none.
      const value = graph.resolveNumberVariableForNode(node.id, id);
      if (!finiteFloat(value) ||
          !finiteFloat(boundNumberAtScale(graph, node, field, value, node.variableBindingScales[field])))
        throw unsupportedEffect();
    }
    effectVariables?.add(id);
  }
}

function capture(node, graph, effectVariables) {
  validateSourceEffects(node, graph);
  const raw = effectiveFigmaRawNodeFields(node);
  for (const { link, paints, wireId, keys } of paintStyles) {
    const reference = styleReference(raw[wireId], unsupportedFill);
    if (reference && reference !== node[link]) throw unsupportedFill();
    if (node[link] == null) continue;
    const style = graph.getSharedStyleNode(node[link], "FILL");
    if (!style || Object.keys(node.boundVariables).some(field => field.startsWith(paints + "/")) ||
        !isEqual(stylePaints(node[paints], keys), stylePaints(style.fills))) throw unsupportedFill();
  }
  if (node.effectStyleId != null) {
    const style = graph.getSharedStyleNode(node.effectStyleId, "EFFECT");
    if (!style) throw unsupportedEffect();
    for (const [field, id] of Object.entries(node.boundVariables)) {
      if (field.startsWith("effects/") && (style.boundVariables[field] !== id ||
          style.variableBindingScales[field] !== node.variableBindingScales[field])) throw unsupportedEffect();
    }
  }
  const props = layer(node);
  validateEffectBindings(node, graph, effectVariables);
  if (node.type === "GROUP" && ![node.x, node.y].every(finiteFloat)) throw bad();
  if (node.type === "BOOLEAN_OPERATION" && graph.getChildren(node.id).some(child => !booleanOperand(child.type)))
    throw unsupported();
  if (node.type === "INSTANCE" && graph.getNode(props.componentId)?.type !== "COMPONENT") throw bad();
  if (graph.getNode(node.parentId)?.type === "INSTANCE" && !parseInstanceLayerId(node.id))
    throw unsupported();
  const defaults = createDefaultNode(() => node.id, node.type);
  const target = overrideTarget(graph, node);
  const claims = target?.path.length
    ? target.owner.instanceOverrides.layers.get(overridePathKey(target.path))
    : undefined;
  if (claims && (node.type !== "TEXT" ||
      [...claims].some(([field, value]) => !textClaims.has(field) || !isEqual(value, node[field]))))
    throw unsupported();
  const overrides = node.instanceOverrides;
  if (overrides.self.size || overrides.legacyCopies?.size ||
      [...overrides.layers.keys()].some(key => !graph.getNode(instanceLayerId(node.id, parseOverridePathKey(key)))))
    throw unsupported();
  const mirroredCorners = !node.independentCorners && cornerKeys.every(key => node[key] === node.cornerRadius);
  const pluginData = node.pluginData.filter(entry => entry.pluginId !== OPEN_PENCIL_PLUGIN_ID ||
    !(entry.key === OPEN_PENCIL_PLUGIN_DATA.boundVariables.key ||
      preservedPluginData.has(entry.key) ||
      (entry.key === "textDirection" && entry.value === node.textDirection) ||
      (entry.key === "layoutDirection" && entry.value === "AUTO")));
  if (pluginData.length) throw unsupported();
  const fontFeatures = node.fontFeatures.filter(({ tag, enabled }) => clipboardFontDefaults.get(tag) !== enabled);
  if (Object.entries({ ...node, pluginData, fontFeatures }).some(([key, value]) =>
      !notCopied.has(key) && !Object.hasOwn(props, key) &&
      !(mirroredCorners && cornerKeys.includes(key)) &&
      key !== "instanceOverrides" && !isEqual(value, defaults[key]))) throw unsupported();
  if (node.fills.some((fill, index) => Object.entries(fill).some(([key, value]) =>
      value != null && !(key === "blendMode" && value === "NORMAL") &&
      !isEqual(value, props.fills[index][key])))) throw unsupported();
  if (node.strokes.some((item, index) => Object.entries(item).some(([key, value]) =>
      value != null && !(key === "blendMode" && value === "NORMAL") &&
      !isEqual(value, props.strokes[index][key])))) throw unsupported();
  const strokes = new Set((props.strokes ?? []).filter(item => item.type === "IMAGE").map(item => item.imageHash));
  const assets = [...new Set(imagePaints(props).map(item => item.imageHash))]
    .map(name => {
      const bytes = graph.images.get(name);
      const header = bytes && imageHeader(bytes);
      if (!header || !fits(header.width, header.height)) throw strokes.has(name) ? bad() : unsupported();
      return { name, bytes, mimeType: header.type };
    });
  return { kind: "layer", type: node.type, props, assets, claims: claims && [...claims.keys()] };
}

function reuseOriginals(incoming, existing, assetKey) {
  const local = new Map();
  for (const item of existing.values()) if (!item.key) local.set(assetKey(item), item);
  return incoming.flatMap(item => {
    const direct = existing.get(item.id);
    const original = direct && assetKey(direct) === item.key &&
      (!direct.key || direct.version === item.version) ? direct : local.get(item.key);
    return original ? [[item, original]] : [];
  });
}

function planVariables(graph, { variables, collections, effectResources }, sameDocument, issued, destination) {
  // Matching a prior import by Core's temporary Kiwi key makes a local effect variable read-only.
  const libraryItem = item => !effectResources.has(item.id);
  const reuse = matchLibraryResources(graph, {
    variables: variables.filter(libraryItem), collections: collections.filter(libraryItem), styles: [],
  });
  for (const id of effectResources) reuse.local.add(id);
  const inheritedModes = {};
  if (sameDocument) {
    for (const [source, original] of reuseOriginals(collections, graph.variableCollections, collectionAssetKey)) {
      const restore = effectResources.has(source.id) && !source.deleted && original.deleted;
      if (restore) {
        // Restore every copied member together, including variables used by other fields.
        for (const id of source.variableIds) reuse.local.add(id);
      } else reuse.collections.set(source.id, original.id);
      const inherited = restore && graph.getNodeVariableModeId(destination, original.id);
      for (const mode of source.modes) {
        const originalMode = original.modes.find(candidate => candidate.modeId === mode.modeId) ??
          original.modes.find(candidate => libraryModeOf(candidate) === libraryModeOf(mode)) ??
          original.modes.find(candidate => candidate.name === mode.name);
        if (!originalMode) continue;
        if (!restore) reuse.modes.set(mode.modeId, originalMode.modeId);
        else if (originalMode.modeId === inherited && mode.modeId !== source.defaultModeId)
          inheritedModes[source.id] = mode.modeId;
      }
    }
    const originals = reuseOriginals(variables, graph.variables, variableAssetKey);
    const deletedSinceCopy = new Set(originals
      .filter(([source, original]) => !source.deleted && original.deleted)
      .map(([, original]) => original.id));
    for (const [source, original] of originals) {
      if (effectResources.has(source.collectionId) && !reuse.collections.has(source.collectionId)) continue;
      // A reused alias would still point to a driver deleted since Copy instead of its new local copy.
      if (deletedSinceCopy.size && effectResources.has(source.id)) {
        const chain = variableDependencies(graph, [original.id]).variables;
        if ([...chain].some(id => deletedSinceCopy.has(id))) continue;
      }
      reuse.variables.set(source.id, original.id);
    }
  }
  // Leave dangling aliases dangling, even if the foreign GUID names something here.
  const present = new Set(variables.map(variable => variable.id));
  const missing = new Set();
  for (const variable of variables)
    for (const value of Object.values(variable.valuesByMode))
      for (const id of variableValueReferences(value))
        if (!present.has(id)) missing.add(id);
  const reserved = new Set([...issued, ...missing]);
  const nextId = () => graph.nextNodeId(reserved);
  const variableIds = new Map(variables.map(({ id }) => [id, reuse.variables.get(id) ?? nextId()]));
  const collectionIds = new Map(collections.map(({ id }) => [id, reuse.collections.get(id) ?? nextId()]));
  const modeIds = new Map(collections.flatMap(({ modes }) => modes.map(({ modeId }) =>
    [modeId, reuse.modes.get(modeId) ?? nextId()])));
  for (const id of missing)
    if (graph.isEntityIdTaken(id) || issued.has(id)) variableIds.set(id, nextId());
  const variable = id => variableIds.get(id) ?? id;
  const collection = id => collectionIds.get(id) ?? id;
  const mode = id => modeIds.get(id) ?? id;
  const own = item => reuse.local.has(item.id) ? withoutLibraryKey(item) : item;
  return {
    collections: collections.filter(item => !reuse.collections.has(item.id)).map(item => ({
      ...own(item), id: collection(item.id), defaultModeId: mode(item.defaultModeId),
      modes: item.modes.map(entry => ({ ...entry, modeId: mode(entry.modeId),
        ...(item.key && !reuse.local.has(item.id) && { libraryModeId: libraryModeOf(entry) }),
      })),
      variableIds: item.variableIds.map(variable),
    })),
    variables: variables.filter(item => !reuse.variables.has(item.id)).map(item => ({
      ...own(item), id: variable(item.id), collectionId: collection(item.collectionId),
      valuesByMode: Object.fromEntries(Object.entries(item.valuesByMode).map(([id, value]) =>
        [mode(id), mapVariableValueReferences(value, variable, mode)])),
    })),
    remap(props, root) {
      if (props.boundVariables) props.boundVariables = Object.fromEntries(
        Object.entries(props.boundVariables).map(([field, id]) => [field, variable(id)]));
      // The parent still names the deleted collection. Carry its mode onto the restored root.
      if (root && Object.keys(inheritedModes).length)
        props.variableModes = { ...inheritedModes, ...props.variableModes };
      if (props.variableModes) props.variableModes = Object.fromEntries(
        Object.entries(props.variableModes).map(([id, modeId]) => [collection(id), mode(modeId)]));
    },
  };
}

function copyTransferResources(source, target, nodes) {
  const { variables, collections, styles } = layerDependencies(source, nodes);
  for (const style of styles)
    target.createNode("RECTANGLE", internalCanvas(target).id, localStyle(style, style.source.id, source));
  copyVariableTables(target, variables, collections, () => [source]);
  for (const id of variables) {
    const variable = source.variables.get(id);
    // FIG preserves unsupported expressions. Kiwi reads every mode of the entire selection
    // strictly, so even an unrelated sibling's inactive value can make a Cut unpasteable.
    if (Object.values(variable.valuesByMode).some(isUnsupportedVariableValue))
      throw new TransferError("UNSUPPORTED_CONTENT", "Unsupported clipboard variable expression");
    if (variable.deleted) target.addVariable(structuredClone(variable));
  }
  // Core emits definitions in graph order. Kiwi renumbers locally created S: IDs.
  return styles.map(style => style.source.id);
}

function clipboardChunks(binary) {
  if (figFileKind(binary) !== "design") throw bad();
  const view = new DataView(binary.buffer, binary.byteOffset, binary.byteLength);
  const chunks = [];
  let offset = 12;
  for (let i = 0; i < 2; i++) {
    if (offset + 4 > binary.length) throw bad();
    const size = view.getUint32(offset, true);
    offset += 4;
    if (!size || offset + size > binary.length) throw bad();
    chunks.push(binary.subarray(offset, offset + size));
    offset += size;
  }
  if (offset !== binary.length) throw bad();
  return chunks;
}

async function checkClipboardExpansion(binary, maxBytes, signal) {
  try {
    await preflight(binary, maxBytes, signal);
  } catch (error) {
    if (signal?.aborted) throw new TransferError("CANCELLED");
    if (error.message === "FIG expansion budget exceeded") throw new TransferError("PAYLOAD_TOO_LARGE");
    throw bad();
  }
}

// The decoder resolves a live parent; the transaction never uses raw clipboard IDs as parents.
const destinationFrame = Symbol("destinationFrame");

function placeFragment({ graph, rootIds }, viewport, frame, sources = [], returning = false, pasteInPlace = false) {
  if (!rootIds.length) return;
  if (frame) {
    if (!Array.isArray(sources) || (sources.length && sources.length !== rootIds.length)) throw bad();
    for (const source of sources) {
      if (source !== null && (typeof source?.id !== "string" ||
          ![source.box?.x, source.box?.y].every(Number.isFinite)))
        throw bad();
    }
  }
  if (pasteInPlace) {
    if (!frame || !rootIds.every(id => {
      const { x, y, width, height } = getAxisAlignedWorldBounds(graph.getNode(id), graph);
      const right = frame.x + frame.width, bottom = frame.y + frame.height;
      const xTolerance = Math.max(1e-3, Math.max(Math.abs(frame.x), Math.abs(right), frame.width) * 2 ** -24);
      const yTolerance = Math.max(1e-3, Math.max(Math.abs(frame.y), Math.abs(bottom), frame.height) * 2 ** -24);
      return x >= frame.x - xTolerance && y >= frame.y - yTolerance &&
        x + width <= right + xTolerance && y + height <= bottom + yTolerance;
    })) return;
    for (const id of rootIds) {
      const { x, y } = graph.getNode(id);
      graph.updateNode(id, { x: x - frame.x, y: y - frame.y });
    }
    return frame.id;
  }
  const { x, y, width, height } = viewport ?? { x: 0, y: 0 };
  const visible = [x, y, width, height].every(Number.isFinite) && width > 0 && height > 0;
  const page = graph.getNode(rootIds[0]).parentId;
  const placement = createClipboardPlacementActions({
    graph, state: { currentPageId: page, zoom: 1, panX: -x, panY: -y },
    getViewportSize: () => visible ? viewport : { width: 0, height: 0 },
  });
  if (!frame) {
    placement.placePasted(rootIds, { sources: [] }, page);
    return;
  }
  const target = graph.createNode("FRAME", page, {
    x: frame.x, y: frame.y, width: frame.width, height: frame.height,
  });
  if (returning) {
    for (const id of rootIds) graph.reparentNode(id, target.id);
    placement.placeReturned(rootIds);
    return graph.getNode(rootIds[0]).parentId === target.id ? frame.id : undefined;
  }
  // Copy writes canvas coordinates. Fit each source group against the
  // destination in that space before converting just the roots to local XY.
  placement.placePasted(rootIds, { sources }, target.id);
  for (const id of rootIds) {
    const node = graph.getNode(id);
    graph.updateNode(id, { x: node.x - frame.x, y: node.y - frame.y });
  }
  return frame.id;
}

function validateWirePaint(item, isStroke, blobs) {
  const gradient = gradients.has(item.type);
  if (item.type === "IMAGE") validateImageScale(item.scale);
  if (!gradient && !(isStroke && item.type === "IMAGE")) return;
  if (Object.keys(item).some(key => !wirePaintKeys.has(key) &&
      !(gradient ? key === "stops" || key === "transform" : wireImageKeys.has(key)))) throw unsupported();
  if (gradient) {
    gradientFields(item.stops, item.transform);
  } else {
    if (Object.hasOwn(item, "imageScaleMode") && item.imageScaleMode !== "STRETCH" &&
        !imageScaleModes.has(item.imageScaleMode)) throw bad();
    if (item.transform !== undefined) paintRecord(item.transform, matrixKeys);
    if (!(item.image?.hash instanceof Uint8Array) || !item.image.hash.length) throw bad();
    const bytes = blobs[item.image.dataBlob];
    const header = bytes instanceof Uint8Array && imageHeader(bytes);
    if (!header || !fits(header.width, header.height)) throw bad();
  }
}

async function decodeClipboard({ meta, binary }, { maxBytes, signal, pasteInPlace = false }, destination, state, viewport) {
  const kiwi = figFileKind(binary) === "design";
  if (!kiwi && meta.dataType !== "scene") throw unsupported();
  if (typeof meta.fileKey !== "string" || !meta.fileKey || !Number.isSafeInteger(meta.pasteID) ||
      meta.dataType !== "scene") throw bad();
  let fragment, wireStyles;
  try {
    const [schema, data] = clipboardChunks(binary);
    await checkClipboardExpansion(binary, maxBytes, signal);
    signal?.throwIfAborted();
    const { decodeMessage } = compileSchema(decodeBinarySchema(inflateSync(schema)));
    const buffer = new ByteBuffer(await decompressFigKiwiDataAsync(data));
    signal?.throwIfAborted();
    const message = decodeMessage(buffer);
    if (buffer.offset !== buffer.length || message.type !== "NODE_CHANGES" ||
        !Array.isArray(message.nodeChanges)) throw bad();
    if (message.pasteAssetType != null && message.pasteAssetType !== "UNKNOWN") throw unsupported();
    wireStyles = validateWireStyles(message.nodeChanges);
    const blobs = (message.blobs ?? []).map(blob => blob.bytes);
    for (const change of message.nodeChanges) {
      const type = change.type === "REGULAR_POLYGON" ? "POLYGON" : change.type;
      if ((type === "COMPONENT" || !types.has(type)) &&
          !variableTypes.has(change.type) && !["SYMBOL", "DOCUMENT", "CANVAS"].includes(change.type))
        throw unsupported();
      if (shapeTypes.has(type)) validateWireShape(type, change);
      if (isWireGroup(change)) validateWireGroup(change);
      if (change.type === "INSTANCE" && !change.symbolData?.symbolID) throw bad();
      for (const item of change.fillPaints ?? []) validateWirePaint(item, false, blobs);
      for (const item of change.strokePaints ?? []) validateWirePaint(item, true, blobs);
      // Core maps unknown operations to UNION, so validate the wire value first.
      if (change.type === "BOOLEAN_OPERATION") {
        if (Object.hasOwn(change, "booleanOperation") && change.booleanOperation !== "XOR" &&
            !booleanOperations.has(change.booleanOperation)) throw bad();
        if (change.vectorData?.vectorNetworkBlob !== undefined) throw unsupported();
      }
    }
    const images = new Map();
    forEachImageReference(message.nodeChanges, ({ hash, dataBlob }) => {
      if (dataBlob === undefined) return;
      const bytes = blobs[dataBlob];
      if (!(bytes instanceof Uint8Array) || !(hash instanceof Uint8Array)) throw bad();
      images.set(bytesToHex(hash), bytes);
    });
    fragment = materializeFigFragment(message.nodeChanges, blobs, {
      images, onCyclicComponent() { throw bad(); },
    });
    const { graph, sources } = fragment;
    for (const change of message.nodeChanges) {
      const node = graph.getNode(sources.get(guidToString(change.guid)));
      for (const { wireId, link } of paintStyles) {
        const fill = styleReference(change[wireId], unsupportedFill);
        if (fill && node?.[link] !== fill) throw unsupportedFill();
      }
      const reference = styleReference(change.styleIdForEffect, unsupportedEffect);
      if (reference && node?.effectStyleId !== reference) throw unsupportedEffect();
      validateEffectAliases(change.effects, node, graph);
      if (isWireGroup(change) && node?.type !== "GROUP") throw bad();
      if (!node || (!shapeTypes.has(node.type) &&
          !graph.closest(node.id, item => item.type === "BOOLEAN_OPERATION" || item.type === "GROUP"))) continue;
      if (change.vectorData?.vectorNetworkBlob !== undefined && !node.vectorNetwork) throw bad();
      for (const field of ["fillGeometry", "strokeGeometry"]) {
        if (change[field]?.length && change[field].length !== node[field].length) throw bad();
      }
    }
  } catch (error) {
    if (signal?.aborted) throw new TransferError("CANCELLED");
    if (error instanceof TransferError) throw error;
    throw bad();
  }
  const { graph, rootIds, dependencyPageIds } = fragment;
  const source = meta.fileKey === clipboardFileKey ? meta.portSource : null;
  const sourceDocId = typeof source?.doc === "string" ? source.doc : undefined;
  const sourcePageId = typeof source?.page === "string" ? source.page : undefined;
  // Translate the detached fragment once, before allocating IDs and recording Paste.
  let frameId;
  const sameDocument = sourceDocId === state.doc && !!sourcePageId;
  if (sameDocument) {
    // Recompute on every Paste. A single selected leaf targets its parent,
    // while a multi-selection targets the page.
    const sources = source.sources;
    const sourceIds = sourcePageId === state.page && Array.isArray(sources) && sources.length === rootIds.length
      ? sources.map(entry => typeof entry?.id === "string" ? entry.id : null) : [];
    const { requestedTarget: targetId, returningTo } = requestedPasteTarget({
      graph: destination, state: { currentPageId: state.page, selectedIds: new Set(state.selection) },
    }, sourceIds, null, false);
    const target = destination.getNode(targetId);
    // Keep the batch on the page if a root would lose its selection
    // inside a frame (sections, components or ordinary instances), and
    // never paste inside a placed icon frame.
    const frame = target?.parentId === state.page && plainFrame(target) &&
        !readPluginData(target.pluginData, OPEN_PENCIL_PLUGIN_DATA.icon) &&
        getNodeEditCapability(destination, targetId).editable &&
        rootIds.every(id => {
          const { type } = graph.getNode(id);
          return shapeTypes.has(type) || ["RECTANGLE", "FRAME", "GROUP", "TEXT", "BOOLEAN_OPERATION", "VECTOR"].includes(type);
        })
      ? target : undefined;
    frameId = placeFragment(fragment, viewport, frame, sources, returningTo === targetId, pasteInPlace);
  }
  const sharedStyles = new Map();
  const effectVariables = new Set();
  // Earlier clipboard payloads only carried effect styles.
  const originals = sameDocument && (source.sharedStyles ?? source.effectStyles);
  for (const [id, { styleType }] of wireStyles) {
    const style = graph.getSharedStyleNode(id, styleType);
    if (!style || !dependencyPageIds.includes(style.parentId))
      throw styleType === "FILL" ? unsupportedFill() : unsupportedEffect();
    const originalId = Array.isArray(originals) && originals[sharedStyles.size];
    const original = typeof originalId === "string" && destination.getSharedStyleNode(originalId, styleType);
    const props = localStyle(style, newSharedStyleId(), graph, effectVariables);
    if (props.fills) convertPaintColors(props.fills, graph.documentColorSpace, destination.documentColorSpace);
    if (props.effects) props.effects = mapEffectColors(props.effects,
      color => convertColor(color, graph.documentColorSpace, destination.documentColorSpace, "map"));
    sharedStyles.set(id, { props, original });
  }
  const nodes = [], seen = new Set();
  const pending = rootIds.map(id => [id, sourcePageId]).reverse();
  for (const id of [...dependencyPageIds].reverse()) {
    const { name, childIds: children } = graph.getNode(id);
    const childIds = children.filter(child => !wireStyles.has(graph.getNode(child).source.id));
    if (!childIds.length) continue;
    seen.add(id);
    nodes.push({ id, kind: "dependency-page", dependencyOnly: true, name, childIds, x: 0, y: 0 });
    for (let i = childIds.length - 1; i >= 0; i--) pending.push([childIds[i], id]);
  }
  while (pending.length) {
    const [id, parentId] = pending.pop();
    if (seen.has(id)) throw bad();
    seen.add(id);
    const node = graph.getNode(id);
    if (!node) throw bad();
    const { x, y, childIds, name, text } = node;
    const captured = capture(node, graph, effectVariables);
    convertPaintColors(captured.props.fills, graph.documentColorSpace, destination.documentColorSpace);
    convertPaintColors(captured.props.strokes, graph.documentColorSpace, destination.documentColorSpace);
    if (captured.props.effects) captured.props.effects = mapEffectColors(captured.props.effects,
      color => convertColor(color, graph.documentColorSpace, destination.documentColorSpace, "map"));
    for (const region of captured.props.vectorNetwork?.regions ?? [])
      convertPaintColors(region.fills, graph.documentColorSpace, destination.documentColorSpace);
    const dependencyIds = node.componentId ? [node.componentId] : undefined;
    nodes.push({ id, parentId, x, y, childIds, name, text, dependencyIds, ...captured });
    for (let i = childIds.length - 1; i >= 0; i--) pending.push([childIds[i], id]);
  }
  const effectResources = new Set();
  let shadowColors;
  for (const id of variableDependencies(graph, effectVariables).variables) {
    const variable = graph.variables.get(id);
    if (!localEffectVariable(variable, graph.variableCollections.get(variable.collectionId))) continue;
    effectResources.add(id);
    effectResources.add(variable.collectionId);
    if (variable.type === "COLOR" && graph.documentColorSpace !== destination.documentColorSpace) {
      shadowColors ??= new SceneGraph();
      shadowColors.addVariable({ ...variable });
    }
  }
  // Convert every mode (including literals inside expressions) before resolving the pasted effects.
  // Only the copied local definitions belong in this conversion, never live or library resources.
  if (shadowColors) convertColors(shadowColors,
    color => convertColor(color, graph.documentColorSpace, destination.documentColorSpace, "map"));
  const variableResources = graph.variables.size || graph.variableCollections.size ? {
    collections: [...graph.variableCollections.values()], effectResources,
    variables: [...graph.variables.values()].map(item => shadowColors?.variables.get(item.id) ?? item),
  } : undefined;
  return { sourcePageId, sourceDocId, nodes, variableResources, sharedStyles,
    [placementApplied]: sameDocument, [destinationFrame]: frameId };
}

export function editableImageFillIndex(graph, node, page) {
  if (!node || graph.pageOf(node.id) !== page || overrideTarget(graph, node) ||
      graph.closest(node.id, ancestor => ancestor.locked || ancestor.internalOnly || ancestor.isMask)) return;
  return visibleImageFillIndex(node.fills);
}

export function imageCropWindow(graph, node, index) {
  const fill = node.fills[index];
  const bytes = graph.images.get(fill.imageHash);
  const image = bytes && imageHeader(bytes);
  if (!image || node.width <= 0 || node.height <= 0) return;
  const transform = (fill.imageScaleMode === "CROP" && fill.imageTransform) ||
    coverImageTransform(node.width, node.height, image.width, image.height);
  const { m00: width, m01, m02: x, m10, m11: height, m12: y } = transform;
  if (m01 !== 0 || m10 !== 0 || width <= 0 || height <= 0 ||
      ![x, y, width, height].every(Number.isFinite)) return;
  return { x, y, width, height };
}

export function figTransferDocument({ graph, view, state, handleStore, signal, decodeImage, validateRaster, validatePage, pasteViewport,
  isWholeLayer }) {
  const { doc: id, page } = state;
  const issued = new Set();
  const ensureActive = () => {
    if (signal?.aborted || handleStore.disposed) throw new TransferError("CANCELLED");
  };
  const framing = node => pageContainers.has(node.type) && !isWholeLayer?.(node);
  // As the page validator does: only a section that does not stand alone needs a container first.
  const needsFramedPage = node => node.type === "SECTION" && !isWholeLayer?.(node);
  const validateRemove = ids => {
    ensureActive();
    const selected = new Set(ids);
    const roots = [];
    for (const id of ids) {
      const node = graph.getNode(id);
      if (!node || graph.pageOf(id) !== page || node.locked) throw unsupported();
      const parent = graph.getNode(node.parentId);
      if (!selected.has(parent?.id)) {
        if (node.type === "VECTOR" && (!getNodeEditCapability(graph, id).editable ||
            graph.closest(node.parentId, ancestor =>
              ancestor.locked || ancestor.internalOnly || ancestor.isMask || ancestor.type === "INSTANCE")))
          throw unsupported();
        if (parent?.id !== page && !containers.has(parent?.type) &&
            !(node.type === "GROUP" && parent?.type === "GROUP" &&
              !graph.closest(parent.id, ancestor => ancestor.locked || ancestor.internalOnly ||
                ancestor.isMask || ancestor.type === "INSTANCE"))) throw unsupported();
        roots.push(id);
      }
    }
    if (ids.some(id => graph.getNode(id).type === "COMPONENT")) {
      for (const node of graph.getAllNodes()) {
        if (selected.has(node.componentId) && !selected.has(node.id)) throw unsupported();
      }
    }
    const remaining = graph.getChildren(page).filter(node => !selected.has(node.id));
    if (!pageContainers.has(remaining[0]?.type) && remaining.some(needsFramedPage))
      throw unsupported();
    return roots;
  };
  const preservePageOrder = inserted => {
    const layers = graph.getChildren(page);
    if (pageContainers.has(layers[0]?.type)) return;
    const added = new Set(inserted);
    // A pasted frame leads a page that had none; otherwise move only what the validator requires.
    const lead = layers.find(layers.some(node => !added.has(node.id) && framing(node))
      ? node => added.has(node.id) && needsFramedPage(node) : framing);
    if (lead) graph.insertChildAt(lead.id, page, 0);
  };
  const transferNodes = () => {
    const nodes = [], queue = [...graph.getChildren(page)].reverse();
    while (queue.length) {
      const node = queue.pop();
      const item = { id: node.id, parentId: node.parentId, childIds: node.childIds,
        pageId: page, x: node.x, y: node.y, name: node.name, text: node.text };
      Object.defineProperty(item, "fills", { get: () => structuredClone(node.fills) });
      let captured;
      for (const field of ["kind", "type", "props", "assets", "claims"]) {
        Object.defineProperty(item, field, { enumerable: true,
          get: () => (captured ??= capture(node, graph))[field] });
      }
      nodes.push(item);
      const children = graph.getChildren(node.id);
      for (let i = children.length - 1; i >= 0; i--) queue.push(children[i]);
    }
    return nodes;
  };
  return {
    id,
    async encodeClipboard(nodes, { maxBytes }) {
      ensureActive();
      const scene = new SceneGraph();
      scene.documentColorSpace = graph.documentColorSpace;
      const [canvas] = scene.getPages();
      const selected = new Set(nodes.map(node => node.id));
      const strokeImages = new Set();
      let imageBytes = 0;
      const add = ({ id, x, y, type, props, assets, claims }, parent) => {
        for (const item of props.strokes ?? []) if (item.type === "IMAGE") strokeImages.add(item.imageHash);
        if (assets) for (const { name, bytes } of assets) {
          if (scene.images.has(name)) continue;
          checkSize(imageBytes += bytes.length, maxBytes);
          scene.images.set(name, bytes);
        }
        const copy = scene.createNode(type, parent, { ...props, x, y }, id);
        if (claims) for (const field of claims) setLayerOverride(scene, copy, field);
        return copy;
      };
      const roots = [];
      for (const node of nodes) {
        const parent = selected.has(node.parentId) ? node.parentId : canvas.id;
        const address = parseInstanceLayerId(node.id);
        if (address && !selected.has(address.owner)) throw unsupported();
        const copy = add(node, parent);
        if (parent === canvas.id) roots.push(copy);
      }
      const pending = [...scene.nodes.values()];
      for (let i = 0; i < pending.length; i++) {
        const componentId = pending[i].componentId;
        if (!componentId || scene.getNode(componentId)) continue;
        const component = graph.getNode(componentId);
        if (component?.type !== "COMPONENT") throw bad();
        if (graph.getNode(component.parentId)?.type === "COMPONENT_SET") throw unsupported();
        const subtree = [[component, canvas.id]];
        while (subtree.length) {
          const [node, parent] = subtree.pop();
          if (scene.getNode(node.id)) throw unsupported();
          pending.push(add({ id: node.id, x: node.x, y: node.y, ...capture(node, graph) }, parent));
          for (const child of graph.getChildren(node.id).reverse()) subtree.push([child, node.id]);
        }
      }
      if (decodeImage) for (const hash of strokeImages) {
        const bytes = scene.images.get(hash);
        try {
          await decodeImage(bytes, imageHeader(bytes).type);
        } catch {
          ensureActive();
          throw bad();
        }
        ensureActive();
      }
      const sharedStyles = copyTransferResources(graph, scene, scene.getAllNodes());
      const { sources, transforms } = clipboardPlacement(graph, roots.map(root => graph.getNode(root.id)));
      // Detached roots lose their ancestors. Bake the canvas transforms into
      // the Kiwi nodes so flipped and rotated sources match their source boxes.
      if (sources.some(Boolean))
        createClipboardPlacementActions({ graph: scene }).keepCanvasTransforms(roots.map(root => root.id), transforms);
      await initCodec();
      const html = await buildFigmaClipboardHTML(roots, scene);
      ensureActive();
      const { meta, binary } = decodeFigmaHtmlPayload(html, { maxBytes });
      const clipboard = wrapFigmaClipboardHtml({ meta: {
        ...meta, fileKey: clipboardFileKey, portSource: { doc: id, page, sources, sharedStyles },
      }, binary });
      checkSize(clipboard.length, maxBytes);
      await checkClipboardExpansion(binary, maxBytes, signal);
      ensureActive();
      return clipboard;
    },
    async sameClipboard(before, after) {
      const [previous, current] = await Promise.all([parseFigmaClipboard(before), parseFigmaClipboard(after)]);
      return previous !== null && current !== null && previous.assetType === current.assetType &&
        isEqual(previous.nodes, current.nodes) && isEqual(previous.blobs, current.blobs);
    },
    decodeClipboard: (envelope, options) => decodeClipboard(envelope, options, graph, state, pasteViewport),
    get nodes() { return transferNodes(); },
    nextId: () => graph.nextNodeId(issued),
    deriveId(id, allocated) {
      const address = parseInstanceLayerId(id);
      if (!address) return;
      const owner = allocated(address.owner), path = address.path.map(allocated);
      if (!owner || path.some(segment => !segment)) throw bad();
      const copy = instanceLayerId(owner, path);
      if (graph.isEntityIdTaken(copy)) throw bad();
      issued.add(copy);
      return copy;
    },
    async updateNode(id, { fills }, label, { signal: editSignal, mimeType } = {}) {
      ensureActive();
      const node = graph.getNode(id);
      const index = editableImageFillIndex(graph, node, page);
      if (index === undefined) throw unsupported();
      if (index < 0 || fills[index]?.type !== "IMAGE") throw bad();
      const { imageHandleId, imageDigest, editableLink, cropRect, ...fill } = fills[index];
      const bytes = imageHandleId === undefined ? graph.images.get(fill.imageHash) : handleStore.read(imageHandleId);
      const header = bytes && imageHeader(bytes);
      if (!header || (imageHandleId !== undefined && !fits(header.width, header.height)) ||
          (mimeType && mimeType !== header.type)) throw unsupported();
      if (imageHandleId !== undefined) fill.imageHash = computeImageHash(bytes);
      paint(fill);
      await decodeImage?.(bytes, header.type);
      await validateRaster?.(new Map([[id, { parent: page, type: "RECTANGLE", props: {
        width: node.width, height: node.height, fills: [fill],
      } }]]), new Map([[fill.imageHash, { bytes, header }]]));
      ensureActive();
      if (editSignal?.aborted) throw new TransferError("CANCELLED");
      let added = false;
      let group;
      try {
        group = view.recordTransfer(state, label, () => {
          if (!graph.images.has(fill.imageHash)) {
            graph.images.set(fill.imageHash, bytes);
            added = true;
          }
          const next = node.fills.slice();
          next[index] = fill;
          graph.updateNode(id, { fills: next });
          validatePage?.();
          return view.snapshot().selection;
        });
      } catch (error) {
        if (added) graph.images.delete(fill.imageHash);
        throw error;
      }
      if (imageHandleId !== undefined) handleStore.release(imageHandleId);
      return group;
    },
    async insertIcon({ name, point, fetchImpl, signal: fetchSignal }) {
      ensureActive();
      if (!Number.isFinite(point?.x) || !Number.isFinite(point?.y)) throw bad();
      const provider = createIconifyProvider({
        fetchCollection: () => fetchIconSet({ name, fetchImpl, signal: fetchSignal }),
      });
      const icon = (await provider.icons([name], iconSize)).get(name);
      ensureActive();
      if (!icon?.paths.length) throw new TransferError("FETCH_FAILED");
      return view.recordTransfer(state, "Insert icon", () => {
        const frame = placeIcon(graph, page, icon, { size: iconSize, color: BLACK,
          overrides: { x: Math.round(point.x - iconSize / 2), y: Math.round(point.y - iconSize / 2) } });
        validatePage?.();
        return [frame.id];
      });
    },
    async insertPhoto({ bytes, mimeType, name, point }) {
      ensureActive();
      if (!(bytes instanceof Uint8Array) || !Number.isFinite(point?.x) || !Number.isFinite(point?.y) ||
          typeof name !== "string" || !name || name.length > 120) throw bad();
      checkSize(bytes.byteLength, DEFAULT_MAX_PAYLOAD_BYTES);
      const header = imageHeader(bytes);
      if (!header || mimeType !== header.type || !fits(header.width, header.height)) throw unsupported();
      const asset = await handleStore.acquire(bytes, { mimeType, signal });
      try {
        return await this.commitBatch("Insert photo", [{
          id: this.nextId(), pageId: page, kind: "file", name, assets: [asset],
          x: Math.round(point.x - header.width / 2), y: Math.round(point.y - header.height / 2),
        }]);
      } catch (error) {
        handleStore.release(asset.handleId);
        throw error;
      }
    },
    async commitBatch(label, inserted, payload) {
      const images = new Map(), created = new Map(), roots = [], handles = [], claims = new Map();
      const styles = new Set();
      for (const node of inserted) {
        ensureActive();
        if (node.pageId !== page || !issued.has(node.id) || created.has(node.id) ||
            ![node.x, node.y].every(n => Number.isFinite(Math.fround(n)))) throw bad();
        if (node.kind === "dependency-page") {
          if (!node.dependencyOnly || node.parentId !== undefined || typeof node.name !== "string") throw bad();
          created.set(node.id, { parent: graph.rootId, type: "CANVAS",
            props: { name: node.name, internalOnly: true, width: 0, height: 0 } });
          continue;
        }
        const parent = node.parentId ?? page;
        const parentType = created.get(parent)?.type;
        if (parent !== page && !containers.has(parentType) &&
            !(parentType === "GROUP" && node.kind === "layer") &&
            !(parentType === "BOOLEAN_OPERATION" && node.kind === "layer" && booleanOperand(node.type)) &&
            !(parentType === "CANVAS" && node.type === "COMPONENT")) throw bad();
        if (parent === page) roots.push(node.id);
        const file = node.kind === "file" && node.assets?.length === 1 && node.assets[0];
        const svgFile = file && (file.mimeType === "image/svg+xml" || /\.svg$/i.test(node.name));
        if (node.kind === "svg" || svgFile) {
          if (parent !== page || (node.kind === "svg" && node.assets?.length)) throw bad();
          const source = svgFile ? new TextDecoder().decode(handleStore.read(file.handleId)) : node.svg;
          await loadSVGStyles();
          ensureActive();
          const scene = new SceneGraph();
          scene.documentColorSpace = graph.documentColorSpace;
          const root = createSVGNodes(scene, scene.getPages()[0].id, source, {
            name: svgFile && node.name ? filename(node.name) : undefined,
          });
          if (!root) throw bad();
          const ids = new Map([[root.id, node.id]]);
          const add = ({ id, parentId, childIds, type, ...props }, root = false) => {
            const placedId = root ? node.id : graph.nextNodeId(issued);
            ids.set(id, placedId);
            created.set(placedId, { type, parent: root ? page : ids.get(parentId),
              props: root ? { ...props, x: node.x, y: node.y } : props });
          };
          add(root, true);
          for (const { node: child } of scene.flattenTree(root.id)) add(child);
          if (svgFile) handles.push(file.handleId);
          continue;
        }
        const imageHashes = new Map();
        for (const asset of node.assets ?? []) {
          const bytes = handleStore.read(asset.handleId);
          const header = imageHeader(bytes);
          if (!header || !fits(header.width, header.height)) throw unsupported();
          const hash = computeImageHash(bytes);
          if (!images.has(hash)) {
            await decodeImage?.(bytes, header.type);
            images.set(hash, { bytes, header });
          }
          imageHashes.set(asset.name, hash);
          handles.push(asset.handleId);
        }
        let type, props;
        if (node.kind === "layer") {
          type = node.type;
          props = layer({ ...node.props, type });
          if (!payload?.variableResources && bindingFields.some(field => Object.keys(props[field] ?? {}).length))
            throw bad();
          if (node.claims !== undefined) {
            const address = parseInstanceLayerId(node.id);
            if (type !== "TEXT" || !Array.isArray(node.claims) ||
                node.claims.some(field => !textClaims.has(field)) || !address ||
                created.get(address.owner)?.type !== "INSTANCE") throw bad();
            claims.set(node.id, node.claims);
          }
          if (type === "INSTANCE") {
            if (node.dependencyIds?.length !== 1) throw bad();
            [props.componentId] = node.dependencyIds;
          }
          for (const item of imagePaints(props)) {
            item.imageHash = imageHashes.get(item.imageHash);
            if (!item.imageHash) throw bad();
          }
        } else if (node.kind === "text" && typeof node.text === "string") {
          type = "TEXT";
          props = { name: node.text.slice(0, 64), text: node.text, fontSize: 16,
            width: 240, height: 48 };
        } else if ((node.kind === "image" || node.kind === "file") && imageHashes.size === 1) {
          type = "RECTANGLE";
          const [imageHash] = imageHashes.values();
          const { width, height } = images.get(imageHash).header;
          props = { name: node.name || "Image", width, height,
            fills: [{ type: "IMAGE", imageHash, imageScaleMode: "FILL",
              color: { r: 0, g: 0, b: 0, a: 0 }, opacity: 1, visible: true }] };
        } else throw unsupported();
        created.set(node.id, { parent, type, props: { ...props, x: node.x, y: node.y } });
      }
      const frame = payload?.[destinationFrame];
      const resources = payload?.variableResources && planVariables(
        graph, payload.variableResources, payload.sourceDocId === id, issued, frame ?? page);
      const definitions = new Map();
      function resolveStyle(id, type) {
        const entry = payload?.sharedStyles?.get(id);
        if (entry?.props.sharedStyleType !== type) throw type === "FILL" ? unsupportedFill() : unsupportedEffect();
        if (definitions.has(id)) return definitions.get(id);
        const saved = { ...entry.props };
        resources?.remap(saved, false);
        const live = reusableStyle(entry.original, saved, graph);
        if (!live) styles.add(saved);
        definitions.set(id, live ?? saved);
        return live ?? saved;
      }
      for (const { type, props, parent } of created.values()) {
        if (type === "INSTANCE" && created.get(props.componentId)?.type !== "COMPONENT") throw bad();
        resources?.remap(props, parent === page);
        for (const { link, kind } of paintStyles) {
          if (props[link] == null) continue;
          const style = resolveStyle(props[link], "FILL");
          Object.assign(props, sharedStylePatch(graph, kind, props, style.source.id, style));
        }
        if (props.effectStyleId == null) continue;
        const style = resolveStyle(props.effectStyleId, "EFFECT");
        props.effectStyleId = style.source.id;
        props.effects = structuredClone(style.effects);
        for (const key of ["boundVariables", "variableBindingScales"]) {
          const bindings = { ...props[key] };
          for (const field of Object.keys(bindings)) if (field.startsWith("effects/")) delete bindings[field];
          props[key] = { ...bindings, ...style[key] };
        }
      }
      await validateRaster?.(created, images, resources, frame);
      ensureActive();
      const addedImages = [];
      try {
        const group = view.recordTransfer(state, label, () => {
          for (const style of styles) graph.createNode("RECTANGLE", internalCanvas(graph).id, style);
          for (const collection of resources?.collections ?? []) graph.addCollection(collection);
          for (const variable of resources?.variables ?? []) graph.addVariable(variable);
          for (const [hash, { bytes }] of images) if (!graph.images.has(hash)) {
            graph.images.set(hash, bytes);
            addedImages.push(hash);
          }
          for (const [id, { type, parent, props }] of created) {
            const node = graph.createNode(type, parent === page && frame ? frame : parent, props, id);
            if (props.effects && props.boundVariables) {
              // A live edit or another inherited mode can overflow a scaled effect length.
              validateEffectBindings(node, graph);
              const { effects } = resolvedEffectBindings(graph, node);
              if (effects) graph.updateNode(id, { effects });
            }
          }
          for (const [id, fields] of claims) {
            const node = graph.getNode(id);
            for (const field of fields) setLayerOverride(graph, node, field);
          }
          if (!frame) preservePageOrder(roots);
          validatePage?.();
          return roots;
        });
        for (const handle of handles) handleStore.release(handle);
        return group;
      } catch (error) {
        for (const hash of addedImages) graph.images.delete(hash);
        throw error;
      }
    },
    validateRemove,
    removeBatch(label, ids) {
      const roots = validateRemove(ids);
      return view.recordTransfer(state, label, () => {
        for (const id of roots) graph.deleteNode(id);
        validatePage?.();
        return [];
      });
    },
  };
}
