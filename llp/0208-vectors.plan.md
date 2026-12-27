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

3. Draw an open curve, swap unequal caps, reverse and close a path. Exercise a nested subtraction and vectorized alpha edge. Compare vertices, segment adjacency, fill regions, hit tests, undo and pixels after FIG and SVG exchange. Cancel mid-handle without a dangling point. The vector suite now verifies the Step 1 SVG hole topology and hits, the shortened curve and separate cap shapes, and bounded edge drift. It also verifies all nine Flatten SVG hit samples and overlapping paints in draw order, plus bounded full-frame edge drift for both Boolean and Flatten SVG exchange. The FIG and image-vectorization checks still pass. The six negative controls catch the FIG cap swap, lost Step 1 SVG hole, changed Boolean operation, and changed Flatten FIG, Flatten SVG and vectorized FIG paints. Exact Boolean and Flatten SVG parity is still open: Core rounds path coordinates to hundredths both when exporting and when converting SVG paths back to vectors. Next: verify a precision-preserving exchange path for those results without changing image vectorization's rounding behavior, then require zero pixel differences for `0208/vectors`.

## Proof

- Step 1 verification, negative control, and visual/log results: [evidence/0208.md](../evidence/0208.md).
- [Step 2 Boolean operations](../evidence/0208.md#step-2-boolean-operations): failing-before and passing-after runs, negative control, and FIG/SVG results.
- [Step 2 Flatten](../evidence/0208.md#step-2-flatten): failing-before and passing-after runs, negative control, region hit tests and FIG/SVG results.
- [Step 2 image vectorization](../evidence/0208.md#step-2-image-vectorization): failing-before and passing-after runs, negative control, alpha edge, placement and FIG/SVG results.
- [Step 3 SVG verification](../evidence/0208.md#step-3-svg-verification): topology, hit tests, full-frame edge drift, captures and negative controls.
