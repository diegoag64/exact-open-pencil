# LLP 0400: Preserve the SDK, CLI, tools and MCP contracts

**Type:** Plan
**Status:** Active
**Governs:** `engine/automation.mjs`, `tools/automation.py`, `tools/automation/`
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

[Step 1 evidence](../evidence/0400.md) records the pinned source inventory and tests for the local session adapter slice. The full `0400/automation` claim remains unmeasured.

Next in Step 1: wire one real headless consumer and one local live transport to these adapters. Compare their discovery and one mutation with the pinned OpenPencil contracts before extending the tool surface or starting Step 2 consent and discovery. Keep the 0204 prerequisite for broader layer editing and leave Cloud pairing, hosted MCP and Cloud OAuth to 0403.
