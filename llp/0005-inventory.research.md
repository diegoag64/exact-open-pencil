# LLP 0005: Package census and initial ownership

**Type:** Research
**Status:** Reference snapshot
**Related:** LLP 0001, LLP 0100

## Properties

| Id | Statement | Check | Status |
|---|---|---|---|
| `0005/census` | The initial ownership table accounts for every tracked path and test filename at the reference pin (Method). | `python3 tools/record.py --source ../open-pencil` | holds |

## Method

Partition the Git tree at the reference revision once per file. The test column counts filenames ending in .test.ts or .spec.ts, including non-product checks. It excludes Rust tests, stories and other suffixes. Counts describe source size, never percentage completion. Primary plans route investigation. The feature ledger in 0100 must split cross-cutting rows by behaviour and host. Run `python3 tools/record.py --source ../open-pencil` to check the counts.

| Source group | Files | Tests | Primary plans | Treatment |
|---|---:|---:|---|---|
| `packages/canvaskit` | 4 | 0 | 0101 0205 0305 | Retain matching Skia artifacts and notices |
| `packages/cli` | 95 | 29 | 0400 | Keep headless client and adapt live discovery |
| `packages/cloud` | 662 | 166 | 0402 0403 | Defer Cloud client and server. Check any shared room contracts in 0402 |
| `packages/collab` | 46 | 14 | 0402 0400 | Retain room and tool protocol |
| `packages/comark` | 11 | 2 | 0302 | Preserve spec consumer |
| `packages/core` | 2308 | 1176 | 0102 0200 0205 0207 0305 0400 | Retain engine on web and isolate host services |
| `packages/demos` | 4 | 0 | 0201 | Reference only, review media redistribution |
| `packages/design-jsx` | 109 | 24 | 0304 0305 | Preserve authoring and emission |
| `packages/docs` | 1170 | 0 | 0502 | Map guides, examples, API contracts and translated site |
| `packages/dom-css` | 249 | 78 | 0304 0305 | Reuse projection and adapters |
| `packages/drawio` | 14 | 2 | 0304 | Reuse reader and writer |
| `packages/embed` | 12 | 1 | 0404 | Keep protocol and host library |
| `packages/emit` | 13 | 4 | 0305 | Preserve source escaping |
| `packages/feedback` | 75 | 12 | 0404 | Isolate worker and payload contracts |
| `packages/fig` | 432 | 173 | 0200 | Keep TS archive and check native reader |
| `packages/harness` | 17 | 4 | 0401 | Keep companion protocol |
| `packages/html-engine` | 33 | 10 | 0304 | Prove Blitz packaging |
| `packages/kiwi` | 40 | 11 | 0200 | Reuse binary schema and codecs |
| `packages/mcp` | 74 | 27 | 0400 | Retain transports and consent model |
| `packages/mermaid` | 21 | 2 | 0304 | Use pinned grammar |
| `packages/oxlint-plugin` | 55 | 19 | 0502 | Retain relevant checks for TS only |
| `packages/pen` | 43 | 17 | 0304 | Reuse importer |
| `packages/pixso` | 6 | 1 | 0304 | Preserve standalone codec |
| `packages/scene-graph` | 559 | 217 | 0102 0204 0300 0301 | Keep graph and test Rust subset |
| `packages/sketch` | 38 | 10 | 0304 0209 | Reuse archive and compare paste |
| `packages/std` | 18 | 6 | 0102 | Keep supporting utilities |
| `packages/taffy` | 4 | 0 | 0207 | Verify fork-compatible layout |
| `packages/test-support` | 32 | 0 | 0100 | Reuse test builders outside app |
| `packages/theme` | 15 | 0 | 0201 | Translate tokens and variants |
| `packages/vue` | 1239 | 129 | 0201 0203 0400 | Extract controls and preserve external SDK |
| `src` | 2209 | 0 | 0201 0202 0401 0403 | Port local app controllers, routes and views. Defer Cloud, portal and S3 paths |
| `desktop` | 92 | 0 | 0500 | Replace shell and integrations |
| `crates` | 4 | 0 | 0104 | Retain Rust facade |
| `tests/AGENTS.md` | 1 | 0 | 0100 | Preserve runner isolation and fixture rules |
| `tests/app` | 463 | 463 | 0201 0202 0401 0403 | Split local tests from deferred Cloud and S3 cases |
| `tests/e2e` | 781 | 413 | 0501 0500 | Adapt browser, story, visual and native drivers |
| `tests/figma` | 1 | 1 | 0204 | Keep external acceptance separate |
| `tests/fixtures` | 103 | 0 | 0100 | Verify provenance and digests |
| `tests/helpers` | 220 | 0 | 0100 | Reuse drivers as behavioural reference |
| `tests/integration` | 9 | 9 | 0400 0402 0403 | Preserve cross-package cases |
| `vite` | 19 | 0 | 0101 0404 | Replace bundler hooks and builds |
| `tools` | 588 | 139 | 0100 0502 | Reuse generators, benchmarks and release checks selectively |
| `packaging` | 2 | 0 | 0500 | Map distribution channels |
| `skills` | 6 | 0 | 0401 0502 | Update agent instructions and examples |
| `other` | 119 | 0 | 0502 | Root manifests, CI, notices, pages, public assets, brand and repository configuration |
