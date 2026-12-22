# LLP 0303: Preview interactions, motion and presentations

**Type:** Plan
**Status:** Planned
**Source:** `packages/scene-graph/src/behaviours`, `packages/scene-graph/src/motion`, `packages/core/src/present`, `src/views/PresenterView.vue`, `tests/e2e/components/behaviours.spec.ts`, `tests/e2e/motion`, `tests/e2e/slides`
**Related:** LLP 0301, LLP 0205

## Properties

| Id | Statement | Check | Status |
|---|---|---|---|
| `0303/motion` | A fixed playback clock produces the same state, sampled frames and slide order across preview and presentation. (Step 3) | — | unmeasured |

## Implementation

1. Implement in-place interactive states, triggers, overlay/dialog/popover handling and transitions. Keep preview state out of persisted edits. Add keyframes, easing, presets, timelines, scrubbing, builds and Lottie playback.
2. Implement DECK creation and editing, grid, filmstrip, reorder, skipped slides, size, notes, presentation, speaker window and keyboard routes. Persist authored tracks and slide settings independently of current playback.

## Verification

3. Seek a fixed clock to start, midpoint and end. Compare transforms, alpha, active overlay, slide number and sampled pixels. Interrupt a transition, switch tabs, close the presenter and reload a DECK. Ensure no playback mutation dirties the document.
