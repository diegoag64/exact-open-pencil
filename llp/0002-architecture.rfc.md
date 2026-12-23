# LLP 0002: One document engine behind an Exact workspace

**Type:** RFC
**Status:** Proposed
**Related:** LLP 0001, LLP 0003, LLP 0004

## D1. Define the destination

The initial port targets the pinned product’s local editor, file fidelity, automation and optional workflows that run independently of Cloud. The web editor and the macOS, Windows and Linux desktop experiences are release targets. Match the responsive browser experience on touch devices. Separate native iOS and Android binaries are useful extensions, outside the source desktop baseline. Preserve the public library, CLI, local MCP, standalone embedding and agent contracts through shared packages or adapters. Keep their tests and distribution obligations in scope.

Use Exact Contract for the app and Forma for chrome tokens, menus, dialogs, settings, tabs, inspectors and accessible navigation. Rebuild Vue workflows through the source command model. Keep the document model independent of the Exact scene. Graph nodes can be offscreen, hidden, locked, unresolved or present only to preserve file data. Materializing them all as UI elements would couple file fidelity to layout and scrolling.

## D2. Choose the engine by experiment

1. On web, mount a canvas through a local widget. Bundle a pinned subset of the public TypeScript packages with their exact WASM, workers, fonts and dependent resources. Try Core with no Vue first. Move the input orchestration stranded in Vue into a framework-neutral controller. Measure cold start, failure paths, asset resolution and update cost. Never depend on the sibling working tree at runtime.
2. In parallel with that proof, try a macOS widget with a real AppKit input surface and a small retained scene. Measure a linked native library and the path to the same graph and renderer. Test the portable source subset under ibex with actual imports. Native TypeScript support alone says nothing about WebAssembly, browser workers, CanvasKit, DOM or Node package compatibility.
3. Prefer the least divergent implementation that passes the same traces. If only web can execute the existing runtime, evaluate a canvas-only hosted engine on desktop as an explicitly temporary compatibility route. Require local assets, isolation, no general RPC, correct input/IME and a removal test. Keep all shell UI in Exact. Record any such dependency as outstanding native work. If unsupported, pursue shared Rust compiled to native and WASM incrementally, beginning with graph operations and read-only rendering. Reuse the FIG and variable crates where measured. Compare a native Skia binding to Exact drawing paths before committing to either. Keep the TS writer until a replacement passes preservation tests. No dual writable models in one session.
4. Record a decision per host with observed fidelity, package size, CPU/GPU cost, offline viability, security boundary and maintenance cost. A missing native path blocks that target. Continue the web path. Revisit any permanent host-specific exception before claiming parity for the initial scope.

A whole Tauri or Vue app inside Exact would bypass the new interaction model. A Rust rewrite before a comparison harness would trade a working behavioural reference for simultaneous changes to every subsystem. A shape-by-shape Contract prototype is useful as a performance control only.

### Result from 0101

Use a local widget with staged sibling assets for the first web file. Keep input previews and CanvasKit on the view side. Put Taffy and SceneGraph in a worker. Replace the experiment’s per-view worker with document ownership in 0102 and verify undo before sharing a graph. Test full Core, font shaping and distribution without the staging proxy in 0103.

On macOS retain AppKit for input and test a local canvas-only hosted engine first in 0104. The [comparison](../evidence/0101.md) shows working view commands, a graph import refusal and an absent `WebAssembly` global in native TypeScript. Validate actual input routing and engine teardown before choosing between the hosted and native paths. Keep file authority in the shell.

## D3. Own each transition once

| Owner | Durable or transient state | Boundary |
|---|---|---|
| Document session | Graph, archive and resource ownership, lazy pages, transaction log, saved checkpoint, collaboration mapping | Serializes mutations, validates capabilities, emits monotonically versioned change sets |
| View session | Page, camera, hover, draft transform, cursor, text composition, input capture and tile generation | Shares document history across views, isolates per-view interaction |
| Exact shell | Routes, active tab, menu state, inspector drafts, bounded layer rows, dialogs | Issues typed intents and subscribes to projections. Keeps file bodies and pointer samples out of Contract |
| Host services | Scoped files, clipboard, local fonts, OS integrations, network, credentials | Opaque handles with scoped lifetimes, explicit errors and cancellation |
| Automation and peers | External requests and transport state | Same validation and edit pipeline as the UI, with explicit origin and permission |

Proposed wire semantics for the first slice, independent of transport:

```text
Open(handle, generation) -> Ready(doc, incarnation, revision, pageIds)
Attach(doc, view, incarnation) -> Snapshot(revision, selection, visibleRows, capabilities)
Apply(doc, incarnation, requestId, baseRevision, intent) -> Committed(revision, delta) | Refused(reason)
SaveCopy(doc, incarnation, revision, destination) -> Written(revision) | Failed(reason)
Detach(view) / Close(doc, incarnation)
```

Keep identifiers as strings. A command has one terminal result. Deduplicate retries within a session. Reject stale destructive UI edits and resync on revision gaps. Use the collaboration algorithm for concurrent peer updates. Separate revision from the saved history cursor so undo can return to clean. An edit during a save remains dirty. A late reply for a closed incarnation has no effect. Never emit a durable edit for hover, cancelled interaction or presence. Coalesce view samples locally, preserve committed input order and place a finite bound on projection queues. Test gap recovery by dropping one delta.

### Session protocol from 0102

Give the trusted shell one [worker](../engine/worker.mjs) per open document. Send `open` with a document ID, then `attach` with the returned incarnation, a view ID and its host-granted access. Each reply echoes the transport call ID. The attachment token changes on every mount. Use it on `apply`, `sync` and `detach`. Only the owner closes the document. Keep the port private to the shell.

Send the revision visible when the gesture started, a unique request ID per document incarnation and a JSON intent. Retry the same envelope unchanged. A view keeps only its latest draft locally and submits one absolute position on release. On a stale refusal, pull state before requesting another edit. Read-only views may select and navigate. A move-only attachment may also move and reverse its own position steps while they are at the history boundary.

A page change advances the attachment’s `visit` and the session sequence. It leaves the document revision unchanged. Send the displayed `visit` with each request, including gestures started before a page switch. Omitting it means the initial visit (zero). A stale visit fails even after switching back. Use the new page’s snapshot to replace the old rows.

Call `sync` with the last displayed revision and `lastVisit`. Apply [projection updates](../engine/projection.mjs) in sequence order. A null result requires a fresh snapshot. Revisions order committed changes, while sequence numbers also order selection, camera and successful save acknowledgements. A save captures the undo position before I/O. [Evidence](../evidence/0102.md) covers the acknowledgement boundary. The FIG writer and shell integration belong to 0103.

## D4. Make replacement reversible

Keep reference fixtures, public API tests and behaviour traces independent of the selected provider. Run a candidate in read-only comparison mode on copied data. Switch one capability only after its property checks pass. Roll back on divergent output, leaked resources or missed budgets. Avoid engine-specific fields in user files. Record external versions, notices, local patches and a removal criterion for each bridge. The final app must work after deleting the reference checkout.

## D5. Keep Cloud optional

Use the existing document session as the integration point. Ship only local storage for the initial port. Browser workspaces, file handles, local drafts and recovery remain available offline. Leave out Cloud and bucket clients, provisioning, account screens, hosted routes, background sync and server deployment.

| Boundary | Initial behaviour | Future extension in 0403 |
|---|---|---|
| Open and save | Resolve a local handle outside the graph. Keep the document ID distinct from its location. Acknowledge only the revision written. | A provider maps remote IDs, credentials and version conflicts to the same open, save and error flow. |
| Commands and UI | Derive available actions from the active document and registered capabilities. Omit unavailable commands, settings, links and routes. | Register account, workspace, version and sharing actions when their provider exists. |
| Files and libraries | Preserve foreign resource keys, library links and opaque metadata during local edits. Missing remote references must not trigger requests. | Resolve existing references through a catalog adapter. |
| Collaboration | Use the account-free room transport and document comments. Keep the interaction between the transport and graph independent of identity services. | Add a hosted transport, authorization and server-kept comments behind those boundaries. |

Implement these boundaries only as local workflows need them. Avoid empty Cloud services, mock accounts, speculative database schemas and production feature switches. Exercise a second storage implementation with a test double that injects a failed write and late reply. The same editor must handle both without adding provider-specific branches.

OpenPencil’s `tools/checks/cloud-off/src/modules.ts` permits shared room contracts and disabled integration entry points. Apply its intent to Exact’s emitted artifacts. Permit shared protocol definitions only where a local feature consumes them. Keep the client, server, portal and S3 implementation out of the build, including lazy chunks. LLP 0502 tests this boundary.
