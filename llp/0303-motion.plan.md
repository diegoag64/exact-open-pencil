# LLP 0303: Preview interactions, motion and presentations

**Type:** Plan
**Status:** Active
**Source:** `packages/scene-graph/src/behaviours`, `packages/scene-graph/src/motion`, `packages/scene-graph/src/slides`, `packages/fig/src/node-change/slides`, `packages/core/src/editor/slides`, `packages/core/tests/editor/slides.test.ts`, `packages/core/src/present`, `src/components/slides/SlidesPanel.vue`, `src/app/editor/present`, `src/components/slides/present/PresentButton.vue`, `src/views/PresenterView.vue`, `tests/e2e/components/behaviours.spec.ts`, `tests/e2e/motion`, `tests/e2e/slides`
**Related:** LLP 0301, LLP 0205
**Governs:** `engine/motion.mjs`, `engine/presentation.mjs`, `engine/behaviours.mjs`, `engine/session.mjs`, `engine/fig-document.mjs`, `app/modules/workspace/web/index.mjs`, `app/modules/workspace/web/locale.mjs`, `app/modules/workspace/web/style.mjs`, `app/modules/workspace/web/speaker-window.mjs`, `tools/session/suite.mjs`, `tools/session/motion.mjs`, `tools/session/behaviours-probe.mjs`, `tools/session/web-behaviours-probe.mjs`, `tools/session/motion-variants-fixture.mjs`, `tools/session/motion-variants-probe.mjs`, `tools/session/slide-build-probe.mjs`, `tools/session/presentation-probe.mjs`, `tools/session/web-presentation-probe.mjs`, `tools/file.py`, `tools/file/motion-fixture.mjs`, `tools/file/motion.mjs`, `tools/file/behaviour-fixture.mjs`, `tools/file/behaviour.mjs`

## Properties

| Id | Statement | Check | Status |
|---|---|---|---|
| `0303/motion` | A fixed playback clock produces the same state, sampled frames and slide order across preview and presentation. | — | unmeasured |

## Implementation

1. Implement in-place interactive states, triggers, overlay/dialog/popover handling and transitions. Keep preview state out of persisted edits. Add keyframes, easing, presets, timelines, scrubbing, builds and Lottie playback.
2. Implement DECK creation and editing, grid, filmstrip, reorder, skipped slides, size, notes, presentation, speaker window and keyboard routes. Persist authored tracks and slide settings independently of current playback.

## Progress
Step 1 added the read-only session seek, `sampleMotion(frameId, time)`. It samples a top-level frame using Core's track evaluator and motion layout, clamps the clock without looping, and refuses layout-dependent text samples without a measurer.

Step 2 added a scrub control for a selected top-level frame with motion. The FIG worker samples with the renderer's text measurer and draws transient pixels instead of changing document layers. The Chromium probe checks three clocks and compares saved layers before and after.

Step 3 adds fixed-clock playback to the same web preview, using the frame's autoplay and loop settings without writing document state. Play and Pause share the scrub playhead, and scrubbing stops playback.

Step 4 projects visible, unskipped top-level frames and slides in document order. A read-only presentation controller navigates and seeks that order at a fixed clock. Attached views list slides and sample the chosen slide through the existing motion seek. The standalone Node probe passed with expected failures in both negative controls; the Bun session and SDK browser checks could not start on the verification VM.

Step 5 connects the projected slide order to a web presenter. It fits the current top-level slide in the active canvas, uses the FIG worker's measured motion raster, and leaves the editing camera and document unchanged. The inspector provides keyboard and pointer navigation, play/pause, and a fixed-clock seek. Static slides do not run the playback clock. This is not the separate presenter/speaker window or a nested DECK filmstrip.

Step 6 compares held-clock easing variants, ordered presets and stroke trim against the pinned Core slide player and headless renderer. The session suite verifies read-only sampling and FIG reopening. The Step 7 rerun with the pinned Exact SDK verified the workspace FIG scrub and saved-copy comparison.

Step 7 adds read-only build samples to top-level presentation slides. The build clock measures seconds from slide entry or from the last click, separately from the existing timeline clock. Held samples match Core for an automatic entrance, click-triggered steps, sequential layers and an exit. The merged session suite passed 160 Bun cases and 147 Chromium worker cases. The session and headless renderer checks do not exercise presenter controls or imported nested DECK slides.

Step 8 connects top-level slide builds to the web presenter. Automatic steps play on entry; Next plays pending click steps before advancing and settles an interrupted step. Previous undoes the last click step or enters the previous slide with its build complete. Chromium verified the rendered build pixels, pointer and keyboard navigation, restoration of the editing canvas and unchanged saved FIG layers.

Step 9 admits imported DECKs to the web workspace and presents the slides in the first grid's row and child order, omitting skipped slides. The Node probes verify deck order and workspace navigation; the real-file browser and session checks are blocked on the verification host's missing runtimes.

Step 10 adds read-only, held-clock sampling from an imported DECK slide to the next presented slide. It uses the outgoing slide's transition and returns ordered frames and build and timeline overlays. The standalone Node probes passed; the Core comparison and imported-file browser checks remain blocked on this host. This does not play transitions in the web presenter.

Step 11 connects forward DECK transitions to the web presenter. The worker draws Core's clipped slide frames and transient overlays in order; the presenter starts at zero, keeps the outgoing playhead and settled builds, and enters the incoming slide on completion. The standalone Node probe verifies fixed clocks, instant cuts, interruption and stale-reply handling without document edits. The real DECK rendering and archive checks are still blocked on the verification host's missing runtimes.

Step 12 connects timed DECK advance to the web presenter. The delay starts when the slide first paints, and timed departure preserves the current timeline and leaves pending click builds unplayed. The standalone Node probe verifies the deadline, instant cuts, cancellation and unchanged document state. The real DECK rendering and archive checks remain blocked on this host.

Step 13 adds Up/Down, Space, Enter, Home and End to the web presenter, preserving native activation and range keys where appropriate. Home and End jump directly, canceling active transitions and outgoing timed advance without changing the document. The Node probe fails on the Step 12 workspace and passes with the routes enabled; browser input and rendering remain unverified on this host.

Step 14 projects speaker notes on DECK and top-level slides. The web presenter displays the current slide's notes as read-only text with a localized accessible label. Notes stay on the outgoing slide through a transition, clear on slides without notes and on exit, and do not change the editing state. The Node probes and isolated Chrome fragment passed; the packaged DECK check remains blocked on the missing pinned SDK and reference runtime.

Step 15 ran the packaged browser checks on a host with the pinned runtimes, the first browser run of the DECK checks. The DECK fixture has notes on two slides and none on a third. Headless Chromium drives keys from the presenter bar, its buttons and the timeline range, follows the notes through manual and timed transitions and exit, and compares the saved DECK copies. The run corrected two fixture expectations that had never executed: the decoded linear easing carries its Bezier handles, and at the timed midpoint the outgoing layer behind a waiting timeline is still invisible, as in pinned Core's `timelinePosition`. The product code did not change.

Step 16 shows the incoming slide number and speaker notes as soon as a manual or timed transition starts, matching pinned Core. The outgoing slide still owns rendering, its timeline and builds until arrival. The Node probes and an isolated headless Chrome capture verified the display; the updated packaged DECK probe could not run on this host.

Step 17 ran the packaged held-clock DECK probe with the pinned Exact SDK and OpenPencil runtime. The probe now waits for the transition to finish before advancing the clock toward the next slide's deadline. Chromium verified the incoming slide counter and speaker notes at manual and timed midpoints, along with unchanged saved DECK and FIG fields. WebKit runs the same keyboard checks from the presenter bar, buttons and timeline range.

Step 18 adds reversible speaker notes editing in the web inspector for imported DECK and top-level slides. The presenter still displays notes without editing them. The session and packaged browser probes verify Undo/Redo and save/reopen, and the decoded DECK comparison shows that only the target slide's notes changed.

Step 19 adds reversible skip and unskip to the web inspector. Its slide picker includes skipped slides without changing the presenter's filtering or transition order. The edit changes only the chosen slide's skip setting.

Step 20 adds Move earlier and Move later to the web DECK inspector. Each action moves a slide one place within its row and creates one undo step. The picker counts skipped slides. The presenter omits them before and after save and reopen. Imported slide names survive the move.

Step 21 adds Move to previous row and Move to next row. The web inspector appends one slide to an adjacent populated row and keeps at least one slide in the source row. In a manually positioned row, a slide that would overlap another moves to the right of the occupied area. The workspace refuses a move that would make a visible grid too large to render. Undo and Redo restore the slide's position, parent, both sibling lists and presenter order. The downloaded DECK reopens with imported names and notes intact.

Step 22 lets the web inspector move a row's only slide to an adjacent row. The session removes the source row only when no children remain. One Undo restores its ID, name, grid position and geometry. Redo removes it again. The session checks auto layout against Core. Chromium and WebKit verify the manual grid, presenter and saved copies through FIG reopen.

Step 23 adds Move to new row to the web inspector. It appends a Core section in one edit, keeps the picked slide's identity and places the section below existing content in manual grids. The session compares automatic layout and history with Core. Chromium and WebKit verify presenter order, raster refusal and the new row through FIG reopen and a second save.

Step 24 adds a position picker to Move to new row. It defaults to the end and can insert before a named section by ID. Manual grids use the available gap and shift lower rows together to make room. Automatic grids use Core layout. One Undo restores the previous structure and positions, including a removed source section.

Step 25 adds **Choose destination**, **Move before** and **Move after** to the web DECK inspector. A slide can move to either side of a slide in another row, including a skipped slide. The inspector uses row and slide numbers to distinguish duplicate names. The session matches Core's child order and automatic layout in one undo step. Manual rows retain their positions unless the incoming slide needs to clear an overlap.

Step 26 adds **Add slide after** to the web DECK inspector. It inserts one blank slide after the picked slide, including a skipped one, with the same dimensions and Core's default fill, clipping and slide settings. Only the new slide takes its presentation number as its name. Automatic rows reflow. If a row wraps in a manual grid, sections it reaches shift together to clear it. The shift stops at the first sufficient gap. In a manual row the new slide starts at the picked slide's right edge and clears occupied space. Undo restores the original pick and Redo picks the same new slide again.

Step 27 adds **Duplicate slide** to the web DECK inspector. It clones the picked slide and its descendants with fresh IDs, inserts the copy after its source and picks it. It uses the same Core clone primitive as `duplicateSlides`, but preserves imported titles and uses Step 26's manual layout and raster guards. Undo picks the source; Redo picks the same copy again.

Step 28 adds **Delete slide** to the web DECK inspector. It removes the picked slide and its descendants, drops its row if empty and picks the next slide, or the previous slide at the end. It can leave the deck empty. Undo restores the tree and picks the restored slide; Redo repeats the deletion. Imported titles stay intact.

Step 29 exposes **Add first slide** on editable, empty DECK pages without a picked slide. It creates a section and a blank wide slide named **1**, then selects it. Skipped and noneditable slides still count. One Undo removes the new section and slide; another can restore the previously deleted last slide. Redo restores the same new IDs.

Step 30 adds editable width and height for the picked DECK slide, including skipped slides. **Scale content** fits the layers uniformly and centers them; turning it off uses Core's constraints. Automatic layout reflows, manual placement stays as imported, and Undo and Redo keep the resized slide picked.

Step 31 verifies the picked-slide resize in packaged Chromium and WebKit, including Undo, Redo and reopening the saved DECK in Core. The Exact check and test commands and background AppKit workspace scenario passed; hostless `exact verify` still reports failures and incomplete coverage. `tools/file/motion.mjs` now accepts an extensionless `PRESENTATION_ROWS_SCREENSHOT` prefix.

Step 32 adds four slide size presets to the web DECK inspector. A preset resizes only the picked slide, using the current **Scale content** setting. Exact matches show the preset; other dimensions show **Custom** and can still be edited directly.

Step 33 adds a web DECK filmstrip grouped in editor row order, including skipped slides. Clicking or using Up, Down, Home or End changes the inspector pick without editing the document or changing the presenter order. Empty DECKs retain **Add first slide**.

Step 34 draws live thumbnails for the editable DECK filmstrip, including skipped slides. Thumbnails show authored content without advancing motion or editing the document, and discard stale replies when the revision, page or tab changes.

Step 35 reorders slides by dragging in the web filmstrip. Dropping on either side of a slide moves the dragged slide within or across rows, including beside skipped slides, in one undoable edit. The inspector picks the moved slide without changing the canvas selection.

Step 36 folds multi-slide sections in the web filmstrip. The first slide stays visible, keyboard navigation passes hidden slides, and picking a hidden slide elsewhere reopens its section. Folding follows the section ID and changes only the filmstrip, not the DECK or presenter order.

Step 37 adds a single-slide stage to the web DECK filmstrip. Grid remains the default. Slide view fits the picked slide, including skipped slides, and limits canvas drawing and selection to that slide. The view is local to the tab, survives a presenter round trip, and does not change the saved DECK or presenter order.

Step 38 adds a separate web speaker window to the active presentation. A per-presentation channel shares slide previews, notes, counters and the start time, and sends build and slide navigation back to the presenter. The speaker window ends when its presentation stops or the workspace leaves the tab. This does not change the saved DECK.

Step 39 adds read-only Button and Switch playback to an attached session view. Pointer, focus and activation triggers select transient interaction states and Switch values. Samples resolve layout and variants on a private Core graph. Playback does not select or edit layers; changing the page visit, editing the document or detaching invalidates the run.

Step 40 wires Button and Switch playback for a selected top-level root to the web canvas. The worker draws the private resolved graph and returns control bounds from that sample. The workspace positions native controls over the preview and returns to editing on Escape or when the run's scope changes. The standalone wiring probe passes; Step 41 covers the packaged browsers.

Step 41 verifies Step 40 in packaged Chromium and WebKit. A synthetic FIG exercises Button and nested Switch input, samples the worker's rendered pixels, and checks focus, reset and saved copies before and during preview. This step does not change the app.

Step 42 samples one Switch opacity transition on a private graph at a held clock. It matches layers by path across the variant change and uses pinned easing and duration. Chromium CSS and Skia agree at three clocks; FIG reopen retains the authored opacity and transition. No-clock playback still snaps to the target.

Step 43 connects one Switch opacity transition to the selected-root web preview clock. The worker samples the private graph from the start through settlement. Instant controls schedule no frames, and leaving or changing the preview scope cancels sampling without committing the preview.

Step 44 starts a reversed Switch fade at the opacity sampled at the input clock, not the previous variant's authored opacity. The checked state changes immediately. The return uses the source CSS shortening rule and leaves the document unchanged.

Step 45 lets a Tooltip alone enable selected-root web playback. A private Open variant supplies missing content slots. Hover for 300 ms or focus the trigger to reveal its description. Escape dismisses the Tooltip first. Chromium and WebKit preserved the authored FIG while open. Removing the page prefix broke the description and doubling the delay missed the opening frame. The [Step 45 proof](../evidence/0303.md#step-45-read-only-tooltip-playback) records the pixels, Exact checks and hostless limits.

The review recheck covers content and trigger slots that move between variants. A trigger delegates focus to a visible, enabled Button and keeps a keyboard target when the child is disabled or offscreen. The active trigger determines the description and focus hold. Blur also releases a focused Button that moved out of the trigger.

Step 46 adds read-only Popover playback in the selected web root. A frame or its Button opens Settings. Escape from the open-only Switch returns focus to the trigger, and an outside press dismisses the panel. Chromium and WebKit preserved the authored FIG. Suppressing focus return or outside dismissal failed the corresponding assertion. The [Step 46 proof](../evidence/0303.md#step-46-read-only-popover-playback) records pixels, Exact checks and hostless limits.

The Step 46 recheck covers renamed triggers, reused slot paths and a trigger bound only in the open variant. A nested Button drives the trigger's interaction colours. Tab reaches open-only content before its sibling, while pointer input follows first-on-top paint order. Hit targets retain Step 40's rectangular bounds at rounded corners.

Step 47 fixes two stacked Popover cases from #573. Opening Account now exposes Wi-Fi under a frame that replaced a triggerless child at the same path. The opening press also preserves a hidden child's authored open state. Restoring each old file separately reproduced the missing Switch and premature dismissal. Chromium and WebKit turned Wi-Fi from grey to green and preserved the authored FIG. The [Step 47 proof](../evidence/0303.md#step-47-stacked-popovers) records the Exact checks and matching hostless failures. Rounded-corner hit testing remains a follow-up.

The Step 47 recheck covers a visible Switch overflowing an offscreen panel. Outside dismissal follows the resolved layer's visibility. The unrelated background AppKit viewport probe stopped at “Split pan settle” on base and change. The proof records the focused replay and next diagnostic.

Step 48 adds read-only Dialog playback in the selected web root. On #587 a Dialog alone produced `no-controls`. The preview now lifts its content above a half-black backdrop on the private graph. Tab loops through panel controls and Escape dismisses an inner Popover first. Chromium and WebKit checked focus, layered pixels, dismissal, reset and authored FIG copies. The [Step 48 proof](../evidence/0303.md#step-48-read-only-dialog-playback) includes negative controls for the backdrop and Tab loop, the visual check and Exact results.

The Step 48 recheck covers inherited panel colours, a closed Popover introduced by a Dialog and a Dialog backdrop press outside its parent Popover. A Switch replacing a trigger at the same path now receives clicks only in its own variant. Background AppKit stopped at “Split pan settle” again. Compare active pane, crops and selection after each cancellation using the Step 47 replay.

Step 49 adds Select inside Dialog in the selected web root. On `ae02071a` Select alone returned `no-controls`. The preview now resolves options in the open variant, returns focus after choice or Escape and keeps the chosen text on the private graph until preview ends. Chromium and WebKit checked keyboard and pointer input, the rendered label, inner-first dismissal, reset and authored FIG copies. The [Step 49 proof](../evidence/0303.md#step-49-select-inside-dialog) records the visual, negative controls and Exact checks.

The Step 49 review added coverage for a Button instance as an option, a Dialog authored open and Tab navigation from an option between sibling switches. Exact hostless verify repeated the two Home failures on base and change. Background AppKit again stopped at “Split pan settle” at revision 0. Use the Step 47 cancellation replay to isolate the active pane.

Next: support Dropdown Menu with open-only menu items, separators and keyboard dismissal in web preview. Lottie and native preview remain open. Native presenter keyboard parity awaits a native presenter route.

## Verification

3. Seek a fixed clock to start, midpoint and end. Compare transforms, alpha, active overlay, slide number and sampled pixels. Interrupt a transition, switch tabs, close the presenter and reload a DECK. Ensure no playback mutation dirties the document.

## Proof
- [Step 1: fixed-clock timeline seek](../evidence/0303.md)
- [Step 2: web workspace timeline scrub](../evidence/0303.md#step-2-web-workspace-timeline-scrub)
- [Step 3: fixed-clock web playback](../evidence/0303.md#step-3-fixed-clock-web-playback)
- [Step 4: fixed-clock slide order and navigation](../evidence/0303.md#step-4-fixed-clock-slide-order-and-navigation)
- [Step 5: web presentation controls](../evidence/0303.md#step-5-web-presentation-controls)
- [Step 6: held-clock easing, presets and stroke trim](../evidence/0303.md#step-6)
- [Step 7: held-clock slide builds](../evidence/0303.md#step-7-held-clock-slide-builds)
- [Step 8: web presenter build playback](../evidence/0303.md#step-8-web-presenter-build-playback)
- [Step 9: imported DECK order](../evidence/0303.md#step-9-imported-deck-order)
- [Step 10: held-clock imported slide transitions](../evidence/0303.md#step-10-held-clock-imported-slide-transitions)
- [Step 11: forward DECK transitions in the web presenter](../evidence/0303.md#step-11-forward-deck-transitions-in-the-web-presenter)
- [Step 12: timed DECK slide advance in the web presenter](../evidence/0303.md#step-12-timed-deck-slide-advance-in-the-web-presenter)
- [Step 13: web presenter keyboard routes](../evidence/0303.md#step-13-web-presenter-keyboard-routes)
- [Step 14: read-only speaker notes in the web presenter](../evidence/0303.md#step-14-read-only-speaker-notes-in-the-web-presenter)
- [Step 15: DECK notes and keyboard routes in the browser](../evidence/0303.md#step-15-deck-notes-and-keyboard-routes-in-the-browser)
- [Step 16: live slide counter and speaker notes during transitions](../evidence/0303.md#step-16-live-slide-counter-and-speaker-notes-during-transitions)
- [Step 17: packaged DECK transitions and WebKit presenter keyboard routes](../evidence/0303.md#step-17-packaged-deck-transitions-and-webkit-presenter-keyboard-routes)
- [Step 18: reversible DECK speaker notes editing](../evidence/0303.md#step-18-reversible-deck-speaker-notes-editing)
- [Step 19: reversible DECK slide skip editing](../evidence/0303.md#step-19-reversible-deck-slide-skip-editing)
- [Step 20: reversible DECK row reordering](../evidence/0303.md#step-20-reversible-deck-row-reordering)
- [Step 21: moving a slide between DECK rows](../evidence/0303.md#step-21-moving-a-slide-between-deck-rows)
- [Step 22: removing and restoring an empty DECK row](../evidence/0303.md#step-22-removing-and-restoring-an-empty-deck-row)
- [Step 23: moving a slide into a new final DECK row](../evidence/0303.md#step-23-moving-a-slide-into-a-new-final-deck-row)
- [Step 24: inserting a DECK row before a section](../evidence/0303.md#step-24-inserting-a-deck-row-before-a-section)
- [Step 25: moving beside a chosen DECK slide](../evidence/0303.md#step-25-moving-beside-a-chosen-deck-slide)
- [Step 26: inserting a blank DECK slide](../evidence/0303.md#step-26-inserting-a-blank-deck-slide)
- [Step 27: duplicating the picked DECK slide](../evidence/0303.md#step-27-duplicating-the-picked-deck-slide)
- [Step 28: deleting the picked DECK slide](../evidence/0303.md#step-28-deleting-the-picked-deck-slide)
- [Step 29: adding the first slide to an empty DECK](../evidence/0303.md#step-29-adding-the-first-slide-to-an-empty-deck)
- [Step 30: resizing the picked DECK slide](../evidence/0303.md#step-30-resizing-the-picked-deck-slide)
- [Step 31: packaged DECK slide resize verification](../evidence/0303.md#step-31-packaged-deck-slide-resize-verification)
- [Step 32: slide size presets](../evidence/0303.md#step-32-slide-size-presets)
- [Step 33: Browse and pick DECK slides in the filmstrip](../evidence/0303.md#step-33-browse-and-pick-deck-slides-in-the-filmstrip)
- [Step 34: Live DECK filmstrip thumbnails](../evidence/0303.md#step-34-live-deck-filmstrip-thumbnails)
- [Step 35: Reorder DECK slides in the filmstrip](../evidence/0303.md#step-35-reorder-deck-slides-in-the-filmstrip)
- [Step 36: Fold DECK filmstrip sections](../evidence/0303.md#step-36-fold-deck-filmstrip-sections)
- [Step 37: Single-slide stage view](../evidence/0303.md#step-37-single-slide-stage-view)
- [Step 38: Separate web speaker window](../evidence/0303.md#step-38-separate-web-speaker-window)
- [Step 39: Read-only Button and Switch playback](../evidence/0303.md#step-39)
- [Step 40: Web Button and Switch playback](../evidence/0303.md#step-40-web-button-and-switch-playback)
- [Step 41: Packaged Button and Switch playback](../evidence/0303.md#step-41-packaged-button-and-switch-playback)
- [Step 42: Held-clock Switch opacity](../evidence/0303.md#step-42-held-clock-switch-opacity)
- [Step 43: Timed web Switch opacity](../evidence/0303.md#step-43-timed-web-switch-opacity)
- [Step 44: Mid-flight Switch opacity reversal](../evidence/0303.md#step-44-mid-flight-switch-opacity-reversal)
- [Step 45: Read-only Tooltip playback](../evidence/0303.md#step-45-read-only-tooltip-playback)
- [Step 46: Read-only Popover playback](../evidence/0303.md#step-46-read-only-popover-playback)
- [Step 47: Stacked Popovers](../evidence/0303.md#step-47-stacked-popovers)
- [Step 48: Read-only Dialog playback](../evidence/0303.md#step-48-read-only-dialog-playback)
- [Step 49: Select inside Dialog](../evidence/0303.md#step-49-select-inside-dialog)
