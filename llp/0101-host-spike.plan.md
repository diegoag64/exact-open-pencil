# LLP 0101: Prove the Exact widget and engine boundary

**Type:** Plan
**Status:** Complete
**Governs:** `spike/`, `tools/host.py`, `tools/host.mjs`, `evidence/0101.md`
**Source:** `packages/core/src/canvaskit.ts`, `packages/taffy/release.json`, `packages/vue/src/canvas/CanvasSurface.vue`, `packages/core/src/canvas/renderer/pipeline.ts`
**Related:** LLP 0003

## Properties

| Id | Statement | Check | Status |
|---|---|---|---|
| `0101/host-spike` | A web and macOS comparison identifies a viable web drawing loop and records each native limitation. (Step 3) | `python3 tools/host.py` | holds |

## Implementation

1. Create an isolated Exact app and pin resolver. Start from the Shop declaration in the probe. Give a local drawing view document and view IDs, an event for selection and a repeatable zoom command. Use Contract for a toolbar and inspector label. Check error and unmount states.
2. Package a local web worker, the actual CanvasKit and Taffy assets and an offline rectangle scene. In AppKit mount a retained rectangle, test linked resources, and try the same graph operation under native TypeScript. Keep a separate result per dependency. Instrument message sizes, input timestamps and teardown.

## Verification

3. On web drag outside the clip, cancel, drag again, zoom twice at the same point, resize at 1× and 2×, switch tabs 20 times and check listener counts. Run the equivalent macOS experiment and document the first unsupported step with a fallback test. Web must paint, respond, return one commit and release the view. Native completion belongs to 0104.

## Decision tests

Use the shared SDK revision in 0004. Resolve its CLI and sources together and print both the application and SDK revision in the probe output. Keep this experiment separate from the source tree. Use a stable mounted view ID for targeted commands. Keep the selected layer and bounds as an event payload, never send the full graph on pointer move.

| Trial | Acceptance or next branch |
|---|---|
| Static and development web builds | Serve emitted files from a clean output, disconnect external network and verify worker, fonts and both WASM modules load. If URL rewriting fails, test a staged sibling asset with an explicit relative URL. |
| Shared logic | Exercise the same create and update under browser, ordinary Exact TypeScript and a native build. Reduce failures to a module import or missing primitive before choosing a replacement. |
| Input | Replay 100 move samples then up and a separate cancel. Require one committed delta for up, zero for cancel, and zero duplicates after remount. Check overlay button focus and scroll delivery. |
| Resource lifetime | Mount two independent views. Retire one mid-load. No stale event may alter the other view. Record native framework inclusion, startup errors and memory after disposal. |
| Decision | Write the cheapest passing route and its unresolved tests for each host into 0002. If the widget route fails, compare another supported surface against this same test before committing to a renderer rewrite. |

## Proof

[Web and AppKit comparison](../evidence/0101.md) records the passing offline worker path, negative control, native fallback and remaining native tests. The property covers host selection only. Continue with 0102 before using the worker for a real file.
