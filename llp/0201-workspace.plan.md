# LLP 0201: Build the workspace, navigation and accessible chrome

**Type:** Plan
**Status:** Planned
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
