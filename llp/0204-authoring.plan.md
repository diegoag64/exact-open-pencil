# LLP 0204: Create and transform layers through every control

**Type:** Plan
**Status:** Planned
**Governs:** `app/modules/workspace/macos/Board.swift`, `app/modules/workspace/macos/Engine.swift`, `tools/native.py`, `tools/native/Witness.swift`, `tools/file/geometry.mjs`, `tools/parity/ledger.json`, `evidence/0204.md`
**Source:** `tests/e2e/canvas/top-level-frame-click.spec.ts`, `tests/helpers/canvas/click-depth/scene.ts`, `packages/core/src/editor/tool-registry.ts`, `packages/core/src/editor/structure`, `packages/core/src/editor/handles`, `packages/vue/src/primitives/LayerTree/useLayerDrag.ts`, `packages/vue/src/shared/input/resize/rect.ts`, `packages/vue/tests/shared/input/resize/aspect-ratio.test.ts`, `packages/vue/src/shared/input/duplicate-drag.ts`, `packages/vue/src/shared/input/move/drag.ts`, `packages/vue/tests/shared/input/select/shift.test.ts`, `src/components/LayerTree`, `src/components/properties`, `tests/e2e/layers`, `tests/e2e/editor`, `tests/e2e/design`
**Related:** LLP 0201, LLP 0203

## Properties

| Id | Statement | Check | Status |
|---|---|---|---|
| `0204/authoring` | Equivalent edits from canvas, tree and properties produce identical geometry, order and history. (Step 3) | — | unmeasured |
| `0204/card-gap` | Drag Auto card by its padding in AppKit. Both children move with it, the card stays selected through undo and redo, and the move survives FIG reopen. The plain gap stays background. (Step 24) | `python3 tools/native.py --nested-placement` | holds |
| `0204/parent-reversal` | Reverse Grid and Cell through AppKit Layers. Preserve world bounds and Cell selection through two undos and redos. Reject cycles without a delta and retain the reversed tree on FIG reopen. (Step 25) | `python3 tools/native.py --nested-placement` | holds |
| `0204/shift-resize` | Resize an unlocked rectangle in AppKit. Shift changes the held preview, Escape preserves history, and a committed edge resize survives undo, redo and FIG reopen without a ratio lock. (Step 26) | `python3 tools/native.py --shift-resize` | holds |
| `0204/alt-duplicate` | Option-drag an unlocked rectangle in AppKit. Toggle Option during preview, cancel without editing or commit one selected copy above its siblings. Undo, redo and FIG reopen preserve the expected order and bounds. (Step 27) | `python3 tools/native.py --alt-duplicate` | holds |

## Implementation

1. Build pages, searchable virtualized layer tree, visibility, lock, rename, reorder and grouping. Add frames, sections, basic shapes, lines and presets. Route tool shortcuts by mode. Provide a selection summary and mixed inspector values.
2. Replay `viewport.depth.move` from `tests/e2e/canvas/top-level-frame-click.spec.ts`. Drag the auto-layout gap by (60, 40) and verify the frame moves to (160, 140) with its children and stays selected. Port move, rotate, resize, scale, align, distribute, constrain, snap, measure, duplicate, nudge, reparent and multi-edit previews. Preserve world transforms and support read-only and partially editable selections. Include search/replace and layer statuses.

## Verification

3. Replay a nested frame move, parent reversal, Shift resize, Alt duplicate, repeated nudge, section collapse, a mixed selection numeric edit and equivalent multi-layer placement. Compare bounds, tree order, snap lines, selection and undo depth. Reject a cycle and locked edit without a delta.

## Proof

[Rectangle drawing and position edits](../evidence/0204.md) covers one Step 1 slice: draw a top-level rectangle on a local page and compare its position after a canvas move and an axis-only Properties edit. Web Layers can reselect it without a history entry.

[Ellipse drawing](../evidence/0204.md#draw-an-ellipse) adds another Step 1 slice: draw a top-level ellipse with O and constrain it to a circle with Shift. The session and both web browser probes pass.

[Directed line drawing](../evidence/0204.md#draw-a-directed-line) covers L, pixel-snapped input, 45° Shift snapping, segment hit testing and one-step undo on the web.

[Top-level Frame drawing](../evidence/0204.md#draw-a-top-level-frame) covers F, stationary Shift constraint, selection, Layers reselection, canvas movement and one-step creation undo on the web.

[Top-level Section drawing](../evidence/0204.md#draw-a-top-level-section) covers Shift+S, plain-S non-arming, light-theme section defaults, stationary Shift constraint, selection, Layers reselection, canvas movement and one-step creation undo on the web.

[Top-level Polygon drawing](../evidence/0204.md#draw-a-top-level-polygon) covers toolbar and Edit menu activation, triangle defaults and hit testing, stationary Shift constraint, selection, Layers reselection, canvas movement and FIG reopen on the web.

**Step 8:** [Top-level Star drawing](../evidence/0204.md#draw-a-top-level-star) adds the five-point Star to the toolbar and Edit menu. Both browsers passed authoring and FIG reopen, and the scoped background macOS witness passed Star creation and concave hit testing.

**Step 9:** [Rectangle drawing inside a frame](../evidence/0204.md#draw-a-rectangle-inside-a-frame) keeps the frame chosen at pointer-down, even when release crosses its edge. The session, both web browsers and the scoped background macOS witness verified parent-local coordinates and parentage. Both browsers reopened the saved FIG. Nested moves remain out of scope.

**Step 10:** [Moving a top-level auto-layout frame](../evidence/0204.md#move-a-top-level-auto-layout-frame) matches `viewport.depth.move` in scoped Chromium and WebKit runs. The frame remains selected, its children retain their local positions, and undo, redo and FIG reopen preserve the expected geometry. Plain-frame gaps still behave as background.

[Square constraint and pixel snapping](../evidence/0204.md#constrain-and-snap-rectangle-drawing) covers another Step 2 slice.

**Step 11:** [Moving a nested frame](../evidence/0204.md#move-a-nested-frame) passed in the session suite and scoped Chromium and WebKit replays. The frame moves within its parent without changing sibling order or child-local geometry. Escape and an ineligible hit leave no edit; undo, redo and FIG reopen preserve the expected geometry. Exact's macOS checks and signed development build passed, but native pointer behavior was not replayed.

**Step 12:** [Parent reversal](../evidence/0204.md#reverse-parent-frames) passed in the session suite and scoped Chromium and WebKit replays. Dragging layers in the indented web Layers tree reverses `Grid` and `Cell` inside `Board` while preserving world bounds, sibling order, selection, undo/redo and FIG reopen. Cycle attempts (before and after reversal), locked layers/targets, non-containers, invalid indices and Escape leave no delta. Exact's app contract, web, macOS and test checks passed; native macOS layer-tree reparenting was not implemented or replayed.

**Step 13:** [Shift resize](../evidence/0204.md#resize-with-shift) passed in the session suite and in Chromium and WebKit. Eight canvas handles preview free and constrained bounds, including Shift changes during a drag. Escape leaves the document unchanged; the committed resize takes one undo step and survives FIG reopen without setting an aspect-ratio lock. Step 26 covers AppKit.

**Step 14:** [Alt-drag duplicate](../evidence/0204.md#duplicate-with-alt-drag) passed in the session suite and in Chromium and WebKit. A single eligible top-level layer previews a copy that can snap to the stationary original. The committed copy retains its parent, stacks above the other siblings, becomes selected and takes one undo step. Duplicating a main component creates a linked instance. Plain drag still moves; Escape and a stationary Alt click create no copy. FIG Save Copy and reopen preserve both layers and their order.

**Step 15:** [Repeated nudge](../evidence/0204.md#nudge-with-arrow-keys) passed in the session suite and in Chromium and WebKit. Arrow moves eligible selected layers one unit and Shift+Arrow moves them ten. Presses received while the worker is busy are queued, and each run takes one undo step. A 300 ms pause starts a new run. Locked selections leave no edit. Undo, redo and FIG Save Copy and reopen preserve the expected bounds and layer order.

**Step 16:** [Section disclosure](../evidence/0204.md#disclose-section-layers) passed in Chromium and WebKit. Collapsing a populated Section hides its descendants in Layers without changing selection, revision, history or canvas pixels. Selecting a hidden descendant reveals its ancestors. An empty Section has no disclosure.

**Step 17:** [Mixed-selection X/Y edits](../evidence/0204.md#edit-mixed-selection-positions) passed in the session suite and scoped Chromium and WebKit replays. Enter and blur set an absolute panel coordinate on eligible unlocked layers in one undo step. Escape, invalid input and locked-only edits leave no document delta. Selection, layer order and FIG reopen preserve the expected result.

**Step 18:** [Equivalent multi-layer placement](../evidence/0204.md#compare-equivalent-multi-layer-placement) passed in the session suite and scoped Chromium and WebKit replays. A canvas drag with an object snap, a Layers selection followed by coalesced keyboard nudges, and a shared Properties Y edit settle at the same exact bounds and preserve selection and order. Each route takes one undo step; FIG Save Copy and reopen retain the settled bounds and order.

**Step 19:** [Equivalent nested sibling placement](../evidence/0204.md#compare-equivalent-placement-of-nested-siblings) passed in the session suite and Chromium and WebKit replays for rectangles in a plain frame. World-space canvas snapping, Layers selection and nudging, and parent-local Properties edits reach the same bounds, preserve sibling order and selection, and take one undo step. FIG reopen retains the settled bounds and order.

**Step 20:** [Placement under a rotated parent](../evidence/0204.md#compare-placement-under-a-transformed-parent) passed in the session suite and Chromium and WebKit replays for rectangles in the frames of a transformed section. A canvas drag maps its page delta into the parent's axes; Layers nudges along those axes and a Properties edit reach the same bounds, order, selection and one-step history. The session suite also covers flipped frames and a rotated section.

**Step 21:** [Live nested drag repaint](../evidence/0204.md#preview-nested-layer-pixels-during-a-drag) moved both selection outlines and pixels by the snapped page delta while the pointer was held. Chromium and WebKit verified plain and transformed parents, single- and multi-layer drags, and Escape without an edit. The release path still commits one undoable move.

**Step 22:** [Native nested placement](../evidence/0204.md#replay-nested-placement-in-appkit) passed in background AppKit for plain and quarter-turned parents. Canvas snapping, Layers selection plus repeated nudges and Properties Y reached the same sibling bounds, order and one-step history. The witness also checked held ink, Escape, invalid input, locked-only selection and FIG reopen.

**Step 23:** [Moving a nested frame in AppKit](../evidence/0204.md#move-a-nested-frame-in-appkit) replayed a drag from the frame fill and a drag starting over its child. The held raster moved both together while the document stayed at revision zero. Escape restored the original ink. Release, undo, redo and FIG reopen preserved the child's local (20, 20). The existing editor passed the replay.

**Step 24:** [Moving a top-level auto-layout frame in AppKit](../evidence/0204.md#move-a-top-level-auto-layout-frame-in-appkit) replayed Step 10 on the pinned card scene. The preview moved both children while revision stayed zero. Escape cancelled the move. Release committed one Move to (160, 140), and undo, redo and FIG reopen kept both local offsets. The plain gap stayed background. The existing editor passed the replay.

**Step 25:** [Reversing parent frames in AppKit](../evidence/0204.md#reverse-parent-frames-in-appkit) adds center drops for nested plain frames to the selection-only Layers rows. The background replay promoted Cell into Board and placed Grid before Label inside Cell. Two undos and redos preserved world bounds, raster order and Cell selection. Escape and cycle attempts left no delta. FIG reopen restored the reversed tree with fresh history. Inserting at index one failed the order check at the first drop.

The recheck rejected a drop into a second page frame and moved Cell while Label's X field had focus. Drops cover the leading plain frame tree up to two nested frame levels. Dropping a plain frame into grouped vector artwork hid rows with either clipping setting. AppKit now rejects both drops. In the other direction, only the clipped plain target accepted the artwork frame. All five rows stayed accessible and undo restored the original hierarchy. The background witness delivers mouse events directly to the hit-tested rows. Foreground routing remains unmeasured.

**Step 26:** [Shift resize in AppKit](../evidence/0204.md#resize-with-shift-in-appkit) replays Step 13. The original board failed the first handle check. Free and Shift corner drags reached widths 260 and 280. Disabling Shift failed the held preview check. Escape preserved the redo step. The edge resize reached (200, 125, 300, 150) in one edit and survived undo, redo and FIG reopen without a ratio lock. The witness checks an unlocked rectangle in the background. Foreground routing and stored locks remain unmeasured.

**Step 27:** [Option-drag in AppKit](../evidence/0204.md#duplicate-with-option-drag-in-appkit) replays Step 14. Option toggles the stationary source during a held drag. Escape and a stationary click preserved redo. Option+Shift appended a selected copy at (320, 150) in one Duplicate step. Undo, redo, FIG reopen and an independent Core read confirmed the expected geometry and order. The background witness covers a single unlocked rectangle.

Next, replay Step 15's repeated arrow nudge in background AppKit. Page-level rotated frames and rotated rectangle leaves remain read-only. The full authoring property remains unmeasured.

On macOS 26.6.2 arm64, the full `python3 tools/parity/scratch.py run python3 tools/file.py --viewport` stops in the existing `pageWorker` before the card replay on both Step 9 and Step 10: `Cannot read properties of undefined (reading 'slice')`. Next, inspect the reply to the cross-pane move and undo in that fixture before reading `panePages`.

The background macOS Polygon and Star witnesses previously passed in separate scoped disposable checkouts. The full `python3 tools/parity/scratch.py run python3 tools/native.py --authoring` build was previously killed by signal 9 compiling LocalWorkspace. On the Step 22 base it built and passed Rectangle, Ellipse, Line, Frame and Section, but the Polygon success marker was missing. Isolate Polygon and compare its completion time with the launcher wait before rerunning Star and nested creation.
