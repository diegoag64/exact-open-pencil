# LLP 0501: Qualify rendering, performance and accessibility

**Type:** Plan
**Status:** Active
**Governs:** `tools/perf.py`, `tools/perf/`
**Source:** `tools/dev/navigation-benchmark`, `tools/dev/fig-page-load`, `tests/e2e/perf`, `packages/docs/development/page-memory.md`, `packages/docs/development/renderer-lifecycle.md`, `tests/e2e/storybook`
**Related:** LLP 0305, LLP 0306

## Properties

| Id | Statement | Check | Status |
|---|---|---|---|
| `0501/performance` | Representative workloads meet the recorded visual, resource, latency and accessible interaction gates. (Step 3) | — | unmeasured |

## Implementation

1. Replay reference navigation, large edits and repeated file loads at fixed scale. Separate frame delivery from submission, input-to-paint from event handling and exact settlement from placeholders. Track worker, GPU, font and tile lifetimes.
   - The Bun session harness times FIG opening, first-page projection, camera submission and delivery, hit testing, edits, undo/redo and in-memory FIG writes. It exercises document/view lifetime and records process memory after each close.
   - Investigate repeatable growth in RSS and heap despite zero live document/view handles. Compare samples with and without forced collection before attributing growth to retained resources.
   - Next: run the matching trace on the reference and the port's real web and native rendering paths with pinned display, power and cache settings. Measure input-to-paint, placeholder versus exact tile settlement, and live worker, GPU, font and tile resources. Include the mixed reference scenes, material3 and nuxtui before applying the 0003 budgets.
2. Run source stories and visual cases against equivalent states. Test reduced motion, zoom, contrast, long localized strings, screen readers, full keyboard and touch-only paths. Include interrupted gesture, memory pressure, device loss and resume.

## Verification

3. Publish the per-host measurements specified in 0003 with environment, raw traces and diffs. Compare pan, zoom, drag, resize, dense text, first usable page and save. Fail a deliberately leaked view and a stale frame. Record every missed budget with a replay.

## Proof

[Step 1: Bun engine/session results and limits](../evidence/0501.md). The release property remains unmeasured.
