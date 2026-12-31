// Mode selection and typed variable values for the document session, with
// pinned Core's resolution and the reference editor's choice of targets.
import { createEditor, executeAtomicTool } from "@open-pencil/core";
import { FigmaAPI } from "@open-pencil/core/figma-api";
import { extractExportGraph } from "@open-pencil/core/io";
import { defaultTokenImportOptions, planTokenImport, readDesignTokens } from "@open-pencil/core/io/formats/design-tokens";
import { collectNodeFontFaceRefs, fontManager } from "@open-pencil/core/text";
import { collectionVariables, cssFormulaSource, cssNameCodeSyntax, explicitCSSName, tokenNumberToCSS, variableCSSNames, variableUnit } from "@open-pencil/dom-css/export";
import { rangeBindingChanges } from "../node_modules/@open-pencil/core/dist/figma-api/text/bindings.js";
import { rangePaintBindingRuns } from "../node_modules/@open-pencil/core/dist/text/character/bindings.js";
import { characterStyles, styleRunsWithPatch } from "../node_modules/@open-pencil/core/dist/text/character/style.js";
import { isLibraryCollection, isLibraryVariable, TEXT_BINDABLE_FIELDS, TOKEN_UNITS, VARIABLE_TYPES } from "@open-pencil/scene-graph";
import { TEXT_SHAPING_FIELDS } from "@open-pencil/scene-graph/fields";
import { TEXT_PARAGRAPH_SPACING_FIELDS } from "@open-pencil/scene-graph/text";
import {
  defaultVariableValue, easingSchema, effectBindableProperties, effectBindingTarget, everyVariableIdOf, formulaTypeOf,
  effectBindingVariableType, formatVariableFormula, formulaTokenName, formulaTokens, getNodeExplicitVariableModeId,
  isFormulaOperation, isNumericVariableBindingField, mapVariableValueReferences, paintBindingTarget,
  parseVariableFormula, tokenExpressionForValue,
  resolveVariableInModes, TEXT_CONTENT_VARIABLE_TYPES, variableColorExpressionSchema,
  variableFormulaSchema, VariableFormulaError, variableValueReferences, VISIBILITY_VARIABLE_TYPES,
} from "@open-pencil/scene-graph/variables";
import { omit } from "es-toolkit/object";
import { isEqual } from "es-toolkit/predicate";
import * as v from "valibot";

export function preserveRenderVariableModes(source, scene, node) {
  const modes = Object.fromEntries([...scene.variableCollections.keys()].flatMap(collectionId => {
    const modeId = getNodeExplicitVariableModeId(source, node.id, collectionId);
    return modeId === null ? [] : [[collectionId, modeId]];
  }));
  node.variableModes = { ...node.variableModes, ...modes };
}

const channels = ["r", "g", "b", "a"];
const scopesByType = new Map([
  ["COLOR", ["ALL_FILLS", "FRAME_FILL", "SHAPE_FILL", "TEXT_FILL", "STROKE", "EFFECT_COLOR"]],
  ["FLOAT", ["CORNER_RADIUS", "WIDTH_HEIGHT", "GAP", "STROKE_FLOAT", "OPACITY", "EFFECT_FLOAT",
    "FONT_STYLE", "FONT_SIZE", "LINE_HEIGHT", "LETTER_SPACING", "PARAGRAPH_SPACING", "PARAGRAPH_INDENT"]],
  ["STRING", ["TEXT_CONTENT", "FONT_FAMILY", "FONT_STYLE"]],
]);
const number = value => typeof value === "number" && Number.isFinite(value) && Number.isFinite(Math.fround(value));
// The FIG writer refuses a null character and would not keep a lone surrogate.
const text = value => value.isWellFormed() && !value.includes("\0");
const storable = node => typeof node === "string" ? text(node) : !node.operands || node.operands.every(storable);
const color = value => !!value && typeof value === "object" && channels.every(key => number(value[key]));
const literals = {
  FLOAT: value => number(value) ? { value } : null,
  TIMING: value => number(value) ? { value } : null,
  BOOLEAN: value => typeof value === "boolean" ? { value } : null,
  STRING: value => typeof value === "string" && text(value) ? { value } : null,
  COLOR: value => color(value) ? { value: Object.fromEntries(channels.map(key => [key, value[key]])) } : null,
  EASING: value => {
    const parsed = v.safeParse(easingSchema, value);
    return parsed.success ? { value: parsed.output } : null;
  },
};

// Whether a layer or page belongs to the page the view shows.
export function onPage(graph, page, id) {
  const seen = new Set();
  let node = graph.getNode(id);
  while (node && !node.internalOnly && !seen.has(node.id)) {
    if (node.id === page) return true;
    seen.add(node.id);
    node = graph.getNode(node.parentId);
  }
  return false;
}

// A variable edit, and its undo, lays bound layers out again. Without a text
// measurer that would commit estimated sizes for text that sizes itself.
export function needsTextMeasurer(graph) {
  for (const node of graph.getAllNodes())
    if (node.type === "TEXT" && node.textAutoResize !== "NONE") return true;
  return false;
}

export function modeError(graph, page, { id, collectionId, modeId }) {
  if (!onPage(graph, page, id)) return "unknown-layer";
  const collection = graph.variableCollections.get(collectionId);
  if (modeId === null)
    return Object.hasOwn(graph.getNode(id).variableModes, collectionId) || collection ? null : "unknown-collection";
  if (!collection || collection.deleted) return "unknown-collection";
  return collection.modes.some(mode => mode.modeId === modeId) ? null : "unknown-mode";
}

export function setMode(editor, history, { id, collectionId, modeId }) {
  const { variableModes } = editor.graph.getNode(id);
  const others = omit(variableModes, [collectionId]);
  const label = modeId === null ? "Remove variable mode" : "Apply variable mode";
  history.runBatch(label, () => editor.updateNodeWithUndo(
    id, { variableModes: modeId === null ? others : { ...others, [collectionId]: modeId } }, label));
}

function pointsAt(graph, from, target, seen = new Set()) {
  if (from === target) return true;
  if (seen.has(from)) return false;
  seen.add(from);
  return Object.values(graph.variables.get(from)?.valuesByMode ?? {}).some(value =>
    variableValueReferences(value).some(id => pointsAt(graph, id, target, seen)));
}

// The definition to store, or why it cannot be stored. References must be
// live, fit their place and never lead back to the edited variable.
export function variableDefinition(graph, { id, modeId, value }) {
  const live = new Map(graph.getLiveVariables().map(variable => [variable.id, variable]));
  const variable = live.get(id);
  if (!variable) return { reason: "unknown-variable" };
  const collection = graph.variableCollections.get(variable.collectionId);
  if (!collection?.modes.some(mode => mode.modeId === modeId)) return { reason: "unknown-mode" };
  if (variable.key && isLibraryCollection(collection)) return { reason: "read-only" };
  if (value && Object.hasOwn(value, "cssSource")) {
    if (variable.type !== "FLOAT" || typeof value.cssSource !== "string" || !text(value.cssSource))
      return { reason: "invalid" };
    return { cssSource: value.cssSource.trim() };
  }
  if (typeof value?.formulaSource === "string") {
    try {
      ({ value } = parseVariableFormula(graph, id, modeId, value.formulaSource));
    } catch (error) {
      if (!(error instanceof VariableFormulaError)) throw error;
      return { reason: error.code ?? "invalid" };
    }
  }
  const refer = (target, types) => !live.has(target) ? "missing-variable"
    : !types.includes(live.get(target).type) ? "type"
    : pointsAt(graph, target, id) ? "cycle" : null;
  const stored = (result, references) => {
    for (const [target, types] of references) {
      const reason = refer(target, types);
      if (reason) return { reason };
    }
    return { value: result };
  };
  if (value && typeof value === "object" && typeof value.aliasId === "string")
    return stored({ aliasId: value.aliasId }, [[value.aliasId, [variable.type]]]);
  if (value?.expression === "COMPOSE_COLOR") {
    const parsed = v.safeParse(variableColorExpressionSchema, value);
    if (!parsed.success || variable.type !== "COLOR") return { reason: "invalid" };
    const { color: base, opacity } = parsed.output;
    return stored(parsed.output, [
      ...("aliasId" in base ? [[base.aliasId, ["COLOR"]]] : []),
      ...(typeof opacity === "object" ? [[opacity.aliasId, ["FLOAT"]]] : []),
    ]);
  }
  if (value?.expression === "FORMULA") {
    const parsed = v.safeParse(variableFormulaSchema, value);
    if (!parsed.success || !isFormulaOperation(parsed.output.value) || !storable(parsed.output.value))
      return { reason: "invalid" };
    if (parsed.output.type !== variable.type) return { reason: "type" };
    const mixed = ["FLOAT", "BOOLEAN", "STRING", ...(variable.type === "COLOR" ? ["COLOR"] : [])];
    const result = stored(parsed.output,
      variableValueReferences(parsed.output).map(target => [target, mixed]));
    if (result.reason) return result;
    // As parseVariableFormula does, check the draft in the other collections' defaults.
    const draft = resolve(graph, id, other => other === collection.id
      ? modeId : graph.variableCollections.get(other)?.defaultModeId ?? "", new Map([[id, parsed.output]]));
    return draft.unresolved ? { reason: draft.unresolved.code } : result;
  }
  return literals[variable.type]?.(value) ?? { reason: "invalid" };
}

// The inspector and stylesheet assign duplicate CSS names in collection order.
// Core's setVariableCSS assigns them in insertion order, which can differ after a move.
function setReferencedCSS(editor, { id, modeId }, css) {
  const { graph } = editor;
  const variable = graph.variables.get(id);
  const names = variableCSSNames(collectionVariables(graph));
  const live = graph.getLiveVariables();
  const coreNames = variableCSSNames(live);
  if (live.every(other => names.get(other.id) === coreNames.get(other.id))) {
    editor.setVariableCSS(id, modeId, css);
    return;
  }
  const byName = new Map(live.map(other => [names.get(other.id), other]));
  const source = cssFormulaSource(css, variableUnit(variable), name => byName.get(name));
  let formula;
  if (source) {
    try {
      formula = parseVariableFormula(graph, id, modeId, source).value;
    } catch (error) {
      // Like Core's tokenCSSValue, retain CSS when the formula cannot be evaluated.
      if (!(error instanceof VariableFormulaError)) throw error;
    }
  }
  editor.undo.runBatch("Update variable value", () => {
    if (formula !== undefined) {
      if (variable.expressions?.[modeId]) editor.setVariableCSS(id, modeId, "");
      editor.updateVariableValue(id, modeId, formula);
    } else {
      const expression = tokenExpressionForValue({ css }, variable.valuesByMode[modeId]);
      editor.updateVariableToken(id, { expressions: { ...variable.expressions, [modeId]: expression } });
    }
  });
}

export function setValue(editor, intent) {
  const { cssSource, value } = variableDefinition(editor.graph, intent);
  if (cssSource?.includes("var(")) setReferencedCSS(editor, intent, cssSource);
  else if (cssSource !== undefined) editor.setVariableCSS(intent.id, intent.modeId, cssSource);
  else editor.updateVariableValue(intent.id, intent.modeId, value);
}

export function remapVariableValue(value, ids) {
  if (value == null || typeof value.cssSource === "string") return value;
  const mapped = id => ids.get(id) ?? id;
  const source = value?.formulaSource;
  if (typeof source !== "string") return mapVariableValueReferences(value, mapped);
  let next = source;
  for (const token of formulaTokens(source).reverse()) {
    if (token.kind !== "reference") continue;
    const name = formulaTokenName(token);
    if (name.startsWith("#") && ids.has(name.slice(1)))
      next = next.slice(0, token.from) + "{#" + mapped(name.slice(1)) + "}" + next.slice(token.to);
  }
  return { formulaSource: next };
}

export function validDesignTokenFiles(files) {
  if (!Array.isArray(files) || files.length === 0) return false;
  for (const file of files)
    if (!file || typeof file !== "object" || Array.isArray(file) ||
        typeof file.path !== "string" || typeof file.text !== "string") return false;
  return true;
}

export function planDesignTokens(graph, files) {
  const bundle = readDesignTokens(files);
  const plan = planTokenImport(graph, bundle, defaultTokenImportOptions(graph, bundle));
  return { plan, issues: bundle.issues };
}

export function importedTokenIds(graph, result) {
  return [
    result.collectionIds,
    result.variableIds,
    result.styleNodeIds,
    result.styleNodeIds.map(id => graph.getNode(id).source.id),
    ...result.collectionIds.map(id => graph.variableCollections.get(id).modes.map(mode => mode.modeId)),
  ];
}

export function losesPathLettering(graph, intent, page) {
  const lettering = [...graph.getAllNodes()].filter(node => node.textPathData);
  if (!lettering.length) return false;
  // Rehearse Core's edit off the live graph so its binding, layout and
  // instance rules make the same decision without touching the saved lettering.
  const { graph: draft } = extractExportGraph(graph, { scope: "document" });
  draft.variables = structuredClone(graph.variables);
  draft.variableCollections = structuredClone(graph.variableCollections);
  const editor = createEditor({ graph: draft });
  try {
    editor.state.currentPageId = page;
    if (intent.kind === "variableValue") setValue(editor, intent);
    else if (intent.kind === "variableRemove") editor.removeVariable(intent.variableId);
    else if (intent.kind === "designTokensImport") editor.importDesignTokens(intent.plan);
    else setMode(editor, editor.undo, intent);
    editor.flushComponentSync();
    return lettering.some(node => {
      const changed = draft.getNode(node.id);
      return !isEqual(changed?.textPathData, node.textPathData) ||
        !isEqual(changed?.derivedTextGlyphs, node.derivedTextGlyphs);
    });
  } finally {
    editor.dispose();
  }
}

// The variable types a binding field takes. A paint or effect the field names must be on the layer.
function bindingTypes(node, field) {
  if (isNumericVariableBindingField(field)) return ["FLOAT"];
  if (field === "text") return TEXT_CONTENT_VARIABLE_TYPES;
  if (field === "fontFamily") return ["STRING"];
  if (field === "visible") return VISIBILITY_VARIABLE_TYPES;
  const paint = paintBindingTarget(field);
  if (paint) return node[paint.list][paint.index] && ["COLOR"];
  const effect = effectBindingTarget(field);
  const type = effect && node.effects[effect.index]?.type;
  return type && effectBindableProperties(type).includes(effect.property)
    ? [effectBindingVariableType(effect.property)] : undefined;
}

const workspaceBindingFields = [
  "fills/0/color", "strokes/0/color", "opacity", "cornerRadius",
  "width", "height", "itemSpacing", "text", "fontSize", "visible",
];

function applicableBindingField(node, field) {
  if (field === "fills/0/color") return node.fills.length > 0;
  if (field === "strokes/0/color") return node.strokes.length > 0;
  if (field === "cornerRadius") return !["TEXT", "LINE", "GROUP", "SLICE", "CONNECTOR"].includes(node.type);
  if (field === "itemSpacing") return node.layoutMode === "HORIZONTAL" || node.layoutMode === "VERTICAL";
  if (field === "text" || field === "fontSize") return node.type === "TEXT";
  return true;
}

export function layerVariableBindings(graph, node) {
  if (!node || node.internalOnly || node.type === "CANVAS") return [];
  return bindingChoices(graph, node, workspaceBindingFields, field => {
    const canBind = applicableBindingField(node, field) && !(node.textPathData && TEXT_SHAPING_FIELDS.includes(field));
    return canBind ? bindingTypes(node, field) : undefined;
  });
}

export function textStyleBindings(graph, style) {
  return bindingChoices(graph, style, TEXT_BINDABLE_FIELDS, field => [textBindingType(field)]);
}

function bindingChoices(graph, node, fields, typesForField) {
  const collections = new Map(graph.getLiveCollections().map(collection => [collection.id, collection.name]));
  const live = graph.getLiveVariables();
  const bindings = [];
  for (const field of fields) {
    const boundVariableId = node.boundVariables[field] ?? null;
    const types = typesForField(field);
    const variables = types ? live
      .filter(variable => types.includes(variable.type))
      .map(({ id, name, collectionId }) => ({ id, name, collectionName: collections.get(collectionId) ?? "" })) : [];
    // Characters can hold a binding the layer does not, even to a deleted variable.
    if (variables.length || boundVariableId !== null ||
        (!node.internalOnly && node.styleRuns?.some(run => run.style.boundVariables?.[field] !== undefined)))
      bindings.push({ field, boundVariableId, variables });
  }
  return bindings;
}

const hasEditableValues = (graph, variable) => Object.hasOwn(literals, variable.type) &&
  graph.variableCollections.get(variable.collectionId)?.modes.length;

export function documentVariableCatalog(graph) {
  return graph.getLiveVariables().filter(variable => hasEditableValues(graph, variable))
    .map(({ id, name, type, collectionId }) => ({
      id, name, type, collectionName: graph.variableCollections.get(collectionId).name,
    }));
}

export function documentVariableValue(graph, id) {
  const live = new Map(graph.getLiveVariables().map(variable => [variable.id, variable]));
  const variable = live.get(id);
  if (!variable || !hasEditableValues(graph, variable)) return;
  const names = variableCSSNames(collectionVariables(graph));
  const projected = projectVariableValue(graph, variable, live);
  if (variable.type === "FLOAT") {
    // TokenInspector accepts references to other live numbers by their stylesheet names.
    projected.cssReferences = [];
    for (const candidate of live.values()) {
      const name = names.get(candidate.id);
      if (candidate.id === id || candidate.type !== "FLOAT" || !name) continue;
      const number = graph.resolveNumberVariable(candidate.id);
      const css = number === undefined ? "—" : tokenNumberToCSS(number, variableUnit(candidate));
      projected.cssReferences.push(["--" + name, css, candidate.id]);
    }
    for (const mode of projected.modes) mode.css = variable.expressions?.[mode.id]?.css ?? "";
  }
  return {
    ...projected,
    cssName: explicitCSSName(variable) ?? "",
    cssPlaceholder: names.get(id) ?? id,
  };
}

// The variables a layer's fields are bound to and, after them, the ones their values refer to.
export function layerVariableValues(graph, node, bindings = layerVariableBindings(graph, node)) {
  const live = new Map(graph.getLiveVariables().map(variable => [variable.id, variable]));
  // In the binding menu's order, then fields it does not offer.
  const ids = new Set([...bindings.map(binding => binding.boundVariableId),
    ...Object.values(node.boundVariables)]);
  const values = [];
  // A set visits the references added while it is being walked.
  for (const id of ids) {
    const variable = live.get(id);
    if (!variable) continue;
    for (const value of Object.values(variable.valuesByMode))
      for (const target of variableValueReferences(value)) ids.add(target);
    if (hasEditableValues(graph, variable)) values.push(projectVariableValue(graph, variable, live));
  }
  return values;
}

function projectVariableValue(graph, variable, live) {
  const { id } = variable;
  const collection = graph.variableCollections.get(variable.collectionId);
  const libraryCollection = isLibraryCollection(collection);
  const readOnly = Boolean(variable.key) && libraryCollection;
  let targets;
  return {
    id, name: variable.name, type: variable.type, collectionName: collection.name,
    ...(variable.type === "FLOAT" && { unit: variable.unit ?? null, effectiveUnit: variableUnit(variable) }),
    description: variable.description ?? "",
    scopes: [...(variable.scopes ?? [])],
    scopeOptions: [...(scopesByType.get(variable.type) ?? [])],
    hiddenFromPublishing: isLibraryVariable(variable) ? null : (variable.hiddenFromPublishing ?? false),
    readOnly, libraryCollection,
    modes: collection.modes.map(({ modeId, name }) => {
      const value = variable.valuesByMode[modeId];
      const references = variableValueReferences(value);
      if (typeof value?.aliasId === "string") {
        targets ??= readOnly ? [] : [...live.values()].flatMap(candidate =>
          candidate.type === variable.type && !pointsAt(graph, candidate.id, id)
            ? [{ id: candidate.id, name: candidate.name,
                collectionName: graph.variableCollections.get(candidate.collectionId)?.name ?? "" }]
            : []);
        const resolved = readOnly ? undefined : graph.resolveVariable(id, modeId);
        const detachValue = literals[variable.type](resolved)?.value;
        return { id: modeId, name, value: null, references: references.map(target => live.get(target)?.name ?? "?"),
          alias: { id: value.aliasId, targets, detachValue } };
      }
      if (value?.expression === "FORMULA")
        return { id: modeId, name, value: null, formula: formatVariableFormula(graph, value) };
      if (value === undefined && variable.type === "TIMING")
        return { id: modeId, name, value: null, unset: true };
      if (references.length || value === undefined || value.expression)
        return { id: modeId, name, value: null, references: references.map(target => live.get(target)?.name ?? "?") };
      if (!formulaTypeOf(variable.type)) return { id: modeId, name, value };
      return { id: modeId, name, value, formula: formatVariableFormula(graph, value) };
    }),
  };
}

// Refuses what Core would throw on. A field lets go of its variable even after
// the variable, or the paint it colored, is gone.
const hasRange = ({ start, end }) => start !== undefined || end !== undefined;
export const textBindingType = field => TEXT_BINDABLE_FIELDS.includes(field)
  ? (field === "fontFamily" || field === "fontStyle" ? "STRING" : "FLOAT") : undefined;
const rangeFill = field => {
  const paint = paintBindingTarget(field);
  return paint?.list === "fills" && field === `fills/${paint.index}/color` ? paint.index : undefined;
};
const boundInRange = (node, style, field) => style.boundVariables[field] ??
  (rangeFill(field) !== undefined && style.fills === node.fills ? node.boundVariables[field] : undefined);

export function bindingVariableError(graph, variableId, types) {
  const variable = graph.getLiveVariables().find(candidate => candidate.id === variableId);
  if (!variable) return "unknown-variable";
  return types.includes(variable.type) ? null : "type";
}

export function bindingError(graph, page, intent) {
  const { id, field, variableId, start, end } = intent;
  if (!onPage(graph, page, id)) return "unknown-layer";
  const node = graph.getNode(id);
  if (hasRange(intent)) {
    if (node.type !== "TEXT" || !Number.isInteger(start) || !Number.isInteger(end) ||
        start < 0 || start >= end || end > node.text.length) return "invalid";
    if (typeof field !== "string") return "unknown-field";
    const type = textBindingType(field);
    const color = rangeFill(field) !== undefined;
    if (!type && !color) return "unknown-field";
    if (variableId === null) return null;
    if (node.textPathData) return "invalid";
    const error = bindingVariableError(graph, variableId, [type ?? "COLOR"]);
    if (error) return error;
    if (TEXT_PARAGRAPH_SPACING_FIELDS.includes(field) &&
        Number.isFinite(graph.resolveNumberVariableForNode(id, variableId)) &&
        collectNodeFontFaceRefs(node).some(face => !fontManager.isStyleLoaded(face.family, face.style)))
      return "unloaded-font";
    return null;
  }
  if (typeof field !== "string") return "unknown-field";
  if (variableId === null && Object.hasOwn(node.boundVariables, field)) return null;
  const types = bindingTypes(node, field);
  if (!types) return "unknown-field";
  if (variableId === null) return null;
  // Core's binding drops the path and its glyphs when it reshapes path text.
  if (node.textPathData && TEXT_SHAPING_FIELDS.includes(field)) return "invalid";
  return bindingVariableError(graph, variableId, types);
}

export function writeProperties(editor, page, name, write, prepareStep = () => {}) {
  const figma = new FigmaAPI(editor.graph);
  figma.currentPage = figma.getNodeById(page);
  const batched = {
    graph: editor.graph, state: editor.state, runLayoutForNode: editor.runLayoutForNode,
    requestRender: editor.requestRender, pushUndoStep: step => {
      prepareStep(step);
      editor.undo.push(step);
    },
  };
  executeAtomicTool(batched, figma, {
    name, execution: { kind: "sync", mutation: "properties" }, execute: () => write(figma),
  }, {});
}

function rangeFillRuns(graph, node, { start, end, field, variableId }, index) {
  if (variableId !== null) return rangePaintBindingRuns(graph, node, start, end, index, variableId);
  let styleRuns = node.styleRuns;
  const styles = characterStyles(node, start, end);
  for (let next = 0; next < styles.length;) {
    const offset = next++;
    const style = styles[offset];
    while (next < styles.length && styles[next].fills === style.fills &&
           styles[next].boundVariables === style.boundVariables) next++;
    if (!boundInRange(node, style, field)) continue;
    const current = { ...node, styleRuns };
    styleRuns = style.fills[index]
      ? rangePaintBindingRuns(graph, current, start + offset, start + next, index, null)
      : styleRunsWithPatch(current, start + offset, start + next, {
        fills: style.fills, boundVariables: omit(style.boundVariables, [field]),
      });
  }
  return styleRuns;
}

function keepPathInStep(step, id, path) {
  for (const change of step.changes) {
    if (change.kind !== "document") continue;
    const fields = change.change.updated.find(update => update.id === id)?.fields;
    if (!fields) continue;
    // Restoring style runs invalidates the baked path unless the restore supplies its geometry.
    for (const side of [fields.before, fields.after]) Object.assign(side, path);
  }
}

export function setBinding(editor, history, page, intent) {
  const { id, field, variableId, start, end } = intent;
  if (hasRange(intent)) {
    const { graph } = editor;
    const node = graph.getNode(id);
    const index = rangeFill(field);
    const label = variableId === null ? "Unbind variable" : "Bind variable";
    if (index !== undefined && !node.textPathData) {
      editor.updateNodeWithUndo(id, { styleRuns: rangeFillRuns(graph, node, intent, index) }, label);
      return;
    }
    history.runBatch(label, () => writeProperties(editor, page, "text range binding", figma => {
      if (node.textPathData) {
        const styleRuns = index !== undefined ? rangeFillRuns(graph, node, intent, index)
          : rangeBindingChanges(graph, node, start, end, field, null).styleRuns;
        graph.updateNode(id, { styleRuns, textPathData: node.textPathData,
          derivedTextGlyphs: node.derivedTextGlyphs, derivedLayout: node.derivedLayout });
        return;
      }
      const text = figma.getNodeById(id);
      const otherFace = field === "fontStyle" ? "fontWeight" : field === "fontWeight" ? "fontStyle" : null;
      if (otherFace && variableId !== null && characterStyles(node, start, end).some(style => style.boundVariables[otherFace]))
        text.setRangeBoundVariable(start, end, otherFace, null);
      text.setRangeBoundVariable(start, end, field, variableId === null ? null : { id: variableId });
    }, step => {
      if (node.textPathData) keepPathInStep(step, id, {
        textPathData: node.textPathData, derivedTextGlyphs: node.derivedTextGlyphs, derivedLayout: node.derivedLayout,
      });
    }));
    return;
  }
  if (variableId === null) editor.unbindVariable(id, field);
  else editor.bindVariable(id, field, variableId);
}

export const collectionEdits = new Set([
  "variableAdd",
  "variableCollectionAdd", "variableCollectionRename", "variableCollectionRemove",
  "variableCollectionModeAdd", "variableCollectionModeDuplicate", "variableCollectionModeRename",
  "variableCollectionModeDefault", "variableCollectionModeRemove",
]);

const validName = name => typeof name === "string" && name.trim().length > 0 && text(name);

export function variableTargetError(graph, variableId) {
  const variable = graph.variables.get(variableId);
  if (!variable || variable.deleted) return "unknown-variable";
  const collection = graph.variableCollections.get(variable.collectionId);
  if (collection?.deleted) return "unknown-variable";
  if (variable.key && collection && isLibraryCollection(collection)) return "read-only";
  return null;
}

export function variableRenameError(graph, { variableId, name }) {
  return variableTargetError(graph, variableId) ?? (validName(name) ? null : "invalid");
}

export function variableDescriptionError(graph, { variableId, description }) {
  return variableTargetError(graph, variableId) ??
    (typeof description === "string" && text(description) ? null : "invalid");
}

export function variableCssNameError(graph, { variableId, cssName }) {
  const error = variableTargetError(graph, variableId);
  if (error) return error;
  if (!graph.variableCollections.has(graph.variables.get(variableId).collectionId)) return "unknown-variable";
  // The worker receives only the bare name. Match the pinned validator's
  // initial word character and CSS identifier characters without a DOM.
  return typeof cssName === "string" && text(cssName) &&
    (cssName === "" || /^\w[\w\u0080-\u{10ffff}-]*$/u.test(cssName)) ? null : "invalid";
}

export function setVariableCssName(editor, { variableId, cssName }) {
  const variable = editor.graph.variables.get(variableId);
  editor.updateVariableToken(variableId, {
    codeSyntax: { ...variable.codeSyntax, WEB: cssName ? cssNameCodeSyntax(cssName) : undefined },
  });
}

export function variableUnitError(graph, { variableId, unit }) {
  const error = variableTargetError(graph, variableId);
  if (error) return error;
  const variable = graph.variables.get(variableId);
  if (!graph.variableCollections.has(variable.collectionId)) return "unknown-variable";
  return variable.type === "FLOAT" && (unit === null || TOKEN_UNITS.includes(unit)) ? null : "invalid";
}

export function variablePublishingVisibilityError(graph, { variableId, hiddenFromPublishing }) {
  return variableTargetError(graph, variableId) ??
    (isLibraryVariable(graph.variables.get(variableId)) ? "read-only" :
      typeof hiddenFromPublishing === "boolean" ? null : "invalid");
}

export function variableScopeError(graph, { variableId, scope, checked }) {
  const targetError = variableTargetError(graph, variableId);
  if (targetError) return targetError;
  const variable = graph.variables.get(variableId);
  if (!graph.variableCollections.has(variable.collectionId)) return "unknown-variable";
  return typeof checked === "boolean" && scopesByType.get(variable.type)?.includes(scope) ? null : "invalid";
}

export function toggleVariableScope(editor, { variableId, scope, checked }) {
  const scopes = (editor.graph.variables.get(variableId).scopes ?? []).filter(item => item !== "ALL_SCOPES");
  const next = checked ? [...scopes, scope] : scopes.filter(item => item !== scope);
  editor.updateVariableToken(variableId, { scopes: next.length ? next : undefined });
}

export function variableMoveToGroupError(graph, { variableIds, group }) {
  if (!Array.isArray(variableIds) || !variableIds.length || typeof group !== "string" || !text(group))
    return "invalid";
  for (const id of variableIds) {
    const reason = variableTargetError(graph, id);
    if (reason) return reason;
  }
  return null;
}

function variableGroupNames(graph, { variableIds, group, preserveGroupPath }) {
  const path = preserveGroupPath === true ? group : group.split("/").map(segment => segment.trim()).filter(Boolean).join("/");
  return [...new Set(variableIds)].flatMap(id => {
    const { name } = graph.variables.get(id);
    const leaf = name.slice(name.lastIndexOf("/") + 1);
    const next = path ? `${path}/${leaf}` : leaf;
    return name === next ? [] : [[id, next]];
  });
}

export function moveVariablesToGroup(editor, intent) {
  const names = variableGroupNames(editor.graph, intent);
  editor.undo.runBatch("Move variables to group", () => {
    for (const [id, name] of names) editor.renameVariable(id, name);
  });
}

export function variableDuplicateError(graph, { variableId, name }) {
  const variable = graph.variables.get(variableId);
  const collection = variable && graph.variableCollections.get(variable.collectionId);
  if (!variable || variable.deleted || !collection || collection.deleted) return "unknown-variable";
  if (isLibraryCollection(collection)) return "read-only";
  return validName(name) ? null : "invalid";
}

export function variableReorderError(graph, { collectionId, variableId, index, swap = false }) {
  const collection = graph.variableCollections.get(collectionId);
  if (!collection || collection.deleted) return "unknown-collection";
  const variable = graph.variables.get(variableId);
  if (!variable || variable.deleted || variable.collectionId !== collectionId ||
      !collection.variableIds.includes(variableId)) return "unknown-variable";
  if (isLibraryCollection(collection)) return "read-only";
  return typeof swap === "boolean" && Number.isSafeInteger(index) && index >= 0 &&
    (!swap || index < collection.variableIds.length) ? null : "invalid";
}

export function reorderVariable(editor, { collectionId, variableId, index, swap }) {
  const order = [...editor.graph.variableCollections.get(collectionId).variableIds];
  const from = order.indexOf(variableId);
  if (swap) [order[from], order[index]] = [order[index], order[from]];
  else {
    order.splice(from, 1);
    order.splice(index, 0, variableId);
  }
  editor.setVariableOrder(collectionId, order);
}

const variableNames = {
  COLOR: "New color", FLOAT: "New number", STRING: "New text",
  BOOLEAN: "New boolean", EASING: "New easing", TIMING: "New timing",
};

export function collectionError(graph, { kind, collectionId, modeId, name, type = "COLOR", value }) {
  if (kind === "variableCollectionAdd")
    return name === undefined || validName(name) ? null : "invalid";
  const collection = graph.variableCollections.get(collectionId);
  if (!collection || collection.deleted) return "unknown-collection";
  if (isLibraryCollection(collection)) return "read-only";
  if (kind === "variableAdd") return collection.modes.length > 0 && VARIABLE_TYPES.includes(type) &&
    (name === undefined || validName(name)) && (value === undefined || literals[type](value)) ? null : "invalid";
  if (kind === "variableCollectionRename") return validName(name) ? null : "invalid";
  if (kind === "variableCollectionRemove") return null;
  if (kind === "variableCollectionModeAdd")
    return name === undefined || validName(name) ? null : "invalid";
  if (!collection.modes.some(mode => mode.modeId === modeId)) return "unknown-mode";
  if (kind === "variableCollectionModeRename" && !validName(name)) return "invalid";
  if (kind === "variableCollectionModeRemove") {
    if (collection.modes.length <= 1) return "last-mode";
    const survivors = collection.modes.filter(mode => mode.modeId !== modeId);
    for (const id of everyVariableIdOf(graph, collectionId)) {
      const values = graph.variables.get(id)?.valuesByMode;
      if (values && Object.hasOwn(values, modeId) &&
          !survivors.some(mode => Object.hasOwn(values, mode.modeId))) return "last-mode-value";
    }
  }
  return null;
}

export function editCollection(editor, { kind, collectionId, modeId, name, type = "COLOR", value }) {
  switch (kind) {
    case "variableAdd": {
      const id = editor.graph.nextNodeId();
      const { modes } = editor.graph.variableCollections.get(collectionId);
      const initial = defaultVariableValue(type, value === undefined ? undefined : literals[type](value).value);
      const valuesByMode = Object.fromEntries(modes.map(({ modeId }) => [modeId, structuredClone(initial)]));
      editor.addVariable({ id, name: name?.trim() ?? variableNames[type], type, collectionId,
        valuesByMode, description: "", hiddenFromPublishing: false });
      return id;
    }
    case "variableCollectionAdd": {
      const id = editor.graph.nextNodeId();
      const defaultModeId = editor.graph.nextNodeId(new Set([id]));
      editor.addCollection({ id, name: name?.trim() ?? "New collection", defaultModeId,
        modes: [{ modeId: defaultModeId, name: "Mode 1" }], variableIds: [] });
      return id;
    }
    case "variableCollectionRename":
      return editor.renameCollection(collectionId, name.trim());
    case "variableCollectionRemove":
      return editor.removeCollection(collectionId);
    case "variableCollectionModeAdd":
      return editor.addMode(collectionId, name?.trim());
    case "variableCollectionModeDuplicate":
      return editor.duplicateMode(collectionId, modeId);
    case "variableCollectionModeRename":
      return editor.renameMode(collectionId, modeId, name.trim());
    case "variableCollectionModeDefault":
      return editor.setDefaultMode(collectionId, modeId);
    case "variableCollectionModeRemove":
      return editor.removeMode(collectionId, modeId);
  }
}

// An accepted intent that would leave the document as it is records nothing.
export function unchangedVariable(graph, intent) {
  if (intent.kind === "variableRename")
    return graph.variables.get(intent.variableId).name === intent.name.trim();
  if (intent.kind === "variableDescription")
    return (graph.variables.get(intent.variableId).description ?? "") === intent.description;
  if (intent.kind === "variableCssName")
    return (explicitCSSName(graph.variables.get(intent.variableId)) ?? "") === intent.cssName;
  if (intent.kind === "variableUnit")
    return (graph.variables.get(intent.variableId).unit ?? null) === intent.unit;
  if (intent.kind === "variablePublishingVisibility")
    return (graph.variables.get(intent.variableId).hiddenFromPublishing ?? false) === intent.hiddenFromPublishing;
  if (intent.kind === "variableScope")
    return (graph.variables.get(intent.variableId).scopes?.includes(intent.scope) ?? false) === intent.checked;
  if (intent.kind === "variableMoveToGroup") return variableGroupNames(graph, intent).length === 0;
  if (intent.kind === "variableReorder") {
    const order = graph.variableCollections.get(intent.collectionId).variableIds;
    return order.indexOf(intent.variableId) === Math.min(intent.index, order.length - 1);
  }
  if (intent.kind === "variableMode")
    return (graph.getNode(intent.id).variableModes[intent.collectionId] ?? null) === intent.modeId;
  if (intent.kind === "variableBinding") {
    const { id, start, end, field, variableId } = intent;
    const node = graph.getNode(id);
    if (!hasRange(intent)) return variableId === null && !Object.hasOwn(node.boundVariables, field);
    if (variableId === null)
      return !characterStyles(node, start, end).some(style => boundInRange(node, style, field));
    const index = rangeFill(field);
    return index !== undefined && !characterStyles(node, start, end).some(style => style.fills[index]);
  }
  if (collectionEdits.has(intent.kind)) {
    const collection = graph.variableCollections.get(intent.collectionId);
    if (intent.kind === "variableCollectionRename") return collection.name === intent.name.trim();
    if (intent.kind === "variableCollectionModeRename")
      return collection.modes.find(mode => mode.modeId === intent.modeId).name === intent.name.trim();
    if (intent.kind === "variableCollectionModeDefault") return collection.defaultModeId === intent.modeId;
    return false;
  }
  if (intent.kind !== "variableValue") return false;
  const variable = graph.variables.get(intent.id);
  const { cssSource, value } = variableDefinition(graph, intent);
  if (cssSource !== undefined) return (variable.expressions?.[intent.modeId]?.css ?? "") === cssSource;
  return isEqual(variable.valuesByMode[intent.modeId], value);
}

function resolve(graph, variableId, modeFor, overrides) {
  try {
    return { value: resolveVariableInModes(graph, variableId, modeFor, new Set(), new Map(), overrides) };
  } catch (error) {
    if (!(error instanceof VariableFormulaError)) throw error;
    return { unresolved: { code: error.code ?? "formula", variableId: error.variableId ?? variableId } };
  }
}

// A variable as one layer or page on this page sees it, or why it has no value.
export function resolveOnPage(graph, page, nodeId, variableId) {
  if (!onPage(graph, page, nodeId)) return { reason: "unknown-layer" };
  return resolve(graph, variableId, collectionId => graph.getNodeVariableModeId(nodeId, collectionId));
}
