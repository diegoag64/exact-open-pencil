# LLP 0208: Edit paths and vector networks

**Type:** Plan
**Status:** Active
**Governs:** `engine/vector.mjs`, `tools/vector.py`, `tools/vector/suite.mjs`
**Source:** `packages/scene-graph/src/vector-network.ts`, `packages/core/src/editor/vector`, `packages/core/src/editor/line-ends.ts`, `packages/core/src/vector`, `packages/vue/src/canvas/vector-input`, `packages/vue/src/controls/stroke/endpoints.ts`, `tests/e2e/canvas/arrow-caps-visual.spec.ts`, `tests/e2e/vectorize`
**Related:** LLP 0204, LLP 0205

## Properties

| Id | Statement | Check | Status |
|---|---|---|---|
| `0208/vectors` | Path topology, handles, end caps and rendered output survive edit, undo and round-trip. (Step 3) | — | unmeasured |

## Implementation

1. Done: implement framework-neutral vector and path editing controller in `engine/vector.mjs` covering pen and pencil state transitions, mid-handle cancel without dangling points, resume, close, split, smooth/corner toggle, join, break, align, point selection, tangent constraints, per-vertex corner radius, holes and per-region fills, open-path reversal, editable line and path end caps with swapping and in-place `LINE`→`VECTOR` promotion, line-end dragging, and stroke expansion (`outlineStroke`). Verified in `tools/vector.py` / `tools/vector/suite.mjs` with FIG/SVG round-trip, CanvasKit pixel parity, and a negative control (`evidence/0208.md`).
2. Next: port boolean operations, flatten, simplify and image vectorization where exposed. Preserve editable operands, transform orientation, winding and paint attribution. Include SVG path interchange.

## Verification

3. Draw an open curve, swap unequal caps, reverse and close a path. Exercise a nested subtraction and vectorized alpha edge. Compare vertices, segment adjacency, fill regions, hit tests, undo and pixels after FIG and SVG exchange. Cancel mid-handle without a dangling point. Step 1 checks cover open curves, swapped unequal caps, reversal, closing, holes/region fills, stroke expansion, mid-handle cancel, undo, and FIG/SVG pixel round-trip; nested subtraction and vectorized alpha edge remain for Step 2/3.

## Proof

- Step 1 verification, negative control, and visual/log results: [evidence/0208.md](../evidence/0208.md).
