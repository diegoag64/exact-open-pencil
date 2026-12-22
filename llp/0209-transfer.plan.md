# LLP 0209: Transfer selections and media across applications

**Type:** Plan
**Status:** Planned
**Source:** `packages/core/src/clipboard`, `packages/fig/src/clipboard`, `desktop/src/clipboard`, `src/components/photo-picker`, `src/components/icon-picker`, `tests/e2e/clipboard`, `tests/e2e/native/clipboard.spec.ts`
**Related:** LLP 0200, LLP 0204, LLP 0205, LLP 0206

## Properties

| Id | Statement | Check | Status |
|---|---|---|---|
| `0209/transfer` | Copy, paste and drop preserve supported content and reject unsafe or unauthorized transfers without partial insertion. (Step 3) | — | unmeasured |

## Implementation

1. Implement ordered clipboard flavor negotiation, owned binary handles and OS providers. Cover Figma HTML payloads, Sketch on macOS, SVG, text, images, files, styles, paste-in-place and paste across pages. Keep native field editing independent.
2. Port image and icon acquisition, stock photo selection, previews, crop and replacement. Remap IDs and dependencies once, deduplicate assets and preserve editable links when available. Bound payloads, sanitize untrusted markup and scope network access.

## Verification

3. Exchange nested instances with images between two documents and a compatible external reader. Compare relative positions, resource digests, single-step undo and plain text fallback. Deny permission, paste malformed HTML, drop duplicate files and close a tab during image decode.
