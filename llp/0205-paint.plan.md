# LLP 0205: Render paints, compositing and overlays faithfully

**Type:** Plan
**Status:** Planned
**Source:** `packages/core/src/canvas/renderer/pipeline.ts`, `packages/core/src/canvas/renderer/tiles`, `packages/core/src/canvas/sksl`, `packages/core/src/editor/color-space`, `packages/core/tests/canvas`, `tests/e2e/canvas/color-space.webkit.spec.ts`, `tests/fixtures/figma-oracles`
**Related:** LLP 0203

## Properties

| Id | Statement | Check | Status |
|---|---|---|---|
| `0205/paint` | Settled frames and exports preserve compositing and color while stale tiles and editing overlays stay out of output. (Step 3) | — | unmeasured |

## Implementation

1. Bring up resource management, ordered drawing, clipping, transforms, rounded corners, outlines, side strokes, dashes and image sampling. Separate scene, overlay and export passes. Implement tile, chunk and transient preview invalidation.
2. Cover blend groups, masks, opacity, gradients and mesh, patterns, noise, adjustments, shadows, glass, progressive blur, texture, dither, custom paints, runtime shaders and video posters. Preserve document color space through compositing and convert only at required outputs.

## Verification

3. Compare the visual suites at 1× and 2×, zoom boundaries, sRGB and Display P3. Force a late tile after page switch and a font or image arriving mid-pan. Check pixels, no handles in export, no missing tiles at settlement and no leaking GPU resources.
