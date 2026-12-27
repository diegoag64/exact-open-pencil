# LLP 0202: Protect local edits across saves, crashes and upgrades

**Type:** Plan
**Status:** Active
**Source:** `src/app/document/autosave`, `src/app/document/recovery`, `src/app/document/io/watch`, `src/app/storage`, `desktop/src/files`, `tests/e2e/autosave.spec.ts`, `tests/e2e/recovery.spec.ts`, `tests/e2e/storage`
**Related:** LLP 0200, LLP 0201
**Governs:** `engine/storage.mjs`, `engine/storage-file.mjs`, `engine/autosave.mjs`, `engine/drafts.mjs`, `engine/storage-indexeddb.mjs`, `engine/storage-macos.mjs`, `app/modules/workspace/macos/ScopedFiles.swift`, `tools/file/drafts.mjs`, `tools/storage.py`, `tools/storage/suite.mjs`, `evidence/0202.md`

## Properties

| Id | Statement | Check | Status |
|---|---|---|---|
| `0202/storage` | Every interrupted write recovers a consistent version and never marks a later edit clean. (Step 3) | `python3 tools/storage.py`, `python3 tools/file.py --drafts`, `python3 tools/native.py --scoped-files` | holds |

## Implementation

1. Keep local storage behind the document session boundary in 0002 D5. Verify the failure and late-reply cases with a test provider. Implement new/open/drop, Save, Save As, Save Copy, download and recent-file restoration according to host capability. Separate workspace IDs from file handles. Cover IndexedDB, local drafts, migrations, eviction, granted paths and external changes.
2. Serialize writes per destination. Stage and validate replacements where supported. Journal before replace, restore after interruption and surface conflict choices. Handle autosave during edit, close prompts, revoked scope and out-of-space.

## Verification

3. Kill before and after durable write and before acknowledgment. Reopen each time and compare old or complete new file. Race a second edit and external modification against save. Assert no silent overwrite, a recoverable draft and a dirty marker until its own revision persists.

## Proof

[Step 1 storage boundary](../evidence/0202.md): keep workspace IDs separate from
file grants and acknowledge only the document session's saved checkpoint.
The engine slice covers explicit new/open/save actions, drafts, recent-file
metadata, and staged, journaled writes through local providers. It does not
change the workspace UI.

[Step 2 autosave and recovery controller](../evidence/0202.md#step-2): debounce
committed edits into local drafts without acknowledging a save. Serialize draft
and explicit saves, keep close failures actionable, and expose explicit Save As,
Reload and Overwrite choices. This is a host-independent slice, not a change to
the browser or macOS workspace.

[Step 2 browser drafts](../evidence/0202.md#step-2-browser-drafts): the web
workspace writes each edited tab to an IndexedDB draft with the FIG writer and
restores unowned drafts as unsaved tabs after a reload or browser restart. A
lock keeps another window from taking an open tab's draft. Save, Save Copy and
Discard remove it. The demo address does not restore drafts. A restored draft
starts a new document: undo history, the file name's destination and recent-file
identity do not carry over. A draft is checked only for a FIG signature before
it is stored; opening it is the full parse. The reference lists recovery copies
on Home instead of opening them; that list is not ported.

[Step 2 browser drop, download, quota and eviction](../evidence/0202.md#step-2-browser-drop-download-quota-and-eviction):
browser drafts write name metadata only after validated draft bytes persist,
recovery ignores malformed keys and prunes unowned orphan names, browser copies
validate FIG headers and use strict IndexedDB durability, and evicted IndexedDB
copies are pruned from recents and the copy shelf when reopened. Headless
Chromium and WebKit replay covers dropping a `.fig` file, editing and restoring
its draft across restart, out-of-space Save Copy keeping dirty state and draft,
retrying Save Copy, downloading and reopening the saved FIG ZIP, and pruning an
evicted recent copy.

[Step 4 macOS scoped files](../evidence/0202.md#step-4-macos-scoped-files):
keep selected URLs in the native host and route Save Copy and Discard through
the shared storage and autosave controller. Save Copy only creates a new
destination; the source and any file already at the destination are left intact.

[Step 6 macOS relaunch recovery](../evidence/0202.md#step-6-macos-relaunch-recovery):
the native workspace lists private FIG drafts and opens them as dirty tabs
without a destination. Recent files reopen through persisted read-only
bookmarks; a missing or inaccessible recent entry is removed on reopen.
The background two-launch witness restores the inserted layer, reopens the
unchanged original from recents, clears the draft after Save Copy, and
prunes the original after it is deleted.

[Step 7 shipped-host interruption and revision races](../evidence/0202.md#step-7-shipped-host-interruption-and-revision-races):
web Save Copy persists the current dirty draft before publishing the copy.
Chromium, WebKit and the macOS workspace recover the edited draft after
process kills on both sides of publication. A second edit during a draft
write stays dirty and is recovered. Concurrent same-name browser saves
produce distinct copies, and macOS refuses a racing destination writer.

[Step 8 macOS filesystem permission-loss handling](../evidence/0202.md#step-8-macos-filesystem-permission-loss):
the native provider reports Cocoa and POSIX permission denials as
`revoked-scope`. The background witness checks denied reads, a denied Save
Copy that preserves the original and draft without publishing or staging
bytes, and a successful retry with the same grant after restoring permissions.

Next open step: verify real file panels, true App Sandbox scope revocation
and sandboxed distribution on macOS, and repeat applicable checks on
non-macOS desktop hosts.
