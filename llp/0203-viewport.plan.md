# LLP 0203: Match input, selection and large-document navigation

**Type:** Plan
**Status:** Complete
**Governs:** `tools/parity/ledger.json`, `app/app.contract`, `app/modules/workspace/module.contract`, `app/modules/workspace/macos/Workspace.swift`, `app/modules/workspace/web/locale.mjs`, `tools/file/locale.mjs`, `tools/session/suite.mjs`, `app/modules/workspace/macos/Board.swift`, `app/modules/workspace/macos/Engine.swift`, `app/modules/workspace/web/previews.mjs`, `tools/native/Witness.swift`, `engine/fig-document.mjs`, `tools/file/geometry.mjs`, `engine/session.mjs`, `tools/file.py`, `tools/native.py`, `app/modules/workspace/web/index.mjs`, `app/modules/workspace/web/style.mjs`, `tools/file/web.mjs`
**Source:** `packages/vue/src/canvas/useCanvasInput.ts`, `packages/vue/src/shared/input`, `packages/core/src/editor/selection`, `packages/scene-graph/src/hit-test.ts`, `tests/e2e/canvas/gesture-cancel.spec.ts`, `tests/e2e/viewport`, `tests/fixtures/navigation`
**Related:** LLP 0103

## Properties

| Id | Statement | Check | Status |
|---|---|---|---|
| `0203/viewport` | Pointer and touch traces select the same layers and settle at the same camera without phantom edits. (Step 3) | `PENCIL_LARGE_FIG=1 python3 tools/file.py --viewport && PENCIL_LARGE_FIG=1 python3 tools/native.py --viewport` | holds |

## Implementation

1. Rebuild the input state machine for capture, modifier changes, hover, right-click, click counts, wheel, pinch, space-pan, zoom and touch. Maintain explicit screen, document and local transforms. Keep transient cursors and HUD local.
2. Implement nested drill-in, reverse paint order, clipping, locked and hidden layers, lasso or marquee as supported, shift selection, rulers, guides, minimap and pixel grid. Reuse hit-test and snap primitives.

## Verification

3. Replay navigation recordings and nested rotated hit cases. Compare selected IDs, camera and zoom anchor at every pause. Cancel via Escape, touchcancel, blur and tab switch. No committed edit or retained capture may survive a cancellation. Run the 500 and 2,000 node profiles.

## Proof

[Cancel a web move](../evidence/0203.md#cancel-a-web-move) covers pointer capture and preview cleanup on blur, Escape and cancellation for an already selected rectangle.

[Leave the canvas](../evidence/0203.md#leave-the-canvas) covers document visibility and switching to Home while moving a rectangle.

[Web wheel pan](../evidence/0203.md#web-wheel-pan) checks the pinned direction reversal and camera persistence.

[Pointer centered web zoom](../evidence/0203.md#pointer-centered-web-zoom) checks zoom bounds and the point under the pointer.

[Wheel navigation in split panes](../evidence/0203.md#wheel-navigation-in-split-panes) checks independent moves and wheel activation.

[Drag the active web canvas](../evidence/0203.md#drag-the-active-web-canvas) checks Space and middle-button dragging with cancellation.

[Drag across split views](../evidence/0203.md#drag-across-split-views) checks inactive starts, cancellation and transfer of focus.

[WebKit gesture zoom](../evidence/0203.md#webkit-gesture-zoom) checks absolute scale and pointer anchoring.

[Two-finger canvas zoom](../evidence/0203.md#two-finger-canvas-zoom) checks a moving midpoint, touchcancel and persistence.

[Continue a touchscreen pinch](../evidence/0203.md#continue-a-touchscreen-pinch) checks the transition to one finger and back.

[Touch momentum after a pinch](../evidence/0203.md#touch-momentum-after-a-pinch) checks a short drift, deliberate swipe and interruption.

[Touch navigation across split views](../evidence/0203.md#touch-navigation-across-split-views) checks pinch and tap when a different view has focus.

[Temporary zoom tool](../evidence/0203.md#temporary-zoom-tool) checks click, Alt, drag, cancellation and release.

[Zoom cursor and keyboard layout](../evidence/0203.md#zoom-cursor-and-keyboard-layout) checks Z on a different physical key and Alt across views.

[Viewport cursor artwork](../evidence/0203.md#viewport-cursor-artwork) checks the pinned artwork and hotspots.

[Rapid zoom clicks](../evidence/0203.md#rapid-zoom-clicks) checks delayed camera replies and changing anchors.

[Canvas hover outline](../evidence/0203.md#canvas-hover-outline) checks transient feedback without selection changes.

[Layer list and split hover](../evidence/0203.md#layer-list-and-split-hover) checks row backgrounds and pane-local selection.

[Secondary click selection](../evidence/0203.md#secondary-click-selection) checks rectangle hits, misses and split activation.

[Repeated rectangle presses](../evidence/0203.md#repeated-rectangle-presses) checks mouse capture and preview on second and third presses.

[Rectangle drag threshold](../evidence/0203.md#rectangle-drag-threshold) checks small movement and crossing the start distance.

[Shift during a rectangle move](../evidence/0203.md#shift-during-a-rectangle-move) checks axis changes and stationary modifier changes before release.

[Drag on first press](../evidence/0203.md#drag-on-first-press) checks selection and move ordering with delayed replies.

[First drag in another pane](../evidence/0203.md#first-drag-in-another-pane) checks focus and drag ordering, repeated presses and Escape.

[Marquee from empty canvas](../evidence/0203.md#marquee-from-empty-canvas) checks partial intersection, cancellation and multiple selection.

[Marquee in a different pane](../evidence/0203.md#marquee-in-a-different-pane) checks a local preview and cancellation before activation.

[Undo after switching panes](../evidence/0203.md#undo-after-switching-panes) checks a delayed activation and a rejected activation.

[Empty and populated frames](../evidence/0203.md#empty-and-populated-frames) checks a partial marquee, full enclosure and locked siblings.

[History during a queued move](../evidence/0203.md#history-during-a-queued-move) checks Redo while the first Undo is still pending.

[Shift selection](../evidence/0203.md#shift-selection) checks adding and removing rectangles with the mouse.

[Marquee after a coordinate edit](../evidence/0203.md#marquee-after-a-coordinate-edit) checks releasing before and after the coordinate reply.

[Move selected rectangles together](../evidence/0203.md#move-selected-rectangles-together) checks a single undo step and a delayed Shift add.

[Locked rectangle hits](../evidence/0203.md#locked-rectangle-hits) checks hover, primary drag, secondary click and row access.

[Double click within a selection](../evidence/0203.md#double-click-within-a-selection) checks isolating a rectangle before moving the group again.

[Overlapping rectangle hits](../evidence/0203.md#overlapping-rectangle-hits) checks primary and secondary clicks through a locked sibling.

[Paint-aware rectangle hits](../evidence/0203.md#paint-aware-rectangle-hits) checks rounded corners, hollow strokes and screen-space tolerance.

[Movable members of a selection](../evidence/0203.md#movable-members-of-a-selection) checks locked members and a second press during pane activation.

[Rounded hover outline](../evidence/0203.md#rounded-hover-outline) checks the empty corner and arc pixels.

[Web pixel grid](../evidence/0203.md#web-pixel-grid) checks device density, pan and the keyboard toggle.

[Smoothed hover corners](../evidence/0203.md#smoothed-hover-corners) checks the smoothed path against a circular arc.

[Hidden rectangles](../evidence/0203.md#hidden-rectangles) checks import, fit and selection through hidden artwork.

[Transparent rectangles](../evidence/0203.md#transparent-rectangles) checks geometry without a PNG and selection through transparent paint.

[Locked hits on macOS](../evidence/0203.md#locked-hits-on-macos) checks selection behind a locked front layer.

[Rotated rectangle input](../evidence/0203.md#rotated-rectangle-input) checks transformed boxes, inverse hits and drag coordinates.

[Frame child selection in a session](../evidence/0203.md#frame-child-selection-in-a-session) checks page and edit boundaries for nested IDs.

[Frame child clicks on web](../evidence/0203.md#frame-child-clicks-on-web) checks frame clipping, overflow and inactive selection.

[Marquee inside a web frame](../evidence/0203.md#marquee-inside-a-web-frame) checks container scope and cancellation.

[Frame background paint and secondary presses](../evidence/0203.md#frame-background-paint-and-secondary-presses) checks the page boundary.

[Inspector positions in layer coordinates](../evidence/0203.md#inspector-positions-in-layer-coordinates) checks frame-relative values and editing a turned rectangle.

[Shift clicks inside frames](../evidence/0203.md#shift-clicks-inside-frames) checks sibling toggles and ancestor replacement.

[Canvas keyboard selection in frames](../evidence/0203.md#canvas-keyboard-selection-in-frames) checks opening a selection and returning to its parent.

[Locked clear frame backgrounds](../evidence/0203.md#locked-clear-frame-backgrounds) checks secondary hits through empty areas.

[Rotated children at the clip boundary](../evidence/0203.md#rotated-children-at-the-clip-boundary) checks web input and inspector offsets.

[Fresh hits in inactive panes](../evidence/0203.md#fresh-hits-in-inactive-panes) distinguishes new presses from restored selections.

[Select frame children on macOS](../evidence/0203.md#select-frame-children-on-macos) checks rotated child positions and the clip boundary.

[Hits on the native frame edge](../evidence/0203.md#hits-on-the-native-frame-edge) includes the maximum clip coordinates.

[Web ruler ticks and camera motion](../evidence/0203.md#web-ruler-ticks-and-camera-motion) checks scale changes, pan previews and Shift+R.

[Selection edges on rulers](../evidence/0203.md#selection-edges-on-rulers) checks drag previews, rounded labels and keyboard focus.

[Page guide history](../evidence/0203.md#page-guide-history) checks session access, undo and page isolation.

[Ruler labels near the corner](../evidence/0203.md#ruler-labels-near-the-corner) checks a selection extending under both scales.

[Drag page guides from web rulers](../evidence/0203.md#drag-page-guides-from-web-rulers) checks cancellation, undo and saving both axes.

[Marquee outside the ruler strip](../evidence/0203.md#marquee-outside-the-ruler-strip) keeps the one pixel overlap test on the drawing surface.

[Frame guide ownership](../evidence/0203.md#frame-guide-ownership) checks guide scope, frame edges and FIG persistence.

[Guide ownership at the frame boundary](../evidence/0203.md#guide-ownership-at-the-frame-boundary) checks the right and bottom edges.

[Move and remove guides in the session](../evidence/0203.md#move-and-remove-guides-in-the-session) checks transfers, stale requests and journal replay.

[Distinct guide IDs after FIG import](../evidence/0203.md#distinct-guide-ids-after-fig-import) checks transfers between owners with matching synthetic IDs.

[Move guides between a page and its frame](../evidence/0203.md#move-guides-between-a-page-and-its-frame) checks guide edits on reopened files.

[Guide hover and visibility](../evidence/0203.md#guide-hover-and-visibility) checks cursors, Shift+G and drag cancellation.

[Select and delete web guides](../evidence/0203.md#select-and-delete-web-guides) checks keyboard removal and selection clearing.

[Show guide positions on rulers](../evidence/0203.md#show-guide-positions-on-rulers) checks owner coordinates during drag, hover and selection.

[Keep Backspace on the canvas](../evidence/0203.md#keep-backspace-on-the-canvas) checks repeat keys and coincident guide copies.

[Fit a web minimap per pane](../evidence/0203.md#fit-a-web-minimap-per-pane) checks shape, viewport and backing pixels.

[Settle the minimap after camera motion](../evidence/0203.md#settle-the-minimap-after-camera-motion) checks expansion and refitting.

[Navigate by dragging the web minimap](../evidence/0203.md#navigate-by-dragging-the-web-minimap) checks centre, drag, capture and cancellation.

[Zoom from a minimap point](../evidence/0203.md#zoom-from-a-minimap-point) checks wheel scale and anchoring.

[Fit the page from the web minimap](../evidence/0203.md#fit-the-page-from-the-web-minimap) checks fit after zoom and a delayed press.

[Remember web minimap visibility](../evidence/0203.md#remember-web-minimap-visibility) checks the zoom control, reload and accessible name.

[Hide the web minimap by right click](../evidence/0203.md#hide-the-web-minimap-by-right-click) checks context actions and keyboard dismissal.

[Toggle the minimap in View](../evidence/0203.md#toggle-the-minimap-in-view) checks the shared command and its web checkbox.

[Snap moving layers to page guides](../evidence/0203.md#snap-moving-layers-to-page-guides) checks edges, centre and transient feedback.

[Align moving web layers with objects](../evidence/0203.md#align-moving-web-layers-with-objects) checks alignment and page guide precedence.

[Snap web moves to design pixels](../evidence/0203.md#snap-web-moves-to-design-pixels) checks fractional starts and Control bypass.

[Toggle pixel snapping in web Zoom](../evidence/0203.md#toggle-pixel-snapping-in-web-zoom) checks persistence, keyboard and split panes.

[Replay web navigation reversals](../evidence/0203.md#replay-web-navigation-reversals) checks all three synthetic recordings at each change of direction.

[Open multi-frame navigation scenes](../evidence/0203.md#open-multi-frame-navigation-scenes) checks both source scene sizes and frame selection.

[Profile web card hit testing](../evidence/0203.md#profile-web-card-hit-testing) measures the hit method on both scenes.

[Select macOS frame cards](../evidence/0203.md#select-macos-frame-cards) checks the second and last frame in both scenes.

[Gate macOS moves on pointer distance](../evidence/0203.md#gate-macos-moves-on-pointer-distance) checks the threshold and the last preview before release.

[Cancel a macOS move on focus loss](../evidence/0203.md#cancel-a-macos-move-on-focus-loss) checks cancellation and the next drag.

[Navigate macOS frame selections by keyboard](../evidence/0203.md#navigate-macos-frame-selections-by-keyboard) checks child and parent selection and Escape.

[Pan macOS panes with precise wheel input](../evidence/0203.md#pan-macos-panes-with-precise-wheel-input) checks accumulated deltas and direction reversal.

[Zoom macOS panes around the pointer](../evidence/0203.md#zoom-macos-panes-around-the-pointer) checks pinch deltas, Command zoom and scale limits.

[Route wheel input across macOS panes](../evidence/0203.md#route-wheel-input-across-macos-panes) checks independent cameras, selection and active pane order.

[Keep macOS shortcuts during wheel input](../evidence/0203.md#keep-macos-shortcuts-during-wheel-input) checks selection keys and panel visibility during a camera request.

[Magnify the macOS canvas around the pointer](../evidence/0203.md#magnify-the-macos-canvas-around-the-pointer) checks incremental pinch scales and the manual floor.

[Keep keyboard selection in its original macOS pane](../evidence/0203.md#keep-keyboard-selection-in-its-original-macos-pane) checks Return and Escape as another pane activates.

[Select locked layers with secondary clicks on macOS](../evidence/0203.md#select-locked-layers-with-secondary-clicks-on-macos) checks locked overlap and empty space.

[Check secondary selection inside macOS frames](../evidence/0203.md#check-secondary-selection-inside-macos-frames) checks hidden and locked children and selection preservation.

[Toggle macOS frame cards with Shift](../evidence/0203.md#toggle-macos-frame-cards-with-shift) checks addition, removal, cancellation and drag distance.

[Toggle frame cards in another macOS pane](../evidence/0203.md#toggle-frame-cards-in-another-macos-pane) checks selection and activation together.

[Outline hovered macOS layers](../evidence/0203.md#outline-hovered-macos-layers) checks changed and restored pixels over hidden and clear layers.

[Check hover across macOS panes](../evidence/0203.md#check-hover-across-macos-panes) checks per-pane selection and focus changes.

[Round macOS hover outlines](../evidence/0203.md#round-macos-hover-outlines) checks empty corners and the straight edge.

[Follow smoothed macOS hover corners](../evidence/0203.md#follow-smoothed-macos-hover-corners) checks the pinned curve against a circular fallback.

[Pad macOS filled rectangle hits](../evidence/0203.md#pad-macos-filled-rectangle-hits) checks straight and curved edges at two scales.

[Hit hollow macOS rectangles](../evidence/0203.md#hit-hollow-macos-rectangles) checks stroke reach and the empty center.

[Check macOS smoothed corner pixels](../evidence/0203.md#check-macos-smoothed-corner-pixels) checks the curve and circular fallback separately.

[Keep macOS hit padding at extreme zoom](../evidence/0203.md#keep-macos-hit-padding-at-extreme-zoom) checks tiny shapes, sharp corners and thick strokes.

[Hit independent macOS rectangle borders](../evidence/0203.md#hit-independent-macos-rectangle-borders) checks different side weights on an imported FIG.

[Check the missing right border at its tangent](../evidence/0203.md#check-the-missing-right-border-at-its-tangent) checks winding at the maximum edge.

[Keep the displayed web pan on release](../evidence/0203.md#keep-the-displayed-web-pan-on-release) covers release without a matching final move.

[Pan the macOS canvas with the middle button](../evidence/0203.md#pan-the-macos-canvas-with-the-middle-button) checks preview cancellation, selection and camera commit.

[Hold Space to pan the macOS canvas](../evidence/0203.md#hold-space-to-pan-the-macos-canvas) checks keyboard hand panning and early key release.

[Check flipped macOS border winding](../evidence/0203.md#check-flipped-macos-border-winding) checks the two mirrored maximum edges.

[Keep the split pan visible through release](../evidence/0203.md#keep-the-split-pan-visible-through-release) checks both crops while the camera request is pending.

[Check macOS Hand release and split dividers](../evidence/0203.md#check-macos-hand-release-and-split-dividers) checks normal presses and divider priority.

[Move a macOS rectangle on its first press](../evidence/0203.md#move-a-macos-rectangle-on-its-first-press) checks drag events arriving before the selection reply.

[Shift-select and move macOS rectangles](../evidence/0203.md#shift-select-and-move-macos-rectangles) checks active group movement, cancellation and Undo.

[Move rectangles on the first press in another macOS pane](../evidence/0203.md#move-rectangles-on-the-first-press-in-another-macos-pane) checks two scales and selections while activating.

[Select macOS rectangles with a marquee](../evidence/0203.md#select-macos-rectangles-with-a-marquee) checks overlap, frame enclosure and cancellation.

[Shift-select macOS frame children](../evidence/0203.md#shift-select-macos-frame-children) checks sibling and parent changes.

[Cancel macOS selections on divider focus](../evidence/0203.md#cancel-macos-selections-on-divider-focus) checks marquee and move cancellation.

[Start a marquee at the frame edge](../evidence/0203.md#start-a-marquee-at-the-frame-edge) checks right and bottom frame edges on both hosts.

[Shift-select macOS rectangles with frame cards](../evidence/0203.md#shift-select-macos-rectangles-with-frame-cards) checks mixed selections and drag suppression.

[Include frame edges in card and secondary clicks](../evidence/0203.md#include-frame-edges-in-card-and-secondary-clicks) checks card hits and macOS context selection.

[Shift-select a child during a macOS position edit](../evidence/0203.md#shift-select-a-child-during-a-macos-position-edit) checks the board handler while X is pending.

[Move a rectangle next to a locked macOS frame](../evidence/0203.md#move-a-rectangle-next-to-a-locked-macos-frame) checks filtering before a group move.

[Keep macOS canvas presses during position edits](../evidence/0203.md#keep-macos-canvas-presses-during-position-edits) checks plain and Shift presses during Y edits.

[Draw the macOS pixel grid](../evidence/0203.md#draw-the-macos-pixel-grid) checks line coverage, pan and Shift+Quote.

[Draw macOS ruler ticks and labels](../evidence/0203.md#draw-macos-ruler-ticks-and-labels) checks separate axis motion and Shift+R.

[Keep rulers clear of initial artwork](../evidence/0203.md#keep-rulers-clear-of-initial-artwork) checks negative X, strip hover and activation.

[Show macOS selection edges on the rulers](../evidence/0203.md#show-macos-selection-edges-on-the-rulers) checks selection bands during a cancelled drag.

[Display page and frame guides on macOS](../evidence/0203.md#display-page-and-frame-guides-on-macos) checks page and frame lines, visibility and Undo.

[Drag macOS page guides from rulers](../evidence/0203.md#drag-macos-page-guides-from-rulers) checks both axes and cancellation.

[Activate a macOS pane through a secondary ruler press](../evidence/0203.md#activate-a-macos-pane-through-a-secondary-ruler-press) checks right-click and Control-click.

[Drag guides onto macOS frames](../evidence/0203.md#drag-guides-onto-macos-frames) checks ownership and read-only drops.

[Check the last macOS guide preview before release](../evidence/0203.md#check-the-last-macos-guide-preview-before-release) checks releases after a preview over a ruler.

[Move existing guides on macOS](../evidence/0203.md#move-existing-guides-on-macos) checks transfer, duplication, removal and Undo.

[Highlight macOS guides under the pointer](../evidence/0203.md#highlight-macos-guides-under-the-pointer) checks segment distance, ties and layer priority.

[Remove guides dragged past macOS rulers](../evidence/0203.md#remove-guides-dragged-past-macos-rulers) checks deletion after overshoot and Undo.

[Select and delete macOS guides by key](../evidence/0203.md#select-and-delete-macos-guides-by-key) checks Escape, Backspace and Delete.

[Clear macOS layers when selecting guides](../evidence/0203.md#clear-macos-layers-when-selecting-guides) checks guide presses and creation with an existing selection.

[Clear web layers when selecting guides](../evidence/0203.md#clear-web-layers-when-selecting-guides) checks creation, clicks and transfers after reopening.

[Show macOS guide positions on rulers](../evidence/0203.md#show-macos-guide-positions-on-rulers) checks selected and hovered guide labels.

[Snap macOS moves to page guides](../evidence/0203.md#snap-macos-moves-to-page-guides) checks all three horizontal anchors, bypass and feedback.

[Align macOS moves with objects](../evidence/0203.md#align-macos-moves-with-objects) checks edge pairs, bypass and page guide precedence.

[Delete web guides during layer clearing](../evidence/0203.md#delete-web-guides-during-layer-clearing) checks a delayed worker reply.

[Handle keys during macOS guide selection](../evidence/0203.md#handle-keys-during-macos-guide-selection) checks immediate Escape and forward Delete.

[Draw macOS snap feedback above guides](../evidence/0203.md#draw-macos-snap-feedback-above-guides) checks the rendered line colour and fractional bypass.

[Preserve web history order during guide selection](../evidence/0203.md#preserve-web-history-order-during-guide-selection) checks Redo followed by Backspace.

[Toggle macOS pixel snapping by keyboard](../evidence/0203.md#toggle-macos-pixel-snapping-by-keyboard) checks fractional movement and persistence.

[Toggle pixel snapping in macOS Zoom](../evidence/0203.md#toggle-pixel-snapping-in-macos-zoom) checks the shared menu state.

[Pan with the macOS minimap](../evidence/0203.md#pan-with-the-macos-minimap) checks the viewport grab offset, cancellation and release.

[Toggle the macOS minimap](../evidence/0203.md#toggle-the-macos-minimap) checks View, Zoom and preference persistence.

[Delay macOS minimap refits](../evidence/0203.md#delay-macos-minimap-refits) checks the moving and settled map after a pan.

[Zoom from the macOS minimap](../evidence/0203.md#zoom-from-the-macos-minimap) checks three successive anchors and horizontal input.

[Fit the page from the macOS minimap](../evidence/0203.md#fit-the-page-from-the-macos-minimap) checks double click while centring is pending.

[Hide the macOS minimap from its context menu](../evidence/0203.md#hide-the-macos-minimap-from-its-context-menu) checks the English action and hidden hit area.

[Replay wheel reversals on macOS](../evidence/0203.md#replay-wheel-reversals-on-macos) checks all three synthetic recordings at each pause.

[Use temporary zoom on macOS](../evidence/0203.md#use-temporary-zoom-on-macos) checks Z clicks, Option, Escape, rapid presses and drag fit.

[Match the macOS viewport cursors](../evidence/0203.md#match-the-macos-viewport-cursors) checks artwork, hotspots and Option changes.

[Profile macOS frame hits](../evidence/0203.md#profile-macos-frame-hits) checks two fixture sizes after warm-up.

[Clear web guide selection on zoom](../evidence/0203.md#clear-web-guide-selection-on-zoom) checks a Z press on a guide with another selected.

[Scan macOS layers without a visibility copy](../evidence/0203.md#scan-macos-layers-without-a-visibility-copy) checks the shared hover and press lookup.

[Check macOS cursor shadows](../evidence/0203.md#check-macos-cursor-shadows) checks the four rendered cursor images.

[Cancel macOS moves when switching tabs](../evidence/0203.md#cancel-macos-moves-when-switching-tabs) checks same-tab presses, switching to Home and a delayed release.

[Profile web canvas paints](../evidence/0203.md#profile-web-canvas-paints) checks baseline, selection and panning batches.

[Record web paint percentiles](../evidence/0203.md#record-web-paint-percentiles) keeps ordered per-paint samples for each mode and size.

[Step through sibling layers on web](../evidence/0203.md#step-through-sibling-layers-on-web) checks Tab and Shift+Tab with a selected canvas layer.

[Cancel a pending macOS move on tab activation](../evidence/0203.md#cancel-a-pending-macos-move-on-tab-activation) checks activation before the selection reply.

[Retain web canvas focus during sibling selection](../evidence/0203.md#retain-web-canvas-focus-during-sibling-selection) checks a second Tab before the first selection returns.

[Navigate the macOS canvas with a line wheel](../evidence/0203.md#navigate-the-macos-canvas-with-a-line-wheel) checks line units, pan limits and anchored zoom.

[Step through sibling layers on macOS](../evidence/0203.md#step-through-sibling-layers-on-macos) checks both directions with the canvas focused.

[Select deeper frame descendants in a session](../evidence/0203.md#select-deeper-frame-descendants-in-a-session) checks frame chains and read-only ownership in Bun and Chromium.

[Keep rapid macOS sibling input on the canvas](../evidence/0203.md#keep-rapid-macos-sibling-input-on-the-canvas) checks two immediate Tab presses with and without dividers.

[Adjust wheel and trackpad zoom speed](../evidence/0203.md#adjust-wheel-and-trackpad-zoom-speed) checks seven local speeds, reset, persistence and gesture scaling.

[Repeat macOS sibling steps after the reply](../evidence/0203.md#repeat-macos-sibling-steps-after-the-reply) checks held Tab and Shift+Tab after a settled step.

[Select a nested frame on the canvas](../evidence/0203.md#select-a-nested-frame-on-the-canvas) checks a clipped child frame and an overlapping page-space hit.

[Enter nested frames on web](../evidence/0203.md#enter-nested-frames-on-web) checks Enter, Shift+Enter and mixed selections.

[Enter nested frames on macOS](../evidence/0203.md#enter-nested-frames-on-macos) checks the inspector and mixed selection on macOS.

[Select a leaf with a web modifier click](../evidence/0203.md#select-a-leaf-with-a-web-modifier-click) checks Command, Control and Shift on a closed child frame.

[Select a leaf with Command on macOS](../evidence/0203.md#select-a-leaf-with-command-on-macos) checks Command, Shift and ordinary clicks on the selected leaf.

[Enter a child frame with a web double click](../evidence/0203.md#enter-a-child-frame-with-a-web-double-click) checks the second press while selection is pending.

[Enter a child frame with a macOS double click](../evidence/0203.md#enter-a-child-frame-with-a-macos-double-click) checks rapid presses before the selection reply.

[Select painted siblings through empty frames](../evidence/0203.md#select-painted-siblings-through-empty-frames) checks clear frame fallback on both hosts.

[Match nested hover to plain presses](../evidence/0203.md#match-nested-hover-to-plain-presses) checks ordinary and modified hover on both hosts.

[Keep web secondary clicks shallow](../evidence/0203.md#keep-web-secondary-clicks-shallow) checks a modified right click on a closed frame.

[Check rotated leaves and opaque child hits](../evidence/0203.md#check-rotated-leaves-and-opaque-child-hits) checks clipping, Tab and a visible ellipse over Top.

[Count web resources across twenty document cycles](../evidence/0203.md#count-web-resources-across-twenty-document-cycles) checks worker and bitmap retirement with both navigation scenes.

[Keep mixed selections until a double click](../evidence/0203.md#keep-mixed-selections-until-a-double-click) checks mixed nested groups and the empty frame fallback.

[Measure navigation document startup on web](../evidence/0203.md#measure-navigation-document-startup-on-web) records the first reply and the ready board for each size.

[Share document resources across split panes](../evidence/0203.md#share-document-resources-across-split-panes) checks live counts before and after closing a split.

[Replay web gestures on large navigation scenes](../evidence/0203.md#replay-web-gestures-on-large-navigation-scenes) checks the initial fit and settled camera at each reversal.

[Replay macOS gestures on large navigation scenes](../evidence/0203.md#replay-macos-gestures-on-large-navigation-scenes) checks wheel and pinch reversals on both sizes.

[Open tall navigation frames within the pixel budget](../evidence/0203.md#open-tall-navigation-frames-within-the-pixel-budget) checks Nuxt UI and overflow rejection.

[Select the Material 3 cover as one section](../evidence/0203.md#select-the-material-3-cover-as-one-section) checks a section on the first page.

[Measure text ink before checking the raster budget](../evidence/0203.md#measure-text-ink-before-checking-the-raster-budget) keeps exported artwork aligned with the fitted boxes.

[Replay navigation across real FIG covers in browsers](../evidence/0203.md#replay-navigation-across-real-fig-covers-in-browsers) checks camera, layer identity and clean state on both files.

[Check fifty wheel steps in one browser frame](../evidence/0203.md#check-fifty-wheel-steps-in-one-browser-frame) checks the pinned burst before the host replays.

[Check a wide text box against the export budget](../evidence/0203.md#check-a-wide-text-box-against-the-export-budget) checks a large text box whose ink still fits.

[Replay real FIG covers in the background macOS host](../evidence/0203.md#replay-real-fig-covers-in-the-background-macos-host) checks the pinned cover IDs and all ten reversal pauses.

[Check fifty wheel steps on macOS](../evidence/0203.md#check-fifty-wheel-steps-on-macos) checks a rapid zoom and its inverse.

[Track real cover resources across twenty opens](../evidence/0203.md#track-real-cover-resources-across-twenty-opens) checks first-page readiness and release with a dirty design retained.

[Select frames and drag inside a section](../evidence/0203.md#select-frames-and-drag-inside-a-section) checks padding clicks, secondary clicks and a marquee inside a simple section.

[Reach painted rectangles in section frames](../evidence/0203.md#reach-painted-rectangles-in-section-frames) checks plain hits and marquee scope within Full.

[Keep tiny marquees inside a section frame](../evidence/0203.md#keep-tiny-marquees-inside-a-section-frame) limits the padding click threshold to the section itself.

[Look through transparent section frames](../evidence/0203.md#look-through-transparent-section-frames) checks painted overlap and clipping with ordinary and secondary presses.

[Keep locked artwork and deep section hits distinct](../evidence/0203.md#keep-locked-artwork-and-deep-section-hits-distinct) checks the locked parent and deep clicks on painted frames.

[Measure a section marquee at release](../evidence/0203.md#measure-a-section-marquee-at-release) checks the final distance after a reversal.

[Cancel a marquee across section frames](../evidence/0203.md#cancel-a-marquee-across-section-frames) checks selection after cancellation on both hosts and pointer capture and paint on the web.

[Look through empty clear frames on deep presses](../evidence/0203.md#look-through-empty-clear-frames-on-deep-presses) checks the paint behind an empty frame and preserves marquee scope in its sibling.

[Navigate between simple sibling sections](../evidence/0203.md#navigate-between-simple-sibling-sections) checks artwork, keyboard selection and marquee scope in the second section.

[Stop hits at painted section padding](../evidence/0203.md#stop-hits-at-painted-section-padding) checks overlapping sections and a covered editable rectangle.

[Select descendants of section rows without granting edits](../evidence/0203.md#select-descendants-of-section-rows-without-granting-edits) checks nested frame ancestry and edit refusal in two views.

[Drill into rows and cards in sibling sections](../evidence/0203.md#drill-into-rows-and-cards-in-sibling-sections) checks successive double-clicks on the pinned auto-layout swatches.

[Select auto layout gaps in section rows](../evidence/0203.md#select-auto-layout-gaps-in-section-rows) checks gaps between rows, cards and labels.

[Respect first on top in auto layout sections](../evidence/0203.md#respect-first-on-top-in-auto-layout-sections) checks overlapping hits separately from Tab order.

[Keep rapid swatch double clicks within their row](../evidence/0203.md#keep-rapid-swatch-double-clicks-within-their-row) checks selection before the first press is acknowledged.

[Select the introduction and text on the Material cover](../evidence/0203.md#select-the-introduction-and-text-on-the-material-cover) checks read-only targets inside a real section with mixed children.

[Reach clear cards inside painted rows](../evidence/0203.md#reach-clear-cards-inside-painted-rows) checks fallback to immediate child frames on painted gaps.

[Skip hidden cards without blocking visible siblings](../evidence/0203.md#skip-hidden-cards-without-blocking-visible-siblings) checks deep, plain and secondary presses in mixed swatch rows.

[Traverse hidden cards from the keyboard](../evidence/0203.md#traverse-hidden-cards-from-the-keyboard) checks document order, multi-selection and the return to a visible sibling.

[Right click inside a selected section frame](../evidence/0203.md#right-click-inside-a-selected-section-frame) checks child and gap presses for a selected frame.

[Filter hidden and locked frames from a section marquee](../evidence/0203.md#filter-hidden-and-locked-frames-from-a-section-marquee) compares mixed and entirely excluded marquee targets inside a painted board.

[Hit rotated text in a clipped section frame](../evidence/0203.md#hit-rotated-text-in-a-clipped-section-frame) checks local text padding and parent clipping on both hosts.

[Keep rotated text padding constant on screen](../evidence/0203.md#keep-rotated-text-padding-constant-on-screen) checks a zoomed title edge and the selected layer across a camera change.

[Select a diagonal caption by point and marquee](../evidence/0203.md#select-a-diagonal-caption-by-point-and-marquee) checks local text hits separately from marquee overlap.

[Run section probes outside the file open task](../evidence/0203.md#run-section-probes-outside-the-file-open-task) separates the macOS trial dispatcher from its section assertions.

[Preserve nested text selection across gesture reversals](../evidence/0203.md#preserve-nested-text-selection-across-gesture-reversals) replays momentum and pinch with a nested diagonal caption selected.

[Replay gestures on a selected Material text layer](../evidence/0203.md#replay-gestures-on-a-selected-material-text-layer) checks the nested Overview copy ID across the optional large-file replay.

[Measure the live marquee at five percent zoom](../evidence/0203.md#measure-the-live-marquee-at-five-percent-zoom) checks a one screen pixel border with a selected rectangle.

[Cancel a one finger touch marquee](../evidence/0203.md#cancel-a-one-finger-touch-marquee) checks a blank canvas drag, cancellation and a second finger taking over for pinch.

[Select section children and inactive panes by touch](../evidence/0203.md#select-section-children-and-inactive-panes-by-touch) checks that preview and cancellation leave selection and pane focus unchanged until release.

[Keep section taps cancellable during an edit](../evidence/0203.md#keep-section-taps-cancellable-during-an-edit) delays activation on section padding and blank canvas until release during an edit. A touch on a selectable layer still queues activation on press.

[Hold an inactive section drag across a coordinate reply](../evidence/0203.md#hold-an-inactive-section-drag-across-a-coordinate-reply) checks the selection and live preview when the reply lands on either side of release.

[Interrupt a live touch selection](../evidence/0203.md#interrupt-a-live-touch-selection) checks capture release before touchEnd on Escape, simulated blur and a switch to Home.

[Cancel an inactive layer tap during an edit](../evidence/0203.md#cancel-an-inactive-layer-tap-during-an-edit) extends the release rule to touches on selectable layers, including when leaving the field starts the edit.

[Replay viewport input on two hundred rectangles](../evidence/0203.md#replay-viewport-input-on-two-hundred-rectangles) uses the pinned zoom and pan grid with browser wheel delivery and a synthetic burst.

[Measure the grid wheel sequence on macOS](../evidence/0203.md#measure-the-grid-wheel-sequence-on-macos) checks the viewport anchor, pan cap and clean document at three pauses.

[Show single layer dimensions on web](../evidence/0203.md#show-single-layer-dimensions-on-web) uses the source label metrics for a single unrotated selection.

[Measure a visible selection as one group](../evidence/0203.md#measure-a-visible-selection-as-one-group) places one label below the enclosing world bounds, including during a group move.

[Include hidden members in group dimensions](../evidence/0203.md#include-hidden-members-in-group-dimensions) reads selected hidden bounds separately from painted outlines.

[Draw a single size label in AppKit](../evidence/0203.md#draw-a-single-size-label-in-appkit) keeps the dimensions below an unrotated visible layer in screen points.

[Orient web size labels with rotated layers](../evidence/0203.md#orient-web-size-labels-with-rotated-layers) uses Core placement for the readable edge at a quarter turn and at a 45 degree tie.

[Draw rotated layer sizes in AppKit](../evidence/0203.md#draw-rotated-layer-sizes-in-appkit) projects the relative Core anchor with the current camera and rotates the size label in screen space.

[Show group dimensions in AppKit](../evidence/0203.md#show-group-dimensions-in-appkit) draws one upright label below the combined world bounds of selected layers.

[Track rotated dimensions through camera reversals](../evidence/0203.md#track-rotated-dimensions-through-camera-reversals) checks the caption anchor, angle and text at each of ten pauses per browser.

[Cancel the remaining finger after a pinch](../evidence/0203.md#cancel-the-remaining-finger-after-a-pinch) checks that later motion and release cannot restart a cancelled pan.

[Delete guides with Shift on web](../evidence/0203.md#delete-guides-with-shift-on-web) keeps modified deletion on the focused canvas and preserves ordinary field editing.

[Check rotated size labels against pixels](../evidence/0203.md#check-rotated-size-labels-against-pixels) distinguishes an upright label from a rotated one and checks group placement with a hidden square.

[Apply minimap wheel events after pending navigation](../evidence/0203.md#apply-minimap-wheel-events-after-pending-navigation) retains world anchors and composes them against the camera returned by the worker.

[Delete AppKit guides with Shift](../evidence/0203.md#delete-appkit-guides-with-shift) accepts Shift with Backspace and forward Delete on the focused board while preserving the Escape modifier check.

[Keep the minimap menu open across Control release](../evidence/0203.md#keep-the-minimap-menu-open-across-control-release) preserves focus when the modifier lifts before the pointer.

[Respect minimap dismissal while busy](../evidence/0203.md#respect-minimap-dismissal-while-busy) limits menu restoration to a secondary press or macOS Control click.

[Keep guide mutations in history order](../evidence/0203.md#keep-guide-mutations-in-history-order) queues a guide release or deletion behind earlier edits and rejects stale guide indices after a revision change.

[Hit painted circles inside clear frames](../evidence/0203.md#hit-painted-circles-inside-clear-frames) keeps the frame atomic while allowing clicks in the gaps to reach painted siblings.

[Narrow a selection during split activation](../evidence/0203.md#narrow-a-selection-during-split-activation) preserves a nested group on a single press and drills into the clicked layer on a double press.

[Narrow a selection behind a pending pan](../evidence/0203.md#narrow-a-selection-behind-a-pending-pan) replaces the matching queued press when the second press lands on the same nested layer.

[Hit circles and rectangles in the same clear frame](../evidence/0203.md#hit-circles-and-rectangles-in-the-same-clear-frame) checks explicit full turns and keeps rectangle coverage separate from drill-in.

[Run browser viewport checks independently](../evidence/0203.md#run-browser-viewport-checks-independently) provides a focused command for the browser input and navigation cases.

[Preserve nested clicks across pan replies](../evidence/0203.md#preserve-nested-clicks-across-pan-replies) checks the second click during a queued selection and during a later pan.

[Accept direct card labels for inspection](../evidence/0203.md#accept-direct-card-labels-for-inspection) allows direct text selection in top-level auto-layout frames without granting edits.

[Use the flattened circle boundary for overlap](../evidence/0203.md#use-the-flattened-circle-boundary-for-overlap) tests two points at the same radius near a chord and a vertex.

[Run AppKit viewport checks independently](../evidence/0203.md#run-appkit-viewport-checks-independently) provides a focused signed background test command.

[Select rendered card children](../evidence/0203.md#select-rendered-card-children) opens simple page-level auto-layout cards for read-only selection while retaining their padding.

[Replay navigation with card labels selected](../evidence/0203.md#replay-navigation-with-card-labels-selected) checks reversals, taps and cancellation against nested targets.

[Fit resized frames on first open](../evidence/0203.md#fit-resized-frames-on-first-open) updates clipping and initial fit from resolved auto-layout bounds.

[Verify cancelled move history](../evidence/0203.md#verify-cancelled-move-history) connects web cancellation and grid navigation results to the parity ledger.

[Check card stacking on AppKit](../evidence/0203.md#check-card-stacking-on-appkit) exercises first-on-top, overflow and Enter navigation in a signed background run.

[Select through rotated and reflected sections](../evidence/0203.md#select-through-rotated-and-reflected-sections) uses world transforms for hits and readable labels on simple section trees.

[Highlight auto layout card padding](../evidence/0203.md#highlight-auto-layout-card-padding) shows the owning card on hover, clears it on exit and selects a child at its button.

[Select a plain card button](../evidence/0203.md#select-a-plain-card-button) keeps plain padding available for a marquee while exposing rectangle children.

[Enter a nested board](../evidence/0203.md#enter-a-nested-board) keeps a selected frame closed and follows one level per double-click.

[Keep rapid nested clicks in order](../evidence/0203.md#keep-rapid-nested-clicks-in-order) advances the pending selection on the third press even when replies are outstanding.

[Refresh nested hover on Command](../evidence/0203.md#refresh-nested-hover-on-command) retests a stationary pointer when the modifier changes and records the click-depth cases.

[Follow rounded frame corners on hover](../evidence/0203.md#follow-rounded-frame-corners-on-hover) uses a separate drawing path while preserving rectangular frame hits.

[Select the leading painted frame](../evidence/0203.md#select-the-leading-painted-frame) allows Command on padding while keeping plain presses available for marquee selection.

[Replay navigation on a reflected selection](../evidence/0203.md#replay-navigation-on-a-reflected-selection) checks fit, selection and label placement at every pause.

[Advance nested clicks during a pending AppKit pan](../evidence/0203.md#advance-nested-clicks-during-a-pending-appkit-pan) retains the pending level for a third press during a camera reply.

[Replay reflected navigation on AppKit](../evidence/0203.md#replay-reflected-navigation-on-appkit) checks the selected Ink ID and camera at ten pauses.

[Check marquee bounds in a reflected section](../evidence/0203.md#check-marquee-bounds-in-a-reflected-section) checks enclosure of the section and intersection of a nested child.

[Refresh deep hover after a click or zoom](../evidence/0203.md#refresh-deep-hover-after-a-click-or-zoom) retains the stationary pointer when selection or zoom changes.

[Release replaced layer bitmaps](../evidence/0203.md#release-replaced-layer-bitmaps) keeps live images constant during a same-ID repaint.

[Check touch capture across Home on a reflected layer](../evidence/0203.md#check-touch-capture-across-home-on-a-reflected-layer) checks the selected ID and the restored camera after cancellation.

[Cancel a touch move before lift](../evidence/0203.md#cancel-a-touch-move-before-lift) checks pixels, selection and history after late touch events.

[Navigate after a cancelled split touch move](../evidence/0203.md#navigate-after-a-cancelled-split-touch-move) keeps the next pinch independent of the cancelled move.

[Refresh hover after gestures and queued clicks](../evidence/0203.md#refresh-hover-after-gestures-and-queued-clicks) drops a stale press point and checks Command after a pinch or a pending drill.

[Hit saved circle outlines inside clear frames](../evidence/0203.md#hit-saved-circle-outlines-inside-clear-frames) keeps an imported cubic outline distinct from a generated circle.

[Preserve modifier hover after one pixel of drift](../evidence/0203.md#preserve-modifier-hover-after-one-pixel-of-drift) rechecks the current point after movement with a held button.

[Pan beyond the web canvas](../evidence/0203.md#pan-beyond-the-web-canvas) checks middle button capture across the inspector edge and release.

[Refresh a rectangle after a graph fill change](../evidence/0203.md#refresh-a-rectangle-after-a-graph-fill-change) replaces one cached grid image on the next projection.

[Verify viewport input and camera settlement](../evidence/0203.md#verify-viewport-input-and-camera-settlement) covers the combined suites and the remaining host limits.

LLP 0204 owns the auto-layout frame translation case in the click-depth suite. The viewport suite checks the padding hit and selected ID. Movement of the frame and its children remains unmeasured.
