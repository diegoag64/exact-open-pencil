# LLP 0103 web file exchange

[Interaction record](interaction.json) · [Settled workspace after Save Copy](settled.png)

Run `python3 tools/file.py` after [reference preparation](../../tools/parity/README.md) and [Chromium setup](../0101.md). A new ignored directory under `.parity/` holds the Playwright trace, open and settled screenshots, interaction JSON, downloaded FIG and final view. The source file is read through a browser file chooser. Its SHA-256 is checked before and after the run.

## Result

The test ran over port commit `87a582c` on macOS arm64 with Exact `157af20c08833b8efd1b3dde1fe82d6dff16691c`, OpenPencil `e76454ceba1fbba3806c263e2c212b8e3ec929c7`, Bun 1.5.0, Node 26.15.0, esbuild 0.28.2 and Chromium 159.0.8154.6 at 1800 × 960 and 1×. All 19 recorded stages passed. Chromium permitted loopback requests only. The test publication digest was `ee09423f9cbcc52fdd1e191455ea1c498e72de47cf8bd301ff7623e284372270`.

| Trial | Observed |
|---|---|
| Open | The original digest matched [the baseline](../reference.json). Page 1 (`0:1`) had 2,369 nodes in the graph, one top-level frame (`1:3461`), empty history and a rendered Preview Thumbnail. A text file and malformed FIG each displayed an error and left the open projection unchanged. |
| Insert and cancel | The selected Port witness was the second page child at (16, 20), size 80 × 60. Escape after a drag restored those pixels and kept revision 1. |
| Commit, undo, redo | Release moved the rectangle to (48, 12) in one step. Undo returned to (16, 20), redo to (48, 12). The numeric fields and painted fill bounds agreed at every stop, accounting for one inner pixel of selection stroke. |
| Failure and retry | Aborting the IndexedDB add transaction left revision 4 dirty with an error and no download. Retry stored a new copy at revision 4 and cleared dirty. The original remained untouched. |
| Exchange | The browser downloaded the stored file, closed the tab and opened the download in a fresh tab. A separate Bun process read the same copy via the reference package. Both saw 2,370 nodes, page children `1:3461`, `4242:1` and the required rectangle. This run’s copy SHA-256 was `ec0c651f02f8921d41a1a37d09ce29ec0b9e3e54edd1c1ae0ad5044d3e8db4f0`. The comparator checks the projection, not byte identity. |
| Inspector | Enter committed X = 51. Undo restored the clean checkpoint. Clicking Save Copy while editing X = 56 committed revision 3 and added a second browser copy. |
| Pending operations | Both fields stayed disabled during a held IndexedDB write and re-enabled afterward. With the move request held, clicking Undo while leaving X = 72 returned to the clean checkpoint at 56. Redo restored 72 and dirty state. |
| Keyboard focus | Tab committed X = 48 and moved focus to Y. Shift+Tab committed Y = 27 and returned focus to X. Five ArrowUp presses advanced X to 53. The earlier lock disabled both fields during moves and dropped focus. It now applies during open and save only. |
| Replacement | Open FIG presented the chooser before the discard prompt. Declining kept revision 13 intact. Selecting the same file and accepting after seven seconds opened the replacement. |
| Render bounds | The pinned writer generated a 400 × 300 frame with an unclipped child extending to x = 800 and a separate 100 × 100 rectangle with a 20 px outside stroke. The first 500 px of the canvas relative to the frame showed the full frame width, the child from x = 100 through 499 and a 100 × 100 fill at (200, 100). |

A separate normal publication via `python3 tools/file.py --build .parity/llp0103-focus` measured 23 MiB on disk. A one-off replay of the browser checks with the generated ID in place of the test ID passed with `1487399983:3`. The independent reference check above uses the deterministic publication. The renderer allocated IDs during startup in the first experiment, yielding `4242:3`. Only test builds now assign explicit insertion IDs, skipping any already in the graph.

## Coverage and limits

- Exact checked the Contract and web target, passed one cold-start test and published the static shell. Literal toolbar colors generate single-scheme warnings. `exact verify` stops with `verify.incomplete` because the hostless walk lacks the file chooser provider. The browser exercised that command. `exact check macos` reports `contract-module-target-unsupported` for the new web-only workspace. Continue native work in 0104.
- In the prepared source, pinned Bun ran `bun test packages/core/tests/io/formats/fig/roundtrip/basic.test.ts packages/core/tests/io/formats/fig/roundtrip/archive-assembly.test.ts packages/core/tests/io/formats/fig/page-manifest.test.ts packages/core/tests/editor/history/edit.test.ts` with 44 passes and no failures. The port’s session suite passed ten scenarios in both runtimes and the worker transport test. The parity baseline matched two file cases, skipped three unrelated selectors and still blocks small caps on an LFS pointer.
- This slice supports a first-page frame followed by rectangles. Top-level layers must be visible, unrotated and at most 4096 pixels per dimension. Core renders each layer through CanvasKit. The view composites fixed images and edits rectangle positions. This does not establish other FIG layouts, archive-wide preservation, font fidelity, mobile input or native support.
- A successful save means the transaction committed in this browser at this origin. Download FIG exports a stored copy. Clearing site data can remove those copies. The app never writes to the input file. Full storage management and large-file handling remain open.
