# LLP 0401: Connect chat, providers and coding agents

**Type:** Plan
**Status:** Active
**Governs:** `engine/agents.mjs`, `engine/agent-process.mjs`, `tools/agents.py`, `tools/agents/`
**Source:** `packages/core/src/ai`, `src/app/ai/agents/process.ts`, `src/app/ai/transports`, `src/app/ai/skills`, `packages/harness/src`, `desktop/src/agents`, `desktop/src/host`, `tests/e2e/chat`, `packages/harness/tests`, `tests/e2e/native/agents.spec.ts`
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

## Proof

[Evidence](../evidence/0401.md) maps the pinned sources and records the Step 1 settings checks: saved model, tool and skill settings read as the pinned app reads them, API, ACP and Harness sessions are described separately, and Cloud sessions are refused. No UI consumes the module, and onboarding, credential storage, streaming, attachments, generation, previews, context and review are mapped but not ported. The `0401/agents` claim remains unmeasured.

[Step 2 evidence](../evidence/0401.md#step-2-process-lifecycle) verifies ACP and Harness startup, bounded JSONL, cancellation, exit handling, and diagnostic redaction over provider doubles consuming `describeSession`. No native launcher, credential store, or chat UI is wired.

[Workspace gate evidence](../evidence/0401.md#step-2-host-workspace-gate) verifies that ACP needs an app-owned workspace from the host and cannot select a different one on launch or at session open. Harness receives no project directory. The probe uses launcher doubles; real companions are not enabled.

[Nested agents and reconnect evidence](../evidence/0401.md#nested-agents-and-reconnect) verifies turn-scoped ACP attribution and transcripts, caller-driven process replacement, ACP session resume refusals, and Harness session recreation over launcher doubles. No native agent or chat UI is wired.

Next: run the Step 3 scoped-edit replay. LLP 0400 and 0201 are still Active, so this plan cannot complete before them. The `0401/agents` property remains unmeasured.
