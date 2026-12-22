# LLP 0102: Implement document sessions and reversible edits

**Type:** Plan
**Status:** Complete
**Governs:** `engine/`, `tools/session.py`, `tools/session/`, `evidence/0102.md`
**Source:** `packages/scene-graph/src/graph.ts`, `packages/scene-graph/src/ids.ts`, `packages/core/src/editor/history/edit.ts`, `packages/core/src/editor/types.ts`, `packages/core/tests/editor/history/interleaving.test.ts`, `packages/scene-graph/tests/undo`
**Related:** LLP 0100

## Properties

| Id | Statement | Check | Status |
|---|---|---|---|
| `0102/session` | Two views observe one reversible edit while cancelled and stale actions leave the document intact. (Step 3) | `python3 tools/session.py` | holds |

## Implementation

1. Bind the pinned graph and editor through public exports. Separate document lifetime from view lifetime, including selection and camera. Implement the revision, incarnation and request rules in 0002. Log and replay create, move, delete and selection.
2. Capture history using the source grouping and selection restoration policies. Exercise nested batches, interrupted picker edits, redo branching, read-only and move-only capabilities. Represent draft movement separately from a saveable commit.

## Verification

3. Open two views and a second file. Move a layer through 100 samples and commit once. Compare the source after undo, redo and a cancelled drag. Repeat a request, drop a delta and send a late response after reopen. Assert no cross-document mutation or duplicate history.

## Proof

[Session results](../evidence/0102.md) cover new rectangle documents, direct source comparisons, replay, restricted views, stale replies and a browser worker. Continue with 0103 for the Exact workspace, real FIG input and Save Copy.
