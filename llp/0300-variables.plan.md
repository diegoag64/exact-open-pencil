# LLP 0300: Resolve styles, variables, formulas and tokens

**Type:** Plan
**Status:** Active
**Governs:** `engine/variables.mjs`, `engine/styles.mjs`, `engine/session.mjs`, `engine/fig-document.mjs`, `app/modules/workspace/web/index.mjs`, `app/modules/workspace/web/locale.mjs`, `app/modules/workspace/web/style.mjs`, `app/modules/workspace/web/variable-easing.mjs`, `tools/file.py`, `tools/session/value-fixture.mjs`, `tools/session/value-workspace.mjs`, `tools/session.py`, `tools/session/suite.mjs`, `tools/session/variables.mjs`, `tools/variable-resolvers.py`, `tools/session/resolvers.mjs`, `tools/variable-worker.py`, `tools/session/variable-worker.mjs`, `tools/session/worker-reference.mjs`, `tools/session/style-fixture.mjs`, `tools/session/style-workspace.mjs`, `tools/design-tokens.py`, `tools/session/design-tokens.mjs`
**Source:** `packages/scene-graph/src/variables`, `packages/scene-graph/crate/src/variables`, `packages/core/src/editor/variables`, `packages/core/src/editor/design-tokens.ts`, `packages/core/src/figma-api/styles/handles.ts`, `packages/core/tests/figma-api/styles/styles.test.ts`, `packages/fig/tests/crate/variables.test.ts`, `tests/e2e/variables`, `src/components/variables/CollectionInspector.vue`, `src/components/variables/TokenInspector.vue`, `src/components/variables/easing`, `src/app/editor/tokens/model.ts`
**Related:** LLP 0200, LLP 0207

## Properties

| Id | Statement | Check | Status |
|---|---|---|---|
| `0300/variables` | Mode and alias changes propagate to the correct bound fields and survive export and undo. (Step 3) | `python3 tools/parity/scratch.py run python3 tools/session.py` | holds |

## Implementation

1. Port collection and mode editing, inherited mode selection, typed values, aliases, composed colors, formulas, binding controls and shared styles. Include timing and easing and unresolved diagnostics. Compare TS and Rust where supported.
2. Connect changes to layout and rendering. Import and export design tokens and CSS as supported. Preserve external references and variable identity across copies. Make cycle and missing-target behavior explicit.

## Verification

3. Use variable-override-precedence.fig and gold-preview.fig. Switch nested modes and modify an alias twice. Compare computed values, affected layers and style links after undo and reopen. Exercise a cycle and deleted collection without hangs or silent flattening.

## Proof

`python3 tools/parity/scratch.py run python3 tools/session.py` checks session variable edits in Bun and Chromium and compares both pinned FIG fixtures with Core in Bun. See [the measurements](../evidence/0300.md).

Done in step 1: collection and mode editing, inherited mode selection, typed values, aliases, composed colors, formulas, easing and timing values, unresolved diagnostics, layer variable binding and unbinding, and shared styles (create, apply, update and detach), as session commands.

Step 5 adds variable binding and unbinding on selected characters and text styles as session commands. The 93-case session suite, FIG save/reopen and undo comparison, and [two-mode export](../evidence/0300.md#selected-character-and-text-style-bindings) verify the new boundary.

Step 6 compares the session's strict TypeScript results and the TypeScript canvas resolver with pinned Rust for each imported variable and mode in both fixtures and a synthetic FIG. Run `python3 tools/parity/scratch.py run python3 tools/variable-resolvers.py`; see [the comparison and control](../evidence/0300.md#typescript-and-rust-variable-resolvers). This is a read-only comparison, not a change to the runtime resolver.

Step 7 installs Core's renderer measurer for variable and style edits and their history in the FIG worker. A synthetic FIG's text and enclosing frame match pinned Core's geometry and rasters through apply, undo and redo. Run `python3 tools/parity/scratch.py run python3 tools/variable-worker.py`; see [the comparison and controls](../evidence/0300.md#variable-and-style-reflow-in-the-fig-worker).

Step 8 refuses variable value and mode edits that would erase baked path lettering, including on previously unopened FIG pages. Other value and mode edits still apply. Run `python3 tools/parity/scratch.py run python3 tools/session.py`; see [the comparison and controls](../evidence/0300.md#variable-edits-on-path-text).

Step 9 matches pinned Core for DTCG export and import (including alias identity, one-step undo/redo and FIG reopen), CSS and Tailwind export, and variable import from HTML and CSS. The comparison uses a Light/Dark collection and an alias that changes a bound fill by mode. Run `python3 tools/parity/scratch.py run python3 tools/design-tokens.py`; see [the comparison and controls](../evidence/0300.md#design-token-and-css-import-and-export).

Step 10 preserves layer bindings, explicit modes and variable identity on FIG clipboard copy and paste. Cross-document paste reuses keyed resources as pinned Core does. Cycles and missing aliases stay diagnosable, and deleted collections stay linked through FIG reopen. Run `python3 tools/parity/scratch.py run python3 tools/transfer.py`; see [the comparison and controls](../evidence/0300.md#variable-identity-through-fig-clipboard-and-reopen).

Step 11 adds an explicit variable mode control for a selected layer in the web Design inspector. The FIG worker probe checks inherited and explicit modes, alias-bound fill pixels, refusal, undo and FIG reopen. Run `python3 tools/parity/scratch.py run python3 tools/variable-worker.py --modes`; see [the measurements](../evidence/0300.md#selected-layer-variable-modes-in-the-web-workspace).

Step 12 adds selected-layer variable binding controls in the web Design inspector, projecting applicable fields, type-compatible live variables and stale bindings from `engine/fig-document.mjs` and sending `variableBinding` intents. The FIG worker probe checks unknown-variable and type-mismatch refusals, fill and width bindings, RGBA pixels, geometry, unbind, undo, FIG reopen, mode-dependent re-resolution and clearing a deleted-variable binding. Run `python3 tools/parity/scratch.py run python3 tools/variable-worker.py --bindings`; see [the measurements](../evidence/0300.md#selected-layer-variable-bindings-in-the-web-workspace).

Step 13 adds variable value editing to the web Design inspector for the variables a selected layer's fields are bound to, and the variables their values refer to, with one input per mode. Edits are `variableValue` intents. Alias and formula values are shown, not rewritten, and library variables are read-only. A browser probe drives the workspace through alias propagation, refusal, undo, redo and save and reopen. Run `python3 tools/parity/scratch.py run python3 tools/variable-worker.py --values`; see [the measurements](../evidence/0300.md#variable-value-editing-in-the-web-workspace).

Step 14 connects the web Design inspector's shared style controls to the existing session commands. It offers compatible fill, stroke, text, effect and grid styles for one selected layer, allows detaching unavailable references, and creates or updates styles from the fields the session accepts. The browser probe checks propagation to another linked layer, text remeasurement, refusal, undo, redo and FIG reopen. Run `python3 tools/parity/scratch.py run python3 tools/variable-worker.py --styles`; see [the measurements](../evidence/0300.md#shared-style-editing-in-the-web-workspace).

Step 15 adds retargeting and detaching variable aliases in the web Design inspector. Retargeting offers same-type targets that do not reference the edited variable; detaching stores the literal resolved in the edited mode. The browser probe checks bound pixels, undo, redo, FIG reopen and refused controls. Run `python3 tools/parity/scratch.py run python3 tools/variable-worker.py --values`; see [the measurements](../evidence/0300.md#variable-alias-editing-in-the-web-workspace).

Step 16 adds formula editing for variables reached by a selected layer in the web Design inspector. The worker parses formula source and validates it in the edited mode through the existing `variableValue` intent. The browser probe checks validation, queued edits, library read-only values, and bound geometry and pixels through undo, redo and FIG reopen. Run `python3 tools/parity/scratch.py run python3 tools/variable-worker.py --values`; see [the measurements](../evidence/0300.md#variable-formula-editing-in-the-web-workspace).

Step 17 lets the web Design inspector find a document variable by collection or name and edit its modes without selecting a layer that reaches it. The same literal, alias and formula controls apply, and library values stay read-only. Selecting **Selected layer variables** restores the layer's controls. Run `python3 tools/parity/scratch.py run python3 tools/variable-worker.py --values`; see [the measurements](../evidence/0300.md#document-variable-editing-in-the-web-workspace).

Step 18 verifies item 3 in one executable comparison. Both pinned FIGs match Core through edits and undo and after independent FIG exports and reopen. The Gold fixture exercises nested modes, two alias retargets, style-linked affected layers, a refused cycle and a deleted collection that retains its alias and binding. See [the comparison and controls](../evidence/0300.md#pinned-fig-variable-and-style-comparison).

Step 19 adds the session-only `styleRemove` command. It loads unopened pages, removes the shared style in one undo step, and preserves selection and consumers' values and bindings. Removal refuses a matching character-range link on path text because Core's range rewrite erases baked lettering. The two-page FIG comparison checks removal and undo after independent exports and reopen. See [the comparison and controls](../evidence/0300.md#shared-style-removal).

Step 20 adds the session-only `styleApplyRange` command for text and fill styles on selected UTF-16 characters. It uses pinned Core's range setters, preserves untouched runs and paragraph properties, and refuses to rewrite baked path lettering. The session suite checks undo, redo, and replay; independent FIG exports and reopen match Core. The background FIG worker probe checks the selected and untouched glyphs. See [the comparisons and controls](../evidence/0300.md#shared-styles-on-selected-characters).

Step 21 connects the web Design inspector's text and fill style pickers to the active UTF-16 character selection. The browser probe drives both pickers and verifies that the unselected glyphs retain their color and size through undo, redo and FIG reopen. See [the browser measurements and control](../evidence/0300.md#shared-style-pickers-on-selected-characters).

Step 22 connects the web Design inspector's fill and font size variable controls, the bindable fields a character range takes among those the inspector offers, to the active UTF-16 character selection. The browser probe binds, edits and unbinds both and verifies that unselected characters keep their values and bindings through undo, redo and FIG reopen. See [the browser measurements and controls](../evidence/0300.md#variable-bindings-on-selected-characters).

Step 23 exposes timing and easing in the web Design inspector through `variableValue`. Timings display milliseconds and store seconds. The preset, bezier, bounce and physical spring controls edit one mode at a time. On the base the timing search returned zero matches. Headless Chromium and WebKit now verify rejected edits, history, alias detachment and FIG reopen. Run `python3 tools/parity/scratch.py run python3 tools/variable-worker.py --values`. See [the capture, Exact checks and limitations](../evidence/0300.md#timing-and-easing-in-the-web-design-inspector).

Step 24 exposes `styleRemove` in the web Design inspector for a selected layer's linked styles. **Remove style from file** clears the definition and its users' links in one undo step. **None** still detaches one field. The inspector hides removal during text editing and for unavailable references. Run `python3 tools/parity/scratch.py run python3 tools/variable-worker.py --styles`. Chromium and WebKit verified the catalog, fill and stroke consumers, keyboard text removal, undo, redo and FIG reopen. See [the capture, controls and Exact checks](../evidence/0300.md#shared-style-removal-in-the-web-design-inspector).

Step 25 exposes `styleBinding` under **Style variables** for a linked shared text style in the web Design inspector. On the base the control was absent. Chromium and WebKit now resolve the same size binding to 18 and 30 by consumer mode through undo, redo and FIG reopen, including 30 on a previously unopened page. Run `python3 tools/parity/scratch.py run python3 tools/variable-worker.py --styles`. See [the capture, negative controls, Exact checks and limits](../evidence/0300.md#shared-text-style-variables-in-the-web-design-inspector).

Step 26 adds **Rename style** to the web Design inspector for a selected layer's linked styles. A name-only `styleUpdate` keeps the definition's ID, values and variable bindings. Run `python3 tools/parity/scratch.py run python3 tools/variable-worker.py --styles`. Chromium and WebKit checked shared fill and stroke links, two text modes, undo, redo and FIG reopen including an unvisited page. See [the capture, controls and Exact checks](../evidence/0300.md#rename-a-shared-style-in-the-web-design-inspector).

On macOS 26.6.2 arm64, `python3 tools/parity/scratch.py run python3 tools/native.py` built the app and missed `press:file-actions-0` in the background recent menu check. Check the active tab and button bounds after Home. The evidence lists the inherited hostless verify and governs failures.

Step 27 exposes `variableCollectionRename` for live local collections in the web Design inspector, even without a layer selection. Run `python3 tools/parity/scratch.py run python3 tools/variable-worker.py --values`. The base had no name field. Chromium and WebKit retained the inherited mode, binding IDs and alias targets through keyboard undo, redo and two FIG reopens. Library names stayed locked. See [the capture, controls, Exact checks and limits](../evidence/0300.md#rename-a-local-variable-collection-in-the-web-design-inspector).

On macOS 26.6.2 arm64, `python3 tools/parity/scratch.py run python3 tools/native.py` built the app and missed `contextmenu:file-type-0` in the background recent menu check. Inspect the active tab and first recent item bounds after Home. The headless style probe checks that closing a text draft restores collection editing.

Step 28 exposes `variableCollectionModeRename` for local modes under each collection in the web Design inspector. Run `python3 tools/parity/scratch.py run python3 tools/variable-worker.py --values`. Chromium and WebKit kept the explicit parent mode, inherited child mode, bindings and alias IDs through keyboard undo, redo and two FIG reopens. See [the capture, controls, Exact checks and limits](../evidence/0300.md#rename-a-local-variable-mode-in-the-web-design-inspector).

On macOS 26.6.2 arm64 with Swift 6.3.3, `python3 tools/parity/scratch.py run python3 tools/native.py` stopped before launch at the ambiguous `withUnsafeMutableBytes` in SDK `d877907d`, ControlTrace.swift line 100. An isolated typecheck passed with an explicit buffer type. Repeat the background run when the SDK pin resolves the overload.

Step 29 adds **Add mode** to each local collection in the web Design inspector through `variableCollectionModeAdd`. Run `python3 tools/parity/scratch.py run python3 tools/variable-worker.py --values`. Chromium and WebKit copied default Day values while Child inherited Midnight, preserved mode and alias IDs and bindings through undo, redo and two FIG reopens, then reopened an independently edited explicit override. See [the base comparison, controls, capture, Exact checks and limits](../evidence/0300.md#add-a-local-variable-mode-in-the-web-design-inspector).

On macOS 26.6.2 arm64, `python3 tools/parity/scratch.py run python3 tools/native.py` again stopped before AppKit launch at SDK `d877907d` ControlTrace.swift line 100. Swift 6.3.3 accepted the isolated method with an explicit raw buffer type. Repeat the background run when the SDK pin resolves this overload.

Step 30 adds **Duplicate mode** to each local mode in the web Design inspector through `variableCollectionModeDuplicate`. Run `python3 tools/parity/scratch.py run python3 tools/variable-worker.py --values`. The base lacked the action. Chromium and WebKit copied Night's width, color and alias into a fresh mode, retained bindings and inheritance through undo, redo and FIG reopen, then reopened independent width and alias edits. See [the comparison with Core, negative controls, capture, Exact checks and limits](../evidence/0300.md#duplicate-a-local-variable-mode-in-the-web-design-inspector).

On macOS 26.6.2 arm64, `DEVELOPER_DIR=/Applications/Xcode-27.0-RC.app/Contents/Developer python3 tools/parity/scratch.py run python3 tools/native.py` built with Swift 6.4. The background recent menu probe passed the context menu but missed `press:file-actions-0` after Home, as in Step 27. Capture the active tab and mounted recent controls immediately before that press.

Step 31 adds **Set as default** to other local modes in the web Design inspector through `variableCollectionModeDefault`. Run `python3 tools/parity/scratch.py run python3 tools/variable-worker.py --values`. The base lacked the action. Chromium and WebKit matched Core when Night moved first and changed the unpinned label from Hi to Go. Parent kept explicit Day and Child inherited Day through undo, redo and two FIG reopens. See [the comparison, negative controls, visual, Exact checks and limits](../evidence/0300.md#set-a-local-variable-mode-as-default-in-the-web-design-inspector).

Review caught a missing shader redraw and lost draft focus when modes reordered. The same values probe now checks a redraw when the default restores visibility, cancellation of a pending rename and commitment of a pending width edit in both browsers.

On macOS 26.6.2 arm64, `DEVELOPER_DIR=/Applications/Xcode-27.0-RC.app/Contents/Developer python3 tools/parity/scratch.py run python3 tools/native.py` built with Swift 6.4. The background recent menu probe again missed `press:file-actions-0` after Home. Capture the active tab and mounted recent controls before the press.

Step 32 adds **Remove mode** to local collection modes in the web Design inspector through `variableCollectionModeRemove`. The last local mode and library modes cannot be removed. The worker also refuses removal of a variable's only populated mode: pinned Core writes an empty variable that its FIG reader rejects. Chromium and WebKit matched pinned Core for distinct ancestor and default fallbacks, stale overrides, default promotion, keyboard history and two FIG reopens. Removing another mode keeps focused drafts on surviving rows; drafts for the removed mode are discarded. See [the comparison, negative controls, capture and limits](../evidence/0300.md#remove-a-local-variable-mode-in-the-web-design-inspector).

Step 33 adds **Remove collection** to local variable collections in the web Design inspector through `variableCollectionRemove`. Library collections cannot be removed. Chromium and WebKit matched pinned Core for retained deleted records, bindings, aliases and mode overrides through keyboard history and two FIG reopens. Surviving drafts keep focus; drafts for the removed collection are discarded. See [the comparison, negative controls, capture and limits](../evidence/0300.md#remove-a-local-variable-collection-in-the-web-design-inspector).

Step 34 adds **Add collection** to the web Design inspector through `variableCollectionAdd`. Chromium and WebKit matched pinned Core for an empty local **New collection** with one default **Mode 1**, keyboard undo and redo, and two FIG reopens. It works without any existing collections or with a library collection, and does not disturb selection or surviving drafts. See [the comparison, negative controls, capture and limits](../evidence/0300.md#add-a-local-variable-collection-in-the-web-design-inspector).

Step 35 adds the session command `variableAdd` for an existing local collection. It initializes each mode using the pinned editor's type defaults, records one **Add variable** edit, and returns the new ID. The replay path remaps that ID in later value edits, bindings and aliases. See [the comparisons and negative controls](../evidence/0300.md#add-a-variable-to-a-local-collection-in-the-document-session).

Step 36 exposes **Add variable** in local collections in the web Design inspector. Choose one of six types; the created variable opens in the document variable browser without changing the layer selection. See [the comparison, negative controls and host limits](../evidence/0300.md#add-a-variable-in-the-web-design-inspector).

Step 37 adds the session command `variableRename` for a live local variable. A changed name records one **Rename variable** edit. The name changes without rewriting IDs, formulas, aliases or layer bindings. See [the comparisons and negative controls](../evidence/0300.md#rename-a-local-variable-in-the-document-session).

Step 38 exposes **Variable name** for the variable opened in the web Design inspector's document variable browser. It sends `variableRename` for the opened ID; library-owned variables are read-only. See [the comparison and host limits](../evidence/0300.md#rename-a-variable-in-the-web-design-inspector).

Step 39 adds the session command `variableRemove` for a live local variable. It retains the deleted record and its references, removes it from the collection's live order, and refreshes variable-dependent layout in one **Remove variable** edit. See [the comparison and controls](../evidence/0300.md#remove-a-local-variable-in-the-document-session).

Step 40 exposes **Remove variable** for the opened local variable in the web Design inspector. It sends the existing `variableRemove` intent, closes the removed detail without changing layer selection, and leaves references and history to the session. See [the comparison, controls and limits](../evidence/0300.md#remove-a-local-variable-in-the-web-design-inspector).

Step 41 adds the session command `variableDuplicate` for a live variable in a local collection. One **Duplicate variable** edit puts a copy with a fresh ID and the supplied name immediately after the source without changing any bindings or layout. See [the comparison, controls and limits](../evidence/0300.md#duplicate-a-local-variable-in-the-document-session).

Step 42 exposes **Duplicate** for the opened local variable in the web Design inspector. It uses the localized copy name, opens the new variable without changing the layer selection, and refuses all variables in library collections. See [the comparison, controls and limits](../evidence/0300.md#duplicate-a-local-variable-in-the-web-design-inspector).

Step 43 adds the session command `variableReorder` for a live variable in a local collection. One **Reorder variables** edit moves it to a zero-based position in that collection without changing any bindings, values or layout. Saving an opened FIG retains the new order without a full export. See [the comparison, controls and limits](../evidence/0300.md#reorder-local-variables-in-the-document-session).

Step 44 exposes **Move up** and **Move down** in the web Design inspector's unfiltered collection order. Open a local variable to see its collection. The controls send the existing `variableReorder` intent without changing layer selection or variable values. At this step, search filters only the document variable picker; filtered drag reordering is not ported. See [the comparison, controls and limits](../evidence/0300.md#reorder-variables-in-the-web-design-inspector).

Step 45 adds the session command `variableMoveToGroup`. It moves selected editable variables into a slash-delimited group or out to **No group**, preserving their final name segments, IDs, values, bindings and collection order. The whole batch is validated before one **Move variables to group** edit; unchanged names do not record history. See [the comparison, controls and limits](../evidence/0300.md#move-variables-to-a-group-in-the-document-session).

Step 46 exposes **Move to group** for an opened editable variable in the web Design inspector. The collection order checkboxes include other editable variables in the same move. Choose an existing group, enter a slash-delimited path for a new group, or choose **No group**. The inspector sends one `variableMoveToGroup` intent and keeps layer selection, collection order and values intact. See [the comparison, controls and limits](../evidence/0300.md#move-variables-to-a-group-in-the-web-design-inspector).

Step 47 adds a **Groups** filter to the web Design inspector's local collection list. A group shows its own variables and every nested group; **All** restores the unfiltered collection order, including ungrouped variables. Counts follow live names, and switching collections or losing the active group clears the filter. A group move follows its destination. See [the comparison, controls and limits](../evidence/0300.md#filter-a-local-collection-by-group-in-the-web-design-inspector).

Step 48 extends **Move up** and **Move down** to collection rows filtered by group, search or both. A move exchanges the two visible neighbors' original collection positions in one undo step. Hidden rows do not move. The first and last visible positions set the boundaries. See [the pinned comparison, controls and limits](../evidence/0300.md#reorder-filtered-variables-in-the-web-design-inspector).

Step 49 adds **Filter by type** to the web Design inspector's local collection list. The six type choices can be combined; **All types** clears them. Type narrows the group and search results without changing group counts, and reorder still exchanges only the original slots of visible neighbors. The selected types survive collection changes and empty results; adding a variable clears them. See [the pinned comparison, controls and limits](../evidence/0300.md#filter-a-local-collection-by-variable-type-in-the-web-design-inspector).

Step 50 adds **Description** for an opened variable in the web Design inspector. A changed draft commits on blur as one **Update variable token** edit. The field accepts multiline text and can be cleared; library-owned variables remain read-only. See [the comparison, controls and limits](../evidence/0300.md#edit-a-variable-description-in-the-web-design-inspector).

Next: compare variable publishing visibility in the pinned token inspector with the web Design inspector. LLP 0207 is still active.

As in Core, every style in a file counts as local, so a library copy is not refused. Style updates check for path text on materialized pages; text-style binding and removal also check previously unopened pages. Styles refuse shader paints and effects, except applying a file's Figma shader: Core takes none into a style from a layer, and applying copies no preset. Applying or detaching a style follows the reference picker: a layer keeps its own variable bindings and does not take the style's, although updating the style then binds its users as the plugin API does. The web workspace sends layer mode, variable binding and literal variable value edits, text style commands need their faces loaded first, and the session delta does not report paint changes. A saved file gives a new style a different ID, so a host must read style IDs again after reopening.
