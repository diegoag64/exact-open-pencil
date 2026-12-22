# LLP 0208: Edit paths and vector networks

**Type:** Plan
**Status:** Planned
**Source:** `packages/scene-graph/src/vector-network.ts`, `packages/core/src/editor/vector`, `packages/core/src/editor/line-ends.ts`, `packages/core/src/vector`, `packages/vue/src/canvas/vector-input`, `tests/e2e/canvas/arrow-caps-visual.spec.ts`, `tests/e2e/vectorize`
**Related:** LLP 0204, LLP 0205

## Properties

| Id | Statement | Check | Status |
|---|---|---|---|
| `0208/vectors` | Path topology, handles, end caps and rendered output survive edit, undo and round-trip. (Step 3) | — | unmeasured |

## Implementation

1. Implement pen and pencil state transitions, resume, close, split, smooth, join, point selection, tangent constraints, holes and region fills. Add editable line and path caps, swapping, per-corner controls and stroke expansion.
2. Port boolean operations, flatten, simplify and image vectorization where exposed. Preserve editable operands, transform orientation, winding and paint attribution. Include SVG path interchange.

## Verification

3. Draw an open curve, swap unequal caps, reverse and close a path. Exercise a nested subtraction and vectorized alpha edge. Compare vertices, segment adjacency, fill regions, hit tests, undo and pixels after FIG and SVG exchange. Cancel mid-handle without a dangling point.
