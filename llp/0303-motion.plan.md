# LLP 0303: Preview interactions, motion and presentations

**Type:** Plan
**Status:** Active
**Source:** `packages/scene-graph/src/behaviours`, `packages/scene-graph/src/motion`, `packages/core/src/present`, `src/views/PresenterView.vue`, `tests/e2e/components/behaviours.spec.ts`, `tests/e2e/motion`, `tests/e2e/slides`
**Related:** LLP 0301, LLP 0205
**Governs:** `engine/motion.mjs`, `tools/session/motion.mjs`

## Properties

| Id | Statement | Check | Status |
|---|---|---|---|
| `0303/motion` | A fixed playback clock produces the same state, sampled frames and slide order across preview and presentation. (Step 3) | — | unmeasured |

## Implementation

1. Implement in-place interactive states, triggers, overlay/dialog/popover handling and transitions. Keep preview state out of persisted edits. Add keyframes, easing, presets, timelines, scrubbing, builds and Lottie playback.
2. Implement DECK creation and editing, grid, filmstrip, reorder, skipped slides, size, notes, presentation, speaker window and keyboard routes. Persist authored tracks and slide settings independently of current playback.

## Progress
Step 1 is partly done. A session view's `sampleMotion(frameId, time)` reads a top-level frame on its page at a fixed time, using Core's track evaluation and motion layout. It returns the time, the duration and each animated or moved layer. As with Core's timeline playhead, time is held to the timeline and never loops; the presentation player loops its own elapsed clock. The call changes no document, history or id state. It refuses a frame whose animated layout would estimate auto-resizing text without a text measurer. No workspace host calls it yet.

Next open step: draw a sample in the web workspace behind a host message and a scrub control, with a text measurer, leaving saved layers unchanged. Playback (autoplay and loop), easing variations, presets and trim coverage, interactive states, overlays, transitions, builds and Lottie remain open.

## Verification

3. Seek a fixed clock to start, midpoint and end. Compare transforms, alpha, active overlay, slide number and sampled pixels. Interrupt a transition, switch tabs, close the presenter and reload a DECK. Ensure no playback mutation dirties the document.

## Proof
- [Step 1: fixed-clock timeline seek](../evidence/0303.md)
