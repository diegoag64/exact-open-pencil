// One synchronous writer per document. Only the host creates attachments or
// acknowledges a save. Views receive closures scoped to a single attachment.
import { figmaSchema } from "@open-pencil/kiwi/fig";
import { isPathTextEditable } from "../node_modules/@open-pencil/core/dist/editor/text/path-edit.js";
import { createEditor, findOnPage, getNodeEditCapability, resolvePlayState, textSearchPattern } from "@open-pencil/core";
import { componentAuthoringContext } from "../node_modules/@open-pencil/core/dist/editor/components/authoring/context.js";
import { PEN_CLOSE_MIN_POINTS } from "@open-pencil/core/constants";
import { panelNumber, panelPosition, panelPositionChange } from "@open-pencil/core/geometry";
import { exportDesignTokens } from "@open-pencil/core/io/formats/design-tokens";
import { populateAllFigPages, populateFigPage } from "@open-pencil/core/io/formats/fig";
import { drawnFontAxes, faceForStyle, nearestFamilyFace, standardFace, textStyleName, fontManager, getStyleAt, insertRunsWithStyle, layerTextStyleChanges, linkFromInput, toggleBoldInRange, toggleDecorationInRange, toggleItalicInRange } from "@open-pencil/core/text";
import { characterStyles, styleRunsWithPatch } from "../node_modules/@open-pencil/core/dist/text/character/style.js";
import { getTextMeasurer, withTextMeasurer } from "../node_modules/@open-pencil/core/dist/layout/text/measurement.js";
import { behaviourControls, openedControls, tokenStylesheet } from "@open-pencil/dom-css/export";
import { rangeBindingChanges } from "../node_modules/@open-pencil/core/dist/figma-api/text/bindings.js";
import { resolveEffectiveBindingValue } from "../node_modules/@open-pencil/vue/src/controls/binding-provider/resolution.ts";
import { replacedText } from "../node_modules/@open-pencil/core/dist/editor/find/replacement.js";
import {
  featureEnabled, fontFeatureSections, NUMBER_STYLE_FEATURES, numberPositionChanges, numberPositionOf,
  numberStyleChanges, numberStyleOf, withFeatures,
} from "../node_modules/@open-pencil/vue/src/controls/typography/features.ts";
import { isEqual } from "es-toolkit/predicate";
import { libraryIdentityForComponent } from "@open-pencil/core/library";
import { exportAssets, planExportSettingEdit, projectExportSettings } from "./export.mjs";
import { appendStyleRun, characterOverrides, paragraphIndexAt, paragraphStyleAt, paragraphStylesInRange, paragraphStylesWithoutSpacing, sharedParagraphSpacing, TEXT_PARAGRAPH_SPACING_FIELDS, withIndentation, withListType, withParagraphSpacing } from "@open-pencil/scene-graph/text";
import { SceneGraph } from "@open-pencil/scene-graph";
import { generatedFrameText } from "@open-pencil/scene-graph/generated";
import { readComments, writeComments } from "@open-pencil/scene-graph/comments";
import { componentPropertyDefinitions } from "@open-pencil/scene-graph/components";
import { getNodeWorldBounds, getWorldMatrix, isTransformed } from "@open-pencil/scene-graph/coordinate";
import { computeBounds, intersectVisualBounds, rectToVisualBounds } from "@open-pencil/scene-graph/geometry";
import { createsComponentCycle } from "@open-pencil/scene-graph/instances";
import { axisSizingUpdates, MAX_GRID_TRACKS, MAX_LAYOUT_LENGTH } from "@open-pencil/scene-graph/layout";
import { motionTimeline } from "@open-pencil/scene-graph/motion";
import { OPEN_PENCIL_PLUGIN_DATA, withAllPluginData } from "@open-pencil/scene-graph/plugin-data";
import { readShaderPaints } from "@open-pencil/scene-graph/shaders";
import { ownsSlotContent, slotOwner, slotScope } from "@open-pencil/scene-graph/slots";
import { createSlide, createSlideGrid, createSlideRow, defaultSlideSettings, slideNumbers } from "@open-pencil/scene-graph/slides";
import { markSourceFieldsEdited } from "@open-pencil/scene-graph/source-metadata";
import { findLayerByPath, layerPath, resolveTransition } from "@open-pencil/scene-graph/behaviours";
import { easingPosition, resolvedRunBindings } from "@open-pencil/scene-graph/variables";
import { bindingError, collectionEdits, collectionError, editCollection, importedTokenIds, losesPathLettering, modeError, moveVariablesToGroup, needsTextMeasurer,
  onPage, planDesignTokens, remapVariableValue, reorderVariable, resolveOnPage, setBinding, setMode, setValue, unchangedVariable, validDesignTokenFiles,
  variableDefinition, variableTargetError, variableRenameError, variableDescriptionError, variablePublishingVisibilityError,
  variableCssNameError, setVariableCssName, variableUnitError, variableScopeError, toggleVariableScope,
  variableMoveToGroupError, variableDuplicateError, variableReorderError } from "./variables.mjs";
import { editStyle, styleEdits, styleError, unchangedStyle } from "./styles.mjs";
import { editStatus, projectStatuses, statusEdits, statusError, statusReview, unchangedStatus } from "./statuses.mjs";
import {
  componentEdits, componentError, editComponent, editLibrary, libraryEdits, libraryIntent, planLibraryEdit,
  remapComponent, unchangedComponent,
} from "./components.mjs";
import { boardEdits, boardError, boardListShorthand, editBoard, remapBoard, trackConnectorRouting } from "./boards.mjs";
import { faceLoadKey, faceStyleKey, styleSpelling, FONT_WEIGHT_NAMES } from "@open-pencil/scene-graph/font-style";
import { drawableEffects } from "./layer-effects.mjs";
import { createVectorController, vectorArtworkChildren } from "./vector.mjs";
import { sampleFrameMotion, sampleMotion, sampleSlideBuild, sampleSlideTransition } from "./motion.mjs";
import { createBehaviourSession } from "./behaviours.mjs";
import { deckRowTargets, deckSlideEditorRows, deckSlideTarget, emptyDeckTarget, presentationSlides, slideNotesTarget, speakerNotes } from "./presentation.mjs";
import { drawableFill } from "./shader-fills.mjs";
import { asyncSpecEdits, editSpec, remapSpec, specError } from "./specs.mjs";
import { FILE_LOAD_ORIGIN, LOCAL_ORIGIN } from "./room-info.mjs";

const uuid = () => crypto.randomUUID();
const finite = (...values) => values.every(Number.isFinite);
const key = (value) => typeof value === "string" && value.length > 0;
const local = new Set(["select", "camera", "page"]);
export const frameTypes = new Set(["FRAME", "COMPONENT", "COMPONENT_SET", "INSTANCE"]);
const selectableFrameShapes = new Set(["BOOLEAN_OPERATION", "ELLIPSE", "GROUP", "LINE", "POLYGON", "STAR"]);

export function plainFrame(frame) {
  return frame?.type === "FRAME" && frame.visible && !frame.locked &&
    !frame.isMask && !frame.internalOnly && frame.layoutMode === "NONE" && !isTransformed(frame);
}

// Layers can inspect a library placement in a locked frame, too.
// The property edit still checks every ancestor's lock.
export function frameLibraryInstance(graph, node, page) {
  if (node.type !== "INSTANCE" || node.isMask || node.internalOnly || isTransformed(node)) return false;
  const frame = graph.getNode(node.parentId);
  return frame?.type === "FRAME" && frame.parentId === page &&
    (frame.layoutMode === "NONE" || frame.layoutMode === "HORIZONTAL") &&
    !frame.isMask && !frame.internalOnly && !isTransformed(frame) && !!libraryIdentityForComponent(graph, node.componentId);
}

function plainFrameAncestry(graph, parentId, page) {
  if (parentId === page) return true;
  const parent = graph.getNode(parentId);
  if (!plainFrame(parent)) return false;
  return graph.closest(parent.id, frame => !plainFrame(frame))?.id === page;
}

export function movableNestedFrame(graph, node, page) {
  if (!node || !plainFrame(node) || graph.getNode(node.parentId)?.type !== "FRAME") return false;
  return graph.closest(node.id, frame => !plainFrame(frame))?.id === page;
}

// A transformed section can expose ordinary frames and rectangle leaves.
// Keep other rotated container trees outside the editable page subset.
export function transformedSection(scene, n) {
  if (n.type !== "SECTION" || n.skew || n.isMask || n.internalOnly || n.layoutMode !== "NONE") return false;
  const frames = scene.getChildren(n.id);
  return frames.length > 0 && (n.rotation || n.flipX || n.flipY ||
    frames.some(f => f.rotation || f.flipX || f.flipY)) &&
    frames.every(f => f.type === "FRAME" && !f.skew && !f.isMask && !f.internalOnly &&
      f.layoutMode === "NONE" && scene.getChildren(f.id).every(c =>
        c.type === "RECTANGLE" && !c.skew && !c.isMask && !c.internalOnly));
}

function transformedSectionFrame(graph, id, page) {
  const frame = graph.getNode(id), section = graph.getNode(frame?.parentId);
  return section?.parentId === page && section.visible && !section.locked &&
    frame.visible && !frame.locked && transformedSection(graph, section);
}

export function movableNestedRectangle(graph, node, page) {
  // A mirror inherited on Paste keeps the rectangle's bounds axis-aligned.
  return node?.type === "RECTANGLE" && node.parentId !== page &&
    node.visible && !node.locked && !node.isMask && !node.internalOnly && !node.rotation && !node.skew &&
    (plainFrameAncestry(graph, node.parentId, page) || transformedSectionFrame(graph, node.parentId, page));
}

// Canvas drags arrive in page axes. Layer positions use their parent's.
function parentDelta(graph, node, dx, dy) {
  const parent = graph.getNode(node.parentId);
  if (parent.type === "CANVAS") return { x: dx, y: dy };
  const [a, b, , c, d] = getWorldMatrix(parent, graph);
  const det = a * d - b * c;
  return { x: (d * dx - b * dy) / det, y: (a * dy - c * dx) / det };
}

export function selectionTranslation(graph, { page, selection }, intent, canNudge, movableLayer) {
  const { ids, dx, dy, gesture } = intent;
  const nudge = Object.hasOwn(intent, "gesture");
  if (nudge && (typeof gesture !== "string" || !gesture.length)) throw Error("Invalid selection move");
  const movable = selection.filter(id => nudge
    ? canNudge(graph.getNode(id), page) : !graph.getNode(id)?.locked);
  if (!Array.isArray(ids) || !ids.length || ids.length !== movable.length ||
      !ids.every((id, i) => id === movable[i]) || !Number.isFinite(dx) || !Number.isFinite(dy))
    throw Error("Invalid selection move");
  const items = ids.map(id => {
    const node = graph.getNode(id);
    if (!nudge && (!movableLayer(node) || node.locked)) throw Error("Unsupported layer");
    // Arrow keys step along the parent's axes, as OpenPencil's nudge does.
    const delta = nudge ? { x: dx, y: dy } : parentDelta(graph, node, dx, dy);
    return { kind: "move", id, x: node.x + delta.x, y: node.y + delta.y };
  });
  if (!nudge && ids.some(id => movableNestedRectangle(graph, graph.getNode(id), page))) {
    const parent = graph.getNode(ids[0]).parentId;
    if (!ids.every(id => graph.getNode(id).parentId === parent)) throw Error("Invalid selection move");
  }
  return { kind: "batch", items, ...(nudge && { gesture }) };
}

const resizeShapes = new Set(["RECTANGLE", "ELLIPSE", "POLYGON", "STAR", "FRAME", "SECTION"]);
export function resizableLayer(node, page) {
  return node && node.parentId === page && node.visible && !node.locked && !node.internalOnly && !node.isMask &&
    resizeShapes.has(node.type) && node.layoutMode === "NONE" && !node.childIds.length && !isTransformed(node) &&
    !node.vectorNetwork && !node.fillGeometry.length && !node.strokeGeometry.length &&
    node.width > 0 && node.height > 0;
}
const graphemes = new Intl.Segmenter("und", { granularity: "grapheme" });
const measureText = Symbol("measure text");
const boxTitles = new Map([
  ["textAutoResize", "Set text resizing"],
  ["hangingList", "Change hanging lists"],
  ["textTruncation", "Change text truncation"],
  ["maxLines", "Change maxLines"],
  ["textAlignHorizontal", "Change text alignment"],
  ["textAlignVertical", "Change vertical text alignment"],
  ["textDirection", "Change text direction"],
  ["leadingTrim", "Change vertical trim"],
]);
const commonFeatures = ["LIGA", "CALT", "KERN"];
// Match FIG's typed tags and numeric fields. The panel also offers
// standalone figure switches when the font lacks a complete pair.
const featureGroups = ["letterCase", "numbers", "letterforms", "stylisticSets", "characterVariants", "other"];
const schemaTags = figmaSchema.definitions.find(item => item.name === "OpenTypeFeature").fields;
const encodable = fontFeatureSections(schemaTags.map(({ name }) => ({ tag: name })));
const detailTags = new Set([...featureGroups.flatMap(group => encodable[group].map(item => item.tag)),
  "FRAC", "LNUM", "ONUM", "PNUM", "TNUM"]);
const featureToggle = tag => commonFeatures.includes(tag) || detailTags.has(tag);
export function featureStates(style) {
  return Object.fromEntries(commonFeatures.map(tag => [tag, featureEnabled(style.fontFeatures, tag)]));
}
// Keep an imported choice visible even if the new face cannot set it.
// The default is useful only when there is another choice to reset.
function offeredWith(options, current, fallback) {
  if (current === fallback || options.includes(current)) return options;
  return options.length ? [...options, current] : [fallback, current];
}

export function figureProperties(features, available) {
  if (!available) return { numberStyles: [], numberPositions: [], ...Object.fromEntries(featureGroups.map(key => [key, []])) };
  const sections = fontFeatureSections(available);
  const numberStyle = numberStyleOf(features), numberPosition = numberPositionOf(features);
  const choices = group => group.filter(item => detailTags.has(item.tag))
    .map(({ tag, name }) => ({ tag, name, enabled: featureEnabled(features, tag) }));
  return { numberStyle, numberPosition,
    ...Object.fromEntries(featureGroups.map(key => [key, choices(sections[key])])),
    numberStyles: offeredWith(sections.numberStyles, numberStyle, "DEFAULT"),
    numberPositions: offeredWith(sections.numberPositions, numberPosition, "NORMAL") };
}

const panelChoices = new Map([
  ["textAutoResize", ["WIDTH_AND_HEIGHT", "HEIGHT", "NONE"]],
  ["lineHeightMode", ["AUTO", "FIXED"]],
  ["numberStyle", Object.keys(NUMBER_STYLE_FEATURES)],
  ["numberPosition", ["NORMAL", "SUPS", "SUBS"]],
  ...commonFeatures.map(tag => [tag, [true, false]]),
  ["hangingList", [true, false]],
  ["listType", ["NONE", "UNORDERED", "ORDERED", "CHECKLIST"]],
  ["textTruncation", ["DISABLED", "ENDING"]],
  ["face", ["BOLD", "ITALIC"]],
  ["textDirection", ["AUTO", "LTR", "RTL"]],
  ["leadingTrim", ["NONE", "CAP_HEIGHT"]],
  ["textAlignHorizontal", ["LEFT", "CENTER", "RIGHT", "JUSTIFIED"]],
  ["textAlignVertical", ["TOP", "CENTER", "BOTTOM"]],
  ["case", ["ORIGINAL", "UPPER", "LOWER", "TITLE", "SMALL_CAPS", "SMALL_CAPS_FORCED"]],
  ["decoration", ["UNDERLINE", "STRIKETHROUGH"]],
  ["decorationStyle", ["SOLID", "DOTTED", "WAVY"]],
  ["decorationSkipInk", [true, false]],
]);
const underlineLengths = new Map([["textDecorationThickness", 0], ["textUnderlineOffset", -1000]]);
export const isParagraphLength = toggle => TEXT_PARAGRAPH_SPACING_FIELDS.includes(toggle);
export const validParagraphLength = value => Number.isFinite(value) && value >= 0 && Number.isFinite(Math.fround(value));
export const isTextLength = key => key === "lineHeight" || key === "letterSpacing";
export function validTextLength(key, input) {
  return isTextLength(key) && (input?.unit === "PIXELS" || input?.unit === "PERCENT") &&
    Number.isFinite(input.value) && Number.isFinite(Math.fround(input.value)) &&
    (key !== "lineHeight" || input.value >= 0);
}
const faceEdit = toggle => toggle === "face" || toggle === "fontFace" || toggle === "fontFamily";
let faceCatalogVersion = 0;
fontManager.onFamilyFacesReset(() => { faceCatalogVersion++; });
const panelProperty = toggle => faceEdit(toggle) || toggle === "fontAxis" || isTextLength(toggle) || detailTags.has(toggle) || isParagraphLength(toggle) || panelChoices.has(toggle) || underlineLengths.has(toggle) ||
  toggle === "decorationColor" || toggle === "fontSize" || toggle === "maxLines";
export const validFontSize = value => Number.isFinite(value) && value >= 1 && value <= 1000;
// The FIG schema stores the line limit as a signed int.
export const validMaxLines = value => Number.isInteger(value) && value >= 1 && value <= 0x7fffffff;
export function validUnderlineLength(toggle, value) {
  return underlineLengths.has(toggle) && (value === null || (Number.isFinite(value) &&
    value >= underlineLengths.get(toggle) && Number.isFinite(Math.fround(value))));
}
export function validDecorationColor(input) {
  return input === null || input === "TEXT" || (!!input && typeof input === "object" && !Array.isArray(input) &&
    ["r", "g", "b", "a"].every(key => Number.isFinite(input[key]) && input[key] >= 0 && input[key] <= 1));
}
// FlexGapField.vue, PaddingControls.vue and GridControls.vue take no negative
// lengths and show each field only for the flows that use it.
const flexModes = ["HORIZONTAL", "VERTICAL"];
const autoModes = [...flexModes, "GRID"];
const layoutModes = ["NONE", ...autoModes];
const alignments = ["MIN", "CENTER", "MAX"];
const sizingAxes = new Map([["widthSizing", "HORIZONTAL"], ["heightSizing", "VERTICAL"]]);
const gridTrackFields = new Set(["gridTemplateColumns", "gridTemplateRows"]);
const gridTrackDefaults = new Map([["FR", 1], ["FIXED", 100], ["AUTO", 0]]);
const gridTrackTitles = new Map([["add", "Add grid track"], ["remove", "Remove grid track"]]);
const paddingPairs = new Map([
  ["paddingHorizontal", ["paddingLeft", "paddingRight"]],
  ["paddingVertical", ["paddingTop", "paddingBottom"]],
]);
const layoutLengths = new Map([
  ["itemSpacing", flexModes], ["counterAxisSpacing", flexModes],
  ["gridColumnGap", ["GRID"]], ["gridRowGap", ["GRID"]],
  ["paddingTop", autoModes], ["paddingRight", autoModes], ["paddingBottom", autoModes], ["paddingLeft", autoModes],
  ...[...paddingPairs.keys()].map(field => [field, autoModes]),
]);
const visibleSolid = fill => fill.visible && fill.type === "SOLID";

function gridTrackChange(tracks, edit) {
  if (!edit || typeof edit !== "object" || Array.isArray(edit)) return null;
  if (edit.op === "add")
    return tracks.length < MAX_GRID_TRACKS ? [...tracks, { sizing: "FR", value: 1 }] : null;
  const { index, op, sizing, value } = edit;
  if (!Number.isInteger(index) || index < 0 || index >= tracks.length) return null;
  const track = tracks[index];
  if (op === "remove") return tracks.length > 1 ? tracks.filter((_, i) => index !== i) : null;
  if (op === "sizing" && gridTrackDefaults.has(sizing))
    return sizing === track.sizing ? tracks : tracks.with(index, { sizing, value: gridTrackDefaults.get(sizing) });
  if (op === "value" && track.sizing !== "AUTO" && Number.isFinite(value) &&
      value >= (track.sizing === "FR" ? 1 : 0) && value <= MAX_LAYOUT_LENGTH)
    return value === track.value ? tracks : tracks.with(index, { ...track, value });
  return null;
}

export function nestedSizingParent(graph, node, page) {
  if (!node?.visible || node.locked || node.internalOnly || node.isMask ||
      node.layoutPositioning === "ABSOLUTE" || !getNodeEditCapability(graph, node.id).editable) return null;
  const parent = graph.getNode(node.parentId);
  return parent && parent.parentId === page && frameTypes.has(parent.type) && autoModes.includes(parent.layoutMode) &&
    parent.visible && !parent.locked && !parent.internalOnly && !parent.isMask ? parent : null;
}

export function childOrderParent(graph, node, page) {
  const parent = nestedSizingParent(graph, node, page);
  return parent && flexModes.includes(parent.layoutMode) && parent.childIds.includes(node.id) &&
    getNodeEditCapability(graph, parent.id).editable &&
    slotScope(graph, parent.id).kind !== "locked" ? parent : null;
}

export function decorationColor(fills) {
  const fill = fills.find(visibleSolid);
  return fill ? { ...fill.color, a: fill.opacity } : null;
}

// DecorationSettings.vue starts a custom paint from the shown text
// colour. Clearing it restores inheritance, including across styled runs.
function decorationFills(node, offset, input) {
  if (input === null) return [];
  const [style] = characterStyles(node, offset, offset + 1);
  const base = style.textDecorationFills.find(visibleSolid);
  const { r, g, b, a } = input === "TEXT"
    ? decorationColor(style.fills) ?? { r: 0, g: 0, b: 0, a: 1 } : input;
  return [{ type: "SOLID", visible: true, ...base, color: { r, g, b, a: 1 }, opacity: a }];
}
const textEdits = new Set(["editText", "replaceText", "formatText"]);
const variableTokenEdits = new Set(["variableDescription", "variableCssName", "variableUnit", "variablePublishingVisibility", "variableScope"]);
export const variableEdits = new Set(["variableMode", "variableValue", "variableBinding", "variableRename", ...variableTokenEdits, "variableMoveToGroup", "variableDuplicate", "variableReorder", "variableRemove", "designTokensImport", ...collectionEdits, ...styleEdits]);
const edits = new Set([...textEdits, ...variableEdits, ...componentEdits, ...libraryEdits, ...boardEdits, ...statusEdits, "replaceFindMatches", "specCreate", "moveGuide", "removeGuide", "addFrameGuide", "addPageGuide", "create", "duplicate", "move", "resize", "reparent", "batch", "delete", "opacity", "slideNotes", "slideSkip", "slideAddFirst", "slideAdd", "slideDuplicate", "slideDelete", "slideResize", "slideReorder", "slideMoveRow", "slideNewRow", "layout", "setShaderPaint", "setShaderEffect", "setShaderEffects", "exportSetting", "vector", "undo", "redo"]);
const booleanLabels = new Map([["UNION", "Union"], ["SUBTRACT", "Subtract"], ["INTERSECT", "Intersect"], ["EXCLUDE", "Exclude"]]);
const endpointCaps = new Set(["NONE", "ROUND", "SQUARE", "ARROW_LINES", "ARROW_EQUILATERAL",
  "TRIANGLE_FILLED", "CIRCLE_FILLED", "DIAMOND_FILLED"]);

export function shaderPaintTargets({ id, ids }) {
  if (ids === undefined) return key(id) ? [id] : [];
  if (id !== undefined || !Array.isArray(ids) || new Set(ids).size !== ids.length)
    return [];
  for (const target of ids) if (!key(target)) return [];
  return ids;
}

function validOffsets(value, start, end) {
  return Number.isInteger(start) && Number.isInteger(end) && start >= 0 && start <= end && end <= value.length;
}

export function textRange(value, start, end) {
  if (!validOffsets(value, start, end)) return false;
  const segments = graphemes.segment(value);
  return [start, end].every(i => i === value.length || segments.containing(i)?.index === i);
}

// A selected newline belongs to the preceding paragraph. A caret
// just after it belongs to the next (Vue text-edit/paragraphs.ts).
function paragraphRange(text, start, end) {
  const first = paragraphIndexAt(text, start);
  const last = end > start ? paragraphIndexAt(text, end - 1) : first;
  return [first, last];
}

export function paragraphProperties(node, start, end) {
  const [first, last] = paragraphRange(node.text, start, end);
  const properties = { listType: sharedListType(node.textParagraphs, first, last) };
  for (const field of TEXT_PARAGRAPH_SPACING_FIELDS)
    properties[field] = sharedParagraphSpacing(node, field, first, last);
  return properties;
}

function sharedListType(textParagraphs, first, last) {
  const type = paragraphStyleAt(textParagraphs, first).listType;
  for (let i = first + 1; i <= last; i++)
    if (paragraphStyleAt(textParagraphs, i).listType !== type) return null;
  return type;
}

// BindableValueRoot checks identity before resolution. A mixed selection
// can detach its bindings even when one of the variables is unavailable.
function numberBinding(graph, node, start, end, field) {
  const variable = node.boundVariables[field];
  const ids = new Set();
  if (start === end) ids.add(variable);
  else {
    let cursor = start;
    for (const run of node.styleRuns) {
      if (run.start >= end) break;
      if (run.start + run.length <= start) continue;
      if (cursor < run.start) ids.add(variable);
      ids.add((run.style.boundVariables ?? node.boundVariables)[field]);
      cursor = run.start + run.length;
    }
    if (cursor < end) ids.add(variable);
  }
  if (ids.size > 1) return { state: "mixed" };
  const [id] = ids;
  if (id === undefined) return { state: "unbound" };
  const value = resolveEffectiveBindingValue({
    graph, getVariable: key => graph.variables.get(key), getCollection: key => graph.variableCollections.get(key),
  }, id, { nodeId: node.id, path: field });
  return Number.isFinite(value) ? { state: "bound", value } : { state: "unresolved" };
}

export function sizeBinding(graph, node, start, end) {
  const { state, value } = numberBinding(graph, node, start, end, "fontSize");
  return state === "bound" ? { sizeBinding: state, fontSize: value } : { sizeBinding: state };
}

// The menu keeps the file's spelling and the current slant. Distinct
// names can share one weight, including Book and Roman.
export function faceProperties(shown) {
  const faceName = textStyleName(shown);
  const own = styleSpelling(faceName);
  const known = fontManager.familyFacesSync(shown.fontFamily) ??
    Object.keys(FONT_WEIGHT_NAMES).map(value => standardFace(Number(value), shown.italic));
  const names = new Map();
  for (const { style } of known.filter(face => face.italic === shown.italic).sort((a, b) => a.weight - b.weight)) {
    const key = styleSpelling(style);
    if (!names.has(key)) names.set(key, key === own ? faceName : style);
  }
  names.set(own, faceName);
  return { faceName, faceNames: [...names.values()] };
}

// Match typography/axes.ts. Use the loaded family and slant, including
// named instance coordinates and optical size clamped to the font's range.
export function fontAxes(shown) {
  return drawnFontAxes({ family: shown.fontFamily, weight: shown.fontWeight, italic: shown.italic,
    fontSize: shown.fontSize, variations: shown.fontVariations,
    opticalSizeFromFontSize: shown.opticalSizeFromFontSize }) ?? [];
}

export function validAxisInput(input) {
  return typeof input?.tag === "string" && /^[ -~]{4}$/.test(input.tag) &&
    (Number.isFinite(input.value) && Number.isFinite(Math.fround(input.value)) ||
      input.tag === "opsz" && ["AUTO", "FIXED"].includes(input.value));
}

function axisChanges(node, start, end, layer, { tag, value }) {
  const offset = start === end ? 0 : start;
  const [shown] = characterStyles(node, offset, offset + 1);
  const axis = fontAxes(shown).find(item => item.tag === tag);
  if (!axis || (typeof value === "number" && (value < axis.min || value > axis.max))) return null;
  const changes = tag === "opsz" ? { opticalSizeFromFontSize: value === "AUTO" } : {};
  const rewrite = variations => {
    const rest = variations.filter(item => item.axis !== tag);
    if (value !== "AUTO") rest.push({ axis: tag, value: value === "FIXED" ? axis.value : value });
    return rest;
  };
  if (!layer) {
    const patch = { ...changes, fontVariations: rewrite(shown.fontVariations) };
    return start === end ? patch : { styleRuns: styleRunsWithPatch(node, start, end, patch) };
  }
  // A layer edit replaces one axis on every run that owns coordinates.
  // Passing fontVariations to layerTextStyleChanges would erase other axes.
  const styleRuns = node.styleRuns.map(run => run.style.fontVariations
    ? { ...run, style: { ...run.style, fontVariations: rewrite(run.style.fontVariations) } } : run);
  return { styleRuns, ...layerTextStyleChanges({ ...node, styleRuns }, changes),
    fontVariations: rewrite(node.fontVariations) };
}

export function lengthProperties(graph, node, start, end, shown) {
  const bindings = start === end ? node.boundVariables : shown.boundVariables;
  const result = { lineHeightMode: shown.lineHeight || bindings.lineHeight ? "FIXED" : "AUTO" };
  for (const key of ["lineHeight", "letterSpacing"]) {
    const { state, value } = numberBinding(graph, node, start, end, key);
    result[key + "Binding"] = state;
    result[key] = state === "bound" ? { value, unit: "PIXELS" } : shown[key];
  }
  return result;
}

function layerStyleChanges(graph, node, patch) {
  const changes = layerTextStyleChanges(node, patch);
  if (!("fontSize" in patch) || !changes.styleRuns) return changes;
  return { ...changes, ...resolvedRunBindings(graph, { ...node, ...changes }) };
}

// Match Vue text-edit/formatting.ts. A caret changes the base style.
// A selection needs every face that Core would assign within the range.
export function formattedContent(node, { start, end, toggle, input, layer }, graph) {
  if (panelProperty(toggle)) {
    if (toggle === "fontAxis") {
      const changes = axisChanges(node, start, end, layer, input);
      return changes && Object.keys(changes).some(key => !isEqual(node[key], changes[key])) ? changes : null;
    }
    if (isParagraphLength(toggle)) {
      // A layer edit clears only this field's paragraph overrides.
      const changes = layer
        ? { [toggle]: input, textParagraphs: paragraphStylesWithoutSpacing(node.textParagraphs, toggle) }
        : { textParagraphs: paragraphStylesInRange(node.textParagraphs, node.text, start, end,
            style => withParagraphSpacing(style, toggle, input)) };
      return Object.keys(changes).some(key => !isEqual(node[key], changes[key])) ? changes : null;
    }
    if (toggle === "listType") {
      const textParagraphs = paragraphStylesInRange(node.textParagraphs, node.text,
        layer ? 0 : start, layer ? node.text.length : end, style => withListType(style, input));
      return isEqual(node.textParagraphs, textParagraphs) ? null : { textParagraphs };
    }
    // Box properties apply to the whole layer even when text is selected.
    if (boxTitles.has(toggle)) {
      if (node[toggle] === input) return null;
      if (toggle === "textTruncation")
        return { textTruncation: input, derivedTextGlyphs: null, derivedLayout: null, textPicture: null };
      return { [toggle]: input };
    }
    // The panel toggles based on the first displayed character. The
    // underline shortcut below instead tests the entire selected range.
    let patch;
    const heightMode = toggle === "lineHeightMode";
    let detach = !heightMode;
    if (heightMode) {
      const offset = start === end ? 0 : start;
      const [shown] = characterStyles(node, offset, offset + 1);
      const bindings = start === end ? node.boundVariables : shown.boundVariables;
      if (input === "FIXED" && (shown.lineHeight || bindings.lineHeight)) return null;
      // The mode menu only unbinds when Auto replaces a displayed binding.
      detach = input === "AUTO" && !!bindings.lineHeight;
      patch = { lineHeight: input === "AUTO" ? null :
        { value: Math.round((shown.fontSize || 14) * 1.2), unit: "PIXELS" } };
      // LineHeightField sets the base directly for mode changes. Only
      // the numeric field asks layerChanges to replace every override.
      layer = false;
      toggle = "lineHeight";
    } else if (featureToggle(toggle) || toggle === "numberStyle" || toggle === "numberPosition") {
      const offset = start === end ? 0 : start;
      const [shown] = characterStyles(node, offset, offset + 1);
      const changes = toggle === "numberStyle" ? numberStyleChanges(input)
        : toggle === "numberPosition" ? numberPositionChanges(input) : { [toggle]: input };
      patch = { fontFeatures: withFeatures(shown.fontFeatures, changes) };
    } else if (faceEdit(toggle)) {
      const offset = start === end ? 0 : start;
      const [shown] = characterStyles(node, offset, offset + 1);
      const fontVariations = shown.opticalSizeFromFontSize ? [] : shown.fontVariations.filter(v => v.axis === "opsz");
      if (toggle === "fontFamily") {
        const known = fontManager.familyFacesSync(input);
        const face = known && nearestFamilyFace(known, shown.fontWeight, shown.italic);
        const fontWeight = face?.weight ?? shown.fontWeight, italic = face?.italic ?? shown.italic;
        const own = fontManager.ownFaceName(input, faceLoadKey(fontWeight, italic));
        patch = { fontFamily: own?.family ?? input, fontWeight, italic,
          ...(own && { fontStyle: own.style }), fontVariations };
      } else if (toggle === "fontFace") {
        if (!faceProperties(shown).faceNames.includes(input)) return null;
        const face = faceForStyle(shown.fontFamily, input, shown.italic);
        const fields = { fontWeight: face.weight, italic: face.italic, fontStyle: face.style };
        const own = fontManager.ownFaceName(shown.fontFamily, faceStyleKey(fields));
        patch = { ...fields, ...(own && { fontFamily: own.family, fontStyle: own.style }), fontVariations };
      } else {
        const bold = input === "BOLD";
        const weight = bold ? (shown.fontWeight >= 700 ? 400 : 700) : shown.fontWeight;
        const italic = bold ? shown.italic : !shown.italic;
        if (!fontManager.offersFace(shown.fontFamily, weight, italic)) return null;
        patch = bold ? { fontWeight: weight, fontVariations } : { italic, fontVariations };
      }
    } else if (toggle === "decoration") {
      const offset = start === end ? 0 : start;
      const [style] = characterStyles(node, offset, offset + 1);
      patch = { textDecoration: style.textDecoration === input ? "NONE" : input };
    } else if (toggle === "decorationStyle") patch = { textDecorationStyle: input };
    else if (toggle === "decorationSkipInk") patch = { textDecorationSkipInk: input };
    else if (toggle === "decorationColor")
      patch = { textDecorationFills: decorationFills(node, start === end ? 0 : start, input) };
    else if (isTextLength(toggle)) patch = { [toggle]: { value: input.value, unit: input.unit } };
    else if (toggle === "fontSize" || underlineLengths.has(toggle)) patch = { [toggle]: input };
    else patch = { textCase: input };
    if (detach && (toggle === "fontSize" || isTextLength(toggle))) {
      const { state: binding } = numberBinding(graph, node, start, end, toggle);
      if (binding === "unresolved" && !heightMode) return null;
      if (binding !== "unbound") {
        if (start !== end) {
          const { styleRuns } = rangeBindingChanges(graph, node, start, end, toggle, null);
          const updated = styleRunsWithPatch({ ...node, styleRuns }, start, end, patch);
          return isEqual(node.styleRuns, updated) ? null : { styleRuns: updated };
        }
        const boundVariables = { ...node.boundVariables };
        const variableBindingScales = { ...node.variableBindingScales };
        delete boundVariables[toggle];
        delete variableBindingScales[toggle];
        // Match the provider's detach before Core drops redundant overrides.
        const detached = { boundVariables, variableBindingScales };
        return { ...detached, ...(layer ? layerStyleChanges(graph, { ...node, ...detached }, patch) : patch) };
      }
    }
    // An inspector change on a closed layer clears overrides for that field.
    // During editing a caret changes the base, leaving ranges intact.
    const changes = start === end
      ? (layer ? layerStyleChanges(graph, node, patch) : patch)
      : { styleRuns: styleRunsWithPatch(node, start, end, patch) };
    return Object.keys(changes).some(key => !isEqual(node[key], changes[key])) ? changes : null;
  }
  if (toggle === "link") {
    // Core selection-style.ts links the whole text for a collapsed range.
    const hyperlink = linkFromInput(input);
    const [from, to] = start === end ? [0, node.text.length] : [start, end];
    const styleRuns = styleRunsWithPatch(node, from, to, { hyperlink });
    return isEqual(node.styleRuns, styleRuns) ? null : { styleRuns };
  }
  if (toggle === "check") {
    const paragraph = paragraphIndexAt(node.text, start);
    const style = paragraphStyleAt(node.textParagraphs, paragraph);
    if (style.listType !== "CHECKLIST") return null;
    return { textParagraphs: node.textParagraphs.with(paragraph, { ...style, checked: !style.checked }) };
  }
  if (toggle === "indent" || toggle === "outdent") {
    const delta = toggle === "indent" ? 1 : -1;
    const textParagraphs = paragraphStylesInRange(node.textParagraphs, node.text, start, end,
      style => style.listType === "NONE" ? style : withIndentation(style, style.indentation + delta));
    return isEqual(node.textParagraphs, textParagraphs) ? null : { textParagraphs };
  }
  if (toggle === "numbers" || toggle === "bullets") {
    const { text, textParagraphs } = node;
    const type = toggle === "numbers" ? "ORDERED" : "UNORDERED";
    const target = sharedListType(textParagraphs, ...paragraphRange(text, start, end)) === type ? "NONE" : type;
    return { textParagraphs: paragraphStylesInRange(textParagraphs, text, start, end, style => withListType(style, target)) };
  }
  const offers = (weight, italic) => fontManager.offersFace(node.fontFamily, weight, italic);
  if (start === end) {
    if (toggle === "underline") return { textDecoration: node.textDecoration === "UNDERLINE" ? "NONE" : "UNDERLINE" };
    if (toggle === "italic") return offers(node.fontWeight, !node.italic) ? { italic: !node.italic } : null;
    const fontWeight = node.fontWeight >= 700 ? 400 : 700;
    return offers(fontWeight, node.italic) ? { fontWeight } : null;
  }
  const { styleRuns, text } = node;
  const { runs } = toggle === "bold" ? toggleBoldInRange(styleRuns, start, end, node.fontWeight, text.length)
    : toggle === "italic" ? toggleItalicInRange(styleRuns, start, end, node.italic, text.length)
    : toggleDecorationInRange(styleRuns, start, end, "UNDERLINE", node.textDecoration, text.length);
  if (isEqual(runs, styleRuns)) return null;
  if (toggle === "underline") return { styleRuns: runs };
  // Imported ranges carry a face name. Like Core's whole-node updates,
  // discard it only where the effective weight or slant has changed.
  const before = characterOverrides(styleRuns, text.length);
  const after = characterOverrides(runs, text.length);
  const adjusted = [];
  for (const [i, style] of after.entries()) {
    if (i >= start && i < end) {
      const weight = style.fontWeight ?? node.fontWeight, italic = style.italic ?? node.italic;
      if (!offers(weight, italic)) return null;
      if ((before[i].fontWeight ?? node.fontWeight) !== weight || (before[i].italic ?? node.italic) !== italic)
        delete style.fontStyle;
    }
    appendStyleRun(adjusted, i, 1, style);
  }
  return { styleRuns: adjusted };
}

// Each range addresses the result of all preceding changes. Check the
// entire sequence before applying any part of it to the document.
// Kiwi strings terminate at NUL. Reject unsaveable input before preview or history.
export function validTextInput(text) {
  return typeof text === "string" && text.isWellFormed() && !text.includes("\0");
}

export function changedText(value, changes) {
  if (!Array.isArray(changes) || !changes.length) return null;
  for (const change of changes) {
    const { start, end, text } = change ?? {};
    if (!validTextInput(text) || !textRange(value, start, end)) return null;
    value = value.slice(0, start) + text + value.slice(end);
  }
  return value;
}

// Core's textSnapshotChanged compares only a subset of character fields.
// Links and variable bindings can differ even when the font is identical.
function textChanged(node, content) {
  return node.text !== content.text || !isEqual(node.styleRuns, content.styleRuns) ||
    !isEqual(node.textParagraphs, content.textParagraphs);
}

// As in Vue's text-edit/editing.ts, keep the first deleted character's
// overrides only while typing in this editing session.
export function editedContent(node, changes, emptied = {}) {
  let content = node;
  for (const { start, end, text } of changes) {
    if (content.text.slice(start, end) === text) continue;
    const next = replacedText(content, [{ start, end }], text, { keepCase: false });
    if (!next.text.length) emptied = getStyleAt(content.styleRuns, 0);
    if (!content.text.length) next.styleRuns = insertRunsWithStyle([], 0, text.length, emptied);
    content = next;
  }
  return content !== node && textChanged(node, content) ? content : null;
}

export function canResizeLabel(node) {
  return node.width > 0 && Math.abs(node.skew) < 90;
}

// Keep range formatting and host editing gated until their overlays
// can follow the path. Core needs local outlines to replace lettering.
export function replaceablePath(node, page) {
  return node?.type === "TEXT" && node.parentId === page && node.visible && !node.locked &&
    !node.internalOnly && !node.isMask && node.textPathData && node.textPathBox &&
    node.derivedTextGlyphs?.length && !node.styleRuns.length && !node.textParagraphs.length &&
    !node.strokes.length && !node.strokeGeometry.length && !node.fillGeometry.length &&
    !node.rotation && !node.skew && !node.flipX && !node.flipY && isPathTextEditable(node);
}

export function validPathText(text) {
  return typeof text === "string" && !!text.trim() && !/[\r\n]/.test(text);
}

export function editableLabel(node, page, graph) {
  return node?.type === "TEXT" && !node.locked && node.visible &&
    !node.internalOnly && !node.isMask && !node.textPathData && (node.textAutoResize === "NONE" ||
      ((node.textAutoResize === "HEIGHT" || node.textAutoResize === "WIDTH_AND_HEIGHT") &&
        canResizeLabel(node))) && (node.parentId === page || (graph && (boundTextTarget(graph, node, page) || boardTextTarget(graph, node, page))));
}

function boardTextTarget(graph, node, page) {
  const parent = graph.getNode(node.parentId);
  if (!parent || parent.parentId !== page || (parent.type !== "STICKY" && parent.type !== "SHAPE_WITH_TEXT")) return false;
  if (parent.locked || !parent.visible || parent.internalOnly || parent.isMask) return false;
  return generatedFrameText(graph, parent)?.id === node.id;
}

export function selectedTextTarget(graph, selection, page) {
  if (selection.length !== 1) return null;
  const node = graph.getNode(selection[0]);
  if (editableLabel(node, page, graph)) return node.id;
  if (node && (node.type === "STICKY" || node.type === "SHAPE_WITH_TEXT")) {
    const label = generatedFrameText(graph, node);
    if (label && editableLabel(label, page, graph)) return label.id;
  }
  return null;
}

function boundTextTarget(graph, node, page) {
  const propertyId = node.componentPropertyReferences.find(reference => reference.field === "TEXT")?.propertyId;
  if (!propertyId || graph.pageOf(node.id) !== page ||
      graph.closest(node.id, layer => layer.id !== page &&
        (layer.locked || !layer.visible || layer.internalOnly || layer.isMask)) ||
      !getNodeEditCapability(graph, node.id).editable) return false;
  const defines = definitions => definitions.some(definition => definition.id === propertyId && definition.type === "TEXT");
  const context = componentAuthoringContext(graph, node.id);
  return context ? context.owners.some(owner => defines(owner.componentPropertyDefinitions))
    : !!graph.closest(node.parentId, item => item.type === "INSTANCE" && defines(componentPropertyDefinitions(graph, item)));
}

// Imported rows without auto layout retain each slide's row-relative position.
// Preserve it unless it would cover a slide already in the destination.
function avoidSlideOverlap(graph, slide, destination) {
  if (destination.layoutMode !== "NONE") return;
  const moving = rectToVisualBounds(getNodeWorldBounds(slide));
  const occupied = graph.getChildren(destination.id)
    .filter(node => node.type === "SLIDE" && node.id !== slide.id).map(getNodeWorldBounds);
  if (!occupied.some(box => intersectVisualBounds(moving, rectToVisualBounds(box)))) return;
  const bounds = computeBounds(occupied);
  graph.updateNode(slide.id, { x: slide.x + (bounds.x + bounds.width - moving.minX) });
}

function slideBesideIndex(graph, row, id, anchor, side) {
  const children = row.childIds.filter(child => child !== id);
  let index = children.indexOf(anchor);
  if (side !== "before") return index + 1;
  while (index > 0 && graph.getNode(children[index - 1]).type !== "SLIDE") index--;
  return index;
}

function sectionBounds(graph, row) {
  const children = graph.getChildren(row.id).map(child => {
    const bounds = getNodeWorldBounds(child);
    return { ...bounds, x: row.x + bounds.x, y: row.y + bounds.y };
  });
  return computeBounds([row, ...children]);
}

class LockedSection extends Error {}

// Carry a wrap's displacement through the sections it reaches, in canvas
// order. Each section stops affecting its neighbors at its own new bottom.
function fitWrappedSection(graph, grid, row) {
  const sections = graph.getChildren(grid.id)
    .filter(node => node.id !== row.id && node.y >= row.y)
    .map(node => ({ node, bounds: sectionBounds(graph, node) }))
    .sort((a, b) => a.bounds.y - b.bounds.y);
  const growing = sectionBounds(graph, row);
  const bottom = growing.y + growing.height;
  const clearance = bottom + Math.max(0, grid.itemSpacing);
  let height = Math.max(grid.height, bottom);
  let active = [{ ...growing, bottom: clearance }];
  let shift = 0;
  for (const { node, bounds } of sections) {
    active = active.filter(box => box.bottom > bounds.y);
    if (!active.length) break;
    if (!active.some(box => box.x < bounds.x + bounds.width && bounds.x < box.x + box.width)) continue;
    if (node.locked || !getNodeEditCapability(graph, node.id).editable) throw new LockedSection();
    // Preserve spacing between the displaced sections as a group.
    if (!shift) shift = clearance - bounds.y;
    graph.updateNode(node.id, { y: node.y + shift });
    const shiftedBottom = bounds.y + bounds.height + shift;
    active.push({ ...bounds, bottom: shiftedBottom });
    height = Math.max(height, shiftedBottom);
  }
  graph.updateNode(grid.id, { height });
}

// In a manual grid sibling order need not match vertical order. Use the gap
// above the anchor, making room below it only for the missing height.
function placeManualSection(graph, grid, row, slide, beforeId) {
  const anchorY = beforeId ? graph.getNode(beforeId).y : Infinity;
  const gap = Math.max(0, grid.itemSpacing);
  let bottom = -Infinity, top = Infinity, end = -Infinity;
  const following = [];
  for (const sibling of graph.getChildren(grid.id)) {
    if (sibling.id === row.id) continue;
    let minY = sibling.y, maxY = sibling.y + sibling.height;
    for (const child of graph.getChildren(sibling.id)) {
      const bounds = getNodeWorldBounds(child);
      minY = Math.min(minY, sibling.y + bounds.y);
      maxY = Math.max(maxY, sibling.y + bounds.y + bounds.height);
    }
    if (sibling.y < anchorY) bottom = Math.max(bottom, maxY);
    else {
      following.push(sibling);
      top = Math.min(top, minY);
      end = Math.max(end, maxY);
    }
  }
  const y = beforeId ? Math.max(0, bottom + gap, top - slide.height - gap) : Math.max(0, bottom) + gap;
  const shift = Math.max(0, y + slide.height + gap - top);
  if (shift) {
    for (const sibling of following) graph.updateNode(sibling.id, { y: sibling.y + shift });
  }
  // Stretch across the available width as in Core's vertical grid, so the
  // next slide placed here can sit beside the first one.
  const width = Math.max(grid.width, slide.width);
  graph.updateNode(row.id, { y, width, height: slide.height });
  graph.updateNode(grid.id, { width, height: Math.max(grid.height, y + slide.height, end + shift) });
}

function row({ id, parentId, name, x, y, width, height, opacity, locked, type, childIds, guides }) {
  return { id, parentId, name, x, y, width, height, opacity,
    ...(locked && { locked }),
    ...(type === "FRAME" && guides.length && { guides: structuredClone(guides) }),
    ...((type === "FRAME" || type === "SECTION") && !childIds.length && { emptyFrame: true }) };
}

// New documents can use an isolated GUID generator in a test.
export function openDocument(doc, generateId) {
  return bindDocument(doc, new SceneGraph(generateId));
}

export function insertLine(editor, page, { name, x, y, width, rotation }, id) {
  return editor.recordEdit({ label: "Create line", selection: "keep" }, () =>
    editor.graph.createNode("LINE", page, {
      name, x, y, width, height: 0, rotation, fills: [],
      strokes: [{ type: "SOLID", color: { r: 0, g: 0, b: 0, a: 1 }, opacity: 1, visible: true, weight: 1, align: "CENTER" }],
    }, id).id);
}

// Adopt the reader's graph directly so the writer retains its original archive.
export function bindDocument(doc, graph, insertShape, initiallyDirty = false, canCreateShape = () => true,
  canPositionLayer = () => true) {
  if (!key(doc)) throw new TypeError("document id");
  const incarnation = uuid();
  let editor = createEditor({ graph });
  let flushConnectors = trackConnectorRouting(editor);
  let vector = createVectorController(editor);
  let firstPage = editor.state.currentPageId;
  let history = editor.undo;
  // Scoped attachments can reverse only the steps they created.
  const scopedEditOwners = new WeakMap();
  // A nested slide is picked in the DECK inspector, independently of canvas selection.
  const slidePicks = new WeakMap();
  const trackedUndoSteps = new WeakMap();
  const stopTrackingUndo = editor.onEditorEvent("history:changed", (change, step) => {
    const tracked = trackedUndoSteps.get(step);
    if (!tracked) return;
    if (change === "undo") tracked.state = "undone";
    if (change === "redo") tracked.state = "applied";
  });
  const views = new Map();
  const replies = new Map();
  const journal = [];
  const shaderFrameAliases = new Map();
  let revision = 0,
    sequence = 0,
    closed = false,
    picker = null,
    typing = null,
    moveGesture = null;
  let saved = initiallyDirty ? Symbol("unwritten repair") : null,
    saving = null;
  let shaderDrawQueue = Promise.resolve();
  let specWork, documentReaders = 0;
  let roomBinding, roomEdits = 0, savedRoomEdits = 0;
  // After Core trims history, undoing every remaining step no longer
  // returns to the original document.
  let floor = null,
    delta = null;
  const cursor = () => history.peekUndo()?.id ?? floor;
  const rows = (page) => graph.getChildren(page).map(row);
  function rectangleParent(page, id) {
    if (!key(id)) return false;
    let node = graph.getNode(id);
    if (node?.type !== "FRAME") return false;
    const seen = new Set();
    while (node && !seen.has(node.id) && node.visible && !node.locked && !node.internalOnly) {
      if (node.parentId === page) return true;
      if (node.type === "CANVAS") break;
      seen.add(node.id);
      node = graph.getNode(node.parentId);
    }
    return false;
  }
  function liveError(page, id) {
    if (graph.getNode(id)?.parentId !== page) return "unknown-layer";
    return getNodeEditCapability(graph, id).reason ?? null;
  }
  function moveError(page, id, selection = []) {
    const node = graph.getNode(id);
    return movableNestedFrame(graph, node, page) ||
      (selection.includes(id) && movableNestedRectangle(graph, node, page))
      ? getNodeEditCapability(graph, id).reason ?? null : liveError(page, id);
  }
  function shaderLayer(page, id) {
    const node = graph.getNode(id);
    return node && id !== page && graph.pageOf(id) === page &&
      !graph.closest(id, layer => layer.locked || layer.internalOnly || layer.isMask) ? node : null;
  }
  // A frame child can be selected without becoming a top-level edit target.
  // Its parent still owns the raster and the document delta.
  function selectable(page, id) {
    const node = graph.getNode(id);
    if (!node || node.internalOnly) return false;
    if (node.parentId === page) return true;
    if (node.type === "INSTANCE") {
      if (frameLibraryInstance(graph, node, page)) return true;
      // Add instance selects the new child. Only the slot's own children are editable here.
      const scope = slotScope(graph, node.parentId);
      if (scope.kind === "slot" && scope.instance.parentId === page && scope.frame.id === node.parentId &&
          ownsSlotContent(graph, scope.frame) && !graph.closest(id, layer => layer.internalOnly)) return true;
    }
    if (node.type === "SLIDE" && deckSlideTarget(graph, page, id)) return true;
    const slide = !node.isMask && graph.closest(node.parentId, ancestor => ancestor.type === "SLIDE" ||
      ancestor.internalOnly || ancestor.isMask);
    if (slide?.type === "SLIDE" && deckSlideTarget(graph, page, slide.id)) return true;
    if (slotOwner(graph, node)?.parentId === page &&
      !graph.closest(id, layer => layer.internalOnly)) return true;
    if (editableLabel(node, page, graph)) return true;
    if (["GROUP", "VECTOR", "TEXT", "BOOLEAN_OPERATION"].includes(node.type) &&
        !node.isMask && vectorArtworkParent(page, node)) return true;
    if (node.type === "VECTOR" && !node.isMask) {
      const parent = graph.getNode(node.parentId);
      if (parent?.parentId === page && plainFrame(parent)) return true;
    }
    if (selectableFrameShapes.has(node.type) && !node.isMask) {
      if (plainFrameAncestry(graph, node.parentId, page)) return true;
      const frame = graph.getNode(node.parentId);
      if (frame?.layoutMode === "HORIZONTAL" && !node.skew && node.type !== "GROUP" &&
          graph.getChildren(frame.id).some(child => frameLibraryInstance(graph, child, page))) return true;
    }
    if (node.type === "RECTANGLE" && rectangleParent(page, node.parentId)) return true;
    // Frame navigation reaches every frame placed in sections, however deep.
    if (frameTypes.has(node.type)) {
      const sections = new Set();
      let section = graph.getNode(node.parentId);
      while (section?.type === "SECTION" && !section.internalOnly && !sections.has(section.id)) {
        if (section.parentId === page) return true;
        sections.add(section.id);
        section = graph.getNode(section.parentId);
      }
    }
    if (!["RECTANGLE", "FRAME", "TEXT"].includes(node.type)) return false;
    // Read-only drill-in follows plain frames only. Stop at a foreign
    // page, internal layer, broken link or cycle in imported ancestry.
    const seen = new Set([node.id]);
    let parent = node.parentId;
    while (parent && !seen.has(parent)) {
      const frame = graph.getNode(parent);
      if (frame?.type === "SECTION") {
        // Section navigation follows the same frame ancestry as page
        // navigation. A leaf must still belong to a frame.
        return !frame.internalOnly && frame.parentId === page &&
          (node.type === "FRAME" || node.parentId !== parent);
      }
      if (frame?.type !== "FRAME" || frame.internalOnly) return false;
      // The font notice can select labels through closed frames.
      // Edit authorization still requires a page child.
      if (frame.parentId === page) return true;
      seen.add(parent);
      parent = frame.parentId;
    }
    return false;
  }
  const header = () => ({ doc, incarnation, revision, sequence });
  const refuse = (reason) => ({ ...header(), reason });
  function assertReadable() {
    if (specWork) throw new Error("spec-busy");
  }

  async function readDocumentState(read) {
    assertReadable();
    documentReaders++;
    try {
      return await read();
    } finally {
      documentReaders--;
    }
  }
  function exportSettings(view) {
    const projection = projectExportSettings(graph, view.page, view.selection);
    const result = view.exportResult;
    const warnings = result?.revision === revision && result.visit === view.visit &&
      isEqual(result.target, projection.target) ? structuredClone(result.warnings) : [];
    return { ...projection, warnings };
  }

  function metadata(view) {
    return {
      ...header(),
      documentKind: graph.documentKind,
      page: view.page,
      guides: structuredClone(graph.getNode(view.page).guides),
      visit: view.visit,
      view: view.id,
      attachment: view.token,
      access: view.access,
      selection: [...view.selection],
      canVectorizeImage: canVectorizeSelection(view),
      exportSettings: exportSettings(view),
      ...projectStatuses(graph, view.page, view.selection, selectable),
      camera: { ...view.camera },
      dirty: cursor() !== saved || roomEdits !== savedRoomEdits,
      undo: allowed(view, "undo") ? history.undoLabel : null,
      redo: allowed(view, "redo") ? history.redoLabel : null,
    };
  }

  function snapshot(view) {
    const state = { ...metadata(view), rows: rows(view.page),
      typingRecorded: typing?.view === view.token ? history.peekUndo()?.coalesceKey === typing.key : undefined };
    if (view.access === "edit" && view.selection.length && view.selection.every(id => {
      const node = graph.getNode(id);
      return vectorTarget(view.page, id) && getNodeEditCapability(graph, node.id).editable;
    })) {
      const endpoints = vector.inspectStrokeEndpoints(view.selection);
      if (endpoints?.kind === "pair") state.vectorEndpoints = {
        ...endpoints, start: endpoints.start ?? "MIXED", end: endpoints.end ?? "MIXED",
      };
      else if (endpoints) state.vectorEndpoints = { ...endpoints, cap: endpoints.cap ?? "MIXED" };
      const node = view.selection.length === 1 ? graph.getNode(view.selection[0]) : null;
      if (node?.type === "VECTOR" && node.vectorNetwork?.vertices.length) {
        state.vectorVertices = node.vectorNetwork.vertices.map(({ cornerRadius }, index) => ({
          index, cornerRadius: cornerRadius ?? 0,
        }));
        const path = vector.inspectOpenPath(node.id);
        if (path) state.openVectorPath = path;
      }
    }
    return state;
  }

  function vectorArtworkParent(page, node, forEdit = false) {
    const seen = new Set([node.id]);
    for (let parent = graph.getNode(node.parentId); parent && !seen.has(parent.id); parent = graph.getNode(parent.parentId)) {
      if ((forEdit && parent.locked) || !vectorArtworkChildren(graph, parent)) return false;
      if (plainFrameAncestry(graph, parent.parentId, page)) return true;
      seen.add(parent.id);
    }
    return false;
  }

  function vectorTarget(page, id, nested = true, image = false) {
    const node = graph.getNode(id);
    return node && !node.locked && !node.internalOnly && !node.isMask &&
      (node.parentId === page || (nested && (
        (node.type === "VECTOR" && vectorArtworkParent(page, node, true)) ||
        (image && node.type === "RECTANGLE" && plainFrameAncestry(graph, node.parentId, page))
      )));
  }

  function imageVectorTarget(page, id) {
    return vectorTarget(page, id, true, true) && getNodeEditCapability(graph, id).editable;
  }

  function canVectorizeSelection({ access, page, selection }) {
    if (access !== "edit" || selection.length !== 1) return false;
    const [id] = selection;
    return Boolean(imageVectorTarget(page, id) && vector.canVectorizeImage(id));
  }

  function guideOwner(page, id) {
    if (id === undefined) return graph.getNode(page);
    const frame = graph.getNode(id);
    return frame?.type === "FRAME" && !frame.internalOnly && frame.parentId === page ? frame : null;
  }

  function validateVector(page, { op, id, ids, points, closed, straight, operation, end, cap, vertexIndex, radius, endpoint, tangent, imageHash, svg }) {
    const pen = op === "penCommit";
    if (pen || op === "pencilCommit") {
      if (pen ? closed !== undefined && typeof closed !== "boolean" : straight !== undefined && typeof straight !== "boolean")
        return "invalid";
      return Array.isArray(points) && points.length >= (pen && closed ? PEN_CLOSE_MIN_POINTS : 2) &&
        Array.from(points).every(point => point && finite(point.x, point.y) &&
          (!pen || point.tangent === undefined || finite(point.tangent?.dx, point.tangent?.dy))) ? null : "invalid";
    }
    switch (op) {
      case "vectorizeImage":
        if (!key(id) || !key(imageHash) || !key(svg)) return "invalid";
        return imageVectorTarget(page, id) ? null : "unknown-layer";
      case "boolean":
        if (!booleanLabels.has(operation)) return "invalid";
        break;
      case "setStrokeEndpoint":
        if (!["start", "end", "all"].includes(end) || !endpointCaps.has(cap)) return "invalid";
        break;
      case "flatten":
      case "swapStrokeEndpoints":
        break;
      case "closeOpenPath":
        if (!Number.isSafeInteger(endpoint) || endpoint < 0 ||
            (tangent !== undefined && !finite(tangent?.dx, tangent?.dy))) return "invalid";
        ids = [id];
        break;
      case "setVertexCornerRadius":
        if (!Number.isInteger(vertexIndex) || vertexIndex < 0 || !finite(radius) || radius < 0) return "invalid";
        // Fall through: this and reversal address one layer.
      case "reverseOpenPath":
        ids = [id];
        break;
      default:
        return "invalid";
    }
    if (!Array.isArray(ids) || !ids.length || new Set(ids).size !== ids.length ||
        !Array.from(ids).every(key)) return "invalid";
    if (op === "boolean") {
      const nodes = ids.map(id => graph.getNode(id));
      if (nodes.some(node => !node || node.locked || node.internalOnly || node.isMask ||
          (node.parentId !== page && !(selectable(page, node.id) && plainFrameAncestry(graph, node.parentId, page)))))
        return "unknown-layer";
      return nodes.length >= 2 && nodes.every(node => node.parentId === nodes[0].parentId) ? null : "vector-refused";
    }
    return ids.every(id => vectorTarget(page, id, op !== "flatten")) ? null : "unknown-layer";
  }

  // Validate the whole batch before touching history. Batches group absolute
  // positions, so a malformed inner move cannot leave a partially applied edit.
  function validate(page, intent, selection, depth = 0, gestured = false) {
    if (!intent || typeof intent !== "object" || depth > 16) return "invalid";
    const { kind, id, x, y, width, height, name, zoom, value, items } = intent;
    if (depth && kind !== "move" && kind !== "batch") return "invalid";
    if ((kind === "move" || kind === "batch") && Object.hasOwn(intent, "gesture")) {
      if (!key(intent.gesture)) return "invalid";
      gestured = true;
    }
    switch (kind) {
      case "removeGuide":
      case "moveGuide": {
        const owner = guideOwner(page, intent.from);
        if (!owner || (kind === "moveGuide" && !guideOwner(page, intent.to))) return "unknown-layer";
        if (!Number.isInteger(intent.index) || intent.index < 0 || intent.index >= owner.guides.length) return "invalid";
        const guide = owner.guides[intent.index];
        // Core edits by id. Refuse ambiguous source ids and never
        // discard an imported FIG GUID to resolve a conflict.
        if (owner.guides.some((g, i) => i !== intent.index && g.id === guide.id)) return "invalid";
        if (kind === "removeGuide") return null;
        const to = guideOwner(page, intent.to);
        if (to !== owner && guide.figGuid && to.guides.some(g => g.id === guide.id)) return "invalid";
        return finite(intent.position) ? null : "invalid";
      }
      case "addFrameGuide":
        if (!key(id) || !guideOwner(page, id)) return "unknown-layer";
        return (intent.axis === "x" || intent.axis === "y") && finite(intent.position) ? null : "invalid";
      case "addPageGuide":
        return (intent.axis === "x" || intent.axis === "y") && finite(intent.position) ? null : "invalid";
      case "create":
        if (Object.hasOwn(intent, "parentId") &&
            ((intent.shape !== undefined && intent.shape !== "RECTANGLE") ||
              !rectangleParent(page, intent.parentId))) return "invalid";
        if (intent.shape === "LINE") {
          return key(name) && finite(x, y, width, intent.rotation) && width > 0 && width <= 4096 &&
            height === 0 && Math.abs(intent.rotation) <= 180 ? null : "invalid";
        }
        return (intent.shape === undefined || intent.shape === "RECTANGLE" || intent.shape === "ELLIPSE" ||
          intent.shape === "FRAME" || intent.shape === "SECTION" || intent.shape === "POLYGON" ||
          intent.shape === "STAR" || intent.shape === "TEXT") &&
          key(name) && finite(x, y, width, height) && width > 0 && height > 0 &&
          ((intent.shape === undefined || intent.shape === "RECTANGLE") ||
            (width <= 4096 && height <= 4096)) &&
          canCreateShape(intent)
          ? null
          : "invalid";
      case "vector":
        return validateVector(page, intent);
      case "select":
        return Array.isArray(intent.ids) && intent.ids.every(id => selectable(page, id)) ? null : "unknown-layer";
      case "camera":
        return finite(x, y, zoom) && zoom > 0 ? null : "invalid";
      case "boardListShorthand": {
        const node = graph.getNode(id);
        if (!editableLabel(node, page, graph)) return "unknown-layer";
        const { reason } = getNodeEditCapability(graph, id);
        return reason ?? (validOffsets(node.text, intent.caret, intent.caret) ? null : "invalid");
      }
      case "setStatus":
      case "statusWorkflow":
        return statusError(graph, page, intent);
      case "replaceFindMatches": {
        const { matches, replacement, keepCase } = intent;
        if (!Array.isArray(matches) || !validTextInput(replacement) || typeof keepCase !== "boolean") return "invalid";
        const byNode = new Map();
        for (const match of matches) {
          if (!match || typeof match !== "object" || Array.isArray(match)) return "invalid";
          const { pageId, nodeId, field, start, end, text } = match;
          if (!key(pageId) || !key(nodeId) || (field !== "text" && field !== "name") ||
              typeof text !== "string" || !validOffsets(text, start, end)) return "invalid";
          if (field !== "text") continue;
          const group = byNode.get(nodeId);
          if (!group) byNode.set(nodeId, { text, ranges: [[start, end]] });
          else {
            if (group.text !== text) return "invalid";
            group.ranges.push([start, end]);
          }
        }
        for (const { ranges } of byNode.values()) {
          ranges.sort((a, b) => a[0] - b[0]);
          for (let i = 1; i < ranges.length; i++) if (ranges[i][0] < ranges[i - 1][1]) return "invalid";
        }
        return null;
      }
      case "formatText":
      case "editText":
      case "replaceText": {
        const node = graph.getNode(id);
        if (!editableLabel(node, page, graph) && !(kind === "replaceText" && replaceablePath(node, page)))
          return "unknown-layer";
        if (kind === "formatText") {
          const { toggle, start, end } = intent;
          if (toggle === "textAutoResize" && !canResizeLabel(node)) return "invalid";
          // Paragraph operations only count newlines. Core can place the
          // caret inside a cluster, which is safe unless we edit its runs.
          if (["numbers", "bullets", "indent", "outdent"].includes(toggle))
            return validOffsets(node.text, start, end) ? null : "invalid";
          if (panelProperty(toggle)) {
            const value = intent.input;
            const valid = panelChoices.has(toggle) ? panelChoices.get(toggle).includes(value)
              : detailTags.has(toggle) ? typeof value === "boolean"
              : isParagraphLength(toggle) ? validParagraphLength(value)
              : isTextLength(toggle) ? validTextLength(toggle, value)
              : toggle === "fontFace" || toggle === "fontFamily" ? key(value) && value.isWellFormed() && !value.includes("\0")
              : toggle === "fontAxis" ? validAxisInput(value)
              : toggle === "fontSize" ? validFontSize(value)
              : toggle === "maxLines" ? validMaxLines(value)
              : toggle === "decorationColor" ? validDecorationColor(value) : validUnderlineLength(toggle, value);
            return valid &&
              (intent.layer === undefined || (intent.layer === true && start === 0 && end === 0)) &&
              (toggle === "listType" || isParagraphLength(toggle) ? validOffsets : textRange)(node.text, start, end) ? null : "invalid";
          }
          if (toggle === "link")
            // The FIG writer cannot encode embedded NULs. Check that the
            // target survives UTF-8 encoding before adding it to history.
            return typeof intent.input === "string" && intent.input.isWellFormed() && !intent.input.includes("\0") &&
              linkFromInput(intent.input) !== undefined && textRange(node.text, start, end) ? null : "invalid";
          if (toggle === "check") return start === end && validOffsets(node.text, start, end) ? null : "invalid";
          return ["bold", "italic", "underline"].includes(toggle) && textRange(node.text, start, end) ? null : "invalid";
        }
        const result = changedText(node.text, kind === "editText" ? intent.changes : [intent]);
        if (result === null || (kind === "editText" && result !== intent.text)) return "invalid";
        if (node.textPathData && !validPathText(result)) return "invalid";
        return null;
      }
      case "move":
        if (gestured && graph.closest(id, layer => layer.id !== page && layer.locked)) return "locked";
        return moveError(page, id, selection) ?? (finite(x, y) ? null : "invalid");
      case "duplicate": {
        const node = graph.getNode(id);
        if (!node?.parentId || node.type === "CANVAS" || graph.pageOf(id) !== page) return "unknown-layer";
        if (graph.closest(id, layer => layer.id !== page && layer.locked)) return "locked";
        if (!node.visible || node.internalOnly || node.isMask || !selectable(page, id) ||
            !plainFrameAncestry(graph, node.parentId, page)) return "unknown-layer";
        return finite(x, y) ? null : "invalid";
      }
      case "resize": {
        const node = graph.getNode(id), { width, height } = intent;
        if (node?.parentId === page && node.locked) return "locked";
        if (!resizableLayer(node, page)) return "unknown-layer";
        return finite(x, y, width, height) && width > 0 && height > 0 ? null : "invalid";
      }
      case "reparent": {
        if (!key(id) || !key(intent.parentId)) return "invalid";
        if (intent.index !== undefined && (!Number.isInteger(intent.index) || intent.index < 0)) return "invalid";
        const node = graph.getNode(id), target = graph.getNode(intent.parentId);
        if (!node || !target || id === page || graph.pageOf(id) !== page ||
            (intent.parentId !== page && graph.pageOf(intent.parentId) !== page) ||
            node.internalOnly || node.isMask || target.internalOnly || target.isMask) return "unknown-layer";
        if (id === intent.parentId || graph.isDescendant(intent.parentId, id) ||
            createsComponentCycle(graph, id, intent.parentId)) return "cycle";
        if (graph.closest(id, layer => layer.id !== page && layer.locked) ||
            (intent.parentId !== page && graph.closest(intent.parentId, layer => layer.id !== page && layer.locked)))
          return "locked";
        if (!node.visible || isTransformed(node) || (node.type === "FRAME" && node.layoutMode !== "NONE") ||
            !plainFrameAncestry(graph, node.parentId, page) || !plainFrameAncestry(graph, intent.parentId, page))
          return "unknown-layer";
        return null;
      }
      case "batch":
        if (!Array.isArray(items) || !items.length) return "invalid";
        for (const item of items) {
          const error = validate(page, item, selection, depth + 1, gestured);
          if (error) return error;
        }
        return null;
      case "opacity":
        return liveError(page, id) ?? (finite(value) && value >= 0 && value <= 1 && key(intent.gesture) ? null : "invalid");
      case "slideNotes":
        if (!key(id) || typeof intent.notes !== "string") return "invalid";
        if (!slideNotesTarget(graph, page, id)) return "unknown-layer";
        return getNodeEditCapability(graph, id).reason ?? null;
      case "slideSkip":
        if (!key(id) || typeof intent.skipped !== "boolean") return "invalid";
        if (!deckSlideTarget(graph, page, id)) return "unknown-layer";
        return getNodeEditCapability(graph, id).reason ?? null;
      case "slideAddFirst": {
        if (id !== undefined) return "invalid";
        const target = emptyDeckTarget(graph, page);
        if (!target) return "invalid";
        if (target.locked) return "locked";
        return getNodeEditCapability(graph, target.id).reason ?? null;
      }
      case "slideAdd":
      case "slideDuplicate":
      case "slideDelete":
        if (!key(id)) return "invalid";
        if (!deckSlideTarget(graph, page, id)) return "unknown-layer";
        if (graph.closest(id, node => node.id !== page && node.locked)) return "locked";
        return getNodeEditCapability(graph, id).reason ?? null;
      case "slideResize": {
        const { width, height, fit } = intent;
        if (!key(id) || !finite(width, height) || width < 1 || height < 1 ||
            (fit !== "scale" && fit !== "constraints")) return "invalid";
        const slide = deckSlideTarget(graph, page, id);
        if (!slide) return "unknown-layer";
        if (graph.closest(id, node => node.id !== page && node.locked)) return "locked";
        return getNodeEditCapability(graph, id).reason ?? null;
      }
      case "slideNewRow": {
        const { beforeId } = intent;
        if (!key(id) || (beforeId != null && !key(beforeId))) return "invalid";
        const slide = deckSlideTarget(graph, page, id);
        if (!slide) return "unknown-layer";
        if (graph.closest(id, node => node.id !== page && node.locked)) return "locked";
        const target = deckSlideEditorRows(graph, page).find(entry => entry.id === id);
        if (!target) return "invalid";
        if (beforeId) {
          const anchor = graph.getNode(beforeId);
          const source = graph.getNode(slide.parentId);
          if (anchor?.type !== "SLIDE_ROW" || anchor.parentId !== source.parentId) return "unknown-layer";
          const error = getNodeEditCapability(graph, beforeId).reason;
          if (error) return error;
          const rows = deckRowTargets(graph, page, rowId => getNodeEditCapability(graph, rowId).editable);
          const before = rows.find(row => row.id === beforeId);
          if (!before) return "locked";
          if (target.onlySlide && [target.rowNumber, target.rowNumber + 1].includes(before.rowNumber)) return "invalid";
        } else if (!target.canMoveToNewRow) return "invalid";
        return getNodeEditCapability(graph, id).reason ?? null;
      }
      case "slideMoveRow": {
        const { afterId, besideId, side } = intent;
        if (!key(id)) return "invalid";
        if (besideId !== undefined) {
          if (!key(besideId) || afterId !== undefined || !["before", "after"].includes(side)) return "invalid";
        } else if (!key(afterId) || side !== undefined) return "invalid";
        const slide = deckSlideTarget(graph, page, id);
        const anchor = deckSlideTarget(graph, page, besideId ?? afterId);
        if (!slide || !anchor) return "unknown-layer";
        if (slide.id === anchor.id || (afterId && slide.parentId === anchor.parentId)) return "invalid";
        if (graph.closest(id, node => node.id !== page && node.locked) ||
            graph.closest(anchor.id, node => node.id !== page && node.locked)) return "locked";
        if (slide.parentId === anchor.parentId) {
          const row = graph.getNode(slide.parentId);
          if (slideBesideIndex(graph, row, id, anchor.id, side) === row.childIds.indexOf(id)) return "invalid";
        }
        if (afterId) {
          const target = deckSlideEditorRows(graph, page).find(entry => entry.id === id);
          if (target?.previousRowEndId !== afterId && target?.nextRowEndId !== afterId) return "invalid";
        }
        return getNodeEditCapability(graph, id).reason ?? getNodeEditCapability(graph, anchor.id).reason ?? null;
      }
      case "slideReorder": {
        if (!key(id) || !key(intent.besideId)) return "invalid";
        const slide = deckSlideTarget(graph, page, id);
        const beside = graph.getNode(intent.besideId);
        if (!slide || beside?.type !== "SLIDE" || beside.parentId !== slide.parentId) return "unknown-layer";
        const siblings = graph.getChildren(slide.parentId).filter(node => node.type === "SLIDE");
        const index = siblings.indexOf(slide);
        if (Math.abs(index - siblings.indexOf(beside)) !== 1) return "invalid";
        if (slide.locked || beside.locked) return "locked";
        return getNodeEditCapability(graph, id).reason ?? getNodeEditCapability(graph, beside.id).reason ?? null;
      }
      case "setShaderPaint": {
        const targets = shaderPaintTargets(intent);
        const { list, index, preset } = intent;
        if (!targets.length || (list !== "fills" && list !== "strokes") ||
            !Number.isInteger(index) || index < 0 || !drawableFill(preset))
          return "invalid";
        for (const target of targets) {
          const node = shaderLayer(page, target);
          if (!node) return "unknown-layer";
          if (!node[list][index]) return "invalid";
        }
        return null;
      }
      case "setShaderEffect":
      case "setShaderEffects": {
        const node = shaderLayer(page, id);
        if (!node) return "unknown-layer";
        if (intent.kind === "setShaderEffects") {
          const { presets } = intent;
          if (!Array.isArray(presets) || presets.length > 8 || !Array.from(presets).every(drawableEffects))
            return "invalid";
          return !presets.length || drawableEffects({ components: presets.flatMap(preset => preset.components) })
            ? null : "invalid";
        }
        const { index, preset } = intent;
        return Number.isInteger(index) && index >= 0 && node.effects[index] && drawableEffects(preset)
          ? null : "invalid";
      }
      case "delete":
        return liveError(page, id);
      case "componentCreate":
      case "componentSetCreate":
      case "instanceCreate":
      case "instanceDetach":
      case "instanceReset":
      case "instanceSwap":
      case "componentPropertyExpose":
      case "componentSwapBind":
      case "componentSwapUnbind":
      case "componentTextBind":
      case "componentTextUnbind":
      case "componentVisibilityBind":
      case "componentVisibilityUnbind":
      case "componentPropertyDefault":
      case "componentPropertyRename":
      case "componentPropertyDelete":
      case "instancePropertySet":
      case "instanceExposureSet":
      case "variantPropertyAdd":
      case "variantPropertyRename":
      case "variantPropertyRemove":
      case "variantValueAdd":
      case "variantValueRename":
      case "variantValueRemove":
      case "variantValueSet":
      case "slotCreate":
      case "slotUpdate":
      case "slotRemove":
      case "slotAddInstance":
      case "slotClear":
      case "slotReset":
        try {
          return componentError(graph, page, intent, selection);
        } catch {
          return "page-load";
        }
      case "variableMode":
        return modeError(graph, page, intent);
      case "variableValue":
        return variableDefinition(graph, intent).reason ?? null;
      case "variableRename":
        return variableRenameError(graph, intent);
      case "variableDescription":
        return variableDescriptionError(graph, intent);
      case "variableCssName":
        return variableCssNameError(graph, intent);
      case "variableUnit":
        return variableUnitError(graph, intent);
      case "variablePublishingVisibility":
        return variablePublishingVisibilityError(graph, intent);
      case "variableScope":
        return variableScopeError(graph, intent);
      case "variableMoveToGroup":
        return variableMoveToGroupError(graph, intent);
      case "variableDuplicate":
        return variableDuplicateError(graph, intent);
      case "variableReorder":
        return variableReorderError(graph, intent);
      case "variableRemove":
        return variableTargetError(graph, intent.variableId);
      case "variableBinding":
        return bindingError(graph, page, intent);
      case "designTokensImport":
        return validDesignTokenFiles(intent.files) ? null : "invalid";
      case "styleCreate":
      case "styleUpdate":
      case "styleApply":
      case "styleApplyRange":
      case "styleBinding":
      case "styleRemove":
        return styleError(graph, intent, target => onPage(graph, page, target));
      case "layout": {
        const node = graph.getNode(id);
        const { field } = intent;
        if (field === "childOrder") {
          const parent = childOrderParent(graph, node, page);
          return parent && intent.parentId === undefined &&
            Number.isInteger(value) && value >= 0 && value < parent.childIds.length ? null : "invalid";
        }
        if (sizingAxes.has(field) && nestedSizingParent(graph, node, page))
          return value === "FIXED" || value === "FILL" || (value === "HUG" && autoModes.includes(node.layoutMode))
            ? null : "invalid";
        const error = liveError(page, id);
        if (error) return error;
        const { type, layoutMode, layoutWrap } = node;
        if (!frameTypes.has(type)) return "invalid";
        if (gridTrackFields.has(field))
          return layoutMode === "GRID" && node.visible && !node.locked && !node.internalOnly && !node.isMask &&
            gridTrackChange(node[field], value) !== null ? null : "invalid";
        if (field === "layoutMode") return layoutModes.includes(value) ? null : "invalid";
        if (field === "layoutWrap")
          return flexModes.includes(layoutMode) && (value === "NO_WRAP" || value === "WRAP") ? null : "invalid";
        if (field === "alignment") {
          if (!flexModes.includes(layoutMode) || !value || typeof value !== "object" || Array.isArray(value)) return "invalid";
          const { primary, counter } = value;
          return alignments.includes(counter) && (alignments.includes(primary) ||
            (primary === "SPACE_BETWEEN" && layoutWrap !== "WRAP")) ? null : "invalid";
        }
        if (sizingAxes.has(field))
          return autoModes.includes(layoutMode) && (value === "FIXED" || value === "HUG") ? null : "invalid";
        if (field === "minWidth" || field === "maxWidth" || field === "minHeight" || field === "maxHeight") {
          if (!autoModes.includes(layoutMode) || !node.visible || node.locked) return "invalid";
          // FIG preserves an explicit zero maximum. A zero minimum is absent.
          if (value === null || (field.startsWith("max") && value === 0)) return null;
          return Number.isFinite(value) && Math.fround(value) > 0 && value <= MAX_LAYOUT_LENGTH ? null : "invalid";
        }
        return layoutLengths.get(field)?.includes(layoutMode) &&
          (field !== "counterAxisSpacing" || layoutWrap === "WRAP") &&
          Number.isFinite(value) && value >= 0 && Number.isFinite(Math.fround(value)) ? null : "invalid";
      }
      case "specCreate":
        return specError(graph, page, intent);
      case "undo":
        return history.canUndo ? null : "empty-history";
      case "redo":
        return history.canRedo ? null : "empty-history";
      default:
        if (boardEdits.has(kind)) return boardError(graph, page, intent, selection);
        return collectionEdits.has(kind) ? collectionError(graph, intent) : "invalid";
    }
  }

  function resizesText(id) {
    const pending = [graph.getNode(id)];
    while (pending.length) {
      const node = pending.pop();
      if (node.type === "TEXT" && node.textAutoResize !== "NONE") return true;
      pending.push(...graph.getChildren(node.id));
    }
    return false;
  }

  function move(intent, introduced) {
    if (intent.kind === "batch") {
      history.runBatch("Move layers", () => intent.items.forEach(item => move(item, introduced)));
      return;
    }
    const { id, x, y } = intent;
    const node = graph.getNode(id);
    if (x === node.x && y === node.y) return;
    const before = { x: node.x, y: node.y };
    if (!introduced.has(id))
      introduced.set(id, ["x", "y"].filter(key => !node.source.editedFields.includes(key)));
    editor.updateNode(id, { x, y });
    editor.commitMove(new Map([[id, before]]));
  }

  // A step's edited-field marks, kept across Undo for Redo: pinned position
  // steps record none, and saving an unmarked field keeps the opened value.
  const redoMarks = new WeakMap(), moveMarks = new WeakMap();

  function moveTargets(intent, targets = new Set()) {
    if (intent.kind === "move") targets.add(intent.id);
    else for (const item of intent.items) moveTargets(item, targets);
    return targets;
  }

  function replayHistory(kind) {
    const undoing = kind === "undo";
    const step = undoing ? history.peekUndo() : history.peekRedo();
    const changes = undoing ? step?.changes.toReversed() : step?.changes;
    const introduced = moveMarks.get(step);
    const shaders = new Map(), marks = new Map();
    // The pinned history merges plugin data by plugin and key, but shader
    // entries share both. Replay that field by image, leaving other keys to Core.
    const byImage = (node, aliases) => new Map(readShaderPaints(node).map(shader => {
      const image = aliases?.get(shader.image);
      return image ? [image, { ...shader, image, frame: undefined }] : [shader.image, shader];
    }));
    for (const change of changes ?? []) {
      if (change.kind !== "document") continue;
      for (const { id, fields } of change.change.updated) {
        const node = graph.getNode(id);
        if (!node) continue;
        if (undoing && !introduced) marks.set(id, [...(marks.get(id) ?? []),
          ...node.source.editedFields.filter(key => fields && Object.hasOwn(fields.after, key))]);
        if (!fields?.before.pluginData || !fields.after.pluginData) continue;
        const aliases = shaderFrameAliases.get(id);
        const before = byImage(fields.before, aliases), after = byImage(fields.after, aliases);
        const live = shaders.get(id) ?? byImage(node);
        if (!aliases && Math.max(before.size, after.size, live.size) < 2 && !shaders.has(id)) continue;
        const restored = undoing ? before : after;
        for (const image of new Set([...before.keys(), ...after.keys()])) {
          if (isEqual(before.get(image), after.get(image))) continue;
          if (restored.has(image)) live.set(image, restored.get(image));
          else live.delete(image);
        }
        shaders.set(id, live);
      }
    }
    history[kind]();
    if (undoing && step) {
      for (const [id, fields] of introduced ?? []) {
        const node = graph.getNode(id);
        if (node && fields.length)
          node.source.editedFields = node.source.editedFields.filter(key => !fields.includes(key));
      }
      redoMarks.set(step, introduced ?? marks);
    } else for (const [id, fields] of redoMarks.get(step) ?? []) {
      const node = graph.getNode(id);
      if (node) markSourceFieldsEdited(node, fields);
    }
    for (const [id, entries] of shaders) {
      const node = graph.getNode(id);
      if (!node) continue;
      const aliases = shaderFrameAliases.get(id);
      const effects = aliases ? node.effects.map(effect => {
        const image = aliases.get(effect.shader?.image);
        return image ? { ...effect, shader: { ...effect.shader, image } } : effect;
      }) : node.effects;
      const patch = {};
      if (!isEqual(effects, node.effects)) patch.effects = effects;
      if (!isEqual(byImage(node), entries))
        patch.pluginData = withAllPluginData(node.pluginData, OPEN_PENCIL_PLUGIN_DATA.shader, [...entries.values()]);
      if (Object.keys(patch).length) graph.updateNode(id, patch);
    }
  }

  function allowed(view, kind) {
    if (local.has(kind) || view.access === "edit") return true;
    if (view.access !== "move" && view.access !== "geometry" && view.access !== "agent") return false;
    if (kind === "resize") return view.access !== "move";
    if (kind === "opacity") return view.access === "agent";
    if (kind === "undo") return scopedEditOwners.get(history.peekUndo()) === view.token;
    if (kind === "redo") return scopedEditOwners.get(history.peekRedo()) === view.token;
    return kind === "move" || kind === "batch";
  }

  const variableEntries = new WeakSet();
  const measuredEntries = new WeakSet();

  // Only the same view, visit and editing session may continue typing
  // in an emptied label. Any intervening document edit forgets its style.
  let emptied;
  function insertionStyle(view, intent) {
    if (emptied && intent.kind === "replaceText" && intent.id === emptied.id &&
        intent.textSession === emptied.session && view.token === emptied.owner && view.visit === emptied.visit)
      return emptied.style;
  }

  function updateRevision(view, previous, oldest) {
    editor.flushComponentSync();
    flushConnectors();
    if (oldest && history.stacks.undo.length > 1 && !history.stacks.undo.includes(oldest))
      floor = oldest.id;
    revision++;
    const old = new Map(previous.map(r => [r.id, r]));
    const current = rows(view.page);
    const changed = current.filter(r => {
      const prior = old.get(r.id);
      old.delete(r.id);
      return !prior || Object.keys(r).length !== Object.keys(prior).length ||
        Object.keys(r).some(k => k === "guides"
          ? JSON.stringify(r.guides) !== JSON.stringify(prior.guides)
          : r[k] !== prior[k]);
    });
    delta = { page: view.page, changed, removed: [...old.keys()], order: current.map(r => r.id) };
    for (const other of views.values()) {
      other.selection = other.selection.filter(id => selectable(other.page, id));
      other.draft = null;
    }
    roomBinding?.onEdit(LOCAL_ORIGIN);
  }

  function editVector(view, intent, renderContext) {
    const { op, id, ids, end, cap, vertexIndex, radius, points, operation, endpoint, tangent } = intent;
    const { page, selection } = view;
    editor.state.currentPageId = page;
    editor.select(selection);
    const before = cursor(), oldest = history.stacks.undo[0], previous = rows(page);
    let result;
    switch (op) {
      case "vectorizeImage":
        result = vector.applyVectorizedSvg(id, intent.imageHash, intent.svg);
        break;
      case "penCommit":
        // Core normally records each pen press. The workspace submits the entire gesture.
        result = history.runBatch("Draw path", () => editor.recordEdit({ label: "Draw path", selection: "restore" }, () => {
          for (const { x, y, tangent } of points) {
            vector.penAddVertex(x, y, page);
            if (tangent) vector.penSetDragTangent(tangent.dx, tangent.dy);
          }
          vector.penCommit(intent.closed ?? false);
          return [...editor.state.selectedIds][0];
        }));
        break;
      case "pencilCommit": {
        const [first, ...samples] = points;
        result = editor.recordEdit({ label: "Create vector", selection: "restore" }, () => {
          vector.pencilBegin(first.x, first.y);
          for (const { x, y } of samples) vector.pencilAddPoint(x, y, intent.straight);
          return vector.pencilCommit(page);
        });
        break;
      }
      case "boolean":
      case "flatten": {
        if (op === "flatten" && !renderContext) return refuse("vector-refused");
        const label = op === "flatten" ? "Flatten" : booleanLabels.get(operation);
        const renderer = op === "flatten" ? renderContext.renderer : null;
        if (renderer) editor.setCanvasKit(renderContext.ck, renderer);
        try {
          result = editor.recordEdit({ label, selection: "restore" }, () => {
            editor.select(ids);
            return op === "boolean" ? vector.booleanOperationSelected(operation) : vector.flattenSelected();
          });
        } finally {
          if (renderer) editor.removeCanvasRenderer(renderer);
        }
        break;
      }
      case "setStrokeEndpoint":
        result = end === "all" ? vector.setAllStrokeEndpoints(ids, cap) : vector.setStrokeEndpoint(ids, end, cap);
        break;
      case "swapStrokeEndpoints":
        result = vector.swapStrokeEndpoints(ids);
        break;
      case "reverseOpenPath":
        result = vector.reverseOpenPath(id);
        break;
      case "closeOpenPath":
        result = history.runBatch("Close path", () => editor.recordEdit({ label: "Close path", selection: "restore" },
          () => vector.closeOpenPath(id, endpoint, tangent)));
        break;
      case "setVertexCornerRadius":
        result = vector.setVertexCornerRadius(id, vertexIndex, radius);
        break;
    }
    if (!result) {
      editor.select(selection);
      return refuse("vector-refused");
    }
    if (cursor() === before) return metadata(view);
    const created = typeof result === "string" ? result : undefined;
    sequence++;
    view.selection = [...editor.state.selectedIds].filter(id => selectable(page, id));
    emptied = picker = typing = null;
    updateRevision(view, previous, oldest);
    const createdChildren = op === "vectorizeImage" && created ? [...graph.getNode(created).childIds] : undefined;
    journal.push({ view: view.token, intent, created, ...(createdChildren && { createdChildren }) });
    return { ...metadata(view), created };
  }

  function positionSelection(view, intent, textBudget, renderContext) {
    const { ids, axis, value } = intent;
    const { page, selection } = view;
    if (!Array.isArray(ids) || !ids.length || ids.length !== selection.length ||
        !selection.every((id, index) => id === ids[index]) ||
        (axis !== "x" && axis !== "y") || !Number.isFinite(value)) return refuse("invalid");
    const items = [];
    let eligible = false, locked = false, reason;
    for (const id of ids) {
      if (graph.closest(id, layer => layer.id !== page && layer.locked)) {
        locked = true;
        continue;
      }
      const node = graph.getNode(id);
      const error = moveError(page, id, selection) ?? (!canPositionLayer(node, page) ? "unknown-layer" : null);
      if (error) {
        reason ??= error;
        continue;
      }
      eligible = true;
      const current = panelPosition(node, graph)[axis];
      if ((ids.length === 1 ? panelNumber(current) : current) !== value)
        items.push({ kind: "move", id, ...panelPositionChange(node, graph, axis, value) });
    }
    if (!eligible) return refuse(reason ?? (locked ? "locked" : "unknown-layer"));
    if (!items.length) return metadata(view);
    return execute(view, ids.length === 1 ? items[0] : { kind: "batch", items }, textBudget, renderContext);
  }

  function loadPage(id) {
    if (!populateFigPage(graph, id)) return false;
    roomBinding?.onEdit(FILE_LOAD_ORIGIN);
    return true;
  }

  function execute(view, intent, textBudget, renderContext) {
    const { kind, id, x, y } = intent ?? {};
    if (kind === "positionSelection") {
      if (!allowed(view, "batch")) return refuse("forbidden");
      return positionSelection(view, intent, textBudget, renderContext);
    }
    if (!local.has(kind) && !edits.has(kind)) return refuse("invalid");
    if (!allowed(view, kind)) return refuse("forbidden");
    const page = view.page;
    if (kind === "page") {
      if (id === page) return metadata(view);
      if (!graph.getPages().some(candidate => candidate.id === id)) return refuse("unknown-page");
      // Commit the visit only once the reader has populated the requested page.
      try {
        loadPage(id);
      } catch {
        return refuse("page-load");
      }
      view.cameras.set(page, view.camera);
      view.camera = view.cameras.get(id) ?? { x: 0, y: 0, zoom: 1 };
      view.page = id;
      view.visit++;
      view.selection = [];
      view.draft = null;
      if (picker?.view === view.token) picker = null;
      if (typing?.view === view.token) typing = null;
      moveGesture = null;
      sequence++;
      journal.push({ view: view.token, intent });
      // Keep only metadata in the retry cache. Sync pulls the new page's rows.
      return metadata(view);
    }
    const library = libraryEdits.has(kind) ? planLibraryEdit(graph, intent, loadPage) : null;
    const settingEdit = kind === "exportSetting" && planExportSettingEdit(graph, exportSettings(view), intent);
    const error = library ? library.reason : settingEdit ? settingEdit.reason : validate(page, intent, view.selection);
    if (error) return refuse(error);
    const listEdit = kind === "boardListShorthand" && graph.documentKind === "board"
      ? boardListShorthand(graph.getNode(id), intent.caret) : null;
    if (kind === "boardListShorthand" && !listEdit) return metadata(view);
    if (library?.unchanged) return metadata(view);
    if (settingEdit) {
      for (const [id] of settingEdit.changes) {
        const { reason } = getNodeEditCapability(graph, id);
        if (reason) return refuse(reason);
      }
      if (!settingEdit.changes.length) return metadata(view);
    }
    if (kind === "vector") return editVector(view, intent, renderContext);
    const gesturedMove = (kind === "move" || kind === "batch") && intent.gesture !== undefined;
    // Core's low-level updater records edited fields even for an unchanged value.
    if (kind === "replaceText" && graph.getNode(id).text.slice(intent.start, intent.end) === intent.text) return metadata(view);
    const style = insertionStyle(view, intent);
    const content = style ? editedContent(graph.getNode(id), [intent], style)
      : kind === "formatText" ? formattedContent(graph.getNode(id), intent, graph)
      : kind === "editText" && editedContent(graph.getNode(id), intent.changes);
    if (content === null) return metadata(view);
    if (textEdits.has(kind)) {
      if (textBudget === measureText) return measureText;
      if (textBudget === false) return refuse("text-too-large");
      if (graph.getNode(id).textPathData && textBudget !== true) return refuse("unmeasured-text");
      // Never commit estimated dimensions in a session without a renderer.
      if ((intent.toggle === "textAutoResize" || graph.getNode(id).textAutoResize !== "NONE") && !getTextMeasurer()) return refuse("unmeasured-text");
    }
    if (kind === "opacity" && graph.getNode(id).opacity === intent.value) return metadata(view);
    if (kind === "resize") {
      const node = graph.getNode(id);
      if (node.x === x && node.y === y && node.width === intent.width && node.height === intent.height)
        return metadata(view);
    }
    if (kind === "slideResize") {
      const { width, height } = graph.getNode(id);
      if (width === intent.width && height === intent.height) return metadata(view);
    }
    if (kind === "reparent") {
      const node = graph.getNode(id);
      const siblings = graph.getNode(intent.parentId).childIds;
      const without = siblings.filter(cid => cid !== id);
      const at = intent.index === undefined ? without.length : Math.min(intent.index, without.length);
      if (node.parentId === intent.parentId && siblings.indexOf(id) === at) return metadata(view);
    }
    if (componentEdits.has(kind) && unchangedComponent(graph, intent, view.selection)) return metadata(view);
    if (statusEdits.has(kind) ? unchangedStatus(graph, intent)
        : styleEdits.has(kind) ? unchangedStyle(graph, intent) : unchangedVariable(graph, intent)) return metadata(view);
    const importsTokens = kind === "designTokensImport";
    const mayReshapePath = kind === "variableValue" || kind === "variableMode" || kind === "variableRemove" || importsTokens;
    if (kind === "styleBinding" || kind === "styleRemove" || kind === "componentPropertyDelete" ||
        kind === "componentSwapBind" || kind === "slotRemove" || kind === "statusWorkflow" || mayReshapePath) {
      try {
        let populated = populateAllFigPages(graph);
        if (kind === "styleRemove") {
          for (const candidate of graph.getPages(true)) {
            if (candidate.internalOnly && populateFigPage(graph, candidate.id)) populated = true;
          }
        }
        if (populated) {
          roomBinding?.onEdit(FILE_LOAD_ORIGIN);
          const error = validate(page, intent, view.selection);
          if (error) return refuse(error);
        }
      } catch {
        return refuse("page-load");
      }
    }
    if (kind !== "replaceFindMatches" && laysVariables(kind) && !getTextMeasurer() && needsTextMeasurer(graph)) return refuse("unmeasured-text");
    if (((kind === "undo" && measuredEntries.has(history.peekUndo())) ||
        (kind === "redo" && measuredEntries.has(history.peekRedo()))) && !getTextMeasurer()) return refuse("unmeasured-text");
    let findReplaceMeasured = false;
    if (kind === "replaceFindMatches") {
      try {
        for (const pageId of new Set(intent.matches.filter(m => m.field === "text").map(m => m.pageId))) {
          if (graph.getNode(pageId)?.type === "CANVAS") populateFigPage(graph, pageId);
        }
      } catch {
        return refuse("page-load");
      }
      for (const match of intent.matches) {
        if (match.field !== "text") continue;
        const node = graph.getNode(match.nodeId);
        if (!node || node.type !== "TEXT" || node.text !== match.text) continue;
        if (node.textPathData && !isPathTextEditable(node)) continue;
        if (node.textAutoResize !== "NONE") findReplaceMeasured = true;
      }
      if (findReplaceMeasured && !getTextMeasurer()) return refuse("unmeasured-text");
    }
    const tokenImport = importsTokens ? planDesignTokens(graph, intent.files) : null;
    if (mayReshapePath && losesPathLettering(graph, tokenImport ? { kind, plan: tokenImport.plan } : intent, page))
      return refuse("invalid");
    let layoutChange;
    if (kind === "layout") {
      const node = graph.getNode(id);
      const { field, value } = intent;
      if (field === "childOrder") {
        if (graph.getNode(node.parentId).childIds.indexOf(id) === value) return metadata(view);
      } else {
        const axis = sizingAxes.get(field);
        const sides = paddingPairs.get(field);
        layoutChange = field === "alignment" ? { primaryAxisAlign: value.primary, counterAxisAlign: value.counter }
          : field === "layoutWrap" ? {
              layoutWrap: value,
              ...(value === "WRAP" && node.primaryAxisAlign === "SPACE_BETWEEN" ? { primaryAxisAlign: "MIN" } : {}),
            }
          : axis ? axisSizingUpdates(graph, node, axis, value)
          : gridTrackFields.has(field) ? { [field]: gridTrackChange(node[field], value) }
          : sides ? Object.fromEntries(sides.map(side => [side, value])) : { [field]: value };
        if (Object.entries(layoutChange).every(([prop, next]) => node[prop] === next)) return metadata(view);
      }
      // Core would estimate the size of any auto-resizing text it lays out again.
      const root = nestedSizingParent(graph, node, page)?.id ?? id;
      if (!getTextMeasurer() && resizesText(root)) return refuse("unmeasured-text");
    }
    if (!gesturedMove) moveGesture = null;
    sequence++;
    if (kind === "camera") {
      view.camera = { x, y, zoom: intent.zoom };
      journal.push({ view: view.token, intent });
      return metadata(view);
    }

    const removed = kind === "replaceText" && key(intent.textSession) && intent.text === "" &&
      intent.start === 0 && intent.end === graph.getNode(id).text.length
      ? { id, session: intent.textSession, owner: view.token, visit: view.visit,
          style: structuredClone(getStyleAt(graph.getNode(id).styleRuns, 0)) } : undefined;
    // Core's selection belongs to the caller only for this synchronous turn.
    editor.state.currentPageId = page;
    editor.select(view.selection);
    const before = cursor();
    const oldest = history.stacks.undo[0];
    const previous = kind === "select" ? null : rows(page);
    let created;
    let pickedSlide;
    let replaced;
    let imported;
    if (kind !== "opacity" && kind !== "select") picker = null;
    const typed = kind === "replaceText" && key(intent.textSession) && key(intent.typing);
    if (typed) {
      if (typing?.view !== view.token || typing.id !== id || typing.session !== intent.textSession ||
          typing.group !== intent.typing || typing.offset !== intent.start || intent.start !== intent.end) {
        typing = { view: view.token, id, session: intent.textSession, group: intent.typing, key: uuid() };
      }
      typing.offset = intent.start + intent.text.length;
    } else if (kind !== "camera") typing = null;
    switch (kind) {
      case "select":
        editor.select(intent.ids);
        break;
      case "removeGuide":
      case "moveGuide": {
        // Resolve the index only after the revision and page checks.
        // Replay generates fresh guide ids but keeps the recorded order.
        const from = guideOwner(page, intent.from);
        const guide = from.guides[intent.index];
        if (kind === "removeGuide") {
          editor.removeGuide(from.id, guide.id);
          break;
        }
        const to = guideOwner(page, intent.to);
        if (to !== from && to.guides.some(g => g.id === guide.id)) {
          // FIG numbers guides without GUIDs independently within each
          // owner. Recreate only a colliding synthetic id in one step.
          history.runBatch("Move guide to frame", () => {
            editor.removeGuide(from.id, guide.id);
            editor.addGuide(to.id, guide.axis, intent.position);
          });
        } else editor.transferGuide(from.id, to.id, guide.id, intent.position);
        break;
      }
      case "addFrameGuide":
      case "addPageGuide":
        editor.addGuide(kind === "addFrameGuide" ? id : page, intent.axis, intent.position);
        break;
      case "create":
        created = insertShape
          ? insertShape(editor, page, intent)
          : intent.shape === "LINE"
            ? insertLine(editor, page, intent)
            : editor.createShape(intent.shape ?? "RECTANGLE", x, y, intent.width, intent.height,
              intent.parentId ?? page, intent.name);
        editor.select([created]);
        break;
      case "delete":
        editor.select([id]);
        editor.deleteSelected();
        break;
      case "layout": {
        const { field, value } = intent;
        if (field === "childOrder") {
          editor.reorderChildWithUndo(id, graph.getNode(id).parentId, value);
          break;
        }
        if (field === "layoutMode") {
          editor.setLayoutMode(id, value);
          break;
        }
        const title = gridTrackFields.has(field) ? gridTrackTitles.get(value.op) ?? "Change grid track"
          : field === "layoutWrap" ? "Toggle layout wrap"
          : field === "widthSizing" ? "Set width sizing" : field === "heightSizing" ? "Set height sizing" : `Change ${field}`;
        const change = () => editor.updateNodeWithUndo(id, layoutChange, title);
        const bound = graph.getNode(id).boundVariables;
        const bindings = (paddingPairs.get(field) ?? [field]).filter(prop => bound[prop]);
        if (!bindings.length) change();
        else history.runBatch(title, () => {
          for (const prop of bindings) editor.unbindVariable(id, prop);
          change();
        });
        break;
      }
      case "boardListShorthand":
        editor.recordEdit({ label: "Turn into list" }, () => graph.updateNode(id, listEdit.changes));
        break;
      case "formatText": {
        let title = "Toggle " + intent.toggle;
        if (intent.toggle === "fontAxis") title = typeof intent.input.value === "number"
          ? "Change " + intent.input.tag + " axis" : "Change optical size";
        if (intent.toggle === "numberStyle") title = "Change number style";
        if (intent.toggle === "numberPosition") title = "Change number position";
        if (featureToggle(intent.toggle)) title = "Change " + intent.toggle + " feature";
        if (intent.toggle === "listType") title = "Change list style";
        if (intent.toggle === "fontFamily") title = "Change font";
        if (intent.toggle === "fontFace") title = "Change font style";
        if (intent.toggle === "face") title = intent.input === "BOLD" ? "Change font weight" : "Toggle italic";
        if (intent.toggle === "decoration") title = "Toggle " + intent.input.toLowerCase();
        if (intent.toggle === "decorationColor") title = "Change decoration color";
        if (intent.toggle === "decorationStyle") title = "Change underline style";
        if (intent.toggle === "decorationSkipInk") title = "Change underline skip ink";
        if (isTextLength(intent.toggle) || intent.toggle === "fontSize" || underlineLengths.has(intent.toggle) || isParagraphLength(intent.toggle)) title = "Change " + intent.toggle;
        if (boxTitles.has(intent.toggle)) title = boxTitles.get(intent.toggle);
        if (intent.toggle === "case") title = "Change text case";
        if (intent.toggle === "link") title = intent.input.trim() ? "Add link" : "Remove link";
        if (intent.toggle === "lineHeightMode")
          title = intent.input === "AUTO" ? "Use automatic line height" : "Set line height";
        if (content.boundVariables && (intent.toggle === "fontSize" || isTextLength(intent.toggle) || intent.toggle === "lineHeightMode")) {
          // Let Core also record instance claims and refresh bound layouts.
          const { boundVariables, variableBindingScales, ...changes } = content;
          history.runBatch(title, () => {
            editor.unbindVariable(id, intent.toggle === "lineHeightMode" ? "lineHeight" : intent.toggle);
            editor.updateNodeWithUndo(id, changes, title);
          });
        } else editor.updateNodeWithUndo(id, content, title);
        break;
      }
      case "setStatus":
      case "statusWorkflow":
        editStatus(editor, intent);
        break;
      case "replaceFindMatches":
        replaced = editor.replaceTextMatches(intent.matches, intent.replacement, { keepCase: intent.keepCase });
        break;
      case "editText":
      case "replaceText": {
        const replace = ({ start, end, text }) => editor.replaceTextMatches(
          [{ field: "text", nodeId: id, text: graph.getNode(id).text, start, end }], text, { keepCase: false });
        const relayoutBoardOwner = () => {
          const parent = graph.getNode(graph.getNode(id)?.parentId);
          if (parent && (parent.type === "STICKY" || parent.type === "SHAPE_WITH_TEXT")) {
            editor.runLayoutForNode(parent.id);
          }
        };
        if (kind === "replaceText" && !style && !typed) {
          replace(intent);
          relayoutBoardOwner();
        } else history.runBatch("Edit text", () => {
          if (typed && !style) {
            replace(intent);
            relayoutBoardOwner();
            return;
          }
          // Let Core follow a changed string (including text bindings) once.
          // Restore the projected runs and paragraphs in the same undo step.
          const node = graph.getNode(id);
          if (content.text !== node.text) replace({ start: 0, end: node.text.length, text: content.text });
          if (node.text === content.text && textChanged(node, content))
            editor.updateNodeWithUndo(id, { styleRuns: content.styleRuns, textParagraphs: content.textParagraphs });
          relayoutBoardOwner();
        }, typed ? typing.key : undefined);
        break;
      }
      case "move":
      case "batch": {
        let introduced = new Map();
        if (gesturedMove) {
          const targets = JSON.stringify([...moveTargets(intent)].sort());
          if (moveGesture?.view !== view.token || moveGesture.gesture !== intent.gesture || moveGesture.targets !== targets)
            moveGesture = { view: view.token, gesture: intent.gesture, targets, key: uuid() };
          const previous = history.peekUndo();
          if (previous?.coalesceKey === moveGesture.key) introduced = moveMarks.get(previous) ?? introduced;
          history.runBatch("Nudge", () => move(intent, introduced), moveGesture.key);
          if (history.peekUndo()?.coalesceKey === moveGesture.key) {
            moveMarks.set(history.peekUndo(), introduced);
          } else if (previous?.coalesceKey === moveGesture.key) {
            for (const [id, fields] of introduced) {
              const node = graph.getNode(id);
              node.source.editedFields = node.source.editedFields.filter(key => !fields.includes(key));
            }
          }
        } else {
          move(intent, introduced);
          if (cursor() !== before) moveMarks.set(history.peekUndo(), introduced);
        }
        break;
      }
      case "resize":
        editor.updateNodeWithUndo(id, { x, y, width: intent.width, height: intent.height }, "Resize");
        break;
      case "duplicate": {
        const node = graph.getNode(id), { parentId } = node;
        editor.recordEdit({ label: "Duplicate", selection: "restore" }, () => {
          const copy = editor.duplicateNode(node, parentId, { x, y });
          if (copy) {
            created = copy.id;
            editor.select([created]);
          }
        });
        break;
      }
      case "reparent": {
        const siblings = graph.getNode(intent.parentId).childIds;
        const without = siblings.filter(cid => cid !== id);
        const at = intent.index === undefined ? without.length : Math.min(intent.index, without.length);
        editor.reorderChildWithUndo(id, intent.parentId, at);
        break;
      }
      case "opacity": {
        if (view.access === "agent") {
          picker = null;
          editor.updateNodeWithUndo(id, { opacity: intent.value }, "Change opacity");
          break;
        }
        // Close each tick synchronously. Only adjacent ticks in this gesture
        // may coalesce, so another writer or Undo can interrupt the picker.
        if (picker?.view !== view.token || picker.id !== id || picker.gesture !== intent.gesture) {
          picker = { view: view.token, id, gesture: intent.gesture, key: uuid() };
        }
        history.runBatch(
          "Change opacity",
          () => {
            editor.updateNodeWithUndo(id, { opacity: intent.value });
          },
          picker.key,
        );
        break;
      }
      case "slideNotes": {
        const node = graph.getNode(id);
        if (intent.notes !== speakerNotes(node))
          editor.updateNodeWithUndo(id, { slide: { ...(node.slide ?? defaultSlideSettings()), notes: intent.notes } }, "Edit speaker notes");
        break;
      }
      case "slideSkip": {
        const slide = graph.getNode(id).slide ?? defaultSlideSettings();
        if ((slide.skipped === true) !== intent.skipped)
          editor.updateNodeWithUndo(id, { slide: { ...slide, skipped: intent.skipped } },
            intent.skipped ? "Skip slide" : "Unskip slide");
        break;
      }
      case "slideAddFirst": {
        const target = emptyDeckTarget(graph, page);
        editor.recordEdit({ label: "New slide", selection: "restore" }, () => {
          const grid = target.type === "SLIDE_GRID" ? target : createSlideGrid(graph, page);
          const row = createSlideRow(graph, grid.id);
          const slide = createSlide(graph, row.id);
          created = slide.id;
          graph.updateNode(created, { name: String(slideNumbers(graph, page).get(created)) });
          if (grid.layoutMode === "NONE") placeManualSection(graph, grid, row, slide);
          editor.runLayoutForNode(grid.id);
          editor.select([created]);
        });
        pickedSlide = created;
        break;
      }
      case "slideAdd":
      case "slideDuplicate": {
        const duplicate = kind === "slideDuplicate";
        const anchor = graph.getNode(id);
        const row = graph.getNode(anchor.parentId);
        const grid = graph.getNode(row.parentId);
        const previousHeight = row.height;
        function insertSlide() {
          const slide = duplicate ? graph.cloneTree(id, row.id) : createSlide(graph, row.id);
          created = slide.id;
          graph.insertChildAt(created, row.id, row.childIds.indexOf(id) + 1);
          // Number only the new slide. The other names belong to the imported file.
          if (!duplicate) graph.updateNode(created, { name: String(slideNumbers(graph, page).get(created)),
            width: anchor.width, height: anchor.height });
          if (row.layoutMode === "NONE") {
            graph.updateNode(created, { x: anchor.x + anchor.width, y: anchor.y });
            avoidSlideOverlap(graph, slide, row);
          }
          editor.runLayoutForNode(grid.id);
          if (grid.layoutMode === "NONE" && row.height > previousHeight) fitWrappedSection(graph, grid, row);
        }
        try {
          editor.recordEdit({ label: duplicate ? "Duplicate slide" : "New slide", selection: "keep" }, insertSlide);
        } catch (error) {
          // Core rolls back the insertion if the measured layout cannot fit.
          if (error instanceof LockedSection) return refuse("locked");
          throw error;
        }
        pickedSlide = created;
        break;
      }
      case "slideResize": {
        const { width, height, fit } = intent;
        editor.setSlideSize([id], { width, height }, fit);
        pickedSlide = id;
        break;
      }
      case "slideDelete": {
        const row = graph.getNode(graph.getNode(id).parentId);
        const grid = graph.getNode(row.parentId);
        const order = deckSlideEditorRows(graph, page);
        const index = order.findIndex(slide => slide.id === id);
        pickedSlide = (order[index + 1] ?? order[index - 1])?.id;
        editor.recordEdit({ label: "Delete slide", selection: "keep" }, () => {
          graph.deleteNode(id);
          if (!row.childIds.length) graph.deleteNode(row.id);
          editor.runLayoutForNode(grid.id);
        });
        break;
      }
      case "slideNewRow":
      case "slideMoveRow": {
        const slide = graph.getNode(id);
        const source = graph.getNode(slide.parentId);
        const grid = graph.getNode(source.parentId);
        // Match Core's slide placement without renumbering imported names.
        editor.recordEdit({ label: "Move slide", selection: "keep" }, () => {
          if (kind === "slideNewRow") {
            const row = createSlideRow(graph, grid.id);
            created = row.id;
            if (intent.beforeId) graph.insertChildAt(row.id, grid.id, grid.childIds.indexOf(intent.beforeId));
            graph.insertChildAt(id, row.id, 0);
          } else {
            const anchor = graph.getNode(intent.besideId ?? intent.afterId);
            const row = graph.getNode(anchor.parentId);
            if (row !== source) avoidSlideOverlap(graph, slide, row);
            // Core places "before" after the preceding slide, even when
            // imported rows contain other kinds of children in between.
            const index = slideBesideIndex(graph, row, id, anchor.id, intent.side);
            graph.insertChildAt(id, row.id, index);
          }
          if (!source.childIds.length) graph.deleteNode(source.id);
          if (kind === "slideNewRow" && grid.layoutMode === "NONE") {
            // A wrapped source may free a line before we measure the gap.
            if (source.childIds.length && source.layoutMode !== "NONE") editor.runLayoutForNode(source.id);
            placeManualSection(graph, grid, graph.getNode(created), slide, intent.beforeId);
          }
          editor.runLayoutForNode(grid.id);
        });
        if (kind === "slideMoveRow" && intent.besideId && cursor() !== before) pickedSlide = id;
        break;
      }
      case "slideReorder": {
        const row = graph.getNode(graph.getNode(id).parentId);
        // Core inserts after removing the moving slide, so the neighbor's
        // original child index works in either direction.
        editor.reorderChildWithUndo(id, row.id, row.childIds.indexOf(intent.besideId));
        break;
      }
      case "variableMode":
        setMode(editor, history, intent);
        break;
      case "variableValue":
        setValue(editor, intent);
        break;
      case "variableRename":
        editor.renameVariable(intent.variableId, intent.name.trim());
        break;
      case "variableDescription":
        editor.updateVariableToken(intent.variableId, { description: intent.description });
        break;
      case "variableCssName":
        setVariableCssName(editor, intent);
        break;
      case "variableUnit":
        editor.updateVariableToken(intent.variableId, { unit: intent.unit ?? undefined });
        break;
      case "variablePublishingVisibility":
        editor.updateVariableToken(intent.variableId, { hiddenFromPublishing: intent.hiddenFromPublishing });
        break;
      case "variableScope":
        toggleVariableScope(editor, intent);
        break;
      case "variableMoveToGroup":
        moveVariablesToGroup(editor, intent);
        break;
      case "variableDuplicate":
        created = editor.duplicateVariable(intent.variableId, intent.name.trim());
        break;
      case "variableReorder":
        reorderVariable(editor, intent);
        break;
      case "variableRemove":
        editor.removeVariable(intent.variableId);
        break;
      case "variableBinding":
        setBinding(editor, history, page, intent);
        break;
      case "designTokensImport": {
        const { plan, issues } = tokenImport;
        imported = { ...editor.importDesignTokens(plan), counts: plan.counts, skipped: plan.skipped, issues };
        break;
      }
      case "styleCreate":
      case "styleUpdate":
      case "styleApply":
      case "styleApplyRange":
      case "styleBinding":
      case "styleRemove":
        created = editStyle(editor, history, page, intent);
        break;
      case "setShaderPaint":
        editor.setShaderPaint(shaderPaintTargets(intent), intent.list, intent.index, intent.preset);
        break;
      case "setShaderEffect":
        editor.setShaderEffect([id], intent.index, intent.preset);
        break;
      case "setShaderEffects":
        editor.setShaderEffects([id], intent.presets);
        break;
      case "exportSetting":
        history.runBatch(settingEdit.label, () => {
          for (const [id, changes] of settingEdit.changes)
            editor.updateNodeWithUndo(id, changes, settingEdit.label);
        });
        break;
      case "specCreate":
        created = editor.createSpec(page, { x, y }).spec.id;
        break;
      case "undo":
      case "redo":
        pickedSlide = slidePicks.get(kind === "undo" ? history.peekUndo() : history.peekRedo())?.[kind];
        replayHistory(kind);
        break;
      default:
        if (componentEdits.has(kind)) created = editComponent(editor, page, intent);
        else if (library) created = editLibrary(editor, page, intent, library);
        else if (boardEdits.has(kind)) created = editBoard(editor, page, intent, view.selection);
        else if (collectionEdits.has(kind)) created = editCollection(editor, intent);
    }
    view.selection = [...editor.state.selectedIds].filter(id => selectable(page, id));
    if (cursor() !== before) {
      const step = history.peekUndo();
      if (kind === "slideAdd" || kind === "slideDuplicate") slidePicks.set(step, { undo: id, redo: created });
      if (kind === "slideAddFirst") slidePicks.set(step, { redo: created });
      if (kind === "slideDelete") slidePicks.set(step, { undo: id, redo: pickedSlide });
      if (kind === "slideResize" || (kind === "slideMoveRow" && pickedSlide)) slidePicks.set(step, { undo: id, redo: id });
      if ((kind === "move" || kind === "batch" || kind === "resize" ||
          (kind === "opacity" && view.access === "agent")) && step &&
          (!gesturedMove || step.coalesceKey === moveGesture.key)) {
        scopedEditOwners.set(step, view.token);
      }
      if (variableEdits.has(kind) && kind !== "variableDuplicate" && kind !== "variableReorder" &&
          !variableTokenEdits.has(kind)) variableEntries.add(history.peekUndo());
      if (findReplaceMeasured) measuredEntries.add(history.peekUndo());
      emptied = removed;
      updateRevision(view, previous, kind === "undo" || kind === "redo" ? null : oldest);
    }
    const createdChildren = (kind === "stickyCreate" || kind === "shapeWithTextCreate")
      ? [...graph.getNode(created).childIds] : undefined;
    const createdDescendants = kind === "slideDuplicate"
      ? graph.flattenTree(created).map(({ node }) => node.id) : undefined;
    const creation = kind === "slotCreate" ? created : kind === "variableCollectionAdd"
      ? { created, defaultModeId: graph.variableCollections.get(created).defaultModeId }
      : kind === "componentPropertyExpose" || kind === "variantPropertyAdd" ? { propertyId: created } : { created };
    if (kind !== "replaceFindMatches" || cursor() !== before) {
      journal.push({ view: view.token, intent, ...creation,
        ...(createdChildren && { createdChildren }),
        ...(createdDescendants && { createdDescendants }),
        ...(imported && { imported: importedTokenIds(graph, imported) }) });
    }
    return { ...metadata(view), ...creation, ...imported,
      ...(pickedSlide && deckSlideTarget(graph, page, pickedSlide) && { pickedSlide }),
      ...(replaced !== undefined && { replaced }), ...(listEdit && { caret: listEdit.caret }) };
  }

  function checkRequest(view, request) {
    if (closed || views.get(view.id) !== view) return { result: refuse("detached") };
    if (
      !request ||
      request.doc !== doc ||
      request.incarnation !== incarnation ||
      request.attachment !== view.token
    )
      return { result: refuse("wrong-session") };
    const { requestId, baseRevision } = request;
    if (!key(requestId) || !Number.isSafeInteger(baseRevision)) return { result: refuse("invalid") };
    // A document revision alone cannot distinguish leaving and revisiting a page.
    const visit = request.visit === undefined ? 0 : request.visit;
    if (!Number.isSafeInteger(visit) || visit < 0) return { result: refuse("invalid") };
    const intent = libraryIntent(request.intent);
    const signature = JSON.stringify([view.token, baseRevision, visit, intent]);
    const prior = replies.get(requestId);
    if (prior) return { result: prior.signature === signature
      ? structuredClone(prior.result) : refuse("request-conflict") };
    return { requestId, signature, intent, stale: baseRevision !== revision || visit !== view.visit };
  }

  function apply(view, request, textBudget, renderContext) {
    const checked = checkRequest(view, request);
    if (checked.result) return checked.result;
    const { requestId, signature, intent, stale } = checked;
    if (specWork) return refuse(specWork.requestId === requestId && specWork.signature !== signature
      ? "request-conflict" : "spec-busy");
    if (asyncSpecEdits.has(intent?.kind)) return refuse("invalid");
    const result = stale ? refuse("stale") : execute(view, structuredClone(intent), textBudget, renderContext);
    if (result === measureText) return result;
    replies.set(requestId, { signature, result });
    return structuredClone(result);
  }

  async function applySpec(view, message) {
    if (!asyncSpecEdits.has(message?.intent?.kind)) return refuse("invalid");
    const checked = checkRequest(view, message);
    if (checked.result) return checked.result;
    const { requestId, signature, stale } = checked;
    if (specWork?.requestId === requestId)
      return specWork.signature === signature ? structuredClone(await specWork.result) : refuse("request-conflict");
    if (specWork || saving || documentReaders) return refuse("spec-busy");
    const intent = structuredClone(checked.intent);
    const reason = stale ? "stale" : !allowed(view, intent.kind) ? "forbidden" : specError(graph, view.page, intent);
    if (reason) {
      const result = refuse(reason);
      replies.set(requestId, { signature, result });
      return structuredClone(result);
    }
    const { page } = view;
    const before = cursor(), oldest = history.stacks.undo[0], previous = rows(page);
    // Core holds an undo transaction across awaits. Reserve the document before it starts.
    const result = Promise.resolve().then(async () => {
      editor.state.currentPageId = page;
      editor.select(view.selection);
      let created;
      try {
        created = await editSpec(editor, page, intent);
      } catch {
        return refuse("spec-edit-failed");
      }
      view.selection = [...editor.state.selectedIds].filter(id => selectable(page, id));
      if (cursor() !== before) {
        sequence++;
        emptied = picker = typing = null;
        updateRevision(view, previous, oldest);
        journal.push({ view: view.token, intent, created });
      }
      return { ...metadata(view), created };
    }).then(result => {
      replies.set(requestId, { signature, result });
      return result;
    }).finally(() => { specWork = null; });
    specWork = { requestId, signature, result };
    return structuredClone(await result);
  }

  function laysVariables(kind) {
    return (kind !== "variableRename" && !variableTokenEdits.has(kind) && kind !== "variableMoveToGroup" &&
      kind !== "variableDuplicate" && kind !== "variableReorder" && variableEdits.has(kind)) || kind === "replaceFindMatches" ||
      (kind === "undo" && (variableEntries.has(history.peekUndo()) || measuredEntries.has(history.peekUndo()))) ||
      (kind === "redo" && (variableEntries.has(history.peekRedo()) || measuredEntries.has(history.peekRedo())));
  }

  function attach(id, access = "edit") {
    assertReadable();
    if (closed || !key(id) || views.has(id) || !["edit", "agent", "geometry", "move", "read"].includes(access)) {
      throw new Error("invalid attachment");
    }
    const view = {
      id,
      access,
      token: uuid(),
      page: firstPage,
      visit: 0,
      cameras: new Map(),
      selection: [],
      camera: { x: 0, y: 0, zoom: 1 },
      draft: null,
    };
    views.set(id, view);
    journal.push({ attach: id, access, view: view.token });
    const active = () => !closed && views.get(id) === view;
    const request = (intent, requestId = uuid(), baseRevision = revision, visit = view.visit) => ({
      doc,
      incarnation,
      attachment: view.token,
      baseRevision,
      visit,
      requestId,
      intent: structuredClone(libraryIntent(intent)),
    });
    function historyStep(kind, index) {
      return kind === "undo" ? history.peekUndo(index) : history.peekRedo(index);
    }
    // Callers supply commit order. Check the entire range before moving the cursor.
    function ownsSteps(kind, ids) {
      return active() && ids.length > 0 && ids.every((id, index) => {
        const step = historyStep(kind, kind === "undo" ? ids.length - 1 - index : index);
        return step && step.id === id && (access === "edit" || scopedEditOwners.get(step) === view.token);
      });
    }
    function applySteps(kind, ids) {
      if (specWork || saving || !ownsSteps(kind, ids)) return false;
      for (const id of kind === "undo" ? ids.toReversed() : ids) {
        if (historyStep(kind, 0)?.id !== id || apply(view, request({ kind })).reason)
          return false;
      }
      return true;
    }
    return {
      request,
      ownsUndoSuffix: ids => ownsSteps("undo", ids),
      ownsRedoPrefix: ids => ownsSteps("redo", ids),
      undoSteps: ids => applySteps("undo", ids),
      redoSteps: ids => applySteps("redo", ids),
      apply: (message, renderContext) => apply(view, message, undefined, renderContext),
      movePosition(id) {
        if (!active() || specWork || !allowed(view, "move") || moveError(view.page, id, view.selection)) return null;
        const { x, y } = graph.getNode(id);
        return { x, y };
      },
      cardBounds(id) {
        if (!active() || specWork || !allowed(view, "resize")) return null;
        const node = graph.getNode(id);
        if (!resizableLayer(node, view.page) || !["RECTANGLE", "FRAME"].includes(node.type)) return null;
        if (!getNodeEditCapability(graph, id).editable) return null;
        return { x: node.x, y: node.y, width: node.width, height: node.height };
      },
      canPreviewOpacity(id) {
        return active() && !specWork && allowed(view, "opacity") && !liveError(view.page, id);
      },
      undoStep: () => active() ? history.peekUndo()?.id : undefined,
      trackUndoStep(id) {
        const step = active() && history.peekUndo();
        if (!step || step.id !== id) return null;
        const tracked = trackedUndoSteps.get(step) ?? { state: "applied" };
        trackedUndoSteps.set(step, tracked);
        return () => tracked.state;
      },
      applySpec: message => applySpec(view, message),
      prepareVectorizeImage(id, { ck, renderer }) {
        if (!active() || specWork || saving || view.selection[0] !== id || !canVectorizeSelection(view)) return null;
        editor.setCanvasKit(ck, renderer);
        try {
          return vector.prepareImageVectorization(id);
        } finally {
          editor.removeCanvasRenderer(renderer);
        }
      },
      laysVariables,
      recordTransfer({ revision: expected, page, visit }, label, edit) {
        if (!active() || access !== "edit" || specWork || saving || expected !== revision ||
            page !== view.page || visit !== view.visit) throw Error("Transfer target changed");
        const before = cursor(), oldest = history.stacks.undo[0], previous = rows(page);
        editor.state.currentPageId = page;
        editor.select(view.selection);
        graph.withBufferedEvents(() => editor.recordEdit({ label, selection: "restore" }, () => {
          editor.select(edit());
        }));
        if (cursor() === before) return null;
        view.selection = [...editor.state.selectedIds];
        sequence++;
        emptied = picker = typing = null;
        updateRevision(view, previous, oldest);
        return cursor();
      },
      previewStyle(id, textSession) {
        if (!active() || specWork || !key(textSession)) return;
        return structuredClone(insertionStyle(view, { kind: "replaceText", id, textSession }));
      },
      // Only valid, new text edits need fonts. Recheck the attachment,
      // visit and revision after the asynchronous measurement.
      async applyText(message, fits, measure) {
        if (!textEdits.has(message?.intent?.kind)) return refuse("invalid");
        const request = structuredClone(message);
        const result = apply(view, request, measureText);
        if (result !== measureText) return result;
        // offersFace is permissive until the family catalog resolves.
        // Check the displayed character's family before measuring a face
        // change, then revalidate the attachment and revision after the wait.
        const { kind, id, toggle, start, end } = request.intent;
        let family;
        if (kind === "formatText" && faceEdit(toggle)) {
          const offset = start === end ? 0 : start;
          const [shown] = characterStyles(graph.getNode(id), offset, offset + 1);
          family = toggle === "fontFamily" ? request.intent.input : shown.fontFamily;
        }
        while (true) {
          const catalog = faceCatalogVersion;
          if (family !== undefined) {
            await fontManager.familyFaces(family);
            const checked = apply(view, request, measureText);
            if (checked !== measureText) return checked;
            if (catalog !== faceCatalogVersion) continue;
          }
          const accepted = await fits(structuredClone(request.intent), structuredClone(insertionStyle(view, request.intent)));
          if (family !== undefined && catalog !== faceCatalogVersion) {
            const checked = apply(view, request, measureText);
            if (checked !== measureText) return checked;
            continue;
          }
          const commit = () => apply(view, request, accepted === true);
          return measure ? withTextMeasurer(measure, commit) : commit();
        }
      },
      snapshot: () => (!active() ? refuse("detached") : specWork ? refuse("spec-busy") : snapshot(view)),
      async exportCurrent(expectedTarget, format, { signal } = {}) {
        if (!active()) throw Error("detached");
        return readDocumentState(async () => {
          const { target, settings } = exportSettings(view);
          if (expectedTarget !== undefined && !isEqual(target, expectedTarget)) throw Error("stale");
          if (format !== undefined && (format !== "SVG" || target.scope !== "selection" || target.nodeIds.length !== 1))
            throw Error("SVG export requires one selected layer");
          const at = { revision, visit: view.visit };
          const file = await exportAssets(graph, target, format === "SVG" ? [{ format: "svg" }] : settings, { signal });
          if (active() && at.revision === revision && at.visit === view.visit &&
              isEqual(target, exportSettings(view).target)) {
            view.exportResult = { ...at, target, warnings: structuredClone(file.warnings) };
          }
          return file;
        });
      },
      resolveVariable(nodeId, variableId) {
        if (!active()) return refuse("detached");
        if (specWork) return refuse("spec-busy");
        const result = resolveOnPage(graph, view.page, nodeId, variableId);
        return result.reason ? refuse(result.reason) : { ...header(), ...result };
      },
      find(options) {
        if (!active()) return refuse("detached");
        if (specWork) return refuse("spec-busy");
        if (!options || typeof options !== "object" || Array.isArray(options)) return refuse("invalid");
        const { query, scope = "page", matchCase = false, wholeWord = false, names = true } = options;
        if (typeof query !== "string" || !["page", "document"].includes(scope) ||
            typeof matchCase !== "boolean" || typeof wholeWord !== "boolean" || typeof names !== "boolean") {
          return refuse("invalid");
        }
        const pattern = textSearchPattern(query, { matchCase, wholeWord });
        if (!pattern) return { ...header(), matches: [] };
        const pages = scope === "document" ? graph.getPages().map(page => page.id) : [view.page];
        try {
          for (const page of pages) populateFigPage(graph, page);
        } catch {
          return refuse("page-load");
        }
        return { ...header(), matches: pages.flatMap(page => findOnPage(graph, page, pattern, { names })) };
      },
      statusReview(workflow, moves) {
        if (!active()) return refuse("detached");
        if (specWork) return refuse("spec-busy");
        try {
          populateAllFigPages(graph);
        } catch {
          return refuse("page-load");
        }
        const review = statusReview(graph, workflow, moves);
        return review ? { ...header(), ...review } : refuse("invalid");
      },
      sampleMotion(frameId, time) {
        if (!active()) return refuse("detached");
        if (specWork) return refuse("spec-busy");
        const result = sampleMotion(graph, view.page, frameId, time, resizesText);
        return result.reason ? refuse(result.reason) : { ...header(), ...result };
      },
      startBehaviourPlayback(rootId) {
        if (!active()) return refuse("detached");
        if (specWork) return refuse("spec-busy");
        if (!key(rootId)) return refuse("invalid");
        if (rootId === view.page || !onPage(graph, view.page, rootId)) return refuse("unknown-layer");
        const visit = view.visit, startedAt = revision;
        const playback = createBehaviourSession(graph, rootId, {
          behaviourControls, openedControls, resolvePlayState, resolveTransition, easingPosition, findLayerByPath, layerPath,
          status: () => !active() ? "detached" : specWork ? "spec-busy"
            : view.visit !== visit || revision !== startedAt ? "stale" : undefined,
        });
        if (playback.reason) return refuse(playback.reason);
        return { ...header(), ...Object.fromEntries(Object.entries(playback).map(([method, run]) =>
          [method, (...args) => ({ ...header(), ...run(...args) })])) };
      },
      presentationSlides() {
        if (!active()) return refuse("detached");
        if (specWork) return refuse("spec-busy");
        return { ...header(), slides: presentationSlides(graph, view.page, { timeline: motionTimeline }) };
      },
      samplePresentation(slideIndex, time, buildClock) {
        if (!active()) return refuse("detached");
        if (specWork) return refuse("spec-busy");
        if (!Number.isFinite(slideIndex)) return refuse("invalid");
        const slides = presentationSlides(graph, view.page, { timeline: motionTimeline });
        if (!slides.length) return refuse("no-slides");
        const index = Math.min(Math.max(0, Math.trunc(slideIndex)), slides.length - 1);
        const { id } = slides[index];
        const build = buildClock === undefined ? undefined : sampleSlideBuild(graph, id, buildClock);
        if (build?.reason) return refuse(build.reason);
        const result = sampleFrameMotion(graph, graph.getNode(id), time, resizesText);
        return result.reason ? refuse(result.reason) : {
          ...header(), slideIndex: index, slideNumber: index + 1, slideCount: slides.length, ...result,
          ...(build && { build }),
        };
      },
      samplePresentationTransition(fromSlideId, time, options) {
        if (!active()) return refuse("detached");
        if (specWork) return refuse("spec-busy");
        const result = sampleSlideTransition(graph, view.page, fromSlideId, time, resizesText, options);
        return result.reason ? refuse(result.reason) : { ...header(), ...result };
      },
      exportDesignTokens() {
        return !active() ? refuse("detached") : specWork ? refuse("spec-busy") : exportDesignTokens(graph);
      },
      async exportTokenStylesheet(options = { format: "css" }) {
        return active() ? readDocumentState(() => tokenStylesheet(graph, options)) : refuse("detached");
      },
      // The layer itself, or the closest one around it that can be selected.
      selectable(id, page = view.page) {
        if (!active() || specWork) return;
        const seen = new Set();
        while (id && !seen.has(id) && !selectable(page, id)) {
          seen.add(id);
          id = graph.getNode(id)?.parentId;
        }
        return seen.has(id) ? undefined : id;
      },
      // A single shared delta is enough. A slow consumer pulls a fresh snapshot.
      sync(lastRevision, lastVisit = 0) {
        if (!active()) return refuse("detached");
        if (specWork) return refuse("spec-busy");
        if (lastVisit !== view.visit) return snapshot(view);
        if (lastRevision === revision) return metadata(view);
        if (delta?.page === view.page && lastRevision === revision - 1) {
          return { ...metadata(view), delta: structuredClone(delta) };
        }
        return snapshot(view);
      },
      beginDrag(layer, baseRevision = revision, visit = view.visit) {
        if (baseRevision !== revision || visit !== view.visit || !active() || specWork ||
            access === "read" || moveError(view.page, layer))
          return null;
        const draft = { intent: null };
        view.draft = draft;
        const current = () => active() && !specWork && view.draft === draft;
        return {
          sample(x, y) {
            if (!current() || !finite(x, y)) return false;
            draft.intent = { kind: "move", id: layer, x, y };
            return true;
          },
          preview: () => (current() && draft.intent ? { ...draft.intent } : null),
          cancel() {
            if (current()) view.draft = null;
          },
          finish(requestId) {
            if (!current()) return refuse("no-draft");
            view.draft = null;
            if (!draft.intent) return refuse("no-draft");
            return apply(view, request(draft.intent, requestId));
          },
        };
      },
      detach() {
        if (!active()) return;
        assertReadable();
        views.delete(id);
        view.draft = null;
        journal.push({ detach: view.token });
      },
    };
  }

  function assertCanJoinRoom(seed) {
    assertReadable();
    if (closed || roomBinding) throw new Error("document cannot join another room");
    const first = graph.getNode(firstPage);
    if (!seed && (revision || graph.nodes.size !== 2 || first?.name !== "Page 1" ||
        graph.images.size || graph.variables.size || readComments(graph).length || graph.figSchemaDeflated))
      throw new Error("joining a room needs a fresh document");
  }

  // Peers' changes are no undo step here, but they invalidate drafts and may remove pages.
  function adoptRoomChanges() {
    const pages = new Set(graph.getPages().map(page => page.id));
    firstPage = graph.getPages()[0].id;
    if (!pages.has(editor.state.currentPageId)) editor.state.currentPageId = firstPage;
    revision++;
    delta = null;
    picker = typing = moveGesture = emptied = null;
    for (const view of views.values()) {
      if (!pages.has(view.page)) {
        view.page = firstPage;
        view.visit++;
      }
      view.selection = view.selection.filter(id => selectable(view.page, id));
      view.draft = null;
    }
  }

  function setRoomComment(thread) {
    assertReadable();
    const comments = readComments(graph);
    const existing = comments.findIndex(comment => comment.id === thread.id);
    if (existing < 0) comments.push(thread);
    else if (isEqual(comments[existing], thread)) return;
    else comments[existing] = thread;
    graph.runOutsideEdits(() => writeComments(graph, comments));
    roomEdits++;
    revision++;
    delta = null;
    roomBinding.onEdit(LOCAL_ORIGIN);
  }

  // The pinned room follows the Core editor itself; this is what it needs of one.
  function bindCollabEditor({ seed, isReadOnly, onEdit, onClose }) {
    assertCanJoinRoom(seed);
    const binding = { onEdit, onClose };
    roomBinding = binding;
    const active = () => {
      if (roomBinding !== binding) throw new Error("room document detached");
    };
    return {
      editor: {
        get graph() { return graph; },
        isReadOnly,
        onEditorEvent: editor.onEditorEvent,
        requestRender: editor.requestRender,
        refreshVariables: scope => editor.refreshVariables(scope),
        refreshDocumentSettings: () => editor.refreshDocumentSettings(),
        adoptChanges: apply => apply(),
        get currentPageId() { return editor.state.currentPageId; },
        switchPage: async id => { editor.state.currentPageId = id; },
        // Sessions have no document name to share.
        documentName: "",
        setDocumentName() {},
        onDocumentRenamed: () => () => {},
      },
      // A shared file must hold every page before peers can see it.
      loadPages() {
        active();
        for (const page of graph.getPages(true)) loadPage(page.id);
      },
      loadPage(id) {
        active();
        assertReadable();
        return graph.getNode(id)?.type === "CANVAS" && loadPage(id);
      },
      getComments() {
        active();
        assertReadable();
        return readComments(graph);
      },
      adopt({ changed } = {}) {
        active();
        if (changed) roomEdits++;
        adoptRoomChanges();
      },
      setComment(thread) {
        active();
        setRoomComment(thread);
      },
      close() {
        if (roomBinding === binding) roomBinding = undefined;
      },
    };
  }

  return {
    attach,
    bindCollabEditor,
    noteShaderFrameAlias(id, image, next) {
      if (!shaderFrameAliases.has(id)) shaderFrameAliases.set(id, new Map());
      const aliases = shaderFrameAliases.get(id);
      for (const [source, current] of aliases) {
        if (current === image) aliases.set(source, next);
      }
      aliases.set(image, next);
    },
    drawPageFrames(page, rasterizer, { renderer, ck, measure, onProgress, signal } = {}) {
      const drawing = readDocumentState(() => shaderDrawQueue.then(async () => {
        if (closed || !rasterizer) return;
        signal?.throwIfAborted();
        const current = editor;
        current.setShaderRasterizer(rasterizer);
        try {
          const start = () => {
            if (renderer) current.setCanvasKit(ck, renderer);
            return current.drawPageShaderFrames(page, { onProgress, signal });
          };
          await (measure ? withTextMeasurer(measure, start) : start());
        } finally {
          current.setShaderRasterizer(null);
          if (renderer) current.removeCanvasRenderer(renderer);
        }
      }));
      shaderDrawQueue = drawing.catch(() => {});
      return drawing;
    },
    ready: () => (closed ? refuse("closed") : { ...header(), pageIds: graph.getPages().map(p => p.id) }),
    log: () => structuredClone(journal),
    // Capture the checkpoint before asynchronous I/O. The writer is added in 0103.
    beginSave() {
      assertReadable();
      if (closed || saving) throw new Error("save unavailable");
      picker = null;
      typing = null;
      moveGesture = null;
      journal.push({ save: "begin" });
      const ticket = { ...header(), cursor: cursor(), roomEdits };
      saving = ticket;
      return {
        ...header(),
        complete(ok) {
          if (closed || saving !== ticket) return false;
          saving = null;
          journal.push({ save: ok === true ? "written" : "failed" });
          if (ok === true) {
            saved = ticket.cursor;
            savedRoomEdits = ticket.roomEdits;
            sequence++;
          }
          return true;
        },
      };
    },
    close() {
      if (closed) return;
      assertReadable();
      closed = true;
      roomBinding?.onClose();
      views.clear();
      replies.clear();
      shaderFrameAliases.clear();
      journal.length = 0;
      stopTrackingUndo();
      editor.dispose();
      editor.releaseGraphResources();
      graph = editor = flushConnectors = vector = history = delta = saving = null;
    },
  };
}

// Rebuild the same logical trace with fresh document, attachment and graph IDs.
// This is an internal journal of accepted commands, never imported file data.
function* replaySteps(session, log, graph) {
  let save;
  const handles = new Map(),
    ids = new Map(),
    views = new Map();
  function remap(intent, handle) {
    if (["slideAdd", "slideDuplicate", "slideDelete", "slideNotes", "slideSkip", "slideResize", "slideReorder", "slideNewRow", "slideMoveRow"].includes(intent.kind)) {
      const next = { ...intent };
      for (const field of ["id", "beforeId", "besideId", "afterId"]) {
        if (ids.has(next[field])) next[field] = ids.get(next[field]);
      }
      return next;
    }
    if (componentEdits.has(intent.kind)) return remapComponent(intent, ids, graph);
    if (boardEdits.has(intent.kind)) return remapBoard(intent, ids);
    if (asyncSpecEdits.has(intent.kind)) return remapSpec(intent, ids);
    if (intent.kind === "select")
      return { ...intent, ids: intent.ids.map(id => ids.get(id) ?? id) };
    if (intent.kind === "setShaderPaint" && intent.ids !== undefined)
      return { ...intent, ids: intent.ids.map((id) => ids.get(id)) };
    if (intent.kind === "exportSetting") {
      const { target } = intent;
      return { ...intent, target: target.scope === "page"
        ? { ...target, pageId: handle.snapshot().page }
        : { ...target, nodeIds: target.nodeIds.map(id => ids.get(id) ?? id) } };
    }
    // A batch can reference the same object more than once.
    if (["delete", "opacity", "duplicate", "move", "resize", "layout", "replaceText", "setShaderPaint", "setShaderEffect", "setShaderEffects"].includes(intent.kind)) {
      return { ...intent, id: ids.get(intent.id) ?? intent.id };
    }
    if (intent.kind === "setStatus") return { ...intent, ids: intent.ids.map(id => ids.get(id) ?? id) };
    if (intent.kind === "replaceFindMatches") {
      return {
        ...intent,
        matches: intent.matches.map(match => ({
          ...match,
          pageId: ids.get(match.pageId) ?? session.ready().pageIds[0],
          nodeId: ids.get(match.nodeId) ?? match.nodeId,
        })),
      };
    }
    if (intent.kind === "create" && Object.hasOwn(intent, "parentId"))
      return { ...intent, parentId: ids.get(intent.parentId) };
    if (intent.kind === "vector" && ["boolean", "flatten", "setStrokeEndpoint", "swapStrokeEndpoints"].includes(intent.op))
      return { ...intent, ids: intent.ids.map(id => ids.get(id) ?? id) };
    if (intent.kind === "vector" && ["closeOpenPath", "reverseOpenPath", "setVertexCornerRadius", "vectorizeImage"].includes(intent.op))
      return { ...intent, id: ids.get(intent.id) ?? intent.id };
    if (intent.kind === "reparent") {
      return { ...intent, id: ids.get(intent.id), parentId: ids.get(intent.parentId) ?? session.ready().pageIds[0] };
    }
    if (intent.kind === "batch") return { ...intent, items: intent.items.map(remap) };
    if (variableEdits.has(intent.kind)) {
      const next = { ...intent };
      for (const field of ["id", "collectionId", "modeId", "styleId", "variableId"]) {
        if (ids.has(next[field])) next[field] = ids.get(next[field]);
      }
      if (intent.kind === "variableValue") next.value = remapVariableValue(intent.value, ids);
      if (intent.kind === "variableMoveToGroup") next.variableIds = intent.variableIds.map(id => ids.get(id) ?? id);
      return next;
    }
    return intent;
  }
  try {
    for (const entry of structuredClone(log)) {
      if (entry.attach) {
        const handle = session.attach(entry.attach, entry.access);
        handles.set(entry.view, handle);
        views.set(entry.attach, handle);
      } else if (entry.detach) {
        const handle = handles.get(entry.detach);
        views.delete(handle.snapshot().view);
        handle.detach();
      } else if (entry.save) {
        if (entry.save === "begin") save = session.beginSave();
        else {
          save.complete(entry.save === "written");
          save = undefined;
        }
      } else {
        const handle = handles.get(entry.view);
        const result = yield { handle, request: handle.request(remap(entry.intent, handle)) };
        if (result.reason) throw new Error(result.reason);
        if (entry.created) ids.set(entry.created, result.created);
        if (entry.createdChildren) {
          const { childIds } = graph.getNode(result.created);
          entry.createdChildren.forEach((id, index) => ids.set(id, childIds[index]));
        }
        if (entry.createdDescendants) {
          const descendants = graph.flattenTree(result.created);
          entry.createdDescendants.forEach((id, index) => ids.set(id, descendants[index].node.id));
        }
        if (entry.propertyId) ids.set(entry.propertyId, result.propertyId);
        if (entry.defaultModeId) ids.set(entry.defaultModeId, result.defaultModeId);
        if (entry.imported) {
          const current = importedTokenIds(graph, result);
          entry.imported.forEach((group, i) => group.forEach((id, j) => ids.set(id, current[i][j])));
        }
      }
    }
    // In-flight I/O belongs to the original incarnation. Keep the last confirmed checkpoint.
    save?.complete(false);
    return { session, views };
  } catch (error) {
    session.close();
    throw error;
  }
}

export function replay(doc, log, generateId, graph = new SceneGraph(generateId), renderContext) {
  const session = bindDocument(doc, graph);
  const steps = replaySteps(session, log, graph);
  let step = steps.next();
  while (!step.done) {
    const { handle, request } = step.value;
    let result;
    try {
      if (asyncSpecEdits.has(request.intent.kind)) throw new Error("Use replayAsync for spec edits");
      result = handle.apply(request, renderContext);
    } catch (error) {
      steps.throw(error);
    }
    step = steps.next(result);
  }
  return step.value;
}

export async function replayAsync(doc, log, generateId, graph = new SceneGraph(generateId), renderContext) {
  const session = bindDocument(doc, graph);
  const steps = replaySteps(session, log, graph);
  let step = steps.next();
  while (!step.done) {
    const { handle, request } = step.value;
    let result;
    try {
      result = asyncSpecEdits.has(request.intent.kind) ? await handle.applySpec(request)
        : handle.apply(request, renderContext);
    } catch (error) {
      steps.throw(error);
    }
    step = steps.next(result);
  }
  return step.value;
}
