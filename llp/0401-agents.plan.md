# LLP 0401: Connect chat, providers and coding agents

**Type:** Plan
**Status:** Planned
**Source:** `packages/core/src/ai`, `src/app/ai/transports`, `src/app/ai/skills`, `packages/harness/src`, `desktop/src/agents`, `tests/e2e/chat`, `packages/harness/tests`, `tests/e2e/native/agents.spec.ts`
**Related:** LLP 0400, LLP 0201

## Properties

| Id | Statement | Check | Status |
|---|---|---|---|
| `0401/agents` | Provider responses can propose and commit scoped edits once with revocable permissions. (Step 3) | — | unmeasured |

## Implementation

1. Map model selection, onboarding, credentials, provider settings, streaming messages, attachments, generation, previews, context and review. Separate API, ACP and Harness sessions. Keep independently configured providers, agent skills and tool permissions compatible. Omit the OpenPencil Cloud provider, credits and hosted generation until 0403.
2. Port local process lifecycle, bounded output, cancellation, project trust, nested agents and reconnect. Use provider doubles for ordinary checks. Keep secrets in the OS store and redact logs. No paid calls or real account writes in default tests.

## Verification

3. Replay a streamed response with two tool calls, cancel between them, retry and undo. Compare preview, committed changes and conversation state. Revoke authorization, crash the companion, rotate credentials and switch files mid-stream. Require zero leaked secrets or writes to the wrong file.
