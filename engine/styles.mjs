// Shared styles for the document session. Applying and detaching follow the
// reference editor's style picker. Creating and updating, which it offers only
// to plugins, go through pinned Core's plugin API.
import { collectNodeFontFaceRefs, fontManager } from "@open-pencil/core/text";
import { FigmaAPI } from "@open-pencil/core/figma-api";
import { createDefaultSourceMetadata } from "@open-pencil/scene-graph/node-defaults";
import {
  internalCanvas, newSharedStyleId, sharedStyleDetachPatch, sharedStylePatch,
  sharedStyleRefKey, sharedStyleTypeForKind,
} from "@open-pencil/scene-graph/shared-styles";
import { shaderOfEffect, shaderOfPaint } from "@open-pencil/scene-graph/shaders";
import { isEqual } from "es-toolkit/predicate";
import { bindingVariableError, textBindingType, writeProperties } from "./variables.mjs";

export const styleEdits = new Set(["styleCreate", "styleUpdate", "styleApply", "styleBinding"]);

const framed = new Set(["FRAME", "COMPONENT", "COMPONENT_SET", "INSTANCE"]);
const supports = {
  fill: node => node.type !== "CANVAS",
  stroke: node => node.type !== "CANVAS",
  effect: node => node.type !== "CANVAS",
  grid: node => framed.has(node.type),
  text: node => node.type === "TEXT",
};
// The kind whose values a new or updated style of each type takes from a layer.
const sources = { FILL: "fill", TEXT: "text", EFFECT: "effect", GRID: "grid" };
const textProperties = [
  "fontName", "fontSize", "lineHeight", "letterSpacing", "textCase", "textDecoration",
  "textDecorationStyle", "textDecorationOffset", "textDecorationThickness",
  "textDecorationColor", "textDecorationSkipInk", "leadingTrim", "paragraphSpacing",
  "paragraphIndent", "listSpacing", "hangingList",
];
const properties = { FILL: ["fills"], TEXT: textProperties, EFFECT: ["effects"], GRID: ["layoutGrids"] };
const methods = { FILL: "Paint", TEXT: "Text", EFFECT: "Effect", GRID: "Grid" };
const written = { FILL: "paints" };

const validName = name => typeof name === "string" && name.trim().length > 0 &&
  name.isWellFormed() && !name.includes("\0");

const styleNode = (graph, styleId) => [...graph.getAllNodes()]
  .find(node => node.sharedStyleType !== null && node.source.id === styleId);

// Core would drop the path and glyphs of path text it restyles.
const lettersPath = (graph, styleId) => [...graph.getAllNodes()].some(node =>
  node.textPathData && (node.textStyleId === styleId ||
    node.styleRuns.some(run => run.style.textStyleId === styleId)));

// The values a layer offers a style, as the plugin API reads them. Text whose
// characters differ has no single value to give.
function offered(graph, id, type) {
  const layer = new FigmaAPI(graph).getNodeById(id);
  const values = properties[type].map(name => [name, layer[name]]);
  return values.some(([, value]) => typeof value === "symbol") ? null : values;
}

// Core's plugin API writes a text's values only once its faces are loaded.
const loaded = node => collectNodeFontFaceRefs(node)
  .every(face => fontManager.isStyleLoaded(face.family, face.style));

// Core's style setters take no shader paint.
const shaderPaint = node => node.fills.some(fill =>
  (fill.type === "CUSTOM" && fill.customEffectAssetRef) || shaderOfPaint(node, fill));

function sourceError(graph, id, type, onPage) {
  if (!onPage(id)) return "unknown-layer";
  if (!supports[sources[type]](graph.getNode(id))) return "unknown-field";
  if (type === "TEXT" && !loaded(graph.getNode(id))) return "unloaded-font";
  const layer = graph.getNode(id);
  if (type === "FILL" && shaderPaint(layer)) return "invalid";
  // Core leaves a Figma shader effect out of what it reads, and a style keeps no preset.
  if (type === "EFFECT" && layer.effects.some(effect => effect.type === "SHADER")) return "invalid";
  return offered(graph, id, type) ? null : "invalid";
}

export function styleError(graph, intent, onPage) {
  const { kind, id, styleKind, styleType, styleId, name } = intent;
  if (kind === "styleBinding") {
    const style = styleNode(graph, styleId);
    if (!style) return "unknown-style";
    if (style.sharedStyleType !== "TEXT") return "type";
    const type = textBindingType(intent.field);
    if (!type) return "unknown-field";
    if (lettersPath(graph, styleId)) return "invalid";
    return intent.variableId === null ? null : bindingVariableError(graph, intent.variableId, [type]);
  }
  if (kind === "styleCreate") {
    if (!Object.hasOwn(sources, styleType) || !validName(name)) return "invalid";
    return sourceError(graph, id, styleType, onPage);
  }
  if (kind === "styleUpdate") {
    const style = styleNode(graph, styleId);
    if (!style) return "unknown-style";
    if (name === undefined ? id === undefined : !validName(name)) return "invalid";
    if (id === undefined) return null;
    if (style.sharedStyleType === "TEXT") {
      if (lettersPath(graph, styleId)) return "invalid";
      if (!loaded(style)) return "unloaded-font";
    }
    return sourceError(graph, id, style.sharedStyleType, onPage);
  }
  if (!onPage(id)) return "unknown-layer";
  if (!Object.hasOwn(supports, styleKind)) return "invalid";
  const node = graph.getNode(id);
  if (!supports[styleKind](node)) return "unknown-field";
  // A layer lets go of its style even after the style is gone.
  if (styleId === null) return null;
  const style = styleNode(graph, styleId);
  if (!style) return "unknown-style";
  if (style.sharedStyleType !== sharedStyleTypeForKind(styleKind)) return "type";
  // Applying copies a style's values and not the presets that draw its own shaders.
  if (style.fills.some(fill => shaderOfPaint(style, fill)) ||
    style.effects.some(effect => shaderOfEffect(style, effect))) return "invalid";
  return styleKind === "text" && node.textPathData ? "invalid" : null;
}

function applyPatch(graph, { id, styleKind, styleId }) {
  if (styleId === null) return sharedStyleDetachPatch(styleKind);
  return sharedStylePatch(graph, styleKind, graph.getNode(id), styleId, styleNode(graph, styleId));
}

export function unchangedStyle(graph, intent) {
  if (intent.kind === "styleBinding") {
    const { styleId, field, variableId } = intent;
    const { boundVariables } = styleNode(graph, styleId);
    return (boundVariables[field] ?? null) === variableId;
  }
  const node = graph.getNode(intent.id);
  if (intent.kind === "styleApply") {
    if (intent.styleId === null) return !node[sharedStyleRefKey(intent.styleKind)];
    return Object.entries(applyPatch(graph, intent)).every(([field, value]) => isEqual(node[field], value));
  }
  return intent.kind === "styleUpdate" && intent.id === undefined &&
    styleNode(graph, intent.styleId).name === intent.name.trim();
}

// One Core transaction: the style, everything that uses it, and their layout.
function write(editor, page, styleId, { name, from }) {
  const node = styleNode(editor.graph, styleId);
  // Core sets an underline's own look only on underlined characters; a .fig text style holds "Ag".
  if (from !== undefined && node.sharedStyleType === "TEXT" && !node.text) editor.updateNodeWithUndo(node.id, { text: "Ag" });
  writeProperties(editor, page, "style", figma => {
    const style = figma.getStyleById(styleId);
    if (name !== undefined) style.name = name.trim();
    if (from === undefined) return;
    const type = node.sharedStyleType;
    for (const [property, value] of offered(editor.graph, from, type)) {
      // Writing an unchanged value would let go of a variable the style binds.
      if (!isEqual(style[written[type] ?? property], value)) style[written[type] ?? property] = value;
    }
  });
}

// Returns the new style's ID for `styleCreate`.
export function editStyle(editor, history, page, intent) {
  const { kind, id, styleType, styleId, name } = intent;
  const { graph } = editor;
  if (kind === "styleBinding") {
    const { field, variableId } = intent;
    const label = variableId === null ? "Unbind style variable" : "Bind style variable";
    history.runBatch(label, () => writeProperties(editor, page, "text style binding", figma =>
      figma.getStyleById(styleId).setBoundVariable(field, variableId === null ? null : { id: variableId })));
    return;
  }
  if (kind === "styleApply") {
    const verb = styleId === null ? "Detach" : "Apply";
    editor.updateNodeWithUndo(id, applyPatch(graph, intent), `${verb} ${intent.styleKind} style`);
    return;
  }
  if (kind === "styleUpdate") {
    history.runBatch("Update style", () => write(editor, page, styleId, { name, from: id }));
    return;
  }
  const created = newSharedStyleId();
  const canvas = internalCanvas(graph).id;
  history.runBatch(`Create ${methods[styleType].toLowerCase()} style`, () => {
    const node = editor.createShape(styleType === "TEXT" ? "TEXT" : "RECTANGLE", 0, 0, 100, 100, canvas, name.trim());
    editor.updateNodeWithUndo(node, {
      sharedStyleType: styleType, internalOnly: true, effects: [], layoutGrids: [],
      ...(styleType === "TEXT" ? { fontSize: 12 } : { fills: [] }),
      source: { ...createDefaultSourceMetadata(), id: created },
    });
    write(editor, page, created, { from: id });
  });
  return created;
}
