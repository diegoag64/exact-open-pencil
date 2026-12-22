# LLP 0207: Match auto layout, constraints and grid

**Type:** Plan
**Status:** Planned
**Source:** `packages/taffy/release.json`, `packages/core/src/layout`, `packages/scene-graph/src/constraints.ts`, `packages/core/tests/layout`, `tests/e2e/editor/auto-layout`
**Related:** LLP 0204, LLP 0206

## Properties

| Id | Statement | Check | Status |
|---|---|---|---|
| `0207/layout` | Each layout turn gives source-equivalent bounds and resolves measured text without feedback loops. (Step 3) | — | unmeasured |

## Implementation

1. Bind the pinned batched Taffy implementation behind a layout interface. Keep Exact shell layout separate. Connect dirty roots, constraints, nested flex, wrapping, grid tracks, absolute children, min/max and hug/fill/fixed sizing.
2. Wire inspector and canvas spacing controls, padding, alignment, auto-layout creation/removal, reordering and text remeasurement. Preserve layout-affecting undo transactions. Compare any native alternative against the pinned fork.

## Verification

3. Resize a wrapped card, edit a nested grid label and change a variable-backed gap. Compare every affected box and the settled frame after undo, reflow and reload. Detect repeated invalidation on an unchanged tree and measure work on unrelated siblings.
