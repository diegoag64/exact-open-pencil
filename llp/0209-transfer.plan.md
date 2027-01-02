# LLP 0209: Transfer selections and media across applications

**Type:** Plan
**Status:** Active
**Source:** `packages/core/src/clipboard`, `packages/core/src/editor/clipboard`, `packages/fig/src/clipboard`, `desktop/src/clipboard`, `src/components/photo-picker`, `src/components/icon-picker`, `tests/e2e/clipboard`, `tests/e2e/native/clipboard.spec.ts`
**Related:** LLP 0200, LLP 0204, LLP 0205, LLP 0206
**Governs:** `engine/transfer.mjs`, `engine/transfer-format.mjs`, `engine/transfer-providers.mjs`, `engine/transfer-pasteboard.mjs`, `engine/transfer-workspace.mjs`, `engine/transfer-media.mjs`, `engine/fig-transfer.mjs`, `app/modules/workspace/macos/IconPicker.swift`, `tools/native/IconPickerWitness.swift`, `tools/native/iconify.mjs`, `app/modules/workspace/macos/PhotoPicker.swift`, `tools/native/PhotoPickerWitness.swift`, `tools/native/photos.mjs`, `tools/native.py`, `tools/native/Witness.swift`, `tools/transfer.py`, `tools/transfer/suite.mjs`, `tools/transfer/kiwi.mjs`, `tools/transfer/web.mjs`, `tools/transfer/pages.mjs`, `tools/transfer/media-web.mjs`, `evidence/0209.md`

## Properties

| Id | Statement | Check | Status |
|---|---|---|---|
| `0209/transfer` | Copy, paste and drop preserve supported content and reject unsafe or unauthorized transfers without partial insertion. (Step 3) | — | unmeasured |

## Implementation

1. Implement ordered clipboard flavor negotiation, owned binary handles and OS providers. Cover Figma HTML payloads, Sketch on macOS, SVG, text, images, files, styles, paste-in-place and paste across pages. Keep native field editing independent.
2. Port image and icon acquisition, stock photo selection, previews, crop and replacement. Remap IDs and dependencies once, deduplicate assets and preserve editable links when available. Bound payloads, sanitize untrusted markup and scope network access.

## Verification

3. Exchange nested instances with images between two documents and a compatible external reader. Compare relative positions, resource digests, single-step undo and plain text fallback. Deny permission, paste malformed HTML, drop duplicate files and close a tab during image decode.

## Proof

[Step 1 transfer boundary](../evidence/0209.md): add the host-independent
clipboard flavor negotiation, owned binary handle store, Figma HTML envelope
and SVG validation, paste-in-place/cross-page placement, and atomic batch
commit boundary without touching workspace UI or active 0201/0202/0204/0205/0206
files.

[Step 2 host transfer providers](../evidence/0209.md#step-2): connect browser
clipboard and event data, and macOS named pasteboard representations, to the
transfer session. A versioned document payload carries nested nodes and owned
image bytes across two document doubles; host probes exercise real headless
Chromium clipboard and named AppKit pasteboard reads and writes. External Figma
and Sketch readers and the shipped workspace remain unverified.

[Step 3 workspace transfer adapter](../evidence/0209.md#step-3): stage copy,
cut, paste and file drop through a per-document controller and web event
binding. The transfer suite and a background Chromium probe verify the
boundary with synthetic documents, not the shipped workspace.

[Step 4 shipped web transfer](../evidence/0209.md#step-4): connect the
canvas binding to the FIG worker's graph and undo history. Verify clipboard
copy/cut/paste, image drop and undo, field bypass, tab-close cancellation,
and deferred design-file routing in the shipped Chromium workspace. The
existing opener accepts FIG, not PEN.

[Step 4 review follow-up](../evidence/0209.md#step-4-review-follow-up)
checks oversized transfers, reopenable page order, and pointer-positioned
image drops without changing the native or external-reader requirements.

[Step 5 native workspace transfer](../evidence/0209.md#step-5): route AppKit
canvas copy, cut, paste and file drop through the shared controller without
replacing native text editing or the File Open queue. The named pasteboard
and controller probes passed; the packaged native witness did not run.

[Step 6 Figma Kiwi clipboard](../evidence/0209.md#step-6): the FIG adapter
writes and reads a Figma Kiwi scene rather than a private JSON body. The
pinned OpenPencil reader and writer verify both directions for nested frames,
an image-filled rectangle and text, including image bytes and one-step
undo. The legacy payload remains readable. The Kiwi probe also covers strict
chunk count, explicit text direction, uniform corners, and cross-profile
solid fills.

[Step 7 component clipboard](../evidence/0209.md#step-7): exchange an
image-filled component and nested instance with the pinned OpenPencil
reader and writer. A plain-text instance override, component and source
layer remapping, hidden definitions for instance-only selections, and
single-step undo are covered. Invalid instance payloads leave the target
unchanged.

[Step 8 media transfer](../evidence/0209.md#step-8): verify the scoped
stock photo and SVG acquisition boundary, cancellable raster previews,
and one-step image crop and replacement against a document test double.
A background Chromium witness renders both previews and reads back pixels
after crop and replacement. The packaged workspace does not yet expose
these commands.

[Step 9 FIG media edits](../evidence/0209.md#step-9): commit crop and
replacement of an existing image fill through the workspace transfer
and FIG edit transaction. The pinned Kiwi exchange checks one-step
history and reopened image bytes; background Chromium reads back the
worker's rendered pixels through replacement, undo/redo and reopen.

[Step 10 web image replacement](../evidence/0209.md#step-10): expose the
replacement picker for a selected editable image fill. The web host reads
the file and sends the bytes to the FIG worker without resetting the crop.
Packaged Chromium witnesses cancellation, invalid input, replacement and
one-step undo. FIG crop and replacement target the first visible image
fill, leaving earlier hidden fills unchanged.

[Step 11 web workspace crop](../evidence/0209.md#step-11): edit the
image-space window of a selected image fill from the web inspector. The
FIG worker applies the crop as a single undoable edit.

[Step 12 web icon insertion](../evidence/0209.md#step-12): search Iconify
from the web inspector and insert the chosen icon as editable vector layers
in one undo step, using the pinned OpenPencil provider and placement. A
placed icon moves and reopens as one layer on any page. Clipboard copy and
cut refuse it, because the transfer codec has no vector layers yet. The web
workspace selects only the icon's frame, as with other frames that contain
vectors, so its artwork cannot be selected or recolored there.

[Step 13 web stock photos](../evidence/0209.md#step-13): search Unsplash or
Pexels from the web inspector with a key held in memory for that service.
The web host downloads the chosen raster from the service's image CDN;
the FIG worker receives no credential and inserts a new image layer at
the viewport center in one undo step.

[Step 14 Unsplash placement reporting](../evidence/0209.md#step-14): after an
Unsplash photo is committed, the web host requests its download location with
the in-memory key, as Unsplash's API terms require. A refused placement, Undo,
Redo and Pexels photos report nothing, and a failed report leaves the photo
in place.

[Step 15 macOS workspace crop](../evidence/0209.md#step-15): edit the
image-space window of a selected image fill in the native Design inspector.
Apply uses the shared FIG crop transaction without resizing the layer.
Cancel, Escape, invalid bounds and a stale target do not commit.
The packaged crop probe passed; it failed on the base and when Apply
dispatch was omitted. The broader transfer witness failed at field
focus on both the change and base. Step 19 resolves that failure.

[Step 16 macOS image replacement](../evidence/0209.md#step-16): replace
the selected editable image fill with a PNG, JPEG or WebP from the native
Design inspector. The shared FIG replacement transaction keeps the layer
and crop intact in one undo step.

[Step 17 macOS icon picker](../evidence/0209.md#step-17): search Iconify
and preview results in the Design inspector. Insert a selected 24 px frame
at the active pane center through the shared FIG transaction. The background
probe checks one-step Undo and Redo and reads the saved vector with pinned
OpenPencil. It detects the missing control on the base and an offset placement.

[Step 18 macOS stock photos](../evidence/0209.md#step-18) adds Unsplash and
Pexels search, previews and photographer credits to the Design inspector.
The host holds each key in memory and places a new image at the active
pane center through the shared FIG action. The background probe uses
controlled replies to check placement, reporting, history and saved bytes.

[Step 19 macOS field focus after Paste Redo](../evidence/0209.md#step-19)
found X disabled for the selected Clipboard Frame in both a fresh launch
and the full sequence. The background witness checks field paste on the
positionable PNG after Redo and checks selection restoration separately
for the nested frame. The packaged transfer and File Open trials pass.

[Step 20 macOS Close during PNG decode](../evidence/0209.md#step-20)
holds delivery of a real WebKit bitmap through Cmd+W. The packaged
workspace cancelled Paste with no new node or image and preserved four
documents, including the source Cut and destination Paste histories.
Disabling WebKit cancellation let the old canvas trial pass and made the
new one detect a late insertion.

[Step 21 cross-page Paste](../evidence/0209.md#step-21) centers a copied
group when its bounds miss the destination pane. The packaged workspace
keeps overlapping coordinates even at an occupied position. One Undo
removes both roots and Redo restores their IDs and selection. Pinned
OpenPencil reads the saved FIG on all three pages.

[Step 22 selected-frame Paste](../evidence/0209.md#step-22) places
cross-page copies under a single selected, editable top-level plain
frame. Pinned Core fits the group on each axis and preserves offsets
when copying out of another frame. Undo restores the frame selection.
Redo restores both children, and the FIG reader compares all six pages.
Copy carries the canvas transform from flipped sources. Paste checks
the destination raster before committing and keeps existing rectangles
selectable alongside pasted text.

[Step 23 repeated Paste](../evidence/0209.md#step-23) resolves the
destination from the selection on each same-page Kiwi Paste. A single
pasted rectangle selects a child of the destination frame, so the next
copy keeps the same local offset even over existing artwork. Two selected
children send the next copy to the page. Core placement runs once.
Batches containing section, component or instance roots stay together
on the page because those roots lose selection inside ordinary frames.

[Step 24 cleared-selection Paste](../evidence/0209.md#step-24) returns
same-document, same-page copies to their shared source frame when it
still accepts the pasted layers. It keeps the copied canvas position
even after the frame moves. A missing source frame falls back to the
page, as does an offscreen copy, which centers in the viewport. Undo
restores the empty selection and Redo restores the inserted IDs.

[Step 25 offscreen Paste in Place](../evidence/0209.md#step-25) keeps
the copied canvas coordinates. Ordinary Paste still centers the batch
in the destination viewport. The canvas shortcut is a port decision,
not a shortcut from pinned OpenPencil.

[Step 26 vector and placed-icon clipboard](../evidence/0209.md#step-26)
adds `VECTOR` layers, solid strokes, `vectorNetwork`, vector geometry
paths, scaling constraints, and `icon`/`iconTint` plugin data to the
Figma Kiwi clipboard codec. Placed icons paste into a selected plain
frame or onto the page with icon metadata intact; standalone `VECTOR`
roots stay on the page so they remain selectable through Paste, Undo
and Redo. Both round-trip with pinned OpenPencil's Kiwi reader and
writer and survive Cut, Paste, Undo, Redo and FIG reopen.

[Step 27 Boolean clipboard](../evidence/0209.md#step-27) carries
editable `BOOLEAN_OPERATION` trees through the Kiwi codec, including
nested supported operands, solid strokes, outlines and constraints.
The batch keeps its operand order and rejects invalid operations before
recording Paste. A same-document paste can place Boolean roots in a
selected plain page frame without losing their selection.

[Step 28 painted stroke clipboard](../evidence/0209.md#step-28)
extends Kiwi transfer to linear, radial, angular, and diamond gradients
and image strokes. Gradient stops follow the destination color profile;
image strokes share their embedded bytes with image fills. The transfer
rejects malformed paints and missing stroke assets before recording the
batch.

[Step 29 geometric shape clipboard](../evidence/0209.md#step-29)
extends Kiwi Copy, Cut and Paste to editable ellipses (including arcs
and rings), zero-height lines, polygons and stars. Shapes keep their
geometry and strokes, including as Boolean operands and when pasted into
a selected plain page frame. Invalid geometry is refused before the
source or destination changes.

[Step 30 group clipboard](../evidence/0209.md#step-30)
preserves editable `GROUP` trees through Kiwi, including empty and nested
groups, Boolean operands, and groups inherited from an instance's
component. A same-document paste can place a group in a selected plain
page frame. Unsupported contents and malformed group records are
refused before the source or destination changes.

[Step 31 ordinary vector placement](../evidence/0209.md#step-31)
extends same-document Kiwi Paste to ordinary `VECTOR` layers in a
selected unlocked, untransformed, non-auto-layout page frame. A vector
stays selectable in Layers and on the canvas, including beside rectangles
and nested frames. Cut checks the vector's ancestors before writing
the clipboard. Vector point editing and broader frame targets are not
part of this step.

[Step 32 drop shadow clipboard](../evidence/0209.md#step-32)
preserves ordinary unbound drop shadows through Kiwi Copy, Cut and
Paste. Shadow colors follow the destination document profile. An
unsupported effect or malformed shadow rejects the whole batch before
writing the clipboard or changing the destination.

[Step 33 inner shadow clipboard](../evidence/0209.md#step-33)
preserves ordinary unbound inner shadows through Kiwi Copy, Cut and
Paste, including their order alongside drop shadows and their color
in the destination profile. Malformed shadows, unsupported effects
and effect references refuse the whole batch without flattening it.

[Step 34 foreground blur clipboard](../evidence/0209.md#step-34)
preserves ordinary unbound layer blur as Kiwi `FOREGROUND_BLUR`.
Blur radius, visibility and effect order survive Copy, Cut, Paste,
Undo, Redo and FIG reopen. Progressive and background blur and
effect references still refuse the whole batch.

[Step 35 background blur clipboard](../evidence/0209.md#step-35)
preserves ordinary unbound Kiwi `BACKGROUND_BLUR` through Copy, Cut
and Paste, including radius, visibility and effect order. Progressive
blur and effect references still refuse the whole batch. The focused
visual probe uses a shared frame raster so the pasted layer can sample
the backdrop.

[Step 36 progressive background blur clipboard](../evidence/0209.md#step-36)
preserves ordinary unbound progressive Kiwi `BACKGROUND_BLUR` through
Copy, Cut and Paste. Ramp endpoints and radii survive editing history and
FIG reopen, including the pinned defaults for omitted ramp fields.
Progressive foreground blur, effect bindings and shared effect styles
still refuse the whole batch.

[Step 37 glass clipboard](../evidence/0209.md#step-37)
preserves ordinary unbound Kiwi `GLASS` through Copy, Cut and Paste.
The editable lens, frost radius, visibility and effect order survive
Undo, Redo and FIG reopen. Nonstandard bevels, effect bindings and
shared effect styles still refuse the whole batch.

[Step 38 noise clipboard](../evidence/0209.md#step-38)
preserves ordinary unbound Kiwi `NOISE` through Copy, Cut and Paste,
including all three grain types, the optional seed, and both duotone
colors across document profiles. Undo, Redo and FIG reopen retain
editable effects and their order. Bindings, shared styles, texture and
custom effects still refuse the whole batch.

[Step 39 texture clipboard](../evidence/0209.md#step-39)
preserves ordinary unbound `TEXTURE` effects as Kiwi `GRAIN`.
Strength, independent grain sizes, clipping, optional seed, visibility
and effect order survive Copy, Cut, Paste, Undo, Redo and FIG reopen.
Malformed fields, effect bindings, shared styles and custom effects still
refuse the whole batch.

[Step 40 imported effect dependencies](../evidence/0209.md#step-40)
isolates local and unresolved effect styles and effect variable bindings.
Mixed Copy, Cut and Kiwi Paste refuse the whole batch without changing
the clipboard, document, or view. The links survive FIG reopen, and an
ordinary unbound shadow still transfers.

[Step 41 editable local effect styles](../evidence/0209.md#step-41)
transfers a resolved local effect definition once for its users. Paste
reuses the original in the same document or gives the destination an
independent editable style. One Undo removes the import. A style update
reaches both pasted users and survives FIG reopen. Variable-bound effects
and unresolved style references still refuse the whole batch.

[Step 42 local shadow radii](../evidence/0209.md#step-42) preserves
direct local FLOAT bindings on drop and inner shadows. Cross-document
Paste imports editable local variables across collections and preserves
their modes. Same-document Paste reuses live variables and restores an
editable copy if the radius or its source was deleted after Cut. Edits
survive Undo, Redo and FIG reopen.

[Step 43 scaled shadow radii](../evidence/0209.md#step-43) preserves
products of one local FLOAT alias and nonnegative constants. Editing
the variable or switching modes updates both drop and inner shadows
at their own scales. Paste keeps signed edits made after Cut.
Unsupported expressions, unresolved aliases and
overflow in the destination mode refuse the batch.

[Step 44 signed shadow offsets](../evidence/0209.md#step-44) replaces
the Copy refusal for local X and Y bindings on drop and inner shadows.
Each axis keeps its own signed multiplier, edits and modes through Kiwi
Paste and FIG reopen. Malformed aliases and overflow refuse the batch.
Packaged Chromium measured separate X and Y edits in the shadow pixels.
The evidence records the controls and the three Exact failures on both
revisions. Live Figma and library bindings remain open.

[Step 45 signed shadow spread](../evidence/0209.md#step-45) replaces
the mixed Copy refusal for local spread bindings. Drop and inner
shadows keep direct and scaled spread through mode changes, edits to
radius and offsets, Cut, Paste and FIG reopen. Invalid aliases and
overflow still refuse the batch. Packaged Chromium measured the
shadow edge after a spread edit from −8 to 20.

[Step 46 local shadow colors](../evidence/0209.md#step-46) replaces
the refusal for local COLOR aliases on drop and inner shadows. Kiwi
Paste converts the copied definitions between sRGB and Display P3
before resolving each binding. Mode changes, length and color edits,
Cut, Paste and FIG reopen keep the aliases editable. Library colors
still refuse the batch, including through a local alias. Copy and Cut
also refuse unsupported expressions in inactive color modes before
changing the clipboard. Packaged Chromium measured the color change
and a subsequent offset edit.

[Step 47 variable-bound local effect styles](../evidence/0209.md#step-47)
replaces the binding refusal for local shadow styles. Paste remaps the
definition and its users together. Edits reach both users, each in its
own mode. Cut and Paste reuse live bindings or restore a deleted driver
with a separate style. Copy and Cut check every copied variable mode
before replacing the clipboard, including unrelated sibling bindings.
Packaged Chromium measured a color and offset edit and retained the
renamed style. Library styles and conflicting overrides still refuse.

[Step 48 local foreground blur radii](../evidence/0209.md#step-48)
preserves direct and scaled FLOAT bindings on layer blur. Kiwi Paste
keeps the variables editable. Switching modes gives the same radii as
pinned Core after FIG reopen. Cut and Paste reuse a newly bound local
style and preserve signed edits. Unsupported blur properties still
refuse the whole batch.

[Step 49 local uniform background blur radii](../evidence/0209.md#step-49)
keeps direct and scaled FLOAT bindings editable after Kiwi Paste.
Mode changes and FIG reopen match pinned Core. Six backdrop samples
match Core after Paste, Redo and a radius edit.

[Step 50 local progressive background blur radii](../evidence/0209.md#step-50)
keeps the end radius editable through Kiwi, mode changes and FIG reopen.
The start radius and both offsets survive. Packaged Chromium matches
Core at both ramp endpoints before and after an edit.

[Step 51 progressive foreground blur](../evidence/0209.md#step-51)
preserves the layer's ramp, effect order and local end-radius bindings
through Kiwi, Cut, Paste, mode changes and FIG reopen. Packaged Chromium
matches Core at both ends of the layer edge and across the background
under the translucent fill.

[Step 52 shared solid fill](../evidence/0209.md#step-52) keeps two pasted
shapes linked to one local style. Updating the style repaints both
users through Undo, Redo and FIG reopen. Missing references refuse
Copy, Cut and Paste before selection or clipboard changes.

[Step 53 shared fill and stroke](../evidence/0209.md#step-53) keeps
a fill and a stroke linked to one local solid paint through Kiwi,
style edits, history and FIG reopen. The stroke keeps its weight,
alignment, cap, join and dashes. Missing stroke references refuse
the entire selection.

[Step 54 shared linear gradient](../evidence/0209.md#step-54) keeps
two fills or a fill and a stroke linked to one local gradient through
Kiwi, stop and transform edits, history and FIG reopen. Invalid stops
refuse the transfer before any layer or style is inserted.

[Step 55 shared radial gradient](../evidence/0209.md#step-55) keeps
an off-center ellipse and its stop colors editable through Kiwi,
history and FIG reopen. Chromium samples both axes. An incomplete
transform refuses Copy and Cut before either user changes.

[Step 56 shared angular gradient](../evidence/0209.md#step-56) keeps
one editable sweep on two fills or a fill and a stroke. A half-turn
moves the seam through style edits, history and FIG reopen. Chromium
checks both sides of each starting ray after Paste in Place.

[Step 57 shared diamond gradient](../evidence/0209.md#step-57) keeps
both users linked through a skew edit, history, Cut/Paste and FIG
reopen. Chromium samples the axes and all four diagonals to catch
a radial substitution.

[Step 58 layered solids](../evidence/0209.md#step-58) keeps both
paints in order on a linked fill or stroke through a top paint edit,
history, Cut/Paste and FIG reopen. Chromium checks both composites
after changing the bottom paint and reopening the saved FIG.

[Step 59 layered linear gradient](../evidence/0209.md#step-59)
keeps an ordered solid base and translucent linear top paint in
one shared style. Kiwi checks both directions, a stop and transform
edit, Undo/Redo, Cut/Paste, FIG reopen and atomic missing-reference
refusal. The Chromium replay checks both composites through Cut,
Paste in Place and FIG reopen.

[Step 60 layered radial gradient](../evidence/0209.md#step-60)
keeps an ordered solid base and translucent radial top paint in
one shared style. Kiwi checks both directions, a stop and radial
transform edit, history, Cut/Paste, FIG reopen and atomic
missing-reference refusal. Chromium replays both composites
through Cut, Paste in Place and FIG reopen against pinned Core.

Step 61 will compare a shared angular gradient over a solid base
with pinned Core. Longer mixed stacks remain outside this boundary.

Next, verify the remaining transfer boundaries below.
Verify live search, placement and reporting on both hosts when service
keys are available.
Vector point editing inside mixed frames and verification against live
Figma remain open.
Broader instance features and packaged media workflows remain open;
`0209/transfer` remains unmeasured.
