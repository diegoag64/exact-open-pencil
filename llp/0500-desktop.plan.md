# LLP 0500: Qualify native desktop services and delivery

**Type:** Plan
**Status:** Active
**Governs:** `app/modules/workspace/macos/LaunchRouting.swift`, `tools/desktop.py`, `tools/desktop/capabilities.json`, `tools/native/FontCacheTest.swift`, `tools/native/LaunchRoutingTest.swift`, `tools/native/MenuRoutingTest.swift`, `tools/native/SystemStateTest.swift`, `evidence/0500.md`
**Source:** `desktop/AGENTS.md`, `desktop/capabilities`, `desktop/src/launch`, `desktop/src/menu`, `desktop/src/updates.rs`, `packaging`, `tests/e2e/native`
**Related:** LLP 0104, LLP 0202, LLP 0209

## Properties

| Id | Statement | Check | Status |
|---|---|---|---|
| `0500/desktop` | Every claimed desktop target can install, edit, save, recover and upgrade through its own supported host. (Step 6) | — | unmeasured |

## Implementation

1. Build a per-host capability table for macOS, Linux GTK and Windows. Prove view admission before filling in each adapter. On a blocked host preserve the smallest reproducer, independent fallback and unresolved parity rows.
2. Replace Tauri services for windows, file associations, scoped paths, deep links, menu ownership, fonts, system state, credential storage, local network and updater. Rebuild package channels, signing and rollback in test environments.

Next independent step (2): restore the pinned SDK and reference inputs and
test whether the macOS host can mount two Exact workspaces in one process.
Verify the generated File menu action and shortcut before and after a real
key-window change. With the same inputs rerun the background workspace witness
(`python3 tools/parity/scratch.py run python3 tools/native.py --scoped-files`),
wire `LaunchRouter` into the packaged workspace delegate, and verify
appearance, accessibility notifications and preferences in the running
workspace. Credential storage, local network, updater, real Open and Save
panels, security-scoped bookmark revival and revocation, and signed sandboxed
delivery remain open.

## Verification

3. Install cleanly on each OS, open by association, test keyboard and IME, split and close windows, deny access and restart. Reopen a saved copy elsewhere. Exercise invalid update and rollback without publishing. A web fallback cannot pass a native desktop row.

## Proof

[Step 1 host inventory](../evidence/0500.md) verifies the workspace declaration
and AppKit provider registration structurally. Prior packaged macOS admission
is in [LLP 0104](../evidence/0104/README.md). The pinned Exact CLI was absent
on the macOS verification host, so live CLI admission was skipped; rerun
`python3 tools/parity/scratch.py run python3 tools/desktop.py` with the pinned
SDK. Linux lacks a GTK workspace provider and its inspection refusal does not
settle GTK runtime viability. Windows remains blocked on the proposed native
widget route. The browser fallback passes neither native row.

[Step 2 macOS scoped paths](../evidence/0500.md#step-2-macos-scoped-paths)
verifies outside-container read and Save Copy denial, fail-closed required
scope, rejection of unscoped bookmarks and cross-process draft recovery in
an ad-hoc signed App Sandbox probe. It is not a workspace launch.

[Step 3 macOS local fonts and cache](../evidence/0500.md#step-3-macos-local-fonts-and-cache)
verifies CoreText discovery and the system UI font, cache round-trips and
usage, path confinement, input limits, and clearing with stale generation
rejection. The background probe does not launch the workspace or qualify
font rendering. macOS fonts remain partial.

[Step 4 macOS menu routing](../evidence/0500.md#step-4-macos-menu-routing)
verifies the File and App shortcut declarations and AppKit responder and
key-equivalent dispatch in two standalone hidden windows with modeled focus.
It does not exercise the production Board, Exact-generated menu ownership
or OS key-window changes. macOS menu ownership remains partial.

[Step 5 macOS system state](../evidence/0500.md#step-5-macos-system-state)
checks the Board declarations and exercises appearance restoration,
accessibility observer teardown and defaults reload in a hidden AppKit
window. It does not launch the workspace or observe a real system settings
change. macOS system state remains partial.

[Step 6 macOS file associations and deep links](../evidence/0500.md#step-6-macos-file-associations-and-deep-links)
adds `LaunchRouting.swift` and verifies `.fig`/`.jam` document declarations,
the `openpencil` URL scheme, launch URL validation, cold-start FIFO queuing,
attach/detach delivery and post-dispose rejection in an ad-hoc signed AppKit
probe bundle. It does not wire the Exact-generated AppDelegate or test live
LaunchServices launches. macOS file associations and deep links remain partial.
