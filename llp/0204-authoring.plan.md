# LLP 0204: Create and transform layers through every control

**Type:** Plan
**Status:** Planned
**Source:** `tests/e2e/canvas/top-level-frame-click.spec.ts`, `packages/core/src/editor/tool-registry.ts`, `packages/core/src/editor/structure`, `packages/core/src/editor/handles`, `src/components/LayerTree`, `src/components/properties`, `tests/e2e/layers`, `tests/e2e/editor`, `tests/e2e/design`
**Related:** LLP 0201, LLP 0203

## Properties

| Id | Statement | Check | Status |
|---|---|---|---|
| `0204/authoring` | Equivalent edits from canvas, tree and properties produce identical geometry, order and history. (Step 3) | — | unmeasured |

## Implementation

1. Build pages, searchable virtualized layer tree, visibility, lock, rename, reorder and grouping. Add frames, sections, basic shapes, lines and presets. Route tool shortcuts by mode. Provide a selection summary and mixed inspector values.
2. Replay `viewport.depth.move` from `tests/e2e/canvas/top-level-frame-click.spec.ts`. Drag the auto-layout gap by (60, 40) and verify the frame moves to (160, 140) with its children and stays selected. Port move, rotate, resize, scale, align, distribute, constrain, snap, measure, duplicate, nudge, reparent and multi-edit previews. Preserve world transforms and support read-only and partially editable selections. Include search/replace and layer statuses.

## Verification

3. Replay a nested frame move, parent reversal, Shift resize, Alt duplicate, repeated nudge, section collapse and a mixed selection numeric edit. Compare bounds, tree order, snap lines, selection and undo depth. Reject a cycle and locked edit without a delta.
