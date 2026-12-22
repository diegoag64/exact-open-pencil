# LLP 0003: Evidence for a ported behaviour

**Type:** Spec
**Status:** Proposed
**Related:** LLP 0001, LLP 0002

## P1. Account for the whole surface

Maintain a ledger from 0100 onward. Key each row by stable behaviour ID, source SHA and host. Include mode, entry point, fixture digest, source test selector, expected observable state or artifact, owning plan, target command, last result and evidence path. One original test may cover several behaviours. Map every test file in the census to a row or a reasoned disposition such as source-only build check, duplicate, preserved service or source skip. Check public exports, menus, commands, tool and adapter registries, native capabilities, user guides and routes for untested features. A preserved dependency still needs a boundary test. Track unsupported directions explicitly. Count matched, different, blocked, unmeasured and inapplicable separately. Mark Cloud and S3 behaviours as deferred under 0403 and exclude them from both the initial numerator and denominator. Split mixed cases by behaviour. Shared room contracts, local comments and file preservation still require evidence even if their source path mentions Cloud.

Freeze the measured baseline. For a source update compare the changed registrations, tests and fixtures, add new rows, explain withdrawals and rerun affected cases. Preserve the previous evidence. A known source bug is a recorded observation, never permission for silent data loss. No parity claim for untested hosts or a moving target.

## P2. Compare independent results

| Evidence | Method and proposed gate |
|---|---|
| Semantics | Replay a fixed session, initial file and ordered command/input log against both implementations. Exact equality for IDs, parent and sibling order, selection, text and style runs, capabilities, errors and history steps. Compare floating geometry within 0.01 document units unless an individual fixture specifies a tighter rule. Check after each commit and undo. |
| Files | Open source → port → source and port → source → port, then repeat a second save. Decode and compare known fields and retained opaque records, resources by digest, references, thumbnails and all pages. Allow only enumerated volatile metadata. Any unaccounted lost field, dangling reference, corrupted input or overwritten original fails the gate. |
| Pixels | Fix OS, renderer, fonts, scale, viewport, profile, locale, time and animation frame. Capture settled document, overlay and export separately. Start with exact RGBA on identical backends. For another backend first calibrate on repeated reference captures. Store per-fixture thresholds, diff heatmap and explanation. No global mask or blind snapshot refresh. Check bounds, line breaks and blend samples independently. |
| UI | Exercise the same task via pointer, keyboard and applicable touch. Assert role, accessible name, focus, enabled state, graph effect and undo. Use Contract tests for shell logic, browser interactions for web and real host input for native views, IME, files, clipboard, permission prompts and multi-window. Keep source screenshots as design references for chrome. Review intentional platform differences. |
| Performance | Use the recorded navigation gestures and 500/2,000-node source scenes plus material3 and nuxtui. Fix hardware, power, display refresh, DPR, build profile and cache state. Separate cold from warm. Log 5 measured runs after warm-up, p50/p95/p99, worst stall, input-to-visible, exact tile settlement, first editable page, save and peak process/worker/GPU memory. Keep the original scaling assertions. Proposed stop threshold is a median of run p95s over 110% of a matched source baseline or growing live resources after 20 open/close cycles. Investigate noise with repeat runs. Never compare different devices as a pass. |
| Resilience | Inject cancellation, corrupt input, lost scope, disk-full, crash before replace, stale completion, reconnect and repeated requests. Require a recoverable copy and no unauthorized mutations or leaked secrets. Verify with temporary accounts, local doubles and synthetic files. |

These are proposed acceptance rules. No speed or pixel result for Exact has been measured. Version changes to a tolerance with the evidence that justifies them.

## P3. Run the right checks

For each implementation step first capture the reference and a failing or missing target case. Add a focused regression test and at least one negative control that demonstrates the comparator catches a real difference. Run the affected package tests and inherited integration cases. In the created app directory use `exact check app.contract`, `exact check web`, `exact check macos`, `exact test` and `exact verify` as applicable. Retain incomplete walks as gaps. Build and run each provider on the relevant host. Hostless results cannot stand in for pixels or device events.

Record command, commit, SDK, reference, environment, fixture, counts including skips, expected and observed result and artifact location. Never put a token, user document, machine-local absolute path or production log into the evidence. For a plan to become Complete all steps and negative controls must pass, the named check must execute nonzero tests, dependencies must be complete and every property must hold. A plan spanning unrelated capabilities can be split into smaller LLPs. Keep partial results unmeasured until the full claim is proven.

## P4. Release decision

Require zero open applicable rows per advertised host and workflow, reviewed redistribution notices, independent restore from an older file, an offline clean-install run, upgrade and rollback tests and a release manifest linking evidence. Include headless, account-free peer and standalone embed compatibility. Require the Cloud exclusion checks in 0502. Report 0403 separately as deferred even when every initial row passes. Reserve a full OpenPencil parity claim until the deferred scope also passes. Missing desktop hosts and temporary embedded legacy editors remain open findings.
