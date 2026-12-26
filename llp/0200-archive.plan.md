# LLP 0200: Preserve FIG archives, page sessions and identities

**Type:** Plan
**Status:** Complete
**Governs:** `engine/archive.mjs`, `engine/fig-document.mjs`, `engine/session.mjs`, `tools/archive.py`, `tools/archive/`, `tools/file/web.mjs`, `evidence/0200/`
**Source:** `packages/kiwi/src`, `packages/fig/src/record-patch`, `packages/core/src/kiwi/fig/session`, `packages/docs/development/document-identity.md`, `packages/fig/tests/document/retained-records.test.ts`, `packages/core/tests/io/formats/fig/roundtrip`
**Related:** LLP 0103

## Properties

| Id | Statement | Check | Status |
|---|---|---|---|
| `0200/archive` | Opening and editing one page preserves unloaded pages, unknown fields, shared resources and stable identities. (Step 3) | `python3 tools/archive.py` | holds |

## Implementation

1. Index the archive, schema, images and dependency closure. Populate the first page, then on demand. Preserve original bytes and checkpoint provenance. Handle cancellation, failed population, worker recovery and duplicate component resources.
2. Cover generated occurrence IDs, reserved sessions, nested overrides, plugin data, variables, library resources, unsupported records, video and shader metadata. Test compression, thumbnails and the distinction between document and subgraph exports.

## Verification

3. Round-trip all six FIGs twice with a no-op and a single change. Edit page one before loading page two. Compare raw retained records, page order, resource digests and decoded fields including IDs. Save again after lazy loads and compare retained records and metadata. Edit a component whose users load during save and verify the retained component and instance records, including prototype interactions and overrides. Check that intentional instance edits survive a second save and reopen. Change a page background and compare its reopened color with the preview metadata. Truncate the ZIP, shorten its central directory, append a second Zstandard frame and exceed a decompression budget. Refuse safely and keep the prior session usable.

## Source discrepancy

Reproduce the [schema case](../evidence/README.md#heavy-source-checks-and-one-conflicting-expectation) before choosing a comparator. Assert byte equality on unedited gold-preview. For a page rename, verify the writer’s schema extension, decode all original type and field numbers and check a second save for stability. Track the conflicting source assertion by selector. Never discard all schema differences to obtain a pass.

## Proof

[Six-file results and reproduction](../evidence/0200/README.md) cover first-page renames, lazy population, raw retained records, schema extension and failure controls. The port keeps the pinned Core reader, writer and dependency closure. The browser and macOS hosts share the archive adapter. UI page navigation remains in 0201 and persistent recovery in 0202.

[Layer hyperlinks](../evidence/0206.md#keep-a-removed-layer-link-out-of-the-saved-fig) checks removal and typing into an empty linked label across a retained archive patch while preserving unrelated fields.

On Linux x86-64, `python3 tools/parity/scratch.py run python3 tools/file.py` stopped before the web checks because the pinned Exact SDK checkout `157af20c` was absent. Prepare that revision and its release CLI, then rerun the web file check.

[Edits on pages loaded after the first edit](../evidence/0200/README.md#edits-on-pages-loaded-after-the-first-edit) keeps unknown and untouched fields on the edited layers ([#46](https://github.com/diegoag64/exact-open-pencil/issues/46)).
