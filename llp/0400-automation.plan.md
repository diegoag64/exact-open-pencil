# LLP 0400: Preserve the SDK, CLI, tools and MCP contracts

**Type:** Plan
**Status:** Active
**Governs:** `engine/automation.mjs`, `engine/automation-browser.mjs`, `engine/automation-cli.mjs`, `engine/automation-stdio.mjs`, `engine/automation-transport.mjs`, `tools/automation.py`, `tools/automation/`
**Source:** `packages/core/src/figma-api`, `packages/core/src/openpencil-api`, `packages/core/src/tools/registry`, `packages/cli/src/commands`, `packages/mcp/src`, `src/app/automation`, `packages/core/tests/figma-api`, `packages/mcp/tests`, `tests/e2e/native/mcp.spec.ts`
**Related:** LLP 0200, LLP 0204

## Properties

| Id | Statement | Check | Status |
|---|---|---|---|
| `0400/automation` | Authorized headless and live calls share document identity and denied calls have no side effects. (Steps 3, 13) | `python3 tools/automation.py --all` | holds |

## Implementation

1. Inventory public package exports, Figma-compatible and OpenPencil APIs, stubs, tool schemas and CLI commands. Reuse headless consumers. Limit live integrations to local and browser bridges. Defer Cloud pairing, hosted MCP and Cloud OAuth to 0403. Route live inspection, editing, diff/apply, eval, export and selection to explicit document sessions.
2. Implement scoped discovery and consent across CLI, stdio, HTTP MCP and browser automation. Keep code execution isolated and opt-in. Handle cancellation, root constraints and targeted permissions. Use sandboxed profiles and loopback doubles.

## Verification

3. Perform one creation via each adapter and compare graph, events and errors. Snapshot tool discovery, CLI JSON and exit codes. Reject wrong origins, invalid credentials and cross-tab mutations. Verify a tool batch undoes once. Recheck later domain tools at 0502.

9. Extend the Step 3 comparison to the 0204 layer edits: typed and nested creation, resize, duplicate and indexed reparent. Compare graph geometry and child order across the five concrete transports. Verify cycle refusal and undo/redo.

10. Exercise those edits through the live web and macOS workspaces. Check workspace projections after reparent and undo independently of automation replies, and verify that the parked document stays unchanged. Suppress reparent refresh in each probe to verify that it detects stale state.

11. Restore local CLI and stdio MCP startup under Node with the pinned OpenPencil packages. Rerun the unfiltered real-engine Step 3 suite and verify that bypassing the Node import fix reproduces the startup failure.

12. Close an edited document in the live web and macOS workspaces and reopen it from the same file. Verify that the old target and credential are refused and leave the reopened document unchanged, including after a new grant, and that the new grant can edit it. Reuse the credential value across grants in a control build and verify that each probe fails.

13. Use the headless CLI to inspect and edit the document open in a live Chromium tab. Compare identity, revision and node IDs against the live automation client, and verify the edit in the workspace. Refuse a foreign origin and invalid credential without changing the document. Run the headless suite and the web and macOS witnesses through one check; change the CLI-visible incarnation in a control run to verify that it catches a mismatched document.

## Proof

[Evidence](../evidence/0400.md) records the pinned source inventory, the Step 1 session adapter checks and the Step 2 transport probes. Step 6 wires browser automation into the live web workspace's trusted tab lifecycle and Contract consent dialog. Headless Chromium verified targeted permissions across two live workspace tabs. Step 7 verified the Step 3 rectangle creation, refusal, discovery, CLI JSON and one-step batch undo checks through the five concrete surfaces with the real session engine. Step 8 verified the native macOS live route with a background two-document consent, create and refusal probe. Step 9 adds broader 0204 editing to the shared registry and the five-surface comparison.

[Step 10 evidence](../evidence/0400.md#step-10-delivery-live-workspace-layer-projection) records the passing Chromium and background macOS probes, their stale-projection controls, and the fix for the web revision notice.

[Step 11 evidence](../evidence/0400.md#step-11-delivery-node-local-automation) records 37 passes with zero cases filtered out, including both Node `--local` subprocesses and the reference MCP client.

[Step 12 evidence](../evidence/0400.md#step-12-delivery-live-workspace-reopen) records the passing Chromium and background macOS reopen probes and their reused-credential controls.

[Step 13 evidence](../evidence/0400.md#step-13-delivery-shared-headless-and-live-document) records the passing aggregate on macOS and the incarnation mismatch control. The shared-document check uses a loopback bridge in the Chromium witness only; it does not expose a new product endpoint.

Next: finish prerequisite LLP 0204 before marking this plan Complete. Recheck later domain tools at 0502. Cloud pairing, hosted MCP and Cloud OAuth remain deferred to 0403.
