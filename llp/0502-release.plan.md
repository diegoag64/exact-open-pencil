# LLP 0502: Qualify the initial release without Cloud

**Type:** Plan
**Status:** Planned
**Source:** `packages/docs/reference`, `packages/docs/developers`, `packages/docs/user-guide`, `tools/release`, `tools/checks/cloud-off/src/modules.ts`, `.github/workflows`, `skills/open-pencil`, `REUSE.toml`
**Related:** LLP 0500, LLP 0501, LLP 0401, LLP 0402, LLP 0404

## Properties

| Id | Statement | Check | Status |
|---|---|---|---|
| `0502/release` | All applicable ledger rows have current evidence and clean installations work without the reference checkout. (Step 3) | — | unmeasured |
| `0502/local-only` | Local editing works offline and initial artifacts contain no Cloud or bucket implementation (Step 4). | — | unmeasured |
| `0502/localization` | Every supported locale and the scripts it needs pass the interface and text matrix (Step 5). | — | unmeasured |

## Implementation

1. Reconcile all packages, public symbols, commands, source tests, guides, provider combinations and host modes. Rerun shared CLI, API, MCP, embed, library and collaboration traces across every finished domain. Include responsive browser use and desktop-specific installers.
2. Exercise migrations, older files, offline startup, backup restore, rollback and uninstall from clean profiles. Audit notices, vendored assets, build reproducibility, privacy settings, test-only hooks, docs, examples, skills and compatibility bridges.

## Verification

3. Run the complete gated suite against clean artifacts on each supported host. Publish a local readiness report with numerator, denominator, source skips, outstanding differences and links to receipts. Inject an unowned adapter and require release checks to fail. Keep partial milestones labelled until the 0003 release gate passes.

4. Inspect the web module graph, lazy chunks and native package contents for Cloud clients, hosted routes, server modules and S3 adapters. Record any shared protocol definitions used by peer rooms. Seed a forbidden import in a disposable build and verify the check rejects it. From a clean profile with outbound access denied, launch locally, open, edit, save, restart, recover a draft and update a local library. Require zero attempted Cloud or bucket requests, no account prompts and no remote storage controls. Try a Cloud link and confirm it cannot open a hosted session. Report the deferred 0403 rows separately.

## Localization audit

5. Run this once editing, files and exports are in place, before the readiness report in step 3. Start from the open issues labelled `localization`. Check all 12 interface languages for wording, punctuation, clipped labels, mirrored layout and keyboard layouts on each host. With installed fonts, native input methods and FIGs exported from Figma, check shaping, caret movement, selection and mixed direction on ordinary, transformed and path text. Compare with the pinned reference and record what it does not handle either.

Carry these over from 0201:

- Review the Russian download wording with a fluent speaker.
- Recheck the tight bottom spacing after a German tour failure on Mac, and the German and Polish tour terms.
- Check Arabic punctuation, including the range validation period, the ellipsis in Open and the search prompt, and word order around Mac in the recent file detail and FIG in the instructions.
