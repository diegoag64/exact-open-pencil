# LLP 0205: Render paints, compositing and overlays faithfully

**Type:** Plan
**Status:** Active
**Governs:** `tools/file/installed.mjs`, `tools/file/read-shared.mjs`, `app/modules/workspace/web/style.mjs`, `app/modules/workspace/web/locale.mjs`, `tools/file/locale.mjs`, `app/modules/workspace/web/composition.mjs`, `app/modules/workspace/web/previews.mjs`, `app/modules/workspace/web/chunks.mjs`, `tools/file/chunks.mjs`, `engine/fig-document.mjs`, `engine/layer-effects.mjs`, `engine/shader-fills.mjs`, `app/modules/workspace/macos/Engine.swift`, `app/modules/workspace/macos/Board.swift`, `tools/native.py`, `tools/native/Witness.swift`, `app/modules/workspace/web/index.mjs`, `tools/file.py`, `tools/file/paint.mjs`, `tools/file/web.mjs`
**Source:** `packages/core/src/text/prepare.ts`, `packages/core/src/text/fallbacks.ts`, `packages/core/src/text/font/manager.ts`, `packages/core/src/text/font/families.ts`, `packages/core/src/text/font/installed/load.ts`, `packages/core/tests/text/font/manager.test.ts`, `src/app/editor/fonts/system.ts`, `packages/scene-graph/src/variables/fields.ts`, `packages/fig/src/node-change/variable/expression.ts`, `packages/core/tests/io/formats/fig/export/binding/effect-expressions.test.ts`, `packages/fig/src/node-change/export/context.ts`, `packages/fig/src/node-change/export/saved-fields.ts`, `packages/fig/src/node-change/export/shader-effects.ts`, `packages/core/tests/canvas/overlays/layout-grids.test.ts`, `packages/core/tests/io/formats/fig/roundtrip/shaders/fills.test.ts`, `packages/fig/src/document/shaders/effects.ts`, `packages/scene-graph/src/paints/stills.ts`, `packages/scene-graph/src/shaders/model.ts`, `packages/core/src/editor/shaders/input.ts`, `packages/core/tests/editor/shaders/effects.test.ts`, `packages/core/src/editor/renderers.ts`, `packages/core/src/shaders/catalog.ts`, `packages/vue/src/canvas/surface/shader/rasterizer.ts`, `packages/core/tests/editor/shaders/paints.test.ts`, `packages/core/src/editor/shaders/frames.ts`, `packages/core/src/canvas/renderer/skia.ts`, `packages/core/tests/io/formats/fig/roundtrip/shaders/effects.test.ts`, `packages/core/src/canvas/shader-effect.ts`, `packages/core/tests/canvas/visual/boolean-matrix.ts`, `packages/core/tests/canvas/visual/boolean-matrix.test.ts`, `src/app/editor/canvas/minimap/geometry.ts`, `tests/e2e/canvas/color-space.spec.ts`, `packages/scene-graph/src/color/management.ts`, `src/app/tabs/preview/cover.ts`, `src/app/recent-files/thumbnails.ts`, `packages/core/src/io/formats/raster/thumbnail.ts`, `tests/helpers/canvas/color-space/scene.ts`, `packages/core/src/canvas/renderer/colors.ts`, `src/components/canvas/ColorSpaceBanner.vue`, `src/components/ui/feedback/AppBanner.vue`, `packages/vue/src/i18n/messages`, `packages/vue/src/shared/input/wheel.ts`, `packages/core/tests/canvas/dither/render.test.ts`, `packages/core/tests/canvas/fills/paint.test.ts`, `packages/core/tests/io/formats/fig/roundtrip/custom-paints.test.ts`, `packages/scene-graph/src/paints/shows.ts`, `packages/core/tests/canvas/video-fill.test.ts`, `packages/core/tests/canvas/texture.test.ts`, `packages/core/tests/canvas/glass.test.ts`, `packages/core/tests/canvas/blur/progressive.test.ts`, `packages/core/tests/canvas/images/adjustments.test.ts`, `packages/core/tests/canvas/noise/render.test.ts`, `packages/design-jsx/src/helpers/effects.ts`, `packages/core/tests/canvas/patterns/fill.test.ts`, `packages/core/tests/helpers/patterns.ts`, `packages/scene-graph/src/paints/pattern.ts`, `packages/core/tests/canvas/mesh/fill.test.ts`, `packages/core/src/canvas/mesh/fill.ts`, `packages/scene-graph/src/mesh/model.ts`, `packages/core/tests/canvas/stacking.test.ts`, `packages/core/tests/canvas/gradient.test.ts`, `packages/core/src/io/formats/raster/surface.ts`, `packages/core/tests/canvas/blur/masks.test.ts`, `packages/scene-graph/src/strokes.ts`, `packages/core/tests/canvas/blend/soft-light.test.ts`, `packages/core/src/canvas/blend/plus-darker.sksl`, `packages/core/src/canvas/blend/plus-lighter.sksl`, `packages/core/tests/canvas/blend/modes.test.ts`, `packages/core/src/canvas/blend/modes.ts`, `packages/core/src/canvas/page/background.ts`, `packages/core/src/canvas/scene.ts`, `packages/core/tests/canvas/effects/ordering.test.ts`, `packages/core/tests/canvas/isolation-layer.test.ts`, `packages/scene-graph/src/fields/appearance.ts`, `packages/core/src/canvas/renderer/tiles/cache.ts`, `packages/core/src/canvas/renderer/tiles/surface-pool.ts`, `packages/core/src/canvas/renderer/tiles/geometry.ts`, `packages/core/src/canvas/renderer/chunks/build.ts`, `packages/core/src/canvas/renderer/chunks/searches.ts`, `packages/core/src/canvas/renderer/visual-bounds.ts`, `packages/core/src/canvas/renderer/tiles/changes.ts`, `packages/core/src/geometry/render-bounds.ts`, `packages/scene-graph/src/types.ts`, `packages/scene-graph/src/preview.ts`, `packages/scene-graph/src/coordinate.ts`, `packages/scene-graph/src/fields/geometry.ts`, `packages/scene-graph/src/node-defaults.ts`, `packages/scene-graph/src/corners.ts`, `packages/core/tests/helpers/images.ts`, `packages/core/tests/canvas/images/sampling.test.ts`, `packages/core/tests/canvas/strokes/outlined-dashes.test.ts`, `packages/core/tests/helpers/figma-rows.ts`, `packages/core/src/canvas/strokes/sides.ts`, `packages/scene-graph/src/geometry.ts`, `packages/scene-graph/src/graph.ts`, `packages/core/src/io/formats/raster/render.ts`, `packages/core/src/editor/graph-events.ts`, `tests/e2e/viewport/zoom-pan.spec.ts`, `packages/core/src/canvas/overlays/outline.ts`, `packages/core/src/constants.ts`, `packages/core/src/canvas/overlays/feedback.ts`, `packages/core/src/canvas/labels/selection.ts`, `src/app/shell/accent/palette.ts`, `packages/core/src/canvas/overlays/selection.ts`, `packages/core/src/canvas/renderer/pipeline.ts`, `packages/core/src/canvas/renderer/tiles`, `packages/core/src/canvas/sksl`, `packages/core/src/editor/color-space`, `packages/core/tests/canvas`, `tests/e2e/canvas/color-space.webkit.spec.ts`, `tests/fixtures/figma-oracles`, `src/components/editor/EditorWorkspace.vue`, `src/components/font-status/FontStatusBanner.vue`, `src/components/canvas/CanvasSplitNode.vue`, `src/app/editor/toolbar/layout.ts`, `tests/app/editor/toolbar/layout.test.ts`.
**Related:** LLP 0203

## Properties

| Id | Statement | Check | Status |
|---|---|---|---|
| `0205/paint` | Settled frames and exports preserve compositing and color while stale tiles and editing overlays stay out of output. (Step 3) | — | unmeasured |
| `0205/shader-cancellation` | Cancelling an explicit web page draw rejects only that draw and releases its rasterizer before the queued draw starts. (Step 3) | `python3 tools/file.py --paint-cancellation` | holds |
| `0205/shader-effect-undo` | Setting a shader preset takes one undo step; Undo redraws a restored shader or repaints the exact original effect. (Step 3) | `python3 tools/file.py --paint-effect-undo` | holds |
| `0205/shader-split-effects` | Setting several shader presets creates one effect per preset in a single web edit; Undo and Redo restore the effect list and repaint it. (Step 3) | `python3 tools/file.py --paint-split-effects` | holds |
| `0205/shader-hidden-effects` | Splitting a hidden shader keeps both effects hidden and the ordinary fill and shadow visible through Undo and Redo, without requesting shader frames. (Step 3) | `python3 tools/file.py --paint-hidden-effects` | holds |
| `0205/shader-settle-frame` | During a web effect edit, settlement waits for the active rasterizer and the returned frame is already stored when settlement resolves. (Step 3) | `python3 tools/file.py --paint-settle-frame` | holds |
| `0205/shader-content-redraw` | On the same web page, card placement reuses its shader frame, and changing a child's fill draws, stores and paints one new frame. (Step 3) | `python3 tools/file.py --paint-content-redraw` | holds |
| `0205/shader-copy-image` | On the same web page, a layer copy shares its original's shader frame until its fill changes, then draws under its own image key without changing the original. (Step 3) | `python3 tools/file.py --paint-copy-image` | holds |
| `0205/shader-copy-stale` | A web layer copied after its original's fill changes but before redraw starts with the stale frame; both layers redraw from the current fill and paint individually stored frames. (Step 3) | `python3 tools/file.py --paint-copy-stale` | holds |
| `0205/shader-fill-undo` | Setting a shader on a solid web fill takes one undo step. Undo restores and repaints the exact original fill without a shader association. (Step 3) | `python3 tools/file.py --paint-fill-undo` | holds |
| `0205/shader-preset-image` | Changing a web fill from Aurora to Swirl keeps its image key and redraws its frame. Undo redraws Aurora under the same key. (Step 3) | `python3 tools/file.py --paint-fill-undo` | holds |
| `0205/shader-preset-redraw` | Resizing a web shader fill draws a frame at twice the new layer size. Switching presets and undoing that switch redraw at the new size under the same image key. (Step 3) | `python3 tools/file.py --paint-preset-redraw` | holds |
| `0205/shader-multi-fill` | One web shader fill edit across several layers draws a distinct frame for each layer. One Undo restores all the original fills. (Step 3) | `python3 tools/file.py --paint-multi-fill` | holds |
| `0205/shader-stroke-weight` | Converting a solid web stroke to a shader preserves its centered weight of 3 and clips the stored frame to the stroke. One Undo restores the original solid stroke. (Step 3) | `python3 tools/file.py --paint-stroke-weight` | holds |
| `0205/shader-previous-paint` | Converting solid and gradient web fills to shader images retains the original colour, gradient stops and transform. One Undo restores both fills and their pixels. (Step 3) | `python3 tools/file.py --paint-previous-paint` | holds |

## Implementation

1. Bring up resource management, ordered drawing, clipping, transforms, rounded corners, outlines, side strokes, dashes and image sampling. Separate scene, overlay and export passes. Implement tile, chunk and transient preview invalidation.
2. Cover blend groups, masks, opacity, gradients and mesh, patterns, noise, adjustments, shadows, glass, progressive blur, texture, dither, custom paints, runtime shaders and video posters. Preserve document color space through compositing and convert only at required outputs.

## Verification

3. Compare the visual suites at 1× and 2×, zoom boundaries, sRGB and Display P3. Force a late tile after page switch and a font or image arriving mid-pan. Check pixels, no handles in export, no missing tiles at settlement and no leaking GPU resources.

The full background `python3 tools/parity/scratch.py run python3 tools/file.py --paint` probe passed at `f92cfc1b` on arm64 macOS in headless Chromium and WebKit, including the shader checks. Chromium had no WebGPU adapter and skipped live GPU checks. Later WebKit runs timed out clicking Skip in `paintAuroraPhoto` before the fixture opened.

Desktop WebKit paint fixtures now wait for the modal's enabled Skip button to receive focus, press Enter and wait for dismissal. Run `python3 tools/parity/scratch.py run python3 tools/file.py --paint-aurora-photo` to isolate the photo, save and archive checks. At `699fda21` the demo loader guard stops the build before launch. Use the disposable procedure below until the routed publication from #409 lands.

In `styledLabelKeys`, Undo at the saved checkpoint already returns focus to the canvas. An extra Escape cleared the selection if revision 6 had settled. Wait for the focused idle canvas and check the saved layer ID after Undo and Redo before reopening the label. Chromium passed revision 7 with the full paint lead-in on both SDK pins. Sending Escape on the idle canvas failed the new selection check.

On arm64 macOS, Chromium stopped in `fontNoticeParents` because the design profile opens the top-level Board frame. Pinned OpenPencil selected Card. Both plain clicks and the keyboard traversal passed on a disposable #409 export. Use its two Card expectations only in scratch while testing ahead of that change.

The next Chromium failure was the offline font reopen at 4,295 ms. Compare the installed and online font pixels in the browser so the 4,000 ms check includes drawing and comparison without transferring a million numbers through Playwright. Both engines passed on both pins. A 4,100 ms delay before aborting the request still failed the deadline. Next run the full `python3 tools/parity/scratch.py run python3 tools/file.py --paint` from Welcome through archive verification after the loader and parent expectations land together.

On arm64 macOS, leaving X at 10 submitted a redundant move at revision 2. The busy board dropped the next range request while Y stayed visible and enabled. Ignore an unchanged single-layer coordinate when idle. A pending move can still make the displayed value a real edit. The background replay now reselects “test” with thickness 12 and saves thickness 13 and the immediate Y edit.

At `ed2cfdf3` with the fix, `python3 tools/parity/scratch.py run python3 tools/native.py --paint` passed 44 launches before `font-notice` failed `Tab did not leave`. The same failure reproduced in isolation at `ad89f120`. On `412fc997`, the fifth Tab reached Spec, a visible design tool in pinned OpenPencil. The sixth reached Commands. Both Mac split replays now check Spec after the last divider and Commands outside the workspace on the next Tab.

On arm64 macOS 26.6.2 the first replay stopped earlier at `installed-lines`, line 3. A fresh `verify_paint` run on the same signed package passed all 91 launches. Core appends CJK fallbacks as their reads finish. Serving the reference loader in request order kept the Chinese and Japanese rows identical across 12 fresh processes and three with delayed reads. Next replay the full web paint and archive checks after the routed demo and parent selection changes land together. Foreground input and the release localization audit remain open.

## Proof

[Keep the installed reference in request order](../evidence/0205.md#keep-the-installed-reference-in-request-order) traces the glyph runs, delayed reads and background Mac comparisons.

[Tab from the split divider through Spec to Commands](../evidence/0205.md#tab-from-the-split-divider-through-spec-to-commands) records the first responders, both split fixtures and negative controls for each stop.

[Reopen the text range after leaving X](../evidence/0205.md#reopen-the-text-range-after-leaving-x) records both focus transitions, four negative controls, queued edits and the next Tab failure.

[Compare font pixels inside the browser](../evidence/0205.md#compare-font-pixels-inside-the-browser) records the parent selection, reopen timings, pixel controls and deadline failure.

[Reopen the styled label after Redo](../evidence/0205.md#reopen-the-styled-label-after-redo) compares focus and selection in the full and isolated sequences and records the negative control.

[Open the Aurora photo after Welcome](../evidence/0205.md#open-the-aurora-photo-after-welcome) compares both SDK pins, reproduces a WebKit stability timeout and checks dismissal, pixels and saved bytes.

[Run the full web paint probe through the shader checks](../evidence/0205.md#run-the-full-web-paint-probe-through-the-shader-checks) records the failing cases, their causes, a negative control and the skipped checks.

[Keep the paint a shader replaces](../evidence/0205.md#keep-the-paint-a-shader-replaces) checks original paint fields on stored shader images and restores both fills with one Undo.

[Keep stroke weight when applying a shader](../evidence/0205.md#keep-stroke-weight-when-applying-a-shader) checks weight, alignment, a stored frame, and settled stroke, interior and exterior pixels through one edit and Undo.

[Apply a shader fill to several layers in one edit](../evidence/0205.md#apply-a-shader-fill-to-several-layers-in-one-edit) checks distinct stored frames and canvas pixels after one edit and after one Undo.

[Redraw a shader fill after resize and preset Undo](../evidence/0205.md#redraw-a-shader-fill-after-resize-and-preset-undo) checks four rasterizer requests, the stable image key, and settled canvas pixels in the newly occupied area.

[Change and undo a standalone shader fill](../evidence/0205.md#change-and-undo-a-standalone-shader-fill) checks the fill and shader metadata, stable image key and canvas pixels through both edits and Undo.

[Redraw a copy made from a stale shader frame](../evidence/0205.md#redraw-a-copy-made-from-a-stale-shader-frame) checks both layers' inputs, stored frames and canvas pixels after copying during a fill edit.

[Draw a shader frame owned by the copy](../evidence/0205.md#draw-a-shader-frame-owned-by-the-copy) checks the shared frame before editing and both stored frames and canvas pixels after the copy's fill changes.

[Redraw a Wave after a live child fill edit](../evidence/0205.md#redraw-a-wave-after-a-live-child-fill-edit) checks same-page placement and redraw independently of page return.

[Select a layer under another rectangle](../evidence/0205.md#select-a-layer-under-another-rectangle) checks web scene order and the selected edge against Core at 1× and 2×.

[Compare AppKit selection over artwork](../evidence/0205.md#compare-appkit-selection-over-artwork) checks the same document on a 2× Mac display.

[Use the selection color for dimensions](../evidence/0205.md#use-the-selection-color-for-dimensions) checks the label background above the text.

[Hover and drag over the blue layer](../evidence/0205.md#hover-and-drag-over-the-blue-layer) checks web hover, marquee and cancellation.

[Drag along one axis](../evidence/0205.md#drag-along-one-axis) checks that an empty marquee leaves the web canvas unchanged.

[Hover over section padding on web](../evidence/0205.md#hover-over-section-padding-on-web) checks the wider stroke on a section.

[Hover and drag on AppKit](../evidence/0205.md#hover-and-drag-on-appkit) checks the 2× display and single-axis drags.

[Hover over section padding on AppKit](../evidence/0205.md#hover-over-section-padding-on-appkit) checks the 2× stroke width.

[Remove the last fill](../evidence/0205.md#remove-the-last-fill) checks eviction and restoration of a rectangle image.

[Refresh a nested fill](../evidence/0205.md#refresh-a-nested-fill) checks the containing section.

[Change an outside stroke](../evidence/0205.md#change-an-outside-stroke) checks raster growth and placement.

[Change each side of a stroke](../evidence/0205.md#change-each-side-of-a-stroke) checks independent widths.

[Compare dashed strokes to Figma rows](../evidence/0205.md#compare-dashed-strokes-to-figma-rows) checks six web alpha rows.

[Sample embedded PNGs on web](../evidence/0205.md#sample-embedded-pngs-on-web) checks image enlargement and reduction.

[Read dashed strokes from the AppKit cache](../evidence/0205.md#read-dashed-strokes-from-the-appkit-cache) checks the same six rows.

[Refresh rounded corners after edits](../evidence/0205.md#refresh-rounded-corners-after-edits) checks the seven corner fields on web.

[Toggle clipping on a nested frame](../evidence/0205.md#toggle-clipping-on-a-nested-frame) checks paint against hits on web.

[Read embedded images from AppKit](../evidence/0205.md#read-embedded-images-from-appkit) checks all three scales.

[Refresh nested placement](../evidence/0205.md#refresh-nested-placement) keeps root images reusable.

[Refresh layer orientation](../evidence/0205.md#refresh-layer-orientation) checks four transform fields on web.

[Refresh resized layers](../evidence/0205.md#refresh-resized-layers) covers width and height separately.

[Refresh nested visibility](../evidence/0205.md#refresh-nested-visibility) checks the exposed layer on web.

[Refresh temporary previews](../evidence/0205.md#refresh-temporary-previews) compares temporary and regular pixels.

[Refresh nested stacking order](../evidence/0205.md#refresh-nested-stacking-order) compares overlapping siblings.

[Transfer raster ownership](../evidence/0205.md#transfer-raster-ownership) checks both parents and the released bitmap.

[Track insertion and deletion](../evidence/0205.md#track-insertion-and-deletion) checks nested and top-level rectangles.

[Redo on another visible page](../evidence/0205.md#redo-on-another-visible-page) checks shared history in split panes.

[Release the rectangle on undo](../evidence/0205.md#release-the-rectangle-on-undo) exercises the web controls.

[Remember an unpainted rectangle](../evidence/0205.md#remember-an-unpainted-rectangle) avoids redundant cache clears.

[Present both section images together](../evidence/0205.md#present-both-section-images-together) checks a delayed decode on web.

[Release AppKit images on undo](../evidence/0205.md#release-appkit-images-on-undo) checks cache contents at every revision.

[Retry a failed image decode](../evidence/0205.md#retry-a-failed-image-decode) avoids replaying an edit on web.

[Redo in an inactive AppKit pane](../evidence/0205.md#redo-in-an-inactive-appkit-pane) checks the inactive canvas on macOS.

[Save through a persistent decode failure](../evidence/0205.md#save-through-a-persistent-decode-failure) keeps the worker revision usable.

[Check the measured raster limit](../evidence/0205.md#check-the-measured-raster-limit) checks overflow outside small frames.

[Skip offscreen web images](../evidence/0205.md#skip-offscreen-web-images) checks three grid cameras and stroke overflow.

[Check the AppKit raster limit](../evidence/0205.md#check-the-appkit-raster-limit) keeps the original image on rejection.

[Skip offscreen AppKit images](../evidence/0205.md#skip-offscreen-appkit-images) checks pan translation and image bounds.

[Search web images in paint order](../evidence/0205.md#search-web-images-in-paint-order) checks snapshot replacement and overflow.

[Move a preview across web chunks](../evidence/0205.md#move-a-preview-across-web-chunks) checks transient placement without decoding.

[Hold a destination image during navigation](../evidence/0205.md#hold-a-destination-image-during-navigation) checks both panes before and after decode.

[Reuse the last web tile search](../evidence/0205.md#reuse-the-last-web-tile-search) checks tile edges and candidate eviction.

[Cache unit scale web tiles](../evidence/0205.md#cache-unit-scale-web-tiles) checks seams, reuse and partial failure.

[Release web tiles on Home](../evidence/0205.md#release-web-tiles-on-home) checks tile lifetime independently of layer images.

[Pan and cancel across web tile edges](../evidence/0205.md#pan-and-cancel-across-web-tile-edges) checks live pan and recovery on Escape.

[Restore the web scene after canvas loss](../evidence/0205.md#restore-the-web-scene-after-canvas-loss) checks release and full repaint on synthetic events.

[Refresh cached layers on opacity changes](../evidence/0205.md#refresh-cached-layers-on-opacity-changes) checks opacity previews and nested changes.

[Move a shadow across a web layer](../evidence/0205.md#move-a-shadow-across-a-web-layer) checks replacement, placement and removal.

[Refresh nested web blend modes](../evidence/0205.md#refresh-nested-web-blend-modes) compares three modes inside a frame.

[Blend top-level web images with the page](../evidence/0205.md#blend-top-level-web-images-with-the-page) checks direct, tiled and minimap samples.

[Match web tab previews to scene blends](../evidence/0205.md#match-web-tab-previews-to-scene-blends) checks the image in the hover card.

[Blend AppKit layers in sRGB](../evidence/0205.md#blend-appkit-layers-in-srgb) checks Multiply and Screen over two backgrounds.

[Compare thirteen web blend modes](../evidence/0205.md#compare-thirteen-web-blend-modes) compares translucent strips against two backdrops.

[Match linear blends over opaque web pages](../evidence/0205.md#match-linear-blends-over-opaque-web-pages) checks Linear Dodge and Linear Burn.

[Match Soft Light and Color Burn on web](../evidence/0205.md#match-soft-light-and-color-burn-on-web) compares 17 strips and 57 grayscale samples.

[Check live caps and joins on dashed outlines](../evidence/0205.md#check-live-caps-and-joins-on-dashed-outlines) checks changes and reversals on web.

[Compare seventeen blend modes on AppKit](../evidence/0205.md#compare-seventeen-blend-modes-on-appkit) checks both contexts and image orientation.

[Refresh a nested mask on web](../evidence/0205.md#refresh-a-nested-mask-on-web) checks the mask flag and mask type.

[Keep AppKit blend storage alive](../evidence/0205.md#keep-appkit-blend-storage-alive) checks the orientation of a custom blend.

[Check web gradient edits and clipping](../evidence/0205.md#check-web-gradient-edits-and-clipping) compares both scene and layer pixels.

[Refresh the overlap when children reverse order](../evidence/0205.md#refresh-the-overlap-when-children-reverse-order) checks the overlap in both orders.

[Check both image orientations together](../evidence/0205.md#check-both-image-orientations-together) checks ordinary and custom drawing in the same frame.

[Refresh the overlap when layout changes](../evidence/0205.md#refresh-the-overlap-when-layout-changes) checks the layout switch without a geometry edit.

[Check decoded gradient images on AppKit](../evidence/0205.md#check-decoded-gradient-images-on-appkit) compares 55 decoded samples with Core.

[Refresh a mesh when its control colors change](../evidence/0205.md#refresh-a-mesh-when-its-control-colors-change) checks the reversed ramp and restoration.

[Refresh patterns when their source changes](../evidence/0205.md#refresh-patterns-when-their-source-changes) checks top-level and nested pattern fills.

[Measure black noise on white in both color profiles](../evidence/0205.md#measure-black-noise-on-white-in-both-color-profiles) checks coverage at three densities.

[Compare filtered images with Figma samples](../evidence/0205.md#compare-filtered-images-with-figma-samples) checks 19 filter settings.

[Check adjusted images on AppKit](../evidence/0205.md#check-adjusted-images-on-appkit) checks the 19 decoded strips.

[Compare glass and progressive blur inside frames](../evidence/0205.md#compare-glass-and-progressive-blur-inside-frames) checks 11 Figma strips.

[Check texture clipping in both color profiles](../evidence/0205.md#check-texture-clipping-in-both-color-profiles) measures the change in edge coverage.

[Check embedded video posters](../evidence/0205.md#check-embedded-video-posters) checks three poster fills and a stroke.

[Check custom paint fallback](../evidence/0205.md#check-custom-paint-fallback) checks retained references and visible pixels.

[Check for grain in the reusable layer](../evidence/0205.md#check-for-grain-in-the-reusable-layer) checks CPU export grain.

[Hold a replacement bitmap during a wheel pan](../evidence/0205.md#hold-a-replacement-bitmap-during-a-wheel-pan) checks queued movement and replacement at a tile join.

[Release layer images when the last pane leaves a page](../evidence/0205.md#release-layer-images-when-the-last-pane-leaves-a-page) checks same-coordinate tiles and layer counts.

[Check page image ownership on AppKit](../evidence/0205.md#check-page-image-ownership-on-appkit) checks the board cache through single and split views.

[Explain the sRGB preview of Display P3 documents](../evidence/0205.md#explain-the-srgb-preview-of-display-p3-documents) adds the web notice and checks dismissal and save links.

[Compare P3 blends and masks through viewport changes](../evidence/0205.md#compare-p3-blends-and-masks-through-viewport-changes) checks the web preview at two backing scales.

[Check P3 frame pixels on AppKit](../evidence/0205.md#check-p3-frame-pixels-on-appkit) checks two 2× drawing paths.

[Match web tab cover size and page paint](../evidence/0205.md#match-web-tab-cover-size-and-page-paint) checks the letterbox, outside stroke and inserted artwork.

[Distinguish P3 conversion in web covers](../evidence/0205.md#distinguish-p3-conversion-in-web-covers) compares the decoded margin to the reopened document.

[Compare P3 paints against a muted backdrop](../evidence/0205.md#compare-p3-paints-against-a-muted-backdrop) checks 15 web pixels.

[Check muted P3 paints on AppKit](../evidence/0205.md#check-muted-p3-paints-on-appkit) checks both P3 frames in two drawing paths.

[Blend separate P3 layers in web tab covers](../evidence/0205.md#blend-separate-p3-layers-in-web-tab-covers) checks Multiply and Screen in tab previews.

[Blend P3 artwork inside the web minimap](../evidence/0205.md#blend-p3-artwork-inside-the-web-minimap) checks two separate blends and partial coverage.

[Blend separate P3 layers on the web board](../evidence/0205.md#blend-separate-p3-layers-on-the-web-board) checks direct and tiled P3 output.

[Blend six P3 modes across web views](../evidence/0205.md#blend-six-p3-modes-across-web-views) checks the same six modes in three web views.

[Blend seventeen P3 modes at partial opacity](../evidence/0205.md#blend-seventeen-p3-modes-at-partial-opacity) checks 17 translucent strips against Core.

[Composite separate AppKit layers in the document profile](../evidence/0205.md#composite-separate-appkit-layers-in-the-document-profile) checks 17 translucent strips at 2×.

[Compare translucent P3 strips in web previews](../evidence/0205.md#compare-translucent-p3-strips-in-web-previews) compares both web previews with the Core group.

[Separate P3 Hue and Color samples](../evidence/0205.md#separate-p3-hue-and-color-samples) guards against identical reference colors.

[Tag the AppKit page clear with its document profile](../evidence/0205.md#tag-the-appkit-page-clear-with-its-document-profile) compares bare and blended page samples at 2×.

[Blend Normal layers in Display P3 on web](../evidence/0205.md#blend-normal-layers-in-display-p3-on-web) checks source-over on the board and both previews.

[Composite Normal layers in the AppKit document profile](../evidence/0205.md#composite-normal-layers-in-the-appkit-document-profile) compares source-over into two device contexts.

[Export the selected layer without editing marks](../evidence/0205.md#export-the-selected-layer-without-editing-marks) checks the new PNG in the selection reply.

[Compare 32 Boolean cells after FIG import](../evidence/0205.md#compare-32-boolean-cells-after-fig-import) checks web drawing against a pre-save raster.

[Track web paint resources across 20 closes](../evidence/0205.md#track-web-paint-resources-across-20-closes) checks tile and layer handles and worker termination.

[Preserve custom paint references across two web saves](../evidence/0205.md#preserve-custom-paint-references-across-two-web-saves) checks fills and a stroke in four downloaded FIGs.

[Distinguish stored and missing shader frames](../evidence/0205.md#distinguish-stored-and-missing-shader-frames) checks both cards in the same imported frame.

[Compare the decoded Boolean matrix on AppKit](../evidence/0205.md#compare-the-decoded-boolean-matrix-on-appkit) checks all 3,456,000 decoded bytes.

[Refresh shader images under a stable key](../evidence/0205.md#refresh-shader-images-under-a-stable-key) checks the next web paint after PNG replacement.

[Deliver the missing frame during a pan](../evidence/0205.md#deliver-the-missing-frame-during-a-pan) checks the old and settled web samples.

[Keep shader frames across two web saves](../evidence/0205.md#keep-shader-frames-across-two-web-saves) checks presets and PNG bytes across four downloads.

[Check stored and missing shader frames on AppKit](../evidence/0205.md#check-stored-and-missing-shader-frames-on-appkit) compares two captures at four positions.

[Compare a runtime Aurora frame with the web canvas](../evidence/0205.md#compare-a-runtime-aurora-frame-with-the-web-canvas) compares all 800 WebKit pixels.

[Refresh default Aurora fills on web page entry](../evidence/0205.md#refresh-default-aurora-fills-on-web-page-entry) checks a current and a stale frame.

[Keep a generated Aurora frame through a page switch and save](../evidence/0205.md#keep-a-generated-aurora-frame-through-a-page-switch-and-save) checks the downloaded second page with WebGPU disabled.

[Ignore an expired frame on the next page visit](../evidence/0205.md#ignore-an-expired-frame-on-the-next-page-visit) checks timeout fallback and a distinct current reply.

[Render eight built-in procedural fills](../evidence/0205.md#render-eight-built-in-procedural-fills) checks eight WebKit replacements and two controls.

[Compare each procedural frame with its source preset](../evidence/0205.md#compare-each-procedural-frame-with-its-source-preset) requires eight distinct WebKit frame matches.

[Track AppKit paint resources across twenty closes](../evidence/0205.md#track-appkit-paint-resources-across-twenty-closes) checks that the images and engine are released after every close.

[Track WebGPU resources across twenty closes](../evidence/0205.md#track-webgpu-resources-across-twenty-closes) checks explicit buffer destruction on WebKit.

[Draw WaveDistortion from layer pixels](../evidence/0205.md#draw-wavedistortion-from-layer-pixels) checks web image distortion and fallback.

[Reopen WaveDistortion without WebGPU](../evidence/0205.md#reopen-wavedistortion-without-webgpu) checks saved frame bytes and the visible boundary.

[Keep identical posters separate across page visits](../evidence/0205.md#keep-identical-posters-separate-across-page-visits) checks page visits with a shared poster.

[Preserve ordinary image fills sharing a shader poster](../evidence/0205.md#preserve-ordinary-image-fills-sharing-a-shader-poster) checks an Aurora fill and an ordinary image on separate pages.

[Keep a photo that shares its layer's Aurora effect poster](../evidence/0205.md#keep-a-photo-that-shares-its-layers-aurora-effect-poster) checks a same-layer image collision on the first page through an edit and save.

[Read shared posters in a fresh Bun process](../evidence/0205.md#read-shared-posters-in-a-fresh-bun-process) checks pre-edit images against downloaded FIGs.

[Map shader checks to pinned tests](../evidence/0205.md#map-shader-checks-to-pinned-tests) records four narrow web results and 36 open selectors.

[Drain pending tiles before sampling overlap](../evidence/0205.md#drain-pending-tiles-before-sampling-overlap) checks the reference scene before the pixel comparisons.

[Use one image for shaders and photos on the same page](../evidence/0205.md#use-one-image-for-shaders-and-photos-on-the-same-page) checks seven layers against separate images, through an edit, undo and a saved copy.

[Save an inherited component effect](../evidence/0205.md#save-an-inherited-component-effect) checks a newly created instance after two FIG saves. Already transparent instances with missing shader data remain ambiguous.

[Save layers with equal shader frames](../evidence/0205.md#save-layers-with-equal-shader-frames) checks layer count, opacity and stored pictures through repeated saves.

[Restore nested shader frames](../evidence/0205.md#restore-nested-shader-frames) checks instance expansion over two saves. Old unmatched rectangles stay in the file.

[Distort a layer's own shader fill](../evidence/0205.md#distort-a-layers-own-shader-fill) checks a shader fill and effect on one layer through a saved copy.

[Draw several shader effects on one layer](../evidence/0205.md#draw-several-shader-effects-on-one-layer) checks the order, hidden effects and repeated saves.

[Distort layers with strokes, shadows and several fills](../evidence/0205.md#distort-layers-with-strokes-shadows-and-several-fills) compares each layer with a plain copy.

[Distort ellipses, polygons, stars and vectors](../evidence/0205.md#distort-ellipses-polygons-stars-and-vectors) checks that the wave stays inside each outline.

[Distort frames and groups with their contents](../evidence/0205.md#distort-frames-and-groups-with-their-contents) checks outlines, nesting and contents that cannot be drawn.

[Distort text and auto layout](../evidence/0205.md#distort-text-and-auto-layout) checks missing fonts and that other layers stay in place, including saved text heights after visiting a page with another font weight.

[Draw 69 layer effects with default settings](../evidence/0205.md#draw-69-layer-effects-with-default-settings) checks known colors, order and that every listed effect draws.

[Draw layer effects with changed settings](../evidence/0205.md#draw-layer-effects-with-changed-settings) checks known colors, refused settings and the list against the pinned library.

[Draw 84 shader fills and their settings](../evidence/0205.md#draw-84-shader-fills-and-their-settings) checks known colors, stacks, refused fills and a moving mouse.

[Map seven more pinned shader tests](../evidence/0205.md#map-seven-more-pinned-shader-tests) leaves 29 shader selectors unmeasured.

[Inspect the stored ellipse frame](../evidence/0205.md#inspect-the-stored-ellipse-frame) checks stored pixels where an unclipped wave spills past the outline.

[Keep the original frame for a filled rectangle](../evidence/0205.md#keep-the-original-frame-for-a-filled-rectangle) compares rasterizer and saved bytes across the worker boundary.

[Exclude a saved effect frame from its own input](../evidence/0205.md#exclude-a-saved-effect-frame-from-its-own-input) checks both layer inputs before rasterization.

[Check a rotated card before the wave](../evidence/0205.md#check-a-rotated-card-before-the-wave) covers opaque corners and a shadow inside the box.

[Clip a shader to both strokes of a path](../evidence/0205.md#clip-a-shader-to-both-strokes-of-a-path) checks the stored frame on an in-memory vector.

[Redraw a wave after a child changes](../evidence/0205.md#redraw-a-wave-after-a-child-changes) checks placement and content on page return.

[Wait for a wave already drawing](../evidence/0205.md#wait-for-a-wave-already-drawing) checks that page navigation reports shader preparation only on demand, keeps the old page visible while drawing, and stores the destination frame.

[Cancel a page draw with another queued](../evidence/0205.md#cancel-a-page-draw-with-another-queued) checks the cancelled caller, rasterizer lifetime and the queued frame on the web canvas.

[Undo a shader effect edit](../evidence/0205.md#undo-a-shader-effect-edit) checks the effect slot, preset, history and restored pixels.

[Split and remove shader effects](../evidence/0205.md#split-and-remove-shader-effects) checks effect order, image identity, binding remapping and repaint on Undo and Redo.

[Split a hidden shader effect](../evidence/0205.md#split-a-hidden-shader-effect) checks that the saved poster and split effects stay off the web canvas through Undo and Redo.

[Settle a frame during a shader effect edit](../evidence/0205.md#settle-a-frame-during-a-shader-effect-edit) checks the independent settlement call and the stored frame before checking the painted edit.

[Redraw an edited web label with a Wave effect](../evidence/0205.md#redraw-an-edited-web-label-with-a-wave-effect) checks commit, Undo, Redo, bounded image counts on repeated failures, and reopening a saved text fallback with or without a working rasterizer.

[Keep variables on the effects after a shader](../evidence/0205.md#keep-variables-on-the-effects-after-a-shader) checks Figma records and the restored Core graph after two web saves.

[Keep the multiplier with a restored shadow](../evidence/0205.md#keep-the-multiplier-with-a-restored-shadow) checks graph slots and the FIG expression after two saves.

[Count a Figma custom effect beside a Wave](../evidence/0205.md#count-a-figma-custom-effect-beside-a-wave) checks which effect keeps the Blur variable.

[Restore the opacity expression from the image](../evidence/0205.md#restore-the-opacity-expression-from-the-image) tracks the difference from Core for scaled opacity.

[Write one image for two legacy names](../evidence/0205.md#write-one-image-for-two-legacy-names) checks both fill references and the ZIP member count.

[Keep a sticky note under its saved Wave](../evidence/0205.md#keep-a-sticky-note-under-its-saved-wave) checks top-level note movement and the transparent FIG layer.

[Hit a stroked sticky by its padded box](../evidence/0205.md#hit-a-stroked-sticky-by-its-padded-box) checks that the painted stroke beyond the hit padding leaves the layer behind it selectable.

[Apply the saved opacity scale on ordinary layers](../evidence/0205.md#apply-the-saved-opacity-scale-on-ordinary-layers) checks mode selection, expressions and clamping.
