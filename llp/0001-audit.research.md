# LLP 0001: What has to move

**Type:** Research
**Status:** Reference snapshot
**Source:** OpenPencil 0.19.0-beta.2 at e76454ceba1fbba3806c263e2c212b8e3ec929c7
**Related:** LLP 0002, LLP 0003, LLP 0004, LLP 0005
**Governs:** `tools/fixtures.py`, `tools/reference.mjs`, `evidence/`

## Scope and result

The audit covers the entire source, including deferred capabilities. Use [the map](0000-port.explainer.md) for initial release scope and the local OpenPencil master checkout as the reference. [The canonical revision](https://github.com/open-pencil/open-pencil/tree/e76454ceba1fbba3806c263e2c212b8e3ec929c7) is the source of the fixture downloads. The fork was clean. Its latest change swaps stroke end caps. The roadmap discusses earlier releases and planned work. Prefer shipped code and fixtures when they disagree. Matching this version does not require implementing every missing Figma feature.

The [census](0005-inventory.research.md) covers all 12,015 tracked files, including generated code, tooling and snapshots. There are 29 direct package manifests, a separate demos directory, six Cargo workspace members, 889 Vue files across the tree, 3,159 TypeScript test/spec files and 366 PNGs under snapshot folders. This is a repository-wide inventory and architectural audit with selected execution. It is not a line review of every file or a certification of each feature. [Reference run and limits](../evidence/README.md).

**Recommendation.** Preserve the tested semantics first. Build an Exact web client around the smallest reusable source engine and prove a native path immediately. The hardest coupling is between editing, layout, drawing and file preservation. A toolbar can work long before any of these are trustworthy. Do not quote an effort percentage from file counts. A useful estimate comes after the first cross-host trace exposes the cost of packaging, text and save fidelity.

## Trace the critical paths

Paths below are relative to the source checkout.

### Open and save

`src/app/document/io/` owns the origin and destination. Core's `io/registry.ts` selects a format and `io/formats.ts` requests first-page population. The FIG reader in `packages/core/src/io/formats/fig/read.ts` can use a worker or synchronous session. It indexes source records, keeps archive ownership, loads dependencies and defers other pages. `packages/fig/src/document/` and `instance-overrides/` reconstruct effective occurrences. A visible layer tree is insufficient for a writer.

The exporter in `packages/core/src/io/formats/fig/export/index.ts` can populate pending pages on a clone. It consults checkpoints, unread variables, GUID allocation, internal pages, original resources and schema. `packages/docs/development/document-identity.md` explains why both GUID halves must fit the range 0 through 2³¹ − 1, why sessions 0 and 1 are reserved and why occurrences skip IDs on unloaded pages. Preserve raw data and identity across tabs, undo, collaboration and automation. Inventory source losses separately using the warnings in `packages/docs/development/fig-reader.md` and actual repeated saves. Never assume byte-identical ZIPs.

**Executable finding.** A 550,091-byte gold-preview file yielded 2,369 graph nodes. Adding one top-level rectangle and moving it produced 2,370 on independent readback through the same source adapter. The new ID, geometry and sibling order survived. Full archive comparison, the Exact client and the source UI remain open. [Recorded projection](../evidence/reference.json).

**Baseline discrepancy.** The source passed incremental loading of material3 and nuxtui. A separate gold-preview page rename failed the source test for unchanged compressed schema bytes on two Bun versions. Its writer deliberately extends an older schema. Our measured bytes exactly match that extension. Keep byte equality for the unchanged archive, test decoded preservation for edited files and report this source disagreement separately from port regressions. See [the reproduction](../evidence/README.md#heavy-source-checks-and-one-conflicting-expectation).

### Interact and render

`src/components/EditorCanvas.vue` delegates to the Vue SDK. `packages/vue/src/canvas/useCanvasInput.ts` and `shared/input/` own drag state, capture, pan/zoom, click counts, transforms, snapping, tools and text editing. This is behavioural code to extract or port. Replacing Vue templates alone loses it. `packages/core/src/editor/types.ts` separates shared state and per-view state. The editor enforces read-only, protected library, fixed-layer and move-only restrictions. `history/edit.ts` defines grouping, page ownership and selection restore. `history/atomic-tool.ts` caps directly changed layers at 10,000 for an atomic edit. Compare command refusal and history as well as final pixels.

The graph's `types.ts` defines 24 node kinds including support records such as CODE_COMPONENT. Core lists 20 tools with different board, design and deck shortcuts. The scene graph owns relationships and hit tests. Core orchestrates layout, selection and rendering. Auto layout uses a batched Taffy fork. Text must be prepared with real fonts. A headless estimate can ignore style runs.

`packages/core/src/canvas/renderer/pipeline.ts` separates document, label and overlay passes. Content renders in device-scale tiles. Viewport movement can reuse a coarser level. Navigation, content, preview and font changes invalidate different work. Settlement means exact visible coverage, even while background caches continue. Exports and thumbnails have separate whole-frame paths and saved glyph behaviour. Track disposal explicitly. A native Exact scene, generic SVG renderer or screenshot of the first frame provides no proof of these invariants.

### Port or retain

| Subsystem | Keep where possible | Rebuild or prove |
|---|---|---|
| Graph and Core | TypeScript graph, geometry, undo, constraints, layout orchestration, public tools, serializer and graph test suites | Session and projection boundary, input and preview state, worker lifecycle, host dependencies |
| Rust | `packages/fig/crate` indexes and expands FIG, `packages/scene-graph/crate` resolves variables and bindings. `crates/open-pencil` reexports both. | No complete editable graph, general writer or renderer in those crates. Model generation and the Blitz HTML crate have separate jobs. Compare against TS before expanding native ownership. |
| Graphics | Release manifests in `packages/canvaskit` and `packages/taffy` pin fork artifacts and checksums. Keep the matching PDF, layout, text and shader behavior. | WASM packaging, fonts, P3 display and blending, vector topology, caches, offscreen rendering and native parity. Test a minimal import before porting 219 tracked files under Core canvas. |
| UI | Theme semantics, 12 locales, shortcut predicates, panel states, test drivers and stories | Exact Contract and Forma views, inspector editors, virtualized tree, menus, focus, touch, accessibility and platform styling. The Vue SDK also has public consumers. Preserve compatibility independently of the new UI. |
| Platform | Document and settings policies, preferences, recovery semantics and launch conventions | Replace Vite/Tauri glue, browser storage and OS-specific code with scoped services. Cover deep links, file watchers, credentials, app bridge, fonts, clipboard, windows, updater and install channels. |
| Connected | Yjs codec and room protocol, deferred Cloud contracts and server, external API schemas, CLI, MCP, embed and companion clients | Active document routing, transport, local discovery, grants, process control, streaming, storage conflicts, voice and offline restoration. Keep existing consumers as independent compatibility tests. |
| Tooling | Imported fixtures, test intentions, release checks, public docs and skill behaviour | Replace Vue/Tauri-specific checks with equivalents. Keep build-only utilities, test helpers, site and brand inputs out of the runtime dependency graph. |

### Formats and external behaviour

[The adapter inventory](../evidence/reference.json) was read from `BUILTIN_IO_FORMATS`. Keep each flag and test unsupported directions.

| Adapter group | Actual contract |
|---|---|
| fig, drawio | Read, write and export document/page/selection/node. FIG covers design, JAM board and DECK slides. draw.io recognizes embedded PNG/SVG names. |
| pen, sketch, mermaid | Read only through this registry. Pixso's package has its own archive reader/writer outside the registry. |
| design-md, md | Read and export selection/node. Match DESIGN.md before the general Markdown handler. |
| spec, lottie, dotlottie, jsx | Selection/node export. Test import or placement through other entry points separately. |
| png, jpg, webp, svg, pdf, pptx, tailwind-jsx, html | Export all four scopes, with format-specific validation. A multi-page selection is invalid. |
| Outside the registry | HTML capture, file drops, paste, token exchange, design JSX authoring, Vue/React/HTML generation, spec bundles, prototype play, embeds and public APIs need independent coverage. |

`packages/collab/src/graph-sync.ts` integrates Yjs, held-back file loads, order keys and image references. `packages/collab/src/automation/` also defines messages shared by MCP and room tools. `packages/cli/src/app/` includes app-only operations. A headless CLI smoke test cannot prove live undo or focus targeting. `src/router.ts` keeps a workspace across editor routes and has separate optional embed routes. Preserve that separation for untrusted origins. Cloud includes more than sync, including identity, sharing, versions, quota, services, billing and administration.

## Distribution inputs

Inspect the source `LICENSE`, `REUSE.toml`, `LICENSES/`, `packages/cloud/NOTICE` and each dependency's notices before transferring code or assets. The main tree declares MIT. Cloud and listed portal paths have Apache-2.0 overrides, with MIT exceptions for contracts, clients and corresponding tests. Mermaid upstream files retain separate attribution. Inventory fonts, snapshots, third-party kits, fork binaries and brand assets independently. Keep private credentials, update keys, service destinations and telemetry configuration out of copied defaults. This audit copied no source app or binary fixture into the port.
