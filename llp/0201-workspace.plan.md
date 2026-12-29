# LLP 0201: Build the workspace, navigation and accessible chrome

**Type:** Plan
**Status:** Active
**Governs:** `app/modules/workspace/web/previews.mjs`, `app/modules/workspace/web/style.mjs`, `app/modules/workspace/web/locale.mjs`, `app/modules/workspace/web/index.mjs`, `engine/fig-worker.mjs`, `app/modules/workspace/module.contract`, `app/modules/workspace/macos/Workspace.swift`, `app/modules/workspace/macos/Board.swift`, `app/modules/workspace/macos/Engine.swift`, `tools/file/geometry.mjs`, `engine/projection.mjs`, `engine/worker.mjs`, `engine/session.mjs`, `tools/session/suite.mjs`, `tools/archive/controls.mjs`, `tools/file.py`, `engine/palette.mjs`, `engine/fig-document.mjs`, `engine/mac-host.mjs`, `app/app.contract`, `app/app.forma`, `app/app.json`, `app/modules/workspace/`, `tools/file/web.mjs`, `tools/file/locale.mjs`, `tools/native.py`, `tools/native/Witness.swift`, `evidence/0201.md`, `evidence/workspace-scenario-host.png`
**Source:** `packages/core/src/editor/bridges/frames.ts`, `packages/core/tests/editor/bridges/frames.test.ts`, `src/app/shell/keyboard/registry.ts`, `src/app/shell/menu/save-actions.ts`, `packages/vue/src/editor/keyboard/guard.ts`, `src/app/shell/document-drop.ts`, `tests/e2e/app/document-drop.spec.ts`, `src/components/settings/layout/SettingsResetButton.vue`, `packages/vue/src/i18n/messages/panels/libraries.ts`, `src/components/home/document/DocumentEntry.vue`, `src/app/shell/menu/shell.ts`, `packages/core/src/figma-api/page-backgrounds.ts`, `packages/core/src/canvas/page/background.ts`, `src/app/shell/theme.ts`, `src/components/shell/AppMenu.vue`, `src/components/ui/menu/AppMenubarRoot.vue`, `src/app/demo/document.ts`, `tests/e2e/app/menu.spec.ts`, `tests/app/tabs/address.test.ts`, `tests/e2e/app/closed-documents.spec.ts`, `src/components/ui/list/useScrollOverflow.ts`, `tests/e2e/app/tabs/overflow.spec.ts`, `src/app/i18n/date.ts`, `src/components/tabs/TabBarPreview.vue`, `src/components/tabs/useTabBarPreview.ts`, `src/app/tabs/preview/cover.ts`, `src/theme/tabs/preview.ts`, `tests/e2e/app/tabs/preview.spec.ts`, `tests/e2e/app/unsaved-changes.spec.ts`, `src/app/tabs/state.ts`, `tests/e2e/app/tabs/close.spec.ts`, `src/components/canvas/CanvasSplitNode.vue`, `src/app/shell/keyboard/actions.ts`, `src/components/editor/WorkspacePill.vue`, `tests/e2e/panels/basic.spec.ts`, `src/app/shell/layout-storage.ts`, `src/components/LayerTree/LayerTree.vue`, `src/app.css`, `src/app/shell/interface-scale.ts`, `src/components/EditorCanvas.vue`, `tests/e2e/settings/interface-scale.webkit.spec.ts`, `tests/e2e/settings/motion.spec.ts`, `src/app/shell/motion/index.ts`, `src/components/MobileHud/MobileFileMenu.vue`, `src/components/MobileHud/MobileHud.vue`, `src/components/MobileHud/MobileUndoRedo.vue`, `src/components/MobileHud/context.ts`, `src/components/editor/EditorWorkspace.vue`, `src/components/MobileDrawer.vue`, `src/router.ts`, `src/app/tabs/address.ts`, `packages/vue/src/editor/menu-model/command-groups.ts`, `packages/vue/src/editor/commands/view.ts`, `packages/core/src/editor/pages/viewports.ts`, `packages/core/src/kiwi/fig/session/document-state.ts`, `packages/scene-graph/src/graph.ts`, `packages/core/src/editor/pages.ts`, `packages/core/tests/editor/pages/navigation.test.ts`, `packages/core/src/editor/types.ts`, `src/app/editor/panes/registry.ts`, `src/components/LayersPanel.vue`, `src/components/PropertiesPanel.vue`, `src/components/properties/PositionSection.vue`, `packages/vue/src/i18n/messages/panels.ts`, `packages/vue/src/i18n/messages/slides.ts`, `src/app/ai/models/settings/onboarding/dialog.ts`, `src/components/settings/ai-setup/AISetupDialog.vue`, `tests/e2e/settings/ai-setup-first-run.spec.ts`, `src/app/demo`, `public/demo.fig`, `tests/app/demo`, `tests/e2e/canvas/demo-workspace.spec.ts`, `src/App.vue`, `src/views/WorkspaceView.vue`, `src/app/tabs`, `src/app/document/close/controller.ts`, `src/components/document/UnsavedChangesDialog.vue`, `src/theme/document/close.ts`, `packages/theme/src/button/button.ts`, `tests/app/document/close/controller.test.ts`, `src/app/editor/panes`, `src/app/shell/menu/actions/editor.ts`, `src/app/settings/dialog.ts`, `src/app/shell/menu/save-actions.ts`, `tests/app/document/io/source/actions.test.ts`, `src/app/shell/menu/actions/tabs.ts`, `src/app/shell/menu/files.ts`, `packages/vue/src/primitives/CommandPalette/CommandPaletteRoot.vue`, `tests/app/tabs/create.test.ts`, `tests/app/tabs/open/file/dedup.test.ts`, `src/app/shell/menu/schema/index.ts`, `src/app/shell/menu/schema/file.ts`, `src/app/shell/menu/schema/view.ts`, `src/app/shell/menu/schema/help.ts`, `src/app/shell/menu/help.ts`, `src/constants.ts`, `packages/docs/reference/keyboard-shortcuts.md`, `src/app/shell/menu/schema/edit.ts`, `packages/vue/src/editor/commands/edit.ts`, `packages/vue/src/editor/commands/registry.ts`, `packages/vue/src/editor/keyboard/focus.ts`, `src/app/shell/commands/focused.ts`, `packages/vue/tests/editor/commands/shortcut.test.ts`, `src/app/shell/menu/app-menu.ts`, `src/components/commands/CommandPalette.vue`, `packages/vue/src/primitives/CommandPalette/useCommandPalette.ts`, `packages/vue/src/shared/search/fuzzy.ts`, `packages/vue/tests/shared/search/fuzzy.test.ts`, `packages/vue/tests/primitives/CommandPalette/useCommandPalette.test.ts`, `tests/e2e/app/command-palette.spec.ts`, `tests/app/shell/menu/schema.test.ts`, `tests/app/shell/menu/shortcut.test.ts`, `src/components/canvas/CanvasPaneHeader.vue`, `src/components/editor/ZoomDropdown.vue`, `packages/core/src/editor/viewport/actions.ts`, `packages/vue/src/editor/keyboard/shortcuts.ts`, `packages/core/tests/editor/viewport.test.ts`, `tests/app/editor/panes.test.ts`, `tests/e2e/canvas/split-views.spec.ts`, `src/components/home/HomeLayout.vue`, `src/components/home/HomeWorkspace.vue`, `src/components/home/recent/RecentFilesSection.vue`, `tests/app/recent-files/store.test.ts`, `tests/app/recent-files/view.test.ts`, `src/components/home/search/HomeSearchActions.vue`, `packages/vue/src/editor/viewport-kind/use.ts`, `src/components/ui/input/AppInput.vue`, `packages/theme/src/input/input.ts`, `tests/e2e/app/recent-files.spec.ts`, `src/app/recent-files`, `src/app/i18n/direction.ts`, `src/app/settings/preferences/store.ts`, `tests/e2e/settings/general.spec.ts`, `src/components/settings/general/GeneralSettingsPanel.vue`, `src/components/ui/input/PresetNumberField.vue`, `tests/app/settings/preferences/store.test.ts`, `packages/theme`, `packages/theme/src/tokens.css`, `src/theme/overlay.ts`, `src/theme/toolbar.ts`, `src/theme/tabs/bar.ts`, `src/components/tabs/TabBar.vue`, `src/theme/command-palette.ts`, `src/app/settings/theme.ts`, `tests/app/settings/theme.test.ts`, `packages/vue/src/editor/commands`, `packages/vue/src/i18n/locale.ts`, `packages/vue/src/i18n/messages/files.ts`, `packages/vue/src/i18n/messages/menu.ts`, `packages/vue/src/i18n/messages/tools.ts`, `packages/vue/src/i18n/messages/commands.ts`, `packages/vue/src/i18n/messages/settings.ts`, `packages/vue/src/i18n/messages/ai.ts`, `packages/vue/src/i18n/locales`, `packages/vue/tests/i18n/locale.test.ts`, `tests/e2e/app`, `tests/e2e/keyboard`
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

## SDK verification

On macOS with Exact `d877907df3`, all six appearance cases pass after
applying the saved scheme to the session and checking the settings dialog
at its captured size. Opening a new design before the editing cases keeps
their recovery draft out of the new-document check. WebKit and Chromium
pass the saturation drag at 131 of 250 pixels.

Clicking Mono on a top-level board selects Card. The keyboard checks
still follow the full chain from Mono through Card to Board. On macOS
the board keeps the pointer location after a nested click so Command
can change the hover target without another mouse move. A plain click
on a member of a selection spanning parents keeps the selection intact.

The web and macOS viewport probes check editable positions for movable
layers, mixed coordinates and read-only positions for rotated children.
The macOS trials share preferences and isolate document recovery records.
The web probe also checks that hovering a selected layer preserves its
highlight. These checks run in the background with disposable documents.

## Proof

[Canvas letter shortcuts and closed-section Tab](../evidence/0201.md#canvas-letter-shortcuts-and-closed-section-tab) covers typed Latin shortcuts, non-Latin fallback and sibling navigation without opening the section to pointer selection on web.

[Local tab and command evidence](../evidence/0201.md) covers the first part of step 1. Home starts a blank design, opens local files and lists recent entries. The browser tracks saved copies across windows and macOS distinguishes matching names by folder. Both hosts default to ten recent files and keep distant rectangles in view on unframed pages. Home and local FIG tabs share the Exact toolbar. The providers retain each document’s engine, history and selection. The browser checks active-tab visibility during overflow. Both host tests exercise toolbar Undo during the first coordinate edit. Step 3 and the overall property remain unmeasured.

[Offline tour evidence](../evidence/0201.md#offline-tour) covers the local eight-chapter preview on both hosts and direct web launch. [Narrow web checks](../evidence/0201.md#narrow-web-tour) cover both sides of the 900 px breakpoint and returning to the editor. [Direct WebKit launch](../evidence/0201.md#direct-webkit-launch) covers the nested entry and return to editing. Full tour editing, continuous navigation and theme following remain open.

[First-run evidence](../evidence/0201.md#first-run-welcome) covers dismissal, persistence, the offline tour and the demo entry. [Modal checks](../evidence/0201.md#demo-welcome-after-loading) cover focus and Escape after the tour loads. Guided AI setup and configured-provider detection stay with 0401. Cloud remains deferred.

[Searchable New tabs](../evidence/0201.md#searchable-new-tabs) cover separate searches, focus and creating a local design in place. Full path matching, inactive tab close controls and responsive search remain open.

[Recent-file settings](../evidence/0201.md#recent-file-settings) cover the local preference on Home and New tabs. [Done and preset selection](../evidence/0201.md#done-and-preset-selection) cover saving a draft on close and identifying the selected preset without color. The general settings shortcut and the remaining panels are open.

[First web split](../evidence/0201.md#first-web-split) covers two side-by-side canvases sharing one document with independent selections, resizing and close. [Canvas activation checks](../evidence/0201.md#canvas-activation) cover pending coordinate edits and first-click selection. The source supports four panes and independent cameras. The overall property stays unmeasured.

[First macOS split](../evidence/0201.md#first-macos-split) covers the same two document attachments in AppKit. [Header checks](../evidence/0201.md#active-pane-accessibility) verify native accessibility selection and value. In a background launch on macOS arm64, the initial `python3 tools/native.py` split probe sent synthetic events through NSWindow and the divider did not move. Window hit testing and direct mouse handler checks passed. Verify a physical drag in a foreground window before claiming end-to-end pointer routing.

[Split down](../evidence/0201.md#split-down) covers two stacked canvases on web and macOS with per-tab direction and size. Both split rows remain different pending independent zoom and shared menus.

[Nested views](../evidence/0201.md#nested-views) covers splitting the active pane up to four views, resizing individual branches and closing active or inactive views on both hosts. [Loading checks](../evidence/0201.md#divider-drag-during-file-open) cover returning to an unsaved browser tab after attempting to resize during file open. Automatic fitting is the initial mode.

[Web pane zoom](../evidence/0201.md#web-pane-zoom) covers centered keyboard zoom, presets, Fit page, camera inheritance and selection in a zoomed pane. [Distant layer checks](../evidence/0201.md#web-fit-and-zoom-limits) cover framed siblings and zooming out below 2%. The web split row remains different pending shared menu routing. Wheel, pan, pinch and touch belong to 0203.

[macOS pane zoom](../evidence/0201.md#macos-pane-zoom) covers AppKit presets, shortcuts, split inheritance, tab return, dragging and fitting distant layers. Both split rows remain different pending the shared menu path.

[Shared View menu](../evidence/0201.md#shared-view-menu) covers the two split commands and their availability on both hosts. The menu replaces the split controls in each provider. The split rows remain different because new views in automatic mode still fit their own region and zoom menus activate on selection.

[View zoom commands](../evidence/0201.md#view-zoom-commands) cover 100%, Fit, In and Out for the active pane on both hosts. Fit uses the existing automatic page sizing. Selection and frame targeting, source viewport insets and additional shortcut aliases remain open.

[View command registry](../evidence/0201.md#view-command-registry) covers the six View commands. Contract derives the menu, keyboard order and dispatch guard from the same entries. The providers still handle canvas shortcuts and enforce document and pane constraints.

[Command palette](../evidence/0201.md#command-palette) covers label search, availability, execution and dismissal for the six View actions. [Shortcut checks](../evidence/0201.md#palette-shortcut-and-focus-return) cover ordinary editor clicks and dismissal after opening from View. Other groups, page navigation and full accessibility checks remain open.

[Shared history commands](../evidence/0201.md#shared-history-commands) covers Undo and Redo in the toolbar and command palette. Both read the active document’s history. The palette groups Edit before View and skips disabled items during keyboard navigation. [Short-window checks](../evidence/0201.md#reopening-a-scrolled-palette) verify the selected row is visible on reopening and [when changing the query](../evidence/0201.md#filtering-a-scrolled-palette).

[Closing unsaved tabs](../evidence/0201.md#closing-unsaved-tabs) covers Save, Discard and Cancel for the active tab. Save uses the existing local copy flow. [Modal checks](../evidence/0201.md#close-prompt-and-save-panel) cover palette shortcuts and the foreground macOS sheet.

[Keyboard help](../evidence/0201.md#keyboard-help) adds the Help group to Commands and a local shortcut reference for the ported editor.

[Palette theme](../evidence/0201.md#palette-theme) covers shared Forma colors for Commands and Keyboard Shortcuts in the system appearance.

[Unsaved changes theme](../evidence/0201.md#unsaved-changes-theme) covers the close prompt and its three actions in both appearances.

[File search theme](../evidence/0201.md#file-search-theme) covers the search field, Clear button and empty search results in both appearances on Home and New tabs.

[Home and New tab theme](../evidence/0201.md#home-and-new-tab-theme) covers the workspace background, actions, recent files, empty state and footer.

[Welcome theme](../evidence/0201.md#welcome-theme) covers first run, direct demo entry and the retry message after a tour launch failure.

[General settings theme](../evidence/0201.md#general-settings-theme) covers presets, custom values, validation and storage errors.

[Toolbar and document tabs](../evidence/0201.md#toolbar-and-document-tabs) covers active, disabled and tour states.

[View menu theme](../evidence/0201.md#view-menu-theme) covers both appearances and navigation at the four-pane limit.

[History shortcuts](../evidence/0201.md#history-shortcuts) covers canvas Undo, both Redo shortcuts and text-field exclusions across tab switches.

[View shortcuts](../evidence/0201.md#view-shortcuts) covers step zoom, 100%, Fit page and Split right on the focused canvas.

[Palette focus after View commands](../evidence/0201.md#palette-focus-after-view-commands) covers returning to the active canvas after splitting or zooming, including at the zoom limit.

[Palette focus after history commands](../evidence/0201.md#palette-focus-after-history-commands) covers Undo and Redo by keyboard and pointer, including returning from another document.

[Palette shortcut hints](../evidence/0201.md#palette-shortcut-hints) covers the seven supported canvas bindings and their correspondence with the keyboard guide.

[Ranked command search](../evidence/0201.md#ranked-command-search) covers fuzzy matching within the current Edit, View and Help groups on both hosts.

[Commands from the inspector](../evidence/0201.md#commands-from-the-inspector) covers web keyboard navigation, dismissal to the originating coordinate field and Undo returning focus to the drawing.

[Empty command search](../evidence/0201.md#empty-command-search) covers the web status element during typing, consecutive misses and clearing, plus settled macOS results. VoiceOver announcements still need a separate check.

[Mac canvas command shortcut](../evidence/0201.md#mac-canvas-command-shortcut) covers Cmd+K from the focused board and dialog priority.

[File commands](../evidence/0201.md#file-commands) covers New Design and New Tab with an unsaved document.

[Close Tab](../evidence/0201.md#close-tab) covers the active document, unsaved changes and reopening a saved copy.

[Open a local FIG](../evidence/0201.md#open-a-local-fig) covers picker cancellation, opening alongside unsaved work and the 12-result limit.

[Adjacent tabs](../evidence/0201.md#adjacent-tabs) covers both directions from designs, including Home and picker destinations.

[Save Copy](../evidence/0201.md#save-copy) covers saving the active design, a failed write, retry and reopening. [Foreground file panels](../evidence/0201.md#foreground-file-panels) covers the AppKit sheet transition for Open… and Save Copy.

[Settings from Commands](../evidence/0201.md#settings-from-commands) covers dialog priority, focus return and the recent file limit while editing a design.

[Returning to Home](../evidence/0201.md#returning-to-home) covers keyboard focus after tab navigation and closing the last design.

[Home startup focus](../evidence/0201.md#home-startup-focus) covers returning launches, early keyboard input, Welcome dismissal and failed demo recovery.

[Dialog focus after a save](../evidence/0201.md#dialog-focus-after-a-save) covers returning to search when the opener disappears and preserving focus on a surviving Home or New tab button.

[Escape from View](../evidence/0201.md#escape-from-view) covers returning focus to the menu button on both hosts.

[Native save behind a sheet](../evidence/0201.md#native-save-behind-a-sheet) covers Commands and Settings during a delayed save on macOS.

[Locale selection](../evidence/0201.md#locale-selection) covers startup preference order, language and script matching, English fallback and the first translated file search prompt.

[Language preference](../evidence/0201.md#language-preference) covers the selector, macOS search and Commands focus after Done and Escape, the visible prompt after clearing a query, session changes when web storage fails and local persistence.

[Localized search results](../evidence/0201.md#localized-search-results) covers Clear and no results on Home and New tab, including [wrapping long queries](../evidence/0201.md#long-search-messages) and background macOS checks.

[Recent files translations](../evidence/0201.md#recent-files-translations) covers the heading, empty title and host-specific guidance on Home and New tab.

[Removing recent files](../evidence/0201.md#removing-recent-files) covers the translated action, its accessible name, wrapping duplicate-file details and preservation of saved copies.

[Recent file locations](../evidence/0201.md#recent-file-locations) covers the browser copy number and Mac location in the list, search and removal label.

[Home document actions](../evidence/0201.md#home-document-actions) covers narrow layouts and localized New design and Open on Home and New tab.

[Settings and tour buttons](../evidence/0201.md#settings-and-tour-buttons) covers localized entry points on Home and New tab.

[Home and New tab introductions](../evidence/0201.md#home-and-new-tab-introductions) covers the local heading, picker heading and FIG instructions.

[Toolbar navigation labels](../evidence/0201.md#toolbar-navigation-labels) covers Home, the new tab button and existing picker tabs across language changes.

[Toolbar file actions](../evidence/0201.md#toolbar-file-actions) covers translated Open and Close controls, file selection and the dirty-tab prompt.

[Editing and history labels](../evidence/0201.md#editing-and-history-labels) covers Rectangle, Undo and Redo on the toolbar and history commands in search and keyboard help.

[View command labels](../evidence/0201.md#view-command-labels) covers the View menu, command search, keyboard help and wrapping search results.

[File command labels](../evidence/0201.md#file-command-labels) covers the eight File commands, Save Copy button and translated group headings.

[Command palette and shortcut help](../evidence/0201.md#command-palette-and-shortcut-help) covers translated controls, search, empty results, help and keyboard focus.

[General settings labels](../evidence/0201.md#general-settings-labels) covers the dialog, recent file limit, validation and live language changes.

[Unsaved changes labels](../evidence/0201.md#unsaved-changes-labels) covers the warning, filename and localized choices for a dirty tab.

[Welcome labels](../evidence/0201.md#welcome-labels) covers first launch, demo entry and recovery when the offline tour fails to open.

[Tour toolbar labels](../evidence/0201.md#tour-toolbar-labels) covers translated navigation, wraparound and return to Home.

[Document status labels](../evidence/0201.md#document-status-labels) covers live translation of active and inactive tabs, undo and redo, and names containing status text.

[Browser copy labels](../evidence/0201.md#browser-copy-labels) covers browser storage guidance, numbered options, the save confirmation and downloading a selected copy after switching languages.

[Browser copy failures](../evidence/0201.md#browser-copy-failures) covers aborted writes, read and storage failures, retry and recovery after a committed write.

[Editor counts](../evidence/0201.md#editor-counts) covers live revision and node formatting.

[Browser panel labels](../evidence/0201.md#browser-panel-labels) covers Layers, Design, Position, empty selection and edits across language changes.

[Canvas and split view names](../evidence/0201.md#canvas-and-split-view-names) covers the zoom menu, activation and close controls, browser separators and live language changes.

[Mac divider controls](../evidence/0201.md#mac-divider-controls) covers keyboard resizing, accessibility actions and nested limits.

[Document operation messages](../evidence/0201.md#document-operation-messages) covers language changes during work, the Mac filename warning and recovery.

[Mac Save Copy labels](../evidence/0201.md#mac-save-copy-labels) covers the prompt, warning and suggested filename before presentation.

[Browser FIG open failures](../evidence/0201.md#browser-fig-open-failures) covers unsupported files, damaged archives, language changes and recovery.

[Browser copy filenames](../evidence/0201.md#browser-copy-filenames) covers the language at Save Copy, downloading an earlier copy and reopening after reload.

[Browser worker startup](../evidence/0201.md#browser-worker-startup) covers a missing worker during file open, unsaved edits and retry.

[Arabic Settings mirroring](../evidence/0201.md#arabic-settings-mirroring) covers the preference, row order, reset, persistence and browser storage failure.

[Arabic Home and New tab](../evidence/0201.md#arabic-home-and-new-tab) covers mirrored search, recent files, separate queries and focus after changing the preference.

[Arabic welcome and unsaved changes](../evidence/0201.md#arabic-welcome-and-unsaved-changes) covers both dialogs, focus, dismissal and save choices.

[Arabic Home and Settings text](../evidence/0201.md#arabic-home-and-settings-text) covers label direction, punctuation and numeric input.

[Arabic Commands and keyboard help](../evidence/0201.md#arabic-commands-and-keyboard-help) covers search, keyboard labels and dismissal.

[Arabic View menu](../evidence/0201.md#arabic-view-menu) covers alignment, keyboard focus, zoom and split actions.

[Arabic toolbar and tabs](../evidence/0201.md#arabic-toolbar-and-tabs) covers tab overflow, adjacent selection, keyboard activation and tour controls.

[Arabic browser copy footer](../evidence/0201.md#arabic-browser-copy-footer) covers selection, downloads, opt-out and narrow errors.

[Arabic editor panels and status](../evidence/0201.md#arabic-editor-panels-and-status) covers panel alignment, page names, revision and node counts.

[Keyboard tab selection](../evidence/0201.md#keyboard-tab-selection) covers directional keys, wrapping, first and last tabs, and focus after selection.

[Search focus after Clear](../evidence/0201.md#search-focus-after-clear) covers the separate Clear button on Home and New tab.

[Holding Enter on mirror reset](../evidence/0201.md#holding-enter-on-mirror-reset) covers repeated activation and release in Settings.

[Returning from Home Settings](../evidence/0201.md#returning-from-home-settings) covers the opener, search, custom field and tab focus.

[Search direction](../evidence/0201.md#search-direction) covers the Home, picker and Commands fields, the cancel control and directional editing.

[Settings footer](../evidence/0201.md#settings-footer) covers scrolling, validation and persistent actions.

[Resizing with Commands open](../evidence/0201.md#resizing-with-commands-open) covers tab visibility and focus after dismissal.

[Save Copy focus](../evidence/0201.md#save-copy-focus) covers keyboard reachability in seven languages.

[German Home heading](../evidence/0201.md#german-home-heading) covers word wrapping and action placement.

[Compact command search](../evidence/0201.md#compact-command-search) covers the visible prompt and accessible name.

[Toolbar focus after updates](../evidence/0201.md#toolbar-focus-after-updates) covers saves, further resizes and returning from Settings.

[Narrow shortcut guide](../evidence/0201.md#narrow-shortcut-guide) covers wrapped shortcut rows.

[Page discovery](../evidence/0201.md#page-discovery) covers ordered public page IDs before loading page content.

[Page visits](../evidence/0201.md#page-visits) covers per-view session navigation and shared edits.

[FIG worker pages](../evidence/0201.md#fig-worker-pages) covers adjacent page requests and per-pane projections.

[Web page navigation](../evidence/0201.md#web-page-navigation) covers focused canvas shortcuts, drawing and selection on different pages.

[Mac page navigation](../evidence/0201.md#mac-page-navigation) covers background AppKit page changes and a saved copy.

[Page commands](../evidence/0201.md#page-commands) covers the View menu, Commands and the pending-edit queue.

[Unsupported page notice](../evidence/0201.md#unsupported-page-notice) covers the localized refusal on both hosts.

[History focus](../evidence/0201.md#history-focus) covers the web fallback, Mac palette regression and outstanding Mac Tab behavior.

[Mac history and page keys](../evidence/0201.md#mac-history-and-page-keys) covers pending page changes after Mac history actions.

[Workspace acceptance](../evidence/0201.md#workspace-acceptance) covers the two-file sequence and the limits of simulated input.

[Mac page menu queue](../evidence/0201.md#mac-page-menu-queue) covers rapid page commands from the View menu.

[Compact workspace](../evidence/0201.md#compact-workspace) covers the narrow web drawer, inspector and focus at the mobile breakpoint.

[Drawer height](../evidence/0201.md#drawer-height) covers drag, cancellation, keyboard height and localized navigation.

[Mobile history](../evidence/0201.md#mobile-history) covers compact Undo and Redo during canvas and inspector edits.

[Mobile files](../evidence/0201.md#mobile-files) covers the local menu, chooser, saved copy and fit command.

[Document language](../evidence/0201.md#document-language) covers HTML language, mirroring and canvas direction.

[Motion preference](../evidence/0201.md#motion-preference) covers the preference and web policy.

[Interface scale](../evidence/0201.md#interface-scale) covers web panel layout, pointer deltas and compact File menu text under root font changes.

[Web size preference](../evidence/0201.md#web-size-preference) covers localized web Settings, restart, reset and failed storage.

[Canvas anchor](../evidence/0201.md#canvas-anchor) covers the active web workspace when scaling leaves the drawing visible.

[Layer scroll](../evidence/0201.md#layer-scroll) covers partial rows, selection and clamping on web.

[Sidebar widths](../evidence/0201.md#sidebar-widths) covers desktop defaults and automatic constraints.

[Saved sidebar layout](../evidence/0201.md#saved-sidebar-layout) covers the two web storage records and width constraints.

[Sidebar handles](../evidence/0201.md#sidebar-handles) covers desktop web resizing and per-side persistence.

[Toggle UI](../evidence/0201.md#toggle-ui) covers desktop web canvas keys, panel recovery and per-tab state.

[Toggle command](../evidence/0201.md#toggle-command) covers the localized shared web command and unsupported states.

[Mac panel toggle](../evidence/0201.md#mac-panel-toggle) covers the shared command, inspector, pane headers and per-document recovery on Mac.

[Mac drawing position](../evidence/0201.md#mac-drawing-position) covers drawing position, per-pane zoom and explicit refitting on Mac.

[Inactive tabs](../evidence/0201.md#inactive-tabs) covers closing a clean background document or picker by id on web and Mac.

[Inactive unsaved tabs](../evidence/0201.md#inactive-unsaved-tabs) covers targeted close prompts, cancellation and write failures on both hosts.

[Middle click](../evidence/0201.md#middle-click) covers the web mouse action and a hostless test limitation.

[Web tab previews](../evidence/0201.md#web-tab-previews) covers web hover, keyboard display, current-page images and localized edit times.

[Web tab overflow](../evidence/0201.md#web-tab-overflow) covers paging toward hidden tabs and preserving keyboard previews while the strip scrolls.

[Closed web documents](../evidence/0201.md#closed-web-documents) covers disposal on close and cleanup after a partially decoded file.

[Web launch history](../evidence/0201.md#web-launch-history) covers stale tab ids at both local entries, reload and browser history.

[Edit menu history](../evidence/0201.md#edit-menu-history) covers shared Undo and Redo availability, keyboard navigation and focus return.

[File menu actions](../evidence/0201.md#file-menu-actions) covers shared menus, eight local file actions and dialog return.

[Help menu shortcuts](../evidence/0201.md#help-menu-shortcuts) covers direct keyboard help and return to the Help button.

[Tour command](../evidence/0201.md#tour-command) covers opening the offline tour from Help and Commands without replacing an edited document.

[Menu keyboard navigation](../evidence/0201.md#menu-keyboard-navigation) covers movement between open menus and Enter key repeat.

[Web editor appearance](../evidence/0201.md#web-editor-appearance) covers system appearance in web drawing controls and unchanged document pixels.

[Queued coordinates](../evidence/0201.md#queued-coordinates) covers rapid field updates, rebasing and ordered Undo.

[Web theme preference](../evidence/0201.md#web-theme-preference) covers Auto, Light and Dark preferences for the browser.

[Web page backgrounds](../evidence/0201.md#web-page-backgrounds) covers per-pane solid paint, split page visits and appearance changes.

[Coordinate history order](../evidence/0201.md#coordinate-history-order) covers a history command between two queued field edits.

[Mac page backgrounds](../evidence/0201.md#mac-page-backgrounds) covers solid page paints in Mac drawing panes.

[Mac theme preference](../evidence/0201.md#mac-theme-preference) covers the Mac window appearance and persistence.

[Reset appearance](../evidence/0201.md#reset-appearance) covers restoring Auto from General settings.

[Theme commands](../evidence/0201.md#theme-commands) covers palette actions for Light, Dark and Auto.

[View theme choices](../evidence/0201.md#view-theme-choices) covers checked View actions and menu navigation on short displays.

[Recent file menu](../evidence/0201.md#recent-file-menu) covers per-entry context actions and preserving local copies.

[Recent actions button](../evidence/0201.md#recent-actions-button) covers opening the same menu from a named button and returning focus.

[Recent file layouts](../evidence/0201.md#recent-file-layouts) covers responsive local file cards and list mode.

[Remember recent file layout](../evidence/0201.md#remember-recent-file-layout) covers persistence of Grid and List preferences.

[Reset animations](../evidence/0201.md#reset-animations) covers restoring Follow system, focus and unavailable storage.

[Mirror reset keyboard access](../evidence/0201.md#mirror-reset-keyboard-access) covers Tab access and the native Space repeat probe.

[Explain interface mirroring](../evidence/0201.md#explain-interface-mirroring) covers the description of interface and canvas direction in Arabic.

[General settings keyboard access](../evidence/0201.md#general-settings-keyboard-access) covers forward and reverse keyboard access and Mac preset traversal.

[Home keyboard access](../evidence/0201.md#home-keyboard-access) covers keyboard navigation from search through Home and recent actions.

[Dialog keyboard access](../evidence/0201.md#dialog-keyboard-access) covers Welcome, shortcut help, unsaved choices and failed demo focus.

[Missing-font notice focus](../evidence/0201.md#missing-font-notice-focus) covers returning to the canvas when the notice disappears behind Settings.

[Workspace menu availability](../evidence/0201.md#workspace-menu-availability) checks File and Edit through split, undo, cancel and discard.

[Toolbar keyboard access](../evidence/0201.md#toolbar-keyboard-access) covers the tab strip, command buttons, history and tour controls.

[Arabic punctuation](../evidence/0201.md#arabic-punctuation) checks visual order in the two Open labels, Home hint and limit validation.

[Search selection after Cancel](../evidence/0201.md#search-selection-after-cancel) covers text entry and selection after a canceled middle-click close.

[Background close focus](../evidence/0201.md#background-close-focus) covers web focus after middle-click close and fallback when the focused row disappears.

[Mac search after Cancel](../evidence/0201.md#mac-search-after-cancel) covers focus after Cancel and Escape in the Mac close prompt.

[Workspace accessibility tree](../evidence/0201.md#workspace-accessibility-tree) checks accessible names and states for two documents and the Edit menu.

[Foreground Mac checks](../evidence/0201.md#foreground-mac-checks) covers sheet priority, focus return and real file panels, plus the rest of the Mac suite.

The user ran the VoiceOver, Shift+Tab and held Space checks by hand and reported that they looked good. See [Manual Mac checks](../evidence/0201.md#manual-mac-checks). This plan is no longer blocked. Step 2 still has remaining chrome checks. [Web launch history](../evidence/0201.md#web-launch-history) covers back navigation and stale tab links. Room and Cloud links stay with their own plans. Step 3 still needs a physical touch pass. Keep the property unmeasured until then. LLP 0205 and LLP 0206 can continue independently.

[Mac background dialog resize](../evidence/0201.md#mac-background-dialog-resize) isolates capture clipping without the workspace module. Recheck on upstream and in a manual foreground trial before drawing conclusions about interactive use.

On macOS arm64 with Exact 157af20c, applying dynamic direction to the Settings column passed `exact check web` but `exact test` stopped before the launch test with `style-binding.control-inheritance`. Explicit row order and text alignment passed. For host triage isolate a column with one select and compare static and dynamic direction under the same checks before proposing an upstream issue.

Wording, punctuation and unusual right-to-left cases moved to [the localization audit](0502-release.plan.md#localization-audit). Continue with the remaining command surfaces, accessibility and the complete step 3 matrix.

On macOS arm64, `cd app && exact verify` stops with `verify.incomplete` at `@local/workspace/drawing-view.resolveClose` (previously `drawing-view.setRecentLimit`). The hostless walk lacks a provider. Exercise the built hosts and retry the walk when a local command provider is available.

[Wait for the welcome dialog before keyboard input](../evidence/0201.md#wait-for-the-welcome-dialog-before-keyboard-input) records a WebKit file chooser race and six isolated repeats. Check the full replay for the separate canvas focus timeout.

[Wait for canvas focus before editing after a tab switch](../evidence/0201.md#wait-for-canvas-focus-before-editing-after-a-tab-switch) reproduces the later WebKit timeout at revision 13 by holding the focus frame.

[Keep commands made before the workspace starts](../evidence/0201.md#keep-commands-made-before-the-workspace-starts) fixes a web page that stayed busy after a click during loading.

[Keep a focused close button in view](../evidence/0201.md#keep-a-focused-close-button-in-view) covers toolbar resizing in English and Arabic.

[Start the tour behind an opening design](../evidence/0201.md#start-the-tour-behind-an-opening-design) covers a first visit on a slow connection.

[Interface text contrast](../evidence/0201.md#interface-text-contrast) checks the web screens in both themes.

[Dropped files](../evidence/0201.md#dropped-files) opens FIGs dropped on the web workspace or the Mac canvas. Home on Mac waits for file drops in the SDK.

[File shortcuts](../evidence/0201.md#file-shortcuts) covers Cmd+N, T, O, S, W and comma, Ctrl+Tab in both directions, and the Mac File menu.

[Save As](../evidence/0201.md#save-as) adds the localized command and Cmd/Ctrl+Shift+S without changing Save Copy. The browser probe and the [signed background Mac file-shortcut witness](../evidence/0201.md#background-workspace-key-witness) pass.

[Help links](../evidence/0201.md#help-links) adds OpenPencil documentation, Community on Discord and OpenPencil on GitHub to Help and Commands. Browser checks and a signed Mac build with a stubbed URL opener pass.

[Report a problem](../evidence/0201.md#report-a-problem) adds the pinned no-reports fallback to Help and Commands. `python3 tools/file.py --help-menu` checks the prefilled GitHub form, keyboard focus and localization.

[What’s New](../evidence/0201.md#whats-new) opens the pinned OpenPencil release notes from Help and Commands. The locale comparison and Chromium and WebKit probes pass, as does activation from the in-window Mac Help menu.

[Check for Updates…](../evidence/0201.md#check-for-updates) remains open and is not exposed. The browser correctly has no self-updater. The next macOS check needs an approved Exact-port update channel and a matching signed test release; the pinned Tauri updater serves a different app, and Exact's plan delivery does not replace the native executable.

[Diagnostics…](../evidence/0201.md#diagnostics) remains open until the local Diagnostics Settings page and recorder are available from [LLP 0404](0404-distribution-surfaces.plan.md).

[Support OpenPencil…](../evidence/0201.md#support-openpencil) opens the pinned funding page from Help and Commands. Locales and keyboard activation pass in the browser. [Native Help link activation](../evidence/0201.md#native-help-link-activation) verifies both links by scripted AppKit press with a stubbed URL opener.

[Return through the AppKit window](../evidence/0201.md#return-through-the-appkit-window) activates the enabled Help item once and restores focus to Help. The [background workspace-key witness](../evidence/0201.md#background-workspace-key-witness) passed three consecutive runs with isolated menu and file-shortcut trials. The [native two-document witness](../evidence/0201.md#native-two-document-workspace) checks File and Edit availability and focus from first open through Discard in a German background app. The [native workspace accessibility audit](../evidence/0201.md#native-workspace-accessibility-audit) checks AppKit roles, labels and selected state for the two document tabs and the inactive-tab close button. Next, repeat this sequence with a physical keyboard and VoiceOver on macOS, checking menu items and focus announcements at the same checkpoints. Arabic RTL, touch, back navigation, stale deep links and the full Step 3 property remain unmeasured on macOS; Check for Updates… and Diagnostics… keep their separate prerequisites.

[Rulers, layout guides and pixel grid](../evidence/0201.md#rulers-layout-guides-and-pixel-grid) covers their View menu and Commands entries on both hosts.

[Zoom to selection and frames](../evidence/0201.md#zoom-to-selection-and-frames) covers the three commands and their keys on both hosts.

[Select all and select inverse](../evidence/0201.md#select-all-and-select-inverse) covers both commands and their keys on both hosts.

[Close Welcome for an early tour](../evidence/0201.md#close-welcome-for-an-early-tour) covers a tour requested on the web before Welcome opens.
