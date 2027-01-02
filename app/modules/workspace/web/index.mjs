import { pagePaint, paintBackdrop, drawRaster } from "./composition.mjs";
import { behaviourPlaybackLabels, boardWorkspaceLabels, findKindLabels, findLabels, motionScrubLabels, newBoardLabels, presentationLabels, roomCommentLabels, roomCopyTextLabels, roomDeleteLabels, roomDeleteReplyLabels, roomHideLabels, roomMoreActionsLabels, roomReopenLabels, roomReplyLabels, roomResolveLabels, roomSearchLabels, roomSortLabels, slideAddLabels, slideDeleteLabels, slideDestinationLabels, slideDuplicateLabels, slideMoveLabels, slideRowLabels, slideSkipLabels, speakerNotesLabels } from "./locale.mjs";
import { sceneCandidates } from "./chunks.mjs";
import { appendReplies, clusterCamera, commentEntry, groupCommentPins, placeThreadCard, renderThreadReplies, threadLabel, trackPinDrag } from "./comment-pins.mjs";
import { roomClusterLabels, slideAddFirstLabels, slideFilmstripLabels, slideResizeLabels, slideSizePresetLabels, slideStageLabels } from "./locale.mjs";
import { computeSelectionBounds, resolveObjectPixelSnap } from "./snap.mjs";
import { minimapToWorld, panToCenter, viewportBounds, minimapWorld, minimapSize, fitMinimap, boundsOnMinimap } from "./minimap.mjs";
import { hitsShape, nodeCornerRadii, polygonVertices, traceSmoothRect, svgPathSink, strokeReach, LAYER_HIT_PAD } from "./hits.mjs";
import { IS_WEBKITGTK, openHand, closedHand, zoomIn, zoomOut } from "./cursors.mjs";
import { tileWorldSize, exactTileLevel, panelNumber, hasTransformHandles, SIZE_FONT_SIZE, SIZE_PILL_PADDING_X, SIZE_PILL_PADDING_Y,
  SIZE_PILL_HEIGHT, SIZE_PILL_RADIUS, SIZE_PILL_TEXT_OFFSET_Y } from "./zoom.mjs";
import { ZOOM_DIVISOR, ZOOM_SCALE_MIN, ZOOM_SCALE_MAX, startZoomDrag, fitViewport, isPastPointerDragThreshold } from "./zoom.mjs";
import { createWheelSteps, PINCH_SCALE_EXPONENT, createPanMomentum, pannedAfterPinch } from "./wheel.mjs";
import { tabPreviews } from "./previews.mjs";
import { createChatPanel, drawAgentPreview } from "./chat.mjs";
import { watchUpdates } from "./updates.mjs";
import { diagnostics, diagnosticMessages, summarizeDiagnosticEvent, diagnosticsChanges, diagnosticsKey, diagnosticsState, setDiagnostics, recordDocumentFailure,
  recordChatCompleted, recordChatFailed, recordChatStopped, recordDiagnostic, recordPreparationOutcome, recordRuntimeError,
  retentionKey, getDiagnosticsRetention, setDiagnosticsRetention, problemPreview, invalidReportEmail,
  parseUserAgent } from "./diagnostics.mjs";
import { diagnosticsLabels, reportLabels } from "./locale.mjs";
import { Statuses } from "./statuses.mjs";
import { instanceVariantPickers, propertyPicker, VariantInspector } from "./variants.mjs";
import { SlotInspector } from "./slots.mjs";
import { createPresenterLink, mountSpeakerWindow } from "./speaker-window.mjs";
import { speakerWindowLabels } from "./locale.mjs";
import { assetExportLabels, cancelExportLabels, componentLabels, flexAlignmentLabels, gapLabels, gridTrackLabels, iconLabels, imageCropLabels, imageReplacementLabels, layoutModeLabels, layoutWrapLabels, libraryLabels, minWidthLabels, maxWidthLabels, minHeightLabels, maxHeightLabels, currentSizeLabels, nestedInstanceLabels, paddingLabels, photoLabels, propertyManagementLabels, sharedStyleLabels, sizingLabels, textPropertyLabels, variableAddLabels, variableAliasLabels, variableBindingLabels, variableBrowserLabels, variableCollectionLabels, variableDuplicateLabels, variableFormulaLabels, variableModeLabels, vectorInspectorLabels, vectorLabels, visibilityPropertyLabels } from "./locale.mjs";
import { variableScopeLabels } from "./locale.mjs";
import {
  cssLabels, parseCSSName, TOKEN_UNITS, tokenNumberFromUnit, tokenNumberInUnit, validator as cssValidator,
} from "./variable-css.mjs";
import { styleBindingLabels, variableGroupFilterLabels, variableGroupLabels, variableOrderLabels, variableTypeFilterLabels } from "./locale.mjs";
import { fontNotice, onlineFontLabels, systemFontLabels, fontCacheLabels, keepLabels, keptFontCounts, plural, gamutLabels, zoomSpeeds, zoomSpeedLabels, pixelSnapLabels, canvasAidLabels, minimapLabels, toggleLabels, showUiLabels, scaleLabels, themeLabels, motionLabels, savePanelLabels, operationLabels, paneNames, panelLabels, underlineLengthLabels, underlineLabels, pickerLabels, decorationColorLabels, faceLabels, decorationLabels, alignmentLabels, detailLabels, setLabels, figureLabels, openTypeLabels, featureLabels, fontFamilyLabels, fontWeightLabels, axisLabels, textLengthLabels, sizeLabels, spacingLabels, listLabels, resizeLabels, truncationLabels, textBoxLabels, textCaseLabels, textLinkLabels, editorFormatter, resolveLocale, searchLabels, clearLabels, noMatchLabels, recentLabels, homeActions, homeIntro, editLabels, viewLabels, fileLabels, paletteLabels, documentErrors, copyLabels, tabLabels, tourLabels, welcomeLabels, closeLabels, settingsLabels } from "./locale.mjs";
import { rank } from "./palette.mjs";
import { style } from "./style.mjs";
import { parseColor, colorToHexRaw, convertColor, colorToProfileCSS, convertToRgb, sliderHex, getSliderGradient, rgba255ToColor, evaluateNumberExpression, normalizeNumberValue, stepNumberValue, linkFromInput, nextGraphemeBoundary, previousGraphemeBoundary, resolveTextDirection, paragraphIndexAt, paragraphStylesAfterEdit } from "./text-input.mjs";
import { paintChannels, channelModel, channelPaint } from "./paint-channels.mjs";
import { easingControls, easingEdit, showEasing } from "./variable-easing.mjs";
import { rebaseCssExpression, showCssExpression } from "./variable-expression.mjs";
import { storeCopy, getCopy, keys } from "./copies.mjs";
import { documentDrafts } from "./drafts.mjs";
import { createRoomId, createRoomLink, generateGuestName, listCommentThreads, nameForGuest, parseRoomLink, ROOM_LINK_DISCLOSURE } from "./room-info.mjs";
import { bindWebWorkspace, captureWebTransfer, DEFAULT_MAX_PAYLOAD_BYTES, fetchStockPhotoBytes, iconPreviewUrl, readWebTransfer, reportStockPhotoUse, searchIcons, searchStockPhotos, writeWebSelection } from "./transfer.mjs";

const replacementImageTypes = ["image/png", "image/jpeg", "image/webp"];
const imageCropFields = ["x", "y", "width", "height"];
const boardTools = ["SHAPE_WITH_TEXT", "STICKY", "CONNECTOR", "SECTION", "TEXT"];
const drawingTools = new Set([...boardTools, "RECTANGLE", "ELLIPSE", "LINE", "FRAME", "POLYGON", "STAR", "PEN", "PENCIL", "SPEC"]);
const workspaceFile = /\.(fig|jam|deck)$/i;
const variableTypes = ["COLOR", "FLOAT", "STRING", "BOOLEAN", "EASING", "TIMING"];
const slideSizePresets = [
  { id: "wide", width: 1920, height: 1080 },
  { id: "standard", width: 1440, height: 1080 },
  { id: "square", width: 1080, height: 1080 },
  { id: "portrait", width: 1080, height: 1920 },
];
const findKinds = ["all", "text", "frame", "component", "instance", "image", "shape", "other"];

// Match the pinned color model. Picking a hue gives neutral colors
// saturation, and black also gains brightness.
function paintHSB(color) {
  return paintChannels(color, "hsb");
}
function paintWithHue(color, hue) {
  const hsb = paintHSB(color);
  const rgb = convertToRgb({ ...hsb, h: hue % 360, s: hsb.s || 100, b: hsb.b || 100 });
  return rgba255ToColor(rgb.r, rgb.g, rgb.b, rgb.alpha);
}

// The board currently presents Display P3 files in sRGB. Mix the
// stored components before clipping, as in the pinned picker.
const pickerCSS = color => colorToProfileCSS(color, "display-p3", "srgb");

async function copyCommentText(text, root) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {}

  const focused = root.activeElement ?? document.activeElement;
  const input = document.createElement("textarea");
  input.value = text;
  input.readOnly = true;
  input.style.cssText = "position:fixed;opacity:0;pointer-events:none";
  input.oncopy = event => {
    if (!event.clipboardData) return;
    event.clipboardData.setData("text/plain", text);
    event.preventDefault();
  };
  document.body.append(input);
  try {
    input.focus({ preventScroll: true });
    input.select();
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    const restore = document.activeElement === input;
    input.remove();
    if (restore && focused?.isConnected) focused.focus({ preventScroll: true });
  }
}
function pickerGradient(stops) {
  const colors = [];
  for (let i = 0; i < stops.length - 1; i++) {
    for (let j = 0; j < 8; j++) {
      const from = stops[i], to = stops[i + 1];
      const mix = key => from[key] + (to[key] - from[key]) * (j / 8);
      const color = pickerCSS({ r: mix("r"), g: mix("g"), b: mix("b"), a: mix("a") });
      colors.push(color + " " + ((i + j / 8) / (stops.length - 1) * 100) + "%");
    }
  }
  colors.push(pickerCSS(stops.at(-1)) + " 100%");
  return "linear-gradient(to right in display-p3, " + colors.join(", ") + ")";
}

function drawPickerArea(canvas, hue) {
  if (canvas.paintHue === hue) return;
  const ctx = canvas.getContext("2d");
  const image = ctx.createImageData(64, 64);
  const full = paintWithHue({ r: 1, g: 0, b: 0, a: 1 }, hue);
  for (let y = 0; y < 64; y++) {
    for (let x = 0; x < 64; x++) {
      const s = x / 63, b = 1 - y / 63;
      const channel = v => b * (1 - s + s * v);
      const stored = { r: channel(full.r), g: channel(full.g), b: channel(full.b), a: 1 };
      const shown = convertColor(stored, "display-p3", "srgb");
      image.data.set([shown.r * 255, shown.g * 255, shown.b * 255, 255], (y * 64 + x) * 4);
    }
  }
  ctx.putImageData(image, 0, 0);
  canvas.paintHue = hue;
}

// Match OpenPencil's 32px viewport cursors and WebKitGTK theme fallback.
const cursorFor = (svg, name) => IS_WEBKITGTK ? name
  : `url("data:image/svg+xml,${encodeURIComponent(svg)}") 16 16, ${name}`;
const grab = cursorFor(openHand, "grab");
const grabbing = cursorFor(closedHand, "grabbing");
const magnifyIn = cursorFor(zoomIn, "zoom-in");
const magnifyOut = cursorFor(zoomOut, "zoom-out");

// Keep document precision at high zoom. CanvasKit's arc flags map to
// SVG large-arc and sweep as in core/io/formats/svg/paths.ts.
function smoothOutline(node) {
  const parts = [];
  traceSmoothRect({
    ...svgPathSink(parts, value => value),
    arcToRotated(rx, ry, rotation, small, ccw, x, y) {
      parts.push(`A${rx} ${ry} ${rotation} ${small ? 0 : 1} ${ccw ? 0 : 1} ${x} ${y}`);
    },
  }, node, { left: 0, top: 0, right: node.width, bottom: node.height });
  return new Path2D(parts.join(""));
}

// Keep native typing groups on their own side of Save or a style
// shortcut, even if the worker is still processing an earlier request.
function splitLabelTyping({ input, preedit, point }, keepFocus = false) {
  if (preedit || point) return;
  const { selectionStart, selectionEnd, selectionDirection } = input;
  if (keepFocus) input.setSelectionRange(0, input.value.length);
  else input.select();
  input.setSelectionRange(selectionStart, selectionEnd, selectionDirection);
}

// The bound fields selected characters take as well as their layer.
const rangeBindingFields = ["fills/0/color", "fontSize"];

const endsLabelInput = ["choose", "activate", "closeTab", "newTab", "newDesign", "newBoard", "undo", "redo",
  "splitRight", "splitDown", "closePane", "focusPane", "nextPage", "previousPage"];

function undoQueued(point, redo) {
  if (!point) return false;
  if (redo && point.redo?.length) {
    point.edits.push(...point.redo.pop());
    return true;
  }
  if (redo) {
    if (point.edits.some(edit => edit.history)) {
      point.edits.push({ history: "redo" });
      return true;
    }
    return point.edits.some(edit => edit.inputType || edit.toggle);
  }
  const last = point.edits.findLastIndex(edit => edit.inputType || edit.toggle || edit.click?.check || edit.history);
  const edit = point.edits[last];
  if (edit?.history || (point.history && edit?.toggle) || edit?.click?.check || (last < 0 && point.check)) {
    point.edits.push({ history: "undo" });
    return true;
  }
  if (!edit) return false;
  let first = last;
  const type = edit.inputType;
  while (type && first && point.edits[first - 1].inputType === type) first--;
  (point.redo ??= []).push(point.edits.splice(first, last - first + 1));
  return true;
}

function replayLabelCommand(selection, command, text) {
  selection.replaying = true;
  try {
    return document.execCommand(command, false, text);
  } finally {
    delete selection.replaying;
  }
}

function labelMovement(e, deleting) {
  const horizontal = deleting || e.key === "ArrowLeft" || e.key === "ArrowRight";
  const left = e.key === "ArrowLeft" || e.key === "Backspace", extend = deleting || e.shiftKey;
  const motion = horizontal ? (e.metaKey || e.ctrlKey ? (left ? "start" : "end")
    : e.altKey ? (left ? "wordLeft" : "wordRight") : null)
    : ({ ArrowUp: "up", ArrowDown: "down", Home: "start", End: "end" })[e.key];
  return { horizontal, motion, left, extend };
}

function unmeasuredLabelMotion({ text, motion, offset, anchor, extend }, direction) {
  let cursor = offset;
  const lineStart = at => at ? text.lastIndexOf("\n", at - 1) + 1 : 0;
  const lineEnd = at => {
    const end = text.indexOf("\n", at);
    return end < 0 ? text.length : end;
  };
  if (motion === "wordLeft" || motion === "wordRight") {
    const left = motion === "wordLeft";
    const boundary = /\s|[.,;:!?()[\]{}"'\x60<>/\\|@#$%^&*~+=\-_]/;
    for (const skipBoundary of [left, !left]) {
      while ((left ? cursor > 0 : cursor < text.length) &&
          boundary.test(text[left ? cursor - 1 : cursor]) === skipBoundary) cursor += left ? -1 : 1;
    }
  } else if (motion === "start" || motion === "end") {
    const start = lineStart(offset);
    cursor = (motion === "start") === (resolveTextDirection(direction, text) === "RTL")
      ? start + text.slice(start, lineEnd(offset)).trimEnd().length : start;
  } else if (motion === "up" || motion === "down") {
    const start = lineStart(offset), end = lineEnd(offset);
    const target = motion === "up" ? (start ? lineStart(start - 1) : null) : (end < text.length ? end + 1 : null);
    if (target !== null) cursor = Math.min(target + offset - start, lineEnd(target));
  } else return null;
  if (cursor < text.length) {
    const start = previousGraphemeBoundary(text, cursor + 1);
    cursor = motion === "wordRight" && start < cursor ? nextGraphemeBoundary(text, cursor) : start;
  }
  return { offset: cursor, anchor: extend ? anchor : null };
}

function beginLabelRange(label, keepFocus = false) {
  if (label.changed) return;
  label.startedFromText = label.changed = true;
  if (!label.plain) label.rich = { value: label.text, steps: [], redo: [] };
  label.input.value = label.text;
  if (keepFocus) label.input.setSelectionRange(0, label.text.length);
  else label.input.select();
}

// The caret after native input identifies which occurrence changed even
// when adjacent letters are identical. Expand a partial cluster to the
// original grapheme boundaries required by the session.
function labelChange(before, after, caret, range) {
  // The selected prefix belongs to the replacement too. For example,
  // replacing AB with AX inherits A's style even though A didn't change.
  let start = 0, end = before.length, tail = after.length;
  if (range && range.start !== range.end && after.startsWith(before.slice(0, range.start)) &&
      after.endsWith(before.slice(range.end)) && after.length >= range.start + before.length - range.end) {
    ({ start, end } = range);
  } else {
    while (tail > caret && end && before[end - 1] === after[tail - 1]) { end--; tail--; }
    while (start < end && start < tail && before[start] === after[start]) start++;
  }
  // Core can hit inside a keycap. Include the unchanged fragment in
  // the replacement so the session never needs a split grapheme range.
  if (start < before.length) start = previousGraphemeBoundary(before, start + 1);
  if (end) end = nextGraphemeBoundary(before, end - 1);
  return { start, end, text: after.slice(start, after.length - (before.length - end)) };
}

function recordLabelChange(label, inputType) {
  const draft = label.rich;
  if (!draft || label.preedit) return;
  const { value, selectionStart } = label.input;
  const range = draft.range;
  delete draft.range;
  // A native Undo or Redo may group several input events. Reuse the
  // original ranges, since typing the same text back can change its style.
  const redo = inputType === "historyRedo";
  if (redo || inputType === "historyUndo") {
    const from = redo ? draft.redo : draft.steps, to = redo ? draft.steps : draft.redo;
    let result = draft.value, match;
    for (let i = from.length - 1; i >= 0; i--) {
      const { change: { start, end, text }, removed } = from[i];
      result = result.slice(0, start) + (redo ? text : removed) + result.slice(redo ? end : start + text.length);
      if (result === value) {
        // An intermediate string can equal the original. Prefer the
        // boundary whose selection the browser actually restored.
        match ??= i;
        const span = redo ? from[i].after : from[i].before;
        if (span?.start === selectionStart && span.end === label.input.selectionEnd) {
          match = i;
          break;
        }
      }
    }
    if (match !== undefined) {
      to.push(...from.splice(match).reverse());
      draft.value = value;
      return;
    }
  }
  if (value === draft.value) return;
  const change = labelChange(draft.value, value, selectionStart, range);
  draft.steps.push({ change, removed: draft.value.slice(change.start, change.end),
    before: range && { start: range.start, end: range.end }, after: { start: selectionStart, end: label.input.selectionEnd } });
  draft.value = value;
  draft.redo.length = 0;
}

function labelChanges(label, value) {
  if (!label.rich) return;
  const { steps, value: prior } = label.rich;
  const changes = steps.map(step => step.change);
  // A composing range is transient until compositionend.
  if (prior !== value) changes.push(labelChange(prior, value, label.input.selectionStart, label.preedit));
  return changes.length ? changes : undefined;
}

// Tab must decide synchronously whether to let the browser move focus.
// Use the same paragraph edits as the worker for lines still in the draft.
function inLabelList(label, paragraphs) {
  if (label.pendingList || label.point?.edits.some(edit => ["numbers", "bullets", "listType"].includes(edit.toggle))) return true;
  if (!paragraphs) return false;
  if (!label.changed || label.point) return true;
  const { value, selectionStart: start, selectionEnd: end } = label.input;
  let text = label.text;
  const changes = labelChanges(label, value) ?? (value === text ? [] : [{ start: 0, end: text.length, text: value }]);
  for (const change of changes) {
    if (text.slice(change.start, change.end) === change.text) continue;
    paragraphs = paragraphStylesAfterEdit(paragraphs, text, change.start, change.end, change.text);
    text = text.slice(0, change.start) + change.text + text.slice(change.end);
  }
  return touchesList(paragraphs, value, start, end);
}

function touchesList(paragraphs, value, start, end) {
  if (!paragraphs) return false;
  const first = paragraphIndexAt(value, start);
  const last = end > start ? paragraphIndexAt(value, end - 1) : first;
  return paragraphs.slice(first, last + 1).some(style => style.listType !== "NONE");
}

function labelIntent(label, text) {
  const changes = labelChanges(label, text);
  if (changes) return { kind: "editText", id: label.id, text, changes };
  if (text !== label.text) return { kind: "replaceText", id: label.id, start: 0, end: label.text.length, text };
}

function rebaseChecklistPresses(label, intent) {
  const ticks = label.ticks?.map(press => press.tick).filter(tick => tick?.id === label.id);
  if (!ticks?.length) return;
  let value = label.text;
  for (const { start, end, text } of intent.changes ?? [intent]) {
    if (value.slice(start, end) === text) continue;
    value = value.slice(0, start) + text + value.slice(end);
    for (const tick of ticks) {
      const offset = tick.start;
      if (offset === null) continue;
      // Follow the displayed item across an insertion at its start. If
      // the preceding newline was deleted, its checkbox no longer exists.
      if (offset === start && start === end) tick.start += text.lastIndexOf("\n") + 1;
      else if (offset > end) tick.start += text.length - (end - start);
      else if (offset > start) tick.start = null;
      tick.end = tick.start;
    }
  }
}

function resetMinimap(pane) {
  const menu = pane.section.querySelector(".map-menu:popover-open");
  if (menu) menu.hidePopover();
  clearTimeout(pane.overview?.timer);
  pane.overview = null;
}

// Keep the CSS clear in the same sRGB preview as covered pixels. Use
// the original document color for mixing, including translucent edges.
function previewPage(pane, color) {
  if (pane.previewPage?.color !== color) {
    const pixel = document.createElement("canvas");
    pixel.width = pixel.height = 1;
    const ctx = pixel.getContext("2d");
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, 1, 1);
    const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
    pane.previewPage = { color, css: `rgb(${r}, ${g}, ${b})` };
  }
  return pane.previewPage.css;
}

// Reuse the page rasters, including their overflow, without selection chrome.
function drawMinimap(pane, rows, images, content, view, width, height, color, wide, page, repaint) {
  const { map } = pane;
  const size = minimapSize(content);
  // Stay inside the editing surface, clear of pane controls and rulers.
  if (size.width + 32 > width || size.height + 32 > height) {
    map.hidden = true;
    resetMinimap(pane);
    return;
  }
  const viewport = viewportBounds(view, width, height);
  if (pane.overview?.page !== page) resetMinimap(pane);
  const overview = pane.overview ??= { page };
  const last = overview.viewport;
  if (last && (last.minX !== viewport.minX || last.minY !== viewport.minY ||
      last.maxX !== viewport.maxX || last.maxY !== viewport.maxY)) {
    clearTimeout(overview.timer);
    overview.timer = setTimeout(() => {
      overview.timer = null;
      repaint();
    }, 400);
  }
  overview.viewport = viewport;
  const world = overview.world = overview.grab ? overview.world
    : minimapWorld(content, viewport, overview.world, !overview.timer);
  const fit = overview.fit = fitMinimap(world, size);
  const box = boundsOnMinimap(fit, viewport);
  map.style.width = size.width + "px";
  map.style.height = size.height + "px";
  map.style.backgroundColor = wide && color ? previewPage(pane, color) : color;
  const marker = map.lastElementChild;
  marker.style.width = box.width + "px";
  marker.style.height = box.height + "px";
  marker.style.transform = `translate(${box.x}px,${box.y}px)`;
  const canvas = map.firstElementChild;
  const ratio = devicePixelRatio;
  canvas.width = Math.round(size.width * ratio);
  canvas.height = Math.round(size.height * ratio);
  const ctx = canvas.getContext("2d");
  ctx.setTransform(fit.scale * ratio, 0, 0, fit.scale * ratio, fit.offsetX * ratio, fit.offsetY * ratio);
  ctx.imageSmoothingQuality = "high";
  if (color && wide) {
    const layers = [];
    for (const row of rows) {
      const image = images.get(row.id);
      if (image) layers.push({ bitmap: image.bitmap, x: row.x + image.dx, y: row.y + image.dy,
        blendMode: row.p3Blend });
    }
    drawWideLayers(ctx, layers, color);
    return;
  }
  paintBackdrop(ctx, rows, color);
  for (const row of rows) {
    const raster = images.get(row.id);
    if (raster) drawRaster(ctx, row, raster.bitmap, row.x + raster.dx, row.y + raster.dy);
  }
}

// Bound the P3 intermediate and its coverage mask even on a Retina board.
// Work in device pixels so adjoining patches sample identical world positions.
function drawWideLayers(ctx, layers, color) {
  const { a, e, f } = ctx.getTransform();
  const width = Math.min(512, ctx.canvas.width), height = Math.min(512, ctx.canvas.height);
  if (!width || !height || !layers.length) return;
  const surface = space => {
    const c = document.createElement("canvas");
    c.width = width;
    c.height = height;
    const g = c.getContext("2d", { colorSpace: space, willReadFrequently: space === "srgb" });
    g.imageSmoothingEnabled = ctx.imageSmoothingEnabled;
    g.imageSmoothingQuality = ctx.imageSmoothingQuality;
    return g;
  };
  const wide = surface("display-p3"), mask = surface("srgb");
  wide.fillStyle = color;
  ctx.save();
  try {
    ctx.resetTransform();
    for (let top = 0; top < ctx.canvas.height; top += height) {
      for (let left = 0; left < ctx.canvas.width; left += width) {
        let started = false;
        for (const layer of layers) {
          const { bitmap, x, y } = layer;
          if (x * a + e >= left + width || y * a + f >= top + height ||
              (x + bitmap.width) * a + e <= left || (y + bitmap.height) * a + f <= top) continue;
          if (!started) {
            started = true;
            wide.resetTransform();
            wide.fillRect(0, 0, width, height);
            mask.resetTransform();
            mask.clearRect(0, 0, width, height);
            wide.setTransform(a, 0, 0, a, e - left, f - top);
            mask.setTransform(wide.getTransform());
          }
          mask.drawImage(bitmap, x, y);
          drawRaster(wide, layer, bitmap, x, y);
        }
        if (!started) continue;
        // The mixed result already includes partial coverage against the page.
        const coverage = mask.getImageData(0, 0, width, height);
        for (let i = 3; i < coverage.data.length; i += 4)
          if (coverage.data[i]) coverage.data[i] = 255;
        mask.putImageData(coverage, 0, 0);
        mask.resetTransform();
        mask.globalCompositeOperation = "source-in";
        mask.drawImage(wide.canvas, 0, 0);
        mask.globalCompositeOperation = "source-over";
        ctx.drawImage(mask.canvas, left, top);
      }
    }
  } finally {
    ctx.restore();
  }
}

function parentOf(rows, id) {
  for (const row of rows) {
    if (row.picked?.some(child => child.id === id)) return row;
    const children = row.parts ?? row.contents;
    if (!children) continue;
    if (children.some(child => child.id === id)) return row;
    const parent = parentOf(children, id);
    if (parent) return parent;
  }
}

function findLayer(rows, id) {
  for (const row of rows) {
    if (row.id === id) return row;
    if (!row.parts && !row.contents && !row.picked) continue;
    const child = layerRows(row).find(layer => layer.id === id);
    if (child) return child;
  }
}

function pointInSlideStage(slide, x, y) {
  const box = slide.bounds;
  return x >= box.x && x <= box.x + box.width && y >= box.y && y <= box.y + box.height;
}

function nestedMoveParent(rows, hit, ids) {
  if (!hit?.nested || !hit.positionable || !ids.includes(hit.id)) return;
  const parent = parentOf(rows, hit.id);
  const siblings = parent?.parts ?? parent?.contents;
  if (siblings && ids.every(id => siblings.some(row => row.id === id && (row.positionable || row.locked))))
    return parent;
}

const paddingPairs = new Map([
  ["paddingHorizontal", ["paddingLeft", "paddingRight"]],
  ["paddingVertical", ["paddingTop", "paddingBottom"]],
]);

const gridGapAxes = new Map([["gridColumnGap", "HORIZONTAL"], ["gridRowGap", "VERTICAL"]]);
const gridTrackFields = ["gridTemplateColumns", "gridTemplateRows"];
const gridTrackModes = ["FR", "FIXED", "AUTO"];
const layoutModes = ["NONE", "VERTICAL", "HORIZONTAL", "GRID"];
const sizingFields = ["widthSizing", "heightSizing"];
const sizeLimits = new Map([
  ["minWidth", { axis: "width", labels: minWidthLabels }],
  ["maxWidth", { axis: "width", labels: maxWidthLabels }],
  ["minHeight", { axis: "height", labels: minHeightLabels }],
  ["maxHeight", { axis: "height", labels: maxHeightLabels }],
]);
const canSetLayoutSizing = (row, value) =>
  value === "FIXED" || (value === "HUG" && row.canHug) || (value === "FILL" && row.canFill) ||
  (sizeLimits.has(value) && row[value] !== undefined);

function currentSizeLimit(row, field) {
  const { axis } = sizeLimits.get(field);
  const value = Math.round(row[axis]);
  // FIG reads a zero minimum as absent, but preserves a zero maximum.
  if (value >= (field.startsWith("min") ? 1 : 0) && value <= 1000000) return value;
}

function sizeLimitIntent(row, field, action) {
  if (row?.[field] == null) return;
  const value = action === "remove" ? null : currentSizeLimit(row, field);
  if (value !== undefined && value !== row[field]) return { kind: "layout", id: row.id, field, value };
}

const flexPositions = ["MIN", "CENTER", "MAX"];

function flexAlignmentValue(row, index) {
  const vertical = row.layoutMode === "VERTICAL";
  const x = flexPositions[index % 3], y = flexPositions[Math.floor(index / 3)];
  return { primary: vertical ? y : x, counter: vertical ? x : y };
}

function flexAlignmentIntent(row, action) {
  if (row?.id !== action.id || !row.primaryAxisAlign) return;
  if (action.auto && (row.layoutWrap === "WRAP" || !flexPositions.includes(row.counterAxisAlign))) return;
  const automatic = row.layoutWrap !== "WRAP" && row.primaryAxisAlign === "SPACE_BETWEEN";
  const value = action.auto
    ? { primary: automatic ? "MIN" : "SPACE_BETWEEN", counter: row.counterAxisAlign }
    : flexAlignmentValue(row, action.index);
  if (automatic && !action.auto) value.primary = "SPACE_BETWEEN";
  if (value.primary !== row.primaryAxisAlign || value.counter !== row.counterAxisAlign)
    return { kind: "layout", id: row.id, field: "alignment", value };
}

function layoutFieldValue(row, field) {
  const pair = paddingPairs.get(field);
  if (!pair) return row?.[field];
  const [first, second] = pair;
  if (row?.[first] === row?.[second]) return row?.[first];
}

// A canvas press resolves its target before blur submits the layout edit.
// Use the same trial as the visible raster, keeping the committed rows intact.
function sizeLimitPreviewRow(row, previewBoxes) {
  const boxes = new Map(previewBoxes.map(box => [box.id, box]));
  const contents = row.contents?.map(child => {
    const box = boxes.get(child.id);
    if (!box) return child;
    const { width, height } = box;
    return { ...child, ...box,
      outline: child.outline && { ...child.outline, width, height },
      hoverOutline: child.hoverOutline && { ...child.hoverOutline, width, height } };
  });
  return { ...row, ...boxes.get(row.id), contents, childrenInside: false };
}

function layerRows(row) {
  // Selected frames in a closed section have no part of their own.
  const children = [...(row.parts ?? row.contents ?? []), ...(row.picked ?? [])];
  return [row, ...children.flatMap(layerRows)];
}

// Resolve peer selections once per page snapshot, not once per pointer sample.
const roomLayers = new WeakMap();
function roomLayerIndex(rows) {
  let layers = roomLayers.get(rows);
  if (!layers) {
    layers = new Map();
    for (const root of rows) {
      if (root.hidden) continue;
      for (const row of layerRows(root)) {
        if (!row.hidden) layers.set(row.id, row);
      }
    }
    roomLayers.set(rows, layers);
  }
  return layers;
}

function layerTree(rows, pageId, collapsed) {
  const items = [];
  const walk = (list, parentId, depth) => {
    list.forEach((row, index) => {
      const children = row.parts ?? row.contents;
      const hasChildren = !!children?.length, closed = collapsed.has(row.id);
      items.push({ row, parentId, index, depth, hasChildren, collapsed: closed });
      if (hasChildren && !closed) walk(children, row.id, depth + 1);
    });
  };
  walk(rows, pageId, 0);
  return items;
}

function rectangleDrawParent(frames, point) {
  for (let i = (frames?.length ?? 0) - 1; i >= 0; i--) {
    const frame = frames[i];
    const transform = new DOMMatrix(frame.transform), toLocal = transform.inverse();
    const { x, y } = toLocal.transformPoint(point);
    const inside = x >= 0 && y >= 0 && x <= frame.width && y <= frame.height;
    if (frame.clip && !inside) continue;
    const child = rectangleDrawParent(frame.children, point);
    if (child) return child;
    if (inside && frame.id) return { id: frame.id, transform, toLocal };
  }
}

// Page guides apply to the whole moving selection.
// Rows with rotation already carry their world box.
function moveSnap(drag, page, zoom, dx, dy, pixelGrid) {
  const ids = drag.group ?? new Set([drag.id]);
  const boxes = [], targets = [];
  const parent = drag.snapParent && findLayer(page.rows, drag.snapParent);
  const siblings = drag.snapParent ? parent?.parts ?? parent?.contents ?? [] : page.rows;
  for (const row of siblings) {
    if (!ids.has(row.id) && (row.hidden || drag.selected?.has(row.id))) continue;
    const origin = !drag.group && row.id === drag.id ? drag.origin : row;
    const box = row.bounds ?? row;
    const node = { id: row.id, x: box.x, y: box.y, width: box.width, height: box.height,
      rotation: 0, skew: 0, flipX: false, flipY: false };
    if (ids.has(row.id)) {
      if (drag.duplicate) targets.push({ ...node });
      node.x += origin.x - row.x + dx + positionOffset(row, drag.position, "x");
      node.y += origin.y - row.y + dy + positionOffset(row, drag.position, "y");
      boxes.push(node);
    } else targets.push(node);
  }
  const bounds = computeSelectionBounds(boxes);
  if (!bounds) return;
  const editor = { state: {
    zoom, documentKind: page.documentKind ?? "design", canvasView: { id: "edit" },
    hostRestrictions: { tools: null, readOnly: false },
    snappingPreferences: { objects: true, pixelGrid },
  } };
  const guides = (page.guides ?? []).map(({ axis, position }) =>
    ({ kind: "canvas-guide", axis, position, from: -1e6, to: 1e6 }));
  return resolveObjectPixelSnap(drag.duplicate ? new Set() : ids, bounds, targets, editor, guides);
}

const selectionColor = "#3b82f5";

function releaseTiles(pane) {
  if (!pane.tiles) return;
  for (const tile of pane.tiles.values()) tile.close();
  delete pane.tiles;
}

// Unit-scale, pixel-aligned scenes only. The worker replaces the snapshot
// on every projection. Keep at most twelve visible 512px tiles per pane.
function paintTiles(pane, ctx, snapshot, rows, images, moving, selection, wide, color) {
  const { a, e, f } = ctx.getTransform();
  if (a !== 1 || !Number.isInteger(e) || !Number.isInteger(f) || rows.length < 64 ||
      moving?.group || moving?.id != null || selection.length || typeof OffscreenCanvas === "undefined")
    return false;
  const size = tileWorldSize(1);
  const x0 = Math.floor(-e / size), y0 = Math.floor(-f / size);
  const x1 = Math.ceil((ctx.canvas.width - e) / size), y1 = Math.ceil((ctx.canvas.height - f) / size);
  if ((x1 - x0) * (y1 - y0) > 12 || !Number.isSafeInteger(x0) || !Number.isSafeInteger(y0) ||
      !Number.isSafeInteger(x1) || !Number.isSafeInteger(y1)) return false;
  const visible = new Map();
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) visible.set(x + "," + y, [x * size, y * size]);
  }
  const tiles = pane.tiles ??= new Map();
  for (const [key, image] of tiles) {
    if (!visible.has(key)) {
      image.close();
      tiles.delete(key);
    }
  }
  // Stage all tiles before presenting any. Fall back to direct painting
  // if the browser cannot supply a transparent offscreen surface.
  try {
    let surface;
    for (const [key, [x, y]] of visible) {
      if (tiles.has(key)) continue;
      surface ??= new OffscreenCanvas(size, size);
      const tile = surface.getContext("2d");
      tile.setTransform(1, 0, 0, 1, -x, -y);
      paintBackdrop(tile, rows, ctx.canvas.style.backgroundColor);
      drawScene(tile, snapshot, rows, images, null, [], color, wide);
      if (tile.isContextLost?.()) {
        releaseTiles(pane);
        return false;
      }
      tiles.set(key, surface.transferToImageBitmap());
    }
  } catch {
    releaseTiles(pane);
    return false;
  }
  for (const [key, [x, y]] of visible) ctx.drawImage(tiles.get(key), x, y);
  return true;
}

// Collect overlay placements alongside the bitmaps so a later sibling
// cannot cover the outline of an earlier selection.
function drawScene(ctx, snapshot, rows, images, moving, selection, color, wide, draft) {
  const layers = color && wide ? [] : null;
  // The pane camera is a positive uniform scale and translation.
  // Cull the exported ink, including overflow, independently of overlays.
  const { a, e, f } = ctx.getTransform();
  const left = -e / a, top = -f / a;
  const right = (ctx.canvas.width - e) / a, bottom = (ctx.canvas.height - f) / a;
  const outlines = [];
  const candidates = sceneCandidates(snapshot, rows, images, moving, selection,
    left, top, right, bottom, tileWorldSize(exactTileLevel(a)));
  const draw = (row, raster, x, y) => {
    if (!raster) return;
    const { bitmap, dx, dy } = raster;
    const u = x + dx, v = y + dy;
    if (u < right && v < bottom && u + bitmap.width > left && v + bitmap.height > top) {
      if (layers) layers.push({ bitmap, x: u, y: v, blendMode: row.p3Blend });
      else drawRaster(ctx, row, bitmap, u, v);
    }
  };
  const placement = row => moving?.group?.has(row.id)
    ? { x: row.x + (moving.dx ?? 0) + positionOffset(row, moving.position, "x"),
        y: row.y + (moving.dy ?? 0) + positionOffset(row, moving.position, "y") }
    : moving?.id === row.id ? moving : row;
  let copy;
  for (const row of candidates) {
    const { x, y } = placement(row);
    const raster = draft?.ready && (draft.rasterId ?? draft.id) === row.id ? draft.raster : images.get(row.id);
    if (moving?.duplicate && moving.id === row.id && (x !== row.x || y !== row.y)) {
      draw(row, raster, row.x, row.y);
      copy = { row, raster, x, y };
    } else draw(row, raster, x, y);
    if (selection.includes(row.id)) {
      const box = draft?.ready && draft.id === row.id && draft.box;
      const resized = box && (box.width !== row.width || box.height !== row.height);
      outlines.push({ x, y, row: resized ? { ...row, sizeAnchor: null, bounds: null, ...box } : row });
    }
    if (selection.length && (row.parts || row.contents || row.picked)) {
      for (const child of layerRows(row).slice(1)) {
        if (!child.hidden && selection.includes(child.id)) {
          const { x, y } = placement(child);
          outlines.push({ x, y, row: child });
        }
      }
    }
  }
  if (copy) draw(copy.row, copy.raster, copy.x, copy.y);
  if (layers) drawWideLayers(ctx, layers, color);
  return outlines;
}

function drawLetterPath(ctx, { box, points, closed, start }, scale) {
  ctx.save();
  ctx.globalAlpha = 0.6;
  ctx.setLineDash([4 / scale, 4 / scale]);
  ctx.strokeRect(box.x, box.y, box.width, box.height);
  ctx.restore();
  ctx.beginPath();
  ctx.moveTo(points[0].x, points[0].y);
  for (let i = 1; i < points.length; i++) ctx.lineTo(points[i].x, points[i].y);
  if (closed) ctx.closePath();
  const cx = box.x + box.width / 2, cy = box.y + box.height / 2, arm = 6 / scale;
  ctx.moveTo(cx - arm, cy);
  ctx.lineTo(cx + arm, cy);
  ctx.moveTo(cx, cy - arm);
  ctx.lineTo(cx, cy + arm);
  ctx.stroke();
  ctx.fillStyle = "white";
  ctx.fillRect(start.x - arm / 2, start.y - arm / 2, arm, arm);
  ctx.strokeRect(start.x - arm / 2, start.y - arm / 2, arm, arm);
}

function polygonPath(x, y, node) {
  const path = new Path2D();
  polygonVertices(node).forEach((point, index) => {
    if (index === 0) path.moveTo(x + point.x, y + point.y);
    else path.lineTo(x + point.x, y + point.y);
  });
  path.closePath();
  return path;
}

function strokeLine(ctx, x, y, endX, endY) {
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(endX, endY);
  ctx.stroke();
}

function startNumberScrub(field, event) {
  field.setPointerCapture(event.pointerId);
  return { pointer: event.pointerId, start: event.clientX, last: event.clientX, distance: 0 };
}

// NumberField counts horizontal CSS pixels, excluding samples inside the initial dead zone.
function scrubSteps(drag, x) {
  const dx = x - drag.last;
  drag.last = x;
  if (!drag.moved && Math.abs(x - drag.start) <= 2) return;
  drag.moved = true;
  drag.distance += dx;
  return Math.round(drag.distance);
}

const canvasSpacingTickHalf = 12;
const paddingPriorityTickReach = 8;
const paddingPriorityBandReach = 20;
const gapRegionReach = 12;
const paddingHitOrder = ["paddingTop", "paddingBottom", "paddingLeft", "paddingRight"];

function canvasSpacingMarks(row) {
  return [...(row.canvasGaps ?? []), ...(row.canvasPadding ?? [])];
}

// Vue resolves overlapping gap regions in flow order before padding.
// Keep the narrower tick targets for scrubbing and single clicks.
function spacingEditorMark(row, x, y, mark) {
  return row.canvasGaps?.find(({ field, horizontal, rect }) => {
    if (field !== "itemSpacing") return false;
    const dx = horizontal ? gapRegionReach : 0;
    const dy = horizontal ? 0 : gapRegionReach;
    return x >= rect.x - dx && x <= rect.x + rect.width + dx &&
      y >= rect.y - dy && y <= rect.y + rect.height + dy;
  }) ?? mark;
}

function hitCanvasSpacing(row, x, y, scale) {
  const hits = ({ rect, tick, horizontal }) =>
    x >= rect.x && x <= rect.x + rect.width && y >= rect.y && y <= rect.y + rect.height &&
    Math.abs(x - tick.x) * scale <= (horizontal ? 8 : canvasSpacingTickHalf) &&
    Math.abs(y - tick.y) * scale <= (horizontal ? canvasSpacingTickHalf : 8);
  const gap = row.canvasGaps?.find(hits);
  if (gap) return gap;
  const padding = row.canvasPadding?.filter(hits) ?? [];
  if (padding.length < 2) return padding[0];
  padding.sort((a, b) => paddingHitOrder.indexOf(a.field) - paddingHitOrder.indexOf(b.field));
  const near = tick => Math.abs(x - tick.x) <= paddingPriorityTickReach && Math.abs(y - tick.y) <= paddingPriorityTickReach;
  return padding.find(({ horizontal, direction, rect, tick }) => {
    const distance = horizontal ? (direction > 0 ? x : row.width - x) : (direction > 0 ? y : row.height - y);
    const depth = horizontal ? rect.width : rect.height;
    return near(tick) || distance <= Math.min(depth, paddingPriorityBandReach);
  }) ?? padding[0];
}

function drawCanvasSpacing(ctx, row, marks, tick, value, scale) {
  ctx.save();
  ctx.strokeStyle = "#ff52ad";
  ctx.lineWidth = 1.5 / scale;
  for (const mark of marks) {
    const { horizontal } = mark;
    const x = row.x + mark.tick.x, y = row.y + mark.tick.y;
    const half = Math.min(canvasSpacingTickHalf / scale, (horizontal ? mark.rect.height : mark.rect.width) / 2);
    if (horizontal) strokeLine(ctx, x, y - half, x, y + half);
    else strokeLine(ctx, x - half, y, x + half, y);
  }
  if (tick) {
    const x = row.x + tick.x + 18 / scale, y = row.y + tick.y - 18 / scale;
    const text = String(Math.round(value));
    ctx.font = `${11 / scale}px system-ui`;
    const width = ctx.measureText(text).width + 9 / scale;
    ctx.fillStyle = "#e245af";
    ctx.beginPath();
    ctx.roundRect(x - width / 2, y - 8.25 / scale, width, 16.5 / scale, 2.5 / scale);
    ctx.fill();
    ctx.fillStyle = "white";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, x, y);
  }
  ctx.restore();
}

function flowPlacement(parent, source, dx, dy, x, y) {
  const horizontal = parent.layoutMode === "HORIZONTAL";
  const direction = horizontal && parent.layoutRTL ? -1 : 1;
  const axis = horizontal ? "x" : "y", cross = horizontal ? "y" : "x";
  const size = horizontal ? "width" : "height", crossSize = horizontal ? "height" : "width";
  const gap = parent.itemSpacing;
  const rest = parent.contents.filter(row => row !== source);
  const wrapped = parent.layoutWrap === "WRAP";
  // Core counts hidden children in wrapped cursor placement, not in unwrapped flow slots.
  const siblings = rest.filter(row => !row.absolute && (wrapped || !row.hidden));
  if (!siblings.length) return;
  let line = siblings, slot, length, start, value;
  if (wrapped) {
    const lines = [];
    for (const row of siblings) {
      const last = lines.at(-1), from = row[cross], to = from + row[crossSize];
      if (last && from < last.end) {
        last.rows.push(row);
        last.start = Math.min(last.start, from);
        last.end = Math.max(last.end, to);
      } else lines.push({ rows: [row], start: from, end: to });
    }
    const cursor = horizontal ? x : y, crossCursor = horizontal ? y : x;
    const target = lines.find((line, i) => i === lines.length - 1 ||
      crossCursor < (line.end + lines[i + 1].start) / 2);
    line = target.rows;
    start = target.start;
    length = target.end - start;
    slot = line.findIndex(row => direction * (cursor - row[axis] - row[size] / 2) < 0);
    if (slot < 0) slot = line.length;
    const next = siblings[siblings.indexOf(line[0]) + slot];
    value = next ? rest.indexOf(next) : rest.length;
  } else {
    const home = parent.contents.slice(0, source.childOrderIndex).filter(row => !row.absolute && !row.hidden).length;
    const delta = direction * (horizontal ? dx : dy);
    let passed = 0;
    slot = home;
    while (delta > 0 && slot < siblings.length && delta > passed + gap + siblings[slot][size] / 2)
      passed += gap + siblings[slot++][size];
    while (delta < 0 && slot > 0 && -delta > passed + gap + siblings[slot - 1][size] / 2)
      passed += gap + siblings[--slot][size];
    if (slot === home) return;
    value = slot < siblings.length ? rest.indexOf(siblings[slot]) : rest.indexOf(siblings.at(-1)) + 1;
    const inset = horizontal ? parent.paddingTop : parent.paddingLeft;
    start = parent[cross] + inset;
    length = parent[crossSize] - inset - (horizontal ? parent.paddingBottom : parent.paddingRight);
  }
  if (value === source.childOrderIndex) return;
  const leading = row => row[axis] + (direction === -1 ? row[size] : 0);
  const trailing = row => row[axis] + (direction === 1 ? row[size] : 0);
  const position = slot === 0 ? leading(line[0]) - direction * gap / 2
    : slot === line.length ? trailing(line.at(-1)) + direction * gap / 2
      : (trailing(line[slot - 1]) + leading(line[slot])) / 2;
  return { value, horizontal, position, start, length };
}

const booleanOperations = new Map([
  ["booleanUnion", "UNION"], ["booleanSubtract", "SUBTRACT"],
  ["booleanIntersect", "INTERSECT"], ["booleanExclude", "EXCLUDE"],
]);
const propertyPanels = [
  { key: "visibility", field: "VISIBLE", type: "BOOLEAN" },
  { key: "text", field: "TEXT", type: "TEXT" },
  { key: "instance-swap", field: "INSTANCE_SWAP", type: "INSTANCE_SWAP" },
];
const componentCommands = new Set(["componentCreate", "componentSetCreate", "instanceCreate", "instanceReset", "instanceDetach"]);

function openVectorOutline({ vertices, segments }) {
  const path = new Path2D();
  for (const { start, end, tangentStart: a, tangentEnd: b } of segments) {
    const from = vertices[start], to = vertices[end];
    path.moveTo(from.x, from.y);
    path.bezierCurveTo(from.x + a.x, from.y + a.y, to.x + b.x, to.y + b.y, to.x, to.y);
  }
  return path;
}

function drawVectorDraft(ctx, draft, ratio) {
  const { points, cursor, straight, pressView: { left, top, scale } } = draft;
  const first = points[0], last = points.at(-1);
  ctx.save();
  ctx.setTransform(scale * ratio, 0, 0, scale * ratio, left * ratio, top * ratio);
  ctx.strokeStyle = ctx.fillStyle = selectionColor;
  ctx.lineWidth = 1 / scale;
  if (draft.path) {
    const { vertices, endpoints } = draft.path;
    ctx.stroke(openVectorOutline(draft.path));
    const from = vertices[draft.endpoint];
    if (from && cursor) {
      const tangent = draft.tangent;
      ctx.beginPath();
      ctx.moveTo(from.x, from.y);
      if (tangent) ctx.bezierCurveTo(from.x, from.y, cursor.x - tangent.dx, cursor.y - tangent.dy, cursor.x, cursor.y);
      else ctx.lineTo(cursor.x, cursor.y);
      ctx.stroke();
    }
    for (const { x, y } of endpoints) {
      ctx.beginPath();
      ctx.arc(x, y, 3 / scale, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    return;
  }
  ctx.beginPath();
  ctx.moveTo(first.x, first.y);
  if (straight) {
    if (Math.abs(last.x - first.x) >= Math.abs(last.y - first.y)) ctx.lineTo(last.x, first.y);
    else ctx.lineTo(first.x, last.y);
  } else {
    for (let i = 1; i < points.length; i++) {
      const previous = points[i - 1], point = points[i];
      const a = previous.tangent, b = point.tangent;
      if (a || b) {
        ctx.bezierCurveTo(previous.x + (a?.dx ?? 0), previous.y + (a?.dy ?? 0),
          point.x - (b?.dx ?? 0), point.y - (b?.dy ?? 0), point.x, point.y);
      } else ctx.lineTo(point.x, point.y);
    }
  }
  ctx.stroke();
  if (draft.tool === "PEN") {
    if (cursor) strokeLine(ctx, last.x, last.y, cursor.x, cursor.y);
    const dot = (x, y, radius) => {
      ctx.beginPath();
      ctx.arc(x, y, radius / scale, 0, Math.PI * 2);
      ctx.fill();
    };
    for (const { x, y, tangent } of points) {
      if (tangent) {
        const { dx, dy } = tangent;
        strokeLine(ctx, x - dx, y - dy, x + dx, y + dy);
        dot(x - dx, y - dy, 2);
        dot(x + dx, y + dy, 2);
      }
      dot(x, y, 3);
    }
  }
  ctx.restore();
}

function drawSelectionOutlines(ctx, outlines, scale, single) {
  if (!outlines.length) return;
  ctx.save();
  // Default OpenPencil accent, one screen pixel regardless of zoom.
  ctx.lineWidth = 1 / scale;
  ctx.strokeStyle = selectionColor;
  for (const { x, y, row } of outlines) {
    ctx.save();
    ctx.translate(x, y);
    if (row.axes) ctx.transform(...row.axes);
    if (single && row.letterPath) drawLetterPath(ctx, row.letterPath, scale);
    else if (row.outline?.type === "LINE") strokeLine(ctx, 0, 0, row.width, 0);
    else ctx.strokeRect(0, 0, row.width, row.height);
    ctx.restore();
  }
  ctx.restore();
}

const resizeHandles = [
  ["nw", 0, 0], ["n", 0.5, 0], ["ne", 1, 0], ["e", 1, 0.5],
  ["se", 1, 1], ["s", 0.5, 1], ["sw", 0, 1], ["w", 0, 0.5],
];
const resizeReach = 7.5;

function drawResizeHandles(ctx, box, scale) {
  if (!hasTransformHandles(box.width * scale, box.height * scale)) return;
  const unit = 1 / scale;
  for (const [, fx, fy] of resizeHandles) {
    const x = box.x + fx * box.width, y = box.y + fy * box.height;
    ctx.fillStyle = selectionColor;
    ctx.fillRect(x - 4 * unit, y - 4 * unit, 8 * unit, 8 * unit);
    ctx.fillStyle = "white";
    ctx.fillRect(x - 3 * unit, y - 3 * unit, 6 * unit, 6 * unit);
  }
}

function hitResizeHandle(row, pane, offsetX, offsetY) {
  const { width, height } = row;
  const { left, top, scale } = pane;
  if (!hasTransformHandles(width * scale, height * scale)) return;
  let closest, distance = resizeReach;
  for (const [handle, fx, fy] of resizeHandles) {
    const next = Math.hypot(offsetX - left - (row.x + fx * width) * scale,
      offsetY - top - (row.y + fy * height) * scale);
    if (next <= distance) {
      closest = handle;
      distance = next;
    }
  }
  return closest;
}

function resizeBounds({ row, handle }, dx, dy, shift) {
  const west = handle.includes("w"), north = handle.includes("n");
  const across = west || handle.includes("e"), down = north || handle.includes("s");
  let width = row.width + (across ? (west ? -dx : dx) : 0);
  let height = row.height + (down ? (north ? -dy : dy) : 0);
  const aspect = row.resizeAspect ?? (shift ? row.width / row.height : null);
  if (aspect) {
    const sign = value => Math.sign(value || 1);
    if (!down || (across && Math.abs(width) >= Math.abs(height) * aspect)) {
      width = sign(width) * Math.max(Math.abs(width), 1, aspect);
      height = (down ? sign(height) : 1) * Math.abs(width) / aspect;
    } else {
      height = sign(height) * Math.max(Math.abs(height), 1, 1 / aspect);
      width = (across ? sign(width) : 1) * Math.abs(height) * aspect;
    }
  }
  const x = west ? row.x + row.width - width : across ? row.x : row.x + (row.width - width) / 2;
  const y = north ? row.y + row.height - height : down ? row.y : row.y + (row.height - height) / 2;
  return { x: x + Math.min(0, width), y: y + Math.min(0, height),
    width: Math.max(1, Math.abs(width)), height: Math.max(1, Math.abs(height)) };
}

const resizeCursor = handle => ({ n: "ns", s: "ns", e: "ew", w: "ew",
  nw: "nwse", se: "nwse", ne: "nesw", sw: "nesw" })[handle] + "-resize";

// The size label follows the selected layer but keeps its screen dimensions.
function drawSelectionSize(ctx, outlines, zoom, ratio) {
  if (!outlines.length) return;
  const single = outlines.length === 1 ? outlines[0].row : null;
  // Multi-selection uses the enclosing world box, including the live
  // movement of each row and the transformed extents of rotated layers.
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  for (const { x, y, row } of outlines) {
    const box = row.bounds ?? row;
    const ox = x + (box.x - row.x), oy = y + (box.y - row.y);
    left = Math.min(left, ox);
    top = Math.min(top, oy);
    right = Math.max(right, ox + box.width);
    bottom = Math.max(bottom, oy + box.height);
  }
  const w = single ? single.width : right - left, h = single ? single.height : bottom - top;
  if (!hasTransformHandles(w * zoom, h * zoom)) return;
  const text = panelNumber(w) + " × " + panelNumber(h);
  ctx.save();
  const anchor = single?.sizeAnchor;
  if (anchor) ctx.translate(outlines[0].x + anchor[0], outlines[0].y + anchor[1]);
  else ctx.translate((left + right) / 2, bottom);
  const angle = (anchor?.[2] ?? 0) * Math.PI / 180;
  // labelScreenMatrix snaps upright anchors in CSS pixels, before DPR.
  const { e, f } = ctx.getTransform();
  if (single && Math.abs(Math.sin(angle)) < 1e-9)
    ctx.setTransform(ratio, 0, 0, ratio, Math.round(e / ratio) * ratio, Math.round(f / ratio) * ratio);
  else ctx.scale(1 / zoom, 1 / zoom);
  if (angle) ctx.rotate(angle);
  ctx.direction = "ltr";
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.font = SIZE_FONT_SIZE + "px system-ui";
  const width = ctx.measureText(text).width + 2 * SIZE_PILL_PADDING_X;
  ctx.fillStyle = selectionColor;
  ctx.beginPath();
  ctx.roundRect(-width / 2, SIZE_PILL_PADDING_Y, width, SIZE_PILL_HEIGHT, SIZE_PILL_RADIUS);
  ctx.fill();
  ctx.fillStyle = "white";
  ctx.fillText(text, 0, SIZE_PILL_PADDING_Y + SIZE_PILL_TEXT_OFFSET_Y);
  ctx.restore();
}

function guideHit(pane, page, x, y) {
  let best, distance = Infinity;
  function check(guides, owner) {
    if (!guides?.length) return;
    const left = pane.left + (owner?.x ?? 0) * pane.scale;
    const top = pane.top + (owner?.y ?? 0) * pane.scale;
    guides.forEach(({ axis, position }, index) => {
      const vertical = axis === "x";
      const delta = (vertical ? x - left : y - top) - position * pane.scale;
      const across = vertical ? y - top : x - left;
      const extent = owner && (vertical ? owner.height : owner.width) * pane.scale;
      const d = Math.hypot(delta, owner ? Math.max(0, -across, across - extent) : 0);
      if (d <= 5 && d < distance) {
        best = { axis, from: owner?.id, index };
        distance = d;
      }
    });
  }
  check(page.guides);
  const frame = page.rows[0];
  if (frame?.parts) check(frame.guides, frame);
  return best;
}

function drawGuides(svg, height, scale, left, top, guides, frame, preview, selected, hovered) {
  const labels = [];
  svg.setAttribute("height", height);
  let lines = "";
  function line({ axis, position }, owner, index) {
    const source = preview?.source;
    if (source && source.from === owner?.id && source.index === index) return;
    if (!Number.isFinite(position) || (axis !== "x" && axis !== "y")) return;
    const dx = left + (owner?.x ?? 0) * scale, dy = top + (owner?.y ?? 0) * scale;
    const at = (axis === "x" ? dx : dy) + position * scale;
    if (!Number.isFinite(at)) return;
    const segment = axis === "x"
      ? `x1="${at}" x2="${at}" y1="${owner ? dy : 0}" y2="${owner ? dy + owner.height * scale : "100%"}"`
      : `y1="${at}" y2="${at}" x1="${owner ? dx : 0}" x2="${owner ? dx + owner.width * scale : "100%"}"`;
    const active = selected && selected.from === owner?.id && selected.index === index;
    const hot = hovered && hovered.from === owner?.id && hovered.index === index;
    const dragging = index === undefined;
    if (preview ? dragging : active || hot) {
      const placement = axis === "x" ? `x="${at}" y="13" text-anchor="middle"`
        : `transform="translate(13 ${at}) rotate(-90)" x="2" y="3"`;
      labels.push(`<text class="guide-position" fill="#f24822" ${placement}>${Math.round(position * 100) / 100}</text>`);
    }
    const style = active ? 'data-selected="true" stroke="#1a73f2"' :
      dragging ? 'stroke="#1a73f2"' : hot ? 'stroke="#f56642"' : 'stroke="#d94a33" stroke-opacity=".78"';
    if (dragging && owner) {
      const path = axis === "x" ? `M${at} 0V${height}` : `M0 ${at}H${svg.clientWidth}`;
      lines += `<path d="${path}" stroke="#1a73f2" stroke-dasharray="3 4"/>`;
    }
    lines += `<line data-axis="${axis}" data-position="${position}" ${style} ${segment}/>`;
  }
  guides.forEach((guide, i) => line(guide, null, i));
  frame?.guides?.forEach((guide, i) => line(guide, frame, i));
  if (preview) line(preview, preview.id ? frame : null);
  if (svg.lines !== lines) {
    svg.innerHTML = lines;
    svg.lines = lines;
  }
  return labels.join("");
}

// The rulers follow the display camera, including transient pan and zoom.
// Use bounded screen steps so large world coordinates cannot stall a loop.
function drawRulers(svg, width, height, scale, left, top, visible, outlines, ctx, guideLabels) {
  svg.style.display = visible ? "block" : "none";
  if (!visible) return;
  const bounds = [Infinity, -Infinity, Infinity, -Infinity];
  for (const { row, x, y } of outlines) {
    const box = row.bounds ?? row;
    const minX = box.x + (x - row.x), minY = box.y + (y - row.y);
    bounds[0] = Math.min(bounds[0], minX);
    bounds[1] = Math.max(bounds[1], minX + box.width);
    bounds[2] = Math.min(bounds[2], minY);
    bounds[3] = Math.max(bounds[3], minY + box.height);
  }
  const key = [width, height, scale, left, top, ...bounds].join(",");
  if (svg.dataset.camera === key && svg.guideLabels === guideLabels) return;
  svg.guideLabels = guideLabels;
  svg.dataset.camera = key;
  svg.setAttribute("height", height);
  const raw = 100 / scale;
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const step = magnitude * [1, 2, 5, 10].find(n => raw / magnitude <= n);
  const ticks = [], labels = [], marks = [];
  for (const vertical of [false, true]) {
    const offset = vertical ? top : left;
    const extent = vertical ? height : width;
    const values = vertical ? bounds.slice(2) : bounds.slice(0, 2);
    const edges = values.map(value => value * scale + offset);
    if (outlines.length && edges[1] >= 20 && edges[0] <= extent) {
      const near = Math.max(20, edges[0]), far = Math.min(extent, edges[1]);
      const band = vertical ? `y="${near}" width="20" height="${far - near}"`
        : `x="${near}" height="20" width="${far - near}"`;
      marks.push(`<rect ${band} fill="#285df6" opacity=".3"/>`);
      const names = values.map(value => String(Math.round(value * 1000) / 1000));
      ctx.save();
      ctx.font = "10px system-ui";
      const sizes = names.map(name => ctx.measureText(name).width + 6);
      ctx.restore();
      // Clamp before separating, then keep the full near label clear
      // of the corner. Only the badge moves, never its world value.
      const separation = (sizes[0] + sizes[1]) / 2 + 2;
      const gap = Math.max(0, separation - (edges[1] - near));
      const first = Math.max(20 + sizes[0] / 2, near - gap / 2);
      for (let i = 0; i < 2; i++) {
        const at = i ? Math.max(first + separation, edges[1] + gap / 2) : first;
        if (at < 20 || at > extent) continue;
        const place = vertical ? `translate(10 ${at}) rotate(-90)` : `translate(${at} 10)`;
        marks.push(`<g class="edge" transform="${place}"><rect x="${-sizes[i] / 2}" y="-7"
          width="${sizes[i]}" height="14" rx="2" fill="#285df6"/>
          <text fill="white" text-anchor="middle" y="3">${names[i]}</text></g>`);
      }
    }
    const spacing = step * scale / 5;
    const start = Math.ceil((20 - offset) / spacing);
    for (let i = 0; i <= Math.ceil(extent / spacing); i++) {
      const index = start + i;
      const at = index * spacing + offset;
      if (at < 20 || at > extent) continue;
      const major = index % 5 === 0;
      const size = major ? 10 : 5;
      ticks.push(vertical ? `M20 ${at}h-${size}` : `M${at} 20v-${size}`);
      if (!major || edges.some(edge => Math.abs(edge - at) < 30)) continue;
      const placement = vertical ? `transform="translate(13 ${at - 2}) rotate(-90)" y="3"`
        : `x="${at + 2}" y="13"`;
      labels.push(`<text ${placement}>${Math.round(index / 5 * step)}</text>`);
    }
  }
  svg.innerHTML = `<path fill="var(--panel)" d="M0 0H${width}V20H20V${height}H0Z"/>
    <path stroke="var(--border)" d="M0 19.5H${width}M19.5 0V${height}"/>
    <path stroke="var(--muted)" d="${ticks.join("")}"/>${labels.join("")}${marks.join("")}${guideLabels}
    <rect width="19" height="19" fill="var(--panel)"/>`;
}

// Canvas2D counterpart of core/canvas/overlays/pixel-grid.sksl.
// Fill the union once so intersections have the same alpha as each line.
function drawPixelGrid(ctx, step, left, top, page) {
  const { width, height } = ctx.canvas;
  const { r, g, b } = page;
  ctx.save();
  ctx.resetTransform();
  ctx.fillStyle = 0.2126 * r + 0.7152 * g + 0.0722 * b < 0.5
    ? "rgba(255,255,255,0.142)" : "rgba(0,0,0,0.053)";
  const lines = new Path2D();
  for (let x = left % step - step; x < width; x += step) lines.rect(Math.round(x), 0, 1, height);
  for (let y = top % step - step; y < height; y += step) lines.rect(0, Math.round(y), width, 1);
  ctx.fill(lines);
  ctx.restore();
}

// Inspector edits translate the displayed bounding box.
// Keep the exact stored coordinate if its rounded text didn't change.
function coordinate(row, axis, value, preserveRounded = true) {
  if (!row?.panel || !Number.isFinite(value)) return value;
  if (preserveRounded && row.panel[axis] === value) return row[axis];
  const offset = row.positionOrigin ? row[axis] - row.positionOrigin[axis] : 0;
  return value + row.panel["d" + axis] + offset;
}

function positionOffset(row, position, axis) {
  return position?.axis === axis && row.positionable && position.ids.includes(row.id)
    ? coordinate(row, axis, position.value, position.ids.length === 1) - row[axis] : 0;
}

const layoutKey = "open-pencil:editor-layout";
const widthsKey = "open-pencil:editor-sidebar-widths";
function readLayout() {
  const read = key => {
    try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
  };
  const valid = value => Array.isArray(value) && value.length === 3 && value.every(Number.isFinite);
  const layout = read(layoutKey);
  const saved = read(widthsKey);
  // Stable releases write the whole layout. Only trust the per-side preferences
  // while their snapshot still agrees with that record, or it is missing.
  if (valid(saved?.layout) && Object.keys(saved).length === 2 &&
      Array.isArray(saved.widths) && saved.widths.length === 2 &&
      saved.widths.every(value => value === null || Number.isFinite(value)) &&
      (!valid(layout) || layout.every((value, index) => value === saved.layout[index])))
    return saved.widths;
  return valid(layout) ? [layout[0], layout[2]] : [null, null];
}
const speedKey = "pencil.zoomSpeed";
const scaleKey = "pencil.interfaceScale";
const sizes = ["100", "110", "125", "150"];
const pixelSnapKey = "pencil.snapToPixelGrid";
const minimapKey = "pencil.showMinimap";
const showResolvedKey = "pencil.showResolvedComments";
const hideCommentsKey = "pencil.hideComments";
const onlyMineKey = "pencil.onlyMyThreads";
const onlyPageKey = "pencil.onlyCurrentPage";
const commentSortKey = "pencil.commentSort";
const mirrorKey = "pencil.mirrorInterface";
const onlineFontsKey = "pencil.onlineFonts";
const languageKey = "open-pencil-locale";
const welcomeKey = "pencil.welcome.v1";
const appleKeys = /Mac|iPhone|iPad/.test(navigator.platform);
const macWebKit = /Mac/.test(navigator.platform) && navigator.vendor === "Apple Computer, Inc.";
const fileKeys = {
  KeyN: "new-design", KeyT: "new-tab", KeyO: "open", KeyS: "save-copy", KeyW: "close-tab", Comma: "settings",
};
function typesLatin({ key, code }) {
  return key.length !== 1 || key <= "~" || (code !== "Comma" && /\p{Script=Latin}/u.test(key));
}
const recentKey = "pencil.recent";
const minZoom = 0.02;
const recentViewKey = "open-pencil:home-files-view";
const limitKey = "pencil.recent.limit";
function parseLimit(value) {
  const count = Number(value);
  return Number.isInteger(count) && count >= 1 && count <= 1000 ? count : null;
}
function readLimit() {
  try { return parseLimit(localStorage.getItem(limitKey)) ?? 10; }
  catch { return 10; }
}

function failOpenPreparation(preparation) {
  if (!preparation) return;
  const codes = { decoding: "decode-failed", "populating-page": "layout-failed", "preparing-render": "render-failed" };
  preparation.fail(codes[preparation.phase]);
}

function recordLocalFailure(operation, format, error) {
  if (!crypto.randomUUID || diagnosticsState() !== "on") return;
  // A custom error can put file contents in any field, including name and code.
  let errorName = "Error", errorCode = null;
  try {
    const name = error?.name;
    if (["TypeError", "RangeError", "AbortError", "NotReadableError", "QuotaExceededError",
      "SecurityError", "InvalidStateError", "DataError", "UnknownError"].includes(name)) errorName = name;
    if (error instanceof DOMException) {
      const code = error.code;
      if (Number.isInteger(code) && code >= 0 && code <= 25) errorCode = String(code);
    }
  } catch { /* A throwing getter must not replace the original failure. */ }
  recordDocumentFailure({ operation, format, errorName, errorCode, retryable: errorName === "AbortError" ? false : null });
}

function recordRuntimeFailure(event) {
  // Opt out before examining the thrown value or populating the repeat cache.
  if (!crypto.randomUUID || diagnosticsState() !== "on") return;
  try {
    if (event.type === "unhandledrejection") return recordRuntimeError(event.reason, "rejection");
    if (!(event instanceof ErrorEvent)) return;
    if (event.error == null && event.message === "ResizeObserver loop completed with undelivered notifications.") return;
    recordRuntimeError(event.error ?? event.message, "window");
  } catch { /* A thrown object can itself throw on property access. */ }
}

const diagnosticsPageSize = 20;

async function recentReportActivity() {
  const recent = diagnostics.recent();
  if (!recent.length) return [];
  // A different window can clear or prune the shared log without changing
  // this window's in-memory recorder. Only use the store for membership.
  const retained = new Set((await diagnostics.list()).map(event => event.id));
  return recent.filter(event => retained.has(event.id));
}

function eventLabels(language) {
  const messages = diagnosticMessages[language.toLowerCase()] ?? diagnosticMessages.en;
  const labels = { ...messages };
  for (const [key, template] of Object.entries(messages)) {
    if (template.includes("{"))
      labels[key] = values => template.replace(/\{(\w+)\}/g, (_, name) => values[name]);
  }
  return labels;
}

function recentDiagnostics(events, language, labels) {
  const clock = new Intl.DateTimeFormat(language, { timeStyle: "medium" });
  return events.map(event => {
    const { id, level, label, detail } = summarizeDiagnosticEvent(event, labels);
    return [id, clock.format(event.timestamp), level, (label ?? event.name).slice(0, 96), detail?.slice(0, 96)]
      .map(value => String(value ?? "").replace(/[|\r\n]/g, " ")).join("|").slice(0, 384);
  });
}

function matchingDiagnostics(events, level, category) {
  return events.filter(event =>
    (level === "all" || event.level === "warning" || event.level === "error") &&
    (category === "all" || event.category === category));
}

class DocumentFailure extends Error {
  constructor(kind, cause) {
    super(cause?.message ?? String(cause ?? ""));
    this.kind = kind;
  }
}

function reconcileVariableRows(parent, rows, keys, keyFor, create, cancelFocus) {
  if (rows.length === keys.length && rows.every((row, i) => keyFor(row) === keys[i])) return;
  const byKey = new Map(rows.map(row => [keyFor(row), row]));
  const ordered = keys.map((key, i) => byKey.get(key) ?? create(i));
  const kept = new Set(ordered);
  let focused;
  for (const row of rows) {
    if (kept.has(row)) {
      if (row.matches(":focus-within")) focused = row;
    } else {
      if (row.matches(":focus-within")) cancelFocus();
      row.remove();
    }
  }
  if (!focused) {
    parent.append(...ordered);
    return;
  }
  const index = ordered.indexOf(focused);
  focused.before(...ordered.slice(0, index));
  focused.after(...ordered.slice(index + 1));
}

function variableInputText(type, value, unit) {
  if (type === "TIMING") return String(Number((value * 1000).toFixed(2)));
  if (type === "FLOAT") return String(Number(tokenNumberInUnit(value, unit).toFixed(6)));
  if (type !== "COLOR") return value;
  const hex = "#" + colorToHexRaw(value).toUpperCase();
  const alpha = Math.round(value.a * 255);
  return alpha === 255 ? hex : hex + alpha.toString(16).padStart(2, "0").toUpperCase();
}

function variableNumberValue(number, unit) {
  const value = tokenNumberFromUnit(number, unit);
  return Number.isFinite(value) ? value : undefined;
}

// The value an input holds, or nothing when it does not spell one.
function variableInputValue(type, input) {
  if (type === "TIMING") {
    const seconds = input.valueAsNumber / 1000;
    if (seconds >= 0 && Number.isFinite(Math.fround(seconds))) return seconds;
    return;
  }
  if (type === "BOOLEAN") return input.checked;
  if (type === "STRING") return input.value;
  if (type === "FLOAT") return variableNumberValue(input.valueAsNumber, input.dataset.unit);
  const text = input.value.trim().replace(/^#/, "");
  return /^([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(text) ? parseColor("#" + text) : undefined;
}

class Workspace {
  preparations = new Map();

  // Each open creates a new editor. Page switches and retries belong to
  // the existing editor, even when another tab becomes active.
  beginPreparation(kind, phase, owner = {}) {
    this.preparations.get(owner)?.cancel("superseded");
    if (!crypto.randomUUID || diagnosticsState() !== "on") return;
    const startedAt = performance.now();
    const finish = (outcome, cancellationReason, failureCode) => {
      if (this.preparations.get(owner) !== preparation) return;
      this.preparations.delete(owner);
      // The pinned recorder rechecks consent and retains only enum fields
      // and a duration bucket. Never pass a file, page, progress or error.
      recordPreparationOutcome({
        kind, outcome, cancellationReason, failureCode,
        terminalPhase: preparation.phase, durationMs: performance.now() - startedAt,
      });
    };
    const preparation = {
      phase,
      complete: () => finish("completed", null, null),
      cancel: reason => finish("cancelled", reason, null),
      fail: code => finish("failed", null, code),
    };
    this.preparations.set(owner, preparation);
    return preparation;
  }

  constructor({ element, events, roomTransport }) {
    this.events = events;
    this.roomTransport = roomTransport;
    const html = document.documentElement;
    this.initialScale = html.getAttribute("data-interface-scale");
    this.initialFontSize = html.style.fontSize;
    this.initialScheme = html.style.colorScheme;
    let theme;
    try { theme = localStorage.getItem("open-pencil:theme"); } catch {}
    if (theme !== "dark" && theme !== "light") theme = "auto";
    html.style.colorScheme = theme === "auto" ? "light dark" : theme;
    this.initialMotion = html.getAttribute("data-motion");
    this.motionQuery = matchMedia("(prefers-reduced-motion: reduce)");
    this.updateMotion = () => {
      html.dataset.motion = this.motionOff || this.motionQuery.matches ? "off" : "full";
      if (this.textSelection?.caret || this.textSelection?.pathCaret) {
        this.resetCaretBlink(this.textSelection);
        this.paint();
      }
    };
    this.motionQuery.addEventListener("change", this.updateMotion);
    this.initialLanguage = html.getAttribute("lang");
    this.initialDirection = html.getAttribute("dir");
    this.tabs = new Map();
    this.drafts = documentDrafts({
      onError: error => { if (!this.closed) this.notice(new DocumentFailure("write", error), true); },
    });
    this.active = "";
    this.untitled = 0;
    this.recent = [];
    this.panelText = panelLabels.en;
    this.copyText = copyLabels.en;
    this.documentErrors = { ...documentErrors.en, page: operationLabels.en.page };
    this.host = document.createElement("div");
    this.host.style.height = "100%";
    this.sidebarWidths = readLayout();
    this.sidebarWidths.forEach((width, index) => {
      if (width !== null) this.host.style.setProperty(index ? "--saved-right" : "--saved-left", width + "%");
    });
    // Resolve rem outside the shadow tree. WebKit can otherwise retain the
    // previous panel sizes after the document font changes.
    this.host.style.fontSize = "1rem";
    element.append(this.host);
    const root = this.host.attachShadow({ mode: "open" });
    root.innerHTML = `<style>${style}</style>
      <div class="shell home">
        <aside id="layer-panel" aria-labelledby="layers-heading">
          <header id="page"></header><div class="single-zoom"></div>
          <button class="find-toggle" aria-controls="workspace-find" aria-expanded="false"></button>
          <div id="workspace-find" role="search" hidden>
            <input type="search" autocomplete="off" />
            <select class="find-scope"><option value="page"></option><option value="document"></option></select>
            <select class="find-kind">${findKinds.map(kind => `<option value="${kind}"></option>`).join("")}</select>
            <label><input type="checkbox" class="find-case" /><span></span></label>
            <label><input type="checkbox" class="find-word" /><span></span></label>
            <label><input type="checkbox" class="find-replace-toggle" /><span></span></label>
            <div class="find-replace-controls" hidden>
              <input type="text" class="find-replacement" autocomplete="off" />
              <div class="find-replace-actions">
                <button class="find-replace"></button>
                <button class="find-replace-all"></button>
              </div>
            </div>
            <div class="find-navigation">
              <button class="find-previous">↑</button><span role="status"></span><button class="find-next">↓</button>
            </div>
            <div class="find-results"></div>
          </div>
          <h3 id="layers-heading"></h3><div class="layers"></div>
        </aside>
        <div class="restore-panels"><bdi></bdi><button data-testid="editor-show-ui"></button></div>
        <div class="mobile-history">
          <button data-action="undo" aria-disabled="true">
            <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M9 5 3 11l6 6M4 11h10a6 6 0 0 1 6 6v2" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
            </svg>
          </button>
          <button data-action="redo" aria-disabled="true">
            <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M9 5 3 11l6 6M4 11h10a6 6 0 0 1 6 6v2" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
            </svg>
          </button>
          <button class="mobile-file" popovertarget="mobile-files" aria-haspopup="menu" aria-controls="mobile-files" aria-expanded="false">
            <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
              <path d="M3 5h14M3 10h14M3 15h14" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
            </svg>
          </button>
          <div popover="auto" id="mobile-files" role="menu">
            <button role="menuitem" tabindex="-1" data-action="new-tab"></button>
            <button role="menuitem" tabindex="-1" data-action="open"></button>
            <button role="menuitem" tabindex="-1" data-action="save-copy"></button>
            <button role="menuitem" tabindex="-1" data-action="zoom-fit"></button>
          </div>
        </div>
        <div class="room-controls" role="group" aria-label="Collaboration">
          <button type="button" class="room-share" popovertarget="room-share" aria-haspopup="dialog">Share</button>
          <button type="button" class="room-join" popovertarget="room-join" aria-haspopup="dialog">Join</button>
          <div id="room-share" class="room-panel" popover="auto" role="dialog" aria-labelledby="room-share-title">
            <h2 id="room-share-title">Share room</h2>
            <p class="room-error" role="alert" hidden></p>
            <div class="room-details" hidden>
              <label>Room link <input class="room-link" readonly dir="ltr"></label>
              <p>${ROOM_LINK_DISCLOSURE}</p>
              <button type="button" class="room-copy">Copy link</button>
              <label>Guest name <input class="room-name" maxlength="40" dir="auto"></label>
              <p class="room-status" role="status"></p>
              <p class="room-count" role="status"></p>
              <ul class="room-peers" aria-label="Peers"></ul>
              <button type="button" class="room-leave">Leave</button>
              <div class="room-comments" hidden>
                <div class="room-list-heading">
                  <h3 id="room-comments-title"></h3>
                  <select class="room-sort"><option value="newest"></option><option value="oldest"></option></select>
                </div>
                <input type="search" class="room-search" dir="auto" autocomplete="off">
                <label class="room-filter room-show-resolved"><input type="checkbox"><span></span></label>
                <label class="room-filter room-only-mine"><input type="checkbox"><span></span></label>
                <label class="room-filter room-only-page"><input type="checkbox"><span></span></label>
                <label class="room-filter room-hide-comments"><input type="checkbox"><span></span></label>
                <p class="room-no-matches" role="status"></p>
                <ol aria-labelledby="room-comments-title" aria-live="polite"></ol>
                <form>
                  <div id="room-reply-target" dir="auto" hidden></div>
                  <textarea rows="2" dir="auto" required></textarea>
                  <button type="submit" disabled></button>
                  <button type="button" class="room-reply-cancel" hidden></button>
                  <p class="room-error" role="alert" hidden></p>
                </form>
              </div>
            </div>
          </div>
          <div id="comment-actions-menu" class="comment-menu" role="menu" popover="hint">
            <button type="button" role="menuitem" data-action="resolve"></button>
            <button type="button" role="menuitem" data-action="copy"></button>
            <hr role="separator">
            <button type="button" role="menuitem" data-action="delete"></button>
            <hr role="separator" data-before="hide">
            <button type="button" role="menuitem" data-action="hide"></button>
          </div>
          <div class="room-panel thread-card" data-slot="comment-thread" popover="auto" role="dialog">
            <header>
              <bdi></bdi>
              <button type="button" data-action="more" popovertarget="comment-actions-menu" aria-haspopup="menu" aria-expanded="false" aria-controls="comment-actions-menu">…</button>
              <button type="button" data-action="resolve"></button>
              <button type="button" data-action="close">×</button>
            </header>
            <div class="thread-messages"></div>
            <form>
              <textarea rows="2" dir="auto" required></textarea>
              <button type="submit" disabled></button>
              <p class="room-error" role="alert" hidden></p>
            </form>
          </div>
          <dialog class="comment-delete" role="alertdialog" aria-labelledby="comment-delete-title" aria-describedby="comment-delete-details">
            <form>
              <h2 id="comment-delete-title"></h2>
              <p id="comment-delete-details"></p>
              <div>
                <button type="button" autofocus></button>
                <button type="submit"></button>
              </div>
            </form>
          </dialog>
          <div id="room-join" class="room-panel" popover="auto" role="dialog" aria-labelledby="room-join-title">
            <form>
              <h2 id="room-join-title">Join room</h2>
              <label>Room link or ID <input dir="ltr" autocomplete="off" autofocus></label>
              <p class="room-error" role="alert" hidden></p>
              <button type="submit">Join room</button>
            </form>
          </div>
        </div>
        <main>
          <div class="notices"><div class="fonts" data-testid="font-status-banner" role="group" aria-labelledby="fonts-heading" hidden>
            <p id="fonts-heading"></p>
            <div><button type="button" data-testid="font-status-select"></button>
              <button type="button" data-testid="font-status-retry"></button>
              <button type="button" data-testid="font-status-toggle" aria-controls="font-issues" aria-expanded="false">
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></button></div>
            <ul id="font-issues" hidden></ul>
          </div>
          <div class="gamut" data-testid="wide-gamut" role="status" hidden>
            <div><span></span> <a href="https://caniuse.com/mdn-api_webglrenderingcontext_drawingbufferstorage"
              target="_blank" rel="noopener noreferrer"></a></div>
            <button type="button"></button>
          </div></div>
          <div class="mode-tools" role="group" hidden></div>
          <dialog class="statuses-dialog" aria-labelledby="statuses-heading"></dialog>
          <div class="status-menu" role="menu" popover="auto"></div>
          <dialog class="spec-source" aria-labelledby="spec-source-title">
            <form>
              <h2 id="spec-source-title"></h2>
              <textarea aria-labelledby="spec-source-title" dir="auto" required></textarea>
              <p role="alert" hidden></p>
              <button type="button"></button>
              <button type="submit"></button>
            </form>
          </dialog>
          ${Array.from({ length: 4 }, (_, index) => `
            <section ${index ? "hidden" : ""}>
              <div class="pane-bar" hidden>
                <button class="activate"></button>
                <button class="close-pane">×</button>
              </div>
              <div class="comment-layer"><div></div></div>
              <svg class="room-selections" aria-hidden="true"></svg>
              <div class="room-cursors" aria-hidden="true"></div>
              <svg class="guides" aria-hidden="true"></svg>
              <canvas tabindex="0"></canvas>
              <svg class="rulers" aria-hidden="true"></svg>
              <div class="behaviour-overlay" tabindex="-1" hidden></div>
              <div class="minimap" hidden role="img"><canvas aria-hidden="true"></canvas><div></div></div>
              <div class="map-menu" role="menu" popover="auto"><button role="menuitem"></button></div>
              <div class="vectorize-menu" role="menu" popover="manual"><button role="menuitem">Convert to vector</button></div>
            </section>`).join("")}
        </main>
        <div class="drawer">
          <div class="drawer-grip" tabindex="0" role="slider" aria-orientation="vertical" aria-valuemin="0" aria-valuemax="2"></div>
          <button aria-controls="layer-panel" aria-expanded="false"></button>
          <button aria-controls="design-panel" aria-expanded="false"></button>
        </div>
        <aside class="inspector" id="design-panel">
          <header id="design-heading"></header><strong id="name"></strong>
          <div class="motion-scrub" hidden>
            <button type="button" aria-expanded="false" aria-controls="motion-clock"></button>
            <div id="motion-clock" hidden>
              <button type="button"></button><label><span></span><input type="range" min="0" step="any" dir="ltr"></label>
            </div>
          </div>
          <button class="behaviour-preview" type="button" aria-pressed="false" hidden></button>
          <div class="presentation-control" hidden>
            <button type="button" aria-expanded="false" aria-controls="presentation-bar"></button>
            <div id="presentation-bar" hidden tabindex="-1">
              <button type="button" class="presentation-prev"></button>
              <span class="presentation-slide" role="status"></span>
              <button type="button" class="presentation-next"></button>
              <button type="button" class="presentation-play"></button>
              <button type="button" class="presentation-speaker"></button>
              <label><span></span><input type="range" min="0" step="0.01" dir="ltr"></label>
              <p class="presentation-notes" role="group" dir="auto" hidden></p>
            </div>
          </div>
          <button type="button" class="slide-add-first" hidden></button>
          <div class="slide-filmstrip-header" hidden><span></span><button type="button" class="slide-stage-toggle"></button></div>
          <div class="slide-filmstrip" role="listbox" hidden></div>
          <div class="slide-notes-editor" hidden>
            <label><span aria-live="polite"></span><select></select></label>
            <label><span></span><textarea rows="3" dir="auto"></textarea></label>
            <button type="button" class="slide-add" hidden></button>
            <button type="button" class="slide-duplicate" hidden></button>
            <button type="button" class="slide-delete" hidden></button>
            <button type="button" class="slide-skip" hidden></button>
            <div class="slide-moves" hidden>
              <button type="button" class="slide-earlier"></button>
              <button type="button" class="slide-later"></button>
              <button type="button" class="slide-previous-row"></button>
              <button type="button" class="slide-next-row"></button>
              <select class="slide-destination"></select>
              <button type="button" class="slide-before"></button>
              <button type="button" class="slide-after"></button>
              <select class="slide-row-position"></select>
              <button type="button" class="slide-new-row"></button>
            </div>
          </div>
          <div class="slide-resize-editor" hidden>
            <select class="slide-size-preset"></select>
            <div class="slide-size">
              <label><span></span><input class="slide-width" type="number" min="1" step="any" dir="ltr"></label>
              <label><span></span><input class="slide-height" type="number" min="1" step="any" dir="ltr"></label>
            </div>
            <label class="slide-scale-content"><input type="checkbox" checked><span></span></label>
            <button type="button" class="slide-resize"></button>
          </div>
          <h3 id="position-heading"></h3>
          <div class="fields coordinates"><label>X<input type="number" step="any" disabled></label>
            <label>Y<input type="number" step="any" disabled></label></div>
          <button type="button" id="insert-icon" aria-controls="icon-picker" aria-expanded="false" disabled></button>
          <form id="icon-picker" role="search" hidden>
            <input type="search" maxlength="64" autocomplete="off" aria-labelledby="insert-icon">
            <p role="status" hidden></p>
            <div></div>
          </form>
          <button type="button" id="insert-photo" aria-controls="photo-picker" aria-expanded="false" disabled></button>
          <form id="photo-picker" role="search" aria-labelledby="insert-photo" autocomplete="off" hidden>
            <label for="photo-provider"><span></span></label>
            <select id="photo-provider"><option value="unsplash">Unsplash</option><option value="pexels">Pexels</option></select>
            <label><span></span><input type="password" maxlength="512" autocomplete="off"></label>
            <label><span></span><input type="search" maxlength="128" autocomplete="off"></label>
            <p role="status" hidden></p>
            <div></div>
          </form>
          <button type="button" id="replace-image" hidden disabled></button>
          <input type="file" id="replacement-image" accept="${replacementImageTypes.join(",")}" hidden>
          <button type="button" id="crop-image" aria-controls="image-crop" aria-expanded="false" hidden disabled></button>
          <form id="image-crop" class="fields" aria-labelledby="crop-image" hidden>
            ${imageCropFields.map(key => `<label><span></span><input name="${key}" type="number" min="0" max="100" step="any" required></label>`).join("")}
            <button type="submit" disabled></button><button type="button"></button>
          </form>
          <div class="fields" id="instance-swap" hidden>
            <label><span></span><select disabled></select></label>
          </div>
          ${propertyPanels.map(({ key, field }) => `
          <div class="component-properties" id="${key}-properties" role="region" aria-labelledby="${key}-properties-heading" hidden>
            <h3 id="${key}-properties-heading"></h3>
            <div class="property-values"></div>
            <form class="property-create" hidden>
              <label><span></span><select required></select></label>
              <label><span></span><input type="text" dir="auto" autocomplete="off" required></label>
              <button type="submit" disabled></button>
            </form>
            ${field === "INSTANCE_SWAP" ? '<fieldset class="property-create" hidden></fieldset>' : ""}
          </div>`).join("")}
          <div class="component-properties" id="variant-properties" role="region" aria-labelledby="variants-heading" hidden>
            <h3 id="variants-heading"></h3>
            <fieldset></fieldset>
          </div>
          <div class="component-properties" id="slot-properties" role="region" aria-labelledby="slots-heading" hidden>
            <h3 id="slots-heading"></h3>
            <fieldset></fieldset>
          </div>
          <div class="component-properties" id="nested-instances" role="region" aria-labelledby="nested-instances-heading" hidden>
            <h3 id="nested-instances-heading"></h3>
            <div class="property-values"></div>
            <div class="exposed-instances"></div>
          </div>
          <div class="library-panel" id="library-panel" hidden>
            <h3 class="library-heading"></h3>
            <div class="library-list"></div>
            <div class="library-actions">
              <button type="button" id="library-publish" disabled></button>
              <button type="button" id="library-check" disabled></button>
            </div>
            <input type="file" id="library-file" accept=".fig" hidden>
            <div class="library-preview" hidden>
              <div class="library-preview-status"></div>
              <h4 class="library-assets-heading"></h4>
              <div class="library-assets"></div>
              <div class="library-changes"></div>
              <div class="library-actions">
                <button type="button" id="library-apply" disabled></button>
                <button type="button" id="library-cancel"></button>
              </div>
            </div>
          </div>
          <label class="layout-mode" hidden><span></span>
            <select disabled>${layoutModes.map(mode => `<option value="${mode}"></option>`).join("")}</select>
          </label>
          <button type="button" class="layout-wrap" aria-pressed="false" disabled hidden></button>
          <div class="fields layout-sizing" hidden>
            ${sizingFields.map(field => `<label><span></span>
              <select data-sizing-field="${field}" disabled>
                <option value="FIXED"></option><option value="HUG"></option>
                <option value="RELATIVE" disabled hidden></option><option value="FILL"></option>
                ${[...sizeLimits].filter(([, limit]) => field === limit.axis + "Sizing")
                  .map(([key]) => `<option value="${key}" disabled hidden></option>`).join("")}
              </select>
            </label>`).join("")}
            ${[...sizeLimits.keys()].map(key => `<div data-layout-field="${key}" hidden>
              <select disabled>
                <option value="" selected disabled hidden></option>
                <option value="current"></option><option value="remove"></option>
              </select>
              <input type="number" step="any" min="0" max="1000000" disabled>
            </div>`).join("")}
          </div>
          <div class="flex-alignment fields" hidden>
            <div class="flex-align-grid" role="group" dir="ltr"></div>
            <div>
              <div data-layout-field="itemSpacing" hidden>
                <label><span></span><input type="number" step="any" min="0" disabled></label>
              </div>
              <div data-layout-field="counterAxisSpacing" hidden>
                <label><span></span><input type="number" step="any" min="0" disabled></label>
              </div>
              <button type="button" class="auto-gap" aria-pressed="false" disabled hidden></button>
            </div>
          </div>
          <div class="fields">
            ${[...gridGapAxes.keys()].map(field => `<label data-layout-field="${field}" hidden>
              <span></span><input type="number" step="any" min="0" disabled>
            </label>`).join("")}
            <label data-layout-field="paddingHorizontal" hidden><span></span><input type="number" step="any" min="0" disabled></label>
            <label data-layout-field="paddingVertical" hidden><span></span><input type="number" step="any" min="0" disabled></label>
            <label data-layout-field="paddingTop" hidden><span></span><input type="number" step="any" min="0" disabled></label>
            <label data-layout-field="paddingRight" hidden><span></span><input type="number" step="any" min="0" disabled></label>
            <label data-layout-field="paddingBottom" hidden><span></span><input type="number" step="any" min="0" disabled></label>
            <label data-layout-field="paddingLeft" hidden><span></span><input type="number" step="any" min="0" disabled></label>
            <button type="button" class="padding-toggle" aria-pressed="false" hidden></button>
          </div>
          <div class="grid-tracks" hidden>
            ${gridTrackFields.map(field => `<div data-grid-tracks="${field}">
              <div class="grid-track-heading"><span></span><button type="button">+</button></div>
              <div class="grid-track-list"></div>
            </div>`).join("")}
          </div>
          <button type="button" class="variable-collection-add" hidden disabled></button>
          <div class="fields variable-collections" hidden></div>
          <div class="fields variable-modes" hidden></div>
          <div class="fields variable-bindings" hidden></div>
          <div class="fields vector-inspector" hidden>
            ${["start", "end", "all"].map(end => `<label hidden><span></span><select data-end="${end}" disabled></select></label>`).join("")}
            <button type="button" hidden disabled></button>
            <label hidden><span></span><select data-vertex disabled></select></label>
            <label hidden><span></span><input type="number" min="0" step="1" disabled></label>
          </div>
          <div class="variable-browser" hidden>
            <label><span></span><input type="search" dir="auto" autocomplete="off" spellcheck="false"></label>
            <label><span></span><select dir="auto"></select></label>
            <label class="variable-name" hidden><span></span><input dir="auto" autocomplete="off" disabled></label>
            <label class="variable-css-name" hidden><span></span><input dir="ltr" autocomplete="off" autocapitalize="off" spellcheck="false" disabled><span aria-hidden="true">--</span></label>
            <small id="variable-css-hint" hidden></small>
            <small id="variable-css-error" role="alert" hidden></small>
            <fieldset class="variable-scopes" hidden disabled><legend></legend><div></div></fieldset>
            <label class="variable-description" hidden><span></span><textarea dir="auto" rows="2" disabled></textarea></label>
            <div class="variable-publishing-visibility" hidden>
              <label><input type="checkbox" aria-describedby="variable-publishing-hint" disabled> <span></span></label>
              <small id="variable-publishing-hint"></small>
            </div>
            <button type="button" class="variable-duplicate" hidden disabled></button>
            <button type="button" class="variable-remove" hidden disabled></button>
            <form class="variable-group" hidden>
              <label><span></span><select dir="auto" disabled></select></label>
              <label><span></span><input dir="auto" autocomplete="off" disabled></label>
              <button type="submit" disabled></button>
            </form>
            <details class="variable-type-filter" hidden>
              <summary></summary>
              <fieldset><button type="button"></button></fieldset>
            </details>
            <div class="variable-order" hidden>
              <span></span>
              <label class="variable-group-filter" hidden><span></span><select dir="auto"></select></label>
              <ol></ol>
              <small class="variable-group-empty" role="status" hidden></small>
            </div>
            <label class="variable-unit" hidden><span></span><select disabled></select></label>
            <small role="status"></small>
          </div>
          <div class="fields variable-values" hidden></div>
          <select class="variable-formula-menu" hidden></select>
          <div class="shared-styles" hidden></div>
          <div class="statuses" hidden></div>
          <div class="text-link" hidden>
            <label><span></span><input type="url" data-property="text-link" dir="auto" autocomplete="off" spellcheck="false"></label>
            <button type="button" data-property="remove-text-link" hidden>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
                <path d="M9 3v3M3 9h3m9 12v-3m6-3h-3M8 11l-4 4a4 4 0 0 0 5 5l4-4m-2-8 4-4a4 4 0 0 1 5 5l-4 4"/>
              </svg>
            </button>
          </div>
          <div class="font-face fields" hidden>
            <label class="font-family"><span></span><select data-property="fontFamily"></select></label>
            <label><span></span><select data-property="fontFace"></select></label>
            <label class="font-size"><span></span><input type="text" dir="ltr" autocomplete="off" spellcheck="false" data-property="fontSize"></label>
          </div>
          <div class="font-axes fields" hidden></div>
          <div class="text-lengths fields" hidden>
            <label class="height-mode"><span></span><select data-property="lineHeightMode"></select></label>
            <label><span></span><input type="text" dir="ltr" autocomplete="off" spellcheck="false" data-property="lineHeight"></label>
            <label><span></span><input type="text" dir="ltr" autocomplete="off" spellcheck="false" data-property="letterSpacing"></label>
          </div>
          <div class="text-box-options fields" hidden>
            <label><span></span><select data-property="textDirection"></select></label>
            <label><span></span><select data-property="leadingTrim"></select></label>
          </div>
          <div class="text-box-options truncation fields" hidden>
            <label><span></span><select data-property="textTruncation"></select></label>
            <label><span></span><input type="text" dir="ltr" autocomplete="off" spellcheck="false" data-property="maxLines"></label>
            <label class="text-resize"><span></span><select data-property="textAutoResize"></select></label>
          </div>
          <div class="text-alignment text-buttons" hidden>
            <div role="group" dir="ltr" data-property="textAlignHorizontal"></div>
            <div role="group" data-property="textAlignVertical"></div>
          </div>
          <div class="text-lists text-buttons" hidden>
            <div role="group" data-property="listType"></div>
          </div>
          <div class="paragraph-lengths" hidden>
            <label><span></span><input type="text" dir="ltr" autocomplete="off" spellcheck="false" data-property="listSpacing"></label>
            <label><span></span><input type="text" dir="ltr" autocomplete="off" spellcheck="false" data-property="paragraphSpacing"></label>
            <label><span></span><input type="text" dir="ltr" autocomplete="off" spellcheck="false" data-property="paragraphIndent"></label>
          </div>
          <label class="text-case" hidden><span></span><select data-property="text-case"></select></label>
          <div class="decorations" hidden>
            <button type="button" data-face value="BOLD" aria-pressed="false"><b>B</b></button>
            <button type="button" data-face value="ITALIC" aria-pressed="false"><i>I</i></button>
            <button type="button" value="UNDERLINE" aria-pressed="false"><u>U</u></button>
            <button type="button" value="STRIKETHROUGH" aria-pressed="false"><s>S</s></button>
          </div>
          <div class="underline-options" hidden>
            <label><span></span><select data-property="decoration-style"></select></label>
            <div class="underline-length"><label><span></span><input type="text" dir="ltr" autocomplete="off" spellcheck="false"></label><select data-property="textDecorationThickness"></select></div>
            <div class="underline-length"><label><span></span><input type="text" dir="ltr" autocomplete="off" spellcheck="false"></label><select data-property="textUnderlineOffset"></select></div>
            <button type="button" role="switch" aria-checked="false" data-property="decoration-skip-ink"></button>
          </div>
          <div class="decoration-color" hidden>
            <span></span><div><button type="button" class="paint-trigger" popovertarget="decoration-picker" aria-haspopup="dialog"><i aria-hidden="true"></i></button><span></span><input data-property="color-hex" dir="ltr" maxlength="6" autocomplete="off" spellcheck="false"><button type="button"></button></div>
          </div>
          <div id="decoration-picker" class="paint-picker" popover="auto" role="dialog" dir="ltr">
            <div class="paint-picker-surface">
              <strong></strong>
              <button type="button" data-test-id="color-eyedropper" aria-pressed="false"><svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M8 6l6 6m-4-4 5-5a1.5 1.5 0 0 1 2 2l-5 5m-3-3-6 6-1 5 5-1 6-6"/></svg></button>
              <button type="button" class="paint-area" role="slider" aria-valuemin="0" aria-valuemax="100"><i></i><canvas width="64" height="64" aria-hidden="true" hidden></canvas></button>
              <input type="range" min="0" max="360" data-test-id="color-slider-hue">
              <input type="range" min="0" max="100" step="0.1" data-test-id="color-slider-alpha">
              <div><select data-test-id="color-format-select" aria-label="RGB / HSL / HSB"><option value="rgb">RGB</option><option value="hsl">HSL</option><option value="hsb">HSB</option></select>${["r", "g", "b", "a"].map(key => `<label>${key === "a" ? "%" : key.toUpperCase()}<input data-channel="${key}" inputmode="decimal" autocomplete="off"></label>`).join("")}</div>
              <div class="paint-tracks" hidden>
                <label><span></span><input type="range" min="0" max="100" step="0.1"></label>
                <label><span></span><input type="range" min="0" max="100" step="0.1"></label>
                <small dir="auto"></small>
              </div>
            </div>
            <span class="sample-target" hidden></span>
            <span class="sample-loupe" data-test-id="eyedropper-loupe" hidden aria-hidden="true">
              <canvas width="9" height="9"></canvas><i></i><span data-test-id="eyedropper-loupe-value"></span>
            </span>
          </div>
          <div class="font-features" role="group" hidden>
            <button type="button" role="switch" data-feature="LIGA"></button>
            <button type="button" role="switch" data-feature="CALT"></button>
            <button type="button" role="switch" data-feature="KERN"></button>
            <label hidden><span></span><select data-property="numberStyle"></select></label>
            <label hidden><span></span><select data-property="numberPosition"></select></label>
            <button type="button" class="more-features" aria-expanded="false" hidden></button>
            <div class="named-features" data-section="letterCase" role="group" hidden></div>
            <div class="named-features" data-section="numbers" role="group" hidden></div>
            <div class="named-features" data-section="letterforms" role="group" hidden></div>
            <div class="named-features" data-section="stylisticSets" role="group" hidden></div>
            <div class="named-features" data-section="characterVariants" role="group" hidden></div>
            <div class="named-features" data-section="other" role="group" hidden></div>
          </div>
          <fieldset class="asset-export" hidden>
            <legend></legend><button type="button" class="add-export"></button>
            <small class="mixed-export" hidden></small>
            <div class="export-rows"></div>
            <button type="button" class="run-export" hidden></button>
          </fieldset>
          <button type="button" class="cancel-export" hidden></button>
          <output role="status"></output>
          <h3 class="copies-heading"></h3><small class="copies-hint"></small>
          <select class="copies" hidden></select><a class="download-copy" hidden></a>
          <input type="file" id="open-fig-file" accept=".fig,.jam,.deck" hidden>
        </aside>
      </div>`;
    this.find = (q) => root.querySelector(q);
    this.behaviourButton = this.find(".behaviour-preview");
    this.behaviourButton.onclick = () => {
      if (this.behaviourPreview) this.endBehaviourPreview(true, true);
      else this.startBehaviourPreview();
    };
    this.motionControl = this.find(".motion-scrub");
    this.motionButton = this.motionControl.querySelector("button");
    this.motionClock = this.find("#motion-clock");
    this.motionPlay = this.motionClock.querySelector("button");
    this.motionRange = this.motionClock.querySelector("input");
    this.motionButton.onclick = () => {
      if (this.motionScrub) this.endMotionScrub();
      else this.startMotionScrub();
    };
    this.motionRange.oninput = () => {
      const scrub = this.motionScrub;
      const time = this.motionRange.valueAsNumber;
      if (!scrub || !Number.isFinite(time)) return;
      this.stopMotionPlayback(scrub);
      scrub.time = Math.min(Math.max(time, 0), scrub.duration);
      scrub.seek++;
      this.syncMotionControl();
      this.requestMotion(scrub);
    };
    this.motionPlay.onclick = () => {
      const scrub = this.motionScrub;
      if (!scrub) return;
      if (scrub.startedAt === null) this.startMotionPlayback(scrub);
      else {
        this.stopMotionPlayback(scrub);
        this.syncMotionControl();
      }
    };
    this.motionClock.onkeydown = event => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      this.endMotionScrub();
      this.motionButton.focus();
    };
    this.bindPresentationControl();
    this.gamut = this.find(".gamut");
    const gamutKey = "wide-gamut-banner-dismissed";
    try { this.gamutDismissed = localStorage.getItem(gamutKey) === "true"; } catch {}
    this.gamut.querySelector("button").onclick = () => {
      this.gamutDismissed = this.gamut.hidden = true;
      try { localStorage.setItem(gamutKey, "true"); } catch {}
      this.activeCanvas().focus();
    };
    this.statuses = new Statuses(this);
    this.fonts = this.find(".fonts");
    this.fonts.addEventListener("focusout", event => {
      const dialog = event.relatedTarget?.closest("dialog[open]");
      if (!dialog) return;
      dialog.addEventListener("close", () => {
        const focused = document.activeElement;
        if (!this.closed && this.state && this.fonts.hidden &&
            (focused === document.body || dialog.contains(focused)))
          this.activeCanvas().focus({ preventScroll: true });
      }, { once: true });
    });
    const [selectFonts, retryFonts, toggleFonts] = this.fonts.querySelectorAll("button");
    selectFonts.onclick = () => this.command("selectFontIssues");
    retryFonts.onclick = () => this.command("retryFonts");
    toggleFonts.onclick = () => {
      const tab = this.tabs.get(this.active);
      tab.fontsOpen = !tab.fontsOpen;
      this.showFontIssues();
    };
    this.previews = tabPreviews(this.tabs, root);
    this.panes = [...root.querySelectorAll("section")].map((section, index) => {
      const activate = section.querySelector(".activate");
      activate.onclick = () => this.focusPane(index);
      section.querySelector(".close-pane").onclick = () => this.command("closePane", { index });
      const zoom = document.createElement("select");
      zoom.className = "zoom";
      zoom.add(new Option("", "current"));
      zoom.options[0].hidden = zoom.options[0].disabled = true;
      zoom.add(new Option("", "fit"));
      for (const level of [0.5, 1, 2]) zoom.add(new Option(level * 100 + "%", level));
      zoom.add(new Option("", "pixel-snap"));
      zoom.add(new Option("", "minimap"));
      zoom.onchange = () => {
        if (zoom.value === "pixel-snap") {
          zoom.value = "current";
          if (!this.drag && this.state && !this.state.tour) this.togglePixelSnap();
          return;
        }
        if (zoom.value === "minimap") {
          zoom.value = "current";
          if (this.compact.matches || this.drag || !this.state || this.state.tour) return;
          this.setMinimapHidden(!this.hideMinimap);
          return;
        }
        const level = zoom.value === "fit" ? null : Number(zoom.value);
        zoom.value = "current";
        this.command("zoomPane", { index, level });
      };
      const canvas = section.querySelector("canvas");
      const pane = { section, activate, zoom, map: section.querySelector(".minimap"), canvas,
        pins: section.querySelector(".comment-layer > div"), cursors: section.querySelector(".room-cursors"),
        selections: section.querySelector(".room-selections"),
        behaviourOverlay: section.querySelector(".behaviour-overlay") };
      const overlay = pane.behaviourOverlay;
      overlay.onpointerdown = event => {
        if (event.target === overlay && !event.defaultPrevented) {
          event.preventDefault();
          overlay.focus({ preventScroll: true });
        }
      };
      overlay.addEventListener("wheel", event => event.preventDefault(), { passive: false });
      canvas.addEventListener("contextlost", () => {
        pane.lost = true;
        releaseTiles(pane);
      });
      canvas.addEventListener("contextrestored", () => {
        pane.lost = false;
        if (!this.closed && this.state && index < (this.state.paneSelections?.length ?? 1))
          this.paintPane(pane, index);
      });
      return pane;
    });
    this.bindFileMenu();
    // Chromium does not always light-dismiss a popover on secondary press.
    this.dismissMapMenu = e => {
      const menu = this.find(".map-menu:popover-open, .vectorize-menu:popover-open, .comment-menu:popover-open");
      const path = e.composedPath();
      if (menu && !path.includes(menu) &&
          !(this.commentMenu?.card && path.includes(this.threadCard.querySelector('[data-action="more"]'))))
        menu.hidePopover();
    };
    document.addEventListener("pointerdown", this.dismissMapMenu, true);
    this.mobileHistory = [...root.querySelectorAll(".mobile-history > button[data-action]")];
    for (const button of this.mobileHistory) {
      button.onkeydown = event => {
        if (event.key === "Enter" && event.repeat) event.preventDefault();
      };
      button.onclick = () => {
        if (button.getAttribute("aria-disabled") === "false")
          this.events.emit("mobileCommand", button.dataset.action);
      };
    }
    this.drawerButtons = [...root.querySelectorAll(".drawer button")];
    const shell = this.find(".shell");
    this.find(".restore-panels button").onclick = () => this.command("toggleUI");
    this.bindDrawerHandle();
    this.shortWindow = matchMedia("(height < 420px)");
    this.syncHistory = () => {
      if (this.shortWindow.matches && root.activeElement?.closest(".mobile-history")) {
        this.closeFileMenu();
        this.activeCanvas().focus();
      }
      shell.classList.toggle("short", this.shortWindow.matches);
    };
    this.shortWindow.addEventListener("change", this.syncHistory);
    this.syncHistory();
    this.sidebarObserver = new ResizeObserver(() => this.updateSidebars.forEach(update => update()));
    this.sidebarObserver.observe(shell);
    this.updateSidebars = [this.bindSidebar(this.find("#layer-panel"), 0), this.bindSidebar(this.find("#design-panel"), 1)];
    this.compact = matchMedia("(width < 768px)");
    this.syncDrawer = () => {
      const focus = root.activeElement;
      const panel = focus?.closest("aside");
      if (this.compact.matches && focus?.matches(".sidebar-handle,.restore-panels button")) this.activeCanvas().focus();
      if (!this.compact.matches && (focus?.closest(".drawer,.mobile-history") || (shell.classList.contains("collapsed") && focus?.closest("aside,.pane-bar")))) {
        this.closeFileMenu();
        this.activeCanvas().focus();
      }
      this.setDrawer(this.compact.matches && panel ? panel.id : "");
      shell.classList.toggle("compact", this.compact.matches);
      if (this.language) {
        this.events.emit("toggleAvailable", !this.compact.matches);
        this.labelPanes();
      }
    };
    this.compact.addEventListener("change", this.syncDrawer);
    this.syncDrawer();
    for (const button of this.drawerButtons) {
      const id = button.getAttribute("aria-controls");
      button.onclick = event => {
        const opening = shell.dataset.drawer !== id;
        this.setDrawer(opening ? id : "");
        if (opening && event.detail === 0) {
          const panel = this.find("#" + id);
          panel.tabIndex = -1;
          panel.focus();
        } else button.focus();
      };
    }
    shell.addEventListener("keydown", event => this.behaviourKey(event), true);
    shell.addEventListener("keydown", event => {
      if (event.key === "Escape" && this.cancelDrawer()) {
        event.stopPropagation();
        return;
      }
      if (event.key !== "Escape" || !this.compact.matches || !shell.dataset.drawer ||
          !event.target.closest("aside,.drawer")) return;
      if (this.picker.matches(":popover-open")) {
        event.preventDefault();
        event.stopPropagation();
        this.paintTrigger.focus({ preventScroll: true });
        this.picker.hidePopover();
        return;
      }
      const opener = this.find('.drawer [aria-expanded="true"]');
      opener.focus();
      this.setDrawer("");
      event.stopPropagation();
    });
    // WebKit can target the shadow host itself for a canvas clipboard command.
    this.host.oncopy = this.host.oncut = this.host.onpaste = event => {
      const selection = this.textSelection;
      if (!selection || selection.changed || root.activeElement !== selection.input || !event.clipboardData || event.defaultPrevented) return;
      // Cutting the entire path would leave it without any glyphs.
      if (selection.pathQuads && event.type === "cut") return event.preventDefault();
      let text = "";
      if (event.type === "paste") {
        text = event.clipboardData.getData("text/plain");
        if (!text) return;
      } else {
        if (!selection.text) return;
        event.clipboardData.setData("text/plain", selection.text);
      }
      event.preventDefault();
      if (event.type !== "copy") {
        this.apply({ kind: "replaceText", id: selection.id, start: 0, end: selection.text.length, text });
        selection.canvas.focus({ preventScroll: true });
      }
    };
    this.file = this.find("#open-fig-file");
    this.replaceImageButton = this.find("#replace-image");
    this.bindImageCrop();
    this.instanceSwap = this.find("#instance-swap select");
    this.instanceSwap.onchange = () => {
      const componentId = this.instanceSwap.value;
      const { selection, instanceSwapTargets } = this.state ?? {};
      if (!this.busy && selection?.length === 1 && instanceSwapTargets?.some(target => target.id === componentId))
        this.apply({ kind: "instanceSwap", id: selection[0], componentId });
    };
    this.bindIconPicker();
    this.bindPhotoPicker();
    this.propertyPanels = propertyPanels.map(config => {
      const panel = this.find("#" + config.key + "-properties");
      const form = panel.querySelector(".property-create");
      const source = form.querySelector("select");
      const name = form.querySelector("input");
      name.oninput = source.onchange = () => {
        form.querySelector("button").disabled = this.busy || !source.value || !name.value.trim();
      };
      form.onsubmit = event => {
        event.preventDefault();
        const sources = this.state?.componentPropertyControls?.sources;
        if (!this.busy && name.value.trim() && sources?.some(({ id, fields }) =>
          id === source.value && fields.includes(config.field)))
          this.apply({ kind: "componentPropertyExpose", id: source.value, field: config.field, name: name.value });
      };
      return { ...config, panel };
    });
    this.nestedPanel = this.find("#nested-instances");
    this.variantInspector = new VariantInspector(this, this.find("#variant-properties"));
    this.slotInspector = new SlotInspector(this, this.find("#slot-properties"));
    this.libraryPanel = this.find("#library-panel");
    this.libraryList = this.find(".library-list");
    this.libraryPublishButton = this.find("#library-publish");
    this.libraryCheckButton = this.find("#library-check");
    this.libraryFile = this.find("#library-file");
    this.libraryPreviewBox = this.find(".library-preview");
    this.libraryPreviewStatus = this.find(".library-preview-status");
    this.libraryAssets = this.find(".library-assets");
    this.libraryChanges = this.find(".library-changes");
    this.libraryApplyButton = this.find("#library-apply");
    this.libraryCancelButton = this.find("#library-cancel");
    this.libraryPreview = null;
    this.libraryPublishButton.onclick = () => {
      const tab = this.tabs.get(this.active);
      if (!tab?.worker || !this.state || this.state.tour || this.busy) return;
      const { revision, visit } = this.state;
      this.run(async () => {
        const labels = libraryLabels[this.language];
        let file;
        try {
          file = await this.ask(tab.worker, { op: "publishLibrary", revision, visit });
        } catch (error) {
          throw error.message === "empty-library" ? Error(labels.empty) : error;
        }
        if (this.closed || this.tabs.get(this.active) !== tab) return;
        const url = URL.createObjectURL(new Blob([file.data], { type: "application/octet-stream" }));
        const link = document.createElement("a");
        link.href = url;
        link.download = tab.filename.replace(/\.fig$/i, "") + "-library.fig";
        try { link.click(); }
        finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
        this.notice(`${labels.published} ${file.manifest.name}`);
      });
    };
    let libraryChoice;
    this.libraryCheckButton.onclick = () => {
      const tab = this.tabs.get(this.active);
      if (!tab?.worker || !this.state || this.state.tour || this.busy) return;
      const { revision, visit } = this.state;
      libraryChoice = { tab, worker: tab.worker, revision, visit };
      this.libraryFile.click();
    };
    this.libraryFile.oncancel = () => { libraryChoice = undefined; };
    this.libraryFile.onchange = async () => {
      const file = this.libraryFile.files[0];
      this.libraryFile.value = "";
      const choice = libraryChoice;
      libraryChoice = undefined;
      if (!file || !choice) return;
      const { tab, worker, revision, visit } = choice;
      const isCurrent = () => !this.closed && !this.busy && this.tabs.get(this.active) === tab &&
        this.worker === worker && this.state?.revision === revision && this.state.visit === visit;
      if (!isCurrent()) return;
      if (!file.name.toLowerCase().endsWith(".fig")) return this.notice(libraryLabels[this.language].notLibrary, true);
      let data;
      try { data = await file.arrayBuffer(); } catch { return this.notice(libraryLabels[this.language].notLibrary, true); }
      if (!isCurrent()) return;
      await this.run(async () => {
        let library;
        try {
          ({ library } = await this.ask(worker, { op: "inspectLibrary", data, revision, visit }));
        } catch (error) {
          throw error.message === "not-a-library" ? Error(libraryLabels[this.language].notLibrary) : error;
        }
        if (this.closed || this.tabs.get(this.active) !== tab || this.worker !== worker) return;
        this.clearLibraryPreview();
        const selected = new Set(library.changes
          .filter(change => change.updatable && change.kind !== "unchanged")
          .map(change => change.key));
        this.libraryPreview = { tab, worker, revision, visit, summary: library, selected, urls: [] };
        this.inspectLibrary();
      });
    };
    this.libraryApplyButton.onclick = () => {
      const preview = this.libraryPreview;
      if (this.busy || !preview) return;
      const assetKeys = [...preview.selected];
      if (!assetKeys.length) return;
      const { libraryId, revisionId, expectedRevisionId } = preview.summary;
      this.clearLibraryPreview();
      this.apply({ kind: "libraryUpdate", libraryId, revisionId, assetKeys, expectedRevisionId });
    };
    this.libraryCancelButton.onclick = () => {
      this.clearLibraryPreview();
      this.inspectLibrary();
    };
    const replacement = this.find("#replacement-image");
    let imageChoice;
    this.replaceImageButton.onclick = () => {
      imageChoice = this.imageChoice();
      if (imageChoice) replacement.click();
    };
    replacement.oncancel = () => { imageChoice = undefined; };
    replacement.onchange = async () => {
      const file = replacement.files[0];
      replacement.value = "";
      const choice = imageChoice;
      if (!file || !choice) {
        imageChoice = undefined;
        return;
      }
      if (!this.currentImageChoice(choice)) {
        imageChoice = undefined;
        return;
      }
      const mimeType = file.type;
      let bytes;
      try {
        if (replacementImageTypes.includes(mimeType) && file.size && file.size <= DEFAULT_MAX_PAYLOAD_BYTES)
          bytes = new Uint8Array(await file.arrayBuffer());
      } catch { /* An unreadable file is handled like an invalid image. */ }
      if (imageChoice !== choice) return;
      imageChoice = undefined;
      if (!this.currentImageChoice(choice)) return;
      if (!bytes) return this.notice(imageReplacementLabels[this.language][1], true);
      this.activeCanvas().focus({ preventScroll: true });
      const { tab, nodeId } = choice;
      await this.canvasTransfer("replaceImage", { doc: tab, nodeId, bytes, mimeType, resetCrop: false });
    };
    this.find(".layers").addEventListener("pointerdown", event => {
      if (event.button !== 0 || this.busy || this.editing || !this.state || this.state.tour) return;
      const source = event.target.closest("button[data-layer]");
      if (!source) return;
      this.cancelLayerDrag();
      const drag = {
        id: source.dataset.layer,
        pointer: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        moved: false,
        target: null,
        mode: null,
      };
      const clearDrop = () => {
        for (const el of this.find(".layers").querySelectorAll("[data-drop]")) delete el.dataset.drop;
      };
      const dropIntent = (target, mode) => {
        const tree = layerTree(this.state.rows, this.state.page, this.tabs.get(this.active).collapsedLayers);
        const sourceItem = tree.find(item => item.row.id === drag.id);
        const targetItem = tree.find(item => item.row.id === target);
        if (!sourceItem || !targetItem) return;
        const isFlex = id => tree.some(({ row }) => row.id === id && row.flexLayout);
        const parentId = mode === "into" ? target : targetItem.parentId;
        if (isFlex(sourceItem.parentId) || isFlex(parentId)) {
          const from = sourceItem.row.childOrderIndex, to = targetItem.row.childOrderIndex;
          if (mode === "into" || sourceItem.parentId !== parentId || from == null || to == null) return;
          const value = to + Number(mode === "after") - Number(from < to);
          if (value !== from) return { kind: "layout", id: drag.id, field: "childOrder", value };
          return;
        }
        const index = mode === "into" ? 0 : targetItem.index + Number(mode === "after") -
          Number(sourceItem.parentId === parentId && sourceItem.index < targetItem.index);
        return { kind: "reparent", id: drag.id, parentId, index };
      };
      const onMove = moveEvent => {
        if (moveEvent.pointerId !== drag.pointer || this.layerDrag !== drag) return;
        if (!drag.moved && Math.hypot(moveEvent.clientX - drag.startX, moveEvent.clientY - drag.startY) < 4) return;
        drag.moved = true;
        clearDrop();
        const hit = this.host.shadowRoot.elementFromPoint(moveEvent.clientX, moveEvent.clientY)?.closest?.(".layers button[data-layer]");
        drag.target = null;
        drag.mode = null;
        if (hit && hit.dataset.layer !== drag.id) {
          const rect = hit.getBoundingClientRect();
          const ratio = rect.height ? (moveEvent.clientY - rect.top) / rect.height : 0.5;
          const mode = hit.classList.contains("frame") && ratio >= 0.25 && ratio <= 0.75
            ? "into" : (ratio < 0.5 ? "before" : "after");
          if (dropIntent(hit.dataset.layer, mode)) {
            drag.target = hit.dataset.layer;
            drag.mode = mode;
            hit.dataset.drop = mode;
          }
        }
      };
      const onKey = keyEvent => {
        if (keyEvent.key === "Escape") {
          keyEvent.preventDefault();
          this.cancelLayerDrag();
        }
      };
      const finish = endEvent => {
        if (endEvent && endEvent.pointerId !== drag.pointer) return;
        if (this.layerDrag !== drag) return;
        const commit = endEvent?.type === "pointerup" && drag.moved && this.state;
        const { target, mode } = drag;
        this.cancelLayerDrag();
        if (!commit) return;
        this.suppressLayerClick = true;
        setTimeout(() => { this.suppressLayerClick = false; }, 0);
        const intent = target && dropIntent(target, mode);
        if (intent) this.apply(intent);
      };
      drag.cleanup = () => {
        clearDrop();
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", finish);
        window.removeEventListener("pointercancel", finish);
        window.removeEventListener("keydown", onKey, true);
        window.removeEventListener("blur", finish);
      };
      this.layerDrag = drag;
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", finish);
      window.addEventListener("pointercancel", finish);
      window.addEventListener("keydown", onKey, true);
      window.addEventListener("blur", finish);
    });
    this.boxOptions = this.find(".text-box-options");
    this.axisGroup = this.find(".font-axes");
    this.textLengths = this.find(".text-lengths");
    this.heightMode = this.textLengths.querySelector("select");
    this.textLengthInputs = [...this.textLengths.querySelectorAll("input")];
    this.fontFamily = this.find(".font-family select");
    this.fontFace = this.find('[data-property="fontFace"]');
    this.fontSize = this.find(".font-size input");
    this.truncation = this.find(".truncation");
    this.paragraphLengths = this.find(".paragraph-lengths");
    this.spacingInputs = [...this.paragraphLengths.querySelectorAll("input")];
    this.maxLines = this.truncation.querySelector("input");
    this.boxMenus = [...this.boxOptions.querySelectorAll("select"), ...this.truncation.querySelectorAll("select")];
    this.alignment = this.find(".text-alignment");
    const [horizontal, vertical] = this.alignment.children;
    const styleButton = (group, value, path) => {
      const button = document.createElement("button");
      button.type = "button";
      button.value = value;
      button.innerHTML = `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor"
        stroke-width="1.5" aria-hidden="true"><path d="${path}"/></svg>`;
      group.append(button);
      return button;
    };
    this.alignButtons = [
      styleButton(horizontal, "LEFT", "M1 2h14M1 6h9M1 10h14M1 14h9"),
      styleButton(horizontal, "CENTER", "M1 2h14M4 6h8M1 10h14M4 14h8"),
      styleButton(horizontal, "RIGHT", "M1 2h14M6 6h9M1 10h14M6 14h9"),
      styleButton(horizontal, "JUSTIFIED", "M1 2h14M1 6h14M1 10h14M1 14h14"),
      styleButton(vertical, "TOP", "M1 2h14M8 15V5M4 9l4-4 4 4"),
      styleButton(vertical, "CENTER", "M1 8h14M8 0v5M5 2l3 3 3-3M8 16v-5M5 14l3-3 3 3"),
      styleButton(vertical, "BOTTOM", "M1 14h14M8 1v10M4 7l4 4 4-4"),
    ];
    for (const group of [horizontal, vertical]) {
      this.alignmentTabStop(group);
      group.addEventListener("focusin", event => this.alignmentTabStop(group, event.target));
      group.addEventListener("focusout", event => {
        if (!group.contains(event.relatedTarget)) this.alignmentTabStop(group);
      });
      group.addEventListener("keydown", event => {
        if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
        const choices = [...group.querySelectorAll("button:enabled")];
        const index = choices.indexOf(event.target);
        if (index < 0) return;
        let next;
        if (event.key === "Home") next = 0;
        else if (event.key === "End") next = choices.length - 1;
        else if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
          const forward = (event.key === "ArrowRight") !== (getComputedStyle(group).direction === "rtl");
          next = (index + (forward ? 1 : -1) + choices.length) % choices.length;
        } else return;
        event.preventDefault();
        choices[next].focus({ preventScroll: true });
      });
    }
    this.lists = this.find(".text-lists");
    const group = this.lists.firstElementChild;
    this.listButtons = [
      styleButton(group, "NONE", "M2 8h12"),
      styleButton(group, "UNORDERED", "M1 3h2m2 0h10M1 8h2m2 0h10M1 13h2m2 0h10"),
      styleButton(group, "ORDERED", "M1 3l2-1v5M1 10q3-2 3 0l-3 4h4M6 4h9M6 12h9"),
      styleButton(group, "CHECKLIST", "M1 4l2 2 3-4M7 4h8M1 10h4v4H1zM7 12h8"),
    ];
    this.hangingList = styleButton(this.lists, "hangingList", "M1 2h14M1 14h14M5 5L2 8l3 3M7 6h8M7 10h8");
    this.caseGroup = this.find(".text-case");
    this.caseSelect = this.caseGroup.querySelector("select");
    this.decorations = this.find(".decorations");
    this.faceButtons = [...this.decorations.querySelectorAll("button[data-face]")];
    this.decorationButtons = [...this.decorations.querySelectorAll("button:not([data-face])")];
    this.colorGroup = this.find(".decoration-color");
    this.colorHex = this.colorGroup.querySelector("input");
    this.colorToggle = this.colorGroup.querySelector("button:last-child");
    this.paintTrigger = this.colorGroup.querySelector(".paint-trigger");
    this.picker = this.find(".paint-picker");
    this.eyedropper = this.picker.querySelector('[data-test-id="color-eyedropper"]');
    this.area = this.picker.querySelector(".paint-area");
    [this.hue, this.alpha] = this.picker.querySelectorAll('[type="range"]');
    this.paintTracks = this.picker.querySelector(".paint-tracks");
    this.modelSliders = [...this.paintTracks.querySelectorAll("input")];
    this.paintFormat = this.picker.querySelector("select");
    this.paintFormat.onchange = () => {
      // End the old channel draft before relabeling its input.
      this.paintFormat.focus({ preventScroll: true });
      for (const slider of this.modelSliders) slider.edit = null;
      this.inspectTypography();
      this.placePicker();
    };
    this.channels = [...this.picker.querySelectorAll("[data-channel]")];
    this.underlineOptions = this.find(".underline-options");
    this.underlineStyle = this.underlineOptions.querySelector("select");
    this.features = this.find(".font-features");
    this.figureMenus = [...this.features.querySelectorAll("select")];
    this.featureButtons = [...this.features.querySelectorAll("[data-feature]")];
    this.moreFeatures = this.find(".more-features");
    this.namedGroups = [...this.features.querySelectorAll(".named-features")];
    this.moreFeatures.onclick = () => {
      this.moreFeatures.setAttribute("aria-expanded", String(this.moreFeatures.getAttribute("aria-expanded") !== "true"));
      this.inspectTypography();
    };
    this.skipInk = this.underlineOptions.querySelector("button");
    this.lengthModes = [...this.underlineOptions.querySelectorAll(".underline-length select")];
    this.lengthInputs = [...this.underlineOptions.querySelectorAll(".underline-length input")];
    this.typography = [...this.boxMenus, this.fontFamily, this.fontFace, this.heightMode, this.maxLines, this.fontSize, ...this.textLengthInputs, ...this.spacingInputs, ...this.alignButtons, ...this.listButtons, this.hangingList, this.caseSelect, ...this.faceButtons, ...this.decorationButtons, this.underlineStyle, ...this.lengthInputs, ...this.lengthModes, ...this.featureButtons, this.moreFeatures, ...this.figureMenus, this.skipInk, this.paintTrigger, this.colorHex, this.colorToggle, this.eyedropper, this.area, this.hue, this.alpha, this.paintFormat, ...this.channels, ...this.modelSliders];
    const bindControl = control => {
      control.onpointerdown = event => {
        if (!this.textSelection) return;
        // WebKit blurs a button on mouse down. Keep the editor active
        // until the click, but let a native popup take focus.
        if (control.matches("select")) control.focus({ preventScroll: true });
        else event.preventDefault();
      };
      control.onkeydown = event => {
        // Enter activates on keydown. Its repeats will reach the
        // textarea after the button returns focus to the selection.
        if (event.key === "Enter" && control.matches("button") && this.textSelection)
          this.textSelection.decorationEnter = true;
        if (event.key === "Escape" && this.textSelection) {
          event.stopPropagation();
          this.textSelection.input.focus({ preventScroll: true });
        }
      };
      control.onblur = event => {
        if (root.activeElement === control || this.isLabelFormatControl(event.relatedTarget)) return;
        const label = this.textSelection;
        if (label && event.relatedTarget !== label.input) this.finishLabelInput();
      };
    };
    this.typography.forEach(bindControl);
    const applyStyle = (toggle, input, destination, preview) => {
      const id = this.state?.textTarget;
      if (!id || (this.busy && !this.editing && !this.retainingLabel)) return this.inspectTypography();
      const label = this.textSelection;
      if (label) {
        if (this.typography.includes(destination)) this.formatDestination = destination;
        else label.input.focus({ preventScroll: true });
        if (label === this.textSelection && !label.preedit && !label.linking)
          return this.formatLabel(label, toggle, undefined, input, preview);
        return;
      }
      const format = { kind: "formatText", id, toggle, layer: true, start: 0, end: 0, input };
      if (preview?.ready) {
        this.holdStylePreview(preview);
        preview.intent = format;
      }
      if (this.editing) this.pendingEdits.push({ format });
      else this.apply(format);
      // Another relative entry can start before the worker replies.
      if (toggle === "fontAxis" || toggle === "decorationColor" || toggle === "maxLines" || toggle === "fontSize" || [...this.textLengthInputs, ...this.spacingInputs].some(field => field.dataset.property === toggle) || this.lengthModes.some(mode => mode.dataset.property === toggle)) this.inspectTypography();
    };
    for (const menu of [...this.boxMenus, this.fontFamily, this.fontFace, this.heightMode, ...this.figureMenus]) menu.onchange = () => applyStyle(menu.dataset.property, menu.value);
    this.hangingList.onclick = () => {
      const on = this.hangingList.getAttribute("aria-pressed") !== "true";
      applyStyle("hangingList", on);
      if (this.editing) this.hangingList.setAttribute("aria-pressed", String(on));
    };
    for (const button of this.alignButtons)
      button.onclick = event => applyStyle(button.parentElement.dataset.property, button.value, event.detail === 0 ? button : null);
    for (const button of this.listButtons)
      button.onclick = () => applyStyle(button.parentElement.dataset.property, button.value);
    this.caseSelect.onchange = () => this.caseSelect.selectedOptions[0]?.disabled
      ? this.inspectTypography() : applyStyle("case", this.caseSelect.value);
    for (const button of this.faceButtons) button.onclick = () => applyStyle("face", button.value);
    for (const button of this.decorationButtons) button.onclick = () => applyStyle("decoration", button.value);
    this.colorToggle.onclick = () => applyStyle("decorationColor", this.customPaint ? null : "TEXT");
    this.underlineStyle.onchange = () => applyStyle("decorationStyle", this.underlineStyle.value);
    for (const mode of this.lengthModes) mode.onchange = () => {
      const style = this.textSelection?.caseStyle ?? this.state;
      const metric = mode.dataset.property === "textDecorationThickness" ? "thickness" : "offset";
      const fixed = Math.round(style.automaticUnderline[metric] * 100) / 100;
      applyStyle(mode.dataset.property, mode.value === "AUTO" ? null : fixed);
    };
    const picker = this.picker, trigger = this.paintTrigger;
    const pick = this.eyedropper, target = picker.querySelector(".sample-target");
    // A press on this transparent part of the popover samples the canvas
    // without light-dismiss, caret movement or selecting the sampled layer.
    let sampling;
    const surface = picker.querySelector(".paint-picker-surface");
    surface.onpointerdown = event => {
      if (sampling && event.target === surface) event.preventDefault();
    };
    const loupe = picker.querySelector(".sample-loupe");
    const hideLoupe = () => {
      if (sampling) sampling.hover = null;
      target.style.cursor = "";
      loupe.hidden = true;
    };
    const cancelSample = () => {
      hideLoupe();
      sampling = null;
      this.finishSampleEdit?.(true);
      this.finishSampleEdit = null;
      target.hidden = true;
      pick.setAttribute("aria-pressed", "false");
    };
    picker.onbeforetoggle = event => {
      if (event.newState === "closed") cancelSample();
    };
    // WebKit otherwise blurs the button before its second click.
    pick.onpointerdown = event => event.preventDefault();
    pick.onclick = () => {
      pick.focus({ preventScroll: true });
      if (sampling) return cancelSample();
      const pane = this.panes[this.state.activePane ?? 0];
      if (!this.shownPaint || pane.scale < minZoom) return;
      const box = pane.canvas.getBoundingClientRect();
      Object.assign(target.style, { left: box.left + "px", top: box.top + "px",
        width: box.width + "px", height: box.height + "px" });
      const request = sampling = { pane, worker: this.worker, state: this.state, label: this.textSelection };
      // Moving focus from a channel can start a commit. Bind only to
      // that edit's settled projection, keeping an early click queued.
      if (this.busy) request.ready = new Promise(resolve => {
        this.finishSampleEdit = failed => {
          if (sampling === request) {
            const before = request.state, after = this.state;
            if (failed || !after || before.page !== after.page || before.visit !== after.visit ||
                before.textTarget !== after.textTarget || before.activePane !== after.activePane ||
                request.worker !== this.worker || request.label !== this.textSelection) cancelSample();
            else request.state = after;
          }
          resolve();
        };
      });
      target.hidden = false;
      pick.setAttribute("aria-pressed", "true");
    };
    const leavePick = pick.onblur;
    pick.onblur = event => {
      cancelSample();
      leavePick(event);
    };
    const keyPick = pick.onkeydown;
    pick.onkeydown = event => {
      if (event.key !== "Escape" || (!sampling && !event.repeat)) return keyPick(event);
      event.preventDefault();
      event.stopPropagation();
      cancelSample();
    };
    const currentSample = request => sampling === request && request.worker === this.worker &&
      request.state === this.state && request.label === this.textSelection &&
      !this.closed && !pick.disabled && picker.matches(":popover-open");
    const sampleAt = ({ pane, worker, state }, point, op) => {
      const rect = pane.canvas.getBoundingClientRect();
      const x = point.clientX - rect.left, y = point.clientY - rect.top;
      if (x < 0 || x >= rect.width || y < 0 || y >= rect.height) return;
      return this.ask(worker, { op, page: state.page, revision: state.revision, visit: state.visit,
        scale: pane.scale, x: (x - pane.left) / pane.scale, y: (y - pane.top) / pane.scale });
    };
    // At most one grid request in flight. Skip intermediate pointer moves
    // and discard replies after leaving the canvas or committing a pick.
    const drawLoupe = async request => {
      let point;
      try {
        if (request.ready) await request.ready;
        if (!currentSample(request) || !request.hover || request.pending) return;
        point = request.hover;
        const result = await sampleAt(request, point, "sampleLoupe");
        if (!currentSample(request) || !request.hover || request.pending) return;
        if (!result?.pixels) return hideLoupe();
        const data = new Uint8ClampedArray(result.pixels);
        const wide = request.state.colorSpace === "display-p3";
        const image = new ImageData(data, 9, 9, { colorSpace: wide ? "display-p3" : "srgb" });
        loupe.firstElementChild.getContext("2d").putImageData(image, 0, 0);
        const color = rgba255ToColor(...data.slice(4 * 40, 4 * 40 + 3));
        const hex = colorToHexRaw(color);
        loupe.lastElementChild.textContent = hex;
        loupe.style.setProperty("--sample", wide ? pickerCSS(color) : "#" + hex);
        target.style.cursor = "none";
        loupe.hidden = false;
      } catch {
        if (sampling === request) hideLoupe();
      } finally {
        request.drawing = false;
        if (currentSample(request) && !request.pending && request.hover && request.hover !== point)
          scheduleLoupe(request);
      }
    };
    const scheduleLoupe = request => {
      if (request.drawing) return;
      request.drawing = true;
      requestAnimationFrame(() => drawLoupe(request));
    };
    target.onpointerleave = hideLoupe;
    target.onpointermove = event => {
      if (!sampling || sampling.pending) return;
      const { clientX, clientY } = event;
      if (sampling.hover?.clientX === clientX && sampling.hover.clientY === clientY) return;
      sampling.hover = { clientX, clientY };
      loupe.style.transform = "translate(" + (clientX - 42) + "px," + (clientY - 42) + "px)";
      scheduleLoupe(sampling);
    };
    target.onpointerdown = async event => {
      event.preventDefault();
      if (event.button || !sampling || sampling.pending) return;
      const request = sampling;
      request.pending = true;
      hideLoupe();
      if (request.ready) await request.ready;
      if (sampling !== request) return;
      if (!currentSample(request)) return cancelSample();
      try {
        const result = await sampleAt(request, event, "sampleColor");
        if (result?.color && currentSample(request) && this.shownPaint)
          applyStyle("decorationColor", { ...result.color, a: this.shownPaint.a }, pick);
      } catch {
        // The document may have advanced before the sample reached the worker.
      } finally {
        if (sampling === request) cancelSample();
      }
    };
    trigger.onclick = event => {
      event.preventDefault();
      if (picker.matches(":popover-open")) {
        this.textSelection?.input.focus({ preventScroll: true });
        return picker.hidePopover();
      }
      if (!this.shownPaint) return;
      for (const slider of this.modelSliders) slider.edit = null;
      // OpenPencil mounts a fresh format selector on each open.
      this.paintFormat.value = "rgb";
      this.syncChannels(this.shownPaint);
      this.areaPoint = null;
      this.areaHue = paintHSB(this.shownPaint).h;
      this.syncArea(this.shownPaint);
      picker.showPopover({ source: trigger });
      this.syncPickerProfile(this.shownPaint);
      this.placePicker();
      this.channels[0].focus({ preventScroll: true });
      // The first field receives keyboard focus before any pointer press.
      if (this.styleDraft?.field === this.channels[0]) this.channels[0].setAttribute("data-scrub", "");
    };
    const areaPaint = (color, x, y) => {
      const s = Math.max(0, Math.min(100, x)), b = Math.max(0, Math.min(100, y));
      this.positionArea(s, b);
      const rgb = convertToRgb({ space: "hsb", h: this.areaHue, s, b, alpha: color.a });
      const paint = rgba255ToColor(rgb.r, rgb.g, rgb.b, rgb.alpha);
      this.areaHex = colorToHexRaw(paint);
      return paint;
    };
    this.commitPaintPress = () => this.styleDraft?.releaseSlider?.(true);
    window.addEventListener("blur", this.commitPaintPress);
    for (const slider of [this.area, this.hue, this.alpha, ...this.modelSliders]) {
      const paintAt = color => {
        if (slider === this.hue) return paintWithHue(color, slider.valueAsNumber);
        if (slider === this.alpha) return { ...color, a: slider.valueAsNumber / 100 };
        // Reka retains the native channel values on a slider's own
        // updates. RGB loses hue at gray and saturation at black.
        const base = slider.edit?.model ?? paintChannels(color, this.paintFormat.value);
        const model = { ...base, [slider.dataset.axis]: slider.valueAsNumber, alpha: color.a };
        const rgb = convertToRgb(model);
        const paint = rgba255ToColor(rgb.r, rgb.g, rgb.b, rgb.alpha);
        const edit = { slider, model };
        if (this.styleDraft?.field === slider) this.styleDraft.track = edit;
        else slider.edit = edit;
        return paint;
      };
      // Keep a press out of history until release. Own the pointer so
      // cancelling also stops the browser from changing the thumb.
      const moveSlider = event => {
        const draft = this.styleDraft;
        if (draft?.field !== slider || draft.pointer !== event.pointerId) return;
        const box = slider.getBoundingClientRect();
        const x = (event.clientX - box.left) / box.width;
        if (slider === this.area) {
          draft.paint = areaPaint(draft.color, 100 * x, 100 * (box.bottom - event.clientY) / box.height);
        } else {
          slider.value = Number(slider.max) * x;
          draft.paint = paintAt(draft.color);
          if (slider !== this.alpha) this.syncArea(draft.paint);
        }
        this.syncChannels(draft.paint);
        this.syncPickerProfile(draft.paint);
        this.previewStyle(draft, draft.paint);
      };
      const releaseSlider = commit => {
        const draft = this.styleDraft;
        if (draft?.field !== slider) return;
        this.styleDraft = null;
        if (!commit) {
          this.modelSliders.forEach((track, i) => { track.edit = draft.trackEdits[i]; });
          this.areaHue = draft.areaHue;
          this.areaPoint = draft.areaPoint;
          this.areaHex = draft.areaHex;
        }
        if (slider.hasPointerCapture(draft.pointer)) slider.releasePointerCapture(draft.pointer);
        draft.raster?.bitmap.close();
        if (draft.ready && !this.closed) this.paint();
        if (commit && ["r", "g", "b", "a"].some(k => draft.paint[k] !== draft.color[k]) && draft.tab === this.active &&
            draft.id === this.state?.textTarget && draft.label === this.textSelection)
          applyStyle("decorationColor", draft.paint, slider);
        this.inspectTypography();
      };
      slider.onpointerdown = event => {
        event.preventDefault();
        if (event.button || !event.isPrimary || this.styleDraft?.pointer != null) return;
        slider.focus({ preventScroll: true });
        if (root.activeElement !== slider || !this.shownPaint) return;
        this.styleDraft = { field: slider, key: "decorationColor", pointer: event.pointerId, color: this.shownPaint,
          trackEdits: this.modelSliders.map(track => track.edit),
          areaHue: this.areaHue, areaPoint: this.areaPoint, areaHex: this.areaHex, releaseSlider,
          id: this.state.textTarget, tab: this.active, label: this.textSelection };
        slider.setPointerCapture(event.pointerId);
        moveSlider(event);
      };
      slider.onpointermove = moveSlider;
      slider.onpointerup = slider.onpointercancel = slider.onlostpointercapture = event => {
        if (this.styleDraft?.pointer === event.pointerId) releaseSlider(event.type === "pointerup");
      };
      const leaveSlider = slider.onblur;
      slider.onblur = event => {
        if (!event.relatedTarget && !document.hasFocus()) return;
        releaseSlider(false);
        leaveSlider(event);
      };
      picker.addEventListener("beforetoggle", event => { if (event.newState === "closed") releaseSlider(false); });
      slider.onkeydown = event => {
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          if (event.repeat) return;
          if (this.styleDraft?.field === slider) return releaseSlider(false);
          (this.textSelection?.input ?? trigger).focus({ preventScroll: true });
          picker.hidePopover();
        } else if (this.styleDraft?.field === slider) event.preventDefault();
        else if (slider === this.area && this.shownPaint) {
          const delta = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1],
            Home: [-10, 0], End: [10, 0], PageUp: [0, 10], PageDown: [0, -10] }[event.key];
          if (!delta) return;
          event.preventDefault();
          event.stopPropagation();
          const step = event.shiftKey ? 10 : 1;
          const { s, b } = this.areaPoint;
          const paint = areaPaint(this.shownPaint, s + delta[0] * step, b + delta[1] * step);
          if (this.areaPoint.s !== s || this.areaPoint.b !== b) applyStyle("decorationColor", paint, slider);
        } else if (slider !== this.area && this.shownPaint) {
          const page = { PageUp: 1, PageDown: -1 }[event.key];
          const arrow = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[event.key];
          const direction = page ?? (event.shiftKey ? arrow : undefined);
          if (!direction) return;
          event.preventDefault();
          event.stopPropagation();
          const previous = slider.value;
          slider.stepUp(direction * 10);
          if (slider.value !== previous) slider.oninput();
        }
      };
      slider.oninput = () => {
        if (this.shownPaint && this.styleDraft?.field !== slider)
          applyStyle("decorationColor", paintAt(this.shownPaint), slider);
      };
    }
    const wireScrub = (field, min, step) => {
      // Only the initial press scrubs. Once editing, use native caret
      // placement and selection until focus leaves the number.
      field.onpointerdown = event => {
        if (event.button) return;
        if (this.styleDraft?.drag || event.isPrimary === false) return event.preventDefault();
        if (root.activeElement === field && !field.hasAttribute("data-scrub")) return;
        event.preventDefault();
        field.focus({ preventScroll: true });
        const draft = this.styleDraft;
        if (draft?.field !== field) return;
        field.removeAttribute("data-scrub");
        draft.drag = startNumberScrub(field, event);
      };
      field.onpointermove = event => {
        const draft = this.styleDraft, drag = draft?.drag;
        if (draft?.field !== field || drag?.pointer !== event.pointerId) return;
        const steps = scrubSteps(drag, event.clientX);
        if (steps === undefined) return;
        field.style.cursor = "ew-resize";
        const value = normalizeNumberValue(Math.min(draft.max ?? Infinity, Math.max(min, draft.current + steps * step)));
        field.value = String(value);
        const underline = this.lengthInputs.includes(field);
        draft.changed = draft.mixed || (underline
          ? field.lengthValue == null || value !== normalizeNumberValue(draft.current)
          : value !== draft.current);
        if (!draft.color) return this.previewStyle(draft, value);
        draft.previewOrigin ??= { areaHue: this.areaHue, areaPoint: this.areaPoint, hue: this.hue.value };
        const model = channelModel(draft, value), paint = channelPaint(draft, value, model);
        this.syncPaintControls(paint, model, draft.previewOrigin);
        this.previewStyle(draft, paint);
      };
      field.onpointerup = field.onpointercancel = field.onlostpointercapture = event => {
        const draft = this.styleDraft, drag = draft?.drag;
        if (draft?.field !== field || drag?.pointer !== event.pointerId) return;
        delete draft.drag;
        if (event.type !== "pointerup") draft.changed = false;
        else if (!drag.moved) return field.select();
        if (draft.label) draft.label.input.focus({ preventScroll: true });
        else field.blur();
      };
    };
    const stopScrub = (field, draft) => {
      field.style.cursor = "";
      if (draft.drag) {
        draft.changed = false;
        if (field.hasPointerCapture(draft.drag.pointer)) field.releasePointerCapture(draft.drag.pointer);
      }
    };
    for (const field of this.channels) {
      wireScrub(field, 0, 1);
      const begin = () => {
        const color = this.shownPaint;
        if (!color) return;
        const channel = field.dataset.channel, format = this.paintFormat.value;
        const max = channel === "a" ? 100 : format === "rgb" ? 255 : channel === "h" ? 360 : 100;
        this.styleDraft = { field, key: "decorationColor", color, channel, format, max, current: Number(field.value),
          id: this.state.textTarget, tab: this.active, label: this.textSelection };
        field.select();
      };
      field.onfocus = begin;
      const clear = draft => {
        this.styleDraft = null;
        stopScrub(field, draft);
        if (!draft.changed && draft.previewOrigin) {
          const { areaHue, areaPoint, hue } = draft.previewOrigin;
          this.areaHue = areaHue;
          this.areaPoint = areaPoint;
          this.hue.value = hue;
        }
        draft.raster?.bitmap.close();
        if (draft.ready && !this.closed) this.paint();
      };
      const number = draft => {
        const parsed = evaluateNumberExpression(field.value, draft);
        return parsed.ok ? Math.min(draft.max, Math.max(0, parsed.value)) : undefined;
      };
      field.oninput = () => {
        const draft = this.styleDraft;
        if (draft?.field !== field) return;
        field.removeAttribute("data-scrub");
        draft.changed = true;
        const value = number(draft);
        if (value !== undefined) this.previewStyle(draft, channelPaint(draft, value));
      };
      field.onkeydown = event => {
        const draft = this.styleDraft;
        if (event.isComposing || draft?.field !== field) return;
        if (event.key !== "Escape") field.removeAttribute("data-scrub");
        if (["ArrowUp", "ArrowDown"].includes(event.key)) {
          event.preventDefault();
          event.stopPropagation();
          field.value = stepNumberValue(number(draft) ?? draft.current, event.key === "ArrowUp" ? 1 : -1, 1, event, 0, draft.max);
          field.select();
          field.oninput();
        } else if (["Escape", "Enter"].includes(event.key)) {
          event.preventDefault();
          event.stopPropagation();
          if (event.key === "Escape") {
            if (event.repeat) return;
            draft.changed = false;
            if (draft.drag) {
              clear(draft);
              this.inspectTypography();
              begin();
              field.setAttribute("data-scrub", "");
              return;
            }
          } else if (this.textSelection) this.textSelection.decorationEnter = true;
          (this.textSelection?.input ?? trigger).focus({ preventScroll: true });
          picker.hidePopover();
        }
      };
      const leave = field.onblur;
      field.onblur = event => {
        field.removeAttribute("data-scrub");
        const draft = this.styleDraft;
        if (draft?.field === field) {
          clear(draft);
          const value = number(draft);
          if (draft.changed && value !== undefined && value !== draft.current && draft.tab === this.active &&
              draft.id === this.state?.textTarget && draft.label === this.textSelection) {
            const next = channelPaint(draft, value);
            if (["r", "g", "b", "a"].some(k => next[k] !== draft.color[k]))
              draft.commit = applyStyle("decorationColor", next, event.relatedTarget);
          }
          this.inspectTypography();
        }
        leave(event);
      };
    }
    const hexField = this.colorHex;
    hexField.onpointerdown = event => {
      if (!event.button && root.activeElement !== hexField) {
        event.preventDefault();
        hexField.focus({ preventScroll: true });
      }
    };
    hexField.onfocus = () => {
      const current = this.shownPaint;
      this.styleDraft = { field: hexField, current, id: this.state.textTarget, tab: this.active, label: this.textSelection };
      hexField.select();
    };
    const leaveColor = hexField.onblur;
    hexField.onblur = event => {
      const draft = this.styleDraft;
      if (draft?.field === hexField) {
        this.styleDraft = null;
        const { current } = draft;
        if (current && !draft.cancel && draft.tab === this.active && draft.id === this.state?.textTarget &&
            draft.label === this.textSelection && hexField.value !== colorToHexRaw(current)) {
          const value = parseColor(hexField.value.startsWith("#") ? hexField.value : "#" + hexField.value);
          if (["r", "g", "b"].some(key => value[key] !== current[key]))
            draft.commit = applyStyle("decorationColor", { ...value, a: current.a }, event.relatedTarget);
        }
        this.inspectTypography();
      }
      leaveColor(event);
    };
    hexField.onkeydown = event => {
      if (event.isComposing || !["Enter", "Escape"].includes(event.key) || this.styleDraft?.field !== hexField) return;
      event.preventDefault();
      event.stopPropagation();
      if (event.key === "Escape") this.styleDraft.cancel = true;
      else if (this.textSelection) this.textSelection.decorationEnter = true;
      if (this.textSelection) this.textSelection.input.focus({ preventScroll: true });
      else hexField.blur();
    };
    const wireNumber = (field, i, axis) => {
      const underline = this.lengthInputs.includes(field);
      const length = this.textLengthInputs.includes(field);
      const size = field === this.fontSize;
      const lines = field === this.maxLines;
      const spacing = this.spacingInputs.includes(field);
      const key = axis ? "fontAxis" : field.dataset.property ?? this.lengthModes[i].dataset.property;
      const min = axis ? axis.min : lines || size ? 1 : key === "letterSpacing" ? -Infinity : key === "textUnderlineOffset" ? -1000 : 0;
      const max = lines ? 0x7fffffff : size ? 1000 : axis?.max;
      const step = lines || size || length || spacing || axis ? 1 : 0.5;
      const normalize = value => lines ? Math.min(max, Math.max(1, Math.round(value))) :
        normalizeNumberValue(Math.min(max ?? Infinity, Math.max(min, value)));
      const parse = draft => {
        const text = field.value.trim();
        const suffix = length ? (text.match(/(?:px|%)$/i)?.[0].toLowerCase() ?? "") : "";
        const source = text.slice(0, text.length - suffix.length);
        // Relative expressions use the focus-time value, even after a step changes the unit.
        return { ...evaluateNumberExpression(source, { current: draft.current, mixed: draft.mixed, max: size || axis ? max : undefined }), suffix };
      };
      wireScrub(field, min, step);
      field.onfocus = () => {
        const style = this.textSelection?.caseStyle ?? this.state;
        const current = field.lengthValue ?? (lines ? 1 : size || length || spacing ? 0 : Math.round(style.automaticUnderline[i ? "offset" : "thickness"] * 100) / 100);
        const mixed = field.dataset.binding === "mixed" || (spacing && field.lengthValue == null);
        this.styleDraft = { field, key, current, max, mixed, axis: axis?.tag, unit: field.lengthUnit, id: this.state.textTarget, tab: this.active, label: this.textSelection };
        field.value = mixed ? "" : String(current);
        field.select();
      };
      field.oninput = () => {
        const draft = this.styleDraft;
        if (draft?.field !== field) return;
        draft.changed = true;
        if (Number.isFinite(Number(field.value)) && /^\s*[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?\s*$/i.test(field.value))
          this.previewStyle(draft, normalize(Number(field.value)));
      };
      field.onkeydown = event => {
        const draft = this.styleDraft;
        if (draft?.field !== field || event.isComposing) return;
        if (["ArrowUp", "ArrowDown"].includes(event.key)) {
          event.preventDefault();
          event.stopPropagation();
          const parsed = parse(draft);
          const next = normalize(stepNumberValue(parsed.ok ? parsed.value : draft.workingValue ?? draft.current,
            event.key === "ArrowUp" ? 1 : -1, step, event, min, max));
          field.value = String(next) + parsed.suffix;
          draft.changed = true;
          this.previewStyle(draft, next, parsed.suffix);
        } else if (event.key === "Escape" || event.key === "Enter") {
          event.preventDefault();
          event.stopPropagation();
          if (event.key === "Escape") draft.changed = false;
          else if (this.textSelection) this.textSelection.decorationEnter = true;
          if (this.textSelection) this.textSelection.input.focus({ preventScroll: true });
          else field.blur();
        }
      };
      const leave = field.onblur;
      field.onblur = event => {
        const draft = this.styleDraft;
        if (draft?.field === field) {
          this.styleDraft = null;
          stopScrub(field, draft);
          const parsed = parse(draft);
          if (draft.changed && parsed.ok && Number.isFinite(Math.fround(size ? normalize(parsed.value) : parsed.value)) &&
              draft.tab === this.active && draft.id === this.state?.textTarget && draft.label === this.textSelection) {
            const value = normalize(parsed.value);
            const label = draft.label;
            const nonEmptyRange = label && (label.changed
              ? label.input.selectionStart !== label.input.selectionEnd
              : label.text.length > 0);
            const shouldApply = underline && label
              ? nonEmptyRange || field.lengthValue == null || value !== normalize(draft.current)
              : axis || length || size || draft.label || draft.mixed || value !== draft.current || field.lengthValue == null;
            if (shouldApply)
              draft.commit = applyStyle(key, this.lengthInput(draft, value, parsed.suffix), event.relatedTarget, draft);
          }
          if (this.styleCommitPreview !== draft) {
            draft.raster?.bitmap.close();
            if (draft.ready && !this.closed) this.paint();
          }
          this.inspectTypography();
        }
        leave(event);
      };
    };
    [...this.lengthInputs, this.maxLines, this.fontSize, ...this.textLengthInputs, ...this.spacingInputs].forEach(
      (field, i) => wireNumber(field, i));
    this.buildAxes = axes => {
      const group = this.axisGroup;
      this.typography = this.typography.filter(control => !group.contains(control));
      group.replaceChildren();
      const add = control => {
        const label = document.createElement("label");
        label.append(document.createElement("span"), control);
        group.append(label);
        bindControl(control);
        this.typography.push(control);
      };
      this.axisMode = null;
      this.axisFields = axes.map(axis => {
        const field = document.createElement("input");
        field.type = "text";
        field.dir = "ltr";
        field.autocomplete = "off";
        field.spellcheck = false;
        field.dataset.property = "font-axis-" + axis.tag;
        add(field);
        wireNumber(field, null, axis);
        if (axis.tag === "opsz") {
          const mode = this.axisMode = document.createElement("select");
          mode.dataset.property = "optical-size-mode";
          mode.onchange = () => applyStyle("fontAxis", { tag: "opsz", value: mode.value });
        }
        return field;
      });
      if (this.axisMode) {
        add(this.axisMode);
        this.axisMode.parentElement.className = "height-mode";
      }
    };
    const toggleFeature = ({ currentTarget: button }) => {
      const enabled = button.getAttribute("aria-checked") !== "true";
      applyStyle(button.dataset.feature, enabled);
      if (this.editing) button.setAttribute("aria-checked", String(enabled));
    };
    this.featureButtons.forEach(button => { button.onclick = toggleFeature; });
    this.namedButton = tag => {
      const button = document.createElement("button");
      button.type = "button";
      button.setAttribute("role", "switch");
      button.dataset.feature = tag;
      bindControl(button);
      button.onclick = toggleFeature;
      this.typography.push(button);
      return button;
    };
    this.skipInk.onclick = () => {
      const checked = this.skipInk.getAttribute("aria-checked") !== "true";
      applyStyle("decorationSkipInk", checked);
      // A second click can arrive before the worker publishes the first edit.
      if (this.editing) this.skipInk.setAttribute("aria-checked", String(checked));
    };
    this.linkGroup = this.find(".text-link");
    this.linkInput = this.linkGroup.querySelector("input");
    this.unlink = this.linkGroup.querySelector("button");
    this.linkInput.oninput = () => {
      if (this.textSelection?.linking) this.textSelection.linking.typed = true;
      else this.linkDraft = { tab: this.active, id: this.state.textTarget, value: this.state.textLink?.value };
    };
    this.linkInput.onkeydown = e => {
      if (e.isComposing || !["Escape", "Enter"].includes(e.key)) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.key === "Escape") {
        this.linkDraft = null;
        if (this.textSelection?.linking) this.endRangeLink({ cancel: true });
        else this.inspectLink();
      }
      else if (!e.repeat) this.commitLink();
    };
    this.linkInput.onblur = e => {
      // Switching windows to copy a URL leaves DOM focus in this control.
      if (root.activeElement === this.linkInput || (this.textSelection?.linking && e.relatedTarget === this.unlink)) return;
      if (this.textSelection?.linking) this.endRangeLink({ blur: true });
      // Enter consumes the draft synchronously, even if its reply is pending.
      else if (!this.textSelection && this.linkDraft) this.commitLink();
    };
    this.unlink.onpointerdown = e => e.preventDefault();
    this.unlink.onclick = () => this.commitLink(true);
    this.unlink.onkeydown = e => {
      if (e.key !== "Escape" || !this.textSelection?.linking) return;
      e.preventDefault();
      e.stopPropagation();
      this.endRangeLink({ cancel: true });
    };
    this.unlink.onblur = e => {
      if (root.activeElement === this.unlink || e.relatedTarget === this.linkInput) return;
      if (this.textSelection?.linking) this.endRangeLink({ blur: true });
    };
    this.fields = [...root.querySelectorAll(".coordinates input")];
    this.layoutFields = [...root.querySelectorAll("[data-layout-field]")].map(group => ({
      group, input: group.querySelector("input"), field: group.dataset.layoutField, draft: null,
    }));
    this.layoutMode = this.find(".layout-mode select");
    this.layoutMode.onchange = () => {
      const row = this.selected(), value = this.layoutMode.value;
      if (this.layoutMode.disabled || row?.layoutMode == null || !layoutModes.includes(value)) return;
      const layout = { kind: "layout", id: row.id, field: "layoutMode", value };
      if (this.editing) this.pendingEdits.push({ layout });
      else if (row.layoutMode !== value) this.apply(layout);
    };
    this.layoutWrap = this.find(".layout-wrap");
    this.layoutWrap.onclick = () => {
      const row = this.selected();
      if (this.layoutWrap.disabled || row?.layoutWrap == null) return;
      const pending = this.pendingEdits.findLast(edit => edit.layout?.field === "layoutWrap" && edit.layout.id === row.id);
      const current = pending?.layout.value ?? row.layoutWrap;
      const layout = { kind: "layout", id: row.id, field: "layoutWrap", value: current === "WRAP" ? "NO_WRAP" : "WRAP" };
      if (this.editing) this.pendingEdits.push({ layout });
      else this.apply(layout);
    };
    this.layoutSizing = this.find(".layout-sizing");
    this.sizingMenus = [...this.layoutSizing.querySelectorAll("[data-sizing-field]")];
    for (const menu of this.sizingMenus) menu.onchange = () => this.setLayoutSizing(menu);
    this.limitMenus = [...this.layoutSizing.querySelectorAll("[data-layout-field] select")];
    for (const menu of this.limitMenus) menu.onchange = () => {
      const row = this.selected(), field = menu.parentElement.dataset.layoutField;
      const action = menu.value;
      menu.value = "";
      if (menu.disabled || !action || row?.[field] == null) return;
      if (this.editing) return this.pendingEdits.push({ id: row.id, limit: { field, action } });
      const intent = sizeLimitIntent(row, field, action);
      if (intent) this.apply(intent);
    };
    this.gridTracks = this.find(".grid-tracks");
    this.gridTrackGroups = [...this.gridTracks.children];
    for (const group of this.gridTrackGroups)
      group.querySelector("button").onclick = () => this.setGridTrack(group.dataset.gridTracks, { op: "add" });
    this.individualPadding = false;
    this.paddingToggle = this.find(".padding-toggle");
    this.paddingToggle.onclick = () => {
      this.individualPadding = !this.individualPadding;
      this.inspect();
    };
    this.flexAlignment = this.find(".flex-alignment");
    const flexGrid = this.flexAlignment.firstElementChild;
    this.flexAlignButtons = Array.from({ length: 9 }, (_, index) => {
      const button = document.createElement("button");
      button.type = "button";
      button.onclick = () => this.setFlexAlignment({ index });
      return button;
    });
    flexGrid.append(...this.flexAlignButtons);
    flexGrid.addEventListener("focusin", event => this.alignmentTabStop(flexGrid, event.target));
    flexGrid.addEventListener("focusout", event => {
      if (!flexGrid.contains(event.relatedTarget)) this.alignmentTabStop(flexGrid);
    });
    flexGrid.onkeydown = event => {
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      const index = this.flexAlignButtons.indexOf(event.target);
      if (index < 0 || event.target.disabled) return;
      const x = index % 3, y = Math.floor(index / 3);
      const next = { ArrowLeft: index - Number(x > 0), ArrowRight: index + Number(x < 2),
        ArrowUp: index - 3 * Number(y > 0), ArrowDown: index + 3 * Number(y < 2),
        Home: 0, End: 8 }[event.key];
      if (typeof next !== "number") return;
      event.preventDefault();
      event.stopPropagation();
      this.flexAlignButtons[next].focus();
    };
    this.autoGap = this.find(".auto-gap");
    this.autoGap.onclick = () => this.setFlexAlignment({ auto: true });
    this.addVariableCollection = this.find(".variable-collection-add");
    this.addVariableCollection.onclick = () => {
      this.activeCanvas().focus({ preventScroll: true });
      this.editVariableCollection({ kind: "variableCollectionAdd" });
    };
    this.variableCollectionGroup = this.find(".variable-collections");
    this.variableCollectionGroup.onkeydown = event => {
      if (!event.target.matches("input") || event.isComposing || !["Enter", "Escape"].includes(event.key)) return;
      event.preventDefault();
      event.stopPropagation();
      if (event.key === "Escape") event.target.value = event.target.defaultValue;
      this.activeCanvas().focus({ preventScroll: true });
    };
    this.variableCollectionGroup.onchange = ({ target }) => {
      if (!target.matches("input")) return;
      const { collectionId, modeId } = target.dataset;
      const name = target.value.trim();
      target.value = target.defaultValue;
      if (target.disabled || !name || name === target.defaultValue) return;
      const intent = modeId === undefined
        ? { kind: "variableCollectionRename", collectionId, name }
        : { kind: "variableCollectionModeRename", collectionId, modeId, name };
      this.editVariableCollection(intent);
    };
    this.variableModeGroup = this.find(".variable-modes");
    this.variableModeGroup.onchange = ({ target }) => {
      const row = this.selected();
      if (!row || !target.matches("select")) return;
      const { collectionId } = target.dataset;
      const choice = this.state.variableModes?.find(mode => mode.collectionId === collectionId);
      const modeId = target.value || null;
      if (!choice || target.disabled || this.busy) {
        target.value = choice?.explicitModeId ?? "";
        return;
      }
      if (modeId !== choice.explicitModeId)
        this.apply({ kind: "variableMode", id: row.id, collectionId, modeId });
    };
    this.variableBindingGroup = this.find(".variable-bindings");
    this.variableBindingGroup.onchange = ({ target }) => {
      const row = this.selected();
      if (!row || !target.matches("select")) return;
      const { field } = target.dataset;
      const choice = this.state.variableBindings?.find(binding => binding.field === field);
      const variableId = target.value || null;
      const draft = rangeBindingFields.includes(field) && this.textSelection?.id === row.id ? this.textSelection : null;
      if (!choice || target.disabled || this.busy || draft?.preedit || draft?.point || draft?.linking ||
          (draft?.changed && !this.canFormatLabel(draft))) return this.inspectVariableBindings();
      const range = this.hasBindingRange(draft);
      if (!range && variableId === choice.boundVariableId) return;
      const intent = { kind: "variableBinding", id: row.id, field, variableId };
      this.applyLabelMenu(target, draft, intent, range);
    };
    this.vectorInspector = this.find(".vector-inspector");
    this.vectorCaps = [...this.vectorInspector.querySelectorAll("[data-end]")];
    this.vectorSwap = this.vectorInspector.querySelector("button");
    this.vectorVertex = this.vectorInspector.querySelector("[data-vertex]");
    this.vectorRadius = this.vectorInspector.querySelector("input");
    for (const menu of this.vectorCaps) menu.onchange = () => {
      if (!menu.disabled && !menu.selectedOptions[0]?.disabled)
        this.command("setStrokeEndpoint", { end: menu.dataset.end, cap: menu.value });
    };
    this.vectorSwap.onclick = () => this.command("swapStrokeEndpoints");
    this.vectorVertex.onchange = () => this.inspectVector();
    const radius = this.vectorRadius;
    radius.onfocus = () => { this.vectorRadiusDraft = this.vectorRadiusContext(); };
    radius.onkeydown = event => {
      if (event.isComposing || !["Enter", "Escape"].includes(event.key)) return;
      event.preventDefault();
      event.stopPropagation();
      if (event.key === "Escape") this.vectorRadiusDraft = null;
      radius.blur();
    };
    radius.onblur = () => {
      const edit = this.vectorRadiusDraft;
      this.vectorRadiusDraft = null;
      const vertexIndex = Number(this.vectorVertex.value), value = radius.valueAsNumber;
      const vertex = this.state?.vectorVertices?.find(vertex => vertex.index === vertexIndex);
      if (!this.busy && edit && edit === this.vectorRadiusContext() && vertex &&
          Number.isFinite(value) && value >= 0 && value !== vertex.cornerRadius)
        this.command("setVertexCornerRadius", { vertexIndex, radius: value });
      this.inspectVector();
    };
    this.variableBrowser = this.find(".variable-browser");
    this.variableTypeFilter = this.find(".variable-type-filter");
    const typeControls = this.variableTypeFilter.querySelector("fieldset");
    const changeTypes = types => {
      const tab = this.tabs.get(this.active);
      if (!tab?.worker || typeControls.disabled || this.variableTypeFilter.hidden) return;
      tab.variableTypeFilter = types;
      this.inspectVariableBrowser();
    };
    typeControls.firstElementChild.onclick = () => changeTypes([]);
    typeControls.onchange = () => changeTypes([...typeControls.querySelectorAll("input:checked")].map(input => input.value));
    for (const type of variableTypes) {
      const label = document.createElement("label"), input = document.createElement("input");
      input.type = "checkbox";
      input.value = type;
      label.append(input, document.createElement("span"));
      typeControls.append(label);
    }
    this.variableOrder = this.find(".variable-order");
    this.variableGroupFilter = this.variableOrder.querySelector("select");
    this.variableGroupFilterPath = null;
    this.variableGroupFilter.onchange = ({ target }) => {
      this.variableGroupFilterPath = target.value ? target.value.slice(5) : null;
      this.inspectVariableBrowser();
    };
    this.variableSearch = this.variableBrowser.querySelector("input");
    this.variablePicker = this.variableBrowser.querySelector("select");
    this.variableGroup = this.find(".variable-group");
    this.variableGroupDestination = this.variableGroup.querySelector("select");
    this.variableGroupName = this.variableGroup.querySelector("input");
    this.variableGroupMove = this.variableGroup.querySelector("button");
    this.variableGroupIds = new Set();
    this.variableGroupDestination.onchange = this.variableGroupName.oninput = () => this.inspectVariableBrowser();
    this.variableGroup.onsubmit = event => {
      event.preventDefault();
      if (this.variableGroupMove.disabled || this.variableGroup.hidden || this.busy || this.textSelection) return;
      const group = this.variableGroupPath();
      const variableIds = [...this.variableGroupIds];
      if (group == null || !variableIds.length) return;
      this.variableGroupName.value = "";
      this.activeCanvas().focus({ preventScroll: true });
      const preserveGroupPath = group !== "" && this.variableGroupDestination.value.startsWith("path:");
      this.apply({ kind: "variableMoveToGroup", variableIds, group, ...(preserveGroupPath ? { preserveGroupPath } : {}) });
    };
    this.variableSearch.oninput = ({ target }) => {
      const tab = this.tabs.get(this.active);
      if (!tab?.worker) return;
      tab.variableQuery = target.value;
      this.inspectVariableBrowser();
    };
    this.variablePicker.onchange = ({ target }) => {
      const id = target.value || null;
      this.lockOutgoingVariableCss();
      if (this.editing) {
        this.pendingEdits.push({ browseVariable: { id } });
        this.inspectVariableBrowser();
      } else this.apply(null, { op: "browseVariable", id, revision: this.state.revision });
    };
    this.variableName = this.find(".variable-name input");
    this.variableName.onkeydown = event => {
      if (event.isComposing || !["Enter", "Escape"].includes(event.key)) return;
      event.preventDefault();
      event.stopPropagation();
      if (event.key === "Escape") event.target.value = event.target.defaultValue;
      this.activeCanvas().focus({ preventScroll: true });
    };
    this.variableName.onchange = ({ target }) => {
      const { tab, variableId } = target.dataset;
      const variable = this.state?.browsedVariable;
      const name = target.value.trim();
      target.value = target.defaultValue;
      if (target.disabled || tab !== this.active || !variable || variable.id !== variableId ||
          !name || name === variable.name) return;
      const intent = { kind: "variableRename", variableId, name };
      if (this.editing) this.pendingEdits.push({ variableRename: intent });
      else if (!this.busy) this.apply(intent);
    };
    this.variableCssName = this.find(".variable-css-name input");
    this.variableCssName.oninput = () => this.validateVariableCssName();
    this.variableCssName.onkeydown = event => {
      if (event.isComposing || !["Enter", "Escape"].includes(event.key)) return;
      event.preventDefault();
      event.stopPropagation();
      if (event.key === "Escape") event.target.value = event.target.defaultValue;
      if (this.validateVariableCssName() !== null || event.key === "Escape")
        this.activeCanvas().focus({ preventScroll: true });
    };
    this.variableUnit = this.find(".variable-unit select");
    this.variableUnit.onchange = ({ target }) => {
      const { tab, variableId } = target.dataset;
      const variable = this.state?.browsedVariable;
      if (tab !== this.active || variable?.type !== "FLOAT" || variable.id !== variableId) return;
      const unit = target.value === "auto" ? null : target.value;
      target.value = variable.unit ?? "auto";
      const browse = this.pendingEdits.findLast(edit => edit.browseVariable)?.browseVariable;
      if (target.disabled || variable.readOnly || this.state.access !== "edit" ||
          (browse && browse.id !== variableId) || unit === variable.unit) return;
      const intent = { kind: "variableUnit", variableId, unit };
      if (this.editing) this.pendingEdits.push({ variableMetadata: intent, tab });
      else if (!this.busy) this.apply(intent);
    };
    this.variableScopes = this.find(".variable-scopes");
    this.variableScopes.onchange = ({ target }) => {
      const variable = this.state?.browsedVariable;
      const scope = target.dataset.scope;
      if (!variable?.scopeOptions.includes(scope) || target.dataset.variableId !== variable.id ||
          target.dataset.tab !== this.active) return;
      const checked = target.checked;
      target.checked = variable.scopes.includes(scope);
      const browse = this.pendingEdits.findLast(edit => edit.browseVariable)?.browseVariable;
      if (this.variableScopes.disabled || variable.readOnly || this.state.access !== "edit" ||
          (browse && browse.id !== variable.id) || checked === target.checked) return;
      const intent = { kind: "variableScope", variableId: variable.id, scope, checked };
      if (this.editing) this.pendingEdits.push({ variableMetadata: intent, tab: this.active });
      else if (!this.busy) this.apply(intent);
    };
    this.variableDescription = this.find(".variable-description textarea");
    this.variableCssName.onchange = this.variableDescription.onchange = ({ target }) => {
      const { tab, variableId } = target.dataset;
      const variable = this.state?.browsedVariable;
      const css = target === this.variableCssName;
      const value = css ? this.validateVariableCssName() : target.value;
      if (value === null) return;
      target.value = target.defaultValue;
      const browse = this.pendingEdits.findLast(edit => edit.browseVariable)?.browseVariable;
      if (target.disabled || tab !== this.active || !variable || variable.id !== variableId || variable.readOnly ||
          this.state.access !== "edit" || (browse && browse.id !== variableId) || value === target.value) return;
      const intent = css ? { kind: "variableCssName", variableId, cssName: value }
        : { kind: "variableDescription", variableId, description: value };
      if (this.editing || this.navigating) this.pendingEdits.push({ variableMetadata: intent, tab });
      else if (!this.busy) this.apply(intent);
    };
    this.variablePublishingVisibility = this.find(".variable-publishing-visibility input");
    this.variablePublishingVisibility.onchange = ({ target }) => {
      const variable = this.state?.browsedVariable;
      const hiddenFromPublishing = target.checked;
      target.checked = variable?.hiddenFromPublishing ?? false;
      const browse = this.pendingEdits.findLast(edit => edit.browseVariable)?.browseVariable;
      if (target.disabled || variable?.hiddenFromPublishing == null || this.state.access !== "edit" ||
          (browse && browse.id !== variable.id) ||
          hiddenFromPublishing === target.checked) return;
      const intent = { kind: "variablePublishingVisibility", variableId: variable.id, hiddenFromPublishing };
      if (this.editing) this.pendingEdits.push({ variableMetadata: intent, tab: this.active });
      else if (!this.busy) this.apply(intent);
    };
    this.variableDuplicate = this.find(".variable-duplicate");
    this.variableDuplicate.onclick = () => {
      const variable = this.state?.browsedVariable;
      if (this.variableDuplicate.disabled || !variable) return;
      const [, copyName] = variableDuplicateLabels[this.language] ?? variableDuplicateLabels.en;
      this.activeCanvas().focus({ preventScroll: true });
      this.lockOutgoingVariableCss();
      if (this.editing) this.pendingEdits.push({ variableDuplicate: { variableId: variable.id, copyName } });
      else if (!this.busy) this.apply(this.duplicateVariableIntent(variable, copyName));
    };
    this.variableRemove = this.find(".variable-remove");
    this.variableRemove.onclick = () => {
      const variable = this.state?.browsedVariable;
      if (this.variableRemove.disabled || !variable) return;
      const intent = { kind: "variableRemove", variableId: variable.id };
      this.activeCanvas().focus({ preventScroll: true });
      if (this.editing) this.pendingEdits.push({ variableRemove: intent });
      else if (!this.busy) this.apply(intent);
    };
    this.variableValueGroup = this.find(".variable-values");
    this.variableValueGroup.oninput = ({ target }) => {
      if (target.matches("input,textarea")) this.valueDraft = target;
    };
    this.variableValueGroup.onfocusout = ({ target }) => {
      if (this.valueDraft === target) this.valueDraft = null;
      if (target.matches(".variable-formula") && !target.disabled && !this.busy) this.inspectVariableValues();
    };
    this.variableValueGroup.onkeydown = event => {
      if (event.isComposing) return;
      const number = event.target.matches("input[type=number], .variable-easing input");
      if (event.key === "Escape" && number) {
        event.preventDefault();
        this.valueDraft = null;
        this.inspectVariableValues();
      } else if (event.key === "Enter" && !event.shiftKey && (number || event.target.matches(".variable-formula"))) {
        event.preventDefault();
        this.activeCanvas().focus({ preventScroll: true });
      }
    };
    this.variableValueGroup.onchange = ({ target }) => {
      this.valueDraft = null;
      if (target.disabled) return;
      if (target.closest(".variable-easing")) return this.editVariableValue(target, easingEdit(target));
      this.editVariableValue(target, (variable, mode) => {
        if (target.matches(".variable-formula")) {
          if (mode.formula === undefined) return;
          // A bare number replaces a formula in the displayed unit. Operands use stored units.
          if (variable.type === "FLOAT" && target.value.trim() && Number.isFinite(Number(target.value)))
            return variableNumberValue(Number(target.value), target.dataset.unit);
          return { formulaSource: target.value };
        }
        if (!mode.alias && target.matches("input,textarea")) return variableInputValue(variable.type, target);
        const aliasId = target.value;
        if (mode.alias?.targets.some(option => option.id === aliasId)) return { aliasId };
      });
    };
    this.variableValueGroup.onclick = ({ target }) => {
      if (target.matches("button[data-variable-id]"))
        this.editVariableValue(target);
    };
    this.variableFormulaMenu = this.find(".variable-formula-menu");
    this.variableFormulaMenu.onchange = ({ target }) => {
      if (!target.value) return;
      const source = this.variableValueGroup.children[Number(target.value)]?.querySelector(".variable-formula");
      target.value = "";
      if (!source?.matches(".variable-formula") || source.disabled) return;
      source.hidden = false;
      source.focus();
    };
    this.sharedStyleGroup = this.find(".shared-styles");
    // Contract's hostless test runner cannot mount pointerdown yet. Only
    // handle the auxiliary button on a declared tab owned by this workspace.
    this.middleClose = event => {
      if (event.button !== 1 || event.defaultPrevented) return;
      const row = event.target.closest?.('[id^="workspace-tab-"]');
      const key = row?.id.slice("workspace-tab-".length);
      if (!this.tabs.has(key)) return;
      event.preventDefault();
      // Finish any field edit and give the close dialog a focus return target.
      if (this.inspectorInputs.includes(root.activeElement)) {
        document.getElementById("tab-" + key)?.focus({ preventScroll: true });
      }
      this.command(key === this.active ? "closeTab" : "closeInactive", { key, middle: true });
    };
    document.addEventListener("mousedown", this.middleClose);
    this.images = new Map();
    this.file.onchange = () => {
      const file = this.file.files[0];
      this.file.value = "";
      if (file) this.command("openSelected", { file });
    };
    // Claim every file drag, even refused ones. The browser would otherwise
    // show the file itself.
    this.drops = [];
    const hasFiles = event => event.dataTransfer?.types.includes("Files");
    this.bindRoomControls();
    const modal = () => this.find(".spec-source").open || this.find(".statuses-dialog").open ||
      this.find(".comment-delete").open || document.querySelector("dialog[open]");
    this.transferBinding = bindWebWorkspace({
      target: window,
      getActiveState: (event, action) => {
        const tab = this.tabs.get(this.active);
        if (!tab?.worker || tab.state.tour || this.closed || this.busy || this.textSelection?.changed || modal()) return;
        const canvas = this.activeCanvas();
        const file = action === "drop" || action === "dragover";
        if (file ? !event.composedPath().includes(canvas) : root.activeElement !== canvas) return;
        let point;
        if (action === "drop") {
          const pane = this.panes[this.state.activePane ?? 0];
          const rect = canvas.getBoundingClientRect();
          point = { x: (event.clientX - rect.left - pane.left) / pane.scale,
            y: (event.clientY - rect.top - pane.top) / pane.scale };
        }
        return { doc: tab, selectionIds: this.state.selection, point };
      },
      controller: Object.fromEntries(["copy", "cut", "paste", "drop"].map(action =>
        [action, options => this.canvasTransfer(action, options)])),
      onError: error => { if (!this.closed) this.notice(error.message, true); },
    });
    this.dragFiles = event => {
      if (event.defaultPrevented || !hasFiles(event)) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = modal() ? "none" : "copy";
    };
    this.dropFiles = event => {
      if (event.defaultPrevented || !hasFiles(event)) return;
      event.preventDefault();
      if (modal()) return;
      this.drops.push(...event.dataTransfer.files);
      this.openDrops();
    };
    // Exact matches shortcuts by letter, which other scripts do not type. Use the
    // key's position for those.
    this.fileKeys = event => {
      if (event.defaultPrevented || event.isComposing || event.altKey || event.metaKey === event.ctrlKey) return;
      // An accented Latin letter is its own key. Comma has no letter to compare.
      const latin = typesLatin(event);
      if (!event.shiftKey && (appleKeys ? event.metaKey : event.ctrlKey) &&
          (latin ? event.key.toLowerCase() === "f" : event.code === "KeyF") &&
          this.state && !this.state.tour && !modal()) {
        event.preventDefault();
        if (!event.repeat) this.openFind();
        return;
      }
      const save = latin ? event.key.toLowerCase() === "s" : event.code === "KeyS";
      // Behind a dialog the browser would still offer to save the web page.
      if (save) event.preventDefault();
      const command = !latin && (appleKeys ? event.metaKey : event.ctrlKey) &&
        (event.shiftKey ? (save ? "save-as" : null) : fileKeys[event.code]);
      if (!command || modal()) return;
      event.preventDefault();
      if (!event.repeat) this.events.emit("shortcut", command);
    };
    this.bindFind();
    window.addEventListener("keydown", this.fileKeys);
    window.addEventListener("dragover", this.dragFiles);
    window.addEventListener("drop", this.dropFiles);
    this.pendingEdits = [];
    for (const entry of this.layoutFields) {
      const liveLimit = sizeLimits.has(entry.field);
      entry.input.onfocus = () => {
        entry.draft = { tab: this.active, id: this.selected()?.id };
      };
      entry.input.oninput = () => {
        const intent = this.layoutEdit(entry);
        if (liveLimit) {
          if (intent) void this.previewSizeLimit(intent);
          else this.clearSizeLimitPreview(true);
        }
        this.publishHistory(intent !== undefined);
      };
      entry.input.onkeydown = event => {
        if (event.isComposing || !["Enter", "Escape"].includes(event.key)) return;
        event.preventDefault();
        event.stopPropagation();
        if (event.key === "Escape") entry.draft = null;
        entry.input.blur();
      };
      entry.input.onblur = () => {
        const intent = this.layoutEdit(entry);
        entry.draft = null;
        if (liveLimit) this.clearSizeLimitPreview(true);
        if (!intent) return this.inspect();
        if (this.editing) this.pendingEdits.push({ layout: intent });
        else this.apply(intent);
      };
    }
    this.fields.forEach((field, index) => {
      const axis = index ? "y" : "x";
      field.onfocus = () => {
        if (!this.state) return;
        const { page, visit, activePane, selection } = this.state;
        this.draft = { field, axis, tab: this.active, page, visit, activePane, ids: [...selection],
          start: field.valueAsNumber };
      };
      // The first edit has no history until blur. Keep Undo clickable
      // while that move is pending so the click can queue behind it.
      field.oninput = () => {
        if (this.draft?.field === field) this.draft.changed = true;
        this.publishHistory(!!this.positionEdit(field));
      };
      field.onkeydown = event => {
        if (event.isComposing || !["Enter", "Escape"].includes(event.key)) return;
        event.preventDefault();
        event.stopPropagation();
        if (event.key === "Escape") this.draft = null;
        field.blur();
      };
      field.onblur = () => {
        const position = this.positionEdit(field);
        this.draft = null;
        if (!position || field.disabled) return this.inspect();
        if (this.editing) {
          this.pendingEdits.push({ position });
          return this.inspect();
        }
        if (this.busy) return this.inspect();
        this.apply(position.intent);
      };
    });
    this.find(".copies").onchange = () =>
      this.link().catch(error => this.notice(new DocumentFailure("read", error), true));
    this.refreshShelf = (event) => {
      if (!event?.key || event.key === diagnosticsKey)
        this.events.emit("diagnosticsState", diagnosticsState());
      if (event && (!event.key || event.key === retentionKey))
        this.events.emit("diagnosticsRetention", String(getDiagnosticsRetention()));
      if (!event?.key || event.key === recentViewKey) {
        try {
          this.events.emit("recentView", localStorage.getItem(recentViewKey) === "list" ? "list" : "grid");
        } catch { /* Keep the current view when storage is unavailable. */ }
      }
      // Another window changed the setting, or cleared it.
      if (event && (!event.key || event.key === onlineFontsKey)) {
        let on = false;
        try { on = localStorage.getItem(onlineFontsKey) === "on"; } catch {}
        this.events.emit("onlineFonts", on ? "on" : "off");
        this.setOnlineFonts(on);
      }
      if (!event?.key || event.key === recentKey || event.key === limitKey)
        this.shelf().catch(error => this.notice(new DocumentFailure("storage", error), true));
    };
    // Exact only sets a popover's anchor when opening it. A second
    // context click must move the visible menu along with its command target.
    this.retargetRecent = event => {
      if (event.target.closest?.('[id^="recent-open-"]'))
        document.querySelector("#recent-actions:popover-open")?.hidePopover();
    };
    document.addEventListener("contextmenu", this.retargetRecent, true);
    // WebKit can light-dismiss the context popover on the same right-button
    // release that opened it. Only restore it for that release over its owner.
    this.recentRelease = event => {
      if (event.button !== 2) return;
      const owner = event.target.closest?.('[id^="recent-open-"]');
      const menu = document.getElementById("recent-actions");
      // At pointerup the dismissed menu still owns focus until WebKit
      // finishes its default action. A normal dismissal has already lost it.
      if (owner && menu?.contains(document.activeElement) && !menu.matches(":popover-open"))
        menu.showPopover({ source: owner });
    };
    document.addEventListener("pointerup", this.recentRelease, true);
    window.addEventListener("storage", this.refreshShelf);
    window.addEventListener("error", recordRuntimeFailure);
    window.addEventListener("unhandledrejection", recordRuntimeFailure);
    this.refreshShelf();
    this.beforeUnload = this.beforeUnload.bind(this);
    window.addEventListener("beforeunload", this.beforeUnload);
    this.updates = watchUpdates(root, confirm => this.prepareReload(confirm));
    this.releaseHand = () => {
      if (this.hand && this.drag?.canvas !== this.hand) this.hand.style.cursor = "";
      this.hand = null;
    };
    this.releaseZoom = () => {
      if (this.zoomKey) this.setZoomCursor("");
      this.zoomKey = null;
    };
    this.cancelMove = ({ keepSpacing = false } = {}) => {
      if (this.drag?.pinPane) return this.drag.cancel();
      const pathEdit = this.pathEdit;
      this.pathEdit = null;
      const spacingEditor = !keepSpacing && this.closeCanvasSpacingEditor();
      this.drawTool = null;
      this.syncModeTools();
      const pen = this.penDraft;
      this.penDraft = null;
      this.clearHover();
      this.releaseZoom();
      this.cancelWheel();
      this.releaseHand();
      if (!this.drag) {
        if (pen || pathEdit || spacingEditor) this.paint();
        return;
      }
      const { canvas, pointer, mapPane, pan, startX, startY } = this.drag;
      const capture = mapPane?.map ?? canvas;
      if (mapPane?.overview) delete mapPane.overview.grab;
      if (pan || this.drag.guideAxis || this.drag.resizeDraft || this.drag.canvasSpacing) canvas.style.cursor = "";
      this.drag.canvasSpacing?.preview?.raster?.bitmap.close();
      this.drag.nestedMove?.preview?.raster?.bitmap.close();
      this.drag.zoomTool?.cancel();
      this.drag = null;
      if (pointer !== undefined && capture.hasPointerCapture(pointer)) capture.releasePointerCapture(pointer);
      if (pan && !mapPane && pointer !== undefined && this.tabs.get(this.active)?.room?.cursor?.point) {
        // The pointer stays at the last client position when the camera snaps back.
        const rect = canvas.getBoundingClientRect();
        const offsetX = pan.left + startX - rect.left, offsetY = pan.top + startY - rect.top;
        const inside = offsetX >= 0 && offsetX < rect.width && offsetY >= 0 && offsetY < rect.height;
        const pane = this.panes[this.state.activePane ?? 0];
        if (pane.canvas === canvas) this.publishRoomCursor(pane, inside ? { offsetX, offsetY } : null);
      }
      this.paint();
    };
    this.cancelHiddenMove = () => {
      if (!document.hidden) return;
      this.cancelMove();
      this.cancelSlideFilmstripDrag();
    };
    document.addEventListener("visibilitychange", this.cancelHiddenMove);
    this.refreshHover = event => {
      if (this.drag || event.repeat || (event.key !== "Meta" && event.key !== "Control")) return;
      const point = this.hoverPoint;
      if (!point || this.closed || !this.state || this.state.tour || this.hand || this.zoomKey ||
          this.resizing || this.navigating) return;
      const pane = this.panes[point.index];
      if (!pane?.canvas.matches(":hover") || pane.guideTarget({ ...point, pointerType: "mouse" })) return;
      this.hoverLayer(point.index, { ...point, metaKey: event.metaKey, ctrlKey: event.ctrlKey });
    };
    window.addEventListener("keydown", this.refreshHover);
    window.addEventListener("keyup", this.refreshHover);
    window.addEventListener("blur", this.cancelMove);
    this.panes.forEach(({ canvas }, index) => this.bindInput(canvas, index));
    const demo = ["/demo", "/demo/", "/demo/index.html"].includes(location.pathname);
    // Exact replays clicks made before mount. Hold them until the language
    // and saved settings below are ready.
    this.early = [];
    queueMicrotask(() => {
      if (this.closed) return;
      this.observeTabs();
      let saved;
      try { saved = localStorage.getItem(languageKey); } catch {}
      try { this.pixelSnapOff = localStorage.getItem(pixelSnapKey) === "off"; } catch {}
      try { this.hideMinimap = localStorage.getItem(minimapKey) === "off"; } catch {}
      const languages = navigator.languages?.length ? navigator.languages : [navigator.language || "en"];
      try { this.motionOff = localStorage.getItem("pencil.animations") === "off"; } catch {}
      try { this.onlineFonts = localStorage.getItem(onlineFontsKey) === "on"; } catch {}
      this.events.emit("onlineFonts", this.onlineFonts ? "on" : "off");
      this.watchSystemFonts().catch(() => {});
      let speed;
      try { speed = localStorage.getItem(speedKey); } catch {}
      this.zoomSpeed = zoomSpeeds.includes(speed) ? speed : "1";
      this.events.emit("zoomSpeed", this.zoomSpeed);
      let scale;
      try { scale = localStorage.getItem(scaleKey); } catch {}
      this.applyScale(sizes.includes(scale) ? scale : "100");
      this.updateMotion();
      this.events.emit("theme", theme);
      this.events.emit("motion", this.motionOff ? "off" : "system");
      let mirror;
      try { mirror = localStorage.getItem(mirrorKey); } catch {}
      this.mirror = mirror !== "off";
      this.events.emit("mirror", this.mirror ? "on" : "off");
      const official = location.origin === "https://app.openpencil.dev";
      const report = new URLSearchParams({
        platform: official ? "Web (app.openpencil.dev)" : "Web (self-hosted or other address)",
        version: "Exact port",
        browser: navigator.userAgent,
        logs: official ? "Host: browser" : "Editor: another address\nHost: browser",
      });
      this.events.emit("reportContext", "&" + report.toString());
      this.publishLanguage(resolveLocale(languages, saved));
      const { early } = this;
      this.early = null;
      let done = false;
      try { done = localStorage.getItem(welcomeKey) === "done"; } catch {}
      // The demo address opens the tour alone; drafts wait for the app itself.
      if (!demo) {
        const recovery = this.recoverDrafts().catch(error => {
          if (!this.closed) this.notice(new DocumentFailure("read", error), true);
          return false;
        });
        this.updates?.defer(recovery);
      }
      if (!done) this.events.emit("welcome", demo ? "demo" : "home");
      if (demo) this.command("tour");
      else if (done && document.activeElement === document.body) this.focusHome();
      for (const [name, args] of early) this.command(name, args);
      this.openDrops();
    });
    this.observer = new ResizeObserver(() => {
      if (this.drag?.mapPane) return this.cancelMove();
      this.paint();
    });
    for (const { canvas } of this.panes) this.observer.observe(canvas);
  }
  pendingInput() {
    // A submitted spacing edit can still be waiting for the camera reply.
    const working = this.pendingEdits.some(edit => edit.spacing || edit.variableMetadata || edit.variableValue) ||
      (this.editing && (!this.redrawing || this.pendingEdits.length || this.afterEdit));
    const label = this.textSelection;
    const notesDraft = this.slideNotesTarget && !this.presentation && !this.slideNotesField?.disabled && this.slideNotesField.value !== this.slideNotesTarget.notes;
    const variableDraft = [this.variableDescription, this.variableCssName].some(input =>
      !input.disabled && input.matches(":focus") && input.value !== input.defaultValue);
    const css = this.variableValueGroup?.querySelector(".variable-css-editor:focus-within .variable-css-source");
    const expressionDraft = css && css.value !== css.defaultValue;
    return working || notesDraft || variableDraft || expressionDraft || label?.point?.edits.length ||
      (label?.changed && (label.rich?.steps.length || label.input.value !== label.text));
  }
  prepareReload(confirm) {
    const overlay = "dialog[open], :popover-open";
    if (this.closed || this.early || this.busy || this.drag || this.resizing || this.pendingInput() ||
        this.pendingEdits.length || this.pendingClose || this.inspectorBlocksNavigation() ||
        this.find(overlay) || document.querySelector(overlay)) return false;
    if (!confirm && (this.drops.length || this.textSelection || this.penDraft ||
        this.host.shadowRoot.activeElement?.matches("input, textarea, [contenteditable]"))) return false;
    // A dismissed composer keeps its drafts in memory, even on other tabs.
    // Check them before Save Copy or Discard could close the owning tab.
    if ([...this.tabs.values()].some(tab => tab.room?.drafts.size)) {
      this.updates.unsentComments();
      return false;
    }
    for (const [id, tab] of this.tabs) {
      if (!confirm && tab.automationRefresh) return false;
      if (tab.state?.dirty) {
        if (confirm && !tab.automationRefresh) this.closeTab(id, false, false, true);
        return false;
      }
    }
    return true;
  }
  beforeUnload(event) {
    if (this.pendingInput() || [...this.tabs.values()].some(tab => tab.state?.dirty)) {
      event.preventDefault();
      event.returnValue = true;
      // Bring drafts up to date in case the person leaves anyway.
      for (const tab of this.tabs.values()) void tab.draft?.flush().catch(() => {});
    }
  }
  bindFileMenu() {
    const trigger = this.find(".mobile-file");
    const menu = this.find("#mobile-files");
    const items = [...menu.querySelectorAll("button")];
    const close = (restore = false) => {
      if (!menu.matches(":popover-open")) return;
      menu.hidePopover();
      if (restore) trigger.focus();
    };
    this.closeFileMenu = close;
    const open = index => {
      if (!menu.matches(":popover-open")) menu.showPopover();
      items.at(index).focus();
    };
    trigger.onclick = event => {
      event.preventDefault();
      if (menu.matches(":popover-open")) close(true);
      else open(0);
    };
    // Enter may still be held when opening or returning from the menu.
    const heldEnter = event => event.key === "Enter" && event.repeat;
    trigger.onkeydown = event => {
      if (heldEnter(event)) return event.preventDefault();
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        open(event.key === "ArrowUp" ? -1 : 0);
      }
    };
    menu.onbeforetoggle = event => trigger.setAttribute("aria-expanded", String(event.newState === "open"));
    menu.onkeydown = event => {
      if (heldEnter(event)) return event.preventDefault();
      if (!event.isComposing && event.key.toLowerCase() === "k" && event.ctrlKey !== event.metaKey &&
          !event.altKey && !event.shiftKey) {
        close(true);
        return; // The Contract shortcut opens Commands from the restored trigger.
      }
      const i = items.indexOf(event.target);
      const positions = { ArrowDown: (i + 1) % items.length, ArrowUp: i === 0 ? -1 : i - 1, Home: 0, End: -1 };
      if (event.key === "Escape" || event.key === "Tab") {
        close(true);
        if (event.key === "Tab") return;
      } else if (Object.hasOwn(positions, event.key)) items.at(positions[event.key]).focus();
      else return;
      event.preventDefault();
      event.stopPropagation();
    };
    for (const item of items) item.onclick = () => {
      close(true);
      this.events.emit("mobileCommand", item.dataset.action);
    };
  }
  bindDrawerHandle() {
    const shell = this.find(".shell");
    const handle = this.find(".drawer-grip");
    let drag;
    const cancel = () => {
      if (!drag) return;
      const { pointerId } = drag;
      drag = undefined;
      if (handle.hasPointerCapture(pointerId)) handle.releasePointerCapture(pointerId);
      shell.style.removeProperty("--drawer-height");
      if (!this.drawerLevel) shell.dataset.drawer = "";
      return true;
    };
    this.cancelDrawer = cancel;
    const snap = level => {
      level = Math.min(2, Math.max(0, level));
      this.setDrawer(level ? this.lastPanel || "layer-panel" : "", level);
    };
    handle.onkeydown = event => {
      const level = this.drawerLevel;
      const heights = { ArrowUp: level + 1, ArrowDown: level - 1, Home: 0, End: 2 };
      if (!Object.hasOwn(heights, event.key)) return;
      event.preventDefault();
      event.stopPropagation();
      snap(heights[event.key]);
    };
    handle.onpointerdown = event => {
      if (drag || !event.isPrimary || event.button !== 0) return;
      handle.setPointerCapture(event.pointerId);
      const height = shell.getBoundingClientRect().bottom - handle.getBoundingClientRect().top;
      drag = { pointerId: event.pointerId, start: event.clientY, height, samples: [event] };
      handle.focus();
    };
    handle.onpointermove = event => {
      if (event.pointerId !== drag?.pointerId) return;
      drag.samples.push(event);
      while (drag.samples.length > 1 && event.timeStamp - drag.samples[0].timeStamp > 100)
        drag.samples.shift();
      if (!this.drawerLevel) shell.dataset.drawer = this.lastPanel || "layer-panel";
      const height = drag.height + drag.start - event.clientY;
      shell.style.setProperty("--drawer-height", height + "px");
    };
    handle.onpointerup = event => {
      if (event.pointerId !== drag?.pointerId) return;
      const distance = drag.start - event.clientY;
      const sample = drag.samples[0];
      const elapsed = event.timeStamp - sample.timeStamp;
      const velocity = elapsed > 0 && elapsed <= 100 ? (sample.clientY - event.clientY) * 1000 / elapsed : 0;
      cancel();
      if (distance > 30 || velocity > 500) snap(this.drawerLevel + 1);
      else if (distance < -30 || velocity < -500) snap(this.drawerLevel - 1);
    };
    handle.onlostpointercapture = handle.onpointercancel = event => {
      if (event.pointerId === drag?.pointerId) cancel();
    };
    window.addEventListener("blur", cancel);
  }
  setDrawer(id, level = id ? this.drawerLevel || 1 : 0) {
    this.cancelDrawer();
    if (id !== "design-panel") this.cancelSlideFilmstripDrag();
    if (id) this.lastPanel = id;
    this.drawerLevel = level;
    this.find(".drawer-grip").setAttribute("aria-valuenow", String(level));
    this.find(".shell").classList.toggle("drawer-full", level === 2);
    this.find(".shell").dataset.drawer = id;
    for (const button of this.drawerButtons)
      button.setAttribute("aria-expanded", String(button.getAttribute("aria-controls") === id));
  }
  focusHome() {
    if (!this.closed && !this.active && !matchMedia("(pointer: coarse)").matches)
      this.events.emit("searchFocus", "");
  }
  setProps() {}
  notice(message, error = false) {
    const output = this.find("output");
    this.showingWorking = false;
    this.showingRevision = false;
    this.savedRevision = undefined;
    this.documentFailure = message instanceof DocumentFailure ? message : undefined;
    output.textContent = this.documentFailure ? this.failureText(message) : message;
    output.className = error ? "error" : "";
    const expanded = error && this.find(".shell").classList.contains("home");
    if (expanded !== Boolean(this.footerError)) {
      this.footerError = expanded;
      this.events.emit("footerError", expanded);
      if (expanded) output.tabIndex = 0;
      else output.removeAttribute("tabindex");
    }
    output.scrollTop = 0;
  }
  failureText(failure) {
    if (!(failure instanceof DocumentFailure)) return failure.message;
    return [failure.earlier && this.failureText(failure.earlier), this.documentErrors[failure.kind], failure.message]
      .filter(Boolean).join(" ");
  }
  resetCaretBlink(selection) {
    clearInterval(selection.blink);
    selection.caretHidden = false;
    if ((!selection.caret && !selection.pathCaret) || this.motionOff || this.motionQuery.matches) return;
    // Match Vue createCaretBlink. Repaint the overlay without requesting
    // another paragraph measurement or replacing the draft bitmap.
    selection.blink = setInterval(() => {
      if (this.textSelection !== selection || !this.state || document.hidden) return;
      selection.caretHidden = !selection.caretHidden;
      const index = this.state.activePane ?? 0;
      this.paintPane(this.panes[index], index);
    }, 530);
  }
  startLabelInput(canvas, id, result, rejected, detached = false) {
    const input = document.createElement("textarea");
    input.className = "label-input";
    input.tabIndex = -1;
    input.spellcheck = false;
    input.autocomplete = "off";
    input.setAttribute("aria-label", this.selected().name);
    const selection = this.textSelection = { canvas, id, input, ...result };
    if (detached) {
      selection.detached = true;
      return;
    }
    this.axisGroup.hidden = this.textLengths.hidden = this.fontFace.parentElement.parentElement.hidden = this.features.hidden = this.paragraphLengths.hidden = this.lists.hidden = this.truncation.hidden = this.boxOptions.hidden = this.alignment.hidden = this.caseGroup.hidden = this.decorations.hidden = this.underlineOptions.hidden = this.colorGroup.hidden = true;
    this.linkGroup.hidden = true;
    this.inspectVariableBindings();
    if (rejected !== undefined) {
      input.value = rejected;
      input.setAttribute("aria-invalid", "true");
      selection.changed = true;
    }
    // Keep the original selection outside the textarea. The first input
    // replaces it, and subsequent native edits belong to the same draft.
    const showOriginal = () => {
      selection.next = null;
      delete selection.caseStyle;
      this.inspectTypography();
      this.inspectVariableBindings();
      selection.raster?.bitmap.close();
      Object.assign(selection, { raster: null, ready: false, caret: null, rects: result.rects, pathCaret: null, pathQuads: result.pathQuads });
      this.resetCaretBlink(selection);
      this.paint();
    };
    // Once Save commits a rich edit, only document history can restore
    // the old runs. Native textarea history knows just the string.
    const undoSaved = event => {
      const rich = selection.rich;
      if (!rich || selection.point?.edits.length) return false;
      // History must stay between the shortcuts it separates. Native
      // history still owns any input typed after the most recent toggle.
      if (selection.formats && (!rich.steps.length || rich.steps.at(-1) === selection.formatTail)) {
        event.preventDefault();
        if (event.type === "keydown" || !rich.undoing) {
          selection.formats.push({ history: "undo" });
          selection.point ??= { history: true, edits: [] };
        }
        return true;
      }
      if (rich.saving && rich.steps.length === rich.saving.length &&
          rich.saving.every((edit, i) => edit === rich.steps[i].change)) {
        event.preventDefault();
        if (event.type === "keydown" || !rich.undoing) rich.undoOnCommit = true;
        return true;
      }
      if (!rich.saved || rich.steps.length) return false;
      event.preventDefault();
      // WebKit can send another beforeinput for the same shortcut after
      // already undoing the last unsaved keystroke. Stop at the checkpoint.
      if (event.type === "keydown" || !rich.undoing) {
        if (this.retainingLabel) selection.undoAfterSave = true;
        else if (!this.busy) this.command("undo");
      }
      return true;
    };
    const selectCluster = inputType => {
      // Let the browser delete the selected cluster and record native undo.
      const { selectionStart: cursor, selectionEnd, value } = input;
      if (cursor !== selectionEnd) return;
      // Changing the selection breaks Chromium's grouped delete undo.
      // Only intervene for clusters spanning multiple UTF-16 units.
      if (inputType === "deleteContentBackward") {
        const start = previousGraphemeBoundary(value, cursor);
        if (cursor - start > 1) input.setSelectionRange(start, cursor);
      } else if (inputType === "deleteContentForward") {
        const end = nextGraphemeBoundary(value, cursor);
        if (end - cursor > 1) input.setSelectionRange(cursor, end);
      }
    };
    // The worker may still be shaping the paragraph when typing starts.
    // Keep that input with its click instead of overwriting the old range.
    input.onbeforeinput = event => {
      if (selection.dismissed && !selection.replaying) return event.preventDefault();
      if (!event.cancelable || event.isComposing || selection.preedit) return;
      const { inputType, data } = event;
      if (inputType === "historyUndo") {
        if (selection.point && undoQueued(selection.point, false)) return event.preventDefault();
        if (undoSaved(event)) return;
        const rich = selection.rich;
        if (rich) {
          rich.undoing = true;
          setTimeout(() => { delete rich.undoing; }, 0);
        }
      }
      if (!selection.point) {
        selectCluster(inputType);
        if (selection.rich) selection.rich.range = { start: input.selectionStart, end: input.selectionEnd };
        return;
      }
      if (inputType === "historyUndo" || inputType === "historyRedo") {
        if (inputType === "historyRedo" && undoQueued(selection.point, true)) event.preventDefault();
        return;
      }
      if ((["insertText", "insertFromPaste"].includes(inputType) && data) ||
          ["insertLineBreak", "deleteContentBackward", "deleteContentForward"].includes(inputType)) {
        event.preventDefault();
        delete selection.point.redo;
        selection.point.edits.push({ inputType, data });
      }
    };
    input.oninput = event => {
      if (event?.inputType === "historyUndo" && !input.value && !selection.startedFromText) {
        if (selection.text !== result.text) {
          input.value = result.text;
          input.select();
          return this.previewLabel(selection);
        }
        selection.changed = false;
        return showOriginal();
      }
      input.removeAttribute("aria-invalid");
      recordLabelChange(selection, event?.inputType);
      selection.changed = true;
      if (event?.inputType === "insertText" && event.data === " " && !event.isComposing)
        this.applyBoardShorthand(selection);
      this.previewLabel(selection);
    };
    input.addEventListener("compositionstart", () => {
      if (selection.dismissed) return;
      for (const control of this.typography) control.disabled = true;
      selection.preedit = { value: input.value, changed: selection.changed, invalid: input.hasAttribute("aria-invalid"),
        start: input.selectionStart, end: input.selectionEnd, direction: input.selectionDirection };
    });
    selection.endComposition = (data) => {
      const prior = selection.preedit;
      if (!prior || this.textSelection !== selection) return;
      delete selection.preedit;
      // WebKit can end with empty event data while retaining the final
      // syllable. Cancellation actually removes the composing range.
      const withoutRange = prior.value.slice(0, prior.start) + prior.value.slice(prior.end);
      const committed = data || (input.value !== prior.value && input.value !== withoutRange && input.value);
      if (selection.point && committed) {
        // The IME edits the old range until Core supplies the new one.
        // Restore the pre-composition buffer and insert at the measured caret.
        const composed = data || input.value.slice(prior.start, input.value.length - (prior.value.length - prior.end));
        if (composed) {
          delete selection.point.redo;
          selection.point.edits.push({ inputType: "insertText", data: composed });
        }
      } else if (committed) {
        // The native textarea already includes the composed characters.
        // A trailing input event reports this same value again.
        if (selection.rich) selection.rich.range = prior;
        input.oninput();
        return;
      }
      input.value = prior.value;
      input.setSelectionRange(prior.start, prior.end, prior.direction);
      selection.changed = prior.changed;
      if (prior.invalid) input.setAttribute("aria-invalid", "true");
      else if (prior.changed) return this.previewLabel(selection);
      showOriginal();
    };
    input.addEventListener("compositionend", e => selection.endComposition(e.data));
    input.onselectionchange = () => {
      if (this.textSelection !== selection) return;
      if (selection.changed && !input.hasAttribute("aria-invalid")) this.previewLabel(selection);
      this.inspectVariableBindings();
      this.inspectSharedStyles();
    };
    input.onkeyup = e => {
      if (e.key === "Enter") delete selection.decorationEnter;
    };
    input.onkeydown = e => {
      if (selection.dismissed) return e.preventDefault();
      if (e.key === "Escape" && e.repeat) return e.preventDefault();
      if (e.key === "Enter" && selection.decorationEnter) {
        if (e.repeat) return e.preventDefault();
        delete selection.decorationEnter;
      }
      if (selection.preedit || e.isComposing || e.keyCode === 229) return;
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.code === "KeyK" &&
          this.canFormatLabel(selection) && this.find("#design-panel").getClientRects().length) {
        e.preventDefault();
        e.stopPropagation();
        if (!e.repeat) {
          beginLabelRange(selection);
          // Take keyboard input immediately, even with a draft measurement
          // in flight. Its reply may populate only an untouched field.
          selection.linking = { loading: true };
          this.inspectLink();
          this.linkInput.focus();
          if (this.host.shadowRoot.activeElement !== this.linkInput) return this.endRangeLink({ cancel: true });
          this.previewLabel(selection);
        }
        return;
      }
      const toggle = (e.ctrlKey || e.metaKey) && !e.altKey && (e.shiftKey
        ? { Digit7: "numbers", Digit8: "bullets" }
        : { KeyB: "bold", KeyI: "italic", KeyU: "underline" })[e.code];
      if (toggle) {
        e.preventDefault();
        if (!e.repeat && !selection.pathQuads) this.formatLabel(selection, toggle);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.code === "KeyZ" && undoQueued(selection.point, e.shiftKey)) {
        e.preventDefault();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.code === "KeyZ" && undoSaved(e)) return;
      if (e.key === "Tab" && !e.ctrlKey && !e.metaKey && !e.altKey &&
          this.canFormatLabel(selection) && inLabelList(selection, this.state.listParagraphs)) {
        e.preventDefault();
        this.formatLabel(selection, e.shiftKey ? "outdent" : "indent");
        return;
      }
      if (e.key === "Tab" && !selection.changed && !this.busy && !e.ctrlKey && !e.metaKey && !e.altKey) {
        this.clearTextSelection();
        return canvas.onkeydown(e);
      }
      const deleting = (e.key === "Backspace" || e.key === "Delete") && (e.altKey || e.metaKey || e.ctrlKey);
      // WebKit may decide how much to delete before firing beforeinput.
      const controlDelete = macWebKit && e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey;
      const backward = e.key === "Backspace" || (controlDelete && e.key === "h");
      const forward = !e.shiftKey && (e.key === "Delete" || (controlDelete && e.key === "d"));
      if (!deleting && selection.changed && !selection.point && (backward || forward))
        selectCluster(backward ? "deleteContentBackward" : "deleteContentForward");
      const { horizontal, motion, left, extend } = labelMovement(e, deleting);
      if ((horizontal || motion) && !input.hasAttribute("aria-invalid") && (selection.changed || !selection.text.includes("\r"))) {
        e.preventDefault();
        beginLabelRange(selection);
        const pending = selection.point;
        if (pending?.history && !pending.edits.length && !motion) {
          const { direction, restoresText } = this.queuedLabelHistory(selection);
          if (!restoresText) {
            this.moveLabelCaret(selection, left, extend, direction);
            return;
          }
        }
        if (pending) pending.edits.push(motion ? { motion, extend } : { left, extend });
        else if (motion) selection.point = { motion, extend, edits: [] };
        else this.moveLabelCaret(selection, left, extend);
        if (deleting) {
          delete selection.point.redo;
          selection.point.edits.push({
            inputType: left ? "deleteContentBackward" : "deleteContentForward", needsMotion: true,
          });
        }
        if (pending) return;
        this.previewLabel(selection);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        selection.dismissed = true;
        if (input.hasAttribute("aria-invalid")) this.clearTextSelection();
        else this.finishLabelInput(true);
        // A missed box needs the textarea's native history. Let dismissal
        // move focus to the canvas after replaying the requested Undo.
        if (!selection.point?.edits.some(edit => edit.history)) canvas.focus({ preventScroll: true });
      } else if (!selection.changed && ["Backspace", "Delete"].includes(e.key)) {
        e.preventDefault();
        input.oninput();
      }
    };
    input.onblur = event => {
      if (!selection.linking && !this.isLabelFormatControl(event.relatedTarget)) this.finishLabelInput();
    };
    this.host.shadowRoot.append(input);
    input.focus({ preventScroll: true });
    if (rejected !== undefined) input.select();
    this.paint();
  }
  labelDirection(label) {
    return (this.state?.textTarget === label.id ? this.state.textDirection : label.direction) ?? "AUTO";
  }
  queuedLabelHistory(label) {
    let direction = this.labelDirection(label);
    let restoresText = false;
    let pendingFormat = false;
    if (!label.formats) return { direction, restoresText };
    const { undo, redo } = label.formatHistory;
    const history = { undo: undo.slice(), redo: redo.slice() };
    const pending = new Set(label.rich?.steps);
    // The caret can move before either a format or its Undo is acknowledged.
    for (const action of [label.formatAction, ...label.formats]) {
      if (!action) continue;
      if (action.steps?.filter(step => pending.delete(step)).length) {
        if (!action.history) {
          history.undo.length = 0;
          pendingFormat = false;
        }
        history.undo.push({ direction, typing: true });
        history.redo.length = 0;
      }
      if (action.history) {
        const stack = history[action.history];
        // An unacknowledged format can be a no-op, exposing an earlier typing entry.
        restoresText ||= pendingFormat && stack.some(entry => entry.typing);
        const entry = stack.pop();
        if (entry) {
          restoresText ||= !!entry.typing;
          history[action.history === "undo" ? "redo" : "undo"].push({ ...entry, direction });
          direction = entry.direction;
        }
        continue;
      }
      if (action.toggle !== "textDirection" || action.input !== direction) {
        pendingFormat = true;
        history.undo.push({ direction });
        history.redo.length = 0;
        if (action.toggle === "textDirection") direction = action.input;
      }
    }
    return { direction, restoresText };
  }
  moveLabelCaret(selection, left, extend, direction = this.queuedLabelHistory(selection).direction) {
    const { input } = selection;
    const { value, selectionStart: start, selectionEnd: end, selectionDirection } = input;
    const reverse = selectionDirection === "backward";
    const cursor = reverse ? start : end;
    const forward = left === (resolveTextDirection(direction, value) === "RTL");
    const next = !extend && start !== end ? (left ? start : end)
      : forward ? nextGraphemeBoundary(value, cursor) : previousGraphemeBoundary(value, cursor);
    const anchor = extend ? (reverse ? end : start) : next;
    input.setSelectionRange(Math.min(anchor, next), Math.max(anchor, next), next < anchor ? "backward" : "forward");
  }
  canvasCheckbox(pane, event, target, index) {
    const x = (event.offsetX - pane.left) / pane.scale, y = (event.offsetY - pane.top) / pane.scale;
    const hit = (row, hanging) => {
      const checks = this.images.get(row.id)?.checks;
      if (!checks || (hanging && !checks.hanging) || row.hidden || row.locked) return;
      const local = new DOMMatrix(checks.axes).inverse().transformPoint({ x: x - row.x, y: y - row.y });
      if (hanging && (local.x >= 0 || local.x < -checks.hanging || local.y < 0 || local.y > row.height)) return;
      // As in Core checklistBoxIn, actual ink wins over neighbouring padding.
      for (const padded of [false, true]) {
        for (const box of checks.boxes) {
          const room = padded ? box.pad : 0;
          if (local.x >= box.x - room && local.x <= box.x + box.size + room &&
              local.y >= box.y - room && local.y <= box.y + box.size + room)
            return { kind: "formatText", id: row.id, toggle: "check", start: box.start, end: box.start };
        }
      }
    };
    const direct = target && hit(target, false);
    if (direct) return direct;
    const page = this.state.panePages?.[index];
    const hanging = page && page.page !== this.state.page ? page.rows : this.hangingChecklists;
    for (const row of hanging) {
      if (row === target) continue;
      const outside = hit(row, true);
      if (outside) return outside;
    }
  }
  placeLabelCaret(canvas, pane, event, word = false) {
    const selection = this.textSelection;
    if (selection?.canvas !== canvas || selection.dismissed || selection.preedit || (!selection.changed && selection.text.includes("\r")) ||
        selection.input.hasAttribute("aria-invalid") || event.button || this.hand || this.zoomKey ||
        (!word && !event.isPrimary) || (this.busy && !selection.formats) || pane.scale < minZoom) return false;
    const row = this.selected();
    const x = (event.offsetX - pane.left) / pane.scale, y = (event.offsetY - pane.top) / pane.scale;
    const box = selection.ready && selection.box || row;
    const local = new DOMMatrix(box.axes ?? selection.axes).inverse().transformPoint({ x: x - row.x, y: y - row.y });
    if (!(local.x >= 0 && local.x <= box.width && local.y >= 0 && local.y <= box.height)) return false;
    event.preventDefault();
    const { input } = selection;
    input.focus({ preventScroll: true });
    beginLabelRange(selection);
    const anchor = input.selectionDirection === "backward" ? input.selectionEnd : input.selectionStart;
    if (!word && event.pointerType === "mouse") {
      canvas.setPointerCapture(event.pointerId);
      selection.drag = { pointer: event.pointerId, x, y };
    }
    const check = !word && !event.shiftKey && this.state.listParagraphs?.some(p => p.listType === "CHECKLIST");
    if (!word) selection.press = check ? {} : null;
    const press = selection.press;
    if (word && press?.box) return true;
    if (selection.point?.edits.length || selection.point?.check || selection.point?.history || selection.point?.command) {
      const click = { x, y, word, check, press, shift: event.shiftKey };
      selection.point.edits.push({ click });
      if (!word && selection.drag?.pointer === event.pointerId) selection.drag.queued = click;
    } else {
      if (!word && event.shiftKey && selection.point) {
        selection.point.move = { x, y };
        return true;
      }
      selection.point = { x, y, word, check, press, anchor: event.shiftKey ? anchor : null, edits: [] };
      this.previewLabel(selection);
    }
    return true;
  }
  extendLabelCaret(canvas, pane, event) {
    const selection = this.textSelection;
    if (selection?.canvas !== canvas || selection.drag?.pointer !== event.pointerId) return false;
    const { input, drag, point } = selection;
    if (event.type === "pointerup") delete selection.drag;
    const x = (event.offsetX - pane.left) / pane.scale, y = (event.offsetY - pane.top) / pane.scale;
    if ((drag.x === x && drag.y === y) || selection.preedit) return true;
    // A drag begun behind queued input belongs to its own press, even
    // when release arrives before the previous caret has been measured.
    if (drag.queued) {
      drag.queued.move = { x, y };
      Object.assign(drag, { x, y });
      return true;
    }
    if (point?.edits.length) return true;
    Object.assign(drag, { x, y });
    if (point) {
      // Resolve the press before moving. Only the last pending move matters.
      point.move = { x, y };
    } else {
      const anchor = input.selectionDirection === "backward" ? input.selectionEnd : input.selectionStart;
      selection.point = { x, y, anchor, edits: [] };
      this.previewLabel(selection);
    }
    return true;
  }
  replayLabelEdits(selection, point) {
    delete selection.point;
    const { input } = selection;
    for (const [i, { inputType, data, left, extend, click, motion, toggle, input: linkInput, checkAt, history }] of point.edits.entries()) {
      if (history) {
        const rich = selection.rich;
        if (selection.formats) selection.formats.push({ history });
        else if ((history === "undo" ? rich?.steps.length : rich?.redo.length) &&
            this.host.shadowRoot.activeElement === input) replayLabelCommand(selection, history);
        else if (selection.formatHistory) this.queueLabelFormat(selection, { history });
        else if (rich?.saved && !rich.steps.length) this.command(history);
        continue;
      }
      if (toggle) {
        this.formatLabel(selection, toggle, checkAt, linkInput);
        continue;
      }
      if (click || motion) {
        if (click && selection.drag?.queued === click) delete selection.drag.queued;
        const anchor = input.selectionDirection === "backward" ? input.selectionEnd : input.selectionStart;
        selection.point = { ...click, motion, extend, anchor: click?.shift ? anchor : null, edits: point.edits.slice(i + 1),
          command: point.command, tab: point.tab };
        this.previewLabel(selection);
        return;
      }
      if (left !== undefined) {
        this.moveLabelCaret(selection, left, extend);
        continue;
      }
      const backward = inputType === "deleteContentBackward";
      const remove = backward || inputType === "deleteContentForward";
      const text = remove ? "" : inputType === "insertLineBreak" ? "\n" : data;
      let { selectionStart: start, selectionEnd: end } = input;
      if (remove && start === end) {
        if (backward) start = previousGraphemeBoundary(input.value, start);
        else end = nextGraphemeBoundary(input.value, end);
        if (start === end) continue;
        input.setSelectionRange(start, end);
      }
      // Preserve the textarea's undo stack while focused. Escape or blur
      // may already have moved focus while the worker was answering.
      if (selection.rich) selection.rich.range = { start, end };
      if (this.host.shadowRoot.activeElement === input &&
          replayLabelCommand(selection, remove ? "delete" : "insertText", text)) continue;
      input.setRangeText(text, start, end, "end");
      recordLabelChange(selection, inputType);
    }
    if (!selection.formats) delete selection.formatHistory;
    if (selection.detached) return;
    if (point.command && selection.formats && this.active === point.tab) {
      const [name] = point.command;
      if (name === "undo" || name === "redo") {
        selection.formats.push({ history: name, command: point.command });
        return;
      }
      const endsText = endsLabelInput.includes(name);
      if (endsText || name === "saveCopy" || name === "openSelected") {
        if (endsText) selection.finish = true;
        this.afterEdit ??= point.command;
        return;
      }
    }
    // Let the reply handler finish any blur before replaying other commands.
    if (point.command) queueMicrotask(() => {
      if (this.closed || this.active !== point.tab) return;
      if (this.retainingLabel && ["saveCopy", "undo"].includes(point.command[0])) this.afterEdit ??= point.command;
      else this.command(...point.command);
    });
  }
  lengthInput(draft, value, suffix) {
    if (draft.axis) return { tag: draft.axis, value };
    if (!draft.unit) return value;
    return { value, unit: suffix === "%" ? "PERCENT" : suffix === "px" ? "PIXELS" : draft.unit };
  }
  previewStyle(draft, value, suffix) {
    if (draft.key !== "decorationColor" && !Number.isFinite(Math.fround(value))) return;
    draft.workingValue = value;
    draft.next = this.lengthInput(draft, value, suffix);
    if (draft.unit) draft.unit = draft.next.unit;
    return this.drawStylePreview(draft);
  }
  holdStylePreview(draft) {
    this.releaseStylePreview(false);
    this.styleCommitPreview = draft;
  }
  releaseStylePreview(repaint = true) {
    const draft = this.styleCommitPreview;
    if (!draft) return;
    this.styleCommitPreview = null;
    draft.raster?.bitmap.close();
    if (repaint && !this.closed) this.paint();
  }
  async drawStylePreview(draft) {
    if (draft.drawing || this.busy) return;
    const { label, id, tab, key } = draft;
    const worker = this.worker;
    const current = () => !this.closed && this.styleDraft === draft && this.active === tab &&
      this.state?.textTarget === id && this.textSelection === label && !this.busy;
    draft.drawing = true;
    try {
      while (current() && draft.next !== undefined) {
        const input = draft.next;
        delete draft.next;
        try {
          // Before the first keystroke the textarea is empty while
          // the full original text is selected on the canvas.
          const original = label && !label.changed;
          const text = original ? label.text : label?.input.value;
          const result = await this.ask(worker, { op: "draftText", id, revision: this.state.revision, visit: this.state.visit,
            text, changes: original ? undefined : label && labelChanges(label, text), start: original ? 0 : label?.input.selectionStart ?? 0,
            end: original ? text.length : label?.input.selectionEnd ?? 0, [key === "decorationColor" ? "colorPreview" : "lengthPreview"]: { toggle: key, input, layer: !label } });
          if (!current() || draft.next !== undefined) continue;
          const raster = (await this.decode(result, true)).get(result.rasterId ?? id);
          if (!current() || draft.next !== undefined) {
            raster?.bitmap.close();
            continue;
          }
          draft.raster?.bitmap.close();
          Object.assign(draft, { ready: true, raster, rasterId: result.rasterId, box: result.box, caret: result.caret, rects: result.rects });
          this.paint();
        } catch (error) {
          if (current() && draft.next === undefined) this.notice(error.message, true);
        }
      }
    } finally {
      draft.drawing = false;
    }
  }
  async previewLabel(selection) {
    const { input, id } = selection;
    if (selection.point?.history) {
      if (!selection.point.ready || selection.preedit) return;
      this.replayLabelEdits(selection, selection.point);
      if (selection.finish && !selection.point && !this.retainingLabel) return this.finishLabelInput();
    }
    const hit = selection.pathHit;
    if (hit && (selection.point || hit.text !== input.value ||
        hit.offset !== input.selectionStart || hit.offset !== input.selectionEnd)) delete selection.pathHit;
    selection.next = { op: "draftText", pathHit: selection.pathHit?.point, id, revision: this.state.revision, visit: this.state.visit,
      text: input.value, changes: labelChanges(selection, input.value), start: input.selectionStart, end: input.selectionEnd };
    if (selection.drawing || (selection.preedit && selection.point)) return;
    selection.drawing = true;
    const worker = this.worker;
    try {
      while (this.textSelection === selection && selection.next && !this.retainingLabel) {
        const point = selection.point;
        // A previous raster may have finished mid-composition. Measure the
        // restored buffer once compositionend has queued the final text.
        if (point && selection.preedit) return;
        const request = selection.next;
        if (point?.motion) {
          const reverse = input.selectionDirection === "backward";
          Object.assign(request, { op: "draftMove", motion: point.motion, extend: point.extend,
            offset: reverse ? request.start : request.end, anchor: reverse ? request.end : request.start });
        } else if (point) {
          Object.assign(request, { op: "draftPoint", x: point.x, y: point.y, word: point.word, check: point.check });
        }
        selection.next = null;
        try {
          // Only one response handler owns the worker. A commit can follow
          // the reply immediately, without waiting for bitmap decoding.
          let result;
          try {
            result = await this.ask(worker, request);
          } catch (error) {
            if (request.op !== "draftMove" || error.message !== "text-too-large" || point.edits[0]?.needsMotion ||
                this.textSelection !== selection || selection.point !== point || selection.preedit || input.value !== request.text)
              throw error;
            const direction = this.state.textTarget === id ? this.state.textDirection : selection.direction;
            result = unmeasuredLabelMotion(request, selection.pendingDirection ?? direction ?? "AUTO");
            if (!result) throw error;
          }
          if (point) {
            if (this.textSelection !== selection || selection.point !== point) continue;
            if (selection.preedit) return;
            if (input.value === request.text && result.checkAt !== undefined) {
              // A box press edits its own paragraph without moving the
              // active selection. It precedes any keys typed during layout.
              // The browser sends dblclick after the second press. Core
              // consumes a box before interpreting the click count.
              point.press.box = true;
              if (point.edits[0]?.click?.word) point.edits.shift();
              point.edits.unshift({ toggle: "check", checkAt: result.checkAt });
              delete selection.drag;
            } else if (input.value === request.text && point.press?.all) {
              input.select();
            } else if (input.value === request.text && selection.changed) {
              const cursor = result.offset, anchor = result.anchor ?? point.anchor ?? cursor;
              if (point.move) {
                selection.point = { ...point, motion: null, word: false, check: false, ...point.move, move: null, anchor };
                this.previewLabel(selection);
                continue;
              }
              if (result.pathHit && anchor === cursor)
                selection.pathHit = { text: request.text, offset: cursor, point: result.pathHit };
              input.setSelectionRange(Math.min(anchor, cursor), Math.max(anchor, cursor),
                cursor < anchor ? "backward" : "forward");
            } else if (point.motion && point.edits[0]?.needsMotion) {
              // A native history action may have already replaced this draft.
              point.edits.shift();
            }
            this.replayLabelEdits(selection, point);
            if (!selection.point && selection.finish && !this.retainingLabel) return this.finishLabelInput();
            this.previewLabel(selection);
            continue;
          }
          if (this.textSelection !== selection || !selection.changed || input.hasAttribute("aria-invalid") || selection.next) continue;
          const raster = (await this.decode(result, true)).get(result.rasterId ?? id);
          if (this.textSelection !== selection || !selection.changed || input.hasAttribute("aria-invalid") || selection.next) {
            raster?.bitmap.close();
            continue;
          }
          selection.raster?.bitmap.close();
          Object.assign(selection, { raster, rasterId: result.rasterId, ready: true, box: result.box, caret: result.caret, rects: result.rects,
            pathCaret: result.pathCaret, pathQuads: result.pathQuads });
          selection.caseStyle = result.caseStyle;
          if (!selection.formats) delete selection.pendingPaint;
          this.inspectTypography();
          if (selection.linking?.loading) {
            const link = selection.linking;
            link.loading = false;
            link.current = result.textLink;
            if (!link.typed || link.current?.type === "NODE") {
              if (link.current?.type === "NODE") {
                this.unlink.hidden = false;
                this.unlink.focus();
              }
              this.inspectLink();
              if (this.host.shadowRoot.activeElement === this.linkInput) this.linkInput.select();
            }
          }
          this.resetCaretBlink(selection);
          this.paint();
        } catch (error) {
          if (point && selection.point === point) {
            if (selection.preedit) return;
            // Never delete the previous selection when measurement failed.
            if (point.motion && point.edits[0]?.needsMotion) point.edits.shift();
            this.replayLabelEdits(selection, point);
            if (!selection.point && selection.finish && !this.retainingLabel) return this.finishLabelInput();
          }
          if (this.textSelection === selection && !selection.next) this.notice(error.message, true);
        }
      }
    } finally {
      selection.drawing = false;
    }
  }
  async commitLabel(label, intent) {
    const { text } = intent;
    const before = this.state;
    const saved = intent.changes ?? [{ start: 0, end: label.text.length, text }];
    if (label.rich) {
      label.rich.saving = saved;
      splitLabelTyping(label, !!this.formatDestination);
    } else label.replacing = saved[0];
    try {
      await this.applyOnce(intent);
    } finally {
      delete label.replacing;
      if (label.rich) {
        if (label.rich.undoOnCommit && this.state.revision !== before.revision) label.undoAfterSave = true;
        delete label.rich.undoOnCommit;
        delete label.rich.saving;
      }
      // Decoding can fail after the worker has committed the replacement.
      if (this.state !== before) {
        rebaseChecklistPresses(label, intent);
        label.text = text;
        if (label.rich) {
          const draft = label.rich;
          if (this.state.revision !== before.revision) draft.saved = true;
          if (saved.every((change, i) => draft.steps[i]?.change === change))
            draft.steps.splice(0, saved.length);
          else {
            draft.steps.length = draft.redo.length = 0;
            draft.value = text;
            recordLabelChange(label);
          }
        }
      }
    }
  }
  canFormatLabel(label) {
    return !label.pathQuads && (!this.busy || this.retainingLabel) && !label.input.hasAttribute("aria-invalid") &&
      (label.changed || !label.text.includes("\r"));
  }
  applyBoardShorthand(label) {
    if (this.state.documentKind !== "board" || this.busy || label.point || label.preedit || label.pathQuads) return;
    const { input, id } = label;
    const caret = input.selectionStart;
    const start = input.value.lastIndexOf("\n", caret - 1) + 1;
    if (caret !== input.selectionEnd || !/^(-|\*|1\.|\[[ x]?\]) $/.test(input.value.slice(start, caret))) return;
    const text = input.value;
    const intent = labelIntent(label, text);
    return this.run(async () => {
      if (intent) await this.commitLabel(label, intent);
      const revision = this.state.revision;
      await this.applyOnce({ kind: "boardListShorthand", id, caret });
      if (revision === this.state.revision) return;
      const current = input.value;
      const { selectionStart, selectionEnd, selectionDirection } = input;
      label.text = text.slice(0, start) + text.slice(caret);
      const offset = index => index <= start ? index : Math.max(start, index - (caret - start));
      if (current.slice(start, caret) === text.slice(start, caret)) {
        input.setRangeText("", start, caret);
        input.setSelectionRange(offset(selectionStart), offset(selectionEnd), selectionDirection);
      }
      label.rich = { value: label.text, steps: [], redo: [], saved: true };
      label.startedFromText = true;
      recordLabelChange(label);
      this.previewLabel(label);
    }, false, false, true);
  }
  formatLabel(label, toggle, checkAt, input, preview) {
    if (label.point) {
      delete label.point.redo;
      label.point.edits.push({ toggle, input });
      return;
    }
    if (!this.canFormatLabel(label)) return;
    beginLabelRange(label, !!this.formatDestination);
    if (!label.rich) {
      // The first range style turns even a plain label into rich text.
      // A pending whole-label Save and any typing after it need separate
      // steps so the queued shortcut still owns the latter after Save.
      const change = label.replacing;
      label.rich = change
        ? { value: change.text, steps: [{ change, removed: label.text }], redo: [], saving: [change] }
        : { value: label.text, steps: [], redo: [], range: { start: 0, end: label.text.length } };
      recordLabelChange(label);
    }
    const { value, selectionStart, selectionEnd } = label.input;
    splitLabelTyping(label, !!this.formatDestination);
    const action = { toggle, start: checkAt ?? selectionStart, end: checkAt ?? selectionEnd, value, steps: label.rich.steps.slice() };
    if (input !== undefined) action.input = input;
    if (preview?.ready) {
      this.holdStylePreview(preview);
      action.preview = preview;
    }
    // Focus can move to the next picker channel before this range
    // edit reaches the worker or its refreshed measurement arrives.
    if (toggle === "decorationColor" && input && input !== "TEXT") {
      label.pendingPaint = { start: action.start, end: action.end, value, input };
      this.inspectTypography();
    }
    if (toggle === "numbers" || toggle === "bullets" || toggle === "listType") label.pendingList = true;
    label.formatTail = label.rich.steps.at(-1);
    return this.queueLabelFormat(label, action);
  }
  queueLabelFormat(label, action) {
    if (label.formats) return void label.formats.push(action);
    label.formats = [action];
    label.formatHistory ??= { undo: [], redo: [] };
    // A retained Save drains shortcuts after writing its own snapshot.
    if (!this.busy) return this.run(() => this.drainFormats(label), false, false, true);
  }
  async drainFormats(label) {
    const history = label.formatHistory;
    let plainTab = false;
    try {
      while (label.formats.length && !this.closed) {
        label.formatAction = label.formats.shift();
        const { toggle, start, end, value, steps, history: command, input, preview, command: deferredCommand } = label.formatAction;
        // Commit the typing captured by this shortcut or dismissal Undo.
        const pending = new Set(label.rich.steps);
        const changes = steps?.filter(step => pending.has(step)).map(step => step.change);
        const before = label.text;
        if (changes?.length) {
          const revision = this.state.revision;
          const directionBeforeTyping = this.labelDirection(label);
          await this.commitLabel(label, { kind: "editText", id: label.id, text: value, changes });
          if (!command) history.undo.length = 0;
          history.redo.length = 0;
          if (this.state.revision !== revision)
            history.undo.push({ direction: directionBeforeTyping, typing: { before, after: value, changes } });
        }
        if (command) {
          // Never undo a different document action for a no-op toggle.
          const stack = history[command];
          const entry = stack.at(-1);
          if (entry) {
            const direction = this.labelDirection(label);
            await this.applyOnce({ kind: command });
            stack.pop();
            history[command === "undo" ? "redo" : "undo"].push({ ...entry, direction });
            if (entry.typing) {
              const { input, rich } = label;
              const { before, after, changes } = entry.typing;
              let { selectionStart, selectionEnd, selectionDirection } = input;
              const reversing = command === "undo";
              for (const { start, end, text } of reversing ? changes.slice().reverse() : changes) {
                const from = reversing ? start + text.length : end;
                const to = reversing ? end : start + text.length;
                const offset = position => position <= start ? position
                  : position < from ? Math.min(position, to) : position + to - from;
                selectionStart = offset(selectionStart);
                selectionEnd = offset(selectionEnd);
              }
              label.text = rich.value = input.value = reversing ? before : after;
              input.setSelectionRange(selectionStart, selectionEnd, selectionDirection);
              rich.redo.length = 0;
            }
          } else if (plainTab && deferredCommand) this.afterEdit ??= deferredCommand;
          // Input after Undo belongs to the range restored by history.
          if (label.point?.history && !label.formats.some(action => action.history)) label.point.ready = true;
          delete label.formatAction;
          this.previewLabel(label);
          if (entry && !label.formats.length && !label.rich.steps.length && !label.point && !label.preedit) label.finish = true;
          continue;
        }
        if (this.closed || value !== label.text) break;
        // Check the committed range after preceding typing, even if the
        // inspector hasn't received the draft's target yet. Layer links
        // can only be removed, never replaced by typing a URL.
        if (toggle === "link" && input !== "") {
          const offset = start === end ? 0 : start;
          if (this.state.layerLinks?.some(span => span.start <= offset && offset < span.end)) {
            // Keep the queue alive until the command that submitted the
            // draft can attach its Save or tab change to this run.
            await Promise.resolve();
            continue;
          }
        }
        // A reserved Tab can resolve to a plain paragraph after a caret
        // move or list removal. Hand it back to canvas navigation.
        if ((toggle === "indent" || toggle === "outdent") && !touchesList(this.state.listParagraphs, value, start, end)) {
          plainTab = true;
          // Let the current caret replay deliver any keys after Tab before
          // deciding whether the field can relinquish focus.
          await Promise.resolve();
          if (!label.formats.length && !label.rich.steps.length && !label.point && !label.preedit) {
            label.finish = true;
            label.traverse = new KeyboardEvent("keydown", { key: "Tab", shiftKey: toggle === "outdent" });
          }
          continue;
        }
        if (toggle === "inspectorIntent" && input.range && label.text !== value) continue;
        const revision = this.state.revision;
        const direction = this.labelDirection(label);
        try {
          const intent = toggle === "inspectorIntent"
            ? input.range ? { ...input.intent, start, end } : input.intent
            : { kind: "formatText", id: label.id, toggle, start, end, input };
          if (preview) preview.intent = intent;
          await this.applyOnce(intent);
        } finally {
          delete label.formatAction;
          if (!this.closed && this.state.revision !== revision) {
            history.undo.push({ direction });
            history.redo.length = 0;
            label.rich.saved = label.startedFromText = true;
            label.rich.redo.length = 0;
            this.previewLabel(label);
          }
        }
      }
    } finally {
      if (label.point?.history) label.point.ready = true;
      delete label.formatAction;
      if (!label.point || this.closed) delete label.formatHistory;
      delete label.pendingList;
      delete label.formatTail;
      delete label.formats;
    }
  }
  finishLabelInput(recoverImages = false) {
    const selection = this.textSelection;
    if (selection && recoverImages) selection.recoverImages = true;
    // Canvas pointerdown can end editing before the field blurs. Submit
    // against the outgoing range and let a destination wait for its reply.
    const draft = this.styleDraft;
    if (selection && draft?.label === selection) selection.input.focus({ preventScroll: true });
    if (selection?.point && selection.preedit) selection.endComposition();
    if (selection && (this.retainingLabel || selection.point?.check || selection.point?.edits.length ||
        selection.point?.command || selection.point?.history)) {
      selection.finish = true;
      return draft?.commit;
    }
    // Capture the live edit before removing the composing textarea.
    const intent = selection?.changed && labelIntent(selection, selection.input.value);
    this.clearTextSelection(true, !!selection && this.switchingLabel?.outgoing === selection);
    if (selection?.ticks?.length) {
      // A format command may still have owned the worker on mouse-down.
      // Drain any later typing first and keep each tick as a separate edit.
      if (intent) rebaseChecklistPresses(selection, intent);
      this.tickingCanvas = selection.canvas;
      const first = intent || selection.ticks.shift();
      for (const tick of selection.ticks) this.pendingEdits.push({ tick });
      return this.apply(first, null, null, intent ? selection : null);
    }
    if (intent) return this.apply(intent, null, null, selection);
    if (selection?.recoverImages && this.tabs.get(this.active)?.missingImages?.includes(selection.id))
      return this.run(() => this.applyOnce(null, { op: "refreshImages", revision: this.state.revision }, { keepGuide: true }));
  }
  clearTextSelection(repaint = true, keepDestination = false) {
    if (!keepDestination) this.selectingText = null;
    const selection = this.textSelection;
    if (!selection) return;
    this.textSelection = null;
    clearInterval(selection.blink);
    const focused = this.host.shadowRoot.activeElement === selection.input;
    if (selection.drag && selection.canvas.hasPointerCapture(selection.drag.pointer))
      selection.canvas.releasePointerCapture(selection.drag.pointer);
    selection.input.onblur = null;
    selection.input.remove();
    this.inspectLink();
    this.inspectVariableCollections();
    this.inspectVariableBindings();
    this.inspectVariableBrowser();
    this.inspectSharedStyles();
    if (focused && repaint && !this.closed) selection.canvas.focus({ preventScroll: true });
    selection.raster?.bitmap.close();
    if (repaint) this.paint();
  }
  async run(action, editing = false, navigating = false, keepLabel = false) {
    if (this.busy || this.closed) return;
    const retained = keepLabel && this.textSelection;
    if (!retained) {
      if (this.textSelection?.changed) return this.finishLabelInput();
      this.clearTextSelection();
    }
    this.retainingLabel = !!retained;
    let followUp, failure;
    this.busy = true;
    this.syncChat();
    for (const control of this.variableGroup.elements) control.disabled = true;
    this.variableGroupFilter.disabled = true;
    this.variableTypeFilter.lastElementChild.disabled = true;
    for (const check of this.variableOrder.querySelectorAll("input")) check.disabled = true;
    this.inspectVector();
    this.find(".asset-export").disabled = true;
    this.replaceImageButton.disabled = true;
    this.iconButton.disabled = true;
    this.photoButton.disabled = true;
    this.libraryPublishButton.disabled = true;
    this.libraryCheckButton.disabled = true;
    this.libraryApplyButton.disabled = true;
    this.cropImageButton.disabled = true;
    this.inspectPropertyControls();
    this.slideSizePreset.disabled = true;
    this.slideWidth.disabled = this.slideHeight.disabled = this.slideScaleContent.disabled = this.slideResize.disabled = true;
    // Disabling a field during a move breaks Tab navigation and repeated arrow keys.
    if (!editing) {
      this.slideAddFirst.disabled = true;
      this.slideDelete.disabled = this.slideDuplicate.disabled = this.slideAdd.disabled = this.slideSkipButton.disabled = this.slideNotesField.disabled = this.slideNotesPicker.disabled = true;
      this.slideEarlier.disabled = this.slideLater.disabled = true;
      this.slidePreviousRow.disabled = this.slideNextRow.disabled = this.slideNewRow.disabled = true;
      this.slideRowPosition.disabled = true;
      this.slideDestination.disabled = this.slideBefore.disabled = this.slideAfter.disabled = true;
      for (const control of this.typography) control.disabled = !(retained && control === this.formatDestination);
      for (const field of this.fields) field.disabled = true;
      for (const entry of this.layoutFields) entry.input.disabled = true;
      this.layoutMode.disabled = true;
      this.layoutWrap.disabled = true;
      for (const menu of this.sizingMenus) menu.disabled = true;
      for (const menu of this.limitMenus) menu.disabled = true;
      for (const control of this.gridTracks.querySelectorAll("button, input, select")) control.disabled = true;
      this.addVariableCollection.disabled = true;
      this.variableDuplicate.disabled = true;
      this.variableRemove.disabled = true;
      this.variablePublishingVisibility.disabled = true;
      this.variableUnit.disabled = true;
      this.variableScopes.disabled = true;
      for (const input of [this.variableDescription, this.variableCssName])
        if (!navigating || !input.matches(":focus")) input.disabled = true;
      for (const button of this.variableOrder.querySelectorAll("button")) button.disabled = true;
      for (const field of this.variableCollectionGroup.querySelectorAll("input, button, select")) field.disabled = true;
      this.paddingToggle.disabled = true;
      for (const button of this.flexAlignButtons) button.disabled = true;
      this.autoGap.disabled = true;
    }
    this.inspectSharedStyles();
    this.navigating = navigating;
    this.editing = editing;
    this.host.setAttribute("aria-busy", "true");
    if (!navigating) {
      this.notice(operationLabels[this.language].working);
      this.showingWorking = true;
    }
    try {
      await action();
      // A non-editing action (such as a zoom) can also own the worker.
      for (let i; !this.closed && (i = this.pendingEdits.findIndex(edit => edit.nudge)) >= 0;)
        await this.applyNudge(this.pendingEdits.splice(i, 1)[0]);
      for (let i; !this.closed && (i = this.pendingEdits.findIndex(edit => edit.variableMetadata || edit.cssReferences)) >= 0;) {
        // Keep beforeUnload armed on a clean tab until the worker acknowledges the edit.
        const { tab, variableMetadata, variableValue, cssReferences } = this.pendingEdits[i];
        if (variableMetadata) await this.applyBrowsedVariableMetadata(tab, variableMetadata);
        else await this.applyQueuedCss(tab, variableValue, cssReferences);
        this.pendingEdits.splice(i, 1);
      }
      followUp = this.afterEdit;
    } catch (error) {
      failure = error;
      // Welcome disables its tour button until the tour opens or fails.
      if (this.afterEdit?.[0] === "tour") followUp = this.afterEdit;
      if (!this.closed) this.notice(error instanceof DocumentFailure ? error : error.message, true);
    } finally {
      if (retained && (failure || !retained.next)) delete retained.pendingPaint;
      if (failure && this.drag?.position) this.cancelMove();
      this.formatDestination = null;
      this.activeFormat = null;
      this.pendingEdits.length = 0;
      this.tickingCanvas = null;
      this.queuedMove = false;
      if (this.pendingMove) {
        this.pendingMove = null;
        if (!this.closed) this.paint();
      }
      this.mapActivation = undefined;
      this.afterEdit = undefined;
      this.switchingVariable = false;
      this.retainingLabel = this.navigating = this.editing = this.busy = false;
      this.host.setAttribute("aria-busy", "false");
      this.inspect();
      this.releaseStylePreview();
      const finishSample = this.finishSampleEdit;
      this.finishSampleEdit = null;
      finishSample?.(failure);
      if (this.styleDraft?.next !== undefined) this.drawStylePreview(this.styleDraft);
    }
    if (retained && this.textSelection === retained && !this.closed) {
      // Even a failed file write can follow a committed document edit.
      // Undo that revision only if no subsequent typing has superseded it.
      const requestedUndo = retained.undoAfterSave;
      delete retained.undoAfterSave;
      if (requestedUndo && !retained.rich.steps.length && !retained.point?.edits.length &&
          !retained.point?.command && !retained.point?.history && !retained.preedit) {
        this.clearTextSelection();
        await this.apply({ kind: "undo" });
        if (failure && !this.closed) this.notice(failure instanceof DocumentFailure ? failure : failure.message, true);
      } else if (retained.finish && !retained.point?.check && !retained.point?.edits.length &&
          !retained.point?.command && !retained.point?.history) {
        await this.finishLabelInput();
        if (retained.traverse && this.host.shadowRoot.activeElement === retained.canvas)
          await retained.canvas.onkeydown(retained.traverse);
      } else if (retained.next || retained.point?.history) this.previewLabel(retained);
    }
    if (followUp && !this.closed) this.command(...followUp);
    this.activateCommentCanvas();
    this.openDrops(failure);
    if (!failure) this.redrawFonts();
    this.updates?.background();
  }
  // Open dropped files in order, each in a new tab, once other work is done.
  // Opening them must not hide why that work failed.
  openDrops(earlier) {
    if (!this.drops.length || this.closed || this.early || this.busy) return;
    // Commit a typed coordinate to its own document. That move opens the files when it ends.
    const field = this.inspectorInputs.find(field => field === this.host.shadowRoot.activeElement);
    field?.blur();
    if (this.busy) return;
    this.cancelMove();
    return this.run(async () => {
      const failures = [];
      // Files dropped meanwhile join this batch, so its report covers them all.
      while (this.drops.length && !this.closed) {
        const file = this.drops.shift();
        try { await this.open(file); }
        catch (error) { failures.push({ file, error }); }
      }
      if (!failures.length) {
        if (earlier) throw earlier;
        return;
      }
      const [{ error }] = failures;
      const kind = failures.every(failure => failure.error.kind === error.kind) ? error.kind : "open";
      const failure = new DocumentFailure(kind, failures.map(({ file, error }) =>
        `\u2068${file.name}\u2069` + (error.message ? `: ${error.message}` : "")).join(" "));
      failure.earlier = earlier;
      throw failure;
    });
  }
  imageChoice() {
    const tab = this.tabs.get(this.active);
    if (this.closed || this.busy || !this.state?.imageTarget || !tab?.worker) return;
    const { imageTarget: nodeId, page, activePane, visit, revision } = this.state;
    return { tab, worker: tab.worker, nodeId, page, activePane, visit, revision };
  }
  currentImageChoice({ tab, worker, nodeId, page, activePane, visit, revision }) {
    const current = this.imageChoice();
    return current?.tab === tab && this.worker === worker && current.nodeId === nodeId && current.page === page &&
      current.activePane === activePane && current.visit === visit && current.revision === revision;
  }
  bindIconPicker() {
    const button = this.iconButton = this.find("#insert-icon");
    const form = this.iconPicker = this.find("#icon-picker");
    const field = form.querySelector("input");
    const status = form.querySelector("p");
    const results = form.querySelector("div");
    let timer, request;
    const report = (index = 0) => {
      status.hidden = !index;
      status.dataset.label = index;
      status.textContent = index ? iconLabels[this.language][index] : "";
    };
    const stop = () => {
      clearTimeout(timer);
      request?.abort();
      request = undefined;
    };
    const choose = async name => {
      const tab = this.tabs.get(this.active);
      if (!tab?.worker || this.busy) return;
      const canvas = this.activeCanvas();
      const pane = this.panes[this.state.activePane ?? 0];
      const point = { x: (canvas.clientWidth / 2 - pane.left) / pane.scale,
        y: (canvas.clientHeight / 2 - pane.top) / pane.scale };
      this.closeIconPicker();
      canvas.focus({ preventScroll: true });
      await this.canvasTransfer("insertIcon", { doc: tab, name, point });
    };
    const search = async () => {
      stop();
      const query = field.value.trim();
      results.replaceChildren();
      report();
      if (!query) return;
      const current = request = new AbortController();
      try {
        const names = await searchIcons({ query, signal: current.signal });
        if (request !== current) return;
        report(names.length ? 0 : 2);
        results.replaceChildren(...names.map(name => {
          const choice = document.createElement("button");
          choice.type = "button";
          choice.title = name;
          choice.setAttribute("aria-label", name);
          const preview = Object.assign(document.createElement("img"),
            { alt: "", loading: "lazy", crossOrigin: "anonymous", referrerPolicy: "no-referrer" });
          preview.src = iconPreviewUrl(name);
          choice.append(preview);
          choice.onclick = () => choose(name);
          return choice;
        }));
      } catch {
        if (request === current) report(3);
      }
    };
    this.closeIconPicker = () => {
      stop();
      form.hidden = true;
      field.value = "";
      results.replaceChildren();
      report();
      button.setAttribute("aria-expanded", "false");
    };
    button.onclick = () => {
      if (!form.hidden) return this.closeIconPicker();
      form.hidden = false;
      button.setAttribute("aria-expanded", "true");
      field.focus({ preventScroll: true });
    };
    field.oninput = () => {
      stop();
      timer = setTimeout(search, 250);
    };
    form.onsubmit = event => {
      event.preventDefault();
      search();
    };
    form.onkeydown = event => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      this.closeIconPicker();
      button.focus({ preventScroll: true });
    };
  }
  bindPhotoPicker() {
    const button = this.photoButton = this.find("#insert-photo");
    const form = this.photoPicker = this.find("#photo-picker");
    const service = form.querySelector("select");
    const password = form.querySelector('input[type="password"]');
    const field = form.querySelector('input[type="search"]');
    const status = form.querySelector("p");
    const results = form.querySelector("div");
    const keys = new Map();
    let timer, request;
    const report = (index = 0) => {
      status.hidden = !index;
      status.dataset.label = index;
      status.textContent = index ? photoLabels[this.language][index] : "";
    };
    const stop = () => {
      clearTimeout(timer);
      request?.abort();
      request = undefined;
    };
    const choose = async item => {
      const tab = this.tabs.get(this.active);
      if (!tab?.worker || button.disabled) return;
      stop();
      const current = request = new AbortController();
      const apiKey = keys.get(item.provider);
      report(8);
      try {
        const { bytes, mimeType } = await fetchStockPhotoBytes({ item, signal: current.signal });
        if (request !== current) return;
        if (this.tabs.get(this.active) !== tab || button.disabled) return report();
        const canvas = this.activeCanvas();
        const pane = this.panes[this.state.activePane ?? 0];
        const point = { x: (canvas.clientWidth / 2 - pane.left) / pane.scale,
          y: (canvas.clientHeight / 2 - pane.top) / pane.scale };
        this.closePhotoPicker();
        canvas.focus({ preventScroll: true });
        await this.canvasTransfer("insertPhoto", { doc: tab, bytes, mimeType, name: "Stock photo", point,
          onCommit: () => void reportStockPhotoUse({ item, apiKey }).catch(() => {}) });
      } catch {
        if (request === current) report(9);
      } finally {
        if (request === current) request = undefined;
      }
    };
    const search = async () => {
      stop();
      results.replaceChildren();
      const provider = service.value;
      const apiKey = keys.get(provider);
      if (!apiKey) return report(4);
      const current = request = new AbortController();
      report(7);
      try {
        const items = await searchStockPhotos({ provider, apiKey, query: field.value, signal: current.signal });
        if (request !== current) return;
        results.replaceChildren(...items.map(item => {
          const tile = document.createElement("div");
          const choice = document.createElement("button");
          choice.type = "button";
          choice.setAttribute("aria-label", item.alt ? `${item.alt} — ${item.author}` : item.author);
          const preview = Object.assign(document.createElement("img"),
            { alt: "", loading: "lazy", crossOrigin: "anonymous", referrerPolicy: "no-referrer" });
          preview.src = item.previewUrl;
          const credit = Object.assign(document.createElement("a"), {
            href: item.authorUrl, textContent: item.author, title: item.author, target: "_blank", rel: "noopener noreferrer",
          });
          choice.append(preview);
          choice.onclick = () => choose(item);
          tile.append(choice, credit);
          return tile;
        }));
        report(items.length ? 0 : 5);
      } catch {
        if (request === current) report(6);
      } finally {
        if (request === current) request = undefined;
      }
    };
    const queueSearch = () => {
      stop();
      results.replaceChildren();
      if (!keys.get(service.value)) return report(4);
      report(7);
      timer = setTimeout(search, 300);
    };
    this.closePhotoPicker = () => {
      stop();
      form.hidden = true;
      password.value = "";
      field.value = "";
      results.replaceChildren();
      report();
      button.setAttribute("aria-expanded", "false");
    };
    button.onclick = () => {
      if (!form.hidden) return this.closePhotoPicker();
      form.hidden = false;
      button.setAttribute("aria-expanded", "true");
      password.value = keys.get(service.value) ?? "";
      void search();
      (password.value ? field : password).focus({ preventScroll: true });
    };
    service.onchange = () => {
      password.value = keys.get(service.value) ?? "";
      void search();
    };
    password.oninput = () => {
      const key = password.value.trim();
      if (key) keys.set(service.value, key);
      else keys.delete(service.value);
      queueSearch();
    };
    field.oninput = queueSearch;
    form.onsubmit = event => {
      event.preventDefault();
      void search();
    };
    form.onkeydown = event => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      this.closePhotoPicker();
      button.focus({ preventScroll: true });
    };
  }
  bindImageCrop() {
    const button = this.cropImageButton = this.find("#crop-image");
    const form = this.imageCropForm = this.find("#image-crop");
    const fields = [...form.querySelectorAll("input")];
    const [apply, cancel] = form.querySelectorAll("button");
    const cropValue = () => {
      if (!this.imageCropChoice || fields.some(field => !field.validity.valid)) return;
      const unchanged = fields.map(field => field.valueAsNumber === Number(field.defaultValue));
      if (unchanged.every(Boolean)) return;
      const [left, top, wide, high] = fields.map(field => field.valueAsNumber);
      const figEdgeTolerance = 100 * 2 ** -24;
      if (left + wide > 100 + (unchanged[0] && unchanged[2] ? figEdgeTolerance : 0) ||
          top + high > 100 + (unchanged[1] && unchanged[3] ? figEdgeTolerance : 0)) return;
      const x = left / 100, y = top / 100;
      const width = Math.min(wide / 100, 1 - x), height = Math.min(high / 100, 1 - y);
      if (Math.fround(width) > 0 && Math.fround(height) > 0) return { x, y, width, height };
    };
    const dismiss = () => {
      this.closeImageCrop();
      button.focus({ preventScroll: true });
    };
    button.onclick = () => {
      if (!form.hidden) return dismiss();
      const choice = this.imageChoice();
      if (!choice || !this.state.imageCropWindow) return;
      this.imageCropChoice = choice;
      for (const field of fields) {
        field.defaultValue = String(Number((100 * this.state.imageCropWindow[field.name]).toPrecision(8)));
        field.value = field.defaultValue;
      }
      apply.disabled = true;
      button.setAttribute("aria-expanded", "true");
      form.hidden = false;
      fields[0].focus({ preventScroll: true });
    };
    cancel.onclick = dismiss;
    form.onkeydown = event => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      dismiss();
    };
    form.oninput = () => { apply.disabled = !cropValue(); };
    form.onsubmit = event => {
      event.preventDefault();
      const choice = this.imageCropChoice;
      const crop = cropValue();
      if (!crop || !this.currentImageChoice(choice)) return;
      const { tab, nodeId } = choice;
      this.closeImageCrop();
      this.activeCanvas().focus({ preventScroll: true });
      this.canvasTransfer("cropImage", { doc: tab, nodeId, crop });
    };
  }
  closeImageCrop() {
    this.imageCropChoice = undefined;
    this.imageCropForm.hidden = true;
    this.cropImageButton.setAttribute("aria-expanded", "false");
  }
  canvasTransfer(action, { doc: tab, clipboardData, dataTransfer, point, nodeId, crop, bytes, mimeType, resetCrop, name, onCommit, pasteInPlace = false }) {
    const input = captureWebTransfer(clipboardData ?? dataTransfer);
    const channel = action === "copy" || action === "cut" ? new MessageChannel() : null;
    const contents = channel && Promise.withResolvers();
    if (channel) {
      try {
        const written = writeWebSelection(contents.promise);
        channel.port1.onmessage = async ({ data }) => {
          contents.resolve(data);
          let ok = false;
          try {
            await written;
            ok = !tab.worker.transferAbort.signal.aborted;
          } catch { /* The worker must not cut without a confirmed write. */ }
          channel.port1.postMessage(ok);
        };
        written.catch(() => {});
      } catch (error) {
        channel.port1.close();
        channel.port2.close();
        throw error;
      }
    }
    return this.run(async () => {
      this.transferring = tab;
      if (action !== "copy") this.clearNudge();
      try {
        const { canvas, left, top, scale } = this.panes[this.state.activePane ?? 0];
        const viewport = action === "paste" ? {
          x: -left / scale, y: -top / scale,
          width: canvas.clientWidth / scale, height: canvas.clientHeight / scale,
        } : undefined;
        const contents = pasteInPlace ? await readWebTransfer() : input;
        if (this.closed || tab.worker.transferAbort.signal.aborted || this.tabs.get(this.active) !== tab) return;
        await this.applyOnce(null, { op: "transfer", action, input: contents, pasteInPlace, point, transferPort: channel?.port2,
          nodeId, crop, bytes, mimeType, resetCrop, name, viewport,
          revision: this.state.revision, pane: this.state.activePane });
        onCommit?.();
      } catch (error) {
        if (action === "drop" && input?.files.length && !this.closed && !tab.worker.transferAbort.signal.aborted &&
            this.tabs.get(this.active) === tab && diagnosticsState() === "on") {
          const svg = input.files.every(file => file.type === "image/svg+xml" || /\.svgz?$/i.test(file.name));
          recordLocalFailure("import", svg ? "svg" : "unknown", error);
        }
        if (action === "insertIcon") throw Error(iconLabels[this.language][4]);
        if (action === "insertPhoto") throw Error(photoLabels[this.language][9]);
        if (action === "cropImage") throw Error(imageCropLabels[this.language][7]);
        if (action !== "replaceImage") throw error;
        throw Error(imageReplacementLabels[this.language][1]);
      }
    }).finally(() => {
      this.transferring = null;
      if (!channel) return;
      contents.reject(Error("No clipboard data"));
      channel.port1.close();
      channel.port2.close();
    });
  }
  stepZoom(index, out) {
    const { scale } = this.panes[index];
    // Automatic fit can be smaller than the manual zoom floor.
    if (out && scale <= minZoom) {
      // No worker request will run the usual focus restoration.
      this.panes[index].canvas.focus();
      return;
    }
    this.command("zoomPane", { index, level: scale * (out ? 0.75 : 1.25) });
  }
  copyOption(id) {
    return this.copyText.option.replace("{id}", id);
  }
  showRevision() {
    this.notice(this.formatEditor(this.state.revision, this.state.nodes));
    this.showingRevision = true;
  }
  showSaved(revision) {
    this.notice(this.copyText.saved.replace("{revision}", revision.toLocaleString(this.language)));
    this.find("output").className = "saved";
    this.savedRevision = revision;
  }
  updateTextDirection() {
    const shell = this.find(".shell");
    document.documentElement.lang = this.language;
    document.documentElement.dir = this.language === "ar" && this.mirror ? "rtl" : "ltr";
    shell.classList.toggle("arabic", this.language === "ar");
    shell.classList.toggle("mirrored", this.language === "ar" && this.mirror);
  }
  publishLanguage(code) {
    this.language = code;
    this.updates?.translate(code);
    this.find("#room-comments-title").textContent = roomCommentLabels[code][0];
    const sort = this.find(".room-sort");
    const [sortLabel, newest, oldest] = roomSortLabels[code];
    sort.setAttribute("aria-label", sortLabel);
    sort.options[0].text = newest;
    sort.options[1].text = oldest;
    const search = this.find(".room-search");
    search.placeholder = roomSearchLabels[code][0];
    search.setAttribute("aria-label", search.placeholder);
    this.find(".room-show-resolved span").textContent = roomReopenLabels[code][2];
    this.find(".room-only-mine span").textContent = roomSearchLabels[code][2];
    this.find(".room-only-page span").textContent = roomSearchLabels[code][3];
    this.find(".room-hide-comments span").textContent = roomHideLabels[code];
    this.find('.comment-menu [data-action="copy"]').textContent = roomCopyTextLabels[code];
    const [removeComment, deleteCommentTitle, deleteCommentDetails] = roomDeleteLabels[code];
    this.find('.comment-menu [data-action="delete"]').textContent = removeComment;
    this.find("#comment-delete-title").textContent = deleteCommentTitle;
    this.find("#comment-delete-details").textContent = deleteCommentDetails;
    this.find('.comment-delete [type="button"]').textContent = closeLabels[code].split("|")[3];
    this.find('.comment-delete [type="submit"]').textContent = removeComment;
    this.find('.comment-menu [data-action="hide"]').textContent = roomHideLabels[code];
    const more = this.find('.thread-card [data-action="more"]');
    more.title = roomMoreActionsLabels[code];
    more.setAttribute("aria-label", more.title);
    const room = this.tabs.get(this.active)?.room;
    if (room) this.renderRoomComments(room);
    this.labelFind();
    if (this.state) this.statuses.inspect();
    this.syncModeTools();
    this.syncMotionControl();
    this.syncBehaviourControl();
    this.syncPresentationControl();
    const [insertIcon, searchIcon] = iconLabels[code];
    this.iconButton.textContent = insertIcon;
    const iconSearch = this.iconPicker.querySelector("input");
    iconSearch.placeholder = searchIcon;
    const iconStatus = this.iconPicker.querySelector("p");
    if (!iconStatus.hidden) iconStatus.textContent = iconLabels[code][iconStatus.dataset.label];
    const [insertPhoto, ...photoFields] = photoLabels[code];
    this.photoButton.textContent = insertPhoto;
    this.photoPicker.querySelectorAll("label span").forEach((label, index) => label.textContent = photoFields[index]);
    const photoStatus = this.photoPicker.querySelector("p");
    if (!photoStatus.hidden) photoStatus.textContent = photoLabels[code][photoStatus.dataset.label];
    this.replaceImageButton.textContent = imageReplacementLabels[code][0];
    const [crop, ...cropLabels] = imageCropLabels[code];
    this.cropImageButton.textContent = crop;
    this.imageCropForm.querySelectorAll("label span, button").forEach((element, index) => {
      element.textContent = cropLabels[index];
    });
    const [warning, support, dismiss] = gamutLabels[code];
    this.gamut.querySelector("span").textContent = warning;
    this.gamut.querySelector("a").textContent = support;
    this.gamut.querySelector("button").textContent = dismiss;
    this.showFontIssues();
    this.updateTextDirection();
    if (this.showingWorking) this.find("output").textContent = operationLabels[code].working;
    this.panelText = panelLabels[code];
    const [styleLabel, solid, dotted, wavy, skipInk] = underlineLabels[code];
    this.underlineOptions.querySelector("span").textContent = styleLabel;
    this.underlineStyle.replaceChildren(new Option(solid, "SOLID"), new Option(dotted, "DOTTED"), new Option(wavy, "WAVY"));
    for (const menu of this.figureMenus) {
      menu.previousElementSibling.textContent = figureLabels[code][menu.dataset.property];
      menu.replaceChildren();
    }
    this.features.setAttribute("aria-label", openTypeLabels[code]);
    this.featureButtons.forEach((button, i) => { button.textContent = featureLabels[code][i]; });
    this.skipInk.textContent = skipInk;
    const lengths = underlineLengthLabels[code];
    this.lengthModes.forEach((mode, i) => {
      mode.previousElementSibling.querySelector("span").textContent = lengths[i * 2];
      mode.setAttribute("aria-label", lengths[i * 2 + 1]);
      mode.replaceChildren(new Option(lengths[4], "AUTO"), new Option(lengths[5], "FIXED"));
    });
    this.faceButtons.forEach((button, i) => {
      const label = faceLabels[code][i];
      button.title = label + " (" + (appleKeys ? "⌘" : "Ctrl+") + button.value[0] + ")";
      button.setAttribute("aria-label", label);
    });
    this.decorationButtons.forEach((button, i) => {
      button.title = decorationLabels[code][i];
      button.setAttribute("aria-label", button.title);
    });
    const [directionLabel, automatic, trimLabel, standard, capHeight] = textBoxLabels[code];
    const [directionMenu, trimMenu, truncationMenu, resizeMenu] = this.boxMenus;
    const [resize, autoWidth, growHeight, fixedSize] = resizeLabels[code];
    resizeMenu.previousElementSibling.textContent = resize;
    resizeMenu.replaceChildren(new Option(autoWidth, "WIDTH_AND_HEIGHT"), new Option(growHeight, "HEIGHT"),
      new Option(fixedSize, "NONE"));
    const [truncationTitle, disabledText, ending, lineLimit] = truncationLabels[code];
    truncationMenu.previousElementSibling.textContent = truncationTitle;
    truncationMenu.replaceChildren(new Option(disabledText, "DISABLED"), new Option(ending, "ENDING"));
    const [, , autoHeight, modeLabel, fixedHeight] = textLengthLabels[code];
    this.heightMode.previousElementSibling.textContent = modeLabel;
    this.heightMode.replaceChildren(new Option(autoHeight, "AUTO"), new Option(fixedHeight, "FIXED"));
    this.textLengthInputs.forEach((field, i) => {
      field.previousElementSibling.textContent = textLengthLabels[code][i];
    });
    this.fontFamily.previousElementSibling.textContent = fontFamilyLabels[code];
    this.fontFace.previousElementSibling.textContent = fontWeightLabels[code];
    this.fontSize.previousElementSibling.textContent = sizeLabels[code];
    this.maxLines.previousElementSibling.textContent = lineLimit;
    directionMenu.previousElementSibling.textContent = directionLabel;
    directionMenu.replaceChildren(new Option(automatic, "AUTO"), new Option("LTR", "LTR"), new Option("RTL", "RTL"));
    trimMenu.previousElementSibling.textContent = trimLabel;
    trimMenu.replaceChildren(new Option(standard, "NONE"), new Option(capHeight, "CAP_HEIGHT"));
    const [xTitle, yTitle, left, center, right, top, middle, bottom] = alignmentLabels[code];
    this.alignment.children[0].setAttribute("aria-label", xTitle);
    this.alignment.children[1].setAttribute("aria-label", yTitle);
    this.alignButtons.forEach((button, i) => {
      button.title = [left, center, right, xTitle, top, middle, bottom][i];
      button.setAttribute("aria-label", button.title);
    });
    this.spacingInputs.forEach((field, i) => {
      field.title = field.previousElementSibling.textContent = spacingLabels[code][i];
      field.placeholder = spacingLabels[code][3];
    });
    const [listTitle, ...listNames] = listLabels[code];
    this.lists.firstElementChild.setAttribute("aria-label", listTitle);
    [...this.listButtons, this.hangingList].forEach((button, i) => {
      button.title = listNames[i];
      button.setAttribute("aria-label", button.title);
    });
    const [caseTitle, ...caseNames] = textCaseLabels[code];
    this.caseGroup.querySelector("span").textContent = caseTitle;
    this.caseSelect.replaceChildren(...["ORIGINAL", "UPPER", "LOWER", "TITLE", "SMALL_CAPS", "SMALL_CAPS_FORCED"]
      .map((value, i) => new Option(caseNames[i], value)));
    this.inspectTypography();
    const [link, placeholder, removeLink] = textLinkLabels[code];
    this.linkGroup.querySelector("span").textContent = link;
    this.linkInput.placeholder = placeholder;
    this.unlink.setAttribute("aria-label", removeLink);
    this.unlink.title = removeLink;
    const modifier = appleKeys ? "Cmd" : "Ctrl";
    this.find(".restore-panels button").textContent = showUiLabels[code].replace("{shortcut}", modifier + " + Backslash");
    this.find(".drawer-grip").setAttribute("aria-label", this.panelText.navigation);
    this.drawerButtons[0].textContent = this.panelText.layers;
    this.drawerButtons[1].textContent = this.panelText.design;
    this.labelPanes();
    this.find("#layers-heading").textContent = this.panelText.layers;
    this.find("#design-heading").textContent = this.panelText.design;
    this.find("#position-heading").textContent = this.panelText.position;
    this.inspectExport();
    this.labelLayout();
    this.inspectGridTracks(this.selected());
    this.inspectVariableCollections();
    this.inspectVariableModes();
    this.inspectVariableBindings();
    this.inspectVector();
    this.inspectVariableValues();
    this.inspectSharedStyles();
    if (!this.state) this.find("#page").textContent = this.panelText.pages;
    this.updateSelectionName();
    this.formatEditor = editorFormatter(code);
    if (this.showingRevision) this.showRevision();
    this.documentErrors = { ...documentErrors[code], page: operationLabels[code].page };
    if (this.documentFailure) this.notice(this.documentFailure, true);
    const labels = this.copyText = copyLabels[code];
    this.find(".copies-heading").textContent = labels.heading;
    this.find(".copies-hint").textContent = labels.hint;
    this.labelCopyDownload();
    const copies = this.find(".copies");
    copies.setAttribute("aria-label", labels.selector);
    for (const option of copies.options) option.text = this.copyOption(option.value);
    if (this.savedRevision !== undefined) this.showSaved(this.savedRevision);
    this.events.emit("language", code);
    const file = fileLabels[code].split("|");
    this.find(".mobile-file").setAttribute("aria-label", file[0]);
    this.find("#mobile-files").setAttribute("aria-label", file[0]);
    const labelsById = { "new-tab": homeIntro[code].newTab, open: homeActions[code].open,
      "save-copy": file[7], "zoom-fit": viewLabels[code].split("|")[2] };
    for (const item of this.find("#mobile-files").children) item.textContent = labelsById[item.dataset.action];
    this.events.emit("homeNewLabel", homeActions[code].newDesign);
    this.events.emit("homeBoardLabel", newBoardLabels[code]);
    this.events.emit("tabLabels", tabLabels[code]);
    this.events.emit("tourLabels", tourLabels[code]);
    this.events.emit("welcomeLabels", welcomeLabels[code]);
    this.events.emit("closeLabels", closeLabels[code]);
    const percent = new Intl.NumberFormat(code, { style: "percent" });
    this.events.emit("scaleLabels", [...scaleLabels[code], ...sizes.map(value => percent.format(Number(value) / 100))].join("|"));
    this.events.emit("themeLabels", themeLabels[code]);
    this.events.emit("zoomSpeedLabels", zoomSpeedLabels(code));
    this.events.emit("motionLabels", motionLabels[code]);
    const log = eventLabels(code);
    this.events.emit("diagnosticsLabels", [diagnosticsLabels[code], log.filterLevel, log.filterAll,
      log.filterProblems, log.filterCategory, log.allCategories, log.noMatchingEvents, reportLabels[code],
      log.reportEmail, log.reportEmailHint, log.reportEmailInvalid].join("|"));
    this.refreshDiagnostics();
    this.events.emit("onlineFontLabels", onlineFontLabels[code]);
    this.events.emit("systemFontLabels", systemFontLabels[code]);
    this.events.emit("fontCacheLabels", window.indexedDB ? fontCacheLabels[code] + "|" + keepLabels[code] : "");
    this.showFontCache();
    this.events.emit("settingsLabels", settingsLabels[code]);
    this.events.emit("paletteLabels", paletteLabels[code]);
    this.events.emit("fileLabels", fileLabels[code]);
    this.events.emit("commandKey", appleKeys ? "Meta" : "Control");
    this.events.emit("toggleAvailable", !this.compact.matches);
    this.events.emit("toggleLabel", toggleLabels[code]);
    this.events.emit("viewLabels", viewLabels[code]);
    this.events.emit("minimapLabel", minimapLabels[code][0]);
    this.events.emit("canvasAidLabels", canvasAidLabels[code]);
    this.events.emit("minimapShown", !this.hideMinimap);
    this.events.emit("rectangleLabel", editLabels[code].rectangle);
    this.events.emit("polygonLabel", editLabels[code].polygon);
    this.events.emit("starLabel", editLabels[code].star);
    this.events.emit("vectorLabels", vectorLabels[code]);
    this.events.emit("componentLabels", componentLabels[code]);
    this.find("#instance-swap span").textContent = componentLabels[code].split("|")[5];
    const libText = libraryLabels[code];
    this.find(".library-heading").textContent = libText.heading;
    this.find(".library-assets-heading").textContent = libText.assets;
    this.libraryPublishButton.textContent = libText.publish;
    this.libraryCheckButton.textContent = libText.check;
    this.libraryApplyButton.textContent = libText.update;
    this.libraryCancelButton.textContent = libText.cancel;
    this.inspectPropertyControls();
    this.inspectLibrary();
    for (const button of this.mobileHistory) {
      button.title = editLabels[code][button.dataset.action];
      button.setAttribute("aria-label", button.title);
    }
    this.events.emit("undoLabel", editLabels[code].undo);
    this.events.emit("redoLabel", editLabels[code].redo);
    this.events.emit("selectLabels", editLabels[code].selectAll + "|" + editLabels[code].selectInverse);
    this.events.emit("closeTabLabel", homeActions[code].close);
    this.events.emit("homeOpenLabel", homeActions[code].open);
    this.events.emit("homeSettingsLabel", homeActions[code].settings);
    this.events.emit("homeTourLabel", homeActions[code].tour);
    this.events.emit("homeTabLabel", homeIntro[code].home);
    this.events.emit("homeTitle", homeIntro[code].title);
    this.events.emit("pickerTitle", homeIntro[code].newTab);
    this.events.emit("homeHint", homeIntro[code].hint);
    this.events.emit("searchLabel", searchLabels[code]);
    this.events.emit("clearLabel", clearLabels[code]);
    this.events.emit("noMatchLabel", noMatchLabels[code]);
    const { heading, empty, browser, remove } = recentLabels[code];
    this.events.emit("recentHeading", heading);
    this.events.emit("recentEmpty", empty);
    this.events.emit("recentHint", browser);
    this.events.emit("recentViews", recentLabels[code].gridView + "|" + recentLabels[code].listView);
    this.events.emit("recentActions", recentLabels[code].actions);
    this.events.emit("recentRemove", remove);
    this.events.emit("recentLocation", recentLabels[code].browserCopy);
  }
  keepDrawing(layout) {
    // Remember screen coordinates before the new panel widths move each canvas.
    const tab = this.state && !this.state.tour && this.tabs.get(this.active);
    const origins = tab && this.panes.slice(0, this.state.paneSelections?.length ?? 1).map(pane => {
      const { x, y } = pane.canvas.getBoundingClientRect();
      return { x: x + pane.left, y: y + pane.top, scale: pane.scale };
    });
    layout();
    if (tab) {
      tab.anchors = origins.map(({ x, y, scale }, index) => {
        const box = this.panes[index].canvas.getBoundingClientRect();
        return { left: x - box.x, top: y - box.y, scale, width: box.width, height: box.height };
      });
      this.paint();
    }
  }
  applyScale(value) {
    const html = document.documentElement;
    // Layer rows are uniform. Measure from the first row because the panel
    // also scrolls the page title, zoom control and section heading.
    const panel = this.state && this.find("#layer-panel");
    const first = panel?.querySelector(".layers button[data-layer]");
    const before = first?.getBoundingClientRect();
    const position = before?.height ? (panel.getBoundingClientRect().top - before.top) / before.height : -1;
    this.keepDrawing(() => {
      this.find(".shell").classList.toggle("scaled", value !== "100");
      html.dataset.interfaceScale = value;
      html.style.fontSize = value === "100" ? this.initialFontSize : value + "%";
      if (position >= 0) {
        const after = first.getBoundingClientRect();
        panel.scrollTop += after.top - panel.getBoundingClientRect().top + position * after.height;
      }
    });
    this.events.emit("interfaceScale", value);
  }
  observeTabs() {
    const strip = document.getElementById("workspace-tabs");
    const viewport = strip.parentElement;
    let previous = "";
    const measure = () => {
      const extent = viewport.scrollWidth - viewport.clientWidth;
      // Exact mirrors the flex row, while the scrolling box can still be LTR.
      const rtl = document.documentElement.dir === "rtl";
      const left = viewport.scrollLeft + (getComputedStyle(viewport).direction === "rtl" ? extent : 0);
      const position = rtl ? extent - left : left;
      const forward = extent - position > 8 || position < 1;
      const direction = extent <= 0 ? "" : forward !== rtl ? "right" : "left";
      if (direction !== previous) {
        previous = direction;
        this.events.emit("tabOverflow", direction);
      }
    };
    this.pageTabs = () => {
      const forward = (previous === "right") !== (document.documentElement.dir === "rtl");
      viewport.scrollBy({
        left: (previous === "right" ? 1 : -1) * (forward ? viewport.clientWidth : viewport.scrollWidth),
        behavior: document.documentElement.dataset.motion === "off" ? "auto" : "smooth",
      });
    };
    let frame;
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    };
    const resize = new ResizeObserver(schedule);
    resize.observe(viewport);
    resize.observe(strip);
    const changes = new MutationObserver(schedule);
    changes.observe(document.documentElement, { attributes: true, attributeFilter: ["dir"] });
    viewport.addEventListener("scroll", measure);
    this.stopObservingTabs = () => {
      viewport.removeEventListener("scroll", measure);
      cancelAnimationFrame(frame);
      changes.disconnect();
      resize.disconnect();
    };
  }
  focusPane(index) {
    // Discard only movement older than this input, never on command replay.
    this.cancelWheel();
    this.command("focusPane", { index });
  }
  command(name, args = {}) {
    if (this.early) return void this.early.push([name, args]);
    if (name === "resolveAutomationConsent") return this.resolveAutomationConsent(args.choice);
    if (name === "scrollTabs") return this.pageTabs();
    if (name === "setInterfaceScale") {
      if (!sizes.includes(args.value)) return;
      this.applyScale(args.value);
      try { localStorage.setItem(scaleKey, args.value); }
      catch { this.events.emit("interfaceScale", "unavailable"); }
      return;
    }
    if (name === "setTheme") {
      if (!["auto", "light", "dark"].includes(args.value)) return;
      document.documentElement.style.colorScheme = args.value === "auto" ? "light dark" : args.value;
      try { localStorage.setItem("open-pencil:theme", args.value); }
      catch { return this.events.emit("theme", "unavailable"); }
      return this.events.emit("theme", args.value);
    }
    if (name === "setRecentView") {
      if (args.value !== "grid" && args.value !== "list") return;
      try { localStorage.setItem(recentViewKey, args.value); } catch { /* Session only. */ }
      return;
    }
    if (name === "setZoomSpeed") {
      if (!zoomSpeeds.includes(args.value)) return;
      this.zoomSpeed = args.value;
      try { localStorage.setItem(speedKey, args.value); }
      catch { return this.events.emit("zoomSpeed", "unavailable"); }
      return this.events.emit("zoomSpeed", args.value);
    }
    if (name === "setMotion") {
      if (args.value !== "off" && args.value !== "system") return;
      this.motionOff = args.value === "off";
      this.updateMotion();
      try { localStorage.setItem("pencil.animations", args.value); }
      catch { return this.events.emit("motion", "unavailable"); }
      return this.events.emit("motion", args.value);
    }
    if (name === "setDiagnostics") {
      return this.events.emit("diagnosticsState", setDiagnostics(args.enabled));
    }
    if (name === "watchDiagnostics") return this.watchDiagnostics(args.shown);
    if (name === "filterDiagnostics") return this.filterDiagnostics(args.level, args.category);
    if (name === "inspectDiagnostic") return this.inspectDiagnostic(args.id);
    if (name === "showMoreDiagnostics") return this.showMoreDiagnostics();
    if (name === "setDiagnosticsRetention") return void this.changeDiagnosticsRetention(args.value);
    if (name === "clearDiagnostics") return void this.clearDiagnostics();
    if (name === "watchReport") {
      this.reportActivity = args.shown ? recentReportActivity().catch(() => []) : null;
      return;
    }
    if (name === "previewReport" && this.reportActivity) {
      const snapshot = this.reportActivity;
      this.events.emit("reportEmailInvalid", invalidReportEmail(args.email));
      return void snapshot.then(activity => {
        if (this.reportActivity !== snapshot) return;
        const { os, browser } = parseUserAgent(navigator.userAgent, navigator.maxTouchPoints);
        this.events.emit("reportPreview", problemPreview(args.note, args.includeActivity ? activity : null,
          { app: "web", platform: os, arch: "unknown", browser }, args.email));
      });
    }
    if (name === "setOnlineFonts") {
      if (args.value !== "off" && args.value !== "on") return;
      try { localStorage.setItem(onlineFontsKey, args.value); }
      catch { this.events.emit("onlineFonts", "unavailable"); }
      return this.setOnlineFonts(args.value === "on");
    }
    if (name === "allowSystemFonts") return void this.listSystemFonts();
    if (name === "watchFontCache") {
      this.fontCacheShown = args.shown;
      if (args.shown && !this.requestingRetention) void this.fontRetention(false);
      this.fontCacheNote = "";
      return void this.countFonts();
    }
    if (name === "keepFonts") return void this.fontRetention(true);
    if (name === "clearFontCache") return void this.clearFonts();
    if (name === "setMirror") {
      if (args.value !== "off" && args.value !== "on") return;
      this.mirror = args.value === "on";
      this.updateTextDirection();
      try { localStorage.setItem(mirrorKey, args.value); }
      catch { this.events.emit("mirror", "unavailable"); return; }
      this.events.emit("mirror", args.value);
      return;
    }
    if (name === "setLanguage") {
      if (!Object.hasOwn(searchLabels, args.value)) return;
      this.publishLanguage(args.value);
      try { localStorage.setItem(languageKey, args.value); }
      catch { this.events.emit("language", "unavailable"); }
      return;
    }
    if (name === "rank") return this.events.emit("ranked", rank(args.query, args.entries));
    if (name === "finishWelcome") {
      try { localStorage.setItem(welcomeKey, "done"); } catch {}
      // Let the modal restore focus first. Direct demo entry may still be loading.
      if (!this.loading) queueMicrotask(() => this.focusHome());
      return;
    }
    // Preferences can be saved while the document worker commits an edit.
    if (name === "setRecentLimit" && !this.closed) {
      const count = parseLimit(args.value);
      if (!count) return this.events.emit("recentLimit", "invalid");
      try { localStorage.setItem(limitKey, String(count)); }
      catch { return this.events.emit("recentLimit", "unavailable"); }
      this.displayedLimit = count;
      this.events.emit("recentLimit", String(count));
      return this.refreshShelf({ key: limitKey });
    }
    const endsText = endsLabelInput.includes(name);
    if ((name === "saveCopy" || endsText) && this.styleDraft) this.styleDraft.field.blur();
    if ((name === "saveCopy" || endsText) && this.textSelection?.linking) {
      this.endRangeLink();
      if (this.textSelection?.linking) return;
      if (endsText && this.textSelection?.formats) {
        this.finishLabelInput();
        // The picker needs the original key gesture. Only its file waits.
        if (name === "choose") return this.file.click();
        this.afterEdit ??= [name, args];
        return;
      }
    }
    const destination = this.switchingLabel;
    if (destination?.edits.length && !destination.attached && (name === "saveCopy" || name === "focusPane")) {
      if (name === "saveCopy") {
        destination.tab = this.active;
        destination.command ??= [name, args];
      } else {
        destination.pane ??= args;
        this.selectingText = null;
      }
      return;
    }
    if ((name === "saveCopy" || name === "openSelected") && this.textSelection?.formats) {
      this.afterEdit ??= [name, args];
      return;
    }
    // A Save can arrive while the outgoing replacement still owns the
    // worker. Replay it after typing at the destination, as for a click.
    const point = this.textSelection?.point ?? (name === "saveCopy" && this.switchingLabel?.canvas === this.selectingText
      ? this.switchingLabel : null);
    if ((point?.check || point?.edits.length || point?.command || point?.history) && name !== "choose") {
      point.tab = this.active;
      point.command ??= [name, args];
      return;
    }
    // Escape can return focus to the canvas before formatting settles.
    if (name === "undo" && this.textSelection?.finish && this.textSelection.formats) {
      const label = this.textSelection;
      const steps = label.rich.steps;
      if (steps.length && steps.at(-1) !== label.formatTail) {
        label.formatTail = steps.at(-1);
        label.formats.push({ history: name, value: label.input.value, steps: steps.slice() });
      } else label.formats.push({ history: name });
      return;
    }
    if (this.textSelection && endsText) this.finishLabelInput();
    // A keyboard shortcut can leave focus in an inspector draft. Commit it first.
    if (["saveCopy", "choose", "activate", "closeTab", "newTab", "newDesign", "newBoard"].includes(name) &&
        this.inspectorInputs.includes(this.host.shadowRoot.activeElement)) this.activeCanvas().focus();
    // Like their keys, these need no reply from the document worker.
    if (name === "toggleCanvasAid") {
      if (this.closed || !this.state || this.state.tour) return;
      const canvas = this.activeCanvas();
      canvas.focus();
      return this.toggleCanvasAid(args.id, canvas);
    }
    // A toolbar click can blur a number input and start a move before the click fires.
    // Keep the picker inside the user gesture. Only the selected file can wait for a move.
    if (name === "choose" && this.editing && !this.closed) return this.file.click();
    // Keep the next command while navigation owns the worker. Camera
    // changes must not trigger the unsaved-edit guard.
    if (this.navigating && !this.closed) {
      if (name === "choose") return this.file.click();
      this.afterEdit ??= [name, args];
      return;
    }
    if (["zoom100", "zoomFit", "zoomIn", "zoomOut"].includes(name) && this.state && !this.state.tour) {
      const index = this.state.activePane ?? 0;
      if (name === "zoomIn" || name === "zoomOut") return this.stepZoom(index, name === "zoomOut");
      return this.command("zoomPane", { index, level: name === "zoomFit" ? null : 1 });
    }
    // A tab can be activated without first moving DOM focus away from the canvas.
    if (this.drag && name === "activate" && args.key !== this.active &&
        (args.key === "" || this.tabs.has(args.key))) this.cancelMove();
    if (name === "undo" || name === "redo") this.clearNudge();
    if ((this.editing || this.queuedMove) && (name === "undo" || name === "redo")) {
      if (!this.afterEdit) this.pendingEdits.push({ history: name, fromPalette: args.fromPalette });
      return;
    }
    if (this.editing && ["contextSelect", "openSelected", "saveCopy", "activate", "closeTab", "closeInactive", "newTab", "newDesign", "newBoard", "tour", "splitRight", "splitDown", "toggleUI", "toggleMinimap", "focusPane", "closePane", "zoomPane", "selectAll", "selectInverse", "selectFontIssues", "retryFonts", "zoomSelection", "previousFrame", "nextFrame", "previousPage", "nextPage"].includes(name)) {
      this.afterEdit ??= [name, args];
      return;
    }
    // Welcome can cover a design that is still opening. A tour already on
    // its way closes Welcome itself.
    if (this.busy && !this.closed && !this.openingTour && name === "tour" && document.getElementById("welcome")?.open) {
      this.afterEdit ??= [name, args];
      return;
    }
    if (this.busy && (this.transferring || this.exporting) && !this.closed) {
      if (name === "closeTab") return this.closeTab(this.active, args.fromMenu, args.middle);
      if (name === "resolveClose" && args.choice !== "save") return this.resolveClose(args.choice);
      if (name === "resolveClose") this.afterEdit ??= [name, args];
    }
    if (this.busy || this.resizing || this.closed) return;
    const pageCommand = name === "previousPage" || name === "nextPage";
    if (this.drag && !(pageCommand && this.drag.canvasSpacing)) return;
    if (name === "contextSelect") {
      this.activeCanvas().focus();
      if (args.ids !== this.state.selection) return this.apply({ kind: "select", ids: args.ids });
      return;
    }
    if (name === "newTab") {
      const id = crypto.randomUUID();
      this.tabs.set(id, { picker: true });
      return this.activate(id);
    }
    if (name === "activate") return this.activate(args.key, args.focusTab);
    if (name === "closeTab") return this.closeTab(this.active, args.fromMenu);
    if (name === "closeInactive") {
      const tab = this.tabs.get(args.key);
      if (args.key !== this.active && tab) this.closeTab(args.key, false, args.middle);
      return;
    }
    if (name === "resolveClose") return this.resolveClose(args.choice);
    if (name === "tour") return void this.run(() => this.open(null, undefined, true));
    if (name === "newDesign" || name === "newBoard")
      return void this.run(() => this.open(null, undefined, false, name === "newBoard" ? "board" : "design"));
    if (name === "forget") {
      return void this.changeRecent(Number(args.token), "forget")
        .catch(error => this.notice(error, true));
    }
    if (name === "reopen") return void this.run(async () => {
      const key = Number(args.token);
      if (!this.recent.some(item => item.key === key)) return;
      const existing = [...this.tabs].find(([, tab]) => tab.sourceKey === key);
      if (existing) this.activate(existing[0]);
      else {
        const file = await getCopy(key).catch(error => { throw new DocumentFailure("read", error); });
        if (!file) {
          await this.changeRecent(key, "forget").catch(() => {});
          throw new DocumentFailure("read");
        }
        if (this.closed) return;
        await this.open(file, key);
      }
      await this.changeRecent(key, "promote");
    });
    if (name === "openSelected") return void this.run(() => this.open(args.file));
    if (name === "choose") {
      this.file.click();
      return;
    }
    if (!this.state) return this.notice("Open a FIG first", true);
    if (this.state.tour) {
      if (name === "nextChapter" || name === "previousChapter")
        return this.apply(null, { op: "chapter", forward: name === "nextChapter" });
      return;
    }
    if (name === "polygon" || name === "star" || name === "pen" || name === "pencil") {
      return this.armDrawTool(name.toUpperCase());
    }
    if (componentCommands.has(name)) {
      if (this.closed || this.busy || !this.worker || !this.state.componentCommands?.includes(name)) return;
      const ids = this.state.selection;
      if (name === "componentCreate" || name === "componentSetCreate") return this.apply({ kind: name, ids });
      if (name === "instanceCreate") return this.apply({ kind: name, componentId: ids[0] });
      return this.apply({ kind: name, id: ids[0] });
    }
    const operation = booleanOperations.get(name);
    if (operation || ["flatten", "swapStrokeEndpoints", "setStrokeEndpoint", "reverseOpenPath",
      "setVertexCornerRadius"].includes(name)) {
      const { selection: ids, page, revision } = this.state;
      if (this.closed || this.busy || !this.tabs.has(this.active) || !this.worker || !page ||
          !Number.isInteger(revision) || !ids.length) return;
      const [id] = ids;
      if (operation) {
        if (ids.length >= 2) return this.apply({ kind: "vector", op: "boolean", operation, ids });
      } else if (name === "setVertexCornerRadius") {
        const { vertexIndex, radius } = args;
        if (ids.length === 1) return this.apply({ kind: "vector", op: name, id, vertexIndex, radius });
      } else if (name === "reverseOpenPath") {
        if (ids.length === 1) return this.apply({ kind: "vector", op: name, id });
      } else if (name === "setStrokeEndpoint") {
        const { end, cap } = args;
        return this.apply({ kind: "vector", op: name, ids, end, cap });
      } else return this.apply({ kind: "vector", op: name, ids });
      return;
    }
    if (name === "toggleMinimap") {
      if (this.compact.matches) return;
      this.setMinimapHidden(!this.hideMinimap);
      this.activeCanvas().focus();
      return;
    }
    if (name === "toggleUI") {
      if (this.compact.matches) return;
      const tab = this.tabs.get(this.active);
      tab.collapsed = !tab.collapsed;
      if (tab.collapsed) this.cancelSlideFilmstripDrag();
      this.keepDrawing(() => this.find(".shell").classList.toggle("collapsed", tab.collapsed));
      this.activeCanvas().focus();
      return;
    }
    if (pageCommand) {
      // A boundary is a no-op. Keep the worker free for the next key.
      const available = name === "nextPage" ? this.state.hasNextPage : this.state.hasPreviousPage;
      const spacing = this.drag?.canvasSpacing || this.canvasSpacingEditor;
      if (!available) {
        if (!spacing) this.activeCanvas().focus();
        return;
      }
      // Navigation queues behind the preview. Cancel before its reply or a late release.
      if (spacing) this.cancelMove();
      const id = this.active;
      return void this.apply(null, { op: name, revision: this.state.revision }).then(() => {
        if (!this.closed && this.active === id && !this.textSelection) this.activeCanvas().focus();
      });
    }
    if (name === "retryFonts") {
      if (this.retryingFonts) return;
      this.retryingFonts = true;
      this.showFontIssues();
      // As in OpenPencil, trying again asks for the visitor's own fonts first.
      const worker = this.worker;
      const preparation = this.beginPreparation("font-retry", "reading", worker);
      const asked = this.fontAccess && this.fontAccess.state !== "denied" ? this.listSystemFonts(false) : Promise.resolve();
      return void asked.then(() => {
        if (!this.closed && this.worker === worker && this.state)
          return this.apply(null, { op: "fonts", retry: true, revision: this.state.revision });
      }).finally(() => {
        // The user may have switched tabs or started other work while
        // permission was pending. An already settled handle ignores this.
        preparation?.cancel("superseded");
        this.retryingFonts = false;
        if (this.closed) return;
        this.showFontIssues();
        // Another tab can be in front by now.
        this.redrawFonts();
      });
    }
    if (["selectAll", "selectInverse", "selectFontIssues", "zoomSelection", "previousFrame", "nextFrame"].includes(name)) {
      const canvas = this.activeCanvas();
      if (name === "zoomSelection" && !this.state.selection.length) return canvas.focus();
      const id = this.active;
      return void this.apply(null, { op: name, revision: this.state.revision,
        size: { width: canvas.clientWidth, height: canvas.clientHeight } }).then(() => {
        if (!this.closed && this.active === id && !this.textSelection) this.activeCanvas().focus();
      });
    }
    if (["splitRight", "splitDown", "focusPane", "closePane", "zoomPane"].includes(name)) {
      const zooming = name === "zoomPane";
      const splitting = name === "splitRight" || name === "splitDown";
      if (!zooming && (splitting ? this.state.paneSelections?.length >= 4 : !this.state.paneSelections)) return;
      const request = { op: name, index: args.index, ids: args.ids, revision: this.state.revision };
      if (zooming) {
        const pane = this.panes[args.index];
        request.camera = args.level === null ? null : {
          x: (pane.canvas.clientWidth / 2 - pane.left) / pane.scale,
          y: (pane.canvas.clientHeight / 2 - pane.top) / pane.scale,
          zoom: Math.max(minZoom, Math.min(256, args.level)),
        };
        if (this.stagedSlide(args.index)) {
          this.navigate(args.index, request.camera);
          this.activeCanvas().focus();
          return;
        }
      }
      const id = this.active;
      return this.apply(null, request).then(() => {
        if (this.closed || this.active !== id) return;
        if (name === "focusPane" && this.hand) this.focusAfterPan(this.activeCanvas());
        else this.activeCanvas().focus();
      });
    }
    if (name === "saveCopy") return void this.run(async () => {
      const label = this.textSelection;
      const text = label?.preedit ? (label.preedit.changed ? label.preedit.value : label.text) : label?.input.value;
      const intent = label?.changed && labelIntent(label, text);
      try {
        if (intent) await this.commitLabel(label, intent);
        if (!this.closed) await this.save();
      } finally {
        if (label?.formats) await this.drainFormats(label);
      }
    }, false, false, true);
    if (name === "rectangle") {
      if (this.state.documentKind === "board") return;
      this.apply({ kind: "create", name: "Port witness", x: 16, y: 20, width: 80, height: 60 });
    } else if (this.state[name]) {
      if (args.fromPalette) this.activeCanvas().focus();
      this.apply({ kind: name });
    } else this.notice("Nothing to " + name);
  }
  async drawProcedural(port, { components, width, height, input }) {
    let raster, bytes;
    try {
      if (!this.closed && navigator.gpu) {
        const module = await import("./shaders.mjs");
        if (!this.closed) {
          raster = module.createShaderRasterizer();
          bytes = await raster?.render({ components }, { width, height }, input);
        }
      }
    } catch {
      // A missing adapter or failed GPU pipeline leaves the saved image intact.
    } finally {
      raster?.destroy();
      port.postMessage(bytes ?? null);
      port.close();
    }
  }
  setOnlineFonts(on) {
    if (on === this.onlineFonts) return;
    this.onlineFonts = on;
    if (!on) {
      for (const worker of [this.loading, ...[...this.tabs.values()].map(tab => tab.worker)]) {
        if (!worker) continue;
        worker.postMessage({ stopOnlineFonts: true });
        // A save under way must not turn them on again.
        worker.onlineFonts = false;
      }
    } else {
      this.fontArrivals = (this.fontArrivals ?? 0) + 1;
      this.redrawFonts();
    }
  }
  // Draw the open page again if fonts arrived since. A busy document does so
  // when it is done, and another tab when it is shown.
  redrawFonts() {
    if (!this.state || this.state.tour || this.busy || this.drag || this.resizing || this.closed || this.textSelection ||
        this.worker.fontArrivals === this.fontArrivals) return;
    this.redrawing = true;
    this.apply(null, { op: "fonts", revision: this.state.revision }).finally(() => { this.redrawing = false; });
  }
  // A browser that already allowed this lists the fonts without asking again.
  async watchSystemFonts() {
    if (!window.queryLocalFonts) return this.events.emit("systemFonts", "unsupported");
    this.events.emit("systemFonts", "prompt");
    this.fontAccess = await navigator.permissions.query({ name: "local-fonts" });
    if (this.closed) return;
    const update = () => {
      if (this.closed) return;
      if (this.fontAccess.state === "granted" || this.systemFonts?.length) return this.listSystemFonts();
      this.events.emit("systemFonts", this.fontAccess.state);
    };
    this.fontAccess.onchange = update;
    // A font can be installed while the window is in the background.
    window.addEventListener("focus", this.relistFonts = () => {
      if (this.fontAccess.state === "granted") this.listSystemFonts();
    });
    return update();
  }
  async listSystemFonts(redraw = true) {
    if (!window.queryLocalFonts) return;
    let fonts = [];
    // A refusal is either an error or an empty list.
    try { fonts = await window.queryLocalFonts(); } catch {}
    if (this.closed) return;
    this.events.emit("systemFonts", fonts.length ? "granted" : this.fontAccess?.state ?? "denied");
    const names = list => JSON.stringify((list ?? []).map(font => [font.family, font.style, font.fullName, font.postscriptName]));
    if (names(fonts) === names(this.systemFonts)) return;
    this.systemFonts = fonts;
    this.fontList = (this.fontList ?? 0) + 1;
    this.fontArrivals = (this.fontArrivals ?? 0) + 1;
    if (redraw) this.redrawFonts();
  }
  watchDiagnostics(shown) {
    this.stopDiagnostics?.();
    this.stopDiagnostics = null;
    this.diagnosticsRead = null;
    this.diagnosticsPage = null;
    if (!shown) return;
    this.events.emit("diagnosticsRetention", String(getDiagnosticsRetention()));
    const refresh = event => {
      if (event?.data === "cleared") this.diagnosticsPage = null;
      this.refreshDiagnostics();
    };
    const unsubscribe = diagnostics.subscribe(refresh);
    diagnosticsChanges?.addEventListener("message", refresh);
    window.addEventListener("focus", refresh);
    this.stopDiagnostics = () => {
      unsubscribe();
      diagnosticsChanges?.removeEventListener("message", refresh);
      window.removeEventListener("focus", refresh);
    };
    refresh();
  }
  async changeDiagnosticsRetention(value) {
    if (this.closed) return;
    const result = setDiagnosticsRetention(value);
    this.events.emit("diagnosticsRetention", String(result));
    if (typeof result !== "number") return;
    try {
      await diagnostics.prune(result);
    } catch {
      if (this.stopDiagnostics && !this.clearingDiagnostics && getDiagnosticsRetention() === result)
        this.events.emit("diagnosticsLog", "overflow");
    }
  }
  filterDiagnostics(level, category) {
    const page = this.diagnosticsPage;
    if (this.clearingDiagnostics || !page || (page.level === level && page.category === category)) return;
    page.level = level;
    page.category = category;
    page.limit = diagnosticsPageSize;
    page.matches = matchingDiagnostics(page.events, level, category);
    this.publishDiagnostics("filtered");
  }
  inspectDiagnostic(id) {
    // Fields and stacks may contain both row delimiters. Send the selected
    // event's text directly, outside the bounded summary batches.
    const event = this.diagnosticsPage?.matches.find(entry => entry.id === id);
    if (!event) return;
    const { fields, stack } = summarizeDiagnosticEvent(event, eventLabels(this.language));
    this.events.emit("diagnosticFields", fields.map(([name, value]) => `${name}: ${value}`).join(" · "));
    this.events.emit("diagnosticStack", stack ?? "");
  }
  showMoreDiagnostics() {
    const page = this.diagnosticsPage;
    if (this.clearingDiagnostics || !page || page.limit >= page.matches.length) return;
    const offset = page.limit;
    page.limit += diagnosticsPageSize;
    this.publishDiagnostics("added", offset);
  }
  publishDiagnostics(status, offset = 0) {
    const { matches, limit, count, size, level, category, categories } = this.diagnosticsPage;
    const labels = eventLabels(this.language);
    const rows = recentDiagnostics(matches.slice(offset, limit), this.language, labels);
    const more = limit < matches.length ? matches.length : "";
    // A refresh replaces all visible rows. Stage it in page-sized batches so
    // Contract never parses more than 20 records in a single event.
    let start = 0;
    while (rows.length - start > diagnosticsPageSize) {
      const batch = rows.slice(start, start + diagnosticsPageSize);
      this.events.emit("diagnosticsLog", ["partial", ...batch].join("\n"));
      start += diagnosticsPageSize;
    }
    const options = categories.map(id => {
      const key = id === "ai" || id === "mcp" ? id.toUpperCase() : id[0].toUpperCase() + id.slice(1);
      return `${id}:${labels["category" + key] ?? id}`;
    });
    const summary = [status, count, size, more, level, category, ...options].join("|");
    this.events.emit("diagnosticsLog", [summary, ...rows.slice(start)].join("\n"));
  }
  async refreshDiagnostics(empty = "empty") {
    if (this.clearingDiagnostics || !this.stopDiagnostics) return;
    const read = diagnostics.list();
    this.diagnosticsRead = read;
    try {
      const events = await read;
      if (read !== this.diagnosticsRead) return;
      // Offer the same retry after reload if the previous prune was interrupted.
      const count = events.length;
      const status = count > getDiagnosticsRetention() ? "overflow" : count ? "ready" : empty;
      // Match DiagnosticsSettingsPanel's compact JSON length, including [].
      const size = Math.ceil(JSON.stringify(events).length / 1024);
      const previous = count ? this.diagnosticsPage : null;
      const level = previous?.level ?? "all";
      const category = previous?.category ?? "all";
      const limit = previous?.limit ?? diagnosticsPageSize;
      const categories = [...new Set(events.map(event => event.category))];
      // A prune can remove the last occurrence while its filter is still selected.
      if (category !== "all" && !categories.includes(category)) categories.push(category);
      const matches = matchingDiagnostics(events, level, category);
      this.diagnosticsPage = { events, matches, categories, level, category, limit, count, size };
      this.publishDiagnostics(status);
    } catch {
      if (read !== this.diagnosticsRead) return;
      // Let the user try clearing even when the log cannot be read.
      this.diagnosticsPage = null;
      this.events.emit("diagnosticsLog", "ready");
    } finally {
      if (read === this.diagnosticsRead) this.diagnosticsRead = null;
    }
  }
  async clearDiagnostics() {
    if (this.clearingDiagnostics || !this.stopDiagnostics) return;
    this.diagnosticsRead = null;
    this.clearingDiagnostics = true;
    try {
      await diagnostics.clear();
      this.diagnosticsPage = null;
      // A second panel may next read a log that's already been repopulated.
      try { diagnosticsChanges?.postMessage("cleared"); }
      catch { /* An empty refresh also resets the page. */ }
    } catch {
      if (this.stopDiagnostics) this.events.emit("diagnosticsLog", "failed");
      return;
    } finally {
      this.clearingDiagnostics = false;
    }
    await this.refreshDiagnostics("cleared");
  }
  // Workers keep downloaded fonts in this browser. Count them while Settings shows it.
  async fontStore() {
    if (!this.keptFonts) {
      const { createFontCache } = await import("./font-store.mjs");
      this.keptFonts ??= createFontCache();
    }
    return this.keptFonts;
  }
  async countFonts() {
    if (!this.fontCacheShown || this.closed) return;
    if (!this.fontChanges) {
      this.fontChanges = new BroadcastChannel("pencil.fonts");
      this.fontChanges.onmessage = () => {
        clearTimeout(this.fontCount);
        this.fontCount = setTimeout(() => this.countFonts(), 100);
      };
    }
    try {
      const usage = await (await this.fontStore()).usage();
      if (usage.files) this.fontCacheNote = this.fontCacheNote === "cleared" ? "" : this.fontCacheNote;
      this.fontUsage = usage;
      this.showFontCache();
    } catch (error) { console.warn("Cannot count downloaded fonts", error); }
  }
  showFontCache() {
    if (!this.fontUsage || this.closed) return;
    const { files, bytes } = this.fontUsage;
    const size = bytes ? (bytes / 1024 / 1024).toFixed(1) : "0";
    this.events.emit("fontCache", [files, plural(this.language, keptFontCounts[this.language], files) + " · " + size + " MB", this.fontCacheNote].join("|"));
  }
  async fontRetention(request) {
    if (this.requestingRetention || !this.fontCacheShown) return;
    const ticket = this.retentionTicket = {};
    const storage = navigator.storage;
    if (!storage?.persist || !storage.persisted) return;
    let state;
    try {
      if (request) {
        this.requestingRetention = true;
        this.events.emit("fontRetention", "pending");
      }
      const kept = await (request ? storage.persist() : storage.persisted());
      state = kept ? "kept" : request ? "refused" : "available";
    } catch {
      state = request ? "refused" : "";
    } finally {
      if (request) this.requestingRetention = false;
    }
    if (!this.closed && this.fontCacheShown && ticket === this.retentionTicket)
      this.events.emit("fontRetention", state);
  }
  async clearFonts() {
    try {
      await (await this.fontStore()).clear();
      this.fontCacheNote = "cleared";
      this.fontChanges?.postMessage("cleared");
    } catch { this.fontCacheNote = "failed"; }
    this.showFontCache();
    return this.countFonts();
  }
  async answerFonts(port, { list, index }) {
    let answer = index === undefined ? [] : null;
    try {
      if (list === this.fontList && index === undefined)
        answer = this.systemFonts.map(({ family, fullName, style, postscriptName }) => ({ family, fullName, style, postscriptName }));
      else if (list === this.fontList) answer = await this.systemFonts[index].blob();
    } catch {}
    port.postMessage(answer);
    port.close();
  }
  bindFind() {
    const panel = this.find("#workspace-find");
    const field = panel.querySelector("input[type=search]");
    this.findControls = {
      panel, field, toggle: this.find(".find-toggle"), scope: panel.querySelector(".find-scope"),
      kind: panel.querySelector(".find-kind"),
      matchCase: panel.querySelector(".find-case"), wholeWord: panel.querySelector(".find-word"),
      replaceToggle: panel.querySelector(".find-replace-toggle"),
      replaceControls: panel.querySelector(".find-replace-controls"),
      replacement: panel.querySelector(".find-replacement"),
      replaceOne: panel.querySelector(".find-replace"),
      replaceAll: panel.querySelector(".find-replace-all"),
      status: panel.querySelector("[role=status]"), results: panel.querySelector(".find-results"),
      previous: panel.querySelector(".find-previous"), next: panel.querySelector(".find-next"),
    };
    const { toggle, kind, replaceToggle, replaceControls, replacement, replaceOne, replaceAll, previous, next } = this.findControls;
    toggle.onclick = () => this.documentFind ? this.closeFind(toggle) : this.openFind();
    field.oninput = event => { if (!event.isComposing) this.searchDocument(); };
    field.oncompositionend = () => this.searchDocument();
    replacement.oninput = () => {
      if (this.documentFind) this.documentFind.tab.findOptions = { ...this.documentFind.tab.findOptions, replacement: replacement.value };
    };
    panel.onchange = event => {
      if (event.target === replaceToggle) {
        replaceControls.hidden = !replaceToggle.checked;
        kind.hidden = replaceToggle.checked;
        if (replaceToggle.checked) replacement.focus({ preventScroll: true });
      }
      if (event.target !== field && event.target !== replacement) this.searchDocument();
    };
    panel.onkeydown = event => {
      if (event.isComposing) return;
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        this.closeFind(this.compact.matches ? this.find('.drawer [aria-controls="layer-panel"]') : this.activeCanvas());
      } else if (event.target === field && event.key === "Enter") {
        event.preventDefault();
        this.stepFind(event.shiftKey ? -1 : 1);
      } else if (event.target === replacement && event.key === "Enter") {
        event.preventDefault();
        this.replaceFind(false);
      }
    };
    previous.onclick = () => this.stepFind(-1);
    next.onclick = () => this.stepFind(1);
    replaceOne.onclick = () => this.replaceFind(false);
    replaceAll.onclick = () => this.replaceFind(true);
  }
  labelFind() {
    const { panel, toggle, field, scope, kind, matchCase, wholeWord, replaceToggle, replacement, replaceOne, replaceAll, previous, next } = this.findControls;
    const [find, searchIn, page, document, match, word, back, forward, , , replace, replaceWith, replaceAllLabel] = findLabels[this.language].split("|");
    toggle.textContent = find;
    panel.setAttribute("aria-label", find);
    field.setAttribute("aria-label", find);
    field.placeholder = find;
    scope.setAttribute("aria-label", searchIn);
    scope.options[0].textContent = page;
    scope.options[1].textContent = document;
    kind.setAttribute("aria-label", findKindLabels[this.language].split("|")[0]);
    matchCase.nextElementSibling.textContent = match;
    wholeWord.nextElementSibling.textContent = word;
    replaceToggle.nextElementSibling.textContent = replace;
    replacement.setAttribute("aria-label", replaceWith);
    replacement.placeholder = replaceWith;
    replaceOne.textContent = replace;
    replaceAll.textContent = replaceAllLabel;
    previous.setAttribute("aria-label", back);
    previous.title = back;
    next.setAttribute("aria-label", forward);
    next.title = forward;
    this.showFindStatus();
  }
  openFind() {
    if (!this.state || this.state.tour || this.presentation) return;
    const { panel, toggle, field, scope, kind, matchCase, wholeWord, replaceToggle, replaceControls, replacement } = this.findControls;
    const tab = this.tabs.get(this.active);
    if (this.compact.matches) this.setDrawer("layer-panel");
    else if (tab.collapsed) this.command("toggleUI");
    if (!this.documentFind) {
      this.documentFind = { tab, matches: [], index: -1 };
      const options = tab.findOptions;
      field.value = options?.query ?? "";
      scope.value = options?.scope ?? "page";
      kind.value = options?.kind ?? "all";
      matchCase.checked = options?.matchCase ?? false;
      wholeWord.checked = options?.wholeWord ?? false;
      replaceToggle.checked = options?.replace ?? false;
      kind.hidden = replaceToggle.checked;
      replaceControls.hidden = !replaceToggle.checked;
      replacement.value = options?.replacement ?? "";
      panel.hidden = false;
      toggle.setAttribute("aria-expanded", "true");
      this.searchDocument();
    }
    field.focus({ preventScroll: true });
    field.select();
  }
  closeFind(focus) {
    const search = this.documentFind;
    if (!search) return;
    clearTimeout(search.timer);
    this.documentFind = null;
    const { panel, results, toggle } = this.findControls;
    results.replaceChildren();
    panel.hidden = true;
    toggle.setAttribute("aria-expanded", "false");
    if (this.compact.matches && focus && focus !== toggle) this.setDrawer("");
    focus?.focus({ preventScroll: true });
    if (search.mark) this.paint();
  }
  findContext(scope) {
    const { revision, page } = this.state;
    return scope === "document" ? String(revision) : `${revision}:${page}`;
  }
  searchDocument() {
    const search = this.documentFind;
    const { field, scope, kind, matchCase, wholeWord, replaceToggle, replacement, results } = this.findControls;
    const selectedKind = kind.value;
    const options = {
      query: field.value, scope: scope.value, matchCase: matchCase.checked,
      wholeWord: wholeWord.checked, names: !replaceToggle.checked,
    };
    clearTimeout(search.timer);
    search.options = options;
    search.tab.findOptions = { ...options, kind: selectedKind, replace: replaceToggle.checked, replacement: replacement.value };
    search.context = this.findContext(options.scope);
    if (search.mark) {
      search.mark = null;
      this.paint();
    }
    search.matches = [];
    search.kindCounts = null;
    search.index = -1;
    search.pending = !!options.query;
    search.error = false;
    results.replaceChildren();
    this.showFindStatus();
    if (!options.query) return;
    const current = () => this.documentFind === search && search.options === options;
    const query = async () => {
      if (!current()) return;
      if (this.busy) {
        search.timer = setTimeout(query, 120);
        return;
      }
      const { revision, visit } = this.state;
      try {
        const allMatches = await this.ask(search.tab.worker, { op: "find", options, revision, visit });
        if (!current()) return;
        const matches = !options.names || selectedKind === "all"
          ? allMatches : allMatches.filter(match => match.kind === selectedKind);
        if (options.names) {
          const counts = new Map([["all", allMatches.length]]);
          for (const { kind } of allMatches) counts.set(kind, (counts.get(kind) ?? 0) + 1);
          search.kindCounts = counts;
        }
        search.matches = matches;
        search.pending = false;
        const items = document.createDocumentFragment();
        for (const [i, match] of matches.entries()) {
          const button = document.createElement("button");
          const snippet = document.createElement("bdi");
          const mark = document.createElement("mark");
          snippet.dir = "auto";
          mark.textContent = match.text.slice(match.start, match.end);
          const left = Math.max(0, match.start - 32), right = Math.min(match.text.length, match.end + 32);
          snippet.append((left ? "…" : "") + match.text.slice(left, match.start), mark,
            match.text.slice(match.end, right) + (right < match.text.length ? "…" : ""));
          button.append(snippet);
          if (options.scope === "document") {
            const page = document.createElement("bdi");
            page.className = "find-page";
            page.textContent = match.pageName;
            button.setAttribute("aria-label", snippet.textContent);
            button.setAttribute("aria-description", match.pageName);
            button.append(page);
          }
          button.onclick = () => this.revealFind(i);
          items.append(button);
        }
        results.replaceChildren(items);
        search.index = matches.length ? 0 : -1;
        if (matches[0]?.pageId === this.state.page) await this.revealFind(0);
        if (current()) this.showFindStatus();
      } catch {
        if (!current()) return;
        search.pending = false;
        search.error = true;
        this.showFindStatus();
      }
    };
    search.timer = setTimeout(query, 120);
  }
  showFindStatus() {
    const { status, previous, next, kind, replaceToggle, replaceOne, replaceAll, results } = this.findControls;
    const search = this.documentFind;
    const [, , , , , , , , count, empty] = findLabels[this.language].split("|");
    const total = search?.matches.length ?? 0;
    const [, ...kindNames] = findKindLabels[this.language].split("|");
    for (const [index, option] of Array.from(kind.options).entries()) {
      const matches = search?.kindCounts?.get(option.value);
      const label = matches ? `${kindNames[index]} (${matches.toLocaleString(this.language)})` : kindNames[index];
      if (option.textContent !== label) option.textContent = label;
    }
    const canReplace = replaceToggle.checked && !search?.pending && total > 0;
    previous.disabled = next.disabled = !total;
    replaceOne.disabled = !canReplace || search?.matches[search.index]?.field !== "text";
    replaceAll.disabled = !canReplace || !search?.matches.some(match => match.field === "text");
    status.textContent = search?.error ? operationLabels[this.language].page
      : search?.pending ? operationLabels[this.language].working
      : total ? count.replace("{current}", (search.index + 1).toLocaleString(this.language))
        .replace("{total}", total.toLocaleString(this.language)) : search?.options.query ? empty : "";
    for (const [index, button] of Array.from(results.children).entries()) {
      if (index === search?.index) button.setAttribute("aria-current", "true");
      else button.removeAttribute("aria-current");
    }
  }
  replaceFind(all) {
    const search = this.documentFind;
    if (!search || this.busy || search.pending || !search.matches.length) return;
    const targets = all ? search.matches.filter(match => match.field === "text")
      : [search.matches[search.index]].filter(match => match?.field === "text");
    if (!targets.length) return;
    const { replacement } = this.findControls;
    this.cancelMove();
    return this.run(async () => {
      try {
        await this.applyOnce({
          kind: "replaceFindMatches",
          matches: targets,
          replacement: replacement.value,
          keepCase: !search.options.matchCase,
        });
      } catch {
        if (this.documentFind !== search) return;
        search.error = true;
        this.showFindStatus();
      }
    }, false, true);
  }
  stepFind(direction) {
    const search = this.documentFind;
    const count = search?.matches.length;
    if (count) this.revealFind((search.index + direction + count) % count);
  }
  revealFind(index) {
    const search = this.documentFind;
    if (!search || this.busy) return;
    const { matches } = search;
    const match = matches[index];
    if (!match) return;
    const canvas = this.activeCanvas();
    const pane = this.panes[this.state.activePane ?? 0];
    this.cancelMove();
    return this.run(async () => {
      const revision = this.state.revision;
      const current = () => this.documentFind === search && search.matches === matches;
      try {
        const mark = await this.applyOnce(null, { op: "revealFind", revision, match, zoom: pane.scale,
          size: { width: canvas.clientWidth, height: canvas.clientHeight } });
        if (!current()) return;
        search.index = index;
        search.error = false;
        search.mark = mark && { ...mark, pane: this.state.activePane ?? 0, page: this.state.page, revision };
        this.showFindStatus();
        this.findControls.results.children[index]?.scrollIntoView({ block: "nearest" });
        this.paint();
      } catch {
        if (!current()) return;
        search.error = true;
        this.showFindStatus();
      }
    }, false, true);
  }
  ask(worker, message, preparation) {
    // Text and underline previews can overlap. Keep one reply handler
    // per worker and let a failed preview release the next request.
    const send = () => this.sendRequest(worker, message, preparation);
    const reply = worker.draftReply ? worker.draftReply.then(send) : send();
    const tail = worker.draftReply = reply.catch(() => {});
    tail.then(() => { if (worker.draftReply === tail) delete worker.draftReply; });
    return reply;
  }
  sendRequest(worker, message, preparation) {
    if (preparation && message.op === "open") message.preparationProgress = true;
    // Saves and thumbnails do not consume font arrivals for the main canvas.
    if (!["save", "ack", "snapshot", "slideThumbnail", "slideStage"].includes(message.op))
      Object.assign(worker, { fontArrivals: this.fontArrivals, onlineFonts: this.onlineFonts === true, fontList: this.fontList });
    message.onlineFonts = this.onlineFonts === true && worker.onlineFonts;
    message.fontList = worker.fontList;
    const localPageSwitch = ["previousPage", "nextPage", "revealFind"].includes(message.op);
    const pageSwitch = localPageSwitch || message.op === "roomViewport";
    const tab = this.tabs.get(this.active);
    if (tab?.worker === worker && (localPageSwitch || message.op === "zoomPane")) this.sendRoom(tab, "roomUnfollow");
    // Closing the tab terminates its worker, which then never replies.
    const { signal } = worker.transferAbort;
    let cancel;
    const reply = new Promise((resolve, reject) => {
      signal.throwIfAborted();
      cancel = () => reject(signal.reason);
      signal.addEventListener("abort", cancel, { once: true });
      worker.onmessage = ({ data, ports }) => {
        if (data.automationConsent || data.automationConsentCancelled || data.automationChanged || data.automationClosed ||
            data.roomState || data.roomChanged || data.roomViewport || data.roomClosed) return;
        if (data.agentState || data.agentChanged || data.agentClosed || data.agentTool) return;
        if (data.progress) {
          if (preparation && ["populating-page", "preparing-render"].includes(data.progress.phase))
            preparation.phase = data.progress.phase;
          if (pageSwitch && data.progress.phase === "drawing-shaders") {
            this.host.dataset.phase = data.progress.phase;
            if (preparation) preparation.phase = "drawing-shaders";
          }
          return;
        }
        if (data.procedural) {
          this.drawProcedural(ports[0], data.procedural);
          return;
        }
        if (data.installedFonts) {
          this.answerFonts(ports[0], data.installedFonts);
          return;
        }
        if (data.unsupportedPage) reject(new DocumentFailure("page"));
        else if (data.error) reject(Error(data.error));
        else resolve(data.result);
      };
      worker.onerror = () => reject(Error("Document worker failed"));
      if (navigator.gpu && (pageSwitch || ["open", "draftCanvasGap", "draftCanvasPadding", "draftSizeLimit"].includes(message.op) ||
          (message.op === "transfer" && ["cropImage", "replaceImage"].includes(message.action)) ||
          (message.op === "apply" && ["formatText", "editText", "replaceText", "replaceFindMatches", "layout", "setShaderPaint", "setShaderEffect", "setShaderEffects", "variableValue", "variableBinding",
            "variableMode", "variableRemove", "variableCollectionModeDefault", "variableCollectionModeRemove", "variableCollectionRemove",
            "styleApply", "styleApplyRange", "styleBinding", "styleUpdate", "undo", "redo"].includes(message.intent?.kind))))
        worker.postMessage({ ...message, effectInput: true });
      else worker.postMessage(message, message.transferPort ? [message.transferPort] : []);
    });
    const settled = reply.finally(() => signal.removeEventListener("abort", cancel));
    return pageSwitch ? settled.finally(() => { delete this.host.dataset.phase; }) : settled;
  }
  async open(file, sourceKey, tour = false, documentKind = "design") {
    if (file && !workspaceFile.test(file.name))
      throw new DocumentFailure("unsupported");
    const preparation = file && this.beginPreparation("document-open", "decoding");
    let next;
    this.openingTour = tour;
    try {
      // A fast worker failure would be lost if we awaited the file before attaching onerror.
      const data = file ? await file.arrayBuffer() : undefined;
      if (this.closed) return;
      this.updates?.requireCurrentEngine();
      next = this.loading = new Worker(new URL("engine/worker.js", document.baseURI), {
        type: "module",
      });
      next.transferAbort = new AbortController();
      const extension = documentKind === "board" ? ".jam" : ".fig";
      const filename = tour ? "Demo.fig" : file ? file.name
        : (++this.untitled === 1 ? "Untitled" : "Untitled " + this.untitled) + extension;
      const state = await this.ask(next, tour ? { op: "tour" } : file ? {
        op: "open",
        name: file.name,
        data,
      } : { op: "new", documentKind }, preparation);
      if (preparation) preparation.phase = "preparing-render";
      const images = await this.decode(state);
      if (this.closed) {
        for (const { bitmap } of images.values()) bitmap.close();
        return;
      }
      // Only a successful New design consumes the picker, in its existing position.
      const replace = !file && !tour && this.tabs.get(this.active)?.picker;
      const id = replace ? this.active : crypto.randomUUID();
      this.tabs.set(id, { worker: next, filename, sourceKey, images, state, edited: file?.lastModified });
      this.activate(id);
      preparation?.complete();
      return id;
    } catch (error) {
      next?.terminate();
      failOpenPreparation(preparation);
      if (!this.closed && file && /\.fig$/i.test(file.name)) recordLocalFailure("open", "fig", error);
      if (tour && !this.closed) {
        this.events.emit("welcome", "failed");
        // Continue may have dismissed Welcome while the demo was loading.
        const focus = document.activeElement;
        if (focus === document.body || focus?.closest("dialog#welcome:not([open])")) this.focusHome();
      }
      throw new DocumentFailure("open", error);
    } finally {
      this.loading = null;
      this.openingTour = false;
    }
  }
  activate(id, focusTab = false) {
    const tab = this.tabs.get(id);
    if (id !== "" && !tab) return;
    const changed = this.active !== id;
    if (changed) {
      const outgoing = this.tabs.get(this.active);
      if (outgoing?.room?.cursor) {
        const room = outgoing.room;
        if (room.cursorFrame) cancelAnimationFrame(room.cursorFrame);
        room.cursorFrame = room.cursor = null;
        this.sendRoom(outgoing, "roomSetCursor", { pageId: this.state.page, point: null });
      }
      this.releaseSlideStageRaster();
      this.pendingCommentFocus = null;
      this.clearNudge();
      this.clearSizeLimitPreview();
      this.draft = null;
      // removeTab may already have released the outgoing bitmaps. The
      // incoming view will clear or repaint every canvas itself.
      // WebKit can reattach a focused canvas without sending blur.
      if (this.drawTool || this.drag?.canvasSpacing || this.canvasSpacingEditor) this.cancelMove();
      this.find(".spec-source").close();
      for (const popup of this.host.shadowRoot.querySelectorAll(".room-panel:popover-open")) popup.hidePopover();
      this.statuses.close();
      this.endMotionScrub(false);
      this.endBehaviourPreview(false);
      this.endPresentation(false);
      this.clearTextSelection(false);
      if (this.hover?.spacingMark) this.panes[this.hover.index].canvas.style.cursor = "";
      this.hover = this.hoverPoint = null;
      this.cancelWheel();
      this.closeFileMenu();
      this.clearLibraryPreview();
      this.closeFind();
      this.setDrawer("");
    }
    this.active = id;
    if (changed) this.find(".chat-panel")?.remove();
    const browsing = !tab || tab.picker === true;
    this.find(".shell").classList.toggle("home", browsing);
    this.find(".shell").classList.toggle("collapsed", Boolean(tab?.collapsed));
    this.find(".restore-panels bdi").textContent = tab?.filename ?? "";
    if (browsing) this.find(".shell").classList.remove("tour");
    this.events.emit(tab?.picker ? "picker" : "selected", id);
    // Avoid opening the on-screen keyboard over Home or a new file picker.
    if (!focusTab && changed && browsing && !matchMedia("(pointer: coarse)").matches)
      this.events.emit("searchFocus", id);
    delete this.host.dataset.saved;
    if (!browsing) {
      this.worker = tab.worker;
      this.filename = tab.filename;
      this.images = tab.images;
      if (tab.saved !== undefined) this.host.dataset.saved = tab.saved;
      this.update(tab.state);
      if (!focusTab) requestAnimationFrame(() => { if (!this.closed && this.active === id && !this.textSelection) this.activeCanvas().focus(); });
    } else {
      this.panes.forEach(releaseTiles);
      this.panes.forEach(resetMinimap);
      this.worker = this.state = this.filename = undefined;
      this.syncModeTools();
      this.events.emit("boardMode", false);
      this.syncMotionControl();
      this.syncBehaviourControl();
      this.syncPresentationControl();
      this.images = new Map();
      for (const key of Object.keys(this.host.dataset)) delete this.host.dataset[key];
      for (const { canvas } of this.panes) canvas.width = canvas.width;
      this.find(".inspector").removeAttribute("aria-labelledby");
      this.find("#page").textContent = this.panelText.pages;
      this.find(".layers").replaceChildren();
      this.notice("");
    }
    this.renderRoom();
    this.inspect();
    this.redrawFonts();
    if (focusTab) this.events.emit("tabFocus", id);
  }
  bindRoomControls() {
    const share = this.find(".room-share");
    const sharePanel = this.find("#room-share");
    const joinPanel = this.find("#room-join");
    const name = this.find(".room-name");
    for (const panel of [sharePanel, joinPanel]) panel.onbeforetoggle = event => {
      if (event.newState !== "open") return;
      const bounds = this.find(".room-controls").getBoundingClientRect();
      panel.style.setProperty("--room-panel-top", `${bounds.bottom + 6}px`);
      panel.style.setProperty("--room-panel-right", `${window.innerWidth - bounds.right}px`);
    };
    share.onclick = () => {
      const id = this.active, tab = this.tabs.get(id);
      this.find("#room-share .room-error").hidden = true;
      if (tab?.worker && !tab.room && !tab.state.tour) {
        void this.attachRoom(id, createRoomId(), true).catch(() =>
          this.roomError(sharePanel, "Could not start the room."));
      }
    };
    this.find(".room-copy").onclick = async () => {
      try { await navigator.clipboard.writeText(this.find(".room-link").value); }
      catch {
        this.find(".room-link").select();
        this.roomError(sharePanel, "Could not copy the link. Copy it from the Room link field.");
      }
    };
    const onlyMine = this.find(".room-only-mine input");
    name.onchange = () => {
      const tab = this.tabs.get(this.active);
      if (tab?.room) {
        tab.room.name = nameForGuest(name.value, this.defaultGuestName);
        name.value = tab.room.name;
        this.sendRoom(tab, "roomSetGuestName", { name: tab.room.name });
        if (onlyMine.checked) this.renderRoomList(tab.room);
      }
    };
    const comments = this.find(".room-comments form");
    const search = this.find(".room-search");
    search.oninput = () => {
      const room = this.tabs.get(this.active)?.room;
      if (!room) return;
      room.commentQuery = search.value;
      this.renderRoomList(room);
    };
    // Focus follows Reopen to Resolve. A held Enter must not undo that edit.
    this.find(".room-comments ol").onkeydown = event => {
      if (event.key === "Enter" && event.repeat) event.preventDefault();
    };
    const bindFilter = (input, key, render) => {
      try { input.checked = localStorage.getItem(key) === "on"; } catch {}
      input.onchange = () => {
        try { localStorage.setItem(key, input.checked ? "on" : "off"); } catch {}
        const room = this.tabs.get(this.active)?.room;
        if (room) render(room);
      };
    };
    bindFilter(this.find(".room-show-resolved input"), showResolvedKey, room => this.renderRoomComments(room));
    bindFilter(onlyMine, onlyMineKey, room => this.renderRoomList(room));
    bindFilter(this.find(".room-only-page input"), onlyPageKey, room => this.renderRoomList(room));
    this.hideComments = this.find(".room-hide-comments input");
    bindFilter(this.hideComments, hideCommentsKey, room => {
      this.renderRoomComments(room);
      const target = this.hiddenPin;
      this.hiddenPin = null;
      if (!this.hideComments.checked && target?.room === room && target.visit === this.state.visit &&
          target.view === this.state.view && !this.presentation) {
        // Closing a sibling can change the index of the selected view.
        const index = this.state.activePane ?? 0;
        const thread = room.comments.find(item => item.id === target.id && item.pageId === this.state.page);
        if (thread && (!thread.resolved || this.find(".room-show-resolved input").checked))
          this.showPinThread(this.panes[index], index, room, thread);
      }
    });
    const sort = this.find(".room-sort");
    try { if (localStorage.getItem(commentSortKey) === "oldest") sort.value = "oldest"; } catch {}
    sort.onchange = () => {
      try { localStorage.setItem(commentSortKey, sort.value); } catch {}
      const room = this.tabs.get(this.active)?.room;
      if (room) this.renderRoomList(room);
      this.find(".room-comments ol").scrollTop = 0;
    };
    comments.querySelector(".room-reply-cancel").onclick = () => {
      const room = this.tabs.get(this.active)?.room;
      if (room) this.selectRoomReply(room, null);
    };
    const card = this.threadCard = this.find(".thread-card");
    const menu = this.find(".comment-menu");
    const more = card.querySelector('[data-action="more"]');
    menu.onbeforetoggle = event => {
      if (event.newState !== "closed") return;
      more.setAttribute("aria-expanded", "false");
      this.commentMenu = null;
      menu.onkeydown = null;
      for (const item of menu.querySelectorAll("button")) item.onclick = null;
    };
    const confirmation = this.find(".comment-delete");
    confirmation.oncancel = event => {
      event.preventDefault();
      this.closeCommentDelete(true);
    };
    confirmation.onkeydown = event => {
      if (event.key === "Escape") event.stopPropagation();
      if ((event.key === "Enter" || event.key === " ") && event.repeat) event.preventDefault();
    };
    confirmation.querySelector('[type="button"]').onclick = () => this.closeCommentDelete(true);
    confirmation.querySelector("form").onsubmit = event => {
      event.preventDefault();
      this.confirmCommentDelete();
    };
    this.bindCommentForm(comments);
    this.bindCommentForm(card.querySelector("form"));
    card.onbeforetoggle = event => {
      if (event.newState === "closed") this.clearOpenPin();
    };
    more.onclick = event => {
      const open = this.openPin;
      if (open) this.openCommentMenu(event, open.pane, open.index, more, open.thread, open);
    };
    card.querySelector('[data-action="close"]').onclick = () => this.closePinThread();
    card.onkeydown = event => {
      if (event.key === "Escape" && !event.isComposing) {
        event.preventDefault();
        event.stopPropagation();
        this.closePinThread();
      }
      if (event.key === "Enter" && event.repeat) event.preventDefault();
    };
    sharePanel.addEventListener("beforetoggle", event => {
      const room = this.tabs.get(this.active)?.room;
      if (event.newState !== "open" || !room) return;
      this.renderRoomDraft(room);
      for (const open of sharePanel.querySelectorAll('.room-comments [data-action="open"]'))
        open.disabled = !!this.presentation;
    });
    this.bindRoomJoin(sharePanel, joinPanel);
  }
  bindCommentForm(comments) {
    const composer = comments.querySelector("textarea");
    const submitComment = () => comments.querySelector("button[type=submit]");
    const fromPin = this.threadCard.contains(comments);
    const targetThread = room => fromPin ? this.openPin?.thread : room.replyTarget;
    composer.oninput = () => {
      const room = this.tabs.get(this.active)?.room;
      if (!room || (fromPin && !this.openPin)) return;
      const key = this.roomDraftKey(targetThread(room));
      if (composer.value) room.drafts.set(key, composer.value);
      else room.drafts.delete(key);
      submitComment().disabled = !composer.value.trim();
      comments.querySelector(".room-error").hidden = true;
    };
    composer.onkeydown = event => {
      if (event.key !== "Enter" || event.shiftKey || event.isComposing) return;
      event.preventDefault();
      if (!event.repeat && composer.value.trim()) comments.requestSubmit();
    };
    comments.onsubmit = async event => {
      event.preventDefault();
      const tab = this.tabs.get(this.active), room = tab?.room;
      const text = composer.value.trim();
      if (!room?.hasDocument || room.posting || !text) return;
      const { page: pageId, visit } = this.state;
      const thread = targetThread(room);
      if (fromPin && !thread) return;
      const key = this.roomDraftKey(thread);
      const failure = () => this.roomError(comments, roomCommentLabels[this.language][3]);
      if (this.busy) return failure();
      await this.run(async () => {
        room.posting = true;
        composer.readOnly = true;
        submitComment().disabled = true;
        comments.querySelector(".room-error").hidden = true;
        try {
          const target = thread ? { threadId: thread.id, replyToResolved: thread.resolved } : this.roomViewport();
          if (!target) throw Error("Missing viewport");
          await this.ask(tab.worker, { op: "roomAddComment", roomId: room.id, pageId, visit, ...target, text });
          room.drafts.delete(key);
          if (!fromPin) room.replyTarget = null;
        } catch {
          if (!this.closed && this.tabs.get(this.active)?.room === room) failure();
        } finally {
          room.posting = false;
          if (!this.closed && this.tabs.get(this.active)?.room === room) {
            this.renderRoomDraft(room);
            if (this.openPin) this.renderRoomDraft(room, this.openPin.thread);
          }
        }
      }, false, true, true);
    };
  }
  bindRoomJoin(sharePanel, joinPanel) {
    this.find(".room-leave").onclick = async () => {
      const tab = this.tabs.get(this.active);
      if (!tab?.room) return;
      try { await this.ask(tab.worker, { op: "roomLeave" }); }
      catch { this.roomError(sharePanel, "Could not leave the room."); }
    };
    const form = joinPanel.querySelector("form"), input = form.querySelector("input"), submit = form.querySelector("button");
    input.oninput = () => { joinPanel.querySelector(".room-error").hidden = true; };
    form.onsubmit = async event => {
      event.preventDefault();
      const roomId = parseRoomLink(input.value.trim());
      if (!roomId) return this.roomError(joinPanel, "Enter a valid room link or ID.");
      submit.disabled = true;
      try {
        await this.joinRoom(roomId);
        input.value = "";
      } catch {
        if (!this.closed) {
          if (!joinPanel.matches(":popover-open")) joinPanel.showPopover();
          this.roomError(joinPanel, "Could not join the room.");
        }
      } finally { submit.disabled = false; }
    };
    this.roomPageHide = event => {
      for (const tab of this.tabs.values()) {
        if (event.persisted) this.sendRoom(tab, "roomSetBackgrounded", { backgrounded: true });
        else this.disposeRoom(tab);
      }
    };
    this.roomPageShow = event => {
      if (!event.persisted) return;
      for (const tab of this.tabs.values()) {
        if (tab.room) this.sendRoom(tab, "roomSetBackgrounded", { backgrounded: false, name: tab.room.name });
      }
      this.publishRoomViewport(true);
    };
    window.addEventListener("pagehide", this.roomPageHide);
    window.addEventListener("pageshow", this.roomPageShow);
    const link = parseRoomLink(location.href);
    if (link) queueMicrotask(() => {
      if (!this.closed) void this.joinRoom(link).catch(() => this.notice("Could not join the room.", true));
    });
    this.renderRoom();
  }
  roomError(panel, message) {
    const error = panel.querySelector(".room-error");
    error.textContent = message;
    error.hidden = false;
  }
  async joinRoom(roomId) {
    if (this.busy || this.drag || this.resizing || this.closed) throw Error("Workspace is busy");
    let failure;
    await this.run(async () => {
      try {
        const existing = [...this.tabs].find(([, tab]) => tab.room?.id === roomId);
        const id = existing?.[0] ?? await this.open();
        if (!id || this.closed) return;
        if (existing) this.activate(id);
        else await this.attachRoom(id, roomId, false);
        if (this.active === id && !this.find("#room-share").matches(":popover-open"))
          this.find("#room-share").showPopover({ source: this.find(".room-share") });
      } catch (error) { failure = error; }
    }, false, true, true);
    if (failure) throw failure;
  }
  async attachRoom(id, roomId, seed) {
    const tab = this.tabs.get(id);
    if (!tab?.worker || tab.room) return;
    this.defaultGuestName ??= generateGuestName();
    const room = tab.room = { id: roomId, name: this.defaultGuestName, peers: [], hasDocument: false, comments: [], drafts: new Map() };
    try {
      const { attachWindowRoomTransport, createBroadcastRoomTransport, createTrysteroRoomTransport } = await import("./rooms.mjs");
      if (this.closed || this.tabs.get(id) !== tab || tab.room !== room) return;
      const { port1, port2 } = new MessageChannel();
      const local = ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname) || location.hostname.endsWith(".localhost");
      const joinRoom = this.roomTransport ? id => createTrysteroRoomTransport(id, this.roomTransport) :
        local ? createBroadcastRoomTransport : createTrysteroRoomTransport;
      room.dispose = attachWindowRoomTransport(port1, joinRoom, roomId);
      room.listener = ({ data }) => {
        if (this.closed || tab.room !== room) return;
        if (data.roomChanged) {
          const drag = this.drag;
          if (this.active === id && drag?.origin &&
              data.deletedIds.some(layer => layer === drag.id || drag.group?.has(layer))) this.cancelMove();
          this.refreshAutomationTab(id, tab);
        }
        if (data.roomViewport) {
          room.followViewport = data.roomViewport;
          this.refreshAutomationTab(id, tab, true);
        }
        const state = data.roomState;
        if (state?.roomId !== roomId) return;
        if (state.left) {
          this.disposeRoom(tab);
          if (this.active === id && this.find("#room-share").matches(":popover-open")) this.find("#room-share").hidePopover();
        } else {
          room.peers = state.peers;
          room.following = state.following;
          room.hasDocument = state.hasDocument;
          if (state.comments) {
            room.comments = state.comments;
            if (this.active === id) this.renderRoomComments(room);
          }
        }
        if (this.active === id) this.renderRoom();
      };
      tab.worker.addEventListener("message", room.listener);
      await this.ask(tab.worker, { op: "roomAttach", roomId, seed, guestName: room.name, transferPort: port2 });
      if (this.active === id) this.publishRoomViewport(true);
    } catch (error) {
      if (tab.room === room) this.disposeRoom(tab);
      throw error;
    } finally {
      if (!this.closed && this.active === id) this.renderRoom();
    }
  }
  sendRoom(tab, op, fields) {
    if (tab?.room?.listener) tab.worker.postMessage({ op, roomId: tab.room.id, ...fields });
  }
  disposeRoom(tab) {
    const room = tab.room;
    if (!room) return;
    if (this.hiddenPin?.room === room) this.hiddenPin = null;
    if (this.drag?.pinPane && tab === this.tabs.get(this.active)) this.drag.cancel();
    if (room.listener) tab.worker.removeEventListener("message", room.listener);
    if (room.cursorFrame) cancelAnimationFrame(room.cursorFrame);
    room.dispose?.();
    delete tab.room;
    if (this.tabs.get(this.active) === tab)
      for (const pane of this.panes) {
        pane.cursors.replaceChildren();
        pane.selections.replaceChildren();
      }
  }
  renderRoom() {
    const tab = this.tabs.get(this.active);
    const room = tab?.room;
    this.panes.forEach((pane, index) => this.renderRoomCursors(pane, index, room?.peers));
    if (this.commentDelete && (this.commentDelete.room !== room || !room?.hasDocument))
      this.closeCommentDelete();
    this.find(".room-share").disabled = !tab?.worker || tab.state.tour;
    this.find(".room-details").hidden = !room;
    this.find(".room-comments").hidden = !room?.hasDocument;
    if (!room) {
      for (const pane of this.panes) this.renderCommentPins(pane);
      return;
    }
    this.find(".room-link").value = createRoomLink(location.href, room.id);
    const name = this.find(".room-name");
    if (this.host.shadowRoot.activeElement !== name) name.value = room.name;
    this.find(".room-status").textContent = room.hasDocument ? "" : "Waiting for the shared document…";
    const count = this.find(".room-count");
    const summary = room.peers.length === 1 ? "1 peer" : `${room.peers.length} peers`;
    if (count.textContent !== summary) count.textContent = summary;
    const list = this.find(".room-peers");
    const prior = new Map([...list.children].map(item => [item.dataset.peer, item]));
    for (const { peerId, presence } of room.peers) {
      let item = prior.get(peerId);
      if (!item) {
        item = document.createElement("li");
        item.dataset.peer = peerId;
        const name = document.createElement("bdi"), follow = document.createElement("button");
        follow.type = "button";
        item.append(name, follow);
        list.append(item);
      }
      prior.delete(peerId);
      const [label, follow] = item.children;
      if (label.textContent !== presence.name) label.textContent = presence.name;
      const following = room.following === peerId;
      follow.textContent = following ? "Unfollow" : "Follow";
      follow.setAttribute("aria-label", `${follow.textContent} ${presence.name}`);
      follow.onclick = () => this.sendRoom(tab, following ? "roomUnfollow" : "roomFollowPeer", { peerId });
    }
    for (const item of prior.values()) item.remove();
  }
  roomDraftKey(thread) {
    return JSON.stringify([this.state.page, thread?.id]);
  }
  toggleRoomResolution(room, thread, comments = this.find(".room-comments"), pane) {
    const tab = this.tabs.get(this.active);
    if (tab?.room !== room || !room.hasDocument) return;
    const labels = thread.resolved ? roomReopenLabels : roomResolveLabels;
    const failure = () => {
      if (pane === undefined) this.roomError(comments, labels[this.language][1]);
      else this.notice(labels[this.language][1], true);
    };
    if (this.busy) return failure();
    const pageId = pane === undefined ? this.state.page : thread.pageId;
    const visit = this.state.paneVisits?.[pane] ?? this.state.visit;
    return this.run(async () => {
      comments.querySelector(".room-error").hidden = true;
      try {
        const op = thread.resolved ? "roomReopenComment" : "roomResolveComment";
        await this.ask(tab.worker, { op, roomId: room.id, pageId, visit, pane, threadId: thread.id });
      } catch {
        if (!this.closed && this.tabs.get(this.active)?.room === room) failure();
      }
    }, false, true, true);
  }
  selectRoomReply(room, thread) {
    if (room.posting) return;
    room.replyTarget = thread;
    this.find(".room-comments .room-error").hidden = true;
    this.renderRoomDraft(room);
    this.find(".room-comments textarea").focus();
  }
  renderRoomDraft(room, pinThread) {
    const panel = pinThread ? this.threadCard : this.find(".room-comments");
    const composer = panel.querySelector("textarea");
    const thread = pinThread ?? room.replyTarget;
    const [, add, post] = roomCommentLabels[this.language];
    const [reply, postReply, cancelReply] = roomReplyLabels[this.language];
    if (!pinThread) {
      const target = this.find("#room-reply-target");
      target.hidden = !thread;
      target.textContent = thread ? `${thread.author} · ${thread.text}` : "";
      if (thread) composer.setAttribute("aria-describedby", target.id);
      else composer.removeAttribute("aria-describedby");
      const cancel = this.find(".room-reply-cancel");
      cancel.hidden = !thread;
      cancel.textContent = cancelReply;
    }
    composer.placeholder = thread ? reply : add;
    composer.setAttribute("aria-label", composer.placeholder);
    const key = this.roomDraftKey(thread);
    const draft = room.drafts.get(key) ?? "";
    if (composer.value !== draft) composer.value = draft;
    composer.readOnly = !!room.posting;
    let submit = panel.querySelector("button[type=submit]");
    // Keep the draft across resolution changes, but cancel a held press
    // when posting would now reopen the thread or send a different draft.
    const submission = JSON.stringify([key, thread?.resolved]);
    if (submit.dataset.submission !== submission) {
      const next = document.createElement("button");
      next.type = "submit";
      next.dataset.submission = submission;
      submit.replaceWith(next);
      submit = next;
    }
    submit.textContent = thread ? postReply : post;
    submit.disabled = room.posting || !draft.trim();
  }
  clearOpenPin() {
    const open = this.openPin;
    if (!open) return;
    this.openPin = null;
    if (this.commentMenu?.card === open) this.dismissCommentMenu();
    if (this.commentDelete?.card === open) this.closeCommentDelete();
    const room = this.tabs.get(this.active)?.room;
    if (room && open.pane.section.isConnected)
      this.renderCommentPins(open.pane, open.index, room.comments);
  }
  closePinThread() {
    const { pane, thread } = this.openPin;
    this.threadCard.hidePopover();
    // Zoom may have regrouped the former standalone pin.
    const mark = pane.pinState?.marks.find(mark => mark.members.some(pin => pin.thread.id === thread.id));
    mark?.button.focus({ preventScroll: true });
  }
  renderPinThread(thread) {
    const card = this.threadCard;
    const room = this.tabs.get(this.active).room;
    const { thread: previous } = this.openPin;
    this.openPin.thread = thread;
    card.setAttribute("aria-label", thread.author + ": " + thread.text);
    card.toggleAttribute("data-resolved", thread.resolved);
    card.querySelector("header bdi").textContent = thread.author;
    card.querySelector('[data-action="close"]').setAttribute("aria-label", homeActions[this.language].close);
    let resolve = card.querySelector('[data-action="resolve"]');
    if (previous.resolved !== thread.resolved) {
      // Cancel a held press if a peer just reversed its meaning.
      const next = resolve.cloneNode(false);
      const focused = this.host.shadowRoot.activeElement === resolve;
      resolve.replaceWith(next);
      resolve = next;
      if (focused) resolve.focus({ preventScroll: true });
    }
    const labels = thread.resolved ? roomReopenLabels : roomResolveLabels;
    resolve.textContent = labels[this.language][0];
    resolve.onclick = () => this.toggleRoomResolution(room, thread, card);
    const messages = card.querySelector(".thread-messages");
    const focused = this.host.shadowRoot.activeElement;
    const focusedReply = messages.contains(focused) && focused.dataset.action === "delete-reply";
    const open = this.openPin, pane = open.index;
    const visit = this.state.paneVisits?.[pane] ?? this.state.visit;
    renderThreadReplies(messages, thread, roomDeleteReplyLabels[this.language][0],
      replyId => this.deletePinReply(room, open, { pane, visit, pageId: thread.pageId, threadId: thread.id, replyId }));
    if (focusedReply && this.host.shadowRoot.activeElement !== focused) {
      const target = focused.isConnected ? focused : messages.querySelector('[data-action="delete-reply"]') ?? card.querySelector("textarea");
      target.focus({ preventScroll: true });
    }
    this.renderRoomDraft(room, thread);
  }
  deletePinReply(room, open, target) {
    const tab = this.tabs.get(this.active);
    if (this.closed || this.openPin !== open || tab?.room !== room || !room.hasDocument) return;
    const failure = () => this.roomError(this.threadCard, roomDeleteReplyLabels[this.language][1]);
    if (this.busy) return failure();
    return this.run(async () => {
      this.threadCard.querySelector(".room-error").hidden = true;
      try {
        await this.ask(tab.worker, { op: "roomDeleteReply", roomId: room.id, ...target });
      } catch {
        if (!this.closed && this.openPin === open && this.tabs.get(this.active)?.room === room) failure();
      }
    }, false, true, true);
  }
  async activateCommentMark(pane, index, page, { members, listedThread }) {
    if (this.drag || this.resizing || this.inspectorBlocksNavigation()) return;
    this.cancelWheel();
    const room = this.tabs.get(this.active)?.room;
    const cluster = members?.length > 1;
    // Finish label editing before a focus change consumes the navigation.
    if (this.textSelection && (!cluster || index !== (this.state.activePane ?? 0))) {
      await this.finishLabelInput();
      if (this.closed || this.textSelection || this.tabs.get(this.active)?.room !== room ||
          (this.state.panePages?.[index] ?? this.state).page !== page) return;
    }
    if (cluster) return this.navigate(index, clusterCamera(members, pane.canvas.clientWidth, pane.canvas.clientHeight));
    const { id } = listedThread ?? members[0].thread;
    if (this.openPin?.pane === pane && this.openPin.thread.id === id) return this.closePinThread();
    if (this.busy || !room?.hasDocument) return;
    if (listedThread && listedThread.pageId !== page) {
      if (!this.find("#room-share").matches(":popover-open") || this.presentation) return;
      // Restore this pane's destination camera before centering on the live pin.
      page = listedThread.pageId;
      delete room.followViewport;
      this.sendRoom(this.tabs.get(this.active), "roomUnfollow");
      await this.run(() => this.applyOnce(null, { op: "roomViewport", pageId: page, revision: this.state.revision }),
        false, true);
    } else if (index !== (this.state.activePane ?? 0)) await this.command("focusPane", { index });
    if (this.closed || this.tabs.get(this.active)?.room !== room || (this.state.activePane ?? 0) !== index ||
        this.state.page !== page || !pane.section.isConnected) return;
    const thread = room.comments.find(item => item.id === id && item.pageId === page);
    if (!thread || (thread.resolved && !this.find(".room-show-resolved input").checked)) return;
    if (listedThread) {
      if (!this.find("#room-share").matches(":popover-open") || this.presentation?.activePane === index) return;
      // Center the tip at the displayed scale, clamping automatic fit like Core's centerOn.
      const zoom = Math.max(minZoom, Math.min(256, pane.scale));
      const { x, y } = thread;
      if (!Number.isFinite(x * zoom) || !Number.isFinite(y * zoom)) return;
      void this.navigate(index, { x, y, zoom });
    }
    // Like focusThread, center even while hidden. The card needs a visible pin.
    if (this.hideComments.checked) {
      this.hiddenPin = { room, id, view: this.state.view, visit: this.state.visit };
      return;
    }
    this.showPinThread(pane, index, room, thread);
  }
  showPinThread(pane, index, room, thread) {
    const card = this.threadCard;
    if (this.openPin) card.hidePopover();
    this.openPin = { pane, index, thread };
    card.querySelector(".room-error").hidden = true;
    this.renderPinThread(thread);
    card.showPopover();
    this.renderCommentPins(pane, index, room.comments);
    card.querySelector("textarea").focus({ preventScroll: true });
  }
  focusCommentCanvas(canvas) {
    const index = this.panes.findIndex(pane => pane.canvas === canvas);
    if (this.state?.paneSelections?.[index] && index !== this.state.activePane &&
        this.pendingCommentFocus?.canvas !== canvas)
      this.pendingCommentFocus = { canvas, tab: this.active };
    canvas.focus({ preventScroll: true });
    this.activateCommentCanvas();
  }
  activateCommentCanvas() {
    const pending = this.pendingCommentFocus;
    if (!pending) return;
    const { canvas, tab } = pending;
    const index = this.panes.findIndex(pane => pane.canvas === canvas);
    if (this.closed || this.active !== tab || canvas !== this.host.shadowRoot.activeElement ||
        !this.state?.paneSelections?.[index] || index === this.state.activePane) {
      this.pendingCommentFocus = null;
      return;
    }
    const { revision } = this.state;
    if (this.busy || this.resizing || this.drag || this.tabs.get(tab)?.automationRefresh || pending.revision === revision) return;
    pending.revision = revision;
    this.cancelWheel();
    void this.run(async () => {
      try {
        await this.applyOnce(null, { op: "focusPane", index, revision });
      } catch (error) {
        if (error.message === "Revision changed") return;
        if (this.pendingCommentFocus === pending) this.pendingCommentFocus = null;
        throw error;
      }
    }, false, true, true);
  }
  focusCommentMark(pane, id) {
    const mark = pane.pinState?.marks.find(({ button, members }) =>
      !button.inert && members.some(({ thread }) => thread.id === id));
    if (mark) mark.button.focus({ preventScroll: true });
    else this.focusCommentCanvas(pane.canvas);
  }
  dismissCommentMenu() {
    const open = this.commentMenu;
    if (!open) return;
    const menu = this.find(".comment-menu");
    const focused = menu.contains(this.host.shadowRoot.activeElement);
    menu.hidePopover();
    if (focused) this.focusCommentCanvas(open.pane.section.isConnected ? open.pane.canvas : this.activeCanvas());
  }
  focusCommentMenuSource(open) {
    if (open.card && open.card === this.openPin)
      this.threadCard.querySelector('[data-action="more"]').focus({ preventScroll: true });
    else this.focusCommentMark(open.pane, open.thread.id);
  }
  closeCommentDelete(restorePin = false) {
    const open = this.commentDelete;
    if (!open) return;
    this.commentDelete = null;
    const dialog = this.find(".comment-delete");
    dialog.close();
    if (dialog.parentElement === this.threadCard) this.threadCard.after(dialog);
    if (restorePin) this.focusCommentMenuSource(open);
    else this.focusCommentCanvas(open.pane.section.isConnected ? open.pane.canvas : this.activeCanvas());
    return open;
  }
  confirmCommentDelete() {
    const open = this.closeCommentDelete(true);
    const tab = this.tabs.get(this.active);
    if (!open || tab?.room !== open.room || !open.room.hasDocument || this.closed) return;
    const { room, thread, index: pane, visit } = open;
    const failure = () => this.notice(roomDeleteLabels[this.language][4], true);
    if (this.busy) return failure();
    return this.run(async () => {
      try {
        await this.ask(tab.worker, { op: "roomDeleteComment", roomId: room.id, pageId: thread.pageId,
          threadId: thread.id, pane, visit });
        if (!this.closed && this.tabs.get(this.active)?.room === room) this.notice(roomDeleteLabels[this.language][3]);
      } catch {
        if (!this.closed && this.tabs.get(this.active)?.room === room) failure();
      }
    }, false, true, true);
  }
  renderCommentMenu(thread) {
    const open = this.commentMenu;
    const menu = this.find(".comment-menu");
    let resolve = menu.querySelector('[data-action="resolve"]');
    if (open.thread.resolved !== thread.resolved) {
      const next = resolve.cloneNode(false);
      const focused = this.host.shadowRoot.activeElement === resolve;
      resolve.replaceWith(next);
      resolve = next;
      if (focused) resolve.focus({ preventScroll: true });
    }
    open.thread = thread;
    const labels = thread.resolved ? roomReopenLabels : roomResolveLabels;
    resolve.textContent = labels[this.language][0];
    resolve.onclick = () => {
      menu.hidePopover();
      this.focusCommentMenuSource(open);
      this.toggleRoomResolution(open.room, thread, undefined, open.index);
    };
  }
  openCommentMenu(event, pane, index, source, thread, card) {
    event.preventDefault();
    event.stopPropagation();
    const room = this.tabs.get(this.active)?.room;
    if (this.drag || this.resizing || !room?.hasDocument) return;
    const menu = this.find(".comment-menu");
    const previous = this.commentMenu;
    if (previous) {
      menu.hidePopover();
      if (card && previous.card === card) return this.focusCommentMenuSource(previous);
    }
    const copy = menu.querySelector('[data-action="copy"]');
    const hide = menu.querySelector('[data-action="hide"]');
    hide.hidden = menu.querySelector('[data-before="hide"]').hidden = !!card;
    const visit = this.state.paneVisits?.[index] ?? this.state.visit;
    const open = this.commentMenu = { room, pane, index, thread, visit, card };
    this.renderCommentMenu(thread);
    menu.onkeydown = e => {
      if (e.key === "Escape" || e.key === "Tab") {
        e.preventDefault();
        e.stopPropagation();
        menu.hidePopover();
        this.focusCommentMenuSource(open);
      } else if (["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) {
        e.preventDefault();
        const items = [...menu.querySelectorAll('button[role="menuitem"]')]
          .filter(item => !item.disabled && item.getClientRects().length);
        const current = items.indexOf(e.target);
        const last = items.length - 1;
        const next = e.key === "Home" ? 0 : e.key === "End" ? last :
          e.key === "ArrowDown" ? (current + 1) % items.length : current <= 0 ? last : current - 1;
        items[next]?.focus({ preventScroll: true });
      } else if (e.key === "Enter" && e.repeat) {
        e.preventDefault();
      }
    };
    copy.onclick = () => {
      const { text } = open.thread;
      menu.hidePopover();
      this.focusCommentMenuSource(open);
      return copyCommentText(text, this.host.shadowRoot);
    };
    menu.querySelector('[data-action="delete"]').onclick = () => {
      menu.hidePopover();
      this.commentDelete = open;
      const dialog = this.find(".comment-delete");
      if (this.openPin) this.threadCard.append(dialog);
      dialog.showModal();
    };
    hide.onclick = () => {
      menu.hidePopover();
      pane.canvas.focus({ preventScroll: true });
      if (!this.hideComments.checked) this.hideComments.click();
    };
    menu.showPopover({ source: card ? source : this.openPin ? this.threadCard : source });
    let { clientX: x, clientY: y } = event;
    if (card) {
      source.setAttribute("aria-expanded", "true");
      const { left, right, top, bottom } = source.getBoundingClientRect();
      x = getComputedStyle(source).direction === "rtl" ? left : right - menu.offsetWidth;
      y = bottom + 4;
      const above = top - menu.offsetHeight - 4;
      if (y + menu.offsetHeight > innerHeight - 4 && above >= 4) y = above;
    }
    menu.style.left = Math.max(4, Math.min(x, innerWidth - menu.offsetWidth - 4)) + "px";
    menu.style.top = Math.max(4, Math.min(y, innerHeight - menu.offsetHeight - 4)) + "px";
    (card ? menu.querySelector('[data-action="resolve"]') : hide).focus({ preventScroll: true });
  }
  startPinDrag(press, pane, index, thread, scale, suppressClick) {
    const tab = this.tabs.get(this.active);
    const room = tab?.room;
    if (this.drag || this.resizing || !room?.hasDocument || this.inspectorBlocksNavigation()) return;
    this.cancelWheel();
    const { revision, paneVisits, visit } = this.state;
    const card = this.openPin?.pane === pane && this.openPin.thread === thread ? this.threadCard : null;
    this.drag = trackPinDrag(press, pane, thread, scale, card, (cancelled, at) => {
      this.drag = null;
      if (!cancelled && !at) return;
      suppressClick();
      if (cancelled || !pane.section.isConnected || this.tabs.get(this.active)?.room !== room ||
          (at.x === thread.x && at.y === thread.y)) return;
      void this.run(() => this.ask(tab.worker, {
        op: "roomMoveComment", roomId: room.id, pageId: thread.pageId, threadId: thread.id,
        revision, pane: index, visit: paneVisits?.[index] ?? visit, ...at,
      }), false, true, true);
    });
  }
  renderCommentPins(pane, index, comments) {
    const prior = pane.pinState;
    const drag = this.drag?.pinPane === pane ? this.drag : null;
    const open = this.openPin?.pane === pane ? this.openPin : null;
    const menu = this.commentMenu?.pane === pane ? this.commentMenu : null;
    const confirmation = this.commentDelete?.pane === pane ? this.commentDelete : null;
    if (!comments?.length || this.hideComments.checked || this.state.tour || this.presentation?.activePane === index || !pane.scale) {
      if (menu) this.dismissCommentMenu();
      if (confirmation) this.closeCommentDelete();
      drag?.cancel();
      if (open) this.threadCard.hidePopover();
      if (prior) {
        if (pane.pins.contains(this.host.shadowRoot.activeElement)) this.focusCommentCanvas(pane.canvas);
        pane.pins.replaceChildren();
      }
      delete pane.pinState;
      return;
    }
    const page = (this.state.panePages?.[index] ?? this.state).page;
    const visit = this.state.paneVisits?.[index] ?? this.state.visit;
    if (menu && (menu.room !== this.tabs.get(this.active)?.room || menu.visit !== visit || menu.thread.pageId !== page))
      this.dismissCommentMenu();
    const showResolved = this.find(".room-show-resolved input").checked;
    if (confirmation && (confirmation.room !== this.tabs.get(this.active)?.room || confirmation.visit !== visit ||
        !comments.some(thread => thread.id === confirmation.thread.id && thread.pageId === page &&
          !thread.deleted && (showResolved || !thread.resolved))))
      this.closeCommentDelete();
    const active = open?.thread;
    const preview = this.panPreview(pane);
    const scale = preview?.zoom ?? pane.scale;
    const left = preview?.left ?? pane.left, top = preview?.top ?? pane.top;
    const width = pane.canvas.clientWidth, height = pane.canvas.clientHeight;
    pane.pins.parentElement.style.height = height + "px";
    pane.pins.style.transform = `translate(${left}px, ${top}px)`;
    // Skip fully clipped buttons in the tab order even on pan-only frames.
    const clip = ({ button, rect, members }) => {
      const x = rect.x + left, y = rect.y + top;
      const dx = Math.max(0, -x, x - width), dy = Math.max(0, -y, y - height);
      // The lower left corner of an individual pin ends in a square tip.
      const tip = members.length === 1 && x >= width && y <= 0;
      const radius = members.length === 1 ? 16 : 32;
      const outside = tip ? dx >= radius || dy >= radius : dx * dx + dy * dy >= radius * radius;
      if (button.inert !== outside) button.inert = outside;
    };
    if (active && !drag?.at) placeThreadCard(this.threadCard, pane.canvas, left + active.x * scale, top + active.y * scale);
    // A pan only translates the group. Rebuild bubbles when their content or spacing changes.
    if (prior?.comments === comments && prior.page === page && prior.active === active &&
        prior.showResolved === showResolved && prior.scale === scale && prior.language === this.language)
      return prior.marks.forEach(clip);
    drag?.cancel();
    const visible = comments.filter(thread => !thread.deleted && thread.pageId === page && (showResolved || !thread.resolved));
    if (menu && this.commentMenu === menu) {
      const current = visible.find(thread => thread.id === menu.thread.id);
      if (current) this.renderCommentMenu(current);
      else this.dismissCommentMenu();
    }
    // Check focus at paint time. The user may have moved it while the
    // camera was in flight, or the first member may still be clustered.
    const focused = this.host.shadowRoot.activeElement;
    const focusId = prior?.page === page && pane.pins.contains(focused) ? focused.dataset.focusThread : null;
    let nextFocus;
    const marks = [];
    for (const { item: members, rect } of groupCommentPins(visible, scale, active)) {
      const pin = document.createElement("button");
      pin.type = "button";
      marks.push({ button: pin, rect, members });
      pin.dataset.focusThread = members[0].thread.id;
      if (focusId && members.some(({ thread }) => thread.id === focusId)) nextFocus = pin;
      pane.bindPinch(pin);
      let dragged;
      pin.onpointerdown = event => {
        event.stopPropagation();
        // macOS sends Control-click as a primary press before contextmenu.
        if (members.length === 1 && event.ctrlKey && event.button === 0 && /Mac/.test(navigator.platform)) {
          dragged = true;
          return;
        }
        const canvasGesture = event.button === 1 || this.hand || (event.button === 0 && this.zoomKey);
        dragged = !event.isPrimary || event.button !== 0 || !!canvasGesture;
        if (canvasGesture) return pane.canvas.onpointerdown(event);
        if (!dragged && members.length === 1)
          this.startPinDrag(event, pane, index, members[0].thread, scale, () => { dragged = true; });
      };
      pin.onmousedown = event => event.preventDefault();
      pin.onwheel = event => {
        event.preventDefault();
        if (this.drag?.pinPane) this.drag.cancel();
        pane.canvas.dispatchEvent(new WheelEvent("wheel", event));
      };
      pin.onclick = event => {
        event.stopPropagation();
        event.preventDefault();
        if (event.detail && dragged) return;
        void this.activateCommentMark(pane, index, page, { members });
      };
      if (members.length > 1) {
        pin.dataset.slot = "comment-cluster";
        pin.setAttribute("aria-label", roomClusterLabels[this.language].replace("{count}", members.length));
        pin.appendChild(document.createElement("span")).textContent = String(members.length);
        pin.style.left = rect.x + "px";
        pin.style.top = rect.y + "px";
        continue;
      }
      const { thread } = members[0];
      pin.setAttribute("aria-haspopup", "dialog");
      pin.setAttribute("aria-expanded", String(thread === active));
      pin.popoverTargetElement = this.threadCard;
      pin.dataset.slot = "comment-pin";
      pin.oncontextmenu = event => this.openCommentMenu(event, pane, index, pin, thread);
      pin.toggleAttribute("data-resolved", thread.resolved);
      pin.setAttribute("aria-label", threadLabel(thread));
      pin.style.left = thread.x * scale + "px";
      pin.style.top = thread.y * scale + "px";
      const avatar = document.createElement("bdi");
      avatar.style.backgroundColor = thread.fill;
      avatar.textContent = thread.author.split(" ").filter(Boolean).slice(0, 2)
        .map(word => String.fromCodePoint(word.codePointAt(0))).join("").toUpperCase() || "?";
      pin.append(avatar);
    }
    pane.pinState = { comments, page, showResolved, scale, active, language: this.language, marks };
    marks.forEach(clip);
    marks.sort((a, b) => Number(b.members.length > 1) - Number(a.members.length > 1));
    pane.pins.replaceChildren(...marks.map(mark => mark.button));
    if (nextFocus && !nextFocus.inert) nextFocus.focus({ preventScroll: true });
    else if (focusId) this.focusCommentCanvas(pane.canvas);
  }
  renderRoomComments(room) {
    this.find(".room-comments .room-error").hidden = true;
    const showResolved = this.find(".room-show-resolved input");
    const threads = room.comments.filter(thread => thread.pageId === this.state.page &&
      (showResolved.checked || !thread.resolved));
    if (this.openPin) {
      const { index, thread } = this.openPin;
      const current = threads.find(item => item.id === thread.id);
      if (current && index === (this.state.activePane ?? 0)) this.renderPinThread(current);
      else {
        const menu = this.commentMenu;
        const focused = this.host.shadowRoot.activeElement;
        const moreFocused = focused === this.threadCard.querySelector('[data-action="more"]');
        const menuFocused = menu && this.find(".comment-menu").contains(focused);
        this.threadCard.hidePopover();
        if (moreFocused) this.focusCommentCanvas(this.activeCanvas());
        else if (menuFocused && this.commentMenu !== menu)
          this.focusCommentCanvas(menu.pane.section.isConnected ? menu.pane.canvas : this.activeCanvas());
      }
    }
    // A room seeded with existing comments can publish before another canvas paint.
    this.panes.forEach((pane, index) => {
      if (pane.section.isConnected) this.renderCommentPins(pane, index, room.comments);
    });
    const previous = room.replyTarget;
    room.replyTarget = threads.find(thread => thread.id === previous?.id);
    const list = this.find(".room-comments ol");
    const focused = this.host.shadowRoot.activeElement;
    // A page change or peer resolution can remove the target mid-keystroke.
    // Don't redirect typing or Enter into the new-comment composer.
    if (previous && !room.replyTarget && focused?.closest(".room-comments form"))
      list.focus({ preventScroll: true });
    this.renderRoomDraft(room);
    this.renderRoomList(room);
  }
  renderRoomList(room) {
    // Search and participation only narrow the list. A hidden result can still be the reply target or open pin.
    const search = this.find(".room-search");
    const onlyMine = this.find(".room-only-mine input").checked;
    const onlyPage = this.find(".room-only-page input").checked;
    const query = room.commentQuery ?? "";
    if (search.value !== query) search.value = query;
    const threads = listCommentThreads(room.comments, {
      query, showResolved: this.find(".room-show-resolved input").checked,
      onlyPage, pageId: this.state.page, onlyMine, author: room.name, sort: this.find(".room-sort").value,
    });
    this.find(".room-no-matches").textContent = (onlyPage || onlyMine || query.trim()) && !threads.length ? roomSearchLabels[this.language][1] : "";
    const list = this.find(".room-comments ol");
    const focused = this.host.shadowRoot.activeElement;
    const items = threads.map((thread, index) => {
      const item = document.createElement("li");
      const [name, body] = commentEntry(thread, "span");
      body.id = `room-comment-${index}`;
      const header = document.createElement("div");
      const action = (key, onclick) => {
        const button = document.createElement("button");
        button.type = "button";
        button.dataset.thread = thread.id;
        button.dataset.action = key;
        if (key !== "open") button.setAttribute("aria-describedby", body.id);
        button.onclick = onclick;
        header.append(button);
        return button;
      };
      const open = action("open", () => {
        const active = this.state.activePane ?? 0;
        void this.activateCommentMark(this.panes[active], active, this.state.page, { listedThread: thread });
      });
      open.disabled = !!this.presentation;
      if (!this.hideComments.checked) open.setAttribute("aria-haspopup", "dialog");
      open.setAttribute("aria-label", threadLabel(thread));
      const place = document.createElement("small");
      place.id = `room-place-${index}`;
      place.dir = "ltr";
      place.textContent = `#${thread.number} · ${thread.displayPageName ?? ""}`;
      open.setAttribute("aria-describedby", place.id);
      open.append(place, name, body);
      // Inline edits require the active visit. Other pages offer them on the opened card.
      if (thread.pageId === this.state.page) {
        const reply = action("reply", () => this.selectRoomReply(room, thread));
        reply.textContent = roomReplyLabels[this.language][0];
        const labels = thread.resolved ? roomReopenLabels : roomResolveLabels;
        const resolve = action("resolve", () => this.toggleRoomResolution(room, thread));
        resolve.textContent = labels[this.language][0];
      }
      item.append(header);
      appendReplies(item, thread);
      return item;
    });
    const focusedThread = list.contains(focused) ? focused.dataset.thread : undefined;
    list.tabIndex = items.length ? 0 : -1;
    list.replaceChildren(...items);
    if (focusedThread !== undefined) {
      const index = threads.findIndex(thread => thread.id === focusedThread);
      (items[index]?.querySelector(`[data-action="${focused.dataset.action}"]`) ?? list).focus({ preventScroll: true });
    }
  }
  roomViewport() {
    const pane = this.panes[this.state.activePane ?? 0];
    const { canvas, left, top, scale: zoom } = pane;
    if (!(zoom > 0)) return;
    return { x: (canvas.clientWidth / 2 - left) / zoom, y: (canvas.clientHeight / 2 - top) / zoom, zoom };
  }
  publishRoomViewport(force = false) {
    const tab = this.tabs.get(this.active);
    if (!tab?.room?.listener || !this.state) return;
    const viewport = this.roomViewport();
    if (!viewport) return;
    const { page: pageId, selection } = this.state;
    const key = JSON.stringify([pageId, viewport, selection]);
    if (force || tab.room.viewportKey !== key) {
      tab.room.viewportKey = key;
      this.sendRoom(tab, "roomSetViewport", { viewport, pageId, selection });
    }
  }
  renderRoomCursors(pane, index, peers) {
    const { cursors, selections, canvas } = pane;
    if (!peers?.length || !pane.section.isConnected || !pane.scale || this.state.tour ||
        this.presentation?.activePane === index || this.stagedSlide(index, true)) {
      if (cursors.firstChild) cursors.replaceChildren();
      if (selections.firstChild) selections.replaceChildren();
      return;
    }
    const { page, rows } = this.state.panePages?.[index] ?? this.state;
    const preview = this.panPreview(pane);
    const scale = preview?.zoom ?? pane.scale;
    const left = preview?.left ?? pane.left, top = preview?.top ?? pane.top;
    const width = canvas.clientWidth, height = canvas.clientHeight;
    cursors.style.height = selections.style.height = height + "px";
    // Keep pointer sizes in CSS pixels and reuse the labels during motion.
    let count = 0, borders = 0;
    for (const { presence } of peers) {
      const { cursor, pageId, name, color, selection } = presence;
      if (!cursor || pageId !== page) continue;
      const tint = color ? `rgb(${color.r * 255} ${color.g * 255} ${color.b * 255})` : "#1764c0";
      // The selected layer can still be visible when the pointer is offscreen.
      for (const id of new Set(selection)) {
        const row = roomLayerIndex(rows).get(id);
        if (!row) continue;
        let path = selections.children[borders++];
        if (!path) {
          path = document.createElementNS(selections.namespaceURI, "path");
          selections.append(path);
        }
        const axes = row.axes ? ` matrix(${row.axes.join(" ")})` : "";
        path.setAttribute("transform", `translate(${left} ${top}) scale(${scale}) translate(${row.x} ${row.y})${axes}`);
        path.setAttribute("d", `M0 0H${row.width}V${row.height}H0Z`);
        path.setAttribute("stroke", tint);
      }
      const x = left + cursor.x * scale, y = top + cursor.y * scale;
      if (x < 0 || x >= width || y < 0 || y >= height) continue;
      let mark = cursors.children[count++];
      if (!mark) {
        mark = document.createElement("div");
        mark.append(document.createElement("bdi"));
        cursors.append(mark);
      }
      const label = mark.firstChild;
      if (label.textContent !== name) label.textContent = name;
      mark.style.setProperty("--peer-color", tint);
      mark.style.transform = `translate(${x}px, ${y}px)`;
      label.style.transform = `translateX(min(0px, calc(${width - x - 10}px - 100%)))`;
      label.style.top = y + 30 > height ? "-18px" : "12px";
    }
    while (cursors.childElementCount > count) cursors.lastChild.remove();
    while (selections.childElementCount > borders) selections.lastChild.remove();
  }
  publishRoomCursor(pane, event, preview = this.panPreview(pane)) {
    const tab = this.tabs.get(this.active), room = tab?.room;
    if (!room?.listener || pane.canvas !== this.activeCanvas() || !(pane.scale > 0)) return;
    const scale = preview?.zoom ?? pane.scale;
    room.cursor = { pageId: this.state.page, point: event ? {
      x: (event.offsetX - (preview?.left ?? pane.left)) / scale,
      y: (event.offsetY - (preview?.top ?? pane.top)) / scale,
    } : null };
    if (room.cursorFrame) return;
    room.cursorFrame = requestAnimationFrame(() => {
      room.cursorFrame = null;
      if (!this.closed && tab.room === room && this.tabs.get(this.active) === tab &&
          room.cursor.pageId === this.state.page) this.sendRoom(tab, "roomSetCursor", room.cursor);
    });
  }
  attachAutomationPort(tabId, port, { origin = window.location.origin, allowedOrigins = [window.location.origin] } = {}) {
    const tab = this.tabs.get(tabId);
    if (this.closed || !tab?.worker || tab.state.tour) {
      port.close();
      return false;
    }
    if (!tab.automationListener) {
      tab.automationListener = ({ data }) => {
        if (data.automationClosed) return this.disposeAutomationWorker(tab);
        if (this.closed || this.tabs.get(tabId) !== tab) return;
        if (data.automationConsent) {
          const prompt = data.automationConsent;
          if (prompt.tabId !== tabId || prompt.docId !== tab.state.doc ||
              prompt.incarnation !== tab.state.incarnation || this.automationConsent ||
              document.querySelector("dialog[open]")) {
            tab.worker.postMessage({ automationConsentReply: { id: prompt.id, decision: { approved: false } } });
            return;
          }
          this.automationConsent = { tab, id: prompt.id };
          const label = value => "\u2068" + value.replace(/[\r\n\u0085\u2028\u2029]/g, " ")
            .replace(/[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, "") + "\u2069";
          this.events.emit("automationConsent", [
            "Client: " + label(prompt.clientName), "Origin: " + label(prompt.origin),
            "Tab: " + label(tab.filename) + " · " + label(tabId),
            "Document: " + label(prompt.docId), "Requested access: " + label(prompt.access),
          ].join("\n"));
        }
        if (data.automationConsentCancelled && this.automationConsent?.tab === tab &&
            this.automationConsent.id === data.automationConsentCancelled) this.dismissAutomationConsent();
        if (data.automationChanged) this.refreshAutomationTab(tabId, tab);
      };
      tab.worker.addEventListener("message", tab.automationListener);
    }
    tab.worker.postMessage({ automationAttach: { origin, tabId, allowedOrigins } }, [port]);
    return true;
  }
  syncChat() {
    const tab = this.tabs.get(this.active);
    if (!tab?.agent) return;
    const { panel, update } = tab.chat;
    if (!panel.isConnected) this.find("#design-heading").before(panel);
    update(tab.agent, tab.state.page, tab.state.revision, this.busy);
  }
  attachAgentPort(tabId, port) {
    const tab = this.tabs.get(tabId);
    if (this.closed || !tab?.worker || tab.state.tour) {
      port.close();
      return false;
    }
    if (!tab.agentListener) {
      tab.chat = createChatPanel((action, prompt, replyId) =>
        this.active === tabId && this.agentControl(tabId, action, prompt, replyId));
      tab.agentListener = ({ data }) => {
        // Automation shares the worker and disposes of it after both have closed.
        if (data.agentClosed && !tab.automationListener) return this.disposeAutomationWorker(tab);
        if (this.closed || this.tabs.get(tabId) !== tab) return;
        if (data.agentTool && crypto.randomUUID) {
          const { level, attributes } = data.agentTool;
          recordDiagnostic({ name: "tool.completed", category: "ai", level, attributes });
        }
        if (data.agentState) {
          // Snapshots repeat. Only record the transition out of streaming.
          if (crypto.randomUUID && diagnosticsState() === "on" &&
              tab.agent?.conversation.at(-1)?.state === "streaming") {
            // The worker exposes no finish reason. Keep provider and turn text private.
            const outcome = data.agentState.conversation.at(-1)?.state;
            if (outcome === "stopped") recordChatStopped();
            if (outcome === "completed") recordChatCompleted({ finishReason: null });
            if (outcome === "failed")
              recordChatFailed({ errorName: "AgentTurnError", errorCode: null, message: null, stack: null });
          }
          const repaint = tab.agent?.preview || data.agentState.preview;
          tab.agent = data.agentState;
          if (this.active === tabId) {
            this.syncChat();
            if (repaint) this.paint();
          }
        }
        if (data.agentChanged) this.refreshAutomationTab(tabId, tab);
      };
      tab.worker.addEventListener("message", tab.agentListener);
    }
    tab.worker.postMessage({ agentAttach: true }, [port]);
    return true;
  }
  agentControl(tabId, action, prompt, replyId) {
    const tab = this.tabs.get(tabId);
    if (this.closed || !tab?.agentListener) return false;
    tab.worker.postMessage({ agentControl: { action, prompt, replyId } });
    return true;
  }
  dismissAutomationConsent() {
    this.automationConsent = null;
    this.events.emit("automationConsent", "");
  }
  resolveAutomationConsent(choice) {
    const pending = this.automationConsent;
    if (!pending) return;
    this.automationConsent = null;
    const decision = choice === "read" ? { approved: true, access: "read" } : { approved: choice === "edit" };
    pending.tab.worker.postMessage({ automationConsentReply: { id: pending.id, decision } });
  }
  refreshAutomationTab(id, tab, viewportOnly = false) {
    // A spacing drag blocks refresh, and a pending preview can delay the
    // snapshot. Retire the old revision before a pointer release can use it.
    if (!viewportOnly && this.active === id && (this.drag?.canvasSpacing || this.canvasSpacingEditor))
      this.cancelMove();
    if (tab.automationRefresh) return;
    const refresh = async () => {
      tab.automationRefresh = null;
      if (this.closed || this.tabs.get(id) !== tab) return;
      if (this.busy || this.drag || this.resizing) {
        tab.automationRefresh = setTimeout(refresh, 50);
        return;
      }
      await this.run(async () => {
        const follow = tab.room?.followViewport;
        if (follow && this.active === id) {
          delete tab.room.followViewport;
          await this.applyOnce(null, { op: "roomViewport", ...follow, revision: this.state.revision });
          return;
        }
        const state = await this.ask(tab.worker, { op: "automationSnapshot", missingImages: tab.missingImages });
        delete tab.missingImages;
        let images, decodeError;
        try {
          images = await this.decode(state, true);
        } catch (error) {
          tab.missingImages = state.images.map(image => image.id);
          state.clearedImages.push(...tab.missingImages);
          images = new Map();
          decodeError = error;
        }
        if (this.closed || this.tabs.get(id) !== tab) {
          for (const { bitmap } of images.values()) bitmap.close();
          return;
        }
        for (const key of state.clearedImages) {
          tab.images.get(key)?.bitmap.close();
          tab.images.delete(key);
        }
        for (const [key, image] of images) {
          tab.images.get(key)?.bitmap.close();
          tab.images.set(key, image);
        }
        if (this.active === id) {
          this.update(state);
          if (this.showingRevision) this.showRevision();
        } else {
          if (tab.state.revision !== state.revision) tab.edited = Date.now();
          tab.state = state;
          this.trackDraft(id);
          this.previews.updated(id);
        }
        if (tab.closeAfterAutomationRefresh) {
          const { owner, fromMenu, middle } = tab.closeAfterAutomationRefresh;
          delete tab.closeAfterAutomationRefresh;
          if (owner === this.active) this.closeTab(id, fromMenu, middle);
        }
        if (decodeError) throw decodeError;
      }, false, true, true);
    };
    tab.automationRefresh = setTimeout(refresh, 0);
  }
  disposeAutomationWorker(tab) {
    clearTimeout(tab.automationCloseTimer);
    tab.worker.removeEventListener("message", tab.automationListener);
    tab.worker.removeEventListener("message", tab.agentListener);
    tab.worker.terminate();
  }
  async recoverDrafts() {
    for (const { id, name, bytes } of await this.drafts.recover()) {
      if (this.closed) return;
      this.updates?.requireCurrentEngine();
      const worker = new Worker(new URL("engine/worker.js", document.baseURI), { type: "module" });
      worker.transferAbort = new AbortController();
      const preparation = this.beginPreparation("recovery-restore", "decoding", worker);
      try {
        const state = await this.ask(worker, { op: "open", name, data: bytes.buffer, recovered: true }, preparation);
        if (preparation) preparation.phase = "preparing-render";
        const images = await this.decode(state);
        // Like a person's tab switch, this waits for the work on the active document.
        while (!this.closed && (this.busy || this.drag || this.resizing))
          await new Promise(resolve => setTimeout(resolve, 100));
        if (this.closed) {
          for (const { bitmap } of images.values()) bitmap.close();
          return worker.terminate();
        }
        const untitled = name.match(/^Untitled(?: (\d+))?\.(?:fig|jam)$/);
        if (untitled) this.untitled = Math.max(this.untitled, Number(untitled[1] ?? 1));
        this.tabs.set(id, { worker, filename: name, images, state });
        this.activate(id);
        this.trackDraft(id);
        preparation?.complete();
      } catch (error) {
        failOpenPreparation(preparation);
        // Keep an unreadable draft for a later build.
        worker.terminate();
        this.drafts.release(id);
        if (!this.closed) this.notice(new DocumentFailure("open", error), true);
      }
    }
  }
  trackDraft(id) {
    const tab = this.tabs.get(id);
    if (tab.state.tour) return;
    tab.draft ??= this.drafts.track(id, {
      state: () => ({ name: tab.filename, revision: tab.state.revision, dirty: tab.state.dirty }),
      snapshot: async () => (await this.ask(tab.worker, { op: "snapshot" })).data,
    });
    const pending = tab.draft.changed();
    this.updates?.defer(pending);
  }
  closeTab(id, fromMenu = false, middle = false, reload = false) {
    const tab = this.tabs.get(id);
    if (!tab) return;
    if (tab.automationRefresh) {
      tab.closeAfterAutomationRefresh = { owner: this.active, fromMenu, middle };
      return;
    }
    if (tab.state?.dirty) {
      this.pendingClose = { id, middle, reload, owner: this.active, revision: tab.state.revision };
      // Chromium can restore focus but leave the selection in the closed dialog.
      const input = document.activeElement;
      if (input?.id === "file-search") {
        this.pendingClose.search = { input, start: input.selectionStart, end: input.selectionEnd,
          direction: input.selectionDirection };
      }
      return this.events.emit(fromMenu ? "menuUnsaved" : "unsaved", tab.filename);
    }
    this.removeTab(id, middle);
  }
  async resolveClose(choice) {
    const pending = this.pendingClose;
    this.pendingClose = null;
    const tab = this.tabs.get(pending?.id);
    if (!tab?.state?.dirty || pending.owner !== this.active || pending.revision !== tab.state.revision) return;
    if (pending.search && (choice === "cancel" || pending.middle)) {
      const { input, start, end, direction } = pending.search;
      if (document.activeElement === input) input.setSelectionRange(start, end, direction);
    }
    if (choice === "cancel") return;
    if (choice === "discard") {
      this.removeTab(pending.id, pending.middle);
    } else if (choice === "save") {
      await this.run(async () => {
        await this.save(pending.id, pending.middle);
        if (!this.closed && this.active === pending.id && this.state.revision === pending.revision && !this.state.dirty)
          this.removeTab(pending.id);
      });
    }
    // Wait for removal of the old recovery copy before opening the new shell.
    if (pending.reload && await tab.discarded && !this.closed) this.updates.take();
  }
  removeTab(id, middle = false) {
    const keys = [...this.tabs.keys()];
    const index = keys.indexOf(id);
    const tab = this.tabs.get(id);
    tab.discarded = tab.draft?.discard().then(() => true, error => {
      this.notice(new DocumentFailure("write", error), true);
      return false;
    });
    this.updates?.defer(tab.discarded);
    this.release(tab);
    this.previews.removed(id);
    this.tabs.delete(id);
    // A middle click leaves focus where it was. Fall back if that control is going away.
    const focused = document.activeElement;
    const keep = middle && id !== this.active && focused && focused !== document.body &&
      !document.getElementById("workspace-tab-" + id)?.contains(focused);
    this.events.emit(keep ? "removedKeepingFocus" : "removed", id);
    if (id === this.active) this.activate(keys[index + 1] ?? keys[index - 1] ?? "");
  }
  async decode(state, retry = false) {
    const images = new Map();
    try {
      for (const { id, data, dx, dy, checks } of state.images) {
        const png = new Blob([data], { type: "image/png" });
        let bitmap;
        try {
          bitmap = await createImageBitmap(png);
        } catch (error) {
          if (!retry || this.closed || error.name !== "InvalidStateError") throw error;
          // The worker already committed the command. Retry only this PNG,
          // never the edit or an earlier image in the same batch.
          bitmap = await createImageBitmap(png);
        }
        images.get(id)?.bitmap.close();
        images.set(id, { bitmap, dx, dy, checks });
      }
      return images;
    } catch (error) {
      // The tab owns this batch only after every image decodes.
      for (const { bitmap } of images.values()) bitmap.close();
      throw error;
    }
  }
  clearNudge() {
    clearTimeout(this.nudgeTimer);
    this.nudgeGesture = null;
  }
  nudgeTargets() {
    return this.state.selection.filter(id => findLayer(this.state.rows, id)?.nudgable);
  }
  async applyNudge({ nudge, move }) {
    const { tab, pane, page, visit } = nudge;
    if (!this.state || this.active !== tab || (this.state.activePane ?? 0) !== pane ||
        this.state.page !== page || this.state.visit !== visit) return;
    const ids = this.nudgeTargets();
    if (ids.length === move.ids.length && ids.every((id, i) => id === move.ids[i]))
      await this.applyOnce(move);
  }
  async applyBrowsedVariableMetadata(tab, intent) {
    const variable = this.state?.browsedVariable;
    if (tab === this.active && variable?.id === intent.variableId && !variable.readOnly &&
        (intent.kind !== "variablePublishingVisibility" || variable.hiddenFromPublishing != null) &&
        (intent.kind !== "variableScope" || variable.scopeOptions.includes(intent.scope)) &&
        this.state.access === "edit") await this.applyOnce(intent);
  }
  async applyQueuedCss(tab, intent, cssReferences) {
    const variable = this.state?.browsedVariable;
    if (tab !== this.active || variable?.id !== intent.id || !variable.cssReferences ||
        variable.readOnly || this.state.access !== "edit" || !variable.modes.some(mode => mode.id === intent.modeId)) return;
    const cssSource = rebaseCssExpression(intent.value.cssSource, cssReferences, variable.cssReferences);
    if (cssSource !== undefined) await this.applyOnce({ ...intent, value: { cssSource } });
  }
  apply(intent, request, clearingGuide, draft) {
    if (intent?.kind !== "translateSelection" || !intent.gesture) this.clearNudge();
    return this.run(async () => {
      const before = this.state;
      try {
        await this.applyOnce(intent, request, { keepGuide: !!clearingGuide });
      } catch (error) {
        // A decode failure follows a committed edit. Only restore the
        // draft if the worker refused it before the projection changed.
        if (draft && !draft.detached && !this.closed && this.state === before && this.labelTarget() === draft.id)
          this.startLabelInput(draft.canvas, draft.id, { text: draft.text, axes: draft.axes, rects: [],
            direction: draft.direction, pathQuads: draft.pathQuads, plain: draft.plain, rich: draft.rich, startedFromText: draft.startedFromText }, intent.text);
        throw error;
      } finally {
        if (clearingGuide) this.clearingGuide = null;
      }
      // Rebase each committed axis on the last reply before running the queued command.
      while (this.pendingEdits.length && !this.closed) {
        const edit = this.pendingEdits.shift();
        const { id, history, fromPalette, move, position, selection, guide, tick, format, layout, gridTrackCount, alignment, variableValue, detachAlias, browseVariable, nudge } = edit;
        if (nudge) {
          await this.applyNudge(edit);
          continue;
        }
        if (edit.collectionEdit) {
          await this.applyOnce(edit.collectionEdit);
          continue;
        }
        if (edit.variableMetadata) {
          await this.applyBrowsedVariableMetadata(edit.tab, edit.variableMetadata);
          continue;
        }
        if (edit.variableRename || edit.variableRemove) {
          const intent = edit.variableRename ?? edit.variableRemove;
          if (this.state.variableCatalog.some(variable => variable.id === intent.variableId))
            await this.applyOnce(intent);
          continue;
        }
        if (edit.variableDuplicate) {
          const { variableId, copyName } = edit.variableDuplicate;
          const variable = this.state.variableCatalog.find(({ id }) => id === variableId);
          if (variable) await this.applyOnce(this.duplicateVariableIntent(variable, copyName));
          continue;
        }
        if (edit.variableReorder) {
          const intent = this.variableReorderIntent(edit.variableReorder);
          if (intent) await this.applyOnce(intent);
          continue;
        }
        if (browseVariable) {
          await this.applyOnce(null, { op: "browseVariable", id: browseVariable.id, revision: this.state.revision });
          continue;
        }
        if (variableValue) {
          if (edit.cssReferences) {
            await this.applyQueuedCss(edit.tab, variableValue, edit.cssReferences);
            continue;
          }
          const intent = detachAlias || edit.easingEdit
            ? this.variableValueIntent(variableValue.id, variableValue.modeId, edit.easingEdit)
            : variableValue;
          if (intent) await this.applyOnce(intent);
          continue;
        }
        if (alignment) {
          const intent = flexAlignmentIntent(this.selected(), alignment);
          if (intent) await this.applyOnce(intent);
          continue;
        }
        if (edit.limit) {
          // A preceding edit may have reflowed the frame since the menu opened.
          const row = this.selected();
          const intent = row?.id === id && sizeLimitIntent(row, edit.limit.field, edit.limit.action);
          if (intent) await this.applyOnce(intent);
          continue;
        }
        if (layout) {
          const row = findLayer(this.state.rows, layout.id);
          const fields = paddingPairs.get(layout.field) ?? [layout.field];
          if (gridTrackCount != null ? row?.[layout.field]?.length === gridTrackCount
            : fields.every(field => row?.[field] !== undefined) && fields.some(field => row[field] !== layout.value) &&
              (!sizingFields.includes(layout.field) || canSetLayoutSizing(row, layout.value)))
            await this.applyOnce(layout);
          continue;
        }
        if (format) {
          if (this.state.textTarget === format.id) await this.applyOnce(format);
          continue;
        }
        if (tick) {
          await this.applyOnce(tick);
          continue;
        }
        if (guide) {
          // A real history step may have reassigned the guide index.
          // An empty Undo leaves it valid for the following deletion.
          if (guide.revision === this.state.revision)
            await this.applyOnce(guide.intent, null, { visibility: guide.visibility });
          continue;
        }
        if (selection) {
          await this.applyOnce({ kind: "select", ids: selection });
          continue;
        }
        if (history) {
          if (this.state[history]) {
            if (fromPalette && !this.draft) this.activeCanvas().focus();
            await this.applyOnce({ kind: history });
          }
          continue;
        }
        if (position) {
          if (this.currentPosition(position.draft)) await this.applyOnce(position.intent);
        } else if (move) {
          if (this.state.selection.includes(id)) await this.applyOnce(move);
        }
      }
    // Nobody asked for the redraw after fonts arrive. Keep commands given meanwhile.
    }, !request || (request.op === "fonts" && !request.retry));
  }
  async applyOnce(intent, request, options) {
    // Room snapshots wait for pointer-up. Keep an absolute board drop at
    // the pointer, but record its Undo against the peer's latest position.
    const tab = this.tabs.get(this.active);
    if (intent?.groupDrop) {
      const { groupDrop, ...translation } = intent;
      intent = translation;
      if (tab !== groupDrop.tab || tab.room !== groupDrop.room) return;
      if (tab.automationRefresh) {
        const { doc, incarnation, page, pane, visit, selection, targets } = groupDrop;
        const current = () => !this.closed && this.tabs.get(this.active) === tab && tab.room === groupDrop.room &&
          this.state.doc === doc && this.state.incarnation === incarnation && this.state.documentKind === "board" &&
          this.state.page === page && this.state.visit === visit &&
          (this.state.activePane ?? 0) === pane && this.state.selection.length === selection.length &&
          this.state.selection.every((id, i) => id === selection[i]);
        if (!current() || !targets.length) return;
        await this.applyProjection(null, { op: "automationSnapshot" });
        if (!current()) return;
        const movable = selection.filter(id => this.state.rows.some(row => row.id === id &&
          !row.nested && !row.locked && !row.hidden && (!row.frame || row.movableFrame)));
        if (movable.length !== targets.length || !movable.every((id, i) => id === targets[i].id)) return;
        intent = { kind: "placeSelection", targets };
      }
    }
    if (intent?.kind === "move" && tab?.room && tab.automationRefresh && this.state.documentKind === "board" &&
        this.state.rows.some(row => row.id === intent.id) && this.selected()?.id === intent.id) {
      const { page, visit, activePane } = this.state;
      await this.applyProjection(null, { op: "automationSnapshot" });
      if (this.closed || this.tabs.get(this.active) !== tab || this.state.page !== page ||
          this.state.visit !== visit || this.state.activePane !== activePane || this.selected()?.id !== intent.id ||
          !this.state.rows.some(row => row.id === intent.id && !row.locked && !row.hidden)) return;
    }
    const pageSwitch = request?.op === "nextPage" || request?.op === "previousPage" ||
      (request?.op === "revealFind" && request.match.pageId !== this.state.page);
    const fontRetry = request?.op === "fonts" && request.retry;
    if (!pageSwitch && !fontRetry) return this.applyProjection(intent, request, options);
    const preparation = pageSwitch
      ? this.beginPreparation("page-switch", "populating-page", this.worker)
      : this.preparations.get(this.worker);
    try {
      const result = await this.applyProjection(intent, request, options, preparation);
      preparation?.complete();
      return result;
    } catch (error) {
      const code = preparation?.phase === "preparing-render" ? "render-failed" : "layout-failed";
      preparation?.fail(fontRetry ? "font-failed" : code);
      throw error;
    }
  }
  async applyProjection(intent, request, { keepGuide = false, visibility = this.tabs.get(this.active)?.guideVisibility ?? 0 } = {}, preparation) {
    if (intent?.kind === "paneCheck") {
      const { index, page, tab, tick } = intent;
      const current = () => !this.closed && this.active === tab &&
        (this.state.panePages?.[index] ?? this.state).page === page;
      if (!current()) return;
      if (index !== (this.state.activePane ?? 0)) {
        if (!this.state.paneSelections?.[index]) return;
        await this.applyOnce(null, { op: "focusPane", index, revision: this.state.revision });
      }
      if (!current() || index !== (this.state.activePane ?? 0) || this.state.page !== page ||
          !this.state.rows.some(row => row.id === tick.id)) return;
      this.activeCanvas().focus({ preventScroll: true });
      if (tick.start !== null) return this.applyOnce(tick);
      return;
    }
    const guideVisibility = visibility;
    if (this.state.selection.length && ["addPageGuide", "addFrameGuide"].includes(intent?.kind)) {
      await this.applyOnce({ kind: "select", ids: [] });
      if (this.closed) return;
    }
    const tab = this.tabs.get(this.active);
    const message = request ? { ...request, visit: this.state.visit } : {
      op: "apply",
      visit: this.state.visit,
      revision: this.state.revision,
      requestId: crypto.randomUUID(),
      intent,
    };
    if (tab.missingImages) message.missingImages = tab.missingImages;
    if (intent?.kind === "formatText" && intent.layer) this.activeFormat = intent;
    let reply;
    try {
      reply = await this.ask(this.worker, message, preparation);
    } catch (error) {
      if (intent?.kind === "variableCollectionModeRemove" && error.message === "last-mode-value") {
        this.notice((variableCollectionLabels[this.language] ?? variableCollectionLabels.en)[7], true);
        return;
      }
      if (intent?.kind !== "variableValue" || typeof intent.value?.formulaSource !== "string" ||
          !["invalid", "type", "cycle", "depth", "missing-value", "missing-variable", "non-finite", "formula", "read-only"]
            .includes(error.message)) throw error;
      this.notice((variableFormulaLabels[this.language] ?? variableFormulaLabels.en)[2], true);
      return;
    }
    if (request?.op === "transfer" && this.tabs.get(this.active) !== tab) return;
    if (request?.op === "transfer" && reply.deferredDocuments?.length) this.drops.push(...reply.deferredDocuments);
    const state = request?.op === "transfer" ? reply.state : reply;
    if (!state) return;
    if (preparation) preparation.phase = "preparing-render";
    const preview = this.styleCommitPreview?.intent === intent ? this.styleCommitPreview : null;
    delete tab.missingImages;
    let images, decodeError;
    try {
      images = await this.decode(state, true);
    } catch (error) {
      // The command has already committed. Keep revision and save state
      // current, and request fresh images on the next projection.
      tab.missingImages = state.images.map(image => image.id);
      state.clearedImages.push(...tab.missingImages);
      images = new Map();
      decodeError = error;
    }
    if (this.closed || (request?.op === "transfer" && this.tabs.get(this.active) !== tab)) {
      for (const { bitmap } of images.values()) bitmap.close();
      return;
    }
    for (const id of state.clearedImages) {
      if (decodeError && id === preview?.id) continue;
      this.images.get(id)?.bitmap.close();
      this.images.delete(id);
    }
    for (const [id, image] of images) {
      this.images.get(id)?.bitmap.close();
      this.images.set(id, image);
    }
    if (tab?.anchors && request) {
      if (request.op === "zoomPane") delete tab.anchors[request.index];
      if (["zoomSelection", "previousFrame", "nextFrame", "revealFind", "roomViewport"].includes(request.op))
        delete tab.anchors[state.activePane ?? 0];
      if (["splitRight", "splitDown", "closePane"].includes(request.op)) delete tab.anchors;
      else if (state.visit !== this.state.visit && ["nextPage", "previousPage"].includes(request.op))
        delete tab.anchors[this.state.activePane ?? 0];
    }
    if (["previousPage", "nextPage", "revealFind"].includes(request?.op)) this.cancelWheel();
    this.activeFormat = null;
    if (intent === this.pendingMove?.move) this.pendingMove = null;
    if (intent?.kind === "positionSelection") {
      if (this.drag?.position === intent) delete this.drag.position;
      if (this.pendingMove?.position === intent) delete this.pendingMove.position;
    }
    // A new or transferred guide is appended. A move within its owner
    // retains the same index, even if its coordinate did not change.
    // Hiding then showing guides while the worker is busy also clears selection.
    if (guideVisibility === (tab.guideVisibility ?? 0) && !tab.hideGuides &&
        ["addPageGuide", "addFrameGuide", "moveGuide"].includes(intent?.kind)) {
      const from = intent.kind === "moveGuide" ? intent.to : intent.id;
      const guides = from ? state.rows.find(row => row.id === from)?.guides : state.guides;
      const index = intent.kind === "moveGuide" && intent.from === from ? intent.index : guides.length - 1;
      tab.selectedGuide = { from, index, revision: state.revision };
    } else if (!keepGuide && (intent || !["zoomPane", "zoomSelection", "browseVariable"].includes(request?.op) || state.activePane !== this.state.activePane)) {
      delete tab.selectedGuide;
    }
    if (preview && preview === this.styleCommitPreview) {
      const label = preview.label;
      if (label?.ready && images.has(preview.id)) {
        label.raster?.bitmap.close();
        Object.assign(label, { ready: false, raster: null });
      }
      this.releaseStylePreview(false);
    }
    if (intent?.kind === "reparent" && state.revision !== this.state.revision)
      tab.collapsedLayers?.delete(intent.parentId);
    if (intent?.kind === "variableCollectionRemove" || intent?.kind === "variableRemove") {
      const live = new Set(state.variableCatalog.map(variable => variable.id));
      this.pendingEdits = this.pendingEdits.filter(({ collectionEdit, variableValue, variableRename, variableMetadata, variableDuplicate, variableRemove, variableReorder, browseVariable }) =>
        (intent.kind !== "variableCollectionRemove" || collectionEdit?.collectionId !== intent.collectionId) &&
        (!variableValue || live.has(variableValue.id)) &&
        (!variableRename || live.has(variableRename.variableId)) &&
        (!variableMetadata || live.has(variableMetadata.variableId)) &&
        (!variableDuplicate || live.has(variableDuplicate.variableId)) &&
        (!variableRemove || live.has(variableRemove.variableId)) &&
        (!variableReorder || this.variableReorderIntent(variableReorder, state)) &&
        (browseVariable?.id == null || live.has(browseVariable.id)));
    } else if (intent?.kind === "variableCollectionModeRemove") {
      const { collectionId, modeId } = intent;
      this.pendingEdits = this.pendingEdits.filter(({ collectionEdit, variableValue }) =>
        !(collectionEdit?.kind === "variableCollectionModeRename" &&
          collectionEdit.collectionId === collectionId && collectionEdit.modeId === modeId) &&
        variableValue?.modeId !== modeId);
    }
    const mark = state.findMark;
    delete state.findMark;
    const createdVariable = (intent?.kind === "variableAdd" || intent?.kind === "variableDuplicate") && state.browsedVariable;
    if (createdVariable) tab.variableQuery = "";
    if (intent?.kind === "variableAdd" && createdVariable) {
      this.variableGroupFilterPath = null;
      tab.variableTypeFilter = [];
    }
    if (intent?.kind === "variableMoveToGroup" && this.variableGroupFilterPath !== null)
      this.variableGroupFilterPath = intent.group || null;
    if (request?.op === "fonts") {
      this.slideFilmstripPreviews = null;
      this.releaseSlideStageRaster();
    }
    this.update(state);
    if (createdVariable) this.variableValueGroup.scrollIntoView({ block: "nearest" });
    if (state.pickedSlide) this.syncSlideNotesEditor(state.pickedSlide, intent?.kind !== "slideResize");
    else if (request?.op === "revealFind") {
      const { nodeId } = request.match;
      const staged = this.stagedSlide();
      const slide = state.deckSlideEditorRows?.find(slide => slide.id === nodeId ||
        (staged && slide.stage && findLayer([slide.stage], nodeId)));
      if (slide) this.syncSlideNotesEditor(slide.id);
    }
    if (decodeError) throw decodeError;
    return mark;
  }
  async save(id = this.active, middle = false) {
    const tab = this.tabs.get(id);
    const background = id !== this.active;
    // A language switch while the worker serializes must not rename this copy.
    const extension = /\.deck$/i.test(tab.filename) || tab.state.documentKind === "slides" ? ".deck"
      : tab.state.documentKind === "board" ? ".jam" : ".fig";
    const name = tab.filename.replace(workspaceFile, "") + savePanelLabels(this.language).suffix + extension;
    const { revision, data } = await this.ask(tab.worker, {
      op: "save",
      visit: tab.state.visit,
      revision: tab.state.revision,
    });
    let key;
    try {
      if (tab.state.dirty) {
        const draft = await tab.draft.flush();
        if (!draft.ok) throw draft.error ?? Error("Draft was not written");
      }
      key = await storeCopy(new File([data], name, { type: "application/octet-stream" }));
    } catch (error) {
      if (extension === ".fig") recordLocalFailure("save", "fig", error);
      throw new DocumentFailure("write", error);
    } finally {
      if (!this.closed) {
        const ack = await this.ask(tab.worker, { op: "ack", revision, written: key !== undefined });
        if (!background) this.update(ack);
        else tab.state = ack;
        this.trackDraft(id);
      }
    }
    if (this.closed) return;
    if (background) {
      if (tab.state.revision !== revision || tab.state.dirty) throw new DocumentFailure("write");
      this.removeTab(id, middle);
    } else {
      tab.saved = revision;
      this.host.dataset.saved = revision;
    }
    await this.changeRecent(key, "save");
    if (this.closed) return;
    if (!background) this.showSaved(revision);
    else if (this.state) this.showRevision();
    else this.notice("");
  }
  async changeRecent(key, action) {
    // Serialize read-modify-write across windows. Passive refreshes never publish stale orders.
    const update = () => this.shelf(key, action);
    try {
      await (navigator.locks ? navigator.locks.request(recentKey, update) : update());
    } catch (error) {
      throw new DocumentFailure(action === "save" ? "refresh" : "recent", error);
    }
  }
  async shelf(key, action) {
    const request = this.shelfRequest = Symbol();
    const select = this.find(".copies");
    const list = (await keys()).reverse();
    let order;
    try { order = JSON.parse(localStorage.getItem(recentKey)); } catch {}
    const available = new Set(list);
    const saved = Array.isArray(order) ? order.filter(id => available.has(id)) : list;
    const recentLimit = readLimit();
    const recent = [...new Set(saved)].slice(0, recentLimit);
    if (action) {
      const index = recent.indexOf(key);
      if (index >= 0) recent.splice(index, 1);
      if (action === "save" || (action === "promote" && index >= 0)) recent.unshift(key);
      recent.length = Math.min(recent.length, recentLimit);
      try { localStorage.setItem(recentKey, JSON.stringify(recent)); }
      catch { /* Copies remain downloadable when local storage is unavailable. */ }
    }
    const items = await Promise.all(recent.map(async key => ({ key, name: (await getCopy(key))?.name })));
    if (this.closed || this.shelfRequest !== request) return;
    if (this.displayedLimit !== recentLimit) {
      this.displayedLimit = recentLimit;
      this.events.emit("recentLimit", String(recentLimit));
    }
    this.recent = items.filter(item => item.name);
    this.events.emit("recents", this.recent.map(({ key, name }) =>
      key + "|" + name.replace(/[|\r\n]/g, " ") + "|").join("\n"));
    const preferred = action === "save" ? key : Number(select.value);
    select.replaceChildren(...list.map((k) => new Option(this.copyOption(k), k)));
    select.hidden = !list.length;
    if (available.has(preferred)) select.value = preferred;
    if (list.length) await this.link(false);
  }
  async link(refresh = true) {
    const select = this.find(".copies"),
      link = this.find(".download-copy");
    link.hidden = true;
    const key = select.value;
    const file = await getCopy(Number(key));
    if (this.closed || key !== select.value) return;
    if (!file) {
      if (refresh) await this.shelf().catch(() => {});
      throw new DocumentFailure("read");
    }
    if (this.url) URL.revokeObjectURL(this.url);
    link.href = this.url = URL.createObjectURL(file);
    link.download = file.name;
    this.labelCopyDownload();
    link.title = file.name;
    link.hidden = false;
  }
  labelCopyDownload() {
    const link = this.find(".download-copy");
    const format = link.download?.match(workspaceFile)?.[1].toUpperCase() ?? "FIG";
    link.textContent = this.copyText.download.replace("FIG", format);
  }
  showFontIssues() {
    const issues = this.state?.fontIssues ?? [];
    const focused = this.fonts.contains(this.fonts.getRootNode().activeElement);
    this.fonts.hidden = !issues.length;
    if (!issues.length) return void (focused && this.activeCanvas().focus());
    const text = fontNotice(this.language, issues);
    const heading = this.fonts.querySelector("p"), list = this.fonts.querySelector("ul");
    const [select, retry, toggle] = this.fonts.querySelectorAll("button");
    const open = this.tabs.get(this.active)?.fontsOpen === true;
    this.fonts.classList.toggle("warning", !text.saved);
    heading.setAttribute("role", text.saved ? "status" : "alert");
    // Setting the same text again would announce it after every edit.
    if (heading.textContent !== text.headline) heading.textContent = text.headline;
    select.textContent = text.select;
    retry.textContent = this.retryingFonts ? text.retrying : text.retry;
    retry.setAttribute("aria-disabled", this.retryingFonts === true);
    toggle.setAttribute("aria-label", open ? text.hide : text.show);
    toggle.setAttribute("aria-expanded", open);
    list.hidden = !open;
    list.replaceChildren(...(open ? text.rows : []).map(({ name, detail, hint, layers }) => {
      const row = document.createElement("li"), face = document.createElement("strong");
      const line = document.createElement("span"), count = document.createElement("small");
      face.dir = "auto";
      face.textContent = name;
      line.append(face, detail);
      line.title = hint;
      count.textContent = layers;
      row.dataset.testid = "font-status-issue";
      row.append(line, count);
      return row;
    }));
  }
  update(state) {
    if (this.closed) return;
    const sameDocument = this.state?.incarnation === state.incarnation;
    const selectionChanged = sameDocument && (this.state.selection.length !== state.selection.length ||
      state.selection.some((id, i) => id !== this.state.selection[i]));
    const changedPage = this.state?.page !== state.page || this.state?.visit !== state.visit ||
        this.state?.activePane !== state.activePane || !sameDocument;
    if (this.pathEdit && (changedPage || selectionChanged ||
        this.state.revision !== state.revision || state.openVectorPath?.id !== this.pathEdit)) this.cancelMove();
    if (changedPage) this.closePhotoPicker();
    if (changedPage || selectionChanged) this.clearNudge();
    if (this.drawTool && (this.state?.page !== state.page || this.state?.visit !== state.visit ||
        this.state?.activePane !== state.activePane ||
        ((this.penDraft || this.drag?.pencilDraft) && this.state?.revision !== state.revision))) this.cancelMove();
    const resize = this.drag?.resizeDraft;
    if (resize && (resize.page !== state.page || resize.visit !== state.visit ||
        resize.revision !== state.revision || this.state.activePane !== state.activePane ||
        state.selection.length !== 1 || state.selection[0] !== resize.row.id)) this.cancelMove();
    const reorder = this.drag?.reorderDraft;
    if (reorder && (reorder.page !== state.page || reorder.visit !== state.visit ||
        reorder.revision !== state.revision || this.state.activePane !== state.activePane ||
        state.selection.length !== 1 || state.selection[0] !== this.drag.id)) this.cancelMove();
    const spacing = this.drag?.canvasSpacing;
    if (spacing && (spacing.page !== state.page || spacing.visit !== state.visit ||
        spacing.revision !== state.revision || this.state.activePane !== state.activePane ||
        state.selection.length !== 1 || state.selection[0] !== spacing.row.id)) this.cancelMove();
    const spacingEditor = this.canvasSpacingEditor;
    if (spacingEditor && (!sameDocument || state.tour || spacingEditor.page !== state.page ||
        spacingEditor.visit !== state.visit || spacingEditor.revision !== state.revision ||
        this.state.activePane !== state.activePane || state.selection.length !== 1 ||
        state.selection[0] !== spacingEditor.row.id)) this.closeCanvasSpacingEditor();
    const limit = this.sizeLimitDraft;
    if (limit && (!sameDocument || state.tour || limit.visit !== state.visit || limit.revision !== state.revision ||
        this.state.activePane !== state.activePane || state.selection.length !== 1 ||
        state.selection[0] !== limit.id)) this.clearSizeLimitPreview();
    const tab = this.tabs.get(this.active);
    if (tab.state.revision !== state.revision) tab.edited = Date.now();
    if (tab.agent && (changedPage || tab.state.revision !== state.revision))
      this.agentControl(this.active, "snapshot");
    tab.state = state;
    this.trackDraft(this.active);
    this.previews.updated(this.active);
    if (this.hover?.spacingMark) this.panes[this.hover.index].canvas.style.cursor = "";
    this.hover = null;
    if (this.state?.page !== state.page || this.state?.revision !== state.revision ||
        this.state?.activePane !== state.activePane || this.state?.visit !== state.visit)
      this.hoverPoint = null;
    this.panes.forEach(releaseTiles);
    this.state = state;
    if (changedPage && tab.room) this.renderRoomComments(tab.room);
    const search = this.documentFind;
    if (search && search.context !== this.findContext(search.options.scope)) this.searchDocument();
    if (this.draft && !this.currentPosition(this.draft)) this.draft = null;
    this.syncModeTools();
    this.events.emit("boardMode", state.documentKind === "board");
    if (this.motionScrub && !this.currentMotion(this.motionScrub)) this.endMotionScrub(false);
    if (this.behaviourPreview && !this.currentBehaviour(this.behaviourPreview)) this.endBehaviourPreview(false);
    if (this.presentation && !this.currentPresentation(this.presentation)) this.endPresentation(false);
    this.syncMotionControl();
    this.syncBehaviourControl();
    this.syncPresentationControl();
    this.hangingChecklists = state.rows.filter(row => row.textBox && this.images.get(row.id)?.checks?.hanging);
    // The default 2D canvas presents scene images in sRGB even on a P3 display.
    this.gamut.hidden = this.gamutDismissed || state.colorSpace !== "display-p3";
    this.showFontIssues();
    state.images = [];
    const { revision, dirty, page, pageName, rows, selection, nodes } = state;
    Object.assign(this.host.dataset, {
      revision,
      page,
      nodes,
      dirty,
      selection: selection.join(","),
      children: rows.map((r) => r.id).join(","),
      undo: state.undo || "",
      redo: state.redo || "",
    });
    if (state.tour) this.events.emit("tourTab", this.filename + "  ·  " + pageName);
    else this.events.emit(dirty ? "dirtyTab" : "savedTab", this.filename);
    this.find(".shell").classList.toggle("tour", state.tour);
    this.find(".inspector").setAttribute("aria-labelledby", "design-heading");
    this.find("#page").textContent = pageName;
    this.layoutPanes();
    this.renderLayers(selectionChanged);
    if (!this.navigating) this.showRevision();
    this.inspect();
    this.paint();
    this.publishRoomViewport();
  }
  selectLayerRow(id, { metaKey, ctrlKey, shiftKey }) {
    if (this.suppressLayerClick || (this.busy && !this.editing)) return;
    const { rows, page, visit, activePane, selection } = this.state;
    const tab = this.tabs.get(this.active);
    const current = this.pendingEdits.findLast(edit => edit.selection)?.selection ?? selection;
    const additive = metaKey || ctrlKey;
    const anchor = tab.layerSelectionAnchor;
    const anchorId = anchor?.page === page && anchor.visit === visit && anchor.activePane === activePane
      ? anchor.id : current[0];
    let ids = [id];
    if (shiftKey) {
      const visible = layerTree(rows, page, tab.collapsedLayers).map(({ row }) => row.id);
      const from = visible.indexOf(anchorId), to = visible.indexOf(id);
      if (from >= 0 && to >= 0) {
        const range = visible.slice(Math.min(from, to), Math.max(from, to) + 1);
        ids = additive ? [...new Set([...current, ...range])] : range;
      } else {
        if (!anchorId && additive) ids = [...new Set([...current, id])];
        tab.layerSelectionAnchor = { id, page, visit, activePane };
      }
    } else {
      tab.layerSelectionAnchor = { id, page, visit, activePane };
      if (additive) {
        if (current.includes(id)) ids = current.filter(selected => selected !== id);
        else {
          const row = findLayer(rows, id);
          const related = new Set(row ? layerRows(row).map(child => child.id) : []);
          for (let parent = parentOf(rows, id); parent; parent = parentOf(rows, parent.id))
            related.add(parent.id);
          ids = [...current.filter(selected => !related.has(selected)), id];
        }
      }
    }
    if (this.editing) this.pendingEdits.push({ selection: ids });
    else this.apply({ kind: "select", ids });
  }
  renderLayers(revealSelection = false) {
    const { rows, page, selection } = this.state;
    const layers = this.find(".layers");
    const collapsed = this.tabs.get(this.active).collapsedLayers ??= new Set();
    if (revealSelection && selection.length && collapsed.size) {
      const reveal = row => {
        const children = row.parts ?? row.contents ?? [];
        let selectedBelow = false;
        for (const child of children) if (reveal(child)) selectedBelow = true;
        if (selectedBelow) collapsed.delete(row.id);
        return selectedBelow || selection.includes(row.id);
      };
      rows.forEach(reveal);
    }
    const tree = layerTree(rows, page, collapsed);
    const focused = layers.querySelector("button:focus");
    const focusedId = focused?.parentElement.firstElementChild.dataset.layer;
    const focusedDisclosure = focused?.classList.contains("layer-disclosure");
    // A blur can commit and redraw between pointerdown and click on
    // another layer. Keep its button mounted when the order is unchanged.
    if (tree.length !== layers.children.length ||
        tree.some(({ row }, i) => layers.children[i].firstElementChild.dataset.layer !== row.id)) {
      layers.replaceChildren(...tree.map(({ row: { id } }) => {
        const entry = document.createElement("div"), button = document.createElement("button");
        entry.className = "layer-row";
        button.type = "button";
        button.dataset.layer = id;
        button.onclick = event => this.selectLayerRow(id, event);
        entry.append(button);
        return entry;
      }));
    }
    tree.forEach(({ row, parentId, index, depth, hasChildren, collapsed: closed }, i) => {
      const entry = layers.children[i], button = entry.firstElementChild;
      button.classList.toggle("frame", !!row.frame);
      button.dataset.parent = parentId;
      button.dataset.index = String(index);
      button.dataset.depth = String(depth);
      if (depth > 0) entry.style.setProperty("--depth", String(depth));
      else entry.style.removeProperty("--depth");
      if (button.textContent !== row.name) button.textContent = row.name;
      button.setAttribute("aria-pressed", selection.includes(row.id));
      let disclosure = button.nextElementSibling;
      if (hasChildren) {
        if (!disclosure) {
          disclosure = document.createElement("button");
          disclosure.type = "button";
          disclosure.className = "layer-disclosure";
          disclosure.onclick = () => {
            disclosure.focus({ preventScroll: true });
            const current = this.tabs.get(this.active).collapsedLayers;
            if (!current.delete(row.id)) current.add(row.id);
            this.renderLayers();
          };
          entry.append(disclosure);
        }
        disclosure.setAttribute("aria-label", row.name);
        disclosure.setAttribute("aria-expanded", String(!closed));
      } else {
        disclosure?.remove();
      }
    });
    if (focused && !focused.isConnected) {
      const entry = layers.children[tree.findIndex(({ row }) => row.id === focusedId)];
      const button = entry?.firstElementChild;
      (focusedDisclosure && button?.nextElementSibling || button || this.activeCanvas()).focus({ preventScroll: true });
    }
  }
  armDrawTool(tool) {
    const { state } = this;
    if (this.closed || !state || state.tour || this.busy || this.drag || this.hand || this.zoomKey ||
        this.textSelection || !drawingTools.has(tool) || (state.toolProfile?.tools && !state.toolProfile.tools.includes(tool))) return;
    this.activeCanvas().focus();
    const leavingPathEdit = tool !== "PEN" && this.pathEdit;
    if (this.penDraft) this.cancelMove();
    else this.clearHover();
    if (tool !== "PEN") this.pathEdit = null;
    this.drawTool = tool;
    this.syncModeTools();
    if (leavingPathEdit) this.paint();
  }
  syncModeTools() {
    const toolbar = this.find(".mode-tools");
    const { state } = this;
    const mode = !state || state.tour ? "" : state.documentKind;
    const language = this.language ?? "en";
    const key = [mode, language, !!state?.specTarget].join("|");
    const [tools, shape, sticky, connector, section, text, spec, edit, cancel, apply] = boardWorkspaceLabels[language];
    if (toolbar.dataset.mode !== key) {
      toolbar.dataset.mode = key;
      toolbar.setAttribute("aria-label", tools);
      const names = { SHAPE_WITH_TEXT: shape, STICKY: sticky, CONNECTOR: connector, SECTION: section, TEXT: text, SPEC: spec };
      const button = (name, label, action) => {
        const element = document.createElement("button");
        element.type = "button";
        element.dataset.tool = name;
        element.textContent = label;
        element.onclick = action;
        return element;
      };
      toolbar.replaceChildren(...(mode === "board" ? boardTools : mode === "design" ? ["SPEC"] : [])
        .filter(tool => !state.toolProfile?.tools || state.toolProfile.tools.includes(tool))
        .map(tool => button(tool, names[tool], () => this.armDrawTool(tool))));
      if (mode === "design" && state.specTarget)
        toolbar.append(button("edit-spec", edit, () => this.editSpecSource()));
      toolbar.hidden = !toolbar.childElementCount;
      const form = this.find(".spec-source form");
      form.querySelector("h2").textContent = edit;
      form.querySelector("button[type=button]").textContent = cancel;
      form.querySelector("button[type=submit]").textContent = apply;
    }
    for (const button of toolbar.children) {
      if (drawingTools.has(button.dataset.tool))
        button.setAttribute("aria-pressed", String(this.drawTool === button.dataset.tool));
    }
  }
  editSpecSource() {
    const { state, worker } = this;
    const id = state?.specTarget;
    const dialog = this.find(".spec-source");
    if (!id || dialog.open) return;
    return this.run(async () => {
      const { page, revision, visit, activePane } = state;
      const { markdown } = await this.ask(worker, { op: "readSpec", id, revision, visit });
      if (this.closed || this.state !== state || this.worker !== worker) return;
      const form = dialog.querySelector("form"), input = form.querySelector("textarea");
      const error = form.querySelector("[role=alert]");
      const cancel = form.querySelector("button[type=button]"), submit = form.querySelector("button[type=submit]");
      const close = () => dialog.close();
      cancel.onclick = close;
      input.value = markdown;
      error.hidden = true;
      form.onsubmit = event => {
        event.preventDefault();
        if (this.busy) return;
        const current = this.state;
        if (this.worker !== worker || current?.page !== page || current.visit !== visit ||
            current.revision !== revision || current.activePane !== activePane || current.specTarget !== id) return close();
        if (input.value === markdown) return close();
        return this.run(async () => {
          cancel.disabled = submit.disabled = input.readOnly = true;
          try {
            await this.applyOnce({ kind: "specSetMarkdown", id, markdown: input.value });
            close();
          } catch (failure) {
            if (this.state !== current) close();
            else {
              error.textContent = failure.message;
              error.hidden = false;
              input.focus();
            }
          } finally {
            cancel.disabled = submit.disabled = input.readOnly = false;
          }
        });
      };
      dialog.oncancel = event => { if (this.busy) event.preventDefault(); };
      dialog.onkeydown = event => {
        if (!event.isComposing && event.key.toLowerCase() === "k" && event.ctrlKey !== event.metaKey &&
            !event.altKey && !event.shiftKey) {
          event.preventDefault();
          event.stopPropagation();
        }
      };
      dialog.showModal();
      input.focus();
    });
  }
  // Path lettering has a separate input target without a typography inspector.
  labelTarget() {
    if (this.state?.textTarget) return this.state.textTarget;
    const row = this.selected();
    return row?.pathInput ? row.id : undefined;
  }
  selected() {
    if (this.state?.selection.length !== 1) return;
    const id = this.state.selection[0];
    const slide = this.stagedSlide();
    if (!slide) return findLayer(this.state.rows, id);
    const item = findLayer([slide], id);
    if (item) return findLayer(this.state.rows, id) ?? item;
  }
  currentPosition(draft) {
    const state = this.state;
    return draft && state && draft.tab === this.active && draft.page === state.page &&
      draft.visit === state.visit && draft.activePane === state.activePane &&
      draft.ids.length === state.selection.length && draft.ids.every((id, i) => id === state.selection[i]);
  }
  positionEdit(field) {
    const draft = this.draft;
    if (!field || draft?.field !== field || !this.currentPosition(draft)) return;
    const value = field.valueAsNumber;
    if (!draft.changed || !Number.isFinite(value) || (draft.ids.length === 1 && value === draft.start)) return;
    return { draft, intent: { kind: "positionSelection", ids: draft.ids, axis: draft.axis, value } };
  }
  publishHistory(draft = false) {
    if (!this.state || this.closed) return;
    const { undo, redo } = this.state;
    const value = this.state.tour ? "tour" : draft ? "undo" : undo ? (redo ? "both" : "undo") : (redo ? "redo" : "none");
    for (const button of this.mobileHistory)
      button.setAttribute("aria-disabled", String(value !== "both" && value !== button.dataset.action));
    this.events.emit("webHistory", value);
    this.events.emit("hasSelection", this.state.selection.length > 0);
    this.events.emit("hasLayers", this.state.rows.length > 0);
    this.events.emit("componentCommands", this.state.componentCommands?.join("|") ?? "");
  }
  updateSelectionName(row = this.selected()) {
    this.find("#name").textContent = this.state?.selection.length > 1
      ? this.state.rows.flatMap(layerRows)
        .filter(item => this.state.selection.includes(item.id)).map(item => item.name).join(", ")
      : row?.name ?? this.panelText.noSelection;
  }
  positionArea(s, b) {
    this.areaPoint = { s, b };
    const thumb = this.area.firstElementChild;
    thumb.style.left = s + "%";
    thumb.style.top = (100 - b) + "%";
    const [, , , , , , saturation, brightness] = pickerLabels[this.language];
    this.area.setAttribute("aria-label", saturation + ", " + brightness);
    this.area.setAttribute("aria-valuenow", Math.round(s));
    this.area.setAttribute("aria-valuetext", saturation + " " + Math.round(s) + "%, " + brightness + " " + Math.round(b) + "%");
  }
  placePicker() {
    const picker = this.picker, trigger = this.paintTrigger;
    const box = trigger.getBoundingClientRect();
    const x = getComputedStyle(trigger).direction === "rtl" ? box.right + 8 : box.left - picker.offsetWidth - 8;
    picker.style.left = Math.max(4, Math.min(innerWidth - picker.offsetWidth - 4, x)) + "px";
    picker.style.top = Math.max(4, Math.min(innerHeight - picker.offsetHeight - 4, box.top)) + "px";
  }
  syncTracks(color, model, labels, preview) {
    const format = this.paintFormat.value;
    this.paintTracks.hidden = format === "rgb";
    if (this.paintTracks.hidden || !color) return;
    const [, , , , , , saturation, brightness, lightness, hslHint, hsbHint] = labels;
    this.paintTracks.lastElementChild.textContent = format === "hsl" ? hslHint : hsbHint;
    const hex = sliderHex(paintChannels(color, "rgb"));
    this.modelSliders.forEach((slider, i) => {
      const axis = format[i + 1];
      const draft = this.styleDraft?.track;
      const previous = slider.edit?.model;
      let native = model;
      if (draft?.slider === slider) native = draft.model;
      else if (previous && !preview) {
        // Match Reka ColorSliderRoot: keep the whole model through an
        // RGB round trip, but only this axis for drift below 2% of range.
        if (sliderHex(previous) === hex) native = previous;
        else if (Math.abs(previous[axis] - model[axis]) < 2)
          native = { ...model, [axis]: previous[axis] };
      }
      if (!preview) slider.edit = { slider, model: native };
      const channel = axis === "s" ? "saturation" : axis === "l" ? "lightness" : "brightness";
      slider.dataset.axis = axis;
      slider.dataset.testId = "color-slider-" + format + "-" + axis;
      slider.previousElementSibling.textContent = axis === "s" ? saturation : axis === "l" ? lightness : brightness;
      if (this.styleDraft?.field !== slider) slider.value = native[axis];
      if (this.state.colorSpace === "display-p3") {
        // Reka shows HSB saturation along a constant half-lightness track.
        // The profile override uses the external paint, even when the
        // slider remembers a hue that RGB cannot represent.
        const base = axis === "s" && format === "hsb" ? { ...paintChannels(color, "hsl"), l: 50 } : model;
        const steps = axis === "l" ? [0, 50, 100] : [0, 100];
        slider.style.background = pickerGradient(steps.map(value => {
          const rgb = convertToRgb({ ...base, [axis]: value, alpha: 1 });
          return rgba255ToColor(rgb.r, rgb.g, rgb.b, 1);
        }));
      } else slider.style.background = getSliderGradient(native, channel, format);
    });
  }
  syncChannels(color, preview) {
    const format = this.paintFormat.value;
    const values = preview ?? (color && paintChannels(color, format));
    this.syncTracks(color, values, pickerLabels[this.language], !!preview);
    const [, red, green, blue, alpha, hue, saturation, brightness, lightness] = pickerLabels[this.language];
    const names = format === "rgb" ? [red, green, blue, alpha]
      : [hue, saturation, format === "hsl" ? lightness : brightness, alpha];
    this.channels.forEach((field, i) => {
      const key = i === 3 ? "a" : format[i];
      field.dataset.channel = key;
      field.parentNode.firstChild.data = i === 3 ? "%" : key.toUpperCase();
      field.setAttribute("aria-label", names[i]);
      if (color && this.styleDraft?.field !== field)
        field.value = Math.round(i === 3 ? color.a * 100 : values[key]);
    });
  }
  syncPickerProfile(color) {
    this.alpha.style.setProperty("--paint", "#" + colorToHexRaw(color));
    const wide = this.state.colorSpace === "display-p3";
    const pixels = this.area.lastElementChild;
    pixels.hidden = !wide;
    if (!wide) {
      this.hue.style.backgroundImage = "";
      this.alpha.style.removeProperty("--fade");
    } else if (this.picker.matches(":popover-open")) {
      drawPickerArea(pixels, this.areaHue ?? 0);
      if (!this.hue.style.backgroundImage)
        this.hue.style.backgroundImage = pickerGradient([0, 60, 120, 180, 240, 300, 360].map(h =>
          paintWithHue({ r: 1, g: 0, b: 0, a: 1 }, h)));
      this.alpha.style.setProperty("--fade", pickerGradient([{ ...color, a: 0 }, { ...color, a: 1 }]));
    }
  }
  syncArea(color, origin = this) {
    const { h, s, b } = paintHSB(color);
    this.areaHue = s > 0 && b > 0 ? h : origin.areaHue;
    this.area.style.setProperty("--hue", String(this.areaHue ?? 0));
    const hex = colorToHexRaw(color);
    const point = origin !== this || this.areaHex === hex ? origin.areaPoint : null;
    this.areaHex = hex;
    const keep = (old, value) => Math.round(old) === Math.round(value) ? old : Math.round(value);
    // An area edit through black retains saturation that RGB cannot represent.
    this.positionArea(point && b === 0 ? point.s : keep(point?.s, s), keep(point?.b, b));
  }
  syncPaintControls(color, preview, origin) {
    const field = this.styleDraft?.field;
    if (color && field !== this.area) this.syncArea(color, origin);
    if (color && field !== this.hue) {
      const hue = preview && preview.space !== "rgb" ? preview.h : paintHSB(color).h;
      if (hue !== 0 || this.hue.valueAsNumber !== 360) this.hue.value = hue;
    }
    if (color && field !== this.alpha) {
      this.alpha.value = color.a * 100;
      this.syncPickerProfile(color);
    }
    this.syncChannels(color, preview);
    const hex = color && colorToHexRaw(color);
    const swatch = this.colorGroup.querySelector("i");
    swatch.hidden = !color;
    swatch.style.backgroundColor = !color ? "" : this.state.colorSpace === "display-p3" ? pickerCSS({ ...color, a: 1 }) : "#" + hex;
    swatch.style.opacity = color?.a ?? 1;
    if (field !== this.colorHex) this.colorHex.value = hex || "";
  }
  get inspectorInputs() {
    return [...this.fields, this.layoutMode, ...this.sizingMenus, ...this.limitMenus, ...this.layoutFields.map(entry => entry.input), ...this.gridTracks.querySelectorAll("input, select"), this.linkInput, ...this.typography, ...this.vectorCaps, this.vectorVertex, this.vectorRadius,
      this.variableSearch, this.variableName, this.variableCssName, this.variableDescription, this.variableGroupName, this.slideNotesPicker, this.slideNotesField,
      ...this.variableCollectionGroup.querySelectorAll("input"),
      // A checkbox commits as it is clicked.
      ...this.variableValueGroup.querySelectorAll("input:not([type=checkbox]), textarea")];
  }
  alignmentTabStop(group, button = group.querySelector('[aria-pressed="true"]') ?? group.firstElementChild) {
    for (const choice of group.children) choice.tabIndex = choice === button ? 0 : -1;
  }
  inspectTypography() {
    const state = this.state;
    const label = this.textSelection;
    const style = label?.caseStyle ?? state;
    this.axisGroup.hidden = this.textLengths.hidden = this.fontFace.parentElement.parentElement.hidden = this.features.hidden = this.paragraphLengths.hidden = this.lists.hidden = this.truncation.hidden = this.boxOptions.hidden = this.alignment.hidden = this.caseGroup.hidden = this.decorations.hidden = !state?.textTarget || !!label?.linking;
    const disabled = (this.busy && !this.editing) || this.caseGroup.hidden || !!label &&
      (!this.canFormatLabel(label) || !!label.preedit || !!label.point);
    const blocked = control => disabled && !(this.retainingLabel && control === this.formatDestination && label?.formats);
    for (const control of this.typography) control.disabled = blocked(control);
    this.underlineOptions.hidden = this.caseGroup.hidden || style.textDecoration !== "UNDERLINE";
    this.colorGroup.hidden = this.caseGroup.hidden || !["UNDERLINE", "STRIKETHROUGH"].includes(style.textDecoration);
    if (this.colorGroup.hidden && this.picker.matches(":popover-open")) this.picker.hidePopover();
    if (this.caseGroup.hidden) return;
    const pending = (toggle, tag) => {
      const matches = format => format?.toggle === toggle && format.id === state.textTarget &&
        (!tag || format.input?.tag === tag);
      const last = this.pendingEdits.findLast(edit => matches(edit.format))?.format;
      return last ? last.input : matches(this.activeFormat) ? this.activeFormat.input : undefined;
    };
    const family = pending("fontFamily") ?? style.fontFamily;
    const families = [...new Set([...(state.fontFamilies ?? []), family].filter(Boolean))];
    for (const [menu, names, value] of [
      [this.fontFamily, families, family],
      [this.fontFace, style.faceNames ?? [], pending("fontFace") ?? style.faceName],
    ]) {
      const signature = JSON.stringify(names);
      if (menu.dataset.faces !== signature) {
        menu.replaceChildren(...names.map(name => new Option(name, name)));
        menu.dataset.faces = signature;
      }
      menu.value = value;
      menu.title = menu.value;
    }
    const axes = style.fontAxes ?? [];
    this.axisGroup.hidden = !axes.length;
    const signature = JSON.stringify(axes.map(({ tag, min, max }) => [tag, min, max]));
    if (this.axisGroup.dataset.axes !== signature) {
      this.buildAxes(axes);
      this.axisGroup.dataset.axes = signature;
    }
    const axisNames = axisLabels[this.language];
    const [, , auto, , fixed] = textLengthLabels[this.language];
    const optical = pending("fontAxis", "opsz")?.value;
    const automatic = optical === undefined ? style.opticalSizeAuto : optical === "AUTO";
    if (this.axisMode) {
      this.axisMode.previousElementSibling.textContent = axisNames.mode;
      this.axisMode.replaceChildren(new Option(auto, "AUTO"), new Option(fixed, "FIXED"));
      this.axisMode.value = automatic ? "AUTO" : "FIXED";
      this.axisMode.disabled = blocked(this.axisMode);
    }
    axes.forEach(({ tag, name, value }, index) => {
      const field = this.axisFields[index];
      const queued = pending("fontAxis", tag)?.value;
      field.lengthValue = typeof queued === "number" ? queued : value;
      field.previousElementSibling.textContent = tag !== "mode" && Object.hasOwn(axisNames, tag) ? axisNames[tag] : name || tag;
      field.disabled = blocked(field);
      if (this.styleDraft?.field !== field)
        field.value = tag === "opsz" && automatic ? auto : String(normalizeNumberValue(field.lengthValue));
    });
    const [colorLabel, inherited, add, remove] = decorationColorLabels[this.language];
    const range = label?.pendingPaint;
    const queuedPaint = range && range.start === label.input.selectionStart && range.end === label.input.selectionEnd &&
      range.value === label.input.value ? range.input : pending("decorationColor");
    // The worker resolves TEXT from the first shown character. Until
    // then allow a second toggle but don't edit an unknown RGB value.
    const color = this.shownPaint = queuedPaint === undefined ? style.decorationColor : queuedPaint === "TEXT" ? null : queuedPaint;
    this.customPaint = queuedPaint === "TEXT" || !!color;
    if (!color && this.picker.matches(":popover-open")) this.picker.hidePopover();
    const [edit, ...names] = pickerLabels[this.language];
    this.hue.setAttribute("aria-label", names[4]);
    this.alpha.setAttribute("aria-label", names[3]);
    this.eyedropper.title = names[10];
    this.eyedropper.setAttribute("aria-label", names[10]);
    this.picker.querySelector("strong").textContent = edit;
    this.picker.setAttribute("aria-label", edit);
    this.paintTrigger.setAttribute("aria-label", edit);
    this.paintTrigger.hidden = !color;
    this.syncPaintControls(color);
    this.colorGroup.firstElementChild.textContent = colorLabel;
    this.paintTrigger.nextElementSibling.textContent = this.customPaint ? "…" : inherited;
    this.paintTrigger.nextElementSibling.hidden = !!color;
    this.colorHex.hidden = !color;
    this.colorHex.setAttribute("aria-label", colorLabel);
    this.colorToggle.textContent = this.customPaint ? "−" : "+";
    this.colorToggle.title = this.customPaint ? remove : add;
    this.colorToggle.setAttribute("aria-label", this.colorToggle.title);
    for (const button of this.faceButtons)
      button.setAttribute("aria-pressed", String(style[button.value.toLowerCase()]));
    for (const button of this.decorationButtons)
      button.setAttribute("aria-pressed", String(style.textDecoration === button.value));
    for (const menu of this.boxMenus) {
      const key = menu.dataset.property;
      menu.value = pending(key) ?? style[key];
      menu.title = menu.selectedOptions[0]?.text ?? "";
    }
    this.boxMenus[3].parentElement.hidden = !style.textAutoResize;
    this.maxLines.parentElement.hidden = this.boxMenus[2].value !== "ENDING";
    this.maxLines.lengthValue = pending("maxLines") ?? style.maxLines;
    if (this.styleDraft?.field !== this.maxLines) this.maxLines.value = String(this.maxLines.lengthValue ?? 1);
    this.heightMode.value = pending("lineHeightMode") ?? style.lineHeightMode;
    for (const field of [this.fontSize, ...this.textLengthInputs, ...this.spacingInputs]) {
      const key = field.dataset.property;
      field.lengthValue = pending(key) ?? style[key];
      if (this.textLengthInputs.includes(field)) {
        const length = field.lengthValue;
        field.automatic = key === "lineHeight" && !length;
        field.lengthUnit = length?.unit ?? "PIXELS";
        field.lengthValue = length?.value ?? (field.automatic ? Math.round((style.fontSize || 14) * 1.2) : 0);
      }
      if (key === "fontSize" || field.lengthUnit) {
        const binding = pending(key) == null ? style[key === "fontSize" ? "sizeBinding" : key + "Binding"] : "unbound";
        field.dataset.binding = binding;
        field.placeholder = binding === "mixed" ? spacingLabels[this.language][3] : "";
        if (binding === "unresolved") {
          field.disabled = true;
          field.value = "—";
          continue;
        }
      }
      if (key === "listSpacing" && (pending("listType") ?? style.listType) === "NONE") field.disabled = true;
      if (this.styleDraft?.field !== field)
        field.value = field.dataset.binding === "mixed" || field.lengthValue == null ? "" : field.automatic ? textLengthLabels[this.language][2] :
          String(normalizeNumberValue(field.lengthValue)) + (field.lengthUnit ? field.lengthUnit === "PERCENT" ? "%" : "px" : "");
    }
    this.hangingList.setAttribute("aria-pressed", String(pending("hangingList") ?? style.hangingList));
    for (const button of [...this.alignButtons, ...this.listButtons]) {
      const key = button.parentElement.dataset.property;
      button.setAttribute("aria-pressed", String((pending(key) ?? style[key]) === button.value));
    }
    const focused = this.host.shadowRoot.activeElement;
    for (const group of this.alignment.children)
      this.alignmentTabStop(group, group.contains(focused) ? focused : undefined);
    this.caseSelect.value = pending("case") ?? style.textCase;
    this.underlineStyle.value = pending("decorationStyle") ?? style.textDecorationStyle;
    for (const mode of this.lengthModes) {
      const key = mode.dataset.property;
      const queued = pending(key);
      const value = queued === undefined ? style[key] : queued;
      mode.value = value == null ? "AUTO" : "FIXED";
      const field = mode.previousElementSibling.querySelector("input");
      field.lengthValue = value;
      if (this.styleDraft?.field !== field)
        field.value = value == null ? mode.options[0].text : normalizeNumberValue(value) + " px";
    }
    for (const menu of this.figureMenus) {
      const key = menu.dataset.property;
      const values = style[key + "s"];
      menu.parentElement.hidden = !values.length;
      if (menu.options.length !== values.length || values.some((value, i) => menu.options[i].value !== value))
        menu.replaceChildren(...values.map(value => new Option(figureLabels[this.language][value], value)));
      menu.value = pending(key) ?? style[key] ?? "";
    }
    for (const button of this.featureButtons) {
      const tag = button.dataset.feature;
      button.setAttribute("aria-checked", String(pending(tag) ?? style.commonFeatures[tag]));
    }
    const labels = setLabels[this.language];
    this.moreFeatures.textContent = labels[0];
    const details = detailLabels[this.language];
    this.moreFeatures.hidden = !this.namedGroups.some(group => style[group.dataset.section].length);
    this.namedGroups.forEach(group => {
      const key = group.dataset.section;
      const choices = style[key];
      group.hidden = !choices.length || this.moreFeatures.getAttribute("aria-expanded") !== "true";
      if (group.hidden) return;
      const title = details[key] ?? labels[key === "stylisticSets" ? 1 : 3];
      group.setAttribute("aria-label", title);
      const tags = choices.map(item => item.tag).join(" ");
      if (group.dataset.tags !== tags) {
        this.typography = this.typography.filter(control => !group.contains(control));
        group.replaceChildren(document.createElement("strong"), ...choices.map(item => this.namedButton(item.tag)));
        group.dataset.tags = tags;
      }
      group.firstChild.textContent = title;
      choices.forEach(({ tag, name, enabled }, j) => {
        const button = group.children[j + 1];
        const numbered = key === "stylisticSets" ? labels[2] : key === "characterVariants" ? labels[4] : null;
        button.textContent = name || details[tag] || numbered?.replace("{number}", String(Number(tag.slice(2)))) || tag.toLowerCase();
        button.disabled = disabled;
        button.setAttribute("aria-checked", String(pending(tag) ?? enabled));
      });
    });
    this.skipInk.setAttribute("aria-checked", String(pending("decorationSkipInk") ?? style.textDecorationSkipInk));
    for (const option of this.caseSelect.options) {
      option.disabled = (option.value === "SMALL_CAPS" && !style.smallCaps) ||
        (option.value === "SMALL_CAPS_FORCED" && !style.forcedSmallCaps);
    }
  }
  inspectLink() {
    this.inspectTypography();
    const editing = this.textSelection?.linking;
    const link = this.textSelection ? editing?.current : this.state?.textLink;
    if (editing?.typed && link?.type !== "NODE") return;
    this.linkGroup.hidden = !this.state?.textTarget || (!!this.textSelection && !editing);
    this.linkInput.disabled = (this.busy && !this.editing && !editing) || link?.type === "NODE";
    const draft = this.linkDraft;
    if (!this.linkGroup.hidden && !editing && draft && draft.tab === this.active &&
        draft.id === this.state.textTarget && draft.value === link?.value) return;
    this.linkDraft = null;
    this.linkInput.value = link?.value ?? "";
    this.linkInput.removeAttribute("aria-invalid");
    this.unlink.hidden = !link;
    this.unlink.disabled = this.busy;
  }
  endRangeLink({ cancel, blur, remove, keepEditing } = {}) {
    const label = this.textSelection;
    const current = label.linking.current;
    const input = remove ? "" : this.linkInput.value;
    const change = !cancel && (remove || current?.type !== "NODE" && input !== (current?.value ?? ""));
    const valid = !change || this.validLink(input);
    if (!valid && !blur) return;
    delete label.linking;
    if (!blur) label.input.focus({ preventScroll: true });
    this.inspectLink();
    const commit = change && valid ? this.formatLabel(label, "link", undefined, input) : undefined;
    if (blur && !keepEditing) this.finishLabelInput();
    return commit;
  }
  validLink(input) {
    if (input.isWellFormed() && !input.includes("\0") && linkFromInput(input) !== undefined) return true;
    this.linkInput.setAttribute("aria-invalid", "true");
    return false;
  }
  commitLink(remove = false) {
    if (this.textSelection?.linking) return this.endRangeLink({ remove });
    const id = this.state?.textTarget, current = this.state?.textLink;
    if (!id || (this.busy && !this.editing) || this.linkGroup.hidden || (!remove && current?.type === "NODE")) return;
    const input = remove ? "" : this.linkInput.value;
    if (!this.validLink(input)) return;
    this.linkDraft = null;
    if (!remove && input === (current?.value ?? "")) return this.inspectLink();
    const link = { kind: "formatText", id, toggle: "link", start: 0, end: 0, input };
    if (this.editing) this.pendingEdits.push({ format: link });
    else this.apply(link);
  }
  clearSizeLimitPreview(repaint = false) {
    const preview = this.sizeLimitDraft?.preview;
    this.sizeLimitDraft = null;
    preview?.raster?.bitmap.close();
    if (repaint && preview) {
      this.clearHover();
      this.paint();
    }
  }
  async previewSizeLimit({ id, field, value }) {
    const { revision, visit } = this.state;
    const draft = this.sizeLimitDraft ??= { id, revision, visit };
    draft.value = value;
    // Coalesce typing while the worker renders. A blur or cancellation retires this draft.
    if (draft.drawing) return;
    draft.drawing = true;
    while (this.sizeLimitDraft === draft && draft.preview?.value !== draft.value) {
      const sample = draft.value;
      const current = () => this.sizeLimitDraft === draft && draft.value === sample;
      try {
        const result = await this.ask(this.worker, { op: "draftSizeLimit", id, field, revision, visit, value: sample });
        if (!current()) continue;
        const raster = (await this.decode(result)).get(id);
        if (!current()) {
          raster?.bitmap.close();
          continue;
        }
        const row = sizeLimitPreviewRow(this.selected(), result.previewBoxes);
        draft.preview?.raster?.bitmap.close();
        draft.preview = { ready: true, id, raster, box: result.box, value: sample, row };
        this.clearHover();
        this.paint();
      } catch (error) {
        if (!current()) continue;
        this.clearSizeLimitPreview(true);
        this.notice(error.message, true);
      }
    }
    draft.drawing = false;
  }
  layoutEdit(entry, row = this.selected()) {
    const draft = entry.draft;
    const value = entry.input.valueAsNumber;
    const current = layoutFieldValue(row, entry.field);
    if (sizeLimits.has(entry.field) && Math.fround(value) === 0) {
      // FIG preserves explicit zero maxima. Even valueAsNumber can underflow.
      const [significand] = entry.input.value.split(/[eE]/);
      if (!entry.field.startsWith("max") || /[1-9]/.test(significand)) return;
    }
    if ((this.busy && !this.editing) || draft?.tab !== this.active || draft?.id !== row?.id ||
        current == null || value === current ||
        !Number.isFinite(Math.fround(value)) || value < 0 || entry.input.validity.rangeOverflow) return;
    return { kind: "layout", id: row.id, field: entry.field, value };
  }
  labelLayout(row = this.selected()) {
    const gap = gapLabels[this.language] ?? gapLabels.en;
    const padding = paddingLabels[this.language] ?? paddingLabels.en;
    const [alignment, auto, ...positions] = flexAlignmentLabels[this.language] ?? flexAlignmentLabels.en;
    const [width, height, ...modes] = sizingLabels[this.language] ?? sizingLabels.en;
    const [flow, ...flows] = layoutModeLabels[this.language] ?? layoutModeLabels.en;
    this.layoutMode.previousElementSibling.textContent = flow;
    for (const [index, label] of flows.entries()) this.layoutMode.options[index].textContent = label;
    this.layoutWrap.textContent = layoutWrapLabels[this.language] ?? layoutWrapLabels.en;
    for (const [index, menu] of this.sizingMenus.entries()) {
      menu.previousElementSibling.textContent = index ? height : width;
      for (const [option, label] of modes.entries()) menu.options[option].textContent = label;
    }
    for (const { input, field } of this.layoutFields) {
      const axis = field === "itemSpacing" ? row?.layoutMode
        : field === "counterAxisSpacing" ? (row?.layoutMode === "HORIZONTAL" ? "VERTICAL" : row?.layoutMode === "VERTICAL" ? "HORIZONTAL" : undefined)
        : gridGapAxes.get(field);
      const limit = sizeLimits.get(field);
      if (limit) {
        const { labels, axis } = limit;
        const [short, add, remove] = labels[this.language] ?? labels.en;
        const current = currentSizeLabels[this.language] ?? currentSizeLabels.en;
        const menu = input.previousElementSibling;
        input.setAttribute("aria-label", short);
        menu.setAttribute("aria-label", short);
        menu.options[0].textContent = short;
        menu.options[1].textContent = current[axis === "width" ? 0 : 1];
        menu.options[2].textContent = remove;
        menu.disabled = input.disabled;
        menu.options[1].disabled = row?.[field] == null || currentSizeLimit(row, field) === undefined;
        this.layoutSizing.querySelector(`option[value="${field}"]`).textContent = row?.[field] == null ? add : remove;
      } else input.previousElementSibling.textContent = gap[axis] ?? padding[field] ?? "";
    }
    this.paddingToggle.textContent = padding.individualPadding;
    this.flexAlignment.firstElementChild.setAttribute("aria-label", alignment);
    this.autoGap.textContent = auto;
    this.autoGap.setAttribute("aria-label", (gap[row?.layoutMode] ?? "") + ": " + auto);
    for (const [index, button] of this.flexAlignButtons.entries())
      button.setAttribute("aria-label", positions[Math.floor(index / 3)] + ", " + positions[3 + index % 3]);
  }
  setLayoutSizing(menu) {
    const row = this.selected();
    const field = menu.dataset.sizingField, value = menu.value;
    if (menu.disabled || row?.[field] == null || !canSetLayoutSizing(row, value)) return;
    // A limit is a menu action. Keep the current sizing mode selected.
    const limit = sizeLimits.get(value);
    if (limit) menu.value = row[field];
    const layout = limit
      ? { kind: "layout", id: row.id, field: value, value: row[value] == null ? Math.round(row[limit.axis]) : null }
      : { kind: "layout", id: row.id, field, value };
    if (this.editing) this.pendingEdits.push({ layout });
    else if (row[layout.field] !== layout.value) this.apply(layout);
  }
  inspectLayoutSizing(row) {
    this.layoutSizing.hidden = row?.widthSizing == null;
    for (const menu of this.sizingMenus) {
      menu.disabled = this.layoutSizing.hidden || (this.busy && !this.editing);
      const field = menu.dataset.sizingField;
      const pending = this.pendingEdits.findLast(edit => edit.layout?.field === field && edit.layout.id === row?.id);
      const value = pending?.layout.value ?? row?.[field] ?? "";
      for (const option of menu.options) {
        option.disabled = !row || !canSetLayoutSizing(row, option.value);
        option.hidden = option.disabled && option.value !== value;
      }
      menu.value = value;
    }
  }
  gridTrackValue(row = this.selected()) {
    const draft = this.gridTrackDraft;
    if (!draft || draft.tab !== this.active || draft.id !== row?.id || (this.busy && !this.editing)) return;
    const { input, field, index, original } = draft;
    const track = row?.[field]?.[index];
    if (!track || track.sizing === "AUTO" || input.value === original || !Number.isFinite(input.valueAsNumber)) return;
    const value = Math.min(row.gridTrackBounds.value, Math.max(track.sizing === "FR" ? 1 : 0, input.valueAsNumber));
    if (value !== track.value) return { op: "value", index, value };
  }
  setGridTrack(field, value) {
    const row = this.selected(), tracks = row?.[field];
    if (!tracks || (this.busy && !this.editing)) return;
    if (value.op === "add" && tracks.length >= row.gridTrackBounds.count) return;
    if (value.op === "remove" && tracks.length <= 1) return;
    if (value.op === "sizing" && value.sizing === tracks[value.index]?.sizing) return;
    const layout = { kind: "layout", id: row.id, field, value };
    if (this.editing) this.pendingEdits.push({ layout, gridTrackCount: tracks.length });
    else this.apply(layout);
  }
  createGridTrack(field, index, id) {
    const item = document.createElement("div");
    item.className = "grid-track";
    item.innerHTML = '<span></span><input type="number" step="any"><select></select><button type="button">−</button>';
    const [, input, menu, remove] = item.children;
    menu.replaceChildren(...gridTrackModes.map(mode => new Option("", mode)));
    menu.onchange = () => {
      if (this.selected()?.id === id) this.setGridTrack(field, { op: "sizing", index, sizing: menu.value });
    };
    remove.onclick = () => {
      if (this.selected()?.id === id) this.setGridTrack(field, { op: "remove", index });
    };
    input.onfocus = () => {
      this.gridTrackDraft = { tab: this.active, id, field, index, input, original: input.value };
    };
    input.oninput = () => this.publishHistory(this.gridTrackValue() !== undefined);
    input.onkeydown = event => {
      if (event.isComposing || !["Enter", "Escape"].includes(event.key)) return;
      event.preventDefault();
      event.stopPropagation();
      if (event.key === "Escape") this.gridTrackDraft = null;
      input.blur();
    };
    input.onblur = () => {
      const value = this.gridTrackValue();
      this.gridTrackDraft = null;
      if (value) this.setGridTrack(field, value);
      else this.inspect();
    };
    return item;
  }
  inspectGridTracks(row) {
    this.gridTracks.hidden = !row?.gridTrackBounds;
    if (this.gridTrackDraft?.tab !== this.active) this.gridTrackDraft = null;
    const labels = gridTrackLabels[this.language] ?? gridTrackLabels.en;
    for (const [axis, group] of this.gridTrackGroups.entries()) {
      const field = group.dataset.gridTracks, tracks = row?.[field] ?? [];
      const [heading, list] = group.children, [title, add] = heading.children;
      const blocked = this.gridTracks.hidden || (this.busy && !this.editing);
      title.textContent = labels[axis];
      add.setAttribute("aria-label", labels[axis + 2]);
      add.disabled = blocked || tracks.length >= row.gridTrackBounds.count;
      if (list.dataset.layer !== row?.id || list.children.length !== tracks.length) {
        if (this.gridTrackDraft && list.contains(this.gridTrackDraft.input)) this.gridTrackDraft = null;
        list.replaceChildren(...tracks.map((_, index) => this.createGridTrack(field, index, row.id)));
        list.dataset.layer = row?.id ?? "";
      }
      tracks.forEach(({ sizing, value }, index) => {
        const [name, input, menu, remove] = list.children[index].children;
        const label = labels[axis] + " " + (index + 1), unit = sizing === "FR" ? "fr" : "px";
        name.textContent = (axis ? "R" : "C") + (index + 1);
        input.hidden = sizing === "AUTO";
        input.disabled = blocked || input.hidden;
        input.min = sizing === "FR" ? "1" : "0";
        input.max = row.gridTrackBounds.value;
        input.setAttribute("aria-label", label + " (" + unit + ")");
        if (this.gridTrackDraft?.input !== input) input.value = value;
        menu.disabled = blocked;
        menu.setAttribute("aria-label", label);
        for (const [i, option] of [...menu.options].entries()) option.textContent = labels[i + 6];
        menu.value = sizing;
        remove.hidden = tracks.length <= 1;
        remove.disabled = blocked || remove.hidden;
        remove.setAttribute("aria-label", labels[axis + 4] + " " + (index + 1));
      });
    }
  }
  setFlexAlignment(choice) {
    const row = this.selected();
    if (!row?.primaryAxisAlign || (this.busy && !this.editing)) return;
    const alignment = { ...choice, id: row.id };
    if (this.editing) this.pendingEdits.push({ alignment });
    else {
      const intent = flexAlignmentIntent(row, alignment);
      if (intent) this.apply(intent);
    }
  }
  inspectFlexAlignment(row) {
    const visible = row?.primaryAxisAlign != null;
    const disabled = !visible || (this.busy && !this.editing);
    const automatic = visible && row.layoutWrap !== "WRAP" && row.primaryAxisAlign === "SPACE_BETWEEN";
    this.flexAlignment.hidden = !visible;
    this.autoGap.hidden = !visible || row.layoutWrap === "WRAP";
    this.autoGap.disabled = disabled || this.autoGap.hidden || !flexPositions.includes(row?.counterAxisAlign);
    this.autoGap.setAttribute("aria-pressed", String(automatic));
    const group = this.flexAlignment.firstElementChild;
    for (const [index, button] of this.flexAlignButtons.entries()) {
      button.disabled = disabled;
      const value = visible && flexAlignmentValue(row, index);
      button.setAttribute("aria-pressed", String(visible &&
        value.primary === (automatic ? "CENTER" : row.primaryAxisAlign) && value.counter === row.counterAxisAlign));
    }
    const focused = this.host.shadowRoot.activeElement;
    this.alignmentTabStop(group, group.contains(focused) ? focused : undefined);
    return automatic;
  }
  lockOutgoingVariableCss() {
    // A switch can queue behind a blur commit. Keep the old controls locked
    // through intermediate projections until run() restores the inspector.
    this.switchingVariable = true;
    for (const field of this.variableValueGroup.querySelectorAll(".variable-css-expression :is(textarea, button, input)"))
      field.disabled = true;
  }
  editVariableCollection(intent) {
    if (intent.kind === "variableAdd") this.lockOutgoingVariableCss();
    if (this.editing) this.pendingEdits.push({ collectionEdit: intent });
    else if (!this.busy) this.apply(intent);
  }
  cancelVariableRowFocus() {
    const focused = this.host.shadowRoot.activeElement;
    focused.disabled = true;
    if (this.valueDraft === focused) this.valueDraft = null;
    this.activeCanvas().focus({ preventScroll: true });
  }
  inspectVariableCollections() {
    const group = this.variableCollectionGroup;
    const collections = this.state?.variableCollections ?? [];
    const [title, renameMode, addMode, duplicateMode, setDefault, defaultMode, removeMode, , removeCollection, addCollection] =
      variableCollectionLabels[this.language] ?? variableCollectionLabels.en;
    const [addVariable, variableType, ...types] = variableAddLabels[this.language] ?? variableAddLabels.en;
    const locked = this.state?.access !== "edit" || !!this.textSelection || (this.busy && !this.editing);
    this.addVariableCollection.hidden = !this.state?.variableCollections;
    this.addVariableCollection.disabled = locked;
    this.addVariableCollection.textContent = addCollection;
    if (group.dataset.tab !== this.active) {
      group.dataset.tab = this.active;
      group.replaceChildren();
    }
    reconcileVariableRows(group, [...group.children], collections.map(({ id }) => id),
      section => section.dataset.collectionId, index => {
        const { id } = collections[index];
        const section = document.createElement("div");
        section.className = "fields";
        section.dataset.collectionId = id;
        section.append(this.collectionField(id));
        return section;
      }, () => this.cancelVariableRowFocus());
    group.hidden = !collections.length;
    collections.forEach(({ id, name, readOnly, modes, defaultModeId }, index) => {
      const section = group.children[index];
      const disabled = readOnly || locked;
      const heading = section.firstElementChild;
      this.updateCollectionField(heading, title, addMode, name, name, disabled);
      const [, , remove, typeLabel, create] = heading.children;
      remove.disabled = disabled;
      remove.textContent = removeCollection;
      remove.setAttribute("aria-label", `${removeCollection}: ${name}`);
      const [caption, picker] = typeLabel.children;
      caption.textContent = variableType;
      picker.setAttribute("aria-label", `${variableType}: ${name}`);
      for (const [i, option] of [...picker.options].entries()) {
        if (option.textContent !== types[i]) option.textContent = types[i];
      }
      create.textContent = addVariable;
      create.setAttribute("aria-label", `${addVariable}: ${name}`);
      create.disabled = picker.disabled = disabled || !modes.length;
      reconcileVariableRows(section, [...section.children].slice(1), modes.map(mode => mode.id),
        row => row.querySelector("input").dataset.modeId, i => this.collectionField(id, modes[i].id),
        () => this.cancelVariableRowFocus());
      modes.forEach((mode, i) => {
        const field = section.children[i + 1];
        const description = `${name} / ${mode.name}`;
        this.updateCollectionField(field, renameMode, duplicateMode, mode.name, description, disabled);
        const current = mode.id === defaultModeId;
        const [, , button, badge, remove] = field.children;
        button.hidden = current;
        button.disabled = disabled || current;
        button.textContent = setDefault;
        button.setAttribute("aria-label", `${setDefault}: ${description}`);
        badge.hidden = !current;
        badge.textContent = defaultMode;
        remove.disabled = disabled || modes.length <= 1;
        remove.textContent = removeMode;
        remove.setAttribute("aria-label", `${removeMode}: ${description}`);
        field.querySelector("input").ariaDescription = current ? defaultMode : null;
      });
    });
  }
  collectionField(collectionId, modeId) {
    const field = document.createElement("div");
    field.className = "collection-name";
    const label = document.createElement("label"), input = document.createElement("input");
    input.dataset.collectionId = collectionId;
    if (modeId !== undefined) input.dataset.modeId = modeId;
    input.dir = "auto";
    input.autocomplete = "off";
    label.append(document.createElement("span"), input);
    const action = intent => {
      const button = document.createElement("button");
      button.type = "button";
      button.onclick = () => {
        this.activeCanvas().focus({ preventScroll: true });
        this.editVariableCollection(typeof intent === "function" ? intent() : intent);
      };
      return button;
    };
    if (modeId === undefined) {
      field.classList.add("collection-heading");
      const typeLabel = document.createElement("label");
      const picker = document.createElement("select");
      for (const type of variableTypes)
        picker.add(new Option("", type));
      typeLabel.append(document.createElement("span"), picker);
      field.append(label, action({ kind: "variableCollectionModeAdd", collectionId }),
        action({ kind: "variableCollectionRemove", collectionId }), typeLabel,
        action(() => ({ kind: "variableAdd", collectionId, type: picker.value })));
    } else {
      field.classList.add("collection-mode");
      field.append(label, action({ kind: "variableCollectionModeDuplicate", collectionId, modeId }),
        action({ kind: "variableCollectionModeDefault", collectionId, modeId }), document.createElement("span"),
        action({ kind: "variableCollectionModeRemove", collectionId, modeId }));
    }
    return field;
  }
  updateCollectionField(field, title, action, name, description, disabled) {
    const [label, button] = field.children;
    const [caption, input] = label.children;
    button.textContent = action;
    button.setAttribute("aria-label", `${action}: ${description}`);
    button.disabled = disabled;
    caption.textContent = title;
    input.setAttribute("aria-label", `${title}: ${description}`);
    if (input.defaultValue !== name || !input.matches(":focus")) input.value = name;
    input.defaultValue = name;
    input.disabled = disabled;
  }
  inspectVariableModes(row = this.selected()) {
    const group = this.variableModeGroup;
    const choices = row ? this.state.variableModes ?? [] : [];
    const [field, inherit, unavailable] = variableModeLabels[this.language] ?? variableModeLabels.en;
    group.hidden = !choices.length;
    if (group.children.length !== choices.length ||
        choices.some(({ collectionId }, index) => group.children[index].dataset.collectionId !== collectionId)) {
      group.replaceChildren(...choices.map(({ collectionId }) => {
        const label = document.createElement("label");
        label.dataset.collectionId = collectionId;
        const select = document.createElement("select");
        select.dataset.collectionId = collectionId;
        label.append(document.createElement("span"), select);
        return label;
      }));
    }
    choices.forEach(({ collectionName, modes, explicitModeId }, index) => {
      const [labelText, select] = group.children[index].children;
      labelText.textContent = `${field}: ${collectionName}`;
      const options = [{ id: "", name: inherit }, ...modes];
      if (explicitModeId !== null && !modes.some(({ id }) => id === explicitModeId))
        options.push({ id: explicitModeId, name: unavailable, disabled: true });
      if (select.options.length !== options.length ||
          options.some(({ id, name, disabled }, i) => select.options[i].value !== id ||
            select.options[i].text !== name || select.options[i].disabled !== !!disabled))
        select.replaceChildren(...options.map(({ name, id, disabled }) => {
          const option = new Option(name, id);
          option.disabled = !!disabled;
          return option;
        }));
      select.value = explicitModeId ?? "";
      select.disabled = this.busy;
    });
  }
  inspectVariableBindings(row = this.selected()) {
    const choices = row ? this.state?.variableBindings ?? [] : [];
    const [prefix, , , fields] = variableBindingLabels[this.language] ?? variableBindingLabels.en;
    const draft = row && this.textSelection?.id === row.id ? this.textSelection : null;
    this.bindingMenus(this.variableBindingGroup, choices, field => `${prefix}: ${fields[field] ?? field}`, draft);
  }
  bindingMenus(group, choices, fieldLabel, draft) {
    const [, none, unavailable] = variableBindingLabels[this.language] ?? variableBindingLabels.en;
    group.hidden = !choices.length;
    if (group.children.length !== choices.length ||
        choices.some(({ field }, index) => group.children[index].dataset.field !== field)) {
      // Removing a focused menu would blur it and end the text edit.
      if (group.contains(this.host.shadowRoot.activeElement)) this.textSelection?.input.focus({ preventScroll: true });
      group.replaceChildren(...choices.map(({ field }) => {
        const label = document.createElement("label");
        label.dataset.field = field;
        const select = document.createElement("select");
        select.dataset.field = field;
        if (group === this.variableBindingGroup && rangeBindingFields.includes(field)) this.bindLabelMenu(select);
        label.append(document.createElement("span"), select);
        return label;
      }));
    }
    choices.forEach(({ field, boundVariableId, variables }, index) => {
      const [labelText, select] = group.children[index].children;
      labelText.textContent = fieldLabel(field);
      const options = [{ id: "", name: none }, ...variables.map(({ id, name, collectionName }) => ({
        id, name: collectionName ? `${collectionName} / ${name}` : name,
      }))];
      const range = rangeBindingFields.includes(field) && this.hasBindingRange(draft);
      if (range) options.unshift({ id: "__range__", name: "—", disabled: true });
      else if (boundVariableId !== null && !variables.some(({ id }) => id === boundVariableId))
        options.push({ id: boundVariableId, name: unavailable, disabled: true });
      if (select.options.length !== options.length ||
          options.some(({ id, name, disabled }, i) => select.options[i].value !== id ||
            select.options[i].text !== name || select.options[i].disabled !== !!disabled))
        select.replaceChildren(...options.map(({ name, id, disabled }) => {
          const option = new Option(name, id);
          option.disabled = !!disabled;
          return option;
        }));
      if (range) select.selectedIndex = 0;
      else select.value = boundVariableId ?? "";
      select.disabled = this.busy && !(this.retainingLabel && select === this.formatDestination);
    });
  }
  vectorRadiusContext() {
    const state = this.state;
    return state?.vectorVertices?.length ? JSON.stringify([this.active, state.page, state.visit,
      state.revision, state.activePane, state.selection[0], this.vectorVertex.value]) : null;
  }
  inspectVector() {
    const state = this.state?.tour ? null : this.state;
    const endpoints = state?.vectorEndpoints;
    const vertices = state?.vectorVertices ?? [];
    const language = this.language ?? "en";
    const labels = vectorInspectorLabels[language].split("|");
    const caps = ["MIXED", "NONE", "ROUND", "SQUARE", "ARROW_LINES", "ARROW_EQUILATERAL",
      "TRIANGLE_FILLED", "CIRCLE_FILLED", "DIAMOND_FILLED"];
    this.vectorInspector.hidden = !endpoints && !vertices.length;
    for (const [i, menu] of this.vectorCaps.entries()) {
      const { end } = menu.dataset;
      const value = end === "all" ? endpoints?.cap : endpoints?.[end];
      menu.parentElement.hidden = value == null;
      menu.disabled = this.busy || value == null;
      menu.parentElement.firstElementChild.textContent = labels[i];
      menu.setAttribute("aria-label", labels[i]);
      if (value == null) continue;
      if (menu.dataset.language !== language || menu.options[0]?.disabled !== (value === "MIXED")) {
        menu.dataset.language = language;
        menu.replaceChildren(...caps.flatMap((cap, i) => {
          if (cap === "MIXED" && value !== cap) return [];
          const option = new Option(labels[5 + i], cap);
          option.disabled = cap === "MIXED";
          return [option];
        }));
      }
      menu.value = value;
    }
    this.vectorSwap.textContent = vectorLabels[language].split("|")[7];
    this.vectorSwap.hidden = endpoints?.kind !== "pair";
    this.vectorSwap.disabled = this.busy || !endpoints?.canSwap;
    const menu = this.vectorVertex;
    const target = vertices.length ? JSON.stringify([this.active, state.page, state.selection[0]]) : "";
    const index = target === menu.dataset.target && menu.value !== "" ? Number(menu.value) : 0;
    if (menu.dataset.target !== target || menu.dataset.language !== language || menu.options.length !== vertices.length) {
      menu.dataset.target = target;
      menu.dataset.language = language;
      const number = new Intl.NumberFormat(language);
      menu.replaceChildren(...vertices.map(({ index }) => new Option(number.format(index + 1), index)));
    }
    const vertex = vertices.find(vertex => vertex.index === index) ?? vertices[0];
    menu.value = vertex?.index ?? "";
    this.vectorVertex.parentElement.firstElementChild.textContent = labels[3];
    this.vectorVertex.setAttribute("aria-label", labels[3]);
    this.vectorRadius.parentElement.firstElementChild.textContent = labels[4];
    for (const field of [menu, this.vectorRadius]) {
      field.parentElement.hidden = !vertex;
      field.disabled = this.busy || !vertex;
    }
    if (!this.vectorRadiusDraft || this.vectorRadiusDraft !== this.vectorRadiusContext())
      this.vectorRadius.value = vertex?.cornerRadius ?? "";
  }
  variableValueIntent(id, modeId, readValue) {
    const browsed = this.state?.browsedVariable;
    const variable = browsed?.id === id ? browsed : this.state?.variableValues?.find(entry => entry.id === id);
    const mode = variable?.modes.find(entry => entry.id === modeId);
    if (!mode || variable.readOnly) return;
    const value = readValue ? readValue(variable, mode) : mode.alias?.detachValue;
    if (value !== undefined) return { kind: "variableValue", id, modeId, value };
  }
  editVariableValue(target, readValue) {
    const { variableId, modeId } = target.dataset;
    const intent = !target.disabled && this.variableValueIntent(variableId, modeId, readValue);
    if (!intent) return this.inspectVariableValues();
    if ((this.navigating || this.editing) && target.matches(".variable-css-source")) {
      this.pendingEdits.push({ variableValue: intent, tab: this.active, cssReferences: this.state.browsedVariable.cssReferences });
      return;
    }
    if (!this.editing) return this.apply(intent);
    this.pendingEdits.push({ variableValue: intent, detachAlias: !readValue,
      easingEdit: target.closest(".variable-easing") ? readValue : undefined });
  }
  duplicateVariableIntent(variable, copyName) {
    return { kind: "variableDuplicate", variableId: variable.id, name: copyName.replace("{name}", () => variable.name) };
  }
  variableOrderMatches(variable, collectionName, path, term, types) {
    const name = variable?.name;
    return (path === null || name?.startsWith(path + "/")) &&
      (!term || (name !== undefined && `${collectionName} / ${name}`.normalize().toLocaleLowerCase(this.language).includes(term))) &&
      (!types.length || types.includes(variable?.type));
  }
  variableReorderIntent({ collectionId, variableId, targetId, offset, path, term, types }, state = this.state) {
    const collection = state?.variableCollections?.find(({ id }) => id === collectionId);
    if (state?.access !== "edit" || !collection || collection.readOnly || !targetId ||
        (offset !== -1 && offset !== 1)) return;
    const order = collection.variableIds;
    const from = order.indexOf(variableId);
    if (from < 0) return;
    const variables = path !== null || term || types.length ? new Map(state.variableCatalog.map(variable => [variable.id, variable])) : null;
    const shown = id => !variables || this.variableOrderMatches(variables.get(id), collection.name, path, term, types);
    if (!shown(variableId)) return;
    for (let index = from + offset; index >= 0 && index < order.length; index += offset) {
      if (!shown(order[index])) continue;
      if (order[index] !== targetId) return;
      return { kind: "variableReorder", collectionId, variableId, index,
        ...(index !== from + offset ? { swap: true } : {}) };
    }
  }
  variableGroupPath() {
    const destination = this.variableGroupDestination.value;
    if (destination.startsWith("path:")) return destination.slice(5);
    const path = this.variableGroupName.value.split("/").map(segment => segment.trim()).filter(Boolean).join("/");
    return destination === "new" && path && path.isWellFormed() && !path.includes("\0") ? path : null;
  }
  inspectVariableGroup(collection, browsed, availableIds, disabled) {
    const form = this.variableGroup, select = this.variableGroupDestination, input = this.variableGroupName;
    form.hidden = !collection || browsed.readOnly;
    const context = form.hidden ? "" : JSON.stringify([this.active, collection.id, browsed.id]);
    const changed = form.dataset.context !== context;
    if (changed) {
      form.dataset.context = context;
      this.variableGroupIds.clear();
      if (context && availableIds.has(browsed.id)) this.variableGroupIds.add(browsed.id);
      input.value = "";
    }
    if (form.hidden) return;
    const [destination, none, create, name, move] = variableGroupLabels[this.language] ?? variableGroupLabels.en;
    const paths = collection.groupPaths;
    const key = JSON.stringify([this.language, paths]);
    if (select.dataset.options !== key) {
      const previous = select.value;
      select.dataset.options = key;
      select.replaceChildren(new Option(none, "path:"), ...paths.map(path => new Option(path, "path:" + path)),
        new Option(create, "new"));
      select.value = previous;
      if (select.selectedIndex < 0) select.value = "new";
    }
    if (changed) select.value = "new";
    for (const id of this.variableGroupIds)
      if (!availableIds.has(id)) this.variableGroupIds.delete(id);
    select.previousElementSibling.textContent = destination;
    input.previousElementSibling.textContent = name;
    input.parentElement.hidden = select.value !== "new";
    select.disabled = disabled;
    input.disabled = disabled || input.parentElement.hidden;
    this.variableGroupMove.textContent = move;
    this.variableGroupMove.disabled = disabled || !this.variableGroupIds.size || this.variableGroupPath() == null;
  }
  inspectVariableOrderFilter(ids, variables, collection) {
    const select = this.variableGroupFilter;
    const context = collection && !collection.readOnly ? JSON.stringify([this.active, collection.id]) : "";
    if (select.dataset.context !== context) {
      select.dataset.context = context;
      this.variableGroupFilterPath = null;
    }
    const counts = new Map();
    let total = 0;
    for (const id of ids) {
      const name = variables.get(id)?.name;
      if (name === undefined) continue;
      const path = name.slice(0, Math.max(0, name.lastIndexOf("/")));
      total++;
      if (!path) continue;
      const segments = path.split("/");
      for (let i = 1; i <= segments.length; i++) {
        const prefix = segments.slice(0, i).join("/");
        counts.set(prefix, (counts.get(prefix) ?? 0) + 1);
      }
    }
    if (!counts.has(this.variableGroupFilterPath)) this.variableGroupFilterPath = null;
    select.parentElement.hidden = !counts.size;
    select.disabled = this.busy;
    const [label, all] = variableGroupFilterLabels[this.language] ?? variableGroupFilterLabels.en;
    select.previousElementSibling.textContent = label;
    const key = JSON.stringify([this.language, total, [...counts]]);
    if (select.dataset.options !== key) {
      const number = new Intl.NumberFormat(this.language);
      select.dataset.options = key;
      select.replaceChildren(new Option(`${all} (${number.format(total)})`, ""),
        ...[...counts].map(([path, count]) => new Option(`${path} (${number.format(count)})`, "path:" + path)));
    }
    select.value = this.variableGroupFilterPath === null ? "" : "path:" + this.variableGroupFilterPath;
  }
  inspectVariableTypeFilter(collection, types) {
    const filter = this.variableTypeFilter, [summary, controls] = filter.children;
    filter.hidden = !collection || collection.readOnly;
    controls.disabled = this.busy;
    if (filter.hidden) return;
    const [title, all] = variableTypeFilterLabels[this.language] ?? variableTypeFilterLabels.en;
    controls.setAttribute("aria-label", title);
    const [, , ...labels] = variableAddLabels[this.language] ?? variableAddLabels.en;
    const [clear, ...choices] = controls.children;
    const selected = [];
    choices.forEach((choice, index) => {
      const [input, text] = choice.children;
      input.checked = types.includes(input.value);
      text.textContent = labels[index];
      if (input.checked) selected.push(labels[index]);
    });
    const caption = selected.length ? new Intl.ListFormat(this.language).format(selected) : all;
    const description = `${title}: ${caption}`;
    if (summary.textContent !== description) summary.textContent = description;
    clear.textContent = all;
    clear.disabled = !types.length;
  }
  inspectVariableOrder(variables, browsed, collection, order, ids, term, types, disabled, empty) {
    const group = this.variableOrder, [heading, , list, status] = group.children;
    const filtered = this.variableGroupFilterPath !== null || types.length > 0;
    group.hidden = order.length < 2 && this.variableGroupFilter.parentElement.hidden && (!order.length || !filtered);
    const [title, up, down] = variableOrderLabels[this.language] ?? variableOrderLabels.en;
    const [, , , , , include] = variableGroupLabels[this.language] ?? variableGroupLabels.en;
    reconcileVariableRows(list, [...list.children], group.hidden ? [] : ids, row => row.dataset.variableId, index => {
      const row = document.createElement("li"), name = document.createElement("label");
      const check = document.createElement("input"), label = document.createElement("span");
      row.dataset.variableId = ids[index];
      check.type = "checkbox";
      label.dir = "auto";
      check.onchange = () => {
        if (check.disabled || this.busy || this.textSelection) return;
        if (check.checked) this.variableGroupIds.add(row.dataset.variableId);
        else this.variableGroupIds.delete(row.dataset.variableId);
        this.inspectVariableBrowser();
      };
      name.append(check, label);
      row.append(name);
      for (const offset of [-1, 1]) {
        const button = document.createElement("button");
        button.type = "button";
        button.onclick = () => {
          if (button.disabled || this.textSelection) return;
          const edit = { collectionId: row.dataset.collectionId, variableId: row.dataset.variableId,
            targetId: button.dataset.targetId, offset, path: this.variableGroupFilterPath,
            term: button.dataset.term, types: this.tabs.get(this.active)?.variableTypeFilter ?? [] };
          const intent = this.variableReorderIntent(edit);
          if (!intent) return;
          this.activeCanvas().focus({ preventScroll: true });
          if (this.editing) this.pendingEdits.push({ variableReorder: edit });
          else if (!this.busy) this.apply(intent);
        };
        row.append(button);
      }
      return row;
    }, () => this.cancelVariableRowFocus());
    const message = !group.hidden && (filtered || term) && !ids.length ? empty : "";
    status.hidden = !message;
    if (status.textContent !== message) status.textContent = message;
    if (group.hidden) return;
    heading.textContent = list.ariaLabel = `${title}: ${collection.name}`;
    ids.forEach((id, index) => {
      const row = list.children[index], [name, earlier, later] = row.children;
      const label = variables.get(id)?.name ?? id;
      const [check, text] = name.children;
      row.dataset.collectionId = collection.id;
      row.ariaCurrent = id === browsed.id ? "true" : null;
      text.textContent = label;
      check.hidden = this.variableGroup.hidden || !variables.has(id);
      check.disabled = check.hidden || disabled || this.busy;
      check.checked = this.variableGroupIds.has(id);
      check.ariaLabel = `${include}: ${label}`;
      for (const [button, direction, targetId] of [[earlier, up, ids[index - 1]], [later, down, ids[index + 1]]]) {
        button.textContent = direction;
        button.setAttribute("aria-label", `${direction}: ${label}`);
        button.dataset.targetId = targetId ?? "";
        button.dataset.term = term;
        button.disabled = disabled || !targetId;
      }
    });
  }
  inspectVariableScopes(variable, disabled) {
    const field = this.variableScopes;
    const options = variable?.scopeOptions ?? [];
    field.hidden = !options.length;
    field.disabled = disabled || field.hidden;
    const key = JSON.stringify([this.active, variable?.id, this.language, options]);
    const controls = field.lastElementChild;
    if (field.dataset.options !== key) {
      field.dataset.options = key;
      const labels = variableScopeLabels(this.language);
      field.firstElementChild.textContent = labels.title;
      controls.replaceChildren(...options.map(scope => {
        const label = document.createElement("label");
        const input = document.createElement("input");
        input.type = "checkbox";
        Object.assign(input.dataset, { scope, variableId: variable.id, tab: this.active });
        label.append(input, labels[scope]);
        return label;
      }));
    }
    for (const input of controls.querySelectorAll("input"))
      input.checked = variable.scopes.includes(input.dataset.scope);
  }
  validateVariableCssName() {
    const input = this.variableCssName;
    const draft = input.value.trim();
    const name = parseCSSName(draft) ?? draft;
    const invalid = name !== "" && !cssValidator.name(name);
    input.setAttribute("aria-invalid", String(invalid));
    input.setAttribute("aria-describedby", invalid ? "variable-css-error" : "variable-css-hint");
    const hint = this.find("#variable-css-hint"), error = this.find("#variable-css-error");
    hint.hidden = input.parentElement.hidden || invalid;
    error.hidden = input.parentElement.hidden || !invalid;
    return invalid ? null : name;
  }
  inspectVariableBrowser() {
    const [search, picker, layer, empty, name, remove, description, publishingVisibility, publishingHint] =
      variableBrowserLabels[this.language] ?? variableBrowserLabels.en;
    const catalog = this.state?.variableCatalog ?? [];
    this.variableBrowser.hidden = !catalog.length;
    const browsed = this.state?.browsedVariable;
    const variableId = browsed?.id ?? "";
    const readOnly = !browsed || browsed.readOnly || this.state.access !== "edit" || !!this.textSelection;
    const disabled = readOnly || (this.busy && !this.editing);
    this.inspectVariableScopes(browsed, disabled);
    const css = cssLabels[this.language.toLowerCase()] ?? cssLabels.en;
    const unit = this.variableUnit;
    unit.parentElement.hidden = browsed?.type !== "FLOAT";
    unit.disabled = disabled || unit.parentElement.hidden;
    unit.dataset.tab = this.active;
    unit.dataset.variableId = variableId;
    if (unit.dataset.language !== this.language) {
      unit.dataset.language = this.language;
      unit.previousElementSibling.textContent = css.unit;
      unit.replaceChildren(new Option(css.unitAuto, "auto"), ...TOKEN_UNITS.map(value => new Option(value, value)));
    }
    unit.value = browsed?.unit ?? "auto";
    for (const [input, value, label] of [[this.variableName, browsed?.name ?? "", name],
      [this.variableCssName, browsed?.cssName ?? "", css.cssName],
      [this.variableDescription, browsed?.description?.replace(/\r\n?/g, "\n") ?? "", description]]) {
      if (input.dataset.tab !== this.active || input.dataset.variableId !== variableId ||
          input.defaultValue !== value || !input.matches(":focus")) input.value = value;
      input.dataset.tab = this.active;
      input.dataset.variableId = variableId;
      if (input.defaultValue !== value) input.defaultValue = value;
      input.disabled = disabled && !(input !== this.variableName && !readOnly &&
        this.navigating && input.matches(":focus"));
      input.parentElement.hidden = !browsed;
      input.previousElementSibling.textContent = label;
    }
    this.variableCssName.placeholder = browsed?.cssPlaceholder ?? "";
    this.find("#variable-css-hint").textContent = css.cssNameHint;
    this.find("#variable-css-error").textContent = css.cssNameInvalid;
    this.validateVariableCssName();
    const publishing = this.variablePublishingVisibility;
    publishing.checked = browsed?.hiddenFromPublishing ?? false;
    publishing.disabled = disabled || browsed?.hiddenFromPublishing == null;
    publishing.nextElementSibling.textContent = publishingVisibility;
    const publishingField = publishing.parentElement.parentElement;
    publishingField.hidden = browsed?.hiddenFromPublishing == null;
    publishingField.lastElementChild.textContent = publishingHint;
    this.variableRemove.hidden = !browsed;
    const current = this.pendingEdits.findLast(edit => edit.browseVariable)?.browseVariable;
    this.variableRemove.disabled = disabled || (!!current && current.id !== variableId);
    this.variableRemove.textContent = remove;
    this.variableDuplicate.hidden = !browsed;
    this.variableDuplicate.disabled = this.variableRemove.disabled || !!browsed?.libraryCollection;
    this.variableDuplicate.textContent = (variableDuplicateLabels[this.language] ?? variableDuplicateLabels.en)[0];
    const collection = browsed && this.state.variableCollections.find(({ variableIds }) => variableIds.includes(browsed.id));
    const variables = new Map(catalog.map(variable => [variable.id, variable]));
    const tab = this.tabs.get(this.active);
    const query = tab?.variableQuery ?? "";
    const types = tab?.variableTypeFilter ?? [];
    const normalize = text => text.normalize().toLocaleLowerCase(this.language);
    const term = normalize(query.trim());
    const matches = label => normalize(label).includes(term);
    const order = collection && !collection.readOnly ? collection.variableIds : [];
    this.inspectVariableOrderFilter(order, variables, collection);
    this.inspectVariableTypeFilter(collection, types);
    const path = this.variableGroupFilterPath;
    const ids = order.filter(id => this.variableOrderMatches(variables.get(id), collection.name, path, term, types));
    const groupableIds = (collection?.readOnly ? collection.variableIds : ids).filter(id => variables.has(id));
    this.inspectVariableGroup(collection, browsed, new Set(groupableIds), this.variableRemove.disabled || this.busy);
    this.inspectVariableOrder(variables, browsed, collection, order, ids, term, types, this.variableRemove.disabled, empty);
    if (!catalog.length) return;
    this.variableSearch.previousElementSibling.textContent = search;
    this.variablePicker.previousElementSibling.textContent = picker;
    if (this.variableSearch.value !== query) this.variableSearch.value = query;
    const selected = (current ? current.id : this.state.browsedVariable?.id) ?? "";
    const options = [[layer, ""]];
    let found = false;
    for (const { id, name, collectionName } of catalog) {
      const label = [collectionName, name].join(" / ");
      const match = matches(label);
      if (match) found = true;
      if (match || id === selected) options.push([label, id]);
    }
    const status = found || (!this.variableOrder.hidden && (path !== null || term || types.length)) ? "" : empty;
    if (this.variableBrowser.lastElementChild.textContent !== status)
      this.variableBrowser.lastElementChild.textContent = status;
    const key = JSON.stringify(options);
    if (this.variablePicker.dataset.options !== key) {
      this.variablePicker.dataset.options = key;
      this.variablePicker.replaceChildren(...options.map(([label, id]) => new Option(label, id)));
    }
    this.variablePicker.value = selected;
    this.variablePicker.disabled = this.busy && !this.editing;
  }
  inspectVariableValues() {
    this.inspectVariableBrowser();
    const group = this.variableValueGroup;
    const [retarget, detach] = variableAliasLabels[this.language] ?? variableAliasLabels.en;
    const [formulaLabel, editFormula] = variableFormulaLabels[this.language] ?? variableFormulaLabels.en;
    const [, , unavailable] = variableBindingLabels[this.language] ?? variableBindingLabels.en;
    const browsed = this.state?.browsedVariable;
    const choices = (browsed ? [browsed] : this.state?.variableValues ?? []).flatMap(variable =>
      variable.modes.map(mode => ({ variable, mode, key: JSON.stringify([variable.id, mode.id, variable.type,
        !!mode.alias, mode.css !== undefined ? this.active : null]) })));
    reconcileVariableRows(group, [...group.children], choices.map(choice => choice.key), row => row.dataset.key,
      index => {
        const { variable, mode, key } = choices[index];
        const label = document.createElement("div");
        label.dataset.key = key;
        const name = document.createElement("span");
        name.dir = "auto";
        if (mode.alias) {
          label.className = "variable-alias";
          const select = document.createElement("select");
          select.dir = "auto";
          const button = document.createElement("button");
          button.type = "button";
          for (const control of [select, button]) {
            control.dataset.variableId = variable.id;
            control.dataset.modeId = mode.id;
          }
          label.append(name, select, button);
          return label;
        }
        if (variable.type === "EASING") {
          easingControls(label, variable.id, mode.id);
          return label;
        }
        label.className = "variable-expression";
        const literal = document.createElement("label");
        // A one-line input would drop a string's line breaks.
        const input = document.createElement(variable.type === "STRING" ? "textarea" : "input");
        if (variable.type === "BOOLEAN") input.type = "checkbox";
        else if (variable.type === "FLOAT" || variable.type === "TIMING") {
          input.type = "number";
          input.step = "any";
          if (variable.type === "TIMING") {
            input.className = "variable-timing";
            input.min = "0";
          }
        }
        input.dir = variable.type === "STRING" ? "auto" : "ltr";
        input.dataset.variableId = variable.id;
        input.dataset.modeId = mode.id;
        literal.append(name, input);
        const source = document.createElement("textarea");
        source.className = "variable-formula";
        source.dir = "auto";
        source.rows = 2;
        source.dataset.variableId = variable.id;
        source.dataset.modeId = mode.id;
        label.append(literal, source);
        return label;
      }, () => this.cancelVariableRowFocus());
    group.hidden = !choices.length;
    const formulaOptions = [new Option(editFormula, "")];
    choices.forEach(({ variable, mode }, index) => {
      const controls = group.children[index].children;
      const title = [variable.collectionName, variable.name, mode.name].join(" / ");
      const disabled = (this.busy && !this.editing) || variable.readOnly;
      if (mode.css !== undefined) {
        const keepDraft = this.navigating && group.children[index].querySelector(".variable-css-editor:focus-within");
        const blocked = this.switchingVariable || variable.readOnly || this.state.access !== "edit" || !!this.textSelection ||
          (this.busy && !this.editing && !keepDraft);
        showCssExpression(group.children[index], variable, mode, this.state.variableCatalog, this.language, blocked,
          (input, cssSource) => this.editVariableValue(input, () => ({ cssSource })));
      }
      if (mode.alias) {
        const [name, input, button] = controls;
        name.textContent = title;
        const { id, targets, detachValue } = mode.alias;
        const current = mode.references[0] === "?" ? unavailable : mode.references[0];
        const optionsKey = JSON.stringify([id, current, targets]);
        if (input.dataset.options !== optionsKey) {
          input.dataset.options = optionsKey;
          input.replaceChildren(...targets.map(target => new Option(
            [target.collectionName, target.name].join(" / "), target.id)));
          if (!targets.some(target => target.id === id)) {
            const option = new Option(current, id);
            option.disabled = true;
            input.prepend(option);
          }
        }
        input.setAttribute("aria-label", `${retarget}: ${title}`);
        input.value = id;
        input.disabled = disabled || !targets.some(target => target.id !== id);
        button.textContent = detach;
        button.setAttribute("aria-label", `${detach}: ${title}`);
        button.disabled = disabled || detachValue === undefined;
        return;
      }
      const pending = this.pendingEdits.findLast(edit =>
        edit.variableValue?.id === variable.id && edit.variableValue.modeId === mode.id &&
        !edit.detachAlias && typeof edit.variableValue.value?.aliasId !== "string" &&
        typeof edit.variableValue.value?.cssSource !== "string");
      const pendingValue = pending?.variableValue.value;
      if (variable.type === "EASING") {
        showEasing(group.children[index], title, pendingValue ?? mode.value, this.language, disabled, this.valueDraft);
        return;
      }
      const [label, formula] = controls;
      const [name, input] = label.children;
      const literal = mode.value !== null;
      const activeFormula = !literal && mode.formula !== undefined;
      // A draft keeps the unit it was typed in even if a worker reply changes the token.
      if (variable.type === "FLOAT" && this.valueDraft !== input) input.dataset.unit = variable.effectiveUnit;
      const unit = variable.type === "TIMING" ? "ms" : input.dataset.unit;
      name.textContent = !activeFormula && unit && unit !== "none" ? title + " (" + unit + ")" : title;
      input.hidden = activeFormula;
      input.disabled = disabled || (!literal && !mode.unset);
      if (literal && mode.formula !== undefined) {
        const option = new Option(title, String(index));
        option.disabled = variable.readOnly;
        formulaOptions.push(option);
      }
      formula.hidden = !activeFormula && (mode.formula === undefined || this.host.shadowRoot.activeElement !== formula);
      formula.disabled = disabled || mode.formula === undefined;
      formula.setAttribute("aria-label", `${formulaLabel}: ${title}`);
      if (this.valueDraft !== formula) {
        if (variable.type === "FLOAT") formula.dataset.unit = variable.effectiveUnit;
        const source = variable.type === "FLOAT" && literal
          ? variableInputText(variable.type, mode.value, variable.effectiveUnit) : mode.formula;
        formula.value = pendingValue?.formulaSource ?? source ?? "";
      }
      if (activeFormula || (!input.disabled && this.valueDraft === input)) return;
      const value = typeof pendingValue?.formulaSource === "string" ? mode.value : pendingValue ?? mode.value;
      if (variable.type === "BOOLEAN") {
        input.checked = value === true;
        input.indeterminate = !literal;
      } else {
        input.placeholder = literal || mode.unset ? "" : "= " + mode.references.join(", ");
        input.value = value === null ? "" : variableInputText(variable.type, value, unit);
      }
    });
    const menu = this.variableFormulaMenu;
    menu.hidden = formulaOptions.length === 1;
    menu.disabled = (this.busy && !this.editing) || !formulaOptions.some(option => option.value && !option.disabled);
    menu.setAttribute("aria-label", editFormula);
    menu.replaceChildren(...formulaOptions);
  }
  isLabelFormatControl(control) {
    return this.typography.includes(control) ||
      !!(control?.matches("select[data-style-kind]") && this.sharedStyleGroup.contains(control)) ||
      !!(rangeBindingFields.includes(control?.dataset.field) && this.variableBindingGroup.contains(control));
  }
  hasLabelRange(label) {
    return label?.changed && label.input.selectionStart < label.input.selectionEnd;
  }
  // Until its first edit, a text draft highlights every character over an empty field.
  hasBindingRange(label) {
    return label?.changed ? this.hasLabelRange(label)
      : !!label?.text && !label.pathQuads && !label.text.includes("\r");
  }
  bindLabelMenu(select) {
    select.onpointerdown = () => {
      if (this.textSelection && this.isLabelFormatControl(select)) select.focus({ preventScroll: true });
    };
    select.onkeydown = event => {
      if (event.key === "Escape" && this.textSelection) {
        event.stopPropagation();
        this.textSelection.input.focus({ preventScroll: true });
      }
    };
    select.onblur = event => {
      const draft = this.textSelection;
      if (draft && this.host.shadowRoot.activeElement !== select &&
          event.relatedTarget !== draft.input && !this.isLabelFormatControl(event.relatedTarget)) this.finishLabelInput();
    };
  }
  // A text edit in progress takes the intent after its pending typing.
  applyLabelMenu(select, draft, intent, range) {
    if (!draft?.changed && !range) return this.apply(intent);
    this.formatDestination = select;
    return this.formatLabel(draft, "inspectorIntent", undefined, { intent, range });
  }
  inspectStyleBindings(details, choice, draft) {
    details.hidden = !!draft || !choice.bindings?.length;
    if (details.hidden) return;
    const language = this.language ?? "en";
    const [title, fontStyle] = styleBindingLabels[language];
    const [lineHeight, letterSpacing] = textLengthLabels[language];
    const [, paragraphSpacing, paragraphIndent] = spacingLabels[language];
    const fields = { fontStyle, lineHeight, letterSpacing, paragraphSpacing, paragraphIndent,
      fontFamily: fontFamilyLabels[language], fontWeight: fontWeightLabels[language],
      fontSize: variableBindingLabels[language][3].fontSize };
    const [summary, group] = details.children;
    summary.textContent = `${title} · ${choice.currentName}`;
    this.bindingMenus(group, choice.bindings, field => fields[field]);
    group.onchange = async ({ target }) => {
      const { field } = target.dataset;
      const binding = choice.bindings.find(binding => binding.field === field);
      const variableId = target.value || null;
      if (!group.isConnected || details.hidden || this.busy || this.textSelection || !binding ||
          (variableId && !binding.variables.some(variable => variable.id === variableId)))
        return this.inspectSharedStyles();
      if (variableId === binding.boundVariableId) return;
      await this.apply({ kind: "styleBinding", styleId: choice.styleId, field, variableId });
      if (!this.host.shadowRoot.activeElement) (target.isConnected ? target : summary).focus({ preventScroll: true });
    };
  }
  inspectSharedStyles(row = this.selected()) {
    const group = this.sharedStyleGroup;
    const choices = row ? this.state.sharedStyles ?? [] : [];
    const [title, unavailable, nameLabel, createLabel, updateLabel, renameLabel, removeLabel, ...kinds] =
      sharedStyleLabels[this.language] ?? sharedStyleLabels.en;
    const [, none] = variableBindingLabels[this.language] ?? variableBindingLabels.en;
    const kindLabels = { fill: kinds[0], stroke: kinds[1], text: kinds[2], effect: kinds[3], grid: kinds[4] };
    group.hidden = !choices.length;
    const key = JSON.stringify([this.active, this.state?.page, row?.id]);
    if (group.dataset.selection !== key) {
      group.dataset.selection = key;
      group.replaceChildren();
    }
    if (!choices.length) return;
    if (!group.childElementCount) {
      group.append(document.createElement("h3"), ...choices.map(({ kind, styleType }) => {
        const entry = document.createElement("div");
        entry.dataset.styleKind = kind;
        const label = document.createElement("label"), select = document.createElement("select");
        select.dataset.styleKind = kind;
        this.bindLabelMenu(select);
        select.onchange = () => {
          const choice = this.state.sharedStyles.find(style => style.kind === kind);
          const styleId = select.value || null;
          const draft = this.textSelection?.id === row.id ? this.textSelection : null;
          const range = (kind === "text" || kind === "fill") && this.hasLabelRange(draft);
          if (this.busy || !choice || draft?.preedit || draft?.point || draft?.linking ||
              (draft?.changed && !this.canFormatLabel(draft)) ||
              (styleId !== null && !choice.styles.some(style => style.id === styleId)))
            return this.inspectSharedStyles();
          if (!range && styleId === choice.styleId) return;
          const intent = { kind: range ? "styleApplyRange" : "styleApply", id: row.id, styleKind: kind, styleId };
          this.applyLabelMenu(select, draft, intent, range);
        };
        label.append(document.createElement("span"), select);
        const management = this.makeManagementForm("style-management");
        const [input, rename, remove] = management.children;
        management.onsubmit = async event => {
          event.preventDefault();
          if (!management.isConnected || group.hidden || this.busy || this.textSelection || rename.disabled) return;
          const styleId = management.dataset.styleId;
          if (!styleId || styleId !== select.value) return;
          // A layer ID would also replace the style's values from that layer.
          await this.apply({ kind: "styleUpdate", styleId, name: input.value });
          if (!this.host.shadowRoot.activeElement) input.focus({ preventScroll: true });
        };
        remove.onclick = async () => {
          if (!remove.isConnected || this.busy || this.textSelection) return;
          const choice = this.state.sharedStyles.find(style => style.kind === kind);
          if (!choice?.styleId || choice.missing || choice.styleId !== select.value) return;
          await this.apply({ kind: "styleRemove", styleId: choice.styleId });
          if (!this.host.shadowRoot.activeElement) select.focus({ preventScroll: true });
        };
        entry.append(label, management);
        if (kind === "stroke") return entry;

        const form = document.createElement("form"), name = document.createElement("input");
        name.dir = "auto";
        const create = document.createElement("button"), update = document.createElement("button");
        create.type = "submit";
        update.type = "button";
        form.oninput = () => { create.disabled = name.disabled || !name.value.trim(); };
        form.onsubmit = async event => {
          event.preventDefault();
          if (this.busy || create.disabled) return;
          const revision = this.state.revision;
          await this.apply({ kind: "styleCreate", id: row.id, styleType, name: name.value });
          if (name.isConnected && this.state?.revision !== revision) {
            name.value = "";
            create.disabled = true;
          }
        };
        update.onclick = () => {
          const choice = this.state.sharedStyles.find(style => style.kind === kind);
          if (!this.busy && choice?.canUpdate)
            this.apply({ kind: "styleUpdate", id: row.id, styleId: choice.styleId });
        };
        form.append(name, create, update);
        entry.append(form);
        if (kind === "text") {
          const details = document.createElement("details");
          details.append(document.createElement("summary"), document.createElement("div"));
          entry.append(details);
        }
        return entry;
      }));
    }
    group.firstElementChild.textContent = title;
    choices.forEach(({ kind, styleId, styles, missing, currentName, canCreate, canUpdate }, index) => {
      const [label, management, form, details] = group.children[index + 1].children;
      const [text, select] = label.children;
      text.textContent = kindLabels[kind];
      const options = [{ id: "", name: none }, ...styles];
      const draft = this.textSelection?.id === row.id ? this.textSelection : null;
      const range = (kind === "text" || kind === "fill") && this.hasLabelRange(draft);
      if (range) options.unshift({ id: "__range__", name: "—", disabled: true });
      else if (styleId !== null && !styles.some(style => style.id === styleId))
        options.push({ id: styleId, name: missing ? unavailable : currentName, disabled: true });
      if (select.options.length !== options.length ||
          options.some(({ id, name, disabled }, i) => select.options[i].value !== id ||
            select.options[i].text !== name || select.options[i].disabled !== !!disabled))
        select.replaceChildren(...options.map(({ name, id, disabled }) => {
          const option = new Option(name, id);
          option.disabled = !!disabled;
          return option;
        }));
      if (range) select.selectedIndex = 0;
      else select.value = styleId ?? "";
      select.disabled = this.busy && !(this.retainingLabel && select === this.formatDestination);
      management.hidden = !styleId || missing || !!draft;
      const [input, , remove] = management.children;
      const target = management.hidden ? "" : styleId;
      if (management.dataset.styleId !== target) {
        management.dataset.styleId = target;
        delete input.dataset.committed;
      }
      this.inspectRenameField(management, currentName ?? "", renameLabel, !management.hidden, kindLabels[kind]);
      remove.disabled = this.busy || management.hidden;
      remove.textContent = removeLabel;
      remove.setAttribute("aria-label", `${removeLabel}: ${currentName ?? ""} (${kindLabels[kind]})`);
      if (details) this.inspectStyleBindings(details, choices[index], draft);
      if (!form) return;
      const [name, create, update] = form.children;
      name.setAttribute("aria-label", nameLabel);
      name.placeholder = nameLabel;
      name.disabled = this.busy || !canCreate;
      create.textContent = createLabel;
      create.disabled = name.disabled || !name.value.trim();
      update.textContent = updateLabel;
      update.disabled = this.busy || !canUpdate;
    });
  }
  inspect() {
    this.syncChat();
    this.syncSlideNotesEditor();
    this.statuses.inspect();
    this.inspectExport();
    this.inspectLink();
    this.iconButton.disabled = !this.state || this.state.tour || this.busy;
    if (this.state?.tour) this.closeIconPicker();
    this.photoButton.disabled = this.iconButton.disabled;
    if (!this.state || this.state.tour) this.closePhotoPicker();
    this.replaceImageButton.hidden = !this.state?.imageTarget;
    this.replaceImageButton.disabled = this.replaceImageButton.hidden || this.busy;
    this.cropImageButton.hidden = !this.state?.imageCropWindow;
    this.cropImageButton.disabled = this.cropImageButton.hidden || this.busy;
    if (this.imageCropChoice && (this.cropImageButton.hidden || !this.currentImageChoice(this.imageCropChoice)))
      this.closeImageCrop();
    const row = this.selected();
    const targets = this.state?.instanceSwapTargets ?? [];
    this.instanceSwap.closest(".fields").hidden = !targets.length;
    this.instanceSwap.disabled = this.busy || !targets.length;
    if (targets.length) {
      const options = [new Option("", "", true, true), ...targets.map(({ id, name }) => new Option(name, id))];
      options[0].disabled = true;
      this.instanceSwap.replaceChildren(...options);
    }
    this.inspectPropertyControls();
    this.inspectLibrary();
    this.publishHistory(!!this.positionEdit(this.draft?.field) ||
      this.layoutFields.some(entry => this.layoutEdit(entry, row) !== undefined) ||
      this.gridTrackValue(row) !== undefined);
    this.updateSelectionName(row);
    this.layoutMode.parentElement.hidden = row?.layoutMode == null;
    this.layoutMode.disabled = this.layoutMode.parentElement.hidden || (this.busy && !this.editing);
    const mode = this.pendingEdits.findLast(edit => edit.layout?.field === "layoutMode" && edit.layout.id === row?.id);
    this.layoutMode.value = mode?.layout.value ?? row?.layoutMode ?? "";
    this.inspectVariableCollections();
    this.inspectVariableModes(row);
    this.inspectVariableBindings(row);
    this.inspectVector();
    this.inspectVariableValues();
    this.inspectSharedStyles(row);
    this.layoutWrap.hidden = row?.layoutWrap == null;
    this.layoutWrap.disabled = this.layoutWrap.hidden || (this.busy && !this.editing);
    const wrap = this.pendingEdits.findLast(edit => edit.layout?.field === "layoutWrap" && edit.layout.id === row?.id);
    this.layoutWrap.setAttribute("aria-pressed", String((wrap?.layout.value ?? row?.layoutWrap) === "WRAP"));
    this.inspectLayoutSizing(row);
    this.inspectGridTracks(row);
    const automatic = this.inspectFlexAlignment(row);
    const paired = !this.individualPadding &&
      layoutFieldValue(row, "paddingHorizontal") != null && layoutFieldValue(row, "paddingVertical") != null;
    this.paddingToggle.hidden = row?.paddingTop == null;
    this.paddingToggle.disabled = (this.busy && !this.editing) || this.paddingToggle.hidden;
    this.paddingToggle.setAttribute("aria-pressed", String(this.individualPadding));
    for (const entry of this.layoutFields) {
      const current = layoutFieldValue(row, entry.field);
      entry.group.hidden = current == null ||
        (entry.field === "itemSpacing" ? automatic :
          entry.field.startsWith("padding") && paddingPairs.has(entry.field) !== paired);
      entry.input.disabled = (this.busy && !this.editing) || entry.group.hidden;
      if (entry.input.disabled || entry.draft?.tab !== this.active || entry.draft?.id !== row?.id) {
        const pending = this.pendingEdits.findLast(edit => edit.layout?.field === entry.field && edit.layout.id === row?.id);
        entry.input.value = pending ? pending.layout.value : current ?? "";
      }
    }
    this.labelLayout(row);
    const positioned = this.state?.selection.map(id => findLayer(this.state.rows, id)).filter(Boolean) ?? [];
    this.fields.forEach((field, index) => {
      field.disabled = (this.busy && !this.editing) || !positioned.some(row => row.positionable);
      if (!field.disabled && this.draft?.field === field && this.currentPosition(this.draft)) return;
      const axis = index ? "y" : "x";
      const pending = this.pendingEdits.findLast(({ position }) =>
        position?.intent.axis === axis && this.currentPosition(position.draft));
      const values = positioned.map(row => row.positionable && pending
        ? pending.intent.value : row.panel?.[axis] ?? row[axis]);
      const mixed = values.some(value => value !== values[0]);
      field.toggleAttribute("data-mixed", mixed);
      field.placeholder = mixed ? spacingLabels[this.language][3] : "";
      field.value = mixed ? "" : values[0] ?? "";
    });
  }

  inspectExport() {
    const panel = this.find(".asset-export");
    const projection = this.state?.tour ? undefined : this.state?.exportSettings;
    panel.hidden = !projection;
    if (!projection) return;
    panel.disabled = this.busy;
    const { target, formats, settings, mixed, exportable } = projection;
    const canDownload = exportable && (target.scope !== "page" || this.state.rows.length > 0);
    const key = JSON.stringify([this.language, projection, canDownload]);
    if (key === this.exportControlsKey) return;
    this.exportControlsKey = key;
    const [heading, add, remove, formatLabel, scaleLabel, mixedLabel] = assetExportLabels[this.language];
    panel.querySelector("legend").textContent = heading;
    const edit = (op, options) => this.apply({ kind: "exportSetting", target, op, ...options });
    const addButton = panel.querySelector(".add-export");
    addButton.textContent = add;
    addButton.onclick = () => edit("add");
    const mixedNote = panel.querySelector(".mixed-export");
    mixedNote.textContent = mixedLabel;
    mixedNote.hidden = !mixed;
    const run = panel.querySelector(".run-export");
    run.textContent = heading;
    run.hidden = !settings.length;
    run.disabled = !canDownload;
    run.onclick = () => this.downloadExport(target);
    const rows = panel.querySelector(".export-rows");
    rows.replaceChildren(...settings.map((setting, index) => {
      const row = document.createElement("div");
      row.className = "export-row";
      const format = document.createElement("select");
      format.setAttribute("aria-label", formatLabel);
      for (const id of new Set([setting.format, ...formats])) {
        const option = new Option(id.toUpperCase(), id, false, id === setting.format);
        option.disabled = !formats.includes(id);
        format.add(option);
      }
      format.onchange = () => {
        const chosen = format.value;
        format.value = setting.format;
        edit("format", { index, format: chosen });
      };
      row.append(format);
      if (setting.size || setting.scale !== undefined) {
        const scale = document.createElement("input");
        scale.type = setting.size ? "text" : "number";
        scale.step = "any";
        scale.setAttribute("aria-label", scaleLabel);
        scale.readOnly = !!setting.size;
        scale.value = setting.size ? setting.size.value + (setting.size.type === "WIDTH" ? "w" : "h") : setting.scale;
        scale.onchange = () => {
          const value = scale.valueAsNumber;
          scale.value = setting.scale;
          if (Number.isFinite(value)) edit("scale", { index, scale: value });
        };
        row.append(scale);
      }
      const removeButton = document.createElement("button");
      removeButton.type = "button";
      removeButton.textContent = "−";
      removeButton.setAttribute("aria-label", remove);
      removeButton.onclick = () => edit("remove", { index });
      row.append(removeButton);
      return row;
    }));
  }
  downloadExport(target) {
    return this.run(async () => {
      const { revision, visit } = this.state;
      const tab = this.active;
      const worker = this.worker;
      const cancel = this.find(".cancel-export");
      const request = { op: "export", revision, visit, target };
      const { settings } = this.state.exportSettings;
      let file;
      cancel.textContent = cancelExportLabels[this.language];
      cancel.onclick = () => {
        // The request may still be waiting behind a preview.
        request.cancelled = cancel.disabled = true;
        worker.postMessage({ cancelExport: true });
      };
      cancel.disabled = cancel.hidden = false;
      this.exporting = true;
      try {
        file = await this.ask(worker, request);
        if (this.closed || worker.transferAbort.signal.aborted || this.active !== tab) return;
        // The worker may have finished before the request to cancel reached it.
        if (request.cancelled) return this.showRevision();
        const link = document.createElement("a");
        const url = URL.createObjectURL(new Blob([file.data], { type: file.mimeType }));
        try {
          link.href = url;
          link.download = file.fileName;
          link.click();
        } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
      } catch (error) {
        if (this.closed || worker.transferAbort.signal.aborted || this.active !== tab) return;
        if (request.cancelled) return this.showRevision();
        const svg = settings.every(setting => setting.format === "svg");
        recordLocalFailure("export", svg ? "svg" : "unknown", error);
        throw error;
      } finally {
        cancel.hidden = true;
        this.exporting = false;
      }
      if (file.warningSummary.length) {
        const label = assetExportLabels[this.language][6];
        this.notice(file.warningSummary.map(({ fileName, layers }) =>
          `${fileName} — ${label}: ${layers.join(", ")}`).join("\n"));
      } else this.showRevision();
    });
  }
  activeCanvas() {
    return this.panes[this.state.activePane ?? 0].canvas;
  }
  labelPanes() {
    const single = paneNames(this.language, "");
    for (const { section, activate, canvas, zoom, map } of this.panes) {
      const path = section.dataset.path;
      const labels = path ? paneNames(this.language, path) : single;
      zoom.options[1].text = single.fit;
      const [name, hide] = minimapLabels[this.language];
      map.setAttribute("aria-label", name);
      section.querySelector(".map-menu button").textContent = hide;
      zoom.querySelector('[value="pixel-snap"]').text = (this.pixelSnapOff ? "" : "✓  ") + pixelSnapLabels[this.language];
      const option = zoom.lastElementChild;
      option.text = this.hideMinimap ? name : hide;
      option.disabled = option.hidden = this.compact.matches;
      zoom.setAttribute("aria-label", labels.zoom);
      canvas.setAttribute("aria-label", labels.canvas);
      if (path) {
        activate.setAttribute("aria-label", labels.activate);
        section.querySelector(".close-pane").setAttribute("aria-label", labels.close);
      }
    }
    for (const divider of this.find("main").querySelectorAll(".divider"))
      divider.setAttribute("aria-label", paneNames(this.language, divider.dataset.path).resize);
  }
  layoutPanes() {
    const count = this.state.paneSelections?.length ?? 1;
    this.events.emit("canSplit", count < 4 && !this.state.tour);
    this.publishCanvasAids();
    this.find(".single-zoom").hidden = count !== 1 || this.state.tour;
    const tab = this.tabs.get(this.active);
    const key = JSON.stringify(this.state.layout);
    if (this.layoutTab !== this.active || this.layoutKey !== key) {
      this.pendingCommentFocus = null;
      this.cancelWheel();
      this.panes.forEach(resetMinimap);
      this.layoutTab = this.active;
      this.layoutKey = key;
      // A detached divider may never receive lostpointercapture.
      this.resizing = null;
      const saved = tab.ratios;
      const ratios = tab.ratios = new Map();
      let index = 0;
      const build = (node, path) => {
        const side = path.join(" ");
        if (!node?.children) {
          const { section, activate, zoom } = this.panes[index++];
          section.dataset.path = side;
          if (side) activate.after(zoom);
          else this.find(".single-zoom").append(zoom);
          section.hidden = false;
          section.querySelector(".pane-bar").hidden = count === 1;
          return { element: section, width: 160, height: 86 };
        }
        const pair = document.createElement("div");
        pair.className = node.down ? "pair stacked" : "pair";
        const divider = document.createElement("div");
        divider.className = "divider";
        divider.tabIndex = 0;
        divider.setAttribute("role", "separator");
        divider.dataset.path = side;
        divider.setAttribute("aria-orientation", node.down ? "horizontal" : "vertical");
        divider.setAttribute("aria-valuemin", 20);
        divider.setAttribute("aria-valuemax", 80);
        this.bindDivider(pair, divider, node, ratios, saved?.get(node.id) ?? 50);
        const sides = node.down ? ["top", "bottom"] : ["left", "right"];
        const [a, b] = node.children.map((child, i) => build(child, [...path, sides[i]]));
        pair.append(a.element, divider, b.element);
        // Reserve room for every header, including in repeated same-axis splits.
        const width = node.down ? Math.max(a.width, b.width) : a.width + 6 + b.width;
        const height = node.down ? a.height + 6 + b.height : Math.max(a.height, b.height);
        pair.style.minWidth = width + "px";
        pair.style.minHeight = height + "px";
        return { element: pair, width, height };
      };
      this.find("main").replaceChildren(this.find(".notices"), build(this.state.layout, []).element,
        this.find(".mode-tools"), this.find(".spec-source"),
        this.find(".statuses-dialog"), this.find(".status-menu"));
      this.dismissCommentMenu();
      this.closeCommentDelete();
      this.labelPanes();
    }
    this.panes.slice(0, count).forEach(({ section, activate }, index) => {
      const active = index === (this.state.activePane ?? 0);
      section.classList.toggle("current", active);
      activate.setAttribute("aria-pressed", active);
      activate.textContent = count > 1 ? this.state.panePages?.[index].name ?? this.state.pageName : "";
    });
  }
  bindSidebar(panel, index) {
    const shell = panel.parentElement;
    const side = index ? "right" : "left";
    const sign = index ? -1 : 1;
    const property = "--saved-" + side;
    const handle = document.createElement("div");
    handle.className = "sidebar-handle " + side;
    handle.dataset.testid = side + "-splitter-handle";
    handle.tabIndex = 0;
    handle.setAttribute("role", "separator");
    handle.setAttribute("aria-orientation", "vertical");
    handle.setAttribute("aria-controls", panel.id);
    handle.setAttribute("aria-labelledby", index ? "design-heading" : "layers-heading");
    if (index) panel.before(handle);
    else panel.after(handle);
    const measure = () => {
      const width = shell.getBoundingClientRect().width;
      const scaled = shell.classList.contains("scaled");
      const min = scaled ? Math.min(35, 1500 * parseFloat(getComputedStyle(shell).fontSize) / width) : 10;
      const max = scaled ? 35 : 30;
      const now = 100 * panel.getBoundingClientRect().width / width;
      return { width, min, max, now };
    };
    const update = () => {
      if (!handle.getClientRects().length) return;
      const { min, max, now } = measure();
      for (const [key, value] of Object.entries({ min, max, now }))
        handle.setAttribute("aria-value" + key, Math.round(value * 100) / 100);
    };
    this.sidebarObserver.observe(panel);
    const show = value => {
      if (value === null) this.host.style.removeProperty(property);
      else this.host.style.setProperty(property, value + "%");
      update();
    };
    const resize = (start, delta) => show(Math.max(start.min, Math.min(start.max, start.now + sign * delta)));
    const finish = start => {
      const { now } = measure();
      if (Math.abs(now - start.now) < 0.0001) return show(this.sidebarWidths[index]);
      this.sidebarWidths[index] = now;
      const font = parseFloat(getComputedStyle(shell).fontSize);
      const clamp = value => Math.max(10, Math.min(30, value));
      const left = this.sidebarWidths[0] ?? clamp(18 * font / 16);
      const right = this.sidebarWidths[1] ?? clamp(1600 * font / start.width);
      const layout = [left, 100 - left - right, right];
      try {
        localStorage.setItem(layoutKey, JSON.stringify(layout));
        localStorage.setItem(widthsKey, JSON.stringify({ widths: this.sidebarWidths, layout }));
      } catch {
        this.notice(settingsLabels[this.language].split("|")[10], true);
      }
    };
    let drag;
    handle.onkeydown = event => {
      if (drag || event.altKey || event.ctrlKey || event.metaKey) return;
      const step = event.shiftKey ? 100 : 10;
      const delta = { ArrowLeft: -step, ArrowRight: step, Home: -100, End: 100 }[event.key];
      if (typeof delta !== "number") return;
      event.preventDefault();
      const start = measure();
      resize(start, delta);
      finish(start);
    };
    handle.onpointerdown = event => {
      if (event.button !== 0 || drag) return;
      handle.setPointerCapture(event.pointerId);
      drag = { ...measure(), id: event.pointerId, x: event.clientX };
    };
    handle.onpointermove = event => {
      if (drag?.id === event.pointerId) resize(drag, 100 * (event.clientX - drag.x) / drag.width);
    };
    handle.onpointerup = event => {
      if (drag?.id !== event.pointerId) return;
      if (handle.getClientRects().length && measure().width === drag.width) finish(drag);
      else show(this.sidebarWidths[index]);
      drag = null;
    };
    handle.onlostpointercapture = () => {
      if (drag) show(this.sidebarWidths[index]);
      drag = null;
    };
    return update;
  }
  bindDivider(pair, divider, { id, down }, ratios, initial) {
    const setRatio = value => {
      const ratio = Math.max(20, Math.min(80, Math.round(value)));
      ratios.set(id, ratio);
      divider.setAttribute("aria-valuenow", ratio);
      pair.style.setProperty("--tracks", ratio + "fr 6px " + (100 - ratio) + "fr");
    };
    setRatio(initial);
    divider.onpointerdown = e => {
      if (e.button !== 0 || this.busy || this.drag || this.resizing || !this.state?.paneSelections) return;
      divider.setPointerCapture(e.pointerId);
      this.resizing = e.pointerId;
    };
    divider.onpointermove = e => {
      if (this.resizing !== e.pointerId || !this.state?.paneSelections) return;
      const rect = pair.getBoundingClientRect();
      const distance = down ? e.clientY - rect.top : e.clientX - rect.left;
      const span = down ? rect.height : rect.width;
      if (span > 6) setRatio(100 * (distance - 3) / (span - 6));
    };
    divider.onlostpointercapture = () => { this.resizing = null; };
    divider.onkeydown = e => {
      const [less, more] = down ? ["ArrowUp", "ArrowDown"] : ["ArrowLeft", "ArrowRight"];
      if (e.key !== less && e.key !== more) return;
      e.preventDefault();
      setRatio(ratios.get(id) + (e.key === less ? -5 : 5));
    };
  }
  syncMotionControl() {
    const [open, close, time, play, pause] = motionScrubLabels[this.language ?? "en"];
    this.motionControl.hidden = !this.state?.motionTarget;
    this.motionButton.textContent = this.motionScrub ? close : open;
    this.motionButton.setAttribute("aria-expanded", String(Boolean(this.motionScrub)));
    this.motionClock.hidden = !this.motionScrub;
    this.motionClock.querySelector("span").textContent = time;
    this.motionPlay.textContent = this.motionScrub && this.motionScrub.startedAt !== null ? pause : play;
  }
  syncBehaviourControl() {
    if (!this.behaviourButton) return;
    const [start, stop] = behaviourPlaybackLabels[this.language] ?? behaviourPlaybackLabels.en;
    const running = Boolean(this.behaviourPreview);
    this.behaviourButton.hidden = !this.state?.behaviourTarget || this.state.tour || Boolean(this.presentation);
    this.behaviourButton.textContent = running ? stop : start;
    this.behaviourButton.setAttribute("aria-pressed", String(running));
  }
  currentBehaviour(run) {
    const { state } = this;
    return !this.closed && this.behaviourPreview === run && this.active === run.tab &&
      this.worker === run.worker && state?.revision === run.revision && state.visit === run.visit &&
      state.page === run.page && (state.activePane ?? 0) === run.activePane &&
      state.behaviourTarget?.rootId === run.rootId && state.selection?.length === 1 &&
      state.selection[0] === run.rootId;
  }
  startBehaviourPreview() {
    const { behaviourTarget, page, visit, revision, activePane = 0, tour } = this.state ?? {};
    if (!behaviourTarget || !this.worker || this.drag || tour || this.presentation || this.behaviourPreview) return;
    const pane = this.panes[activePane];
    const viewport = this.motionViewport(pane);
    if (![viewport.x, viewport.y, viewport.scale].every(Number.isFinite) ||
        viewport.scale <= 0 || !viewport.width || !viewport.height) return;
    this.endMotionScrub(false);
    const runId = this.behaviourRunId = (this.behaviourRunId ?? 0) + 1;
    const { behaviourOverlay: overlay, canvas } = pane;
    const run = this.behaviourPreview = {
      runId, tab: this.active, worker: this.worker, rootId: behaviourTarget.rootId,
      page, visit, revision, activePane, viewport, overlay, canvas, canvasTab: canvas.tabIndex,
      buttons: new Map(), overlays: new Map(), triggers: [], pending: false, startedAt: null, time: 0, frame: null,
    };
    canvas.tabIndex = -1;
    overlay.hidden = false;
    this.syncBehaviourControl();
    this.paint();
    if (!this.currentBehaviour(run)) return;
    overlay.focus({ preventScroll: true });
    return this.requestBehaviour(run, "startBehaviour");
  }
  behaviourKey(event) {
    const run = this.behaviourPreview;
    if (!run || event.defaultPrevented || event.isComposing) return;
    if (event.key === "Tab" && run.dialog) {
      event.preventDefault();
      event.stopPropagation();
      const targets = this.dialogTargets(run.dialog);
      const active = run.overlay.getRootNode().activeElement;
      // An option is programmatically focused, outside the tab sequence.
      // Resume just after its trigger, including a delegated Button.
      if (run.dialog.children.has(active?.parentNode)) {
        const picker = [...run.overlays.values()].find(layer => layer.content === active.parentNode);
        const trigger = targets.findLastIndex(target => picker.targets.includes(target));
        if (trigger >= 0) targets.splice(trigger + 1, 0, active);
      }
      const index = targets.indexOf(active);
      const next = event.shiftKey ? (index <= 0 ? targets.length - 1 : index - 1) : (index + 1) % targets.length;
      (targets[next] ?? run.overlay).focus({ preventScroll: true });
      return;
    }
    if (event.key !== "Escape") return;
    if (event.target?.isContentEditable || event.target?.matches?.("input,textarea,select")) return;
    event.preventDefault();
    event.stopPropagation();
    const open = [...run.overlays.values()].filter(layer => layer.open && layer.shown &&
      (!run.dialog || layer === run.dialog || run.dialog.children.has(layer.content)));
    for (const layer of open) {
      if (!open.some(other => layer.children.has(other.content))) layer.escape();
    }
    if (open.length) return;
    this.endBehaviourPreview(true, true);
  }
  endBehaviourPreview(repaint = true, restoreFocus = false) {
    const run = this.behaviourPreview;
    if (!run) return;
    this.behaviourPreview = null;
    this.cancelBehaviourFrame(run);
    for (const layer of run.overlays.values()) layer.dispose();
    this.placeBehaviourDialog(run, null);
    run.bitmap?.close();
    run.canvas.tabIndex = run.canvasTab;
    run.overlay.hidden = true;
    run.overlay.replaceChildren();
    const { worker, runId, rootId, revision, visit, activePane } = run;
    void this.ask(worker, { op: "closeBehaviour", runId, rootId, revision, visit, activePane }).catch(() => {});
    this.syncBehaviourControl();
    if (repaint) this.paint();
    if (restoreFocus) (this.behaviourButton.hidden ? run.canvas : this.behaviourButton).focus({ preventScroll: true });
  }
  triggerBehaviour(run, path, type) {
    if (!this.currentBehaviour(run)) return;
    this.cancelBehaviourFrame(run);
    run.triggers.push({ path, type, at: performance.now() });
    void this.requestBehaviour(run);
  }
  cancelBehaviourFrame(run) {
    if (run.frame !== null) cancelAnimationFrame(run.frame);
    run.frame = null;
  }
  async requestBehaviour(run, op = "triggerBehaviour", now = performance.now()) {
    if (run.pending || !this.currentBehaviour(run) || (op === "triggerBehaviour" && !run.triggers.length)) return;
    run.pending = true;
    const { worker, runId, rootId, revision, visit, activePane, viewport } = run;
    const elapsed = at => run.startedAt === null ? run.time : Math.max(0, (at - run.startedAt) / 1000);
    const time = elapsed(now);
    const triggers = op === "triggerBehaviour" ? run.triggers.splice(0, 64).map(({ path, type, at }) =>
      ({ path, type, time: elapsed(at) })) : [];
    const currentSample = () => this.currentBehaviour(run) && (op !== "sampleBehaviour" || !run.triggers.length);
    try {
      const result = await this.ask(worker, { op, runId, rootId, revision, visit, activePane, viewport, triggers, time });
      if (!currentSample()) return;
      if (result.runId !== runId || result.rootId !== rootId || result.revision !== revision || result.visit !== visit)
        throw Error("Stale interaction preview");
      const bitmap = await createImageBitmap(new Blob([result.data], { type: "image/png" }));
      if (!currentSample()) return bitmap.close();
      run.time = result.time;
      if (result.time < result.duration) {
        if (result.restarted || run.startedAt === null) run.startedAt = performance.now();
      } else run.startedAt = null;
      run.bitmap?.close();
      run.bitmap = bitmap;
      this.placeBehaviourControls(run, result.controls);
      this.paint();
    } catch (error) {
      if (this.currentBehaviour(run)) {
        this.endBehaviourPreview(true, true);
        this.notice(error.message, true);
      }
    } finally {
      run.pending = false;
      if (this.currentBehaviour(run)) {
        if (run.triggers.length) void this.requestBehaviour(run);
        else if (run.startedAt !== null) {
          run.frame = requestAnimationFrame(now => {
            run.frame = null;
            void this.requestBehaviour(run, "sampleBehaviour", now);
          });
        }
      }
    }
  }
  placeBehaviourLayer(viewport, layer, bounds, parent = viewport) {
    if (!bounds) {
      layer.hidden = true;
      return;
    }
    const { scale } = viewport;
    const left = (bounds.x - viewport.x) * scale, top = (bounds.y - viewport.y) * scale;
    const width = bounds.width * scale, height = bounds.height * scale;
    layer.hidden = left >= viewport.width || top >= viewport.height || left + width <= 0 || top + height <= 0;
    Object.assign(layer.style, { left: (bounds.x - parent.x) * scale + "px",
      top: (bounds.y - parent.y) * scale + "px", width: width + "px", height: height + "px" });
    layer.style.clipPath = bounds.clip ?? "";
    layer.style.zIndex = bounds.zIndex ?? "";
  }
  bindBehaviourOverlay(run, control) {
    const { path, kind } = control;
    const dialog = kind === "dialog";
    const select = kind === "select";
    const press = kind !== "tooltip";
    const content = document.createElement("div");
    content.id = `preview-${kind}-${run.runId}-${run.overlays.size}`;
    content.style.position = "absolute";
    if (!dialog) content.setAttribute("role", select ? "listbox" : press ? "group" : "tooltip");
    // The content hit area sits below its interactive children in paint order.
    run.buttons.get(path).after(content);
    const listeners = new AbortController();
    let timer, hovered, focused;
    const dismiss = { dialog: "closeDialog", select: "closeSelect", popover: "closePopover", tooltip: "closeTooltip" };
    const setOpen = (open, choice) => {
      clearTimeout(timer);
      if (open === layer.open || (open && control.disabled)) return;
      layer.open = open;
      if (!open) layer.focusFirst = false;
      const activate = press ? "click" : "openTooltip";
      this.triggerBehaviour(run, path, open ? activate : choice ?? dismiss[kind]);
    };
    const inside = node => layer.targets.includes(node) || node === content || layer.children.has(node);
    const outside = event => {
      // The press that opens a parent must not dismiss its still-hidden child.
      if (press && !layer.shown) return;
      const path = event.composedPath();
      if (path.some(inside)) return;
      // Keep the parent containing the Dialog trigger open on backdrop dismissal.
      const inPreview = path.includes(run.overlay);
      if (inPreview && run.dialog && layer.children.has(run.dialog.content)) return;
      if (dialog && layer.open && inPreview) {
        event.preventDefault();
        layer.escape();
      } else setOpen(false);
    };
    const layer = {
      kind, content, targets: [], children: new Set(), open: control.open,
      escape(choice) {
        const active = run.overlay.getRootNode().activeElement;
        // The closed variant can delegate focus to a different Button.
        if (press && (inside(active) || content.contains(active) || dialog || choice)) layer.returnFrom = active;
        setOpen(false, choice);
      },
      dispose() {
        clearTimeout(timer);
        listeners.abort();
      },
    };
    run.overlays.set(path, layer);
    const capture = { capture: true, signal: listeners.signal };
    window.addEventListener("pointerdown", outside, capture);
    if (dialog) {
      content.addEventListener("pointerdown", event => event.preventDefault(), capture);
      window.addEventListener("focusin", event => {
        if (run.dialog !== layer || !layer.open) return;
        const targets = this.dialogTargets(layer);
        const active = event.composedPath()[0];
        if (layer.children.has(active.parentNode)) return;
        if (targets.length ? !targets.includes(active) : active !== run.overlay)
          (targets[0] ?? run.overlay).focus({ preventScroll: true });
      }, capture);
    }
    if (press) {
      const wrapper = run.buttons.get(path);
      if (select) {
        run.overlay.addEventListener("keydown", event => {
          if (control.disabled || event.isComposing || !layer.targets.includes(event.target)) return;
          const arrow = event.key === "ArrowDown" || event.key === "ArrowUp";
          if (!arrow && (event.target !== wrapper || (event.key !== "Enter" && event.key !== " "))) return;
          event.preventDefault();
          event.stopPropagation();
          if (layer.open && !arrow) return setOpen(false);
          layer.focusFirst = true;
          setOpen(true);
          if (!content.hidden) this.focusBehaviourOption(layer, "Home");
        }, capture);
        content.onkeydown = event => {
          if (event.isComposing || !layer.open) return;
          if (event.key === "Enter" || event.key === " ") event.target.click();
          else if (!this.focusBehaviourOption(layer, event.key)) return;
          event.preventDefault();
          event.stopPropagation();
        };
      }
      // Keep the padding of a delegated trigger clickable without giving
      // the wrapper a second focus stop.
      wrapper.addEventListener("pointerdown", event => {
        if (wrapper.tabIndex === -1) event.preventDefault();
      }, capture);
      // Native buttons synthesize one click for Enter or Space, including
      // when a Button nested in the trigger owns its keyboard activation.
      run.overlay.addEventListener("click", event => {
        if (!control.disabled && layer.targets.includes(event.target)) setOpen(dialog || !layer.open);
      }, capture);
      return;
    }
    // A Button can move into or out of the trigger when the variant changes.
    // Release the original target even after it moves. Check the other hold
    // against the live layout since a focused or hovered Button can join it.
    run.overlay.addEventListener("pointerenter", event => {
      if (!inside(event.target)) return;
      hovered = event.target;
      if (inside(event.relatedTarget)) return;
      clearTimeout(timer);
      if (event.target === content) setOpen(true);
      else if (!layer.open) timer = setTimeout(() => setOpen(true), 300);
    }, capture);
    run.overlay.addEventListener("pointerleave", event => {
      if (event.target !== hovered && !inside(event.target)) return;
      hovered = null;
      if (!inside(event.relatedTarget) && !inside(run.overlay.getRootNode().activeElement)) setOpen(false);
    }, capture);
    run.overlay.addEventListener("focus", event => {
      if (!inside(event.target)) return;
      focused = event.target;
      setOpen(true);
    }, capture);
    run.overlay.addEventListener("blur", event => {
      if (event.target !== focused && !inside(event.target)) return;
      focused = null;
      if (!inside(event.relatedTarget) && !content.matches(":hover") &&
          !layer.targets.some(target => target.matches(":hover"))) setOpen(false);
    }, capture);
  }
  dialogTargets(layer) {
    return [...layer.children].filter(node => !node.hidden && !node.disabled && node.tabIndex >= 0);
  }
  focusBehaviourOption(layer, key) {
    const items = [...layer.content.children].filter(item => !item.hidden);
    if (!items.length) return false;
    const active = items.indexOf(layer.content.getRootNode().activeElement);
    let index;
    if (key === "Home") index = 0;
    else if (key === "End") index = items.length - 1;
    else if (key === "ArrowDown") index = (active + 1) % items.length;
    else if (key === "ArrowUp") index = (active + items.length - 1) % items.length;
    else return false;
    layer.focusFirst = false;
    items[index].focus({ preventScroll: true });
    return true;
  }
  placeBehaviourOptions(run, layer, control) {
    const { content } = layer;
    if (content.hidden || !control.options.length) {
      content.replaceChildren();
      return;
    }
    // The option hit areas live inside their listbox. Keep stable nodes
    // through worker repaints so moving focus does not reset the cursor.
    const { viewport } = run;
    for (const [index, item] of control.options.entries()) {
      let option = content.children[index];
      if (!option) {
        option = document.createElement("div");
        option.tabIndex = -1;
        option.setAttribute("role", "option");
        content.append(option);
      }
      option.setAttribute("aria-label", item.text);
      option.setAttribute("aria-selected", String(item.path === control.selected));
      option.setAttribute("aria-disabled", String(control.disabled));
      option.onclick = control.disabled ? null : () => layer.escape({ option: item.path });
      this.placeBehaviourLayer(viewport, option, item.bounds, control.contentBounds);
    }
  }
  placeBehaviourDialog(run, dialog) {
    // All hit targets share the raster's coordinate system. Use their
    // common container as the focus scope, leaving only panel controls live.
    const { overlay } = run;
    if (!dialog && !run.dialog) return;
    run.dialog = dialog;
    for (const child of overlay.children)
      child.inert = Boolean(dialog && child !== dialog.content && !dialog.children.has(child));
    if (!dialog) {
      for (const attr of ["role", "aria-modal", "aria-label", "aria-description"]) overlay.removeAttribute(attr);
      return;
    }
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");
    overlay.setAttribute("aria-label", dialog.title);
    if (dialog.description) overlay.setAttribute("aria-description", dialog.description);
    else overlay.removeAttribute("aria-description");
    const targets = this.dialogTargets(dialog);
    const active = overlay.getRootNode().activeElement;
    if (dialog.open && !targets.includes(active) && !dialog.children.has(active?.parentNode))
      (targets[0] ?? overlay).focus({ preventScroll: true });
  }
  placeBehaviourControls(run, controls) {
    const { overlay, buttons, viewport } = run;
    const active = overlay.getRootNode?.().activeElement;
    for (const control of controls) {
      const { path, kind, name, disabled, invalid, checked, bounds } = control;
      let button = buttons.get(path);
      if (!button) {
        button = document.createElement("button");
        button.type = "button";
        const trigger = type => {
          this.triggerBehaviour(run, path, type);
          // The raster's hit targets are siblings in the DOM. Mirror the
          // embedded control's interaction on its trigger frame. The click
          // listener already handles activation once for the whole frame.
          if (type === "click") return;
          for (const [owner, layer] of run.overlays) {
            if (layer.kind !== "tooltip" && owner !== path && layer.targets.includes(button))
              this.triggerBehaviour(run, owner, type);
          }
        };
        button.onpointerenter = () => trigger("pointerEnter");
        button.onpointerleave = () => trigger("pointerLeave");
        button.onpointerdown = event => { if (event.button === 0) trigger("pointerDown"); };
        button.onpointerup = event => { if (event.button === 0) trigger("pointerUp"); };
        button.onpointercancel = () => trigger("pointerCancel");
        button.onfocus = () => { if (button.matches(":focus-visible")) trigger("focusVisible"); };
        button.onblur = () => trigger("blur");
        if (kind === "button" || kind === "switch") button.onclick = () => { if (!button.disabled) trigger("click"); };
        if (kind === "switch") button.setAttribute("role", "switch");
        overlay.append(button);
        buttons.set(path, button);
      }
      this.placeBehaviourLayer(viewport, button, bounds);
      button.setAttribute("aria-label", name || path || kind);
      button.disabled = disabled;
      if (invalid) button.setAttribute("aria-invalid", "true");
      else button.removeAttribute("aria-invalid");
      if (kind === "switch") button.setAttribute("aria-checked", String(checked));
      // An authored-open panel can replace its trigger completely.
      if ((kind === "popover" || kind === "dialog" || kind === "tooltip" || kind === "select") && !run.overlays.has(path))
        this.bindBehaviourOverlay(run, control);
    }
    let dialog;
    for (const control of controls) {
      const layer = run.overlays.get(control.path);
      if (!layer) continue;
      const { content, children } = layer;
      const press = control.kind !== "tooltip";
      const button = buttons.get(control.path);
      const targets = [button];
      children.clear();
      for (const [path, child] of buttons) {
        if (control.trigger && path.startsWith(control.trigger + "/")) targets.push(child);
        if (control.content && path.startsWith(control.content + "/")) {
          children.add(child);
          const nested = run.overlays.get(path);
          if (nested) children.add(nested.content);
        }
      }
      // Wait for viewport placement before delegating the tab stop. Keep
      // focus on a wrapper that opened the overlay by keyboard.
      const delegate = !button.matches(":focus") &&
        targets.some(child => child !== button && !child.hidden && !child.disabled);
      if (press) button.tabIndex = delegate ? -1 : 0;
      if (delegate) {
        if (!press) button.disabled = true;
        button.setAttribute("aria-hidden", "true");
      } else button.removeAttribute("aria-hidden");
      for (const previous of layer.targets) {
        if (targets.includes(previous)) continue;
        previous.removeAttribute("aria-expanded");
        previous.removeAttribute("aria-describedby");
        previous.removeAttribute("aria-haspopup");
        previous.removeAttribute("aria-controls");
      }
      layer.targets = targets;
      this.placeBehaviourLayer(viewport, content, control.contentBounds);
      layer.shown = press ? control.shown : !button.hidden || !content.hidden;
      if (control.kind === "dialog") {
        if (control.open && layer.shown) {
          dialog = layer;
          layer.title = control.title || control.name || control.path;
          layer.description = control.description;
        }
      } else if (control.kind === "select") {
        content.setAttribute("aria-label", control.name || control.path);
        this.placeBehaviourOptions(run, layer, control);
      } else content.setAttribute("aria-label", control.description || "");
      for (const target of targets) {
        target.setAttribute("aria-expanded", String(control.open));
        if (press) {
          target.setAttribute("aria-haspopup", control.kind === "select" ? "listbox" : "dialog");
          target.setAttribute("aria-controls", content.id);
        } else if (control.open) target.setAttribute("aria-describedby", content.id);
        else target.removeAttribute("aria-describedby");
      }
    }
    this.placeBehaviourDialog(run, dialog);
    for (const control of controls) {
      const layer = run.overlays.get(control.path);
      if (layer?.focusFirst && control.open) this.focusBehaviourOption(layer, "Home");
      if (layer?.returnFrom && !control.open) {
        if (active === layer.returnFrom)
          layer.targets.find(target => !target.hidden && !target.disabled && target.tabIndex >= 0)?.focus({ preventScroll: true });
        layer.returnFrom = null;
      }
    }
  }
  motionViewport(pane) {
    const { canvas, left, top, scale } = pane;
    return { x: -left / scale, y: -top / scale, scale,
      width: canvas.clientWidth, height: canvas.clientHeight };
  }
  currentMotion(scrub) {
    const { state } = this;
    return !this.closed && this.motionScrub === scrub && this.active === scrub.tab &&
      this.worker === scrub.worker && state?.revision === scrub.revision && state.visit === scrub.visit &&
      state.page === scrub.page && (state.activePane ?? 0) === scrub.activePane &&
      state.motionTarget?.frameId === scrub.frameId;
  }
  startMotionScrub() {
    const { motionTarget, page, visit, revision, activePane = 0 } = this.state;
    if (!motionTarget || this.drag) return;
    const viewport = this.motionViewport(this.panes[activePane]);
    if (![viewport.x, viewport.y, viewport.scale].every(Number.isFinite) ||
        !viewport.width || !viewport.height) return;
    const repaint = Boolean(this.presentation || this.behaviourPreview);
    this.endBehaviourPreview(false);
    this.endPresentation(false);
    const { frameId, duration, autoplay, loop } = motionTarget;
    const scrub = this.motionScrub = {
      tab: this.active, worker: this.worker, page, visit, revision, activePane,
      frameId, viewport, duration, loop, time: 0, seek: 0, startedAt: null, frame: null,
    };
    this.motionRange.max = duration;
    this.motionRange.value = 0;
    if (autoplay) this.startMotionPlayback(scrub);
    else {
      this.syncMotionControl();
      this.requestMotion(scrub);
    }
    this.motionRange.focus();
    if (repaint) this.paint();
  }
  startMotionPlayback(scrub) {
    if (!this.currentMotion(scrub)) return;
    if (scrub.time >= scrub.duration) {
      scrub.time = 0;
      scrub.seek++;
    }
    scrub.startedAt = performance.now() - scrub.time * 1000;
    const step = () => {
      scrub.frame = null;
      if (!this.currentMotion(scrub) || scrub.startedAt === null) return;
      const elapsed = Math.max(0, (performance.now() - scrub.startedAt) / 1000);
      scrub.time = scrub.loop ? elapsed % scrub.duration : Math.min(elapsed, scrub.duration);
      this.motionRange.value = scrub.time;
      if (!scrub.loop && elapsed >= scrub.duration) {
        this.stopMotionPlayback(scrub);
        this.syncMotionControl();
      } else scrub.frame = requestAnimationFrame(step);
      this.requestMotion(scrub);
    };
    this.motionRange.value = scrub.time;
    this.syncMotionControl();
    scrub.frame = requestAnimationFrame(step);
    this.requestMotion(scrub);
  }
  stopMotionPlayback(scrub) {
    if (scrub.frame !== null) cancelAnimationFrame(scrub.frame);
    scrub.frame = scrub.startedAt = null;
  }
  endMotionScrub(repaint = true) {
    const scrub = this.motionScrub;
    if (!scrub) return;
    this.motionScrub = null;
    this.stopMotionPlayback(scrub);
    scrub.bitmap?.close();
    delete this.motionClock.dataset.time;
    this.syncMotionControl();
    if (repaint) this.paint();
  }
  async requestMotion(scrub) {
    const { time, seek, viewport, frameId, revision, visit, activePane, worker } = scrub;
    if (worker.motionPending || !this.currentMotion(scrub)) return;
    worker.motionPending = true;
    const currentSample = () => this.currentMotion(scrub) && scrub.seek === seek &&
      (scrub.startedAt !== null || scrub.time === time);
    try {
      const result = await this.ask(worker, { op: "scrubMotion", frameId, revision, visit, activePane, time, viewport });
      if (!currentSample()) return;
      if (result.frameId !== frameId || result.revision !== revision || result.visit !== visit || result.time !== time)
        throw Error("Stale motion sample");
      const bitmap = await createImageBitmap(new Blob([result.data], { type: "image/png" }));
      if (!currentSample()) return bitmap.close();
      scrub.bitmap?.close();
      scrub.bitmap = bitmap;
      this.motionClock.dataset.time = time;
      this.paint();
    } catch (error) {
      if (currentSample()) {
        this.endMotionScrub();
        this.notice(error.message, true);
      }
    } finally {
      worker.motionPending = false;
      this.resumeMotionSampling(worker, scrub, seek, time);
    }
  }
  bindPresentationControl() {
    this.presentationControl = this.find(".presentation-control");
    this.presentationButton = this.presentationControl.querySelector("button");
    this.presentationBar = this.find("#presentation-bar");
    this.presentationPrev = this.presentationBar.querySelector(".presentation-prev");
    this.presentationNext = this.presentationBar.querySelector(".presentation-next");
    this.presentationSlide = this.presentationBar.querySelector(".presentation-slide");
    this.presentationPlay = this.presentationBar.querySelector(".presentation-play");
    this.presentationSpeaker = this.presentationBar.querySelector(".presentation-speaker");
    this.presentationRange = this.presentationBar.querySelector("input");
    this.presentationNotes = this.presentationBar.querySelector(".presentation-notes");
    this.slideFilmstrip = this.find(".slide-filmstrip");
    this.slideStageHeader = this.find(".slide-filmstrip-header");
    this.slideStageToggle = this.find(".slide-stage-toggle");
    this.slideStageToggle.onclick = () => {
      if (this.slideStageHeader.hidden || this.slideStageToggle.disabled || this.busy || this.presentation || this.drag) return;
      const tab = this.tabs.get(this.active);
      if (tab.slideStage) this.setSlideStage(tab, null);
      else {
        const deck = this.state.deckSlideEditorRows;
        const slide = deck.find(item => item.id === this.slideNotesTarget?.id) ?? deck[0];
        if (slide) this.setSlideStage(tab, slide);
      }
      this.syncSlideNotesEditor();
      this.paint();
    };
    this.slideNotesEditor = this.find(".slide-notes-editor");
    this.slideNotesPicker = this.find(".slide-notes-editor select");
    this.slideNotesField = this.find(".slide-notes-editor textarea");
    this.slideResizeEditor = this.find(".slide-resize-editor");
    this.slideSizePreset = this.find(".slide-size-preset");
    this.slideWidth = this.find(".slide-width");
    this.slideHeight = this.find(".slide-height");
    this.slideScaleContent = this.find(".slide-scale-content input");
    this.slideResize = this.find(".slide-resize");
    this.slideSizePreset.onchange = async () => {
      const value = this.slideSizePreset.value;
      const preset = slideSizePresets.find(({ id }) => id === value);
      if (!preset) return;
      const target = this.slideNotesTarget;
      const fit = this.slideScaleContent.checked ? "scale" : "constraints";
      if (this.slideNotesCommit) await this.slideNotesCommit;
      const current = this.slideNotesTarget;
      if (!target || target.tab !== current?.tab || target.page !== current.page || target.visit !== current.visit ||
          target.id !== current.id || target.width !== current.width || target.height !== current.height ||
          value !== this.slideSizePreset.value) return;
      if (!current.canResize || this.presentation || this.busy || this.slideSizePreset.disabled ||
          (preset.width === current.width && preset.height === current.height)) return;
      return this.apply({ kind: "slideResize", id: target.id, width: preset.width, height: preset.height, fit });
    };
    this.slideWidth.oninput = this.slideHeight.oninput = () => this.syncSlideResizeAction();
    this.slideResize.onclick = async () => {
      const target = this.slideNotesTarget;
      const { value: widthValue, valueAsNumber: width } = this.slideWidth;
      const { value: heightValue, valueAsNumber: height } = this.slideHeight;
      const fit = this.slideScaleContent.checked ? "scale" : "constraints";
      if (this.slideNotesCommit) await this.slideNotesCommit;
      const current = this.slideNotesTarget;
      if (!target || target.tab !== current?.tab || target.page !== current.page || target.visit !== current.visit ||
          target.id !== current.id || target.width !== current.width || target.height !== current.height ||
          widthValue !== this.slideWidth.value || heightValue !== this.slideHeight.value) return;
      if (!current.canResize || this.presentation || this.busy || this.slideResize.disabled ||
          !Number.isFinite(width) || !Number.isFinite(height) || width < 1 || height < 1 ||
          (width === current.width && height === current.height)) return;
      return this.apply({ kind: "slideResize", id: target.id, width, height, fit });
    };
    this.slideAddFirst = this.find(".slide-add-first");
    this.slideAdd = this.find(".slide-add");
    this.slideDuplicate = this.find(".slide-duplicate");
    this.slideDelete = this.find(".slide-delete");
    this.slideSkipButton = this.find(".slide-skip");
    this.slideMoves = this.find(".slide-moves");
    this.slideEarlier = this.find(".slide-earlier");
    this.slideLater = this.find(".slide-later");
    this.slidePreviousRow = this.find(".slide-previous-row");
    this.slideNextRow = this.find(".slide-next-row");
    this.slideDestination = this.find(".slide-destination");
    this.slideDestination.onchange = () => this.syncSlideNotesEditor();
    this.slideBefore = this.find(".slide-before");
    this.slideAfter = this.find(".slide-after");
    this.slideNewRow = this.find(".slide-new-row");
    this.slideRowPosition = this.find(".slide-row-position");
    this.slideRowPosition.onchange = () => this.syncSlideNotesEditor();
    this.slideNotesPicker.onchange = () => this.syncSlideNotesEditor(this.slideNotesPicker.value);
    this.slideNotesField.onchange = async () => {
      const target = this.slideNotesTarget;
      if (!target || this.presentation || this.busy || this.slideNotesField.disabled) return;
      const { id } = target, notes = this.slideNotesField.value;
      if (notes === target.notes) return;
      this.slideNotesField.value = target.notes;
      const commit = this.apply({ kind: "slideNotes", id, notes });
      this.slideNotesCommit = commit;
      try { await commit; }
      finally { if (this.slideNotesCommit === commit) this.slideNotesCommit = null; }
    };
    const editSlide = async (button, field, side) => {
      const target = this.slideNotesTarget;
      if (this.slideNotesCommit) await this.slideNotesCommit;
      const current = this.slideNotesTarget;
      if (!target || target.tab !== current?.tab || target.page !== current.page || target.visit !== current.visit ||
          target.id !== current.id || target[field] !== current[field]) return;
      if (typeof target.skipped !== "boolean" || this.presentation || this.busy || button.disabled) return;
      if (field === "add") return this.apply({ kind: "slideAdd", id: target.id });
      if (field === "duplicate") return this.apply({ kind: "slideDuplicate", id: target.id });
      if (field === "delete") return this.apply({ kind: "slideDelete", id: target.id });
      if (field === "besideId")
        return this.apply({ kind: "slideMoveRow", id: target.id, besideId: target.besideId, side });
      if (field === "beforeId") return this.apply({ kind: "slideNewRow", id: target.id,
        ...(target.beforeId && { beforeId: target.beforeId }) });
      if (field === "previousRowEndId" || field === "nextRowEndId")
        return this.apply({ kind: "slideMoveRow", id: target.id, afterId: target[field] });
      if (field !== "skipped") return this.apply({ kind: "slideReorder", id: target.id, besideId: target[field] });
      return this.apply({ kind: "slideSkip", id: target.id, skipped: !target.skipped });
    };
    this.slideAddFirst.onclick = () => {
      if (this.slideAddFirst.hidden || this.slideAddFirst.disabled || this.busy || this.presentation) return;
      return this.apply({ kind: "slideAddFirst" });
    };
    this.slideAdd.onclick = () => editSlide(this.slideAdd, "add");
    this.slideDuplicate.onclick = () => editSlide(this.slideDuplicate, "duplicate");
    this.slideDelete.onclick = () => editSlide(this.slideDelete, "delete");
    this.slideSkipButton.onclick = () => editSlide(this.slideSkipButton, "skipped");
    this.slideEarlier.onclick = () => editSlide(this.slideEarlier, "earlierId");
    this.slideLater.onclick = () => editSlide(this.slideLater, "laterId");
    this.slidePreviousRow.onclick = () => editSlide(this.slidePreviousRow, "previousRowEndId");
    this.slideNextRow.onclick = () => editSlide(this.slideNextRow, "nextRowEndId");
    this.slideBefore.onclick = () => editSlide(this.slideBefore, "besideId", "before");
    this.slideAfter.onclick = () => editSlide(this.slideAfter, "besideId", "after");
    this.slideNewRow.onclick = () => editSlide(this.slideNewRow, "beforeId");
    this.presentationButton.onclick = async () => {
      const tab = this.active;
      if (this.slideNotesCommit) await this.slideNotesCommit;
      if (this.closed || this.active !== tab) return;
      if (this.presentation) this.endPresentation();
      else this.startPresentation();
    };
    this.presentationPrev.onclick = () => this.stepPresentation(-1);
    this.presentationNext.onclick = () => this.stepPresentation(1);
    this.presentationSpeaker.onclick = () => this.openSpeakerWindow();
    this.presentationPlay.onclick = () => {
      const pres = this.presentation;
      if (pres?.transition) {
        const transition = pres.transition;
        if (transition.time >= transition.duration) return;
        transition.playing = !transition.playing;
        transition.startedAt = null;
        pres.seek++;
        this.stopPresentationPlayback(pres);
        this.syncPresentationControl();
        this.requestPresentation(pres);
        return;
      }
      if (!pres || !pres.slide.duration) return;
      if (pres.startedAt === null) this.startPresentationPlayback(pres);
      else {
        this.stopPresentationPlayback(pres);
        this.syncPresentationControl();
      }
    };
    this.presentationRange.oninput = () => {
      const pres = this.presentation;
      const time = this.presentationRange.valueAsNumber;
      if (!pres || !Number.isFinite(time)) return;
      if (pres.transition) this.cancelPresentationTransition(pres);
      this.stopPresentationPlayback(pres);
      pres.time = Math.min(Math.max(time, 0), pres.slide.duration);
      pres.seek++;
      this.syncPresentationControl();
      this.requestPresentation(pres);
    };
    this.presentationBar.onkeydown = event => {
      const onRange = event.target === this.presentationRange;
      if (event.key === "Escape") {
        this.endPresentation();
        this.presentationButton.focus();
      } else if (event.altKey || event.ctrlKey || event.metaKey) return;
      else if (event.key === "ArrowRight" || event.key === "PageDown" || (!onRange && event.key === "ArrowDown"))
        this.stepPresentation(1);
      else if (event.key === "ArrowLeft" || event.key === "PageUp" || (!onRange && event.key === "ArrowUp"))
        this.stepPresentation(-1);
      else if (event.key === " " || event.key === "Enter") {
        if (onRange || event.target?.tagName === "BUTTON" || event.target?.tagName === "INPUT") return;
        this.stepPresentation(1);
      } else if (!onRange && (event.key === "Home" || event.key === "End")) {
        const pres = this.presentation;
        if (!pres || !this.currentPresentation(pres)) return;
        this.goToPresentationSlide(event.key === "Home" ? 0 : this.state.presentationSlides.slides.length - 1);
      } else return;
      event.preventDefault();
      event.stopPropagation();
    };
  }
  currentSlideFilmstripDrag(drag) {
    const state = this.state;
    return state && !this.closed && !this.presentation && !this.slideFilmstrip.hidden &&
      drag.tab === this.active && drag.worker === this.worker && drag.page === state.page &&
      drag.visit === state.visit && drag.revision === state.revision && drag.activePane === (state.activePane ?? 0);
  }
  cancelSlideFilmstripDrag() {
    this.slideFilmstripDrag?.cleanup();
    this.slideFilmstripDrag = null;
  }
  startSlideFilmstripDrag(event, item) {
    if (event.button !== 0 || this.slideFilmstripDrag) return;
    this.suppressSlideFilmstripClick = false;
    if (event.pointerType === "touch") return;
    const state = this.state, id = item.dataset.slideId;
    const source = state?.deckSlideEditorRows?.find(slide => slide.id === id);
    if (!source?.canInsertRow || item.hidden || (this.busy && !this.slideNotesCommit) ||
        !this.slideFilmstripItems?.includes(item)) return;
    const { page, visit, revision, activePane = 0 } = state;
    const drag = { tab: this.active, worker: this.worker, page, visit, revision, activePane };
    if (!this.currentSlideFilmstripDrag(drag)) return;
    const { pointerId, clientX, clientY } = event;
    let lastX = clientX, lastY = clientY;
    let moved = false, released = false, hit;
    const clearDrop = () => {
      if (hit) delete hit.dataset.drop;
      hit = null;
    };
    const targetAt = (x, y) => {
      const option = this.host.shadowRoot.elementFromPoint(x, y)
        ?.closest(".slide-filmstrip [data-slide-id]");
      if (!option || option.hidden || option === item || !this.slideFilmstripItems?.includes(option)) return;
      const target = this.state.deckSlideEditorRows.find(slide => slide.id === option.dataset.slideId);
      if (!target?.canInsertRow) return;
      const { top, height } = option.getBoundingClientRect();
      const side = y < top + height / 2 ? "before" : "after";
      if (target.id === (side === "before" ? source.laterId : source.earlierId)) return;
      return { option, besideId: target.id, side };
    };
    const canUpdateDrop = () => this.currentSlideFilmstripDrag(drag) && (!this.busy || this.slideNotesCommit);
    const updateDrop = () => {
      clearDrop();
      const target = targetAt(lastX, lastY);
      if (!target) return;
      hit = target.option;
      hit.dataset.drop = target.side;
    };
    const move = event => {
      if (released || event.pointerId !== pointerId) return;
      if (event.buttons === 0 || !canUpdateDrop()) return cancel();
      lastX = event.clientX;
      lastY = event.clientY;
      if (!moved && Math.hypot(lastX - clientX, lastY - clientY) < 4) return;
      moved = this.suppressSlideFilmstripClick = true;
      updateDrop();
    };
    const scroll = () => {
      if (!moved || released) return;
      if (!canUpdateDrop()) return cancel();
      updateDrop();
    };
    const cancel = () => this.cancelSlideFilmstripDrag();
    const finish = async event => {
      if (released || event.pointerId !== pointerId) return;
      released = true;
      const target = event.type === "pointerup" && moved &&
        this.currentSlideFilmstripDrag(drag) && targetAt(event.clientX, event.clientY);
      clearDrop();
      if (!target) return cancel();
      if (this.slideNotesCommit) await this.slideNotesCommit;
      if (this.slideFilmstripDrag !== drag) return;
      cancel();
      if (this.busy || !this.currentSlideFilmstripDrag(drag)) return;
      await this.apply({ kind: "slideMoveRow", id, besideId: target.besideId, side: target.side });
      if (this.currentSlideFilmstripDrag({ ...drag, revision: revision + 1 }) && this.slideNotesTarget?.id === id)
        this.slideFilmstripItems.find(option => option.dataset.slideId === id)?.focus();
    };
    const key = event => {
      if (event.key !== "Escape") return;
      if (moved) {
        event.preventDefault();
        event.stopPropagation();
      }
      cancel();
    };
    drag.cleanup = () => {
      clearDrop();
      this.slideFilmstrip.removeEventListener("scroll", scroll);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", finish);
      window.removeEventListener("pointercancel", finish);
      window.removeEventListener("keydown", key, true);
      window.removeEventListener("blur", cancel);
    };
    this.slideFilmstripDrag = drag;
    this.slideFilmstrip.addEventListener("scroll", scroll);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", finish);
    window.addEventListener("pointercancel", finish);
    window.addEventListener("keydown", key, true);
    window.addEventListener("blur", cancel);
  }
  setSlideFilmstripFold(rowId, folded) {
    const current = this.slideFilmstripFold;
    if (this.slideFilmstrip.hidden || this.presentation || current.folded.has(rowId) === folded) return;
    this.cancelSlideFilmstripDrag();
    if (folded) current.folded.add(rowId);
    else current.folded.delete(rowId);
    this.syncSlideFilmstrip(this.state.deckSlideEditorRows, this.slideNotesTarget?.id);
  }
  slideFilmstripFoldKey(event, rowId) {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey ||
        (event.key !== "ArrowLeft" && event.key !== "ArrowRight")) return false;
    event.preventDefault();
    event.stopPropagation();
    this.setSlideFilmstripFold(rowId, event.key === "ArrowLeft");
    return true;
  }
  syncSlideFilmstrip(slides, picked, revealPicked = false) {
    const strip = this.slideFilmstrip;
    strip.hidden = !slides.length;
    if (this.slideFilmstripDrag && !this.currentSlideFilmstripDrag(this.slideFilmstripDrag))
      this.cancelSlideFilmstripDrag();
    if (strip.hidden) {
      if (this.slideFilmstripItems) strip.replaceChildren();
      this.slideFilmstripOptions = this.slideFilmstripItems = null;
      this.slideFilmstripGroups = this.slideFilmstripVisibleItems = null;
      this.slideFilmstripPreviews = null;
      return;
    }
    const { page, visit, revision, activePane = 0 } = this.state;
    const foldScope = this.slideFilmstripFold;
    if (foldScope?.tab !== this.active || foldScope?.worker !== this.worker || foldScope?.page !== page)
      this.slideFilmstripFold = { tab: this.active, worker: this.worker, page, folded: new Set() };
    const current = this.slideFilmstripFold;
    const { folded } = current;
    const reveal = new Set(this.state.selection.filter(id => !current.selection?.has(id)));
    current.selection = new Set(this.state.selection);
    if (revealPicked) reveal.add(picked);
    const counts = new Map();
    for (const { id, rowId } of slides) {
      const column = counts.get(rowId) ?? 0;
      counts.set(rowId, column + 1);
      if (column && reveal.has(id) && folded.delete(rowId)) this.cancelSlideFilmstripDrag();
    }
    const language = this.language ?? "en";
    const options = JSON.stringify([language, slides.map(({ id, name, rowId, rowNumber, skipped }) => [id, name, rowId, rowNumber, skipped])]);
    if (this.slideFilmstripOptions !== options) {
      this.cancelSlideFilmstripDrag();
      const [title, skippedLabel] = slideFilmstripLabels[language] ?? slideFilmstripLabels.en;
      const [rowLabel] = slideRowLabels[language] ?? slideRowLabels.en;
      const { slideLabel } = speakerNotesLabels(language);
      const groups = new Map();
      const items = slides.map(({ id, name, rowId, rowNumber, skipped }, index) => {
        if (!groups.has(rowId)) {
          const group = document.createElement("div");
          const canFold = counts.get(rowId) > 1;
          const header = document.createElement(canFold ? "button" : "span");
          const label = `${rowLabel} ${rowNumber.toLocaleString(language)}`;
          group.setAttribute("role", "group");
          group.setAttribute("aria-label", label);
          if (canFold) {
            header.type = "button";
            header.className = "slide-filmstrip-disclosure";
            header.onclick = () => {
              if (this.slideFilmstripGroups?.get(rowId)?.header === header)
                this.setSlideFilmstripFold(rowId, !this.slideFilmstripFold.folded.has(rowId));
            };
            header.onkeydown = event => {
              if (this.slideFilmstripGroups?.get(rowId)?.header === header) this.slideFilmstripFoldKey(event, rowId);
            };
          } else header.setAttribute("aria-hidden", "true");
          header.textContent = label;
          group.append(header);
          groups.set(rowId, { group, header, items: [], canFold });
        }
        const section = groups.get(rowId);
        const lead = !section.items.length;
        const item = document.createElement("button");
        item.type = "button";
        item.dataset.slideId = id;
        item.setAttribute("role", "option");
        const label = document.createElement("bdi");
        label.textContent = name || `${slideLabel} ${(index + 1).toLocaleString(language)}`;
        item.append(label);
        if (skipped) {
          const mark = document.createElement("span");
          mark.className = "slide-filmstrip-skipped";
          mark.textContent = skippedLabel;
          item.append(mark);
        }
        const preview = document.createElement("canvas");
        preview.className = "slide-filmstrip-thumbnail";
        preview.setAttribute("aria-hidden", "true");
        item.append(preview);
        item.onpointerdown = event => this.startSlideFilmstripDrag(event, item);
        item.onclick = async event => {
          if ((event?.detail && this.suppressSlideFilmstripClick) ||
              strip.hidden || item.hidden || this.slideFilmstripItems?.[index] !== item ||
              (this.busy && !this.slideNotesCommit)) return;
          const tab = this.active, { page, visit } = this.state;
          item.focus();
          if (this.slideNotesCommit) await this.slideNotesCommit;
          if (this.closed || this.busy || strip.hidden || item.hidden || this.slideFilmstripItems?.[index] !== item ||
              tab !== this.active || page !== this.state?.page || visit !== this.state.visit) return;
          this.syncSlideNotesEditor(id);
        };
        item.onkeydown = event => {
          if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
          const visible = this.slideFilmstripVisibleItems;
          const position = visible?.indexOf(item) ?? -1;
          if (strip.hidden || position < 0) return;
          if (lead && section.canFold && this.slideFilmstripFoldKey(event, rowId)) return;
          const target = { ArrowUp: position - 1, ArrowDown: position + 1, Home: 0, End: visible.length - 1 }[event.key];
          if (!Number.isInteger(target)) return;
          event.preventDefault();
          event.stopPropagation();
          visible[target]?.onclick();
        };
        section.group.append(item);
        section.items.push(item);
        return item;
      });
      strip.setAttribute("aria-label", title);
      strip.replaceChildren(...Array.from(groups.values(), ({ group }) => group));
      this.slideFilmstripOptions = options;
      this.slideFilmstripItems = items;
      this.slideFilmstripGroups = groups;
    }
    const [, , collapseLabel, expandLabel] = slideFilmstripLabels[language] ?? slideFilmstripLabels.en;
    let tabStop;
    for (const [id, { header, items, canFold }] of this.slideFilmstripGroups) {
      const isFolded = canFold && folded.has(id);
      if (canFold) {
        header.setAttribute("aria-expanded", String(!isFolded));
        header.setAttribute("aria-label", `${isFolded ? expandLabel : collapseLabel}: ${header.textContent}`);
      }
      for (const [index, item] of items.entries()) {
        if (isFolded && index > 0 && this.host.shadowRoot.activeElement === item) items[0].focus();
        item.hidden = isFolded && index > 0;
        if (item.dataset.slideId === picked) tabStop = item.hidden ? items[0] : item;
      }
    }
    this.slideFilmstripVisibleItems = this.slideFilmstripItems.filter(item => !item.hidden);
    for (const item of this.slideFilmstripItems) {
      const selected = item.dataset.slideId === picked;
      item.setAttribute("aria-selected", String(selected));
      item.tabIndex = item === (tabStop ?? this.slideFilmstripVisibleItems[0]) ? 0 : -1;
    }
    const scope = { tab: this.active, worker: this.worker, page, visit, revision, activePane, items: this.slideFilmstripItems };
    const previous = this.slideFilmstripPreviews;
    if (previous && Object.keys(scope).every(key => scope[key] === previous[key])) return;
    this.slideFilmstripPreviews = scope;
    for (const item of scope.items) item.lastElementChild.width = 0;
    this.drawSlideFilmstripPreviews();
  }
  async drawSlideFilmstripPreviews() {
    if (this.slideFilmstripDrawing) return;
    this.slideFilmstripDrawing = true;
    try {
      let previews;
      while (!this.closed && (previews = this.slideFilmstripPreviews)) {
        const { worker, page, visit, revision, activePane, items } = previews;
        for (const item of items) {
          if (this.slideFilmstripPreviews !== previews) break;
          const slideId = item.dataset.slideId;
          try {
            const result = await this.ask(worker, { op: "slideThumbnail", slideId, page, visit, revision, activePane });
            if (this.slideFilmstripPreviews !== previews) continue;
            if (result.slideId !== slideId || result.page !== page || result.visit !== visit ||
                result.revision !== revision || result.activePane !== activePane) continue;
            const bitmap = await createImageBitmap(new Blob([result.data], { type: "image/png" }));
            try {
              if (this.slideFilmstripPreviews !== previews) continue;
              const canvas = item.lastElementChild;
              canvas.width = bitmap.width;
              canvas.height = bitmap.height;
              canvas.getContext("2d").drawImage(bitmap, 0, 0);
            } finally {
              bitmap.close();
            }
          } catch {
            // A missing preview must not block the rest of the filmstrip or its controls.
          }
        }
        if (this.slideFilmstripPreviews === previews) break;
      }
    } finally {
      this.slideFilmstripDrawing = false;
    }
  }
  slideStageMatches(stage, index = this.state?.activePane ?? 0) {
    const state = this.state;
    return state && index === (state.activePane ?? 0) && stage.pane === index &&
      stage.page === state.page && stage.visit === state.visit && stage.incarnation === state.incarnation;
  }
  stagedSlide(index = this.state?.activePane ?? 0, duringPresentation = false) {
    const stage = this.tabs.get(this.active)?.slideStage;
    if ((!this.presentation || duringPresentation) && stage && this.slideStageMatches(stage, index))
      return this.state.deckSlideEditorRows?.find(row => row.id === stage.id)?.stage;
  }
  setSlideStage(tab, slide) {
    if (tab.slideStage?.id === slide?.id) return false;
    this.releaseSlideStageRaster();
    if (slide) {
      const { page, visit, incarnation, activePane: pane = 0 } = this.state;
      tab.slideStage = { id: slide.id, page, visit, incarnation, pane };
    } else {
      delete tab.slideStage;
    }
    if (this.hover?.spacingMark) this.panes[this.hover.index].canvas.style.cursor = "";
    this.hover = this.hoverPoint = null;
    return true;
  }
  releaseSlideStageRaster() {
    this.slideStageRaster?.bitmap?.close();
    this.slideStageRaster = null;
  }
  stageRaster(slide, index) {
    const stage = this.tabs.get(this.active).slideStage;
    const { revision, page, visit } = this.state;
    const worker = this.worker;
    const previous = this.slideStageRaster;
    if (previous?.stage === stage && previous.revision === revision) return previous.bitmap;
    this.releaseSlideStageRaster();
    const raster = this.slideStageRaster = { stage, revision };
    const current = () => !this.closed && this.slideStageRaster === raster && this.worker === worker &&
      this.state?.revision === revision && this.stagedSlide(index, true)?.id === slide.id;
    const target = { slideId: slide.id, page, visit, revision, activePane: index };
    void this.ask(worker, { op: "slideStage", ...target }).then(async result => {
      if (!current() || !Object.keys(target).every(key => target[key] === result[key])) return;
      const bitmap = await createImageBitmap(new Blob([result.data], { type: "image/png" }));
      if (!current()) return bitmap.close();
      raster.bitmap = bitmap;
      this.paint();
    }).catch(error => {
      if (current()) this.notice(error.message, true);
    });
  }
  clearOffStageSelection(stage) {
    const outside = () => {
      const slide = this.stagedSlide();
      return slide && this.state.selection.some(id => !findLayer([slide], id));
    };
    if (!outside() || this.busy || stage.clearingSelection) return;
    stage.clearingSelection = true;
    queueMicrotask(async () => {
      try {
        if (!this.closed && !this.busy && this.tabs.get(this.active)?.slideStage === stage && outside())
          await this.apply({ kind: "select", ids: [] });
      } finally {
        stage.clearingSelection = false;
      }
    });
  }
  syncSlideNotesEditor(picked, revealPicked = picked !== undefined) {
    const state = this.state;
    const addFirst = this.slideAddFirst;
    addFirst.hidden = this.presentation || !state?.canAddFirstSlide;
    addFirst.disabled = addFirst.hidden || !!this.busy;
    if (!addFirst.hidden) addFirst.textContent = slideAddFirstLabels[this.language] ?? slideAddFirstLabels.en;
    const deck = state?.deckSlideEditorRows;
    const tab = this.tabs.get(this.active);
    if (tab?.slideStage && !this.slideStageMatches(tab.slideStage)) this.setSlideStage(tab, null);
    const [slideView, gridView] = slideStageLabels[this.language] ?? slideStageLabels.en;
    this.slideStageHeader.hidden = Boolean(this.presentation) || !(deck?.length || state?.documentKind === "slides");
    this.slideStageHeader.querySelector("span").textContent = (slideFilmstripLabels[this.language] ?? slideFilmstripLabels.en)[0];
    this.slideStageToggle.disabled = !deck?.length || !!this.busy;
    const stage = tab?.slideStage;
    const stagedPick = stage && (deck?.find(item => item.id === (picked ?? stage.id)) ??
      deck?.find(item => item.id === stage.id) ?? deck?.[0]);
    const stageChanged = !this.presentation && stage && this.setSlideStage(tab, stagedPick);
    this.slideStageToggle.textContent = tab?.slideStage ? gridView : slideView;
    const slides = this.presentation ? [] : deck?.length ? deck :
      state?.presentationSlides?.slides.filter(slide => slide.notesEditable) ?? [];
    const editor = this.slideNotesEditor, picker = this.slideNotesPicker, field = this.slideNotesField;
    editor.hidden = !slides.length;
    if (editor.hidden) {
      this.syncSlideFilmstrip([]);
      this.slideNotesTarget = null;
      this.slideResizeEditor.hidden = true;
      this.slideSizePreset.disabled = true;
      if (stageChanged) this.paint();
      return;
    }
    const { slideLabel, notesLabel } = speakerNotesLabels(this.language ?? "en");
    this.find(".slide-notes-editor label:nth-child(2) span").textContent = notesLabel;
    picker.setAttribute("aria-label", slideLabel);
    field.setAttribute("aria-label", notesLabel);
    this.find(".slide-notes-editor label:first-child").hidden = slides.length === 1;
    picker.disabled = field.disabled = !!this.busy;
    const selected = slides.find(slide => state.selection.includes(slide.id))?.id;
    const previous = this.slideNotesTarget;
    const samePage = previous?.tab === this.active && previous?.page === state.page && previous?.visit === state.visit;
    const preferred = stagedPick?.id ?? picked ?? (samePage && previous.selected === selected ? previous.id : selected);
    const slide = slides.find(slide => slide.id === preferred) ?? slides[0];
    this.syncSlideFilmstrip(deck ?? [], slide.id, revealPicked);
    if (!this.presentation && tab?.slideStage) this.clearOffStageSelection(tab.slideStage);
    if (stageChanged) this.paint();
    const label = this.find(".slide-notes-editor label:first-child span");
    const [rowLabel, previousRow, nextRow, newRow, placement, atEnd, beforeRow] =
      slideRowLabels[this.language] ?? slideRowLabels.en;
    const position = deck?.length
      ? `${rowLabel} ${slide.rowNumber.toLocaleString(this.language)} · ` +
        `${slideLabel} ${(slides.indexOf(slide) + 1).toLocaleString(this.language)} / ${slides.length.toLocaleString(this.language)}`
      : slideLabel;
    if (label.textContent !== position) label.textContent = position;
    const options = JSON.stringify(slides.map(({ id, name }) => [id, name]));
    if (options !== this.slideNotesOptions) {
      picker.replaceChildren(...slides.map(({ id, name }) => new Option(name, id)));
      this.slideNotesOptions = options;
    }
    picker.value = slide.id;
    const notes = typeof slide.notes === "string" ? slide.notes : "";
    if (!samePage || previous.id !== slide.id || previous.notes !== notes) field.value = notes;
    const { skipped, earlierId, laterId, previousRowEndId, nextRowEndId, canMoveToNewRow } = slide;
    const skip = this.slideSkipButton;
    this.slideDelete.hidden = this.slideDuplicate.hidden = this.slideAdd.hidden = this.slideMoves.hidden = skip.hidden = typeof skipped !== "boolean";
    this.slideDelete.disabled = this.slideDuplicate.disabled = this.slideAdd.disabled = !slide.canInsertRow || !!this.busy;
    skip.disabled = skip.hidden || !!this.busy;
    this.slideEarlier.disabled = !earlierId || !!this.busy;
    this.slideLater.disabled = !laterId || !!this.busy;
    this.slidePreviousRow.disabled = !previousRowEndId || !!this.busy;
    this.slideNextRow.disabled = !nextRowEndId || !!this.busy;
    const besideId = this.syncSlideDestination(slide, slides, rowLabel, samePage && previous.id === slide.id);
    const destination = this.slideRowPosition;
    const anchors = (state.deckRowTargets ?? []).filter(row =>
      !slide.onlySlide || (row.rowNumber !== slide.rowNumber && row.rowNumber !== slide.rowNumber + 1));
    const positions = JSON.stringify([this.language, anchors]);
    if (positions !== this.slideRowOptions) {
      destination.setAttribute("aria-label", placement);
      destination.replaceChildren(new Option(atEnd, ""), ...anchors.map(row =>
        new Option(`${beforeRow} ${row.rowNumber.toLocaleString(this.language)} · ${row.name}`, row.id)));
      this.slideRowOptions = positions;
      destination.value = "";
    }
    if (!samePage || previous.id !== slide.id) destination.value = "";
    destination.disabled = !slide.canInsertRow || !anchors.length || !!this.busy;
    const beforeId = destination.value;
    this.slideNewRow.disabled = beforeId ? destination.disabled : !canMoveToNewRow || !!this.busy;
    if (!skip.hidden) {
      this.slideAdd.textContent = slideAddLabels[this.language] ?? slideAddLabels.en;
      this.slideDuplicate.textContent = slideDuplicateLabels[this.language] ?? slideDuplicateLabels.en;
      this.slideDelete.textContent = slideDeleteLabels[this.language] ?? slideDeleteLabels.en;
      const labels = slideSkipLabels[this.language] ?? slideSkipLabels.en;
      skip.textContent = labels[Number(skipped)];
      [this.slideEarlier.textContent, this.slideLater.textContent] = slideMoveLabels[this.language] ?? slideMoveLabels.en;
      this.slidePreviousRow.textContent = previousRow;
      this.slideNextRow.textContent = nextRow;
      this.slideNewRow.textContent = newRow;
    }
    const { width, height, canResize } = slide;
    this.slideNotesTarget = { tab: this.active, page: state.page, visit: state.visit, selected,
      id: slide.id, notes, skipped, earlierId, laterId, previousRowEndId, nextRowEndId, beforeId, besideId,
      width, height, canResize };
    this.slideResizeEditor.hidden = typeof canResize !== "boolean";
    this.slideSizePreset.disabled = !canResize || !!this.busy;
    if (!this.slideResizeEditor.hidden) {
      const [widthLabel, heightLabel] = sizingLabels[this.language] ?? sizingLabels.en;
      const [scaleContent, resize] = slideResizeLabels[this.language] ?? slideResizeLabels.en;
      this.find(".slide-size label:first-child span").textContent = widthLabel;
      this.find(".slide-size label:nth-child(2) span").textContent = heightLabel;
      this.find(".slide-scale-content span").textContent = scaleContent;
      this.slideResize.textContent = resize;
      const sizeChanged = !samePage || previous.id !== slide.id || previous.width !== width || previous.height !== height;
      if (sizeChanged) {
        this.slideWidth.value = width;
        this.slideHeight.value = height;
      }
      const labels = slideSizePresetLabels[this.language] ?? slideSizePresetLabels.en;
      const labelsChanged = labels !== this.slideSizePresetOptions;
      if (labelsChanged) {
        const [label, custom, square, portrait] = labels;
        const names = ["16:9", "4:3", square, portrait];
        this.slideSizePreset.setAttribute("aria-label", label);
        this.slideSizePreset.replaceChildren(new Option(custom, ""), ...slideSizePresets.map(({ id, width, height }, i) =>
          new Option(`${names[i]} · ${width}×${height}`, id)));
        this.slideSizePresetOptions = labels;
      }
      if (sizeChanged || labelsChanged || !this.slideNotesCommit) {
        this.slideSizePreset.value = slideSizePresets.find(preset => preset.width === width && preset.height === height)?.id ?? "";
      }
      this.slideWidth.disabled = this.slideHeight.disabled = this.slideScaleContent.disabled = !canResize || !!this.busy;
      this.syncSlideResizeAction();
    }
  }
  syncSlideResizeAction() {
    const target = this.slideNotesTarget;
    const width = this.slideWidth.valueAsNumber, height = this.slideHeight.valueAsNumber;
    this.slideResize.disabled = !target?.canResize || !!this.busy || !!this.presentation ||
      !Number.isFinite(width) || !Number.isFinite(height) || width < 1 || height < 1 ||
      (width === target.width && height === target.height);
  }
  syncSlideDestination(slide, slides, rowLabel, keepSelection) {
    const picker = this.slideDestination;
    const [choose, before, after] = slideDestinationLabels[this.language] ?? slideDestinationLabels.en;
    const choices = slides.flatMap((target, index) => {
      if (!target.canInsertRow || target.rowNumber === slide.rowNumber) return [];
      const row = target.rowNumber.toLocaleString(this.language);
      const number = (index + 1).toLocaleString(this.language);
      return [[target.id, `${rowLabel} ${row} · ${number} · ${target.name}`]];
    });
    const options = JSON.stringify([choose, choices]);
    if (options !== this.slideDestinationOptions) {
      picker.setAttribute("aria-label", choose);
      picker.replaceChildren(new Option(choose, ""), ...choices.map(([id, name]) => new Option(name, id)));
      this.slideDestinationOptions = options;
      picker.value = "";
    }
    if (!keepSelection) picker.value = "";
    picker.disabled = !slide.canInsertRow || !choices.length || !!this.busy;
    this.slideBefore.textContent = before;
    this.slideAfter.textContent = after;
    this.slideBefore.disabled = this.slideAfter.disabled = picker.disabled || !picker.value;
    return picker.value;
  }
  syncPresentationControl() {
    const language = this.language ?? "en";
    const [open, close, prev, next, slide, time, play, pause, speakerNotes] = presentationLabels[language];
    const pres = this.presentation;
    const slides = this.state?.presentationSlides?.slides ?? [];
    this.presentationControl.hidden = !slides.length;
    this.presentationButton.textContent = pres ? close : open;
    this.presentationButton.setAttribute("aria-expanded", String(Boolean(pres)));
    this.presentationBar.hidden = !pres;
    this.presentationBar.querySelector("label span").textContent = time;
    this.presentationPrev.textContent = prev;
    this.presentationNext.textContent = next;
    this.presentationSpeaker.textContent = speakerWindowLabels(language).open;
    this.presentationSpeaker.disabled = !pres?.presenterLink;
    this.presentationPrev.setAttribute("aria-disabled", String(!pres || (!pres.transition && pres.buildStartedAt === null &&
      pres.slideIndex === 0 && !pres.buildClicks)));
    this.presentationNext.setAttribute("aria-disabled", String(!pres || (pres.buildStartedAt === null && pres.slideIndex === slides.length - 1 &&
      pres.buildClicks + 1 >= (pres.slide.buildDurations?.length ?? 0))));
    const displayedIndex = pres?.transition?.slideIndex ?? pres?.slideIndex;
    const displayedSlide = slides[displayedIndex];
    const indicator = pres ? `${slide} ${(displayedIndex + 1).toLocaleString(language)} / ${slides.length.toLocaleString(language)}` : "";
    if (this.presentationSlide.textContent !== indicator) this.presentationSlide.textContent = indicator;
    this.presentationPlay.textContent = (pres?.transition ? pres.transition.playing : pres && pres.startedAt !== null) ? pause : play;
    this.presentationPlay.disabled = pres?.transition ? pres.transition.time >= pres.transition.duration : !pres?.slide.duration;
    this.presentationRange.disabled = !pres?.slide.duration;
    this.presentationRange.max = pres?.slide.duration ?? 0;
    this.presentationRange.value = pres?.time ?? 0;
    const notes = typeof displayedSlide?.notes === "string" ? displayedSlide.notes : "";
    this.presentationNotes.setAttribute("aria-label", speakerNotes);
    this.presentationNotes.hidden = !notes;
    if (this.presentationNotes.textContent !== notes) this.presentationNotes.textContent = notes;
    pres?.presenterLink?.publish();
    this.syncSlideNotesEditor();
  }
  currentPresentation(pres) {
    const { state } = this;
    return !this.closed && this.presentation === pres && this.active === pres.tab &&
      this.worker === pres.worker && state?.revision === pres.revision && state.visit === pres.visit &&
      state.page === pres.page && (state.activePane ?? 0) === pres.activePane &&
      state.presentationSlides?.slides[pres.slideIndex]?.id === pres.slide.id;
  }
  startPresentation() {
    const { presentationSlides, page, visit, revision, activePane = 0 } = this.state ?? {};
    if (!presentationSlides?.slides.length || !this.worker || this.drag) return;
    const viewport = this.motionViewport(this.panes[activePane]);
    if (![viewport.x, viewport.y, viewport.scale].every(Number.isFinite) ||
        !viewport.width || !viewport.height) return;
    this.endMotionScrub(false);
    this.endBehaviourPreview(false);
    const pres = this.presentation = {
      id: crypto.randomUUID(), speakerStartedAt: Date.now(), speakerThumbnails: new Map(),
      tab: this.active, worker: this.worker, page, visit, revision, activePane, viewport,
      slideIndex: -1, time: 0, seek: 0, startedAt: null, frame: null,
      buildClicks: 0, buildTime: 0, buildStartedAt: null,
    };
    this.syncBehaviourControl();
    pres.presenterLink = createPresenterLink({
      id: pres.id,
      getStatus: () => this.speakerStatus(pres),
      onCommand: command => {
        if (!this.currentPresentation(pres)) return;
        if (command.type === "next") this.stepPresentation(1);
        else if (command.type === "previous") this.stepPresentation(-1);
        else if (command.type === "slide") {
          const index = Math.min(Math.max(command.index, 0), this.state.presentationSlides.slides.length - 1);
          if (index !== pres.slideIndex || pres.transition) this.goToPresentationSlide(index);
        }
        else this.endPresentation();
      },
    });
    if (pres.presenterLink) {
      pres.speakerPageHide = event => this.endPresentation(event.persisted);
      window.addEventListener("pagehide", pres.speakerPageHide);
    }
    this.goToPresentationSlide(0);
    this.presentationBar.focus();
  }
  speakerStatus(pres) {
    if (!this.currentPresentation(pres)) return null;
    const { slides } = this.state.presentationSlides;
    const index = pres.transition?.slideIndex ?? pres.slideIndex;
    return {
      type: "status", title: this.tabs.get(pres.tab)?.filename ?? speakerWindowLabels(this.language).open,
      slides: slides.map(({ id, notes }, index) => ({ id, number: index + 1,
        thumbnail: pres.speakerThumbnails.get(id) ?? null, notes: typeof notes === "string" ? notes : "" })),
      index, played: pres.transition ? 0 : pres.buildClicks,
      steps: Math.max(0, (slides[index]?.buildDurations?.length ?? 1) - 1), startedAt: pres.speakerStartedAt,
    };
  }
  openSpeakerWindow() {
    const pres = this.presentation;
    if (!pres?.presenterLink || !this.currentPresentation(pres)) return;
    if (pres.speakerWindow && !pres.speakerWindow.closed) {
      pres.speakerWindow.focus();
      return;
    }
    const popup = window.open("", "openpencil-presenter-" + pres.id, "popup,width=1100,height=720");
    const language = this.language ?? "en";
    const labels = speakerWindowLabels(language);
    if (!popup) {
      this.notice(labels.blocked, true);
      return;
    }
    pres.speakerWindow = popup;
    mountSpeakerWindow({ popup, id: pres.id, labels, language });
    if (!pres.speakerThumbnailsRequested) {
      pres.speakerThumbnailsRequested = true;
      void this.loadSpeakerThumbnails(pres);
    }
  }
  async loadSpeakerThumbnails(pres) {
    const { slides } = this.state.presentationSlides;
    const { worker, revision, visit, activePane } = pres;
    for (const [slideIndex, { id }] of slides.entries()) {
      if (!this.currentPresentation(pres)) return;
      try {
        const result = await this.ask(worker, { op: "samplePresentation", slideIndex,
          revision, visit, activePane, time: 0, viewport: { x: 0, y: 0, scale: 1, width: 320, height: 180 } });
        if (!this.currentPresentation(pres)) return;
        if (result.revision !== revision || result.visit !== visit || result.slideIndex !== slideIndex || result.slideId !== id)
          continue;
        pres.speakerThumbnails.set(id, URL.createObjectURL(new Blob([result.data], { type: "image/png" })));
        pres.presenterLink.publish();
      } catch {
        // Missing previews do not block navigation or speaker notes.
      }
    }
  }
  goToPresentationSlide(index, completeBuild = false, keepBitmap = false) {
    const pres = this.presentation;
    if (!pres) return;
    const { slides } = this.state.presentationSlides;
    const slideIndex = Math.min(Math.max(index, 0), slides.length - 1);
    this.clearPresentationDeadline(pres);
    if (slideIndex === pres.slideIndex) {
      if (!pres.transition) return;
      if (this.cancelPresentationTransition(pres)) this.startPresentationPlayback(pres);
      else {
        this.syncPresentationControl();
        this.requestPresentation(pres);
      }
      return;
    }
    pres.deadline = undefined;
    pres.transition = null;
    pres.buildStartedAt = null;
    this.stopPresentationPlayback(pres);
    if (!keepBitmap) {
      pres.bitmap?.close();
      pres.bitmap = null;
    }
    delete this.presentationBar.dataset.slide;
    delete this.presentationBar.dataset.time;
    delete this.presentationBar.dataset.transitionTime;
    pres.slideIndex = slideIndex;
    pres.slide = slides[slideIndex];
    pres.time = 0;
    this.setPresentationBuild(pres, completeBuild ? (pres.slide.buildDurations?.length ?? 1) - 1 : 0,
      !completeBuild);
    if (pres.slide.duration && pres.slide.autoplay) this.startPresentationPlayback(pres);
    else {
      this.syncPresentationControl();
      this.schedulePresentationFrame(pres);
      this.requestPresentation(pres);
    }
    this.paint();
    if (keepBitmap) this.armPresentationDeadline(pres);
  }
  clearPresentationDeadline(pres) {
    if (pres.deadline) clearTimeout(pres.deadline.timer);
    pres.deadline = null;
  }
  armPresentationDeadline(pres) {
    if (pres.deadline !== undefined || pres.transition || !this.currentPresentation(pres)) return;
    const delay = pres.slide.transition?.delay;
    const target = pres.slideIndex + 1;
    if (!Number.isFinite(delay) || delay < 0 || target >= this.state.presentationSlides.slides.length) return;
    const deadline = pres.deadline = { at: performance.now() + delay * 1000 };
    const advance = () => {
      if (pres.deadline !== deadline || !this.currentPresentation(pres)) return;
      const remaining = deadline.at - performance.now();
      if (remaining > 0) {
        deadline.timer = setTimeout(advance, Math.min(Math.ceil(remaining), 0x7fffffff));
        return;
      }
      this.advancePresentation(pres, target, pres.buildClicks + Number(pres.slide.automaticBuild === true));
    };
    deadline.timer = setTimeout(advance, Math.min(Math.ceil(delay * 1000), 0x7fffffff));
  }
  stepPresentation(delta) {
    const pres = this.presentation;
    if (!pres || !this.currentPresentation(pres)) return;
    this.clearPresentationDeadline(pres);
    if (pres.transition) {
      if (delta > 0) this.goToPresentationSlide(pres.transition.slideIndex);
      else this.goToPresentationSlide(pres.slideIndex);
      return;
    }
    this.clearPresentationDeadline(pres);
    const count = pres.slide.buildDurations?.length ?? 0;
    const clicks = pres.buildClicks + delta;
    if (clicks >= 0 && clicks < count) {
      this.setPresentationBuild(pres, clicks, delta > 0);
    } else {
      const target = pres.slideIndex + delta;
      if (target >= 0 && target < this.state.presentationSlides.slides.length) {
        if (delta > 0) this.advancePresentation(pres, target);
        else this.goToPresentationSlide(target, true);
        return;
      }
      if (pres.buildStartedAt === null) return;
      this.setPresentationBuild(pres, pres.buildClicks, false);
    }
    this.syncPresentationControl();
    this.schedulePresentationFrame(pres);
    this.requestPresentation(pres);
  }
  advancePresentation(pres, target, outgoingBuildPlayed) {
    const transition = pres.slide.transition;
    if (transition && transition.type !== "NONE" && Number.isFinite(transition.duration) && transition.duration > 0)
      this.startPresentationTransition(pres, target, transition.duration, outgoingBuildPlayed);
    else this.goToPresentationSlide(target);
  }
  startPresentationTransition(pres, slideIndex, duration, outgoingBuildPlayed) {
    this.clearPresentationDeadline(pres);
    const outgoingTimelinePlaying = pres.startedAt !== null;
    if (pres.buildStartedAt !== null) this.setPresentationBuild(pres, pres.buildClicks, false);
    this.stopPresentationPlayback(pres);
    pres.transition = {
      slideIndex, toSlideId: this.state.presentationSlides.slides[slideIndex].id,
      duration, time: 0, startedAt: null, playing: true,
      options: { outgoingTimelineTime: pres.time, outgoingTimelinePlaying,
        ...(outgoingBuildPlayed !== undefined && { outgoingBuildPlayed }) },
    };
    pres.seek++;
    this.syncPresentationControl();
    this.requestPresentation(pres);
  }
  cancelPresentationTransition(pres) {
    const { outgoingTimelinePlaying } = pres.transition.options;
    pres.transition = null;
    this.stopPresentationPlayback(pres);
    pres.seek++;
    pres.bitmap?.close();
    pres.bitmap = null;
    delete this.presentationBar.dataset.slide;
    delete this.presentationBar.dataset.time;
    delete this.presentationBar.dataset.transitionTime;
    this.paint();
    return outgoingTimelinePlaying;
  }
  setPresentationBuild(pres, clicks, play) {
    const duration = pres.slide.buildDurations?.[clicks] ?? 0;
    pres.buildClicks = clicks;
    const moving = play && duration > 0;
    pres.buildTime = moving ? 0 : duration;
    pres.buildStartedAt = moving ? performance.now() : null;
    pres.seek++;
  }
  startPresentationPlayback(pres) {
    if (!this.currentPresentation(pres) || !pres.slide.duration) return;
    const { duration } = pres.slide;
    if (pres.time >= duration) {
      pres.time = 0;
      pres.seek++;
    }
    pres.startedAt = performance.now() - pres.time * 1000;
    this.syncPresentationControl();
    this.schedulePresentationFrame(pres);
    this.requestPresentation(pres);
  }
  schedulePresentationFrame(pres) {
    if (pres.frame !== null) return;
    if (pres.startedAt === null && pres.buildStartedAt === null && pres.transition?.startedAt == null) return;
    pres.frame = requestAnimationFrame(() => {
      pres.frame = null;
      if (!this.currentPresentation(pres)) return;
      const now = performance.now();
      const transition = pres.transition;
      if (transition) {
        transition.time = Math.min(Math.max(0, (now - transition.startedAt) / 1000), transition.duration);
        if (transition.time === transition.duration) {
          transition.startedAt = null;
          transition.playing = false;
          this.syncPresentationControl();
        }
        this.schedulePresentationFrame(pres);
        this.requestPresentation(pres);
        return;
      }
      if (pres.startedAt !== null) {
        const { duration, loop } = pres.slide;
        const elapsed = Math.max(0, (now - pres.startedAt) / 1000);
        pres.time = loop ? elapsed % duration : Math.min(elapsed, duration);
        this.presentationRange.value = pres.time;
        if (!loop && elapsed >= duration) {
          pres.startedAt = null;
          this.syncPresentationControl();
        }
      }
      if (pres.buildStartedAt !== null) {
        const duration = pres.slide.buildDurations[pres.buildClicks];
        const elapsed = Math.max(0, (now - pres.buildStartedAt) / 1000);
        pres.buildTime = Math.min(elapsed, duration);
        if (elapsed >= duration) {
          pres.buildStartedAt = null;
          this.syncPresentationControl();
        }
      }
      this.schedulePresentationFrame(pres);
      this.requestPresentation(pres);
    });
  }
  stopPresentationPlayback(pres) {
    pres.startedAt = null;
    if (pres.buildStartedAt === null && pres.frame !== null) {
      cancelAnimationFrame(pres.frame);
      pres.frame = null;
    }
  }
  endPresentation(repaint = true) {
    const pres = this.presentation;
    if (!pres) return;
    this.presentation = null;
    pres.presenterLink?.close();
    pres.speakerWindow = null;
    if (pres.speakerPageHide) window.removeEventListener("pagehide", pres.speakerPageHide);
    for (const url of pres.speakerThumbnails.values()) URL.revokeObjectURL(url);
    pres.speakerThumbnails.clear();
    this.clearPresentationDeadline(pres);
    pres.transition = null;
    pres.buildStartedAt = null;
    this.stopPresentationPlayback(pres);
    pres.bitmap?.close();
    delete this.presentationBar.dataset.slide;
    delete this.presentationBar.dataset.time;
    delete this.presentationBar.dataset.transitionTime;
    this.syncPresentationControl();
    this.syncBehaviourControl();
    if (repaint) this.paint();
  }
  async requestPresentation(pres) {
    const { time, seek, viewport, slide, slideIndex, revision, visit, activePane, worker, buildTime, buildClicks, transition } = pres;
    const buildClock = slide?.buildDurations ? { clicks: buildClicks, time: buildTime } : undefined;
    if (worker.motionPending || !this.currentPresentation(pres)) return;
    const transitionTime = transition?.time;
    worker.motionPending = true;
    const currentSample = () => this.currentPresentation(pres) && pres.seek === seek &&
      (pres.startedAt !== null || pres.time === time) &&
      (pres.buildStartedAt !== null || pres.buildTime === buildTime) &&
      (!transition || transition.startedAt !== null || transition.time === transitionTime);
    try {
      const result = await this.ask(worker, transition ? {
        op: "samplePresentationTransition", fromSlideId: slide.id, time: transitionTime, options: transition.options,
        revision, visit, activePane, viewport,
      } : { op: "samplePresentation", slideIndex, revision, visit, activePane, time, viewport, ...(buildClock && { buildClock }) });
      if (!currentSample()) return;
      if (result.revision !== revision || result.visit !== visit || (transition
        ? result.fromSlideId !== slide.id || result.toSlideId !== transition.toSlideId ||
          result.slideIndex !== transition.slideIndex || result.time !== transitionTime ||
          result.duration !== transition.duration || result.completed !== (transitionTime === transition.duration)
        : result.slideIndex !== slideIndex || result.slideId !== slide.id || result.time !== time ||
          result.buildClock?.clicks !== buildClock?.clicks || result.buildClock?.time !== buildClock?.time))
        throw Error("Stale presentation sample");
      const bitmap = await createImageBitmap(new Blob([result.data], { type: "image/png" }));
      if (!currentSample()) return bitmap.close();
      pres.bitmap?.close();
      pres.bitmap = bitmap;
      if (transition && result.completed) {
        this.goToPresentationSlide(transition.slideIndex, false, true);
        return;
      }
      if (transition) {
        this.presentationBar.dataset.transitionTime = transitionTime;
        if (transition.playing && transition.startedAt === null) {
          transition.startedAt = performance.now() - transitionTime * 1000;
          this.schedulePresentationFrame(pres);
        }
      }
      this.presentationBar.dataset.slide = transition ? transition.slideIndex + 1 : result.slideNumber;
      this.presentationBar.dataset.time = time;
      this.paint();
      if (!transition) this.armPresentationDeadline(pres);
    } catch (error) {
      if (currentSample()) {
        this.endPresentation();
        this.notice(error.message, true);
      }
    } finally {
      worker.motionPending = false;
      this.resumeMotionSampling(worker, pres, seek, time, buildTime, transitionTime);
    }
  }
  resumeMotionSampling(worker, sampled, seek, time, buildTime, transitionTime) {
    const current = this.presentation ?? this.motionScrub;
    if (current?.worker !== worker ||
        (current === sampled && current.seek === seek && current.time === time && current.buildTime === buildTime &&
          current.transition?.time === transitionTime)) return;
    if (this.presentation) this.requestPresentation(current);
    else this.requestMotion(current);
  }
  paint() {
    if (!this.state) return;
    const count = this.state.paneSelections?.length ?? 1;
    for (let i = 0; i < count; i++) this.paintPane(this.panes[i], i);
  }
  paintPane(pane, index) {
    const { canvas } = pane;
    const ctx = canvas.getContext("2d");
    const width = canvas.clientWidth,
      height = canvas.clientHeight,
      ratio = devicePixelRatio;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    const page = this.state.panePages?.[index] ?? this.state;
    const { framed, pageColor } = page;
    const slide = this.stagedSlide(index, true);
    const stage = slide && this.tabs.get(this.active).slideStage;
    if (!slide && index === (this.state.activePane ?? 0)) this.releaseSlideStageRaster();
    const rows = page.rows.filter(row => !row.hidden);
    const wide = this.state.colorSpace === "display-p3";
    const color = pageColor ? pagePaint(pageColor, this.state.colorSpace) : "";
    canvas.style.backgroundColor = wide && color ? previewPage(pane, color) : color;
    if (!width || !height) return;
    let { x, y, width: w, height: h } = rows[0]?.bounds ?? rows[0] ?? { x: 0, y: 0, width: 1, height: 1 };
    // Top-level boxes include siblings outside the frame, not its raster overflow.
    for (const item of rows) {
      const row = item.bounds ?? item;
      const right = Math.max(x + w, row.x + row.width);
      const bottom = Math.max(y + h, row.y + row.height);
      x = Math.min(x, row.x);
      y = Math.min(y, row.y);
      w = right - x;
      h = bottom - y;
    }
    if (this.state.tour) {
      x -= 80; y -= 80; w += 160; h += 160;
    }
    if (slide) ({ x, y, width: w, height: h } = slide.bounds);
    const fit = Math.min(slide ? 256 : 1, Math.max(1, width - 64) / Math.max(1, w), Math.max(1, height - 80) / Math.max(1, h));
    const geometry = slide && [x, y, w, h, width, height].join(",");
    if (stage && stage.geometry !== geometry) {
      stage.geometry = geometry;
      delete stage.camera;
    }
    const camera = stage ? stage.camera : this.state.paneCameras?.[index];
    const anchors = !stage && this.tabs.get(this.active)?.anchors;
    let anchor = anchors?.[index];
    if (anchor) {
      const { left, top, scale } = anchor;
      const resized = Math.abs(anchor.width - width) >= 1 || Math.abs(anchor.height - height) >= 1;
      const visible = item => intersects(item.bounds ?? item);
      const intersects = row => left + (row.x + row.width) * scale > 0 &&
        top + (row.y + row.height) * scale > 0 &&
        left + row.x * scale < width && top + row.y * scale < height;
      // Keep explicit zoom. Automatic fit must still reveal a new or moved layer
      // even when other layers remain inside the anchored viewport.
      const lost = !camera && anchor.rows && rows !== anchor.rows && rows.some((row, i) => {
        const previous = anchor.rows[i];
        return (previous?.id !== row.id || previous.x !== row.x || previous.y !== row.y) && !visible(row);
      });
      if (resized || lost || !rows.some(visible)) {
        delete anchors[index];
        anchor = null;
      } else anchor.rows = rows;
    }
    const scale = pane.scale = anchor?.scale ?? camera?.zoom ?? (this.state.tour ? Math.max(0.01, fit) : fit);
    const percent = Math.round(scale * 100);
    const label = percent ? percent + "%" : "<1%";
    const current = pane.zoom.options[0];
    if (current.text !== label) current.text = label;
    pane.zoom.value = "current";
    // Keep the usual origin for small edits and shift only enough to reveal distant layers.
    const offset = (size, start, span, margin, center) => {
      if (camera) return size / 2 - center * scale;
      if (framed || slide) return Math.round((size - span * scale) / 2) - start * scale;
      return Math.max(margin - start * scale, Math.min(margin, size - margin - (start + span) * scale));
    };
    const left = pane.left = anchor?.left ?? offset(width, x, w, 32, camera?.x);
    const top = pane.top = anchor?.top ?? offset(height, y, h, 40, camera?.y);
    // Navigation still needs the current camera while drawing is unavailable.
    if (pane.lost) return;
    const preview = this.panPreview(pane);
    const displayScale = preview?.zoom ?? scale;
    const displayLeft = preview?.left ?? left;
    const displayTop = preview?.top ?? top;
    ctx.setTransform(displayScale * ratio, 0, 0, displayScale * ratio,
      displayLeft * ratio, displayTop * ratio);
    const moving = this.drag?.reorderDraft ? null : this.drag ?? this.pendingMove;
    const selected = this.drag?.canvas === canvas && this.drag.boxIds
      || this.state.paneSelections?.[index] || this.state.selection;
    const selection = slide ? selected.filter(id => findLayer([slide], id)) : selected;
    const grid = displayScale * ratio >= 8 && pageColor && !this.state.tour &&
      !this.tabs.get(this.active)?.hidePixelGrid;
    const style = this.styleDraft?.ready ? this.styleDraft : this.styleCommitPreview;
    const spacingEditor = this.canvasSpacingEditor?.canvas === canvas && this.canvasSpacingEditor;
    const canvasSpacing = spacingEditor || (this.drag?.canvas === canvas && this.drag.canvasSpacing);
    const nestedMove = this.drag?.canvas === canvas && this.drag.nestedMove;
    const moveDraft = nestedMove?.revision === this.state.revision && nestedMove.visit === this.state.visit &&
      nestedMove.page === page.page ? nestedMove.preview : null;
    const sizeLimitPreview = canvas === this.activeCanvas() ? this.sizeLimitDraft?.preview : null;
    const draft = moveDraft ?? canvasSpacing?.preview ?? sizeLimitPreview ?? (style?.ready && style.tab === this.active && style.id === this.state.textTarget &&
      style.label === this.textSelection && canvas === this.activeCanvas()
      ? style : this.textSelection?.canvas === canvas ? this.textSelection : null);
    let outlines = [];
    let sample = this.presentation ?? this.motionScrub ?? this.behaviourPreview;
    if (sample?.activePane === index) {
      const viewport = this.motionViewport(pane);
      if (preview || Object.keys(viewport).some(key => viewport[key] !== sample.viewport[key])) {
        if (this.presentation) this.endPresentation(false);
        else if (this.motionScrub) this.endMotionScrub(false);
        else this.endBehaviourPreview(false, true);
        sample = null;
      }
    }
    const room = this.tabs.get(this.active)?.room;
    if (room || pane.cursors.firstChild || pane.selections.firstChild) this.renderRoomCursors(pane, index, room?.peers);
    const comments = room?.comments;
    if (comments || pane.pinState) this.renderCommentPins(pane, index, slide ? undefined : comments);
    const guideOverlay = canvas.previousElementSibling;
    const rulerOverlay = canvas.nextElementSibling;
    const stageClip = slide && !this.presentation
      ? `inset(${Math.max(0, displayTop + y * displayScale)}px ${Math.max(0, width - displayLeft - (x + w) * displayScale)}px ${Math.max(0, height - displayTop - (y + h) * displayScale)}px ${Math.max(0, displayLeft + x * displayScale)}px)`
      : "";
    guideOverlay.style.clipPath = rulerOverlay.style.clipPath = stageClip;
    const behaviour = sample === this.behaviourPreview && sample?.activePane === index ? sample : null;
    if (behaviour) Object.assign(behaviour.overlay.style, {
      left: canvas.offsetLeft + "px", top: canvas.offsetTop + "px", width: width + "px", height: height + "px",
    });
    if ((this.presentation && sample?.activePane === index) || behaviour?.bitmap) {
      ctx.resetTransform();
      if (sample.bitmap) ctx.drawImage(sample.bitmap, 0, 0, canvas.width, canvas.height);
      else {
        ctx.fillStyle = "black";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
      }
      pane.map.hidden = true;
      resetMinimap(pane);
      this.statuses.place(pane, [], 0, 0, 1);
      delete canvas.dataset.guideAxis;
      drawGuides(canvas.previousElementSibling, height, displayScale, left, top, []);
      canvas.nextElementSibling.style.display = "none";
      return;
    }
    if (slide) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(x, y, w, h);
      ctx.clip();
    }
    const raster = slide && this.stageRaster(slide, index);
    if (sample?.activePane === index && sample.bitmap) {
      ctx.resetTransform();
      ctx.drawImage(sample.bitmap, 0, 0, canvas.width, canvas.height);
      ctx.setTransform(displayScale * ratio, 0, 0, displayScale * ratio, left * ratio, top * ratio);
    } else if (slide) {
      if (raster) ctx.drawImage(raster, x, y, w, h);
      const placed = [slide];
      outlines = drawScene(ctx, placed, placed, new Map(), moving, selection, color, wide, draft);
    } else if (!paintTiles(pane, ctx, page.rows, rows, this.images, moving, selection, wide, color)) {
      paintBackdrop(ctx, rows, canvas.style.backgroundColor);
      outlines = drawScene(ctx, page.rows, rows, this.images, moving, selection, color, wide, draft);
    }
    pane.map.hidden = Boolean(slide) || this.hideMinimap || !rows.length || this.state.tour || this.compact.matches ||
      Boolean(this.tabs.get(this.active)?.collapsed);
    if (pane.map.hidden) resetMinimap(pane);
    else {
      drawMinimap(pane, rows, this.images, { minX: x, minY: y, maxX: x + w, maxY: y + h },
        { panX: preview?.left ?? left, panY: preview?.top ?? top, zoom: displayScale },
        width, height, color, wide, page.page, () => this.paintPane(pane, index));
    }
    this.statuses.place(pane, this.state.tour || sample || slide ? [] : page.statusLabels ?? [],
      preview?.left ?? left, preview?.top ?? top, displayScale);
    const guidesHidden = this.state.tour || this.tabs.get(this.active)?.hideGuides;
    if (guidesHidden || index !== (this.state.activePane ?? 0)) delete canvas.dataset.guideAxis;
    const guideLabels = drawGuides(canvas.previousElementSibling, height, displayScale, preview?.left ?? left, preview?.top ?? top,
      guidesHidden ? [] : page.guides ?? [], !guidesHidden && page.rows[0]?.parts ? page.rows[0] : null,
      !guidesHidden && this.drag?.canvas === canvas && this.drag.guidePreview,
      index === (this.state.activePane ?? 0) && this.tabs.get(this.active)?.selectedGuide,
      this.hover?.index === index && this.hover.guide);
    drawRulers(canvas.nextElementSibling, width, height, displayScale, preview?.left ?? left, preview?.top ?? top,
      !this.state.tour && !this.tabs.get(this.active)?.hideRulers, outlines, ctx, guideLabels);
    if (grid) drawPixelGrid(ctx, displayScale * ratio, (preview?.left ?? left) * ratio,
      (preview?.top ?? top) * ratio, pageColor);
    if (!sample && !slide && index === (this.state.activePane ?? 0))
      drawAgentPreview(ctx, this.tabs.get(this.active)?.agent, page, this.state.revision, displayScale);
    const mark = this.documentFind?.mark;
    if (mark && mark.pane === index && mark.page === page.page && mark.revision === this.state.revision &&
        !sample && !this.textSelection && selection.length === 1 && selection[0] === mark.nodeId) {
      ctx.save();
      if (mark.clip) {
        const { x, y, width, height } = mark.clip;
        ctx.beginPath();
        ctx.rect(x, y, width, height);
        ctx.clip();
      }
      ctx.transform(...mark.axes);
      ctx.fillStyle = "#ffad19";
      ctx.strokeStyle = "#ffad19";
      ctx.lineWidth = 1.5 / displayScale;
      for (const rect of mark.rects) {
        ctx.globalAlpha = 0.28;
        ctx.fillRect(rect.x, rect.y, rect.width, rect.height);
        ctx.globalAlpha = 1;
        ctx.strokeRect(rect.x, rect.y, rect.width, rect.height);
      }
      ctx.restore();
    }
    const textRow = this.textSelection?.canvas === canvas && this.selected();
    if (textRow) {
      const row = textRow;
      ctx.save();
      ctx.translate(row.x, row.y);
      const range = draft?.label === this.textSelection ? draft : this.textSelection;
      const draftAxes = range.ready && range.box?.axes;
      ctx.transform(...(draftAxes || this.textSelection.axes));
      ctx.fillStyle = selectionColor;
      const caret = range.caret;
      if (caret && !this.textSelection.caretHidden) ctx.fillRect(caret.x, caret.y0, 1.5 / displayScale, caret.y1 - caret.y0);
      if (range.pathCaret && !this.textSelection.caretHidden) {
        const { from, to } = range.pathCaret;
        ctx.beginPath();
        ctx.moveTo(from.x, from.y);
        ctx.lineTo(to.x, to.y);
        ctx.strokeStyle = selectionColor;
        ctx.lineWidth = 1.5 / displayScale;
        ctx.stroke();
      }
      ctx.globalAlpha = 0.3;
      for (const quad of range.pathQuads ?? []) {
        ctx.beginPath();
        ctx.moveTo(quad[0].x, quad[0].y);
        for (const p of quad.slice(1)) ctx.lineTo(p.x, p.y);
        ctx.fill();
      }
      for (const r of range.rects) ctx.fillRect(r.x, r.y, r.width, r.height);
      ctx.restore();
    }
    const resize = this.drag?.canvas === canvas && this.drag.resizeDraft?.box;
    if (resize && outlines.length === 1) {
      outlines = [{ x: resize.x, y: resize.y, row: { ...outlines[0].row, ...resize } }];
    }
    drawSelectionOutlines(ctx, outlines, displayScale, selection.length === 1);
    if (!this.state.tour && !this.textSelection && (!this.drag || resize) &&
        index === (this.state.activePane ?? 0) && selection.length === 1 &&
        outlines[0]?.row.resizable) drawResizeHandles(ctx, outlines[0].row, displayScale);
    if (!this.state.tour && selection.length && !(this.drag?.canvas === canvas && this.drag.boxIds)) {
      // A hidden member affects dimensions, never the painted outlines.
      let members = outlines;
      if (selection.length > outlines.length && selection.length > 1) {
        members = outlines.slice();
        const missing = new Set(selection);
        for (const { row } of outlines) missing.delete(row.id);
        for (const row of page.rows.flatMap(layerRows)) {
          if (!missing.delete(row.id)) continue;
          const moves = moving?.group?.has(row.id);
          members.push({ x: row.x + (moves ? (moving.dx ?? 0) + positionOffset(row, moving.position, "x") : 0),
            y: row.y + (moves ? (moving.dy ?? 0) + positionOffset(row, moving.position, "y") : 0), row });
        }
      }
      if (members.length === selection.length) drawSelectionSize(ctx, members, displayScale, ratio);
    }
    if (this.hover?.index === index && this.hover.row) {
      const { x, y, width, height, axes } = this.hover.row;
      const outline = this.hover.row.hoverOutline ?? this.hover.row.outline;
      ctx.lineWidth = (this.hover.row.section ? 2 : 1) / scale;
      ctx.strokeStyle = selectionColor;
      const radii = outline && nodeCornerRadii(outline);
      ctx.save();
      ctx.translate(x, y);
      if (axes) ctx.transform(...axes);
      else if (outline) {
        ctx.translate(outline.flipX ? width : 0, outline.flipY ? height : 0);
        ctx.scale(outline.flipX ? -1 : 1, outline.flipY ? -1 : 1);
      }
      if (outline?.type === "ELLIPSE" && !this.hover.row.coverage && !this.hover.row.nested) {
        ctx.beginPath();
        ctx.ellipse(width / 2, height / 2, width / 2, height / 2, 0, 0, 2 * Math.PI);
        ctx.stroke();
      } else if (outline?.type === "LINE") {
        strokeLine(ctx, 0, 0, width, 0);
      } else if (outline?.type === "POLYGON" || outline?.type === "STAR") {
        ctx.stroke(polygonPath(0, 0, outline));
      } else if (radii?.some(Boolean)) {
        if (outline.cornerSmoothing > 0) ctx.stroke(smoothOutline(outline));
        else {
          ctx.beginPath();
          ctx.roundRect(0, 0, width, height, radii);
          ctx.stroke();
        }
      } else ctx.strokeRect(0, 0, width, height);
      ctx.restore();
    }
    if (this.drag?.canvas === canvas && this.drag.snaps?.length) {
      ctx.save();
      ctx.strokeStyle = "#ff008f";
      ctx.lineWidth = 1 / displayScale;
      for (const { axis, position, from, to } of this.drag.snaps) {
        ctx.beginPath();
        if (axis === "x") { ctx.moveTo(position, from); ctx.lineTo(position, to); }
        else { ctx.moveTo(from, position); ctx.lineTo(to, position); }
        ctx.stroke();
      }
      ctx.restore();
    }
    const insertion = this.drag?.canvas === canvas && this.drag.reorderDraft?.insertion;
    if (insertion) {
      const { horizontal, position, start, length } = insertion;
      ctx.save();
      ctx.strokeStyle = selectionColor;
      ctx.lineWidth = 2 / displayScale;
      if (horizontal) strokeLine(ctx, position, start, position, start + length);
      else strokeLine(ctx, start, position, start + length, position);
      ctx.restore();
    }
    const spacingHover = this.hover?.index === index && this.hover.spacingRow && this.hover;
    if (canvasSpacing) {
      const { row, mark, preview: spacing } = canvasSpacing;
      const tick = spacing?.tick ?? mark.tick;
      drawCanvasSpacing(ctx, row, spacing?.marks ?? canvasSpacingMarks(row), spacingEditor ? null : tick,
        spacing?.value ?? row[mark.field], displayScale);
      if (spacingEditor) {
        const { input } = spacingEditor;
        const half = input.offsetWidth / 2;
        const x = Math.max(half + 4, Math.min(width - half - 4, displayLeft + (row.x + tick.x) * displayScale + 18));
        const y = Math.max(input.offsetHeight + 4, Math.min(height - 4, displayTop + (row.y + tick.y) * displayScale - 18));
        input.style.left = canvas.offsetLeft + x + "px";
        input.style.top = canvas.offsetTop + y + "px";
      }
    } else if (spacingHover && !this.drag) {
      const { spacingRow, spacingMark } = spacingHover;
      drawCanvasSpacing(ctx, spacingRow, canvasSpacingMarks(spacingRow),
        spacingMark?.tick, spacingMark && spacingRow[spacingMark.field], displayScale);
    }
    const vector = this.penDraft ?? this.drag?.pencilDraft;
    if (vector?.index === index) drawVectorDraft(ctx, vector, ratio);
    else if (index === (this.state.activePane ?? 0) && this.pathEdit &&
        this.state.openVectorPath?.id === this.pathEdit) {
      const { left, top, scale } = this.panes[index];
      drawVectorDraft(ctx, { path: this.state.openVectorPath, pressView: { left, top, scale }, points: [] }, ratio);
    }
    const shapeDraft = this.drag?.shapeDraft;
    const marquee = this.drag?.canvas === canvas && (shapeDraft?.box ?? this.drag.marquee);
    const lineDraft = shapeDraft?.shape === "LINE" || shapeDraft?.shape === "CONNECTOR";
    if (marquee && marquee.width > 0 && (lineDraft || marquee.height > 0)) {
      const { x, y, width, height } = marquee;
      // A pending zoom can put the marquee in a newer camera than the
      // artwork. Draw it in the press transform until the reply catches up.
      const view = this.drag.pressView;
      ctx.save();
      ctx.setTransform(view.scale * ratio, 0, 0, view.scale * ratio, view.left * ratio, view.top * ratio);
      const transform = shapeDraft?.parent?.transform;
      if (transform) ctx.transform(transform.a, transform.b, transform.c, transform.d, transform.e, transform.f);
      ctx.fillStyle = shapeDraft?.shape === "FRAME" || shapeDraft?.shape === "SECTION" ? "white" : selectionColor + "14"; // Core MARQUEE_FILL_ALPHA = 0.08
      ctx.strokeStyle = selectionColor;
      ctx.lineWidth = 1 / view.scale;
      if (lineDraft) {
        const angle = marquee.rotation * Math.PI / 180;
        strokeLine(ctx, x, y, x + width * Math.cos(angle), y + width * Math.sin(angle));
      } else if (shapeDraft?.shape === "ELLIPSE") {
        ctx.beginPath();
        ctx.ellipse(x + width / 2, y + height / 2, width / 2, height / 2, 0, 0, 2 * Math.PI);
        ctx.fill();
        ctx.stroke();
      } else if (shapeDraft?.shape === "POLYGON" || shapeDraft?.shape === "STAR") {
        const type = shapeDraft.shape;
        const path = polygonPath(x, y, { width, height, type, pointCount: type === "STAR" ? 5 : 3,
          starInnerRadius: (3 - Math.sqrt(5)) / 2 });
        ctx.fillStyle = "#d9d9d9";
        ctx.fill(path);
        ctx.stroke(path);
      } else {
        ctx.fillRect(x, y, width, height);
        ctx.strokeRect(x, y, width, height);
      }
      ctx.restore();
    }
    if (slide) ctx.restore();
  }
  hoverLayer(index, event, spacing) {
    if (this.stagedSlide(index)) spacing = undefined;
    const row = !spacing?.mark && this.canvasHit(index, event);
    const selected = this.state.paneSelections?.[index] ?? this.state.selection;
    const show = row && (!row.frame || row.movableFrame || row.ownsGaps || (row.nested && row.contents) ||
      (row.hasPaint && (event.metaKey || event.ctrlKey))) &&
      !selected.includes(row.id);
    const hovered = show ? row : undefined;
    if ((!hovered && !spacing) || this.hover?.index !== index || this.hover.row !== hovered ||
        this.hover.spacingRow !== spacing?.row || this.hover.spacingMark !== spacing?.mark) {
      this.clearHover();
      if (hovered || spacing) {
        this.hover = { index, row: hovered, spacingRow: spacing?.row, spacingMark: spacing?.mark };
        if (spacing?.mark) this.panes[index].canvas.style.cursor = spacing.mark.horizontal ? "ew-resize" : "ns-resize";
        this.paintPane(this.panes[index], index);
      }
    }
    this.hoverPoint = { index, offsetX: event.offsetX, offsetY: event.offsetY };
  }
  clearHover() {
    this.hoverPoint = null;
    if (!this.hover) return;
    const { index } = this.hover;
    if (this.hover.spacingMark) this.panes[index].canvas.style.cursor = "";
    this.hover = null;
    if (!this.closed && this.state) this.paintPane(this.panes[index], index);
  }
  canvasHit(index, e, includeLocked = false, background = false, guide = false, drill = false, pendingSelection, { skipConnectors = false } = {}) {
    const pane = this.panes[index];
    const x = (e.offsetX - pane.left) / pane.scale;
    const y = (e.offsetY - pane.top) / pane.scale;
    const slide = this.stagedSlide(index);
    if (slide && !pointInSlideStage(slide, x, y)) return;
    const pad = guide ? 0 : LAYER_HIT_PAD / pane.scale;
    const deep = !includeLocked && !guide && (e.metaKey || e.ctrlKey);
    const hits = r => {
      if (r.hidden || (!includeLocked && r.locked)) return false;
      if (r.type === "GROUP" && r.coverage) return r.coverage.some(hits);
      if (deep && r.type === "INSTANCE" && r.coverage) {
        if (r.clip && (x < r.x || y < r.y || x > r.x + r.width || y > r.y + r.height)) return false;
        return r.coverage.some(hits);
      }
      if (r.frameCoverage) {
        const local = { x: x - r.x, y: y - r.y };
        const point = r.axes ? new DOMMatrix(r.axes).inverse().transformPoint(local) : local;
        const inside = point.x >= 0 && point.x <= r.width && point.y >= 0 && point.y <= r.height;
        return (inside || !r.clip) && ((inside && r.hasPaint) || r.frameCoverage.some(hits));
      }
      if (r.connector) {
        if (skipConnectors) return false;
        const { path, weight, label } = r.connector;
        if (label && x >= label.x - pad && x <= label.x + label.width + pad &&
            y >= label.y - pad && y <= label.y + label.height + pad) return true;
        if (!path) return false;
        const reach = weight / 2 + 4 + pad;
        if (x < r.x - reach || x > r.x + r.width + reach ||
            y < r.y - reach || y > r.y + r.height + reach) return false;
        const ctx = pane.canvas.getContext("2d");
        ctx.save();
        ctx.resetTransform();
        ctx.lineWidth = 2 * reach;
        ctx.lineCap = "round";
        ctx.setLineDash([]);
        const hit = ctx.isPointInStroke(new Path2D(path), x, y);
        ctx.restore();
        return hit;
      }
      if (!r.outline) {
        const dx = x - r.x, dy = y - r.y;
        if (r.frame && r.axes) {
          const local = new DOMMatrix(r.axes).inverse().transformPoint({ x: dx, y: dy });
          return local.x >= 0 && local.x <= r.width && local.y >= 0 && local.y <= r.height;
        }
        if (r.textBox || r.boxHit) {
          const point = r.axes ? new DOMMatrix(r.axes).inverse().transformPoint({ x: dx, y: dy }) : { x: dx, y: dy };
          return point.x >= -pad && point.y >= -pad && point.x <= r.width + pad && point.y <= r.height + pad;
        }
        return dx >= 0 && dy >= 0 && (guide || (r.frame && (!r.parts || background))
          ? dx <= r.width && dy <= r.height
          : dx < r.width && dy < r.height);
      }
      const reach = pad + strokeReach(r.outline);
      const box = r.bounds ?? r;
      if (x < box.x - reach || x > box.x + box.width + reach ||
          y < box.y - reach || y > box.y + box.height + reach) return false;
      if (r.worldOutline) {
        const local = new DOMMatrix(r.axes).inverse().transformPoint({ x: x - r.x, y: y - r.y });
        return hitsShape(null, { ...r.outline, x: 0, y: 0, rotation: 0, flipX: false, flipY: false }, local.x, local.y, pad);
      }
      // Frame children are already in page coordinates.
      return hitsShape(null, { ...r.outline, x: r.x, y: r.y }, x, y, pad);
    };
    const drillContents = child => {
      const selected = pendingSelection ?? this.state.paneSelections?.[index] ?? this.state.selection;
      let current = child, enter = drill;
      while (!guide && current.contents && !current.locked) {
        const open = current.contents.some(part => layerRows(part).some(item => selected.includes(item.id)));
        if (!enter && !deep && !open) break;
        const next = current.contents.findLast(hits);
        if (!next) break;
        current = next;
        enter = enter && open;
      }
      return current;
    };
    const rows = slide ? [slide] : (this.state.panePages?.[index] ?? this.state).rows;
    const preview = pane.canvas === this.activeCanvas() && this.sizeLimitDraft?.preview;
    for (let i = rows.length - 1; i >= 0; i--) {
      const row = rows[i].id === preview?.id ? preview.row : rows[i];
      if (!guide &&
          row.contents && !row.hidden && (includeLocked || !row.locked) &&
          (row.clip ? hits(row) : !row.childrenInside ||
            (x >= row.x - pad && x <= row.x + row.width + pad &&
             y >= row.y - pad && y <= row.y + row.height + pad))) {
        const contentHit = child => !(includeLocked && row.boundTextContents && child.editableText) && hits(child);
        const item = row.firstOnTop ? row.contents.find(contentHit) : row.contents.findLast(contentHit);
        if (item) return row.locked ? row : row.layoutMode === "NONE" ? drillContents(item) : item;
      }
      if (row.parts && (includeLocked || !row.locked) && (!row.clip || hits(row))) {
        // A frame in a section is already open. Its empty interior starts
        // a local marquee, while a secondary press selects the frame.
        if (row.section) {
          const selected = pendingSelection ?? this.state.paneSelections?.[index] ?? this.state.selection;
          // Find painted content first. A normal click stops at the first
          // closed frame, a double-click enters just one more level.
          const sectionHit = (parent, enter) => {
            const children = parent.contents;
            for (let k = 0; k < children.length; k++) {
              const child = children[parent.firstOnTop ? k : children.length - 1 - k];
              if (!child.frame) {
                if (hits(child)) return child;
                continue;
              }
              if (child.hidden || (child.locked && !includeLocked)) continue;
              const inside = hits(child);
              if (!inside && child.clip) continue;
              // A secondary press searches a selected frame directly.
              // A normal press can still drag the selected frame.
              const open = (includeLocked && selected.includes(child.id)) ||
                child.contents?.some(part => layerRows(part).some(item => selected.includes(item.id)));
              const hit = child.contents && sectionHit(child, enter && open);
              if (hit) return !child.locked && (open || enter || (!includeLocked && (e.metaKey || e.ctrlKey))) ? hit : child;
              if (inside && child.hasPaint) {
                if (!child.locked && (enter || open) && (includeLocked || !(e.metaKey || e.ctrlKey))) {
                  const gap = child.contents?.findLast(item => item.frame && hits(item));
                  if (gap) return gap;
                }
                return child;
              }
            }
          };
          let fallback;
          for (let j = row.parts.length - 1; j >= 0; j--) {
            const frame = row.parts[j];
            if (frame.hidden) continue;
            const inside = hits(frame);
            if (frame.contents && (includeLocked || !frame.locked) && (inside || !frame.clip)) {
              const leaf = sectionHit(frame, drill);
              if (leaf) return row.locked ? row : frame.locked ? frame : leaf;
            }
            if (!inside) continue;
            // A top-level auto-layout frame owns its gaps. On a plain
            // press an immediate child frame can still take the point.
            if (frame.ownsGaps || frame.hasPaint) {
              if (row.locked) return row;
              if (!frame.locked && (includeLocked || !(e.metaKey || e.ctrlKey))) {
                const child = frame.contents?.findLast(item => item.frame && hits(item));
                if (child) return child;
              }
              if (frame.ownsGaps) return frame;
            }
            if (!frame.hasPaint) {
              if (!frame.contents) fallback ??= frame;
              continue;
            }
            if (row.locked) return row;
            if (frame.contents && !includeLocked && !guide && !drill && !e.metaKey && !e.ctrlKey)
              return background ? { ...frame, parts: frame.contents } : undefined;
            return frame;
          }
          // Empty clear frames are a plain-click fallback on painted section padding.
          if (row.hasPaint && hits(row)) {
            if (fallback && (includeLocked || !(e.metaKey || e.ctrlKey))) return row.locked ? row : fallback;
            return background || e.metaKey || e.ctrlKey ? row : undefined;
          }
          continue;
        }
        // Deep presses pass through empty frames to the enclosing paint.
        let empty;
        const child = row.parts.findLast(part => {
          if (!hits(part)) return false;
          if (!part.frame || part.hasPaint || (part.contents ?? part.coverage)?.some(hits)) return true;
          if (!deep) empty ??= part;
          return false;
        }) ?? empty;
        if (child) {
          if (row.locked) return row;
          // Keep ancestors of the selection open. A double-click enters
          // the first closed frame, while Command follows the full path.
          return drillContents(child);
        }
      }
      if (hits(row)) {
        if (!guide && row.contents && !row.ownsGaps) {
          if (!row.hasPaint) continue;
          if (includeLocked || e.metaKey || e.ctrlKey) return row;
          return background ? { ...row, parts: row.contents } : undefined;
        }
        if (row.parts && !row.ownsGaps && (!row.hasPaint || (!background && !e.metaKey && !e.ctrlKey))) continue;
        return row;
      }
    }
  }
  beginZoom(index, event) {
    const pane = this.panes[index];
    const { canvas, requestedCamera } = pane;
    // A rapid second press can precede the worker reply to the first.
    // Compose it at the requested transform, including a new pointer anchor.
    const scale = requestedCamera?.zoom ?? pane.scale;
    const left = requestedCamera ? canvas.clientWidth / 2 - requestedCamera.x * scale : pane.left;
    const top = requestedCamera ? canvas.clientHeight / 2 - requestedCamera.y * scale : pane.top;
    const rect = canvas.getBoundingClientRect();
    const point = e => {
      const sx = e.clientX - rect.left, sy = e.clientY - rect.top;
      return { sx, sy, cx: (sx - left) / scale, cy: (sy - top) / scale };
    };
    const drag = { canvas, pointer: event.pointerId, point, pressView: { scale, left, top } };
    const size = { width: canvas.clientWidth, height: canvas.clientHeight };
    const centerOn = (x, y, level) => this.navigate(index, {
      x, y, zoom: Math.max(minZoom, Math.min(256, level)),
    });
    startZoomDrag(point(event), event.altKey, {
      state: { zoom: scale },
      setMarquee: box => {
        drag.marquee = box;
        this.paint();
      },
      centerOn,
      setZoomAroundPoint: (level, x, y) => {
        const zoom = Math.max(minZoom, Math.min(256, level));
        centerOn((x - left) / scale + (size.width / 2 - x) / zoom,
          (y - top) / scale + (size.height / 2 - y) / zoom, zoom);
      },
      zoomToBounds: (x, y, right, bottom, { insets }) => {
        const width = right - x, height = bottom - y;
        const { zoom } = fitViewport({ x, y, width, height }, size, insets);
        centerOn(x + width / 2, y + height / 2, zoom);
      },
    }, tool => { drag.zoomTool = tool; });
    canvas.setPointerCapture(event.pointerId);
    this.drag = drag;
  }
  wheelFrames = new Map();
  cancelWheel() {
    this.fling?.stop();
    this.fling = null;
    cancelAnimationFrame(this.wheelFrame);
    this.wheelFrame = undefined;
    this.wheelFrames.clear();
    this.gesture = null;
  }
  scheduleWheel() {
    if (this.wheelFrames.size)
      this.wheelFrame ??= requestAnimationFrame(() => this.flushWheel());
  }
  queueWheel(index, step, event) {
    this.clearHover();
    const pane = this.panes[index];
    const pending = this.wheelFrames.get(index) ?? { dx: 0, dy: 0, factor: 1 };
    // Process the most recently wheeled pane last so it ends up active.
    this.wheelFrames.delete(index);
    this.wheelFrames.set(index, pending);
    this.scheduleWheel();
    if (step.kind === "minimap") {
      // A pending Fit has no camera yet. Remember world anchors now, then
      // compose in order against the settled pane at flush time.
      const steps = pending.steps ?? [];
      if (pending.point) steps.push({ point: pending.point, factor: pending.factor, absolute: pending.absolute });
      steps.push(step);
      this.wheelFrames.set(index, { dx: 0, dy: 0, factor: 1, steps });
      return;
    }
    if (step.kind === "zoom" || step.kind === "gesture") {
      const box = pane.canvas.getBoundingClientRect();
      pending.point = { x: event.clientX - box.left, y: event.clientY - box.top };
      if (step.kind === "gesture") {
        pending.absolute = step.zoom;
        pending.factor = 1;
      } else pending.factor *= step.scale;
    } else {
      pending.dx += step.dx;
      pending.dy += step.dy;
    }
  }
  inspectorBlocksNavigation() {
    const field = this.host.shadowRoot.activeElement;
    // A closed-label choice commits immediately. Only an open editor
    // needs its selection protected while the popup owns focus.
    return field === this.area || field === this.hue || field === this.alpha || this.modelSliders.includes(field) || this.channels.includes(field) || field === this.colorHex || field === this.maxLines || field === this.fontSize || this.axisFields?.includes(field) || this.textLengthInputs.includes(field) || this.spacingInputs.includes(field) || this.lengthInputs.includes(field) || (this.typography.includes(field) ? !!this.textSelection : this.inspectorInputs.includes(field));
  }
  flushWheel() {
    this.wheelFrame = undefined;
    if (this.closed || !this.state || this.drag || this.resizing || document.hidden ||
        this.inspectorBlocksNavigation()) return this.cancelWheel();
    if (this.busy) return this.scheduleWheel();
    const [index, pending] = this.wheelFrames.entries().next().value;
    this.wheelFrames.delete(index);
    this.scheduleWheel();
    const pane = this.panes[index];
    if (pane.scale < minZoom) return;
    const camera = this.wheelCamera(pane, pending);
    if (camera) {
      // Focusing the other pane starts a separate activation and loses
      // the first wheel step. Let navigate activate it with the camera.
      if (this.typography.includes(this.host.shadowRoot.activeElement)) this.activeCanvas().focus({ preventScroll: true });
      this.navigate(index, camera);
    }
  }
  wheelCamera(pane, pending) {
    const { dx, dy, point, steps } = pending;
    const halfWidth = pane.canvas.clientWidth / 2, halfHeight = pane.canvas.clientHeight / 2;
    let zoom = pane.scale;
    let x = (halfWidth - pane.left) / zoom, y = (halfHeight - pane.top) / zoom;
    if (!point && !steps) {
      if (!dx && !dy) return;
      return { x: x + dx / zoom, y: y + dy / zoom, zoom };
    }
    // Zoom wins a mixed frame. Canvas runs use the last screen point.
    // Each minimap step keeps its own world point and zoom clamp.
    const applyZoom = step => {
      const next = Math.max(minZoom, Math.min(256, (step.absolute ?? zoom) * step.factor));
      if (step.point) {
        x += (step.point.x - halfWidth) * (1 / zoom - 1 / next);
        y += (step.point.y - halfHeight) * (1 / zoom - 1 / next);
      } else {
        x = step.x + (x - step.x) * zoom / next;
        y = step.y + (y - step.y) * zoom / next;
      }
      zoom = next;
    };
    if (steps) for (const step of steps) applyZoom(step);
    if (point) applyZoom(pending);
    return { x, y, zoom };
  }
  setZoomCursor(cursor) {
    for (const { canvas } of this.panes) {
      if (this.drag?.pan && this.drag.canvas === canvas) continue;
      canvas.style.cursor = cursor;
    }
  }
  focusAfterPan(canvas) {
    const held = this.hand;
    const zoomKey = this.zoomKey;
    const cursor = zoomKey?.canvas.style.cursor;
    canvas.focus({ preventScroll: true });
    if (zoomKey && this.host.shadowRoot.activeElement === canvas) {
      this.zoomKey = { ...zoomKey, canvas };
      this.setZoomCursor(cursor);
    }
    if (held && this.host.shadowRoot.activeElement === canvas) {
      this.hand = canvas;
      canvas.style.cursor = grab;
    }
  }
  panPreview(pane) {
    return this.drag?.canvas === pane.canvas ? this.drag.pan : pane.releasedPan;
  }
  navigate(index, camera, pan) {
    const pane = this.panes[index];
    if (this.stagedSlide(index)) {
      this.tabs.get(this.active).slideStage.camera = camera;
      this.paintPane(pane, index);
      return;
    }
    if (pane.requestedCamera) {
      pane.requestedCamera = camera;
      return;
    }
    return this.run(async () => {
      // A spacing raster may finish between pointer-up and the camera reply.
      // Keep that repaint on the last displayed frame.
      if (pan && this.canvasSpacingEditor?.canvas === pane.canvas) pane.releasedPan = pan;
      pane.requestedCamera = camera;
      try {
        do {
          camera = pane.requestedCamera;
          await this.applyOnce(null, { op: "zoomPane", index, camera, revision: this.state.revision });
        } while (!this.closed && pane.requestedCamera !== camera);
      } finally {
        delete pane.requestedCamera;
        if (pane.releasedPan) {
          delete pane.releasedPan;
          if (!this.closed) this.paintPane(pane, index);
        }
      }
      const pending = this.pendingEdits.find(edit => edit.spacing);
      if (pending?.current()) {
        await this.applyOnce(pending.spacing);
        if (!this.closed) this.showRevision();
      }
      // Keep keyboard zoom and page shortcuts on the newly active canvas.
      if (!this.closed && this.host.shadowRoot.activeElement?.matches("canvas"))
        this.focusAfterPan(pane.canvas);
    }, false, true, index === (this.state.activePane ?? 0));
  }
  bindPinch(c, index) {
    const pane = this.panes[index];
    const tracking = () => this.drag?.canvas === c && this.drag.pinch;
    const momentum = createPanMomentum((dx, dy) => {
      this.queueWheel(index, { kind: "pan", dx: -dx, dy: -dy });
    }, { onEnd: () => { this.fling = null; } });
    const measure = ([a, b]) => {
      const rect = c.getBoundingClientRect();
      return {
        x: (a.clientX + b.clientX) / 2 - rect.left,
        y: (a.clientY + b.clientY) / 2 - rect.top,
        distance: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY),
      };
    };
    // A pinch can straddle the canvas and a count. Touch targets stay
    // fixed even if the zoom preview replaces the original button.
    const contacts = event => event.touches
      ? Array.from(event.touches).filter(({ target }) => target === c ||
          target.closest?.("[data-cluster-pane]")?.dataset.clusterPane === String(index))
      : event.targetTouches;
    const startPinch = event => {
      if (this.fling) this.cancelWheel();
      const continuing = tracking();
      const fingers = contacts(event);
      if (fingers.length > 1 && this.drag?.pinPane === pane) this.drag.cancel();
      if (fingers.length !== 2) {
        if (continuing) this.cancelMove();
        return;
      }
      if (this.closed || !this.state || this.state.tour ||
          this.resizing || pane.scale < minZoom ||
          (!continuing && this.drag && (!this.drag.touch || this.drag.canvas !== c))) return;
      event.preventDefault();
      if (!continuing) this.cancelMove();
      const start = measure(fingers);
      if (!start.distance || this.busy) return this.cancelMove();
      this.activeCanvas().focus();
      if (this.busy) return;
      const pan = continuing ? this.drag.pan : { zoom: pane.scale, left: pane.left, top: pane.top };
      this.drag = { canvas: c, pan, pinch: {
        distance: start.distance, scale: pan.zoom,
        x: (start.x - pan.left) / pan.zoom, y: (start.y - pan.top) / pan.zoom,
      } };
    };
    const movePinch = event => {
      const start = tracking();
      if (!start) return;
      const fingers = contacts(event);
      if (start.remaining) {
        if (fingers.length !== 1) return;
        event.preventDefault();
        const [finger] = fingers;
        momentum.track(finger.clientX, finger.clientY, event.timeStamp);
        this.drag.pan.left = finger.clientX - start.x;
        this.drag.pan.top = finger.clientY - start.y;
        return this.paint();
      }
      if (fingers.length !== 2) return;
      event.preventDefault();
      const { x, y, distance } = measure(fingers);
      const zoom = Math.max(minZoom, Math.min(256, start.scale * distance / start.distance));
      this.drag.pan = { zoom, left: x - start.x * zoom, top: y - start.y * zoom };
      this.paint();
    };
    const cancelPinch = () => {
      if (tracking()) this.cancelMove();
    };
    const endPinch = event => {
      if (!tracking()) return;
      event.preventDefault();
      const { left, top, zoom } = this.drag.pan;
      const fingers = contacts(event);
      if (fingers.length === 1) {
        const [finger] = fingers;
        const remaining = { x: finger.clientX, y: finger.clientY, time: event.timeStamp };
        momentum.reset();
        momentum.track(remaining.x, remaining.y, remaining.time);
        this.drag.pinch = { remaining, x: remaining.x - left, y: remaining.y - top };
        return;
      }
      const { remaining } = this.drag.pinch;
      const lifted = event.changedTouches?.[0];
      this.drag = null;
      if (remaining && lifted && pannedAfterPinch(remaining, {
        x: lifted.clientX, y: lifted.clientY, time: event.timeStamp,
      }) && momentum.release(event.timeStamp)) this.fling = momentum;
      if (zoom === pane.scale && left === pane.left && top === pane.top) return;
      this.navigate(index, {
        zoom, x: (c.clientWidth / 2 - left) / zoom, y: (c.clientHeight / 2 - top) / zoom,
      });
    };
    pane.bindPinch = target => {
      if (target !== c) target.dataset.clusterPane = index;
      target.addEventListener("touchstart", startPinch, { passive: false });
      target.addEventListener("touchmove", movePinch, { passive: false });
      target.addEventListener("touchcancel", cancelPinch);
      target.addEventListener("touchend", endPinch, { passive: false });
    };
    pane.bindPinch(c);
  }
  togglePixelSnap() {
    this.pixelSnapOff = !this.pixelSnapOff;
    try { localStorage.setItem(pixelSnapKey, this.pixelSnapOff ? "off" : "on"); } catch {}
    this.labelPanes();
  }
  toggleCanvasAid(id, canvas) {
    const tab = this.tabs.get(this.active);
    if (!tab) return;
    if (id !== "view-pixel-grid") {
      if (this.drag?.guideAxis) this.cancelMove();
      delete canvas.dataset.guideAxis;
      this.clearHover();
    }
    if (id === "view-rulers") tab.hideRulers = !tab.hideRulers;
    else if (id === "view-guides") {
      delete tab.selectedGuide;
      tab.guideVisibility = (tab.guideVisibility ?? 0) + 1;
      tab.hideGuides = !tab.hideGuides;
    } else tab.hidePixelGrid = !tab.hidePixelGrid;
    this.publishCanvasAids();
    this.paint();
  }
  publishCanvasAids() {
    const tab = this.tabs.get(this.active);
    this.events.emit("canvasAids", [
      !tab?.hideRulers && "rulers", !tab?.hideGuides && "guides", !tab?.hidePixelGrid && "pixel-grid",
    ].filter(Boolean).join("|"));
  }
  setMinimapHidden(hidden) {
    this.hideMinimap = hidden;
    this.events.emit("minimapShown", !hidden);
    try { localStorage.setItem(minimapKey, hidden ? "off" : "on"); } catch {}
    this.labelPanes();
    this.paint();
  }
  closeCanvasSpacingEditor() {
    const draft = this.canvasSpacingEditor;
    if (!draft) return;
    this.canvasSpacingEditor = null;
    draft.input.remove();
    draft.preview?.raster?.bitmap.close();
    return draft;
  }
  vectorizeCurrent(tab, snapshot) {
    const current = this.state;
    return !this.closed && this.tabs.get(this.active) === tab && current?.incarnation === snapshot.incarnation &&
      current.visit === snapshot.visit && current.page === snapshot.page && current.activePane === snapshot.activePane &&
      current.revision === snapshot.revision && current.canVectorizeImage &&
      current.selection.length === 1 && current.selection[0] === snapshot.selection[0];
  }
  async convertToVector(tab, snapshot) {
    const provider = globalThis.openPencilVectorizeProvider;
    if (typeof provider !== "function" || tab.vectorizing || this.busy || !this.vectorizeCurrent(tab, snapshot)) return;
    tab.vectorizing = true;
    try {
      const prepared = await this.ask(tab.worker, { op: "prepareVectorizeImage", id: snapshot.selection[0],
        revision: snapshot.revision, visit: snapshot.visit });
      if (!prepared || !this.vectorizeCurrent(tab, snapshot)) return;
      const svg = await provider(prepared.pngBytes);
      if (this.busy || !this.vectorizeCurrent(tab, snapshot)) return;
      await this.run(() => {
        if (this.vectorizeCurrent(tab, snapshot)) return this.applyOnce({ kind: "vector", op: "vectorizeImage",
          id: prepared.id, imageHash: prepared.imageHash, svg });
      });
    } catch (error) {
      if (this.vectorizeCurrent(tab, snapshot)) this.notice(error.message ?? String(error), true);
    } finally {
      delete tab.vectorizing;
    }
  }
  bindMinimap(pane, index) {
    const { canvas, map } = pane;
    const menu = pane.section.querySelector(".map-menu");
    const hide = menu.firstElementChild;
    const dismiss = () => {
      if (menu.matches(":popover-open")) menu.hidePopover();
      if (this.state) this.activeCanvas().focus({ preventScroll: true });
    };
    map.oncontextmenu = e => {
      e.preventDefault();
      if (this.drag?.mapPane === pane) this.cancelMove();
      if (!this.state || this.closed || this.drag || this.resizing || map.hidden) return;
      this.cancelWheel();
      if (!menu.matches(":popover-open")) menu.showPopover();
      menu.style.left = Math.max(4, Math.min(e.clientX, innerWidth - menu.offsetWidth - 4)) + "px";
      menu.style.top = Math.max(4, Math.min(e.clientY, innerHeight - menu.offsetHeight - 4)) + "px";
      hide.focus({ preventScroll: true });
    };
    // Releasing Control first can dismiss the opening menu before pointerup
    // in WebKit or before click in Chromium. A later press while busy
    // may leave focus on the old item, so remember the opening press.
    let openingMenu = false;
    const keepMenu = e => {
      if (openingMenu && hide.matches(":focus") && !menu.matches(":popover-open")) menu.showPopover();
      if (e.type === "click") openingMenu = false;
    };
    map.addEventListener("pointerup", keepMenu);
    map.addEventListener("click", keepMenu);
    menu.onkeydown = e => {
      if (e.key === "Escape" || e.key === "Tab") {
        dismiss();
        if (e.key === "Escape") e.preventDefault();
      } else if (["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) e.preventDefault();
    };
    hide.onclick = () => {
      dismiss();
      this.setMinimapHidden(true);
    };
    const point = e => {
      const rect = map.getBoundingClientRect();
      return minimapToWorld(pane.overview.fit, e.clientX - rect.left, e.clientY - rect.top);
    };
    map.ondblclick = e => {
      if (e.button !== 0 || this.closed || !this.state || this.drag || this.resizing || map.hidden) return;
      e.preventDefault();
      this.cancelWheel();
      // The first outside press can still be centring this pane.
      if (this.busy && this.mapActivation === index)
        this.afterEdit ??= ["zoomPane", { index, level: null }];
      else if (pane.requestedCamera) pane.requestedCamera = null;
      else this.command("zoomPane", { index, level: null });
    };
    // Core applyZoom uses raw deltaY here, including on a plain wheel.
    map.onwheel = e => {
      if (e.defaultPrevented || this.closed || !this.state || this.drag || this.resizing ||
          !pane.overview || pane.scale < minZoom || this.inspectorBlocksNavigation()) return;
      e.preventDefault();
      if (!e.deltaY) return;
      if (this.fling) this.cancelWheel();
      const { x, y } = point(e);
      const scale = Math.min(ZOOM_SCALE_MAX, Math.max(ZOOM_SCALE_MIN, Math.exp(-e.deltaY / ZOOM_DIVISOR)));
      this.queueWheel(index, { kind: "minimap", x, y, factor: scale });
    };
    const owns = e => this.drag?.mapPane === pane && e.pointerId === this.drag.pointer;
    map.onpointerdown = e => {
      openingMenu = false;
      // Keep the opening release even if the mouse slips off the map.
      if ((e.button === 2 || (e.ctrlKey && e.button === 0 && /Mac/.test(navigator.platform))) && !this.drag && !this.resizing) {
        openingMenu = true;
        map.setPointerCapture(e.pointerId);
        return;
      }
      if (e.button !== 0 || !e.isPrimary || !this.state || this.closed) return;
      // A second press while centring must not blur the focused canvas.
      e.preventDefault();
      if (this.busy || this.drag || this.resizing || pane.scale < minZoom || !pane.overview) return;
      this.activeCanvas().focus({ preventScroll: true });
      if (this.busy || !pane.overview) return;
      this.cancelWheel();
      this.clearHover();
      const { x, y } = point(e);
      const { minX, minY, maxX, maxY } = pane.overview.viewport;
      const inside = x >= minX && x <= maxX && y >= minY && y <= maxY;
      pane.overview.grab = inside ? { x: x - (minX + maxX) / 2, y: y - (minY + maxY) / 2 } : { x: 0, y: 0 };
      map.setPointerCapture(e.pointerId);
      this.drag = { canvas, pointer: e.pointerId, mapPane: pane, pan: { left: pane.left, top: pane.top } };
      if (!inside) map.onpointermove(e);
    };
    map.onpointermove = e => {
      if (!owns(e)) return;
      const grab = pane.overview?.grab;
      if (!grab) return this.cancelMove();
      const { x, y } = point(e);
      const { panX, panY } = panToCenter({ zoom: pane.scale }, x - grab.x, y - grab.y,
        canvas.clientWidth, canvas.clientHeight);
      this.drag.pan = { left: panX, top: panY };
      this.paintPane(pane, index);
    };
    map.onpointerup = e => {
      if (!owns(e)) return;
      map.onpointermove(e);
      if (!owns(e)) return;
      const { left, top } = this.drag.pan;
      this.drag = null;
      delete pane.overview.grab;
      if (Math.abs(left - pane.left) < 1e-6 && Math.abs(top - pane.top) < 1e-6) {
        this.paintPane(pane, index);
        if (index !== (this.state.activePane ?? 0) && !this.busy) {
          this.mapActivation = index;
          this.focusPane(index);
        }
        return;
      }
      this.navigate(index, { x: (canvas.clientWidth / 2 - left) / pane.scale,
        y: (canvas.clientHeight / 2 - top) / pane.scale, zoom: pane.scale });
    };
    map.onpointercancel = map.onlostpointercapture = e => {
      if (owns(e)) this.cancelMove();
    };
  }
  bindInput(c, index) {
    this.bindPinch(c, index);
    const pane = this.panes[index];
    const connectorTarget = event => this.canvasHit(index, event, true, true, false, false, undefined, { skipConnectors: true });
    const vectorCurrent = ({ tab, worker, page, visit, revision, index: owner, pressView, path }) =>
      !this.closed && this.active === tab && this.worker === worker && this.state?.page === page &&
      this.state.visit === visit && this.state.revision === revision && owner === index &&
      owner === (this.state.activePane ?? 0) && pane.left === pressView.left &&
      pane.top === pressView.top && pane.scale === pressView.scale &&
      (!path || this.state.openVectorPath?.id === path.id);
    const vectorPoint = (event, { pressView: { left, top, scale } }) => {
      const box = c.getBoundingClientRect();
      return { x: (event.clientX - box.left - left) / scale, y: (event.clientY - box.top - top) / scale };
    };
    const finishPen = closed => {
      const draft = this.penDraft;
      const valid = !this.busy && vectorCurrent(draft);
      this.cancelMove();
      if (valid && !draft.path && draft.points.length >= (closed ? 3 : 2))
        return this.apply({ kind: "vector", op: "penCommit", points: draft.points, closed });
    };
    const enterPathEdit = () => {
      if (this.closed || this.busy || this.drag || this.hand || this.zoomKey || this.resizing ||
          index !== (this.state.activePane ?? 0) || !this.state.openVectorPath) return false;
      const pen = this.drawTool === "PEN";
      this.cancelMove();
      this.pathEdit = this.state.openVectorPath.id;
      if (pen) this.drawTool = "PEN";
      this.syncModeTools();
      this.paintPane(pane, index);
      return true;
    };
    const endpointDistance = (end, point) => Math.hypot(end.x - point.x, end.y - point.y) * pane.scale;
    const openPathStrokeHit = event => {
      const path = this.state.openVectorPath;
      if (!path || index !== (this.state.activePane ?? 0)) return false;
      const ctx = c.getContext("2d");
      ctx.save();
      ctx.resetTransform();
      ctx.setLineDash([]);
      ctx.lineWidth = 2 * LAYER_HIT_PAD / pane.scale;
      ctx.lineCap = "round";
      const hit = ctx.isPointInStroke(openVectorOutline(path), (event.offsetX - pane.left) / pane.scale,
        (event.offsetY - pane.top) / pane.scale);
      ctx.restore();
      return hit;
    };
    const closeTangent = (point, { press, target }) => {
      if (point.x === press.x && point.y === press.y) return undefined;
      const dx = point.x - target.x, dy = point.y - target.y;
      return dx || dy ? { dx, dy } : undefined;
    };
    const extendPencil = (event, draft) => {
      const point = vectorPoint(event, draft);
      const last = draft.points.at(-1);
      if (point.x !== last.x || point.y !== last.y) draft.points.push(point);
      draft.straight = Boolean(event.shiftKey);
    };
    this.bindMinimap(pane, index);
    const wheelStep = createWheelSteps(undefined, () => Number(this.zoomSpeed ?? 1));
    const canNavigate = () => !this.closed && this.state && !this.state.tour &&
      !this.drag && !this.resizing && !this.inspectorBlocksNavigation() &&
      pane.scale >= minZoom;
    // WebKit gesture scales are relative to the start, not the last event.
    c.addEventListener("gesturestart", event => {
      if (event.defaultPrevented || !canNavigate()) return;
      event.preventDefault();
      if (this.fling) this.cancelWheel();
      // A fresh sequence replaces an unpainted gesture on the same pane.
      if (this.wheelFrames.get(index)?.absolute !== undefined) {
        this.wheelFrames.delete(index);
        if (!this.wheelFrames.size) this.cancelWheel();
      }
      this.gesture = { index, zoom: pane.requestedCamera?.zoom ?? pane.scale };
    }, { passive: false });
    c.addEventListener("gesturechange", event => {
      if (this.gesture?.index !== index || event.defaultPrevented) return;
      event.preventDefault();
      if (!canNavigate() || !Number.isFinite(event.scale) || event.scale <= 0 ||
          !Number.isFinite(event.clientX) || !Number.isFinite(event.clientY)) return;
      const zoom = this.gesture.zoom * event.scale ** (PINCH_SCALE_EXPONENT * Number(this.zoomSpeed ?? 1));
      this.queueWheel(index, { kind: "gesture", zoom }, event);
      const box = c.getBoundingClientRect();
      this.hoverPoint = { index, offsetX: event.clientX - box.left, offsetY: event.clientY - box.top };
    }, { passive: false });
    c.addEventListener("gestureend", event => {
      if (this.gesture?.index !== index) return;
      event.preventDefault();
      this.gesture = null;
    }, { passive: false });
    c.onwheel = event => {
      if (event.defaultPrevented || !canNavigate()) return;
      event.preventDefault();
      if (this.fling) this.cancelWheel();
      this.queueWheel(index, wheelStep(event), event);
      this.hoverPoint = { index, offsetX: event.offsetX, offsetY: event.offsetY };
    };
    c.onfocus = () => {
      if (this.pendingCommentFocus?.canvas !== c && this.state?.paneSelections && index !== this.state.activePane)
        this.focusPane(index);
    };
    const guideTarget = pane.guideTarget = e => {
      const tab = this.tabs.get(this.active);
      // Leave ordinary selection and pane activation available wherever
      // this canvas cannot determine the guide owner.
      if (e.pointerType !== "mouse" || this.stagedSlide(index) || tab?.hideGuides || index !== (this.state.activePane ?? 0) ||
          (this.state.framed && (!this.state.rows[0]?.parts || this.state.rows[0]?.section))) return;
      if (!tab?.hideRulers && (e.offsetX < 20) !== (e.offsetY < 20))
        return { axis: e.offsetX < 20 ? "x" : "y" };
      return guideHit(pane, this.state.panePages?.[index] ?? this.state, e.offsetX, e.offsetY);
    };
    c.onpointerleave = () => {
      this.publishRoomCursor(pane, null);
      delete c.dataset.guideAxis;
      if (this.hover?.index === index || this.hoverPoint?.index === index) this.clearHover();
      if (!this.drag && this.penDraft?.index === index && this.penDraft.cursor) {
        this.penDraft.cursor = null;
        this.paintPane(pane, index);
      }
    };
    const selectLabel = async (id = this.labelTarget(), point, detached = false) => {
      const opening = () => !detached && !point?.pane && this.selectingText === c &&
        this.host.shadowRoot.activeElement === c;
      let draft;
      await this.run(async () => {
        this.selectingText = c;
        try {
          if (point) await this.applyOnce({ kind: "select", ids: [id] });
          if (this.closed || (!opening() && !point?.edits.length) || this.labelTarget() !== id) return;
          const { revision, visit } = this.state;
          const result = await this.ask(this.worker, { op: "selectText", id, revision, visit });
          if (this.closed || this.labelTarget() !== id) return;
          const commitOnly = !opening();
          if (commitOnly && (!point?.edits.length || result.text.includes("\r"))) return;
          this.startLabelInput(c, id, result, undefined, commitOnly);
          if (point && !result.text.includes("\r")) {
            const label = this.textSelection;
            beginLabelRange(label, commitOnly);
            point.attached = !commitOnly;
            label.point = point;
            if (point.finish || commitOnly) label.finish = true;
            if (commitOnly) draft = label;
            else this.previewLabel(label);
          }
        } finally {
          this.selectingText = null;
        }
      }, false, true);
      if (draft && this.textSelection === draft) await this.previewLabel(draft);
    };
    let choosingLayer, pressedBox, spacingClick;
    c.onclick = e => {
      const destination = this.switchingLabel;
      if (e.detail >= 3 && destination?.canvas === c && this.selectingText === c) {
        (destination.lastClick ?? destination).press = { all: true };
        return;
      }
      const selection = this.textSelection;
      if (e.detail >= 3 && selection?.canvas === c && selection.press && (selection.press.box || selection.point?.check)) {
        selection.press.all = true;
        return;
      }
      if (e.detail < 3 || selection?.canvas !== c || !selection.changed || selection.preedit ||
          selection.input.hasAttribute("aria-invalid")) return;
      if (selection.point?.history) {
        const click = selection.point.edits.at(-1)?.click;
        if (click) (click.press ??= {}).all = true;
        return;
      }
      if (selection.point?.edits.length) return;
      // The third press may still have a caret request in flight.
      delete selection.point;
      selection.input.select();
      this.previewLabel(selection);
    };
    c.ondblclick = async e => {
      if (pressedBox) return;
      const destination = this.switchingLabel;
      if (destination?.canvas === c && this.selectingText === c &&
          this.canvasHit(index, e, false, true, true)?.id === destination.id) {
        (destination.lastClick ?? destination).word = true;
        return;
      }
      if (this.textSelection?.canvas === c) {
        this.placeLabelCaret(c, pane, e, true);
        return;
      }
      if (e.button || e.shiftKey || e.metaKey || e.ctrlKey || e.altKey || this.drag || this.hand ||
          this.zoomKey || !this.state || this.state.tour || this.resizing || guideTarget(e)) return;
      if (spacingClick && !this.busy && currentSpacing(spacingClick)) {
        e.preventDefault();
        const { row, mark } = spacingClick;
        const x = (e.offsetX - pane.left) / pane.scale - row.x;
        const y = (e.offsetY - pane.top) / pane.scale - row.y;
        openSpacingEditor({ ...spacingClick, mark: spacingEditorMark(row, x, y, mark) });
        return;
      }
      const hit = this.canvasHit(index, e, false, true);
      if ((!this.drawTool || this.drawTool === "PEN") && !this.penDraft &&
          (hit ? hit.id === this.state.openVectorPath?.id : openPathStrokeHit(e)) && enterPathEdit()) return;
      if (!hit || (hit.nested && !hit.editableText) || hit.frame) return;
      // A fast second click can land while the first is still selecting.
      if (hit.nested && this.labelTarget() !== hit.id && !this.busy) {
        if (index === (this.state?.activePane ?? 0) && this.host.shadowRoot.activeElement === c)
          await this.apply({ kind: "select", ids: [hit.id] });
      } else if (choosingLayer && choosingLayer.id === hit.id) {
        this.selectingText = c;
        await choosingLayer.selection;
        if (this.selectingText !== c) return;
        this.selectingText = null;
      }
      if (!this.closed && !this.busy && this.host.shadowRoot.activeElement === c &&
          index === (this.state?.activePane ?? 0)) {
        if (this.state.specTarget === hit.id) return this.editSpecSource();
        if (this.labelTarget() === hit.id) selectLabel();
      }
    };
    let nestedPress, wholeLabelPress;
    c.onmousedown = e => {
      if (wholeLabelPress && !e.button) {
        const press = wholeLabelPress;
        wholeLabelPress = null;
        if (e.detail >= 3) return e.preventDefault();
        this.finishLabelInput();
        this.clearHover();
        this.cancelWheel();
        c.focus();
        if (!this.busy) beginMove(press, this.selected(), false);
      }
      // MouseDown carries the system click count after PointerDown has
      // armed capture. A repeated press on a leaf selects it without moving it.
      const drag = this.drag;
      if (e.button !== 0 || e.shiftKey || e.detail < 2) return;
      // The first press can still be selecting this frame in the worker.
      if (!drag && nestedPress) {
        // A third press may arrive before either selection reply. Hit-test
        // against the last queued level without changing the visible state.
        const pending = [nestedPress];
        if (this.canvasHit(index, e, false, true, false, false, pending)?.id !== nestedPress) return;
        const hit = this.canvasHit(index, e, false, true, false, true, pending);
        if (!hit) return;
        this.hoverPoint = { index, offsetX: e.offsetX, offsetY: e.offsetY };
        nestedPress = hit.id;
        this.pendingEdits.push({ selection: [hit.id] });
        e.preventDefault();
        return;
      }
      if (!drag && this.busy && this.activatingGroup?.canvas === c && !this.queuedMove) {
        const hit = this.canvasHit(index, e);
        if (hit && this.activatingGroup.group.has(hit.id))
          this.pendingEdits.push({ selection: [hit.id] });
        return;
      }
      if (drag?.canvas !== c || !drag.id || drag.touch) return;
      e.preventDefault();
      this.cancelMove();
      if (drag.moveOrigin || drag.reorderDraft) {
        const hit = this.canvasHit(index, e, false, true, false, true);
        if (hit && hit.id !== drag.id) {
          this.hoverPoint = { index, offsetX: e.offsetX, offsetY: e.offsetY };
          nestedPress = hit.id;
          this.apply({ kind: "select", ids: [hit.id] }).finally(() => { nestedPress = null; });
        }
      } else if (drag.group) {
        const ids = [drag.id];
        if (this.busy) this.pendingEdits.push({ selection: ids });
        else this.apply({ kind: "select", ids });
      }
    };
    const vectorizeMenu = pane.section.querySelector(".vectorize-menu");
    const convert = vectorizeMenu.firstElementChild;
    vectorizeMenu.onkeydown = e => {
      if (e.key === "Escape" || e.key === "Tab") {
        if (e.key === "Escape") e.preventDefault();
        vectorizeMenu.hidePopover();
        c.focus({ preventScroll: true });
      }
    };
    c.oncontextmenu = async e => {
      if (e.button !== 2 || !this.state || this.state.tour || this.drag || this.resizing) return;
      e.preventDefault();
      this.cancelWheel();
      const hit = this.canvasHit(index, e, true, true);
      const selected = this.state.paneSelections?.[index] ?? this.state.selection;
      const ids = !hit ? [] : selected.includes(hit.id) ? selected : [hit.id];
      const tab = this.tabs.get(this.active);
      const page = (this.state.panePages?.[index] ?? this.state).page;
      const { clientX, clientY } = e;
      this.inspectorInputs.find(field => field.matches(":focus"))?.blur();
      await this.command(this.state.paneSelections ? "focusPane" : "contextSelect", { index, ids });
      const snapshot = this.state;
      if (!hit || (snapshot?.activePane ?? 0) !== index || snapshot?.page !== page ||
          snapshot.selection[0] !== hit.id || this.busy || !this.vectorizeCurrent(tab, snapshot) ||
          tab.vectorizing || typeof globalThis.openPencilVectorizeProvider !== "function") return;
      convert.onclick = () => {
        vectorizeMenu.hidePopover();
        c.focus({ preventScroll: true });
        void this.convertToVector(tab, snapshot);
      };
      if (!vectorizeMenu.matches(":popover-open")) vectorizeMenu.showPopover();
      vectorizeMenu.style.left = Math.max(4, Math.min(clientX, innerWidth - vectorizeMenu.offsetWidth - 4)) + "px";
      vectorizeMenu.style.top = Math.max(4, Math.min(clientY, innerHeight - vectorizeMenu.offsetHeight - 4)) + "px";
      convert.focus({ preventScroll: true });
    };
    const beginMove = (e, hit, activate, origin = hit, reorderDraft, snapParent, position) => {
      c.setPointerCapture(e.pointerId);
      const drag = this.drag = { ...origin, origin, touch: e.pointerType === "touch",
        canvas: c, startX: e.clientX, startY: e.clientY, pointer: e.pointerId };
      if (position) drag.position = position;
      if (reorderDraft) drag.reorderDraft = reorderDraft;
      if (snapParent) {
        drag.snapParent = snapParent.id;
        drag.moveOrigin = { x: origin.x - snapParent.x, y: origin.y - snapParent.y };
        // Transformed rows carry axes. Only the worker can map a page delta into their parent.
        drag.pageDelta = !!origin.axes;
      }
      const selected = this.state.paneSelections?.[index] ?? this.state.selection;
      const member = selected.includes(hit.id);
      const page = this.state.panePages?.[index] ?? this.state;
      const hasChild = selected.some(id => parentOf(page.rows, id));
      const shift = !hasChild && e.shiftKey && e.pointerType === "mouse" && !hit.locked && !this.busy;
      if (shift && member) drag.removeOnClick = selected.filter(id => id !== hit.id);
      let ids = member ? selected : shift ? [...selected, hit.id] : [hit.id];
      if (ids.length > 1) {
        drag.selected = new Set(ids);
        drag.group = new Set(ids);
        const siblings = snapParent ? snapParent.parts ?? snapParent.contents : page.rows;
        for (const row of siblings) if (row.locked) drag.group.delete(row.id);
        drag.toggleOnly = !snapParent &&
          (hasChild || page.rows.some(row => row.frame && !row.movableFrame && drag.group.has(row.id)));
        // A plain press can still pick up one editable member of a mixed set.
        if (drag.toggleOnly && !shift) {
          drag.group = drag.selected = null;
          drag.toggleOnly = false;
          ids = [hit.id];
        }
      }
      const tab = this.tabs.get(this.active);
      if (drag.group && !snapParent && this.state.documentKind === "board" && tab?.room) {
        const origins = [...drag.group].map(id => page.rows.find(row => row.id === id));
        const visit = this.state.paneVisits?.[index] ?? this.state.visit;
        if (origins.every(row => row && !row.nested)) {
          const { doc, incarnation } = this.state;
          drag.boardGroup = { tab, room: tab.room, doc, incarnation, page: page.page, pane: index, visit,
            selection: ids, origins: origins.filter(row => !row.hidden).map(row => ({
              id: row.id, x: row.x + positionOffset(row, position, "x"), y: row.y + positionOffset(row, position, "y"),
            })) };
        }
      }
      drag.canDuplicate = e.pointerType === "mouse" && hit.duplicable && ids.length === 1;
      drag.duplicate = drag.canDuplicate && e.altKey;
      if (activate || ids !== selected) {
        if (activate && drag.group) this.activatingGroup = drag;
        const selection = activate
          ? this.apply(null, { op: "focusPane", index, ids, revision: this.state.revision })
          : this.apply({ kind: "select", ids });
        if (activate) c.focus();
        choosingLayer = { id: hit.id, selection };
        selection.then(() => {
          if (choosingLayer?.selection === selection) choosingLayer = null;
          if (this.activatingGroup === drag) this.activatingGroup = null;
          if (this.closed) return;
          if (activate && this.activeCanvas() !== c && this.host.shadowRoot.activeElement === c)
            this.activeCanvas().focus({ preventScroll: true });
          if (this.drag === drag && (this.activeCanvas() !== c || !this.state.selection.includes(hit.id)))
            this.cancelMove();
        });
      }
    };
    const pressCheckbox = (tick, tab, page) => {
      if (this.closed || this.active !== tab || (this.state.panePages?.[index] ?? this.state).page !== page) return;
      if (index === (this.state.activePane ?? 0)) c.focus({ preventScroll: true });
      else {
        this.inspectorInputs.find(field => field.matches(":focus"))?.blur();
        tick = { kind: "paneCheck", index, tab, page, tick };
      }
      // Focusing or blurring may have just submitted an inspector move.
      if (this.busy && !this.editing) return;
      this.tickingCanvas = c;
      if (this.editing) this.pendingEdits.push({ tick });
      else return this.apply(tick);
    };
    const spacingTarget = e => {
      if (this.sizeLimitDraft?.preview || e.pointerType !== "mouse" || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey ||
          this.busy || this.drawTool || this.textSelection || index !== (this.state.activePane ?? 0) ||
          pane.scale < minZoom) return;
      const row = this.selected();
      if (!row?.canvasGaps?.length && !row?.canvasPadding?.length) return;
      const x = (e.offsetX - pane.left) / pane.scale - row.x;
      const y = (e.offsetY - pane.top) / pane.scale - row.y;
      if (x >= 0 && y >= 0 && x <= row.width && y <= row.height)
        return { row, mark: hitCanvasSpacing(row, x, y, pane.scale) };
    };
    const currentSpacing = draft => !this.closed && this.active === draft.tab && this.worker === draft.worker &&
      index === (this.state.activePane ?? 0) && this.state.page === draft.page &&
      this.state.visit === draft.visit && this.state.revision === draft.revision && this.selected()?.id === draft.row.id;
    const spacingValue = (draft, e) => {
      const { row, mark: { field, horizontal, direction }, start, scale } = draft;
      const delta = (horizontal ? e.clientX : e.clientY) - start;
      if (!draft.started && Math.abs(delta) <= 2) return row[field];
      draft.started = true;
      return Math.max(0, row[field] + Math.round(delta / scale * direction));
    };
    const scrubSpacing = async (draft, value) => {
      draft.value = value;
      if (draft.drawing) return;
      const live = () => (this.drag?.canvasSpacing === draft || this.canvasSpacingEditor === draft) &&
        currentSpacing(draft);
      draft.drawing = true;
      try {
        while (live() && draft.sampled !== draft.value) {
          const sample = draft.sampled = draft.value;
          const { row, mark: { field, index: markIndex }, worker, revision, visit } = draft;
          if (sample === row[field]) {
            draft.preview?.raster?.bitmap.close();
            draft.preview = null;
          } else {
            const { id } = row;
            const op = field.startsWith("padding") ? "draftCanvasPadding" : "draftCanvasGap";
            const result = await this.ask(worker, { op, id, field, index: markIndex, value: sample, revision, visit });
            if (!live() || draft.value !== sample) continue;
            const raster = (await this.decode(result)).get(id);
            if (!live() || draft.value !== sample) {
              raster?.bitmap.close();
              continue;
            }
            draft.preview?.raster?.bitmap.close();
            draft.preview = { ready: true, id, raster, box: result.box, marks: result.marks, tick: result.tick, value: sample };
          }
          this.paintPane(pane, index);
        }
      } catch (error) {
        if (live() && draft.sampled === draft.value) this.notice(error.message, true);
      } finally {
        draft.drawing = false;
        if (live() && draft.sampled !== draft.value) void scrubSpacing(draft, draft.value);
      }
    };
    const openSpacingEditor = spacing => {
      const { row, mark: { field } } = spacing;
      const current = row[field];
      const input = document.createElement("input");
      input.className = "canvas-spacing-editor";
      input.inputMode = "decimal";
      input.autocomplete = "off";
      input.spellcheck = false;
      const label = field === "itemSpacing" ? (gapLabels[this.language] ?? gapLabels.en)[row.layoutMode]
        : (paddingLabels[this.language] ?? paddingLabels.en)[field];
      input.setAttribute("aria-label", label);
      input.value = String(current);
      const draft = this.canvasSpacingEditor = { ...spacing, canvas: c, input, sampled: current, preview: null };
      input.setAttribute("data-scrub", "");
      const number = () => {
        const parsed = evaluateNumberExpression(input.value, { current });
        const value = parsed.ok ? Math.max(0, parsed.value) : NaN;
        return Number.isFinite(Math.fround(value)) ? value : undefined;
      };
      input.oninput = () => {
        input.removeAttribute("data-scrub");
        const value = number();
        if (value === undefined && input.value.trim()) input.setAttribute("aria-invalid", "true");
        else input.removeAttribute("aria-invalid");
        void scrubSpacing(draft, value ?? current);
      };
      const finish = (cancel, restoreFocus) => {
        if (this.canvasSpacingEditor !== draft) return;
        const value = cancel ? undefined : number();
        const commit = value !== undefined && value !== current && currentSpacing(draft);
        this.closeCanvasSpacingEditor();
        if (this.drag?.canvas === c && this.drag.pan) this.cancelMove();
        else this.paintPane(pane, index);
        if (restoreFocus) c.focus({ preventScroll: true });
        if (!commit) return;
        const layout = { kind: "layout", id: row.id, field, value };
        if (this.navigating && pane.requestedCamera)
          this.pendingEdits.push({ spacing: layout, current: () => currentSpacing(draft) });
        else if (!this.busy) this.apply(layout);
      };
      let drag;
      input.onpointerdown = event => {
        if (event.button || !input.hasAttribute("data-scrub")) return;
        event.preventDefault();
        if (drag || !event.isPrimary) return;
        drag = startNumberScrub(input, event);
        input.readOnly = true;
      };
      input.onpointermove = event => {
        if (drag?.pointer !== event.pointerId) return;
        const steps = scrubSteps(drag, event.clientX);
        if (steps === undefined) return;
        // Rounding an unchanged FIG float would commit an edit and detach its variable.
        const value = steps === 0 ? current : normalizeNumberValue(Math.max(0, current + steps));
        input.value = String(value);
        void scrubSpacing(draft, value);
      };
      const cancelScrub = () => {
        const { pointer } = drag;
        drag = null;
        if (input.hasPointerCapture(pointer)) input.releasePointerCapture(pointer);
        input.readOnly = false;
        input.value = String(current);
        input.select();
        void scrubSpacing(draft, current);
      };
      input.onpointercancel = input.onlostpointercapture = event => {
        if (drag?.pointer === event.pointerId) cancelScrub();
      };
      input.onpointerup = event => {
        if (drag?.pointer !== event.pointerId) return;
        const { moved } = drag;
        drag = null;
        if (moved) return finish(false, true);
        input.readOnly = false;
        input.removeAttribute("data-scrub");
        input.select();
      };
      input.onkeydown = event => {
        if (event.isComposing || !["Escape", "Enter"].includes(event.key)) return;
        event.preventDefault();
        event.stopPropagation();
        if (event.repeat) return;
        if (drag) {
          if (event.key === "Escape") cancelScrub();
          return;
        }
        finish(event.key === "Escape", true);
      };
      input.onblur = () => finish(Boolean(drag), false);
      pane.section.append(input);
      this.paintPane(pane, index);
      input.focus({ preventScroll: true });
      input.select();
    };
    c.onpointerdown = (e) => {
      if (this.behaviourPreview?.canvas === c) return;
      spacingClick = null;
      this.endMotionScrub();
      if (this.presentation) {
        this.endPresentation();
        return;
      }
      wholeLabelPress = null;
      pressedBox = false;
      // Another press on the opening label must not cancel its full
      // selection while either the layer or text request is outstanding.
      const destination = this.switchingLabel?.canvas === c ? this.switchingLabel : null;
      if (!e.button && this.selectingText === c &&
          this.canvasHit(index, e, false, true, !!destination)?.id === (destination?.id ?? choosingLayer?.id ?? this.labelTarget())) {
        if (destination) {
          const click = { x: (e.offsetX - pane.left) / pane.scale, y: (e.offsetY - pane.top) / pane.scale };
          if (destination.edits.length) {
            destination.lastClick = click;
            destination.edits.push({ click });
          } else Object.assign(destination, click, { word: false, press: null });
        }
        e.preventDefault();
        return;
      }
      const linkCommit = this.textSelection?.linking && this.endRangeLink({ blur: true, keepEditing: true });
      if (this.placeLabelCaret(c, pane, e)) return;
      // A textarea normalizes CR to LF. Keep whole-label editing for these
      // labels and wait for the mouse click count before dismissing them.
      const label = this.textSelection;
      if (e.pointerType === "mouse" && !e.button && label?.canvas === c && label.text.includes("\r") && !label.changed &&
          !label.preedit && !this.hand && !this.zoomKey && !guideTarget(e) &&
          this.canvasHit(index, e, false, true, true)?.id === label.id) {
        wholeLabelPress = e;
        return;
      }
      // When editing, a single press in a different fixed label starts
      // there at the measured caret. Commit the outgoing draft first.
      const samePane = label?.canvas === c;
      const inactivePane = label && !samePane && this.state.paneSelections &&
        index !== this.state.activePane && !this.state.tour && !this.drag && !this.resizing;
      if ((inactivePane || (samePane && !label.preedit && !label.point)) &&
          e.pointerType === "mouse" && !e.button && (!this.busy || label.formats) &&
          !this.hand && !this.zoomKey && !guideTarget(e) && pane.scale >= minZoom) {
        // Look through transparent frames just as for an idle canvas press.
        const tick = !e.shiftKey && this.canvasCheckbox(pane, e, this.canvasHit(index, e, false, true), index);
        if (tick && (inactivePane || tick.id !== label.id) && !e.altKey && !e.ctrlKey && !e.metaKey) {
          pressedBox = true;
          e.preventDefault();
          this.clearHover();
          const page = (this.state.panePages?.[index] ?? this.state).page;
          (label.ticks ??= []).push(inactivePane ? { kind: "paneCheck", index, tab: this.active, page, tick } : tick);
          this.finishLabelInput();
          if (samePane) c.focus({ preventScroll: true });
          return;
        }
        const hit = samePane && this.canvasHit(index, e, false, true, true);
        if ((!this.busy || linkCommit) && hit?.editableText && hit.id !== label.id && !tick) {
          e.preventDefault();
          this.clearHover();
          const point = this.switchingLabel = { id: hit.id, canvas: c, outgoing: label,
            x: (e.offsetX - pane.left) / pane.scale, y: (e.offsetY - pane.top) / pane.scale,
            anchor: null, edits: [] };
          const tab = this.active, page = this.state.page;
          const commit = this.finishLabelInput() ?? linkCommit;
          if (this.textSelection === label) c.focus({ preventScroll: true });
          this.selectingText = c;
          return Promise.resolve(commit).then(() => {
            if (this.closed || this.active !== tab || this.state.page !== page || this.textSelection || this.busy) return;
            const detached = this.selectingText !== c || this.host.shadowRoot.activeElement !== c || !!point.pane;
            if (!detached || point.edits.length) return selectLabel(hit.id, point, detached);
          }).finally(async () => {
            if (this.switchingLabel === point) {
              this.switchingLabel = null;
              if (this.selectingText === c) this.selectingText = null;
              if (point.pane && !this.closed && this.active === tab) await this.command("focusPane", point.pane);
              // If focus moved before the new editor opened, no caret
              // replay will deliver the Save requested for this tab.
              if (!point.attached && point.command && !this.closed && this.active === point.tab)
                this.command(...point.command);
            }
          });
        }
      }
      this.finishLabelInput();
      this.clearHover();
      if (this.fling) this.cancelWheel();
      // Let contextmenu switch pane and selection in a single worker request.
      if (e.button === 2) e.preventDefault();
      if (e.pointerType === "touch" && !e.isPrimary) return;
      if (!this.state || this.state.tour || this.drag || this.resizing || e.button > 1) return;
      delete c.dataset.guideAxis;
      if (e.button === 0 && this.zoomKey) {
        e.preventDefault();
        if ((this.busy && (!pane.requestedCamera || this.afterEdit)) || pane.scale < minZoom) return;
        this.cancelWheel();
        const tab = this.tabs.get(this.active);
        if (tab?.selectedGuide) {
          delete tab.selectedGuide;
          this.paint();
        }
        return this.beginZoom(index, e);
      }
      if (e.button === 1 || this.hand) {
        e.preventDefault();
        if (this.busy || pane.scale < minZoom) return;
        // Keep keyboard cancellation on the active pane until the camera
        // commits, so a cancelled preview never switches the worker view.
        if (this.canvasSpacingEditor?.canvas !== c) this.activeCanvas().focus();
        if (this.busy) return;
        this.cancelWheel();
        c.setPointerCapture(e.pointerId);
        c.style.cursor = grabbing;
        const { left, top } = pane;
        this.drag = { canvas: c, pointer: e.pointerId, pan: { left, top },
          startX: e.clientX - left, startY: e.clientY - top };
        return;
      }
      this.cancelWheel();
      const targetGuide = guideTarget(e);
      if (targetGuide) {
        e.preventDefault();
        if (this.busy) return;
        c.focus();
        if (this.busy) return;
        const guideAxis = targetGuide.axis;
        const source = targetGuide.index === undefined ? null : targetGuide;
        if (source) {
          this.tabs.get(this.active).selectedGuide = { ...source, revision: this.state.revision };
          this.paintPane(pane, index);
        }
        c.setPointerCapture(e.pointerId);
        c.style.cursor = guideAxis === "x" ? "ew-resize" : "ns-resize";
        const drag = this.drag = { canvas: c, pointer: e.pointerId, guideAxis, source: e.altKey ? null : source,
          revision: this.state.revision, page: this.state.page, startX: e.clientX, startY: e.clientY };
        if (source && this.state.selection.length) {
          this.clearingGuide = drag;
          this.apply({ kind: "select", ids: [] }, null, drag);
        }
        return;
      }
      if (this.drawTool && e.button === 0) {
        e.preventDefault();
        if (index !== (this.state.activePane ?? 0)) return this.cancelMove();
        if (this.busy || pane.scale < minZoom) return;
        c.focus();
        if (!this.drawTool || this.busy) return;
        const { left, top, scale } = pane;
        const { page, visit, revision } = this.state;
        const tool = this.drawTool;
        if (tool === "PEN" || tool === "PENCIL") {
          const draft = this.penDraft ?? { tool, tab: this.active, worker: this.worker, page, visit, revision,
            index, pressView: { left, top, scale }, points: [] };
          if (!vectorCurrent(draft)) return this.cancelMove();
          const point = vectorPoint(e, draft);
          const path = tool === "PEN" && this.pathEdit && this.state.openVectorPath;
          if (path) {
            if (draft.path) {
              const target = path.endpoints.find(end => end.index !== draft.endpoint);
              if (endpointDistance(target, point) > 8) return;
              draft.cursor = target;
              c.setPointerCapture(e.pointerId);
              this.drag = { canvas: c, pointer: e.pointerId, pressView: draft.pressView, penClose: { target, press: point } };
            } else {
              const endpoint = path.endpoints.reduce((a, b) =>
                endpointDistance(a, point) <= endpointDistance(b, point) ? a : b);
              if (endpointDistance(endpoint, point) > 8) return;
              this.penDraft = { ...draft, path, endpoint: endpoint.index, cursor: endpoint };
            }
            return this.paintPane(pane, index);
          }
          const first = draft.points[0];
          if (tool === "PEN" && draft.points.length >= 3 &&
              Math.hypot(first.x - point.x, first.y - point.y) * scale <= 8) return finishPen(true);
          draft.points.push(point);
          draft.cursor = null;
          c.setPointerCapture(e.pointerId);
          this.drag = { canvas: c, pointer: e.pointerId, touch: e.pointerType === "touch", pressView: draft.pressView };
          if (tool === "PEN") {
            this.penDraft = draft;
            this.drag.penAnchor = true;
          } else {
            draft.straight = e.shiftKey;
            this.drag.pencilDraft = draft;
          }
          return this.paintPane(pane, index);
        }
        const point = { x: (e.offsetX - left) / scale, y: (e.offsetY - top) / scale };
        if (tool === "STICKY" || tool === "SPEC") {
          this.cancelMove();
          return this.apply({ kind: tool === "SPEC" ? "specCreate" : "stickyCreate", ...point });
        }
        const hit = tool === "CONNECTOR" && connectorTarget(e);
        const start = hit ? { nodeId: hit.id, position: point } : { position: point };
        const parent = tool === "RECTANGLE" ? rectangleDrawParent(this.state.drawFrames, point) : undefined;
        const { x, y } = parent?.toLocal.transformPoint(point) ?? point;
        c.setPointerCapture(e.pointerId);
        this.drag = { canvas: c, pointer: e.pointerId, touch: e.pointerType === "touch",
          pressView: { left, top, scale },
          shapeDraft: { tab: this.active, worker: this.worker, page, visit, revision, shape: this.drawTool,
            snapToPixels: !this.pixelSnapOff && this.state.documentKind !== "board", parent, x, y,
            ...(tool === "CONNECTOR" && { start }) } };
        return;
      }
      if (!e.button && e.pointerType === "mouse" && !e.metaKey && !e.ctrlKey && !e.altKey &&
          !this.busy && !this.textSelection && index === (this.state.activePane ?? 0) && pane.scale >= minZoom) {
        const row = this.state.selection.length === 1 && this.selected();
        const handle = !this.sizeLimitDraft?.preview && row?.resizable && hitResizeHandle(row, pane, e.offsetX, e.offsetY);
        if (handle) {
          e.preventDefault();
          c.focus();
          if (this.busy) return;
          c.setPointerCapture(e.pointerId);
          c.style.cursor = resizeCursor(handle);
          const { page, visit, revision } = this.state;
          const { left, top, scale } = pane;
          this.drag = { canvas: c, pointer: e.pointerId, pressView: { left, top, scale },
            startX: e.clientX, startY: e.clientY,
            resizeDraft: { row, handle, tab: this.active, worker: this.worker, page, visit, revision } };
          return;
        }
      }
      const spacing = spacingTarget(e);
      if (spacing?.mark) {
        c.focus({ preventScroll: true });
        if (this.busy || this.selected()?.id !== spacing.row.id) return;
        e.preventDefault();
        c.setPointerCapture(e.pointerId);
        const { page, visit, revision } = this.state;
        const { horizontal, field } = spacing.mark;
        c.style.cursor = horizontal ? "ew-resize" : "ns-resize";
        this.drag = { canvas: c, pointer: e.pointerId, canvasSpacing: { ...spacing, page, visit, revision,
          worker: this.worker, tab: this.active, scale: pane.scale,
          start: horizontal ? e.clientX : e.clientY, sampled: spacing.row[field] } };
        return this.paintPane(pane, index);
      }
      if (this.tabs.get(this.active)?.selectedGuide) {
        delete this.tabs.get(this.active).selectedGuide;
        this.paint();
      }
      const target = this.canvasHit(index, e, false, true);
      if (!target && !this.busy && !e.button && !e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey &&
          openPathStrokeHit(e)) {
        c.focus({ preventScroll: true });
        return;
      }
      if ((!this.busy || this.tickingCanvas === c) && !e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey &&
          e.button === 0 && !this.textSelection) {
        const tick = this.canvasCheckbox(pane, e, target, index);
        if (tick) {
          pressedBox = true;
          e.preventDefault();
          const tab = this.active, page = (this.state.panePages?.[index] ?? this.state).page;
          // Keep the worker free until a touch is known to be a tap.
          // Pinch and pointer cancellation both discard this capture.
          if (e.pointerType === "touch") {
            if (index === (this.state.activePane ?? 0)) c.focus({ preventScroll: true });
            c.setPointerCapture(e.pointerId);
            this.drag = { canvas: c, pointer: e.pointerId, touch: true, tick,
              startX: e.clientX, startY: e.clientY, tab, page };
            return;
          }
          return pressCheckbox(tick, tab, page);
        }
      }
      const scope = target?.ownsGaps && !target.section ? undefined : target?.parts;
      const prior = this.state.paneSelections?.[index] ?? this.state.selection;
      // A pen tap still uses the normal selection path. A second touch
      // can replace a live marquee with a pinch before selection commits.
      const canMarquee = e.pointerType === "mouse" || e.pointerType === "touch";
      const tapSection = target?.section && !canMarquee && !prior.length;
      const deepPress = (target?.section || target?.hasPaint) && (e.metaKey || e.ctrlKey);
      const hit = scope && !tapSection && !deepPress ? null : target;
      // A plain press on a selected child keeps the rest of the selection.
      const pressIds = hit?.nested && prior.includes(hit.id) ? prior : hit ? [hit.id] : [];
      if (hit && e.shiftKey && e.pointerType === "mouse" && !this.busy) {
        const rows = (this.state.panePages?.[index] ?? this.state).rows;
        const selected = this.state.paneSelections?.[index] ?? this.state.selection;
        // Toggle nested members without arming a group drag.
        // Adding a child replaces its ancestor.
        if ((hit.frame && !hit.movableFrame) || hit.nested || selected.some(id => parentOf(rows, id))) {
          const ancestors = new Set();
          for (let parent = parentOf(rows, hit.id); parent; parent = parentOf(rows, parent.id))
            ancestors.add(parent.id);
          const ids = selected.includes(hit.id) ? selected.filter(id => id !== hit.id)
            : [...selected.filter(id => !ancestors.has(id)), hit.id];
          e.preventDefault();
          this.inspectorInputs.find(field => field.matches(":focus"))?.blur();
          return this.command(this.state.paneSelections ? "focusPane" : "contextSelect", { index, ids });
        }
      }
      // A pending coordinate edit can queue focusPane on release. Keep
      // the preview cancellable instead of activating the pane on press.
      const canQueueFocus = () => this.editing && !this.afterEdit && this.state.paneSelections &&
        index !== this.state.activePane;
      if (!hit && canMarquee && (!this.busy || canQueueFocus())) {
        // Preserve the focused view until release, as for a pan preview.
        e.preventDefault();
        const position = this.positionEdit(this.draft?.field)?.intent;
        this.activeCanvas().focus();
        const edit = this.editing ? position : null;
        c.setPointerCapture(e.pointerId);
        const { left, top, scale } = pane;
        this.drag = { canvas: c, pointer: e.pointerId,
          touch: e.pointerType === "touch", boxIds: [], sectionOnClick: target?.section && !prior.length ? target.id : null,
          scope, edit, pressView: { left, top, scale },
          startX: (e.offsetX - left) / scale, startY: (e.offsetY - top) / scale };
        return this.paintPane(pane, index);
      }
      if (this.state.paneSelections && (index !== this.state.activePane || this.navigating)) {
        // Keep the mouse click count while activating a nested selection.
        // The existing mousedown path can queue drill-in behind focusPane.
        if (hit?.nested && e.pointerType === "mouse" && !e.shiftKey) {
          if (nestedPress && this.busy) return;
          this.inspectorInputs.find(field => field.matches(":focus"))?.blur();
          if (!this.busy) {
            nestedPress = hit.id;
            const active = this.active;
            this.apply(null, { op: "focusPane", index, ids: pressIds, revision: this.state.revision }).finally(() => {
              nestedPress = null;
              if (!this.closed && this.active === active && this.activeCanvas() === c) c.focus();
            });
            return;
          }
        }
        // Preserve mousedown and its click count while the first press activates this group.
        if (this.busy && e.pointerType === "mouse" && this.activatingGroup?.canvas === c &&
            hit && this.activatingGroup.group.has(hit.id)) return;
        // Blur first so a pending coordinate change queues activation behind the move.
        // Retain the hit from the frame the user clicked, even if the move changes it.
        this.inspectorInputs.find(field => field.matches(":focus"))?.blur();
        const ids = pressIds;
        if (!this.busy && e.pointerType === "mouse" && hit && !hit.nested && (!hit.frame || hit.movableFrame))
          return beginMove(e, hit, true);
        e.preventDefault();
        // Blur itself may have started the edit. Recheck before capturing.
        if (e.pointerType === "touch" && (!this.busy || canQueueFocus())) {
          this.activeCanvas().focus();
          c.setPointerCapture(e.pointerId);
          this.drag = { canvas: c, pointer: e.pointerId, touch: true, tap: ids };
        } else this.command("focusPane", { index, ids });
        return;
      }
      if (this.busy) return;
      // Focusing the canvas can submit an inspector coordinate. Start
      // the drag from that coordinate even if the worker has yet to reply.
      const position = this.positionEdit(this.draft?.field)?.intent;
      const page = this.state.panePages?.[index] ?? this.state;
      const snapParent = e.pointerType === "mouse" ? nestedMoveParent(page.rows, hit, prior) : undefined;
      const value = position?.ids.length === 1 && position.ids[0] === hit?.id
        ? coordinate(hit, position.axis, position.value) : NaN;
      const focused = this.host.shadowRoot.activeElement;
      const commitsOnBlur = focused === this.canvasSpacingEditor?.input ||
        focused === this.linkInput || focused === this.variableName || focused === this.variableDescription || focused === this.variableCssName ||
        this.variableValueGroup.contains(focused) || this.variableCollectionGroup.contains(focused) ||
        (this.gridTrackDraft && focused === this.gridTrackDraft.input) ||
        this.layoutFields.some(entry => entry.input === focused) || position?.ids.length > 1;
      c.focus();
      if (commitsOnBlur && this.editing) {
        if (position?.ids.length > 1 && e.pointerType === "mouse" && !e.shiftKey &&
            hit?.positionable && prior.includes(hit.id)) {
          if (snapParent || (!prior.some(id => parentOf(page.rows, id)) &&
              !page.rows.some(row => row.frame && !row.locked && !row.movableFrame && prior.includes(row.id)))) {
            beginMove(e, hit, false, hit, undefined, snapParent, position);
            return;
          }
        }
        // Preserve the click that ended the edit.
        const ids = hit && e.shiftKey && e.pointerType === "mouse" && !hit.locked
          ? prior.includes(hit.id) ? prior.filter(id => id !== hit.id) : [...prior, hit.id]
          : pressIds;
        this.pendingEdits.push({ selection: ids });
        return;
      }
      if (this.busy && (!hit || hit !== this.selected() || !Number.isFinite(value))) return;
      const origin = this.busy ? { ...hit, [position.axis]: value } : hit;
      if (!this.busy && e.pointerType === "mouse" && !e.altKey && !e.ctrlKey && !e.metaKey &&
          hit?.childOrderIndex !== undefined && pressIds.length === 1) {
        const rows = (this.state.panePages?.[index] ?? this.state).rows;
        const parent = rows.find(row => row.id === hit.parentId && row.flexLayout && row.contents?.includes(hit));
        if (parent) {
          const { left, top, scale } = pane;
          return beginMove(e, hit, false, hit, { parent, left, top, scale, tab: this.active,
            worker: this.worker, page: this.state.page, visit: this.state.visit, revision: this.state.revision });
        }
      }
      const nestedMove = snapParent || (hit?.moveOrigin && prior.length === 1 && prior[0] === hit.id);
      if (!hit || (hit.nested && !nestedMove) || (e.pointerType === "touch" && hit !== this.selected()) ||
          (hit.frame && !hit.movableFrame)) {
        const ids = pressIds;
        // A second contact may turn the first press into a pinch. Leave the
        // worker free and preserve selection until a single finger lifts.
        if (e.pointerType === "touch") {
          c.setPointerCapture(e.pointerId);
          this.drag = { canvas: c, pointer: e.pointerId, touch: true, tap: ids };
        } else if (hit?.nested && e.pointerType === "mouse") {
          this.hoverPoint = { index, offsetX: e.offsetX, offsetY: e.offsetY };
          if (hit.editableText) {
            const selection = this.apply({ kind: "select", ids });
            choosingLayer = { id: hit.id, selection };
            selection.finally(() => { if (choosingLayer?.selection === selection) choosingLayer = null; });
          } else {
            nestedPress = hit.id;
            this.apply({ kind: "select", ids }).finally(() => { nestedPress = null; });
          }
        } else this.apply({ kind: "select", ids });
        return;
      }
      beginMove(e, hit, false, origin, undefined, snapParent);
    };
    const shapeBounds = ({ offsetX, offsetY, shiftKey }, { shapeDraft, pressView: { left, top, scale } }) => {
      const snap = shapeDraft.snapToPixels ? Math.round : value => value;
      const x = snap(shapeDraft.x), y = snap(shapeDraft.y);
      const point = { x: (offsetX - left) / scale, y: (offsetY - top) / scale };
      const end = shapeDraft.parent?.toLocal.transformPoint(point) ?? point;
      let dx = snap(end.x) - x, dy = snap(end.y) - y;
      if (shapeDraft.shape === "LINE" || shapeDraft.shape === "CONNECTOR") {
        const angle = Math.atan2(dy, dx) * 180 / Math.PI;
        return { x, y, width: Math.hypot(dx, dy), height: 0,
          rotation: shiftKey && shapeDraft.shape === "LINE" ? Math.round(angle / 45) * 45 : angle };
      }
      if (shiftKey) {
        const size = Math.max(Math.abs(dx), Math.abs(dy));
        dx = Math.sign(dx) * size;
        dy = Math.sign(dy) * size;
      }
      return { x: x + Math.min(0, dx), y: y + Math.min(0, dy), width: Math.abs(dx), height: Math.abs(dy) };
    };
    const updateDrawConstraint = shiftKey => {
      const drag = this.drag;
      if (drag?.canvas === c && drag.pencilDraft) {
        drag.pencilDraft.straight = shiftKey;
        return this.paintPane(pane, index);
      }
      if (drag?.canvas !== c || !drag.shapeDraft?.point) return;
      drag.shapeDraft.box = shapeBounds({ ...drag.shapeDraft.point, shiftKey }, drag);
      this.paintPane(pane, index);
    };
    const resizeDraftBounds = (drag, x, y, shift) => resizeBounds(drag.resizeDraft,
      (x - drag.startX) / drag.pressView.scale, (y - drag.startY) / drag.pressView.scale, shift);
    const updateResizeConstraint = shift => {
      const drag = this.drag;
      if (drag?.canvas !== c || !drag.resizeDraft?.point) return;
      drag.resizeDraft.box = resizeDraftBounds(drag, ...drag.resizeDraft.point, shift);
      this.paintPane(pane, index);
    };
    const reorderCurrent = draft => this.active === draft.tab && this.worker === draft.worker && index === (this.state.activePane ?? 0) &&
      this.state.page === draft.page && this.state.visit === draft.visit && this.state.revision === draft.revision &&
      pane.left === draft.left && pane.top === draft.top && pane.scale === draft.scale;
    const previewReorder = (drag, e) => {
      const draft = drag.reorderDraft;
      draft.insertion = null;
      if (!reorderCurrent(draft)) return;
      const { parent, left, top, scale } = draft;
      const row = drag.origin, box = row.bounds ?? row;
      const vx = (e.clientX - drag.startX) / scale, vy = (e.clientY - drag.startY) / scale;
      const dx = e.shiftKey && Math.abs(vx) < Math.abs(vy) ? 0 : vx;
      const dy = e.shiftKey && Math.abs(vx) >= Math.abs(vy) ? 0 : vy;
      const pastX = Math.max(parent.x - (box.x + box.width + dx), box.x + dx - parent.x - parent.width);
      const pastY = Math.max(parent.y - (box.y + box.height + dy), box.y + dy - parent.y - parent.height);
      const horizontal = parent.layoutMode === "HORIZONTAL";
      draft.leftFlow ||= e.ctrlKey || pastX > (horizontal ? 15 : 5) || pastY > (horizontal ? 5 : 15);
      if (draft.leftFlow) return;
      draft.distance = Math.hypot(vx, vy);
      draft.insertion = flowPlacement(parent, row, dx, dy, (e.offsetX - left) / scale, (e.offsetY - top) / scale);
    };
    const moveIntent = ({ id, x, y, group, dx, dy, moveOrigin, pageDelta }, duplicate) =>
      group || pageDelta ? { kind: "translateSelection", ids: group ? [...group] : [id], dx, dy }
        : { kind: duplicate ? "duplicate" : "move", id, x: moveOrigin ? moveOrigin.x + dx : x, y: moveOrigin ? moveOrigin.y + dy : y };
    const previewNestedMove = async (drag, draft) => {
      const live = () => this.drag === drag && drag.nestedMove === draft && this.worker === draft.worker &&
        this.state.revision === draft.revision && this.state.visit === draft.visit && this.state.page === draft.page;
      if (draft.painting) return;
      draft.painting = true;
      try {
        while (live() && draft.sampled !== draft.next) {
          const intent = draft.sampled = draft.next;
          if (!intent) continue;
          const { revision, visit, worker } = draft;
          try {
            const result = await this.ask(worker, { op: "draftNestedMove", revision, visit, intent });
            if (!live() || intent !== draft.next) continue;
            const images = await this.decode(result);
            if (!live() || intent !== draft.next) {
              for (const { bitmap } of images.values()) bitmap.close();
              continue;
            }
            const id = result.images[0]?.id ?? result.clearedImages[0];
            draft.preview?.raster?.bitmap.close();
            draft.preview = { id, ready: true, raster: images.get(id) };
          } catch {
            if (!live() || intent !== draft.next) continue;
            draft.preview?.raster?.bitmap.close();
            draft.preview = null;
          }
          this.paintPane(pane, index);
        }
      } finally {
        draft.painting = false;
      }
    };
    const updateMove = (drag, { clientX, clientY, altKey, shiftKey, ctrlKey }) => {
      drag.duplicate = drag.canDuplicate && altKey;
      const row = drag.origin;
      let dx = clientX - drag.startX, dy = clientY - drag.startY;
      const horizontal = Math.abs(dx) >= Math.abs(dy);
      if (shiftKey) {
        if (horizontal) dy = 0;
        else dx = 0;
      }
      dx /= pane.scale;
      dy /= pane.scale;
      const page = this.state.panePages?.[index] ?? this.state;
      const snap = ctrlKey || row.moveOrigin ? null : moveSnap(drag, page, pane.scale, dx, dy, !this.pixelSnapOff);
      drag.snaps = snap?.guides;
      // OpenPencil chooses the dominant axis again after applying both corrections.
      dx += snap?.correction.x ?? 0;
      dy += snap?.correction.y ?? 0;
      if (shiftKey) {
        if (Math.abs(dx) >= Math.abs(dy)) dy = 0;
        else dx = 0;
      }
      const changed = drag.dx !== dx || drag.dy !== dy;
      drag.dx = dx;
      drag.dy = dy;
      drag.x = row.x + dx;
      drag.y = row.y + dy;
      if (this.busy || !(drag.snapParent || row.moveOrigin)) return;
      const { page: pageId, revision, visit } = this.state;
      let draft = drag.nestedMove;
      if (!draft || draft.revision !== revision || draft.visit !== visit || draft.page !== pageId) {
        draft?.preview?.raster?.bitmap.close();
        draft = drag.nestedMove = { page: pageId, revision, visit, worker: this.worker };
      } else if (!changed) return;
      if (dx || dy) draft.next = moveIntent(drag, false);
      else {
        draft.next = null;
        draft.preview?.raster?.bitmap.close();
        draft.preview = null;
      }
      void previewNestedMove(drag, draft);
    };
    c.onpointermove = (e) => {
      if (this.behaviourPreview?.canvas === c) return;
      // Project this sample through the pan it produces.
      const drag = this.drag;
      if (drag?.pan && drag.canvas === c && drag.pointer === e.pointerId) {
        drag.pan.left = e.clientX - drag.startX;
        drag.pan.top = e.clientY - drag.startY;
        this.publishRoomCursor(pane, e);
        return this.paint();
      }
      this.publishRoomCursor(pane, e);
      if (this.extendLabelCaret(c, pane, e)) return;
      const pen = this.penDraft;
      const pencil = this.drag?.pencilDraft;
      if (pen?.index === index || pencil?.index === index) {
        if (this.drag && (this.drag.canvas !== c || this.drag.pointer !== e.pointerId)) return;
        if (!this.drag || pencil || this.drag.penAnchor || this.drag.penClose) {
          const draft = pen ?? pencil;
          if (!vectorCurrent(draft)) return this.cancelMove();
          if (pencil) extendPencil(e, pencil);
          else {
            const point = vectorPoint(e, pen);
            if (pen.path) {
              const target = pen.path.endpoints.find(end => end.index !== pen.endpoint);
              const close = this.drag?.penClose;
              pen.cursor = close || endpointDistance(target, point) <= 8 ? target : point;
              pen.tangent = close ? closeTangent(point, close) : undefined;
            } else if (this.drag) {
              const anchor = pen.points.at(-1);
              const dx = point.x - anchor.x, dy = point.y - anchor.y;
              if (dx || dy) anchor.tangent = { dx, dy };
              else delete anchor.tangent;
            } else pen.cursor = point;
          }
          return this.paintPane(pane, index);
        }
      }
      if (!this.drag) {
        // A nested press has no drag preview. Keep the current point
        // for a later modifier change even if the click drifts slightly.
        if (e.buttons && e.pointerType === "mouse" && this.hoverPoint?.index === index) {
          this.clearHover();
          this.hoverPoint = { index, offsetX: e.offsetX, offsetY: e.offsetY };
        }
        if (this.closed || !this.state || this.state.tour || this.hand || this.zoomKey ||
            this.resizing || this.navigating || e.buttons || e.pointerType === "touch") return;
        const target = guideTarget(e);
        if (target) {
          c.dataset.guideAxis = target.axis;
          if (target.index === undefined) return this.clearHover();
          const current = this.hover?.guide;
          if (this.hover?.index === index && current?.from === target.from && current?.index === target.index) return;
          this.clearHover();
          this.hover = { index, guide: target };
          return this.paintPane(pane, index);
        }
        delete c.dataset.guideAxis;
        const spacing = spacingTarget(e);
        const resize = spacing?.row.resizable && hitResizeHandle(spacing.row, pane, e.offsetX, e.offsetY);
        return this.hoverLayer(index, e, resize ? undefined : spacing);
      }
      if (this.drag?.canvas !== c || this.drag.pointer !== e.pointerId) return;
      if (this.drag.canvasSpacing) {
        const draft = this.drag.canvasSpacing;
        return scrubSpacing(draft, spacingValue(draft, e));
      }
      if (this.drag.resizeDraft) {
        const { resizeDraft } = this.drag;
        resizeDraft.point = [e.clientX, e.clientY];
        resizeDraft.box = resizeDraftBounds(this.drag, ...resizeDraft.point, e.shiftKey);
        return this.paintPane(pane, index);
      }
      if (this.drag.shapeDraft) {
        this.drag.shapeDraft.point = { offsetX: e.offsetX, offsetY: e.offsetY };
        this.drag.shapeDraft.box = shapeBounds(e, this.drag);
        return this.paintPane(pane, index);
      }
      if (this.drag.guideAxis) {
        const { guideAxis: axis, startX, startY } = this.drag;
        if (!this.drag.dragStarted && !isPastPointerDragThreshold(startX, startY, e.clientX, e.clientY)) return;
        this.drag.dragStarted = true;
        const position = axis === "x" ? (e.offsetX - pane.left) / pane.scale : (e.offsetY - pane.top) / pane.scale;
        const hit = this.state.framed && this.canvasHit(index, e, false, true, true);
        // A read-only frame cannot accept a drop. Keep the ruler strip
        // available for deleting an existing guide, even over a frame.
        const ruler = !this.tabs.get(this.active)?.hideRulers && (e.offsetX < 20 || e.offsetY < 20);
        if (!ruler && hit?.frame && !hit.parts) {
          this.drag.guidePreview = null;
          return this.paintPane(pane, index);
        }
        const owner = hit?.nested || hit?.parts ? this.state.rows[0] : null;
        this.drag.guidePreview = owner ? { axis, id: owner.id, position: position - owner[axis] } : { axis, position };
        this.drag.guidePreview.source = this.drag.source;
        return this.paintPane(pane, index);
      }
      if (this.drag.boxIds) {
        const { startX, startY, pressView } = this.drag;
        const cx = (e.offsetX - pressView.left) / pressView.scale, cy = (e.offsetY - pressView.top) / pressView.scale;
        const x = Math.min(startX, cx), y = Math.min(startY, cy);
        const width = Math.abs(cx - startX), height = Math.abs(cy - startY);
        this.drag.marquee = { x, y, width, height };
        const page = this.state.panePages?.[index] ?? this.state;
        const edit = this.drag.edit;
        const slide = this.stagedSlide(index);
        const clip = slide?.bounds;
        const left = clip ? Math.max(x, clip.x) : x;
        const top = clip ? Math.max(y, clip.y) : y;
        const right = clip ? Math.min(x + width, clip.x + clip.width) : x + width;
        const bottom = clip ? Math.min(y + height, clip.y + clip.height) : y + height;
        const candidates = this.drag.scope ?? (slide ? slide.contents ?? [] : page.rows);
        this.drag.boxIds = candidates.filter(item => {
          if (left >= right || top >= bottom || (slide && !findLayer([slide], item.id))) return false;
          if (item.hidden || item.locked) return false;
          const box = item.bounds ?? item;
          const row = edit ? { ...box, [edit.axis]: box[edit.axis] + positionOffset(item, edit, edit.axis) } : box;
          if (!this.drag.scope && item.frame && !item.emptyFrame)
            return row.x >= left && row.y >= top && row.x + row.width <= right && row.y + row.height <= bottom;
          return row.x < right && row.x + row.width > left && row.y < bottom && row.y + row.height > top;
        }).map(row => row.id);
        return this.paintPane(pane, index);
      }
      if (this.drag.zoomTool) return this.drag.zoomTool.update(this.drag.point(e), e.altKey);
      if (this.drag.tick) {
        if (isPastPointerDragThreshold(this.drag.startX, this.drag.startY, e.clientX, e.clientY))
          this.drag.dragStarted = true;
        return;
      }
      if (this.drag.tap) return;
      if (!this.drag.dragStarted) {
        if (!isPastPointerDragThreshold(this.drag.startX, this.drag.startY, e.clientX, e.clientY)) return;
        this.drag.dragStarted = true;
      }
      if (this.drag.reorderDraft) {
        previewReorder(this.drag, e);
        return this.paintPane(pane, index);
      }
      if (this.drag.toggleOnly) return;
      const { clientX, clientY } = e;
      if (this.drag.canDuplicate) this.drag.movePoint = { clientX, clientY };
      updateMove(this.drag, e);
      this.paint();
    };
    c.onpointerup = (e) => {
      if (this.extendLabelCaret(c, pane, e)) return;
      if (this.drag?.canvas !== c || this.drag.pointer !== e.pointerId) return;
      if (this.drag.penClose) {
        const close = this.drag.penClose, draft = this.penDraft;
        this.drag = null;
        if (this.busy || !vectorCurrent(draft)) return this.cancelMove();
        const point = vectorPoint(e, draft);
        if (endpointDistance(close.target, point) > 8) {
          draft.cursor = point;
          draft.tangent = undefined;
          return this.paintPane(pane, index);
        }
        const tangent = closeTangent(point, close);
        this.cancelMove();
        return this.apply({ kind: "vector", op: "closeOpenPath", id: draft.path.id, endpoint: draft.endpoint,
          ...(tangent && { tangent }) });
      }
      if (this.drag.canvasSpacing) {
        const draft = this.drag.canvasSpacing;
        const value = spacingValue(draft, e);
        const { field } = draft.mark;
        this.cancelMove();
        if (!draft.started && (field === "itemSpacing" || paddingHitOrder.includes(field))) spacingClick = draft;
        if (!this.busy && currentSpacing(draft) && value !== draft.row[field])
          return this.apply({ kind: "layout", id: draft.row.id, field, value });
        return;
      }
      if (this.drag.penAnchor) {
        this.drag = null;
        return;
      }
      if (this.drag.pencilDraft) {
        const { pencilDraft } = this.drag;
        const valid = !this.busy && vectorCurrent(pencilDraft);
        extendPencil(e, pencilDraft);
        this.drag = null;
        this.paintPane(pane, index);
        if (valid && pencilDraft.points.length >= 2)
          return this.apply({ kind: "vector", op: "pencilCommit", points: pencilDraft.points,
            straight: pencilDraft.straight });
        return;
      }
      if (this.drag.resizeDraft) {
        const drag = this.drag, { pressView, resizeDraft } = drag;
        const box = resizeDraftBounds(drag, e.clientX, e.clientY, e.shiftKey);
        this.cancelMove();
        if (e.clientX === drag.startX && e.clientY === drag.startY ||
            this.busy || this.active !== resizeDraft.tab || this.worker !== resizeDraft.worker ||
            index !== (this.state.activePane ?? 0) || this.state.page !== resizeDraft.page ||
            this.state.visit !== resizeDraft.visit || this.state.revision !== resizeDraft.revision ||
            this.state.selection.length !== 1 || this.state.selection[0] !== resizeDraft.row.id ||
            pane.left !== pressView.left || pane.top !== pressView.top || pane.scale !== pressView.scale ||
            Object.entries(box).every(([key, value]) => resizeDraft.row[key] === value)) return;
        return this.apply({ kind: "resize", id: resizeDraft.row.id, ...box });
      }
      if (this.drag.shapeDraft) {
        const { shapeDraft, pressView } = this.drag;
        const { shape } = shapeDraft;
        const box = shapeBounds(e, this.drag);
        this.cancelMove();
        if (this.busy || this.active !== shapeDraft.tab || this.worker !== shapeDraft.worker ||
            index !== (this.state.activePane ?? 0) || this.state.page !== shapeDraft.page ||
            this.state.visit !== shapeDraft.visit || this.state.revision !== shapeDraft.revision ||
            pane.left !== pressView.left || pane.top !== pressView.top || pane.scale !== pressView.scale) return;
        if (shape === "CONNECTOR") {
          if (box.width * pane.scale < 3) return;
          const hit = connectorTarget(e);
          const position = { x: (e.offsetX - pane.left) / pane.scale, y: (e.offsetY - pane.top) / pane.scale };
          const end = hit ? { nodeId: hit.id, position } : { position };
          return this.apply({ kind: "connectorCreate", start: shapeDraft.start, end });
        }
        if (shape === "SHAPE_WITH_TEXT") {
          const { x, y, width, height } = box;
          return this.apply({ kind: "shapeWithTextCreate", x, y, ...(width && height ? { width, height } : {}) });
        }
        if (shape === "TEXT") {
          const { x, y, width, height } = box;
          return this.apply({ kind: "create", shape, name: boardWorkspaceLabels[this.language][5],
            x, y, width: width || 160, height: height || 28 });
        }
        if (!(shape === "LINE" ? box.width > 0 : box.width >= 1 && box.height >= 1)) return;
        return this.apply({ kind: "create", shape, name: { ELLIPSE: "Ellipse", FRAME: "Frame", LINE: "Line", POLYGON: "Polygon",
          RECTANGLE: "Rectangle", SECTION: "Section", STAR: "Star" }[shape],
          ...(shapeDraft.parent && { parentId: shapeDraft.parent.id }),
          ...box });
      }
      if (this.drag.tick) {
        c.onpointermove(e);
        const { dragStarted, tick, page, tab } = this.drag;
        this.drag = null;
        if (!dragStarted) return pressCheckbox(tick, tab, page);
        return;
      }
      if (this.drag.guideAxis) {
        c.onpointermove(e);
        const drag = this.drag;
        const { guidePreview: guide, source, revision, page } = drag;
        const drop = intent => {
          if (drag !== this.clearingGuide) return this.apply(intent);
          this.pendingEdits.push({ guide: { intent, revision, visibility: this.tabs.get(this.active).guideVisibility ?? 0 } });
        };
        this.drag = null;
        c.style.cursor = "";
        this.paintPane(pane, index);
        if (!guide || (this.busy && drag !== this.clearingGuide) || revision !== this.state.revision || page !== this.state.page ||
            index !== (this.state.activePane ?? 0)) return;
        if (!this.tabs.get(this.active)?.hideRulers && (e.offsetX < 20 || e.offsetY < 20))
          return source ? drop({ kind: "removeGuide", ...source }) : undefined;
        if (e.offsetX < 0 || e.offsetY < 0 || e.offsetX >= c.clientWidth || e.offsetY >= c.clientHeight) return;
        const { axis, position, id } = guide;
        if (source) return drop({ kind: "moveGuide", ...source, to: id, position });
        return drop({ kind: id ? "addFrameGuide" : "addPageGuide", id, axis, position });
      }
      if (this.drag.boxIds) {
        const { boxIds, sectionOnClick, marquee, pressView } = this.drag;
        const dragged = marquee && isPastPointerDragThreshold(0, 0,
          marquee.width * pressView.scale, marquee.height * pressView.scale);
        const ids = sectionOnClick && !dragged ? [sectionOnClick] : boxIds;
        this.drag = null;
        this.paintPane(pane, index);
        if (index !== (this.state.activePane ?? 0)) return this.command("focusPane", { index, ids });
        return this.command("contextSelect", { ids });
      }
      if (this.drag.reorderDraft) {
        const { id, reorderDraft, dragStarted } = this.drag;
        const selection = choosingLayer?.id === id ? choosingLayer.selection : null;
        this.drag = null;
        if (!dragStarted) this.hoverPoint = { index, offsetX: e.offsetX, offsetY: e.offsetY };
        this.paintPane(pane, index);
        if (!reorderDraft.insertion || (reorderDraft.parent.layoutWrap === "WRAP" && reorderDraft.distance < 3)) return;
        const commit = () => {
          if (!this.closed && !this.busy && reorderCurrent(reorderDraft) &&
              this.state.selection.length === 1 && this.state.selection[0] === id)
            return this.apply({ kind: "layout", id, field: "childOrder", value: reorderDraft.insertion.value });
        };
        return selection ? selection.then(commit) : commit();
      }
      // Like OpenPencil onMouseUp, commit the last displayed move or pan.
      if (!this.drag.id && !this.drag.pan) c.onpointermove(e);
      if (this.drag.movePoint && this.drag.duplicate !== e.altKey) {
        updateMove(this.drag, { ...this.drag.movePoint, altKey: e.altKey, shiftKey: e.shiftKey, ctrlKey: e.ctrlKey });
      }
      const drag = this.drag;
      const { x, y, id, pan, tap, zoomTool, dragStarted, removeOnClick, toggleOnly, group, dx, dy, moveOrigin, canDuplicate, position } = drag;
      const duplicate = canDuplicate && e.altKey;
      drag.nestedMove?.preview?.raster?.bitmap.close();
      this.drag = null;
      if (removeOnClick && !dragStarted) {
        if (this.busy) this.pendingEdits.push({ selection: removeOnClick });
        else this.apply({ kind: "select", ids: removeOnClick });
        return;
      }
      if (toggleOnly) return;
      if (zoomTool) return zoomTool.commit();
      if (tap) {
        if (index !== (this.state.activePane ?? 0)) return this.command("focusPane", { index, ids: tap });
        return this.apply({ kind: "select", ids: tap });
      }
      if (pan) {
        this.publishRoomCursor(pane, e, pan);
        c.style.cursor = this.hand === c ? grab : "";
        if (this.zoomKey) zoomAlt(e.altKey);
        if (pan.left === pane.left && pan.top === pane.top) {
          if (index !== (this.state.activePane ?? 0)) this.focusPane(index);
          return;
        }
        const camera = {
          x: (c.clientWidth / 2 - pan.left) / pane.scale,
          y: (c.clientHeight / 2 - pan.top) / pane.scale,
          zoom: pane.scale,
        };
        return this.navigate(index, camera, pan);
      }
      if (dragStarted) {
        if ((duplicate || drag.boardGroup) && !dx && !dy) return this.paint();
        const move = moveIntent(drag, duplicate);
        if (drag.boardGroup && !duplicate) {
          const { origins, ...group } = drag.boardGroup;
          move.groupDrop = { ...group, targets: origins.map(row => ({ id: row.id, x: row.x + dx, y: row.y + dy })) };
        }
        // The press may still be selecting this rectangle on the worker.
        if (this.busy) {
          // The selection reply paints before the move reply arrives.
          this.pendingMove = { move, id, x, y, group, dx, dy, duplicate, position };
          this.queuedMove = true;
          this.pendingEdits.push({ id, move });
        } else if (this.state.selection.includes(id)) this.apply(move);
      } else if (moveOrigin && e.pointerType === "mouse") {
        this.hoverPoint = { index, offsetX: e.offsetX, offsetY: e.offsetY };
      }
    };
    const zoomAlt = held => {
      this.drag?.zoomTool?.alt(held);
      if (this.zoomKey) this.zoomKey.out = held;
      if (this.zoomKey) this.setZoomCursor(held ? magnifyOut : magnifyIn);
    };
    const duplicateAlt = ({ altKey, shiftKey, ctrlKey }) => {
      const drag = this.drag;
      if (!drag?.movePoint || drag.canvas !== c || drag.duplicate === altKey) return;
      updateMove(drag, { ...drag.movePoint, altKey, shiftKey, ctrlKey });
      this.paint();
    };
    c.onkeyup = e => {
      if (e.key === "Alt") {
        zoomAlt(false);
        duplicateAlt(e);
      }
      if (e.key === "Shift") {
        updateDrawConstraint(e.shiftKey);
        updateResizeConstraint(e.shiftKey);
      }
      if (this.zoomKey?.code === e.code) this.releaseZoom();
      if (e.code === "Space") this.releaseHand();
    };
    c.onblur = e => {
      if (this.pendingCommentFocus?.canvas === c) this.pendingCommentFocus = null;
      this.clearNudge();
      if (e.relatedTarget !== this.textSelection?.input && this.selectingText === c) this.clearTextSelection();
      if (this.zoomKey?.canvas === c) this.releaseZoom();
      if (this.hand === c) this.releaseHand();
      // A preceding zoom reply can transfer focus during the next press.
      if (this.drag?.zoomTool && this.drag.canvas === e.relatedTarget) return;
      if (this.drawTool || this.drag?.canvas === c || this.drag?.pan || this.drag?.zoomTool || this.drag?.boxIds)
        this.cancelMove();
    };
    // Losing the pointer ends the preview. Only key-up or focus loss ends
    // a held tool, so the next press cannot become an unintended layer edit.
    const cancelPreview = () => {
      const hand = this.drag?.pan && this.hand;
      const zoomKey = this.zoomKey;
      this.cancelMove({ keepSpacing: !!this.drag?.pan });
      if (zoomKey && this.host.shadowRoot.activeElement === zoomKey.canvas) {
        this.zoomKey = zoomKey;
        zoomAlt(zoomKey.out);
      }
      if (hand && this.host.shadowRoot.activeElement === hand) {
        this.hand = hand;
        hand.style.cursor = grab;
      }
    };
    c.onpointercancel = c.onlostpointercapture = e => {
      if (this.textSelection?.canvas === c && this.textSelection.drag?.pointer === e.pointerId)
        delete this.textSelection.drag;
      if (this.drag?.canvas === c && this.drag.pointer === e.pointerId) cancelPreview();
    };
    c.onkeydown = (e) => {
      if (this.behaviourPreview?.canvas === c) return;
      // The outgoing label may still be committing. Replay ordinary keys
      // at the new caret just as for a delayed press within one label.
      const switchingLabel = this.switchingLabel;
      if (switchingLabel?.canvas === c && this.selectingText === c && !e.isComposing && !switchingLabel.finish) {
        if ((e.ctrlKey || e.metaKey) && !e.altKey && e.code === "KeyZ") {
          e.preventDefault();
          undoQueued(switchingLabel, e.shiftKey);
          return;
        }
        const deleting = (e.key === "Backspace" || e.key === "Delete") && (e.altKey || e.metaKey || e.ctrlKey);
        const { horizontal, motion, left, extend } = labelMovement(e, deleting);
        if (horizontal || motion) {
          e.preventDefault();
          switchingLabel.edits.push(motion ? { motion, extend } : { left, extend });
          if (deleting) {
            delete switchingLabel.redo;
            switchingLabel.edits.push({
              inputType: left ? "deleteContentBackward" : "deleteContentForward", needsMotion: true,
            });
          }
          return;
        }
        if (e.metaKey || e.ctrlKey || e.altKey) return;
        const inputType = e.key === "Enter" ? "insertLineBreak" : e.key === "Backspace" ? "deleteContentBackward"
          : e.key === "Delete" ? "deleteContentForward" : [...e.key].length === 1 ? "insertText" : null;
        if (inputType) {
          delete switchingLabel.redo;
          e.preventDefault();
          switchingLabel.edits.push({ inputType, data: inputType === "insertText" ? e.key : null });
          return;
        }
        if (e.key === "Escape" && switchingLabel.edits.length) {
          e.preventDefault();
          switchingLabel.finish = true;
          return;
        }
      }
      if (e.key === "Escape" && !e.isComposing && this.selectingText === c) {
        e.preventDefault();
        return this.clearTextSelection();
      }
      if (e.key === "Alt") {
        zoomAlt(true);
        duplicateAlt(e);
      }
      if (e.key === "Shift") {
        updateDrawConstraint(e.shiftKey);
        updateResizeConstraint(e.shiftKey);
      }
      if (e.key === "Escape" && !e.isComposing && this.drag) {
        if (this.drag.penAnchor || this.drag.penClose || this.drag.pencilDraft || this.drag.canvasSpacing) e.preventDefault();
        return cancelPreview();
      }
      if (e.key === "Escape" && !e.isComposing && (this.drawTool || this.pathEdit)) {
        e.preventDefault();
        return this.cancelMove();
      }
      if (e.defaultPrevented || e.isComposing || e.altKey || (e.metaKey && e.ctrlKey) || !this.state || this.state.tour) return;
      if (this.pendingCommentFocus?.canvas === c && index !== this.state.activePane && e.key !== "Tab") {
        e.preventDefault();
        return;
      }
      const mod = e.metaKey || e.ctrlKey;
      if (!mod && !e.shiftKey && e.key === "Enter" && this.penDraft?.index === index) {
        e.preventDefault();
        if (!e.repeat && !this.drag) return finishPen(false);
        return;
      }
      if (!mod && !e.shiftKey && e.key === "Enter" && (!this.drawTool || this.drawTool === "PEN") &&
          this.state.openVectorPath) {
        if (!e.repeat && enterPathEdit()) e.preventDefault();
        return;
      }
      const key = e.key.toLowerCase();
      const direction = { __proto__: null, arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] }[key];
      if (direction && !mod && !this.hand && !this.zoomKey && !this.drag && !this.textSelection &&
          index === (this.state.activePane ?? 0) && this.state.selection.length) {
        e.preventDefault();
        const ids = this.nudgeTargets();
        if (!ids.length) return this.clearNudge();
        if (this.pendingEdits.length && !this.pendingEdits.at(-1).nudge) this.clearNudge();
        clearTimeout(this.nudgeTimer);
        const gesture = this.nudgeGesture ??= crypto.randomUUID();
        this.nudgeTimer = setTimeout(() => this.clearNudge(), 300);
        const step = e.shiftKey ? 10 : 1;
        const move = { kind: "translateSelection", ids, dx: direction[0] * step, dy: direction[1] * step, gesture };
        if (this.busy) {
          const { page, visit } = this.state;
          this.pendingEdits.push({ move, nudge: { tab: this.active, pane: index, page, visit } });
        } else return this.apply(move);
        return;
      }
      const letter = typesLatin(e) ? key : /^Key[A-Z]$/.test(e.code) ? e.code[3].toLowerCase() : "";
      const shortcut = (e.shiftKey ? "Shift+" : "") + letter.toUpperCase();
      if (!mod && shortcut === "Shift+C" && !this.textSelection && this.tabs.get(this.active)?.room?.hasDocument) {
        e.preventDefault();
        if (!e.repeat) this.hideComments.click();
        return;
      }
      const tool = this.state.toolProfile?.toolKeys[shortcut];
      if (!mod && drawingTools.has(tool) && !this.textSelection &&
          index === (this.state.activePane ?? 0)) {
        e.preventDefault();
        if (!e.repeat) this.armDrawTool(tool);
        return;
      }
      // Keep Backspace repeats on the canvas, including Shift for forward history.
      if (!mod && e.code === "Backspace") e.preventDefault();
      // Ignore another sibling step until the worker returns the new
      // selection. Keep normal Tab traversal during unrelated requests.
      if (!mod && e.key === "Tab" && this.steppingCanvas === c) return e.preventDefault();
      if (!mod && !this.hand && !this.zoomKey && !this.drag && !this.busy &&
          index === (this.state.activePane ?? 0) && this.state.selection.length) {
        if (e.key === "Enter" && !e.shiftKey && !e.repeat && this.state.specTarget) {
          e.preventDefault();
          return this.editSpecSource();
        }
        if ((e.key === "Backspace" || e.key === "Delete") && !e.shiftKey && this.state.documentKind === "board" &&
            this.state.selection.length === 1 && !this.selected()?.locked && !this.textSelection) {
          e.preventDefault();
          if (!e.repeat) return this.apply({ kind: "delete", id: this.state.selection[0] });
          return;
        }
        if (e.key === "Enter" && !e.shiftKey && !e.repeat && this.labelTarget()) {
          e.preventDefault();
          return selectLabel();
        }
        if (e.key === "Escape" && !e.shiftKey && !e.repeat) {
          e.preventDefault();
          // The field can already have handed focus back while a click
          // and its typing are pending. Repeat the finish, never discard it.
          if (this.textSelection) return this.finishLabelInput(true);
          return this.apply({ kind: "select", ids: [] });
        }
        const rows = this.state.rows;
        if (e.key === "Tab") {
          // Layers lists the last sibling first. Step within each parent,
          // including hidden and locked siblings as in selection/navigation.ts.
          const ids = this.state.selection.map(id => {
            const parent = parentOf(rows, id);
            const tab = parent?.picked?.find(row => row.id === id)?.tabSiblings;
            if (tab) return e.shiftKey ? tab.previous : tab.next;
            const siblings = parent?.contents ?? parent?.parts ?? rows;
            const i = siblings.findIndex(row => row.id === id);
            return i < 0 ? id : siblings[(i + (e.shiftKey ? 1 : -1) + siblings.length) % siblings.length].id;
          });
          // Leave normal focus traversal available without a sibling.
          if (ids.some((id, i) => id !== this.state.selection[i])) {
            e.preventDefault();
            this.steppingCanvas = c;
            return this.apply({ kind: "select", ids }).finally(() => { this.steppingCanvas = null; });
          }
        }
        if (e.key === "Enter" && !e.repeat && rows.some(r => r.parts || r.contents || r.picked)) {
          const selected = this.state.selection;
          const ids = e.shiftKey
            ? [...new Set(selected.map(id => findLayer(rows, id)?.selectionParent ?? parentOf(rows, id)?.id ?? id))]
            : selected.flatMap(id => {
              const layer = findLayer(rows, id);
              const children = layer?.parts ?? layer?.contents;
              return children ? children.map(row => row.id) : [id];
            });
          if (ids.length !== selected.length || ids.some((id, i) => id !== selected[i])) {
            e.preventDefault();
            return this.apply({ kind: "select", ids });
          }
        }
      }
      if (!mod && !this.drag && !e.repeat &&
          index === (this.state.activePane ?? 0) && ["Backspace", "Delete"].includes(e.code)) {
        const tab = this.tabs.get(this.active);
        const selected = !tab?.hideGuides && tab?.selectedGuide;
        if (selected && selected.revision === this.state.revision) {
          e.preventDefault();
          const remove = { kind: "removeGuide", from: selected.from, index: selected.index };
          if (!this.busy) return this.apply(remove);
          // A click may still be clearing the previous layer selection.
          // A released drag already owns its queued move or copy.
          if (this.clearingGuide && this.pendingEdits.every(edit => edit.history) && !this.afterEdit)
            this.pendingEdits.push({ guide: { intent: remove, revision: selected.revision } });
          return;
        }
      }
      if (mod && e.shiftKey && e.code === "Quote") {
        e.preventDefault();
        if (!e.repeat && !this.drag) this.togglePixelSnap();
        return;
      }
      if (!mod && e.shiftKey) {
        const aid = letter === "r" ? "view-rulers" : letter === "g" ? "view-guides" :
          e.code === "Quote" && letter !== "n" ? "view-pixel-grid" : null;
        if (aid) {
          e.preventDefault();
          if (!e.repeat) this.toggleCanvasAid(aid, c);
          return;
        }
      }
      if (!mod && key === "z") {
        e.preventDefault();
        if (!this.hand && !this.drag && !e.repeat) {
          this.clearHover();
          this.zoomKey = { code: e.code, canvas: c };
          this.setZoomCursor(magnifyIn);
        }
        return;
      }
      if (!mod && !this.zoomKey && e.code === "Space") {
        e.preventDefault();
        if (!this.drag && !e.repeat) {
          this.clearHover();
          this.hand = c;
          c.style.cursor = grab;
        }
        return;
      }
      if (!mod && !e.shiftKey && (key === "pageup" || key === "pagedown")) {
        e.preventDefault();
        if (index === (this.state.activePane ?? 0))
          this.command(key === "pageup" ? "previousPage" : "nextPage");
        return;
      }
      // Use the digit row even on layouts where Shift prints a symbol.
      if (mod !== e.shiftKey && ["Digit0", "Digit1", "Digit2"].includes(e.code)) {
        e.preventDefault();
        this.command({ Digit0: "zoom100", Digit1: "zoomFit", Digit2: "zoomSelection" }[e.code]);
      } else if (mod && letter === "a") {
        e.preventDefault();
        if (!e.repeat) this.command(e.shiftKey ? "selectInverse" : "selectAll");
      } else if (!mod && letter === "n") {
        e.preventDefault();
        this.command(e.shiftKey ? "previousFrame" : "nextFrame");
      } else if ((mod || e.shiftKey) && (key === "=" || key === "+" || (e.shiftKey && e.code === "Equal"))) {
        e.preventDefault();
        this.command("zoomIn");
      } else if (!e.shiftKey && key === "-") {
        e.preventDefault();
        this.command("zoomOut");
      } else if (mod && !e.shiftKey && e.code === "Backslash" && !this.compact.matches) {
        e.preventDefault();
        if (!e.repeat) this.command("toggleUI");
      } else if (mod && e.shiftKey && e.code === "Backslash") {
        e.preventDefault();
        this.command("splitRight");
      } else if (mod && (key === "z" || (key === "y" && !e.shiftKey))) {
        e.preventDefault();
        this.command(key === "y" || e.shiftKey ? "redo" : "undo");
      }
    };
  }
  release(tab) {
    if (tab.picker) return;
    this.preparations.get(tab.worker)?.cancel("tab-closed");
    const closeRoom = Boolean(tab.room?.listener);
    if (tab.room) this.disposeRoom(tab);
    clearTimeout(tab.automationRefresh);
    tab.worker.transferAbort.abort();
    const closeWorker = () => {
      if (tab.automationListener || tab.agentListener) {
        if (this.automationConsent?.tab === tab) this.dismissAutomationConsent();
        tab.automationCloseTimer = setTimeout(() => this.disposeAutomationWorker(tab), 250);
        // The agent ends its provider request before automation reports closed.
        if (tab.agentListener) tab.worker.postMessage({ agentClose: true });
        if (tab.automationListener) tab.worker.postMessage({ automationClose: true });
      } else tab.worker.terminate();
    };
    if (closeRoom) {
      const done = ({ data }) => { if (data.roomClosed) finish(); };
      const timer = setTimeout(finish, 250);
      function finish() {
        clearTimeout(timer);
        tab.worker.removeEventListener("message", done);
        closeWorker();
      }
      tab.worker.addEventListener("message", done);
      tab.worker.postMessage({ roomClose: true });
    } else closeWorker();
    for (const { bitmap } of tab.images.values()) bitmap.close();
    tab.images.clear();
  }
  cancelLayerDrag() {
    if (!this.layerDrag) return;
    const drag = this.layerDrag;
    this.layerDrag = null;
    drag.cleanup();
  }
  clearLibraryPreview() {
    if (this.libraryPreview) {
      for (const url of this.libraryPreview.urls) URL.revokeObjectURL(url);
      this.libraryPreview = null;
    }
    this.libraryPreviewBox.hidden = true;
    this.libraryAssets.replaceChildren();
    this.libraryChanges.replaceChildren();
  }
  inspectPropertyControls() {
    for (const panel of this.propertyPanels) this.inspectPropertyPanel(panel);
    this.variantInspector.inspect();
    this.slotInspector.inspect();
    this.inspectNestedInstances();
  }
  inspectPropertyPanel(config) {
    const { panel, type, field } = config;
    const view = this.state?.componentPropertyControls;
    const properties = view?.properties.filter(property => property.type === type) ?? [];
    const sources = view?.sources.filter(source => source.fields.includes(field)) ?? [];
    const swaps = type === "INSTANCE_SWAP" ? view?.swaps ?? [] : [];
    panel.hidden = !properties.length && !sources.length && !swaps.length;
    if (panel.hidden) {
      config.selection = null;
      return;
    }
    const [heading, values, form, pickers] = panel.children;
    const [visibilityTitle, layer, choose, nameLabel, visibilityCreate] = visibilityPropertyLabels[this.language];
    const [swapTitle, , , swapCreate] = propertyManagementLabels[this.language];
    const [title, create] = type === "INSTANCE_SWAP" ? [swapTitle, swapCreate] :
      type === "TEXT" ? textPropertyLabels[this.language] : [visibilityTitle, visibilityCreate];
    const selection = [this.active, view.id];
    const changed = selection.some((value, i) => value !== config.selection?.[i]);
    heading.textContent = title;
    this.renderPropertyValues(values, view.kind, view.id, properties, changed);
    config.selection = selection;
    if (pickers) this.renderPropertyPickers(pickers, view.id, view.kind, swaps);
    const [layerField, nameField, button] = form.children;
    const [layerText, source] = layerField.children;
    const [nameText, name] = nameField.children;
    if (changed || source.options.length !== sources.length + 1 ||
        sources.some(({ id, name }, i) => source.options[i + 1].value !== id || source.options[i + 1].text !== name)) {
      const previous = changed ? "" : source.value;
      const prompt = new Option(choose, "");
      prompt.disabled = true;
      source.replaceChildren(prompt, ...sources.map(({ id, name }) => new Option(name, id)));
      source.value = sources.some(({ id }) => id === previous) ? previous : sources.length === 1 ? sources[0].id : "";
      if (changed || (previous && source.value !== previous)) name.value = "";
    }
    source.options[0].text = choose;
    form.hidden = !sources.length;
    layerText.textContent = layer;
    nameText.textContent = nameLabel;
    button.textContent = create;
    source.disabled = name.disabled = this.busy || form.hidden;
    button.disabled = source.disabled || !source.value || !name.value.trim();
  }
  renderPropertyValues(values, kind, target, properties, changed) {
    const [, , , , , defaultLabel, inherited, overridden] = visibilityPropertyLabels[this.language];
    const [, , apply] = textPropertyLabels[this.language];
    const instance = kind === "instancePropertySet";
    // Each definition panel contains a single property type.
    const bindingOptions = properties.filter(property => property.detachable)
      .map(({ id, name }) => ({ id, name }));
    if (changed || values.children.length !== properties.length ||
        properties.some(({ id }, i) => values.children[i].dataset.propertyId !== id)) {
      values.replaceChildren(...properties.map(({ id, type, management }) => {
        const wrapper = management && document.createElement("div");
        if (wrapper) wrapper.className = "property-definition";
        const text = type === "TEXT";
        const row = document.createElement(text ? "form" : "label");
        (wrapper || row).dataset.propertyId = id;
        if (wrapper) {
          const picker = document.createElement("fieldset");
          picker.className = "property-create";
          wrapper.append(picker);
          wrapper.append(this.makeManagementForm("property-management"));
          if (type === "INSTANCE_SWAP") return wrapper;
        }
        const label = text ? document.createElement("label") : row;
        const input = document.createElement(text ? "textarea" : "input");
        const description = document.createElement("span");
        description.append(document.createElement("bdi"), document.createElement("small"));
        if (!text) {
          input.type = "checkbox";
          label.append(input, description);
        } else {
          input.dir = "auto";
          input.rows = 2;
          label.append(description, input);
          const button = document.createElement("button");
          button.type = "submit";
          row.append(label, button);
        }
        if (!wrapper) return row;
        wrapper.prepend(row);
        return wrapper;
      }));
    }
    properties.forEach((property, i) => {
      const { id, name, type, value, overridden: assigned, disabled, management } = property;
      const entry = values.children[i];
      if (management) this.inspectPropertyManagement(entry.lastElementChild, target, property);
      if (type === "INSTANCE_SWAP") {
        this.renderPropertyPickers(entry.firstElementChild, target, kind, [property]);
        return;
      }
      const row = management ? entry.firstElementChild : entry;
      if (management) {
        const hasLayers = property.linkable?.length || property.detachable?.length;
        const picker = property.detachable?.length && bindingOptions.length > 1
          ? { ...property, bindingOptions } : property;
        this.renderPropertyPickers(row.nextElementSibling, target, kind, hasLayers ? [picker] : []);
      }
      const input = row.querySelector("input,textarea");
      const description = row.querySelector("span");
      description.firstElementChild.textContent = name;
      description.lastElementChild.textContent = instance ? (assigned ? overridden : inherited) : defaultLabel;
      const commit = value => {
        if (!disabled && !this.busy)
          this.apply({ kind, id: target, propertyId: id, value });
      };
      if (type !== "TEXT") {
        input.checked = value === "true";
        input.disabled = disabled;
        input.setAttribute("aria-disabled", String(disabled || this.busy));
        input.onchange = () => {
          const checked = input.checked;
          input.checked = value === "true";
          commit(String(checked));
        };
        return;
      }
      const button = row.lastElementChild;
      const normalized = value.replace(/\r\n?/g, "\n");
      if (input.dataset.committed !== value) {
        input.dataset.committed = value;
        input.value = normalized;
      }
      input.readOnly = disabled || this.busy;
      button.textContent = apply;
      const update = () => { button.disabled = input.readOnly || input.value === normalized; };
      input.oninput = update;
      row.onsubmit = event => {
        event.preventDefault();
        if (!button.disabled) commit(input.value);
      };
      input.onkeydown = event => {
        if (event.isComposing || event.keyCode === 229) return;
        if (event.key === "Enter" && !event.shiftKey) {
          event.preventDefault();
          row.requestSubmit();
        } else if (event.key === "Escape" && input.value !== normalized) {
          event.preventDefault();
          event.stopPropagation();
          input.value = normalized;
          update();
        }
      };
      update();
    });
  }
  makeManagementForm(className) {
    const form = document.createElement("form");
    form.className = className;
    const input = document.createElement("input");
    input.type = "text";
    input.dir = "auto";
    input.autocomplete = "off";
    const rename = document.createElement("button");
    rename.type = "submit";
    const remove = document.createElement("button");
    remove.type = "button";
    form.append(input, rename, remove);
    return form;
  }
  inspectRenameField(form, name, renameLabel, canRename, kind) {
    const [input, rename] = form.children;
    if (input.dataset.committed !== name) {
      input.dataset.committed = name;
      input.value = name;
    }
    const label = renameLabel + ": " + name + (kind ? ` (${kind})` : "");
    input.setAttribute("aria-label", label);
    rename.textContent = renameLabel;
    rename.setAttribute("aria-label", label);
    input.readOnly = !canRename || this.busy;
    const update = () => { rename.disabled = input.readOnly || !input.value.trim() || input.value.trim() === name; };
    input.oninput = update;
    input.onkeydown = event => {
      if (event.isComposing || event.keyCode === 229) return;
      if (event.key === "Escape" && input.value !== name) {
        event.preventDefault();
        event.stopPropagation();
        input.value = name;
        update();
      }
    };
    update();
  }
  inspectPropertyManagement(form, target, { id, name, management: { canRename, canDelete } }) {
    const [, renameLabel, deleteLabel] = propertyManagementLabels[this.language];
    const [input, rename, remove] = form.children;
    this.inspectRenameField(form, name, renameLabel, canRename);
    remove.textContent = deleteLabel;
    remove.setAttribute("aria-label", deleteLabel + ": " + name);
    remove.disabled = !canDelete || this.busy;
    form.onsubmit = event => {
      event.preventDefault();
      if (!rename.disabled && !this.busy)
        this.apply({ kind: "componentPropertyRename", id: target, propertyId: id, name: input.value });
    };
    remove.onclick = () => {
      if (!remove.disabled && !this.busy)
        this.apply({ kind: "componentPropertyDelete", id: target, propertyId: id });
    };
  }
  inspectNestedInstances() {
    const panel = this.nestedPanel;
    const view = this.state?.componentPropertyControls;
    const candidates = view?.nestedInstances ?? [];
    const groups = view?.exposedGroups ?? [];
    panel.hidden = !candidates.length && !groups.length;
    if (panel.hidden) {
      this.nestedSelection = null;
      return;
    }
    const [heading, list, exposed] = panel.children;
    const [title, nothing] = nestedInstanceLabels[this.language];
    const selection = [this.active, view.id];
    const changed = selection.some((value, i) => value !== this.nestedSelection?.[i]);
    this.nestedSelection = selection;
    heading.textContent = title;
    if (changed || list.children.length !== candidates.length ||
        candidates.some(({ id }, i) => list.children[i].dataset.instanceId !== id)) {
      list.replaceChildren(...candidates.map(({ id }) => {
        const row = document.createElement("label");
        row.dataset.instanceId = id;
        const input = document.createElement("input");
        input.type = "checkbox";
        const description = document.createElement("span");
        description.append(document.createElement("bdi"), document.createElement("small"));
        row.append(input, description);
        return row;
      }));
    }
    candidates.forEach(({ id, name, exposed: checked, disabled, empty }, i) => {
      const [input, description] = list.children[i].children;
      description.firstElementChild.textContent = name;
      description.lastElementChild.textContent = empty ? nothing : "";
      input.checked = checked;
      input.disabled = disabled;
      input.setAttribute("aria-disabled", String(disabled || this.busy));
      input.onchange = () => {
        const next = input.checked;
        input.checked = checked;
        if (!disabled && !this.busy) this.apply({ kind: "instanceExposureSet", id, exposed: next });
      };
    });
    if (changed || exposed.children.length !== groups.length ||
        groups.some(({ id }, i) => exposed.children[i].dataset.instanceId !== id)) {
      exposed.replaceChildren(...groups.map(({ id }, i) => {
        const group = document.createElement("div");
        group.dataset.instanceId = id;
        group.setAttribute("role", "group");
        const name = document.createElement("h4");
        name.id = "exposed-instance-" + i;
        name.append(document.createElement("bdi"));
        group.setAttribute("aria-labelledby", name.id);
        const axes = document.createElement("fieldset");
        axes.className = "property-create";
        const values = document.createElement("div");
        values.className = "property-values";
        group.append(name, axes, values);
        return group;
      }));
    }
    groups.forEach(({ id, name, variants, swaps, properties }, i) => {
      const [label, axes, values] = exposed.children[i].children;
      label.firstElementChild.textContent = name;
      this.renderPropertyPickers(axes, id, view.kind, swaps, variants);
      this.renderPropertyValues(values, view.kind, id, properties, changed);
    });
  }
  renderPropertyPickers(fields, id, kind, properties, variants) {
    fields.hidden = !variants && !properties.length;
    fields.disabled = this.busy;
    const signature = JSON.stringify([this.active, id, kind, this.language, variants, properties]);
    if (fields.dataset.signature === signature) return;
    fields.dataset.signature = signature;
    const apply = intent => {
      if (!this.busy && !fields.disabled && fields.isConnected && fields.dataset.signature === signature)
        this.apply({ id, ...intent });
    };
    fields.replaceChildren(...instanceVariantPickers(variants?.axes ?? [], apply, variants?.disabled),
      ...properties.map(property => propertyPicker(property, this.language, kind, apply)));
  }
  inspectLibrary() {
    const libraries = this.state?.libraries ?? [];
    this.libraryPanel.hidden = !this.state || this.state.tour;
    if (this.libraryPanel.hidden) {
      this.clearLibraryPreview();
      return;
    }
    const labels = libraryLabels[this.language];
    this.libraryPublishButton.disabled = this.busy;
    this.libraryCheckButton.disabled = this.busy;
    this.libraryList.replaceChildren(...libraries.map(library => {
      const row = document.createElement("div");
      row.className = "library-row";
      row.dataset.libraryId = library.libraryId;
      const info = document.createElement("div");
      const title = document.createElement("strong");
      title.textContent = library.name;
      info.append(title);
      if (!library.enabled) {
        const status = document.createElement("small");
        status.textContent = " · " + labels.disconnected;
        info.append(status);
      }
      row.append(info);
      if (library.enabled) {
        const button = document.createElement("button");
        button.type = "button";
        button.dataset.libraryDisconnect = library.libraryId;
        button.textContent = labels.disconnect;
        button.disabled = this.busy;
        button.onclick = () => {
          if (!this.busy) {
            this.clearLibraryPreview();
            this.apply({ kind: "libraryDisconnect", libraryId: library.libraryId });
          }
        };
        row.append(button);
      }
      return row;
    }));
    const preview = this.libraryPreview;
    if (preview && (preview.tab !== this.tabs.get(this.active) || preview.worker !== this.worker ||
        preview.revision !== this.state.revision || preview.visit !== this.state.visit)) {
      this.clearLibraryPreview();
      return;
    }
    if (!preview) {
      this.libraryPreviewBox.hidden = true;
      return;
    }
    for (const url of preview.urls) URL.revokeObjectURL(url);
    preview.urls = [];
    const { summary } = preview;
    this.libraryPreviewBox.hidden = false;
    this.libraryPreviewStatus.textContent = !summary.bound
      ? `${summary.name} · ${labels.notBound}`
      : !summary.enabled
        ? labels.disconnected
        : summary.stale
          ? labels.upToDate
          : summary.name;
    this.libraryAssets.replaceChildren(...summary.assets.map(asset => {
      const row = document.createElement("div");
      row.className = "library-row";
      row.dataset.libraryAsset = asset.assetKey;
      const name = document.createElement("span");
      name.textContent = asset.name;
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = labels.insert;
      button.disabled = this.busy || !asset.insertable;
      if (asset.blocked) button.title = asset.blocked === "library-disconnected" ? labels.disconnected : labels.otherRevision;
      button.onclick = () => {
        if (this.busy || this.libraryPreview !== preview || !asset.insertable) return;
        const { libraryId, revisionId } = summary;
        this.apply({ kind: "libraryInsert", libraryId, revisionId, assetKey: asset.assetKey });
      };
      row.append(name, button);
      return row;
    }));
    if (!summary.assets.length) this.libraryAssets.textContent = labels.noAssets;
    this.libraryChanges.replaceChildren(...summary.changes.map(change => {
      const card = document.createElement("div");
      card.className = "library-change";
      card.dataset.assetKey = change.key;
      const label = document.createElement("label");
      const box = document.createElement("input");
      box.type = "checkbox";
      box.checked = preview.selected.has(change.key);
      box.disabled = this.busy || !change.updatable;
      box.onchange = () => {
        if (box.checked) preview.selected.add(change.key);
        else preview.selected.delete(change.key);
        this.libraryApplyButton.disabled = this.busy || !preview.selected.size;
      };
      const text = document.createElement("span");
      text.textContent = `${change.name} (${labels[change.kind] ?? change.kind}, ${change.instanceCount})`;
      label.append(box, text);
      card.append(label);
      if (change.currentPng && change.updatedPng) {
        const thumbs = document.createElement("div");
        thumbs.className = "library-thumbs";
        for (const [caption, bytes] of [[labels.before, change.currentPng], [labels.after, change.updatedPng]]) {
          const figure = document.createElement("figure");
          const img = document.createElement("img");
          const url = URL.createObjectURL(new Blob([bytes], { type: "image/png" }));
          preview.urls.push(url);
          img.src = url;
          img.alt = `${change.name} ${caption}`;
          const cap = document.createElement("figcaption");
          cap.textContent = caption;
          figure.append(img, cap);
          thumbs.append(figure);
        }
        card.append(thumbs);
      }
      return card;
    }));
    this.libraryApplyButton.disabled = this.busy || !preview.selected.size;
  }
  destroy() {
    this.endMotionScrub(false);
    this.endBehaviourPreview(false);
    this.endPresentation(false);
    this.clearLibraryPreview();
    this.cancelLayerDrag();
    this.clearSizeLimitPreview();
    this.styleDraft?.raster?.bitmap.close();
    this.styleDraft = null;
    this.releaseStylePreview(false);
    this.clearTextSelection(false);
    this.cancelWheel();
    document.removeEventListener("visibilitychange", this.cancelHiddenMove);
    window.removeEventListener("keydown", this.refreshHover);
    window.removeEventListener("keydown", this.fileKeys);
    this.closeFind();
    window.removeEventListener("keyup", this.refreshHover);
    window.removeEventListener("blur", this.cancelMove);
    window.removeEventListener("blur", this.commitPaintPress);
    window.removeEventListener("focus", this.relistFonts);
    if (this.fontAccess) this.fontAccess.onchange = null;
    clearTimeout(this.fontCount);
    this.fontChanges?.close();
    this.keptFonts?.close();
    this.cancelMove();
    this.closed = true;
    for (const preparation of this.preparations.values()) preparation.cancel("tab-closed");
    this.releaseSlideStageRaster();
    this.syncSlideFilmstrip([]);
    this.closePhotoPicker();
    this.clearNudge();
    this.panes.forEach(releaseTiles);
    this.panes.forEach(resetMinimap);
    this.stopObservingTabs?.();
    this.previews.destroy();
    document.removeEventListener("pointerdown", this.dismissMapMenu, true);
    document.removeEventListener("mousedown", this.middleClose);
    document.removeEventListener("contextmenu", this.retargetRecent, true);
    document.removeEventListener("pointerup", this.recentRelease, true);
    window.removeEventListener("storage", this.refreshShelf);
    window.removeEventListener("error", recordRuntimeFailure);
    window.removeEventListener("unhandledrejection", recordRuntimeFailure);
    this.reportActivity = null;
    this.watchDiagnostics(false);
    this.transferBinding.dispose();
    window.removeEventListener("dragover", this.dragFiles);
    window.removeEventListener("drop", this.dropFiles);
    window.removeEventListener("beforeunload", this.beforeUnload);
    this.updates?.destroy();
    window.removeEventListener("pagehide", this.roomPageHide);
    window.removeEventListener("pageshow", this.roomPageShow);
    this.cancelDrawer();
    window.removeEventListener("blur", this.cancelDrawer);
    this.shortWindow.removeEventListener("change", this.syncHistory);
    this.compact.removeEventListener("change", this.syncDrawer);
    this.sidebarObserver.disconnect();
    this.observer.disconnect();
    for (const tab of this.tabs.values()) this.release(tab);
    this.drafts.dispose();
    this.tabs.clear();
    this.loading?.terminate();
    if (this.url) URL.revokeObjectURL(this.url);
    this.host.remove();
    document.documentElement.style.colorScheme = this.initialScheme;
    this.motionQuery.removeEventListener("change", this.updateMotion);
    document.documentElement.style.fontSize = this.initialFontSize;
    for (const [name, value] of [["data-interface-scale", this.initialScale], ["data-motion", this.initialMotion], ["lang", this.initialLanguage], ["dir", this.initialDirection]]) {
      if (value == null) document.documentElement.removeAttribute(name);
      else document.documentElement.setAttribute(name, value);
    }
  }
}

export const roster = { "drawing-view": { view: Workspace } };
