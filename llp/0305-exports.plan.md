# LLP 0305: Export assets, documents, slides and code

**Type:** Plan
**Status:** Planned
**Source:** `packages/core/src/io/targets.ts`, `packages/core/src/io/code.ts`, `packages/design-jsx/src`, `packages/dom-css/src`, `packages/emit/src`, `packages/core/tests/io/export-formats.test.ts`, `tests/e2e/export`, `tests/e2e/code`
**Related:** LLP 0302, LLP 0303, LLP 0304

## Properties

| Id | Statement | Check | Status |
|---|---|---|---|
| `0305/exports` | Every advertised format and target pair produces a consumable artifact with source-equivalent content. (Step 3) | — | unmeasured |

## Implementation

1. Drive export settings and warnings from the adapter matrix. Cover document, page, selection and node, scale, quality, transparency, profile conversion, filenames and multi-asset packaging. Preserve saved text, bounds, masks and clipping.
2. Include PNG, JPEG, WebP, SVG, PDF, PPTX, HTML decks, Lottie and dotLottie, JSX, Tailwind JSX, HTML and Vue/React exports with motion. Test the spec, native and interchange adapters from earlier plans too. Keep user strings inert.

## Verification

3. Decode images, parse vector and PDF output, inspect slide order and media relationships and compile generated projects. Compare renders and text. Reject empty and cross-page selections as the source does. Cancel mid-export and verify cleanup. Fail when a new adapter lacks a case.
