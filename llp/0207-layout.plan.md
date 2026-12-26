# LLP 0207: Match auto layout, constraints and grid

**Type:** Plan
**Status:** Active
**Source:** `packages/taffy/release.json`, `packages/core/src/layout`, `packages/scene-graph/src/constraints.ts`, `packages/core/tests/layout`, `tests/e2e/editor/auto-layout`
**Related:** LLP 0204, LLP 0206
**Governs:** `engine/layout.mjs`, `tools/layout.py`, `tools/layout`

## Properties

| Id | Statement | Check | Status |
|---|---|---|---|
| `0207/layout` | Each layout turn gives source-equivalent bounds and resolves measured text without feedback loops. (Step 3) | — | unmeasured |

## Implementation

1. Bind the pinned batched Taffy implementation behind a layout interface. Keep Exact shell layout separate. Connect dirty roots, constraints, nested flex, wrapping, grid tracks, absolute children, min/max and hug/fill/fixed sizing.
2. Wire inspector and canvas spacing controls, padding, alignment, auto-layout creation/removal, reordering and text remeasurement. Preserve layout-affecting undo transactions. Compare any native alternative against the pinned fork.

Step 2 is in progress. The document session takes a `layout` intent for a top-level frame, component, component set or instance: add or remove auto layout, one padding side, the flex gap or a grid gap. Each is one Core undo step, and a variable-backed value detaches inside that step.

**Next:** Alignment and sizing intents through the same transaction, compared with a direct Core editor. Still open in Step 2: nested layers, paired padding, wrap and counter-axis gap, grid tracks, reordering, live preview while scrubbing, the `.fig` worker path, inspector and canvas controls, and text remeasurement with loaded fonts.

## Verification

3. Resize a wrapped card, edit a nested grid label and change a variable-backed gap. Compare every affected box and the settled frame after undo, reflow and reload. Detect repeated invalidation on an unchanged tree and measure work on unrelated siblings.

## Proof

[Step 1 evidence](../evidence/0207.md) records the pinned checks, failing baseline, negative controls and visual. [Step 2 transaction evidence](../evidence/0207.md#step-2-layout-transaction-and-undo) covers the session intent and undo. Step 3 remains unmeasured.
