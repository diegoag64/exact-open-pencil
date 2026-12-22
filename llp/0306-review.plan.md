# LLP 0306: Inspect, lint and repair designs

**Type:** Plan
**Status:** Planned
**Source:** `packages/core/src/lint`, `packages/core/src/editor/find`, `packages/core/src/editor/issues.ts`, `src/components/design-check`, `src/components/statuses`, `tests/e2e/design-check`, `tests/e2e/find`
**Related:** LLP 0301, LLP 0208

## Properties

| Id | Statement | Check | Status |
|---|---|---|---|
| `0306/review` | The same graph yields the same diagnostics, navigation targets and reversible repairs. (Step 3) | — | unmeasured |

## Implementation

1. Port find, replace, layer filtering, statuses, design checks, presets, rule configuration, ignores and issue overlays. Bind issue navigation to the correct page and occurrence.
2. Expose fixes through the shared command path with read-only guards. Handle recomputation after edits and deduplicate stale asynchronous results. Compare document reports with the headless linter.

## Verification

3. Seed a failing design and known clean control. Search across pages, ignore one result, fix a second and undo. Compare stable rule IDs, locations, counts and changes. Delete a target during analysis and reject the late action.
