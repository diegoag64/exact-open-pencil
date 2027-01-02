# LLP 0404: Preserve standalone embeds, widgets and diagnostics

**Type:** Plan
**Status:** Active
**Source:** `packages/embed/src`, `src/app/embed`, `src/app/document/io/embedder.ts`, `src/app/document/io/read.ts`, `src/app/document/io/write.ts`, `src/views/WorkspaceView.vue`, `src/views/embed/EmbedView.vue`, `src/views/widget`, `src/service-worker`, `vite/pwa.ts`, `src/app/shell/updater/web.ts`, `tests/integration/cloud/service-worker.test.ts`, `tests/app/shell/updater/web.test.ts`, `packages/feedback/src`, `src/app/telemetry`, `src/app/diagnostics`, `src/app/ai/chat/session.ts`, `src/app/shell/ui.ts`, `tests/app/diagnostics`, `src/app/usage`, `src/app/reports`, `src/app/metrics`, `src/app/campaigns`, `src/app/donation`, `src/app/shell/menu/help.ts`, `src/components/settings`, `desktop/src/system/env.rs`, `packages/embed/tests/port.test.ts`, `packages/feedback/tests`
**Related:** LLP 0202
**Governs:** `engine/report-preview.mjs`, `engine/diagnostics-settings.mjs`, `engine/diagnostics-runtime.mjs`, `engine/diagnostics-tool.mjs`, `engine/agent-edits.mjs`, `engine/agent-host.mjs`, `engine/diagnostics-macos.mjs`, `engine/mac-host.mjs`, `engine/embed-protocol.mjs`, `engine/embed-port.mjs`, `engine/widget/`, `engine/fig-worker.mjs`, `engine/fig-document.mjs`, `tools/widget.py`, `tools/embed.py`, `tools/embed/`, `app/app.contract`, `app/modules/workspace/module.contract`, `app/modules/workspace/web/locale.mjs`, `app/modules/workspace/macos/Board.swift`, `app/modules/workspace/macos/Engine.swift`, `app/modules/workspace/macos/ScopedFiles.swift`, `app/modules/workspace/macos/Workspace.swift`, `app/modules/workspace/web/index.mjs`, `app/modules/workspace/web/updates.mjs`, `tools/native.py`, `tools/native/Witness.swift`, `tools/file.py`, `tools/file/service-worker.js`, `tools/offline.py`, `tools/file/offline.mjs`, `tools/diagnostics.mjs`, `tools/diagnostics/`

## Properties

| Id | Statement | Check | Status |
|---|---|---|---|
| `0404/embed-protocol` | The standalone host and frame exchange local files and enforce protocol, peer, edit mode and teardown boundaries without Cloud. (Step 1) | `python3 tools/parity/scratch.py run python3 tools/embed.py` | holds |
| `0404/local-widget` | A host mounts a read-only first-page FIG preview, can retrieve its original File, rejects other origins and windows, keeps documents separate and closes pending work on teardown. (Step 1) | `python3 tools/parity/scratch.py run python3 tools/widget.py` | holds |
| `0404/offline-reload` | After activation the static workspace reloads offline, restores a local edit, rejects stale engine bytes and retires the previous cache after controlled editors close or the sole editor takes the update. (Steps 1, 3–5) | `python3 tools/parity/scratch.py run python3 tools/offline.py` | holds |
| `0404/offline-update` | The static workspace checks hourly and on return, offers an installed update and keeps an unsaved FIG across Cancel and failed Save Copy. The saved edit reopens after offline activation. (Step 4) | `python3 tools/parity/scratch.py run python3 tools/offline.py` | holds |
| `0404/background-reload` | A sole hidden editor reloads once into an installed update when clean. A dirty tab, open dialog, pending coordinate or comment draft blocks it. Returning or editing during activation prevents automatic navigation. (Step 5) | `python3 tools/parity/scratch.py run python3 tools/offline.py` | holds |
| `0404/reference-consent` | In the pinned reference, local logging defaults on, the official anonymous ping is independent of opt-in usage and explicit reports carry only the selected data and consented ID. (Step 2) | `python3 tools/parity/scratch.py run node tools/diagnostics.mjs` | holds |
| `0404/editable-frame` | A local FIG frame switches between edit and view, keeps newer edits dirty across host saves, refuses unsaved replacement and tears down outstanding work. (Step 3) | `python3 tools/parity/scratch.py run python3 tools/widget.py` | holds |
| `0404/local-diagnostics` | Web General settings defaults local diagnostics on. Disabling it preserves earlier FIG failures and stops recording across windows and reload. Re-enabling records a failed Save Copy write. The sink sees no reports or usage requests. (Step 6) | `python3 tools/parity/scratch.py run node tools/diagnostics.mjs --workspace` | holds |
| `0404/clear-diagnostics` | Web General settings confirms before clearing local events. Cancel preserves them, failed deletion allows retry and clearing preserves the recording preference and saved FIG copy. (Step 7) | `python3 tools/parity/scratch.py run node tools/diagnostics.mjs --workspace` | holds |
| `0404/diagnostics-retention` | Lowering web retention keeps the newest events across reload, even with recording off. Invalid or unwritable limits leave the log intact and failed pruning allows retry. (Step 8) | `python3 tools/parity/scratch.py run node tools/diagnostics.mjs --workspace` | holds |
| `0404/diagnostics-stats` | Web General settings shows the local event count and rounded JSON size after recording, pruning and clearing, including in a second open panel. (Step 9) | `python3 tools/parity/scratch.py run node tools/diagnostics.mjs --workspace` | holds |
| `0404/recent-diagnostics` | Web General settings lists the newest 20 local FIG failures first. Users can expand a row to inspect recorded fields. Cancel and failed deletion preserve the details. Confirmed Clear removes rows and details in both open panels. (Step 10) | `python3 tools/parity/scratch.py run node tools/diagnostics.mjs --workspace` | holds |
| `0404/diagnostics-paging` | Show more reveals up to 20 older FIG failures at a time in web settings and preserves the expanded event. Successful Clear resets both open panels to the first 20 on refill. (Step 11) | `python3 tools/parity/scratch.py run node tools/diagnostics.mjs --workspace` | holds |
| `0404/diagnostics-filters` | Web settings filters mixed local events by level and category. Either change starts at the newest 20 matches. Category choices, count and size reflect the full log. (Step 12) | `python3 tools/parity/scratch.py run node tools/diagnostics.mjs --workspace` | holds |
| `0404/diagnostics-details` | Expanding a web diagnostic shows the complete recorded fields and any stack separately. Both wrap and scroll by keyboard in a 390 px viewport. Collapsing or choosing a stackless event removes the stack. (Step 13) | `python3 tools/parity/scratch.py run node tools/diagnostics.mjs --workspace` | holds |
| `0404/runtime-diagnostics` | The web workspace scrubs window errors and unhandled rejections before local storage, suppresses duplicates for two seconds and respects opt-out across windows and reload. The request sink stays silent. (Step 14) | `python3 tools/parity/scratch.py run node tools/diagnostics.mjs --workspace` | holds |
| `0404/preparation-diagnostics` | Local FIG open, draft recovery, page switching and font retry record only classified preparation outcomes, terminal phase and bucketed duration in web Settings. Supersession and teardown finish once. Opt-out works across windows and reload and the workspace request sink stays silent. (Step 15) | `python3 tools/parity/scratch.py run node tools/diagnostics.mjs --workspace` | holds |
| `0404/document-diagnostics` | A failed canvas SVG drop and failed inspector exports show only classified document fields in web Settings. Opt-out survives reload, cancelled exports and successful retry add no failures, and the workspace request sink stays silent. (Step 16) | `python3 tools/parity/scratch.py run node tools/diagnostics.mjs --workspace` | holds |
| `0404/chat-diagnostics` | A failed synthetic web chat turn records one classified error without private conversation or provider data. Opt-out works across windows and reload. Repeated snapshots, Stop and successful retry add no errors. The workspace request sink stays silent. (Step 17) | `python3 tools/parity/scratch.py run node tools/diagnostics.mjs --workspace` | holds |
| `0404/chat-outcomes` | Stopping and completing synthetic web replies each record one local AI info event without private fields. Late messages, repeated snapshots and opt-out add no events. The workspace request sink stays silent. (Step 18) | `python3 tools/parity/scratch.py run node tools/diagnostics.mjs --workspace` | holds |
| `0404/native-diagnostics-preference` | Native Settings defaults local diagnostics on, remembers opt-out and re-enable across background relaunches, reports a refused re-enable and sends no HTTP requests through the witness sink. (Step 19) | `python3 tools/parity/scratch.py run python3 tools/native.py --diagnostics` | holds |
| `0404/native-fig-diagnostics` | A malformed local FIG records one classified document operation failure. Opt-out preserves it across relaunch, re-enable resumes recording and a valid retry adds no operation failure. The HTTP sink stays silent. (Step 20) | `python3 tools/parity/scratch.py run python3 tools/native.py --diagnostics` | holds |
| `0404/native-diagnostics-stats` | Native Settings shows the local event count and rounded compact JSON size, including the empty log and retained events after opt-out and relaunch. It leaves malformed logs intact. (Step 21) | `python3 tools/parity/scratch.py run python3 tools/native.py --diagnostics` | holds |
| `0404/native-clear-diagnostics` | Native Settings confirms Clear. Cancel, Escape and failed deletion retain local events. Retry clears only the log and preserves the recording preference across relaunch. (Step 22) | `python3 tools/parity/scratch.py run python3 tools/native.py --diagnostics` | holds |
| `0404/native-diagnostics-retention` | Native Settings keeps the newest events at the chosen limit through relaunch and later FIG failures. Invalid or refused edits preserve the log and limit. Failed pruning offers Retry even after relaunch. (Step 23) | `python3 tools/parity/scratch.py run python3 tools/native.py --diagnostics` | holds |
| `0404/native-recent-diagnostics` | Native Settings lists the newest 20 local FIG failures first. Cancel and refused deletion preserve expanded fields. Confirmed Clear removes the rows and details through relaunch. (Step 24) | `python3 tools/parity/scratch.py run python3 tools/native.py --diagnostics` | holds |
| `0404/native-diagnostics-paging` | Show more adds up to 20 older native FIG failures, focuses the first added event and keeps expansion and failure status. Successful Clear resets the open panel to 20 on refill. (Step 25) | `python3 tools/parity/scratch.py run python3 tools/native.py --diagnostics` | holds |
| `0404/native-diagnostics-filters` | Native Settings filters classified events by level and category before paging. Either change starts at the newest 20 matches. Choices and Clear totals cover the full classified fixture. (Step 26) | `python3 tools/parity/scratch.py run python3 tools/native.py --diagnostics` | holds |
| `0404/native-diagnostics-details` | Native Settings keeps false and zero in classified runtime fields and excludes raw messages, stacks and session identifiers. At 390 points, Tab reaches the fields and long synthetic details scroll independently by keyboard. (Step 27) | `python3 tools/parity/scratch.py run python3 tools/native.py --diagnostics` | holds |
| `0404/native-runtime-diagnostics` | Native document engines record classified window errors and unhandled rejections locally. They suppress repeats for two seconds, skip thrown values while disabled and resume after re-enable. The synthetic request sinks stay silent. (Step 28) | `python3 tools/parity/scratch.py run python3 tools/native.py --diagnostics` | holds |
| `0404/native-preparation-diagnostics` | Opening a local FIG in AppKit records one classified preparation in Settings with the terminal phase and a duration bucket. Teardown cancels once. Opt-out suppresses the event, private file data stays out of the log and the synthetic request sink stays silent. (Step 29) | `python3 tools/parity/scratch.py run python3 tools/native.py --diagnostics` | holds |
| `0404/native-recovery-diagnostics` | Each attempted AppKit draft restore records one classified outcome with its phase and duration bucket. Failed drafts survive and later drafts open. Teardown cancels once, opt-out suppresses recording and private draft data stays out of the log and Settings. (Step 30) | `python3 tools/parity/scratch.py run python3 tools/native.py --diagnostics` | holds |
| `0404/native-page-switch-diagnostics` | AppKit Page Up and Page Down record a classified outcome, terminal phase and duration bucket. Page boundaries and opt-out add nothing. Teardown cancels once and private page data stays out of the log and Settings. (Step 31) | `python3 tools/parity/scratch.py run python3 tools/native.py --diagnostics` | holds |
| `0404/native-font-retry-diagnostics` | AppKit times explicit font retries from the action. Settings shows classified outcomes and duration buckets. Lookup and render failures keep font-failed. Teardown cancels once. Opt-out suppresses queued and active retries and private details stay out of the log and Settings. (Step 32) | `python3 tools/parity/scratch.py run python3 tools/native.py --diagnostics` | holds |
| `0404/native-document-diagnostics` | Failed canvas file drops and SVG inspector exports show only classified document fields in AppKit Settings. Opt-out survives relaunch. Cancellation, successful retry and a late export reply after teardown add no failures. The synthetic HTTP sink stays silent. (Step 33) | `python3 tools/parity/scratch.py run python3 tools/native.py --diagnostics` | holds |
| `0404/native-chat-diagnostics` | Each failed synthetic chat turn with recording enabled adds one local error. AppKit Settings shows only AgentTurnError. Opt-out survives relaunch. Repeated snapshots, Stop, late replies and successful retry add no failures. The synthetic HTTP sink stays silent. (Step 34) | `python3 tools/parity/scratch.py run python3 tools/native.py --diagnostics` | holds |
| `0404/native-chat-outcomes` | With recording enabled, Stop and completion each add one local AI info row in Settings. Stop has empty attributes and completion has a null finish reason. Repeated snapshots, late replies, opt-out across relaunch and teardown add nothing. The synthetic HTTP sink stays silent. (Step 35) | `python3 tools/parity/scratch.py run python3 tools/native.py --diagnostics` | holds |
| `0404/web-tool-diagnostics` | Web Settings records each executed move once. Success and no change are info, refusals and network failures are warnings, and internal failures are errors. Private fields, previews, duplicate commits, undo, restore and calls while disabled across windows and reload add no data. The workspace sink stays silent. (Step 36) | `python3 tools/parity/scratch.py run node tools/diagnostics.mjs --workspace` | holds |
| `0404/native-tool-diagnostics` | AppKit records a committed move and a no-op as info, refusals and network errors as warnings and internal errors as errors. Settings shows only classified fields across relaunch. Previews, duplicate deliveries, reply undo and restore, stale replies and calls during opt-out add nothing. The synthetic HTTP sink stays silent. (Step 37) | `python3 tools/parity/scratch.py run python3 tools/native.py --diagnostics` | holds |
| `0404/web-report-preview` | Web Settings previews a local problem note with the latest 50 retained synthetic runtime errors from this window at open, oldest first. Exclusion omits activity, Cancel and Escape discard the draft, and a fresh preview respects a clear in another window. Error text, stacks and identifiers stay out of the preview and the sink stays silent. (Step 38) | `python3 tools/parity/scratch.py run node tools/diagnostics.mjs --workspace` | holds |
| `0404/native-report-preview` | AppKit Settings previews the latest 50 retained runtime errors from this window at open, oldest first, with only their source attribute. Exclusion omits activity. Cancel and Escape discard the draft and return focus. Clear and relaunch prevent stale activity on reopening. The native request sink stays silent. (Step 39) | `python3 tools/parity/scratch.py run python3 tools/native.py --diagnostics` | holds |
| `0404/web-report-contact` | The local web preview omits blank contact, includes a trimmed valid address and suppresses invalid drafts. Clearing the field removes the address. Cancel, Escape and reload discard it. The diagnostic log and request sink receive no contact. (Step 40) | `python3 tools/parity/scratch.py run node tools/diagnostics.mjs --workspace` | holds |
| `0404/native-report-contact` | AppKit previews trimmed optional contact with or without activity. Blank contact is omitted. Malformed or overlong addresses suppress the preview. Cancel, Escape and relaunch discard contact. Local diagnostic storage and the request sink receive no draft. (Step 41) | `python3 tools/parity/scratch.py run python3 tools/native.py --diagnostics` | holds |
| `0404/web-export-report` | After a failed SVG download, the web report includes only the classified failure as activity. Exclusion removes it. Cancel preserves the unsaved selection. Retry and a fresh export from the reopened FIG produce identical SVGs. The workspace request sink stays silent. (Step 42) | `python3 tools/parity/scratch.py run node tools/diagnostics.mjs --workspace` | holds |
| `0404/native-export-report` | After an SVG destination conflict the AppKit preview shows only the classified failure as activity. Exclusion removes it. Cancel and retry preserve the dirty selection, history and original destination. Reopening the saved FIG and exporting the layer reproduces the retry SVG. The native request sink stays silent. (Step 43) | `python3 tools/parity/scratch.py run python3 tools/native.py --diagnostics` | holds |
| `0404/web-import-report` | A valid SVG followed by a malformed SVG in one web drop leaves the unsaved selection intact. Activity shows only the classified failure and can be excluded. After Cancel, one undo and redo restore the prior edit. The reopened FIG exports its triangle. The workspace request sink stays silent. (Step 44) | `python3 tools/parity/scratch.py run node tools/diagnostics.mjs --workspace` | holds |
| `0404/native-import-report` | A valid SVG followed by a malformed SVG in one AppKit drop leaves the dirty selection and history intact. The report shows only the classified failure as activity. Exclusion removes it. After Cancel, undo and redo, the reopened FIG exports the same SVG as before the drop. The native request sink stays silent. (Step 45) | `python3 tools/parity/scratch.py run python3 tools/native.py --diagnostics` | holds |
| `0404/web-save-report` | When storage rejects web Save Copy, the recovery draft survives and no copy appears. Only the classified FIG failure appears as activity and exclusion removes it. Cancel preserves the dirty selection and history. After undo and redo, retry clears the draft and the reopened copy exports the triangle. The workspace request sink stays silent. (Step 46) | `python3 tools/parity/scratch.py run node tools/diagnostics.mjs --workspace` | holds |
| `0404/native-save-report` | A refused AppKit FIG save preserves the destination and dirty edit. The report includes only the classified failure as activity. Exclusion and opt-out omit it. Cancel restores focus and preserves the recovery draft and history. After undo and redo, retry clears the draft and the reopened copy exports the original SVG. The native sink stays silent. (Step 47) | `python3 tools/parity/scratch.py run python3 tools/native.py --diagnostics` | holds |
| `0404/web-open-report` | A failed web FIG picker open and report cancellation preserve the active dirty design, selection, history and byte-identical draft. Only classified preparation and document failures appear as activity; exclusion omits them. Undo and redo still work and reloading recovers the unsaved artwork without a saved copy. The workspace request sink stays silent. (Step 48) | `python3 tools/parity/scratch.py run node tools/diagnostics.mjs --workspace --open-report-controls` | holds |
| `0404/native-open-report` | A failed scoped AppKit FIG open and the local report preserve the active dirty design, selection, history and byte-identical draft in a background window. The preview matches the pinned builder with classified activity or no steps. Undo and redo still work, relaunch recovers the unsaved artwork, and the native request sink stays silent. (Step 49) | `python3 tools/parity/scratch.py run python3 tools/native.py --diagnostics` | holds |
| `0404/distribution-surfaces` | Standalone embeds and offline shells respect origin, version and consent boundaries without a Cloud account. (Step 3) | — | unmeasured |

## Implementation

1. Use the standalone frame protocol with files supplied by the host page. Defer hosted share, community and workspace embeds to 0403. Map frame handshake, open, save, export, edits, permission view, local viewer mode, widget and host page lifecycle. Cover service-worker caches and offline updates.
2. Inventory reports, diagnostics, metrics, feedback, campaigns, donations and support surfaces. Distinguish usage consent and baseline ping behavior. Exercise diagnostics and payload contracts through local sinks. Leave hosted endpoints and deployment outside the initial build. Never route development traffic to production collectors.

## Verification

3. Connect a compatible frame and exchange a File. Reject wrong origin, wrong window and invalid payload. Test teardown with an outstanding request, offline reload and cache upgrade. Compare the captured payload field list with consent on and off. Fail on private content leakage.

## Proof

[Step 1: standalone embed port](../evidence/0404.md) verifies the host and
frame protocol with synthetic local files and a document handler double.
This does not mount the frame in the workspace or claim wire compatibility with
OpenPencil's public embed API.

[Offline reload and cache upgrades](../evidence/0404.md#offline-reload-and-cache-upgrades)
covers the root-hosted static editor in headless Chromium and WebKit.
The first visit requires connectivity. The sole editor can take an
update explicitly or automatically when hidden and safe to reload.

[Local widget and host lifecycle](../evidence/0404.md#local-widget-and-host-lifecycle)
uses the pinned public embed package with the published web worker in
headless Chromium and WebKit. The viewer covers local FIG preview and
export.

[Diagnostics and consent inventory](../evidence/0404.md#step-2-diagnostics-and-consent)
checks pinned source modules with a local request sink in headless Chromium
and WebKit. Removing consent or queue guards exposed pre-consent and revoked
events respectively. An environment veto suppresses automatic traffic but
still permits an explicit report. The Exact port has no sharing client.
Contract, web, macOS and test checks passed. Hostless verify remains
incomplete. The capture covers the reference requests only.

[Editable frame](../evidence/0404.md#step-3-editable-frame) extends the
viewer that refused save-enabled opens. Chromium and WebKit edited the
local fixture, switched access during a delayed save, retried a rejected
write and closed with pending work. The reference reader reopened both
saves and the export from each browser. Removing either the host access
check or the unsaved replacement guard failed the probe. Generated
fixtures also check scaled 8K artwork and hit testing after a masked
page round trip. The capture shows the first-page rectangle edit.
Contract, web, macOS and test
passed. Hostless verify still lacks the newDesign provider.

[Update prompt and periodic checks](../evidence/0404.md#step-4-update-prompt-and-periodic-checks)
extends the static shell that registered no timer. Chromium and WebKit
checked on the hour and on return, kept the dirty FIG after Cancel and
a failed save, then reopened the saved rectangle after an offline update.
Another same-origin window delayed activation. A focused coordinate
and a dismissed comment draft each blocked a clean FIG reload.
Exact Contract, web,
macOS and test passed. Hostless verify still reported the unnamed
combobox, occluded control and unknown termination on base and head.

[Background reload](../evidence/0404.md#step-5-background-reload) covers
the hidden editor that stayed on the old version after Commands closed.
Chromium and WebKit reloaded offline once, waited for unsaved edits and
reopened the saved rectangle at X = 24. Removing the dirty check or
ignoring a foreground return failed the replay. Both browsers also kept
the editor open after failed draft cleanup and required Reload before
opening another FIG across an engine switch. The capture shows the
reopened copy. Exact Contract, web, macOS and test passed. Hostless
verification retained the same three findings as Step 4.

[Local diagnostics](../evidence/0404.md#step-6-local-diagnostics) adds
the web preference and connects FIG open and Save Copy write failures
to the pinned recorder. On the previous publication, a malformed FIG
produced zero events. Chromium and WebKit now keep the first event
through disable and reload, then log a failed write after re-enabling.
Both the always-on recorder and a raw error message failed the replay.
The capture shows the enabled setting. Exact Contract, web, macOS and
test passed. Hostless verify retained the Step 5 findings.

[Clear local diagnostics](../evidence/0404.md#step-7-clear-local-diagnostics)
adds the missing confirmation to web General settings. Chromium and WebKit
kept the two events through Cancel and a rejected deletion, then cleared
them on retry. Recording stayed off across reload and on after a second
clear. The saved FIG stayed byte-identical. Removing Clear, resetting the
preference or deleting copies each failed the replay. A delayed write
in another tab restored an event after clearing until the adapter ordered
accepted writes and deletion with Web Locks. The capture shows
the confirmation over Home. Exact Contract, web, macOS and test passed.
Hostless verify retained the Step 6 findings. Native recording remains open.

[Diagnostics retention](../evidence/0404.md#step-8-diagnostics-retention)
adds the missing presets and custom limit to web General settings.
Chromium and WebKit kept timestamps 53–102 through reload after a
failed prune and retry. Reset discarded an uncommitted lower limit
without deleting events after custom commits moved to Enter or Apply.
Skipping pruning or dropping the newest entries
failed the replay. The capture shows the persisted limit of 50.
Exact Contract, web, macOS and test passed. Hostless verify retained
the Step 7 findings.

[Diagnostics count and size](../evidence/0404.md#step-9-diagnostics-count-and-size)
adds the missing summary beside Clear. In Chromium and WebKit pruning
reduced 100 events at 28 KB to 50 at 15 KB. Recording in a second tab
changed the size to 14 KB at the same count. Clearing left the empty
JSON list at 1 KB. Counting UTF-8 bytes or dropping the cross-window
notification failed the replay. The capture shows the pruned log after
reload. Exact Contract, web, macOS and test passed. Hostless verify
retained the Step 8 findings. Native diagnostics remain open.

[Recent local events](../evidence/0404.md#step-10-recent-local-events)
replaces a count-only view with expandable FIG failures. Chromium and
WebKit kept the selected event expanded when a newer entry arrived,
then removed both rows and details on Clear. Reversing the rows or
keeping them on an empty refresh failed the replay. The capture shows
the failed save above the earlier open error. Exact Contract, web,
macOS and test passed. Hostless verify retained the Step 9 findings.
Native diagnostics remain open.

[Older local events](../evidence/0404.md#step-11-older-local-events)
extends the first 20 rows in web settings. Chromium and WebKit paged
through 100 events and showed 20 again after Clear and refill in both
panels. Paging preserves Retry after failed pruning and the error
after failed Clear. Reversed order, missing append, lost expansion and a retained
page limit each failed the replay. The capture shows an expanded open
failure at 40 of 50. Exact Contract, web, macOS and test passed.
Hostless verify retained the Step 10 findings. Native diagnostics
remain open.

[Filter local events](../evidence/0404.md#step-12-filter-local-events)
extends the FIG-only list. Chromium and WebKit paged to 40 of 96,
then showed 20 of 48 problems, 20 of 24 AI warnings and an empty
Renderer result. Skipping either reset, excluding warnings, ignoring
category or narrowing the choices to matches failed the replay. The
capture shows an expanded warning and the full log size. Exact
Contract, web, macOS and test passed. Hostless verify retained the
Step 11 findings. Recording still covers local FIG failures on web.

Step 13, [Long fields and stack traces](../evidence/0404.md#step-13-long-fields-and-stack-traces),
loads details on expansion outside the bounded summary rows. Chromium
previously showed 242 of 585 field characters and dropped the stack.
Chromium and WebKit now reach the end of both fields and a separate
4,000-character stack by keyboard. Truncation, missing stack and
skipped focus each failed the replay. The 390 px capture shows the
focused stack. Exact Contract, web, macOS and test passed. Hostless
verify retained the Step 12 findings. The runtime event was synthetic.

Step 14, [Local runtime errors](../evidence/0404.md#step-14-local-runtime-errors),
replaces seeded-only runtime coverage. Chromium recorded zero of three
distinct faults on the baseline. Chromium and WebKit now show the
scrubbed message and separate stack in a second window. Disabling
recording there prevented inspection and writes across reload. The
capture shows all three rows. Raw messages, omitted stacks, repeated
writes and inspecting errors during opt-out each failed the replay.
Exact Contract, web, macOS and test passed. Hostless verify retained
the Step 13 findings. Native diagnostics remain open.

Step 15, [Local editor preparations](../evidence/0404.md#step-15-local-editor-preparations),
adds the missing outcomes to the web log. Chromium recorded zero on
open before the change. Chromium and WebKit now record the open, page
success and failure, retry, recovery and two cancellations. The capture
shows the expanded open with its 1–5 s bucket. Wrong phases, raw fields,
a shifted duration, late completion, ignored opt-out and a ping each
failed the replay. Exact Contract, web, macOS and test passed. Hostless
verify retained the Step 14 findings. Page navigation superseded a
retry during a simulated font permission wait. Worker phase updates
distinguish unsupported first pages from raster overflow after decode.
Native diagnostics remain open.

Step 16, [Local import and export failures](../evidence/0404.md#step-16-local-import-and-export-failures),
uses the pinned document schema for canvas file drops and inspector
exports. Chromium recorded zero of two failures on the baseline.
Chromium and WebKit now show both, preserve the log during opt-out
and record a failed download after re-enabling. The capture shows
its expanded SVG fields. A raw error name, inspection during opt-out,
recording a cancellation, downloading a late reply and sending a ping
each failed the replay. Exact Contract, web, macOS and test passed.
Hostless verify retained the Step 15 findings. Browser failures after
download handoff and native diagnostics remain unmeasured.

Step 17, [Local chat failures](../evidence/0404.md#step-17-local-chat-failures),
records a streaming turn's transition to failure. Chromium showed the
failed turn with an empty log on the baseline. Chromium and WebKit now
persist only the classification, respect opt-out during a reply and
after reload, and keep the sink silent. The expanded Settings row
shows `AgentTurnError`. Leaking private fields, ignoring opt-out,
counting snapshots, Stop or success, and sending pings each failed
the replay. Exact Contract, web, macOS and test passed.
Hostless verify retained the Step 16 findings. Native diagnostics
remain open.

Step 18, [Stopped and completed chat turns](../evidence/0404.md#step-18-stopped-and-completed-chat-turns),
adds the two missing local AI events. Chromium and WebKit recorded
one Stop and one completion between two failures, as shown in Settings.
The worker supplies no finish reason, so completion records null.
Delayed replies, repeated snapshots and opt-out left the log intact.
The replay rejected wrong outcomes, private fields, duplicate events,
ignored opt-out, misrouted late messages and a ping. Exact Contract,
web, macOS and test passed. Hostless verify retained the Step 17
findings. Live providers and native diagnostics remain unmeasured.

Step 19, [Native diagnostics preference](../evidence/0404.md#step-19-native-diagnostics-preference),
connects the translated Settings toggle to the local AppKit store.
With an isolated store, opt-out and re-enable each survived a new
process. A refused re-enable showed the save error and left the
preference off. The HTTP sink stayed silent. Chromium and WebKit
passed the pinned default and reload comparison and the published
workspace replay. Exact Contract, web, macOS and test passed.
Hostless verify retained the Step 18 findings.

Step 20, [Native FIG failure recording](../evidence/0404.md#step-20-native-fig-failure-recording),
adds a local event for failed engine opens of FIG files. The old
host reported the error without an event. The background replay
now matches the pinned fields, preserves the first event through
opt-out and relaunch, records again after re-enable and adds no
operation error on a failed FigJam open or a successful FIG retry.
The HTTP sink stayed silent.
Both headless browsers and Exact Contract, web, macOS and test
passed. Hostless verify retained the Step 19 findings.

Step 21, [Native diagnostics count and size](../evidence/0404.md#step-21-native-diagnostics-count-and-size),
adds the missing summary below the local diagnostics hint. The
background captures show one retained event after opt-out and two
after re-enable. Empty logs show 1 KB. Counting UTF-8 bytes or Unicode
scalars failed the boundary comparison. The HTTP sink stayed silent.
Both headless browsers and Exact Contract, web, macOS and test passed.
Hostless verify retained the Step 20 findings. The replay uses synthetic
stores and covers one process at a time.

Step 22, [Clear native diagnostics](../evidence/0404.md#step-22-clear-native-diagnostics),
adds the translated confirmation to Step 21's summary. The background
captures show the prompt, two events after refusal and zero after retry.
Cancel and Escape kept the log. Both recording states survived Clear
and relaunch with the synthetic FIG and sibling record intact. Skipping
deletion, hiding refusal or removing the whole store failed the controls.
Both headless browsers and Exact Contract, web, macOS and test passed.
Hostless verify retained the Step 21 findings. The replay covers
synthetic stores and process-local updates.

Step 23, [Native diagnostics retention](../evidence/0404.md#step-23-native-diagnostics-retention),
replaces the fixed 500-event cap with Step 8's presets and custom limits.
The AppKit captures show Retry after refusal and the newest 50 events
after relaunch. Invalid input and a refused preference write preserved
the previous selection and log. Skipping pruning, keeping the oldest
events or restoring the fixed append cap failed the controls. Both
headless browsers and Exact Contract, web, macOS and test passed.
Hostless verify retained the Step 22 findings. Native storage checks
cover a single process at a time with synthetic records.

Step 24, [Recent native diagnostics](../evidence/0404.md#step-24-recent-native-diagnostics),
adds the newest 20 FIG failures to Step 23's summary. AppKit captures
show expanded and collapsed fields. Cancel and refusal kept details
until successful Clear. The controls caught the oldest page, an extra
row, a private name and a private suffix on a UUID. Both headless
browsers and Exact Contract, web, macOS and test passed. Hostless
verify retained the Step 23 findings. The replay uses synthetic stores
and accessibility presses. Native keyboard activation remains unverified.

Step 25, [Older native events](../evidence/0404.md#step-25-older-native-events),
extends Step 24's first page through Show more. AppKit captures
show an expanded save at 40 of 50 and the last page. Focus moved
to rows 21 and 41. Failed pruning kept Retry and failed deletion
kept the error. Clear and immediate refill showed 20 of 21. Controls
caught repeated IDs, hidden fields, a private name and stale paging.
Both headless browsers and Exact Contract, web, macOS and test passed.
Hostless verify retained Step 24's findings. The background replay
uses synthetic stores and accessibility presses in one panel at a time.

Step 26, [Native diagnostics filters](../evidence/0404.md#step-26-native-diagnostics-filters),
replaces an empty mixed log view with the newest 20 matches.
AppKit captures show an expanded AI warning and zero Renderer
problems with the full 96-event summary. Paging kept focus and
Retry. Controls caught stale pages, missing warnings and choices,
hidden details, private data and incorrect deletion. Both headless
browsers and Exact Contract, web, macOS and test passed. Hostless
verify retained Step 25's findings. New event shapes use synthetic
records and the native recorder remains limited to FIG failures.

Step 27, [Long native diagnostic details](../evidence/0404.md#step-27-long-native-diagnostic-details),
restores false and zero and fixes Tab skipping the fields. At 390
points AppKit shows the classified event in two lines. Repeating
only those fields in the witness shows seven full lines at a time.
Page Down, End and Home scroll inside the focus ring. Controls caught
truncation and leaks of messages, stacks and identifiers. Both
headless browsers and Exact Contract, web, macOS and test passed.
Hostless verify retained Step 26's findings. The native replay uses
synthetic stores, scripted keys and one background window.

Step 28, [Native runtime diagnostics](../evidence/0404.md#step-28-native-runtime-diagnostics),
uses Step 14's pinned recorder in each document's private WebKit page.
Only the source, classified name and bounded code cross into AppKit.
The background replay records six events, preserves them through
opt-out and adds six after re-enable. Controls caught extra bridge
fields, repeated writes, disabled inspection and network requests.
Exact Contract, web, macOS and test passed. Hostless verify retained
Step 27's findings. The replay uses synthetic stores in one window.

Step 29, [Native FIG preparation diagnostics](../evidence/0404.md#step-29-native-fig-preparation-diagnostics),
connects the previously discarded phase updates to a local timer.
Background Settings now shows classified outcomes, including the
expanded render failure in the capture. Synthetic opens covered
Recents, the launch queue, three failure phases, teardown before a
late reply and opt-out. Controls caught a shifted time boundary
and private fields.
Exact Contract, web, macOS and test passed. Hostless verify and
governs retained Step 28's findings. Coverage is one background
window with synthetic files and preferences.

Step 30, [Native recovery preparation diagnostics](../evidence/0404.md#step-30-native-recovery-preparation-diagnostics),
starts a timer for each draft supplied as bytes. Settings previously
ignored recovery events. The background replay retained three
failed copies, opened the next draft dirty, cancelled once on
teardown and respected opt-out across launches. Controls caught
private fields, incorrect classifications and duplicate outcomes.
The capture shows recovery history in Settings. Both browsers and
Exact Contract, web, macOS and test passed. Hostless verify and
governs retained Step 29's findings. Coverage is synthetic FIG
drafts in one background window.

Step 31, [Native page-switch preparation diagnostics](../evidence/0404.md#step-31-native-page-switch-preparation-diagnostics),
extends the native timer to Page Up and Page Down. Settings
previously skipped these events. The replay checks the elapsed
bucket, unsupported destination, teardown during a reply and
opt-out across relaunch. The Settings capture shows all four
switches with the failure expanded. Controls exercise malformed fields,
private metadata and duplicate outcomes. Exact Contract, web,
macOS and test passed. Hostless verify and governs retained
Step 30's findings. Coverage is one background window with a
synthetic FIG and local store.

Step 32, [Native font retry preparation diagnostics](../evidence/0404.md#step-32-native-font-retry-preparation-diagnostics),
adds the missing Retry rows to native Settings. A five-second wait
behind an inspector edit counted toward the completion. The capture
shows both failure phases as font-failed, with reading expanded,
and one teardown cancellation. Synthetic stores exercised opt-out
across relaunch. Controls caught a shifted boundary, private fields
and a late duplicate. Exact Contract, web, macOS and test passed.
Hostless verify and governs retained Step 31's findings. Coverage
ends at snapshot application in one background AppKit window.

Step 33, [Native document failure diagnostics](../evidence/0404.md#step-33-native-document-failure-diagnostics),
extends the FIG-only Settings projection to SVG and mixed drops
and inspector SVG exports. The same failures previously left no
local log. The Swift probe rejected invalid combinations and
scrubbed private fields. A review control caught a queued design
being ignored in a mixed drop. The background capture shows the
export fields and five retained failures. Opt-out survived relaunch,
and cancellation, retry and teardown added nothing. Step 16 and
the pinned recorder passed in both browsers. Exact Contract, web,
macOS and test passed. Hostless verify and governs retained Step
32's findings. Coverage uses one window and synthetic destinations.

Step 34, [Native chat failure diagnostics](../evidence/0404.md#step-34-native-chat-failure-diagnostics),
records the streaming-to-failed transition as in Step 17. The
baseline missed the first failure. The Settings capture shows two
classified errors across relaunch. The offline companion exercised
opt-out, Stop, late replies, retry and teardown. Controls caught
private fields, wrong classifications, omitted and duplicate rows.
Both headless browsers passed, as did Exact Contract, web, macOS
and test. Hostless verify and governs retained Step 33's findings.
Coverage uses one background window and synthetic stores.

Step 35, [Native stopped and completed chat turns](../evidence/0404.md#step-35-native-stopped-and-completed-chat-turns),
extends Step 34 to match Step 18. The baseline missed Stop.
The Settings capture shows each new outcome once between two
failures. The offline replay covered opt-out, relaunch, stale
replies and teardown. Controls caught private fields, invalid
classifications, omissions and duplicates. Both headless browsers
and Exact Contract, web, macOS and test passed. Hostless verify
and governs retained Step 34's findings. Coverage uses one
background AppKit window and isolated stores.

Step 36, [Web tool diagnostics](../evidence/0404.md#step-36-web-tool-diagnostics),
times each new move commit in the agent and classifies its outcome
in the worker. The baseline missed all three calls. The Settings
capture shows two successes and a refusal. The replay checks
deduplication and opt-out on isolated stores in both headless
browsers. Exception fixtures exercise the worker classifier directly.
Controls cover wrong levels, duplicates, private arguments and
disabled recording. Exact Contract, web, macOS and test passed.
Hostless verify and governs retained Step 35's findings.

Step 37, [Native tool diagnostics](../evidence/0404.md#step-37-native-tool-diagnostics),
connects AppKit to Step 36's move classifier. The baseline missed
a refused commit. The offline companion now yields a single warning
for that repeated call. The background replay checks nine move
outcomes, opt-out and Settings across relaunch. Controls caught
malformed, duplicated, missing and private fields. Both headless
browsers and Exact Contract, web, macOS and test passed. Hostless
verify and governs reproduced Step 36's findings.

Step 38, [Local web report preview](../evidence/0404.md#step-38-local-web-report-preview),
adds a problem draft to Settings beside the local diagnostics log.
The pinned report builder validates the note and selects the newest
50 events from the opening snapshot. The web adapter keeps only
classified fields and checks that the log still contains each event.
The baseline had no preview. The replay checks inclusion, exclusion,
cancel, reopen, opt-out and cross-window clearing against Step 2's
silent sink. Hostless verify and governs retain Step 37's findings.

Step 39, [Local AppKit report preview](../evidence/0404.md#step-39-local-appkit-report-preview),
connects the same dialog and pinned builder to background AppKit.
Each board keeps its own recent activity and checks retained event
IDs when the preview opens. The replay compares synthetic events
with the JSON, excludes later and other recorders' events, checks
focus and discards drafts across cancellation, clear and relaunch.

Step 40, [Optional web report contact](../evidence/0404.md#step-40-optional-web-report-contact),
compares the local email field with the pinned dialog and builder.
The web replay checks the syntax warning and the 254-character
boundary independently. It clears contact, cancels drafts, clears
the log in another window and reloads with the request sink silent.

Step 41, [Optional AppKit report contact](../evidence/0404.md#step-41-optional-appkit-report-contact),
uses the shared validator and builder in JavaScriptCore. The replay
checks the address before and after toggling activity, clears the
field, cancels drafts and relaunches with the native sink silent.

Step 42, [Web report after a failed SVG export](../evidence/0404.md#step-42-web-report-after-a-failed-svg-export),
compares activity with the pinned report builder. Cancel keeps
the layer selected and the document dirty. Reopening the saved
FIG after reload and exporting again reproduces the retry SVG.

Step 43, [AppKit report after an SVG destination conflict](../evidence/0404.md#step-43-appkit-report-after-an-svg-destination-conflict),
checks report privacy in the edited window. After Cancel the
selection exports to a new URL, the existing destination stays
intact and the saved FIG reproduces the retry SVG on relaunch.

Step 44, [Web report after a failed SVG import](../evidence/0404.md#step-44-web-report-after-a-failed-svg-import),
checks a two-file drop into an edited design. The report omits
private artwork and filenames. Cancel preserves the selection.
Undo removes the prior edit and redo restores it. After reload
the saved FIG exports the original orange triangle.

Step 45, [AppKit report after a failed SVG import](../evidence/0404.md#step-45-appkit-report-after-a-failed-svg-import),
checks the same batch and activity in the edited window. Cancel
preserves the dirty selection. Undo and redo restore the original
layer ID and position. After relaunch the saved FIG reproduces
the SVG exported before the rejected drop.

Step 46, [Web report after a failed FIG save](../evidence/0404.md#step-46-web-report-after-a-failed-fig-save),
checks a full local store after an edit. The recovery draft stays
byte-identical through report cancellation. After undo and redo,
retry writes one copy and removes the draft. The saved triangle
exports after reload.

Step 47, [AppKit report after a refused FIG save](../evidence/0404.md#step-47-appkit-report-after-a-refused-fig-save),
records the failure in the edited window. Cancel preserves the
draft bytes. After undo and redo, retry leaves the conflicting
destination intact and the reopened copy reproduces the SVG.

Step 48, [Web report after a failed FIG open](../evidence/0404.md#step-48-web-report-after-a-failed-fig-open),
checks the malformed picker open beside a dirty design. Both failure
events are classified. Report cancellation preserves the live edit and
its draft; undo and redo still work, and reloading restores the artwork
without a saved copy.

Step 49, [AppKit report after a failed FIG open](../evidence/0404.md#step-49-appkit-report-after-a-failed-fig-open),
checks the scoped equivalent in a background window. The active design
and draft survive both the failed open and report cancellation; a relaunch
recovers the artwork without a saved copy.

Next open step (Step 50) is to check report activity isolation with two
open web designs: distinguish their document operations in the local
preview and verify that switching tabs and cancelling the report leave
both drafts recoverable.
