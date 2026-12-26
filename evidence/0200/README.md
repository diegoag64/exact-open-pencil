# LLP 0200 · Archive preservation

Run `python3 tools/archive.py --fetch` after [reference preparation](../../tools/parity/README.md). Omit `--fetch` once all six [pinned fixtures](../../tools/archive/fixtures.json) are hydrated. The check runs a fresh Bun process per file and uses a disposable engine copy. Allow substantial memory for nuxtui. A development run reached about 12 GiB resident while retaining several graphs and wire snapshots for comparison. This is a test cost, not a measurement of the editor.

## Result

[Fixture observations](fixtures.json) cover OpenPencil `e76454ceba1fbba3806c263e2c212b8e3ec929c7` over port commit `213b6cb` on macOS 27.2 arm64, Bun 1.5.0, Exact `157af20c08833b8efd1b3dde1fe82d6dff16691c`. The entry point is [openArchive](../../engine/archive.mjs), shared by the browser worker and the temporary macOS engine.

| Fixture | Visible pages | Pending through rename | Archive records | Images |
|---|---:|---:|---:|---:|
| circle-text | 1 | 0 | 8 | 0 |
| gold-preview | 1 | 0 | 3,519 | 3 |
| material3 | 33 | 32 | 87,237 | 89 |
| nuxtui | 120 | 119 | 315,274 | 746 |
| slots | 2 | 1 | 75 | 0 |
| variable-override-precedence | 2 | 1 | 206 | 0 |

- Both no-op generations matched the original bytes. The adapter retains Core's graph and its archive journal. Core indexes every record, resolves the first page's dependencies and recovers subsequent pages from the same session or worker checkpoint. No second writable model is involved.
- Each of two successive first-page renames changed only the named record. The [comparator](../../tools/archive/check.mjs) checks its decoded fields, all record IDs in order, every other record's bytes, all 20,453 blob payloads and image names and SHA-256 digests. It compares the other message fields and container version too. After the first edit a reopen and unedited save remained byte-identical. On multi-page files the test then loads page two on both graphs, compares its child order and all materialized IDs, parent IDs and types. It checks the other unopened pages on the wire.
- On a fresh material3 session the comparator also saves after renaming, loading pages two and three, then again after loading all 33. Before the fix the final save changed 12 unrelated component records, starting with `50656:8964`. Core marks every newly loaded layer after an edit as lacking an original baseline. Its writer then rewrites kept components on the internal page in full. The adapter treats those imported component and component set roots as their own original state. The check runs before and after writing because Core can load more pages during a component save. If the writer loaded additional affected records, the adapter discards the draft and serializes again. This can add an extra serialization for component edits. A separate generated test edits a component label before loading its instance and checks the label after load. It renames the instance, saves twice and reopens to check both edits.
- A second material3 session loads pages two through six and renames child `54616:25482`. Saving must load more pages, retain the new name and preserve the raw records of the surviving kept roots, including `50771:11372` and `51525:5141`. Core can prune unused components. The earlier adapter failed at `50771:11372` because the implicit loads bypassed its page-load hook.
- In the same case, the prior adapter also rewrote six live Navigation instances (`51593:5744`–`5746` and `51593:5750`–`5752`), dropping prototype interactions and overrides. The check requires all six records to survive, compares every surviving record other than the rename byte for byte, checks the renamed record’s other fields and repeats the save. It permits Core’s pruning of unused internal components.
- A loaded instance may already reflect an edit to its component. For affected instances loaded after edits, the adapter follows nested component uses to the owning records and reads their original subtrees from a temporary reader. It supplies these snapshots to Core’s field comparison and releases the reader. This costs another archive read and additional memory on that path. The live graph keeps the edits. The adapter refuses a save if it cannot recover an affected original instance.
- The [generated document](../../tools/archive/controls.mjs) carries a new schema field on both edited and retained records. Its scoped export excludes the second page. An injected failure on the second layer creation rolls back the page and a retry succeeds. A duplicate library repair opens dirty, remains dirty on a failed save and reopens without further repair after a successful write.
- A truncated ZIP, a central directory shortened by flipping the byte nine from the end, a second Zstandard frame appended to a valid message, a 1 MiB expansion budget on gold-preview and a cancelled open all failed while the prior session could still save. A cancelled page load remained pending. Changing one retained record byte or one schema field number caused the corresponding comparator to fail.

## Schema and preview policy

The [original source discrepancy](../README.md#heavy-source-checks-and-one-conflicting-expectation) reproduced at `packages/core/tests/io/formats/fig/roundtrip/exhaustive.test.ts:185`. The heavy selector had 18 gold-preview passes, that one failure and eight incremental passes. After a rename gold-preview's compressed schema grew from 25,036 to 32,060 bytes. The output must equal `figWriteSchema(original).deflated`. The check independently decodes each schema and compares every original definition at its index and every original field in order, including numbers and types. The second rename must keep the widened bytes stable.

The pinned adapter uses its default headless preview policy. An edit updates `exported_at`, thumbnail dimensions and render coordinates in meta.json and emits the known 70-byte transparent PNG. The check asserts its digest and 1 × 1 metadata. Original previews survive no-ops. When the thumbnail subject’s background changes, the adapter also merges the generated color channels. On circle-text the test changes the page to red, checks the saved preview color and file name, and reopens the page to check its paint. Before the fix the preview stayed gray. The comparator checks the remaining JSON values across both renames, including circle-text’s file name. The generated case adds a developer link and unknown keys at three levels. This covers JSON values representable in JavaScript. It does not establish original JSON formatting, custom ZIP member retention, preview rendering or arbitrary edit fidelity.

## Additional checks and boundaries

Run the following in the prepared source with the pinned Bun on PATH.

```sh
bun test packages/fig/tests/archive/kiwi-schema.test.ts packages/fig/tests/document/{retained-records,layer-ids}.test.ts packages/core/tests/io/formats/fig/{session,roundtrip,import/duplicate-resources.test.ts,compression.test.ts,plugin-data.test.ts,thumbnail-page.test.ts,export} --timeout 120000
bun tools/dev/unit-tests/src/run.ts core --heavy-only -- --timeout 180000 -t 'roundtrip: gold-preview|incremental heavy fixture'
```

The first command passed 643 checks with 27 skips. It covers the pinned implementation's occurrence and reserved IDs, nested overrides, variable and library references, unsupported effects, plugin data, video and shader paints, compression, thumbnails, worker failure and reader checkpoint recovery. The six real files have no video clips. Recovery here concerns Core's population worker. Restarting a lost application process with unsaved edits is outside this check.

At the port root, `python3 tools/native.py` passed the signed exchange, ten shared checkpoints and 19 Chromium stages, including truncated and inconsistent ZIP replacements that left the current document intact. `python3 tools/session.py` passed ten scenarios in Bun and Chromium plus worker transport. The six-file run is headless. The UI still has the first-frame and rectangle limits of 0103. Exact passed Contract, web and macOS checks and startup. Its hostless verify still lacks the file chooser. The separate parity replay matched two cases, skipped three and remains blocked on the small-caps LFS pointer.

The local admission policy caps input and cumulative declared ZIP plus Kiwi expansion at 384 MiB with an 8 MiB schema ceiling. This admits the largest pinned fixture. It counts streamed raw deflate output for Kiwi and requires exactly one sized Zstandard frame per compressed data chunk. The adapter uses internal APIs from the pinned dependencies. Recheck the Fig directory completeness helper and Core’s change journal, record ownership and archive baseline on upgrades. Remove these accesses when public APIs enforce complete directories and preserve kept components and instance overrides through lazy loads. This is an early rejection rule. It does not cap graph memory or guarantee hostile input isolation. Cancellation is checked before synchronous population. No claim of interrupting it mid-call is made.

## Edits on pages loaded after the first edit

On 282d1e4b, editing any layer on such a page replaced its whole record. The control in `tools/archive/controls.mjs` adds an unknown field to every record, edits page one, loads page two and then edits it. A label, a resized layer, a moved layer and an instance lost the field (.parity/late-before.log). Nothing was lost when page two loaded first.

The adapter now reads the original layers again for every record on those pages that an edit rewrites, as it already did for instances of edited components. Core also rewrites layers nobody edited, such as a sibling that needs a new position or the variants of an edited set. The adapter finds those in the first draft and serializes again. The control saves twice with another edit between saves, then checks the reopened values, the parent, the new order, the deletion, the instance text and the partial link.

slots.fig has instances whose slot content is stored on the internal canvas. The check edits page one and compares the saved records with page two loaded before and after that edit. It covers moves, deletion, Undo and a component set. Saving after deleting the component 14:23 used to fail on 282d1e4b with "Missing original FIG instance 14:88". A one-off sweep ran three save, delete and Undo sequences on each of the 17 top layers of page two. On 282d1e4b 34 of 51 matched and 3 could not save. All 51 match now (.parity/late-slots.log). `python3 tools/archive.py` passed it and all six fixtures (.parity/late-archive.log). `python3 tools/session.py` passed 60 checks (.parity/late-session.log).

On material3.fig, page one was renamed, page four loaded and six of its layers set to half opacity. Before, an instance also changed 15 other fields, among them corner radii, padding, component properties and plugin data. Now `opacity` is the only field that differs on each of the six (.parity/late-material3.log). The first save took 8.4 s against 7.4 s because it reads the file again. The second took 0.7 s in both. This was one Bun run of each on macOS arm64. No native host or Figma import ran.

If an original layer cannot be found, Core still saves its whole record. A shader effect also makes Core write whole records. That path is separate.
