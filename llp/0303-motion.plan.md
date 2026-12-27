# LLP 0303: Preview interactions, motion and presentations

**Type:** Plan
**Status:** Active
**Source:** `packages/scene-graph/src/behaviours`, `packages/scene-graph/src/motion`, `packages/core/src/present`, `src/views/PresenterView.vue`, `tests/e2e/components/behaviours.spec.ts`, `tests/e2e/motion`, `tests/e2e/slides`
**Related:** LLP 0301, LLP 0205
**Governs:** `engine/motion.mjs`, `engine/fig-document.mjs`, `app/modules/workspace/web/index.mjs`, `app/modules/workspace/web/locale.mjs`, `tools/session/motion.mjs`, `tools/file.py`, `tools/file/motion-fixture.mjs`, `tools/file/motion.mjs`

## Properties

| Id | Statement | Check | Status |
|---|---|---|---|
| `0303/motion` | A fixed playback clock produces the same state, sampled frames and slide order across preview and presentation. (Step 3) | — | unmeasured |

## Implementation

1. Implement in-place interactive states, triggers, overlay/dialog/popover handling and transitions. Keep preview state out of persisted edits. Add keyframes, easing, presets, timelines, scrubbing, builds and Lottie playback.
2. Implement DECK creation and editing, grid, filmstrip, reorder, skipped slides, size, notes, presentation, speaker window and keyboard routes. Persist authored tracks and slide settings independently of current playback.

## Progress
Step 1 added the read-only session seek, `sampleMotion(frameId, time)`. It samples a top-level frame using Core's track evaluator and motion layout, clamps the clock without looping, and refuses layout-dependent text samples without a measurer.

Step 2 added a scrub control for a selected top-level frame with motion. The FIG worker samples with the renderer's text measurer and draws transient pixels instead of changing document layers. The Chromium probe checks three clocks and compares saved layers before and after.

Step 3 adds fixed-clock playback to the same web preview, using the frame's autoplay and loop settings without writing document state. Play and Pause share the scrub playhead, and scrubbing stops playback.

Next open step: finish the Step 3 browser proof using the pinned SDK, Bun and Playwright on macOS. The timing logic passed a controlled clock probe; the browser and session checks could not start on the verification VM. Easing variations, presets and trim coverage, interactive states, overlays, transitions, builds, Lottie and DECK remain open.

## Verification

3. Seek a fixed clock to start, midpoint and end. Compare transforms, alpha, active overlay, slide number and sampled pixels. Interrupt a transition, switch tabs, close the presenter and reload a DECK. Ensure no playback mutation dirties the document.

## Proof
- [Step 1: fixed-clock timeline seek](../evidence/0303.md)
- [Step 2: web workspace timeline scrub](../evidence/0303.md#step-2-web-workspace-timeline-scrub)
- [Step 3: fixed-clock web playback](../evidence/0303.md#step-3-fixed-clock-web-playback)
