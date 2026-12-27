# LLP 0305: Export assets, documents, slides and code

**Type:** Plan
**Status:** Active
**Source:** `packages/core/src/io/targets.ts`, `packages/core/src/io/code.ts`, `packages/design-jsx/src`, `packages/dom-css/src`, `packages/emit/src`, `packages/core/tests/io/export-formats.test.ts`, `tests/e2e/export`, `tests/e2e/code`
**Related:** LLP 0302, LLP 0303, LLP 0304
**Governs:** `engine/export.mjs`, `engine/archive.mjs`, `engine/session.mjs`, `engine/fig-document.mjs`, `engine/fig-worker.mjs`, `app/modules/workspace/web/index.mjs`, `app/modules/workspace/web/locale.mjs`, `app/modules/workspace/web/style.mjs`, `tools/export.py`, `tools/export/cancel.mjs`, `tools/export/code.mjs`, `tools/export/documents.mjs`, `tools/export/jsx.mjs`, `tools/export/lottie.mjs`, `tools/export/pdf.mjs`, `tools/export/pptx.mjs`, `tools/export/suite.mjs`, `tools/export/workspace.mjs`, `tools/session/suite.mjs`, `evidence/0305.md`, `evidence/0305-svg.png`, `evidence/0305-step2.png`, `evidence/0305-step3.png`, `evidence/0305-step4.png`, `evidence/0305-step5.png`, `evidence/0305-step6.png`, `evidence/0305-step7.png`, `evidence/0305-step8.png`, `evidence/0305-step9.png`, `evidence/0305-step10.png`, `evidence/0305-step11.png`, `evidence/0305-step12.png`

## Properties

| Id | Statement | Check | Status |
|---|---|---|---|
| `0305/exports` | Every advertised format and target pair produces a consumable artifact with source-equivalent content. (Step 8) | `python3 tools/parity/scratch.py run python3 tools/export.py` | holds |

## Implementation

1. Drive export settings and warnings from the adapter matrix. Cover document, page, selection and node, scale, quality, transparency, profile conversion, filenames and multi-asset packaging. Preserve saved text, bounds, masks and clipping.
2. Include PNG, JPEG, WebP, SVG, PDF, PPTX, HTML decks, Lottie and dotLottie, JSX, Tailwind JSX, HTML and Vue/React exports with motion. Test the spec, native and interchange adapters from earlier plans too. Keep user strings inert.

## Verification

3. Decode images, parse vector and PDF output, inspect slide order and media relationships and compile generated projects. Compare renders and text. Reject empty and cross-page selections as the source does. Cancel mid-export and verify cleanup. Fail when a new adapter lacks a case.

## Proof

[Step 1 export boundary](../evidence/0305.md): project settings from the pinned
adapter matrix and export SVG for document, page, selection and node without a
workspace or host file picker. Verify structured warnings, saved text, bounds,
clipping and masks, and collision-safe package entry names. The full property
remains unmeasured.

[Step 2 workspace export](../evidence/0305.md#step-2-workspace-export-settings-and-warnings):
the web inspector edits settings for the active page or selection. Verify
undo/redo, FIG reopen, and the downloaded SVG and warnings for a single layer.
Page SVG also runs through the session boundary. Other formats are settings
only in this slice.

[Step 3 raster exports and packages](../evidence/0305.md#step-3-raster-exports-and-packaged-files):
one Export button writes every PNG, JPEG, WebP and SVG row, for the page or for
each selected layer, and zips several files. Decoded images, ZIP entries and
browser downloads verify scale, width and height, quality, transparency, names
and refusals. A list with a row in another format cannot be exported yet.

[Step 4 PDF exports](../evidence/0305.md#step-4-pdf-exports): the same button
downloads PDF for a page or selected layer and includes PDF in mixed ZIPs.
The Core adapter's PDF pages, sizes and searchable text are checked from the
bytes, including slide order and skipping. Non-runnable rows still prevent
export, and exports leave the open document unchanged.

[Step 5 PPTX exports](../evidence/0305.md#step-5-pptx-exports): the same button
downloads a PPTX or includes it in a mixed ZIP. The downloaded files preserve
slide order and editable text, and link each slide to its own raster fallback.
The engine matches Core's deck order across pages and keeps skipped slides
hidden. Export leaves the open document unchanged.

[Step 6 HTML deck export](../evidence/0305.md#step-6-html-deck-export): the
engine's `exportHTML` writes the page that presents a deck, with its pictures
inline or in a ZIP with their stylesheet. Headless Chromium verifies slide
order, skipped and hidden slides, inert design text and that the deck loads
nothing from the network. The source's Export panel offers no HTML row, so the
workspace has no control for it. The source reaches it with `openpencil export
-f html --html standalone`, which the port does not have yet. Bundled font
files (`fonts: "assets"`) are untested.

[Step 7 Lottie and dotLottie export](../evidence/0305.md#step-7-lottie-and-dotlottie-export):
the same button downloads Lottie JSON and dotLottie archives for one layer,
including in mixed ZIPs. The probe checks motion keyframes, image assets and
warnings against Core, and verifies target refusals and unchanged document state.

[Step 8 JSX and Tailwind JSX export](../evidence/0305.md#step-8-jsx-and-tailwind-jsx-export):
the engine's `exportJSX` writes Design JSX for a node or selection and Tailwind
JSX for a node, selection, page or the document's first page. Neither is a
saved Export panel row. The probe round-trips Design JSX and compiles and
renders Tailwind JSX, checking selection order, inert strings and motion.

[Step 9 HTML, Vue and React layer code](../evidence/0305.md#step-9-html-vue-and-react-layer-code):
the engine's `exportCode` returns the files the source's Code panel generates,
one file alone or a ZIP of them, for a node, selection, page or the document's
first page. The probe compares them with Core and, for Vue and React, with the
pinned export command, compiles the projects and renders their motion. The
source's HTML layer code is static; HTML with motion is the `html` adapter's
page from step 6. The workspace has no Code panel or control for any of these.

[Step 10 native and interchange export](../evidence/0305.md#step-10-native-and-interchange-export):
the engine exports FIG, JAM, DECK and draw.io through Core for all four scopes.
Whole-document native export preserves its archive. The workspace downloads
draw.io by itself or in a mixed ZIP without editing the open document; FIG
is not a saved Export row. The probe requires an artifact check for every
adapter in the matrix.

[Step 11 cancellation and cleanup](../evidence/0305.md#step-11-cancellation-and-cleanup):
a Cancel export button stops the workspace export, which downloads nothing and
can be run again. Every adapter in the matrix and layer code reject an export
cancelled while they write, without editing the document. The adapters take no
signal, so the file in progress finishes and its result is dropped. The pinned
source has no export cancellation to compare with. Closing the tab during an
export now releases the workspace.

[Step 12 bundled HTML fonts and target audit](../evidence/0305.md#step-12-bundled-html-fonts-and-target-audit):
the existing HTML adapter bundles the requested font and points its stylesheet
at a ZIP member. Chromium draws the title with the bundled face without
external requests. The export probe requires a passing artifact check for
every advertised format and scope: 52 pairs across 16 adapters. The property
holds on the measured macOS engine and headless web path, not on other hosts.

Next open verification step: repeat the artifact check on the other supported
hosts for the [release audit](0502-release.plan.md). Native host interactions
and Exact SDK checks were not exercised in Step 12. The inherited session
probe also stops at `incomplete session suite: 173 of 170` on macOS arm64,
including on the Step 11 base; reconcile its case tally before using it as
browser session evidence.
