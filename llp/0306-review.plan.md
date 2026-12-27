# LLP 0306: Inspect, lint and repair designs

**Type:** Plan
**Status:** Active
**Source:** `packages/core/src/lint`, `packages/core/src/editor/find`, `packages/core/src/editor/issues.ts`, `src/components/design-check`, `src/components/statuses`, `tests/e2e/design-check`, `tests/e2e/find`
**Related:** LLP 0301, LLP 0208
**Governs:** `engine/session.mjs`, `engine/statuses.mjs`, `engine/worker.mjs`, `engine/fig-document.mjs`, `app/modules/workspace/web/index.mjs`, `app/modules/workspace/web/statuses.mjs`, `app/modules/workspace/web/locale.mjs`, `app/modules/workspace/web/style.mjs`

## Properties

| Id | Statement | Check | Status |
|---|---|---|---|
| `0306/review` | The same graph yields the same diagnostics, navigation targets and reversible repairs. (Step 4) | — | unmeasured |

## Implementation

1. Port find, replace, layer filtering, statuses, design checks, presets, rule configuration, ignores and issue overlays. Bind issue navigation to the correct page and occurrence.

   Find uses Core's ordered text and layer-name matches on the current page or
   across the document. The web workspace navigates to the matched page, selects
   and frames the layer and marks the active text occurrence without editing.
   Text replacement runs through the shared `replaceFindMatches` edit-history
   intent (single match and replace all across pages, including locked text,
   unopened FIG pages, case preservation, style runs, variable detaching and
   component-to-instance sync in one undo step), with read-only/move-only
   refusal and `unmeasured-text` guards. Find filters results by OpenPencil's
   layer types (`FIND_LAYER_KINDS`), with counts from unfiltered matches in all
   12 locales. Replace mode hides and bypasses the type filter; returning to
   Find reapplies it. Statuses use Core's `setStatus` and `setStatusWorkflow`
   through the shared `setStatus` and `statusWorkflow` intents: the inspector
   Status section, canvas labels with their menu, the document's states and the
   Statuses dialog (presets, rename, color, add, delete with a destination,
   reorder, impact and discard confirmation), each edit one undo step, saved in
   FIG. Status presets are part of this; labels do not follow a drag until it
   commits. Next: design checks, followed by lint presets, rule configuration,
   ignores and issue overlays.
2. Expose fixes through the shared command path with read-only guards. Handle recomputation after edits and deduplicate stale asynchronous results. Compare document reports with the headless linter.

## Verification

3. Seed a failing design and known clean control. Search across pages, ignore one result, fix a second and undo. Compare stable rule IDs, locations, counts and changes. Delete a target during analysis and reject the late action.

## Proof

[Review evidence](../evidence/0306.md) covers the shared session, worker and
web workspace navigation, text replacement, layer-type filtering and statuses.
The full `0306/review` property remains `unmeasured`.
