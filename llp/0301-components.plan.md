# LLP 0301: Author components, variants and libraries

**Type:** Plan
**Status:** Active
**Governs:** `app/modules/workspace/macos/Engine.swift`, `app/modules/workspace/web/index.mjs`, `app/modules/workspace/web/locale.mjs`, `app/modules/workspace/web/slots.mjs`, `app/modules/workspace/web/style.mjs`, `app/modules/workspace/web/variants.mjs`, `engine/archive.mjs`, `engine/components.mjs`, `engine/fig-document.mjs`, `engine/session.mjs`, `tools/component-worker.py`, `tools/file/component-swap.mjs`, `tools/file/web.mjs`, `tools/file/slots.mjs`, `tools/file/variants.mjs`, `tools/session/component-exposure.mjs`, `tools/session/component-library.mjs`, `tools/session/component-panes.mjs`, `tools/session/component-slot.mjs`, `tools/session/component-text.mjs`, `tools/session/component-variant.mjs`, `tools/session/component-worker.mjs`, `tools/session/components.mjs`, `tools/session/library-swap.mjs`, `tools/session/suite.mjs`
**Source:** `packages/fig/src/record-patch/pages.ts`, `packages/core/src/io/formats/fig/export/patch`, `packages/core/src/kiwi/fig/session/document-state.ts`, `packages/core/src/editor/components/sync.ts`, `packages/core/src/layout`, `packages/core/tests/layout/auto-layout`, `packages/core/src/editor/selection/hit-test.ts`, `packages/scene-graph/src/hit-test.ts`, `packages/scene-graph/tests/hit-test`, `packages/vue/src/shared/input/geometry.ts`, `packages/scene-graph/src/components/properties.ts`, `packages/scene-graph/src/instances`, `packages/scene-graph/src/slots`, `packages/core/src/editor/components/properties.ts`, `packages/core/src/editor/components/slots`, `packages/vue/src/controls/slots`, `src/components/properties/component-properties/slot`, `packages/core/src/editor/components/variants`, `packages/vue/src/controls/component-props`, `src/components/properties/component-properties/ExposedInstanceGroup.vue`, `packages/core/src/library`, `src/app/libraries`, `tests/e2e/components/library`, `tests/e2e/components/property-authoring.spec.ts`, `tests/e2e/components/variant-authoring.spec.ts`, `tests/fixtures/slots.fig`
**Related:** LLP 0300, LLP 0209

## Properties

| Id | Statement | Check | Status |
|---|---|---|---|
| `0301/components` | Overrides and library identity survive instance editing, swaps, updates and archival round-trips. (Step 3) | — | unmeasured |

## Implementation

1. Implement components, sets, variants, definition properties, exposed children, slot content, nested instance swaps, reset and detach. Respect protected definitions and inherited layout.
2. Build assets and library browsers. Reuse catalog hashes, publication snapshots, selective imports, revisions, preview diffs and accepted updates. Publish and consume libraries from local files. Preserve external keys without fetching remote catalogs. Defer workspace, community and bucket catalogs to 0403.

## Verification

3. Swap a nested instance with overridden text, variable and slot, update only one asset and undo. Compare effective occurrence fields, provenance and untouched resources after reopen. Disconnect a local library and reject a stale update without losing overrides.

## Follow-up from page visits

Before accepting components in the FIG worker, test propagation across panes. During [0201 review](../evidence/0201.md#page-visits), setting a component’s opacity to 0.5 left a loaded instance at 1 until a later turn, with no new session revision or sequence. A view syncing in between can retain stale rows. The same delay affected undo and redo and reproduced on a single page before navigation. Compare snapshots with incremental updates after Core settles, on the same page and across pages.

## Proof

[Step 1 evidence](../evidence/0301.md) shows that the session flushes Core component propagation before projecting revisions. Snapshots and incremental updates reflect edits, undo and redo on the same page and across pages. The session uses Core to create components and sets, create instances, and swap, reset or detach instances. The checks cover one-step undo and redo, journal replay, protected-definition refusals and a FIG round trip.

[Step 2 evidence](../evidence/0301.md#step-2-unopened-definitions-and-nested-overrides) shows that instance creation and swapping resolve definitions without visiting their FIG page. The reader loads the requested definition and its dependencies, not the rest of the page. Nested swaps and resets match pinned Core for effective text, variable modes, bound paint and slot content through edit, undo, redo, replay and FIG reopen.

[Step 3 evidence](../evidence/0301.md#step-3-fig-workspace-commands) shows that the FIG workspace creates components, variant sets and instances, and swaps, resets and detaches instances. The worker check exercises raster updates across panes, undo and redo, and FIG reopen. The browser probe exercises the Edit menu in Chromium and WebKit.

[Step 4 evidence](../evidence/0301.md#step-4-selective-local-library-updates) shows that one session edit updates a selected asset from a local FIG publication, preserves nested overrides and unselected assets and resources, and retains protected source identity through FIG reopen. The session disconnects without deleting held copies and refuses stale or disconnected updates without advancing the document revision.

[Step 5 evidence](../evidence/0301.md#step-5-workspace-local-fig-library-discovery-preview-selective-update-and-disconnect) shows that the FIG worker projects linked local libraries, inspects local published `.fig` files to produce change summaries and synced before/after PNG previews, applies selective asset updates and library disconnect with undo/redo and FIG reopen persistence, and wires the Libraries inspector panel in the web workspace.

[Step 6 evidence](../evidence/0301.md#step-6-verify-the-web-workspace-libraries-panel) shows that ordinary Open and Check library file use separate pickers and that Chromium and WebKit accept a selective local FIG library update through the inspector, with undo, redo, disconnect and FIG reopen.

[Step 7 evidence](../evidence/0301.md#step-7-publish-browse-and-insert-local-fig-libraries) verifies the FIG worker publication and insertion flow, including unopened pages, republishing, revision and disconnect refusals, one-step undo and redo, and definition reuse after reopen.

[Step 8 evidence](../evidence/0301.md#step-8-author-boolean-visibility-properties) shows that the session and FIG worker can create and link a Boolean visibility property, edit its default and override it on an instance. History, replay, refusal and FIG reopen checks pass; a Chromium worker raster distinguishes inheriting and overriding instances.

[Step 9 evidence](../evidence/0301.md#step-9-author-text-definition-properties) extends property authoring to `TEXT` definitions: exposing a text layer's `TEXT` field, editing the default value while preserving explicit instance overrides, and overriding text on an instance. Session, Core parity, history, replay, refusal, Chromium worker raster and FIG reopen checks pass.

[Step 10 evidence](../evidence/0301.md#step-10-expose-nested-instances) shows that the session exposes a nested instance on a definition and edits its text property from an outer occurrence without changing the definition. Hiding and re-exposing the nested instance preserves its assignment. Core parity, history, replay, refusals, Chromium worker raster and FIG reopen checks pass.

[Step 11 evidence](../evidence/0301.md#step-11-rename-and-delete-component-properties) shows that rename keeps the property identity, bindings and assignments. Delete removes the definition, bindings and assignments, including on unopened FIG pages. Core parity, history, replay, refusals, Chromium worker raster and FIG reopen checks pass. The worker trace records different effective lettering immediately after deletion and after reopening the saved copy.

[Step 12 evidence](../evidence/0301.md#step-12-synchronize-direct-bound-text-edits) shows that editing bound text in a main component updates the default, linked layers and inheriting instances without changing explicit assignments. Editing an instance updates only its assignment and linked layers. The session and Chromium FIG worker verify history, reopen and refusals; the worker also checks draft isolation and raster changes.

[Step 13 evidence](../evidence/0301.md#step-13-author-variant-axes-and-values) shows that the session and FIG worker add, rename and remove variant axes and values on a component set and switch an instance's variant through its `VARIANT` property. A compatible text override survives switching, undo, redo and FIG reopen. Core parity, replay and refusal checks pass, with a Chromium worker raster.

[Step 14 evidence](../evidence/0301.md#step-14-author-component-slots) shows that the session and FIG worker convert frames into slots, wrap sibling layers, update slot definitions and remove them. Removal clears assignments even on unopened pages; undo restores owned and explicitly empty content. Core parity, replay, refusals, FIG reopen and Chromium worker raster checks pass.

[Step 15 evidence](../evidence/0301.md#step-15-verify-local-library-and-bound-text-workspace-flows) verifies local FIG library publication, browsing and insertion (Step 7) and direct bound-text editing (Step 12) in Chromium and WebKit with the pinned Exact SDK. The direct edit check covers default and instance propagation, explicit overrides, an uncommitted draft, undo and redo, and FIG reopen.

[Step 16 evidence](../evidence/0301.md#step-16-author-boolean-visibility-in-the-workspace) verifies the Step 8 Boolean visibility inspector in Chromium and WebKit: create and link a property, change its default, toggle an instance override, undo and redo, and reopen the saved FIG. The existing Reset instance command preserves explicit property assignments.

[Step 17 evidence](../evidence/0301.md#step-17-author-text-definition-properties-in-the-workspace) verifies the Step 9 text property inspector in Chromium and WebKit: link a text layer, edit its definition default and an instance override, and preserve both through undo, redo and FIG reopen.

[Step 18 evidence](../evidence/0301.md#step-18-expose-nested-instances-in-the-workspace) verifies the Step 10 workspace controls in Chromium and WebKit: expose a nested instance on its definition, then override its text and Boolean properties on one outer instance without changing the definitions or siblings, through undo, redo and FIG reopen.

[Step 19 evidence](../evidence/0301.md#step-19-rename-and-delete-component-properties-in-the-workspace) verifies the Step 11 inspector controls for definition rows in Chromium and WebKit: renaming keeps property identity, bindings and assignments; deleting clears them in one undo step. Instance swap definitions offer rename and delete, but no value editor.

[Step 20 evidence](../evidence/0301.md#step-20-edit-variants-in-the-workspace) covers Step 13 in the component inspector. Edit axes and values on a set, choose the member to change, or switch an instance among available combinations. The browser check follows a text override through undo, redo and FIG reopen.

[Step 21 evidence](../evidence/0301.md#step-21-author-slots-in-the-workspace) covers Step 14 in the web inspector. Convert a frame or wrap sibling layers, edit the slot and its limits and preferred components, and remove a slot. The browser probe checks bindings, assignments and content through history and FIG reopen.

[Step 22 evidence](../evidence/0301.md#step-22-edit-instance-slot-content) covers adding a component to a top-level instance’s slot, clearing it to an explicit empty override and resetting to inherited content. Undo, redo and FIG reopen preserve ownership and leave the definition and sibling intact. The web picker uses loaded components and respects preferred-only slots.

[Step 23 evidence](../evidence/0301.md#step-23-switch-exposed-nested-variants) covers variant choices in the Nested instances inspector. Switching one exposed instance changes only its occurrence. Locked cards and unavailable combinations disable editing. The browser probe checks the definition, sibling and second card through undo, redo and FIG reopen.

[Step 24 evidence](../evidence/0301.md#step-24-swap-an-exposed-instance-property) covers the missing Badge picker on exposed instances. Chromium and WebKit switched one nested badge to a preferred component from another loaded page. Its custom text, variable mode and slot child opacity survived undo, redo and FIG reopen. The session accepts overrides on unlocked library occurrences, rejects local locks, unexposed siblings and cycles, and remaps a newly created choice during replay.

[Step 25 evidence](../evidence/0301.md#step-25-create-a-swap-property-and-edit-a-page-instance) covers creating Accessory on Card’s Secondary layer and overriding it on one page-level instance. The inspector previously omitted both controls. The worker checks the binding, default, assignment and children through undo, redo and FIG reopen. Locked instances and circular choices refuse edits.

[Step 26 evidence](../evidence/0301.md#step-26-edit-a-swap-default-on-the-definition) covers the missing default picker. Changing Accessory from Button to Premium updates Card and its inheriting instance while the explicit Basic override survives undo, redo and FIG reopen. The session rejects cycles and locked sources and remaps generated choices on replay. The Chromium capture shows both results after reopen. Exact checks passed for packaged web and macOS. Hostless verification still reports the same root findings as the base.

The worker checks instance rasters across pages before committing a new default. An explicit override can still inherit the new width. The worker refused both kinds of overflow on visited and unopened pages. Comparing against the original ink allowed a smaller choice even with an unchanged oversized frame on a third page.

[Step 27 evidence](../evidence/0301.md#step-27-share-a-swap-default-across-variants) covers linking a second variant layer to the set’s existing swap property. Step 26 could only create another property for that layer. The reopened Chromium capture shows Premium on both definitions and inheriting instances, with Custom on both explicit instances. WebKit matched. The review regression covers a second Light layer linked after the override. It now shows Custom through redo and reopen. Removing the binding left Dark on Custom. Skipping the raster trial on remote instances let an oversized link through. Packaged Exact checks passed and hostless verification reproduced the base findings. Background shape probes passed with separate scratch folders after a shared-folder polygon failure.

[Step 28 evidence](../evidence/0301.md#step-28-switch-variants-with-a-shared-swap-property) extends Step 27 past reopen. Switching in both directions preserved inheritance and explicit choices through undo, redo and a second FIG reopen. The session matched Core even when an explicit choice equalled the old default. The new check caught both a spurious assignment and a lost override. The Chromium capture shows one badge on Dark and two on Light after switching. WebKit matched. Packaged Exact checks passed with the existing hostless gaps.

[Step 29 evidence](../evidence/0301.md#step-29-switch-an-exposed-nested-instance-with-a-shared-swap) extends the page-level check to two exposed children. The previous suite missed a swap assignment copied to a sibling. The new comparison with Core catches both a copied assignment and a lost one through the switch. After undo, redo and FIG reopen, only Action had an override. The Chromium capture shows its two Custom badges beside the untouched peer, with Secondary still inheriting Premium. WebKit matched. Packaged Exact checks passed with the existing hostless gaps.

[Step 30 evidence](../evidence/0301.md#step-30-restore-an-exposed-swap-after-a-variant-without-badges) extends Step 29 through Plain, a member with no Badge layer. Core and the session kept Action’s Custom assignment on Plain and restored both Custom badges on Light through undo, redo and FIG reopen. The previous suite missed a dropped dormant assignment. The new checks caught that loss and an incorrect Premium second badge on return. The Chromium captures show Custom in the inspector on Plain and both badges on Light with Secondary still inheriting Premium. WebKit matched. Packaged Exact checks passed with the existing hostless gaps.

[Step 31 evidence](../evidence/0301.md#step-31-edit-a-dormant-swap-on-plain) covers the disabled Badge picker on Plain. Editing Action from Custom to Basic now matches Core through undo, redo and FIG reopen. The Chromium captures show Basic in the inspector on Plain and both blue badges restored on Light. WebKit matched. The comparison caught a discarded assignment and a stale second badge. Packaged Exact checks passed with the existing hostless gaps.

Review exposed a lock bypass when Light’s second badge was locked. The dormant picker and session now respect local locks on the layers that will return.

[Step 32 evidence](../evidence/0301.md#step-32-choose-a-badge-from-an-unopened-page) covers a choice missing from the instance picker. The picker lists standalone page components without nested instances from pending FIG pages. Choosing Violet loads its definition after the lock checks. Core and the session agree on the assignment through undo, redo and FIG reopen on Plain and the two restored badges on Light. The checks caught eager page loading, a circular option and an unresolved choice.

[Step 33 evidence](../evidence/0301.md#step-33-choose-a-nested-badge-from-an-unopened-page) covers the missing nested choice. The picker follows saved instance references to loaded components and checks each destination with Core. Inside Pair, Action can choose Nested but cannot bring Pair back through a frame or another component. Locks, undo, redo and FIG reopen match the expected assignments while Choices stays pending. The controls caught a missed indirect cycle, a rejected choice imported into the graph, a missing safe choice, eager loading and a lock bypass.

Review exposed a path back to Pair through an assigned slot and a valid badge hidden by a dormant slot. The index now follows the active FIG bindings. The session rejects a displayed Pair and accepts a dormant Pair. Restoring its binding in a copy after each save reveals the original Pair. A swap targeting a deleted layer now matches Core for both saved and live deletions. Chromium and WebKit reopened Plain with Orbit selected and Light with two starred Orbit badges. Packaged Exact checks passed with the same hostless findings as Step 32.

[Step 34 evidence](../evidence/0301.md#step-34-follow-badge-references-across-two-unopened-pages) covers a badge on Choices with a nested definition on Parts. The existing picker accepts Nested → Violet and rejects Indirect → Contains Pair inside Pair. Locks and circular requests leave both pages untouched. The session checks the exact definitions loaded through undo, redo and FIG reopen on Plain and Light. Both pages stay pending.

[Step 35 evidence](../evidence/0301.md#step-35-edit-mark-before-opening-choices) follows Nested into Parts. Turning off Violet’s Mark updates the two restored badges and opening Choices adds a hidden copy in the slot. The session matches Core’s ordered layers through undo, redo and FIG reopen. Reversing Choices passed Step 34 and now fails, as do duplicate IDs and stale copies.

Chromium and WebKit reopened both Orbit badges without their stars. The captures show five Premium badges retaining their appearance. Packaged Exact checks and background AppKit shape probes passed with the existing hostless verification gaps.

[Step 36 evidence](../evidence/0301.md#step-36-save-mark-with-choices-pending) covers saving immediately after hiding Mark. The FIG writer loads Choices during export. Reopening the copy and visiting Choices for the first time restores the hidden Mark in the slot and both badges, with the same ordered layers as Core.

[Step 37 evidence](../evidence/0301.md#step-37-undo-on-parts-immediately-after-export) covers Undo from Parts after the writer loads Choices. Undo restores all five Marks and makes the document dirty. Saving again leaves two independent FIGs. The session matches Core on the first visit to Choices in each file. Chromium and WebKit recover the hidden and visible copies from the same workspace.

[Step 38 evidence](../evidence/0301.md#step-38-redo-on-parts-after-the-second-save) covers Redo after saving the restored copy. Step 37 missed a refused Redo. The new checks follow Core’s history labels and dirty state as Redo hides all five Marks, Undo returns to the clean second save and Redo hides them again. Chromium and WebKit reopen three independent FIGs. The slot and both nested badges match Core on first visiting Choices.

[Step 39 evidence](../evidence/0301.md#step-39-rename-show-mark-on-parts-after-the-second-save) covers renaming Show mark to Show star after the second save on Parts. Step 38 missed a stale Redo label. The new checks verify that the rename clears Redo and Undo restores the clean checkpoint. Redo reapplies the rename. Both nested badges and the assigned slot match Core on reopening the third FIG.

[Step 40 evidence](../evidence/0301.md#step-40-edit-show-star-in-the-reopened-fig) covers turning off Show star in the renamed FIG on Parts while Choices is pending. Step 39 could read the binding even with edits disabled. Saving hides the Marks in both badges and the assigned slot. Undo restores all five Marks and makes the document dirty. Both saved copies match Core on reopen.

[Step 41 evidence](../evidence/0301.md#step-41-link-a-second-layer-to-show-badge) covers Link layer on an existing Boolean. Previously only instance swaps had this picker. A false override now hides both bound layers while the inheriting instance follows the default. The session matches Core through Undo and FIG reopen and rejects locked or already bound targets. Removing the second reference failed the comparison even with both layers still hidden.

Review caught a link that revealed an oversized layer on a different page and prevented navigation. The FIG worker now checks the affected instance frames before committing. Both visited and unopened pages remain accessible after a refused link.

[Step 42 evidence](../evidence/0301.md#step-42-detach-one-visibility-binding) covers Detach property on an editable layer in the web inspector. Step 41 could only add a binding. Detaching Icon leaves Show badge, Badge and the instance assignments intact. Undo restores the link. Core also preserves an individual visibility override when detaching after FIG import. The session checks both paths, including refused edits on locked layers and owners.

The worker rejects a detach that would put a remote instance beyond the raster limit. Chromium and WebKit exercise the inspector and reopen separate detached and restored copies. The captures show the top line returning on the overridden instance. Packaged Exact checks pass with the existing hostless limitations.

[Step 43 evidence](../evidence/0301.md#step-43-move-a-layer-between-two-booleans) covers moving Icon from Show badge to Show mark in one edit. Step 42 required detach and link. The inspector now sends the current binding with the new choice. The session checks both IDs and refuses stale or locked moves. One Undo restores the old binding. Both instance assignments match Core through Redo and FIG reopen. The worker rejects an oversized move even before the instance page has been visited.

The Chromium captures show the top line following the yellow mark after reopen. WebKit matched. Packaged Exact checks passed with the existing hostless gaps. Native component editing remains open and the full `0301/components` claim stays `unmeasured`.

Review checked an inherited destination after FIG import. Core and the session preserve the individual layer override during the move. The next FIG reopen shows the destination default. The port also enforces local locks beyond Core’s library protections.

[Step 44 evidence](../evidence/0301.md#step-44-link-a-second-text-layer) covers Link layer under an existing Text property. Step 43 offered this choice for visibility and instance swaps. Linking Caption now applies Button to the definition and inheriting instance and Upgrade to the overridden instance. One Undo restores Caption. Core and the session agree on text, dimensions, references and assignments through Redo and FIG reopen.

Locked layers and owners cannot accept links. The FIG worker rejects an auto-width layer whose overridden text would overflow an instance frame on an unopened page. Negative controls caught an incorrect width and an omitted instance check. Chromium and WebKit reopened the linked copy. The Chromium captures show the second line taking the first line’s value. Packaged Exact checks passed with the existing hostless gaps. Native component editing and live Figma remain open. The full `0301/components` claim stays `unmeasured`.

Review found that linking imported path lettering could drop the path and its glyphs. The new action excludes path text. A direct request now leaves the original path intact through FIG reopen.

[Step 45 evidence](../evidence/0301.md#step-45-detach-one-of-two-text-layers) covers detaching Caption while Label stays linked. With the Step 44 edit order the default remains Button. The overridden instance shows Upgrade on Label and Button on Caption. One Undo restores Upgrade on both. Core and the session agree directly and after FIG import, including the different reopened text when assigning the override last.

Locked layers and imported path lettering stay protected. Negative controls caught a width change and missing instance bounds checks. Chromium and WebKit passed the keyboard and FIG workflow. The captures show the second line returning to Buy while the first keeps Upgrade. Packaged Exact checks passed with the existing hostless gaps. Native component editing and live Figma remain open. The full `0301/components` claim stays `unmeasured`.

Review found identical detach labels when two text layers shared a name. The inspector now numbers colliding targets in layer order. With fresh folders, background AppKit passed the shape authoring checks after the reused folder stopped at polygon.

[Step 46 evidence](../evidence/0301.md#step-46-move-a-layer-between-two-text-properties) covers moving Caption from Label to Other in one edit. The definition and inheriting instance now show Details on Caption and the overridden instance shows More. One Undo restores Button and Upgrade. Both defaults, both assignments and the other links match Core directly and after FIG import.

The session rejects stale sources, locks and path lettering. The worker checks the destination override against instance bounds on visited and unopened pages. Chromium and WebKit reopened the moved FIG. The captures show the middle line changing while the first and third keep their values. Packaged Exact checks passed with the existing hostless gaps. Native component editing and live Figma remain open. The full `0301/components` claim stays `unmeasured`.

Review checked an inherited destination when the source override comes after linking. In both Core and the session, moving an imported Caption shows Details immediately and Upgrade on reopen. Assigning before linking gives Details throughout the move and reopen. Fresh folders again let background AppKit finish all eight shape checks.

[Step 47 evidence](../evidence/0301.md#step-47-detach-a-shared-instance-swap-layer) covers detaching one layer from a shared Instance swap on a set. The remaining link, default, assignment and child components match Core through Undo, Redo and FIG reopen. Assigning Custom before linking Second in Core gives Custom / Basic. Assigning after linking gives Custom / Custom. The Step 27 port records both swaps even for the earlier choice. Detach preserves the pair in each case.

Locked targets stay protected. An oversized default refused while linked fits after detaching the remote layer. Negative controls caught an omitted edit and the wrong child component. The captures show Second retaining Premium when the linked badge changes to Basic. Packaged Exact checks passed with the existing hostless gaps. Native component editing and live Figma remain open. The full `0301/components` claim stays `unmeasured`.

[Step 48 evidence](../evidence/0301.md#step-48-move-a-shared-instance-swap-layer) covers moving Second from Badge to Other in one edit on a set. Before this change the session rejected the move. The definition and inheriting instance now show Basic / Premium. Assigning Custom before linking Second in Core gives Custom / Premium after the move. Assigning it after linking gives Custom / Custom. An explicit Other assignment survives without forcing a new swap. Both defaults, the assignments and child components match Core directly and after FIG import through Undo, Redo and reopen.

Locks and cycles restrict the choices. Negative controls caught a forced destination swap and a missed raster overflow on another page. Chromium and WebKit reopened the moved FIG. The captures show the lower badge changing on the definition and inheriting card. Packaged Exact checks passed with the existing hostless gaps. Native component editing and live Figma remain open. The full `0301/components` claim stays `unmeasured`.

[Step 49 evidence](../evidence/0301.md#step-49-switch-variants-after-moving-second) extends the Step 48 checks past the move. Switching to Dark applies an explicit Other. Returning to Light shows Custom / Special. With Other inherited, Core matches the layer named Premium to Second in the Step 48 fixture and Badge to the first layer in the workspace. Both assignment orders match the session directly and after FIG import through Undo, Redo and reopen. The existing editor already handles both paths.

Negative controls caught a missing Other assignment and a wrong child with both assignments intact. Chromium and WebKit reopened Dark and switched back to Light. The captures show Basic on Dark and Custom / Basic on Light. Packaged Exact checks passed with the existing hostless gaps. Native component editing and live Figma remain open. The full `0301/components` claim stays `unmeasured`.

[Step 50 evidence](../evidence/0301.md#step-50-reset-after-returning-to-light) extends Step 49 through Reset instance. With inherited Other and matching Premium layers, assigning Custom after linking leaves Custom on Second until Reset restores Premium. With the workspace layer names, the return to Light already restores Premium. Reset keeps Badge = Custom and an explicit Other in either assignment order. Core and the session agree through Undo, Redo and FIG reopen. Clearing the imported card’s name override records an edit even when both badges look the same. On a fresh card with nothing to clear, Undo returns to Dark.

Controls caught a skipped reset, a lost assignment and a stale child. Chromium and WebKit reopened both copies. The captures show Custom above inherited Premium or explicit Basic. Packaged Exact and background AppKit shape checks passed with fresh document folders per launch. Hostless findings persist. Native component editing and live Figma remain open. The full `0301/components` claim stays `unmeasured`.

[Step 51 evidence](../evidence/0301.md#step-51-change-others-default-after-reset) follows Reset with a change to Other’s default from Premium to Custom. Light’s Second and Dark’s Badge follow the new default on the definitions and inheriting cards. Explicit Other swaps stay in place. Light’s first child still follows Badge. All 16 fresh and imported paths match Core through Undo, Redo and FIG reopen.

Controls caught a skipped edit, stale or forced children and missing assignments. Chromium and WebKit reopened both copies. The captures show inherited Custom and explicit Basic on Light and Dark. Packaged Exact checks and eight background AppKit shape checks passed with fresh document folders per launch. Hostless findings persist. Native component editing and live Figma remain open. The full `0301/components` claim stays `unmeasured`.

[Step 52 evidence](../evidence/0301.md#step-52-match-an-explicit-swap-and-change-the-default-after-reopen) follows Other from Custom to Basic and then to Premium after FIG reopen. On Light and Dark the explicit Basic assignments survive the first reopen, which drops the matching child swap overrides. Changing the default makes those children show Premium. Undo restores Basic and Redo shows Premium again. Reopening the Redo restores the assigned Basic children. The 24 fresh and imported paths match pinned Core.

Controls caught a skipped edit, missing assignments and incorrect children both live and after reopen. Chromium and WebKit passed both paths. Chromium captures show Premium alongside Other Override = Basic, then Basic after reopen. Packaged Exact and eight background AppKit shape checks passed with fresh document folders per launch. Hostless findings persist. Native component editing and live Figma remain open. The full `0301/components` claim stays `unmeasured`.

[Step 53 evidence](../evidence/0301.md#step-53-reset-while-basic-shows-premium) follows Reset instance during the mismatch on all 24 paths. Reset clears only the selected card’s imported name override. Undo restores it and Redo clears it again. Light and Dark keep their explicit Basic assignments while their children show Premium, just like the inherited children. FIG reopen restores Basic only where assigned. The session matches pinned Core.

Controls caught a skipped Reset, incorrect assignments and children, and lost name overrides on Undo. Chromium and WebKit passed both paths. The Chromium captures before Reset and after Redo are identical. Packaged Exact and eight background AppKit shape checks passed with fresh folders per launch. Hostless findings persist. Native component editing and live Figma remain open. The full `0301/components` claim stays `unmeasured`.

[Step 54 evidence](../evidence/0301.md#step-54-change-other-override-after-reset) follows Other Override from Basic to Custom after Reset on Light and Dark. The edited child immediately shows Custom. Undo restores the Basic assignment with a Premium child and no swap override. Reopening Undo shows Basic again. Redo and its FIG copy keep Custom while inherited cards stay Premium. All 24 paths match pinned Core.

Controls caught skipped edits, lost assignments and swaps, incorrect inherited children and incorrect history and FIG results. The full `0301/components` claim stays `unmeasured`.

[Step 55 evidence](../evidence/0301.md#step-55-change-other-default-after-custom) changes Other Default from Premium to Basic before reopening the Custom copy. Light and Dark inherited children follow Basic, Undo restores Premium and Redo restores Basic. Custom assignments and swaps survive throughout. The session and FIG copies matched pinned Core on 24 paths. The full `0301/components` claim stays `unmeasured`.

[Step 56 evidence](../evidence/0301.md#step-56-delete-other-after-changing-its-default-to-basic) deletes Other on Cards after changing its default to Basic. Both links and all Other assignments disappear. The layer swaps still show Custom or Special, inherited children stay Basic and Light keeps its separate Badge property. Undo restores Other and Redo removes it again. All 24 paths and their FIG copies match pinned Core. The full `0301/components` claim stays `unmeasured`.

[Step 57 evidence](../evidence/0301.md#step-57-reset-unbound-swaps-after-deleting-other) resets the explicit Light and Dark cards before reopening. Each Reset clears the selected unbound swap to Basic and keeps Light’s Custom Badge. If Light already inherited Basic, Undo restores the deleted property. All 24 paths match Core through history and FIG reopen. The full `0301/components` claim stays `unmeasured`.

[Step 58 evidence](../evidence/0301.md#step-58-selective-card-update-after-a-local-exposed-swap) restores editability to unlocked page-level library instances after FIG import. A local Icon swap survives a selective Card update, Undo, Redo and FIG reopen. The Card source follows the update while Button and Original keep their prior identities. The explicitly locked and later-page controls keep Original. The full `0301/components` claim stays `unmeasured`.

[Step 59 evidence](../evidence/0301.md#step-59-library-cards-in-locked-and-unlocked-frames) opens library Cards in plain consumer frames from Layers. The unlocked frame allows an exposed Icon swap. The locked frame allows inspection and blocks the edit. Both Cards receive a selective update and retain their respective icons through Undo, Redo and FIG reopen. The full `0301/components` claim stays `unmeasured`.

[Step 60 evidence](../evidence/0301.md#step-60-command-click-through-clear-card-padding) compares plain and deep presses inside library Cards in plain frames. Command or Ctrl reaches the rectangle behind clear padding or the painted parent where there is no rectangle. Plain clicks still select the Card. A painted Card keeps the deep click on its padding.

[Step 61 evidence](../evidence/0301.md#step-61-selective-card-update-in-horizontal-auto-layout) enables selecting library Cards in horizontal page frames. On loaded pages the marker moves by 40 units with the Card, the hugging frame grows to 240 and the fixed frame stays at 256. Undo, Redo and FIG reopen match Core and keep the exposed swap.

[Step 62 evidence](../evidence/0301.md#step-62-selective-update-on-an-unvisited-page) shows how export could save a wider Card inside a stale frame and write a lock onto an editable placement. Loading dependent pages before the update preserves sibling positions, frame sizing and explicit locks through history and two FIG saves. The current selection stays on the first page. The workspace refuses an update that would make Later exceed its raster limit.

[Step 63 evidence](../evidence/0301.md#step-63-update-button-after-a-local-icon-swap) preserves explicit Icon assignments when a selective Button update replaces the saved property ID. Edited Cards keep Local on both pages while other Cards inherit Fresh. Undo removes the new dependency and Redo restores it. The full `0301/components` claim stays `unmeasured`.

[Step 64 evidence](../evidence/0301.md#step-64-keep-icon-identity-across-local-library-publications) derives the local publication from the live design before FIG assigns new property GUIDs. Adding the first variable collection keeps the continuing Icon assignment through update, history and two FIG saves. Deleting and recreating Icon on the same layer does not carry its assignment to the replacement.

Next, check Reset after reopen and how a later default change reaches inherited placements.
