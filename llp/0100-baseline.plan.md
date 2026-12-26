# LLP 0100: Freeze the reference and build the parity runner

**Type:** Plan
**Status:** Complete
**Governs:** `tools/parity/`, `cases/`, `evidence/parity.json`, `tools/fixtures.py`, `.gitignore`
**Source:** `tools/dev/unit-tests/src/shards.ts`, `tests/AGENTS.md`, `packages/core/src/io/formats.ts`, `packages/docs/development/testing.md`, `tests/fixtures/figma-oracles`
**Related:** LLP 0003

## Properties

| Id | Statement | Check | Status |
|---|---|---|---|
| `0100/baseline` | Repeat runs agree and deliberate graph, pixel and file mismatches fail independently. (Step 3) | `python3 tools/parity/run.py verify && python3 -m unittest discover -s tools/parity -v` | holds |

## Implementation

1. Build a reference adapter around the measured rectangle trace. Pin the source, Bun, assets and font digests. Separate missing fixtures from failures. Start a machine-readable ledger with one row per selected test and a backlog of unmapped test files.
2. Add a replay format for open, action, viewport, snapshot and export. Write JSON, RGBA and archive comparators. Resolve generated IDs by seeded creation, preserve imported GUIDs and keep an explicit list of volatile fields.

## Verification

3. Replay twice in fresh processes. Require identical projections. Move x by one, reorder one child, change one color patch and drop an opaque record in four copies. Each must fail the right comparator. A pointer in place of a font must be reported before rendering.

4. Write the replay inputs alongside each capture. Reject missing or mismatched provenance before comparing outputs. Recheck the required fixture hashes on every preparation and repair partial exports before building. Only mark an export ready after its selected fixtures validate.

## First deliverables

Put the runner and schemas under `tools/parity/`, portable scenarios under `cases/` and compact verified outcomes under `evidence/`. Put archives, traces and bulky diffs in ignored working storage. The runner needs separate capture and compare modes. Comparison must never update its expected inputs.

| Seed ID | Reference | First assertion |
|---|---|---|
| file.edit-copy | `tools/reference.mjs` in this repo | Replay produces the exact saved layer projection in the independent reader |
| file.schema-rename | `packages/core/tests/io/formats/fig/roundtrip/exhaustive.test.ts` | Preserve 0001’s observed discrepancy separately from semantic checks |
| pointer.cancel | `tests/e2e/canvas/gesture-cancel.spec.ts` | Cancelling a drag restores geometry and adds zero undo entries |
| history.interleave | `packages/core/tests/editor/history/interleaving.test.ts` | Each step reverts only its own writer |
| paint.end-caps | `tests/e2e/canvas/arrow-caps-visual.spec.ts` | Same cap, direction and pixels at each endpoint |

Start with a single command that returns nonzero for a missing reference, empty selection or unexpected difference. Print executed, skipped, mismatched and blocked counts. Establish the harness with available fixtures. Missing small caps blocks that specific typography result only.

## Proof

Follow [the setup and replay instructions](../tools/parity/README.md). On arm64 macOS 27.2 with Bun 1.5.0 and the pinned source from 0001, both [file cases](../evidence/parity.json) matched in two fresh processes each. The rectangle reopened as 4242:1 at (48,12) with 2,370 nodes. The rename retained the observed 25,036 to 32,060 byte schema change. The prior source assertion remains a discrepancy.

All five controls detected their intended differences. The archive control removes a synthetic opaque ZIP member. The font control rejects an LFS pointer before drawing. Five regression tests cover missing inputs, empty selection, read-only comparison, refusal to overwrite, mismatch exits, stale capture provenance and recovery from missing, corrupt or partially downloaded fixtures. The retry test simulates an offline response followed by verified FIG bytes.

The [ledger](../tools/parity/ledger.json) has six entries. Verify executed two replays with zero mismatches or failures. Pointer cancellation, interleaved undo and browser end caps remain skipped by this runner. Small caps remains blocked by the font pointer. The generated backlog contains 3,154 of 3,159 test files without a selector. These are source harness results only. The Exact implementation remains unmeasured.

[Disposable checks](../tools/parity/README.md#disposable-checks) keep per-step builds out of the shared inputs. On arm64 macOS the scratch tests cover failed checks, concurrent cleanup, abandoned runs and redirected storage. The session suite passed 38 checks in Bun and Chromium inside the copy. Cleanup left the pinned source and runtime in place.

Cleanup keeps the ownership marker until all payloads are gone. Interrupting removal in the scratch suite leaves a marked run that the next sweep removes. An inaccessible old run emits a warning without blocking the next check.

The permission check includes reading the marker metadata. A simulated denied lookup still allows a fresh checkout. All 11 runner tests passed on arm64 macOS.
