# LLP 0306: Inspect, lint and repair designs

**Type:** Plan
**Status:** Active
**Source:** `packages/core/src/lint`, `packages/core/src/editor/find`, `packages/core/src/editor/issues.ts`, `src/components/design-check`, `src/components/statuses`, `tests/e2e/design-check`, `tests/e2e/find`
**Related:** LLP 0301, LLP 0208
**Governs:** `engine/session.mjs`, `engine/worker.mjs`

## Properties

| Id | Statement | Check | Status |
|---|---|---|---|
| `0306/review` | The same graph yields the same diagnostics, navigation targets and reversible repairs. (Step 3) | — | unmeasured |

## Implementation

1. Port find, replace, layer filtering, statuses, design checks, presets, rule configuration, ignores and issue overlays. Bind issue navigation to the correct page and occurrence.

   The shared session and its worker now support read-only Find on the current page
   or across the document, using Core's ordered text and layer-name matches. Next:
   connect Find to the workspace and verify navigation to the matched page, layer
   and text occurrence. Replacement, layer filters, statuses and design checks remain open.
2. Expose fixes through the shared command path with read-only guards. Handle recomputation after edits and deduplicate stale asynchronous results. Compare document reports with the headless linter.

## Verification

3. Seed a failing design and known clean control. Search across pages, ignore one result, fix a second and undo. Compare stable rule IDs, locations, counts and changes. Delete a target during analysis and reject the late action.

## Proof

[Step 1 Find query evidence](../evidence/0306.md) covers the shared session and its
worker only. The full `0306/review` property remains `unmeasured`.
