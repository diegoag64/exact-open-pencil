# Working on the port

Read [the design map](llp/0000-port.explainer.md) and run `python3 tools/record.py`. If asked to start or continue the port, resume the active plan or take the first ready plan. For a named feature, follow its prerequisites. Keep each change to one independently testable step. Resolve ambiguous behaviour with the pinned OpenPencil source and tests.

- Keep the initial port independent of Cloud and S3. Follow [the provider boundary](llp/0002-architecture.rfc.md#d5-keep-cloud-optional). Skip Deferred plans even when their prerequisites pass.
- Before implementation read [the boundary](llp/0002-architecture.rfc.md), [the proof rules](llp/0003-parity.spec.md) and the owning plan. Start with its source paths relative to the reference checkout. Use a disposable copy for builds and writes. Keep real user documents and credentials out of tests.
- Run builds and probes with `python3 tools/parity/scratch.py run COMMAND [ARGS...]` in a [disposable checkout](tools/parity/README.md#disposable-checks). Put temporary builds, generated tests and captures inside it. Keep only the evidence needed for review or handoff. After each reviewed step and before switching LLPs, run `python3 tools/parity/scratch.py clean`, remove any extra disposable files you created and check `du -sh .parity`. Never clear shared inputs or unrelated files.
- When blocked, record the failing command, host, observed result and next discriminating test in the plan. Continue independent work. For SDK questions follow [host triage](llp/0004-hosts.research.md) before suggesting an issue. Filing or sending reports requires authorization.
- Update the plan and its evidence with the implementation. Follow [LLP conventions](llp/AGENTS.md). Run the relevant checks and the record checker. Report remaining skips and host limits.
- Keep tests and review probes in the background. Use headless browsers and the default `tools/native.py` launcher or `--exact-background` for direct macOS probes. Only use foreground windows or real panels when explicitly requested. Report skipped checks.
- Use `$exact-review` for every targeted review and recheck.
- When possible, include a visual of the implemented change in the final response. Prefer a capture from a verified run.
