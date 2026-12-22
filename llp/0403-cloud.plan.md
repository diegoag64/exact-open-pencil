# LLP 0403: Support Cloud, self-hosting, remote libraries and bucket storage

**Type:** Plan
**Status:** Deferred
**Source:** `packages/cloud/src/contract`, `packages/cloud/src/client`, `packages/cloud/src/server`, `src/app/cloud`, `src/app/cloud-portal`, `packages/cloud/tests`, `tests/integration/cloud`, `packages/docs/cloud`, `src/app/integrations/storage/s3`, `packages/docs/user-guide/cloud-storage.md`, `src/views/embed`
**Related:** LLP 0402, LLP 0400, LLP 0404

## Properties

| Id | Statement | Check | Status |
|---|---|---|---|
| `0403/cloud` | Existing server contracts remain usable and the offline editor runs with all Cloud features disabled. (Step 3) | — | unmeasured |
| `0403/bucket` | Bucket documents and libraries work independently of the Cloud service (Step 3). | — | unmeasured |

## When to resume

Keep this plan outside the initial release and work queue until the user requests remote features. Initial implementation follows [0002 D5](0002-architecture.rfc.md#d5-keep-cloud-optional). The local editor must work without installing or configuring any remote service.

When resumed, recheck current upstream protocols and restore the relevant deferred ledger rows to the new release gate. Split provider work into separate child plans. S3 is independent of OpenPencil Cloud and can be resumed separately. Preserve the local-only build and rerun its exclusion checks.

## Implementation

1. Preserve backend, schema migrations, self-host settings and protocol compatibility. Port account, sign-in and pairing, workspace, invitations, access roles, document moves, drafts, version recovery, sharing, community and library publication. Integrate hosted room permissions, server-kept comments, remote library catalogs and shared embeds through the existing boundaries.
2. Exercise storage and quota, AI service access, OAuth/MCP, email, billing and administrative flows against disposable instances and test doubles. Isolate portal routes and secrets. Document license and deployment boundaries. For bucket storage, add a separate S3-compatible provider with scoped credentials, document and library operations and explicit overwrite semantics.

## Verification

3. Run a cloud-off build with network denied. In a local deployment share, revoke, reconnect and restore an earlier version with two accounts. Simulate duplicate billing events, expired credentials, interrupted upload and server switch. Compare permissions, version lineage and storage accounting. Test the standalone bucket provider against a disposable endpoint with Cloud absent, including failed uploads and revoked credentials.
