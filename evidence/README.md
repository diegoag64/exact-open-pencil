# Reproduce the audit

The package build used arm64 macOS 27.2 and Bun 1.4.5. The reference script and selected tests ran on that build with both Bun 1.4.5 and the requested 1.5.0. Repeat the build itself under 1.5.0 before release. Rust's toolchain file selects 1.98.1. Use a clean Git checkout at the revision in LLP 0001.

## Reference build

```sh
port=$PWD
temp=$(mktemp -d)
python3 tools/fixtures.py ../open-pencil --export "$temp/source" --fetch
```

The default check without flags reads the checkout. Export creates a new directory from Git, copies verified local objects and optionally fetches missing blobs from the canonical GitHub media endpoint. Every object must match its committed length and SHA-256. This does not write to OpenPencil. Without Git LFS the local checkout held 13 pointers. The export verified six FIGs and six fonts. `tests/fixtures/fonts/SmallCapsTest.ttf` returned HTTP 404 from both the canonical repo and the fork at the reference revision. The check correctly exits nonzero. Both endpoints subsequently returned the exact 1,104-byte object with SHA-256 `3c9520ac601adc16852aae5d4e4cfee3d073862b9a56498ca83935a73f6f492c`. Repair an existing parity export with `python3 tools/fixtures.py ../open-pencil --repair .parity/source --fetch --only tests/fixtures/fonts/SmallCapsTest.ttf`. See [the browser measurements](0206.md#small-cap-ink-bounds).

```sh
cd "$temp/source"
bun install --ignore-scripts --frozen-lockfile
bun run build:packages
bun -e "$(cat "$port/tools/reference.mjs")" > "$temp/reference.json"
diff -u "$port/evidence/reference.json" "$temp/reference.json"
bun test packages/scene-graph/tests/basic/ packages/scene-graph/tests/undo/ \
  packages/core/tests/editor/history/ packages/fig/tests/document/ \
  packages/core/tests/io/formats/fig/roundtrip/ packages/core/tests/io/export-formats.test.ts \
  packages/core/tests/layout/grid-layout.test.ts packages/core/tests/canvas/arrow-heads-draw.test.ts
cd "$port"
```

The audit built in a separate archive of the same revision and copied in the verified fixtures before testing. The package build fetched the pinned CanvasKit and Taffy artifacts and built the HTML engine. Tests before package build failed in the font preload resolving Core. After build, 148 files produced 949 passes and zero failures. Bun 1.5.0 reported 24 skips and 1.4.5 reported 25. This is a selected source smoke test. For heavy cases use the isolated source runner, e.g. `bun tools/dev/unit-tests/src/run.ts core --heavy-only -- --timeout 180000` in the export. Browser, native, full heavy, service and live provider suites were outside this run.

The reference script exercises Core's FIG adapter and graph directly in memory. Its output fixes a single new session, the page and sibling order, geometry after a write/read, node counts and registry flags. It does not exercise undo, pointer input, rendering or compare all untouched fields. Keep those independent in the port.

## Heavy source checks and one conflicting expectation

Run these in the built export. The filtered heavy runner exits nonzero. Unmatched isolated batches may print zero-match messages.

```sh
bun tools/dev/unit-tests/src/run.ts core --heavy-only -- --timeout 180000 -t 'roundtrip: gold-preview|incremental heavy fixture'
bun test packages/fig/tests/archive/kiwi-schema.test.ts
```

On both runtimes, all 8 incremental page tests on material3 and nuxtui passed. The gold-preview group had 18 passes and one failure at `packages/core/tests/io/formats/fig/roundtrip/exhaustive.test.ts:185`. After a page rename that test expects compressed schema equality. The earlier unedited byte checks pass. A focused page rename using Core confirmed the new title and a change from 25,036 to 32,060 schema bytes. The output matches `figWriteSchema(original).deflated` exactly. A second widening returns the same bytes. Both schema unit tests passed on 1.5.0.

The source writer explicitly widens older schemas in `packages/fig/src/archive/kiwi-schema.ts`. This explains the mismatch. Keep the failing assertion visible as a reference discrepancy and check preservation of earlier field numbers and unknown records independently. This evidence says nothing about the behavior of an Exact writer.

## SDK

`sh tools/probe.sh` uses Exact's own Shop widget. The five target checks and four module inspections pass. The static site contains its JavaScript provider. Two unsupported inspection targets and the binary clipboard import produce the expected diagnostics. See LLP 0004 for their different meanings. No native app was compiled or launched.
