# OpenPencil on Exact

A local-first design editor for the web and macOS, built with Exact and the OpenPencil engine. Open a FIG, edit layers across up to four canvas views and save a copy offline. Use test files while the port is in development.

[Workspace guide](tools/guide.md) · [Port map](llp/0000-port.explainer.md) · [Architecture](llp/0002-architecture.rfc.md) · [Verification](llp/0003-parity.spec.md)

![Status of verified OpenPencil properties across the local editor, design systems, integrations, foundations and distribution](evidence/port-status.svg)

\* Green shows the share of [plan properties](llp/0000-port.explainer.md) verified as `holds`. Gray covers failed and unmeasured properties. Each property counts equally, even when one covers an entire feature. The upper tiles scale with distinct [evidence](evidence/) links per plan, with a minimum size for labels. [Cloud and S3](llp/0403-cloud.plan.md) are deferred.

## Run locally

Follow the [reference setup](tools/parity/README.md) and [Chromium setup](evidence/0101.md). Use a fresh build directory with the Exact SDK installed.

**Web**

```sh
python3 tools/file.py --build .parity/pencil
python3 -m http.server 8080 --bind 127.0.0.1 --directory .parity/pencil
```

[Take the tour](http://127.0.0.1:8080/demo/) or [open the workspace](http://127.0.0.1:8080/) and try `.parity/source/tests/fixtures/gold-preview.fig`. **Save Copy** stores a copy in the browser. **Download FIG** saves a separate file.

**macOS** · Apple Silicon, Xcode and rustup

```sh
python3 tools/native.py --build .parity/pencil-mac
open .parity/pencil-mac/Pencil.app
```

For the next open plans, run `python3 tools/record.py`. See the [contribution instructions](AGENTS.md) and [reproduction steps](evidence/README.md).
