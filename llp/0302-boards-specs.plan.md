# LLP 0302: Edit boards and Markdown specs

**Type:** Plan
**Status:** Planned
**Source:** `packages/scene-graph/src/figjam`, `packages/core/src/editor/connectors`, `packages/core/src/specs`, `packages/comark/src`, `tests/e2e/canvas/board`, `tests/e2e/tools/spec`, `packages/core/tests/specs`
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
