# LLP 0404: Preserve standalone embeds, widgets and diagnostics

**Type:** Plan
**Status:** Planned
**Source:** `packages/embed/src/protocol.ts`, `src/app/embed`, `src/views/widget`, `src/service-worker`, `packages/feedback/src`, `src/app/telemetry`, `packages/embed/tests/port.test.ts`, `packages/feedback/tests`
**Related:** LLP 0202

## Properties

| Id | Statement | Check | Status |
|---|---|---|---|
| `0404/distribution-surfaces` | Standalone embeds and offline shells respect origin, version and consent boundaries without a Cloud account. (Step 3) | — | unmeasured |

## Implementation

1. Use the standalone frame protocol with files supplied by the host page. Defer hosted share, community and workspace embeds to 0403. Map frame handshake, open, save, export, edits, permission view, local viewer mode, widget and host page lifecycle. Cover service-worker caches and offline updates.
2. Inventory reports, diagnostics, metrics, feedback, campaigns, donations and support surfaces. Distinguish usage consent and baseline ping behavior. Exercise diagnostics and payload contracts through local sinks. Leave hosted endpoints and deployment outside the initial build. Never route development traffic to production collectors.

## Verification

3. Connect a compatible frame and exchange a File. Reject wrong origin, wrong window and invalid payload. Test teardown with an outstanding request, offline reload and cache upgrade. Compare the captured payload field list with consent on and off. Fail on private content leakage.
