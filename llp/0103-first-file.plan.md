# LLP 0103: Open, edit and exchange a real FIG on web

**Type:** Plan
**Status:** Complete
**Governs:** `app/`, `engine/fig-document.mjs`, `engine/fig-worker.mjs`, `tools/file.py`, `tools/file/`, `evidence/0103/`
**Source:** `packages/core/src/io/registry.ts`, `packages/core/src/io/formats/fig/read.ts`, `packages/core/src/io/formats/fig/export/index.ts`, `tests/e2e/editor/create-shapes.spec.ts`, `tests/e2e/keyboard/history.spec.ts`, `tests/fixtures/gold-preview.fig`
**Related:** LLP 0101, LLP 0102

## Properties

| Id | Statement | Check | Status |
|---|---|---|---|
| `0103/first-file` | An Exact-driven create, move, undo, redo and Save Copy survives an independent OpenPencil read. (Step 3) | `python3 tools/file.py` | holds |

## Implementation

1. Mount the chosen web provider in the real workspace. Open the verified fixture through a user action. Show the actual first page, its top-level frame, current layer selection, dirty state and a numeric position field. Keep an unsupported file intact and show an error.
2. Use a fixed test session (4242) and create the 80×60 rectangle named `Port witness` at (16,20), drag by (32,−8), undo back to (16,20), redo and save a new FIG through the source writer. Instrument commit and save revisions. Disable destructive overwrite at this stage.

## Verification

3. Close the app, reopen the copy and independently read it in the pinned source. Compare the reference projection including 0:1, 1:3461 then 4242:1, (48,12) and 2,370 nodes. Check source digest unchanged, one undo for movement and a failed save staying dirty. Capture the interaction and a settled image.

## Test setup

The existing frame `1:3461` (Preview Thumbnail) starts at (0,0). Drawing directly over it can parent the new layer inside it. Use an explicit page-level insertion command or draw on empty canvas and position through the inspector before the measured drag. Check the parent and sibling order before measuring. Keep ordinary pointer parenting as a separate 0204 case.

| Stage | Required evidence |
|---|---|
| Open | Page `0:1`, one top-level frame, clean history and a visible settled render |
| Insert | Page children `[1:3461, 4242:1]`, selected rectangle at (16,20), dirty |
| Cancel move | Original geometry and no new history entry |
| Drag, undo, redo | (48,12) → (16,20) → (48,12), inspector and rendered bounds in agreement |
| Failed save | Error visible, original digest unchanged, retry available |
| Save Copy | New artifact, original unchanged, separate source process reads the expected projection |

The browser regression checks also cover a held write, Undo during an inspector commit, keyboard focus across consecutive position edits, delayed confirmation after file selection and rendered fill bounds with overflow and an outside stroke. Use the pinned writer to generate the geometry fixture in the capture directory.

The direct graph script in `tools/reference.mjs` proves the file projection only. Drive the target through real controls. Reserve the fixed ID generator for test builds and isolate the first created ID from startup allocations.

## Proof

[Web exchange results](../evidence/0103/README.md) include the interaction record, settled view, independent read and known verification gaps. Reuse the same projection on macOS in 0104. Keep general archive preservation in 0200.
