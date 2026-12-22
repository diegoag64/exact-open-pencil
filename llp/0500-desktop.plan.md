# LLP 0500: Qualify native desktop services and delivery

**Type:** Plan
**Status:** Planned
**Source:** `desktop/AGENTS.md`, `desktop/capabilities`, `desktop/src/launch`, `desktop/src/menu`, `desktop/src/updates.rs`, `packaging`, `tests/e2e/native`
**Related:** LLP 0104, LLP 0202, LLP 0209

## Properties

| Id | Statement | Check | Status |
|---|---|---|---|
| `0500/desktop` | Every claimed desktop target can install, edit, save, recover and upgrade through its own supported host. (Step 3) | — | unmeasured |

## Implementation

1. Build a per-host capability table for macOS, Linux GTK and Windows. Prove view admission before filling in each adapter. On a blocked host preserve the smallest reproducer, independent fallback and unresolved parity rows.
2. Replace Tauri services for windows, file associations, scoped paths, deep links, menu ownership, fonts, system state, credential storage, local network and updater. Rebuild package channels, signing and rollback in test environments.

## Verification

3. Install cleanly on each OS, open by association, test keyboard and IME, split and close windows, deny access and restart. Reopen a saved copy elsewhere. Exercise invalid update and rollback without publishing. A web fallback cannot pass a native desktop row.
