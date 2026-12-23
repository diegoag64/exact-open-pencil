# LLP 0301: Author components, variants and libraries

**Type:** Plan
**Status:** Planned
**Source:** `packages/scene-graph/src/instances`, `packages/scene-graph/src/slots`, `packages/core/src/library`, `src/app/libraries`, `tests/e2e/components/library`, `tests/e2e/components/property-authoring.spec.ts`, `tests/fixtures/slots.fig`
**Related:** LLP 0300, LLP 0209

## Properties

| Id | Statement | Check | Status |
|---|---|---|---|
| `0301/components` | Overrides and library identity survive instance editing, swaps, updates and archival round-trips. (Step 3) | — | unmeasured |

## Implementation

1. Implement components, sets, variants, definition properties, exposed children, slot content, nested instance swaps, reset and detach. Respect protected definitions and inherited layout.
2. Build assets and library browsers. Reuse catalog hashes, publication snapshots, selective imports, revisions, preview diffs and accepted updates. Publish and consume libraries from local files. Preserve external keys without fetching remote catalogs. Defer workspace, community and bucket catalogs to 0403.

## Verification

3. Swap a nested instance with overridden text, variable and slot, update only one asset and undo. Compare effective occurrence fields, provenance and untouched resources after reopen. Disconnect a local library and reject a stale update without losing overrides.

## Follow-up from page visits

Before accepting components in the FIG worker, test propagation across panes. During [0201 review](../evidence/0201.md#page-visits), setting a component’s opacity to 0.5 left a loaded instance at 1 until a later turn, with no new session revision or sequence. A view syncing in between can retain stale rows. The same delay affected undo and redo and reproduced on a single page before navigation. Compare snapshots with incremental updates after Core settles, on the same page and across pages.
