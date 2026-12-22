# LLP 0402: Synchronize account-free rooms, presence, comments and voice

**Type:** Plan
**Status:** Planned
**Source:** `packages/collab/src/graph-sync.ts`, `packages/collab/src/shared-tree`, `src/app/collab/transport/trystero.ts`, `packages/docs/user-guide/collaboration.md`, `src/app/comments`, `packages/collab/tests`, `tests/integration/collab`, `tests/e2e/collab`, `tests/e2e/comments`
**Related:** LLP 0202, LLP 0301

## Properties

| Id | Statement | Check | Status |
|---|---|---|---|
| `0402/rooms` | A reference peer and an Exact peer converge after disconnection without sharing transient history or private media. (Step 3) | — | unmeasured |

## Implementation

1. Reuse Yjs protocol and shared tree, order keys, variables, page load origins, image transfer and save ownership. Separate presence, cursor state, awareness and versioned document edits. Use account-free link or room-ID joins. Explain that anyone holding the link can edit. Keep local files usable without discovery or peers.
2. Port room links, guest names, following, document comments, resolution, voice permissions and teardown. Leave workspace invitations, hosted roles, directory mentions and server-kept comments to 0403. Route local undo to its own origin. Handle backgrounding, reconnect and stale page loads.

## Verification

3. Synchronize a source and target client through a local relay. Disconnect, concurrently reorder, edit an instance and delete a parent. Replay duplicate and reordered updates. Compare normalized trees, resource hashes and comments after reconnection. Deny microphone access, leave the room and save a local copy. Check that later peer edits cannot change the detached copy. Require no persisted presence and zero Cloud requests.
