import { pathTextSelectionQuads } from "../node_modules/@open-pencil/core/dist/text/path/caret.js";
import { fontVerticalMetricsSync, shapedAdvancesSync } from "../node_modules/@open-pencil/core/dist/text/font/glyphs.js";
import { alignedInk, measureInk } from "./text-ink.mjs";
import { stageTargets } from "../node_modules/@open-pencil/core/dist/canvas/issues/layout.js";
import { TextMatchStage } from "../node_modules/@open-pencil/core/dist/canvas/text-matches/stage.js";
import { pathTextEditChanges } from "../node_modules/@open-pencil/core/dist/editor/text/path-edit.js";
import { renderShaderEffectInput } from "../node_modules/@open-pencil/core/dist/editor/shaders/input.js";
import { variantPropertyValues } from "../node_modules/@open-pencil/core/dist/editor/components/variants/saved.js";
import { textAutoResizeChanges } from "../node_modules/@open-pencil/core/dist/layout/text/auto-resize.js";
import { withTextBaselineMeasurer, withTextMeasurer } from "../node_modules/@open-pencil/core/dist/layout/text/measurement.js";
import { characterStyles } from "../node_modules/@open-pencil/core/dist/text/character/style.js";
import { isLibraryCollection } from "@open-pencil/scene-graph";
import { collectionsBoundIn } from "@open-pencil/scene-graph/variables";
import { faceStyleKey } from "@open-pencil/scene-graph/font-style";
import { toExtendedSRGB } from "@open-pencil/scene-graph/color";
import { isVisibleMask } from "@open-pencil/scene-graph/masks";
import { axisSizing, counterAxisSpacingOf, flowChildren, MAX_GRID_TRACKS, MAX_LAYOUT_LENGTH, paintOrder } from "@open-pencil/scene-graph/layout";
import { frameLabelPlacement } from "selection-placement";
import { fitViewport, SELECTION_INSETS } from "viewport-fit";
import { pointAtArc, textPathStartArc } from "../node_modules/@open-pencil/core/dist/text/path/sampling.js";
import { createSceneGeometry, panelNumber, panelPosition, selectionPath } from "@open-pencil/core/geometry";
import { DEFAULT_FRAME_FILL, DEFAULT_SHAPE_FILL, SECTION_CORNER_RADIUS, SECTION_DEFAULT_FILLS, SECTION_DEFAULT_STROKE } from "@open-pencil/core/constants";
import { getAxisAlignedWorldBounds, getNodeLocalMatrix, getNodeWorldBounds, getWorldMatrix, isTransformed } from "@open-pencil/scene-graph/coordinate";
import { CHECKBOX_HIT_ROOM, CHECKBOX_SIZE } from "../node_modules/@open-pencil/core/dist/text/checkbox.js";
import { detectTextDirection, resolveNodeLayoutDirection } from "@open-pencil/scene-graph/text/direction";
import { textParagraphRanges, textVerticalOffset } from "@open-pencil/scene-graph/text";
import { clipsChildren } from "@open-pencil/scene-graph/node-defaults";
import { componentPropertyDefinitions, exposableInstances, exposedInstances } from "@open-pencil/scene-graph/components";
import { behaviourOwner, findLayerByPath, layerPath, readBehaviour } from "@open-pencil/scene-graph/behaviours";
import { behaviourControls, openedControls } from "@open-pencil/dom-css/export";
import { instanceMainComponent } from "@open-pencil/scene-graph/instances";
import { slotPropertyId } from "@open-pencil/scene-graph/slots";
import { computeBounds, GeometryCommand, readGeometryBlob } from "@open-pencil/scene-graph/geometry";
import { isWholeEllipse } from "@open-pencil/scene-graph/outline";
import { arcOutline } from "@open-pencil/scene-graph/paths";
import { connectorSublayers } from "@open-pencil/scene-graph/connectors";
import { createStillPaint, paintShows, patternSourceIds, stillFramePixels } from "@open-pencil/scene-graph/paints";
import { OPEN_PENCIL_PLUGIN_DATA, readPluginData, withAllPluginData } from "@open-pencil/scene-graph/plugin-data";
import { readShaderPaints, shaderEffectChain, shaderEffectImages, shaderOfEffect, shaderOfPaint, withShaderPaints } from "@open-pencil/scene-graph/shaders";
import { layerImageHashes } from "@open-pencil/scene-graph/transfer";
import { animatesUnder, motionTimeline } from "@open-pencil/scene-graph/motion";
import { timedBuild } from "@open-pencil/scene-graph/slides";
import demo from "./demo.fig";
import { indexedPathGlyphs, openArchive, writeExportSettingsFig, resolveFigComponent } from "./archive.mjs";
import { createDocumentGraph, getNodeEditCapability, resolvePlayState, sampleSceneColor, sampleScenePixels } from "@open-pencil/core";
import { getPageColor } from "@open-pencil/core/figma-api";
import { readIcon } from "@open-pencil/scene-graph/icons";
import { extractExportGraph, figFormat } from "@open-pencil/core/io";
import { populateAllFigPages } from "@open-pencil/core/io/formats/fig";
import { flowGaps, gapTick, layOutPreparedText } from "@open-pencil/core/layout";
import { drawPresentation, placeSlide } from "@open-pencil/core/present";
import {
  createLibraryUpdatePreview, findLibraryDefinition, publishLibraryInDocument, readPublishedLibraryRevision,
  readSourceLibraryPublication, serializeLibraryRevision, validateLibraryRevision, writeSourceLibraryPublication,
} from "@open-pencil/core/library";
import { renderToBytes } from "raster-surface";
import { prepareSelectionRenderGraph } from "raster-selection";
import { exportBounds, renderNodesToImage, withHeadlessExport } from "@open-pencil/core/io/formats/raster";
import { setCanvasKitLocator } from "@open-pencil/core/canvaskit";
import { setHTMLEngineLocator } from "@open-pencil/html-engine/styles";
import { TextEditor, automaticUnderline, getStyleAt, fontFeaturesSync, documentFontStatus, fontFaceDemand, fontManager, fontResolver, prepareGraphFonts, textHasFallbackScript, withTextInkMeasurer } from "@open-pencil/core/text";

import { readBrowserFonts } from "./browser-fonts.mjs";
import { boardEdits, boardProfile, supportedShapeWithTextSize } from "./boards.mjs";
import { behaviourBounds, isOverlay, playbackControls } from "./behaviours.mjs";
import { statusEdits } from "./statuses.mjs";
import { asyncSpecEdits, readSpec } from "./specs.mjs";
import {
  componentEdits, componentError, inspectLibraryRevision, libraryEdits, planLibraryEdit, projectLibraries,
  projectPropertyControls, propertySwapId, switchedVariant, unchangedComponent,
} from "./components.mjs";
import { saveFigGrids } from "./fig-grid.mjs";
import { drawableEffects } from "./layer-effects.mjs";
import { keepFonts } from "./kept-fonts.mjs";
import { resolvePresentationTransition } from "./motion.mjs";
import { deckRowTargets, deckSlideEditorRows, deckSlideTarget, emptyDeckTarget, presentationSlides, slideNotesTarget } from "./presentation.mjs";
import { editableImageFillIndex, figTransferDocument, imageCropWindow, isClipboardShape } from "./fig-transfer.mjs";
import { BrowserTransferProvider, restoreWebTransfer } from "./transfer-providers.mjs";
import { WorkspaceTransferController } from "./transfer-workspace.mjs";
import { childOrderParent, frameLibraryInstance, movableNestedFrame, movableNestedRectangle, nestedSizingParent, plainFrame, resizableLayer, selectionTranslation, transformedSection } from "./session.mjs";
import { allowOnlineFonts, onlineFontsAllowed, retryOnlineFonts, startOnlineFonts } from "./online-fonts.mjs";
import { variableEdits } from "./session.mjs";
import { layerSharedStyles } from "./styles.mjs";
import { documentVariableCatalog, documentVariableValue, layerVariableBindings, layerVariableValues, preserveRenderVariableModes } from "./variables.mjs";
import { vectorArtworkChildren } from "./vector.mjs";
import { bindDocument, changedText, decorationColor, editedContent, canResizeLabel, editableLabel, selectedTextTarget, replaceablePath, validPathText, validTextInput, featureStates, figureProperties, faceProperties, fontAxes, sizeBinding, lengthProperties, isTextLength, validTextLength, formattedContent, isParagraphLength, paragraphProperties, validParagraphLength, textRange, validDecorationColor, validAxisInput, validFontSize, validMaxLines, validUnderlineLength, frameTypes, insertLine, shaderPaintTargets } from "./session.mjs";

const asset = (file) => new URL(file, self.location).href;
setCanvasKitLocator(asset);
setHTMLEngineLocator(() => asset("html-engine.wasm"));
// Core loads its other bundled fonts when text first needs them, but finds no
// window in a worker and looks for them on disk. Styles that load together
// share one file, as in Core.
const fontRequests = new Map();
fontManager.fetchBundledFont = url => {
  if (!fontRequests.has(url)) fontRequests.set(url, (async () => {
    const response = await fetch(asset(url.replace(/^\//, "")));
    if (!response.ok) throw Error("Cannot load " + url);
    return response.arrayBuffer();
  })().finally(() => fontRequests.delete(url)));
  return fontRequests.get(url);
};
startOnlineFonts();

// A host with installed or online fonts finds a fallback for Chinese, Japanese, Korean and
// Arabic text whose own font did not load. Core alone leaves that text blank.
let installedFonts = false;
let forgetInstalledFonts;
export function useInstalledFonts(load, forget) {
  installedFonts = true;
  forgetInstalledFonts = forget;
  fontManager.setFallbackUserAgent(navigator.userAgent);
  fontManager.setHostFontLoader(load);
}
let keptFonts;
export function keepOnlineFonts() {
  keptFonts = keepFonts();
}
// A browser can allow its fonts while a document is open. Draw it again.
export async function useBrowserFonts(list) {
  installedFonts = true;
  fontManager.setFallbackUserAgent(navigator.userAgent);
  await readBrowserFonts(list);
  if (session && !chapters) forgetMissingFonts();
}

async function fonts() {
  for (const [family, file] of [
    ["Inter", "InterVariable.ttf"],
    ["OpenPencil Emoji Metrics", "OpenPencilEmojiMetrics-Regular.ttf"],
    ["Noto Naskh Arabic", "NotoNaskhArabic-Regular.ttf"],
  ]) {
    const response = await fetch(asset(file));
    if (!response.ok) throw Error("Cannot load " + file);
    await fontManager.markLoaded(family, "Regular", await response.arrayBuffer());
  }
}

let archive, graph, session, view, agentView, ticket;
// Views share the document writer and raster cache. Each attachment owns its selection.
let tree;
let behaviourRun;
// Until a zoom is chosen the host fits content to its available canvas.
// Explicit cameras store the world point at the viewport center and an absolute scale.
const fixedCameras = new WeakMap();
const fixed = (pane, page) => fixedCameras.get(pane)?.has(page);
function setCamera(pane, camera) {
  if (camera === null) {
    fixedCameras.get(pane)?.delete(pane.snapshot().page);
    return;
  }
  const { x, y, zoom } = camera;
  if (!(zoom >= 0.02 && zoom <= 256)) throw Error("Invalid zoom");
  const result = pane.apply(pane.request({ kind: "camera", x, y, zoom }));
  if (result.reason) throw Error(result.reason);
  if (!fixedCameras.has(pane)) fixedCameras.set(pane, new Set());
  fixedCameras.get(pane).add(result.page);
}

const leaves = node => node.children ? node.children.flatMap(leaves) : [node.pane];

function replacePane(node, pane, replacement) {
  if (!node.children) return node.pane === pane ? replacement : node;
  const children = node.children.map(child => replacePane(child, pane, replacement)).filter(Boolean);
  return children.length === 1 ? children[0] : { ...node, children };
}

// Only send layout and ordered selections to hosts, never attachment handles.
function layout(node) {
  if (!node.children) return {};
  return { id: node.id, down: node.down, children: node.children.map(layout) };
}
const rendered = new Map();
// A shader can replace its PNG without changing its image key. The
// headless renderer retains decoded images between layer exports.
const dirtyFrames = new Set();
const privateFrames = new Set();
const restoredPosters = new Set();
// Patterns borrow pixels from outside the raster, including other pages.
// Track only cached owners, even for unresolved or chained references.
const patternOwners = new Set();
function rememberRaster(id) {
  const node = graph.getNode(id);
  rendered.set(id, node.type === "TEXT" ? { x: node.x, y: node.y } : null);
  if (patternSourceIds(node).length ||
      (node.childIds.length && graph.flattenTree(id).some(child => patternSourceIds(child.node).length))) {
    patternOwners.add(id);
  }
}
function invalidatePatterns() {
  for (const id of patternOwners) rendered.delete(id);
  patternOwners.clear();
}
const retired = new Set();
// A dirty layer can still have an image on the host after losing its
// rendered marker. Track host ownership independently until replacement.
const published = new Set();
let visiblePages = new Set();
function releaseDepartedPages(visited, images, clearedImages) {
  for (const id of clearedImages) published.delete(id);
  if ([...visiblePages].some(page => !visited.has(page))) {
    for (const id of published) {
      if (visited.has(graph.getNode(id)?.parentId)) continue;
      published.delete(id);
      rendered.delete(id);
      patternOwners.delete(id);
      clearedImages.push(id);
    }
  }
  visiblePages = visited;
  for (const image of images) published.add(image.id);
}
// Root modes with a web compositing path over an opaque page.
const compositeModes = new Set([
  "DARKEN", "MULTIPLY", "LIGHTEN", "SCREEN", "COLOR_DODGE",
  "OVERLAY", "HARD_LIGHT", "DIFFERENCE", "EXCLUSION",
  "HUE", "SATURATION", "COLOR", "LUMINOSITY", "LINEAR_DODGE", "LINEAR_BURN",
  "COLOR_BURN", "SOFT_LIGHT",
]);
const textRasterFields = [
  "listSpacing", "paragraphSpacing", "paragraphIndent",
  "textAutoResize", "textAlignHorizontal", "textAlignVertical", "textDirection", "leadingTrim", "textTruncation", "maxLines", "hangingList",
  "text", "styleRuns", "textParagraphs", "fontFeatures", "lineHeight", "letterSpacing", "fontSize", "fontFamily", "fontWeight", "fontStyle", "italic", "fontVariations", "opticalSizeFromFontSize", "textDecoration", "textCase",
  "textDecorationStyle", "textDecorationSkipInk", "textDecorationFills", "textDecorationThickness", "textUnderlineOffset",
];
const rasterFields = new Set([
  ...textRasterFields, "derivedTextGlyphs", "derivedTextHeight",
  "width", "height", "rotation", "skew", "flipX", "flipY",
  "layoutMode", "itemReverseZIndex", "clipsContent", "cornerRadius", "cornerSmoothing", "independentCorners",
  "topLeftRadius", "topRightRadius", "bottomRightRadius", "bottomLeftRadius",
  "pluginData", "isMask", "maskType", "blendMode", "effects", "opacity", "fills", "strokes", "independentStrokeWeights",
  "borderTopWeight", "borderRightWeight", "borderBottomWeight", "borderLeftWeight",
  "vectorNetwork", "fillGeometry", "strokeGeometry", "strokeCap", "strokeJoin",
  "type", "componentId", "childIds", "instanceOverrides", "componentPropertyAssignments", "variableModes",
]);

// Headless rendering can allocate its own graph. Give only user insertions
// deterministic IDs in the test bundle, independent of renderer startup.
let nextId = 1;
function insertShape(editor, page, intent, index = -1) {
  const { shape = "RECTANGLE", parentId = page, name, x, y, width, height } = intent;
  if (shape === "TEXT") return editor.createShape(shape, x, y, width, height, parentId, name);
  let id;
  if (FIXED_TEST_IDS) {
    do {
      id = "4242:" + nextId++;
    } while (graph.isEntityIdTaken(id));
  }
  if (shape === "LINE") return insertLine(editor, page, intent, id);
  return editor.recordEdit(
    { label: "Create " + shape.toLowerCase(), selection: "keep" },
    () => {
      const created = graph.createNode(
        shape,
        parentId,
        {
          name,
          x,
          y,
          width,
          height,
          ...(shape === "FRAME" && { clipsContent: true }),
          ...(shape === "POLYGON" && { pointCount: 3 }),
          ...(shape === "SECTION" && {
            cornerRadius: SECTION_CORNER_RADIUS,
            strokes: [structuredClone(SECTION_DEFAULT_STROKE)],
          }),
          fills: shape === "FRAME" ? [structuredClone(DEFAULT_FRAME_FILL)]
            : shape === "SECTION" ? [structuredClone(SECTION_DEFAULT_FILLS.light)]
            : shape === "POLYGON" || shape === "STAR" ? [structuredClone(DEFAULT_SHAPE_FILL)]
            : [{ type: "SOLID", color: { r: 0.25, g: 0.5, b: 0.75, a: 1 }, opacity: 1, visible: true }],
        },
        id,
      );
      if (index >= 0) graph.insertChildAt(created.id, parentId, index);
      return created.id;
    },
  );
}

export class UnsupportedPage extends Error {
  constructor() {
    super("Unsupported page contents");
  }
}

// A tall frame can use the same pixel budget as a 4096 square. Check
// the actual export too, since strokes and overflowing children can grow it.
function fitsRaster(width, height) {
  return width > 0 && height > 0 && width <= 8192 && height <= 8192 &&
    Math.ceil(width) * Math.ceil(height) <= 4096 ** 2;
}

function container(node) {
  return ["FRAME", "SECTION", "COMPONENT", "COMPONENT_SET", "INSTANCE", "SLIDE"].includes(node?.type);
}

function simpleEllipse(node) {
  return node?.type === "ELLIPSE" && !node.isMask && !node.internalOnly &&
    isWholeEllipse(node) && !node.fillGeometry.length && !node.strokes.some(paintShows);
}

function simpleLine(node) {
  return node?.type === "LINE" && node.height === 0 && !node.isMask && !node.internalOnly &&
    !node.skew && node.strokeCap === "NONE" &&
    node.strokes.every(stroke => !paintShows(stroke) || ((stroke.cap ?? node.strokeCap) === "NONE" &&
      (stroke.weight ?? node.strokeWeight) === 1));
}

function vectorLayer(node) {
  return (node?.type === "VECTOR" || node?.type === "BOOLEAN_OPERATION") &&
    !node.internalOnly && !node.isMask;
}

function simplePolygonalShape(node) {
  return ((node?.type === "POLYGON" && node.pointCount === 3) ||
    (node?.type === "STAR" && node.pointCount === 5 && node.starInnerRadius > 0 && node.starInnerRadius < 1)) &&
    !node.cornerRadius &&
    !node.isMask && !node.internalOnly && !node.fillGeometry.length && !node.strokes.some(paintShows);
}

// Page leaves move by their saved origin. A sticky owns its generated
// text and author as part of one raster, with no child editing.
// Path lettering needs the saved glyphs. Core places them relative to
// the path box, which can differ from the enclosing selection box.
const generatedLeaves = new Set(["STICKY", "SHAPE_WITH_TEXT", "CONNECTOR", "SPEC"]);

function pageLeaf(node) {
  return node?.type === "RECTANGLE" || simpleEllipse(node) || simpleLine(node) || simplePolygonalShape(node) || vectorLayer(node) ||
    (generatedLeaves.has(node?.type) && !node.isMask && !node.internalOnly && !node.skew) ||
    (node?.type === "TEXT" && !node.isMask && !node.internalOnly &&
      (!node.textPathData || node.derivedTextGlyphs?.length > 0));
}

// Empty frames and placed icons move as one layer on any page.
function wholePageFrame(node, scene = graph) {
  return node && node.type !== "SLIDE" && container(node) && !node.isMask && !node.internalOnly &&
    !node.rotation && !node.skew && !node.flipX && !node.flipY && node.visible &&
    node.layoutMode === "NONE" && scene.getNode(node.parentId)?.type === "CANVAS" &&
    (node.childIds.length === 0 ||
      (!!readIcon(node) && scene.getChildren(node.id).every(child => child.type === "VECTOR" && vectorLayer(child))));
}

function movableLayer(node, scene = graph) {
  return pageLeaf(node) || movableFrame(node, scene);
}

function positionableLayer(node, page, scene = graph) {
  return node?.parentId === page ? !node.internalOnly && !node.isMask && movableLayer(node, scene)
    : movableNestedRectangle(scene, node, page);
}

function canNudge(node, page) {
  return node?.parentId === page
    ? !node.locked && !node.internalOnly && !node.isMask && movableLayer(node)
    : movableNestedFrame(graph, node, page) || movableNestedRectangle(graph, node, page);
}

function canvasDuplicate(node, page) {
  return node?.parentId === page && node.visible && !node.locked && !node.internalOnly &&
    !node.isMask && movableLayer(node);
}

function framedPage(page) {
  const [first] = graph.getChildren(page);
  return container(first) && !wholePageFrame(first);
}

function motionTarget(state) {
  if (state.selection.length !== 1) return;
  const node = graph.getNode(state.selection[0]);
  if (node?.type !== "FRAME" || !node.visible || node.parentId !== state.page || !animatesUnder(graph, node.id)) return;
  const { duration, autoplay, loop } = motionTimeline(node);
  if (Number.isFinite(duration) && duration > 0)
    return { frameId: node.id, duration, autoplay: autoplay !== false, loop: loop !== false };
}

function behaviourRoot(state) {
  if (state.selection?.length !== 1) return;
  const node = graph.getNode(state.selection[0]);
  if (node?.visible && node.parentId === state.page) return node.id;
}

function behaviourTarget(state) {
  const rootId = behaviourRoot(state);
  if (rootId && playbackControls(graph, rootId, { behaviourControls, openedControls, resolvePlayState, findLayerByPath }).size)
    return { rootId };
}

function supportedBox(n) {
  if (n.type === "SLIDE_GRID")
    return [n.width, n.height].every(size => Number.isFinite(size) && size >= 0);
  if (n.type === "LINE") return n.height === 0 && n.width > 0 && n.width <= 4096;
  if (n.type === "SHAPE_WITH_TEXT") return supportedShapeWithTextSize(n.width, n.height);
  // A zero maximum can collapse either axis. Overflowing children still
  // go through the actual ink budget in render().
  if (frameTypes.has(n.type) || vectorLayer(n) || n.type === "GROUP" || n.type === "CONNECTOR")
    return n.width >= 0 && n.height >= 0 && fitsRaster(Math.max(1, n.width), Math.max(1, n.height));
  return n.width > 0 && n.height > 0 && ((n.width <= 4096 && n.height <= 4096) ||
    (container(n) && fitsRaster(n.width, n.height)));
}

function supported(page, scene = graph, { widget = false } = {}) {
  const layers = page && scene.getChildren(page.id);
  // The widget scales a single page image. It needs neither a leading
  // container for section projection nor full-size per-layer rasters.
  const checkBox = widget
    ? node => [node.width, node.height].every(size => Number.isFinite(size) && size >= 0)
    : supportedBox;
  return !(
    !layers ||
    layers.some(
      (n, i) =>
        (n.type !== "SLIDE_GRID" && !pageLeaf(n) && !clipboardPageShape(n) && !clipboardPageGroup(n) && !vectorArtworkChildren(scene, n) &&
          !wholePageFrame(n, scene) && !shapeFrame(n, scene) &&
          (!container(n) ||
            (n.type === "SECTION" && (!n.visible || (!widget && i !== 0 && !container(layers[0])))) ||
            (n.rotation && !(i === 0 && transformedSection(scene, n))))) ||
        !checkBox(n),
    )
  );
}

function clipboardPageShape(node) {
  return isClipboardShape(node.type) && !node.internalOnly && !node.isMask && !node.skew;
}

function clipboardPageGroup(node) {
  return node.type === "GROUP" && !node.internalOnly && !node.isMask && !node.skew && node.layoutMode === "NONE";
}

function clipboardFrameVector(node) {
  return node.type === "VECTOR" && vectorLayer(node);
}

function clipboardFrameChild(node) {
  return clipboardPageShape(node) || clipboardPageGroup(node) || clipboardFrameVector(node);
}

function projectComponentProperties(node) {
  const instance = node.type === "INSTANCE";
  const definitions = instance ? componentPropertyDefinitions(graph, node) : node.componentPropertyDefinitions;
  const main = instance ? instanceMainComponent(graph, node) : undefined;
  const frames = new Map();
  function findSlotFrames(parent) {
    for (const child of graph.getChildren(parent.id)) {
      const propertyId = slotPropertyId(child);
      if (propertyId) {
        if (!frames.has(propertyId)) frames.set(propertyId, []);
        frames.get(propertyId).push(child.id);
      }
      if (child.type !== "INSTANCE") findSlotFrames(child);
    }
  }
  if (definitions.some(def => def.type === "SLOT")) findSlotFrames(node);
  const supportedDefinitions = definitions.filter(def =>
    def.type === "BOOLEAN" || def.type === "TEXT" || def.type === "INSTANCE_SWAP" || def.type === "VARIANT" || def.type === "SLOT")
    .map(({ id, name, type, defaultValue, description, preferredValues, slotSettings }) => ({ id, name, type, defaultValue,
      // A FIG can keep a property's values only on the variants.
      ...(type === "VARIANT" && { variantOptions: variantPropertyValues(graph, instance ? main?.parentId : node.id, id) }),
      ...(type === "SLOT" && { description, preferredValues: preferredValues ?? [], slotSettings, frameIds: frames.get(id) ?? [] }) }));
  const properties = { componentPropertyDefinitions: supportedDefinitions };
  if (instance) {
    // A variant instance shows its component's values, not an assignment.
    const values = main?.componentPropertyValues;
    properties.componentPropertyAssignments = Object.fromEntries(supportedDefinitions.flatMap(({ id, name, type }) => {
      const source = type === "VARIANT" ? values : node.componentPropertyAssignments;
      const key = type === "VARIANT" ? name : id;
      return source && Object.hasOwn(source, key) ? [[id, source[key]]] : [];
    }));
  } else if (node.type === "COMPONENT_SET") {
    // Variants are not selectable layers, so their values are edited from the set.
    properties.componentVariants = graph.getChildren(node.id).filter(child => child.type === "COMPONENT")
      .map(({ id, componentPropertyValues }) => ({ id, componentPropertyValues }));
  }
  return properties;
}

function projectNestedInstances(node) {
  const project = (instance, isExposedInstance) => ({
    id: instance.id, name: instance.name, isExposedInstance, ...projectComponentProperties(instance),
  });
  if (node.type === "INSTANCE") {
    const exposed = owner => {
      resolveFigComponent(graph, owner.componentId);
      return exposedInstances(graph, owner).flatMap(instance => [instance, ...exposed(instance)]);
    };
    return {
      isExposedInstance: node.isExposedInstance,
      exposedInstances: exposed(node).map(instance => project(instance, true)),
    };
  }
  const candidates = exposableInstances(graph, node.id).map(instance => project(instance, instance.isExposedInstance));
  return { exposableInstances: candidates, exposedInstances: candidates.filter(instance => instance.isExposedInstance) };
}

const discoveredLibraries = new Map();
let lastPublication, documentName;
let browsedVariableId = null;

async function open({ name, data, recovered, documentKind = "design" }, { widget = false, onProgress } = {}) {
  if (session || !/\.(fig|jam|deck)$/i.test(name)) throw Error("Choose a .fig, .jam or .deck document");
  discoveredLibraries.clear();
  lastPublication = null;
  archive = data === undefined ? null : await openArchive(data);
  graph = archive ? archive.graph : createDocumentGraph(documentKind, "light");
  onProgress?.({ phase: "populating-page" });
  documentName = name.replace(/\.(fig|jam|deck)$/i, "");
  const [page] = graph.getPages();
  if (!supported(page, graph, { widget })) {
    throw Error("This version supports top-level rectangles, simple ellipses, lines and triangles, vectors, Boolean layers, text, sticky notes, frames, slides, components, component sets, instances and supported section pages");
  }
  // A nested layer's pixels belong to its top-level raster. Invalidate
  // the cached owner while leaving unrelated siblings intact.
  function invalidateOwner(id, includeSelf = true) {
    const owner = graph.closest(id, node => rendered.has(node.id));
    if (owner && (includeSelf || owner.id !== id)) rendered.delete(owner.id);
  }
  function invalidate(id, changes) {
    invalidatePatterns();
    if ("pluginData" in changes) {
      const node = graph.getNode(id);
      if (node) for (const shader of readShaderPaints(node)) dirtyFrames.add(shader.image);
    }
    const repaint = Object.keys(changes).some(key => rasterFields.has(key));
    if (!repaint && !("x" in changes || "y" in changes || "visible" in changes)) return;
    // Page-aligned glyph rasters can follow whole-pixel moves. A fractional
    // move changes the antialiasing relative to the page grid, even on undo.
    const origin = rendered.get(id);
    const node = origin && graph.getNode(id);
    const shifted = node && (!Number.isInteger(node.x - origin.x) || !Number.isInteger(node.y - origin.y));
    invalidateOwner(id, repaint || !!shifted);
  }
  graph.emitter.on("node:updated", invalidate);
  graph.emitter.on("node:previewUpdated", invalidate);
  function retire(id) {
    rendered.delete(id);
    retired.add(id);
  }
  graph.emitter.on("node:created", node => {
    invalidatePatterns();
    invalidateOwner(node.parentId);
  });
  graph.emitter.on("node:deleted", (id, parent) => {
    invalidatePatterns();
    if (graph.getNode(parent)?.type === "CANVAS") retire(id);
    else invalidateOwner(parent);
  });
  function changeParent(id, previous, parent) {
    invalidatePatterns();
    invalidateOwner(parent);
    if (!previous || previous === parent) return;
    invalidateOwner(previous);
    // A former root no longer has a row of its own. Drop its cached
    // image even if an earlier edit already marked it for replacement.
    if (graph.getNode(previous)?.type === "CANVAS" && graph.getNode(parent)?.type !== "CANVAS") {
      retire(id);
    }
  }
  graph.emitter.on("node:reparented", changeParent);
  graph.emitter.on("node:reordered", (id, parent, index, previous) => changeParent(id, previous, parent));
  await fonts();
  const createShape = widget ? insertWidgetRectangle : insertShape;
  session = bindDocument(crypto.randomUUID(), graph, createShape, recovered || archive?.repaired,
    ({ shape = "RECTANGLE", width, height }) => shape !== "RECTANGLE" || fitsRaster(width, height), positionableLayer);
  view = session.attach("canvas");
}

// Selection and placement alone can reuse the same Core raster.
let chapters;
let chapter = 0;
// Keep texture bytes and full paints on the worker. A rectangle's hit
// outline needs only visible paint presence, stroke widths and placement.
// Auto-layout exports already carry positions. Expose bounded, plain
// frame trees for selection only, leaving their raster and edits at the root.
function simpleFrame(c) {
  return c.type === "FRAME" && !c.isMask && !c.internalOnly &&
    !c.rotation && !c.skew && !c.flipX && !c.flipY;
}

function frameShape(node) {
  return !node.internalOnly && !node.isMask && (node.type === "RECTANGLE" || node.type === "BOOLEAN_OPERATION");
}

// Selection can descend into more layouts than whole-frame dragging supports.
function supportedCardChildren(children, selectionPage, hasLibraryInstance = false) {
  return children.every(c => !c.internalOnly && !c.isMask &&
    (c.type === "RECTANGLE" || (c.type === "TEXT" && !c.skew) ||
      (hasLibraryInstance && (clipboardPageShape(c) || (c.type === "BOOLEAN_OPERATION" && !c.skew))) ||
      (selectionPage && (simpleFrame(c) || frameLibraryInstance(graph, c, selectionPage)))));
}

function canvasSpacingFrame(node, page) {
  return node && node.parentId === page && node.visible && !node.locked && simpleFrame(node) &&
    (node.layoutMode === "HORIZONTAL" || node.layoutMode === "VERTICAL");
}

function counterGapMarks(node, scene) {
  if (node.layoutWrap !== "WRAP" || node.counterAxisAlignContent === "SPACE_BETWEEN") return [];
  const row = node.layoutMode === "HORIZONTAL";
  const alongStart = row ? node.paddingLeft : node.paddingTop;
  const alongEnd = row ? node.width - node.paddingRight : node.height - node.paddingBottom;
  if (alongEnd <= alongStart) return [];
  const lines = [];
  for (const child of flowChildren(scene, node)) {
    const bounds = child.rotation || child.skew ? getNodeWorldBounds(child) : child;
    const start = row ? bounds.y : bounds.x;
    const end = start + (row ? bounds.height : bounds.width);
    const line = lines.at(-1);
    if (line && start < line.end && end > line.start) {
      line.start = Math.min(start, line.start);
      line.end = Math.max(end, line.end);
    } else lines.push({ start, end });
  }
  const alongMiddle = (alongStart + alongEnd) / 2;
  return lines.slice(1).map((next, index) => {
    const previous = lines[index];
    const direction = next.start < previous.start ? -1 : 1;
    const start = direction === 1 ? previous.end : next.end;
    const end = direction === 1 ? next.start : previous.start;
    const middle = (start + end) / 2;
    return {
      field: "counterAxisSpacing", horizontal: !row, direction, index,
      rect: row ? { x: alongStart, y: start, width: alongEnd - alongStart, height: end - start }
        : { x: start, y: alongStart, width: end - start, height: alongEnd - alongStart },
      tick: row ? { x: alongMiddle, y: middle } : { x: middle, y: alongMiddle },
    };
  });
}

function canvasGapMarks(node, scene) {
  const horizontal = node.layoutMode === "HORIZONTAL";
  const rtl = horizontal && resolveNodeLayoutDirection(node, resolveNodeLayoutDirection(scene.getNode(node.parentId))) === "RTL";
  const marks = node.primaryAxisAlign === "SPACE_BETWEEN" ? [] : flowGaps(node, scene)
    .map(gap => ({ ...gap, field: "itemSpacing", horizontal, direction: rtl ? -1 : 1 }));
  if (node.layoutWrap === "WRAP" && counterAxisSpacingOf(node) > 0) {
    for (const mark of counterGapMarks(node, scene)) {
      const { x, y } = mark.tick;
      if ((mark.horizontal ? mark.rect.width : mark.rect.height) > 0 &&
          x >= 0 && x <= node.width && y >= 0 && y <= node.height) marks.push(mark);
    }
  }
  return marks;
}

function canvasPaddingMarks(node) {
  if (!(node.width > 0 && node.height > 0)) return [];
  const marks = [];
  const top = Math.min(node.paddingTop, node.height);
  if (top > 0) marks.push({
    field: "paddingTop", horizontal: false, direction: 1, index: 0,
    rect: { x: 0, y: 0, width: node.width, height: top },
    tick: { x: node.width / 2, y: top / 2 },
  });
  const bottom = Math.min(node.paddingBottom, node.height);
  if (bottom > 0) marks.push({
    field: "paddingBottom", horizontal: false, direction: -1, index: 0,
    rect: { x: 0, y: node.height - bottom, width: node.width, height: bottom },
    tick: { x: node.width / 2, y: node.height - bottom / 2 },
  });
  const left = Math.min(node.paddingLeft, node.width);
  if (left > 0) marks.push({
    field: "paddingLeft", horizontal: true, direction: 1, index: 0,
    rect: { x: 0, y: 0, width: left, height: node.height },
    tick: { x: left / 2, y: node.height / 2 },
  });
  const right = Math.min(node.paddingRight, node.width);
  if (right > 0) marks.push({
    field: "paddingRight", horizontal: true, direction: -1, index: 0,
    rect: { x: node.width - right, y: 0, width: right, height: node.height },
    tick: { x: node.width - right / 2, y: node.height / 2 },
  });
  return marks;
}

function movableFrame(node, scene) {
  return wholePageFrame(node, scene) || (node?.visible && !node.locked &&
    node.layoutMode !== "NONE" && simpleFrame(node) && scene.getNode(node.parentId)?.type === "CANVAS" &&
    supportedCardChildren(scene.getChildren(node.id)));
}

function shapeFrame(node, scene) {
  return simpleFrame(node) && node.visible && node.layoutMode === "NONE" &&
    scene.getChildren(node.id).every(child => frameShape(child) || clipboardFrameChild(child));
}

function drawFrames(page) {
  function visit(parent) {
    const children = graph.getChildren(parent.id);
    if (parent.itemReverseZIndex && parent.layoutMode !== "NONE") children.reverse();
    return children.flatMap(node => {
      if (!node.visible || node.locked || node.internalOnly) return [];
      const children = node.childIds.length ? visit(node) : [];
      if (node.type !== "FRAME" && !children.length) return [];
      const [a, c, x, b, d, y] = getWorldMatrix(node, graph);
      return [{
        ...(node.type === "FRAME" && { id: node.id }),
        transform: [a, b, c, d, x, y], width: node.width, height: node.height,
        clip: clipsChildren(node), children,
      }];
    });
  }
  return visit(graph.getNode(page));
}

function insideFrame(child, root, x, y) {
  return child.visible && !child.internalOnly && !child.isMask && !child.rotation && !child.skew &&
    !child.strokes.some(paintShows) && x >= 0 && y >= 0 &&
    x + child.width <= root.width && y + child.height <= root.height;
}

// An unclipped grid can use the same bounded search as a clipped frame
// when its painted descendants stay inside the enclosing root frame. Keep overflow trees atomic.
function containedFrame(scene, frame, levels, root, ox, oy) {
  return levels > 0 && simpleFrame(frame) && frame.layoutMode === "NONE" &&
    frame.fills.some(paintShows) && scene.getChildren(frame.id).every(c => {
      const x = ox + c.x, y = oy + c.y;
      return insideFrame(c, root, x, y) &&
        (frameShape(c) || containedFrame(scene, c, levels - 1, root, x, y));
    });
}

function outlineShape(n) {
  return {
    type: n.type, width: n.width, height: n.height, flipX: n.flipX, flipY: n.flipY,
    rotation: n.rotation, skew: n.skew,
    cornerRadius: n.cornerRadius, cornerSmoothing: n.cornerSmoothing, independentCorners: n.independentCorners,
    topLeftRadius: n.topLeftRadius, topRightRadius: n.topRightRadius,
    bottomLeftRadius: n.bottomLeftRadius, bottomRightRadius: n.bottomRightRadius,
  };
}

function clipboardHitOutline(n) {
  const visible = { visible: true, opacity: 1 };
  return { ...outlineShape(n), strokeWeight: n.strokeWeight, strokeCap: n.strokeCap,
    fills: n.type !== "LINE" && n.fills.some(paintShows) ? [visible] : [],
    strokes: n.strokes.filter(paintShows).map(({ weight, align, cap }) => ({ ...visible, weight, align, cap })),
    ...(n.type === "ELLIPSE" ? { arcData: n.arcData, fillGeometry: [], strokeGeometry: [],
      ...(n.arcData && { ellipseContours: arcOutline(n).contours }) } :
      n.type !== "LINE" ? { pointCount: n.pointCount, starInnerRadius: n.starInnerRadius } : {}),
  };
}

// Imported circles often carry a four-cubic outline. Only project a
// single simple convex contour: cancelled edges and holes need a full
// winding-aware stroke probe on the native side.
function savedCircle(node) {
  if (node.vectorNetwork || node.fillGeometry.length !== 1 || node.width < 1) return;
  const blob = node.fillGeometry[0].commandsBlob;
  // A move, four cubic commands with three coordinate pairs each, and close.
  if (blob.length !== 9 + 4 * 25 + 1) return;
  const commands = [], points = [];
  readGeometryBlob(blob, (command, coords) => {
    commands.push(command);
    for (let i = 0; i < coords.length; i += 2) points.push([coords[i], coords[i + 1]]);
  });
  const { MOVE, CUBIC, CLOSE } = GeometryCommand;
  if (commands.join() !== [MOVE, CUBIC, CUBIC, CUBIC, CUBIC, CLOSE].join() ||
      points[0][0] !== points[12][0] || points[0][1] !== points[12][1]) return;
  if (new Set(points.slice(0, 12).map(p => p.join())).size !== 12) return;
  let side = 0;
  for (let i = 0; i < 12; i++) {
    const [x, y] = points[i], [tx, ty] = points[i + 1];
    if (!(x >= 0 && x <= node.width && y >= 0 && y <= node.height)) return;
    for (const [px, py] of points) {
      const sign = Math.sign((tx - x) * (py - y) - (ty - y) * (px - x));
      if (sign && side && sign !== side) return;
      side ||= sign;
    }
  }
  if (side) return points;
}

function projectedBox(n, graph, row) {
  const [a, c, tx, b, d, ty] = getNodeLocalMatrix(n, { x: 0, y: 0 });
  const axes = [a, b, c, d, tx, ty];
  // Store an offset so a live move can carry the label without a worker round trip.
  const label = frameLabelPlacement(n, graph, undefined, { x: 0.5, y: 1 });
  const sizeAnchor = [label.x - row.x, label.y - row.y, label.rotation];
  const bounds = getNodeWorldBounds({ ...n, x: row.x, y: row.y });
  return { axes, sizeAnchor, bounds };
}

function projectSizing(row, node) {
  const canFill = !!row.nested && !!nestedSizingParent(graph, node, graph.pageOf(node.id));
  const mode = canFill ? node.layoutMode : row.layoutMode;
  const canHug = mode != null && mode !== "NONE";
  if (!canFill && !canHug) return;
  row.canFill = canFill;
  row.canHug = canHug;
  row.widthSizing = axisSizing(graph, node, "HORIZONTAL");
  row.heightSizing = axisSizing(graph, node, "VERTICAL");
}

function hitRows(rows, sectionDepth = 0, coverage = false, transformed = false, frameDepth = 0, root = null, ox = 0, oy = 0) {
  for (const row of rows) {
    const n = graph.getNode(row.id);
    // Keep the two profile paths explicit on both hosts.
    if (graph.documentColorSpace === "srgb" && compositeModes.has(n.blendMode))
      row.blendMode = n.blendMode;
    if (graph.documentColorSpace === "display-p3" && compositeModes.has(n.blendMode))
      row.p3Blend = n.blendMode;
    const { x, y } = panelPosition(n, graph);
    row.panel = { x: panelNumber(x), y: panelNumber(y), dx: n.x - x, dy: n.y - y };
    if (!coverage && !n.locked && positionableLayer(n, graph.pageOf(n.id)) &&
        getNodeEditCapability(graph, n.id).editable) {
      row.positionable = true;
      if (row.nested) row.positionOrigin = { x: n.x, y: n.y };
    }
    // A leading frame owns guide navigation. On section pages expose
    // each simple section for read-only navigation.
    if (sectionDepth && !n.visible) row.hidden = true;
    if (container(n) && !n.visible) row.hidden = true;
    if (container(n)) row.frame = true;
    row.type = n.type;
    if (n.type === "INSTANCE") row.componentId = n.componentId;
    if (movableFrame(n, graph) || (row.nested && movableNestedFrame(graph, n, graph.pageOf(n.id))))
      row.movableFrame = true;
    if (row.nested && row.movableFrame) row.moveOrigin = { x: n.x, y: n.y };
    if (n.layoutMode === "HORIZONTAL" || n.layoutMode === "VERTICAL") row.flexLayout = true;
    if (canNudge(n, graph.pageOf(n.id))) row.nudgable = true;
    if (!row.nested && canvasDuplicate(n, graph.pageOf(n.id))) row.duplicable = true;
    if (!row.nested && frameTypes.has(n.type) && n.visible && !n.locked &&
        graph.getNode(n.parentId)?.type === "CANVAS" && getNodeEditCapability(graph, n.id).editable)
      row.layoutMode = n.layoutMode;
    if (row.nested) {
      const parent = childOrderParent(graph, n, graph.pageOf(n.id));
      if (parent) row.childOrderIndex = parent.childIds.indexOf(n.id);
    }
    projectSizing(row, n);
    if (row.layoutMode != null && row.layoutMode !== "NONE") {
      const roundedWidth = Math.round(n.width);
      if (n.minWidth != null || (roundedWidth > 0 && roundedWidth <= MAX_LAYOUT_LENGTH))
        row.minWidth = n.minWidth;
      if (n.maxWidth != null || (roundedWidth >= 0 && roundedWidth <= MAX_LAYOUT_LENGTH))
        row.maxWidth = n.maxWidth;
      const roundedHeight = Math.round(n.height);
      if (n.minHeight != null || (roundedHeight > 0 && roundedHeight <= MAX_LAYOUT_LENGTH))
        row.minHeight = n.minHeight;
      if (n.maxHeight != null || (roundedHeight >= 0 && roundedHeight <= MAX_LAYOUT_LENGTH))
        row.maxHeight = n.maxHeight;
      row.paddingTop = n.paddingTop;
      row.paddingRight = n.paddingRight;
      row.paddingBottom = n.paddingBottom;
      row.paddingLeft = n.paddingLeft;
      if (n.layoutMode === "GRID") {
        row.gridColumnGap = n.gridColumnGap;
        row.gridRowGap = n.gridRowGap;
        if (!n.internalOnly && !n.isMask) {
          row.gridTemplateColumns = n.gridTemplateColumns;
          row.gridTemplateRows = n.gridTemplateRows;
          row.gridTrackBounds = { count: MAX_GRID_TRACKS, value: MAX_LAYOUT_LENGTH };
        }
      } else {
        row.itemSpacing = n.itemSpacing;
        row.primaryAxisAlign = n.primaryAxisAlign;
        row.counterAxisAlign = n.counterAxisAlign;
        row.layoutWrap = n.layoutWrap;
        if (n.layoutWrap === "WRAP") row.counterAxisSpacing = counterAxisSpacingOf(n);
        if (canvasSpacingFrame(n, n.parentId)) {
          row.canvasGaps = canvasGapMarks(n, graph);
          row.canvasPadding = canvasPaddingMarks(n);
          if (n.layoutMode === "HORIZONTAL")
            row.layoutRTL = resolveNodeLayoutDirection(n, resolveNodeLayoutDirection(graph.getNode(n.parentId))) === "RTL";
        }
      }
    }
    if (!row.nested && !coverage && resizableLayer(n, graph.pageOf(n.id))) {
      row.resizable = true;
      const lockedRatio = n.targetAspectRatio;
      if (lockedRatio?.x > 0 && lockedRatio.y > 0) {
        const aspect = lockedRatio.x / lockedRatio.y;
        if (Number.isFinite(aspect) && aspect > 0) row.resizeAspect = aspect;
      }
    }
    // Frame padding uses rectangular hits even outside a painted corner.
    // Keep the drawing path separate from rectangle hit geometry.
    if (n.type === "FRAME" && (n.cornerRadius > 0 || n.independentCorners))
      row.hoverOutline = { ...outlineShape(n), fills: [], strokes: [] };
    // The snapshot precedes export. Hug sizing can change the frame itself
    // as well as its children, so fit and clipping need the resolved box.
    if (!row.nested && (frameTypes.has(n.type) || n.type === "STICKY") && n.layoutMode !== "NONE") {
      row.width = n.width;
      row.height = n.height;
    }
    if (!row.nested && row.type && !generatedLeaves.has(n.type)) {
      const page = graph.pageOf(n.id);
      const targets = [];
      const vectorHost = n.parentId === page && plainFrame(n);
      const collect = parent => {
        const children = graph.getChildren(parent.id);
        if (parent.itemReverseZIndex) children.reverse();
        for (const child of children) {
          if (editableLabel(child, page, graph) && !child.text.includes("\r")) {
            const [a, c, x, b, d, y] = getWorldMatrix(child, graph);
            targets.push({ id: child.id, name: child.name, parentId: child.parentId, nested: true,
              editableText: true, textBox: true, x, y, width: child.width, height: child.height,
              axes: [a, b, c, d, 0, 0], bounds: getAxisAlignedWorldBounds(child, graph) });
          } else if (vectorHost && parent === n && clipboardFrameVector(child)) {
            const target = { id: child.id, name: child.name, parentId: child.parentId, nested: true,
              locked: child.locked, x: row.x + child.x, y: row.y + child.y, width: child.width, height: child.height };
            hitRows([target], 0, false, true);
            targets.push(target);
          } else if (child.childIds.length && child.visible && !child.locked && !child.internalOnly && !child.isMask) {
            collect(child);
          }
        }
      };
      if (n.visible && !n.locked && !n.internalOnly && !n.isMask) collect(n);
      if (targets.some(target => target.editableText)) {
        row.contents = targets;
        row.boundTextContents = true;
        row.clip = clipsChildren(n);
        row.ownsGaps = true;
        continue;
      }
    }
    // Core takes the whole instance on a plain click. On a deep press
    // only hit geometry under an unpainted instance can stop the search.
    const framedInstance = row.nested && frameLibraryInstance(graph, n, graph.pageOf(n.id));
    if (framedInstance) {
      row.hasPaint = true;
      if (n.fills.some(paintShows) || n.strokes.some(paintShows)) continue;
      row.clip = clipsChildren(n);
    }
    const artwork = vectorArtworkChildren(graph, n);
    // Reparent preserves the offset from the leading frame. A clipped parent
    // can also project vector artwork without counting groups as frame levels.
    if (root && row.movableFrame) {
      const fits = containedFrame(graph, n, 1, root, ox, oy);
      if (fits && insideFrame(n, root, ox, oy)) row.nestInto = "contained";
      else if (fits || artwork) row.nestInto = "clipped";
    }
    const world = transformed || (n.type === "SECTION" && transformedSection(graph, n)) ||
      (artwork && isTransformed(n));
    if (world) {
      // Raster offsets remain relative to the saved origin. Store the
      // complete local-to-page placement relative to that same origin.
      const [a, c, tx, b, d, ty] = getWorldMatrix(n, graph);
      row.axes = [a, b, c, d, tx - row.x, ty - row.y];
      row.bounds = getAxisAlignedWorldBounds(n, graph);
      const label = frameLabelPlacement(n, graph, undefined, { x: 0.5, y: 1 });
      row.sizeAnchor = [label.x - row.x, label.y - row.y, label.rotation];
    }
    const coveredFrame = coverage && n.type === "FRAME";
    if (artwork && !coveredFrame && (n.type !== "FRAME" || !artwork.every(frameShape))) {
      row.frame = true;
      row.hidden = row.hidden || !n.visible;
      row.clip = clipsChildren(n);
      row.hasPaint = n.fills.some(paintShows) || n.strokes.some(paintShows);
      const children = artwork.filter(child => !child.isMask && !child.internalOnly).map(child => ({
        id: child.id, parentId: n.id, name: child.name, nested: true,
        locked: row.locked || child.locked, hidden: row.hidden || !child.visible,
        x: row.x + child.x, y: row.y + child.y, width: child.width, height: child.height,
      }));
      if (row.nested) row.contents = children;
      else row.parts = children;
      hitRows(children, 0, false, world);
      continue;
    }
    if (clipboardPageGroup(n) || coveredFrame || framedInstance) {
      const projected = world || isTransformed(n);
      if (!world && projected) Object.assign(row, projectedBox(n, graph, row));
      row.hidden = row.hidden || !n.visible;
      if (coveredFrame) {
        row.clip = clipsChildren(n);
        row.hasPaint = n.fills.some(paintShows) || n.strokes.some(paintShows);
      }
      const children = graph.getChildren(n.id).filter(child =>
        child.visible && !child.isMask && !child.internalOnly && !(framedInstance && child.locked)).map(child => ({
        id: child.id, parentId: n.id, name: child.name, type: child.type, nested: true, locked: child.locked,
        x: row.x + child.x, y: row.y + child.y, width: child.width, height: child.height,
      }));
      if (coveredFrame) row.frameCoverage = children;
      else row.coverage = children;
      hitRows(children, 0, true, projected || framedInstance);
      continue;
    }
    if (n.type === "SECTION") {
      // Open a simple frame row for navigation only. More complex sections
      // retain the atomic cover fallback and no section owns frame guides.
      if ((row !== rows[0] && !rows[0].section) || (!world && (n.flipX || n.flipY || n.skew || n.layoutMode !== "NONE"))) continue;
      const frames = graph.getChildren(n.id);
      if (!frames.length || (!world && !frames.every(simpleFrame))) continue;
      row.section = true;
      row.hasPaint = n.fills.some(paintShows) || n.strokes.some(paintShows);
      row.clip = clipsChildren(n);
      row.parts = frames.map(c => ({
        id: c.id, name: c.name, nested: true, locked: c.locked, clip: clipsChildren(c),
        ownsGaps: c.layoutMode !== "NONE",
        x: row.x + c.x, y: row.y + c.y, width: c.width, height: c.height,
      }));
      hitRows(row.parts, 1, false, world);
      continue;
    }
    // A page-level auto-layout frame owns the gaps between its children.
    // Use rendered positions and retain document order for keyboard navigation.
    // The leading plain frame uses parts below because it also owns guides.
    if (!sectionDepth && !row.nested && simpleFrame(n) && (n.layoutMode !== "NONE" || row !== rows[0])) {
      const auto = n.layoutMode !== "NONE";
      const children = graph.getChildren(n.id);
      const hasVector = !auto && plainFrame(n) && children.some(clipboardFrameVector);
      const hasLibraryInstance = children.some(c => frameLibraryInstance(graph, c, n.parentId));
      const contents = auto ? (supportedCardChildren(children, n.parentId, hasLibraryInstance) ? children : []) : children.filter(c =>
        frameShape(c) || frameLibraryInstance(graph, c, n.parentId) || (plainFrame(n) && clipboardFrameChild(c)) ||
        (plainFrame(n) && c.type === "TEXT" && !c.skew && !c.isMask && !c.internalOnly) ||
        (hasLibraryInstance && simpleFrame(c) && !c.childIds.length && c.layoutMode === "NONE") ||
        (c.type === "FRAME" && vectorArtworkChildren(graph, c)));
      if (contents.length && (contents.length === children.length || hasVector || (!auto && contents.some(clipboardPageGroup)))) {
        row.clip = clipsChildren(n);
        row.ownsGaps = auto || contents.length !== children.length;
        if (!auto) row.hasPaint = n.fills.some(paintShows) || n.strokes.some(paintShows);
        // Skip whole cards on misses only when no paint can escape the box.
        row.childrenInside = contents.every(c => !c.visible || (c.type !== "GROUP" && c.type !== "VECTOR" && !c.rotation && !c.skew &&
          !c.strokes.some(paintShows) && c.x >= 0 && c.y >= 0 &&
          c.x + c.width <= n.width && c.y + c.height <= n.height));
        row.firstOnTop = auto && n.itemReverseZIndex;
        if (row.layoutMode === "HORIZONTAL" && row.layoutRTL === undefined)
          row.layoutRTL = resolveNodeLayoutDirection(n, resolveNodeLayoutDirection(graph.getNode(n.parentId))) === "RTL";
        row.contents = contents.map(c => ({
          id: c.id, parentId: c.parentId, name: c.name, nested: true, locked: c.locked, hidden: !c.visible,
          x: row.x + c.x, y: row.y + c.y, width: c.width, height: c.height,
          // Empty siblings stay in Layers. Only their own paint can take a canvas hit.
          ...(!auto && hasLibraryInstance && c.type === "FRAME" && !c.childIds.length && { frameCoverage: [] }),
          ...(row.flexLayout && c.layoutPositioning === "ABSOLUTE" && { absolute: true }),
        }));
        hitRows(row.contents);
      }
      continue;
    }
    if (row.frame && (row.nested || row === rows[0]) && (world || (!n.flipX && !n.flipY && !n.skew)) && (sectionDepth || n.layoutMode === "NONE")) {
      // Keep contents in document order for Tab and Enter. Only the
      // pointer search follows first-on-top stacking.
      if (sectionDepth && n.layoutMode !== "NONE" && n.itemReverseZIndex) row.firstOnTop = true;
      const children = graph.getChildren(n.id);
      const hasVector = !row.nested && plainFrame(n) && children.some(clipboardFrameVector);
      // Up to three frame levels in a section (rows, row, card).
      // Keep deeper or unsupported subtrees atomic.
      const enclosing = root ?? n;
      const supportedChild = c => !c.isMask && !c.internalOnly && (frameShape(c) ||
        (!row.nested && frameLibraryInstance(graph, c, n.parentId)) ||
        (!row.nested && plainFrame(n) && clipboardFrameChild(c)) ||
        (c.type === "FRAME" && vectorArtworkChildren(graph, c)) ||
        (c.type === "TEXT" && !c.skew && (sectionDepth || (!row.nested && simpleFrame(n)))) ||
        (simpleFrame(c) && (sectionDepth ? sectionDepth < 3 :
          c.visible && c.layoutMode === "NONE" &&
          ((!row.nested && c.clipsContent) || containedFrame(graph, c, 2 - frameDepth, enclosing, ox + c.x, oy + c.y)))));
      const supported = children.every(supportedChild);
      // Inserting a frame into vector-only artwork breaks its special row
      // projection above. Only open plain frames can accept another child.
      if (frameDepth === 1 && row.movableFrame && supported) {
        if (n.clipsContent) row.acceptsFrame = "clipped";
        else if (containedFrame(graph, n, 2, enclosing, ox, oy)) row.acceptsFrame = "contained";
      }
      const part = c => ({
        id: c.id, parentId: c.parentId, name: c.name, nested: true, locked: c.locked, hidden: row.hidden,
        x: row.x + c.x, y: row.y + c.y, width: c.width, height: c.height,
      });
      // Mixed frames stay atomic. Project supported shapes for hit testing only,
      // outside the tree used by Tab, Enter and double-click.
      if (!supported && row.nested && !sectionDepth && children.every(c =>
        !c.isMask && !c.internalOnly && (!c.visible || c.type === "RECTANGLE" || (isWholeEllipse(c) &&
          c.width === c.height && c.width > 0 && !c.skew && !c.strokes.some(paintShows) &&
          (!c.fillGeometry.length || savedCircle(c)))))) {
        row.coverage = children.filter(c => c.visible).map(part);
        hitRows(row.coverage, 0, true);
      }
      row.hasPaint = (!supported && !row.coverage) || n.fills.some(paintShows) || n.strokes.some(paintShows);
      const projectedChildren = supported ? children : hasVector ? children.filter(supportedChild) : [];
      if (projectedChildren.length) {
        const parts = projectedChildren.map(part);
        if (row.nested) {
          row.contents = parts;
          if (sectionDepth) row.clip = clipsChildren(n);
        }
        else {
          row.clip = clipsChildren(n);
          if (!supported) row.ownsGaps = true;
          row.parts = parts;
        }
        for (let i = 0; i < parts.length; i++) {
          hitRows([parts[i]], sectionDepth ? sectionDepth + 1 : 0, false, world, frameDepth + 1,
            enclosing, ox + projectedChildren[i].x, oy + projectedChildren[i].y);
        }
      }
    }
    const circle = coverage && n.type === "ELLIPSE";
    const ellipse = simpleEllipse(n) && graph.getNode(n.parentId)?.type === "CANVAS";
    const line = simpleLine(n) && graph.getNode(n.parentId)?.type === "CANVAS";
    if (vectorLayer(n)) {
      if (!n.visible) row.hidden = true;
      else if (n.type === "VECTOR" && (world || (row.nested && isTransformed(n) && plainFrame(graph.getNode(n.parentId))))) {
        if (!world) Object.assign(row, projectedBox(n, graph, row));
        row.boxHit = true;
      }
      else if (n.type === "VECTOR" && (n.width === 0 || n.height === 0) && n.strokes.some(paintShows)) {
        if (!world && (n.rotation || n.skew)) Object.assign(row, projectedBox(n, graph, row));
        row.boxHit = true;
      }
      continue;
    }
    const polygonal = simplePolygonalShape(n) && graph.getNode(n.parentId)?.type === "CANVAS";
    if (!ellipse && !line && !polygonal && !circle && clipboardPageShape(n) &&
        (coverage || graph.getNode(n.parentId)?.type === "CANVAS" ||
          (row.nested && (plainFrame(graph.getNode(n.parentId)) || graph.getNode(n.parentId)?.layoutMode === "HORIZONTAL")))) {
      if (!n.visible) row.hidden = true;
      else {
        if (!world && (n.rotation || n.flipX || n.flipY)) Object.assign(row, projectedBox(n, graph, row));
        row.outline = clipboardHitOutline(n);
        if (world) row.worldOutline = true;
      }
      continue;
    }
    if (n.type !== "RECTANGLE" && n.type !== "TEXT" && !generatedLeaves.has(n.type) && !circle && !ellipse && !line && !polygonal) continue;
    if (!world && (line || n.rotation || n.skew || ((circle || ellipse || polygonal || n.type === "TEXT") && (n.flipX || n.flipY)))) {
      // Core has already transformed the raster. Project the same local
      // axes and the enclosing page box for overlays and input.
      Object.assign(row, projectedBox(n, graph, row));
    }
    // Hidden members still contribute their transformed selection bounds.
    if (!n.visible) {
      row.hidden = true;
      continue;
    }
    if (n.type === "TEXT") {
      // Text uses its padded layout box, independent of glyph ink.
      row.textBox = true;
      if (graph.getNode(n.parentId)?.type === "CANVAS" && editableLabel(n, n.parentId) && !n.text.includes("\r")) row.editableText = true;
      continue;
    }
    if (generatedLeaves.has(n.type)) {
      if (n.type === "SPEC") row.spec = true;
      if (n.type === "CONNECTOR") {
        row.connector = { start: n.connectorStart, end: n.connectorEnd };
        const { line, labelBackground } = connectorSublayers(graph, n) ?? {};
        if (labelBackground?.visible) row.connector.label = getAxisAlignedWorldBounds(labelBackground, graph);
        const network = line?.vectorNetwork;
        if (network) {
          const [a, c, tx, b, d, ty] = getWorldMatrix(line, graph);
          const point = (x, y) => `${a * x + c * y + tx} ${b * x + d * y + ty}`;
          row.connector.path = network.segments.map(({ start, end, tangentStart, tangentEnd }) => {
            const from = network.vertices[start], to = network.vertices[end];
            return `M${point(from.x, from.y)}C${point(from.x + tangentStart.x, from.y + tangentStart.y)} ` +
              `${point(to.x + tangentEnd.x, to.y + tangentEnd.y)} ${point(to.x, to.y)}`;
          }).join("");
          row.connector.weight = line.strokes[0]?.weight ?? line.strokeWeight;
        }
        continue;
      }
      row.boxHit = true;
      row.hoverOutline = { ...outlineShape(n), fills: [], strokes: [] };
      continue;
    }
    const visible = { visible: true, opacity: 1 };
    row.outline = {
      ...outlineShape(n),
      independentStrokeWeights: n.independentStrokeWeights, strokeWeight: n.strokeWeight,
      borderTopWeight: n.borderTopWeight, borderRightWeight: n.borderRightWeight,
      borderBottomWeight: n.borderBottomWeight, borderLeftWeight: n.borderLeftWeight,
      fills: n.fills.some(paintShows) ? [visible] : [],
      strokes: n.strokes.filter(paintShows).map(({ weight, align }) => ({ ...visible, weight, align })),
    };
    if (line) row.outline.strokeCap = n.strokeCap;
    if (polygonal) row.outline.pointCount = n.pointCount;
    if (polygonal && n.type === "STAR") row.outline.starInnerRadius = n.starInnerRadius;
    if (world) row.worldOutline = true;
    if (circle || ellipse) {
      row.outline.arcData = n.arcData;
      row.outline.fillGeometry = n.fillGeometry;
      row.outline.strokeGeometry = [];
    }
    if (circle) {
      if (n.fillGeometry.length) row.savedCircle = savedCircle(n);
      else row.circleStart = n.arcData?.startingAngle ?? 0;
    }
    if (!row.outline.fills.length && !row.outline.strokes.length) row.unpainted = true;
  }
}

// The fonts a drawn page lacks, and what draws in their place.
let fontIssues = [], fontFamilies = [], fontsKey;
function missingFonts({ page, revision }) {
  const key = [page, revision, fontManager.generation()].join(" ");
  if (fontsKey !== key) {
    const { issues, faces } = documentFontStatus(graph, page);
    fontIssues = issues;
    // Reuse the page scan without requesting local access or a provider catalog.
    fontFamilies = [...new Set(["Inter", "Noto Naskh Arabic",
      ...faces.filter(face => face.status === "available").map(face => face.family)])];
    fontsKey = key;
  }
  return fontIssues.map(({ family, name, status, substituteFamily, reason, nodeIds }) =>
    ({ family, name, status, substitute: substituteFamily, unsupported: reason === "unsupported-format", layers: nodeIds.length }));
}

function forgetMissingFonts() {
  retryOnlineFonts();
  forgetInstalledFonts?.();
  for (const { family, style } of fontIssues) {
    fontManager.resetWebFontFailures(family, style);
    fontResolver.reset(fontFaceDemand(family, style));
  }
  // Another pane can show a page that lacks the same font.
  rendered.clear();
}

function slideStageRow(node, nested = false) {
  const { id, parentId, name, type, width, height, locked, visible } = node;
  const [a, c, x, b, d, y] = getWorldMatrix(node, graph);
  const contents = graph.getChildren(id).filter(child => !child.internalOnly && !child.isMask)
    .map(child => slideStageRow(child, true));
  return { id, parentId, name, type, x, y, width, height, nested, locked, hidden: !visible,
    bounds: getAxisAlignedWorldBounds(node, graph), axes: [a, b, c, d, 0, 0],
    ...(clipboardPageShape(node) ? { outline: clipboardHitOutline(node), worldOutline: true } : { boxHit: true }),
    ...(!nested && { layoutMode: node.layoutMode }),
    frame: container(node), clip: clipsChildren(node),
    hasPaint: node.fills.some(paintShows) || node.strokes.some(paintShows),
    ...(contents.length && { contents }) };
}

async function projection(index = chapter, prepared) {
  const state = view.snapshot();
  releaseStaleBehaviour(state);
  const pages = graph.getPages();
  const position = pages.findIndex(page => page.id === state.page);
  state.hasPreviousPage = !chapters && position > 0;
  state.hasNextPage = !chapters && position + 1 < pages.length;
  if (tree) {
    const panes = leaves(tree);
    state.layout = layout(tree);
    state.activePane = panes.indexOf(view);
    const snapshots = panes.map(pane => pane === view ? state : pane.snapshot());
    if (snapshots.some(snapshot => snapshot.page !== state.page)) {
      state.panePages = snapshots.map(({ page, rows, guides, statusLabels }) => ({
        page, rows, guides, statusLabels, pageColor: getPageColor(graph.getNode(page)), name: graph.getNode(page).name, framed: framedPage(page),
      }));
    }
    state.paneSelections = snapshots.map(snapshot => snapshot.selection);
    state.paneVisits = snapshots.map(snapshot => snapshot.visit);
    state.paneCameras = panes.map((pane, i) => fixed(pane, snapshots[i].page) ? snapshots[i].camera : null);
  } else if (fixed(view, state.page)) {
    state.paneCameras = [state.camera];
  }
  if (chapters) {
    state.rows = [{ ...chapters[index], frame: true }];
    state.dirty = false;
    state.pageName = chapters[index].name;
  }
  // prepareForExport resolves auto layout. Even the first hit map must
  // reflect the positions used by the raster.
  const { images, clearedImages } = prepared ?? await render(state.rows);
  // History belongs to the document. A redo in one pane can restore
  // a deleted layer on a different page still visible in other panes.
  const visited = new Set([state.page]);
  for (const page of state.panePages ?? []) {
    if (visited.has(page.page)) continue;
    visited.add(page.page);
    const extra = await render(page.rows);
    images.push(...extra.images);
    clearedImages.push(...extra.clearedImages);
  }
  if (!chapters) {
    state.toolProfile = boardProfile(state.documentKind);
    state.motionTarget = motionTarget(state);
    state.behaviourTarget = behaviourTarget(state);
    if (state.access === "edit") {
      const editable = id => getNodeEditCapability(graph, id).editable;
      const emptyDeck = emptyDeckTarget(graph, state.page);
      state.canAddFirstSlide = !!emptyDeck && !emptyDeck.locked && editable(emptyDeck.id);
      state.deckSlideEditorRows = deckSlideEditorRows(graph, state.page, editable).map(slide => ({
        ...slide, stage: slideStageRow(graph.getNode(slide.id)),
      }));
      state.deckRowTargets = deckRowTargets(graph, state.page, editable);
    }
    const presentation = view.presentationSlides();
    if (!presentation.reason) state.presentationSlides = { ...presentation, slides: presentation.slides.map(slide => {
      const node = graph.getNode(slide.id);
      const transition = graph.getNode(node.parentId)?.type === "SLIDE_ROW" && resolvePresentationTransition(graph, node);
      const steps = timedBuild(graph, slide.id);
      const durations = steps.map(({ seconds, layers }) =>
        layers.at(-1)?.seconds === 0 && Number.isFinite(seconds)
          ? Math.max(seconds + Number.EPSILON * seconds, Number.MIN_VALUE) : seconds);
      if (steps[0]?.onClick) durations.unshift(0);
      return { ...slide, duration: animatesUnder(graph, slide.id) ? slide.duration : 0,
        ...(state.access === "edit" && slideNotesTarget(graph, state.page, node.id) &&
          getNodeEditCapability(graph, node.id).editable && { notesEditable: true }),
        ...(transition && { transition: { type: transition.style, duration: transition.seconds, delay: transition.delay } }),
        ...(durations.length && { buildDurations: durations, automaticBuild: !steps[0].onClick }) };
    }) };
    const selected = state.selection.map(id => graph.getNode(id));
    const editable = selected.length && selected.every(node => node?.parentId === state.page &&
      !node.locked && !node.internalOnly && getNodeEditCapability(graph, node.id).editable);
    const single = selected.length === 1 ? selected[0] : undefined;
    if (editable && single?.type === "SPEC") state.specTarget = single.id;
    if (single?.type === "COMPONENT" || single?.type === "COMPONENT_SET" || single?.type === "INSTANCE") {
      Object.assign(state, projectComponentProperties(single), projectNestedInstances(single));
    }
    state.componentPropertyControls = projectPropertyControls(graph, state.page, single, state);
    state.componentCommands = [
      ...(editable && single?.type !== "COMPONENT" ? ["componentCreate"] : []),
      ...(editable && selected.length >= 2 && selected.every(node => node.type === "COMPONENT") ? ["componentSetCreate"] : []),
      ...(single?.type === "COMPONENT" ? ["instanceCreate"] : []),
      ...(editable && single?.type === "INSTANCE" ? ["instanceReset", "instanceDetach"] : []),
    ];
    if (editable && single?.type === "INSTANCE") {
      state.instanceSwapTargets = [...graph.getAllNodes()]
        .filter(node => node.type === "COMPONENT" && !node.internalOnly && node.id !== single.componentId)
        .map(({ id, name }) => ({ id, name }));
    }
    state.libraries = projectLibraries(graph);
    state.variableCollections = graph.getLiveCollections().map(collection => ({
      id: collection.id, name: collection.name, readOnly: isLibraryCollection(collection),
      defaultModeId: collection.defaultModeId, variableIds: [...collection.variableIds],
      modes: collection.modes.map(({ modeId, name }) => ({ id: modeId, name })),
      groupPaths: [...new Set(collection.variableIds.flatMap(id => {
        const variable = graph.variables.get(id);
        const separator = variable?.name.lastIndexOf("/");
        return !variable?.deleted && separator > 0 ? [variable.name.slice(0, separator)] : [];
      }))],
    }));
    let boundCollections;
    state.variableModes = single ? [...graph.variableCollections.values()]
      .filter(({ id, modes, deleted }) => !deleted ? modes.length :
        Object.hasOwn(single.variableModes, id) ||
          (modes.length > 1 && (boundCollections ??= collectionsBoundIn(graph, [single.id])).has(id)))
      .map(({ id, name, modes, deleted }) => ({
        collectionId: id,
        collectionName: name,
        modes: deleted ? [] : modes.map(({ modeId, name }) => ({ id: modeId, name })),
        explicitModeId: single.variableModes[id] ?? null,
        effectiveModeId: graph.getNodeVariableModeId(single.id, id),
      })) : [];
    state.variableBindings = single ? layerVariableBindings(graph, single) : [];
    state.variableValues = single ? layerVariableValues(graph, single, state.variableBindings) : [];
    state.variableCatalog = documentVariableCatalog(graph);
    state.browsedVariable = browsedVariableId === null ? null :
      documentVariableValue(graph, browsedVariableId) ?? null;
    browsedVariableId = state.browsedVariable?.id ?? null;
    state.sharedStyles = single ? layerSharedStyles(graph, single) : [];
    state.drawFrames = drawFrames(state.page);
    if (state.selection.length === 1) {
      const node = graph.getNode(state.selection[0]);
      const index = editableImageFillIndex(graph, node, state.page);
      if (index >= 0) {
        state.imageTarget = node.id;
        state.imageCropWindow = imageCropWindow(graph, node, index);
      }
    }
    const textTarget = selectedTextTarget(graph, state.selection, state.page);
    if (replaceablePath(single, state.page)) state.labelText = single.text;
    if (textTarget) {
      state.textTarget = textTarget;
      const node = graph.getNode(state.textTarget);
      state.labelText = node.text;
      state.textLink = textLinkAt(node, 0);
      Object.assign(state, await caseAt(node, 0));
      // A keyboard commit can beat the draft's first layout reply.
      for (const { start, length, style } of node.styleRuns) {
        if (style.hyperlink?.type === "NODE") (state.layerLinks ??= []).push({ start, end: start + length });
      }
      const paragraphs = node.textParagraphs;
      if (paragraphs.some(style => style.listType !== "NONE")) state.listParagraphs = paragraphs;
    }
    hitRows(state.rows);
    for (const page of state.panePages ?? []) if (page.rows !== state.rows) hitRows(page.rows);
    (state.paneSelections ?? [state.selection]).forEach((ids, i) =>
      pickRows((state.panePages?.[i] ?? state).rows, ids));
  }
  for (const image of images) rememberRaster(image.id);
  // Opacity, fill and stroke changes invalidate these empty entries.
  // A container with no own paint may still gain visible children.
  for (const id of clearedImages) {
    const node = graph.getNode(id);
    if (node.opacity === 0 || (node.type === "RECTANGLE" && !node.fills.length && !node.strokes.length)) rememberRaster(id);
  }
  for (const id of retired) clearedImages.push(id);
  retired.clear();
  if (!chapters) releaseDepartedPages(visited, images, clearedImages);
  const framed = framedPage(state.page);
  chapter = index;
  state.fontIssues = chapters ? [] : missingFonts(state);
  if (!chapters && state.textTarget) state.fontFamilies = fontFamilies;
  return { ...state, tour: !!chapters, framed: !!chapters || framed, images, clearedImages,
    pageColor: getPageColor(graph.getNode(state.page)), colorSpace: graph.documentColorSpace,
    pageName: state.pageName ?? graph.getNode(state.page).name, nodes: graph.nodes.size };
}

const effectShapes = new Set(["RECTANGLE", "ELLIPSE", "POLYGON", "STAR", "VECTOR", "TEXT"]);
const effectGroups = new Set(["FRAME", "GROUP"]);

// A visible paint that cannot be drawn would leave a hole in the new frame.
// Vector regions and text ranges can replace the layer's fill with their own.
function partPaints(node) {
  return [...(node.vectorNetwork?.regions.flatMap(region => region.fills ?? []) ?? []),
    ...node.styleRuns.flatMap(run => run.style.fills ?? [])];
}

function drawablePaints(scene, node) {
  return [...node.fills, ...node.strokes, ...partPaints(node)].every(paint => !paint.visible ||
    paint.type === "SOLID" || paint.type.startsWith("GRADIENT_") ||
    (paint.type === "IMAGE" && scene.images.has(paint.imageHash)));
}

// The effect draws everything inside a frame or group in one picture. Only
// layers on the page can be edited, so that picture stays current.
function drawableContents(scene, node, texts) {
  const queue = [...node.childIds];
  if (node.type === "TEXT") texts.push(node);
  for (let i = 0; i < queue.length; i++) {
    const child = scene.getNode(queue[i]);
    if (i >= 256 || !child) return false;
    if (!child.visible) continue;
    // Core cuts the frame to a group's children drawn in black. A luminance
    // mask in black hides them all.
    if (child.isMask && child.maskType === "LUMINANCE") return false;
    if (!(effectShapes.has(child.type) ? !child.childIds.length : effectGroups.has(child.type)) ||
        child.effects.some(effect => effect.visible && effect.type === "SHADER") || !drawablePaints(scene, child)) return false;
    if (child.type === "TEXT") texts.push(child);
    queue.push(...child.childIds);
  }
  return true;
}

// Attaching a renderer lays out text again. While a fallback font is pending,
// Core records that as an edit. Leave Arabic, Chinese, Japanese and Korean
// alone before looking for fonts, then require every other text to be ready.
// The bundled emoji font only has widths. Core draws emoji from a canvas, or
// leaves them blank in a browser without one.
const emoji = /[\p{Extended_Pictographic}\p{Emoji_Modifier}\p{Regional_Indicator}\u20e3\ufe0f]/u;
async function textsReady(scene, texts, renderer) {
  const loaded = [...scene.getAllNodes()].filter(node => node.type === "TEXT");
  if (loaded.some(({ text }) => textHasFallbackScript(text))) return false;
  await prepareGraphFonts(scene, loaded.map(({ id }) => id));
  // A fixed box or saved outlines can stand in for a face we lack.
  const settled = node => {
    const readiness = renderer.nodeFontReadiness(node);
    return readiness === "ready" ||
      (readiness === "substituted" && (node.textAutoResize === "NONE" || node.derivedTextGlyphs?.length > 0));
  };
  // A saved frame can show a font or character this app does not have.
  return loaded.every(settled) &&
    texts.every(node => (typeof OffscreenCanvas !== "undefined" || !emoji.test(node.text)) && renderer.nodeFontReadiness(node) === "ready") &&
    documentFontStatus(scene, texts.map(({ id }) => id)).faces.every(({ status }) => status === "available");
}

// Core draws effect inputs before calling the rasterizer. Bound that work
// up front. Other pages still get input-free procedural fills.
function canDrawEffects(scene, page, texts) {
  let count = 0;
  for (const node of scene.getAllNodes()) {
    if (!node.effects.some(effect => effect.type === "SHADER") || !scene.isDescendant(node.id, page)) continue;
    const chain = shaderEffectChain(node);
    if (!chain) continue;
    // Effects sharing an image share one set of settings, so the file cannot
    // tell them apart. One without settings would be left out of the picture.
    const shaders = node.effects.filter(effect => effect.type === "SHADER");
    const images = new Set(shaders.map(effect => effect.shader?.image));
    const own = [...node.fills, ...node.strokes], paints = own.filter(paint => paint.visible);
    // A paint with an effect's image can be a photo that shared its bytes. A
    // private alias of that poster must still keep its saved frame.
    const posters = new Set([...images].map(image => scene.images.get(image)).filter(Boolean));
    if ([...own, ...partPaints(node)].some(paint => paint.type === "IMAGE" &&
        (images.has(paint.imageHash) || posters.has(scene.images.get(paint.imageHash))))) return false;
    if (!(effectShapes.has(node.type) ? !node.childIds.length && paints.length : effectGroups.has(node.type)) ||
        ++count > 16 || images.size !== shaders.length || paints.length > 8 ||
        !drawablePaints(scene, node) || !drawableContents(scene, node, texts) ||
        shaders.some(effect => effect.visible && !shaderOfEffect(node, effect)) ||
        !drawableEffects(chain.preset)) return false;
  }
  return count > 0;
}

function moveShaderFrame(node, shader, bytes, poster) {
  const { image } = shader;
  const next = createStillPaint().image;
  const rename = paint => paint.type === "IMAGE" && paint.imageHash === image
    ? { ...paint, imageHash: next } : paint;
  const fills = node.fills.map(rename);
  const strokes = node.strokes.map(rename);
  const effects = node.effects.map(effect => effect.shader?.image === image
    ? { ...effect, shader: { ...effect.shader, image: next } } : effect);
  const pluginData = withShaderPaints(node, [...fills, ...strokes], [{ ...shader, image: next }], effects);
  privateFrames.add(next);
  graph.images.set(next, bytes);
  if (poster) {
    restoredPosters.add(image);
    graph.images.set(image, poster);
  }
  if (effects.some((effect, index) => effect !== node.effects[index]))
    session.noteShaderFrameAlias(node.id, image, next);
  graph.updateNode(node.id, { fills, strokes, effects, pluginData });
}

function storeTextFallback(node, shader, bytes) {
  const { image } = shader;
  const fallback = { ...shader, frame: undefined };
  if (!privateFrames.has(image) ||
      [...graph.getAllNodes()].some(other =>
        layerImageHashes(other).filter(hash => hash === image).length > (other.id === node.id ? 1 : 0))) {
    moveShaderFrame(node, fallback, bytes);
    return;
  }
  graph.images.set(image, bytes);
  const pluginData = withShaderPaints(node, [...node.fills, ...node.strokes], [fallback], node.effects);
  graph.updateNode(node.id, { pluginData });
}

// Core identifies shader fills and strokes by image key. Give a shared
// poster's effect its own key so a normal paint is never drawn as a shader.
function separateEffectPosters(page) {
  for (const node of graph.getAllNodes()) {
    const images = new Set(shaderEffectImages(node.effects));
    if (!images.size || !graph.isDescendant(node.id, page)) continue;
    const shared = new Set([...node.fills, ...node.strokes]
      .filter(paint => paint.type === "IMAGE" && images.has(paint.imageHash))
      .map(paint => paint.imageHash));
    if (!shared.size) continue;
    const aliases = new Map();
    const shaders = readShaderPaints(node).map(shader => {
      const bytes = shared.has(shader.image) && graph.images.get(shader.image);
      if (!bytes) return shader;
      if (!aliases.has(shader.image)) {
        const image = createStillPaint().image;
        aliases.set(shader.image, image);
        graph.images.set(image, bytes);
      }
      return { ...shader, image: aliases.get(shader.image) };
    });
    if (!aliases.size) continue;
    const effects = node.effects.map(effect => {
      const image = effect.type === "SHADER" && aliases.get(effect.shader?.image);
      return image ? { ...effect, shader: { ...effect.shader, image } } : effect;
    });
    const pluginData = withAllPluginData(node.pluginData, OPEN_PENCIL_PLUGIN_DATA.shader, shaders);
    graph.updateNode(node.id, { effects, pluginData });
  }
}

// FIG deduplicates equal poster bytes. Core sees shaders on loaded nodes
// but not pending pages or ordinary image fills.
function protectPosters(page) {
  // Core remembers drawn fills by key, preset and size across page visits.
  // A later fill under a restored key must start from its saved metadata.
  if (restoredPosters.size) {
    for (const node of graph.getAllNodes()) {
      for (const shader of readShaderPaints(node)) {
        if (!restoredPosters.has(shader.image) || !graph.isDescendant(node.id, page)) continue;
        if (![...node.fills, ...node.strokes].some(p => p.type === "IMAGE" && p.imageHash === shader.image)) continue;
        const bytes = graph.images.get(shader.image);
        if (bytes) moveShaderFrame(node, shader, bytes);
      }
    }
  }
  // Restore each overwritten poster while Core stores the frame, before
  // another input can sample it. The nested update sees the restored bytes.
  const originals = new Map(graph.images);
  return graph.emitter.on("node:updated", (id, changes) => {
    if (!("pluginData" in changes)) return;
    const node = graph.getNode(id);
    if (!node) return;
    for (const shader of readShaderPaints(node)) {
      const { image } = shader;
      const before = originals.get(image);
      const bytes = graph.images.get(image);
      if (before && bytes && before !== bytes && !privateFrames.has(image))
        moveShaderFrame(node, shader, bytes, before);
    }
  });
}

// The same picture with its own bytes. Shader frames are PNG or JPEG, and
// readers skip the added text.
function distinctImage(bytes, copy) {
  const label = new TextEncoder().encode("Frame\0" + copy);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const insert = (at, size, write) => {
    const next = new Uint8Array(bytes.length + size);
    next.set(bytes.subarray(0, at));
    next.set(bytes.subarray(at), at + size);
    write(next, new DataView(next.buffer));
    return next;
  };
  // A JPEG comment follows the start marker.
  if (bytes.length > 4 && view.getUint16(0) === 0xffd8) return insert(2, label.length + 4, (next, target) => {
    target.setUint16(2, 0xfffe);
    target.setUint16(4, label.length + 2);
    next.set(label, 6);
  });
  const end = bytes.length - 12;
  if (end < 8 || view.getUint32(0) !== 0x89504e47 || view.getUint32(end + 4) !== 0x49454e44) return null;
  return insert(end, label.length + 12, (next, target) => {
    target.setUint32(end, label.length);
    next.set(new TextEncoder().encode("tEXt"), end + 4);
    next.set(label, end + 8);
    let crc = -1;
    for (const byte of next.subarray(end + 4, end + 8 + label.length)) {
      crc ^= byte;
      for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
    target.setUint32(end + 8 + label.length, ~crc);
  });
}

// Copies differ only near one end, so compare from both.
function sameImage(a, b) {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0, j = a.length - 1; i <= j; i++, j--) if (a[i] !== b[i] || a[j] !== b[j]) return false;
  return true;
}

// FIG writes a stand-in layer for each effect frame. Its reader matches them
// by picture within a page. A repeated picture would leave a stand-in behind
// and mix up the layers' opacity, so give the repeats their own bytes.
function separateEffectFrames(restore) {
  for (const page of graph.getPages(true)) {
    const seen = [], shared = new Set(), layers = [], unshown = [], copies = new Map();
    const match = bytes => seen.find(other => sameImage(other, bytes));
    const inherited = [];
    for (const { node } of graph.flattenTree(page.id)) {
      if (["COMPONENT", "COMPONENT_SET", "INSTANCE"].includes(node.type) || shared.has(node.parentId)) shared.add(node.id);
      // Instance roots inherit effects but not the component's plugin data.
      // Fig hides them behind a frame even without an entry to restore them.
      if (node.type === "INSTANCE" && node.componentId) {
        const component = graph.getNode(node.componentId);
        for (const effect of node.effects) {
          if (!component || !effect.shader || shaderOfEffect(node, effect)) continue;
          const shader = shaderOfEffect(component, effect);
          if (shader) inherited.push({ node, shader, bytes: graph.images.get(shader.image) });
        }
      }
      const frame = shaderEffectChain(node)?.shader.image;
      for (const image of new Set(node.effects.map(effect => effect.shader?.image))) {
        const bytes = graph.images.get(image);
        const shader = bytes && readShaderPaints(node).find(item => item.image === image);
        if (!shader) continue;
        // An update to a component reaches its instances. Leave both as they are.
        if (shared.has(node.id)) seen.push(bytes);
        else (image === frame ? layers : unshown).push({ node, shader, bytes });
      }
      // Stand-ins left by an earlier save are ordinary layers now, but the
      // reader would still match them.
      if (readPluginData(node.pluginData, OPEN_PENCIL_PLUGIN_DATA.shaderFrame) !== undefined)
        seen.push(...node.fills.map(fill => graph.images.get(fill.imageHash)).filter(Boolean));
    }
    // The reader looks for all of a layer's effects among the stand-ins, so a
    // picture that isn't the layer's frame must not match one either.
    function uniqueFrame(bytes) {
      const first = match(bytes);
      let next = bytes;
      // Count up so redrawing the same frames yields the same files.
      for (let copy = (copies.get(first) ?? 0) + 1; next && match(next); copy++) {
        next = distinctImage(bytes, copy);
        copies.set(first, copy);
      }
      if (next) seen.push(next);
      return next;
    }
    for (const { node, shader, bytes } of [...unshown, ...layers]) {
      const next = uniqueFrame(bytes);
      if (next && next !== bytes) moveShaderFrame(graph.getNode(node.id), shader, next);
    }
    for (const { node, shader, bytes } of inherited) {
      // Only the serialized instance needs a private entry. Updating the
      // graph would record an override and resync nested instances.
      const { effects, pluginData } = node;
      const image = createStillPaint().image;
      restore.push(() => {
        Object.assign(node, { effects, pluginData });
        graph.images.delete(image);
      });
      node.effects = effects.map(effect => effect.shader?.image === shader.image
        ? { ...effect, shader: { ...effect.shader, image } } : effect);
      node.pluginData = withShaderPaints(node, [...node.fills, ...node.strokes], [{ ...shader, image }], node.effects);
      if (bytes) graph.images.set(image, uniqueFrame(bytes) ?? bytes);
    }
  }
}

async function drawPageFrames(page, rasterizer, { changedTextIds = [], onProgress } = {}) {
  if (!rasterizer) return;
  separateEffectPosters(page);
  const release = protectPosters(page);
  try {
    // Fills need no layer pixels. Draw them first, since an effect over a fill
    // that could not be drawn would replace its saved frame with a blank one.
    await session.drawPageFrames(page, rasterizer, { onProgress });
    await drawEffectFrames(graph, session, page, rasterizer, { changedTextIds, onProgress });
  } finally {
    release();
  }
}

async function drawEffectFrames(scene, owner, page, rasterizer, { changedTextIds = [], onProgress } = {}) {
  const texts = [];
  if (!rasterizer?.effectInput || !canDrawEffects(scene, page, texts)) return;
  await withHeadlessExport(async (renderer, ck) => {
    for (const image of dirtyFrames) renderer.forgetImage(image);
    dirtyFrames.clear();
    if (!await textsReady(scene, texts, renderer)) return;
    await renderer.prepareForExport(scene, page, scene.getNode(page).childIds);
    const previous = new Map(changedTextIds.flatMap(id => {
      const node = scene.getNode(id);
      const image = node && shaderEffectChain(node)?.shader.image;
      return image ? [[id, scene.images.get(image)]] : [];
    }));
    // Keep substituted text out of Core's retry queue when attaching the renderer.
    const measure = (node, width) => renderer.nodeFontReadiness(node) === "substituted"
      ? { width: node.width, height: node.height }
      : renderer.measureTextNode(node, width);
    await owner.drawPageFrames(page, rasterizer, { renderer, ck, measure, onProgress });
    for (const [id, before] of previous) {
      const node = scene.getNode(id);
      const chain = node && shaderEffectChain(node);
      if (!chain || scene.images.get(chain.shader.image) !== before) continue;
      // Core kept the old frame. Store the current input under a private
      // key without marking it drawn, so the next attempt can run the shader.
      const bytes = renderShaderEffectInput(renderer, scene, id, stillFramePixels(node));
      if (bytes) storeTextFallback(node, chain.shader, bytes);
    }
  });
}

// Fixed boxes can still overflow. Measure the proposed text in an isolated
// selection before the session changes history or the original archive.
async function prepareReplacement(renderer, intent, insertionStyle, decoration) {
  const { id, start, end, text, kind, changes } = intent;
  const page = graph.pageOf(id);
  const owner = graph.closest(id, node => node.parentId === page);
  const { graph: preview } = extractExportGraph(graph, { scope: "selection", nodeIds: [owner.id] });
  const original = preview.getNode(id);
  const ordered = kind === "editText";
  if (ordered && changedText(original.text, changes) !== text) throw Error("Invalid text draft");
  const changed = kind === "formatText" ? formattedContent(original, intent, graph)
    : editedContent(original, ordered ? changes : [{ start, end, text }], insertionStyle);
  if (changed && original.textPathData) {
    const reflow = pathTextEditChanges(original, changed);
    if (!reflow.derivedTextGlyphs?.length) throw Error("Path lettering unavailable");
    reflow.derivedTextGlyphs = indexedPathGlyphs(original, changed.text, reflow.derivedTextGlyphs);
    preview.updateNode(id, { ...changed, ...reflow });
  } else if (changed) preview.updateNode(id, changed);
  let patch;
  if (decoration) {
    patch = formattedContent(preview.getNode(id), decoration, graph);
    if (patch) preview.updateNode(id, patch);
  }
  const label = preview.getNode(id);
  await prepareGraphFonts(preview, [id], { treatUnknownCoverageAsMissing: true });
  await renderer.prepareForExport(preview, label.parentId, [id]);
  // Compute the box after loading fonts, before measuring ink and carets.
  const resize = () => {
    if (label.textAutoResize === "NONE" || !(changed || patch)) return true;
    const size = withTextMeasurer((node, width) => renderer.measureTextNode(node, width),
      () => textAutoResizeChanges(preview, label, { ...changed, ...patch }));
    preview.updateNode(id, size);
    return supportedBox(label);
  };
  if (!resize()) return null;
  // The first measurement can demand a fallback. A missing measurement
  // would make exportBounds silently use the fixed box instead of the ink.
  if (measureInk(renderer, label) === undefined) {
    await renderer.prepareForExport(preview, label.parentId, [id]);
    if (!resize()) return null;
    if (measureInk(renderer, label) === undefined) throw Error("Text ink unavailable");
  }
  // The editor measures overflowing lines even on fixed boxes. Core uses
  // this height for the offscreen surfaces that draw shadows.
  if (label.textAutoResize === "NONE" && (changed || decoration)) preview.updateNode(id, { derivedTextHeight: renderer.measureTextNode(label, label.width)?.height || null });
  const bounds = withTextInkMeasurer(node => measureInk(renderer, node), () => alignedInk(exportBounds(preview, [owner.id])));
  if (bounds && !fitsRaster(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY)) return null;
  return { preview, bounds, label, owner };
}

function prepareDraft(renderer, node, { text, changes, textSession, lengthPreview, colorPreview, start, end }) {
  let decoration;
  if (colorPreview !== undefined) {
    const { input, layer } = colorPreview ?? {};
    if (lengthPreview || typeof layer !== "boolean" || !input || input === "TEXT" || !validDecorationColor(input) ||
        !textRange(text, start, end) || (layer && (start !== 0 || end !== 0)))
      throw Error("Invalid decoration color preview");
    decoration = { toggle: "decorationColor", input, start, end, layer };
  }
  if (lengthPreview) {
    const { toggle, input, layer } = lengthPreview;
    if (isParagraphLength(toggle)) {
      if (!validParagraphLength(input) || typeof layer !== "boolean" || !Number.isInteger(start) ||
          !Number.isInteger(end) || (layer && (start !== 0 || end !== 0))) throw Error("Invalid paragraph preview");
    } else if (isTextLength(toggle)) {
      if (!validTextLength(toggle, input) || typeof layer !== "boolean" || !textRange(text, start, end) ||
          (layer && (start !== 0 || end !== 0))) throw Error("Invalid text length preview");
    } else if (toggle === "fontAxis") {
      if (!validAxisInput(input) || typeof layer !== "boolean" || !textRange(text, start, end) ||
          (layer && (start !== 0 || end !== 0))) throw Error("Invalid font axis preview");
    } else if (toggle === "fontSize") {
      if (!validFontSize(input) || typeof layer !== "boolean" || !textRange(text, start, end) ||
          (layer && (start !== 0 || end !== 0))) throw Error("Invalid font size preview");
    } else if (toggle === "maxLines") {
      if (!validMaxLines(input) || typeof layer !== "boolean" || !textRange(text, start, end) ||
          (layer && (start !== 0 || end !== 0))) throw Error("Invalid line limit preview");
    } else if (!validUnderlineLength(toggle, input) || (layer && (start !== 0 || end !== 0)))
      throw Error("Invalid underline preview");
    decoration = { toggle, input, start, end, layer };
  }
  return prepareReplacement(renderer, { id: node.id, start: 0, end: node.text.length, text, changes,
    kind: changes === undefined ? "replaceText" : "editText" }, view.previewStyle(node.id, textSession), decoration);
}

// The panel follows the first selected character. A collapsed range
// shows the first character of the layer, as in selection-style.ts.
async function caseAt(node, offset, start = 0, end) {
  const [shown] = characterStyles(node, offset, offset + 1);
  // The first displayed style menu should already reflect the provider's
  // weights. Core caches negative lookups too, until its sources change.
  if (onlineFontsAllowed() && fontManager.loadedFamilyFaces(shown.fontFamily) === undefined &&
      !fontManager.familyFacesSync(shown.fontFamily)) {
    await fontManager.familyFaces(shown.fontFamily);
  }
  const available = fontFeaturesSync(shown.fontFamily, faceStyleKey(shown));
  const tags = available?.map(feature => feature.tag.toUpperCase());
  const smallCaps = !!tags?.includes("SMCP");
  return { textAlignHorizontal: node.textAlignHorizontal, textAlignVertical: node.textAlignVertical,
    ...paragraphProperties(node, start, end ?? node.text.length), hangingList: node.hangingList,
    leadingTrim: node.leadingTrim, textDirection: node.textDirection,
    textAutoResize: canResizeLabel(node) ? node.textAutoResize : null,
    textTruncation: node.textTruncation, maxLines: node.maxLines,
    commonFeatures: featureStates(shown), ...figureProperties(shown.fontFeatures, available),
    ...lengthProperties(graph, node, start, end ?? start, shown),
    fontFamily: shown.fontFamily, ...faceProperties(shown), fontAxes: fontAxes(shown), opticalSizeAuto: shown.opticalSizeFromFontSize,
    fontSize: shown.fontSize, ...sizeBinding(graph, node, start, end ?? start),
    bold: shown.fontWeight >= 700, italic: shown.italic,
    textCase: shown.textCase, textDecoration: shown.textDecoration,
    textDecorationThickness: shown.textDecorationThickness, textUnderlineOffset: shown.textUnderlineOffset,
    automaticUnderline: automaticUnderline(shown),
    decorationColor: decorationColor(shown.textDecorationFills),
    textDecorationStyle: shown.textDecorationStyle, textDecorationSkipInk: shown.textDecorationSkipInk,
    smallCaps, forcedSmallCaps: smallCaps && tags.includes("C2SC") };
}

function textLinkAt(node, offset) {
  const link = getStyleAt(node.styleRuns, offset).hyperlink;
  return link?.type === "NODE"
    ? { type: link.type, value: graph.getNode(link.value)?.name ?? link.value } : link;
}

// The draft and the committed label must use the same Core movement
// rules. Both endpoints are UTF-16 offsets, including backward ranges.
function moveText(editor, text, position, allowRange = false) {
  if (!position) throw Error("Invalid text motion");
  const { motion, offset, anchor, extend } = position;
  const valid = i => Number.isInteger(i) && i >= 0 && i <= text.length;
  if (!valid(offset) || !valid(anchor) || typeof extend !== "boolean") throw Error("Invalid text motion");
  editor.state.cursor = offset;
  editor.state.selectionAnchor = anchor;
  if (allowRange && motion === "retain") return;
  if (allowRange && (motion === "backward" || motion === "forward")) {
    // Deletion follows logical order even in right-to-left paragraphs.
    if (offset === anchor) {
      if ((motion === "forward") === (editor.state.textDirection === "RTL")) editor.moveLeft(true);
      else editor.moveRight(true);
    }
    // Word boundaries can lie inside a keycap. Deletion must cover the
    // complete grapheme at either edge, including backward selections.
    const a = editor.state.selectionAnchor, b = editor.caretIndex;
    if (a !== b) {
      const segments = new Intl.Segmenter("und", { granularity: "grapheme" }).segment(text);
      const first = segments.containing(Math.min(a, b));
      const last = segments.containing(Math.max(a, b) - 1);
      const end = last.index + last.segment.length;
      editor.state.selectionAnchor = a < b ? first.index : end;
      editor.state.cursor = a < b ? end : first.index;
    }
    return;
  }
  switch (motion) {
    case "left": editor.moveLeft(extend); break;
    case "right": editor.moveRight(extend); break;
    case "up": editor.moveUp(extend); break;
    case "down": editor.moveDown(extend); break;
    case "start": editor.moveToLineStart(extend); break;
    case "end": editor.moveToLineEnd(extend); break;
    case "wordLeft": editor.moveWordLeft(extend); break;
    case "wordRight": editor.moveWordRight(extend); break;
    default: throw Error("Invalid text motion");
  }
}

function selectionInk(editor, label, pointCaret, missingMetrics = "Invalid text selection") {
  const range = editor.hasSelection();
  if (!label.textPathData) return { caret: range ? null : editor.getCaretRect(), rects: editor.getSelectionRects() };
  // Path quads and caret endpoints are local to the same label as the raster.
  // A selection beyond the last visible glyph has no quads. Only a
  // missing caret means Core could not resolve the underlying metrics.
  const reordered = range || !pointCaret ? reorderedPathInk(editor, label) : null;
  const pathCaret = pointCaret ?? reordered?.caret ?? editor.getPathCaret();
  if (!pathCaret) throw Error(missingMetrics);
  return { caret: null, rects: [], pathCaret: range ? null : pathCaret,
    pathQuads: range ? reordered?.quads ?? editor.getPathSelectionQuads() : [] };
}

// A draft owns no revision, undo entry,
// saved glyph cache or page bitmap. The host discards it on cancellation.
async function draftLabel(node, request) {
  const { text, start = text?.length, end = start } = request;
  if (!validTextInput(text) || !Number.isInteger(start) || !Number.isInteger(end) ||
      start < 0 || end < start || end > text.length) throw Error("Invalid text draft");
  return withHeadlessExport(async (renderer, kit) => {
    const prepared = await prepareDraft(renderer, node, request);
    if (!prepared) throw Error("text-too-large");
    const { preview, bounds, label, owner } = prepared;
    const editor = new TextEditor(kit);
    editor.setRenderer(renderer);
    try {
      editor.start(pathEditorLabel(label));
      if (request.op === "draftMove") {
        moveText(editor, text, request);
        return { offset: editor.caretIndex, anchor: editor.state.selectionAnchor };
      }
      editor.state.selectionAnchor = start;
      editor.state.cursor = end;
      // A bidi boundary can have two visible edges for the same offset.
      // Revalidate the local click against this draft before using its edge.
      const point = request.pathHit;
      const hit = label.textPathData && start === end && Number.isFinite(point?.x) && Number.isFinite(point?.y)
        ? sharedPathHit(label, point) : null;
      const ink = selectionInk(editor, label, hit?.offset === start ? hit.caret : undefined);
      const offset = start === end ? 0 : start;
      const textLink = textLinkAt(label, offset);
      const caseStyle = await caseAt(label, offset, start, end);
      const box = { width: label.width, height: label.height };
      if (label.id === owner.id && isTransformed(label)) Object.assign(box, projectedBox(label, preview, label));
      if (!bounds) return { box, ...ink, textLink, caseStyle, rasterId: owner.id, images: [] };
      const data = withTextInkMeasurer(text => measureInk(renderer, text),
        () => renderLabel(kit, renderer, [owner.id], bounds, preview));
      if (!data) throw Error("Cannot render text draft");
      return { box, ...ink, textLink, caseStyle, rasterId: owner.id,
        images: [{ id: owner.id, data, dx: bounds.minX - owner.x, dy: bounds.minY - owner.y }] };
    } finally {
      editor.stop();
    }
  });
}

// Use Core's isolated selection and transparent surface, with the crop
// aligned to page pixels after applying rotation, skew and effects.
function renderLabel(ck, renderer, ids, bounds, source = graph) {
  const { graph: isolated, pageId } = extractExportGraph(source, { scope: "selection", nodeIds: ids }, { shareNodes: true });
  prepareSelectionRenderGraph(source, isolated, pageId, ids);
  return renderer.withoutTextEdit(() => renderToBytes(ck, renderer, {
    graph: isolated, pageId, width: bounds.maxX - bounds.minX, height: bounds.maxY - bounds.minY,
    setup(canvas) {
      canvas.clear(ck.TRANSPARENT);
      canvas.translate(-bounds.minX, -bounds.minY);
    },
  }, { format: "PNG", quality: 100, trimTransparent: false }));
}

// Send the pointer targets with the raster that owns them. Reuse the
// live layout markers, including nested lists and right-to-left lines.
function checklistTargets(renderer, node) {
  if (node.type !== "TEXT" || !node.textParagraphs.some(p => p.listType === "CHECKLIST") ||
      graph.getNode(node.parentId)?.type !== "CANVAS" || !editableLabel(node, node.parentId)) return;
  const layout = renderer.buildParagraph(node);
  try {
    const [a, c, tx, b, d, ty] = getNodeLocalMatrix(node, { x: 0, y: 0 });
    const lines = layout.getLineMetrics();
    const offset = textVerticalOffset(node, layout.getHeight());
    const boxes = [];
    for (const marker of layout.getMarkers()) {
      if (marker.kind !== "checkbox") continue;
      const start = lines.at(marker.lineNumber)?.startIndex;
      if (start === undefined) continue;
      const size = CHECKBOX_SIZE * marker.em;
      boxes.push({ start, x: marker.x, y: marker.y + offset - size, size, pad: size * CHECKBOX_HIT_ROOM });
    }
    // Vue restricts hanging hits to a strip 1.5 em left of the label.
    const hanging = node.hangingList ? 1.5 * node.styleRuns.reduce((em, run) =>
      Math.max(em, run.style.fontSize ?? 0), node.fontSize) : 0;
    return { axes: [a, b, c, d, tx, ty], boxes, hanging };
  } finally {
    layout.delete();
  }
}

async function render(rows, scene = graph) {
  const images = [], clearedImages = [];
  const cached = id => scene === graph && rendered.has(id);
  // Look fonts up for the whole page. Online ones come in many small files that
  // Core would ask for again with each layer.
  let fontsReady = !installedFonts && !keptFonts && !onlineFontsAllowed();
  for (const row of rows) {
    if (cached(row.id) || !scene.getNode(row.id).visible) continue;
    // Bounds, budget and raster must see the same glyph ink. A fixed text
    // box can extend well beyond its centered glyphs (or vice versa).
    const node = scene.getNode(row.id);
    const ids = [row.id];
    await withHeadlessExport(async (renderer, ck) => {
      for (const image of dirtyFrames) renderer.forgetImage(image);
      dirtyFrames.clear();
      if (!fontsReady) {
        fontsReady = true;
        const drawn = rows.filter(row => !cached(row.id) && scene.getNode(row.id).visible);
        await prepareGraphFonts(scene, drawn.map(row => row.id), { treatUnknownCoverageAsMissing: true });
      }
      await renderer.prepareForExport(scene, node.parentId, ids);
      withTextInkMeasurer(text => measureInk(renderer, text), () => {
        const bounds = rasterBounds(scene, node);
        // Keep unpainted layers selectable without an empty PNG.
        // The deck can still present individual slides when its combined grid cannot fit.
        if (node.type === "SLIDE_GRID" && (!bounds || !fitsRaster(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY))) {
          clearedImages.push(row.id);
          return;
        }
        if (!bounds && (pageLeaf(node) || clipboardFrameChild(node) || container(node) || (node.type === "GROUP" && vectorArtworkChildren(scene, node)))) {
          // The host may still hold the layer's previous painted image.
          clearedImages.push(row.id);
          return;
        }
        if (!bounds) throw Error("Layer has no render bounds");
        if (!chapters) checkRasterBounds(bounds);
        const data = node.type === "TEXT" ? renderLabel(ck, renderer, ids, bounds, scene) : renderNodesToImage(ck, renderer, scene, node.parentId, ids, {
          scale: 1, format: "PNG", trimTransparent: false,
        });
        if (!data) throw Error("Cannot render layer");
        const checks = checklistTargets(renderer, node);
        images.push({ id: row.id, data, dx: bounds.minX - row.x, dy: bounds.minY - row.y, ...(checks && { checks }) });
      });
    });
  }
  return { images, clearedImages };
}

async function withEditTrial(root, page, intent, inspect, selection = []) {
  const { graph: preview } = extractExportGraph(graph, { scope: "selection", nodeIds: [root.id] });
  const trial = bindDocument(crypto.randomUUID(), preview);
  try {
    const draft = trial.attach("canvas");
    visit(draft, page);
    if (selection.length) {
      const selected = draft.apply(draft.request({ kind: "select", ids: selection }));
      if (selected.reason) throw Error(selected.reason);
    }
    const result = draft.apply(draft.request(intent));
    if (result.reason) throw Error(result.reason);
    return await inspect(preview, preview.getNode(root.id), trial);
  } finally {
    trial.close();
  }
}

function draftNestedMove(current, intent) {
  if (chapters || !["move", "translateSelection"].includes(intent?.kind) ||
      Object.hasOwn(intent, "gesture")) throw Error("Invalid nested move draft");
  const move = intent.kind === "translateSelection"
    ? selectionTranslation(graph, current, intent, canNudge, movableLayer)
    : intent;
  const items = move.kind === "batch" ? move.items : [move];
  const nodes = items.map(({ id }) => graph.getNode(id));
  if (!nodes.every(node => current.selection.includes(node?.id) &&
      (movableNestedFrame(graph, node, current.page) || movableNestedRectangle(graph, node, current.page))))
    throw Error("Invalid nested move draft");
  const root = graph.closest(nodes[0].id, node => node.parentId === current.page);
  if (nodes.some(node => !graph.closest(node.id, ancestor => ancestor.id === root.id)))
    throw Error("Invalid nested move draft");
  return withEditTrial(root, current.page, move, (preview, frame) => render([frame], preview), current.selection);
}

const previewSizeLimits = new Set(["minWidth", "maxWidth", "minHeight", "maxHeight"]);

function draftSizeLimit(current, { id, field, value }, rasterizer) {
  const node = graph.getNode(id);
  if (chapters || current.selection.length !== 1 || current.selection[0] !== id ||
      !previewSizeLimits.has(field) || node?.parentId !== current.page ||
      node[field] == null || !Number.isFinite(value) ||
      !getNodeEditCapability(graph, id).editable) throw Error("Invalid size limit draft");
  return renderLayoutDraft(current, node, { kind: "layout", id, field, value }, rasterizer);
}

function draftCanvasPadding(current, { id, field, value }, rasterizer) {
  if (!Number.isFinite(value)) throw Error("Invalid canvas padding draft");
  return draftCanvasSpacing(current, { id, field, index: 0, value: Math.max(0, value) }, rasterizer, true);
}

function draftCanvasSpacing(current, { id, field, index, value }, rasterizer, padding = false) {
  const node = graph.getNode(id);
  if (chapters || current.selection.length !== 1 || current.selection[0] !== id ||
      !canvasSpacingFrame(node, current.page) || !getNodeEditCapability(graph, id).editable ||
      !(padding ? canvasPaddingMarks(node) : canvasGapMarks(node, graph))
        .some(mark => mark.field === field && mark.index === index) ||
      !Number.isFinite(Math.fround(value)) ||
      !Number.isFinite(value) || value < 0) throw Error(padding ? "Invalid canvas padding draft" : "Invalid canvas gap draft");
  return renderLayoutDraft(current, node, { kind: "layout", id, field, value }, rasterizer, index);
}

function renderLayoutDraft(current, node, intent, rasterizer, index) {
  const { id, field } = intent;
  return withEditTrial(node, current.page, intent, async (preview, frame, trial) => {
    const posters = new Map(preview.images);
    try {
      await drawEffectFrames(preview, trial, current.page, rasterizer);
      const { images } = await render([{ id, x: frame.x, y: frame.y }], preview);
      const { width, height } = frame;
      const result = { images, box: { width, height } };
      const sizeLimit = previewSizeLimits.has(field);
      if (sizeLimit || field.startsWith("padding")) {
        result.previewBoxes = [
          { id, x: frame.x, y: frame.y, width, height },
          ...preview.getChildren(id).map(child => {
            const box = { id: child.id, x: frame.x + child.x, y: frame.y + child.y, width: child.width, height: child.height };
            if (sizeLimit && isTransformed(child)) Object.assign(box, projectedBox(child, preview, box));
            return box;
          }),
        ];
      }
      if (sizeLimit) return result;
      const marks = [...canvasGapMarks(frame, preview), ...canvasPaddingMarks(frame)];
      const tick = marks.find(mark => mark.field === field && mark.index === index)?.tick ??
        (field === "paddingTop" ? { x: width / 2, y: 0 }
          : field === "paddingBottom" ? { x: width / 2, y: height }
          : field === "paddingLeft" ? { x: 0, y: height / 2 }
          : field === "paddingRight" ? { x: width, y: height / 2 }
          : field === "itemSpacing" ? gapTick(frame, preview, index) ?? { x: width / 2, y: height / 2 }
          : counterGapMarks(frame, preview).find(gap => gap.index === index)?.tick);
      return { ...result, marks, tick };
    } finally {
      // The headless renderer is shared with the live graph, but the trial's posters are not.
      const changed = [...preview.images].filter(([key, bytes]) => posters.get(key) !== bytes);
      if (changed.length) await withHeadlessExport(async renderer => {
        for (const [key] of changed) renderer.forgetImage(key);
      });
    }
  });
}

function rasterBounds(scene, node) {
  const ink = exportBounds(scene, [node.id]);
  return node.type === "TEXT" ? alignedInk(ink) : ink;
}

function checkRasterBounds(bounds) {
  if (bounds && !fitsRaster(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY))
    throw new UnsupportedPage();
}

async function checkNestedPlacement(current, intent) {
  const ids = intent.kind === "positionSelection" ? current.selection
    : intent.kind === "batch" ? intent.items.map(item => item.id)
    : intent.kind === "move" ? [intent.id] : [];
  const nested = ids.map(id => graph.getNode(id)).filter(node => movableNestedRectangle(graph, node, current.page));
  if (!nested.length) return;
  const roots = new Set(nested.map(node => graph.closest(node.id, ancestor => ancestor.parentId === current.page).id));
  const { graph: preview } = extractExportGraph(graph, { scope: "selection", nodeIds: [...roots,
    ...current.selection.map(id => graph.closest(id, node => node.parentId === current.page)?.id).filter(Boolean)] });
  const trial = bindDocument(crypto.randomUUID(), preview, undefined, false, undefined,
    (node, page) => positionableLayer(node, page, preview));
  try {
    const draft = trial.attach("canvas");
    visit(draft, current.page);
    const select = draft.apply(draft.request({ kind: "select", ids: current.selection }));
    if (select.reason) throw Error(select.reason);
    const result = draft.apply(draft.request(intent));
    if (result.reason) throw Error(result.reason);
    if (!result.revision) return;
    const leading = graph.getNode(current.rows[0]?.id);
    // Section hit testing does not need a frame to contain its layers.
    if (leading && leading.type !== "SECTION" && roots.has(leading.id)) {
      const next = preview.getNode(leading.id);
      for (const child of graph.getChildren(leading.id)) {
        if (!child.clipsContent && containedFrame(graph, child, 2, leading, child.x, child.y) &&
            !containedFrame(preview, preview.getNode(child.id), 2, next, child.x, child.y))
          throw new UnsupportedPage();
      }
    }
    await withHeadlessExport(async renderer => {
      await prepareGraphFonts(preview, [...roots], { treatUnknownCoverageAsMissing: true });
      for (const id of roots) {
        const node = preview.getNode(id);
        await renderer.prepareForExport(preview, node.parentId, [id]);
        withTextInkMeasurer(text => measureInk(renderer, text), () => checkRasterBounds(rasterBounds(preview, node)));
      }
    });
  } finally {
    trial.close();
  }
}

// Frame navigation and the font notice can select layers inside closed
// containers. Expose their outlines without changing the pointer hit tree.
function pickRows(rows, ids) {
  // Only single selections need the curve. Send local coordinates so a
  // live drag or zoom can reuse the same samples as Core's canvas.
  if (ids.length === 1) {
    const row = rows.find(item => item.id === ids[0]);
    const node = row?.textBox && graph.getNode(row.id);
    const path = node?.textPathData && selectionPath(node);
    if (path) {
      const { data, box, sampled } = path;
      const steps = Math.max(64, Math.min(1024, Math.ceil(sampled.length)));
      const at = distance => {
        const { x, y } = pointAtArc(sampled, distance);
        return { x, y };
      };
      const points = Array.from({ length: steps + 1 }, (_, i) => at(sampled.length * i / steps));
      if (replaceablePath(node, node.parentId) && graph.getNode(node.parentId)?.type === "CANVAS") row.pathInput = true;
      row.letterPath = { box, points, closed: !!sampled.closed, start: at(textPathStartArc(data, sampled)) };
    }
  }
  const known = new Set();
  const walk = row => {
    known.add(row.id);
    [...(row.parts ?? row.contents ?? []), ...(row.picked ?? [])].forEach(walk);
  };
  rows.forEach(walk);
  for (const id of ids) {
    if (known.has(id)) continue;
    const n = graph.getNode(id);
    const owner = rows.find(row => graph.isDescendant(id, row.id));
    if (!n || !owner) continue;
    const [a, c, x, b, d, y] = getWorldMatrix(n, graph);
    const row = { id, parentId: n.parentId, name: n.name, nested: true, locked: n.locked,
      x, y, width: n.width, height: n.height };
    projectSizing(row, n);
    if (n.parentId !== owner.id && graph.getNode(n.parentId)?.type === "FRAME")
      row.selectionParent = n.parentId;
    if (n.type === "TEXT") {
      row.textBox = true;
      row.hidden = !n.visible;
    } else if (n.type !== "RECTANGLE") row.frame = true;
    const parent = graph.getNode(n.parentId);
    if (parent?.type === "SECTION" && frameTypes.has(n.type)) {
      const siblings = graph.getChildren(parent.id).filter(node => !node.internalOnly && frameTypes.has(node.type));
      const i = siblings.findIndex(node => node.id === id);
      if (i >= 0 && siblings.length > 1) {
        row.tabSiblings = {
          next: siblings[(i + siblings.length - 1) % siblings.length].id,
          previous: siblings[(i + 1) % siblings.length].id,
        };
      }
    }
    const at = panelPosition(n, graph);
    row.panel = { x: panelNumber(at.x), y: panelNumber(at.y), dx: n.x - at.x, dy: n.y - at.y };
    if (a !== 1 || b !== 0 || c !== 0 || d !== 1) {
      row.axes = [a, b, c, d, 0, 0];
      row.bounds = getAxisAlignedWorldBounds(n, graph);
      const label = frameLabelPlacement(n, graph, undefined, { x: 0.5, y: 1 });
      row.sizeAnchor = [label.x - x, label.y - y, label.rotation];
    }
    (owner.picked ??= []).push(row);
  }
}

function visit(pane, id) {
  const reply = pane.apply(pane.request({ kind: "page", id }));
  if (reply.reason) throw Error(reply.reason);
}

function topLevelFrames(parent) {
  return graph.getChildren(parent).flatMap(node => {
    if (!node.visible) return [];
    if (node.type === "SECTION") return topLevelFrames(node.id);
    return frameTypes.has(node.type) ? [node] : [];
  });
}

// As in bridges/frames.ts, frames go left to right, then top to bottom, and
// wrap. A layer inside a frame counts as that frame.
function selectAdjacentFrame(page, selection, step) {
  const frames = topLevelFrames(page)
    .map(node => ({ id: node.id, at: graph.getAbsolutePosition(node.id) }))
    .sort((a, b) => a.at.x - b.at.x || a.at.y - b.at.y);
  const ids = frames.map(frame => frame.id);
  const current = selection.length ? graph.closest(selection[0], node => ids.includes(node.id)) : undefined;
  let index = current ? ids.indexOf(current.id) : step > 0 ? -1 : ids.length;
  for (let tries = ids.length; tries--;) {
    index = (index + step + ids.length) % ids.length;
    if (!view.apply(view.request({ kind: "select", ids: [ids[index]] })).reason) return true;
  }
  return false;
}

const pathGraphemes = new Intl.Segmenter("und", { granularity: "grapheme" });

// Core ends each hit box at the next glyph's character offset. Give
// the advancing glyphs of a shared grapheme distinct interior offsets
// for hit testing only. Keep the original glyphs for drawing and saving.
function pathEditorLabel(label) {
  const glyphs = label.derivedTextGlyphs;
  if (!label.textPathData || !glyphs?.length ||
      !glyphs.some((g, i) => i && g.firstCharacter != null && g.firstCharacter === glyphs[i - 1].firstCharacter)) return label;
  const parts = pathGraphemes.segment(label.text);
  let storedIndices;
  const boxes = [];
  for (let i = 0; i < glyphs.length;) {
    const start = glyphs[i].firstCharacter;
    if (!Number.isInteger(start) || start < 0 || start >= label.text.length) return label;
    let j = i + 1;
    while (j < glyphs.length && glyphs[j].firstCharacter === start) j++;
    if (j === i + 1) boxes.push(glyphs[i]);
    else {
      const part = parts.containing(start);
      const boundary = part.index + part.segment.length;
      const next = j < glyphs.length ? glyphs[j].firstCharacter : boundary;
      // The logical successor can lie on either side in visual order.
      // If clipped, a change from LTR to a strong RTL run still proves
      // a shaping boundary. A missing index alone may be a ligature.
      if (next > boundary) storedIndices ??= new Set(glyphs.map(g => g.firstCharacter));
      const skipped = next > boundary && (storedIndices.has(boundary) ||
        (Number.isInteger(next) && next < label.text.length &&
          detectTextDirection(part.segment) === "LTR" &&
          detectTextDirection(parts.containing(boundary).segment) === "RTL"));
      const end = skipped ? boundary : next;
      const moving = glyphs.slice(i, j).filter(g => g.advance > 0);
      if (!Number.isInteger(end) || end <= start || end > label.text.length || !moving.length) {
        for (let k = i; k < j; k++) boxes.push(glyphs[k]);
      } else {
        // A shaper can expand one character into several glyphs. Subdivide
        // its unit in the editor so each retains its own path tangent.
        const units = end - start;
        moving.forEach((g, k) => {
          const position = k * units / moving.length;
          boxes.push({ ...g, firstCharacter: start + (units < moving.length ? position : Math.floor(position)) });
        });
        // Give Core an explicit end when the next visual index skips
        // it or the path clips the remaining text.
        const clipped = j === glyphs.length && end < label.text.length && boxes.at(-1).firstCharacter + 1 !== end;
        if (skipped || clipped) {
          const last = boxes.at(-1), angle = last.rotation ?? 0;
          boxes.push({ ...last, firstCharacter: end, advance: 0,
            x: last.x + last.advance * Math.cos(angle), y: last.y - last.advance * Math.sin(angle) });
        }
      }
    }
    i = j;
  }
  return { ...label, derivedTextGlyphs: boxes };
}

// Core divides each path advance into UTF-16 units. A click between
// units of one grapheme must land on an editable boundary, even when
// the following glyph turns a corner.
function placeTextCursor(editor, label, local, word = false) {
  if (word && !label.textPathData) return editor.selectWordAt(local.x, local.y);
  editor.setCursorAt(local.x, local.y);
  // Core's word scanner indexes the string directly. Never pass it
  // an interior box coordinate.
  if (word) return editor.selectWord(Math.floor(editor.caretIndex));
  if (!label.textPathData) return;
  const shared = sharedPathHit(label, local);
  if (shared) {
    editor.state.cursor = shared.offset;
    return shared.caret;
  }
  if (editor.caretIndex === label.text.length) return;
  const offset = editor.caretIndex;
  const parts = pathGraphemes.segment(label.text);
  const part = parts.containing(offset);
  if (!part) return;
  if (part.index !== offset) {
    editor.state.cursor = pathClusterHit(editor, part, local).offset;
    return;
  }

  // With less than one unit per box, Core can round a click past
  // the midpoint back to the start of a wide first glyph.
  const glyphs = label.derivedTextGlyphs;
  if (!glyphs?.some((g, i) => i && g.firstCharacter === offset && glyphs[i - 1].firstCharacter === offset)) return;
  const hit = pathClusterHit(editor, part, local);
  if (hit.count < 2 || hit.offset === offset) return;
  // At a shared edge Core may have hit the preceding letter instead.
  if (offset && pathClusterHit(editor, parts.containing(offset - 1), local).gap <= hit.gap) return;
  editor.state.cursor = hit.offset;
}

function pathClusterHit(editor, part, local) {
  const start = part.index, end = start + part.segment.length;
  const cursor = editor.state.cursor;
  editor.state.selectionAnchor = start;
  editor.state.cursor = end;
  const quads = editor.getPathSelectionQuads();
  editor.state.selectionAnchor = null;
  editor.state.cursor = cursor;
  const { trailing, gap } = measurePathHit(quads, local);
  return { offset: trailing ? end : start, count: quads.length, gap };
}

// Only use whole visual boxes when every grapheme has a stored start.
// Missing starts may denote ligatures or text clipped by the path.
function reorderedPathInk(editor, label) {
  const glyphs = label.derivedTextGlyphs;
  if (!glyphs?.some((g, i) => i && g.firstCharacter < glyphs[i - 1].firstCharacter)) return;
  const visual = sharedPathGeometry(label);
  if (!visual) return;
  const { moving, quads } = visual;
  const parts = pathGraphemes.segment(label.text);
  const range = editor.getSelectionRange();
  if (range) {
    const [start, end] = range;
    const indices = new Set(moving.map(g => g.firstCharacter));
    if (parts.containing(start)?.index !== start ||
        (end !== label.text.length && parts.containing(end)?.index !== end)) return;
    for (const { index } of parts) if (!indices.delete(index)) return;
    if (indices.size) return;
    return { quads: quads.filter((_, i) => {
      const offset = moving[i].firstCharacter;
      return offset >= start && offset < end;
    }) };
  }
  // At an internal RTL boundary the later logical character ends
  // visually where the earlier one starts. A click keeps its own edge.
  const offset = editor.caretIndex;
  const i = moving.findLastIndex(g => g.firstCharacter === offset);
  if (i < 0 || !offset || i + 1 === moving.length) return;
  const before = parts.containing(offset - 1), after = parts.containing(offset);
  if (after?.index !== offset || before.index !== moving[i + 1].firstCharacter ||
      detectTextDirection(before.segment) !== "RTL" || detectTextDirection(after.segment) !== "RTL") return;
  return { caret: { from: quads[i][1], to: quads[i][2] } };
}

// Core ends a box at its visual neighbour's index. In a descending
// run that can leave a box empty or make it cover unrelated text.
// Measure in visual order, then map the selected edge back to UTF-16.
function sharedPathGeometry(label) {
  const glyphs = label.derivedTextGlyphs;
  if (!glyphs?.some((g, i) => i && g.firstCharacter != null && g.firstCharacter === glyphs[i - 1].firstCharacter)) return;
  const metrics = fontVerticalMetricsSync(label.fontFamily, faceStyleKey(label));
  if (!metrics || glyphs.some(g => !Number.isInteger(g.firstCharacter) || !Number.isFinite(g.advance))) return;
  const moving = glyphs.filter(g => g.advance > 0);
  const visual = moving.map((g, firstCharacter) => ({ ...g, firstCharacter }));
  const quads = pathTextSelectionQuads(visual, visual.length, 0, visual.length, metrics);
  return { moving, quads };
}

// HarfBuzz shapes a whole string as the script of its first letter.
// Pass only the letters around the hit that share its script, with
// the spaces, digits and marks between them.
const rtlScripts = ["Arab", "Hebr", "Syrc", "Thaa", "Nkoo", "Adlm"].map(script => ({
  letter: new RegExp(`^\\p{sc=${script}}`, "u"),
  run: new RegExp(`[\\p{scx=${script}}\\p{scx=Zyyy}\\p{scx=Zinh}]+`, "gu"),
}));

function rtlScriptRun(text, offset) {
  const script = rtlScripts.find(s => s.letter.test(text.slice(offset)));
  for (const { index, 0: run } of script ? text.matchAll(script.run) : [])
    if (index <= offset && offset < index + run.length) return { index, text: run };
  return { index: 0, text };
}

function sharedPathHit(label, local) {
  const visual = sharedPathGeometry(label);
  if (!visual) return;
  const { moving, quads } = visual;
  const glyphs = label.derivedTextGlyphs;
  const { index } = measurePathHit(quads, local);
  if (index < 0) return;
  const start = moving[index].firstCharacter;
  let i = index, j = index + 1;
  while (i && moving[i - 1].firstCharacter === start) i--;
  while (j < moving.length && moving[j].firstCharacter === start) j++;
  // A combining mark may share the index without adding any width.
  const sharedMark = j === i + 1 && glyphs.some(g => g.firstCharacter === start && g.advance === 0);
  if (j === i + 1 && !sharedMark) return;
  const part = pathGraphemes.segment(label.text).containing(start);
  if (part?.index !== start) return;
  const end = start + part.segment.length;
  if (glyphs.some(g => g.firstCharacter > start && g.firstCharacter < end)) return;
  // A one-grapheme RTL run has no descending pair of its own.
  // Keep ordinary LTR clusters on Core's existing selection path.
  const rtl = detectTextDirection(part.segment) === "RTL";
  const descending = moving[i - 1]?.firstCharacter > start || moving[j]?.firstCharacter < start;
  if (!rtl && (!descending || sharedMark)) return;
  // Visual neighbours can precede the ligature in logical order.
  // A saved start inside the shaped cluster takes priority over the
  // local font. A clipped letter can still have its own shaped start.
  let clusterEnd = end;
  if (rtl && sharedMark && end < label.text.length) {
    const savedEnd = glyphs.reduce((min, g) =>
      g.firstCharacter > start ? Math.min(min, g.firstCharacter) : min, label.text.length);
    if (savedEnd > end) {
      const { index: base, text } = rtlScriptRun(label.text, start);
      const run = shapedAdvancesSync(label.fontFamily, faceStyleKey(label), text, label.fontSize)
        ?.map(g => ({ ...g, cluster: g.cluster + base }));
      const group = run?.filter(g => g.cluster === start);
      if (group?.length === glyphs.filter(g => g.firstCharacter === start).length &&
          group.filter(g => g.advance > 0).length === 1) {
        const limit = run.reduce((min, g) => g.cluster > start ? Math.min(min, g.cluster) : min, base + text.length);
        if (limit > end && limit <= savedEnd) clusterEnd = limit;
      }
    }
  }
  // A skipped index alone cannot distinguish a ligature from a clipped letter.
  if (!descending && moving[j] && moving[j].firstCharacter !== end && clusterEnd === end) return;
  const { trailing } = measurePathHit(quads.slice(i, j), local);
  const [from, to] = trailing ? [quads[j - 1][1], quads[j - 1][2]] : [quads[i][0], quads[i][3]];
  return { offset: trailing === rtl ? start : clusterEnd, caret: { from, to } };
}

function measurePathHit(quads, local) {
  // Measure along the path, not across the chord joining its ends.
  let length = 0, hit = 0, nearest = Infinity;
  let index = -1;
  for (const [i, [a, b, , d]] of quads.entries()) {
    const width = Math.hypot(b.x - a.x, b.y - a.y);
    const height = Math.hypot(d.x - a.x, d.y - a.y);
    if (!width || !height) continue;
    const x = local.x - a.x, y = local.y - a.y;
    const along = (x * (b.x - a.x) + y * (b.y - a.y)) / width;
    const up = (x * (d.x - a.x) + y * (d.y - a.y)) / height;
    const gap = Math.hypot(Math.max(0, -along, along - width), Math.max(0, -up, up - height));
    if (gap < nearest) {
      nearest = gap;
      index = i;
      hit = length + Math.max(0, Math.min(width, along));
    }
    length += width;
  }
  return { trailing: hit >= length / 2, gap: nearest, index };
}

// Measure against the live paragraph used during editing. Saved glyphs can
// have different metrics when their original font is unavailable.
async function textPoint({ id, x, y, op, text, changes, word, check }, page) {
  const node = graph.getNode(id);
  const topLevelText = node?.type === "TEXT" && node.parentId === page && pageLeaf(node) && node.visible && !node.locked;
  if ((!topLevelText && !editableLabel(node, page, graph)) ||
      !Number.isFinite(x) || !Number.isFinite(y)) throw Error("Invalid text point");
  return withHeadlessExport(async (renderer, kit) => {
    let label = node, source = graph;
    if (op === "draftPoint") {
      if (!validTextInput(text)) throw Error("Invalid text draft");
      const prepared = await prepareDraft(renderer, node, { text, changes });
      if (!prepared) throw Error("text-too-large");
      label = prepared.label;
      source = prepared.preview;
    }
    const geometry = createSceneGeometry(source);
    const local = geometry.toLocal(label, { x, y });
    if (!local || !Number.isFinite(local.x) || !Number.isFinite(local.y)) throw Error("Invalid text transform");
    const editor = new TextEditor(kit);
    editor.setRenderer(renderer);
    try {
      editor.start(pathEditorLabel(label));
      if (op === "draftPoint" && check === true) {
        const box = editor.checklistBoxAt(local.x, local.y);
        if (box !== null) return { id, checkAt: textParagraphRanges(label.text)[box].start };
      }
      if (op === "draftPoint" && word === true) {
        placeTextCursor(editor, label, local, true);
        return { id, offset: editor.caretIndex, anchor: editor.state.selectionAnchor };
      }
      const pointCaret = placeTextCursor(editor, label, local);
      if (label.textPathData) {
        // Resolve the same local edge as the overlay before mapping to world coordinates.
        const { pathCaret: path } = selectionInk(editor, label, pointCaret, "Invalid text point");
        return { id, offset: editor.caretIndex,
          ...(pointCaret && op === "draftPoint" ? { pathHit: { x: local.x, y: local.y } } : {}),
          top: geometry.toWorld(label, path.to), bottom: geometry.toWorld(label, path.from) };
      }
      const caret = editor.getCaretRect();
      // Core can resolve an ellipsis to a valid offset beyond the visible line.
      if (!caret) return { id, offset: editor.caretIndex, top: null, bottom: null };
      return {
        id, offset: editor.caretIndex,
        top: geometry.toWorld(label, { x: caret.x, y: caret.y0 }),
        bottom: geometry.toWorld(label, { x: caret.x, y: caret.y1 }),
      };
    } finally {
      editor.stop();
    }
  });
}

async function serialize() {
  const write = archive?.save ?? (async () => saveFigGrids(graph, await figFormat.writeDocument(graph)));
  const restore = [];
  try {
    separateEffectFrames(restore);
    return (await writeExportSettingsFig(graph, write)).data;
  } finally {
    for (const undo of restore.reverse()) undo();
  }
}

async function publishLocalLibrary() {
  // A publication is a download, not an overwrite or a save acknowledgement.
  const file = await openArchive(await serialize());
  try {
    populateAllFigPages(file.graph);
    const previous = lastPublication ?? readSourceLibraryPublication(file.graph);
    if (lastPublication) writeSourceLibraryPublication(file.graph, lastPublication);
    const revision = await publishLibraryInDocument(file.graph, {
      libraryId: previous?.libraryId ?? crypto.randomUUID(),
      name: previous?.name ?? (documentName.trim() || "Untitled"),
    });
    const { manifest } = revision;
    if (!manifest.assets.length) throw Error("empty-library");
    await validateLibraryRevision(revision);
    const { data } = await writeExportSettingsFig(file.graph, file.save);
    const { libraryId, revisionId, name } = manifest;
    lastPublication = { libraryId, revisionId, name };
    return { data, manifest };
  } finally {
    file.close();
  }
}

export function nativeDocumentStorage() {
  if (!session || chapters) return null;
  return { session, snapshot: serialize, projection, state: () => view.snapshot() };
}

async function transfer(message, state, native, rasterizer) {
  const panes = tree ? leaves(tree) : [view];
  if ((message.pane ?? 0) !== panes.indexOf(view)) throw Error("Pane changed");
  const { action, input, point, transferPort } = message;
  const { provider: transferProvider, files: transferFiles, signal: transferSignal } = native ?? {};
  let target = view;
  if (native && action === "drop" && message.dropPane !== undefined) {
    target = Number.isInteger(message.dropPane) && panes[message.dropPane];
    if (!target) throw Error("Unknown pane");
    state = target.snapshot();
    if (state.page !== message.dropPage) throw Error("Page changed");
  }
  const data = input && restoreWebTransfer(input);
  const provider = transferProvider ?? new BrowserTransferProvider({ clipboardData: data });
  if (transferPort) provider.writeTransfer = representations => new Promise((resolve, reject) => {
    transferPort.onmessage = ({ data: written }) => {
      if (written === true) resolve();
      else reject(Error("Clipboard write was denied"));
    };
    transferPort.postMessage(representations);
  });
  const controller = new WorkspaceTransferController({ provider });
  const doc = figTransferDocument({
    graph, view: target, state, signal: transferSignal, handleStore: controller.getHandleStore(state.doc),
    pasteViewport: action === "paste" ? message.viewport : undefined,
    isWholeLayer: node => wholePageFrame(node),
    validatePage() {
      if (!supported(graph.getNode(state.page))) throw new UnsupportedPage();
    },
    async validateRaster(created, images, resources, frame) {
      // A frame and its overflowing children share one raster. Check that
      // composite before recording the edit, including the original artwork.
      const scene = frame
        ? extractExportGraph(graph, { scope: "node", nodeId: frame }).graph
        : createDocumentGraph("design", "light");
      scene.documentColorSpace = graph.documentColorSpace;
      const target = frame ?? scene.getPages()[0].id;
      for (const [hash, { bytes }] of images) scene.images.set(hash, bytes);
      for (const [id, { type, parent, props }] of created)
        scene.createNode(type, parent === state.page ? target : parent === graph.rootId ? scene.rootId : parent, props, id);
      if (resources) {
        scene.variables = new Map(graph.variables);
        scene.variableCollections = new Map(graph.variableCollections);
        for (const collection of resources.collections) scene.addCollection(structuredClone(collection));
        for (const variable of resources.variables) {
          const collection = scene.variableCollections.get(variable.collectionId);
          if (collection === graph.variableCollections.get(variable.collectionId))
            scene.addCollection(structuredClone(collection));
          scene.addVariable(structuredClone(variable));
        }
      }
      await render(frame ? [scene.getNode(frame)] : scene.getChildren(target), scene);
    },
    async decodeImage(bytes, type) {
      const bitmap = await createImageBitmap(new Blob([bytes], { type }));
      bitmap.close();
    },
  });
  const options = { doc, pageId: state.page, selectionIds: state.selection, signal: transferSignal };
  try {
    if (action === "copy" || action === "cut") {
      if ((!transferPort && !transferProvider) || !state.selection.length) throw Error("No clipboard target");
      await controller[action](options);
      if (action === "copy") return {};
    } else if (action === "paste") {
      await controller.paste({ ...options, pasteInPlace: native ? native.pasteInPlace : message.pasteInPlace === true });
    } else if (action === "cropImage" || action === "replaceImage") {
      const { nodeId, crop, bytes, mimeType, resetCrop } = message;
      const undoGroupId = action === "cropImage"
        ? await controller.applyImageCrop({ ...options, nodeId, crop })
        : (await controller.replaceImageAsset({ ...options, nodeId, bytes, mimeType, resetCrop: resetCrop === true })).undoGroupId;
      if (undoGroupId && rasterizer?.effectInput && graph.closest(nodeId, layer => !!shaderEffectChain(layer)))
        await refreshShaders(state.page, rasterizer);
    } else if (action === "insertIcon") {
      await doc.insertIcon({ name: message.name, point, signal: transferSignal });
    } else if (action === "insertPhoto") {
      await doc.insertPhoto({ bytes: message.bytes, mimeType: message.mimeType, name: message.name, point });
    } else if (action === "drop") {
      const { deferredDocuments, inserted } = await controller.drop({
        ...options, dataTransfer: data, files: transferFiles, point,
      });
      if (inserted.length) view = target;
      return { deferredDocuments, ...(inserted.length && { state: await projection() }) };
    } else throw Error("Unsupported transfer action");
    return { state: await projection() };
  } finally {
    controller.dispose();
    transferPort?.close();
  }
}

async function applyVariableOrStyleEdit(request) {
  return withHeadlessExport(async renderer => {
    const textIds = [...graph.getAllNodes()].filter(node => node.type === "TEXT").map(node => node.id);
    const options = { treatUnknownCoverageAsMissing: true };
    await prepareGraphFonts(graph, textIds, options);
    renderer.syncFontGeneration();
    const pending = new Set();
    const measure = (node, width) => {
      const size = renderer.measureTextNode(node, width);
      if (!size && node.type === "TEXT" && node.text) pending.add(node.id);
      return size;
    };
    const result = withTextMeasurer(measure, () => view.apply(request));
    if (!result.reason && pending.size) {
      // Edits can introduce faces or scripts or load unopened pages. Retry only
      // the text measured before its fonts were ready.
      await prepareGraphFonts(graph, [...pending], options);
      renderer.syncFontGeneration();
      withTextMeasurer((node, width) => renderer.measureTextNode(node, width), () =>
        graph.applyDerivedLayoutDuring(() => layOutPreparedText(graph, pending)));
    }
    return result;
  });
}

// A binding or default can extend the ink of an instance inside a much wider frame,
// even on another page. Include the complete rasters in the same trial.
function componentInstanceRoots(id, { includeHidden = false } = {}) {
  const owner = graph.getNode(id);
  const components = owner.type === "COMPONENT_SET" ? graph.getChildren(id) : [owner];
  const roots = new Set();
  for (const component of components) {
    for (const instance of graph.getInstances(component.id)) {
      const page = graph.getNode(graph.pageOf(instance.id));
      if (!page || page.internalOnly) continue;
      const root = graph.closest(instance.id, node => node.parentId === page.id);
      if (root && (root.visible || includeHidden) && root.type !== "SLIDE_GRID") roots.add(root.id);
    }
  }
  return roots;
}

async function componentInk(renderer, scene, root) {
  await renderer.prepareForExport(scene, root.parentId, [root.id]);
  return withTextInkMeasurer(text => measureInk(renderer, text), () => rasterBounds(scene, root));
}

// A swap assignment preserves the component but can inherit a new size.
// Compare oversized remote frames against their original ink before refusing.
async function checkComponentRaster(renderer, preview, id, page) {
  const root = preview.getNode(id);
  if (![root.x, root.y, root.width, root.height].every(Number.isFinite)) throw new UnsupportedPage();
  const original = graph.getNode(id);
  const remote = original && original.parentId !== page;
  if (!supportedBox(root) && !(remote && root.width === original.width && root.height === original.height))
    throw new UnsupportedPage();
  // Navigation validates hidden boxes too, but they need no raster.
  if (!root.visible) return;
  const ink = await componentInk(renderer, preview, root);
  if (!ink || fitsRaster(ink.maxX - ink.minX, ink.maxY - ink.minY)) return;
  if (remote) {
    renderer.nodePaths.clear();
    await prepareGraphFonts(graph, [id], { treatUnknownCoverageAsMissing: true });
    const before = await componentInk(renderer, graph, original);
    renderer.nodePaths.clear();
    if (before && ink.maxX - ink.minX <= before.maxX - before.minX &&
        ink.maxY - ink.minY <= before.maxY - before.minY) return;
  }
  throw new UnsupportedPage();
}

async function applyComponent(request, current, intent) {
  const { page, selection } = current;
  const inserting = intent.kind === "libraryInsert";
  const updating = intent.kind === "libraryUpdate";
  let definition;
  let library;
  if (inserting || updating) {
    library = planLibraryEdit(graph, intent, id => archive.load(id));
    if (library.reason) return { reason: library.reason };
    if (inserting)
      definition = findLibraryDefinition(graph, intent.libraryId, intent.assetKey, library.source.manifest.revisionId);
  } else if (componentError(graph, page, intent, selection) || unchangedComponent(graph, intent, selection)) {
    return view.apply(request);
  }
  // Wrapping distant layers or swapping to a larger definition must not
  // commit a document that the workspace cannot render or reopen.
  const targets = updating ? [] : intent.ids ?? (intent.id ? [intent.id] : selection);
  // A property can change one nested instance, but its raster contains the whole page child.
  const owner = intent.kind === "instancePropertySet" && graph.closest(intent.id, node => node.parentId === page);
  // Variant switches and values validate against the whole set.
  const variant = inserting ? undefined : switchedVariant(graph, intent);
  const set = intent.kind === "variantValueSet" ? graph.getNode(intent.id).parentId : variant?.parentId;
  // The chosen component can live on a different page with no instance here yet.
  const swap = propertySwapId(graph, intent);
  const componentId = definition?.id ?? set ?? swap ?? intent.componentId;
  // Instance overrides can reveal layers or produce wider text on another page.
  const checkInstances = intent.kind === "componentTextBind" || intent.kind === "componentTextUnbind" ||
    intent.kind === "componentVisibilityBind" || intent.kind === "componentVisibilityUnbind" ||
    intent.kind === "componentSwapUnbind" || (swap && intent.kind !== "instancePropertySet");
  if (checkInstances) populateAllFigPages(graph);
  const roots = checkInstances ? componentInstanceRoots(intent.id) : new Set();
  // Selective updates reuse held definitions. Check the complete page-child
  // rasters that contain instances of the updated assets, including remote ones.
  if (updating) {
    for (const asset of library.selected) {
      for (const root of componentInstanceRoots(asset.id, { includeHidden: true })) roots.add(root);
    }
  }
  const ids = [page, ...targets, ...(owner ? [owner.id] : []), ...(componentId ? [componentId] : []), ...roots];
  if (updating) for (const asset of library.definitions) ids.push(asset.id);
  const { graph: preview } = extractExportGraph(graph, { scope: "selection", nodeIds: ids });
  if (updating) preview.enabledLibraries = new Map(graph.enabledLibraries);
  const trial = bindDocument(crypto.randomUUID(), preview);
  try {
    const draft = trial.attach("canvas");
    visit(draft, page);
    if (selection.length) draft.apply(draft.request({ kind: "select", ids: selection }));
    const result = draft.apply(draft.request(intent));
    if (result.reason) return result;
    if (!supported(preview.getNode(page), preview)) throw new UnsupportedPage();
    const node = preview.closest(result.created ?? intent.id ?? targets[0],
      layer => layer.parentId === page);
    if (node) roots.add(node.id);
    if (roots.size) await withHeadlessExport(async renderer => {
      try {
        await prepareGraphFonts(preview, [...roots], { treatUnknownCoverageAsMissing: true });
        for (const id of roots) await checkComponentRaster(renderer, preview, id, page);
      } finally {
        renderer.nodePaths.clear();
      }
    });
  } finally {
    trial.close();
  }
  return view.apply(request);
}

async function inspectLocalLibrary(data) {
  const file = await openArchive(data);
  let revision;
  try {
    revision = await readPublishedLibraryRevision(file.graph);
  } finally {
    file.close();
  }
  if (!revision) throw Error("not-a-library");
  const summary = inspectLibraryRevision(graph, revision);
  const cacheKey = `${summary.libraryId}\0${summary.revisionId}`;
  if (discoveredLibraries.size >= 16 && !discoveredLibraries.has(cacheKey))
    discoveredLibraries.delete(discoveredLibraries.keys().next().value);
  discoveredLibraries.set(cacheKey, serializeLibraryRevision(revision));
  if (summary.bound && summary.enabled && !summary.stale) {
    for (const change of summary.changes) {
      if (!change.updatable || change.kind === "unchanged" || !change.previewInstanceId) continue;
      try {
        const preview = createLibraryUpdatePreview(graph, change.previewInstanceId, revision);
        const updatedInstance = preview.graph.getNode(preview.updatedNodeId);
        if (updatedInstance?.componentId) preview.graph.syncInstances(updatedInstance.componentId);
        const [previewPage] = preview.graph.getPages();
        const renderedPreview = await withHeadlessExport(async (renderer, ck) => {
          const ids = [preview.currentNodeId, preview.updatedNodeId];
          await prepareGraphFonts(preview.graph, ids, { treatUnknownCoverageAsMissing: true });
          await renderer.prepareForExport(preview.graph, previewPage.id, ids);
          return {
            currentPng: renderNodesToImage(ck, renderer, preview.graph, previewPage.id, [preview.currentNodeId], {
              scale: 2, format: "PNG", trimTransparent: false,
            }),
            updatedPng: renderNodesToImage(ck, renderer, preview.graph, previewPage.id, [preview.updatedNodeId], {
              scale: 2, format: "PNG", trimTransparent: false,
            }),
          };
        });
        if (renderedPreview.currentPng && renderedPreview.updatedPng) {
          change.currentPng = renderedPreview.currentPng;
          change.updatedPng = renderedPreview.updatedPng;
          change.fallback = preview.fallback;
        }
      } catch {
        // Keep metadata diff even when a preview cannot be rasterized.
      }
    }
  }
  return { library: summary };
}

export const automationSession = () => chapters ? null : session;

export function editRoomComment(room, { op, pageId, visit, x, y, text, threadId, replyId, replyToResolved,
                                       pane, revision, activatePane }) {
  if (ticket) throw Error("Save in progress");
  // The pressed pane can be inactive. Hit testing a drop requires the same
  // page visit and graph the user saw when they grabbed the pin.
  if (op === "roomMoveComment") {
    const current = (tree ? leaves(tree) : [view])[pane]?.snapshot();
    if (!current || current.page !== pageId || current.visit !== visit) throw Error("Page changed");
    if (current.revision !== revision) throw Error("Revision changed");
    if (!room.getComments({ pageId, includeResolved: true }).some(thread => thread.id === threadId))
      throw Error("Thread changed");
    return room.moveComment(threadId, { x, y });
  }
  // Concurrent edits can advance the revision without changing the page.
  const deletion = op === "roomDeleteComment" || op === "roomDeleteReply";
  const pinAction = op === "roomResolveComment" || op === "roomReopenComment" || deletion;
  let target = view;
  if (pinAction && (pane !== undefined || op === "roomDeleteReply"))
    target = Number.isInteger(pane) ? (tree ? leaves(tree) : [view])[pane] : null;
  const current = target?.snapshot();
  if (!current || current.page !== pageId || current.visit !== visit) throw Error("Page changed");
  if (deletion) {
    if (!room.getComments({ pageId, includeResolved: true }).some(thread => thread.id === threadId))
      throw Error("Thread changed");
    if (op === "roomDeleteReply") return room.deleteReply(threadId, replyId);
    return room.deleteComment(threadId);
  }
  if (op === "roomAddComment" && threadId === undefined) return room.addComment({ pageId, x, y, text });
  // Only a reply composed against a visibly resolved thread may reopen it.
  const resolved = op === "roomReopenComment" || (op === "roomAddComment" && replyToResolved === true);
  const threads = room.getComments({ pageId, includeResolved: resolved });
  if (!threads.some(thread => thread.id === threadId && thread.resolved === resolved)) throw Error("Thread changed");
  if (op === "roomResolveComment") room.resolveComment(threadId);
  else if (op === "roomReopenComment") room.reopenComment(threadId);
  else room.replyToComment(threadId, text);
  // Native panes share one canvas responder. Switch with the validated edit
  // so a peer revision cannot race a separate focusPane request.
  if (activatePane) view = target;
}
export const canRunAutomation = () => !ticket;
export function agentViews() {
  if (chapters) return null;
  const agent = agentView ??= session.attach("agent", "geometry");
  function checkResize(intent) {
    return withEditTrial(graph.getNode(intent.id), agent.sync(-1).page, intent, checkTrialRaster);
  }
  function checkMove(intent) {
    const { page } = agent.sync(-1);
    if (!movableNestedFrame(graph, graph.getNode(intent.id), page)) return;
    const root = graph.closest(intent.id, node => node.parentId === page);
    return withEditTrial(root, page, intent, checkTrialRaster);
  }
  // A movable nested frame may be absent from the canvas hit-test rows.
  // Its plain ancestors only translate the parent-local move.
  function nestedMoveBounds(intent) {
    const node = graph.getNode(intent.id);
    if (!movableNestedFrame(graph, node, agent.sync(-1).page)) return;
    const parent = graph.getAbsolutePosition(node.parentId);
    return { x: parent.x + intent.x, y: parent.y + intent.y, width: node.width, height: node.height };
  }
  return { view: { ...agent, checkMove, checkResize, nestedMoveBounds }, visible: () => view };
}

function checkTrialRaster(preview, node) {
  return withHeadlessExport(async renderer => {
    await prepareGraphFonts(preview, [node.id], { treatUnknownCoverageAsMissing: true });
    await renderer.prepareForExport(preview, node.parentId, [node.id]);
    withTextInkMeasurer(text => measureInk(renderer, text), () => checkRasterBounds(rasterBounds(preview, node)));
  });
}

function motionViewport(viewport = {}) {
  const { x, y, width, height, scale } = viewport;
  if (![x, y, scale].every(Number.isFinite) || scale <= 0 ||
      !Number.isInteger(width) || !Number.isInteger(height) || !fitsRaster(width, height))
    throw Error("Invalid motion viewport");
  return viewport;
}

function paintPreviewPage(canvas, ck, scene, page, { x, y, scale }) {
  const { r, g, b } = toExtendedSRGB(getPageColor(scene.getNode(page)), scene.documentColorSpace);
  canvas.clear(ck.Color4f(r, g, b, 1));
  canvas.scale(scale, scale);
  canvas.translate(-x, -y);
}

function isolatedDeckSlides(pageId, ids) {
  const { graph: scene } = extractExportGraph(graph, { scope: "selection", nodeIds: ids });
  // Slides retain their inherited modes, but not their row's layout and clipping.
  scene.getNode(pageId).childIds = ids;
  for (const id of ids) {
    const slide = scene.getNode(id);
    preserveRenderVariableModes(graph, scene, slide);
    slide.parentId = pageId;
  }
  scene.clearAbsPosCache();
  return scene;
}

async function renderSlidePreview(state, viewport, slideId, takeSample, stage = false) {
  const { x, y, width, height, scale } = motionViewport(viewport ?? undefined);
  const nestedSlide = slideId && graph.getNode(slideId).type === "SLIDE" && graph.getNode(slideId).parentId !== state.page;
  const scene = nestedSlide ? isolatedDeckSlides(state.page, [slideId]) : extractExportGraph(graph,
    slideId ? { scope: "selection", nodeIds: [slideId] } : { scope: "page", pageId: state.page }).graph;
  if (slideId && !nestedSlide) prepareSelectionRenderGraph(graph, scene, state.page, [slideId]);
  return withHeadlessExport(async (renderer, ck) => {
    const ids = scene.getNode(state.page).childIds;
    await prepareGraphFonts(scene, ids, { treatUnknownCoverageAsMissing: true });
    renderer.syncFontGeneration();
    const sample = takeSample && withTextMeasurer((node, maxWidth) => renderer.measureTextNode(node, maxWidth),
      () => withTextBaselineMeasurer(node => renderer.measureTextBaseline(node),
        takeSample));
    if (sample?.reason) throw Error(sample.reason);
    const bounds = slideId ? getAxisAlignedWorldBounds(scene.getNode(slideId), scene) : null;
    const data = renderToBytes(ck, renderer, {
      graph: scene, pageId: state.page, width, height,
      overlays: sample && {
        motion: new Map(sample.layers.map(({ id, ...layer }) => [id, layer])),
        ...(sample.build && {
          layerMotion: new Map(sample.build.layers.map(({ id, ...layer }) => [id, layer])),
          playing: true,
        }),
      },
      setup(canvas) {
        if (stage) {
          canvas.clear(ck.TRANSPARENT);
          canvas.scale(width / bounds.width, height / bounds.height);
          canvas.translate(-bounds.x, -bounds.y);
        } else if (bounds) {
          const place = placeSlide(bounds.width, bounds.height, width, height);
          canvas.clear(ck.BLACK);
          canvas.translate(place.x, place.y);
          canvas.scale(place.scale, place.scale);
          canvas.translate(-bounds.x, -bounds.y);
          canvas.clipRect(ck.XYWHRect(bounds.x, bounds.y, bounds.width, bounds.height), ck.ClipOp.Intersect, true);
        } else {
          paintPreviewPage(canvas, ck, scene, state.page, { x, y, scale });
        }
      },
    }, { format: "PNG", quality: 100, trimTransparent: false });
    if (!data) throw Error(takeSample ? "Cannot render motion" : "Cannot render thumbnail");
    return { sample, data };
  });
}

function closeBehaviourRun() {
  behaviourRun?.playback.close();
  behaviourRun = undefined;
}

function releaseStaleBehaviour(state) {
  const run = behaviourRun;
  if (run && (run.view !== view || state.reason || state.page !== run.page ||
      state.revision !== run.revision || state.visit !== run.visit || behaviourRoot(state) !== run.rootId ||
      run.activePane !== (tree ? leaves(tree).indexOf(view) : 0))) closeBehaviourRun();
}

function behaviourText(preview, node) {
  if (!node?.visible) return "";
  if (node.type === "TEXT") return node.text;
  return preview.getChildren(node.id).map(child => behaviourText(preview, child)).filter(Boolean).join(" ");
}

// Keep DOM order for keyboard traversal, but hit test in the renderer's
// paint order, including first-on-top auto layouts and their descendants.
function behaviourPlacement(preview, rootId) {
  const order = new Map();
  function visit(node) {
    if (!node?.visible || order.has(node.id)) return;
    order.set(node.id, order.size);
    for (const id of paintOrder(node)) visit(preview.getNode(id));
  }
  visit(preview.getNode(rootId));
  function hitBounds(node) {
    const bounds = behaviourBounds(preview, node, getWorldMatrix, clipsChildren);
    if (bounds) bounds.zIndex = order.get(node.id);
    return bounds;
  }
  // A panel can overflow its bounds. The paint walk excludes hidden
  // ancestors but still visits a visible overlay with offscreen slots.
  return { hitBounds, shown: path => order.has(findLayerByPath(preview, rootId, path)?.id) };
}

// Only the resolved playback graph is painted. Resolve paths and hit bounds
// before lifting the panels, then retain their ancestor transforms and clips.
function raiseDialogPanels(preview, rootId, panels) {
  const root = preview.getNode(rootId);
  const backdrop = preview.createNode("FRAME", rootId, {
    width: root.width, height: root.height, clipsContent: false, layoutPositioning: "ABSOLUTE",
    fills: [{ type: "SOLID", color: { r: 0, g: 0, b: 0, a: 1 }, opacity: 0.5, visible: true }],
  });
  if (paintOrder(root)[0] === backdrop.id) preview.insertChildAt(backdrop.id, rootId, 0);
  for (const panel of panels) {
    const ancestors = [];
    for (let parent = preview.getNode(panel.parentId); parent && parent !== root && parent !== backdrop;
      parent = preview.getNode(parent.parentId)) ancestors.push(parent);
    let container = backdrop;
    for (const ancestor of ancestors.reverse()) {
      const { x, y, width, height, rotation, skew, flipX, flipY, opacity, cornerRadius } = ancestor;
      container = preview.createNode("FRAME", container.id, {
        x, y, width, height, rotation, skew, flipX, flipY, opacity, cornerRadius,
        // Reparenting resolves bound paints against the new ancestor chain.
        variableModes: ancestor.variableModes, clipsContent: clipsChildren(ancestor), fills: [],
      });
    }
    preview.insertChildAt(panel.id, container.id, container.childIds.length);
  }
}

async function renderBehaviour(run, viewport, time, triggers) {
  const { page, rootId } = run;
  const { width, height } = viewport;
  return withHeadlessExport(async (renderer, ck) => {
    await prepareGraphFonts(graph, [page], { treatUnknownCoverageAsMissing: true });
    renderer.syncFontGeneration();
    let restarted = false;
    const sample = withTextMeasurer((node, maxWidth) => renderer.measureTextNode(node, maxWidth),
      () => withTextBaselineMeasurer(node => renderer.measureTextBaseline(node),
        () => {
          const project = (source, root, overrides) => {
            const prefix = layerPath(source, page, root);
            const onPage = path => path ? `${prefix}/${path}` : prefix;
            return resolvePlayState(source, page, new Map([...overrides].map(([path, value]) =>
              [onPage(path), { ...value, reveal: value.reveal.map(onPage) }])));
          };
          let at = time;
          for (const { path, type, time: inputTime } of triggers) {
            const result = run.playback.trigger(path, type, restarted || time === undefined ? at : inputTime ?? at, project);
            if (result.reason) throw Error(result.reason);
            if (result.restarted) {
              restarted = true;
              if (at !== undefined) at = 0;
            }
          }
          return run.playback.sampleGraph(project, at);
        }));
    if (sample.reason) throw Error(sample.reason);
    const { preview } = sample;
    await prepareGraphFonts(preview, [page], { treatUnknownCoverageAsMissing: true });
    renderer.syncFontGeneration();
    releaseStaleBehaviour(view.snapshot());
    if (behaviourRun !== run) throw Error("Stale behaviour run");
    const { hitBounds, shown } = behaviourPlacement(preview, rootId);
    const panels = [];
    const optionPaths = new Set();
    const controls = sample.controls.map(control => {
      // Controls are outermost first. While a Select lists an instance,
      // its option role owns the hit area in place of the instance's role.
      if (optionPaths.has(control.path)) return { ...control, shown: false };
      // A variant may replace a control with a frame at the same path.
      // Only install its hit targets when the sampled instance still owns it.
      const node = findLayerByPath(preview, rootId, control.path);
      const component = node?.type === "INSTANCE" && instanceMainComponent(preview, node);
      const owner = component && behaviourOwner(preview, component);
      if (!owner || readBehaviour(owner)?.kind !== control.kind) return { ...control, shown: false };
      if (isOverlay(control.kind)) {
        const trigger = control.trigger && findLayerByPath(preview, rootId, control.trigger);
        const content = control.open && findLayerByPath(preview, rootId, control.content);
        if (content && control.kind === "select") {
          for (const item of control.options) optionPaths.add(item.path);
        }
        const dialog = control.kind === "dialog";
        if (dialog && content && shown(control.content)) panels.push(content);
        const partText = path => path && shown(path) ? behaviourText(preview, findLayerByPath(preview, rootId, path)) : "";
        return { ...control, name: behaviourText(preview, trigger) || trigger?.name,
          shown: shown(control.path),
          bounds: hitBounds(trigger),
          ...(control.kind === "select" && { options: control.options.map(item => ({
            ...item, bounds: hitBounds(findLayerByPath(preview, rootId, item.path)),
          })) }),
          ...(dialog && { title: partText(control.title) || content?.name }),
          description: dialog ? partText(control.description) : behaviourText(preview, content) || content?.name,
          contentBounds: hitBounds(content) };
      }
      return { ...control, name: node?.name,
        bounds: hitBounds(node) };
    });
    if (panels.length) raiseDialogPanels(preview, rootId, panels);
    const data = renderToBytes(ck, renderer, {
      graph: preview, pageId: page, width, height,
      setup: canvas => paintPreviewPage(canvas, ck, preview, page, viewport),
    }, { format: "PNG", quality: 100, trimTransparent: false });
    if (!data) throw Error("Cannot render interaction preview");
    const { runId, revision, visit } = run;
    return { runId, rootId, revision, visit, controls, data,
      ...(time !== undefined && { time: sample.time, duration: sample.duration, restarted }) };
  });
}

async function playBehaviour(state, { op, activePane, runId, rootId, triggers, viewport, time }) {
  if (activePane !== (tree ? leaves(tree).indexOf(view) : 0) ||
      !Number.isSafeInteger(runId) || runId < 1) throw Error("Invalid behaviour run");
  if (op === "closeBehaviour") {
    if (behaviourRun?.runId === runId && behaviourRun.rootId === rootId) closeBehaviourRun();
    return true;
  }
  if ((time !== undefined || op === "sampleBehaviour") && !Number.isFinite(time))
    throw Error("Invalid behaviour clock");
  viewport = motionViewport(viewport ?? undefined);
  if (op === "startBehaviour") {
    if (!rootId || rootId !== behaviourTarget(state)?.rootId) throw Error("Invalid behaviour target");
    closeBehaviourRun();
    const playback = view.startBehaviourPlayback(rootId);
    if (playback.reason) throw Error(playback.reason);
    const { page, revision, visit } = state;
    behaviourRun = { view, playback, runId, rootId, page, revision, visit, activePane };
  } else if (behaviourRun?.runId !== runId || behaviourRun.rootId !== rootId) {
    throw Error("Stale behaviour run");
  }
  const run = behaviourRun;
  try {
    if (op === "triggerBehaviour" && (!Array.isArray(triggers) || !triggers.length || triggers.length > 64))
      throw Error("Invalid behaviour triggers");
    return await renderBehaviour(run, viewport, time, op === "triggerBehaviour" ? triggers : []);
  } catch (error) {
    if (behaviourRun === run) closeBehaviourRun();
    throw error;
  }
}

async function scrubMotion(state, { frameId, time, viewport, activePane }) {
  const target = motionTarget(state);
  if (!target || frameId !== target.frameId ||
      activePane !== (tree ? leaves(tree).indexOf(view) : 0) ||
      !Number.isFinite(time)) throw Error("Invalid motion target");
  const { sample, data } = await renderSlidePreview(state, viewport, null, () => view.sampleMotion(frameId, time));
  return { frameId, time: sample.time, revision: sample.revision, visit: state.visit, data };
}

async function samplePresentation(state, { slideIndex, time, buildClock, viewport, activePane }) {
  if (activePane !== (tree ? leaves(tree).indexOf(view) : 0) ||
      !Number.isInteger(slideIndex) || !Number.isFinite(time)) throw Error("Invalid presentation target");
  const { slides, reason } = view.presentationSlides();
  if (reason) throw Error(reason);
  const slide = slides[Math.min(Math.max(slideIndex, 0), slides.length - 1)];
  if (!slide) throw Error("no-slides");
  const { sample, data } = await renderSlidePreview(state, viewport, slide.id,
    () => view.samplePresentation(slideIndex, time, buildClock));
  return { slideIndex: sample.slideIndex, slideNumber: sample.slideNumber, slideCount: sample.slideCount,
    slideId: sample.frameId, time: sample.time, revision: sample.revision, visit: state.visit, data,
    ...(sample.build && { buildClock: { clicks: sample.build.clicks, time: sample.build.time } }) };
}

async function slideThumbnail(state, { slideId, page, activePane }) {
  if (page !== state.page || activePane !== (tree ? leaves(tree).indexOf(view) : 0) || state.access !== "edit" ||
      typeof slideId !== "string" || !deckSlideTarget(graph, page, slideId) || !getNodeEditCapability(graph, slideId).editable)
    throw Error("Invalid slide thumbnail target");
  const { data } = await renderSlidePreview(state, { x: 0, y: 0, scale: 1, width: 128, height: 72 }, slideId);
  return { slideId, page, activePane, revision: state.revision, visit: state.visit, data };
}

async function slideStage(state, { slideId, page, activePane }) {
  const slide = typeof slideId === "string" && deckSlideTarget(graph, page, slideId);
  if (!slide || page !== state.page || activePane !== (tree ? leaves(tree).indexOf(view) : 0) ||
      state.access !== "edit" || !getNodeEditCapability(graph, slideId).editable) throw Error("Invalid slide stage target");
  const bounds = getAxisAlignedWorldBounds(slide, graph);
  if (!(bounds.width > 0 && bounds.height > 0)) throw Error("Invalid slide bounds");
  const scale = Math.min(2, 2048 / Math.max(bounds.width, bounds.height));
  const viewport = { x: 0, y: 0, scale: 1,
    width: Math.max(1, Math.round(bounds.width * scale)), height: Math.max(1, Math.round(bounds.height * scale)) };
  const { data } = await renderSlidePreview(state, viewport, slideId, null, true);
  return { slideId, page, activePane, revision: state.revision, visit: state.visit, data };
}

function validateFindTarget(pageId, { match, size, zoom }) {
  if (!(size?.width > 0 && size.height > 0 && Number.isFinite(size.width + size.height)) ||
      !(zoom >= 0.02 && zoom <= 256)) throw Error("Invalid canvas size");
  const { nodeId, field, start, end, text } = match;
  const node = graph.getNode(nodeId);
  if (nodeId === pageId || graph.pageOf(nodeId) !== pageId ||
      graph.closest(nodeId, layer => !layer.visible || layer.internalOnly) ||
      view.selectable(nodeId, pageId) !== nodeId) throw Error("unknown-layer");
  const source = field === "name" ? node.name : field === "text" && node.type === "TEXT" ? node.text : null;
  if (source === null || source !== text || !Number.isInteger(start) || !Number.isInteger(end) ||
      start < 0 || start >= end || end > source.length)
    throw Error("stale");
  return { node, size, maxZoom: Math.max(1, zoom) };
}

async function findMark(node, match) {
  if (match.field !== "text") return null;
  const geometry = createSceneGeometry(graph);
  const placement = stageTargets(graph, node, match.pageId, geometry);
  if (!placement) return null;
  const rects = await withHeadlessExport(async renderer => {
    await renderer.prepareForExport(graph, match.pageId, [node.id]);
    return new TextMatchStage().rectsOf(renderer, node, match);
  });
  const [a, c, tx, b, d, ty] = geometry.worldMatrix(node);
  return { nodeId: node.id, axes: [a, b, c, d, tx, ty], rects, clip: placement.clip };
}

function renderPresentationTransition(renderer, ck, scene, sample, width, height) {
  const surface = ck.MakeSurface(width, height);
  if (!surface) throw Error("Cannot render presentation transition");
  const saved = { surface: renderer.surface, viewportWidth: renderer.viewportWidth, viewportHeight: renderer.viewportHeight,
    dpr: renderer.dpr, documentSurface: renderer.documentSurface, documentColorSpace: renderer.documentColorSpace };
  const detailScale = renderer.images.detailScale;
  Object.assign(renderer, { surface, viewportWidth: width, viewportHeight: height, dpr: 1, documentSurface: null });
  try {
    const indexed = layers => new Map(layers.map(({ id, ...layer }) => [id, layer]));
    drawPresentation(renderer, scene, {
      slides: sample.slides, motion: indexed(sample.motion), layers: indexed(sample.layers),
    });
    const image = surface.makeImageSnapshot();
    try {
      const data = image.encodeToBytes(ck.ImageFormat.PNG, 100);
      if (!data) throw Error("Cannot render presentation transition");
      return data;
    } finally {
      image.delete();
    }
  } finally {
    renderer.documentSurface?.surface.dispose();
    Object.assign(renderer, saved);
    renderer.images.detailScale = detailScale;
    surface.dispose();
  }
}

async function samplePresentationTransition(state, { fromSlideId, time, options, viewport, activePane }) {
  if (activePane !== (tree ? leaves(tree).indexOf(view) : 0) ||
      typeof fromSlideId !== "string" || !Number.isFinite(time) || time < 0) throw Error("Invalid presentation target");
  const { width, height } = motionViewport(viewport ?? undefined);
  const slides = presentationSlides(graph, state.page, { deckOnly: true });
  if (!slides.length) throw Error("no-slides");
  const index = slides.findIndex(({ id }) => id === fromSlideId);
  if (index < 0) throw Error("unknown-slide");
  const to = slides[index + 1];
  if (!to) throw Error("no-next-slide");
  const ids = [fromSlideId, to.id];
  const scene = isolatedDeckSlides(state.page, ids);
  return withHeadlessExport(async (renderer, ck) => {
    await prepareGraphFonts(scene, ids, { treatUnknownCoverageAsMissing: true });
    renderer.syncFontGeneration();
    const sample = withTextMeasurer((node, maxWidth) => renderer.measureTextNode(node, maxWidth),
      () => withTextBaselineMeasurer(node => renderer.measureTextBaseline(node),
        () => view.samplePresentationTransition(fromSlideId, time, options)));
    if (sample.reason) throw Error(sample.reason);
    const { toSlideId, slideIndex, slideNumber, slideCount, time: at, duration, revision } = sample;
    const data = renderPresentationTransition(renderer, ck, scene, sample, width, height);
    return { fromSlideId, toSlideId, slideIndex, slideNumber, slideCount, time: at, duration,
      completed: at === duration, revision, visit: state.visit, data };
  });
}

// Render the first page in a disposable worker. No editor, history, save
// destination or recovery session is needed for a read-only preview.
async function widgetPreview(file) {
  const document = await openArchive(await file.arrayBuffer());
  try {
    await fonts();
    return (await widgetImage(document.graph)).png;
  } finally {
    document.close();
  }
}

async function widgetImage(scene) {
  const [page] = scene.getPages();
  return withHeadlessExport(async (renderer, ck) => {
    const ids = page.childIds;
    await prepareGraphFonts(scene, ids, { treatUnknownCoverageAsMissing: true });
    await renderer.prepareForExport(scene, page.id, ids);
    const bounds = withTextInkMeasurer(node => measureInk(renderer, node), () => exportBounds(scene, ids));
    const color = toExtendedSRGB(getPageColor(page), scene.documentColorSpace);
    const w = bounds ? bounds.maxX - bounds.minX : 1;
    const h = bounds ? bounds.maxY - bounds.minY : 1;
    const scale = Math.min(2, 1600 / w, 1600 / h);
    const width = Math.min(1600, Math.ceil(w * scale)), height = Math.min(1600, Math.ceil(h * scale));
    if (!fitsRaster(width, height)) throw new UnsupportedPage();
    const png = renderToBytes(ck, renderer, {
      graph: scene, pageId: page.id, width, height,
      setup(canvas) {
        canvas.clear(ck.Color4f(color.r, color.g, color.b, 1));
        canvas.scale(scale, scale);
        if (bounds) canvas.translate(-bounds.minX, -bounds.minY);
      },
    }, { format: "PNG", quality: 100, trimTransparent: false });
    if (!png) throw new UnsupportedPage();
    return { png, bounds };
  });
}

function insertWidgetRectangle(editor, page, intent) {
  const layers = graph.getChildren(page);
  const index = layers.findIndex(isVisibleMask);
  if (index < 0) return insertShape(editor, page, intent);
  // Everything after the first visible mask belongs to a mask run. Place
  // the new sibling below those runs and beside the artwork it could hide behind.
  const bounds = computeBounds(layers.filter(node => node.visible).map(node => getAxisAlignedWorldBounds(node, graph)));
  return insertShape(editor, page, { ...intent, x: bounds.x + bounds.width + 16 }, index);
}

function widgetState() {
  const { dirty, revision, undo, redo } = view.snapshot();
  return { dirty, revision, undo, redo };
}

async function widgetEdit(intent) {
  if (!["create", "undo", "redo"].includes(intent.kind)) throw Error("Unsupported widget action");
  const result = view.apply(view.request(intent));
  if (result.reason) throw Error(result.reason);
  // A rendering failure must never hide a committed edit from the host.
  const state = widgetState();
  try {
    return { state, ...await widgetImage(graph) };
  } catch {
    return { state };
  }
}

export async function dispatch(message, rasterizer, onProgress, nativeTransfer) {
  if (message.op === "widgetPreview") return widgetPreview(message.file);
  if (message.op === "widgetOpen") {
    await open({ name: message.file.name, data: await message.file.arrayBuffer() }, { widget: true });
    return { state: widgetState(), ...await widgetImage(graph) };
  }
  if (message.op === "widgetMode") {
    closeBehaviourRun();
    view.detach();
    view = session.attach("canvas", message.mode === "edit" ? "edit" : "read");
    return widgetState();
  }
  // The widget can keep editing while its host holds the previous save
  // ticket. beginSave captures the history cursor that ack will commit.
  if (message.op === "widgetEdit") return widgetEdit(message.intent);
  if (["startBehaviour", "triggerBehaviour", "sampleBehaviour", "closeBehaviour"].includes(message.op)) {
    if (!view || chapters) throw Error("No behaviour view");
    const current = view.snapshot();
    releaseStaleBehaviour(current);
    if (current.reason) throw Error(current.reason);
    if (message.revision !== current.revision) throw Error("Revision changed");
    if (message.visit !== current.visit) throw Error("Page changed");
    return playBehaviour(current, message);
  }
  if (["scrubMotion", "samplePresentation", "samplePresentationTransition", "slideThumbnail", "slideStage"].includes(message.op)) {
    if (!view || chapters) throw Error(message.op === "scrubMotion" ? "No motion view" : "No presentation view");
    const current = view.snapshot();
    if (current.reason) throw Error(current.reason);
    if (message.revision !== current.revision) throw Error("Revision changed");
    if (message.visit !== current.visit) throw Error("Page changed");
    if (message.op === "slideThumbnail") return slideThumbnail(current, message);
    if (message.op === "slideStage") return slideStage(current, message);
    if (message.op === "samplePresentationTransition") return samplePresentationTransition(current, message);
    return message.op === "samplePresentation" ? samplePresentation(current, message) : scrubMotion(current, message);
  }
  // Turning online fonts on draws every layer again, in case it lacked one.
  if (allowOnlineFonts(message.onlineFonts === true) && message.onlineFonts && !chapters) rendered.clear();
  await keptFonts?.();
  // Only the bundled, digest-checked tour may bypass the editable layer subset.
  if (message.op === "tour" && !session) {
    graph = (await openArchive(demo.buffer)).graph;
    await fonts();
    session = bindDocument(crypto.randomUUID(), graph, insertShape);
    view = session.attach("canvas");
    chapters = view.snapshot().rows.filter(row => graph.getNode(row.id).type === "SECTION")
      .sort((a, b) => a.y - b.y || a.x - b.x);
    if (!chapters.length) throw Error("No tour chapters");
    return projection();
  }
  // A web host can lose a decoded batch after receiving a valid reply.
  // Forget those cached IDs even when the next view visits another page.
  if (Array.isArray(message.missingImages)) {
    for (const id of message.missingImages) rendered.delete(id);
  }
  if (chapters) {
    if (message.op !== "chapter") throw Error("The tour is read-only");
    const step = message.forward ? 1 : -1;
    return projection((chapter + step + chapters.length) % chapters.length);
  }
  if (message.op === "open" || message.op === "new") {
    if (message.op === "open" && !message.data) throw Error("Missing FIG data");
    const progress = message.preparationProgress ? onProgress : undefined;
    await open(message.op === "new"
      ? message.documentKind === "board" ? { name: "Untitled.jam", documentKind: "board" } : { name: "Untitled.fig" }
      : message, { onProgress: progress });
    if (message.op === "open") {
      progress?.({ phase: "preparing-render" });
      await drawPageFrames(view.snapshot().page, rasterizer);
    }
    return projection();
  }
  if (message.op === "ack") {
    if (!ticket || ticket.revision !== message.revision)
      throw Error("Invalid save acknowledgement");
    ticket.complete(message.written);
    ticket = null;
    if (message.widget) return widgetState();
    return projection();
  }
  // A recovery draft writes the same bytes as Save without beginning one.
  if (message.op === "snapshot") return { data: await serialize() };
  if (ticket) throw Error("Save in progress");
  if (message.op === "automationSnapshot") return projection();
  if (message.op === "prepareVectorizeImage" && !view) throw Error("No document view");
  const current = view.snapshot();
  if (message.revision !== current.revision) throw Error("Revision changed");
  if ((message.visit ?? 0) !== current.visit) throw Error("Page changed");
  if (message.op === "prepareVectorizeImage") {
    const target = view;
    return withHeadlessExport(async (renderer, ck) => {
      if (view !== target) throw Error("Page changed");
      const state = target.snapshot();
      if (state.revision !== current.revision) throw Error("Revision changed");
      if (state.visit !== current.visit) throw Error("Page changed");
      const prepared = target.prepareVectorizeImage(message.id, { renderer, ck });
      if (!prepared) return null;
      const { id, imageHash, pngBytes } = prepared;
      return { id, imageHash, pngBytes };
    });
  }
  if (message.op === "find") {
    const result = view.find(message.options);
    if (result.reason) throw Error(result.reason);
    return result.matches.map(match => ({ ...match, pageName: graph.getNode(match.pageId).name }));
  }
  if (message.op === "draftSizeLimit") return draftSizeLimit(current, message, rasterizer);
  if (message.op === "draftCanvasGap") return draftCanvasSpacing(current, message, rasterizer);
  if (message.op === "draftCanvasPadding") return draftCanvasPadding(current, message, rasterizer);
  if (message.op === "draftNestedMove") return draftNestedMove(current, message.intent);
  if (message.op === "statusReview") {
    const review = view.statusReview(message.workflow, message.moves);
    if (review.reason) throw Error(review.reason);
    return { usage: review.usage, impact: review.impact, presets: review.presets };
  }
  if (message.op === "browseVariable") {
    if (message.id !== null && !documentVariableCatalog(graph).some(variable => variable.id === message.id))
      throw Error("unknown-variable");
    browsedVariableId = message.id;
    return projection();
  }
  if (message.op === "export") return view.exportCurrent(message.target, message.format, { signal: message.signal });
  if (message.op === "transfer") return transfer(message, current, nativeTransfer, rasterizer);
  if (message.op === "sampleColor" || message.op === "sampleLoupe") {
    const { x, y, scale, page } = message;
    if (page !== current.page || !Number.isFinite(x) || !Number.isFinite(y) ||
        !Number.isFinite(scale) || scale < 0.02 || scale > 256) throw Error("Invalid sample point");
    // Projection has already prepared the active page. Ask Core for the
    // document pixel before the host adds selection outlines or converts it.
    return withHeadlessExport(async (renderer, kit) => withTextInkMeasurer(text => measureInk(renderer, text), () => {
      if (message.op === "sampleLoupe")
        return { pixels: sampleScenePixels(kit, renderer, graph, page, x, y, 9, scale)?.data ?? null };
      return { color: sampleSceneColor(kit, renderer, graph, page, x, y, scale) };
    }));
  }
  if (["selectText", "draftText", "draftPoint", "draftMove"].includes(message.op)) {
    const node = graph.getNode(message.id);
    if (chapters || (selectedTextTarget(graph, current.selection, current.page) !== message.id &&
        !(current.selection.length === 1 && current.selection[0] === message.id && replaceablePath(node, current.page))))
      throw Error("Invalid text selection");
    if (node.textPathData && message.op !== "selectText" &&
        (!validPathText(message.text) || message.changes !== undefined ||
          message.lengthPreview !== undefined || message.colorPreview !== undefined)) throw Error("Invalid text draft");
    if (message.op === "draftText" && (message.lengthPreview?.layer || message.colorPreview?.layer))
      return draftLabel(node, { ...message, text: node.text, changes: undefined });
    if (message.op === "draftPoint") return textPoint(message, current.page);
    if (message.op === "draftText" || message.op === "draftMove") return draftLabel(node, message);
    return withHeadlessExport(async (renderer, kit) => {
      const editor = new TextEditor(kit);
      editor.setRenderer(renderer);
      try {
        editor.start(pathEditorLabel(node));
        let pointCaret;
        if (message.point !== undefined) {
          const { x, y, word, anchor } = message.point ?? {};
          if (message.position !== undefined || !Number.isFinite(x) || !Number.isFinite(y) ||
              typeof word !== "boolean" || (anchor !== undefined &&
                (word || !Number.isInteger(anchor) || anchor < 0 || anchor > node.text.length)))
            throw Error("Invalid text point");
          const local = createSceneGeometry(graph).toLocal(node, { x, y });
          if (!local || !Number.isFinite(local.x) || !Number.isFinite(local.y)) throw Error("Invalid text transform");
          if (word) placeTextCursor(editor, node, local, true);
          else {
            pointCaret = placeTextCursor(editor, node, local);
            editor.state.selectionAnchor = anchor ?? editor.caretIndex;
          }
        } else if (message.position === undefined) editor.selectAll();
        else moveText(editor, node.text, message.position, true);
        const [a, c, tx, b, d, ty] = node.parentId === current.page
          ? getNodeLocalMatrix(node, { x: 0, y: 0 }) : getWorldMatrix(node, graph);
        const owner = current.selection[0] === node.parentId ? graph.getNode(node.parentId) : null;
        // Replacing the whole buffer after a partial edit must not flatten
        // existing style runs, paragraph overrides or CRLF offsets.
        const plain = !node.styleRuns.length && !node.textParagraphs.length && !node.text.includes("\r");
        const anchorIndex = editor.state.selectionAnchor ?? editor.caretIndex;
        const start = Math.min(editor.caretIndex, anchorIndex);
        const offset = editor.hasSelection() ? start : 0;
        return { text: node.text, plain, direction: node.textDirection,
          textLink: textLinkAt(node, offset), caseStyle: await caseAt(node, offset, start, Math.max(editor.caretIndex, anchorIndex)),
          offset: editor.caretIndex, anchor: anchorIndex,
          ...selectionInk(editor, node, pointCaret), axes: owner
            ? [a, b, c, d, tx - owner.x, ty - owner.y] : node.parentId === current.page
            ? [a, b, c, d, tx, ty] : [a, b, c, d, 0, 0] };
      } finally {
        editor.stop();
      }
    });
  }
  if (message.op === "textPoint") return textPoint(message, current.page);
  if (message.op === "readSpec") {
    const node = graph.getNode(message.id);
    if (chapters || current.documentKind !== "design" || current.selection.length !== 1 || current.selection[0] !== node?.id ||
        node.type !== "SPEC" || node.parentId !== current.page || node.locked || node.internalOnly ||
        !getNodeEditCapability(graph, node.id).editable) throw Error("Unsupported spec");
    return { markdown: await readSpec(graph, node.id) };
  }
  if (message.op === "refreshImages") return projection();
  if (message.op === "publishLibrary") {
    if (!session || chapters) throw Error("Unsupported action");
    return publishLocalLibrary();
  }
  if (message.op === "inspectLibrary") {
    if (!session || chapters) throw Error("Unsupported action");
    if (!message.data) throw Error("Missing FIG data");
    return inspectLocalLibrary(message.data);
  }
  if (message.op === "fonts") {
    if (message.retry) forgetMissingFonts();
    return projection();
  }
  if (message.op === "selectFontIssues") {
    const ids = new Set(fontIssues.flatMap(({ nodeIds }) => nodeIds.map(id => view.selectable(id))));
    ids.delete(undefined);
    const result = view.apply(view.request({ kind: "select", ids: [...ids] }));
    if (result.reason) throw Error(result.reason);
    return projection();
  }
  if (["previousPage", "nextPage", "revealFind", "roomViewport"].includes(message.op)) {
    const pages = graph.getPages();
    const index = pages.findIndex(page => page.id === current.page);
    const finding = message.op === "revealFind";
    const following = message.op === "roomViewport";
    const target = finding ? pages.find(page => page.id === message.match?.pageId)
      : following ? pages.find(page => page.id === (message.pageId ?? current.page))
        : pages[index + (message.op === "nextPage" ? 1 : -1)];
    if (finding && !target) throw Error("unknown-page");
    if (!target) return projection();
    // Prepare the destination before giving up the current selection and camera.
    archive?.load(target.id);
    if (!supported(target)) throw new UnsupportedPage();
    const reveal = finding && validateFindTarget(target.id, message);
    let prepared;
    if (target.id !== current.page) {
      await drawPageFrames(target.id, rasterizer, { onProgress });
      prepared = await render(graph.getChildren(target.id));
    }
    const mark = finding && await findMark(reveal.node, message.match);
    if (target.id !== current.page) visit(view, target.id);
    else if (following && message.viewport) setCamera(view, message.viewport);
    if (finding) {
      const { node, size, maxZoom } = reveal;
      const selection = view.apply(view.request({ kind: "select", ids: [node.id] }));
      if (selection.reason) throw Error(selection.reason);
      const bounds = getAxisAlignedWorldBounds(node, graph);
      const { zoom, panX, panY } = fitViewport(bounds, size, SELECTION_INSETS, maxZoom);
      setCamera(view, { x: (size.width / 2 - panX) / zoom, y: (size.height / 2 - panY) / zoom, zoom });
    }
    const state = await projection(chapter, prepared);
    if (mark) state.findMark = mark;
    return state;
  }
  if (message.op === "splitRight" || message.op === "splitDown") {
    if (tree && leaves(tree).length >= 4) throw Error("Four views already open");
    const id = crypto.randomUUID();
    const second = session.attach(id);
    if (second.snapshot().page !== current.page) visit(second, current.page);
    if (fixed(view, current.page)) setCamera(second, current.camera);
    const branch = { id, down: message.op === "splitDown", children: [{ pane: view }, { pane: second }] };
    tree = tree ? replacePane(tree, view, branch) : branch;
    view = second;
    return projection();
  }
  if (message.op === "zoomPane") {
    const panes = tree ? leaves(tree) : [view];
    const { index, camera } = message;
    if (!Number.isInteger(index) || !panes[index]) throw Error("Unknown pane");
    setCamera(panes[index], camera);
    view = panes[index];
    return projection();
  }
  if (message.op === "selectAll" || message.op === "selectInverse") {
    // Both commands take every top-level layer, including hidden and locked ones.
    const ids = graph.getChildren(current.page).filter(node => !node.internalOnly &&
      (message.op === "selectAll" || !current.selection.includes(node.id))).map(node => node.id);
    const result = view.apply(view.request({ kind: "select", ids }));
    if (result.reason) throw Error(result.reason);
    return projection();
  }
  if (["zoomSelection", "nextFrame", "previousFrame"].includes(message.op)) {
    const { width, height } = message.size ?? {};
    if (!(width > 0 && height > 0 && Number.isFinite(width + height))) throw Error("Invalid canvas size");
    if (message.op !== "zoomSelection" &&
        !selectAdjacentFrame(current.page, current.selection, message.op === "nextFrame" ? 1 : -1)) return projection();
    const nodes = view.snapshot().selection.map(id => graph.getNode(id)).filter(Boolean);
    if (!nodes.length) return projection();
    const bounds = computeBounds(nodes.map(node => getAxisAlignedWorldBounds(node, graph)));
    const { zoom, panX, panY } = fitViewport(bounds, { width, height }, SELECTION_INSETS);
    setCamera(view, { x: (width / 2 - panX) / zoom, y: (height / 2 - panY) / zoom, zoom });
    return projection();
  }
  if (message.op === "focusPane" || message.op === "closePane") {
    const { index } = message;
    const panes = tree ? leaves(tree) : [];
    if (!Number.isInteger(index) || !panes[index]) throw Error("Unknown pane");
    if (message.op === "closePane") {
      const removed = panes[index];
      const remaining = replacePane(tree, removed, null);
      removed.detach();
      if (view === removed) view = leaves(remaining)[0];
      tree = remaining.children ? remaining : undefined;
    } else {
      const target = panes[index];
      // Header and keyboard focus preserve selection. A canvas click also selects.
      if (message.ids !== undefined) {
        const result = target.apply(target.request({ kind: "select", ids: message.ids }));
        if (result.reason) throw Error(result.reason);
      }
      view = target;
    }
    return projection();
  }
  if (message.op === "save") {
    ticket = session.beginSave();
    try {
      const data = await serialize();
      return { data, revision: ticket.revision };
    } catch (error) {
      ticket.complete(false);
      ticket = null;
      throw error;
    }
  }
  let { intent } = message;
  if (
    (!variableEdits.has(intent.kind) && !componentEdits.has(intent.kind) && !libraryEdits.has(intent.kind) &&
      !boardEdits.has(intent.kind) && !statusEdits.has(intent.kind) && !asyncSpecEdits.has(intent.kind) &&
      !(intent.kind === "delete" && current.documentKind === "board") && intent.kind !== "specCreate" &&
      !["formatText", "editText", "replaceText", "replaceFindMatches", "create", "duplicate", "move", "placeSelection", "positionSelection", "resize", "reparent", "select", "slideNotes", "slideSkip", "slideAddFirst", "slideAdd", "slideDuplicate", "slideDelete", "slideResize", "slideReorder", "slideMoveRow", "slideNewRow", "layout", "setShaderPaint", "setShaderEffect", "setShaderEffects", "undo", "redo", "translateSelection", "addPageGuide", "addFrameGuide", "moveGuide", "removeGuide", "vector", "exportSetting"].includes(intent.kind)) ||
    (intent.kind === "duplicate" && !canvasDuplicate(graph.getNode(intent.id), current.page)) ||
    (intent.kind === "move" && !movableLayer(graph.getNode(intent.id)) &&
      !movableNestedFrame(graph, graph.getNode(intent.id), current.page))
  ) {
    throw Error("Unsupported action");
  }
  if ((intent.kind === "libraryUpdate" || intent.kind === "libraryInsert") &&
      intent.revision === undefined && typeof intent.revisionId === "string") {
    intent = { ...intent, revision: discoveredLibraries.get(`${intent.libraryId}\0${intent.revisionId}`) ?? null };
  }
  if (intent.kind === "translateSelection") {
    intent = selectionTranslation(graph, current, intent, canNudge, movableLayer);
  }
  if (intent.kind === "placeSelection") {
    const { targets } = intent;
    const { selection } = current;
    if (current.documentKind !== "board" || selection.length < 2 || !Array.isArray(targets))
      throw Error("Invalid selection placement");
    const nodes = selection.map(id => graph.getNode(id)).filter(node =>
      node?.parentId === current.page && canNudge(node, current.page));
    let cursor = 0;
    const items = [];
    for (const target of targets) {
      const index = selection.indexOf(target?.id, cursor);
      if (index < 0 || !Number.isFinite(target.x) || !Number.isFinite(target.y))
        throw Error("Invalid selection placement");
      const node = graph.getNode(target.id);
      if (node?.parentId !== current.page || node.locked || node.internalOnly || node.isMask)
        throw Error("Invalid selection placement");
      cursor = index + 1;
      if (canNudge(node, current.page))
        items.push({ kind: "move", id: target.id, x: target.x, y: target.y });
    }
    if (!nodes.length || items.length !== nodes.length || !nodes.every((node, i) => items[i].id === node.id))
      throw Error("Invalid selection placement");
    intent = { kind: "batch", items };
  }
  await checkNestedPlacement(current, intent);
  if (intent.kind === "slideResize") {
    const grid = graph.closest(intent.id, node => node.type === "SLIDE_GRID");
    if (grid) {
      if (!fitsRaster(intent.width, intent.height)) throw new UnsupportedPage();
      await withEditTrial(grid, current.page, intent, async (preview, node) => {
        if (!supportedBox(preview.getNode(intent.id))) throw new UnsupportedPage();
        if (published.has(grid.id)) await checkTrialRaster(preview, node);
      });
    }
  }
  if (["slideAddFirst", "slideAdd", "slideDuplicate", "slideMoveRow", "slideNewRow"].includes(intent.kind)) {
    // Preserve an existing grid image. Oversized imports can already be
    // presenter-only, so keep their slide editing available.
    const grid = intent.kind === "slideAddFirst" ? emptyDeckTarget(graph, current.page)
      : graph.closest(intent.id, node => node.type === "SLIDE_GRID");
    if (grid?.type === "SLIDE_GRID" && published.has(grid.id))
      await withEditTrial(grid, current.page, intent, checkTrialRaster);
  }
  const layoutTarget = ["layout", "resize"].includes(intent.kind) ? graph.getNode(intent.id) : null;
  const layoutRoot = !layoutTarget ? null : intent.kind === "layout" && intent.field === "childOrder"
    ? childOrderParent(graph, layoutTarget, current.page)
    : layoutTarget.parentId === current.page ? layoutTarget
    : ["widthSizing", "heightSizing"].includes(intent.field) && nestedSizingParent(graph, layoutTarget, current.page);
  if (layoutRoot) {
    await withEditTrial(layoutRoot, current.page, intent, async (preview, node) => {
      if (intent.kind === "resize" && !supportedBox(preview.getNode(intent.id))) throw new UnsupportedPage();
      await checkTrialRaster(preview, node);
    });
  }
  if (intent.kind === "connectorCreate") {
    const { graph: preview } = extractExportGraph(graph, { scope: "page", pageId: current.page });
    const trial = bindDocument(crypto.randomUUID(), preview);
    try {
      const draft = trial.attach("canvas");
      visit(draft, current.page);
      const result = draft.apply(draft.request(intent));
      if (result.reason) throw Error(result.reason);
      const node = preview.getNode(result.created);
      await withHeadlessExport(async renderer => {
        await prepareGraphFonts(preview, [node.id], { treatUnknownCoverageAsMissing: true });
        await renderer.prepareForExport(preview, node.parentId, [node.id]);
        withTextInkMeasurer(text => measureInk(renderer, text), () => checkRasterBounds(rasterBounds(preview, node)));
      });
    } finally {
      trial.close();
    }
  }
  const request = view.request(intent, message.requestId, message.revision);
  function applyVector(renderContext) {
    // A vector can grow beyond the workspace raster budget. Check a copy
    // before publishing an edit that the host would be unable to display.
    const { graph: preview } = extractExportGraph(graph, { scope: "page", pageId: current.page });
    const trial = bindDocument(crypto.randomUUID(), preview);
    try {
      const draft = trial.attach("canvas");
      visit(draft, current.page);
      const result = draft.apply(draft.request(intent), renderContext);
      if (result.reason) return result;
      if (!supported(preview.getNode(current.page), preview)) throw new UnsupportedPage();
      const ids = result.created ? [result.created]
        : ["closeOpenPath", "reverseOpenPath", "setVertexCornerRadius", "vectorizeImage"].includes(intent.op) ? [intent.id] : intent.ids;
      for (const id of ids) {
        const node = preview.getNode(id);
        if (![node.x, node.y, node.width, node.height].every(Number.isFinite) || !supportedBox(node))
          throw new UnsupportedPage();
        checkRasterBounds(rasterBounds(preview, node));
        if (intent.op === "vectorizeImage" && node.parentId !== current.page) {
          const root = preview.closest(node.parentId, ancestor => ancestor.parentId === current.page);
          checkRasterBounds(rasterBounds(preview, root));
        }
      }
    } finally {
      trial.close();
      renderContext?.renderer.nodePaths.clear();
    }
    return view.apply(request, renderContext);
  }
  // History can change text or shaders without naming their layer.
  // Watch the committed graph only, never a draft or a placement edit.
  const redraw = new Map();
  const laysVariables = view.laysVariables(intent.kind);
  const layoutOrHistory = laysVariables || componentEdits.has(intent.kind) || libraryEdits.has(intent.kind) || ["layout", "resize", "slideResize", "undo", "redo"].includes(intent.kind);
  const paintList = intent.kind === "setShaderPaint" ? intent.list : null;
  const paintEdit = paintList === "fills" || paintList === "strokes";
  const redrawLists = paintEdit ? [paintList] : ["fills", "strokes"];
  const effectEdit = intent.kind === "setShaderEffect" || intent.kind === "setShaderEffects";
  const previousPaintImages = paintEdit && new Map(shaderPaintTargets(intent).map(id => {
    const node = graph.getNode(id);
    const paint = node?.[paintList][intent.index];
    return [id, paint && shaderOfPaint(node, paint)?.image];
  }));
  const previousFrames = effectEdit && new Set(shaderEffectImages(graph.getNode(intent.id)?.effects ?? []));
  const release = (rasterizer || paintEdit || effectEdit) && graph.emitter.on("node:updated", (id, changes) => {
    const node = graph.getNode(id);
    if (!node) return;
    if (previousFrames && id === intent.id && "effects" in changes) {
      for (const frame of shaderEffectImages(node.effects)) {
        if (!previousFrames.has(frame) && !graph.images.has(frame)) privateFrames.add(frame);
      }
    }
    if (previousPaintImages && previousPaintImages.has(id) && "pluginData" in changes) {
      const paint = node[paintList][intent.index];
      const image = paint && shaderOfPaint(node, paint)?.image;
      if (image && image !== previousPaintImages.get(id) && !graph.images.has(image)) privateFrames.add(image);
    }
    if (!rasterizer) return;
    const textChanged = node.type === "TEXT" && textRasterFields.some(key => key in changes);
    const textEffect = rasterizer.effectInput && textChanged && shaderEffectChain(node);
    const changedGeometry = layoutOrHistory &&
      ("width" in changes || "height" in changes || "x" in changes || "y" in changes);
    const changedLook = layoutOrHistory && Object.keys(changes).some(key => key === "visible" || rasterFields.has(key));
    const changedEffectInput = rasterizer.effectInput &&
      ("fills" in changes || "strokes" in changes || "effects" in changes || "pluginData" in changes || changedGeometry || changedLook || textChanged) &&
      graph.closest(id, layer => !!shaderEffectChain(layer));
    const changedPaint = (paintEdit || layoutOrHistory) && redrawLists.some(list =>
      (list in changes || "pluginData" in changes || "width" in changes || "height" in changes) &&
      node[list].some(paint => paint.visible && shaderOfPaint(node, paint)));
    if (!textEffect && !changedEffectInput && !changedPaint) return;
    const page = graph.pageOf(id);
    if (!page) return;
    if (!redraw.has(page)) redraw.set(page, new Set());
    if (textEffect && "text" in changes) redraw.get(page).add(id);
  });
  let pickedSlide;
  try {
    const result = ["formatText", "replaceText", "editText"].includes(intent.kind)
      ? await withHeadlessExport(async renderer => view.applyText(request,
        async (edit, style) => !!(await prepareReplacement(renderer, edit, style)),
        (node, width) => renderer.measureTextNode(node, width)))
      : intent.kind === "vector"
        ? intent.op === "flatten"
          ? await withHeadlessExport(async (renderer, ck) => applyVector({ renderer, ck }))
          : applyVector()
        : componentEdits.has(intent.kind) || intent.kind === "libraryInsert" || intent.kind === "libraryUpdate"
          ? await applyComponent(request, current, intent)
          : asyncSpecEdits.has(intent.kind) ? await view.applySpec(request)
            : laysVariables ? await applyVariableOrStyleEdit(request) : view.apply(request);
    if (result.reason) throw Error(result.reason);
    pickedSlide = result.pickedSlide;
    if ((intent.kind === "variableAdd" || intent.kind === "variableDuplicate") && result.created)
      browsedVariableId = result.created;
  } finally {
    if (release) release();
  }
  for (const [page, changedTextIds] of redraw)
    await refreshShaders(page, rasterizer, { changedTextIds: [...changedTextIds] });
  const state = await projection();
  if (pickedSlide) state.pickedSlide = pickedSlide;
  return state;
}

async function refreshShaders(page, rasterizer, options) {
  // The edit has already committed. A renderer failure must not hide
  // its new revision from the host.
  try { await drawPageFrames(page, rasterizer, options); }
  catch (error) { console.warn("Could not refresh shaders", error); }
}
