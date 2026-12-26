# Replay the OpenPencil baseline

Run from the port root. Use Python 3.9+, Git, tar, Rust with the source toolchain and Bun 1.5.0. Set `BUN` to its executable or use PATH. On Apple silicon this optional local install avoids changing the system Bun and is detected automatically.

```sh
npm install --prefix .parity/runtime --ignore-scripts --no-audit --no-fund @oven/bun-darwin-aarch64@1.5.0
```

```sh
python3 tools/parity/run.py prepare
python3 tools/parity/run.py verify
python3 -m unittest discover -s tools/parity -v
```

Prepare exports the pinned sibling checkout into ignored `.parity/source`, verifies the required FIG and builds Core with the frozen lockfile. It needs network access for missing assets and dependencies. Every preparation checks required fixtures before building. After an interrupted fixture download, rerun `prepare`. It repairs missing files, pointers or bad digests in a recognized export from the pinned revision. Failed downloads leave a pending marker until the requested fixtures validate. A healthy export needs no download for those fixtures. For a clean rebuild move that directory aside. Keep it disposable. The revision marker records provenance, and the ledger pins individual inputs. The marker cannot detect arbitrary edits to the exported source.

Verify runs each replay in two fresh processes and compares both to [the reviewed baseline](../../evidence/parity.json). It also checks the earlier audit projection and runs five negative controls. A failed comparison, missing required input or zero executed cases exits nonzero. Browser and unit selectors in the ledger are for later adapters. A missing fixture for those selectors is reported separately and fails an explicit selection. No Exact editor is required.

## Inspect a capture

```sh
python3 tools/parity/run.py capture .parity/example
python3 tools/parity/run.py compare .parity/example
python3 tools/parity/run.py verify --case file.edit-copy
python3 tools/parity/run.py backlog > .parity/backlog.json
```

Capture requires a new directory. Compare reads raw files by case ID and ignores the generated summary. Each capture requires its own `provenance.json`. Older captures without this file must be recaptured in a new directory. A missing file is blocked and a stale one fails even when the rendered output is unchanged. It never updates expected results. Use `--case` on both commands for a subset. Review changed scenarios, source, fixture digests and results before explicitly replacing a baseline.

## Adapter contract

[The schema](schema.py) defines the ordered JSON operations under `cases/`. Open uses the pinned fixture and seeded session. Rectangle color uses normalized RGBA. Coordinates are integral document units. The viewport describes the cropped layer export in pixels at the given scale. FIG export reopens the copy before subsequent snapshots. Each adapter writes the following under its case ID.

- `provenance.json` records the case ID, SHA-256 of the exact scenario bytes passed to the adapter, source revision, Bun version, fixture path and SHA-256. Comparison checks the receipt against the current scenario, ledger and reviewed baseline.
- `graph.json` contains named snapshots, imported and generated IDs, ordered children, layer geometry, counts and schema length. Comparison is exact for these integer cases.
- `layer.rgba`, when requested, contains tightly packed row-major unpremultiplied sRGB pixels. Check dimensions and compare the full byte digest. This covers a headless node export only.
- `copy.fig` is a real ZIP archive. Compare every member by name and SHA-256 of uncompressed bytes. Ignore ZIP ordering, compression and envelope timestamps. The volatile content field list is empty. A byte difference flags review. Decoded field-level equivalence across different writers belongs to 0200.

The ledger's source SHA applies to every row. Resolve fixture digests by path in its sha256 map. Target and result describe future Exact checks. A passing reference leaves them unmeasured. Backlog prints the pinned test files with no selector yet, including deferred work. A selected file may still have uncovered tests.

## Disposable checks

On macOS or Linux, run checks from the port root.

```sh
python3 tools/parity/scratch.py run python3 tools/session.py
python3 tools/parity/scratch.py run python3 tools/file.py --paint
python3 tools/parity/scratch.py clean
du -sh .parity
```

Each command runs in a fresh copy of the working files, including
uncommitted edits. Its build outputs and captures disappear on exit,
including failure. To keep a small proof, copy it out inside the command
using `PORT_ROOT`, or redirect the command's output from the parent shell.
Run preparation in the port root first. The copy links to the shared
`.parity/source` and `.parity/runtime`. Treat those as shared inputs.
Use the root for Git operations and explicit deliverables.

Each run first removes abandoned marked runs under `.parity/scratch`.
The same sweep is available as `clean` after review or interruption.
A lock protects active runs. The sweep leaves unmarked folders,
old captures and named exports outside its workspace alone.
