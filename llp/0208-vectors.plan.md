# LLP 0208: Edit paths and vector networks

**Type:** Plan
**Status:** Active
**Governs:** `engine/vector.mjs`, `tools/vector.py`, `tools/vector/suite.mjs`
**Source:** `packages/scene-graph/src/vector-network.ts`, `packages/core/src/editor/vector`, `packages/core/src/editor/line-ends.ts`, `packages/core/src/editor/structure/boolean.ts`, `packages/core/src/vector`, `packages/core/src/io/formats/svg`, `packages/vue/src/canvas/vector-input`, `packages/vue/src/controls/stroke/endpoints.ts`, `tests/e2e/canvas/arrow-caps-visual.spec.ts`, `tests/e2e/vectorize`
**Related:** LLP 0204, LLP 0205

## Properties

| Id | Statement | Check | Status |
|---|---|---|---|
| `0208/vectors` | Path topology, handles, end caps and rendered output survive edit, undo and round-trip. (Step 3) | — | unmeasured |

## Implementation

1. Done: implement framework-neutral vector and path editing controller in `engine/vector.mjs` covering pen and pencil state transitions, mid-handle cancel without dangling points, resume, close, split, smooth/corner toggle, join, break, align, point selection, tangent constraints, per-vertex corner radius, holes and per-region fills, open-path reversal, editable line and path end caps with swapping and in-place `LINE`→`VECTOR` promotion, line-end dragging, and stroke expansion (`outlineStroke`). Verified in `tools/vector.py` / `tools/vector/suite.mjs` with FIG/SVG round-trip, CanvasKit pixel parity, and a negative control (`evidence/0208.md`).
2. Done: the vector controller exposes Core's union, subtract, intersect, exclude and flatten commands. Verified editable Boolean operands in stack order, paint attribution, nested subtraction with a rotated and flipped cutter, flattening to per-region paints without losing a pending node edit, undo and redo, and FIG and SVG exchange. The pinned source has no separate Simplify command beyond freehand simplification on pencil commit. Image vectorization takes a caller's `vectorize(pngBytes)` function, so providers and credentials stay outside the controller, and replaces the image with a frame of editable vectors in one undo step. Unlike the pinned action it keeps a flipped layer's artwork in place and writes fill geometry for even-odd paths, so SVG export keeps their holes (`evidence/0208.md`).

## Verification

3. Draw an open curve, swap unequal caps, reverse and close a path. Exercise a nested subtraction and vectorized alpha edge. Compare vertices, segment adjacency, fill regions, hit tests, undo and pixels after FIG and SVG exchange. Cancel mid-handle without a dangling point. The vector suite now verifies the Step 1 SVG hole topology and hits, the shortened curve and separate cap shapes, and bounded edge drift. It also verifies all nine Flatten SVG hit samples and overlapping paints in draw order. `exportVectorSVG` and `importVectorSVG` keep full path precision for Boolean outlines and vector fills without changing image vectorization, and the straight-edged Boolean and Flatten fixtures now exchange with zero pixel differences. The FIG and image-vectorization checks still pass. The six earlier negative controls and a seventh, which puts either half of the SVG exchange back on Core's rounding path, exit 1.

   Step 7 bounds edge drift for ellipse subtraction. Out of 19,200 pixels per comparison, the 0° case differs by 215 before SVG, 215 after round-trip, and 0 between Flatten and the SVG reimport. At 30° the counts are 244, 241, and 11 respectively; the 11 pixels have a maximum channel delta of 2 because Core rounds the rotation pivot. Flatten approximates Skia's weighted conics with cubics before SVG serialization. Moving the cutter in the negative control changes 433 round-trip pixels and fails the gate.

8. Done: route workspace document intents for pen, pencil, Boolean operations, Flatten, endpoint caps, open path reversal and vertex radii through the vector controller. The workspace worker renders the edits and writes them back to FIG; the vector suite checks session refusals, history and journal replay.

9. Done for web: Pen and Pencil canvas gestures preview locally and submit one vector intent on commit. The web Edit menu and command palette expose the drawing tools, Boolean operations, Flatten, endpoint swapping and open-path reversal. The workspace command dispatcher also accepts setting an endpoint cap and a vertex radius; those two operations do not have inspector controls yet.

10. Done for native macOS: `Workspace.swift` emits localized `vectorLabels` and routes `pen`, `pencil`, `booleanUnion`, `booleanSubtract`, `booleanIntersect`, `booleanExclude`, `flatten`, `swapStrokeEndpoints`, and `reverseOpenPath` to `Board`. `Board.swift` handles `P` / `Shift+P` tool activation, local AppKit Pen and Pencil draft previews (cubic tangent handles, rubber-band cursor guide, Shift-constrained straight preview), Escape/stale-context cancellation, Enter open-path commit, near-first-anchor closed-path commit, and one-intent-per-gesture submission with undo/redo. Verified in background macOS probes (`tools/native.py --vectors`) with visual captures and a negative control (`--negative-control`).

11. The web and native macOS Design inspectors expose start and end caps and Swap for simple open paths, a shared cap for branched open selections, and a radius for each vertex of a single editable vector. Both hosts use the same session projection and undoable intents.

12. Repaired the inherited `shiftResize` FIG picker locator in `tools/file/web.mjs`. Fixed `setAllStrokeEndpoints` in `engine/vector.mjs` to promote plain `LINE` nodes in place when changing their cap in mixed selections. Verified the shared cap control, mixed display, edits, and undo/redo through the Chromium, WebKit, and native macOS Design inspectors.

13. Done: replay the workflow through the pinned actions and the port's session and controller with `tools/vector.py --replay`. All 40 structure, hit sample and pixel comparisons match, including FIG and SVG exchange. Also repaired two ambiguous locators in `tools/file/web.mjs` that stopped web authoring.

14. Done: SVG paste (`image/svg+xml` / `public.svg-image`) and `.svg` file drop place editable vector layer trees in one undoable transaction on both web and native macOS (`engine/fig-transfer.mjs`, `engine/fig-document.mjs`, `engine/session.mjs`, `engine/vector.mjs`, `tools/file.py`, `app/modules/workspace/macos/Engine.swift`). Both hosts package `html-engine.wasm`, expose imported groups and nested editable vectors for selection and vertex editing, and refuse empty or invalid SVG without mutating the document.

15. Done: the macOS Design inspector exports one selected layer to a new SVG file through the shared exporter without changing the document's saved checkpoint. The background native witness checks the exported path and paint, cancellation, and refusal to overwrite an existing file.

16. Done: replay the five Verification 3 exchange fixtures through Chromium, WebKit and background native macOS with `tools/vector.py --host-replay`. Reopen each host's own FIG copy and reimport its own Design inspector SVG export. All 30 comparisons match the pinned reference.

17. Enable Union, Subtract, Intersect and Exclude on sibling layers inside an unlocked plain frame. Core wraps the operands in frame coordinates and preserves stacking order, with one undo step. Operands in different parents are refused. See Proof for the check results.

18. Done on Chromium, WebKit, and macOS: close an existing open path in place. Enter path editing with Enter or a double-click, arm Pen, click either endpoint, and press and release near the opposite endpoint. See Proof for the engine comparison, negative control, and host checks.

19. Done on Chromium, WebKit, and macOS with a registered provider: right-click an eligible image and choose **Convert to vector**. The host sends prepared PNG bytes to the provider and applies the returned SVG as editable vectors in one undo step. Providers, credentials, and network requests stay outside the engine. See Proof for negative controls, host witnesses, and captures.

20. Done on Linux browsers: Chromium and WebKit pass vector authoring and FIG/SVG exchange. Host replay runs the native macOS witness only on macOS. Linux GTK still has no workspace provider (LLP 0500); the browser results do not qualify native Linux.

    Next: run the Windows vector host witnesses and qualify native Linux and Windows when the workspace providers are available. `0208/vectors` remains `unmeasured`.

## Proof

- Step 1 verification, negative control, and visual/log results: [evidence/0208.md](../evidence/0208.md).
- [Step 2 Boolean operations](../evidence/0208.md#step-2-boolean-operations): failing-before and passing-after runs, negative control, and FIG/SVG results.
- [Step 2 Flatten](../evidence/0208.md#step-2-flatten): failing-before and passing-after runs, negative control, region hit tests and FIG/SVG results.
- [Step 2 image vectorization](../evidence/0208.md#step-2-image-vectorization): failing-before and passing-after runs, negative control, alpha edge, placement and FIG/SVG results.
- [Step 3 SVG verification](../evidence/0208.md#step-3-svg-verification): topology, hit tests, full-frame edge drift, captures and negative controls.
- [Step 3 precise SVG exchange](../evidence/0208.md#step-3-precise-svg-exchange): failing-before and passing-after runs, negative controls, captures and curved-outline limit.
- [Step 7 curved Boolean SVG exchange](../evidence/0208.md#step-7-curved-boolean-svg-exchange): per-fixture limits, isolation of conic conversion and pivot rounding, negative control and capture.
- [Step 8 workspace vector intents](../evidence/0208.md#step-8-workspace-vector-intents): failing-before, session and worker checks, FIG pixels, negative control and capture.
- [Step 9 web workspace vectors](../evidence/0208.md#step-9-web-workspace-vectors): browser authoring, cancellation, command dispatch, undo and preview capture.
- [Step 10 native macOS workspace vectors](../evidence/0208.md#step-10-native-macos-workspace-vectors): background AppKit authoring, cancellation, command palette dispatch, negative control and captures.
- [Step 11 vector inspector controls](../evidence/0208.md#step-11-vector-inspector-controls): requirements, verification and host limits.
- [Step 12 branched and mixed vector inspector](../evidence/0208.md#step-12-branched-and-mixed-vector-inspector): failing-before runs, negative controls, host checks and captures.
- [Step 13 reference workflow replay](../evidence/0208.md#step-13-reference-workflow-replay): differential comparison, negative control, SVG drift, capture and remaining host gaps.
- [Step 14 host SVG placement](../evidence/0208.md#step-14-host-svg-placement): failing-before runs, negative control, web and macOS SVG paste/drop checks, captures and remaining host gaps.
- [Step 15 macOS SVG export](../evidence/0208.md#step-15-macos-svg-export): failing-before, passing-after, negative control and native capture.
- [Step 16 host FIG and SVG replay](../evidence/0208.md#step-16-host-fig-and-svg-replay): host-written artifacts, SVG drift, negative control and visual proof.
- [Step 17 frame sibling Boolean operations](../evidence/0208.md#step-17-frame-sibling-boolean-operations): local placement, stacking, history, mixed-parent refusal and host checks.
- [Step 18 close an existing open path](../evidence/0208.md#step-18-close-an-existing-open-path): reference comparison, negative control, and web and macOS gesture checks.
- [Step 19 image vectorization](../evidence/0208.md#step-19-image-vectorization-engine-and-document-transport): workspace intent, negative control, replay, and Chromium worker check.
- [Step 19 workspace action](../evidence/0208.md#step-19-image-vectorization-workspace-action): Chromium, WebKit, and macOS witnesses, including nested Layers and transformed canvas hits.
- [Step 20 Linux verification](../evidence/0208.md#step-20-linux-verification): browser authoring, FIG/SVG replay, negative controls, and the native desktop limitation.
