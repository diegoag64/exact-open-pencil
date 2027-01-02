# LLP 0402: Synchronize account-free rooms, presence, comments and voice

**Type:** Plan
**Status:** Active
**Governs:** `engine/room-info.mjs`, `engine/room-transport.mjs`, `engine/room-browser-transport.mjs`, `engine/room-port.mjs`, `engine/room-voice.mjs`, `engine/yjs-room.mjs`, `app/modules/workspace/web/comment-pins.mjs`, `app/modules/workspace/macos/RoomPinCluster.swift`, `tools/native/RoomWitness.swift`, `tools/rooms.py`, `tools/rooms/`
**Source:** `src/app/collab/session.ts`, `src/app/presence/registry.ts`, `src/app/presence/schema.ts`, `tests/app/presence/schema.test.ts`, `tests/app/presence/registry.test.ts`, `packages/core/src/canvas/overlays/outline.ts`, `packages/core/src/canvas/overlays/presence.ts`, `tests/app/collab/session.test.ts`, `packages/collab/src/graph-sync.ts`, `packages/collab/src/shared-tree`, `src/app/collab/transport/trystero.ts`, `packages/docs/user-guide/collaboration.md`, `src/app/comments`, `src/components/comments`, `src/theme/comments.ts`, `packages/scene-graph/src/comments/threads.ts`, `packages/scene-graph/src/comments/list.ts`, `packages/collab/tests`, `tests/integration/collab`, `tests/e2e/collab`, `tests/e2e/comments`
**Related:** LLP 0202, LLP 0301

## Properties

| Id | Statement | Check | Status |
|---|---|---|---|
| `0402/rooms` | A reference peer and an Exact peer converge after disconnection without sharing transient history or private media. (Step 3) | `python3 tools/parity/scratch.py run python3 tools/rooms.py` | holds |
| `0402/browser-rooms` | Two loopback browser tabs share, join, edit and see live presence without external requests. Leaving detaches the guest document from later host edits. (Step 5) | `python3 tools/parity/scratch.py run python3 tools/rooms.py` | holds |
| `0402/browser-trystero` | Two isolated Chromium contexts discover a room through a local MQTT relay, edit over WebRTC and converge after reconnecting with offline edits. (Step 6) | `python3 tools/parity/scratch.py run python3 tools/rooms.py` | holds |
| `0402/browser-comments` | Each WebRTC peer can post a page comment from Share and see the other peer's author and text. Blank input creates no thread. (Step 7) | `python3 tools/parity/scratch.py run python3 tools/rooms.py` | holds |
| `0402/browser-replies` | Share keeps drafts per thread. Both WebRTC peers see the reply author and text under the selected thread and both saved copies become dirty. (Step 8) | `python3 tools/parity/scratch.py run python3 tools/rooms.py` | holds |
| `0402/browser-resolution` | Either WebRTC peer can resolve a thread in Share. Both open lists drop it, both copies become dirty and both saved FIGs keep its replies. An interrupted reply cannot post a separate draft. (Step 9) | `python3 tools/parity/scratch.py run python3 tools/rooms.py` | holds |
| `0402/browser-reopen` | Each peer can reveal resolved threads locally and reopen one in Share. Both WebRTC copies become dirty, retain their drafts and save the reopened conversation in FIG. Replying to a resolved thread also reopens it. (Step 10) | `python3 tools/parity/scratch.py run python3 tools/rooms.py` | holds |
| `0402/browser-pins` | Web room pins follow a shared layer on both peers. Each pane shows its own page at the displayed pan and zoom, with fixed-size pins that respect the local resolved filter. (Step 11) | `python3 tools/parity/scratch.py run python3 tools/rooms.py` | holds |
| `0402/browser-clusters` | Visible web room pins less than 28 CSS px apart on both axes join a count bubble, including bridges and overlapping centers. Zoom separates pins per pane. Resolution and local filters update counts on two WebRTC peers. (Step 12) | `python3 tools/parity/scratch.py run python3 tools/rooms.py` | holds |
| `0402/browser-cluster-activation` | Clicking or pressing Enter on a count fits its pins in that pane. Focus follows the first pin or its new cluster unless the user moves it. Other cameras and comment drafts survive on both WebRTC peers. (Step 13) | `python3 tools/parity/scratch.py run python3 tools/rooms.py` | holds |
| `0402/browser-pin-threads` | Click, Enter or Space opens the pin's thread and focuses Reply. The active pin stays separate in its pane. A reply draft survives closing and remote resolution. Both WebRTC peers save the posted reply. (Step 14) | `python3 tools/parity/scratch.py run python3 tools/rooms.py` | holds |
| `0402/browser-pin-drag` | Dragging an individual pin 3 px or more previews locally. Release re-anchors the tip at the pane zoom on both WebRTC peers and in both FIGs. Escape and pointer cancellation discard the preview. (Step 15) | `python3 tools/parity/scratch.py run python3 tools/rooms.py` | holds |
| `0402/browser-share-thread` | With pins visible, click, Enter or Space on a Share thread centers its tip at the active pane's zoom and focuses Reply. Other cameras and drafts survive. Escape returns focus to the pin or cluster. (Step 16) | `python3 tools/parity/scratch.py run python3 tools/rooms.py` | holds |
| `0402/browser-comment-search` | Each WebRTC peer filters Share by thread, reply, author or anchor name on the current page. Search respects resolved visibility and preserves pins, focus and drafts across incoming replies. (Step 17) | `python3 tools/parity/scratch.py run python3 tools/rooms.py` | holds |
| `0402/browser-my-threads` | Only my threads in Share lists current-page conversations the guest started or replied to under their current name. The local filter follows renames, search and resolved visibility while preserving drafts and canvas pins on two WebRTC peers. (Step 18) | `python3 tools/parity/scratch.py run python3 tools/rooms.py` | holds |
| `0402/browser-thread-sort` | Share lists current-page threads newest first by default and restores oldest first locally. Equal start times keep input order. Two WebRTC peers retain independent orders and drafts through replies, filters and live edits. (Step 19) | `python3 tools/parity/scratch.py run python3 tools/rooms.py` | holds |
| `0402/browser-thread-numbers` | Share labels threads by document-wide creation order and page name. Deleted threads keep their slots. The numbers survive page changes, independent sorts and filters on two peers, and a FIG round trip. (Step 20) | `python3 tools/parity/scratch.py run python3 tools/rooms.py` | holds |
| `0402/browser-thread-pages` | Share lists threads across pages by default and restores Only current page locally. Opening a result on another page clears selection and centers its pin at the destination zoom in the active pane. Page and reply drafts survive the round trip. (Step 21) | `python3 tools/parity/scratch.py run python3 tools/rooms.py` | holds |
| `0402/browser-hide-comments` | Hide comments persists locally and hides pins and clusters across panes. Share still centers results and receives replies and resolution. Showing pins restores the selected visible thread and draft. The other peer keeps its own visibility. (Step 22) | `python3 tools/parity/scratch.py run python3 tools/rooms.py` | holds |
| `0402/browser-pin-resolution-menu` | Either peer can resolve or reopen an individual pin, including on an inactive split page. Independent resolved filters govern visibility, menu dismissal and focus. A peer update on a visible thread relabels the menu without activating a held press. (Step 23) | `python3 tools/parity/scratch.py run python3 tools/rooms.py` | holds |
| `0402/browser-pin-copy-text` | Pointer and keyboard copy the exact plain-text body of a visible pin, including resolved pins. Clipboard fallback preserves the text; even failure closes only the menu, returns focus to the pin, and leaves the card, draft and document intact. (Step 24) | `python3 tools/parity/scratch.py run python3 tools/rooms.py` | holds |
| `0402/browser-pin-delete` | The author or another account-free peer can open Delete from a visible pin. Cancel and Escape preserve the thread and reply draft. Confirming removes the thread and its replies on both peers and both saved FIGs retain a tombstone. A stale visit cannot delete. (Step 25) | `python3 tools/parity/scratch.py run python3 tools/rooms.py` | holds |
| `0402/browser-pin-reply-delete` | Either account-free peer can immediately delete an individual reply from the open pin card. Both peers keep the thread, other replies and drafts; focus stays in the card. Both saved FIGs retain the reply tombstone. A stale visit or missing target cannot delete. (Step 26) | `python3 tools/parity/scratch.py run python3 tools/rooms.py` | holds |
| `0402/browser-pin-card-menu` | The web pin card has localized More actions before Resolve/Reopen and Close. It offers Resolve/Reopen, Copy text and confirmed Delete, but not Hide comments. Dismissal preserves focus and the unsent reply; peer changes cannot turn a held press into the opposite action, and deleted threads have tombstones in both saved FIGs. (Step 27) | `python3 tools/parity/scratch.py run python3 tools/rooms.py` | holds |
| `0402/browser-split-pane-focus` | Resolving a pin in an inactive pane returns focus to that canvas. If an incoming room edit makes activation stale, focus stays there and activation retries against the newer snapshot. Zoom In changes only that pane. (Step 28) | `python3 tools/parity/scratch.py run python3 tools/rooms.py` | holds |
| `0402/webkit-room-convergence` | Separate headless WebKit profiles discover a room through a loopback relay and exchange edits over WebRTC. After a partition with zero peers, both peers reconnect on new WebRTC connections and save both offline edits in their FIGs without external requests. (Step 29) | `python3 tools/parity/scratch.py run python3 tools/rooms.py` | holds |
| `0402/native-rooms` | The native workspace shares and copies an edit link, joins a room in a new tab without changing the original file, exchanges live edits including an instance swap, and saves the detached copy as a scoped FIG without applying later peer edits. (Step 30) | `python3 tools/parity/scratch.py run python3 tools/native.py --rooms` | holds |
| `0402/native-browser-rooms` | Native macOS and browser peers share and join each other's room links in both directions, exchange live edits, survive a WebRTC partition with concurrent offline edits, reconnect on a new WebRTC connection and converge, and save matching detached FIG copies isolated from later peer edits. (Step 31) | `python3 tools/parity/scratch.py run python3 tools/native.py --rooms-interop` | holds |
| `0402/native-room-presence` | Native room peers exchange guest names, cursors and page/viewport presence; following tracks the peer until unfollow, local navigation or disconnect. Presence never enters the FIG or undo history. (Step 32) | `python3 tools/parity/scratch.py run python3 tools/native.py --rooms-presence` | holds |
| `0402/native-room-rejoin` | After leaving and saving a detached copy, a native guest can rejoin the same room in a new tab, receive the current document, and save and close after new peer edits. (Step 33) | `python3 tools/parity/scratch.py run python3 tools/native.py --rooms` | holds |
| `0402/native-room-comments` | Native Share rejects blank page comments. Both room peers receive the posted author and text, and their saved FIGs retain the same comment records. (Step 34) | `python3 tools/parity/scratch.py run python3 tools/native.py --rooms-comments` | holds |
| `0402/native-room-replies` | Native Share keeps reply drafts per thread and rejects blank and stale submissions. Both room peers see replies under the selected thread and their scoped FIGs retain the same threads and replies. (Step 35) | `python3 tools/parity/scratch.py run python3 tools/native.py --rooms-replies` | holds |
| `0402/native-room-resolution` | Native Share can resolve and reopen a thread. The local Show resolved filter defaults off, deselects hidden threads and preserves reply drafts. Both room peers retain matching resolved and reopened threads in their scoped FIGs. (Step 36) | `python3 tools/parity/scratch.py run python3 tools/native.py --rooms-resolution` | holds |
| `0402/native-room-pins` | Native room pins follow their layer on both peers, stay 32 points at the displayed pan and zoom, and respect each pane's page and the local resolved filter. Leaving removes the pins from the detached canvas. (Step 37) | `python3 tools/parity/scratch.py run python3 tools/native.py --rooms-pins` | holds |
| `0402/native-room-pin-threads` | Clicking a visible native pin selects the topmost pin in its pane, opens Share on its thread and focuses Reply. Toggling or hiding the thread preserves its draft. Both peers save the posted reply under that thread. (Step 38) | `python3 tools/parity/scratch.py run python3 tools/native.py --rooms-pin-threads` | holds |
| `0402/native-room-pin-clusters` | Native comment pins less than 28 points apart on both axes form a count centered on their bubbles. Each pane uses its own zoom, excludes its selected pin and honors local resolved visibility. Resolving a bridging pin splits the count on both peers. (Step 39) | `python3 tools/parity/scratch.py run python3 tools/native.py --rooms-pin-clusters` | holds |
| `0402/native-room-cluster-activation` | Clicking a native count fits the member tips in the clicked pane, including an inactive pane. The other pane and peer keep their cameras. Coincident tips stay grouped at 256×. (Step 40) | `python3 tools/parity/scratch.py run python3 tools/native.py --rooms-pin-clusters` | holds |
| `0402/native-room-pin-drag` | Dragging a pin at least 3 points previews it in the pressed pane. Release updates its anchor at that pane's zoom on both peers and in both FIG copies. Escape, window resignation and a peer edit cancel the drag. (Step 41) | `python3 tools/parity/scratch.py run python3 tools/native.py --rooms-pin-drag` | holds |
| `0402/native-share-thread` | Choosing a current-page thread in native Share centers its tip at the active pane's zoom, stops following and focuses Reply with its draft. Other cameras and document history stay fixed. (Step 42) | `python3 tools/parity/scratch.py run python3 tools/native.py --rooms-pin-threads` | holds |
| `0402/native-comment-search` | Native Share filters the current page's list and picker by text, author, live replies and stored page or layer name. Search respects Show resolved and preserves pins, drafts and search focus across incoming replies. (Step 43) | `python3 tools/parity/scratch.py run python3 tools/native.py --rooms-pin-threads` | holds |
| `0402/native-my-threads` | Only my threads keeps threads the current guest started or replied to in native Share's list and picker. It follows renames and live replies, combines with search and Show resolved, and restores the local preference. Other peers, canvas pins and drafts stay independent. (Step 44) | `python3 tools/parity/scratch.py run python3 tools/native.py --rooms-pin-threads` | holds |
| `0402/native-thread-sort` | Native Share lists current-page threads and Reply choices newest first by start time and restores oldest first locally. Ties keep input order. Sorting preserves the selected pin and drafts through filters and live replies. Peers choose independently. (Step 45) | `python3 tools/parity/scratch.py run python3 tools/native.py --rooms-pin-threads` | holds |
| `0402/native-thread-numbers` | Native Share labels current-page threads with the live page name and document-wide creation number. Reply uses the same numbers. Deleted threads reserve slots across pages, filters, both sort directions and scoped FIG saves. (Step 46) | `python3 tools/parity/scratch.py run python3 tools/native.py --rooms-pin-threads` | holds |
| `0402/native-thread-pages` | Native Share lists all pages by default and restores Only current page locally. Opening another page's thread clears selection, centers the pin at that page's zoom in the active pane and focuses Reply. Page and reply drafts survive the round trip. (Step 47) | `python3 tools/parity/scratch.py run python3 tools/native.py --rooms-pin-threads` | holds |
| `0402/native-hide-comments` | Hide comments persists locally and hides pins and counts across panes. Share centers hidden results on either page and keeps picker focus. Showing pins restores the draft for the live thread in the same view and visit, even after a sibling closes. (Step 48) | `python3 tools/parity/scratch.py run python3 tools/native.py --rooms-pin-threads` | holds |
| `0402/native-pin-resolution-menu` | A peer resolution replaces a visible pin's Resolve or Reopen action and dismisses the menu for a hidden pin. A peer reply survives Resolve from an inactive pane and Reopen, with both drafts and split cameras preserved. (Step 49) | `python3 tools/parity/scratch.py run python3 tools/native.py --rooms-pin-threads` | holds |
| `0402/native-pin-copy-text` | Copy text writes only the live open or resolved pin body. A staging refusal preserves the previous clipboard value. A refused item retries as plain text only while the board owns the clipboard. Copy preserves canvas focus, drafts and document history. (Step 50) | `python3 tools/parity/scratch.py run python3 tools/native.py --rooms-pin-threads` | holds |
| `0402/native-pin-delete` | Either guest can request Delete from a visible pin. Cancel and Escape keep the thread and drafts. A stale visit or dismissed confirmation cannot delete. Confirmation removes the pin and Share entry on both peers and preserves the thread tombstone and replies in both FIGs. (Step 51) | `python3 tools/parity/scratch.py run python3 tools/native.py --rooms-pin-threads` | holds |
| `0402/native-pin-reply-delete` | Either guest can immediately delete an individual reply from the open pin. Both peers keep the thread, other replies and drafts. Focus stays in the thread. Both FIGs retain the reply tombstone. A stale visit or missing target cannot delete. (Step 52) | `python3 tools/parity/scratch.py run python3 tools/native.py --rooms-pin-threads` | holds |
| `0402/native-thread-actions` | More actions on the selected native thread offers Resolve/Reopen, Copy text and confirmed Delete. Copy and Cancel preserve drafts and clean revisions. Peer changes invalidate stale actions. Both saved FIGs retain the deleted thread and reply tombstones. (Step 53) | `python3 tools/parity/scratch.py run python3 tools/native.py --rooms-pin-threads` | holds |
| `0402/native-split-pane-focus` | Resolving an inactive pin keeps canvas focus through a peer edit. Zoom In sends no command while the split room snapshot is pending. The next Zoom In changes only the resolved pin's pane. (Step 54) | `python3 tools/parity/scratch.py run python3 tools/native.py --rooms-pin-threads` | holds |
| `0402/native-browser-resolution` | Native and browser guests can each resolve and reopen the same thread. Each action dirties both copies once. Both saved FIGs preserve the conversation and agree on resolution and timestamps after every action. (Step 55) | `python3 tools/parity/scratch.py run python3 tools/native.py --rooms-interop` | holds |
| `0402/native-browser-reply-delete` | Native and browser guests can each delete the other guest's reply. Each deletion advances both copies once. The open thread and drafts survive, and both FIGs retain the deleted replies by ID. (Step 56) | `python3 tools/parity/scratch.py run python3 tools/native.py --rooms-interop` | holds |
| `0402/native-browser-thread-delete` | Cancelling keeps both guests' drafts and saved conversation. Either guest can confirm deletion of the other's thread while both prompts are open. Both views clear the pin and Share entry in one revision and both FIGs retain the deleted thread and all replies. (Step 57) | `python3 tools/parity/scratch.py run python3 tools/native.py --rooms-interop` | holds |
| `0402/native-browser-pin-drag` | A pin preview stays on the dragging guest. Native Escape and browser pointer cancellation preserve both saved anchors. Each drop moves the pin once on both guests and both FIGs retain the new canvas or layer anchor. A peer drop cancels a held native drag. (Step 58) | `python3 tools/parity/scratch.py run python3 tools/native.py --rooms-interop` | holds |
| `0402/native-browser-share-thread` | After both guests move a pin, opening its thread from Share on either guest centers the latest anchor at that guest's zoom and focuses its Reply draft. Page drafts, selections, history, the peer's view and the conversation in both FIGs survive. (Step 59) | `python3 tools/parity/scratch.py run python3 tools/native.py --rooms-interop` | holds |
| `0402/native-browser-share-search` | After a pin changes layers, native and browser Share each find it by the new layer name and refuse the old name. Each guest keeps its search focus, centered pin, drafts and history. Both FIGs retain the moved thread under either query. (Step 60) | `python3 tools/parity/scratch.py run python3 tools/native.py --rooms-interop` | holds |
| `0402/native-browser-my-threads` | With Only my threads and layer search enabled, Share shows the moved thread to its starter and to the native guest after replying. Each guest keeps its own filter, view and unsent drafts. Both FIGs retain the moved thread before and after the reply. (Step 61) | `python3 tools/parity/scratch.py run python3 tools/native.py --rooms-interop` | holds |
| `0402/native-browser-thread-sort` | Native and browser Share keep opposite orders by thread start time through a live reply to the older thread. Both guests can reverse their order while filtering and recover both threads with drafts and views intact. The FIGs agree across both orders. (Step 62) | `python3 tools/parity/scratch.py run python3 tools/native.py --rooms-interop` | holds |
| `0402/native-browser-thread-numbers` | On different pages, native and browser Share keep the same document numbers through page filters, search and deletion of an earlier thread. Each guest retains its local drafts and view. Both FIGs preserve the deleted slots and surviving conversations. (Step 63) | `python3 tools/parity/scratch.py run python3 tools/native.py --rooms-interop` | holds |
| `0402/native-browser-thread-visits` | Opening an off-page Share result on either guest clears selection, centers the pin at the destination zoom and focuses Reply. Round trips restore each guest's page and reply drafts and preserve history and the comments in both FIGs. (Step 64) | `python3 tools/parity/scratch.py run python3 tools/native.py --rooms-interop` | holds |
| `0402/native-browser-hidden-visits` | With pins hidden, an off-page result centers at the destination zoom and keeps focus in Share. Showing comments restores the selected pin and focused Reply draft. Each guest keeps its own view and page draft, and both FIGs preserve the comments. (Step 65) | `python3 tools/parity/scratch.py run python3 tools/native.py --rooms-interop` | holds |
| `0402/native-browser-pin-resolution-menu` | With resolved pins visible, either guest can resolve and reopen the same pin from its menu. Peer updates replace the other guest's action and invalidate a held Resolve. Focus and local drafts survive, and both FIGs agree after each edit. (Step 66) | `python3 tools/parity/scratch.py run python3 tools/native.py --rooms-interop` | holds |
| `0402/native-browser-pin-copy-text` | After a peer resolves or reopens a visible pin, Copy text writes the exact thread body only to the acting guest's clipboard. Both guests keep focus, local drafts and clean history. Both FIGs preserve the comments across each copy round. (Step 67) | `python3 tools/parity/scratch.py run python3 tools/native.py --rooms-interop` | holds |
| `0402/native-browser-pin-delete` | Cancel and Escape from pin-menu Delete preserve each guest's drafts and saved conversation. With both prompts open, either guest can confirm. Both hosts clear the prompts, pin and Share entry in one revision. Both FIGs retain the thread tombstone and all replies. (Step 68) | `python3 tools/parity/scratch.py run python3 tools/native.py --rooms-interop` | holds |
| `0402/native-browser-pending-delete-replies` | A peer reply keeps pin-menu Delete open on either host. Cancel in Chromium and Escape in AppKit preserve the new reply and local draft. After another reply, confirmation tombstones the latest thread with both replies in both FIGs. (Step 69) | `python3 tools/parity/scratch.py run python3 tools/native.py --rooms-interop` | holds |
| `0402/native-browser-pending-delete-reply-removal` | A peer can delete one reply while pin-menu Delete stays open on AppKit or Chromium. Dismissal keeps the newer reply and local drafts. Confirmation preserves the withdrawn reply inside the deleted thread in both FIGs. (Step 70) | `python3 tools/parity/scratch.py run python3 tools/native.py --rooms-interop` | holds |
| `0402/native-browser-pending-delete-resolution` | With resolved pins hidden, a peer's Resolve dismisses pin-menu Delete on Chromium or AppKit. A late confirmation after Reopen leaves the thread and replies intact in both FIGs. Each guest recovers its drafts. (Step 71) | `python3 tools/parity/scratch.py run python3 tools/native.py --rooms-interop` | holds |
| `0402/native-browser-delete-visible-resolution` | With resolved pins visible, peer Resolve keeps pin-menu Delete open on both hosts. Cancel or Escape keeps the resolution and local drafts. A peer reply reopens the pin. After a second Resolve, both FIGs preserve its timestamp and all replies in the deleted thread. (Step 72) | `python3 tools/parity/scratch.py run python3 tools/native.py --rooms-interop` | holds |
| `0402/browser-peer-cursors` | Chromium shows each peer's named, tinted pointer in matching panes at the local zoom and pan. Pointer exit and switching to Home clear it. WebKit clears the pointer on disconnect. (Step 73) | `python3 tools/parity/scratch.py run python3 tools/rooms.py` | holds |
| `0402/peer-selection-outlines` | Chromium outlines the peer's selected layers on matching pages. The border follows edits at the local zoom, clears on deselection and leaves the guest's selection, history and saved layers intact. WebKit clears it on disconnect. (Step 74) | `python3 tools/parity/scratch.py run python3 tools/rooms.py` | holds |
| `0402/peer-delete-during-drag` | When a peer deletes a board layer during a move, Chromium and WebKit release capture and clear selection before mouse-up. Both saved copies omit the layer. Undo and Redo act on each guest's own edits. (Step 75) | `python3 tools/parity/scratch.py run python3 tools/rooms.py` | holds |
| `0402/peer-move-during-drag` | When a peer moves the selected board layer during a drag, Chromium and WebKit keep the local landing on release. Undo restores the peer's position and Redo restores the drop in both saved boards. (Step 76) | `python3 tools/parity/scratch.py run python3 tools/rooms.py` | holds |
| `0402/peer-move-during-group-drag` | When a peer moves one of two selected board layers during a group drag, Chromium, WebKit and background AppKit keep both absolute landings. Guest Undo restores the peer's position and the other layer's start; Redo restores both landings. Both saved boards agree after drop, guest Undo and guest Redo. (Step 77) | `python3 tools/parity/scratch.py run python3 tools/rooms.py && python3 tools/parity/scratch.py run python3 tools/native.py --rooms-presence` | holds |

## Implementation

1. Reuse Yjs protocol and shared tree, order keys, variables, page load origins, image transfer and save ownership. Separate presence, cursor state, awareness and versioned document edits. Use account-free link or room-ID joins. Explain that anyone holding the link can edit. Keep local files usable without discovery or peers.
2. Port room links, guest names, following, document comments, resolution, voice permissions and teardown. Leave workspace invitations, hosted roles, directory mentions and server-kept comments to 0403. Route local undo to its own origin. Handle backgrounding, reconnect and stale page loads.

## Verification

3. Synchronize a source and target client through a local relay. Disconnect, concurrently reorder, edit an instance and delete a parent. Replay duplicate and reordered updates. Compare normalized trees, resource hashes and comments after reconnection. Deny microphone access, leave the room and save a local copy. Check that later peer edits cannot change the detached copy. Require no persisted presence and zero Cloud requests.

## Proof

[Step 1 evidence](../evidence/0402.md) covers account-free room links and a
headless in-memory relay between two real Exact document sessions. The peers
converged after concurrent sibling moves, field edits, parent deletion and
comment changes with reordered and duplicate delivery. Presence stayed off
the document path, and leaving detached the local session. This is an
Exact-to-Exact protocol proof, not a Yjs interoperability result.
The PR review recheck also covers live component conversion, sibling order
after deletion and append, newer adjacent reorders surviving older peer
moves, tied-key renumbering during a peer reparent, and cycle repair that
keeps children outside the cycle attached.

[Step 2 evidence](../evidence/0402.md#step-2-headless-room-workflows) covers
transient guest, cursor and follow state, document comment replies and
resolution, local microphone permission and teardown, foreground reconnect,
and rejecting stale FIG page loads before they mutate the document. This
uses the existing room links and local relay. It does not test workspace
controls, native microphone prompts, or peer audio.

[Step 3 evidence](../evidence/0402.md#step-3-pinned-yjs-interoperability)
covers a real Exact document session and a pinned Core editor in one pinned
`@open-pencil/collab` room. They converged after disconnected reorder,
instance, delete-parent, image, variable and comment edits with reversed and
duplicated delivery. Undo, presence and microphone tracks stayed local, and
the saved copy ignored later peer edits. The relay runs in process: network
transports, the app as a peer and any room UI are not measured.

[Step 4 evidence](../evidence/0402.md#step-4-unified-room-workflows) covers
those headless workflows on `engine/yjs-room.mjs`. The private protocol
and its test relay are retired.

[Step 5 evidence](../evidence/0402.md#step-5-browser-share-and-join) covers
the workspace Share and Join controls, transient cursor and viewport
presence, and worker Yjs synchronization across two Chromium tabs using
BroadcastChannel. The Trystero MQTT/WebRTC adapter is bundled but the
loopback probe does not connect to brokers.

[Step 6 evidence](../evidence/0402.md#step-6-cross-context-trystero)
covers discovery over a controlled MQTT relay, bidirectional WebRTC edits
and convergence after the original peer connections closed and both
peers edited offline. The relay never reconnected during the peer outage.

[Step 7 evidence](../evidence/0402.md#step-7-web-room-comment-creation)
covers creation from Share at the active viewport center and a list of
open threads on the current page. Two local WebRTC peers verified both
directions. Dropping the guest update left the host without its comment.
Canvas pin controls and native room UI remain open.

[Step 8 evidence](../evidence/0402.md#step-8-web-room-replies) covers
replies to open threads on the current page. The base lacked Reply.
Both peers saw the other author's text over local WebRTC. Dropping the
guest update left the host clean with no reply. Following a page switch
preserved the reply draft and prevented a new comment on the other page.
The browser proof uses headless Chromium. Native room UI and public
discovery remain open.

[Step 9 evidence](../evidence/0402.md#step-9-web-room-resolution) covers
Resolve from Share in both directions over local WebRTC. The worker
checks the room, page visit and open thread before resolving it. Both
saved FIGs retained the conversation. Moving focus to the list and
replacing the submit button when its draft changes protected typing
and a held press during remote resolution. Dropping the guest update
left the host clean with its thread open.

[Step 10 evidence](../evidence/0402.md#step-10-web-room-reopening) covers
Show resolved comments and Reopen in Share. The filter was missing on
the Step 9 base. Each browser now remembers its own filter. Both peers
reopened threads, recovered their reply drafts and saved the conversations.
Held clicks and repeated Enter cannot reverse a resolution change, and
Enter on the filter leaves the separate draft unsent.
Dropping the guest update left the host clean with its thread resolved.

[Step 11 evidence](../evidence/0402.md#step-11-web-room-canvas-pins) covers
32 px web room pins. The worker reads the current anchor from the shared
graph. Each pane places pins with the camera it draws, including the pan
preview. Present hides editor pins in the presenting pane until exit.
The two WebRTC peers checked moves, split pages, following,
local resolved visibility, reopening and leaving. The base lacked pins.
Ignoring the horizontal pan preview misplaced the tip by 60 px.

[Step 12 evidence](../evidence/0402.md#step-12-web-room-pin-clusters)
covers 64 px count bubbles at the mean of the visible pin centers.
On the base three individual pins overlapped. The same view now shows
one count at 50% and three pins at 200% in the adjacent pane. Both
peers saw the count fall to two and then a single pin as they resolved
threads. Changing the gap or skipping the center merges failed the probe.

[Step 13 evidence](../evidence/0402.md#step-13-web-room-cluster-activation)
covers click and Enter on the count button. The base exposed an image.
The left pane now fits three tips at 117% while the right stays at 200%.
Focus follows the first pin or its remaining cluster unless moved.
Both WebRTC peers retained their drafts. Reducing the zoom margin or
removing focus transfer failed the probe. Review probes also cover
middle drag and pinch over counts, Tab near clipped corners and
finishing a text edit in another pane. The hostless provider and
demo loader checks still stop at the Step 12 limits on macOS.

[Step 14 evidence](../evidence/0402.md#step-14-web-room-pin-threads)
covers the individual pin buttons and anchored thread card. The base
focused an image after splitting a cluster. The card now shares reply
drafts with Share. Escape returns focus to the pin or its new cluster.
Both peers saved the multiline reply after remote resolution and
reopening. Dropping the draft on close or regrouping the active pin
failed the probe. Wheel, middle drag and touch pinch passed on both
pins and counts. Review checks also cover Z-click, Z-drag, scrolling
through the conversation and closing via the pin down to 480 × 260.
The hostless provider and demo loader limits persist.

[Step 15 evidence](../evidence/0402.md#step-15-web-room-pin-drag)
covers dragging a single pin, including across other pins and in an
inactive pane. At 200% the base stayed still. A 40 px drag on both axes
now moves the tip by 20 document units. Both peers reopened the layer
and canvas anchors. Release supplies the final position even when it
is the first event past the threshold. Skipping zoom conversion or
committing on cancel failed the probe. The hostless provider and demo
loader limits persist.

[Step 16 evidence](../evidence/0402.md#step-16-web-room-threads-from-share)
covers the current-page branch of `focusThread`. The base lacked an
opener. Both peers now open a thread from Share, including a resolved
thread or a member of a cluster. Offscreen and clustered tips centered
at 200% and 50% respectively. Removing navigation or resetting zoom
failed the probe. The hostless provider and demo loader limits persist.

[Step 17 evidence](../evidence/0402.md#step-17-web-room-comment-search)
covers local text search with the pinned `listCommentThreads`. The base
lacked a search field. A matching reply now reveals its thread while
the guest types. Both peers kept their drafts and canvas pins. Search
also works with Show resolved and keyboard activation.
Static publication passed after the LLP 0404 merge. The hostless
provider limit persists.

[Step 18 evidence](../evidence/0402.md#step-18-web-room-only-my-threads)
covers the missing Only my threads preference. Share uses the current
guest name and live replies. Both peers kept drafts and pins while the
list changed. Ignoring replies and skipping the refresh on rename each
failed the probe. The hostless provider limit persists.

[Step 19 evidence](../evidence/0402.md#step-19-web-room-thread-sorting)
covers newest and oldest first in Share. The base always listed the
oldest first. A tied FIG kept its input order in both directions.
The WebRTC guest restored oldest first while the host kept newest
first. Reversing ties or dropping the preference write failed the probe.

[Step 20 evidence](../evidence/0402.md#step-20-web-room-thread-numbers)
covers document-wide numbers in Share. The base showed only author and
text. Both tabs now see #4, #5 and #1 on Page 1 and #3 on Second with
#2 deleted. Counting live threads or displaying list positions failed
the probe. The hostless provider limit persists.

[Step 21 evidence](../evidence/0402.md#step-21-web-room-threads-across-pages)
covers the move from a page-only list to all pages and a local Only
current page filter. Opening #3 on Second cleared selection and centered
the pin at 200%. Both drafts and the other pane survived. Search uses the
stored page name while the label uses the current one. Forcing the old
filter or skipping centering failed the probe. Hostless verification
reports the same control and reachability failures on base and head.

[Step 22 evidence](../evidence/0402.md#step-22-web-room-hide-comments)
covers Hide comments in Share, the pin menu and Shift+C on the canvas.
The base lacked the control. With pins hidden, Enter centered a result
at 200% and kept Share focused. Showing pins restored Reply with its
draft. A peer's reply and resolution reached the hidden list. Removing
the visibility guard or preference write failed the probe. Review checks
cover Control-click on macOS and restoring the selected view after a
sibling closes without handing the card to a replacement pane.

[Step 23 evidence](../evidence/0402.md#step-23-web-room-pin-resolution-menu)
covers Resolve and Reopen in the pin menu. The base lacked Resolve.
Two peers kept independent filters while resolving and reopening a
thread. The focused menu action survived a remote change when visible;
its old button did not survive the held press. When the thread vanished,
focus returned to the canvas. A split-page check rejected a stale
visit and then resolved from the inactive pane. When its pin vanished,
that canvas took focus and became active for keyboard shortcuts.

[Step 24 evidence](../evidence/0402.md#step-24-web-room-pin-copy-text)
covers Copy text between Resolve or Reopen and Hide comments. The base
lacked the item. Blink clipboard readback matched the body including
literal Markdown, line breaks and surrounding spaces; trimming failed
the probe. With the modern path unavailable or rejected, the legacy
path also copied the body. Total failure preserved the clipboard,
focus, reply draft and clean document. The full `tools/rooms.py` suite
passed after advancing to `origin/main`, without the earlier split-pane
focus failure recurring.

[Step 25 evidence](../evidence/0402.md#step-25-web-room-pin-delete)
covers Delete from the pin menu with confirmation and peer delivery.
The pinned source allows any peer to delete document-kept comments;
server-kept author permissions are deferred to LLP 0403. The base
lacked Delete, and removing the page-visit guard failed the probe.

[Step 26 evidence](../evidence/0402.md#step-26-web-room-pin-reply-delete)
covers individual reply deletion from the pin card. Share remains
display-only for deletion. The deletion witness passes when the
older split-pane focus witness, which also failed on base, is omitted
in scratch. Recheck that focus witness before marking the full room
check as passing.

[Step 27 evidence](../evidence/0402.md#step-27-web-room-pin-card-more-actions)
covers the pinned card header's More actions menu. The focused WebRTC
witness passes with only the older cross-page call omitted in scratch;
the base misses the trigger and forcing Hide comments into the card
menu fails the witness. Next, isolate the split-pane focus and zoom
failures so the whole room suite can run without an omission.
Native room controls, LLP 0202 and LLP 0301 are still open.
Cloud and S3 remain deferred to LLP 0403.

[Step 28 evidence](../evidence/0402.md#step-28-split-pane-focus-after-pin-resolution)
covers a real worker revision refusal and a retry after room refresh.
The full room suite passed twice with no omissions, including reply
deletion and pin-card More actions. Neither peer made external requests.
Both the dropped-update control and the scratch-only retry removal
failed. Next, check Safari room discovery and convergence through the
controlled local relay; native room controls remain open with LLP 0202
and LLP 0301. Cloud and S3 remain deferred to LLP 0403.

[Step 29 evidence](../evidence/0402.md#step-29-webkit-room-discovery-and-convergence)
covers real Share and Join controls in isolated headless WebKit 27.2
profiles using loopback MQTT and STUN. Both offline edits survived in both
decoded FIGs after the peers reconnected on new WebRTC connections.
Dropping a guest update after discovery left the guest at X=60 and the
host at X=40. Next, qualify native room controls with LLP 0202 and
LLP 0301. Shipping Safari, public discovery and cross-network WebRTC
remain unverified. Cloud and S3 remain deferred to LLP 0403.

[Step 30 evidence](../evidence/0402.md#step-30-native-room-controls)
qualifies background AppKit Share, Copy, Join and Leave with a native
WebKit peer over fixture MQTT and STUN. The decoded LLP 0202 scoped
copy retained the LLP 0301 instance swap after the peer reverted it.
Dropping the swap update left the guest linked to the original component
and failed the witness. Next, qualify native-to-browser interoperability
and reconnect convergence. Cloud and S3 remain deferred to LLP 0403.

[Step 31 evidence](../evidence/0402.md#step-31-native-to-browser-room-interoperability-and-reconnect-convergence)
unifies `parseRoomLink` across web and native so browser peers accept
native `https://app.openpencil.dev/rooms/<id>` and `openpencil://join?room=<id>`
links alongside web `?room=` and `#room=` links, and qualifies background AppKit
with headless Chromium 159.0.8154.6 over loopback MQTT and STUN. Both directions
(native Share -> browser Join and browser Share -> native Join) exchange live
edits; after a forced WebRTC partition with concurrent offline edits, both peers
reconnect on a new WebRTC connection, converge, and save matching detached FIGs
isolated from post-leave edits with zero external browser requests. Dropping a
WebRTC `yjs-update` leaves native missing the browser edit and fails the witness.
Cloud and S3 remain deferred to LLP 0403.

[Step 32 evidence](../evidence/0402.md#step-32-native-room-presence) records
native guest names, the live peer list and cursor rendering, and following a
peer's page and viewport. The background AppKit witness checks page
synchronization when unfollow interrupts a page switch, cursor movement during
a rectangle drag, and compares the detached
scoped FIG with the original. Blocking outbound awareness after join failed
the peer-name check as expected. The native room witness sometimes timed out
on its second join.

[Step 33 evidence](../evidence/0402.md#step-33-native-room-rejoin) records
the failure and keeps the detached native WebKit engine active on macOS 14
and later so it can process unsolicited room signaling without a native
request. The native witness opens a new tab with the host's current
document after leaving and saving the detached copy, then saves and closes
the new tab after more peer edits.

[Step 34 evidence](../evidence/0402.md#step-34-native-room-comment-creation)
covers page comment creation and FIG persistence from native Share. The
dropped-update control left the comment visible only to its author.

[Step 35 evidence](../evidence/0402.md#step-35-native-room-replies)
records the native Share reply witness and matching scoped FIGs. The Step
34 app joined but had no Reply controls; dropping one peer's outbound
updates left the reply visible only to its author. Next, qualify native
resolution and reopening. Canvas pins remain separate. Cloud and S3 stay
deferred to LLP 0403.

[Step 36 evidence](../evidence/0402.md#step-36-native-room-resolution-and-reopening)
records background AppKit Resolve and Reopen, local visibility and
draft behavior, and matching decoded scoped FIGs. The Step 35 overlay
joined but lacked the resolution controls; a dropped outbound update
left the host thread open. Next, qualify native canvas pins separately
from Share. Cloud and S3 stay deferred.

[Step 37 evidence](../evidence/0402.md#step-37-native-canvas-comment-pins)
records two native peers drawing 32-point pins through layer moves, zoom
and live pan, pane-specific page filtering, local resolved visibility,
reopening, and leave. The Step 36 overlay lacked the pin; a dropped update
left the peer's pin at the old tip. Next, qualify native pin selection and
thread opening. Cloud and S3 stay deferred.

[Step 38 evidence](../evidence/0402.md#step-38-native-canvas-pin-selection-and-thread-opening)
records the background AppKit witness for selecting a pin, focusing Reply
in Share, preserving drafts, and saving the synchronized reply. Rulers
occlude pin hits, and an inactive pane click switches to the pin's page.
The Step 37 overlay did not open Share; dropping the reply's outbound
update left it absent on the peer.

[Step 39 evidence](../evidence/0402.md#step-39-native-room-pin-clustering)
shows three native comments as a single count at 100% and separate pins at
200% in the same workspace. At 50% the two endpoints show a count above
the selected midpoint. The Step 38 overlay lacked the count. Dropping
the bridge resolution left only the peer clustered. The resolution
witness now waits for the board to finish refreshing before Save Copy.

[Step 40 evidence](../evidence/0402.md#step-40-native-room-cluster-activation)
shows the activated pane at 146% with three separate pins beside a 50%
pane with a count of three. The previous board consumed the click at
100%. Coincident tips stayed together at 256×. When two count circles
overlap, each numeral fits its own tips.

[Step 41 evidence](../evidence/0402.md#step-41-native-room-pin-dragging-and-cancellation)
shows a 40 point preview in an inactive 200% pane beside a 100% pane
with a different visit. The previous board opened Share on press.
Release now moves the anchor 20 document units on each axis. Escape,
window resignation and a peer reply discard the preview. Dropping the
update left the peer at the original tip. A click preserves peer
following. A peer zoom during a drag waits until release to update
the camera.

[Step 42 evidence](../evidence/0402.md#step-42-native-room-threads-from-share)
shows the selected tip centered at 200% beside a 100% pane. Choosing
a member of a 50% cluster selects it separately. The previous board
left the first tip offscreen. Forcing 100% failed the zoom check.
Share waits for a Properties edit before resolving the tip and keeps
the Fit scale measured before Reply takes space from the canvas.
The signed Exact build passed. Hostless verification still reports
the baseline control and termination findings. The witness uses
background AppKit menu actions on the current page.

[Step 43 evidence](../evidence/0402.md#step-43-native-share-comment-search)
shows a peer reply revealing a matching thread while the query selection,
two drafts and both pins survive. The previous app lacked the search field.
Removing reply text from the filter failed the match check. The signed
Exact build passed. Hostless verification still reports the baseline
control and termination findings. The background probe switches active
pages and uses the picker menu. Foreground keyboard and accessibility
navigation remain open.

[Step 44 evidence](../evidence/0402.md#step-44-only-my-threads-in-native-share)
shows one matching conversation beside two canvas pins and both drafts.
The prior build lacked Only my threads and gave unnamed guests the same
name. Native Share now uses the pinned guest generator and compares
names exactly. Ignoring reply authors kept the conversation hidden.
Dropping the outbound update left the peer without the reply. The
signed Exact build passed. Hostless verification reproduced the baseline
findings. The background witness restores the preference on a new board.
Guests with identical names share matches.

[Step 45 evidence](../evidence/0402.md#step-45-native-share-thread-sorting)
shows Oldest first with two threads, the selected anchor and both drafts.
The earlier app lacked a sort menu. Reversing the room array swapped
tied starts and failed the witness. The signed Exact build passed.
Hostless verification repeated the baseline findings. Background AppKit
restored the preference on a new board. Foreground navigation and a
full relaunch remain open.

[Step 46 evidence](../evidence/0402.md#step-46-native-share-thread-numbers)
shows #2 on Second page and #3 and #4 on Anchor review. The earlier
list and Reply picker showed only authors and excerpts. Both now use
the pinned document numbers in either order. Counting only live threads
changed #4 to #3. Checking only IDs left stale Reply numbers. Both
mutations failed the witness. The signed Exact build passed.
Hostless verification repeated the baseline findings. Background
AppKit used a seeded deletion and simulated late numbering updates.

[Step 47 evidence](../evidence/0402.md#step-47-native-share-threads-across-pages)
shows the all-page list and Reply picker. Previously they omitted
other pages and switching pages discarded the new comment. In the
background AppKit capture, opening #2 restored both drafts at 200%
in the right pane. The left stayed at 100%. Discarding page drafts
failed the round trip. Dropping an update lost the peer reply.
The review regression caught a remembered Reply shrinking Fit from
89% to 81%. Measuring before opening Reply preserved 89% and the draft.
The signed Exact build passed. Hostless verify and governs repeated
the existing findings. Foreground interaction remains open.

[Step 48 evidence](../evidence/0402.md#step-48-native-hide-comments)
shows #4 selected in Share with both canvases clear. The previous
app lacked Hide comments. The switch, pin menu and Shift+C now
control local visibility. Hidden results keep picker focus and
restore Reply on showing pins. Dropping the view check reopened
the draft in a replacement pane. The signed Exact build passed.
Hostless verify and governs repeated the baseline findings.
Background AppKit exercised menu actions and a fresh board.
Foreground tracking and relaunch remain open. Next, qualify
native Resolve and Reopen from the pin menu with a concurrent
peer edit as in Step 23.

[Step 49 evidence](../evidence/0402.md#step-49-native-pin-resolution-menu)
shows resolved #4 with the peer reply and both drafts. The previous
pin menu offered only Hide comments. Resolve and Reopen now follow
the live thread. An inactive pane receives focus with the validated
edit. Both saved copies decode alike.
Removing the item identity check let a held Resolve fire after a
peer round trip. Skipping activation left focus on the wrong page.
Review caught a dropped Resolve while a peer refresh was busy.
Holding the snapshot callback now exercises the deferred action
and its target checks.
The signed background AppKit witness passed. Hostless verify and
governs repeated the baseline findings. Foreground menu tracking
remains open. Next, qualify Copy text from native pins, including
resolved threads and clipboard failure, as in Step 24.

[Step 50 evidence](../evidence/0402.md#step-50-native-pin-copy-text)
shows the resolved pin body pasted into Search alongside both drafts.
The previous menu lacked Copy text. The new action reads the live
thread and ignores a dismissed menu after peer Reopen. The signed
background AppKit witness used a private pasteboard. Trimming
whitespace or retrying over a newer value failed the witness.
The Exact checks and test passed. Hostless verify
and governs repeated their baseline findings. Foreground tracking
and a pasteboard service outage after clearing remain untested.
Next, qualify native pin Delete with cancellation, peer edits and
both saved FIGs as in Step 25.

[Step 51 evidence](../evidence/0402.md#step-51-native-pin-delete)
shows the new warning between choosing Delete and removing a pin.
The previous menu lacked Delete. Cancel and Escape kept both drafts.
A peer reply reached the open prompt's thread. Guest confirmation
removed the pin from both boards and both saved FIGs retained the
tombstone and its two replies. Reversing Cancel and Delete or leaving
a hidden prompt open failed the background witness. Exact checks and
test passed. Hostless verify and governs repeated the earlier findings.
Foreground sheet handling remains untested. Next, qualify native
deletion of an individual reply and preserve the thread, remaining
replies and drafts as in Step 26.

[Step 52 evidence](../evidence/0402.md#step-52-native-pin-reply-delete)
shows Delete reply beside each live reply in the selected thread.
The previous app lacked both actions. Each guest removed one reply.
Both boards kept the resolved thread, other replies, drafts and
focus within the thread. Both FIGs retained the reply tombstones.
Bypassing visit validation failed the stale action check. The signed
background witness, Exact checks and test passed. Hostless verify
and governs repeated their baseline findings. Foreground input,
shipping Safari and mixed-host deletion remain unverified. Next,
qualify More actions in the selected native thread as in Step 27.

[Step 53 evidence](../evidence/0402.md#step-53-native-selected-thread-more-actions)
shows the new More actions button before Reopen and Close. The earlier
app lacked this menu. Copy wrote the body to a private pasteboard.
Guest Reopen replaced a held action. Cancel kept drafts and focus.
Confirmation removed the thread on both peers and preserved its
tombstone and replies in both FIGs. Bypassing the selected thread
check left a stale menu open. The signed background witness and Exact
checks and test passed. Hostless verify and governs repeated the
earlier findings. Foreground tracking, shipping Safari and mixed-host
actions remain open. Next, qualify native split-pane focus and Zoom In
after resolving an inactive pin during a peer update as in Step 28.

[Step 54 evidence](../evidence/0402.md#step-54-native-split-pane-focus-and-zoom-in)
shows the upper pane at 100% and the lower at 125%. Previously Cmd+=
started a zoom on the old pane between Resolve and the room refresh.
AppKit now consumes that shortcut. The refresh includes the peer move
and gives the resolved pin's pane the next zoom. Forcing zoom to the
upper pane failed the witness. Signed background AppKit and Exact
checks and test passed. Hostless verify and governs repeated the
earlier findings. Foreground input remains open. Next, qualify comment
resolution and reopening between native and browser guests using
Step 31's local relay.

[Step 55 evidence](../evidence/0402.md#step-55-mixed-native-and-browser-resolve-and-reopen)
extends Step 31's reverse join beyond layer edits. AppKit and
Chromium each resolved and reopened the same conversation. All
five pairs of decoded FIGs matched. Dropping native updates broke
convergence. A stale browser FIG failed the reopened comparison.
The signed background witness and Exact checks and test passed.
Hostless verify and governs repeated the earlier findings. Foreground
input and shipping Safari remain open. Next, qualify mixed-host
reply deletion and its FIG tombstone as in Step 52.

[Step 56 evidence](../evidence/0402.md#step-56-mixed-native-and-browser-reply-deletion)
extends the reopened conversation from one reply to two. Each guest
deleted the other's reply. Both drafts survived and the three pairs
of FIGs agreed through both tombstones. Dropping either deletion or
substituting a stale save failed the check. Background AppKit, headless
Chromium and the Exact checks and test passed. Hostless verify and
governs repeated the earlier findings. Foreground input and shipping
Safari remain open. Next, qualify mixed-host deletion of the whole
thread, including cancellation and both saved FIGs as in Step 51.

[Step 57 evidence](../evidence/0402.md#step-57-mixed-native-and-browser-thread-deletion)
extends the open thread with a live reply beside the two deleted
replies. Cancel and browser Escape kept the drafts and conversation.
Each guest then confirmed deletion of the other's thread while both
prompts were open. Both hosts cleared the pin and Share entry. Six
pairs of FIGs agreed through cancellation and both thread tombstones.
Dropping a deletion or substituting a stale FIG failed the witness.
Background AppKit, headless Chromium and the prepared Exact checks
and test passed. Hostless verify and governs repeated the earlier
findings. Foreground input and shipping Safari remain open. Next,
qualify mixed-host pin dragging, cancellation and anchor persistence
in both FIGs as in Steps 15 and 41.

[Step 58 evidence](../evidence/0402.md#step-58-mixed-native-and-browser-pin-dragging)
follows one pin from the browser layer to the canvas and then to
the native layer. Both previews stayed local. Cancellation kept
revision 17 and both releases advanced each guest once. Eight FIGs
agreed through the stale native release. Dropping a move or reusing
the canvas FIG failed the witness. Background AppKit, headless
Chromium, the prepared Exact checks, test and signed build passed.
Hostless verify and governs repeated the earlier findings. Foreground
input and shipping Safari remain open. Next, qualify opening a moved
thread from Share on each host as in Steps 16 and 42.

[Step 59 evidence](../evidence/0402.md#step-59-mixed-native-and-browser-share-navigation)
extends the mixed room beyond the last drop. AppKit at 150% and
Chromium at 200% each opened the moved thread from offscreen and
focused the local draft. Both saved FIGs retained the native layer
anchor at revision 19. Stale camera targets and stale FIGs failed
the witness. The signed background run, prepared Exact checks and
test passed. Hostless verify and governs repeated the earlier findings.
Foreground input and shipping Safari remain open. Next, qualify
Share search by the updated layer name on both guests as in
Steps 17 and 43.

[Step 60 evidence](../evidence/0402.md#step-60-mixed-native-and-browser-share-search)
extends Step 59 from opening the pin to searching for its layer.
Both Share lists rejected the old name and found #3 by its new name.
Each guest kept its own query, drafts and view at revision 19.
All four FIGs matched. Stale results, a missing layer match and stale
saves failed the witness. Background AppKit, headless Chromium and
the prepared Exact checks and test passed. Hostless verify and
governs repeated the earlier findings. Foreground input and shipping
Safari remain open. Next, qualify Only my threads with a peer reply
and layer search on both guests as in Steps 18 and 44.

[Step 61 evidence](../evidence/0402.md#step-61-mixed-native-and-browser-only-my-threads)
shows #3 for its starter while the native guest sees no match.
After the native reply, both guests find #3 under the replier's
exact name and the new layer. Both views and unsent drafts survive.
The four FIGs agree before and after the reply. Stale saves fail
the check. Background AppKit, headless Chromium and the prepared
Exact checks and test passed. Hostless verify and governs repeated
the earlier findings. Foreground input and shipping Safari remain
open.

[Step 62 evidence](../evidence/0402.md#step-62-mixed-native-and-browser-share-sorting)
shows #4 first in AppKit and #3 first in Chromium before and after
a live reply to #3. Both guests reversed their orders under search
and kept their local views and drafts. The six FIGs agreed in pairs.
The prior check accepted a forced browser order. The new check caught
it, incorrect native order after the reply and stale FIGs. Prepared
Exact checks and test passed. Hostless verify and governs repeated
the earlier findings. Foreground input and shipping Safari remain
open.

[Step 63 evidence](../evidence/0402.md#step-63-mixed-native-and-browser-thread-numbers)
shows #3 on Page 1 and #5 on Proofs before and after native
deletion of #4. Both guests kept local page filters, drafts and
views. The six FIGs agreed in pairs and kept the deleted slots.
Step 62 missed a wrong browser number. Step 63 caught it, a wrong
native Reply number and stale saves. Prepared Exact checks and test
passed. Hostless verify and governs repeated the earlier findings.
Foreground input and shipping Safari remain open.

[Step 64 evidence](../evidence/0402.md#step-64-mixed-native-and-browser-off-page-share-results)
shows both guests visiting #3 and #5 from Share at different zooms.
Each recovered its own page and reply drafts with Reply focused.
All six FIGs retained the same five records. Step 63 missed disabled
browser navigation. Step 64 caught it and a lost native reply draft.
Prepared Exact checks and test passed. Hostless verify and governs
repeated the earlier findings. Foreground input and shipping Safari
remain open.

[Step 65 evidence](../evidence/0402.md#step-65-mixed-off-page-share-visits-with-hidden-pins)
shows AppKit visiting #3 at 150% and Chromium visiting #5 at 125%
with pins hidden. Each guest kept focus in Share and recovered
its own drafts when showing comments. All four FIGs agreed.
Step 64 missed a dropped browser target. Step 65 caught lost
targets on both hosts. Prepared Exact checks and test passed.
Hostless verify and governs repeated the earlier findings.
Foreground input and shipping Safari remain open.

[Step 66 evidence](../evidence/0402.md#step-66-mixed-pin-menu-resolve-and-reopen)
shows each guest resolving and reopening #3 while its peer kept
the pin menu open. Both guests rejected stale actions, kept their
page and reply drafts and saved matching comments in eight FIGs.
Step 65 missed lost browser menu focus. Step 66 caught that failure
and a stale AppKit action.
Prepared Exact checks and test passed. Hostless verify and governs
repeated the earlier findings. Foreground menu tracking and shipping
Safari remain open.

[Step 67 evidence](../evidence/0402.md#step-67-mixed-pin-menu-copy-text)
shows Chromium keeping Copy text focused through AppKit Resolve
and AppKit keeping Copy text available through Chromium Reopen.
Both isolated clipboards received the exact body. The captures show
the drafts and the eight FIGs preserve all comments. Step 66 missed
a prepended author. Step 67 detects it on both hosts.
Prepared Exact checks and test passed. Hostless verify and governs
repeated the earlier findings. Foreground menu tracking, system
clipboards and shipping Safari remain open.

[Step 68 evidence](../evidence/0402.md#step-68-mixed-pin-menu-delete)
shows both guests cancelling Delete on #3 and escaping on #5.
Chromium confirmed on #3 and AppKit on #5. Each edit closed both
prompts, and the eight FIGs preserved all replies and tombstones.
Step 67 missed a focus loss on Cancel. Step 68 caught that failure
and lost replies in a deleted pin. Prepared Exact checks and test
passed. Hostless verify and governs repeated the earlier findings.
Foreground sheet tracking and shipping Safari remain open.

[Step 69 evidence](../evidence/0402.md#step-69-peer-replies-during-pin-menu-delete)
shows AppKit and Chromium posting twice each while the other guest
had Delete open. Dismissal retained the first reply and local draft.
Confirmation preserved both replies in each saved tombstone.
Step 68 missed a two-reply limit on deleted layer pins. Step 69
caught the truncated thread after both live views had converged.
Foreground sheet tracking and shipping Safari remain open.

[Step 70 evidence](../evidence/0402.md#step-70-peer-reply-deletion-during-pin-menu-delete)
shows each peer withdrawing an earlier reply while the other guest
has Delete open. Cancel and Escape kept the surviving rows and drafts.
After confirmation, both FIGs retained the thread and reply tombstones.
Step 69 missed a fault that discarded deleted replies on layer pins.
Step 70 caught it after both live views converged.

[Step 71 evidence](../evidence/0402.md#step-71-peer-resolution-during-pin-menu-delete)
shows that when a peer resolved #3, the guest hiding resolved pins
lost the pin and Delete prompt together. After Reopen, the old
confirmation did nothing. Both guests recovered their drafts and
saved the same thread and replies. Step 70 missed a retained native
prompt. Step 71 caught it and a stale browser submission.

[Step 72 evidence](../evidence/0402.md#step-72-delete-with-resolved-pins-visible)
shows that Cancel in Chromium and Escape in AppKit preserved the
resolved pin and both drafts. A reply reopened each thread. After
another Resolve, both guests saved the second resolution time and
all replies inside the thread tombstone.

[Step 73 evidence](../evidence/0402.md#step-73-browser-peer-cursors)
shows the browser drawing the peer's named pointer from room
awareness. Chromium tracked the same layer position sent by AppKit
and cleared the pointer on disconnect.

[Step 74 evidence](../evidence/0402.md#step-74-peer-selection-outlines)
shows Chromium and AppKit drawing peer selections from transient
layer IDs. The browser followed a layer move and the native edge
pixels returned to their original values on deselection.

[Step 75 evidence](../evidence/0402.md#step-75-peer-deletion-during-a-layer-drag)
shows the dragging guest dropping the preview before release. Both
saved boards kept the other layer. Only the deleting guest's Undo
restored the target at its original position.

[Step 76 evidence](../evidence/0402.md#step-76-peer-move-during-a-layer-drag)
shows Chromium, WebKit and AppKit keeping the local drop when a
peer moves the same board layer. Each guest's Undo restored the
preceding position.

[Step 77 evidence](../evidence/0402.md#step-77-peer-move-during-a-group-drag)
covers a peer moving one of two selected board layers while the
group drag is held. The drop sends both absolute landings in one
edit against the live board. Next, test a second peer edit arriving
between the fresh room snapshot and drop submission.
