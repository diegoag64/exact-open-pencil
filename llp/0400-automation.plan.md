# LLP 0400: Preserve the SDK, CLI, tools and MCP contracts

**Type:** Plan
**Status:** Active
**Governs:** `engine/automation.mjs`, `engine/automation-browser.mjs`, `engine/automation-cli.mjs`, `engine/automation-stdio.mjs`, `engine/automation-transport.mjs`, `tools/automation.py`, `tools/automation/`
**Source:** `packages/core/src/figma-api`, `packages/core/src/openpencil-api`, `packages/core/src/tools/registry`, `packages/cli/src/commands`, `packages/mcp/src`, `src/app/automation`, `packages/core/tests/figma-api`, `packages/mcp/tests`, `tests/e2e/native/mcp.spec.ts`
**Related:** LLP 0200, LLP 0204

## Properties

| Id | Statement | Check | Status |
|---|---|---|---|
| `0400/automation` | Authorized headless and live calls share document identity and denied calls have no side effects. (Step 3) | — | unmeasured |

## Implementation

1. Inventory public package exports, Figma-compatible and OpenPencil APIs, stubs, tool schemas and CLI commands. Reuse headless consumers. Limit live integrations to local and browser bridges. Defer Cloud pairing, hosted MCP and Cloud OAuth to 0403. Route live inspection, editing, diff/apply, eval, export and selection to explicit document sessions.
2. Implement scoped discovery and consent across CLI, stdio, HTTP MCP and browser automation. Keep code execution isolated and opt-in. Handle cancellation, root constraints and targeted permissions. Use sandboxed profiles and loopback doubles.

## Verification

3. Perform one creation via each adapter and compare graph, events and errors. Snapshot tool discovery, CLI JSON and exit codes. Reject wrong origins, invalid credentials and cross-tab mutations. Verify a tool batch undoes once. Recheck later domain tools at 0502.

## Proof

[Evidence](../evidence/0400.md) records the pinned source inventory, the Step 1 session adapter checks and the Step 2 transport probes. Step 6 wires browser automation into the live web workspace's trusted tab lifecycle and Contract consent dialog. Headless Chromium verified targeted permissions across two live workspace tabs. Step 7 verified the Step 3 rectangle creation, refusal, discovery, CLI JSON and one-step batch undo checks through the five concrete surfaces with the real session engine. The full `0400/automation` claim remains unmeasured.

Next: qualify the native macOS live automation route with a background two-document consent, create and refusal probe once the native bridge is wired. Extend the comparison to broader layer editing after 0204; recheck later domain tools at 0502. Cloud pairing, hosted MCP and Cloud OAuth remain deferred to 0403.
