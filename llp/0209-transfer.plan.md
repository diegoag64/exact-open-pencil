# LLP 0209: Transfer selections and media across applications

**Type:** Plan
**Status:** Active
**Source:** `packages/core/src/clipboard`, `packages/fig/src/clipboard`, `desktop/src/clipboard`, `src/components/photo-picker`, `src/components/icon-picker`, `tests/e2e/clipboard`, `tests/e2e/native/clipboard.spec.ts`
**Related:** LLP 0200, LLP 0204, LLP 0205, LLP 0206
**Governs:** `engine/transfer.mjs`, `engine/transfer-format.mjs`, `engine/transfer-providers.mjs`, `engine/transfer-pasteboard.mjs`, `tools/transfer.py`, `tools/transfer/suite.mjs`, `evidence/0209.md`

## Properties

| Id | Statement | Check | Status |
|---|---|---|---|
| `0209/transfer` | Copy, paste and drop preserve supported content and reject unsafe or unauthorized transfers without partial insertion. (Step 3) | — | unmeasured |

## Implementation

1. Implement ordered clipboard flavor negotiation, owned binary handles and OS providers. Cover Figma HTML payloads, Sketch on macOS, SVG, text, images, files, styles, paste-in-place and paste across pages. Keep native field editing independent.
2. Port image and icon acquisition, stock photo selection, previews, crop and replacement. Remap IDs and dependencies once, deduplicate assets and preserve editable links when available. Bound payloads, sanitize untrusted markup and scope network access.

## Verification

3. Exchange nested instances with images between two documents and a compatible external reader. Compare relative positions, resource digests, single-step undo and plain text fallback. Deny permission, paste malformed HTML, drop duplicate files and close a tab during image decode.

## Proof

[Step 1 transfer boundary](../evidence/0209.md): add the host-independent
clipboard flavor negotiation, owned binary handle store, Figma HTML envelope
and SVG validation, paste-in-place/cross-page placement, and atomic batch
commit boundary without touching workspace UI or active 0201/0202/0204/0205/0206
files.

[Step 2 host transfer providers](../evidence/0209.md#step-2): connect browser
clipboard and event data, and macOS named pasteboard representations, to the
transfer session. A versioned document payload carries nested nodes and owned
image bytes across two document doubles; host probes exercise real headless
Chromium clipboard and named AppKit pasteboard reads and writes. External Figma
and Sketch readers and the shipped workspace remain unverified.

Next open step: wire copy, paste and drag-and-drop into the shipped workspaces
using these providers, then connect image/icon acquisition and crop/replacement.
Run Step 3 on the shipped hosts with the real editor graph and a compatible
external reader.
