# LLP 0104: Prove the same edit on macOS

**Type:** Plan
**Status:** Complete
**Governs:** `app/modules/workspace/macos/`, `engine/mac-host.mjs`, `tools/native.py`, `tools/native/`, `evidence/0104/`
**Source:** `packages/fig/crate/src/lib.rs`, `packages/scene-graph/crate/src/lib.rs`, `packages/fig/tests/crate`, `desktop/src/files`, `tests/e2e/native/fs-scope.spec.ts`
**Related:** LLP 0103

## Properties

| Id | Statement | Check | Status |
|---|---|---|---|
| `0104/native-engine` | A packaged macOS app completes the web witness offline and identifies every remaining compatibility dependency. (Step 3) | `python3 tools/native.py` | holds |

## Implementation

1. Use the 0101 findings to select the smallest macOS engine path. First run the FIG reader and inspect the fixture page. Test resource packaging, text metrics, one command and a real save through the same protocol. Record which libraries provide each capability.
2. Run the complete web witness in a signed local build with no dev server. Where a provider cannot execute the TS stack, compare native replacements in shadow mode and gate promotion on file and rendering equality. Keep a hosted fallback separately labelled.

## Verification

3. Open the copy in both editors. Check two windows, focus transfer to the inspector, command-Z routing, offline restart, missing resource handling and disposal. Measure the same trace as web on the same machine. Record native-only gaps in 0004.

## Proof

The [signed macOS experiment](../evidence/0104/README.md) uses the temporary hosted engine from 0002 and an independent Rust archive check. The witness covers a background AppKit window, a second isolated provider, injected events and temporary URLs. The regression run sends Escape through the window during a drag, tests Command-Z immediately after insertion, commits field edits through focus changes and checks an invalid extension before saving and reopening a valid copy. Keep physical input, user grants, multi-window UX and release qualification in 0500. No native replacement was promoted.
