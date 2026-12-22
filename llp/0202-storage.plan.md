# LLP 0202: Protect local edits across saves, crashes and upgrades

**Type:** Plan
**Status:** Planned
**Source:** `src/app/document/autosave`, `src/app/document/recovery`, `src/app/document/io/watch`, `src/app/storage`, `desktop/src/files`, `tests/e2e/autosave.spec.ts`, `tests/e2e/recovery.spec.ts`, `tests/e2e/storage`
**Related:** LLP 0200, LLP 0201

## Properties

| Id | Statement | Check | Status |
|---|---|---|---|
| `0202/storage` | Every interrupted write recovers a consistent version and never marks a later edit clean. (Step 3) | — | unmeasured |

## Implementation

1. Keep local storage behind the document session boundary in 0002 D5. Verify the failure and late-reply cases with a test provider. Implement new/open/drop, Save, Save As, Save Copy, download and recent-file restoration according to host capability. Separate workspace IDs from file handles. Cover IndexedDB, local drafts, migrations, eviction, granted paths and external changes.
2. Serialize writes per destination. Stage and validate replacements where supported. Journal before replace, restore after interruption and surface conflict choices. Handle autosave during edit, close prompts, revoked scope and out-of-space.

## Verification

3. Kill before and after durable write and before acknowledgment. Reopen each time and compare old or complete new file. Race a second edit and external modification against save. Assert no silent overwrite, a recoverable draft and a dirty marker until its own revision persists.
