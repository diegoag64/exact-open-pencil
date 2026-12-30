# LLP 0207: Match auto layout, constraints and grid

**Type:** Plan
**Status:** Active
**Source:** `packages/taffy/release.json`, `packages/core/src/layout`, `packages/scene-graph/src/constraints.ts`, `packages/core/tests/layout`, `packages/vue/src/shared/input/flow-reorder.ts`, `packages/vue/src/shared/input/auto-layout/insertion.ts`, `packages/vue/src/shared/input/auto-layout/hover.ts`, `packages/vue/src/canvas/auto-layout/value-edit.ts`, `packages/vue/src/primitives/NumberField/NumberFieldRoot.vue`, `src/components/inputs/NumberField.vue`, `tests/e2e/editor/auto-layout`
**Related:** LLP 0204, LLP 0206
**Governs:** `engine/layout.mjs`, `engine/fig-document.mjs`, `engine/fig-grid.mjs`, `tools/layout.py`, `tools/layout`

## Properties

| Id | Statement | Check | Status |
|---|---|---|---|
| `0207/layout` | Each layout turn gives source-equivalent bounds and resolves measured text without feedback loops. (Step 3) | — | unmeasured |

## Implementation

1. Bind the pinned batched Taffy implementation behind a layout interface. Keep Exact shell layout separate. Connect dirty roots, constraints, nested flex, wrapping, grid tracks, absolute children, min/max and hug/fill/fixed sizing.
2. Wire inspector and canvas spacing controls, padding, alignment, auto-layout creation/removal, reordering and text remeasurement. Preserve layout-affecting undo transactions. Compare any native alternative against the pinned fork.

Step 2 is in progress. The document session takes a `layout` intent for a top-level frame, component, component set or instance: add or remove auto layout, toggle flex wrap, change one padding side, the flex primary or counter-axis gap or a grid gap, align both axes of a flex frame, or set an auto-layout frame's width or height to Hug or Fixed. Each change is one Core undo step. Editing a variable-backed gap detaches the binding inside that step.

4. Route the existing layout intents through the `.fig` worker. On a synthetic FIG, a gap edit and a Hug height edit match Core's settled frame and child projections and returned rasters through undo and redo.

5. Wire one flex gap control in the web workspace inspector. The Chromium probe checks one layout intent, a canvas repaint matching Core's child spacing, restoration through workspace Undo and Redo, and selection when a canvas click commits a focused gap edit.

6. Verify a workspace inspector gap edit across FIG save and reopen. Pinned Core reads the downloaded copy and matches the edited gap and boxes. A fresh Chromium context reopens that copy with the edited gap and canvas spacing, clean and without history.

7. Wire one padding control (`paddingTop`) in the web workspace inspector. The Chromium probe checks one layout intent, a canvas repaint matching Core's top padding and child spacing, Escape cancel and invalid-value guards, restoration through workspace Undo and Redo (including Undo from a focused edit), and selection when a canvas click commits a focused padding edit.

8. Wire the remaining individual padding controls (`paddingRight`, `paddingBottom`, `paddingLeft`) in the web workspace inspector. Compare the Hug frame and child positions with Core after each edit, Undo and Redo.

9. Wire paired Horizontal and Vertical padding in the web workspace inspector. Symmetric frames show paired fields unless Individual padding is enabled; asymmetric frames show the four sides. Each paired edit updates both sides in one layout intent and one undo step. The Chromium probe compares the Hug frame and child pixel boxes with Core through each edit, Undo and Redo.

10. Wire the flex alignment grid and Auto gap in the web workspace inspector to the existing two-axis layout intent. Map the grid to the horizontal or vertical flow and offer Auto only without wrapping. Compare the fixed frame and child pixel boxes with Core through alignment edits, Undo and Redo.

11. Wire width and height Hug/Fixed controls in the web workspace inspector for a single top-level auto-layout frame, component, component set or instance. Use the existing sizing intents. Compare frame and child pixel boxes with Core through both axis changes, Undo and Redo.

12. Wire grid column and row gaps in the web workspace inspector for a single top-level grid container. Use the existing grid gap intents, with one Undo step per axis edit. Compare canvas pixels through both edits, Undo and Redo after setting grid mode through the existing worker intent.

13. Preserve grid mode, track sizing, gaps and child placement in the standard FIG fields on Save Copy and full writes. Reopen the downloaded bytes without a mode edit, and compare the clean workspace with the settled Core layout.

    The standard scratch command now passes with the pinned FIG bundle's effect-binding rewrite enabled, without a workaround.

14. Expose Freeform, Vertical, Horizontal and Grid in the localized web inspector for a single eligible top-level frame, component, component set or instance. Route each mode change through the existing layout intent as one Core undo step. Create a grid through the inspector and compare settled boxes and canvas pixels with Core through the change, Undo and Redo.

15. Wire flex wrap and counter-axis gap in the localized web workspace inspector for a single eligible top-level flex container. Route `layoutWrap` and `counterAxisSpacing` through the document session's `layout` intent as one Core undo step each, resetting `SPACE_BETWEEN` alignment to `MIN` when enabling wrap and showing the counter-axis gap only while wrapped. Compare settled boxes and canvas pixels with Core through wrap toggle, counter-axis gap edit, Undo and Redo.

16. Wire width and height Fill/Fixed controls for visible, unlocked, in-flow children of an eligible top-level flex or grid container. Offer Hug for a child that is itself an auto-layout container. Route each change through the document session as one Core undo step, checking the owning frame's raster bounds. Compare settled worker boxes and canvas pixels with Core through each edit, Undo and Redo.

17. Wire localized column and row track controls for a single eligible top-level grid container. Add, remove and change FR, Fixed and Auto tracks through the layout intent, one Core undo step per edit. Compare the projected templates, settled boxes and canvas pixels with Core through each edit, Undo and Redo.

18. Reorder eligible direct in-flow siblings of a single page-level flex container with before and after drops in Layers. Use the full graph child list for the insertion index, preflight the owning frame's raster bounds and record each change as one Core undo step. Compare child order, settled boxes and canvas pixels with Core through edits, Undo and Redo.

19. Reorder one eligible in-flow child within its top-level flex frame by dragging on the canvas. Follow the drag distance in unwrapped flows and the pointer's line and slot in wrapped flows. Draw the insertion marker without changing the document during the drag; commit the settled reflow as one undo step on release.

20. Scrub the primary-axis gap of one eligible top-level flex frame on the canvas. Show a transient reflow without changing the document or revision; commit the new gap as one layout edit on release. Compare the preview, settled reflow and history with the pinned source for vertical, right-to-left and wrapped flows.

21. Scrub the counter-axis gap between wrapped lines of one eligible top-level flex frame on the canvas. Preview the reflow without changing the document or revision and commit one `counterAxisSpacing` edit on release. Compare wrapped rows and columns with the pinned Core layout through preview, settlement, Undo and Redo.

22. Scrub the top padding of one eligible top-level flex frame on the canvas. Preview reflow without changing the live document, and commit one `paddingTop` edit on release. Compare the preview, settled reflow and one-step history with pinned Core.

23. Scrub the right padding of the same eligible frame on the canvas. Drag leftward to increase padding, and compare the transient preview, zero clamp, settled reflow and one-step history with pinned Core.

24. Scrub the bottom padding of the same eligible frame on the canvas. Drag upward to increase padding. Compare the transient preview, zero clamp, settled reflow and one-step history with pinned Core, and check priority where the padding handles overlap.

25. Scrub the left padding of the same eligible frame on the canvas. Drag rightward to increase padding. Compare the transient preview, zero clamp, settled reflow, one-step history and overlap priority with pinned Core.

26. Double-click the top-padding tick of the same eligible frame to open a numeric editor. Preview reflow without changing the live document, follow canvas panning, cancel with Escape, and commit a valid change as one `paddingTop` edit. Compare preview, settled reflow and history with the pinned padding editor.

27. Double-click the right-padding tick of the same eligible frame to open its numeric editor. Compare transient and settled reflow and history with pinned Core, and verify that overlapping top- and right-padding ticks open and edit the field chosen by the pinned padding editor.

28. Double-click the bottom-padding tick to edit its value. Compare the preview, Escape, zero clamp and undo/redo with pinned OpenPencil. At the Step 24 overlap points, verify which editor opens and which field changes on Enter.

29. Double-click the left-padding tick to edit its value. Compare preview, cancellation, clamping, reflow and history with pinned OpenPencil. Check which field opens and changes at the five Step 25 points and reopen the saved edit in Core and the workspace.

30. Double-click a primary-axis gap tick to edit `itemSpacing` on the selected frame. Match pinned Vue's gap priority at overlapping ticks and track the chosen pair through reflow, including a split across wrapped lines. Compare preview, cancellation, zero clamp, history and FIG reopen in the Step 20 flows.

31. Drag the open canvas gap or padding number field horizontally. Match the pinned number field's 2 px threshold and whole steps. Preview reflow, restore the open field on cancellation and commit one change on release. Check typing, zero clamp, history and FIG reopen alongside direct tick dragging.

32. Cancel a canvas spacing edit when selection changes or the frame disappears. Check the open field and direct tick while a preview is pending. Release late, undo deletion and reopen the saved FIG to verify that only the committed spacing survives.

33. Cancel an open spacing field or direct tick drag before navigating to another page. Preserve the preview at a page boundary. Compare page changes and graph replacement with pinned Vue, then return to the original page or file and check delayed replies, bitmap disposal, late release, history and FIG reopen.

34. Keep the open padding or gap editor focused and anchored to the displayed tick while panning. Follow the preview through pointer release and delayed camera updates. Check further typing, lost capture, Escape, one-step commit, history and FIG reopen.

35. Add and remove a minimum width from the Width menu on an editable top-level auto-layout frame. Start at the rounded width, keep the current sizing mode and allow positive numeric edits in Min W. FIG reserves zero for an absent minimum. Compare cancellation, reflow, history and FIG reopen with pinned Vue and Core.

36. Add, edit and remove Max W on the same frames. Preserve Hug, explicit zero and the existing minimum. Compare the pinned actions, settled boxes, overflow and history with and without Min W. Reopen both limits and save again after removal.

37. Add and remove Min H from the Height menu on editable top-level auto-layout frames. Round the current height on Add, keep both sizing modes and reject minima that FIG reads as absent. Compare vertical reflow, cancellation, independent width edits, history and FIG reopen with pinned Vue and Core.

38. Add, edit and remove Max H from the Height menu on editable top-level auto-layout frames. Round the current height on Add and preserve explicit zero across FIG saves. Compare unclipped overflow, Min H precedence, independent Max W edits, cancellation and history with pinned Vue and Core.

39. Give each existing Min W, Max W, Min H and Max H field a localized menu with Set to current and Remove. Round the settled axis as in `packages/vue/src/controls/layout/helpers.ts` and use one layout edit for a changed value. Preserve explicit zero maxima and disable a rounded zero minimum because FIG would drop it. Compare minimum precedence, independent width and height changes, cancellation, reflow, history and FIG reopen.

40. Preview Min H as the user types in the web inspector. Render the selected frame in an isolated layout trial, discard superseded replies and restore the original boxes on Escape or invalid input. Commit one layout intent on Enter or blur. Compare Min H precedence over Max H, independent width edits, zero and underflow rejection, reflow, history and FIG reopen with pinned Vue and Core.

41. Preview Max H through the same worker trial as Min H. Preserve an explicit zero maximum, apply the existing minimum and use the reflowed child boxes for a canvas click before blur. Compare cancellation, delayed replies, history and FIG reopen against pinned Vue and Core with `python3 tools/layout.py --step 41`.

42. Preview Min W in the web inspector using the size limit trial. Compare the painted frame and moved children with pinned Vue when the minimum exceeds Max W. Check cancellation, delayed replies, click selection, history and FIG reopen with `python3 tools/layout.py --step 42`.

43. Preview Max W in the web inspector through the same size limit trial. Compare zero with and without Min W against pinned Vue. Check cancellation, delayed replies, selection after horizontal reflow, Undo, Redo and FIG reopen with `python3 tools/layout.py --step 43`.

**Next:** Compare Arrow Up and Arrow Down in a focused size limit field with the pinned NumberField. Check the zero boundary, modifiers and undo grouping. Deeper nested layers, the remaining inspector and canvas controls, and text remeasurement with loaded fonts are still open in Step 2.

## Verification

3. Resize a wrapped card, edit a nested grid label and change a variable-backed gap. Compare every affected box and the settled frame after undo, reflow and reload. Detect repeated invalidation on an unchanged tree and measure work on unrelated siblings.

## Proof

[Step 43 evidence](../evidence/0207.md#step-43-live-maximum-width) compares the missing Max W 76 preview on `cadfac26` with the painted trial on arm64 macOS 26.6.2. Headless Chromium and WebKit matched widths of 16 and 0 at Max W 0, restored the original width after Escape, selected the moved Blue child and passed five edits through history and FIG reopen. Step 4 still fails on the unsupported page. Inspect the nodes remaining after Flatten. The full layout property remains unmeasured.

On the same host, Swift 6.4 resolved the SDK overload that blocked Swift 6.3.3. Background `python3 tools/native.py --authoring` stopped at Polygon. All eight shapes passed with fresh folders for the later launches. Compare the files left by the first trial. Hostless `exact verify` still flags the same two welcome controls on main and the branch. Isolate them separately.

[Step 42 evidence](../evidence/0207.md#step-42-live-minimum-width) compares the missing preview on `6a4abb47` with Min W 112 and 236 on `68adc2d7`. Headless Chromium and WebKit restored the original 88.75 width on Escape, selected Blue beyond the old frame and passed five edits, Undo, Redo and five FIG decodes each. Step 4 still stops on the unsupported page. Hostless Exact verification on both revisions flags the unnamed combobox and an occluded control. Isolate those controls in a minimal welcome screen next. The full layout property remains unmeasured.

Background `python3 tools/native.py --authoring` on macOS 26.6.2 stopped in Exact `d877907d` before launch. Swift 6.3.3 and 6.4 both found an ambiguous `withUnsafeMutableBytes` in `ControlTrace.swift:100` in isolation. Repeat the build when the SDK resolves that overload.

[Step 41 evidence](../evidence/0207.md#step-41-live-maximum-height) covers the missing preview on `f89a3d3f` and the focused Max H field in headless Chromium and WebKit on arm64 macOS 26.6.2. Max H 0 gave height 16 with Min H 16 and height 0 after removal. Both browsers restored the original pixels on Escape, selected Blue above the original frame on click and passed five edits, undo, redo and five FIG decodes each. The full layout property remains unmeasured.

Step 4 and the Exact checks reproduced the Step 39 limits on `f89a3d3f` and `ddda4238`. Background AppKit authoring on `ddda4238` stopped at Polygon after Section and passed the remaining trials with fresh folders. The isolation checks below remain open.

[Step 40 evidence](../evidence/0207.md#step-40-live-minimum-height) compares the missing Min H preview on `2ff88cde` and `7d84e619` with the focused field and reflowed frame in headless Chromium and WebKit on arm64 macOS 26.6.2. Both passed cancellation, delayed replies, five edits, undo, redo and five decoded FIG downloads each. A press on the moved child now uses the visible preview boxes and selects that child after blur commits the edit. The full layout property remains unmeasured.

Step 4, raw web imports, hostless verify and governs reproduced the Step 39 limits below on both `7d84e619` and the branch. Background AppKit authoring on `2ff88cde` again stopped at Polygon in the shared folder and passed the remaining trials in fresh folders. The isolation checks below remain open.

[Step 39 evidence](../evidence/0207.md#step-39-set-to-current) covers the missing field menu on `e00a3483`, nine edits and six decoded FIG copies per browser on arm64 macOS 26.6.2. Stock `python3 tools/layout.py --step 39` passed in Chromium after integrating `29305479`. Headless WebKit passed with separate persistent profiles. The full layout property remains unmeasured.

On that host Step 4 still accepts Flatten with two populated frames remaining. Compare those frames individually against the worker eligibility check. Raw `exact check web` needs generated imports and passes via the publication build. Retry `exact verify` with a hostless newDesign provider and `exact governs tools/layout.py` after repairing LLP 0202's property format. Background `python3 tools/native.py --authoring` stopped at Polygon at revision 0 after Section. Polygon, Star and nested rectangle passed with fresh folders. Isolate files left by the first trial individually.

[Step 38 evidence](../evidence/0207.md#step-38-maximum-height) compares the missing action and invalid intent on `03347737` with 11 edits, undo, redo and nine decoded FIG copies per browser on arm64 macOS 26.6.2. Headless Chromium and WebKit passed with the root-relative import in scratch. Rerun stock `python3 tools/layout.py --step 38` when the demo URL guard accepts that import. Step 4 still fails at Flatten on base and head. Inspect the remaining nodes there. Exact verify and governs still hit the hostless provider and LLP 0202 format gaps below. Background AppKit again passed Polygon only in a fresh folder. Isolate shared witness state next.

[Step 37 evidence](../evidence/0207.md#step-37-minimum-height) covers the missing action on `e79c22a1`, zero and underflow rejection, four edits and a second fixture that collapses on removal. Headless Chromium and WebKit each checked six FIG copies on arm64 macOS 26.6.2. Stock `python3 tools/layout.py --step 37` hits the same demo URL guard as Step 36. Retest with the emitted root-relative import. Step 4 still stops at Flatten on base and head. Inspect the remaining nodes in that fixture. The hostless provider and LLP 0202 format gaps below persist. Background AppKit again passed Polygon only in a fresh folder. Isolate the shared witness state next.

[Step 36 evidence](../evidence/0207.md#step-36-maximum-width) covers rounding, numeric underflow, zero-width frames, minimum precedence, ten edits and FIG round trips in headless Chromium and WebKit on arm64 macOS 26.6.2. Stock `python3 tools/layout.py --step 36` hits the demo URL guard. Rerun when the guard accepts the root-relative module import emitted by Exact `157af20c`.

On that host, background `python3 tools/native.py --authoring` stopped at Polygon after Section. The same signed build passed each remaining launch in a fresh folder. Compare the shared folder state before Polygon. Hostless `exact verify` still needs a provider for `drawing-view.newDesign`, exercised in the target build. Recheck `exact governs tools/layout.py` when the existing LLP 0202 check format is corrected.

[Step 35 evidence](../evidence/0207.md#step-35-minimum-width) covers the Width menu, numeric drafts, frame and child boxes, three undo steps and FIG copies with and without the limit in headless Chromium and WebKit on arm64 macOS 26.6.2. The base lacked Add min width. Stock `python3 tools/layout.py --step 35` stops at the demo URL guard. Rerun once it matches the root-relative import from Exact `157af20c`.

[Step 34 evidence](../evidence/0207.md#step-34-spacing-editors-during-canvas-pan) covers the column gap and top padding in headless Chromium and WebKit on arm64 macOS 26.6.2. Middle press blurred the editor on the base. The field now follows the same transform as the canvas, including a reflow between release and the camera reply. Stock `python3 tools/layout.py --step 34` stops at the demo URL guard. Rerun when the guard accepts the pinned SDK's root-relative import. Background AppKit authoring stopped at Polygon with revision 0 and nine nodes. Retry the shape in a fresh folder.

[Step 33 evidence](../evidence/0207.md#step-33-page-changes-and-graph-replacement) covers gap and top padding in headless Chromium and WebKit on arm64 macOS 26.6.2. The base dropped Page Down during a tick drag and blurred the field at the first page boundary. The existing tab switch already cancelled previews when replacing the active graph. Stock `python3 tools/layout.py --step 33` still stops at the demo URL guard. Rerun when it accepts the pinned SDK's root-relative import. The browser runs used the Step 31 scratch adjustment.

On the same host, `python3 tools/file.py --viewport` stops in `pageWorker` reading `panePages.slice`. The focused background AppKit page probe also opened the Unsupported page where it expected refusal. Inspect the third page's nodes and worker response alongside the Step 4 Flatten fixture and the missing error in `pageCanvas`. The full layout property remains unmeasured.

[Step 32 evidence](../evidence/0207.md#step-32-cancelling-canvas-spacing-edits) covers gap and top padding in headless Chromium and WebKit on arm64 macOS 26.6.2. The base kept the field open behind a delayed worker reply. A direct tick drag also delayed showing the deletion until release. Cancel the active spacing gesture when the document changes, before waiting for its snapshot. Rerun stock `python3 tools/layout.py --step 32` when the demo URL guard accepts the pinned SDK output. The browser probes used the Step 31 scratch adjustment.

[Step 31 evidence](../evidence/0207.md#step-31-workspace-canvas-number-field-scrubbing) covers five gap flows, pointer cancellation, reflow, history and saved FIGs. On arm64 macOS 26.6.2, `python3 tools/layout.py --step 31` stops at the same demo URL guard as Step 30. Rerun stock when it recognizes the pinned SDK's root-relative import. Step 4 still fails on base and candidate. Inspect the remaining nodes in the unsupported-page Flatten fixture.

The field is web-only. Background `python3 tools/native.py --authoring` stopped at Polygon with revision 0 and nine nodes. Try Polygon first in a fresh folder. Hostless `exact verify` still needs the drawing view's new-design provider. Exercise that action on the target host.

[Step 30 evidence](../evidence/0207.md#step-30-workspace-canvas-primary-axis-gap-numeric-editor) covers five flows, two priority points, the wrapped preview camera regression and FIG reopen in headless Chromium and WebKit. The web editor targets the existing ticks. On arm64 macOS 26.6.2, `python3 tools/layout.py --step 30` hits the Step 29 URL guard. Rerun stock when the guard matches the pinned SDK. Step 4 still fails on base and candidate at the unsupported-page Flatten assertion. Isolate the remaining nodes in that fixture. Hostless Exact verification still needs the drawing view's new-design provider. Check that path on a host.

On the same host, `python3 tools/native.py --authoring` stopped at Polygon with revision 0 and nine nodes. Run Polygon first in a fresh folder to isolate the effect of prior trials.

[Step 29 evidence](../evidence/0207.md#step-29-workspace-canvas-left-padding-numeric-editor) covers the five overlap cases and FIG reopen in headless Chromium and WebKit. On macOS 26.6.2, `python3 tools/layout.py --step 29` hit the Step 28 demo URL guard. Rerun the stock command when the SDK and guard agree. The Step 4 unsupported-page assertion also fails on the Step 28 base. Isolate its Flatten fixture before rerunning the worker suite. The numeric editor is web-only.

On the same host, `python3 tools/native.py --authoring` stopped at the background Polygon trial at revision 0. Run Polygon first in a fresh probe folder to check for state carried over from Rectangle. Hostless `exact verify` still lacks the newDesign provider.

[Step 28 evidence](../evidence/0207.md#step-28-workspace-canvas-bottom-padding-numeric-editor) covers the bottom-padding editor in headless Chromium and WebKit. On macOS, `python3 tools/layout.py --step 28` stops at the demo URL guard because the pinned SDK emits a root-relative module URL. The probes used the matching guard in disposable copies. Rerun the unmodified command after the SDK update. AppKit interaction and reopening this edit remain untested.

[Step 27 evidence](../evidence/0207.md#step-27-workspace-canvas-right-padding-numeric-editor) covers the right-padding numeric editor, transient reflow, cancellation, click-away commit, clamp, history and overlapping tick priority.

[Step 26 evidence](../evidence/0207.md#step-26-workspace-canvas-top-padding-numeric-editor) covers the top-padding numeric editor, transient reflow, cancellation, click-away commit, clamp and history.

[Step 25 evidence](../evidence/0207.md#step-25-workspace-canvas-left-padding) covers the left-padding scrub, cancellation, clamp, overlap priority, settled reflow and history.

[Step 24 evidence](../evidence/0207.md#step-24-workspace-canvas-bottom-padding) covers the bottom-padding scrub, cancellation, clamp, overlap priority, settled reflow and history.

[Step 23 evidence](../evidence/0207.md#step-23-workspace-canvas-right-padding) covers the right-padding scrub, cancellation, settled reflow and history.

[Step 22 evidence](../evidence/0207.md#step-22-workspace-canvas-top-padding) covers the top-padding scrub, cancellation, settled reflow and history. The inherited Step 7 inspector-focus assertion also fails on the Step 21 base.

[Step 21 evidence](../evidence/0207.md#step-21-workspace-canvas-counter-axis-gap) covers wrapped rows and columns, transient preview, settled reflow and history.

[Step 20 evidence](../evidence/0207.md#step-20-workspace-canvas-primary-axis-gap) covers primary-axis gap preview, settled reflow and history.

[Step 19 evidence](../evidence/0207.md#step-19-workspace-canvas-flex-child-reorder) covers canvas placement, settled reflow and history.

[Step 18 evidence](../evidence/0207.md#step-18-workspace-flex-child-reorder) covers Layers drops, reflow and history.

[Step 17 evidence](../evidence/0207.md#step-17-workspace-grid-track-controls) covers the track inspector, reflow and history.

[Step 16 evidence](../evidence/0207.md#step-16-workspace-child-fill-and-fixed-sizing) covers child sizing and the comparison with pinned Core.

[Step 15 evidence](../evidence/0207.md#step-15-workspace-flex-wrap-and-counter-axis-gap) covers inspector wrap toggle, counter-axis gap edits, reflow and Core geometry through Undo and Redo.

[Step 14 evidence](../evidence/0207.md#step-14-workspace-layout-mode-controls) covers inspector grid creation, switching modes and Core geometry through Undo and Redo.

[Step 13 evidence](../evidence/0207.md#step-13-grid-fig-save-and-reopen) records the standard Chromium check with the effect-binding rewrite enabled.

[Step 12 evidence](../evidence/0207.md#step-12-workspace-grid-gaps) covers the web workspace grid gap controls, repaint and history.

[Step 11 evidence](../evidence/0207.md#step-11-workspace-width-and-height-sizing) covers the web workspace sizing controls, repaint and history.

[Step 1 evidence](../evidence/0207.md) records the pinned checks, failing baseline, negative controls and visual. [Step 2 transaction evidence](../evidence/0207.md#step-2-layout-transaction-and-undo) covers the session intent and undo. [Alignment and sizing evidence](../evidence/0207.md#alignment-and-sizing-transactions) adds direct Core comparisons for flex and grid and checks for stable reflow after undo and redo. [Step 4 evidence](../evidence/0207.md#step-4-fig-worker-routing) covers the worker boundary. [Step 5 evidence](../evidence/0207.md#step-5-workspace-flex-gap) covers the web workspace gap control, repaint and history. [Step 6 evidence](../evidence/0207.md#step-6-workspace-fig-save-and-reopen) covers the downloaded copy and the fresh reopen. [Step 7 evidence](../evidence/0207.md#step-7-workspace-top-padding) covers the web workspace top padding control, repaint and history. [Step 8 evidence](../evidence/0207.md#step-8-workspace-right-bottom-and-left-padding) covers the other individual padding controls and their reflow and history. [Step 9 evidence](../evidence/0207.md#step-9-workspace-paired-padding) covers paired padding, the individual toggle and history. [Step 10 evidence](../evidence/0207.md#step-10-workspace-flex-alignment) covers flex alignment, Auto gap, repaint and history. The full Step 3 property remains unmeasured.
