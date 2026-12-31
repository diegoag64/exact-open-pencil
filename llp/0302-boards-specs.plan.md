# LLP 0302: Edit boards and Markdown specs

**Type:** Plan
**Status:** Active
**Governs:** `engine/boards.mjs`, `engine/session.mjs`, `engine/specs.mjs`, `engine/export.mjs`, `tools/session/boards.mjs`, `tools/session/specs.mjs`, `tools/session/suite.mjs`, `app/modules/workspace/macos/Board.swift`, `app/modules/workspace/macos/Engine.swift`, `app/modules/workspace/macos/ScopedFiles.swift`, `app/modules/workspace/macos/Workspace.swift`, `tools/file/board-workspace.mjs`, `tools/native.py`, `tools/native/BoardSpecWitness.swift`, `tools/parity/board-mode.py`, `tools/parity/board-mode.spec.ts`, `tools/board-workspace.py`, `tools/parity/spec-tokens.md`, `tools/parity/spec-tokens.mjs`, `tools/parity/spec-instance.mjs`, `tools/parity/check-instance.mjs`
**Source:** `packages/scene-graph/src/figjam`, `packages/core/src/editor/connectors`, `packages/core/src/specs`, `packages/core/src/io/formats/markdown`, `packages/core/src/io/formats/design-md`, `packages/comark/src`, `tests/e2e/canvas/board`, `tests/e2e/tools/spec`, `packages/core/tests/specs`
**Related:** LLP 0200, LLP 0207, LLP 0208

## Properties

| Id | Statement | Check | Status |
|---|---|---|---|
| `0302/boards-specs` | Board and spec commands preserve their own semantics when switching document modes. (Step 3) | — | unmeasured |

## Implementation

1. Build the board palette, sticky notes, shapes with text, sections, lists, connector endpoints and routing. Switch shortcut meanings and tool visibility by document kind. Save and reopen a JAM.
2. Implement spec blocks, source editing, generated children, references, statuses and token tables. Preserve source metadata across rebuilds. Exchange Markdown, DESIGN.md and spec bundles with the external Comark consumer.

## Verification

3. Press R in a design and a board and compare the tool and resulting node. Move a connected shape, delete and restore it. Edit a Markdown block, undo and reopen. Compare generated bounds, connector bindings and spec tree. Test broken references and unsafe links.

## Proof

[Step 1 evidence](../evidence/0302.md) verifies board document-mode semantics, board commands, synchronous connector routing, and `.jam` save/reopen in Bun and headless Chromium. `engine/boards.mjs` and `engine/session.mjs` expose `documentKind`, Core's document-kind tool visibility and shortcut mappings (`R` -> `RECTANGLE` in design vs `SHAPE_WITH_TEXT` in board; `S` -> `STICKY`, `X` -> `CONNECTOR` in board), sticky-note/shape-with-text/section/palette/connector commands with undo/redo and journal replay parity against Core, synchronous connector routing in `updateRevision()` (with delta negative control and delete/undo restore), and `.jam` round-trip preservation via `engine/formats.mjs`.

[Board shorthand evidence](../evidence/0302.md#step-2-slice-board-typed-list-shorthands) verifies the session conversion after a typed space, separate undo/redo, replay, and JAM save/reopen.

[Step 3 evidence](../evidence/0302.md#step-3-markdown-spec-source-and-exchange) verifies whole-source spec placement and rebuild against Core, transaction isolation, journal replay, FIG provenance and reopen, token references and tables, unsafe links, and Markdown, DESIGN.md and Comark bundle exchange.

[Step 4 evidence](../evidence/0302.md#step-4-web-workspace) verifies mode-specific tools and graph edits, typed list shorthand, Markdown editing and history, and FIG/JAM save and reopen in the web workspace on macOS.

[Step 5 evidence](../evidence/0302.md#step-5-native-macos-workspace) records the native AppKit workspace wiring and background checks.

[Step 6 evidence](../evidence/0302.md#step-6-compare-r-in-design-and-board) verifies that pressing R and dragging in either mode produces the same tool, node type, board shape kind and bounds in OpenPencil and AppKit. AppKit uses the board grid for Shape with text when pixel snapping is enabled. A thin shape keeps its zero-size axis, including when Exact saves and reopens the board as JAM.

[Step 7 evidence](../evidence/0302.md#step-7-move-delete-and-restore-a-connected-shape) verifies that moving a connected shape, deleting it and undoing the delete give the same node bounds, connector bounds, bindings and route in OpenPencil and AppKit. AppKit now places a clicked sticky note by its corner, stores no pointer position on a bound connector end and moves board nodes on the board grid.

[Step 8 evidence](../evidence/0302.md#step-8-type-after-drawing-on-a-board) compares typing into a new shape or sticky note, click and drag sizes, selection after Escape, and the active tool and selection after drawing a connector and pressing V.

[Step 9 evidence](../evidence/0302.md#step-9-edit-a-markdown-paragraph) compares a paragraph edit in OpenPencil's Code tab and the AppKit Markdown sheet. Both preserve canonical source, generated block identities and bounds across undo, redo and FIG reopen. Wrapping moves the checklist down 24 units.

[Step 10 evidence](../evidence/0302.md#step-10-reopen-a-connected-board-twice) extends the connector trace past undo through two JAM saves and reopens in OpenPencil and AppKit. The Exact web workspace repeats the move and reopen on its own board. Moving the shape back restores the original route. Both hosts retain the bound layer IDs, magnets, endpoint positions and new route through the second reopen. The captures and controls cover document geometry, including a shared magnet change. Hostless Exact verification remains incomplete.

[Step 11 evidence](../evidence/0302.md#step-11-broken-references-and-unsafe-links-offline) compares missing references, a valid HTTPS reference and an unsafe link offline after editing and reopening a FIG. OpenPencil, web and AppKit agree on generated text and link ranges. Exact preserves the recorded Markdown where the pinned Code panel rewrites untouched runs. The captures, baseline failure, four new negative controls and Exact verification gaps are recorded there.

[Step 12 evidence](../evidence/0302.md#step-12-resolve-a-token-and-refresh-its-table) traces a missing color, variable creation and a value change through undo, redo and FIG reopen. The FIG reader now treats the default blend mode on an inherited token swatch as implicit when comparing generated runs. This preserves the original brace reference. The trace checks character bindings, both swatches, table cells, block identities and history.

[Step 13 evidence](../evidence/0302.md#step-13-export-markdown-and-a-spec-bundle-after-fig-reopen) compares the reopened export files. The adapters now use the editor's comparison of inherited FIG styles. Exact preserves brace references in Markdown. The bundle uses the pinned named token and includes the refreshed color and Theme table for Comark.

[Step 14 evidence](../evidence/0302.md#step-14-export-and-reimport-designmd) follows the reopened spec through DESIGN.md. An unnamed export now takes its sole live collection's name when a token table references it. The reader previously put the tokens in Design and left the Theme directive raw. The probes compare the filename, front matter, source, binding, swatches and table in fresh documents, including the pinned reader's two filename paths.

[Step 15 evidence](../evidence/0302.md#step-15-reopen-an-instance-and-export-to-comark) extends the empty instance map check to a local Badge and a missing component. It compares the binding and geometry through FIG reopen, then checks Comark's image and fallback against the exported bundle, including all pixels of the embedded PNG.

[Step 16 evidence](../evidence/0302.md#step-16-swap-a-nested-instance-in-a-spec) extends the placement and reopen trace to a nested Icon swap. OpenPencil, web and background AppKit agree on the binding, Markdown override and every embedded pixel through undo, redo and FIG reopen. The evidence records the five new negative controls, captures, Exact checks and host limits.

`0302/boards-specs` remains `unmeasured`. Next place the rewritten Markdown as a new spec with the same components and compare the nested binding and exported image.
