# LLP 0004: Exact host feasibility and potential upstream work

**Type:** Research
**Status:** Baseline at 157af20c08
**Governs:** `tools/probe.sh`
**Related:** LLP 0002, LLP 0101, LLP 0500

## Properties

| Id | Statement | Check | Status |
|---|---|---|---|
| `0004/widget-admission` | Five target checks and four inspections succeed, web includes the Shop provider and the three known refusals reproduce (Evidence boundary). | `sh tools/probe.sh` | holds |

## Evidence boundary

The new repo had no pin. The installed release CLI and five sibling projects use [157af20c08833b8efd1b3dde1fe82d6dff16691c](https://github.com/expo/exact/tree/157af20c08833b8efd1b3dde1fe82d6dff16691c). The separate source checkout was at 1ffdb6d584. Use the SDK store for reproduction. Canonical [expo/exact main](https://github.com/expo/exact/tree/f9f494787d618526b6bb7430928fe50a4ef684fd) was 190 commits ahead at comparison. Only the pin ran. HEAD findings below are source inspection in a disposable Git repo. Recheck before reporting.

Run `sh tools/probe.sh` on macOS. It checks one declared view with a string prop and event. Results cover admission and static packaging. Drawing, native builds, command delivery, pointer capture, input methods and throughput remain unmeasured. SDK paths below refer to the pin.

## Decisions by workflow

| Workflow and verdict | Evidence | Smallest next test and action |
|---|---|---|
| Web and Apple canvas mount · local integration path | `modules/AUTHORING.md` Build a widget, `apps/shop/modules/item-entry/`. Web, macOS and iOS pass check and inspect. A static web build included the roster. Apple providers can package frameworks and bundles. | Mount a canvas and NSView, drive one command twice, emit a selection, resize and destroy twice. Compare event order and live resources. Use a view command for repeated actions. |
| Native engine reuse · unverified | `docs/site/pages/typescript.md` distinguishes ibex from browser modules. Core depends on WASM, worker URLs, graphics and font services. `apps/vector-swarm/app.contract` demonstrates surface messaging for a game. [Exact design 1233](https://github.com/expo/exact/blob/157af20c08833b8efd1b3dde1fe82d6dff16691c/llp/1233-text-2d-gpu-and-game-graphics-architecture.research.md) distinguishes shipping paths from deferred painters. | Compile a graph operation and separately load each WASM dependency. Benchmark a local widget against a retained drawing prototype on the same trace. Report a missing capability only after testing a supported alternative. |
| Large files and clipboard · local integration first | Lowering a lone `use writePng from "@exact/clipboard"` fails with `contract-module-bytes`. `modules/PACKAGES.md` documents this and web-only Contract readText/writeHtml. Sanitized HTML can lose embedded design data. | Keep bytes in the provider. Try app.ts where supported and scoped OS pasteboard/file providers. Paste a FIG selection with images in both directions. Stream the 85,671,218-byte nuxtui fixture with cancellation. A refused import alone is expected. |
| Linux · inspection limitation, runtime unverified | `exact check linux` passes, `exact module inspect linux` exits 2. The four-host switch in `cli/src/ops/module.rs` persists at HEAD. `modules/schema/src/codegen/linux.rs`, `host/linux/src/providers/tests.rs` and Shop implement GTK views. `host/linux/api/src/providers.rs` restricts live streams. | Build the linked GTK provider on Linux x86-64. Return selection via view events and test repeated commands. Investigate inspection support separately from any runtime failure. |
| Windows · confirmed restriction on proposed widget route | `exact check windows` is unsupported and inspect exits 2. The preview rejects plans with modules in [the pin](https://github.com/expo/exact/blob/157af20c08833b8efd1b3dde1fe82d6dff16691c/host/windows/src/lib.rs#L674) and [HEAD](https://github.com/expo/exact/blob/f9f494787d618526b6bb7430928fe50a4ef684fd/host/windows/src/lib.rs#L700). An unsupported node may fail earlier. | On Windows compare plain Hello and a one-view app via `contract build app.contract --target windows -o app.plan` and `exact-windows app.plan`. Locate the first refusal. Check for a supported alternative with input, focus and rendering. Keep this desktop lane open until it works. |
| Android · packaging constraint if a native engine is used | Check and inspect pass for the ordinary widget. `android/tool/src/native_views/libraries.rs` and its tests reject AAR native shared objects including `jni/arm64-v8a/librender.so`. The restriction persists in HEAD. | For optional native mobile work compare minimal Kotlin-only and native-backed views in a real build. Check permitted linking routes before requesting shared library support. This does not gate mobile web. |
| Desktop app services · unverified as a set | [Exact design 1253.001](https://github.com/expo/exact/blob/157af20c08833b8efd1b3dde1fe82d6dff16691c/llp/1253.001-macos-appkit-admission-menus-and-multiwindow-ownership.rfc.md) and `host/macos/swift/` cover menus, shortcut focus and windows. `modules/AUTHORING.md` covers private storage. Private storage alone cannot prove user-selected file replacement, watcher or recovery semantics. | Exercise a focused text field, dirty tab close, external overwrite, relaunch with revoked access and two presenter windows. Try app-owned providers before escalating. |
| Text, color and collaboration · unverified | Shaping a field differs from editing rotated attributed runs. Wide-gamut surfaces, socket backpressure, voice permissions and long-lived workers depend on the engine and host selected. | Test a P3 blend and PNG readback, Korean composition at 200% zoom, two peers reconnecting under queued edits and device permission denial as independent probes. |

## Follow-up from 0101

The [host experiment](../evidence/0101.md) supersedes the Shop-only limits above for web and macOS. Staging explicit browser assets is a local workaround. Native TypeScript rejects nanoevents dynamic indexing. It constructs the typed array but lacks the `WebAssembly` global, so the module constructor is unreachable. Neither finding proves a regression. Retest both on an updated pin before considering an upstream request.

## Follow-up from 0104

The [packaged exchange](../evidence/0104/README.md) runs the existing engine in local WebKit with AppKit input and drawing. Its private resource scheme must return status 200 for Taffy. Packaging assets through the Apple module works. The earlier WebAssembly refusal in native TypeScript remains a separate limitation. Keep the hosted engine temporary until a native implementation matches file and render output. Test physical input, panel grants, foreground menu routing, cancellation during load and WebKit process loss before desktop qualification. No new upstream report follows from this experiment.

## Upstream triage

No finding yet meets the bar for a new report. Windows has the clearest product impact. A temporary web build can preserve access for Windows users while desktop parity remains open. The Linux CLI result alone cannot establish a missing view API.

Issue and PR searches included Windows native modules and views, clipboard readHtml and Android native shared objects. [7096](https://github.com/expo/exact/issues/7096) concerns global capture, [7933](https://github.com/expo/exact/issues/7933) minimum API and shrinking rules, [6687](https://github.com/expo/exact/issues/6687) a broader migration and [3640](https://github.com/expo/exact/issues/3640) an earlier storage API. None establishes the result of the widget experiment. Do not apply the old file limit to the new provider without measuring it.

For a blocked plan record the affected user action, smallest public sample, SDK and CLI revisions, host, build mode, command, expected and observed outcome, workaround cost and which parity row is affected. Repeat on current canonical main. Search open and closed issues and PRs again by symptom, API and diagnostic, check fixes and reproduce after upgrading in isolation. Classify local, upgrade, tracked, new or unverified. Keep a failing regression test and a removal condition for each workaround. Publish only with authorization.
