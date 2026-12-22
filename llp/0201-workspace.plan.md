# LLP 0201: Build the workspace, navigation and accessible chrome

**Type:** Plan
**Status:** Active
**Governs:** `engine/fig-document.mjs`, `engine/mac-host.mjs`, `app/app.contract`, `app/modules/workspace/`, `tools/file/web.mjs`, `tools/native.py`, `tools/native/Witness.swift`, `evidence/0201.md`
**Source:** `src/App.vue`, `src/views/WorkspaceView.vue`, `src/app/tabs`, `packages/theme`, `packages/vue/src/editor/commands`, `packages/vue/src/i18n/locale.ts`, `tests/e2e/app`, `tests/e2e/keyboard`
**Related:** LLP 0103

## Properties

| Id | Statement | Check | Status |
|---|---|---|---|
| `0201/workspace` | Workspace navigation and command availability match the active document, focus, locale and permissions. (Step 3) | — | unmeasured |

## Implementation

1. Map routes and launch modes to Exact views. Build home, recents, onboarding, demo, tabs, split views, settings, dialogs, theme and keyboard help. Translate tokens to Forma. Share the action registry across toolbar, palette, context and native menus.
2. Port the command predicates, active-view routing and text-field shortcut exclusions. Support all 12 locales, RTL, formatting, contrast, reduced motion, keyboard navigation, focus return and responsive drawer/HUD states.

## Verification

3. Open two files, split one, focus a field, invoke undo and close the dirty tab. Compare menu availability and focus at each step. Exercise Arabic RTL, long German labels, keyboard-only operation, touch layout and a screen reader. Check back navigation and stale deep links.

## Proof

[Local tab and command evidence](../evidence/0201.md) covers the first part of step 1. Home starts a blank design, opens local files and lists recent entries. The browser tracks saved copies across windows and macOS distinguishes matching names by folder. Both hosts show up to ten recent files and keep distant rectangles in view on unframed pages. Home and local FIG tabs share the Exact toolbar. The providers retain each document’s engine, history and selection. The browser checks active-tab visibility during overflow. Both host tests exercise toolbar Undo during the first coordinate edit. Step 3 and the overall property remain unmeasured.

Next in step 1, implement the demo and onboarding launch modes. Add the searchable New tab and recent-file settings. Add split views, the shared command registry, Forma styling, settings, help and a Save / Discard / Cancel dialog. Continue with step 2 and the complete step 3 matrix.

On macOS arm64, `cd app && exact verify` stops with `verify.incomplete` at `@local/workspace/drawing-view.activate`. The hostless walk lacks a provider. Exercise the built hosts and retry the walk when a local command provider is available.
